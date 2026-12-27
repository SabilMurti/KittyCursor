use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AnimSpeeds {
    pub global: f32,     // 0.4 .. 2.5
    pub slap_up: f32,    // 0.4 .. 3.0 (base 42ms wind-up)
    pub slap_down: f32,  // 0.4 .. 3.0 (base 68ms downward smash)
    pub walk_run: f32,   // 0.4 .. 2.5
    pub scroll: f32,     // 0.4 .. 2.5
    pub drag: f32,       // 0.4 .. 2.5
    pub idle: f32,       // 0.4 .. 2.5
    pub tricks: f32,     // 0.4 .. 2.5
    pub reactions: f32,  // 0.4 .. 2.5
}

impl Default for AnimSpeeds {
    fn default() -> Self {
        Self {
            global: 1.0,
            slap_up: 1.0,
            slap_down: 1.0,
            walk_run: 1.0,
            scroll: 1.0,
            drag: 1.0,
            idle: 1.0,
            tricks: 1.0,
            reactions: 1.0,
        }
    }
}

impl AnimSpeeds {
    pub fn sanitized(mut self) -> Self {
        self.global = clamp_finite(self.global, 0.4, 2.5, 1.0);
        self.slap_up = clamp_finite(self.slap_up, 0.4, 3.0, 1.0);
        self.slap_down = clamp_finite(self.slap_down, 0.4, 3.0, 1.0);
        self.walk_run = clamp_finite(self.walk_run, 0.4, 2.5, 1.0);
        self.scroll = clamp_finite(self.scroll, 0.4, 2.5, 1.0);
        self.drag = clamp_finite(self.drag, 0.4, 2.5, 1.0);
        self.idle = clamp_finite(self.idle, 0.4, 2.5, 1.0);
        self.tricks = clamp_finite(self.tricks, 0.4, 2.5, 1.0);
        self.reactions = clamp_finite(self.reactions, 0.4, 2.5, 1.0);
        self
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CatSettings {
    pub enabled: bool,
    pub hide_os_cursor: bool,       // blanks Windows cursor via SetSystemCursor & restores via SPI_SETCURSORS
    pub keep_ibeam: bool,           // keeps text I-beam cursor visible for comfortable typing/coding
    pub restore_on_shell: bool,     // legacy compat (synced with shell_cursor_mode != "off")
    pub shell_cursor_mode: String,  // "cat" | "os" | "off" (Alt+Tab / Win+V / Start / Task Manager)
    pub auto_hide_fullscreen: bool, // auto-hides & pauses WebGL in fullscreen games / video
    pub scale: f32,                 // 0.30 .. 1.80
    pub opacity: f32,               // 0.35 .. 1.0
    pub speed: f32,                 // 0.5 .. 1.8 spring agility
    pub tilt_strength: f32,         // 0.0 .. 1.0 (3D turn bank & pitch)
    pub offset_px: f32,             // 0 .. 48 distance from cursor tip
    pub pet_sensitivity: f32,       // 0.5 .. 1.8 (back-and-forth petting trigger)
    pub idle_secs: f32,             // 4.0 .. 30.0 (seconds before sitting/sleeping)
    pub fur_theme: String,          // "orange" | "black" | "cream" | "calico" | "siamese" | "silver_tabby" | "gray" | "white" | "custom"
    pub custom_fur_hex: String,     // #RRGGBB
    pub custom_stripe_hex: String,  // #RRGGBB
    pub fur_style: String,          // "smooth" | "fluffy" | "plush" (3D cat model selector)
    pub renderer_mode: String,      // "sprite2d" | "3d"
    pub species: String,            // 12 clean-room procedural 2D animal species
    pub accessory: String,          // "none" | "bow" | "hat" | "glasses" | "collar"
    pub outline_style: String,      // "normal" | "thin" | "none"
    pub toy_mode: String,           // "none" | "yarn" | "mouse" | "feather" | "fish" | "surprise"
    pub laser_pounce: bool,         // stalk & pounce when cursor wiggles 85-230px away
    pub companion_count: u8,        // 0..=2 extra mini companions
    pub companion_mode: String,     // "mini" | "mixed"
    pub compact_overlay: bool,      // shrink overlay HWND to active pet/toy bounding box
    pub typing_rhythm: bool,        // bongo-style tap on keydown (ZERO keylogging!)
    pub typing_mode: String,        // "any_key" | "text_input"
    pub typing_min_keys: u8,        // 1..=20 minimum keys in a burst before keyboard appears
    pub window_perch: bool,         // trots to active window title bar when idle
    pub music_bounce: bool,         // subtle rhythmic bounce from system output peak meter
    pub pomodoro_enabled: bool,
    pub pomodoro_mins: f32,         // 5.0 .. 90.0
    pub sfx_enabled: bool,
    pub sfx_volume: f32,            // 0.0 .. 1.0
    pub custom_meow_sfx: bool,
    pub custom_purr_sfx: bool,
    pub fx_enabled: bool,           // master effects toggle
    pub fx_style: String,           // "minimal" | "soft" | "off"
    pub show_hotspot: bool,         // tiny dot at mouse tip
    pub show_bones: bool,           // debug skeleton overlay
    pub sleep_enabled: bool,        // sit -> stretch -> lie down -> sleep when idle
    pub rest_position: String,      // "cursor" | "bottom_right" | "bottom_left" | "top_right" | "top_left"
    pub auto_start: bool,           // Windows HKCU Run entry
    pub auto_check_updates: bool,   // silently checks GitHub Releases on startup
    pub gpu_mode: String,           // "auto" | "high" | "eco" (WebView2 GPU acceleration profile)
    pub anim_speeds: AnimSpeeds,    // per-category animation speed multipliers
}

impl Default for CatSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            hide_os_cursor: true,
            keep_ibeam: true,
            restore_on_shell: true,
            shell_cursor_mode: "cat".to_string(),
            auto_hide_fullscreen: true,
            scale: 0.70,
            opacity: 1.0,
            speed: 1.0,
            tilt_strength: 0.8,
            offset_px: 22.0,
            pet_sensitivity: 1.0,
            idle_secs: 8.0,
            fur_theme: "orange".to_string(),
            custom_fur_hex: "#ee8e35".to_string(),
            custom_stripe_hex: "#c55f14".to_string(),
            fur_style: "fluffy".to_string(),
            renderer_mode: "3d".to_string(),
            species: "cat".to_string(),
            accessory: "none".to_string(),
            outline_style: "normal".to_string(),
            toy_mode: "none".to_string(),
            laser_pounce: true,
            companion_count: 0,
            companion_mode: "mini".to_string(),
            compact_overlay: false,
            typing_rhythm: true,
            typing_mode: "any_key".to_string(),
            typing_min_keys: 1,
            window_perch: false,
            music_bounce: false,
            pomodoro_enabled: false,
            pomodoro_mins: 25.0,
            sfx_enabled: true,
            sfx_volume: 0.5,
            custom_meow_sfx: false,
            custom_purr_sfx: false,
            fx_enabled: true,
            fx_style: "minimal".to_string(),
            show_hotspot: true,
            show_bones: false,
            sleep_enabled: true,
            rest_position: "cursor".to_string(),
            auto_start: false,
            auto_check_updates: true,
            gpu_mode: "auto".to_string(),
            anim_speeds: AnimSpeeds::default(),
        }
    }
}

