/* ============================================================
   audio.js — fully synthesized sound (global: AudioEngine)
   No external files. WebAudio. Engine note tracks RPM.
   ============================================================ */
(function (global) {
  'use strict';

  function AudioEngine() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
    this.started = false;
    this._engine = null; // {oscA, oscB, gain, filter}
    this._driftNode = null;
    this._enginePending = null;   // engine pair still fading out
    this._engineStopTimer = null; // its pending stop timer
  }

  AudioEngine.prototype.init = function () {
    if (this.ctx) return;
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(this.ctx.destination);
  };

  // call from a user gesture (start button) to satisfy autoplay policy
  AudioEngine.prototype.resume = function () {
    this.init();
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  };

  AudioEngine.prototype.setMuted = function (m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.9;
  };
  AudioEngine.prototype.toggleMute = function () { this.setMuted(!this.muted); return this.muted; };

  AudioEngine.prototype._now = function () { return this.ctx ? this.ctx.currentTime : 0; };

  // ---- continuous engine ----
  AudioEngine.prototype.startEngine = function () {
    if (!this.ctx) return;
    // flush a still-fading engine pair from a just-stopped race so a fast
    // restart doesn't stack a second detuned oscillator pair on top
    if (this._engineStopTimer) {
      clearTimeout(this._engineStopTimer); this._engineStopTimer = null;
      const old = this._enginePending; this._enginePending = null;
      if (old) { try { old.oscA.stop(); old.oscB.stop(); old.gain.disconnect(); } catch (x) {} }
    }
    if (this._engine) return;
    const ctx = this.ctx;
    const oscA = ctx.createOscillator(); oscA.type = 'sawtooth';
    const oscB = ctx.createOscillator(); oscB.type = 'square';
    oscB.detune.value = -1200; // an octave below for body
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 900; filter.Q.value = 6;
    const gain = ctx.createGain(); gain.gain.value = 0.0;
    oscA.connect(filter); oscB.connect(filter);
    filter.connect(gain); gain.connect(this.master);
    oscA.start(); oscB.start();
    this._engine = { oscA, oscB, gain, filter };
  };

  // rpm01 in [0,1]; load 0..1 (throttle); inAir bool
  AudioEngine.prototype.updateEngine = function (rpm01, load, onGround) {
    if (!this._engine || !this.ctx) return;
    const t = this._now();
    const base = 55 + rpm01 * 240;               // fundamental Hz
    this._engine.oscA.frequency.setTargetAtTime(base, t, 0.04);
    this._engine.oscB.frequency.setTargetAtTime(base * 0.5, t, 0.04);
    const cutoff = 500 + rpm01 * 2600 + load * 600;
    this._engine.filter.frequency.setTargetAtTime(cutoff, t, 0.05);
    const vol = (onGround ? 0.16 : 0.10) + rpm01 * 0.12 + load * 0.05;
    this._engine.gain.gain.setTargetAtTime(vol, t, 0.06);
  };

  AudioEngine.prototype.stopEngine = function () {
    if (!this._engine) return;
    const t = this._now();
    this._engine.gain.gain.setTargetAtTime(0, t, 0.1);
    const e = this._engine; this._engine = null;
    this._enginePending = e;
    this._engineStopTimer = setTimeout(() => {
      try { e.oscA.stop(); e.oscB.stop(); e.gain.disconnect(); } catch (x) {}
      this._enginePending = null; this._engineStopTimer = null;
    }, 300);
  };

  // ---- drift / skid (noise through bandpass) ----
  AudioEngine.prototype._makeNoise = function () {
    const ctx = this.ctx;
    const len = ctx.sampleRate * 1.2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    return src;
  };

  AudioEngine.prototype.setDrift = function (on, intensity) {
    if (!this.ctx) return;
    if (on && !this._driftNode) {
      const src = this._makeNoise();
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 2.5;
      const g = this.ctx.createGain(); g.gain.value = 0;
      src.connect(bp); bp.connect(g); g.connect(this.master); src.start();
      this._driftNode = { src, bp, g };
    }
    if (this._driftNode) {
      const t = this._now();
      const target = on ? 0.05 + (intensity || 0) * 0.10 : 0;
      this._driftNode.g.gain.setTargetAtTime(target, t, 0.05);
      if (!on) {
        const n = this._driftNode; this._driftNode = null;
        setTimeout(() => { try { n.src.stop(); } catch (x) {} }, 250);
      }
    }
  };

  // ---- one-shot helpers ----
  AudioEngine.prototype._beep = function (freq, dur, type, vol, slideTo) {
    if (!this.ctx || this.muted) return;
    const t = this._now();
    const o = this.ctx.createOscillator(); o.type = type || 'sine';
    const g = this.ctx.createGain();
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.25, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  };

  AudioEngine.prototype.countdownBeep = function (go) {
    if (go) this._beep(880, 0.5, 'square', 0.32, 1320);
    else this._beep(440, 0.18, 'square', 0.26);
  };

  AudioEngine.prototype.boost = function () {
    this._beep(220, 0.45, 'sawtooth', 0.3, 1200);
    this._beep(330, 0.4, 'square', 0.14, 1500);
  };

  AudioEngine.prototype.miniTurbo = function (level) {
    const f = [0, 520, 720, 1040][Utils.clamp(level, 0, 3)] || 600;
    this._beep(f, 0.18, 'square', 0.22, f * 1.5);
  };

  AudioEngine.prototype.itemGet = function () {
    this._beep(660, 0.08, 'square', 0.2);
    setTimeout(() => this._beep(990, 0.12, 'square', 0.22), 90);
  };

  AudioEngine.prototype.itemUse = function () { this._beep(520, 0.14, 'triangle', 0.22, 880); };

  AudioEngine.prototype.bump = function (strength) {
    if (!this.ctx || this.muted) return;
    const t = this._now();
    const src = this._makeNoise();
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Utils.clamp(0.1 + strength * 0.4, 0.05, 0.5), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    src.connect(lp); lp.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.25);
  };

  AudioEngine.prototype.spinout = function () {
    this._beep(700, 0.5, 'sawtooth', 0.25, 140);
  };

  AudioEngine.prototype.lap = function () {
    this._beep(784, 0.12, 'square', 0.24);
    setTimeout(() => this._beep(1175, 0.18, 'square', 0.24), 110);
  };

  AudioEngine.prototype.finish = function () {
    const notes = [523, 659, 784, 1047];
    notes.forEach((f, i) => setTimeout(() => this._beep(f, 0.22, 'square', 0.26), i * 130));
  };

  global.AudioEngine = AudioEngine;
})(window);
