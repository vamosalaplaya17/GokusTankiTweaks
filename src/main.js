'use strict';

/**
 * Main process: opens the game window the same way the official client does,
 * patches the game script as it loads, and stores your HUD settings.
 */

const { app, BrowserWindow, ipcMain, Menu, net, clipboard, shell, nativeImage, dialog, powerMonitor, webContents } = require('electron');
const path = require('path');
const fs = require('fs');
const zlib = require('zlib');
const { applyPatches, pageNames } = require('./patcher');
const { Worker } = require('worker_threads');
const spotify = require('./spotify');
const accounts = require('./accounts');
const updater = require('./updater');
const freeze = require('./freeze');
const crash = require('./crash');
const disk = require('./disk');
const replayFiles = require('./replays');
const replayWindow = require('./replay-window');
const replayScripts = require('./replay-script');
const { setImmediate: yieldToGame } = require('node:timers/promises');
const replayShelf = require('./replay-shelf');
const { fromSource, buildType } = require('./runtime');
const TEST_MODE = process.env.TK_TEST === '1' && fromSource;

// A launcher may close its output pipe while Electron is still running. Keep the
// file log working whether the console write fails immediately or asynchronously.
function consoleMirror(out, print) {
  let closed = false;
  function failed(err) {
    if (err.code !== 'EPIPE' && err.code !== 'ERR_STREAM_DESTROYED') throw err;
    closed = true;
  }
  out?.on('error', failed);
  return (line) => {
    if (closed || out?.destroyed) return;
    try { print('[hud]', line); } catch (err) { failed(err); }
  };
}
const printLog = consoleMirror(process.stdout, console.log);

// Same address the official client loads (EU servers).
// (The TK_* environment variables only exist for the automated test.)
const GAME_URL = process.env.TK_GAME_URL ||
  'https://tankionline.com/play/?config-template=https://c{server}.eu.tankionline.com/config.xml' +
  '&resources=https://s.eu.tankionline.com&client=electron';
// The game's own switch for its "press any button to start" screen (a URL flag it reads as
// "true"; the start screen then goes on by itself).
const gameUrl = (s = settings) => GAME_URL + (s.skipStart !== false ? (GAME_URL.includes("?") ? "&" : "?") + "skipEntranceAnyKey=true" : "");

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
  presets: null,          // { id: P }, P = { name, base: 'normal'|'centered', hidden: {id: true}, layout: {id: {...}}, radar, tab }
  toolbar: null,          // editor toolbar position { x, y }, null = top center
  menu: null,             // F8 menu position { x, y }, null = centered
  copyButtons: true,      // copy buttons next to chat log messages
  chatLogCard: true,      // the battle's chat log as a floating dark card like the settings panel (0.2.22)
  chatColor: null,        // battle chat text colour '#rrggbb' (null = the game's white), F8 › Chat › Show chat (0.2.22)
  chatSize: 1,            // battle chat history text size (0.7 .. 1.6)
  chatLine: 1,            // battle chat history line spacing (0.8 .. 2.5)
  chatWidth: 1,           // battle chat history line length (0.3 .. 1 of the game's), 0.2.23
  chatTime: 10,           // seconds the battle chat history stays after the last message (2 .. 60, 0 = always), 0.2.23
  chatFade: true,         // the battle chat history fades out before it goes, 0.2.23
  chatFont: '',           // battle chat history font: a font's name (preload CHAT_FONTS), '' = the game's
  chatLookLog: false,     // the same colour / size / font in the chat log
  legacyTeams: false,     // Legacy Team Colors: team Alfa red, Bravo blue like the Flash game (patch legacyTeams, 0.2.22)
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
  inviteBox: true,       // battle invitations: new look, name clickable, "Show in battle list", bar and closing agree (0.2.19)
  matchHistory: true,    // main menu: Match history button; battles are recorded (match-history.json)
  histShowLeft: true,    // match history: battles you left are listed too
  histShowZero: true,    // match history: include battles where you scored zero
  replays: false,        // (until 0.3.1: the switch Record battles; replayMode '' still goes by it)
  replayMode: '',        // replays (0.3.1): 'never', 'manual' (kept when you say so: the end screen's button, the notice after the battle), 'always'; '' = the old switch on: 'always', else 'manual' (the default since 2026-12-11, his wish)
  replaySaveZero: true,  // Always: battles where your score was 0 are saved too
  replaySaveLeft: true,  // Always: battles you left before the end are saved too
  replayAskLeftZero: true, // Manual: ask before discarding a battle you left with score 0
  replayMax: '300',      // all replays together at most so many MB, the oldest go first ('0': no limit). The profile's copy: the limit that counts is the folder's (replay-dir.json max, replayMaxOf)
  accounts: true,        // account switcher button in the top bar (accounts.json)
  tweakedBanner: true,   // the TWEAKED board on the game's logo (main menu), dropping in after a start / F5
  topClock: true,        // time and date in the top bar, left of the fullscreen cell
  darkBg: true,          // the game's blue background (loading screen, battle list, settings ...) in dark grey (0.2.19)
  settingsOverlay: true, // the game's settings as a panel over the (blurred) main menu (0.2.19)
  settingsIndex: null,   // learnt: each settings tab's labels, for the settings search (0.2.19)
  clockFormat: '24',     // its time: '24' (21:06) or '12' (9:06 PM)
  clockZones: true,      // a click on it shows the world clock (big cities)
  numberKeys: true,      // 1-5 in the main menu, 1-n on Pro battles, Modes, battle creation, the garage (with labels)
  listFooter: true,      // match history / garage / friends / clan buttons on the battle list (next to the create button)
  tankSpin: true,        // the hangar tank spins much faster and longer after a flick (patch tankSpin)
  escCancel: true,       // Esc ends a battle search (main menu; also in fullscreen)
  selfMenu: true,        // your own name: the players' menu in Tab / end screen, top bar name opens your profile
  profileWindow: true,   // players' profiles open in a window of the client (not the browser)
  createInline: true,    // battle creation: option switches toggle in the list (no "Custom options" view)
  battlePresetsOn: true, // battle presets: "Save preset" in battle creation, presets button in the battle list
  battlePresets: [],     // the saved presets (format, mode, map, name, limits, ranks, options)
  spotify: true,         // Spotify panel (its key: spotifyKey)
  spotifyKey: { code: 'F9' }, // opens / closes the Spotify panel
  spotifyHotkeys: true,  // Ctrl+F10 / F11 / F12: Spotify previous / play-pause / next
  spotifyAutoNote: true, // a short note when a new song starts by itself (autoplay, the queue)
  spotifyPrevKey: { code: 'F10', ctrl: true },   // (keys of the client: game's Controls settings, Tanki Tweaks)
  spotifyToggleKey: { code: 'F11', ctrl: true },
  spotifyNextKey: { code: 'F12', ctrl: true },
  searchKey: { code: 'KeyF', ctrl: true },          // into the screen's search / link field
  presetsKey: { code: 'KeyC', alt: true },          // battle presets open / close (Shift+C 0.1.202-0.1.211)
  hudWheelKey: { code: 'KeyH', alt: true },         // HUD wheel: tapped = next HUD of the wheel, held = the wheel
  hudHideKey: { code: 'KeyV' },                     // in a battle: hides / shows the whole HUD
  friendsKey: { code: 'KeyF' },                     // lobby (main menu, battle list): opens the friends list
  historyKey: { code: 'KeyM' },                     // lobby (main menu, battle list): opens / closes the match history
  bookmarkKey: { code: 'KeyB', alt: true },
  garageKey: { code: 'KeyG' },                      // lobby (main menu, battle list): opens the garage
  accountsKey: { code: 'F2' },                      // opens / closes the account switcher (0.2.18)
  copyLinkKey: { code: 'KeyC', ctrl: true },         // battle list: the selected battle's Copy link
  hudWheel: [],           // HUD presets (ids) in the HUD wheel, in its order
  spotifyPos: null,      // where the Spotify panel was dragged to ({ x, y })
  accOpenAllAsk: true,   // the account switcher's Open all asks first (it can slow the PC down); off: Don't ask again (0.2.18)
  accListH: null,        // the account switcher's list height, dragged at its bottom edge (px; 0.2.18)
  blBarPos: null,        // where the in-battle battle list's bottom bar was dragged to ({ x, y } of the window, its centre; 0.2.18)
  skipStart: true,       // skip the "press any button to start" screen (next start)
  tabHide: {},            // Standard interface and starting values for older HUDs. Custom HUDs have their own tab settings.
  resultColumns: {},      // Follow Tab and show rewards unless this HUD has custom results.
  flagMessages: true,     // battle messages when a flag is taken, dropped or returned
  flagSec: null,          // seconds each flag message stays ({ taken, dropped, returned }, 1-5)
  ctfBlink: true,         // CTF score: number and box blink along with the flag
  flagTimer: true,        // CTF: return countdown next to the score while a flag lies dropped
  tabAway: true,          // Tab: players who only disconnected stay, greyed out with the time until the kick (0.2.17)
  tabSides: false,        // Tab in team Bravo: Alfa's table left, yours right (0.2.22, off by default)
  battleTimer: true,      // how long you've been in this battle (round), top right; movable in Edit layout
  endScreen: true,        // see-through end screen with your damage dealt / distance under the table
  endCamera: true,        // end screen: Alt + click turns the camera around your tank while Alt is held
  endShot: true,          // end screen: screenshot button next to the results (saves to Pictures\Goku's Tanki Tweaks)
  flashAway: true,        // taskbar button flashes when a battle starts / an invitation comes while the client is in the background
  muteAway: false,        // game sound off while the game window isn't in front
  mouseJumps: true,       // the camera's jumps with the game's mouse acceleration on are taken out (235-mouse-jumps, 0.3.1)
  bgDim: '0.3',           // own background picture (userData/background.jpg): how much darker it's drawn ('0' | '0.3' | '0.55')
  menuKeys: [{ code: 'F8' }, null, null], // keys that open the client menu (game's Controls settings)
  odFormat: 'pct',        // overdrive text: 'pct' | 'mmss' | 'sec'
  menuUi: null,           // F8 menu: folded sections / unfolded groups
};

const settingsFile = () => path.join(app.getPath('userData'), 'hud-settings.json');

// Read the old combined augment switch before defaults supply tabHide.
// An existing map, even {}, records newer choices. Drop the old switch
// here so merging later page saves cannot bring it back on the next load.
function migrateTabSettings(client) {
  if (!client || !Object.hasOwn(client, 'tabAlterations')) return client;
  const { tabAlterations, ...out } = client;
  if (tabAlterations === false && !Object.hasOwn(out, 'tabHide')) out.tabHide = { device: true, defence: true };
  return out;
}

function loadSettings() {
  const saved = disk.read(settingsFile(), (d) => !!d && typeof d === 'object' && !Array.isArray(d));
  return { ...structuredClone(DEFAULT_SETTINGS), ...migrateTabSettings(saved) };
}

let settings = null;
// Batch edits without postponing a write indefinitely. A failed write stays dirty
// and retries the latest state, including edits made while the drive was busy.
function deferredSave(label, delay, write, report = () => {}) {
  let timer = null, failures = 0;
  const flush = (closing = false) => {
    clearTimeout(timer);
    timer = null;
    try { write(); }
    catch (err) {
      if (!failures++) {
        log('could not save ' + label + ':', String(err && err.message || err));
        // Profile edits have a specific inline error. Device, manager and
        // history writes may have no page waiting for a confirmation.
        if (!closing && (label !== 'profiles' || !profileAcks.size)) {
          for (const w of gameWindows()) {
            try { w.webContents.send('tk:save-failed', label); } catch { /* closing */ }
          }
        }
      }
      if (!closing) timer = setTimeout(flush, Math.min(30000, 1000 * 2 ** Math.min(failures - 1, 5)));
      report(false);
      return;
    }
    if (failures) log(label + ': saved after retry');
    failures = 0;
    report(true);
  };
  return {
    soon() { if (!timer) timer = setTimeout(flush, delay); },
    pending: () => !!timer,
    close() { if (timer) flush(true); },
    flush,
  };
}
const settingsWrites = deferredSave('settings', 300, () => disk.write(settingsFile(), JSON.stringify(settings, null, 2), { bak: true }));
const saveSettingsSoon = settingsWrites.soon;

// ------------------------------------------------------------- account profiles
/*
 * Every account has profiles of its own (profiles.json in userData), one of them selected. A profile = the
 * client's settings (HUD, presets, F8 switches, keys ...) and the game's own settings (graphics, controls, mouse,
 * sound: the game keeps them in its page's storage as settings.*). A window works on its account's selected profile
 * (winKey); whatever is changed goes into that profile. The first time an account comes up, it gets a fresh profile
 * (defaults, the PC's graphics kept: freshProfile; only the very first profile ever took over the settings you had).
 * hud-settings.json stays for windows whose account isn't known yet, and for what belongs to the PC (vsync).
 * Format: { v: 2, last: <the main window's last account>, accounts: { <key>: { name, active: <id>,
 *   list: [{ id, name, client, game, saved, own }] } } }   (0.1.181 had one { name, client, game } per account)
 * Share codes: "TKPROF1." + base64url(deflate(JSON { v: 1, name, parts, client, game })) (exportCode / importCode;
 * `parts` since 0.1.231, see SHARE_PARTS).
 */
const profilesFile = () => path.join(app.getPath('userData'), 'profiles.json');
const DEVICE_KEYS = ['vsync', 'version'];
// (learnt from this PC's game, not settings: not in share codes, an import keeps yours)
const LEARNT_KEYS = ['playTiles', 'listTabs', 'modeNames', 'garageTabNames', 'menuUi', 'spotifyPos', 'blBarPos', 'accListH', 'settingsIndex'];
let profiles = null;
const profileAcks = new Map();
const freshClient = (c) => {
  const out = { ...structuredClone(DEFAULT_SETTINGS), ...structuredClone(migrateTabSettings(c || {})) };
  for (const k of DEVICE_KEYS) delete out[k];
  return out;
};
function loadProfiles() {
  if (profiles) return profiles;
  profiles = { v: 2, last: null, accounts: {} };
  try {
    const p = disk.read(profilesFile(), (d) => !!d && !!d.accounts && typeof d.accounts === 'object');
    if (p) {
      profiles.last = typeof p.last === 'string' ? p.last : null;
      for (const [k, a] of Object.entries(p.accounts)) {
        if (!a || typeof a !== 'object') continue;
        const list = (Array.isArray(a.list) ? a.list : [{ id: '1', name: 'Profile 1', client: a.client, game: a.game, saved: a.saved }])
          .filter((x) => x && typeof x === 'object' && typeof x.id === 'string')
          // (new features' defaults for profiles saved by older versions)
          .map((x) => ({ id: x.id, name: String(x.name || 'Profile').slice(0, 40), client: freshClient(x.client), game: cleanGame(x.game), saved: x.saved || 0,
            own: ownParts(x.own) }));
        if (!list.length) continue;
        // (main: the account's main profile, 0.2.14: deleting the one in use goes back to it; the first one if none)
        profiles.accounts[k] = { name: String(a.name || '').slice(0, 64), active: list.some((x) => x.id === a.active) ? a.active : list[0].id,
          main: list.some((x) => x.id === a.main) ? a.main : list[0].id, list };
      }
    }
  } catch (err) { log('profiles: not read to the end:', String(err && err.message || err)); }
  return profiles;
}
const profileWrites = deferredSave('profiles', 400,
  () => disk.write(profilesFile(), JSON.stringify(profiles, null, 1), { bak: true }), reportProfiles);
const saveProfilesSoon = profileWrites.soon;
const writeProfiles = profileWrites.flush;
/*
 * The game's settings out of a page's storage: only its settings keys, plain strings. Most are plain "settings.*";
 * the controls (camera sensitivity, keys, inversion ...) are per player: "<n>_settings.control...", n = the game's
 * hash of the player's id (Kotlin Long hashCode: low ^ high 32 bits; userPrefix). In a profile those of the account
 * (`key`) are kept as "@settings..." (so a profile fits any account: copies, share codes); other players' are left
 * out. gameOut puts the account's own number back for the page.
 */
// (sound is "settings:audio.*", with a colon, per player like the controls: it was missing from profiles up to 0.1.227)
// (0.2.15: also the key bindings: the game keeps the keys set by hand in the player's own layer as "<n>_keys.<Action>.<i>"
// = "<code>,<ctrl>", and reads them only with "<n>_keys.mapping" = "saved")
const GAME_KEY = /^(settings[.:][\w. -]{1,120}|keys\.([A-Za-z]{1,40}\.\d{1,2}|mapping)|user_changed_graphics_settings|display_battles_as_cards|display_mission_as_cards)$/;
// (what a share code carries of the game's settings: battle, sound, controls; not the graphics (the PC's) nor the rest)
// (0.2.15, his wish: an import from the main account carries the game's BATTLE, SOUND and CONTROLS tabs (the key bindings
// too), not GAME / GRAPHIC; and the battle list's list / cards view, with the Tanki Tweaks switches)
const SHARE_GAME = /^@?(settings(\.(battle|control)\.|:audio\.)|keys\.|display_battles_as_cards$)/;
const shareGame = (g) => Object.fromEntries(Object.entries(g || {}).filter(([k]) => SHARE_GAME.test(k)));
function userPrefix(key) {
  try {
    const id = BigInt('0x' + key);
    return String((Number(id & 0xffffffffn) | 0) ^ (Number((id >> 32n) & 0xffffffffn) | 0));
  } catch { return null; }
}
function cleanGame(prefs, key = null) {
  const out = {};
  if (!prefs || typeof prefs !== 'object') return out;
  const pre = key ? `${userPrefix(key)}_` : null;
  for (const [k, v] of Object.entries(prefs).slice(0, 1500)) {
    if (typeof v !== 'string' || v.length >= 20000) continue;
    if (k[0] === '@' && GAME_KEY.test(k.slice(1))) out[k] = v;
    else if (GAME_KEY.test(k)) out[k] = v;
    else if (pre && k.startsWith(pre) && GAME_KEY.test(k.slice(pre.length))) out[`@${k.slice(pre.length)}`] = v;
  }
  return out;
}
function gameOut(game, key) {
  const pre = userPrefix(key), out = {};
  for (const [k, v] of Object.entries(game || {})) {
    if (k[0] !== '@') out[k] = v;
    else if (pre) out[`${pre}_${k.slice(1)}`] = v;
  }
  return out;
}
/*
 * Game groups a profile OWNS (p.own, part ids gBattle / gControl / gAudio; 0.1.233): written to the page, the
 * storage's keys of those groups go first even when the profile has none of them (a profile at the game's defaults:
 * reset, a fresh account, a code with "(defaults)"). Without it a group only went when the profile had keys of it, so
 * an empty group kept the storage's (= the profile or account used before). Handed to the page inside the game object
 * as the array "tk:clear" (writeGamePrefs; never a stored setting: those are strings).
 */
