// After a game update (2026-12-03, his wish: more robust against game updates): npm run game-check
// - downloads the game's current script (into the gitignored .cache/game, as the tests do) and runs every patch on it;
// - says whether core names were renamed back (patcher toDialect) or not found for sure;
// - for each patch that no longer matches: the minified names it writes out, and what the update renamed them to (from
//   the last script on which every patch matched, by scripts/name-map.js);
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

/** What the replay window's page hides, gone from the script. */
const checkReplayNames = (code) => checkNames(code, pageNames(fs.readFileSync(path.join(__dirname, '..', 'src', 'replay-page.js'), 'utf8'))).gone.map((g) => g.name);

function checkReplay(code, name) {
  const rep = replayScript(code);
  const missing = [...rep.failed, ...checkReplayNames(code)];
  const optional = [...rep.slow, ...(!rep.hud ? ['custom HUD'] : [])];
  console.log(`replay window (${name}): ${missing.length ? 'FAILED ' + missing.join(', ') : 'required patches and names match'}`);
  if (optional.length) console.log(`  optional features unavailable: ${optional.join(', ')}`);
  if (missing.length) process.exitCode = 1;
  return !missing.length && !optional.length;
}

(async () => {
  if (process.argv.includes('--replays')) {
    const files = fs.existsSync(CACHE) ? fs.readdirSync(CACHE).filter(f => SCRIPT.test(f)).sort() : [];
    if (!files.length) throw new Error('No cached game builds. Run npm run game-check first.');
    for (const f of files) checkReplay(fs.readFileSync(path.join(CACHE, f), 'utf8'), f);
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
  const replayOK = checkReplay(code, name);
  if (!failed.length) {
    // (only the game's real current script, with every game name there too; a file picked by hand (TK_GAME_SCRIPT) is a test)
    if (namesGone || !replayOK) console.log('Keeping the previous last good script until all game and replay checks match.');
    else if (!process.env.TK_GAME_SCRIPT && !offline) { fs.writeFileSync(LAST_GOOD, name); console.log(`all good: ${name} is now the last good script`); } else console.log('all good');
    return;
  }
  for (const f of failed) console.log(`  FAILED ${f.id} (${f.broke ? 'matches, but its result is no working script' : `${f.matches} matches`}): ${f.label}`);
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
