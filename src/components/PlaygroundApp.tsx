import React, { useEffect, useRef, useState } from 'react';
import {
  Bone,
  Cat,
  Download,
  Github,
  Moon,
  MousePointer2,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CatAnimState } from '../scene/catCursorRig';
import { SPECIES_LIST } from '../scene/speciesCatalog';
import {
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
  type CatSettings,
  type CompanionMode,
  type FurStyle,
  type FurTheme,
  type FxStyle,
  type OutlineStyle,
  type RendererMode,
  type ToyMode,
} from '../types';
import { CatCursorStage, type CatCursorStageHandle } from './CatCursorStage';
import { SpriteCompanionStage } from './SpriteCompanionStage';

const REPO_URL = 'https://github.com/SabilMurti/KittyCursor';
const RELEASES_URL = `${REPO_URL}/releases/latest`;

const THEME_PRESETS: Array<Exclude<FurTheme, 'custom'>> = [
  'orange',
  'black',
  'cream',
  'calico',
  'siamese',
  'silver_tabby',
  'gray',
  'white',
];
const THEME_LABELS: Record<Exclude<FurTheme, 'custom'>, string> = {
  orange: 'Orange',
  black: 'Tuxedo',
  cream: 'Cream',
  calico: 'Calico',
  siamese: 'Siamese',
  silver_tabby: 'Silver',
  gray: 'Gray',
  white: 'White',
};
const RENDERER_OPTS: Array<{ id: RendererMode; label: string }> = [
  { id: 'sprite2d', label: '2D Animals' },
  { id: '3d', label: '3D Cat' },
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
  { id: 'normal', label: 'Sticker' },
  { id: 'thin', label: 'Thin' },
  { id: 'none', label: 'Off' },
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
  { id: 'mini', label: 'Mini' },
  { id: 'mixed', label: 'Mixed' },
];
const FX_OPTS: Array<{ id: FxStyle; label: string }> = [
  { id: 'minimal', label: 'Minimal' },
  { id: 'soft', label: 'Soft' },
  { id: 'off', label: 'Off' },
];
const ANIMS: Array<{ id: CatAnimState; label: string }> = [
  { id: 'left_paw', label: 'Slap L' },
  { id: 'both_paws', label: 'Both' },
  { id: 'drag_grab', label: 'Drag' },
  { id: 'groom', label: 'Groom' },
  { id: 'loaf', label: 'Loaf' },
  { id: 'knead', label: 'Knead' },
  { id: 'tail_chase', label: 'Tail Chase' },
  { id: 'scratch_ear', label: 'Scratch Ear' },
  { id: 'pounce', label: 'Pounce' },
  { id: 'eat', label: 'Eat' },
  { id: 'purr_turn', label: 'Belly Rub' },
  { id: 'spin_fall', label: 'Dizzy' },
  { id: 'meow', label: 'Meow' },
  { id: 'stretch', label: 'Stretch' },
  { id: 'sleep', label: 'Sleep' },
];

const INITIAL_PLAYGROUND_SETTINGS: CatSettings = {
  ...DEFAULT_SETTINGS,
  scale: 0.92,
  toyMode: 'yarn',
  fxStyle: 'minimal',
  fxEnabled: true,
  hideOsCursor: false,
  showHotspot: false,
  sfxEnabled: true,
  sfxVolume: 0.45,
};

