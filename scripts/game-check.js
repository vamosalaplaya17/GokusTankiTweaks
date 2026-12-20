// After a game update (2026-12-03, his wish: more robust against game updates): npm run game-check
// - downloads the game's current script (into the gitignored .cache/game, as the tests do) and runs every patch on it;
// - says whether core names were renamed back (patcher toDialect) or not found for sure;
// - for each patch that no longer matches: the minified names it writes out, and what the update renamed them to (from
//   the last script on which every patch matched, by scripts/name-map.js); where exactly a pattern stops fitting: npm run patch-why;
// - compares what the patches wrote (every window.__tk* / __tkHud.* / tk- mark, counted) with the same patches on the last good
//   script: a patch that still matches but quietly left a part of itself out shows here (--accept: the difference is right);
// - all matching: that script becomes the "last good" one (.cache/game/last-good.txt) for the next update.
// Nothing of the game goes into the repo.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { applyPatches, replayScript, ALL_PATCHES, CORE, pageNames, checkNames, componentProps } = require('../src/patcher.js');
const page = require('./build-preload.js');
const { gameScript, CACHE } = require('../tests/unit/game-script.js');
const { SCRIPT } = require('../src/replay-script.js');

const LAST_GOOD = path.join(CACHE, 'last-good.txt');
const skip = new Set(['test', 'push', 'call', 'slice', 'apply', 'length', 'join', 'index', 'some', 'find', 'map', 'then', 'bind', 'from', 'keys']);

/** The minified-looking names a patch's source writes after a dot (".bas_1", "\\.cas\\(" ...). */
function literalNames(src) {
  const out = new Set();
  for (const m of src.matchAll(/(?:\\\\\.|\\\.|[^\w$\\]\.)([a-z][a-z0-9]{1,3}(?:_\d)?)(?![\w$])/g)) if (!skip.has(m[1])) out.add(m[1]);
  return [...out];
}

/*
 * The game names the page code relies on besides the patches (style classes, screen ids, toString texts; patcher
 * checkNames): the gone ones with the page parts using them; for a gone style property, what its component has now
 * that it didn't have in the last good script (the likely new name).
 */
function namesCheck(code, name) {
  const r = checkNames(code, pageNames(page.joined()));
  if (!r.gone.length) { console.log(`game names: all ${r.checked} the page uses are there`); return 0; }
  process.exitCode = 1;
  console.log(`game names: ${r.gone.length} of ${r.checked} GONE (those page parts quietly do nothing):`);
  const good = fs.existsSync(LAST_GOOD) ? fs.readFileSync(LAST_GOOD, 'utf8').trim() : '';
  const old = good && good !== name && fs.existsSync(path.join(CACHE, good)) ? fs.readFileSync(path.join(CACHE, good), 'utf8') : null;
  for (const g of r.gone) {
    let hint = '';
    if (g.kind === 'class') {
      const comp = g.name.slice(0, g.name.indexOf('-'));
      const now = componentProps(code, comp);
      if (!now.length) hint = 'component gone';
      else if (old) { const was = new Set(componentProps(old, comp)); const added = now.filter((p) => !was.has(p)); hint = added.length ? `new on it: ${added.join(', ')}` : 'nothing new on it'; }
      else hint = `it has: ${now.join(', ')}`;
    }
    console.log(`  ${g.kind} ${g.name} (${g.parts.join(', ')})${hint ? `: ${hint}` : ''}`);
  }
  return r.gone.length;
}

/*
 * What the client wrote into a patched script: every window.__tk* / __tkHud.* name and "tk-..." comment mark with how often.
 * The same patches on the last good script wrote the same ones as often, unless a patch left a part of itself out
 * (2026-12-18: flagMessages matched, but its "captured" time was gone: a local it had written out was renamed) or the
 * game has one place more or fewer now (then: look, and --accept).
 */
