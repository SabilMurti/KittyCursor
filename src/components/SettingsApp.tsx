import React, { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  Download,
  ExternalLink,
  FolderOpen,
  Github,
  Globe,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { SPECIES_LIST } from '../scene/speciesCatalog';
import {
  DEFAULT_SETTINGS,
  FUR_PALETTES,
  type AccessoryType,
  type CatSettings,
  type CompanionMode,
  type FeedState,
  type FurStyle,
  type FurTheme,
  type FxStyle,
  type GpuMode,
  type OutlineStyle,
  type RendererMode,
  type ShellCursorMode,
  type ToyMode,
  type UiAccessStatus,
  type UpdateInfo,
} from '../types';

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
const RENDERER_OPTIONS: Array<{ id: RendererMode; label: string }> = [
  { id: '3d', label: '3D Pets (All 12)' },
  { id: 'sprite2d', label: '2D Beta' },
];
const COMPANION_MODE_OPTIONS: Array<{ id: CompanionMode; label: string }> = [
  { id: 'mini', label: 'Mini Clones' },
  { id: 'mixed', label: 'Mixed' },
];
const FX_OPTIONS: Array<{ id: FxStyle; label: string }> = [
  { id: 'minimal', label: 'Minimal' },
  { id: 'soft', label: 'Soft' },
  { id: 'off', label: 'Off' },
];
const OUTLINE_OPTIONS: Array<{ id: OutlineStyle; label: string }> = [
  { id: 'normal', label: 'Thick' },
  { id: 'thin', label: 'Thin' },
  { id: 'none', label: 'None' },
];
const MODEL_OPTIONS: Array<{ id: FurStyle; label: string }> = [
  { id: 'fluffy', label: 'Fluffy 3D' },
  { id: 'smooth', label: 'Classic' },
];
const ACCESSORY_OPTIONS: Array<{ id: AccessoryType; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'bow', label: 'Bow' },
  { id: 'hat', label: 'Hat' },
  { id: 'glasses', label: 'Glasses' },
  { id: 'collar', label: 'Collar' },
];
const TOY_OPTIONS: Array<{ id: ToyMode; label: string }> = [
  { id: 'none', label: 'Off' },
  { id: 'yarn', label: 'Yarn' },
  { id: 'mouse', label: 'Mouse' },
  { id: 'feather', label: 'Feather' },
  { id: 'fish', label: 'Fish' },
  { id: 'surprise', label: 'Random' },
];
const SHELL_CURSOR_OPTIONS: Array<{ id: ShellCursorMode; label: string }> = [
  { id: 'cat', label: 'Cat (.ani)' },
  { id: 'os', label: 'OS Arrow' },
  { id: 'off', label: 'Off' },
];
const GPU_MODE_OPTIONS: Array<{ id: GpuMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'high', label: 'High GPU' },
  { id: 'eco', label: 'Eco' },
];
const PREVIEW_ANIMS: Array<{ id: string; label: string }> = [
  { id: 'left_paw', label: 'Slap' },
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

interface ToggleRowProps {
  label: string;
  desc?: string;
  checked: boolean;
  onChange: () => void;
}

const ToggleRow: React.FC<ToggleRowProps> = ({ label, desc, checked, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    className="win-toggle-row"
    onClick={onChange}
  >
    <span className="win-toggle-copy">
      <span className="win-toggle-label">{label}</span>
      {desc && <span className="win-toggle-desc">{desc}</span>}
    </span>
    <span className={`win-switch ${checked ? 'is-on' : ''}`} aria-hidden="true">
      <span className="win-switch-thumb" />
    </span>
  </button>
);

export const SettingsApp: React.FC = () => {
  const [settings, setSettings] = useState<CatSettings>(DEFAULT_SETTINGS);
  const [notice, setNotice] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [uiAccess, setUiAccess] = useState<UiAccessStatus | null>(null);
  const [uiAccessBusy, setUiAccessBusy] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const meowFileRef = useRef<HTMLInputElement>(null);
  const purrFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    invoke<CatSettings>('get_settings')
      .then(setSettings)
      .catch((err) => {
        console.error('[SettingsApp] get_settings failed:', err);
        setNotice('Failed to load settings');
      });

    const refreshUiAccess = () => {
      invoke<UiAccessStatus>('get_uiaccess_status')
        .then(setUiAccess)
        .catch(() => {});
    };
    refreshUiAccess();
    window.addEventListener('focus', refreshUiAccess);

    const unsubs = [
      listen<CatSettings>('settings-changed', (ev) => {
        setSettings(ev.payload);
      }),
      listen<UpdateInfo>('update-available', (ev) => {
        setUpdateInfo(ev.payload);
      }),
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
      listen<string>('update-error', (ev) => {
        setCheckingUpdate(false);
        console.error('[SettingsApp] update error:', ev.payload);
        flash('Update check failed');
      }),
    ];
    return () => {
      window.removeEventListener('focus', refreshUiAccess);
      unsubs.forEach((p) => p.then((u) => u()));
    };
  }, []);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2200);
  };

  const patch = async (partial: Partial<CatSettings>) => {
    const next = { ...settings, ...partial };
    if (partial.fxStyle !== undefined) {
      next.fxEnabled = partial.fxStyle !== 'off';
    }
    if (partial.shellCursorMode !== undefined) {
      next.restoreOnShell = partial.shellCursorMode !== 'off';
    }
    setSettings(next);
    try {
      const clean = await invoke<CatSettings>('update_settings', { next });
      setSettings(clean);
    } catch (err) {
      console.error('[SettingsApp] update_settings failed:', err);
      flash('Failed to save');
    }
  };

  const handleReset = async () => {
    try {
      const def = await invoke<CatSettings>('reset_settings');
      setSettings(def);
      flash('Settings reset');
    } catch (err) {
      console.error('[SettingsApp] reset_settings failed:', err);
      flash('Reset failed');
    }
  };

  const handleRestoreCursor = async () => {
    try {
      await invoke('restore_cursor_now');
      flash('OS cursor restored');
    } catch (err) {
      console.error('[SettingsApp] restore_cursor_now failed:', err);
      flash('Failed to restore cursor');
    }
  };

  const handleOpenConfigDir = async () => {
    try {
      await invoke('open_config_dir');
    } catch (err) {
      console.error('[SettingsApp] open_config_dir failed:', err);
      flash('Config folder not found');
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    setNotice('Checking for updates...');
    try {
      const info = await invoke<UpdateInfo>('check_for_updates');
      if (info.updateAvailable) {
        setUpdateInfo(info);
        flash(`Update v${info.latestVersion} available`);
      } else {
        setUpdateInfo(null);
        flash(`Up to date (v${info.currentVersion})`);
      }
    } catch (err) {
      console.error('[SettingsApp] check_for_updates failed:', err);
      flash('Could not reach GitHub');
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleOpenRelease = async (url: string) => {
    try {
      await invoke('open_release_url', { url });
    } catch (err) {
      console.error('[SettingsApp] open_release_url failed:', err);
      flash('Failed to open release page');
    }
  };

  const handleInstallUpdate = async () => {
    if (!updateInfo?.downloadUrl || !updateInfo.sha256) {
      if (updateInfo) await handleOpenRelease(updateInfo.releaseUrl);
      return;
    }
    setInstallingUpdate(true);
    setNotice('Downloading & verifying SHA-256...');
    try {
      await invoke('install_update', {
        url: updateInfo.downloadUrl,
        sha256: updateInfo.sha256,
      });
    } catch (err) {
      console.error('[SettingsApp] install_update failed:', err);
      flash(typeof err === 'string' ? err : 'Auto-install failed');
      setInstallingUpdate(false);
    }
  };

  const handleExportProfile = () => {
    const payload = JSON.stringify(settings, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kittycursor-profile.json';
    a.click();
    URL.revokeObjectURL(url);
    flash('Profile exported');
  };

  const handleImportProfile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 100_000) {
      flash('JSON file too large');
      return;
    }
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        flash('Invalid profile format');
        return;
      }
      const safeCopy: Partial<CatSettings> = {};
      for (const key of Object.keys(DEFAULT_SETTINGS) as Array<keyof CatSettings>) {
        if (Object.prototype.hasOwnProperty.call(parsed, key)) {
          (safeCopy as Record<string, unknown>)[key] = (parsed as Record<string, unknown>)[key];
        }
      }
      const merged: CatSettings = { ...DEFAULT_SETTINGS, ...safeCopy };
      const clean = await invoke<CatSettings>('update_settings', { next: merged });
      setSettings(clean);
      flash('Profile imported');
    } catch (err) {
      console.error('[SettingsApp] import profile failed:', err);
      flash('Failed to read JSON profile');
    }
  };

  const handleUploadSfx = async (kind: 'meow' | 'purr', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2_000_000) {
      flash('Audio must be 2 MB or less');
      return;
    }
    try {
      const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
      const clean = await invoke<CatSettings>('save_custom_sfx', { kind, bytes });
      setSettings(clean);
      flash(`Custom ${kind} saved`);
    } catch (err) {
      console.error(`[SettingsApp] save_custom_sfx(${kind}) failed:`, err);
      flash(typeof err === 'string' ? err : 'Audio format rejected');
    }
  };

  const handleClearSfx = async (kind: 'meow' | 'purr') => {
    try {
      const clean = await invoke<CatSettings>('clear_custom_sfx', { kind });
      setSettings(clean);
      flash(`${kind} reset to default`);
    } catch (err) {
      console.error(`[SettingsApp] clear_custom_sfx(${kind}) failed:`, err);
      flash('Failed to remove audio');
    }
  };

  return (
    <div className="win-app">
      <header className="win-header">
        <div className="win-header-info">
          <h1>KittyCursor</h1>
          <span className="win-header-sub">
            {settings.enabled ? 'Active on desktop' : 'Disabled'}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.enabled}
          className={`win-master-btn ${settings.enabled ? 'is-on' : ''}`}
          onClick={() => patch({ enabled: !settings.enabled })}
        >
          {settings.enabled ? 'On' : 'Off'}
        </button>
      </header>

      <main className="win-scroll">
        {updateInfo?.updateAvailable && (
          <div className="win-update-banner" role="status">
            <div className="win-update-copy">
              <strong>Update v{updateInfo.latestVersion} available</strong>
              <span>Current version v{updateInfo.currentVersion}</span>
            </div>
            <div className="win-update-actions">
              {updateInfo.downloadUrl && updateInfo.sha256 ? (
                <button
                  type="button"
                  className="win-btn win-btn-accent"
                  onClick={handleInstallUpdate}
                  disabled={installingUpdate}
                >
                  <Download size={12} /> {installingUpdate ? 'Installing...' : 'Update & Restart'}
                </button>
              ) : (
                <button
                  type="button"
                  className="win-btn win-btn-accent"
                  onClick={() => handleOpenRelease(updateInfo.releaseUrl)}
                >
                  <Download size={12} /> Release Page
                </button>
              )}
              <button
                type="button"
                className="win-btn"
                onClick={() => setUpdateInfo(null)}
                disabled={installingUpdate}
              >
                Later
              </button>
            </div>
          </div>
        )}

        <div className="win-grid">
          <section className="win-card">
            <h2 className="win-card-title">Cursor &amp; System</h2>
            <div className="win-toggle-list">
              <ToggleRow
                label="Replace Windows Cursor"
                desc="Hide the default arrow while KittyCursor is active"
                checked={settings.hideOsCursor}
                onChange={() => patch({ hideOsCursor: !settings.hideOsCursor })}
              />
              <ToggleRow
                label="Keep Text I-Beam"
                desc="Keep the typing cursor visible in editors"
                checked={settings.keepIbeam}
                onChange={() => patch({ keepIbeam: !settings.keepIbeam })}
              />
              <div className="win-field-block">
                <div className="win-field-label">Alt+Tab / Win+V / Task Manager Cursor</div>
                <div className="win-segmented">
                  {SHELL_CURSOR_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`win-seg-btn ${settings.shellCursorMode === opt.id ? 'is-active' : ''}`}
                      onClick={() => patch({ shellCursorMode: opt.id })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <span className="win-hint">Uses an animated .ani hardware cat cursor above Windows shell layers with no admin or cert required</span>
              </div>
              <ToggleRow
                label="Auto-hide in Fullscreen"
                desc="Pause rendering and restore OS cursor during games or fullscreen video"
                checked={settings.autoHideFullscreen}
                onChange={() => patch({ autoHideFullscreen: !settings.autoHideFullscreen })}
              />
              <ToggleRow
                label="Launch at Startup"
                checked={settings.autoStart}
                onChange={() => patch({ autoStart: !settings.autoStart })}
              />
              <ToggleRow
                label="Check for Updates Automatically"
                desc="Silently checks GitHub Releases on startup"
                checked={settings.autoCheckUpdates}
                onChange={() => patch({ autoCheckUpdates: !settings.autoCheckUpdates })}
              />
              <div className="win-field-block">
                <div className="win-field-label">GPU Acceleration Mode</div>
                <div className="win-segmented">
                  {GPU_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`win-seg-btn ${settings.gpuMode === opt.id ? 'is-active' : ''}`}
                      onClick={() => patch({ gpuMode: opt.id })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <span className="win-hint">High GPU boosts WebGL rasterization &amp; DPR (restart app to apply WebView2 flags)</span>
              </div>
              <ToggleRow
                label="Hotspot Dot"
                desc="Subtle marker at the exact click point"
                checked={settings.showHotspot}
                onChange={() => patch({ showHotspot: !settings.showHotspot })}
              />
              <ToggleRow
                label="Show Bones"
                desc="Display skeleton rig overlay (debug)"
                checked={settings.showBones}
                onChange={() => patch({ showBones: !settings.showBones })}
              />
              <div className="win-field-block">
                <div className="win-field-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Float Over Taskbar &amp; Admin Apps (UIAccess)</span>
                  {uiAccess && (
                    <span className="win-hint" style={{ fontWeight: 600 }}>
                      {uiAccess.runningFromUiAccess
                        ? 'Active (UIAccess)'
                        : uiAccess.installed
                          ? 'Installed'
                          : uiAccess.sdkReady
                            ? 'Not installed'
                            : 'Windows SDK missing'}
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    className="win-btn"
                    disabled={uiAccessBusy || (uiAccess !== null && !uiAccess.sdkReady)}
                    onClick={async () => {
                      setUiAccessBusy(true);
                      try {
                        await invoke('run_uiaccess_action', { action: 'install' });
                        flash('Approve UAC prompt to install UIAccess');
                        window.setTimeout(() => {
                          invoke<UiAccessStatus>('get_uiaccess_status').then(setUiAccess).catch(() => {});
                        }, 3500);
                      } catch (err) {
                        flash(String(err));
                      } finally {
                        setUiAccessBusy(false);
                      }
                    }}
                  >
                    {uiAccess?.installed ? 'Update UIAccess (UAC)' : 'Enable UIAccess (UAC)'}
                  </button>
                  {uiAccess?.installed && (
                    <button
                      type="button"
                      className="win-btn"
                      disabled={uiAccessBusy}
                      onClick={async () => {
                        setUiAccessBusy(true);
                        try {
                          await invoke('run_uiaccess_action', { action: 'uninstall' });
                          flash('Approve UAC prompt to uninstall UIAccess');
                          window.setTimeout(() => {
                            invoke<UiAccessStatus>('get_uiaccess_status').then(setUiAccess).catch(() => {});
                          }, 3000);
                        } catch (err) {
                          flash(String(err));
                        } finally {
                          setUiAccessBusy(false);
                        }
                      }}
                    >
                      Uninstall
                    </button>
                  )}
                </div>
                <span className="win-hint">
                  Self-signs &amp; installs to Program Files\KittyCursor via UAC so the pet floats above Task Manager &amp; Admin apps.
                </span>
              </div>
            </div>
          </section>

          <section className="win-card">
            <h2 className="win-card-title">Appearance</h2>
            <div className="win-field-label">Renderer</div>
            <div className="win-segmented">
              {RENDERER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`win-seg-btn ${settings.rendererMode === opt.id ? 'is-active' : ''}`}
                  onClick={() => patch({ rendererMode: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="win-field-label">Animal (12 Species)</div>
            <div className="win-pill-grid">
              {SPECIES_LIST.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  className={`win-pill-btn ${settings.species === sp.id ? 'is-active' : ''}`}
                  onClick={() => patch({ species: sp.id })}
                >
                  <span className="win-swatch-dot" style={{ background: sp.body }} />
                  <span>{sp.label}</span>
                </button>
              ))}
            </div>

            {settings.species === 'cat' && (
              <>
            <div className="win-field-label">Cat Coat Palette</div>
            <div className="win-pill-grid">
              {THEME_PRESETS.map((id) => {
                const p = FUR_PALETTES[id];
                return (
                  <button
                    key={id}
                    type="button"
                    className={`win-pill-btn ${settings.furTheme === id ? 'is-active' : ''}`}
                    onClick={() => patch({ furTheme: id })}
                  >
                    <span className="win-swatch-dot" style={{ background: p.swatch }} />
                    <span>{p.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                className={`win-pill-btn ${settings.furTheme === 'custom' ? 'is-active' : ''}`}
                onClick={() => patch({ furTheme: 'custom' })}
              >
                <span className="win-swatch-dot" style={{ background: settings.customFurHex }} />
                <span>Custom</span>
              </button>
            </div>

            {settings.furTheme === 'custom' && (
              <div className="win-color-row">
                <label className="win-color-pick">
                  <span>Fur</span>
                  <input
                    type="color"
                    value={settings.customFurHex}
                    onChange={(e) => patch({ customFurHex: e.target.value })}
                  />
                </label>
                <label className="win-color-pick">
                  <span>Stripes</span>
                  <input
                    type="color"
                    value={settings.customStripeHex}
                    onChange={(e) => patch({ customStripeHex: e.target.value })}
                  />
                </label>
              </div>
            )}
              </>
            )}

            <div className="win-field-label">3D Model</div>
            <div className="win-segmented">
              {MODEL_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`win-seg-btn ${(settings.furStyle === 'smooth' ? 'smooth' : 'fluffy') === opt.id ? 'is-active' : ''}`}
                  onClick={() => patch({ furStyle: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="win-field-label">Accessory</div>
            <div className="win-pill-grid">
              {ACCESSORY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`win-pill-btn ${settings.accessory === opt.id ? 'is-active' : ''}`}
                  onClick={() => patch({ accessory: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="win-field-label">Sticker Outline</div>
            <div className="win-segmented">
              {OUTLINE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`win-seg-btn ${settings.outlineStyle === opt.id ? 'is-active' : ''}`}
                  onClick={() => patch({ outlineStyle: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <label className="win-slider-row">
              <div className="win-slider-head">
                <span>Size</span>
                <strong>{Math.round(settings.scale * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0.3}
                max={1.8}
                step={0.02}
                value={settings.scale}
                onChange={(e) => patch({ scale: Number(e.target.value) })}
              />
            </label>

            <label className="win-slider-row">
              <div className="win-slider-head">
                <span>Opacity</span>
                <strong>{Math.round(settings.opacity * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0.35}
                max={1}
                step={0.05}
                value={settings.opacity}
                onChange={(e) => patch({ opacity: Number(e.target.value) })}
              />
            </label>
          </section>

          <section className="win-card">
            <h2 className="win-card-title">Motion, Toys &amp; Breaks</h2>

            <div className="win-field-label">Desktop Toy</div>
            <div className="win-segmented">
              {TOY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`win-seg-btn ${settings.toyMode === opt.id ? 'is-active' : ''}`}
                  onClick={() => patch({ toyMode: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <label className="win-slider-row">
              <div className="win-slider-head">
                <span>Offset from Click Point</span>
                <strong>{Math.round(settings.offsetPx)} px</strong>
              </div>
              <input
                type="range"
                min={0}
                max={48}
                step={1}
                value={settings.offsetPx}
                onChange={(e) => patch({ offsetPx: Number(e.target.value) })}
              />
            </label>

            <label className="win-slider-row">
              <div className="win-slider-head">
                <span>3D Turn Tilt</span>
                <strong>{Math.round(settings.tiltStrength * 100)}%</strong>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.tiltStrength}
                onChange={(e) => patch({ tiltStrength: Number(e.target.value) })}
              />
            </label>

            <label className="win-slider-row">
              <div className="win-slider-head">
                <span>Spring Speed</span>
                <strong>{settings.speed.toFixed(1)}×</strong>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.8}
                step={0.1}
                value={settings.speed}
                onChange={(e) => patch({ speed: Number(e.target.value) })}
              />
            </label>

            <label className="win-slider-row">
              <div className="win-slider-head">
                <span>Petting Sensitivity</span>
                <strong>{settings.petSensitivity.toFixed(1)}×</strong>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.8}
                step={0.1}
                value={settings.petSensitivity}
                onChange={(e) => patch({ petSensitivity: Number(e.target.value) })}
              />
              <span className="win-hint">Move left and right gently to trigger a belly rub</span>
            </label>

            <ToggleRow
              label="Compact Overlay Window"
              desc="Tracks pet in a small dynamic window to save RAM/GPU & free taskbar"
              checked={settings.compactOverlay}
              onChange={() => patch({ compactOverlay: !settings.compactOverlay })}
            />
            <ToggleRow
              label="Laser Pounce"
              desc="Wiggle cursor 85–230px away to trigger stalk & pounce"
              checked={settings.laserPounce}
              onChange={() => patch({ laserPounce: !settings.laserPounce })}
            />
            <div className="win-field-label">Companions (2D Mode)</div>
            <div className="win-segmented">
              {[0, 1, 2].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`win-seg-btn ${settings.companionCount === n ? 'is-active' : ''}`}
                  onClick={() => patch({ companionCount: n })}
                >
                  {n === 0 ? 'Solo' : `+${n}`}
                </button>
              ))}
            </div>
            {settings.companionCount > 0 && (
              <div className="win-segmented" style={{ marginTop: 6 }}>
                {COMPANION_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`win-seg-btn ${settings.companionMode === opt.id ? 'is-active' : ''}`}
                    onClick={() => patch({ companionMode: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
            <div className="win-field-label">Feed (Keep Screen Awake)</div>
            <div className="win-pill-grid">
              {[
                { m: 15, l: '15m' },
                { m: 30, l: '30m' },
                { m: 60, l: '1h' },
                { m: 120, l: '2h' },
                { m: 0, l: '∞' },
              ].map((p) => (
                <button
                  key={p.m}
                  type="button"
                  className="win-pill-btn"
                  onClick={() =>
                    invoke<FeedState>('start_feed_mode', { minutes: p.m })
                      .then(() => setNotice('Left-click desktop to place Food Bowl (Esc to cancel)'))
                      .catch((e) => setNotice(String(e)))
                  }
                >
                  {p.l}
                </button>
              ))}
              <button
                type="button"
                className="win-pill-btn"
                onClick={() =>
                  invoke('stop_feed_mode')
                    .then(() => setNotice('Feed / keep-awake stopped'))
                    .catch((e) => setNotice(String(e)))
                }
              >
                Stop
              </button>
            </div>
            <ToggleRow
              label="Typing Rhythm (Bongo Tap)"
              desc="Taps paws to your typing rhythm (zero keylogging)"
              checked={settings.typingRhythm}
              onChange={() => patch({ typingRhythm: !settings.typingRhythm })}
            />
            <ToggleRow
              label="Window Perching"
              desc="Walks to the active window title bar when idle"
              checked={settings.windowPerch}
              onChange={() => patch({ windowPerch: !settings.windowPerch })}
            />
            <ToggleRow
              label="Music Beat Bounce"
              desc="Bobs gently to system output volume peak (no recording)"
              checked={settings.musicBounce}
              onChange={() => patch({ musicBounce: !settings.musicBounce })}
            />

            <ToggleRow
              label="Sleep When Idle"
              checked={settings.sleepEnabled}
              onChange={() => patch({ sleepEnabled: !settings.sleepEnabled })}
            />
            {settings.sleepEnabled && (
              <label className="win-slider-row">
                <div className="win-slider-head">
                  <span>Idle Delay Before Sitting</span>
                  <strong>{Math.round(settings.idleSecs)} s</strong>
                </div>
                <input
                  type="range"
                  min={4}
                  max={30}
                  step={1}
                  value={settings.idleSecs}
                  onChange={(e) => patch({ idleSecs: Number(e.target.value) })}
                />
              </label>
            )}

            <ToggleRow
              label="Break Reminder (Pomodoro)"
              desc="Periodic stretch & meow reminder"
              checked={settings.pomodoroEnabled}
              onChange={() => patch({ pomodoroEnabled: !settings.pomodoroEnabled })}
            />
            {settings.pomodoroEnabled && (
              <label className="win-slider-row">
                <div className="win-slider-head">
                  <span>Reminder Interval</span>
                  <strong>{Math.round(settings.pomodoroMins)} min</strong>
                </div>
                <input
                  type="range"
                  min={5}
                  max={90}
                  step={5}
                  value={settings.pomodoroMins}
                  onChange={(e) => patch({ pomodoroMins: Number(e.target.value) })}
                />
              </label>
            )}
          </section>

          <section className="win-card">
            <h2 className="win-card-title">Effects &amp; Audio</h2>

            <div className="win-field-label">Visual Effects Style</div>
            <div className="win-segmented">
              {FX_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`win-seg-btn ${settings.fxStyle === opt.id ? 'is-active' : ''}`}
                  onClick={() => patch({ fxStyle: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <ToggleRow
              label="Sound Effects"
              checked={settings.sfxEnabled}
              onChange={() => patch({ sfxEnabled: !settings.sfxEnabled })}
            />

            {settings.sfxEnabled && (
              <label className="win-slider-row">
                <div className="win-slider-head">
                  <span>SFX Volume</span>
                  <strong>{Math.round(settings.sfxVolume * 100)}%</strong>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.sfxVolume}
                  onChange={(e) => patch({ sfxVolume: Number(e.target.value) })}
                />
              </label>
            )}

            <div className="win-field-label">Custom Audio (WAV/MP3/OGG/M4A, max 2 MB)</div>
            <div className="win-sfx-list">
              <div className="win-sfx-row">
                <span>Meow {settings.customMeowSfx ? '(Custom)' : '(Default)'}</span>
                <div className="win-sfx-btns">
                  <button type="button" className="win-link-btn" onClick={() => meowFileRef.current?.click()}>
                    <Upload size={12} /> Replace
                  </button>
                  {settings.customMeowSfx && (
                    <button type="button" className="win-link-btn" onClick={() => handleClearSfx('meow')} title="Remove custom audio">
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                <input ref={meowFileRef} type="file" accept=".wav,.mp3,.ogg,.m4a" hidden onChange={(e) => handleUploadSfx('meow', e)} />
              </div>
              <div className="win-sfx-row">
                <span>Purr {settings.customPurrSfx ? '(Custom)' : '(Default)'}</span>
                <div className="win-sfx-btns">
                  <button type="button" className="win-link-btn" onClick={() => purrFileRef.current?.click()}>
                    <Upload size={12} /> Replace
                  </button>
                  {settings.customPurrSfx && (
                    <button type="button" className="win-link-btn" onClick={() => handleClearSfx('purr')} title="Remove custom audio">
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                <input ref={purrFileRef} type="file" accept=".wav,.mp3,.ogg,.m4a" hidden onChange={(e) => handleUploadSfx('purr', e)} />
              </div>
            </div>
          </section>

          <section className="win-card win-card-full">
            <div className="win-card-head-row">
              <h2 className="win-card-title">Preview &amp; Profile</h2>
              <div className="win-tool-btns">
                <button
                  type="button"
                  className="win-link-btn"
                  onClick={handleCheckUpdate}
                  disabled={checkingUpdate}
                >
                  <RefreshCw size={12} className={checkingUpdate ? 'win-spin' : ''} /> Check Updates
                </button>
                <button type="button" className="win-link-btn" onClick={handleExportProfile}>
                  <Download size={12} /> Export JSON
                </button>
                <button type="button" className="win-link-btn" onClick={() => importRef.current?.click()}>
                  <Upload size={12} /> Import JSON
                </button>
                <button type="button" className="win-link-btn" onClick={handleOpenConfigDir}>
                  <FolderOpen size={12} /> Config
                </button>
                <input ref={importRef} type="file" accept=".json" hidden onChange={handleImportProfile} />
              </div>
            </div>
            <div className="win-anim-grid">
              {PREVIEW_ANIMS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className="win-anim-btn"
                  onClick={() => invoke('preview_anim', { state: a.id }).catch(console.error)}
                >
                  <Play size={11} /> {a.label}
                </button>
              ))}
            </div>
            <div className="win-shortcuts">
              <span><kbd>Ctrl+Alt+K</kbd> Settings</span>
              <span><kbd>Ctrl+Alt+C</kbd> On/Off</span>
              <span><kbd>Ctrl+Alt+S</kbd> Size</span>
              <span><kbd>Ctrl+Alt+B</kbd> Bones</span>
              <span><kbd>Vol ±</kbd> Meow</span>
            </div>
          </section>

          <section className="win-card win-card-full win-about-card">
            <div className="win-about-top">
              <div>
                <h2 className="win-card-title">About KittyCursor</h2>
                <p className="win-about-desc">
                  Open-source 3D sticker cat desktop cursor for Windows built with Tauri v2, Rust,
                  React, and Three.js — featuring procedural skeletal animations, animated{' '}
                  <code>.ani</code> shell fallback, desktop toys, and custom audio.
                </p>
              </div>
              <span className="win-ver-badge">v1.5.1 · MIT</span>
            </div>
            <div className="win-about-meta">
              <span>
                Developer: <strong>Sabil Murti</strong> (@SabilMurti)
              </span>
              <div className="win-tool-btns">
                <button
                  type="button"
                  className="win-link-btn"
                  onClick={() => handleOpenRelease('https://github.com/SabilMurti/KittyCursor')}
                >
                  <Github size={12} /> GitHub
                </button>
                <button
                  type="button"
                  className="win-link-btn"
                  onClick={() => handleOpenRelease('https://sabilmurti.github.io/KittyCursor/')}
                >
                  <Globe size={12} /> Playground
                </button>
                <button
                  type="button"
                  className="win-link-btn"
                  onClick={() => handleOpenRelease('https://github.com/SabilMurti')}
                >
                  <ExternalLink size={12} /> Sabil Murti
                </button>
              </div>
            </div>
          </section>
        </div>
      </main>

      <footer className="win-footer">
        <span className="win-status">{notice ?? 'Auto-saved'}</span>
        <div className="win-footer-actions">
          <button
            type="button"
            className="win-btn"
            onClick={handleRestoreCursor}
            title="Restore the default Windows arrow immediately"
          >
            <Undo2 size={13} /> OS Cursor
          </button>
          <button type="button" className="win-btn" onClick={handleReset}>
            <RotateCcw size={13} /> Reset
          </button>
          <button
            type="button"
            className="win-btn win-btn-danger"
            onClick={() => invoke('quit_app').catch(console.error)}
          >
            Quit
          </button>
        </div>
      </footer>
    </div>
  );
};
