/*
 * Spotify (spotify.js) without Spotify: a fake fetch plays its servers. The point (0.2.19, his find: Spotify stopped working
 * until the client was restarted): a connection that never answers must not stall anything, and the hourly token refresh
 * must go out once even when several things ask at the same moment.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { load } = require('./sandbox.js');

const PLAYING = { is_playing: true, progress_ms: 1000, device: { name: 'PC', volume_percent: 50 }, item: { id: 'song1', name: 'Song', duration_ms: 200000, artists: [{ name: 'Artist' }], album: { images: [] } } };

/** spotify.js logged in (a saved refresh token), with `server(url, init)` answering its requests. */
function spotify(server) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-unit-'));
  fs.mkdirSync(path.join(dir, 'userData'), { recursive: true });
  const enc = Buffer.from('ENC1' + Buffer.from('REFRESH-1').toString('hex')).toString('base64');
  fs.writeFileSync(path.join(dir, 'userData', 'spotify-auth.json'), JSON.stringify({ clientId: 'fedcba9876543210fedcba9876543210', enc: true, refresh: enc, scope: 'user-read-playback-state' }));
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push(String(url));
    return server(String(url), init);
  };
  const json = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body });
  // (the 10 / 15 s limits shortened, so the test doesn't wait)
  const AbortSignalShort = { timeout: () => AbortSignal.timeout(60) };
  const s = load('src/spotify.js', { dir, globals: { fetch, AbortSignal: AbortSignalShort } });
  const logs = [];
  s.exports.register(s.fake.electron.ipcMain, (...a) => logs.push(a.join(' ')), () => true);
  const call = (action, value) => s.invoke('tk:spotify', s.page(1), { action, value });
  return { s, calls, call, json, logs };
}
/** A request that never answers (only its time limit ends it). */
const hang = (init) => new Promise((_res, rej) => { init.signal.addEventListener('abort', () => rej(init.signal.reason)); });

test('a connection that never answers: an error after the time limit, not a hang; the next request works', async () => {
  let dead = true;
  const sp = spotify((url, init) => {
    if (url.includes('/api/token')) return sp.json(200, { access_token: 'A1', expires_in: 3600 });
    if (dead) return hang(init);
    return sp.json(200, PLAYING);
  });
  try {
    const t0 = Date.now();
    const st = await sp.call('state');
    assert.ok(Date.now() - t0 < 2000, 'answered within the limit');
    assert.equal(st.error, 'Spotify didn’t answer. Check your connection.');
    assert.ok(sp.logs.some((l) => /no answer/.test(l)), 'written to the log');
    dead = false;
    const ok = await sp.call('state');
    assert.equal(ok.title, 'Song');
    assert.equal(ok.playing, true);
  } finally { sp.s.cleanup(); }
});

test('the token refresh hangs: an error, not a hang', async () => {
  const sp = spotify((url, init) => (url.includes('/api/token') ? hang(init) : sp.json(200, PLAYING)));
  try {
    const st = await sp.call('state');
    assert.equal(st.error, 'Spotify didn’t answer. Check your connection.');
  } finally { sp.s.cleanup(); }
});

test('no internet at all: a short error', async () => {
  const sp = spotify((url) => {
    if (url.includes('/api/token')) return sp.json(200, { access_token: 'A1', expires_in: 3600 });
    throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
  });
  try {
    assert.equal((await sp.call('state')).error, 'No connection to Spotify.');
    assert.ok(sp.logs.some((l) => /ENOTFOUND/.test(l)));
  } finally { sp.s.cleanup(); }
});

test('several asking at once when the token is due: one refresh', async () => {
  let refreshes = 0;
  const sp = spotify(async (url, init) => {
    if (url.includes('/api/token')) {
      refreshes++;
      // (Spotify answers each refresh with a new refresh token; the old one is used up)
      const body = new URLSearchParams(init.body);
      if (body.get('refresh_token') !== 'REFRESH-1') return sp.json(400, { error: 'invalid_grant' });
      await new Promise((r) => setImmediate(r));
      return sp.json(200, { access_token: 'A1', expires_in: 3600, refresh_token: 'REFRESH-2' });
    }
    return sp.json(200, PLAYING);
  });
  try {
    const all = await Promise.all([sp.call('state'), sp.call('state'), sp.call('state')]);
    assert.equal(refreshes, 1);
    for (const st of all) assert.equal(st.title, 'Song');
  } finally { sp.s.cleanup(); }
});

test('a login Spotify refuses: logged out, said in the log', async () => {
  const sp = spotify((url) => (url.includes('/api/token') ? sp.json(400, { error: 'invalid_grant' }) : sp.json(200, PLAYING)));
  try {
    const st = await sp.call('state');
    assert.equal(st.loggedIn, false);
    assert.ok(sp.logs.some((l) => /invalid_grant/.test(l)));
  } finally { sp.s.cleanup(); }
});

test('logged out while the token is being refreshed: stays logged out (the answer logged in again before 0.3.0)', async () => {
  let answer = null;
  const sp = spotify((url) => {
    if (url.includes('/api/token')) return new Promise((ok) => { answer = () => ok(sp.json(200, { access_token: 'A1', expires_in: 3600, refresh_token: 'REFRESH-2' })); });
    return sp.json(200, PLAYING);
  });
  try {
    const asked = sp.call('state');
    while (!answer) await new Promise((r) => setImmediate(r));
    await sp.call('logout');
    answer();
    assert.equal((await asked).loggedIn, false);
    assert.equal((await sp.call('state')).loggedIn, false);
    assert.equal(sp.s.read('spotify-auth.json').refresh, null, 'nothing of the login on the disk');
  } finally { sp.s.cleanup(); }
});