fn sanitize_hex(val: &str, fallback: &str) -> String {
    let s = val.trim();
    if s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit()) {
        s.to_ascii_lowercase()
    } else {
        fallback.to_string()
    }
}

fn clamp_finite(v: f32, lo: f32, hi: f32, fallback: f32) -> f32 {
    if v.is_finite() { v.clamp(lo, hi) } else { fallback }
}

impl CatSettings {
    pub fn sanitized(mut self) -> Self {
        self.scale = clamp_finite(self.scale, 0.30, 1.80, 0.70);
        self.opacity = clamp_finite(self.opacity, 0.35, 1.0, 1.0);
        self.speed = clamp_finite(self.speed, 0.5, 1.8, 1.0);
        self.tilt_strength = clamp_finite(self.tilt_strength, 0.0, 1.0, 0.8);
        self.offset_px = clamp_finite(self.offset_px, 0.0, 48.0, 22.0);
        self.pet_sensitivity = clamp_finite(self.pet_sensitivity, 0.5, 1.8, 1.0);
        self.idle_secs = clamp_finite(self.idle_secs, 4.0, 30.0, 8.0);
        self.pomodoro_mins = clamp_finite(self.pomodoro_mins, 5.0, 90.0, 25.0);
        self.sfx_volume = clamp_finite(self.sfx_volume, 0.0, 1.0, 0.5);
        if !matches!(self.gpu_mode.as_str(), "auto" | "high" | "eco") {
            self.gpu_mode = "auto".to_string();
        }
        if !matches!(
            self.fur_theme.as_str(),
            "orange" | "black" | "cream" | "calico" | "siamese" | "silver_tabby" | "gray" | "white" | "custom"
        ) {
            self.fur_theme = "orange".to_string();
        }
        self.custom_fur_hex = sanitize_hex(&self.custom_fur_hex, "#ee8e35");
        self.custom_stripe_hex = sanitize_hex(&self.custom_stripe_hex, "#c55f14");
        if !matches!(self.fur_style.as_str(), "smooth" | "fluffy" | "plush") {
            self.fur_style = "fluffy".to_string();
        }
        if !matches!(self.renderer_mode.as_str(), "sprite2d" | "3d") {
            self.renderer_mode = "3d".to_string();
        }
        if !matches!(
            self.species.as_str(),
            "cat"
                | "fox"
                | "bunny"
                | "puppy"
                | "bear"
                | "shiba"
                | "red_panda"
                | "hamster"
                | "duck"
                | "frog"
                | "penguin"
                | "capybara"
        ) {
            self.species = "cat".to_string();
        }
        if !matches!(
            self.accessory.as_str(),
            "none" | "bow" | "hat" | "glasses" | "collar"
        ) {
            self.accessory = "none".to_string();
        }
        if !matches!(self.outline_style.as_str(), "normal" | "thin" | "none") {
            self.outline_style = "normal".to_string();
        }
        if !matches!(
            self.toy_mode.as_str(),
            "none" | "yarn" | "mouse" | "feather" | "fish" | "surprise"
        ) {
            self.toy_mode = "none".to_string();
        }
        self.companion_count = self.companion_count.min(2);
        if !matches!(self.typing_mode.as_str(), "any_key" | "text_input") {
            self.typing_mode = "any_key".to_string();
        }
        self.typing_min_keys = self.typing_min_keys.clamp(1, 20);
        if !matches!(self.companion_mode.as_str(), "mini" | "mixed") {
            self.companion_mode = "mini".to_string();
        }
        if !matches!(self.shell_cursor_mode.as_str(), "cat" | "os" | "off") {
            self.shell_cursor_mode = if self.restore_on_shell {
                "cat".to_string()
            } else {
                "off".to_string()
            };
        }
        self.restore_on_shell = self.shell_cursor_mode != "off";
        if !matches!(self.fx_style.as_str(), "minimal" | "soft" | "off") {
            self.fx_style = "minimal".to_string();
        }
        self.fx_enabled = self.fx_style != "off";
        if !matches!(
            self.rest_position.as_str(),
            "cursor" | "bottom_right" | "bottom_left" | "top_right" | "top_left"
        ) {
            self.rest_position = "cursor".to_string();
        }
        self.anim_speeds = self.anim_speeds.sanitized();
        self
    }
}

