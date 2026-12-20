// LOOPLIGHT audio: every sound synthesized with WebAudio, no files.
// Engine and wind follow the throttle; a closed loop plays a harp arpeggio
// that climbs a step with each chained combo.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineGain = null;
    this.engineOsc = null;
    this.windGain = null;
  }

  // Browsers only start audio after a gesture; called on first input.
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    this.master.connect(ctx.destination);

    // Propeller engine: two detuned saws through a lowpass, gain by throttle.
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 82;
    const engineSub = ctx.createOscillator();
    engineSub.type = 'triangle';
    engineSub.frequency.value = 41;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    this.engineOsc.connect(engineFilter);
    engineSub.connect(engineFilter);
    engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();
    engineSub.start();
    this.engineSub = engineSub;

    // Wind: filtered noise, gain by airspeed.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = noise;
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noise;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 640;
    windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.0;
    windSrc.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    windSrc.start();
  }

  setEngine(throttle, speedKt) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 62 + throttle * 74;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.12);
    this.engineSub.frequency.setTargetAtTime(rpm / 2, t, 0.12);
    this.engineGain.gain.setTargetAtTime(0.028 + throttle * 0.05, t, 0.15);
    this.windGain.gain.setTargetAtTime(Math.min(0.09, speedKt / 2600), t, 0.2);
  }

  tone(freq, at, dur, type = 'sine', gain = 0.16) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  // Closed loop: pentatonic harp sweep, one step higher per combo chain,
  // with a soft bell on top scaled by how many stars were harvested.
  loopClosed(combo, harvested) {
    if (!this.ctx) return;
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51];
    const base = Math.min(combo, 4);
    const now = this.ctx.currentTime;
    const notes = Math.min(4 + Math.floor(harvested / 3), 8);
    for (let i = 0; i < notes; i++) {
      this.tone(scale[Math.min(base + i, scale.length - 1)], now + i * 0.055, 0.55, 'triangle', 0.15);
    }
    this.tone(scale[Math.min(base + 4, scale.length - 1)] * 2, now + notes * 0.055, 0.8, 'sine', 0.07);
  }

  ribbonSnap() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.tone(196, now, 0.28, 'sawtooth', 0.1);
    this.tone(147, now + 0.05, 0.34, 'sawtooth', 0.09);
  }

  thunder() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(320, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(60, ctx.currentTime + 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.32, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 1.0);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start();
    src.stop(ctx.currentTime + 1.05);
  }

  warning() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.tone(880, now, 0.12, 'square', 0.045);
    this.tone(880, now + 0.17, 0.12, 'square', 0.045);
  }

  touchdown(grade) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (grade === 'greaser' || grade === 'firm') {
      this.tone(392, now, 0.4, 'triangle', 0.14);
      this.tone(523.25, now + 0.12, 0.55, 'triangle', 0.14);
      this.tone(659.25, now + 0.24, 0.8, 'triangle', 0.13);
    } else {
      this.thunder();
      this.tone(110, now, 0.6, 'sawtooth', 0.12);
    }
  }

  uiClick() {
    if (!this.ctx) return;
    this.tone(740, this.ctx.currentTime, 0.09, 'triangle', 0.08);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.05);
    }
    return this.muted;
  }
}
