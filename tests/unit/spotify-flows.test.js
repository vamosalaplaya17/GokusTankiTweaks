/*
 * Spotify (spotify.js) against a fake Spotify: the keys, waking a device / starting the app, playlists, the login (PKCE),
 * the next-song note, covers, logout and the "only the game" lock. Nothing reaches the real Spotify (your music and login
 * stay untouched). Real timers, 100x faster (sandbox timeScale): Spotify's waits of seconds take milliseconds.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { load } = require('./sandbox.js');

const HOST = os.hostname();
const song = (i) => ({ id: `song${i}`, uri: `spotify:track:songsongso${i}`, name: ['Alpha', 'Bravo', 'Charlie', 'Delta'][i % 4], duration_ms: 180000, artists: [{ name: 'Band' }], album: { images: [{ url: 'https://i.scdn.co/image/abc', width: 64 }] } });

/** A small Spotify: devices, the player, playlists, tokens. */
class FakeSpotify {
  constructor(o = {}) {
    this.devices = o.devices || [];
    this.activeId = o.activeId || null;
    this.playing = !!o.playing;
    this.idx = 0;
    this.context = o.context || null;
    this.playlists = o.playlists || [];
    this.scope = o.scope || 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private playlist-read-collaborative user-library-read user-library-modify';
    this.liked = new Set(o.liked || []);
    this.running = o.running !== false; // (Spotify.exe running on this PC)
    this.appearAfter = o.appearAfter ?? 2; // (a started app shows in the devices after this many polls)
    this.never = !!o.never; // (a started app never shows up)
    this.refuse = !!o.refuse; // (an account the app's owner didn't add: 403 on everything)
    this.pageMax = o.pageMax || 0;
    this.launches = [];
    this.calls = [];
    this.tokenBodies = [];
  }
  launch(how) {
    this.launches.push(how);
    this.running = true;
    this.pending = this.appearAfter;
  }
  res(status, body = null, headers = {}) {
    return { ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, json: async () => body, arrayBuffer: async () => Buffer.from('PNGDATA') };
  }
  async fetch(url, init = {}) {
    const u = new URL(url);
    const method = (init.method || 'GET').toUpperCase();
    const p = u.pathname.replace(/^\/v1/, '');
    this.calls.push(`${method} ${p}${u.search}`);
    if (u.hostname === 'accounts.spotify.com') {
      const b = new URLSearchParams(init.body);
      this.tokenBodies.push(b);
      if (b.get('client_id') === UNKNOWN_APP) return this.res(400, { error: 'invalid_client', error_description: 'Failed to get client' });
      if (b.get('grant_type') === 'authorization_code' && b.get('code') !== 'GOODCODE') return this.res(400, { error: 'invalid_grant' });
      return this.res(200, { access_token: `A${this.tokenBodies.length}`, expires_in: 3600, refresh_token: `R${this.tokenBodies.length}`, scope: this.scope });
    }
    if (/scdn\.co|spotifycdn\.com/.test(u.hostname)) return this.res(200, null, { 'content-type': 'image/jpeg' });
    const body = init.body ? JSON.parse(init.body) : {};
    const noDev = () => this.res(404, { error: { status: 404, message: 'Player command failed: No active device found', reason: 'NO_ACTIVE_DEVICE' } });
    const dev = () => this.devices.find((d) => d.id === this.activeId);
    if (method === 'GET' && p === '/me/player/devices') {
      if (this.pending != null && !this.never) { this.pending -= 1; if (this.pending < 0) { this.pending = null; this.devices.push({ id: 'pc', name: HOST, type: 'Computer', is_active: false }); } }
      return this.res(200, { devices: this.devices.map((d) => ({ ...d, is_active: d.id === this.activeId })) });
    }
    if (this.refuse && u.hostname === 'api.spotify.com') return this.res(403, { error: { status: 403, message: 'Check settings on developer.spotify.com/dashboard, the user may not be registered.' } });
    if (method === 'GET' && p === '/me') return this.res(200, { id: 'my-account' });
    if (method === 'GET' && p === '/me/tracks') return this.savedError || this.res(200, { total: this.liked.size });
    if (method === 'GET' && p === '/me/player') {
      if (!dev()) return this.res(204);
      if (this.playerError) return this.playerError;
      return this.res(200, { device: { ...dev(), volume_percent: 50 }, is_playing: this.playing, progress_ms: 1000, item: this.empty ? null : song(this.idx), shuffle_state: false, repeat_state: 'off', context: this.context });
    }
    if (method === 'PUT' && p === '/me/player') {
      const id = body.device_ids && body.device_ids[0];
      if (!this.devices.some((d) => d.id === id)) return noDev();
      this.activeId = id;
      this.playing = !!body.play && !this.transferPaused;
      if (this.afterTransfer) this.afterTransfer();
      return this.res(204);
    }
    if (method === 'PUT' && p === '/me/player/play') {
      if (u.searchParams.get('device_id')) this.activeId = u.searchParams.get('device_id');
      if (!dev()) return noDev();
      this.lastPlay = body;
      if (body.context_uri) { this.context = { type: body.context_uri.split(':')[1], uri: body.context_uri }; this.idx = 0; }
      this.playing = !this.ignorePlay;
      return this.res(204);
    }
    if (method === 'PUT' && p === '/me/player/pause') { if (!dev()) return noDev(); this.playing = false; return this.res(204); }
    if (method === 'POST' && (p === '/me/player/next' || p === '/me/player/previous')) {
      if (!dev()) return noDev();
      if (this.noSkip) return this.res(403, { error: { message: 'Player command failed: Restriction violated' } });
      this.idx = Math.max(0, this.idx + (p.endsWith('next') ? 1 : -1));
      return this.res(204);
    }
    if (method === 'PUT' && /^\/me\/player\/(shuffle|repeat|volume|seek)$/.test(p)) return dev() ? this.res(204) : noDev();
    if (method === 'GET' && p === '/me/playlists') {
      if (!this.scope.includes('playlist-read-private')) return this.res(403, { error: { status: 403, message: 'Insufficient client scope' } });
      // (pageMax: Spotify hands out smaller pages than asked for)
      const off = +u.searchParams.get('offset') || 0, lim = Math.min(+u.searchParams.get('limit') || 20, this.pageMax || 50);
      return this.res(200, { items: this.playlists.slice(off, off + lim), ...(this.pageMax ? { total: this.playlists.length } : {}) });
    }
    // (the library since Spotify's February 2026 change: URIs in the query)
    if (p === '/me/library' || p === '/me/library/contains') {
      const need = method === 'GET' ? 'user-library-read' : 'user-library-modify';
      if (!this.scope.split(' ').includes(need)) return this.res(403, { error: { status: 403, message: 'Insufficient client scope' } });
      const uris = (u.searchParams.get('uris') || '').split(',').filter(Boolean);
      if (method === 'GET') return this.res(200, uris.map((x) => this.liked.has(x)));
      for (const x of uris) { if (method === 'PUT') this.liked.add(x); else this.liked.delete(x); }
      return this.res(200);
    }
    const pl = p.match(/^\/playlists\/(\w+)$/);
    if (method === 'GET' && pl) return this.res(200, this.playlistInfo || { name: `List ${pl[1]}` });
    return this.res(404, { error: { status: 404, message: 'not here' } });
  }
}

