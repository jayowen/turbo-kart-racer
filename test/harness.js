/* Shared headless test harness: mocks WebGL/canvas/DOM and runs the REAL game
   logic (spline, physics, laps, items, AI, ranking, loop) in a vm sandbox.
   Used by smoke.js (end-to-end race) and regress.js (targeted fix assertions). */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const DIR = path.resolve(__dirname, '..');

function makeGradient() { return { addColorStop() {} }; }
function makeCtx() {
  const noop = () => {};
  return {
    canvas: null, clearRect: noop, fillRect: noop, strokeRect: noop, beginPath: noop,
    closePath: noop, arc: noop, moveTo: noop, lineTo: noop, stroke: noop, fill: noop,
    fillText: noop, save: noop, restore: noop, translate: noop, rotate: noop, scale: noop,
    setTransform: noop, createLinearGradient: makeGradient, createRadialGradient: makeGradient,
    getImageData: () => ({ data: [] }), fillStyle: '#000', strokeStyle: '#000', lineWidth: 1,
    lineCap: 'butt', lineJoin: 'miter', font: '10px', textAlign: 'left', textBaseline: 'alphabetic',
  };
}
function makeEl(tag) {
  const el = {
    tagName: tag, className: '', textContent: '', value: '', disabled: false, width: 300,
    height: 150, style: { setProperty() {}, getPropertyValue() { return ''; }, removeProperty() {} },
    children: [], onclick: null,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild(c) { this.children.push(c); return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; },
    setAttribute() {}, addEventListener() {}, getContext() { return this._ctx || (this._ctx = makeCtx()); },
  };
  Object.defineProperty(el, 'firstChild', { get() { return this.children[0] || null; } });
  return el;
}

function V3(x, y, z) { this.x = x || 0; this.y = y || 0; this.z = z || 0; }
V3.prototype.set = function (x, y, z) { this.x = x; this.y = y; this.z = z; return this; };
V3.prototype.copy = function (v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; };
V3.prototype.clone = function () { return new V3(this.x, this.y, this.z); };
V3.prototype.add = function (v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; };
V3.prototype.sub = function (v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; };
V3.prototype.multiplyScalar = function (s) { this.x *= s; this.y *= s; this.z *= s; return this; };
V3.prototype.distanceTo = function (v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); };
V3.prototype.length = function () { return Math.hypot(this.x, this.y, this.z); };
V3.prototype.normalize = function () { const l = this.length() || 1; return this.multiplyScalar(1 / l); };

function Color(c) { this.r = 1; this.g = 1; this.b = 1; if (typeof c === 'number') this.setHex(c); }
Color.prototype.setHex = function (h) { this.r = ((h >> 16) & 255) / 255; this.g = ((h >> 8) & 255) / 255; this.b = (h & 255) / 255; return this; };
Color.prototype.set = function (h) { if (typeof h === 'number') this.setHex(h); return this; };
Color.prototype.setHSL = function () { return this; };

function Obj3D() { this.position = new V3(); this.rotation = { x: 0, y: 0, z: 0 }; this.scale = { x: 1, y: 1, z: 1, set() {}, setScalar() {} }; this.children = []; this.visible = true; }
Obj3D.prototype.add = function (c) { this.children.push(c); return this; };
Obj3D.prototype.remove = function (c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); };
Obj3D.prototype.traverse = function (cb) { cb(this); for (const c of this.children) { if (c && c.traverse) c.traverse(cb); else if (c) cb(c); } };
Obj3D.prototype.lookAt = function () {};
Obj3D.prototype.updateMatrixWorld = function () {};

function geom() {
  return {
    attributes: {}, rotateX() { return this; }, rotateY() { return this; }, rotateZ() { return this; },
    scale() { return this; }, translate() { return this; },
    setAttribute(n, a) { this.attributes[n] = a; return this; }, setIndex() { return this; },
    computeVertexNormals() {}, dispose() {},
  };
}
function mat() { return { color: new Color(0xffffff), emissive: new Color(0), map: null, opacity: 1, side: 0, onBeforeCompile: null, _disposed: false, dispose() { this._disposed = true; } }; }
function meshObj() { const o = new Obj3D(); o.geometry = geom(); o.material = mat(); o.castShadow = o.receiveShadow = false; return o; }
function tex() { return { needsUpdate: false, wrapS: 0, wrapT: 0, repeat: { set() {} }, dispose() {} }; }
function bufAttr(arr, n) { return { array: arr, itemSize: n, needsUpdate: false, count: arr.length / (n || 1) }; }

function CatmullRomCurve3(points) { this.points = points; }
CatmullRomCurve3.prototype._pt = function (i) { const n = this.points.length; return this.points[((i % n) + n) % n]; };
CatmullRomCurve3.prototype._seg = function (i, t) {
  const p0 = this._pt(i - 1), p1 = this._pt(i), p2 = this._pt(i + 1), p3 = this._pt(i + 2);
  const t2 = t * t, t3 = t2 * t;
  const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
  return new V3(f(p0.x, p1.x, p2.x, p3.x), f(p0.y, p1.y, p2.y, p3.y), f(p0.z, p1.z, p2.z, p3.z));
};
CatmullRomCurve3.prototype.getSpacedPoints = function (divisions) {
  const n = this.points.length, FINE = n * 200, fine = [], lens = [0];
  let prev = this._seg(0, 0); fine.push(prev);
  for (let k = 1; k <= FINE; k++) {
    const u = (k / FINE) * n, seg = Math.floor(u) % n, t = u - Math.floor(u);
    const p = this._seg(seg, t); fine.push(p); lens.push(lens[k - 1] + p.distanceTo(prev)); prev = p;
  }
  const total = lens[lens.length - 1], res = [];
  for (let d = 0; d <= divisions; d++) {
    const target = (d / divisions) * total; let lo = 0, hi = lens.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (lens[mid] < target) lo = mid + 1; else hi = mid; }
    res.push(fine[lo].clone());
  }
  return res;
};

