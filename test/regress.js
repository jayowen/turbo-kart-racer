/* Targeted regression assertions for the 10 review-confirmed fixes.
   Each asserts the FIXED behavior so a future change can't silently revert it. */
'use strict';
const { boot } = require('./harness');

let pass = 0, fail = 0;
const fails = [];
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; fails.push(name); console.log('  FAIL ' + name + (extra ? '  (' + extra + ')' : '')); }
}
function near(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-6); }

function freshRacing() {
  const h = boot();
  h.getEl('start-btn').onclick();                 // startRace -> countdown
  for (let i = 0; i < 500 && h.GAME.state !== 'racing'; i++) h.frame();
  return h;
}
const ZERO = { steer: 0, throttle: 0, brake: 0, drift: false };

// ---- fix #4: boost instant-kick raises WORLD velocity (was dead code on this.fs) ----
(function () {
  const { GAME } = freshRacing();
  const k = GAME.player;
  k.vx = k.vz = 0; k.fs = 0; k.heading = 0.7; k.boostTime = 0; k.boostPower = 0;
  const fwd0 = k.vx * Math.sin(k.heading) + k.vz * Math.cos(k.heading);
  k.applyBoost(1.0, 1.6);
  const fwd1 = k.vx * Math.sin(k.heading) + k.vz * Math.cos(k.heading);
  ok('fix4 boost kick accelerates world velocity', fwd1 > fwd0 + 5, 'fwd ' + fwd0.toFixed(2) + '->' + fwd1.toFixed(2));
})();

// ---- fix #1: boostPower resets on expiry; later weak boost doesn't inherit stale power ----
(function () {
  const { GAME } = freshRacing();
  const k = GAME.player;
  k.applyBoost(1.0, 1.6);
  ok('fix1 strong boost sets power 1.0', near(k.boostPower, 1.0));
  k.boostTime = 0.01;                                  // about to expire
  k.update(0.05, ZERO);                                // timer block zeroes both
  ok('fix1 boostPower cleared after expiry', k.boostPower === 0, 'power=' + k.boostPower);
  k.applyBoost(0.55, 0.55);                            // a later weaker boost
  ok('fix1 later boost uses its own power (no ratchet)', near(k.boostPower, 0.55), 'power=' + k.boostPower);
})();

// ---- fix #7: banana has an owner-arming window (was armed:0 -> instant self-spin) ----
(function () {
  const { GAME } = freshRacing();
  const k = GAME.player;
  k.currentItem = 'banana'; k.rouletteT = 0;
  GAME.items.use(k, GAME.karts);
  const ban = GAME.items.projectiles[GAME.items.projectiles.length - 1];
  ok('fix7 banana spawned', ban && ban.type === 'banana');
  ok('fix7 banana armed window > 0', ban && ban.armed >= 0.3, 'armed=' + (ban && ban.armed));
  // overlap owner with its own fresh banana; arming must protect it this frame
  k.spinTime = 0; k.position.x = ban.x; k.position.z = ban.z;
  GAME.items.update(0.016, GAME.karts);
  ok('fix7 owner not spun out during arming', k.spinTime === 0, 'spinTime=' + k.spinTime);
})();

// ---- fix #5: removed projectiles dispose their material (GPU leak) ----
(function () {
  const { GAME } = freshRacing();
  const k = GAME.player;
  k.currentItem = 'green'; k.rouletteT = 0;
  GAME.items.use(k, GAME.karts);
  const proj = GAME.items.projectiles[GAME.items.projectiles.length - 1];
  const matRef = proj.mesh.material;
  proj.life = 0;                                       // force removal next update
  GAME.items.update(0.016, GAME.karts);
  ok('fix5 projectile removed', GAME.items.projectiles.indexOf(proj) === -1);
  ok('fix5 projectile material disposed', matRef._disposed === true);
  // reset() also disposes any live projectiles
  k.currentItem = 'red'; k.rouletteT = 0; GAME.items.use(k, GAME.karts);
  const p2 = GAME.items.projectiles[GAME.items.projectiles.length - 1];
  const m2 = p2.mesh.material;
  GAME.items.reset();
  ok('fix5 reset() disposes projectile material', m2._disposed === true && GAME.items.projectiles.length === 0);
})();

// ---- fix #2: finishing while drifting clears drift state (stops looping skid audio) ----
(function () {
  const { GAME } = freshRacing();
  const k = GAME.karts[1];                             // an AI kart (no state side effects)
  k.finished = false;
  k.lapsCompleted = GAME.totalLaps - 1;
  k.passedHalf = true; k.prevLapT = 0.8;
  k.drifting = true; k.driftCharge = 2; k.mtLevel = 2;
  k._updateLaps({ lapT: 0.1 });                        // forward cross of start line -> finish
  ok('fix2 kart finished on final crossing', k.finished === true);
  ok('fix2 drift cleared at finish', k.drifting === false && k.mtLevel === 0);
})();

