class CatSfxEngine {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private customMeow: AudioBuffer | null = null;
  private customPurr: AudioBuffer | null = null;
  private enabled = true;
  private volume = 0.55;
  private lastSwipeAt = 0;

  configure(enabled: boolean, volume: number) {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.gain && this.ctx) {
      this.gain.gain.setTargetAtTime(this.volume * 0.5, this.ctx.currentTime, 0.02);
    }
  }

  private ensureRaw(): AudioContext | null {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      const ctx = new Ctx();
      const gain = ctx.createGain();
      gain.gain.value = this.volume * 0.5;
      gain.connect(ctx.destination);

      const nLen = Math.floor(ctx.sampleRate * 0.5);
      const nb = ctx.createBuffer(1, nLen, ctx.sampleRate);
      const d = nb.getChannelData(0);
      for (let i = 0; i < nLen; i++) d[i] = Math.random() * 2 - 1;

      this.ctx = ctx;
      this.gain = gain;
      this.noise = nb;
    }
    return this.ctx;
  }

  private ensure(): AudioContext | null {
    if (!this.enabled || this.volume <= 0.01) return null;
    const ctx = this.ensureRaw();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        // Auto-unlocks on first gesture/interaction
      });
    }
    return ctx;
  }

  async setCustomBuffer(kind: 'meow' | 'purr', bytes: Uint8Array | null) {
    if (!bytes || bytes.length === 0) {
      if (kind === 'meow') this.customMeow = null;
      else this.customPurr = null;
      return;
    }
    const ctx = this.ensureRaw();
    if (!ctx) return;
    try {
      const copy = bytes.slice().buffer;
      const decoded = await ctx.decodeAudioData(copy);
      if (kind === 'meow') this.customMeow = decoded;
      else this.customPurr = decoded;
    } catch (err) {
      console.error(`[CatSfx] Failed decoding custom ${kind} audio:`, err);
      if (kind === 'meow') this.customMeow = null;
      else this.customPurr = null;
    }
  }

  private playBuffer(buf: AudioBuffer, rate = 1.0): boolean {
    const ctx = this.ensure();
    if (!ctx || !this.gain) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    src.connect(this.gain);
    src.start(ctx.currentTime);
    return true;
  }

  pawSlap(isRight = false) {
    const ctx = this.ensure();
    if (!ctx || !this.gain || !this.noise) return;
    const t = ctx.currentTime;

    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isRight ? 2600 : 2100, t);
    bp.frequency.exponentialRampToValueAtTime(650, t + 0.065);
    bp.Q.value = 1.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(0.45, t + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    n.connect(bp).connect(ng).connect(this.gain);
    n.start(t);
    n.stop(t + 0.08);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isRight ? 460 : 390, t);
    osc.frequency.exponentialRampToValueAtTime(isRight ? 115 : 92, t + 0.11);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(0.36, t + 0.004);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.125);
    osc.connect(og).connect(this.gain);
    osc.start(t);
    osc.stop(t + 0.135);
  }

  bothSlap() {
    const ctx = this.ensure();
    if (!ctx || !this.gain || !this.noise) return;
    const t = ctx.currentTime;

    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1750, t);
    bp.frequency.exponentialRampToValueAtTime(340, t + 0.11);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(0.55, t + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    n.connect(bp).connect(ng).connect(this.gain);
    n.start(t);
    n.stop(t + 0.13);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, t);
    osc.frequency.exponentialRampToValueAtTime(64, t + 0.15);
    og.gain.setValueAtTime(0.45, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.165);
    osc.connect(og).connect(this.gain);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  toyBat() {
    const now = performance.now();
    if (now - this.lastSwipeAt < 140) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain) return;
    this.lastSwipeAt = now;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(540, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.075);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
    osc.connect(g).connect(this.gain);
    osc.start(t);
    osc.stop(t + 0.095);
  }

  clawSwipe() {
    const now = performance.now();
    if (now - this.lastSwipeAt < 120) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain || !this.noise) return;
    this.lastSwipeAt = now;
    const t = ctx.currentTime;
    [0, 0.055].forEach((off, i) => {
      const st = t + off;
      const n = ctx.createBufferSource();
      n.buffer = this.noise!;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(i === 0 ? 3200 : 2700, st);
      bp.frequency.exponentialRampToValueAtTime(1100, st + 0.075);
      bp.Q.value = 3.0;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(0.24, st + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.08);
      n.connect(bp).connect(g).connect(this.gain!);
      n.start(st);
      n.stop(st + 0.09);
    });
  }

  tailWhip() {
    const now = performance.now();
    if (now - this.lastSwipeAt < 120) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain || !this.noise) return;
    this.lastSwipeAt = now;
    const t = ctx.currentTime;
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, t);
    bp.frequency.exponentialRampToValueAtTime(2400, t + 0.09);
    bp.frequency.exponentialRampToValueAtTime(900, t + 0.16);
    bp.Q.value = 2.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.035);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    n.connect(bp).connect(g).connect(this.gain);
    n.start(t);
    n.stop(t + 0.18);
  }

  meow() {
    const now = performance.now();
    if (now - this.lastSwipeAt < 180) return;
    this.lastSwipeAt = now;
    if (this.customMeow && this.playBuffer(this.customMeow, 1.0)) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const bp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(600, t);
    osc.frequency.exponentialRampToValueAtTime(990, t + 0.08);
    osc.frequency.exponentialRampToValueAtTime(750, t + 0.24);
    osc.frequency.exponentialRampToValueAtTime(630, t + 0.34);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1150, t);
    bp.frequency.exponentialRampToValueAtTime(1900, t + 0.12);
    bp.frequency.exponentialRampToValueAtTime(960, t + 0.32);
    bp.Q.value = 2.5;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.22);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    osc.connect(bp).connect(g).connect(this.gain);
    osc.start(t);
    osc.stop(t + 0.38);
  }

  purr() {
    const now = performance.now();
    if (now - this.lastSwipeAt < 300) return;
    this.lastSwipeAt = now;
    if (this.customPurr && this.playBuffer(this.customPurr, 1.0)) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoG = ctx.createGain();
    const g = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(52, t);
    lfo.frequency.value = 24;
    lfoG.gain.value = 0.09;
    lfo.connect(lfoG).connect(g.gain);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 210;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.14, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    osc.connect(lp).connect(g).connect(this.gain);
    lfo.start(t);
    osc.start(t);
    lfo.stop(t + 0.56);
    osc.stop(t + 0.56);
  }

  pomodoroChime() {
    const ctx = this.ensure();
    if (!ctx || !this.gain) return;
    const t = ctx.currentTime;
    [523.25, 659.25].forEach((freq, idx) => {
      const st = t + idx * 0.14;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(0.18, st + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.55);
      osc.connect(g).connect(this.gain!);
      osc.start(st);
      osc.stop(st + 0.58);
    });
  }
}

export const catSfx = new CatSfxEngine();
