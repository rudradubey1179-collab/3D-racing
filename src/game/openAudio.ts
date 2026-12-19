import type { CarSpec } from './carRoster';

export class OpenWorldAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;
  private gravelGain: GainNode | null = null;
  private boostGain: GainNode | null = null;
  private windGain: GainNode | null = null;

  private baseHz = 62;
  private harmonic = 2.0;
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
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.4;
      master.connect(ctx.destination);
      this.masterGain = master;

      const eFilter = ctx.createBiquadFilter();
      eFilter.type = 'lowpass';
      eFilter.frequency.value = 340;
      eFilter.Q.value = 2.2;
      const eGain = ctx.createGain();
      eGain.gain.value = 0;

      const o1 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.value = this.baseHz;
      const o2 = ctx.createOscillator();
      o2.type = 'triangle';
      o2.frequency.value = this.baseHz * this.harmonic;

      o1.connect(eFilter);
      o2.connect(eFilter);
      eFilter.connect(eGain);
      eGain.connect(master);
      o1.start();
      o2.start();

      this.engineOsc1 = o1;
      this.engineOsc2 = o2;
      this.engineFilter = eFilter;
      this.engineGain = eGain;

      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      const makeNoiseChannel = (freq: number, q: number): GainNode => {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const flt = ctx.createBiquadFilter();
        flt.type = 'bandpass';
        flt.frequency.value = freq;
        flt.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(flt);
        flt.connect(g);
        g.connect(master);
        src.start();
        return g;
      };

      this.screechGain = makeNoiseChannel(1450, 6.2);
      this.gravelGain = makeNoiseChannel(520, 1.4);
      this.boostGain = makeNoiseChannel(960, 1.7);
      this.windGain = makeNoiseChannel(380, 0.7);
      this.initialized = true;
    } catch {
      // stay quiet if blocked
    }
  }

  setCarVoice(spec: CarSpec): void {
    this.baseHz = spec.engineBaseHz;
    this.harmonic = spec.engineHarmonic;
    if (this.engineOsc1) this.engineOsc1.type = spec.engineType;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.4, this.ctx.currentTime, 0.04);
    }
    return this.muted;
  }

  update(
    active: boolean,
    speedKmh: number,
    rpmNorm: number,
    drifting: boolean,
    offRoad: boolean,
    boosting: boolean,
  ): void {
    if (!this.initialized || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (!active) {
      this.engineGain?.gain.setTargetAtTime(0, t, 0.08);
      this.screechGain?.gain.setTargetAtTime(0, t, 0.06);
      this.gravelGain?.gain.setTargetAtTime(0, t, 0.06);
      this.boostGain?.gain.setTargetAtTime(0, t, 0.06);
      this.windGain?.gain.setTargetAtTime(0, t, 0.08);
      return;
    }

    const freq = this.baseHz + rpmNorm * (this.baseHz * 2.5) + (boosting ? 22 : 0);
    this.engineOsc1?.frequency.setTargetAtTime(freq, t, 0.04);
    this.engineOsc2?.frequency.setTargetAtTime(freq * this.harmonic, t, 0.04);
    this.engineFilter?.frequency.setTargetAtTime(280 + rpmNorm * 1100 + (boosting ? 380 : 0), t, 0.05);
    this.engineGain?.gain.setTargetAtTime(0.08 + rpmNorm * 0.09, t, 0.06);

    this.screechGain?.gain.setTargetAtTime(drifting && !offRoad ? 0.07 : 0, t, 0.05);
    this.gravelGain?.gain.setTargetAtTime(offRoad && speedKmh > 12 ? Math.min(0.09, speedKmh / 1600) : 0, t, 0.06);
    this.boostGain?.gain.setTargetAtTime(boosting ? 0.12 : 0, t, 0.05);
    this.windGain?.gain.setTargetAtTime(Math.max(0, Math.min(0.08, (speedKmh - 80) / 2200)), t, 0.08);
  }

  playTone(freq: number, dur = 0.18, vol = 0.18): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  playImpact(intensity: number): void {
    if (!this.initialized || !this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.14);
    g.gain.setValueAtTime(0.28 * Math.min(1, intensity), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.18);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
