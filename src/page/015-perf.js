/*
 * The client's own cost, measured all the time (2026-12-05, his wish: "what about the timers?" / small stutters when
 * someone starts a shot or Tab is pressed). Everything of the client that runs repeatedly is timed:
 *  - its timers, frames and observers: setTimeout / setInterval / requestAnimationFrame / Mutation- / Resize- /
 *    IntersectionObserver are shadowed HERE for the page script only (Electron runs the preload inside a function, so
 *    these consts are ours alone: the game keeps the browser's own), each callback timed under a label (its function's
 *    name, else the first function it calls: "battleTimer", "tabAwayRows" ...);
 *  - the hooks the patched game calls (window.__tkHud's proxy, perfHook: per frame, inside the game's own frames).
 * In a battle: frames are watched (one requestAnimationFrame of the browser's own, not counted): a gap of 25 ms+ (and
 * 2.5 x the usual) = a hitch, kept with the client's time inside it, the keys / clicks just before and (from the
 * browser's long-animation-frame entries, 50 ms+) what ran in it: the game's script, layout, the client. At the battle's
 * end (60 s+) one line "perf battle ..." into hud-log.txt: the client's share, its biggest jobs, the hitches.
 * window.__tkTest.perf() (test mode) = perfReport().
 */
const PERF = {
  items: new Map(), // "kind label" -> { kind, label, ms, runs, max }
  kinds: { hook: 0, timer: 0, frame: 0, observer: 0 },
  since: performance.now(),
  frameClient: 0, frameTop: null, frameTopMs: 0, // (client time since the last frame, for the hitch of that gap)
  frameSteps: [], // ([what, ms] of 1 ms+ since the last frame: which part of a long chain (listTick) it was)
  battle: null, offTicks: 0,
  keys: [], // [{ t, k }] the last key presses / clicks (hitches: what came just before)
  loaf: [], // the battle's long frames from the browser
};
function perfItem(kind, label) {
  const key = `${kind} ${label}`;
  let it = PERF.items.get(key);
  if (!it) PERF.items.set(key, (it = { kind, label, ms: 0, runs: 0, max: 0 }));
  return it;
}
function perfAdd(it, d) {
  it.ms += d; it.runs++;
  if (d > it.max) it.max = d;
  PERF.kinds[it.kind] += d;
  PERF.frameClient += d;
  if (d > PERF.frameTopMs) { PERF.frameTopMs = d; PERF.frameTop = it.label; }
}
/** One part of a chain (listTick, the list's frame): an error in it stays there; its time goes to the hitch it was in (0.3.1). */
function perfStep(what, fn) {
  const t0 = performance.now();
  try { fn(); } catch (e) { hud.warn(what, e); }
  const d = performance.now() - t0;
  if (PERF.battle && d >= 1) PERF.frameSteps.push([what, d]);
}
/** A function's label: its name, else the first function it calls ("() => { try { battleTimer(); } ..." -> battleTimer). */
const perfLabels = new WeakMap();
const perfSrcLabels = new Map();
function perfLabel(fn) {
  let l = perfLabels.get(fn);
  if (l) return l;
  if (fn.name && !/^(anonymous|bound )/.test(fn.name)) l = fn.name;
  else {
    let src = '';
    try { src = Function.prototype.toString.call(fn); } catch (e) { src = ''; }
    l = perfSrcLabels.get(src);
    if (!l) {
      const body = src.replace(/^[\s\S]*?(=>|\{)/, '');
      const m = /(?:^|[^\w$.])(?<!new\s+)(?!(?:try|if|for|while|return|catch|function|switch|typeof|new)\b)([A-Za-z_$][\w$]*)\s*\(/.exec(body)
        || /\.([A-Za-z_$][\w$]*)\s*\(/.exec(body); // (else the first method called: "() => el.remove()" -> remove)
      l = m ? m[1] : 'anonymous';
      if (perfSrcLabels.size < 2000) perfSrcLabels.set(src, l);
    }
  }
  perfLabels.set(fn, l);
  return l;
}
/** fn timed under its label each time it runs (the label found at its first run). */
function perfWrap(fn, kind) {
  let it = null;
  return function perfWrapped(...args) {
    if (!it) it = perfItem(kind, perfLabel(fn));
    const t0 = performance.now();
    try { return fn.apply(this, args); } finally { perfAdd(it, performance.now() - t0); }
  };
}
/** A hook of window.__tkHud as the game calls it: timed (one wrapper per hook, kept). An error of the client's in it never reaches
 * the game's code (some hooks run every frame or inside a screen's building: the battle or the screen would stop): into the log
 * once, and the game gets what it would have had without the client (100 HOOK_ELSE). */
const perfHooks = new Map();
function perfHook(name, fn) {
  const had = perfHooks.get(name);
  if (had && had.fn === fn) return had.w;
  const it = perfItem('hook', name);
  const w = function perfHooked(...args) {
    const t0 = performance.now();
    try { return fn.apply(this, args); } catch (err) { return hookFailed(name, args, err); } finally { perfAdd(it, performance.now() - t0); }
  };
  perfHooks.set(name, { fn, w });
  return w;
}
const hookErrs = new Set();
function hookFailed(name, args, err) {
  if (!hookErrs.has(name)) {
    hookErrs.add(name);
    try { ipcRenderer.send('tk:log', `hook ${name} failed (the game goes on without it): ${String((err && err.stack) || err).split('\n').slice(0, 3).map((l) => l.trim()).join(' ')}`); } catch (e) { /* no log */ }
  }
  const back = Object.prototype.hasOwnProperty.call(HOOK_ELSE, name) ? HOOK_ELSE[name] : null;
  return back ? back(...args) : undefined;
}
/*
 * A change the client makes in answer to a page change is a page change itself: two parts that keep answering each other
 * (or one that never finds things as it wants them) run on forever without the page getting to anything else: frozen. An
 * observer that ran over 1000 times and for half a second without a single timer getting its turn is such a loop: its
 * callback is left out until one does (that ends the loop), and the log says which one and at what (0.2.25).
 */
function loopGuard(run, fn) {
  let n = 0, t0 = 0, told = 0;
  return function guarded(records, obs) {
    if (!n++) { t0 = performance.now(); window.setTimeout(() => { n = 0; }, 0); }
    if (n > 1000 && performance.now() - t0 > 500) {
      if (told++ < 5) {
        const at = (x) => (x && x.nodeType === 1 ? `${x.tagName.toLowerCase()}${x.id ? `#${x.id}` : ''}.${String(x.getAttribute('class') || '').slice(0, 60)}${[...x.attributes].filter((a) => /^data-tk/.test(a.name)).map((a) => `[${a.name}]`).join('')}` : x ? x.nodeName : '');
        const r = (records || [])[0] || {};
        ipcRenderer.send('tk:log', `endless loop stopped: observer ${perfLabel(fn)} (${n} x), in ${at(r.target)}, added ${[...(r.addedNodes || [])].slice(0, 3).map(at).join(' ')}, removed ${[...(r.removedNodes || [])].slice(0, 3).map(at).join(' ')}`);
      }
      return undefined;
    }
    return run.call(this, records, obs);
  };
}
// (the page script's own timers and observers: the browser's, timed; ids are the browser's, clear* work as before)
const setTimeout = (fn, ms, ...a) => window.setTimeout(typeof fn === 'function' ? perfWrap(fn, 'timer') : fn, ms, ...a);
const setInterval = (fn, ms, ...a) => window.setInterval(typeof fn === 'function' ? perfWrap(fn, 'timer') : fn, ms, ...a);
const requestAnimationFrame = (fn) => window.requestAnimationFrame(perfWrap(fn, 'frame'));
const MutationObserver = class extends window.MutationObserver { constructor(cb) { super(loopGuard(perfWrap(cb, 'observer'), cb)); } };
const ResizeObserver = class extends window.ResizeObserver { constructor(cb) { super(perfWrap(cb, 'observer')); } };
const IntersectionObserver = class extends window.IntersectionObserver { constructor(cb, o) { super(perfWrap(cb, 'observer'), o); } };

/** Frames in a battle: hitches (a gap of 25 ms+ and 2.5 x the usual one). */
function perfFrame(now) {
  const b = PERF.battle;
  if (!b) return;
  window.requestAnimationFrame(perfFrame);
  const gap = b.last ? now - b.last : 0;
  b.last = now;
  const client = PERF.frameClient, top = PERF.frameTop, topMs = PERF.frameTopMs, steps = PERF.frameSteps;
  PERF.frameClient = 0; PERF.frameTop = null; PERF.frameTopMs = 0;
  if (steps.length) PERF.frameSteps = [];
  if (!gap || gap > 5000 || document.visibilityState !== 'visible' || !document.hasFocus()) return;
  b.frames++;
  const usual = b.usual || gap;
  if (gap >= 25 && gap >= usual * 2.5) {
    b.hitches++;
    b.buckets[gap < 50 ? 0 : gap < 100 ? 1 : 2]++;
    const keys = [...new Set(PERF.keys.filter((k) => now - k.t < 400).map((k) => k.k))];
    const h = { at: now - b.t0, end: now, gap, client, top, topMs, keys, steps: steps.sort((x, y) => y[1] - x[1]).slice(0, 4) };
    b.worst.push(h);
    b.worst.sort((x, y) => y.gap - x.gap);
    if (b.worst.length > 5) b.worst.length = 5;
  } else b.usual = usual * 0.95 + gap * 0.05;
}
// (what came just before a hitch: keys and clicks, by code; nothing else is kept)
window.addEventListener('keydown', (e) => { if (PERF.battle && !e.repeat) { PERF.keys.push({ t: performance.now(), k: e.code || e.key }); if (PERF.keys.length > 20) PERF.keys.shift(); } }, { capture: true, passive: true });
window.addEventListener('mousedown', (e) => { if (PERF.battle) { PERF.keys.push({ t: performance.now(), k: `mouse${e.button}` }); if (PERF.keys.length > 20) PERF.keys.shift(); } }, { capture: true, passive: true });
// (the browser's long frames, 50 ms+: what ran in them)
try {
  if ((PerformanceObserver.supportedEntryTypes || []).includes('long-animation-frame')) {
    new window.PerformanceObserver((list) => {
      if (!PERF.battle) return;
      for (const e of list.getEntries()) {
        const end = e.startTime + e.duration;
        const scripts = (e.scripts || []).map((s) => ({
          src: /tankionline/.test(s.sourceURL || '') ? (s.sourceURL.split('/').pop() || '').split('?')[0] : (s.sourceURL ? 'other' : 'no file'),
          inv: String(s.invoker || s.invokerType || '').slice(0, 40), ms: s.duration, layout: s.forcedStyleAndLayoutDuration || 0,
        })).sort((x, y) => y.ms - x.ms).slice(0, 3);
        const layout = e.styleAndLayoutStart ? Math.max(0, end - e.styleAndLayoutStart) : 0;
        PERF.loaf.push({ start: e.startTime, end, dur: e.duration, layout, scripts });
        if (PERF.loaf.length > 300) PERF.loaf.shift();
      }
    }).observe({ type: 'long-animation-frame', buffered: false });
  }
} catch (e) { /* no long-frame entries: hitches without them */ }

/** The counters from now on (a battle's own numbers). */
function perfReset() {
  for (const it of PERF.items.values()) { it.ms = 0; it.runs = 0; it.max = 0; }
  for (const k of Object.keys(PERF.kinds)) PERF.kinds[k] = 0;
  PERF.since = performance.now();
}
/** The numbers since perfReset: { secs, share (%), kinds (ms), top: [{ kind, label, ms, runs, max }] }. */
function perfReport() {
  const secs = (performance.now() - PERF.since) / 1000;
  const total = Object.values(PERF.kinds).reduce((a, b) => a + b, 0);
  const top = [...PERF.items.values()].filter((i) => i.runs).sort((a, b) => b.ms - a.ms).slice(0, 12).map((i) => ({ ...i }));
  return { secs, share: secs ? total / (secs * 10) : 0, kinds: { ...PERF.kinds }, top, items: PERF.items.size };
}
const perfMs = (v) => (v >= 10 ? v.toFixed(0) : v.toFixed(1));
const perfTime = (ms) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** The battle's line for hud-log.txt. */
function perfBattleLine(b) {
  const r = perfReport();
  const k = r.kinds, pc = (v) => (v / (r.secs * 10)).toFixed(2);
  const top = r.top.slice(0, 8).map((i) => `${i.kind} ${i.label} ${perfMs(i.ms)} ms/${i.runs}${i.max >= 2 ? ` (max ${perfMs(i.max)})` : ''}`).join(', ');
  const worst = b.worst.map((h) => {
    const lf = PERF.loaf.find((l) => l.start < h.end && l.end > h.end - h.gap);
    const lfText = lf ? `; long frame ${perfMs(lf.dur)} ms: ${lf.scripts.map((s) => `${s.src} ${s.inv} ${perfMs(s.ms)}${s.layout >= 1 ? ` (layout ${perfMs(s.layout)})` : ''}`).join(', ') || 'no script'}${lf.layout >= 1 ? `, style/layout/paint ${perfMs(lf.layout)}` : ''}` : '';
    return `${perfMs(h.gap)} ms at ${perfTime(h.at)}${h.keys.length ? ` after ${h.keys.join('+')}` : ''} (client ${perfMs(h.client)}${h.top && h.topMs >= 1 ? `, most ${h.top} ${perfMs(h.topMs)}` : ''}${h.steps && h.steps.length ? `: ${h.steps.map(([w, ms]) => `${w} ${perfMs(ms)}`).join(' + ')}` : ''}${lfText})`;
  }).join('; ');
  return `perf battle ${b.what} ${perfTime(r.secs * 1000)}: client ${r.share.toFixed(2)} % (hooks ${pc(k.hook)}, timers ${pc(k.timer)}, frames ${pc(k.frame)}, observers ${pc(k.observer)}); `
    + `top: ${top}; frames ${b.frames}, hitches ${b.hitches} (25-50 ms ${b.buckets[0]}, 50-100 ${b.buckets[1]}, 100+ ${b.buckets[2]})${worst ? `; worst: ${worst}` : ''}`;
}
function perfBattleEnd() {
  const b = PERF.battle;
  PERF.battle = null;
  if (!b) return;
  if (performance.now() - b.t0 >= 60000) { try { ipcRenderer.send('tk:log', perfBattleLine(b)); } catch (e) { /* no log */ } }
  PERF.loaf = []; PERF.keys = []; PERF.frameSteps = [];
  perfReset();
}
// (in a battle or not, every second: the browser's own timer, not counted)
window.setInterval(() => {
  let inB = false;
  try { inB = accInBattle(); } catch (e) { inB = false; }
  if (inB && !PERF.battle) {
    perfReset();
    let what = '';
    try {
      const nav = window.__tkNav, store = lobbyStore(), s = nav && nav.matchSnap && store ? nav.matchSnap(store) : null;
      if (s) what = [s.map, s.mode].filter((x) => x != null && x !== '').map(String).join(' ');
    } catch (e) { what = ''; }
    PERF.battle = { t0: performance.now(), what: what || '?', last: 0, usual: 0, frames: 0, hitches: 0, buckets: [0, 0, 0], worst: [] };
    PERF.offTicks = 0;
    window.requestAnimationFrame(perfFrame);
  } else if (!inB && PERF.battle && ++PERF.offTicks >= 2) perfBattleEnd();
  else if (inB) PERF.offTicks = 0;
}, 1000);
window.addEventListener('pagehide', () => { try { perfBattleEnd(); } catch (e) { /* none */ } });
