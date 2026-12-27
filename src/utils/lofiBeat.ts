/**
 * Tiny zero-asset Web Audio Lo-Fi Beat synthesizer (92 BPM) for testing
 * KittyCursor's Music Beat Bounce right inside the Web Playground!
 * Outputs real audio + exposes a live 0..1 peak value + 6 mini EQ bar levels.
 */
export interface LofiBeatFrame {
  peak: number;
  bars: number[];
}

export class LofiBeatPlayer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private dataArr: Uint8Array<ArrayBuffer> | null = null;
  private timer: number | null = null;
  private step = 0;
  private playing = false;

  readonly isPlaying = () => this.playing;

  private ensure() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const master = ctx.createGain();
      master.gain.value = 0.28;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.65;
      master.connect(analyser).connect(ctx.destination);

      const nLen = Math.floor(ctx.sampleRate * 0.25);
      const nb = ctx.createBuffer(1, nLen, ctx.sampleRate);
      const d = nb.getChannelData(0);
      for (let i = 0; i < nLen; i++) d[i] = Math.random() * 2 - 1;

      this.ctx = ctx;
      this.masterGain = master;
      this.analyser = analyser;
      this.noiseBuf = nb;
      this.dataArr = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private playKick(t: number) {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(1.0, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(g).connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  private playSnare(t: number) {
    if (!this.ctx || !this.masterGain || !this.noiseBuf) return;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1650;
    bp.Q.value = 1.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.55, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    n.connect(bp).connect(g).connect(this.masterGain);
    n.start(t);
    n.stop(t + 0.16);
  }

  private playHat(t: number, accent: boolean) {
    if (!this.ctx || !this.masterGain || !this.noiseBuf) return;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(accent ? 0.18 : 0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    n.connect(hp).connect(g).connect(this.masterGain);
    n.start(t);
    n.stop(t + 0.05);
  }

  private playChord(t: number, freqs: number[]) {
    if (!this.ctx || !this.masterGain) return;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1150;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.15);
    lp.connect(g).connect(this.masterGain);
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = f;
      osc.connect(lp);
      osc.start(t);
      osc.stop(t + 1.2);
    }
  }

  start() {
    if (this.playing) return;
    this.ensure();
    this.playing = true;
    this.step = 0;
    const chords = [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 392.0],  // G6
    ];
    const stepMs = 163; // ~92 BPM 16th-pair feel (8th notes)
    const tick = () => {
      if (!this.playing || !this.ctx) return;
      const t = this.ctx.currentTime + 0.015;
      const s = this.step % 8;
      if (s === 0 || s === 5) this.playKick(t);
      if (s === 2 || s === 6) this.playSnare(t);
      this.playHat(t, s % 2 === 0);
      if (s === 0) {
        this.playChord(t, chords[Math.floor(this.step / 8) % chords.length]);
      }
      this.step++;
    };
    tick();
    this.timer = window.setInterval(tick, stepMs);
  }

  stop() {
    this.playing = false;
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  sample(): LofiBeatFrame {
    if (!this.playing || !this.analyser || !this.dataArr) {
      return { peak: 0, bars: [0, 0, 0, 0, 0, 0] };
    }
    this.analyser.getByteFrequencyData(this.dataArr);
    let maxLow = 0;
    for (let i = 0; i < 16; i++) {
      if (this.dataArr[i] > maxLow) maxLow = this.dataArr[i];
    }
    const bars: number[] = [];
    for (let b = 0; b < 6; b++) {
      const idx = Math.min(this.dataArr.length - 1, b * 3 + 1);
      bars.push(Math.min(1, this.dataArr[idx] / 210));
    }
    return { peak: Math.min(1, (maxLow / 220) * 1.15), bars };
  }

  dispose() {
    this.stop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.analyser = null;
      this.masterGain = null;
    }
  }
}
