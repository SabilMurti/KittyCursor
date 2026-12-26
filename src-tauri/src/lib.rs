mod settings;
mod win_input;

use settings::{
    apply_windows_autostart, find_custom_sfx_file, load_settings, save_settings, sfx_dir,
    CatSettings,
};
use std::fs;
use std::sync::Mutex;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WindowEvent,
};

struct AppState {
    settings: Mutex<CatSettings>,
}

const MAX_SFX_BYTES: usize = 2_000_000;

fn broadcast_settings(app: &AppHandle, s: &CatSettings) {
    win_input::set_os_cursor_policy(
        s.enabled && s.hide_os_cursor,
        s.keep_ibeam,
        &s.shell_cursor_mode,
        &s.fur_theme,
        s.auto_hide_fullscreen,
    );
    let _ = app.emit("settings-changed", s.clone());
    if let Some(overlay) = app.get_webview_window("overlay") {
        if s.enabled {
            let _ = overlay.show();
            let _ = overlay.set_always_on_top(true);
            let _ = overlay.set_ignore_cursor_events(true);
            win_input::raise_overlay_topmost();
            win_input::force_emit_cursor();
        } else {
            let _ = overlay.hide();
        }
    }
}

fn show_settings_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("settings") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn sniff_audio_ext(bytes: &[u8]) -> Option<&'static str> {
    if bytes.len() < 12 {
        return None;
    }
    if &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WAVE" {
        return Some("wav");
    }
    if &bytes[0..3] == b"ID3" || (bytes[0] == 0xFF && (bytes[1] & 0xE0) == 0xE0) {
        return Some("mp3");
    }
    if &bytes[0..4] == b"OggS" {
        return Some("ogg");
    }
    if &bytes[4..8] == b"ftyp" {
        return Some("m4a");
    }
    None
}