const APP_ID = 'fedcba9876543210fedcba9876543210'; // (the user's own Spotify app)
const UNKNOWN_APP = 'a'.repeat(32); // (a Client ID Spotify doesn't know)
/** spotify.js with the fake: logged in (a saved refresh token + your app's Client ID) unless loggedIn false. */
function spotify(sp, { loggedIn = true, exe = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-unit-'));
  fs.mkdirSync(path.join(dir, 'userData'), { recursive: true });
  const appData = path.join(dir, 'appData'); // (no Spotify.exe there: started through its spotify: link)
  fs.mkdirSync(appData, { recursive: true });
  // (exe 'fails': Spotify.exe is there, Windows doesn't start it; said by an event, which ends the process when nobody listens)
  if (exe) { fs.mkdirSync(path.join(appData, 'Spotify')); fs.writeFileSync(path.join(appData, 'Spotify', 'Spotify.exe'), ''); }
  if (loggedIn) {
    const enc = Buffer.from('ENC1' + Buffer.from('R0').toString('hex')).toString('base64');
    fs.writeFileSync(path.join(dir, 'userData', 'spotify-auth.json'), JSON.stringify({ clientId: APP_ID, enc: true, refresh: enc, scope: sp.scope }));
  }
  const opened = [];
  const shell = { openExternal: async (url) => { opened.push(url); if (url === 'spotify:') sp.launch('link'); } };
  const childProcess = {
    execFile: (cmd, args, o, cb) => setImmediate(() => cb(null, sp.running ? 'Spotify.exe   1234 Console  1  80,000 K' : 'INFO: No tasks are running')),
    spawn: () => {
      const p = Object.assign(new EventEmitter(), { unref() {} });
      if (exe === 'fails') setImmediate(() => p.emit('error', new Error('spawn EACCES'))); else sp.launch('exe');
      return p;
    },
  };
  const s = load('src/spotify.js', { dir, timeScale: 100, env: { APPDATA: appData }, electron: { shell }, globals: { fetch: (u, i) => sp.fetch(u, i) }, stubs: { child_process: childProcess } });
  const logs = [];
  s.exports.register(s.fake.electron.ipcMain, (...a) => logs.push(a.join(' ')), (e) => !!(e && e.senderFrame && /^https:\/\/([\w-]+\.)*tankionline\.com\//.test(e.senderFrame.url)));
  const call = (action, value, page = s.page(1)) => s.invoke('tk:spotify', page, { action, value });
  return { s, sp, call, opened, logs, hotkey: (a, progress) => s.exports.hotkey(a, progress) };
}
const PC = { id: 'pc', name: HOST, type: 'Computer' };
const PHONE = { id: 'phone', name: 'Phone', type: 'Smartphone' };

test('play / pause key on an active device', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc', playing: true }));
  try {
    let r = await t.hotkey('toggle');
    assert.equal(r.ok, true);
    assert.equal(r.playing, false);
    assert.equal(t.sp.playing, false);
    r = await t.hotkey('toggle');
    assert.equal(r.playing, true);
    assert.equal(r.state.title, 'Alpha');
  } finally { t.s.cleanup(); }
});

test('next / previous key: the new song comes back for the note', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc', playing: true }));
  try {
    let r = await t.hotkey('next');
    assert.equal(r.ok, true);
    assert.equal(r.state.title, 'Bravo');
    r = await t.hotkey('prev');
    assert.equal(r.state.title, 'Alpha');
  } finally { t.s.cleanup(); }
});

test('nothing active, Spotify open on this PC: playback moves here and plays', async () => {
  const t = spotify(new FakeSpotify({ devices: [PHONE, PC], activeId: null, running: true }));
  try {
    const r = await t.hotkey('toggle');
    assert.equal(r.ok, true, r.error);
    assert.equal(t.sp.activeId, 'pc', 'this PC, not the phone');
    assert.equal(t.sp.playing, true);
    assert.deepEqual(t.sp.launches, [], 'not started again');
  } finally { t.s.cleanup(); }
});

test('Spotify open but nothing to play: an accepted transfer or resume is not a song', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC] }));
  try {
    t.sp.empty = true;
    for (const action of [() => t.hotkey('toggle'), () => t.hotkey('toggle'), () => t.call('wake')]) {
      const r = await action();
      assert.match(r.error, /playlist/i);
      assert.ok(!r.playing && !r.ok);
    }
    assert.ok(!t.logs.some((s) => s.includes('playing on')));
  } finally { t.s.cleanup(); }
});

