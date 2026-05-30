/* ============================================================
   input.js — keyboard + gamepad (global: InputManager)
   getControls() -> {steer,throttle,brake,drift,useItem,lookBack}
   plus edge events consumed via consume*() methods.
   ============================================================ */
(function (global) {
  'use strict';

  function InputManager() {
    this.keys = {};
    this.touch = { left: false, right: false, gas: false, brake: false, drift: false, look: false };
    this._edges = { useItem: false, reset: false, camera: false, pause: false, mute: false };
    this._prevUseBtn = false;
    this._bind();
    this.initTouch();
  }

  // wire the on-screen controls (#t-*). Pointer events cover touch + mouse and
  // support multi-touch (each button gets its own pointer), so both thumbs work.
  InputManager.prototype.initTouch = function () {
    const self = this;
    const el = (id) => (typeof document !== 'undefined' && document.getElementById) ? document.getElementById(id) : null;
    function press(e, on) { if (e && e.preventDefault) e.preventDefault(); }
    function hold(id, key) {
      const node = el(id); if (!node) return;
      const down = (e) => { press(e); self.touch[key] = true; node.classList.add('pressed'); };
      const up = (e) => { press(e); self.touch[key] = false; node.classList.remove('pressed'); };
      node.addEventListener('pointerdown', down);
      node.addEventListener('pointerup', up);
      node.addEventListener('pointercancel', up);
      node.addEventListener('pointerleave', up);
      node.addEventListener('lostpointercapture', up);
    }
    function tap(id, fn) {
      const node = el(id); if (!node) return;
      node.addEventListener('pointerdown', (e) => { press(e); fn(); node.classList.add('pressed'); });
      const clr = () => node.classList.remove('pressed');
      node.addEventListener('pointerup', clr);
      node.addEventListener('pointercancel', clr);
      node.addEventListener('pointerleave', clr);
    }
    hold('t-left', 'left'); hold('t-right', 'right');
    hold('t-gas', 'gas'); hold('t-brake', 'brake');
    hold('t-drift', 'drift'); hold('t-look', 'look');
    tap('t-item', () => { self._edges.useItem = true; });
    tap('t-pause', () => { self._edges.pause = true; });
    tap('t-mute', () => { self._edges.mute = true; });
    tap('t-cam', () => { self._edges.camera = true; });
    tap('t-reset', () => { self._edges.reset = true; });
  };

  InputManager.prototype._bind = function () {
    const map = {
      ArrowUp: 'up', KeyW: 'up',
      ArrowDown: 'down', KeyS: 'down',
      ArrowLeft: 'left', KeyA: 'left',
      ArrowRight: 'right', KeyD: 'right',
      Space: 'drift',
      ShiftLeft: 'item', ShiftRight: 'item', ControlLeft: 'item', Enter: 'item',
      KeyR: 'reset', KeyC: 'camera', KeyP: 'pause', KeyM: 'mute',
      KeyB: 'look', Backspace: 'look',
    };
    window.addEventListener('keydown', (e) => {
      const a = map[e.code];
      if (!a) return;
      if (['up', 'down', 'left', 'right', 'drift', 'item'].includes(a) ||
          ['reset', 'camera', 'pause', 'mute'].includes(a)) e.preventDefault();
      if (!this.keys[a]) {
        // rising edge
        if (a === 'item') this._edges.useItem = true;
        if (a === 'reset') this._edges.reset = true;
        if (a === 'camera') this._edges.camera = true;
        if (a === 'pause') this._edges.pause = true;
        if (a === 'mute') this._edges.mute = true;
      }
      this.keys[a] = true;
    }, { passive: false });

    window.addEventListener('keyup', (e) => {
      const a = map[e.code];
      if (a) this.keys[a] = false;
    });

    window.addEventListener('blur', () => { this.keys = {}; });
  };

  InputManager.prototype._gamepad = function () {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < pads.length; i++) {
      if (pads[i]) return pads[i];
    }
    return null;
  };

  InputManager.prototype.getControls = function () {
    let steer = 0, throttle = 0, brake = 0, drift = false, useItem = false, lookBack = false;

    // keyboard
    if (this.keys.left) steer -= 1;
    if (this.keys.right) steer += 1;
    if (this.keys.up) throttle = 1;
    if (this.keys.down) brake = 1;
    if (this.keys.drift) drift = true;
    if (this.keys.look) lookBack = true;

    // touch overlay (on-screen buttons)
    if (this.touch.left) steer -= 1;
    if (this.touch.right) steer += 1;
    if (this.touch.gas) throttle = 1;
    if (this.touch.brake) brake = 1;
    if (this.touch.drift) drift = true;
    if (this.touch.look) lookBack = true;

    // gamepad overlay
    const gp = this._gamepad();
    if (gp) {
      const lx = gp.axes[0] || 0;
      if (Math.abs(lx) > 0.12) steer = Utils.clamp(steer + lx, -1, 1);
      const rt = gp.buttons[7] ? gp.buttons[7].value : 0; // RT throttle
      const lt = gp.buttons[6] ? gp.buttons[6].value : 0; // LT brake
      const aBtn = gp.buttons[0] && gp.buttons[0].pressed; // A throttle
      const bBtn = gp.buttons[1] && gp.buttons[1].pressed; // B brake
      throttle = Math.max(throttle, rt, aBtn ? 1 : 0);
      brake = Math.max(brake, lt, bBtn ? 1 : 0);
      if ((gp.buttons[5] && gp.buttons[5].pressed) || (gp.buttons[10] && gp.buttons[10].pressed)) drift = true; // RB / L3
      // item: X (2) or LB (4), edge-detected
      const useBtn = (gp.buttons[2] && gp.buttons[2].pressed) || (gp.buttons[4] && gp.buttons[4].pressed);
      if (useBtn && !this._prevUseBtn) this._edges.useItem = true;
      this._prevUseBtn = useBtn;
      if (gp.buttons[3] && gp.buttons[3].pressed) lookBack = true; // Y
    } else {
      // no pad this frame (transient null poll / disconnect): reset the item
      // edge state so the next genuine press still registers as a rising edge
      this._prevUseBtn = false;
    }

    steer = Utils.clamp(steer, -1, 1);
    useItem = this._edges.useItem;
    return { steer, throttle, brake, drift, useItem, lookBack };
  };

  // consume one-shot edges (call once per frame after reading)
  InputManager.prototype.consumeUseItem = function () { const v = this._edges.useItem; this._edges.useItem = false; return v; };
  InputManager.prototype.consumeReset = function () { const v = this._edges.reset; this._edges.reset = false; return v; };
  InputManager.prototype.consumeCamera = function () { const v = this._edges.camera; this._edges.camera = false; return v; };
  InputManager.prototype.consumePause = function () { const v = this._edges.pause; this._edges.pause = false; return v; };
  InputManager.prototype.consumeMute = function () { const v = this._edges.mute; this._edges.mute = false; return v; };

  global.InputManager = InputManager;
})(window);