// (a part's groups of the game's storage; preload's settingsGroup names them the same way)
const GAME_GROUPS = { gBattle: ['settings.battle'], gControl: ['settings.control', 'keys'], gAudio: ['settings:audio'] };
const ownParts = (list) => [...new Set((Array.isArray(list) ? list : []).filter((x) => x in GAME_GROUPS))];
function gameFor(p, key) {
  const out = gameOut(p.game, key);
  if (p.own && p.own.length) out['tk:clear'] = p.own.flatMap((x) => GAME_GROUPS[x] || []);
  return out;
}
const winKey = new Map(); // webContents id -> the account whose profile that window works on
const accWin = new Map(); // webContents id -> the account an account window was opened for
const acctOf = (key) => (key ? loadProfiles().accounts[key] || null : null);
/** An account's selected profile ({ id, name, client, game, saved }), or null. */
const profileOf = (key) => { const a = acctOf(key); return a ? a.list.find((x) => x.id === a.active) || a.list[0] : null; };
const keyOfWin = (wc) => (wc ? winKey.get(wc.id) || accWin.get(wc.id) || null : null);
/** The settings a window works with: its account's profile, or the shared ones (account not known yet). */
function settingsFor(wc) {
  const p = profileOf(keyOfWin(wc));
  return p ? p.client : settings;
}
const nextId = (a) => String(1 + Math.max(0, ...a.list.map((x) => parseInt(x.id, 10) || 0)));
function uniqueName(a, base) {
  const names = new Set(a.list.map((x) => x.name.toLowerCase()));
  if (!names.has(base.toLowerCase())) return base;
  // ("Name (2)", 0.2.14, his wish; a name that has a number already counts on from its base: no "Name (2) (2)")
  const stem = base.replace(/ \(\d+\)$/, '');
  for (let i = 2; ; i++) if (!names.has(`${stem} (${i})`.toLowerCase())) return `${stem} (${i})`;
}
/** An account's first profile (a copy of `client` / `game`). */
function newProfile(key, name, client, game) {
  const a = { name: String(name || '').slice(0, 64), active: '1', main: '1', list: [{ id: '1', name: 'Default', client: freshClient(client || settings), game: cleanGame(game), saved: Date.now() }] };
  loadProfiles().accounts[key] = a;
  saveProfilesSoon();
  log(`profiles: new profile for ${a.name || key}`);
  return a.list[0];
}
/*
 * A NEW account's first profile (his choice, 0.1.227: no copy of the window it came from any more; profiles are shared
 * by code instead): the client's defaults (what it learnt from this PC's game kept: tab names, pictures ...) and of the
 * game's settings only the graphics (the PC's, not the account's: without them the game's speed test ran in a new
 * window and turned the graphics down, 0.1.175). The very first profile ever (no profiles yet: the main account when
 * profiles came) still takes everything: it's the settings you had.
 */
const firstProfileEver = () => Object.keys(loadProfiles().accounts).length === 0;
function freshProfile(key, name, from, game) {
  const base = structuredClone(DEFAULT_SETTINGS);
  for (const k of LEARNT_KEYS) if (from && from[k] != null) base[k] = structuredClone(from[k]);
  const gfx = {};
  for (const [k, v] of Object.entries(game || {})) if (/^settings\.graphics\./.test(k) || k === 'user_changed_graphics_settings') gfx[k] = v;
  const p = newProfile(key, name, base, gfx);
  p.own = Object.keys(GAME_GROUPS); // (the game's defaults: the window's battle / controls / sound keys go)
  return p;
}
/*
 * The parts of a profile a share code can carry (0.1.231, his wish: pick what to share). Client parts by their
 * settings keys (`features` = every other client setting), game parts by their storage keys. A code lists its parts;
 * pasting / importing replaces only those (a part the code has is taken over whole: its keys the code lacks go).
 * Codes made before 0.1.231 have no list: all parts.
 */
const SHARE_PARTS = [
  { id: 'hud', label: 'HUD layouts', keys: ['custom', 'preset', 'presets', 'odFormat', 'toolbar', 'hudWheel'] },
  { id: 'features', label: 'Tanki Tweaks switches', game: /^display_battles_as_cards$/ },
  { id: 'keys', label: 'Tanki Tweaks keys', keys: ['menuKeys', 'spotifyKey', 'spotifyPrevKey', 'spotifyToggleKey', 'spotifyNextKey', 'searchKey', 'presetsKey', 'hudWheelKey', 'hudHideKey', 'friendsKey', 'garageKey', 'historyKey', 'bookmarkKey', 'copyLinkKey', 'accountsKey'] },
  { id: 'battlePresets', label: 'Battle presets', keys: ['battlePresets'] },
  { id: 'gBattle', label: 'Game: battle', game: /^settings\.battle\./ },
  { id: 'gControl', label: 'Game: controls', game: /^(settings\.control\.|keys\.)/ },
  { id: 'gAudio', label: 'Game: sound', game: /^settings:audio\./ },
];
const PART_IDS = SHARE_PARTS.map((x) => x.id);
// The replay quota belongs to the shared folder, including its legacy profile copy.
const LOCAL_KEYS = new Set([...DEVICE_KEYS, ...LEARNT_KEYS, 'replayMax']);
const clientPart = (k) => (SHARE_PARTS.find((x) => x.keys && x.keys.includes(k)) || { id: 'features' }).id;
const gamePart = (k) => (SHARE_PARTS.find((x) => x.game && x.game.test(k.replace(/^@/, ''))) || {}).id || null;
/** What a profile has of each part (the export dialog: HUD layouts / battle presets counted). */
function partsOf(p) {
  const c = p.client || {}, g = Object.keys(p.game || {});
  // (HUD layouts: your own presets, and Normal / Centered only once changed: they're always there)
  const used = (id, x) => !['normal', 'centered'].includes(id)
    || !!(x && ((x.hidden && Object.values(x.hidden).some(Boolean)) || (x.layout && Object.keys(x.layout).length) || x.radar))
    || Object.values(x?.tab?.tabHide || {}).some(Boolean) || Object.keys(x?.tab?.resultColumns || {}).length > 0
    || x?.tab?.battleTimer === false || x?.tab?.tabSides === true || x?.tab?.tabAway === false;
  return SHARE_PARTS.map((x) => ({
    id: x.id, label: x.label,
    n: x.id === 'hud' ? Object.entries(c.presets || {}).filter(([id, v]) => used(id, v)).length : x.id === 'battlePresets' ? (c.battlePresets || []).length
      : x.id in GAME_GROUPS ? g.filter((k) => gamePart(k) === x.id).length : null, // (the game's parts; the switches carry the list view along)
  }));
}
function exportCode(p, parts = PART_IDS) {
  const want = new Set(parts.filter((x) => PART_IDS.includes(x)));
  const client = {};
  for (const [k, v] of Object.entries(p.client || {})) {
    if (LOCAL_KEYS.has(k)) continue;
    if (want.has(clientPart(k))) client[k] = structuredClone(v);
  }
  const game = Object.fromEntries(Object.entries(shareGame(p.game)).filter(([k]) => want.has(gamePart(k))));
  const json = JSON.stringify({ v: 1, name: p.name, parts: [...want], client, game });
  return 'TKPROF1.' + zlib.deflateRawSync(Buffer.from(json, 'utf8'), { level: 9 }).toString('base64url');
}
/*
 * What a full code of the profile carries, in a fixed key order (0.2.14: "Import from main account" greyed out when one of
 * your profiles has exactly the main account's settings already; names, graphics and what the client learnt don't count).
 */
function shareSignature(p) {
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object'
    ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
  // Compare the shareable data directly. Opening a list of 30 profiles used
  // to compress and decompress up to 60 codes on the main thread.
  const clean = cleanCodeClient(p.client), client = {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (LOCAL_KEYS.has(k)) continue;
    client[k] = k in clean ? clean[k] : DEFAULT_SETTINGS[k];
  }
  return JSON.stringify(canon({ client, game: shareGame(cleanGame(p.game)) }));
}
const shareSame = (p, q, signature = shareSignature(q)) => shareSignature(p) === signature;
/** A share code -> { name, parts, client, game } or an error text. */
function importCode(code) {
  const m = /TKPROF1\.([A-Za-z0-9_-]{8,})/.exec(String(code || ''));
  if (!m) return 'That is no profile code';
  let d;
  try { d = JSON.parse(zlib.inflateRawSync(Buffer.from(m[1], 'base64url'), { maxOutputLength: 2e6 }).toString('utf8')); } catch { return 'That profile code is broken'; }
  if (!d || typeof d !== 'object' || d.v !== 1 || typeof d.client !== 'object' || !d.client || Array.isArray(d.client)
    || ('parts' in d && !Array.isArray(d.parts)) || ('game' in d && (!d.game || typeof d.game !== 'object' || Array.isArray(d.game)))) return 'That profile code is broken';
  const game = shareGame(cleanGame(d.game));
  // (a code from before 0.1.231 has no list: all client parts, and the game parts it has keys of: codes before 0.1.228
  // held no sound, and an empty part would be taken as "the game's defaults" and clear yours)
  const parts = Array.isArray(d.parts) ? [...new Set(d.parts.filter((x) => PART_IDS.includes(x)))]
    : PART_IDS.filter((x) => !(x in GAME_GROUPS) || Object.keys(game).some((k) => gamePart(k) === x));
  if (!parts.length) return 'That profile code is empty';
  const name = String(d.name || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40) || 'Imported';
  return { name, parts, client: cleanCodeClient(migrateTabSettings(d.client)), game };
}
/*
 * A code's client settings (codes come from other people; 0.1.235): only settings the client has (DEFAULT_SETTINGS,
 * not learnt / device ones), each of its default's kind (on/off stays on/off, text stays short text); the rest
 * (presets, keys, battle presets, positions ...) plain data only: no odd keys (__proto__ ...), finite numbers, short
 * texts, limited depth and size.
 */
const CODE_KEY = /^[A-Za-z0-9_$-]{1,48}$/;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function cleanData(v, depth, budget) {
  if (budget.n-- <= 0) return undefined;
  if (v === null || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'string') return v.length <= 200 ? v : undefined;
  if (depth <= 0 || typeof v !== 'object') return undefined;
  if (Array.isArray(v)) return v.slice(0, 200).map((x) => cleanData(x, depth - 1, budget)).filter((x) => x !== undefined);
  const o = {};
  for (const [k, x] of Object.entries(v).slice(0, 300)) {
    if (!CODE_KEY.test(k) || BAD_KEYS.has(k)) continue;
    const c = cleanData(x, depth - 1, budget);
    if (c !== undefined) o[k] = c;
  }
  return o;
}
function cleanCodeClient(c) {
  const out = {};
  const budget = { n: 50000 };
  for (const [k, v] of Object.entries(c && typeof c === 'object' && !Array.isArray(c) ? c : {})) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, k) || LOCAL_KEYS.has(k)) continue;
    const def = DEFAULT_SETTINGS[k];
    if (typeof def === 'boolean') { if (typeof v === 'boolean') out[k] = v; continue; }
    if (typeof def === 'string') { if (typeof v === 'string' && v.length <= 64) out[k] = v; continue; }
    if (typeof def === 'number') { if (Number.isFinite(v)) out[k] = v; continue; }
    const x = cleanData(v, 8, budget);
    if (x !== undefined) out[k] = x;
  }
  // (the selected HUD preset must be one of the code's own presets; the page checks it once more)
  const own = out.presets && typeof out.presets === 'object' && !Array.isArray(out.presets) ? out.presets : null;
  if ('preset' in out && !(own && Object.prototype.hasOwnProperty.call(own, out.preset))) delete out.preset;
  return out;
}
/**
 * A profile's settings with a code's parts taken over (base = the profile pasted into, or the one in use for an
 * import). Each part the code carries replaces the base's part whole; the rest stays as it was.
 */
function withCode(base, d) {
  const want = new Set(d.parts);
  const client = structuredClone(base.client || {});
  for (const k of Object.keys(client)) {
    if (LOCAL_KEYS.has(k) || !want.has(clientPart(k))) continue;
    // (a feature switch the code doesn't know yet (made by an older version) keeps its default, not yours)
    if (Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, k)) client[k] = structuredClone(DEFAULT_SETTINGS[k]);
    else delete client[k];
  }
  for (const [k, v] of Object.entries(d.client)) {
    if (LOCAL_KEYS.has(k) || !want.has(clientPart(k))) continue;
    client[k] = structuredClone(v);
  }
  const game = Object.fromEntries(Object.entries(base.game || {}).filter(([k]) => !want.has(gamePart(k))));
  for (const [k, v] of Object.entries(d.game)) if (want.has(gamePart(k))) game[k] = v;
  // (the code's game parts are this profile's now, keys or not: see GAME_GROUPS)
  return { client: freshClient(client), game, own: ownParts([...(base.own || []), ...d.parts]) };
}
const partNames = (parts) => SHARE_PARTS.filter((x) => parts.includes(x.id)).map((x) => x.label.replace(/^Game: /, 'game ').replace(/^Tanki Tweaks /, '')).join(', ');

// --------------------------------------------------- startup switches (pre-ready)

/*
 * userData must be known before reading settings: %APPDATA%\Goku's Tanki Tweaks (the app's name). Up to 0.1.236 it was
 * "Tanki HUD Client" (the project's old name): that folder (settings, profiles, accounts, the game's logins) is moved
 * over once, at a start. If it can't be moved (the old version still running: files in use), this start keeps using
 * it and the next one tries again. An empty new folder in the way (none of our files) is removed first.
 */
const DATA_DIR = path.join(app.getPath('appData'), "Goku's Tanki Tweaks");
const OLD_DATA_DIR = path.join(app.getPath('appData'), 'Tanki HUD Client');
const OUR_FILES = ['hud-settings.json', 'profiles.json', 'accounts.json', 'match-history.json', 'Local Storage', 'Partitions'];
let dataMoved = null; // (for the log: 'moved' | an error text)
function dataDir() {
  if (!fs.existsSync(OLD_DATA_DIR)) return DATA_DIR;
  try {
    if (fs.existsSync(DATA_DIR)) {
      if (OUR_FILES.some((f) => fs.existsSync(path.join(DATA_DIR, f)))) return DATA_DIR; // (already in use: the old one stays as it is)
      fs.rmSync(DATA_DIR, { recursive: true, force: true });
    }
    fs.renameSync(OLD_DATA_DIR, DATA_DIR);
    dataMoved = 'moved';
    return DATA_DIR;
  } catch (err) {
    dataMoved = String(err && err.code || err);
    return OLD_DATA_DIR;
  }
}
app.setPath('userData', dataDir());
crash.early(); // (crash logs: src/crash.js)
// (Windows: an app id of its own, so its taskbar button is its own and shows its window icon, not electron.exe's:
// without one the windows were grouped under Electron and the taskbar kept Electron's icon, 0.2.1)
if (process.platform === 'win32') app.setAppUserModelId('GokusTankiTweaks.Client');
// A window minimized or behind another one keeps running as a game client should (Chromium slows such windows
// down a lot: with two account windows side by side, the one behind fell behind: the end screen came too late,
// white, and the game took it as away). With backgroundThrottling off in the windows (createWindow).
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
settings = loadSettings();

// The keyboard's media keys (play / pause, next ...) left to Windows, so Spotify gets them: Chromium otherwise takes
// them while the client has focus, for media playing in its own pages.
app.commandLine.appendSwitch('disable-features', 'HardwareMediaKeyHandling');
app.commandLine.appendSwitch('force_high_performance_gpu');
if (!settings.vsync) app.commandLine.appendSwitch('disable-frame-rate-limit');

// --------------------------------------------------------------------- log

