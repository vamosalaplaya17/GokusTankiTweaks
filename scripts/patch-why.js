// After a game update: WHERE does a failing patch stop fitting? npm run patch-why [-- <id> ...] (no id: every patch that
// fails on the newest script; TK_GAME_SCRIPT=<file> picks the new one, TK_OLD_SCRIPT=<file> the one to compare with,
// default .cache/game/last-good.txt's).
// Runs the patches on the last good script and on the new one and watches every pattern a failing patch searches with.
// For the first pattern that finds something else than before: the longest start of it that still matches the new
// script, the new code there (| = where the pattern stops fitting) and the old code at the same place of the pattern:
// what is right of the two | is the difference to write the pattern around. Prints short pieces of the game's script
// to the terminal only: nothing of the game goes into the repo.
const fs = require('fs');
const path = require('path');
const { applyPatches, replayScript, ALL_PATCHES, REPLAY_PATCHES } = require('../src/patcher.js');
const { gameScript, CACHE } = require('../tests/unit/game-script.js');

const exec0 = RegExp.prototype.exec;
let rec = null; // the watched patch running now: Map source/flags -> { source, flags, hits, on, at, text }
const plain = (flags) => flags.split('').filter((c) => c !== 'g' && c !== 'y').join('');
function exec1(s) {
  const r = exec0.call(this, s);
  if (rec) {
    const flags = plain(this.flags), k = this.source + '/' + flags;
    let e = rec.get(k);
    if (!e) rec.set(k, e = { source: this.source, flags, hits: 0, on: s, all: [] });
    if (r) { e.hits++; if (e.all.length < 4) e.all.push({ at: r.index, len: r[0].length, on: s }); }
  }
  return r;
}

// every patch's functions: recording while a watched one runs (only then: the hook makes matching slower)
const watched = new Set();
let store = new Map(); // id -> Map (of the run in progress)
for (const p of [...ALL_PATCHES(), ...REPLAY_PATCHES]) {
  const wrap = (fn) => function (...a) {
    if (!watched.has(p.id)) return fn.apply(this, a);
    const mine = new Map();
    store.set(p.id, mine); // (run twice: the last one counts)
    const before = rec;
    rec = mine;
    RegExp.prototype.exec = exec1;
    try { return fn.apply(this, a); } finally { rec = before; if (!before) RegExp.prototype.exec = exec0; }
  };
  if (p.apply) p.apply = wrap(p.apply);
  // (find / replace patches: their pattern is matched by the patcher itself: matched here once more, to be seen)
  const prep = p.prepare, find = p.find;
  if (prep || find) p.prepare = wrap((code) => { const re = prep ? prep(code) : find; if (re) code.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)); return re; });
}

function run(code, replay) {
  store = new Map();
  const res = replay ? replayScript(code) : applyPatches(code);
  return { res, seen: store };
}

