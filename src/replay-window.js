'use strict';

/**
 * The replay window (0.3.1, stage 2 of notes/replay.md): plays one recorded battle in the game, without a server and without a login.
 *
 * Sealed, so nothing of a replay can reach the game's server or an account:
 * - a storage of its own (STORE), emptied each time, never logged in; its page script is replay-page.js, not the client's (src/page)
 * - of the network only GETs of the game's page and its static files, without cookies; the server's config is answered here, everything else refused; every
 *   real WebSocket is refused (the page has a made-up one anyway)
 * - main.js fromGame() says no to it. Its own messages are heard on this window alone. Player actions take a roster index, never arbitrary clipboard text or links.
 *
 * It runs the game version the battle was recorded with (meta.script): old scripts stay on the game's static server for a while. Gone there = can't be played.
 */

const { app, BrowserWindow, session } = require('electron');
const os = require('os');
const path = require('path');
const replays = require('./replays');
const disk = require('./disk');
const { loadReplay } = require('./replay-load');
const { moments } = require('./replay-events');
const video = require('./replay-video');

const STORE = 'persist:tkreplay'; // (kept on the disk for the game's files alone: each replay would load them again)
const STATIC = 's.eu.tankionline.com', CONFIG = 'replay.tankionline.com';
const { SCRIPT } = require('./replay-script');
const URL_ = `https://tankionline.com/play/?server=1&config-template=https://${CONFIG}/config.xml&skipEntranceAnyKey=true&locale=en`;
const XML = `<?xml version="1.0"?><cfg><status>normal</status><server address="${CONFIG}" wsProtocol="WSS"><webSocketPorts><port>443</port></webSocketPorts></server></cfg>`;

const SHELF = `https://${CONFIG}/replays`; // (the manager without a replay: a page of our own, answered here)
/**
 * What a request of the replay window gets: 'config' (answered here), 'shelf' (the manager's page without a replay, answered here), 'script' (the recorded
 * version's), 'get' (from the game's servers), 'pic' (a map's picture for the manager's cards: pic(url) says it's one) or null (refused).
 */
function allowed(method, url, pic = () => false) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' || method !== 'GET' || u.port || u.username || u.password) return null;
  if (u.hostname === CONFIG) return u.pathname === '/config.xml' ? 'config' : u.pathname === '/replays' && !u.search ? 'shelf' : null;
  const game = u.hostname === STATIC || (u.hostname === 'tankionline.com' && /^\/play(\/|$)/.test(u.pathname)), script = game && /\/static\/js\/main\.[^/]+\.js$/.test(u.pathname);
  // (a map's picture: never the game's script or page, whatever pic() says; the game's script is the recorded version's)
  if (!script && !/\.(js|html?)$/i.test(u.pathname) && !(u.hostname === 'tankionline.com' && /^\/play\/?$/.test(u.pathname)) && /\.(webp|png|jpe?g)$/i.test(u.pathname) && pic(url)) return 'pic';
  return script ? 'script' : game ? 'get' : null;
}

/*
 * The replay's switches, the same in the next replay and after a restart (his words 2026-12-10: "the state of the replay's switches can be kept"; before: until the client
 * closed): userData/replay-view.json. Only what each one may be is taken, from the page and from the file alike.
 */