// ---- fix #3: _crashed flag is cleared by a (re)start so a transient error can't brick future races ----
(function () {
  const h = freshRacing();
  h.GAME._crashed = true;                              // simulate a prior caught frame error
  h.getEl('start-btn').onclick();                      // RACE AGAIN / restart
  ok('fix3 _crashed cleared on restart', h.GAME._crashed === false);
  const before = h.GAME.player.position.x;
  for (let i = 0; i < 250 && h.GAME.state !== 'racing'; i++) h.frame();
  // drive a few frames; loop must actually run (not be gated off by sticky _crashed)
  h.GAME.input.getControls = () => ({ steer: 0, throttle: 1, brake: 0, drift: false });
  for (let i = 0; i < 120; i++) h.frame();
  ok('fix3 sim runs after restart (kart moved)', Math.abs(h.GAME.player.position.x - before) > 0.1 || Math.abs(h.GAME.player.fs) > 1);
})();

// ---- fix #8: particle pool enlarged so the ring can't lap live particles as easily ----
(function () {
  const { GAME } = freshRacing();
  ok('fix8 particle pool raised to 4000', GAME.particles.max === 4000, 'max=' + GAME.particles.max);
})();

// ---- fix #9: race can't hang forever if the player never finishes (all-AI-finished watchdog) ----
(function () {
  const { GAME } = freshRacing();
  ok('fix9 precondition: racing', GAME.state === 'racing');
  // mark every AI finished, keep the player stuck and racing
  GAME.ai.forEach(a => { a.kart.finished = true; });
  GAME.finishCount = GAME.karts.length - 1;
  GAME.input.getControls = () => ZERO;                 // player does nothing
  let ended = false;
  for (let i = 0; i < 60 * 30; i++) {                  // up to 30s of sim
    GAME.player.position.x = 0; GAME.player.position.z = 0; GAME.player.fs = 0; // keep stuck
    GAME._update(1 / 60);                              // advance one frame of game logic
    if (GAME.player.finished) { ended = true; break; }
  }
  ok('fix9 stuck player race ends via watchdog', ended && GAME.state === 'finished', 'state=' + GAME.state + ' finished=' + GAME.player.finished);
})();

// ---- fix #10: gamepad item edge survives a transient null poll ----
(function () {
  const h = boot();
  const input = h.GAME.input;
  let pad = mkPad();
  h.sandbox.navigator.getGamepads = () => (pad ? [pad] : []);
  function mkPad() { const b = []; for (let i = 0; i < 12; i++) b.push({ pressed: false, value: 0 }); return { axes: [0, 0], buttons: b }; }
  function readEdge() { const c = input.getControls(); const e = input.consumeUseItem(); return c.useItem || e; }

  pad.buttons[2].pressed = true;                       // hold X (item)
  const a = readEdge();
  ok('fix10 first press fires item edge', a === true);
  const b = readEdge();                                // still held -> no new edge
  ok('fix10 held button does not re-fire', b === false);
  pad = null; readEdge();                              // transient null poll -> else-branch resets prev state
  pad = mkPad(); pad.buttons[2].pressed = true;        // pad back, still pressed
  const d = readEdge();
  ok('fix10 press after null poll re-fires (edge not swallowed)', d === true);
})();

// ---- fix #6: engine audio lifecycle methods are present and safe with no AudioContext ----
(function () {
  const { GAME } = boot();
  let threw = false;
  try { GAME.audio.startEngine(); GAME.audio.stopEngine(); GAME.audio.startEngine(); } catch (e) { threw = true; }
  ok('fix6 engine start/stop/start safe (no ctx)', !threw);
  ok('fix6 engine stop-timer field present', GAME.audio.hasOwnProperty('_engineStopTimer'));
})();

// ======== new features: music, level transition, faster karts ========

// ---- music: engine present, per-level themes, safe with no AudioContext ----
(function () {
  const { GAME, sandbox } = boot();
  const ME = sandbox.MusicEngine;                 // class lives in the vm sandbox, not Node scope
  ok('music engine attached', GAME.music && typeof GAME.music.tick === 'function');
  ok('music has 3 level themes', ME && Object.keys(ME.ITEMS).length === 3 &&
     !!ME.ITEMS.sunset && !!ME.ITEMS.coast && !!ME.ITEMS.mountain);
  GAME.music.setTheme('mountain');
  ok('music setTheme switches theme', GAME.music.themeId === 'mountain');
  let threw = false;
  try { GAME.music.start(); GAME.music.setIntensity(1); GAME.music.tick(); GAME.music.victory(); GAME.music.setPaused(true); GAME.music.stop(); }
  catch (e) { threw = true; }
  ok('music lifecycle safe with no ctx', !threw);
})();

