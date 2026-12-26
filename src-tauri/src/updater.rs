use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::process::Command;

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
const LATEST_API_URL: &str =
    "https://api.github.com/repos/SabilMurti/KittyCursor/releases/latest";
const ALLOWED_URL_PREFIX: &str = "https://github.com/SabilMurti/KittyCursor/releases";
const DOWNLOAD_URL_PREFIX: &str = "https://github.com/SabilMurti/KittyCursor/releases/download/";
const MAX_INSTALLER_BYTES: u64 = 25_000_000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub download_url: Option<String>,
    pub sha256: Option<String>,
    pub notes: String,
}

#[derive(Debug, Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    #[serde(default)]
    digest: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GhRelease {
    tag_name: String,
    html_url: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

fn parse_semver(raw: &str) -> Option<(u32, u32, u32)> {
    let clean = raw.trim().trim_start_matches(['v', 'V']);
    let mut parts = clean.split(['-', '+']).next()?.split('.');
    let maj = parts.next()?.parse::<u32>().ok()?;
    let min = parts.next().unwrap_or("0").parse::<u32>().ok()?;
    let pat = parts.next().unwrap_or("0").parse::<u32>().ok()?;
    Some((maj, min, pat))
}

pub fn is_newer(latest: &str, current: &str) -> bool {
    match (parse_semver(latest), parse_semver(current)) {
        (Some(l), Some(c)) => l > c,
        _ => false,
    }
}

pub fn extract_sha256_hex(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if let Some(rest) = trimmed.strip_prefix("sha256:") {
        let h = rest.trim().to_ascii_lowercase();
        if h.len() == 64 && h.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Some(h);
        }
    }
    for line in trimmed.lines() {
        let lower = line.to_ascii_lowercase();
        if lower.contains("sha-256") || lower.contains("sha256") {
            let candidate: String = line
                .chars()
                .filter(|c| c.is_ascii_hexdigit())
                .collect::<String>()
                .to_ascii_lowercase();
            // Handle lines containing "SHA-256: <64 hex>" cleanly
            if candidate.len() >= 64 {
                let tail = &candidate[candidate.len() - 64..];
                if tail.bytes().all(|b| b.is_ascii_hexdigit()) {
                    return Some(tail.to_string());
                }
            }
        }
    }
    None
}

pub fn is_safe_release_url(url: &str) -> bool {
    !url.is_empty()
        && url.len() <= 512
        && (url.starts_with(ALLOWED_URL_PREFIX)
            || url == "https://github.com/SabilMurti/KittyCursor"
            || url == "https://sabilmurti.github.io/KittyCursor/"
            || url == "https://github.com/SabilMurti")
        && !url.chars().any(|c| c.is_control() || c.is_whitespace() || c == '"' || c == '\'')
}

pub fn is_safe_download_url(url: &str) -> bool {
    is_safe_release_url(url)
        && url.starts_with(DOWNLOAD_URL_PREFIX)
        && url.ends_with("-setup.exe")
}

#[cfg(windows)]
fn sha256_file_hex(path: &std::path::Path) -> Result<String, String> {
    use std::ffi::c_void;
    use std::ptr;

    const BCRYPT_SHA256_ALGORITHM: &[u16] = &[
        b'S' as u16, b'H' as u16, b'A' as u16, b'2' as u16, b'5' as u16, b'6' as u16, 0,
    ];

    #[link(name = "bcrypt")]
    extern "system" {
        fn BCryptOpenAlgorithmProvider(
            ph_algorithm: *mut *mut c_void,
            psz_alg_id: *const u16,
            psz_implementation: *const u16,
            dw_flags: u32,
        ) -> i32;
        fn BCryptCloseAlgorithmProvider(h_algorithm: *mut c_void, dw_flags: u32) -> i32;
        fn BCryptHash(
            h_algorithm: *mut c_void,
            pb_secret: *const u8,
            cb_secret: u32,
            pb_input: *const u8,
            cb_input: u32,
            pb_output: *mut u8,
            cb_output: u32,
        ) -> i32;
    }

    let bytes = fs::read(path).map_err(|e| format!("Failed reading downloaded installer: {e}"))?;
    if bytes.len() as u64 > MAX_INSTALLER_BYTES {
        return Err("Installer exceeds 25 MB safety limit".to_string());
    }

    let mut alg: *mut c_void = ptr::null_mut();
    let mut out = [0u8; 32];
    unsafe {
        let st = BCryptOpenAlgorithmProvider(&mut alg, BCRYPT_SHA256_ALGORITHM.as_ptr(), ptr::null(), 0);
        if st < 0 || alg.is_null() {
            return Err(format!("BCryptOpenAlgorithmProvider failed: 0x{:08x}", st as u32));
        }
        let st_h = BCryptHash(
            alg,
            ptr::null(),
            0,
            bytes.as_ptr(),
            bytes.len() as u32,
            out.as_mut_ptr(),
            out.len() as u32,
        );
        BCryptCloseAlgorithmProvider(alg, 0);
        if st_h < 0 {
            return Err(format!("BCryptHash failed: 0x{:08x}", st_h as u32));
        }
    }

    let mut hex = String::with_capacity(64);
    for b in out {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    Ok(hex)
}

pub fn check_latest_release() -> Result<UpdateInfo, String> {
    let ua = format!("KittyCursor/{CURRENT_VERSION}");
    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-sSfL",
        "--proto",
        "=https",
        "--max-time",
        "8",
        "--max-filesize",
        "262144",
        "-H",
        "Accept: application/vnd.github+json",
        "-H",
        &format!("User-Agent: {ua}"),
        LATEST_API_URL,
    ]);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let out = cmd
        .output()
        .map_err(|e| format!("Failed running curl.exe: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(format!("Failed checking updates: {}", err.trim()));
    }

    let release: GhRelease = serde_json::from_slice(&out.stdout)
        .map_err(|e| format!("Invalid GitHub response: {e}"))?;

    if !is_safe_release_url(&release.html_url) {
        return Err("Invalid release URL".to_string());
    }

    let latest_version = release
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();
    let update_available = is_newer(&latest_version, CURRENT_VERSION);

    let setup_asset = release
        .assets
        .into_iter()
        .find(|a| a.name.ends_with("-setup.exe") && is_safe_download_url(&a.browser_download_url));

    let sha256 = setup_asset
        .as_ref()
        .and_then(|a| a.digest.as_deref())
        .and_then(extract_sha256_hex)
        .or_else(|| extract_sha256_hex(&release.body));

    let download_url = setup_asset.map(|a| a.browser_download_url);

    let notes = release
        .body
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .take(4)
        .collect::<Vec<_>>()
        .join("\n");

    Ok(UpdateInfo {
        current_version: CURRENT_VERSION.to_string(),
        latest_version,
        update_available,
        release_url: release.html_url,
        download_url,
        sha256,
        notes,
    })
}

