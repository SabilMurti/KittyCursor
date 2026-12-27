//! Native Rust SFX mixer owned directly by `kitty-cursor.exe` (WASAPI via rodio/cpal).
//! Moves all desktop SFX synthesis & custom WAV/MP3/OGG/M4A playback out of WebView2
//! so Windows 11 Volume Mixer shows `KittyCursor` with the KittyCursor icon natively
//! instead of `Microsoft Edge WebView2`.

use rodio::buffer::SamplesBuffer;
use rodio::source::Source;
use rodio::{Decoder, DeviceSinkBuilder, MixerDeviceSink};
use std::io::Cursor;
use std::num::{NonZeroU16, NonZeroU32};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, SyncSender};
use std::sync::Mutex;
use std::thread;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

const SR: u32 = 44_100;
const SR_F: f32 = 44_100.0;
const MAX_CUSTOM_SECS: usize = 12;
const MAX_SFX_BYTES: usize = 2_000_000;
const TAU: f32 = std::f32::consts::TAU;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SfxKind {
    PawSlapLeft,
    PawSlapRight,
    BothSlap,
    KeyTapLeft,
    KeyTapRight,
    DragStep,
    ToyBat,
    ClawSwipe,
    TailWhip,
    HappyChirp,
    PounceWhoosh,
    Meow,
    Purr,
    StretchSigh,
    PomodoroChime,
}

impl SfxKind {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "paw_slap_l" => Some(Self::PawSlapLeft),
            "paw_slap_r" => Some(Self::PawSlapRight),
            "both_slap" => Some(Self::BothSlap),
            "key_tap_l" => Some(Self::KeyTapLeft),
            "key_tap_r" => Some(Self::KeyTapRight),
            "drag_step" => Some(Self::DragStep),
            "toy_bat" => Some(Self::ToyBat),
            "claw_swipe" => Some(Self::ClawSwipe),
            "tail_whip" => Some(Self::TailWhip),
            "happy_chirp" => Some(Self::HappyChirp),
            "pounce_whoosh" => Some(Self::PounceWhoosh),
            "meow" => Some(Self::Meow),
            "purr" => Some(Self::Purr),
            "stretch_sigh" => Some(Self::StretchSigh),
            "pomodoro_chime" => Some(Self::PomodoroChime),
            _ => None,
        }
    }
}

#[derive(Clone, Copy)]
enum CustomKind {
    Meow,
    Purr,
}

enum Cmd {
    Play(SfxKind),
    SetCustom(CustomKind, Option<Vec<u8>>),
    EnabledChanged(bool),
    Stop,
}

static ENABLED: AtomicBool = AtomicBool::new(true);
static VOLUME_BITS: AtomicU32 = AtomicU32::new(0x3f00_0000); // 0.5_f32
static SENDER: Mutex<Option<SyncSender<Cmd>>> = Mutex::new(None);

fn current_volume() -> f32 {
    let v = f32::from_bits(VOLUME_BITS.load(Ordering::Relaxed));
    if v.is_finite() { v.clamp(0.0, 1.0) } else { 0.5 }
}

pub fn start() {
    let Ok(mut guard) = SENDER.lock() else {
        return;
    };
    if guard.is_some() {
        return;
    }
    let (tx, rx) = mpsc::sync_channel::<Cmd>(64);
    *guard = Some(tx);
    drop(guard);

    thread::Builder::new()
        .name("cat-native-sfx".into())
        .spawn(move || {
            let mut engine = SfxWorker::new();
            while let Ok(cmd) = rx.recv() {
                match cmd {
                    Cmd::Play(kind) => engine.play(kind),
                    Cmd::SetCustom(ck, bytes) => engine.set_custom(ck, bytes),
                    Cmd::EnabledChanged(on) => {
                        if !on {
                            engine.sink = None;
                        }
                    }
                    Cmd::Stop => {
                        engine.sink = None;
                        break;
                    }
                }
            }
        })
        .ok();
}