function marks(code) {
  const out = new Map();
  for (const m of code.matchAll(/__tk[A-Za-z]\w*(?:\.[A-Za-z_$][\w$]*)?|\/\*tk-[\w-]+\*\//g)) out.set(m[0], (out.get(m[0]) || 0) + 1);
  return out;
}
function marksDiff(was, now) {
  const out = [];
  for (const k of new Set([...was.keys(), ...now.keys()])) if ((was.get(k) || 0) !== (now.get(k) || 0)) out.push(`${k}: ${was.get(k) || 0} -> ${now.get(k) || 0}`);
  return out;
}

/** What the replay window's page hides, gone from the script. */
const checkReplayNames = (code) => checkNames(code, pageNames(fs.readFileSync(path.join(__dirname, '..', 'src', 'replay-page.js'), 'utf8'))).gone.map((g) => g.name);

function checkReplay(code, name, keep) {
  const rep = replayScript(code);
  if (process.argv.includes('--matrix')) {
    const r = applyPatches(code);
    const bad = r.report.filter(x => !x.ok && !x.skipped);
    const names = keep ? checkNames(code, pageNames(page.joined())).gone.map(g => g.name) : [];
    const gaps = [...bad.map(x => x.id), ...(r.dialect?.unsure || []), ...names];
    console.log(`Client on ${name}  ${r.report.length - bad.length}/${r.report.length} patches${gaps.length ? '  Review ' + gaps.join(', ') : ''}`);
    // Historical releases only need playback to work. A gap on the latest cached client is blocking.
    if (keep && (gaps.length || !rep.hud || rep.slow.length)) process.exitCode = 1;
  }
  if (keep) keep.code = rep.code;
  const missing = [...rep.failed, ...checkReplayNames(code)];
  const optional = [...rep.slow, ...(!rep.hud ? ['custom HUD'] : [])];
  const why = (id) => (rep.why && rep.why[id] ? ` (missing: ${rep.why[id]})` : '');
  console.log(`replay window (${name}): ${missing.length ? 'FAILED ' + missing.map((id) => id + why(id)).join(', ') : 'required patches and names match'}`);
  if (optional.length) console.log(`  optional features unavailable: ${optional.map((id) => id + why(id)).join(', ')}`);
  if (missing.length) process.exitCode = 1;
  return !missing.length && !optional.length;
}

(async () => {
  if (process.argv.includes('--replays')) {
    const files = fs.existsSync(CACHE) ? fs.readdirSync(CACHE).filter(f => SCRIPT.test(f)).sort() : [];
    if (!files.length) throw new Error('No cached game builds. Run npm run game-check first.');
    const newest = files.slice().sort((a, b) => fs.statSync(path.join(CACHE, b)).mtimeMs - fs.statSync(path.join(CACHE, a)).mtimeMs)[0];
    for (const f of files) checkReplay(fs.readFileSync(path.join(CACHE, f), 'utf8'), f, f === newest ? {} : null);
    return;
  }
  const { name, code, offline } = await gameScript();
  console.log(`game script: ${name}${offline ? ' (offline: the newest cached one)' : ''}`);
  const t0 = Date.now();
  const r = applyPatches(code);
  console.log(`patched in ${Date.now() - t0} ms`);
  const d = r.dialect || { renamed: [], unsure: [] };
  if (d.renamed.length) console.log(`core names renamed back: ${d.renamed.map(([k, n]) => `${n} -> ${k}`).join(', ')}`);
  if (d.unsure.length) console.log(`core names NOT found for sure: ${d.unsure.join(', ')} (patches using them may fail)`);
  const namesGone = namesCheck(code, name);
  const failed = r.report.filter((x) => !x.ok && !x.skipped);
  console.log(`patches: ${r.report.length - failed.length}/${r.report.length} match`);
  const replay = {};
  const replayOK = checkReplay(code, name, replay);
  // (against the last good script: only when this one is another)
  const lastGood = fs.existsSync(LAST_GOOD) ? fs.readFileSync(LAST_GOOD, 'utf8').trim() : '';
  let quiet = 0;
  if (lastGood && lastGood !== name && fs.existsSync(path.join(CACHE, lastGood))) {
    const old = fs.readFileSync(path.join(CACHE, lastGood), 'utf8');
    const diff = [...marksDiff(marks(applyPatches(old).code), marks(r.code)), ...marksDiff(marks(replayScript(old).code), marks(replay.code)).map((x) => `replay window: ${x}`)];
    if (!diff.length) console.log(`written parts: the same as on ${lastGood}`);
    else {
      console.log(`written parts DIFFER from ${lastGood} (a patch that matches but left a part out? npm run patch-why -- <id> shows its patterns):`);
      for (const x of [...new Set(diff)]) console.log(`  ${x}`);
      if (process.argv.includes('--accept')) console.log('  accepted (--accept)'); else { quiet = diff.length; process.exitCode = 1; }
    }
  }
  if (!failed.length) {
    // (only the game's real current script, with every game name there too; a file picked by hand (TK_GAME_SCRIPT) is a test)
    if (namesGone || !replayOK || quiet) console.log('Keeping the previous last good script until all game and replay checks match.');
    else if (!process.env.TK_GAME_SCRIPT && !offline) { fs.writeFileSync(LAST_GOOD, name); console.log(`all good: ${name} is now the last good script`); } else console.log('all good');
    return;
  }
  for (const f of failed) console.log(`  FAILED ${f.id} (${f.broke ? 'matches, but its result is no working script' : `${f.matches} matches`}${f.missing ? `; missing: ${f.missing}` : ''}): ${f.label}`);
  const good = fs.existsSync(LAST_GOOD) ? fs.readFileSync(LAST_GOOD, 'utf8').trim() : '';
  if (!good || good === name || !fs.existsSync(path.join(CACHE, good))) {
    console.log('no earlier script on which everything matched: no rename hints');
    process.exitCode = 1;
    return;
  }
  // the renames between the last good script and this one (scripts/name-map.js: old name -> [[new, votes], ...])
  const mapFile = path.join(CACHE, `map-${good}-${name}.json`);
  if (!fs.existsSync(mapFile)) {
    console.log(`mapping names ${good} -> ${name} ...`);
    execFileSync(process.execPath, [path.join(__dirname, 'name-map.js'), path.join(CACHE, good), path.join(CACHE, name), mapFile], { stdio: 'ignore' });
  }
  const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
  const byId = new Map(ALL_PATCHES().map((p) => [p.id, p]));
  for (const f of failed) {
    const p = byId.get(f.id);
    if (!p) continue;
    const src = [p.apply, p.prepare, p.find, p.replace].filter(Boolean).map((x) => String(x)).join('\n');
    // (core names are translated back before patching: not a cause)
    const hints = literalNames(src).filter((n) => !(n in CORE)).map((n) => {
      const to = map[n] && map[n][0];
      return to && to[0] !== n ? `${n} -> ${to[0]} (${to[1]}x)` : null;
    }).filter(Boolean);
    console.log(`  ${f.id}: ${hints.length ? `renamed: ${hints.join(', ')}` : 'none of its written names was renamed: the code around it changed'}`);
  }
  process.exitCode = 1;
})().catch((e) => { console.error(e.message); process.exitCode = 2; });