/** The pattern's pieces between names: the same for one pattern written with other game names. */
const NAME = /(?:[A-Za-z0-9_]|\\?\$)+/g;
const shape = (src) => src.replace(NAME, '\u0001');
/** A start of a pattern as a pattern of its own (open brackets closed), or null. */
function startOf(src, cut, flags) {
  const head = src.slice(0, cut);
  if (/(?:\||\(|\(\?[:=!]|\(\?<[=!]|\\)$/.test(head) && !/\\\\$/.test(head) && !/\\[(|]$/.test(head)) return null;
  let depth = 0, cls = false;
  for (let i = 0; i < head.length; i++) {
    const c = head[i];
    if (c === '\\') { i++; continue; }
    if (cls) { if (c === ']') cls = false; continue; }
    if (c === '[') cls = true; else if (c === '(') depth++; else if (c === ')') depth--;
  }
  if (cls) return null;
  try { return new RegExp(head + ')'.repeat(Math.max(0, depth)), flags); } catch { return null; }
}
/** The longest start of the pattern that matches `on`: { cut, re } (cut = its length in the source). */
function longest(src, flags, on) {
  const cuts = [];
  for (let c = 1; c <= src.length; c++) if (startOf(src, c, flags)) cuts.push(c);
  let lo = 0, hi = cuts.length - 1, best = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, re = startOf(src, cuts[mid], flags);
    if (re.test(on)) { best = { cut: cuts[mid], re }; lo = mid + 1; } else hi = mid - 1;
  }
  return best;
}
/** The same place of the same pattern written with other names: after as many names. */
function sameCut(from, cut, to) {
  const n = (from.slice(0, cut).match(NAME) || []).length;
  const inName = /[\w$]$/.test(from.slice(0, cut)) && /^[\w$]/.test(from.slice(cut));
  let i = 0;
  for (const m of to.matchAll(NAME)) { i++; if (i === n) return inName ? m.index + m[0].length : m.index + m[0].length + (from.slice(0, cut).length - (lastName(from, cut))); }
  return n ? to.length : cut;
}
function lastName(src, cut) { let end = 0; for (const m of src.slice(0, cut).matchAll(NAME)) end = m.index + m[0].length; return end; }

const clip = (s, n) => (s.length > n ? `${s.slice(0, n)} ...` : s);
const show = (on, at, len, before = 220, after = 260) => `${at + len - before > 0 ? '... ' : ''}${on.slice(Math.max(0, at + len - before), at + len)} | ${on.slice(at + len, at + len + after)} ...`;

function explain(id, was, now, missing, ok) {
  console.log(`\n== ${id}${ok ? ': matches the new script' : ''}${missing ? ` (it says: missing ${missing})` : ''}`);
  const a = was ? [...was.values()] : [], b = now ? [...now.values()] : [];
  if (!b.length) { console.log('  searched with no pattern on the new script (left out before its first search, or it needs another patch / core name)'); return; }
  if (!a.length) console.log('  (not run on the old script: no comparison)');
  let told = 0;
  for (let i = 0; i < b.length && told < 3; i++) {
    const n = b[i], o = a[i] && shape(a[i].source) === shape(n.source) ? a[i] : null;
    if (a.length && !o) { console.log(`  pattern ${i + 1}: from here the patch went another way than on the old script (stopping)`); break; }
    if (o ? o.hits === n.hits : n.hits > 0) continue;
    told++;
    console.log(`  pattern ${i + 1} of ${b.length}: found ${n.hits} time(s) now${o ? `, ${o.hits} before` : ''}:\n    /${clip(n.source, 700)}/`);
    if (n.hits > 0 || !o || !o.hits) {
      n.all.forEach((h, k) => console.log(`    now #${k + 1} @${h.at}: ${show(h.on, h.at, 0, 80, Math.min(h.len, 200) + 80)}`));
      if (o) o.all.forEach((h, k) => console.log(`    before #${k + 1} @${h.at}: ${show(h.on, h.at, 0, 80, Math.min(h.len, 200) + 80)}`));
      if (n.hits > 0) continue;
    }
    const best = longest(n.source, n.flags, n.on);
    if (!best) { console.log('    not even its start matches the new script'); continue; }
    const g = new RegExp(best.re.source, `${n.flags}g`);
    const hits = [...n.on.matchAll(g)];
    console.log(`    fits up to ${best.cut} of ${n.source.length} characters (${hits.length} place(s)); the pattern goes on with:\n      ${clip(n.source.slice(best.cut), 160)}`);
    hits.slice(0, 2).forEach((h) => console.log(`    NEW @${h.index}: ${show(n.on, h.index, h[0].length)}`));
    if (o && o.all.length) {
      const h = o.all[0], cut = sameCut(n.source, best.cut, o.source);
      const re = startOf(o.source, cut, `${o.flags}y`) || startOf(o.source, lastName(o.source, cut), `${o.flags}y`);
      if (re) { re.lastIndex = h.at; const m = exec0.call(re, h.on); if (m) { console.log(`    OLD @${h.at}: ${show(h.on, h.at, m[0].length)}`); continue; } }
      console.log(`    OLD @${h.at} (whole match): ${clip(h.on.slice(h.at, h.at + h.len), 500)}`);
    }
  }
  if (!told) console.log(ok ? '  every pattern finds as much as on the old script' : '  every pattern finds as much as before: a later check of the patch fails (its own "missing" above, or what it does with the matches)');
}

(async () => {
  const ids = process.argv.slice(2).filter((x) => !x.startsWith('-'));
  const { name, code } = await gameScript();
  const good = process.env.TK_OLD_SCRIPT || path.join(CACHE, fs.existsSync(path.join(CACHE, 'last-good.txt')) ? fs.readFileSync(path.join(CACHE, 'last-good.txt'), 'utf8').trim() : '');
  const old = fs.existsSync(good) && fs.statSync(good).isFile() && path.basename(good) !== name ? fs.readFileSync(good, 'utf8') : null;
  console.log(`new: ${name}, old: ${old ? path.basename(good) : 'none (no last good script in .cache/game: only the new one is shown)'}`);
  const replayIds = new Set(REPLAY_PATCHES.map((p) => p.id));
  if (ids.length) ids.forEach((id) => watched.add(id));
  else {
    applyPatches(code).report.filter((x) => !x.ok && !x.skipped).forEach((x) => watched.add(x.id));
    const rep = replayScript(code);
    [...rep.failed, ...rep.slow].forEach((id) => watched.add(id));
  }
  if (!watched.size) { console.log('every patch matches'); return; }
  const known = new Set([...ALL_PATCHES(), ...REPLAY_PATCHES].map((p) => p.id));
  for (const id of watched) if (!known.has(id)) { console.log(`no patch "${id}"`); watched.delete(id); }
  for (const replay of [false, true]) {
    const mine = [...watched].filter((id) => replayIds.has(id) === replay);
    if (!mine.length) continue;
    const now = run(code, replay), was = old ? run(old, replay) : { seen: new Map() };
    const why = replay ? now.res.why || {} : Object.fromEntries(now.res.report.filter((x) => x.missing).map((x) => [x.id, x.missing]));
    const bad = new Set(replay ? [...now.res.failed, ...now.res.slow] : now.res.report.filter((x) => !x.ok).map((x) => x.id));
    for (const id of mine) explain(id, was.seen.get(id), now.seen.get(id), why[id], !bad.has(id));
  }
})().catch((e) => { console.error(e.stack || e.message); process.exitCode = 2; });
