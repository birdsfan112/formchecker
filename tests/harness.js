/**
 * Test harness — runs the REAL code from index.html inside Node.
 *
 * Why: the old tests kept hand-copied "mirror" versions of the app's functions, so a
 * bug in index.html could pass every test. This harness instead loads the page's own
 * inline script into a sandbox with a stand-in browser (fake DOM, fake clock, fake
 * camera, fake speech) and hands the tests the app's real functions.
 *
 * Usage:
 *   const { boot } = require('./harness');
 *   const app = boot();                 // fresh app, as if the page had just loaded
 *   app.api.selectExercise('squat');    // real functions (see the TEST HOOK in index.html)
 *   app.advance(1000);                  // move the fake clock; due timers fire in order
 *   app.spoken                          // everything the app said out loud
 *
 * No dependencies. Nothing here touches the network or the real disk beyond reading index.html.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// FORMCHECK_INDEX lets a mutation test point the suite at a deliberately broken copy,
// to prove the tests notice (see docs/specs/refresh-2026-12.md, "Do the tests bite?").
const INDEX_PATH = process.env.FORMCHECK_INDEX || path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(INDEX_PATH, 'utf8');

// The inline script: everything between the first literal "<script>" and the last "</script>".
const scriptStart = html.indexOf('<script>');
const scriptEnd = html.lastIndexOf('</script>');
if (scriptStart < 0 || scriptEnd < 0) throw new Error('harness: could not find the inline script in index.html');
const INLINE_JS = html.slice(scriptStart + '<script>'.length, scriptEnd);
const compiled = new vm.Script(INLINE_JS, { filename: 'index.html (inline script)' });

// The markup: <body> up to the first script tag.
const bodyStart = html.indexOf('<body>');
const BODY_HTML = html.slice(bodyStart + '<body>'.length, html.indexOf('<script', bodyStart));

// ---------------------------------------------------------------------------
// Minimal DOM
// ---------------------------------------------------------------------------
const VOID_TAGS = new Set(['input', 'br', 'img', 'meta', 'link', 'hr']);

class FakeClassList {
  constructor(node) { this.node = node; }
  _list() { return this.node.className.split(/\s+/).filter(Boolean); }
  contains(c) { return this._list().includes(c); }
  add(...cs) { const l = this._list(); for (const c of cs) if (!l.includes(c)) l.push(c); this.node.className = l.join(' '); }
  remove(...cs) { this.node.className = this._list().filter(c => !cs.includes(c)).join(' '); }
  toggle(c, force) {
    const want = force === undefined ? !this.contains(c) : !!force;
    if (want) this.add(c); else this.remove(c);
    return want;
  }
}

function makeContext2d() {
  const calls = {};
  const target = { calls };
  return new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop];
      if (typeof prop !== 'string') return undefined;
      return (...args) => { calls[prop] = (calls[prop] || 0) + 1; return undefined; };
    },
    set(t, prop, value) { t[prop] = value; return true; },
  });
}

class FakeNode {
  constructor(doc, tagName) {
    this.ownerDocument = doc;
    this.tagName = tagName ? tagName.toUpperCase() : null;
    this.nodeType = tagName ? 1 : 3;
    this.parentNode = null;
    this.childNodes = [];
    this.attributes = {};
    this.className = '';
    this.id = '';
    this.style = {};
    this.dataset = {};
    this.listeners = {};
    this.value = '';
    this.disabled = false;
    this.clientWidth = 0;
    this.clientHeight = 0;
    this.offsetWidth = 0;
    this._text = '';
    this.classList = new FakeClassList(this);
    if (tagName === 'video') { this.videoWidth = 0; this.videoHeight = 0; this.readyState = 0; this.srcObject = null; }
  }
  get children() { return this.childNodes.filter(n => n.nodeType === 1); }
  get textContent() {
    if (this.nodeType === 3) return this._text;
    return this.childNodes.map(n => n.textContent).join('');
  }
  set textContent(v) {
    if (this.nodeType === 3) { this._text = String(v); return; }
    this.childNodes.forEach(n => { n.parentNode = null; });
    this.childNodes = [];
    const s = String(v);
    if (s) this.appendChild(this.ownerDocument.createTextNode(s));
  }
  appendChild(node) {
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    this.childNodes.push(node);
    return node;
  }
  append(...nodes) { for (const n of nodes) this.appendChild(typeof n === 'string' ? this.ownerDocument.createTextNode(n) : n); }
  removeChild(node) {
    this.childNodes = this.childNodes.filter(n => n !== node);
    node.parentNode = null;
    return node;
  }
  replaceChildren(...nodes) { this.textContent = ''; this.append(...nodes); }
  setAttribute(name, value) {
    value = String(value);
    this.attributes[name] = value;
    if (name === 'id') this.id = value;
    else if (name === 'class') this.className = value;
    else if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-(\w)/g, (m, c) => c.toUpperCase())] = value;
    else if (name === 'value') this.value = value;
  }
  getAttribute(name) {
    if (name === 'id') return this.id || null;
    if (name === 'class') return this.className || null;
    if (name.startsWith('data-')) {
      const key = name.slice(5).replace(/-(\w)/g, (m, c) => c.toUpperCase());
      return key in this.dataset ? String(this.dataset[key]) : null;
    }
    return name in this.attributes ? this.attributes[name] : null;
  }
  addEventListener(type, fn, opts) {
    (this.listeners[type] || (this.listeners[type] = [])).push({ fn, once: !!(opts && opts.once) });
  }
  removeEventListener(type, fn) {
    if (this.listeners[type]) this.listeners[type] = this.listeners[type].filter(l => l.fn !== fn);
  }
  dispatchEvent(event) {
    if (!event.target) event.target = this;
    // bubble: this node, its ancestors, then the document (if attached to the page)
    let root = this;
    for (let node = this; node; node = node.parentNode) {
      root = node;
      for (const l of (node.listeners[event.type] || []).slice()) {
        if (l.once) node.removeEventListener(event.type, l.fn);
        l.fn.call(node, event);
      }
    }
    if (root === this.ownerDocument.body) this.ownerDocument.dispatchEvent(event);
    return true;
  }
  click() { if (!this.disabled) this.dispatchEvent({ type: 'click' }); }
  focus() { this.ownerDocument.activeElement = this; }
  blur() {}
  play() { return Promise.resolve(); }
  getContext() { return this._ctx || (this._ctx = makeContext2d()); }
  querySelectorAll(selector) { return queryAll(this, selector); }
  querySelector(selector) { return queryAll(this, selector)[0] || null; }
  get isConnectedRoot() { return this.ownerDocument && this.ownerDocument.body === this; }
}

// --- simple selector engine: tag, #id, .class, [attr], [attr="v"], descendant spaces ---
function parseCompound(text) {
  const part = { tag: null, id: null, classes: [], attrs: [] };
  const re = /^([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;
  let rest = text, m;
  while (rest.length) {
    re.lastIndex = 0;
    m = re.exec(rest);
    if (!m || m.index !== 0) throw new Error(`harness: unsupported selector "${text}"`);
    if (m[1]) part.tag = m[1].toUpperCase();
    else if (m[2]) part.id = m[2];
    else if (m[3]) part.classes.push(m[3]);
    else part.attrs.push([m[4], m[5]]);
    rest = rest.slice(m[0].length);
  }
  return part;
}
function matches(node, part) {
  if (node.nodeType !== 1) return false;
  if (part.tag && node.tagName !== part.tag) return false;
  if (part.id && node.id !== part.id) return false;
  for (const c of part.classes) if (!node.classList.contains(c)) return false;
  for (const [name, value] of part.attrs) {
    const actual = node.getAttribute(name);
    if (actual === null) return false;
    if (value !== undefined && actual !== value) return false;
  }
  return true;
}
function queryAll(root, selector) {
  const parts = selector.trim().split(/\s+/).map(parseCompound);
  const out = [];
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType !== 1) continue;
      if (matches(child, parts[parts.length - 1])) {
        // check ancestors for the earlier parts, right to left
        let i = parts.length - 2, up = child.parentNode;
        while (i >= 0 && up && up !== root.parentNode) {
          if (matches(up, parts[i])) i--;
          up = up.parentNode;
        }
        if (i < 0) out.push(child);
      }
      walk(child);
    }
  };
  walk(root);
  return out;
}

class FakeDocument {
  constructor() {
    this.listeners = {};
    this.activeElement = null;
    this.hidden = false;
    this.visibilityState = 'visible';
    this.body = new FakeNode(this, 'body');
    this.activeElement = this.body;
  }
  createElement(tag) { return new FakeNode(this, tag.toLowerCase()); }
  createTextNode(text) { const n = new FakeNode(this, null); n._text = String(text); return n; }
  getElementById(id) { return queryAll(this.body, '#' + id)[0] || null; }
  querySelectorAll(selector) { return queryAll(this.body, selector); }
  querySelector(selector) { return queryAll(this.body, selector)[0] || null; }
  addEventListener(type, fn, opts) { FakeNode.prototype.addEventListener.call(this, type, fn, opts); }
  removeEventListener(type, fn) { FakeNode.prototype.removeEventListener.call(this, type, fn); }
  dispatchEvent(event) {
    for (const l of (this.listeners[event.type] || []).slice()) {
      if (l.once) this.removeEventListener(event.type, l.fn);
      l.fn.call(this, event);
    }
    return true;
  }
}

// Tiny HTML parser — enough for this app's own markup (tags, quoted attributes, text, comments).
function parseInto(doc, parent, markup) {
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g;
  const stack = [parent];
  let m;
  while ((m = re.exec(markup))) {
    const top = stack[stack.length - 1];
    if (m[1]) {                       // closing tag
      if (stack.length > 1) stack.pop();
    } else if (m[2]) {                // opening tag
      const tag = m[2].toLowerCase();
      const node = doc.createElement(tag);
      const attrRe = /([\w:-]+)(?:="([^"]*)")?/g;
      let a;
      while ((a = attrRe.exec(m[3] || ''))) node.setAttribute(a[1], a[2] === undefined ? '' : decodeEntities(a[2]));
      top.appendChild(node);
      if (!m[4] && !VOID_TAGS.has(tag)) stack.push(node);
    } else if (m[5] && m[5].trim()) { // text
      top.appendChild(doc.createTextNode(decodeEntities(m[5].replace(/\s+/g, ' '))));
    }
  }
}
function decodeEntities(s) {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

// ---------------------------------------------------------------------------
// boot()
// ---------------------------------------------------------------------------
/**
 * @param {object} [opts]
 * @param {object} [opts.storage]      initial localStorage contents: { key: string }
 * @param {boolean} [opts.noPose]      simulate vendor/mediapipe-pose/pose.js failing to load
 * @param {boolean} [opts.insecure]    simulate opening the file directly (no HTTPS)
 * @param {boolean} [opts.framed]      simulate the page being loaded inside another site's frame
 * @param {boolean} [opts.cameraDenied] getUserMedia rejects with NotAllowedError
 * @param {number[]} [opts.video]      [width, height] the fake camera reports (default 480×640, a phone held upright)
 */
