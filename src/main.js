'use strict';

/**
 * Main process: opens the game window the same way the official client does,
 * patches the game script as it loads, and stores your HUD settings.
 */

const { app, BrowserWindow, ipcMain, Menu, net, clipboard, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { applyPatches } = require('./patcher');
const spotify = require('./spotify');
const accounts = require('./accounts');

// Same address the official client loads (EU servers).
// (The TK_* environment variables only exist for the automated test.)
const GAME_URL = process.env.TK_GAME_URL ||
  'https://tankionline.com/play/?config-template=https://c{server}.eu.tankionline.com/config.xml' +
  '&resources=https://s.eu.tankionline.com&client=electron';
// The game's own switch for its "press any button to start" screen (a URL flag it reads as
// "true"; the start screen then goes on by itself).
const gameUrl = () => GAME_URL + (settings.skipStart !== false ? (GAME_URL.includes("?") ? "&" : "?") + "skipEntranceAnyKey=true" : "");

// The game's main script, e.g. https://s.eu.tankionline.com/static/js/main.01433a16.js
// (no ".js" at the end of the pattern, so a "?version" query still matches)
const GAME_SCRIPT_PATTERN = process.env.TK_SCRIPT_PATTERN || '*tankionline.com/static/js/main.*';
const GAME_SCRIPT_RE = /\/static\/js\/main\.[^/?]*\.js(\?|$)/;

// ---------------------------------------------------------------- settings

const DEFAULT_SETTINGS = {
  version: 2,
  vsync: true,
  custom: false,          // "Custom battle interface" switch (off = game untouched)
  preset: 'normal',       // id of the active preset ('normal', 'centered' or one of your own)
  presets: null,          // { id: P }, P = { name, base: 'normal'|'centered', hidden: {id: true}, layout: {id: {...}}, radar }
  toolbar: null,          // editor toolbar position { x, y }, null = top center
  menu: null,             // F8 menu position { x, y }, null = centered
  copyButtons: true,      // copy buttons next to chat log messages
  battleList: true,       // "Battle list" item in the battle's pause menu
  battleListKeys: true,   // arrow keys move the selection in the game's battle list
  playTiles: null,        // the Play window's tiles as last seen (names, pictures) for the quick buttons
  playFav: null,          // the favourite in PLAY: a battle list tab name (e.g. "Railgun Master")
  modeNames: null,        // the Modes page's card names as last seen (the game's language)
  listTabs: null,        // the battle list's tab names as last seen (the game's language)
  garageTools: true,      // garage: Paints card, tab bar under the carousel, item search
  garageTabNames: null,   // the garage's tab names as last seen (the game's language)
  playButtons: true,      // main menu: quick buttons under PLAY (the Play window's tiles)
  battleLink: true,       // battle list: field for a battle link (#/battle=<id>)
  listColumns: true,     // battle list: map column, fund in its own column, even widths
  listFriends: true,     // battle list: friends per team beside "4 VS 4"
  friendBattles: true,   // friends list: map & score of a friend's battle, "Go to battle" in the menu
  matchHistory: true,    // main menu: Match history button; battles are recorded (match-history.json)
  histShowLeft: true,    // match history: battles you left are listed too
  accounts: true,        // account switcher button in the top bar (accounts.json)
  selfMenu: true,        // your own name: the players' menu in Tab / end screen, top bar name opens your profile
  profileWindow: true,   // players' profiles open in a window of the client (not the browser)
  createInline: true,    // battle creation: option switches toggle in the list (no "Custom options" view)
  battlePresetsOn: true, // battle presets: "Save preset" in battle creation, presets button in the battle list
  battlePresets: [],     // the saved presets (format, mode, map, name, limits, ranks, options)
  spotify: true,         // Spotify panel (its key: spotifyKey)
  spotifyKey: { code: 'F9' }, // opens / closes the Spotify panel
  spotifyPos: null,      // where the Spotify panel was dragged to ({ x, y })
  skipStart: true,       // skip the "press any button to start" screen (next start)
  tabHide: {},            // Tab statistics columns turned off: { gs, device, defence, score, kd }
  flagMessages: true,     // battle messages when a flag is taken, dropped or returned
  flagSec: null,          // seconds each flag message stays ({ taken, dropped, returned }, 1-5)
  ctfBlink: true,         // CTF score: number and box blink along with the flag
  flagTimer: true,        // CTF: return countdown next to the score while a flag lies dropped
  battleTimer: true,      // how long you've been in this battle (round), top right; movable in Edit layout
  endScreen: true,        // see-through end screen with your damage dealt / distance under the table
  menuKeys: [{ code: 'F8' }, null, null], // keys that open the client menu (game's Controls settings)
  odFormat: 'pct',        // overdrive text: 'pct' | 'mmss' | 'sec'
  menuUi: null,           // F8 menu: folded sections / unfolded groups
};

const settingsFile = () => path.join(app.getPath('userData'), 'hud-settings.json');

function loadSettings() {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

let settings = null;
let saveTimer = null;

function saveSettingsSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      const tmp = settingsFile() + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(settings, null, 2));
      fs.renameSync(tmp, settingsFile()); // write-then-rename: never a half-written file
    } catch (err) {
      console.error('[hud] could not save settings:', err);
    }
  }, 300);
}

