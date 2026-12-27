use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedState {
    pub active: bool,
    pub duration_mins: u32,    // 0 = unlimited
    pub ends_at_ms: u64,       // 0 = unlimited
    pub remaining_secs: u64,   // 0 when unlimited or inactive
}

static ACTIVE: AtomicBool = AtomicBool::new(false);
static DURATION_MINS: AtomicU32 = AtomicU32::new(0);
static ENDS_AT_MS: AtomicU64 = AtomicU64::new(0);

#[cfg(windows)]
mod os {
    #[link(name = "kernel32")]
    extern "system" {
        fn SetThreadExecutionState(es_flags: u32) -> u32;
    }

    const ES_CONTINUOUS: u32 = 0x8000_0000;
    const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;
    const ES_DISPLAY_REQUIRED: u32 = 0x0000_0002;

    pub fn set_awake(on: bool) {
        unsafe {
            let flags = if on {
                ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED
            } else {
                ES_CONTINUOUS
            };
            SetThreadExecutionState(flags);
        }
    }
}

#[cfg(not(windows))]
mod os {
    pub fn set_awake(_on: bool) {}
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn sanitize_mins(mins: u32) -> u32 {
    match mins {
        0 => 0,
        1..=15 => 15,
        16..=30 => 30,
        31..=60 => 60,
        _ => 120,
    }
}

pub fn start(duration_mins: u32) -> FeedState {
    let mins = sanitize_mins(duration_mins);
    let ends = if mins == 0 {
        0
    } else {
        now_unix_ms().saturating_add((mins as u64) * 60_000)
    };
    DURATION_MINS.store(mins, Ordering::SeqCst);
    ENDS_AT_MS.store(ends, Ordering::SeqCst);
    ACTIVE.store(true, Ordering::SeqCst);
    os::set_awake(true);
    state()
}

pub fn stop() -> FeedState {
    ACTIVE.store(false, Ordering::SeqCst);
    DURATION_MINS.store(0, Ordering::SeqCst);
    ENDS_AT_MS.store(0, Ordering::SeqCst);
    os::set_awake(false);
    state()
}

/// Call periodically (~1s) from emitter thread; auto-releases keep-awake once timer expires.
pub fn tick_and_check_expired() -> Option<FeedState> {
    if !ACTIVE.load(Ordering::Relaxed) {
        return None;
    }
    let ends = ENDS_AT_MS.load(Ordering::Relaxed);
    if ends > 0 && now_unix_ms() >= ends {
        return Some(stop());
    }
    None
}

pub fn state() -> FeedState {
    let active = ACTIVE.load(Ordering::Relaxed);
    if !active {
        return FeedState {
            active: false,
            duration_mins: 0,
            ends_at_ms: 0,
            remaining_secs: 0,
        };
    }
    let duration_mins = DURATION_MINS.load(Ordering::Relaxed);
    let ends_at_ms = ENDS_AT_MS.load(Ordering::Relaxed);
    let remaining_secs = if ends_at_ms == 0 {
        0
    } else {
        ends_at_ms.saturating_sub(now_unix_ms()) / 1000
    };
    FeedState {
        active: true,
        duration_mins,
        ends_at_ms,
        remaining_secs,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn start_and_stop_timer_cleanly() {
        let s = start(15);
        assert!(s.active);
        assert_eq!(s.duration_mins, 15);
        assert!(s.remaining_secs > 800 && s.remaining_secs <= 900);

        let u = start(0);
        assert!(u.active);
        assert_eq!(u.duration_mins, 0);
        assert_eq!(u.ends_at_ms, 0);

        let stopped = stop();
        assert!(!stopped.active);
        assert_eq!(stopped.remaining_secs, 0);
        assert!(tick_and_check_expired().is_none());
    }
}
