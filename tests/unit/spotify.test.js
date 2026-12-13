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
function spotify(server, again = null) {
  // (again: the folder of an earlier one = the client started again, its files as they were left)
  const dir = again || fs.mkdtempSync(path.join(os.tmpdir(), 'tk-unit-'));
  if (!again) {
    fs.mkdirSync(path.join(dir, 'userData'), { recursive: true });
    const enc = Buffer.from('ENC1' + Buffer.from('REFRESH-1').toString('hex')).toString('base64');
    fs.writeFileSync(path.join(dir, 'userData', 'spotify-auth.json'), JSON.stringify({ clientId: 'fedcba9876543210fedcba9876543210', enc: true, refresh: enc, scope: 'user-read-playback-state' }));
  }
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

test('replays use the existing Spotify session for playback without access to account management', async () => {
  const sp = spotify(url => url.includes('/api/token')
    ? sp.json(200, { access_token: 'A1', expires_in: 3600 }) : sp.json(200, PLAYING));
  try {
    const request = sp.s.exports.replayAction;
    for (const action of ['login', 'logout', 'check', 'cancel', 'constructor', 'unknown']) {
      assert.ok((await request(action)).error);
    }
    assert.equal(sp.calls.length, 0);
    assert.equal((await request('state')).title, 'Song');
    await request('volume', 32);
    assert.match(sp.calls.at(-1), /volume_percent=32$/);
  } finally { sp.s.cleanup(); }
});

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

/** Spotify's "too many requests" answer: wait `secs`; quota = the developer account's quota is used up (hours). */
const tooMany = (secs, quota = false) => ({ ok: false, status: 429, headers: { get: (k) => (k.toLowerCase() === 'retry-after' ? String(secs) : null) },
  json: async () => ({ error: { status: 429, message: 'Too many requests', ...(quota ? { reason: 'QUOTA_EXCEEDED' } : {}) } }) });

test('the heart\'s quota used up (wait for hours): only that request stops, the player goes on; a restart of the client included; the log names it', async () => {
  // (his case, 0.3.1: "retry after 49000 s" in the log while Spotify worked as before)
  let uri = 'spotify:track:aaaaaaaaaaaaaaaaaaaaaa';
  const hearts = () => sp.calls.filter((c) => c.includes('/me/library/contains')).length;
  const server = (url, init) => {
    if (url.includes('/api/token')) return sp.json(200, { access_token: 'A1', expires_in: 3600, scope: 'user-read-playback-state user-library-read user-library-modify' });
    if (url.includes('/me/library/contains')) return tooMany(49000, true);
    if (url.includes('/me/library')) return sp.json(200, null);
    assert.equal(init.method, 'GET');
    return sp.json(200, { ...PLAYING, item: { ...PLAYING.item, uri } });
  };
  let sp = spotify(server);
  const first = sp;
  try {
    let st = await sp.call('state');
    assert.equal(st.title, 'Song', 'the player works');
    assert.equal(st.error, undefined);
    assert.equal(st.liked, null, 'the heart: unknown');
    assert.equal(hearts(), 1);
    assert.ok(sp.logs.some((l) => l.includes('rate limit: GET /me/library/contains: the quota is used up, retry after 49000 s')), sp.logs.join('\n'));
    // (another song: its heart was asked for before, into the wait)
    uri = 'spotify:track:bbbbbbbbbbbbbbbbbbbbbb';
    st = await sp.call('state');
    assert.equal(st.uri, uri);
    assert.equal(hearts(), 1, 'not asked again while Spotify says wait');
    const kept = sp.s.read('spotify-auth.json').blocked;
    assert.deepEqual(Object.keys(kept), ['GET /me/library/contains']);
    assert.ok(kept['GET /me/library/contains'] > Date.now() + 48000e3, 'kept in the file');
    // (liking is another request: sent)
    assert.deepEqual(await sp.call('like', { uri, on: true }), { ok: true, liked: true });
    // (the client closed and started again)
    sp = spotify(server, sp.s.dir);
    uri = 'spotify:track:cccccccccccccccccccccc';
    assert.equal((await sp.call('state')).title, 'Song');
    assert.equal(hearts(), 0, 'not asked after the restart either');
    // (logged out and the file written again: still there)
    await sp.call('logout');
    assert.deepEqual(sp.s.read('spotify-auth.json').blocked, kept);
  } finally { first.s.cleanup(); }
});

test('the player\'s requests told to wait for hours: the panel and the keys say how long, nothing is sent meanwhile', async () => {
  const sp = spotify((url) => (url.includes('/api/token') ? sp.json(200, { access_token: 'A1', expires_in: 3600 }) : tooMany(49000)));
  try {
    const st = await sp.call('state');
    assert.equal(st.loggedIn, true);
    assert.equal(st.error, 'Too many requests: Spotify paused this for 13 h 37 min.');
    assert.ok(st.retryAfter > 48990 && st.retryAfter <= 49000, `the seconds left (${st.retryAfter})`);
    const sent = sp.calls.length;
    // (the panel opened again, the play key: each asked Spotify again before)
    assert.match((await sp.call('state')).error, /paused this for/);
    assert.match((await sp.s.exports.hotkey('toggle')).error, /paused this for/);
    assert.equal(sp.calls.length, sent, `no request while Spotify says wait (${sp.calls.slice(sent).join(', ')})`);
  } finally { sp.s.cleanup(); }
});

test('Spotify says wait a second: nothing sent meanwhile, then it works again; not written to the file', async () => {
  let busy = true;
  const sp = spotify((url) => (url.includes('/api/token') ? sp.json(200, { access_token: 'A1', expires_in: 3600 }) : busy ? tooMany(1) : sp.json(200, PLAYING)));
  try {
    const st = await sp.call('state');
    assert.equal(st.error, 'Spotify says slow down a bit.');
    assert.equal(st.retryAfter, 1);
    busy = false;
    const sent = sp.calls.length;
    assert.equal((await sp.call('state')).error, 'Spotify says slow down a bit.');
    assert.equal(sp.calls.length, sent);
    assert.equal(sp.s.read('spotify-auth.json').blocked, undefined);
    await new Promise((r) => setTimeout(r, 1050));
    assert.equal((await sp.call('state')).title, 'Song');
  } finally { sp.s.cleanup(); }
});