pub fn stop() {
    if let Ok(mut guard) = SENDER.lock() {
        if let Some(tx) = guard.take() {
            let _ = tx.try_send(Cmd::Stop);
        }
    }
}

pub fn configure(enabled: bool, volume: f32) {
    let prev = ENABLED.swap(enabled, Ordering::Relaxed);
    let vol = if volume.is_finite() { volume.clamp(0.0, 1.0) } else { 0.5 };
    VOLUME_BITS.store(vol.to_bits(), Ordering::Relaxed);
    if prev != enabled {
        if let Ok(guard) = SENDER.lock() {
            if let Some(tx) = guard.as_ref() {
                let _ = tx.try_send(Cmd::EnabledChanged(enabled));
            }
        }
    }
}

pub fn play(raw_kind: &str) -> Result<(), String> {
    let kind = SfxKind::parse(raw_kind).ok_or_else(|| "Unknown SFX kind".to_string())?;
    if !ENABLED.load(Ordering::Relaxed) || current_volume() <= 0.01 {
        return Ok(());
    }
    if let Ok(guard) = SENDER.lock() {
        if let Some(tx) = guard.as_ref() {
            let _ = tx.try_send(Cmd::Play(kind));
        }
    }
    Ok(())
}

pub fn set_custom_bytes(kind: &str, bytes: Option<Vec<u8>>) {
    let ck = match kind {
        "meow" => CustomKind::Meow,
        "purr" => CustomKind::Purr,
        _ => return,
    };
    if let Some(ref b) = bytes {
        if b.is_empty() || b.len() > MAX_SFX_BYTES {
            return;
        }
    }
    if let Ok(guard) = SENDER.lock() {
        if let Some(tx) = guard.as_ref() {
            let _ = tx.try_send(Cmd::SetCustom(ck, bytes));
        }
    }
}

pub fn load_custom_from_disk() {
    for kind in ["meow", "purr"] {
        let Some(path) = crate::settings::find_custom_sfx_file(kind) else {
            continue;
        };
        let Ok(meta) = std::fs::metadata(&path) else {
            continue;
        };
        if meta.len() == 0 || meta.len() > MAX_SFX_BYTES as u64 {
            continue;
        }
        if let Ok(bytes) = std::fs::read(&path) {
            set_custom_bytes(kind, Some(bytes));
        }
    }
}

struct Rng(u64);

impl Rng {
    fn from_clock() -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0x9E37_79B9_7F4A_7C15);
        Self(nanos ^ 0xA076_1D64_78BD_642F)
    }

    fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = if x == 0 { 0x9E37_79B9_7F4A_7C15 } else { x };
        self.0
    }

    fn next_f32_signed(&mut self) -> f32 {
        let v = (self.next_u64() >> 40) as f32 / ((1u32 << 24) as f32);
        v * 2.0 - 1.0
    }

    fn jit(&mut self, pct: f32) -> f32 {
        1.0 + self.next_f32_signed() * pct
    }
}

#[derive(Clone)]
struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}

impl Biquad {
    fn new() -> Self {
        Self { b0: 1.0, b1: 0.0, b2: 0.0, a1: 0.0, a2: 0.0, z1: 0.0, z2: 0.0 }
    }

    fn set_bandpass(&mut self, freq: f32, q: f32) {
        let f = freq.clamp(25.0, SR_F * 0.46);
        let w0 = TAU * f / SR_F;
        let cosw = w0.cos();
        let alpha = w0.sin() / (2.0 * q.max(0.25));
        let a0 = 1.0 + alpha;
        self.b0 = alpha / a0;
        self.b1 = 0.0;
        self.b2 = -alpha / a0;
        self.a1 = (-2.0 * cosw) / a0;
        self.a2 = (1.0 - alpha) / a0;
    }

