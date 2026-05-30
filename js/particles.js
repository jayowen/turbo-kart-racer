/* ============================================================
   particles.js — pooled GPU points particle system
   global: ParticleSystem
   ============================================================ */
(function (global) {
  'use strict';

  const THREE = global.THREE;

  function makeSprite() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.35, 'rgba(255,255,255,0.85)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.Texture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function ParticleSystem(scene, max) {
    this.max = max || 2000;
    this.scene = scene;
    const geo = new THREE.BufferGeometry();
    this.positions = new Float32Array(this.max * 3);
    this.colors = new Float32Array(this.max * 3);
    this.sizes = new Float32Array(this.max);
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));
    this.geo = geo;

    const mat = new THREE.PointsMaterial({
      size: 0.6,
      map: makeSprite(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    // per-particle size: swap the built-in `uniform float size` for an attribute
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('uniform float size;', 'attribute float size;');
    };
    this.mat = mat;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);

    this.pool = new Array(this.max);
    for (let i = 0; i < this.max; i++) {
      this.pool[i] = { alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, max: 1, size: 1, r: 1, g: 1, b: 1, grav: 0, drag: 0, fade: 1, grow: 0, additive: true };
    }
    this.cursor = 0;
  }

  ParticleSystem.prototype._spawn = function (o) {
    // ring-buffer allocation (overwrites oldest)
    let p = this.pool[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    p.alive = true;
    p.x = o.x; p.y = o.y; p.z = o.z;
    p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0;
    p.max = p.life = o.life || 0.6;
    p.size = o.size || 1;
    p.r = o.r; p.g = o.g; p.b = o.b;
    p.grav = o.grav || 0;
    p.drag = o.drag != null ? o.drag : 0.9;
    p.fade = o.fade != null ? o.fade : 1;
    p.grow = o.grow || 0;
    return p;
  };

  // colored drift sparks shooting backward + up
  ParticleSystem.prototype.sparks = function (x, y, z, dirx, dirz, color, n) {
    n = n || 4;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const spread = 2.2;
      this._spawn({
        x, y: y + 0.05, z,
        vx: dirx * Utils.randRange(1, 4) + Math.cos(a) * spread,
        vy: Utils.randRange(1.5, 4.5),
        vz: dirz * Utils.randRange(1, 4) + Math.sin(a) * spread,
        life: Utils.randRange(0.18, 0.4),
        size: Utils.randRange(1.4, 3.0),
        r: color.r, g: color.g, b: color.b,
        grav: -16, drag: 0.86, fade: 1.6,
      });
    }
  };

  // boost flame trail
  ParticleSystem.prototype.flame = function (x, y, z, dirx, dirz, n) {
    n = n || 3;
    for (let i = 0; i < n; i++) {
      const t = Math.random();
      const r = Utils.lerp(1, 0.4, t), g = Utils.lerp(0.7, 0.85, t), b = Utils.lerp(0.1, 1.0, t);
      this._spawn({
        x: x + Utils.randRange(-0.2, 0.2), y: y + 0.2, z: z + Utils.randRange(-0.2, 0.2),
        vx: dirx * Utils.randRange(2, 6) + Utils.randRange(-1, 1),
        vy: Utils.randRange(0.5, 2),
        vz: dirz * Utils.randRange(2, 6) + Utils.randRange(-1, 1),
        life: Utils.randRange(0.2, 0.45), size: Utils.randRange(2.5, 5),
        r, g, b, grav: 6, drag: 0.82, fade: 1.4, grow: 4,
      });
    }
  };

  // gray tire smoke (when drifting / spinning)
  ParticleSystem.prototype.smoke = function (x, y, z, n) {
    n = n || 2;
    for (let i = 0; i < n; i++) {
      const v = Utils.randRange(0.4, 0.75);
      this._spawn({
        x: x + Utils.randRange(-0.3, 0.3), y: y + 0.1, z: z + Utils.randRange(-0.3, 0.3),
        vx: Utils.randRange(-1, 1), vy: Utils.randRange(0.6, 1.6), vz: Utils.randRange(-1, 1),
        life: Utils.randRange(0.5, 1.0), size: Utils.randRange(3, 6),
        r: v, g: v, b: v, grav: 1.5, drag: 0.9, fade: 0.8, grow: 8,
      });
    }
  };

  // brown dirt when off-road
  ParticleSystem.prototype.dirt = function (x, y, z, dirx, dirz, n) {
    n = n || 2;
    for (let i = 0; i < n; i++) {
      this._spawn({
        x, y: y + 0.05, z,
        vx: -dirx * Utils.randRange(1, 3) + Utils.randRange(-1.5, 1.5),
        vy: Utils.randRange(1, 3),
        vz: -dirz * Utils.randRange(1, 3) + Utils.randRange(-1.5, 1.5),
        life: Utils.randRange(0.3, 0.6), size: Utils.randRange(1.5, 3),
        r: 0.45, g: 0.30, b: 0.16, grav: -14, drag: 0.85, fade: 1.4,
      });
    }
  };

  // burst of stars/impact
  ParticleSystem.prototype.burst = function (x, y, z, color, n, speed) {
    n = n || 16; speed = speed || 6;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Utils.randRange(0.2, 1) * speed;
      const up = Utils.randRange(1, 5);
      this._spawn({
        x, y: y + 0.4, z,
        vx: Math.cos(a) * e, vy: up, vz: Math.sin(a) * e,
        life: Utils.randRange(0.3, 0.7), size: Utils.randRange(2, 4.5),
        r: color.r, g: color.g, b: color.b, grav: -12, drag: 0.9, fade: 1.2,
      });
    }
  };

  ParticleSystem.prototype.update = function (dt) {
    const pos = this.positions, col = this.colors, sz = this.sizes;
    const pool = this.pool;
    for (let i = 0; i < this.max; i++) {
      const p = pool[i];
      const j = i * 3;
      if (!p.alive) { sz[i] = 0; continue; }
      p.life -= dt;
      if (p.life <= 0) { p.alive = false; sz[i] = 0; continue; }
      const dragf = Math.pow(p.drag, dt * 60);
      p.vx *= dragf; p.vz *= dragf;
      p.vy += p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.02) { p.y = 0.02; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
      const lifeT = p.life / p.max;
      const a = Math.min(1, lifeT * p.fade);
      pos[j] = p.x; pos[j + 1] = p.y; pos[j + 2] = p.z;
      col[j] = p.r * a; col[j + 1] = p.g * a; col[j + 2] = p.b * a;
      sz[i] = (p.size + p.grow * (1 - lifeT)) * a;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
  };

  global.ParticleSystem = ParticleSystem;
})(window);
