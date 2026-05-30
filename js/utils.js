/* ============================================================
   utils.js — shared math + helpers (global: Utils)
   Coordinate convention: Three.js, Y is up, track lies on XZ.
   Heading (yaw) 0 faces +Z. Speeds in m/s internally.
   ============================================================ */
(function (global) {
  'use strict';

  const TAU = Math.PI * 2;

  const Utils = {
    TAU,

    clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); },

    lerp(a, b, t) { return a + (b - a) * t; },

    // frame-rate independent exponential smoothing.
    // 'rate' ~ how fast (higher = snappier). dt in seconds.
    damp(a, b, rate, dt) { return Utils.lerp(a, b, 1 - Math.exp(-rate * dt)); },

    invLerp(a, b, v) { return (v - a) / (b - a); },

    map(v, a, b, c, d) { return Utils.lerp(c, d, Utils.invLerp(a, b, v)); },

    smoothstep(e0, e1, x) {
      const t = Utils.clamp((x - e0) / (e1 - e0), 0, 1);
      return t * t * (3 - 2 * t);
    },

    // shortest signed angular difference b-a, in (-PI, PI]
    angleDelta(a, b) {
      let d = (b - a) % TAU;
      if (d > Math.PI) d -= TAU;
      if (d < -Math.PI) d += TAU;
      return d;
    },

    // move angle a toward b by at most maxStep
    approachAngle(a, b, maxStep) {
      const d = Utils.angleDelta(a, b);
      if (Math.abs(d) <= maxStep) return b;
      return a + Math.sign(d) * maxStep;
    },

    lerpAngle(a, b, t) { return a + Utils.angleDelta(a, b) * t; },

    randRange(a, b) { return a + Math.random() * (b - a); },
    randInt(a, b) { return Math.floor(Utils.randRange(a, b + 1)); },
    pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; },

    sign(v) { return v < 0 ? -1 : (v > 0 ? 1 : 0); },

    // m/s -> km/h
    kmh(ms) { return ms * 3.6; },

    // format seconds -> m:ss.cc
    formatTime(sec) {
      if (sec == null || !isFinite(sec) || sec < 0) return '--:--.--';
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      const cs = Math.floor((sec * 100) % 100);
      return m + ':' + String(s).padStart(2, '0') + '.' + String(cs).padStart(2, '0');
    },

    ordinal(n) {
      const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
      return (s[(v - 20) % 10] || s[v] || s[0]);
    },

    // 2D helpers on {x,z}
    dist2(ax, az, bx, bz) { const dx = ax - bx, dz = az - bz; return Math.hypot(dx, dz); },
    distSq2(ax, az, bx, bz) { const dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; },
  };

  global.Utils = Utils;
})(window);
