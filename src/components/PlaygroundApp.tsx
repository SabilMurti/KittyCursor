import React, { useEffect, useRef, useState } from 'react';
import { CatCursorStage, type CatCursorStageHandle } from './CatCursorStage';
import type { CatAnimState } from '../scene/catCursorRig';
import { computeSlapDurations, resolveAnimSpeeds } from '../scene/catProceduralAnimator';
import { renderAllPet3DThumbnails } from '../scene/pet3DThumbnails';
import { SPECIES_LIST } from '../scene/speciesCatalog';
import { LofiBeatPlayer } from '../utils/lofiBeat';
import {
  DEFAULT_ANIM_SPEEDS,
  DEFAULT_SETTINGS,
  EVT_DBLCLICK,
  EVT_LEFT_DOWN,
  EVT_LEFT_UP,
  EVT_MIDDLE_DOWN,
  EVT_RIGHT_DOWN,
  EVT_TYPE_TAP,
  EVT_WHEEL_DOWN,
  EVT_WHEEL_UP,
  FUR_PALETTES,
  type AccessoryType,
  type AnimSpeeds,
  type CatSettings,
  type CompanionMode,
  type FurStyle,
  type FurTheme,
  type OutlineStyle,
  type SpeciesId,
  type ToyMode,
} from '../types';

const RELEASES_URL = 'https://github.com/SabilMurti/KittyCursor/releases/latest';
const LATEST_API_URL = 'https://api.github.com/repos/SabilMurti/KittyCursor/releases/latest';
const ALLOWED_DL_PREFIX = 'https://github.com/SabilMurti/KittyCursor/releases/download/';
const DL_CACHE_KEY = 'kc_latest_dl_v1';
const REPO_URL = 'https://github.com/SabilMurti/KittyCursor';

interface LatestReleaseAsset {
  url: string;
  tag: string;
  sizeMb: string | null;
}

function isSafeDownloadUrl(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.startsWith(ALLOWED_DL_PREFIX) && raw.endsWith('_x64-setup.exe');
}

const THEME_PRESETS: Array<Exclude<FurTheme, 'custom'>> = [
  'orange', 'black', 'cream', 'calico', 'siamese', 'silver_tabby', 'gray', 'white',
];
const MODEL_OPTS: Array<{ id: FurStyle; label: string }> = [
  { id: 'fluffy', label: 'Fluffy 3D' },
  { id: 'smooth', label: 'Classic' },
];
const ACCESSORY_OPTS: Array<{ id: AccessoryType; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'bow', label: 'Bow' },
  { id: 'hat', label: 'Hat' },
  { id: 'glasses', label: 'Glasses' },
  { id: 'collar', label: 'Collar' },
];
const OUTLINE_OPTS: Array<{ id: OutlineStyle; label: string }> = [
  { id: 'normal', label: 'Normal' },
  { id: 'thin', label: 'Thin' },
  { id: 'none', label: 'None' },
];
const TOY_OPTS: Array<{ id: ToyMode; label: string }> = [
  { id: 'none', label: 'Off' },
  { id: 'yarn', label: 'Yarn' },
  { id: 'mouse', label: 'Mouse' },
  { id: 'feather', label: 'Feather' },
  { id: 'fish', label: 'Fish' },
  { id: 'surprise', label: 'Random' },
];
const COMPANION_MODE_OPTS: Array<{ id: CompanionMode; label: string }> = [
  { id: 'mini', label: 'Mini Clones' },
  { id: 'mixed', label: 'Mixed' },
];
const ACTION_BTNS: Array<{ state: CatAnimState; label: string }> = [
  { state: 'left_paw', label: 'Slap L' },
  { state: 'right_paw', label: 'Slap R' },
  { state: 'both_paws', label: 'Both' },
  { state: 'scroll_tail_whip', label: 'Tail Scroll' },
  { state: 'drag_grab', label: 'Drag' },
  { state: 'typing', label: 'Type' },
  { state: 'purr_turn', label: 'Belly Rub' },
  { state: 'groom', label: 'Groom' },
  { state: 'loaf', label: 'Loaf' },
  { state: 'knead', label: 'Knead' },
  { state: 'tail_chase', label: 'Tail Chase' },
  { state: 'scratch_ear', label: 'Scratch Ear' },
  { state: 'pounce', label: 'Pounce' },
  { state: 'eat', label: 'Eat' },
  { state: 'spin_fall', label: 'Dizzy' },
  { state: 'meow', label: 'Meow' },
  { state: 'stretch', label: 'Stretch' },
  { state: 'sleep', label: 'Sleep' },
];