    fn set_lowpass(&mut self, freq: f32, q: f32) {
        let f = freq.clamp(25.0, SR_F * 0.46);
        let w0 = TAU * f / SR_F;
        let cosw = w0.cos();
        let alpha = w0.sin() / (2.0 * q.max(0.25));
        let a0 = 1.0 + alpha;
        self.b0 = ((1.0 - cosw) * 0.5) / a0;
        self.b1 = (1.0 - cosw) / a0;
        self.b2 = ((1.0 - cosw) * 0.5) / a0;
        self.a1 = (-2.0 * cosw) / a0;
        self.a2 = (1.0 - alpha) / a0;
    }

    #[inline]
    fn process(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }
}

#[inline]
fn exp_glide(a: f32, b: f32, t: f32) -> f32 {
    let u = t.clamp(0.0, 1.0);
    a.max(1.0) * (b.max(1.0) / a.max(1.0)).powf(u)
}

#[inline]
fn sawtooth(phase: f32) -> f32 {
    let p = phase.rem_euclid(TAU) / TAU;
    p * 2.0 - 1.0
}

#[inline]
fn triangle(phase: f32) -> f32 {
    let p = phase.rem_euclid(TAU) / TAU;
    if p < 0.5 { p * 4.0 - 1.0 } else { 3.0 - p * 4.0 }
}

fn soft_limit(samples: &mut [f32]) {
    for s in samples.iter_mut() {
        *s = (*s * 1.15).tanh().clamp(-0.98, 0.98);
    }
}

fn build_noise_buffers(rng: &mut Rng) -> (Vec<f32>, Vec<f32>) {
    let n = (SR_F * 0.6) as usize;
    let mut white = Vec::with_capacity(n);
    let mut pink = Vec::with_capacity(n);
    let (mut b0, mut b1, mut b2) = (0.0_f32, 0.0_f32, 0.0_f32);
    for _ in 0..n {
        let w = rng.next_f32_signed();
        white.push(w);
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.950 * b2 + w * 0.048;
        pink.push((b0 + b1 + b2 + w * 0.06) * 1.8);
    }
    (white, pink)
}

struct SfxWorker {
    sink: Option<MixerDeviceSink>,
    last_open_fail: Option<Instant>,
    rng: Rng,
    white: Vec<f32>,
    pink: Vec<f32>,
    custom_meow: Option<SamplesBuffer>,
    custom_purr: Option<SamplesBuffer>,
    last_swipe: Option<Instant>,
    last_key: Option<Instant>,
    last_step: Option<Instant>,
}

impl SfxWorker {
    fn new() -> Self {
        let mut rng = Rng::from_clock();
        let (white, pink) = build_noise_buffers(&mut rng);
        Self {
            sink: None,
            last_open_fail: None,
            rng,
            white,
            pink,
            custom_meow: None,
            custom_purr: None,
            last_swipe: None,
            last_key: None,
            last_step: None,
        }
    }

    fn ensure_sink(&mut self) -> Option<&MixerDeviceSink> {
        if self.sink.is_none() {
            if let Some(prev) = self.last_open_fail {
                if prev.elapsed().as_millis() < 2000 {
                    return None;
                }
            }
            match DeviceSinkBuilder::open_default_sink() {
                Ok(mut s) => {
                    s.log_on_drop(false);
                    self.sink = Some(s);
                    self.last_open_fail = None;
                }
                Err(err) => {
                    eprintln!("[native_sfx] Audio output open failed: {err}");
                    self.last_open_fail = Some(Instant::now());
                    return None;
                }
            }
        }
        self.sink.as_ref()
    }

    fn throttle(slot: &mut Option<Instant>, min_ms: u128) -> bool {
        let now = Instant::now();
        if let Some(prev) = *slot {
            if now.duration_since(prev).as_millis() < min_ms {
                return false;
            }
        }
        *slot = Some(now);
        true
    }