// hud-log.txt next to the settings: what happened with the game script on each
// load. Started fresh every launch, so it stays small; the session before is kept as hud-log-previous.txt (0.2.19: a
// restart to get something working again wiped what had happened). The live tests (TK_TEST) write hud-log-test.txt.
const logFile = () => path.join(app.getPath('userData'), TEST_MODE ? 'hud-log-test.txt' : 'hud-log.txt');
function log(...parts) {
  const line = `${new Date().toISOString()}  ${parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}\n`;
  try { fs.appendFileSync(logFile(), line); } catch {}
  printLog(line.trim());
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
/*
 * Patching the game script off the main thread, once per script (0.2.17, his find: an F5 in one window froze the mouse in
 * the others for seconds). All patches over the ~10 MB script take ~3.8 s; done here, on the main process's thread that
 * every window's input goes through, everything stood still meanwhile. So:
 * - kept per script address (+ TK_SKIP_PATCHES): further loads (F5, another window) take nothing, not even the download;
 *   a game update brings another address;
 * - the patching itself in a worker thread: patcher.js's text is handed over and run there (no file loading in the
 *   worker: works inside the packed app too); a failing worker: patched here as before.
 * -> { report, body (the patched script, base64 for CDP), cached }
 */
const patchJobs = new Map(); // key -> Promise<{ report, body }>
let patcherSrc = null;
const PATCH_WAIT = 90000;  // (ms; ~4-6 s on a usual PC)
const FETCH_WAIT = 30000;  // (ms without any data)
/*
 * The game's script from its server. Given up when nothing comes for 30 s (not a limit for the whole: a slow line may take
 * minutes), then tried once more. Without it a download that died kept everyone waiting on it, F5 too (the same job).
 */
async function fetchScript(url, headers) {
  const once = async () => {
    const stop = new AbortController();
    let t = null;
    const alive = () => { clearTimeout(t); t = setTimeout(() => stop.abort(new Error(`no data for ${FETCH_WAIT / 1000} s`)), FETCH_WAIT); };
    alive();
    try {
      const res = await net.fetch(url, { headers, signal: stop.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const parts = [];
      for await (const c of res.body) { alive(); parts.push(c); }
      return new TextDecoder().decode(Buffer.concat(parts));
    } finally { clearTimeout(t); }
  };
  try { return await once(); } catch (err) {
    log('game script: download failed, trying once more:', String(err && err.message || err));
    return once();
  }
}
/*
 * The game's names the page script relies on (style classes, screen ids, toString texts: patcher pageNames), read once
 * from preload.js; checked on every new game script with the patches (checkNames): gone ones are logged, F8 shows them.
 */
let pageNamesKept = null;
function pageNamesNow() {
  if (pageNamesKept) return pageNamesKept;
  try { pageNamesKept = pageNames(fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8')); } catch (err) { log('page names:', String(err)); }
  return pageNamesKept;
}
// what = 'applyPatches', or 'replayScript': the replay window's few instead (patcher.js)
const patcherCode = () => { if (patcherSrc == null) patcherSrc = fs.readFileSync(path.join(__dirname, 'patcher.js'), 'utf8'); return patcherSrc; };
function patchInWorker(original, skip, what = 'applyPatches') {
  patcherCode();
  return new Promise((resolve, reject) => {
    const w = new Worker(
      'const { parentPort, workerData } = require("worker_threads");'
      + 'const m = { exports: {} };'
      + 'new Function("module", "exports", "require", workerData.src)(m, m.exports, require);'
      + 'parentPort.postMessage(m.exports[workerData.what](workerData.original, workerData.skip, workerData.names));',
      { eval: true, workerData: { src: patcherSrc, original, skip, what, names: what === 'applyPatches' ? pageNamesNow() : null } },
    );
    let done = false;
    const end = (f, v) => { if (done) return; done = true; clearTimeout(late); f(v); };
    // (a game update one of the patches never gets through: the game without the client's changes instead of a loading screen
    // that never ends; not tried on the main thread then, it would hang there too)
    const late = setTimeout(() => { end(reject, Object.assign(new Error(`not done after ${PATCH_WAIT / 1000} s`), { late: true })); w.terminate().catch(() => {}); }, PATCH_WAIT);
    w.once('message', (r) => { end(resolve, r); w.terminate().catch(() => {}); });
    w.once('error', (e) => end(reject, e));
    w.once('exit', (c) => end(reject, new Error(`patch worker ended (${c})`)));
  });
}
function patchedScript(url, skip, fetchOriginal) {
  const key = `${url}|${skip.join(',')}`;
  const had = patchJobs.get(key);
  if (had) return had.then((r) => ({ ...r, cached: true }));
  const job = (async () => {
    const original = await fetchOriginal();
    let r;
    const t0 = Date.now();
    try { r = await patchInWorker(original, skip); } catch (err) {
      if (err && err.late) throw err;
      log('patch worker failed, patching on the main thread:', String(err && err.message || err));
      r = applyPatches(original, skip, pageNamesNow());
    }
    log(`patching took ${Date.now() - t0} ms (worker)`);
    // (a game update renamed core names: renamed back before patching (patcher toDialect); the ones not found for sure)
    const d = r.dialect;
    if (d && d.renamed && d.renamed.length) log('game update: core names renamed back:', d.renamed.map(([k, n]) => `${n} -> ${k}`).join(', '));
    if (d && d.unsure && d.unsure.length) log('game update: core names not found for sure:', d.unsure.join(', '));
    // (the page's game names: an entry of its own in the report (names: true), F8 shows the gone ones apart from the patches)
    const report = [...r.report];
    const nm = r.names;
    if (nm) {
      const gone = nm.gone || [];
      if (gone.length) log(`game update: ${gone.length} of the ${nm.checked} game names the client looks for are gone:`, gone.map((g) => `${g.kind} ${g.name} (used by: ${g.parts.join(', ')})`).join('; '));
      if (nm.error) log('game names check failed:', nm.error);
      report.push({ id: 'gameNames', label: 'Game parts found by name', ok: !gone.length, names: true, checked: nm.checked,
        parts: [...new Set(gone.flatMap((g) => g.parts))] });
    }
    // Keep the unmodified official build separately. Recording and game startup never wait for disk writes.
    const live = /^https:\/\/s\.eu\.tankionline\.com\/static\/js\/(main\.[0-9a-f]{6,20}\.js)(?:\?|$)/.exec(url);
    if (live && report.some(p => p.id === 'replayRec' && p.ok)) {
      setImmediate(() => preserveReplayBuilds(live[1], original).catch(e => log('replay: game builds not saved:', e.message)));
    }
    return { report, body: Buffer.from(r.code, 'utf8').toString('base64') };
  })();
  patchJobs.set(key, job);
  job.catch(() => patchJobs.delete(key)); // (failed: tried again next time)
  // (only the newest few kept: ~13 MB each)
  while (patchJobs.size > 2) patchJobs.delete(patchJobs.keys().next().value);
  return job.then((r) => ({ ...r, cached: false }));
}

let logStarted = false;
async function interceptGameScript(contents) {
  // (a fresh log for the session: only with the first window, a second one mustn't wipe it)
  if (!logStarted) {
    logStarted = true;
    try { if (fs.statSync(logFile()).size > 0) fs.renameSync(logFile(), logFile().replace(/\.txt$/, '-previous.txt')); } catch {}
    try { fs.writeFileSync(logFile(), ''); } catch {}
    log(`client: ${crash.clientLine()}`);
  }
  try {
    // (at most 5 s: the start must never hang on it)
    await Promise.race([
      contents.session.clearStorageData({ storages: ['serviceworkers'] }),
      new Promise((_, no) => setTimeout(() => no(new Error('timed out after 5 s')), 5000)),
    ]);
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
  // (loads: a page left meanwhile (F5 while the script is still being patched) says nothing about the new one any more: its
  // script can't be handed over, and F8 showed every feature as unavailable)
  let loads = 0;
  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) { loads++; patchReports.set(contents.id, []); }
  });

  dbg.on('detach', (_e, reason) => log('debugger detached:', reason));

  dbg.on('message', async (_event, method, params) => {
    if (method !== 'Fetch.requestPaused') return;
    const { requestId, request } = params;
    if (!GAME_SCRIPT_RE.test(request.url)) {
      dbg.sendCommand('Fetch.continueRequest', { requestId }).catch(() => {});
      return;
    }
    const load = loads;
    const tell = (report) => { if (load === loads) patchReports.set(contents.id, report); };
    try {
      // (testing: TK_SKIP_PATCHES=id,id leaves those patches out, to find out which one causes something)
      const skip = String(process.env.TK_SKIP_PATCHES || '').split(',').map((x) => x.trim()).filter(Boolean);
      const ua = contents.getUserAgent();
      const { report, body, cached } = await patchedScript(request.url, skip, () => fetchScript(request.url, { 'User-Agent': ua }));
      tell(report.map((r) => ({ ...r, script: request.url.split('?')[0].split('/').pop() })));
      log(cached ? 'patched (kept)' : 'patched', request.url, report.map((r) => `${r.id}:${r.skipped ? 'SKIPPED' : r.ok ? 'ok' : r.broke ? 'BROKE THE SCRIPT, left out' : 'FAILED(' + r.matches + ')'}`).join(' '));

      await dbg.sendCommand('Fetch.fulfillRequest', {
        requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { name: 'Access-Control-Allow-Origin', value: '*' },
        ],
        body,
      });
    } catch (err) {
      if (load !== loads || contents.isDestroyed()) { log('game script: the page that asked for it is gone'); return; }
      log('patching failed, loading the original script:', String(err));
      tell([{ id: 'interceptor', label: 'Script interception', ok: false, error: String(err) }]);
      dbg.sendCommand('Fetch.continueRequest', { requestId }).catch(() => {});
    }
  });

  await dbg.sendCommand('Fetch.enable', {
    patterns: [{ urlPattern: GAME_SCRIPT_PATTERN, requestStage: 'Request' }],
  });
  log('interception ready for', GAME_SCRIPT_PATTERN);
}

/*
 * "Downloading assets" (0.2.14, his wish after a friend's first start on a slow line: the game's pictures came one by one,
 * the menus' buttons empty meanwhile): the game's open downloads per session (observers only, nothing held up; the game's
 * service worker fetches without a window, so counted per session), sent to its windows as tk:assets = how many are open
 * while some have taken over a second, else 0. A request open for over a minute isn't counted any more.
 */
// (not 'media', 2026-12-19, his question "why is it always downloading an asset whenever i leave a battle": the log
// named it: the lobby's sound.mp3, played as it comes, so its request stays open for 20 - 40 s though it is read from
// the cache. A song being played is no download to wait for)
const ASSET_TYPES = new Set(['image', 'font', 'script', 'stylesheet', 'xhr', 'other']);
const assetReqs = new Map(); // session -> Map(request id -> started)
// (his question 2026-12-19: "why is it always downloading an asset whenever i leave a battle": the log had only "1
// open". Which file a slow download is, and how it ended: its kind, address without the part after "?", the time;
// 40 lines a start at most)
const assetInfo = new Map(); // request id -> { url, type, slow }
let assetLines = 0;
const assetName = (url) => { try { const u = new URL(url); return `${u.hostname}${u.pathname}`.slice(0, 140); } catch { return '?'; } };
function watchAssets(ses) {
  if (assetReqs.has(ses)) return;
  const open = new Map();
  assetReqs.set(ses, open);
  const filter = { urls: ['https://*.tankionline.com/*'] };
  // (not the game script: the client answers it itself (CDP Fetch), its end may never come here)
  ses.webRequest.onSendHeaders(filter, (d) => {
    if (d.method === 'GET' && ASSET_TYPES.has(d.resourceType) && !GAME_SCRIPT_RE.test(d.url)) { open.set(d.id, Date.now()); assetInfo.set(d.id, { url: d.url, type: d.resourceType, slow: false }); }
  });
  const done = (d) => {
    const at = open.get(d.id), info = assetInfo.get(d.id);
    if (at && info && info.slow) log(`assets: slow one ended after ${Date.now() - at} ms (${d.error || d.statusCode || '?'}${d.fromCache ? ', from the cache' : ''}): ${assetName(info.url)}`);
    open.delete(d.id); assetInfo.delete(d.id);
  };
  ses.webRequest.onCompleted(filter, done);
  ses.webRequest.onErrorOccurred(filter, done);
}
const assetsSent = new Map(); // webContents id -> last count sent
/*
 * Testing, source only: TK_FAKE_ASSETS=1 shows "Downloading assets" without a slow line (a throttled line kept the game
 * from loading at all): from 8 s after the start, 40 files counting down to 0 over 30 s.
 */
const FAKE_ASSETS_AT = process.env.TK_FAKE_ASSETS && fromSource ? Date.now() + 8000 : 0;
function fakeAssets(now) {
  if (!FAKE_ASSETS_AT || now < FAKE_ASSETS_AT) return 0;
  const left = 1 - (now - FAKE_ASSETS_AT) / 30000;
  return left > 0 ? Math.ceil(40 * left) : 0;
}
const assetsLogged = new Set(); // (sessions whose slow downloads were logged)
setInterval(() => {
  if (!app.isReady()) return;
  const now = Date.now();
  const count = new Map();
  for (const [ses, open] of assetReqs) {
    let all = 0, slow = 0;
    for (const [id, at] of open) {
      const info = assetInfo.get(id);
      if (now - at > 60000) { if (info && info.slow) log(`assets: slow one still open after a minute, not counted any more: ${assetName(info.url)}`); open.delete(id); assetInfo.delete(id); continue; }
      all++;
      if (now - at > 1000) {
        slow++;
        if (info && !info.slow && assetLines < 40) { info.slow = true; assetLines++; log(`assets: open for over a second (${info.type}): ${assetName(info.url)}`); }
      }
    }
    count.set(ses, slow ? all : fakeAssets(now));
    // (logged once per session: the notice had something to show)
    if (slow && !assetsLogged.has(ses)) { assetsLogged.add(ses); log(`assets: downloads taking long (${all} open): "Downloading assets" shown`); }
  }
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed() || w === profileWin || replayWindow.is(w)) continue;
    const wc = w.webContents;
    const n = count.get(wc.session) || 0;
    if (assetsSent.get(wc.id) === n) continue;
    assetsSent.set(wc.id, n);
    wc.send('tk:assets', n);
  }
}, 500);

// ------------------------------------------------------------------- window

/*
 * Account windows (the account switcher's "open in a new window"): each account in a window with a session of its
 * own (persist:tkacc-<id>: its own game storage, so the logins don't overwrite each other), its title the account's
 * name. Its saved login goes to its page before the game starts (tk:acc-boot, asked by preload.js).
 */
const bootFor = new Map(); // webContents id -> { hash, twofa }
const partOfWc = new Map(); // webContents id -> its storage's name for the login vault (accounts.js)
ipcMain.on('tk:acc-boot', (event) => {
  if (!fromGame(event)) { event.returnValue = null; return; } // (a saved login: only for the game's own page)
  const b = bootFor.get(event.sender.id) || null;
  bootFor.delete(event.sender.id);
  event.returnValue = b;
});
function openAccountWindow(acc, focusId, opener = null) {
  if (focusId != null) {
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.webContents.id === focusId);
    if (w) { if (w.isMinimized()) w.restore(); w.show(); w.focus(); }
    return null;
  }
  if (!acc || !/^[0-9a-z]+$/i.test(acc.key)) return null;
  // (the account's first time: a fresh profile, the graphics taken over from the opening window)
  if (!profileOf(acc.key)) freshProfile(acc.key, acc.name, settingsFor(opener), cleanGame(acc.prefs, keyOfWin(opener)));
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
// Per window: should Esc end the battle search right now (the page sends it when that changes; preload mmSearchTick)
const mmSearch = new Map(); // webContents id -> true
ipcMain.on('tk:mm-search', (event, on) => {
  if (!fromGame(event)) return;
  if (on) mmSearch.set(event.sender.id, true); else mmSearch.delete(event.sender.id);
});
// (a page loading anew: no search known yet)
app.on('web-contents-created', (_e, wc) => wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) mmSearch.delete(wc.id); }));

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
    title: 'Profile', backgroundColor: '#001926', autoHideMenuBar: true, show: false, ...(keptIcon() ? { icon: keptIcon() } : {}),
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

/*
 * From source: the page script (preload.js) is joined from src/page/ (scripts/build-preload.js) before every page load,
 * so F5 picks up a changed part. An installed client has it built in.
 */
function pageBuild() {
  if (!fromSource) return;
  try { if (require('../scripts/build-preload.js').build()) log('page script built from src/page'); } catch (err) { log('page script build failed:', String(err)); }
}

