import React, { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  Download,
  FolderOpen,
  Play,
  RotateCcw,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  FUR_PALETTES,
  type AccessoryType,
  type CatSettings,
  type FurTheme,
  type FxStyle,
  type OutlineStyle,
  type ShellCursorMode,
  type ToyMode,
} from '../types';

const THEME_PRESETS: Array<Exclude<FurTheme, 'custom'>> = [
  'orange',
  'black',
  'cream',
  'calico',
  'gray',
  'white',
];
const FX_OPTIONS: Array<{ id: FxStyle; label: string }> = [
  { id: 'minimal', label: 'Minimal' },
  { id: 'soft', label: 'Halus' },
  { id: 'off', label: 'Mati' },
];
const OUTLINE_OPTIONS: Array<{ id: OutlineStyle; label: string }> = [
  { id: 'normal', label: 'Tebal' },
  { id: 'thin', label: 'Tipis' },
  { id: 'none', label: 'Tanpa' },
];
const ACCESSORY_OPTIONS: Array<{ id: AccessoryType; label: string }> = [
  { id: 'none', label: 'Polos' },
  { id: 'bow', label: 'Pita' },
  { id: 'hat', label: 'Topi' },
  { id: 'glasses', label: 'Kacamata' },
  { id: 'collar', label: 'Kerah' },
];
const TOY_OPTIONS: Array<{ id: ToyMode; label: string }> = [
  { id: 'none', label: 'Mati' },
  { id: 'yarn', label: 'Benang' },
  { id: 'mouse', label: 'Tikus' },
];
const SHELL_CURSOR_OPTIONS: Array<{ id: ShellCursorMode; label: string }> = [
  { id: 'cat', label: 'Kucing (.ani)' },
  { id: 'os', label: 'Panah OS' },
  { id: 'off', label: 'Mati' },
];
const PREVIEW_ANIMS: Array<{ id: string; label: string }> = [
  { id: 'left_paw', label: 'Slap' },
  { id: 'both_paws', label: 'Both' },
  { id: 'drag_grab', label: 'Drag' },
  { id: 'loading', label: 'Load' },
  { id: 'meow', label: 'Meow' },
  { id: 'purr_turn', label: 'Elus' },
  { id: 'spin_fall', label: 'Dizzy' },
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
  const importRef = useRef<HTMLInputElement>(null);
  const meowFileRef = useRef<HTMLInputElement>(null);
  const purrFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    invoke<CatSettings>('get_settings')
      .then(setSettings)
      .catch((err) => {
        console.error('[SettingsApp] get_settings failed:', err);
        setNotice('Gagal memuat konfigurasi');
      });

    const p = listen<CatSettings>('settings-changed', (ev) => {
      setSettings(ev.payload);
    });
    return () => {
      p.then((u) => u());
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
      flash('Gagal menyimpan');
    }
  };

  const handleReset = async () => {
    try {
      const def = await invoke<CatSettings>('reset_settings');
      setSettings(def);
      flash('Pengaturan direset');
    } catch (err) {
      console.error('[SettingsApp] reset_settings failed:', err);
      flash('Gagal mereset');
    }
  };

  const handleRestoreCursor = async () => {
    try {
      await invoke('restore_cursor_now');
      flash('Kursor OS dipulihkan');
    } catch (err) {
      console.error('[SettingsApp] restore_cursor_now failed:', err);
      flash('Gagal memulihkan kursor');
    }
  };

  const handleOpenConfigDir = async () => {
    try {
      await invoke('open_config_dir');
    } catch (err) {
      console.error('[SettingsApp] open_config_dir failed:', err);
      flash('Folder config tidak ditemukan');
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
    flash('Profil diekspor');
  };

  const handleImportProfile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 100_000) {
      flash('File JSON terlalu besar');
      return;
    }
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        flash('Format profil tidak valid');
        return;
      }
      const merged: CatSettings = { ...DEFAULT_SETTINGS, ...(parsed as Partial<CatSettings>) };
      const clean = await invoke<CatSettings>('update_settings', { next: merged });
      setSettings(clean);
      flash('Profil diimpor');
    } catch (err) {
      console.error('[SettingsApp] import profile failed:', err);
      flash('Gagal membaca profil JSON');
    }
  };

  const handleUploadSfx = async (kind: 'meow' | 'purr', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 2_000_000) {
      flash('Audio maksimal 2 MB');
      return;
    }
    try {
      const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
      const clean = await invoke<CatSettings>('save_custom_sfx', { kind, bytes });
      setSettings(clean);
      flash(`Suara ${kind} disimpan`);
    } catch (err) {
      console.error(`[SettingsApp] save_custom_sfx(${kind}) failed:`, err);
      flash(typeof err === 'string' ? err : 'Format audio ditolak');
    }
  };

  const handleClearSfx = async (kind: 'meow' | 'purr') => {
    try {
      const clean = await invoke<CatSettings>('clear_custom_sfx', { kind });
      setSettings(clean);
      flash(`Suara ${kind} kembali default`);
    } catch (err) {
      console.error(`[SettingsApp] clear_custom_sfx(${kind}) failed:`, err);
      flash('Gagal menghapus suara');
    }
  };

  return (
    <div className="win-app">
      <header className="win-header">
        <div className="win-header-info">
          <h1>KittyCursor</h1>
          <span className="win-header-sub">
            {settings.enabled ? 'Aktif di desktop' : 'Nonaktif'}
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={settings.enabled}
          className={`win-master-btn ${settings.enabled ? 'is-on' : ''}`}
          onClick={() => patch({ enabled: !settings.enabled })}
        >
          {settings.enabled ? 'Aktif' : 'Mati'}
        </button>
      </header>

      <main className="win-scroll">
        <div className="win-grid">
          <section className="win-card">
            <h2 className="win-card-title">Kursor &amp; Sistem</h2>
            <div className="win-toggle-list">
              <ToggleRow
                label="Ganti Kursor Windows"
                desc="Sembunyikan panah bawaan saat kucing aktif"
                checked={settings.hideOsCursor}
                onChange={() => patch({ hideOsCursor: !settings.hideOsCursor })}
              />
              <ToggleRow
                label="Simpan I-Beam Teks"
                desc="Tetap tampilkan kursor ketik di editor"
                checked={settings.keepIbeam}
                onChange={() => patch({ keepIbeam: !settings.keepIbeam })}
              />
              <div className="win-field-block">
                <div className="win-field-label">Kursor di Alt+Tab / Win+V / Task Manager</div>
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
                <span className="win-hint">Pakai hardware cursor .ani kucing resmi agar muncul di atas semua shell Windows tanpa sertifikat/Admin</span>
              </div>
              <ToggleRow
                label="Auto-hide Game / Video Fullscreen"
                desc="Hemat GPU & kembalikan kursor saat mode layar penuh"
                checked={settings.autoHideFullscreen}
                onChange={() => patch({ autoHideFullscreen: !settings.autoHideFullscreen })}
              />
              <ToggleRow
                label="Jalankan Saat Startup"
                checked={settings.autoStart}
                onChange={() => patch({ autoStart: !settings.autoStart })}
              />
              <ToggleRow
                label="Titik Hotspot"
                desc="Penanda tipis di titik klik tepat"
                checked={settings.showHotspot}
                onChange={() => patch({ showHotspot: !settings.showHotspot })}
              />
              <ToggleRow
                label="Show Bones"
                desc="Tampilkan kerangka rig (debug)"
                checked={settings.showBones}
                onChange={() => patch({ showBones: !settings.showBones })}
              />
            </div>
          </section>

          <section className="win-card">
            <h2 className="win-card-title">Tampilan &amp; Kostum</h2>
            <div className="win-field-label">Warna Bulu</div>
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
                  <span>Bulu</span>
                  <input
                    type="color"
                    value={settings.customFurHex}
                    onChange={(e) => patch({ customFurHex: e.target.value })}
                  />
                </label>
                <label className="win-color-pick">
                  <span>Loreng</span>
                  <input
                    type="color"
                    value={settings.customStripeHex}
                    onChange={(e) => patch({ customStripeHex: e.target.value })}
                  />
                </label>
              </div>
            )}

            <div className="win-field-label">Aksesoris</div>
            <div className="win-pill-grid win-pill-grid-5">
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

            <div className="win-field-label">Outline Stiker</div>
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
                <span>Ukuran</span>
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
                <span>Opasitas</span>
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
            <h2 className="win-card-title">Gerakan, Mainan &amp; Pengingat</h2>

            <div className="win-field-label">Mainan Desktop</div>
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
                <span>Jarak dari Titik Klik</span>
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
                <span>Kemiringan 3D Saat Belok</span>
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
                <span>Kelincahan (Spring)</span>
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
                <span>Sensitivitas Elus</span>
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
              <span className="win-hint">Geser kiri-kanan untuk mengelus perut</span>
            </label>

            <ToggleRow
              label="Tidur Saat Diam"
              checked={settings.sleepEnabled}
              onChange={() => patch({ sleepEnabled: !settings.sleepEnabled })}
            />
            {settings.sleepEnabled && (
              <label className="win-slider-row">
                <div className="win-slider-head">
                  <span>Waktu Diam Sebelum Duduk</span>
                  <strong>{Math.round(settings.idleSecs)} dtk</strong>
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
              label="Pengingat Istirahat (Pomodoro)"
              desc="Kucing stretch & meow berkala"
              checked={settings.pomodoroEnabled}
              onChange={() => patch({ pomodoroEnabled: !settings.pomodoroEnabled })}
            />
            {settings.pomodoroEnabled && (
              <label className="win-slider-row">
                <div className="win-slider-head">
                  <span>Interval Pengingat</span>
                  <strong>{Math.round(settings.pomodoroMins)} mnt</strong>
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
            <h2 className="win-card-title">Efek &amp; Suara</h2>

            <div className="win-field-label">Gaya Efek Visual</div>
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
              label="Suara SFX"
              checked={settings.sfxEnabled}
              onChange={() => patch({ sfxEnabled: !settings.sfxEnabled })}
            />

            {settings.sfxEnabled && (
              <label className="win-slider-row">
                <div className="win-slider-head">
                  <span>Volume SFX</span>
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

            <div className="win-field-label">Suara Kustom (WAV/MP3/OGG/M4A, maks 2 MB)</div>
            <div className="win-sfx-list">
              <div className="win-sfx-row">
                <span>Meow {settings.customMeowSfx ? '(Kustom)' : '(Bawaan)'}</span>
                <div className="win-sfx-btns">
                  <button type="button" className="win-link-btn" onClick={() => meowFileRef.current?.click()}>
                    <Upload size={12} /> Ganti
                  </button>
                  {settings.customMeowSfx && (
                    <button type="button" className="win-link-btn" onClick={() => handleClearSfx('meow')} title="Hapus suara kustom">
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
                <input ref={meowFileRef} type="file" accept=".wav,.mp3,.ogg,.m4a" hidden onChange={(e) => handleUploadSfx('meow', e)} />
              </div>
              <div className="win-sfx-row">
                <span>Purr {settings.customPurrSfx ? '(Kustom)' : '(Bawaan)'}</span>
                <div className="win-sfx-btns">
                  <button type="button" className="win-link-btn" onClick={() => purrFileRef.current?.click()}>
                    <Upload size={12} /> Ganti
                  </button>
                  {settings.customPurrSfx && (
                    <button type="button" className="win-link-btn" onClick={() => handleClearSfx('purr')} title="Hapus suara kustom">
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
              <h2 className="win-card-title">Pratinjau &amp; Profil</h2>
              <div className="win-tool-btns">
                <button type="button" className="win-link-btn" onClick={handleExportProfile}>
                  <Download size={12} /> Ekspor JSON
                </button>
                <button type="button" className="win-link-btn" onClick={() => importRef.current?.click()}>
                  <Upload size={12} /> Impor JSON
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
              <span><kbd>Ctrl+Alt+K</kbd> Pengaturan</span>
              <span><kbd>Ctrl+Alt+C</kbd> On/Off</span>
              <span><kbd>Ctrl+Alt+S</kbd> Ukuran</span>
              <span><kbd>Ctrl+Alt+B</kbd> Bones</span>
              <span><kbd>Vol ±</kbd> Meow</span>
            </div>
          </section>
        </div>
      </main>

      <footer className="win-footer">
        <span className="win-status">{notice ?? 'Tersimpan otomatis'}</span>
        <div className="win-footer-actions">
          <button
            type="button"
            className="win-btn"
            onClick={handleRestoreCursor}
            title="Kembalikan panah default Windows sekarang"
          >
            <Undo2 size={13} /> Kursor OS
          </button>
          <button type="button" className="win-btn" onClick={handleReset}>
            <RotateCcw size={13} /> Reset
          </button>
          <button
            type="button"
            className="win-btn win-btn-danger"
            onClick={() => invoke('quit_app').catch(console.error)}
          >
            Keluar
          </button>
        </div>
      </footer>
    </div>
  );
};
