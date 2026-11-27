'use strict';

/**
 * Spotify controls (main process). Login: Spotify's own page in your browser (OAuth with PKCE: no
 * client secret), back to http://127.0.0.1:43821/callback where a small server waits for that one
 * answer. The refresh token is kept in userData/spotify-auth.json, encrypted with Electron's
 * safeStorage (Windows' own encryption; without it, not saved at all). Everything Spotify is done here,
 * never in the game's page: the page asks through IPC ('tk:spotify', only answered for the game's own
 * page) and only gets the player state back.
 *
 * The Client ID is not a secret (apps like this ship it). An app in Spotify's development mode only
 * lets in accounts its owner added (User Management on developer.spotify.com).
 */

const { app, shell, safeStorage } = require('electron');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PORT = 43821;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing';
const DEFAULT_CLIENT_ID = '1a6cd14ad5d945c8a34d8961ef82483d'; // Goku's Tanki Tweaks' Spotify app

const authFile = () => path.join(app.getPath('userData'), 'spotify-auth.json');
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let auth = null; // { clientId, refresh, access, expires }
let log = () => {};

function loadAuth() {
  if (auth) return auth;
  auth = {};
  try {
    const raw = JSON.parse(fs.readFileSync(authFile(), 'utf8'));
    auth.clientId = raw.clientId || null;
    if (raw.refresh) auth.refresh = raw.enc ? safeStorage.decryptString(Buffer.from(raw.refresh, 'base64')) : raw.refresh;
  } catch { /* not logged in */ }
  return auth;
}
function saveAuth() {
  // (the login is only ever written encrypted: without Windows' encryption it lasts until the client
  // closes, and you log in again next time)
  let enc = false;
  try { enc = safeStorage.isEncryptionAvailable(); } catch { enc = false; }
  const data = { clientId: auth.clientId || null, enc: true, refresh: null };
  if (auth.refresh && enc) data.refresh = safeStorage.encryptString(auth.refresh).toString('base64');
  else if (auth.refresh) log('spotify: Windows encryption unavailable, the login is not saved');
  try {
    const tmp = authFile() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, authFile());
  } catch (err) { log('spotify: could not save login:', err && err.message); }
}
const clientId = () => loadAuth().clientId || DEFAULT_CLIENT_ID;

async function tokenRequest(params) {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), ...params }).toString(),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error_description || json.error || `token ${res.status}`), { code: json.error });
  auth.access = json.access_token;
  auth.expires = Date.now() + (json.expires_in || 3600) * 1000;
  if (json.refresh_token) auth.refresh = json.refresh_token;
  saveAuth();
}

/* -------------------------------------------------------------- login */
let server = null;
function stopServer() { if (server) { try { server.close(); } catch {} server = null; } }
const page = (title, text) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui,sans-serif;background:#0b1d29;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center"><h2 style="margin:0 0 8px">${title}</h2><p style="color:#9fb3c2;margin:0">${text}</p></div>`;

function login(id) {
  loadAuth();
  if (id && /^[0-9a-f]{32}$/i.test(id.trim())) auth.clientId = id.trim();
  const verifier = b64url(crypto.randomBytes(64));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  stopServer();
  return new Promise((resolve) => {
    let done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); setTimeout(stopServer, 500); resolve(r); };
    const timer = setTimeout(() => finish({ error: 'The login took too long. Try again.' }), 5 * 60 * 1000);
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url, REDIRECT);
      if (url.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
      const err = url.searchParams.get('error');
      const code = url.searchParams.get('code');
      if (err || !code || url.searchParams.get('state') !== state) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(page('Not logged in', err === 'access_denied' ? 'You cancelled the login. You can close this tab.' : 'Something went wrong. Close this tab and try again from the game.'));
        finish({ error: err === 'access_denied' ? 'Login cancelled.' : `Login failed (${err || 'no code'}).` });
        return;
      }
      try {
        await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, code_verifier: verifier });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(page('Logged in to Spotify', 'You can close this tab and go back to the game.'));
        finish({ ok: true });
      } catch (e) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(page('Not logged in', 'Spotify refused the login. Close this tab and try again from the game.'));
        log('spotify: token exchange failed:', e.message);
        finish({ error: `Spotify refused the login: ${e.message}` });
      }
    });
    server.on('error', (e) => finish({ error: `Port ${PORT} is busy (${e.code}). Close what uses it and try again.` }));
    server.listen(PORT, '127.0.0.1', () => {
      const q = new URLSearchParams({ client_id: clientId(), response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES,
        code_challenge_method: 'S256', code_challenge: challenge, state });
      shell.openExternal(`https://accounts.spotify.com/authorize?${q}`);
    });
  });
}
function logout() {
  loadAuth();
  auth = { clientId: auth.clientId };
  saveAuth();
}

