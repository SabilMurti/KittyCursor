import React, { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { CatAnimState } from '../scene/catCursorRig';
import { computeSlapDurations, resolveAnimSpeeds } from '../scene/catProceduralAnimator';
import { Pet3DGridLive } from './Pet3DGridLive';
import { SPECIES_LIST } from '../scene/speciesCatalog';
import {
  DEFAULT_ANIM_SPEEDS,
  DEFAULT_SETTINGS,
  FUR_PALETTES,
  type AccessoryType,
  type AnimSpeeds,
  type CatSettings,
  type CompanionMode,
  type FeedState,
  type FurStyle,
  type FurTheme,
  type FxStyle,
  type GpuMode,
  type OutlineStyle,
  type RestPosition,
  type ShellCursorMode,
  type ToyMode,
  type TypingMode,
  type UpdateInfo,
} from '../types';

type TabId = 'pets' | 'play' | 'audio' | 'system';

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'pets', label: 'Pets' },
  { id: 'play', label: 'Play' },
  { id: 'audio', label: 'Audio' },
  { id: 'system', label: 'System' },
];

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

const MODEL_OPTIONS: Array<{ id: FurStyle; label: string }> = [
  { id: 'fluffy', label: 'Fluffy' },
  { id: 'smooth', label: 'Classic' },
];

const ACCESSORY_OPTIONS: Array<{ id: AccessoryType; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'bow', label: 'Bow' },
  { id: 'hat', label: 'Hat' },
  { id: 'glasses', label: 'Glasses' },
  { id: 'collar', label: 'Collar' },
];

const OUTLINE_OPTIONS: Array<{ id: OutlineStyle; label: string }> = [
  { id: 'normal', label: 'Normal' },
  { id: 'thin', label: 'Thin' },
  { id: 'none', label: 'None' },
];

const COMPANION_MODE_OPTIONS: Array<{ id: CompanionMode; label: string }> = [
  { id: 'mini', label: 'Mini Clones' },
  { id: 'mixed', label: 'Mixed' },
];

const TOY_OPTIONS: Array<{ id: ToyMode; label: string }> = [
  { id: 'none', label: 'Off' },
  { id: 'yarn', label: 'Yarn' },
  { id: 'mouse', label: 'Mouse' },
  { id: 'feather', label: 'Feather' },
  { id: 'fish', label: 'Fish' },
  { id: 'surprise', label: 'Random' },
];

const FEED_PRESETS: Array<{ mins: number; label: string }> = [
  { mins: 15, label: '15m' },
  { mins: 30, label: '30m' },
  { mins: 60, label: '1h' },
  { mins: 120, label: '2h' },
  { mins: 0, label: '∞' },
];

const FX_OPTIONS: Array<{ id: FxStyle; label: string }> = [
  { id: 'minimal', label: 'Minimal' },
  { id: 'soft', label: 'Soft' },
  { id: 'off', label: 'Off' },
];

const SHELL_CURSOR_OPTIONS: Array<{ id: ShellCursorMode; label: string }> = [
  { id: 'cat', label: 'Cat .ani' },
  { id: 'os', label: 'OS Arrow' },
  { id: 'off', label: 'Off' },
];

const GPU_MODE_OPTIONS: Array<{ id: GpuMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'high', label: 'High' },
  { id: 'eco', label: 'Eco' },
];

const TYPING_MODE_OPTIONS: Array<{ id: TypingMode; label: string }> = [
  { id: 'any_key', label: 'Any Key' },
  { id: 'text_input', label: 'Text Input Only' },
];

const REST_POSITION_OPTIONS: Array<{ id: RestPosition; label: string }> = [
  { id: 'cursor', label: 'Here' },
  { id: 'bottom_right', label: 'Bottom R' },
  { id: 'bottom_left', label: 'Bottom L' },
  { id: 'top_right', label: 'Top R' },
  { id: 'top_left', label: 'Top L' },
];