function createWindow(acc = null) {
  pageBuild();
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    backgroundColor: '#001926',
    title: acc ? `Tanki Online – ${acc.name}` : MAIN_TITLE,
    ...(keptIcon() ? { icon: keptIcon() } : {}), // (the game's icon turned 180°, refreshIcon)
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
  partOfWc.set(contents.id, acc ? `tkacc-${acc.key}` : 'default');
  try { watchAssets(contents.session); } catch (err) { log('assets watch:', String(err)); }
  // (freezes: what the page was doing, into the log; freeze.js)
  try { freeze.stackHeader(contents.session); freeze.watch(contents, { log, win, on: freezeLog }); } catch (err) { log('freeze watch:', String(err)); }
  if (acc) {
    bootFor.set(contents.id, { hash: acc.hash, twofa: acc.twofa || null });
    accWin.set(contents.id, acc.key);
    win.__tkAcc = String(acc.name).slice(0, 40);
    // (keeps the account's name as its title: the game sets "Tanki Online")
    win.on('page-title-updated', (e) => e.preventDefault());
  } else win.on('page-title-updated', (e) => e.preventDefault()); // (the main window too: mainTitle, 0.2.14)

  // (shown when the game page is ready, or after 5 s whatever happens: a start that got stuck before the page loaded
  // left an invisible client running, 0.2.4)
  const showWin = () => { if (!win.isDestroyed() && !win.isVisible()) { win.maximize(); win.show(); } };
  win.once('ready-to-show', showWin);
  setTimeout(showWin, 5000);
  // (the last game window closed: the profile and the replay window go with it, so the client quits)
  const wcId = contents.id;
  win.on('closed', () => {
    winKey.delete(wcId); accWin.delete(wcId); mmSearch.delete(wcId);
    const games = BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w !== profileWin && !replayWindow.is(w));
    if (!games.length) { if (profileWin && !profileWin.isDestroyed()) profileWin.close(); replayWindow.close(); }
  });

  // The game page's process ending on its own (crash, out of memory ...): the reason into the log, and the page loaded
  // again instead of an empty window (seen twice: kicked out of a battle, then only the window's blue; 0.2.5). Its
  // own exit (closing) is no reason to reload. Not more than 3 times a minute: a page that keeps dying stays down.
  const gone = [];
  contents.on('render-process-gone', (_e, d) => {
    log(`page process gone: ${d.reason} (exit code ${d.exitCode})`);
    if (d.reason === 'clean-exit' || win.isDestroyed()) return;
    crash.gone('page', d, contents.id);
    const now = Date.now();
    while (gone.length && now - gone[0] > 60000) gone.shift();
    gone.push(now);
    if (gone.length > 3) { log('page process gone 4 times within a minute: not reloading again'); return; }
    setTimeout(() => { if (!win.isDestroyed() && !contents.isDestroyed()) contents.reload(); }, 1500);
  });
  contents.on('unresponsive', () => log('page not responding'));
  contents.on('responsive', () => log('page responding again'));

  // Game's own fullscreen button / F11.
  // A reload (F5, an account / profile switch, a crashed page loaded again) ends the page's fullscreen as the old page
  // goes: the window stays fullscreen then, and the new page is put back into fullscreen once it has loaded (with a
  // user gesture: a page may only ask for fullscreen after one), so the game knows it again (its F11 button works).
  // Before 0.2.5 every reload left fullscreen.
  let navAt = 0, keepFs = false;
  // (navAt: a reload starting; F5 marks it itself before reloading, so the order of Electron's events doesn't matter)
  contents.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) { navAt = Date.now(); pageBuild(); } });
  contents.on('render-process-gone', () => { navAt = Date.now(); });
  win.on('enter-html-full-screen', () => win.setFullScreen(true));
  win.on('leave-html-full-screen', () => {
    if (Date.now() - navAt < 3000) {
      // (Electron takes the window out of fullscreen right after this itself: set it back a moment later)
      keepFs = true;
      setTimeout(() => { if (!win.isDestroyed() && !win.isFullScreen()) win.setFullScreen(true); }, 60);
      log('fullscreen: kept through the reload');
      return;
    }
    win.setFullScreen(false);
  });
  // (npm run players [-- 12v8], source only: made-up players in Tab and on the end screen of a battle you're alone in)
  if (fromSource && process.argv.includes('--players')) {
    contents.on('dom-ready', () => {
      if (!isTankiSite(contents.getURL())) return;
      contents.executeJavaScript(require('../scripts/fake-players.js').code(process.argv.slice(1))).catch((err) => log('made-up players:', String(err)));
    });
    log(`made-up players: ${require('../scripts/fake-players.js').sizes(process.argv.slice(1)).join(' v ')}`);
  }
  contents.on('did-finish-load', () => {
    if (win.isDestroyed()) return;
    const focused = BrowserWindow.getFocusedWindow();
    syncReplayFocus(win, !!focused && replayWindow.is(focused), true);
    if (!keepFs) return;
    keepFs = false;
    if (!win.isFullScreen()) win.setFullScreen(true);
    // (the element the game had in fullscreen, noted by preload.js; the page itself if unknown)
    contents.executeJavaScript(`(() => { const s = sessionStorage.getItem('tk-fs-el');
      const el = (s && s !== 'html' && document.querySelector(s)) || document.documentElement;
      return el.requestFullscreen().then(() => 'ok', (e) => String(e && e.message)); })()`, true)
      .then((r) => { if (r !== 'ok') log('fullscreen after reload: not restored:', r); })
      .catch((err) => log('fullscreen after reload: not restored:', String(err && err.message || err)));
  });

  // Hotkeys, caught before the game sees them.
  // (Chromium drops EVERY key event after a key press the browser side kept (preventDefault here), releases of other keys
  // included, until the next key press: W held while F9 opened the Spotify panel never got its release, the tank drove on
  // until W was pressed again (his find, DIAG 2026-12-04). So after each kept key a press + release of F24 (bound to
  // nothing) goes to the page: the next real release gets through again.)
  let unblockAt = 0;
  const unblock = () => {
    if (unblockAt) return;
    unblockAt = 1;
    setImmediate(() => {
      unblockAt = 0;
      if (contents.isDestroyed()) return;
      try {
        contents.sendInputEvent({ type: 'keyDown', keyCode: 'F24' });
        contents.sendInputEvent({ type: 'keyUp', keyCode: 'F24' });
      } catch (err) { log('keys unblock:', String(err && err.message || err)); }
    });
  };
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F24') return;
    const pd = event.preventDefault.bind(event);
    event = { preventDefault: () => { pd(); unblock(); } };
    // (a battle search running and the page says Esc should end it (mmSearch): caught here, before the page and before
    // the browser itself, which would leave fullscreen on Esc; the page then presses the search's Cancel. 0.2.5)
    if (input.key === 'Escape' && mmSearch.get(contents.id)) {
      event.preventDefault();
      if (!input.isAutoRepeat) contents.send('tk:mm-esc');
      return;
    }
    const key = input.key.toLowerCase();
    const ws = settingsFor(contents);
    // Ctrl+F10 / F11 / F12 (default): Spotify previous / play-pause / next (before F11's fullscreen and F12's console)
    const sk = spotifyHotkey(input, ws, contents.id);
    if (sk) {
      event.preventDefault();
      if (!input.isAutoRepeat) playSpotifyKey(contents, sk);
      return;
    }
    // (held down: once. F5 held reloaded the game, and logged in, many times a second; the menu key opened and closed it)
    const held = !!input.isAutoRepeat;
    if (isMenuKey(input, ws, contents.id)) {
      event.preventDefault();
      if (!held) contents.send('tk:toggle-menu');
    } else if (isSpotifyKey(input, ws, contents.id)) {
      event.preventDefault();
      if (!held) { replayWindow.closeSpotify(); contents.send('tk:toggle-spotify'); }
    } else if (input.key === 'F5' || (input.control && key === 'r' && !input.shift)) {
      event.preventDefault();
      if (held) return;
      navAt = Date.now(); // (a reload: fullscreen stays, see leave-html-full-screen)
      // (a frozen page: a reload waits for it, so F5 did nothing (his report, 0.2.25): its process is ended, then it's
      // loaded again like after a crash (render-process-gone above))
      if (freeze.frozen(contents.id)) { log('F5 on a frozen page: its process ended, loading again'); crash.f5(contents.id); contents.forcefullyCrashRenderer(); } else contents.reload();
    } else if (input.key === 'F12' || (input.control && input.shift && key === 'i')) {
      event.preventDefault();
      if (!held) contents.toggleDevTools();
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

  // (the window may be closed meanwhile: loading into it then was an error nobody caught = Electron's message box)
  const loadGame = () => { if (!win.isDestroyed() && !contents.isDestroyed()) contents.loadURL(gameUrl(settingsFor(contents))).catch(() => {}); }; // (a failed load: did-fail-load)

  // No internet / server down: show a note and retry.
  let retry, offlinePage;
  contents.on('did-start-navigation', (nav) => {
    if (nav.isMainFrame && !nav.isSameDocument && nav.url !== offlinePage) clearTimeout(retry);
  });
  contents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = navigation aborted, harmless
    clearTimeout(retry);
    log('game page load failed', code, 'retrying in 5 s');
    const page = `data:text/html;charset=utf-8,${encodeURIComponent(
      `<body style="background:#001926;color:#cfe3ef;font:16px sans-serif;display:grid;place-items:center;height:100vh;margin:0">
       <div>Can't reach Tanki Online (${desc}). Retrying in 5 seconds…</div></body>`)}`;
    offlinePage = page;
    if (url !== page) contents.loadURL(page).catch(() => {});
    retry = setTimeout(loadGame, 5000);
  });

  interceptGameScript(contents)
    .catch((err) => log('interception setup failed:', String(err)))
    .finally(loadGame);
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
// (the replay window shows the game's page too, with a battle out of a file: nothing is answered there)
const fromGame = (event) => !!(event && event.senderFrame && isGamePage(event.senderFrame.url) && !replayWindow.is(event.sender));

/*
 * A page starts (also on F5 / an account switch): its settings. info = { hash: the game's saved login in its
 * storage, game: the game's settings in its storage }. The account: an account window's own; otherwise the saved
 * account with that login, else the one this window had, else the main window's last one. -> { settings, game,
 * key }: game = settings to write into the page's storage before the game starts (null: keep the storage's).
 * The same account as before in this window (F5): the storage is the newest, it goes into the profile. Another
 * one (a switch, a new window): the old one's storage is saved into the old profile, the new profile is written.
 */
ipcMain.on('tk:settings-get', (event, info) => {
  const wc = event.sender;
  if (!fromGame(event)) { event.returnValue = { settings, game: null, key: null }; return; }
  const hash = info && typeof info.hash === 'string' ? info.hash : null;
  const prev = winKey.get(wc.id) || null;
  // (a saved login of a known account first: an account window can be switched to another account inside it; then it
  // is that account's window from now on)
  const hashKey = hash ? accounts.keyOfHash(hash) : null;
  if (hashKey && accWin.has(wc.id) && accWin.get(wc.id) !== hashKey) moveAccWin(wc, hashKey);
  const key = hashKey || accWin.get(wc.id) || prev || loadProfiles().last || null;
  const storeOf = (k) => (info && info.game ? cleanGame(info.game, k) : null);
  if (prev && info && info.game && profileOf(prev)) { profileOf(prev).game = storeOf(prev); saveProfilesSoon(); }
  const from = settingsFor(wc); // (before the window moves to `key`: what it had)
  let game = null;
  if (key) {
    winKey.set(wc.id, key);
    if (!accWin.has(wc.id) && loadProfiles().last !== key) { profiles.last = key; saveProfilesSoon(); }
    const p = profileOf(key);
    if (!p && firstProfileEver()) newProfile(key, accounts.nameOf(key), from, storeOf(prev || key)); // (your settings so far)
    else if (!p) game = gameFor(freshProfile(key, accounts.nameOf(key), from, storeOf(prev || key)), key); // (a new account: fresh)
    else if (key !== prev) game = gameFor(p, key);
  }
  // (vsync belongs to the PC: the game asks for it)
  event.returnValue = { defaults: DEFAULT_SETTINGS, settings: { ...settingsFor(wc), vsync: settings.vsync }, game, key, pid: key && profileOf(key) ? profileOf(key).id : null };
});

/*
 * The page knows who is logged in (key = the account's id): normally the account it started with. If not (a new
 * login, or the saved login pass had changed): that account's profile from now on. It has one: its game settings
 * go back to the page, which writes them and starts once more ({ reload, game }); none yet: a fresh one (freshProfile;
 * the very first profile ever: this window's settings). -> 'ok' | { reload, game, settings }
 */
ipcMain.handle('tk:profile-bind', (event, key, name, game) => {
  if (!fromGame(event) || typeof key !== 'string' || !/^[0-9a-z]{1,32}$/i.test(key)) return null;
  const wc = event.sender;
  const cur = winKey.get(wc.id) || null;
  try { mainTitle(wc); } catch { /* only the title */ }
  if (!accWin.has(wc.id) && loadProfiles().last !== key) { profiles.last = key; saveProfilesSoon(); }
  const a = acctOf(key);
  if (cur === key && a) {
    if (name && a.name !== name) { a.name = String(name).slice(0, 64); saveProfilesSoon(); }
    return { ok: true, pid: profileOf(key).id };
  }
  const from = settingsFor(wc);
  const fresh = freshPending.delete(wc.id);
  winKey.set(wc.id, key);
  if (accWin.has(wc.id) && accWin.get(wc.id) !== key) moveAccWin(wc, key, name);
  if (!a && firstProfileEver()) return { ok: true, pid: newProfile(key, name, from, cleanGame(game, key)).id };
  // (a new account whose settings the page took before the login (tk:profile-pre): its fresh profile, no new start)
  if (!a && fresh) {
    const np = freshProfile(key, name, from, cleanGame(game, key));
    log(`profiles: ${name || key} is new here: a fresh profile, taken before the login`);
    return { ok: true, pid: np.id };
  }
  // (a new account logged in here: its fresh profile, and the page starts again with it)
  if (!a) {
    const np = freshProfile(key, name, from, cleanGame(game, key));
    log(`profiles: ${name || key} is new here: a fresh profile, starting again`);
    return { reload: true, game: gameFor(np, key), pid: np.id, settings: { ...np.client, vsync: settings.vsync } };
  }
  const p = profileOf(key);
  log(`profiles: this window is ${a.name || key} (started as ${cur ? (acctOf(cur) || {}).name || cur : 'unknown'}): its profile`);
  // (its client settings too: if the page can't start again right now it takes them over, so its next save doesn't put
  // the other account's settings into this profile)
  return { reload: true, game: gameFor(p, key), pid: p.id, settings: { ...p.client, vsync: settings.vsync } };
});
/*
 * Logging in on the game's password form (0.2.15, his wish: one loading screen, not two): the page sends the name
 * typed when the login is about to go out. A known account (a profile here, or saved in the switcher) other than the
 * window's: the window is that account's from now on, and its profile comes back ({ game, settings, key, pid }) to be
 * written BEFORE the game logs in (it reads the player's own settings only after the login: it needs the player id).
 * The bind after the login then finds it right: no second start. Unknown (a new account, an e-mail): null, as before.
 */
// (a name not known here (a new account, or an e-mail): the page takes a new account's settings now (the defaults; the
// game's groups cleared, its graphics kept) and the bind makes its fresh profile out of that, no second start either.
// Until then the window's client settings aren't saved (they'd go to the account it had). webContents id -> true)
const freshPending = new Map();
app.on('web-contents-created', (_e, wc) => wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) freshPending.delete(wc.id); }));
ipcMain.on('tk:profile-pre', (event, name) => {
  event.returnValue = null;
  if (!fromGame(event) || typeof name !== 'string') return;
  const nm = name.trim().toLowerCase().slice(0, 64);
  if (!nm) return;
  const all = loadProfiles().accounts;
  const key = Object.keys(all).find((k) => String(all[k].name || '').toLowerCase() === nm) || accounts.keyOfName(nm);
  const p = key ? profileOf(key) : null;
  const wc = event.sender;
  if (!p) {
    freshPending.set(wc.id, true);
    const base = structuredClone(DEFAULT_SETTINGS);
    const from = settingsFor(wc);
    for (const k of LEARNT_KEYS) if (from && from[k] != null) base[k] = structuredClone(from[k]);
    log('profiles: logging in with a name not known here: a new account\'s settings before the game logs in');
    event.returnValue = { fresh: true, clear: Object.values(GAME_GROUPS).flat(), settings: { ...base, vsync: settings.vsync } };
    return;
  }
  // (the same account as the window's: nothing, unless a new account's settings were taken meanwhile)
  if (winKey.get(wc.id) === key && !freshPending.has(wc.id)) return;
  freshPending.delete(wc.id);
  winKey.set(wc.id, key);
  if (accWin.has(wc.id) && accWin.get(wc.id) !== key) moveAccWin(wc, key, acctOf(key).name);
  if (!accWin.has(wc.id) && loadProfiles().last !== key) { profiles.last = key; saveProfilesSoon(); }
  log(`profiles: logging in as ${acctOf(key).name || key}: its profile before the game logs in`);
  event.returnValue = { game: gameFor(p, key), pid: p.id, key, settings: { ...p.client, vsync: settings.vsync } };
});
/*
 * The main window's title: always just "Tanki Online", from the start (0.2.17). 0.2.14-0.2.16 had "Tanki Online – <name>
 * (Main)" (set after the login): Medal knows the game by that exact title, so it no longer recognised the client and a
 * custom game entry lost it at every start when the title changed. Kept in place (the game sets its own title: the page's
 * title change is prevented); account windows keep "Tanki Online – <name>" (Medal records only the main window).
 */
const MAIN_TITLE = 'Tanki Online';
function mainTitle(wc) {
  const w = BrowserWindow.fromWebContents(wc);
  if (!w || w.isDestroyed() || accWin.has(wc.id)) return;
  if (w.getTitle() !== MAIN_TITLE) w.setTitle(MAIN_TITLE);
}
/** An account window now runs another account (switched inside it): its account, name and title follow. */
function moveAccWin(wc, key, name) {
  accWin.set(wc.id, key);
  const w = BrowserWindow.fromWebContents(wc);
  const nm = String(name || accounts.nameOf(key) || '').slice(0, 40);
  if (w && !w.isDestroyed() && nm) { w.__tkAcc = nm; w.setTitle(`Tanki Online – ${nm}`); }
}

// The game's settings of a page (sent when they change, and when the page closes): into its account's profile.
ipcMain.on('tk:profile-game', (event, key, pid, game, seq) => {
  if (!fromGame(event) || typeof key !== 'string' || winKey.get(event.sender.id) !== key) return;
  const p = profileOf(key);
  if (!p || p.id !== pid) return; // (a page still on the profile it switched away from)
  const g = cleanGame(game, key);
  if (JSON.stringify(g) === JSON.stringify(p.game)) { profSaved(event.sender, p, [], seq); return; }
  p.game = g; p.saved = Date.now();
  saveProfilesSoon();
  profSaved(event.sender, p, null, seq);
});
/*
 * Each save of the selected profile is answered (tk:prof-saved): the page's "Saving… / Saved to <profile>" note.
 * changed = a setting really changed (not only what the client learns or where its windows were dragged).
 */
const QUIET_KEYS = new Set([...LEARNT_KEYS, 'menu', 'toolbar']);
function profSaved(wc, p, changed = null, seq) {
  const real = !changed || changed.some((k) => !QUIET_KEYS.has(k));
  const old = profileAcks.get(wc.id);
  profileAcks.set(wc.id, { wc, p, seq, changed: real || (old?.p === p && old.changed) });
  if (!profileWrites.pending()) reportProfiles(true);
}
function reportProfiles(ok) {
  for (const [id, ack] of profileAcks) {
    const { wc, p, changed, seq } = ack;
    if (wc.isDestroyed() || profileOf(keyOfWin(wc)) !== p) { profileAcks.delete(id); continue; }
    if (ok) profileAcks.delete(id);
    else if (ack.warned) continue;
    else ack.warned = true;
    const info = { pid: p.id, name: p.name, changed };
    if (Number.isSafeInteger(seq)) info.seq = seq;
    if (!ok) info.failed = true;
    try { wc.send('tk:prof-saved', info); } catch { /* window closing */ }
  }
}

ipcMain.on('tk:settings-set', (event, next, target) => {
  if (!fromGame(event) || !next || typeof next !== 'object') return;
  if (freshPending.has(event.sender.id)) return; // (a new account's settings, not the window's account's: see tk:profile-pre)
  const key = keyOfWin(event.sender);
  const p = profileOf(key);
  if (target && (target.key !== key || target.pid !== (p?.id ?? null))) return;
  const before = p ? p.client : settings;
  const after = { ...before, ...next, version: 2 };
  if (p) { for (const k of DEVICE_KEYS) delete after[k]; } else after.vsync = settings.vsync;
  if (after.presets) { delete after.hidden; delete after.layout; delete after.radar; } // old 0.1.x format
  const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
  if (!changed.length) { if (p) profSaved(event.sender, p, [], target?.seq); return; }
  if (p) { p.client = after; p.saved = Date.now(); saveProfilesSoon(); profSaved(event.sender, p, changed, target?.seq); } else { settings = after; saveSettingsSoon(); }
  // (other windows on the same settings take them over: each keeps a copy and saves it whole, an old copy would
  // undo this change)
  for (const w of BrowserWindow.getAllWindows()) {
    if (w.isDestroyed() || w.webContents.id === event.sender.id || w === profileWin || replayWindow.is(w)) continue;
    if (keyOfWin(w.webContents) === key || (!p && !profileOf(keyOfWin(w.webContents)))) w.webContents.send('tk:settings', after);
  }
  if (changed.includes('muteAway')) awaySoon();
});

/*
 * The profile manager (preload.js, in the game's settings, GAME tab): an account's profiles. Changing to another
 * profile: `game` = the game's settings in the page now (saved into the profile it leaves), the answer's game =
 * the new profile's (the page writes them and starts again: the game reads its settings only at its start).
 */