/* -------------------------------------------------------------- player */
async function api(method, p, retry = true) {
  loadAuth();
  if (!auth.refresh) return { loggedOut: true };
  if (!auth.access || Date.now() > (auth.expires || 0) - 60000) {
    try { await tokenRequest({ grant_type: 'refresh_token', refresh_token: auth.refresh }); } catch (e) {
      if (e.code === 'invalid_grant') { logout(); return { loggedOut: true }; }
      return { error: e.message };
    }
  }
  const res = await fetch(`https://api.spotify.com/v1${p}`, { method, headers: { Authorization: `Bearer ${auth.access}` } });
  if (res.status === 401 && retry) { auth.access = null; return api(method, p, false); }
  if (res.status === 204 || res.status === 202) return { ok: true, empty: true };
  if (res.status === 429) return { error: 'Spotify says slow down a bit.', retryAfter: +(res.headers.get('retry-after') || 2) };
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const e = json && json.error;
    const reason = e && e.reason;
    const msg = reason === 'PREMIUM_REQUIRED' ? 'This needs Spotify Premium.'
      : reason === 'NO_ACTIVE_DEVICE' || res.status === 404 ? 'No active Spotify device: start playing in the Spotify app first.'
        : (e && e.message) || `Spotify error ${res.status}`;
    return { error: msg, status: res.status };
  }
  return { ok: true, data: json };
}

async function playerState() {
  const r = await api('GET', '/me/player?additional_types=episode');
  if (r.loggedOut) return { loggedIn: false, clientId: clientId() };
  if (r.error) return { loggedIn: true, error: r.error, retryAfter: r.retryAfter };
  const d = r.data;
  if (!d || !d.item) return { loggedIn: true, active: !!(d && d.device), device: d && d.device ? d.device.name : null };
  const it = d.item;
  const imgs = (it.album && it.album.images) || it.images || [];
  // the smallest picture that's still at least 64px (the panel shows it at 56px)
  const cover = imgs.slice().sort((a, b) => (a.width || 0) - (b.width || 0)).find((x) => (x.width || 300) >= 64) || imgs[0];
  return {
    loggedIn: true, active: true, playing: !!d.is_playing, progress: d.progress_ms || 0, duration: it.duration_ms || 0,
    title: it.name || '', artists: it.artists ? it.artists.map((a) => a.name).join(', ') : (it.show && it.show.name) || '',
    cover: cover ? cover.url : null, shuffle: !!d.shuffle_state, repeat: d.repeat_state || 'off',
    volume: d.device ? d.device.volume_percent : null, canVolume: !!(d.device && d.device.supports_volume !== false),
    device: d.device ? d.device.name : null, id: it.id || it.uri || it.name,
  };
}

