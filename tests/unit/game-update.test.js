/*
 * A whole game update rehearsed (0.3.0): a real one gives every member of the game another name. Here every member gets another one's
 * name of the same length, and every patch must still match and give the same result. A minified name written into a patch
 * that isn't one of the core names (toDialect) shows here, before an update finds it. (dialect.test.js: the core names alone)
 */
const test = require('node:test');
const assert = require('node:assert');
const { applyPatches } = require('../../src/patcher.js');
const { gameScript } = require('./game-script.js');

// (the browser's own names: not the game's to rename)
const NATIVE = new Set(('call then has get set map key max min push some find exec test join open name next add abs size now text from '
  + 'at apply bind sin cos tan pow log exp sqrt floor ceil round props state style slice index split sort pop shift every fill flat keys data type '
  + 'value match trim send close focus blur click src href refs ref raw body head run play stop start load done end catch title label color width').split(' '));

/** member name -> its name after the "update" */
function newNames(game) {
  const names = new Set();
  for (const m of game.matchAll(/[\w$]\)\.([a-z][0-9]|[a-z][a-z0-9]{2,4})=(?:function|[\w$]+[,;])/g)) names.add(m[1]);
  for (const m of game.matchAll(/\.([a-z][a-z0-9]*_\d+)(?![\w$])/g)) names.add(m[1]);
  const keys = new Set([...game.matchAll(/[{,]([a-z][a-z0-9_]{0,12}):/g)].map((m) => m[1])); // (object keys wouldn't follow)
  const groups = new Map();
  for (const n of names) {
    if (keys.has(n) || NATIVE.has(n)) continue;
    const k = n.length + (/_\d+$/.exec(n) || [''])[0];
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(n);
  }
  const to = new Map();
  for (const l of groups.values()) l.forEach((n, i) => to.set(n, l[(i + (l.length >> 1)) % l.length]));
  return to;
}

test('a whole game update rehearsed: every member renamed at once, every patch gives the same result', async (t) => {
  const { name, code: game } = await gameScript();
  const to = newNames(game);
  const back = new Map([...to].map(([a, b]) => [b, a]));
  t.diagnostic(`game script ${name}: ${to.size} members renamed`);
  assert.ok(to.size > 20000, 'enough members renamed');
  const updated = game.replace(/(?<=\.)([a-z][a-z0-9]*(?:_\d+)?)(?![\w$])/g, (n) => to.get(n) || n);

  const before = applyPatches(game), after = applyPatches(updated);
  assert.deepEqual(after.dialect.unsure, [], 'every core name found again');
  assert.deepEqual(after.report.filter((r) => !r.ok).map((r) => r.id), before.report.filter((r) => !r.ok).map((r) => r.id), 'the same patches match');
  // (both back to the game's own names; names handed to the page as texts aside)
  const own = (r, inv) => {
    const core = new Map(r.dialect.renamed);
    return r.code.replace(/(?<=\.)([a-z][\w$]*)(?![\w$])/g, (n) => {
      const o = n.endsWith('$tk') ? n.slice(0, -3) : core.get(n) || n;
      return (inv && inv.get(o)) || o;
    }).replace(/"[a-z][a-z0-9]*(?:_\d+)?"/g, '"~"');
  };
  const a = own(before, null), b = own(after, back);
  let i = 0;
  if (a !== b) while (a[i] === b[i]) i++;
  assert.ok(a === b, `the same patched script, names aside: first difference\n${a.slice(i - 150, i + 150)}\n${b.slice(i - 150, i + 150)}`);
});