const profAcct = (event) => (fromGame(event) ? acctOf(keyOfWin(event.sender)) : null);
const profView = (a) => ({ name: a.name, active: a.active, main: a.main || (a.list[0] && a.list[0].id), list: a.list.map((x) => ({ id: x.id, name: x.name, saved: x.saved })) });
function profLeave(a, game, key) {
  const cur = a.list.find((x) => x.id === a.active);
  if (cur && game) { cur.game = cleanGame(game, key); cur.saved = Date.now(); }
}
ipcMain.handle('tk:prof-list', (e) => {
  const a = profAcct(e);
  if (!a) return null;
  // (the starred main account, when it isn't this one and has settings here: "Import from main account")
  const mk = accounts.mainKey();
  const fromMain = mk && mk !== keyOfWin(e.sender) && profileOf(mk) ? (acctOf(mk).name || accounts.nameOf(mk) || 'main account') : null;
  const src = fromMain && profileOf(mk);
  const signature = src && shareSignature(src);
  const fromMainHave = src ? a.list.find(x => shareSame(x, src, signature))?.name || null : null;
  return { ...profView(a), fromMain, fromMainHave,
    source: src && { key: mk, id: src.id, name: src.name, parts: partsOf(src) } };
});
ipcMain.handle('tk:prof-select', (e, id, game) => {
  const a = profAcct(e);
  const p = a && a.list.find((x) => x.id === id);
  if (!p) return null;
  if (a.active === id) return { same: true };
  profLeave(a, game, keyOfWin(e.sender));
  a.active = id;
  saveProfilesSoon();
  log(`profiles: ${a.name || 'account'} uses "${p.name}"`);
  return { game: gameFor(p, keyOfWin(e.sender)), pid: p.id };
});
// (a new profile: a copy of the one in use, and selected: nothing changes until you change something)
ipcMain.handle('tk:prof-new', (e, game) => {
  const a = profAcct(e);
  if (!a || a.list.length >= 30) return null;
  profLeave(a, game, keyOfWin(e.sender));
  const cur = profileOf(keyOfWin(e.sender));
  const p = { id: nextId(a), name: uniqueName(a, `Profile ${a.list.length + 1}`), client: freshClient(cur.client), game: structuredClone(cur.game), own: [...(cur.own || [])], saved: Date.now() };
  a.list.push(p);
  a.active = p.id;
  saveProfilesSoon();
  return { ...profView(a), pid: p.id };
});
ipcMain.handle('tk:prof-rename', (e, id, name) => {
  const a = profAcct(e);
  const p = a && a.list.find((x) => x.id === id);
  const n = typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  if (!p || !n) return a ? profView(a) : null;
  if (n.toLowerCase() !== p.name.toLowerCase() && a.list.some((x) => x !== p && x.name.toLowerCase() === n.toLowerCase())) return { ...profView(a), error: 'A profile has that name already' };
  p.name = n;
  saveProfilesSoon();
  return profView(a);
});
ipcMain.handle('tk:prof-delete', (e, id) => {
  const a = profAcct(e);
  if (!a || a.list.length < 2 || !a.list.some((x) => x.id === id)) return null;
  const was = a.active === id;
  a.list = a.list.filter((x) => x.id !== id);
  // (the main profile deleted: the first one is the main one now; the one in use deleted: back to the main one)
  if (!a.list.some((x) => x.id === a.main)) a.main = a.list[0].id;
  if (was) a.active = a.main;
  saveProfilesSoon();
  const next = a.list.find((x) => x.id === a.active);
  return was ? { ...profView(a), game: gameFor(next, keyOfWin(e.sender)), pid: a.active, reload: true } : profView(a);
});
// (the account's main profile, 0.2.14, his wish: a star on one of them)
ipcMain.handle('tk:prof-main', (e, id) => {
  const a = profAcct(e);
  if (!a || !a.list.some((x) => x.id === id)) return a ? profView(a) : null;
  a.main = id;
  saveProfilesSoon();
  return profView(a);
});
// (the list's order, dragged by its grip, 0.2.14: ids in the new order, exactly the account's profiles)
ipcMain.handle('tk:prof-order', (e, ids) => {
  const a = profAcct(e);
  if (!a || !Array.isArray(ids) || ids.length !== a.list.length) return a ? profView(a) : null;
  const by = new Map(a.list.map((x) => [x.id, x]));
  const next = ids.map((id) => by.get(id));
  if (next.some((x) => !x) || new Set(ids).size !== ids.length) return profView(a);
  a.list = next;
  saveProfilesSoon();
  return profView(a);
});
// (the share dialog: which parts the profile has)
ipcMain.handle('tk:prof-parts', (e, id) => {
  const a = profAcct(e);
  const p = a && a.list.find((x) => x.id === id);
  return p ? partsOf(p) : null;
});
ipcMain.handle('tk:prof-export', (e, id, parts, look) => {
  const a = profAcct(e);
  const p = a && a.list.find((x) => x.id === id);
  if (!p) return null;
  const want = Array.isArray(parts) ? parts : PART_IDS;
  if (!want.some((x) => PART_IDS.includes(x))) return null;
  const code = exportCode(p, want);
  if (look !== true) clipboard.writeText(code); // (look = the share panel's live box, 0.2.14: not copied)
  return code;
});
/*
 * A share code (the page's paste box; the clipboard if none) INTO an existing profile: its settings replaced by the code's, its name kept (0.1.227: so a
 * new account's "Profile 1" can get your setup without an extra profile). The one in use: the page starts again with
 * it (`game` = the page's game settings now, saved into it first like any change of profile).
 */
function selectedCode(d, selected) {
  if (typeof d === 'string' || selected === undefined) return d;
  const parts = Array.isArray(selected) ? d.parts.filter(k => selected.includes(k)) : [];
  return parts.length ? { ...d, parts } : 'Pick at least one section';
}
ipcMain.handle('tk:prof-preview', (e, code) => {
  if (!profAcct(e) || typeof code !== 'string') return { error: 'Not ready yet' };
  const d = importCode(code.slice(0, 200000));
  if (typeof d === 'string') return { error: d };
  return { name: d.name, parts: partsOf(d).filter(p => d.parts.includes(p.id)) };
});
ipcMain.handle('tk:prof-paste', async (e, id, game, code, selected) => {
  const a = profAcct(e);
  const p = a && a.list.find((x) => x.id === id);
  if (!p) return { error: 'Not ready yet' };
  const d = selectedCode(importCode(typeof code === 'string' ? code.slice(0, 200000) : String((await clipboard.readText()) ?? '')), selected);
  if (typeof d === 'string') return { error: d };
  if (a !== profAcct(e) || !a.list.includes(p)) return { error: 'The profile changed. Open it again.' };
  const key = keyOfWin(e.sender);
  const active = a.active === id;
  if (active) profLeave(a, game, key);
  Object.assign(p, withCode(p, d));
  p.saved = Date.now();
  saveProfilesSoon();
  log(`profiles: a code pasted into "${p.name}" of ${a.name || 'account'} (${d.parts.join(' ')})`);
  return active ? { ...profView(a), game: gameFor(p, key), pid: p.id, reload: true } : { ...profView(a), pasted: p.name, parts: partNames(d.parts) };
});
/*
 * Reset (0.1.233, his wish): the picked parts of a profile back to the defaults (the client's DEFAULT_SETTINGS, the
 * game's own defaults = none of its keys, the group owned so the page's storage drops them). Graphics never (the PC's).
 * The one in use: the page starts again with it, as after a paste.
 */
ipcMain.handle('tk:prof-reset', (e, id, parts, game) => {
  const a = profAcct(e);
  const p = a && a.list.find((x) => x.id === id);
  if (!p) return { error: 'Not ready yet' };
  const want = (Array.isArray(parts) ? parts : []).filter((x) => PART_IDS.includes(x));
  if (!want.length) return { error: 'Nothing picked' };
  const key = keyOfWin(e.sender);
  const active = a.active === id;
  if (active) profLeave(a, game, key);
  Object.assign(p, withCode(p, { parts: want, client: {}, game: {} }));
  // (everything reset: the name too, "Profile <its place in the list>" (0.2.15, his wish); a partial reset keeps it)
  const was = p.name;
  if (PART_IDS.every((x) => want.includes(x))) p.name = uniqueName({ list: a.list.filter((x) => x !== p) }, `Profile ${a.list.indexOf(p) + 1}`);
  p.saved = Date.now();
  saveProfilesSoon();
  log(`profiles: "${was}" of ${a.name || 'account'} reset (${want.join(' ')})${p.name !== was ? `, now "${p.name}"` : ''}`);
  return active ? { ...profView(a), game: gameFor(p, key), pid: p.id, reload: true } : { ...profView(a), reset: partNames(want) };
});
// (a code (the page's paste box; the clipboard if none): a new profile of this account, selected; what a code doesn't carry
// stays as in yours)
ipcMain.handle('tk:prof-import', async (e, game, code, selected) => {
  const a = profAcct(e);
  if (!a) return { error: 'Not ready yet' };
  if (a.list.length >= 30) return { error: 'Too many profiles (30)' };
  const d = selectedCode(importCode(typeof code === 'string' ? code.slice(0, 200000) : String((await clipboard.readText()) ?? '')), selected);
  if (typeof d === 'string') return { error: d };
  if (a !== profAcct(e) || a.list.length >= 30) return { error: 'The profile list changed. Open it again.' };
  profLeave(a, game, keyOfWin(e.sender));
  const cur = profileOf(keyOfWin(e.sender));
  const p = { id: nextId(a), name: uniqueName(a, d.name), ...withCode(cur, d), saved: Date.now() };
  a.list.push(p);
  a.active = p.id;
  saveProfilesSoon();
  log(`profiles: "${p.name}" imported for ${a.name || 'account'}`);
  return { ...profView(a), game: gameFor(p, keyOfWin(e.sender)), pid: p.id, reload: true };
});

/*
 * "Import from main account" (0.2.14, his wish; the profiles' bottom bar, not on the main account itself): the starred
 * main account's selected profile becomes a new profile here, in use, like "Import code" with all parts: HUD, switches,
 * keys, battle presets, the game's battle / controls / sound. Not the graphics (withCode: this PC's, yours stay) nor
 * what the client learnt.
 */
ipcMain.handle('tk:prof-from-main', (e, game, into, selected, source) => {
  const a = profAcct(e);
  if (!a) return { error: 'Not ready yet' };
  // Both destinations get an "Imported from ..." name.
  const replace = into === 'current';
  if (!replace && a.list.length >= 30) return { error: 'Too many profiles (30)' };
  const mk = accounts.mainKey();
  const me = keyOfWin(e.sender);
  if (!mk) return { error: 'No main account (star one in the account switcher)' };
  if (mk === me) return { error: 'This is the main account' };
  const src = profileOf(mk);
  if (!src) return { error: 'The main account has no settings here yet' };
  if (source && (source.key !== mk || source.id !== src.id)) return { error: 'The main profile changed. Reopen settings.' };
  const d = selectedCode({ client: cleanCodeClient(src.client), game: shareGame(cleanGame(src.game)), parts: PART_IDS }, selected);
  if (typeof d === 'string') return { error: d };
  profLeave(a, game, me);
  const cur = profileOf(me);
  const from = acctOf(mk).name || accounts.nameOf(mk) || 'Main account';
  if (replace) {
    Object.assign(cur, withCode(cur, d));
    // (named after where it came from, as a new one, 0.2.15, his wish)
    cur.name = uniqueName({ list: a.list.filter((x) => x !== cur) }, `Imported from ${from}`.slice(0, 40));
    cur.saved = Date.now();
    saveProfilesSoon();
    log(`profiles: settings of the main account (${from}) into "${cur.name}" of ${a.name || 'account'}`);
    return { ...profView(a), game: gameFor(cur, me), pid: cur.id, reload: true };
  }
  // ("Imported from <name>", 0.2.15, his wish; taken: "(2)" ...)
  const p = { id: nextId(a), name: uniqueName(a, `Imported from ${from}`.slice(0, 40)), ...withCode(cur, d), saved: Date.now() };
  a.list.push(p);
  a.active = p.id;
  saveProfilesSoon();
  log(`profiles: settings of the main account (${from}) imported as "${p.name}" for ${a.name || 'account'}`);
  return { ...profView(a), game: gameFor(p, me), pid: p.id, reload: true };
});

// The menu key(s), set in the game's Controls settings (default F8). A key that
// types something is left alone while a text field has focus (chat, names),
// and none is caught while a key slot is waiting for a new key.
// (per window, 0.3.0, and over when its page goes: F5 while a key slot waited left F8 / F9 dead until a key was set again)
const typing = new Set();       // webContents ids
const keyListening = new Set();
app.on('web-contents-created', (_e, wc) => {
  const over = () => { typing.delete(wc.id); keyListening.delete(wc.id); };
  wc.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) over(); });
  wc.on('render-process-gone', over);
  wc.on('destroyed', over);
});
const flag = (set) => (e, v) => { if (v) set.add(e.sender.id); else set.delete(e.sender.id); };
ipcMain.on('tk:pong', (e, m) => { if (fromGame(e)) freeze.pong(e.sender.id, m); });
ipcMain.on('tk:typing', flag(typing));
ipcMain.on('tk:keys-listening', flag(keyListening));
// (set here at once for the hotkeys, and saved here too: the page's settings-set that follows then sees no change and
// saved nothing, so a key changed on its own came back after a restart)
const saveFor = (wc) => { if (profileOf(keyOfWin(wc))) saveProfilesSoon(); else saveSettingsSoon(); };
ipcMain.on('tk:menu-keys', (e, keys) => { if (fromGame(e) && Array.isArray(keys)) { settingsFor(e.sender).menuKeys = keys.slice(0, 3); saveFor(e.sender); } });
ipcMain.on('tk:spotify-binding', (e, key) => { if (fromGame(e)) { settingsFor(e.sender).spotifyKey = key && typeof key.code === 'string' ? key : null; saveFor(e.sender); } });
const TYPES = /^(Key|Digit|Numpad|Backquote|Minus|Equal|Bracket|Backslash|Semicolon|Quote|Comma|Period|Slash|Space|IntlBackslash)/;
function isMenuKey(input, s = settings, id = 0) {
  if (keyListening.has(id)) return false;
  const keys = Array.isArray(s.menuKeys) ? s.menuKeys : [{ code: 'F8' }];
  return keys.some((k) => k && k.code === input.code
    && !!k.ctrl === !!input.control && !!k.alt === !!input.alt && !!k.shift === !!input.shift
    && !(typing.has(id) && !k.ctrl && !k.alt && TYPES.test(k.code)));
}

// Match history: the battles the page recorded, newest first, the last HISTORY_MAX
// (match-history.json next to the settings). The page sends a battle again while it goes on
// (same key: replaced) and once more at its end.
const HISTORY_MAX = 300;
// A test login can automatically reconnect before the lobby fixture runs.
// Seed from the user's history but keep every test write in the scratch folder.
const testReplayRoot = TEST_MODE && path.isAbsolute(process.env.TK_TEST_REPLAY_ROOT || '') && process.env.TK_TEST_REPLAY_ROOT;
const replayRoot = () => testReplayRoot || app.getPath('userData');
const historyFile = () => path.join(replayRoot(), 'match-history.json');
let history = null;
function loadHistory() {
  if (history) return history;
  history = disk.read(historyFile(), Array.isArray) ||
    (testReplayRoot && disk.read(path.join(app.getPath('userData'), 'match-history.json'), Array.isArray)) || [];
  return history;
}
const historyWrites = deferredSave('match history', 500, () => disk.write(historyFile(), JSON.stringify(history), { bak: true, sync: false }));
const saveHistorySoon = historyWrites.soon;
/** What still waits to be written, now (the client closes or starts again). */
function saveNow() {
  settingsWrites.close();
  profileWrites.close();
  historyWrites.close();
  replays.finishAll();
  replays.dropPending(); // (Manual: a recording nobody kept is discarded as the client closes)
}
// Invitation history lives only in this process. A profile can be shared by several
// accounts, so require the signed-in account on this particular game window.
const sessionInvites = new Map();
ipcMain.handle('tk:invites', (e, account, entry) => {
  if (!fromGame(e) || !account || winKey.get(e.sender.id) !== account) return null;
  const rows = sessionInvites.get(account) || [];
  if (!entry) return rows;
  const { battle, name, map, mode, priv } = entry;
  if (typeof battle !== 'string' || !/^[0-9a-f]{1,16}$/.test(battle)) return null;
  if (entry.finished === true) {
    for (const row of rows) if (row.battle === battle) row.finished = true;
    return true;
  }
  if (![name, map, mode].every(v => typeof v === 'string' && v.length <= 160) || !name.trim()) return null;
  // Name lookups and profile binding may finish out of order. Keep genuine
  // re-invites separate, even when the sender and battle are unchanged.
  const now = Date.now();
  const at = Number.isSafeInteger(entry.at) && entry.at > 0 && entry.at <= now ? entry.at : now;
  const index = rows.findIndex(row => row.at <= at);
  const row = { id: rows.length + 1, battle, name, map, mode, priv: !!priv, at };
  if (rows.some(other => other.battle === battle && other.finished)) row.finished = true;
  rows.splice(index < 0 ? rows.length : index, 0, row);
  sessionInvites.set(account, rows);
  return true;
});

ipcMain.handle('tk:history-get', (e) => (fromGame(e) ? loadHistory() : []));
// (the match history's bin: these battles out of the file; -> how many are left)
ipcMain.handle('tk:history-delete', (e, keys) => {
  if (!fromGame(e) || !Array.isArray(keys)) return null;
  const drop = new Set(keys.map(String));
  history = loadHistory().filter((x) => !(x && drop.has(String(x.key))));
  saveHistorySoon();
  // (its replays go with it, favourites too: the match history warned; the manager's list anew)
  if (replays.remove([...drop])) { shelfList.tidy(); replayWindow.changed(); }
  log(`match history: ${drop.size} battle(s) deleted, ${history.length} left`);
  return history.length;
});
ipcMain.on('tk:history-put', (e, entry) => {
  if (!fromGame(e) || !entry || typeof entry !== 'object' || typeof entry.key !== 'string') return;
  const list = loadHistory();
  const i = list.findIndex((x) => x && x.key === entry.key);
  if (i >= 0) list[i] = entry; else list.push(entry);
  list.sort((a, b) => (b.start || 0) - (a.start || 0));
  // (the oldest drop out. Their replays stay: they're in the manager without a match history entry, and only the size limit or he himself deletes one; "Unlimited" would
  // have meant "the last 300 battles" otherwise, his word 2026-12-10)
  if (list.length > HISTORY_MAX) list.splice(HISTORY_MAX);
  saveHistorySoon();
});