// --------------------------------------------------- startup switches (pre-ready)

// userData must be known before reading settings. The client was called "Tanki HUD Client"
// before: its folder (settings, game login) stays, whatever the app is called now.
app.setPath('userData', path.join(app.getPath('appData'), 'Tanki HUD Client'));
// A window minimized or behind another one keeps running as a game client should (Chromium slows such windows
// down a lot: with two account windows side by side, the one behind fell behind: the end screen came too late,
// white, and the game took it as away). With backgroundThrottling off in the windows (createWindow).
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
settings = loadSettings();

app.commandLine.appendSwitch('ignore-gpu-blacklist');
app.commandLine.appendSwitch('force_high_performance_gpu');
if (!settings.vsync) app.commandLine.appendSwitch('disable-frame-rate-limit');

// --------------------------------------------------------------------- log

// hud-log.txt next to the settings: what happened with the game script on each
// load. Started fresh every launch, so it stays small.
const logFile = () => path.join(app.getPath('userData'), 'hud-log.txt');
function log(...parts) {
  const line = `${new Date().toISOString()}  ${parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}\n`;
  console.log('[hud]', line.trim());
  try { fs.appendFileSync(logFile(), line); } catch {}
}

// ------------------------------------------------------------ script patching

// the patch status per window (webContents id): a second window loading mustn't reset the first one's
const patchReports = new Map();

/**
 * Uses Chromium's DevTools protocol (the same mechanism as DevTools'
 * "Local Overrides") to catch only the game's main script, patch it and hand
 * the patched version to the page. Every other request is untouched.
 *
 * The game installs a service worker that would otherwise serve the script
 * from its own cache, past our interception (patches only worked on the very
 * first launch). So we remove existing workers here, and preload.js stops the
 * page from registering a new one.
 */
let logStarted = false;
async function interceptGameScript(contents) {
  // (a fresh log for the session: only with the first window, a second one mustn't wipe it)
  if (!logStarted) { logStarted = true; try { fs.writeFileSync(logFile(), ''); } catch {} }
  try {
    await contents.session.clearStorageData({ storages: ['serviceworkers'] });
    log('cleared service workers');
  } catch (err) {
    log('could not clear service workers:', String(err));
  }

  const dbg = contents.debugger;
  try {
    dbg.attach('1.3');
  } catch (err) {
    log('could not attach debugger, playing unpatched:', String(err));
    patchReports.set(contents.id, [{ id: 'interceptor', label: 'Script interception', ok: false, error: String(err) }]);
    return;
  }

  // A new page load starts unpatched until we've seen its script.
  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) patchReports.set(contents.id, []);
  });

  dbg.on('detach', (_e, reason) => log('debugger detached:', reason));

  dbg.on('message', async (_event, method, params) => {
    if (method !== 'Fetch.requestPaused') return;
    const { requestId, request } = params;
    if (!GAME_SCRIPT_RE.test(request.url)) {
      dbg.sendCommand('Fetch.continueRequest', { requestId }).catch(() => {});
      return;
    }
    try {
      const res = await net.fetch(request.url, { headers: { 'User-Agent': contents.getUserAgent() } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const original = await res.text();
      // (testing: TK_SKIP_PATCHES=id,id leaves those patches out, to find out which one causes something)
      const skip = String(process.env.TK_SKIP_PATCHES || '').split(',').map((x) => x.trim()).filter(Boolean);
      const { code, report } = applyPatches(original, skip);
      patchReports.set(contents.id, report.map((r) => ({ ...r, script: request.url.split('/').pop() })));
      log('patched', request.url, report.map((r) => `${r.id}:${r.skipped ? 'SKIPPED' : r.ok ? 'ok' : 'FAILED(' + r.matches + ')'}`).join(' '));

      await dbg.sendCommand('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { name: 'Access-Control-Allow-Origin', value: '*' },
        ],
        body: Buffer.from(code, 'utf8').toString('base64'),
      });
    } catch (err) {
      log('patching failed, loading the original script:', String(err));
      patchReports.set(contents.id, [{ id: 'interceptor', label: 'Script interception', ok: false, error: String(err) }]);
      dbg.sendCommand('Fetch.continueRequest', { requestId }).catch(() => {});
    }
  });

  await dbg.sendCommand('Fetch.enable', {
    patterns: [{ urlPattern: GAME_SCRIPT_PATTERN, requestStage: 'Request' }],
  });
  log('interception ready for', GAME_SCRIPT_PATTERN);
}

