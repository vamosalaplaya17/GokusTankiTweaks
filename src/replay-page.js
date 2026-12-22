'use strict';

/**
 * The replay window's page script (0.3.1, stage 2 of notes/replay.md), run before the game. The client's own page script (src/page) runs inside it for the HUD,
 * cut off: its ipcRenderer is made up too (clientHud).
 * The game in here only ever talks to this file: its WebSocket is made up (no real one exists in this window, main.js blocks them too), what it sends ends
 * here, what it gets is the recorded battle (src/replay-tape.js), seen through the recorded camera. Its clock, frames and timers are the replay's: pause, speed,
 * and jumps (stage 3): forward = run there without drawing, back = the same battle again in the running game (again), then forward.
 * Two views (stage 4): a player's (the recorder: the recorded camera; another one: a camera behind his tank) and the spectator's, a camera of its own that flies freely, in
 * real time, also while the replay stands still.
 */

const { ipcRenderer } = require('electron');

// (the window's own messages, replay-window.js NOTE: not the game)
if (location.protocol !== 'https:') return;

const T = ipcRenderer.sendSync('tk:rp-tape'); // (the tape, the game's settings, texts)
const tape = T && T.tape;
const real = { now: performance.now.bind(performance), raf: window.requestAnimationFrame.bind(window), timeout: window.setTimeout.bind(window), Date };
// An encoder may still be flushing after the replay clock has paused.
const videoClock = T?.video && [real.timeout, window.clearTimeout.bind(window), window.setInterval.bind(window),
  window.clearInterval.bind(window), real.Date, { now: real.now, timeOrigin: performance.timeOrigin }];
// Chromium can deliver only one animation callback a second to a hidden
// window. Leave room for the game to draw between capture deadlines.
if (T?.video) real.raf = fn => real.timeout(fn, Math.floor(500 / T.video.fps));
const say = (what, text = '') => ipcRenderer.send('tk:rp-say', what, String(text).slice(0, 600));
// Protect search fields and favourite notes from single-letter Spotify bindings.
window.addEventListener('focusin', e => { if (/^(INPUT|TEXTAREA)$/.test(e.composedPath()[0]?.tagName)) say('editing', 'on'); }, true);
window.addEventListener('focusout', () => say('editing', 'off'), true);
if (tape) { window.__tkRpMe = tape.me; window.__tkRpAlfa = tape.alfa; } // (patches replayMe, replayTeam: whose eyes)
let errors = 0;
const oops = (where, e) => { if (++errors <= 5) say('error', `${where}: ${(e && (e.stack || e.message)) || e}`); };
// The picker and the player share the same Spotify panel. Install it before the replay replaces
// the clock, so polling, dragging and notes work even when paused. No game IPC in this scope.
const music = T && T.spotifyUI ? replayMusic(T.spotifyUI) : null;
function replayMusic(source) {
  try {
    const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' });
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;cursor:default';
    const ensureHost = () => { if (!host.isConnected) document.documentElement.append(host); };
    const h = (tag, attrs, ...children) => {
      const el = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      el.append(...children);
      return el;
    };
    root.append(h('style', {}, '[data-tk-spotify],[data-tk-spdrop]{pointer-events:auto;cursor:default} [data-out]{display:none!important} .tk-spnote{bottom:92px!important;left:var(--middle,50%)!important}'));
    const room = () => window.__tkReplay?.shelf?.()?.edge() || innerWidth;
    const env = {
      root, h, ensureHost, settings: {}, save() {}, hud: { warn: oops },
      histEsc: text => { const el = document.createElement('span'); el.textContent = text; return el.innerHTML; },
      Date: real.Date, requestAnimationFrame: real.raf, setTimeout: real.timeout,
      setInterval: window.setInterval.bind(window), clearInterval: window.clearInterval.bind(window), clearTimeout: window.clearTimeout.bind(window),
      ipcRenderer: {
        send() {},
        invoke: (_, { action, value }) => ipcRenderer.invoke('tk:rp-spotify', action, value),
        on: (channel, handler) => ipcRenderer.on(channel, (...args) => {
          ensureHost();
          host.style.setProperty('--middle', Math.max(Math.min(220, innerWidth / 2), room() / 2) + 'px');
          handler(...args);
        }),
      },
    };
    const ui = new Function(...Object.keys(env), `"use strict";\n${source}\nreturn { sp, spOutside, closeSpotify };\n//# sourceURL=replay-spotify.js`)(...Object.values(env));
    const { sp } = ui;
    sp.layer = root;
    sp.room = room;
    sp.onPanel = open => {
      say('spotify', open ? 'on' : 'off');
      if (open && tape) { endTurn(); openMenu(''); wake(); }
    };
    ipcRenderer.on('tk:rp-spotify-esc', () => {
      if (sp.pl) sp.pl.el.querySelector('input')._onEscape();
      else if (sp.el) ui.closeSpotify();
    });
    // The replay consumes pointer events in capture. Run the panel's outside-click check first.
    window.addEventListener('pointerdown', e => { if (sp.el) ui.spOutside(e); }, true);
    window.addEventListener('keydown', e => {
      const input = root.activeElement;
      if (!input || input.tagName !== 'INPUT') return;
      if (e.key === 'Enter' && input._onEnter) { e.preventDefault(); input._onEnter(); }
      if (input._onKey) input._onKey(e);
      e.stopImmediatePropagation();
    }, true);
    return { owns: e => e.composedPath().includes(host), open: () => !!sp.el };
  } catch (e) { oops('Spotify panel', e); return null; }
}
// (the main menu's REPLAYS: the manager without a replay, nothing of the game here; stage 6, shelfAlone at the end)
if (T && T.alone) { shelfAlone(T, say, ipcRenderer); return; }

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
  // The game's loader arms a one-minute disconnect timeout before the battle starts.
  // Fast-forwarding to a later round can cross that minute before the loader unmounts.
  // Use real time for this startup timeout, even with an older cached game script.
  const loader = !every && wait === 60000 && !playing && started == null;
  timers.set(id, { f, at: loader ? Infinity : vNow() + wait, args, every: every ? Math.max(4, wait) : 0 });
  real.timeout(loader ? () => {
    const timer = timers.get(id);
    if (timer) { timer.at = vNow(); due(); }
  } : due, wait);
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
// (no picture is kept from here while a jump runs: the jump keeps its own, and a battle being built again may draw at the tape's start)
const pump = () => { hitch(); try { autoStep(); fly(); } catch (e) { oops('fly', e); } const first = raw; if (!running) { drew = false; frames(); jumpSaid(); if (drew) raw = false; } try { if (!running && !look && !first && !jumping) shoot(); look = false; measure(); filmStep(); } catch (e) { oops('film', e); } try { draw(); } catch (e) { oops('bar', e); } try { shelfStep(); } catch (e) { oops('shelf', e); } real.raf(pump); };
// (frames that came late while it plays, into the log: where a replay stutters on his PC. slowTold: lines so far, also for long waits in step())
let pumpAt = 0, slowTold = 0;
function hitch() {
  const r = real.now(), gap = r - pumpAt;
  pumpAt = r;
  if (gap >= 60 && gap < 5000 && playing && !over && !running && !jumping && rate > 0 && !document.hidden && ++slowTold <= 20) say('slow', `frame after ${Math.round(gap)} ms at ${barTime(pos())}`);
}
/** The bar's time of a moment of the tape (m:ss.s). */
const barTime = (ms) => { const s = Math.max(0, (ms - tape.from) / 1000); return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
real.raf(pump);
// (nothing is drawn while it jumps: the game skips its whole picture, patch replayDraw; what's drawn elsewhere goes nowhere)
window.__tkRpSkip = () => running;
// (patch replayLook: the game's frame limit counts the replay's time)
let look = false; // (the camera moved while it stands still: this frame is drawn anyway)
// (the battle was built again, nothing of it drawn yet. Its first picture has no kill feed (the game lays that out while drawing it): never a kept one)
let raw = false;
window.__tkRpLook = () => !!T.video || look || (!running && rate > 0 && rate < 1);
// (patch replayPlate: it stands still, a name plate switched on or off by another view is there / gone at once instead of fading by the replay's time)
window.__tkRpStill = () => !running && rate === 0;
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
// The sounds go by the replay's clock (his question 2026-12-10, before: silent below 1x, as they are above): each one as much longer and lower, or shorter and higher, as the
// picture is slower or faster. The game gives a sound its speed once, before it starts ("createBufferSource", playbackRate.value), so it's that times the replay's.
// The game's second kind of sound, a file played as it comes in ("new Audio"), gets the same (streams).
const sounds = new Map(), streams = new Set(); // a sound that plays -> the speed the game gave it; the files that play
let volume = Number.isInteger(T?.volume) ? T.volume : 100, lastVolume = volume || 100, output = null;
window.__tkRpOutput = (context) => {
  try {
    const node = context.createGain();
    node.gain.value = volume / 100;
    node.connect(context.destination);
    output = node;
    return node;
  } catch (e) { oops('volume', e); return context.destination; }
};
function setVolume(value) {
  if (value === volume) return;
  volume = value;
  if (volume) lastVolume = volume;
  // Smooth the tiny steps while dragging. The page mute on pause and seek still wins.
  if (output) output.gain.setTargetAtTime(volume / 100, output.context.currentTime, 0.008);
  say('volume', volume);
}
let tune = 1;
function tuneStream(m) { m.preservesPitch = false; m.defaultPlaybackRate = tune; m.playbackRate = tune; } // (default: a file that's still to load begins with that one)
function setTune(x) {
  x = x > 0 ? x : 1;
  if (x === tune) return;
  tune = x;
  for (const [n, r] of sounds) { try { n.playbackRate.value = r * x; } catch { sounds.delete(n); } }
  for (const m of streams) { try { tuneStream(m); } catch { streams.delete(m); } }
}
if (window.HTMLMediaElement) {
  const f = window.HTMLMediaElement.prototype.play;
  window.HTMLMediaElement.prototype.play = function (...a) {
    try {
      if (!streams.has(this)) { streams.add(this); for (const k of ['pause', 'ended']) this.addEventListener(k, () => streams.delete(this)); }
      tuneStream(this);
    } catch { /* plays as it is */ }
    return f.apply(this, a);
  };
}
if (window.AudioBufferSourceNode) {
  const f = window.AudioBufferSourceNode.prototype.start;
  window.AudioBufferSourceNode.prototype.start = function (...a) {
    f.apply(this, a);
    if (running && !this.loop) { this.stop(); return; }
    try {
      const r = this.playbackRate.value;
      sounds.set(this, r);
      this.addEventListener('ended', () => sounds.delete(this), { once: true });
      if (tune !== 1) this.playbackRate.value = r * tune;
    } catch { /* plays as it is */ }
  };
}

// ------------------------------------------------------------------- how much may stay in memory
// (by the PC's, in GB: all of it, what's free when the replay opens. Integrated graphics take theirs from it as well. Bytes: files, decoded: below; ms, video, whole, open: FILM)
const ROOM = [
  { all: 13, free: 3, files: 250e6, decoded: 500e6, ms: 11000, video: 250e6, whole: 300e6, open: 300e6 }, // (11 s, his wish 2026-12-11: two steps of 5 s back are both in it)
  { all: 5.5, free: 1.5, files: 120e6, decoded: 150e6, ms: 6000, video: 100e6, whole: 120e6, open: 120e6 },
  { all: 0, free: 0, files: 60e6, decoded: 0, ms: 4000, video: 50e6, whole: 60e6, open: 0 },
];
const limits = (() => { const r = T && T.ram, gb = (x) => x / 2 ** 30; return r ? ROOM.find((x) => gb(r.all) >= x.all && gb(r.free) >= x.free) || ROOM[2] : ROOM[0]; })();
// ------------------------------------------------------------------- files stay in memory
// (after a jump back the game loads the map again: 69 files, half of the jump. Kept: what came in, its pictures and sounds decoded, as far as there's room)
const FILES = { files: new Map(), of: new WeakMap(), raw: limits.files, made: limits.decoded, busy: 0, came: 0 }; // (of: a blob / buffer given to the game -> its file; bytes left; busy, came: files on their way, done: begins())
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
    FILES.busy++;
    try {
      if (typeof q !== 'string' || o || !q.startsWith('https:')) return await get(q, o);
      let e = FILES.files.get(q);
      if (e) return answer(q, e);
      const r = await get(q);
      if (!r.ok) return r;
      e = { buf: await r.arrayBuffer(), type: r.headers.get('content-type') || '', blob: null, pics: new Map() };
      if (!FILES.files.has(q) && e.buf.byteLength <= FILES.raw) { FILES.raw -= e.buf.byteLength; FILES.files.set(q, e); }
      return answer(q, FILES.files.get(q) || e);
    } finally { FILES.busy--; FILES.came++; }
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
// (the tape stands, waiting for the game: its time stands from that moment on, also for frames drawn before step() comes again and puts `started` on; else
// they went on for a few ms and the next one jumped back)
const atStand = (v) => (stood != null ? Math.min(v, stood) : v);
const pos = () => (started == null ? 0 : atStand(vNow()) - started);
const bytesOf = (i) => tape.bytes.slice(tape.at[i], tape.at[i + 1]);
const num = (b, at = 0) => b[at] * 16777216 + b[at + 1] * 65536 + b[at + 2] * 256 + b[at + 3];
function give(sock, buf) { try { sock.onmessage({ data: buf }); } catch (e) { oops('packet', e); } }
/**
 * Gives the game what's due. false: it's still loading something, the tape stands. Movement before `from` is left out (a jump: only the last seconds of it count), but
 * for what's still a tank's newest place, turret or tracks then (tape.until): one that hasn't moved since would be where it came into the battle. The same for
 * what belongs to a tank's life that's over by then, players' numbers told again since, shots (his wish 2026-12-11: jumps "as fast and as reliable as possible").
 */
let lost = -Infinity; // (ms of the tape: up to there something a jump left out would still count; a goal whose last seconds begin before it needs the battle built anew)
function feed(from = 0) {
  const p = pos();
  while (next < tape.ms.length && tape.ms[next] <= p) {
    // (light 1 = movement only, 2 = nothing but tanks' lives / numbers that are over or were told again before `from`: replay-tape.js lifeNeeds)
    if (tape.light[next] && tape.ms[next] < from && !(tape.until && tape.until[next] >= from)) { lost = Math.max(lost, tape.ms[next], tape.until ? tape.until[next] : 0); next++; continue; }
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
    if (feed()) {
      // (a long wait shows: everything stands meanwhile)
      if (standAt && real.now() - standAt >= 100 && playing && ++slowTold <= 20) say('waited', `${Math.round(real.now() - standAt)} ms for the game at ${barTime(pos())}`);
      standAt = 0;
    } else {
      stood = now; standAt = standAt || real.now();
      if (real.now() - standAt > 30000) { stuck(); return; }
    }
    if (!playing && pos() >= tape.from) { playing = true; load(4); say('playing'); carried(); sound(); wake(); }
    if (next >= tape.ms.length && pos() > tape.end + 300) { over = true; setRate(0); sound(); wake(); say('over', `${errors} errors`); ended(); }
  }
  due();
  real.timeout(step, 4);
}
/** The game never loaded what the recording's did: nothing goes on from here. */
function stuck() { dead = over = true; endTurn(); setRate(0); say('stuck', `at ${Math.round(pos())} ms, step ${next}`); note('This replay can\'t be played'); }
/**
 * The game never gets as far as the battle (a game update may start it another way): said once nothing has come in for a minute, instead of the loading screen for ever.
 * Not while files are on their way: a slow line.
 */
const NEVER = 60000;
let came = 0, cameAt = real.now(); // (files that had come at the last look; when one last came or was on its way)
function begins() {
  if (started != null || playing || dead || want) return;
  if (FILES.busy || FILES.came !== came) { came = FILES.came; cameAt = real.now(); }
  if (real.now() - cameAt > NEVER) { dead = over = true; say('stuck', 'the battle never began'); note('This replay can\'t be played'); return; }
  real.timeout(begins, 5000);
}
real.timeout(begins, 5000);

// ------------------------------------------------------------------- pause, speed, jumps
const SPEEDS = [0.25, 0.5, 1, 1.5, 2], KEEP = 15000, LAST = 2000, DRAWN = 16; // (ms before a jump's goal: movement counts, small steps, drawn)
// (ms a step is long before that. 4000 took twice as long; with 16000 a few more old flag messages are on the screen at the goal, for their seconds: his choice 2026-12-08)
const FAR = 16000;
// Bound batches of hidden frames by both work and time. The game's own promises run between every pair.
const YIELD = 4, SLICE_MS = 8;
const REBORN = tape.reborn || [], REBORN_OF = tape.rebornOf || []; // (ms: a tank was killed that came back later, and which tank)
/**
 * ONLY WITHOUT THE PATCH replayBlow (a game update it no longer fits; with it the game is kept from taking a living tank's turret off: __tkRpBlow below).
 * Where a jump's far steps have to end: 1 ms after each tank's LAST kill before `limit` (where the small steps begin). The game switches a tank's turret off when it
 * dies and on when it's back, whatever was before: only the last time has to come out right. (Every kill on the way: a Railgun Master battle has hundreds, his
 * later round of one took 7 s for a jump back instead of 4.)
 */
function lastKills(limit) {
  const seen = new Set(), l = [];
  if (window.__tkRpBlowOk) return l;
  for (let i = REBORN.length - 1; i >= 0; i--) {
    if (REBORN[i] >= limit || seen.has(REBORN_OF[i])) continue;
    seen.add(REBORN_OF[i]); l.push(REBORN[i]);
  }
  return l.reverse();
}
/**
 * Is that tank ("low,high") alive at `ms` of the tape: the last thing said of it up to there is its return. One the tape knows nothing of: null.
 */
const LIVES = (() => {
  const L = (tape && tape.lives) || { ids: [], ms: [], who: [], on: [] }, m = new Map();
  for (let i = 0; i < L.ms.length; i++) { const id = L.ids[L.who[i]]; if (!m.has(id)) m.set(id, { ms: [], on: [] }); const e = m.get(id); e.ms.push(L.ms[i]); e.on.push(L.on[i]); }
  return m;
})();
function lifeIndex(e, ms) {
  let a = 0, b = e.ms.length; // (the first one after ms)
  while (a < b) { const c = (a + b) >> 1; if (e.ms[c] <= ms) a = c + 1; else b = c; }
  return a - 1;
}
function aliveAt(id, ms) {
  const e = LIVES.get(id), i = e ? lifeIndex(e, ms) : -1;
  return i >= 0 ? e.on[i] === 1 : null;
}
// (patch replayBlow: a critical kill takes the tank's turret off a moment later, by the game's clock. A jump gives the game a kill and the tank's return in one step: the
// turret of the tank that's back went, for good (his report 2026-12-09). Never off a tank that's alive where the tape is; any other time as the game does it)
window.__tkRpBlow = (id) => { try { return aliveAt(idOf(id), pos()) !== true; } catch (e) { return true; } };
// A seek can cover many seconds before a sprite finishes loading. The game's
// hide message only removes a sprite already on screen. Remember which request
// is still current for each tank, using the packet time even in a big step.
const pendingEmotes = new Map();
window.__tkRpEmote = (id, duration, passive) => {
  const key = idOf(id);
  if (passive == null) {
    if (pendingEmotes.get(key)?.passive) pendingEmotes.delete(key);
    return;
  }
  const request = { passive };
  pendingEmotes.set(key, request);
  const at = tape.ms[next - 1] ?? pos(), ms = Number(duration);
  return () => {
    if (pendingEmotes.get(key) !== request) return false;
    pendingEmotes.delete(key);
    const now = pos(), life = LIVES.get(key);
    return (!(ms > 0) || now < at + ms) && (!life || lifeIndex(life, at) === lifeIndex(life, now));
  };
};
const AGAIN = [12000, 9000, 6000, 3000]; // (ms before a jump's goal: what a tank that stands said last, once more each time)
let speed = 1, paused = false, dead = false, goal = null, deep = false, jumping = false, hush = false, skipped = false, built = null, heard = null, fxOff = false;
// (patch replayFx: no smoke, dust or sparks are born for what nobody sees. Every shot's and hit's were most of a long jump's frames, and none lives as long as the last KEEP ms, which get all of theirs)
window.__tkRpFx = () => running && fxOff;
let skipHold = null;
/** The clock as it should run now. */
const tick = () => setRate(paused || over || dead || view || skipHold ? 0 : speed);
/** Where the player is: at a kept picture, on the way to a jump's goal, or where the game is. */
const here = () => (view ? view.f.t : goal == null ? pos() : goal);
/** Sounds are heard while the game itself plays (as fast as it does: setTune). */
function sound() {
  const on = playing && !jumping && !paused && !over && !view && !skipHold && !(preview && drag != null);
  if (on !== heard) { heard = on; say('sound', on ? 'on' : 'off'); }
}
/** Play / pause; at the end: from the start again. */
function toggle() {
  if (dead || !playing) return;
  if (view) {
    paused = !paused;
    if (!paused) { view.t = view.f.t; if (refill || pos() - view.t > FILM.quiet) jump(view.t, true); } // (long without sound: rather the game itself; older pictures are being made: the game isn't where it stood)
    return;
  }
  paused = !over && !paused;
  if (over) { jump(tape.from); return; }
  if (!jumping) tick();
  sound();
}
function setSpeed(x) { speed = x; setTune(x); if (!jumping) tick(); sound(); }
/** One frame on or back; playing: pause first. */
function nudge(ms) {
  if (dead || !playing) return;
  if (!paused && (view || !over)) { toggle(); return; }
  paused = true;
  if (refill) { // (older pictures are being made: the steps in the kept ones go on; back past the first one: it comes)
    const f = film[film.indexOf(view.f) + (ms < 0 ? -1 : 1)];
    if (f && Math.abs(f.t - view.f.t) < FILM.hole && f.t < reach() - 1) show(f); else if (ms > 0) jump(here() + ms, true);
    return;
  }
  if (jumping) { if (ms < 0) jump(here() + ms, false, true); return; }
  const i = view ? film.indexOf(view.f) : -1, t = here();
  if (ms < 0) {
    const f = view ? film[i - 1] : kept(pos() - FILM.gap / 2);
    if (f && t - f.t < FILM.hole) show(f); else jump(t + ms, true, true);
  } else if (view) {
    const f = film[i + 1], n = f && f.t < pos() - 1 ? f.t : pos();
    if (n - t >= FILM.hole) jump(t + ms, true); else if (n === pos()) unview(); else show(f);
  } else if (!over) vBase += ms;
}
/** To `to` ms. Asked again while it's on its way: the last one counts. Paused and kept as a picture: that one (game: not then either). steps: a step back frame by frame (fill). */
async function jump(to, game = false, steps = false) {
  if (dead || !playing) return;
  if (!watchRun.seeking) { watchRun.queue = []; watchRun.camera = null; }
  skipHold = null;
  to = Math.min(tape.end, Math.max(tape.from, to));
  if (zoom) zoom.bring = true; // (the zoomed timeline shows where it went)
  const f = paused && (!jumping || refill) && !game && kept(to);
  if (f) { clearPreview(); show(f); return; }
  if (jumping && goal !== to) clearPreview();
  goal = to; deep = steps;
  if (refill) leave(); // (the run behind the kept picture goes on as this jump: older())
  if (jumping) return;
  jumping = true;
  const t0 = real.now(), p0 = pos();
  let anew = false;
  sound();
  try {
    if (!T.video) coverOn(!game && !view ? kept(to) : null);
    if (view && view.f.eye && eyes === 2) spot = spotAt(view.f.eye); // (from a kept picture: where that one was seen from)
    unview(); cut();
    while (goal != null && !dead) {
      // (behind, or something that counts in its last seconds was left out on the way to somewhere farther: asked again for a nearer place while it ran)
      if (goal < pos() || lost >= goal - KEEP) { anew = true; await again(); }
      if (!dead) await runTo();
    }
  } catch (e) { oops('jump', e); } finally { jumping = false; running = false; hush = false; coverOff(); }
  if (dead) return;
  // (messages that fade out do it in real time: what came on the way would still be there. Endless ones can't be finished)
  for (const a of document.getAnimations ? document.getAnimations() : []) { try { a.finish(); } catch { /* goes on */ } }
  tick();
  sound();
  if (anew || Math.abs(pos() - p0) > 1000) owed = { t0, p0, anew, tries: 0 };
}
/** Into the log: how long he waited for a jump's picture (pump, after the game's frame). Paused, it was drawn on the way; else the first frame the game draws is it. */
let owed = null;
function jumpSaid() {
  const o = owed;
  if (!o || jumping || !(paused || drew || ++o.tries > 30)) return;
  owed = null;
  say('jump', `from ${Math.round(o.p0 / 1000)} to ${Math.round(pos() / 1000)} s: ${Math.round(real.now() - o.t0)} ms${o.anew ? ', the battle built anew' : ''}${paused ? ', paused' : ''}`);
}
const battleCanvas = () => document.querySelector && document.querySelector('.BattleComponentStyle-canvasContainer canvas:not([data-tk-film])');
/**
 * The same battle from the start in the running game: its connection ends, a new one opens (patch replayAgain).
 * The new one only once the old picture is out of the page (~25 ms): the game ends its WebGL context at once, a battle that went on in it would be a white screen.
 */
async function again() {
  const old = battle, seen = battleCanvas(), t = real.now();
  pendingEmotes.clear();
  window.__tkRpAgain = 1; window.__tkRpTank = 0; window.__tkRpFade = null; raw = true; teamUp = teamHid = false; window.__tkRpChats = []; // (__tkRpChats: the chat elements of the battle that goes, patch replayTeamChat)
  tanks.clear(); guns.clear(); alive = chase = null; asked.at = -1e9;
  running = false; over = false; battle = null; started = null; stood = null; standAt = 0; next = 0; skipped = false; lost = -Infinity; loaded.clear();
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
/**
 * How many ms before a paused jump's goal are kept for the steps back, what there's room for. Stepping back frame by frame (`deep`): a second. Any other jump (the
 * timeline, the arrows): SOON pictures, which cost next to nothing; a whole second of them is drawn for real, 0.2 - 0.5 s more for every jump (measured 2026-12-11:
 * the graphics card takes ~15 pictures on trust, from there each one waits for it). A step back past them is a `deep` jump.
 */
const SOON = 15;
const fill = () => { const c = window.VideoEncoder && battleCanvas(); return c && c.width ? (Math.min(deep ? 60 : SOON, Math.floor(FILM.whole / (c.width * c.height * 4))) * 1000) / 60 : 0; };
/** Forward to the goal without drawing: big steps, small ones for the last seconds (what's on the screen then was made in them). */
async function runTo() {
  const ch = new MessageChannel();
  let go = null;
  ch.port1.onmessage = () => go();
  // (the game's own work in between: it builds tanks in the background)
  const turn = () => new Promise((r) => { go = r; ch.port2.postMessage(0); });
  const t = real.now(), p0 = pos();
  let batch = 0, slice = t, was = Infinity, cuts = [], cutsFor = null, shown = false;
  running = true; over = false; stood = null;
  setRate(0);
  while (goal != null && pos() < goal - 0.5) {
    // (older pictures: the encoder takes a few at a time)
    for (const o = refill, w = real.now(); o && o.draw && refill === o && reel && reel.enc && reel.enc.encodeQueueSize > 4 && real.now() - w < 3000;) await turn();
    if (goal != null && (goal < pos() - 0.5 || lost >= goal - KEEP)) { running = false; ch.port1.close(); return; } // (asked for another place meanwhile, behind: jump() / older() go on)
    if (goal == null) break;
    const left = goal - pos();
    // (the last moment is drawn: paused, the game draws nothing new afterwards. Paused: more of it, kept for the steps back)
    // (old: older pictures for the kept ones, every frame of this run is drawn and goes into the video: older())
    const old = refill && refill.draw ? refill : null, last = old ? Infinity : Math.max(DRAWN, paused && playing && !refill ? fill() : 0);
    if (left <= last) {
      running = false;
      // (the HUD was built anew on the way and wants frames for it: these are the ones. Left as it was, the frame after the jump threw the kept pictures away,
      // every step back after a paused jump back was a jump of its own: found 2026-12-12)
      if (!shown) { shown = true; fresh = 0; }
    }
    fxOff = !old && left > KEEP + 1; // (far before the goal: no particle is born)
    // (a tank that stands since before the last KEEP ms: the game has it from its last place only, turns its own tank there for a moment and gives up when that was
    // far off; its turret is drawn off by the rest. Told again, it gets there: tape.again. Only a tank the game drew in its last frame: one that left is an error there.
    // Before this step's packets: one of them may take it away)
    if (left > was) was = Infinity; // (another goal, farther on)
    if (skipped && battle && tape.again && AGAIN.some((m) => left <= m && m < was)) {
      const A = tape.again;
      for (let i = 0; i < A.ms.length; i++) {
        const a = A.ms[i] < goal - KEEP && A.to[i] >= goal && tanks.get(A.ids[A.who[i]]);
        if (a && a.frame === frameAt) give(battle, A.bytes.slice(A.at[i], A.at[i + 1]).buffer);
      }
    }
    was = left;
    let step = old ? Math.min(1000 / 60, left) : left > KEEP + 1 ? Math.min(FAR, left - KEEP) : left > LAST + 1 ? Math.min(500, left - LAST) : left > last + 1 ? Math.min(33, left - last) : left > DRAWN + 1 ? Math.min(1000 / 60, left - DRAWN) : Math.min(DRAWN / 2, left);
    // (without the patch replayBlow: a kill somewhere in a far step left that tank, once back, sometimes without turret and name for good. The step ends 1 ms after it: lastKills)
    const isFar = !old && left > KEEP + 1;
    if (isFar && !window.__tkRpBlowOk) {
      if (cutsFor !== goal) { cutsFor = goal; cuts = lastKills(goal - KEEP); }
      const p = pos();
      for (const k of cuts) if (k + 1 > p + 0.5 && k + 1 < p + step) { step = k + 1 - p; break; }
    }
    const first = raw && !running; // (drawn for sure, not kept: raw)
    if (old || first) look = true; // (the game's frame limit would leave out every third)
    vBase += step;
    if (left > KEEP) skipped = true;
    const since = real.now(), from = goal - KEEP;
    while (!feed(from)) {
      if (real.now() - since > 30000) { running = false; ch.port1.close(); stuck(); return; }
      await turn(); due(); frames();
    }
    due();
    drew = false; frames();
    if (first && drew) raw = false;
    if (refill) { try { drift(step); } catch (e) { oops('film', e); } }
    if (old || first) look = false;
    if (first) { /* raw */ } else if (old) { try { if (refill === old && old.draw) shoot(false, old); } catch (e) { oops('film', e); } } else if (!running && last > DRAWN) { try { shoot(true); } catch (e) { oops('film', e); } }
    // Let the browser catch up before the first visible frame. Drawn frames and background refills always yield.
    if (running && !refill && left - step > last && ++batch < YIELD && real.now() - slice < SLICE_MS) await null;
    else { await turn(); batch = 0; slice = real.now(); }
    running = true;
    if (goal != null && (goal < pos() - 0.5 || lost >= goal - KEEP)) { running = false; ch.port1.close(); return; } // (another one, behind or too near for what was left out: jump() goes on)
  }
  if (goal != null && pos() - p0 > 1000 && !refill) say('run', `from ${Math.round(p0 / 1000)} to ${Math.round(pos() / 1000)} s in ${Math.round(real.now() - t)} ms`);
  skipped = false;
  goal = null;
  running = false;
  ch.port1.close();
  // (the client's HUD left things out on the way: flag messages' icons)
  try { const H = window.__tkHud; if (H && H.afterRun) H.afterRun(); } catch (e) { oops('after run', e); }
}

// ------------------------------------------------------------------- the last seconds as pictures
// (one frame back in the game itself is a whole jump: 3 s at the end of a long battle. So the last seconds that were drawn are kept, as a video in memory made by
// the graphics card, each picture with the HUD's elements of that moment. Paused, what's in there is shown at once (view); the game stands at its own place
// meanwhile, playing on goes through the kept ones back to it. No video encoder there: every step back is a jump)
const FILM = { off: false, ms: limits.ms, bytes: limits.video, open: limits.open, gap: 12, group: 6, whole: limits.whole, quiet: 2000, hole: 75 }; // (gap: ms between two, hole: more than that and one is missing; group: pictures from one whole one to the next; open: bytes for the ones made around the shown one; whole: bytes for the ones before a jump's goal, kept as they are; quiet: ms played on without sound at most)
let film = [], reel = null, view = null, drew = false, broke = 0;
/** Nothing kept any more. all: the encoder too (not for a jump: a new one took up to 2.6 s until its first picture). */
function cut(all = false) {
  if (!jumping || all) clearPreview();
  for (const f of film) if (f.group.whole) drop(f);
  film = [];
  for (const n of KSC.nodes) n.remove();
  KSC.nodes = []; KSC.have.clear();
  if (!reel) return;
  reel.bytes = 0; reel.wait.clear(); reel.dirty = true; reel.copies?.clear(); // copy the HUD and its rules anew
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
  const r = reel = { w, h, enc: null, dec: null, how: null, n: 0, bytes: 0, wait: new Map(), work: Promise.resolve(), jobs: [], open: null, hud: null, dirty: true, watch: null, full: 0, key: false }; // (key: the next picture begins a group, older ones were made in between)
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
/**
 * The game gives parts of its HUD classes made while it runs (ksc-N, their rules in style sheets "ksc-global-style_N"): every battle built gets new ones and the
 * old rules are thrown away, a kept HUD from before then stands without them (the buttons' corner with the FPS box fell into the first free cell of the HUD's
 * grid: found 2026-12-12, with the older pictures a kept one outlives a battle built anew for the first time). So the rules a kept HUD uses are copied, each
 * copy right behind the sheet it came from (the order decides between rules of the same weight). Gone with the pictures (cut).
 */
const KSC = { have: new Set(), nodes: [] };
function keepStyles(hud) {
  const want = new Set();
  for (const x of hud) for (const e of [x.node, ...x.node.querySelectorAll('[class*="ksc-"]')]) for (const c of e.classList) if (/^ksc-\d+$/.test(c) && !KSC.have.has(c)) want.add(c);
  if (!want.size) return;
  for (const c of want) KSC.have.add(c);
  for (const sh of document.styleSheets) {
    const from = sh.ownerNode;
    if (!from || !/^ksc-global-style/.test(from.id || '')) continue;
    let css = '';
    try { for (const r of sh.cssRules) { const m = (r.selectorText || '').match(/\.ksc-\d+/g); if (m && m.some((c) => want.has(c.slice(1)))) css += `${r.cssText}\n`; } } catch { continue; }
    if (!css) continue;
    const mine = document.createElement('style');
    mine.setAttribute('data-tk-film-css', '');
    mine.textContent = css;
    from.after(mine);
    KSC.nodes.push(mine);
  }
}
/**
 * Older pictures are drawn faster than the replay's time goes by (older()): what fades or moves by itself in the HUD, the messages, is held and moved on by the
 * replay's time, `ms` a step. At its end it's finished: the game takes a message away when its fading ends.
 */
function drift(ms) {
  const l = document.getAnimations ? document.getAnimations() : [];
  if (!l.length) return;
  const parts = hudParts();
  for (const a of l) {
    const e = a.effect && !a.effect.pseudoElement && a.effect.target;
    if (!e || !parts.some((x) => x.contains(e))) continue;
    try {
      const end = a.effect.getComputedTiming().endTime, t = (Number(a.currentTime) || 0) + ms;
      if (a.playState === 'running') a.pause();
      if (end !== Infinity && t >= end) a.finish(); else a.currentTime = t;
    } catch { /* goes on */ }
  }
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
// A pulsing flag changes opacity on nearly every frame. Reuse the unchanged
// parts of the HUD across preview frames instead of cloning the entire battle
// UI for each pulse. Only the current reel holds references to live elements.
function filmHud(r) {
  if (!r.watch) {
    r.copies = new Map();
    r.invalidate = changes => {
      r.dirty = true;
      for (const el of r.copies.keys()) {
        if (changes.some(m => el.contains(m.target) ||
            (m.type === 'childList' && [...m.removedNodes].some(n => n.contains(el))))) r.copies.delete(el);
      }
    };
    r.watch = new MutationObserver(r.invalidate);
    r.watch.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  }
  const pending = r.watch.takeRecords();
  if (pending.length) r.invalidate(pending);
  if (!r.dirty) return r.hud;
  const copies = new Map(), changed = [];
  for (const el of hudParts()) {
    let node = r.copies.get(el);
    if (!node) {
      node = el.cloneNode(true);
      node.removeAttribute('data-tk-live');
      changed.push({ node });
    }
    copies.set(el, node);
  }
  keepStyles(changed);
  r.copies = copies;
  r.dirty = false;
  r.hud = Array.from(copies, ([el, node]) => ({ body: el.parentElement === document.body, node }));
  return r.hud;
}
/**
 * Keeps the picture just drawn (only right after it: then it's gone from the canvas). whole: as it is, not as a video (at a jump's end: the graphics card's
 * encoder sometimes took half a second per picture there, for 30 s).
 */
function shoot(whole = false, old = null) {
  if (!whole && !old && (FILM.off || cost.l.length % 2)) return;
  if (!drew || !window.VideoEncoder || (view && !old) || !playing || dead) return;
  const c = battleCanvas(), t = now(), w = c ? c.width & ~1 : 0, h = c ? c.height & ~1 : 0;
  if (w < 64 || h < 64 || t == null) return;
  if (old && (!reel || reel.w !== w || reel.h !== h || t > old.hi - FILM.gap)) return; // (another size: not into this video; hi: the first one that's kept already)
  if (!old && film.length && t < film[film.length - 1].t - 200) cut(); // (less: the tape stood, a player was loaded)
  const r = reelFor(w, h), list = old ? old.pre : film, last = list[list.length - 1];
  if ((last && t - last.t < FILM.gap) || (!whole && !r.enc)) return;
  if (old && r.enc.encodeQueueSize > 6) return;
  if (!whole && r.enc.encodeQueueSize > 6) { r.full = r.full || real.now(); if (real.now() - r.full > 1500) { say('film', 'the encoder stands still'); cut(true); } return; }
  if (!whole) r.full = 0;
  const hud = filmHud(r);
  // (body: one of the client's in the page's body, else beside the battle's canvas: that one is another after the battle was built anew)
  const key = whole || !last || r.key || last.group.whole || last.group.list.length >= FILM.group, group = key ? { list: [], pics: null, ready: false, whole } : last.group;
  const f = { t, n: r.n++ * 16667, group, chunk: null, hud, moving: moving(), eye: spot ? { p: [...spot.p], r: [...spot.r] } : who && seen };
  if (whole) { group.pics = new Map(); window.createImageBitmap(c, 0, 0, w, h).then((p) => { group.pics.set(f.n, p); group.ready = true; if (group.over) p.close(); }, (e) => oops('film', e)); group.list.push(f); film.push(f); return; }
  const v = new window.VideoFrame(c, { timestamp: f.n, alpha: 'discard', visibleRect: { x: 0, y: 0, width: w, height: h } });
  r.wait.set(f.n, f);
  try { r.enc.encode(v, { keyFrame: key, ...r.q }); } catch (e) { r.broken(e); return; } finally { v.close(); }
  r.key = false;
  group.list.push(f); list.push(f);
  if (old) return;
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
  if (!p || (!c && !stage.on)) { if (view.asked && real.now() - view.asked > 1500) reel.broken(new Error('a picture does not come')); return; }
  view.asked = 0;
  if (!view.pic) {
    view.pic = document.createElement('canvas');
    view.pic.setAttribute('data-tk-film', '');
    view.pic.width = reel.w; view.pic.height = reel.h;
    view.pic.style.cssText = `position:absolute;left:0;top:0;width:${(100 * reel.w) / ((c && c.width) || reel.w)}%;height:${(100 * reel.h) / ((c && c.height) || reel.h)}%;pointer-events:none`;
    if (stage.on) stage.host.prepend(view.pic);
    else { c.after(view.pic); for (const e of hudParts()) e.setAttribute('data-tk-live', ''); }
  }
  view.pic.getContext('2d', { alpha: false }).drawImage(p, 0, 0);
  const old = view.seen;
  view.seen = f;
  if (old && old.hud === f.hud && !old.moving.length && !f.moving.length) return;
  for (const e of view.hud) e.remove();
  view.hud = f.hud.map((x) => { const e = x.node.cloneNode(true); e.setAttribute('data-tk-film', ''); return e; });
  for (const [k, n, opacity, transform] of f.moving) { const e = view.hud[k] && (n < 0 ? view.hud[k] : view.hud[k].querySelectorAll('*')[n]); if (e) Object.assign(e.style, { opacity, transform }); }
  view.hud.forEach((e, k) => (stage.on ? stage.host : f.hud[k].body ? document.body : c.parentElement).append(e));
}
/**
 * The shown picture and its HUD in a box of their own over the game: the battle behind it is built anew for older pictures (older()), what stood beside its canvas
 * went with it. The box has the canvas container's place, not its class: the client's HUD looks for the battle by that. off: back beside the canvas, the new one.
 */
const stage = { host: null, on: false };
function stageOn() {
  const c = battleCanvas(), box = c && c.parentElement;
  if (!box || !view) return false;
  const h = stage.host = stage.host || document.createElement('div'), r = box.getBoundingClientRect();
  h.setAttribute('data-tk-film', '');
  h.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;z-index:2147483645;background:#000;overflow:hidden;pointer-events:none`;
  for (const e of [view.pic, ...view.hud]) if (e) h.append(e);
  document.body.append(h);
  stage.on = true;
  return true;
}
function stageOff() {
  if (!stage.on) return;
  stage.on = false;
  if (view) {
    for (const e of [view.pic, ...view.hud]) if (e) e.remove();
    view.pic = null; view.hud = []; view.seen = null;
    try { paint(); } catch (e) { oops('film', e); }
  }
  stage.host.remove();
}
/** The game's own picture again. */
function unview() {
  if (!view) return;
  for (const e of [view.pic, ...view.hud]) if (e) e.remove();
  for (const e of document.querySelectorAll('[data-tk-live]')) e.removeAttribute('data-tk-live');
  for (const g of view.open) forget(g);
  view = null;
  stageOff();
  if (over) paused = false; // (stands at its end)
  if (!jumping) tick();
  sound();
}
/** The kept picture at `t` ms, none there (a gap: the encoder began or was too slow): null. any: the last one before it, however old. The game is there itself: null. */
function kept(t, any = false) { let f = null; for (const x of film) { if (x.t > t + 1) break; f = x; } return t < reach() - 1 && f && (any || t - f.t < FILM.hole) ? f : null; }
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
  if (paused && !jumping && !skipHold && drag == null && r - olderAt > 250) { olderAt = r; try { older(); } catch (e) { oops('older', e); } }
  if (!paused && !skipHold && view.seen === view.f) {
    view.t += ms * speed;
    const f = kept(view.t, true);
    if (!f) { unview(); return; }
    if (f !== view.f) { show(f); return; }
  }
  paint();
}

// ------------------------------------------------------------------- older pictures while it stands at a kept one
/**
 * His wish 2026-12-12: stepping back, the kept pictures always reach FILM.ms behind where he is. The game only runs forward, so the ones before the first kept one
 * are made again: behind the shown picture (stage) the battle is built anew and run to a piece before the first one (a jump back like any other, ~0.7 s), that piece
 * is drawn frame by frame into the video (0.4 - 0.9 s a second of it), then the game runs on to where it stood. The steps in the kept pictures go on meanwhile;
 * anything else (playing on, a jump, another view) makes a jump of it (leave). A short piece first, so the first ones come soon; the far end goes when there's no
 * room (the game then stands at the last one left). Not at the tape's end: the game would end it a second time.
 */
const OLDER = { least: 1500, most: 4000, miss: 1000, near: 2500 }; // (ms; least / most: a piece; miss: so much is missing before one is made; near: so much ahead of him always stays)
let refill = null, olderAt = 0, olderNo = null; // (refill: { end: ms where the game stands afterwards, lo, hi: the piece, pre: its pictures, draw: they're drawn now }; olderNo: the first picture's time for which nothing came)
const reach = () => (refill ? refill.end : pos()); // (up to where the kept pictures count: where the game stands, or will again)
async function older() {
  const r = reel;
  if (refill || jumping || running || !view || !paused || over || dead || !playing || FILM.off || !r || !r.enc || !film.length || !view.pic || view.seen !== view.f) return;
  const first = film[0].t, have = view.f.t - first;
  if (first <= tape.from + 100 || FILM.ms - have < OLDER.miss || olderNo === first) return;
  // (little is kept, right after a jump: a short piece, its pictures come soon; else a long one, each costs the way from the battle's start)
  const size = Math.min(OLDER.most, Math.max(OLDER.least, film[film.length - 1].t - first), first - tape.from);
  // (room: by what a picture took so far)
  const made = film.reduce((n, f) => n + (f.chunk ? 1 : 0), 0), each = made > 30 ? r.bytes / made : 0, over_ = () => r.bytes + (each * size) / 16.7 - FILM.bytes;
  let end = pos();
  for (let g = film[film.length - 1].group; g !== view.f.group && (g.list[0].t > view.f.t + FILM.ms || (over_() > 0 && g.list[0].t > view.f.t + OLDER.near)); g = film[film.length - 1].group) {
    for (const x of g.list) { if (g.whole) drop(x); if (x.chunk) r.bytes -= x.chunk.byteLength; r.wait.delete(x.n); }
    if (view.open.delete(g)) forget(g);
    film.length -= g.list.length;
    end = film[film.length - 1].t + FILM.gap;
  }
  if (over_() > 0) { olderNo = first; return; }
  if (!stageOn()) return;
  const me = refill = { end, lo: first - size, hi: first, pre: [], draw: false }, t0 = real.now();
  jumping = true; hush = true;
  let ok = false;
  try {
    goal = me.lo;
    await again();
    if (refill === me && !dead) await runTo();
    if (refill === me && !dead) { me.draw = true; goal = me.hi; await runTo(); me.draw = false; }
    if (refill === me && !dead) {
      if (me.pre.length) { film = me.pre.concat(film); r.key = true; } else olderNo = first;
      goal = me.end;
      await runTo();
      ok = refill === me;
    }
    // (asked for something else meanwhile: from here a jump like any other)
    while (refill !== me && goal != null && !dead) {
      if (goal < pos() || lost >= goal - KEEP) await again();
      if (!dead) await runTo();
    }
  } catch (e) { oops('older', e); } finally {
    jumping = false; running = false; hush = false;
    if (refill === me) refill = null;
    stageOff(); coverOff();
  }
  if (dead) return;
  for (const a of document.getAnimations ? document.getAnimations() : []) { try { a.finish(); } catch { /* goes on */ } }
  tick();
  sound();
  if (ok) say('film', `older: ${me.pre.length} pictures of ${Math.round(me.lo / 1000)} - ${Math.round(me.hi / 1000)} s in ${Math.round(real.now() - t0)} ms, kept now ${film.length} from ${Math.round(film[0].t / 1000)} s`);
}
/** Something else is asked while older pictures are made: the run behind the kept picture becomes that jump (its goal is set). */
function leave() {
  refill = null;
  hush = false;
  coverOn();
  if (view && view.f.eye && eyes === 2) spot = spotAt(view.f.eye);
  unview(); cut();
}

// ------------------------------------------------------------------- the made-up server
let socks = 0, control = null;
const SEED = tape ? Array.from(tape.space || []).reduce((h, x) => (Math.imul(h, 31) + x) | 0, Math.round(tape.from || 0) | 0) : 0; // (one per replay)
class ReplaySocket {
  constructor(url) {
    this.url = String(url); this.n = socks++;
    // (patch replaySeed: the battle is built from here; the game's chances from the same start each time, so its bushes look the same after every jump back)
    if (this.n) { window.__tkRpSeedV = SEED; try { if (window.__tkRpSeed) window.__tkRpSeed(SEED); } catch (e) { oops('seed', e); } }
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
    // (each "loaded" in it: today the game sends one at a time)
    for (let i = b.indexOf(LOADED[0]); i >= 0 && i + 12 <= b.length; i = b.indexOf(LOADED[0], i + 1)) {
      if (LOADED.every((x, k) => b[i + k] === x)) { const n = num(b, i + 8); loaded.set(n, (loaded.get(n) || 0) + 1); i += 11; }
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
const CUT = 1500, HOLD = 120;
// Shape-preserving Hermite slopes for uneven frame intervals. A short
// recoil or a reversal mustn't pull a long, steady segment past its end.
// a,b are neighbouring velocities (including angle changes in rad/ms).
// Bound their time-weighted average by twice the slower speed.
function motionSpeed(a, b, left, right) {
  if (a * b <= 0) return 0;
  return Math.sign(a) * Math.min(2 * Math.abs(a), 2 * Math.abs(b), Math.abs((left * a + right * b) / (left + right)));
}
/**
 * M = the times, C = `w` numbers each. Older files omit unchanged samples
 * at ~20 Hz. Adaptive poses repeat the last stationary frame on departure.
 * -> f(t) = the numbers at `t` ms, a curve through the points. angle(j): number j goes round. place: the first three are one position, or a derived
 * track can use the original position's far(a, b) test. cuts: ms at which it was put
 * somewhere else, however near (the own tank killed, back): a standing gap with one in it is no way from one place to the other.
 */
function track(M, C, w, angle = () => false, place = true, cuts = null, adaptive = false) {
  const n = M.length, v = (k, j) => C[k * w + j], cut = new Uint8Array(n);
  for (let k = 0, c = 0; (cuts || adaptive) && k + 1 < n; k++) {
    const gap = M[k + 1] - M[k] >= HOLD;
    while (cuts && c < cuts.length && cuts[c] <= M[k]) c++;
    if ((gap || adaptive) && cuts && c < cuts.length && cuts[c] <= M[k + 1]) cut[k] = 1;
    if (adaptive && gap) {
      for (let j = 0; j < w; j++) if (v(k, j) !== v(k + 1, j)) { cut[k] = 1; break; }
    }
  }
  const far = (a, b) => cut[a] === 1 || (typeof place === 'function' ? place(a, b) :
    place && Math.hypot(v(b, 0) - v(a, 0), v(b, 1) - v(a, 1), v(b, 2) - v(a, 2)) > CUT);
  const turn = (d, j) => (angle(j) ? d - 2 * Math.PI * Math.round(d / (2 * Math.PI)) : d);
  const near = (k) => k >= 0 && k + 1 < n && M[k + 1] > M[k] && M[k + 1] - M[k] < HOLD && !far(k, k + 1);
  let i = 0;
  const seek = (t) => {
    if (i >= n || M[i] > t) i = 0;
    while (i + 1 < n && M[i + 1] <= t) i++;
  };
  const f = (t) => {
    if (!n) return null;
    seek(t);
    const a = Array.from(C.subarray(i * w, i * w + w));
    if (i + 1 >= n || t <= M[i]) return a;
    const t1 = M[i + 1], t0 = t1 - M[i] < HOLD ? M[i] : t1 - 60;
    if (t <= t0 || far(i, i + 1)) return a;
    const s = (t - t0) / (t1 - t0), dt = t1 - t0, s2 = s * s, s3 = s2 * s;
    const left = near(i - 1) && t0 === M[i], right = near(i + 1);
    return a.map((x, j) => {
      const d = turn(v(i + 1, j) - x, j);
      const before = left ? turn(x - v(i - 1, j), j) : 0, after = right ? turn(v(i + 2, j) - v(i + 1, j), j) : 0;
      let m0, m1;
      if (adaptive) {
        const l = left ? t0 - M[i - 1] : 0, r = right ? M[i + 2] - t1 : 0;
        m0 = left ? motionSpeed(before / l, d / dt, l, dt) * dt : (i === 0 || cut[i - 1] ? d : 0);
        m1 = right ? motionSpeed(d / dt, after / r, dt, r) * dt : (i + 2 === n || cut[i + 1] ? d : 0);
      } else {
        m0 = left ? ((before + d) / (t1 - M[i - 1])) * dt : 0;
        m1 = right ? ((d + after) / (M[i + 2] - t0)) * dt : d;
      }
      return x + (s3 - 2 * s2 + s) * m0 + (3 * s2 - 2 * s3) * d + (s3 - s2) * m1;
    });
  };
  // (is it known where it was then? Not before the first point, nor between its death and where it came back)
  f.knows = (t) => { seek(t); return n > 0 && t >= M[0] && !(i + 1 < n && t > M[i] + 60 && far(i, i + 1)); };
  f.far = far;
  return f;
}
const camOwn = track(tape.camMs, tape.cam, 6, (j) => j > 2, true, null, tape.adaptive);
const zoomAt = track(tape.zoomMs, tape.zoom, 1, undefined, false);
const fillAt = track(tape.fillMs, tape.fill, 1, undefined, false);
const aimAt = track(tape.aimMs, tape.aim, 3, undefined, false);
const dotAt = track(tape.dotMs, tape.dot, 1, undefined, false);
const tankAt = track(tape.tankMs, tape.tank, 9, (j) => j > 6, true, tape.tankCuts, tape.adaptive);
/*
 * The camera goes ROUND his tank (it follows the turret): seen from the tank, turned with the camera, it stands almost still. A fast turn is up to 44 degrees between two points
 * (his flick at 1:43.3 of the matchmaking file, his report 2026-12-09 "the camera is somehow turning in a glitchy way"): a curve through the places cut across the circle
 * (90 units inside it) while the direction turned on its own, and the tank swung on the screen. On turns, interpolate the camera around the tank.
 * At a wall the hull can stop or bounce while the camera coasts. The adaptive slope limiter brakes the pivot and its offset independently,
 * adding a false stop. Use the recorded camera directly on straight runs. Older files use ordinary cubic slopes and keep their orbit.
 */
/** His usual field of view (the zoom most often recorded): another player's eyes and the spectator's have it, not his scope's or his zoom. null: none recorded, the game's. */
const FOV = (() => {
  const n = new Map();
  for (const z of tape.zoom) if (z > 0.5 && z < 3) { const k = Math.round(z * 100) / 100; n.set(k, (n.get(k) || 0) + 1); }
  let best = null;
  for (const [k, c] of n) if (best == null || c > n.get(best)) best = k;
  return best;
})();
const turnZ = (x, y, a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
// Sample the horizontal pivot and offset on the same camera timestamps. The
// tank can start moving while the camera is still (e.g. a wreck bouncing).
// Adding its independently timed motion back would shake the view in that gap.
// A turn around the vertical axis never changes the recorded camera height.
const camRel = (() => {
  const n = tape.camMs.length, c = tape.cam, out = new Float32Array(n * 5).fill(NaN);
  for (let k = 0; k < n; k++) {
    const t = tape.camMs[k], i = k * 5, yaw = c[k * 6 + 5];
    if (!tankAt.knows(t)) continue;
    const p = tankAt(t), [x, y] = turnZ(c[k * 6] - p[0], c[k * 6 + 1] - p[1], -yaw);
    out.set([x, y, p[0], p[1], tape.adaptive ? 0 : 1], i);
    if (!tape.adaptive || !k || !Number.isFinite(out[i - 1]) || camOwn.far(k - 1, k)) continue;
    // How far would a straight chord cut inside this turn? Blend from one
    // camera position step (0.5) to the recorder's tolerance (1.5). Share
    // the weight at both ends so the transition also follows the curve.
    const halfTurn = (yaw - c[k * 6 - 1]) / 2;
    const inset = Math.hypot(x, y) * (1 - Math.abs(Math.cos(halfTurn)));
    const weight = Math.max(0, Math.min(1, inset - 0.5));
    out[i - 1] = Math.max(out[i - 1], weight);
    out[i + 4] = weight;
  }
  return track(tape.camMs, out, 5, undefined, camOwn.far, null, tape.adaptive);
})();
function camAt(t) {
  const c = camOwn(t);
  if (!c || !tankAt.knows(t)) return c;
  const o = camRel(t);
  if (!o || o[4] <= 0 || !o.every(Number.isFinite)) return c;
  const weight = Math.min(1, o[4]);
  const [x, y] = turnZ(o[0], o[1], c[5]);
  c[0] += weight * (o[2] + x - c[0]);
  c[1] += weight * (o[3] + y - c[1]);
  return c;
}
const now = () => (started == null ? null : atStand(frameAt) - started);
/*
 * The other tanks: the game guesses on from each place it gets and jumps at the next one, 3 times a second. Here the next one is known (tape.ways): a curve through both, with
 * their speeds. Not known (dead, no place for long): the game's own, from one to the other within 0.2 s.
 */
const WAY = { late: 30, soft: 200, far: 400 }; // (late: ms, so much later a tank is drawn than it sends its place, in its own game)
const ways = new Map(((tape && tape.ways && tape.ways.ids) || []).map((id, k) => [id, { i: tape.ways.at[k], from: tape.ways.at[k], to: tape.ways.at[k + 1], t: NaN, on: 0, off: null, k: 0, last: null, seen: null, gun: null, aims: null }]));
/*
 * A file recorded since 2026-12-09 has them as the recorder's game drew them (tape.seen). His game moved them with its physics between the
 * places it got: the recoil of a shot, the way a hull rocks, a turret as it turned. But WHERE it had them is a guess that drifts and is put right once a second (he: "now they are
 * a little like boats and they jump around more as well"), so the two are put together: where a tank is and which way it points = the curve through what was sent, how its
 * hull leans (forward / back, to a side: lean()) and its turret = as drawn. No place sent for long: all of it as drawn. Nothing drawn: the curve alone, as in an older file.
 */
for (const [k, id] of ((tape && tape.seen && tape.seen.ids) || []).entries()) {
  const S = tape.seen, a = S.at[k], b = S.at[k + 1];
  if (!ways.has(id)) ways.set(id, { i: 0, from: 0, to: 0, t: NaN, on: 0, off: null, k: 0, last: null, seen: null, gun: null, aims: null });
  ways.get(id).seen = track(S.ms.subarray(a, b), S.v.subarray(a * 9, b * 9), 9, (j) => j > 6, true, S.cuts.subarray(S.cutAt[k], S.cutAt[k + 1]), tape.adaptive);
}
/*
 * A Railgun's barrel at its shot: his game's guess of another turret was 4 degrees beside the beam half the time ("it looks like horizontal aimbot"), but the shot says where
 * it went (tape.aims). So the drawn turret is turned onto that point for the moment of the shot: there over the AIM.before ms before it, back to what was drawn over the
 * AIM.after ms after it. Only where the turret is a recorded one (what it shows at the shot is known beforehand), not further off than AIM.most (something else is wrong then).
 */
const AIM = { before: 300, after: 500, most: 0.8, near: 150 };
for (const [k, id] of ((tape && tape.aims && tape.aims.ids) || []).entries()) { const w = ways.get(id); if (w) w.aims = { i: tape.aims.at[k], from: tape.aims.at[k], to: tape.aims.at[k + 1], off: new Map() }; }
// Sample the same path and lean as drive(), without advancing its live state.
function shotPose(w, t) {
  const s = seenAt(w, t);
  if (!s) return null;
  const way = wayAt({ i: w.i, from: w.from, to: w.to }, t - WAY.late);
  return way && way.mix == null ? { p: way.p, q: lean(way.q, s.q), gun: s.gun } : s;
}
function shotPoint(n, t) {
  const target = tape.aims.targets?.[n], point = Array.from(tape.aims.to.subarray(n * 3, n * 3 + 3));
  if (!target) return point;
  const w = ways.get(target);
  const hit = target === tape.me?.join() ? seenAt({ seen: tankAt }, t) : w && shotPose(w, t);
  if (!hit) return null;
  return turned(hit.q, point).map((x, i) => hit.p[i] + x);
}
/** How far the turret of w is to be turned at t (radians), for the shots around it. */
function shotTurn(w, t) {
  const A = w.aims, M = tape.aims.ms;
  if (!A || A.to <= A.from) return 0;
  if (M[A.i] > t + AIM.before) A.i = A.from;
  while (A.i + 1 < A.to && M[A.i] < t - AIM.after) A.i++;
  let sum = 0;
  for (let n = A.i; n < A.to && M[n] <= t + AIM.before; n++) {
    const ts = M[n];
    if (ts < t - AIM.after) continue;
    if (!A.off.has(n)) {
      // (what the replay draws at the shot: the hull as drive() makes it, the turret as it was drawn)
      const s = shotPose(w, ts), point = s && shotPoint(n, ts);
      let d = 0;
      if (point) {
        const { p, q, gun } = s, mount = w.mount || [0, 0, 0];
        if (tape.adaptive) {
          // The turret turns around the hull's up axis. Transform the hit into
          // that frame before taking yaw, keeping the shot's elevation independent.
          const local = turned([q[0], -q[1], -q[2], -q[3]], point.map((x, i) => x - p[i]));
          const x = local[0] - mount[0], y = local[1] - mount[1];
          if (Math.hypot(x, y) > AIM.near) d = Math.atan2(-x, y) - gun[0];
        } else {
          const on = turned(q, mount), b = turned(q, [-Math.sin(gun[0]), Math.cos(gun[0]), 0]);
          const to = [0, 1].map(j => point[j] - p[j] - on[j]);
          if (Math.hypot(...to) > AIM.near && Math.hypot(b[0], b[1]) > 0.3) d = Math.atan2(-to[0], to[1]) - Math.atan2(-b[0], b[1]);
        }
        d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
        if (!(Math.abs(d) <= AIM.most)) d = 0;
      }
      A.off.set(n, d);
    }
    const u = t < ts ? 1 - (ts - t) / AIM.before : 1 - (t - ts) / AIM.after;
    sum += A.off.get(n) * u * u * (3 - 2 * u);
  }
  return sum;
}
/** The rotation that points where `way` points (around the world's up) and leans like `as`. One of them on its side or upside down (no way it points): `way` as it is. */
function lean(way, as) {
  const yaw = (q) => { const f = turned(q, [0, 1, 0]); return Math.hypot(f[0], f[1]) > 0.3 ? Math.atan2(-f[0], f[1]) : null; }, a = yaw(way), b = yaw(as);
  if (a == null || b == null) return way;
  const q = times([Math.cos((a - b) / 2), 0, 0, Math.sin((a - b) / 2)], as), n = Math.hypot(...q);
  return q.map((x) => x / n);
}
/** A tank as it was drawn at t: { p, q, gun: [turret, barrel] }, or null: not known then. */
function seenAt(w, t) {
  if (!w.seen || !w.seen.knows(t)) return null;
  const s = w.seen(t), n = Math.hypot(s[3], s[4], s[5], s[6]);
  return n > 0.5 && s.every(Number.isFinite) ? { p: s.slice(0, 3), q: s.slice(3, 7).map((x) => x / n), gun: [s[7], s[8]] } : null;
}
function wayAt(w, t) {
  const { ms: M, v } = tape.ways, N = 15;
  if (w.to <= w.from) return null;
  if (M[w.i] > t) w.i = w.from;
  while (w.i + 1 < w.to && M[w.i + 1] <= t) w.i++;
  const a = w.i * N, b = a + N;
  if (M[w.i] > t || w.i + 1 >= w.to || !v[a + 14]) return null;
  let h = (M[w.i + 1] - M[w.i]) / 1000, from = M[w.i];
  const still = v[a + 14] === 2;
  if (still) {
    // (it stands, for seconds: where it is, and only in the last moment on to the next place, which is a few units away: as long as it takes to get as fast as that one says.
    // A curve over the whole time would go far off with it and back: its speeds count times those seconds)
    const far = Math.hypot(v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]), fast = Math.hypot(v[b + 3], v[b + 4], v[b + 5]);
    h = Math.min(h, Math.max(0.05, Math.min(0.3, (2 * far) / (fast || 1))));
    from = M[w.i + 1] - h * 1000;
    if (t <= from) return { p: [v[a], v[a + 1], v[a + 2]], q: [v[a + 6], v[a + 7], v[a + 8], v[a + 9]] };
  }
  const s = (t - from) / 1000 / h, s2 = s * s, s3 = s2 * s, A = 2 * s3 - 3 * s2 + 1, B = (s3 - 2 * s2 + s) * h, C = 3 * s2 - 2 * s3, D = (s3 - s2) * h;
  // (x: which numbers, x + by: how fast they change. From standing: it begins at rest and never goes the other way first or too far. Stopped on the way (3: it landed,
  // ran into a wall or a tank, its speed at the first place isn't what brought it to the second): never beyond the two either, or it would dip into the ground and come back)
  const long = v[a + 14] === 4, held = v[a + 14] === 3 || long;
  const part = (x, n, by) => Array.from({ length: n }, (_y, j) => {
    const p = v[a + x + j], to = v[b + x + j], end = v[b + x + by + j];
    if (!still && !held) return A * p + B * v[a + x + by + j] + C * to + D * end;
    const d = to - p, most = (m) => (m * d <= 0 ? 0 : Math.sign(d) * Math.min(Math.abs(m), 3 * Math.abs(d)));
    return p + C * d + (still ? 0 : (s3 - 2 * s2 + s) * most(v[a + x + by + j] * h)) + (s3 - s2) * most(end * h);
  });
  const q = part(6, 4, 4), l = Math.hypot(...q);
  // (mix: 4, nothing was said on this way: so much of it counts, the rest is the game's own, drive())
  return l > 0.5 ? { p: part(0, 3, 3), q: q.map((y) => y / l), mix: long ? Math.max(0, Math.min(1, s)) : null } : null;
}
/**
 * Their turrets turn on their own in the game (keys: on and on, mouse: after a direction), as they did; only when a message says where one really is it jumps there. That jump
 * is spread over a moment. -> the angle that's drawn
 */
const guns = new Map(); // (by player: { t, a: the game's angle, v: its speed, off: [what's left of the jumps, how fast that goes] })
function swing(id, a, t) {
  const g = guns.get(id), dt = g ? (t - g.t) / 1000 : -1, turns = (x) => x - 2 * Math.PI * Math.round(x / (2 * Math.PI));
  if (!(dt >= 0 && dt < 0.25)) { guns.set(id, { t, a, v: 0, off: [0, 0] }); return a; }
  if (!dt) return a + g.off[0];
  const way = turns(a - g.a), jump = way - g.v * dt;
  spring(g.off, 0, 22, dt);
  if (Math.abs(jump) > 1) g.off = [0, 0]; // (a new tank)
  else if (Math.abs(jump) > 0.7 * dt) g.off[0] -= jump; else g.v = way / dt;
  if (Math.abs(jump) > 0.7 * dt) g.v += Math.max(-12 * dt, Math.min(12 * dt, jump / dt)); // (or it began to turn, or stopped)
  g.t = t; g.a = a;
  return a + g.off[0];
}
const times = ([a, b, c, d], [e, f, g, h]) => [a * e - b * f - c * g - d * h, a * f + b * e + c * h - d * g, a * g - b * h + c * e + d * f, a * h + b * g - c * f + d * e];
/*
 * Where a tank is the game's own (no way known: just back, nothing said for a while, a wreck) the game takes the next place it's told in ONE frame (his report 2026-12-09,
 * "tanks are sometimes still jumping around a little"; a minute of his 19 players: 9 such frames, 20 - 45 units, all right at a place, .cache/replay/jumpswho.js). The way
 * through that place begins WAY.late after it, so the jump was drawn first. far: units a frame's step is beside what the step before it says, turn: radians more than
 * the frame before turned: that's no driving, it's taken like a change of what is drawn (below): from where it was drawn to where it is, over WAY.soft.
 */
const PUT = { far: 12, turn: 0.1 };
function putRight(w, game, ms, on) {
  const was = w.raw, between = ([a, b, c, d], [e, f, g, h]) => 2 * Math.acos(Math.min(1, Math.abs(a * e + b * f + c * g + d * h)));
  if (on !== 0) { w.raw = null; return false; }
  if (was && ms === 0) return false; // (asked twice in a frame)
  w.raw = { p: game.p.slice(), q: game.q.slice(), v: null, turn: 0 };
  if (!was || !(ms > 0 && ms < 250)) return false;
  const step = game.p.map((x, i) => x - was.p[i]), turn = between(game.q, was.q);
  w.raw.v = step.map((x) => x / ms); w.raw.turn = turn / ms;
  if (!was.v) return false;
  const put = Math.hypot(...step.map((x, i) => x - was.v[i] * ms)) > PUT.far || turn - was.turn * ms > PUT.turn;
  if (put) { w.raw.v = was.v; w.raw.turn = was.turn; } // (how it drove before counts on, not the jump)
  return put;
}
/** Where the tank is drawn { p, q }; game: where the game has it. */
function drive(w, t, game) {
  // (3: the curve, leaning as it was drawn, 2: all as it was drawn, 1: the curve, 0: the game's own, 4: the game's own turning into the curve (nothing was said for a
  // while; where it was drawn then, that counts: 2))
  const s = seenAt(w, t), far = wayAt(w, t - WAY.late), way = far && far.mix != null && s ? null : far, mix = way && way.mix != null;
  let c = way && s ? { p: way.p, q: lean(way.q, s.q) } : way || s;
  if (mix) {
    const k = way.mix * way.mix * (3 - 2 * way.mix), side = game.q.reduce((sum, x, i) => sum + x * way.q[i], 0) < 0 ? -1 : 1, q = game.q.map((x, i) => x + (side * way.q[i] - x) * k), n = Math.hypot(...q);
    c = n > 0.5 && game.p.every(Number.isFinite) ? { p: game.p.map((x, i) => x + (way.p[i] - x) * k), q: q.map((x) => x / n) } : way;
  }
  const to = c || game, ms = t - w.t, on = way ? (mix ? 4 : s ? 3 : 1) : s ? 2 : 0;
  w.gun = s ? s.gun : null;
  const put = putRight(w, game, ms, on);
  if (!(ms >= 0 && ms < 250)) w.off = null; // (a jump)
  else if ((on !== w.on || put) && w.last) {
    // (from one to the other: what's between them gets less and less. From where it would be now, driving on as it did: from where it was, it stood for this frame)
    const p = w.last.p.map((x, i) => x + (w.vel ? w.vel[i] * ms : 0) - to.p[i]);
    w.off = Math.hypot(...p) < WAY.far ? { p, q: times(w.last.q, [to.q[0], -to.q[1], -to.q[2], -to.q[3]]) } : null;
    if (w.off && w.off.q[0] < 0) w.off.q = w.off.q.map((x) => -x);
    w.k = 1;
  } else if (w.off && (w.k -= ms / WAY.soft) <= 0) w.off = null;
  w.t = t; w.on = on;
  let d = to;
  if (w.off) {
    const k = w.k * w.k * (3 - 2 * w.k), q = times(w.off.q.map((x, i) => (i ? x * k : 1 + (x - 1) * k)), to.q), n = Math.hypot(...q);
    d = { p: to.p.map((x, i) => x + w.off.p[i] * k), q: q.map((x) => x / n) };
  }
  w.vel = w.last && ms > 0 && ms < 250 ? d.p.map((x, i) => (x - w.last.p[i]) / ms) : null;
  w.last = d;
  return d;
}
// (the players' search field: its letters are for nobody else, the client's HUD neither (V). Before everybody who listens)
for (const k of ['keydown', 'keyup', 'keypress']) window.addEventListener(k, (e) => {
  if (!typed(e)) return;
  if (k === 'keyup' && e.code === 'KeyT') timelineKey = '';
  e.stopImmediatePropagation();
}, true);
let own = null; // (the own tank in this frame)
/**
 * The player's HUD: the client's page script with his settings. It reaches nobody: what it asks is answered from T.client or never, what it sends goes
 * nowhere (its log lines: into ours). Not there or failing: the game's own HUD.
 */
(function clientHud() {
  const C = T && T.client;
  if (!C || !C.code) return;
  const answers = { 'tk:version': C.version, 'tk:settings-get': { settings: C.settings, replay: true, game: null, key: null, pid: null } };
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
  _hideStays: true, // (V: also after a jump back, which leaves the battle for a moment)
  _myEnd: tape.my, // (the line under the results: distance and damage taken can't be counted again)
  _placingEnd: tape.placing,
  // (patch replayParts: the reload bar of the own tank; a file without it has none)
  reload: tape.fill.length ? () => { const t = now(); return t == null ? 1 : Math.min(1, Math.max(0, fillAt(t)[0])); } : undefined,
  // (patch replayScope: Shaft's outer reticle beside the middle, is the turret moving)
  aim: () => { const t = now(); return (t != null && aimAt(t)) || [0, 0, 0]; },
  // (patch replayDot: how high the dot in the middle stands, 0 - 1)
  dot: () => { const t = now(); return t != null && tape.dot.length ? Math.min(1, Math.max(0, dotAt(t)[0])) : 0.175; },
  // (the HUD is built anew. Standing still it has to be drawn at once: built twice without a frame in between, the game breaks for good)
  onHudCreate: ((f) => (g) => { fresh = 3; if (f) f(g); })(window.__tkHud && window.__tkHud.onHudCreate),
  // (patch replayScope: seen from outside?)
  // (a followed player without a tank (dead, not there yet): his own camera, so his own view, also in the scope)
  away: () => eyes === 2 || (!!who && chasing),
  // (patch replayHud, every frame for every name plate: shown? null = as the game does)
  plate: (mine, ally, far) => plateSeen(mine, ally, far),
  // (patch replayRadar, every frame: the radar's middle; with a tank: that one's mark is asked about)
  radarAt: (v, tank, own) => radarAt(v, tank, own),
  // (patch replayTeamChat: a line of the recorder's team chat comes: seen? Not through an enemy's eyes, not by the spectator)
  // (patch replayTeamChat: a team line is about to be drawn into the chat. teamUp: one was, since the chat element was last made)
  teamLine: () => { const ok = teamSeen(); if (ok) teamUp = true; else teamHid = true; return ok; },
  // (patch replayBars, every frame for every name plate: its HP bar shown? mate = the recorder has one over that tank)
  bar: (id, mate) => barSeen(idOf(id), mate),
  // (the same for its reload bar: how full (0 - 1), null = none)
  gunBar: (id, mate) => gunSeen(idOf(id), mate),
  // (patch endCamera: every frame, after the game wrote its own)
  cam(p, r, all, fov) {
    const V = window.__tkVec, t = now(), c = V && t != null ? camAt(t) : null;
    // (another player's eyes, the spectator's: not zoomed like his scope or his zoom)
    const wide = () => { if (FOV && fov != null) all[fov] = FOV; };
    if (V && spot) { for (let i = 0; i < 3; i++) { p[V[i]] = spot.p[i]; r[V[i]] = spot.r[i]; } wide(); return; }
    const b = who && V && t != null ? behind(t) : null;
    if (!!b !== chasing) { chasing = !!b; seenAs(); }
    if (b) { seen = b; for (let i = 0; i < 3; i++) { p[V[i]] = b.p[i]; r[V[i]] = b.r[i]; } wide(); return; }
    if (V && !c) seen = { p: V.map((k) => p[k]), r: V.map((k) => r[k]) };
    if (!c) return;
    for (let i = 0; i < 3; i++) { p[V[i]] = c[i]; r[V[i]] = c[i + 3]; }
    seen = { p: c.slice(0, 3), r: c.slice(3) };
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
  // (every other tank's hull, likewise)
  hull(id, p, r) {
    const t = now(), w = id != null && t != null && ways.get(idOf(id));
    if (!w) return;
    const V = window.__tkVec, F = window.__tkTank, game = { p: V.map((k) => p[k]), q: F.quat.map((k) => r[k]) };
    const d = drive(w, t, game);
    if (d === game) return;
    V.forEach((k, i) => { p[k] = d.p[i]; });
    F.quat.forEach((k, i) => { r[k] = d.q[i]; });
  },
  turret(m) {
    const F = window.__tkTank;
    if (own && Number.isFinite(own[7]) && Number.isFinite(own[8])) { m[F.turn] = own[7]; m[F.up] = own[8]; }
  },
  // (the same patch: every tank as it's drawn in this frame, id: whose, patch replayFollow)
  gun(id, gun, hull) {
    const t = now();
    if (id == null || t == null) return;
    const V = window.__tkVec, F = window.__tkTank, xyz = (o) => V.map((k) => o[k]), mine = !!tape.me && idOf(id) === tape.me.join();
    // (as it was drawn, where the hull is too: drive() just said so; else the game's own, its jumps spread)
    const w = mine ? null : ways.get(idOf(id)), drawn = w && w.t === t ? w.gun : null;
    if (drawn) { w.mount = w.mount || xyz(hull[F.mount]); gun[F.turn] = drawn[0] + shotTurn(w, t); gun[F.up] = drawn[1]; } else if (!mine && Number.isFinite(gun[F.turn])) gun[F.turn] = swing(idOf(id), gun[F.turn], t);
    const q = F.quat.map((k) => hull[F.rot][k]), at = xyz(hull[F.pos]), on = turned(q, xyz(hull[F.mount])), a = gun[F.turn], d = turned(q, [-Math.sin(a), Math.cos(a), 0]);
    const p = at.map((x, i) => x + on[i]);
    p[2] += CHASE.over;
    // (lying on its side: it doesn't say where to)
    if (!p.every(Number.isFinite)) return;
    const key = idOf(id), was = tanks.get(key), far = (o) => Math.hypot(...p.map((x, i) => x - o[i])), back = !was || t < was.t || t - was.t > 300 || far(was.p) > CUT, moves = back || far(was.ref) > 100 || Math.abs(a - was.turn) > 0.2;
    // (since: when he came into the battle or back; ref, turn, moved: where he was when he last did something)
    tanks.set(key, { p, at, yaw: turned(q, [0, 0, 1])[2] > 0.2 ? Math.atan2(-d[0], d[1]) : null, t, frame: frameAt, since: back ? t : was.since, ref: moves ? p : was.ref, turn: moves ? a : was.turn, moved: moves ? t : was.moved });
    alive = { gun, hull };
  },
});

// ------------------------------------------------------------------- behind another player's tank
// The game's own camera for that ("followCamera"), which only knows the own tank: behind the turret, so high as the recorder had his; closer when a wall is in the way. By the replay's clock
const CHASE = { over: 20, room: 150, turn: 4.0142574, slack: Math.PI / 180, less: Math.PI / 18, flat: Math.PI / 36, soft: 8, softAt: 10, rise: 0.8, path: [[545, 145], [1395, 930], [1565, 2245], [760, 3105]] }; // (path: how far behind / above, from the lowest to the highest camera; rise: of that way per second while Q / E is held)
let who = null, alive = null, chase = null, high = 0.175, highSet = false, chasing = false; // (highSet: he chose the height himself, Q / E: it stays for whoever is followed)
// (who: the player's id, null = the recorder, his own camera. chase: the camera behind his tank. alive: any tank of this moment, to ask about walls. chasing: the camera is behind him now)
const tanks = new Map(); // (by player: where his tank was drawn last)
const idOf = (v) => (v && typeof v === 'object' ? Object.values(v).filter((x) => typeof x === 'number').map((x) => x | 0).join() : String(v));
const turned = ([w, x, y, z], [a, b, c]) => {
  const s = 2 * (y * c - z * b), t = 2 * (z * a - x * c), u = 2 * (x * b - y * a);
  return [a + w * s + y * u - z * t, b + w * t + z * s - x * u, c + w * u + x * t - y * s];
};
/** A spring without swinging: s = [where, how fast] goes to `to`. */
function spring(s, to, w, dt) {
  const x = s[0] - to, k = s[1] + w * x, e = Math.exp(-w * dt);
  s[0] = to + (x + k * dt) * e; s[1] = (s[1] - w * k * dt) * e;
  return s[0];
}
/** Where the camera wants to be around p, looking along yaw -> [its angle over p, how far from it, how far it looks down]. */
function wanted(p, yaw) {
  const [back, up] = [0, 1].map((j) => CHASE.path.reduce((s, x, i) => s + [1, 3, 3, 1][i] * high ** i * (1 - high) ** (3 - i) * x[j], 0));
  const down = Math.max(0, Math.atan2(up, back) - CHASE.less);
  const V = window.__tkVec, vec = (l) => { const v = new alive.hull[window.__tkTank.pos].constructor(); V.forEach((k, i) => { v[k] = l[i]; }); return v; };
  const free = (from, way, n) => (window.__tkCast && alive ? window.__tkCast(alive.gun, vec(from), vec(way), n) : 1);
  const way = [Math.sin(yaw) * back, -Math.cos(yaw) * back, up], c = free(p, way, 1);
  if (!(c < 1)) return [Math.atan2(up, back), Math.hypot(up, back), down];
  let h = c * up;
  if (h < CHASE.room) { const l = CHASE.room - h; h += l * free(p.map((x, i) => x + c * way[i]), [0, 0, 1], l); }
  // (closer: it looks at the same point before the tank, not less steep than before)
  const b = c * back, on = down > CHASE.flat ? up / Math.tan(down) - back : 0;
  return [Math.atan2(h, b), Math.hypot(h, b), down > CHASE.flat && h / Math.tan(down) - b < on ? Math.atan2(h, on + b) : down];
}
/** Every frame: the camera behind the followed player { p, r }; he's dead: where he was last; he left, or had no tank yet: null. */
function behind(t) {
  let a = tanks.get(who);
  if (a && t < a.t - 250) a = null; // (a jump back)
  if (chase && t < chase.t - 250) chase = null;
  if (!a || (a.frame !== frameAt && !players().some((x) => x.id === who))) { chase = null; return null; }
  if (a.frame !== frameAt && chase) { chase.t = t; return chase.cam; }
  const dt = chase ? Math.max(0, t - chase.t) / 1000 : 0;
  if (!chase || dt > 0.25 || Math.hypot(...a.p.map((x, i) => x - chase.last[i])) > CUT) {
    const yaw = a.yaw != null ? a.yaw : chase ? chase.yaw : 0;
    chase = { yaw, speed: 0, at: a.p.map((x) => [x, 0]), to: wanted(a.p, yaw).map((x) => [x, 0]) };
  } else if (dt) {
    const s = chase, d = a.yaw == null ? 0 : a.yaw - s.yaw - 2 * Math.PI * Math.round((a.yaw - s.yaw) / (2 * Math.PI)), far = Math.abs(d);
    if (far > CHASE.slack) s.speed = CHASE.turn * (far - CHASE.slack);
    s.yaw += Math.sign(d) * Math.min(far, s.speed * dt);
    s.at.forEach((x, i) => spring(x, a.p[i], CHASE.softAt, dt));
    wanted(s.at.map((x) => x[0]), s.yaw).forEach((x, i) => spring(s.to[i], x, CHASE.soft, dt));
  }
  const [over, far, down] = chase.to.map((x) => x[0]), at = chase.at.map((x) => x[0]), b = far * Math.cos(over);
  chase.t = t; chase.last = a.p;
  chase.cam = { p: [at[0] + Math.sin(chase.yaw) * b, at[1] - Math.cos(chase.yaw) * b, at[2] + far * Math.sin(over)], r: [-down, 0, chase.yaw] };
  return chase.cam;
}
/** Who's in the battle now: { id, name, clan, team, me }, the recorder's team first, by name. Asked twice a second at most. */
let asked = { at: -1e9, l: [] };
function players(anew = false) {
  if (!anew && real.now() - asked.at < 500) return asked.l;
  const H = window.__tkHud, nav = window.__tkNav;
  let l = null;
  for (const s of [H._store, ...(H._stores || [])]) {
    try { const m = s && s.bas_1 && nav.matchSnap(s); if (m) { l = m.players; break; } } catch { /* not that one */ }
  }
  l = (l || []).filter((p) => p.name && p.online !== false).map((p) => ({ id: idOf(p.id), name: String(p.name), clan: p.clan ? String(p.clan) : '', team: String(p.team || ''), me: !!p.me, deaths: Number(p.deaths) || 0 }));
  const mine = (l.find((p) => p.me) || {}).team;
  l.sort((a, b) => (b.team === mine) - (a.team === mine) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  asked = { at: real.now(), l };
  return l;
}
/**
 * Name plates as the one whose view it is would see them (his wish 2026-12-09: "behaving how it would in the normal game"): his teammates' always, enemies' only within
 * ENEMY_NAMES of the camera (the game's own number for a player), HP bars over his team only. That's what the bars' settings start with (SEE, below).
 * The recorder's tank: his own HUD in his view, the plate others see in anybody else's and as the spectator (F2: a tank like every other, his wish 2026-12-10). No teams (deathmatch): as the game does.
 */
const ENEMY_NAMES = 7000;
/** Whose view: 'me' (the recorder's), 'mate' / 'foe' (a followed teammate / enemy of his), null (the spectator's, or no teams). */
function viewer() {
  if (eyes !== 1) return null;
  if (!who || !chasing) return 'me';
  const l = players(), me = l.find((p) => p.me), him = l.find((p) => p.id === who);
  return me && him && /_[AB]$/.test(me.team) ? (him.team === me.team ? 'mate' : 'foe') : null;
}
/*
 * The bars' settings (his wish 2026-12-09, in replays only; the button in the bar, a table: a row for each, a switch for "Your team" and one for "Enemy team"):
 * hp = the plate's HP bar, gun = its reload bar (the game's own second bar, never shown to a player), far = the plate at any distance instead of within ENEMY_NAMES.
 * Each [the viewer's team, his enemies]: whoever is followed, his side is "Your team" (the spectator, F2: the recorder's); no teams: everybody is an enemy.
 * What they start with is the game. Kept for the next replay and after a restart (say 'see' -> replay-window.js, replay-view.json).
 * hide (his wish 2026-12-10, two single switches under the table, kept the same way): [the chat, the short texts at the top ("tooltips": who is followed, what a key turned on)].
 * radar: one switch for all views. The camera determines the centre, never the dot colours.
 * info (his wishes 2026-12-10, two more): [the recorder's box at the top left in his own view (putUser()), his FPS & ping box in his own view (putFps())].
 * Not everything is known: health of the recorder's team always, of its enemies only where the file gave it (tape.rail.ok: a Railgun Master battle, replay-tape.js
 * railHealth); how far a turret has reloaded for his own (recorded: tape.fill) and for the others in such a battle, out of their shots (tape.rail.guns).
 */
const SEE = { hp: [true, false], gun: [false, false], far: [true, false], hide: [false, false], radar: true, info: [true, true] }, SEE0 = JSON.stringify(SEE);
for (const k of Object.keys(SEE)) {
  const v = T.see?.[k];
  if (k === 'radar') SEE.radar = v !== false;
  else if (Array.isArray(v) && v.length === 2) SEE[k] = v.map(x => x === true);
}
const seeOn = (k, s) => k === 'radar' ? SEE.radar : SEE[k][s];
const RAIL = !!(tape && tape.rail && tape.rail.ok), ME = tape.me ? tape.me.join() : '';
const GUNS = new Map(RAIL && tape.rail.guns ? tape.rail.guns.ids.map((id, i) => [id, i]) : []);
function setSee(k, s, on) {
  if (!Object.hasOwn(SEE, k) || (s !== 0 && s !== 1)) return;
  if (k === 'radar') SEE.radar = !!on;
  else SEE[k][s] = !!on;
  say('see', JSON.stringify(SEE));
  // (the chat: the kept pictures have it as it was, like V; the texts: the one that's up goes)
  if ((k === 'hide' && !s) || k === 'radar') { seenAs(); if (view) quietly(view.f.t); else if (!jumping) cut(); }
  if (k === 'hide' && s && on && hinted) hinted.host.toggleAttribute('on', false);
  fresh = Math.max(fresh, 2);
}
/** Another player's view (followed, and his tank is there). */
const other = () => eyes === 1 && !!who && chasing;
// In a replay the game has no local tank. Use the tank under the camera for the carried flag.
window.__tkRpFlag = (carrier) => eyes === 1 && carrier != null && idOf(carrier) === (other() ? who : ME);
/** The recorder's tank has the plate others see: in another player's view and as the spectator, for whom it is a tank like every other. */
const plated = () => eyes === 2 || other();
function teamed() { const me = players().find((p) => p.me); return !!me && /_[AB]$/.test(me.team); }
/** The side a tank is on for the viewer: 0 his team, 1 his enemies. mate: the recorder has an HP bar over it (his team). */
function sideOf(id, mate) {
  if (!teamed()) return 1;
  return (viewer() === 'foe') !== (mate || id === ME) ? 0 : 1;
}
/** Can this switch do anything in this view? (The menu shows the others pale.) */
function seeCan(k, s) {
  if (k === 'hide') return true;
  if (k === 'radar') return !window.__tkHud.away() || !!window.__tkRpRadar;
  if (k === 'info') return s ? !!(tape.fpsMs && tape.fpsMs.length) : !!(tape.userMs && tape.userMs.length);
  const teams = teamed(), all = teams || s === 1;
  if (k === 'far' || RAIL) return all;
  const his = teams ? (viewer() === 'foe' ? 1 : 0) : -1, mine = plated() ? Math.max(his, 1 - teams) : -1; // (the side of the recorder's team, and of his own tank where it has a plate)
  return k === 'hp' ? s === his || s === mine : !!tape.fill.length && s === mine;
}
function plateSeen(mine, ally, far) {
  const v = viewer(), teams = ally != null && teamed();
  if (mine) return plated() ? (teams ? SEE.far[v === 'foe' ? 1 : 0] || far < ENEMY_NAMES : SEE.far[1] || null) : false;
  if (!teams) return SEE.far[1] || null;
  const s = (v === 'foe') !== ally ? 0 : 1;
  // (the spectator: as the game does where nothing else is set)
  return SEE.far[s] || (v || !s ? far < ENEMY_NAMES : null);
}
/** A plate's HP bar: as set for its side, never where the health isn't known. The followed player's own tank: always, as he has it himself. */
function barSeen(id, mate) {
  if (!(mate || id === ME || RAIL)) return false;
  return (other() && id === who) || SEE.hp[sideOf(id, mate)];
}
/** A plate's reload bar: how full, null = none (the same way). */
function gunSeen(id, mate) {
  const t = now(), mine = id === ME;
  if (t == null || (mine ? !tape.fill.length : !GUNS.has(id))) return null;
  if (!(other() && id === who) && !SEE.gun[sideOf(id, mate)]) return null;
  return mine ? Math.min(1, Math.max(0, fillAt(t)[0])) : gunAt(GUNS.get(id), t);
}
/**
 * How far somebody's Railgun has reloaded, as the own bar goes (seen in his recordings): it runs empty while the shot charges and fills again from the shot on.
 * Out of what he did last: 0 came into the battle, 1 began to charge, 2 shot.
 */
function gunAt(n, t) {
  const G = tape.rail.guns;
  let a = G.at[n], b = G.at[n + 1];
  if (a === b || G.ms[a] > t) return 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (G.ms[m] <= t) a = m; else b = m; }
  const dt = t - G.ms[a], k = G.kind[a];
  // (charged and no shot came: it died meanwhile, or the shot is missing)
  return k === 2 ? Math.min(1, dt / G.reload[n]) : k === 1 && dt < G.charge[n] + 600 ? Math.max(0, 1 - dt / G.charge[n]) : 1;
}
/** Follow this one (the recorder: what he saw). Chosen by hand: the auto switch is off. */
function follow(p, tell = true, byHand = true) {
  if (!p || dead || !playing) return;
  if (byHand) { auto = null; watchRun.changes = []; watchRun.camera = null; }
  setView(1, p.me ? null : p.id);
  if (tell) hint(p.name);
}
/** The one before / after him in the list. */
function next_(by) {
  const l = players(true), i = l.findIndex((p) => (who ? p.id === who : p.me));
  if (l.length) follow(l[i < 0 ? 0 : (i + by + l.length) % l.length]);
}
// the auto switch (F4). Look for a play with time to see it develop, then give it room to finish.
// All times are on the replay clock. Only reconsider the view twice a second, even in a busy battle.
const AUTO = { check: 500, early: 5500, least: 8000, quiet: 12000, longest: 25000, wreck: 2200, gone: 700, idle: 8000, life: 7000, ahead: 12000, lead: 1500, stay: 2500, wait: 6000 };
const AUTO_VALUE = { kill: 5, stop: 10, taken: 4, back: 6, home: 17, gold: 18, hits: 7, lost: 7 };
let auto = null, autoEvents = null;
const fell = { at: null, deaths: new Map(), died: new Map() }; // (the scoreboard also catches deaths missing from the recording)

/** Index once on first use, independently of the timeline's filters. No guesses for anonymous returns or gold pickups. */
function autoPlays() {
  const events = new Map(), K = tape.kills, M = tape.marks;
  function add(id, t, k) {
    if (!id || t < tape.from || t > tape.end) return;
    if (!events.has(id)) events.set(id, []);
    const e = { t, k };
    events.get(id).push(e);
    return e;
  }
  const drops = new Map(), carrying = new Map();
  if (M) for (let i = 0; i < M.ms.length; i++) {
    const k = KIND[M.kind[i]], id = M.ids[M.who[i]], t = M.ms[i];
    if (k === 'round') carrying.clear();
    if (!id || t < tape.from || t > tape.end) continue;
    if (k === 'taken') carrying.set(id, t);
    if (k === 'dropped') {
      if (!drops.has(id)) drops.set(id, []);
      drops.get(id).push(t);
    }
    if (AUTO_VALUE[k]) {
      const e = add(id, t, k);
      if (k === 'home') e.from = carrying.get(id);
    }
    if (k === 'home' || k === 'dropped') carrying.delete(id);
  }
  if (K) for (let i = 0; i < K.ms.length; i++) {
    const t = K.ms[i], victim = K.ids[K.who[i]], killer = K.ids[K.by[i]];
    // Drop and kill can arrive in either order. The carrier's view can tell this story too.
    const stop = killer && drops.get(victim)?.some(ms => Math.abs(ms - t) <= 500);
    if (stop) add(victim, t, 'lost');
    add(killer, t, stop ? 'stop' : 'kill');
  }
  // Deaths include self-destructs. Stable sorting keeps a last shot before death at the same instant.
  for (const [id, life] of LIVES) for (let i = 0; i < life.ms.length; i++) {
    if (!life.on[i]) add(id, life.ms[i], 'death');
  }
  for (const list of events.values()) {
    list.sort((a, b) => a.t - b.t);
    let last = null;
    for (const e of list) {
      if (e.k === 'death') last = null;
      if (e.k === 'kill' || e.k === 'stop') {
        if (last && e.t - last.t <= HL.gap) last.multi = true;
        last = e;
      }
    }
  }
  return events;
}

/** The best moment in this life plus a smaller bonus for the rest of the sequence. */
function autoPlay(id, t, current) {
  const list = autoEvents.get(id) || [];
  let a = 0, b = list.length;
  while (a < b) { const i = (a + b) >> 1; if (list[i].t <= t - AUTO.stay) a = i + 1; else b = i; }
  let best = 0, total = 0, next = Infinity, end = Infinity, recent = false, payoff = false, carrying = false;
  for (let i = a; i < list.length; i++) {
    const e = list[i], dt = e.t - t;
    if (dt > AUTO.ahead) break;
    if (e.k === 'death') { if (dt > 0) { end = dt; break; } recent = false; continue; }
    if (dt <= 0) { recent = true; continue; }
    if (e.from <= t || e.k === 'lost') carrying = true;
    next = Math.min(next, dt);
    if (dt >= AUTO.lead && e.k !== 'taken' && e.k !== 'lost') payoff = true;
    // A few seconds of approach are ideal. A late cut spoils the shot, but the current view already has the buildup.
    let timing = 1;
    if (!current && dt < 3000) timing = dt < AUTO.lead ? 0.1 : 0.6;
    if (dt > AUTO.wait) timing -= 0.7 * (dt - AUTO.wait) / (AUTO.ahead - AUTO.wait);
    const value = (AUTO_VALUE[e.k] + (e.multi ? 8 : 0)) * timing;
    best = Math.max(best, value); total += value;
  }
  return { score: best + 0.45 * (total - best), next, end, recent, payoff, carrying };
}

function setAuto(on) {
  if (dead || !playing || on === !!auto) return;
  watchRun.camera = null;
  auto = on ? { from: -Infinity, check: -Infinity, seen: [] } : null;
  if (!on) return;
  if (!autoEvents) autoEvents = autoPlays();
  if (now() != null && !jumping && !running) autoNext(now());
}

/** Prefer a fight in front of the turret. Cap the bonus so a crowd can't drown out a flag capture. */
function action(p, l) {
  const a = tanks.get(p.id), team = /_[AB]$/.test(p.team);
  let score = 0;
  for (const x of l) {
    if (x === p || (team && x.team === p.team)) continue;
    const b = tanks.get(x.id), dx = b.p[0] - a.p[0], dy = b.p[1] - a.p[1], d = Math.hypot(dx, dy, b.p[2] - a.p[2]);
    const front = a.yaw == null ? 0 : Math.max(0, (dy * Math.cos(a.yaw) - dx * Math.sin(a.yaw)) / Math.max(1, d));
    score += Math.max(0, 1 - d / 6000) * (1 + front);
  }
  return Math.min(3, score);
}

function autoNext(t) {
  auto.check = t + AUTO.check;
  const all = players(), cur = eyes === 1 && all.find(p => who ? p.id === who : p.me), age = t - auto.from;
  const live = all.filter(p => {
    const a = tanks.get(p.id);
    return a && Math.abs(t - a.t) < 250 && !(fell.died.get(p.id) >= a.since) && aliveAt(p.id, t) !== false;
  });
  const here = cur && live.includes(cur) && autoPlay(cur.id, t, true);
  const first = auto.from === -Infinity, moving = here && t - tanks.get(cur.id).moved <= AUTO.idle;
  if (here && !first && (here.recent || here.next <= 3000 || tape.end - t < 4000)) return;
  let pick = null, fallback = null;
  for (const p of live) {
    if (p === cur) continue;
    const s = autoPlay(p.id, t, false), idle = t - tanks.get(p.id).moved > AUTO.idle;
    if (moving && idle && !s.score) continue; // Don't leave the only active tank just because its time is up.
    if (s.end < AUTO.life && (s.end < 5000 || !s.payoff)) {
      if (!fallback || s.end > fallback.end) fallback = { p, end: s.end };
      continue;
    }
    const repeat = auto.seen.indexOf(p.id);
    let score = s.score + (idle ? 0.1 : 1) * (action(p, live) + Math.random());
    if (repeat >= 0) score *= 0.65 + 0.1 * repeat;
    if (!pick || score > pick.score) pick = { p, score };
  }
  // Everyone is about to die and the camera has no living subject. Prefer the longest view available.
  if (!pick && !here) pick = fallback;
  if (!pick) return;
  if (here && first && here.score >= 10 && here.score >= pick.score) { auto.from = t; return; }
  if (here && !first && age < AUTO.longest) {
    // Stay through a close fight. Only a much bigger play can interrupt it, or justify an early switch.
    const busy = here.next <= AUTO.wait || here.carrying;
    const margin = age < AUTO.least ? 11 : age < AUTO.quiet ? 4 : 0;
    if (pick.score < here.score + Math.max(margin, busy ? 7 : 0)) return;
  }
  auto.from = t;
  if (cur) auto.seen = [cur.id, ...auto.seen.filter(id => id !== cur.id)].slice(0, 3);
  follow(pick.p, !window.__tkHud._allHidden, false);
}

/** Even with F4 off keep track of wrecks, so enabling it never lands on one. */
function autoStep() {
  const t = now();
  if (t == null || dead || !playing || jumping || running || paused || over || view || skipHold) return;
  const sought = fell.at != null && (t < fell.at || t - fell.at > 1500);
  if (sought) {
    // The cached scoreboard can still predate the jump. Deaths in the skipped part aren't fresh wrecks.
    fell.deaths.clear(); fell.died.clear();
    asked.at = -Infinity;
    if (auto) { auto.from = -Infinity; auto.check = t; auto.seen = []; }
  }
  fell.at = t;
  if (sought) return; // Give the game a frame to draw the tanks at the destination.
  const l = players();
  for (const p of l) { if (p.deaths > fell.deaths.get(p.id)) fell.died.set(p.id, t); fell.deaths.set(p.id, p.deaths); }
  if (!auto) return;
  const cur = l.find(p => who ? p.id === who : p.me), a = cur && tanks.get(cur.id);
  const life = a && LIVES.get(cur.id), i = life ? lifeIndex(life, t) : -1;
  const died = i >= 0 && !life.on[i] ? life.ms[i] : a && fell.died.get(cur.id);
  const wreck = a && died >= a.since, gone = !a || t - a.t > AUTO.gone;
  if (wreck && t - died < AUTO.wreck && !gone) return;
  if (t < auto.check || (!wreck && !gone && t - auto.from < AUTO.early)) return;
  autoNext(t);
}
// ------------------------------------------------------------------- highlights (stage 5, notes/replay.md "Stage 5")
// Only bookmarks placed in battle need the tape's load time added. Moments
// saved by the player already use tape times, including after the first edit.
function tapePoint(p) {
  if (!p?.relative) return p;
  const { relative, ...point } = p;
  return { ...point, at: Math.min(tape.end, tape.from + point.at) };
}
const watchRun = { queue: [], seeking: false, data: { items: (T.watch?.items || []).map(tapePoint) }, camera: null, draft: null };
// Markers on the timeline: what the watched player did (the one followed, else the recorder; as the spectator whoever was followed last): his kills, deaths, multi kills (kills
// with at most HL.gap between them), multi hits; and what's everybody's: flags brought home, taken / dropped / returned, the gold box, the round's end (replay-tape.js highlights).
// Each kind has its switch in the star's menu. Bookmarks land exactly on the saved moment.
const MARKS = [['kills', 'Kills', 1, false], ['deaths', 'Deaths', 1, false], ['multi', 'Kill streaks', 1, true], ['hits', 'Multi-hits', 1, true],
  ['bookmark', 'Bookmarks', 0, true],
  ['home', 'Flags captured', 0, true], ['flags', 'Flags taken, dropped, returned', 0, false], ['gold', 'Gold boxes', 0, true], ['full', 'Teams full', 0, true], ['thin', 'Teams no longer full', 0, true], ['round', 'Round end', 0, true]]; // ([key, its name, 1 = the watched player's, on at first]; kills / deaths off at first: his wish 2026-12-10)
const MARK_ON = Object.fromEntries(MARKS.map(([k, , , on]) => [k, T && T.marks && typeof T.marks[k] === 'boolean' ? T.marks[k] : on])), MARK0 = JSON.stringify(Object.fromEntries(MARKS.map((m) => [m[0], m[3]])));
// (lead: ms before it a jump lands; gap: ms between two kills of a multi kill; near: px the mouse may be beside a marker; back: so long after a highlight he's still on it (Up = the one before); group: ms, markers this close say what they are together)
const HL = { lead: 3000, gap: 4000, near: 6, back: 1500, group: 1000 };
const KIND = ['taken', 'home', 'back', 'dropped', 'gold', 'round', 'hits', 'full', 'thin']; // (replay-tape.js MARK; full / thin: Railgun Master's teams, n = Alfa x 64 + Bravo)

/** Whose highlights: the followed player, else the recorder. */
const watched = () => who || ME || ((players().find((p) => p.me) || {}).id) || null;
const nameOf = (id) => { if (!id) return ''; const p = players().find((x) => x.id === id); return p ? p.name : (tape.names && tape.names[id]) || ''; };
let marks = { id: undefined, l: [] }; // (all highlights for him, in order; shown: what's switched on)
/** All highlights of the battle for `id` (his kills, deaths ... and everybody's), switched on or not: { t, k (MARKS' key), other (killed / killer), by, n, what, side }. */
function marksOf(id) {
  if (marks.id === id) return marks.l;
  const l = [], K = tape.kills || { ids: [], ms: [], who: [], by: [] }, M = tape.marks || { ids: [], ms: [], kind: [], who: [], n: [], side: [] };
  const mine = [];
  for (let i = 0; i < K.ms.length; i++) {
    const v = K.ids[K.who[i]], by = K.by[i] >= 0 ? K.ids[K.by[i]] : null;
    if (id && by === id) { l.push({ t: K.ms[i], k: 'kills', other: v }); mine.push(K.ms[i]); }
    if (id && v === id) l.push({ t: K.ms[i], k: 'deaths', other: by });
  }
  for (let i = 0; i < mine.length;) { let j = i; while (j + 1 < mine.length && mine[j + 1] - mine[j] <= HL.gap) j++; if (j > i) l.push({ t: mine[i], k: 'multi', n: j - i + 1 }); i = j + 1; }
  for (let i = 0; i < M.ms.length; i++) {
    const what = KIND[M.kind[i]], by = M.who[i] >= 0 ? M.ids[M.who[i]] : null;
    if (what === 'hits') { if (id && by === id) l.push({ t: M.ms[i], k: 'hits', n: M.n[i] }); continue; }
    if (what === 'full' || what === 'thin') { l.push({ t: M.ms[i], k: what, n: M.n[i] }); continue; }
    if (what) l.push({ t: M.ms[i], k: what === 'taken' || what === 'back' || what === 'dropped' ? 'flags' : what, what, by, side: M.side[i] });
  }
  for (const item of watchRun.data.items) {
    if (!item.end) l.push({ t: item.at, k: 'bookmark', note: item.note || 'Bookmark' });
  }
  marks = { id, l: l.filter((x) => x.t >= tape.from && x.t <= tape.end).sort((a, b) => a.t - b.t) };
  return marks.l;
}
const shownMarks = () => marksOf(watched()).filter((m) => MARK_ON[m.k]);
/** What a highlight is, in a few words. */
function markText(m) {
  if (m.k === 'bookmark') return m.note;
  const n = nameOf(m.by), did = { taken: 'took', home: 'captured', back: 'returned', dropped: 'dropped' }[m.what];
  if (m.k === 'kills') return nameOf(m.other) ? `Killed ${nameOf(m.other)}` : 'Kill';
  if (m.k === 'deaths') return nameOf(m.other) ? `Killed by ${nameOf(m.other)}` : 'Died';
  if (m.k === 'multi') return `${m.n}-kill streak`;
  if (m.k === 'hits') return `${m.n} tanks hit in one shot`;
  if (m.k === 'round') return 'Round over';
  if (m.k === 'full' || m.k === 'thin') { const a = m.n >> 6, b = m.n & 63, bravo = ((players().find((p) => p.me) || {}).team || '').endsWith('_B'); return `${m.k === 'full' ? 'Teams full' : 'Teams no longer full'}  ${bravo ? b : a} v ${bravo ? a : b}`; } // (his team first)
  if (m.k === 'gold') return n ? `${n} took the gold box` : 'Gold box taken';
  return n ? `${n} ${did} the flag` : `Flag ${{ taken: 'taken', home: 'captured', back: 'returned', dropped: 'dropped' }[m.what]}`;
}
/** What the highlights at m's moment are together (a multi kill says it instead of its kills). */
function groupText(m) {
  if (m.k === 'bookmark') return m.note;
  const g = shownMarks().filter((x) => Math.abs(x.t - m.t) <= HL.group), multi = g.some((x) => x.k === 'multi');
  return [...new Set(g.filter((x) => !(multi && x.k === 'kills')).map(markText))].slice(0, 3).join(' · ');
}
/**
 * Down: the next highlight whose jump lands ahead of here. Up: the one before the highlight he's on (in its HL.lead before it, or just after it), else the last one that's over:
 * there, and what it is at the top.
 */
const markTarget = m => m.k === 'bookmark' ? m.t : m.t - HL.lead;
function markJump(by) {
  if (dead || !playing) return;
  const l = shownMarks(), t = here(), on = [...l].reverse().find((x) => t < x.t + HL.back && markTarget(x) <= t + 100); // (the coming one rather than the one just over)
  const m = by > 0 ? l.find((x) => markTarget(x) > t + 500) : [...l].reverse().find((x) => (on ? x.t < on.t - HL.group : x.t < t));
  if (!m) { hint(by > 0 ? 'No highlight after this' : 'No highlight before this'); return; }
  jump(markTarget(m));
  hint(groupText(m), 1500);
}
// (snap, his ask 2026-12-10: a click near a marker goes to it (HL.lead before); off: where it was clicked. Kept with the kinds' switches)
let SNAP = !(T && T.marks && T.marks.snap === false);
// (only what differs from how it is at first: a later change of those holds for whoever didn't choose otherwise; replay-window.js reads an older file, which had all of them, so too)
const MARK_DEF = { ...JSON.parse(MARK0), snap: true };
const sayMarks = () => say('marks', JSON.stringify(Object.fromEntries(Object.entries({ ...MARK_ON, snap: SNAP }).filter(([k, v]) => v !== MARK_DEF[k]))));
function setMark(k, on) {
  if (!(k in MARK_ON)) return;
  MARK_ON[k] = !!on; sayMarks();
}
function setSnap(on) { SNAP = !!on; sayMarks(); }

// Match only a recorded nickname, with or without the displayed clan tag.
// The game window resolves the IDs. The replay receives flags for these rows.
const scoreNames = new Map((T.roster || []).map((name, i) => [name, i]));
const RESULT_NAME = '.BattleKillBoardComponentStyle-tableContainer tbody td[class*="BattleKillBoardComponentStyle-col1"] span';
let scoreMarks = [], scorePending = false, scoreVisible = false, scoreRead = -Infinity;
const scoreIndex = el => scoreNames.get(el.textContent.trim().replace(/^\[[^\]]+\]\s*/, ''));
function refreshScores() {
  if (scorePending || real.now() - scoreRead < 1500) return;
  scorePending = true;
  scoreRead = real.now();
  ipcRenderer.invoke('tk:rp-player', T.id, 'marks').then(marks => {
    scoreMarks = Array.isArray(marks) ? marks : [];
  }).catch(() => {}).finally(() => { scorePending = false; });
}
window.addEventListener('focus', () => { scoreRead = -Infinity; scoreVisible = false; });
if (scoreNames.size) refreshScores(); // have the clan choice ready for the first click
function markScoreName(el) {
  const i = scoreIndex(el);
  el.toggleAttribute('data-tk-rp-name', i != null);
  el.toggleAttribute('data-tk-rp-friend', !!scoreMarks[i]?.friend);
}

// Keep the menu up after Tab is released. Its index stays with the clicked
// player even when the game re-sorts the table.
let scoreMenu = null;
function closeScoreMenu() {
  if (!scoreMenu) return;
  scoreMenu.box.remove();
  scoreMenu = null;
  tellEsc();
}
function openScoreMenu(el, index) {
  closeScoreMenu();
  openMenu('');
  const box = document.createElement('div');
  box.setAttribute('data-tk-rp-menu', '');
  const item = (action, text) => {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.playerAction = action; b.textContent = text;
    box.append(b);
  };
  item('copy', 'Copy name');
  item('profile', 'Profile');
  if (scoreMarks[index]?.clan) item('clan', 'View clan');
  document.documentElement.append(box);
  const r = el.getBoundingClientRect(), m = box.getBoundingClientRect();
  box.style.left = Math.max(6, Math.min(r.left, window.innerWidth - m.width - 6)) + 'px';
  box.style.top = Math.max(6, r.bottom + m.height + 10 <= window.innerHeight ? r.bottom + 4 : r.top - m.height - 4) + 'px';
  scoreMenu = { box, index };
  tellEsc();
}
async function scoreAction(action, index) {
  let ok;
  try { ok = await ipcRenderer.invoke('tk:rp-player', T.id, action, index); } catch { /* game closed */ }
  if (ok === 'battle') hint('Return to the lobby to view the clan', 2600);
  else if (!ok) hint(action === 'copy' ? 'Couldn’t copy name' : 'Unavailable in the game client', 2200);
  else if (action === 'copy') hint('Copied ' + T.roster[index], 1600);
  else if (action === 'clan') hint('Clan opened in the game client', 2500);
}
function scoreMouse(way, k, e) {
  if (scoreMenu && way.includes(scoreMenu.box)) {
    if (k === 'click' && e.isTrusted) {
      const action = way.find(x => x.dataset?.playerAction)?.dataset.playerAction, index = scoreMenu.index;
      closeScoreMenu();
      if (action) scoreAction(action, index);
    }
    return true;
  }
  if (k === 'pointerdown' && scoreMenu) {
    closeScoreMenu();
    if (!way.some(x => x.matches?.('[data-tk-rp-name]'))) return true;
  }
  if (!playing || dead || !e.isTrusted || !['pointerdown', 'pointerup', 'click'].includes(k)) return false;
  const name = way.find(x => x.matches?.('.BattleTabStatisticComponentStyle-nicknameCell span, ' + RESULT_NAME));
  const index = name && scoreIndex(name);
  if (index == null) return false;
  if (k === 'click') openScoreMenu(name, index);
  return true;
}

/** A row of Tab that was clicked, beside the name: whose? */
function tabRow(way) {
  const row = way.find((x) => x.tagName === 'TR'), name = row && row.querySelector('.BattleTabStatisticComponentStyle-nicknameCell span');
  if (!name || way.includes(name)) return null;
  const t = name.textContent.trim();
  return players(true).filter((p) => t === p.name || t.endsWith(` ${p.name}`) || t.endsWith(`]${p.name}`)).sort((a, b) => b.name.length - a.name.length)[0] || null;
}
const tabOpen = () => document.querySelector('.BattleTabStatisticComponentStyle-container:not([data-tk-film] *)');
/**
 * The followed player's row in Tab marked as the game marks the own one (his wish 2026-12-10: "highlights their tab entry the same way ... in the red team ... accordingly"):
 * the game's row of the player is selectedRowBackGround = var(--selected-row-background-color), which each team's table sets (blue / red; Legacy Team Colors swaps them);
 * here the same variable on a row with data-tk-rp-who (the style below). Only in another player's view (other()); his own row unmarked there (data-tk-rp-spec).
 * Looked at while Tab is open, a few times a second (rows are kept by React, re-sorted by score).
 */
let tabMarkAt = 0;
function tabMark() {
  const r = real.now();
  if (r - tabMarkAt < 150 || typeof document.querySelectorAll !== 'function') return; // (a page that isn't there yet)
  tabMarkAt = r;
  const tab = tabOpen(), him = other() ? players().find((p) => p.id === who) : null;
  if (scoreNames.size) {
    const results = document.querySelectorAll(RESULT_NAME);
    const visible = !!(tab || results.length);
    if (visible && (!scoreVisible || real.now() - scoreRead > 15000)) refreshScores();
    scoreVisible = visible;
    for (const el of results) markScoreName(el);
  }
  if (!tab && !document.querySelector('[data-tk-rp-who]')) return;
  for (const row of document.querySelectorAll('.BattleTabStatisticComponentStyle-container tr')) {
    const name = row.querySelector('.BattleTabStatisticComponentStyle-nicknameCell span'), t = name ? name.textContent.trim() : '';
    if (name && scoreNames.size) markScoreName(name);
    const it = !!him && !!t && (t === him.name || t.endsWith(` ${him.name}`) || t.endsWith(`]${him.name}`))
      && !players().some((p) => p !== him && p.name.length > him.name.length && (t === p.name || t.endsWith(` ${p.name}`) || t.endsWith(`]${p.name}`)));
    if (row.hasAttribute('data-tk-rp-who') !== it) row.toggleAttribute('data-tk-rp-who', it);
  }
}

// ------------------------------------------------------------------- the two views
// 1 = a player's: the recorder: what he saw (with keyboard controls the game's camera follows the turret, and so does the recorded one). 2 = the spectator's. Not the game's own one:
// that hangs on the replay's clock, it would stand still with it and crawl in slow motion. Its numbers are the game's ("FreeCamera", "SpectatorCamera"): units and seconds
const FLY = { speed: 10000, vertical: 0.9, push: 14000, brake: 4, stop: 0.35, look: (0.1 * Math.PI) / 180, steep: 1.5393804, softTurn: 0.1, softGo: 0.22 }; // (softTurn, softGo: the smooth camera, s each of its two steps takes; push: speeding up; brake: the other way round it's so much harder; stop: s until it stands; look: per pixel of the mouse)
const WAYS = { KeyW: [0, 1], KeyS: [0, -1], KeyD: [1, 1], KeyA: [1, -1], ControlLeft: [2, 1], ShiftLeft: [2, -1] }; // (0 = where it looks, 1 = to the right, 2 = up)
const PACES = [0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4]; // spectator flight
const RATES = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]; // playback
const held = new Set(); // (keys)
let timelineKey = ''; // T toggles the bar on release unless the wheel used it for playback speed.
let pace = PACES.includes(T && T.flying && T.flying.pace) ? T.flying.pace : 1, smooth = !!(T && T.flying && T.flying.smooth), wheel = 0, wheelFly = false;
let hudOff = false, eyes = 1, spot = null, seen = null, turn = null, turnEnd = 0, flewAt = 0, fresh = 0; // (fresh: frames to draw although it stands still; spot: the spectator's camera, spotAt; seen: the last one of the player's; turn: the mouse turns the view { x, y: what's not used yet, cx, cy: where it was last, way: how far, down: the button is held, from: way when it was pressed, locked: the window has the mouse, until Esc })
/** The spectator's camera standing there: p = x y z, r = pitch roll yaw, v = its speed (on, side, up), aim = where the mouse points (pitch, yaw); half, vHalf = the smooth camera's first step. */
function spotAt({ p, r }) {
  const x = Math.max(-FLY.steep, Math.min(FLY.steep, r[0]));
  return { p: [...p], r: [x, 0, r[2]], v: [0, 0, 0], aim: [x, r[2]], half: [x, r[2]], vHalf: [0, 0, 0] };
}
/** The smooth camera: `now` goes after `half`, that one after `to`: it neither starts nor stops with a jerk. near: so close that it's there. */
function soften(now, half, to, dt, time, near) {
  const k = 1 - Math.exp(-dt / time);
  to.forEach((x, i) => {
    half[i] += (x - half[i]) * k; now[i] += (half[i] - now[i]) * k;
    if (Math.abs(x - half[i]) < near && Math.abs(x - now[i]) < near) half[i] = now[i] = x;
  });
}
const keepFlying = () => say('flying', `${pace} ${smooth}`);
/** The next speed up or down from where it is (the slider may stand between two). */
function stepSpeed(by) {
  const to = by > 0 ? RATES.find((x) => x > speed + 1e-9) : [...RATES].reverse().find((x) => x < speed - 1e-9);
  if (to != null) setSpeed(to);
  hint(`Speed ${speed}x`);
}
function setPace(by) { pace = PACES[Math.max(0, Math.min(PACES.length - 1, PACES.indexOf(pace) + by))]; keepFlying(); hint(`Flight speed ${pace}x`); }
function setSmooth(on) {
  smooth = on; keepFlying();
  if (spot) { spot.aim = [spot.r[0], spot.r[2]]; spot.half = [...spot.aim]; spot.vHalf = [...spot.v]; }
}
/** Another view, another player. The bar stays as it is. From a kept picture: that one has the other camera, the game itself goes there. */
function setView(n, player, savedEye) {
  if ((n === eyes && player === who) || dead || !playing || (n === 2 && !seen && !savedEye)) return;
  const from = view ? view.f.t : null;
  const c = view && camAt(view.f.t);
  if (view && view.f.eye) seen = view.f.eye; else if (c && n === 2) seen = { p: c.slice(0, 3), r: c.slice(3) };
  if (n === 2) { if (eyes !== 2) spot = spotAt(savedEye || outside(seen)); } else spot = null;
  eyes = n;
  if (player !== who) { who = player; chase = null; chasing = !!player && tanks.has(player); const t = now(); if (t != null && tape.dot.length && !highSet) high = Math.min(1, Math.max(0, dotAt(t)[0])); }
  wheel = 0;
  if (n === 1) endTurn();
  seenAs();
  if (from != null) quietly(from); else { if (!jumping) cut(); fresh = Math.max(fresh, 1); }
}
/**
 * Whose view it is now (away(): from outside), told to the HUD: in another player's view his own bars and effect icons go (his tank has the plate others see then), the scope's look.
 * The spectator is nobody's view: what belongs to the recorder goes too, his supplies, overdrive, the buttons beside them (his wish 2026-12-09), his radar and the mark on his row
 * in Tab (data-tk-rp-spec, the style below), and his tank has the plate others see (plated()): "not see anything that belongs to the recorder, and have the recorder be treated
 * just like another player" (2026-12-10). The radar goes at once: its place is asked every frame (the client's anchor hook). NO rebuild of the HUD for it: any rebuild in a
 * replay shows the chat lines twice (seen 2026-12-10, a window resize does it too; cause open).
 * SINCE 2026-12-10 (his words: "any information related to the recorder should be gone while following a different player - eg my supplies, my overdrive and whatnot"):
 * another player's view the same, the mark on his Tab row too. radarAt() follows the player or the spectator's camera.
 */
const SPEC = ['aimDot', 'ownBars', 'effects', 'supplies', 'overdrive', 'sideButtons', 'emoteButton'];
let seeSet = false;
/*
 * Team chat is the recorder's team's (his words 2026-12-12: "if you spectate someone of the enemy team, you can't see your own team chat? the team chat of the
 * enemy team should not be made visible, ever"; the enemy's own team chat is never in a file: the server doesn't send it to him). Seen in his own view and behind
 * a teammate; not behind an enemy, not as the spectator. A line that comes while it isn't seen is left out where it would be drawn (hud.teamLine, patch
 * replayTeamChat); lines that are up when he goes there: the chat on the picture is made anew without them (window.__tkRpChat, the same patch; its last lines
 * come again, the team's left out). Back in a view that sees them: made anew once more, with them (the chat itself keeps every line).
 */
const teamSeen = () => eyes !== 2 && viewer() !== 'foe';
let teamUp = false, teamHid = false; // (a team line was drawn since the chat was last made; one was left out or taken away)
const chatAgain = () => { try { if (window.__tkRpChat) window.__tkRpChat(); } catch (e) { oops('chat', e); } };
function seenAs() {
  const H = window.__tkHud, d = document.documentElement, away = H.away();
  const l = away ? SPEC.slice() : [];
  // An older script without the recentering hook mustn't show the recorder's
  // radar over a different player's view.
  if (!SEE.radar || (away && !window.__tkRpRadar)) l.push('radar');
  if (SEE.hide[0]) l.push('chatHistory');
  H._away = l.length ? new Set(l) : null;
  if (d && d.toggleAttribute) { d.toggleAttribute('data-tk-rp-spec', away); d.toggleAttribute('data-tk-rp-nochat', SEE.hide[0]); }
  try { if (H.applyVisibility) { H.applyVisibility('aimDot'); H.applyVisibility('ownBars'); } if (window.__tkRpFade) window.__tkRpFade(); } catch (e) { oops('view', e); }
  fresh = Math.max(fresh, 2); // (standing still: drawn again with it)
  if (!teamSeen()) { if (teamUp) { teamUp = false; teamHid = true; chatAgain(); } } else if (teamHid) { teamHid = false; chatAgain(); }
}
/*
 * The box at the top left: rank, name, XP (his wish 2026-12-10: "while we're spectating the recorder ... show their player info at the top left, like in real battles ...
 * toggleable ... only for the recorder": others can keep their profile private). The game's own box reads the store's state of the player ('User(isUserPropertiesLoaded=' ...),
 * which nobody fills here (it said "Recruit 0 / 0": hidden, replay-window.js). New recordings have his numbers (kind 10, the recorder's recUser): put into that state
 * (fields by the names in its toString), his name and clan from the battle's list; shown (html[data-tk-rp-info]) in his own view with its switch (SEE.info[0]).
 */
const USER = { key: null, fn: null, f: null, put: '', was: null, shown: false };
/** His numbers at t: [XP, rank, the rank's lowest XP, highest XP, premium, normalized rank] (before the first: the first), null: not in the file. */
function userAt(t) {
  const M = tape.userMs, n = M ? M.length : 0;
  if (!n) return null;
  let lo = 0, hi = n - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (M[m] <= t) lo = m; else hi = m - 1; }
  return Array.from(tape.user.subarray(lo * 6, lo * 6 + 6));
}
function userState() {
  const H = window.__tkHud, st = H && H._store && H._store.bas_1;
  if (!st || typeof st !== 'object') return null;
  const is = (o) => !!o && typeof o === 'object' && typeof o.toString === 'function' && (o.toString === USER.fn
    || (/^function\s*\(\)\s*\{\s*return\s*"User\(isUserPropertiesLoaded="/.test(String(o.toString)) && (USER.fn = o.toString, USER.f = null, true)));
  let u = USER.key != null && is(st[USER.key]) ? st[USER.key] : null;
  if (!u) for (const k of Object.keys(st)) if (is(st[k])) { USER.key = k; u = st[k]; break; }
  if (u && !USER.f) { USER.f = {}; for (const m of String(u.toString).matchAll(/(?:\(|, )(\w+)="\+(?:[\w$]+\()?this\.([\w$]+)/g)) USER.f[m[1]] = m[2]; }
  return u;
}
/** Every frame: shown or not; his numbers into the state when they (or the state) changed. */
function putUser() {
  if (!(tape.userMs && tape.userMs.length) && !USER.shown) return; // (an older file: never)
  const t = now(), d = document.documentElement, on = !!(tape.userMs && tape.userMs.length) && SEE.info[0] && !window.__tkHud.away();
  if (d && d.toggleAttribute && on !== (d.hasAttribute ? d.hasAttribute('data-tk-rp-info') : USER.shown)) d.toggleAttribute('data-tk-rp-info', on);
  USER.shown = on;
  if (!on || t == null) return;
  const v = userAt(t), me = players().find((p) => p.me), u = userState(), f = USER.f;
  if (!v || !me || !u || !f) return;
  const key = `${v.join()} ${me.name} ${me.clan}`;
  if (key === USER.put && u === USER.was) return;
  const b = u[f.rankBounds];
  if (b && typeof b === 'object') {
    const nb = Object.assign(Object.create(Object.getPrototypeOf(b)), b), keys = Object.keys(nb).filter((k) => typeof nb[k] === 'number');
    if (keys.length === 2) { nb[keys[0]] = v[2]; nb[keys[1]] = v[3]; u[f.rankBounds] = nb; }
  }
  Object.assign(u, { [f.score]: v[0], [f.rank]: v[1], [f.hasPremium]: !!v[4], [f.normalizedRank]: v[5], [f.uid]: me.name, [f.clanTag]: me.clan || null });
  USER.put = key; USER.was = u;
}
/*
 * The FPS & ping box (his wish 2026-12-10: "the recorder's rank etc and ping and fps on the HUD should show only while you're in the F1 view of the recorder"). The game writes
 * both numbers straight into its two value fields (innerText + colour), once a second, here the replay window's own. New recordings have his (kind 11, recFps): written
 * over the game's at once (an observer on the box: before the picture is drawn), shown (html[data-tk-rp-fps], else hidden: replay-page.js HIDE) in his own view with
 * its switch (SEE.info[1]). Without the game's "Show FPS and ping" there's no box (as in his game).
 */
const FPS = { shown: false, box: null, seen: null, l: null, put: null };
/** His numbers at t: [FPS, ping, their colours] (before the first: the first), null: not in the file. */
function fpsAt(t) {
  const M = tape.fpsMs, n = M ? M.length : 0;
  if (!n) return null;
  let lo = 0, hi = n - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (M[m] <= t) lo = m; else hi = m - 1; }
  return Array.from(tape.fps.subarray(lo * 4, lo * 4 + 4));
}
const fpsColour = (c) => `rgb(${(c >> 16) & 255}, ${(c >> 8) & 255}, ${c & 255})`;
/** His numbers into the box's two fields where they aren't (also right after the game wrote its own). */
function fpsWrite() {
  const v = FPS.put, l = FPS.l;
  if (!v || !l) return;
  for (let i = 0; i < 2; i++) {
    const e = l[i];
    if (v[i] >= 0 && e.textContent !== String(v[i])) e.textContent = String(v[i]);
    if (v[i + 2] >= 0 && e.style && e.style.color !== fpsColour(v[i + 2])) e.style.color = fpsColour(v[i + 2]);
  }
}
/** Every frame: shown or not; the box's fields found again when the game made it anew. */
function putFps() {
  const has = !!(tape.fpsMs && tape.fpsMs.length);
  if (!has) return; // (an older file: never)
  const t = now(), d = document.documentElement, on = SEE.info[1] && !window.__tkHud.away();
  if (d && d.toggleAttribute && on !== (d.hasAttribute ? d.hasAttribute('data-tk-rp-fps') : FPS.shown)) d.toggleAttribute('data-tk-rp-fps', on);
  FPS.shown = on;
  if (!on || t == null || typeof document.querySelector !== 'function') return;
  const box = document.querySelector('.BattleHudFpsComponentStyle-container');
  if (box !== FPS.box) {
    if (FPS.seen) FPS.seen.disconnect();
    FPS.box = box; FPS.seen = null; FPS.l = null;
    if (box) {
      const l = box.querySelectorAll('.BattleHudFpsComponentStyle-value');
      if (l.length === 2) {
        FPS.l = [l[0], l[1]];
        if (typeof MutationObserver === 'function') { FPS.seen = new MutationObserver(() => { try { fpsWrite(); } catch (e) { oops('fps', e); } }); FPS.seen.observe(box, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['style'] }); }
      }
    }
  }
  FPS.put = fpsAt(t);
  fpsWrite();
}
/**
 * The radar's middle (patch replayRadar), the game's own radar turned by the camera as always: in another player's view his tank (where it was drawn last), the
 * spectator's camera, on the ground: as high as the tank nearest to it (a mark says "above" / "below" past 480 units, from up there all would say "below").
 * null: the game's (the recorder's tank). Asked a few times a frame: kept for the frame.
 */
let radarMemo = { key: '', m: null }, radarVec = null;
function radarMid() {
  // (paused, the frame's time stands: another view, the spectator flying, count too)
  const key = `${frameAt} ${eyes} ${who} ${chasing} ${spot ? spot.p.join() : ''}`;
  if (radarMemo.key === key) return radarMemo.m;
  let m = null;
  if (other()) { const s = tanks.get(who); if (s) m = { p: s.at, id: who }; } else if (eyes === 2 && spot) {
    const t = now();
    let z = spot.p[2], best = Infinity;
    for (const s of tanks.values()) {
      const d = Math.hypot(s.at[0] - spot.p[0], s.at[1] - spot.p[1]);
      if (t != null && Math.abs(t - s.t) < 1000 && d < best) { best = d; z = s.at[2]; }
    }
    m = { p: [spot.p[0], spot.p[1], z], id: null };
  }
  radarMemo = { key, m };
  return m;
}
/** -> the middle for the game (a vector of its own, the same kind). With a tank (asked for its mark): the one in the middle gets one out of reach, so no mark. */
function radarAt(v, tank, own) {
  const V = window.__tkVec;
  if (!V || !v || typeof v !== 'object') return v;
  const m = radarMid(), mid = tank !== undefined && (m ? m.id != null && !!tank && idOf(tank.tkId) === m.id : !!own && tank === own);
  if (!m && !mid) return v;
  if (!radarVec || Object.getPrototypeOf(radarVec) !== Object.getPrototypeOf(v)) radarVec = Object.assign(Object.create(Object.getPrototypeOf(v)), v);
  const p = mid ? [1e9, 1e9, 0] : m.p;
  for (let i = 0; i < 3; i++) radarVec[V[i]] = p[i];
  return radarVec;
}
/** The spectator starts where the player looked; from inside his turret (Shaft's scope) behind and above his tank instead, as the camera usually is (seen in his recordings). */
function outside(s) {
  if (!s || !own || Math.hypot(s.p[0] - own[0], s.p[1] - own[1], s.p[2] - own[2]) > 400) return s;
  const [x, y] = turnZ(0, -1100, s.r[2]);
  return { p: [own[0] + x, own[1] + y, own[2] + 1500], r: [-0.6, 0, s.r[2]] };
}
/** The spectator's view (2), back to the followed player's (1); from that one: the recorder's. */
function setEyes(n) { auto = null; watchRun.changes = []; watchRun.camera = null; setView(n, n === 1 && eyes === 1 ? null : who); }
/** A jump the player didn't ask for: without the bar. */
function quietly(to) { const q = !jumping || !!refill; if (q) hush = true; jump(to, true); if (q && jumping) hush = true; } // (again after it: leaving the making of older pictures (leave) took it away)
/** Every frame, before the game's: the spectator's camera goes on, by the real clock. */
function fly() {
  const r = real.now(), dt = Math.min(0.1, (r - flewAt) / 1000);
  flewAt = r;
  if (!seeSet) { seeSet = true; if (SEE.hide[0] || !SEE.radar) { try { seenAs(); } catch (e) { oops('view', e); } } }
  try { tabMark(); } catch (e) { oops('tab', e); }
  try { putUser(); } catch (e) { oops('user', e); }
  try { putFps(); } catch (e) { oops('fps', e); }
  if (turn && jumping && !hush) turn.x = turn.y = 0;
  if (jumping || running) return;
  if (watchRun.camera) {
    if ((spot && (turn || [...held].some(k => WAYS[k]))) || (who && (held.has('KeyQ') || held.has('KeyE')))) watchRun.camera = null;
    else applyCamera(here());
  }
  // (V: the kept pictures have the HUD as it was)
  const off = !!window.__tkHud._allHidden;
  if (off !== hudOff) { hudOff = off; fresh = 3; if (view) { quietly(view.f.t); return; } cut(); }
  let moves = fresh > 0;
  if (fresh) fresh--;
  if (spot && dt > 0) {
    const want = [0, 0, 0], s = spot;
    for (const k of held) if (WAYS[k]) want[WAYS[k][0]] += WAYS[k][1];
    const turns = turn && (turn.x || turn.y), goes = want.some(Boolean);
    if (view) { if (goes || turns) quietly(view.f.t); return; } // (a kept picture can't be looked at from elsewhere)
    if (turns) {
      s.aim[1] -= turn.x * FLY.look;
      s.aim[0] = Math.max(-FLY.steep, Math.min(FLY.steep, s.aim[0] - turn.y * FLY.look));
      turn.x = turn.y = 0;
    }
    const face = [s.r[0], s.r[2]];
    if (smooth) soften(face, s.half, s.aim, dt, FLY.softTurn, 1e-5); else face.splice(0, 2, ...s.aim);
    const faces = face[0] !== s.r[0] || face[1] !== s.r[2];
    [s.r[0], s.r[2]] = face;
    const top = FLY.speed * pace, n = Math.hypot(want[0], want[1]) || 1;
    const to = [(want[0] / n) * top, (want[1] / n) * top, want[2] * top];
    const push = FLY.push * pace;
    if (smooth) soften(s.v, s.vHalf, to, dt, FLY.softGo, 1);
    else s.v = s.v.map((v, i) => {
      const d = to[i] - v, most = !to[i] ? Math.max(push, top / FLY.stop) : d * v < 0 ? push * FLY.brake : push;
      return Math.abs(d) <= most * dt ? to[i] : v + Math.sign(d) * most * dt;
    });
    const [on, side, up] = s.v.map((v) => v * dt), flat = Math.cos(s.r[0]), sin = Math.sin(s.r[2]), cos = Math.cos(s.r[2]);
    s.p[0] += -sin * flat * on + cos * side;
    s.p[1] += cos * flat * on + sin * side;
    // Scale only Ctrl / Shift travel so flying forward still follows the camera's aim.
    s.p[2] += Math.sin(s.r[0]) * on + up * FLY.vertical;
    moves = moves || faces || s.v.some(Boolean);
  }
  // (Q / E: the camera behind another player higher / lower, as the game's keys do for the own tank; his wish 2026-12-09)
  if (!spot && who && dt > 0) {
    const by = (held.has('KeyQ') ? 1 : 0) - (held.has('KeyE') ? 1 : 0), to = Math.min(1, Math.max(0, high + by * CHASE.rise * dt));
    if (to !== high) {
      if (view) { quietly(view.f.t); return; } // (a kept picture can't be looked at from elsewhere)
      high = to; highSet = true; moves = true;
      if (!rate && chase) chase.to = wanted(chase.at.map((x) => x[0]), chase.yaw).map((x) => [x, 0]); // (paused: no time goes by in which it would get there)
    }
  }
  // (it stands still: the game draws again, what's kept was seen from elsewhere. A hair of time goes by: it divides by it)
  if (!moves || view || rate) return;
  if (film.length) cut();
  look = true;
  vBase += 0.001;
}
// the mouse is held by the window while he looks around, else it would stop at the screen's edge. Only here: the game's own way to it goes nowhere, and it hears nothing of this one
const lockMouse = window.Element && window.Element.prototype.requestPointerLock;
if (lockMouse) window.Element.prototype.requestPointerLock = function () { return Promise.resolve(); };
for (const k of ['pointerlockchange', 'pointerlockerror']) window.addEventListener(k, (e) => { e.stopImmediatePropagation(); lockTold(k === 'pointerlockerror'); }, true);
/** The window has the mouse, lost it or didn't get it (then it only turns while the button is held). */
function lockTold(failed) {
  if (!turn || !turn.locked) return;
  if (document.pointerLockElement) { if (!toldEsc) { toldEsc = true; hint('Esc to stop looking around'); } return; }
  if (failed && turn.down) { turn.locked = false; turn.failed = true; tellEsc(); } else endTurn();
}
function endTurn() {
  if (!turn) return;
  if (turn.way > 4) turnEnd = real.now();
  if (turn.down && turn.way - turn.from > 4) pressed = false; // (letting go is no click)
  turn = null;
  if (lockMouse && document.pointerLockElement) document.exitPointerLock();
  tellEsc();
}
/** The window takes the mouse: it turns the view until Esc. */
function takeMouse() { turn.locked = true; inside = false; tellEsc(); const p = lockMouse.call(document.documentElement); if (p && p.catch) p.catch(() => {}); }
/** Tab while looking around: the mouse is free for its rows meanwhile. */
let tabTook = false;
function tabKey(down) {
  if (down) { if (turn && turn.locked) { endTurn(); tabTook = true; } return; }
  if (tabTook && !scoreMenu && spot && !turn && lockMouse) { turn = { down: false, from: 0, x: 0, y: 0, cx: 0, cy: 0, way: 0, locked: false }; takeMouse(); }
  tabTook = false;
}
window.addEventListener('blur', () => { closeScoreMenu(); cancelDrag(); finishSkip(); tabTook = false; timelineKey = ''; held.clear(); endTurn(); });
// (another size: the game's picture is empty until it draws again, the kept ones don't fit. The client lays its HUD out again a moment later, by the replay's clock: standing still, that never comes)
let sized = 0;
window.addEventListener('resize', () => {
  closeScoreMenu();
  const n = ++sized;
  if (!playing || dead) return;
  if (view) quietly(view.f.t); else if (!jumping) cut();
  fresh = 3;
  real.timeout(() => { if (n !== sized || dead || rate || jumping) return; fresh = 3; try { if (window.__tkHud.requestRebuild) window.__tkHud.requestRebuild(); } catch (e) { oops('size', e); } }, 200);
});

// ------------------------------------------------------------------- the window: nothing in the game can be clicked or pressed (but Tab), a text over it
const KEYS = ['keydown', 'keyup', 'keypress'];
const MOUSE = ['mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'wheel', 'pointerdown', 'pointerup', 'pointercancel', 'mousemove', 'pointermove', 'touchstart', 'touchmove', 'touchend'];
for (const k of [...KEYS, ...MOUSE]) {
  window.addEventListener(k, (e) => {
    if (music && music.owns(e)) return;
    if (KEYS.includes(k) && e.code === 'Tab') { tabKey(k === 'keydown'); return; }
    let own_ = false; // (the browser may do its part: the players' search field and list)
    try {
      if (k === 'keydown') key(e);
      else if (k === 'keyup') {
        held.delete(e.code);
        if (skipHold && skipHold.key === e.code) finishSkip();
        if (e.code === 'KeyT') {
          const tap = timelineKey === 'tap';
          timelineKey = '';
          if (tap) toggleBar();
        }
      } else if (!KEYS.includes(k)) own_ = mouse(k, e);
    } catch (err) { oops('bar', err); }
    e.stopImmediatePropagation();
    if (e.cancelable && own_ !== true) e.preventDefault();
  }, { capture: true, passive: false });
}
const VIEWS = { F1: 1, F2: 2 }, ESC_MS = 3000;
// A tap seeks immediately. During key repeat move the timeline every 5 s increment, but rebuild
// only for the final target. Also finish if a keyup is lost (e.g. focus moved into a search box).
function repeatSkip(key) {
  const to = (skipHold ? skipHold.to : here()) + (key === 'ArrowLeft' ? -5000 : 5000);
  const request = skipHold = { key, to: Math.min(tape.end, Math.max(tape.from, to)) };
  if (!jumping) { tick(); sound(); }
  real.timeout(() => { if (skipHold === request) finishSkip(); }, 180);
}
function finishSkip() {
  if (!skipHold) return;
  const to = skipHold.to;
  skipHold = null;
  jump(to);
}
const KEY = { Space: toggle, ArrowLeft: () => jump(here() - 5000), ArrowRight: () => jump(here() + 5000), Comma: () => nudge(-1000 / 60), Period: () => nudge(1000 / 60), ArrowUp: () => markJump(-1), ArrowDown: () => markJump(1), Backspace: () => toCue() };
function key(e) {
  if (scoreMenu) { closeScoreMenu(); if (e.code === 'Escape') return; }
  if (e.code === 'Escape') {
    const mine = escMine;
    endTurn();
    if (shelf && shelf.small()) { shelf.esc(false); wake(); return; }
    if (menu) { openMenu(''); wake(); }
    else if (nextUp && nextUp.run) quietNext();
    else if (shelf && shelf.isOpen()) shelf.setOpen(false);
    if (!mine && !e.repeat && playing && !dead) hint('Esc again to close the replay', ESC_MS, true); // (replay-window.js counts them)
    return;
  }
  if (VIEWS[e.code]) { if (!e.repeat) setEyes(VIEWS[e.code]); return; } // (without the bar)
  if (e.code === 'F4') { if (!e.repeat && !e.altKey && playing && !dead) { const on = !auto; setAuto(on); hint(`Auto switch ${on ? 'on' : 'off'}`); } return; }
  if (e.code === 'F6' || e.code === 'F7') { next_(e.code === 'F6' ? -1 : 1); return; }
  if (e.code === 'F8' && bar?.tab && playing && !dead && !e.repeat && !e.altKey && !e.ctrlKey && !e.metaKey) {
    endTurn();
    wake();
    if (menu === 'see' && bar.see.classList.contains('show-tab')) openMenu('');
    else { displayPage(true); openMenu('see'); }
    return;
  }
  if (e.code === 'F3') { if (spot && !e.repeat) { setSmooth(!smooth); hint(`Smooth camera ${smooth ? 'on' : 'off'}`); } return; }
  if (e.code === 'KeyT') {
    if (!e.repeat && !e.altKey && !e.metaKey && (!e.ctrlKey || (spot && held.has('ControlLeft')))) timelineKey = 'tap';
    return;
  }
  if (e.code === 'KeyR') { if (!e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && shelf) { shelf.toggle(); if (playing) wake(); } return; }
  if (/Enter$/.test(e.code) && nextUp && !e.repeat) { goNext(); return; }
  if (WAYS[e.code] || e.code === 'KeyQ' || e.code === 'KeyE') { if (!e.metaKey) held.add(e.code); return; }
  if (!KEY[e.code] || (e.ctrlKey && !(spot && held.has('ControlLeft'))) || e.altKey || e.metaKey || (e.repeat && e.code === 'Space')) return;
  if (e.repeat && (e.code === 'ArrowLeft' || e.code === 'ArrowRight') && playing && !dead) repeatSkip(e.code);
  else { finishSkip(); KEY[e.code](); }
  wake();
}

/** A key for the players' search field (the F keys and Esc aren't)? Enter: the first one found. */
function typed(e) {
  if (shelf?.configuring() && e.code !== 'Escape') return true;
  if (shelf && shelf.typing()) { if (e.type === 'keydown') wake(); return shelf.typedKey(e); }
  if (!bar || menu !== 'players' || bar.root.activeElement !== bar.search || e.code === 'Escape' || /^F\d/.test(e.code)) return false;
  if (e.type === 'keydown') wake();
  if (e.code === 'Tab') { e.preventDefault(); return true; }
  if (e.type === 'keydown' && /Enter$/.test(e.code)) { const p = bar.found[0]; if (p) { follow(p); openMenu(''); } }
  return true;
}

// Playback on the left. Display, highlights, camera, players, manager and hide on the right.
const CSS = `:host { position: fixed; z-index: 2147483647; left: 0; right: 0; bottom: 0; font: 500 13px Rubik, sans-serif; color: #e8f2f8; opacity: 0; visibility: hidden; transform: translateY(10px); transition: opacity .2s, transform .2s, visibility 0s .2s; pointer-events: none; user-select: none }
:host([on]) { opacity: 1; visibility: visible; transform: none; transition: opacity .2s, transform .2s; }
/* (the bar's width: 860 px, in a bigger window it grows with it (his wish 2026-12-10: a longer timeline), up to 1700 px; a narrow one: 16 px from each edge) */
:host { container-type: inline-size; --room: 100vw; --w: clamp(min(860px, var(--room) - 32px), calc(var(--room) * .84), 1800px) } /* (--room: the window's width left of the manager's panel, roomStep()) */
.bar, .menu, .next { ${replayPanelStyle()} }
.bar, .menu { pointer-events: auto }
.bar { position: relative; display: flex; align-items: center; gap: 10px; margin: 0 auto 16px; width: var(--w); box-sizing: border-box; height: 52px; padding: 0 12px 0 9px; border-radius: 26px }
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
.line b { position: absolute; z-index: 1; top: 9px; width: 14px; height: 14px; margin-left: -7px; border-radius: 50%; background: #fff; box-shadow: 0 1px 5px rgba(0,0,0,.5); transform: scale(.7); transition: transform .12s }
.line:hover i, .line.held i { top: 13px; height: 6px } .line:hover b, .line.held b { transform: none }
/* (the marker: where he clicked last, a red line with a head on top as in a video editor (his picture 2026-12-10, DaVinci Resolve's); it stays there, Backspace = back to it) */
.line q { position: absolute; top: 3px; height: 24px; width: 2px; margin-left: -1px; border-radius: 1px; background: #ff4436; box-shadow: 0 0 0 1px rgba(6,20,31,.35); pointer-events: none; display: none }
.line q::before { content: ''; position: absolute; left: -5px; top: -3px; width: 12px; height: 10px; border-radius: 2px 2px 0 0; background: #ff4436; clip-path: polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%) }
.line q.on { display: block } .line q::after { content: none } /* (a q draws a quotation mark after itself: it looked like "1x" under the bar, his picture) */
/* The time under the mouse sits just above the timeline. */
.line s { position: absolute; z-index: 2; bottom: calc(100% - 3px); padding: 4px 9px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 12px; letter-spacing: .02em; font-variant-numeric: tabular-nums; white-space: nowrap; color: #fff; background: rgb(14,34,48); border: 1px solid rgba(160,205,235,.24); box-shadow: 0 6px 18px rgba(0,0,0,.5); transform: translate(-50%, 3px); pointer-events: none; opacity: 0; transition: opacity .12s, transform .12s }
.line s::after { content: ''; position: absolute; left: 50%; bottom: -5px; width: 8px; height: 8px; margin-left: -5px; background: inherit; border: solid rgba(160,205,235,.24); border-width: 0 1px 1px 0; transform: rotate(45deg) }
.line s.on { opacity: 1; transform: translate(-50%, 0) }
/* (the highlights on the line: the watched player's a small upright bar, flags a flag in the colour of the team that did it, the gold box a diamond, the round's end a line through it) */
.line p { position: absolute; inset: 0; margin: 0; pointer-events: none }
.line a { position: absolute; top: 10px; width: 3px; height: 12px; margin-left: -1.5px; border-radius: 2px; background: var(--c); box-shadow: 0 0 0 1px rgba(6,20,31,.6); transition: transform .12s }
.line a.bm { top: 3px; width: 10px; height: 14px; margin-left: -5px; border-radius: 1px; transform-origin: bottom; }
.line a.bm, [data-do=mark] b.bm::before { clip-path: polygon(0 0,100% 0,100% 100%,50% 75%,0 100%) }
.line a.f { top: 8px; width: 7px; height: 14px; margin-left: -1px; border-radius: 0; background: none; box-shadow: none; transform-origin: 1px 100% }
.line a.f::before { content: ''; position: absolute; left: 0; top: 0; width: 2px; height: 100%; border-radius: 1px; background: var(--c) }
.line a.f::after { content: ''; position: absolute; left: 2px; top: 0; width: 6px; height: 7px; background: var(--c); clip-path: polygon(0 0, 100% 50%, 0 100%) }
.line a.g { top: 12.5px; width: 7px; height: 7px; margin-left: -3.5px; border-radius: 1.5px; transform: rotate(45deg) }
/* (the round's end: a small chequered flag, his wish 2026-12-10; teams full: a triangle up, no longer full: down) */
.line a.r { top: 7px; width: 11px; height: 15px; margin-left: -1px; border-radius: 0; background: none; box-shadow: none; transform-origin: 1px 100% }
.line a.r::before, [data-do=mark] b.r::before { content: ''; position: absolute; left: 0; top: 0; width: 2px; height: 100%; border-radius: 1px; background: #e8f2f8 }
.line a.r::after, [data-do=mark] b.r::after { content: ''; position: absolute; left: 2px; top: 0; width: 9px; height: 6px; background: repeating-conic-gradient(#f4f8fa 0 25%, #14202a 0 50%) 0 0 / 6px 6px; box-shadow: 0 0 0 .5px rgba(6,20,31,.6) }
.line a.u, .line a.d { top: 12px; width: 9px; height: 8px; margin-left: -4.5px; border-radius: 0; box-shadow: none; clip-path: polygon(50% 0, 100% 100%, 0 100%) } .line a.d { clip-path: polygon(0 0, 100% 0, 50% 100%) }
.line a.near { transform: scale(1.45) } .line a.g.near { transform: rotate(45deg) scale(1.45) }
/* (zoomed in: a scroll bar under the timeline; its thumb is what the timeline shows, moved = along, its ends pulled = wider / narrower) */
.zoom { position: absolute; left: 0; right: 0; top: 25px; height: 10px; display: none; cursor: default }
.zoom.on { display: block }
.zoom::before { content: ''; position: absolute; left: 0; right: 0; top: 4px; height: 3px; border-radius: 2px; background: rgba(160,205,235,.14) }
.zoom span { position: absolute; top: 2px; height: 7px; border-radius: 4px; background: rgba(160,205,235,.45); cursor: grab; transition: background .15s }
.zoom span:hover, .zoom.held span { background: rgba(214,234,246,.85) } .zoom.held span { cursor: grabbing }
.zoom u { position: absolute; top: -3px; bottom: -3px; width: 8px; cursor: ew-resize } .zoom u.l { left: -4px } .zoom u.r { right: -4px }
.zoom em { position: absolute; z-index: 1; top: 1px; width: 2px; height: 9px; margin-left: -1px; border-radius: 1px; background: #ff4436; pointer-events: none; display: none } .zoom em.on { display: block } /* (the marker in all of the battle; .here: where it is) */
.zoom em.here { width: 4px; height: 4px; top: 3.5px; margin-left: -2px; border-radius: 50%; background: #fff }
[data-do=cam], [data-do=players], [data-do=set], [data-do=marks] { width: 32px; height: 32px; margin-left: -4px; border-radius: 50% }
[data-do=cam] svg, [data-do=players] svg, [data-do=set] svg, [data-do=marks] svg { width: 18px; height: 18px }
[data-do=menu] { gap: 4px; min-width: 32px; box-sizing: border-box; height: 32px; padding: 0 7px; border-radius: 16px; font-variant-numeric: tabular-nums } /* (the playback menu's cog, narrower than the speed button was (his words); the speed beside it only when it isn't 1x) */
[data-do=menu] span:empty { display: none }
/* Keep the shortcuts clear of the centred radar and timeline previews. */
[data-do=shelf], [data-do=hide] { width: 50px; height: 32px; margin-left: -4px; gap: 5px; border-radius: 16px }
.bar kbd { display: grid; place-items: center; width: 17px; height: 17px; border-radius: 5px; color: #dcebf4;
  background: rgba(165,206,235,.12); box-shadow: inset 0 0 0 1px rgba(183,220,245,.2), 0 1px 2px #0003; line-height: 1; font-family: inherit; font-size: 11px; font-weight: 600 }
[data-do]:hover > kbd { background: #dcebf4; color: #0e2230 }
[data-do=shelf] svg { width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round }
[data-do=shelf].on { color: #fff; background: rgba(160,205,235,.15) }
/* (the playback menu's switches under the speed: Autoplay, Repeat, Shuffle; Shuffle pale without Autoplay) */
.pms { margin-top: 12px; padding-top: 6px; border-top: 1px solid rgba(160,205,235,.14) }
[data-do=pm] { justify-content: space-between; height: 34px; padding: 0 4px 0 6px; border-radius: 9px; color: #dcebf4 } [data-do=pm]:active { transform: none } [data-do=pm].no { opacity: .35 }
/* (Autoplay at the end: the next one above the bar's right end, a ring running down 5 s; Cancel = it stays as a quiet button) */
.next { position: absolute; right: 0; bottom: 62px; display: none; align-items: stretch; gap: 6px; padding: 6px; border-radius: 14px }
.next.on { display: flex }
[data-do=next] { gap: 10px; justify-content: flex-start; padding: 4px 10px 4px 4px; border-radius: 10px; color: #e8f2f8; max-width: 300px }
[data-do=next] .np { position: relative; flex: none; width: 96px; aspect-ratio: 16 / 9; border-radius: 7px; overflow: hidden; background: linear-gradient(135deg, #15394e, #0a1f2c) }
[data-do=next] img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover }
[data-do=next] .nt { display: flex; flex-direction: column; gap: 2px; min-width: 0 } [data-do=next] .nt span { font-size: 10px; font-weight: 700; letter-spacing: .09em; color: #76ff33 } [data-do=next] .nt i { font-style: normal; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
[data-do=next] .ring { flex: none; width: 30px; height: 30px; align-self: center; transform: rotate(-90deg) } .ring circle { fill: none; stroke-width: 3 } .ring .bg { stroke: rgba(160,205,235,.18) } .ring .run { stroke: #76ff33; stroke-dasharray: 81.68; stroke-linecap: round }
.next.quiet .ring { display: none }
[data-do=nextx] { padding: 0 12px; border-radius: 10px; font-size: 12px; color: #9fc3da } .next.quiet [data-do=nextx] { display: none }
[data-do=menu] svg { width: 18px; height: 18px }
[data-do=menu] svg, [data-do=cam] svg, [data-do=players] svg, [data-do=set] svg, [data-do=marks] svg, [data-do=hide] svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round }
[data-do=hide] { position: relative; background: rgba(160,205,235,.07) }
[data-do=hide] svg { transition: transform .15s }
[data-do=hide]:hover svg { transform: translateY(2px) }
[data-do=menu] span { min-width: 34px; text-align: center }
[data-do=menu].on, [data-do=cam].on, [data-do=players].on, [data-do=set].on, [data-do=marks].on { color: #fff; background: rgba(160,205,235,.15) } [data-do=menu].other, [data-do=cam].other, [data-do=players].other, [data-do=set].other, [data-do=marks].other { color: #76ff33 }
/* Centre each menu above its button and keep it within the room left by the manager. */
.menu { position: absolute; bottom: 62px; width: 264px; box-sizing: border-box; padding: 14px 16px; border-radius: 16px; opacity: 0; visibility: hidden; transform: translateY(6px); transition: opacity .15s, transform .15s, visibility 0s .15s }
.menu.on { opacity: 1; visibility: visible; transform: none; transition: opacity .15s, transform .15s }
/* (the speed's is on the left, beside play: 9 + 36 + 10 + 32 + 10 + 78 / 2 - 264 / 2) */
.menu.speed { left: 4px }
.menu.volume { left: 68px; width: 208px; padding: 10px 16px 6px }
.volume-row { display: flex; align-items: center; gap: 7px; color: #dcebf4 }
.volume-row span { flex: 1 }
.volume-row b { font-weight: 500; font-variant-numeric: tabular-nums }
[data-do=volume], [data-do=mute] { width: 32px; height: 32px; margin-left: -4px; border-radius: 50% }
[data-do=volume] svg, [data-do=mute] svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.4; stroke-linecap: round; stroke-linejoin: round }
.quiet-audio .a, [data-do=volume]:not(.quiet-audio) .b, [data-do=mute]:not(.quiet-audio) .b { display: none }
.now { text-align: center; font-size: 18px; font-variant-numeric: tabular-nums }
.ends span { flex: 1; text-align: center } .ends span:first-child { text-align: left } .ends span:last-child { text-align: right }
.ends { display: flex; margin: -4px 0 12px; font-size: 11px; color: #8fb2c6 }
.slide::before { content: ''; position: absolute; left: 50%; top: 10px; width: 2px; height: 12px; margin-left: -1px; border-radius: 1px; background: rgba(160,205,235,.35) }
.speeds { display: flex; gap: 6px }
[data-do=speed] { flex: 1; height: 28px; border-radius: 8px; font-size: 12px; background: rgba(160,205,235,.08) }
[data-do=speed].on { color: #06141f; background: #76ff33 }
.menu.views { right: 72px; width: 212px; padding: 8px }
[data-do=view] { justify-content: space-between; height: 36px; padding: 0 8px 0 12px; border-radius: 10px }
[data-do=view].on { color: #76ff33 }
[data-do=view] u, [data-do=smooth] u, [data-do=auto] u { text-decoration: none; min-width: 28px; box-sizing: border-box; padding: 2px 6px; border-radius: 6px; text-align: center; font-size: 11px; color: #c9dfec; background: rgba(160,205,235,.14) }
[data-do=smooth], [data-do=auto] { height: 36px; margin-top: 5px; padding: 0 8px 0 12px; border-radius: 10px; gap: 10px; position: relative }
[data-do=smooth]::before, [data-do=auto]::before { content: ''; position: absolute; left: 12px; right: 8px; top: -3px; height: 1px; background: rgba(160,205,235,.14) }
[data-do=smooth] span, [data-do=auto] span { flex: 1 }
.menu em { width: 26px; height: 14px; border-radius: 7px; background: rgba(160,205,235,.22); position: relative; transition: background .15s }
.menu em::after { content: ''; position: absolute; left: 2px; top: 2px; width: 10px; height: 10px; border-radius: 50%; background: #fff; transition: transform .15s }
.menu .on em { background: #4fce2c } .menu .on em::after { transform: translateX(12px) }
.how { padding: 6px 12px 4px; font-size: 11px; line-height: 1.55; color: #8fb2c6 } .menu.speed .how { padding: 10px 0 0; text-align: center }
.menu.players { right: 20px; width: 240px; padding: 8px }
.menu.marks { right: 70px; width: 292px; padding: 8px }
.whose { display: flex; gap: 8px; align-items: baseline; padding: 4px 8px 8px 12px; font-weight: 600; font-size: 10px; letter-spacing: .09em; text-transform: uppercase; color: #8fb2c6 }
.whose span { flex: 1 } .whose i { font-style: normal; font-size: 12px; letter-spacing: 0; text-transform: none; color: #dcebf4; overflow: hidden; text-overflow: ellipsis; white-space: pre; max-width: 150px }
[data-do=mark], [data-do=snap] { justify-content: flex-start; gap: 10px; height: 32px; padding: 0 8px 0 12px; border-radius: 9px; color: #dcebf4 }
[data-do=mark]:active, [data-do=snap]:active { transform: none } [data-do=mark] span, [data-do=snap] span { flex: 1; white-space: nowrap } [data-do=mark] em, [data-do=snap] em { flex: none }
[data-do=mark] u { text-decoration: none; font-size: 11px; color: #8fb2c6; font-variant-numeric: tabular-nums }
.menu.marks .every { margin-top: 7px; position: relative } .menu.marks .every::before { content: ''; position: absolute; left: 12px; right: 8px; top: -4px; height: 1px; background: rgba(160,205,235,.14) }
[data-do=snap] svg { flex: none; width: 12px; height: 12px; margin: 0 -1px; fill: none; stroke: #9fc3da; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round }
[data-do=mark].gone { display: none }
/* (the sample: as on the line, a little bigger) */
[data-do=mark] b { position: relative; flex: none; width: 10px; height: 14px }
[data-do=mark] b::before { content: ''; position: absolute; left: 3.5px; top: 1px; width: 3px; height: 12px; border-radius: 2px; background: var(--c) }
[data-do=mark] b.bm::before { left: .5px; width: 9px; border-radius: 1px }
[data-do=mark] b.f::before { left: 1px; top: 0; width: 2px; height: 14px; border-radius: 1px } [data-do=mark] b.f::after { content: ''; position: absolute; left: 3px; top: 0; width: 7px; height: 8px; background: var(--c); clip-path: polygon(0 0, 100% 50%, 0 100%) }
[data-do=mark] b.g::before { left: 1.5px; top: 3px; width: 7px; height: 7px; border-radius: 1.5px; transform: rotate(45deg) }
[data-do=mark] b.r::before { left: 0; top: 0; height: 14px; border-radius: 1px }
[data-do=mark] b.u::before, [data-do=mark] b.d::before { left: .5px; top: 3px; width: 9px; height: 8px; border-radius: 0; clip-path: polygon(50% 0, 100% 100%, 0 100%) } [data-do=mark] b.d::before { clip-path: polygon(0 0, 100% 0, 50% 100%) }
.menu.marks .keys { margin-top: 5px; padding-top: 8px; border-top: 1px solid rgba(160,205,235,.14) } .menu.marks .keys.zoomkey { margin-top: 0; padding-top: 4px; border: 0 }
/* One group for team-dependent settings, one for the entire replay. */
.menu.see { right: 60px; width: 388px; padding: 12px; max-height: calc(100vh - 120px); overflow: auto; scrollbar-width: thin }
.see-pages { display: flex; padding: 3px; margin-bottom: 12px; border-radius: 10px; background: rgba(0,0,0,.26) }
.see-pages [data-do] { flex: 1; height: 30px; border-radius: 7px; font-weight: 600; gap: 8px }
.see-pages u { text-decoration: none; font-size: 10px; padding: 2px 4px; background: rgba(160,205,235,.14); border-radius: 4px }
.see-pages [aria-pressed=true] { color: white; background: rgba(160,205,235,.16) }
.see:not(.show-tab) .tab-settings, .see.show-tab .display-settings { display: none }
.tab-settings .more { padding: 0; border: 0; grid-template-columns: repeat(2, minmax(0,1fr)) }
.tab-settings .more [data-do] { font-size: 12px; gap: 4px; padding: 0 9px }
.tab-settings .result-sync { margin-top: 10px; padding-top: 10px; border-top: 1px solid rgba(160,205,235,.14) }
.result-sync [data-k=sync] { grid-column: 1 / -1 }
.result-settings .tab-note { margin-bottom: 6px; color: #dcebf4; font-weight: 600 }
@container (max-width: 380px) { .tab-settings .more { grid-template-columns: 1fr } }
.tab-settings em { flex-shrink: 0 }
.tab-note { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 10px 4px 0; color: #a7bed0; font-size: 12px }
.tab-note [data-do] { padding: 5px 8px; border-radius: 6px; color: #76ff33 }
.tab-note [aria-disabled=true] { opacity: .5; cursor: default; color: inherit; background: none }
.grid { display: grid; grid-template-columns: 1fr 88px 88px; align-items: center; --ours: #7db4ff; --theirs: #ff8873 }
.see.red .grid { --ours: #ff8873; --theirs: #7db4ff }
.grid b { padding-bottom: 10px; font-weight: 600; font-size: 10px; letter-spacing: .07em; text-transform: uppercase; text-align: center; color: var(--ours) }
.grid b:first-child { text-align: left; padding-left: 8px; color: #dcebf4 }
.grid b:last-of-type { color: var(--theirs) }
.grid span, [data-do=see] { height: 40px; box-sizing: border-box; border-top: 1px solid rgba(160,205,235,.1) }
.grid span { display: flex; align-items: center; gap: 10px; padding-left: 8px; white-space: nowrap }
/* (what a row is about: the bar as it is over a tank, an eye) */
.grid span i { flex: none; width: 18px; height: 5px; border-radius: 3px; background: linear-gradient(90deg, #e8f2f8 62%, rgba(160,205,235,.25) 62%) } .grid span i.gun { background: linear-gradient(90deg, #ffdd2c 62%, rgba(160,205,235,.25) 62%) }
.grid span svg { flex: none; width: 18px; height: 18px; fill: none; stroke: #9fc3da; stroke-width: 1.3; stroke-linecap: round; stroke-linejoin: round }
[data-do=see]:hover { background: none } [data-do=see]:active { transform: none }
[data-do=see] em { width: 30px; height: 16px; border-radius: 8px; transition: background .15s, box-shadow .15s } [data-do=see] em::after { width: 12px; height: 12px } .menu [data-do=see].on em::after { transform: translateX(14px) }
[data-do=see]:hover em { box-shadow: 0 0 0 4px rgba(160,205,235,.14) }
[data-do=see].no { opacity: .3 }
/* (what isn't about a team: under the table, two tiles side by side, each a switch; his picture 2026-12-10: single switches between the table's columns looked lost) */
.more { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding-top: 10px; border-top: 1px solid rgba(160,205,235,.12) }
.more [role=switch] { justify-content: flex-start; gap: 8px; height: 36px; padding: 0 10px; border: 0; border-radius: 8px; white-space: nowrap; color: inherit; background: rgba(160,205,235,.065) }
.more [data-k=radar] { grid-column: 1 / -1 }
.more [data-k=radar].on svg { stroke: #76ff33 }
.more [role=switch]:hover { color: inherit; background: rgba(160,205,235,.13) } .more [role=switch]:hover em { box-shadow: none }
.more svg { flex: none; width: 18px; height: 18px; fill: none; stroke: #9fc3da; stroke-width: 1.3; stroke-linecap: round; stroke-linejoin: round }
.more em { margin-left: auto }
.menu.see .how { display: none } .menu.see.no .how { display: block; padding: 9px 8px 4px; border-top: 1px solid rgba(160,205,235,.1) }
/* With the manager open, give the seek bar a full row before its markers overlap. */
@container (max-width: 760px) {
  .bar { flex-wrap: wrap; align-content: center; row-gap: 0; height: 84px; border-radius: 20px }
  .bar > .time { order: -1; flex: 0 0 56px }
  .bar > .way { order: -1; flex-basis: calc(100% - 132px) }
  .bar > [data-do=volume] { margin-right: auto }
  .menu, .next { bottom: 94px }
  .menu.see { right: clamp(0px, 100% - 388px, 60px); max-width: 100% }
}
@container (max-width: 520px) {
  .bar { column-gap: 4px; padding: 0 7px }
  .bar > .way { flex-basis: calc(100% - 120px) }
  [data-do=menu] span { display: none }
}
.menu input { width: 100%; box-sizing: border-box; height: 34px; padding: 0 12px; border: 1px solid transparent; border-radius: 10px; outline: 0; font: inherit; color: #fff; background: rgba(160,205,235,.1); user-select: text }
.menu input:focus { border-color: rgba(118,255,51,.45) } .menu input::placeholder { color: #8fb2c6 }
.list { margin-top: 6px; max-height: min(360px, calc(100vh - 250px)); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: rgba(160,205,235,.3) transparent }
.list p { margin: 0; padding: 9px 12px; color: #8fb2c6 }
[data-do=who] { justify-content: flex-start; gap: 9px; height: 30px; padding: 0 10px; border-radius: 8px; color: #dcebf4 }
[data-do=who]:active { transform: none }
[data-do=who]::before { content: ''; flex: none; width: 4px; height: 14px; border-radius: 2px; background: var(--team, #8fb2c6) }
[data-do=who] span { overflow: hidden; text-overflow: ellipsis; white-space: pre }
[data-do=who].gap { margin-top: 9px } [data-do=who].on { color: #76ff33; background: rgba(118,255,51,.1) }
.keys { display: flex; align-items: center; gap: 6px; padding: 4px 8px 4px 12px; color: #9fc3da } .keys span { flex: 1 }
.keys u { font-size: 11px; text-decoration: none; min-width: 28px; box-sizing: border-box; padding: 2px 6px; border-radius: 6px; text-align: center; color: #c9dfec; background: rgba(160,205,235,.14) }`;
const ICON = { play: 'M5 2.6c0-.7.8-1.1 1.4-.8l7.4 5.3c.5.4.5 1.1 0 1.5l-7.4 5.5c-.6.4-1.4 0-1.4-.7z', pause: 'M4.5 2h1.4c.6 0 1 .4 1 1v10c0 .6-.4 1-1 1H4.500c-.6 0-1-.4-1-1V3c0-.6.4-1 1-1zM10.100 2h1.4c.6 0 1 .4 1 1v10c0 .6-.4 1-1 1h-1.400c-.6 0-1-.4-1-1V3c0-.6.4-1 1-1z',
  start: 'M2.500 2.500h1.800v11H2.500zM13.500 3.300v9.400c0 .6-.7 1-1.200.6L5.700 8.600c-.4-.3-.4-.9 0-1.200l6.600-4.700c.5-.4 1.200 0 1.200.6z', hide: 'M3.5 6l4.5 4.5L12.5 6', speed: 'M3.200 13.200a6.500 6.500 0 1 1 9.600 0M8 9l2.800-3.400',
  cam: 'M2.900 4h6.200c.8 0 1.400.6 1.400 1.400v5.200c0 .8-.6 1.400-1.400 1.400H2.900c-.8 0-1.400-.6-1.400-1.400V5.400C1.500 4.600 2.100 4 2.900 4zM10.500 7.100l3.100-1.900c.4-.2.9 0 .9.500v4.600c0 .5-.5.7-.9.500l-3.100-1.900' };
ICON.set = 'M2.500 4.800h5.300M11.200 4.800h2.300M2.500 11.200h2.300M8.200 11.200h5.300M9.500 6.500a1.700 1.700 0 1 0 0-3.400a1.700 1.700 0 0 0 0 3.400zM6.500 12.900a1.700 1.700 0 1 0 0-3.400a1.700 1.700 0 0 0 0 3.400z';
ICON.far = 'M1.500 8s2.400-4.300 6.500-4.300S14.500 8 14.500 8s-2.400 4.300-6.500 4.300S1.500 8 1.500 8zM8 6.100a1.900 1.900 0 1 0 0 3.800a1.900 1.900 0 0 0 0-3.800z';
ICON.chat = 'M3.500 3h9c.8 0 1.500.7 1.500 1.500v5c0 .8-.7 1.500-1.500 1.500H7.600l-3.100 2.500V11h-1C2.700 11 2 10.300 2 9.500v-5C2 3.700 2.700 3 3.500 3z';
ICON.radar = 'M8 1.500a6.500 6.500 0 1 0 0 13a6.500 6.500 0 0 0 0-13zM8 4.800a3.200 3.200 0 1 0 0 6.400a3.200 3.200 0 0 0 0-6.400zM8 8l4.300-4.300';
ICON.tip ='M4.500 5.500h7a2.500 2.500 0 0 1 0 5h-7a2.500 2.500 0 0 1 0-5zM5.500 8h5';
ICON.marks = 'M8 1.9l1.8 3.8 4.1.5-3 2.9.8 4.1L8 11.2l-3.7 2 .8-4.1-3-2.9 4.1-.5z';
ICON.snap = 'M3.500 2.500h3v5.500a1.500 1.500 0 0 0 3 0V2.500h3v5.500a4.500 4.500 0 0 1-9 0zM3.500 5.200h3M9.500 5.200h3';
ICON.fps = 'M2.500 11.500a5.500 5.500 0 1 1 11 0M8 11.500l2.800-3.600';
ICON.list = 'M2.500 4h8M2.500 8h8M2.500 12h4.500M10.500 9.800v4.400l3.500-2.200z';
ICON.speaker = 'M1 6h3l4-3.5v11L4 10H1zM10.5 5.5a3.7 3.7 0 0 1 0 5M12.5 3.5a6.5 6.5 0 0 1 0 9';
ICON.silent = 'M1 6h3l4-3.5v11L4 10H1zM11 6l4 4M15 6l-4 4';
// (the playback menu's cogwheel, his word: eight teeth round a ring)
ICON.cog = (() => { const p = []; for (let i = 0; i < 8; i++) for (const [r, d] of [[5.2, -0.3], [7, -0.17], [7, 0.17], [5.2, 0.3]]) { const b = (i / 8) * 2 * Math.PI + d; p.push(`${(8 + r * Math.cos(b)).toFixed(2)} ${(8 + r * Math.sin(b)).toFixed(2)}`); } return `M${p.join('L')}zM8 5.800a2.200 2.200 0 1 0 0 4.400a2.200 2.200 0 0 0 0-4.400z`; })();
ICON.players = 'M8 7.600a2.800 2.800 0 1 0 0-5.600a2.800 2.800 0 0 0 0 5.600zM2.800 14c0-2.600 2.300-4.200 5.200-4.200s5.200 1.600 5.200 4.200';
const svg = (n, cls = '') => `<svg class="${cls}" viewBox="0 0 16 16"><path d="${ICON[n]}"/></svg>`;
// the picture it jumps from, over everything but the bar: after a moment (not for short ones) it turns grey, with three dots
const COVER = `:host { position: fixed; inset: 0; z-index: 2147483646; background: #000; display: none; pointer-events: none }
:host([on]) { display: block }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; animation: grey .25s .15s both }
.dots { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: 12px; animation: in .25s .15s both }
:host([preview]) canvas { animation: none }
:host([preview]) .dots { inset: auto 24px 84px auto; transform: scale(.65); animation-delay: .4s }
:host([scrub]) .dots { display: none }
.dots i { width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 1px 8px rgba(0,0,0,.5); animation: dot 1s infinite ease-in-out both }
.dots i:nth-child(2) { animation-delay: .15s } .dots i:nth-child(3) { animation-delay: .3s }
@keyframes grey { to { filter: grayscale(1) brightness(.5) } }
@keyframes in { from { opacity: 0 } }
@keyframes dot { 0%, 70%, 100% { transform: scale(.6); opacity: .45 } 35% { transform: scale(1); opacity: 1 } }`;
let cover = null, preview = null;
function makeCover() {
  if (!cover) {
    const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${COVER}</style><canvas></canvas><div class="dots"><i></i><i></i><i></i></div>`;
    cover = { host, pic: root.querySelector('canvas') };
    document.documentElement.append(host);
  }
}
// Borrow a complete group from the rewind cache while the game seeks to the exact time.
// Scrubbing can share a decoded group with paused frame stepping. Only release our own.
function clearPreview(replacing = false) {
  if (!preview) return;
  const g = preview.group;
  preview = null;
  if (!view || !view.open.has(g)) forget(g);
  if (replacing) return;
  cover.host.toggleAttribute('preview', false);
  cover.host.toggleAttribute('scrub', false);
  if (!jumping) cover.host.toggleAttribute('on', false);
  sound();
}
function canPreview(g) {
  if (!reel || FILM.off) return false;
  if (g.whole) return g.ready;
  // Never flush an encoder for a preview. An incomplete group could still be changing under the decoder.
  return window.VideoDecoder && g.list.length === FILM.group && g.list.every(x => x.chunk)
    && g.list.length * reel.w * reel.h * 4 <= FILM.open;
}
function previewFrame(f) {
  if (!f || !canPreview(f.group)) { clearPreview(); return; }
  if (preview === f) return;
  const g = f.group;
  makeCover();
  if (preview && preview.group !== g) clearPreview(true);
  preview = f;
  sound();
  function display() {
    if (preview !== f || !g.ready || (!jumping && drag == null)) return;
    const p = g.pics.get(f.n);
    if (!p) return;
    if (cover.pic.width !== reel.w) cover.pic.width = reel.w;
    if (cover.pic.height !== reel.h) cover.pic.height = reel.h;
    cover.pic.getContext('2d').drawImage(p, 0, 0);
    cover.host.toggleAttribute('preview', true);
    cover.host.toggleAttribute('scrub', !jumping);
    cover.host.toggleAttribute('on', true);
  }
  if (g.ready) display();
  else { develop(g); reel.work.then(display); }
}
function coverOn(f = null) {
  const c = (view && view.pic) || battleCanvas();
  if (!c || !c.width) return;
  makeCover();
  if (f && f === preview && f.group.ready) { cover.host.toggleAttribute('scrub', false); return; }
  clearPreview();
  // (what the game drew is only there right after it drew, and it only draws when time goes by. Paused, 1 ms is under its frame limit: look = drawn anyway)
  if (!view || !view.pic) { running = false; look = true; drew = false; vBase += 1; frames(); }
  cover.pic.width = c.width; cover.pic.height = c.height;
  cover.pic.getContext('2d').drawImage(c, 0, 0);
  cover.host.toggleAttribute('on', true);
  if (f) previewFrame(f);
}
/** Gone once the new picture is on the screen. */
function coverOff() { if (cover) real.raf(() => real.raf(() => { if (!jumping && !(drag != null && preview)) { clearPreview(); cover.host.toggleAttribute('on', false); } })); }

let pressed = false; // (the mouse button went down on the picture, not on the bar)
let hover = null; // (the time the mouse is over on the timeline, for its label)
let bar = null, drag = null, slide = false, menu = '', awake = 0, inside = false, shown = '', moved = 0, arrow = true, pinned = false, barUp = false, mouseAt = [0, 0], gone = null; // (gone: put away by its button { x, y, lx, ly: where the mouse was last, at: when, off: it's off the button and lay still there })
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// (the slider: 1x in its middle, 0.1x on the left, 2x on the right, in steps of 0.05)
const speedOf = (f) => (Math.abs(f - 0.5) < 0.03 ? 1 : Math.round((f < 0.5 ? 0.1 + 1.8 * f : 2 * f) * 20) / 20);
const placeOf = (x) => (x < 1 ? (x - 0.1) / 1.8 : x / 2);
function adjustSlider(e) {
  if (slide === 'volume') setVolume(Math.round(part(bar.level, e) * 100));
  else setSpeed(speedOf(part(bar.slide, e)));
}
// Tab and Results start from the recording. Their switches only affect this replay.
function displayPage(tab) {
  if (!bar.tab) return;
  bar.see.classList.toggle('show-tab', tab);
  bar.see.scrollTop = 0;
  for (const x of bar.pages) x.setAttribute('aria-pressed', String((x.dataset.page === 'tab') === tab));
}
function drawTabSettings() {
  // Keep the hidden result columns current when a synced Tab switch changes.
  bar.boardChanged = false;
  for (const { options, switches, reset } of bar.boards) {
    const values = options.values(), synced = options.synced?.(), changed = options.changed();
    if (options === bar.tab.results) bar.resultSettings.hidden = synced;
    switches.forEach((x, i) => {
      x.classList.toggle('on', values[i]);
      x.setAttribute('aria-checked', String(values[i]));
      if (options === bar.tab.results && options.items[i].key !== 'sync') x.setAttribute('aria-disabled', String(synced));
    });
    reset.setAttribute('aria-disabled', String(!changed));
    if (changed) bar.boardChanged = true;
  }
  shown = '';
}
function buildBar() {
  if (!document.documentElement || bar) return;
  const tab = window.__tkHud.replayTab, results = tab?.results;
  const switches = (name, items) => items.map(({ key, label }) => `<div data-do="${name}-option" data-k="${key}" role="switch">${label}<em></em></div>`).join('');
  const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style><div class="bar"><div data-do="play">${svg('pause', 'a')}${svg('play', 'b')}</div><div data-do="start">${svg('start')}</div>
<div data-do="menu">${svg('cog')}<span></span></div><div data-do="volume" aria-label="Replay volume">${svg('speaker', 'a')}${svg('silent', 'b')}</div><div class="time at"></div><div class="line way"><i></i><i class="done"></i><p></p><q></q><b></b><s></s><div class="zoom"><span><u class="l"></u><u class="r"></u></span><em class="here on"></em><em class="cue"></em></div></div><div class="time all"></div>
<div data-do="set" aria-label="Display settings">${svg('set')}</div><div data-do="marks" aria-label="Highlights">${svg('marks')}</div>
<div data-do="cam" aria-label="Camera">${svg('cam')}</div><div data-do="players" aria-label="Players">${svg('players')}</div>
<div data-do="hide" aria-label="Hide timeline" aria-keyshortcuts="T">${svg('hide')}<kbd>T</kbd></div><div data-do="shelf" aria-label="Replay manager" aria-keyshortcuts="R">${svg('list')}<kbd>R</kbd></div>
<div class="menu views"><div data-do="view" data-n="1">Player's view<u>F1</u></div><div data-do="view" data-n="2">Spectator<u>F2</u></div><div data-do="smooth"><span>Smooth camera</span><em></em><u>F3</u></div><div class="how">W A S D to fly<br>Left Ctrl up, left Shift down<br>Wheel for flight speed<br>T + wheel for playback speed<br>Drag to look around, Esc to stop</div></div>
<div class="menu marks"><div class="whose"><span>Highlights</span><i></i></div>${MARKS.map(([k, text, mine], i) => `<div data-do="mark" data-k="${k}" class="${!mine && MARKS[i - 1][2] ? 'every' : ''}"><b class="${PIN_SHAPE[k] || ''}"></b><span>${text}</span><u></u><em></em></div>`).join('')}<div data-do="snap" class="every">${svg('snap')}<span>Snap to highlight</span><em></em></div><div class="keys"><span>Previous / next</span><u>\u2191</u><u>\u2193</u></div><div class="keys zoomkey"><span>Back to the marker</span><u>Backspace</u></div><div class="keys zoomkey"><span>Zoom the timeline</span><u>Alt + wheel</u></div><div class="keys zoomkey"><span>Move along it</span><u>Ctrl + wheel</u></div></div>
<div class="menu players"><input type="text" placeholder="Search" maxlength="40" spellcheck="false" autocomplete="off"><div class="list"></div><div data-do="auto"><span>Auto switch</span><em></em><u>F4</u></div><div class="keys"><span>Previous / next</span><u>F6</u><u>F7</u></div></div>
<div class="menu see${RAIL ? '' : ' no'}">
${tab ? `<div class="see-pages"><div data-do="display-page" data-page="hud" role="button">HUD</div><div data-do="display-page" data-page="tab" role="button">Tab menu <u>F8</u></div></div>
<div class="tab-settings"><div class="more">${switches('tab', tab.items)}</div>
<div class="tab-note">Changes last until you leave this replay.<div data-do="tab-reset" role="button" aria-label="Reset Tab settings">Reset</div></div>
${results ? `<div class="more result-sync">${switches('results', results.items.filter(it => it.key === 'sync'))}</div>
<div class="result-settings"><div class="tab-note">Results<div data-do="results-reset" role="button" aria-label="Reset result settings">Reset</div></div>
<div class="more">${switches('results', results.items.filter(it => it.key !== 'sync'))}</div></div>` : ''}</div>` : ''}
<div class="display-settings"><div class="grid"><b>Display</b><b>Your team</b><b>Enemy team</b>
${[['hp', 'HP bar'], ['gun', 'Reload bar'], ['far', 'Unlimited draw distance']].map(([k, text]) => `<span>${k === 'far' ? svg('far') : `<i class="${k}"></i>`}${text}</span>
${['Your team', 'Enemy team'].map((team, s) => `<div data-do="see" data-k="${k}" data-s="${s}" role="switch" aria-label="${team} ${text}"><em></em></div>`).join('')}`).join('')}</div>
<div class="how">Enemy HP and other players’ reload bars require Railgun Master.</div>
<div class="more">${[
  ['radar', 0, 'radar', 'Show radar'],
  ['info', 0, 'players', 'Player info'], ['info', 1, 'fps', 'FPS & ping'],
  ['hide', 0, 'chat', 'Hide chat'], ['hide', 1, 'tip', 'Hide tooltips'],
].map(([k, s, n, text]) => `<div data-do="see" data-k="${k}" data-s="${s}" role="switch">${svg(n)}${text}<em></em></div>`).join('')}</div></div></div>
<div class="menu volume"><div class="volume-row"><div data-do="mute" aria-label="Mute or restore replay audio">${svg('speaker', 'a')}${svg('silent', 'b')}</div><span>Volume</span><b></b></div><div class="line level"><i></i><i class="done"></i><b></b></div></div>
<div class="menu speed"><div class="now"></div><div class="line slide"><i></i><i class="done"></i><b></b></div><div class="ends"><span>0.1x</span><span>1x</span><span>2x</span></div>
<div class="speeds">${SPEEDS.map((x) => `<div data-do="speed" data-x="${x}">${x}x</div>`).join('')}</div><div class="how">T + wheel for playback speed</div><div class="pms">${[['auto', 'Autoplay'], ['repeat', 'Repeat'], ['shuffle', 'Shuffle']].map(([k, t]) => `<div data-do="pm" data-k="${k}"><span>${t}</span><em></em></div>`).join('')}</div></div>
<div class="next"><div data-do="next"><div class="np"><img alt=""></div><div class="nt"><span>NEXT</span><i></i></div><svg class="ring" viewBox="0 0 30 30"><circle class="bg" cx="15" cy="15" r="13"/><circle class="run" cx="15" cy="15" r="13"/></svg></div><div data-do="nextx">Cancel</div></div></div>`;
  const q = (s) => root.querySelector(s);
  bar = { host, root, who: q('[data-do=players]'), people: q('.menu.players'), search: q('input'), list: q('.list'), auto: q('[data-do=auto]'), listed: '', found: [], play: q('[data-do=play]'), at: q('.at'), all: q('.all'), line: q('.way'), done: q('.way .done'), pins: q('.way p'), pinSign: '', near: null, snap: null, downX: 0, star: q('[data-do=marks]'), hl: q('.menu.marks'), whose: q('.whose i'), rows: [...root.querySelectorAll('[data-do=mark]')], snapRow: q('[data-do=snap]'), zoom: q('.zoom'), thumb: q('.zoom span'), zoomL: q('.zoom .l'), zoomR: q('.zoom .r'), zoomNow: q('.zoom em.here'), zoomCue: q('.zoom em.cue'), cue: q('.way q'), pinView: '', knob: q('.way b'), tip: q('.way s'), button: q('[data-do=menu]'), label: q('[data-do=menu] span'),
    speaker: q('[data-do=volume]'), volume: q('.menu.volume'), mute: q('[data-do=mute]'), percent: q('.volume-row b'),
    tab, pages: [...root.querySelectorAll('[data-do=display-page]')],
    resultSettings: q('.result-settings'),
    boards: [['tab', tab], ['results', results]].filter(([, options]) => options).map(([name, options]) => ({
      options, switches: options.items.map(it => q(`[data-do=${name}-option][data-k="${it.key}"]`)), reset: q(`[data-do=${name}-reset]`),
    })),
    level: q('.level'), levelDone: q('.level .done'), levelKnob: q('.level b'),
    shelfBtn: q('[data-do=shelf]'), pms: [...root.querySelectorAll('[data-do=pm]')], next: q('.next'), nextImg: q('[data-do=next] img'), nextName: q('[data-do=next] .nt i'), nextRun: q('.ring .run'), nextSign: '', right: -1,
    menu: q('.menu.speed'), gear: q('[data-do=set]'), see: q('.menu.see'), sees: [...root.querySelectorAll('[data-do=see]')], cam: q('[data-do=cam]'), views: q('.menu.views'), view: [...root.querySelectorAll('[data-do=view]')], smooth: q('[data-do=smooth]'), now: q('.menu.speed .now'), slide: q('.slide'), slideDone: q('.slide .done'), slideKnob: q('.slide b'), speeds: [...root.querySelectorAll('[data-do=speed]')] };
  displayPage(false);
  drawTabSettings();
  for (const r of bar.rows) { const c = PIN[r.dataset.k] ?? '#4aa3ff'; if (c) r.querySelector('b').style.setProperty('--c', c); } // (flags: as his team's look)
  if (bar.nextImg && bar.nextImg.addEventListener) bar.nextImg.addEventListener('error', () => { bar.nextImg.style.visibility = 'hidden'; });
  document.documentElement.append(host);
  shelfBuild();
}
/** The players' menu: whoever fits what's typed, by team. Only made anew when something changed. */
function drawPlayers() {
  const all = players(), x = bar.search.value.trim().toLowerCase(), l = all.filter((p) => !x || p.name.toLowerCase().includes(x) || p.clan.toLowerCase().includes(x));
  const sign = JSON.stringify([l.map((p) => [p.id, p.name, p.clan, p.team]), who]);
  if (sign === bar.listed) return;
  const first = !bar.listed, mine = (all.find((p) => p.me) || {}).team, legacy = !!(T.client && T.client.settings && T.client.settings.legacyTeams);
  bar.listed = sign; bar.found = l;
  bar.list.textContent = '';
  if (!l.length) { const p = document.createElement('p'); p.textContent = 'Nobody found'; bar.list.append(p); }
  l.forEach((p, i) => {
    const row = document.createElement('div'), name = document.createElement('span'), on = who ? p.id === who : p.me;
    row.dataset.do = 'who'; row.dataset.id = p.id;
    row.className = `${i && l[i - 1].team !== p.team ? 'gap' : ''}${on ? ' on' : ''}`;
    if (/_[AB]$/.test(p.team)) row.style.setProperty('--team', (legacy ? p.team.endsWith('_B') : p.team === mine) ? '#4aa3ff' : '#ff5a4a');
    name.textContent = `${p.clan ? `[${p.clan}] ` : ''}${p.name}`;
    row.append(name); bar.list.append(row);
    if (on && first && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
  });
}
/** A short text at the top for a moment (the bar may be away): looks like the bar, a key in it like a key; left = with a line that runs out with the time. */
const HINT = `:host { position: fixed; z-index: 2147483647; left: 0; right: 0; top: 8%; display: flex; justify-content: center; pointer-events: none; user-select: none; opacity: 0; transform: translateY(-10px); transition: opacity .2s, transform .2s }
:host([on]) { opacity: 1; transform: none; transition: opacity .15s, transform .25s cubic-bezier(.2,.9,.3,1.25) }
.hint { position: relative; overflow: hidden; display: flex; align-items: center; gap: 11px; height: 44px; box-sizing: border-box; padding: 0 20px; border-radius: 14px; white-space: pre; font: 500 14px Rubik, sans-serif; letter-spacing: .1px; color: #e8f2f8;
  ${replayPanelStyle()} }
.hint.key { padding-left: 11px }
.k { padding: 4px 9px 3px; border-radius: 7px; font-size: 12px; line-height: 15px; color: #fff; background: linear-gradient(180deg, rgba(160,205,235,.3), rgba(160,205,235,.16)); box-shadow: 0 2px 0 rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.22) }
.left { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: linear-gradient(90deg, #39c46a, #76ff33); transform-origin: left; animation: left linear both }
@keyframes left { to { transform: scaleX(0) } }`;
let hinted = null, toldEsc = false, told = '';
/** A short text at the top. Hidden with the settings' switch, but not the one that asks (left: Esc again closes the replay). */
function hint(text, ms = 1000, left = false) {
  if (SEE.hide[1] && !left) return;
  told = text;
  if (!document.documentElement) return;
  if (!hinted) {
    const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${HINT}</style><div class="hint"></div>`;
    hinted = { host, box: root.querySelector('.hint'), n: 0 };
    document.documentElement.append(host);
  }
  const n = ++hinted.n, key = text.startsWith('Esc ');
  hinted.box.textContent = '';
  hinted.box.className = key ? 'hint key' : 'hint';
  const part = (cls, x) => { const s = document.createElement('span'); s.className = cls; s.textContent = x; hinted.box.append(s); return s; };
  if (key) part('k', 'Esc');
  part('', key ? text.slice(4) : text);
  if (left) part('left', '').style.animationDuration = `${ms}ms`;
  hinted.host.toggleAttribute('on', true);
  real.timeout(() => { if (hinted.n === n) hinted.host.toggleAttribute('on', false); }, ms);
}
/** Only one timeline menu at a time. An empty string closes it. */
function openMenu(which) { if (menu !== which) { menu = which; tellEsc(); } }
let escMine = false;
/** Whose is Esc: the page's (a menu is open, the mouse turns the view) or the window's, which closes with the second one? */
function tellEsc() { const on = !!scoreMenu || !!menu || !!(turn && turn.locked) || !!(shelf && shelf.wantsEsc()) || !!(nextUp && nextUp.run); if (on !== escMine) { escMine = on; say('esc', on ? 'on' : 'off'); } }
/** Seen for a while again. */
function wake() { gone = null; awake = real.now(); }
/** T (his wish 2026-12-10): the bar up, and it stays until T again or its own button; up already: away, until the mouse moves again. */
function toggleBar() {
  if (!bar || !playing || dead) return;
  if (barUp) { pinned = false; inside = false; openMenu(''); gone = { x: mouseAt[0], y: mouseAt[1], lx: mouseAt[0], ly: mouseAt[1], at: real.now(), off: true }; }
  else { pinned = true; wake(); }
}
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
// the timeline's zoom (his ask 2026-12-10: the markers too close to pick one; all of the battle is the farthest out): Alt + the mouse wheel over the timeline zooms in / out,
// Ctrl + the wheel (or sideways) goes along it. The marker is put in the middle (his wish 2026-12-10); the scroll bar's thumb
// is placed by its middle (as the marker's tick is), so the two stay one over the other also at its least width. Round the marker (his ask 2026-12-10, as in DaVinci Resolve: it stays where it is on the screen and the timeline grows round it), else where it is; neither in sight: round the mouse. Zoomed in, a scroll bar under it: its thumb is what's shown, moved = along, its ends pulled = wider / narrower, a click beside it = there.
// It follows the time when that goes out at its right end (playing), and shows where a jump went; scrolled away from the time by him: it stays
const ZOOM = { least: 20000, step: 0.8, thumb: 24, notch: 60 }; // (least: ms shown at most zoomed in; step: per wheel notch; thumb: px at least)
let zoom = null, scroll = null, zoomWheel = 0, cue = null; // (zoom: { a, b: ms shown, was: the time was in it, bring: show where a jump went, fresh: just moved by him }, null = all. scroll: the scroll bar held { k: 'pan' | 'l' | 'r', x, a, b, px })
const viewOf = () => (zoom ? [zoom.a, zoom.b] : [tape.from, tape.end]);
/** Shows a to b (at least ZOOM.least, inside the battle); all of it = not zoomed. */
function zoomTo(a, b) {
  const len = tape.end - tape.from, w = Math.min(len, Math.max(Math.min(ZOOM.least, len), b - a));
  if (w >= len - 1) { zoom = null; return; }
  a = Math.min(tape.end - w, Math.max(tape.from, a));
  zoom = { a, b: a + w, was: false, bring: !!(zoom && zoom.bring), fresh: true };
}
/** In (f < 1) or out, t staying where it is. */
function zoomBy(f, t) {
  const [a, b] = viewOf(), len = tape.end - tape.from, w = Math.min(len, Math.max(Math.min(ZOOM.least, len), (b - a) * f)), na = t - (t - a) * (w / (b - a));
  zoomTo(na, na + w);
}
// the marker (his ask 2026-12-10): where the timeline was clicked last (where that jump went: a snapped one 3 s before the highlight); it stays there while the time goes on
/** The marker there (null: none). */
function setCue(t) { cue = t == null ? null : Math.min(tape.end, Math.max(tape.from, t)); }
/** Backspace: back to the marker. */
function toCue() {
  if (dead || !playing) return;
  if (cue == null) { hint('No marker yet: click on the timeline'); return; }
  jump(cue); hint('Back to the marker');
}
/** Alt / Ctrl + the mouse wheel over the timeline: the marker in the middle; without one round where it is (it stays on the screen), out of sight round the mouse. */
function zoomWheelBy(e) {
  const [a, b] = viewOf(), now_ = drag != null ? drag : here(), side = e.ctrlKey ? e.deltaY || e.deltaX : Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0, px = (d) => (e.deltaMode ? d * 40 : d);
  wake();
  if (side) { const d = (px(side) / 600) * (b - a); zoomTo(a + d, b + d); return; }
  if (!e.deltaY) return;
  if (zoomWheel * e.deltaY < 0) zoomWheel = 0;
  zoomWheel += px(e.deltaY);
  if (Math.abs(zoomWheel) < ZOOM.notch) return;
  const f = zoomWheel < 0 ? ZOOM.step : 1 / ZOOM.step, len = tape.end - tape.from, w = Math.min(len, Math.max(Math.min(ZOOM.least, len), (b - a) * f));
  zoomWheel = 0;
  if (cue != null) { zoomTo(cue - w / 2, cue + w / 2); return; } // (the marker in the middle, wherever it was: his wish 2026-12-10; at the battle's ends as near as it goes)
  zoomBy(f, now_ >= a && now_ <= b ? now_ : timeAt(e));
}
/** The scroll bar pressed: on the thumb (along), one of its ends (wider / narrower), beside it (its middle there, then along). */
function grabScroll(e, way) {
  const k = way.includes(bar.zoomL) ? 'l' : way.includes(bar.zoomR) ? 'r' : 'pan';
  if (k === 'pan' && !way.includes(bar.thumb)) { const [a, b] = viewOf(), t = tape.from + (tape.end - tape.from) * part(bar.zoom, e); zoomTo(t - (b - a) / 2, t + (b - a) / 2); }
  const [a, b] = viewOf();
  scroll = { k, x: e.clientX, a, b, px: Math.max(1, bar.zoom.getBoundingClientRect().width) };
}
function moveScroll(e) {
  const s = scroll, len = tape.end - tape.from, w = s.b - s.a, d = ((e.clientX - s.x) / s.px) * len;
  if (s.k === 'pan') zoomTo(s.a + d, s.b + d);
  else if (s.k === 'l') zoomTo(Math.max(tape.from, Math.min(s.a + d, s.b - ZOOM.least)), s.b);
  else zoomTo(s.a, Math.min(tape.end, Math.max(s.b + d, s.a + ZOOM.least)));
}
/** Every frame (zoomed in, nothing held): the time went out at the right end while it was in it = a page on; a jump = it in the middle. */
function followView(t) {
  if (!zoom || drag != null || scroll) return;
  const w = zoom.b - zoom.a, inside_ = t >= zoom.a && t <= zoom.b;
  if (!inside_ && (zoom.bring || (zoom.was && !zoom.fresh))) { const a = zoom.was && t > zoom.b && t - zoom.b < w / 4 ? t - w / 20 : t - w / 2; zoomTo(a, a + w); }
  if (zoom) { zoom.bring = false; zoom.fresh = false; zoom.was = t >= zoom.a && t <= zoom.b; }
}
const timeAt = (e) => { const [a, b] = viewOf(); return a + (b - a) * part(bar.line, e); };
/** The highlight the mouse is at on the timeline (HL.near px beside it at most), or null. Snap off: it's still said what it is, but a click goes where it was (pointerdown). */
function markAt(e) {
  const r = bar.line.getBoundingClientRect(), [a, b] = viewOf(), len = b - a || 1;
  let best = null, d = HL.near + 0.5;
  for (const m of shownMarks()) {
    const dx = Math.abs(e.clientX - (r.left + ((m.t - a) / len) * r.width));
    if (dx < d || (m.k === 'bookmark' && dx === d && best)) { d = dx; best = m; }
  }
  return best;
}
// (a highlight's look on the line: the watched player's own colour each, flags in the colour of the team that did it, as the plates have it)
const PIN = { bookmark: '#b4a1ff', kills: '#9dff5c', deaths: '#ff5a4a', multi: '#ffb02e', hits: '#c18cff', gold: '#ffd23f', full: '#3ddbd9', thin: '#ff7eb6', round: '' };
function pinColour(m) {
  if (m.k in PIN) return PIN[m.k];
  if (!m.side) return '#c9dfec';
  const legacy = !!(T.client && T.client.settings && T.client.settings.legacyTeams), b = ((players().find((p) => p.me) || {}).team || '').endsWith('_B');
  return (m.side === 1) !== (legacy && !b) ? '#4aa3ff' : '#ff5a4a';
}
const PIN_SHAPE = { home: 'f', flags: 'f', gold: 'g', round: 'r', full: 'u', thin: 'd', bookmark: 'bm' }, PIN_RANK = ['kills', 'deaths', 'hits', 'multi', 'flags', 'home', 'full', 'thin', 'gold', 'round', 'bookmark'];
function cancelDrag() {
  if (!jumping) clearPreview();
  slide = pressed = false; drag = scroll = null;
  if (bar) bar.snap = null;
}
function mouse(k, e) {
  if (k === 'pointercancel') { cancelDrag(); return; }
  if (k === 'wheel' && timelineKey) timelineKey = 'wheel';
  // (the spectator looks around: not for the bar. The mouse is put back where it was afterwards: not a move either)
  if (turn && (k === 'mousemove' || k === 'pointermove')) {
    if (k === 'mousemove') return;
    const fixed = !!document.pointerLockElement, dx = fixed ? e.movementX : e.clientX - turn.cx, dy = fixed ? e.movementY : e.clientY - turn.cy; // (held: its place doesn't change)
    turn.cx = e.clientX; turn.cy = e.clientY;
    if (fixed && !turn.fixed) { turn.fixed = true; return; } // (the first one after that counts from somewhere else)
    turn.x += dx; turn.y += dy; turn.way += Math.abs(dx) + Math.abs(dy);
    if (turn.way > 4 && !turn.locked && !turn.failed && lockMouse) takeMouse();
    return;
  }
  // (it goes on without the button, until Esc. A click that didn't move it is still one)
  if (k === 'pointerup' && turn) { turn.down = false; if (turn.way - turn.from > 4) pressed = false; if (!turn.locked) endTurn(); }
  if ((k === 'mousemove' || k === 'pointermove') && real.now() - turnEnd < 150) return;
  if (k === 'mousemove' || k === 'pointermove' || k === 'click') { moved = real.now(); mouseAt = [e.clientX, e.clientY]; }
  const way = e.composedPath ? e.composedPath() : [], tab = playing && !dead && bar && !way.includes(bar.host) && tabOpen();
  if (scoreNames.size && scoreMouse(way, k, e)) { pressed = false; return; }
  // (the manager's panel: its own clicks, its list scrolls with the wheel (not the replay's speed there), its fields are typed in; nothing of it reaches the game or pauses the replay)
  if (shelf && way.includes(shelf.host)) {
    if (k === 'pointerdown' && menu) openMenu('');
    pressed = false; hover = null;
    if (k === 'click') shelf.click(way, e);
    if (k === 'mousemove' || k === 'pointermove') { inside = false; if (playing) wake(); }
    return k !== 'contextmenu' && !(k === 'wheel' && e.ctrlKey); // (Ctrl + wheel would zoom the page)
  }
  if (k === 'pointerdown' && shelf) shelf.outside();
  if (k === 'mousemove' || k === 'pointermove') { if (stays(e) || tab) return; wake(); } // (Tab: the bar would be over its last rows)
  if (!bar || !playing || dead) return;
  if (tab) { if (k === 'pointerdown') { pressed = false; openMenu(''); } if (k === 'click' && way.includes(tab)) follow(tabRow(way)); if (k !== 'pointerup') return; }
  if (k === 'wheel' && menu === 'see' && way.includes(bar.see)) return true;
  if (menu === 'players' && (way.includes(bar.list) || way.includes(bar.search)) && ['wheel', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'mousemove', 'pointermove'].includes(k)) { inside = true; pressed = false; return true; }
  if (k === 'wheel') {
    if (!timelineKey && way.includes(bar.line) && !(e.buttons & 2) && (e.altKey || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
      zoomWheelBy(e);
      return;
    }
    const by = e.deltaY || (e.shiftKey ? e.deltaX : 0); // Shift while descending can send the wheel sideways.
    if (!by || (!spot && !timelineKey)) return;
    const fly = !!spot && !timelineKey;
    if (wheel * by < 0 || fly !== wheelFly) wheel = 0;
    wheelFly = fly;
    wheel += e.deltaMode ? Math.sign(by) * 100 : by; // (a touchpad: many small ones)
    if (Math.abs(wheel) >= 60) { const up = wheel < 0 ? 1 : -1; wheel = 0; if (fly) setPace(up); else stepSpeed(up); }
    return;
  }
  if (k === 'pointermove') {
    inside = way.includes(bar.host);
    // (pressed on a highlight: its jump, unless the mouse goes on from there)
    if (drag != null && !(bar.snap && Math.abs(e.clientX - bar.downX) <= 3)) {
      bar.snap = null; drag = timeAt(e);
      if (!jumping) previewFrame(kept(drag));
    }
    if (scroll) moveScroll(e);
    const over_ = drag == null && !slide && !scroll && way.includes(bar.line) && !way.includes(bar.zoom);
    hover = over_ ? timeAt(e) : null;
    bar.near = over_ ? markAt(e) : null;
    if (slide) adjustSlider(e);
  }
  if (k === 'pointerdown') {
    pressed = !menu && !way.includes(bar.host); // (with the menu open a click beside it only closes that)
    if (menu && ![bar.menu, bar.volume, bar.speaker, bar.button, bar.views, bar.cam, bar.people, bar.who, bar.see, bar.gear, bar.hl, bar.star].some((x) => way.includes(x))) openMenu('');
    if (way.includes(bar.next)) pressed = false;
    if (turn) { turn.down = true; turn.from = turn.way; } else if (pressed && spot) turn = { down: true, from: 0, x: 0, y: 0, cx: e.clientX, cy: e.clientY, way: 0, locked: false };
    if (e.button !== 0) return;
    if (way.includes(bar.zoom)) { if (bar.zoom.setPointerCapture) bar.zoom.setPointerCapture(e.pointerId); grabScroll(e, way); return; }
    const l = way.find((x) => x === bar.line || x === bar.slide || x === bar.level);
    if (!l) return;
    if (l.setPointerCapture) l.setPointerCapture(e.pointerId); // (goes on beside it)
    if (l === bar.line) { const m = SNAP ? markAt(e) : null; bar.snap = m; bar.downX = e.clientX; drag = m ? Math.max(tape.from, markTarget(m)) : timeAt(e); }
    else { slide = l === bar.level ? 'volume' : 'speed'; adjustSlider(e); }
  }
  if (k === 'pointerup') { const to = drag; drag = null; bar.snap = null; slide = false; scroll = null; if (to != null) { setCue(to); jump(to); } }
  if (k !== 'click') return;
  const b = way.find((x) => x.dataset && x.dataset.do);
  if (!b) { if (pressed && !way.includes(bar.host)) toggle(); return; } // (the picture itself)
  if (b.dataset.do === 'play') toggle();
  if (b.dataset.do === 'start') jump(tape.from);
  if (b.dataset.do === 'menu') openMenu(menu === 'speed' ? '' : 'speed');
  if (b.dataset.do === 'volume') openMenu(menu === 'volume' ? '' : 'volume');
  if (b.dataset.do === 'mute') setVolume(volume ? 0 : lastVolume);
  if (b.dataset.do === 'cam') openMenu(menu === 'views' ? '' : 'views');
  if (b.dataset.do === 'players') openMenu(menu === 'players' ? '' : 'players');
  if (b.dataset.do === 'set') openMenu(menu === 'see' ? '' : 'see');
  if (b.dataset.do === 'display-page') displayPage(b.dataset.page === 'tab');
  if (b.dataset.do === 'tab-option' || b.dataset.do === 'results-option') {
    const options = b.dataset.do === 'tab-option' ? bar.tab : bar.tab.results;
    if (options.synced?.() && b.dataset.k !== 'sync') return;
    options.toggle(b.dataset.k);
    drawTabSettings();
    if (b.dataset.k === 'sync' && !options.synced()) bar.resultSettings.scrollIntoView?.({ block: 'nearest' });
  }
  if (b.dataset.do === 'tab-reset' || b.dataset.do === 'results-reset') {
    const options = b.dataset.do === 'tab-reset' ? bar.tab : bar.tab.results;
    if (options.changed()) { options.reset(); drawTabSettings(); }
  }
  if (b.dataset.do === 'marks') openMenu(menu === 'marks' ? '' : 'marks');
  if (b.dataset.do === 'mark') setMark(b.dataset.k, !MARK_ON[b.dataset.k]);
  if (b.dataset.do === 'snap') setSnap(!SNAP);
  if (b.dataset.do === 'see') { const k = b.dataset.k, s = Number(b.dataset.s); setSee(k, s, !seeOn(k, s)); }
  if (b.dataset.do === 'who') follow(players().find((p) => p.id === b.dataset.id), false);
  if (b.dataset.do === 'view') setEyes(Number(b.dataset.n));
  if (b.dataset.do === 'smooth') setSmooth(!smooth);
  if (b.dataset.do === 'auto') setAuto(!auto);
  if (b.dataset.do === 'hide') { inside = false; pinned = false; gone = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, at: real.now(), off: false }; }
  if (b.dataset.do === 'speed') setSpeed(Number(b.dataset.x));
  if (b.dataset.do === 'shelf' && shelf) shelf.toggle();
  if (b.dataset.do === 'pm' && shelf) shelf.set(b.dataset.k, !shelf.sw[b.dataset.k]);
  if (b.dataset.do === 'next') goNext();
  if (b.dataset.do === 'nextx') quietNext();
}
window.addEventListener('mouseout', (e) => { if (!e.relatedTarget) { inside = false; hover = null; if (bar) bar.near = null; } }); // (out of the window)
/** Every frame: the bar as things are. Only what changed, and no element is made anew: one that's gone between press and release gets no click. */
function draw() {
  if (!bar) return;
  roomStep();
  tellEsc();
  // (held up with T: not over Tab's last rows; the manager's panel open: up)
  const on = playing && !dead && !gone && ((over && !view) || drag != null || !!slide || scroll || inside || menu === 'players' || menu === 'see' || (jumping && !hush) || real.now() - awake < 2500 || (pinned && !tabOpen()) || !!(shelf && shelf.isOpen()));
  barUp = on;
  if (on !== bar.host.hasAttribute('on')) bar.host.toggleAttribute('on', on);
  // (the mouse pointer: with the bar, and without it (put away) as long as the mouse moves)
  const see = on || scoreMenu != null || !playing || dead || (music && music.open()) || real.now() - moved < 2500;
  if (see !== arrow) { arrow = see; document.documentElement.style.cursor = see ? '' : 'none'; }
  if (!on) { hover = null; bar.near = null; openMenu(''); bar.volume.classList.remove('on'); bar.menu.classList.remove('on'); bar.views.classList.remove('on'); bar.people.classList.remove('on'); bar.see.classList.remove('on'); bar.hl.classList.remove('on'); if (bar.root.activeElement) bar.root.activeElement.blur(); shown = ''; return; }
  if (menu === 'players') drawPlayers();
  drawNext();
  const len = tape.end - tape.from || 1, at = Math.min(len, Math.max(0, (view ? view.f.t : pos()) - tape.from)), stands = paused || (over && !view);
  const target = drag ?? skipHold?.to ?? (refill ? null : goal); // The background refill never moves the playhead.
  const to = target == null ? at : Math.min(len, target - tape.from);
  followView(to + tape.from);
  const [va, vb] = viewOf(), X = (x) => ((x + tape.from - va) / (vb - va || 1)) * 100, vSign = zoom ? `${Math.round(va)} ${Math.round(vb)}` : ''; // (X: where on the line, %, ms from the start)
  // (the label: at a highlight what it is, at its moment)
  const pin = drag != null ? bar.snap : hover != null ? bar.near : null, tip = pin ? pin.t : drag != null ? drag : hover, tipAt = tip == null ? null : Math.min(len, Math.max(0, tip - tape.from));
  const whom = watched(), pins = shownMarks(), pinSign = JSON.stringify([whom, MARK_ON, pins.length, pins.length && pinColour(pins.find((m) => m.side) || pins[0])]);
  const now_ = [vSign, !!scroll, SNAP, cue, pinSign, pin ? `${pin.t} ${pin.k}` : '', menu === 'marks' ? nameOf(whom) : '', Math.round(X(at) * 20), Math.round(X(to) * 20), clock(to), stands, speed, volume, !!output, menu, eyes, who, !!auto, smooth, drag != null, slide, tipAt == null ? '' : Math.round(X(tipAt) * 20), JSON.stringify(SEE), menu === 'see' ? bar.sees.map((x) => +seeCan(x.dataset.k, Number(x.dataset.s))).join('') : '', shelf ? JSON.stringify([shelf.isOpen(), shelf.sw.auto, shelf.sw.repeat, shelf.sw.shuffle]) : ''].join();
  if (now_ === shown) return;
  shown = now_;
  bar.tip.classList.toggle('on', tipAt != null);
  if (tipAt != null) { bar.tip.style.left = `${X(tipAt)}%`; bar.tip.textContent = pin ? `${clock(tipAt)}  ${groupText(pin)}` : clock(tipAt); }
  if (pinSign !== bar.pinSign) {
    bar.pinSign = pinSign; bar.pinView = null; bar.pins.textContent = '';
    for (const m of [...pins].sort((a, b) => PIN_RANK.indexOf(a.k) - PIN_RANK.indexOf(b.k))) { // (the rarer on top)
      const a = document.createElement('a');
      a.className = PIN_SHAPE[m.k] || '';
      const c = pinColour(m); if (c) a.style.setProperty('--c', c);
      a.tkMark = m; bar.pins.append(a);
    }
  }
  if (vSign !== bar.pinView) { // (zoomed: where each one is now; one out of it isn't drawn)
    bar.pinView = vSign;
    for (const a of bar.pins.children) { const x = X(a.tkMark.t - tape.from); a.style.left = `${x}%`; a.style.display = x < -0.5 || x > 100.5 ? 'none' : ''; }
  }
  for (const a of bar.pins.children) a.classList.toggle('near', !!pin && a.tkMark === pin);
  bar.star.classList.toggle('on', menu === 'marks');
  bar.star.classList.toggle('other', JSON.stringify(MARK_ON) !== MARK0 || !SNAP);
  bar.snapRow.classList.toggle('on', SNAP);
  bar.hl.classList.toggle('on', menu === 'marks');
  if (menu === 'marks') {
    const all = marksOf(whom);
    bar.whose.textContent = nameOf(whom);
    for (const r of bar.rows) {
      const k = r.dataset.k, n = all.filter((m) => m.k === k).length, mine = MARKS.find((x) => x[0] === k)[2];
      r.classList.toggle('on', !!MARK_ON[k]); r.classList.toggle('gone', !mine && !n);
      r.querySelector('u').textContent = n || mine ? String(n) : '';
    }
  }
  bar.done.style.width = `${Math.min(100, Math.max(0, X(at)))}%`;
  bar.knob.style.left = `${X(to)}%`; bar.knob.style.visibility = X(to) < -0.5 || X(to) > 100.5 ? 'hidden' : '';
  // (the scroll bar: its thumb as wide as what's shown, at least ZOOM.thumb px)
  bar.zoom.classList.toggle('on', !!zoom || !!scroll); bar.zoom.classList.toggle('held', !!scroll);
  const cueT = drag != null ? drag : cue, cx = cueT == null ? null : X(cueT - tape.from);
  bar.cue.classList.toggle('on', cx != null && cx >= -0.5 && cx <= 100.5); if (cx != null) bar.cue.style.left = `${cx}%`;
  bar.zoomNow.style.left = `${(to / len) * 100}%`; bar.zoomCue.classList.toggle('on', cueT != null); if (cueT != null) bar.zoomCue.style.left = `${((cueT - tape.from) / len) * 100}%`;
  if (zoom) { const f = (vb - va) / len, w = `max(${ZOOM.thumb}px, ${f * 100}%)`, c = ((va + vb) / 2 - tape.from) / len; bar.thumb.style.width = w; bar.thumb.style.left = `clamp(0px, calc(${c * 100}% - ${w} / 2), calc(100% - ${w}))`; } // (by its middle: where the middle of what's shown is in the battle)
  bar.at.textContent = clock(to);
  bar.all.textContent = clock(len);
  bar.play.classList.toggle('stands', stands);
  bar.line.classList.toggle('held', drag != null);
  bar.slide.classList.toggle('held', slide === 'speed');
  bar.speaker.style.display = output ? '' : 'none';
  bar.speaker.classList.toggle('on', menu === 'volume');
  bar.volume.classList.toggle('on', menu === 'volume');
  bar.level.classList.toggle('held', slide === 'volume');
  bar.speaker.classList.toggle('quiet-audio', !volume);
  bar.mute.classList.toggle('quiet-audio', !volume);
  if (bar.lastLevel !== volume) {
    bar.lastLevel = volume;
    bar.percent.textContent = bar.levelDone.style.width = bar.levelKnob.style.left = `${volume}%`;
  }
  bar.button.classList.toggle('on', menu === 'speed');
  bar.cam.classList.toggle('on', menu === 'views');
  bar.cam.classList.toggle('other', eyes !== 1);
  bar.views.classList.toggle('on', menu === 'views');
  for (const x of bar.view) x.classList.toggle('on', Number(x.dataset.n) === eyes);
  bar.smooth.classList.toggle('on', smooth);
  bar.who.classList.toggle('on', menu === 'players');
  bar.who.classList.toggle('other', !!who || !!auto);
  bar.auto.classList.toggle('on', !!auto);
  bar.gear.classList.toggle('on', menu === 'see');
  bar.gear.classList.toggle('other', JSON.stringify(SEE) !== SEE0 || bar.boardChanged);
  bar.see.classList.toggle('on', menu === 'see');
  if (menu === 'see') bar.see.classList.toggle('red', (viewer() === 'foe') !== !!(T.legacy && tape.alfa));
  for (const x of bar.sees) {
    const k = x.dataset.k, s = Number(x.dataset.s), on = seeOn(k, s);
    x.classList.toggle('on', on);
    x.classList.toggle('no', !seeCan(k, s));
    x.setAttribute('aria-checked', String(on));
  }
  if ((menu === 'players') !== bar.people.classList.contains('on')) {
    bar.people.classList.toggle('on', menu === 'players');
    if (menu === 'players') { bar.search.value = ''; bar.listed = ''; players(true); drawPlayers(); bar.search.focus(); } else bar.search.blur();
  }
  bar.button.classList.toggle('other', speed !== 1);
  bar.menu.classList.toggle('on', menu === 'speed');
  bar.now.textContent = `${speed}x`;
  bar.label.textContent = ""; // (the cog alone, green when not 1x; his words 2026-12-10: "can we have it not show the speed the video is set to?". The speed: in its menu)
  if (shelf) {
    bar.shelfBtn.classList.toggle('on', shelf.isOpen());
    for (const x of bar.pms) { const k = x.dataset.k; x.classList.toggle('on', !!shelf.sw[k]); x.classList.toggle('no', k === 'shuffle' && !shelf.sw.auto); }
  }
  bar.slideDone.style.width = bar.slideKnob.style.left = `${placeOf(speed) * 100}%`;
  for (const x of bar.speeds) x.classList.toggle('on', Number(x.dataset.x) === speed);
}

// the manager's panel (stage 6, shelfMake at the end) and the playback menu's Autoplay / Repeat (his words, round 3: "some cogwheel that opens up a menu on click, where you
// can set the speed, toggle autoplay, toggle that the current replay just repeats on end, and toggle shuffle play in the playlist"; the rest left to the sketch: notes/replay-stage6-prompt.md)
const NEXT = { ms: 5000, ahead: 30000 }; // (the countdown at the end; the next one's game script made ready in the last 30 s)
let shelf = null, nextUp = null, readied = null; // (nextUp: Autoplay's next one at the end { card, left: ms, run: counting down, at: real time of the last frame, going })
// Save the manager's perspective on the tape clock. A follow only needs
// the tank and height. Free flight needs positions as well as turns.
function sampleCamera(at) {
  const draft = watchRun.draft;
  if (!draft || at < draft.start) return;
  const path = draft.path;
  // Seeking back while marking the range replaces the abandoned part.
  while (path.length && path.at(-1).at >= at) path.pop();
  const last = path.at(-1), id = who || '';
  if (!spot) {
    const height = who ? Math.round(high * 1000) / 1000 : undefined;
    if (last?.id === id && last.high === height) return;
    path.push(height == null ? { at, id } : { at, id, high: height });
    return;
  }
  if (last?.eye && at - last.at < 33) return;
  const eye = [...spot.p, spot.r[0], spot.r[2]].map(n => Math.round(n * 1e5) / 1e5);
  if (!last?.eye || eye.some((n, i) => n !== last.eye[i])) path.push({ at, eye });
}
function beginClip(at) {
  watchRun.draft = at == null ? null : { start: at, path: [] };
  if (at != null) sampleCamera(at);
}
function finishClip(end) {
  sampleCamera(end);
  const camera = watchRun.draft.path;
  watchRun.draft = null;
  return { clipId: crypto.randomUUID(), camera };
}
function useCamera(path) {
  watchRun.camera = path?.length ? { path, index: 0 } : null;
  if (watchRun.camera) auto = null;
}
function applyCamera(at) {
  const c = watchRun.camera, path = c.path;
  while (c.index > 0 && path[c.index].at > at) c.index--;
  while (path[c.index + 1]?.at <= at) c.index++;
  const a = path[c.index], b = path[c.index + 1];
  if (!a.eye) {
    setView(1, a.id && a.id !== ME ? a.id : null);
    if (a.high != null) high = a.high;
    return;
  }
  // Interpolate continuous flight only. A long gap is a hold or a seek.
  const f = b?.eye && b.at - a.at <= 150 ? Math.max(0, (at - a.at) / (b.at - a.at)) : 0;
  const eye = f ? a.eye.map((n, i) => n + (b.eye[i] - n) * f) : a.eye;
  const pose = { p: eye.slice(0, 3), r: [eye[3], 0, eye[4]] };
  setView(2, null, pose);
  spot = spotAt(pose);
}
function saveMoments() {
  if (!T.id || !T.moments) return;
  marks.id = undefined;
  shown = '';
  if (bar) { bar.near = null; bar.pinSign = null; }
  ipcRenderer.invoke('tk:rp-watch', T.id, { from: tape.from, items: watchRun.data.items }).then(ok => {
    if (!ok) hint('Could not save this moment');
  }).catch(() => hint('Could not save this moment'));
}
function watchPlay(points) {
  if (!playing || dead || !points.length) return;
  watchRun.seeking = true;
  try {
    const p = points[0];
    watchRun.queue = p.end > p.at ? points.slice() : [];
    watchRun.changes = p.changes?.slice() || [];
    useCamera(p.camera);
    if (p.id) { auto = null; setView(1, p.id === ME ? null : p.id); }
    paused = false;
    if (p.at > here() && p.at - here() < 250 && !view && !jumping) { tick(); sound(); }
    else jump(p.at, true);
    wake();
  } finally { watchRun.seeking = false; }
}
function watchStep() {
  if (!T.moments || !playing || jumping || dead) return;
  if (watchRun.draft) sampleCamera(Math.round(here()));
  while (watchRun.queue.length && watchRun.changes?.length && here() >= watchRun.changes[0].at) {
    const next = watchRun.changes.shift();
    if (!auto && eyes === 1) setView(1, next.id === ME ? null : next.id);
  }
  if (watchRun.queue.length && here() >= watchRun.queue[0].end) {
    watchRun.queue.shift();
    if (watchRun.queue.length) watchPlay(watchRun.queue);
    else { watchRun.camera = null; if (!paused && !over) toggle(); hint('End of clip'); }
  }
}
function shelfBuild() {
  if (shelf || !document.documentElement) return;
  shelf = shelfMake({ id: (T && T.id) || '', T: T || {}, say, invoke: (ch, ...a) => ipcRenderer.invoke(ch, ...a), speed: () => speed, still: () => paused || over || dead || !playing || !!view,
    watch: T.moments && { data: watchRun.data, now: () => Math.round(here()), beginClip, finishClip, save: saveMoments, play: watchPlay, ready: () => playing && !dead },
    changed: () => tellEsc(), later: (fn, ms) => real.timeout(fn, ms), now: () => real.now(), wall: () => real.Date.now() });
}
if (ipcRenderer.on) {
  ipcRenderer.on('tk:rp-video-state', (_, state) => shelf?.videoState(state));
  ipcRenderer.on('tk:rp-changed', () => { if (shelf) shelf.load(); }); // (a replay recorded or deleted elsewhere)
  ipcRenderer.on('tk:rp-panel', () => { if (shelf) shelf.setOpen(true); }); // (the main menu's REPLAYS while this one plays)
}
/** The speed the replay before had (the manager, Autoplay): once it plays (the loading runs at its own pace). */
function carried() {
  if (T.video) {
    // Let the game finish loading, then stand at the first exported frame
    // while Chromium brings up the encoder. No manager, autoplay or controls.
    FILM.off = true;
    paused = true;
    tick();
    real.timeout(async () => {
      if (T.video.start > pos()) await jump(T.video.start, true);
      if (!dead && !jumping && Math.abs(pos() - T.video.start) < 500) {
        useCamera(T.video.camera);
        if (watchRun.camera) applyCamera(T.video.start);
        say('video-ready');
      }
      else say('video-failed', 'Could not seek to start');
    }, 0);
    return;
  }
  const x = T && T.carry && Number(T.carry.speed);
  if (x && x !== 1 && x >= 0.1 && x <= 2) setSpeed(x);
  const p = T.startAt === 'best' ? T.moments?.best : tapePoint(T.startAt);
  if (p) real.timeout(() => watchPlay([{ ...p, at: T.startAt === 'best' ? p.at - 4000 : p.at, end: T.startAt === 'best' ? 0 : p.end }]), 0);
}
// Only the separate export page has this entry point. Its session grants
// one self-capture request. Use real time for encoding, the tape for bounds.
async function recordVideo(M) {
  const { start, end, width, height, fps, codec, bitrate } = T.video;
  // Take the stereo game mix before tab sharing can downmix or process it
  // as voice. Older scripts without the master-gain hook use this tab only.
  const mix = output?.context.createMediaStreamDestination();
  if (mix) output.connect(mix);
  let stream, movie, preview, error;
  try {
    const captureRate = fps * 2;
    stream = await navigator.mediaDevices.getDisplayMedia({
      audio: mix ? false : { channelCount: 2, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: { width: { ideal: width, max: width }, height: { ideal: height, max: height }, frameRate: { ideal: captureRate, max: captureRate } },
    });
    const track = stream.getVideoTracks()[0], soundTrack = (mix?.stream || stream).getAudioTracks()[0];
    if (!soundTrack) throw new Error('Replay audio unavailable');
    if (mix) await output.context.resume();
    track.contentHint = 'motion';
    await track.applyConstraints({ frameRate: { ideal: captureRate, max: captureRate },
      width: { exact: width }, height: { exact: height } });
    preview = document.createElement('video');
    preview.muted = true;
    preview.srcObject = stream;
    await preview.play();
    // Allow tab capture to settle before starting either encoding clock.
    await new Promise(resolve => real.timeout(resolve, 2700));
    if (preview.videoWidth !== width || preview.videoHeight !== height) throw new Error('Requested export resolution unavailable');
    preview.pause();
    preview.srcObject = null;
    const target = new M.AppendOnlyStreamTarget(new WritableStream({
      async write(bytes) {
        const chunk = 4 * 1024 * 1024;
        for (let i = 0; i < bytes.length; i += chunk) {
          if (!await ipcRenderer.invoke('tk:rp-video-write', bytes.slice(i, i + chunk))) throw new Error('Could not write MP4');
        }
      },
    }));
    movie = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'fragmented', minimumFragmentDuration: 1 }), target });
    // Keep the original capture times until the single conversion to CFR.
    // Rounding to microseconds and then to frames twice causes periodic repeats.
    const video = new M.MediaStreamVideoTrackSource(track, {
      codec: codec.startsWith('hvc1') ? 'hevc' : 'avc', quality: new M.Quality({ bitrate }), keyFrameInterval: 1,
      fullCodecString: codec, latencyMode: 'quality', transform: { frameRate: fps },
    }, { frameRate: null, timestampBase: 'zero' });
    const audio = new M.MediaStreamAudioTrackSource(soundTrack,
      { codec: 'aac', quality: new M.Quality({ bitrate: 192000 }) }, { timestampBase: 'zero' });
    movie.addVideoTrack(video, { frameRate: fps });
    movie.addAudioTrack(audio);
    const failed = e => { error = e; };
    video.errorPromise.catch(failed);
    audio.errorPromise.catch(failed);
    await movie.start();
    // Let the hardware encoder open on a still frame before the replay
    // advances. Otherwise its initial queue fills and drops the first shots.
    await new Promise(resolve => real.timeout(resolve, 40));
    video.pause();
    audio.pause();
    await new Promise(resolve => real.timeout(resolve, 600));
    video.resume();
    audio.resume();
    paused = false;
    tick();
    sound();
    let last = -1;
    while (!dead && !over && pos() < end && !error) {
      const percent = Math.floor(100 * (pos() - start) / (end - start));
      if (percent > last) { last = percent; say('video-progress', percent); }
      await new Promise(resolve => real.timeout(resolve, 8));
    }
    paused = true;
    tick();
    sound();
    if (error || dead || pos() + 50 < end) throw error || new Error('Playback stopped early');
    await movie.finalize();
    if (error) throw error;
    say('video-done');
  } finally {
    if (movie?.state === 'started') await movie.cancel().catch(() => {});
    if (mix) output.disconnect(mix);
    for (const track of [...(stream?.getTracks() || []), ...(mix?.stream.getTracks() || [])]) track.stop();
  }
}
/** The bar fits in left of the panel, also while it slides (it lies over the replay, which is never resized: that rebuilds the game's HUD). */
function roomStep() {
  const w = window.innerWidth || 0, edge = shelf ? shelf.edge() : w, r = Math.max(0, Math.round(w - edge));
  // The manager can keep the same width through a window resize.
  if (r === bar.right && w === bar.windowWidth) return;
  bar.right = r;
  bar.windowWidth = w;
  bar.host.style.right = `${r}px`;
  bar.host.style.setProperty('--room', r ? `${w - r}px` : '100vw');
}
/** The replay is over (its results are up): Repeat = from its start at once; Autoplay = the next one in 5 s. */
function ended() {
  if (!shelf || dead) return;
  if (watchRun.queue.length) { watchRun.queue = []; watchRun.camera = null; return; }
  if (shelf.sw.repeat) { real.timeout(() => { if (over && !dead) jump(tape.from); }, 0); return; }
  const c = shelf.nextCard();
  nextUp = c ? { card: c, left: NEXT.ms, run: true, at: real.now(), going: false } : null;
  if (nextUp) wake();
}
/** Cancel, Esc: the next one stays as a quiet button, without a countdown, until he leaves the end. */
function quietNext() { if (nextUp && !nextUp.going) { nextUp.run = false; nextUp.left = NEXT.ms; } }
/** Plays the next one now; one that can't be opened after all: its reason for a moment, it turns pale, the one after it is tried (at most once round the list). */
async function goNext() {
  const n = nextUp;
  if (!n || n.going || !shelf) return;
  n.going = true; n.run = false;
  for (let i = 0, most = shelf.view().length; i < most; i++) {
    const c = shelf.nextCard();
    if (!c) break;
    n.card = c;
    const why = await shelf.play(c.id, true);
    if (!why) return; // (the window loads it now)
    if (why === 'busy') break;
    hint(why, 2000);
    if (nextUp !== n) return;
  }
  if (nextUp === n) nextUp = null;
}
/** Every frame: the countdown (it waits while a menu, the players popup or a note is open), its next one ready ahead, the panel's playing sign. */
function shelfStep() {
  watchStep();
  if (!shelf) return;
  shelf.tick();
  if (nextUp) {
    const now_ = real.now(), dt = now_ - nextUp.at;
    nextUp.at = now_;
    if (!over || dead) nextUp = null; // (he left the end: a jump back, the timeline, play from the start)
    else if (!nextUp.going) {
      const c = shelf.nextCard(); // (it follows the view, a delete, a star)
      if (!c) nextUp = null;
      else { nextUp.card = c; if (nextUp.run && !menu && !shelf.small() && !shelf.typing()) { nextUp.left -= dt; if (nextUp.left <= 0) goNext(); } }
    }
  }
  if (playing && !dead && shelf.sw.auto && !shelf.sw.repeat && tape.end - here() < NEXT.ahead) {
    const c = shelf.nextCard();
    if (c && c.id !== readied) { readied = c.id; ipcRenderer.send('tk:rp-ready', c.id); }
  }
}
/** Autoplay's next card above the bar's right end: its picture, map + mode, the ring running down. */
function drawNext() {
  const n = nextUp, sign = n ? JSON.stringify([n.card.id, n.run]) : '';
  if (sign !== bar.nextSign) {
    bar.nextSign = sign;
    bar.next.classList.toggle('on', !!n);
    if (n) {
      bar.next.classList.toggle('quiet', !n.run);
      bar.nextName.textContent = [n.card.map || 'Replay', n.card.mode].filter(Boolean).join(' ');
      bar.nextImg.style.visibility = n.card.pic ? '' : 'hidden';
      if (n.card.pic && bar.nextImg.getAttribute && bar.nextImg.getAttribute('src') !== n.card.pic) bar.nextImg.setAttribute('src', n.card.pic);
    }
  }
  if (n && n.run && bar.nextRun.style) bar.nextRun.style.strokeDashoffset = String((81.68 * (1 - Math.max(0, n.left) / NEXT.ms)).toFixed(2));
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
// (what does nothing in a replay: the pause button, the results' buttons; ping and version would be wrong (FPS & ping: the recorder's in his view, putFps()). F11 and Tab work)
const HIDE = 'html:not([data-tk-rp-fps]) .BattleHudFpsComponentStyle-container, .ClientInfoComponentStyle-main, .BattleResultNavigationComponentStyle-commonBlockProBattleButton, .BattleResultNavigationComponentStyle-commonBlockBattleResultNavigation, .BattleResultNavigationComponentStyle-commonBlockButtonNextLeave';
new MutationObserver((_l, o) => {
  if (!document.documentElement) return;
  o.disconnect();
  const s = document.createElement('style');
  // Both the player and the export page need this rule. Without recorded
  // rank and XP the game would otherwise display a placeholder account.
  // Keep the pause button's space above FPS and ping, including while the HUD
  // is being rebuilt or the replay is paused.
  s.textContent = `${HIDE} { display: none !important; } [data-tk-live] { opacity: 0 !important; } [data-tk-film], [data-tk-film] * { animation: none !important; transition: none !important; }
    .BattleHudComponentStyle-pauseButton { visibility: hidden !important; pointer-events: none !important; }
    html:not([data-tk-rp-info]) .UserInfoContainerStyle-userTitleContainer { display: none !important; }
    html[data-tk-rp-spec] .BattleTabStatisticComponentStyle-selectedRowBackGround { background-color: var(--row-background-color) !important; }
    html[data-tk-rp-spec] [data-tk-rp-who] { background-color: var(--selected-row-background-color) !important; }
    html body span[data-tk-rp-name] { cursor: pointer !important; pointer-events: auto !important; }
    html body span[data-tk-rp-name]:hover { text-decoration: underline !important; }
    html body span[data-tk-rp-friend], html body span[data-tk-rp-friend] * { color: rgb(255,221,44) !important; }
    [data-tk-rp-menu] { position: fixed; z-index: 2147483000; min-width: 9em; padding: .3em; border-radius: .5em; background: rgba(12,14,16,.98);
      border: 1px solid rgba(255,255,255,.12); box-shadow: 0 .8em 2em rgba(0,0,0,.6); font: 14px RubikRegular, sans-serif; }
    [data-tk-rp-menu] button { display: block; width: 100%; padding: .45em .8em; border: 0; border-radius: .35em; cursor: pointer;
      color: white; font: inherit; text-align: left; white-space: nowrap; background: transparent; }
    [data-tk-rp-menu] button:hover { background: rgba(255,255,255,.10); }
    html[data-tk-rp-nochat] .BattleChatComponentStyle-rootDesktop { display: none !important; }`; // (the spectator's Tab: the recorder's row like the others, seenAs(); the followed player's marked instead, tabMark())
  document.documentElement.append(s);
  if (!T.video) { buildLoad(); buildBar(); }
}).observe(document, { childList: true });
window.addEventListener('error', (e) => oops('page', e.error || e.message));
window.addEventListener('unhandledrejection', (e) => oops('promise', e.reason));
window.__tkReplay = () => ({ pos: Math.round(view ? view.f.t : pos()), film: film.length ? { n: film.length, from: Math.round(film[0].t), to: Math.round(film[film.length - 1].t), mb: Math.round(reel.bytes / 1e6), older: !!refill, view: !!view, seen: !!view && view.seen === view.f } : null, next, of: tape.ms.length, from: tape.from, end: tape.end, playing, over, paused, speed, eyes, who, auto: !!auto, chase: chase && chase.cam, spot, pace, smooth, bar: !!bar && bar.host.hasAttribute('on'), up: barUp, pinned, tune, sounds: [sounds.size, streams.size], jumping, standing: stood != null, errors, room: { of: ROOM.indexOf(limits), files: Math.round((limits.files - FILES.raw) / 1e6), decoded: Math.round((limits.decoded - FILES.made) / 1e6), off: FILM.off }, cam: started == null ? null : camAt(pos()), tank: own });
Object.assign(window.__tkReplay, { shelf: () => shelf, nextUp: () => (nextUp ? { id: nextUp.card.id, left: Math.round(nextUp.left), run: nextUp.run } : null), goNext, quietNext, ended, setEyes, follow, players, setSee, told: () => told, see: () => JSON.parse(JSON.stringify(SEE)), seeCan, bar: () => bar, jump, marks: shownMarks, marksOf, markJump, setMark, groupText, markOn: () => ({ ...MARK_ON }), setSnap, snap: () => SNAP, zoomBy, zoomTo, viewOf, followView, zoomWheelBy, setCue, cue: () => cue, setSpeed, speedOf, placeOf, film: () => film.map((f) => f.t) }); // (tests)

if (T.video) window.__tkReplay.recordVideo = load => recordVideo(load(...videoClock)).catch(e => say('video-failed', String(e)));

// ------------------------------------------------------------------- the replay manager (stage 6): a panel at the right, like YouTube's "up next"
/*
 * His words (notes/replay-stage6-prompt.md): the replays as cards (the map's picture with the final score in its middle and the length at its bottom right, map + mode,
 * size + type, when, his score and K / D), a players popup per card (the end screen's players and score), favourites with a note, a bin (only the replay), groups
 * Default / Favourites / Friends (later, imported ones), a search. It lies OVER the replay (the picture is never resized: that rebuilds the game's HUD); only the bar gets
 * narrower. A click on a card plays it in this window; the one playing stays in the list, marked; what comes next is the card below it (Autoplay, the playback menu).
 * The window without a replay (the main menu's REPLAYS) uses the same manager. Everything out of a file goes in as text.
 * o = { alone, id (the replay playing), T (the window's answer: shelf switches, carry, legacy), say(what, text), invoke(channel, ...), speed() (the replay's), still() (it stands),
 *   changed() (a switch or the panel's state changed: the bar's room, Esc), later(f, ms) / now() / wall(): real time (the page's own clock is the replay's) }
 */
function shelfMake(o) {
  const later = o.later || ((f, ms) => setTimeout(f, ms)), now = o.now || (() => performance.now()), wall = o.wall || (() => Date.now()), W = () => window.innerWidth || 0, H = () => window.innerHeight || 0;
  const CSS = `:host { --pw: clamp(360px, 25vw, 440px); --gap: 16px; --green:#99ff64; --dim:#a1acbc; --line:1px solid #bacbe323; --inset:#0b0d11;
  --surface:linear-gradient(115deg,#20242be6,#181b21eb); --menu:#1b1e24;
  position: fixed; z-index: 2147483647; top: var(--gap); right: var(--gap); bottom: var(--gap); width: var(--pw); font: 500 13px Rubik, "Segoe UI", sans-serif; color: #e8f2f8;
  transform: translateX(calc(100% + var(--gap) + 48px)); visibility: hidden; transition: transform .15s ease-out, visibility 0s .15s; user-select: none }
:host([on]) { transform: none; visibility: visible; transition: transform .15s ease-out }
.panel { position:absolute; inset:0; display:flex; flex-direction:column; overflow:hidden; border-radius:20px; ${replayPanelStyle()} }
.head { position:relative; z-index:5; flex:none; display:flex; flex-direction:column; gap:10px; padding:14px 13px 10px }
.top,.shelfTitle,.currentMoments { display:flex; align-items:center }
.top { position:relative; gap:4px }
.shelfTitle { flex:1; min-width:0; gap:9px; color:white }
.shelfTitle > svg { flex:none; color:var(--green); width:21px; height:21px }
.shelfTitle b { font-size:16px; font-weight:700; letter-spacing:.045em; text-transform:uppercase }
.types { position:relative; min-width:0 }
[data-act=category] { display:flex; align-items:center; gap:6px; height:26px; max-width:100%; padding:0 9px 0 11px; border:var(--line);
  border-radius:14px; background:#ffffff0b; color:#f1f5fb; font:600 12px Rubik,"Segoe UI",sans-serif }
[data-act=category] span { white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
[data-act=category] svg { flex:none; width:12px; height:12px; color:var(--dim) }
[data-act=category]:hover, [data-act=category][aria-expanded=true] { border-color:#ffffff43; background:#ffffff16 }
[data-act=category].selected { color:var(--green); border-color:#76ff334d; background:#76ff3312 }
[data-act=category][aria-expanded=true] svg { transform:rotate(180deg) }
.typeMenu { position:absolute; z-index:4; left:0; top:33px; width:194px; max-height:min(350px,100vh - 106px);
  box-sizing:border-box; overflow-y:auto; overscroll-behavior:contain; scrollbar-width:thin; padding:5px; background:var(--menu);
  border:var(--line); border-radius:11px; box-shadow:0 14px 40px #0008 }
[data-act=cat] { display:flex; align-items:center; gap:6px; width:100%; min-height:30px; padding:5px 9px 5px 6px; text-align:left;
  font:inherit; font-size:12px; color:#dce4ef; background:none; border:none; border-radius:6px; overflow-wrap:anywhere }
[data-act=cat]:first-child:not(:last-child) { margin-bottom:5px; box-shadow:0 6px 0 -5px #bacbe323 }
[data-act=cat]:hover { color:white; background:#ffffff12 }
[data-act=cat]::before { content:''; flex:none; width:13px; color:var(--green); font-weight:700 }
[data-act=cat][aria-pressed=true] { color:white; font-weight:600 }
[data-act=cat][aria-pressed=true]::before { content:'✓' }
[data-act=cat] u { flex:none; margin-left:auto; color:var(--dim); text-decoration:none; font-variant-numeric:tabular-nums }
.currentMoments { flex:none; gap:6px; height:30px; margin-left:auto; padding:0 8px; border:var(--line); border-radius:8px;
  background:#ffffff08; color:#d5deed; cursor:pointer; font:inherit; font-size:12px; font-weight:600 }
.currentMoments svg { color:var(--green) }
.currentMoments:hover { background:#ffffff16; color:white }
.currentMoments[aria-pressed=true] { border-color:#76ff3352; background:#76ff3324; color:#afff88 }
.currentMoments[aria-pressed=true] svg { color:inherit }
/* Keep the title, format and Moments text together in the narrow playback panel. */
.shelfTitle:has(.currentMoments) { gap:6px }
@media (max-width:1719px) {
  .currentMoments svg { display:none }
  .shelfTitle:has(.currentMoments) b { font-size:14px }
  .shelfTitle:has(.currentMoments) [data-act=category] { padding:0 7px; gap:3px }
  .currentMoments { padding:0 6px }
}
@media (max-width:1559px) { .shelfTitle:has(.currentMoments) > svg { display:none } }
[data-act] { cursor: pointer }
[data-act=x], [data-act=filter] { width:32px; height:32px; border-radius:8px; display:grid; place-items:center; color:#bdc9da }
[data-act=x]:hover, [data-act=filter]:hover, [data-act=filter].open { color:#fff; background:#ffffff14 }
[data-act=filter].on { color:var(--green); background:#76ff3312 }
button:focus-visible,summary:focus-visible { outline:2px solid #a6e5ff; outline-offset:-2px }
/* (the filter's menu under its button: which battles show; his words 2026-12-10: "some menu to enable/disable battles where the recorder either left before the end, or finished with a score of 0") */
.fmenu { position: absolute; z-index: 3; right: 0; top: 36px; width: 220px; padding: 6px; border-radius: 12px; background: var(--menu); border: 1px solid rgba(160,205,235,.16); box-shadow: 0 14px 40px rgba(0,0,0,.5); display: none }
.fmenu.on { display: block } .fmenu h5 { margin: 0; padding: 6px 10px 4px; font-size: 10px; font-weight: 600; letter-spacing: .09em; color: var(--dim) }
[data-act=f] { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 10px; border-radius: 8px; color: #dcebf4 } [data-act=f]:hover { background: rgba(160,205,235,.12) }
[data-act=f] u { margin-left: auto; text-decoration: none; font-size: 11px; color: var(--dim) }
[data-act=f] em { flex: none; width: 22px; height: 12px; border-radius: 6px; background: rgba(160,205,235,.22); position: relative } [data-act=f] em::after { content: ''; position: absolute; left: 2px; top: 2px; width: 8px; height: 8px; border-radius: 50%; background: #fff; transition: transform .15s }
[data-act=f].on em { background: #4fce2c } [data-act=f].on em::after { transform: translateX(10px) }
svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; pointer-events: none }
.row { display:flex; gap:8px; position:relative }
[data-act=group] { flex:none; display:flex; align-items:center; gap:7px; height:36px; box-sizing:border-box; padding:0 10px 0 12px;
  border-radius:9px; border:var(--line); background:#ffffff09; color:#e4e9f1 }
[data-act=group]:hover { background:#ffffff16 }
[data-act=group] svg { width:13px; height:13px; color:var(--dim) }
.gmenu { position:absolute; z-index:3; left:0; top:40px; width:170px; padding:6px; border-radius:12px; background:var(--menu);
  border:var(--line); box-shadow:0 14px 40px #0008; display:none }
.gmenu.on { display:block }
[data-act=g] { display:flex; align-items:center; justify-content:space-between; height:32px; padding:0 10px; border-radius:8px; color:#dcebf4 }
[data-act=g]:hover { background:#ffffff14 }
[data-act=g].on { color:var(--green) }
[data-act=g] u { text-decoration:none; font-size:11px; color:var(--dim) }
input { flex:1; min-width:0; height:36px; box-sizing:border-box; padding:0 12px; border:var(--line); border-radius:9px;
  outline:0; font:inherit; color:#fff; background:var(--inset); user-select:text }
input:focus { border-color:#76ff3373 }
input::placeholder { color:var(--dim) }
.find { display:flex; flex:1; min-width:0; align-items:center; position:relative }
.find svg { position:absolute; left:11px; color:var(--dim); width:15px; height:15px }
.find input { padding-left:34px }
/* (scrollbar-gutter: the scroll bar's room is always kept: without it a list short enough not to scroll (a search, few replays) had its cards 10 px wider and their pictures bigger: his report 2026-12-12, "the size of the replays in the panel seems to be changing") */
.list { flex:1 1 0; min-height:0; overflow-y:auto; scrollbar-gutter:stable both-edges; padding:2px 3px 8px; overscroll-behavior:contain;
  scrollbar-width:thin; scrollbar-color:#a1b2c44f transparent }
.empty { padding:28px 16px; text-align:center; line-height:1.55; color:var(--dim) }
.empty svg { display:block; width:28px; height:28px; margin:0 auto 12px; color:#708093 }
.tools { display:flex; gap:6px; flex-wrap:wrap; margin:4px 0 8px; align-items:center }
.tools button,.moment { color:#dce4ef; font:inherit; border:0; border-radius:8px; background:#bacbe312; cursor:pointer; padding:7px 9px }
.tools button { flex:auto; font-size:12px }
.tools button:enabled:hover,.moment:enabled:hover { background:#bacbe322; color:white }
.tools button.chosen,.tools button.chosen:hover { background:#89f7571c; color:var(--green); box-shadow:inset 0 0 0 1px #87fc531f }
.tools button:disabled,.moment:disabled { opacity:.45; cursor:default }
.moment { display:block; width:100%; text-align:left; overflow-wrap:anywhere; margin-bottom:5px }
.caption { font-size:12px; line-height:1.45; color:var(--dim); padding:7px 1px }
.moment.highlights { display:flex; align-items:center; justify-content:center; gap:9px; min-height:38px; margin:0 0 9px;
  background:linear-gradient(100deg,#76ff3314,#76ff3326,#76ff3314); border:1px solid #9af96347; color:var(--green); font-weight:600 }
.moment.highlights:enabled:hover { background:#7be93f38; border-color:#a6f78580; color:#cdffb2 }
.highlights svg { fill:currentColor; stroke:none; width:15px; height:15px }
.activity { padding:0; border-radius:11px; background:var(--surface); box-shadow:inset 0 0 0 1px #b0c9ed12; margin-bottom:10px }
.heatHead { display:flex; align-items:center; gap:8px; padding:11px 12px 10px; font-variant-numeric:tabular-nums }
.heatHead span:first-child,.heatInfo .player,.heatInfo .play,.heatInfo .also span { overflow:hidden; text-overflow:ellipsis; white-space:nowrap }
.heatHead span:first-child { font-size:13px; font-weight:600; color:#e7edf7 }
.heatHead span:last-child { flex:none; margin-left:auto }
.heat { height:76px; display:flex; align-items:end; background:repeating-linear-gradient(#bbd5ff10 0 1px,transparent 1px 25%),#101319 }
.heat button { padding:0; border:0; min-width:0; flex:1; cursor:pointer; height:100%; display:flex; align-items:flex-end; background:none }
.heat button::before { content:''; width:calc(100% - 1px); height:var(--level); border-radius:2px 2px 0 0;
  background:linear-gradient(var(--ink),color-mix(in srgb,var(--ink) 70%,#1b2433)) }
.heat button:hover,.heat button:focus-visible { background:#ffffff1a; filter:brightness(1.35); outline:1px solid #ffffff80; outline-offset:0 }
.heatInfo { box-sizing:border-box; height:88px; padding:11px 12px; display:grid; grid-template-columns:minmax(0,1fr);
  grid-template-rows:20px 20px 16px; gap:5px; align-items:center; font-size:12px; color:var(--dim); font-variant-numeric:tabular-nums }
.heatInfo .who,.heatInfo .also { display:flex; align-items:center; gap:7px; min-width:0 }
.heatInfo .team { flex:none; margin:0; min-width:24px; text-align:center; background:color-mix(in srgb,currentColor 14%,transparent); border-radius:5px; font-size:11px; padding:2px 6px; font-weight:600 }
.heatInfo .team:empty { display:none }
.heatInfo .player { color:#e4f2fb; font-weight:600 }
.heatInfo .seek { margin-left:auto; flex:none; color:var(--green); font-size:11.5px }
.heatInfo .play { color:#fff; font-size:14px; font-weight:600; line-height:19px }
.heatInfo .also { align-self:stretch; font-size:12px; color:#bec8d8 }
.heatInfo .also small { flex:none; font-size:inherit; color:var(--dim) }
.flagRuns { margin:0 0 9px }
.flagRuns summary { display:flex; align-items:center; gap:8px; list-style:none; padding:0 11px; min-height:37px;
  color:#e1ebf8; cursor:pointer; font-weight:600; border-radius:9px; background:#a6cfff0a }
.flagRuns summary:hover { background:#a6cfff19 }
.flagRuns summary svg { color:#7dd9ff }
.flagRuns summary::after { content:''; width:6px; height:6px; margin-left:auto; margin-right:3px; border:solid currentColor;
  border-width:0 1.5px 1.5px 0; transform:translateY(-2px) rotate(45deg) }
.flagRuns[open] summary::after { transform:translateY(2px) rotate(225deg) }
.count { font-size:12px; line-height:20px; font-weight:600; padding:0 7px; color:inherit; background:#bfdbff17; border-radius:6px }
.moment.run { display:flex; align-items:center; gap:10px; padding:8px 10px; min-height:36px; margin:4px 0 0; background:#c9dbff0c }
.run .at { flex:none; min-width:104px; color:#a9c5e0 }
.run .carriers { min-width:0; overflow-wrap:anywhere; line-height:1.45 }
.tools.create { border-top:var(--line); padding-top:12px; margin-top:12px }
.tools.create input { flex-basis:100% }
.tools.create button { min-height:35px; display:inline-flex; align-items:center; justify-content:center; gap:6px;
  font-size:12px; font-weight:600; background:#bacbe317 }
.tools.create button svg { width:15px; height:15px }
.create .pin svg { color:#b4a1ff }
.create .cut svg,.tools.create .saveClip { color:#7fdcff }
.tools.create .saveClip { background:#45dfff22; box-shadow:inset 0 0 0 1px #45dfff40 }
.create .saveClip:hover { color:#fff; background:#45dfff36 }
.clipHint { padding:0 4px 11px }
.pages { order:-1; display:grid; grid-auto-flow:column; grid-auto-columns:minmax(0,1fr); gap:2px; margin:0; padding:3px;
  border-radius:11px; background:var(--inset); box-shadow:inset 0 0 0 1px #ffffff0a }
.head .top { order:-2 }
.pages button { min-width:0; height:35px; display:flex; gap:6px; align-items:center; justify-content:center;
  padding:0; background:none; color:#b6c1d1; font-weight:600; white-space:nowrap }
.pages button svg { width:15px; height:15px }
.scope { position:relative; display:grid; grid-template-columns:1.1fr .56fr 1.32fr 1.46fr .68fr; gap:4px; margin:0 }
.scope .split { display:flex; align-self:stretch; min-width:0 }
.scope button { padding:6px 0; white-space:nowrap; min-height:32px }
.scope .split button:first-child { flex:1; border-radius:8px 0 0 8px }
.scope .split .arrow { flex:0 0 22px; border-radius:0 8px 8px 0; border-left:1px solid #a1cce523; display:grid; place-items:center }
.scope .split .arrow[aria-expanded=true] { color:white; background:#9ac8ef36 }
.scope .split .arrow.filtered { color:#ffce72 }
.scope .arrow::after { content:''; width:5px; height:5px; border:solid currentColor; border-width:0 1.5px 1.5px 0; transform:translateY(-1px) rotate(45deg) }
.scope [aria-expanded=true]::after { transform:translateY(1px) rotate(225deg) }
.scope > button:first-child { border:1px solid #a9c2e340; background:transparent }
.scope > button:first-child.chosen { background:#89f7571c; border-color:#88ff5b50 }
.scope .amounts { position:absolute; top:calc(100% + 4px); translate:-50% 0; width:130px; box-sizing:border-box; padding:5px; max-height:min(216px,36vh); overflow:auto; scrollbar-width:thin; background:var(--menu); border:var(--line); border-radius:11px; box-shadow:0 12px 26px #0009; opacity:0; transform:translateY(-3px); visibility:hidden; pointer-events:none; transition:opacity .11s,transform .11s,visibility 0s .11s }
.scope .amounts.open { opacity:1; transform:none; visibility:visible; pointer-events:auto; transition-delay:0s }
.scope .amounts button { display:flex; gap:9px; align-items:center; width:100%; text-align:left; padding:7px 9px; background:none }
.scope .amounts button::before { content:''; flex:none; width:13px; height:13px; border-radius:4px; border:1px solid #8eacbf; font:700 12px/13px "Segoe UI",sans-serif; text-align:center }
.scope .amounts [aria-checked=true]::before { content:'✓'; background:#76db46; border-color:#76db46; color:#102432 }
.scope .amounts [aria-checked=mixed]::before { content:'−'; color:#afff88; border-color:#76db46 }
.scope .amounts button:first-child { border-bottom:1px solid #94bfdd29; border-radius:6px 6px 0 0; margin-bottom:3px }
.scope .amounts button:hover,.scope .amounts button:focus-visible { background:#9ac8ef20; color:white }
@media (prefers-reduced-motion:reduce) { .scope .amounts { transition:none } }
/* The replay rows keep their playback target separate from export and remove. */
.entry { --accent:#7fdcff; display:flex; align-items:center; gap:9px; margin:0 0 5px;
  border-radius:10px; background:var(--surface); box-shadow:inset 0 0 0 1px #b0c9ed12 }
.entry.hit { --accent:#c899ff }
.entry.multi { --accent:#ffad5c }
.entry.gold { --accent:#ffda50 }
.entry.bookmark { --accent:#b4a1ff }
.entry:has(.moment:enabled:hover),button.entry:enabled:hover { background:#272e37; box-shadow:inset 0 0 0 1px #bdd7ff40 }
.event { display:grid; grid-template-columns:34px minmax(0,1fr) auto; grid-template-rows:auto auto;
  gap:3px 10px; min-height:54px; padding:8px 11px }
.entry .glyph { grid-row:1/3; display:grid; flex:none; width:34px; height:34px; place-items:center; border-radius:9px;
  background:color-mix(in srgb,var(--accent) 10%,#11141a); color:var(--accent) }
.glyph svg { width:19px; height:19px }
.entry .primary,.entry .metadata { text-overflow:ellipsis; overflow:hidden; white-space:nowrap; display:block; min-width:0 }
.primary { font-size:13px; font-weight:600; color:#f1f5fc }
.primary b { color:var(--accent); font-weight:600 }
.primary .subject::before { content:'·'; color:#8894a5; margin:0 6px }
.metadata { color:var(--dim); font-size:12px; line-height:16px }
.at { display:inline-flex; align-items:center; gap:5px; font-variant-numeric:tabular-nums; color:#d5dfed; white-space:nowrap; font-size:12px }
.at svg { fill:currentColor; stroke:none; width:12px; height:12px }
.event .at { grid-area:1/3/3/4; justify-self:end; align-self:center; font-size:13px }
.moment:enabled:is(:hover,:focus-visible) .at { color:var(--green) }
.tools.saved { flex-wrap:nowrap; gap:4px; padding-right:7px; margin-bottom:6px }
.saved button.moment { display:grid; grid-template-columns:34px minmax(0,1fr); align-items:center; gap:4px 10px; min-height:62px;
  flex:1; min-width:0; margin:0; padding:10px 6px 10px 11px; background:none }
.saved button.moment:enabled:hover { background:none }
.saved .glyph { grid-row:1/4; align-self:center }
.saved .moment:not(:has(.metadata)) .glyph { grid-row:1/3 }
.saved .primary { white-space:normal; overflow-wrap:anywhere; line-height:17px }
.saved .metadata { grid-column:2 }
.saved .at { font-size:13px }
.saved button.forget { flex:none; display:grid; place-items:center; width:32px; height:34px; padding:0; color:#aab7ca; background:none }
.saved button.forget:hover { color:#ff817c; background:#ff756422 }
.moment.more { padding:10px; text-align:center; font-size:13px; font-weight:600 }
.replayLine { display:flex; align-items:center; gap:5px; justify-content:space-between }
.replayLine .t1 { min-width:0 }
.replayLine .mp4,.tools button.mp4 { flex:none; display:inline-flex; align-items:center; gap:4px; padding:3px 6px; color:#91dfff; background:#65cfff12;
  border:1px solid #65cfff40; border-radius:6px; cursor:pointer; font:700 10px Rubik,"Segoe UI",sans-serif; letter-spacing:.03em }
.tools.saved button.mp4 { height:34px; font-size:11px; gap:5px; padding:0 8px; border-radius:8px }
.replayLine .mp4:hover,.tools button.mp4:enabled:hover { background:#65cfff30; color:white; border-color:#65cfff90 }
.mp4 svg { width:13px; height:13px; stroke:currentColor; fill:none; stroke-width:1.6; stroke-linecap:round; stroke-linejoin:round }
.videoState { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; column-gap:8px;
  margin:3px 12px 10px; padding:10px 12px; color:#d5efff; background:#65cfff12; border:1px solid #65cfff38; border-radius:10px }
.videoState[hidden],.videoState button[hidden] { display:none }
.videoState button { color:#98dfff; border:0; background:none; cursor:pointer; padding:0; font:inherit }
.videoState .openFile { margin:-5px -6px; padding:5px 8px; border-radius:6px; background:#65cfff1a; font-size:12px; font-weight:600 }
.videoState .openFile:hover { background:#65cfff33 }
.videoState button:hover { color:white }
.videoState b { font-size:12px; font-weight:600 }
.videoState progress { grid-column:1/-1; display:block; width:100%; height:5px; margin-top:8px; accent-color:#6fdcff }
.videoState progress[hidden] { display:none }
.exportShade { position:absolute; inset:0; z-index:8; display:flex; flex-direction:column; padding:10px; overflow:auto; border-radius:20px; background:#020b14b8; backdrop-filter:blur(6px); scrollbar-width:thin }
.exportForm { margin:auto 0; padding:18px; outline:none; border-radius:15px; border:var(--line); background:linear-gradient(155deg,#21262e,#13161b 64%); box-shadow:0 12px 32px #0006 }
.exportForm header,.exportLabel,.exportEstimate { display:flex; align-items:center; justify-content:space-between; gap:8px }
.exportForm header { font-size:17px; font-weight:600; color:white }
.exportForm header span { display:flex; align-items:center; gap:9px }
.exportForm header svg { width:20px; height:20px; color:#7cdeff }
.exportInfo { color:#aac7d9; margin:4px 0 0; white-space:nowrap; text-overflow:ellipsis; overflow:hidden; font-size:12px }
.exportLabel { margin:17px 0 7px; color:#cde4f2; font-weight:600 }
.exportLabel small { color:#7cdeff; font-size:12px; font-weight:500 }
.exportView { display:block; font-weight:600; color:#cde4f2; margin-top:14px }
.exportView select { display:block; width:100%; margin-top:6px; height:36px; border-radius:9px; border:1px solid #6ad7ff66; padding:0 9px; color:#d5f4ff; background:#0b2132; font:inherit; cursor:pointer; color-scheme:dark }
.exportView select:focus-visible { outline:2px solid #ace9ff; outline-offset:2px }
.exportChoices { display:flex; gap:3px; padding:3px; background:#010a1270; border:1px solid #9accf022; border-radius:10px }
.exportForm button { flex:1; padding:0; height:32px; border:1px solid transparent; background:none; border-radius:7px; color:#a0bed1; cursor:pointer; font:inherit; font-size:12px; font-weight:600 }
.exportForm button:enabled:hover { color:white; background:#a7e1ff1f }
.exportForm button:focus-visible { outline:2px solid #ace9ff; outline-offset:2px }
.exportForm button:disabled { opacity:.36; cursor:default }
.exportForm button[aria-pressed=true] { color:#98e6ff; background:#58caff24; border-color:#6ad7ff66 }
.exportForm .exportClose { flex:0 0 27px; height:27px; display:grid; place-items:center }
.exportClose svg { width:16px; height:16px; color:inherit }
.exportEstimate { margin:18px 0 13px; padding-top:13px; border-top:1px solid #9accf026; color:#a0bed1; font-size:12px }
.exportEstimate b { font-size:13px; color:#e4f2fc }
.exportForm .exportStart { width:100%; height:39px; background:#80dcff; color:#031521; font-size:14px; border-radius:9px }
.exportForm .exportStart:enabled:hover { background:#a1e8ff; color:#031521 }
@media (max-height:560px) { .exportForm { padding:12px } .exportLabel { margin:9px 0 4px } .exportEstimate { margin:12px 0 9px; padding-top:9px } }
.card { position: relative; display: flex; gap: 10px; padding: 6px; border-radius: 10px; cursor: pointer }
.card:hover, .card.hot { background: rgba(160,205,235,.08) }
.card.playing { cursor: default; background: rgba(118,255,51,.07); box-shadow: inset 3px 0 0 #76ff33 }
.card.bad { cursor: default } .card.bad .pic, .card.bad .t1, .card.bad .t2, .card.bad .t3 { opacity: .4 }
.card.busy { opacity: .6 }
.pic { position: relative; flex: none; width: 44%; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden; background: linear-gradient(135deg, #15394e, #0a1f2c) }
.pic img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover }
.pic .tile { position: absolute; inset: 0; display: flex; align-items: flex-end; padding: 5px 8px; font-size: 10px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: rgba(160,205,235,.35) }
.pic::before { content: ''; position: absolute; z-index: 2; left: 0; top: 0; bottom: 0; width: 3px; background: var(--res, transparent) }
.pic::after { content: ''; position: absolute; inset: 0; background: radial-gradient(60% 70% at 50% 50%, rgba(0,0,0,.5), transparent) }
.playing .pic img, .playing .pic .tile { opacity: .35 }
.score { position: absolute; z-index: 1; inset: 0; display: flex; align-items: center; justify-content: center; gap: 7px; font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; text-shadow: 0 1px 8px rgba(0,0,0,.85) }
.score .b { color: #7db4ff } .score .r { color: #ff8873 } .score i { font-style: normal; font-weight: 500; color: #e8f2f8 } .score.dm { font-size: 15px; color: #fff }
.len { position: absolute; z-index: 1; right: 4px; bottom: 4px; padding: 1px 5px; border-radius: 4px; font-size: 11px; font-variant-numeric: tabular-nums; background: rgba(0,0,0,.78) }
.eq { position: absolute; z-index: 1; left: 9px; top: 7px; display: none; align-items: flex-end; gap: 2px; height: 12px } .playing .eq { display: flex }
.eq i { width: 3px; height: 100%; border-radius: 1px; background: #76ff33; transform-origin: bottom; animation: eq .9s infinite ease-in-out alternate } .eq i:nth-child(2) { animation-delay: -.3s } .eq i:nth-child(3) { animation-delay: -.6s }
.still .eq i { animation-play-state: paused }
@keyframes eq { from { transform: scaleY(.25) } to { transform: scaleY(1) } }
.tag { position: absolute; z-index: 2; left: 7px; top: 6px; padding: 1px 6px; border-radius: 4px; font-size: 10px; font-weight: 700; letter-spacing: .08em; color: #06141f; background: #76ff33; display: none } .next .tag { display: block }
.txt { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; padding: 1px 0 0 }
.t1 { font-weight: 600; font-size: 13.5px } .t1 span { font-weight: 500; color: #8fb2c6 }
.t1, .t2, .t3, .t4, .note, .why { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
.t2, .t3, .t4 { font-size: 11.5px; color: #8fb2c6 } .t4 b { font-weight: 500; color: #c9dfec }
.note { font-size: 11.5px; color: #ffd23f } .why { font-size: 11.5px; color: #ff8873 }
.ed { height: 24px; padding: 0 7px; border-radius: 6px; font-size: 12px; margin-top: 1px }
.btns { position: absolute; z-index: 3; top: 4px; right: 4px; display: flex; gap: 3px }
.btns b { width: 24px; height: 22px; border-radius: 6px; display: flex; align-items: center; justify-content: center; gap: 4px; color: #c9dfec; background: rgba(4,14,22,.78); opacity: 0; transition: opacity .12s, background .12s }
.btns b svg { width: 14px; height: 14px }
.card:hover .btns b, .card.hot .btns b, .btns b.on, .btns b.armed, .btns b.open { opacity: 1 } .btns b:hover, .btns b.hot, .btns b.open { color: #fff; background: rgba(44,74,94,.95) }
.btns b.on { color: #ffd23f } .btns b.on svg { fill: currentColor }
.btns b.armed { width: auto; padding: 0 7px; color: #fff; background: rgb(220,60,60); font-size: 11px }
.foot { flex:none; display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 14px 12px;
  font-size:11px; color:var(--dim); border-top:var(--line); font-variant-numeric:tabular-nums }
.foot .used { display:flex; gap:6px; align-items:center }
.foot svg { flex:none; width:14px; height:14px }
.foot .flash { color:#ff9687 }
.pop { position: absolute; z-index: 4; right: calc(100% + 8px); width: 330px; max-width: calc(100vw - var(--pw) - 3 * var(--gap)); max-height: calc(100vh - 16px); overflow-y: auto; box-sizing: border-box; padding: 12px; border-radius: 14px; background: linear-gradient(180deg, #1c2026fa, #0e1015fc); backdrop-filter: blur(14px); border: 1px solid rgba(160,205,235,.16); box-shadow: 0 14px 40px rgba(0,0,0,.55); display: none; scrollbar-width: thin }
.pop.on { display: block }
.pop .ph { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; padding: 0 4px 8px; font-weight: 600 } .pop .ph span { font-weight: 500; font-size: 11px; color: #8fb2c6 }
.pop .big { display: flex; align-items: center; justify-content: center; gap: 12px; padding: 4px 0 10px; font-size: 13px; font-weight: 600; letter-spacing: .08em }
.pop .big b { font-size: 24px; letter-spacing: 0 } .pop .big .b { color: #7db4ff } .pop .big .r { color: #ff8873 }
[data-act=left] { display: flex; align-items: center; justify-content: flex-end; gap: 7px; padding: 0 4px 6px; font-size: 11.5px; color: #8fb2c6 } [data-act=left]:hover { color: #fff }
[data-act=left] em { width: 22px; height: 12px; border-radius: 6px; background: rgba(160,205,235,.22); position: relative } [data-act=left] em::after { content: ''; position: absolute; left: 2px; top: 2px; width: 8px; height: 8px; border-radius: 50%; background: #fff; transition: transform .15s }
[data-act=left].on em { background: #4fce2c } [data-act=left].on em::after { transform: translateX(10px) }
.team { margin-top: 6px } .team h4 { display: flex; justify-content: space-between; margin: 0; padding: 6px 6px 4px; font-size: 10px; font-weight: 600; letter-spacing: .09em; color: var(--c, #8fb2c6) }
.tr { display: grid; grid-template-columns: 24px minmax(0, 1fr) 46px 26px 26px; align-items: center; gap: 4px; height: 24px; padding: 0 6px; border-radius: 6px; font-size: 12px; font-variant-numeric: tabular-nums }
.tr.h { height: 18px; font-size: 9.5px; letter-spacing: .08em; color: #8fb2c6 } .tr span:nth-child(n+3) { text-align: right }
.tr .rk { font-size: 10px; color: #8fb2c6 } .tr .nm { overflow: hidden; text-overflow: ellipsis; white-space: pre } .tr .nm i { font-style: normal; color: #8fb2c6 }
.tr.me { background: rgba(118,255,51,.1); color: #c4ff9e } .tr.gone { opacity: .45 }`;
  const ICONS = { x: 'M4 4l8 8M12 4l-8 8', down: 'M3.5 6l4.5 4.5L12.5 6', players: 'M8 7.600a2.800 2.800 0 1 0 0-5.600a2.800 2.800 0 0 0 0 5.600zM2.800 14c0-2.600 2.300-4.200 5.200-4.200s5.200 1.600 5.200 4.200',
    star: 'M8 1.900l1.800 3.800 4.100.5-3 2.900.8 4.100L8 11.200l-3.700 2 .8-4.100-3-2.900 4.100-.5z', pen: 'M10.500 2.500l3 3L6 13H3v-3z', bin: 'M3 4.500h10M6.500 4.500V3h3v1.500M4.500 4.500l.7 9h5.600l.7-9', filter: 'M2.500 3.500h11l-4.300 5v4.300l-2.400 1.200V8.500z',
    replays:'M2 7a6.1 6.1 0 1 1 1.5 5M1.5 3.5V7H5M7 5.7l3.6 2.4L7 10.5Z',
    library:'M2 2.5h12v11H2zM5 3v10M11 3v10M2 6h3m-3 4h3m6-4h3m-3 4h3',
    events:'M9.3 1 2.6 9h5L6.7 15l6.7-8h-5z', bookmark:'M3.5 2h9v12L8 11l-4.5 3z',
    search:'M11.5 6.8a4.9 4.9 0 1 1-9.8 0 4.9 4.9 0 0 1 9.8 0ZM10.4 10.4 14 14',
    disk:'M2 9l2-6h8l2 6v4H2ZM2 9h12m-3 2h.4', play:'M4 2.5v11L13 8Z',
    hit:'M2.6 8a5.4 5.4 0 1 1 10.8 0A5.4 5.4 0 1 1 2.6 8ZM8 1v3m0 8v3M1 8h3m8 0h3m-6.5 0h1',
    multi:'M8.2 1c.7 4.6-4.4 5.3-3.1 8.3C3.9 8.8 3.3 8 3.2 7c-2.2 4.8 1.8 8.2 5.4 7.7 4.8-.5 6.6-5.8 3.4-10.2.1 1.9-.6 2.3-1.3 2.8C11.3 4.4 10.1 2.7 8.2 1Z',
    gold:'M1.5 5 8 1.5 14.5 5v6L8 14.5 1.5 11ZM1.5 5 8 8.5 14.5 5M8 8.5v6M4.6 3.4l6.5 3.5v2',
    clip:'M1.5 3.5h9v9h-9zM10.5 6l4-2v8l-4-2', flag:'M3 15V2c4-3 6 3 11 0v7C9 12 7 6 3 9'
  };
  const icon = (n) => `<svg aria-hidden="true" viewBox="0 0 16 16"><path d="${ICONS[n]}"/></svg>`;
  const GROUPS = [['all', 'Default'], ['fav', 'Favourites'], ['friends', 'Friends']];
  const SHOWS = [['showLeft', 'Battles you left'], ['showZero', 'Score 0'], ['showOther', 'Other accounts']]; // (the filter: shown or not, kept with the panel's switches)
  const leftOf = (c) => !c.result || c.result === 'left', zeroOf = (c) => !!c.mine && c.mine.score === 0; // (left: the match history's rule, no result = left)
  const T = o.T || {}, carry = T.carry || {}, legacy = !!T.legacy;
  const sw = { open: !!o.alone || !!(T.shelf && T.shelf.open), group: (T.shelf && T.shelf.group) || 'all', auto: !!(T.shelf && T.shelf.auto), repeat: !!(T.shelf && T.shelf.repeat), shuffle: !!(T.shelf && T.shelf.shuffle), showLeft: !(T.shelf && T.shelf.showLeft === false), showZero: !(T.shelf && T.shelf.showZero === false), showOther: T.shelf?.showOther !== false };
  const S = { cards: null, limit: 0, armed: null, armT: 0, pop: null, left: new Set(), edit: null, busy: null, failed: new Map(), flash: '', flashT: 0, drawn: null, played: new Set([...(carry.played || []), ...(o.id ? [o.id] : [])]), menu: '', category: carry.category || '', shownTo: null, seen: false };
  const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' });
  host.setAttribute('data-tk-replay', '');
  root.innerHTML = `<style>${CSS}</style><div class="panel"><div class="head"><div class="top"><div class="shelfTitle">${icon('replays')}<b>Replays</b>
<div class="types"><button type="button" data-act="category" aria-expanded="false" aria-controls="battleTypes"><span>All battles</span>${icon('down')}</button><div class="typeMenu" id="battleTypes" role="group" aria-label="Battle type" hidden></div></div>
</div><div data-act="filter">${icon('filter')}</div>${o.alone ? '' : `<div data-act="x">${icon('x')}</div>`}<div class="fmenu"><h5>SHOW</h5>${SHOWS.map(([k, t]) => `<div data-act="f" data-f="${k}"><em></em>${t}<u></u></div>`).join('')}</div></div>
<div class="row"><div data-act="group"><span></span>${icon('down')}</div><label class="find">${icon('search')}<input type="text" aria-label="Search replays" placeholder="Search" maxlength="40" spellcheck="false" autocomplete="off"></label><div class="gmenu">${GROUPS.map(([k, t]) => `<div data-act="g" data-g="${k}">${t}<u></u></div>`).join('')}</div></div></div>
<div class="list"></div><div class="videoState" hidden></div><div class="foot"><div class="used">${icon('disk')}<span></span></div><span class="flash"></span></div></div><div class="pop"></div>`;
  const q = (s) => root.querySelector(s);
  const typeButton = q('[data-act=category]'), typeMenu = q('.typeMenu');
  const el = { list: q('.list'), find: q('input'), group: q('[data-act=group] span'), gmenu: q('.gmenu'), gs: [...root.querySelectorAll('[data-act=g]')], filter: q('[data-act=filter]'), fmenu: q('.fmenu'), fs: [...root.querySelectorAll('[data-act=f]')], used: q('.used span'), flash: q('.flash'), pop: q('.pop'), panel: q('.panel') };
  el.find.value = typeof carry.search === 'string' ? carry.search : '';
  const typedNow = () => String(el.find.value || '').trim().toLowerCase();
  el.find.addEventListener('input', () => { S.drawn = null; render(); });
  // The main-menu picker is always visible here. Its open state must never carry over to playback.
  const keepSw = () => { o.say('shelf', JSON.stringify(o.alone ? { ...sw, open: false } : sw)); };

  // what the cards say
  const clockOf = (ms) => { const s = Math.max(0, Math.round((ms || 0) / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
  const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }), HOUR = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
  function whenOf(t) {
    const d = new Date(t), today = new Date(wall()), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), n = Math.round((day(today) - day(d)) / 864e5);
    return n === 0 ? `today ${HOUR.format(d)}` : n === 1 ? `yesterday ${HOUR.format(d)}` : `${DAY.format(d)}, ${HOUR.format(d)}`;
  }
  const nth = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
  /** A team's look for the viewer: blue = his team (Legacy Team Colors: Bravo), red = the other one, as everywhere in the replay. */
  const side = (c, team) => ((legacy ? team === 'TEAM_B' : team === c.team) ? 'b' : 'r');
  const RES = { win: '#76ff33', loss: '#ff6666', draw: 'rgba(232,242,248,.5)', left: 'rgba(232,242,248,.25)' };
  const sizeOf = (b) => (!(b > 0) ? '' : b < 1e6 ? `${Math.max(1, Math.round(b / 1e3))} KB` : b < 1e7 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e6)} MB`); // (a card's file)
  const mb = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(b >= 1e10 ? 0 : 1)} GB` : `${Math.max(b > 0 ? 1 : 0, Math.round(b / 1e6))} MB`);
  const add = (p, tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; p.append(x); return x; };

  const btn = (parent, label, action, cls) => {
    const b = add(parent, 'button', cls, label);
    b._momentAction = action; // replay input is captured on the window, before the button
    return b;
  };
  const status = q('.videoState'), message = add(status, 'b');
  const cancel = btn(status, 'Cancel', () => o.invoke('tk:rp-export-cancel'), 'cancel');
  const openFile = btn(status, 'Open file', async () => {
    const state = video;
    if (!state?.openId) return;
    openFile.disabled = true;
    let opened = false;
    try { opened = await o.invoke('tk:rp-export-open', state.openId); } catch { /* show the failure below */ }
    if (video === state) videoState(opened ? null : { text: 'Could not open the saved MP4', done: true });
  }, 'openFile');
  const progress = add(status, 'progress');
  progress.max = 100;
  let video = null;
  function videoState(state) {
    video = state;
    status.hidden = !state;
    if (!state) return;
    message.textContent = state.text + (state.percent == null ? '' : ' · ' + state.percent + '%');
    progress.hidden = cancel.hidden = !!state.done;
    openFile.hidden = !state.done || !state.openId;
    openFile.disabled = false;
    if (state.percent == null) progress.removeAttribute('value');
    else progress.value = state.percent;
    if (state.done) later(() => { if (state === video) videoState(null); }, state.openId ? 10000 : 5000);
  }
  videoState(T.exportState);
  const download = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v8m-3-3 3 3 3-3M2 10v3h12v-3"/></svg>';
  let setup = null, saved = T.exportOptions, exportRequest = 0;
  function closeExport() {
    exportRequest++;
    if (!setup) return;
    setup.remove();
    setup = null;
    el.panel.inert = false;
    o.changed();
  }
  async function supportedProfiles() {
    if (!window.VideoEncoder || !window.AudioEncoder) return [];
    const audio = await window.AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000,
    });
    if (!audio.supported) return [];
    const results = await Promise.all(T.exportProfiles.map(async p => {
      const { supported } = await window.VideoEncoder.isConfigSupported({
        codec: p.codec, width: p.width, height: p.height, framerate: p.fps,
        bitrate: p.mbps[saved.quality] * 1000000, latencyMode: 'quality',
      }).catch(() => ({}));
      return supported && p;
    }));
    return results.filter(Boolean);
  }
  async function exportForm(id, item) {
    if (video && !video.done) return flash('An export is already running');
    const request = ++exportRequest;
    const profiles = await supportedProfiles().catch(() => []);
    if (request !== exportRequest || (video && !video.done)) return;
    if (!profiles.length) return flash('MP4 encoding unavailable');
    outside();
    const card = S.cards?.find(c => c.id === id);
    const duration = item ? item.end - item.at : card?.len;
    const match = (p, v) => p.height === v.height && p.encoder === v.encoder && p.fps === v.fps;
    const initial = profiles.find(p => match(p, saved)) || profiles.find(p => p.height === 1080 && p.fps === 60) || profiles[0];
    const choice = { height: initial.height, fps: initial.fps, encoder: initial.encoder, quality: saved.quality };
    el.panel.inert = true;
    setup = add(root, 'div', 'exportShade');
    const form = add(setup, 'div', 'exportForm');
    const title = item ? 'Export clip' : 'Export replay';
    form.setAttribute('role', 'dialog');
    form.setAttribute('aria-label', title);
    const head = add(form, 'header');
    add(head, 'span').innerHTML = download + title;
    const close = btn(head, '', closeExport, 'exportClose');
    close.innerHTML = icon('x');
    close.setAttribute('aria-label', 'Cancel export');
    const viewLabel = item && (item.clipId ? 'Saved camera' : 'Recorder view');
    add(form, 'div', 'exportInfo', [duration && clockOf(duration), viewLabel, card?.map, item?.note || card?.mode].filter(Boolean).join(' · '));
    if (!item) {
      const roster = card?.players || [];
      const me = roster.find(p => p.me);
      const select = add(add(form, 'label', 'exportView', 'Player view'), 'select');
      add(select, 'option', '', me?.name ? 'Recorder · ' + me.name : 'Recorder').value = '';
      const players = roster.filter(p => !p.me && p.viewId && p.name).sort((a, b) => a.name.localeCompare(b.name));
      for (const p of players) add(select, 'option', '', p.clan ? '[' + p.clan + '] ' + p.name : p.name).value = p.viewId;
      select.disabled = !players.length;
      select.addEventListener('change', () => { choice.player = select.value; });
    }
    const controls = [];
    function group(key, label, values, names) {
      const heading = add(form, 'div', 'exportLabel', label);
      const row = add(form, 'div', 'exportChoices');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', label);
      values.forEach((value, i) => {
        const button = btn(row, names[i], () => { choice[key] = value; refreshOptions(); });
        controls.push({ key, value, button });
      });
      return heading;
    }
    const values = key => [...new Set(T.exportProfiles.map(p => p[key]))];
    const heights = values('height'), rates = values('fps');
    group('height', 'Resolution', heights, heights.map(h => h === 2160 ? '4K' : h + 'p'));
    group('fps', 'Frame rate', rates, rates.map(n => n + ' fps'));
    const encoders = values('encoder');
    group('encoder', 'Video encoder', encoders, encoders.map(name => name === 'HEVC' ? 'H.265 / HEVC' : name));
    const rate = add(group('quality', 'Quality', [0, 1, 2], ['Standard', 'High', 'Ultra']), 'small');
    const summary = add(form, 'div', 'exportEstimate');
    add(summary, 'span', '', 'MP4 · Constant fps · AAC');
    const size = add(summary, 'b');
    function refreshOptions() {
      for (const { key, value, button } of controls) {
        button.setAttribute('aria-pressed', String(choice[key] === value));
        button.disabled = !profiles.some(p => match(p, { ...choice, [key]: value }));
      }
      const mbps = profiles.find(p => match(p, choice)).mbps[choice.quality];
      rate.textContent = mbps + ' Mbps target';
      size.textContent = duration ? 'Est. ' + mb((mbps + 0.192) * duration * 125) : '';
    }
    refreshOptions();
    btn(form, 'Export MP4', async () => {
      closeExport();
      try {
        const clip = item ? { at: item.at, end: item.end } : null;
        if (item?.clipId) clip.clipId = item.clipId;
        const why = await o.invoke('tk:rp-export', id, clip, choice);
        if (why) flash(why);
        else if (why === '') saved = choice;
      } catch { flash('Could not export MP4'); }
    }, 'exportStart');
    form.tabIndex = -1;
    form.focus({ preventScroll: true });
    o.changed();
  }
  function mp4Button(parent, id, item) {
    const b = btn(parent, '', () => exportForm(id, item), 'mp4');
    b.setAttribute('aria-label', item ? 'Export clip as MP4' : 'Export replay as MP4');
    b.innerHTML = download + 'MP4';
  }
  const nav = add(q('.head'), 'div', 'tools pages');
  const pages = ['Library', 'Events', 'Bookmarks'];
  let page = 'Library', filter = 'All', onlyMine = false, inAt = null, note = '', indexing = false, limit = 80;
  const indexed = new Map(), searches = {};
  let returnTo = null, runsOpen = false;
  function refresh() { limit = 80; el.list.scrollTop = 0; render(true); }
  function showPage(name) {
    if (S.edit || S.pop) outside();
    const restore = page === 'Moments' && returnTo?.page === name ? returnTo : null;
    returnTo = name === 'Moments' ? { page, limit, scroll: el.list.scrollTop } : null;
    S.armed = null;
    searches[page] = el.find.value;
    page = name;
    if (page !== 'Moments') el.find.value = searches[page] || '';
    el.find.placeholder = page === 'Events' ? 'Search map or player' : page === 'Bookmarks' ? 'Search name or map' : 'Search';
    limit = restore?.limit ?? 80;
    render(true);
    el.list.scrollTop = restore?.scroll ?? 0;
  }
  for (const name of pages) {
    const tab = btn(nav, '', () => showPage(name), page === name ? 'chosen' : '');
    tab.innerHTML = icon(name === 'Bookmarks' ? 'bookmark' : name.toLowerCase()) + name;
  }
  // Moments belongs to the playing recording. Keep the browsing tabs stable.
  const momentsButton = o.watch && btn(q('.shelfTitle'), '', () => showPage(returnTo?.page ?? 'Moments'), 'currentMoments');
  if (momentsButton) {
    momentsButton.innerHTML = '<svg aria-hidden="true" viewBox="0 0 16 16"><path d="M2 10v3M5 6v7M8 3v10M11 8v5M14 5v8"/></svg>Moments';
    momentsButton.title = 'Moments in this replay';
  }
  const scope = add(q('.head'), 'div', 'tools scope');
  const labels = { multi: 'Kill streak', capture: 'Capture', gold: 'Gold', return: 'Return', hit: 'Multi-hit', kill: 'Kill', pickup: 'Flag taken', drop: 'Flag dropped' };
  let menuKind = '', menuSign = '';
  const countOptions = new Map(), triggers = new Map();
  const mine = btn(scope, 'Only mine', () => { onlyMine = !onlyMine; refresh(); });
  for (const k of ['All', 'Multi-hit', 'Kill streak', 'Gold']) {
    const split = k === 'Multi-hit' || k === 'Kill streak';
    const group = split ? add(scope, 'div', 'split') : scope;
    triggers.set(k, btn(group, k, () => { filter = k; openCounts(''); refresh(); }));
    if (!split) continue;
    const arrow = btn(group, '', () => openCounts(menuKind === k ? '' : k), 'arrow');
    arrow.setAttribute('aria-label', k + ' counts');
    arrow.setAttribute('aria-expanded', 'false');
    // Exclusions are independent of the selected category. Newly indexed counts start checked.
    countOptions.set(k, { arrow, values: new Set(), excluded: new Set() });
  }
  const amounts = add(scope, 'div', 'amounts');
  amounts.setAttribute('role', 'group');
  scope.addEventListener('focusout', e => {
    if (!scope.matches(':hover') && !scope.contains(e.relatedTarget)) openCounts('');
  });
  function openCounts(kind) {
    if (kind && (S.menu || page !== 'Events')) return;
    if (menuKind !== kind) {
      if (menuKind) countOptions.get(menuKind).arrow.setAttribute('aria-expanded', 'false');
      menuKind = kind;
      amounts.classList.toggle('open', !!kind);
      if (!kind) return;
      const { arrow } = countOptions.get(kind);
      arrow.setAttribute('aria-expanded', 'true');
      amounts.setAttribute('aria-label', kind + ' counts');
      amounts.style.left = Math.min(arrow.offsetLeft + arrow.offsetWidth / 2, scope.clientWidth - 65) + 'px';
      amounts.scrollTop = 0;
    }
    if (kind) drawCounts();
  }
  function drawCounts() {
    const { values, excluded } = countOptions.get(menuKind);
    const unit = menuKind === 'Multi-hit' ? ' tanks' : ' kills';
    const options = [...values].sort((a, b) => a - b);
    const sign = JSON.stringify([menuKind, options]);
    // Keep the checkboxes in place while the user changes several counts.
    if (sign !== menuSign) {
      menuSign = sign;
      amounts.textContent = '';
      if (!options.length) add(amounts, 'div', 'caption', 'No matches here');
      else for (const value of [0, ...options]) {
        const b = btn(amounts, value ? value + unit : 'All counts', () => {
          const targets = value ? [value] : options;
          const enable = targets.some(n => excluded.has(n));
          for (const n of targets) {
            if (enable) excluded.delete(n); else excluded.add(n);
          }
          refresh();
        });
        b.setAttribute('role', 'checkbox');
      }
    }
    if (!options.length) return;
    const off = options.filter(n => excluded.has(n)).length;
    amounts.children[0].setAttribute('aria-checked', off === 0 ? 'true' : off === options.length ? 'false' : 'mixed');
    options.forEach((value, i) => amounts.children[i + 1].setAttribute('aria-checked', String(!excluded.has(value))));
  }
  function playTime(b, time) {
    const stamp = add(b, 'span', 'at');
    stamp.innerHTML = icon('play');
    stamp.append(time);
  }
  function playEntry(b, symbol, label, name, time, metadata) {
    add(b, 'span', 'glyph').innerHTML = icon(symbol);
    const line = add(b, 'span', 'primary');
    add(line, 'b', '', label);
    if (name) add(line, 'span', 'subject', name);
    if (time) playTime(b, time);
    if (metadata) add(b, 'span', 'metadata', metadata);
    b.setAttribute('aria-label', [label, name, time, metadata].filter(Boolean).join(' · '));
    if (name) line.title = name;
  }
  function pointPlay(id, point) {
    if (id !== o.id) return play(id, false, point);
    if (!o.watch?.ready()) return flash('Still loading');
    o.watch.play(Array.isArray(point) ? point : [point]);
    setOpen(false);
  }
  function showMoments() {
    const m = o.T.moments, w = o.watch, data = w.data, list = el.list;
    const time = t => clockOf(Math.max(0, t - m.from));
    if (m.reel.length) {
      const reel = btn(list, '', () => pointPlay(o.id, m.reel), 'moment highlights');
      reel.innerHTML = icon('play') + 'Play highlights';
      add(reel, 'span', 'count', m.reel.length);
    }
    const current = S.cards.find(c => c.id === o.id);
    const activity = add(list, 'div', 'activity');
    const head = add(activity, 'div', 'caption heatHead');
    add(head, 'span', '', [current?.map || 'Battle activity', current?.mode].filter(Boolean).join(' · '));
    const range = add(head, 'span');
    const chart = add(activity, 'div', 'heat'), peak = Math.max(...m.heat, 1);
    const detail = add(activity, 'div', 'heatInfo');
    // Keep the same three rows even when the interval has no player or second play.
    const who = add(detail, 'div', 'who');
    const badge = add(who, 'span', 'team'), player = add(who, 'span', 'player'), start = add(who, 'span', 'seek');
    const action = add(detail, 'div', 'play'), also = add(detail, 'div', 'also');
    const hint = add(also, 'small'), secondary = add(also, 'span');
    const boundary = i => Math.round(m.from + (T.tape.end - m.from) * i / m.heat.length);
    function showPreview({ interval, team, name, seek, title, extra }) {
      range.textContent = interval;
      badge.textContent = team;
      badge.style.color = team === 'Blue' ? '#84c5ff' : '#ff9489';
      player.textContent = name || (team ? '' : 'Timeline');
      start.textContent = seek ? '▶ ' + seek : '';
      action.textContent = title;
      hint.textContent = extra ? 'Also here' : seek ? '' : 'Click to watch it';
      secondary.textContent = extra;
    }
    function resetPreview() {
      showPreview({ interval: '', team: '', title: 'Hover over a bar to preview the play', extra: '' });
    }
    function describe(e) {
      if (!e) return 'No recorded events';
      switch (e.kind) {
        case 'hit': return 'Hit ' + e.n + ' tanks with one shot';
        case 'multi': return e.n + '-kill streak in ' + (e.end - e.at < 1000 ? 'under a second' : Math.round((e.end - e.at) / 100) / 10 + ' s');
        case 'kill': return e.victim ? 'Destroyed ' + e.victim : 'Destroyed an enemy tank';
        case 'pickup': return 'Picked up the flag';
        case 'drop': return 'Dropped the flag';
        case 'capture': return 'Captured the flag';
        case 'return': return e.id ? 'Returned the flag' : 'Flag returned to base';
        case 'gold': return e.id ? 'Collected a gold box' : 'Gold box collected';
        default: return labels[e.kind] || 'Battle activity';
      }
    }
    resetPreview();
    m.heat.forEach((v, i) => {
      const at = boundary(i), bin = m.bins?.[i], play = bin?.top;
      // Seek just before the featured event even in a long interval. Empty
      // bars remain ordinary time jumps and leave the camera alone.
      const point = { at: play ? Math.max(m.from, play.at - 3000) : at };
      if (play?.id) point.id = play.id;
      const b = btn(chart, '', () => pointPlay(o.id, point));
      const side = play?.side, blue = (side === 1) !== (legacy && T.tape.alfa);
      const team = side ? (blue ? 'Blue' : 'Red') : '';
      const interval = time(at) + ' – ' + time(boundary(i + 1));
      const name = play?.name || (play?.mine ? 'You' : play?.id ? 'Unknown player' : '');
      const title = describe(play), seek = 'Play from ' + time(point.at);
      const other = bin?.other;
      const extra = other ? [other.id !== play.id && other.name, describe(other)].filter(Boolean).join(' · ') : '';
      b.style.setProperty('--ink', side ? (blue ? '#4aa3ff' : '#ff695c') : play ? '#b5c8d6' : '#466376');
      b.style.setProperty('--level', (6 + 94 * Math.sqrt(v / peak)) + '%');
      b.setAttribute('aria-label', [interval, team, name, title, seek, extra].filter(Boolean).join(', '));
      const preview = () => showPreview({ interval, team, name, seek, title, extra });
      b.addEventListener('mouseenter', preview);
      b.addEventListener('focus', preview);
      b.addEventListener('blur', resetPreview);
    });
    chart.addEventListener('mouseleave', resetPreview);
    if (m.deliveries?.length) {
      const runs = add(list, 'details', 'flagRuns');
      runs.open = runsOpen;
      runs.addEventListener('toggle', () => { runsOpen = runs.open; });
      const toggle = add(runs, 'summary');
      toggle.innerHTML = icon('flag') + 'Flag runs';
      add(toggle, 'span', 'count', m.deliveries.length);
      for (const run of m.deliveries) {
        const names = [run, ...run.changes].map(x => T.tape.names?.[x.id] || 'Carrier');
        const row = btn(runs, '', () => pointPlay(o.id, run), 'moment run');
        playTime(row, time(run.pickup) + ' – ' + time(run.capture));
        add(row, 'span', 'carriers', names.join(' → '));
      }
    }
    const controls = add(list, 'div', 'tools create');
    const field = add(controls, 'input', 'momentNote');
    field.placeholder = 'Optional bookmark or clip name'; field.maxLength = 100; field.value = note;
    field.setAttribute('aria-label', field.placeholder);
    field.addEventListener('input', () => { note = field.value; });
    function keep(clip) {
      if (!w.ready()) return flash('Still loading');
      if (data.items.length >= 100) return flash('100 saved moments');
      const now = w.now();
      if (clip && now <= inAt) return flash('Seek past the start first');
      data.items.push({ at: clip ? inAt : now, end: clip ? now : 0, note: note.trim(), ...(clip ? w.finishClip(now) : {}) });
      data.items.sort((a, b) => a.at - b.at);
      note = ''; if (clip) inAt = null;
      w.save(); render(true);
    }
    const pin = btn(controls, '', () => keep(false), 'pin');
    pin.innerHTML = icon('bookmark') + 'Add bookmark';
    const cut = btn(controls, '', () => {
      if (!w.ready()) return flash('Still loading');
      inAt = inAt == null ? w.now() : null;
      w.beginClip(inAt);
      render(true);
    }, 'cut');
    cut.innerHTML = icon(inAt == null ? 'clip' : 'x');
    cut.append(inAt == null ? 'Set clip start' : 'Cancel ' + time(inAt));
    if (inAt != null) btn(controls, 'End & save', () => keep(true), 'saveClip');
    add(list, 'div', 'caption clipHint', 'Clips need the original replay. Export as MP4 to keep a separate video.');
    for (const item of data.items) bookmarkRow(o.id, data, item);
  }
  function bookmarkRow(id, data, item, card) {
    const current = id === o.id && o.watch;
    const from = current ? T.moments.from : data.from;
    const kind = item.end ? 'Clip' : 'Bookmark';
    // Older entries without a round offset still play at their exact tape times.
    const at = Number.isFinite(from) ? clockOf(item.end ? item.at - from : Math.floor((item.at - from) / 1000) * 1000) : '';
    const time = at ? at + (item.end ? ' – ' + clockOf(item.end - from) : '') : item.end ? clockOf(item.end - item.at) + ' long' : '';
    const symbol = kind.toLowerCase();
    const row = add(el.list, 'div', 'tools saved entry ' + symbol);
    const play = btn(row, '', () => pointPlay(id, item), 'moment');
    const numbered = !item.end && /^Bookmark \d+$/.test(item.note);
    playEntry(play, symbol, numbered ? item.note : kind, numbered ? '' : item.note, time, card && [card.map, whenOf(card.start)].filter(Boolean).join(' · '));
    if (card) {
      play.disabled = !!card.why;
      if (card.why) play.title = card.why;
    }
    if (item.end > item.at && !card?.why) mp4Button(row, id, item);
    const remove = btn(row, '', async () => {
      remove.disabled = true;
      try {
        if (!current && !await o.invoke('tk:rp-remove-bookmark', id, item)) {
          flash('Could not remove this ' + kind.toLowerCase());
          return;
        }
        const i = data.items.indexOf(item);
        if (i >= 0) data.items.splice(i, 1);
        if (current) o.watch.save();
        render(true);
      } catch { flash('Could not remove this ' + kind.toLowerCase()); }
      finally { remove.disabled = false; }
    }, 'forget');
    remove.innerHTML = icon('bin');
    remove.setAttribute('aria-label', 'Remove ' + kind.toLowerCase() + (at ? ' at ' + at : '') + (card && item.note ? ' · ' + item.note : ''));
    remove.title = 'Remove ' + kind.toLowerCase() + '. Keep the replay.';
  }
  function showBookmarks(cards) {
    const query = typedNow();
    let n = 0;
    for (const c of cards) {
      const data = c.id === o.id && o.watch ? o.watch.data : c.bookmarks;
      for (const item of data?.items || []) {
        if (query && ![item.note, c.map, c.mode, item.end ? 'clip' : 'bookmark'].some(v => String(v || '').toLowerCase().includes(query))) continue;
        if (++n <= limit) bookmarkRow(c.id, data, item, c);
      }
    }
    if (n > limit) btn(el.list, 'Show more', () => { limit += 80; render(true); }, 'moment more');
    if (!n) emptyResults('bookmark', query ? 'No matching bookmarks or clips.' : 'Mark a moment during battle or save a bookmark or clip in Moments.');
  }
  function emptyResults(symbol, text) {
    const blank = add(el.list, 'div', 'empty');
    blank.innerHTML = icon(symbol);
    blank.append(text);
  }
  async function indexNext() {
    if (indexing || !S.cards) return;
    indexing = true;
    try {
      while (page === 'Events' && (sw.open || o.alone)) {
        const c = eventCards(view()).find(x => !x.why && !indexed.has(x.id));
        if (!c) break;
        let result;
        try { result = c.id === o.id ? o.T.moments : await o.invoke('tk:rp-events', c.id); } catch { /* one bad file */ }
        indexed.set(c.id, Array.isArray(result?.events) ? result : null);
        if (page === 'Events') render(true);
      }
    } finally { indexing = false; }
  }
  function eventCards(cards) {
    return onlyMine ? cards.filter(c => !c.otherAccount && c.origin === 'own') : cards;
  }
  function showEvents(cards) {
    const list = el.list, query = typedNow();
    for (const { values } of countOptions.values()) values.clear();
    let n = 0, todo = 0, failed = 0;
    for (const c of eventCards(cards)) {
      const info = indexed.get(c.id);
      if (!info) { if (c.why || indexed.has(c.id)) failed++; else todo++; continue; }
      for (const e of info.events) {
        if (onlyMine && !e.mine) continue;
        const label = e.kind === 'multi' ? e.n + '-kill streak' : e.kind === 'hit' ? 'Multi-hit · ' + e.n + ' tanks' : labels[e.kind];
        const what = label + (e.name ? ' · ' + e.name : '');
        if (query && ![c.map, c.mode, what].some(v => String(v).toLowerCase().includes(query))) continue;
        const counts = countOptions.get(labels[e.kind]);
        counts?.values.add(e.n);
        if (filter !== 'All' && labels[e.kind] !== filter) continue;
        if (counts?.excluded.has(e.n)) continue;
        if (++n > limit) continue;
        const point = { at: e.at - 4000, id: e.id };
        const b = btn(list, '', () => pointPlay(c.id, point), 'moment entry event ' + e.kind);
        playEntry(b, e.kind, label, e.name, clockOf(e.at - info.from), c.map + '  ·  ' + whenOf(c.start));
        b.disabled = !!c.why;
      }
    }
    if (menuKind) drawCounts();
    if (n > limit) btn(list, 'Show more', () => { limit += 80; render(true); }, 'moment more');
    if (todo) { add(list, 'div', 'caption', 'Scanning ' + todo + ' more…'); indexNext(); }
    else if (!n) emptyResults('events', onlyMine && sw.group === 'friends' ? 'Turn off Only mine to see friends’ events.' : 'No matches in this group.');
    if (failed) add(list, 'div', 'caption', failed + ' unavailable');
  }
  const inGroup = (c, group) => group === 'friends' ? c.origin === 'friend' : c.origin === 'own' && (group !== 'fav' || c.fav);
  // Cards use the singular label. Match History groups these as PRO battles.
  const categoryOf = c => c.type === 'PRO battle' ? 'PRO battles' : c.type || 'Other';
  const groupCards = () => (S.cards || []).filter(c => inGroup(c, sw.group));
  const byCategory = cards => S.category ? cards.filter(c => categoryOf(c) === S.category) : cards;
  let typeSign = '';
  function drawTypes(cards) {
    const counts = new Map();
    for (const card of cards) {
      const key = categoryOf(card);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const sign = JSON.stringify([S.category, [...counts]]);
    if (sign === typeSign) return; // Keep focus and scroll while Events is scanning.
    typeSign = sign;
    const types = [...counts.keys()].sort((a, b) => (b === 'Matchmaking') - (a === 'Matchmaking')
      || (a === 'Other') - (b === 'Other') || counts.get(b) - counts.get(a));
    typeMenu.textContent = '';
    for (const key of ['', ...types]) {
      const option = add(typeMenu, 'button', '', key || 'All battles');
      option.dataset.act = 'cat';
      option.dataset.category = key;
      option.setAttribute('aria-pressed', String(S.category === key));
      add(option, 'u', '', key ? counts.get(key) : cards.length);
    }
  }
  /** Shared by the library, event index, bookmarks and playback queue. */
  function view(cards = byCategory(groupCards())) {
    // Opening Moments should leave the autoplay queue on the same library search.
    const x = (returnTo?.page ?? page) === 'Library' ? typedNow() : '';
    return cards.filter((c) => c.id === o.id || ((sw.showOther || !c.otherAccount) && (sw.showLeft || !leftOf(c)) && (sw.showZero || !zeroOf(c))))
      .filter((c) => !x || [c.map, c.mode, c.type, c.note, ...c.players.map((p) => p.name), ...c.players.map((p) => p.clan)].some((t) => t && String(t).toLowerCase().includes(x)));
  }
  const playable = (c) => !c.why && !S.failed.has(c.id) && c.id !== o.id;
  /**
   * What Autoplay plays next (his frame: "the replay one below it in the panel", after the last one the first; the rest left to the sketch): the first playable card
   * below the playing one in the view; the playing one not in it: the view's first; Shuffle: one drawn by chance, none twice until all were. Repeat on, Autoplay off,
   * nothing else playable: none.
   */
  function nextCard(cards) {
    if (!sw.auto || sw.repeat || o.alone) return null;
    const l = cards || view(), can = l.filter(playable);
    if (!can.length) return null;
    if (sw.shuffle) {
      if (S.drawn && can.some((c) => c.id === S.drawn)) return can.find((c) => c.id === S.drawn);
      let fresh = can.filter((c) => !S.played.has(c.id));
      if (!fresh.length) { S.played = new Set(o.id ? [o.id] : []); fresh = can; } // (all were played: drawn anew)
      const c = fresh[Math.floor(Math.random() * fresh.length)];
      S.drawn = c.id;
      return c;
    }
    const i = l.findIndex((c) => c.id === o.id);
    if (i < 0) return can[0];
    for (let k = 1; k <= l.length; k++) { const c = l[(i + k) % l.length]; if (playable(c)) return c; }
    return null;
  }

  function cardEl(c, next) {
    const d = document.createElement('div'), mine = c.id === o.id, bad = !mine && (!!c.why || S.failed.has(c.id));
    d.className = `card${mine ? ' playing' : ''}${bad ? ' bad' : ''}${next ? ' next' : ''}${S.busy === c.id ? ' busy' : ''}`;
    d.dataset.id = c.id;
    const pic = add(d, 'div', 'pic');
    pic.style.setProperty('--res', c.result === 'dm' ? (c.place === 1 ? '#ffd23f' : 'transparent') : RES[c.result] || 'transparent');
    add(pic, 'div', 'tile', c.map || 'Replay');
    if (c.pic) { const img = document.createElement('img'); img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.addEventListener('error', () => img.remove()); img.src = c.pic; pic.append(img); }
    const sc = add(pic, 'div', 'score');
    if (c.dm) { sc.classList.add('dm'); if (c.place) sc.textContent = c.of ? `${nth(c.place)} of ${c.of}` : nth(c.place); }
    else if (c.teams) { add(sc, 'b', side(c, 'TEAM_A'), String(c.teams.A)); add(sc, 'i', '', ':'); add(sc, 'b', side(c, 'TEAM_B'), String(c.teams.B)); }
    if (c.len) add(pic, 'div', 'len', clockOf(c.len));
    const eq = add(pic, 'div', 'eq'); add(eq, 'i'); add(eq, 'i'); add(eq, 'i');
    add(pic, 'div', 'tag', 'NEXT');
    const t = add(d, 'div', 'txt'), line = add(t, 'div', 'replayLine'), t1 = add(line, 'div', 't1', c.map || 'Replay');
    if (c.mode) add(t1, 'span', '', ` ${c.mode}`);
    if (!bad) mp4Button(line, c.id);
    add(t, 'div', 't2', [c.cut ? 'Partial' : '', c.people ? `${c.people}v${c.people}` : '', c.type].filter(Boolean).join(' · ') || '\u00a0');
    add(t, 'div', 't3', [whenOf(c.start), sizeOf(c.size)].filter(Boolean).join(' · ')); // (his words 2026-12-10: no "Round n", the file's size instead)
    if (c.mine) { const t4 = add(t, 'div', 't4', 'Score '); add(t4, 'b', '', String(c.mine.score)); t4.append(' · K/D '); add(t4, 'b', '', `${c.mine.kills} / ${c.mine.deaths}`); }
    const why = bad ? S.failed.get(c.id) || c.why : '';
    if (why) add(t, 'div', 'why', why);
    else if (S.edit === c.id) { const ed = add(t, 'input', 'ed'); ed.maxLength = 60; ed.value = c.note || ''; ed.placeholder = 'A note'; ed.spellcheck = false; }
    else if (c.fav && c.note) add(t, 'div', 'note', c.note);
    const warm = !!hot && hot.id === c.id; // (under the mouse: render())
    if (warm) d.classList.add('hot');
    const b = add(pic, 'div', 'btns'), btn = (act, cls = '') => { const x = add(b, 'b', cls); x.dataset.act = act; x.innerHTML = icon(act); if (warm && hot.act === act) x.classList.add('hot'); return x; };
    if (c.players.length) btn('players', S.pop === c.id ? 'open' : '');
    btn('star', c.fav ? 'on' : '');
    if (c.fav) btn('pen');
    if (!mine) { const x = btn('bin', S.armed === c.id ? 'armed' : ''); if (S.armed === c.id) add(x, 'span', '', 'Sure?'); }
    return d;
  }
  /*
   * The card and the button under the mouse (his report 2026-12-12: "if you click any of the icons on a battle preview image, they all end up flashing once"): a
   * click makes the list anew, and the browser only finds out a moment later that the mouse is over the NEW card: its buttons began unseen and faded in again.
   * So the new card is told at once (class hot, as :hover looks), until the mouse goes somewhere else.
   */
  let hot = null; // ({ id, act })
  const cool = () => { for (const x of root.querySelectorAll('.hot')) x.classList.remove('hot'); };
  el.list.addEventListener('mouseover', (e) => {
    const c = e.target && e.target.closest ? e.target.closest('.card') : null, b = c && e.target.closest('[data-act]'); // (in a card only its buttons have one)
    const now = c ? { id: c.dataset.id, act: b ? b.dataset.act : '' } : null;
    if (hot && (!now || now.id !== hot.id || now.act !== hot.act)) cool();
    hot = now;
  });
  el.list.addEventListener('mouseleave', () => { hot = null; cool(); });
  /** The list as things are (only made anew when something changed: a card under the mouse would lose its click). */
  let drawn = '';
  function render(force = false) {
    const group = groupCards();
    if (S.cards && S.category && !group.some(c => categoryOf(c) === S.category)) S.category = '';
    const selected = byCategory(group);
    const l = view(selected), nx = nextCard(l), sign = JSON.stringify([l.map((c) => [c.id, c.fav, c.note, c.why, c.pic]), nx && nx.id, S.armed, S.edit, S.pop, S.busy, [...S.failed.keys()], sw, legacy]);
    el.group.textContent = GROUPS.find((g) => g[0] === sw.group)[1];
    for (const g of el.gs) { g.classList.toggle('on', g.dataset.g === sw.group); g.querySelector('u').textContent = S.cards ? String(S.cards.filter(c => inGroup(c, g.dataset.g)).length) : ''; }
    typeButton.querySelector('span').textContent = S.category || 'All battles';
    typeButton.classList.toggle('selected', !!S.category);
    typeButton.setAttribute('aria-expanded', String(S.menu === 'category'));
    typeMenu.hidden = S.menu !== 'category';
    if (!typeMenu.hidden) drawTypes(group);
    el.gmenu.classList.toggle('on', S.menu === 'group');
    el.fmenu.classList.toggle('on', S.menu === 'filter');
    el.filter.classList.toggle('open', S.menu === 'filter');
    el.filter.classList.toggle('on', !sw.showLeft || !sw.showZero || !sw.showOther); // (something hidden)
    for (const x of el.fs) { const k = x.dataset.f; x.classList.toggle('on', !!sw[k]); x.querySelector('u').textContent = S.cards ? String(selected.filter(c => k === 'showLeft' ? leftOf(c) : k === 'showZero' ? zeroOf(c) : c.otherAccount).length) : ''; }
    const own = (S.cards || []).filter((c) => c.origin === 'own'), used = own.reduce((s, c) => s + c.size, 0), favs = own.filter((c) => c.fav).reduce((s, c) => s + c.size, 0);
    const space = S.limit ? `${mb(used)} of ${mb(S.limit)}${favs > S.limit ? ' · Favourites alone are over it' : ''}` : mb(used);
    el.used.textContent = S.cards ? `${own.length} replay${own.length === 1 ? '' : 's'} · ${space}` : '';
    el.flash.textContent = S.flash && now() < S.flashT ? S.flash : '';
    o.changed();
    if (sign === drawn && !force && (page === 'Library' || page === 'Moments')) return;
    for (const b of nav.children) {
      b.classList.toggle('chosen', b.textContent === page);
      b.setAttribute('aria-pressed', String(b.textContent === page));
    }
    if (momentsButton) {
      momentsButton.setAttribute('aria-pressed', String(page === 'Moments'));
      momentsButton.title = returnTo ? 'Back to ' + returnTo.page : 'Moments in this replay';
    }
    el.find.disabled = page === 'Moments';
    q('.types').hidden = page === 'Moments';
    q('.row').style.display = el.filter.style.display = page === 'Moments' ? 'none' : '';
    scope.style.display = page === 'Events' ? '' : 'none';
    if (page !== 'Events' || S.menu) openCounts('');
    mine.classList.toggle('chosen', onlyMine);
    mine.setAttribute('aria-pressed', String(onlyMine));
    for (const [k, b] of triggers) {
      b.classList.toggle('chosen', filter === k);
      b.setAttribute('aria-pressed', String(filter === k));
      const counts = countOptions.get(k);
      if (counts) {
        counts.arrow.classList.toggle('chosen', filter === k);
        counts.arrow.classList.toggle('filtered', !!counts.excluded.size);
      }
    }
    drawn = sign;
    const st = el.list.scrollTop;
    el.list.textContent = '';
    if (!S.cards) { add(el.list, 'div', 'empty', 'Loading…'); return; }
    if (page !== 'Library') {
      if (page === 'Moments') showMoments();
      else if (page === 'Bookmarks') showBookmarks(l);
      else showEvents(l);
      el.list.scrollTop = st;
      return;
    }
    if (!l.length) {
      // (gone: the chosen replays folder can't be reached, a drive that's unplugged: not "none yet")
      add(el.list, 'div', 'empty', sw.group === 'friends' ? 'Replays from friends will be here.' : S.gone ? 'Can\'t reach the replays folder.' : typedNow() ? 'Nothing found' : (!sw.showLeft || !sw.showZero || !sw.showOther) && S.cards.some((c) => c.origin === 'own' && (sw.group !== 'fav' || c.fav)) ? 'All hidden by the filter.' : sw.group === 'fav' ? 'No favourites yet: the star on a replay.' : 'No replays yet: switch on Replays in F8 › In battle.');
    } else for (const c of l) el.list.append(cardEl(c, !!nx && nx.id === c.id));
    el.list.scrollTop = st;
    const ed = S.edit && root.querySelector('.ed');
    if (ed && root.activeElement !== ed) { ed.focus(); if (ed.select) ed.select(); }
    if (S.pop) popDraw();
  }
  /** The playing card in sight (the panel opens, a replay starts). */
  function bring() { const c = root.querySelector('.card.playing'); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'center' }); }
  let latestList = 0;
  async function load() {
    const request = ++latestList;
    try {
      const r = await o.invoke('tk:rp-list');
      if (request !== latestList) return;
      if (r && Array.isArray(r.cards)) { S.cards = r.cards; S.limit = Number(r.limit) || 0; S.gone = r.gone === true; }
      else S.cards = S.cards || [];
    } catch (e) { if (request !== latestList) return; S.cards = S.cards || []; }
    for (const id of [...S.failed.keys()]) if (!S.cards.some((c) => c.id === id)) S.failed.delete(id);
    render(true);
    if (!S.seen && sw.open) { S.seen = true; bring(); }
  }
  function flash(t) { S.flash = t; S.flashT = now() + 3500; render(); later(() => { S.flash = ''; render(); }, 3600); }

  // the players popup: the end screen's players and score, beside the card
  function popDraw() {
    const c = S.cards && S.cards.find((x) => x.id === S.pop), card = root.querySelector(`.card[data-id="${S.pop}"]`);
    if (!c || !card) { S.pop = null; el.pop.classList.remove('on'); return; }
    el.pop.textContent = '';
    const ph = add(el.pop, 'div', 'ph', `${c.map || 'Replay'}${c.mode ? ` ${c.mode}` : ''}`);
    add(ph, 'span', '', whenOf(c.start));
    if (!c.dm && c.teams) { const big = add(el.pop, 'div', 'big'); add(big, 'span', side(c, 'TEAM_A'), 'ALFA'); add(big, 'b', side(c, 'TEAM_A'), String(c.teams.A)); add(big, 'span', '', ':'); add(big, 'b', side(c, 'TEAM_B'), String(c.teams.B)); add(big, 'span', side(c, 'TEAM_B'), 'BRAVO'); }
    // (the match history's rules: somebody gone with no score, kills or deaths didn't play this round, never shown; who left: hidden unless its toggle shows him, greyed)
    const all = c.players.filter((p) => p.me || !p.gone || p.score || p.kills || p.deaths), leftN = all.filter((p) => p.gone && !p.me).length, showLeft = S.left.has(c.id);
    const ps = showLeft ? all : all.filter((p) => p.me || !p.gone);
    if (leftN) { const tg = add(el.pop, 'div', showLeft ? 'on' : '', `Show players who left (${leftN})`); tg.dataset.act = 'left'; add(tg, 'em'); }
    const table = (title, l, look) => {
      const box = add(el.pop, 'div', 'team');
      if (look) box.style.setProperty('--c', look === 'b' ? '#7db4ff' : '#ff8873');
      add(box, 'h4', '', title);
      const h = add(box, 'div', 'tr h'); for (const x of ['', 'PLAYER', 'SCORE', 'K', 'D']) add(h, 'span', '', x);
      for (const p of l.slice().sort((a, b) => b.score - a.score)) {
        const r = add(box, 'div', `tr${p.me ? ' me' : ''}${p.gone ? ' gone' : ''}`);
        add(r, 'span', 'rk', p.rank ? String(p.rank) : '');
        const nm = add(r, 'span', 'nm');
        if (p.clan) add(nm, 'i', '', `[${p.clan}] `);
        nm.append(p.name);
        add(r, 'span', '', String(p.score)); add(r, 'span', '', String(p.kills)); add(r, 'span', '', String(p.deaths));
      }
    };
    if (c.dm || !c.teams) table('PLAYERS', ps, '');
    else for (const tm of ['TEAM_A', 'TEAM_B']) table(tm === 'TEAM_A' ? 'ALFA' : 'BRAVO', ps.filter((p) => p.team === tm), side(c, tm));
    el.pop.classList.add('on');
    // (beside its card, inside the window)
    const r = card.getBoundingClientRect(), h = el.pop.offsetHeight || 300;
    const top = host.getBoundingClientRect ? host.getBoundingClientRect().top || 0 : 0;
    el.pop.style.top = `${Math.round(Math.max(8, Math.min(H() - h - 8, r.top || 0)) - top)}px`;
  }
  function popSet(id) { S.pop = id; if (!id) el.pop.classList.remove('on'); render(true); o.changed(); }

  async function star(c) { const on = !c.fav; c.fav = on; if (!on) { c.note = ''; if (S.edit === c.id) S.edit = null; } render(); if (!(await o.invoke('tk:rp-star', c.id, on))) { c.fav = !on; render(); flash('Not saved'); } }
  async function saveNote(c, text) { S.edit = null; const t = String(text).replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60); if (t === (c.note || '')) { render(); o.changed(); return; } c.note = t; render(); o.changed(); if (!(await o.invoke('tk:rp-note', c.id, t))) flash('Not saved'); }
  async function bin(c, b) {
    if (S.armed !== c.id) { S.armed = c.id; clearTimeout(S.armT); S.armT = later(() => { if (S.armed === c.id) { S.armed = null; render(); } }, 3000); render(); return; } // ("Sure?", armed for 3 s: as the match history's)
    S.armed = null;
    if (await o.invoke('tk:rp-del', c.id)) { S.cards = S.cards.filter((x) => x !== c); if (S.pop === c.id) popSet(null); render(); } else flash('Not deleted');
  }
  /** Plays a card's replay in this window: what plays now goes (the window loads it as any replay). -> '' or why not (the card turns pale, its reason on it). */
  async function play(id, automatic = false, point) {
    if (S.busy || id === o.id) return 'busy';
    S.busy = id; render();
    // The next page reads the saved switches as it starts, before invoke can return here.
    const close = !automatic && !o.alone && sw.open;
    if (o.alone) keepSw();
    else if (close) setOpen(false);
    o.say('carry', JSON.stringify({ speed: o.speed ? o.speed() : 1, search: page === 'Library' ? el.find.value : searches.Library || '', category: S.category, played: [...S.played].slice(-1000) }));
    let why = '';
    try { const r = await o.invoke('tk:rp-open', id, ...(point ? [point] : [])); why = typeof r === 'string' ? r.slice(0, 120) : ''; } catch (e) { why = 'This replay can\'t be played'; }
    S.busy = null;
    if (why && close && !sw.open) setOpen(true);
    if (why) { S.failed.set(id, why.replace(/^This replay (is|can't)/, (m, v) => (v === 'is' ? 'It\'s' : 'Can\'t'))); flash(why); if (S.drawn === id) S.drawn = null; }
    render();
    return why || '';
  }
  /** A click in the panel (its path); true: it was the panel's. */
  function click(way, e) {
    if (!way.includes(host)) return false;
    if (setup && (way[0] === setup || !way.includes(setup))) { closeExport(); return true; }
    const button = way.find(x => x?._momentAction);
    if (menuKind && !way.includes(amounts) && !way.includes(countOptions.get(menuKind).arrow)) openCounts('');
    if (button) {
      if (S.menu) { S.menu = ''; render(); }
      if (!button.disabled) button._momentAction();
      return true;
    }
    const a = way.find((x) => x && x.dataset && x.dataset.act), card = way.find((x) => x && x.classList && x.classList.contains('card'));
    const c = card && S.cards && S.cards.find((x) => x.id === card.dataset.id), act = a && a.dataset.act;
    if (S.menu && act !== S.menu && act !== 'g' && act !== 'f' && act !== 'cat') { S.menu = ''; render(); }
    if (act !== 'bin' && S.armed) { S.armed = null; render(); }
    if (S.edit && !way.some((x) => x && x.classList && x.classList.contains('ed'))) { const ed = root.querySelector('.ed'), cc = S.cards.find((x) => x.id === S.edit); if (ed && cc) saveNote(cc, ed.value); }
    if (act === 'x') { setOpen(false); return true; }
    if (act === 'group' || act === 'filter' || act === 'category') {
      if (S.pop) popSet(null);
      S.menu = S.menu === act ? '' : act;
      render();
      return true;
    }
    if (act === 'cat') {
      S.category = a.dataset.category;
      S.menu = '';
      S.drawn = null;
      refresh();
      typeButton.focus();
      return true;
    }
    if (act === 'f') { const k = a.dataset.f; if (SHOWS.some(([id]) => id === k)) { sw[k] = !sw[k]; S.drawn = null; keepSw(); render(); } return true; }
    if (act === 'g') { sw.group = a.dataset.g; S.menu = ''; S.drawn = null; keepSw(); refresh(); return true; }
    if (act === 'left' && S.pop) { if (S.left.has(S.pop)) S.left.delete(S.pop); else S.left.add(S.pop); popDraw(); return true; }
    if (way.includes(el.pop)) return true;
    if (!c) { if (S.pop) popSet(null); return true; }
    if (act === 'players') { popSet(S.pop === c.id ? null : c.id); return true; }
    if (S.pop) popSet(null);
    if (act === 'star') { star(c); return true; }
    if (act === 'pen') { S.edit = c.id; render(); o.changed(); return true; }
    if (act === 'bin') { bin(c, a); return true; }
    if (way.some((x) => x && x.classList && x.classList.contains('ed'))) return true;
    if (c.id === o.id || c.why || S.failed.has(c.id)) return true; // (the playing one: nothing, his words; one that can't be played: nothing)
    play(c.id);
    e && e.preventDefault && e.preventDefault();
    return true;
  }
  /** A key while typing in the panel (search, a note): Enter / Esc are the panel's; true = it's the panel's (not the replay's). */
  function typedKey(e) {
    const a = root.activeElement;
    if (!a || a.tagName !== 'INPUT') return false;
    if (e.type !== 'keydown') return true;
    if (a.classList.contains('momentNote')) {
      if (e.code === 'Escape') a.blur();
      return true;
    }
    if (a.classList.contains('ed')) {
      const c = S.cards.find((x) => x.id === S.edit);
      if (e.code === 'Escape') { S.edit = null; render(); o.changed(); a.blur && a.blur(); }
      else if (/Enter$/.test(e.code) && c) saveNote(c, a.value);
      return true;
    }
    if (e.code === 'Escape') { if (a.value) { a.value = ''; S.drawn = null; render(); } else a.blur(); return true; }
    if (/Enter$/.test(e.code)) {
      if (page !== 'Library') el.list.querySelector('.moment:not(:disabled)')?.click();
      else { const c = view().find(playable); if (c) play(c.id); }
      return true;
    }
    if (/^F\d/.test(e.code)) return false;
    return true;
  }
  function setOpen(on) {
    if (o.alone) on = true; // (without a replay there's nothing else: it stays)
    if (!on) { closeExport(); openCounts(''); }
    if (!on) { if (S.pop) { S.pop = null; el.pop.classList.remove('on'); } S.menu = ''; if (root.activeElement && root.activeElement.blur) root.activeElement.blur(); }
    if (sw.open !== on) { sw.open = on; keepSw(); }
    host.toggleAttribute('on', on);
    if (on) { S.seen = true; load().then(() => bring()); } // (the list anew each time: a replay recorded or deleted meanwhile)
    o.changed();
  }
  /** A press somewhere else: the popup and the group menu close, a note being written is kept. */
  function outside() {
    closeExport();
    openCounts('');
    if (S.edit) { const ed = root.querySelector('.ed'), c = S.cards && S.cards.find((x) => x.id === S.edit); if (ed && c) saveNote(c, ed.value); else { S.edit = null; render(); } }
    if (S.pop) popSet(null);
    if (S.menu) { S.menu = ''; render(); }
  }
  /** Esc: the popup first, then the group menu, a note being written, the panel. -> was it the panel's? */
  function esc(withPanel = true) {
    if (setup) { closeExport(); return true; }
    if (menuKind) { openCounts(''); return true; }
    if (S.pop) { popSet(null); return true; }
    if (S.menu) { S.menu = ''; render(); return true; }
    if (S.edit) { S.edit = null; render(); o.changed(); return true; }
    if (withPanel && sw.open && !o.alone) { setOpen(false); return true; }
    return false;
  }
  host.toggleAttribute('on', sw.open);
  if (document.documentElement) document.documentElement.append(host);
  load(); // (also closed: Autoplay's next one is known, its tag and its game script made ready ahead)
  return {
    host, root, sw, load, render, click, typedKey, esc, outside, play, setOpen, nextCard, view, bring, videoState,
    isOpen: () => sw.open,
    toggle: () => setOpen(!sw.open),
    /** The popup, the group menu or a note being written is open (Esc closes those first, a countdown waits). */
    configuring: () => !!setup,
    small: () => !!setup || !!menuKind || !!S.pop || !!S.menu || !!S.edit,
    /** Esc would be the panel's (the window doesn't count it towards closing). */
    wantsEsc: () => !!setup || !!menuKind || !!S.pop || !!S.menu || !!S.edit || (sw.open && !o.alone) || (!!root.activeElement && root.activeElement.tagName === 'INPUT' && !!String(root.activeElement.value || '')),
    typing: () => !!root.activeElement && root.activeElement.tagName === 'INPUT',
    /** The playback menu's switches (Autoplay, Repeat, Shuffle). */
    set(k, on) { if (!['auto', 'repeat', 'shuffle'].includes(k)) return; sw[k] = !!on; S.drawn = null; keepSw(); render(); o.changed(); },
    /** A next one that couldn't be opened: pale, its reason on it. */
    failed: (id) => S.failed.has(id),
    /** Where the panel's left edge is now (px; closed: the window's right edge): the bar fits in left of it, also while it slides. */
    edge: () => { const r = host.getBoundingClientRect ? host.getBoundingClientRect() : null; return Math.min(W(), Math.max(0, r && r.width ? r.left : W())); },
    /** Every frame: the playing sign stands while the replay does. */
    tick: () => { const still = !!(o.still && o.still()); if (still !== el.panel.classList.contains('still')) el.panel.classList.toggle('still', still); },
    state: () => ({ open: sw.open, group: sw.group, category: S.category, auto: sw.auto, repeat: sw.repeat, shuffle: sw.shuffle, showLeft: sw.showLeft, showZero: sw.showZero, showOther: sw.showOther, fmenu: S.menu === 'filter', n: S.cards ? S.cards.length : null, shown: view().map((c) => c.id), next: (nextCard() || {}).id || null, pop: S.pop, armed: S.armed, edit: S.edit, failed: [...S.failed.keys()], flash: S.flash, played: [...S.played] }),
  };
}

// The timeline and the manager live in separate shadow roots. The manager
// can also open before the player stylesheet has been initialized.
function replayPanelStyle() {
  return `background:linear-gradient(160deg,#191d23f5,#0e1014f5 50%,#101216ed); backdrop-filter:blur(16px);
    border:1px solid #aebdd333; box-shadow:0 14px 40px #0008,inset 0 1px #ffffff0d;`;
}

/** The window without a replay (the main menu's REPLAYS): only the manager, and "Select a replay to watch" where the replay would be (or why the last one stopped). */
function shelfAlone(T, say, ipc) {
  const ui = { shelf: null };
  const build = () => {
    if (!document.documentElement || !document.body || ui.shelf) return !!ui.shelf;
    const msg = document.createElement('div');
    msg.setAttribute('style', 'position:fixed;left:0;top:0;bottom:0;right:calc(clamp(360px,25vw,440px) + 16px);display:flex;align-items:center;justify-content:center;padding:0 24px;text-align:center;font:500 22px Rubik,"Segoe UI",sans-serif;color:#c9dfec;user-select:none');
    msg.textContent = T.say || 'Select a replay to watch';
    document.body.append(msg);
    let told = null;
    const tell = () => { const on = !!ui.shelf && ui.shelf.wantsEsc(); if (on !== told) { told = on; say('esc', on ? 'on' : 'off'); } };
    ui.shelf = shelfMake({ alone: true, id: '', T, say, invoke: (ch, ...a) => ipc.invoke(ch, ...a), changed: tell });
    const s = ui.shelf;
    s.root.addEventListener('click', (e) => s.click(e.composedPath(), e));
    s.root.addEventListener('keydown', (e) => { if (s.typedKey(e) && (e.code === 'Escape' || /Enter$/.test(e.code))) e.preventDefault(); });
    window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && !s.typing() && s.esc(false)) e.preventDefault(); }, true);
    window.addEventListener('keyup', tell, true); window.addEventListener('focusin', tell, true); window.addEventListener('focusout', () => setTimeout(tell, 0), true);
    window.addEventListener('mousedown', (e) => { if (!e.composedPath().includes(s.host)) s.outside(); });
    ipc.on('tk:rp-changed', () => s.load());
    ipc.on('tk:rp-video-state', (_, state) => s.videoState(state));
    window.__tkReplay = () => ({ alone: true, shelf: s.state() });
    window.__tkReplay.shelf = () => s;
    return true;
  };
  if (!build()) { const mo = new MutationObserver(() => { if (build()) mo.disconnect(); }); mo.observe(document, { childList: true, subtree: true }); }
}