// Replays (0.3.1): what the page records of a battle (185-replay-record.js), a file per match history entry in userData/replays (or the folder chosen in F8);
// gone with its entry when he deletes that (not when the entry drops off the history's end)
/** Never / Manual / Always ('' = before the three: the old switch). */
const replayModeOf = (s) => (['never', 'manual', 'always'].includes(s && s.replayMode) ? s.replayMode : s && s.replays === true ? 'always' : 'manual');
// (the folder and its size limit: userData/replay-dir.json { dir, max }, only main writes it; no dir = userData/replays. The limit is the folder's, the same in every
// profile (2026-12-10, his "i guess one could" use different ones: an account with 100 MB trimmed what another kept Unlimited); before it's set: the first profile asked)
const REPLAY_MAX = { 100: 100e6, 300: 300e6, 1000: 1e9, 0: 0 };
const replayMaxIs = (v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(REPLAY_MAX, v);
const replayDirFile = () => path.join(replayRoot(), 'replay-dir.json');
const replayDirDefault = () => path.join(replayRoot(), 'replays');
let replayKeep = null; // { dir: '' (the default one) or a path, max: null (not set yet) / '100' / '300' / '1000' / '0' }
function replayKeepNow() {
  if (!replayKeep) {
    const d = disk.read(replayDirFile(), (x) => !!x && typeof x === 'object' && !Array.isArray(x)) || {};
    replayKeep = { dir: typeof d.dir === 'string' && path.isAbsolute(d.dir) ? d.dir : '', max: replayMaxIs(d.max) ? d.max : null };
  }
  return replayKeep;
}
/** Written down (k: what it will be); throws when it can't. */
const replayKeepWrite = (k = replayKeepNow()) => disk.write(replayDirFile(), JSON.stringify({ ...(k.dir ? { dir: k.dir } : {}), ...(k.max != null ? { max: k.max } : {}) }));
const replayDir = () => replayKeepNow().dir || replayDirDefault();
/** The folder's limit as F8 names it ('100' / '300' / '1000' / '0' = none). s: the settings of who asks (they set it the first time). */
function replayMaxOf(s) {
  const k = replayKeepNow();
  if (k.max == null) {
    k.max = replayMaxIs(s && s.replayMax) ? s.replayMax : '300';
    try { replayKeepWrite(); } catch (err) { log('replay: the size limit isn\'t written down:', String((err && err.message) || err)); }
  }
  return k.max;
}
/** The size limit in bytes; 0 = none. */
const replayLimitOf = (s) => REPLAY_MAX[replayMaxOf(s)];
/** A chosen folder that can't be had now (its drive is gone): nothing is recorded then, and F8, the manager and a toast say so. The default one is always there. */
function replayDirGone() {
  if (!replayKeepNow().dir) return false;
  try { fs.mkdirSync(replayDir(), { recursive: true }); fs.readdirSync(replayDir()); return false; } catch { return true; }
}
/** The game windows (not the replay window, not the profile window). */
const gameWindows = () => BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && !replayWindow.is(w) && w !== profileWin);
const replays = replayFiles.store({
  failed(id, key, reason, partial) {
    const wc = webContents.fromId(id);
    if (wc && !wc.isDestroyed()) wc.send('tk:replay-failed', key, reason, partial);
  },
  dir: replayDir,
  account: id => winKey.get(id) || accWin.get(id) || null,
  log: (...parts) => log(...parts),
  entry: (key) => loadHistory().find((x) => x && x.key === key) || null,
  limit: (id) => (replayLimit.has(id) ? replayLimit.get(id) : 300e6),
  kept: (name) => shelfList.isFav(name), // (the limit never deletes a favourite)
  // (what a finished recording becomes: by the settings of the window that recorded it)
  decide(e, id, acc) {
    const wc = webContents.fromId(id);
    const s = profileOf(acc)?.client || (wc && !wc.isDestroyed() ? settingsFor(wc) : settings);
    const mode = replayModeOf(s);
    const me = Array.isArray(e.players) ? e.players.find((x) => x && x.me) : null;
    const left = !e.result || e.result === 'left';
    if (mode === 'manual') {
      if (s.replayAskLeftZero === false && left && me && (me.score === 0 || me.score === '0')) return 'drop';
      return 'ask';
    }
    if (mode !== 'always') return 'keep'; // (switched off in the battle: its file ends there, kept as before)
    if (s.replaySaveLeft === false && left) return 'drop';
    if (s.replaySaveZero === false && me && !Number(me.score)) return 'drop';
    return 'keep';
  },
  // (also as a window closes, its recording ending with it: one that's just going can't be told)
  told: () => { replayWindow.changed(); for (const w of gameWindows()) { try { w.webContents.send('tk:replay-pending'); } catch { /* closing */ } } },
  alive: (id) => { const wc = webContents.fromId(id); return !!wc && !wc.isDestroyed(); },
  // (Manual: recorded as a waiting file from its first byte; a crash leaves it waiting, and the next start asks about it)
  asks: (id) => { const wc = webContents.fromId(id); return replayModeOf(wc && !wc.isDestroyed() ? settingsFor(wc) : settings) === 'manual'; },
});
/*
 * The replay manager (stage 6, replay-shelf.js): the panel in the replay window, its list, favourites, notes, map pictures. The window's messages
 * (replay-window.js) end here; a replay is named by its file's name, never a path.
 */
