'use strict';

/**
 * The replay window's page script (0.3.1, stage 2 of notes/replay.md), run before the game. The client's own page script (src/page) runs inside it for the HUD,
 * cut off: its ipcRenderer is made up too (clientHud).
 * The game in here only ever talks to this file: its WebSocket is made up (no real one exists in this window, main.js blocks them too), what it sends ends
 * here, what it gets is the recorded battle (src/replay-tape.js), seen through the recorded camera. Its clock, frames and timers are the replay's, so a later round can be run up to quickly.
 */

const { ipcRenderer } = require('electron');

// (the window's own messages, replay-window.js NOTE: not the game)
if (location.protocol !== 'https:') return;

const T = ipcRenderer.sendSync('tk:rp-tape'); // (the tape, the game's settings, texts)
const tape = T && T.tape;
const real = { now: performance.now.bind(performance), raf: window.requestAnimationFrame.bind(window), timeout: window.setTimeout.bind(window), Date };
const say = (what, text = '') => ipcRenderer.send('tk:rp-say', what, String(text).slice(0, 600));
if (tape) { window.__tkRpMe = tape.me; window.__tkRpAlfa = tape.alfa; } // (patches replayMe, replayTeam: whose eyes)
let errors = 0;
const oops = (where, e) => { if (++errors <= 5) say('error', `${where}: ${(e && (e.stack || e.message)) || e}`); };

// ------------------------------------------------------------------- settings: his graphics, sound and battle ones, before the game reads them
try {
  localStorage.clear();
  for (const [k, v] of Object.entries((T && T.game) || {})) localStorage.setItem(k, v);
} catch (e) { oops('settings', e); }

// ------------------------------------------------------------------- the clock
let rate = 1, vBase = real.now(), rBase = vBase;
const vNow = () => vBase + (real.now() - rBase) * rate;
const setRate = (r) => { vBase = vNow(); rBase = real.now(); rate = r; };
const origin = performance.timeOrigin;
performance.now = vNow;
window.Date = new Proxy(real.Date, {
  construct: (D, a) => (a.length ? new D(...a) : new D(origin + vNow())),
  apply: (D) => new D(origin + vNow()).toString(),
  get: (D, k) => (k === 'now' ? () => Math.floor(origin + vNow()) : Reflect.get(D, k)),
});

// timers: due by the replay's clock
const timers = new Map();
let ids = 1;
function later(f, ms, args, every) {
  const id = ids++, wait = Math.max(0, Number(ms) || 0);
  timers.set(id, { f, at: vNow() + wait, args, every: every ? Math.max(4, wait) : 0 });
  real.timeout(due, wait);
  return id;
}
window.setTimeout = (f, ms, ...a) => later(f, ms, a, false);
window.setInterval = (f, ms, ...a) => later(f, ms, a, true);
window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
function due() {
  const now = vNow();
  let l = null;
  for (const [id, t] of timers) if (t.at <= now) (l = l || []).push([id, t]);
  if (!l) return;
  for (const [id, t] of l.sort((a, b) => a[1].at - b[1].at)) {
    if (!timers.has(id)) continue; // (cleared by one before it)
    if (t.every) { t.at = Math.max(t.at + t.every, now - t.every); } else timers.delete(id);
    try { if (typeof t.f === 'function') t.f(...t.args); } catch (e) { oops('timer', e); }
  }
}

// frames
let queue = new Map(), frameAt = 0, running = false;
window.requestAnimationFrame = (f) => { queue.set(ids, f); return ids++; };
window.cancelAnimationFrame = (id) => { queue.delete(id); };
function frames() {
  const q = queue;
  queue = new Map();
  frameAt = vNow();
  for (const f of q.values()) { try { f(frameAt); } catch (e) { oops('frame', e); } }
}
const pump = () => { if (!running) frames(); real.raf(pump); };
real.raf(pump);
// (nothing is drawn while it runs up to a round)
for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
  for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
    const f = C && C.prototype[k];
    if (f) C.prototype[k] = function (...a) { if (!running) return f.apply(this, a); return undefined; };
  }
}

