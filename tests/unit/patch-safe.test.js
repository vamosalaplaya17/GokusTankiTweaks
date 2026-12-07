/*
 * A patch that still matches after a game update but writes something broken (0.3.0): only that patch is left out, the game's
 * script stays one that runs. On a tiny stand-in script, with test patches put into the patcher's own list.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('vm');
const { applyPatches, PATCHES } = require('../../src/patcher.js');

const GAME = 'var a="one",b="two",c="three";';
const patch = (id, word, to) => ({ id, label: id, find: new RegExp(`"${word}"`, 'g'), replace: () => to });
/** applyPatches with these patches in front of the real ones (none of which match GAME). */
function run(list, code = GAME) {
  PATCHES.unshift(...list);
  try {
    const r = applyPatches(code);
    return { code: r.code, of: (id) => r.report.find((x) => x.id === id) };
  } finally { PATCHES.splice(0, list.length); }
}

test('a patch whose result is no script is left out, the ones around it stay', () => {
  const r = run([patch('t1', 'one', '"ONE"'), patch('t2', 'two', '"TWO")}('), patch('t3', 'three', '"THREE"')]);
  assert.equal(r.code, 'var a="ONE",b="two",c="THREE";');
  assert.equal(r.of('t1').ok, true);
  assert.deepEqual([r.of('t2').ok, r.of('t2').broke], [false, true], 'F8 shows it as not working');
  assert.equal(r.of('t3').ok, true);
  assert.deepEqual({ ...vm.runInNewContext(`${r.code};({a,b,c})`) }, { a: 'ONE', b: 'two', c: 'THREE' });
});

test('a patch that throws never stops the others', () => {
  const r = run([{ id: 't1', label: 't1', prepare: () => { throw new Error('no such thing'); }, replace: () => '' }, patch('t2', 'two', '"TWO"')]);
  assert.equal(r.of('t1').ok, false);
  assert.equal(r.code, 'var a="one",b="TWO",c="three";');
});

test('all fine: nothing marked as broken; a game script that is none itself: no second round', () => {
  const r = run([patch('t1', 'one', '"ONE"')]);
  assert.ok(!('broke' in r.of('t1')));
  const b = run([patch('t1', 'one', '"ONE"')], `${GAME}}}`);
  assert.equal(b.of('t1').ok, true);
});
