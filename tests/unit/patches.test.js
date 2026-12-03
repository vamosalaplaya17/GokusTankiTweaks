/*
 * Every patch on the game's current script: each matches exactly once, a second run changes nothing (except uiScale /
 * fund, which re-apply by design), the result still compiles, and what the client calls on the patched game exists:
 * __tkNav's members, the __tkHud hooks the patches call, the window.__tk* parts the page reads.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { applyPatches } = require('../../src/patcher.js');
const { gameScript } = require('./game-script.js');

const PRELOAD = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'preload.js'), 'utf8');
const REAPPLY = ['fund', 'uiScale']; // (these two match their own output again on purpose)
// (names called on a variable "nav" in the preload that are DOM elements, not __tkNav)
const DOM = new Set(['querySelector', 'querySelectorAll', 'getBoundingClientRect', 'append', 'appendChild', 'prepend', 'remove',
  'contains', 'closest', 'style', 'setAttribute', 'getAttribute', 'removeAttribute', 'hasAttribute', 'addEventListener',
  'removeEventListener', 'classList', 'dataset', 'matches', 'insertBefore', 'replaceChildren', 'focus', 'click']);

/** The top-level members of the injected window.__tkNav={...} object. */
function navMembers(code) {
  const i = code.indexOf('__tkNav=function(');
  if (i < 0) return null;
  const r = code.indexOf('return{', i) + 'return'.length;
  const names = [];
  let d = 0;
  for (let j = r; j < code.length; j++) {
    const c = code[j];
    if (c === '{' || c === '(' || c === '[') d++;
    else if (c === '}' || c === ')' || c === ']') { d--; if (d === 0) break; }
    else if (d === 1 && (code[j - 1] === '{' || code[j - 1] === ',')) {
      const m = code.slice(j, j + 60).match(/^([\w$]+):(function\([^)]*\)\{[^}]{0,20}\})?/);
      if (m) names.push({ name: m[1], body: m[2] || '' });
    }
  }
  return names;
}

test('patches on the current game script', async (t) => {
  const { name, code, offline } = await gameScript();
  t.diagnostic(`game script ${name}${offline ? ' (offline: the newest cached one)' : ''}`);
  const first = applyPatches(code);

  for (const r of first.report) {
    await t.test(`patch ${r.id}`, () => assert.ok(r.ok, `"${r.label}" matched ${r.matches} times (must be exactly 1)`));
  }

  await t.test('a second run changes nothing', () => {
    const again = applyPatches(first.code).report.filter((r) => r.ok).map((r) => r.id).sort();
    assert.deepStrictEqual(again, REAPPLY);
  });

  await t.test('the patched script still compiles', () => {
    assert.doesNotThrow(() => new vm.Script(first.code, { filename: name }));
  });

  await t.test('__tkNav has every member the client calls, none empty', () => {
    const members = navMembers(first.code);
    assert.ok(members && members.length, 'window.__tkNav not found in the patched script');
    const have = new Set(members.map((m) => m.name));
    const used = new Set([...PRELOAD.matchAll(/\bnav\.([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1]).filter((n) => !DOM.has(n)));
    assert.deepStrictEqual([...used].filter((n) => !have.has(n)), [], 'called by preload.js but not in __tkNav');
    // (a sub-API that couldn't be resolved comes out as an empty function: the patch says ok, the feature gets nothing)
    const empty = members.filter((m) => /^function\([^)]*\)\{(return(''|""|null|void 0|!1)?;?)?\}$/.test(m.body)).map((m) => m.name);
    assert.deepStrictEqual(empty, [], 'empty __tkNav members');
  });

  await t.test('every __tkHud hook the patches call exists in preload.js', () => {
    const called = new Set([...first.code.matchAll(/__tkHud\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));
    const has = (n) => PRELOAD.includes(`\n  ${n}(`) || PRELOAD.includes(`\n  async ${n}(`) || PRELOAD.includes(`\n  ${n}: `)
      || PRELOAD.includes(`hud.${n} = `) || PRELOAD.includes(`hud.${n}=`);
    assert.deepStrictEqual([...called].filter((n) => !has(n)), []);
  });

  await t.test('every window.__tk* part the page reads is set somewhere', () => {
    const reads = new Set([...PRELOAD.matchAll(/window\.(__tk\w+)/g)].map((m) => m[1]));
    const set = new Set([...PRELOAD.matchAll(/window\.(__tk\w+)\s*=[^=]/g), ...first.code.matchAll(/window\.(__tk\w+)\s*=[^=]/g)].map((m) => m[1]));
    assert.deepStrictEqual([...reads].filter((n) => !set.has(n)), []);
  });
});