let flying = { pace: 1, smooth: false }; // (how he flies as the spectator)
let see = {}; // Replay display settings shared by playback and MP4 export.
let marks = {}; // (which highlights are on the timeline, replay-page.js MARK_ON)
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const SWITCH = {
  flying: (o) => ({ pace: Number.isFinite(Number(o && o.pace)) && Number(o.pace) >= 0.01 && Number(o.pace) <= 10 ? Number(o.pace) : 1, smooth: !!(o && o.smooth === true) }),
  see(o) {
    const result = {};
    if (!isObj(o)) return result;
    for (const k of ['hp', 'gun', 'far', 'hide', 'info', 'radar']) {
      const v = o[k];
      if (k === 'radar' && typeof v === 'boolean') result.radar = v;
      // Older versions saved two radar switches. Keep it on if either was on.
      if (Array.isArray(v) && v.length === 2 && v.every(x => typeof x === 'boolean')) {
        result[k] = k === 'radar' ? v.some(Boolean) : v.slice();
      }
    }
    return result;
  },
  marks: (o) => Object.fromEntries(Object.entries(isObj(o) ? o : {}).filter(([k, v]) => /^[a-z]{1,8}$/.test(k) && typeof v === 'boolean').slice(0, 12)),
  // (the manager, stage 6: its panel open, the group shown, the playback menu's three switches)
  shelf: (o) => ({ open: !!(o && o.open === true), group: ['all', 'fav', 'friends'].includes(o && o.group) ? o.group : 'all', auto: !!(o && o.auto === true), repeat: !!(o && o.repeat === true), shuffle: !!(o && o.shuffle === true), showLeft: !(o && o.showLeft === false), showZero: !(o && o.showZero === false), showOther: o?.showOther !== false }),
};
let shelfSet = SWITCH.shelf({}), volume = 100, editing = false, spotifyOpen = false;
/*
 * From one replay to the next in this window (the manager, Autoplay), not kept on the disk: the replay's speed, the library search and battle type, the
 * replays Shuffle has played (none twice until all were), where the list was scrolled to.
 */
const CARRY = (o) => ({ speed: Number.isFinite(Number(o && o.speed)) && Number(o.speed) >= 0.1 && Number(o.speed) <= 2 ? Number(o.speed) : 1, search: typeof (o && o.search) === 'string' ? o.search.slice(0, 40) : '',
  category: typeof o?.category === 'string' ? o.category.slice(0, 40) : '',
  played: Array.isArray(o && o.played) ? o.played.filter((x) => replays.NAME.test(String(x))).slice(0, 2000) : [], scroll: Number.isFinite(Number(o && o.scroll)) ? Math.max(0, Math.min(1e6, Number(o.scroll))) : 0 });
