export class RacingAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private boostGain: GainNode | null = null;
  private muted = false;
  private initialized = false;

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.42;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Engine harmonic synth (dual detuned sawtooth/triangle through warm lowpass)
      const eFilter = ctx.createBiquadFilter();
      eFilter.type = 'lowpass';
      eFilter.frequency.value = 320;
      eFilter.Q.value = 2.4;

      const eGain = ctx.createGain();
      eGain.gain.value = 0.0;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 58;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 116;

      osc1.connect(eFilter);
      osc2.connect(eFilter);
      eFilter.connect(eGain);
      eGain.connect(master);
      osc1.start();
      osc2.start();

      this.engineOsc1 = osc1;
      this.engineOsc2 = osc2;
      this.engineFilter = eFilter;
      this.engineGain = eGain;

      // Reusable white noise buffer for tire screech, wind rush, and boost whoosh
      const sampleRate = ctx.sampleRate;
      const noiseLen = sampleRate * 2;
      const buffer = ctx.createBuffer(1, noiseLen, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Tire screech bandpass noise
      const sSrc = ctx.createBufferSource();
      sSrc.buffer = buffer;
      sSrc.loop = true;
      const sFilter = ctx.createBiquadFilter();
      sFilter.type = 'bandpass';
      sFilter.frequency.value = 1480;
      sFilter.Q.value = 6.5;
      const sGain = ctx.createGain();
      sGain.gain.value = 0;
      sSrc.connect(sFilter);
      sFilter.connect(sGain);
      sGain.connect(master);
      sSrc.start();
      this.screechFilter = sFilter;
      this.screechGain = sGain;

      // Wind rush lowpass noise
      const wSrc = ctx.createBufferSource();
      wSrc.buffer = buffer;
      wSrc.loop = true;
      const wFilter = ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.value = 420;
      wFilter.Q.value = 0.7;
      const wGain = ctx.createGain();
      wGain.gain.value = 0;
      wSrc.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(master);
      wSrc.start();
      this.windGain = wGain;

      // Boost jet whoosh
      const bSrc = ctx.createBufferSource();
      bSrc.buffer = buffer;
      bSrc.loop = true;
      const bFilter = ctx.createBiquadFilter();
      bFilter.type = 'bandpass';
      bFilter.frequency.value = 920;
      bFilter.Q.value = 1.6;
      const bGain = ctx.createGain();
      bGain.gain.value = 0;
      bSrc.connect(bFilter);
      bFilter.connect(bGain);
      bGain.connect(master);
      bSrc.start();
      this.boostGain = bGain;

      this.initialized = true;
    } catch {
      // Gracefully stay silent if Web Audio is blocked
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  updateContinuous(
    active: boolean,
    speedKmh: number,
    rpmNorm: number,
    drifting: boolean,
    slipAngle: number,
    boosting: boolean,
  ): void {
    if (!this.initialized || !this.ctx) return;
    const t = this.ctx.currentTime;

    if (!active) {
      this.engineGain?.gain.setTargetAtTime(0, t, 0.08);
      this.screechGain?.gain.setTargetAtTime(0, t, 0.06);
      this.windGain?.gain.setTargetAtTime(0, t, 0.08);
      this.boostGain?.gain.setTargetAtTime(0, t, 0.06);
      return;
    }

    const baseFreq = 52 + rpmNorm * 145 + (boosting ? 26 : 0);
    this.engineOsc1?.frequency.setTargetAtTime(baseFreq, t, 0.04);
    this.engineOsc2?.frequency.setTargetAtTime(baseFreq * 1.995, t, 0.04);
    this.engineFilter?.frequency.setTargetAtTime(280 + rpmNorm * 1150 + (boosting ? 450 : 0), t, 0.05);
    this.engineGain?.gain.setTargetAtTime(0.11 + rpmNorm * 0.11, t, 0.06);

    const screechAmt = drifting ? Math.min(1, slipAngle * 2.1 + 0.25) : 0;
    this.screechGain?.gain.setTargetAtTime(screechAmt * 0.085, t, 0.05);
    this.screechFilter?.frequency.setTargetAtTime(1320 + screechAmt * 380, t, 0.06);

    const windAmt = Math.max(0, Math.min(1, (speedKmh - 70) / 200));
    this.windGain?.gain.setTargetAtTime(windAmt * 0.09, t, 0.08);
    this.boostGain?.gain.setTargetAtTime(boosting ? 0.14 : 0, t, 0.06);
  }

  playCountdownBeep(go: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(go ? 880 : 440, t);
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (go ? 0.42 : 0.22));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + (go ? 0.44 : 0.24));
  }

  playCollision(intensity: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const clamped = Math.max(0.15, Math.min(1, intensity));
    osc.frequency.setValueAtTime(125 * (0.85 + Math.random() * 0.25), t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.16);
    g.gain.setValueAtTime(0.32 * clamped, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  playLapChime(finished: boolean): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const notes = finished ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const start = this.ctx.currentTime + i * 0.085;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.16, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + (finished ? 0.45 : 0.26));
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + (finished ? 0.48 : 0.28));
    });
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
