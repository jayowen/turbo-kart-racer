/* ============================================================
   track.js — procedural circuit (global: Track)
   Builds road ribbon, curbs, guardrails, start gantry, scenery,
   and exposes the spatial query API used by kart physics + AI:
     track.getProgress(x, z, hint) -> {index, lapT, centerDist, y, roadYaw, ...}
   ============================================================ */
(function (global) {
  'use strict';
  const THREE = global.THREE;
  const V3 = THREE.Vector3;

  // ---- track definitions: control points [x, z, y(elevation)] ----
  const DEFS = [
    {
      id: 'sunset',
      name: 'Sunset Circuit',
      laps: 3,
      width: 13,
      grass: 0x2f7d3a, grassEdge: 0x276b32,
      sky: ['#ff9d5c', '#7a4bb0', '#241342'],
      fog: 0x6a4a78, fogDensity: 0.0045,
      sun: { color: 0xfff2d0, pos: [-120, 90, 60], intensity: 1.25 },
      points: [
        [0, -120, 0], [70, -110, 1], [115, -55, 3], [110, 10, 2], [70, 55, 0],
        [95, 110, 4], [60, 160, 7], [-10, 165, 5], [-55, 120, 2], [-40, 60, 0],
        [-90, 25, 3], [-120, -40, 6], [-80, -100, 2], [-30, -135, 0],
      ],
      trees: 'palm',
    },
    {
      id: 'coast',
      name: 'Coast Loop',
      laps: 3,
      width: 14,
      grass: 0x3aa06a, grassEdge: 0x2f8a59,
      sky: ['#9fd8ff', '#4a9fe0', '#15486e'],
      fog: 0x9fd0ee, fogDensity: 0.0032,
      sun: { color: 0xffffff, pos: [100, 120, -40], intensity: 1.35 },
      points: [
        [0, -100, 0], [60, -95, 0], [120, -60, 0], [140, 10, 0], [105, 70, 0],
        [40, 80, 0], [10, 130, 0], [-60, 150, 0], [-120, 110, 0], [-140, 40, 0],
        [-100, -20, 0], [-120, -90, 0], [-60, -120, 0],
      ],
      trees: 'pine',
    },
    {
      id: 'mountain',
      name: 'Mountain Pass',
      laps: 3,
      width: 12,
      grass: 0x4a6b3a, grassEdge: 0x3c5a30,
      sky: ['#cfe4ff', '#7fa6d8', '#3a5680'],
      fog: 0xbcd0e8, fogDensity: 0.0050,
      sun: { color: 0xfff4e0, pos: [-90, 140, 90], intensity: 1.3 },
      points: [
        [0, -110, 0], [55, -120, 6], [110, -80, 14], [120, -10, 20], [85, 45, 12],
        [120, 100, 4], [70, 150, 10], [0, 140, 16], [-55, 165, 8], [-110, 120, 18],
        [-95, 50, 24], [-130, -10, 14], [-95, -70, 4], [-45, -120, 0],
      ],
      trees: 'pine',
    },
  ];

  function skyTexture(colors) {
    const c = document.createElement('canvas');
    c.width = 16; c.height = 256;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 256);
    grd.addColorStop(0, colors[0]);
    grd.addColorStop(0.5, colors[1]);
    grd.addColorStop(1, colors[2]);
    g.fillStyle = grd; g.fillRect(0, 0, 16, 256);
    const t = new THREE.CanvasTexture(c);
    t.needsUpdate = true;
    return t;
  }

  function checkerTexture(size, squares, a, b) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const s = size / squares;
    for (let y = 0; y < squares; y++)
      for (let x = 0; x < squares; x++) {
        g.fillStyle = ((x + y) & 1) ? a : b;
        g.fillRect(x * s, y * s, s, s);
      }
    const t = new THREE.CanvasTexture(c);
    t.needsUpdate = true;
    return t;
  }

  function Track(scene, def) {
    this.scene = scene;
    this.def = def;
    this.halfWidth = def.width / 2;
    this.laps = def.laps;
    this.group = new THREE.Group();
    scene.add(this.group);

    this._buildCurve();
    this._buildSamples();
    this._buildSky();
    this._buildGround();
    this._buildRoad();
    this._buildStartLine();
    this._buildScenery();
    this._buildGrid();
    this._buildItemBoxLayout();
  }

  Track.prototype._buildCurve = function () {
    const pts = this.def.points.map(p => new V3(p[0], p[2] || 0, p[1]));
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.5);
  };

  // dense, ~uniform arc-length samples with planar tangent + left normal
  Track.prototype._buildSamples = function () {
    const N = 600;
    this.N = N;
    const positions = this.curve.getSpacedPoints(N); // N+1 pts, last == first
    positions.pop(); // drop duplicate closing point
    this.samples = [];
    let cum = 0;
    for (let i = 0; i < N; i++) {
      const p = positions[i];
      const nxt = positions[(i + 1) % N];
      let tx = nxt.x - p.x, tz = nxt.z - p.z;
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl; tz /= tl;
      // left = tangent rotated +90 about Y: (tx,tz)->(tz,-tx)
      const lx = tz, lz = -tx;
      const seg = p.distanceTo(nxt);
      this.samples.push({ x: p.x, y: p.y, z: p.z, tx, tz, lx, lz, s: cum, seg, i });
      cum += seg;
    }
    this.length = cum;
    // smooth tangents (avg neighbors) for stable headings
    const sm = this.samples.map(s => ({ tx: s.tx, tz: s.tz }));
    for (let i = 0; i < N; i++) {
      const a = sm[(i - 1 + N) % N], b = sm[i], c = sm[(i + 1) % N];
      let tx = a.tx + b.tx * 2 + c.tx, tz = a.tz + b.tz * 2 + c.tz;
      const l = Math.hypot(tx, tz) || 1;
      this.samples[i].tx = tx / l; this.samples[i].tz = tz / l;
      this.samples[i].lx = tz / l; this.samples[i].lz = -tx / l;
      this.samples[i].yaw = Math.atan2(this.samples[i].tx, this.samples[i].tz);
    }
  };

  Track.prototype._buildSky = function () {
    const tex = skyTexture(this.def.sky);
    const geo = new THREE.SphereGeometry(900, 32, 16);
    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false });
    this.sky = new THREE.Mesh(geo, mat);
    this.scene.add(this.sky);
    this.scene.fog = new THREE.FogExp2(this.def.fog, this.def.fogDensity);
  };

  Track.prototype._buildGround = function () {
    const geo = new THREE.PlaneGeometry(2400, 2400, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: this.def.grass, roughness: 1, metalness: 0 });
    const ground = new THREE.Mesh(geo, mat);
    ground.position.y = -0.05;
    ground.receiveShadow = true;
    this.scene.add(ground);
  };

  Track.prototype._buildRoad = function () {
    const N = this.N, hw = this.halfWidth;
    const s = this.samples;
    // road surface
    const verts = [], uvs = [], idx = [];
    const curbVerts = [], curbCols = [], curbIdx = [];
    const railL = [], railR = [];
    const curbW = 1.4, railH = 1.0, railOut = 0.6;

    for (let i = 0; i <= N; i++) {
      const a = s[i % N];
      const lx = a.lx, lz = a.lz;
      // road edges
      verts.push(a.x + lx * hw, a.y + 0.02, a.z + lz * hw);
      verts.push(a.x - lx * hw, a.y + 0.02, a.z - lz * hw);
      const u = a.s / 12;
      uvs.push(0, u, 1, u);

      // curbs (just outside road edge)
      const cInner = hw, cOuter = hw + curbW;
      curbVerts.push(a.x + lx * cInner, a.y + 0.04, a.z + lz * cInner);
      curbVerts.push(a.x + lx * cOuter, a.y + 0.04, a.z + lz * cOuter);
      curbVerts.push(a.x - lx * cInner, a.y + 0.04, a.z - lz * cInner);
      curbVerts.push(a.x - lx * cOuter, a.y + 0.04, a.z - lz * cOuter);
      const stripe = (Math.floor(a.s / 3) & 1) ? [0.85, 0.1, 0.12] : [0.95, 0.95, 0.95];
      for (let k = 0; k < 4; k++) curbCols.push(stripe[0], stripe[1], stripe[2]);

      // guardrail base points
      const ro = hw + curbW + railOut;
      railL.push({ x: a.x + lx * ro, y: a.y, z: a.z + lz * ro });
      railR.push({ x: a.x - lx * ro, y: a.y, z: a.z - lz * ro });
    }

    for (let i = 0; i < N; i++) {
      const a = i * 2, b = i * 2 + 1, c = a + 2, d = b + 2;
      idx.push(a, c, b, b, c, d);
      const q = i * 4;
      // left curb strip
      curbIdx.push(q, q + 4, q + 1, q + 1, q + 4, q + 5);
      // right curb strip
      curbIdx.push(q + 2, q + 3, q + 6, q + 3, q + 7, q + 6);
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    roadGeo.setIndex(idx);
    roadGeo.computeVertexNormals();
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x35373d, roughness: 0.85, metalness: 0.05 });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.receiveShadow = true;
    this.group.add(road);

    // center dashed line
    this._buildCenterLine();

    const curbGeo = new THREE.BufferGeometry();
    curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbVerts, 3));
    curbGeo.setAttribute('color', new THREE.Float32BufferAttribute(curbCols, 3));
    curbGeo.setIndex(curbIdx);
    curbGeo.computeVertexNormals();
    const curbMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
    const curb = new THREE.Mesh(curbGeo, curbMat);
    curb.receiveShadow = true;
    this.group.add(curb);

    this._buildRail(railL, railH);
    this._buildRail(railR, railH);
  };

  Track.prototype._buildCenterLine = function () {
    const N = this.N, s = this.samples;
    const verts = [], idx = []; let vi = 0;
    const w = 0.25;
    for (let i = 0; i < N; i += 2) { // dashed
      const a = s[i], b = s[(i + 1) % N];
      [a, b].forEach(p => {
        verts.push(p.x + p.lx * w, p.y + 0.05, p.z + p.lz * w);
        verts.push(p.x - p.lx * w, p.y + 0.05, p.z - p.lz * w);
      });
      idx.push(vi, vi + 2, vi + 1, vi + 1, vi + 2, vi + 3);
      vi += 4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({ color: 0xf2e9c8 });
    this.group.add(new THREE.Mesh(geo, mat));
  };

  Track.prototype._buildRail = function (line, h) {
    const N = line.length - 1;
    const verts = [], idx = []; let vi = 0;
    for (let i = 0; i <= N; i++) {
      const p = line[i % line.length];
      verts.push(p.x, p.y + 0.1, p.z);
      verts.push(p.x, p.y + h, p.z);
    }
    for (let i = 0; i < N; i++) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xc9ccd6, roughness: 0.4, metalness: 0.6, side: THREE.DoubleSide });
    const m = new THREE.Mesh(geo, mat);
    this.group.add(m);
    // posts
    const postGeo = new THREE.CylinderGeometry(0.12, 0.12, h, 6);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x8a8f9c, roughness: 0.6, metalness: 0.5 });
    for (let i = 0; i < line.length; i += 6) {
      const p = line[i];
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(p.x, p.y + h / 2, p.z);
      post.castShadow = true;
      this.group.add(post);
    }
  };

  Track.prototype._buildStartLine = function () {
    const s0 = this.samples[0];
    const hw = this.halfWidth;
    const tex = checkerTexture(128, 8, '#111', '#fff');
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(this.def.width / 2, 1.2);
    const geo = new THREE.PlaneGeometry(this.def.width, 3);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
    const line = new THREE.Mesh(geo, mat);
    line.position.set(s0.x, s0.y + 0.06, s0.z);
    line.rotation.y = s0.yaw;
    this.group.add(line);
    this.startPos = new V3(s0.x, s0.y, s0.z);

    // gantry
    const postGeo = new THREE.BoxGeometry(0.8, 8, 0.8);
    const postMat = new THREE.MeshStandardMaterial({ color: 0xb03030, roughness: 0.5 });
    const lx = s0.lx, lz = s0.lz;
    [-(hw + 1.5), (hw + 1.5)].forEach(off => {
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(s0.x + lx * off, s0.y + 4, s0.z + lz * off);
      post.castShadow = true;
      this.group.add(post);
    });
    const beamGeo = new THREE.BoxGeometry(this.def.width + 3.6, 1.6, 1.2);
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.6 });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(s0.x, s0.y + 7.6, s0.z);
    beam.rotation.y = s0.yaw;
    beam.castShadow = true;
    this.group.add(beam);
    // banner text
    const bc = document.createElement('canvas'); bc.width = 512; bc.height = 96;
    const bg = bc.getContext('2d');
    bg.fillStyle = '#2a2f3a'; bg.fillRect(0, 0, 512, 96);
    bg.fillStyle = '#ffcf33'; bg.font = 'bold 56px Arial'; bg.textAlign = 'center'; bg.textBaseline = 'middle';
    bg.fillText('START / FINISH', 256, 50);
    const bt = new THREE.CanvasTexture(bc);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(this.def.width + 3, 1.5),
      new THREE.MeshBasicMaterial({ map: bt }));
    banner.position.set(s0.x, s0.y + 7.6, s0.z + 0.65);
    banner.rotation.y = s0.yaw;
    this.group.add(banner);
  };

  Track.prototype._buildScenery = function () {
    const treeType = this.def.trees;
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.9 });
    const leafMat = new THREE.MeshStandardMaterial({ color: treeType === 'palm' ? 0x2e8b3d : 0x1f6b32, roughness: 0.9 });
    const N = this.N, s = this.samples;
    const group = new THREE.Group();
    for (let i = 0; i < N; i += 7) {
      const a = s[i];
      [1, -1].forEach(side => {
        if (Math.random() > 0.55) return;
        const off = this.halfWidth + Utils.randRange(6, 26);
        const x = a.x + a.lx * off * side;
        const z = a.z + a.lz * off * side;
        const t = new THREE.Group();
        const h = Utils.randRange(3, 6);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.5, h, 6), trunkMat);
        trunk.position.y = h / 2; trunk.castShadow = true;
        t.add(trunk);
        if (treeType === 'palm') {
          for (let f = 0; f < 6; f++) {
            const frond = new THREE.Mesh(new THREE.ConeGeometry(0.4, 3.5, 4), leafMat);
            frond.position.y = h; frond.rotation.z = Math.PI / 2.6;
            frond.rotation.y = (f / 6) * Math.PI * 2;
            frond.castShadow = true;
            t.add(frond);
          }
        } else {
          for (let c = 0; c < 3; c++) {
            const cone = new THREE.Mesh(new THREE.ConeGeometry(2.2 - c * 0.5, 2.8, 7), leafMat);
            cone.position.y = h + c * 1.6; cone.castShadow = true;
            t.add(cone);
          }
        }
        t.position.set(x, a.y, z);
        t.scale.setScalar(Utils.randRange(0.8, 1.4));
        group.add(t);
      });
    }
    this.scene.add(group);
  };

  // 2-wide staggered starting grid behind the line
  Track.prototype._buildGrid = function () {
    const s = this.samples;
    const grid = [];
    const rowGap = 5.0, colOff = this.halfWidth * 0.42;
    for (let n = 0; n < 8; n++) {
      const row = Math.floor(n / 2);
      const col = (n % 2) ? 1 : -1;
      // walk backward from start by arc length
      const back = 6 + row * rowGap;
      const si = this._indexAtArc(-back);
      const a = s[si];
      grid.push({
        x: a.x + a.lx * colOff * col,
        y: a.y,
        z: a.z + a.lz * colOff * col,
        yaw: a.yaw,
        index: si,
      });
    }
    this.startGrid = grid;
  };

  Track.prototype._indexAtArc = function (arc) {
    // arc can be negative; find sample whose cumulative s ~ target (mod length)
    let target = ((arc % this.length) + this.length) % this.length;
    // binary-ish: samples have s ascending
    const s = this.samples;
    let lo = 0, hi = s.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (s[mid].s < target) lo = mid + 1; else hi = mid;
    }
    return lo % s.length;
  };

  Track.prototype._buildItemBoxLayout = function () {
    // arc-length fractions where rows of item boxes sit
    this.itemRows = [0.18, 0.42, 0.66, 0.88].map(f => {
      const si = this._indexAtArc(f * this.length);
      const a = this.samples[si];
      return { x: a.x, y: a.y, z: a.z, lx: a.lx, lz: a.lz };
    });
  };

  // ---- spatial query: nearest sample to (x,z) using a hint index ----
  Track.prototype.getProgress = function (x, z, hint) {
    const s = this.samples, N = this.N;
    let best = -1, bestD = Infinity;
    if (hint != null) {
      const W = 40;
      for (let k = -W; k <= W; k++) {
        const i = ((hint + k) % N + N) % N;
        const d = Utils.distSq2(x, z, s[i].x, s[i].z);
        if (d < bestD) { bestD = d; best = i; }
      }
      // safety: if surprisingly far, fall through to global
      if (bestD > 60 * 60) { best = -1; }
    }
    if (best < 0) {
      bestD = Infinity;
      for (let i = 0; i < N; i++) {
        const d = Utils.distSq2(x, z, s[i].x, s[i].z);
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    const a = s[best];
    // refine: project onto segment to next sample for sub-index t and height
    const nxt = s[(best + 1) % N];
    const dx = nxt.x - a.x, dz = nxt.z - a.z;
    const segLen2 = dx * dx + dz * dz || 1;
    let proj = ((x - a.x) * dx + (z - a.z) * dz) / segLen2;
    proj = Utils.clamp(proj, -0.5, 1.5);
    const cy = Utils.lerp(a.y, nxt.y, Utils.clamp(proj, 0, 1));
    // signed lateral distance (+ = left of road dir)
    const centerDist = (x - a.x) * a.lx + (z - a.z) * a.lz;
    const lapT = (best + Utils.clamp(proj, 0, 1)) / N;
    return {
      index: best,
      lapT,
      centerDist,
      y: cy,
      roadYaw: a.yaw,
      tx: a.tx, tz: a.tz, lx: a.lx, lz: a.lz,
      cx: a.x, cz: a.z,
    };
  };

  // surface helper for physics: how far off the road, wall clamp
  Track.prototype.surfaceAt = function (x, z, hint) {
    const p = this.getProgress(x, z, hint);
    const ad = Math.abs(p.centerDist);
    p.onRoad = ad <= this.halfWidth + 0.6;        // includes curb lip
    p.offDepth = Math.max(0, ad - this.halfWidth); // how far into grass
    p.wallLimit = this.halfWidth + 1.4 + 0.6;      // curb + rail offset
    p.hitWall = ad >= p.wallLimit;
    return p;
  };

  Track.DEFS = DEFS;
  global.Track = Track;
})(window);