let carry = CARRY({});
const viewFile = () => path.join(app.getPath('userData'), 'replay-view.json');
let viewRead = false, viewTimer = null;
let exportOptions = video.settings();
function readView() {
  if (viewRead) return;
  viewRead = true;
  const d = disk.read(viewFile(), isObj) || {};
  exportOptions = video.settings(d.exportOptions);
  // (a file from before 2026-12-10's change: the page wrote every highlight switch, the ones as they were at first too, and those were taken for his choice when that changed (kills / deaths
  // off at first). Kept from it: only what differed from how it was at first then. Since then the page says only what differs)
  if (isObj(d.marks) && Object.keys(MARKS_THEN).every((k) => k in d.marks)) d.marks = Object.fromEntries(Object.entries(d.marks).filter(([k, v]) => MARKS_THEN[k] !== v));
  flying = SWITCH.flying(d.flying); see = SWITCH.see(d.see); marks = SWITCH.marks(d.marks); shelfSet = SWITCH.shelf(d.shelf);
  volume = Number.isInteger(d.volume) && d.volume >= 0 && d.volume <= 100 ? d.volume : 100;
}
const MARKS_THEN = { kills: true, deaths: true, multi: true, hits: true, home: true, flags: false, gold: true, round: true, snap: true };
/** Written a moment after the last change (the mouse wheel changes the flight speed notch by notch). */
function keepView(log) {
  clearTimeout(viewTimer);
  viewTimer = setTimeout(() => { try { disk.write(viewFile(), JSON.stringify({ flying, see, marks, shelf: shelfSet, volume, exportOptions }), { sync: false }); } catch (err) { if (log) log('replay window: switches not kept:', String((err && err.message) || err)); } }, 500);
}
let win = null, job = null; // job = { script, tape, game, log, code (promise) }; the manager without a replay: { log, shelf: true }
let ctx = null; // (what the window was opened with: log, icon, game, client, script, shelf (main.js replayShelf: the list, star, note, remove, file, check, ready); the next replay is opened with it)
let cur = null; // (what plays: { about, meta, tape, client, job, id (its file's name) }; none: { alone: true, say (a text where the replay would be) })
let loads = 0, plays = false, escOn = false, asked = 0; // (escOn: Esc is the page's: a menu, the popup or the panel open, the mouse turns the view; asked: when the first Esc was pressed)
let sealed = null, videoSession = null;
let opening = 0;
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
function seal(exporting = false) {
  if (exporting ? videoSession : sealed) return exporting ? videoSession : sealed;
  const ses = session.fromPartition(exporting ? 'tkreplay-video' : STORE);
  const refused = new Set();
  ses.protocol.handle('https', async (req) => {
    const source = exporting ? video.source() : job;
    const what = allowed(req.method, req.url, (u) => !exporting && !!(ctx && ctx.shelf && ctx.shelf.picOk(u)));
    if (what === 'shelf') return new Response(SHELF_PAGE, { headers: { ...ANY, 'content-type': 'text/html; charset=utf-8' } });
    if (what === 'pic') { try { const r = await ses.fetch(req.url, { bypassCustomProtocolHandlers: true, credentials: 'omit' }); return new Response(r.ok ? r.body : '', { status: r.status, headers: { ...ANY, 'content-type': r.headers.get('content-type') || 'image/webp' } }); } catch { return new Response('', { status: 404, headers: ANY }); } }
    if (!what || !source || source.shelf) {
      const k = `${req.method} ${String(req.url).slice(0, 60)}`;
      if (source && !refused.has(k)) { refused.add(k); source.log('replay window: refused', k); }
      return new Response('', { status: 403, headers: ANY });
    }
    if (what === 'config') return new Response(XML, { headers: { ...ANY, 'content-type': 'text/xml' } });
    if (what === 'script') {
      try { return new Response(await source.code, { headers: { ...ANY, 'content-type': 'application/javascript; charset=utf-8' } }); } catch { return new Response('', { status: 404, headers: ANY }); }
    }
    const had = req.url === URL_ && page ? await page.got : null;
    if (had) return new Response(had.body, { headers: { ...ANY, 'content-type': had.type } });
    // Both players can reuse the same public asset cache. Page storage and
    // the replay scripts stay in separate sessions, even on different builds.
    const r = await seal().fetch(req.url, { bypassCustomProtocolHandlers: true, credentials: 'omit' });
    const h = new Headers(r.headers);
    h.set('access-control-allow-origin', '*');
    for (const k of ['content-encoding', 'content-length', 'set-cookie']) h.delete(k);
    return new Response(r.body, { status: r.status, headers: h });
  });
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(https|blob|data|devtools):/.test(d.url) }));
  // (the screen stays on while a replay plays; the mouse is held while the spectator looks around; fullscreen is the window's own, F11)
  const may = (wc, p) => p === 'screen-wake-lock' || p === 'pointerLock' || (exporting && p === 'display-capture' && video.allowed(wc));
  ses.setPermissionRequestHandler((wc, p, cb) => cb(may(wc, p)));
  ses.setPermissionCheckHandler(may);
  ses.on('will-download', (e) => e.preventDefault());
  if (exporting) { ses.setDisplayMediaRequestHandler(video.capture); videoSession = ses; }
  else sealed = ses;
  return ses;
}

const NOTE = (text) => `data:text/html;charset=utf-8,${encodeURIComponent(`<body style="background:radial-gradient(60vmax at 10% 0,rgba(38,132,190,.34),transparent),radial-gradient(60vmax at 95% 100%,rgba(88,220,70,.17),transparent),#001926;color:#fff;font:600 24px 'Segoe UI',sans-serif;display:grid;place-items:center;height:100vh;margin:0">${text}</body>`)}`;

/** The client's features that have no place in a replay: it isn't recorded itself, no history, music, accounts, nothing to press on the results. */
const NOT_HERE = { replays: false, matchHistory: false, spotify: false, accounts: false, battlePresetsOn: false, endCamera: false, endShot: false, muteAway: false, flashAway: false };
/*
 * The HUD the battle was played with (his wish 2026-12-10: "the recorder can save the HUD that was used in the battle"; he can have several presets and profiles):
 * main.js writes it into a new file's first meta (hud: { custom, preset (its id), data (that preset), tab }); here it takes the place of the window's own one.
 * Older files (none): the HUD set now. A file can come from someone else: only plain values go through (numbers, true / false, short strings without
 * anything that could end a CSS rule or a tag), at most 4 deep, 300 keys each.
 */
