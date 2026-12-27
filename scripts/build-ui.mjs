#!/usr/bin/env node
/**
 * KittyCursor Build UI — crisp staged progress bar, live Rust crate counter,
 * elapsed timer, terminal bell, and sccache hit-rate summary.
 *
 * Usage:
 *   npm run build:fast     # thin-LTO incremental local build (much faster!)
 *   npm run build:release  # full LTO production release installer
 */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IS_FULL = process.argv.includes('--full');
const PROFILE = IS_FULL ? 'release' : 'release-fast';
const TOTAL_STEPS = 4;

const isTTY = Boolean(process.stdout.isTTY);
const C = {
  reset: isTTY ? '\x1b[0m' : '',
  bold: isTTY ? '\x1b[1m' : '',
  dim: isTTY ? '\x1b[2m' : '',
  peach: isTTY ? '\x1b[38;5;209m' : '',
  green: isTTY ? '\x1b[32m' : '',
  cyan: isTTY ? '\x1b[36m' : '',
  yellow: isTTY ? '\x1b[33m' : '',
  red: isTTY ? '\x1b[31m' : '',
};

const fmtSec = (ms) => {
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${(s - m * 60).toFixed(0).padStart(2, '0')}s`;
};

const bar = (pct, width = 28) => {
  const clamped = Math.max(0, Math.min(100, pct));
  const filled = Math.round((clamped / 100) * width);
  return `${C.peach}${'█'.repeat(filled)}${C.dim}${'░'.repeat(width - filled)}${C.reset}`;
};

// Emit OSC 9;4 taskbar progress in Windows Terminal (no-op elsewhere)
const setTaskbar = (state, pct = 0) => {
  if (!isTTY) return;
  process.stdout.write(`\x1b]9;4;${state};${Math.round(pct)}\x07`);
};

const clearLine = () => {
  if (isTTY) process.stdout.write('\r\x1b[2K');
};

function runStage(idx, label, cmd, args, opts = {}) {
  return new Promise((resolveP, rejectP) => {
    const t0 = Date.now();
    const basePct = ((idx - 1) / TOTAL_STEPS) * 100;
    let crateCount = 0;
    let lastCrate = '';
    let phase = label;
    let curPct = basePct;
    const estCrates = opts.estCrates ?? 1;
    const spinner = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
    let tick = 0;

    const render = () => {
      const elapsed = fmtSec(Date.now() - t0);
      const sp = spinner[tick++ % spinner.length];
      setTaskbar(1, curPct);
      if (isTTY) {
        const extra = lastCrate ? ` ${C.dim}${lastCrate}${C.reset}` : '';
        clearLine();
        process.stdout.write(
          `${C.peach}${sp}${C.reset} ${C.bold}[${idx}/${TOTAL_STEPS}] ${phase}${C.reset}  ${bar(curPct)} ${C.bold}${Math.round(curPct).toString().padStart(3)}%${C.reset}  ${C.cyan}${elapsed}${C.reset}${extra}`
        );
      }
    };

    if (!isTTY) {
      console.log(`[${idx}/${TOTAL_STEPS}] ${label}...`);
    }
    const timer = isTTY ? setInterval(render, 120) : null;
    if (isTTY) render();

    const child = spawn(cmd, args, {
      cwd: ROOT,
      env: opts.env ?? process.env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const tail = [];
    const onLine = (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      tail.push(trimmed);
      if (tail.length > 35) tail.shift();

      if (opts.onLine) {
        const upd = opts.onLine(trimmed);
        if (upd?.crate) {
          crateCount++;
          lastCrate = `${upd.crate} (${crateCount})`;
          const frac = Math.min(0.92, crateCount / estCrates);
          curPct = basePct + frac * (100 / TOTAL_STEPS);
          if (!isTTY && (crateCount % 40 === 0 || upd.crate.startsWith('kitty-cursor'))) {
            console.log(`  ... ${Math.round(curPct)}% ${lastCrate} (${fmtSec(Date.now() - t0)})`);
          }
        }
        if (upd?.phase) {
          phase = upd.phase;
          if (upd.pct !== undefined) curPct = upd.pct;
          if (!isTTY) console.log(`  ... ${Math.round(curPct)}% ${phase} (${fmtSec(Date.now() - t0)})`);
        }
      }
    };

    let bufOut = '';
    let bufErr = '';
    child.stdout.on('data', (chunk) => {
      bufOut += chunk.toString('utf8');
      const lines = bufOut.split(/\r?\n/);
      bufOut = lines.pop() ?? '';
      lines.forEach(onLine);
    });
    child.stderr.on('data', (chunk) => {
      bufErr += chunk.toString('utf8');
      const lines = bufErr.split(/\r?\n/);
      bufErr = lines.pop() ?? '';
      lines.forEach(onLine);
    });

    child.on('error', (err) => {
      if (timer) clearInterval(timer);
      rejectP(err);
    });

    child.on('close', (code) => {
      if (timer) clearInterval(timer);
      if (bufOut) onLine(bufOut);
      if (bufErr) onLine(bufErr);
      const elapsed = fmtSec(Date.now() - t0);
      if (code === 0) {
        const donePct = (idx / TOTAL_STEPS) * 100;
        clearLine();
        console.log(`${C.green}✓${C.reset} ${C.bold}[${idx}/${TOTAL_STEPS}] ${label}${C.reset}  ${bar(donePct)} ${C.green}${Math.round(donePct).toString().padStart(3)}%${C.reset}  ${C.dim}${elapsed}${C.reset}`);
        resolveP();
      } else {
        clearLine();
        setTaskbar(2, curPct);
        console.error(`${C.red}✗ [${idx}/${TOTAL_STEPS}] ${label} failed (exit ${code})${C.reset}`);
        tail.forEach((l) => console.error(`  ${l}`));
        rejectP(new Error(`${label} failed with code ${code}`));
      }
    });
  });
}

function readSccacheStats(customEnv) {
  try {
    const out = execFileSync('sccache', ['--show-stats'], { env: customEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const hits = out.match(/Cache hits\s+(\d+)/)?.[1];
    const misses = out.match(/Cache misses\s+(\d+)/)?.[1];
    const rate = out.match(/Cache hits rate\s+([\d.]+\s*%)/)?.[1];
    if (hits !== undefined || misses !== undefined) {
      return `sccache: ${hits ?? 0} hits / ${misses ?? 0} misses${rate ? ` (${rate})` : ''}`;
    }
  } catch {
    // sccache unavailable
  }
  return null;
}

const totalStart = Date.now();
const cargoBin = `${process.env.USERPROFILE ?? ''}\\.cargo\\bin`;
const env = {
  ...process.env,
  PATH: `${cargoBin};${process.env.PATH ?? ''}`,
};

console.log(`\n${C.bold}${C.peach}KittyCursor Build${C.reset}  ${C.dim}profile=${PROFILE} · ${IS_FULL ? 'full LTO (release)' : 'thin LTO + sccache (fast local)'}${C.reset}\n`);

try {
  // Stage 1: TypeScript typecheck (direct node exec, zero shell!)
  const tscJs = resolve(ROOT, 'node_modules/typescript/bin/tsc');
  await runStage(1, 'TypeScript check', process.execPath, [tscJs, '--noEmit'], { env });

  // Stage 2: Vite frontend bundle
  const viteJs = resolve(ROOT, 'node_modules/vite/bin/vite.js');
  await runStage(2, 'Vite frontend', process.execPath, [viteJs, 'build'], { env });

  // Stage 3 + 4: Tauri Rust compile + NSIS bundle
  const tauriJs = resolve(ROOT, 'node_modules/@tauri-apps/cli/tauri.js');
  const tauriArgs = [tauriJs, 'build', '--', '--profile', PROFILE];
  let bundleDone = false;
  await runStage(3, `Rust compile (${PROFILE})`, process.execPath, tauriArgs, {
    env,
    estCrates: 260,
    onLine: (line) => {
      const m = line.match(/^Compiling\s+([^\s]+)\s+v?([\d.]+)?/);
      if (m) {
        if (m[1] === 'kitty-cursor') {
          return { crate: `${m[1]} (linking…)`, pct: 72 };
        }
        return { crate: m[1] };
      }
      if (/makensis/i.test(line) || /Bundling/i.test(line)) {
        bundleDone = true;
        return { phase: 'NSIS bundle', pct: 88, crate: 'makensis' };
      }
      return null;
    },
  });

  // Final stage checkmark (NSIS completed inside tauri build)
  const bundleDir = resolve(ROOT, `src-tauri/target/${PROFILE}/bundle/nsis`);
  const exePath = resolve(ROOT, `src-tauri/target/${PROFILE}/kitty-cursor.exe`);
  let outInfo = '';
  if (existsSync(bundleDir) && bundleDone) {
    outInfo = bundleDir;
  } else if (existsSync(exePath)) {
    const mb = (statSync(exePath).size / (1024 * 1024)).toFixed(2);
    outInfo = `${exePath} (${mb} MB)`;
  }

  console.log(`${C.green}✓${C.reset} ${C.bold}[4/4] Bundle ready${C.reset}  ${bar(100)} ${C.green}100%${C.reset}  ${C.dim}total ${fmtSec(Date.now() - totalStart)}${C.reset}`);
  const scStats = readSccacheStats(env);
  if (scStats) console.log(`  ${C.cyan}${scStats}${C.reset}`);
  if (outInfo) console.log(`  ${C.dim}${outInfo}${C.reset}`);
  console.log('');
  setTaskbar(0, 0);
  if (isTTY) process.stdout.write('\x07');
} catch (err) {
  console.error(`\n${C.red}Build aborted:${C.reset} ${err.message}\n`);
  process.exit(1);
}
