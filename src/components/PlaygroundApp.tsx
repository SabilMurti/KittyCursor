import React, { useEffect, useRef, useState } from 'react';
import { CatCursorStage, type CatCursorStageHandle } from './CatCursorStage';
import type { CatAnimState } from '../scene/catCursorRig';
import { computeSlapDurations, resolveAnimSpeeds } from '../scene/catProceduralAnimator';
import { renderAllPet3DThumbnails } from '../scene/pet3DThumbnails';
import { SPECIES_LIST } from '../scene/speciesCatalog';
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
const REPO_URL = 'https://github.com/SabilMurti/KittyCursor';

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
  const [settings, setSettings] = useState<CatSettings>({
    ...DEFAULT_SETTINGS,
    scale: 0.92,
    hideOsCursor: false,
    showHotspot: false,
    toyMode: 'yarn',
  });
  const [thumbs, setThumbs] = useState<Partial<Record<SpeciesId, string>>>({});
  const [curState, setCurState] = useState<CatAnimState>('idle');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [showAllSpeeds, setShowAllSpeeds] = useState(false);
  const [darkBg, setDarkBg] = useState(false);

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
    renderAllPet3DThumbnails(DEFAULT_SETTINGS, (partial) => setThumbs((prev) => ({ ...prev, ...partial }))).then(setThumbs).catch(() => {});
  }, []);

  useEffect(() => {
    const onMove = (e: MouseEvent) => stageRef.current?.handleInput(e.clientX, e.clientY, 0);
    const onDown = (e: MouseEvent) => {
      if ((e.target as HTMLElement)?.closest('button, input, a, .pg-panel')) return;
      const bit = e.button === 0 ? EVT_LEFT_DOWN : e.button === 2 ? EVT_RIGHT_DOWN : e.button === 1 ? EVT_MIDDLE_DOWN : 0;
      if (bit) stageRef.current?.handleInput(e.clientX, e.clientY, bit);
    };
    const onUp = (e: MouseEvent) => {
      if (e.button === 0) stageRef.current?.handleInput(e.clientX, e.clientY, EVT_LEFT_UP);
    };
    const onDbl = (e: MouseEvent) => {
      if ((e.target as HTMLElement)?.closest('button, input, a, .pg-panel')) return;
      stageRef.current?.handleInput(e.clientX, e.clientY, EVT_DBLCLICK);
    };
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || (e.target as HTMLElement)?.closest('.pg-panel')) return;
      stageRef.current?.handleInput(e.clientX, e.clientY, e.deltaY >= 0 ? EVT_WHEEL_DOWN : EVT_WHEEL_UP);
    };
    const onKey = () => stageRef.current?.handleInput(window.innerWidth * 0.5, window.innerHeight * 0.5, EVT_TYPE_TAP);
    const onCtx = (e: MouseEvent) => {
      if (!(e.target as HTMLElement)?.closest('button, input, a, .pg-panel')) e.preventDefault();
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
            {thumbs[settings.species] && <img src={thumbs[settings.species]} alt="" style={{ width: 24, height: 24, objectFit: 'contain' }} />}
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
          <a className="pg-btn-primary" href={RELEASES_URL} target="_blank" rel="noreferrer">
            Windows
          </a>
          <a className="pg-icon-btn" href={REPO_URL} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>
      </header>

      <section className="pg-hero-copy">
        <h1>12 adorable 3D sticker pets<br />for your desktop.</h1>
        <p>Full 3D cel-shaded companions — click to slap, drag in 360°, play with Yarn, Mouse, Feather &amp; Fish, or bring +2 mini friends.</p>
        <div className="pg-hint-row">
          <span><kbd>Click</kbd> Slap</span>
          <span><kbd>Right Click</kbd> Right Paw</span>
          <span><kbd>Scroll</kbd> Scratch / Whip</span>
          <span><kbd>Hold + Drag</kbd> 360° Play Bow</span>
        </div>
      </section>

      {drawerOpen && (
        <aside className="pg-panel">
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
              <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.global} onChange={(e) => patchAnimSpeed({ global: parseFloat(e.target.value) })} />
            </label>
            <label className="pg-slider">
              <span>Slap Up <strong>{Math.round(slapTimings.up * 1000)} ms</strong></span>
              <input type="range" min={0.4} max={3.0} step={0.05} value={animSpeeds.slapUp} onChange={(e) => patchAnimSpeed({ slapUp: parseFloat(e.target.value) })} />
            </label>
            <label className="pg-slider">
              <span>Slap Down <strong>{Math.round(slapTimings.down * 1000)} ms</strong></span>
              <input type="range" min={0.4} max={3.0} step={0.05} value={animSpeeds.slapDown} onChange={(e) => patchAnimSpeed({ slapDown: parseFloat(e.target.value) })} />
            </label>
            <button type="button" className="pg-mini-link" style={{ alignSelf: 'flex-start' }} onClick={() => setShowAllSpeeds((v) => !v)}>
              {showAllSpeeds ? 'Hide extra speeds' : 'All animation speeds…'}
            </button>
            {showAllSpeeds && (
              <>
                <label className="pg-slider">
                  <span>Walk &amp; Run <strong>{animSpeeds.walkRun.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.walkRun} onChange={(e) => patchAnimSpeed({ walkRun: parseFloat(e.target.value) })} />
                </label>
                <label className="pg-slider">
                  <span>Scroll <strong>{animSpeeds.scroll.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.scroll} onChange={(e) => patchAnimSpeed({ scroll: parseFloat(e.target.value) })} />
                </label>
                <label className="pg-slider">
                  <span>Drag <strong>{animSpeeds.drag.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.drag} onChange={(e) => patchAnimSpeed({ drag: parseFloat(e.target.value) })} />
                </label>
                <label className="pg-slider">
                  <span>Idle &amp; Sleep <strong>{animSpeeds.idle.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.idle} onChange={(e) => patchAnimSpeed({ idle: parseFloat(e.target.value) })} />
                </label>
                <label className="pg-slider">
                  <span>Tricks <strong>{animSpeeds.tricks.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.tricks} onChange={(e) => patchAnimSpeed({ tricks: parseFloat(e.target.value) })} />
                </label>
                <label className="pg-slider">
                  <span>Reactions <strong>{animSpeeds.reactions.toFixed(2)}×</strong></span>
                  <input type="range" min={0.4} max={2.5} step={0.05} value={animSpeeds.reactions} onChange={(e) => patchAnimSpeed({ reactions: parseFloat(e.target.value) })} />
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
