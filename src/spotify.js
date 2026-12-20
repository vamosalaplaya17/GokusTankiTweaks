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
const os = require('os');
const disk = require('./disk');
const { spawn, execFile } = require('child_process');

const PORT = 43821;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;
// (0.2.17: also your playlists, for the panel's playlist list; a login from before lacks them: the panel asks to log in again)
// (0.2.20: also your Liked Songs, for the panel's heart; same: a login from before is asked to log in again on the first like)
const SCOPES = 'user-read-playback-state user-modify-playback-state user-read-currently-playing playlist-read-private playlist-read-collaborative user-library-read user-library-modify';
const hasScope = (s) => !!(auth && auth.scope && auth.scope.split(' ').includes(s));

const authFile = () => path.join(app.getPath('userData'), 'spotify-auth.json');
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let auth = null; // { clientId, refresh, access, expires, scope }
let log = () => {};

function loadAuth() {
  if (auth) return auth;
  auth = {};
  try {
    const raw = disk.read(authFile(), (d) => !!d && typeof d === 'object') || {};
    // (a Client ID counts once a login worked with it (used, or a login there now): one typed in and never logged in
    // with doesn't hide the setup steps after a restart, 0.2.25 his find)
    auth.clientId = (raw.used || raw.refresh) && raw.clientId ? raw.clientId : null;
    auth.scope = typeof raw.scope === 'string' ? raw.scope : null;
    // (the waits Spotify set before the client was closed still count; at most a week, whatever the file says)
    if (raw.blocked && typeof raw.blocked === 'object') {
      for (const [k, t] of Object.entries(raw.blocked)) if (typeof t === 'number' && t > Date.now()) blockedAt.set(k, Math.min(t, Date.now() + 7 * 864e5));
    }
    if (raw.refresh) auth.refresh = raw.enc ? safeStorage.decryptString(Buffer.from(raw.refresh, 'base64')) : raw.refresh;
  } catch { /* not logged in */ }
  return auth;
}
function saveAuth() {
  // (the login is only ever written encrypted: without Windows' encryption it lasts until the client
  // closes, and you log in again next time)
  let enc = false;
  try { enc = safeStorage.isEncryptionAvailable(); } catch { enc = false; }
  const data = { clientId: auth.clientId || null, used: !!auth.clientId, enc: true, refresh: null, scope: auth.scope || null };
  const waits = [...blockedAt].filter(([, t]) => t > Date.now());
  if (waits.length) data.blocked = Object.fromEntries(waits);
  if (auth.refresh && enc) data.refresh = safeStorage.encryptString(auth.refresh).toString('base64');
  else if (auth.refresh) log('spotify: Windows encryption unavailable, the login is not saved');
  try { disk.write(authFile(), JSON.stringify(data)); } catch (err) { log('spotify: could not save login:', err && err.message); }
}
// (every user's own Spotify app, 0.2.25 his call: the client has no app of its own any more)
const clientId = () => loadAuth().clientId || null;

/*
 * Every request to Spotify has a time limit (0.2.19, his find: Spotify stopped working until both were restarted). Without
 * one, a request on a connection that died (unstable internet, a VPN switched on / off) could hang for minutes, and the
 * panel, the keys and the song notes all waited on it.
 */
const API_WAIT = 10000;
const TOKEN_WAIT = 15000;
// (what went wrong, into hud-log.txt: each text at most once a minute)
const errSeen = new Map();
function logErr(what, msg) {
  const k = `${what} ${msg}`;
  if (Date.now() - (errSeen.get(k) || 0) < 60000) return;
  errSeen.set(k, Date.now());
  log(`spotify: ${what}: ${msg}`);
}
const timedOut = (e) => !!e && (e.name === 'TimeoutError' || e.name === 'AbortError');

/*
 * Spotify says wait (429 with Retry-After; 0.3.1, his find: "retry after 49000 s" in the log). Since July 2026 an app in
 * development mode has a quota (every request of all apps of one developer account counts, the numbers aren't published);
 * used up, the answer carries reason QUOTA_EXCEEDED and a wait of hours, and Spotify's rule is: no more requests until
 * then. Before, only the song watch waited: the panel asked again at every opening, the keys at every press. Now nothing
 * goes out until the time is over (api() answers by itself).
 * The quota is counted per group of requests, and the wait is for "the affected endpoints" only (his words: Spotify worked
 * as before while that line was in the log, so it wasn't the player's requests; the heart's are the ones that fail without
 * a word). So a wait of a minute or more, or one with QUOTA_EXCEEDED, stops only THAT request (method + path, ids left
 * out), kept in the login's file for a restart of the client; a wait of seconds without a reason is the rate limit (all
 * requests of the last 30 s) and stops everything. A login with another app starts fresh.
 */