pub fn config_dir() -> Option<PathBuf> {
    let base = dirs::config_dir()?;
    Some(base.join("KittyCursor"))
}

pub fn settings_path() -> Option<PathBuf> {
    Some(config_dir()?.join("settings.json"))
}

pub fn sfx_dir() -> Option<PathBuf> {
    Some(config_dir()?.join("sfx"))
}

pub fn find_custom_sfx_file(kind: &str) -> Option<PathBuf> {
    if !matches!(kind, "meow" | "purr") {
        return None;
    }
    let dir = sfx_dir()?;
    for ext in ["wav", "mp3", "ogg", "m4a"] {
        let candidate = dir.join(format!("{kind}.{ext}"));
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

pub fn load_settings() -> CatSettings {
    let Some(path) = settings_path() else {
        return CatSettings::default();
    };
    let Ok(meta) = fs::metadata(&path) else {
        return CatSettings::default();
    };
    if meta.len() > 128_000 {
        eprintln!("[settings] Refusing oversized settings.json ({} bytes)", meta.len());
        return CatSettings::default();
    }
    let mut cfg = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<CatSettings>(&raw).ok())
        .map(CatSettings::sanitized)
        .unwrap_or_default();
    cfg.custom_meow_sfx = find_custom_sfx_file("meow").is_some();
    cfg.custom_purr_sfx = find_custom_sfx_file("purr").is_some();
    cfg
}

pub fn save_settings(settings: &CatSettings) -> Result<(), String> {
    let path = settings_path().ok_or_else(|| "Unable to resolve config directory".to_string())?;
    let parent = path
        .parent()
        .ok_or_else(|| "Invalid settings parent directory".to_string())?;
    fs::create_dir_all(parent).map_err(|e| format!("Failed creating config dir: {e}"))?;

    let json = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Failed serializing settings: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| format!("Failed writing temp settings: {e}"))?;
    fs::rename(&tmp, &path).map_err(|e| format!("Failed finalizing settings file: {e}"))?;
    Ok(())
}