const THREE_BASE = {
  Scene: function () { const o = new Obj3D(); o.fog = null; o.background = null; return o; },
  Group: function () { return new Obj3D(); }, Mesh: function () { return meshObj(); }, Points: function () { return meshObj(); },
  PerspectiveCamera: function (fov, aspect, near, far) { const o = new Obj3D(); o.fov = fov; o.aspect = aspect; o.near = near; o.far = far; o.updateProjectionMatrix = () => {}; return o; },
  WebGLRenderer: function () { return { domElement: makeEl('canvas'), shadowMap: {}, setPixelRatio() {}, setSize() {}, setClearColor() {}, render() {}, outputEncoding: 0, toneMapping: 0, toneMappingExposure: 1 }; },
  HemisphereLight: function () { return new Obj3D(); }, AmbientLight: function () { return new Obj3D(); },
  DirectionalLight: function () { const o = new Obj3D(); o.castShadow = false; o.color = new Color(); o.shadow = { mapSize: { set() {} }, camera: {}, bias: 0 }; o.target = new Obj3D(); return o; },
  Vector3: V3, Vector2: function (x, y) { this.x = x || 0; this.y = y || 0; }, Color: Color, CatmullRomCurve3: CatmullRomCurve3,
  Texture: tex, CanvasTexture: tex, BufferGeometry: geom, BufferAttribute: bufAttr, Float32BufferAttribute: bufAttr,
  BoxGeometry: geom, CylinderGeometry: geom, ConeGeometry: geom, SphereGeometry: geom, PlaneGeometry: geom, CircleGeometry: geom, RingGeometry: geom, TorusGeometry: geom,
  MeshStandardMaterial: mat, MeshBasicMaterial: mat, PointsMaterial: mat, Fog: function () {}, FogExp2: function () {},
  PCFSoftShadowMap: 1, sRGBEncoding: 1, ACESFilmicToneMapping: 1, DoubleSide: 2, BackSide: 1, FrontSide: 0, AdditiveBlending: 2, RepeatWrapping: 1,
  MathUtils: { clamp: (v, a, b) => Math.max(a, Math.min(b, v)) },
  Clock: function () { return { getDelta: () => 1 / 60, getElapsedTime: () => 0, start() {}, stop() {} }; },
};
function universalMock() {
  const o = new Obj3D(); o.geometry = geom(); o.material = mat();
  o.rotateX = o.rotateY = o.rotateZ = () => o; o.translate = () => o; o.setAttribute = () => o;
  o.setIndex = () => o; o.computeVertexNormals = () => {}; o.dispose = () => {}; o.normalize = () => o;
  o.multiplyScalar = () => o; o.set = () => o; return o;
}
const THREE = new Proxy(THREE_BASE, { get(t, p) { return (p in t) ? t[p] : function () { return universalMock(); }; } });

/* Boot a fresh game in an isolated sandbox. Returns control handles. */
function boot() {
  const elements = {};
  const sizes = { minimap: 220, 'speedo-dial': 180, scene: 1280 };
  function getEl(id) {
    if (!elements[id]) { const e = makeEl('div'); if (id in sizes) { e.width = sizes[id]; e.height = id === 'minimap' ? 220 : (id === 'speedo-dial' ? 180 : 720); } elements[id] = e; }
    return elements[id];
  }
  let domReady = null;
  const documentMock = {
    readyState: 'loading', getElementById: getEl, createElement: (t) => makeEl(t),
    createTextNode: (t) => ({ textContent: t, nodeType: 3 }),
    addEventListener: (ev, cb) => { if (ev === 'DOMContentLoaded') domReady = cb; }, body: makeEl('body'),
  };
  let rafCb = null;
  const sandbox = {
    window: null, document: documentMock, THREE, console,
    navigator: { getGamepads: () => [] },
    requestAnimationFrame: (cb) => { rafCb = cb; return 1; }, cancelAnimationFrame: () => {},
    setTimeout: () => 0, clearTimeout: () => {},
    Math, Date, JSON, Array, Object, Float32Array, Uint16Array, Map, Set, isFinite, parseInt, parseFloat,
  };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  sandbox.window.devicePixelRatio = 1; sandbox.window.innerWidth = 1280; sandbox.window.innerHeight = 720;
  sandbox.window.addEventListener = (ev, cb) => { if (ev === 'DOMContentLoaded') domReady = cb; };

  const FILES = ['utils', 'audio', 'music', 'particles', 'track', 'input', 'items', 'kart', 'ai', 'hud', 'game'];
  for (const f of FILES) {
    const src = fs.readFileSync(path.join(DIR, 'js', f + '.js'), 'utf8');
    vm.runInContext(src, sandbox, { filename: f + '.js' });
  }
  if (domReady) domReady();
  const GAME = sandbox.window.GAME;
  if (!GAME) throw new Error('GAME not created');
  GAME.clock.getDelta = () => 1 / 60;

  // pump one rAF frame
  function frame() { if (!rafCb) return false; const cb = rafCb; rafCb = null; cb(); return true; }
  function frames(n) { for (let i = 0; i < n; i++) if (!frame()) break; }

  return { sandbox, GAME, getEl, Utils: sandbox.Utils, frame, frames };
}

module.exports = { boot, DIR };
