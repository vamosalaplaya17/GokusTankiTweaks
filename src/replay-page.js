'use strict';

/**
 * The replay window's page script (0.3.1, stage 2 of notes/replay.md), run before the game. The client's own page script (src/page) runs inside it for the HUD,
 * cut off: its ipcRenderer is made up too (clientHud).
 * The game in here only ever talks to this file: its WebSocket is made up (no real one exists in this window, main.js blocks them too), what it sends ends
 * here, what it gets is the recorded battle (src/replay-tape.js), seen through the recorded camera. Its clock, frames and timers are the replay's: pause, speed,
 * and jumps (stage 3): forward = run there without drawing, back = the same battle again in the running game (again), then forward.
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
const pump = () => { if (!running) { drew = false; frames(); } try { if (!running) shoot(); measure(); filmStep(); } catch (e) { oops('film', e); } try { draw(); } catch (e) { oops('bar', e); } real.raf(pump); };
real.raf(pump);
// (nothing is drawn while it jumps: the game skips its whole picture, patch replayDraw; what's drawn elsewhere goes nowhere)
window.__tkRpSkip = () => running;
for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
  for (const k of ['clear', 'clearBufferfv', 'clearBufferiv', 'clearBufferuiv', 'clearBufferfi', 'blitFramebuffer', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
    const f = C && C.prototype[k];
    if (f) C.prototype[k] = function (...a) { if (running) return undefined; drew = true; return f.apply(this, a); };
  }
}

// (the game asks after every single shader if it's done, 118 times, 0.7 s of standing still. "Yes" at once: the graphics card makes them side by side; one that
// really fails shows when its program is put together, the game asks for that as well)
for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
  const f = C && C.prototype.getShaderParameter;
  if (f) C.prototype.getShaderParameter = function (s, k) { return k === 0x8B81 ? true : f.call(this, s, k); };
}

// (sounds that begin while it jumps: over at once, else all of them are heard together afterwards. Loops, a tank's motor, go on)
if (window.AudioBufferSourceNode) {
  const f = window.AudioBufferSourceNode.prototype.start;
  window.AudioBufferSourceNode.prototype.start = function (...a) { f.apply(this, a); if (running && !this.loop) this.stop(); };
}

// ------------------------------------------------------------------- how much may stay in memory
// (by the PC's, in GB: all of it, what's free when the replay opens. Integrated graphics take theirs from it as well. Bytes: files, decoded: below; ms, video, whole, open: FILM)
const ROOM = [
  { all: 13, free: 3, files: 250e6, decoded: 500e6, ms: 10000, video: 250e6, whole: 300e6, open: 300e6 },
  { all: 5.5, free: 1.5, files: 120e6, decoded: 150e6, ms: 6000, video: 100e6, whole: 120e6, open: 120e6 },
  { all: 0, free: 0, files: 60e6, decoded: 0, ms: 4000, video: 50e6, whole: 60e6, open: 0 },
];
const limits = (() => { const r = T && T.ram, gb = (x) => x / 2 ** 30; return r ? ROOM.find((x) => gb(r.all) >= x.all && gb(r.free) >= x.free) || ROOM[2] : ROOM[0]; })();
// ------------------------------------------------------------------- files stay in memory
// (after a jump back the game loads the map again: 69 files, half of the jump. Kept: what came in, its pictures and sounds decoded, as far as there's room)
const FILES = { files: new Map(), of: new WeakMap(), raw: limits.files, made: limits.decoded }; // (of: a blob / buffer given to the game -> its file; bytes left)
/** A file as the game's fetch gives it. */
function answer(url, e) {
  const r = new Response(null, { status: 200, headers: { 'content-type': e.type } });
  const mark = (x) => { FILES.of.set(x, e); return x; };
  Object.defineProperty(r, 'url', { value: url });
  return Object.assign(r, {
    arrayBuffer: async () => mark(e.buf.slice(0)),
    blob: async () => mark(e.blob || (e.blob = new Blob([e.buf], { type: e.type }))),
    text: async () => new TextDecoder().decode(e.buf),
    json: async () => JSON.parse(new TextDecoder().decode(e.buf)),
    clone: () => answer(url, e),
  });
}
/** Room for something decoded? Then it's kept. */
const room = (n) => { if (!(n <= FILES.made)) return false; FILES.made -= n; return true; };
if (window.fetch) {
  const get = window.fetch.bind(window);
  window.fetch = async (q, o) => {
    if (typeof q !== 'string' || o || !q.startsWith('https:')) return get(q, o);
    let e = FILES.files.get(q);
    if (e) return answer(q, e);
    const r = await get(q);
    if (!r.ok) return r;
    e = { buf: await r.arrayBuffer(), type: r.headers.get('content-type') || '', blob: null, pics: new Map() };
    if (!FILES.files.has(q) && e.buf.byteLength <= FILES.raw) { FILES.raw -= e.buf.byteLength; FILES.files.set(q, e); }
    return answer(q, FILES.files.get(q) || e);
  };
}
if (window.createImageBitmap) {
  const make = window.createImageBitmap.bind(window);
  window.createImageBitmap = async (from, ...a) => {
    const e = from && typeof from === 'object' ? FILES.of.get(from) : null, k = e && JSON.stringify(a);
    if (e && e.pics.has(k)) return e.pics.get(k);
    const p = await make(from, ...a);
    if (e && !e.pics.has(k) && room(p.width * p.height * 4)) { p.close = () => {}; e.pics.set(k, p); }
    return p;
  };
}
if (window.BaseAudioContext) {
  // (the game hands over a copy of the file: found by its bytes)
  const make = window.BaseAudioContext.prototype.decodeAudioData, kept = new Map(); // length -> [{ bytes, rate, sound }]
  const same = (x, y) => { for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false; return true; };
  window.BaseAudioContext.prototype.decodeAudioData = function (buf, ok, bad) {
    const now = new Uint8Array(buf), l = kept.get(now.length) || [], e = l.find((x) => x.rate === this.sampleRate && same(x.bytes, now));
    let p;
    if (e) p = Promise.resolve(e.sound);
    else {
      const bytes = now.slice(); // (decoding empties the buffer)
      p = make.call(this, buf).then((sound) => {
        if (room(bytes.length + sound.length * sound.numberOfChannels * 4)) kept.set(bytes.length, [...(kept.get(bytes.length) || []), { bytes, rate: this.sampleRate, sound }]);
        return sound;
      });
    }
    if (ok || bad) p.then(ok, bad);
    return p;
  };
}

