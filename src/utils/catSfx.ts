class CatSfxEngine {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private comp: DynamicsCompressorNode | null = null;
  private noise: AudioBuffer | null = null;
  private pinkNoise: AudioBuffer | null = null;
  private customMeow: AudioBuffer | null = null;
  private customPurr: AudioBuffer | null = null;
  private enabled = true;
  private volume = 0.55;
  private lastSwipeAt = 0;
  private lastKeyAt = 0;
  private lastStepAt = 0;

  configure(enabled: boolean, volume: number) {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.gain && this.ctx) {
      this.gain.gain.setTargetAtTime(this.volume * 0.55, this.ctx.currentTime, 0.02);
    }
  }

  private ensureRaw(): AudioContext | null {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      const ctx = new Ctx();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.12;

      const gain = ctx.createGain();
      gain.gain.value = this.volume * 0.55;
      gain.connect(comp).connect(ctx.destination);

      const nLen = Math.floor(ctx.sampleRate * 0.6);
      const nb = ctx.createBuffer(1, nLen, ctx.sampleRate);
      const d = nb.getChannelData(0);
      for (let i = 0; i < nLen; i++) d[i] = Math.random() * 2 - 1;

      // Soft pink-ish filtered noise for warmer whooshes, purr & keycap thocks
      const pb = ctx.createBuffer(1, nLen, ctx.sampleRate);
      const pd = pb.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < nLen; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        pd[i] = (b0 + b1 + b2 + white * 0.06) * 1.8;
      }

      this.ctx = ctx;
      this.gain = gain;
      this.comp = comp;
      this.noise = nb;
      this.pinkNoise = pb;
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

  private jit(pct = 0.08): number {
    return 1 + (Math.random() * 2 - 1) * pct;
  }

  private playPadHit(t: number, isRight: boolean, amp = 1.0) {
    if (!this.ctx || !this.gain || !this.noise) return;
    const ctx = this.ctx;
    const j = this.jit(0.08);

    // 1. Soft tactile desk pat / crisp transient
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((isRight ? 2700 : 2200) * j, t);
    bp.frequency.exponentialRampToValueAtTime(580 * j, t + 0.06);
    bp.Q.value = 1.6;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(0.38 * amp, t + 0.003);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.068);
    n.connect(bp).connect(ng).connect(this.gain);
    n.start(t);
    n.stop(t + 0.075);

    // 2. Cute squishy paw-pad body thump
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime((isRight ? 330 : 285) * j, t);
    osc.frequency.exponentialRampToValueAtTime((isRight ? 92 : 76) * j, t + 0.105);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(0.42 * amp, t + 0.004);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.118);
    osc.connect(og).connect(this.gain);
    osc.start(t);
    osc.stop(t + 0.125);

    // 3. Subtle cartoon pop harmonic
    const pop = ctx.createOscillator();
    const pg = ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime((isRight ? 740 : 650) * j, t);
    pop.frequency.exponentialRampToValueAtTime(240, t + 0.045);
    pg.gain.setValueAtTime(0.0001, t);
    pg.gain.linearRampToValueAtTime(0.11 * amp, t + 0.002);
    pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    pop.connect(pg).connect(this.gain);
    pop.start(t);
    pop.stop(t + 0.055);
  }

  pawSlap(isRight = false) {
    const ctx = this.ensure();
    if (!ctx) return;
    this.playPadHit(ctx.currentTime, isRight, 1.0);
  }

  bothSlap() {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.playPadHit(t, false, 0.92);
    this.playPadHit(t + 0.022, true, 0.92);
  }

  /** Soft mechanical PBT keycap thock when tapping the 3D mini keyboard */
  keyTap(side = -1) {
    const now = performance.now();
    if (now - this.lastKeyAt < 75) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain || !this.pinkNoise) return;
    this.lastKeyAt = now;
    const t = ctx.currentTime;
    const j = this.jit(0.1);

    const n = ctx.createBufferSource();
    n.buffer = this.pinkNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((side > 0 ? 1850 : 1550) * j, t);
    bp.Q.value = 2.4;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(0.24, t + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.036);
    n.connect(bp).connect(ng).connect(this.gain);
    n.start(t);
    n.stop(t + 0.042);

    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime((side > 0 ? 410 : 350) * j, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.032);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(0.14, t + 0.002);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.036);
    osc.connect(og).connect(this.gain);
    osc.start(t);
    osc.stop(t + 0.04);
  }

  /** Tiny soft shuffling pad step synced to hind legs walking during drag */
  dragStep() {
    const now = performance.now();
    if (now - this.lastStepAt < 185) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain || !this.pinkNoise) return;
    this.lastStepAt = now;
    const t = ctx.currentTime;
    const j = this.jit(0.12);

    const n = ctx.createBufferSource();
    n.buffer = this.pinkNoise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(980 * j, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.052);
    n.connect(lp).connect(g).connect(this.gain);
    n.start(t);
    n.stop(t + 0.06);
  }

  toyBat() {
    const now = performance.now();
    if (now - this.lastSwipeAt < 140) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain) return;
    this.lastSwipeAt = now;
    const t = ctx.currentTime;
    const j = this.jit(0.09);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(590 * j, t);
    osc.frequency.exponentialRampToValueAtTime(240 * j, t + 0.07);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.004);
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
    [0, 0.05].forEach((off, i) => {
      const st = t + off;
      const n = ctx.createBufferSource();
      n.buffer = this.noise!;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(i === 0 ? 3300 : 2750, st);
      bp.frequency.exponentialRampToValueAtTime(1050, st + 0.072);
      bp.Q.value = 3.0;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(0.22, st + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.08);
      n.connect(bp).connect(g).connect(this.gain!);
      n.start(st);
      n.stop(st + 0.09);
    });
  }

  tailWhip() {
    const now = performance.now();
    if (now - this.lastSwipeAt < 115) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain || !this.pinkNoise) return;
    this.lastSwipeAt = now;
    const t = ctx.currentTime;
    const j = this.jit(0.07);

    const n = ctx.createBufferSource();
    n.buffer = this.pinkNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420 * j, t);
    bp.frequency.exponentialRampToValueAtTime(2150 * j, t + 0.085);
    bp.frequency.exponentialRampToValueAtTime(680 * j, t + 0.17);
    bp.Q.value = 2.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.36, t + 0.032);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    n.connect(bp).connect(g).connect(this.gain);
    n.start(t);
    n.stop(t + 0.19);
  }

  /** Playful cat trill / "brrrp!" chirp */
  happyChirp() {
    const now = performance.now();
    if (now - this.lastSwipeAt < 220) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain) return;
    this.lastSwipeAt = now;
    const t = ctx.currentTime;
    const j = this.jit(0.06);

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoG = ctx.createGain();
    const bp = ctx.createBiquadFilter();
    const g = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(480 * j, t);
    osc.frequency.exponentialRampToValueAtTime(980 * j, t + 0.17);
    lfo.frequency.value = 28;
    lfoG.gain.value = 34;
    lfo.connect(lfoG).connect(osc.frequency);

    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1250, t);
    bp.frequency.exponentialRampToValueAtTime(2100, t + 0.16);
    bp.Q.value = 1.8;

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.19);

    osc.connect(bp).connect(g).connect(this.gain);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + 0.21);
    lfo.stop(t + 0.21);
  }

  /** Rising swoosh + soft pad landing for pounce */
  pounceWhoosh() {
    const ctx = this.ensure();
    if (!ctx || !this.gain || !this.pinkNoise) return;
    const t = ctx.currentTime;

    const n = ctx.createBufferSource();
    n.buffer = this.pinkNoise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, t);
    bp.frequency.exponentialRampToValueAtTime(2600, t + 0.14);
    bp.Q.value = 1.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.045);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    n.connect(bp).connect(g).connect(this.gain);
    n.start(t);
    n.stop(t + 0.18);

    this.playPadHit(t + 0.18, false, 0.85);
    this.playPadHit(t + 0.20, true, 0.85);
  }

  /** Warm dual-formant cat meow with soft vibrato */
  meow() {
    const now = performance.now();
    if (now - this.lastSwipeAt < 180) return;
    this.lastSwipeAt = now;
    if (this.customMeow && this.playBuffer(this.customMeow, 1.0)) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain) return;
    const t = ctx.currentTime;
    const j = this.jit(0.06);

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const mix = ctx.createGain();
    const vib = ctx.createOscillator();
    const vibG = ctx.createGain();
    const f1 = ctx.createBiquadFilter();
    const f2 = ctx.createBiquadFilter();
    const fg1 = ctx.createGain();
    const fg2 = ctx.createGain();
    const env = ctx.createGain();

    osc1.type = 'sawtooth';
    osc2.type = 'triangle';
    const setPitch = (o: OscillatorNode, mult: number) => {
      o.frequency.setValueAtTime(540 * mult * j, t);
      o.frequency.exponentialRampToValueAtTime(920 * mult * j, t + 0.085);
      o.frequency.exponentialRampToValueAtTime(790 * mult * j, t + 0.22);
      o.frequency.exponentialRampToValueAtTime(560 * mult * j, t + 0.36);
    };
    setPitch(osc1, 1.0);
    setPitch(osc2, 2.0);
    mix.gain.value = 0.5;

    vib.frequency.value = 6.2;
    vibG.gain.value = 11;
    vib.connect(vibG).connect(osc1.frequency);

    // Formant 1 (e -> a -> o glide)
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(980, t);
    f1.frequency.exponentialRampToValueAtTime(1650, t + 0.11);
    f1.frequency.exponentialRampToValueAtTime(840, t + 0.35);
    f1.Q.value = 2.8;
    fg1.gain.value = 0.65;

    // Formant 2 (brightness sheen)
    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(2150, t);
    f2.frequency.exponentialRampToValueAtTime(2750, t + 0.12);
    f2.frequency.exponentialRampToValueAtTime(1500, t + 0.35);
    f2.Q.value = 3.2;
    fg2.gain.value = 0.35;

    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.34, t + 0.045);
    env.gain.exponentialRampToValueAtTime(0.22, t + 0.23);
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.39);

    osc1.connect(mix);
    osc2.connect(mix);
    mix.connect(f1).connect(fg1).connect(env);
    mix.connect(f2).connect(fg2).connect(env);
    env.connect(this.gain);

    osc1.start(t);
    osc2.start(t);
    vib.start(t);
    osc1.stop(t + 0.41);
    osc2.stop(t + 0.41);
    vib.stop(t + 0.41);
  }

  /** Dual-layer breathing purr rumble */
  purr() {
    const now = performance.now();
    if (now - this.lastSwipeAt < 300) return;
    this.lastSwipeAt = now;
    if (this.customPurr && this.playBuffer(this.customPurr, 1.0)) return;
    const ctx = this.ensure();
    if (!ctx || !this.gain || !this.pinkNoise) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoG = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(48, t);
    osc.frequency.linearRampToValueAtTime(44, t + 0.58);
    lfo.frequency.value = 25;
    lfoG.gain.value = 0.085;
    lfo.connect(lfoG).connect(g.gain);

    lp.type = 'lowpass';
    lp.frequency.value = 195;

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.12);
    g.gain.linearRampToValueAtTime(0.14, t + 0.38);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);

    osc.connect(lp).connect(g).connect(this.gain);
    lfo.start(t);
    osc.start(t);
    lfo.stop(t + 0.64);
    osc.stop(t + 0.64);
  }

  /** Soft gentle stretch chirp before settling down to rest */
  stretchSigh() {
    const ctx = this.ensure();
    if (!ctx || !this.gain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.22);
    osc.frequency.exponentialRampToValueAtTime(360, t + 0.44);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.46);
    osc.connect(g).connect(this.gain);
    osc.start(t);
    osc.stop(t + 0.48);
  }

  /** Warm 3-note kalimba music-box chime */
  pomodoroChime() {
    const ctx = this.ensure();
    if (!ctx || !this.gain) return;
    const t = ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, idx) => {
      const st = t + idx * 0.12;
      const osc = ctx.createOscillator();
      const over = ctx.createOscillator();
      const g = ctx.createGain();
      const og = ctx.createGain();
      osc.type = 'sine';
      over.type = 'triangle';
      osc.frequency.value = freq;
      over.frequency.value = freq * 2;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.linearRampToValueAtTime(0.18, st + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.62);
      og.gain.setValueAtTime(0.0001, st);
      og.gain.linearRampToValueAtTime(0.04, st + 0.008);
      og.gain.exponentialRampToValueAtTime(0.0001, st + 0.22);
      osc.connect(g).connect(this.gain!);
      over.connect(og).connect(this.gain!);
      osc.start(st);
      over.start(st);
      osc.stop(st + 0.65);
      over.stop(st + 0.25);
    });
  }

  dispose() {
    void this.comp;
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.gain = null;
      this.comp = null;
    }
  }
}

export const catSfx = new CatSfxEngine();
