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
const page = require('../../scripts/build-preload.js');
// (src/preload.js is generated from src/page/: the parts are the sources)
const SRC = page.sources();
const PRELOAD = page.code();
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

test('every source file compiles, the live tests too', () => {
  const live = ['tests/live', 'tests/live/checks'].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`));
  assert.ok(live.length > 10);
  for (const f of [...SRC, ...live]) {
    assert.doesNotThrow(() => new vm.Script(`(function(exports,require,module,__filename,__dirname){${read(f)}\n})`, { filename: f }), f);
  }
});

test('the page script: src/preload.js is the parts joined (built) and compiles as a whole', () => {
  assert.strictEqual(read('src/preload.js'), page.joined(), 'src/preload.js is stale: npm run page');
  assert.doesNotThrow(() => new vm.Script(`(function(){${page.joined()}\n})`, { filename: 'src/preload.js' }));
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

const MAINS = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js') && f !== 'preload.js' && f !== 'patcher.js');
/** Every ipcMain listener: its channel, kind, file and code (up to the next listener). */
const listeners = () => MAINS.flatMap((f) => {
  const s = read('src/' + f), hits = [...s.matchAll(/ipcMain\.(handle|on|once)\('([^']+)'/g)];
  return hits.map((m, i) => ({ kind: m[1] === 'handle' ? 'invoke' : 'send', ch: m[2], file: f, code: s.slice(m.index, hits[i + 1] ? hits[i + 1].index : m.index + 1500) }));
});

// (a wrong name fails silently: a send nobody hears, an invoke that only rejects)
test('messages: every one the page sends has its listener of the right kind in the main process, and the other way round', () => {
  const all = listeners(), has = (kind, ch) => all.some((l) => l.kind === kind && l.ch === ch);
  const used = [...PRELOAD.matchAll(/ipcRenderer\.(invoke|send|sendSync)\('([^']+)'/g)].map((m) => ({ kind: m[1] === 'invoke' ? 'invoke' : 'send', ch: m[2] }));
  assert.ok(used.length > 50, `only ${used.length} messages found`);
  assert.deepStrictEqual([...new Set(used.filter((u) => !has(u.kind, u.ch)).map((u) => `${u.kind} ${u.ch}`))], [], 'without a listener');
  assert.deepStrictEqual(all.filter((l) => !PRELOAD.includes(`'${l.ch}'`)).map((l) => `${l.file}: ${l.ch}`), [], 'listeners nobody uses');
  const twice = all.map((l) => `${l.kind} ${l.ch}`).filter((x, i, a) => x.startsWith('invoke') && a.indexOf(x) !== i);
  assert.deepStrictEqual(twice, [], 'handled twice (throws at the start)');
  const mains = MAINS.map((f) => read('src/' + f)).join('\n');
  const heard = [...new Set([...PRELOAD.matchAll(/ipcRenderer\.(?:on|once)\('([^']+)'/g)].map((m) => m[1]))];
  assert.ok(heard.length > 5);
  assert.deepStrictEqual(heard.filter((ch) => !mains.includes(`'${ch}'`)), [], 'the page listens, nobody sends');
});

test('messages: only the game\'s own page is answered (fromGame / profAcct), but for a few harmless ones', () => {
  const open = listeners().filter((l) => !/fromGame\(|profAcct\(/.test(l.code.slice(0, 700))).map((l) => l.ch);
  assert.deepStrictEqual(open.filter((ch) => !['tk:version', 'tk:patch-report', 'tk:log', 'tk:typing', 'tk:keys-listening', 'vsync-changed', 'restart'].includes(ch)), []);
});

// (the build has only src/ without the page's parts: what an installed client loads must be in there)
test('the build: every file of ours the client loads is packed; the source-only ones sit behind app.isPackaged', () => {
  const files = JSON.parse(read('package.json')).build.files;
  assert.ok(files.includes('src/**/*') && files.includes('package.json'));
  const outside = [];
  for (const f of MAINS.concat('patcher.js')) {
    for (const m of read('src/' + f).matchAll(/require\('(\.[^']+)'\)/g)) {
      const file = require.resolve(path.join(ROOT, 'src', m[1])); // (throws when it isn't there)
      const rel = path.relative(ROOT, file).replace(/\\/g, '/');
      if (rel === 'package.json' || (rel.startsWith('src/') && !rel.startsWith('src/page/'))) continue;
      const before = read('src/' + f).slice(Math.max(0, m.index - 700), m.index);
      if (!/app\.isPackaged/.test(before)) outside.push(`${f}: ${rel}`);
    }
  }
  assert.deepStrictEqual(outside, []);
});

test('the repo stays publishable', () => {
  // (new files too: they are in the next commit)
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  // (nothing of the game: no script, no pictures; no secrets; the notes for Claude stay local)
  assert.deepStrictEqual(files.filter((f) => /(^|\/)main\.[0-9a-f]+\.js$|\.(png|jpe?g|ico|webp|ogg|mp3)$/i.test(f)), [], 'game files tracked');
  assert.deepStrictEqual(files.filter((f) => /secrets\.json$|(^|\/)CLAUDE\.md$|\.env/.test(f)), [], 'secret / local files tracked');
  // (no Spotify Client ID in the client: everybody uses their own)
  assert.deepStrictEqual(files.filter((f) => /^(src|scripts)\/|\.md$/.test(f) && fs.existsSync(path.join(ROOT, f)) && /(^|[^\w])[0-9a-f]{32}(?!\w)/.test(read(f))), [], 'a Client ID');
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