// ------------------------------------------------------------------- the tape
const LOADED = [0x19, 0x36, 0x8b, 0x1c, 0x6a, 0xca, 0x58, 0x14];
const loaded = new Map(); // number -> the game's answers not used yet (the numbers start again with every player)
let battle = null, next = 0, started = null, stood = null, standAt = 0, playing = false, over = false;
const pos = () => (started == null ? 0 : vNow() - started);
const bytesOf = (i) => tape.bytes.slice(tape.at[i], tape.at[i + 1]);
const num = (b, at = 0) => b[at] * 16777216 + b[at + 1] * 65536 + b[at + 2] * 256 + b[at + 3];
function give(sock, buf) { try { sock.onmessage({ data: buf }); } catch (e) { oops('packet', e); } }
/** Gives the game what's due. false: it's still loading something, the tape stands. */
function feed() {
  const p = pos();
  while (next < tape.ms.length && tape.ms[next] <= p) {
    if (tape.kind[next] === 1) {
      const n = num(bytesOf(next)), k = loaded.get(n) || 0;
      if (!k) return false;
      loaded.set(n, k - 1);
      next++;
      continue;
    }
    // (patch replayScope; no Shaft there: nothing)
    if (tape.kind[next] === 2) { const n = bytesOf(next++)[0]; try { if (window.__tkScope) window.__tkScope(n); } catch (e) { oops('scope', e); } continue; }
    give(battle, bytesOf(next++).buffer);
  }
  return true;
}
function step() {
  if (!running && started != null && !over) {
    const now = vNow();
    if (stood != null) started += now - stood;
    stood = null;
    if (feed()) standAt = 0;
    else {
      stood = now; standAt = standAt || real.now();
      if (real.now() - standAt > 30000) { stuck(); return; }
    }
    if (!playing && pos() >= tape.from) { playing = true; note(''); say('playing'); }
    if (next >= tape.ms.length && pos() > tape.end + 300) { over = true; setRate(0); note('End of the replay', true); say('over', `${errors} errors`); }
  }
  due();
  real.timeout(step, 4);
}
/** The game never loaded what the recording's did: nothing goes on from here. */
function stuck() { over = true; setRate(0); say('stuck', `at ${Math.round(pos())} ms, step ${next}`); note('This replay can\'t be played'); }
/** Forward without drawing, `size` ms at a time (a later round's file starts with what built the battle). */
async function runTo(to, size) {
  const ch = new MessageChannel();
  let go = null;
  ch.port1.onmessage = () => go();
  // (the game's own work in between: it builds tanks in the background)
  const turn = () => new Promise((r) => { go = r; ch.port2.postMessage(0); });
  const t = real.now();
  running = true; stood = null;
  setRate(0);
  while (pos() < to) {
    vBase += Math.min(size, to - pos());
    const since = real.now();
    while (!feed()) {
      if (real.now() - since > 30000) { running = false; stuck(); return; }
      await turn(); due(); frames();
    }
    due(); frames();
    await turn();
  }
  running = false;
  setRate(1);
  say('run', `to ${Math.round(to / 1000)} s in ${Math.round(real.now() - t)} ms`);
}

// ------------------------------------------------------------------- the made-up server
let socks = 0;
class ReplaySocket {
  constructor(url) {
    this.url = String(url); this.n = socks++; this.readyState = 0; this.said = 0;
    real.timeout(() => { this.readyState = 1; if (this.onopen) this.onopen({}); }, 5);
  }

  send(d) {
    const b = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    this.said++;
    if (this.n === 0) { // (the first connection only says where the battle is: hash response, not scrambled, then "open space")
      if (this.said > 1) return;
      const r = new Uint8Array(46);
      r.set([0, 44, 0, 2]); r[37] = 32; r.set(tape.space, 38);
      real.timeout(() => give(this, r.buffer), 10);
      return;
    }
    battle = this;
    for (let i = b.indexOf(LOADED[0]); i >= 0 && i + 12 <= b.length; i = b.indexOf(LOADED[0], i + 1)) {
      if (LOADED.every((x, k) => b[i + k] === x)) { const n = num(b, i + 8); loaded.set(n, (loaded.get(n) || 0) + 1); break; }
    }
    if (this.said === 1) real.timeout(() => give(this, bytesOf(next++).buffer), 10);
    else if (started == null) {
      // (the map and the rest are there: from here on the recorded time counts)
      started = vNow() - (tape.ms[1] || 0);
      if (tape.from > 8000) runTo(tape.from, 250).catch((e) => oops('run', e)).then(step); else step();
    }
  }

  close() { this.readyState = 3; if (this.onclose) this.onclose({}); }
}
for (const [k, v] of Object.entries({ CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 })) ReplaySocket[k] = v;
window.WebSocket = ReplaySocket;
navigator.sendBeacon = () => false;
try { if (navigator.serviceWorker) Object.defineProperty(navigator.serviceWorker, 'register', { configurable: true, value: () => new Promise(() => {}) }); } catch (e) { oops('service worker', e); }

// ------------------------------------------------------------------- the recorded camera, zoom and own tank
const CUT = 1500; // (farther than this in one step: it was put somewhere else, no gliding there)
/**
 * What was written down 20 times a second, and only when it had changed (a longer gap = it stood still): M = the times, C = `w` numbers each.
 * -> f(t) = the numbers at `t` ms, a curve through the points. angle(j): number j goes round. place: the first three are one.
 */
