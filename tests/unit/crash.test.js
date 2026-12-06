/* Crash logs (src/crash.js): the files and what's in them, what must never be in them, reading a crash dump. Fake Electron, temp folders. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { load } = require('./sandbox.js');

/** A small made-up minidump (x64): one crashed thread, the given modules, a stack of addresses. */
function dump({ code = 0xc0000005, params = [1n, 0n], addr = 0x10002000n, thread = 'CrRendererMain', modules = [['C:\\Program Files\\Client\\client.exe', 0x10000000n, 0x100000]], stack = [] } = {}) {
  const b = Buffer.alloc(65536);
  let end = 32 + 4 * 12;
  const put = (size) => { const at = end; end += size; return at; };
  const str = (s) => { const at = put(4 + s.length * 2 + 2); b.writeUInt32LE(s.length * 2, at); b.write(s, at + 4, 'utf16le'); return at; };
  const ctx = put(1232), sp = put(stack.length * 8 || 8), from = 0x7000n;
  b.writeBigUInt64LE(from, ctx + 0x98); b.writeBigUInt64LE(addr, ctx + 0xf8);
  stack.forEach((a, i) => b.writeBigUInt64LE(a, sp + i * 8));
  const th = put(52); b.writeUInt32LE(1, th); b.writeUInt32LE(77, th + 4); b.writeBigUInt64LE(from, th + 4 + 24); b.writeUInt32LE(stack.length * 8, th + 4 + 32); b.writeUInt32LE(sp, th + 4 + 36); b.writeUInt32LE(ctx, th + 4 + 44);
  const files = modules.map((m) => str(m[0]));
  const mo = put(4 + modules.length * 108); b.writeUInt32LE(modules.length, mo);
  modules.forEach(([, base, size], i) => { const m = mo + 4 + i * 108; b.writeBigUInt64LE(base, m); b.writeUInt32LE(size, m + 8); b.writeUInt32LE(files[i], m + 20); b.writeUInt32LE(0x10002, m + 32); b.writeUInt32LE(0x30004, m + 36); });
  const ex = put(168); b.writeUInt32LE(77, ex); b.writeUInt32LE(code, ex + 8); b.writeBigUInt64LE(addr, ex + 24); b.writeUInt32LE(params.length, ex + 32); params.forEach((p, i) => b.writeBigUInt64LE(p, ex + 40 + i * 8)); b.writeUInt32LE(ctx, ex + 164);
  const nm = str(thread), na = put(16); b.writeUInt32LE(1, na); b.writeUInt32LE(77, na + 4); b.writeBigUInt64LE(BigInt(nm), na + 8);
  b.write('MDMP', 0, 'latin1'); b.writeUInt32LE(4, 8); b.writeUInt32LE(32, 12);
  [[3, th], [4, mo], [6, ex], [24, na]].forEach(([t, at], i) => { b.writeUInt32LE(t, 32 + i * 12); b.writeUInt32LE(at, 32 + i * 12 + 8); });
  return b.subarray(0, end);
}

function client(opts = {}) {
  const gpu = { gpuDevice: [{ deviceString: 'Radeon Test', driverVersion: '1.2.3' }, { deviceString: 'Microsoft Basic Render Driver' }] };
  const s = load('src/crash.js', { timeScale: 100, electron: { crashReporter: { start() {} }, screen: { getAllDisplays: () => [{ size: { width: 1280, height: 720 }, scaleFactor: 1.5, displayFrequency: 144 }] } }, ...opts });
  s.fake.electron.app.getGPUInfo = async () => gpu;
  s.fake.electron.app.getAppMetrics = () => [{ type: 'Tab', memory: { workingSetSize: 1024 * 900 } }];
  const c = s.exports, lines = [], logFile = path.join(s.paths.userData, 'hud-log.txt');
  s.fake.electron.app.setPath('crashDumps', path.join(s.paths.userData, 'Crashpad'));
  const dumps = path.join(s.paths.userData, 'Crashpad', 'reports');
  fs.mkdirSync(dumps, { recursive: true });
  const st = { game: { script: 'main.abc123.js', info: 'VER: 1 UPD: 2', where: 'in a battle', patches: [{ id: 'a', ok: true }, { id: 'b', ok: false }] } };
  const start = () => c.start({ log: (...a) => lines.push(a.join(' ')), logFile: () => logFile, names: () => ['Some_Player', 'Ab'], game: () => st.game, settings: () => ['legacyTeams on'] });
  const all = () => c.list().map((f) => ({ f, text: fs.readFileSync(path.join(c.dir(), f), 'utf8') }));
  const put = (d, name = 'x') => fs.writeFileSync(path.join(dumps, `${name}.dmp`), d);
  return { s, c, st, start, all, put, lines, logFile, left: () => fs.readdirSync(dumps), wait: (ms) => new Promise((ok) => setTimeout(ok, ms)) };
}