// ------------------------------------------------------------------- the tape
const LOADED = [0x19, 0x36, 0x8b, 0x1c, 0x6a, 0xca, 0x58, 0x14];
const loaded = new Map(); // number -> the game's answers not used yet (the numbers start again with every player)
let battle = null, next = 0, started = null, stood = null, standAt = 0, playing = false, over = false;
const pos = () => (started == null ? 0 : vNow() - started);
const bytesOf = (i) => tape.bytes.slice(tape.at[i], tape.at[i + 1]);
const num = (b, at = 0) => b[at] * 16777216 + b[at + 1] * 65536 + b[at + 2] * 256 + b[at + 3];
function give(sock, buf) { try { sock.onmessage({ data: buf }); } catch (e) { oops('packet', e); } }
/** Gives the game what's due. false: it's still loading something, the tape stands. Movement before `from` is left out (a jump: only the last seconds of it count). */
function feed(from = 0) {
  const p = pos();
  while (next < tape.ms.length && tape.ms[next] <= p) {
    if (tape.light[next] && tape.ms[next] < from) { next++; continue; }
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
    if (!playing && pos() >= tape.from) { playing = true; load(4); say('playing'); sound(); wake(); }
    if (next >= tape.ms.length && pos() > tape.end + 300) { over = true; setRate(0); sound(); wake(); say('over', `${errors} errors`); }
  }
  due();
  real.timeout(step, 4);
}
/** The game never loaded what the recording's did: nothing goes on from here. */
function stuck() { dead = over = true; setRate(0); say('stuck', `at ${Math.round(pos())} ms, step ${next}`); note('This replay can\'t be played'); }

// ------------------------------------------------------------------- pause, speed, jumps
const SPEEDS = [0.25, 0.5, 1, 1.5, 2], KEEP = 15000, LAST = 2000, DRAWN = 16; // (ms before a jump's goal: movement counts, small steps, drawn)
let speed = 1, paused = false, dead = false, goal = null, jumping = false, skipped = false, built = null, heard = null;
/** The clock as it should run now. */
const tick = () => setRate(paused || over || dead || view ? 0 : speed);
/** Where the player is: at a kept picture, on the way to a jump's goal, or where the game is. */
const here = () => (view ? view.f.t : goal == null ? pos() : goal);
/** Sounds aren't on the replay's clock: only heard while it plays, not slowed down. */
function sound() {
  const on = playing && !jumping && !paused && !over && !view && speed >= 1;
  if (on !== heard) { heard = on; say('sound', on ? 'on' : 'off'); }
}
/** Play / pause; at the end: from the start again. */
function toggle() {
  if (dead || !playing) return;
  if (view) {
    paused = !paused;
    if (!paused) { view.t = view.f.t; if (speed >= 1 && pos() - view.t > FILM.quiet) jump(view.t); } // (long without sound: rather the game itself)
    return;
  }
  paused = !over && !paused;
  if (over) { jump(tape.from); return; }
  if (!jumping) tick();
  sound();
}
function setSpeed(x) { speed = x; if (!jumping) tick(); sound(); }
/** One frame on or back; playing: pause first. */
function nudge(ms) {
  if (dead || !playing) return;
  if (!paused && (view || !over)) { toggle(); return; }
  paused = true;
  if (jumping) { if (ms < 0) jump(here() + ms); return; }
  const i = view ? film.indexOf(view.f) : -1, t = here();
  if (ms < 0) {
    const f = view ? film[i - 1] : kept(pos() - FILM.gap / 2);
    if (f && t - f.t < FILM.hole) show(f); else jump(t + ms, true);
  } else if (view) {
    const f = film[i + 1], n = f && f.t < pos() - 1 ? f.t : pos();
    if (n - t >= FILM.hole) jump(t + ms, true); else if (n === pos()) unview(); else show(f);
  } else if (!over) vBase += ms;
}
/** To `to` ms. Asked again while it's on its way: the last one counts. Paused and kept as a picture: that one (game: not then either). */
async function jump(to, game = false) {
  if (dead || !playing) return;
  to = Math.min(tape.end, Math.max(tape.from, to));
  const f = paused && !jumping && !game && kept(to);
  if (f) { show(f); return; }
  goal = to;
  if (jumping) return;
  jumping = true;
  sound();
  try {
    coverOn();
    unview(); cut();
    while (goal != null && !dead) {
      // (far behind, or the movement just before it was left out on the way to somewhere farther)
      if (goal < pos() || (skipped && goal < pos() + 5000)) await again();
      if (!dead) await runTo();
    }
  } catch (e) { oops('jump', e); } finally { jumping = false; running = false; coverOff(); }
  if (dead) return;
  // (messages that fade out do it in real time: what came on the way would still be there. Endless ones can't be finished)
  for (const a of document.getAnimations ? document.getAnimations() : []) { try { a.finish(); } catch { /* goes on */ } }
  tick();
  sound();
}
const battleCanvas = () => document.querySelector && document.querySelector('.BattleComponentStyle-canvasContainer canvas');
/**
 * The same battle from the start in the running game: its connection ends, a new one opens (patch replayAgain).
 * The new one only once the old picture is out of the page (~25 ms): the game ends its WebGL context at once, a battle that went on in it would be a white screen.
 */