test('Spotify accepts the transfer but stays paused: resume once, then check the song', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC] }));
  try {
    t.sp.transferPaused = true;
    const r = await t.hotkey('toggle');
    assert.equal(r.state.playing, true);
    assert.equal(r.state.title, 'Alpha');
    assert.equal(t.sp.calls.filter((c) => c === 'PUT /me/player/play?device_id=pc').length, 1);
    t.sp.playing = false;
    t.sp.ignorePlay = true;
    assert.match((await t.hotkey('toggle')).error, /paused|start/i);
  } finally { t.s.cleanup(); }
});

test('Spotify accepted the transfer but still reports no player: Play targets this PC once', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC] }));
  try {
    t.sp.afterTransfer = () => { t.sp.activeId = null; };
    const r = await t.hotkey('toggle');
    assert.equal(r.playing, true);
    assert.equal(r.state.title, 'Alpha');
    assert.equal(t.sp.calls.filter((c) => c === 'PUT /me/player/play?device_id=pc').length, 1);
  } finally { t.s.cleanup(); }
});

test('a restriction on Next is explained, the original answer stays in the log', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc' }));
  try {
    t.sp.noSkip = true;
    assert.match((await t.hotkey('next')).error, /skip|next/i);
    assert.ok(t.logs.some((s) => s.includes('403 Player command failed: Restriction violated')));
    assert.equal((await t.call('state')).loggedIn, true);
  } finally { t.s.cleanup(); }
});

test('Spotify says wait while checking a transfer: stop at once and show the wait', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC] }));
  try {
    t.sp.afterTransfer = () => { t.sp.playerError = t.sp.res(429, {}, { 'retry-after': '3600' }); };
    assert.match((await t.hotkey('toggle')).error, /1 h/);
    assert.equal(t.sp.calls.filter((c) => c.startsWith('GET /me/player?')).length, 2);
  } finally { t.s.cleanup(); }
});

