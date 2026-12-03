/*
 * Game updates rename the game's core internal names (2026-11-27: the store's state field faq_1 -> bas_1, 26 patches
 * failed at once). The patcher finds them again and renames them back (toDialect). Here: each core name is found in
 * today's script; then an "update" is simulated by renaming all of them, and every patch must still match with the
 * same result as on today's script.
 */
const test = require('node:test');
const assert = require('node:assert');
const { applyPatches, findCore, toDialect, CORE } = require('../../src/patcher.js');
const { gameScript } = require('./game-script.js');

const esc = (s) => s.replace(/\$/g, '\\$');
const prop = (name) => new RegExp(`(?<=\\.)${esc(name)}(?![\\w$])`, 'g');

test('the core names: found in today\'s script, and renamed back after a simulated update', async (t) => {
  const { name, code } = await gameScript();
  t.diagnostic(`game script ${name}`);
  const found = findCore(code);
  for (const known of Object.keys(CORE)) assert.equal(found[known], known, `${CORE[known]} (${known}) found as itself`);
  const same = toDialect(code);
  assert.deepEqual([same.renamed, same.unsure], [[], []], 'nothing to rename in today\'s script');
  assert.equal(same.code, code);

  // the "update": every core name renamed to one the script doesn't have
  let updated = code;
  const to = {};
  Object.keys(CORE).forEach((known, i) => {
    let n = known.endsWith('_1') ? `zq${i}x_1` : `zq${i}x`;
    while (prop(n).test(updated)) n = `z${n}`;
    to[known] = n;
    updated = updated.replace(prop(known), n);
  });
  for (const known of Object.keys(CORE)) assert.ok(!prop(known).test(updated), `${known} gone from the "updated" script`);

  const before = applyPatches(code);
  const after = applyPatches(updated);
  assert.deepEqual(after.dialect.renamed.sort(), Object.keys(CORE).map((k) => [k, to[k]]).sort(), 'every core name renamed back');
  assert.deepEqual(after.dialect.unsure, []);
  const failed = after.report.filter((r) => !r.ok).map((r) => r.id);
  assert.deepEqual(failed, before.report.filter((r) => !r.ok).map((r) => r.id), 'the same patches match as on today\'s script');
  assert.equal(after.code, before.code, 'the same patched script');
});

test('the core names: never a rename when the known name means something else in the script', () => {
  // (a script where "cas" is taken by another member and the dispatch is called "qqq": left alone, reported unsure)
  const code = 'function G(t){this.a=t}(G).toString=function(){return"GoTo(screen="+this.a};x.qqq(new G(1));x.qqq(new G(2));'
    + 'x.qqq(new G(3));x.qqq(new G(4));x.qqq(new G(5));x.qqq(new G(6));y.cas=1;';
  const r = toDialect(code);
  assert.ok(r.unsure.includes('cas'), 'dispatch reported unsure');
  assert.ok(!r.renamed.some(([k]) => k === 'cas'));
  assert.ok(r.code.includes('x.qqq(new G(1))') && r.code.includes('y.cas=1'), 'the script unchanged there');
});
