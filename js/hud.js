/* ============================================================
   hud.js — DOM HUD, minimap, speedometer, screens (global: HUD)
   DOM is built with createElement/textContent (no innerHTML).
   ============================================================ */
(function (global) {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function hex(c) { return c.toString(16).padStart(6, '0'); }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function mk(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function HUD() {
    this.el = {
      hud: $('hud'),
      lapCur: $('lap-cur'), lapTotal: $('lap-total'),
      posNum: $('pos-num'), posOrd: $('pos-ord'), posTotal: $('pos-total'),
      raceTime: $('race-time'), lapTime: $('lap-time'), bestLap: $('best-lap'),
      itemSlot: $('item-slot'), itemIcon: $('item-icon'),
      speedVal: $('speed-val'), gearVal: $('gear-val'),
      center: $('center-msg'), boostFlash: $('boost-flash'),
      standings: $('standings'),
      title: $('title-screen'), results: $('results-screen'),
      pause: $('pause-screen'), levelTrans: $('level-transition'),
    };
    this.minimap = $('minimap');
    this.mctx = this.minimap.getContext('2d');
    this.speedo = $('speedo-dial');
    this.sctx = this.speedo.getContext('2d');
    this._mapPts = null;
    this._lastItem = undefined;
  }

  // ---------- title pickers ----------
  HUD.prototype.buildPickers = function (chars, tracks, classes, state, onChange) {
    const charP = $('char-picker'), trackP = $('track-picker'), classP = $('class-picker');
    clear(charP); clear(trackP); clear(classP);

    chars.forEach((c, i) => {
      const d = mk('div', 'pick' + (i === state.char ? ' sel' : ''));
      const sw = mk('div', 'swatch');
      sw.style.background = 'linear-gradient(135deg,#' + hex(c.color) + ',#' + hex(c.accent) + ')';
      d.appendChild(sw);
      d.appendChild(document.createTextNode(c.name));
      d.appendChild(mk('small', null, c.stats));
      d.onclick = () => { state.char = i; this._reselect(charP, i); onChange(); };
      charP.appendChild(d);
    });
    tracks.forEach((t, i) => {
      const d = mk('div', 'pick' + (i === state.track ? ' sel' : ''));
      d.appendChild(document.createTextNode(t.name));
      d.appendChild(mk('small', null, t.laps + ' laps'));
      d.onclick = () => { state.track = i; this._reselect(trackP, i); onChange(); };
      trackP.appendChild(d);
    });
    classes.forEach((c, i) => {
      const d = mk('div', 'pick' + (i === state.cls ? ' sel' : ''));
      d.appendChild(document.createTextNode(c.name));
      d.appendChild(mk('small', null, c.label));
      d.onclick = () => { state.cls = i; this._reselect(classP, i); onChange(); };
      classP.appendChild(d);
    });
  };
  HUD.prototype._reselect = function (parent, idx) {
    [...parent.children].forEach((c, i) => c.classList.toggle('sel', i === idx));
  };

  // ---------- screen toggles ----------
  HUD.prototype.showTitle = function () { this.el.title.classList.remove('hidden'); this.el.hud.classList.add('hidden'); this.el.results.classList.add('hidden'); };
  HUD.prototype.hideTitle = function () { this.el.title.classList.add('hidden'); };
  HUD.prototype.showHud = function () { this.el.hud.classList.remove('hidden'); };
  HUD.prototype.setLoading = function (txt) { const n = $('loading-note'); if (n) n.textContent = txt; };
  HUD.prototype.enableStart = function (on) { const b = $('start-btn'); if (b) b.disabled = !on; };
  HUD.prototype.showPause = function (on) { this.el.pause.classList.toggle('hidden', !on); };

  // cinematic level-to-level reveal: themed wipe + track-name flourish
  HUD.prototype.playTransition = function (def, levelNum) {
    const el = this.el.levelTrans;
    if (!el) return;
    const num = $('lt-num'), name = $('lt-name');
    if (num) num.textContent = levelNum;
    if (name) name.textContent = def.name;
    const sky = def.sky || ['#ff9d5c', '#7a4bb0'];
    el.style.setProperty('--lt-color', sky[0]);
    el.style.setProperty('--lt-color2', sky[1] || sky[0]);
    el.classList.remove('hidden', 'play');
    void el.offsetWidth;                 // restart the CSS animation
    el.classList.add('play');
    clearTimeout(this._ltTimer);
    this._ltTimer = setTimeout(() => { el.classList.add('hidden'); el.classList.remove('play'); }, 1150);
  };

  // ---------- center messages ----------
  HUD.prototype.centerMsg = function (text, cls) {
    const c = this.el.center;
    c.textContent = text;
    c.className = (cls || '');
    c.classList.remove('pulse'); void c.offsetWidth; c.classList.add('pulse');
  };
  HUD.prototype.clearCenter = function () { this.el.center.textContent = ''; this.el.center.className = ''; };
  HUD.prototype.flashLap = function (lap, total) {
    if (lap > total) return;
    this.centerMsg('LAP ' + lap, 'small');
    setTimeout(() => { if (this.el.center.textContent === 'LAP ' + lap) this.clearCenter(); }, 900);
  };
  HUD.prototype.boostFlash = function (on) { this.el.boostFlash.classList.toggle('on', on); };

  // ---------- per-frame ----------
  HUD.prototype.update = function (player, ranked, game) {
    this.el.lapCur.textContent = player.displayLap || 1;
    this.el.lapTotal.textContent = game.totalLaps;
    const rank = player.rank;
    this.el.posNum.textContent = rank;
    this.el.posOrd.textContent = Utils.ordinal(rank);
    this.el.posTotal.textContent = '/' + ranked.length;

    this.el.raceTime.textContent = Utils.formatTime(game.raceTime);
    const curLap = game.raceTime - player.lapStartTime;
    this.el.lapTime.textContent = 'Lap ' + Utils.formatTime(Math.max(0, curLap));
    this.el.bestLap.textContent = 'Best ' + Utils.formatTime(player.bestLap);

    const kmh = Math.round(Utils.kmh(Math.abs(player.fs)));
    this.el.speedVal.textContent = kmh;
    let gear = 'N';
    if (player.fs < -0.5) gear = 'R';
    else if (Math.abs(player.fs) > 0.5) {
      const r = Math.abs(player.fs) / player.topSpeed;
      gear = String(Utils.clamp(Math.ceil(r * 6), 1, 6));
    }
    this.el.gearVal.textContent = gear;

    // item slot
    const item = player.rouletteT > 0 ? '__roll' : (player.currentItem || null);
    if (item !== this._lastItem) {
      this._lastItem = item;
      const icon = this.el.itemIcon;
      icon.classList.remove('spin', 'pop');
      if (item === '__roll') { icon.textContent = '❓'; icon.classList.add('spin'); }
      else if (item) {
        const def = global.ItemManager && ItemManager.ITEMS[item];
        icon.textContent = def ? def.icon : '';
        icon.classList.add('pop');
        setTimeout(() => icon.classList.remove('pop'), 140);
      } else icon.textContent = '';
    }

    this.boostFlash(player.boostTime > 0 || player.star);
    this._drawSpeedo(Math.abs(player.fs), player.topSpeed, player.boostTime > 0);
    this._drawMinimap(player, ranked, game);
    this._drawStandings(player, ranked);
  };

  HUD.prototype._drawSpeedo = function (speed, top, boosting) {
    const ctx = this.sctx, S = 180, cx = S / 2, cy = S / 2, r = 74;
    ctx.clearRect(0, 0, S, S);
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,.12)';
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, a1); ctx.stroke();
    const frac = Utils.clamp(speed / (top * 1.3), 0, 1);
    const aa = a0 + (a1 - a0) * frac;
    const grad = ctx.createLinearGradient(0, 0, S, S);
    grad.addColorStop(0, boosting ? '#7fd0ff' : '#ffcf33');
    grad.addColorStop(1, boosting ? '#5aa0ff' : '#ff5d3b');
    ctx.strokeStyle = grad;
    ctx.beginPath(); ctx.arc(cx, cy, r, a0, aa); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 2;
    for (let i = 0; i <= 10; i++) {
      const a = a0 + (a1 - a0) * (i / 10);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12));
      ctx.lineTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4));
      ctx.stroke();
    }
  };

  HUD.prototype._projectMap = function (track) {
    const s = track.samples;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of s) { if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x; if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z; }
    const pad = 18, W = this.minimap.width, H = this.minimap.height;
    const sx = (W - pad * 2) / (maxX - minX), sz = (H - pad * 2) / (maxZ - minZ);
    const sc = Math.min(sx, sz);
    const ox = pad + ((W - pad * 2) - (maxX - minX) * sc) / 2;
    const oz = pad + ((H - pad * 2) - (maxZ - minZ) * sc) / 2;
    this._map = { minX, minZ, sc, ox, oz };
    this._mapPts = s.map(p => ({ x: ox + (p.x - minX) * sc, y: oz + (p.z - minZ) * sc }));
  };
  HUD.prototype._mapXY = function (x, z) {
    const m = this._map;
    return { x: m.ox + (x - m.minX) * m.sc, y: m.oz + (z - m.minZ) * m.sc };
  };

  HUD.prototype._drawMinimap = function (player, ranked, game) {
    if (!this._mapPts) this._projectMap(game.track);
    const ctx = this.mctx, W = this.minimap.width, H = this.minimap.height;
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.lineWidth = 9;
    ctx.beginPath();
    this._mapPts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 2;
    ctx.stroke();
    const s0 = this._mapPts[0];
    ctx.fillStyle = '#fff'; ctx.fillRect(s0.x - 3, s0.y - 3, 6, 6);
    for (const k of game.karts) {
      const p = this._mapXY(k.position.x, k.position.z);
      ctx.beginPath();
      ctx.arc(p.x, p.y, k.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = '#' + hex(k.color);
      ctx.fill();
      if (k.isPlayer) { ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke(); }
    }
  };

  HUD.prototype._drawStandings = function (player, ranked) {
    const el = this.el.standings;
    clear(el);
    ranked.forEach((k, i) => {
      const row = mk('div', 'row' + (k.isPlayer ? ' me' : ''));
      row.appendChild(mk('span', 'p', String(i + 1)));
      const dot = mk('span', 'dot'); dot.style.background = '#' + hex(k.color);
      row.appendChild(dot);
      row.appendChild(mk('span', 'nm', k.name));
      if (k.finished) row.appendChild(document.createTextNode(' ✓'));
      el.appendChild(row);
    });
  };

  // ---------- results ----------
  HUD.prototype.showResults = function (ranked, player, game) {
    const t = $('results-table');
    clear(t);
    ranked.forEach((k, i) => {
      const row = mk('div', 'rrow' + (k.isPlayer ? ' me' : ''));
      row.appendChild(mk('span', 'rp' + (i === 0 ? ' gold' : ''), (i + 1) + Utils.ordinal(i + 1)));
      const dot = mk('span', 'rdot'); dot.style.background = '#' + hex(k.color);
      row.appendChild(dot);
      row.appendChild(mk('span', 'rnm', k.name));
      row.appendChild(mk('span', 'rt', k.finished ? Utils.formatTime(k.finishTime) : 'DNF'));
      t.appendChild(row);
    });
    $('res-total').textContent = player.finished ? Utils.formatTime(player.finishTime) : '--';
    $('res-best').textContent = Utils.formatTime(player.bestLap);
    const place = ranked.indexOf(player) + 1;
    $('results-headline').textContent = place === 1 ? 'WINNER!' : (place <= 3 ? 'PODIUM!' : 'FINISH');
    this.el.results.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
  };
  HUD.prototype.hideResults = function () { this.el.results.classList.add('hidden'); };
  HUD.prototype.resetMap = function () { this._mapPts = null; };

  global.HUD = HUD;
})(window);