    fn set_custom(&mut self, ck: CustomKind, bytes: Option<Vec<u8>>) {
        let decoded = bytes.and_then(|raw| decode_custom_bytes(&raw).map_err(|e| {
            eprintln!("[native_sfx] Failed decoding custom audio: {e}");
            e
        }).ok());
        match ck {
            CustomKind::Meow => self.custom_meow = decoded,
            CustomKind::Purr => self.custom_purr = decoded,
        }
    }

    fn play(&mut self, kind: SfxKind) {
        if !ENABLED.load(Ordering::Relaxed) {
            return;
        }
        let vol = current_volume();
        if vol <= 0.01 {
            return;
        }
        let gain = vol * 0.55;

        match kind {
            SfxKind::KeyTapLeft | SfxKind::KeyTapRight => {
                if !Self::throttle(&mut self.last_key, 75) {
                    return;
                }
            }
            SfxKind::DragStep => {
                if !Self::throttle(&mut self.last_step, 185) {
                    return;
                }
            }
            SfxKind::ToyBat => {
                if !Self::throttle(&mut self.last_swipe, 140) {
                    return;
                }
            }
            SfxKind::ClawSwipe => {
                if !Self::throttle(&mut self.last_swipe, 120) {
                    return;
                }
            }
            SfxKind::TailWhip => {
                if !Self::throttle(&mut self.last_swipe, 115) {
                    return;
                }
            }
            SfxKind::HappyChirp => {
                if !Self::throttle(&mut self.last_swipe, 220) {
                    return;
                }
            }
            SfxKind::Meow => {
                if !Self::throttle(&mut self.last_swipe, 180) {
                    return;
                }
                if let Some(buf) = self.custom_meow.clone() {
                    if let Some(sink) = self.ensure_sink() {
                        sink.mixer().add(buf.amplify(gain));
                    }
                    return;
                }
            }
            SfxKind::Purr => {
                if !Self::throttle(&mut self.last_swipe, 300) {
                    return;
                }
                if let Some(buf) = self.custom_purr.clone() {
                    if let Some(sink) = self.ensure_sink() {
                        sink.mixer().add(buf.amplify(gain));
                    }
                    return;
                }
            }
            SfxKind::PawSlapLeft
            | SfxKind::PawSlapRight
            | SfxKind::BothSlap
            | SfxKind::PounceWhoosh
            | SfxKind::StretchSigh
            | SfxKind::PomodoroChime => {}
        }

        let samples = synth_sfx(kind, &mut self.rng, &self.white, &self.pink);
        if samples.is_empty() {
            return;
        }
        let Some(sink) = self.ensure_sink() else {
            return;
        };
        let buf = SamplesBuffer::new(
            NonZeroU16::new(1).unwrap(),
            NonZeroU32::new(SR).unwrap(),
            samples,
        );
        sink.mixer().add(buf.amplify(gain));
    }
}

fn decode_custom_bytes(bytes: &[u8]) -> Result<SamplesBuffer, String> {
    if bytes.is_empty() || bytes.len() > MAX_SFX_BYTES {
        return Err("Invalid custom SFX byte size".to_string());
    }
    let dec = Decoder::new(Cursor::new(bytes.to_vec()))
        .map_err(|e| format!("Decoder error: {e}"))?;
    let channels = dec.channels();
    let sample_rate = dec.sample_rate();
    let max_samples = (sample_rate.get() as usize)
        .saturating_mul(channels.get() as usize)
        .saturating_mul(MAX_CUSTOM_SECS);
    let mut samples: Vec<f32> = dec.take(max_samples).collect();
    if samples.is_empty() {
        return Err("Decoded audio stream is empty".to_string());
    }
    soft_limit(&mut samples);
    Ok(SamplesBuffer::new(channels, sample_rate, samples))
}