const ACTIONS = {
  state: () => playerState(),
  play: () => api('PUT', '/me/player/play'),
  pause: () => api('PUT', '/me/player/pause'),
  next: () => api('POST', '/me/player/next'),
  prev: () => api('POST', '/me/player/previous'),
  shuffle: (v) => api('PUT', `/me/player/shuffle?state=${v ? 'true' : 'false'}`),
  repeat: (v) => api('PUT', `/me/player/repeat?state=${['off', 'context', 'track'].includes(v) ? v : 'off'}`),
  volume: (v) => api('PUT', `/me/player/volume?volume_percent=${Math.max(0, Math.min(100, Math.round(+v || 0)))}`),
  seek: (v) => api('PUT', `/me/player/seek?position_ms=${Math.max(0, Math.round(+v || 0))}`),
  login: (v) => login(v),
  logout: () => { logout(); return { ok: true }; },
  // the cover as a data: URL (when the page can't load Spotify's picture itself)
  cover: async (url) => {
    if (typeof url !== 'string' || !/^https:\/\/[a-z0-9.-]*scdn\.co\//i.test(url)) return { error: 'bad url' };
    const res = await fetch(url);
    if (!res.ok) return { error: `cover ${res.status}` };
    const buf = Buffer.from(await res.arrayBuffer());
    return { ok: true, data: `data:${res.headers.get('content-type') || 'image/jpeg'};base64,${buf.toString('base64')}` };
  },
};

/*
 * The client's Spotify keys (main.js: default Ctrl+F10 / F11 / F12): 'prev' | 'toggle' (play / pause) | 'next'. -> { ok,
 * playing, state (the song afterwards, for the note the page shows) } or { error }.
 */
const NOT_IN = 'Log in to Spotify in the Spotify panel (F9) first';
async function hotkey(action) {
  keyAt = Date.now(); // (the song change this key makes isn't "autoplay": watch() stays quiet)
  try {
    if (action === 'toggle') {
      const st = await playerState();
      if (!st.loggedIn) return { error: NOT_IN };
      if (st.error) return { error: st.error };
      const r = await (st.playing ? ACTIONS.pause() : ACTIONS.play());
      if (r.loggedOut) return { error: NOT_IN };
      if (r.error) return { error: r.error };
      return { ok: true, playing: !st.playing, state: st };
    }
    if (action !== 'prev' && action !== 'next') return { error: 'unknown action' };
    const r = await ACTIONS[action]();
    if (r.loggedOut) return { error: NOT_IN };
    if (r.error) return { error: r.error };
    // (Spotify needs a moment before it reports the new song)
    await new Promise((res) => setTimeout(res, 500));
    const st = await playerState();
    return { ok: true, playing: !!st.playing, state: st };
  } catch (e) {
    log('spotify key:', action, e && e.message);
    return { error: (e && e.message) || 'failed' };
  }
}

/*
 * A new song by itself (autoplay, the queue, a skip in the Spotify app): main.js shows the same note as the keys
 * (onSong(state) -> tk:spotify-hotkey 'auto'). Asks what's playing every 5 s while logged in (logged out: no request
 * at all, looked again every 30 s); not within 5 s of one of the client's keys (that note is the key's). Only while
 * playing; the first song seen just counts as known. (0.2.9)
 */
let keyAt = 0;
function watch(onSong) {
  let known = null;
  let atEnd = 0; // (asks made right after the song's expected end that still saw the old song)
  const tick = async () => {
    let wait = 5000;
    try {
      loadAuth();
      if (!auth.refresh) { known = null; wait = 30000; } else {
        const st = await playerState();
        if (!st.loggedIn) { known = null; wait = 30000; } else if (st.retryAfter) wait = Math.max(5000, st.retryAfter * 1000);
        else if (st.error) wait = 15000;
        else if (st.id) {
          if (known && st.id !== known && st.playing && Date.now() - keyAt > 5000) onSong(st);
          const same = st.id === known;
          known = st.id;
          // (the next song noticed right when it starts, not up to 5 s later (0.2.12, his find): asked again just after
          // the playing song's end; Spotify switches a moment late, so then every 0.7 s a few times)
          const left = st.playing && st.duration > 0 ? st.duration - st.progress : Infinity;
          if (atEnd && same && atEnd < 6) { atEnd++; wait = 700; }
          else if (left < 5300) { atEnd = 1; wait = Math.max(250, left + 250); }
          else atEnd = 0;
        }
      }
    } catch (e) { wait = 15000; }
    setTimeout(tick, wait);
  };
  setTimeout(tick, 5000);
}

/** fromGame(event): the request came from the game's own page (main.js); nobody else gets an answer. */
function register(ipcMain, logger, fromGame = () => false) {
  if (logger) log = logger;
  ipcMain.handle('tk:spotify', async (ev, req) => {
    if (!fromGame(ev)) return { error: 'not allowed' };
    const fn = req && ACTIONS[req.action];
    if (!fn) return { error: 'unknown action' };
    try { return await fn(req.value); } catch (e) { log('spotify:', req.action, e && e.message); return { error: (e && e.message) || 'failed' }; }
  });
}

module.exports = { register, hotkey, watch, DEFAULT_CLIENT_ID };