export const PlaygroundApp: React.FC = () => {
  const stageRef = useRef<CatCursorStageHandle>(null);
  const [settings, setSettings] = useState<CatSettings>(INITIAL_PLAYGROUND_SETTINGS);
  const [activeState, setActiveState] = useState<CatAnimState>('idle');
  const [dark, setDark] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [hidePointer, setHidePointer] = useState(false);
  const [beatDemo, setBeatDemo] = useState(false);
  const [bowlDemo, setBowlDemo] = useState(false);

  const patch = (partial: Partial<CatSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      if (partial.fxStyle !== undefined) next.fxEnabled = partial.fxStyle !== 'off';
      stageRef.current?.applySettings(next);
      return next;
    });
  };

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      stageRef.current?.handleInput(e.clientX, e.clientY, 0);
    };
    const onDown = (e: PointerEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest('.pg-ui')) return;
      const flag = e.button === 2 ? EVT_RIGHT_DOWN : e.button === 1 ? EVT_MIDDLE_DOWN : EVT_LEFT_DOWN;
      stageRef.current?.handleInput(e.clientX, e.clientY, flag);
    };
    const onUp = (e: PointerEvent) => {
      stageRef.current?.handleInput(e.clientX, e.clientY, EVT_LEFT_UP);
    };
    const onDbl = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest('.pg-ui')) return;
      stageRef.current?.handleInput(e.clientX, e.clientY, EVT_DBLCLICK);
    };
    const onWheel = (e: WheelEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest('.pg-ui')) return;
      const flag = e.deltaY > 0 ? EVT_WHEEL_DOWN : EVT_WHEEL_UP;
      stageRef.current?.handleInput(e.clientX, e.clientY, flag);
    };
    const onContext = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (!el?.closest('.pg-ui')) e.preventDefault();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || !settings.typingRhythm) return;
      stageRef.current?.handleInput(window.innerWidth * 0.42, window.innerHeight * 0.48, EVT_TYPE_TAP);
    };
    const onResize = () => stageRef.current?.clampBounds();

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('dblclick', onDbl);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('contextmenu', onContext);
    window.addEventListener('keydown', onKeyDown, { passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('dblclick', onDbl);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('contextmenu', onContext);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [settings.typingRhythm]);

  useEffect(() => {
    if (!beatDemo) {
      stageRef.current?.setAudioPeak(0);
      return;
    }
    const id = window.setInterval(() => {
      const t = performance.now() / 1000;
      const pulse = Math.pow(Math.abs(Math.sin(t * Math.PI * 2.0)), 3);
      stageRef.current?.setAudioPeak(pulse * 0.82);
    }, 45);
    return () => window.clearInterval(id);
  }, [beatDemo]);

  return (
    <div className={`pg-shell ${hidePointer ? 'is-cursor-hidden' : ''}`}>
      {/* Live cat stage rendered directly from the desktop app source */}
      {settings.rendererMode === '3d' ? (
        <CatCursorStage
          ref={stageRef}
          className="pg-stage"
          initialSettings={settings}
          initialPos={{ x: typeof window !== 'undefined' ? window.innerWidth * 0.42 : 520, y: typeof window !== 'undefined' ? window.innerHeight * 0.48 : 340 }}
          onStateChange={setActiveState}
        />
      ) : (
        <SpriteCompanionStage
          ref={stageRef}
          className="pg-stage"
          initialSettings={settings}
          onStateChange={setActiveState}
        />
      )}

      {/* Minimal top bar */}
      <header className="pg-topbar pg-ui">
        <div className="pg-brand">
          <span className="pg-logo" aria-hidden="true">
            <Cat size={18} />
          </span>
          <div>
            <strong>KittyCursor</strong>
            <span className="pg-state-pill">{activeState.replace('_', ' ')}</span>
          </div>
        </div>

        <nav className="pg-top-actions">
          <button
            type="button"
            className={`pg-icon-btn ${hidePointer ? 'is-active' : ''}`}
            onClick={() => setHidePointer((v) => !v)}
            title="Hide native browser cursor inside playground"
          >
            <MousePointer2 size={15} />
            <span className="pg-btn-label">{hidePointer ? 'Show Arrow' : 'Hide Arrow'}</span>
          </button>
          <button
            type="button"
            className="pg-icon-btn"
            onClick={() => patch({ sfxEnabled: !settings.sfxEnabled })}
            title="Toggle sound effects"
          >
            {settings.sfxEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
          <button
            type="button"
            className="pg-icon-btn"
            onClick={() => setDark((d) => !d)}
            title="Switch light / dark studio"
          >
            {dark ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            type="button"
            className={`pg-icon-btn ${panelOpen ? 'is-active' : ''}`}
            onClick={() => setPanelOpen((o) => !o)}
            title="Toggle controls"
          >
            {panelOpen ? <X size={15} /> : <SlidersHorizontal size={15} />}
            <span className="pg-btn-label">Customize</span>
          </button>
          <a className="pg-btn-primary" href={RELEASES_URL} target="_blank" rel="noreferrer">
            <Download size={14} />
            <span>Windows</span>
          </a>
          <a className="pg-icon-btn" href={REPO_URL} target="_blank" rel="noreferrer" title="GitHub Repository">
            <Github size={16} />
          </a>
        </nav>
      </header>

      {/* Hero hint centered cleanly in the open canvas */}
      <div className="pg-hero-copy">
        <h1>12 procedural sticker pets for your desktop.</h1>
        <p>
          Try 2D Animals (zero WebGL) or Fluffy 3D Cat — click to slap, wiggle for Laser Pounce,
          spawn +2 companions, place the Food Bowl, or play with Yarn, Mouse, Feather &amp; Fish.
        </p>
        <div className="pg-hint-row">
          <span><kbd>Click</kbd> Slap</span>
          <span><kbd>Right Click</kbd> Right Paw</span>
          <span><kbd>Scroll</kbd> Scratch / Whip</span>
          <span><kbd>Rub ↔</kbd> Belly Rub</span>
          <span><kbd>Shake Fast</kbd> Dizzy</span>
          <span><kbd>Hold + Drag</kbd> Play Bow</span>
        </div>
      </div>

      {/* Collapsible Studio Controls Panel */}
      {panelOpen && (
        <aside className="pg-panel pg-ui" aria-label="KittyCursor Controls">
          <div className="pg-section">
            <span className="pg-label">Renderer</span>
            <div className="pg-seg">
              {RENDERER_OPTS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className={settings.rendererMode === o.id ? 'is-active' : ''}
                  onClick={() => patch({ rendererMode: o.id })}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {settings.rendererMode === 'sprite2d' && (
            <div className="pg-section">
              <span className="pg-label">Animal (12 Species)</span>
              <div className="pg-pill-wrap">
                {SPECIES_LIST.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    className={`pg-pill ${settings.species === sp.id ? 'is-active' : ''}`}
                    onClick={() => patch({ species: sp.id })}
                  >
                    <span className="pg-swatch" style={{ background: sp.body }} />
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {(settings.rendererMode === '3d' || settings.species === 'cat') && (
            <div className="pg-section">
              <span className="pg-label">Cat Coat</span>
              <div className="pg-pill-wrap">
                {THEME_PRESETS.map((id) => {
                  const p = FUR_PALETTES[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`pg-pill ${settings.furTheme === id ? 'is-active' : ''}`}
                      onClick={() => patch({ furTheme: id })}
                    >
                      <span className="pg-swatch" style={{ background: p.swatch }} />
                      {THEME_LABELS[id]}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className={`pg-pill ${settings.furTheme === 'custom' ? 'is-active' : ''}`}
                  onClick={() => patch({ furTheme: 'custom' })}
                >
                  <span className="pg-swatch" style={{ background: settings.customFurHex }} />
                  Custom
                </button>
              </div>
              {settings.furTheme === 'custom' && (
                <div className="pg-colors">
                  <label>
                    Fur <input type="color" value={settings.customFurHex} onChange={(e) => patch({ customFurHex: e.target.value })} />
                  </label>
                  <label>
                    Stripe <input type="color" value={settings.customStripeHex} onChange={(e) => patch({ customStripeHex: e.target.value })} />
                  </label>
                </div>
              )}
            </div>
          )}

          {settings.rendererMode === '3d' && (
            <div className="pg-section">
              <span className="pg-label">3D Model</span>
              <div className="pg-seg">
                {MODEL_OPTS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={(settings.furStyle === 'smooth' ? 'smooth' : 'fluffy') === o.id ? 'is-active' : ''}
                    onClick={() => patch({ furStyle: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="pg-section">
            <span className="pg-label">Accessory</span>
            <div className="pg-pill-wrap">
              {ACCESSORY_OPTS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className={`pg-pill ${settings.accessory === o.id ? 'is-active' : ''}`}
                  onClick={() => patch({ accessory: o.id })}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pg-section pg-two-col">
            <div>
              <span className="pg-label">Outline</span>
              <div className="pg-seg">
                {OUTLINE_OPTS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={settings.outlineStyle === o.id ? 'is-active' : ''}
                    onClick={() => patch({ outlineStyle: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="pg-label">FX Style</span>
              <div className="pg-seg">
                {FX_OPTS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={settings.fxStyle === o.id ? 'is-active' : ''}
                    onClick={() => patch({ fxStyle: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pg-section">
            <div className="pg-row-between">
              <span className="pg-label">Desktop Toy</span>
              {settings.toyMode !== 'none' && (
                <button type="button" className="pg-mini-link" onClick={() => stageRef.current?.resetToy?.()}>
                  <RotateCcw size={11} /> Reset
                </button>
              )}
            </div>
            <div className="pg-pill-wrap">
              {TOY_OPTS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className={`pg-pill ${settings.toyMode === o.id ? 'is-active' : ''}`}
                  onClick={() => patch({ toyMode: o.id })}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {settings.rendererMode === 'sprite2d' && (
            <div className="pg-section">
              <span className="pg-label">Companions</span>
              <div className="pg-seg">
                {[0, 1, 2].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={settings.companionCount === n ? 'is-active' : ''}
                    onClick={() => patch({ companionCount: n })}
                  >
                    {n === 0 ? 'Solo' : `+${n}`}
                  </button>
                ))}
              </div>
              {settings.companionCount > 0 && (
                <div className="pg-seg" style={{ marginTop: 6 }}>
                  {COMPANION_MODE_OPTS.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      className={settings.companionMode === o.id ? 'is-active' : ''}
                      onClick={() => patch({ companionMode: o.id })}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="pg-section">
            <label className="pg-slider">
              <span>Size <strong>{Math.round(settings.scale * 100)}%</strong></span>
              <input type="range" min={0.4} max={1.5} step={0.02} value={settings.scale} onChange={(e) => patch({ scale: Number(e.target.value) })} />
            </label>
            <label className="pg-slider">
              <span>Spring <strong>{settings.speed.toFixed(1)}×</strong></span>
              <input type="range" min={0.5} max={1.8} step={0.1} value={settings.speed} onChange={(e) => patch({ speed: Number(e.target.value) })} />
            </label>
            <label className="pg-slider">
              <span>3D Tilt <strong>{Math.round(settings.tiltStrength * 100)}%</strong></span>
              <input type="range" min={0} max={1} step={0.05} value={settings.tiltStrength} onChange={(e) => patch({ tiltStrength: Number(e.target.value) })} />
            </label>
          </div>

          <div className="pg-section pg-inline-toggles">
            <button
              type="button"
              className={`pg-pill ${settings.showBones ? 'is-active' : ''}`}
              onClick={() => patch({ showBones: !settings.showBones })}
            >
              <Bone size={13} /> Show Bones
            </button>
            <button
              type="button"
              className={`pg-pill ${beatDemo ? 'is-active' : ''}`}
              onClick={() => {
                const next = !beatDemo;
                setBeatDemo(next);
                patch({ musicBounce: next });
              }}
            >
              Beat Demo
            </button>
            <button
              type="button"
              className={`pg-pill ${bowlDemo ? 'is-active' : ''}`}
              onClick={() => {
                const next = !bowlDemo;
                setBowlDemo(next);
                stageRef.current?.setFeedState?.({
                  active: next,
                  durationMins: 30,
                  endsAtMs: next ? Date.now() + 30 * 60_000 : 0,
                  remainingSecs: next ? 1800 : 0,
                });
              }}
            >
              Food Bowl
            </button>
            <button
              type="button"
              className={`pg-pill ${settings.laserPounce ? 'is-active' : ''}`}
              onClick={() => patch({ laserPounce: !settings.laserPounce })}
            >
              Laser Pounce
            </button>
            <button
              type="button"
              className={`pg-pill ${settings.showHotspot ? 'is-active' : ''}`}
              onClick={() => patch({ showHotspot: !settings.showHotspot })}
            >
              Hotspot
            </button>
          </div>
        </aside>
      )}

      {/* Bottom animation trigger dock */}
      <footer className="pg-dock pg-ui" aria-label="Trigger animations">
        <div className="pg-dock-scroll">
          {ANIMS.map((a) => (
            <button
              key={a.id}
              type="button"
              className={`pg-dock-btn ${activeState === a.id ? 'is-active' : ''}`}
              onClick={() => stageRef.current?.triggerAnim(a.id)}
            >
              <Play size={10} />
              {a.label}
            </button>
          ))}
        </div>
      </footer>
    </div>
  );
};