fn mix_pad_hit(out: &mut [f32], start_s: f32, is_right: bool, amp: f32, rng: &mut Rng, white: &[f32]) {
    let start = (start_s * SR_F) as usize;
    let len = (0.125 * SR_F) as usize;
    let j = rng.jit(0.08);
    let mut bp = Biquad::new();
    let (mut ph_tri, mut ph_pop) = (0.0_f32, 0.0_f32);
    for i in 0..len {
        let idx = start + i;
        if idx >= out.len() {
            break;
        }
        let t = i as f32 / SR_F;
        let mut s = 0.0;
        if t < 0.075 {
            if i % 16 == 0 {
                let freq = exp_glide((if is_right { 2700.0 } else { 2200.0 }) * j, 580.0 * j, t / 0.06);
                bp.set_bandpass(freq, 1.6);
            }
            let env = if t < 0.003 {
                t / 0.003
            } else {
                ((0.068 - t) / 0.065).max(0.0).powf(2.2)
            };
            let n = white[i % white.len()];
            s += bp.process(n) * env * 0.38 * amp;
        }
        if t < 0.120 {
            let f = exp_glide((if is_right { 330.0 } else { 285.0 }) * j, (if is_right { 92.0 } else { 76.0 }) * j, t / 0.105);
            ph_tri += TAU * f / SR_F;
            let env = if t < 0.004 {
                t / 0.004
            } else {
                ((0.118 - t) / 0.114).max(0.0).powf(2.6)
            };
            s += triangle(ph_tri) * env * 0.42 * amp;
        }
        if t < 0.052 {
            let f = exp_glide((if is_right { 740.0 } else { 650.0 }) * j, 240.0, t / 0.045);
            ph_pop += TAU * f / SR_F;
            let env = if t < 0.002 {
                t / 0.002
            } else {
                ((0.050 - t) / 0.048).max(0.0).powf(2.4)
            };
            s += ph_pop.sin() * env * 0.11 * amp;
        }
        out[idx] += s;
    }
}

