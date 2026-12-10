'use strict';

/**
 * The replay window (0.3.1, stage 2 of notes/replay.md): plays one recorded battle in the game, without a server and without a login.
 *
 * Sealed, so nothing of a replay can reach the game's server or an account:
 * - a storage of its own (STORE), emptied each time, never logged in; its page script is replay-page.js, not the client's (src/page)
 * - of the network only GETs of the game's page and its static files, without cookies; the server's config is answered here, everything else refused; every
 *   real WebSocket is refused (the page has a made-up one anyway)
 * - main.js fromGame() says no to it: none of the client's messages (logins, settings, clipboard ...) work from here. Its own two are heard on this window alone
 *
 * It runs the game version the battle was recorded with (meta.script): old scripts stay on the game's static server for a while. Gone there = can't be played.
 */

const { BrowserWindow, session } = require('electron');
const os = require('os');
const path = require('path');
const replays = require('./replays');
const { tape, maxPeople } = require('./replay-tape');

const STORE = 'persist:tkreplay'; // (kept on the disk for the game's files alone: each replay would load them again)
const STATIC = 's.eu.tankionline.com', CONFIG = 'replay.tankionline.com';
const SCRIPT = /^main\.[0-9a-f]{6,20}\.js$/;
const URL_ = `https://tankionline.com/play/?server=1&config-template=https://${CONFIG}/config.xml&skipEntranceAnyKey=true&locale=en`;
const XML = `<?xml version="1.0"?><cfg><status>normal</status><server address="${CONFIG}" wsProtocol="WSS"><webSocketPorts><port>443</port></webSocketPorts></server></cfg>`;

/** What a request of the replay window gets: 'config' (answered here), 'script' (the recorded version's), 'get' (from the game's servers) or null (refused). */
function allowed(method, url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' || method !== 'GET' || u.port || u.username || u.password) return null;
  if (u.hostname === CONFIG) return u.pathname === '/config.xml' ? 'config' : null;
  if (u.hostname === STATIC) return /\/static\/js\/main\.[^/]+\.js$/.test(u.pathname) ? 'script' : 'get';
  return u.hostname === 'tankionline.com' && /^\/play(\/|$)/.test(u.pathname) ? (/\/static\/js\/main\.[^/]+\.js$/.test(u.pathname) ? 'script' : 'get') : null;
}

let flying = { pace: 1, smooth: false }; // (how he flies as the spectator: the same in the next replay, until the client is closed)
let see = {}; // (the bars' settings of a replay, replay-page.js SEE: kept the same way; each a pair of switches)
let win = null, job = null; // job = { script, tape, game, log, code (promise) }
let sealed = null;
const ANY = { 'access-control-allow-origin': '*' };

/** The game's page, asked for ahead (it takes ~1 s to answer) and used for PAGE_FOR: the game's files in it are there longer than that. */
const PAGE_FOR = 20 * 60e3;
let page = null; // { at, got: promise of { body, type } or null }
function prepare() {
  if (page && Date.now() - page.at < PAGE_FOR) return;
  const mine = page = { at: Date.now(), got: null };
  mine.got = (async () => {
    const r = await seal().fetch(URL_, { bypassCustomProtocolHandlers: true, credentials: 'omit' });
    const body = r.ok ? await r.text() : '';
    if (!body) throw new Error(`HTTP ${r.status}`);
    return { body, type: r.headers.get('content-type') || 'text/html; charset=utf-8' };
  })().catch(() => { if (page === mine) page = null; return null; }); // (asked for as always then)
}

/** The session with its locks (once). */
function seal() {
  if (sealed) return sealed;
  const ses = session.fromPartition(STORE);
  const refused = new Set();
  ses.protocol.handle('https', async (req) => {
    const what = allowed(req.method, req.url);
    if (!what || !job) {
      const k = `${req.method} ${String(req.url).slice(0, 60)}`;
      if (job && !refused.has(k)) { refused.add(k); job.log('replay window: refused', k); }
      return new Response('', { status: 403, headers: ANY });
    }
    if (what === 'config') return new Response(XML, { headers: { ...ANY, 'content-type': 'text/xml' } });
    if (what === 'script') {
      try { return new Response(await job.code, { headers: { ...ANY, 'content-type': 'application/javascript; charset=utf-8' } }); } catch { return new Response('', { status: 404, headers: ANY }); }
    }
    const had = req.url === URL_ && page ? await page.got : null;
    if (had) return new Response(had.body, { headers: { ...ANY, 'content-type': had.type } });
    const r = await ses.fetch(req.url, { bypassCustomProtocolHandlers: true, credentials: 'omit' });
    const h = new Headers(r.headers);
    h.set('access-control-allow-origin', '*');
    for (const k of ['content-encoding', 'content-length', 'set-cookie']) h.delete(k);
    return new Response(r.body, { status: r.status, headers: h });
  });
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(https|blob|data|devtools):/.test(d.url) }));
  // (the screen stays on while a replay plays; the mouse is held while the spectator looks around; fullscreen is the window's own, F11)
  const may = (p) => p === 'screen-wake-lock' || p === 'pointerLock';
  ses.setPermissionRequestHandler((_wc, p, cb) => cb(may(p)));
  ses.setPermissionCheckHandler((_wc, p) => may(p));
  ses.on('will-download', (e) => e.preventDefault());
  sealed = ses;
  return ses;
}