async function again() {
  const old = battle, seen = battleCanvas(), t = real.now();
  window.__tkRpAgain = 1; window.__tkRpTank = 0;
  running = false; over = false; battle = null; started = null; stood = null; standAt = 0; next = 0; skipped = false; loaded.clear();
  setRate(1); // (the game builds it with its own timers)
  let mine = null;
  const there = new Promise((r) => { mine = built = r; });
  real.timeout(() => { if (built === mine) { built = null; stuck(); mine(); } }, 30000);
  old.close();
  const b = new Uint8Array(12);
  b.set([0, 10, 0, 32]); b.set(tape.space, 4);
  const open = () => {
    if (seen && seen.isConnected && real.now() - t < 3000) { real.timeout(open, 5); return; }
    if (seen && seen.isConnected) say('again', 'the old picture is still there');
    give(control, b.buffer);
  };
  real.timeout(open, 30);
  await there;
  if (!dead) say('again', `in ${Math.round(real.now() - t)} ms`);
}
/** How many ms before a jump's goal are kept for the steps back: up to a second, what there's room for. */
const fill = () => { const c = window.VideoEncoder && battleCanvas(); return c && c.width ? (Math.min(60, Math.floor(FILM.whole / (c.width * c.height * 4))) * 1000) / 60 : 0; };
/** Forward to the goal without drawing: big steps, small ones for the last seconds (what's on the screen then was made in them). */
async function runTo() {
  const ch = new MessageChannel();
  let go = null;
  ch.port1.onmessage = () => go();
  // (the game's own work in between: it builds tanks in the background)
  const turn = () => new Promise((r) => { go = r; ch.port2.postMessage(0); });
  const t = real.now(), p0 = pos();
  running = true; over = false; stood = null;
  setRate(0);
  while (goal != null && pos() < goal - 0.5) {
    const left = goal - pos();
    // (the last moment is drawn: paused, the game draws nothing new afterwards. Paused: more of it, kept for the steps back)
    const last = Math.max(DRAWN, paused && playing ? fill() : 0);
    if (left <= last) running = false;
    vBase += left > KEEP + 1 ? Math.min(4000, left - KEEP) : left > LAST + 1 ? Math.min(500, left - LAST) : left > last + 1 ? Math.min(33, left - last) : left > DRAWN + 1 ? Math.min(1000 / 60, left - DRAWN) : Math.min(DRAWN / 2, left);
    if (left > KEEP) skipped = true;
    const since = real.now(), from = goal - KEEP;
    while (!feed(from)) {
      if (real.now() - since > 30000) { running = false; ch.port1.close(); stuck(); return; }
      await turn(); due(); frames();
    }
    due(); drew = false; frames();
    if (!running && last > DRAWN) { try { shoot(true); } catch (e) { oops('film', e); } }
    await turn();
    running = true;
    if (goal != null && goal < pos() - 0.5) { running = false; ch.port1.close(); return; } // (another one, behind: jump() goes on)
  }
  if (goal != null && pos() - p0 > 1000) say('run', `from ${Math.round(p0 / 1000)} to ${Math.round(pos() / 1000)} s in ${Math.round(real.now() - t)} ms`);
  skipped = false;
  goal = null;
  running = false;
  ch.port1.close();
}

// ------------------------------------------------------------------- the last seconds as pictures
// (one frame back in the game itself is a whole jump: 3 s at the end of a long battle. So the last seconds that were drawn are kept, as a video in memory made by
// the graphics card, each picture with the HUD's elements of that moment. Paused, what's in there is shown at once (view); the game stands at its own place
// meanwhile, playing on goes through the kept ones back to it. No video encoder there: every step back is a jump)
const FILM = { off: false, ms: limits.ms, bytes: limits.video, open: limits.open, gap: 12, group: 6, whole: limits.whole, quiet: 2000, hole: 75 }; // (gap: ms between two, hole: more than that and one is missing; group: pictures from one whole one to the next; open: bytes for the ones made around the shown one; whole: bytes for the ones before a jump's goal, kept as they are; quiet: ms played on without sound at most)
let film = [], reel = null, view = null, drew = false, broke = 0;
/** Nothing kept any more. all: the encoder too (not for a jump: a new one took up to 2.6 s until its first picture). */
function cut(all = false) {
  for (const f of film) if (f.group.whole) drop(f);
  film = [];
  if (!reel) return;
  reel.bytes = 0; reel.wait.clear();
  if (!all) return;
  for (const x of [reel.enc, reel.dec]) { try { if (x) x.close(); } catch { /* closed itself */ } }
  if (reel.watch) reel.watch.disconnect();
  reel = null;
}
/** A picture kept as it is: gone (also one that's still being made). */
const drop = (f) => { f.group.over = true; for (const p of f.group.pics.values()) p.close(); };
const CODECS = []; // (the PC's, for a size: { w, h, c }; c null: none)
/** The video encoder for this size: the graphics card's, else the processor's. A fixed quality, if it can do that. */
async function codecFor(w, h) {
  const all = { width: w, height: h, framerate: 60, latencyMode: 'realtime', avc: { format: 'annexb' } }, rate = { bitrate: Math.round(w * h * 48) };
  for (const x of [{ codec: 'avc1.640033', hardwareAcceleration: 'prefer-hardware', bitrateMode: 'quantizer' }, { codec: 'avc1.640033', hardwareAcceleration: 'prefer-hardware', ...rate }, { codec: 'avc1.420033', hardwareAcceleration: 'prefer-software', ...rate }]) {
    try { if ((await window.VideoEncoder.isConfigSupported({ ...all, ...x })).supported) return { ...all, ...x }; } catch { /* the next one */ }
  }
  say('film', 'no video encoder');
  return null;
}
function reelFor(w, h) {
  if (reel && reel.w === w && reel.h === h) return reel;
  cut(true);
  const r = reel = { w, h, enc: null, dec: null, how: null, n: 0, bytes: 0, wait: new Map(), work: Promise.resolve(), jobs: [], open: null, hud: null, dirty: true, watch: null, full: 0 };
  // (it failed or doesn't answer: the next picture gets a new one, after the third time none)
  r.broken = (e) => {
    if (reel !== r) return;
    oops('film', e);
    if (++broke > 2) for (const x of CODECS) x.c = null;
    if (view) jump(here(), true); else cut(true);
  };
  const go = (c) => {
    if (!c || reel !== r || FILM.off) return;
    r.enc = new window.VideoEncoder({
      error: r.broken,
      output: (chunk, m) => {
        if (m && m.decoderConfig) r.how = m.decoderConfig;
        const f = r.wait.get(chunk.timestamp);
        if (f) { r.wait.delete(chunk.timestamp); f.chunk = chunk; r.bytes += chunk.byteLength; }
      },
    });
    r.enc.configure(c);
    r.q = c.bitrateMode ? { avc: { quantizer: 18 } } : {};
  };
  const known = CODECS.find((x) => x.w === w && x.h === h);
  if (known) go(known.c); else codecFor(w, h).then((c) => { CODECS.push({ w, h, c: broke > 2 ? null : c }); go(c); }).catch((e) => oops('film', e));
  return r;
}
/** The HUD's elements: beside the battle's canvas the game's, in the body the client's flag timers. */
function hudParts() {
  const c = battleCanvas();
  return [...(c ? c.parentElement.children : []), ...document.querySelectorAll('body > .tk-flagtimer, body > .tk-ctf-blink')].filter((e) => e.tagName !== 'CANVAS' && !e.hasAttribute('data-tk-film'));
}
/** What fades or moves by itself right now: how it looks, [part, its number in there, opacity, transform]. */
function moving() {
  const l = document.getAnimations();
  if (!l.length) return [];
  const parts = hudParts(), out = [];
  for (const a of l) {
    const e = a.effect && !a.effect.pseudoElement && a.effect.target, p = e ? parts.findIndex((x) => x.contains(e)) : -1;
    if (p < 0) continue;
    const s = getComputedStyle(e);
    out.push([p, e === parts[p] ? -1 : [...parts[p].querySelectorAll('*')].indexOf(e), s.opacity, s.transform]);
  }
  return out;
}
/**
 * Keeps the picture just drawn (only right after it: then it's gone from the canvas). whole: as it is, not as a video (at a jump's end: the graphics card's
 * encoder sometimes took half a second per picture there, for 30 s).
 */