const hudPlain = (v, d = 0) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'boolean' || v === null) return v;
  if (typeof v === 'string') return v.length <= 64 && !/[;{}<>"'`\\]/.test(v) ? v : undefined;
  if (!v || typeof v !== 'object' || Array.isArray(v) || d >= 4) return undefined;
  const out = {};
  for (const [k, x] of Object.entries(v).slice(0, 300)) { if (k === '__proto__' || k === 'constructor' || k === 'prototype' || k.length > 64) continue; const y = hudPlain(x, d + 1); if (y !== undefined) out[k] = y; }
  return out;
};
/** The settings with the recorded HUD (meta.hud) in place of the window's own; unchanged without one. */
function hudOf(meta, settings) {
  const h = meta && meta.hud;
  if (!h || typeof h !== 'object' || typeof h.custom !== 'boolean') return settings;
  // Tab choices apply even with a stock HUD. Older files inherit the
  // viewer's choices independently of whether a layout was recorded.
  const tab = replays.tabSettings(h.tab);
  if (tab) settings = { ...settings, ...tab };
  if (!h.custom) return { ...settings, custom: false };
  const id = typeof h.preset === 'string' && /^[\w-]{1,40}$/.test(h.preset) && !['__proto__', 'constructor', 'prototype'].includes(h.preset) ? h.preset : null, data = hudPlain(h.data);
  if (!id || !data) return settings;
  const presets = settings.presets && typeof settings.presets === 'object' ? settings.presets : {};
  return { ...settings, custom: true, preset: id, presets: { ...presets, [id]: data } };
}
// Old recordings already contain the match-history roster. Never forward a replay's
// arbitrary metadata to the game window, even when the file came from a friend.
function replayRoster(players) {
  const hex = v => typeof v === 'string' && /^-?[a-f0-9]{1,16}$/.test(v) && v !== '0' ? v : '';
  const list = [];
  for (const p of Array.isArray(players) ? players.slice(0, 512) : []) {
    if (typeof p?.name !== 'string' || !p.name.trim() || p.name.length > 64 || /[\x00-\x1f\x7f]/.test(p.name)) continue;
    list.push({ name: p.name.trim(), id: hex(p.id), cid: hex(p.cid) });
  }
  return list;
}

/**
 * Opens a replay file's bytes. o = { bytes, id (its file's name: the manager marks it as playing), from (the window it was asked in), icon, game (the game's
 * settings for it), log, script(name) -> promise of the patched script's text, client (for the player's HUD: { code: the client's page script, settings,
 * version, font(name) }, or null), shelf (main.js: the manager's list and the rest) }. A replay window that's open already plays it (size, place, fullscreen
 * kept: the manager, Autoplay); the window's own messages stay. -> '' or why not (shown to the player).
 */