const PREVIEW_ACTIONS: Array<{ state: CatAnimState; label: string }> = [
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

const APP_VERSION = '2.5.0';

function ToggleRow({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc?: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label className="kc-row">
      <div className="kc-row-copy">
        <span className="kc-row-label">{label}</span>
        {desc && <span className="kc-row-desc">{desc}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onChange}
        className={`kc-switch ${checked ? 'is-on' : ''}`}
      >
        <span className="kc-switch-knob" />
      </button>
    </label>
  );
}

function SliderRow({
  label,
  valueLabel,
  min,
  max,
  step,
  value,
  onChange,
}: {
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (val: number) => void;
}) {
  return (
    <div className="kc-slider">
      <div className="kc-slider-head">
        <span>{label}</span>
        <span className="kc-slider-val">{valueLabel}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ '--kc-pct': `${Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)).toFixed(1)}%` } as React.CSSProperties}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </div>
  );
}

export const SettingsApp: React.FC = () => {
  const [settings, setSettings] = useState<CatSettings>(DEFAULT_SETTINGS);
  const [tab, setTab] = useState<TabId>('pets');
  const [headerIcon, setHeaderIcon] = useState<string | null>(null);
  const [feedState, setFeedState] = useState<FeedState>({ active: false, durationMins: 0, endsAtMs: 0, remainingSecs: 0 });
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const meowRef = useRef<HTMLInputElement>(null);
  const purrRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);

  const flash = (msg: string) => {
    setNotice(msg);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setNotice(null), 2600);
  };

  useEffect(() => {
    invoke<CatSettings>('get_settings').then(setSettings).catch(() => flash('Could not load settings'));
    invoke<FeedState>('get_feed_state').then(setFeedState).catch(() => {});

    const unsubs = [
      listen<CatSettings>('settings-changed', (ev) => setSettings(ev.payload)),
      listen<FeedState>('feed-state', (ev) => setFeedState(ev.payload)),
      listen<UpdateInfo>('update-available', (ev) => setUpdateInfo(ev.payload)),
      listen<UpdateInfo>('update-checked', (ev) => {
        setCheckingUpdate(false);
        if (ev.payload.updateAvailable) {
          setUpdateInfo(ev.payload);
          flash(`Update v${ev.payload.latestVersion} available`);
        } else {
          setUpdateInfo(null);
          flash(`Up to date (v${ev.payload.currentVersion})`);
        }
      }),
      listen<string>('update-error', () => {
        setCheckingUpdate(false);
        flash('Update check failed');
      }),
    ];
    return () => {
      unsubs.forEach((p) => p.then((u) => u()));
    };
  }, []);

  const patch = (partial: Partial<CatSettings>) => {
    const next: CatSettings = { ...settings, ...partial };
    if (partial.shellCursorMode !== undefined) {
      next.restoreOnShell = partial.shellCursorMode !== 'off';
    }
    setSettings(next);
    invoke<CatSettings>('update_settings', { next })
      .then(setSettings)
      .catch((err) => {
        console.error('[SettingsApp] update_settings failed:', err);
        flash('Failed to save');
      });
  };

  const animSpeeds = resolveAnimSpeeds(settings.animSpeeds);
  const slapTimings = computeSlapDurations(animSpeeds, false);
  const patchAnimSpeed = (partial: Partial<AnimSpeeds>) => {
    patch({ animSpeeds: { ...animSpeeds, ...partial } });
  };

  const preview = (state: CatAnimState) => {
    invoke('preview_anim', { state }).catch(() => {});
  };

  const handleUploadSfx = (kind: 'meow' | 'purr', file: File | null) => {
    if (!file) return;
    file.arrayBuffer().then((buf) => {
      invoke<CatSettings>('save_custom_sfx', { kind, bytes: Array.from(new Uint8Array(buf)) })
        .then((s) => {
          setSettings(s);
          flash(`Saved custom ${kind}`);
        })
        .catch((err) => flash(String(err)));
    });
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kittycursor-profile.json';
    a.click();
    URL.revokeObjectURL(url);
    flash('Profile exported');
  };

  const handleImport = (file: File | null) => {
    if (!file) return;
    file.text().then((txt) => {
      try {
        const parsed = JSON.parse(txt) as Partial<CatSettings>;
        patch(parsed);
        flash('Profile imported');
      } catch {
        flash('Invalid JSON profile');
      }
    });
  };

  return (
    <div className="kc-app">
      <header className="kc-header">
        <div className="kc-brand">
          <div className="kc-brand-icon">
            {headerIcon ? (
              <img src={headerIcon} alt="" />
            ) : (
              <span />
            )}
          </div>
          <div>
            <h1>KittyCursor</h1>
            <p>{settings.enabled ? 'Living on your desktop' : 'Paused'}</p>
          </div>
        </div>
        <button
          type="button"
          className={`kc-power-pill ${settings.enabled ? 'is-on' : ''}`}
          onClick={() => patch({ enabled: !settings.enabled })}
        >
          <span className="kc-power-dot" />
          {settings.enabled ? 'Active' : 'Paused'}
        </button>
      </header>

      <nav className="kc-tabs" aria-label="Settings sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`kc-tab ${tab === t.id ? 'is-active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <main className="kc-scroll">
        {tab === 'pets' && (
          <>
            <section className="kc-card">
              <div className="kc-card-head">
                <h2>Choose Your 3D Pet</h2>
                <span className="kc-chip">{SPECIES_LIST.find((s) => s.id === settings.species)?.label}</span>
              </div>
              <Pet3DGridLive
                settings={settings}
                onSelect={(species) => patch({ species })}
                onActiveSnapshot={setHeaderIcon}
              />
            </section>

            {settings.species === 'cat' && (
              <section className="kc-card">
                <h2>Cat Coat &amp; Style</h2>
                <div className="kc-seg">
                  {MODEL_OPTIONS.map((o) => (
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
                <div className="kc-swatch-row">
                  {THEME_PRESETS.map((id) => {
                    const p = FUR_PALETTES[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        title={p.label}
                        className={`kc-swatch-btn ${settings.furTheme === id ? 'is-active' : ''}`}
                        onClick={() => patch({ furTheme: id })}
                      >
                        <span className="kc-swatch-dot" style={{ background: p.swatch }} />
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    title="Custom"
                    className={`kc-swatch-btn ${settings.furTheme === 'custom' ? 'is-active' : ''}`}
                    onClick={() => patch({ furTheme: 'custom' })}
                  >
                    <span className="kc-swatch-dot" style={{ background: settings.customFurHex }} />
                  </button>
                </div>
                {settings.furTheme === 'custom' && (
                  <div className="kc-color-row">
                    <label>
                      Fur <input type="color" value={settings.customFurHex} onChange={(e) => patch({ customFurHex: e.target.value })} />
                    </label>
                    <label>
                      Stripe <input type="color" value={settings.customStripeHex} onChange={(e) => patch({ customStripeHex: e.target.value })} />
                    </label>
                  </div>
                )}
              </section>
            )}

            <section className="kc-card">
              <h2>Accessories &amp; Friends</h2>
              <div className="kc-label">Accessory</div>
              <div className="kc-pills">
                {ACCESSORY_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`kc-pill ${settings.accessory === o.id ? 'is-active' : ''}`}
                    onClick={() => patch({ accessory: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <div className="kc-label">Sticker Outline</div>
              <div className="kc-seg">
                {OUTLINE_OPTIONS.map((o) => (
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
              <div className="kc-label">3D Companions (Babies / Friends)</div>
              <div className="kc-seg">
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
                <div className="kc-seg" style={{ marginTop: 8 }}>
                  {COMPANION_MODE_OPTIONS.map((o) => (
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
              <div className="kc-sliders">
                <SliderRow label="Size" valueLabel={`${Math.round(settings.scale * 100)}%`} min={0.35} max={1.6} step={0.05} value={settings.scale} onChange={(v) => patch({ scale: v })} />
                <SliderRow label="Cursor Offset" valueLabel={`${Math.round(settings.offsetPx)}px`} min={0} max={48} step={2} value={settings.offsetPx} onChange={(v) => patch({ offsetPx: v })} />
                <SliderRow label="Opacity" valueLabel={`${Math.round(settings.opacity * 100)}%`} min={0.35} max={1} step={0.05} value={settings.opacity} onChange={(v) => patch({ opacity: v })} />
              </div>
            </section>
          </>
        )}

        {tab === 'play' && (
          <>
            <section className="kc-card">
              <h2>Desktop Toys</h2>
              <div className="kc-pills">
                {TOY_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`kc-pill ${settings.toyMode === o.id ? 'is-active' : ''}`}
                    onClick={() => patch({ toyMode: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <ToggleRow
                label="Laser Pounce"
                desc="Wiggle the mouse back & forth nearby to crouch & leap"
                checked={settings.laserPounce}
                onChange={() => patch({ laserPounce: !settings.laserPounce })}
              />
            </section>

            <section className="kc-card">
              <div className="kc-card-head">
                <h2>Food Bowl (Keep Awake)</h2>
                <span className={`kc-chip ${feedState.active ? 'is-live' : ''}`}>
                  {feedState.active ? 'Active' : 'Off'}
                </span>
              </div>
              <span className="kc-hint">Click a duration, then left-click your desktop to place the bowl.</span>
              <div className="kc-seg">
                {FEED_PRESETS.map((p) => (
                  <button
                    key={p.mins}
                    type="button"
                    className={feedState.active && feedState.durationMins === p.mins ? 'is-active' : ''}
                    onClick={() => {
                      invoke<FeedState>('start_feed_mode', { minutes: p.mins })
                        .then((s) => {
                          setFeedState(s);
                          flash('Click desktop to place Food Bowl');
                        })
                        .catch(() => {});
                    }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {feedState.active && (
                <button
                  type="button"
                  className="kc-btn kc-btn-danger"
                  style={{ marginTop: 10 }}
                  onClick={() => invoke<FeedState>('stop_feed_mode').then(setFeedState).catch(() => {})}
                >
                  Pick Up Bowl
                </button>
              )}
            </section>

            <section className="kc-card">
              <div className="kc-card-head">
                <h2>Animation Speeds</h2>
                <button
                  type="button"
                  className="kc-chip-btn"
                  onClick={() => {
                    patch({ animSpeeds: { ...DEFAULT_ANIM_SPEEDS } });
                    flash('Animation speeds reset');
                  }}
                >
                  Reset
                </button>
              </div>
              <span className="kc-hint">
                Slap timing: <strong>{Math.round(slapTimings.up * 1000)} ms</strong> up ·{' '}
                <strong>{Math.round(slapTimings.down * 1000)} ms</strong> down ·{' '}
                <strong>{Math.round(slapTimings.total * 1000)} ms</strong> total
              </span>
              <div className="kc-sliders kc-sliders-tight">
                <SliderRow label="Master Speed" valueLabel={`${animSpeeds.global.toFixed(2)}×`} min={0.4} max={2.5} step={0.05} value={animSpeeds.global} onChange={(v) => patchAnimSpeed({ global: v })} />
                <SliderRow label="Slap Wind-Up (Up)" valueLabel={`${Math.round(slapTimings.up * 1000)} ms`} min={0.4} max={3.0} step={0.05} value={animSpeeds.slapUp} onChange={(v) => patchAnimSpeed({ slapUp: v })} />
                <SliderRow label="Slap Slam (Down)" valueLabel={`${Math.round(slapTimings.down * 1000)} ms`} min={0.4} max={3.0} step={0.05} value={animSpeeds.slapDown} onChange={(v) => patchAnimSpeed({ slapDown: v })} />
                <SliderRow label="Walk & Run" valueLabel={`${animSpeeds.walkRun.toFixed(2)}×`} min={0.4} max={2.5} step={0.05} value={animSpeeds.walkRun} onChange={(v) => patchAnimSpeed({ walkRun: v })} />
                <SliderRow label="Scroll (Scratch / Whip)" valueLabel={`${animSpeeds.scroll.toFixed(2)}×`} min={0.4} max={2.5} step={0.05} value={animSpeeds.scroll} onChange={(v) => patchAnimSpeed({ scroll: v })} />
                <SliderRow label="Drag (Play Bow)" valueLabel={`${animSpeeds.drag.toFixed(2)}×`} min={0.4} max={2.5} step={0.05} value={animSpeeds.drag} onChange={(v) => patchAnimSpeed({ drag: v })} />
                <SliderRow label="Idle & Sleep" valueLabel={`${animSpeeds.idle.toFixed(2)}×`} min={0.4} max={2.5} step={0.05} value={animSpeeds.idle} onChange={(v) => patchAnimSpeed({ idle: v })} />
                <SliderRow label="Tricks (Meow, Groom, Knead…)" valueLabel={`${animSpeeds.tricks.toFixed(2)}×`} min={0.4} max={2.5} step={0.05} value={animSpeeds.tricks} onChange={(v) => patchAnimSpeed({ tricks: v })} />
                <SliderRow label="Reactions (Belly Rub, Dizzy…)" valueLabel={`${animSpeeds.reactions.toFixed(2)}×`} min={0.4} max={2.5} step={0.05} value={animSpeeds.reactions} onChange={(v) => patchAnimSpeed({ reactions: v })} />
              </div>
            </section>

            <section className="kc-card">
              <h2>Try Animations</h2>
              <div className="kc-pills">
                {PREVIEW_ACTIONS.map((a) => (
                  <button key={a.state} type="button" className="kc-pill" onClick={() => preview(a.state)}>
                    {a.label}
                  </button>
                ))}
              </div>
            </section>
          </>
        )}

        {tab === 'audio' && (
          <>
            <section className="kc-card">
              <h2>Feel &amp; Reactions</h2>
              <div className="kc-sliders">
                <SliderRow label="Follow Speed" valueLabel={`${settings.speed.toFixed(1)}×`} min={0.5} max={1.8} step={0.1} value={settings.speed} onChange={(v) => patch({ speed: v })} />
                <SliderRow label="Cursor Offset" valueLabel={`${Math.round(settings.offsetPx)}px`} min={0} max={48} step={2} value={settings.offsetPx} onChange={(v) => patch({ offsetPx: v })} />
                <SliderRow label="Pet Sensitivity" valueLabel={`${settings.petSensitivity.toFixed(1)}×`} min={0.5} max={1.8} step={0.1} value={settings.petSensitivity} onChange={(v) => patch({ petSensitivity: v })} />
                <SliderRow label="Idle Before Rest" valueLabel={`${Math.round(settings.idleSecs)}s`} min={4} max={30} step={1} value={settings.idleSecs} onChange={(v) => patch({ idleSecs: v })} />
              </div>
              <ToggleRow label="Idle Rest &amp; Sleep" desc="Stretch, sit, lie down &amp; nap (keeps dancing if music plays)" checked={settings.sleepEnabled} onChange={() => patch({ sleepEnabled: !settings.sleepEnabled })} />
              {settings.sleepEnabled && (
                <div className="kc-subpanel">
                  <div className="kc-label" style={{ marginTop: 0 }}>Rest Position</div>
                  <div className="kc-pills">
                    {REST_POSITION_OPTIONS.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        className={`kc-pill ${settings.restPosition === o.id ? 'is-active' : ''}`}
                        onClick={() => patch({ restPosition: o.id })}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                  <span className="kc-hint" style={{ marginTop: 6, marginBottom: 0 }}>
                    {settings.restPosition === 'cursor'
                      ? settings.windowPerch
                        ? 'Window Perching is ON — rests on the active window top-right bar instead of Here.'
                        : 'Stretches and naps right where your mouse stops.'
                      : 'Trots to the chosen screen corner, stretches facing you, then naps.'}
                  </span>
                </div>
              )}
              <ToggleRow label="Typing Rhythm" desc="3D mini keyboard &amp; paw taps while typing (privacy-safe)" checked={settings.typingRhythm} onChange={() => patch({ typingRhythm: !settings.typingRhythm })} />
              {settings.typingRhythm && (
                <div className="kc-subpanel">
                  <div className="kc-label" style={{ marginTop: 0 }}>Trigger Mode</div>
                  <div className="kc-seg">
                    {TYPING_MODE_OPTIONS.map((o) => (
                      <button
                        key={o.id}
                        type="button"
                        className={settings.typingMode === o.id ? 'is-active' : ''}
                        onClick={() => patch({ typingMode: o.id })}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                  <span className="kc-hint" style={{ marginTop: 6, marginBottom: 10 }}>
                    {settings.typingMode === 'text_input'
                      ? 'Shows 3D keyboard only when typing inside a text field (ignores shortcuts).'
                      : 'Shows 3D keyboard whenever keys are pressed.'}
                  </span>
                  <SliderRow
                    label="Min Keys to Trigger"
                    valueLabel={settings.typingMinKeys <= 1 ? '1 key (instant)' : `${settings.typingMinKeys} keys`}
                    min={1}
                    max={20}
                    step={1}
                    value={settings.typingMinKeys}
                    onChange={(v) => patch({ typingMinKeys: Math.round(v) })}
                  />
                  <span className="kc-hint" style={{ marginTop: 4, marginBottom: 0 }}>
                    {settings.typingMinKeys <= 1
                      ? 'Keyboard pops up immediately on the first key.'
                      : `Counts keys in a burst (e.g. ${settings.typingMinKeys} keys like typing a word) before showing the keyboard.`}
                  </span>
                </div>
              )}
              <ToggleRow label="Window Perching" desc="When idle, trots to active window top-right bar (overrides Here)" checked={settings.windowPerch} onChange={() => patch({ windowPerch: !settings.windowPerch })} />
              <ToggleRow label="Music Beat Bounce" desc="Subtle bounce from system output peak" checked={settings.musicBounce} onChange={() => patch({ musicBounce: !settings.musicBounce })} />
              <ToggleRow label="Break Stretch Reminder" desc="Stretches every few minutes" checked={settings.pomodoroEnabled} onChange={() => patch({ pomodoroEnabled: !settings.pomodoroEnabled })} />
              {settings.pomodoroEnabled && (
                <SliderRow label="Interval" valueLabel={`${Math.round(settings.pomodoroMins)}m`} min={5} max={90} step={5} value={settings.pomodoroMins} onChange={(v) => patch({ pomodoroMins: v })} />
              )}
            </section>

            <section className="kc-card">
              <h2>Effects &amp; Sound</h2>
              <div className="kc-label">Impact Style</div>
              <div className="kc-seg">
                {FX_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={settings.fxStyle === o.id ? 'is-active' : ''}
                    onClick={() => patch({ fxStyle: o.id, fxEnabled: o.id !== 'off' })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <ToggleRow label="Sound Effects" desc="Paw taps, purr, meow &amp; toy bats" checked={settings.sfxEnabled} onChange={() => patch({ sfxEnabled: !settings.sfxEnabled })} />
              {settings.sfxEnabled && (
                <SliderRow label="Volume" valueLabel={`${Math.round(settings.sfxVolume * 100)}%`} min={0} max={1} step={0.05} value={settings.sfxVolume} onChange={(v) => patch({ sfxVolume: v })} />
              )}
              <div className="kc-sfx-row">
                <button type="button" className="kc-btn" onClick={() => meowRef.current?.click()}>
                  {settings.customMeowSfx ? 'Replace Meow' : 'Custom Meow'}
                </button>
                {settings.customMeowSfx && (
                  <button type="button" className="kc-btn" onClick={() => invoke<CatSettings>('clear_custom_sfx', { kind: 'meow' }).then(setSettings)}>
                    Reset
                  </button>
                )}
                <button type="button" className="kc-btn" onClick={() => purrRef.current?.click()}>
                  {settings.customPurrSfx ? 'Replace Purr' : 'Custom Purr'}
                </button>
                {settings.customPurrSfx && (
                  <button type="button" className="kc-btn" onClick={() => invoke<CatSettings>('clear_custom_sfx', { kind: 'purr' }).then(setSettings)}>
                    Reset
                  </button>
                )}
                <input ref={meowRef} type="file" accept=".wav,.mp3,.ogg,.m4a" hidden onChange={(e) => handleUploadSfx('meow', e.target.files?.[0] ?? null)} />
                <input ref={purrRef} type="file" accept=".wav,.mp3,.ogg,.m4a" hidden onChange={(e) => handleUploadSfx('purr', e.target.files?.[0] ?? null)} />
              </div>
            </section>
          </>
        )}

        {tab === 'system' && (
          <>
            <section className="kc-card">
              <h2>Cursor &amp; Windows</h2>
              <ToggleRow label="Hide Default Cursor" desc="Hide OS arrow while your 3D pet is active" checked={settings.hideOsCursor} onChange={() => patch({ hideOsCursor: !settings.hideOsCursor })} />
              <ToggleRow label="Keep Text I-Beam" desc="Show normal cursor when selecting text" checked={settings.keepIbeam} onChange={() => patch({ keepIbeam: !settings.keepIbeam })} />
              <div className="kc-label">Alt+Tab / Win+V Shell Cursor</div>
              <div className="kc-seg">
                {SHELL_CURSOR_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={settings.shellCursorMode === o.id ? 'is-active' : ''}
                    onClick={() => patch({ shellCursorMode: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <ToggleRow label="Auto-Hide in Fullscreen" desc="Pause during games &amp; fullscreen video" checked={settings.autoHideFullscreen} onChange={() => patch({ autoHideFullscreen: !settings.autoHideFullscreen })} />
              <ToggleRow label="Start with Windows" checked={settings.autoStart} onChange={() => patch({ autoStart: !settings.autoStart })} />
              <ToggleRow label="Auto-Check Updates" checked={settings.autoCheckUpdates} onChange={() => patch({ autoCheckUpdates: !settings.autoCheckUpdates })} />
              <ToggleRow label="Hotspot Dot" desc="Tiny dot at exact click point" checked={settings.showHotspot} onChange={() => patch({ showHotspot: !settings.showHotspot })} />
              <ToggleRow label="Show Bones" desc="Debug skeleton rig overlay" checked={settings.showBones} onChange={() => patch({ showBones: !settings.showBones })} />
              <div className="kc-label">GPU Mode</div>
              <div className="kc-seg">
                {GPU_MODE_OPTIONS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={settings.gpuMode === o.id ? 'is-active' : ''}
                    onClick={() => patch({ gpuMode: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </section>

            <section className="kc-card">
              <h2>Profiles &amp; Updates</h2>
              <div className="kc-btn-row">
                <button type="button" className="kc-btn" onClick={handleExport}>Export</button>
                <button type="button" className="kc-btn" onClick={() => importRef.current?.click()}>Import</button>
                <button type="button" className="kc-btn" onClick={() => invoke('open_config_dir').catch(() => {})}>Folder</button>
                <button
                  type="button"
                  className="kc-btn"
                  disabled={checkingUpdate}
                  onClick={() => {
                    setCheckingUpdate(true);
                    invoke<UpdateInfo>('check_for_updates')
                      .then((info) => {
                        setCheckingUpdate(false);
                        if (info.updateAvailable) {
                          setUpdateInfo(info);
                          flash(`Update v${info.latestVersion} available`);
                        } else {
                          setUpdateInfo(null);
                          flash(`Up to date (v${info.currentVersion})`);
                        }
                      })
                      .catch(() => {
                        setCheckingUpdate(false);
                        flash('Update check failed');
                      });
                  }}
                >
                  {checkingUpdate ? 'Checking…' : 'Check Updates'}
                </button>
                <input ref={importRef} type="file" accept=".json" hidden onChange={(e) => handleImport(e.target.files?.[0] ?? null)} />
              </div>
              {updateInfo?.updateAvailable && updateInfo.downloadUrl && updateInfo.sha256 && (
                <button
                  type="button"
                  className="kc-btn kc-btn-primary"
                  style={{ marginTop: 10 }}
                  disabled={installingUpdate}
                  onClick={() => {
                    setInstallingUpdate(true);
                    invoke('install_update', { url: updateInfo.downloadUrl, sha256: updateInfo.sha256 }).catch((e) => {
                      setInstallingUpdate(false);
                      flash(String(e));
                    });
                  }}
                >
                  {installingUpdate ? 'Downloading…' : `Install v${updateInfo.latestVersion} & Restart`}
                </button>
              )}
              <div className="kc-about">
                <strong>KittyCursor v{APP_VERSION}</strong> · Made with care by <strong>Sabil Murti</strong> (MIT)
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="kc-footer">
        <span className="kc-status">{notice ?? 'Saved automatically'}</span>
        <div className="kc-footer-btns">
          <button type="button" className="kc-btn" onClick={() => invoke('restore_cursor_now').catch(() => {})}>
            Restore OS
          </button>
          <button type="button" className="kc-btn" onClick={() => invoke<CatSettings>('reset_settings').then((s) => { setSettings(s); flash('Reset to defaults'); })}>
            Reset
          </button>
          <button type="button" className="kc-btn kc-btn-danger" onClick={() => invoke('quit_app').catch(() => {})}>
            Quit
          </button>
        </div>
      </footer>
    </div>
  );
};
