/* ============================================================
   music.js — fully synthesized, per-level dynamic soundtrack
   (global: MusicEngine). No audio files. Shares the AudioEngine's
   WebAudio context + master bus, so the existing mute (M) covers it.

   Each track gets its own theme (key, tempo, chord progression,
   timbres). Layers (pad / bass / arp / lead / drums) gate in by an
   "intensity" value so the menu + countdown sit on a mellow bed and
   the race kicks into the full groove. A victory cadence plays on a
   win. Everything is scheduled on the WebAudio clock with lookahead.
   ============================================================ */
(function (global) {
  'use strict';

  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  const TRIAD = { min: [0, 3, 7], maj: [0, 4, 7], sus: [0, 5, 7], dim: [0, 3, 6] };

  // root is a MIDI note; prog roots are semitone offsets from it.
  const THEMES = {
    sunset: {
      name: 'Sunset Drive', bpm: 112, root: 57,            // A3, natural minor — warm synthwave
      scale: [0, 2, 3, 5, 7, 8, 10],
      prog: [{ r: 0, t: 'min' }, { r: -4, t: 'maj' }, { r: 3, t: 'maj' }, { r: -2, t: 'maj' }], // Am F C G
      pad: 'sawtooth', lead: 'square', bass: 'sawtooth', cutoff: 1400, drive: 1.0,
    },
    coast: {
      name: 'Coastal Breeze', bpm: 130, root: 60,          // C4, major — bright & upbeat
      scale: [0, 2, 4, 5, 7, 9, 11],
      prog: [{ r: 0, t: 'maj' }, { r: 7, t: 'maj' }, { r: 9, t: 'min' }, { r: 5, t: 'maj' }], // C G Am F
      pad: 'sawtooth', lead: 'triangle', bass: 'square', cutoff: 1900, drive: 0.9,
    },
    mountain: {
      name: 'Summit Ascent', bpm: 102, root: 50,           // D3, dorian — epic & driving
      scale: [0, 2, 3, 5, 7, 9, 10],
      prog: [{ r: 0, t: 'min' }, { r: 5, t: 'maj' }, { r: 10, t: 'maj' }, { r: 7, t: 'min' }], // Dm G C Am
      pad: 'sawtooth', lead: 'square', bass: 'sawtooth', cutoff: 1200, drive: 1.15,
    },
  };

  function MusicEngine(audio) {
    this.audio = audio;          // AudioEngine: provides .ctx and .master
    this.bus = null;             // master music gain (under audio.master)
    this.padBus = null; this.voiceBus = null;
    this.playing = false;
    this.paused = false;
    this.theme = THEMES.sunset;
    this.themeId = 'sunset';
    this.intensity = 1;          // 0..1 — which layers are active
    this.step = 0;               // global 16th-note counter
    this.nextTime = 0;
    this.baseGain = 0.30;
    this._noise = null;
  }

  MusicEngine.ITEMS = THEMES;

  MusicEngine.prototype._ctx = function () { return this.audio && this.audio.ctx; };

  MusicEngine.prototype._ensureBus = function () {
    const ctx = this._ctx();
    if (!ctx || this.bus) return !!ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = this.baseGain;
    this.bus.connect(this.audio.master || ctx.destination);
    // a touch of shared warmth on melodic voices
    this.voiceBus = ctx.createGain(); this.voiceBus.gain.value = 1; this.voiceBus.connect(this.bus);
    this.padBus = ctx.createGain(); this.padBus.gain.value = 0.9; this.padBus.connect(this.bus);
    return true;
  };

  MusicEngine.prototype._noiseBuf = function () {
    const ctx = this._ctx();
    if (this._noise) return this._noise;
    const len = ctx.sampleRate * 0.5;
    const b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this._noise = b; return b;
  };

  MusicEngine.prototype.setTheme = function (id) {
    if (THEMES[id]) { this.theme = THEMES[id]; this.themeId = id; }
  };

  MusicEngine.prototype.start = function () {
    if (!this._ensureBus()) return;            // no ctx yet (pre-gesture) -> silent no-op
    if (this.playing) return;
    this.playing = true; this.paused = false;
    this.step = 0;
    this.nextTime = this._ctx().currentTime + 0.08;
    this.bus.gain.setTargetAtTime(this.baseGain, this._ctx().currentTime, 0.4);
  };

  MusicEngine.prototype.stop = function () {
    this.playing = false;
    if (this.bus) this.bus.gain.setTargetAtTime(0.0001, this._ctx().currentTime, 0.25);
  };

  // 0 = mellow bed (pad only), 1 = full race groove
  MusicEngine.prototype.setIntensity = function (v) { this.intensity = Math.max(0, Math.min(1, v)); };

  MusicEngine.prototype.setPaused = function (p) {
    this.paused = p;
    if (this.bus && this._ctx()) this.bus.gain.setTargetAtTime(p ? 0.05 : this.baseGain, this._ctx().currentTime, 0.08);
  };

  // ---- one voice (osc -> gain env -> dest) ----
  MusicEngine.prototype._voice = function (time, freq, dur, o) {
    const ctx = this._ctx();
    const osc = ctx.createOscillator(); osc.type = o.type || 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);
    if (o.glideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.glideTo), time + dur);
    if (o.detune) osc.detune.value = o.detune;
    const g = ctx.createGain();
    const peak = o.vol || 0.2, a = o.a != null ? o.a : 0.008, r = o.r != null ? o.r : 0.06;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(peak, time + a);
    g.gain.setValueAtTime(peak, Math.max(time + a, time + dur - r));
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(g); g.connect(o.dest || this.voiceBus);
    osc.start(time); osc.stop(time + dur + 0.02);
  };

  MusicEngine.prototype._kick = function (time) {
    const ctx = this._ctx();
    const o = ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(150, time); o.frequency.exponentialRampToValueAtTime(45, time + 0.11);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9, time); g.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
    o.connect(g); g.connect(this.bus); o.start(time); o.stop(time + 0.2);
  };

  MusicEngine.prototype._snare = function (time) {
    const ctx = this._ctx();
    const n = ctx.createBufferSource(); n.buffer = this._noiseBuf();
    const bp = ctx.createBiquadFilter(); bp.type = 'highpass'; bp.frequency.value = 1500;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.45, time); g.gain.exponentialRampToValueAtTime(0.001, time + 0.13);
    n.connect(bp); bp.connect(g); g.connect(this.bus); n.start(time); n.stop(time + 0.15);
    const b = ctx.createOscillator(); b.type = 'triangle'; b.frequency.value = 180;
    const bg = ctx.createGain(); bg.gain.setValueAtTime(0.25, time); bg.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
    b.connect(bg); bg.connect(this.bus); b.start(time); b.stop(time + 0.1);
  };

  MusicEngine.prototype._hat = function (time, open) {
    const ctx = this._ctx();
    const n = ctx.createBufferSource(); n.buffer = this._noiseBuf();
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000;
    const g = ctx.createGain(); const d = open ? 0.12 : 0.03;
    g.gain.setValueAtTime(open ? 0.14 : 0.10, time); g.gain.exponentialRampToValueAtTime(0.001, time + d);
    n.connect(hp); hp.connect(g); g.connect(this.bus); n.start(time); n.stop(time + d + 0.02);
  };

  // sustained, detuned chord pad through a lowpass (one per bar)
  MusicEngine.prototype._pad = function (time, dur, midis) {
    const ctx = this._ctx();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(this.theme.cutoff * 0.7, time);
    lp.frequency.linearRampToValueAtTime(this.theme.cutoff, time + dur * 0.5);
    lp.Q.value = 6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(0.14, time + dur * 0.18);
    g.gain.setValueAtTime(0.14, time + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    lp.connect(g); g.connect(this.padBus);
    midis.forEach(m => {
      [-6, 6].forEach(det => {
        const o = ctx.createOscillator(); o.type = this.theme.pad; o.frequency.value = mtof(m); o.detune.value = det;
        o.connect(lp); o.start(time); o.stop(time + dur + 0.05);
      });
    });
  };

  // ---- per-16th scheduling ----
  MusicEngine.prototype._schedule = function (step, t) {
    const th = this.theme, I = this.intensity;
    const inBar = step % 16, beat = Math.floor(inBar / 4);
    const bar = Math.floor(step / 16);
    const chord = th.prog[bar % th.prog.length];
    const sixteenth = 60 / th.bpm / 4;
    const barLen = sixteenth * 16;
    const rootMidi = th.root + chord.r;
    const triad = TRIAD[chord.t] || TRIAD.min;

    // PAD — always (the mellow bed); fuller voicing as intensity rises
    if (inBar === 0) {
      const notes = [rootMidi, rootMidi + triad[1], rootMidi + triad[2]];
      if (I > 0.5) notes.push(rootMidi + 12);
      this._pad(t, barLen * (I > 0.6 ? 1 : 1.0), notes);
    }

    // BASS — eighth-note pulse, root/fifth (intensity >= 0.35)
    if (I >= 0.35 && step % 2 === 0) {
      const fifth = (inBar % 8 >= 4) ? triad[2] : 0;
      this._voice(t, mtof(rootMidi - 12 + fifth), sixteenth * 1.7,
        { type: th.bass, vol: 0.22 * (0.7 + 0.3 * I), a: 0.006, r: 0.05, dest: this.voiceBus });
    }

    // ARP — 16th arpeggio over the chord (intensity >= 0.5)
    if (I >= 0.5) {
      const seq = [triad[0], triad[1], triad[2], triad[1] + 12, triad[2], triad[1], triad[0] + 12, triad[1]];
      const n = rootMidi + 12 + seq[step % seq.length];
      this._voice(t, mtof(n), sixteenth * 0.9,
        { type: 'square', vol: 0.07 * I, a: 0.004, r: 0.04 });
    }

    // DRUMS — four-on-the-floor groove (intensity >= 0.6)
    if (I >= 0.6) {
      if (inBar % 4 === 0) this._kick(t);
      if (inBar === 4 || inBar === 12) this._snare(t);
      if (step % 2 === 0) this._hat(t, false);
      if (inBar === 14) this._hat(t, true);
      // extra kick push when fully racing
      if (I >= 0.95 && inBar === 10) this._kick(t);
    }

    // LEAD — sparse melodic motif on odd bars (intensity ~ full)
    if (I >= 0.85) {
      const sc = th.scale, lead = [0, 2, 4, 2, 5, 4, 2, 0];
      if (bar % 2 === 1 && (inBar === 0 || inBar === 6 || inBar === 10)) {
        const deg = lead[(Math.floor(step / 2)) % lead.length];
        const m = th.root + 12 + sc[deg % sc.length] + (deg >= sc.length ? 12 : 0);
        this._voice(t, mtof(m), sixteenth * 2.6,
          { type: th.lead, vol: 0.10, a: 0.01, r: 0.12, dest: this.voiceBus });
      }
    }
  };

  // call every animation frame; schedules ahead on the audio clock
  MusicEngine.prototype.tick = function () {
    if (!this.playing) return;
    const ctx = this._ctx();
    if (!ctx) return;
    const sixteenth = 60 / this.theme.bpm / 4;
    const horizon = ctx.currentTime + 0.12;
    let guard = 0;
    while (this.nextTime < horizon && guard < 64) {
      this._schedule(this.step, this.nextTime);
      this.nextTime += sixteenth;
      this.step++;
      guard++;
    }
  };

  // triumphant cadence on a win (stops the loop, plays I–IV–V–I up high)
  MusicEngine.prototype.victory = function () {
    if (!this._ensureBus()) { this.playing = false; return; }
    this.playing = false;
    const ctx = this._ctx();
    const t0 = ctx.currentTime + 0.02;
    const th = this.theme, root = th.root + 12;
    const steps = [{ r: 0, t: 'maj' }, { r: 5, t: 'maj' }, { r: 7, t: 'maj' }, { r: 12, t: 'maj' }];
    this.bus.gain.setTargetAtTime(this.baseGain * 1.1, t0, 0.05);
    steps.forEach((c, i) => {
      const t = t0 + i * 0.26;
      const triad = TRIAD[c.t];
      this._pad(t, 0.5, [root + c.r, root + c.r + triad[1], root + c.r + triad[2]]);
      this._voice(t, mtof(root + 12 + c.r), 0.22, { type: th.lead, vol: 0.14, a: 0.005, r: 0.1 });
      this._kick(t);
    });
    // let it ring then go quiet
    this.bus.gain.setTargetAtTime(0.0001, t0 + steps.length * 0.26 + 0.5, 0.4);
  };

  global.MusicEngine = MusicEngine;
})(window);
