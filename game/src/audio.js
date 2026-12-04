// Far Signal — all sound is synthesised with Web Audio. No audio files,
// no network: every sound is built from oscillators and noise buffers
// at run time. Audio starts only after the player's first gesture
// (browsers block autoplay), and the mute toggle is a plain flag.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.droneNodes = null;
    this.muted = false;
    this.signalTimer = 0;
  }

  // Call from a user gesture (click / key press). Safe to call twice.
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.5;
    this.master.connect(this.ctx.destination);
    this.startDrone();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.05);
    }
  }

  // A low ambient drone: two detuned sine waves plus a slow LFO on a
  // low-pass filter. Runs for the whole session once audio starts.
  startDrone() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0.05;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 220;
    const oscA = ctx.createOscillator();
    oscA.type = 'sine';
    oscA.frequency.value = 55;
    const oscB = ctx.createOscillator();
    oscB.type = 'sine';
    oscB.frequency.value = 55.7;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 90;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    oscA.start();
    oscB.start();
    lfo.start();
    this.droneNodes = { oscA, oscB, lfo, gain };
  }

  // Short blip. `freq` in Hz, `dur` in seconds, `type` the wave shape.
  blip(freq, dur, type, volume) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.value = volume || 0.15;
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  // Thruster hiss: filtered white noise for `dur` seconds.
  thrust(dur) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.8;
    const gain = ctx.createGain();
    gain.gain.value = 0.12;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
  }

  // The signal pulse: a soft two-note ping. Called by the game loop
  // with the current signal strength (0..1); stronger signal means a
  // faster, clearer pulse.
  signalPulse(strength) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.signalTimer < 0.35) return;
    this.signalTimer = now;
    const interval = 1.6 - strength * 1.1;
    if (now - (this.lastPulse || 0) < interval) return;
    this.lastPulse = now;
    this.blip(880 + strength * 220, 0.35, 'sine', 0.08);
    setTimeout(() => this.blip(1320 + strength * 220, 0.3, 'sine', 0.05), 140);
  }

  scanTick(progress) {
    // Rising tick as a scan fills up.
    this.blip(520 + progress * 480, 0.08, 'triangle', 0.07);
  }

  discovery() {
    this.blip(523, 0.18, 'sine', 0.16);
    setTimeout(() => this.blip(784, 0.22, 'sine', 0.16), 110);
    setTimeout(() => this.blip(1046, 0.3, 'sine', 0.14), 230);
  }

  jump() {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(920, ctx.currentTime + 0.5);
    const gain = ctx.createGain();
    gain.gain.value = 0.1;
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start();
    osc.stop(ctx.currentTime + 0.6);
  }

  damage() {
    this.blip(110, 0.25, 'sawtooth', 0.2);
  }
}
