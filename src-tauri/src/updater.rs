use serde::{Deserialize, Serialize};
use std::process::Command;

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
const LATEST_API_URL: &str =
    "https://api.github.com/repos/SabilMurti/KittyCursor/releases/latest";
const ALLOWED_URL_PREFIX: &str = "https://github.com/SabilMurti/KittyCursor/releases";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub download_url: Option<String>,
    pub notes: String,
}

#[derive(Debug, Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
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

    if !release.html_url.starts_with(ALLOWED_URL_PREFIX) {
        return Err("Invalid release URL".to_string());
    }

    let latest_version = release
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();
    let update_available = is_newer(&latest_version, CURRENT_VERSION);

    let download_url = release
        .assets
        .into_iter()
        .find(|a| {
            a.name.ends_with("-setup.exe")
                && a.browser_download_url.starts_with(ALLOWED_URL_PREFIX)
        })
        .map(|a| a.browser_download_url);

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
        notes,
    })
}

const ALLOWED_URLS: &[&str] = &[
    "https://github.com/SabilMurti/KittyCursor",
    "https://sabilmurti.github.io/KittyCursor/",
    "https://github.com/SabilMurti",
];

pub fn is_safe_release_url(url: &str) -> bool {
    !url.is_empty()
        && url.len() <= 512
        && ALLOWED_URLS.iter().any(|p| url.starts_with(p))
        && (url.starts_with("https://github.com/SabilMurti/KittyCursor/releases")
            || url == "https://github.com/SabilMurti/KittyCursor"
            || url == "https://sabilmurti.github.io/KittyCursor/"
            || url == "https://github.com/SabilMurti")
        && !url.chars().any(|c| c.is_control() || c.is_whitespace() || c == '"' || c == '\'')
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
        assert!(is_newer("1.2.0", "1.1.0"));
        assert!(is_newer("v2.0.0", "1.9.9"));
        assert!(is_newer("1.1.10", "1.1.2"));
        assert!(!is_newer("1.1.0", "1.1.0"));
        assert!(!is_newer("1.0.9", "1.1.0"));
        assert!(!is_newer("invalid", "1.1.0"));
    }

    #[test]
    fn release_url_validation_works() {
        assert!(is_safe_release_url("https://github.com/SabilMurti/KittyCursor/releases/tag/v1.2.0"));
        assert!(is_safe_release_url("https://github.com/SabilMurti/KittyCursor"));
        assert!(is_safe_release_url("https://github.com/SabilMurti"));
        assert!(is_safe_release_url("https://sabilmurti.github.io/KittyCursor/"));
        assert!(!is_safe_release_url("http://github.com/SabilMurti/KittyCursor/releases/tag/v1.2.0"));
        assert!(!is_safe_release_url("https://evil.example/KittyCursor/releases/tag/v1.2.0"));
        assert!(!is_safe_release_url("https://github.com/SabilMurti/KittyCursor/releases/tag/v1.2.0\nwhoami"));
    }
}