function boot(opts = {}) {
  const doc = new FakeDocument();
  parseInto(doc, doc.body, BODY_HTML);

  // fake clock + timers
  let now = 1750000000000;   // a fixed moment, so tests are repeatable
  let nextTimerId = 1;
  const timers = new Map();
  const setTimer = (fn, delay, repeat) => {
    const id = nextTimerId++;
    timers.set(id, { fn, at: now + Math.max(0, delay || 0), every: repeat ? Math.max(1, delay || 0) : 0 });
    return id;
  };
  const advance = (ms) => {
    const end = now + ms;
    for (;;) {
      let nextId = null, next = null;
      for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next.at)) { next = t; nextId = id; }
      if (!next) break;
      now = Math.max(now, next.at);
      if (next.every) next.at += next.every; else timers.delete(nextId);
      next.fn();
    }
    now = end;
  };

  // requestAnimationFrame: queued, run only when a test asks
  let rafQueue = [];
  const runFrames = (count = 1, stepMs = 34) => {
    for (let i = 0; i < count; i++) {
      now += stepMs;
      const batch = rafQueue; rafQueue = [];
      for (const fn of batch) fn(now - 1750000000000);
    }
  };

  // localStorage
  const data = new Map(Object.entries(opts.storage || {}));
  const storage = {
    failWrites: false,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { if (storage.failWrites) throw new Error('QuotaExceededError'); data.set(k, String(v)); },
    removeItem: (k) => { data.delete(k); },
    data,
  };

  // speech
  const spoken = [];
  const speech = { silent: 0, cancels: 0 };   // silent = empty utterances (the iOS unlock trick)
  const speechSynthesis = {
    speak: (u) => { if (u.text) spoken.push(u.text); else speech.silent++; },
    cancel: () => { speech.cancels++; },
  };
  function SpeechSynthesisUtterance(text) { this.text = text; this.rate = 1; this.volume = 1; }

  // camera
  const tracks = [];
  const cameraRequests = [];
  const mediaDevices = {
    getUserMedia: (constraints) => {
      cameraRequests.push(constraints);
      if (opts.cameraDenied) return Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
      const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
      tracks.push(track);
      return Promise.resolve({ getTracks: () => [track], getVideoTracks: () => [track] });
    },
  };

  // pose model stand-in: records the callback so tests can feed frames
  const poseBox = { instance: null, sends: 0 };
  class Pose {
    constructor(config) { this.config = config; this.options = null; poseBox.instance = this; }
    setOptions(o) { this.options = o; }
    onResults(cb) { this._cb = cb; }
    send() { poseBox.sends++; return Promise.resolve(); }
  }

  const downloads = [];
  const loadListeners = [];
  const windowListeners = {};
  let api = null;

  const sandbox = {
    console,
    document: doc,
    navigator: { mediaDevices, wakeLock: undefined, userAgent: 'formcheck-test' },
    localStorage: storage,
    speechSynthesis,
    SpeechSynthesisUtterance,
    isSecureContext: !opts.insecure,
    devicePixelRatio: 2,
    performance: { now: () => now - 1750000000000 },
    setTimeout: (fn, d) => setTimer(fn, d, false),
    clearTimeout: (id) => { timers.delete(id); },
    setInterval: (fn, d) => setTimer(fn, d, true),
    clearInterval: (id) => { timers.delete(id); },
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    matchMedia: () => ({ matches: false }),
    Blob: function Blob(parts, o) { this.parts = parts; this.type = o && o.type; },
    URL: { createObjectURL: (blob) => { downloads.push(blob); return 'blob:test'; }, revokeObjectURL: () => {} },
    FileReader: function FileReader() {
      this.readAsText = (file) => {
        if (file && file.__fail) { if (this.onerror) this.onerror(new Error('read failed')); return; }
        if (this.onload) this.onload({ target: { result: file.__text } });
      };
    },
    addEventListener: (type, fn) => {
      if (type === 'load') loadListeners.push(fn);
      else (windowListeners[type] || (windowListeners[type] = [])).push(fn);
    },
    removeEventListener: () => {},
    __FORMCHECK_TEST_HOOK__: (exposed) => { api = exposed; },
  };
  if (!opts.noPose) sandbox.Pose = Pose;
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.top = opts.framed ? { someoneElsesPage: true } : sandbox;
  vm.createContext(sandbox);
  // The app reads the clock through Date.now() — point it at the fake clock.
  sandbox.__now = () => now;
  vm.runInContext('Date.now = () => __now();', sandbox);

  // size the stage and the fake camera like a phone held upright
  const [vw, vh] = opts.video || [480, 640];
  const video = doc.getElementById('video');
  video.videoWidth = vw; video.videoHeight = vh; video.readyState = 4;
  const stage = doc.getElementById('camera-container');
  stage.clientWidth = 390; stage.clientHeight = 620;

  compiled.runInContext(sandbox);
  for (const fn of loadListeners) fn.call(sandbox, { type: 'load' });
  if (opts.framed) return { api, doc, window: sandbox, storage, cameraRequests, speech };
  if (!api) throw new Error('harness: the app did not call the test hook — did the inline script throw?');

  const $ = (id) => doc.getElementById(id);
  const text = (id) => $(id).textContent;
  const visible = (id) => {
    for (let n = $(id); n && n.classList; n = n.parentNode) if (n.classList.contains('hidden')) return false;
    return true;
  };
  // let pending promise callbacks run (camera start is async)
  const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

  return {
    api, doc, window: sandbox, $, text, visible, spoken, speech, storage, downloads, tracks, cameraRequests, poseBox,
    /** Run a snippet inside the page's own JavaScript world. */
    run: (code) => vm.runInContext(code, sandbox),
    /** Pick a file in a file input. file = text, or { size, text, fail }. */
    chooseFile(id, file) {
      const f = typeof file === 'string' ? { size: file.length, __text: file } : { size: file.size, __text: file.text, __fail: file.fail };
      const input = $(id);
      input.files = [f];
      input.dispatchEvent({ type: 'change', target: input });
    },
    /** A copy of what is saved on the "device", to boot a second app from (a page reload). */
    savedData: () => Object.fromEntries(data),
    advance, runFrames, flush,
    now: () => now,
    click: (id) => $(id).click(),
    fireWindow: (type, event = {}) => { for (const fn of windowListeners[type] || []) fn(Object.assign({ type }, event)); },
    /** Feed one pose frame, then move the clock forward. */
    frame(landmarks, stepMs = 70) {
      api.onPose({ poseLandmarks: landmarks });
      advance(stepMs);
    },
    /** Feed the same pose for a while. */
    hold(landmarks, ms, stepMs = 70) {
      for (let t = 0; t < ms; t += stepMs) this.frame(landmarks, stepMs);
    },
    /**
     * Start the camera the way the welcome screen does. Afterwards the picture shape is
     * pinned to square so poses.js angles read true (pass keepAspect to leave it alone).
     */
    async startCamera(mode = 'workout', { keepAspect = false } = {}) {
      $(mode === 'calibrate' ? 'btn-calibrate' : 'btn-jump-workout').click();
      await flush();
      if (!keepAspect) api.pinFrameAspect(1);
    },
    /** Jump straight into an active set of the given exercise (skips the countdown). */
    startSet(id) {
      if (id) api.selectExercise(id, { silent: true });
      api.setWorkoutState('active');
    },
  };
}

module.exports = { boot, INLINE_JS, BODY_HTML, INDEX_HTML: html, INDEX_PATH };
