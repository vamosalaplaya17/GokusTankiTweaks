/*
 * Pure helpers of the page script (src/preload.js), cut out and run alone (preload-fns.js), and two checks over its text:
 * no regex that lost its backslashes (a shell heredoc ate them more than once: presetFreeName's "/ (d+)$/" made copies
 * "Name (2) (2)", found 2026-12-04) and no histEsc text inside a single-quoted attribute (histEsc doesn't escape ').
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { preloadFns, PRELOAD_LINES } = require('./preload-fns.js');

test('histEsc: the four HTML characters, nothing else; null and undefined = empty', () => {
  const { histEsc } = preloadFns(['histEsc']);
  assert.equal(histEsc('<a href="x">Tom & Jerry</a>'), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&lt;/a&gt;');
  assert.equal(histEsc(null), '');
  assert.equal(histEsc(undefined), '');
  assert.equal(histEsc(42), '42');
  assert.equal(histEsc('it\'s'), 'it\'s');
});

test('preset names: taken in any case (but not by itself), the next free "(n)" counts on from the base name', () => {
  const settings = { battlePresets: [{ label: 'Rail CTF' }, { label: 'Rail CTF (2)' }, { label: 'Other' }] };
  const { presetNameTaken, presetFreeName } = preloadFns(['presetNameTaken', 'presetFreeName'], { settings });
  assert.equal(presetNameTaken('rail ctf'), true);
  assert.equal(presetNameTaken('  RAIL CTF  '), true);
  assert.equal(presetNameTaken('Rail CTF', 0), false, 'its own name, while editing it');
  assert.equal(presetNameTaken(''), false);
  assert.equal(presetNameTaken('New'), false);
  assert.equal(presetFreeName('Rail CTF'), 'Rail CTF (3)');
  assert.equal(presetFreeName('Rail CTF (2)'), 'Rail CTF (3)', 'a copy of a copy: not "Rail CTF (2) (2)"');
  assert.equal(presetFreeName('Other'), 'Other (2)');
  assert.equal(presetFreeName('Year (1999) cup'), 'Year (1999) cup (2)', 'only a "(n)" at the end counts');
});

test('the player\'s storage prefix: Kotlin Long hashCode (low ^ high) of the hex id', () => {
  const { userPrefix } = preloadFns(['userPrefix']);
  assert.equal(userPrefix('1'), '1');
  assert.equal(userPrefix('100000001'), '0');
  assert.equal(userPrefix('ffffffff'), '-1');
  assert.equal(userPrefix('1234567890abcdef'), String((0x90abcdef | 0) ^ 0x12345678));
  assert.equal(userPrefix('not hex'), null);
});

test('longHex: a Kotlin Long (two 32-bit halves) as the game writes it in hex', () => {
  const { longHex } = preloadFns(['longHex']);
  assert.equal(longHex({ a: 1, b: 1 }), '100000001');
  assert.equal(longHex({ a: -1, b: 0 }), 'ffffffff');
  assert.equal(longHex({ a: 0x90abcdef | 0, b: 0x12345678 }), '1234567890abcdef');
  assert.equal(longHex(255), 'ff');
  assert.equal(longHex(null), null);
  assert.equal(longHex({ a: 1 }), null);
});

test('hexLong: back to a Long of the given one\'s class (match history clan ids), longHex round trip', () => {
  const { longHex, hexLong } = preloadFns(['longHex', 'hexLong']);
  function Long(lo, hi) { this.lo = lo; this.hi = hi; }
  const like = new Long(0, 0);
  for (const [lo, hi] of [[1, 1], [-1, 0], [0x90abcdef | 0, 0x12345678], [5, -1], [-7, -2], [0, 0]]) {
    const l = hexLong(longHex(new Long(lo, hi)), like);
    assert.ok(l instanceof Long);
    assert.deepEqual([l.lo, l.hi], [lo, hi]);
  }
  assert.equal(hexLong('ff', null), null);
  assert.equal(hexLong('', like), null);
  assert.equal(hexLong('xyz', like), null);
});

test('key labels: Ctrl / Alt / Shift first, short names for arrows and friends', () => {
  const { keyText } = preloadFns(['KEY_NAMES', 'keyText']);
  assert.equal(keyText({ code: 'F8' }), 'F8');
  assert.equal(keyText({ code: 'KeyF', ctrl: true }), 'Ctrl+F');
  assert.equal(keyText({ code: 'Digit5', alt: true, shift: true }), 'Alt+Shift+5');
  assert.equal(keyText({ code: 'ArrowUp' }), 'Up');
  assert.equal(keyText({ code: 'Numpad7' }), 'Num7');
  assert.equal(keyText(null), '');
});

test('modes and preset texts: short mode names, sentence-case options, type and theme names, ∞ limits', () => {
  const f = preloadFns(['MODE_SHORT', 'modeShort', 'presetOptText', 'presetTypeName', 'presetThemeName', 'presetLimit']);
  assert.equal(f.modeShort('CTF'), 'CTF');
  assert.equal(f.modeShort('AS'), 'ASL');
  assert.equal(f.modeShort('RUGBY'), 'RGB');
  assert.equal(f.modeShort('TUTORIAL'), '');
  assert.equal(f.modeShort(null), '');
  assert.equal(f.presetOptText('BONUS BOXES'), 'Bonus boxes');
  assert.equal(f.presetOptText('Already mixed'), 'Already mixed');
  assert.equal(f.presetTypeName('NO_FORMAT', 'whatever'), 'PRO battles');
  assert.equal(f.presetTypeName('SPORT', 'Sport'), 'Sport');
  assert.equal(f.presetThemeName('SUMMER_NIGHT'), 'Summer night');
  for (const v of [null, '', '∞', '0', 0]) assert.equal(f.presetLimit(v), '∞', String(v));
  assert.equal(f.presetLimit('15'), '15');
});

test('preset ranks: the game\'s rule (lowest up to your rank, highest from your rank), the map\'s default when unset', () => {
  const { presetRanks } = preloadFns(['presetRanks']);
  const api = (r) => ({ ranks: () => r });
  const r = { min: 1, max: 31, user: 20, defMin: 5, defMax: 25 };
  assert.deepEqual({ ...presetRanks(api(r), {}, {}) }, { lo: 1, hi: 31, user: 20, min: 5, max: 25 });
  assert.deepEqual({ ...presetRanks(api(r), {}, { minRank: 12, maxRank: 28 }) }, { lo: 1, hi: 31, user: 20, min: 12, max: 28 });
  // (saved when you were higher / lower: back into the rule's ranges)
  assert.deepEqual({ ...presetRanks(api(r), {}, { minRank: 25, maxRank: 10 }) }, { lo: 1, hi: 31, user: 20, min: 20, max: 20 });
  assert.equal(presetRanks(api({ ...r, user: 0 }), {}, {}), null, 'no rank known');
  assert.equal(presetRanks(api(null), {}, {}), null);
  assert.equal(presetRanks(null, {}, {}), null);
});

test('no regex in the sources lost its backslashes ("(d+)" meant as "\\(\\d+\\)")', () => {
  const src = path.join(__dirname, '..', '..', 'src');
  const hits = [];
  for (const f of fs.readdirSync(src).filter((x) => x.endsWith('.js'))) {
    fs.readFileSync(path.join(src, f), 'utf8').split('\n').forEach((l, i) => {
      if (/(?<!\\)\((?:d|s|w|S|D|W)[+*?]\)/.test(l)) hits.push(`src/${f}:${i + 1}: ${l.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(hits, []);
});

test('histEsc text never inside a single-quoted HTML attribute (it doesn\'t escape \')', () => {
  const hits = [];
  PRELOAD_LINES.forEach((l, i) => { if (/=\s*'[^'\n]*\$\{\s*histEsc\(/.test(l) || /=\s*'\s*\+\s*histEsc\(/.test(l)) hits.push(`src/preload.js:${i + 1}`); });
  assert.deepEqual(hits, []);
});
