mod audio_meter;
mod keep_awake;
mod settings;
mod uiaccess;
mod uiaccess_bridge;
mod updater;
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
    scale_factor: Mutex<f64>,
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
    win_input::set_companion_flags(s.typing_rhythm, s.window_perch, s.music_bounce);
    win_input::set_compact_overlay(s.compact_overlay);
    let _ = app.emit("settings-changed", s.clone());
    if let Some(overlay) = app.get_webview_window("overlay") {
        if s.enabled {
            let _ = overlay.show();
            let _ = overlay.set_always_on_top(true);
            let _ = overlay.set_ignore_cursor_events(true);
            win_input::raise_overlay_topmost();
            win_input::force_emit_cursor();
        } else {
            uiaccess_bridge::hide_all();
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
        return Err("Invalid sound type".to_string());
    }
    if bytes.is_empty() || bytes.len() > MAX_SFX_BYTES {
        return Err("Audio size must be between 1 byte and 2 MB".to_string());
    }
    let ext = sniff_audio_ext(&bytes)
        .ok_or_else(|| "Unsupported audio format (use WAV, MP3, OGG, or M4A)".to_string())?;
    let dir = sfx_dir().ok_or_else(|| "SFX folder unavailable".to_string())?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed creating SFX folder: {e}"))?;

    remove_existing_sfx(&kind);
    let target = dir.join(format!("{kind}.{ext}"));
    let tmp = dir.join(format!("{kind}.{ext}.tmp"));
    fs::write(&tmp, &bytes).map_err(|e| format!("Failed writing audio file: {e}"))?;
    fs::rename(&tmp, &target).map_err(|e| format!("Failed saving audio file: {e}"))?;

    let next = {
        let Ok(mut g) = state.settings.lock() else {
            return Err("State locked".to_string());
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
        return Err("Invalid sound type".to_string());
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
        return Err("File access denied".to_string());
    }
    let meta = fs::metadata(&canon_path).map_err(|e| format!("Failed reading SFX metadata: {e}"))?;
    if meta.len() > MAX_SFX_BYTES as u64 {
        return Err("SFX file exceeds 2 MB limit".to_string());
    }
    let data = fs::read(&canon_path).map_err(|e| format!("Failed reading SFX file: {e}"))?;
    Ok(Some(data))
}

#[tauri::command]
fn clear_custom_sfx(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: String,
) -> Result<CatSettings, String> {
    if !matches!(kind.as_str(), "meow" | "purr") {
        return Err("Invalid sound type".to_string());
    }
    remove_existing_sfx(&kind);
    let next = {
        let Ok(mut g) = state.settings.lock() else {
            return Err("State locked".to_string());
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
async fn check_for_updates(app: AppHandle) -> Result<updater::UpdateInfo, String> {
    let info = tauri::async_runtime::spawn_blocking(updater::check_latest_release)
        .await
        .map_err(|e| format!("Update task error: {e}"))??;
    if info.update_available {
        let _ = app.emit("update-available", info.clone());
    }
    Ok(info)
}

#[tauri::command]
async fn install_update(app: AppHandle, url: String, sha256: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || updater::download_and_launch_update(&url, &sha256))
        .await
        .map_err(|e| format!("Install task error: {e}"))??;
    win_input::stop();
    win_input::restore_os_cursor();
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn open_release_url(url: String) -> Result<(), String> {
    updater::open_allowed_release_url(&url)
}

#[tauri::command]
fn set_overlay_rect(state: State<'_, AppState>, x: f64, y: f64, width: f64, height: f64) {
    let sf = state.scale_factor.lock().map(|g| *g).unwrap_or(1.0);
    win_input::apply_overlay_rect(x, y, width, height, sf);
}

#[tauri::command]
fn get_overlay_bounds(state: State<'_, AppState>) -> win_input::VirtualBounds {
    let sf = state.scale_factor.lock().map(|g| *g).unwrap_or(1.0);
    let scale = if sf.is_finite() && sf > 0.1 { sf } else { 1.0 };
    let b = win_input::overlay_bounds();
    win_input::VirtualBounds {
        x: (b.x as f64 / scale).round() as i32,
        y: (b.y as f64 / scale).round() as i32,
        width: (b.width as f64 / scale).floor().max(120.0) as i32,
        height: (b.height as f64 / scale).floor().max(120.0) as i32,
    }
}

#[tauri::command]
fn start_feed_mode(app: AppHandle, minutes: u32) -> keep_awake::FeedState {
    let st = keep_awake::start(minutes);
    win_input::set_bowl_placing(true);
    let _ = app.emit("feed-state", st.clone());
    let _ = app.emit_to("overlay", "bowl-place-mode", true);
    st
}

#[tauri::command]
fn stop_feed_mode(app: AppHandle) -> keep_awake::FeedState {
    win_input::set_bowl_placing(false);
    let st = keep_awake::stop();
    let _ = app.emit("feed-state", st.clone());
    let _ = app.emit_to("overlay", "bowl-place-mode", false);
    st
}

#[tauri::command]
fn get_feed_state() -> keep_awake::FeedState {
    keep_awake::state()
}

#[tauri::command]
fn set_bowl_placing(app: AppHandle, active: bool) {
    win_input::set_bowl_placing(active);
    let _ = app.emit_to("overlay", "bowl-place-mode", active);
}

#[tauri::command]
fn get_uiaccess_status() -> uiaccess::UiAccessStatus {
    uiaccess::status()
}

#[tauri::command]
fn run_uiaccess_action(app: AppHandle, action: String) -> Result<(), String> {
    win_input::restore_os_cursor();
    let res = uiaccess::run_action(&action);
    if res.is_ok() {
        let _ = app.emit("uiaccess-status-changed", uiaccess::status());
    }
    res
}

#[tauri::command]
fn set_uiaccess_slot_hidden(slot: u32) {
    let _ = uiaccess_bridge::write_slot(slot as usize, 0, 0, 0, 0, false, false, &[]);
}

#[tauri::command]
fn push_uiaccess_frame(req: tauri::ipc::Request<'_>) -> Result<(), String> {
    let headers = req.headers();
    let parse_i32 = |name: &str| -> Result<i32, String> {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<i32>().ok())
            .ok_or_else(|| format!("Missing header {name}"))
    };
    let parse_u32 = |name: &str| -> Result<u32, String> {
        headers
            .get(name)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.parse::<u32>().ok())
            .ok_or_else(|| format!("Missing header {name}"))
    };
    let slot = parse_u32("x-slot")? as usize;
    let vis = parse_u32("x-vis")? != 0;
    if !vis {
        return uiaccess_bridge::write_slot(slot, 0, 0, 0, 0, false, false, &[]);
    }
    let x = parse_i32("x-x")?;
    let y = parse_i32("x-y")?;
    let w = parse_u32("x-w")?;
    let h = parse_u32("x-h")?;
    let flip_y = headers
        .get("x-flip")
        .and_then(|v| v.to_str().ok())
        .map(|s| s != "0")
        .unwrap_or(true);
    let bytes = match req.body() {
        tauri::ipc::InvokeBody::Raw(b) => b.as_slice(),
        tauri::ipc::InvokeBody::Json(_) => return Err("Expected raw binary frame payload".to_string()),
    };
    uiaccess_bridge::write_slot(slot, x, y, w, h, true, flip_y, bytes)
}

#[tauri::command]
fn set_overlay_bridge_mode(app: AppHandle, active: bool) {
    if let Some(overlay) = app.get_webview_window("overlay") {
        if active {
            // Shrink overlay to a tiny 16x16 parked corner window so WebView2 keeps
            // full 60fps requestAnimationFrame without any fullscreen HWND blocking taskbar!
            let _ = overlay.set_size(PhysicalSize::new(16, 16));
            let _ = overlay.set_position(PhysicalPosition::new(0, 0));
            let _ = overlay.set_ignore_cursor_events(true);
        } else {
            let bounds = win_input::overlay_bounds();
            let _ = overlay.set_position(PhysicalPosition::new(bounds.x, bounds.y));
            let _ = overlay.set_size(PhysicalSize::new(bounds.width as u32, bounds.height as u32));
            let _ = overlay.set_always_on_top(true);
            let _ = overlay.set_ignore_cursor_events(true);
            win_input::raise_overlay_topmost();
        }
    }
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    keep_awake::stop();
    uiaccess_bridge::shutdown();
    win_input::stop();
    win_input::restore_os_cursor();
    app.exit(0);
}

fn write_crash_log(kind: &str, msg: &str) {
    let Some(dir) = settings::config_dir() else { return };
    let _ = fs::create_dir_all(&dir);
    let log_path = dir.join("last-error.log");
    let truncated: String = msg.chars().take(1800).collect();
    let body = format!(
        "[{kind}] exe={}\n{truncated}\n",
        std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default()
    );
    let _ = fs::write(log_path, body);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let prev_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        write_crash_log("panic", &info.to_string());
        uiaccess_bridge::shutdown();
        win_input::restore_os_cursor();
        prev_hook(info);
    }));

    let initial = load_settings();

    // Configure real WebView2 GPU acceleration flags BEFORE browser engine initializes.
    // Chromium sandbox stays 100% ON — UIAccess runs in the separate pure-Win32 helper!
    #[cfg(windows)]
    {
        if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
            let gpu_flags = match initial.gpu_mode.as_str() {
                "high" => "--ignore-gpu-blocklist --enable-gpu-rasterization --enable-zero-copy --enable-accelerated-2d-canvas --enable-webgl",
                "eco" => "--disable-gpu-vsync --enable-low-power-gpu-acceleration",
                _ => "--ignore-gpu-blocklist --enable-gpu-rasterization --enable-webgl",
            };
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", gpu_flags);
        }
    }

    tauri::Builder::default()
        .manage(AppState {
            settings: Mutex::new(initial.clone()),
            scale_factor: Mutex::new(1.0),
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
                let bounds = win_input::overlay_bounds();
                let _ = overlay.set_position(PhysicalPosition::new(bounds.x, bounds.y));
                let _ = overlay.set_size(PhysicalSize::new(bounds.width as u32, bounds.height as u32));
                win_input::set_overlay_origin(bounds.x, bounds.y);
                if let Ok(sf) = overlay.scale_factor() {
                    scale_factor = sf;
                    if let Ok(mut g) = app.state::<AppState>().scale_factor.lock() {
                        *g = sf;
                    }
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
            win_input::set_companion_flags(initial.typing_rhythm, initial.window_perch, initial.music_bounce);
            win_input::set_compact_overlay(initial.compact_overlay);

            // System Tray with size presets & desktop toy toggles
            let open_settings_item = MenuItem::with_id(app, "open_settings", "Settings... (Ctrl+Alt+K)", true, None::<&str>)?;
            let check_update_item = MenuItem::with_id(app, "check_update", "Check for Updates...", true, None::<&str>)?;
            let toggle_item = CheckMenuItem::with_id(app, "toggle_cat", "Enable Cat (Ctrl+Alt+C)", true, initial.enabled, None::<&str>)?;
            let bones_item = CheckMenuItem::with_id(app, "toggle_bones", "Show Bones (Ctrl+Alt+B)", true, initial.show_bones, None::<&str>)?;

            let size_sm = MenuItem::with_id(app, "size_sm", "Small (50%)", true, None::<&str>)?;
            let size_md = MenuItem::with_id(app, "size_md", "Medium (70%)", true, None::<&str>)?;
            let size_lg = MenuItem::with_id(app, "size_lg", "Large (100%)", true, None::<&str>)?;
            let size_menu = Submenu::with_items(app, "Quick Size (Ctrl+Alt+S)", true, &[&size_sm, &size_md, &size_lg])?;

            let toy_none = MenuItem::with_id(app, "toy_none", "Off", true, None::<&str>)?;
            let toy_yarn = MenuItem::with_id(app, "toy_yarn", "Yarn Ball", true, None::<&str>)?;
            let toy_mouse = MenuItem::with_id(app, "toy_mouse", "Wind-up Mouse", true, None::<&str>)?;
            let toy_feather = MenuItem::with_id(app, "toy_feather", "Feather Wand", true, None::<&str>)?;
            let toy_fish = MenuItem::with_id(app, "toy_fish", "Plush Fish", true, None::<&str>)?;
            let toy_surprise = MenuItem::with_id(app, "toy_surprise", "Surprise", true, None::<&str>)?;
            let toy_menu = Submenu::with_items(
                app,
                "Desktop Toy",
                true,
                &[&toy_none, &toy_yarn, &toy_mouse, &toy_feather, &toy_fish, &toy_surprise],
            )?;

            let feed_15 = MenuItem::with_id(app, "feed_15", "15 minutes", true, None::<&str>)?;
            let feed_30 = MenuItem::with_id(app, "feed_30", "30 minutes", true, None::<&str>)?;
            let feed_60 = MenuItem::with_id(app, "feed_60", "1 hour", true, None::<&str>)?;
            let feed_120 = MenuItem::with_id(app, "feed_120", "2 hours", true, None::<&str>)?;
            let feed_inf = MenuItem::with_id(app, "feed_inf", "Unlimited", true, None::<&str>)?;
            let feed_stop = MenuItem::with_id(app, "feed_stop", "Stop Feeding", true, None::<&str>)?;
            let feed_menu = Submenu::with_items(
                app,
                "Feed (Keep Awake)",
                true,
                &[&feed_15, &feed_30, &feed_60, &feed_120, &feed_inf, &feed_stop],
            )?;

            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[&open_settings_item, &check_update_item, &toggle_item, &size_menu, &toy_menu, &feed_menu, &bones_item, &sep, &quit_item],
            )?;

            let toggle_ref = toggle_item.clone();
            let bones_ref = bones_item.clone();

            let mut tray_builder = TrayIconBuilder::with_id("kitty-cursor-tray")
                .menu(&menu)
                .tooltip("KittyCursor — Click for Settings")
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
                        "check_update" => {
                            show_settings_window(app);
                            let app_c = app.clone();
                            std::thread::spawn(move || {
                                match updater::check_latest_release() {
                                    Ok(info) => {
                                        let _ = app_c.emit_to("settings", "update-checked", info);
                                    }
                                    Err(err) => {
                                        eprintln!("[updater] {err}");
                                        let _ = app_c.emit_to("settings", "update-error", err);
                                    }
                                }
                            });
                        }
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
                        "toy_feather" => apply_change(&|g| g.toy_mode = "feather".to_string()),
                        "toy_fish" => apply_change(&|g| g.toy_mode = "fish".to_string()),
                        "toy_surprise" => apply_change(&|g| g.toy_mode = "surprise".to_string()),
                        "feed_15" | "feed_30" | "feed_60" | "feed_120" | "feed_inf" => {
                            let mins = match event.id().as_ref() {
                                "feed_15" => 15,
                                "feed_30" => 30,
                                "feed_60" => 60,
                                "feed_120" => 120,
                                _ => 0,
                            };
                            let st = keep_awake::start(mins);
                            win_input::set_bowl_placing(true);
                            let _ = app.emit("feed-state", st);
                            let _ = app.emit_to("overlay", "bowl-place-mode", true);
                        }
                        "feed_stop" => {
                            win_input::set_bowl_placing(false);
                            let st = keep_awake::stop();
                            let _ = app.emit("feed-state", st);
                            let _ = app.emit_to("overlay", "bowl-place-mode", false);
                        }
                        "quit" => {
                            keep_awake::stop();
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

            // Automatically start the signed pure-Win32 UIAccess helper if installed.
            let _ = uiaccess::try_autostart_helper();

            // Silent background update check (~6s after startup, never blocks launch)
            if initial.auto_check_updates {
                let upd_app = handle.clone();
                std::thread::Builder::new()
                    .name("kitty-update-check".into())
                    .spawn(move || {
                        std::thread::sleep(std::time::Duration::from_secs(6));
                        match updater::check_latest_release() {
                            Ok(info) if info.update_available => {
                                if let Some(t) = upd_app.tray_by_id("kitty-cursor-tray") {
                                    let _ = t.set_tooltip(Some(&format!(
                                        "KittyCursor — Update v{} available!",
                                        info.latest_version
                                    )));
                                }
                                let _ = upd_app.emit_to("settings", "update-available", info);
                            }
                            Ok(_) => {}
                            Err(err) => eprintln!("[updater] Background check skipped: {err}"),
                        }
                    })
                    .ok();
            }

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
            check_for_updates,
            install_update,
            open_release_url,
            set_overlay_rect,
            get_overlay_bounds,
            start_feed_mode,
            stop_feed_mode,
            get_feed_state,
            set_bowl_placing,
            get_uiaccess_status,
            run_uiaccess_action,
            push_uiaccess_frame,
            set_uiaccess_slot_hidden,
            set_overlay_bridge_mode,
            quit_app,
        ])
        .build(tauri::generate_context!())
        .unwrap_or_else(|err| {
            let msg = format!("error while building KittyCursor: {err}");
            write_crash_log("build", &msg);
            win_input::restore_os_cursor();
            panic!("{msg}");
        })
        .run(|_app, event| {
            if let tauri::RunEvent::Exit = event {
                keep_awake::stop();
                uiaccess_bridge::shutdown();
                win_input::stop();
                win_input::restore_os_cursor();
            }
        });
}