let blockedUntil = 0; // (everything: the rate limit, seconds)
const blockedAt = new Map(); // 'GET /me/library/contains' -> until (that request only: the quota, hours)
const reqKey = (method, p) => `${method} ${p.split('?')[0].replace(/\/[A-Za-z0-9]{16,}(?=\/|$)/g, '/*')}`;
const waitText = (ms) => {
  const min = Math.max(1, Math.ceil(ms / 60000));
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
};
/** Is this request blocked by Spotify right now: the answer it gets meanwhile ({ error, retryAfter: seconds left }), else null. */
function limited(key) {
  const at = blockedAt.get(key) || 0;
  if (at && at <= Date.now()) blockedAt.delete(key);
  const left = Math.max(blockedUntil, at) - Date.now();
  if (left <= 0) return null;
  return { error: left < 60000 ? 'Spotify says slow down a bit.' : `Too many requests: Spotify paused this for ${waitText(left)}.`, retryAfter: Math.ceil(left / 1000) };
}

async function tokenRequest(params, current = () => true) {
  const mine = auth;
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId(), ...params }).toString(), // (params.client_id: a login's new app)
    signal: AbortSignal.timeout(TOKEN_WAIT),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error_description || json.error || `token ${res.status}`), { code: json.error });
  // (logged out meanwhile: that stays; the answer logged you in again)
  if (auth !== mine || !current()) throw Object.assign(new Error('login changed meanwhile'), { code: 'gone' });
  // Commit a new login only after the exchange completes. A cancelled attempt
  // must never change the existing session, including its Client ID.
  if (params.grant_type === 'authorization_code') {
    if (!json.access_token || !json.refresh_token) throw new Error('Incomplete Spotify login');
    if (params.client_id !== mine.clientId) blockedAt.clear();
    auth = { clientId: params.client_id };
    ctxNames.clear();
    likedCache = { uri: null, value: null, at: 0 };
  }
  auth.access = json.access_token;
  auth.expires = Date.now() + (json.expires_in || 3600) * 1000;
  if (json.refresh_token) auth.refresh = json.refresh_token;
  if (typeof json.scope === 'string') auth.scope = json.scope; // (what this login may do)
  saveAuth();
}

/* -------------------------------------------------------------- login */
let server = null;
function stopServer() { if (server) { try { server.close(); } catch {} server = null; } }
const page = (title, text) => `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui,sans-serif;background:#0b1d29;color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0"><div style="text-align:center"><h2 style="margin:0 0 8px">${title}</h2><p style="color:#9fb3c2;margin:0">${text}</p></div>`;

/*
 * The login (0.2.25, his friend's setup): id = the panel's Client ID field: your own Spotify app's Client ID, saved once the
 * login worked with it; empty, a typo or an app Spotify doesn't know is refused before the browser opens (a typo fell back
 * to a built-in app silently before; the client has none any more). No id given: the saved one. Cancel ends a login
 * waiting for the browser (an error page there never answers: the panel waited 5 minutes).
 */
let cancelLogin = null;
let loginAttempt = 0;
function cancelSignIn() {
  loginAttempt++;
  if (cancelLogin) cancelLogin();
  stopServer();
}
/*
 * Is the Client ID one Spotify knows? (0.2.25, his find: a made-up ID opened a bare "client_id: Invalid" page in the browser.)
 * The token address answers a made-up code with "invalid_client" for an unknown app and "invalid_grant" for a real one
 * (checked by hand 2026-12-05); no login, nothing of the account. No answer: the browser decides, as before.
 */