fn remove_existing_sfx(kind: &str) {
    if let Some(dir) = sfx_dir() {
        for ext in ["wav", "mp3", "ogg", "m4a"] {
            let p = dir.join(format!("{kind}.{ext}"));
            if p.is_file() {
                let _ = fs::remove_file(p);
            }
        }
    }
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> CatSettings {
    state.settings.lock().map(|g| g.clone()).unwrap_or_default()
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    next: CatSettings,
) -> Result<CatSettings, String> {
    let mut clean = next.sanitized();
    clean.custom_meow_sfx = find_custom_sfx_file("meow").is_some();
    clean.custom_purr_sfx = find_custom_sfx_file("purr").is_some();

    let prev_auto = state.settings.lock().map(|g| g.auto_start).unwrap_or(false);
    if clean.auto_start != prev_auto {
        apply_windows_autostart(clean.auto_start)?;
    }
    save_settings(&clean)?;
    if let Ok(mut guard) = state.settings.lock() {
        *guard = clean.clone();
    }
    broadcast_settings(&app, &clean);
    Ok(clean)
}

#[tauri::command]
fn reset_settings(app: AppHandle, state: State<'_, AppState>) -> Result<CatSettings, String> {
    let mut def = CatSettings::default();
    def.custom_meow_sfx = find_custom_sfx_file("meow").is_some();
    def.custom_purr_sfx = find_custom_sfx_file("purr").is_some();
    let _ = apply_windows_autostart(false);
    save_settings(&def)?;
    if let Ok(mut guard) = state.settings.lock() {
        *guard = def.clone();
    }
    broadcast_settings(&app, &def);
    Ok(def)
}

#[tauri::command]
fn open_settings_window(app: AppHandle) {
    show_settings_window(&app);
}

#[tauri::command]
fn preview_anim(app: AppHandle, state: String) {
    let _ = app.emit_to("overlay", "preview-anim", state);
}

#[tauri::command]
fn restore_cursor_now(app: AppHandle, state: State<'_, AppState>) {
    let next = {
        let Ok(mut g) = state.settings.lock() else {
            win_input::restore_os_cursor();
            return;
        };
        g.hide_os_cursor = false;
        let _ = save_settings(&g);
        g.clone()
    };
    win_input::set_os_cursor_policy(
        false,
        next.keep_ibeam,
        &next.shell_cursor_mode,
        &next.fur_theme,
        next.auto_hide_fullscreen,
    );
    let _ = app.emit("settings-changed", next);
}

#[tauri::command]
fn open_config_dir() -> Result<(), String> {
    let path = settings::config_dir().ok_or_else(|| "Config directory unavailable".to_string())?;
    fs::create_dir_all(&path).map_err(|e| format!("Failed creating config dir: {e}"))?;
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Failed opening explorer: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn save_custom_sfx(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: String,
    bytes: Vec<u8>,
) -> Result<CatSettings, String> {
    if !matches!(kind.as_str(), "meow" | "purr") {
        return Err("Jenis suara tidak valid".to_string());
    }
    if bytes.is_empty() || bytes.len() > MAX_SFX_BYTES {
        return Err("Ukuran audio harus antara 1 byte dan 2 MB".to_string());
    }
    let ext = sniff_audio_ext(&bytes)
        .ok_or_else(|| "Format audio tidak didukung (gunakan WAV, MP3, OGG, atau M4A)".to_string())?;
    let dir = sfx_dir().ok_or_else(|| "Folder SFX tidak tersedia".to_string())?;
    fs::create_dir_all(&dir).map_err(|e| format!("Gagal membuat folder SFX: {e}"))?;

    remove_existing_sfx(&kind);
    let target = dir.join(format!("{kind}.{ext}"));
    let tmp = dir.join(format!("{kind}.{ext}.tmp"));
    fs::write(&tmp, &bytes).map_err(|e| format!("Gagal menulis file audio: {e}"))?;
    fs::rename(&tmp, &target).map_err(|e| format!("Gagal menyimpan file audio: {e}"))?;

    let next = {
        let Ok(mut g) = state.settings.lock() else {
            return Err("State terkunci".to_string());
        };
        if kind == "meow" {
            g.custom_meow_sfx = true;
        } else {
            g.custom_purr_sfx = true;
        }
        let _ = save_settings(&g);
        g.clone()
    };
    let _ = app.emit("sfx-changed", kind);
    broadcast_settings(&app, &next);
    Ok(next)
}

#[tauri::command]
fn load_custom_sfx(kind: String) -> Result<Option<Vec<u8>>, String> {
    if !matches!(kind.as_str(), "meow" | "purr") {
        return Err("Jenis suara tidak valid".to_string());
    }
    let Some(dir) = sfx_dir() else {
        return Ok(None);
    };
    let Some(path) = find_custom_sfx_file(&kind) else {
        return Ok(None);
    };
    let canon_dir = fs::canonicalize(&dir).map_err(|e| format!("Canonical dir error: {e}"))?;
    let canon_path = fs::canonicalize(&path).map_err(|e| format!("Canonical path error: {e}"))?;
    if !canon_path.starts_with(&canon_dir) {
        return Err("Akses file ditolak".to_string());
    }
    let data = fs::read(&canon_path).map_err(|e| format!("Gagal membaca file SFX: {e}"))?;
    if data.len() > MAX_SFX_BYTES {
        return Err("File SFX melebihi batas 2 MB".to_string());
    }
    Ok(Some(data))
}

#[tauri::command]
fn clear_custom_sfx(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: String,
) -> Result<CatSettings, String> {
    if !matches!(kind.as_str(), "meow" | "purr") {
        return Err("Jenis suara tidak valid".to_string());
    }
    remove_existing_sfx(&kind);
    let next = {
        let Ok(mut g) = state.settings.lock() else {
            return Err("State terkunci".to_string());
        };
        if kind == "meow" {
            g.custom_meow_sfx = false;
        } else {
            g.custom_purr_sfx = false;
        }
        let _ = save_settings(&g);
        g.clone()
    };
    let _ = app.emit("sfx-changed", kind);
    broadcast_settings(&app, &next);
    Ok(next)
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    win_input::stop();
    win_input::restore_os_cursor();
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        win_input::restore_os_cursor();
        prev_hook(info);
    }));

    let initial = load_settings();

    tauri::Builder::default()
        .manage(AppState {
            settings: Mutex::new(initial.clone()),
        })
        .on_window_event(|window, event| {
            if window.label() == "settings" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            } else if window.label() == "overlay" {
                if let WindowEvent::Destroyed = event {
                    win_input::stop();
                }
            }
        })
        .setup(move |app| {
            let handle = app.handle().clone();

            let mut scale_factor = 1.0_f64;
            if let Some(overlay) = app.get_webview_window("overlay") {
                let bounds = win_input::virtual_bounds();
                let _ = overlay.set_position(PhysicalPosition::new(bounds.x, bounds.y));
                let _ = overlay.set_size(PhysicalSize::new(bounds.width as u32, bounds.height as u32));
                win_input::set_overlay_origin(bounds.x, bounds.y);
                if let Ok(sf) = overlay.scale_factor() {
                    scale_factor = sf;
                }
                let _ = overlay.set_always_on_top(true);
                let _ = overlay.set_skip_taskbar(true);
                let _ = overlay.set_ignore_cursor_events(true);
                if let Ok(hwnd) = overlay.hwnd() {
                    win_input::set_overlay_hwnd(hwnd.0 as isize);
                }
                if !initial.enabled {
                    let _ = overlay.hide();
                }
            }
            win_input::set_os_cursor_policy(
                initial.enabled && initial.hide_os_cursor,
                initial.keep_ibeam,
                &initial.shell_cursor_mode,
                &initial.fur_theme,
                initial.auto_hide_fullscreen,
            );

            // System Tray with size presets & desktop toy toggles
            let open_settings_item = MenuItem::with_id(app, "open_settings", "Pengaturan... (Ctrl+Alt+K)", true, None::<&str>)?;
            let toggle_item = CheckMenuItem::with_id(app, "toggle_cat", "Aktifkan Kucing (Ctrl+Alt+C)", true, initial.enabled, None::<&str>)?;
            let bones_item = CheckMenuItem::with_id(app, "toggle_bones", "Show Bones (Ctrl+Alt+B)", true, initial.show_bones, None::<&str>)?;

            let size_sm = MenuItem::with_id(app, "size_sm", "Kecil (50%)", true, None::<&str>)?;
            let size_md = MenuItem::with_id(app, "size_md", "Sedang (70%)", true, None::<&str>)?;
            let size_lg = MenuItem::with_id(app, "size_lg", "Besar (100%)", true, None::<&str>)?;
            let size_menu = Submenu::with_items(app, "Ukuran Cepat (Ctrl+Alt+S)", true, &[&size_sm, &size_md, &size_lg])?;

            let toy_none = MenuItem::with_id(app, "toy_none", "Mati", true, None::<&str>)?;
            let toy_yarn = MenuItem::with_id(app, "toy_yarn", "Bola Benang", true, None::<&str>)?;
            let toy_mouse = MenuItem::with_id(app, "toy_mouse", "Tikus Kecil", true, None::<&str>)?;
            let toy_menu = Submenu::with_items(app, "Mainan Desktop", true, &[&toy_none, &toy_yarn, &toy_mouse])?;

            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Keluar", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[&open_settings_item, &toggle_item, &size_menu, &toy_menu, &bones_item, &sep, &quit_item],
            )?;

            let toggle_ref = toggle_item.clone();
            let bones_ref = bones_item.clone();

            let mut tray_builder = TrayIconBuilder::with_id("kitty-cursor-tray")
                .menu(&menu)
                .tooltip("KittyCursor — Klik untuk Pengaturan")
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_settings_window(tray.app_handle());
                    }
                })
                .on_menu_event(move |app, event| {
                    let apply_change = |f: &dyn Fn(&mut CatSettings)| {
                        let state = app.state::<AppState>();
                        let next = {
                            let Ok(mut g) = state.settings.lock() else { return };
                            f(&mut g);
                            g.clone()
                        };
                        let _ = save_settings(&next);
                        broadcast_settings(app, &next);
                    };
                    match event.id().as_ref() {
                        "open_settings" => show_settings_window(app),
                        "toggle_cat" => {
                            apply_change(&|g| g.enabled = !g.enabled);
                            if let Ok(g) = app.state::<AppState>().settings.lock() {
                                let _ = toggle_ref.set_checked(g.enabled);
                            }
                        }
                        "toggle_bones" => {
                            apply_change(&|g| g.show_bones = !g.show_bones);
                            if let Ok(g) = app.state::<AppState>().settings.lock() {
                                let _ = bones_ref.set_checked(g.show_bones);
                            }
                        }
                        "size_sm" => apply_change(&|g| g.scale = 0.50),
                        "size_md" => apply_change(&|g| g.scale = 0.70),
                        "size_lg" => apply_change(&|g| g.scale = 1.00),
                        "toy_none" => apply_change(&|g| g.toy_mode = "none".to_string()),
                        "toy_yarn" => apply_change(&|g| g.toy_mode = "yarn".to_string()),
                        "toy_mouse" => apply_change(&|g| g.toy_mode = "mouse".to_string()),
                        "quit" => {
                            win_input::stop();
                            win_input::restore_os_cursor();
                            app.exit(0);
                        }
                        _ => {}
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder.build(app)?;

            let hk_app = handle.clone();
            let hk_toggle = toggle_item.clone();
            let hk_bones = bones_item.clone();
            win_input::start(handle, scale_factor, move |hk_id| match hk_id {
                1 => show_settings_window(&hk_app),
                2 => {
                    let state = hk_app.state::<AppState>();
                    let next = {
                        let Ok(mut g) = state.settings.lock() else { return };
                        g.show_bones = !g.show_bones;
                        g.clone()
                    };
                    let _ = hk_bones.set_checked(next.show_bones);
                    let _ = save_settings(&next);
                    broadcast_settings(&hk_app, &next);
                }
                3 => {
                    let state = hk_app.state::<AppState>();
                    let next = {
                        let Ok(mut g) = state.settings.lock() else { return };
                        g.enabled = !g.enabled;
                        g.clone()
                    };
                    let _ = hk_toggle.set_checked(next.enabled);
                    let _ = save_settings(&next);
                    broadcast_settings(&hk_app, &next);
                }
                4 => {
                    // Cycle quick size presets: 50% -> 70% -> 100% -> 50%
                    let state = hk_app.state::<AppState>();
                    let next = {
                        let Ok(mut g) = state.settings.lock() else { return };
                        g.scale = if g.scale < 0.60 {
                            0.70
                        } else if g.scale < 0.90 {
                            1.00
                        } else {
                            0.50
                        };
                        g.clone()
                    };
                    let _ = save_settings(&next);
                    broadcast_settings(&hk_app, &next);
                }
                _ => {}
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            update_settings,
            reset_settings,
            open_settings_window,
            preview_anim,
            restore_cursor_now,
            open_config_dir,
            save_custom_sfx,
            load_custom_sfx,
            clear_custom_sfx,
            quit_app,
        ])
        .build(tauri::generate_context!())
        .expect("error while building KittyCursor")
        .run(|_app, event| {
            if let tauri::RunEvent::Exit = event {
                win_input::stop();
                win_input::restore_os_cursor();
            }
        });
}