const NOTE = (text) => `data:text/html;charset=utf-8,${encodeURIComponent(`<body style="background:radial-gradient(60vmax at 10% 0,rgba(38,132,190,.34),transparent),radial-gradient(60vmax at 95% 100%,rgba(88,220,70,.17),transparent),#001926;color:#fff;font:600 24px 'Segoe UI',sans-serif;display:grid;place-items:center;height:100vh;margin:0">${text}</body>`)}`;

/** The client's features that have no place in a replay: it isn't recorded itself, no history, music, accounts, nothing to press on the results. */
const NOT_HERE = { replays: false, matchHistory: false, spotify: false, accounts: false, battlePresetsOn: false, endCamera: false, endShot: false, muteAway: false, flashAway: false };
/**
 * Opens a replay file's bytes. o = { bytes, from (the window it was asked in), icon, game (the game's settings for it), log,
 * script(name) -> promise of the patched script's text, client (for the player's HUD: { code: the client's page script, settings, version, font(name) }, or
 * null) }. -> '' or why not (shown to the player).
 */
async function open(o) {
  let r, t, list;
  try { r = replays.read(o.bytes); list = replays.records(r.raw, r.cut); t = tape(list, r.meta); } catch (err) {
    o.log('replay window: not a file it can play:', String((err && err.message) || err));
    return err && err.message === 'another version' ? 'This replay is from another version of the client' : 'This replay file is damaged';
  }
  const name = String(r.meta.script || '');
  if (!SCRIPT.test(name)) return 'This replay can\'t be played';
  if (win && !win.isDestroyed()) win.destroy();
  const ses = seal();
  prepare();
  const code = o.script(name);
  job = { tape: t, game: o.game || {}, log: o.log, code };
  o.log('replay window:', t.rail.says);
  if (t.trim) o.log('replay window:', t.trim);
  const mine = job;
  code.catch(() => {}); // (heard below)
  try { await ses.clearStorageData(); } catch { /* as it is */ }
  if (job !== mine) return ''; // (another one was asked for meanwhile)

  const fb = o.from && !o.from.isDestroyed() ? o.from.getBounds() : { x: 0, y: 0, width: 1280, height: 800 };
  const w = Math.max(800, Math.round(fb.width * 0.85)), h = Math.max(500, Math.round(fb.height * 0.85));
  const e = r.meta.entry && typeof r.meta.entry === 'object' ? r.meta.entry : {};
  // (the loading screen's: which battle)
  const text = (x) => (typeof x === 'string' ? x.trim().slice(0, 40) : ''), start = [e.start, r.meta.start].find((x) => Number.isFinite(x) && x > 0);
  const id = (/^([0-9a-f]{8,16})-/.exec(String(r.meta.key)) || [])[1];
  const people = e.mode && e.mode !== 'DM' && e.teamMode !== false ? maxPeople(list, text(e.map)) : 0, type = e.formatId === 'NO_FORMAT' ? '' : text(e.formatName);
  const about = { map: text(e.map), mode: { AS: 'ASL', RUGBY: 'RGB', TUTORIAL: '', HOLIDAY: '' }[e.mode] ?? text(e.mode), size: people ? `${people}v${people}` : '',
    type: e.mm ? 'Matchmaking' : type === 'PRO battles' ? 'PRO battle' : type, at: start || 0,
    link: id ? `#/battle=${id}` : '' };
  win = new BrowserWindow({
    width: w, height: h, x: Math.round(fb.x + (fb.width - w) / 2), y: Math.round(fb.y + (fb.height - h) / 2),
    title: `Replay${about.map ? ` – ${about.map}` : ''}`, backgroundColor: '#001926', autoHideMenuBar: true, ...(o.icon ? { icon: o.icon } : {}),
    // (no contextIsolation: the page script takes the game's WebSocket and clock over)
    webPreferences: { preload: path.join(__dirname, 'replay-page.js'), partition: STORE, sandbox: true, contextIsolation: false, nodeIntegration: false, backgroundThrottling: false },
  });
  const me = win, wc = win.webContents;
  let loads = 0, esc = false, plays = false, asked = 0; // (esc: it's the page's: one of the bar's menus is open, the mouse turns the view; asked: when the first Esc was pressed)
  const stop = (text, why) => { plays = false; o.log('replay window:', why || text); if (!me.isDestroyed()) wc.loadURL(NOTE(text)).catch(() => {}); };
  wc.setAudioMuted(true); // (until it plays: a later round is run up to first)
  const cl = o.client;
  wc.ipc.on('tk:rp-tape', (ev) => { ev.returnValue = { about, flying, see, ram: { all: os.totalmem(), free: os.freemem() }, tape: mine.tape, game: mine.game, client: cl ? { code: cl.code, settings: { ...cl.settings, ...NOT_HERE }, version: cl.version } : null }; });
  wc.ipc.handle('tk:rp-font', (_ev, name) => (cl && cl.font && typeof name === 'string' ? cl.font(name) : null));
  wc.ipc.on('tk:rp-say', (_ev, what, text) => {
    if (what === 'esc') { esc = text === 'on'; return; }
    if (what === 'playing') plays = true;
    if (what === 'stuck') plays = false;
    if (what === 'flying') { const [pace, smooth] = String(text).split(' '); flying = { pace: Number(pace) || 1, smooth: smooth === 'true' }; return; }
    if (what === 'see') { try { const o = JSON.parse(String(text)); see = Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => /^[a-zA-Z]{1,12}$/.test(k) && Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'boolean')).slice(0, 8)); } catch { /* as it was */ } return; }
    if (what === 'sound') { wc.setAudioMuted(text !== 'on'); return; } // (off: paused, jumping, slow)
    o.log(`replay window: ${String(what).slice(0, 20)} ${String(text).slice(0, 600)}`.trim());
  });
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (ev) => ev.preventDefault());
  // (rank and XP at the top left: nobody is logged in here, it would say Recruit 0 / 0)
  wc.on('dom-ready', () => { wc.insertCSS('.UserInfoContainerStyle-userTitleContainer { display: none !important; }').catch(() => {}); });
  me.on('page-title-updated', (ev) => ev.preventDefault()); // (the game's would be "Tanki Online": Medal takes that for the game)
  // (the game loads itself again after an error it can't get over: not in a replay)
  wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument && d.url.startsWith('https:') && ++loads > 1) setImmediate(() => stop('This replay can\'t be played', 'the game wanted to start again')); });
  wc.on('did-fail-load', (_ev, n, text, _url, main) => { if (main && n !== -3) stop('Can\'t reach Tanki Online', `not loaded: ${text}`); });
  wc.on('render-process-gone', (_ev, d) => { if (d.reason !== 'clean-exit') stop('The replay stopped', `page process gone: ${d.reason}`); });
  wc.on('before-input-event', (ev, i) => {
    if (i.type !== 'keyDown') return;
    if (i.key === 'Escape' && esc) { asked = 0; return; }
    if (i.key === 'Escape') {
      // (while it plays: the first one goes to the page, which says so at the top; the second within 3 s (ESC_MS there) closes. Loading, or a text instead of it: at once)
      if (plays && !i.isAutoRepeat && !(Date.now() - asked < 3200)) { asked = Date.now(); return; }
      ev.preventDefault();
      if (!i.isAutoRepeat) me.close();
    }
    else if (i.key === 'F11') { ev.preventDefault(); if (!i.isAutoRepeat) me.setFullScreen(!me.isFullScreen()); }
    else if (i.key === 'F12') { ev.preventDefault(); if (!i.isAutoRepeat) wc.toggleDevTools(); }
    else if (i.key === 'F5' || (i.control && 'rR'.includes(i.key))) ev.preventDefault(); // (Ctrl + W is the page's: the spectator flies up and on. There's no menu that would close the window)
  });
  me.on('closed', () => { if (win === me) { win = null; job = null; } });
  o.log(`replay window: ${name}, ${Math.round(t.end / 1000)} s from ${Math.round(t.from / 1000)} s, ${t.ms.length} steps, ${t.camMs.length} cameras`);
  wc.loadURL(URL_).catch(() => {}); // (a failed one: did-fail-load)
  code.catch((err) => stop(err && err.gone ? 'This replay is from an older version of the game' : 'This replay can\'t be played', `game script ${name}: ${String((err && err.message) || err)}`));
  return '';
}

module.exports = {
  open, allowed, prepare, SCRIPT,
  /** Is this the replay window (a BrowserWindow / its webContents)? */
  is: (x) => !!win && !win.isDestroyed() && (x === win || x === win.webContents),
  close: () => { if (win && !win.isDestroyed()) win.close(); },
};