function track(M, C, w, angle = () => false, place = true) {
  const n = M.length, v = (k, j) => C[k * w + j];
  const far = (a, b) => place && Math.hypot(v(b, 0) - v(a, 0), v(b, 1) - v(a, 1), v(b, 2) - v(a, 2)) > CUT;
  const turn = (d, j) => (angle(j) ? d - 2 * Math.PI * Math.round(d / (2 * Math.PI)) : d);
  const near = (k) => k >= 0 && k + 1 < n && M[k + 1] - M[k] < 120 && !far(k, k + 1);
  let i = 0;
  const f = (t) => {
    if (!n) return null;
    if (i >= n || M[i] > t) i = 0;
    while (i + 1 < n && M[i + 1] <= t) i++;
    const a = Array.from(C.subarray(i * w, i * w + w));
    if (i + 1 >= n || t <= M[i]) return a;
    const t0 = Math.max(M[i], M[i + 1] - 60), t1 = M[i + 1];
    if (t <= t0 || far(i, i + 1)) return a;
    const s = (t - t0) / (t1 - t0), dt = t1 - t0, s2 = s * s, s3 = s2 * s;
    // (its direction in each point from the ones beside it: straight lines between them would jerk 20 times a second)
    return a.map((x, j) => {
      const d = turn(v(i + 1, j) - x, j);
      const m0 = near(i - 1) && t0 === M[i] ? ((turn(x - v(i - 1, j), j) + d) / (t1 - M[i - 1])) * dt : 0;
      const m1 = near(i + 1) ? ((d + turn(v(i + 2, j) - v(i + 1, j), j)) / (M[i + 2] - t0)) * dt : d;
      return x + (s3 - 2 * s2 + s) * m0 + (3 * s2 - 2 * s3) * d + (s3 - s2) * m1;
    });
  };
  // (is it known where it was then? Not before the first point, nor between its death and where it came back)
  f.knows = (t) => { f(t); return n > 0 && t >= M[0] && !(i + 1 < n && t > M[i] + 60 && far(i, i + 1)); };
  return f;
}
const camAt = track(tape.camMs, tape.cam, 6, (j) => j > 2);
const zoomAt = track(tape.zoomMs, tape.zoom, 1, undefined, false);
const fillAt = track(tape.fillMs, tape.fill, 1, undefined, false);
const aimAt = track(tape.aimMs, tape.aim, 3, undefined, false);
const tankAt = track(tape.tankMs, tape.tank, 9, (j) => j > 6);
const now = () => (started == null ? null : frameAt - started);
let own = null; // (the own tank in this frame)
/**
 * How high the following camera was (0 - 1), from how far it looked down: the game moves it along this curve (behind the tank, over it) and looks 10 degrees
 * higher than the tank. Nearer than that = something is in its way, it looks elsewhere then: as before.
 */
const PATH = [[545, 145], [1395, 930], [1565, 2245], [760, 3105]];
const onPath = (h) => [0, 1].map((j) => (1 - h) ** 3 * PATH[0][j] + 3 * h * (1 - h) ** 2 * PATH[1][j] + 3 * h * h * (1 - h) * PATH[2][j] + h ** 3 * PATH[3][j]);
let high = 0.175;
function highAt(c, tank) {
  let a = 0, b = 1;
  for (let k = 0; k < 14; k++) { const m = (a + b) / 2, [back, up] = onPath(m); if (Math.atan2(up, back) - Math.PI / 18 < -c[3]) a = m; else b = m; }
  if (!tank || Math.hypot(c[0] - tank[0], c[1] - tank[1], c[2] - tank[2]) > 0.85 * Math.hypot(...onPath(a))) high = a;
  return high;
}
/**
 * The player's HUD: the client's page script with his settings. It reaches nobody: what it asks is answered from T.client or never, what it sends goes
 * nowhere (its log lines: into ours). Not there or failing: the game's own HUD.
 */