test('crash log: a page crash: the file, its head, the dump read and deleted, the log without names', async () => {
  const { s, c, st, start, all, put, left, logFile, wait } = client();
  try {
    start();
    await wait(150);
    fs.writeFileSync(logFile, '2026-12-06T21:00:00.000Z  client: 0.2.25\n2026-12-06T21:00:01.000Z  accounts: switching to some_player, C:\\Users\\Jane Doe\\x.js\n');
    put(dump({ stack: [0x10003000n, 5n, 0x20002000n], modules: [[`${path.dirname(process.execPath)}\\client.exe`, 0x10000000n, 0x100000], ['C:\\Tools\\overlay.dll', 0x20000000n, 0x10000]] }));
    c.gone('page', { reason: 'crashed', exitCode: -1073741819 }, 1);
    assert.equal(c.list().length, 1, 'there at once');
    // (the page is loaded again: the head stays as it was)
    st.game = {};
    await wait(50);
    const [{ f, text }] = all();
    assert.match(f, /^crash-\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d\.txt$/);
    for (const re of [/^Goku's Tanki Tweaks: the game crashed\n/, /Game: +main\.abc123\.js, VER: 1 UPD: 2/, /Patches: +1 of 2 active, not: b/, /Where: +in a battle/, /Changed: +legacyTeams on/,
      /Windows: +\S/, /Graphics: +Radeon Test, driver 1\.2\.3/, /Display: +1920 x 1080 at 150 %, 144 Hz/, /Used: +page 900 MB/, /ended: crashed, exit code 0xc0000005 \(access violation\)/,
      /Crash dump \(the game page\)/, /Error: +0xc0000005 \(access violation\), writing to 0x0/, /At: +client\.exe \+0x2000 \(version 1\.2\.3\.4\)/, /Thread CrRendererMain \(crashed\)/, /client\.exe \+0x3000\n +overlay\.dll \+0x2000/,
      /Files of other programs[^\n]*\n +overlay\.dll 1\.2\.3\.4/, /switching to <account>, C:\\Users\\<user>\\x\.js/]) assert.match(text, re);
    assert.doesNotMatch(text, /some_player|Jane|Doe|Basic Render/i);
    assert.deepEqual(left(), [], 'the dump is gone');
  } finally { s.cleanup && s.cleanup(); }
});

