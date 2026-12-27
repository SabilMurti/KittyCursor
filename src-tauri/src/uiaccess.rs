use serde::Serialize;
use std::fs;
use std::path::PathBuf;

const SETUP_PS1: &str = include_str!("../../scripts/setup-uiaccess.ps1");
const UIACCESS_MANIFEST: &str = include_str!("../app-uiaccess.manifest");
#[cfg(windows)]
const HELPER_EXE_BYTES: &[u8] =
    include_bytes!("../uiaccess-helper/target/release/kitty-overlay-uiaccess.exe");

pub const HELPER_EXE_NAME: &str = "kitty-overlay-uiaccess.exe";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiAccessStatus {
    pub installed: bool,
    pub running_from_ui_access: bool,
    pub helper_running: bool,
    pub sdk_ready: bool,
}

pub fn install_dir() -> PathBuf {
    let pf = std::env::var_os("ProgramFiles")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Program Files"));
    pf.join("KittyCursor")
}

pub fn helper_path() -> PathBuf {
    install_dir().join(HELPER_EXE_NAME)
}

#[cfg(windows)]
fn has_sdk_tool(name: &str) -> bool {
    let pf86 = std::env::var_os("ProgramFiles(x86)")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Program Files (x86)"));
    let bin_root = pf86.join(r"Windows Kits\10\bin");
    let Ok(entries) = fs::read_dir(bin_root) else {
        return false;
    };
    for entry in entries.flatten() {
        let p = entry.path().join("x64").join(name);
        if p.is_file() {
            return true;
        }
    }
    false
}

pub fn status() -> UiAccessStatus {
    let installed = helper_path().is_file();
    let helper_running = crate::uiaccess_bridge::is_helper_alive();

    #[cfg(windows)]
    let sdk_ready = has_sdk_tool("mt.exe") && has_sdk_tool("signtool.exe");
    #[cfg(not(windows))]
    let sdk_ready = false;

    UiAccessStatus {
        installed,
        running_from_ui_access: helper_running,
        helper_running,
        sdk_ready,
    }
}

pub fn try_autostart_helper() -> bool {
    let p = helper_path();
    if !p.is_file() {
        return false;
    }
    match crate::uiaccess_bridge::launch_helper(&p) {
        Ok(()) => true,
        Err(e) => {
            eprintln!("[uiaccess] helper autostart skipped: {e}");
            false
        }
    }
}

#[cfg(windows)]
pub fn run_action(action: &str) -> Result<(), String> {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;

    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut c_void,
            lp_operation: *const u16,
            lp_file: *const u16,
            lp_parameters: *const u16,
            lp_directory: *const u16,
            n_show_cmd: i32,
        ) -> isize;
    }

    if !matches!(action, "install" | "uninstall" | "start") {
        return Err("Invalid UIAccess action".to_string());
    }

    if action == "start" {
        return crate::uiaccess_bridge::launch_helper(&helper_path());
    }

    if action == "uninstall" {
        crate::uiaccess_bridge::shutdown();
    }

    let stage_dir = std::env::temp_dir().join("kittycursor-uiaccess-stage");
    fs::create_dir_all(&stage_dir)
        .map_err(|e| format!("Failed creating staging folder: {e}"))?;

    let script_path = stage_dir.join("setup-uiaccess.ps1");
    let manifest_path = stage_dir.join("app-uiaccess.manifest");
    fs::write(&script_path, SETUP_PS1)
        .map_err(|e| format!("Failed writing setup script: {e}"))?;
    fs::write(&manifest_path, UIACCESS_MANIFEST)
        .map_err(|e| format!("Failed writing UIAccess manifest: {e}"))?;

    let args = if action == "install" {
        if !has_sdk_tool("mt.exe") || !has_sdk_tool("signtool.exe") {
            return Err("Windows SDK tools (mt.exe / signtool.exe) not found.".to_string());
        }
        let staged_helper = stage_dir.join(HELPER_EXE_NAME);
        fs::write(&staged_helper, HELPER_EXE_BYTES)
            .map_err(|e| format!("Failed extracting UIAccess helper: {e}"))?;
        let s_script = script_path.to_string_lossy().replace('"', "");
        let s_exe = staged_helper.to_string_lossy().replace('"', "");
        let s_man = manifest_path.to_string_lossy().replace('"', "");
        format!(
            "-NoProfile -ExecutionPolicy Bypass -File \"{s_script}\" -Install -SourceExe \"{s_exe}\" -Manifest \"{s_man}\""
        )
    } else {
        let s_script = script_path.to_string_lossy().replace('"', "");
        format!("-NoProfile -ExecutionPolicy Bypass -File \"{s_script}\" -Uninstall")
    };

    let to_wide = |s: &str| -> Vec<u16> {
        std::ffi::OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    };

    let verb = to_wide("runas");
    let file = to_wide("powershell.exe");
    let params = to_wide(&args);

    let rc = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            verb.as_ptr(),
            file.as_ptr(),
            params.as_ptr(),
            std::ptr::null(),
            1, // SW_SHOWNORMAL so user sees sign/install progress clearly
        )
    };
    if rc <= 32 {
        return Err("UAC prompt was canceled or blocked.".to_string());
    }
    Ok(())
}

#[cfg(not(windows))]
pub fn run_action(_action: &str) -> Result<(), String> {
    Err("UIAccess setup is only supported on Windows.".to_string())
}
