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
const pump = () => { try { autoStep(); fly(); } catch (e) { oops('fly', e); } if (!running) { drew = false; frames(); } try { if (!running && !look) shoot(); look = false; measure(); filmStep(); } catch (e) { oops('film', e); } try { draw(); } catch (e) { oops('bar', e); } real.raf(pump); };
real.raf(pump);
// (nothing is drawn while it jumps: the game skips its whole picture, patch replayDraw; what's drawn elsewhere goes nowhere)
window.__tkRpSkip = () => running;
// (patch replayLook: the game's frame limit counts the replay's time)
let look = false; // (the camera moved while it stands still: this frame is drawn anyway)
window.__tkRpLook = () => look || (!running && rate > 0 && rate < 1);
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
const pos = () => (started == null ? 0 : vNow() - started);
const bytesOf = (i) => tape.bytes.slice(tape.at[i], tape.at[i + 1]);
const num = (b, at = 0) => b[at] * 16777216 + b[at + 1] * 65536 + b[at + 2] * 256 + b[at + 3];
function give(sock, buf) { try { sock.onmessage({ data: buf }); } catch (e) { oops('packet', e); } }
/**
 * Gives the game what's due. false: it's still loading something, the tape stands. Movement before `from` is left out (a jump: only the last seconds of it count), but
 * for what's still a tank's newest place, turret or tracks then (tape.until): one that hasn't moved since would be where it came into the battle.
 */