test('Spotify closed: it is started, the key waits until it really plays there', async () => {
  const t = spotify(new FakeSpotify({ devices: [], running: false, appearAfter: 3 }));
  try {
    const steps = [];
    const r = await t.hotkey('toggle', (x) => steps.push(x));
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(t.sp.launches, ['link'], 'started (by its spotify: link here)');
    assert.deepEqual(steps, ['starting'], 'the "Starting Spotify…" note');
    assert.equal(t.sp.activeId, 'pc');
    assert.equal(t.sp.playing, true);
    assert.equal(r.state && r.state.title, 'Alpha');
  } finally { t.s.cleanup(); }
});

test('Spotify that never comes up: a clear error, no endless wait', async () => {
  const t = spotify(new FakeSpotify({ devices: [], running: false, never: true }));
  try {
    const r = await t.hotkey('toggle');
    assert.match(r.error, /didn.t come up/);
  } finally { t.s.cleanup(); }
});

test('next with nothing active: woken paused, skipped, then played (no second of the old song)', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], activeId: null, running: true }));
  try {
    const r = await t.hotkey('next');
    assert.equal(r.ok, true, r.error);
    assert.equal(r.state.title, 'Bravo');
    assert.equal(t.sp.playing, true);
    const moved = t.sp.calls.findIndex((c) => c === 'PUT /me/player'), next = t.sp.calls.findIndex((c) => c === 'POST /me/player/next'), play = t.sp.calls.lastIndexOf('PUT /me/player/play');
    assert.ok(moved >= 0 && next > moved && play > next, `order: move, next, play (${t.sp.calls.join(', ')})`);
  } finally { t.s.cleanup(); }
});

test('not logged in: the keys say so, the panel shows the login', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc' }), { loggedIn: false });
  try {
    assert.match((await t.hotkey('toggle')).error, /Log in to Spotify/);
    const st = await t.call('state');
    assert.equal(st.loggedIn, false);
    assert.equal(t.sp.calls.length, 0, 'nothing asked from Spotify');
  } finally { t.s.cleanup(); }
});

test('panel state: song, device, playlist name of the context', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc', playing: true, context: { type: 'playlist', uri: 'spotify:playlist:abcdefghij12' } }));
  try {
    const st = await t.call('state');
    assert.equal(st.title, 'Alpha');
    assert.equal(st.artists, 'Band');
    assert.equal(st.device, HOST);
    assert.equal(st.playing, true);
    assert.deepEqual(st.context, { type: 'playlist', uri: 'spotify:playlist:abcdefghij12', name: 'List abcdefghij12' });
    await t.call('state');
    assert.equal(t.sp.calls.filter((c) => c.startsWith('GET /playlists/')).length, 1, 'the name asked once');
  } finally { t.s.cleanup(); }
});

test('playlists: every page; an old login without the permission is asked to log in again', async () => {
  const lists = Array.from({ length: 263 }, (_, i) => ({ uri: `spotify:playlist:list${String(i).padStart(8, '0')}`, name: `L${i}`, tracks: { total: i }, images: [], owner: { display_name: 'me' } }));
  let t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc', playlists: lists }));
  try {
    const r = await t.call('playlists');
    assert.equal(r.ok, true);
    assert.equal(r.list.length, 264);
    assert.equal(r.list[0].count, 0);
    assert.equal(r.list[263].name, 'L262');
  } finally { t.s.cleanup(); }
  // (Spotify gives 20 a page though 50 were asked for: still all of them; the list ended after the first 20 before 0.3.1)
  t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc', playlists: lists, pageMax: 20 }));
  try {
    const r = await t.call('playlists');
    assert.equal(r.list.length, 264);
    assert.deepEqual(r.list.slice(1).map((p) => p.name), lists.map((p) => p.name), 'each once, in order');
    assert.ok(t.logs.some((l) => l.includes('playlists 263 shown of 263')), t.logs.join('\n'));
  } finally { t.s.cleanup(); }
  t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc', playlists: lists, scope: 'user-read-playback-state user-modify-playback-state' }));
  try {
    assert.deepEqual(await t.call('playlists'), { needLogin: true });
  } finally { t.s.cleanup(); }
});

test('Liked Songs: only the count, then the whole collection from the start on an idle PC', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], liked: Array.from({ length: 2500 }, (_, i) => String(i)) }));
  try {
    const r = await t.call('playlists');
    const row = r.list[0];
    assert.equal(row.name, 'Liked Songs');
    assert.equal(row.count, 2500);
    assert.deepEqual(t.sp.calls.filter((c) => c.startsWith('GET /me/tracks')), ['GET /me/tracks?limit=1']);
    assert.equal((await t.call('playContext', 'spotify:user:other:collection')).error, 'bad playlist');
    assert.equal((await t.call('playContext', row.uri)).ok, true);
    assert.deepEqual(t.sp.lastPlay, { context_uri: 'spotify:user:my-account:collection', offset: { position: 0 }, position_ms: 0 });
    assert.equal((await t.call('state')).context.uri, row.uri);
    assert.equal((await t.hotkey('next')).state.title, 'Bravo');
  } finally { t.s.cleanup(); }
});

