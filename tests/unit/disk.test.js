/*
 * The client's own files (src/disk.js, 0.3.0): a file that can't be read is never simply written over. First the helper alone, then the
 * whole way through main.js / accounts.js in the sandbox: a session that starts with a broken profiles.json, settings, history.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { load } = require('./sandbox.js');

const KEY = '1a2b';
const ZEROS = '\0'.repeat(300); // (what a power cut leaves of a file that was just written)

/** A session on `dir` (a new one = the client started again): s.file(name) = its path in the data folder. */
function session(file, dir, opts = {}) {
  const s = load(file, { ...opts, dir });
  s.file = (n) => path.join(s.paths.userData, n);
  return s;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tk-disk-'));
const wipe = (d) => fs.rmSync(d, { recursive: true, force: true });

test('disk: none there = null; written and read back; no half file left', () => {
  const dir = tmp();
  try {
    const { exports: disk } = load('src/disk.js', { dir });
    const f = path.join(dir, 'a.json');
    const news = [];
    disk.onNews((t) => news.push(t));
    assert.equal(disk.read(f), null);
    disk.write(f, '{"n":1}', { bak: true });
    assert.deepEqual(disk.read(f), { n: 1 });
    assert.deepEqual(fs.readdirSync(dir).filter((x) => x.startsWith('a.json')), ['a.json'], 'no .tmp, no backup of nothing');
    assert.deepEqual(news, []);
  } finally { wipe(dir); }
});

test('disk: the backup is the file as the session found it, once per session', () => {
  const dir = tmp();
  try {
    const f = path.join(dir, 'a.json');
    fs.writeFileSync(f, '{"n":1}');
    const a = load('src/disk.js', { dir }).exports;
    assert.deepEqual(a.read(f), { n: 1 });
    a.write(f, '{"n":2}', { bak: true });
    a.write(f, '{"n":3}', { bak: true });
    assert.equal(fs.readFileSync(`${f}.bak`, 'utf8'), '{"n":1}');
    const b = load('src/disk.js', { dir }).exports;
    b.read(f);
    b.write(f, '{"n":4}', { bak: true });
    assert.equal(fs.readFileSync(`${f}.bak`, 'utf8'), '{"n":3}');
    b.write(path.join(dir, 'login.json'), '1');
    b.read(path.join(dir, 'login.json'));
    b.write(path.join(dir, 'login.json'), '2');
    assert.ok(!fs.existsSync(path.join(dir, 'login.json.bak')), 'only when asked for: no backups of logins');
  } finally { wipe(dir); }
});

test('disk: a broken file: its backup is used, the broken one kept, the backup not replaced by it', () => {
  const dir = tmp();
  try {
    const f = path.join(dir, 'a.json');
    for (const broken of [ZEROS, '', '{"n":', 'null', '[]']) {
      fs.writeFileSync(f, broken);
      fs.writeFileSync(`${f}.bak`, '{"n":7}');
      const news = [];
      const { exports: disk } = load('src/disk.js', { dir });
      assert.deepEqual(disk.read(f, (d) => !!d && d.n > 0), { n: 7 }, JSON.stringify(broken).slice(0, 20));
      disk.onNews((t) => news.push(t)); // (what happened before there was a log comes too)
      assert.match(news.join(), /a\.json not readable .*backup is used/);
      disk.write(f, '{"n":8}', { bak: true });
      assert.equal(fs.readFileSync(f, 'utf8'), '{"n":8}');
      assert.equal(fs.readFileSync(`${f}.broken`, 'utf8'), broken);
      assert.equal(fs.readFileSync(`${f}.bak`, 'utf8'), '{"n":7}');
    }
  } finally { wipe(dir); }
});

test('disk: a file held by another program for a moment is waited for, not taken as none', () => {
  const dir = tmp();
  try {
    const f = path.join(dir, 'a.json');
    fs.writeFileSync(f, '{"n":1}');
    let held = 3;
    const busy = () => { if (held-- > 0) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }); };
    const fakeFs = { ...fs, readFileSync: (...a) => { busy(); return fs.readFileSync(...a); }, renameSync: (...a) => { busy(); return fs.renameSync(...a); } };
    const { exports: disk } = load('src/disk.js', { dir, stubs: { fs: fakeFs } });
    assert.deepEqual(disk.read(f), { n: 1 });
    held = 3;
    disk.write(f, '{"n":2}');
    assert.equal(fs.readFileSync(f, 'utf8'), '{"n":2}');
    // (held all the time: an error for the one who saves, and the good file isn't written over)
    held = Infinity;
    assert.equal(disk.read(f), null);
    assert.throws(() => disk.write(f, '{"n":3}'), /EBUSY/);
    held = 0;
    disk.write(f, '{"n":3}');
    assert.equal(fs.readFileSync(`${f}.broken`, 'utf8'), '{"n":2}', 'what could not be read is kept');
  } finally { wipe(dir); }
});