function shoot(whole = false) {
  if (!whole && (FILM.off || cost.l.length % 2)) return;
  if (!drew || !window.VideoEncoder || view || !playing || dead) return;
  const c = battleCanvas(), t = now(), w = c ? c.width & ~1 : 0, h = c ? c.height & ~1 : 0;
  if (w < 64 || h < 64 || t == null) return;
  if (film.length && t < film[film.length - 1].t - 200) cut(); // (less: the tape stood, a player was loaded)
  const r = reelFor(w, h), last = film[film.length - 1];
  if ((last && t - last.t < FILM.gap) || (!whole && !r.enc)) return;
  if (!whole && r.enc.encodeQueueSize > 6) { r.full = r.full || real.now(); if (real.now() - r.full > 1500) { say('film', 'the encoder stands still'); cut(true); } return; }
  if (!whole) r.full = 0;
  if (!r.watch) { r.watch = new MutationObserver(() => { r.dirty = true; }); r.watch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); }
  if (r.watch.takeRecords().length || r.dirty) { r.dirty = false; r.hud = hudParts().map((e) => ({ into: e.parentElement, node: e.cloneNode(true) })); }
  const key = whole || !last || last.group.whole || last.group.list.length >= FILM.group, group = key ? { list: [], pics: null, ready: false, whole } : last.group;
  const f = { t, n: r.n++ * 16667, group, chunk: null, hud: r.hud, moving: moving() };
  if (whole) { group.pics = new Map(); window.createImageBitmap(c, 0, 0, w, h).then((p) => { group.pics.set(f.n, p); group.ready = true; if (group.over) p.close(); }, (e) => oops('film', e)); group.list.push(f); film.push(f); return; }
  const v = new window.VideoFrame(c, { timestamp: f.n, alpha: 'discard', visibleRect: { x: 0, y: 0, width: w, height: h } });
  r.wait.set(f.n, f);
  try { r.enc.encode(v, { keyFrame: key, ...r.q }); } catch (e) { r.broken(e); return; } finally { v.close(); }
  group.list.push(f); film.push(f);
  while (film.length > FILM.group && (t - film[0].t > FILM.ms || r.bytes > FILM.bytes)) {
    const g = film[0].group;
    for (const x of g.list) { if (g.whole) drop(x); if (x.chunk) r.bytes -= x.chunk.byteLength; r.wait.delete(x.n); }
    film = film.slice(g.list.length);
  }
}
/** Makes a group's pictures (one after the other; the graphics card only has room for a few at a time: copied and given back at once). */
function develop(g) {
  if (g.pics) return;
  const r = reel, pics = g.pics = new Map();
  r.work = r.work.then(async () => {
    if (g.pics !== pics || reel !== r || !r.enc) return;
    if (g.list.some((f) => !f.chunk)) await r.enc.flush();
    if (!r.dec) {
      r.dec = new window.VideoDecoder({ error: (e) => r.broken(e), output: (v) => { const into = r.open; r.jobs.push(window.createImageBitmap(v).then((p) => { into.set(v.timestamp, p); }).finally(() => v.close())); } });
      r.dec.configure({ ...r.how, optimizeForLatency: true });
    }
    r.open = pics; r.jobs = [];
    for (const f of g.list) r.dec.decode(f.chunk);
    await r.dec.flush();
    await Promise.all(r.jobs);
    if (g.pics === pics) g.ready = true; else for (const p of pics.values()) p.close();
  }).catch((e) => r.broken(e));
}
function forget(g) { if (g.whole) return; if (g.pics && g.ready) for (const p of g.pics.values()) p.close(); g.pics = null; g.ready = false; }
/** Shows a kept picture instead of the game's (as soon as it's made; the one before stays until then). */
function show(f) {
  if (!view) { view = { f, t: f.t, seen: null, pic: null, hud: [], open: new Set() }; tick(); sound(); }
  if (view.f !== f || view.seen !== f) view.asked = view.asked || real.now();
  view.f = f;
  const i = film.indexOf(f), near = new Set([f, ...(FILM.group * 3 * reel.w * reel.h * 4 <= FILM.open ? [film[i - FILM.group], film[i + FILM.group]] : [])].filter(Boolean).map((x) => x.group));
  for (const g of near) { develop(g); view.open.add(g); }
  for (const g of view.open) if (!near.has(g)) { forget(g); view.open.delete(g); }
  paint();
}
function paint() {
  const f = view.f, c = battleCanvas(), p = f !== view.seen && f.group.ready && f.group.pics.get(f.n);
  if (f === view.seen) view.asked = 0;
  if (!p || !c) { if (view.asked && real.now() - view.asked > 1500) reel.broken(new Error('a picture does not come')); return; }
  view.asked = 0;
  if (!view.pic) {
    view.pic = document.createElement('canvas');
    view.pic.setAttribute('data-tk-film', '');
    view.pic.width = reel.w; view.pic.height = reel.h;
    view.pic.style.cssText = `position:absolute;left:0;top:0;width:${(100 * reel.w) / c.width}%;height:${(100 * reel.h) / c.height}%;pointer-events:none`;
    c.after(view.pic);
    for (const e of hudParts()) e.setAttribute('data-tk-live', '');
  }
  view.pic.getContext('2d', { alpha: false }).drawImage(p, 0, 0);
  const old = view.seen;
  view.seen = f;
  if (old && old.hud === f.hud && !old.moving.length && !f.moving.length) return;
  for (const e of view.hud) e.remove();
  view.hud = f.hud.map((x) => { const e = x.node.cloneNode(true); e.setAttribute('data-tk-film', ''); return e; });
  for (const [k, n, opacity, transform] of f.moving) { const e = view.hud[k] && (n < 0 ? view.hud[k] : view.hud[k].querySelectorAll('*')[n]); if (e) Object.assign(e.style, { opacity, transform }); }
  view.hud.forEach((e, k) => f.hud[k].into.append(e));
}
/** The game's own picture again. */
function unview() {
  if (!view) return;
  for (const e of [view.pic, ...view.hud]) if (e) e.remove();
  for (const e of document.querySelectorAll('[data-tk-live]')) e.removeAttribute('data-tk-live');
  for (const g of view.open) forget(g);
  view = null;
  if (over) paused = false; // (stands at its end)
  if (!jumping) tick();
  sound();
}
/** The kept picture at `t` ms, none there (a gap: the encoder began or was too slow): null. any: the last one before it, however old. The game is there itself: null. */
function kept(t, any = false) { let f = null; for (const x of film) { if (x.t > t + 1) break; f = x; } return t < pos() - 1 && f && (any || t - f.t < FILM.hole) ? f : null; }
/**
 * Every frame: does keeping the pictures cost a weak PC its frames? Under 55 a second it's played 1.5 s with, without, with and without: both times clearly faster
 * without = no more of it in this replay (steps back are jumps then). Else asked again a minute later.
 */
