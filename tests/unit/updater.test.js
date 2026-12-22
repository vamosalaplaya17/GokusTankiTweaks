/*
 * The updater (updater.js) as in the installed client, without GitHub: electron-updater and the `gh` login are fakes
 * whose answers each test sets (private feed / public feed: a version, "none", 404, 401, no connection).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { load } = require('./sandbox.js');

/**
 * feeds: { private: answer, public: answer }, answer = '0.2.99' (available) | 'none' | 'Error text' (thrown).
 * token: the gh login's token or null.
 */
function updater({ token = null, feeds = {}, version = '0.2.18' } = {}) {
  const up = new EventEmitter();
  const calls = [];
  let feed = null;
  Object.assign(up, {
    setFeedURL: (o) => { feed = o.private ? 'private' : 'public'; calls.push({ feed, token: o.token || null }); },
    checkForUpdates: async () => {
      const a = up.feeds[feed];
      if (a == null) throw new Error(`no answer set for the ${feed} feed`);
      if (/^\d+\.\d+\.\d+$/.test(a)) { up.emit('update-available', { version: a }); return {}; }
      if (a === 'none') { up.emit('update-not-available', {}); return {}; }
      throw new Error(a);
    },
    downloadUpdate: async () => { up.downloading = true; },
    quitAndInstall: () => { up.installed = true; },
    feeds,
    token,
  });
  const childProcess = { execFile: (_cmd, _args, _o, cb) => setImmediate(() => (up.token ? cb(null, `${up.token}\n`) : cb(new Error('gh not found')))) };
  const s = load('src/updater.js', { packaged: true, version, env: { PORTABLE_EXECUTABLE_DIR: '' }, stubs: { 'electron-updater': { autoUpdater: up }, child_process: childProcess } });
  s.exports.register(s.fake.electron.ipcMain, () => {}, () => true);
  s.exports.start();
  const check = () => s.invoke('tk:update-check', s.page(1));
  const state = () => s.send('tk:update-state', s.page(1));
  return { s, up, calls, check, state };
}

test('with the gh login: the private feed, a new version found', async () => {
  const u = updater({ token: 'gho_abcdefghijklmnopqrstuvwxyz', feeds: { private: '0.2.99' } });
  try {
    const st = await u.check();
    assert.equal(st.status, 'available');
    assert.equal(st.version, '0.2.99');
    assert.equal(st.paused, false);
    assert.deepEqual(u.calls, [{ feed: 'private', token: 'gho_abcdefghijklmnopqrstuvwxyz' }]);
  } finally { u.s.cleanup(); }
});

test('without a login and the repository private: "updates paused", until a check gets through', async () => {
  const u = updater({ feeds: { public: 'HttpError: 404 Not Found' } });
  try {
    let st = await u.check();
    assert.equal(st.status, 'unavailable');
    assert.equal(st.paused, true);
    assert.equal(st.error, null);
    // still paused on the next one, still can check (0.2.19)
    st = await u.check();
    assert.equal(st.paused, true);
    // public again: up to date, paused gone
    u.up.feeds.public = 'none';
    st = await u.check();
    assert.equal(st.status, 'none');
    assert.equal(st.paused, false);
  } finally { u.s.cleanup(); }
});

test('a login the repository refuses: falls back to the public feed', async () => {
  const u = updater({ token: 'gho_abcdefghijklmnopqrstuvwxyz', feeds: { private: 'HttpError: 401 Bad credentials', public: '0.2.99' } });
  try {
    const st = await u.check();
    assert.equal(st.status, 'available');
    assert.deepEqual(u.calls.map((c) => c.feed), ['private', 'public']);
    assert.equal(u.calls[1].token, null, 'the public feed never gets the token');
  } finally { u.s.cleanup(); }
});

test('no connection: a short error, not GitHub\'s text', async () => {
  const u = updater({ feeds: { public: 'net::ERR_INTERNET_DISCONNECTED' } });
  try {
    const st = await u.check();
    assert.equal(st.status, 'error');
    assert.equal(st.error, 'No connection to GitHub');
  } finally { u.s.cleanup(); }
});

test('skip, download, ready: the 10-minute checks leave a downloaded update alone', async () => {
  const u = updater({ feeds: { public: '0.2.99' } });
  try {
    await u.check();
    let st = await u.s.invoke('tk:update-skip', u.s.page(1), '0.2.99');
    assert.equal(st.skipped, true);
    assert.equal(u.s.read('updater.json').skip, '0.2.99');
    // found again later: still marked skipped
    await u.check();
    assert.equal(u.state().skipped, true);
    // a newer one: not skipped
    u.up.feeds.public = '0.3.0';
    await u.check();
    assert.equal(u.state().version, '0.3.0');
    assert.equal(u.state().skipped, false);
    // download -> progress -> downloaded
    st = await u.s.invoke('tk:update-download', u.s.page(1));
    assert.equal(st.status, 'downloading');
    u.up.emit('download-progress', { percent: 42.4, transferred: 40, total: 96, bytesPerSecond: 5 });
    assert.equal(u.state().percent, 42);
    u.up.emit('update-downloaded', { version: '0.3.0' });
    assert.equal(u.state().status, 'ready');
    // the timer's check (not asked for): nothing happens
    const before = u.calls.length;
    u.s.flush(); // (the 60 s first check and the 10-minute interval)
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(u.calls.length, before, 'no check while an update waits for the restart');
    assert.equal(u.state().status, 'ready');
    assert.equal(await u.s.invoke('tk:update-install', u.s.page(1)), true);
    await new Promise((r) => setTimeout(r, 0));
  } finally { u.s.cleanup(); }
});

test('source including a named Medal runtime and the portable version never check', async () => {
  for (const runtime of [{ packaged: false }, { packaged: true, defaultApp: true }]) {
    const s = load('src/updater.js', { ...runtime, env: { TK_FAKE_UPDATE: '' } });
    try {
      s.exports.register(s.fake.electron.ipcMain, () => {}, () => true);
      s.exports.start();
      assert.equal(s.send('tk:update-state', s.page(1)).status, 'source');
    } finally { s.cleanup(); }
  }
  const p = load('src/updater.js', { packaged: true, env: { PORTABLE_EXECUTABLE_DIR: 'C:\\x' } });
  try {
    p.exports.register(p.fake.electron.ipcMain, () => {}, () => true);
    p.exports.start();
    assert.equal(p.send('tk:update-state', p.page(1)).status, 'portable');
  } finally { p.cleanup(); }
});

test('Update clicked while a check runs: the download goes on, the check\'s answer doesn\'t turn it back', async () => {
  const u = updater({ feeds: { public: '0.2.99' } });
  try {
    await u.check();
    // (while the gh login is looked up)
    let c = u.check();
    await u.s.invoke('tk:update-download', u.s.page(1));
    const before = u.calls.length;
    await c;
    assert.equal(u.state().status, 'downloading');
    assert.equal(u.calls.length, before, 'no check into the running download');
    // (while GitHub is asked)
    for (const late of ['update-available', 'update-not-available']) {
      u.up.emit(late, { version: '0.2.99' });
      assert.equal(u.state().status, 'downloading', late);
    }
    u.up.emit('update-downloaded', { version: '0.2.99' });
    assert.equal(u.state().status, 'ready');
  } finally { u.s.cleanup(); }
});