export const PlaygroundApp: React.FC = () => {
  const stageRef = useRef<CatCursorStageHandle>(null);
  const playerRef = useRef<LofiBeatPlayer | null>(null);
  const fileDragRef = useRef<{ active: boolean; ox: number; oy: number }>({ active: false, ox: 0, oy: 0 });
  const lastMouseRef = useRef<{ x: number; y: number }>({ x: 640, y: 380 });

  const [settings, setSettings] = useState<CatSettings>({
    ...DEFAULT_SETTINGS,
    scale: 0.92,
    hideOsCursor: false,
    showHotspot: false,
    toyMode: 'yarn',
    musicBounce: true,
    windowPerch: false,
  });
  const [thumbs, setThumbs] = useState<Partial<Record<SpeciesId, string>>>({});
  const [curState, setCurState] = useState<CatAnimState>('idle');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [showAllSpeeds, setShowAllSpeeds] = useState(false);
  const [darkBg, setDarkBg] = useState(false);
  const [typingText, setTypingText] = useState('');
  const [filePos, setFilePos] = useState<{ x: number; y: number }>({ x: 26, y: 422 });
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [eqBars, setEqBars] = useState<number[]>([0, 0, 0, 0, 0, 0]);
  const [latestDl, setLatestDl] = useState<LatestReleaseAsset | null>(null);

  useEffect(() => {
    let cancelled = false;
    try {
      const cached = sessionStorage.getItem(DL_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as LatestReleaseAsset & { ts: number };
        if (Date.now() - parsed.ts < 600_000 && isSafeDownloadUrl(parsed.url)) {
          setLatestDl({ url: parsed.url, tag: parsed.tag, sizeMb: parsed.sizeMb });
          return;
        }
      }
    } catch {
      // ignore unavailable/corrupt sessionStorage
    }
    fetch(LATEST_API_URL, { headers: { Accept: 'application/vnd.github+json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data || !Array.isArray(data.assets)) return;
        const asset = data.assets.find(
          (a: { name?: string; browser_download_url?: string }) =>
            typeof a?.name === 'string' &&
            a.name.endsWith('_x64-setup.exe') &&
            isSafeDownloadUrl(a?.browser_download_url)
        );
        if (!asset) return;
        const next: LatestReleaseAsset = {
          url: asset.browser_download_url,
          tag: typeof data.tag_name === 'string' ? data.tag_name : 'latest',
          sizeMb: typeof asset.size === 'number' ? `${(asset.size / (1024 * 1024)).toFixed(1)} MB` : null,
        };
        setLatestDl(next);
        try {
          sessionStorage.setItem(DL_CACHE_KEY, JSON.stringify({ ...next, ts: Date.now() }));
        } catch {
          // ignore storage quota errors
        }
      })
      .catch(() => {
        // Fallback link stays RELEASES_URL
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const patch = (partial: Partial<CatSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      stageRef.current?.applySettings(next);
      return next;
    });
  };

  const animSpeeds = resolveAnimSpeeds(settings.animSpeeds);
  const slapTimings = computeSlapDurations(animSpeeds, false);
  const patchAnimSpeed = (partial: Partial<AnimSpeeds>) => {
    patch({ animSpeeds: { ...animSpeeds, ...partial } });
  };

  useEffect(() => {
    document.documentElement.dataset.theme = darkBg ? 'dark' : 'light';
  }, [darkBg]);

  useEffect(() => {
    renderAllPet3DThumbnails(DEFAULT_SETTINGS, (partial) => setThumbs((prev) => ({ ...prev, ...partial })))
      .then(setThumbs)
      .catch(() => {});
  }, []);

  // Built-in Web Audio Lo-Fi Beat Player feeding real analyser peaks into CatCursorStage
  useEffect(() => {
    const player = new LofiBeatPlayer();
    playerRef.current = player;
    const id = window.setInterval(() => {
      if (!player.isPlaying()) return;
      const frame = player.sample();
      stageRef.current?.setAudioPeak(frame.peak);
      setEqBars(frame.bars);
    }, 55);
    return () => {
      window.clearInterval(id);
      player.dispose();
      playerRef.current = null;
    };
  }, []);

  const toggleMusic = () => {
    const player = playerRef.current;
    if (!player) return;
    if (player.isPlaying()) {
      player.stop();
      setMusicPlaying(false);
      setEqBars([0, 0, 0, 0, 0, 0]);
      stageRef.current?.setAudioPeak(0);
    } else {
      if (!settings.musicBounce) patch({ musicBounce: true });
      player.start();
      setMusicPlaying(true);
    }
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      lastMouseRef.current = { x: e.clientX, y: e.clientY };
      stageRef.current?.handleInput(e.clientX, e.clientY, 0);
      if (fileDragRef.current.active) {
        const nx = Math.max(12, Math.min(window.innerWidth - 130, e.clientX - fileDragRef.current.ox));
        const ny = Math.max(76, Math.min(window.innerHeight - 130, e.clientY - fileDragRef.current.oy));
        setFilePos({ x: nx, y: ny });
      }
    };
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target?.closest('.pg-file-card')) {
        stageRef.current?.handleInput(e.clientX, e.clientY, EVT_LEFT_DOWN);
        return;
      }
      if (target?.closest('button, input, textarea, a, .pg-panel, .pg-widget')) return;
      const bit = e.button === 0 ? EVT_LEFT_DOWN : e.button === 2 ? EVT_RIGHT_DOWN : e.button === 1 ? EVT_MIDDLE_DOWN : 0;
      if (bit) stageRef.current?.handleInput(e.clientX, e.clientY, bit);
    };
    const onUp = (e: MouseEvent) => {
      if (e.button === 0) {
        if (fileDragRef.current.active) {
          fileDragRef.current.active = false;
          setIsDraggingFile(false);
        }
        stageRef.current?.handleInput(e.clientX, e.clientY, EVT_LEFT_UP);
      }
    };
    const onDbl = (e: MouseEvent) => {
      if ((e.target as HTMLElement)?.closest('button, input, textarea, a, .pg-panel, .pg-widget')) return;
      stageRef.current?.handleInput(e.clientX, e.clientY, EVT_DBLCLICK);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || (e.target as HTMLElement)?.closest('.pg-panel, .pg-widget')) return;
      stageRef.current?.handleInput(e.clientX, e.clientY, e.deltaY >= 0 ? EVT_WHEEL_DOWN : EVT_WHEEL_UP);
    };
    const onKey = () => {
      stageRef.current?.handleInput(lastMouseRef.current.x, lastMouseRef.current.y, EVT_TYPE_TAP);
    };
    const onCtx = (e: MouseEvent) => {
      if (!(e.target as HTMLElement)?.closest('button, input, textarea, a, .pg-panel, .pg-widget')) e.preventDefault();
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    window.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('dblclick', onDbl);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onKey);
    window.addEventListener('contextmenu', onCtx);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('dblclick', onDbl);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('contextmenu', onCtx);
    };
  }, []);

  const pct = (v: number, min: number, max: number) =>
    `${Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100)).toFixed(1)}%`;

  return (
    <div className={`pg-shell ${settings.hideOsCursor ? 'is-cursor-hidden' : ''}`}>
      <CatCursorStage
        ref={stageRef}
        initialSettings={settings}
        className="pg-stage"
        onStateChange={setCurState}
      />

      <header className="pg-topbar pg-ui">
        <div className="pg-brand">
          <span className="pg-logo">
            {thumbs[settings.species] && <img src={thumbs[settings.species]} alt="" style={{ width: 26, height: 26, objectFit: 'contain' }} />}
          </span>
          <div>
            <strong>KittyCursor</strong>
            <span className="pg-state-pill">{curState.replace(/_/g, ' ')}</span>
          </div>
        </div>
        <div className="pg-top-actions">
          <button type="button" className={`pg-icon-btn ${settings.hideOsCursor ? 'is-active' : ''}`} onClick={() => patch({ hideOsCursor: !settings.hideOsCursor })}>
            {settings.hideOsCursor ? 'Show Arrow' : 'Hide Arrow'}
          </button>
          <button type="button" className="pg-icon-btn" onClick={() => patch({ sfxEnabled: !settings.sfxEnabled })}>
            {settings.sfxEnabled ? 'SFX On' : 'Muted'}
          </button>
          <button type="button" className="pg-icon-btn" onClick={() => setDarkBg((d) => !d)}>
            {darkBg ? 'Light' : 'Dark'}
          </button>
          <button type="button" className={`pg-icon-btn ${drawerOpen ? 'is-active' : ''}`} onClick={() => setDrawerOpen((o) => !o)}>
            {drawerOpen ? 'Close' : 'Customize'}
          </button>
          <a
            className="pg-btn-primary"
            href={latestDl ? latestDl.url : RELEASES_URL}
            title={
              latestDl
                ? `Direct download KittyCursor ${latestDl.tag}${latestDl.sizeMb ? ` (${latestDl.sizeMb})` : ''}`
                : 'Download latest KittyCursor installer for Windows'
            }
            {...(latestDl ? { download: '' } : { target: '_blank', rel: 'noreferrer' })}
          >
            {latestDl ? `Download ${latestDl.tag}` : 'Download'}
          </a>
          <a className="pg-icon-btn" href={REPO_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>
      </header>

      <section className="pg-hero-copy">
        <h1>12 adorable 3D sticker pets<br />for your desktop.</h1>
        <p>Click to slap, drag <code>document.txt</code>, type below for the 3D keyboard, or play the Lo-Fi beat to test Music Bounce.</p>
      </section>

      {/* Interactive Practice Desk (Text Input, Lo-Fi Music Player, Draggable document.txt) */}
      <div className="pg-desk pg-ui">
        <div className="pg-widget pg-type-widget">
          <span className="pg-widget-title">Typing Practice (3D Keyboard)</span>
          <input
            type="text"
            className="pg-text-input"
            value={typingText}
            onChange={(e) => setTypingText(e.target.value)}
            placeholder="Type here to trigger 3D keyboard..."
            aria-label="Type here to trigger 3D keyboard"
          />
        </div>

        <div className="pg-widget pg-music-widget">
          <button type="button" className={`pg-play-btn ${musicPlaying ? 'is-playing' : ''}`} onClick={toggleMusic}>
            {musicPlaying ? 'Pause' : 'Play Beat'}
          </button>
          <div className="pg-music-meta">
            <strong>Kitty Lo-Fi (92 BPM)</strong>
            <span>{musicPlaying ? 'Driving Music Beat Bounce!' : 'Test beat dance & anti-sleep'}</span>
          </div>
          <div className="pg-eq" aria-hidden="true">
            {eqBars.map((b, i) => (
              <span key={i} style={{ height: `${Math.max(18, Math.round(b * 100))}%` }} />
            ))}
          </div>
        </div>
      </div>

      {/* Draggable file card for practicing Hind-Leg Drag Walk */}
      <div
        role="button"
        tabIndex={0}
        className={`pg-file-card pg-ui ${isDraggingFile ? 'is-dragging' : ''}`}
        style={{ left: filePos.x, top: filePos.y }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          fileDragRef.current = {
            active: true,
            ox: e.clientX - filePos.x,
            oy: e.clientY - filePos.y,
          };
          setIsDraggingFile(true);
        }}
      >
        <div className="pg-file-icon" aria-hidden="true">
          <span className="pg-file-fold" />
          <span className="pg-file-lines" />
        </div>
        <span className="pg-file-name">document.txt</span>
        <span className="pg-file-hint">Drag me!</span>
      </div>

      {drawerOpen && (
        <aside className="pg-panel pg-ui">
          <div className="pg-section">
            <span className="pg-label">3D Pets (12 Species)</span>
            <div className="kc-pet-grid kc-pet-grid-pg">
              {SPECIES_LIST.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  title={sp.label}
                  className={`kc-pet-card ${settings.species === sp.id ? 'is-active' : ''}`}
                  onClick={() => patch({ species: sp.id })}
                >
                  {thumbs[sp.id] ? (
                    <img src={thumbs[sp.id]} alt={sp.label} draggable={false} />
                  ) : (
                    <span className="kc-pet-fallback" style={{ background: sp.body }} />
                  )}
                </button>
              ))}
            </div>
          </div>

          <div className="pg-section">
            <span className="pg-label">Size &amp; Cursor Offset</span>
            <label className="pg-slider">
              <span>Size <strong>{Math.round(settings.scale * 100)}%</strong></span>
              <input
                type="range"
                min={0.35}
                max={1.6}
                step={0.05}
                value={settings.scale}
                style={{ '--pg-pct': pct(settings.scale, 0.35, 1.6) } as React.CSSProperties}
                onChange={(e) => patch({ scale: parseFloat(e.target.value) })}
              />
            </label>
            <label className="pg-slider">
              <span>Cursor Offset <strong>{Math.round(settings.offsetPx)}px</strong></span>
              <input
                type="range"
                min={0}
                max={48}
                step={2}
                value={settings.offsetPx}
                style={{ '--pg-pct': pct(settings.offsetPx, 0, 48) } as React.CSSProperties}
                onChange={(e) => patch({ offsetPx: parseFloat(e.target.value) })}
              />
            </label>
          </div>

          {settings.species === 'cat' && (
            <>
              <div className="pg-section">
                <span className="pg-label">3D Model</span>
                <div className="pg-seg">
                  {MODEL_OPTS.map((o) => (
                    <button key={o.id} type="button" className={(settings.furStyle === 'smooth' ? 'smooth' : 'fluffy') === o.id ? 'is-active' : ''} onClick={() => patch({ furStyle: o.id })}>
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pg-section">
                <span className="pg-label">Cat Coat</span>
                <div className="pg-pill-wrap">
                  {THEME_PRESETS.map((id) => (
                    <button key={id} type="button" className={`pg-pill ${settings.furTheme === id ? 'is-active' : ''}`} onClick={() => patch({ furTheme: id })}>
                      <span className="pg-swatch" style={{ background: FUR_PALETTES[id].swatch }} />
                      {FUR_PALETTES[id].label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="pg-section">
            <span className="pg-label">Accessory</span>
            <div className="pg-pill-wrap">
              {ACCESSORY_OPTS.map((o) => (
                <button key={o.id} type="button" className={`pg-pill ${settings.accessory === o.id ? 'is-active' : ''}`} onClick={() => patch({ accessory: o.id })}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pg-section">
            <span className="pg-label">Toy</span>
            <div className="pg-pill-wrap">
              {TOY_OPTS.map((o) => (
                <button key={o.id} type="button" className={`pg-pill ${settings.toyMode === o.id ? 'is-active' : ''}`} onClick={() => patch({ toyMode: o.id })}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pg-section">
            <span className="pg-label">3D Companions</span>
            <div className="pg-seg">
              {[0, 1, 2].map((n) => (
                <button key={n} type="button" className={settings.companionCount === n ? 'is-active' : ''} onClick={() => patch({ companionCount: n })}>
                  {n === 0 ? 'Solo' : `+${n}`}
                </button>
              ))}
            </div>
            {settings.companionCount > 0 && (
              <div className="pg-seg" style={{ marginTop: 6 }}>
                {COMPANION_MODE_OPTS.map((o) => (
                  <button key={o.id} type="button" className={settings.companionMode === o.id ? 'is-active' : ''} onClick={() => patch({ companionMode: o.id })}>
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="pg-section">
            <span className="pg-label">Outline</span>
            <div className="pg-seg">
              {OUTLINE_OPTS.map((o) => (
                <button key={o.id} type="button" className={settings.outlineStyle === o.id ? 'is-active' : ''} onClick={() => patch({ outlineStyle: o.id })}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pg-section">
            <div className="pg-row-between">
              <span className="pg-label">Animation Speed</span>
              <button type="button" className="pg-mini-link" onClick={() => patch({ animSpeeds: { ...DEFAULT_ANIM_SPEEDS } })}>
                Reset
              </button>
            </div>
            <label className="pg-slider">
              <span>Master <strong>{animSpeeds.global.toFixed(2)}×</strong></span>
              <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.global} style={{ '--pg-pct': pct(animSpeeds.global, 0.4, 2.5) } as React.CSSProperties} onChange={(e) => patchAnimSpeed({ global: parseFloat(e.target.value) })} />
            </label>
            <label className="pg-slider">
              <span>Slap Up <strong>{Math.round(slapTimings.up * 1000)} ms</strong></span>
              <input type="range" min={0.4} max={3.0} step={0.05} value={animSpeeds.slapUp} style={{ '--pg-pct': pct(animSpeeds.slapUp, 0.4, 3.0) } as React.CSSProperties} onChange={(e) => patchAnimSpeed({ slapUp: parseFloat(e.target.value) })} />
            </label>
            <label className="pg-slider">
              <span>Slap Down <strong>{Math.round(slapTimings.down * 1000)} ms</strong></span>
              <input type="range" min={0.4} max={3.0} step={0.05} value={animSpeeds.slapDown} style={{ '--pg-pct': pct(animSpeeds.slapDown, 0.4, 3.0) } as React.CSSProperties} onChange={(e) => patchAnimSpeed({ slapDown: parseFloat(e.target.value) })} />
            </label>
            <button type="button" className="pg-mini-link" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAllSpeeds((v) => !v)}>
              {showAllSpeeds ? 'Hide extra speeds' : 'All animation speeds…'}
            </button>
            {showAllSpeeds && (
              <>
                <label className="pg-slider">
                  <span>Walk &amp; Run <strong>{animSpeeds.walkRun.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.walkRun} style={{ '--pg-pct': pct(animSpeeds.walkRun, 0.4, 2.5) } as React.CSSProperties} onChange={(e) => patchAnimSpeed({ walkRun: parseFloat(e.target.value) })} />
                </label>
                <label className="pg-slider">
                  <span>Scroll <strong>{animSpeeds.scroll.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.scroll} style={{ '--pg-pct': pct(animSpeeds.scroll, 0.4, 2.5) } as React.CSSProperties} onChange={(e) => patchAnimSpeed({ scroll: parseFloat(e.target.value) })} />
                </label>
                <label className="pg-slider">
                  <span>Drag <strong>{animSpeeds.drag.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.drag} style={{ '--pg-pct': pct(animSpeeds.drag, 0.4, 2.5) } as React.CSSProperties} onChange={(e) => patchAnimSpeed({ drag: parseFloat(e.target.value) })} />
                </label>
                <label className="pg-slider">
                  <span>Idle &amp; Sleep <strong>{animSpeeds.idle.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.idle} style={{ '--pg-pct': pct(animSpeeds.idle, 0.4, 2.5) } as React.CSSProperties} onChange={(e) => patchAnimSpeed({ idle: parseFloat(e.target.value) })} />
                </label>
                <label className="pg-slider">
                  <span>Tricks <strong>{animSpeeds.tricks.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.tricks} style={{ '--pg-pct': pct(animSpeeds.tricks, 0.4, 2.5) } as React.CSSProperties} onChange={(e) => patchAnimSpeed({ tricks: parseFloat(e.target.value) })} />
                </label>
                <label className="pg-slider">
                  <span>Reactions <strong>{animSpeeds.reactions.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.reactions} style={{ '--pg-pct': pct(animSpeeds.reactions, 0.4, 2.5) } as React.CSSProperties} onChange={(e) => patchAnimSpeed({ reactions: parseFloat(e.target.value) })} />
                </label>
              </>
            )}
          </div>
        </aside>
      )}

      <footer className="pg-dock pg-ui">
        <div className="pg-dock-scroll">
          {ACTION_BTNS.map((a) => (
            <button key={a.state} type="button" className="pg-dock-btn" onClick={() => stageRef.current?.triggerAnim(a.state)}>
              {a.label}
            </button>
          ))}
        </div>
      </footer>
    </div>
  );
};
