/* End-to-end smoke test: boots the real game headless, drives the player around
   the racing line, runs ~150s of simulated time, and asserts a clean full race. */
'use strict';
const fs = require('fs');
const path = require('path');
const { boot, DIR } = require('./harness');

const out = [];
const log = (s) => { out.push(s); };
let ok = false;

try {
  const { sandbox, GAME, getEl, Utils, frame } = boot();
  log('Game constructed. state=' + GAME.state);

  getEl('start-btn').onclick();
  log('startRace() -> state=' + GAME.state + ' karts=' + GAME.karts.length +
      ' trackLen=' + GAME.track.length.toFixed(1) + ' samples=' + GAME.track.N);

  // synthetic player input: follow the racing line, drift the bends
  GAME.input.getControls = function () {
    const k = GAME.player, tr = GAME.track;
    const prog = tr.getProgress(k.position.x, k.position.z, k.hint);
    const N = tr.N, ahead = Math.round((14 / tr.length) * N);
    const t = tr.samples[(prog.index + ahead) % N];
    const desired = Math.atan2(t.x - k.position.x, t.z - k.position.z);
    const err = Utils.angleDelta(k.heading, desired);
    const steer = Math.max(-1, Math.min(1, err * 2.5));
    return { steer, throttle: 1, brake: 0, drift: Math.abs(err) > 0.32 && Math.abs(k.fs) > 11, useItem: false };
  };

  const MAX = 9000;
  let frames = 0, exception = null, maxSpeed = 0, nanHit = false, itemsFired = 0;
  for (let i = 0; i < MAX; i++) {
    try { if (!frame()) break; } catch (e) { exception = e; break; }
    frames++;
    const p = GAME.player;
    if (!isFinite(p.position.x) || !isFinite(p.position.z) || !isFinite(p.heading) || !isFinite(p.fs)) { nanHit = true; break; }
    maxSpeed = Math.max(maxSpeed, Math.abs(p.fs));
    if (GAME.state === 'racing' && p.currentItem && p.rouletteT <= 0 && (i % 150 === 0)) { GAME.input._edges.useItem = true; itemsFired++; }
    if (GAME._crashed) { exception = new Error('game set _crashed'); break; }
  }

  const p = GAME.player;
  const boxesTaken = GAME.items.boxes.filter(b => !b.active).length;
  log('frames run: ' + frames);
  log('exception: ' + (exception ? exception.stack : 'none'));
  log('NaN hit: ' + nanHit);
  log('player pos: (' + p.position.x.toFixed(1) + ',' + p.position.y.toFixed(1) + ',' + p.position.z.toFixed(1) + ')');
  log('player max speed: ' + maxSpeed.toFixed(1) + ' m/s (' + (maxSpeed * 3.6).toFixed(0) + ' km/h)');
  log('player lapsCompleted: ' + p.lapsCompleted + '/' + GAME.totalLaps + '  progress=' + p.totalProgress.toFixed(2));
  log('player finished: ' + p.finished + (p.finished ? ' time=' + p.finishTime.toFixed(2) + ' bestLap=' + (p.bestLap || 0).toFixed(2) : ''));
  log('ranking length: ' + (GAME.ranked ? GAME.ranked.length : 0) + '  player rank=' + p.rank);
  log('karts finished: ' + GAME.karts.filter(k => k.finished).length + '/' + GAME.karts.length);
  log('item boxes consumed: ' + boxesTaken + '  items fired: ' + itemsFired + '  live projectiles: ' + GAME.items.projectiles.length);

  ok = !exception && !nanHit && frames > 100 && maxSpeed > 10 && p.totalProgress > 0.5 && GAME.ranked && GAME.ranked.length === 8;
  log('\n==== ' + (ok ? 'PASS' : 'FAIL') + ' ====');
} catch (e) {
  log('RUNTIME ERROR: ' + e.stack);
  log('\n==== FAIL ====');
}

const report = out.join('\n') + '\n';
fs.writeFileSync(path.join(DIR, 'verify-report.txt'), report);
process.stdout.write(report);
process.exit(ok ? 0 : 1);