test('Liked Songs: recognise the playlist Spotify reports by its cover, not the name of a regular playlist', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc', context: { type: 'playlist', uri: 'spotify:playlist:aaaaaaaaaaaa' } }));
  try {
    t.sp.playlistInfo = { name: 'Liked Songs', images: [] };
    assert.equal((await t.call('state')).context.type, 'playlist');
    t.sp.context.uri = 'spotify:playlist:bbbbbbbbbbbb';
    t.sp.playlistInfo = { name: 'Lieblingssongs', images: [{ url: 'https://misc.scdn.co/liked-songs/liked-songs-300.png' }] };
    assert.equal((await t.call('state')).context.uri, 'liked-songs');
    assert.equal((await t.call('state')).context.type, 'collection');
  } finally { t.s.cleanup(); }
});

test('a saved tracks quota or an old login leaves ordinary playlists available', async () => {
  for (const scope of ['playlist-read-private', 'playlist-read-private user-library-read']) {
    const t = spotify(new FakeSpotify({ devices: [PC], scope, playlists: [{ name: 'Solo', uri: 'spotify:playlist:abcdefghij12' }] }));
    try {
      t.sp.savedError = t.sp.res(429, {}, { 'retry-after': '3600' });
      for (let i = 0; i < 2; i++) assert.deepEqual((await t.call('playlists')).list.map((p) => p.name), ['Solo']);
      assert.equal(t.sp.calls.filter((c) => c.startsWith('GET /me/tracks')).length, scope.includes('user-library-read') ? 1 : 0);
    } finally { t.s.cleanup(); }
  }
});

test('a late library check cannot undo a successful heart click', async () => {
  const sp = new FakeSpotify({ devices: [PC], activeId: 'pc', playing: true });
  const t = spotify(sp), checking = Promise.withResolvers(), resume = Promise.withResolvers();
  const respond = sp.fetch.bind(sp);
  sp.fetch = async (url, init) => {
    const reply = await respond(url, init);
    if (url.includes('/me/library/contains')) {
      checking.resolve();
      await resume.promise;
    }
    return reply;
  };
  try {
    const before = t.call('state');
    await checking.promise;
    assert.equal((await t.call('like', { uri: song(0).uri, on: true })).liked, true);
    resume.resolve();
    assert.equal((await before).liked, true);
    assert.equal((await t.call('state')).liked, true);
  } finally { resume.resolve(); t.s.cleanup(); }
});
test('the heart: liked state per song, like / unlike, an old login is asked to log in again', async () => {
  const A = 'spotify:track:songsongso0';
  let t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc', playing: true, liked: [A] }));
  try {
    let st = await t.call('state');
    assert.equal(st.uri, A);
    assert.equal(st.liked, true);
    assert.equal(st.canLike, true);
    await t.call('state');
    assert.equal(t.sp.calls.filter((c) => c.startsWith('GET /me/library/contains')).length, 1, 'asked once per song');
    assert.deepEqual(await t.call('like', { uri: A, on: false }), { ok: true, liked: false });
    assert.equal(t.sp.liked.has(A), false);
    assert.ok(t.sp.calls.includes(`DELETE /me/library?uris=${encodeURIComponent(A)}`), t.sp.calls.join(', '));
    st = await t.call('state');
    assert.equal(st.liked, false, 'kept after the unlike');
    assert.deepEqual(await t.call('like', { uri: A, on: true }), { ok: true, liked: true });
    assert.equal(t.sp.liked.has(A), true);
    assert.match((await t.call('like', { uri: 'spotify:local:x:y:z:1', on: true })).error, /can.t be added/);
    assert.match((await t.call('like', { uri: 'spotify:track:a?b', on: true })).error, /can.t be added/);
  } finally { t.s.cleanup(); }
  t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc', scope: 'user-read-playback-state user-modify-playback-state' }));
  try {
    const st = await t.call('state');
    assert.equal(st.liked, null, 'unknown without the permission');
    assert.equal(st.canLike, true);
    assert.equal(t.sp.calls.filter((c) => c.includes('/me/library')).length, 0, 'not asked without the permission');
    assert.deepEqual(await t.call('like', { uri: A, on: true }), { needLogin: true });
  } finally { t.s.cleanup(); }
});