// ------------------------------------------------------------------- window

/*
 * Account windows (the account switcher's "open in a new window"): each account in a window with a session of its
 * own (persist:tkacc-<id>: its own game storage, so the logins don't overwrite each other), its title the account's
 * name. Its saved login goes to its page before the game starts (tk:acc-boot, asked by preload.js).
 */
const bootFor = new Map(); // webContents id -> { hash, twofa }
ipcMain.on('tk:acc-boot', (event) => {
  const b = bootFor.get(event.sender.id) || null;
  bootFor.delete(event.sender.id);
  event.returnValue = b;
});
function openAccountWindow(acc, focusId) {
  if (focusId != null) {
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.webContents.id === focusId);
    if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
    return null;
  }
  if (!acc || !/^[0-9a-z]+$/i.test(acc.key)) return null;
  const win = createWindow(acc);
  return win.webContents;
}

/*
 * Players' profiles in a window of the client (preload.js sends the game's profile links here; the browser kept a
 * minimized window minimized). One window, reused; no preload, sandboxed, its own session; links leading off the
 * Tanki sites go to the browser. Esc closes it.
 */
let profileWin = null;
const isTankiSite = (u) => {
  try { const x = new URL(u); return x.protocol === 'https:' && (x.hostname === 'tankionline.com' || x.hostname.endsWith('.tankionline.com')); } catch { return false; }
};
ipcMain.on('tk:open-profile', (event, url) => {
  if (!fromGame(event) || typeof url !== 'string') return;
  if (!isTankiSite(url)) { if (/^https?:/i.test(url)) shell.openExternal(url).catch(() => {}); return; }
  const from = BrowserWindow.fromWebContents(event.sender);
  if (profileWin && !profileWin.isDestroyed()) {
    profileWin.loadURL(url);
    if (profileWin.isMinimized()) profileWin.restore();
    profileWin.show(); profileWin.focus();
    return;
  }
  // (on the game window's screen, in its middle)
  const fb = from ? from.getBounds() : { x: 0, y: 0, width: 1280, height: 800 };
  const w = Math.min(1200, Math.round(fb.width * 0.8)), h = Math.min(900, Math.round(fb.height * 0.85));
  profileWin = new BrowserWindow({
    width: w, height: h, x: Math.round(fb.x + (fb.width - w) / 2), y: Math.round(fb.y + (fb.height - h) / 2),
    title: 'Profile', backgroundColor: '#001926', autoHideMenuBar: true, show: false,
    webPreferences: { partition: 'persist:tkprofile', sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  const pc = profileWin.webContents;
  pc.setWindowOpenHandler(({ url: u }) => {
    if (isTankiSite(u)) pc.loadURL(u); else if (/^https?:/i.test(u)) shell.openExternal(u).catch(() => {});
    return { action: 'deny' };
  });
  pc.on('will-navigate', (e, u) => { if (!isTankiSite(u)) { e.preventDefault(); if (/^https?:/i.test(u)) shell.openExternal(u).catch(() => {}); } });
  pc.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') { e.preventDefault(); profileWin.close(); }
  });
  profileWin.once('ready-to-show', () => { profileWin.show(); profileWin.focus(); });
  profileWin.on('closed', () => { profileWin = null; });
  profileWin.loadURL(url);
  log(`profile window: ${new URL(url).hostname}`);
});

function createWindow(acc = null) {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    backgroundColor: '#001926',
    title: acc ? `Tanki Online – ${acc.name}` : 'Tanki Online',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      ...(acc ? { partition: `persist:tkacc-${acc.key}` } : {}),
      // Like the official client: the game expects window.electronAPI as a
      // plain object, which needs contextIsolation off. nodeIntegration stays
      // off and the sandbox stays on, so the page gets no Node access.
      contextIsolation: false,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });

  const contents = win.webContents;
  if (acc) {
    bootFor.set(contents.id, { hash: acc.hash, twofa: acc.twofa || null, prefs: acc.prefs || null });
    win.__tkAcc = String(acc.name).slice(0, 40);
    // (keeps the account's name as its title: the game sets "Tanki Online")
    win.on('page-title-updated', (e) => e.preventDefault());
  }

  win.once('ready-to-show', () => {
    win.maximize();
    win.show();
  });
  // (the last game window closed: the profile window goes with it, so the client quits)
  win.on('closed', () => {
    const games = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w !== profileWin);
    if (!games.length && profileWin && !profileWin.isDestroyed()) profileWin.close();
  });

  // Game's own fullscreen button / F11.
  win.on('enter-html-full-screen', () => win.setFullScreen(true));
  win.on('leave-html-full-screen', () => win.setFullScreen(false));

  // Hotkeys, caught before the game sees them.
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = input.key.toLowerCase();
    if (isMenuKey(input)) {
      event.preventDefault();
      contents.send('tk:toggle-menu');
    } else if (isSpotifyKey(input)) {
      event.preventDefault();
      contents.send('tk:toggle-spotify');
    } else if (input.key === 'F5' || (input.control && key === 'r' && !input.shift)) {
      event.preventDefault();
      contents.reload();
    } else if (input.key === 'F12' || (input.control && input.shift && key === 'i')) {
      event.preventDefault();
      contents.toggleDevTools();
    }
  });

  // Windows the game opens: an empty one is a social login (Google, VK ...: the game fills it in and
  // waits for the answer), so it stays a window of the client. Links (forum, payment, download ...)
  // open in your normal browser instead of a window that would carry the client.
  contents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank') return { action: 'allow' };
    if (/^https?:/i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });

  // No internet / server down: show a note and retry.
  contents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = navigation aborted, harmless
    const page = `data:text/html;charset=utf-8,${encodeURIComponent(
      `<body style="background:#001926;color:#cfe3ef;font:16px sans-serif;display:grid;place-items:center;height:100vh;margin:0">
       <div>Can't reach Tanki Online (${desc}). Retrying in 5 seconds…</div></body>`)}`;
    contents.loadURL(page);
    setTimeout(() => contents.loadURL(gameUrl()), 5000);
  });

  interceptGameScript(contents)
    .catch((err) => console.error('[hud] interception setup failed:', err))
    .finally(() => contents.loadURL(gameUrl()));
  return win;
}