async function appKnown(id) {
  try {
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: 'tk-check', redirect_uri: REDIRECT, client_id: id, code_verifier: 'tk'.repeat(22) }).toString(),
      signal: AbortSignal.timeout(8000),
    });
    const j = await res.json().catch(() => null);
    return !(j && j.error === 'invalid_client');
  } catch (e) { return true; }
}
/** The Client ID a login would use: { use } or { error } (also the panel's check before it shows the login as waiting). */
async function idCheck(id) {
  loadAuth();
  const want = typeof id === 'string' ? id.trim() : null;
  if (want !== null && !/^[0-9a-f]{32}$/i.test(want)) return { error: want ? 'That isn’t a Client ID: 32 letters and digits, from your app’s Settings.' : 'Paste your Spotify app’s Client ID first.' };
  const use = want !== null ? want : auth.clientId;
  if (!use) return { error: 'Paste your Spotify app’s Client ID first.' };
  if (!(await appKnown(use))) return { error: 'Spotify doesn’t know this Client ID. Copy it again from your app’s Settings (Basic Information).' };
  return { use };
}
async function login(id) {
  cancelSignIn();
  const attempt = loginAttempt;
  const chk = await idCheck(id);
  if (attempt !== loginAttempt) return { cancelled: true };
  if (chk.error) return chk;
  const use = chk.use;
  const verifier = b64url(crypto.randomBytes(64));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  return new Promise((resolve) => {
    let done = false, exchanging = false;
    // (closes its own server only: a new login within the 0.5 s had its server closed by the old one's timer, found by the
    // tests 0.2.19)
    let mine = null;
    const finish = (r) => { if (done) return; done = true; cancelLogin = null; clearTimeout(timer); setTimeout(() => { if (server === mine) stopServer(); }, 500); resolve(r); };
    const timer = setTimeout(() => finish({ error: 'The login took too long. Try again.' }), 5 * 60 * 1000);
    cancelLogin = () => finish({ cancelled: true });
    server = http.createServer(async (req, res) => {
      res.setHeader('Connection', 'close');
      if (done || exchanging) { res.writeHead(409); res.end(); return; }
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
      exchanging = true;
      try {
        await tokenRequest({ grant_type: 'authorization_code', client_id: use, code, redirect_uri: REDIRECT, code_verifier: verifier }, () => !done);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(page('Logged in to Spotify', 'You can close this tab and go back to the game.'));
        finish({ ok: true });
      } catch (e) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        if (done) { res.end(page('Login ended', 'Close this tab and return to the game.')); return; }
        res.end(page('Not logged in', 'Spotify refused the login. Close this tab and try again from the game.'));
        log('spotify: token exchange failed:', e.message);
        finish({ error: `Spotify refused the login: ${e.message}` });
      }
    });
    mine = server;
    server.on('error', (e) => finish({ error: `Port ${PORT} is busy (${e.code}). Close what uses it and try again.` }));
    server.listen(PORT, '127.0.0.1', () => {
      if (done) return;
      const q = new URLSearchParams({ client_id: use, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPES,
        code_challenge_method: 'S256', code_challenge: challenge, state });
      shell.openExternal(`https://accounts.spotify.com/authorize?${q}`).catch(() => finish({ error: 'Couldn’t open the login page in your browser.' }));
    });
  });
}
function logout() {
  cancelSignIn();
  loadAuth();
  auth = { clientId: auth.clientId };
  ctxNames.clear();
  likedCache = { uri: null, value: null, at: 0 };
  saveAuth();
}

/*
 * A new access token (every hour): one request for everyone asking at that moment (the panel, the song watch, a key). Each
 * answer brings a new refresh token; several refreshes at once with the same old one could get the login refused.
 */
let refreshing = null;
function refreshToken() {
  if (!refreshing) {
    const r = auth.refresh;
    refreshing = tokenRequest({ grant_type: 'refresh_token', refresh_token: r }).catch((e) => { throw Object.assign(e, { refresh: r }); }).finally(() => { refreshing = null; });
  }
  return refreshing;
}