const shelfList = replayShelf.shelf({ store: replays, userData: replayRoot, log: (...parts) => log(...parts), script: (name) => scriptState(name) });
const scriptSeen = new Map(), scriptAsking = new Map(); // (a game version's script: 'ok' / 'gone' on the game's server, asked once a session)
let scriptSignNow = null; // (worked out once: the list asks for every card, 300 cards = the whole patcher hashed 300 times in one go)
const scriptSign = () => scriptSignNow || (scriptSignNow = require('crypto').createHash('sha1').update(patcherCode()).digest('hex').slice(0, 12));
/** What's known of a game version's script: kept here (patched), there on the game's server, gone; 'unknown' = asked now, the list is told when it's gone. */
function scriptState(name) {
  if (replayCode.has(name)) return 'ok';
  if (scriptSeen.has(name)) return scriptSeen.get(name);
  scriptCheck(name).then((why) => { if (why) replayWindow.changed(); }).catch(() => {});
  return 'unknown';
}
/** '' = it can be played (or nobody knows: the window says it then), else why not. Asked of the game's server without its content (HEAD). */
async function scriptCheck(name) {
  if (!replayScripts.SCRIPT.test(name)) return 'Invalid game version';
  if (replayCode.has(name)) return '';
  if (scriptAsking.has(name)) return scriptAsking.get(name);
  const ask = (async () => {
    if (scriptSeen.get(name) === 'gone') return 'The game version for this replay is unavailable';
    try {
      const r = await net.fetch(`https://s.eu.tankionline.com/static/js/${name}`, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
      if (r.status === 404 || r.status === 403) {
        if (replayCode.has(name)) return '';
        scriptSeen.set(name, 'gone');
        return 'The game version for this replay is unavailable';
      }
      if (r.ok) scriptSeen.set(name, 'ok');
    } catch (err) { log('replay: game script not asked:', String((err && err.message) || err)); }
    return '';
  })();
  scriptAsking.set(name, ask);
  ask.finally(() => scriptAsking.delete(name)).catch(() => {});
  return ask;
}
/** What the replay window's manager may do (replay-window.js; the window's own messages, never fromGame's). */
const replayShelfApi = {
  watch: shelfList.watch, removeBookmark: shelfList.removeBookmark, events: shelfList.events,
  star: (name, on) => shelfList.star(name, on),
  note: (name, text) => shelfList.note(name, text),
  remove: (name) => { const ok = shelfList.remove(name); if (ok) { log(`replay: ${name} deleted (its match history entry stays)`); for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed() && !replayWindow.is(w) && w !== profileWin) w.webContents.send('tk:replay-gone'); } return ok; },
  file: (name) => { const f = replays.byName(name); try { return f ? fs.readFileSync(f) : null; } catch (err) { log('replay:', String((err && err.message) || err)); return null; } },
  check: (script) => scriptCheck(script),
  /** Autoplay's next one: its game script made ready while this one ends (as the match history does for the newest). */
  ready: (name) => { try { const f = replays.byName(name); const s = f && replayFiles.metaOf(f).meta.script; if (s && replayWindow.SCRIPT.test(String(s))) { replayWindow.prepare(); replayCode.code(s).catch(() => {}); } } catch (err) { log('replay: nothing made ready:', String((err && err.message) || err)); } },
  picOk: (url) => shelfList.picOk(url),
  /** The chosen folder can't be reached (the list is empty then: the panel says why). */
  gone: () => replayDirGone(),
};
const replayLimit = new Map(); // (webContents id -> bytes, its settings' as the recording began)
/** Keep the active HUD preset and Tab choices from the start of this round. */
function hudNow(s) {
  const p = s && s.presets && typeof s.preset === 'string' && Object.prototype.hasOwnProperty.call(s.presets, s.preset) ? s.presets[s.preset] : null;
  const hud = s && s.custom && p ? { custom: true, preset: s.preset, data: { ...p } } : { custom: false };
  // Keep the existing replay format, with only the playback switches in hud.tab.
  if (hud.custom) delete hud.data.tab;
  const tab = replayFiles.hudTabSettings(s);
  if (tab) hud.tab = tab;
  return hud;
}
ipcMain.on('tk:replay-data', (e, d) => {
  if (!fromGame(e)) return;
  if (!d?.first) { replays.data(e.sender.id, d); return; }
  const s = settingsFor(e.sender), id = e.sender.id;
  replayLimit.set(id, replayLimitOf(s));
  const script = ((patchReports.get(id) || [])[0] || {}).script || null;
  const ok = replays.data(id, d, { client: app.getVersion(), script, hud: hudNow(s), acc: keyOfWin(e.sender) });
  // (a recording that couldn't start because the chosen folder is gone: the page says so once and stops sending)
  if (!ok && typeof d.key === 'string') {
    if (replayDirGone()) e.sender.send('tk:replay-off', d.key);
    else e.sender.send('tk:replay-failed', d.key, 'write', false);
  }
});
// One sequence for every account and replay folder. Reserve the number before
// acknowledging the press, even if a Manual recording is later discarded.
function nextBookmarkNumber() {
  const file = path.join(replayRoot(), 'replay-bookmark-counter.json');
  const n = (disk.read(file, x => Number.isSafeInteger(x) && x >= 0) || 0) + 1;
  disk.write(file, JSON.stringify(n), { bak: true });
  return n;
}
ipcMain.handle('tk:replay-bookmark', (e, key, elapsed) => {
  if (!fromGame(e)) return null;
  const s = settingsFor(e.sender);
  if (s.matchHistory === false || replayModeOf(s) === 'never') return null;
  try { return replays.bookmark(e.sender.id, key, elapsed, nextBookmarkNumber); }
  catch (err) { log('replay: could not number bookmark', String(err)); return null; }
});
ipcMain.handle('tk:replay-info', (e) => (fromGame(e) ? replays.info() : null));
// Manual (0.3.1): the recordings waiting for Keep / Discard, with their battle's map and mode (the notice after the battle)
ipcMain.handle('tk:replay-pending', (e) => {
  if (!fromGame(e)) return [];
  const hist = loadHistory();
  return replays.pending(e.sender.id).map((p) => {
    const x = hist.find((h) => h && h.key === p.key) || {};
    const duration = Number.isFinite(x.start) && Number.isFinite(x.end) && x.end >= x.start ? x.end - x.start : null;
    return { key: p.key, map: String(x.map || '').slice(0, 60), mode: String(x.mode || '').slice(0, 12), duration, bookmarks: p.bookmarks || 0 };
  });
});
// (the end screen's button and the notice: how = 'keep' / 'undo' / 'drop' -> 'kept' / 'waits' / 'gone' / 'later')
ipcMain.handle('tk:replay-keep', (e, key, how) => {
  if (!fromGame(e) || typeof key !== 'string' || typeof how !== 'string') return 'gone';
  const r = replays.keep(key, how, replayLimitOf(settingsFor(e.sender)), e.sender.id);
  if (how !== 'drop') { shelfList.tidy(); for (const w of gameWindows()) w.webContents.send('tk:replay-gone'); }
  return r;
});
// The replays' folder in F8: where, chosen (they move along), opened, back to the default. Moving: tk:replay-moving { done, all } to the window that asked.
let replayMoving = false;
ipcMain.handle('tk:replay-dir', (e) => (fromGame(e) ? { dir: replayDir(), custom: !!replayKeepNow().dir, moving: replayMoving, gone: replayDirGone(), max: replayMaxOf(settingsFor(e.sender)) } : null));
// (F8's Keep at most: the folder's limit, for every profile; nothing is deleted now: the next saved replay trims)
ipcMain.handle('tk:replay-max', (e, v) => {
  if (!fromGame(e) || !replayMaxIs(v)) return null;
  const k = replayKeepNow(), was = k.max;
  k.max = v;
  try { replayKeepWrite(); } catch (err) { k.max = was; log('replay: the size limit isn\'t written down:', String((err && err.message) || err)); return null; }
  return v;
});
ipcMain.handle('tk:replay-dir-open', (e) => {
  if (!fromGame(e)) return false;
  try { fs.mkdirSync(replayDir(), { recursive: true }); } catch { /* opened as it is */ }
  shell.openPath(replayDir()).catch(() => {});
  return true;
});
ipcMain.handle('tk:replay-dir-pick', async (e, back) => {
  if (!fromGame(e) || replayMoving) return null;
  let to = replayDirDefault();
  if (back !== true) {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Replays folder', defaultPath: replayDir(), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    to = r.filePaths[0];
  }
  if (replays.busy()) return { error: 'Not while a battle is being recorded' };
  replayMoving = true;
  try {
    const custom = path.resolve(to).toLowerCase() !== path.resolve(replayDirDefault()).toLowerCase();
    // (where the folder is now is written down as part of the move: when that can't be written nothing has moved, else the next start would look in the old, empty one)
    const n = await replays.move(to, (done, all) => { if (!e.sender.isDestroyed()) e.sender.send('tk:replay-moving', { done, all }); },
      () => replayKeepWrite({ dir: custom ? to : '', max: replayKeepNow().max }));
    replayKeepNow().dir = custom ? to : '';
    log(`replay: the folder is now ${custom ? 'a chosen one' : 'the default one'} (${n} moved)`);
    shelfList.tidy(); replayWindow.changed();
    return { dir: replayDir(), custom, n };
  } catch (err) {
    log('replay: folder not changed:', String((err && err.message) || err));
    return { error: String((err && err.message) || err).slice(0, 120) };
  } finally {
    replayMoving = false;
    if (!e.sender.isDestroyed()) e.sender.send('tk:replay-moving', { over: true }); // (F8 opened again meanwhile: its new row's buttons work again)
  }
});
// The match history: which battles have a replay (their keys), and its play button: -> '' or why it can't be played
ipcMain.handle('tk:replay-keys', (e, shown) => {
  if (!fromGame(e)) return [];
  const keys = replays.keys();
  if (shown === true && keys.length) setImmediate(replayReady);
  return keys;
});
/** The match history is open: what takes long when a replay opens is made ready (the newest one's game script, the game's page). */
function replayReady() {
  try {
    // History only needs the game build. Unpack the battle when Play is pressed.
    const file = replays.newest();
    if (!file) return;
    const name = replayFiles.metaOf(file).meta.script;
    if (!replayWindow.SCRIPT.test(String(name))) return;
    replayWindow.prepare();
    replayCode.code(name).catch(() => {}); // (said when it's played)
  } catch (err) { log('replay: nothing made ready:', String((err && err.message) || err)); }
}
ipcMain.handle('tk:replay-play', async (e, key, best) => {
  if (!fromGame(e) || typeof key !== 'string') return 'This replay can\'t be played';
  const file = replays.fileOf(key);
  let bytes = null;
  try { bytes = file && fs.readFileSync(file); } catch (err) { log('replay:', String(err && err.message || err)); }
  if (!bytes) return 'This replay is gone';
  return replayWindow.open({ bytes, id: path.basename(file, replayFiles.EXT), ...replayCtx(e.sender), startAt: best === true ? 'best' : null });
});
// Only the game window that opened the replay knows this account's friends and
// can navigate to a clan. A late reply from another account cannot answer it.
let replayPlayerSeq = 0;
const replayPlayerRequests = new Map();
ipcMain.on('tk:replay-players-result', (ev, token, result) => {
  const pending = replayPlayerRequests.get(token);
  if (!pending || ev.sender !== pending.wc || ev.senderFrame !== ev.sender.mainFrame || !fromGame(ev)) return;
  pending.done(result);
});
function replayPlayers(wc, action, players) {
  if (action === 'copy') { clipboard.writeText(players[0].name); return true; }
  if (wc.isDestroyed() || !isGamePage(wc.getURL())) return null;
  const token = ++replayPlayerSeq;
  return new Promise(resolve => {
    const done = value => {
      clearTimeout(timer);
      replayPlayerRequests.delete(token);
      resolve(value);
    };
    const timer = setTimeout(() => done(null), 6500);
    replayPlayerRequests.set(token, { wc, done });
    try { wc.send('tk:replay-players', token, action, players); } catch { done(null); }
  });
}
/** What the replay window is opened with (the window it was asked in: its settings, HUD, game settings); the manager opens the next replay with it too. */
const replayCtx = (wc) => {
  const account = keyOfWin(wc);
  replayMaxOf(settingsFor(wc)); // (set, if it never was)
  return { log, from: BrowserWindow.fromWebContents(wc), spotifyInput: replaySpotifyInput, spotifyAction: spotify.replayAction,
    players: (action, players) => replayPlayers(wc, action, players),
    icon: keptIcon(), game: replayGame(wc), script: replayCode.code, client: replayClient(wc),
    // Load or patch the selected local build while its tape is being prepared.
    // A missing build still goes through the manager's availability check.
    warm: name => { if (replayCode.archived(name)) replayCode.code(name).catch(() => {}); },
    shelf: { ...replayShelfApi, list: () => shelfList.list(8, account), get limit() { return REPLAY_MAX[replayKeepNow().max]; } } }; // (as it is when the list is asked for: F8 may change it while the window is open)
};
// The main menu's REPLAYS (stage 6): the replay window with the manager's panel, no replay yet
ipcMain.handle('tk:replay-shelf', (e) => {
  if (!fromGame(e)) return 'Not here';
  try { return replayWindow.openShelf(replayCtx(e.sender)); } catch (err) { log('replay: manager not opened:', String((err && err.message) || err)); return 'Couldn\'t open the replays'; }
});
// The lobby's maps and their pictures (the replay window has no lobby): [{ name, url }]
ipcMain.on('tk:replay-maps', (e, l) => { if (fromGame(e) && shelfList.setPics(l)) replayWindow.changed(); });
// The match history's bins say which battles have a favourite among their replays
ipcMain.handle('tk:replay-favs', (e) => (fromGame(e) ? shelfList.favKeys() : []));
/** The client's page script with this window's settings, for the HUD in a replay (replay-page.js runs it cut off from everything here). */
function replayClient(wc) {
  pageBuild();
  try {
    return { code: fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8'), version: app.getVersion(), font: chatFont, settings: settingsFor(wc) };
  } catch (err) { log('replay: without the custom HUD:',String((err && err.message) || err)); return null; }
}
/** The game's settings for a replay: this window's account's graphics, sound and battle ones. Nobody is logged in there: the player's own ones as everybody's. */
function replayGame(wc) {
  const p = profileOf(keyOfWin(wc)), out = {};
  for (const [k, v] of Object.entries(cleanGame(p && p.game))) { const n = k.replace(/^@/, ''); if (/^(settings[.:]|keys\.)/.test(n)) out[n] = v; }
  // (his keys: for the labels on the supplies; the only one that gets through there is Tab, for the statistics)
  if (out['keys.mapping']) out['keys.Statistics.0'] = 'Tab,false';
  // (no first-time Controls box; the game leaves the graphics alone instead of lowering them by itself)
  return { ...out, control_help_shown_key: 'true', user_changed_graphics_settings: 'true' };
}
// Include favourites and pending manual saves. Yield between batches of headers so a long history never stalls a battle.
async function replayBuilds() {
  const folder = replayDir(), names = new Set();
  if (replayMoving) return null;
  let files;
  try { files = await fs.promises.readdir(folder); }
  catch (e) { return e.code === 'ENOENT' && !replayKeepNow().dir ? names : null; }
  let at = Date.now();
  for (const f of files) {
    const ext = path.extname(f);
    if ((ext !== replayFiles.EXT && ext !== replayFiles.PEND) || !replayFiles.NAME.test(f.slice(0, -ext.length))) continue;
    try {
      const { script } = replayFiles.metaOf(path.join(folder, f)).meta;
      if (typeof script === 'string' && replayScripts.SCRIPT.test(script)) names.add(script);
    } catch (e) { if (e.code) return null; } // unavailable drive or a file moved while reading
    if (Date.now() - at >= 6) { await yieldToGame(); at = Date.now(); }
  }
  return replayMoving || folder !== replayDir() ? null : names;
}

async function preserveReplayBuilds(live, original) {
  await replayCode.source(live, original);
  const names = await replayBuilds();
  if (!names) return;
  // Upgrade existing libraries one version at a time, never one download per recording.
  for (const name of names) {
    if (name === live || replayCode.archived(name)) continue;
    try {
      await replayCode.source(name);
      if (scriptSeen.get(name) === 'gone') replayWindow.changed();
    } catch (e) { log('replay: game build not archived', name, e.message); }
  }
  await replayCode.trim();
}

/** The game's script `name` ("main.<hash>.js", the version a battle was recorded with), patched for the replay window; kept on the disk too. */
const replayCode = replayScripts.keep({
  dir: () => path.join(app.getPath('userData'), 'replay-script'),
  sign: scriptSign,
  needed: replayBuilds,
  log: (...parts) => log(...parts),
  async download(name) {
    try { return await fetchScript(`https://s.eu.tankionline.com/static/js/${name}`, {}); } catch (err) { throw Object.assign(err, { gone: /^HTTP 40[34]/.test(String(err && err.message)) }); }
  },
  async make(name, original) {
    const t0 = Date.now(), r = await patchInWorker(original, [], 'replayScript');
    if (r.failed.length) throw new Error(`patches failed: ${r.failed.join(', ')}`);
    log(`replay script: made in ${Date.now() - t0} ms${r.slow && r.slow.length ? `, without ${r.slow.join(', ')} (optional parts that no longer fit the game's script: replays play, slower or less safe in jumps)` : ''}`);
    return r.code;
  },
});
app.on('web-contents-created', (_e, wc) => {
  // (F5 or the window closed in a battle: its file ends there)
  wc.on('did-navigate', () => replays.finish(wc.id));
  wc.on('render-process-gone', () => replays.finish(wc.id));
  wc.on('destroyed', () => { replays.finish(wc.id); replayLimit.delete(wc.id); });
});

// The client's Spotify keys (set in the game's Controls settings, Tanki Tweaks; default Ctrl+F10 previous, Ctrl+F11
// play / pause, Ctrl+F12 next (Shift was the game's alteration key until 0.1.211, Alt clashed with ShadowPlay's Alt+F10 until 0.2.5);
// null = no key; all off with setting spotifyHotkeys).
const SPOTIFY_KEYS = [['spotifyPrevKey', 'prev', { code: 'F10', ctrl: true }], ['spotifyToggleKey', 'toggle', { code: 'F11', ctrl: true }],
  ['spotifyNextKey', 'next', { code: 'F12', ctrl: true }]];
function spotifyHotkey(input, s = settings, id = 0) {
  if (keyListening.has(id) || s.spotify === false || s.spotifyHotkeys === false || input.meta) return null;
  for (const [name, action, def] of SPOTIFY_KEYS) {
    const k = s[name] === undefined ? def : s[name];
    if (k && k.code === input.code && !!k.ctrl === !!input.control && !!k.alt === !!input.alt && !!k.shift === !!input.shift
      && !(typing.has(id) && !k.ctrl && !k.alt && TYPES.test(k.code))) return action;
  }
  return null;
}

// The Spotify panel's key (default F9; not while a text field has focus if it types something).
function isSpotifyKey(input, s = settings, id = 0) {
  if (keyListening.has(id) || s.spotify === false) return false;
  const k = s.spotifyKey;
  return !!k && k.code === input.code && !!k.ctrl === !!input.control && !!k.alt === !!input.alt && !!k.shift === !!input.shift
    && !(typing.has(id) && !k.ctrl && !k.alt && TYPES.test(k.code));
}
function playSpotifyKey(wc, action) {
  const tell = (what, result) => { if (!wc.isDestroyed()) wc.send('tk:spotify-hotkey', what, result); };
  spotify.hotkey(action, () => tell('starting', { ok: true, starting: true }))
    .then(result => tell(action, result)).catch(() => {});
}
// Only native key events reach this callback. Use the opening game's bindings, but show everything in the replay.
function replaySpotifyInput(input, from, editing, target) {
  const game = from && !from.isDestroyed() ? from : gameWindows()[0];
  if (!game || game.webContents.isDestroyed() || input.meta) return false;
  if (editing && !input.control && !input.alt && TYPES.test(input.code)) return false;
  const wc = game.webContents, s = settingsFor(wc);
  const action = spotifyHotkey(input, s, wc.id);
  if (!action && !isSpotifyKey(input, s, wc.id)) return false;
  if (!input.isAutoRepeat) {
    if (action) playSpotifyKey(target, action);
    else {
      wc.send('tk:spotify-close');
      target.send('tk:toggle-spotify');
    }
  }
  return true;
}
spotify.register(ipcMain, (...parts) => log(...parts), fromGame);
// a new song by itself (autoplay ...): the same note as the Spotify keys, in every game window (the page leaves it out
// with the Spotify feature off)
spotify.watch((st) => {
  const replay = replayWindow.focusedSpotify();
  if (replay) {
    const game = replay.from && !replay.from.isDestroyed() ? replay.from : gameWindows()[0];
    if (game) {
      const s = settingsFor(game.webContents);
      if (s.spotify !== false && s.spotifyAutoNote !== false) replay.target.send('tk:spotify-hotkey', 'auto', { ok: true, playing: true, state: st });
    }
    return;
  }
  for (const w of gameWindows()) {
    const wc = w.webContents;
    if (!wc.isDestroyed()) wc.send('tk:spotify-hotkey', 'auto', { ok: true, playing: true, state: st });
  }
}, () => BrowserWindow.getAllWindows().some((w) => {
  // (asked from Spotify only while a game window shows that note: Spotify and its "Next song note" on)
  if (w.isDestroyed() || w === profileWin || replayWindow.is(w)) return false;
  const s = settingsFor(w.webContents);
  return s.spotify !== false && s.spotifyAutoNote !== false;
}));
// (the login vault's storage per window: the main window's default session, an account window's partition)
accounts.register(ipcMain, (...parts) => log(...parts), fromGame, openAccountWindow, (wc) => partOfWc.get(wc.id) || 'default');
updater.register(ipcMain, (...parts) => log(...parts), fromGame);

ipcMain.handle('tk:patch-report', (e) => patchReports.get(e.sender.id) || []);

/*
 * Web fonts for the battle chat (0.2.22, his wish: fonts that work on every PC): Google Fonts (free licences), fetched once
 * into userData/fonts, only the latin / cyrillic files. -> [{ range, data }] (data = woff2 bytes; the page makes FontFaces
 * from the bytes: no font URL for the game page's rules), null when it can't be had.
 */
const FONT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const FONT_SUBSETS = /^(latin|latin-ext|cyrillic|cyrillic-ext)$/;
const fontJobs = new Map();
let fontErrAt = 0;
async function webFont(name) {
  const dir = path.join(app.getPath('userData'), 'fonts');
  const key = name.replace(/[^A-Za-z0-9]/g, '_');
  const idx = path.join(dir, `${key}.json`);
  try {
    const faces = JSON.parse(fs.readFileSync(idx, 'utf8'));
    return faces.map((f) => ({ range: f.range, data: fs.readFileSync(path.join(dir, f.file)) }));
  } catch { /* not here yet */ }
  const get = async (url, ua) => {
    const r = await net.fetch(url, { headers: ua ? { 'User-Agent': FONT_UA } : {}, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r;
  };
  const css = await (await get(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}&display=swap`, true)).text();
  const faces = [];
  for (const m of css.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*@font-face\s*\{([^}]*)\}/g)) {
    if (!FONT_SUBSETS.test(m[1])) continue;
    const url = /src:\s*url\((https:\/\/fonts\.gstatic\.com\/[^)\s]+)\)/.exec(m[2]);
    const range = /unicode-range:\s*([^;]+);/.exec(m[2]);
    if (!url) continue;
    faces.push({ range: range ? range[1].trim() : '', data: Buffer.from(await (await get(url[1])).arrayBuffer()) });
  }
  if (!faces.length) throw new Error(`no font files for ${name}`);
  fs.mkdirSync(dir, { recursive: true });
  faces.forEach((f, i) => { f.file = `${key}-${i}.woff2`; fs.writeFileSync(path.join(dir, f.file), f.data); });
  fs.writeFileSync(idx, JSON.stringify(faces.map(({ range, file }) => ({ range, file }))));
  return faces.map(({ range, data }) => ({ range, data }));
}
ipcMain.handle('tk:font', (event, name) => (fromGame(event) ? chatFont(name) : null));
function chatFont(name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9 ]{1,40}$/.test(name)) return null;
  if (!fontJobs.has(name)) {
    fontJobs.set(name, webFont(name).catch((err) => {
      fontJobs.delete(name); // (tried again next time)
      if (Date.now() - fontErrAt > 60000) { fontErrAt = Date.now(); log(`font ${name}: ${err && err.message}`); }
      return null;
    }));
  }
  return fontJobs.get(name);
}

/*
 * Feedback (0.2.5, his design: built as if the client were public): a player's bug report or idea goes to a channel
 * of his Discord server through a Cloudflare Worker. Contents: Bug / Idea, the text, an anonymous number of
 * the install (spam from one place stands out), optionally the client's details (version, patches, Windows, screen,
 * which screen they were on; no account, no names) and a picture the player adds (pasted or dropped into the form; the
 * page makes it a JPEG). Discord pings (@everyone ...) are switched off for these messages. At most
 * one a minute and 20 a day per PC (feedback.json in userData).
 * The Worker holds the webhook, enforces its own limits and builds the Discord message.
 */
const FEEDBACK_URL = (() => {
  try {
    const url = require('./feedback-url.json').url;
    if (/^https:\/\/gtt-feedback\.[a-z0-9-]+\.workers\.dev\/feedback$/.test(url)) return url;
  } catch { /* local build without an endpoint */ }
  return '';
})();
const feedbackFile = () => path.join(app.getPath('userData'), 'feedback.json');
function feedbackLimits() {
  try { return JSON.parse(fs.readFileSync(feedbackFile(), 'utf8')) || {}; } catch { return {}; }
}
/** Seconds until the next feedback may go (one a minute), or -1 with today's 20 used up. */
function feedbackWait(lim = feedbackLimits()) {
  const today = new Date().toISOString().slice(0, 10);
  if (lim.day === today && (lim.count || 0) >= 20) return -1;
  const ago = Date.now() - (lim.last || 0);
  return ago < 0 ? 0 : Math.max(0, Math.ceil((60000 - ago) / 1000)); // (ago < 0: the PC's clock was ahead then)
}
// (the form asks when it opens: set up at all, and how long to wait: its countdown ring)
ipcMain.handle('tk:feedback-ready', (e) => (fromGame(e) ? { ready: !!FEEDBACK_URL, wait: feedbackWait() } : { ready: false, wait: 0 }));
ipcMain.handle('tk:feedback-send', async (e, d) => {
  if (!fromGame(e) || !d || typeof d !== 'object') return { error: 'Not available here' };
  if (!FEEDBACK_URL) return { error: 'Feedback isn\'t set up in this version' };
  const kind = d.kind === 'idea' ? 'idea' : 'bug';
  const text = typeof d.text === 'string' ? d.text.trim().slice(0, 1500) : '';
  if (text.length < 3) return { error: 'Write a few words first' };
  // (limits: one a minute, 20 a day)
  const lim = feedbackLimits(), today = new Date().toISOString().slice(0, 10), now = Date.now();
  const wait = feedbackWait(lim);
  if (wait < 0) return { error: 'That\'s 20 for today: thank you! More tomorrow', wait: -1 };
  if (wait > 0) return { error: 'Wait a moment before sending another one', wait };
  const count = lim.day === today ? lim.count || 0 : 0;
  // (no name field, his choice: a name typed in could be anyone's. Instead an anonymous number of this install, made
  // once at random, tied to no account: repeated spam from one place can be told apart; said in the form)
  if (!lim.id || !/^[0-9a-f]{8}$/.test(lim.id)) lim.id = require('crypto').randomBytes(4).toString('hex');
  let details;
  if (d.details && typeof d.details === 'object') {
    const s = (v, n = 60) => String(v == null ? '' : v).replace(/[`*_~|>]/g, '').slice(0, n) || '?';
    const rep = patchReports.get(e.sender.id) || [];
    const failed = rep.filter((p) => !p.ok).map((p) => p.id);
    // (Windows 11 still says "10.0": from build 22000 on it is 11)
    const [maj, , build] = require('os').release().split('.').map(Number);
    const win = maj === 10 && build >= 22000 ? `11 (build ${build})` : maj === 10 ? `10 (build ${build})` : require('os').release();
    const scale = Number(d.details.scale);
    details = {
      version: `${app.getVersion()} (${buildType})`, windows: win,
      patches: !rep.length ? '⚠️ not patched' : failed.length ? `⚠️ ${rep.length - failed.length}/${rep.length}\n${failed.join(', ').slice(0, 300)}` : `✅ ${rep.length}/${rep.length}`,
      screen: s(d.details.where), window: s(d.details.window, 20).replace('x', '×'),
      display: `${s(d.details.screen, 20).replace('x', '×')}${scale > 0 ? ` at ${Math.round(scale * 100)}%` : ''}`,
    };
  }
  // (the picture the player added: the page made it a JPEG of at most 1600 px; checked to be one, at most 4 MB)
  const pic = d.image instanceof Uint8Array ? Buffer.from(d.image) : null;
  const shot = pic && pic.length > 100 && pic.length <= 4 * 1024 * 1024 && pic[0] === 0xff && pic[1] === 0xd8 && pic[2] === 0xff ? { jpg: pic } : null;
  const report = JSON.stringify({ kind, text, id: lim.id, details });
  // One line of JSON, then the optional JPEG. No base64 expansion or multipart parsing on the Worker.
  const body = shot ? Buffer.concat([Buffer.from(report + '\n'), shot.jpg]) : Buffer.from(report);
  try {
    const res = await net.fetch(FEEDBACK_URL, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/octet-stream' },
      body, signal: AbortSignal.timeout(shot ? 90000 : 30000) });
    if (res.status === 429) {
      const retry = Math.min(86400, Math.max(1, Number(res.headers.get('Retry-After')) || 60));
      return retry > 60 ? { error: 'Feedback limit reached. Try again later.' }
        : { error: 'Wait a moment before sending another one', wait: retry };
    }
    if (!res.ok) return { error: 'Feedback could not be delivered. Try again later.' };
    try { fs.writeFileSync(feedbackFile(), JSON.stringify({ id: lim.id, last: now, day: today, count: count + 1 })); } catch { /* limits not kept */ }
    log(`feedback sent (${kind}${shot ? ', with picture' : ''})`);
    return { ok: true };
  } catch (err) {
    const msg = String(err && err.message || err);
    log('feedback: not sent:', msg);
    return { error: /ENOTFOUND|ETIMEDOUT|net::|abort|timeout/i.test(msg) ? 'No connection: try again later' : msg };
  }
});
ipcMain.on('tk:version', (event) => { event.returnValue = require('../package.json').version; });
// (lines from an account's own window carry its name: all windows write into the same log)
/*
 * Test mode (source only, env TK_TEST=1; never in an installed build): the live tests (tests/live, Playwright) drive the
 * client. The page gets window.__tkTest (preload asks here), the tests' main-process side reads global.__tkTest.
 */
ipcMain.on('tk:test-mode', (event) => { event.returnValue = TEST_MODE && fromGame(event); });
if (TEST_MODE) global.__tkTest = { patchReports, logFile, dataDir: () => app.getPath('userData') };
ipcMain.on('tk:log', (event, ...parts) => {
  const w = BrowserWindow.fromWebContents(event.sender);
  const acc = w && !w.isDestroyed() && w.__tkAcc;
  log(acc ? `page (${acc}):` : 'page:', ...parts);
});
// (settings over the screen behind, 0.2.19: a picture of the page as it is now, at half size: the page shows it blurred)
ipcMain.handle('tk:snap', async (e) => {
  if (!fromGame(e)) return null;
  try {
    const img = await e.sender.capturePage();
    const { width } = img.getSize();
    if (!width) return null;
    return img.resize({ width: Math.max(1, Math.round(width / 2)), quality: 'good' }).toJPEG(80);
  } catch { return null; }
});
async function resultsShot(contents, frame) {
  if (frame) {
    // On a static or obscured window the first read can still return the frame with the buttons.
    // Request just one pixel to wake the compositor and give it time to present the clean frame.
    await contents.capturePage({ x: 0, y: 0, width: 1, height: 1 });
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  const img = await contents.capturePage();
  if (img.isEmpty() || !frame) return img;
  // Up to 25% closer, leaving 3% on each side of large panels. Keep the original pixel dimensions.
  const { left, top, right, bottom } = frame;
  if (![left, top, right, bottom].every(n => Number.isFinite(n) && n >= 0 && n <= 1) || left >= right || top >= bottom) return img;
  const fraction = Math.max(1 / 1.25, (right - left) / .94, (bottom - top) / .94);
  if (fraction >= 1) return img;
  const { width, height } = img.getSize();
  const w = Math.ceil(width * fraction), h = Math.ceil(height * fraction);
  const x = Math.max(0, Math.min(width - w, Math.round(((left + right) * width - w) / 2)));
  const y = Math.max(0, Math.min(height - h, Math.round(((top + bottom) * height - h) / 2)));
  try {
    const zoomed = img.crop({ x, y, width: w, height: h }).resize({ width, height, quality: 'best' });
    if (!zoomed.isEmpty()) return zoomed;
  } catch (err) { log('screenshot framing failed:', String(err)); }
  return img;
}
// The end screen's screenshot button (0.2.25, his wish): a PNG in Pictures\Goku's Tanki Tweaks
// (the page names it: battle and time; anything a file name can't hold taken out). Answer { file } or null.
const shotDir = () => path.join(app.getPath('pictures'), "Goku's Tanki Tweaks");
ipcMain.handle('tk:shot', async (e, name, frame) => {
  if (!fromGame(e)) return null;
  try {
    const img = await resultsShot(e.sender, frame);
    if (img.isEmpty()) return null;
    // (a small one for the page's card at once: writing the PNG takes a moment)
    e.sender.send('tk:shot-taken', `data:image/jpeg;base64,${img.resize({ width: 240, quality: 'good' }).toJPEG(85).toString('base64')}`);
    const base = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Tanki';
    fs.mkdirSync(shotDir(), { recursive: true });
    let file = path.join(shotDir(), `${base}.png`);
    for (let i = 2; fs.existsSync(file) && i < 100; i++) file = path.join(shotDir(), `${base} (${i}).png`);
    fs.writeFileSync(file, img.toPNG());
    log(`screenshot saved: ${path.basename(file)}`);
    return { file };
  } catch (err) { log('screenshot failed:', String(err)); return null; }
});
// (the saved picture shown in its folder)
ipcMain.on('tk:shot-show', (e, file) => {
  if (!fromGame(e) || typeof file !== 'string' || path.dirname(file) !== shotDir() || !fs.existsSync(file)) return;
  shell.showItemInFolder(file);
});
// While the window is in the background (another program in front, minimized): a battle starting (matchmaking found one)
// or a player's notification (invitation) lets the taskbar button flash until the window is in front again (0.2.25, his
// wish; flashAway, on by default). The page tells what happened.
ipcMain.on('tk:attention', (e, what) => {
  if (!fromGame(e)) return;
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w || w.isDestroyed() || w.isFocused() || settingsFor(e.sender).flashAway === false) return;
  w.flashFrame(true);
  log(`taskbar flash: ${String(what).slice(0, 40)}`);
});
/*
 * Game sound off in the background (0.2.25, his wish; muteAway, off by default): a game window is muted while it isn't the
 * one in front: another program in front, minimized, or another account's window in front. The profile window in front
 * counts as the game window it was opened from (the last one in front).
 */
let frontGame = null;
// A reloaded page starts with its normal frame limit. Only tell it about
// a focused replay or a change back to the regular lobby.
function syncReplayFocus(w, on, loaded = false) {
  if (loaded) w.__tkReplayFront = false;
  if (!!w.__tkReplayFront === on) return;
  w.webContents.send('tk:replay-front', on);
  w.__tkReplayFront = on;
}
function awayMute() {
  const focused = BrowserWindow.getFocusedWindow();
  const isGame = (w) => !!w && !w.isDestroyed() && partOfWc.has(w.webContents.id);
  if (isGame(focused)) frontGame = focused;
  const replayFront = !!focused && replayWindow.is(focused);
  const front = isGame(focused) ? focused : focused && !replayFront ? frontGame : null; // (a replay has sound of its own)
  for (const w of BrowserWindow.getAllWindows()) {
    if (!isGame(w)) continue;
    syncReplayFocus(w, replayFront);
    const mute = settingsFor(w.webContents).muteAway === true && w !== front;
    if (w.webContents.isAudioMuted() !== mute) { w.webContents.setAudioMuted(mute); log(`sound ${mute ? 'muted' : 'on'}${w.__tkAcc ? ` (${w.__tkAcc})` : ''}`); }
  }
}
// (a moment later: changing from one window to another blurs the first before the second has the focus)
let awayTimer = null;
const awaySoon = () => { clearTimeout(awayTimer); awayTimer = setTimeout(awayMute, 80); };
app.on('browser-window-focus', (_e, w) => { if (w && !w.isDestroyed()) w.flashFrame(false); awaySoon(); });
app.on('browser-window-blur', awaySoon);
/*
 * Own background picture (0.2.25, his roadmap: instead of the game's blue / the dark grey): one picture for the whole client
 * (all accounts), picked in F8 > General. tk:bg-pick hands the chosen file to the page, which reads it (the browser knows
 * WEBP, AVIF ... and turns phone photos the right way up; nativeImage does neither), makes it small enough and gives it back
 * as a JPEG (tk:bg-save): userData/background.jpg, with the part shown in background.json ({ x, y, z }: 030 bgRect). The page
 * gets it as a data: URL (the game page's rules allow that for pictures; a file URL they don't). Every game window takes a
 * new one, or another part, at once.
 */
const bgFile = () => path.join(app.getPath('userData'), 'background.jpg');
const bgPosFile = () => path.join(app.getPath('userData'), 'background.json');
const bgTell = (ch = 'tk:bg', arg, but = 0) => {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed() && partOfWc.has(w.webContents.id) && w.webContents.id !== but) w.webContents.send(ch, arg);
};
/** The part shown: x / y = 0 (left / top) .. 1 of what sticks out of the window, z = how far zoomed in (1 = just fills it). */
const bgPosOk = (p) => {
  const n = (v, lo, hi, d) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  return { x: n(p && p.x, 0, 1, 0.5), y: n(p && p.y, 0, 1, 0.5), z: n(p && p.z, 1, 3, 1) };
};
const bgPosNow = () => { try { return bgPosOk(JSON.parse(fs.readFileSync(bgPosFile(), 'utf8'))); } catch { return bgPosOk(null); } };
const isPicture = (b) => {
  const t = b.toString('latin1', 0, 16);
  return t.startsWith('\xff\xd8\xff') || t.startsWith('\x89PNG') || t.startsWith('GIF8') || t.startsWith('BM') || /^RIFF[^]{4}WEBP/.test(t) || /^[^]{4}ftyp(avif|avis|mif1)/.test(t);
};
const BG_NOT = 'The client can’t read that file. JPG, PNG, WEBP, AVIF, GIF and BMP work.';
ipcMain.handle('tk:bg-get', (e) => {
  if (!fromGame(e)) return null;
  try { return { url: `data:image/jpeg;base64,${fs.readFileSync(bgFile()).toString('base64')}`, pos: bgPosNow() }; } catch { return null; }
});
ipcMain.handle('tk:bg-pick', async (e) => {
  if (!fromGame(e)) return null;
  const w = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(w, { title: 'Background picture', properties: ['openFile'],
    filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'jfif', 'png', 'webp', 'avif', 'gif', 'bmp'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  try {
    if (fs.statSync(r.filePaths[0]).size > 80e6) return { error: 'That file is too big (80 MB at most).' };
    const bytes = fs.readFileSync(r.filePaths[0]);
    return isPicture(bytes) ? { bytes } : { error: BG_NOT };
  } catch (err) { log('background picture: not read:', String(err)); return { error: BG_NOT }; }
});
ipcMain.handle('tk:bg-save', (e, bytes) => {
  if (!fromGame(e) || !(bytes instanceof Uint8Array) || bytes.length > 40e6) return null;
  const b = Buffer.from(bytes);
  if (b.toString('latin1', 0, 3) !== '\xff\xd8\xff') return null;
  try { fs.writeFileSync(bgFile(), b); fs.rmSync(bgPosFile(), { force: true }); } catch (err) { log('background picture: not saved:', String(err)); return { error: 'Couldn’t save it (hud-log.txt says why).' }; }
  log(`background picture: ${Math.round(b.length / 1024)} KB`);
  bgTell();
  return { ok: true };
});
ipcMain.on('tk:bg-pos', (e, p) => {
  if (!fromGame(e) || !fs.existsSync(bgFile())) return;
  const pos = bgPosOk(p);
  try { fs.writeFileSync(bgPosFile(), JSON.stringify(pos)); } catch (err) { log('background picture: its part not saved:', String(err)); }
  bgTell('tk:bg-pos', pos, e.sender.id);
});
ipcMain.handle('tk:bg-remove', (e) => {
  if (!fromGame(e)) return false;
  try { fs.rmSync(bgFile(), { force: true }); fs.rmSync(bgPosFile(), { force: true }); } catch { return false; }
  log('background picture: removed');
  bgTell();
  return true;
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
  saveNow();
  app.relaunch();
  app.exit();
});

// --------------------------------------------------------------------- icon
/*
 * The window / taskbar icon (0.2.0, his wish): the game's own icon turned 180°. It's Tanki Online's artwork, so it is
 * NOT in this project (no game files here): taken from the game's site at each start (ICON_URLS), turned in memory and
 * kept in userData (window-icon.png) for the next start's windows. No internet / another format: the kept one, else
 * Electron's own. (The .exe's own file icon: made the same way at build time, scripts/make-icon.js, into build/.)
 */
// (0.2.2: the site's 512 px PNG first, sharp on any screen; its favicon.ico (48 px) if that's gone)
const ICON_URLS = ['https://tankionline.com/android-chrome-512x512.png', 'https://tankionline.com/favicon.ico'];
const iconFile = () => path.join(app.getPath('userData'), 'window-icon.png');
let windowIcon = null;
function keptIcon() {
  if (windowIcon) return windowIcon;
  try { const img = nativeImage.createFromPath(iconFile()); if (!img.isEmpty()) windowIcon = img; } catch { /* none yet */ }
  return windowIcon;
}
/** An .ico's biggest picture as top-down BGRA pixels { w, h, px }, or null. Entries: PNG or 32-bit BMP. */
function icoPicture(buf) {
  if (buf.length < 6 || buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;
  let best = null;
  for (let i = 0, n = Math.min(buf.readUInt16LE(4), 32); i < n; i++) {
    const o = 6 + 16 * i;
    if (o + 16 > buf.length) break;
    const e = { w: buf[o] || 256, size: buf.readUInt32LE(o + 8), off: buf.readUInt32LE(o + 12) };
    if (e.off + e.size <= buf.length && (!best || e.w > best.w)) best = e;
  }
  if (!best) return null;
  const d = buf.subarray(best.off, best.off + best.size);
  if (d.subarray(0, 4).toString('hex') === '89504e47') {
    const img = nativeImage.createFromBuffer(d);
    if (img.isEmpty()) return null;
    const { width: w, height: h } = img.getSize();
    return { w, h, px: img.toBitmap() };
  }
  // (BMP: header, then rows bottom-up, BGRA; the height counts the transparency mask too)
  const hdr = d.readUInt32LE(0), w = d.readInt32LE(4), h = d.readInt32LE(8) / 2;
  if (d.readUInt16LE(14) !== 32 || w <= 0 || h <= 0 || w > 512 || hdr + w * h * 4 > d.length) return null;
  const px = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) d.copy(px, y * w * 4, hdr + (h - 1 - y) * w * 4, hdr + (h - y) * w * 4);
  return { w, h, px };
}
/** A PNG or .ico from the site as top-down BGRA pixels, at most 256 px (window icons need no more), or null. */
function iconPicture(buf) {
  if (buf.subarray(0, 4).toString('hex') !== '89504e47') return icoPicture(buf);
  let img = nativeImage.createFromBuffer(buf);
  if (img.isEmpty()) return null;
  if (img.getSize().width > 256) img = img.resize({ width: 256, height: 256, quality: 'best' });
  const { width: w, height: h } = img.getSize();
  return { w, h, px: img.toBitmap() };
}
async function refreshIcon() {
  try {
    let pic = null, why = '';
    for (const url of ICON_URLS) {
      try {
        const res = await net.fetch(url);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        pic = iconPicture(Buffer.from(await res.arrayBuffer()));
        if (pic) break;
        why = 'unknown icon format';
      } catch (err) { why = String(err && err.message || err); }
    }
    if (!pic) throw new Error(why);
    // (turned 180°: top-down pixels in reverse order)
    const out = Buffer.alloc(pic.px.length);
    for (let i = 0, n = pic.w * pic.h; i < n; i++) pic.px.copy(out, (n - 1 - i) * 4, i * 4, i * 4 + 4);
    const img = nativeImage.createFromBitmap(out, { width: pic.w, height: pic.h });
    if (img.isEmpty()) throw new Error('empty');
    const png = img.toPNG();
    let old = null;
    try { old = fs.readFileSync(iconFile()); } catch { /* first time */ }
    if (!old || !old.equals(png)) fs.writeFileSync(iconFile(), png);
    windowIcon = img;
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.setIcon(img);
  } catch (err) {
    log('window icon: not taken from the game\'s site:', String(err && err.message || err));
  }
}

// ------------------------------------------------------------ crash logs

/** What's switched differently than a new client's, for a crash log: on / off switches only, no texts. */
function crashSettings(id) {
  const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x.webContents.id === id);
  const s = settingsFor(w ? w.webContents : null) || settings;
  return Object.keys(DEFAULT_SETTINGS).filter((k) => typeof DEFAULT_SETTINGS[k] === 'boolean' && typeof s[k] === 'boolean' && s[k] !== DEFAULT_SETTINGS[k]).map((k) => `${k} ${s[k] ? 'on' : 'off'}`);
}
/** freeze.js's news into a crash log. A picture standing still while nobody is there = the display is off, the PC locked. */
function freezeLog(id, what, ev, d) {
  if (what === 'picture' && ev === 'start' && powerMonitor.getSystemIdleState(60) !== 'active') return;
  crash.freeze(id, what, ev, d);
}
// F8 › Send feedback: how many there are, and their folder
ipcMain.handle('tk:crash-logs', (e) => (fromGame(e) ? crash.list().length : 0));
ipcMain.on('tk:crash-open', (e) => { if (fromGame(e) && crash.list().length) shell.openPath(crash.dir()); });

// --------------------------------------------------------------- lifecycle

/*
 * One client at a time (0.2.4): a second start (another click on the shortcut, the installer's "run", npm start while
 * the installed one runs) brings the running client's window to the front and ends. Two copies on one data folder
 * never worked: the second waited forever on the first's locked storage, with no window (and emptied the log).
 * The lock is per data folder, so it comes after app.setPath('userData').
 */
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && x !== profileWin && !replayWindow.is(x));
    if (!w) return;
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    try {
      crash.start({ log, logFile,
        // (names that are never in a crash log: every account known here)
        names: () => [...accounts.allNames(), ...Object.values(loadProfiles().accounts).map((a) => a.name), ...Object.keys(loadProfiles().accounts)],
        game: (id) => { const rep = patchReports.get(id) || [...patchReports.values()].pop() || []; return { ...freeze.info(id), script: (rep.find((p) => p.script) || {}).script || '', patches: rep.filter((p) => !p.names || !p.ok) }; },
        settings: crashSettings });
    } catch (err) { log('crash logs:', String(err && err.message || err)); }
    createWindow();
    disk.onNews((t) => log(t)); // (after createWindow: it starts the session's log)
    // (Manual: what waits now is left from a session that ended without closing, a crash: not "never answered". It's asked about in the lobby like any other, his word
    // 2026-12-10 "may as well go and ask"; the next battle or closing the client lets it go)
    refreshIcon();
    updater.start(); // (installed version: checks GitHub for a newer release; updater.js)
    if (dataMoved) log(dataMoved === 'moved' ? `data folder moved: ${OLD_DATA_DIR} -> ${DATA_DIR}` : `data folder: could not move the old one (${dataMoved}), using it for now`);
  });
}

app.on('window-all-closed', () => app.quit());


// (the graphics process and the other helpers ending: into the log as well; a graphics crash can take the page along)
app.on('child-process-gone', (_e, d) => {
  if (d.reason !== 'clean-exit') log(`${d.type} process gone: ${d.reason} (exit code ${d.exitCode})${d.name ? ` [${d.name}]` : ''}`);
  crash.gone(d.type, d);
});
// (a battle recorded right before closing: written now, not after the timer)
app.on('will-quit', saveNow);