// -------------------------------------------------------------------- IPC

// Only the game's own page may use what's private (saved account passes, Spotify, the clipboard,
// settings, match history). The page code doesn't even start elsewhere (preload.js); this is the
// second lock: whatever page asks, the main process checks where the request came from.
function isGamePage(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)tankionline\.com$/.test(u.hostname);
  } catch { return false; }
}
const fromGame = (event) => !!(event && event.senderFrame && isGamePage(event.senderFrame.url));

ipcMain.on('tk:settings-get', (event) => {
  event.returnValue = settings;
});

ipcMain.on('tk:settings-set', (event, next) => {
  if (!fromGame(event) || !next || typeof next !== 'object') return;
  const before = settings;
  settings = { ...settings, ...next, vsync: settings.vsync, version: 2 };
  if (settings.presets) { delete settings.hidden; delete settings.layout; delete settings.radar; } // old 0.1.x format
  const changed = Object.keys(settings).filter((k) => JSON.stringify(settings[k]) !== JSON.stringify(before[k]));
  if (!changed.length) return;
  saveSettingsSoon();
  // (the other windows take them over: each keeps a copy and saves it whole, an old copy would undo this change)
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed() && w.webContents.id !== event.sender.id) w.webContents.send('tk:settings', settings);
  }
});

// The menu key(s), set in the game's Controls settings (default F8). A key that
// types something is left alone while a text field has focus (chat, names),
// and none is caught while a key slot is waiting for a new key.
let typing = false;
let keyListening = false;
ipcMain.on('tk:typing', (_e, v) => { typing = !!v; });
ipcMain.on('tk:keys-listening', (_e, v) => { keyListening = !!v; });
ipcMain.on('tk:menu-keys', (_e, keys) => { if (Array.isArray(keys)) settings.menuKeys = keys.slice(0, 3); });
ipcMain.on('tk:spotify-key', (_e, key) => { settings.spotifyKey = key && typeof key.code === 'string' ? key : null; });
const TYPES = /^(Key|Digit|Numpad|Backquote|Minus|Equal|Bracket|Backslash|Semicolon|Quote|Comma|Period|Slash|Space|IntlBackslash)/;
function isMenuKey(input) {
  if (keyListening) return false;
  const keys = Array.isArray(settings.menuKeys) ? settings.menuKeys : [{ code: 'F8' }];
  return keys.some((k) => k && k.code === input.code
    && !!k.ctrl === !!input.control && !!k.alt === !!input.alt && !!k.shift === !!input.shift
    && !(typing && !k.ctrl && !k.alt && TYPES.test(k.code)));
}