const cost = { at: 0, last: 0, n: 0, l: [], next: 0 }; // (l: the frames per second so far; an odd number of them: nothing is kept now)
function measure() {
  const t = real.now(), plays = playing && !paused && !over && !jumping && !view && !dead && stood == null && !FILM.off && !!reel && !!reel.enc;
  if (!plays || t - cost.last > 500) { cost.at = 0; cost.l = []; }
  cost.last = t;
  if (!plays) return;
  if (!cost.at) { cost.at = t; cost.n = 0; return; }
  cost.n++;
  if (t - cost.at < 1500) return;
  const fps = (cost.n * 1000) / (t - cost.at);
  cost.at = t; cost.n = 0;
  if (!cost.l.length && (fps >= 55 || t < cost.next)) return;
  cost.l.push(fps);
  if (cost.l.length < 4) return;
  const l = cost.l;
  cost.l = []; cost.next = t + 60000;
  if (Math.min(l[1], l[3]) > 1.15 * Math.max(l[0], l[2])) { FILM.off = true; cut(true); }
  say('film', `${FILM.off ? 'off, it costs' : 'stays on,'} frames per second with / without: ${l.map(Math.round).join(' / ')}`);
}
/** Every frame: a kept picture that's ready now; playing: the next one, at the end the game goes on. */
let viewAt = 0;
function filmStep() {
  const r = real.now(), ms = Math.min(100, r - viewAt);
  viewAt = r;
  if (!view) return;
  if (!paused && view.seen === view.f) {
    view.t += ms * speed;
    const f = kept(view.t, true);
    if (!f) { unview(); return; }
    if (f !== view.f) { show(f); return; }
  }
  paint();
}

// ------------------------------------------------------------------- the made-up server
let socks = 0, control = null;
class ReplaySocket {
  constructor(url) {
    this.url = String(url); this.n = socks++;
    load(this.n ? 2 : 1); this.readyState = 0; this.said = 0;
    real.timeout(() => { this.readyState = 1; if (this.onopen) this.onopen({}); }, 5);
  }

  send(d) {
    const b = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    this.said++;
    if (this.readyState === 3) return;
    if (this.n === 0) { // (the first connection only says where the battle is: hash response, not scrambled, then "open space")
      if (this.said > 1) return;
      control = this;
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
      load(3);
      if (built) { const b = built; built = null; b(); } // (again)
      else if (tape.from > 200) { goal = tape.from; jumping = true; real.timeout(() => runTo().catch((e) => oops('run', e)).then(() => { jumping = false; tick(); if (!dead) step(); }), 0); }
      else real.timeout(step, 0); // (not in here: the game is still sending, what comes in would be answered into the same buffer)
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
const dotAt = track(tape.dotMs, tape.dot, 1, undefined, false);
const tankAt = track(tape.tankMs, tape.tank, 9, (j) => j > 6);
const now = () => (started == null ? null : frameAt - started);
let own = null; // (the own tank in this frame)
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
  // (patch replayDot: how high the dot in the middle stands, 0 - 1)
  dot: () => { const t = now(); return t != null && tape.dot.length ? Math.min(1, Math.max(0, dotAt(t)[0])) : 0.175; },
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
    try { if (k === 'keydown') key(e); else if (!KEYS.includes(k)) mouse(k, e); } catch (err) { oops('bar', err); }
    e.stopImmediatePropagation();
    if (e.cancelable) e.preventDefault();
  }, { capture: true, passive: false });
}
const KEY = { Escape: () => openMenu(false), Space: toggle, ArrowLeft: () => jump(here() - 5000), ArrowRight: () => jump(here() + 5000), Comma: () => nudge(-1000 / 60), Period: () => nudge(1000 / 60) };
function key(e) {
  if (!KEY[e.code] || e.ctrlKey || e.altKey || e.metaKey || (e.repeat && e.code === 'Space')) return;
  KEY[e.code]();
  wake();
}