test('profiles.json, settings and match history broken at a start: the session before comes back', async () => {
  const dir = tmp();
  try {
    // session 1: a profile, a battle; session 2 changes something (its first write makes the backups)
    for (const n of [1, 2]) {
      const s = session('src/main.js', dir);
      const pg = s.page(1);
      s.send('tk:settings-get', pg, { hash: null, game: {} });
      await s.invoke('tk:profile-bind', pg, KEY, 'Me', {});
      s.send('tk:settings-set', pg, { chatTime: 20 + n, chatFont: 'Roboto' });
      s.send('tk:history-put', pg, { key: `battle${n}`, start: n });
      s.send('vsync-changed', pg, false);
      s.flush();
    }
    const s = session('src/main.js', dir);
    for (const f of ['profiles.json', 'hud-settings.json', 'match-history.json']) {
      assert.ok(fs.existsSync(s.file(`${f}.bak`)), `${f}: a backup`);
      fs.writeFileSync(s.file(f), ZEROS);
    }
    const again = session('src/main.js', dir, { expose: ['settings'] });
    const pg = again.page(1);
    const got = again.send('tk:settings-get', pg, { hash: null, game: {} });
    assert.equal(got.key, KEY, 'the account is known');
    assert.equal(got.settings.chatFont, 'Roboto');
    assert.equal(again.fns.settings.vsync, false);
    assert.deepEqual((await again.invoke('tk:history-get', pg)).map((x) => x.key), ['battle1']);
    again.send('tk:settings-set', pg, { chatTime: 30 });
    again.flush();
    assert.equal(again.read('profiles.json').accounts[KEY].list[0].client.chatTime, 30);
    assert.equal(again.readText('profiles.json.broken'), ZEROS);
  } finally { wipe(dir); }
});

test('closing the client writes everything still waiting: settings, profiles, match history', async () => {
  const dir = tmp();
  try {
    const s = session('src/main.js', dir);
    const pg = s.page(1);
    s.send('tk:settings-get', pg, { hash: null, game: {} });
    await s.invoke('tk:profile-bind', pg, KEY, 'Me', {});
    s.send('tk:history-put', pg, { key: 'b1', start: 1 });
    s.send('vsync-changed', pg, false);
    s.app('will-quit');
    assert.equal(s.read('hud-settings.json').vsync, false);
    assert.ok(s.read('profiles.json').accounts[KEY]);
    assert.equal(s.read('match-history.json')[0].key, 'b1');
  } finally { wipe(dir); }
});

test('accounts: removing one without Windows\' encryption leaves the others\' logins in the file', async () => {
  const dir = tmp();
  try {
    const reg = (s) => s.exports.register(s.fake.electron.ipcMain, () => {}, () => true);
    const a = session('src/accounts.js', dir);
    reg(a);
    await a.invoke('tk:acc-save', a.page(1), { key: 'a1', name: 'One', hash: 'hash-one' });
    await a.invoke('tk:acc-save', a.page(2), { key: 'b2', name: 'Two', hash: 'hash-two' });
    const before = a.read('accounts.json').find((x) => x.key === 'b2').hash;
    assert.ok(before && before.e);
    const b = session('src/accounts.js', dir, { encryption: false });
    reg(b);
    await b.invoke('tk:acc-remove', b.page(1), 'a1');
    assert.deepEqual(b.read('accounts.json').map((x) => [x.key, x.hash]), [['b2', before]]);
    assert.ok(!fs.existsSync(b.file('accounts.json.bak')), 'a removed login is in no backup');
  } finally { wipe(dir); }
});