test('crash log: what belongs together is one file; closing, helpers ended on purpose: none; the newest 30 stay', async () => {
  const { s, c, start, all, wait } = client();
  try {
    start();
    c.gone('GPU', { reason: 'crashed', exitCode: 1 });
    c.gone('page', { reason: 'killed', exitCode: 1 }, 1);
    assert.equal(all().length, 1);
    assert.match(all()[0].text, /graphics process ended: crashed[^]*game page's process ended: killed/);
    c.gone('Utility', { reason: 'killed', exitCode: 1, name: 'Audio Service' });
    c.gone('page', { reason: 'clean-exit', exitCode: 0 }, 1);
    assert.equal(all().length, 1);
    for (let i = 10; i < 45; i++) fs.writeFileSync(path.join(c.dir(), `crash-2020-01-01_00-00-${i}.txt`), 'old');
    fs.writeFileSync(path.join(c.dir(), 'mine.txt'), 'not ours');
    c.mainError(new Error('boom'));
    assert.equal(c.list().length, 30);
    assert.ok(fs.existsSync(path.join(c.dir(), 'mine.txt')));
    assert.ok(all().some((x) => /an error in the client\n/.test(x.text) && /Error: boom\n +at /.test(x.text)));
    c.early();
    s.app('before-quit');
    const was = c.list().length;
    c.freeze(9, 'page', 'end', { ms: 1 });
    assert.equal(c.gone('GPU', { reason: 'crashed', exitCode: 1 }), null, 'while closing');
    assert.equal(c.list().length, was);
    await wait(40);
  } finally { s.cleanup && s.cleanup(); }
});

test('crash log: a freeze: a short one leaves nothing, a long one stays, F5 ends it in the same file', async () => {
  const { s, c, start, all, wait } = client();
  try {
    start();
    c.freeze(1, 'page', 'start', { text: 'page frozen: no answer for 4 s' });
    assert.match(c.list()[0], /^freeze-/);
    c.freeze(1, 'page', 'end', { text: 'page answers again', ms: 6000 });
    assert.equal(c.list().length, 0);
    c.freeze(1, 'page', 'start', { text: 'page frozen' });
    c.freeze(1, 'page', 'more', { text: 'It was running: Error\n    at hang (main.js:1:2)' });
    c.freeze(1, 'page', 'end', { text: 'page answers again after 20 s', ms: 20000 });
    assert.match(all()[0].text, /the game froze[^]*at hang \(main\.js:1:2\)[^]*answers again after 20 s/);
    fs.rmSync(c.dir(), { recursive: true });
    c.f5(1);
    c.gone('page', { reason: 'crashed', exitCode: 2 }, 1);
    assert.equal(all().length, 1);
    assert.match(all()[0].f, /^freeze-/);
    assert.match(all()[0].text, /F5 while[^]*process ended/);
    // (what isn't known is no freeze)
    c.freeze(2, 'picture', 'end', { text: 'x', ms: 99999 });
    assert.equal(all().length, 1);
    await wait(40);
  } finally { s.cleanup && s.cleanup(); }
});

test('crash log: the client itself crashed: found at the next start, with that session\'s log; a left-over page dump: only deleted', async () => {
  for (const [thread, n] of [['CrBrowserMain', 1], ['CrRendererMain', 0]]) {
    const { s, start, all, put, left, logFile, wait } = client();
    try {
      put(dump({ thread }));
      fs.writeFileSync(logFile, '2026-12-06T21:00:00.000Z  client: 0.2.99 (installed)\n2026-12-06T21:00:01.000Z  patched https://s/static/js/main.old1.js a:ok\n');
      start();
      fs.writeFileSync(logFile, 'the new session');
      await wait(40);
      assert.deepEqual(left(), []);
      assert.equal(all().length, n);
      if (n) assert.match(all()[0].text, /the client crashed\n[^]*Client: +0\.2\.99 \(installed\)\nGame: +main\.old1\.js\n[^]*Crash dump \(the client itself\)[^]*patched https/);
      if (n) assert.doesNotMatch(all()[0].text, /the new session/);
    } finally { s.cleanup && s.cleanup(); }
  }
});

test('crash log: names, folders, mail addresses and what\'s behind a link never stay; other words do', () => {
  const { s, c } = client();
  try {
    const f = (t) => c.scrub(t, { names: ['Goku', 'A.b+c', 'xy'], user: 'janed', host: 'DESKTOP-1' });
    assert.equal(f('goku joined, GOKU_2 and Gokus stay'), '<account> joined, GOKU_2 and Gokus stay');
    assert.equal(f('A.b+c xy'), '<account> xy');
    assert.equal(f('file:///C:/Users/janed/a.js C:\\Users\\Jane D\\b C:\\\\Users\\\\janed\\\\c'), 'file:///C:/Users/<user>/a.js C:\\Users\\<user>\\b C:\\\\Users\\\\<user>\\\\c');
    assert.equal(f('on desktop-1 as janed'), 'on <pc> as <user>');
    assert.equal(f('me.x@mail.com https://tankionline.com/play/?hash=SECRET#/battle=1 ok'), '<mail> https://tankionline.com/play/ ok');
    assert.equal(c.readDump(Buffer.from('not a dump at all, only some text in it')), null);
  } finally { s.cleanup && s.cleanup(); }
});
