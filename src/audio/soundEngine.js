/**
 * Zero-dependency Web Audio API procedural sound engine.
 * Synthesizes RPM-linked car engine, tire drift screech, police siren,
 * dual-tone horn, crash thuds, nitro boost, and crisp UI chimes.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.initialized = false;
    this.sirenActive = false;
    this.sirenTime = 0;
  }

  init() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.42;
    this.master.connect(this.ctx.destination);

    // 1. Engine Synthesizer (warm dual oscillator + lowpass filter)
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;
    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 260;

    this.engOsc1 = this.ctx.createOscillator();
    this.engOsc1.type = 'sawtooth';
    this.engOsc1.frequency.value = 52;

    this.engOsc2 = this.ctx.createOscillator();
    this.engOsc2.type = 'triangle';
    this.engOsc2.frequency.value = 104;

    this.engOsc1.connect(this.engineFilter);
    this.engOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engOsc1.start();
    this.engOsc2.start();

    // 2. Tire Drift Screech (bandpass filtered white noise)
    const bufSize = this.ctx.sampleRate * 1.5;
    const noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) data[i] = Math.random() * 2 - 1;

    this.screechSrc = this.ctx.createBufferSource();
    this.screechSrc.buffer = noiseBuf;
    this.screechSrc.loop = true;

    this.screechFilter = this.ctx.createBiquadFilter();
    this.screechFilter.type = 'bandpass';
    this.screechFilter.frequency.value = 1450;
    this.screechFilter.Q.value = 6.5;

    this.screechGain = this.ctx.createGain();
    this.screechGain.gain.value = 0.0;

    this.screechSrc.connect(this.screechFilter);
    this.screechFilter.connect(this.screechGain);
    this.screechGain.connect(this.master);
    this.screechSrc.start();

    // 3. Police Siren Synthesizer
    this.sirenOsc = this.ctx.createOscillator();
    this.sirenOsc.type = 'triangle';
    this.sirenOsc.frequency.value = 660;
    this.sirenGain = this.ctx.createGain();
    this.sirenGain.gain.value = 0.0;
    this.sirenOsc.connect(this.sirenGain);
    this.sirenGain.connect(this.master);
    this.sirenOsc.start();

    this.initialized = true;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.04);
    }
  }

  updateContinuous(dt, vehicle, policeSirenNearby) {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (vehicle) {
      const speedRatio = Math.min(1.2, Math.abs(vehicle.speed) / vehicle.spec.maxSpeed);
      const baseFreq = vehicle.type === 'supercar' ? 68 : 48;
      const freq = baseFreq + speedRatio * (vehicle.type === 'supercar' ? 145 : 85);

      this.engOsc1.frequency.setTargetAtTime(freq, now, 0.06);
      this.engOsc2.frequency.setTargetAtTime(freq * 1.99, now, 0.06);
      this.engineFilter.frequency.setTargetAtTime(220 + speedRatio * 780, now, 0.08);
      this.engineGain.gain.setTargetAtTime(0.11 + speedRatio * 0.14, now, 0.08);

      const targetScreech = vehicle.isDrifting ? 0.12 : 0.0;
      this.screechGain.gain.setTargetAtTime(targetScreech, now, 0.06);
    } else {
      this.engineGain.gain.setTargetAtTime(0.0, now, 0.12);
      this.screechGain.gain.setTargetAtTime(0.0, now, 0.06);
    }

    const sirenOn = (vehicle && vehicle.sirenOn) || policeSirenNearby;
    if (sirenOn) {
      this.sirenTime += dt * 2.4;
      const wail = 660 + Math.sin(this.sirenTime * Math.PI) * 240;
      this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.04);
      this.sirenGain.gain.setTargetAtTime(0.075, now, 0.08);
    } else {
      this.sirenGain.gain.setTargetAtTime(0.0, now, 0.08);
    }
  }

  playHorn() {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    g.connect(this.master);

    [392, 493.88].forEach((f) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      const flt = this.ctx.createBiquadFilter();
      flt.type = 'lowpass';
      flt.frequency.value = 1100;
      osc.connect(flt);
      flt.connect(g);
      osc.start(now);
      osc.stop(now + 0.36);
    });
  }

  playImpact(strength = 12) {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.32, strength * 0.015);
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.22);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playChime(high = false) {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = high ? [587.3, 880, 1174.6] : [523.25, 659.25];
    notes.forEach((n, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = n;
      const g = this.ctx.createGain();
      const t0 = now + idx * 0.065;
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.14, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + 0.3);
    });
  }

  playFootstep(sprinting) {
    if (!this.initialized || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(sprinting ? 140 : 110, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.06);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(sprinting ? 0.07 : 0.04, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.07);
  }
}