async function open(o) {
  const request = ++opening;
  let r;
  try {
    r = await loadReplay(o.bytes, name => {
      if (request !== opening) return;
      prepare();
      o.warm?.(name);
    }, o.log);
  } catch (err) {
    if (request !== opening) return '';
    o.log('replay window: not a file it can play:', String((err && err.message) || err));
    return err && err.message === 'another version' ? 'This replay is from another version of the client' : 'This replay file is damaged';
  }
  if (request !== opening) return '';
  const name = String(r.meta.script || ''), t = r.tape;
  if (!SCRIPT.test(name)) return 'This replay can\'t be played';
  // (from the manager: a game version that's gone is said before the window lets go of what plays now)
  if (o.check) { const why = await o.check(name); if (request !== opening || !win || win.isDestroyed()) return ''; if (why) return why; }
  readView();
  const ses = seal();
  prepare();
  const code = o.script(name), previous = job;
  code.catch(() => {}); // (heard below)
  try { await ses.clearStorageData(); } catch { /* as it is */ }
  if (job !== previous || request !== opening) return ''; // (another one was asked for meanwhile)
  // Keep the current player intact until the new selection is ready.
  const mine = job = { tape: t, game: o.game || {}, log: o.log, code };
  ctx = { ...o, bytes: null }; // (not the file itself: it's read, and would stay in memory as long as the window)
  o.log('replay window:', t.rail.says);
  if (t.trim) o.log('replay window:', t.trim);
  const e = r.meta.entry && typeof r.meta.entry === 'object' ? r.meta.entry : {};
  // (the loading screen's: which battle)
  const text = (x) => (typeof x === 'string' ? x.trim().slice(0, 40) : ''), start = [e.start, r.meta.start].find((x) => Number.isFinite(x) && x > 0);
  const id = (/^([0-9a-f]{8,16})-/.exec(String(r.meta.key)) || [])[1];
  const people = r.people, type = e.formatId === 'NO_FORMAT' ? '' : text(e.formatName);
  const MODE = { AS: 'ASL', RUGBY: 'RGB', TUTORIAL: '', HOLIDAY: '' }; // (only its own words: a file's mode "constructor" would be a function, which can't be sent to the page)
  const about = { map: text(e.map), mode: (typeof e.mode === 'string' && Object.prototype.hasOwnProperty.call(MODE, e.mode) ? MODE[e.mode] : null) ?? text(e.mode), size: people ? `${people}v${people}` : '',
    type: e.mm ? 'Matchmaking' : type === 'PRO battles' ? 'PRO battle' : type, at: start || 0,
    link: id ? `#/battle=${id}` : '' };
  cur = { about, meta: r.meta, tape: t, client: o.client, job: mine, id: replays.NAME.test(String(o.id)) ? o.id : '',
    roster: o.players ? replayRoster(e.players) : [], moments: moments(t), startAt: o.startAt };
  windowFor(o, `Replay${about.map ? ` – ${about.map}` : ''}`);
  o.log(`replay window: ${name}, ${Math.round(t.end / 1000)} s from ${Math.round(t.from / 1000)} s, ${t.ms.length} steps, ${t.camMs.length} cameras`);
  go(URL_);
  code.catch((err) => { if (cur && cur.job === mine) stop(err && err.gone ? 'The game version for this replay is unavailable' : 'This replay can\'t be played', `game script ${name}: ${String((err && err.message) || err)}`); });
  return '';
}
/** The manager without a replay (the main menu's REPLAYS): the window with its panel open, "Select a replay to watch" where the replay would be. No game is loaded for it. */
function openShelf(o) {
  // (open already: to the front with its panel, what plays goes on)
  if (win && !win.isDestroyed()) {
    ctx = o; // The same window can now be opened from another account.
    if (win.isMinimized()) win.restore();
    win.focus();
    win.webContents.send('tk:rp-changed');
    win.webContents.send('tk:rp-panel');
    return '';
  }
  readView();
  seal();
  ctx = o; job = { shelf: true, log: o.log }; cur = { alone: true, say: '' };
  windowFor(o, 'Replays');
  go(SHELF);
  prepare(); // (the game's page for the first card clicked)
  return '';
}
/** Our own page loaded in it (the count of the game's loads starts again: a second one of its own = it wanted to start again). */
function go(url) {
  loads = 0; plays = false; escOn = false; editing = false; spotifyOpen = false; asked = 0;
  win.webContents.setAudioMuted(true); // (until it plays: a later round is run up to first)
  win.webContents.loadURL(url).catch(() => {}); // (a failed one: did-fail-load)
}
/** It can't go on: the text where the replay was; the manager's panel stays (a window opened without one: a plain text). */
function stop(text, why) {
  plays = false;
  if (job) job.log('replay window:', why || text);
  if (!win || win.isDestroyed()) return;
  if (ctx && ctx.shelf) { job = { shelf: true, log: job ? job.log : () => {} }; cur = { alone: true, say: text }; go(SHELF); } else win.webContents.loadURL(NOTE(text)).catch(() => {});
}
// Only UI from our bundled preload. The manager has no game or client HUD of its own.
function spotifyPanelSource(client) {
  const code = client && client.code;
  const start = code ? code.indexOf('// BEGIN shared Spotify panel') : -1;
  const end = start < 0 ? -1 : code.indexOf('// END shared Spotify panel', start);
  return end > start ? code.slice(start, end) : '';
}
function replayHud(cl, meta) {
  const viewer = cl && { ...cl.settings, ...replays.hudTabSettings(cl.settings) };
  const client = cl ? { code: cl.code, settings: { ...hudOf(meta, viewer), ...NOT_HERE }, version: cl.version } : null;
  return { client, legacy: !!client?.settings.legacyTeams };
}