test('play a playlist; a bad address is refused; nothing active: this PC first', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], activeId: null, running: true }));
  try {
    assert.deepEqual(await t.call('playContext', 'javascript:alert(1)'), { error: 'bad playlist' });
    t.sp.afterTransfer = () => { t.sp.playerError = t.sp.res(204); }; // idle until given a song
    const r = await t.call('playContext', 'spotify:playlist:abcdefghij12');
    assert.equal(r.ok, true, r.error);
    assert.equal(t.sp.activeId, 'pc');
    assert.equal(t.sp.context.uri, 'spotify:playlist:abcdefghij12');
    assert.equal(t.sp.playing, true);
  } finally { t.s.cleanup(); }
});

test('panel buttons: volume / seek kept in range, pause, play', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc', playing: true }));
  try {
    await t.call('volume', 250);
    await t.call('volume', -5);
    await t.call('seek', -100);
    assert.ok(t.sp.calls.includes('PUT /me/player/volume?volume_percent=100'));
    assert.ok(t.sp.calls.includes('PUT /me/player/volume?volume_percent=0'));
    assert.ok(t.sp.calls.includes('PUT /me/player/seek?position_ms=0'));
    await t.call('pause');
    assert.equal(t.sp.playing, false);
    await t.call('play');
    assert.equal(t.sp.playing, true);
  } finally { t.s.cleanup(); }
});

test('covers only from Spotify\'s picture servers', async () => {
  const t = spotify(new FakeSpotify());
  try {
    assert.deepEqual(await t.call('cover', 'https://evil.example/x.png'), { error: 'bad url' });
    assert.deepEqual(await t.call('cover', 'http://i.scdn.co/image/abc'), { error: 'bad url' });
    const r = await t.call('cover', 'https://i.scdn.co/image/abc');
    assert.equal(r.ok, true);
    assert.match(r.data, /^data:image\/jpeg;base64,/);
  } finally { t.s.cleanup(); }
});

test('the next song by itself: its note; none right after a key', async () => {
  const sp = new FakeSpotify({ devices: [PC], activeId: 'pc', playing: true });
  const t = spotify(sp);
  try {
    const notes = [];
    t.s.exports.watch((st) => notes.push(st.title));
    await new Promise((r) => setTimeout(r, 120)); // (first look: the song is known)
    sp.idx = 1; // (autoplay)
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(notes, ['Bravo']);
    await t.hotkey('next'); // (a key's song change: the key's own note, not this one)
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(notes, ['Bravo']);
    // (the watch and the keys only show a note: the heart and the playlist's name are the panel's, not asked for here)
    assert.deepEqual(sp.calls.filter((c) => c.includes('/me/library') || c.startsWith('GET /playlists/')), []);
  } finally { t.s.cleanup(); }
});

test('the next song\'s note switched off (or Spotify off): Spotify isn\'t asked at all; switched on: it is', async () => {
  const sp = new FakeSpotify({ devices: [PC], activeId: 'pc', playing: true });
  const t = spotify(sp);
  try {
    let on = false;
    const notes = [];
    t.s.exports.watch((st) => notes.push(st.title), () => on);
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(sp.calls, [], 'nothing sent while nobody wants the note');
    on = true;
    await new Promise((r) => setTimeout(r, 450)); // (looked again after 30 s = 0.3 s here; the song then counts as known)
    assert.ok(sp.calls.includes('GET /me/player?additional_types=episode'), sp.calls.join(', '));
    sp.idx = 1;
    await new Promise((r) => setTimeout(r, 150));
    assert.deepEqual(notes, ['Bravo']);
  } finally { t.s.cleanup(); }
});