function feed(from = 0) {
  const p = pos();
  while (next < tape.ms.length && tape.ms[next] <= p) {
    if (tape.light[next] && tape.ms[next] < from && !(tape.until && tape.until[next] >= from)) { next++; continue; }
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
const AGAIN = [12000, 9000, 6000, 3000]; // (ms before a jump's goal: what a tank that stands said last, once more each time)
let speed = 1, paused = false, dead = false, goal = null, jumping = false, hush = false, skipped = false, built = null, heard = null, fxOff = false;
// (patch replayFx: no smoke, dust or sparks are born for what nobody sees. Every shot's and hit's were most of a long jump's frames, and none lives as long as the last KEEP ms, which get all of theirs)
window.__tkRpFx = () => running && fxOff;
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
    if (view && view.f.eye && eyes === 2) spot = spotAt(view.f.eye); // (from a kept picture: where that one was seen from)
    unview(); cut();
    while (goal != null && !dead) {
      // (far behind, or the movement just before it was left out on the way to somewhere farther)
      if (goal < pos() || (skipped && goal < pos() + 5000)) await again();
      if (!dead) await runTo();
    }
  } catch (e) { oops('jump', e); } finally { jumping = false; running = false; hush = false; coverOff(); }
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
  window.__tkRpAgain = 1; window.__tkRpTank = 0; window.__tkRpFade = null;
  tanks.clear(); guns.clear(); alive = chase = null; asked.at = -1e9;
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
  let was = Infinity; // (ms left before the last step)
  running = true; over = false; stood = null;
  setRate(0);
  while (goal != null && pos() < goal - 0.5) {
    const left = goal - pos();
    // (the last moment is drawn: paused, the game draws nothing new afterwards. Paused: more of it, kept for the steps back)
    const last = Math.max(DRAWN, paused && playing ? fill() : 0);
    if (left <= last) running = false;
    fxOff = left > KEEP + 1; // (far before the goal: no particle is born)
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
    vBase += left > KEEP + 1 ? Math.min(FAR, left - KEEP) : left > LAST + 1 ? Math.min(500, left - LAST) : left > last + 1 ? Math.min(33, left - last) : left > DRAWN + 1 ? Math.min(1000 / 60, left - DRAWN) : Math.min(DRAWN / 2, left);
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
  const f = { t, n: r.n++ * 16667, group, chunk: null, hud: r.hud, moving: moving(), eye: spot ? { p: [...spot.p], r: [...spot.r] } : who && seen };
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
const CUT = 1500, HOLD = 120; // (farther than CUT in one step: it was put somewhere else, no gliding there; HOLD ms or more between two samples: it stood still)
/**
 * What was written down 20 times a second, and only when it had changed (a longer gap = it stood still): M = the times, C = `w` numbers each.
 * The recorder writes in the first frame 49 ms after the last sample: every 50 - 56 ms at 60 or 144 frames a second, every 62 - 80 at 25 - 48. All that is still moving.
 * -> f(t) = the numbers at `t` ms, a curve through the points. angle(j): number j goes round. place: the first three are one. cuts: ms at which it was put
 * somewhere else, however near (the own tank killed, back): a standing gap with one in it is no way from one place to the other.
 */
function track(M, C, w, angle = () => false, place = true, cuts = null) {
  const n = M.length, v = (k, j) => C[k * w + j], cut = new Uint8Array(n);
  for (let k = 0, c = 0; cuts && k + 1 < n; k++) {
    while (c < cuts.length && cuts[c] <= M[k]) c++;
    if (M[k + 1] - M[k] >= HOLD && c < cuts.length && cuts[c] <= M[k + 1]) cut[k] = 1;
  }
  const far = (a, b) => cut[a] === 1 || (place && Math.hypot(v(b, 0) - v(a, 0), v(b, 1) - v(a, 1), v(b, 2) - v(a, 2)) > CUT);
  const turn = (d, j) => (angle(j) ? d - 2 * Math.PI * Math.round(d / (2 * Math.PI)) : d);
  const near = (k) => k >= 0 && k + 1 < n && M[k + 1] - M[k] < HOLD && !far(k, k + 1);
  let i = 0;
  const f = (t) => {
    if (!n) return null;
    if (i >= n || M[i] > t) i = 0;
    while (i + 1 < n && M[i + 1] <= t) i++;
    const a = Array.from(C.subarray(i * w, i * w + w));
    if (i + 1 >= n || t <= M[i]) return a;
    const t1 = M[i + 1], t0 = t1 - M[i] < HOLD ? M[i] : t1 - 60;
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
const tankAt = track(tape.tankMs, tape.tank, 9, (j) => j > 6, true, tape.tankCuts);
const now = () => (started == null ? null : frameAt - started);
/*
 * The other tanks: the game guesses on from each place it gets and jumps at the next one, 3 times a second. Here the next one is known (tape.ways): a curve through both, with
 * their speeds. Not known (dead, no place for long): the game's own, from one to the other within 0.2 s.
 */
const WAY = { late: 30, soft: 200, far: 400 }; // (late: ms, so much later a tank is drawn than it sends its place, in its own game)
const ways = new Map(((tape && tape.ways && tape.ways.ids) || []).map((id, k) => [id, { i: tape.ways.at[k], from: tape.ways.at[k], to: tape.ways.at[k + 1], t: NaN, on: false, off: null, k: 0, last: null }]));
function wayAt(w, t) {
  const { ms: M, v } = tape.ways, N = 15;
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
  const held = v[a + 14] === 3;
  const part = (x, n, by) => Array.from({ length: n }, (_y, j) => {
    const p = v[a + x + j], to = v[b + x + j], end = v[b + x + by + j];
    if (!still && !held) return A * p + B * v[a + x + by + j] + C * to + D * end;
    const d = to - p, most = (m) => (m * d <= 0 ? 0 : Math.sign(d) * Math.min(Math.abs(m), 3 * Math.abs(d)));
    return p + C * d + (still ? 0 : (s3 - 2 * s2 + s) * most(v[a + x + by + j] * h)) + (s3 - s2) * most(end * h);
  });
  const q = part(6, 4, 4), l = Math.hypot(...q);
  return l > 0.5 ? { p: part(0, 3, 3), q: q.map((y) => y / l) } : null;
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
/** Where the tank is drawn { p, q }; game: where the game has it. */
function drive(w, t, game) {
  const c = wayAt(w, t - WAY.late), to = c || game, ms = t - w.t, on = !!c;
  if (!(ms >= 0 && ms < 250)) w.off = null; // (a jump)
  else if (on !== w.on && w.last) {
    // (from one to the other: what's between them gets less and less)
    const p = w.last.p.map((x, i) => x - to.p[i]);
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
  w.last = d;
  return d;
}
// (the players' search field: its letters are for nobody else, the client's HUD neither (V). Before everybody who listens)
for (const k of ['keydown', 'keyup', 'keypress']) window.addEventListener(k, (e) => { if (typed(e)) e.stopImmediatePropagation(); }, true);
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
  _hideStays: true, // (V: also after a jump back, which leaves the battle for a moment)
  _myEnd: tape.my, // (the line under the results: distance and damage taken can't be counted again)
  // (patch replayParts: the reload bar of the own tank; a file without it has none)
  reload: tape.fill.length ? () => { const t = now(); return t == null ? 1 : Math.min(1, Math.max(0, fillAt(t)[0])); } : undefined,
  // (patch replayScope: Shaft's outer reticle beside the middle, is the turret moving)
  aim: () => { const t = now(); return (t != null && aimAt(t)) || [0, 0, 0]; },
  // (patch replayDot: how high the dot in the middle stands, 0 - 1)
  dot: () => { const t = now(); return t != null && tape.dot.length ? Math.min(1, Math.max(0, dotAt(t)[0])) : 0.175; },
  // (the HUD is built anew. Standing still it has to be drawn at once: built twice without a frame in between, the game breaks for good)
  onHudCreate: ((f) => (g) => { fresh = 3; if (f) f(g); })(window.__tkHud && window.__tkHud.onHudCreate),
  // (patch replayScope: seen from outside?)
  away: () => eyes === 2 || !!who,
  // (patch endCamera: every frame, after the game wrote its own)
  cam(p, r, all, fov) {
    const V = window.__tkVec, t = now(), c = V && t != null ? camAt(t) : null;
    if (V && spot) { for (let i = 0; i < 3; i++) { p[V[i]] = spot.p[i]; r[V[i]] = spot.r[i]; } return; }
    const b = who && V && t != null ? behind(t) : null;
    if (b) { seen = b; for (let i = 0; i < 3; i++) { p[V[i]] = b.p[i]; r[V[i]] = b.r[i]; } return; }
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
    if (!mine && Number.isFinite(gun[F.turn])) gun[F.turn] = swing(idOf(id), gun[F.turn], t);
    const q = F.quat.map((k) => hull[F.rot][k]), at = xyz(hull[F.pos]), on = turned(q, xyz(hull[F.mount])), a = gun[F.turn], d = turned(q, [-Math.sin(a), Math.cos(a), 0]);
    const p = at.map((x, i) => x + on[i]);
    p[2] += CHASE.over;
    // (lying on its side: it doesn't say where to)
    if (!p.every(Number.isFinite)) return;
    const key = idOf(id), was = tanks.get(key), far = (o) => Math.hypot(...p.map((x, i) => x - o[i])), back = !was || t < was.t || t - was.t > 300 || far(was.p) > CUT, moves = back || far(was.ref) > 100 || Math.abs(a - was.turn) > 0.2;
    // (since: when he came into the battle or back; ref, turn, moved: where he was when he last did something)
    tanks.set(key, { p, yaw: turned(q, [0, 0, 1])[2] > 0.2 ? Math.atan2(-d[0], d[1]) : null, t, frame: frameAt, since: back ? t : was.since, ref: moves ? p : was.ref, turn: moves ? a : was.turn, moved: moves ? t : was.moved });
    alive = { gun, hull };
  },
});

// ------------------------------------------------------------------- behind another player's tank
// The game's own camera for that ("followCamera"), which only knows the own tank: behind the turret, so high as the recorder had his; closer when a wall is in the way. By the replay's clock
const CHASE = { over: 20, room: 150, turn: 4.0142574, slack: Math.PI / 180, less: Math.PI / 18, flat: Math.PI / 36, soft: 8, softAt: 10, path: [[545, 145], [1395, 930], [1565, 2245], [760, 3105]] }; // (path: how far behind / above, from the lowest to the highest camera)
let who = null, alive = null, chase = null, high = 0.175; // (who: the player's id, null = the recorder, his own camera. chase: the camera behind his tank. alive: any tank of this moment, to ask about walls)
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
/** Follow this one (the recorder: what he saw). Chosen by hand: the auto switch is off. */
function follow(p, tell = true, byHand = true) {
  if (!p || dead || !playing) return;
  if (byHand) auto = null;
  setView(1, p.me ? null : p.id);
  if (tell) hint(p.name);
}
/** The one before / after him in the list. */
function next_(by) {
  const l = players(true), i = l.findIndex((p) => (who ? p.id === who : p.me));
  if (l.length) follow(l[i < 0 ? 0 : (i + by + l.length) % l.length]);
}
// the auto switch (F4): somebody else every few seconds, by chance, rather one with enemies around him. By the replay's clock. It knows what comes (tape.kills): rather one who's
// about to kill somebody, and it stays for that; never one who dies in the next seconds (his words 2026-12-09: "switching to people who die pretty much the second it switches
// to", "i don't mind seeing someone drive a little before they get into action")
// (longest: while he goes on killing he stays so long; wreck, gone: after his death, after his tank is gone; life: nobody who dies within that, unless he kills somebody before;
// ahead: a kill within that = worth going to, lead: but not so soon that it's over before one has looked; stay: so long after his kill; wait: his time is up, but his next kill is so near)
const AUTO = { least: 8000, most: 14000, longest: 25000, near: 5000, wreck: 2200, gone: 700, idle: 8000, life: 7000, ahead: 12000, lead: 1500, stay: 2500, wait: 6000 };
const fights = { died: new Map(), killed: new Map() }; // (by player: the moments, in order)
{
  const K = (tape && tape.kills) || { ids: [], ms: [], who: [], by: [] }, put = (m, k, t) => { const id = K.ids[k]; if (id == null) return; if (!m.has(id)) m.set(id, []); m.get(id).push(t); };
  for (let i = 0; i < K.ms.length; i++) { put(fights.died, K.who[i], K.ms[i]); if (K.by[i] >= 0) put(fights.killed, K.by[i], K.ms[i]); }
}
/** The first of these moments after t: so long until then (Infinity: none). */
const until = (l, t) => { const x = (l || []).find((y) => y > t); return x == null ? Infinity : x - t; };
let auto = null; // (on: { from, until: this one; seen: the last ones })
const fell = { at: -1e9, deaths: new Map(), died: new Map() }; // (looked at last; how many deaths each had, when the last one was. Always: switched on, it has to know who's a wreck)
function setAuto(on) {
  if (dead || !playing || on === !!auto) return;
  auto = on ? { from: 0, until: 0, seen: [] } : null;
  if (on && now() != null) autoNext(now());
}
/** How much goes on around him: enemies, the closer the more (one beside him = 1). */
function action(p, l) {
  const a = tanks.get(p.id), team = /_[AB]$/.test(p.team);
  return l.reduce((n, x) => { const b = x.id !== p.id && !(team && x.team === p.team) && tanks.get(x.id); return b ? n + Math.max(0, 1 - Math.hypot(...a.p.map((y, i) => y - b.p[i])) / AUTO.near) : n; }, 0);
}
function autoNext(t) {
  const all = players(), cur = all.find((p) => (who ? p.id === who : p.me));
  const l = all.filter((p) => { const a = tanks.get(p.id); return a && Math.abs(t - a.t) < 250 && !(fell.died.get(p.id) >= a.since); });
  // (what comes for him: his next kill, his death. Worth it: a kill he makes before he dies)
  const soon = (p) => { const kill = until(fights.killed.get(p.id), t), end = until(fights.died.get(p.id), t); return { kill, end, makes: kill <= end && kill < AUTO.ahead }; };
  let picks = l.filter((p) => p !== cur || eyes === 2);
  const lives = picks.filter((p) => { const s = soon(p); return s.end >= AUTO.life || (s.makes && s.kill >= AUTO.lead); });
  if (lives.length) picks = lives; // (all of them die in a moment: one of them then)
  auto.from = t; auto.until = t + AUTO.least + Math.random() * (AUTO.most - AUTO.least);
  if (!picks.length) { auto.until = t + 1000; return; }
  const worth = picks.map((p) => { const s = soon(p); return (0.15 + action(p, l)) * (auto.seen.includes(p.id) ? 0.2 : 1) * (s.makes ? (s.kill < AUTO.lead ? 2 : 8) : t - tanks.get(p.id).moved > AUTO.idle ? 0.05 : 1); });
  let x = Math.random() * worth.reduce((a, b) => a + b, 0), i = 0;
  while (i < picks.length - 1 && (x -= worth[i]) > 0) i++;
  const keep = Math.max(0, Math.min(3, l.length - 2));
  auto.seen = keep ? [...auto.seen, picks[i].id].slice(-keep) : [];
  const s = soon(picks[i]);
  if (s.makes) auto.until = Math.max(auto.until, t + s.kill + AUTO.stay);
  follow(picks[i], !window.__tkHud._allHidden, false);
}
/** Every frame: who died; time for somebody else? */
function autoStep() {
  const t = now();
  if (t == null || dead || !playing || jumping || running || paused || over || view) return;
  const l = players();
  if (Math.abs(t - fell.at) > 1500) { fell.deaths.clear(); fell.died.clear(); } // (a jump)
  fell.at = t;
  for (const p of l) { if (p.deaths > fell.deaths.get(p.id)) fell.died.set(p.id, t); fell.deaths.set(p.id, p.deaths); }
  if (!auto) return;
  if (t < auto.from) { auto.from = t; auto.until = t + AUTO.least; } // (a jump back)
  const cur = l.find((p) => (who ? p.id === who : p.me)), a = cur && tanks.get(cur.id), died = a && fell.died.get(cur.id);
  const over_ = !a || t - a.t > AUTO.gone || (died >= auto.from && t - died > AUTO.wreck);
  // (his time is up: not while he killed somebody a moment ago or is about to)
  if (over_ ? t - auto.from < 1000 : t < auto.until || (t - auto.from < AUTO.longest && until(fights.killed.get(cur.id), t - AUTO.stay) < AUTO.stay + AUTO.wait)) return;
  autoNext(t);
}
/** A row of Tab that was clicked, beside the name: whose? */
function tabRow(way) {
  const row = way.find((x) => x.tagName === 'TR'), name = row && row.querySelector('.BattleTabStatisticComponentStyle-nicknameCell span');
  if (!name || way.includes(name)) return null;
  const t = name.textContent.trim();
  return players(true).filter((p) => t === p.name || t.endsWith(` ${p.name}`) || t.endsWith(`]${p.name}`)).sort((a, b) => b.name.length - a.name.length)[0] || null;
}
const tabOpen = () => document.querySelector('.BattleTabStatisticComponentStyle-container:not([data-tk-film] *)');

// ------------------------------------------------------------------- the two views
// 1 = a player's: the recorder: what he saw (with keyboard controls the game's camera follows the turret, and so does the recorded one). 2 = the spectator's. Not the game's own one:
// that hangs on the replay's clock, it would stand still with it and crawl in slow motion. Its numbers are the game's ("FreeCamera", "SpectatorCamera"): units and seconds
const FLY = { speed: 10000, push: 14000, brake: 4, stop: 0.35, look: (0.1 * Math.PI) / 180, steep: 1.5393804, softTurn: 0.1, softGo: 0.22 }; // (softTurn, softGo: the smooth camera, s each of its two steps takes; push: speeding up; brake: the other way round it's so much harder; stop: s until it stands; look: per pixel of the mouse)
const WAYS = { KeyW: [0, 1], KeyS: [0, -1], KeyD: [1, 1], KeyA: [1, -1], ControlLeft: [2, 1], ShiftLeft: [2, -1] }; // (0 = where it looks, 1 = to the right, 2 = up)
const PACES = [0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4]; // (the mouse wheel: how fast he flies)
const held = new Set(); // (keys)
let pace = PACES.includes(T && T.flying && T.flying.pace) ? T.flying.pace : 1, smooth = !!(T && T.flying && T.flying.smooth), wheel = 0;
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
function setPace(by) { pace = PACES[Math.max(0, Math.min(PACES.length - 1, PACES.indexOf(pace) + by))]; keepFlying(); hint(`Flight speed ${pace}x`); }
function setSmooth(on) {
  smooth = on; keepFlying();
  if (spot) { spot.aim = [spot.r[0], spot.r[2]]; spot.half = [...spot.aim]; spot.vHalf = [...spot.v]; }
}
/** Another view, another player. The bar stays as it is. From a kept picture: that one has the other camera, the game itself goes there. */
function setView(n, player) {
  if ((n === eyes && player === who) || dead || !playing || (n === 2 && !seen)) return;
  const from = view ? view.f.t : null;
  const c = view && camAt(view.f.t);
  if (view && view.f.eye) seen = view.f.eye; else if (c && n === 2) seen = { p: c.slice(0, 3), r: c.slice(3) };
  if (n === 2) { if (eyes !== 2) spot = spotAt(seen); } else spot = null;
  eyes = n;
  if (player !== who) { who = player; chase = null; const t = now(); if (t != null && tape.dot.length) high = Math.min(1, Math.max(0, dotAt(t)[0])); }
  wheel = 0;
  if (n === 1) endTurn();
  const H = window.__tkHud;
  H._away = H.away() ? new Set(['aimDot']) : null;
  try { if (H.applyVisibility) H.applyVisibility('aimDot'); if (window.__tkRpFade) window.__tkRpFade(); } catch (e) { oops('view', e); }
  if (from != null) quietly(from); else { if (!jumping) cut(); fresh = 1; }
}
/** The spectator's view (2), back to the followed player's (1); from that one: the recorder's. */
function setEyes(n) { auto = null; setView(n, n === 1 && eyes === 1 ? null : who); }
/** A jump the player didn't ask for: without the bar. */
function quietly(to) { if (!jumping) hush = true; jump(to, true); }
/** Every frame, before the game's: the spectator's camera goes on, by the real clock. */
function fly() {
  const r = real.now(), dt = Math.min(0.1, (r - flewAt) / 1000);
  flewAt = r;
  if (turn && jumping && !hush) turn.x = turn.y = 0;
  if (jumping || running) return;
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
    s.p[2] += Math.sin(s.r[0]) * on + up;
    moves = moves || faces || s.v.some(Boolean);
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
  if (tabTook && spot && !turn && lockMouse) { turn = { down: false, from: 0, x: 0, y: 0, cx: 0, cy: 0, way: 0, locked: false }; takeMouse(); }
  tabTook = false;
}
window.addEventListener('blur', () => { tabTook = false; held.clear(); endTurn(); });
// (another size: the game's picture is empty until it draws again, the kept ones don't fit. The client lays its HUD out again a moment later, by the replay's clock: standing still, that never comes)
let sized = 0;
window.addEventListener('resize', () => {
  const n = ++sized;
  if (!playing || dead) return;
  if (view) quietly(view.f.t); else if (!jumping) cut();
  fresh = 3;
  real.timeout(() => { if (n !== sized || dead || rate || jumping) return; fresh = 3; try { if (window.__tkHud.requestRebuild) window.__tkHud.requestRebuild(); } catch (e) { oops('size', e); } }, 200);
});

// ------------------------------------------------------------------- the window: nothing in the game can be clicked or pressed (but Tab), a text over it
const KEYS = ['keydown', 'keyup', 'keypress'];
const MOUSE = ['mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'wheel', 'pointerdown', 'pointerup', 'mousemove', 'pointermove', 'touchstart', 'touchmove', 'touchend'];
for (const k of [...KEYS, ...MOUSE]) {
  window.addEventListener(k, (e) => {
    if (KEYS.includes(k) && e.code === 'Tab') { tabKey(k === 'keydown'); return; }
    let own_ = false; // (the browser may do its part: the players' search field and list)
    try { if (k === 'keydown') key(e); else if (k === 'keyup') held.delete(e.code); else if (!KEYS.includes(k)) own_ = mouse(k, e); } catch (err) { oops('bar', err); }
    e.stopImmediatePropagation();
    if (e.cancelable && own_ !== true) e.preventDefault();
  }, { capture: true, passive: false });
}
const VIEWS = { F1: 1, F2: 2 }, ESC_MS = 3000;
const KEY = { Space: toggle, ArrowLeft: () => jump(here() - 5000), ArrowRight: () => jump(here() + 5000), Comma: () => nudge(-1000 / 60), Period: () => nudge(1000 / 60) };
function key(e) {
  if (e.code === 'Escape') {
    const mine = escMine;
    endTurn();
    if (menu) { openMenu(''); wake(); }
    if (!mine && !e.repeat && playing && !dead) hint('Esc again to close the replay', ESC_MS, true); // (replay-window.js counts them)
    return;
  }
  if (VIEWS[e.code]) { if (!e.repeat) setEyes(VIEWS[e.code]); return; } // (without the bar)
  if (e.code === 'F4') { if (!e.repeat && !e.altKey && playing && !dead) { const on = !auto; setAuto(on); hint(`Auto switch ${on ? 'on' : 'off'}`); } return; }
  if (e.code === 'F6' || e.code === 'F7') { next_(e.code === 'F6' ? -1 : 1); return; }
  if (e.code === 'F3') { if (spot && !e.repeat) { setSmooth(!smooth); hint(`Smooth camera ${smooth ? 'on' : 'off'}`); } return; }
  if (WAYS[e.code]) { if (!e.altKey && !e.metaKey) held.add(e.code); return; }
  if (!KEY[e.code] || (e.ctrlKey && !(spot && held.has('ControlLeft'))) || e.altKey || e.metaKey || (e.repeat && e.code === 'Space')) return;
  KEY[e.code]();
  wake();
}

/** A key for the players' search field (the F keys and Esc aren't)? Enter: the first one found. */
function typed(e) {
  if (!bar || menu !== 'players' || bar.root.activeElement !== bar.search || e.code === 'Escape' || /^F\d/.test(e.code)) return false;
  if (e.type === 'keydown') wake();
  if (e.code === 'Tab') { e.preventDefault(); return true; }
  if (e.type === 'keydown' && /Enter$/.test(e.code)) { const p = bar.found[0]; if (p) { follow(p); openMenu(''); } }
  return true;
}

// the bar at the bottom: play / pause, from the start, time, timeline, speed (its menu: a slider and the usual ones), view (its menu: the two of them and their keys), players (its menu: whom to follow), away with it. Gone while the mouse is still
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
[data-do=cam], [data-do=players] { width: 32px; height: 32px; margin-left: -4px; border-radius: 50% }
[data-do=cam] svg, [data-do=players] svg { width: 18px; height: 18px }
[data-do=menu] { gap: 6px; width: 78px; box-sizing: border-box; height: 32px; border-radius: 16px; font-variant-numeric: tabular-nums }
[data-do=menu] svg { width: 18px; height: 18px }
[data-do=menu] svg, [data-do=cam] svg, [data-do=players] svg, [data-do=hide] svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round }
/* (a small tab on the bar's upper edge, in its middle; a bit more than what's seen can be clicked) */
[data-do=hide] { position: absolute; left: 50%; bottom: 100%; width: 40px; height: 17px; margin-left: -20px; border-radius: 10px 10px 0 0; background: rgba(16,38,54,.86); border: 1px solid rgba(160,205,235,.16); border-bottom: 0; box-sizing: border-box; transform-origin: bottom }
[data-do=hide]:hover { background: rgba(44,74,94,.95) } [data-do=hide]::before { content: ''; position: absolute; inset: -6px -6px 0 }
[data-do=hide] svg { width: 14px; height: 14px }
[data-do=menu] span { min-width: 34px; text-align: center }
[data-do=menu].on, [data-do=cam].on, [data-do=players].on { color: #fff; background: rgba(160,205,235,.15) } [data-do=menu].other, [data-do=cam].other, [data-do=players].other { color: #76ff33 }
/* (its middle over the button's: 12 + 2 x (32 + 6) + 78 / 2 - 264 / 2; a narrow window: 8 px from its edge) */
.menu { position: absolute; right: max(-5px, 8px - max(16px, (100vw - 860px) / 2)); bottom: 62px; width: 264px; box-sizing: border-box; padding: 14px 16px; border-radius: 16px; opacity: 0; visibility: hidden; transform: translateY(6px); transition: opacity .15s, transform .15s, visibility 0s .15s }
.menu.on { opacity: 1; visibility: visible; transform: none; transition: opacity .15s, transform .15s }
.now { text-align: center; font-size: 18px; font-variant-numeric: tabular-nums }
.ends span { flex: 1; text-align: center } .ends span:first-child { text-align: left } .ends span:last-child { text-align: right }
.ends { display: flex; margin: -4px 0 12px; font-size: 11px; color: #8fb2c6 }
.slide::before { content: ''; position: absolute; left: 50%; top: 10px; width: 2px; height: 12px; margin-left: -1px; border-radius: 1px; background: rgba(160,205,235,.35) }
.speeds { display: flex; gap: 6px }
[data-do=speed] { flex: 1; height: 28px; border-radius: 8px; font-size: 12px; background: rgba(160,205,235,.08) }
[data-do=speed].on { color: #06141f; background: #76ff33 }
/* (12 + 32 + 6 + 32 / 2 - 212 / 2) */
.menu.views { right: max(-40px, 8px - max(16px, (100vw - 860px) / 2)); width: 212px; padding: 8px }
[data-do=view] { justify-content: space-between; height: 36px; padding: 0 8px 0 12px; border-radius: 10px }
[data-do=view].on { color: #76ff33 }
[data-do=view] u, [data-do=smooth] u, [data-do=auto] u { text-decoration: none; min-width: 28px; box-sizing: border-box; padding: 2px 6px; border-radius: 6px; text-align: center; font-size: 11px; color: #c9dfec; background: rgba(160,205,235,.14) }
[data-do=smooth], [data-do=auto] { height: 36px; margin-top: 5px; padding: 0 8px 0 12px; border-radius: 10px; gap: 10px; position: relative }
[data-do=smooth]::before, [data-do=auto]::before { content: ''; position: absolute; left: 12px; right: 8px; top: -3px; height: 1px; background: rgba(160,205,235,.14) }
[data-do=smooth] span, [data-do=auto] span { flex: 1 }
.menu em { width: 26px; height: 14px; border-radius: 7px; background: rgba(160,205,235,.22); position: relative; transition: background .15s }
.menu em::after { content: ''; position: absolute; left: 2px; top: 2px; width: 10px; height: 10px; border-radius: 50%; background: #fff; transition: transform .15s }
.menu .on em { background: #4fce2c } .menu .on em::after { transform: translateX(12px) }
.how { padding: 6px 12px 4px; font-size: 11px; line-height: 1.55; color: #8fb2c6 }
/* (12 + 32 / 2 - 240 / 2) */
.menu.players { right: max(-92px, 8px - max(16px, (100vw - 860px) / 2)); width: 240px; padding: 8px }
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
ICON.players = 'M8 7.600a2.800 2.800 0 1 0 0-5.600a2.800 2.800 0 0 0 0 5.600zM2.800 14c0-2.600 2.300-4.200 5.200-4.200s5.200 1.600 5.200 4.200';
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
let bar = null, drag = null, slide = false, menu = '', awake = 0, inside = false, shown = '', moved = 0, arrow = true, gone = null; // (gone: put away by its button { x, y, lx, ly: where the mouse was last, at: when, off: it's off the button and lay still there })
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// (the slider: 1x in its middle, 0.1x on the left, 2x on the right, in steps of 0.05)
const speedOf = (f) => (Math.abs(f - 0.5) < 0.03 ? 1 : Math.round((f < 0.5 ? 0.1 + 1.8 * f : 2 * f) * 20) / 20);
const placeOf = (x) => (x < 1 ? (x - 0.1) / 1.8 : x / 2);
function buildBar() {
  if (!document.documentElement || bar) return;
  const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style><div class="bar"><div data-do="play">${svg('pause', 'a')}${svg('play', 'b')}</div><div data-do="start">${svg('start')}</div>
<div class="time at"></div><div class="line way"><i></i><i class="done"></i><b></b></div><div class="time all"></div><div data-do="menu">${svg('speed')}<span></span></div><div data-do="cam">${svg('cam')}</div><div data-do="players">${svg('players')}</div><div data-do="hide">${svg('hide')}</div>
<div class="menu views"><div data-do="view" data-n="1">Player's view<u>F1</u></div><div data-do="view" data-n="2">Spectator<u>F2</u></div><div data-do="smooth"><span>Smooth camera</span><em></em><u>F3</u></div><div class="how">W A S D to fly<br>Left Ctrl up, left Shift down<br>Mouse wheel for the speed<br>Drag to look around, Esc to stop</div></div>
<div class="menu players"><input type="text" placeholder="Search" maxlength="40" spellcheck="false" autocomplete="off"><div class="list"></div><div data-do="auto"><span>Auto switch</span><em></em><u>F4</u></div><div class="keys"><span>Previous / next</span><u>F6</u><u>F7</u></div></div>
<div class="menu speed"><div class="now"></div><div class="line slide"><i></i><i class="done"></i><b></b></div><div class="ends"><span>0.1x</span><span>1x</span><span>2x</span></div>
<div class="speeds">${SPEEDS.map((x) => `<div data-do="speed" data-x="${x}">${x}x</div>`).join('')}</div></div></div>`;
  const q = (s) => root.querySelector(s);
  bar = { host, root, who: q('[data-do=players]'), people: q('.menu.players'), search: q('input'), list: q('.list'), auto: q('[data-do=auto]'), listed: '', found: [], play: q('[data-do=play]'), at: q('.at'), all: q('.all'), line: q('.way'), done: q('.way .done'), knob: q('.way b'), button: q('[data-do=menu]'), label: q('[data-do=menu] span'),
    menu: q('.menu.speed'), cam: q('[data-do=cam]'), views: q('.menu.views'), view: [...root.querySelectorAll('[data-do=view]')], smooth: q('[data-do=smooth]'), now: q('.now'), slide: q('.slide'), slideDone: q('.slide .done'), slideKnob: q('.slide b'), speeds: [...root.querySelectorAll('[data-do=speed]')] };
  document.documentElement.append(host);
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
  background: linear-gradient(180deg, rgba(16,38,54,.82), rgba(6,20,31,.9)); backdrop-filter: blur(14px) saturate(140%); border: 1px solid rgba(160,205,235,.16); box-shadow: 0 14px 40px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.07) }
.hint.key { padding-left: 11px }
.k { padding: 4px 9px 3px; border-radius: 7px; font-size: 12px; line-height: 15px; color: #fff; background: linear-gradient(180deg, rgba(160,205,235,.3), rgba(160,205,235,.16)); box-shadow: 0 2px 0 rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.22) }
.left { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: linear-gradient(90deg, #39c46a, #76ff33); transform-origin: left; animation: left linear both }
@keyframes left { to { transform: scaleX(0) } }`;
let hinted = null, toldEsc = false;
function hint(text, ms = 1000, left = false) {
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
/** The speed's menu, the views', the players' ('speed', 'views', 'players', '' = none). */
function openMenu(which) { if (menu !== which) { menu = which; tellEsc(); } }
let escMine = false;
/** Whose is Esc: the page's (a menu is open, the mouse turns the view) or the window's, which closes with the second one? */
function tellEsc() { const on = !!menu || !!(turn && turn.locked); if (on !== escMine) { escMine = on; say('esc', on ? 'on' : 'off'); } }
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
  if (k === 'mousemove' || k === 'pointermove' || k === 'click') moved = real.now();
  const way = e.composedPath ? e.composedPath() : [], tab = playing && !dead && bar && !way.includes(bar.host) && tabOpen();
  if (k === 'mousemove' || k === 'pointermove') { if (stays(e) || tab) return; wake(); } // (Tab: the bar would be over its last rows)
  if (!bar || !playing || dead) return;
  if (tab) { if (k === 'pointerdown') { pressed = false; openMenu(''); } if (k === 'click' && way.includes(tab)) follow(tabRow(way)); if (k !== 'pointerup') return; }
  if (menu === 'players' && (way.includes(bar.list) || way.includes(bar.search)) && ['wheel', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'mousemove', 'pointermove'].includes(k)) { inside = true; pressed = false; return true; }
  if (k === 'wheel') {
    const by = e.deltaY || (e.shiftKey ? e.deltaX : 0); // (with Shift held, on the way down, it scrolls sideways)
    if (!spot || way.includes(bar.host) || !by) return;
    if (wheel * by < 0) wheel = 0;
    wheel += e.deltaMode ? Math.sign(by) * 100 : by; // (a touchpad: many small ones)
    if (Math.abs(wheel) >= 60) { setPace(wheel < 0 ? 1 : -1); wheel = 0; }
    return;
  }
  if (k === 'pointermove') {
    inside = way.includes(bar.host);
    if (drag != null) drag = timeAt(e);
    if (slide) setSpeed(speedOf(part(bar.slide, e)));
  }
  if (k === 'pointerdown') {
    pressed = !menu && !way.includes(bar.host); // (with the menu open a click beside it only closes that)
    if (menu && !way.includes(bar.menu) && !way.includes(bar.button) && !way.includes(bar.views) && !way.includes(bar.cam) && !way.includes(bar.people) && !way.includes(bar.who)) openMenu('');
    if (turn) { turn.down = true; turn.from = turn.way; } else if (pressed && spot) turn = { down: true, from: 0, x: 0, y: 0, cx: e.clientX, cy: e.clientY, way: 0, locked: false };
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
  if (b.dataset.do === 'menu') openMenu(menu === 'speed' ? '' : 'speed');
  if (b.dataset.do === 'cam') openMenu(menu === 'views' ? '' : 'views');
  if (b.dataset.do === 'players') openMenu(menu === 'players' ? '' : 'players');
  if (b.dataset.do === 'who') follow(players().find((p) => p.id === b.dataset.id), false);
  if (b.dataset.do === 'view') setEyes(Number(b.dataset.n));
  if (b.dataset.do === 'smooth') setSmooth(!smooth);
  if (b.dataset.do === 'auto') setAuto(!auto);
  if (b.dataset.do === 'hide') { inside = false; gone = { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, at: real.now(), off: false }; }
  if (b.dataset.do === 'speed') setSpeed(Number(b.dataset.x));
}
window.addEventListener('mouseout', (e) => { if (!e.relatedTarget) inside = false; }); // (out of the window)
/** Every frame: the bar as things are. Only what changed, and no element is made anew: one that's gone between press and release gets no click. */
function draw() {
  if (!bar) return;
  const on = playing && !dead && !gone && ((over && !view) || drag != null || slide || inside || menu === 'players' || (jumping && !hush) || real.now() - awake < 2500);
  if (on !== bar.host.hasAttribute('on')) bar.host.toggleAttribute('on', on);
  // (the mouse pointer: with the bar, and without it (put away) as long as the mouse moves)
  const see = on || !playing || dead || real.now() - moved < 2500;
  if (see !== arrow) { arrow = see; document.documentElement.style.cursor = see ? '' : 'none'; }
  if (!on) { openMenu(''); bar.menu.classList.remove('on'); bar.views.classList.remove('on'); bar.people.classList.remove('on'); if (bar.root.activeElement) bar.root.activeElement.blur(); shown = ''; return; }
  if (menu === 'players') drawPlayers();
  const len = tape.end - tape.from || 1, at = Math.min(len, Math.max(0, (view ? view.f.t : pos()) - tape.from)), stands = paused || (over && !view), to = Math.min(len, drag != null ? drag - tape.from : goal != null ? goal - tape.from : at);
  const now_ = [Math.round((at / len) * 2000), Math.round((to / len) * 2000), clock(to), stands, speed, menu, eyes, who, !!auto, smooth, drag != null, slide].join();
  if (now_ === shown) return;
  shown = now_;
  bar.done.style.width = `${(at / len) * 100}%`;
  bar.knob.style.left = `${(to / len) * 100}%`;
  bar.at.textContent = clock(to);
  bar.all.textContent = clock(len);
  bar.play.classList.toggle('stands', stands);
  bar.line.classList.toggle('held', drag != null);
  bar.slide.classList.toggle('held', slide);
  bar.button.classList.toggle('on', menu === 'speed');
  bar.cam.classList.toggle('on', menu === 'views');
  bar.cam.classList.toggle('other', eyes !== 1);
  bar.views.classList.toggle('on', menu === 'views');
  for (const x of bar.view) x.classList.toggle('on', Number(x.dataset.n) === eyes);
  bar.smooth.classList.toggle('on', smooth);
  bar.who.classList.toggle('on', menu === 'players');
  bar.who.classList.toggle('other', !!who || !!auto);
  bar.auto.classList.toggle('on', !!auto);
  if ((menu === 'players') !== bar.people.classList.contains('on')) {
    bar.people.classList.toggle('on', menu === 'players');
    if (menu === 'players') { bar.search.value = ''; bar.listed = ''; players(true); drawPlayers(); bar.search.focus(); } else bar.search.blur();
  }
  bar.button.classList.toggle('other', speed !== 1);
  bar.menu.classList.toggle('on', menu === 'speed');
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
window.__tkReplay = () => ({ pos: Math.round(view ? view.f.t : pos()), film: film.length ? { n: film.length, from: Math.round(film[0].t), to: Math.round(film[film.length - 1].t), mb: Math.round(reel.bytes / 1e6), view: !!view, seen: !!view && view.seen === view.f } : null, next, of: tape.ms.length, from: tape.from, end: tape.end, playing, over, paused, speed, eyes, who, auto: !!auto, chase: chase && chase.cam, spot, pace, smooth, bar: !!bar && bar.host.hasAttribute('on'), jumping, standing: stood != null, errors, room: { of: ROOM.indexOf(limits), files: Math.round((limits.files - FILES.raw) / 1e6), decoded: Math.round((limits.decoded - FILES.made) / 1e6), off: FILM.off }, cam: started == null ? null : camAt(pos()), tank: own });
Object.assign(window.__tkReplay, { setEyes, follow, players, bar: () => bar, jump, setSpeed, speedOf, placeOf, film: () => film.map((f) => f.t) }); // (tests)
