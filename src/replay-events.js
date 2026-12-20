'use strict';

const { Worker, workerData, parentPort, isMainThread } = require('node:worker_threads');
const { tape, MARK } = require('./replay-tape');

// Derive times from the same trimmed timeline used by the viewer, including later rounds.
function moments(t) {
  const events = [], runs = new Map(), heat = Array(60).fill(0);
  const me = t.me?.join(), bins = heat.map(() => ({ top: null, other: null }));
  // Preview one play and at most one different standout event. A streak
  // already represents its kills. Keep this ranking separate from the reel.
  const priority = e => e ? e.weight || ({ capture: 3, gold: 2, return: 2 }[e.kind] || 0) : -1;
  const push = (at, kind, id, n = 1, end = at, side = 0, victim = '') => {
    const weight = kind === 'hit' ? 4 + n * 2 : kind === 'multi' ? n * 2 : kind === 'kill' ? 1 : 0;
    const e = { at, end, kind, id, n, weight, side: side || t.sides?.[id] || 0,
      mine: !!me && id === me, name: String(t.names?.[id] || '').slice(0, 40) };
    const i = Math.min(59, Math.floor(60 * (at - t.from) / Math.max(1, t.end - t.from)));
    const b = bins[i];
    if (victim) e.victim = String(t.names?.[victim] || '').slice(0, 40);
    if (priority(e) > priority(b.top)) {
      if (b.top?.kind !== kind && priority(b.top) >= 2) b.other = b.top;
      b.top = e;
    } else if (kind !== b.top.kind && priority(e) >= 2 && priority(e) > priority(b.other)) b.other = e;
    heat[i] += Math.max(1, weight);
    events.push(e);
  };
  const K = t.kills || { ms: [] }, M = t.marks || { ms: [] };
  for (let i = 0; i < K.ms.length; i++) {
    const at = K.ms[i], id = K.ids[K.by[i]];
    if (!id || at < t.from || at > t.end) continue;
    push(at, 'kill', id, 1, at, 0, K.ids[K.who?.[i]]);
    let r = runs.get(id);
    if (!r || at - r.end > 4000) {
      if (r?.n >= 2) push(r.at, 'multi', id, r.n, r.end);
      runs.set(id, r = { at, n: 0 });
    }
    r.end = at; r.n++;
  }
  for (const [id, r] of runs) if (r.n >= 2) push(r.at, 'multi', id, r.n, r.end);
  for (let i = 0; i < M.ms.length; i++) {
    const at = M.ms[i], k = M.kind[i];
    if (at < t.from || at > t.end) continue;
    const kind = k === MARK.home ? 'capture' : k === MARK.gold ? 'gold' : k === MARK.back ? 'return'
      : k === MARK.taken ? 'pickup' : k === MARK.dropped ? 'drop' : k === MARK.hits ? 'hit' : '';
    if (kind) push(at, kind, M.ids[M.who[i]] || '', M.n[i] || 1, at, M.side?.[i]);
  }
  // An objective can finish a fight, but a quiet trip to base is not a highlight.
  const recent = new Map();
  for (const e of events.sort((a, b) => a.end - b.end)) {
    if (e.weight) { recent.set(e.id, e); continue; }
    if (e.kind === 'pickup' || e.kind === 'drop') continue;
    const fight = recent.get(e.id);
    if (fight && e.end - fight.end <= 4000) {
      fight.weight += 2;
      fight.finish = e.end;
    }
  }
  // Follow the actual route, including recoveries. Long stalemates stay
  // available on demand without taking over the automatic reel.
  const deliveries = [], candidates = events.slice();
  for (const { legs, end } of M.deliveries || []) {
    const { at, id } = legs[0];
    if (at < t.from || end > t.end || end <= at) continue;
    const changes = legs.slice(1).map((leg, i) => ({
      at: Math.max(legs[i].drop, leg.at - 1500), id: leg.id,
    }));
    deliveries.push({ at: Math.max(t.from, at - 2500), pickup: at, end: Math.min(t.end, end + 1500), capture: end, id, changes });
    if (end - at < 4000 || end - at > 45000 || legs.some((leg, i) => i && leg.at - legs[i-1].drop > 8000)) continue;
    const fought = legs.some(leg => events.some(e => e.id === leg.id && e.weight && e.at >= leg.at && e.at <= (leg.drop ?? end)));
    candidates.push({ at, end, id, changes, weight: 5 + (fought ? 6 : 0) + (changes.length ? 4 : 0) });
  }
  candidates.sort((a, b) => b.weight - a.weight || a.at - b.at);
  events.sort((a, b) => b.weight - a.weight || a.at - b.at);
  const best = events.find(x => x.mine && x.weight) || events.find(x => x.weight);
  const reel = [];
  for (const e of candidates) {
    if (!e.weight) break;
    let at = Math.max(t.from, e.at - 3500), end = Math.min(t.end, (e.finish || e.end) + 2000);
    // Let adjacent plays share the available lead-in, but never cut a streak in half.
    for (const x of reel) {
      if (x.end < e.at) at = Math.max(at, x.end + 1);
      else if (x.at > e.end) end = Math.min(end, x.at - 1);
      else { end = at; break; }
    }
    if (end <= at || at > Math.max(t.from, e.at - 1500) || end < Math.min(t.end, e.end + 1000)) continue;
    reel.push({ at, end, id: e.id, ...(e.changes ? { changes: e.changes } : {}) });
    if (reel.length === 10) break;
  }
  return { from: t.from, heat, bins, best, deliveries, reel: reel.sort((a, b) => a.at - b.at),
    events: events.filter(e => ['multi', 'hit', 'gold'].includes(e.kind)).sort((a, b) => Number(b.mine) - Number(a.mine)).slice(0, 500).sort((a, b) => a.at - b.at) };
}

// One on-demand worker for the library. Don't decode a folder in the game or on the main thread.
if (!isMainThread && workerData?.replayEvents) {
  const fs = require('node:fs'), replays = require('./replays');
  parentPort.on('message', file => {
    try {
      const r = replays.read(fs.readFileSync(file));
      const { from, events } = moments(tape(replays.records(r.raw, r.cut || !r.meta.end), r.meta));
      parentPort.postMessage({ from, events });
    } catch { parentPort.postMessage(null); }
  });
}
function eventReader() {
  let worker, timer, pending;
  return file => {
    if (!file || pending) return Promise.resolve(null);
    clearTimeout(timer);
    return new Promise(resolve => {
      if (!worker) {
        const w = worker = new Worker(__filename, { workerData: { replayEvents: true } });
        w.on('error', () => {}); // exit also fires on an exception
        w.on('exit', () => {
          if (worker !== w) return;
          worker = null;
          if (pending) pending(null);
          pending = null;
        });
      }
      pending = resolve;
      worker.once('message', result => {
        pending = null;
        resolve(result);
        timer = setTimeout(() => { const w = worker; worker = null; w?.terminate(); }, 5000);
        timer.unref();
      });
      worker.postMessage(file);
    });
  };
}
module.exports = { moments, eventReader };
