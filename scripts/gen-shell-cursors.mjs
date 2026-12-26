/**
 * Generates real 48x48 32-bit RGBA Windows animated cursors (.ani / RIFF ACON)
 * directly from KittyCursor's own cat_cursor_hq.glb + GLSL shader via dist-web.
 *
 * Output: src-tauri/cursors/{orange,black,cream,calico,gray,white}.ani
 * Preview: docs/screenshots/shell-cursors-preview.png
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const DIST_WEB = join(ROOT, 'dist-web');
const OUT_DIR = join(ROOT, 'src-tauri', 'cursors');
const PREVIEW_OUT = join(ROOT, 'docs', 'screenshots', 'shell-cursors-preview.png');
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const CDP_PORT = 9338;
const PROFILE = join(tmpdir(), `kittycursor-ani-${Date.now()}`);

const CURSOR_SIZE = 48;
const HOTSPOT_X = 24;
const HOTSPOT_Y = 28;
const PRESETS = [
  { id: 'orange', btn: 'Orange' },
  { id: 'black', btn: 'Tuxedo' },
  { id: 'cream', btn: 'Cream' },
  { id: 'calico', btn: 'Calico' },
  { id: 'gray', btn: 'Gray' },
  { id: 'white', btn: 'White' },
];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildCurBytes(rgba, w, h, hotX, hotY) {
  const xorSize = w * h * 4;
  const maskRowStride = Math.ceil(w / 32) * 4; // DWORD-aligned
  const andSize = maskRowStride * h;
  const dibHeaderSize = 40;
  const imageSize = dibHeaderSize + xorSize + andSize;

  const buf = Buffer.alloc(6 + 16 + imageSize);
  // ICONDIR (type 2 = CUR)
  buf.writeUInt16LE(0, 0);
  buf.writeUInt16LE(2, 2);
  buf.writeUInt16LE(1, 4);

  // ICONDIRENTRY
  buf.writeUInt8(w === 256 ? 0 : w, 6);
  buf.writeUInt8(h === 256 ? 0 : h, 7);
  buf.writeUInt8(0, 8);
  buf.writeUInt8(0, 9);
  buf.writeUInt16LE(hotX, 10);
  buf.writeUInt16LE(hotY, 12);
  buf.writeUInt32LE(imageSize, 14);
  buf.writeUInt32LE(22, 18);

  // BITMAPINFOHEADER (bottom-up 32bpp BGRA, height = h*2)
  let o = 22;
  buf.writeUInt32LE(40, o);
  buf.writeInt32LE(w, o + 4);
  buf.writeInt32LE(h * 2, o + 8);
  buf.writeUInt16LE(1, o + 12);
  buf.writeUInt16LE(32, o + 14);
  buf.writeUInt32LE(0, o + 16); // BI_RGB
  buf.writeUInt32LE(xorSize + andSize, o + 20);
  buf.writeInt32LE(0, o + 24);
  buf.writeInt32LE(0, o + 28);
  buf.writeUInt32LE(0, o + 32);
  buf.writeUInt32LE(0, o + 36);
  o += 40;

  // XOR BGRA pixels (bottom-up rows)
  for (let y = h - 1; y >= 0; y--) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = rgba[i + 3];
      buf[o++] = rgba[i + 2]; // B
      buf[o++] = rgba[i + 1]; // G
      buf[o++] = rgba[i + 0]; // R
      buf[o++] = a;           // A
    }
  }

  // 1-bit AND mask (bottom-up rows, 1 = transparent)
  for (let y = h - 1; y >= 0; y--) {
    for (let bx = 0; bx < maskRowStride; bx++) {
      let byte = 0;
      for (let bit = 0; bit < 8; bit++) {
        const x = bx * 8 + bit;
        if (x < w) {
          const a = rgba[(y * w + x) * 4 + 3];
          if (a < 24) byte |= 1 << (7 - bit);
        }
      }
      buf[o++] = byte;
    }
  }
  return buf;
}

function buildAniBytes(curFrames, jifRate = 18) {
  const nFrames = curFrames.length;
  const anih = Buffer.alloc(36);
  anih.writeUInt32LE(36, 0);          // cbSize
  anih.writeUInt32LE(nFrames, 4);     // nFrames
  anih.writeUInt32LE(nFrames, 8);     // nSteps
  anih.writeUInt32LE(0, 12);          // iWidth (0 = from icon)
  anih.writeUInt32LE(0, 16);          // iHeight
  anih.writeUInt32LE(32, 20);         // iBitCount
  anih.writeUInt32LE(1, 24);          // nPlanes
  anih.writeUInt32LE(jifRate, 28);    // iDispRate (jiffies = 1/60s -> 18 = 300ms)
  anih.writeUInt32LE(1, 32);          // bfAttributes (AF_ICON = 1)

  const chunk = (id, data) => {
    const pad = data.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
    const hdr = Buffer.alloc(8);
    hdr.write(id, 0, 4, 'ascii');
    hdr.writeUInt32LE(data.length, 4);
    return Buffer.concat([hdr, data, pad]);
  };

  const iconChunks = curFrames.map((f) => chunk('icon', f));
  const framPayload = Buffer.concat([Buffer.from('fram', 'ascii'), ...iconChunks]);
  const listFram = chunk('LIST', framPayload);
  const anihChunk = chunk('anih', anih);
  const aconPayload = Buffer.concat([Buffer.from('ACON', 'ascii'), anihChunk, listFram]);
  return chunk('RIFF', aconPayload);
}

if (!existsSync(DIST_WEB)) {
  throw new Error(`dist-web missing (${DIST_WEB}). Run npm run build:web first.`);
}
mkdirSync(OUT_DIR, { recursive: true });
mkdirSync(PROFILE, { recursive: true });

// Minimal static server serving dist-web under /KittyCursor/
const server = createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0].replace(/^\/KittyCursor\//, '/');
  const filePath = join(DIST_WEB, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(DIST_WEB) || !existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const data = readFileSync(filePath);
  res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
  res.end(data);
});

await new Promise((r) => server.listen(0, '127.0.0.1', r));
const httpPort = server.address().port;

const proc = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--window-size=640,480',
    'about:blank',
  ],
  { stdio: 'ignore' }
);

async function connectCdp() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res2, rej2) => {
          ws.addEventListener('open', res2, { once: true });
          ws.addEventListener('error', rej2, { once: true });
        });
        let id = 0;
        const pending = new Map();
        ws.addEventListener('message', (ev) => {
          const msg = JSON.parse(String(ev.data));
          if (msg.id && pending.has(msg.id)) {
            const { resolve: ok, reject: fail } = pending.get(msg.id);
            pending.delete(msg.id);
            if (msg.error) fail(new Error(msg.error.message));
            else ok(msg.result);
          }
        });
        const send = (method, params = {}) =>
          new Promise((ok, fail) => {
            const mid = ++id;
            pending.set(mid, { resolve: ok, reject: fail });
            ws.send(JSON.stringify({ id: mid, method, params }));
          });
        return { ws, send };
      }
    } catch {}
    await sleep(250);
  }
  throw new Error('Timed out connecting to Chrome CDP');
}

try {
  const { ws, send } = await connectCdp();
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 640,
    height: 480,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Emulation.setDefaultBackgroundColorOverride', {
    color: { r: 0, g: 0, b: 0, a: 0 },
  });

  await send('Page.navigate', { url: `http://127.0.0.1:${httpPort}/KittyCursor/` });
  await sleep(3000);

  // Move mouse slightly forward-left so cat settles cleanly in adorable 3/4 view showing both eyes!
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 320, y: 240 });
  await sleep(300);
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 265, y: 290 });
  await sleep(1400);

  // Hide UI chrome & make shell transparent so we capture pure RGBA cat sticker sprite!
  await send('Runtime.evaluate', {
    expression: `(() => {
      const style = document.createElement('style');
      style.textContent = \`
        html, body, .pg-shell { background: transparent !important; background-image: none !important; }
        .pg-topbar, .pg-hero-copy, .pg-dock, .cat-toy, .cat-cursor-hotspot, .cat-break-toast, .cat-zzz-indicator { opacity: 0 !important; }
        .pg-panel { opacity: 0 !important; pointer-events: none !important; }
      \`;
      document.head.appendChild(style);
    })()`,
  });
  await sleep(350);

  const previewCells = [];

  for (const preset of PRESETS) {
    // Click preset button (still works in DOM even when opacity: 0!)
    await send('Runtime.evaluate', {
      expression: `(() => {
        const btns = [...document.querySelectorAll('.pg-panel button')];
        btns.find((b) => b.textContent?.trim() === '${preset.btn}')?.click();
      })()`,
    });
    await sleep(350);

    const frameRgbas = [];
    for (let f = 0; f < 2; f++) {
      // Subtle lively bob without turning away from adorable 3/4 angle
      await sleep(f === 0 ? 120 : 360);

      const rectRes = await send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const r = document.querySelector('.cat-cursor-canvas').getBoundingClientRect();
          return { x: Math.max(0, r.x), y: Math.max(0, r.y), w: r.width, h: r.height };
        })()`,
      });
      const r = rectRes.result.value;

      const { data: pngB64 } = await send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 1 },
      });

      // Crop non-transparent bbox & resample cleanly to 48x48 inside browser canvas
      const rgbaRes = await send('Runtime.evaluate', {
        awaitPromise: true,
        returnByValue: true,
        expression: `(async () => {
          const img = new Image();
          img.src = 'data:image/png;base64,${pngB64}';
          await new Promise((ok) => { img.onload = ok; });
          const c = document.createElement('canvas');
          c.width = img.width; c.height = img.height;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0);
          const d = ctx.getImageData(0, 0, c.width, c.height).data;
          let minX = c.width, minY = c.height, maxX = -1, maxY = -1;
          for (let y = 0; y < c.height; y++) {
            for (let x = 0; x < c.width; x++) {
              const a = d[(y * c.width + x) * 4 + 3];
              if (a > 24) {
                if (x < minX) minX = x;
                if (y < minY) minY = y;
                if (x > maxX) maxX = x;
                if (y > maxY) maxY = y;
              }
            }
          }
          if (maxX < minX) { minX = 0; minY = 0; maxX = c.width - 1; maxY = c.height - 1; }
          const bw = maxX - minX + 1;
          const bh = maxY - minY + 1;
          const side = Math.max(bw, bh);
          const pad = Math.ceil(side * 0.08);
          const out = document.createElement('canvas');
          out.width = ${CURSOR_SIZE}; out.height = ${CURSOR_SIZE};
          const octx = out.getContext('2d');
          octx.imageSmoothingEnabled = true;
          octx.imageSmoothingQuality = 'high';
          const targetSpan = ${CURSOR_SIZE} - 4;
          const scale = targetSpan / (side + pad * 2);
          const dw = bw * scale;
          const dh = bh * scale;
          const dx = (${CURSOR_SIZE} - dw) / 2;
          const dy = (${CURSOR_SIZE} - dh) / 2;
          octx.drawImage(c, minX, minY, bw, bh, dx, dy, dw, dh);
          return {
            rgba: Array.from(octx.getImageData(0, 0, ${CURSOR_SIZE}, ${CURSOR_SIZE}).data),
            preview: out.toDataURL('image/png'),
          };
        })()`,
      });

      const { rgba, preview } = rgbaRes.result.value;
      frameRgbas.push(buildCurBytes(new Uint8Array(rgba), CURSOR_SIZE, CURSOR_SIZE, HOTSPOT_X, HOTSPOT_Y));
      if (f === 0) previewCells.push({ label: preset.btn, dataUrl: preview });
    }

    const aniBytes = buildAniBytes(frameRgbas, 20);
    const outPath = join(OUT_DIR, `${preset.id}.ani`);
    writeFileSync(outPath, aniBytes);
    console.log(`SAVED ${preset.id}.ani (${(aniBytes.length / 1024).toFixed(1)} KB, 2 frames @ ${CURSOR_SIZE}px)`);
  }

  // Render preview contact sheet (both dark & light halves!)
  const sheetRes = await send('Runtime.evaluate', {
    awaitPromise: true,
    returnByValue: true,
    expression: `(async () => {
      const cells = ${JSON.stringify(previewCells)};
      const cw = 96, ch = 112;
      const c = document.createElement('canvas');
      c.width = cw * cells.length; c.height = ch * 2;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#f3f3f5'; ctx.fillRect(0, 0, c.width, ch);
      ctx.fillStyle = '#1d1e22'; ctx.fillRect(0, ch, c.width, ch);
      for (let i = 0; i < cells.length; i++) {
        const img = new Image();
        img.src = cells[i].dataUrl;
        await new Promise((ok) => { img.onload = ok; });
        ctx.drawImage(img, i * cw + 24, 16, 48, 48);
        ctx.drawImage(img, i * cw + 24, ch + 16, 48, 48);
        ctx.fillStyle = '#18181b';
        ctx.font = '600 12px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(cells[i].label, i * cw + 48, 86);
        ctx.fillStyle = '#f4f4f5';
        ctx.fillText(cells[i].label, i * cw + 48, ch + 86);
      }
      return c.toDataURL('image/png').split(',')[1];
    })()`,
  });
  writeFileSync(PREVIEW_OUT, Buffer.from(sheetRes.result.value, 'base64'));
  console.log(`SAVED preview: ${PREVIEW_OUT}`);

  ws.close();
} finally {
  proc.kill();
  server.close();
  await sleep(300);
  try { rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