fn synth_sfx(kind: SfxKind, rng: &mut Rng, white: &[f32], pink: &[f32]) -> Vec<f32> {
    let mut out = match kind {
        SfxKind::PawSlapLeft => {
            let mut b = vec![0.0_f32; (0.14 * SR_F) as usize];
            mix_pad_hit(&mut b, 0.0, false, 1.0, rng, white);
            b
        }
        SfxKind::PawSlapRight => {
            let mut b = vec![0.0_f32; (0.14 * SR_F) as usize];
            mix_pad_hit(&mut b, 0.0, true, 1.0, rng, white);
            b
        }
        SfxKind::BothSlap => {
            let mut b = vec![0.0_f32; (0.17 * SR_F) as usize];
            mix_pad_hit(&mut b, 0.0, false, 0.92, rng, white);
            mix_pad_hit(&mut b, 0.022, true, 0.92, rng, white);
            b
        }
        SfxKind::KeyTapLeft | SfxKind::KeyTapRight => {
            let is_right = kind == SfxKind::KeyTapRight;
            let len = (0.045 * SR_F) as usize;
            let mut b = vec![0.0_f32; len];
            let j = rng.jit(0.10);
            let mut bp = Biquad::new();
            bp.set_bandpass((if is_right { 1850.0 } else { 1550.0 }) * j, 2.4);
            let mut ph = 0.0_f32;
            for i in 0..len {
                let t = i as f32 / SR_F;
                let ne = if t < 0.002 { t / 0.002 } else { ((0.036 - t) / 0.034).max(0.0).powf(2.4) };
                let oe = if t < 0.002 { t / 0.002 } else { ((0.036 - t) / 0.034).max(0.0).powf(2.4) };
                let f = exp_glide((if is_right { 410.0 } else { 350.0 }) * j, 140.0, t / 0.032);
                ph += TAU * f / SR_F;
                b[i] = bp.process(pink[i % pink.len()]) * ne * 0.24 + ph.sin() * oe * 0.14;
            }
            b
        }
        SfxKind::DragStep => {
            let len = (0.062 * SR_F) as usize;
            let mut b = vec![0.0_f32; len];
            let j = rng.jit(0.12);
            let mut lp = Biquad::new();
            lp.set_lowpass(980.0 * j, 0.707);
            for i in 0..len {
                let t = i as f32 / SR_F;
                let env = if t < 0.006 { t / 0.006 } else { ((0.052 - t) / 0.046).max(0.0).powf(2.4) };
                b[i] = lp.process(pink[i % pink.len()]) * env * 0.16;
            }
            b
        }
        SfxKind::ToyBat => {
            let len = (0.10 * SR_F) as usize;
            let mut b = vec![0.0_f32; len];
            let j = rng.jit(0.09);
            let mut ph = 0.0_f32;
            for i in 0..len {
                let t = i as f32 / SR_F;
                let f = exp_glide(590.0 * j, 240.0 * j, t / 0.07);
                ph += TAU * f / SR_F;
                let env = if t < 0.004 { t / 0.004 } else { ((0.085 - t) / 0.081).max(0.0).powf(2.2) };
                b[i] = ph.sin() * env * 0.24;
            }
            b
        }
        SfxKind::ClawSwipe => {
            let len = (0.15 * SR_F) as usize;
            let mut b = vec![0.0_f32; len];
            for (idx, off) in [0.0_f32, 0.05_f32].iter().enumerate() {
                let st = (*off * SR_F) as usize;
                let dur = (0.085 * SR_F) as usize;
                let mut bp = Biquad::new();
                for i in 0..dur {
                    let pos = st + i;
                    if pos >= b.len() { break; }
                    let t = i as f32 / SR_F;
                    if i % 16 == 0 {
                        bp.set_bandpass(exp_glide(if idx == 0 { 3300.0 } else { 2750.0 }, 1050.0, t / 0.072), 3.0);
                    }
                    let env = if t < 0.008 { t / 0.008 } else { ((0.080 - t) / 0.072).max(0.0).powf(2.4) };
                    b[pos] += bp.process(white[i % white.len()]) * env * 0.22;
                }
            }
            b
        }
        SfxKind::TailWhip => {
            let len = (0.195 * SR_F) as usize;
            let mut b = vec![0.0_f32; len];
            let j = rng.jit(0.07);
            let mut bp = Biquad::new();
            for i in 0..len {
                let t = i as f32 / SR_F;
                if i % 16 == 0 {
                    let f = if t < 0.085 {
                        exp_glide(420.0 * j, 2150.0 * j, t / 0.085)
                    } else {
                        exp_glide(2150.0 * j, 680.0 * j, (t - 0.085) / 0.085)
                    };
                    bp.set_bandpass(f, 2.2);
                }
                let env = if t < 0.032 { t / 0.032 } else { ((0.18 - t) / 0.148).max(0.0).powf(2.2) };
                b[i] = bp.process(pink[i % pink.len()]) * env * 0.36;
            }
            b
        }
        SfxKind::HappyChirp => {
            let len = (0.215 * SR_F) as usize;
            let mut b = vec![0.0_f32; len];
            let j = rng.jit(0.06);
            let mut bp = Biquad::new();
            let (mut ph, mut lfo_ph) = (0.0_f32, 0.0_f32);
            for i in 0..len {
                let t = i as f32 / SR_F;
                lfo_ph += TAU * 28.0 / SR_F;
                let base_f = exp_glide(480.0 * j, 980.0 * j, t / 0.17);
                ph += TAU * (base_f + lfo_ph.sin() * 34.0) / SR_F;
                if i % 16 == 0 {
                    bp.set_bandpass(exp_glide(1250.0, 2100.0, t / 0.16), 1.8);
                }
                let env = if t < 0.025 { t / 0.025 } else { ((0.19 - t) / 0.165).max(0.0).powf(2.2) };
                b[i] = bp.process(triangle(ph)) * env * 0.24;
            }
            b
        }
        SfxKind::PounceWhoosh => {
            let len = (0.36 * SR_F) as usize;
            let mut b = vec![0.0_f32; len];
            let mut bp = Biquad::new();
            for i in 0..(0.18 * SR_F) as usize {
                let t = i as f32 / SR_F;
                if i % 16 == 0 {
                    bp.set_bandpass(exp_glide(520.0, 2600.0, t / 0.14), 1.9);
                }
                let env = if t < 0.045 { t / 0.045 } else { ((0.16 - t) / 0.115).max(0.0).powf(2.1) };
                b[i] += bp.process(pink[i % pink.len()]) * env * 0.32;
            }
            mix_pad_hit(&mut b, 0.18, false, 0.85, rng, white);
            mix_pad_hit(&mut b, 0.20, true, 0.85, rng, white);
            b
        }
        SfxKind::Meow => {
            let len = (0.41 * SR_F) as usize;
            let mut b = vec![0.0_f32; len];
            let j = rng.jit(0.06);
            let mut f1 = Biquad::new();
            let mut f2 = Biquad::new();
            let (mut ph1, mut ph2, mut vib_ph) = (0.0_f32, 0.0_f32, 0.0_f32);
            for i in 0..len {
                let t = i as f32 / SR_F;
                let base_f = if t < 0.085 {
                    exp_glide(540.0 * j, 920.0 * j, t / 0.085)
                } else if t < 0.22 {
                    exp_glide(920.0 * j, 790.0 * j, (t - 0.085) / 0.135)
                } else {
                    exp_glide(790.0 * j, 560.0 * j, (t - 0.22) / 0.14)
                };
                vib_ph += TAU * 6.2 / SR_F;
                ph1 += TAU * (base_f + vib_ph.sin() * 11.0) / SR_F;
                ph2 += TAU * (base_f * 2.0) / SR_F;
                let mix = (sawtooth(ph1) + triangle(ph2)) * 0.5;
                if i % 16 == 0 {
                    let ff1 = if t < 0.11 {
                        exp_glide(980.0, 1650.0, t / 0.11)
                    } else {
                        exp_glide(1650.0, 840.0, (t - 0.11) / 0.24)
                    };
                    let ff2 = if t < 0.12 {
                        exp_glide(2150.0, 2750.0, t / 0.12)
                    } else {
                        exp_glide(2750.0, 1500.0, (t - 0.12) / 0.23)
                    };
                    f1.set_bandpass(ff1, 2.8);
                    f2.set_bandpass(ff2, 3.2);
                }
                let env = if t < 0.045 {
                    t / 0.045 * 0.34
                } else if t < 0.23 {
                    0.34 - (0.34 - 0.22) * ((t - 0.045) / 0.185)
                } else {
                    0.22 * ((0.39 - t) / 0.16).max(0.0).powf(2.0)
                };
                b[i] = (f1.process(mix) * 0.65 + f2.process(mix) * 0.35) * env;
            }
            b
        }
        SfxKind::Purr => {
            let len = (0.64 * SR_F) as usize;
            let mut b = vec![0.0_f32; len];
            let mut lp = Biquad::new();
            lp.set_lowpass(195.0, 0.707);
            let (mut ph, mut lfo_ph) = (0.0_f32, 0.0_f32);
            for i in 0..len {
                let t = i as f32 / SR_F;
                let f = 48.0 - 4.0 * (t / 0.58).clamp(0.0, 1.0);
                ph += TAU * f / SR_F;
                lfo_ph += TAU * 25.0 / SR_F;
                let base_env = if t < 0.12 {
                    t / 0.12 * 0.16
                } else if t < 0.38 {
                    0.16 - 0.02 * ((t - 0.12) / 0.26)
                } else {
                    0.14 * ((0.62 - t) / 0.24).max(0.0).powf(2.0)
                };
                let amp = (base_env + lfo_ph.sin() * 0.085 * (base_env / 0.16)).max(0.0);
                b[i] = lp.process(sawtooth(ph)) * amp;
            }
            b
        }
        SfxKind::StretchSigh => {
            let len = (0.48 * SR_F) as usize;
            let mut b = vec![0.0_f32; len];
            let mut ph = 0.0_f32;
            for i in 0..len {
                let t = i as f32 / SR_F;
                let f = if t < 0.22 {
                    exp_glide(420.0, 640.0, t / 0.22)
                } else {
                    exp_glide(640.0, 360.0, (t - 0.22) / 0.22)
                };
                ph += TAU * f / SR_F;
                let env = if t < 0.08 { t / 0.08 } else { ((0.46 - t) / 0.38).max(0.0).powf(2.0) };
                b[i] = ph.sin() * env * 0.09;
            }
            b
        }
        SfxKind::PomodoroChime => {
            let len = (0.95 * SR_F) as usize;
            let mut b = vec![0.0_f32; len];
            for (idx, freq) in [523.25_f32, 659.25_f32, 783.99_f32].iter().enumerate() {
                let st = (idx as f32 * 0.12 * SR_F) as usize;
                let dur = (0.65 * SR_F) as usize;
                let (mut ph1, mut ph2) = (0.0_f32, 0.0_f32);
                for i in 0..dur {
                    let pos = st + i;
                    if pos >= b.len() { break; }
                    let t = i as f32 / SR_F;
                    ph1 += TAU * *freq / SR_F;
                    ph2 += TAU * (*freq * 2.0) / SR_F;
                    let g1 = if t < 0.012 { t / 0.012 } else { ((0.62 - t) / 0.608).max(0.0).powf(2.5) };
                    let g2 = if t < 0.008 { t / 0.008 } else { ((0.22 - t) / 0.212).max(0.0).powf(2.5) };
                    b[pos] += ph1.sin() * g1 * 0.18 + triangle(ph2) * g2 * 0.04;
                }
            }
            b
        }
    };
    soft_limit(&mut out);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_allowlist_rejects_invalid_strings() {
        assert_eq!(SfxKind::parse("paw_slap_l"), Some(SfxKind::PawSlapLeft));
        assert_eq!(SfxKind::parse("meow"), Some(SfxKind::Meow));
        assert_eq!(SfxKind::parse("pomodoro_chime"), Some(SfxKind::PomodoroChime));
        assert_eq!(SfxKind::parse("../../evil"), None);
        assert_eq!(SfxKind::parse(""), None);
        assert_eq!(SfxKind::parse("exec"), None);
    }

    #[test]
    fn all_synths_generate_finite_bounded_samples() {
        let mut rng = Rng(0x1234_5678_9ABC_DEF0);
        let (white, pink) = build_noise_buffers(&mut rng);
        let all = [
            SfxKind::PawSlapLeft,
            SfxKind::PawSlapRight,
            SfxKind::BothSlap,
            SfxKind::KeyTapLeft,
            SfxKind::KeyTapRight,
            SfxKind::DragStep,
            SfxKind::ToyBat,
            SfxKind::ClawSwipe,
            SfxKind::TailWhip,
            SfxKind::HappyChirp,
            SfxKind::PounceWhoosh,
            SfxKind::Meow,
            SfxKind::Purr,
            SfxKind::StretchSigh,
            SfxKind::PomodoroChime,
        ];
        for kind in all {
            let buf = synth_sfx(kind, &mut rng, &white, &pink);
            assert!(!buf.is_empty(), "{kind:?} returned empty buffer");
            for s in buf {
                assert!(s.is_finite() && (-1.0..=1.0).contains(&s), "{kind:?} out of bounds: {s}");
            }
        }
    }

    #[test]
    fn decode_rejects_malformed_audio_cleanly() {
        assert!(decode_custom_bytes(&[]).is_err());
        assert!(decode_custom_bytes(b"not valid audio data").is_err());
    }
}