// the bar at the bottom: play / pause, from the start, time, timeline, speed (its menu: a slider and the usual ones), away with it. Gone while the mouse is still
const CSS = `:host { position: fixed; z-index: 2147483647; left: 0; right: 0; bottom: 0; font: 500 13px Rubik, sans-serif; color: #e8f2f8; opacity: 0; visibility: hidden; transform: translateY(10px); transition: opacity .2s, transform .2s, visibility 0s .2s; pointer-events: none; user-select: none }
:host([on]) { opacity: 1; visibility: visible; transform: none; transition: opacity .2s, transform .2s; }
.bar, .menu { background: linear-gradient(180deg, rgba(16,38,54,.82), rgba(6,20,31,.9)); backdrop-filter: blur(14px) saturate(140%); border: 1px solid rgba(160,205,235,.16); box-shadow: 0 14px 40px rgba(0,0,0,.5), inset 0 1px 0 rgba(255,255,255,.07); pointer-events: auto }
.bar { position: relative; display: flex; align-items: center; gap: 10px; margin: 0 auto 16px; width: min(860px, calc(100vw - 32px)); box-sizing: border-box; height: 52px; padding: 0 12px 0 9px; border-radius: 26px }
[data-do] { cursor: pointer; display: flex; align-items: center; justify-content: center; flex: none; color: #9fc3da; transition: background .15s, color .15s, transform .1s }
[data-do]:hover { color: #fff; background: rgba(160,205,235,.15) }
[data-do]:active { transform: scale(.94) }
svg { width: 16px; height: 16px; fill: currentColor; pointer-events: none }
[data-do=play] { width: 36px; height: 36px; border-radius: 50%; color: #06141f; background: #76ff33; box-shadow: 0 2px 12px rgba(118,255,51,.3) }
[data-do=play]:hover { color: #06141f; background: #98ff66 }
[data-do=play] .b { display: none } [data-do=play].stands .a { display: none } [data-do=play].stands .b { display: block }
[data-do=start] { width: 32px; height: 32px; border-radius: 50% }
.time { font-variant-numeric: tabular-nums; min-width: 38px; text-align: center } .all { color: #8fb2c6 }
.line { flex: 1; height: 32px; position: relative; cursor: pointer; touch-action: none }
.line i { position: absolute; left: 0; top: 14px; height: 4px; border-radius: 4px; background: rgba(160,205,235,.2); width: 100%; transition: top .12s, height .12s }
.line .done { background: linear-gradient(90deg, #39c46a, #76ff33); width: 0 }
.line b { position: absolute; top: 9px; width: 14px; height: 14px; margin-left: -7px; border-radius: 50%; background: #fff; box-shadow: 0 1px 5px rgba(0,0,0,.5); transform: scale(.7); transition: transform .12s }
.line:hover i, .line.held i { top: 13px; height: 6px } .line:hover b, .line.held b { transform: none }
[data-do=menu] { gap: 6px; width: 78px; box-sizing: border-box; height: 32px; border-radius: 16px; font-variant-numeric: tabular-nums }
[data-do=menu] svg { width: 18px; height: 18px }
[data-do=menu] svg, [data-do=hide] svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round }
/* (a small tab on the bar's upper edge, in its middle; a bit more than what's seen can be clicked) */
[data-do=hide] { position: absolute; left: 50%; bottom: 100%; width: 40px; height: 17px; margin-left: -20px; border-radius: 10px 10px 0 0; background: rgba(16,38,54,.86); border: 1px solid rgba(160,205,235,.16); border-bottom: 0; box-sizing: border-box; transform-origin: bottom }
[data-do=hide]:hover { background: rgba(44,74,94,.95) } [data-do=hide]::before { content: ''; position: absolute; inset: -6px -6px 0 }
[data-do=hide] svg { width: 14px; height: 14px }
[data-do=menu] span { min-width: 34px; text-align: center }
[data-do=menu].on { color: #fff; background: rgba(160,205,235,.15) } [data-do=menu].other { color: #76ff33 }
/* (its middle over the button's: 12 + 78 / 2 - 264 / 2; a narrow window: 8 px from its edge) */
.menu { position: absolute; right: max(-81px, 8px - max(16px, (100vw - 860px) / 2)); bottom: 62px; width: 264px; box-sizing: border-box; padding: 14px 16px; border-radius: 16px; opacity: 0; visibility: hidden; transform: translateY(6px); transition: opacity .15s, transform .15s, visibility 0s .15s }
.menu.on { opacity: 1; visibility: visible; transform: none; transition: opacity .15s, transform .15s }
.now { text-align: center; font-size: 18px; font-variant-numeric: tabular-nums }
.ends span { flex: 1; text-align: center } .ends span:first-child { text-align: left } .ends span:last-child { text-align: right }
.ends { display: flex; margin: -4px 0 12px; font-size: 11px; color: #8fb2c6 }
.slide::before { content: ''; position: absolute; left: 50%; top: 10px; width: 2px; height: 12px; margin-left: -1px; border-radius: 1px; background: rgba(160,205,235,.35) }
.speeds { display: flex; gap: 6px }
[data-do=speed] { flex: 1; height: 28px; border-radius: 8px; font-size: 12px; background: rgba(160,205,235,.08) }
[data-do=speed].on { color: #06141f; background: #76ff33 }`;
const ICON = { play: 'M5 2.6c0-.7.8-1.1 1.4-.8l7.4 5.3c.5.4.5 1.1 0 1.5l-7.4 5.5c-.6.4-1.4 0-1.4-.7z', pause: 'M4.5 2h1.4c.6 0 1 .4 1 1v10c0 .6-.4 1-1 1H4.500c-.6 0-1-.4-1-1V3c0-.6.4-1 1-1zM10.100 2h1.4c.6 0 1 .4 1 1v10c0 .6-.4 1-1 1h-1.400c-.6 0-1-.4-1-1V3c0-.6.4-1 1-1z',
  start: 'M2.500 2.500h1.800v11H2.500zM13.500 3.300v9.400c0 .6-.7 1-1.200.6L5.700 8.600c-.4-.3-.4-.9 0-1.200l6.600-4.700c.5-.4 1.200 0 1.200.6z', hide: 'M3.5 6l4.5 4.5L12.5 6', speed: 'M3.200 13.200a6.500 6.500 0 1 1 9.600 0M8 9l2.800-3.400' };