#[cfg(windows)]
pub fn apply_windows_autostart(enabled: bool) -> Result<(), String> {
    use std::process::Command;
    const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
    const APP_NAME: &str = "KittyCursor";

    if enabled {
        let exe = std::env::current_exe().map_err(|e| format!("Failed locating exe: {e}"))?;
        let quoted = format!("\"{}\"", exe.display());
        let out = Command::new("reg")
            .args(["add", RUN_KEY, "/v", APP_NAME, "/t", "REG_SZ", "/d", &quoted, "/f"])
            .output()
            .map_err(|e| format!("Failed running reg.exe: {e}"))?;
        if !out.status.success() {
            return Err(format!(
                "reg add failed: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
    } else {
        let _ = Command::new("reg")
            .args(["delete", RUN_KEY, "/v", APP_NAME, "/f"])
            .output();
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn apply_windows_autostart(_enabled: bool) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn anim_speeds_defaults_and_sanitization() {
        let legacy: CatSettings = serde_json::from_str(r#"{"scale":0.8}"#).unwrap();
        assert_eq!(legacy.anim_speeds.global, 1.0);
        assert_eq!(legacy.anim_speeds.slap_up, 1.0);
        assert_eq!(legacy.anim_speeds.slap_down, 1.0);

        let hostile = CatSettings {
            anim_speeds: AnimSpeeds {
                global: f32::NAN,
                slap_up: 99.0,
                slap_down: -5.0,
                walk_run: f32::INFINITY,
                scroll: 0.1,
                drag: 10.0,
                idle: 1.5,
                tricks: 2.0,
                reactions: 0.4,
            },
            ..Default::default()
        }
        .sanitized();
        assert_eq!(hostile.anim_speeds.global, 1.0);
        assert_eq!(hostile.anim_speeds.slap_up, 3.0);
        assert_eq!(hostile.anim_speeds.slap_down, 0.4);
        assert_eq!(hostile.anim_speeds.walk_run, 1.0);
        assert_eq!(hostile.anim_speeds.scroll, 0.4);
        assert_eq!(hostile.anim_speeds.drag, 2.5);
        assert_eq!(hostile.anim_speeds.idle, 1.5);
        assert_eq!(hostile.anim_speeds.tricks, 2.0);
        assert_eq!(hostile.anim_speeds.reactions, 0.4);
    }

    #[test]
    fn typing_mode_and_min_keys_sanitization() {
        let legacy: CatSettings = serde_json::from_str(r#"{"scale":0.7}"#).unwrap();
        assert_eq!(legacy.typing_mode, "any_key");
        assert_eq!(legacy.typing_min_keys, 1);

        let hostile = CatSettings {
            typing_mode: "bogus".to_string(),
            typing_min_keys: 255,
            ..Default::default()
        }
        .sanitized();
        assert_eq!(hostile.typing_mode, "any_key");
        assert_eq!(hostile.typing_min_keys, 20);

        let zero = CatSettings {
            typing_mode: "text_input".to_string(),
            typing_min_keys: 0,
            rest_position: "invalid_corner".to_string(),
            ..Default::default()
        }
        .sanitized();
        assert_eq!(zero.typing_mode, "text_input");
        assert_eq!(zero.typing_min_keys, 1);
        assert_eq!(zero.rest_position, "cursor");

        let br = CatSettings {
            rest_position: "bottom_right".to_string(),
            ..Default::default()
        }
        .sanitized();
        assert_eq!(br.rest_position, "bottom_right");
    }
}
