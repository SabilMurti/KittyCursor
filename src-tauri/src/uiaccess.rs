use serde::Serialize;
use std::fs;
use std::path::PathBuf;

const SETUP_PS1: &str = include_str!("../../scripts/setup-uiaccess.ps1");
const UIACCESS_MANIFEST: &str = include_str!("../app-uiaccess.manifest");

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UiAccessStatus {
    pub installed: bool,
    pub running_from_ui_access: bool,
    pub sdk_ready: bool,
}

fn install_dir() -> PathBuf {
    let pf = std::env::var_os("ProgramFiles")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Program Files"));
    pf.join("KittyCursor")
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

#[cfg(windows)]
pub fn has_uiaccess_token() -> bool {
    use std::ffi::c_void;

    type Handle = *mut c_void;
    const TOKEN_QUERY: u32 = 0x0008;
    const TOKEN_UI_ACCESS: i32 = 26; // TOKEN_INFORMATION_CLASS::TokenUIAccess

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> Handle;
        fn CloseHandle(h_object: Handle) -> i32;
    }
    #[link(name = "advapi32")]
    extern "system" {
        fn OpenProcessToken(process_handle: Handle, desired_access: u32, token_handle: *mut Handle) -> i32;
        fn GetTokenInformation(
            token_handle: Handle,
            token_info_class: i32,
            token_info: *mut c_void,
            token_info_length: u32,
            return_length: *mut u32,
        ) -> i32;
    }

    unsafe {
        let mut token: Handle = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 || token.is_null() {
            return false;
        }
        let mut ui_access: u32 = 0;
        let mut ret_len: u32 = 0;
        let ok = GetTokenInformation(
            token,
            TOKEN_UI_ACCESS,
            (&mut ui_access as *mut u32).cast::<c_void>(),
            std::mem::size_of::<u32>() as u32,
            &mut ret_len,
        );
        let _ = CloseHandle(token);
        ok != 0 && ui_access != 0
    }
}

#[cfg(not(windows))]
pub fn has_uiaccess_token() -> bool {
    false
}

pub fn is_running_from_program_files() -> bool {
    let dir = install_dir();
    std::env::current_exe()
        .ok()
        .map(|exe| {
            let e = exe.to_string_lossy().to_lowercase();
            let d = dir.to_string_lossy().to_lowercase();
            e.starts_with(&d)
        })
        .unwrap_or(false)
}

pub fn is_uiaccess_context() -> bool {
    has_uiaccess_token() || is_running_from_program_files()
}

pub fn status() -> UiAccessStatus {
    let dir = install_dir();
    let target = dir.join("kitty-cursor.exe");
    let installed = target.is_file();
    let running_from_ui_access = is_uiaccess_context();

    #[cfg(windows)]
    let sdk_ready = has_sdk_tool("mt.exe") && has_sdk_tool("signtool.exe");
    #[cfg(not(windows))]
    let sdk_ready = false;

    UiAccessStatus {
        installed,
        running_from_ui_access,
        sdk_ready,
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

    if !matches!(action, "install" | "uninstall") {
        return Err("Invalid UIAccess action".to_string());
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
        let exe = std::env::current_exe()
            .map_err(|e| format!("Failed locating current executable: {e}"))?;
        let s_script = script_path.to_string_lossy().replace('"', "");
        let s_exe = exe.to_string_lossy().replace('"', "");
        let s_man = manifest_path.to_string_lossy().replace('"', "");
        format!(
            "-NoProfile -ExecutionPolicy Bypass -File \"{s_script}\" -Install -SourceExe \"{s_exe}\" -Manifest \"{s_man}\" -LaunchAfter"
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
