/* ============================================================
   items.js — item boxes, roulette, projectiles (global: ItemManager)
   ============================================================ */
(function (global) {
  'use strict';
  const THREE = global.THREE;

  const ITEMS = {
    boost:  { icon: '🍄', label: 'Boost',      color: 0xff5566 },
    banana: { icon: '🍌', label: 'Banana',     color: 0xffd83a },
    green:  { icon: '🟢', label: 'Green Shell', color: 0x33dd55 },
    red:    { icon: '🔴', label: 'Red Shell',   color: 0xff3322 },
    star:   { icon: '⭐', label: 'Star',        color: 0xffe04a },
  };

  function ItemManager(scene, track, game) {
    this.scene = scene;
    this.track = track;
    this.game = game;
    this.boxes = [];
    this.projectiles = [];
    this._buildBoxes();
  }

  ItemManager.ITEMS = ITEMS;

  function boxMaterial() {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#ffd23a'; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 6; g.strokeRect(8, 8, 112, 112);
    g.fillStyle = '#7a4a00'; g.font = 'bold 90px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('?', 64, 70);
    const tex = new THREE.CanvasTexture(c);
    return new THREE.MeshStandardMaterial({ map: tex, emissive: 0x553300, emissiveIntensity: 0.5, roughness: 0.4, transparent: true });
  }

  ItemManager.prototype._buildBoxes = function () {
    const mat = boxMaterial();
    const geo = new THREE.BoxGeometry(1.6, 1.6, 1.6);
    const rows = this.track.itemRows;
    rows.forEach(r => {
      const offsets = [-this.track.halfWidth * 0.5, 0, this.track.halfWidth * 0.5];
      offsets.forEach(off => {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(r.x + r.lx * off, r.y + 1.2, r.z + r.lz * off);
        m.castShadow = true;
        this.scene.add(m);
        this.boxes.push({ mesh: m, x: m.position.x, y: r.y, z: m.position.z, active: true, respawn: 0 });
      });
    });
  };

  // rank: 1 = leader ... total = last. Returns item id.
  ItemManager.prototype.roll = function (rank, total) {
    const f = total > 1 ? (rank - 1) / (total - 1) : 0; // 0 lead .. 1 last
    // weighted pools blend from "front" table to "back" table
    const w = {
      banana: Utils.lerp(40, 8, f),
      green:  Utils.lerp(34, 12, f),
      boost:  Utils.lerp(22, 30, f),
      red:    Utils.lerp(4, 30, f),
      star:   Utils.lerp(0, 20, f),
    };
    let sum = 0; for (const k in w) sum += w[k];
    let r = Math.random() * sum;
    for (const k in w) { r -= w[k]; if (r <= 0) return k; }
    return 'boost';
  };

  ItemManager.prototype.update = function (dt, karts) {
    // spin + bob boxes, handle respawn & pickups
    for (const b of this.boxes) {
      if (b.active) {
        b.mesh.rotation.y += dt * 2.4;
        b.mesh.rotation.x += dt * 1.2;
        b.mesh.position.y = b.y + 1.2 + Math.sin((b.mesh.rotation.y) * 2) * 0.12;
      } else {
        b.respawn -= dt;
        if (b.respawn <= 0) { b.active = true; b.mesh.visible = true; }
      }
    }
    for (const k of karts) {
      if (k.finished) continue;
      if (k.currentItem || k.rouletteT > 0) continue;
      for (const b of this.boxes) {
        if (!b.active) continue;
        if (Utils.distSq2(k.position.x, k.position.z, b.x, b.z) < 3.2 * 3.2 &&
            Math.abs(k.position.y - b.y) < 3) {
          b.active = false; b.mesh.visible = false; b.respawn = 3.5;
          k.beginRoulette(this.roll(k.rank, karts.length));
          if (k.isPlayer && this.game.audio) this.game.audio.itemGet();
          break;
        }
      }
    }
    this._updateProjectiles(dt, karts);
  };

  // ---- using an item ----
  ItemManager.prototype.use = function (kart, karts) {
    const id = kart.currentItem;
    if (!id) return;
    kart.currentItem = null;
    if (this.game.audio && kart.isPlayer) this.game.audio.itemUse();
    if (id === 'boost') { kart.applyBoost(1.0, 1.6); return; }
    if (id === 'star') { kart.applyStar(7.5); return; }
    if (id === 'banana') { this._dropBanana(kart); return; }
    if (id === 'green') { this._fireShell(kart, 'green', karts); return; }
    if (id === 'red') { this._fireShell(kart, 'red', karts); return; }
  };

  ItemManager.prototype._dropBanana = function (kart) {
    const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
    const x = kart.position.x - fx * 2.5;
    const z = kart.position.z - fz * 2.5;
    const surf = this.track.surfaceAt(x, z, kart.hint);
    const geo = new THREE.SphereGeometry(0.55, 8, 6);
    geo.scale(1, 0.6, 1.3);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffd83a, roughness: 0.5 });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, surf.y + 0.4, z);
    m.castShadow = true;
    this.scene.add(m);
    this.projectiles.push({ type: 'banana', mesh: m, x, y: surf.y + 0.4, z, vx: 0, vz: 0, owner: kart, life: 30, armed: 0.4 });
  };

  ItemManager.prototype._fireShell = function (kart, kind, karts) {
    const fx = Math.sin(kart.heading), fz = Math.cos(kart.heading);
    const x = kart.position.x + fx * 2.5;
    const z = kart.position.z + fz * 2.5;
    const surf = this.track.surfaceAt(x, z, kart.hint);
    const geo = new THREE.SphereGeometry(0.6, 10, 8);
    const col = kind === 'green' ? 0x2ecc40 : 0xe02516;
    const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: 0.1, emissive: col, emissiveIntensity: 0.25 });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, surf.y + 0.6, z);
    m.castShadow = true;
    this.scene.add(m);
    const spd = kind === 'green' ? 42 : 38;
    let target = null;
    if (kind === 'red') target = this._targetAhead(kart, karts);
    this.projectiles.push({
      type: kind, mesh: m, x, y: surf.y + 0.6, z,
      vx: fx * spd, vz: fz * spd, speed: spd,
      owner: kart, life: kind === 'green' ? 8 : 10, armed: 0.18,
      target, hint: kart.hint, heading: kart.heading,
    });
  };

  ItemManager.prototype._targetAhead = function (kart, karts) {
    // the kart one position ahead of shooter
    let best = null, bestGap = Infinity;
    for (const k of karts) {
      if (k === kart || k.finished) continue;
      const gap = k.totalProgress - kart.totalProgress;
      if (gap > 0 && gap < bestGap) { bestGap = gap; best = k; }
    }
    return best;
  };

  ItemManager.prototype._updateProjectiles = function (dt, karts) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.armed > 0) p.armed -= dt;
      let remove = p.life <= 0;

      if (p.type !== 'banana') {
        // homing for red
        if (p.type === 'red' && p.target && !p.target.finished) {
          const tx = p.target.position.x - p.x, tz = p.target.position.z - p.z;
          const desired = Math.atan2(tx, tz);
          p.heading = Utils.approachAngle(p.heading, desired, 3.2 * dt);
        }
        p.vx = Math.sin(p.heading) * p.speed;
        p.vz = Math.cos(p.heading) * p.speed;
        p.x += p.vx * dt; p.z += p.vz * dt;
        const surf = this.track.surfaceAt(p.x, p.z, p.hint);
        p.hint = surf.index;
        p.y = surf.y + 0.6;
        // bounce green shells off rails
        if (surf.hitWall) {
          if (p.type === 'green') {
            const nx = surf.lx, nz = surf.lz;
            const dot = p.vx * nx + p.vz * nz;
            const rvx = p.vx - 2 * dot * nx, rvz = p.vz - 2 * dot * nz;
            p.heading = Math.atan2(rvx, rvz);
            // nudge back inside
            const push = (Math.abs(surf.centerDist) - this.track.halfWidth) + 0.2;
            const sgn = Utils.sign(surf.centerDist);
            p.x -= nx * sgn * push; p.z -= nz * sgn * push;
            p.bounces = (p.bounces || 0) + 1;
            if (p.bounces > 6) remove = true;
          } else {
            remove = true; // red shell dies on wall
          }
        }
        p.mesh.rotation.x += dt * 14;
      } else {
        // banana wobble
        p.mesh.rotation.y += dt * 0.6;
      }

      // collisions with karts
      if (!remove) {
        for (const k of karts) {
          if (k.finished) continue;
          if (k === p.owner && p.armed > 0) continue;
          if (Utils.distSq2(p.x, p.z, k.position.x, k.position.z) < 1.7 * 1.7 &&
              Math.abs(p.y - k.position.y) < 3) {
            if (k.star || k.invincible) {
              // star plows through
              if (p.type !== 'banana') { remove = true; }
              continue;
            }
            k.spinout(p.type === 'banana' ? 'banana' : 'shell');
            if (this.game.particles) {
              const c = new THREE.Color(p.type === 'banana' ? 0xffd83a : (p.type === 'green' ? 0x2ecc40 : 0xff3322));
              this.game.particles.burst(k.position.x, k.position.y, k.position.z, c, 18, 7);
            }
            if (this.game.audio && (k.isPlayer || p.owner.isPlayer)) this.game.audio.spinout();
            remove = true;
            break;
          }
        }
      }

      p.mesh.position.set(p.x, p.y, p.z);
      if (remove) {
        this.scene.remove(p.mesh);
        if (p.mesh.geometry) p.mesh.geometry.dispose();
        if (p.mesh.material) p.mesh.material.dispose();
        this.projectiles.splice(i, 1);
      }
    }
  };

  ItemManager.prototype.reset = function () {
    for (const p of this.projectiles) { this.scene.remove(p.mesh); if (p.mesh.geometry) p.mesh.geometry.dispose(); if (p.mesh.material) p.mesh.material.dispose(); }
    this.projectiles.length = 0;
    for (const b of this.boxes) { b.active = true; b.mesh.visible = true; b.respawn = 0; }
  };

  global.ItemManager = ItemManager;
})(window);
