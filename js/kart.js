/* ============================================================
   kart.js — kart model + drift-sim physics (global: Kart)
   Forward dir = (sin(heading), cos(heading)). Velocity is a
   world-space planar vector; grip realigns it to heading,
   which is what produces drift/slide.
   ============================================================ */
(function (global) {
  'use strict';
  const THREE = global.THREE;

  // mini-turbo charge thresholds (seconds of drift) -> level
  const MT = [0.7, 1.7, 3.0];
  const MT_COLORS = [null, { r: 0.4, g: 0.75, b: 1 }, { r: 1, g: 0.6, b: 0.12 }, { r: 0.75, g: 0.35, b: 1 }];
  const MT_BOOST = [null, { p: 0.55, d: 0.55 }, { p: 0.8, d: 0.85 }, { p: 1.05, d: 1.25 }];

  function buildMesh(color, accent) {
    const root = new THREE.Group();
    const tilt = new THREE.Group();
    root.add(tilt);

    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.25 });
    const accentMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.4, metalness: 0.3 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.6 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.85 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0xcfd3da, roughness: 0.3, metalness: 0.7 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x88c0ff, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.7 });

    // chassis
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 2.6), bodyMat);
    chassis.position.y = 0.55; chassis.castShadow = true;
    tilt.add(chassis);
    // nose taper
    const nose = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.4, 0.9), accentMat);
    nose.position.set(0, 0.5, 1.5); nose.castShadow = true;
    tilt.add(nose);
    // cockpit
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.55, 1.1), darkMat);
    cockpit.position.set(0, 0.95, -0.1); cockpit.castShadow = true;
    tilt.add(cockpit);
    // windscreen
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.45, 0.15), glassMat);
    glass.position.set(0, 1.0, 0.45); glass.rotation.x = -0.3;
    tilt.add(glass);
    // driver head + helmet
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), accentMat);
    head.position.set(0, 1.25, -0.15); head.castShadow = true;
    tilt.add(head);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.12), glassMat);
    visor.position.set(0, 1.27, 0.08);
    tilt.add(visor);
    // rear wing
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.5), darkMat);
    wing.position.set(0, 1.1, -1.35); wing.castShadow = true;
    tilt.add(wing);
    [-0.7, 0.7].forEach(x => {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.4, 0.08), darkMat);
      strut.position.set(x, 0.9, -1.35); tilt.add(strut);
    });

    // wheels
    const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.42, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.46, 8);
    rimGeo.rotateZ(Math.PI / 2);
    function makeWheel() {
      const g = new THREE.Group();
      const tire = new THREE.Mesh(wheelGeo, tireMat); tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, rimMat);
      g.add(tire); g.add(rim);
      return { spin: g, tire };
    }
    const wheels = [];
    const front = [];
    const positions = [
      [-0.82, 0.42, 0.95, true], [0.82, 0.42, 0.95, true],
      [-0.85, 0.45, -1.0, false], [0.85, 0.45, -1.0, false],
    ];
    positions.forEach(p => {
      const w = makeWheel();
      if (p[3]) {
        // steering pivot
        const pivot = new THREE.Group();
        pivot.position.set(p[0], p[1], p[2]);
        pivot.add(w.spin);
        tilt.add(pivot);
        front.push(pivot);
        wheels.push(w);
      } else {
        w.spin.position.set(p[0], p[1], p[2]);
        tilt.add(w.spin);
        wheels.push(w);
      }
    });

    // star aura (hidden by default)
    const aura = new THREE.Mesh(new THREE.SphereGeometry(1.8, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffe04a, transparent: true, opacity: 0.0, side: THREE.DoubleSide }));
    aura.position.y = 0.6; tilt.add(aura);

    return { root, tilt, wheels, front, aura, bodyMat, accentMat };
  }

  function Kart(game, cfg) {
    this.game = game;
    this.track = game.track;
    this.cfg = cfg;
    this.name = cfg.name;
    this.isPlayer = !!cfg.isPlayer;
    this.color = cfg.color;
    this.accent = cfg.accent;

    // --- derived stats ---
    const cm = game.classMul;
    this.topSpeed = cfg.topSpeed * cm;             // m/s
    this.accelForce = cfg.accel * (1 + (cm - 1) * 0.6);
    this.maxSteer = 1.7 * cfg.handling;            // rad/s
    this.weight = cfg.weight;
    this.gripNormal = 7.5;
    this.gripDrift = 2.3;
    this.brakeForce = 30;
    this.reverseSpeed = -9;
    this.gravity = 28;

    // --- state ---
    this.position = new THREE.Vector3();
    this.heading = 0;
    this.vx = 0; this.vz = 0; this.vy = 0;
    this.fs = 0;            // forward speed (signed)
    this.onGround = true;

    this.drifting = false;
    this.driftDir = 0;
    this.driftCharge = 0;
    this.mtLevel = 0;
    this.driftHopT = 0;

    this.boostTime = 0; this.boostPower = 0;
    this.starTime = 0; this.star = false;
    this.invincible = 0;   // brief i-frames after spinout
    this.spinTime = 0; this.spinAngle = 0;

    this.currentItem = null;
    this.rouletteT = 0; this.rouletteResult = null;

    this.hint = 0;
    this.lapT = 0; this.prevLapT = 0;
    this.lapsCompleted = 0;
    this.passedHalf = false;
    this.totalProgress = 0;
    this.rank = 1;
    this.finished = false; this.finishTime = 0; this.finishRank = 0;
    this.lapStartTime = 0; this.lapTimes = []; this.bestLap = null;

    this.steerVis = 0;     // smoothed visual steer
    this.rollVis = 0; this.pitchVis = 0; this.hopVis = 0;

    const m = buildMesh(this.color, this.accent);
    this.mesh = m.root; this.tilt = m.tilt; this.wheels = m.wheels; this.frontWheels = m.front; this.aura = m.aura;
    game.scene.add(this.mesh);

    // contact shadow blob
    const sg = new THREE.CircleGeometry(1.3, 18); sg.rotateX(-Math.PI / 2);
    this.blob = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }));
    game.scene.add(this.blob);
  }

  Kart.prototype.placeAt = function (grid) {
    this.position.set(grid.x, grid.y, grid.z);
    this.heading = grid.yaw;
    this.vx = this.vz = this.vy = this.fs = 0;
    this.hint = grid.index;
    const surf = this.track.surfaceAt(this.position.x, this.position.z, this.hint);
    this.position.y = surf.y;
    this.lapT = this.prevLapT = surf.lapT;
    this.lapsCompleted = 0; this.passedHalf = false; this.totalProgress = surf.lapT;
    this.finished = false; this.finishTime = 0;
    this.lapTimes = []; this.bestLap = null;
    this.currentItem = null; this.rouletteT = 0;
    this.boostTime = 0; this.boostPower = 0; this.starTime = 0; this.star = false; this.invincible = 0;
    this.spinTime = 0; this.drifting = false; this.driftCharge = 0; this.mtLevel = 0;
    this._syncMesh(0);
  };

  Kart.prototype.curTopSpeed = function (offRoad) {
    let t = this.topSpeed;
    if (this.boostTime > 0) t *= (1 + 0.5 * this.boostPower);
    if (this.starTime > 0) t *= 1.12;
    if (offRoad) t *= 0.5;
    return t;
  };

  Kart.prototype.applyBoost = function (power, dur) {
    this.boostPower = Math.max(this.boostPower, power);
    this.boostTime = Math.max(this.boostTime, dur);
    // instant kick along the CURRENT heading: update() reads forward speed back
    // out of world velocity each step, so writing this.fs alone would be a no-op.
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const cur = this.vx * fx + this.vz * fz;
    const kick = this.topSpeed * (0.55 + 0.35 * power);
    if (kick > cur) { this.vx += fx * (kick - cur); this.vz += fz * (kick - cur); }
    this.fs = Math.max(this.fs, kick);
    if (this.isPlayer && this.game.audio) this.game.audio.boost();
  };

  Kart.prototype.applyStar = function (dur) {
    this.starTime = Math.max(this.starTime, dur);
    this.star = true;
    if (this.isPlayer && this.game.audio) this.game.audio.boost();
  };

  Kart.prototype.spinout = function (kind) {
    if (this.star || this.invincible > 0 || this.spinTime > 0) return;
    this.spinTime = kind === 'banana' ? 0.9 : 1.2;
    this.spinAngle = 0;
    this.drifting = false; this.driftCharge = 0; this.mtLevel = 0;
    this.boostTime = 0; this.boostPower = 0;
    this.fs *= 0.25;
    this.vx *= 0.35; this.vz *= 0.35;
  };

  Kart.prototype.beginRoulette = function (result) {
    this.rouletteT = this.isPlayer ? 0.9 : 0.4;
    this.rouletteResult = result;
  };

  // external push (kart-kart collisions), world dx/dz impulse
  Kart.prototype.push = function (dx, dz, power) {
    this.vx += dx * power; this.vz += dz * power;
  };

  Kart.prototype.resetToTrack = function () {
    const surf = this.track.surfaceAt(this.position.x, this.position.z, this.hint);
    // snap to center, face road
    this.position.x = surf.cx; this.position.z = surf.cz; this.position.y = surf.y + 0.3;
    this.heading = surf.roadYaw;
    this.vx = this.vz = 0; this.fs = 0; this.vy = 0;
    this.spinTime = 0; this.drifting = false; this.driftCharge = 0;
  };

  Kart.prototype.getRpm01 = function () {
    const base = Utils.clamp(Math.abs(this.fs) / Math.max(1, this.topSpeed), 0, 1);
    const rev = this.boostTime > 0 ? 0.15 : 0;
    return Utils.clamp(base + rev, 0, 1);
  };

  Kart.prototype.update = function (dt, controls) {
    if (this.finished) { this._coast(dt); this._syncMesh(dt); return; }

    // timers
    if (this.boostTime > 0) { this.boostTime -= dt; if (this.boostTime <= 0) { this.boostTime = 0; this.boostPower = 0; } }
    if (this.starTime > 0) { this.starTime -= dt; this.star = this.starTime > 0; }
    if (this.invincible > 0) this.invincible -= dt;
    if (this.rouletteT > 0) {
      this.rouletteT -= dt;
      if (this.rouletteT <= 0) { this.currentItem = this.rouletteResult; this.rouletteResult = null; }
    }

    // forward / lateral basis
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const lxa = -fz, lza = fx; // left axis
    let fs = this.vx * fx + this.vz * fz;
    let ls = this.vx * lxa + this.vz * lza;

    const surf = this.track.surfaceAt(this.position.x, this.position.z, this.hint);
    this.hint = surf.index;
    this._groundY = surf.y;
    const offRoad = !surf.onRoad;

    // ---- spinout overrides driving ----
    if (this.spinTime > 0) {
      this.spinTime -= dt;
      this.spinAngle += dt * 16;
      fs *= Math.pow(0.2, dt);
      ls *= Math.pow(0.2, dt);
      if (this.spinTime <= 0) this.invincible = 0.8;
      controls = { steer: 0, throttle: 0, brake: 0, drift: false };
    } else {
      // ---- engine ----
      const top = this.curTopSpeed(offRoad);
      let accelCmd = 0;
      if (controls.throttle > 0) {
        const headroom = Utils.clamp(1 - fs / top, 0, 1);
        accelCmd += this.accelForce * controls.throttle * headroom;
        if (this.boostTime > 0) accelCmd += this.accelForce * 0.8 * this.boostPower;
        if (this.starTime > 0) accelCmd += this.accelForce * 0.25;
      }
      if (controls.brake > 0) {
        if (fs > 0.5) accelCmd -= this.brakeForce * controls.brake;        // brake
        else accelCmd -= this.accelForce * 0.55 * controls.brake;          // reverse (capped below)
      }
      fs += accelCmd * dt;

      // coasting drag + rolling resistance
      const coasting = controls.throttle <= 0 && controls.brake <= 0;
      const dragC = (coasting ? 4.0 : 1.2) + (offRoad ? 8 : 0);
      fs -= Utils.sign(fs) * Math.min(Math.abs(fs), dragC * dt);
      fs -= fs * (offRoad ? 1.4 : 0.25) * dt;

      // clamp speed band
      const hardTop = top * 1.02;
      if (fs > hardTop) fs = Utils.damp(fs, hardTop, 6, dt);
      if (fs < this.reverseSpeed) fs = this.reverseSpeed;

      // ---- steering ----
      const moving = Math.abs(fs) > 0.4;
      const dirSign = fs >= 0 ? 1 : -1;
      const speedFactor = Utils.clamp(Math.abs(fs) / 7, 0, 1) * (1 - 0.22 * Utils.clamp(Math.abs(fs) / this.topSpeed, 0, 1));

      // ---- drift state machine ----
      this._handleDrift(dt, controls, fs);

      let yawRate = 0;
      if (this.drifting) {
        // locked into driftDir; steer modulates tightness
        const base = this.driftDir * 0.9;
        const mod = controls.steer * 0.55;
        yawRate = (base + mod) * this.maxSteer * speedFactor;
      } else if (moving) {
        yawRate = controls.steer * this.maxSteer * speedFactor * dirSign;
      }
      this.heading += yawRate * dt;

      // ---- lateral grip (the slide) ----
      let grip = this.drifting ? this.gripDrift : this.gripNormal;
      if (offRoad) grip *= 0.55;
      if (this.starTime > 0) grip *= 1.1;
      ls -= ls * Utils.clamp(grip * dt, 0, 1);

      // a little lateral kick when initiating/holding drift for visible slide
      if (this.drifting) ls += this.driftDir * 1.2 * dt * Math.abs(fs) * 0.04;
    }

    // recompose world velocity from (possibly old-frame) basis
    this.vx = fx * fs + lxa * ls;
    this.vz = fz * fs + lza * ls;
    this.fs = fs;

    // ---- vertical: hop + gravity + follow terrain ----
    const groundY = surf.y;
    this.position.y += this.vy * dt;
    this.vy -= this.gravity * dt;
    if (this.position.y <= groundY) {
      this.position.y = groundY;
      this.vy = 0; this.onGround = true;
    } else {
      this.onGround = false;
    }
    // stick to rising terrain
    if (this.position.y < groundY) { this.position.y = groundY; }

    // ---- integrate position ----
    this.position.x += this.vx * dt;
    this.position.z += this.vz * dt;

    // ---- wall collision ----
    const s2 = this.track.surfaceAt(this.position.x, this.position.z, this.hint);
    this.hint = s2.index;
    if (s2.hitWall) {
      const n = { x: s2.lx, z: s2.lz };
      const sgn = Utils.sign(s2.centerDist);
      const limit = s2.wallLimit - 0.15;
      this.position.x = s2.cx + n.x * sgn * limit;
      this.position.z = s2.cz + n.z * sgn * limit;
      const into = this.vx * n.x * sgn + this.vz * n.z * sgn;
      if (into > 0) {
        this.vx -= n.x * sgn * into * 1.4;
        this.vz -= n.z * sgn * into * 1.4;
      }
      this.fs *= 0.7;
      this.drifting = false; this.driftCharge = 0; this.mtLevel = 0;
      if (this.isPlayer && this.game.audio && Math.abs(into) > 5) this.game.audio.bump(Utils.clamp(into / 20, 0, 1));
    }

    // ---- progress / laps ----
    this._updateLaps(s2);

    // ---- effects ----
    this._effects(dt, surf, controls);

    // ---- visuals ----
    this._syncMesh(dt, controls);
  };

  Kart.prototype._handleDrift = function (dt, controls, fs) {
    const wantDrift = controls.drift && Math.abs(fs) > 8 && this.onGround;
    if (!this.drifting) {
      if (wantDrift && Math.abs(controls.steer) > 0.15) {
        this.drifting = true;
        this.driftDir = Utils.sign(controls.steer);
        this.driftCharge = 0; this.mtLevel = 0;
        this.vy = 4.2; this.onGround = false; // hop
        if (this.isPlayer && this.game.audio) this.game.audio.setDrift(true, 0.5);
      }
    } else {
      // sustain
      const turning = Utils.sign(controls.steer) === this.driftDir ? 1.0 : 0.65;
      this.driftCharge += dt * (0.7 + 0.6 * turning);
      let lvl = 0;
      if (this.driftCharge > MT[2]) lvl = 3;
      else if (this.driftCharge > MT[1]) lvl = 2;
      else if (this.driftCharge > MT[0]) lvl = 1;
      if (lvl > this.mtLevel && this.isPlayer && this.game.audio) this.game.audio.miniTurbo(lvl);
      this.mtLevel = lvl;
      // end conditions
      const stop = !controls.drift || Math.abs(fs) < 5;
      if (stop) {
        if (this.mtLevel > 0) {
          const b = MT_BOOST[this.mtLevel];
          this.applyBoost(b.p, b.d);
        }
        this.drifting = false; this.driftCharge = 0; this.mtLevel = 0;
        if (this.isPlayer && this.game.audio) this.game.audio.setDrift(false, 0);
      }
    }
  };

  Kart.prototype._updateLaps = function (surf) {
    const lapT = surf.lapT;
    // half gate (anti backwards-cheat)
    if (lapT > 0.42 && lapT < 0.58) this.passedHalf = true;
    // forward crossing of start line
    if (this.prevLapT > 0.75 && lapT < 0.25 && this.passedHalf) {
      this.lapsCompleted++;
      this.passedHalf = false;
      const t = this.game.raceTime;
      const lapTime = t - this.lapStartTime;
      this.lapStartTime = t;
      if (lapTime > 1) {
        this.lapTimes.push(lapTime);
        if (this.bestLap == null || lapTime < this.bestLap) this.bestLap = lapTime;
      }
      if (this.lapsCompleted >= this.game.totalLaps) {
        this.finished = true;
        this.finishTime = t;
        // clear an in-progress drift so its looping skid audio stops at the line
        if (this.drifting) {
          this.drifting = false; this.driftCharge = 0; this.mtLevel = 0;
          if (this.isPlayer && this.game.audio) this.game.audio.setDrift(false, 0);
        }
        this.game.onKartFinish(this);
      } else if (this.isPlayer && this.game.audio) {
        this.game.audio.lap();
        this.game.hud.flashLap(this.lapsCompleted + 1, this.game.totalLaps);
      }
    }
    // backward crossing safety
    if (this.prevLapT < 0.25 && lapT > 0.75) {
      if (this.lapsCompleted > 0) { /* keep, don't decrement to avoid abuse loops */ }
    }
    this.prevLapT = lapT;
    this.lapT = lapT;
    this.totalProgress = this.lapsCompleted + lapT;
    this.displayLap = Math.min(this.lapsCompleted + 1, this.game.totalLaps);
  };

  Kart.prototype._effects = function (dt, surf, controls) {
    const ps = this.game.particles;
    if (!ps) return;
    const x = this.position.x, y = this.position.y, z = this.position.z;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    // rear position
    const rx = x - fx * 1.3, rz = z - fz * 1.3;

    if (this.drifting && this.mtLevel > 0) {
      const col = MT_COLORS[this.mtLevel];
      ps.sparks(rx - fx * 0.4, y, rz - fz * 0.4, -fx, -fz, col, 3);
    }
    if (this.drifting) ps.smoke(rx, y, rz, 1);
    if (this.boostTime > 0) ps.flame(rx, y, rz, -fx, -fz, 3);
    if (surf.offDepth > 0.5 && Math.abs(this.fs) > 4) ps.dirt(rx, y, rz, fx, fz, 2);
    if (this.spinTime > 0) ps.smoke(x, y, z, 2);
  };

  Kart.prototype._coast = function (dt) {
    // after finishing: ease to a stop following the road
    const surf = this.track.surfaceAt(this.position.x, this.position.z, this.hint);
    this.hint = surf.index;
    this.heading = Utils.lerpAngle(this.heading, surf.roadYaw, Utils.clamp(3 * dt, 0, 1));
    this.fs = Utils.damp(this.fs, 6, 1.5, dt);
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    this.vx = fx * this.fs; this.vz = fz * this.fs;
    this.position.x += this.vx * dt; this.position.z += this.vz * dt;
    this.position.y = surf.y;
    // keep on road
    if (surf.hitWall) {
      const sgn = Utils.sign(surf.centerDist), lim = surf.wallLimit - 0.3;
      this.position.x = surf.cx + surf.lx * sgn * lim;
      this.position.z = surf.cz + surf.lz * sgn * lim;
    }
  };

  Kart.prototype._syncMesh = function (dt, controls) {
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.heading + (this.spinTime > 0 ? this.spinAngle : 0);

    // body lean: roll into drift / turn, pitch on accel/brake
    let targetRoll = 0, targetPitch = 0;
    if (this.drifting) targetRoll = -this.driftDir * 0.22;
    if (controls) {
      targetRoll += -controls.steer * 0.06 * Utils.clamp(Math.abs(this.fs) / this.topSpeed, 0, 1);
      targetPitch = (controls.throttle - controls.brake) * -0.04;
    }
    if (this.boostTime > 0) targetPitch -= 0.04;
    this.rollVis = Utils.damp(this.rollVis, targetRoll, 10, dt || 0.016);
    this.pitchVis = Utils.damp(this.pitchVis, targetPitch, 8, dt || 0.016);
    this.tilt.rotation.z = this.rollVis;
    this.tilt.rotation.x = this.pitchVis;

    // hop visual handled by actual position.y vs ground already

    // wheels: spin + steer
    const spin = (this.fs / 0.42) * (dt || 0.016);
    for (const w of this.wheels) w.tire.rotation.x += spin;
    let steerAng = 0;
    if (controls) {
      if (this.drifting) steerAng = this.driftDir * 0.5 + controls.steer * 0.2;
      else steerAng = controls.steer * 0.45;
    }
    this.steerVis = Utils.damp(this.steerVis, steerAng, 12, dt || 0.016);
    for (const f of this.frontWheels) f.rotation.y = this.steerVis;

    // star aura
    if (this.star) {
      const hue = (this.game.elapsed * 2) % 1;
      this.aura.material.color.setHSL(hue, 0.9, 0.6);
      this.aura.material.opacity = 0.35 + Math.sin(this.game.elapsed * 30) * 0.1;
      this.mesh.scale.setScalar(1 + Math.sin(this.game.elapsed * 20) * 0.03);
    } else {
      this.aura.material.opacity = 0;
      this.mesh.scale.setScalar(1);
    }

    // blob shadow
    this.blob.position.set(this.position.x, (this.track ? this.position.y : 0) + 0.03, this.position.z);
    const air = Utils.clamp(1 - (this.position.y - (this._groundY || this.position.y)) * 0.3, 0.4, 1);
    this.blob.material.opacity = 0.3 * air;
  };

  Kart.prototype.dispose = function () {
    this.game.scene.remove(this.mesh);
    this.game.scene.remove(this.blob);
  };

  global.Kart = Kart;
})(window);