pub fn download_and_launch_update(url: &str, expected_sha256: &str) -> Result<PathBuf, String> {
    if !is_safe_download_url(url) {
        return Err("Download URL rejected: not an official KittyCursor installer".to_string());
    }
    let expected = expected_sha256.trim().to_ascii_lowercase();
    if expected.len() != 64 || !expected.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Missing valid SHA-256 checksum; refusing automatic install".to_string());
    }

    let target = std::env::temp_dir().join(format!(
        "KittyCursor-update-{}.exe",
        std::process::id()
    ));
    let _ = fs::remove_file(&target);

    let mut cmd = Command::new("curl.exe");
    cmd.args([
        "-sSfL",
        "--proto",
        "=https",
        "--max-time",
        "90",
        "--max-filesize",
        "25000000",
        "-o",
        &target.to_string_lossy(),
        url,
    ]);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let out = cmd
        .output()
        .map_err(|e| format!("Failed downloading update: {e}"))?;
    if !out.status.success() {
        let _ = fs::remove_file(&target);
        return Err("Update download failed".to_string());
    }

    #[cfg(windows)]
    {
        let actual = match sha256_file_hex(&target) {
            Ok(h) => h,
            Err(e) => {
                let _ = fs::remove_file(&target);
                return Err(e);
            }
        };
        if actual != expected {
            let _ = fs::remove_file(&target);
            return Err(format!(
                "SHA-256 mismatch (expected {}, got {}); aborted",
                &expected[..12],
                &actual[..12]
            ));
        }

        Command::new(&target)
            .spawn()
            .map_err(|e| format!("Failed launching installer: {e}"))?;
    }

    Ok(target)
}

pub fn open_allowed_release_url(url: &str) -> Result<(), String> {
    if !is_safe_release_url(url) {
        return Err("URL rejected: not an official KittyCursor link".to_string());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed opening browser: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_compare_works() {
        assert!(is_newer("1.3.0", "1.2.1"));
        assert!(is_newer("v2.0.0", "1.9.9"));
        assert!(is_newer("1.1.10", "1.1.2"));
        assert!(!is_newer("1.2.1", "1.2.1"));
        assert!(!is_newer("1.0.9", "1.2.1"));
        assert!(!is_newer("invalid", "1.2.1"));
    }

    #[test]
    fn release_url_validation_works() {
        assert!(is_safe_download_url(
            "https://github.com/SabilMurti/KittyCursor/releases/download/v1.3.0/KittyCursor_1.3.0_x64-setup.exe"
        ));
        assert!(!is_safe_download_url(
            "https://github.com/SabilMurti/KittyCursor/releases/download/v1.3.0/evil.bat"
        ));
        assert!(is_safe_release_url("https://github.com/SabilMurti/KittyCursor"));
        assert!(is_safe_release_url("https://github.com/SabilMurti"));
        assert!(is_safe_release_url("https://sabilmurti.github.io/KittyCursor/"));
        assert!(!is_safe_release_url("http://github.com/SabilMurti/KittyCursor/releases/tag/v1.3.0"));
        assert!(!is_safe_release_url("https://evil.example/KittyCursor/releases/tag/v1.3.0"));
        assert!(!is_safe_release_url("https://github.com/SabilMurti/KittyCursor/releases/tag/v1.3.0\nwhoami"));
    }

    #[test]
    fn sha256_extraction_works() {
        let hex = "782cc8494b1be6fc021723969470f6bafa1db0f47606ffa918e7433c6dbb7e32";
        assert_eq!(extract_sha256_hex(&format!("sha256:{hex}")), Some(hex.to_string()));
        assert_eq!(extract_sha256_hex(&format!("- **SHA-256:** `{}`", hex.to_uppercase())), Some(hex.to_string()));
        assert_eq!(extract_sha256_hex("no hash here"), None);
    }
}