// Match history: the battles the page recorded, newest first, the last HISTORY_MAX
// (match-history.json next to the settings). The page sends a battle again while it goes on
// (same key: replaced) and once more at its end.
const HISTORY_MAX = 300;
const historyFile = () => path.join(app.getPath('userData'), 'match-history.json');
let history = null;
let historyTimer = null;
function loadHistory() {
  if (history) return history;
  try { history = JSON.parse(fs.readFileSync(historyFile(), 'utf8')); } catch { history = []; }
  if (!Array.isArray(history)) history = [];
  return history;
}
function saveHistorySoon() {
  clearTimeout(historyTimer);
  historyTimer = setTimeout(() => {
    try {
      const tmp = historyFile() + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(history));
      fs.renameSync(tmp, historyFile());
    } catch (err) { log('could not save match history:', err && err.message); }
  }, 500);
}
ipcMain.handle('tk:history-get', (e) => (fromGame(e) ? loadHistory() : []));
// (the match history's bin: these battles out of the file; -> how many are left)
ipcMain.handle('tk:history-delete', (e, keys) => {
  if (!fromGame(e) || !Array.isArray(keys)) return null;
  const drop = new Set(keys.map(String));
  history = loadHistory().filter((x) => !(x && drop.has(String(x.key))));
  saveHistorySoon();
  log(`match history: ${drop.size} battle(s) deleted, ${history.length} left`);
  return history.length;
});
ipcMain.on('tk:history-put', (e, entry) => {
  if (!fromGame(e) || !entry || typeof entry !== 'object' || typeof entry.key !== 'string') return;
  const list = loadHistory();
  const i = list.findIndex((x) => x && x.key === entry.key);
  if (i >= 0) list[i] = entry; else list.push(entry);
  list.sort((a, b) => (b.start || 0) - (a.start || 0));
  if (list.length > HISTORY_MAX) list.length = HISTORY_MAX;
  saveHistorySoon();
});

// The Spotify panel's key (default F9; not while a text field has focus if it types something).
function isSpotifyKey(input) {
  if (keyListening || settings.spotify === false) return false;
  const k = settings.spotifyKey;
  return !!k && k.code === input.code && !!k.ctrl === !!input.control && !!k.alt === !!input.alt && !!k.shift === !!input.shift
    && !(typing && !k.ctrl && !k.alt && TYPES.test(k.code));
}
spotify.register(ipcMain, (...parts) => log(...parts), fromGame);
accounts.register(ipcMain, (...parts) => log(...parts), fromGame, openAccountWindow);

ipcMain.handle('tk:patch-report', (e) => patchReports.get(e.sender.id) || []);
ipcMain.on('tk:version', (event) => { event.returnValue = require('../package.json').version; });
// (lines from an account's own window carry its name: all windows write into the same log)
ipcMain.on('tk:log', (event, ...parts) => {
  const w = BrowserWindow.fromWebContents(event.sender);
  const acc = w && !w.isDestroyed() && w.__tkAcc;
  log(acc ? `page (${acc}):` : 'page:', ...parts);
});
ipcMain.on('tk:copy', (event, text) => { if (fromGame(event) && typeof text === 'string') clipboard.writeText(text.slice(0, 20000)); });
// (readText isn't a plain string in this Electron: wait for it if it's a promise, then text either way)
ipcMain.handle('tk:paste', async (e) => (fromGame(e) ? String((await clipboard.readText()) ?? '').slice(0, 50000) : ''));

// The game's own calls (same as the official client).
ipcMain.on('vsync-changed', (_event, enabled) => {
  settings.vsync = !!enabled;
  saveSettingsSoon();
});

ipcMain.on('restart', () => {
  clearTimeout(saveTimer);
  try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch {}
  app.relaunch();
  app.exit();
});

// --------------------------------------------------------------- lifecycle

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
});

app.on('window-all-closed', () => app.quit());
// (a battle recorded right before closing: written now, not after the timer)
app.on('will-quit', () => {
  if (!historyTimer || !history) return;
  clearTimeout(historyTimer);
  try { fs.writeFileSync(historyFile(), JSON.stringify(history)); } catch {}
});