// ---- level transition: startRace goes through an intro reveal, then countdown ----
(function () {
  const h = boot();
  h.getEl('start-btn').onclick();
  ok('transition: enters intro state on start', h.GAME.state === 'intro');
  // drive past the ~1s intro -> countdown
  let reachedCountdown = false;
  for (let i = 0; i < 200; i++) { h.frame(); if (h.GAME.state === 'countdown') { reachedCountdown = true; break; } }
  ok('transition: intro advances to countdown', reachedCountdown);
  // and countdown still reaches racing
  let racing = false;
  for (let i = 0; i < 400; i++) { h.frame(); if (h.GAME.state === 'racing') { racing = true; break; } }
  ok('transition: countdown advances to racing', racing);
  ok('transition: playTransition callable', typeof h.GAME.hud.playTransition === 'function');
})();

// ---- NEXT TRACK button advances the level then restarts ----
(function () {
  const h = boot();
  const before = h.GAME.sel.track;
  h.getEl('next-btn').onclick();
  ok('next-track: advanced selected track', h.GAME.sel.track === (before + 1) % 3);
  ok('next-track: started a race (intro)', h.GAME.state === 'intro');
})();

// ---- faster karts by default ----
(function () {
  const { GAME } = freshRacing();
  // player is Blaze at 150cc (classMul 1.0); baseline was 30, bumped to 34 m/s
  ok('faster karts: player top speed raised', GAME.player.topSpeed >= 33,
     'topSpeed=' + GAME.player.topSpeed.toFixed(1));
})();

// ---- review fix: music is stopped (latch cleared) before restart/menu ----
(function () {
  const h = freshRacing();
  let stops = 0; const orig = h.GAME.music.stop.bind(h.GAME.music);
  h.GAME.music.stop = function () { stops++; return orig(); };
  h.getEl('start-btn').onclick();            // RACE AGAIN/restart -> startRace
  ok('music: startRace clears playing latch via stop()', stops >= 1, 'stops=' + stops);
  h.GAME.goMenu();                            // QUIT path -> menu bed
  ok('music: goMenu clears playing latch via stop()', stops >= 2, 'stops=' + stops);
})();

// ---- review fix: pausing during the intro cinematic is a no-op ----
(function () {
  const h = boot();
  h.getEl('start-btn').onclick();
  ok('pause: intro entered', h.GAME.state === 'intro');
  h.GAME._setPause(true);
  ok('pause: pausing during intro is ignored (no desync)', h.GAME.paused === false);
})();

// ---- mobile: on-screen touch controls feed the same control vector ----
(function () {
  const { GAME } = boot();
  ok('touch: input has touch state + initTouch()', GAME.input.touch && typeof GAME.input.initTouch === 'function');
  const t = GAME.input.touch;
  t.left = true; t.gas = true;
  let c = GAME.input.getControls();
  ok('touch: steer-left + gas map through', c.steer < 0 && c.throttle === 1, 'steer=' + c.steer + ' thr=' + c.throttle);
  t.left = false; t.right = true; t.gas = false; t.brake = true; t.drift = true; t.look = true;
  c = GAME.input.getControls();
  ok('touch: right + brake + drift + look map through', c.steer > 0 && c.brake === 1 && c.drift === true && c.lookBack === true);
  t.right = false; t.brake = false; t.drift = false; t.look = false;
  GAME.input._edges.useItem = true;            // simulate item button tap
  ok('touch: item edge consumes once', GAME.input.consumeUseItem() === true && GAME.input.consumeUseItem() === false);
})();

// ---- mobile: detection flags + perf scaling + fullscreen helper are safe ----
(function () {
  const { GAME } = boot();
  ok('mobile: isTouch/lowPower flags present', typeof GAME.isTouch === 'boolean' && typeof GAME.lowPower === 'boolean');
  let threw = false; try { GAME._tryFullscreen(); } catch (e) { threw = true; }
  ok('mobile: _tryFullscreen safe (no document.documentElement in mock)', !threw);
})();

console.log('\n' + (fail === 0 ? '==== PASS ' : '==== FAIL ') + '(' + pass + ' ok, ' + fail + ' failed) ====' +
  (fail ? '\nfailed: ' + fails.join(', ') : ''));
process.exit(fail === 0 ? 0 : 1);