const svg = (n, cls = '') => `<svg class="${cls}" viewBox="0 0 16 16"><path d="${ICON[n]}"/></svg>`;
// the picture it jumps from, over everything but the bar: after a moment (not for short ones) it turns grey, with three dots
const COVER = `:host { position: fixed; inset: 0; z-index: 2147483646; background: #000; display: none; pointer-events: none }
:host([on]) { display: block }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; animation: grey .25s .15s both }
.dots { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 12px; animation: in .25s .15s both }
.dots i { width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 1px 8px rgba(0,0,0,.5); animation: dot 1s infinite ease-in-out both }
.dots i:nth-child(2) { animation-delay: .15s } .dots i:nth-child(3) { animation-delay: .3s }
@keyframes grey { to { filter: grayscale(1) brightness(.5) } }
@keyframes in { from { opacity: 0 } }
@keyframes dot { 0%, 70%, 100% { transform: scale(.6); opacity: .45 } 35% { transform: scale(1); opacity: 1 } }`;
let cover = null;
function coverOn() {
  const c = (view && view.pic) || battleCanvas();
  if (!c || !c.width) return;
  if (!cover) {
    const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${COVER}</style><canvas></canvas><div class="dots"><i></i><i></i><i></i></div>`;
    cover = { host, pic: root.querySelector('canvas') };
    document.documentElement.append(host);
  }
  // (what the game drew is only there right after it drew, and it only draws when time goes by)
  if (!view) { running = false; vBase += 1; frames(); }
  cover.pic.width = c.width; cover.pic.height = c.height;
  cover.pic.getContext('2d').drawImage(c, 0, 0);
  cover.host.toggleAttribute('on', true);
}
/** Gone once the new picture is on the screen. */
function coverOff() { if (cover) real.raf(() => real.raf(() => { if (!jumping) cover.host.toggleAttribute('on', false); })); }

let pressed = false; // (the mouse button went down on the picture, not on the bar)
let bar = null, drag = null, slide = false, menu = false, awake = 0, inside = false, shown = '', moved = 0, arrow = true, gone = null; // (gone: put away by its button { x, y, lx, ly: where the mouse was last, at: when, off: it's off the button and lay still there })
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// (the slider: 1x in its middle, 0.1x on the left, 2x on the right, in steps of 0.05)
const speedOf = (f) => (Math.abs(f - 0.5) < 0.03 ? 1 : Math.round((f < 0.5 ? 0.1 + 1.8 * f : 2 * f) * 20) / 20);
const placeOf = (x) => (x < 1 ? (x - 0.1) / 1.8 : x / 2);
function buildBar() {
  if (!document.documentElement || bar) return;
  const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style><div class="bar"><div data-do="play">${svg('pause', 'a')}${svg('play', 'b')}</div><div data-do="start">${svg('start')}</div>
<div class="time at"></div><div class="line way"><i></i><i class="done"></i><b></b></div><div class="time all"></div><div data-do="menu">${svg('speed')}<span></span></div><div data-do="hide">${svg('hide')}</div>
<div class="menu"><div class="now"></div><div class="line slide"><i></i><i class="done"></i><b></b></div><div class="ends"><span>0.1x</span><span>1x</span><span>2x</span></div>
<div class="speeds">${SPEEDS.map((x) => `<div data-do="speed" data-x="${x}">${x}x</div>`).join('')}</div></div></div>`;
  const q = (s) => root.querySelector(s);
  bar = { host, play: q('[data-do=play]'), at: q('.at'), all: q('.all'), line: q('.way'), done: q('.way .done'), knob: q('.way b'), button: q('[data-do=menu]'), label: q('[data-do=menu] span'),
    menu: q('.menu'), now: q('.now'), slide: q('.slide'), slideDone: q('.slide .done'), slideKnob: q('.slide b'), speeds: [...root.querySelectorAll('[data-do=speed]')] };
  document.documentElement.append(host);
}
/** The speed's menu. Esc closes it before the window (replay-window.js has to know). */
function openMenu(on) { if (menu !== on) { menu = on; say('menu', on ? 'on' : 'off'); } }
/** Seen for a while again. */
function wake() { gone = null; awake = real.now(); }
/** Put away: the mouse on its way off the button doesn't bring it back, however late it goes; only once it lay still somewhere else and moves again. */
function stays(e) {
  if (!gone) return false;
  const now = real.now(), rested = now - gone.at > 500, far = () => Math.hypot(gone.lx - gone.x, gone.ly - gone.y);
  if (rested && (gone.off || far() > 40)) { gone.off = true; gone.x = gone.lx; gone.y = gone.ly; }
  gone.at = now; gone.lx = e.clientX; gone.ly = e.clientY;
  return !gone.off || far() < 12;
}
/** Where on a line the mouse is, 0 - 1. */
const part = (line, e) => { const r = line.getBoundingClientRect(); return Math.min(1, Math.max(0, (e.clientX - r.left) / (r.width || 1))); };
const timeAt = (e) => tape.from + (tape.end - tape.from) * part(bar.line, e);
function mouse(k, e) {
  if (k === 'mousemove' || k === 'pointermove' || k === 'click') moved = real.now();
  if (k === 'mousemove' || k === 'pointermove') { if (stays(e)) return; wake(); }
  if (!bar || !playing || dead) return;
  const way = e.composedPath ? e.composedPath() : [];
  if (k === 'pointermove') {
    inside = way.includes(bar.host);
    if (drag != null) drag = timeAt(e);
    if (slide) setSpeed(speedOf(part(bar.slide, e)));
  }
  if (k === 'pointerdown') {
    pressed = !menu && !way.includes(bar.host); // (with the menu open a click beside it only closes that)
    if (menu && !way.includes(bar.menu) && !way.includes(bar.button)) openMenu(false);
    if (e.button !== 0) return;
    const l = way.find((x) => x === bar.line || x === bar.slide);
    if (!l) return;
    if (l.setPointerCapture) l.setPointerCapture(e.pointerId); // (goes on beside it)
    if (l === bar.line) drag = timeAt(e); else { slide = true; setSpeed(speedOf(part(l, e))); }
  }
  if (k === 'pointerup') { const to = drag; drag = null; slide = false; if (to != null) jump(to); }
  if (k !== 'click') return;
  const b = way.find((x) => x.dataset && x.dataset.do);
  if (!b) { if (pressed && !way.includes(bar.host)) toggle(); return; } // (the picture itself)
  if (b.dataset.do === 'play') toggle();
  if (b.dataset.do === 'start') jump(tape.from);
  if (b.dataset.do === 'menu') openMenu(!menu);
  if (b.dataset.do === 'hide') { inside = false; gone = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, at: real.now(), off: false }; }
  if (b.dataset.do === 'speed') setSpeed(Number(b.dataset.x));
}
window.addEventListener('mouseout', (e) => { if (!e.relatedTarget) inside = false; }); // (out of the window)
/** Every frame: the bar as things are. Only what changed, and no element is made anew: one that's gone between press and release gets no click. */
function draw() {
  if (!bar) return;
  const on = playing && !dead && !gone && ((over && !view) || drag != null || slide || inside || jumping || real.now() - awake < 2500);
  if (on !== bar.host.hasAttribute('on')) bar.host.toggleAttribute('on', on);
  // (the mouse pointer: with the bar, and without it (put away) as long as the mouse moves)
  const see = on || !playing || dead || real.now() - moved < 2500;
  if (see !== arrow) { arrow = see; document.documentElement.style.cursor = see ? '' : 'none'; }
  if (!on) { openMenu(false); bar.menu.classList.remove('on'); shown = ''; return; }
  const len = tape.end - tape.from || 1, at = Math.min(len, Math.max(0, (view ? view.f.t : pos()) - tape.from)), stands = paused || (over && !view), to = Math.min(len, drag != null ? drag - tape.from : goal != null ? goal - tape.from : at);
  const now_ = [Math.round((at / len) * 2000), Math.round((to / len) * 2000), clock(to), stands, speed, menu, drag != null, slide].join();
  if (now_ === shown) return;
  shown = now_;
  bar.done.style.width = `${(at / len) * 100}%`;
  bar.knob.style.left = `${(to / len) * 100}%`;
  bar.at.textContent = clock(to);
  bar.all.textContent = clock(len);
  bar.play.classList.toggle('stands', stands);
  bar.line.classList.toggle('held', drag != null);
  bar.slide.classList.toggle('held', slide);
  bar.button.classList.toggle('on', menu);
  bar.button.classList.toggle('other', speed !== 1);
  bar.menu.classList.toggle('on', menu);
  bar.label.textContent = bar.now.textContent = `${speed}x`;
  bar.slideDone.style.width = bar.slideKnob.style.left = `${placeOf(speed) * 100}%`;
  for (const x of bar.speeds) x.classList.toggle('on', Number(x.dataset.x) === speed);
}

