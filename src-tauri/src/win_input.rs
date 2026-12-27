use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WinCursorSnapshot {
    pub x: f64,
    pub y: f64,
    pub events: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VirtualBounds {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

// Event bit flags drained safely every 16ms outside the WH_MOUSE_LL callback!
pub const EVT_LEFT_DOWN: u32 = 1 << 0;
pub const EVT_RIGHT_DOWN: u32 = 1 << 1;
pub const EVT_MIDDLE_DOWN: u32 = 1 << 2;
pub const EVT_LEFT_UP: u32 = 1 << 3;
pub const EVT_WHEEL_DOWN: u32 = 1 << 4;
pub const EVT_WHEEL_UP: u32 = 1 << 5;
pub const EVT_DBLCLICK: u32 = 1 << 6;
pub const EVT_VOLUME: u32 = 1 << 7;
// Privacy-safe typing pulse (NO key codes, NO characters ever read or stored!)
pub const EVT_TYPE_TAP: u32 = 1 << 8;
pub const EVT_CANCEL: u32 = 1 << 9;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PerchTarget {
    pub x: f64,
    pub y: f64,
}

#[cfg(windows)]
mod imp {
    use super::*;
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicBool, AtomicI32, AtomicU32, AtomicU64, Ordering};
    use std::thread;
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    struct MonitorInfo {
        cb_size: u32,
        rc_monitor: Rect,
        rc_work: Rect,
        dw_flags: u32,
    }

    #[repr(C)]
    struct Msg {
        hwnd: *mut c_void,
        message: u32,
        w_param: usize,
        l_param: isize,
        time: u32,
        pt: Point,
    }

    #[repr(C)]
    struct MsllHookStruct {
        pt: Point,
        mouse_data: u32,
        flags: u32,
        time: u32,
        dw_extra_info: usize,
    }

    #[repr(C)]
    struct KbdllHookStruct {
        vk_code: u32,
        scan_code: u32,
        flags: u32,
        time: u32,
        dw_extra_info: usize,
    }

    type HookProc = Option<unsafe extern "system" fn(i32, usize, isize) -> isize>;

    #[repr(C)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    #[repr(C)]
    struct GuiThreadInfo {
        cb_size: u32,
        flags: u32,
        hwnd_active: *mut c_void,
        hwnd_focus: *mut c_void,
        hwnd_capture: *mut c_void,
        hwnd_menu_owner: *mut c_void,
        hwnd_move_size: *mut c_void,
        hwnd_caret: *mut c_void,
        rc_caret: Rect,
    }

    #[link(name = "user32")]
    extern "system" {
        fn SetWindowsHookExW(id_hook: i32, lpfn: HookProc, hmod: *mut c_void, thread_id: u32) -> *mut c_void;
        fn CallNextHookEx(hhk: *mut c_void, code: i32, w_param: usize, l_param: isize) -> isize;
        fn UnhookWindowsHookEx(hhk: *mut c_void) -> i32;
        fn GetMessageW(msg: *mut Msg, hwnd: *mut c_void, min: u32, max: u32) -> i32;
        fn TranslateMessage(msg: *const Msg) -> i32;
        fn DispatchMessageW(msg: *const Msg) -> isize;
        fn PostThreadMessageW(thread_id: u32, msg: u32, w_param: usize, l_param: isize) -> i32;
        fn RegisterHotKey(hwnd: *mut c_void, id: i32, fs_modifiers: u32, vk: u32) -> i32;
        fn UnregisterHotKey(hwnd: *mut c_void, id: i32) -> i32;
        fn GetCursorPos(pt: *mut Point) -> i32;
        fn GetSystemMetrics(index: i32) -> i32;
        fn CreateCursor(
            h_inst: *mut c_void,
            x_hot_spot: i32,
            y_hot_spot: i32,
            width: i32,
            height: i32,
            pv_and_plane: *const u8,
            pv_xor_plane: *const u8,
        ) -> *mut c_void;
        fn SetSystemCursor(hcur: *mut c_void, id: u32) -> i32;
        fn LoadCursorFromFileW(lp_file_name: *const u16) -> *mut c_void;
        fn SystemParametersInfoW(ui_action: u32, ui_param: u32, pv_param: *mut c_void, f_win_ini: u32) -> i32;
        fn SetWindowPos(hwnd: *mut c_void, insert_after: isize, x: i32, y: i32, cx: i32, cy: i32, flags: u32) -> i32;
        fn GetForegroundWindow() -> *mut c_void;
        fn GetClassNameW(hwnd: *mut c_void, buf: *mut u16, max_count: i32) -> i32;
        fn GetWindowRect(hwnd: *mut c_void, rect: *mut Rect) -> i32;
        fn GetWindowLongW(hwnd: *mut c_void, index: i32) -> i32;
        fn SetWindowLongW(hwnd: *mut c_void, index: i32, new_long: i32) -> i32;
        fn GetWindowThreadProcessId(hwnd: *mut c_void, pid: *mut u32) -> u32;
        fn MonitorFromWindow(hwnd: *mut c_void, flags: u32) -> *mut c_void;
        fn GetMonitorInfoW(hmon: *mut c_void, info: *mut MonitorInfo) -> i32;
        fn GetAsyncKeyState(v_key: i32) -> i16;
        fn GetGUIThreadInfo(id_thread: u32, pgui: *mut GuiThreadInfo) -> i32;
    }

    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(pv_reserved: *mut c_void, dw_co_init: u32) -> i32;
        fn CoUninitialize();
        fn CoCreateInstance(
            rclsid: *const Guid,
            p_unk_outer: *mut c_void,
            dw_cls_context: u32,
            riid: *const Guid,
            ppv: *mut *mut c_void,
        ) -> i32;
    }

    #[link(name = "shell32")]
    extern "system" {
        fn SHQueryUserNotificationState(pquns: *mut i32) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
        fn GetCurrentProcessId() -> u32;
        fn SetConsoleCtrlHandler(handler: Option<unsafe extern "system" fn(u32) -> i32>, add: i32) -> i32;
    }

    const HWND_TOPMOST: isize = -1;
    const SWP_NOSIZE: u32 = 0x0001;
    const SWP_NOMOVE: u32 = 0x0002;
    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_ASYNCWINDOWPOS: u32 = 0x4000;
    const VK_CONTROL: i32 = 0x11;
    const VK_MENU: i32 = 0x12;
    const VK_LWIN: i32 = 0x5B;
    const VK_RWIN: i32 = 0x5C;
    const VK_ESCAPE: u32 = 0x1B;
    const GUI_CARETBLINKING: u32 = 0x00000001;
    const COINIT_MULTITHREADED: u32 = 0;
    const CLSCTX_INPROC_SERVER: u32 = 1;
    const UIA_VALUE_PATTERN_ID: i32 = 10002;
    const UIA_TEXT_EDIT_PATTERN_ID: i32 = 10032;
    const UIA_COMBOBOX_CONTROL_TYPE_ID: i32 = 50003;
    const UIA_EDIT_CONTROL_TYPE_ID: i32 = 50004;
    const UIA_DOCUMENT_CONTROL_TYPE_ID: i32 = 50030;
    const CLSID_CUI_AUTOMATION: Guid = Guid {
        data1: 0xff48dba4,
        data2: 0x60ef,
        data3: 0x4201,
        data4: [0xaa, 0x87, 0x54, 0x10, 0x3e, 0xef, 0x59, 0x4e],
    };
    const IID_IUI_AUTOMATION: Guid = Guid {
        data1: 0x30cbe57d,
        data2: 0xd9d0,
        data3: 0x452a,
        data4: [0xab, 0x13, 0x7a, 0xc5, 0xac, 0x48, 0x25, 0xee],
    };
    const IID_IUI_AUTOMATION2: Guid = Guid {
        data1: 0x34723aff,
        data2: 0x0c9d,
        data3: 0x49d0,
        data4: [0x98, 0x96, 0x7a, 0xb5, 0x2d, 0xf8, 0xcd, 0x8a],
    };
    const IID_IUI_AUTOMATION_VALUE_PATTERN: Guid = Guid {
        data1: 0xa94cd8b1,
        data2: 0x0844,
        data3: 0x4cd6,
        data4: [0x9d, 0x2d, 0x64, 0x05, 0x37, 0xab, 0x39, 0xe9],
    };
    const MONITOR_DEFAULTTONEAREST: u32 = 2;
    const GWL_STYLE: i32 = -16;
    const GWL_EXSTYLE: i32 = -20;
    const WS_CAPTION: i32 = 0x00C00000;
    const WS_EX_TOOLWINDOW: i32 = 0x00000080;
    const WS_EX_APPWINDOW: i32 = 0x00040000;
    const WS_EX_NOACTIVATE: i32 = 0x08000000;

    // Note: intentionally exclude QUNS_BUSY (2) because Windows 11 reports QUNS_BUSY even on
    // normal desktops with DND/Focus Assist or floating notch/overlay widgets!
    const QUNS_RUNNING_D3D_FULL_SCREEN: i32 = 3;
    const QUNS_PRESENTATION_MODE: i32 = 4;

    const WH_MOUSE_LL: i32 = 14;
    const WH_KEYBOARD_LL: i32 = 13;
    const WM_QUIT: u32 = 0x0012;
    const WM_HOTKEY: u32 = 0x0312;
    const WM_KEYDOWN: usize = 0x0100;
    const WM_SYSKEYDOWN: usize = 0x0104;
    const WM_MOUSEMOVE: usize = 0x0200;
    const WM_LBUTTONDOWN: usize = 0x0201;
    const WM_LBUTTONUP: usize = 0x0202;
    const WM_RBUTTONDOWN: usize = 0x0204;
    const WM_MBUTTONDOWN: usize = 0x0207;
    const WM_MOUSEWHEEL: usize = 0x020A;

    const VK_VOLUME_MUTE: u32 = 0xAD;
    const VK_VOLUME_DOWN: u32 = 0xAE;
    const VK_VOLUME_UP: u32 = 0xAF;

    const MOD_ALT: u32 = 0x0001;
    const MOD_CONTROL: u32 = 0x0002;
    const MOD_NOREPEAT: u32 = 0x4000;
    const VK_B: u32 = 0x42;
    const VK_C: u32 = 0x43;
    const VK_K: u32 = 0x4B;
    const VK_S: u32 = 0x53;

    const HOTKEY_SETTINGS: isize = 1;
    const HOTKEY_BONES: isize = 2;
    const HOTKEY_TOGGLE: isize = 3;
    const HOTKEY_SIZE: isize = 4;

    const SM_XVIRTUALSCREEN: i32 = 76;
    const SM_YVIRTUALSCREEN: i32 = 77;
    const SM_CXVIRTUALSCREEN: i32 = 78;
    const SM_CYVIRTUALSCREEN: i32 = 79;

    const SPI_SETCURSORS: u32 = 0x0057;
    const OCR_NORMAL: u32 = 32512;
    const OCR_IBEAM: u32 = 32513;
    const OCR_WAIT: u32 = 32514;
    const OCR_CROSS: u32 = 32515;
    const OCR_UP: u32 = 32516;
    const OCR_SIZEALL: u32 = 32646;
    const OCR_NO: u32 = 32648;
    const OCR_HAND: u32 = 32649;
    const OCR_APPSTARTING: u32 = 32650;

    static RUNNING: AtomicBool = AtomicBool::new(false);
    static OS_CURSOR_HIDDEN: AtomicBool = AtomicBool::new(false);
    static WANT_HIDE_OS: AtomicBool = AtomicBool::new(false);
    static KEEP_IBEAM: AtomicBool = AtomicBool::new(true);
    static AUTO_HIDE_FULLSCREEN: AtomicBool = AtomicBool::new(true);
    // 0 = off, 1 = os arrow, 2 = animated cat .ani hardware cursor
    static SHELL_CURSOR_MODE: AtomicU32 = AtomicU32::new(2);
    // 0=orange, 1=black, 2=cream, 3=calico, 4=gray, 5=white
    static SHELL_THEME_IDX: AtomicU32 = AtomicU32::new(0);
    // 0 = normal (blank for WebGL overlay), 1 = native OS arrow, 2 = shell cat .ani
    static ACTIVE_SWAP_STATE: AtomicU32 = AtomicU32::new(0);
    static FULLSCREEN_ACTIVE: AtomicBool = AtomicBool::new(false);
    static FORCE_EMIT: AtomicBool = AtomicBool::new(false);
    static OVERLAY_HWND: AtomicU64 = AtomicU64::new(0);
    static HOOK_THREAD_ID: AtomicU32 = AtomicU32::new(0);
    static CURSOR_X: AtomicI32 = AtomicI32::new(0);
    static CURSOR_Y: AtomicI32 = AtomicI32::new(0);
    static ORIGIN_X: AtomicI32 = AtomicI32::new(0);
    static ORIGIN_Y: AtomicI32 = AtomicI32::new(0);
    static EVENT_FLAGS: AtomicU32 = AtomicU32::new(0);
    static LAST_LDOWN_MS: AtomicU64 = AtomicU64::new(0);
    static LAST_RDOWN_MS: AtomicU64 = AtomicU64::new(0);
    static LAST_TYPE_MS: AtomicU64 = AtomicU64::new(0);
    static COMPACT_OVERLAY_ON: AtomicBool = AtomicBool::new(true);
    static BOWL_PLACING: AtomicBool = AtomicBool::new(false);
    static TYPING_RHYTHM_ON: AtomicBool = AtomicBool::new(true);
    // 0 = any_key, 1 = text_input
    static TYPING_MODE: AtomicU32 = AtomicU32::new(0);
    static FOCUSED_IS_TEXT_INPUT: AtomicBool = AtomicBool::new(false);
    static WINDOW_PERCH_ON: AtomicBool = AtomicBool::new(true);
    static MUSIC_BOUNCE_ON: AtomicBool = AtomicBool::new(false);
    static START_INSTANT: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
    static WORKER_THREADS: std::sync::Mutex<Vec<thread::Thread>> = std::sync::Mutex::new(Vec::new());

    fn register_worker_thread(t: thread::Thread) {
        if let Ok(mut g) = WORKER_THREADS.lock() {
            g.push(t);
        }
    }

    fn wake_and_clear_workers() {
        if let Ok(mut g) = WORKER_THREADS.lock() {
            for t in g.drain(..) {
                t.unpark();
            }
        }
    }

    const CURSOR_ANI_ORANGE: &[u8] = include_bytes!("../cursors/orange.ani");
    const CURSOR_ANI_BLACK: &[u8] = include_bytes!("../cursors/black.ani");
    const CURSOR_ANI_CREAM: &[u8] = include_bytes!("../cursors/cream.ani");
    const CURSOR_ANI_CALICO: &[u8] = include_bytes!("../cursors/calico.ani");
    const CURSOR_ANI_GRAY: &[u8] = include_bytes!("../cursors/gray.ani");
    const CURSOR_ANI_WHITE: &[u8] = include_bytes!("../cursors/white.ani");

    fn theme_to_idx(theme: &str) -> u32 {
        match theme {
            "black" => 1,
            "cream" | "siamese" => 2,
            "calico" => 3,
            "gray" | "silver_tabby" => 4,
            "white" => 5,
            _ => 0,
        }
    }

    fn theme_asset(idx: u32) -> (&'static str, &'static [u8]) {
        match idx {
            1 => ("black.ani", CURSOR_ANI_BLACK),
            2 => ("cream.ani", CURSOR_ANI_CREAM),
            3 => ("calico.ani", CURSOR_ANI_CALICO),
            4 => ("gray.ani", CURSOR_ANI_GRAY),
            5 => ("white.ani", CURSOR_ANI_WHITE),
            _ => ("orange.ani", CURSOR_ANI_ORANGE),
        }
    }

    fn ensure_shell_ani_path(idx: u32) -> Option<std::path::PathBuf> {
        let (file, bytes) = theme_asset(idx);
        let dir = crate::settings::config_dir()?.join("cursors");
        std::fs::create_dir_all(&dir).ok()?;
        let path = dir.join(file);
        let need_write = std::fs::metadata(&path)
            .map(|m| m.len() != bytes.len() as u64)
            .unwrap_or(true);
        if need_write {
            let tmp = dir.join(format!("{file}.tmp"));
            std::fs::write(&tmp, bytes).ok()?;
            let _ = std::fs::rename(&tmp, &path);
        }
        Some(path)
    }

    unsafe extern "system" fn console_ctrl_handler(_ctrl_type: u32) -> i32 {
        restore_os_cursor();
        0
    }

    pub fn set_overlay_hwnd(raw: isize) {
        OVERLAY_HWND.store(raw as u64, Ordering::Relaxed);
        // Remove WS_EX_APPWINDOW & apply WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE so Windows 11
        // never treats the overlay as a taskbar-blocking app window!
        unsafe {
            let h = raw as *mut c_void;
            if !h.is_null() {
                let ex = GetWindowLongW(h, GWL_EXSTYLE);
                let clean = (ex & !WS_EX_APPWINDOW) | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
                SetWindowLongW(h, GWL_EXSTYLE, clean);
            }
        }
    }

    /// Cover the full virtual screen with zero taskbar strip gap so the pet follows
    /// the mouse unrestricted across every edge, corner, and above the taskbar.
    pub fn overlay_bounds() -> VirtualBounds {
        virtual_bounds()
    }

    pub fn set_compact_overlay(enabled: bool) {
        COMPACT_OVERLAY_ON.store(enabled, Ordering::Relaxed);
    }

    pub fn set_bowl_placing(active: bool) {
        BOWL_PLACING.store(active, Ordering::Relaxed);
    }

    pub fn apply_overlay_rect(x_logical: f64, y_logical: f64, w_logical: f64, h_logical: f64, sf: f64) {
        let h = OVERLAY_HWND.load(Ordering::Relaxed);
        if h == 0 || !x_logical.is_finite() || !y_logical.is_finite() || !w_logical.is_finite() || !h_logical.is_finite() {
            return;
        }
        let scale = if sf.is_finite() && sf > 0.1 { sf } else { 1.0 };
        let b = overlay_bounds();
        let ox = ORIGIN_X.load(Ordering::Relaxed);
        let oy = ORIGIN_Y.load(Ordering::Relaxed);
        let px = ox + (x_logical * scale).round() as i32;
        let py = oy + (y_logical * scale).round() as i32;
        let pw = (w_logical * scale).round().clamp(120.0, b.width as f64) as i32;
        let ph = (h_logical * scale).round().clamp(120.0, b.height as f64) as i32;
        let cx = px.clamp(b.x, (b.x + b.width - pw).max(b.x));
        let cy = py.clamp(b.y, (b.y + b.height - ph).max(b.y));
        unsafe {
            SetWindowPos(
                h as *mut c_void,
                0,
                cx,
                cy,
                pw,
                ph,
                SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
            );
        }
    }

    pub fn raise_overlay_topmost() {
        let h = OVERLAY_HWND.load(Ordering::Relaxed);
        if h != 0 {
            unsafe {
                SetWindowPos(
                    h as *mut c_void,
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
                );
            }
        }
    }

    fn foreground_class() -> (Option<*mut c_void>, String) {
        unsafe {
            let fg = GetForegroundWindow();
            if fg.is_null() {
                return (None, String::new());
            }
            let mut buf = [0u16; 96];
            let len = GetClassNameW(fg, buf.as_mut_ptr(), buf.len() as i32);
            if len <= 0 {
                return (Some(fg), String::new());
            }
            (Some(fg), String::from_utf16_lossy(&buf[..len as usize]))
        }
    }

    fn is_shell_class(cls: &str) -> bool {
        // Alt+Tab, Win+V Clipboard History, Emoji picker, Start Menu, Search, Taskbar,
        // Tray Overflow, Quick Settings, and Task Manager (elevated UIPI surface!)
        matches!(
            cls,
            "MultitaskingViewFrame"
                | "XamlExplorerHostIslandWindow"
                | "Windows.UI.Core.CoreWindow"
                | "Shell_TrayWnd"
                | "TopLevelWindowForOverflowXamlIsland"
                | "NotifyIconOverflowWindow"
                | "ControlCenterWindow"
                | "TaskListThumbnailWnd"
                | "ForegroundStaging"
                | "TaskManagerWindow"
        )
    }

    pub fn force_emit_cursor() {
        FORCE_EMIT.store(true, Ordering::SeqCst);
        raise_overlay_topmost();
    }

    fn is_fullscreen_foreground(fg_opt: Option<*mut c_void>, cls: &str) -> bool {
        unsafe {
            let mut quns: i32 = 0;
            if SHQueryUserNotificationState(&mut quns) == 0
                && matches!(quns, QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_PRESENTATION_MODE)
            {
                return true;
            }
            let Some(fg) = fg_opt else {
                return false;
            };
            let ov = OVERLAY_HWND.load(Ordering::Relaxed);
            if ov != 0 && (fg as u64) == ov {
                return false;
            }
            // Never treat our own Settings/Overlay windows as fullscreen apps
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(fg, &mut pid);
            if pid == GetCurrentProcessId() {
                return false;
            }
            // Ignore desktop wallpaper & shell surfaces
            if matches!(cls, "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd")
                || is_shell_class(cls)
            {
                return false;
            }
            // Only real captionless/borderless windows (exclusive games, F11/YouTube fullscreen)
            let style = GetWindowLongW(fg, GWL_STYLE);
            if (style & WS_CAPTION) != 0 {
                return false;
            }
            let mut r = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            if GetWindowRect(fg, &mut r) == 0 {
                return false;
            }
            let hmon = MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST);
            if hmon.is_null() {
                return false;
            }
            let mut mi = MonitorInfo {
                cb_size: std::mem::size_of::<MonitorInfo>() as u32,
                rc_monitor: Rect { left: 0, top: 0, right: 0, bottom: 0 },
                rc_work: Rect { left: 0, top: 0, right: 0, bottom: 0 },
                dw_flags: 0,
            };
            if GetMonitorInfoW(hmon, &mut mi) == 0 {
                return false;
            }
            let m = mi.rc_monitor;
            r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom
        }
    }

    /// Safely replaces Windows system cursors with blank 32x32 cursors while active.
    /// Switches to real hardware .ani cat cursors on Alt+Tab / Win+V / Start Menu / Task Manager!
    /// Always restored instantaneously via SPI_SETCURSORS (zero permanent registry modifications!).
    pub fn set_os_cursor_policy(
        hidden: bool,
        keep_ibeam: bool,
        shell_cursor_mode: &str,
        fur_theme: &str,
        auto_hide_fullscreen: bool,
    ) {
        let mode_code = match shell_cursor_mode {
            "off" => 0,
            "os" => 1,
            _ => 2,
        };
        WANT_HIDE_OS.store(hidden, Ordering::SeqCst);
        KEEP_IBEAM.store(keep_ibeam, Ordering::SeqCst);
        SHELL_CURSOR_MODE.store(mode_code, Ordering::SeqCst);
        SHELL_THEME_IDX.store(theme_to_idx(fur_theme), Ordering::SeqCst);
        AUTO_HIDE_FULLSCREEN.store(auto_hide_fullscreen, Ordering::SeqCst);
        ACTIVE_SWAP_STATE.store(0, Ordering::SeqCst);
        if !auto_hide_fullscreen {
            FULLSCREEN_ACTIVE.store(false, Ordering::SeqCst);
            FORCE_EMIT.store(true, Ordering::SeqCst);
        }
        apply_os_cursor_blank(hidden, keep_ibeam);
    }

    fn apply_shell_cat_cursor(keep_ibeam: bool) {
        let idx = SHELL_THEME_IDX.load(Ordering::Relaxed);
        let Some(path) = ensure_shell_ani_path(idx) else {
            restore_os_cursor();
            return;
        };
        let mut wide: Vec<u16> = path.to_string_lossy().encode_utf16().collect();
        wide.push(0);

        unsafe {
            SystemParametersInfoW(SPI_SETCURSORS, 0, std::ptr::null_mut(), 0);
            let mut ids = vec![OCR_NORMAL, OCR_HAND, OCR_UP, OCR_CROSS, OCR_SIZEALL, OCR_NO, OCR_WAIT, OCR_APPSTARTING];
            if !keep_ibeam {
                ids.push(OCR_IBEAM);
            }
            let mut applied = false;
            for id in ids {
                let hcur = LoadCursorFromFileW(wide.as_ptr());
                if !hcur.is_null() {
                    SetSystemCursor(hcur, id);
                    applied = true;
                }
            }
            OS_CURSOR_HIDDEN.store(applied, Ordering::SeqCst);
        }
    }

    fn apply_os_cursor_blank(hidden: bool, keep_ibeam: bool) {
        unsafe {
            if !hidden {
                restore_os_cursor();
                return;
            }
            SystemParametersInfoW(SPI_SETCURSORS, 0, std::ptr::null_mut(), 0);

            let and_plane = [0xFFu8; 128];
            let xor_plane = [0x00u8; 128];
            let mut ids = vec![OCR_NORMAL, OCR_HAND, OCR_UP, OCR_CROSS, OCR_SIZEALL, OCR_NO, OCR_WAIT, OCR_APPSTARTING];
            if !keep_ibeam {
                ids.push(OCR_IBEAM);
            }
            for id in ids {
                let hcur = CreateCursor(
                    std::ptr::null_mut(),
                    0,
                    0,
                    32,
                    32,
                    and_plane.as_ptr(),
                    xor_plane.as_ptr(),
                );
                if !hcur.is_null() {
                    SetSystemCursor(hcur, id);
                }
            }
            OS_CURSOR_HIDDEN.store(true, Ordering::SeqCst);
        }
    }

    pub fn restore_os_cursor() {
        if OS_CURSOR_HIDDEN.swap(false, Ordering::SeqCst) {
            unsafe {
                SystemParametersInfoW(SPI_SETCURSORS, 0, std::ptr::null_mut(), 0);
            }
        }
    }

    pub fn virtual_bounds() -> VirtualBounds {
        unsafe {
            let x = GetSystemMetrics(SM_XVIRTUALSCREEN);
            let y = GetSystemMetrics(SM_YVIRTUALSCREEN);
            let w = GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1);
            let h = GetSystemMetrics(SM_CYVIRTUALSCREEN).max(1);
            VirtualBounds {
                x,
                y,
                width: w,
                height: h,
            }
        }
    }

    pub fn set_overlay_origin(x: i32, y: i32) {
        ORIGIN_X.store(x, Ordering::Relaxed);
        ORIGIN_Y.store(y, Ordering::Relaxed);
    }

    fn now_ms() -> u64 {
        let start = START_INSTANT.get_or_init(Instant::now);
        start.elapsed().as_millis() as u64
    }

    // Lock-free, zero-allocation WH_MOUSE_LL callback (NEVER stalls Windows cursor!)
    unsafe extern "system" fn mouse_proc(code: i32, w_param: usize, l_param: isize) -> isize {
        if code >= 0 && l_param != 0 {
            let info = &*(l_param as *const MsllHookStruct);
            CURSOR_X.store(info.pt.x, Ordering::Relaxed);
            CURSOR_Y.store(info.pt.y, Ordering::Relaxed);

            match w_param {
                WM_MOUSEMOVE => {}
                WM_LBUTTONDOWN => {
                    let t = now_ms();
                    let prev = LAST_LDOWN_MS.swap(t, Ordering::Relaxed);
                    let flag = if prev > 0 && t.saturating_sub(prev) < 340 {
                        LAST_LDOWN_MS.store(0, Ordering::Relaxed);
                        EVT_DBLCLICK
                    } else {
                        EVT_LEFT_DOWN
                    };
                    EVENT_FLAGS.fetch_or(flag, Ordering::Relaxed);
                }
                WM_LBUTTONUP => {
                    EVENT_FLAGS.fetch_or(EVT_LEFT_UP, Ordering::Relaxed);
                }
                WM_RBUTTONDOWN => {
                    // 60ms right-click debounce (enorsona/cat-cursor MIT pattern)
                    let t = now_ms();
                    let prev = LAST_RDOWN_MS.load(Ordering::Relaxed);
                    if prev == 0 || t.saturating_sub(prev) >= 60 {
                        LAST_RDOWN_MS.store(t, Ordering::Relaxed);
                        EVENT_FLAGS.fetch_or(EVT_RIGHT_DOWN, Ordering::Relaxed);
                    }
                }
                WM_MBUTTONDOWN => {
                    EVENT_FLAGS.fetch_or(EVT_MIDDLE_DOWN, Ordering::Relaxed);
                }
                WM_MOUSEWHEEL => {
                    // Ctrl+Scroll zoom guard: never trigger tail-whip/scratch while zooming browser/IDE!
                    let ctrl_down = GetAsyncKeyState(VK_CONTROL) < 0;
                    if !ctrl_down {
                        let delta = (info.mouse_data >> 16) as i16;
                        if delta > 0 {
                            EVENT_FLAGS.fetch_or(EVT_WHEEL_UP, Ordering::Relaxed);
                        } else if delta < 0 {
                            EVENT_FLAGS.fetch_or(EVT_WHEEL_DOWN, Ordering::Relaxed);
                        }
                    }
                }
                // Explicitly ignore side mouse buttons (WM_XBUTTONDOWN 0x020B / WM_XBUTTONUP 0x020C)
                _ => {}
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param)
    }

    pub fn set_companion_flags(typing_rhythm: bool, typing_mode: &str, window_perch: bool, music_bounce: bool) {
        TYPING_RHYTHM_ON.store(typing_rhythm, Ordering::Relaxed);
        let tm = if typing_mode == "text_input" { 1 } else { 0 };
        TYPING_MODE.store(tm, Ordering::Relaxed);
        WINDOW_PERCH_ON.store(window_perch, Ordering::Relaxed);
        MUSIC_BOUNCE_ON.store(music_bounce, Ordering::Relaxed);
    }

    fn is_typing_vk(vk: u32) -> bool {
        // Privacy-safe category check only: accepts printable & editing keys, ignores modifiers/F-keys/nav.
        matches!(
            vk,
            0x08        // Backspace
            | 0x0D      // Enter
            | 0x20      // Space
            | 0x2E      // Delete
            | 0x30..=0x39 // 0..9
            | 0x41..=0x5A // A..Z
            | 0x60..=0x6F // Numpad digits & math operators
            | 0xBA..=0xC0 // OEM punctuation
            | 0xDB..=0xDF // OEM brackets/quotes
            | 0xE2        // OEM backslash
        )
    }

    struct UiaProbe {
        ptr: *mut c_void,
        com_inited: bool,
    }

    impl UiaProbe {
        fn new() -> Self {
            unsafe {
                let hr_init = CoInitializeEx(std::ptr::null_mut(), COINIT_MULTITHREADED);
                let com_inited = hr_init == 0 || hr_init == 1;
                let mut ptr: *mut c_void = std::ptr::null_mut();
                let hr = CoCreateInstance(
                    &CLSID_CUI_AUTOMATION,
                    std::ptr::null_mut(),
                    CLSCTX_INPROC_SERVER,
                    &IID_IUI_AUTOMATION,
                    &mut ptr,
                );
                if hr < 0 {
                    ptr = std::ptr::null_mut();
                } else if !ptr.is_null() {
                    // Enforce strict 200ms connection/transaction timeouts via IUIAutomation2
                    // so a busy Explorer/app UI thread never stalls UIA probes.
                    let vtbl = *(ptr as *const *const *const c_void);
                    let qi: extern "system" fn(*mut c_void, *const Guid, *mut *mut c_void) -> i32 =
                        std::mem::transmute(*vtbl.add(0));
                    let mut uia2: *mut c_void = std::ptr::null_mut();
                    if qi(ptr, &IID_IUI_AUTOMATION2, &mut uia2) >= 0 && !uia2.is_null() {
                        let vtbl2 = *(uia2 as *const *const *const c_void);
                        let put_conn: extern "system" fn(*mut c_void, u32) -> i32 =
                            std::mem::transmute(*vtbl2.add(61));
                        let put_tx: extern "system" fn(*mut c_void, u32) -> i32 =
                            std::mem::transmute(*vtbl2.add(63));
                        let _ = put_conn(uia2, 200);
                        let _ = put_tx(uia2, 200);
                        Self::com_release(uia2);
                    }
                }
                Self { ptr, com_inited }
            }
        }

        unsafe fn com_release(obj: *mut c_void) {
            if obj.is_null() {
                return;
            }
            let vtbl = *(obj as *const *const *const c_void);
            let release: extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(*vtbl.add(2));
            release(obj);
        }

        fn is_focused_text_input(&self) -> bool {
            unsafe {
                // 1) Fast Win32 caret & classic edit class check (Notepad, Explorer rename, RichEdit, Scintilla)
                let fg = GetForegroundWindow();
                if !fg.is_null() {
                    let mut pid: u32 = 0;
                    let tid = GetWindowThreadProcessId(fg, &mut pid);
                    if tid != 0 {
                        let mut gui = GuiThreadInfo {
                            cb_size: std::mem::size_of::<GuiThreadInfo>() as u32,
                            flags: 0,
                            hwnd_active: std::ptr::null_mut(),
                            hwnd_focus: std::ptr::null_mut(),
                            hwnd_capture: std::ptr::null_mut(),
                            hwnd_menu_owner: std::ptr::null_mut(),
                            hwnd_move_size: std::ptr::null_mut(),
                            hwnd_caret: std::ptr::null_mut(),
                            rc_caret: Rect { left: 0, top: 0, right: 0, bottom: 0 },
                        };
                        if GetGUIThreadInfo(tid, &mut gui) != 0 {
                            if !gui.hwnd_caret.is_null() || (gui.flags & GUI_CARETBLINKING) != 0 {
                                return true;
                            }
                            if !gui.hwnd_focus.is_null() {
                                let mut buf = [0u16; 64];
                                let n = GetClassNameW(gui.hwnd_focus, buf.as_mut_ptr(), buf.len() as i32);
                                if n > 0 {
                                    let cls = String::from_utf16_lossy(&buf[..n as usize]);
                                    if matches!(
                                        cls.as_str(),
                                        "Edit" | "RichEdit" | "RICHEDIT50W" | "RichEdit20W" | "RichEditD2DPT" | "Scintilla" | "TextBox"
                                    ) {
                                        return true;
                                    }
                                }
                            }
                        }
                    }
                }

                // 2) UI Automation check (Chrome, Edge, Electron, VS Code, Discord, WhatsApp Web, Win11 Search)
                if self.ptr.is_null() {
                    return false;
                }
                let uia_vtbl = *(self.ptr as *const *const *const c_void);
                let get_focused: extern "system" fn(*mut c_void, *mut *mut c_void) -> i32 =
                    std::mem::transmute(*uia_vtbl.add(8));
                let mut elem: *mut c_void = std::ptr::null_mut();
                if get_focused(self.ptr, &mut elem) < 0 || elem.is_null() {
                    return false;
                }

                let elem_vtbl = *(elem as *const *const *const c_void);
                let get_ctrl_type: extern "system" fn(*mut c_void, *mut i32) -> i32 =
                    std::mem::transmute(*elem_vtbl.add(21));
                let get_is_enabled: extern "system" fn(*mut c_void, *mut i32) -> i32 =
                    std::mem::transmute(*elem_vtbl.add(28));
                let get_pattern: extern "system" fn(*mut c_void, i32, *mut *mut c_void) -> i32 =
                    std::mem::transmute(*elem_vtbl.add(16));

                let mut enabled: i32 = 1;
                let _ = get_is_enabled(elem, &mut enabled);
                if enabled == 0 {
                    Self::com_release(elem);
                    return false;
                }

                let mut ctrl_type: i32 = 0;
                let hr_ct = get_ctrl_type(elem, &mut ctrl_type);
                if hr_ct < 0 {
                    Self::com_release(elem);
                    return false;
                }

                let check_value_writable = |el: *mut c_void| -> Option<bool> {
                    let mut unk: *mut c_void = std::ptr::null_mut();
                    if get_pattern(el, UIA_VALUE_PATTERN_ID, &mut unk) < 0 || unk.is_null() {
                        return None;
                    }
                    let u_vtbl = *(unk as *const *const *const c_void);
                    let qi: extern "system" fn(*mut c_void, *const Guid, *mut *mut c_void) -> i32 =
                        std::mem::transmute(*u_vtbl.add(0));
                    let mut vp: *mut c_void = std::ptr::null_mut();
                    let ok = qi(unk, &IID_IUI_AUTOMATION_VALUE_PATTERN, &mut vp) >= 0 && !vp.is_null();
                    Self::com_release(unk);
                    if !ok {
                        return None;
                    }
                    let vp_vtbl = *(vp as *const *const *const c_void);
                    let get_ro: extern "system" fn(*mut c_void, *mut i32) -> i32 =
                        std::mem::transmute(*vp_vtbl.add(5));
                    let mut ro: i32 = 0;
                    let hr = get_ro(vp, &mut ro);
                    Self::com_release(vp);
                    if hr >= 0 { Some(ro == 0) } else { None }
                };

                let is_text = match ctrl_type {
                    UIA_EDIT_CONTROL_TYPE_ID => check_value_writable(elem).unwrap_or(true),
                    UIA_COMBOBOX_CONTROL_TYPE_ID => check_value_writable(elem).unwrap_or(false),
                    UIA_DOCUMENT_CONTROL_TYPE_ID => {
                        let mut te_unk: *mut c_void = std::ptr::null_mut();
                        let has_te = get_pattern(elem, UIA_TEXT_EDIT_PATTERN_ID, &mut te_unk) >= 0 && !te_unk.is_null();
                        if !te_unk.is_null() {
                            Self::com_release(te_unk);
                        }
                        if has_te {
                            true
                        } else {
                            check_value_writable(elem).unwrap_or(false)
                        }
                    }
                    _ => false,
                };

                Self::com_release(elem);
                is_text
            }
        }
    }

    impl Drop for UiaProbe {
        fn drop(&mut self) {
            unsafe {
                if !self.ptr.is_null() {
                    Self::com_release(self.ptr);
                    self.ptr = std::ptr::null_mut();
                }
                if self.com_inited {
                    CoUninitialize();
                }
            }
        }
    }

    fn compute_foreground_perch(fg_opt: Option<*mut c_void>, cls: &str, ox: i32, oy: i32, sf: f64) -> Option<PerchTarget> {
        let fg = fg_opt?;
        if matches!(cls, "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") || is_shell_class(cls) {
            return None;
        }
        unsafe {
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(fg, &mut pid);
            if pid == GetCurrentProcessId() {
                return None;
            }
            let style = GetWindowLongW(fg, GWL_STYLE);
            if (style & WS_CAPTION) == 0 {
                return None;
            }
            let mut r = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            if GetWindowRect(fg, &mut r) == 0 {
                return None;
            }
            let w = r.right - r.left;
            let h = r.bottom - r.top;
            if w < 260 || h < 160 || r.top < oy + 6 {
                return None;
            }
            let px = (r.right - 140).max(r.left + 80).min(r.right - 60);
            Some(PerchTarget {
                x: (px - ox) as f64 / sf,
                y: (r.top - oy) as f64 / sf,
            })
        }
    }

    unsafe extern "system" fn kbd_proc(code: i32, w_param: usize, l_param: isize) -> isize {
        if code >= 0 && l_param != 0 && (w_param == WM_KEYDOWN || w_param == WM_SYSKEYDOWN) {
            let info = &*(l_param as *const KbdllHookStruct);
            if matches!(info.vk_code, VK_VOLUME_MUTE | VK_VOLUME_DOWN | VK_VOLUME_UP) {
                EVENT_FLAGS.fetch_or(EVT_VOLUME, Ordering::Relaxed);
            } else if info.vk_code == VK_ESCAPE && BOWL_PLACING.load(Ordering::Relaxed) {
                EVENT_FLAGS.fetch_or(EVT_CANCEL, Ordering::Relaxed);
            } else if TYPING_RHYTHM_ON.load(Ordering::Relaxed) {
                let text_only = TYPING_MODE.load(Ordering::Relaxed) == 1;
                let allow = if text_only {
                    let shortcut_held = (GetAsyncKeyState(VK_CONTROL) as u16 & 0x8000) != 0
                        || (GetAsyncKeyState(VK_MENU) as u16 & 0x8000) != 0
                        || (GetAsyncKeyState(VK_LWIN) as u16 & 0x8000) != 0
                        || (GetAsyncKeyState(VK_RWIN) as u16 & 0x8000) != 0;
                    !shortcut_held && is_typing_vk(info.vk_code) && FOCUSED_IS_TEXT_INPUT.load(Ordering::Relaxed)
                } else {
                    true
                };
                if allow {
                    // Privacy-safe rhythm pulse ONLY — vk_code is NOT inspected beyond printable category, logged, or stored!
                    let t = now_ms();
                    let prev = LAST_TYPE_MS.load(Ordering::Relaxed);
                    if t.saturating_sub(prev) >= 60 {
                        LAST_TYPE_MS.store(t, Ordering::Relaxed);
                        EVENT_FLAGS.fetch_or(EVT_TYPE_TAP, Ordering::Relaxed);
                    }
                }
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, w_param, l_param)
    }

    pub fn start(
        app: AppHandle,
        scale_factor: f64,
        on_hotkey: impl Fn(isize) + Send + Sync + 'static,
    ) {
        if RUNNING.swap(true, Ordering::SeqCst) {
            return;
        }
        let _ = START_INSTANT.get_or_init(Instant::now);

        unsafe {
            let _ = SetConsoleCtrlHandler(Some(console_ctrl_handler), 1);
            let mut pt = Point { x: 0, y: 0 };
            if GetCursorPos(&mut pt) != 0 {
                CURSOR_X.store(pt.x, Ordering::Relaxed);
                CURSOR_Y.store(pt.y, Ordering::Relaxed);
            }
        }

        // Thread 1: Win32 WH_MOUSE_LL + WH_KEYBOARD_LL (Volume keys -> Meow!) + RegisterHotKey
        thread::Builder::new()
            .name("cat-win32-hook".into())
            .spawn(move || unsafe {
                let tid = GetCurrentThreadId();
                HOOK_THREAD_ID.store(tid, Ordering::SeqCst);

                let _ = RegisterHotKey(std::ptr::null_mut(), HOTKEY_SETTINGS as i32, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_K);
                let _ = RegisterHotKey(std::ptr::null_mut(), HOTKEY_BONES as i32, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_B);
                let _ = RegisterHotKey(std::ptr::null_mut(), HOTKEY_TOGGLE as i32, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_C);
                let _ = RegisterHotKey(std::ptr::null_mut(), HOTKEY_SIZE as i32, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, VK_S);

                let mouse_hook = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse_proc), std::ptr::null_mut(), 0);
                let kbd_hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(kbd_proc), std::ptr::null_mut(), 0);
                if mouse_hook.is_null() {
                    eprintln!("[cat-win32] Failed to install WH_MOUSE_LL hook");
                }

                let mut msg = Msg {
                    hwnd: std::ptr::null_mut(),
                    message: 0,
                    w_param: 0,
                    l_param: 0,
                    time: 0,
                    pt: Point { x: 0, y: 0 },
                };
                while RUNNING.load(Ordering::Relaxed) {
                    let ret = GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0);
                    if ret <= 0 {
                        break;
                    }
                    if msg.message == WM_HOTKEY {
                        on_hotkey(msg.w_param as isize);
                    }
                    TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }

                if !mouse_hook.is_null() {
                    UnhookWindowsHookEx(mouse_hook);
                }
                if !kbd_hook.is_null() {
                    UnhookWindowsHookEx(kbd_hook);
                }
                UnregisterHotKey(std::ptr::null_mut(), HOTKEY_SETTINGS as i32);
                UnregisterHotKey(std::ptr::null_mut(), HOTKEY_BONES as i32);
                UnregisterHotKey(std::ptr::null_mut(), HOTKEY_TOGGLE as i32);
                UnregisterHotKey(std::ptr::null_mut(), HOTKEY_SIZE as i32);
                restore_os_cursor();
                HOOK_THREAD_ID.store(0, Ordering::SeqCst);
            })
            .ok();

        // Thread 2a: Isolated UIA text-input probe (NEVER blocks cat-cursor-emitter when Explorer loads!)
        let uia_thread: Option<thread::Thread> = thread::Builder::new()
            .name("cat-uia-probe".into())
            .spawn(move || {
                let mut uia_probe: Option<UiaProbe> = None;
                while RUNNING.load(Ordering::Relaxed) {
                    let active = TYPING_RHYTHM_ON.load(Ordering::Relaxed)
                        && TYPING_MODE.load(Ordering::Relaxed) == 1
                        && !FULLSCREEN_ACTIVE.load(Ordering::Relaxed);
                    if active {
                        if uia_probe.is_none() {
                            uia_probe = Some(UiaProbe::new());
                        }
                        if let Some(p) = uia_probe.as_ref() {
                            FOCUSED_IS_TEXT_INPUT.store(p.is_focused_text_input(), Ordering::Relaxed);
                        }
                        thread::park_timeout(Duration::from_millis(120));
                    } else {
                        if uia_probe.is_some() {
                            uia_probe = None;
                            FOCUSED_IS_TEXT_INPUT.store(false, Ordering::Relaxed);
                        }
                        thread::park_timeout(Duration::from_millis(250));
                    }
                }
            })
            .ok()
            .map(|jh| {
                let t = jh.thread().clone();
                register_worker_thread(t.clone());
                t
            });

        // Thread 2b: Isolated Core Audio peak meter (NEVER blocks cat-cursor-emitter on audio hot-swap!)
        let audio_app = app.clone();
        if let Ok(jh) = thread::Builder::new()
            .name("cat-audio-meter".into())
            .spawn(move || {
                let mut peak_meter: Option<crate::audio_meter::PeakMeter> = None;
                let mut last_peak: f32 = 0.0;
                let mut audio_ticks: u32 = 0;
                while RUNNING.load(Ordering::Relaxed) {
                    let active = !FULLSCREEN_ACTIVE.load(Ordering::Relaxed)
                        && MUSIC_BOUNCE_ON.load(Ordering::Relaxed);
                    if active {
                        // Refresh device list periodically (~5s) to catch Voicemeeter / headset hot-swaps
                        if peak_meter.is_none() || audio_ticks % 80 == 0 {
                            peak_meter = crate::audio_meter::PeakMeter::open().ok();
                        }
                        if let Some(m) = peak_meter.as_ref() {
                            match m.peak() {
                                Ok(p) => {
                                    if (p - last_peak).abs() > 0.02
                                        || (p < 0.01 && last_peak >= 0.01)
                                        || (p > 0.01 && audio_ticks % 4 == 0)
                                    {
                                        last_peak = p;
                                        let _ = audio_app.emit_to("overlay", "audio-peak", p);
                                    }
                                }
                                Err(_) => {
                                    peak_meter = None;
                                }
                            }
                        }
                        audio_ticks = audio_ticks.wrapping_add(1);
                        thread::park_timeout(Duration::from_millis(64));
                    } else {
                        if peak_meter.is_some() {
                            peak_meter = None;
                        }
                        if last_peak > 0.0 {
                            last_peak = 0.0;
                            let _ = audio_app.emit_to("overlay", "audio-peak", 0.0_f32);
                        }
                        audio_ticks = 0;
                        thread::park_timeout(Duration::from_millis(250));
                    }
                }
            })
        {
            register_worker_thread(jh.thread().clone());
        }

        // Thread 3: Pure non-blocking 60Hz cursor emitter + async topmost guard + shell/fullscreen safety
        let mut cur_sf = if scale_factor > 0.1 { scale_factor } else { 1.0 };
        thread::Builder::new()
            .name("cat-cursor-emitter".into())
            .spawn(move || {
                let mut last_x = i32::MIN;
                let mut last_y = i32::MIN;
                let mut last_bounds = overlay_bounds();
                let mut ticks: u32 = 0;

                while RUNNING.load(Ordering::Relaxed) {
                    let x = CURSOR_X.load(Ordering::Relaxed);
                    let y = CURSOR_Y.load(Ordering::Relaxed);
                    let events = EVENT_FLAGS.swap(0, Ordering::Relaxed);

                    // Always re-assert HWND_TOPMOST asynchronously on clicks & calmly every ~200ms
                    let fs_hidden = FULLSCREEN_ACTIVE.load(Ordering::Relaxed);
                    let cur_swap = ACTIVE_SWAP_STATE.load(Ordering::Relaxed);
                    if !fs_hidden && cur_swap == 0 {
                        if (events & (EVT_RIGHT_DOWN | EVT_LEFT_DOWN)) != 0 || ticks % 12 == 0 {
                            raise_overlay_topmost();
                        }
                    }

                    // Wake isolated UIA worker immediately on click (zero blocking on this thread!)
                    if (events & EVT_LEFT_DOWN) != 0
                        && TYPING_RHYTHM_ON.load(Ordering::Relaxed)
                        && TYPING_MODE.load(Ordering::Relaxed) == 1
                    {
                        if let Some(t) = uia_thread.as_ref() {
                            t.unpark();
                        }
                    }

                    // Poll Windows shell overlays (~64ms) & fullscreen game/video (~256ms)
                    if ticks % 4 == 0 {
                        let (fg, cls) = foreground_class();
                        let shell_mode = SHELL_CURSOR_MODE.load(Ordering::Relaxed);
                        let on_shell = shell_mode != 0 && is_shell_class(&cls);
                        let mut is_fs = FULLSCREEN_ACTIVE.load(Ordering::Relaxed);

                        if ticks % 16 == 0 {
                            let next_fs = AUTO_HIDE_FULLSCREEN.load(Ordering::Relaxed)
                                && is_fullscreen_foreground(fg, &cls);
                            if next_fs != is_fs {
                                is_fs = next_fs;
                                FULLSCREEN_ACTIVE.store(is_fs, Ordering::SeqCst);
                                let _ = app.emit_to("overlay", "fullscreen-changed", is_fs);
                            }
                            if !is_fs && ticks % 32 == 0 {
                                let target = if WINDOW_PERCH_ON.load(Ordering::Relaxed) {
                                    let ox = ORIGIN_X.load(Ordering::Relaxed);
                                    let oy = ORIGIN_Y.load(Ordering::Relaxed);
                                    compute_foreground_perch(fg, &cls, ox, oy, cur_sf)
                                } else {
                                    None
                                };
                                let _ = app.emit_to("overlay", "perch-target", target);
                            }
                        }

                        if WANT_HIDE_OS.load(Ordering::Relaxed) {
                            // Desired hardware cursor state: 0=blank(WebGL cat), 1=native OS arrow, 2=animated cat .ani
                            let desired: u32 = if is_fs {
                                1
                            } else if on_shell {
                                shell_mode
                            } else {
                                0
                            };
                            let cur = ACTIVE_SWAP_STATE.load(Ordering::Relaxed);
                            if desired != cur {
                                ACTIVE_SWAP_STATE.store(desired, Ordering::SeqCst);
                                let keep_i = KEEP_IBEAM.load(Ordering::Relaxed);
                                match desired {
                                    1 => restore_os_cursor(),
                                    2 => apply_shell_cat_cursor(keep_i),
                                    _ => apply_os_cursor_blank(true, keep_i),
                                }
                            }
                        }
                    }

                    // Dynamic multi-monitor & taskbar edge hot-plug check (~1s) + keep-awake timer tick
                    if ticks % 64 == 0 {
                        if let Some(expired) = crate::keep_awake::tick_and_check_expired() {
                            let _ = app.emit("feed-state", expired);
                        }
                        let b = overlay_bounds();
                        if b != last_bounds {
                            last_bounds = b;
                            set_overlay_origin(b.x, b.y);
                            if !COMPACT_OVERLAY_ON.load(Ordering::Relaxed) {
                                if let Some(overlay) = app.get_webview_window("overlay") {
                                    let _ = overlay.set_position(PhysicalPosition::new(b.x, b.y));
                                    let _ = overlay.set_size(PhysicalSize::new(b.width as u32, b.height as u32));
                                    if let Ok(sf) = overlay.scale_factor() {
                                        if sf > 0.1 {
                                            cur_sf = sf;
                                        }
                                    }
                                }
                            }
                            let _ = app.emit_to("overlay", "display-bounds-changed", b);
                        }
                    }

                    let forced = FORCE_EMIT.swap(false, Ordering::SeqCst);
                    if forced {
                        let fs_now = FULLSCREEN_ACTIVE.load(Ordering::Relaxed);
                        let _ = app.emit_to("overlay", "fullscreen-changed", fs_now);
                    }
                    if !fs_hidden && (forced || x != last_x || y != last_y || events != 0) {
                        last_x = x;
                        last_y = y;
                        let ox = ORIGIN_X.load(Ordering::Relaxed);
                        let oy = ORIGIN_Y.load(Ordering::Relaxed);
                        let payload = WinCursorSnapshot {
                            x: (x - ox) as f64 / cur_sf,
                            y: (y - oy) as f64 / cur_sf,
                            events,
                        };
                        let _ = app.emit_to("overlay", "win-cursor", payload);
                    }
                    ticks = ticks.wrapping_add(1);
                    thread::sleep(Duration::from_millis(16));
                }
            })
            .ok();
    }

    pub fn stop() {
        RUNNING.store(false, Ordering::SeqCst);
        wake_and_clear_workers();
        restore_os_cursor();
        let tid = HOOK_THREAD_ID.load(Ordering::SeqCst);
        if tid != 0 {
            unsafe {
                PostThreadMessageW(tid, WM_QUIT, 0, 0);
            }
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    use tauri::AppHandle;
    pub fn virtual_bounds() -> VirtualBounds {
        VirtualBounds { x: 0, y: 0, width: 1920, height: 1080 }
    }
    pub fn overlay_bounds() -> VirtualBounds {
        virtual_bounds()
    }
    pub fn set_overlay_origin(_x: i32, _y: i32) {}
    pub fn set_overlay_hwnd(_raw: isize) {}
    pub fn set_compact_overlay(_enabled: bool) {}
    pub fn set_bowl_placing(_active: bool) {}
    pub fn apply_overlay_rect(_x: f64, _y: f64, _w: f64, _h: f64, _sf: f64) {}

    pub fn raise_overlay_topmost() {}
    pub fn force_emit_cursor() {}
    pub fn set_os_cursor_policy(_hidden: bool, _keep_ibeam: bool, _shell_cursor_mode: &str, _fur_theme: &str, _auto_hide_fullscreen: bool) {}
    pub fn set_companion_flags(_typing_rhythm: bool, _typing_mode: &str, _window_perch: bool, _music_bounce: bool) {}
    pub fn restore_os_cursor() {}
    pub fn start(_app: AppHandle, _sf: f64, _on_hotkey: impl Fn(isize) + Send + Sync + 'static) {}
    pub fn stop() {}
}

pub use imp::{apply_overlay_rect, force_emit_cursor, overlay_bounds, raise_overlay_topmost, restore_os_cursor, set_bowl_placing, set_compact_overlay, set_companion_flags, set_os_cursor_policy, set_overlay_hwnd, set_overlay_origin, start, stop};