/* -------------------------------------------------------------- player */
async function api(method, p, retry = true, body = null) {
  loadAuth();
  // (a login made with the client's former built-in app (no Client ID saved): logged out, the panel asks for your own)
  if (!auth.refresh || !auth.clientId) return { loggedOut: true };
  const key = reqKey(method, p);
  const lim = limited(key);
  if (lim) return lim;
  if (!auth.access || Date.now() > (auth.expires || 0) - 60000) {
    try { await refreshToken(); } catch (e) {
      if (e.code === 'gone') return auth.refresh && retry ? api(method, p, false, body) : { loggedOut: true };
      if (e.code === 'invalid_grant' && e.refresh !== auth.refresh && retry) return api(method, p, false, body); // (an old login's answer, a new one is there)
      if (e.code === 'invalid_grant') { log('spotify: the login was refused (invalid_grant): logged out'); logout(); return { loggedOut: true }; }
      const msg = timedOut(e) ? 'Spotify didn’t answer. Check your connection.' : e.message;
      logErr('token', timedOut(e) ? 'no answer in 15 s' : e.message);
      return { error: msg };
    }
  }
  const session = auth;
  const headers = { Authorization: `Bearer ${auth.access}` };
  if (body) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`https://api.spotify.com/v1${p}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(API_WAIT) });
  } catch (e) {
    const where = `${method} ${p.split('?')[0]}`;
    if (timedOut(e)) { logErr(where, 'no answer in 10 s'); return { error: 'Spotify didn’t answer. Check your connection.' }; }
    logErr(where, (e && e.cause && e.cause.code) || (e && e.message) || 'failed');
    return { error: 'No connection to Spotify.' };
  }
  if (session !== auth) return { loggedOut: true };
  if (res.status === 401 && retry) { auth.access = null; return api(method, p, false, body); }
  if (res.status === 204 || res.status === 202) return { ok: true, empty: true };
  const json = await res.json().catch(() => null);
  if (session !== auth) return { loggedOut: true };
  if (res.status === 429) {
    const secs = Math.max(1, +res.headers.get('retry-after') || 2);
    const quota = !!(json && json.error && json.error.reason === 'QUOTA_EXCEEDED');
    // (which request, and which of Spotify's two limits: the line said neither, so the cause of his 49000 s stayed open)
    logErr('rate limit', `${key}: ${quota ? 'the quota is used up, ' : ''}retry after ${secs} s`);
    if (quota || secs >= 60) { blockedAt.set(key, Date.now() + secs * 1000); saveAuth(); } else blockedUntil = Date.now() + secs * 1000;
    return limited(key);
  }
  if (!res.ok) {
    const e = json && json.error;
    const reason = e && e.reason;
    const msg = reason === 'PREMIUM_REQUIRED' ? 'This needs Spotify Premium.'
      : reason === 'NO_ACTIVE_DEVICE' || res.status === 404 ? 'No active Spotify device: start playing in the Spotify app first.'
        : (e && e.message) || `Spotify error ${res.status}`;
    if (res.status !== 404 && reason !== 'NO_ACTIVE_DEVICE') logErr(`${method} ${p.split('?')[0]}`, `${res.status} ${msg}`);
    if (res.status === 403 && method !== 'GET' && p.startsWith('/me/player') && (reason === 'RESTRICTION_VIOLATED' || /restriction violated/i.test(msg))) {
      const action = p.split('?')[0].split('/').pop();
      const error = action === 'next' || action === 'previous' ? 'Skipping is unavailable right now. Try choosing a playlist.'
        : action === 'play' ? 'Can’t start playback. Choose a playlist or start a song in Spotify.' : 'This control is unavailable right now.';
      return { error, status: res.status };
    }
    return { error: msg, status: res.status };
  }
  return { ok: true, data: json };
}

// (full = the panel's: with the playlist's name and the heart. The song watch and the keys only show a note (title, artist,
// cover): asked without, 0.3.1; the watch alone sent 4 heart requests a minute around the clock)
async function playerState(full = true) {
  const r = await api('GET', '/me/player?additional_types=episode');
  if (r.loggedOut) return { loggedIn: false, clientId: loadAuth().clientId || '' };
  // (Spotify refuses accounts an app's owner didn't add (and, since Feb 2026, apps of owners without Premium): logged out
  // again with a note, so the panel offers the login and the Client ID field, 0.2.25)
  if (r.status === 403 && !/premium/i.test(r.error || '')) {
    log('spotify: account refused by the app (403):', r.error);
    logout();
    return { loggedIn: false, clientId: auth.clientId || '',
      refused: 'Spotify refused this account for this app. Log in with the account that made the app (it needs Premium), or add this one under User Management in the app’s settings.' };
  }
  if (r.error) return { loggedIn: true, error: r.error, retryAfter: r.retryAfter };
  return playerInfo(r.data, full);
}
async function playerInfo(d, full) {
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
    context: full ? await contextOf(d.context, it) : null,
    uri: it.uri || null, liked: full ? await likedOf(it.uri) : null, canLike: likeable(it.uri),
  };
}
/*
 * The heart (0.2.20, his wish): is the song in your Liked Songs. Spotify's library endpoints since its February 2026 API
 * change (PUT / DELETE /me/library, GET /me/library/contains, by URI). Asked
 * once per song and again every 15 s (liked in the Spotify app meanwhile); null = unknown (older login, local file).
 */
const likeable = (uri) => typeof uri === 'string' && /^spotify:(track|episode):[A-Za-z0-9]{10,40}$/.test(uri);
let likedCache = { uri: null, value: null, at: 0 };
async function likedOf(uri) {
  if (!likeable(uri) || !hasScope('user-library-read')) return null;
  if (likedCache.uri === uri && Date.now() - likedCache.at < 15000) return likedCache.value;
  const before = likedCache;
  const r = await api('GET', `/me/library/contains?uris=${encodeURIComponent(uri)}`);
  if (r.loggedOut) return null;
  // A click can finish while a previous library read is on the wire.
  if (before !== likedCache && likedCache.uri === uri) return likedCache.value;
  const v = r.ok && Array.isArray(r.data) ? !!r.data[0] : (likedCache.uri === uri ? likedCache.value : null);
  if (before === likedCache) likedCache = { uri, value: v, at: Date.now() };
  return v;
}
/** Into / out of your Liked Songs: { ok, liked } or { needLogin } (a login from before 0.2.20) or { error }. */
async function like(v) {
  const uri = v && v.uri, on = !!(v && v.on);
  if (!likeable(uri)) return { error: 'This can’t be added to Liked Songs.' };
  loadAuth();
  if (!auth.refresh) return { error: NOT_IN };
  if (!auth.scope) { try { await refreshToken(); } catch (e) { /* asked below */ } }
  if (!hasScope('user-library-modify')) return { needLogin: true };
  const r = await api(on ? 'PUT' : 'DELETE', `/me/library?uris=${encodeURIComponent(uri)}`);
  if (r.loggedOut) return { error: NOT_IN };
  if (r.status === 403 || r.status === 401) return { needLogin: true };
  if (r.error) return { error: r.error };
  likedCache = { uri, value: on, at: Date.now() };
  return { ok: true, liked: on };
}
/*
 * Where the song plays from (0.2.17, the panel's playlist row): Spotify's "context" (a playlist, an album, an artist, your
 * Liked Songs, a podcast) with its name; null = no context (a single song). Names asked once per context, kept.
 */
const ctxNames = new Map(); // context uri -> name (null: couldn't be read)
// The panel gets a fixed key. Spotify can report the collection as a playlist with an account-specific ID.
const LIKED = { type: 'collection', uri: 'liked-songs', name: 'Liked Songs' };
const likedCover = (p) => p?.images?.some((image) => image?.url?.startsWith('https://misc.scdn.co/liked-songs/'));
async function contextOf(c, it) {
  if (!c || !c.uri) return null;
  const type = String(c.type || '').toLowerCase();
  if (type === 'collection' || /:collection$/.test(c.uri) || c.uri === 'spotify:collection:tracks') return LIKED;
  if (!ctxNames.has(c.uri)) {
    ctxNames.set(c.uri, null); // (asked once, also when it fails)
    const id = c.uri.split(':').pop();
    let name = null;
    if (type === 'album' && it.album && it.album.uri === c.uri) name = it.album.name;
    else if (type === 'show' && it.show && it.show.uri === c.uri) name = it.show.name;
    else if (/^[A-Za-z0-9]{10,40}$/.test(id) && ['playlist', 'album', 'artist', 'show'].includes(type)) {
      const r = await api('GET', `/${type}s/${id}${type === 'playlist' ? '?fields=name,images' : ''}`);
      if (r.ok && r.data) name = type === 'playlist' && likedCover(r.data) ? LIKED : r.data.name || null;
    }
    ctxNames.set(c.uri, name);
  }
  const name = ctxNames.get(c.uri);
  return name === LIKED ? LIKED : { type, uri: c.uri, name };
}
/*
 * Your playlists (yours and the ones you follow): [{ uri, name, count, cover, owner }]; { needLogin } when the
 * login lacks the permission (from before 0.2.17).
 */
let lastListLog = '';
async function playlists() {
  loadAuth();
  if (!auth.refresh) return { error: NOT_IN };
  // (a login from before 0.2.17 doesn't know its permissions: a fresh token tells them; without this one Spotify gives
  // only the public playlists, the private ones were missing)
  if (!auth.scope) { try { await refreshToken(); } catch (e) { /* asked below */ } }
  if (!auth.scope || !auth.scope.split(' ').includes('playlist-read-private')) return { needLogin: true };
  const out = [];
  let total = null;
  // (every page, as many as there are (it stopped at 200 before, 0.2.25: a friend's list missed some); 100 000 = Spotify's own
  // highest offset, only a guard against a page that never ends)
  for (let off = 0; off < 100000;) {
    const r = await api('GET', `/me/playlists?limit=50&offset=${off}`);
    if (r.loggedOut) return { error: NOT_IN };
    if (r.status === 403 || r.status === 401) return { needLogin: true };
    if (r.error) return { error: r.error };
    const items = (r.data && r.data.items) || [];
    for (const p of items) {
      if (!p || !p.uri) continue;
      const imgs = (p.images || []).slice().sort((a, b) => (a.width || 0) - (b.width || 0));
      const img = imgs.find((x) => (x.width || 300) >= 60) || imgs[0];
      out.push({ uri: p.uri, name: p.name || '', count: p.tracks && p.tracks.total != null ? p.tracks.total : (p.items && p.items.total != null ? p.items.total : null),
        cover: img ? img.url : null, owner: p.owner ? p.owner.display_name || p.owner.id || '' : '' });
    }
    total = r.data && typeof r.data.total === 'number' ? r.data.total : total;
    // (the end: Spotify's own count reached, or an empty page; without a count, a page that isn't full. A page shorter than
    // asked for used to end the list whatever Spotify said it had (0.3.1, his friend: only a part of many playlists): if
    // Spotify hands out smaller pages than 50, that was the first one and nothing more)
    off += items.length;
    if (!items.length || (total != null ? off >= total : items.length < 50)) break;
  }
  // (for the log: what Spotify says it has vs what came; a friend missed her own playlists, 0.2.25)
  if (lastListLog !== `${out.length}/${total}`) { lastListLog = `${out.length}/${total}`; log(`spotify: playlists ${out.length} shown of ${total == null ? '?' : total}`); }
  // Only the count, once per list refresh. Spotify handles the whole collection, even for thousands of songs.
  if (hasScope('user-library-read')) {
    const saved = await api('GET', '/me/tracks?limit=1');
    if (saved.loggedOut) return { error: NOT_IN };
    const count = saved.data?.total;
    if (Number.isSafeInteger(count) && count >= 0) out.unshift({ ...LIKED, count, owner: '' });
  }
  return { ok: true, list: out };
}
/** A playlist (or album / artist) played from its start; no active device: this PC's Spotify first, as with the keys. */
async function playContext(uri) {
  let body;
  if (uri === LIKED.uri) {
    // Build the collection address here, never from a user ID supplied by the page.
    const me = await api('GET', '/me');
    if (me.loggedOut || me.error) return { error: me.error || NOT_IN };
    const id = me.data?.id;
    if (typeof id !== 'string' || !id || id.includes(':')) return { error: 'Couldn’t open Liked Songs.' };
    body = { context_uri: `spotify:user:${id}:collection`, offset: { position: 0 }, position_ms: 0 };
  } else {
    if (typeof uri !== 'string' || !/^spotify:(playlist|album|artist):[A-Za-z0-9]{10,40}$/.test(uri)) return { error: 'bad playlist' };
    body = { context_uri: uri };
  }
  keyAt = Date.now();
  let r = await api('PUT', '/me/player/play', true, body);
  if (noDevice(r)) {
    const w = await wakeDevice('playlist');
    if (w.error) return { error: w.error };
    r = await api('PUT', '/me/player/play', true, body);
  }
  if (r.loggedOut) return { error: NOT_IN };
  if (r.error) return { error: r.error };
  return { ok: true };
}

/*
 * Nothing active (0.2.17, his wish: Spotify open but nothing played since its start, or closed): playback moved to this
 * PC's Spotify and started there (Spotify's "transfer playback": it goes on where it last stopped). This PC's device = a
 * Computer named like this PC (else any Computer); none: the Spotify app started (minimized from its usual place, else
 * by its spotify: link) and waited for, up to 25 s. A phone is never picked by itself. -> { ok, device } or { error }.
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function launchSpotify() {
  const exe = path.join(process.env.APPDATA || '', 'Spotify', 'Spotify.exe');
  try {
    if (fs.existsSync(exe)) {
      const p = spawn(exe, ['--minimized'], { detached: true, stdio: 'ignore' });
      // (not startable: said by an event, an error box of Electron's without this)
      p.on('error', (e) => { log('spotify: the app not started:', e && e.message); shell.openExternal('spotify:').catch(() => {}); });
      p.unref();
      return 'exe';
    }
  } catch (e) { /* the link then */ }
  shell.openExternal('spotify:').catch(() => {});
  return 'link';
}
/** Is the Spotify app running on this PC? (Spotify's own list still shows a closed app for a while) */
function spotifyRunning() {
  return new Promise((res) => {
    execFile('tasklist', ['/FI', 'IMAGENAME eq Spotify.exe', '/NH'], { windowsHide: true, timeout: 4000 }, (err, out) => res(!err && /spotify\.exe/i.test(String(out))));
  });
}
// (progress('starting'): Spotify isn't running and is being started now: the key's caller shows a note meanwhile, 0.2.18)
async function wakeDevice(action = 'play', progress = () => {}) {
  const play = action === 'play'; // skips and playlists start paused
  const host = os.hostname().toLowerCase();
  const pick = (r) => {
    const ds = ((r && r.data && r.data.devices) || []).filter((d) => d.id && !d.is_restricted);
    return ds.find((d) => d.is_active) || ds.find((d) => d.type === 'Computer' && String(d.name).toLowerCase() === host)
      || ds.find((d) => d.type === 'Computer') || null;
  };
  let r = await api('GET', '/me/player/devices');
  if (r.loggedOut) return { error: NOT_IN };
  if (r.error) return { error: r.error };
  let dev = pick(r);
  // (a computer in the list but Spotify not running here: the list is behind (closed a moment ago), started anyway; a
  // phone that's really active stays the pick)
  const here = !dev || dev.type === 'Computer';
  if (here && !(await spotifyRunning())) dev = null;
  const launched = !dev;
  if (!dev) {
    const how = launchSpotify();
    log('spotify: no device, starting the app by', how);
    try { progress('starting'); } catch (e) { /* only a note */ }
    await sleep(2500); // (the old entry of a closed app would be picked at once: the new one first)
    for (let i = 0; i < 25 && !dev; i++) {
      await sleep(1000);
      r = await api('GET', '/me/player/devices');
      if (r.loggedOut || r.retryAfter) return { error: r.error || NOT_IN };
      if (r.ok) dev = pick(r);
    }
    if (!dev) return { error: 'Spotify didn’t come up. Start it, then try again.' };
  }
  // (the moving tried again for up to 10 s while Spotify says there's no such device yet: just started)
  let t = await api('PUT', '/me/player', true, { device_ids: [dev.id], play });
  for (let i = 0; i < 10 && noDevice(t); i++) {
    await sleep(1000);
    r = await api('GET', '/me/player/devices');
    if (r.loggedOut || r.retryAfter) return { error: r.error || NOT_IN };
    const d2 = r.ok ? pick(r) : null;
    if (d2) dev = d2;
    t = await api('PUT', '/me/player', true, { device_ids: [dev.id], play });
  }
  if (t.loggedOut || t.error) return { error: t.error || NOT_IN };
  // An idle app may report no player until it gets the first song. Let the playlist supply it.
  if (action === 'playlist' && !launched) return { ok: true, device: dev.name };
  return waitForPlayer(dev, play, launched ? pick : null);
}

// A successful transfer or play request can leave Spotify idle, even when the app was already open.
// For a playlist or a skip we only need the device. For Play we need the actual playing song for the note.
async function waitForPlayer(dev = null, play = true, repick = null) {
  const start = Date.now(), limit = repick ? 15000 : 5000;
  let resumed = false, why = 'no active device';
  for (let i = 1; i <= Math.ceil(limit / 400) && Date.now() - start < limit; i++) {
    await sleep(400);
    const p = await api('GET', '/me/player?additional_types=episode');
    if (p.loggedOut || p.error) return { error: p.error || NOT_IN };
    const d = p.data;
    const ours = d && (!dev || (d.device && d.device.id === dev.id));
    if (ours) {
      if (!play || (d.is_playing && d.item && d.item.name)) {
        const state = await playerInfo(d, false);
        if (dev) log(play ? 'spotify: playing on' : 'spotify: ready on', dev.type);
        keyAt = Date.now();
        return { ok: true, device: state.device, playing: !!state.playing, state };
      }
      why = d.item ? 'still paused' : 'no song';
    } else {
      why = d && d.device ? 'another device' : 'no active device';
      // Just launched: the list sometimes still held the closed app's device.
      if (repick && i % 8 === 0) {
        const list = await api('GET', '/me/player/devices');
        if (list.loggedOut || list.error) return { error: list.error || NOT_IN };
        dev = repick(list) || dev;
        const r = await api('PUT', '/me/player', true, { device_ids: [dev.id], play });
        if (r.loggedOut || (r.error && !noDevice(r))) return { error: r.error || NOT_IN };
      }
    }
    // Give the transfer time. If the app is still idle, try Play once on the selected device.
    // Don't move playback again when a song is starting (it would play the first second twice).
    const idle = ours ? !d.is_playing : !repick && !d?.device;
    if (dev && play && idle && !resumed && (i >= 8 || Date.now() - start >= 3000)) {
      resumed = true;
      const r = await api('PUT', `/me/player/play?device_id=${encodeURIComponent(dev.id)}`);
      if (r.loggedOut || r.error) return { error: r.error || NOT_IN };
    }
  }
  logErr(play ? 'play' : 'transfer', why);
  return { error: why === 'still paused' || why === 'no song'
    ? 'Playback didn’t start. Choose a playlist or start a song in Spotify.'
    : 'Spotify didn’t take over. Try again in a moment.' };
}

const ACTIONS = {
  state: () => playerState(),
  wake: () => wakeDevice(),
  playlists: () => playlists(),
  playContext: (uri) => playContext(uri),
  like: (v) => like(v),
  play: () => api('PUT', '/me/player/play'),
  pause: () => api('PUT', '/me/player/pause'),
  next: () => api('POST', '/me/player/next'),
  prev: () => api('POST', '/me/player/previous'),
  shuffle: (v) => api('PUT', `/me/player/shuffle?state=${v ? 'true' : 'false'}`),
  repeat: (v) => api('PUT', `/me/player/repeat?state=${['off', 'context', 'track'].includes(v) ? v : 'off'}`),
  volume: (v) => api('PUT', `/me/player/volume?volume_percent=${Math.max(0, Math.min(100, Math.round(+v || 0)))}`),
  seek: (v) => api('PUT', `/me/player/seek?position_ms=${Math.max(0, Math.round(+v || 0))}`),
  login: (v) => login(v),
  check: async (v) => { const r = await idCheck(v); return r.error ? r : { ok: true }; },
  cancel: () => { cancelSignIn(); return { ok: true }; },
  logout: () => { logout(); return { ok: true }; },
  // the cover as a data: URL (when the page can't load Spotify's picture itself)
  cover: async (url) => {
    // (playlists' pictures also come from *.spotifycdn.com, 0.2.17)
    if (typeof url !== 'string' || !/^https:\/\/([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)\//i.test(url)) return { error: 'bad url' };
    const res = await fetch(url, { signal: AbortSignal.timeout(API_WAIT) });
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
/*
 * The song after a key (Spotify reports it a moment later, after moving playback longer): asked every 0.4 s until there
 * is a song (and, after a skip, another one than before), at most `ms`. (0.2.17: a key that woke Spotify said "Playing"
 * without the song: asked once after 0.6 s)
 */
async function songAfter(oldId = null, ms = 4000) {
  const until = Date.now() + ms;
  let st = null;
  do {
    await sleep(400);
    st = await playerState(false);
    if (!st.loggedIn || st.error) return st;
    if (st.title && (!oldId || st.id !== oldId)) return st;
  } while (Date.now() < until);
  return st;
}
// (Spotify's answer "no active device": also right after Spotify was closed, while its state still showed the old device)
const noDevice = (r) => !!(r && r.error && (r.status === 404 || /No active Spotify device/.test(r.error)));
async function hotkey(action, progress = () => {}) {
  keyAt = Date.now(); // (the song change this key makes isn't "autoplay": watch() stays quiet)
  try {
    if (action === 'toggle') {
      const st = await playerState(false);
      if (!st.loggedIn) return { error: NOT_IN };
      if (st.error) return { error: st.error };
      // (nothing active: this PC's Spotify plays, started first if it isn't running)
      if (!st.active) return await wakeDevice('play', progress);
      const r = await (st.playing ? ACTIONS.pause() : ACTIONS.play());
      if (r.loggedOut) return { error: NOT_IN };
      // (the state still showed a device that's gone (Spotify closed a moment ago): playing = this PC's Spotify as above;
      // pausing = nothing plays anyway)
      if (noDevice(r)) {
        if (st.playing) return { ok: true, playing: false, state: { ...st, playing: false } };
        return await wakeDevice('play', progress);
      }
      if (r.error) return { error: r.error };
      if (!st.playing) return await waitForPlayer();
      return { ok: true, playing: false, state: { ...st, playing: false } };
    }
    if (action !== 'prev' && action !== 'next') return { error: 'unknown action' };
    const before = await playerState(false);
    if (!before.loggedIn) return { error: NOT_IN };
    // (nothing active: this PC's Spotify first, as with the play key, then the skip; 0.2.17, his wish)
    let oldId = before.title ? before.id : null;
    // (woken paused (0.2.17, his find: the old song played for a second before the skip); played after the skip)
    let woke = false;
    if (!before.error && !before.active) {
      woke = true;
      const w = await wakeDevice('skip', progress);
      if (w.error) return { error: w.error };
      oldId = w.state.id || null;
    }
    let r = await ACTIONS[action]();
    if (r.loggedOut) return { error: NOT_IN };
    // (no device after all (Spotify closed a moment ago, its state still showed it): this PC's Spotify, then the key again)
    if (noDevice(r)) {
      woke = true;
      const w = await wakeDevice('skip', progress);
      if (w.error) return { error: w.error };
      oldId = w.state.id || null;
      r = await ACTIONS[action]();
      if (r.loggedOut) return { error: NOT_IN };
    }
    if (r.error) return { error: r.error };
    keyAt = Date.now();
    // (Spotify needs a moment before it reports the new song; "back" at a song's start can stay on it: then 1.5 s)
    const st = await songAfter(oldId, oldId && action === 'prev' ? 1500 : 4000);
    if (!st.loggedIn || st.error) return { error: st.error || NOT_IN };
    if (woke && !st.playing) {
      const p = await ACTIONS.play();
      if (p.loggedOut || p.error) return { error: p.error || NOT_IN };
      return await waitForPlayer();
    }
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
// (wanted(): does any window show the note at all? Spotify or its "Next song note" switched off: no request, looked again
// every 30 s; it asked every 5 s around the clock before, for a note nobody got, 0.3.1)
function watch(onSong, wanted = () => true) {
  let known = null;
  let atEnd = 0; // (asks made right after the song's expected end that still saw the old song)
  const tick = async () => {
    let wait = 5000;
    try {
      loadAuth();
      if (!auth.refresh || !wanted()) { known = null; wait = 30000; } else {
        const st = await playerState(false);
        // (Spotify says wait: api() sends nothing until then; looked at again at least every hour, a timer of more than 24
        // days would fire at once)
        if (!st.loggedIn) { known = null; wait = 30000; } else if (st.retryAfter) wait = Math.min(3600000, Math.max(5000, st.retryAfter * 1000));
        else if (st.error) wait = 15000;
        else if (st.id) {
          if (known && st.id !== known && st.playing && Date.now() - keyAt > 5000) onSong(st);
          const same = st.id === known;
          known = st.id;
          // (the next song noticed right when it starts, not up to 5 s later (0.2.12, his find): asked again just after
          // the playing song's end; Spotify switches a moment late, so then every 0.7 s a few times)
          const left = st.playing && st.duration > 0 ? st.duration - st.progress : Infinity;
          // (still the old song after those: no second round for it, 0.3.1; a song shown as playing at its end for good
          // (its device gone) was asked for 6 times every 4 s without an end)
          if (atEnd && same && atEnd < 6) { atEnd++; wait = 700; }
          else if (left < 5300 && !(atEnd && same)) { atEnd = 1; wait = Math.max(250, left + 250); }
          else if (!(same && left < 5300)) atEnd = 0;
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

// The replay window can control the existing session. Account setup and changes stay in the game.
const REPLAY_ACTIONS = new Set(['state', 'wake', 'playlists', 'playContext', 'like', 'play', 'pause', 'next', 'prev', 'shuffle', 'repeat', 'volume', 'seek', 'cover']);
async function replayAction(action, value) {
  if (!REPLAY_ACTIONS.has(action)) return { error: 'Not available in replays' };
  try {
    const r = await ACTIONS[action](value);
    if (r && r.loggedIn === false) return { loggedIn: false };
    if (r && r.needLogin) return { error: 'Log in again from F9 in the game window.' };
    return r;
  } catch (e) { return { error: (e && e.message) || 'failed' }; }
}

module.exports = { register, hotkey, watch, replayAction };