test('login (PKCE): the browser page, the answer, the login kept encrypted; a wrong or cancelled answer fails', async (tt) => {
  const sp = new FakeSpotify();
  const t = spotify(sp, { loggedIn: false });
  try {
    const p = t.call('login', APP_ID);
    for (let i = 0; i < 50 && !t.opened.length; i++) await new Promise((r) => setTimeout(r, 20));
    if (!t.opened.length) {
      const r = await p;
      if (/busy/.test(r.error || '')) { tt.skip('port 43821 is busy (a client running?)'); return; }
      assert.fail(`no login page opened: ${JSON.stringify(r)}`);
    }
    const q = new URL(t.opened[0]).searchParams;
    assert.equal(q.get('redirect_uri'), 'http://127.0.0.1:43821/callback');
    assert.equal(q.get('code_challenge_method'), 'S256');
    // (a request with another state: refused, the login goes on waiting? no: it ends with an error, as the code does)
    const bad = await fetch(`http://127.0.0.1:43821/callback?code=GOODCODE&state=WRONG`);
    assert.equal(bad.status, 200);
    const r1 = await p;
    assert.match(r1.error, /Login failed/);
    // (again, the right way)
    const p2 = t.call('login', APP_ID); // (not saved by the failed try)
    for (let i = 0; i < 50 && t.opened.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
    const q2 = new URL(t.opened[1]).searchParams;
    await fetch(`http://127.0.0.1:43821/callback?code=GOODCODE&state=${encodeURIComponent(q2.get('state'))}`);
    const r2 = await p2;
    assert.deepEqual(r2, { ok: true });
    // (PKCE: the verifier sent with the code matches the challenge the page got)
    const body = sp.tokenBodies.at(-1);
    const challenge = crypto.createHash('sha256').update(body.get('code_verifier')).digest('base64url');
    assert.equal(challenge, q2.get('code_challenge'));
    const disk = fs.readFileSync(path.join(t.s.paths.userData, 'spotify-auth.json'), 'utf8');
    assert.ok(!disk.includes(`"R${sp.tokenBodies.length}"`) && !disk.includes(`R${sp.tokenBodies.length}`), 'the refresh token never plain on disk');
    assert.equal(JSON.parse(disk).enc, true);
    // (logged in now; logout forgets it)
    assert.equal((await t.call('state')).loggedIn, true);
    await t.call('logout');
    assert.equal((await t.call('state')).loggedIn, false);
    assert.equal(JSON.parse(fs.readFileSync(path.join(t.s.paths.userData, 'spotify-auth.json'), 'utf8')).refresh, null);
  } finally {
    // (the login server closes itself 0.5 s after the answer (5 ms here): let it, cleanup would drop that timer)
    await new Promise((r) => setTimeout(r, 80));
    t.s.cleanup();
  }
});

test('login: your own app\'s Client ID (saved once a login worked; empty, a typo or an unknown app refused), Cancel ends the wait', async (tt) => {
  const t = spotify(new FakeSpotify(), { loggedIn: false });
  const OWN = '0123456789abcdef0123456789abcdef';
  const waitOpened = async (n) => { for (let i = 0; i < 50 && t.opened.length < n; i++) await new Promise((r) => setTimeout(r, 20)); };
  try {
    assert.equal((await t.call('state')).clientId, '');
    const bad = await t.call('login', 'not an id');
    assert.match(bad.error, /isn.t a Client ID/);
    assert.match((await t.call('login', '')).error, /Client ID first/);
    assert.match((await t.call('login')).error, /Client ID first/, 'none saved: no app to log in with');
    assert.match((await t.call('login', UNKNOWN_APP)).error, /doesn.t know this Client ID/, 'checked before the browser opens');
    assert.match((await t.call('check', UNKNOWN_APP)).error, /doesn.t know this Client ID/, 'the panel\'s check');
    assert.deepEqual(await t.call('check', OWN), { ok: true });
    assert.equal(t.opened.length, 0, 'no browser without a Client ID');
    // (own ID: kept on disk before the login ends; the browser page asks with it)
    const p = t.call('login', ` ${OWN} `);
    await waitOpened(1);
    if (!t.opened.length) {
      const r = await p;
      if (/busy/.test(r.error || '')) { tt.skip('port 43821 is busy (a client running?)'); return; }
      assert.fail(`no login page opened: ${JSON.stringify(r)}`);
    }
    assert.equal(new URL(t.opened[0]).searchParams.get('client_id'), OWN);
    assert.deepEqual(await t.call('cancel'), { ok: true });
    assert.deepEqual(await p, { cancelled: true });
    assert.equal((await t.call('state')).clientId, '', 'not saved: the login never worked (the setup steps stay)');
    // (the right way: saved with the login)
    const p2 = t.call('login', OWN);
    await waitOpened(2);
    const q2 = new URL(t.opened[1]).searchParams;
    assert.equal(q2.get('client_id'), OWN);
    await fetch(`http://127.0.0.1:43821/callback?code=GOODCODE&state=${encodeURIComponent(q2.get('state'))}`);
    assert.deepEqual(await p2, { ok: true });
    assert.equal(t.sp.tokenBodies.at(-1).get('client_id'), OWN, 'the code exchanged with the new app');
    const disk = JSON.parse(fs.readFileSync(path.join(t.s.paths.userData, 'spotify-auth.json'), 'utf8'));
    assert.equal(disk.clientId, OWN);
    assert.equal(disk.used, true);
    // (logged out: the ID stays for the next login)
    await t.call('logout');
    assert.equal((await t.call('state')).clientId, OWN);
  } finally {
    await new Promise((r) => setTimeout(r, 80));
    t.s.cleanup();
  }
});

test('cancelling while Spotify exchanges the login code leaves the previous login untouched', async tt => {
  const sp = new FakeSpotify(), t = spotify(sp, { loggedIn: false });
  const token = Promise.withResolvers(), arrived = Promise.withResolvers();
  const respond = sp.fetch.bind(sp);
  sp.fetch = async (url, init) => {
    if (new URLSearchParams(init.body).get('code') === 'GOODCODE') {
      arrived.resolve();
      await token.promise;
    }
    return respond(url, init);
  };
  try {
    const login = t.call('login', APP_ID);
    for (let i = 0; i < 50 && !t.opened.length; i++) await new Promise(resolve => setTimeout(resolve, 10));
    if (!t.opened.length) {
      const result = await login;
      if (/busy/.test(result.error || '')) return tt.skip('port 43821 is busy');
      assert.fail('no login page opened');
    }
    const state = new URL(t.opened[0]).searchParams.get('state');
    const page = fetch('http://127.0.0.1:43821/callback?code=GOODCODE&state=' + state);
    await arrived.promise;
    await t.call('cancel');
    token.resolve();
    await page;
    assert.deepEqual(await login, { cancelled: true });
    const current = await t.call('state');
    assert.equal(current.loggedIn, false);
    assert.equal(current.clientId, '');
  } finally {
    token.resolve();
    await t.call('cancel');
    t.s.cleanup();
  }
});
test('a second login while the first still waits for the browser (another window): the first one ends at once, the second one works', async (tt) => {
  const t = spotify(new FakeSpotify(), { loggedIn: false });
  const waitOpened = async (n) => { for (let i = 0; i < 50 && t.opened.length < n; i++) await new Promise((r) => setTimeout(r, 20)); };
  try {
    const first = t.call('login', APP_ID);
    await waitOpened(1);
    if (!t.opened.length) {
      const r = await first;
      if (/busy/.test(r.error || '')) { tt.skip('port 43821 is busy (a client running?)'); return; }
      assert.fail(`no login page opened: ${JSON.stringify(r)}`);
    }
    const second = t.call('login', APP_ID);
    assert.deepEqual(await first, { cancelled: true });
    await waitOpened(2);
    const q = new URL(t.opened[1]).searchParams;
    await fetch(`http://127.0.0.1:43821/callback?code=GOODCODE&state=${encodeURIComponent(q.get('state'))}`);
    assert.deepEqual(await second, { ok: true });
  } finally {
    await new Promise((r) => setTimeout(r, 80));
    t.s.cleanup();
  }
});

test('Spotify.exe there but not startable: no error box, started by its link instead', async () => {
  const sp = new FakeSpotify({ devices: [], running: false, appearAfter: 1 });
  const t = spotify(sp, { exe: 'fails' });
  try {
    const r = await t.hotkey('toggle');
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(sp.launches, ['link']);
    assert.ok(t.logs.some((l) => /the app not started: spawn EACCES/.test(l)), t.logs.join('\n'));
  } finally { t.s.cleanup(); }
});

test('an account the app refuses (403, not added by its owner): logged out with a note, not stuck', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc', refuse: true }));
  try {
    const st = await t.call('state');
    assert.equal(st.loggedIn, false);
    assert.match(st.refused, /refused this account/);
    assert.equal(st.clientId, APP_ID, 'the app stays in the field');
    assert.equal((await t.call('state')).refused, undefined, 'logged out: no more asking');
  } finally { t.s.cleanup(); }
});

test('a login made with the former built-in app (no Client ID saved): logged out, asks for your own', async () => {
  const sp = new FakeSpotify({ devices: [PC], activeId: 'pc' });
  const t = spotify(sp);
  try {
    const file = path.join(t.s.paths.userData, 'spotify-auth.json');
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ ...j, clientId: null }));
    const st = await t.call('state');
    assert.equal(st.loggedIn, false);
    assert.equal(st.clientId, '');
    assert.equal(sp.calls.length, 0, 'nothing sent to Spotify without an app');
  } finally { t.s.cleanup(); }
});

test('only the game\'s own page gets answers', async () => {
  const t = spotify(new FakeSpotify({ devices: [PC], activeId: 'pc' }));
  try {
    assert.deepEqual(await t.call('state', null, t.s.page(9, 'https://evil.example/')), { error: 'not allowed' });
    assert.deepEqual(await t.call('nonsense'), { error: 'unknown action' });
  } finally { t.s.cleanup(); }
});
