/* ============================================================
   game.js — orchestrator (global: Game)
   Scene/renderer/camera, race state machine, fixed-step physics,
   kart-kart collisions, ranking, chase camera, countdown, results.
   ============================================================ */
(function (global) {
  'use strict';
  const THREE = global.THREE;

  // selectable racers (player picks one; the rest become AI)
  // top speeds bumped ~13% over the original baseline for a faster default feel
  const CHARACTERS = [
    { name: 'Blaze',   color: 0xff4533, accent: 0xffd23a, topSpeed: 34,  accel: 17, handling: 1.00, weight: 1.00, stats: 'Balanced' },
    { name: 'Volt',    color: 0x33c2ff, accent: 0xffffff, topSpeed: 32,  accel: 19, handling: 1.20, weight: 0.82, stats: 'Nimble' },
    { name: 'Titan',   color: 0x8a8f9c, accent: 0xff7a1a, topSpeed: 36,  accel: 13, handling: 0.85, weight: 1.32, stats: 'Heavy' },
    { name: 'Sprint',  color: 0xffce29, accent: 0x222428, topSpeed: 37,  accel: 14, handling: 0.92, weight: 0.95, stats: 'Speed' },
    { name: 'Vega',    color: 0xb14bff, accent: 0x33ffd0, topSpeed: 33.5, accel: 16, handling: 1.15, weight: 0.90, stats: 'Drifter' },
    { name: 'Coral',   color: 0xff5da2, accent: 0xfff0a0, topSpeed: 33,  accel: 17, handling: 1.05, weight: 0.92, stats: 'Agile' },
    { name: 'Moss',    color: 0x37e08b, accent: 0x0b3d23, topSpeed: 34.5, accel: 15, handling: 0.98, weight: 1.05, stats: 'Steady' },
    { name: 'Onyx',    color: 0x2a2f3a, accent: 0xff3344, topSpeed: 35,  accel: 15, handling: 0.95, weight: 1.10, stats: 'Power' },
  ];

  const CLASSES = [
    { name: '50cc',  label: 'Relaxed',  mul: 0.72, skill: 0.58 },
    { name: '100cc', label: 'Standard', mul: 0.86, skill: 0.72 },
    { name: '150cc', label: 'Fast',     mul: 1.00, skill: 0.83 },
    { name: '200cc', label: 'Insane',   mul: 1.16, skill: 0.92 },
  ];

  const STEP = 1 / 120;        // fixed physics step
  const MAX_STEPS = 6;

  function Game() {
    // touch / low-power detection drives on-screen controls + perf scaling
    const coarse = (typeof window.matchMedia === 'function') && window.matchMedia('(pointer: coarse)').matches;
    this.isTouch = !!coarse || ('ontouchstart' in window) || ((navigator.maxTouchPoints || 0) > 0);
    this.lowPower = this.isTouch;
    if (document.body && document.body.classList) document.body.classList.toggle('touch', this.isTouch);

    this.canvas = document.getElementById('scene');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: !this.lowPower, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.lowPower ? 1.5 : 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x05070f, 1);

    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.3, 2000);
    this.scene = null;

    this.audio = new AudioEngine();
    this.music = new MusicEngine(this.audio);
    this.input = new InputManager();
    this.hud = new HUD();

    this.state = 'menu';
    this.introT = 0;
    this.paused = false;
    this.elapsed = 0;
    this.raceTime = 0;
    this.acc = 0;
    this.finishCount = 0;
    this._crashed = false;
    this._dnfTimer = null;
    this._finishTimer = null;
    this.camMode = 0;            // 0 chase, 1 far, 2 hood
    this.fov = 70;

    this.sel = { char: 0, track: 0, cls: 2 };

    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this._camInit = false;

    this.clock = new THREE.Clock();

    this._bindUI();
    window.addEventListener('resize', () => this._onResize());
    window.addEventListener('orientationchange', () => setTimeout(() => this._onResize(), 120));

    this.hud.buildPickers(CHARACTERS, Track.DEFS, CLASSES, this.sel, () => {});
    this.hud.setLoading('ready — press START ENGINE');
    this.hud.enableStart(true);

    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  Game.prototype._bindUI = function () {
    document.getElementById('start-btn').onclick = () => this._safeStart();
    document.getElementById('again-btn').onclick = () => { this.hud.hideResults(); this._safeStart(); };
    document.getElementById('next-btn').onclick = () => {
      this.sel.track = (this.sel.track + 1) % Track.DEFS.length;
      this.hud.hideResults(); this._safeStart();
    };
    document.getElementById('menu-btn').onclick = () => this.goMenu();
    document.getElementById('resume-btn').onclick = () => this._setPause(false);
    document.getElementById('quit-btn').onclick = () => { this._setPause(false); this.goMenu(); };
  };

  Game.prototype._tryFullscreen = function () {
    if (!this.isTouch) return;
    const el = (typeof document !== 'undefined') && document.documentElement;
    if (!el) return;
    const fn = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen;
    if (fn) { try { fn.call(el); } catch (e) {} }
  };

  Game.prototype._safeStart = function () {
    this._tryFullscreen();
    try {
      this.startRace();
    } catch (e) {
      console.error('startRace failed:', e);
      this._disposeScene();
      this.hud.showTitle();
      this.hud.setLoading('error starting race: ' + e.message);
    }
  };

  Game.prototype._onResize = function () {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  // ---------------- scene lifecycle ----------------
  Game.prototype._buildScene = function (def) {
    this.scene = new THREE.Scene();
    // lights
    const hemi = new THREE.HemisphereLight(0xddeaff, def.grass, 0.55);
    this.scene.add(hemi);
    const amb = new THREE.AmbientLight(0xffffff, 0.18);
    this.scene.add(amb);
    const sun = new THREE.DirectionalLight(def.sun.color, def.sun.intensity);
    sun.castShadow = true;
    const sm = this.lowPower ? 1024 : 2048;
    sun.shadow.mapSize.set(sm, sm);
    const sc = sun.shadow.camera;
    sc.near = 1; sc.far = 400; sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70;
    sun.shadow.bias = -0.0004;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;
    this.sunDir = new THREE.Vector3(def.sun.pos[0], def.sun.pos[1], def.sun.pos[2]).normalize();
  };

  Game.prototype._disposeScene = function () {
    if (!this.scene) return;
    this.scene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
      }
    });
    this.scene = null;
    this.karts = null; this.track = null; this.items = null; this.particles = null;
    this.player = null; this.ai = null;
  };

  // ---------------- start / menu ----------------
  Game.prototype.startRace = function () {
    this.audio.resume();
    this._disposeScene();
    this.hud.hideTitle();
    this.hud.hideResults();
    this.hud.resetMap();

    const def = Track.DEFS[this.sel.track];
    const cls = CLASSES[this.sel.cls];
    this.classMul = cls.mul;
    this.totalLaps = def.laps;

    this._buildScene(def);
    this.track = new Track(this.scene, def);
    this.particles = new ParticleSystem(this.scene, 4000);
    this.items = new ItemManager(this.scene, this.track, this);

    // roster: player's pick first, others fill grid
    const order = [this.sel.char];
    for (let i = 0; i < CHARACTERS.length; i++) if (i !== this.sel.char) order.push(i);
    const grid = this.track.startGrid;
    this.karts = [];
    this.ai = [];
    for (let n = 0; n < grid.length; n++) {
      const cfg = Object.assign({}, CHARACTERS[order[n % CHARACTERS.length]]);
      cfg.isPlayer = (n === 0);
      const kart = new Kart(this, cfg);
      kart.placeAt(grid[n]);
      kart.lapStartTime = 0;
      this.karts.push(kart);
      if (n === 0) this.player = kart;
      else {
        const skill = Utils.clamp(cls.skill + Utils.randRange(-0.08, 0.06), 0.3, 0.98);
        this.ai.push(new AIController(kart, this.track, this, skill));
      }
    }

    // camera snap behind player
    this._camInit = false;
    this._updateRanking();

    // per-race reset
    this.raceTime = 0; this.finishCount = 0; this.paused = false;
    this._crashed = false; this._dnfTimer = null; this._finishTimer = null;
    this.hud.showHud();
    this.hud.showPause(false);

    // level music + cinematic level-to-level reveal, then the countdown
    this.music.stop();                 // clear the 'playing' latch so start() reseeds cleanly
    this.music.setTheme(def.id);
    this.music.start();
    this.music.setIntensity(0.5);
    this.audio.startEngine();
    this.hud.clearCenter();
    this.hud.playTransition(def, this.sel.track + 1);
    this.state = 'intro';
    this.introT = 1.0;
  };

  // the level reveal runs, then the lights go out
  Game.prototype._beginCountdown = function () {
    this.state = 'countdown';
    this.countT = 3.0; this.lastCount = 4; this.go = false; this.rocketArmed = false;
    this.hud.centerMsg('3');
    this.audio.countdownBeep(false);
  };

  Game.prototype.goMenu = function () {
    this.state = 'menu';
    this.audio.stopEngine();
    this.audio.setDrift(false, 0);
    this._disposeScene();
    // mellow menu bed (silent until the audio context is unlocked by a gesture)
    this.music.stop();                 // ensure a quit-mid-race restarts the bed cleanly
    this.music.setTheme('sunset');
    this.music.start();
    this.music.setIntensity(0.32);
    this.hud.showTitle();
    this.hud.clearCenter();
  };

  Game.prototype._setPause = function (on) {
    // intro is a brief (~1s) cinematic whose reveal runs on wall-clock; don't let
    // a pause there freeze the state machine while the banner finishes off-screen
    if (this.state !== 'racing' && this.state !== 'countdown') return;
    this.paused = on;
    this.hud.showPause(on);
    this.music.setPaused(on);
    if (on) this.audio.stopEngine(); else this.audio.startEngine();
  };

  // ---------------- finish handling ----------------
  Game.prototype.onKartFinish = function (kart) {
    kart.finishRank = ++this.finishCount;
    if (kart.isPlayer) {
      this.state = 'finished';
      this.hud.centerMsg('FINISH!', 'go');
      this.audio.finish();
      this.music.victory();
      this._finishTimer = 2.8;
    }
  };

  Game.prototype._showResults = function () {
    this._updateRanking();
    const ranked = this.ranked.slice();
    this.hud.showResults(ranked, this.player, this);
    this.audio.stopEngine();
    this.audio.setDrift(false, 0);
  };

  // ---------------- ranking ----------------
  Game.prototype._updateRanking = function () {
    const list = this.karts.slice();
    list.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    list.forEach((k, i) => k.rank = i + 1);
    this.ranked = list;
  };

  Game.prototype.rubberFor = function (kart) {
    if (!this.player || kart === this.player) return 1;
    const d = this.player.totalProgress - kart.totalProgress; // + means kart behind player
    let m = 1 + Utils.clamp(d, -0.5, 0.5) * 0.18; // behind -> faster, ahead -> slower
    return Utils.clamp(m, 0.9, 1.14);
  };

  // ---------------- main loop ----------------
  Game.prototype._loop = function () {
    requestAnimationFrame(this._loop);
    let dt = this.clock.getDelta();
    if (dt > 0.05) dt = 0.05;
    this.elapsed += dt;
    if (this.music) this.music.tick();

    // global toggles
    if (this.input.consumeMute()) this.audio.toggleMute();
    if (this.input.consumePause()) this._setPause(!this.paused);

    if (this.scene && !this._crashed) {
      try {
        if (!this.paused) this._update(dt);
        this._updateCamera(dt);
        this.renderer.render(this.scene, this.camera);
      } catch (e) {
        this._crashed = true;
        console.error('frame error (sim halted):', e);
        this.hud.centerMsg('!', 'small');
        this.hud.setLoading && this.hud.setLoading('runtime error: ' + e.message);
      }
    }
  };

  Game.prototype._update = function (dt) {
    // edges
    if (this.input.consumeCamera()) this.camMode = (this.camMode + 1) % 3;
    if (this.state === 'racing' && this.input.consumeReset()) this.player.resetToTrack();

    // ----- level intro (cinematic reveal) -----
    if (this.state === 'intro') {
      this.introT -= dt;
      const zero = { steer: 0, throttle: 0, brake: 0, drift: false };
      this._stepSim(dt, () => zero);
      this.items.update(dt, this.karts);
      this.particles.update(dt);
      this._updateRanking();
      this._updateAudio(dt, zero);
      if (this.introT <= 0) this._beginCountdown();
      return;
    }

    // ----- countdown -----
    if (this.state === 'countdown') {
      const raw = this.input.getControls();
      this.countT -= dt;
      const n = Math.ceil(this.countT);
      if (n !== this.lastCount && n > 0) {
        this.lastCount = n; this.hud.centerMsg(String(n)); this.audio.countdownBeep(false);
      }
      if (this.countT < 0.45 && this.countT > 0 && raw.throttle > 0) this.rocketArmed = true;
      if (this.countT <= 0 && !this.go) {
        this.go = true;
        this.hud.centerMsg('GO!', 'go');
        this.audio.countdownBeep(true);
        this.music.setIntensity(1);
        this.state = 'racing';
        this.raceTime = 0;
        this.karts.forEach(k => k.lapStartTime = 0);
        if (this.rocketArmed) this.player.applyBoost(0.55, 0.9);
        this.ai.forEach(a => { if (Math.random() < a.skill * 0.6) a.kart.applyBoost(0.4, 0.7); });
        setTimeout(() => { if (this.hud.el.center.textContent === 'GO!') this.hud.clearCenter(); }, 700);
      }
      // idle physics (settle) with zero controls
      const zero = { steer: 0, throttle: 0, brake: 0, drift: false };
      this._stepSim(dt, () => zero);
      this.items.update(dt, this.karts);
      this.particles.update(dt);
      this._updateRanking();
      this._updateAudio(dt, zero);
      return;
    }

    // ----- racing / finished -----
    if (this.state === 'racing') this.raceTime += dt;

    // per-frame controls
    const pCtrl = this.player.finished ? { steer: 0, throttle: 0, brake: 0, drift: false } : this.input.getControls();
    const usePlayerItem = this.input.consumeUseItem();

    // AI controls computed once per frame
    const aiCtrl = new Map();
    for (const a of this.ai) aiCtrl.set(a.kart, a.update(dt));

    // item use (once per frame)
    if (usePlayerItem && this.player.currentItem && this.player.rouletteT <= 0) this.items.use(this.player, this.karts);
    for (const a of this.ai) {
      const c = aiCtrl.get(a.kart);
      if (c.useItem && a.kart.currentItem && a.kart.rouletteT <= 0) this.items.use(a.kart, this.karts);
    }

    const controlsFor = (k) => k.isPlayer ? pCtrl : (aiCtrl.get(k) || { steer: 0, throttle: 0, brake: 0, drift: false });

    this._stepSim(dt, controlsFor);
    this.items.update(dt, this.karts);
    this.particles.update(dt);
    this._updateRanking();
    this._updateAudio(dt, pCtrl);
    this.hud.update(this.player, this.ranked, this);

    // finished screen delay
    if (this.state === 'finished' && this._finishTimer != null) {
      this._finishTimer -= dt;
      if (this._finishTimer <= 0) { this._finishTimer = null; this._showResults(); }
    }

    // safety net: if every AI has finished but the player can't (stuck/AFK),
    // end the race after a grace period instead of hanging forever
    if (this.state === 'racing' && !this.player.finished && this.finishCount >= this.karts.length - 1) {
      this._dnfTimer = (this._dnfTimer == null ? 20 : this._dnfTimer - dt);
      if (this._dnfTimer <= 0) {
        this.player.finished = true;
        this.player.finishTime = this.raceTime;
        this.state = 'finished';
        this.hud.centerMsg('FINISH!', 'go');
        this._finishTimer = 2.0;
        this._dnfTimer = null;
      }
    } else if (this._dnfTimer != null) {
      this._dnfTimer = null;
    }
  };

  Game.prototype._stepSim = function (dt, controlsFor) {
    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < MAX_STEPS) {
      const h = STEP;
      for (const k of this.karts) k.update(h, controlsFor(k));
      this._collide(h);
      this.acc -= h; steps++;
    }
    if (steps === MAX_STEPS) this.acc = 0; // avoid spiral of death
  };

  // pairwise kart collisions
  Game.prototype._collide = function (h) {
    const ks = this.karts;
    const R = 1.7;
    for (let i = 0; i < ks.length; i++) {
      for (let j = i + 1; j < ks.length; j++) {
        const a = ks[i], b = ks[j];
        let dx = a.position.x - b.position.x, dz = a.position.z - b.position.z;
        if (Math.abs(a.position.y - b.position.y) > 3) continue;
        let d = Math.hypot(dx, dz);
        if (d >= R * 2 || d < 1e-4) continue;
        const nx = dx / d, nz = dz / d;
        const overlap = R * 2 - d;
        const wa = a.weight, wb = b.weight, wsum = wa + wb;
        // separate (heavier moves less)
        a.position.x += nx * overlap * (wb / wsum);
        a.position.z += nz * overlap * (wb / wsum);
        b.position.x -= nx * overlap * (wa / wsum);
        b.position.z -= nz * overlap * (wa / wsum);
        // impulse
        const rvx = a.vx - b.vx, rvz = a.vz - b.vz;
        const vn = rvx * nx + rvz * nz;
        if (vn < 0) {
          const imp = -vn * 0.7;
          a.vx += nx * imp * (wb / wsum) * 2; a.vz += nz * imp * (wb / wsum) * 2;
          b.vx -= nx * imp * (wa / wsum) * 2; b.vz -= nz * imp * (wa / wsum) * 2;
        }
        // star bulldozes
        if (a.star && !b.star && !b.invincible) { b.spinout('shell'); a.fs *= 0.92; this._hitFx(b); }
        else if (b.star && !a.star && !a.invincible) { a.spinout('shell'); b.fs *= 0.92; this._hitFx(a); }
        else {
          a.fs *= 0.96; b.fs *= 0.96;
          if (this.audio && (a.isPlayer || b.isPlayer) && Math.abs(vn) > 8) this.audio.bump(Utils.clamp(Math.abs(vn) / 25, 0, 0.6));
        }
      }
    }
  };

  Game.prototype._hitFx = function (k) {
    if (this.particles) this.particles.burst(k.position.x, k.position.y, k.position.z, new THREE.Color(0xffe04a), 16, 6);
  };

  // ---------------- audio ----------------
  Game.prototype._updateAudio = function (dt, pCtrl) {
    if (!this.player) return;
    this.audio.updateEngine(this.player.getRpm01(), pCtrl.throttle || 0, this.player.onGround);
  };

  // ---------------- camera ----------------
  Game.prototype._updateCamera = function (dt) {
    if (!this.player) return;
    const p = this.player;
    // read look-back live (cheap)
    const lookBack = !!(this.input.keys && this.input.keys.look);

    const fwd = new THREE.Vector3(Math.sin(p.heading), 0, Math.cos(p.heading));
    let dist = 7.2, height = 3.4, look = 6;
    if (this.camMode === 1) { dist = 11; height = 5.5; look = 8; }
    else if (this.camMode === 2) { dist = 2.2; height = 2.0; look = 12; }
    if (lookBack) fwd.multiplyScalar(-1);

    const speedFrac = Utils.clamp(Math.abs(p.fs) / p.topSpeed, 0, 1);
    const boost = p.boostTime > 0;

    const desired = new THREE.Vector3(
      p.position.x - fwd.x * dist,
      p.position.y + height,
      p.position.z - fwd.z * dist
    );
    const target = new THREE.Vector3(
      p.position.x + fwd.x * look,
      p.position.y + 1.2,
      p.position.z + fwd.z * look
    );

    if (!this._camInit) { this.camPos.copy(desired); this.camLook.copy(target); this._camInit = true; }
    const lag = (this.state === 'finished') ? 2.2 : 9;
    this.camPos.x = Utils.damp(this.camPos.x, desired.x, lag, dt);
    this.camPos.y = Utils.damp(this.camPos.y, desired.y, lag, dt);
    this.camPos.z = Utils.damp(this.camPos.z, desired.z, lag, dt);
    this.camLook.x = Utils.damp(this.camLook.x, target.x, 12, dt);
    this.camLook.y = Utils.damp(this.camLook.y, target.y, 12, dt);
    this.camLook.z = Utils.damp(this.camLook.z, target.z, 12, dt);

    // keep camera above terrain
    if (this.track) {
      const cs = this.track.surfaceAt(this.camPos.x, this.camPos.z, p.hint);
      if (this.camPos.y < cs.y + 1.4) this.camPos.y = cs.y + 1.4;
    }

    // orbit slowly on finish
    if (this.state === 'finished') {
      const a = this.elapsed * 0.5;
      this.camPos.x = p.position.x + Math.cos(a) * 9;
      this.camPos.z = p.position.z + Math.sin(a) * 9;
      this.camPos.y = Utils.damp(this.camPos.y, p.position.y + 4, 2, dt);
      this.camLook.set(p.position.x, p.position.y + 1, p.position.z);
    }

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    // FOV widens with speed / boost
    const targetFov = 68 + speedFrac * 12 + (boost ? 9 : 0) + (this.camMode === 2 ? 6 : 0);
    this.fov = Utils.damp(this.fov, targetFov, 6, dt);
    if (Math.abs(this.camera.fov - this.fov) > 0.05) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }

    // sun follows player for crisp local shadows
    if (this.sun) {
      this.sun.position.set(
        p.position.x + this.sunDir.x * 120,
        p.position.y + this.sunDir.y * 120,
        p.position.z + this.sunDir.z * 120
      );
      this.sun.target.position.copy(p.position);
      this.sun.target.updateMatrixWorld();
    }
  };

  global.Game = Game;

  window.addEventListener('DOMContentLoaded', () => {
    try {
      window.GAME = new Game();
    } catch (e) {
      console.error(e);
      const n = document.getElementById('loading-note');
      if (n) n.textContent = 'error: ' + e.message;
    }
  });
})(window);