async function prepareVideo(source, o, id, display) {
  const bytes = o.shelf.file(id);
  if (!bytes) throw new Error('Replay no longer available');
  const r = await loadReplay(bytes, name => {
    if (!source.ending) { prepare(); o.warm?.(name); }
  }, o.log);
  if (source.ending) return {};
  const name = String(r.meta.script || '');
  if (!SCRIPT.test(name)) throw new Error('Unsupported game version');
  const ses = seal(true);
  prepare();
  await ses.clearStorageData();
  if (source.ending) return {};
  source.code = await o.script(name);
  return { session: ses, url: URL_, font: o.client?.font,
    data: { id, tape: r.tape, game: o.game || {}, ...replayHud(o.client, r.meta), see: display, volume: 100,
      ram: { all: os.totalmem(), free: os.freemem() } } };
}

/** The replay window (made once; the next replay plays in it). */
function windowFor(o, title) {
  if (win && !win.isDestroyed()) {
    win.setTitle(title);
    // A request from Match History brings the player forward. Switching
    // recordings from inside the manager (including autoplay) keeps focus.
    if (!o.check) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    return win;
  }
  const fb = o.from && !o.from.isDestroyed() ? o.from.getBounds() : { x: 0, y: 0, width: 1280, height: 800 };
  const w = Math.max(800, Math.round(fb.width * 0.85)), h = Math.max(500, Math.round(fb.height * 0.85));
  // Keep the manager and playback on one independent native window. Swapping
  // it with Medal's capture window resizes both frames on every focus change.
  win = new BrowserWindow({
    width: w, height: h, x: Math.round(fb.x + (fb.width - w) / 2), y: Math.round(fb.y + (fb.height - h) / 2),
    title, show: false, backgroundColor: '#001926', autoHideMenuBar: true, ...(o.icon ? { icon: o.icon } : {}),
    // (no contextIsolation: the page script takes the game's WebSocket and clock over)
    webPreferences: { preload: path.join(__dirname, 'replay-page.js'), partition: STORE, sandbox: true, contextIsolation: false, nodeIntegration: false, backgroundThrottling: false },
  });
  const me = win, wc = win.webContents, log = (...a) => (job || o).log(...a);
  wc.ipc.on('tk:rp-tape', (ev) => {
    const base = { flying, see, marks, shelf: shelfSet, volume, carry, ram: { all: os.totalmem(), free: os.freemem() } };
    base.exportState = video.state();
    base.exportOptions = exportOptions;
    base.exportProfiles = video.profiles;
    if (ctx && ctx.spotifyInput) base.spotifyUI = spotifyPanelSource(ctx.client);
    if (!cur || cur.alone) { ev.returnValue = { ...base, legacy: !!ctx?.client?.settings?.legacyTeams, alone: true, say: (cur && cur.say) || '' }; return; }
    Object.assign(base, { moments: cur.moments, startAt: cur.startAt, watch: ctx?.shelf?.watch?.(cur.id) });
    ev.returnValue = { ...base, id: cur.id, roster: cur.roster.map(p => p.name), about: cur.about, tape: cur.tape, game: cur.job.game, ...replayHud(cur.client, cur.meta) };
  });
  wc.ipc.handle('tk:rp-player', (ev, id, action, index) => {
    if (ev.senderFrame !== wc.mainFrame || !cur || cur.alone || cur.job !== job || cur.id !== id || !ctx?.players) return null;
    if (action === 'marks') return ctx.players(action, cur.roster);
    if (!['copy', 'profile', 'clan'].includes(action) || !Number.isInteger(index) || !cur.roster[index]) return null;
    return ctx.players(action, [cur.roster[index]]);
  });
  wc.ipc.handle('tk:rp-font', (_ev, name) => { const cl = cur && cur.client; return cl && cl.font && typeof name === 'string' ? cl.font(name) : null; });
  wc.ipc.on('tk:rp-say', (_ev, what, text) => {
    if (what === 'esc') { escOn = text === 'on'; return; }
    if (what === 'editing') { editing = text === 'on'; return; }
    if (what === 'spotify') { spotifyOpen = text === 'on'; return; }
    if (what === 'volume') {
      if (/^(?:\d{1,2}|100)$/.test(text)) { volume = Number(text); keepView(log); }
      return;
    }
    if (what === 'playing') plays = true;
    if (what === 'stuck') plays = false;
    if (what === 'flying') { const [pace, smooth] = String(text).split(' '); flying = SWITCH.flying({ pace, smooth: smooth === 'true' }); keepView(log); return; }
    if (what === 'see' || what === 'marks' || what === 'shelf') { try { const v = SWITCH[what](JSON.parse(String(text))); if (what === 'see') see = v; else if (what === 'marks') marks = v; else shelfSet = v; keepView(log); } catch { /* as it was */ } return; }
    if (what === 'carry') { try { carry = CARRY(JSON.parse(String(text))); } catch { /* as it was */ } return; }
    if (what === 'sound') { wc.setAudioMuted(text !== 'on'); return; } // (off: paused, jumping, slow)
    log(`replay window: ${String(what).slice(0, 20)} ${String(text).slice(0, 600)}`.trim());
  });
  wc.ipc.handle('tk:rp-spotify', (ev, action, value) => {
    if (ev.senderFrame !== wc.mainFrame || !ctx || !ctx.spotifyAction || (!spotifyOpen && action !== 'cover')) return { error: 'Not available' };
    return ctx.spotifyAction(action, value);
  });
  // the manager's panel (stage 6): its messages, on this window alone. A replay is named by its file's name, checked in main.js; never a path
  const S = () => ctx && ctx.shelf, named = (x) => typeof x === 'string' && replays.NAME.test(x);
  const savedClip = (id, item) => S()?.watch?.(id)?.items.find(x =>
    x.end > x.at && x.at === item.at && x.end === item.end && x.clipId === item.clipId);
  wc.ipc.handle('tk:rp-export', (ev, id, item, options) => {
    if (ev.senderFrame !== wc.mainFrame || !S() || !named(id)) return 'Replay unavailable';
    const clip = item && savedClip(id, item);
    if (item && !clip) return 'Saved clip unavailable';
    // Both clips and full exports keep the display choices at the time of
    // the click, even if the player changes them during the save dialog.
    const source = ctx, display = SWITCH.see(see);
    return video.start({ owner: wc, id, clip, options, prepare: job => prepareVideo(job, source, id, display), log,
      remember: value => { exportOptions = value; keepView(log); } });
  });
  wc.ipc.handle('tk:rp-export-cancel', ev => { if (ev.senderFrame === wc.mainFrame) video.cancel(wc); });
  wc.ipc.handle('tk:rp-export-open', (ev, id) => ev.senderFrame === wc.mainFrame && video.openSaved(wc, id));
  wc.ipc.handle('tk:rp-list', async () => {
    const shelf = S(), request = opening;
    if (!shelf) return { cards: [], limit: 0 };
    const cards = await shelf.list();
    if (!Array.isArray(cards)) return cards;
    // Reuse the manager's sorted metadata to prepare one local game build
    // while browsing. Refreshes and playback must not evict the selected one.
    if (cur?.alone && !cur.warmed && request === opening && shelf === S()) {
      cur.warmed = true;
      const first = cards.find(c => !c.why && c.script);
      if (first) ctx.warm?.(first.script);
    }
    return { cards, limit: shelf.limit || 0, gone: !!shelf.gone?.() };
  });
  wc.ipc.handle('tk:rp-events', (ev, x) => ev.senderFrame === wc.mainFrame && named(x) ? S()?.events?.(x) : null);
  wc.ipc.handle('tk:rp-watch', (ev, x, data) => ev.senderFrame === wc.mainFrame && named(x) && cur?.id === x && !!S()?.watch?.(x, data));
  wc.ipc.handle('tk:rp-remove-bookmark', (ev, x, item) => ev.senderFrame === wc.mainFrame && named(x) && cur?.id !== x && !!S()?.removeBookmark?.(x, item));
  wc.ipc.handle('tk:rp-open', async (_ev, x, point) => {
    if (!S() || !named(x)) return 'This replay can\'t be played';
    const bytes = S().file(x);
    if (!bytes) return 'This replay is gone';
    const startAt = point?.clipId ? savedClip(x, point) : Number.isFinite(point?.at) ? { at: point.at, end: Number.isFinite(point.end) ? point.end : 0,
      ...(point.relative === true && !point.end ? { relative: true } : {}),
      id: typeof point.id === 'string' && /^-?\d{1,10},-?\d{1,10}$/.test(point.id) ? point.id : '' } : null;
    if (point?.clipId && !startAt) return 'Saved clip unavailable';
    return open({ ...ctx, bytes, id: x, check: S().check, startAt });
  });
  wc.ipc.handle('tk:rp-star', (_ev, x, on) => !!S() && named(x) && S().star(x, on === true));
  wc.ipc.handle('tk:rp-note', (_ev, x, t) => !!S() && named(x) && typeof t === 'string' && S().note(x, t.slice(0, 200)));
  wc.ipc.handle('tk:rp-del', (_ev, x) => !!S() && named(x) && !(cur && cur.id === x) && S().remove(x));
  wc.ipc.on('tk:rp-ready', (_ev, x) => { if (S() && named(x)) S().ready(x); });
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (ev) => ev.preventDefault());
  me.on('page-title-updated', (ev) => ev.preventDefault()); // (the game's would be "Tanki Online": Medal takes that for the game)
  // (the game loads itself again after an error it can't get over: not in a replay)
  wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument && d.url.startsWith('https:') && ++loads > 1) setImmediate(() => stop('This replay can\'t be played', 'the game wanted to start again')); });
  wc.on('did-fail-load', (_ev, n, text, _url, main) => { if (main && n !== -3) stop('Can\'t reach Tanki Online', `not loaded: ${text}`); });
  wc.on('render-process-gone', (_ev, d) => { if (d.reason !== 'clean-exit') stop('The replay stopped', `page process gone: ${d.reason}`); });
  wc.on('before-input-event', (ev, i) => {
    if (i.type !== 'keyDown') return;
    if (ctx && ctx.spotifyInput && ctx.spotifyInput(i, ctx.from, editing, wc)) { ev.preventDefault(); return; }
    if (i.key === 'Escape' && spotifyOpen) {
      ev.preventDefault();
      if (!i.isAutoRepeat) wc.send('tk:rp-spotify-esc');
      return;
    }
    if (i.key === 'Escape' && escOn) { asked = 0; return; }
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
  // Don't show an empty window before the manager or loading page is ready.
  const reveal = () => {
    clearTimeout(fallback);
    if (win === me && !me.isDestroyed() && !me.isVisible()) me.show();
  };
  const fallback = setTimeout(reveal, 5000);
  me.once('ready-to-show', reveal);
  // Windows can send focus outside the client after switching back and forth.
  // Return an active replay to its game without bringing up a minimized one.
  me.on('close', () => {
    const from = ctx?.from;
    if (win === me && me.isFocused() && from && !from.isDestroyed() && from.isVisible() && !from.isMinimized()) from.focus();
  });
  me.on('closed', () => { clearTimeout(fallback); video.cancel(wc); if (win === me) { opening++; win = null; job = null; cur = null; carry = CARRY({}); } });
  return win;
}
/** The page without a replay: only the manager (replay-page.js builds its panel); fonts and pictures as the page asks. */
const SHELF_PAGE = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Replays</title></head><body style="margin:0;height:100vh;background:radial-gradient(60vmax at 10% 0,rgba(38,132,190,.34),transparent),radial-gradient(60vmax at 95% 100%,rgba(88,220,70,.17),transparent),#001926"></body></html>';

module.exports = {
  hudOf,
  open, openShelf, allowed, prepare, SCRIPT, SWITCH, CARRY,
  /** Is this the replay window (a BrowserWindow / its webContents)? */
  is: (x) => video.is(x) || (!!win && !win.isDestroyed() && (x === win || x === win.webContents)),
  focusedSpotify: () => win && !win.isDestroyed() && win.isFocused() && ctx && ctx.spotifyInput ? { from: ctx.from, target: win.webContents } : null,
  closeSpotify: () => { if (spotifyOpen && win && !win.isDestroyed()) win.webContents.send('tk:spotify-close'); },
  close: () => { opening++; if (win && !win.isDestroyed()) win.close(); },
  /** Replays were deleted or added elsewhere (the match history): the manager's list anew. */
  changed: () => { if (win && !win.isDestroyed()) win.webContents.send('tk:rp-changed'); },
  /** The kept switches (tests); with an argument: set as the page would. */
  view: (v) => { if (v) { flying = SWITCH.flying(v.flying); see = SWITCH.see(v.see); marks = SWITCH.marks(v.marks); if (v.shelf) shelfSet = SWITCH.shelf(v.shelf); } return { flying, see, marks, shelf: shelfSet }; },
};
