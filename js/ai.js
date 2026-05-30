/* ============================================================
   ai.js — CPU driver (global: AIController)
   Follows the racing line via lookahead steering, brakes for
   corners, drifts through them to bank mini-turbos, dodges
   hazards, and uses items with simple tactics + rubber-banding.
   update(dt) -> controls {steer,throttle,brake,drift,useItem}
   ============================================================ */
(function (global) {
  'use strict';

  function AIController(kart, track, game, skill) {
    this.kart = kart;
    this.track = track;
    this.game = game;
    this.skill = skill == null ? 0.85 : skill;   // 0..1
    // personality: a stable lateral offset on the racing line + jitter
    this.lineOffset = Utils.randRange(-track.halfWidth * 0.35, track.halfWidth * 0.35);
    this.reaction = Utils.lerp(0.18, 0.04, this.skill); // steer smoothing lag
    this.smoothSteer = 0;
    this.itemDelay = 0;
    this.recoverTimer = 0;
    this.wanderPhase = Math.random() * 100;
  }

  // sample the road heading change over an arc window -> corner sharpness 0..1
  AIController.prototype._cornerSharpness = function (index, ahead) {
    const s = this.track.samples, N = this.track.N;
    const a = s[index];
    const b = s[(index + ahead) % N];
    const d = Math.abs(Utils.angleDelta(a.yaw, b.yaw));
    return Utils.clamp(d / 1.2, 0, 1);
  };

  AIController.prototype.update = function (dt) {
    const k = this.kart;
    if (k.finished) return { steer: 0, throttle: 0, brake: 0, drift: false, useItem: false };

    const prog = this.track.getProgress(k.position.x, k.position.z, k.hint);
    const s = this.track.samples, N = this.track.N;
    const speed = Math.abs(k.fs);

    // lookahead distance grows with speed
    const lookM = Utils.clamp(8 + speed * 0.55, 9, 32);
    const aheadIdx = Math.round((lookM / this.track.length) * N);
    const tgtSample = s[(prog.index + aheadIdx) % N];

    // racing-line target point (centerline + personality offset, eased toward
    // apex on corners by reducing offset toward inside)
    const sharp = this._cornerSharpness(prog.index, Math.max(6, aheadIdx));
    // wander a touch so packs don't stack perfectly
    const wob = Math.sin((this.game.elapsed + this.wanderPhase) * 0.7) * this.track.halfWidth * 0.18;
    let off = this.lineOffset * (1 - sharp * 0.6) + wob;
    off = Utils.clamp(off, -this.track.halfWidth * 0.8, this.track.halfWidth * 0.8);
    let tx = tgtSample.x + tgtSample.lx * off;
    let tz = tgtSample.z + tgtSample.lz * off;

    // hazard / kart avoidance: nudge target away from nearby obstacles ahead
    const avoid = this._avoidVector(k);
    tx += avoid.x; tz += avoid.z;

    // desired heading -> steering error
    const desired = Math.atan2(tx - k.position.x, tz - k.position.z);
    let err = Utils.angleDelta(k.heading, desired);

    // recover if stuck off-road or facing backwards
    const surf = this.track.surfaceAt(k.position.x, k.position.z, k.hint);
    if (surf.offDepth > 4 || (speed < 2 && this.recoverTimer <= 0)) this.recoverTimer = 0.6;
    let steer = Utils.clamp(err * 2.6, -1, 1);

    // steering smoothing (reaction time)
    this.smoothSteer = Utils.damp(this.smoothSteer, steer, 1 / Math.max(0.02, this.reaction), dt);
    steer = this.smoothSteer;

    // throttle / brake from corner speed target
    const topGuess = k.topSpeed;
    const cornerTarget = topGuess * (1 - sharp * Utils.lerp(0.35, 0.6, 1 - this.skill));
    let throttle = 1, brake = 0;
    if (speed > cornerTarget + 2 && sharp > 0.25) { throttle = 0.2; brake = sharp > 0.6 ? 0.6 : 0; }
    // rubber-band: trailing AIs push harder, leading AIs ease slightly
    throttle *= this.game.rubberFor(k);

    // drift through meaningful corners when fast (to bank mini-turbo)
    let drift = false;
    if (this.skill > 0.4 && sharp > 0.42 && speed > 11 && Math.abs(err) > 0.12) {
      drift = true;
      steer = Utils.clamp(Utils.sign(err) * Math.max(0.45, Math.abs(steer)), -1, 1);
    }

    // recovery override
    if (this.recoverTimer > 0) {
      this.recoverTimer -= dt;
      throttle = 1; brake = 0; drift = false;
      // steer toward road center/forward
      const toCenter = Math.atan2(prog.cx - k.position.x, prog.cz - k.position.z);
      const e2 = Utils.angleDelta(k.heading, prog.roadYaw);
      steer = Utils.clamp(Utils.angleDelta(k.heading, toCenter) * 1.5 + e2 * 0.5, -1, 1);
    }

    // item tactics
    let useItem = false;
    if (k.currentItem && k.rouletteT <= 0) {
      if (this.itemDelay <= 0) {
        useItem = this._wantUseItem(k);
        if (useItem) this.itemDelay = Utils.randRange(0.5, 1.5);
      } else this.itemDelay -= dt;
    }

    return { steer, throttle, brake, drift, useItem };
  };

  AIController.prototype._avoidVector = function (k) {
    let ax = 0, az = 0;
    const fx = Math.sin(k.heading), fz = Math.cos(k.heading);
    // bananas / shells ahead
    const projs = this.game.items ? this.game.items.projectiles : [];
    for (const p of projs) {
      const dx = p.x - k.position.x, dz = p.z - k.position.z;
      const fwd = dx * fx + dz * fz;        // ahead?
      const d2 = dx * dx + dz * dz;
      if (fwd > 0 && d2 < 13 * 13) {
        // push away laterally
        const side = (-dz * fx + dx * fz); // left/right of me
        const mag = 12 / (Math.sqrt(d2) + 1);
        ax += (-fz) * Utils.sign(side === 0 ? 1 : side) * mag * -1;
        az += (fx) * Utils.sign(side === 0 ? 1 : side) * mag * -1;
      }
    }
    // other karts just ahead
    for (const o of this.game.karts) {
      if (o === k || o.finished) continue;
      const dx = o.position.x - k.position.x, dz = o.position.z - k.position.z;
      const fwd = dx * fx + dz * fz;
      const d2 = dx * dx + dz * dz;
      if (fwd > 0 && d2 < 9 * 9) {
        const side = (-dz * fx + dx * fz);
        const mag = 8 / (Math.sqrt(d2) + 1);
        ax += (-fz) * Utils.sign(side >= 0 ? -1 : 1) * mag;
        az += (fx) * Utils.sign(side >= 0 ? -1 : 1) * mag;
      }
    }
    return { x: ax, z: az };
  };

  AIController.prototype._wantUseItem = function (k) {
    const id = k.currentItem;
    if (id === 'star') return true;
    if (id === 'boost') {
      // use on straights near top speed
      const sharp = this._cornerSharpness(k.hint, 14);
      return sharp < 0.2 && Math.abs(k.fs) > k.topSpeed * 0.7;
    }
    // someone close behind -> drop banana / fire green
    if (id === 'banana' || id === 'green') {
      for (const o of this.game.karts) {
        if (o === k || o.finished) continue;
        const gap = k.totalProgress - o.totalProgress;
        if (gap > 0 && gap < 0.02) return true; // just behind (fraction of lap)
      }
      return Math.random() < 0.01; // occasional pre-emptive drop
    }
    if (id === 'red') {
      for (const o of this.game.karts) {
        if (o === k || o.finished) continue;
        const gap = o.totalProgress - k.totalProgress;
        if (gap > 0 && gap < 0.05) return true; // someone ahead in range
      }
      return false;
    }
    return false;
  };

  global.AIController = AIController;
})(window);
