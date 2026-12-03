/*
 * The client's own code: every file compiles, no stray control characters, the settings line up (every F8 switch and key
 * is saved and has a default), and the repo stays publishable (nothing of the game, no secrets, no personal words).
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const SRC = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js')).map((f) => `src/${f}`);
const PRELOAD = read('src/preload.js');
const MAIN = read('src/main.js');

/** The keys of an object literal's top level, comments left out. */
function topKeys(text) {
  const keys = [];
  let d = 0;
  for (const line of text.split('\n')) {
    const code = line.replace(/\/\/.*$/, '');
    if (d === 1) { const m = code.match(/^\s+([A-Za-z_$][\w$]*):/); if (m) keys.push(m[1]); }
    for (const c of code) { if ('{(['.includes(c)) d++; else if ('})]'.includes(c)) d--; }
  }
  return keys;
}
const defaults = () => {
  const at = MAIN.indexOf('const DEFAULT_SETTINGS = {');
  return topKeys(MAIN.slice(at + 'const DEFAULT_SETTINGS = '.length, MAIN.indexOf('\n};', at) + 3));
};
const saved = () => {
  const at = PRELOAD.indexOf('return ({', PRELOAD.indexOf('function savePayload()'));
  return topKeys(PRELOAD.slice(at + 'return ('.length, PRELOAD.indexOf('\n    });', at) + 7));
};

test('every source file compiles', () => {
  for (const f of SRC) {
    assert.doesNotThrow(() => new vm.Script(`(function(exports,require,module,__filename,__dirname){${read(f)}\n})`, { filename: f }), f);
  }
});

test('no raw control characters in the sources', () => {
  for (const f of [...SRC, 'CHANGELOG.md', 'README.md']) {
    const m = read(f).match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    assert.ok(!m, `${f}: control character U+${m && m[0].charCodeAt(0).toString(16).padStart(4, '0')}`);
  }
});

test('settings: every F8 switch is saved and has a default', () => {
  const feats = [...new Set([...PRELOAD.matchAll(/feature: '(\w+)'/g)].map((m) => m[1]))];
  const s = new Set(saved()), d = new Set(defaults());
  assert.ok(feats.length > 20, `only ${feats.length} F8 switches found: the test's parsing is off`);
  assert.deepStrictEqual(feats.filter((f) => !s.has(f)), [], 'F8 switches savePayload() leaves out (lost on the next start)');
  assert.deepStrictEqual(feats.filter((f) => !d.has(f)), [], 'F8 switches without a DEFAULT_SETTINGS entry');
});

test('settings: what is saved has a default, every default is saved', () => {
  const s = saved(), d = defaults();
  assert.ok(s.length > 40 && d.length > 40, `parsing is off (saved ${s.length}, defaults ${d.length})`);
  assert.deepStrictEqual(s.filter((k) => !d.includes(k)), [], 'saved without a default');
  assert.deepStrictEqual(d.filter((k) => !s.includes(k) && !['version', 'vsync'].includes(k)), [], 'default never saved');
});

test('settings: every key in Controls › Tanki Tweaks is saved and has a default', () => {
  const at = PRELOAD.indexOf('const TWEAK_KEYS = [');
  const keys = [...PRELOAD.slice(at, PRELOAD.indexOf('\n];', at)).matchAll(/setting: '(\w+)'/g)].map((m) => m[1]);
  assert.ok(keys.length > 5, 'TWEAK_KEYS not found');
  const s = new Set(saved()), d = new Set(defaults());
  assert.deepStrictEqual(keys.filter((k) => !s.has(k) || !d.has(k)), []);
});

test('the changelog has an entry for this version or the next', () => {
  const v = JSON.parse(read('package.json')).version;
  const [a, b, c] = v.split('.').map(Number);
  const top = (read('CHANGELOG.md').match(/^## (\S+)/m) || [])[1];
  assert.ok([v, `${a}.${b}.${c + 1}`].includes(top), `top entry ${top}, package.json ${v}`);
});

test('the repo stays publishable', () => {
  const files = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  // (nothing of the game: no script, no pictures; no secrets; the notes for Claude stay local)
  assert.deepStrictEqual(files.filter((f) => /(^|\/)main\.[0-9a-f]+\.js$|\.(png|jpe?g|ico|webp|ogg|mp3)$/i.test(f)), [], 'game files tracked');
  assert.deepStrictEqual(files.filter((f) => /secrets\.json$|(^|\/)CLAUDE\.md$|\.env/.test(f)), [], 'secret / local files tracked');
  // (personal words: one per line in tests/private-words.txt, which is gitignored itself)
  const list = path.join(ROOT, 'tests', 'private-words.txt');
  if (!fs.existsSync(list)) return;
  const words = fs.readFileSync(list, 'utf8').split(/\r?\n/).map((w) => w.trim()).filter((w) => w && !w.startsWith('#'));
  const hits = [];
  for (const f of files) {
    let text; try { text = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (e) { continue; }
    for (const w of words) {
      const re = new RegExp(`(^|[^\\w])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`, 'i');
      if (re.test(text)) hits.push(`${f}: ${w}`);
    }
  }
  assert.deepStrictEqual(hits, [], 'personal words in tracked files');
});