(function clientHud() {
  const C = T && T.client;
  if (!C || !C.code) return;
  const answers = { 'tk:version': C.version, 'tk:settings-get': { settings: C.settings, game: null, key: null, pid: null } };
  let told = 0;
  const ipc = {
    sendSync: (ch) => (ch in answers ? answers[ch] : null),
    send: (ch, text) => { if (ch === 'tk:log' && ++told <= 30) say('client', text); },
    invoke: (ch, name) => (ch === 'tk:font' ? ipcRenderer.invoke('tk:rp-font', String(name)) : new Promise(() => {})),
    on() { return ipc; }, once() { return ipc; }, off() { return ipc; }, removeListener() { return ipc; },
  };
  try { new Function('require', `${C.code}
//# sourceURL=client.js`)(() => ({ ipcRenderer: ipc })); } catch (e) { oops('client', e); }
})();
window.__tkHud = Object.assign(window.__tkHud || {}, {
  _myEnd: tape.my, // (the line under the results: distance and damage taken can't be counted again)
  // (patch replayParts: the reload bar of the own tank; a file without it has none)
  reload: tape.fill.length ? () => { const t = now(); return t == null ? 1 : Math.min(1, Math.max(0, fillAt(t)[0])); } : undefined,
  // (patch replayScope: Shaft's outer reticle beside the middle, is the turret moving)
  aim: () => { const t = now(); return (t != null && aimAt(t)) || [0, 0, 0]; },
  // (patch replayDot: the dot in the middle stands higher, the higher the camera)
  high: () => { const t = now(), c = t == null ? null : camAt(t); return c ? highAt(c, own) : high; },
  // (patch endCamera: every frame, after the game wrote its own)
  cam(p, r, all, fov) {
    const V = window.__tkVec, t = now(), c = V && t != null ? camAt(t) : null;
    if (!c) return;
    for (let i = 0; i < 3; i++) { p[V[i]] = c[i]; r[V[i]] = c[i + 3]; }
    const z = zoomAt.knows(t) ? zoomAt(t)[0] : 0;
    if (z > 0.01 && z < 3) all[fov] = z;
  },
  // (patch replayTank: the own tank's hull, then its turret, every frame before they're drawn. Only what's seen: the game's physics go on underneath)
  tank(p, r) {
    const V = window.__tkVec, F = window.__tkTank, t = now();
    own = t != null && tankAt.knows(t) ? tankAt(t) : null;
    const n = own ? Math.hypot(own[3], own[4], own[5], own[6]) : 0;
    if (!(n > 0.5)) { own = null; return; }
    for (let i = 0; i < 3; i++) p[V[i]] = own[i];
    F.quat.forEach((k, i) => { r[k] = own[3 + i] / n; });
  },
  turret(m) {
    const F = window.__tkTank;
    if (own && Number.isFinite(own[7]) && Number.isFinite(own[8])) { m[F.turn] = own[7]; m[F.up] = own[8]; }
  },
});

// ------------------------------------------------------------------- the window: nothing in the game can be clicked or pressed (but Tab), a text over it
const KEYS = ['keydown', 'keyup', 'keypress'];
const MOUSE = ['mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'wheel', 'pointerdown', 'pointerup', 'mousemove', 'pointermove', 'touchstart', 'touchmove', 'touchend'];
for (const k of [...KEYS, ...MOUSE]) {
  window.addEventListener(k, (e) => {
    if (KEYS.includes(k) && e.code === 'Tab') return;
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  }, { capture: true, passive: false });
}
let box = null, want = ['Loading the replay…', false];
/** A text in the middle over everything, or small at the bottom; '' = none. */
function note(text, small = false) {
  want = [text, small];
  if (!document.documentElement) return;
  if (!box) { box = document.createElement('div'); box.setAttribute('data-tk-replay', ''); }
  if (!box.isConnected) document.documentElement.append(box);
  box.textContent = text;
  box.style.cssText = `position:fixed;z-index:2147483647;font:500 16px Rubik,sans-serif;color:#fff;display:${text ? 'grid' : 'none'};place-items:center;${small
    ? 'left:50%;bottom:24px;transform:translateX(-50%);padding:9px 16px;border-radius:10px;background:rgba(0,0,0,.75)' : 'inset:0;background:#001926'}`;
}
// (what does nothing in a replay: the pause button, the results' buttons; ping and version would be wrong. F11 and Tab work)
const HIDE = '.BattleHudComponentStyle-pauseButton, .BattleHudFpsComponentStyle-container, .ClientInfoComponentStyle-main, .BattleResultNavigationComponentStyle-commonBlockProBattleButton, .BattleResultNavigationComponentStyle-commonBlockBattleResultNavigation, .BattleResultNavigationComponentStyle-commonBlockButtonNextLeave';
new MutationObserver((_l, o) => {
  if (!document.documentElement) return;
  o.disconnect();
  const s = document.createElement('style');
  s.textContent = `${HIDE} { display: none !important; }`;
  document.documentElement.append(s);
  note(...want);
}).observe(document, { childList: true });
window.addEventListener('error', (e) => oops('page', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => oops('promise', e.reason));
window.__tkReplay = () => ({ pos: Math.round(pos()), next, of: tape.ms.length, playing, over, standing: stood != null, errors, cam: started == null ? null : camAt(pos()), tank: own });