// the loading screen: which battle, how far it is. Only moved by transform / opacity: the game's work (a second at a time) doesn't stop that
const LOAD = `:host { position: fixed; inset: 0; z-index: 2147483647; overflow: hidden; background: #001926; color: #fff; font: 400 15px "Segoe UI", sans-serif; transition: opacity .45s; user-select: none }
:host([off]) { opacity: 0; pointer-events: none }
.glow { position: absolute; width: 90vmax; height: 90vmax; border-radius: 50%; animation: drift 9s infinite alternate ease-in-out }
.g1 { left: -30vmax; top: -50vmax; background: radial-gradient(closest-side, rgba(38,132,190,.34), transparent) }
.g2 { right: -35vmax; bottom: -55vmax; background: radial-gradient(closest-side, rgba(88,220,70,.17), transparent); animation-delay: -5s }
.mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 0 24px; animation: in .5s both }
.what { font-size: 12px; font-weight: 600; letter-spacing: .42em; margin-right: -.42em; color: #76ff33 }
.map { margin-top: 12px; font-size: 26px; line-height: 1.2; font-weight: 600 } .map span { font-weight: 400 }
.sub { margin-top: 6px; min-height: 21px; color: #8fb2c6 }
.way { position: relative; margin-top: 30px; width: min(320px, 70vw); height: 4px; border-radius: 4px; overflow: hidden; background: rgba(160,205,235,.16) }
.way i { position: absolute; inset: 0; border-radius: 4px; overflow: hidden; background: linear-gradient(90deg, #39c46a, #76ff33); transform: translateX(-100%); transition: transform 5s cubic-bezier(.1,.6,.3,1) }
.way b { position: absolute; inset: 0; background: linear-gradient(90deg, transparent, rgba(255,255,255,.5), transparent); animation: shine 1.5s infinite linear }
.link { position: absolute; left: 0; right: 0; bottom: 18px; text-align: center; font-size: 12px; color: rgba(160,205,235,.38) }
:host([bad]) .way, :host([bad]) .what, :host([bad]) .link { display: none } :host([bad]) .map { font-size: 24px }
@keyframes drift { to { transform: translate(7vmax, 5vmax) scale(1.12) } }
@keyframes shine { from { transform: translateX(-100%) } to { transform: translateX(100%) } }
@keyframes in { from { opacity: 0; transform: translateY(8px) } }`;
// (how far the line goes in each step, in how many s: the page and its script, the game's pictures, the battle, up to its start;
// a later round of a battle: everything before it first, 5 s for 25 minutes)
const STEPS = [[30, 5], [62, 1.6], [84, 0.9], [97, 1.4 + ((tape && tape.from) || 0) / 400000], [100, 0.25]];
const ABOUT = (T && T.about) || {};
let box = null, want = null, at = -1; // (want: a text instead)
function buildLoad() {
  if (!document.documentElement || box) return;
  const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' }), q = (s) => root.querySelector(s);
  host.setAttribute('data-tk-replay', '');
  root.innerHTML = `<style>${LOAD}</style><div class="glow g1"></div><div class="glow g2"></div><div class="mid"><div class="what">REPLAY</div><div class="map"></div><div class="sub"></div><div class="way"><i></i><b></b></div></div><div class="link"></div>`;
  box = { host, map: q('.map'), sub: q('.sub'), line: q('.way i') };
  q('.link').textContent = ABOUT.link || '';
  const d = ABOUT.at ? new real.Date(ABOUT.at) : null;
  box.map.textContent = ABOUT.map || 'Loading…';
  const rest = [ABOUT.mode, ABOUT.size].filter(Boolean).join(' ');
  if (ABOUT.map && rest) { const s = document.createElement('span'); s.textContent = ` ${rest}`; box.map.append(s); }
  box.sub.textContent = [ABOUT.type, d && `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`].filter(Boolean).join(' · ');
  document.documentElement.append(host);
  if (want) note(want); else load(Math.max(0, at), true);
}
/** The loading screen's line: step n (STEPS) has begun; 4 = it plays, the screen goes. */
function load(n, again_ = false) {
  if (n <= at && !again_) return;
  at = n;
  if (!box || want) return;
  void box.line.offsetWidth; // (from where it is)
  box.line.style.transition = `transform ${STEPS[n][1]}s cubic-bezier(.1,.6,.3,1)`;
  box.line.style.transform = `translateX(${STEPS[n][0] - 100}%)`;
  if (n === 4) { box.host.toggleAttribute('off', true); real.timeout(() => { if (!want) box.host.style.display = 'none'; }, 600); }
}
/** It can't go on: a text over everything. */
function note(text) {
  want = text;
  if (!box) return;
  box.host.style.display = '';
  box.host.toggleAttribute('off', false); box.host.toggleAttribute('bad', true);
  box.map.textContent = text; box.sub.textContent = '';
}
// (what does nothing in a replay: the pause button, the results' buttons; ping and version would be wrong. F11 and Tab work)
const HIDE = '.BattleHudComponentStyle-pauseButton, .BattleHudFpsComponentStyle-container, .ClientInfoComponentStyle-main, .BattleResultNavigationComponentStyle-commonBlockProBattleButton, .BattleResultNavigationComponentStyle-commonBlockBattleResultNavigation, .BattleResultNavigationComponentStyle-commonBlockButtonNextLeave';
new MutationObserver((_l, o) => {
  if (!document.documentElement) return;
  o.disconnect();
  const s = document.createElement('style');
  s.textContent = `${HIDE} { display: none !important; } [data-tk-live] { opacity: 0 !important; } [data-tk-film], [data-tk-film] * { animation: none !important; transition: none !important; }`;
  document.documentElement.append(s);
  buildLoad();
  buildBar();
}).observe(document, { childList: true });
window.addEventListener('error', (e) => oops('page', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => oops('promise', e.reason));
window.__tkReplay = () => ({ pos: Math.round(view ? view.f.t : pos()), film: film.length ? { n: film.length, from: Math.round(film[0].t), to: Math.round(film[film.length - 1].t), mb: Math.round(reel.bytes / 1e6), view: !!view, seen: !!view && view.seen === view.f } : null, next, of: tape.ms.length, from: tape.from, end: tape.end, playing, over, paused, speed, jumping, standing: stood != null, errors, room: { of: ROOM.indexOf(limits), files: Math.round((limits.files - FILES.raw) / 1e6), decoded: Math.round((limits.decoded - FILES.made) / 1e6), off: FILM.off }, cam: started == null ? null : camAt(pos()), tank: own });
Object.assign(window.__tkReplay, { jump, setSpeed, speedOf, placeOf, film: () => film.map((f) => f.t) }); // (tests)
