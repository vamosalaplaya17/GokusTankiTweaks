'use strict';

/**
 * Runs inside the game window before the game's own scripts.
 *
 *  1. Settings          – loaded from the main process
 *  2. Official API      – window.electronAPI, as the official client provides
 *  3. HUD elements      – the list of everything the menu can toggle/move
 *  4. HUD runtime       – window.__tkHud, called by the patched game script
 *  5. CSS for HTML parts
 *  6. Radar geometry    – game units <-> screen pixels
 *  7. UI: menu + layout editor (in a shadow DOM, isolated from game CSS)
 *
 * Hotkey: F8 by default (changeable in the game's settings › Controls) opens/closes the menu. Esc leaves edit mode.
 */

const { ipcRenderer } = require('electron');

// Only on the game's own pages. Elsewhere (a social login's provider page the game sends you to, the
// login pop-up window, the "can't reach the game" note) the client does nothing at all: no other site
// ever sees its functions. (Stopping a preload = throwing; the page itself loads on as usual.)
if (location.protocol !== 'https:' || !/(^|\.)tankionline\.com$/.test(location.hostname) || window.opener) {
  throw new Error(`Goku's Tanki Tweaks: not the game's page (${location.hostname || location.protocol}), client off here`);
}

/*
 * The login vault (0.2.15, his wish: a copied data folder must not log anyone in). The game's "remember me" pass and its
 * 2FA device trust (entrance_hash_key, name-userHash, single_entrance_hash_key, two_fa_hash_key) never reach its
 * localStorage (on disk, unencrypted): window.localStorage is a stand-in that keeps those four in this page's memory and
 * in accounts.js's vault (encrypted with Windows' encryption for this Windows user), everything else in the real storage.
 * The game reads and writes them as before, both ways it does (getItem / setItem / removeItem and storage[key] = value):
 * logins, Log out, the account switcher work as they did. Keys found in the real storage (from before) move into the
 * vault at the first start. Without Windows' encryption (vault off): the storage as before.
 */
// (the real storage, also for the client's own storage watch below: window.localStorage is the stand-in from here on)
const REAL_LS = (() => { try { return window.localStorage; } catch (e) { return null; } })();
(function loginVault() {
  const real = REAL_LS;
  let v = null;
  try { v = ipcRenderer.sendSync('tk:vault-get'); } catch (e) { v = null; }
  if (!real || !v || !v.on) return;
  const SECRET = new Set(['entrance_hash_key', 'name-userHash', 'single_entrance_hash_key', 'two_fa_hash_key']);
  const mem = new Map(Object.entries(v.keys || {}));
  const persist = () => { try { ipcRenderer.sendSync('tk:vault-set', Object.fromEntries(mem)); } catch (e) { /* kept in memory */ } };
  // (from before: into the vault (the storage's newer than the vault's), out of the storage)
  let moved = false;
  for (const k of SECRET) {
    let s = null;
    try { s = real.getItem(k); } catch (e) { s = null; }
    if (s == null) continue;
    mem.set(k, s);
    try { real.removeItem(k); } catch (e) { /* stays */ }
    moved = true;
  }
  if (moved) { persist(); ipcRenderer.send('tk:log', 'logins: moved out of the game’s storage into the encrypted vault'); }
  const isS = (k) => typeof k === 'string' && SECRET.has(k);
  const api = {
    getItem: (k) => { k = String(k); return isS(k) ? (mem.has(k) ? mem.get(k) : null) : real.getItem(k); },
    setItem: (k, val) => { k = String(k); if (isS(k)) { const s = String(val); if (mem.get(k) !== s) { mem.set(k, s); persist(); } } else real.setItem(k, val); },
    removeItem: (k) => { k = String(k); if (isS(k)) { if (mem.delete(k)) persist(); } else real.removeItem(k); },
    clear: () => { real.clear(); if (mem.size) { mem.clear(); persist(); } },
    key: (i) => real.key(i),
  };
  const proxy = new Proxy(real, {
    get(t, p) {
      if (Object.prototype.hasOwnProperty.call(api, p)) return api[p];
      if (p === 'length') return real.length;
      if (isS(p)) return mem.has(p) ? mem.get(p) : undefined;
      const x = Reflect.get(real, p);
      return typeof x === 'function' ? x.bind(real) : x;
    },
    set(t, p, val) { if (isS(p)) api.setItem(p, val); else real[p] = val; return true; },
    deleteProperty(t, p) { if (isS(p)) api.removeItem(p); else delete real[p]; return true; },
    has(t, p) { return isS(p) ? mem.has(p) : p in real; },
  });
  try {
    Object.defineProperty(window, 'localStorage', { configurable: true, enumerable: true, get: () => proxy });
  } catch (e) { ipcRenderer.send('tk:log', `logins: vault not installed (${e && e.message})`); }
})();

// ===================================================================== 1. settings

const VERSION = ipcRenderer.sendSync('tk:version') || '';
/*
 * The settings of this window's account (its profile, main.js): asked with the game's saved login and the game's
 * settings in this storage. The answer's `game` = that account's game settings, written here before the game
 * starts (its settings.* keys exactly as in the profile; "changed by the user" keeps the game's FPS test away).
 */
const PROFILE = (() => {
  let hash = null;
  try { hash = localStorage.getItem('entrance_hash_key') || localStorage.getItem('name-userHash'); } catch (e) { /* none */ }
  const r = ipcRenderer.sendSync('tk:settings-get', { hash, game: gamePrefs() }) || {};
  if (r.game && typeof r.game === 'object' && Object.keys(r.game).length) writeGamePrefs(r.game, r.key);
  return r;
})();
const settings = PROFILE.settings || {};
/*
 * V is the client's hide-the-HUD key; the game had it as Drop Flag's second key. Patch dropFlagV takes it out of the
 * game's default; keys set by hand are stored as "keys.DropFlag.<i>" = "<code>,<ctrl>" (plain or the player's "<n>_"
 * layer): a stored V comes off ONCE per storage layer (flag tk-dfv:<layer>), before the game reads its keys, so putting
 * V back by hand later stays. (0.2.9)
 */
(function freeDropFlagV() {
  try {
    const layers = new Map();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      const m = /^(-?\d+_)?keys\.DropFlag\.\d+$/.exec(k || '');
      if (m) (layers.get(m[1] || '') || layers.set(m[1] || '', []).get(m[1] || '')).push(k);
    }
    for (const [layer, keys] of layers) {
      const flag = `tk-dfv:${layer}`;
      if (localStorage.getItem(flag)) continue;
      localStorage.setItem(flag, '1');
      for (const k of keys) if (/^KeyV,/.test(localStorage.getItem(k) || '')) localStorage.removeItem(k);
    }
  } catch (e) { /* the game's keys as they are */ }
})();
/** The game's hash of a player's id (Kotlin Long hashCode: low ^ high): the number of its "<n>_settings..." keys. */
function userPrefix(key) {
  try {
    const id = BigInt(`0x${key}`);
    return String((Number(id & 0xffffffffn) | 0) ^ (Number((id >> 32n) & 0xffffffffn) | 0));
  } catch (e) { return null; }
}
/*
 * A profile's game settings into the storage (key: whose they are). A setting of the storage that the profile doesn't
 * have goes, but only from a GROUP the profile has (settings.control, settings:audio, settings.graphics ..., plain or
 * the account's own "<n>_" ones): a profile saved before its group was known (controls before 0.1.183, sound before
 * 0.1.228) leaves that group as it is, the next save takes it in. Other players' keys are left alone.
 */
// (a function declaration, not a const: PROFILE above calls writeGamePrefs before this line runs; as a const it threw
// there, caught silently, and a window that started with another account kept the storage's game settings, 0.1.228)
// (0.2.15: the key bindings "keys.<Action>.<n>" are the group "keys")
function settingsGroup(k) { const m = /^(-?\d+_)?(settings[.:][a-z]+|keys(?=\.))/i.exec(k); return m ? `${m[1] ? 'own:' : ''}${m[2]}` : null; }
function writeGamePrefs(game, key) {
  try {
    const pre = key ? `${userPrefix(key)}_` : null;
    const groups = new Set(Object.keys(game).map(settingsGroup).filter(Boolean));
    // (groups the profile owns even without keys of them, main.js gameFor: plain and this account's own)
    for (const g of Array.isArray(game['tk:clear']) ? game['tk:clear'] : []) if (typeof g === 'string') { groups.add(g); groups.add(`own:${g}`); }
    const ownAny = !!pre && Object.keys(game).some((k) => k.startsWith(pre));
    for (const k of Object.keys(gamePrefs())) {
      if (k in game) continue;
      const g = settingsGroup(k);
      const own = /^-?\d+_/.test(k);
      if (!g || (own && !(pre && k.startsWith(pre)))) continue; // (other players' keys: left alone)
      // what profiles always held goes when the profile lacks it: plain "settings." keys, and the account's own ones
      // if the profile has any (since 0.1.183). Sound ("settings:audio", only in profiles since 0.1.228) only when the
      // profile has or owns that group: older profiles keep the storage's sound (0.1.236: 0.1.228 had narrowed every
      // group to that rule, so a group at its defaults in one profile kept the values of the profile used before)
      // (the key bindings, in profiles since 0.2.15: the same as sound, an older profile without any keeps the storage's)
      const audio = /settings:audio$|^(own:)?keys$/.test(g);
      if (groups.has(g) || (!audio && (!own || ownAny))) localStorage.removeItem(k);
    }
    for (const [k, v] of Object.entries(game)) if (typeof v === 'string') localStorage.setItem(k, v);
    localStorage.setItem('user_changed_graphics_settings', 'true');
  } catch (e) { /* no storage */ }
}

/*
 * "Custom battle interface" (settings.custom):
 *   off -> the game is untouched: nothing hidden, nothing moved, the game's own
 *          "battle interface in the center" option works as usual.
 *   on  -> one of two presets applies. Each preset starts from one of the game's
 *          layouts and keeps its own hides, positions and radar:
 *            presets.normal   – the normal interface (radar top-left, bars at the bottom)
 *            presets.centered – the centered interface (bars on the tank)
 *          The game's center option is then decided by the preset.
 */
const emptyPreset = () => ({ hidden: {}, layout: {}, radar: null });
const VANILLA = Object.freeze({ hidden: Object.freeze({}), layout: Object.freeze({}), radar: null });
/*
 * Canvas parts of the HUD hidden right now: hidden in the preset, or (with the see-through end screen) while
 * the results are up: the battle's HUD stays under them for the chat, but not its radar, scoreboard,
 * supplies ... (hud._endHide, set by myStatsPanel).
 */
const END_HIDE = new Set(['radar', 'score', 'fund', 'overdrive', 'sideButtons', 'effects', 'supplies', 'ownBars']);
// (the key that hides / shows the whole HUD in a battle, hudToggleAll; a var up here: TWEAK_KEYS and save() use it)
var HUD_HIDE_KEY = { code: 'KeyV' };
var FRIENDS_KEY = { code: 'KeyF' }; // (opens the friends list in the lobby, friendsKeyScreen)
var ACCOUNTS_KEY = { code: 'F2' }; // (opens / closes the account switcher, 0.2.18)
var COPY_LINK_KEY = { code: 'KeyC', ctrl: true }; // (the battle preview's Copy link, copyLinkTarget)
// (the battle's pause menu: Invite friends and Battle list on keys, labelled like the game's P / I; pauseMenuKeys)
var PAUSE_KEYS = { invite: { code: 'KeyF', label: 'F' }, list: { code: 'KeyB', label: 'B' } };
// (the results screen, any of its pages: pro battles show the table at once, matchmaking opens on MISSIONS (0.2.14); its
// ESC / SPACE bar is on every page)
var RESULTS_SEL = '.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]';
const hidNow = (id) => !!prof().hidden[id] || !!hud._allHidden || (!!hud._endHide && END_HIDE.has(id) && !!document.querySelector(RESULTS_SEL));

/*
 * 0.1.20: presets have a name and a base (which of the game's two interfaces
 * they start from). "normal" and "centered" are the two built-in ones; you can
 * add your own (ids "p<time>"), rename them and delete your own.
 * Run at the start and whenever settings are taken over from main.js (a profile's settings may come without presets:
 * a fresh one has none until a page made them; 0.1.236), so the HUD always finds plain objects.
 */
const BUILTIN = { normal: 'Normal', centered: 'Centered' };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
function normalizePresets() {
  if (!isObj(settings.presets)) {
    // Settings from 0.1.0–0.1.5: one set of hides/positions, radar per mode.
    const hidden = isObj(settings.hidden) ? settings.hidden : {};
    const layout = isObj(settings.layout) ? settings.layout : {};
    const radar = isObj(settings.radar) ? settings.radar : {};
    settings.presets = {
      normal: { hidden: { ...hidden }, layout: { ...layout }, radar: radar.normal || null },
      centered: { hidden: { ...hidden }, layout: { ...layout }, radar: radar.centered || null },
    };
    settings.custom = !!(Object.keys(hidden).length || Object.keys(layout).length || radar.normal || radar.centered);
    settings.preset = radar.centered && !radar.normal ? 'centered' : 'normal';
  }
  for (const k of Object.keys(BUILTIN)) settings.presets[k] = { ...emptyPreset(), ...(isObj(settings.presets[k]) ? settings.presets[k] : {}) };
  for (const [k, pr] of Object.entries(settings.presets)) {
    if (!isObj(pr)) { delete settings.presets[k]; continue; }
    settings.presets[k] = { ...emptyPreset(), ...pr };
    const p = settings.presets[k];
    if (!isObj(p.hidden)) p.hidden = {};
    if (!isObj(p.layout)) p.layout = {};
    if (!isObj(p.radar)) p.radar = null;
    if (p.base !== 'centered' && p.base !== 'normal') p.base = k === 'centered' ? 'centered' : 'normal';
    if (typeof p.name !== 'string' || !p.name.trim()) p.name = BUILTIN[k] || 'My preset';
    // 0.1.19: chat box / chat history visibility is the game's own "Show chat" setting
    delete p.hidden.chat;
    delete p.hidden.chatHistory;
  }
  // (an own key only: "constructor" or "toString" would be found on any object, 0.1.236)
  if (typeof settings.preset !== 'string' || !Object.prototype.hasOwnProperty.call(settings.presets, settings.preset)) settings.preset = 'normal';
  const ui = isObj(settings.menuUi) ? settings.menuUi : {};
  settings.menuUi = { ...ui, collapsed: isObj(ui.collapsed) ? ui.collapsed : {}, open: isObj(ui.open) ? ui.open : {} };
  // Tab statistics columns the player turned off ({ gs, device, defence, score, kd })
  if (!isObj(settings.tabHide)) settings.tabHide = {};
  if (!Array.isArray(settings.menuKeys)) settings.menuKeys = [{ code: 'F8' }, null, null];
  settings.menuKeys = [settings.menuKeys.find(Boolean) || null, null, null]; // one key
}
normalizePresets();
if (settings.tabAlterations === false) { settings.tabHide.device = true; settings.tabHide.defence = true; }
delete settings.tabAlterations;
settings.custom = !!settings.custom;

/** What the game should show right now (read-only): the active preset, or vanilla. */
function prof() {
  return settings.custom ? settings.presets[settings.preset] : VANILLA;
}
/** The preset being edited (only while custom is on). */
function cur() {
  return settings.presets[settings.preset];
}
/** Which of the game's interfaces the active preset builds on: 'normal' | 'centered'. */
function baseOf() {
  return cur().base === 'centered' ? 'centered' : 'normal';
}

let saveTimer = null;
/*
 * Darker background (0.2.19, his wish; setting darkBg): the game's blue gradient (#395673 in the middle bottom, #001926 at
 * the edges) in dark grey. Patch darkBg turns the gradient's colours into the variables set here; the loading screen
 * before the game's script (the page's own .preloader) gets the same by a rule. Set at once at the page's start (the
 * loading screen) and again whenever the settings are saved (the F8 switch: live).
 */
// (the page's gradient (#395673 -> #001926) and the lobby's layer over it (#203040 -> #03080D): both dark grey)
const DARK_BG = ['#08090a', '#010101', '#060708', '#000000'];
function darkBg() {
  if (!document.documentElement) return;
  let st = document.getElementById('tk-darkbg');
  if (settings.darkBg === false) { if (st) st.remove(); return; }
  if (st) return;
  st = document.createElement('style');
  st.id = 'tk-darkbg';
  st.textContent = `:root { --tk-bg1: ${DARK_BG[0]}; --tk-bg2: ${DARK_BG[1]}; --tk-bg3: ${DARK_BG[2]}; --tk-bg4: ${DARK_BG[3]}; }`
    // (the loading screen's logo upside down, as the client's own icon (the game's turned 180°), his wish 0.2.19: the page's
    // first loading screen and the game's own one use the same picture. The page's is centred by translate(-50%, -50%):
    // the turn goes into that transform ("rotate" alone turned it around its unshifted place: off to the side); the
    // game's own is placed without a transform: "rotate" turns it in place)
    + ' .preloader img.logo { transform: translate(-50%, -50%) rotate(180deg) !important; }'
    + ' img[src*="/static/images/logo."]:not(.logo) { rotate: 180deg; }'
    + ` .preloader { background: radial-gradient(50% 100% at 50% 100%, ${DARK_BG[0]} 0%, ${DARK_BG[1]} 100%) !important; }`;
  (document.head || document.documentElement).append(st);
}
/*
 * Settings over the screen behind (0.2.19, his wish: "some hover menu so you can still see the screen behind"; setting
 * settingsOverlay). The game shows one screen at a time and stops drawing the hangar on its settings screen (checked: the
 * hangar's canvas stays empty there), so the main menu is pictured just before: while the pointer is on the main menu's
 * items (main.js capturePage, half size, at most every 1.5 s), drawn blurred and darkened into a canvas behind the
 * settings (#tk-setbg, in #root before the game's #app-root). The look itself is CSS (html[data-tk-setov] + :has on the
 * settings' own block), so it's there the moment the settings open. A click beside the panel = the game's back. No picture
 * (opened another way, or too old): the dark background only.
 */
const SET_BLOCK = '.SettingsComponentStyle-blockContentOptions';
// (more screens as a panel like the settings, 0.2.19 his wish: Invitations (the pause menu's Invite friends; its panel = the
// game's centre block) and the friends list (its list block). screen: the game's screen names; card: the element made
// the card)
const INVW_BLOCK = '.InvitationWindowsComponentStyle-centerBlock';
const PANELS = [
  { id: 'invite', card: INVW_BLOCK, screen: (g) => g === 'Lobby.Battles.List.InviteToBattle' },
  { id: 'friends', card: '.FriendListComponentStyle-containerFriends', screen: (g) => /^Lobby\.Friends\./.test(g) },
];
const panelScreen = (g) => !!g && PANELS.some((p) => p.screen(g));
const SETOV_CSS = `
html[data-tk-setov] #app-root > div:has(${SET_BLOCK}) { background: transparent !important; }
html[data-tk-setov] body:has(${SET_BLOCK}) #tk-setbg { display: block; }
html[data-tk-setov] ${SET_BLOCK} { background: rgba(14, 17, 20, .93); border: 1px solid rgba(255, 255, 255, .08); border-radius: .9em;
  box-shadow: 0 1.5em 4.5em rgba(0, 0, 0, .55); margin-top: 1.4em; padding: 1.6em 1.6em 1.6em 0 !important; }
/* (the game's content box has its padding on top of a height of 100%: it stuck out 30 px below, which shows with a frame.
   Its height less that padding, not box-sizing: that made it narrower, and the wider rows inside (Controls, Security) were
   cut off at both sides) */
html[data-tk-setov] ${SET_BLOCK} .SettingsComponentStyle-scrollingMenu { padding-top: 1.8em !important; height: calc(100% - 1.8em) !important;
  border-radius: .6em; }
/* (the Support tab's few lines in the middle of the box, 0.2.19, his wish) */
html[data-tk-setov] ${SET_BLOCK} .SettingsComponentStyle-scrollingMenu[data-tk-setmid] { flex-direction: column; justify-content: center; }
html[data-tk-setov] ${SET_BLOCK} .SettingsComponentStyle-scrollingMenu[data-tk-setmid] > * { flex: none; height: auto !important; min-height: 0 !important; }
#tk-setbg { display: none; position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
/* (patch keepHangar: the real hangar keeps running under the settings: blurred live, the picture isn't needed) */
html[data-tk-setov] #app-root:has(> canvas.-visible:not(#tankPreviewCanvas)) > div:has(${SET_BLOCK}) {
  backdrop-filter: blur(.75em) brightness(.55) saturate(.9); }
html[data-tk-setov] body:has(#app-root > canvas.-visible:not(#tankPreviewCanvas)) #tk-setbg { display: none !important; }
/* (shown, the game lifts the hangar's canvas above the screens: under the settings it goes below them, with the copy of
   the main menu (#tk-menucopy, after #app-root) above it; #root isolated so both stay above its own background) */
html[data-tk-setov] body:has(${SET_BLOCK}) #root { isolation: isolate; }
html[data-tk-setov] #app-root:has(> div ${SET_BLOCK}) > canvas:not(#tankPreviewCanvas) { z-index: -1 !important; }
#tk-menucopy { display: none; position: absolute; inset: 0; z-index: -1; pointer-events: none; }
html[data-tk-setov] body:has(${SET_BLOCK}) #tk-menucopy[data-tk-for="menu"] { display: block; }
/* (over a battle: the settings sit in the battle's own layer, whose full-screen dark background goes; the live battle behind
   blurred and darker. No picture / copy of the main menu there) */
html[data-tk-setov] .BattleComponentStyle-canvasContainer > div:has(${SET_BLOCK}) { background: transparent !important;
  backdrop-filter: blur(.75em) brightness(.55) saturate(.9); }
html[data-tk-setov] body:has(.BattleComponentStyle-canvasContainer ${SET_BLOCK}) :is(#tk-setbg, #tk-menucopy) { display: none !important; }
/* (Invitations and the friends list the same way (PANELS, panelOverlay): the layers from the card up to its screen
   marked, their backgrounds see-through, the outermost one blurs what's behind: the battle, or in the lobby the hangar
   with the copy of the main menu) */
html[data-tk-setov] body:has([data-tk-panel]) [data-tk-panelov] { background: transparent !important; background-image: none !important; }
html[data-tk-setov] body:has([data-tk-panel]) [data-tk-panelov="root"] { backdrop-filter: blur(.75em) brightness(.55) saturate(.9); }
html[data-tk-setov] body:has([data-tk-panel]) #root { isolation: isolate; }
html[data-tk-setov] #app-root:has([data-tk-panel]) > canvas:not(#tankPreviewCanvas) { z-index: -1 !important; }
html[data-tk-setov] body:has([data-tk-panel]):not(:has(.BattleComponentStyle-canvasContainer [data-tk-panel])) #tk-menucopy[data-tk-for="menu"] { display: block; }
/* (the card: a layer behind the block's contents, measured from them (panelMeasure: --tk-pl / -pt / -pw / -ph); the game's
   block keeps its own sizes: padding on it squeezed Invitations (rows cut off, INVITE outside), and the friends list's
   column is centred by its size) */
html[data-tk-setov] [data-tk-panel] { isolation: isolate; }
/* (REQUEST tab, his wish "make it look better": a title like the friends tab's, a flat header, rows like the friends list's
   (taller, rounded, a larger rank picture and name), ACCEPT filled green, DECLINE / DECLINE ALL a red outline; the table
   lined up with the header row (panelMeasure)) */
html[data-tk-setov] [data-tk-panel="friends"] [data-tk-reqtitle] { margin-right: auto; align-self: center; font-weight: 700; font-size: 1.3em;
  color: #fff; text-transform: uppercase; white-space: nowrap; }
html[data-tk-setov] [data-tk-panel="friends"] [data-tk-reqtitle] b { margin-left: .35em; color: rgb(255, 188, 9); }
html[data-tk-setov] [data-tk-panel="friends"] [class*="FriendRequestComponentStyle-buttonDeclineAll"] { height: 2.5em !important; padding: 0 1.4em !important;
  width: auto !important; background: transparent !important; border: 1px solid rgba(255, 124, 124, .45) !important; border-radius: .45em; transition: background .15s; }
html[data-tk-setov] [data-tk-panel="friends"] [class*="FriendRequestComponentStyle-buttonDeclineAll"]:hover { background: rgba(255, 124, 124, .12) !important; }
/* (the NAME / ACTION header left out, his call: only a sort by name) */
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-thead { display: none !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row { min-height: 3.3em !important; height: 3.3em !important; align-items: center;
  background: rgba(255, 255, 255, .06) !important; border-radius: .45em; transition: background .15s; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row:hover { background: rgba(255, 255, 255, .1) !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row td { align-self: center; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="InviteUsersComponentStyle-rangContainer"],
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="InviteUsersComponentStyle-rangNormal"] { width: 2em !important; height: 2em !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="InviteUsersComponentStyle-rangContainer"] { margin-right: .5em; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="InviteUsersComponentStyle-sizeNickName"] span { font-size: 1.15rem !important; font-weight: 500; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row :is([class*="FriendRequestComponentStyle-buttonDecline"], [class*="FriendRequestComponentStyle-buttonAccept"]) {
  height: 2.1em !important; min-width: 7em; padding: 0 .9em !important; box-sizing: border-box; display: flex; align-items: center; justify-content: center;
  border-radius: .4em; cursor: pointer; transition: background .15s, filter .15s; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row :is([class*="FriendRequestComponentStyle-buttonDecline"], [class*="FriendRequestComponentStyle-buttonAccept"]) span {
  font-size: .9em !important; font-weight: 700 !important; letter-spacing: .04em; text-transform: uppercase; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="FriendRequestComponentStyle-buttonDecline"] { background: transparent !important;
  border: 1px solid rgba(255, 124, 124, .45) !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="FriendRequestComponentStyle-buttonDecline"]:hover { background: rgba(255, 124, 124, .12) !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="FriendRequestComponentStyle-buttonAccept"] { background: rgb(118, 255, 51) !important;
  border: 1px solid rgb(118, 255, 51) !important; margin-left: .5em; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="FriendRequestComponentStyle-buttonAccept"] span { color: rgb(12, 28, 4) !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="FriendRequestComponentStyle-buttonAccept"]:hover { filter: brightness(1.12); }

html[data-tk-setov] [data-tk-panel="friends"][style*="--tk-tbmax"] .TableComponentStyle-table { height: auto !important; min-height: 0 !important; flex: none !important; }
/* (the game's body: min-height 39em, height inherit) */
html[data-tk-setov] [data-tk-panel="friends"][style*="--tk-tbmax"] .TableComponentStyle-tBody { height: auto !important; min-height: 0 !important; flex: none !important; max-height: var(--tk-tbmax); }
html[data-tk-setov] [data-tk-panel][style*="--tk-pw"]::before { content: ''; position: absolute; z-index: -1; pointer-events: none;
  left: var(--tk-pl); top: var(--tk-pt); width: var(--tk-pw); height: var(--tk-ph); background: rgba(14, 17, 20, .93);
  border: 1px solid rgba(255, 255, 255, .08); border-radius: .9em; box-shadow: 0 1.5em 4.5em rgba(0, 0, 0, .55); box-sizing: border-box; }`;
const setOv = { bmp: null, at: 0, asking: false, drawn: 0 };
function settingsSnap() {
  if (settings.settingsOverlay === false || setOv.asking || Date.now() - setOv.at < 1500) return;
  setOv.asking = true;
  ipcRenderer.invoke('tk:snap').then(async (buf) => {
    if (!buf || !buf.length) return;
    const bmp = await createImageBitmap(new Blob([buf], { type: 'image/jpeg' }));
    if (setOv.bmp && setOv.bmp.close) setOv.bmp.close();
    setOv.bmp = bmp;
    setOv.at = Date.now();
  }).catch(() => {}).finally(() => { setOv.asking = false; });
}
/** The picture into the canvas: blurred, darker (only when the settings open with a new one). */
function settingsBackdrop() {
  const root = document.getElementById('root');
  if (!root) return;
  let c = document.getElementById('tk-setbg');
  if (!c) { c = document.createElement('canvas'); c.id = 'tk-setbg'; root.insertBefore(c, root.firstChild); }
  if (setOv.drawn === setOv.at) return;
  setOv.drawn = setOv.at;
  const w = Math.max(1, Math.round(innerWidth / 2)), h = Math.max(1, Math.round(innerHeight / 2));
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#06080a';
  g.fillRect(0, 0, w, h);
  // (a picture of the main menu from the last 5 minutes; a bit larger than the window, so the blur has no light edge)
  if (setOv.bmp && Date.now() - setOv.at < 300000) {
    g.filter = 'blur(9px) brightness(.5) saturate(.85)';
    g.drawImage(setOv.bmp, -w * 0.03, -h * 0.03, w * 1.06, h * 1.06);
    g.filter = 'none';
  }
}
function settingsOverlay() {
  if (!document.documentElement) return;
  // (in a battle too, 0.2.19 his wish: there the live battle is behind it, blurred; the main menu's picture / copy only in
  // the lobby)
  const on = settings.settingsOverlay !== false;
  if (on !== document.documentElement.hasAttribute('data-tk-setov')) document.documentElement.toggleAttribute('data-tk-setov', on);
  if (!on) return;
  if (!document.getElementById('tk-setov-css')) { const st = document.createElement('style'); st.id = 'tk-setov-css'; st.textContent = SETOV_CSS + SETTABS_CSS; (document.head || document.documentElement).append(st); }
  const block = document.querySelector(SET_BLOCK);
  if (!block) return;
  if (!block.closest('.BattleComponentStyle-canvasContainer')) { settingsBackdrop(); menuCopyShow(); }
  // (over a battle: in front once more when the panel appears, in case the game put it in the background before its screen
  // said Settings (patch battleBehind keeps it there from then on))
  else if (hud._setFront !== block) { hud._setFront = block; try { if (window.__tkBattleFront) window.__tkBattleFront(); if (window.__tkBattleShow) window.__tkBattleShow(); } catch (e) { /* stays */ } }
  // (the Support tab = the last of the tabs, marked active by the game (SettingsMenuComponentStyle-activeItemOptions): its
  // content centred in the box)
  const items = block.querySelectorAll('[class*="SettingsMenuComponentStyle-menuItemOptions"]');
  const last = items[items.length - 1];
  const mid = !!last && [...last.classList].some((c) => /activeItemOptions$/.test(c));
  const box = block.querySelector('.SettingsComponentStyle-scrollingMenu');
  if (box && box.hasAttribute('data-tk-setmid') !== mid) box.toggleAttribute('data-tk-setmid', mid);
  settingsTabs(block);
}
/*
 * Invitations and the friends list as a panel like the settings (0.2.19, his wish; same switch): the screen's block a
 * card ([data-tk-panel]), the layers from it up to its screen marked ([data-tk-panelov]: their backgrounds see-through,
 * the outermost one blurs what's behind). Behind it the battle keeps running (keepBattle; brought to the front once when it
 * appears), in the lobby the hangar (keepHangar) with the copy of the main menu. A click beside it = back.
 */
/*
 * The client's battle extras (CTF blink box, flag countdowns, battle timer) hang on the page itself, above everything (his
 * find: they stayed sharp over a panel's blur). While a panel or the settings are open over a battle they move into the
 * battle's own layer, right before the panel's layer, without their high stacking order: they're then part of what's
 * behind the panel, blurred by it and covered by its card as the battle itself. Closed: back on the page as before.
 */
const BATTLE_EXTRAS = '.tk-ctf-blink, .tk-flagtimer, #tk-battletimer';
function battleExtrasPlace() {
  const els = document.querySelectorAll(BATTLE_EXTRAS);
  if (!els.length) return;
  let layer = null;
  if (settings.settingsOverlay !== false) {
    const cont = document.querySelector('.BattleComponentStyle-canvasContainer');
    const panel = cont && (cont.querySelector('[data-tk-panel]') || cont.querySelector(SET_BLOCK));
    layer = panel ? panel.closest('[data-tk-panelov="root"]') || panel.closest('.BattleComponentStyle-canvasContainer > div') : null;
  }
  // (and the pause menu, his wish: its dark layer hid the blink entirely (they hid themselves under anything of the
  // game's). It isn't in the battle's layer but in the game's box layer (#modal-root, z-index 60, probed in his battle):
  // the extras stay on the page, only without their high stacking order: under it, darkened like the score box)
  const pause = !layer && [...document.querySelectorAll('#modal-root [class*="BattlePauseMenuComponentStyle-"]')].some((x) => x.getClientRects().length);
  for (const el of els) {
    if (pause) {
      if (!el.hasAttribute('data-tk-behind')) el.setAttribute('data-tk-behind', '');
      if (el.style.zIndex !== 'auto') el.style.zIndex = 'auto';
    } else if (layer) {
      // (moved only when not already in that layer before the panel: a move is a page change, the observer calls this
      // again; with several extras each one is "before the panel", not each one right before it)
      const placed = el.parentElement === layer.parentElement && !!(el.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (!placed) layer.parentElement.insertBefore(el, layer);
      if (!el.hasAttribute('data-tk-behind')) el.setAttribute('data-tk-behind', '');
      if (el.style.zIndex !== 'auto') el.style.zIndex = 'auto';
    } else if (el.hasAttribute('data-tk-behind')) {
      el.removeAttribute('data-tk-behind');
      el.style.zIndex = '';
      document.body.append(el);
    }
  }
}
setInterval(() => { try { battleExtrasPlace(); } catch (e) { /* next tick */ } }, 150);
/** The panels' cards: around their contents (+ room), at most to just above the window's bottom. */
function panelMeasure() {
  for (const block of document.querySelectorAll('[data-tk-panel]')) panelMeasureOne(block);
}
function panelMeasureOne(block) {
  const friends = block.getAttribute('data-tk-panel') === 'friends';
  const pos = getComputedStyle(block).position;
  if (pos === 'static') block.style.position = 'relative';
  // (the friends list shifted down a little, clear of the tab line: relative, the game's layout stays as it is)
  if (friends && (pos === 'static' || pos === 'relative') && block.style.top !== '1.1em') block.style.top = '1.1em';
  const b = block.getBoundingClientRect();
  let l = Infinity, t = Infinity, r = -Infinity, bo = -Infinity;
  for (const c of block.children) {
    const x = c.getBoundingClientRect();
    if (!x.width || !x.height) continue;
    l = Math.min(l, x.left); t = Math.min(t, x.top); r = Math.max(r, x.right); bo = Math.max(bo, x.bottom);
  }
  if (l === Infinity) return;
  // (left / right: the friends list's header row (search / Decline all), the same on both tabs: REQUEST's table reaches a
  // bit further out and its card came out wider, his find)
  // (Invitations the same by its header (search) row: its list reaches further right for the scrollbar, the gap on the
  // right came out bigger, his find)
  const head = block.querySelector(':scope > [class*="FriendRequestComponentStyle-blockInformationCommunity"], :scope > [class*="InvitationWindowsComponentStyle-header"]');
  const hr = head && head.getBoundingClientRect();
  if (hr && hr.width) { l = hr.left; r = hr.right; }
  // (REQUEST: its title with the number of requests, left of DECLINE ALL; the table lined up with that row (it sat 9 px
  // to the right))
  if (friends && head && /NoSearch/.test(head.className)) {
    let title = head.querySelector(':scope > [data-tk-reqtitle]');
    if (!title) { title = document.createElement('div'); title.setAttribute('data-tk-reqtitle', ''); title.innerHTML = 'Friend requests<b></b>'; head.prepend(title); }
    const n = String(block.querySelectorAll('.TableComponentStyle-tBody > tr').length);
    if (title.lastChild.textContent !== n) title.lastChild.textContent = n;
    const table = block.querySelector(':scope > .TableComponentStyle-table');
    if (table && hr.width) {
      const cur = parseFloat(table.dataset.tkShift || '0');
      const d = Math.round(hr.left - (table.getBoundingClientRect().left - cur));
      if (d !== cur) { table.style.transform = d ? `translateX(${d}px)` : ''; table.dataset.tkShift = String(d); }
    }
  }
  const em = parseFloat(getComputedStyle(block).fontSize) || 16;
  const px = 1.6 * em, py = 1.4 * em;
  // (the lowest the card goes. The friends tab: always down to there (his find: it grew a second after opening: the list
  // shows the online friends first, then all of them). REQUEST: the table as tall as its requests, up to the same bottom,
  // then it scrolls (his wish; the game's table body was always that tall))
  const maxBottom = innerHeight - (friends ? 2.2 : 0.8) * em;
  const tb = friends && block.querySelector('.TableComponentStyle-tBody');
  if (tb) {
    const table = tb.closest('.TableComponentStyle-table');
    const below = table ? Math.max(0, table.getBoundingClientRect().bottom - tb.getBoundingClientRect().bottom) : 0;
    const mh = `${Math.max(80, Math.round(maxBottom - py - tb.getBoundingClientRect().top - below))}px`;
    if (block.style.getPropertyValue('--tk-tbmax') !== mh) {
      block.style.setProperty('--tk-tbmax', mh);
      // (measured again with the table at its new height)
      bo = -Infinity;
      for (const c of block.children) { const x = c.getBoundingClientRect(); if (x.width && x.height) bo = Math.max(bo, x.bottom); }
    }
  }
  // (Invitations: the game sizes it for the full window, its buttons sat at the very bottom and the card's gap under
  // them came out smaller than at the sides (his find). The buttons go up to the side gap above the card's lowest
  // bottom, the player list shorter by as much (it would run under them). Measured each time from the game's own layout
  // (styles cleared and set again in one go: nothing drawn in between; the page watcher only reacts to added / removed
  // elements). A shorter list alone didn't move them (1st try): the buttons are moved themselves, after the list)
  const btns = !friends && block.querySelector('.InvitationWindowsComponentStyle-buttonsContainer');
  if (btns) {
    const users = block.querySelector('.InvitationWindowsComponentStyle-usersScroll');
    // (the drawn buttons' bottom, not their container's: it may have room below them)
    const low = () => {
      let y = -Infinity;
      for (const x of btns.querySelectorAll('.InvitationWindowsComponentStyle-backButton, .InvitationWindowsComponentStyle-inviteButton')) { const q = x.getBoundingClientRect(); if (q.height) y = Math.max(y, q.bottom); }
      return y === -Infinity ? btns.getBoundingClientRect().bottom : y;
    };
    btns.style.transform = '';
    if (users) users.style.maxHeight = '';
    const target = maxBottom - px;
    const d = Math.round(low() - target);
    if (d > 0) {
      if (users) users.style.maxHeight = `${Math.max(80, Math.round(users.getBoundingClientRect().height - d))}px`;
      const d2 = Math.round(low() - target);
      if (d2 > 0) btns.style.transform = `translateY(-${d2}px)`;
    }
    // (the card ends the side gap below the buttons, whatever of the game's reaches lower)
    bo = low();
  }
  bo = friends && block.querySelector('.FriendListComponentStyle-scrollCommunity') ? maxBottom : Math.min(bo + (btns ? px : py), maxBottom);
  // (the top: clear of the top bar)
  const cell = accFullscreenCell();
  const bar = cell && topBarOf(cell);
  const minTop = bar ? bar.getBoundingClientRect().bottom + 0.8 * em : 0;
  const top = Math.max(t - py, minTop);
  const v = { '--tk-pl': l - px - b.left, '--tk-pt': top - b.top, '--tk-pw': r - l + 2 * px, '--tk-ph': bo - top };
  for (const [k, n] of Object.entries(v)) { const val = `${Math.round(n)}px`; if (block.style.getPropertyValue(k) !== val) block.style.setProperty(k, val); }
}
function panelOverlay() {
  if (settings.settingsOverlay === false) return;
  try { panelMeasure(); } catch (err) { /* next change */ }
  for (const p of PANELS) {
    const block = document.querySelector(p.card);
    if (!block || block.getAttribute('data-tk-panel') === p.id) continue;
    block.setAttribute('data-tk-panel', p.id);
    const chain = [];
    let root = null;
    for (let x = block.parentElement; x && x !== document.body && x.id !== 'app-root' && x.id !== 'root'; x = x.parentElement) {
      chain.push(x);
      const up = x.parentElement;
      if (up && (up.id === 'app-root' || up.classList.contains('BattleComponentStyle-canvasContainer'))) { root = x; break; }
    }
    for (const x of chain) x.setAttribute('data-tk-panelov', x === root ? 'root' : '');
    if (!root && chain.length) chain[chain.length - 1].setAttribute('data-tk-panelov', 'root');
    const overBattle = accInBattle();
    if (overBattle) { try { if (window.__tkBattleFront) window.__tkBattleFront(); if (window.__tkBattleShow) window.__tkBattleShow(); } catch (err) { /* stays */ } }
    else menuCopyShow('menu');
  }
  try { panelMeasure(); } catch (err) { /* next change */ }
}

/*
 * The settings' tab list (0.2.19, his wish: "make the list prettier", "a search bar at the top"): compact rounded rows with
 * an icon each (by the tab's place: the game's order GAME BATTLE GRAPHICS SOUND CONTROLS ACCOUNT SECURITY SUPPORT, or by
 * the English name), the game's sliding highlight replaced by the active row's own look. Above them a search over every
 * setting: the game builds only the open tab, so each tab's labels are learnt when it shows (settings.settingsIndex,
 * learnt, never shared); tabs not known yet are gone through once when the search field gets the focus (their content
 * hidden meanwhile). A hit: its tab opens, the setting is scrolled into the middle and lights up for a moment.
 */
const SET_TAB_IDS = ['game', 'battle', 'graphics', 'sound', 'controls', 'account', 'security', 'support'];
const SET_TAB_ICON = {
  game: '<rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/>',
  battle: '<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  graphics: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  sound: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  controls: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  security: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  support: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/>',
};
const SET_LI = '[class*="SettingsMenuComponentStyle-menuItemOptions"]';
// (the learnt index's version: raised when the client adds texts to the tabs (2: "Keybinds"), then it's learnt once more)
const SET_INDEX_V = 2;
const setIndex = () => { const x = settings.settingsIndex; return x && typeof x === 'object' && x._v === SET_INDEX_V ? x : { _v: SET_INDEX_V }; };
const setTabMask = (id) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${SET_TAB_ICON[id]}</svg>`)}")`;
const SETTABS_CSS = `
html[data-tk-setov] ${SET_BLOCK} > ul { padding: 4.6em .8em .8em !important; box-sizing: border-box; gap: .55em; overflow-x: hidden !important; }
html[data-tk-setov] ${SET_BLOCK} [class*="SettingsMenuComponentStyle-slideMenuOptions"] { display: none !important; }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI} { height: 3em !important; min-height: 0 !important; flex: none !important; box-sizing: border-box;
  width: auto !important; max-width: 100%; align-self: stretch !important; padding: 0 1em !important; gap: .85em; align-items: center; border-radius: .55em; cursor: pointer; position: relative;
  transition: background-color .15s ease; }
/* (the game's own room left of the name: the icon is there now) */
html[data-tk-setov] ${SET_BLOCK} ${SET_LI} > span { margin: 0 !important; padding: 0 !important; color: rgba(255, 255, 255, .55); transition: color .15s ease; }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}:hover { background-color: rgba(255, 255, 255, .05); }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}:hover > span { color: rgba(255, 255, 255, .85); }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[class*="activeItemOptions"] { background: linear-gradient(90deg, rgba(255, 188, 9, .16), rgba(255, 255, 255, .04)); }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[class*="activeItemOptions"] > span { color: #fff; }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[class*="activeItemOptions"]::before { content: ''; position: absolute; left: 0; top: .7em; bottom: .7em; width: .2em;
  border-radius: .2em; background: rgb(255, 188, 9); }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[data-tk-tab]::after { content: ''; order: -1; flex: none; width: 1.15em; height: 1.15em; background-color: rgba(255, 255, 255, .5);
  -webkit-mask: var(--tk-tabicon) center / contain no-repeat; transition: background-color .15s ease; }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[data-tk-tab]:hover::after { background-color: rgba(255, 255, 255, .85); }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[data-tk-tab][class*="activeItemOptions"]::after { background-color: rgb(255, 188, 9); }
${SET_TAB_IDS.map((id) => `html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[data-tk-tab="${id}"] { --tk-tabicon: ${setTabMask(id)}; }`).join('\n')}
html:not([data-tk-setov]) [data-tk-setsearch], html:not([data-tk-setov]) [data-tk-setres] { display: none !important; }
[data-tk-setsearch] { position: absolute; top: 1.6em; z-index: 4; display: flex; align-items: center; gap: .5em; box-sizing: border-box; height: 2.5em;
  padding: 0 .8em; border-radius: .55em; background: rgba(255, 255, 255, .06); border: 1px solid rgba(255, 255, 255, .1); transition: border-color .15s, background-color .15s; }
[data-tk-setsearch]:focus-within { border-color: rgba(191, 213, 255, .55); background: rgba(255, 255, 255, .09); }
[data-tk-setsearch] svg { flex: none; width: 1em; height: 1em; color: rgba(255, 255, 255, .5); }
[data-tk-setsearch] input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: #fff; font: inherit; font-size: .9em; }
[data-tk-setsearch] input::placeholder { color: rgba(255, 255, 255, .4); }
[data-tk-setres] { position: absolute; z-index: 5; box-sizing: border-box; max-height: 24em; overflow-y: auto; padding: .35em; border-radius: .6em;
  background: rgba(12, 14, 16, .98); border: 1px solid rgba(255, 255, 255, .1); box-shadow: 0 1em 2.5em rgba(0, 0, 0, .6); scrollbar-width: thin; }
[data-tk-setres] .r { display: flex; flex-direction: column; gap: .15em; padding: .5em .7em; border-radius: .4em; cursor: pointer; }
[data-tk-setres] .r.sel, [data-tk-setres] .r:hover { background: rgba(255, 255, 255, .08); }
[data-tk-setres] .l { color: #fff; font-size: .85em; }
[data-tk-setres] .l b { color: rgb(255, 188, 9); font-weight: inherit; }
[data-tk-setres] .t { color: rgba(255, 255, 255, .45); font-size: .7em; text-transform: uppercase; letter-spacing: .04em; }
[data-tk-setres] .n { padding: .6em .7em; color: rgba(255, 255, 255, .5); font-size: .8em; }
[data-tk-crawl] .SettingsComponentStyle-scrollingMenu { visibility: hidden; }
[data-tk-keyhead] { flex: none; margin: 1.4em 0 1em !important; }
[data-tk-sethit] { animation: tkSetHit 1.8s ease-out; border-radius: .4em; }
@keyframes tkSetHit { 0%, 35% { box-shadow: 0 0 0 .2em rgba(255, 188, 9, .8); background-color: rgba(255, 188, 9, .12); } 100% { box-shadow: 0 0 0 .2em rgba(255, 188, 9, 0); background-color: transparent; } }`;
/** The tabs: [{ li, id, name, on }] (id by place when the game shows its 8, else by the English name). */
function setTabs(block) {
  const lis = [...block.querySelectorAll(SET_LI)];
  return lis.map((li, i) => {
    const name = li.textContent.trim();
    const id = lis.length === SET_TAB_IDS.length ? SET_TAB_IDS[i] : (SET_TAB_IDS.find((x) => x === name.toLowerCase()) || null);
    return { li, id, name, on: [...li.classList].some((c) => /activeItemOptions$/.test(c)) };
  });
}
/** The open tab's setting labels (their own texts, values like "(75%)" left off; not the key boxes of Controls). */
function setLabels(block) {
  const box = block.querySelector('.SettingsComponentStyle-scrollingMenu');
  if (!box) return [];
  const out = new Set();
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest('[data-tk-profiles], [class*="keyInput"], [class*="KeyInput"], button, [data-tk-lockinf]')) continue;
    const own = [...el.childNodes].filter((x) => x.nodeType === 3).map((x) => x.nodeValue).join(' ').replace(/\s+/g, ' ').replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (own.length < 3 || own.length > 70 || /^[\d\s.,:%x+-]+$/.test(own)) continue;
    out.add(own);
  }
  return [...out];
}
// (sure: the crawl opened the tab and waited for it: no labels = the tab has none (Support), stored so it isn't gone
// through again on every focus (the flash, his find 0.2.19). Otherwise none = not built yet: nothing learnt)
function setLearn(block, sure = false) {
  const cur = setTabs(block).find((t) => t.on);
  if (!cur) return;
  const labels = setLabels(block);
  if (!labels.length && !sure) return;
  const idx = setIndex();
  if (JSON.stringify(idx[cur.name]) === JSON.stringify(labels) && settings.settingsIndex === idx) return;
  settings.settingsIndex = { ...idx, [cur.name]: labels };
  save();
}
const setFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
/** Opens a tab and waits until the game shows it (at most 0.6 s). */
async function setOpenTab(t) {
  (t.li.querySelector('span') || t.li).click();
  for (let i = 0; i < 20; i++) { await setFrame(); if ([...t.li.classList].some((c) => /activeItemOptions$/.test(c))) { await setFrame(); return true; } }
  return false;
}
/** Tabs not learnt yet: gone through once, the content hidden meanwhile, then back to the tab you were on. */
async function setCrawl(block) {
  if (hud._setCrawling) return;
  const idx = setIndex();
  const tabs = setTabs(block);
  const todo = tabs.filter((t) => !t.on && !idx[t.name]);
  if (!todo.length) return;
  hud._setCrawling = true;
  const back = tabs.find((t) => t.on);
  block.setAttribute('data-tk-crawl', '');
  try {
    for (const t of todo) { if (await setOpenTab(t)) setLearn(block, true); }
    if (back) await setOpenTab(back);
  } finally { block.removeAttribute('data-tk-crawl'); hud._setCrawling = false; }
}
function setSearchHits(q) {
  const idx = setIndex();
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const hits = [];
  for (const [tab, labels] of Object.entries(idx)) {
    if (!Array.isArray(labels)) continue;
    if (tab.toLowerCase().includes(s)) hits.push({ tab, label: null, r: tab.toLowerCase().startsWith(s) ? 0 : 1 });
    for (const l of labels || []) { const k = l.toLowerCase().indexOf(s); if (k >= 0) hits.push({ tab, label: l, r: k === 0 ? 0 : / /.test(l[k - 1]) ? 1 : 2 }); }
  }
  return hits.sort((a, b) => a.r - b.r || (a.label ? 1 : 0) - (b.label ? 1 : 0)).slice(0, 12);
}
/** A hit: its tab, the setting in the middle of the box, lit up for a moment. */
async function setGo(block, hit) {
  const t = setTabs(block).find((x) => x.name === hit.tab);
  if (!t) return;
  if (!t.on) await setOpenTab(t);
  if (!hit.label) return;
  const box = block.querySelector('.SettingsComponentStyle-scrollingMenu');
  if (!box) return;
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let el = null;
  for (let n = walk.nextNode(); n && !el; n = walk.nextNode()) {
    const p = n.parentElement;
    const own = p && [...p.childNodes].filter((x) => x.nodeType === 3).map((x) => x.nodeValue).join(' ').replace(/\s+/g, ' ').replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (own === hit.label) el = p;
  }
  if (!el) return;
  // (the setting's row: up from the label to the first box that's as wide as the content, or 4 steps)
  let row = el;
  for (let i = 0; i < 4 && row.parentElement && row.parentElement !== box; i++) {
    if (row.getBoundingClientRect().width > box.clientWidth * 0.6) break;
    row = row.parentElement;
  }
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  // (the frame tight around what the row shows (its switch / slider and label), not the row's box: that's often much
  // bigger, his find 0.2.19. Drawn in the content box at the row's place, so it scrolls along)
  const r0 = row.getBoundingClientRect();
  let u = null;
  for (const x of [row, ...row.querySelectorAll('*')]) {
    if (x.children.length && x !== el) continue;
    // (the label by its text, not its box: a title's box is as wide as the content)
    let r = x.getBoundingClientRect();
    if (x === el) { const g = document.createRange(); g.selectNodeContents(el); r = g.getBoundingClientRect(); }
    if (r.width < 2 || r.height < 2 || (r.width > r0.width * 0.95 && r.height < 4)) continue;
    u = u ? { l: Math.min(u.l, r.left), t: Math.min(u.t, r.top), r: Math.max(u.r, r.right), b: Math.max(u.b, r.bottom) } : { l: r.left, t: r.top, r: r.right, b: r.bottom };
  }
  if (!u) return;
  box.querySelectorAll(':scope > [data-tk-sethit]').forEach((x) => x.remove());
  const b = box.getBoundingClientRect();
  const pad = (parseFloat(getComputedStyle(el).fontSize) || 16) * 0.45;
  const frame = document.createElement('div');
  frame.setAttribute('data-tk-sethit', '');
  frame.style.cssText = `position:absolute;z-index:2;pointer-events:none;left:${Math.round(u.l - b.left + box.scrollLeft - pad)}px;top:${Math.round(u.t - b.top + box.scrollTop - pad)}px;`
    + `width:${Math.round(u.r - u.l + pad * 2)}px;height:${Math.round(u.b - u.t + pad * 2)}px`;
  box.append(frame);
  setTimeout(() => frame.remove(), 1900);
}
function setSearchUi(block) {
  let bar = block.querySelector(':scope > [data-tk-setsearch]');
  const ul = block.querySelector(':scope > ul');
  if (!ul) return;
  if (!bar) {
    bar = document.createElement('div');
    bar.setAttribute('data-tk-setsearch', '');
    bar.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>'
      + '<input data-tk-input spellcheck="false" placeholder="Search settings">';
    block.append(bar);
    const input = bar.querySelector('input');
    const res = document.createElement('div');
    res.setAttribute('data-tk-setres', '');
    res.hidden = true;
    block.append(res);
    let hits = [], sel = 0;
    const draw = () => {
      hits = setSearchHits(input.value);
      sel = Math.min(sel, Math.max(0, hits.length - 1));
      res.hidden = !input.value.trim();
      const b = bar.getBoundingClientRect(), k = block.getBoundingClientRect();
      res.style.left = `${Math.round(b.left - k.left)}px`;
      res.style.top = `${Math.round(b.bottom - k.top + 6)}px`;
      res.style.width = `${Math.round(Math.max(b.width, 300))}px`;
      const q = input.value.trim();
      const mark = (s) => { const i = s.toLowerCase().indexOf(q.toLowerCase()); return i < 0 ? histEsc(s) : `${histEsc(s.slice(0, i))}<b>${histEsc(s.slice(i, i + q.length))}</b>${histEsc(s.slice(i + q.length))}`; };
      res.innerHTML = hits.length ? hits.map((h, i) => `<div class="r${i === sel ? ' sel' : ''}" data-i="${i}"><span class="l">${mark(h.label || h.tab)}</span>${h.label ? `<span class="t">${histEsc(h.tab)}</span>` : ''}</div>`).join('')
        : `<div class="n">${hud._setCrawling ? 'Looking through the tabs…' : 'Nothing found'}</div>`;
    };
    const pick = (i) => { const h = hits[i]; if (!h) return; input.value = ''; draw(); input.blur(); setGo(block, h); };
    input.addEventListener('input', () => { sel = 0; draw(); });
    input.addEventListener('focus', () => { setCrawl(block).then(() => { if (input.value) draw(); }); if (input.value) draw(); });
    input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) res.hidden = true; }, 150));
    // (arrow keys: through the results, or the tabs; called by the client's key handling for its fields, which keeps the
    // keys from the game and the hangar behind)
    input._onKey = (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        // (results shown: through them; an empty field (the settings just opened): through the tabs, his wish)
        if (input.value.trim() && hits.length) { sel = (sel + dir + hits.length) % hits.length; draw(); } else if (!input.value.trim()) {
          if (e.repeat && Date.now() - (hud._setArrowAt || 0) < 120) return;
          hud._setArrowAt = Date.now();
          setStepTab(block, dir);
        }
      }
    };
    input._onEnter = () => pick(sel);
    // (Esc: empties the search; an empty one leaves it and the Esc goes on to the game, which closes its settings: with the
    // field focused on opening, a first Esc that only left the field felt like a dead key)
    input._onEscape = () => {
      if (input.value) { input.value = ''; draw(); return; }
      input.blur();
      setTimeout(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true })), 0);
    };
    res.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); const r = e.target.closest('.r'); if (r) pick(+r.dataset.i); });
  }
  // (as wide as the tab list, over its top)
  const u = ul.getBoundingClientRect(), k = block.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(ul).fontSize) || 16;
  const left = `${Math.round(u.left - k.left + fs * 0.8)}px`, width = `${Math.round(u.width - fs * 1.6)}px`;
  if (bar.style.left !== left) bar.style.left = left;
  if (bar.style.width !== width) bar.style.width = width;
}
/*
 * Arrow keys up / down: the previous / next tab (0.2.19, his wish; wrapping at the ends). Not while typing, with a drop-down
 * of the game's open or while the tabs are being learnt; the keys don't reach the game or the hangar behind.
 */
/** The previous / next tab (wrapping), from the arrow keys. */
function setStepTab(block, dir) {
  const tabs = setTabs(block);
  const at = tabs.findIndex((t) => t.on);
  if (at < 0 || hud._setCrawling) return false;
  const next = tabs[(at + dir + tabs.length) % tabs.length];
  (next.li.querySelector('span') || next.li).click();
  return true;
}
window.addEventListener('keydown', (e) => {
  if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  if (settings.settingsOverlay === false || !document.documentElement.hasAttribute('data-tk-setov') || hud._setCrawling || keyWait || panel) return;
  const block = document.querySelector(SET_BLOCK);
  if (!block) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  if (document.querySelector('[class*="DropDownStyle-dropdownMenu"], [class*="DropDownStyle-menu"], [class*="DropDownStyle-options"]')) return;
  if (!setTabs(block).some((t) => t.on)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat && Date.now() - (hud._setArrowAt || 0) < 120) return;
  hud._setArrowAt = Date.now();
  setStepTab(block, e.key === 'ArrowDown' ? 1 : -1);
}, true);
/*
 * "Keybinds" above the key list in Controls (0.2.19, his wish; searchable like any label): in the game's own title look
 * (as its "Input device"), above the "Restore default buttons" block that belongs to the list.
 */
function keybindsHead() {
  const box = document.querySelector(`${SET_BLOCK} .SettingsComponentStyle-scrollingMenu`);
  const first = box && box.querySelector('.KeyboardSettingsComponentStyle-keyInput');
  let h = document.querySelector('[data-tk-keyhead]');
  if (!first || settings.settingsOverlay === false) { if (h) h.remove(); return; }
  let blk = first;
  while (blk.parentElement && blk.parentElement !== box) blk = blk.parentElement;
  if (blk.parentElement !== box) return;
  const prev = blk.previousElementSibling;
  const at = prev && !prev.hasAttribute('data-tk-keyhead') && prev.querySelector('button, [class*="utton"]') && !prev.querySelector('input, [class*="witch"], [class*="lider"]') ? prev : blk;
  if (h && h.nextElementSibling === at) return;
  if (!h) {
    h = document.createElement('h3');
    h.setAttribute('data-tk-keyhead', '');
    h.className = 'SettingsComponentStyle-dropDownTitle';
    h.textContent = 'Keybinds';
  }
  box.insertBefore(h, at);
}
function settingsTabs(block) {
  for (const t of setTabs(block)) if (t.id && t.li.getAttribute('data-tk-tab') !== t.id) t.li.setAttribute('data-tk-tab', t.id);
  setSearchUi(block);
  // (the search field ready to type in when the settings open, his wish 0.2.19; once per opening)
  if (hud._setOpened !== block) {
    hud._setOpened = block;
    const input = block.querySelector(':scope > [data-tk-setsearch] input');
    if (input) requestAnimationFrame(() => { if (input.isConnected && !document.activeElement.closest('[data-tk-setsearch]')) input.focus({ preventScroll: true }); });
  }
  if (!hud._setCrawling) setLearn(block);
}
/*
 * The main menu behind the settings (0.2.19, his wish: "all the buttons you would see in the background disappear"): the
 * game takes the main menu out of the page for its settings screen, so a copy of it (cloneNode of the main menu's screen,
 * its top bar left out: the settings have their own) is taken the moment you press on one of its items, and shown under
 * the settings, above the running hangar, blurred with it. The copy lives in a shadow root (#tk-menucopy): document-wide
 * lookups (the client's and the game's) never find it, and nothing in it can be clicked; the page's style rules are copied
 * into it so it looks the same.
 */
const menuCopy = { node: null, at: 0, shown: 0, kind: '' };
// (kind 'menu': the main menu, for the settings; 'invite': the screen Invitations was opened from (the battle list), 0.2.19)
function menuCopyTake(kind = 'menu', from = null) {
  // (from: an element of the screen to copy (the battle list); else the main menu)
  const play = from || document.querySelector(`.${MS}playButtonContainer`);
  const scr = play && play.closest('#app-root > div');
  if (!scr) return;
  const copy = scr.cloneNode(true);
  const cell = accFullscreenCell();
  const bar = cell && topBarOf(cell);
  if (bar && scr.contains(bar)) {
    let c = copy;
    const path = [];
    for (let e = bar; e && e !== scr; e = e.parentElement) path.unshift([...e.parentElement.children].indexOf(e));
    for (const i of path) c = c && c.children[i];
    // (hidden, not taken out: on the battle list the top bar takes room, taken out everything below it moved up, his find)
    if (c && c !== copy) c.style.setProperty('visibility', 'hidden', 'important');
  }
  copy.querySelectorAll('canvas, video, iframe').forEach((x) => x.remove());
  for (const el of [copy, ...copy.querySelectorAll('[id]')]) el.removeAttribute('id');
  // (the main menu: the hangar shows through it. The battle list keeps its dark background: its rows are faint and only
  // show against it (without it, over the hangar, nothing of the list could be seen, his find))
  if (!from) copy.style.setProperty('background', 'none', 'important');
  // (the game's rules are written as "inside #root.wrapper / #app-root" (its white texts too): the copy gets stand-ins of
  // those two around it, without their background; inside the shadow root those ids clash with nothing)
  const wrap = document.createElement('div');
  wrap.id = 'root';
  wrap.className = 'wrapper';
  wrap.style.cssText = 'position:absolute;inset:0;background:none!important;color:#fff';
  const app = document.createElement('div');
  app.id = 'app-root';
  app.append(copy);
  wrap.append(app);
  // (the client's own main menu parts lie outside the game's screen, fixed on the page: the visible ones copied too)
  // (not the TWEAKED board: it hangs on the logo, which is in the top bar, not copied)
  // (and the battle list's PRESETS button, his find)
  for (const el of document.querySelectorAll('body > [data-tk-playrow], body > [data-tk-quickrow], body > [data-tk-menulink], body > [data-tk-presetbtn]')) {
    if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
    const c = el.cloneNode(true);
    for (const x of [c, ...c.querySelectorAll('[id]')]) x.removeAttribute('id');
    wrap.append(c);
  }
  menuCopy.node = wrap;
  menuCopy.at = Date.now();
  menuCopy.kind = kind;
}
function menuCopyShow(kind = 'menu') {
  if (!menuCopy.node || menuCopy.kind !== kind || menuCopy.shown === menuCopy.at || Date.now() - menuCopy.at > 10000) return;
  const root = document.getElementById('root');
  if (!root) return;
  let host = document.getElementById('tk-menucopy');
  if (!host) {
    host = document.createElement('div');
    host.id = 'tk-menucopy';
    host.attachShadow({ mode: 'open' });
    root.insertBefore(host, document.getElementById('modal-root'));
  }
  // (the page's style rules: the game's own and the client's; sheets that can't be read are left out. Rules starting at
  // html / body can't reach into the copy: the game's white texts ("body span, body p ... { color: white }") come from the
  // copy root's white instead (rewritten to :host they outranked the game's class rules: other sizes))
  const css = [];
  for (const sh of document.styleSheets) { try { for (const r of sh.cssRules) if (!(r instanceof CSSFontFaceRule) && !(r instanceof CSSImportRule)) css.push(r.cssText); } catch (e) { /* not readable */ } }
  const sheet = new CSSStyleSheet();
  try { sheet.replaceSync(css.join('\n')); } catch (e) { /* the copy without them */ }
  host.shadowRoot.adoptedStyleSheets = [sheet];
  host.shadowRoot.replaceChildren(menuCopy.node);
  host.setAttribute('data-tk-for', kind);
  menuCopy.shown = menuCopy.at;
}
document.addEventListener('pointerdown', (e) => {
  if (settings.settingsOverlay === false || e.button !== 0 || !e.target.closest) return;
  // (the battle list: only its buttons (the strip's friends icon, the footer): not on every pick of a battle)
  menuCopyOnHome(!!e.target.closest('[data-tk-lfstrip], [data-tk-lfoot], button, [class*="utton"]'));
}, true);
// (the friends list opens with F / the top bar's button too: the main menu copied on any press or key there, at most every
// 0.3 s)
// (also the battle list (0.2.19, his wish: the friends list opened there (F, or the strip's friends icon) shows the battle
// list behind it))
function menuCopyOnHome(blOk = true) {
  if (Date.now() - menuCopy.at < 300 || accInBattle()) return;
  let g = '';
  try { g = gameScreen(lobbyStore()); } catch (err) { return; }
  if (g === 'Lobby.Home') { try { menuCopyTake('menu'); } catch (err) { hud.warn('settings: main menu copy', err); } return; }
  if (g !== 'Lobby.Battles.List' || !blOk) return;
  const any = document.querySelector('.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick, [data-tk-lfstrip]');
  if (any) { try { menuCopyTake('menu', any); } catch (err) { hud.warn('friends: battle list copy', err); } }
}
// (on window: the game takes its keys (F) before the document hears them. Keys on the battle list: only F (the friends
// list; another key there (arrow keys through the battles) isn't worth a copy))
window.addEventListener('keydown', (e) => { if (settings.settingsOverlay !== false) menuCopyOnHome(/^f$/i.test(e.key || '')); }, true);
window.addEventListener('resize', () => { try { panelMeasure(); } catch (err) { /* next change */ } });
// (pictured while the pointer is on the main menu's items; drawn as soon as the settings' block shows up)
document.addEventListener('pointerover', (e) => {
  if (settings.settingsOverlay === false || !e.target.closest || !e.target.closest(`.${MS}blockMainMenu`)) return;
  settingsSnap();
}, true);
// (on the document itself: the client's page script starts before the page's HTML exists, document.documentElement is
// still null then. The first changes add the darker background's style before the loading screen is drawn)
new MutationObserver(() => {
  if (!document.documentElement) return;
  try { if (!document.getElementById('tk-darkbg')) darkBg(); } catch (err) { /* next change */ }
  if (settings.settingsOverlay !== false && document.querySelector(SET_BLOCK)) { try { settingsOverlay(); } catch (err) { /* next tick */ } }
  // (the battle extras under a panel / the settings / the pause menu the moment it shows, before it's drawn: from the 150 ms
  // tick only they stayed bright on top for a moment, his find)
  if (document.querySelector('[data-tk-behind]') || document.querySelector('.BattleComponentStyle-canvasContainer :is([data-tk-panel], ' + SET_BLOCK + '), #modal-root [class*="BattlePauseMenuComponentStyle-"]')) { try { battleExtrasPlace(); } catch (err) { /* the tick */ } }
  if (settings.settingsOverlay !== false && PANELS.some((p) => document.querySelector(`${p.card}:not([data-tk-panel])`))) { try { settingsOverlay(); panelOverlay(); } catch (err) { /* next change */ } }
  else if (document.querySelector('[data-tk-panel]')) { try { panelMeasure(); } catch (err) { /* next change */ } }
  // (the profiles box the moment the GAME tab is built, before it's drawn: from the 1 s tick it came a moment late and
  // everything below jumped down, his find 0.2.19)
  if (document.querySelector('.GameSettingsStyle-gameSettingsBlock')) { try { profileManager(); } catch (err) { /* the tick */ } }
  if (document.querySelector('.KeyboardSettingsComponentStyle-keyInput') || document.querySelector('[data-tk-keyhead]')) { try { keybindsHead(); } catch (err) { /* next change */ } }
  if (document.querySelector(INV_BOX) || invCard.el) { try { inviteBox(); } catch (err) { /* next change */ } } else if (document.querySelector('[data-tk-invmenu]')) invMenuClose();
  else if (document.querySelector(SET_BLOCK)) { try { profileManagerAhead(); } catch (err) { /* built when shown */ } }
}).observe(document, { childList: true, subtree: true });
// (a panel screen (Invitations, friends list): a click beside its card (on its own screen, not the top bar, not on anything
// else of the screen's own, as its tabs) = back: Invitations its Back button, the friends list the game's back (in a
// battle: Esc, as there)
document.addEventListener('pointerdown', (e) => {
  if (settings.settingsOverlay === false || e.button !== 0 || !e.target.closest) return;
  const card = document.querySelector('[data-tk-panel]');
  const root = card && e.target.closest('[data-tk-panelov]');
  if (!root) return;
  // (the friends list's block is as wide as the screen: "on the card" = inside the card drawn behind its contents)
  {
    if (e.target !== card) { if (card.contains(e.target)) return; }
    else {
      const b = card.getBoundingClientRect(), px = (k) => parseFloat(card.style.getPropertyValue(k)) || 0;
      const l = b.left + px('--tk-pl'), t = b.top + px('--tk-pt');
      if (e.clientX >= l && e.clientX <= l + px('--tk-pw') && e.clientY >= t && e.clientY <= t + px('--tk-ph')) return;
    }
  }
  // (only on the screen's bare background: the marked layers themselves (or the friends block's empty sides), not a part
  // inside them (tabs, buttons))
  if (!e.target.hasAttribute('data-tk-panelov') && e.target !== card) return;
  const cell = accFullscreenCell();
  const bar = cell && topBarOf(cell);
  if (bar && bar.contains(e.target)) return;
  e.preventDefault(); e.stopPropagation();
  if (card.getAttribute('data-tk-panel') === 'invite') {
    const back = card.querySelector('[class*="InvitationWindowsComponentStyle-backButton"]');
    if (back) back.click();
    return;
  }
  if (accInBattle()) { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true })); return; }
  const nav = window.__tkNav, store = lobbyStore();
  try { if (nav && store) store.cas(nav.back()); } catch (err) { hud.warn('panel: back', err); }
}, true);
// (a click beside the panel (not on it, not on the top bar, not on a drop-down list of the game's): back to where you were)
document.addEventListener('pointerdown', (e) => {
  if (settings.settingsOverlay === false || e.button !== 0) return;
  const block = document.querySelector(SET_BLOCK);
  const scr = block && e.target.closest ? e.target.closest(`#app-root > div:has(${SET_BLOCK})`) : null;
  if (!scr || block.contains(e.target)) return;
  const cell = accFullscreenCell();
  const bar = cell && topBarOf(cell);
  if (bar && bar.contains(e.target)) return;
  // (over a battle, 0.2.19 his wish: back to the game, as the game's own Esc there; the lobby's back doesn't apply)
  if (block.closest('.BattleComponentStyle-canvasContainer')) {
    e.preventDefault(); e.stopPropagation();
    if (document.activeElement && document.activeElement.closest && document.activeElement.closest('[data-tk-setsearch]')) document.activeElement.blur();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }));
    return;
  }
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !store) return;
  e.preventDefault(); e.stopPropagation();
  try { store.cas(nav.back()); } catch (err) { hud.warn('settings: back', err); }
}, true);
/*
 * Battle invitations (0.2.19, his wish; setting inviteBox): the game's notification box for an invitation, a dark card with
 * its 10 s bar as a strip along the bottom (it was the whole background); the inviter's name opens a small menu (Copy
 * name, Profile); "Show in battle list" opens the list on the battle (the inviter's battle by his id: patch inviteInfo,
 * window.__tkInvite). The game closes the box on any click on it: the client's parts keep their clicks.
 * (The bar resetting while the box closed on the old time: patch inviteTimer.)
 */
const INV_BOX = '.NotificationViewStyle-positionBlock';
const INV_CSS = `
/* (the card is the outer box; the inner one carries the texts and the bar) */
html[data-tk-inv] .NotificationViewStyle-commonBlockNotification:has(${INV_BOX}[data-tk-invcard]) { overflow: hidden; border-radius: .75em; background: rgba(14, 17, 20, .96) !important;
  border: 1px solid rgba(255, 255, 255, .1); box-shadow: 0 1em 2.5em rgba(0, 0, 0, .55); }
/* (fade in: a new one, not one the game only rebuilt (switching screens); fade out: the removed box put back, see invFadeOut) */
@keyframes tkInvIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes tkInvOut { from { opacity: 1; } to { opacity: 0; } }
html[data-tk-inv] .NotificationViewStyle-commonBlockNotification:has(${INV_BOX}[data-tk-invcard]:not([data-tk-invnofade])) { animation: tkInvIn .09s ease-out; }
[data-tk-invghost] { position: fixed !important; margin: 0 !important; z-index: 2147482000 !important; pointer-events: none !important;
  animation: tkInvOut .09s ease-in forwards !important; }
html[data-tk-inv] ${INV_BOX}[data-tk-invcard] { position: relative; background: transparent !important; padding-bottom: .4em !important; }
/* (the game's bar is a full-size background (min sizes 460 x 212, under the text): a strip at the bottom now) */
html[data-tk-inv] ${INV_BOX}[data-tk-invcard] .NotificationViewStyle-progressBarNotification { position: absolute !important; inset: auto 0 0 0 !important;
  width: auto !important; height: .3em !important; min-width: 0 !important; min-height: 0 !important; max-height: .3em !important; overflow: hidden; z-index: 0 !important; }
html[data-tk-inv] ${INV_BOX}[data-tk-invcard] progress { position: static !important; display: block; width: 100% !important; height: 100% !important;
  min-width: 0 !important; min-height: 0 !important; max-height: 100% !important; }
html[data-tk-inv] ${INV_BOX}[data-tk-invcard] progress::-webkit-progress-bar { background: rgba(255, 255, 255, .08) !important; }
html[data-tk-inv] ${INV_BOX}[data-tk-invcard] progress::-webkit-progress-value { background: var(--tk-invbar, rgb(62, 130, 30)) !important; }
[data-tk-invname] { cursor: pointer; transition: color .12s; }
[data-tk-invname]:hover { color: rgb(255, 214, 102) !important; text-decoration: underline; }
[data-tk-invgo] { display: inline-flex; align-items: center; gap: .3em; margin-top: .45em; color: rgb(118, 200, 255); cursor: pointer; font-size: .9em; }
[data-tk-invgo]:hover { color: #fff; text-decoration: underline; }
[data-tk-invgo].off { color: rgba(255, 255, 255, .45); cursor: default; text-decoration: none; }
/* (the game's "body span { color: white }" otherwise) */
[data-tk-invgo] > span { color: inherit !important; }
[data-tk-invgo] i { display: inline-flex; width: .95em; height: .95em; color: rgb(255, 204, 0); }
[data-tk-invgo] i svg { width: 100%; height: 100%; }
[data-tk-invgo] [data-tk-invscore] { font-weight: 700; color: rgba(255, 255, 255, .62); }
[data-tk-invgo] [data-tk-invscore] > span { color: rgba(255, 255, 255, .5) !important; }
[data-tk-invgo] [data-tk-invscore] > span.hi { color: #fff !important; }
html[data-tk-inv] [data-tk-invmapline] { display: none !important; }
[data-tk-invmenu] { position: fixed; z-index: 2147483000; min-width: 9em; padding: .3em; border-radius: .5em; background: rgba(12, 14, 16, .98);
  border: 1px solid rgba(255, 255, 255, .12); box-shadow: 0 .8em 2em rgba(0, 0, 0, .6); font-family: RubikRegular, sans-serif; font-size: 14px; color: #fff; }
[data-tk-invmenu] div { padding: .45em .8em; border-radius: .35em; cursor: pointer; white-space: nowrap; }
[data-tk-invmenu] div:hover { background: rgba(255, 255, 255, .08); }`;
const keepClick = (el) => { for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) el.addEventListener(t, (e) => e.stopPropagation()); };
function invMenuClose() { document.querySelectorAll('[data-tk-invmenu]').forEach((x) => x.remove()); }
function invMenu(nameEl) {
  invMenuClose();
  const name = nameEl.textContent.replace(/^\[[^\]]*\]\s*/, '').trim();
  const m = document.createElement('div');
  m.setAttribute('data-tk-invmenu', '');
  keepClick(m);
  const item = (text, fn) => { const d = document.createElement('div'); d.textContent = text; d.addEventListener('click', () => { invMenuClose(); fn(); }); m.append(d); };
  item('Copy name', () => { ipcRenderer.send('tk:copy', name); toast(`Copied: ${name}`, 1800); });
  const s = lobbyStore();
  const url = s && window.__tkProfile && window.__tkProfile(s, name);
  if (url) item('Profile', () => window.open(url, '_blank'));
  const r = nameEl.getBoundingClientRect();
  m.style.left = `${Math.round(r.left)}px`;
  m.style.top = `${Math.round(r.bottom + 4)}px`;
  document.body.append(m);
  setTimeout(() => window.addEventListener('pointerdown', function off(e) { if (!e.target.closest('[data-tk-invmenu]')) { invMenuClose(); window.removeEventListener('pointerdown', off, true); } }, true), 0);
}
const invStore = () => (hud._blOn && hud._blStore ? hud._blStore : lobbyStore());
/** The invitation now shown: the game's battle data from the invitation (patch inviteBattle; only when it's the same
 * sender and fresh: a refusal of YOUR invitation shows the same box without it) and the battle in the loaded list. */
function invNow() {
  const inv = window.__tkInvite, ib = window.__tkInviteBattle, nav = window.__tkNav, store = invStore();
  if (!inv || inv.id == null) return null;
  const mine = ib && longHex(ib.from) === longHex(inv.id) && Date.now() - ib.at < 15000 ? ib : null;
  let b = null;
  try { b = nav && store && nav.loaded(store) ? nav.battleOf(store, inv.id) : null; } catch (e) { /* none */ }
  return { inv, ib: mine, b, nav, store };
}
const INV_LOCK = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 10V7.5a5 5 0 0 1 10 0V10h1.5v11h-13V10zm2.5 0h5V7.5a2.5 2.5 0 0 0-5 0z"/></svg>';
/** The link's text: lock (private), map, mode, (type) · score, the inviter's team's score white (as in the friends list). */
function invRender(go) {
  if (go._busy) return;
  const x = invNow();
  const ib = x && x.ib, b = x && x.b;
  // (the server's map name carries the type in brackets: "Island (Railgun Master)")
  const raw = ib && ib.map ? String(ib.map) : '';
  const br = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(raw);
  const priv = b ? !!b.priv : !!(ib && ib.priv);
  const map = (b && b.map) || (br ? br[1] : raw);
  const mode = modeShort(b ? b.mode : ib && ib.mode ? ib.mode.toUpperCase() : null);
  const type = b ? (b.formatId && b.formatId !== 'CLASSIC' && b.formatName ? b.formatName : 'PRO battle') : br ? br[2] : ib && ib.pro ? 'PRO battle' : '';
  const score = b ? (b.teams ? [b.a, b.b, b.side === 'TEAM_A', b.side === 'TEAM_B'] : [b.mine, b.other, true, false]) : null;
  const key = map ? `${priv}|${map}|${mode}|${type}|${score}` : '';
  if (go._key === key && go.childNodes.length) return;
  go._key = key;
  go.textContent = '';
  if (!map) { go.textContent = 'Show in battle list ›'; return; }
  if (priv) { const l = document.createElement('i'); l.innerHTML = INV_LOCK; go.append(l); }
  const t = document.createElement('span');
  t.textContent = `${map}${mode ? ` ${mode}` : ''}${type ? ` (${type})` : ''}`;
  go.append(t);
  if (score) {
    const s = document.createElement('b');
    s.setAttribute('data-tk-invscore', '');
    const v = (n, hi) => { const e = document.createElement('span'); e.textContent = String(n); if (hi) e.className = 'hi'; return e; };
    s.append('· ', v(score[0], score[2]), ' : ', v(score[1], score[3]));
    go.append(s);
  }
  go.append('›');
}
/* Fades of the cards (his wish): the card shown now (outer box, its place, font size) and whose notification it is.
 * Rebuilt or closed: by the game's state, not the box's insides (his find: it still flashed while the friends list updated;
 * a half-built box looked like another one). While the game still shows that player's notification (window.__tkInvite,
 * patch inviteInfo; null once it's gone) a new box is the same one: no fade in, the old one no fade out. */
const invCard = { el: null, rect: null, font: '', key: '', last: null, live: null };
const invNowId = () => { const i = window.__tkInvite; return i && i.id != null ? longHex(i.id) : null; };
function invKey(box) {
  const desc = box.querySelector('.NotificationViewStyle-descriptionNotification');
  const lines = desc ? [...desc.children].filter((e) => !e.hasAttribute('data-tk-invgo')).length : 0;
  return `${desc && desc.firstElementChild ? desc.firstElementChild.textContent : ''}|${lines}|${box.querySelectorAll('button, [class*="button" i]').length}`;
}
function invTrack(box) {
  const outer = box.closest('.NotificationViewStyle-commonBlockNotification') || box;
  const r = outer.getBoundingClientRect();
  if (!r.width) return;
  invCard.el = outer;
  invCard.rect = r;
  invCard.font = getComputedStyle(outer).fontSize;
  invCard.key = invKey(box);
  invCard.last = { key: invCard.key, at: Date.now() };
  invCard.live = invNowId();
}
/** The tracked card gone from the page (the game closed it at once): put back where it was, faded out, removed. */
function invFadeOut(boxes) {
  const el = invCard.el;
  if (!el || el.isConnected) return;
  invCard.el = null;
  // (rebuilt: the game still shows that player's notification)
  if (invCard.live && invNowId() === invCard.live) return;
  for (const b of boxes) if (invKey(b) === invCard.key) return;
  invCard.live = null;
  const r = invCard.rect;
  if (!r || settings.inviteBox === false) return;
  el.setAttribute('data-tk-invghost', '');
  Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, fontSize: invCard.font, transform: 'none' });
  // (the client's mark: no fade in on the way out)
  el.querySelectorAll(INV_BOX).forEach((b) => b.setAttribute('data-tk-invnofade', ''));
  document.body.append(el);
  setTimeout(() => el.remove(), 120);
}
/** A notification's bar colour as the game draws it (its ::-webkit-progress-value rule; red for a refusal, green ...),
 * solid and darker like the invitation's (the game's green 118,255,51 -> 62,130,30). Cached per class. */
function invBarColor(prog) {
  const key = `${prog.className}|${prog.parentElement ? prog.parentElement.className : ''}|${prog.closest(INV_BOX).className}`;
  const cache = hud._invBarCol || (hud._invBarCol = new Map());
  if (cache.has(key)) return cache.get(key);
  let found = null;
  for (const sh of document.styleSheets) {
    if (sh.ownerNode && sh.ownerNode.id === 'tk-inv-css') continue;
    let rules;
    try { rules = sh.cssRules; } catch (e) { continue; }
    for (const r of rules) {
      const sel = r.selectorText;
      if (!sel || !sel.includes('::-webkit-progress-value')) continue;
      const c = r.style.backgroundColor || r.style.background;
      if (!c) continue;
      for (const part of sel.split(',')) {
        const base = part.split('::-webkit-progress-value')[0].trim();
        try { if (part.includes('::-webkit-progress-value') && base && prog.matches(base)) found = c; } catch (e) { /* not a selector here */ }
      }
    }
  }
  const m = found && /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(found);
  const h = !m && found && /#([0-9a-f]{6})\b/i.exec(found);
  const rgb = m ? [+m[1], +m[2], +m[3]] : h ? [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16)) : null;
  const out = rgb ? `rgb(${rgb.map((v) => Math.round(v * 0.52)).join(', ')})` : 'rgba(255, 255, 255, .35)';
  cache.set(key, out);
  return out;
}
/** The inviter's battle in the battle list (asked for when it isn't loaded), then the list on it. */
async function invGo(link) {
  const x = invNow();
  if (!x || !x.nav || !x.store) return;
  const { nav, store, inv, ib } = x;
  const find = () => { try { return nav.loaded(store) ? nav.battleOf(store, inv.id) : null; } catch (e) { return null; } };
  let b = x.b;
  // (not in the loaded list (private battles never are) or no list yet: the invited battle by its id (patch inviteBattle),
  // the game's GoToBattleInfoByBattleId as the battle link field: the server answers, private battles show too)
  const hex = !b && ib ? longHex(ib.battle) : null;
  if (hex && window.__tkLink) {
    let ok = false;
    try { ok = !!window.__tkLink(store, hex.padStart(16, '0')); } catch (e) { hud.warn('invitation: battle by id', e); }
    if (ok) { hookJoin(store); return; }
  }
  const say = (text) => { link._busy = true; link.classList.add('off'); link.textContent = text; };
  const done = () => { link._busy = false; link.classList.remove('off'); link._key = null; invRender(link); };
  if (!b && nav.loaded(store)) { say('Not in the battle list'); setTimeout(done, 2500); return; }
  if (!b) {
    // (the list not there yet (right after a login): the battle list opens at once, the battle is selected once it's in)
    say('Looking for the battle…');
    try { if (!nav.loaded(store)) nav.request(store); if (gameScreen(store) !== 'Lobby.Battles.List') store.cas(nav.list()); } catch (e) { /* asked */ }
    for (let i = 0; i < 40 && !b; i++) { await new Promise((r) => setTimeout(r, 200)); b = find(); }
  }
  if (!b) { say('Not in the battle list'); setTimeout(done, 2500); return; }
  done();
  // (the list just opened sets its own tab: once it's up, its tab and the battle are set directly, checked once more)
  const pick = () => { try { store.cas(nav.selectFormat(b.format)); store.cas(nav.select(b.battle)); } catch (e) { hud.warn('invitation: battle', e); } };
  if (gameScreen(store) === 'Lobby.Battles.List') pick(); else goToBattle(store, b);
  for (let i = 0; i < 2; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (!nav.selected(store, b.battle)) pick();
  }
}
function inviteBox() {
  const on = settings.inviteBox !== false;
  if (on !== document.documentElement.hasAttribute('data-tk-inv')) document.documentElement.toggleAttribute('data-tk-inv', on);
  if (!on) return;
  if (!document.getElementById('tk-inv-css')) { const st = document.createElement('style'); st.id = 'tk-inv-css'; st.textContent = INV_CSS; (document.head || document.documentElement).append(st); }
  const boxes = [...document.querySelectorAll(INV_BOX)].filter((b) => !b.closest('[data-tk-invghost]'));
  invFadeOut(boxes);
  // (the score as it changes, while a box is up)
  if (boxes.length && !hud._invTick) hud._invTick = setInterval(() => { try { inviteBox(); } catch (e) { /* next */ } }, 1000);
  else if (!boxes.length && hud._invTick) { clearInterval(hud._invTick); hud._invTick = null; }
  for (const box of boxes) {
    const desc = box.querySelector('.NotificationViewStyle-descriptionNotification');
    const old = desc && desc.querySelector('[data-tk-invgo]');
    if (old) { invRender(old); continue; }
    // (a user's notification (patch inviteInfo: window.__tkInvite, null for any other): the invitation and the answers
    // to yours ("... refused / is joining ..."): all as a card, the name with Copy name / Profile)
    const user = !!(desc && box.querySelector('.NotificationViewStyle-commonBlockButtonYesNo') && window.__tkInvite);
    const was = box.hasAttribute('data-tk-invcard');
    if (user && !was) {
      // (the same notification rebuilt by the game (its card just went): no fade in again)
      const key = invKey(box), last = invCard.last;
      if ((invCard.live && invNowId() === invCard.live) || (last && last.key === key && Date.now() - last.at < 1500)) box.setAttribute('data-tk-invnofade', '');
      box.setAttribute('data-tk-invcard', '');
      // (its fade in once: after it the card never replays it (his find: it flashed while the friends list updated))
      setTimeout(() => { if (box.isConnected) box.setAttribute('data-tk-invnofade', ''); }, 150);
    } else if (!user && was && !window.__tkInvite) box.removeAttribute('data-tk-invcard');
    // (a card stays a card while the game redraws its insides: its texts / buttons are gone for a moment then, and taking
    // the card look away for it flashed the game's own look (his find, friends list open). Only another kind of
    // notification (window.__tkInvite null) takes it away)
    if (!box.hasAttribute('data-tk-invcard') || !desc) continue;
    invTrack(box);
    const nameEl = desc.firstElementChild;
    if (nameEl && !nameEl.hasAttribute('data-tk-invname')) {
      nameEl.setAttribute('data-tk-invname', '');
      keepClick(nameEl);
      nameEl.addEventListener('click', () => invMenu(nameEl));
    }
    // (an invitation TO you: the battle from the invitation (patch inviteBattle) by the same sender. Not the box saying
    // someone refused YOUR invitation (his find): that one's strip keeps the game's colour (red / green), darker)
    const x = invNow();
    if (!(x && x.ib)) {
      const prog = box.querySelector('progress');
      const col = prog && invBarColor(prog);
      if (col && box.style.getPropertyValue('--tk-invbar') !== col) box.style.setProperty('--tk-invbar', col);
      continue;
    }
    if (box.style.getPropertyValue('--tk-invbar')) box.style.removeProperty('--tk-invbar');
    // (the game's own "Island (Railgun Master) CTF" line: the link says it now)
    if (x.ib.map) for (const el of desc.children) if (el !== desc.firstElementChild && el.textContent.trim().startsWith(String(x.ib.map))) el.setAttribute('data-tk-invmapline', '');
    const go = document.createElement('span');
    go.setAttribute('data-tk-invgo', '');
    invRender(go);
    keepClick(go);
    go.addEventListener('click', () => { if (!go.classList.contains('off')) invGo(go); });
    desc.append(go);
  }
}
function save() {
  try { darkBg(); settingsOverlay(); inviteBox(); } catch (e) { /* only the look */ }
  // (a profile switch / paste / reset is on its way: this page's settings are the OLD profile's, a save now could land
  // after the new ones and undo them; what was pending went out with the switch's own saveNow first. 0.1.236)
  try { if (hud._profSwitching) return; } catch (e) { /* hud not set up yet: start-up */ }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
  // (a real change, not only a learnt name or a dragged window: "Saving…" while you change things)
  // (try: a save while the page's script is still being set up, before what this uses exists, must not throw)
  try { if (clientDirty()) savedBusy(); } catch (e) { /* only the note */ }
}
/** The settings out to main.js now (also before a profile switch: a pending save must not land in the next one). */
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const p = savePayload();
  sentClient = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, JSON.stringify(v)]));
  ipcRenderer.send('tk:settings-set', p);
}
// (what was sent last, per setting as JSON; clientDirty: something else than SAVE_QUIET differs from it)
var sentClient = null; // (var: save() may run before this line)
var SAVE_QUIET = new Set(['menu', 'toolbar', 'menuUi', 'spotifyPos', 'blBarPos', 'accListH', 'playTiles', 'listTabs', 'modeNames', 'garageTabNames', 'settingsIndex']);
function clientDirty() {
  const p = savePayload();
  if (!sentClient) { sentClient = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, JSON.stringify(v)])); return true; }
  return Object.keys(p).some((k) => !SAVE_QUIET.has(k) && JSON.stringify(p[k]) !== sentClient[k]);
}
function savePayload() {
  {
    return ({
      custom: settings.custom,
      preset: settings.preset,
      presets: settings.presets,
      toolbar: settings.toolbar || null,
      menu: settings.menu || null,
      menuUi: settings.menuUi,
      copyButtons: settings.copyButtons !== false,
      battleList: settings.battleList !== false,
      battleListKeys: settings.battleListKeys !== false,
      skipStart: settings.skipStart !== false,
      friendBattles: settings.friendBattles !== false,
      inviteBox: settings.inviteBox !== false,
      listFriends: settings.listFriends !== false,
      listColumns: settings.listColumns !== false,
      battleLink: settings.battleLink !== false,
      matchHistory: settings.matchHistory !== false,
      histShowLeft: settings.histShowLeft !== false,
      accounts: settings.accounts !== false,
      topClock: settings.topClock !== false,
      darkBg: settings.darkBg !== false,
      settingsOverlay: settings.settingsOverlay !== false,
      settingsIndex: settings.settingsIndex || null,
      tweakedBanner: settings.tweakedBanner !== false,
      clockFormat: settings.clockFormat === '12' ? '12' : '24',
      clockZones: settings.clockZones !== false,
      numberKeys: settings.numberKeys !== false,
      listFooter: settings.listFooter !== false,
      tankSpin: settings.tankSpin !== false,
      escCancel: settings.escCancel !== false,
      createInline: settings.createInline !== false,
      selfMenu: settings.selfMenu !== false,
      profileWindow: settings.profileWindow !== false,
      battlePresetsOn: settings.battlePresetsOn !== false,
      battlePresets: Array.isArray(settings.battlePresets) ? settings.battlePresets : [],
      spotify: settings.spotify !== false,
      // (null = cleared / given to another row: stays null, not F9 again)
      spotifyKey: ownKey('spotifyKey', { code: 'F9' }),
      spotifyHotkeys: settings.spotifyHotkeys !== false,
      spotifyAutoNote: settings.spotifyAutoNote !== false,
      searchKey: ownKey('searchKey', { code: 'KeyF', ctrl: true }),
      presetsKey: ownKey('presetsKey', PRESETS_KEY),
      hudWheelKey: ownKey('hudWheelKey', HUD_WHEEL_KEY),
      hudHideKey: ownKey('hudHideKey', HUD_HIDE_KEY),
      friendsKey: ownKey('friendsKey', FRIENDS_KEY),
      accountsKey: ownKey('accountsKey', ACCOUNTS_KEY),
      copyLinkKey: ownKey('copyLinkKey', COPY_LINK_KEY),
      hudWheel: Array.isArray(settings.hudWheel) ? settings.hudWheel.filter((x) => typeof x === 'string') : [],
      spotifyPrevKey: ownKey('spotifyPrevKey', { code: 'F10', ctrl: true }),
      spotifyToggleKey: ownKey('spotifyToggleKey', { code: 'F11', ctrl: true }),
      spotifyNextKey: ownKey('spotifyNextKey', { code: 'F12', ctrl: true }),
      spotifyPos: settings.spotifyPos || null,
      blBarPos: settings.blBarPos || null,
      accListH: settings.accListH || null,
      accOpenAllAsk: settings.accOpenAllAsk !== false,
      playButtons: settings.playButtons !== false,
      playTiles: settings.playTiles || null,
      playFav: settings.playFav || null,
      listTabs: settings.listTabs || null,
      modeNames: settings.modeNames || null,
      garageTabNames: settings.garageTabNames || null,
      garageTools: settings.garageTools !== false,
      tabHide: settings.tabHide,
      flagMessages: settings.flagMessages !== false,
      flagSec: settings.flagSec || null,
      ctfBlink: settings.ctfBlink !== false,
      flagTimer: settings.flagTimer !== false,
      battleTimer: settings.battleTimer !== false,
      tabAway: settings.tabAway !== false,
      endScreen: settings.endScreen !== false,
      endCamera: settings.endCamera !== false,
      menuKeys: settings.menuKeys,
      odFormat: settings.odFormat || 'pct',
    });
  }
}
// (the baseline once the page's settings are set up: the first change of the session is told apart, too)
setTimeout(() => { try { if (!sentClient) clientDirty(); } catch (e) { /* first save sets it */ } }, 0);

// ================================================================ 2. official API

// The game calls these; same shape as the official client's preload.
window.electronAPI = {
  config: { vsync: settings.vsync !== false },
  restart: () => ipcRenderer.send('restart'),
  setVsync: (enabled) => ipcRenderer.send('vsync-changed', enabled),
};
window.greenworksBridge = { receive: () => {} }; // Steam-only in the official client

// The game registers a service worker that caches its script. A cached script
// would bypass our patches, so registration is turned into a polite failure
// (the game just logs "SW registration failed" and works normally).
try {
  if (navigator.serviceWorker) {
    Object.defineProperty(navigator.serviceWorker, 'register', {
      value: () => Promise.reject(new Error('service worker disabled by HUD client')),
      configurable: true,
    });
  }
} catch (err) {
  ipcRenderer.send('tk:log', 'could not disable service worker: ' + err);
}

// ================================================================ 3. HUD elements

// HTML parts: moved/resized/hidden live with CSS.
// Canvas parts: drawn by the game; changed through the script patches and
// applied when the game builds its HUD (next battle).
const ELEMENTS = [
  { id: 'playerInfo', label: 'Player info', hint: 'rank, name, XP', sel: '.BattleHudComponentStyle-hudContainer .UserInfoContainerStyle-userTitleContainer' },
  // The messages container spans the whole screen; its box hugs the visible messages instead.
  { id: 'messages', label: 'Battle messages', sel: '.BattleHudComponentStyle-hudContainer .BattleMessagesComponentStyle-container', content: '.BattleMessagesComponentStyle-message',
    sub: [
      { feature: 'flagMessages', label: 'Flag messages', hint: 'taken, dropped, returned', patches: ['flagMessages'], always: true },
      { slider: 'taken', label: 'Flag taken', patches: ['flagMessages'], always: true, dep: 'flagMessages' },
      { slider: 'dropped', label: 'Flag dropped', patches: ['flagMessages'], always: true, dep: 'flagMessages' },
      { slider: 'returned', label: 'Flag returned', patches: ['flagMessages'], always: true, dep: 'flagMessages' },
      { slider: 'captured', label: 'Flag captured', patches: ['flagMessages'], always: true, dep: 'flagMessages' },
    ] },
  { id: 'chat', label: 'Chat box', sel: '.BattleHudComponentStyle-hudContainer .BattleChatComponentStyle-rootDesktop' },
  // The red button next to the chat input (opens the chat log). Lives inside the
  // chat box: moves with it, and can be moved/resized on its own relative to it.
  { id: 'chatLogBtn', label: 'Chat log button', parent: 'chat', sel: '.BattleHudComponentStyle-hudContainer .BattleChatComponentStyle-rootDesktop .-flexStartAlignEnd > .-flexCenterAlignCenter' },
  // The chat lines that show for a while after a message. Drawn on the canvas by the game.
  // Sticks to the chat box: moving either moves both.
  { id: 'chatHistory', label: 'Chat history', canvas: true, follows: 'chat', resizable: false, live: true, patches: ['chatHistory'] },
  { id: 'btnFullscreen', label: 'Fullscreen button', key: 'F11', sel: '.BattleHudComponentStyle-fullScreenButton' },
  { id: 'btnPause', label: 'Pause button', key: 'P', sel: '.BattleHudComponentStyle-pauseButton' },
  { id: 'btnTab', label: 'Statistics button', key: 'Tab', sel: '.BattleHudComponentStyle-tabButton' },
  { id: 'fps', label: 'FPS & ping', sel: '.BattleHudFpsComponentStyle-container' },
  { id: 'clientInfo', label: 'Info line', hint: 'UID, version, server', sel: '.BattleComponentStyle-canvasContainer ~ .ClientInfoComponentStyle-main' },
  { id: 'radar', label: 'Radar', canvas: true, patches: ['radarCentered', 'radarNormal', 'radarAnchor'] },
  // The whole team score panel at the top (both teams + the number in the middle) moves/resizes as one.
  { id: 'score', label: 'Scoreboard', hint: 'team scores & flags at the top', canvas: true, patches: ['scoreAnchor', 'scorePanel'],
    sub: [
      { feature: 'ctfBlink', label: 'Stronger flag blink', hint: 'number & box blink too', patches: ['ctfBlink'], always: true },
      { feature: 'flagTimer', label: 'Flag return timer', hint: '30 s countdown for a dropped flag', patches: ['ctfBlink'], always: true },
    ] },
  // CTF: countdown next to each team's score box while its flag lies dropped (ours, see flagTimers)
  { id: 'flagTimerBlue', label: 'Blue flag timer', hint: 'CTF', sel: '#tk-flagtimer-blue', optional: true },
  { id: 'flagTimerRed', label: 'Red flag timer', hint: 'CTF', sel: '#tk-flagtimer-red', optional: true },
  // Crystal counter at the bottom right: move and hide (no resize).
  { id: 'fund', label: 'Battle fund', hint: 'crystals', canvas: true, resizable: false, patches: ['fund'] },
  // Kill feed (top right, drawn on the canvas): hide (the game's own show / hide, like V) and move (no resize). 0.2.20
  { id: 'killFeed', label: 'Kill feed', hint: 'kills, supplies used', canvas: true, resizable: false, visibility: true, patches: ['battleLog', 'killFeed'] },
  // Overdrive charge circle. Box = everything drawn through its anchor.
  { id: 'overdrive', label: 'Overdrive', canvas: true, union: true, live: true, patches: ['overdriveAnchor'],
    sub: [{ choice: 'odFormat', label: 'Shows', options: [['pct', '%'], ['mmss', '1:23'], ['sec', '83s']] }] },
  // Nuclear + weapon/hull device (alteration) buttons: bottom left in the normal interface.
  // (also grenade / flag buttons when you have them). Normal interface only; in the centered one they're part of the supply bar.
  // Centered interface: only the alteration buttons (the game leaves them out there; off by default, can be turned on).
  { id: 'sideButtons', label: 'Nuclear & alteration buttons', labelCentered: 'Alteration buttons', hintCentered: 'off in the game\'s centered interface',
    centeredOff: true, canvas: true, union: true, live: true, patches: ['supplyButtons', 'devicesCentered'] },
  // Your own status icons (double armor, speed, ...) at the HP/reload bar. They follow the bar, so hide only.
  { id: 'effects', label: 'Supply effect icons', hint: 'at your HP bar', canvas: true, movable: false, live: true, patches: ['effects'] },
  // Regular supplies (centered interface: the whole supply bar).
  { id: 'supplies', label: 'Supplies', canvas: true, union: true, live: true, patches: ['supplies', 'supplyButtons'] },
  // Shown/hidden objects: toggled instantly, no HUD rebuild needed.
  { id: 'ownBars', label: 'HP & reload bar', canvas: true, movable: false, visibility: true, patches: ['ownBars'] },
  { id: 'titleNames', label: 'Nicknames', canvas: true, movable: false, visibility: true, patches: ['titleNames'] },
  { id: 'titleHp', label: 'Teammates\' HP bars', canvas: true, movable: false, visibility: true, patches: ['titleHp'] },
];
const byId = Object.fromEntries(ELEMENTS.map((e) => [e.id, e]));

// How the F8 menu groups them (by what you see in battle, not how it's made).
const ICONS = {
  tab: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11M15 9v11"/>',
  battle: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  tank: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  tanks: '<circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M21 19c0-2.4-1.6-4.2-4-4.8"/>',
  chat: '<path d="M4 5h16v10H9l-5 4z"/>',
  extras: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  screen: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  hud: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="7.5" cy="15.5" r="2"/><path d="M13 16h5M14 8h4M6 8h4"/>',
  lobby: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5h4v5"/>',
  garage: '<path d="M14.7 6.3a4 4 0 0 0-5.3 5.3L3.5 17.5l3 3 5.9-5.9a4 4 0 0 0 5.3-5.3l-2.5 2.5-2.6-.4-.4-2.6z"/>',
  accounts: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 6.5h5M19 4.5l2 2-2 2M21 13h-5M18 11l-2 2 2 2"/>',
  note: '<path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
};
/*
 * Columns of the Tab statistics table (after the nickname): header cell by
 * position, row cells by the game's own class names. GS shares its place
 * with the level (in modes that show levels instead).
 */
const TAB_COLS = [
  { id: 'gs', n: 2, cells: ['gsCell', 'levelsCell'], label: 'GS', hint: 'gear score' },
  { id: 'device', n: 3, cells: ['deviceCell'], label: 'Turret alteration' },
  { id: 'defence', n: 4, cells: ['defenceCell'], label: 'Hull alteration' },
  { id: 'score', n: 5, cells: ['scoreCell'], label: 'Score' },
  { id: 'kd', n: 6, cells: ['dlCell'], label: 'Kills / deaths' },
  // (the client's own column, after the game's: tabKdTick)
  { id: 'kdr', client: true, label: 'K/D', hint: 'kills ÷ deaths' },
];
/** Seconds a flag message stays (F8 > Battle messages); taken/dropped default to 2, returned to 4. */
const FLAG_SEC_DEFAULT = { taken: 2, dropped: 2, returned: 4, captured: 4 };
function flagSec(kind) {
  const v = Number(settings.flagSec && settings.flagSec[kind]);
  const set = settings.flagSec && settings.flagSec[kind] != null;
  return set && v >= 0 && v <= 5 ? Math.round(v * 2) / 2 : (FLAG_SEC_DEFAULT[kind] || 4);
}
const MENU_SECTIONS = [
  { title: 'Battle', icon: 'battle', items: ['score', 'radar', 'fund', 'overdrive', 'killFeed', 'messages'] },
  { title: 'Chat', icon: 'chat', always: true, items: [{ game: 'showChat', label: 'Show chat', hint: 'same as the game setting' }, 'chatLogBtn',
    { feature: 'copyButtons', label: 'Copy buttons in chat log', hint: 'e.g. to translate' }] },
  { title: 'Your tank', icon: 'tank', items: ['ownBars', 'effects', 'supplies', 'sideButtons'] },
  { title: 'Other tanks', icon: 'tanks', items: ['titleNames', 'titleHp'] },
  { title: 'Screen', icon: 'screen', items: ['playerInfo', 'fps', 'clientInfo', { group: 'Info buttons', items: ['btnFullscreen', 'btnPause', 'btnTab'] }] },
  { title: 'Tab statistics', icon: 'tab', always: true, items: TAB_COLS.map((c) => ({ tab: c.id, label: c.label, hint: c.hint })) },
];
/*
 * The F8 menu: the home page is a 2x2 grid of tiles: the Battle HUD (MENU_SECTIONS, with IN_BATTLE on top) and these
 * areas, each a page of its own (menuPage = the area's id) with foldable sections. Items are feature rows
 * (settings[feature], unavailable when none of its patches applied) or { note } lines.
 */
// (works with or without the custom interface: a section of the Battle HUD page that never dims)
const IN_BATTLE = { title: 'In battle', icon: 'battle', always: true, items: [
  { feature: 'endScreen', label: 'See-through end screen', hint: 'the battlefield stays visible behind the results, the battle chat stays usable; your damage, health, distance and supplies used under the table', patches: ['myStats', 'endChat', 'mySupplies'] },
  { feature: 'endCamera', label: 'Look around on the end screen', hint: 'hold Alt, click the battlefield, move the mouse (wheel: closer / further)', patches: ['endCamera'] },
  { feature: 'battleList', label: 'Battle list in the pause menu', hint: 'browse & join battles during a battle', patches: ['battleList'] },
  { feature: 'battleTimer', label: 'Battle timer', hint: 'in the Tab statistics, right of the battle’s name: counts up from when you join, starts again with the next round', patches: ['battleList'] },
  { feature: 'tabAway', label: 'Disconnected players in Tab', hint: 'who lost the connection (F5, window closed) stays in Tab, greyed out, with the time until the game removes them', patches: ['tabAway', 'battleList'] },
] };
const MENU_AREAS = [
  { id: 'lobby', title: 'Lobby HUD', icon: 'home', sections: [
    { title: 'Main menu', icon: 'home', items: [
      { feature: 'playButtons', label: 'Quick buttons under PLAY', hint: 'Quick battle, Pro battles, Modes, event: one click less; a favourite in Quick access' },
      { feature: 'escCancel', label: 'Esc ends a battle search', hint: 'on the main menu while the game searches a battle (also in fullscreen, instead of leaving it)' },
      { feature: 'numberKeys', label: 'Number keys', hint: '1-5 for the quick buttons and the favourite; on the Pro battles screen and the Modes page 1, 2, 3 ... for their cards' },
      { feature: 'tankSpin', label: 'Fast tank spin', hint: 'flick the tank in the hangar with the mouse: it spins much faster and for much longer', patches: ['tankSpin'] },
      { feature: 'battleLink', label: 'Battle link field', hint: 'paste a battle link (main menu or battle list), Enter opens it; private battles too', patches: ['battleList', 'gameStore', 'battleLink'] },
      { feature: 'matchHistory', label: 'Match history', hint: 'records your battles; entry in the main menu', patches: ['battleList', 'gameStore'] },
      { feature: 'skipStart', label: 'Skip "press any button to start"', hint: 'from the next start of the client' },
      { feature: 'tweakedBanner', label: 'TWEAKED board', hint: 'on the game’s logo; drops in after the client starts or F5' },
      { feature: 'darkBg', label: 'Darker background', hint: 'dark grey instead of the game’s blue behind the loading screen, battle list, settings ...', patches: ['darkBg'] },
      { feature: 'settingsOverlay', label: 'Settings and invitations as a panel', hint: 'the settings and Invite friends float as a panel, the hangar or the battle keeps running behind, blurred; a click beside closes them' },
      { feature: 'topClock', label: 'Clock in the top bar', hint: 'the time and date, left of the fullscreen button' },
      { choice: 'clockFormat', label: 'Clock: time format', options: [['24', '24 h'], ['12', 'AM / PM']] },
      { feature: 'clockZones', label: 'World clock', hint: 'a click on the clock shows the time in big cities around the world' },
    ] },
    { title: 'Battle list', icon: 'lobby', items: [
      { feature: 'listColumns', label: 'Battle list columns', hint: 'map column, fund at the end, even widths, sorting', patches: ['battleList', 'gameStore'] },
      { feature: 'battleListKeys', label: 'Arrow keys in the battle list', hint: 'up/down in the list, all four in tiles; the mouse wheel too while the list has no scroll bar' },
      { feature: 'listFooter', label: 'Main menu buttons in the battle list', hint: 'news, chat, friends, clan next to the create button', patches: ['listFooter'] },
      { feature: 'listFriends', label: 'Friends in the battle list', hint: 'friends per team beside "4 VS 4"', patches: ['battleList', 'gameStore'] },
      { feature: 'battlePresetsOn', label: 'Battle presets', hint: '"Save preset" in battle creation; the presets button above + in the battle list creates one in a click', patches: ['battlePresets'] },
      { feature: 'createInline', label: 'Battle creation: switches in the list', hint: 'private, bonus boxes ... toggle right where they are, no "Custom options" view', patches: ['createInline'] },
    ] },
    { title: 'Garage', icon: 'garage', items: [
      { feature: 'garageTools', label: 'Garage tools', hint: 'item search, tab bar under the items, Paints card; augment / skin / shot colour search, one "n more to unlock" card', patches: ['battleList', 'gameStore'] },
    ] },
  ] },
  { id: 'players', title: 'Players & accounts', icon: 'tanks', sections: [
    { title: 'Players', icon: 'tanks', items: [
      { feature: 'inviteBox', label: 'Battle invitations', hint: 'new look; the name: Copy name / Profile; "Show in battle list" opens the list on the battle', patches: ['inviteInfo', 'inviteBattle'] },
      { feature: 'friendBattles', label: 'Friends’ battles', hint: 'map & score under PRO, "Go to battle" in the friend’s menu', patches: ['battleList', 'friendMenu', 'gameStore'] },
      { feature: 'selfMenu', label: 'Your own name clickable', hint: 'in Tab and the end screen: Copy name / Profile; your name top left opens your profile', patches: ['selfMenu', 'battleList', 'gameStore'] },
      { feature: 'profileWindow', label: 'Profiles in a client window', hint: 'a player’s Profile opens in a window of its own (Esc closes it), not in your browser', patches: ['selfMenu'] },
    ] },
    { title: 'Accounts', icon: 'accounts', items: [
      { feature: 'accounts', label: 'Account switcher', hint: 'button in the top bar: switch accounts or open one in a window of its own (no passwords stored)', patches: ['battleList', 'gameStore'] },
      { note: 'Profiles: every account keeps its own settings (controls, mouse, graphics, sound, HUD). Manage them at the top of the game’s Settings › GAME: several per account, share codes.' },
    ] },
  ] },
  { id: 'music', title: 'Music', icon: 'note', sections: [
    { title: 'Music', icon: 'note', items: [
      { feature: 'spotify', label: 'Spotify panel', hint: 'its key (F9) in the game\'s Controls settings: the song playing, like it, play / pause, next, shuffle, repeat, volume (Premium)' },
      { feature: 'spotifyHotkeys', label: 'Spotify keys', hint: 'Ctrl+F10 previous, Ctrl+F11 play / pause, Ctrl+F12 next (keys: game Settings › Controls) (through the panel\'s Spotify login, Premium); a short note shows the song' },
      { feature: 'spotifyAutoNote', label: 'Next song note', hint: 'a short note at the top when a new song starts by itself (autoplay, the queue)' },
    ] },
  ] },
];
const areaItems = (a) => a.sections.flatMap((sec) => sec.items);
const APP_NAME = 'Goku’s Tanki Tweaks';
let menuPage = 'home'; // 'home' | 'hud' | an area's id (MENU_AREAS)
// unfolded groups / collapsed sections are remembered in settings.menuUi

// ================================================================= 4. HUD runtime

// The game's own radar values (also re-read from the patched code).
const RADAR_DEFAULTS = {
  centered: { x: 300, y: -20, size: 120 }, // anchor bottom-center
  normal: { x: 24, y: 100, size: 150 },    // anchor top-left
};

/*
 * Pinning: a moved element remembers which part of the screen it belongs to
 * (left/center/right, top/middle/bottom – by thirds) and the window size it
 * was placed at. When the window size changes (fullscreen on/off), it keeps
 * its distance to that edge or center instead of drifting.
 */
const pinOf = (c, size) => (c < size / 3 ? 0 : c > (2 * size) / 3 ? 1 : 0.5);

/*
 * Live shift (canvas px) of a canvas element for the current screen.
 * piv = where the game's anchor is now (x, y), the screen size (W, H) and
 * the game's HUD scale (S, it shrinks with narrow windows).
 * Keeps the element at the same spot relative to its pinned screen point,
 * with the distance scaled like the rest of the HUD:
 *   shift = (pin - anchor) + k * (shift0 + anchor0 - pin0),  k = S / S0
 */
function canvasShift(l, piv) {
  const tx = l.tx || 0;
  const ty = l.ty || 0;
  if (!l.W || !piv || !piv.W) return { x: tx, y: ty };
  const k = l.S0 > 0 && piv.S > 0 ? piv.S / l.S0 : 1;
  const px = l.px ?? 0;
  const py = l.py ?? 0;
  return {
    x: px * piv.W - piv.x + k * (tx + l.qx - px * l.W),
    y: py * piv.H - piv.y + k * (ty + l.qy - py * l.H),
  };
}

/** Root font size of the page: the game's HTML HUD is sized in rem, which shrinks with narrow windows. */
let remCache = 0;
function remPx() {
  if (!remCache) remCache = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return remCache;
}

/** view(), but cheap enough to call many times per frame. */
let viewCache = null;
let viewCacheAt = 0;
function viewFast() {
  const now = performance.now();
  if (!viewCache || now - viewCacheAt > 250) { viewCache = view(); viewCacheAt = now; }
  return viewCache;
}

/** Where a pin is stored (radar keeps it in its own values). */
function pinStore(id) {
  return id === 'radar' ? prof().radar : prof().layout[id];
}

/*
 * Followers (chat history -> chat box). When the chat box is pinned, the
 * history keeps its offset to the chat box's pinned screen point, scaled
 * with the HUD; otherwise it simply moves by as much as the chat box moved.
 * def = where the game would draw the history right now (canvas px), S = its scale.
 */
function followTarget(id, def, S) {
  const cl = prof().layout[byId[id].follows];
  if (cl && cl.W && !(cl.fol && cl.fol[id]) && settings.custom && innerWidth === cl.W && innerHeight === cl.H) {
    pinFollowers(byId[id].follows, cl); // chat box was pinned before the history was ever drawn
    if (cl.fol && cl.fol[id]) save();
  }
  const ref = cl && cl.W && cl.fol && cl.fol[id];
  const vw = viewFast();
  if (!ref || !vw || ref.yb === undefined) return followShift(id);
  // spacing scales like the chat box (rem), so the two stay lined up;
  // the history's bottom-left corner is what sticks
  const k = cl.R0 ? remPx() / cl.R0 : 1;
  const ex = (cl.px * innerWidth - vw.ox) / vw.kx;
  const ey = (cl.py * innerHeight - vw.oy) / vw.ky;
  return { x: ex + k * (ref.x - ref.ex) - def.x, y: ey + k * (ref.yb - ref.ey) - def.h - def.y };
}

/** Remember where the followers of a just-pinned element are, relative to its pin. */
function pinFollowers(id, l) {
  const vw = viewFast();
  for (const el of ELEMENTS) {
    if (el.follows !== id) continue;
    const d = hud._fdef[el.id];
    if (!d || !vw) continue;
    const sh = followShift(el.id); // = where it is now, moved along with the chat box
    l.fol = { ...(l.fol || {}), [el.id]: {
      x: round2(d.x + sh.x), yb: round2(d.y + d.h + sh.y),
      ex: round2((l.px * l.W - vw.ox) / vw.kx), ey: round2((l.py * l.H - vw.oy) / vw.ky),
    } };
  }
}

/** Shift of an element that follows an HTML element: as much as that element moved (canvas px). */
function followShift(id) {
  const target = byId[id].follows;
  const c = htmlLayout(target);
  const vw = viewFast();
  if (!c || !vw) return { x: 0, y: 0 };
  const cl = prof().layout[target] || {};
  const k = cl.R0 ? remPx() / cl.R0 : 1;
  // stick to the top-left corner of the chat box (it scales around its center)
  const dx = c.dx + ((1 - c.s) * (cl.w0 || 0) * k) / 2;
  const dy = c.dy + ((1 - c.s) * (cl.h0 || 0) * k) / 2;
  return { x: dx / vw.kx, y: dy / vw.ky };
}

/** A bare rectangle with the game's setter/getter names. */
function makeRect(n) {
  const r = { x: 0, y: 0, w: 0, h: 0 };
  r[n.setX] = (v) => { r.x = v; }; r[n.setY] = (v) => { r.y = v; };
  if (n.setW) r[n.setW] = (v) => { r.w = v; };
  if (n.setH) r[n.setH] = (v) => { r.h = v; };
  r[n.x] = () => r.x; r[n.y] = () => r.y; r[n.w] = () => r.w; r[n.h] = () => r.h;
  return r;
}

/*
 * Key guard (0.2.18, his find: with the account switcher open, the battle list's Shift keys still joined the battle
 * behind it): registered before every other key listener of the client and the game, so it can keep a key from all of
 * them. While the switcher is open its own keys go to it (hud._accNav: Esc, Ctrl+F, arrows, Enter), every other key is
 * kept away (typing into its search field still works: that's the browser's own doing); F-keys pass (the menu /
 * Spotify keys are main.js's anyway).
 */
for (const type of ['keydown', 'keyup']) {
  window.addEventListener(type, (e) => {
    try {
      // (F-keys and the switcher's own open / close key pass: its handler closes it)
      if (!hud._accOpen || /^F\d+$/.test(e.key) || wheelKeyIs(e, ownKey('accountsKey', ACCOUNTS_KEY))) return;
      if (type === 'keydown' && hud._accNav) hud._accNav(e);
      // (Shift belongs to the switcher's own rows: Shift + click = open in a new window, the row's text shows it)
      if (e.key === 'Shift' && accShiftRow) accShiftText(type === 'keydown');
      e.stopImmediatePropagation();
    } catch (err) { /* the key goes on as usual */ }
  }, true);
}

const hud = {
  scale: 1,          // the game's UI scale (learned from the patched setter)
  scaleKnown: false,
  mode: null,        // 'centered' | 'normal' – which radar layout the game used last

  /** Called by the patched game code whenever it lays out the radar. */
  radar(mode, key, def) {
    hud.mode = mode;
    if (RADAR_DEFAULTS[mode]) RADAR_DEFAULTS[mode][key] = def;
    if (key === 'y' && hidNow('radar')) return 100000; // far below the screen = hidden
    const v = settings.custom && mode === baseOf() ? cur().radar : null;
    if (!v) return def;
    const p = v.qx !== undefined ? v : radarPinned(mode, v); // with a pinned anchor the game keeps the values as saved
    return typeof p[key] === 'number' ? p[key] : def;
  },

  /**
   * Called with each of the game's three supply-bar anchor objects
   * (x, y as fractions of the screen). We turn their "y" into a live value:
   * 1 = bottom edge (game default), 3 = two screens below = hidden.
   */
  supplyAnchor(obj) {
    try {
      const keys = Object.keys(obj); // constructor order: scaling, x, y
      if (keys.length < 3) return obj;
      const yKey = keys[2];
      let original = obj[yKey];
      Object.defineProperty(obj, yKey, {
        get: () => (hidNow('supplies') && !hud._supHooked ? 3 : original),
        set: (v) => { original = v; },
        enumerable: true,
        configurable: true,
      });
    } catch (err) {
      console.warn('[hud] supply anchor hook failed', err);
    }
    return obj;
  },

  /**
   * Called by the patched game code right after it creates a HUD object that
   * we can hide (own bars, nicknames, teammates' HP bars). We wrap the
   * object's own "set visible" method: while the toggle is off it always
   * passes `false`; otherwise it passes the game's own value through.
   * So this can hide things, but never show what the game hides.
   */
  _visible: {},                // id -> Set of { ref: WeakRef(obj), orig, state }
  hookVisible(obj, method, id) {
    try {
      const orig = obj && obj[method];
      if (typeof orig !== 'function') return obj;
      const state = { want: true }; // what the game last asked for (visible until told otherwise)
      obj[method] = function (v) {
        state.want = !!v;
        return orig.call(this, hidNow(id) ? false : v);
      };
      (hud._visible[id] = hud._visible[id] || new Set()).add({ ref: new WeakRef(obj), orig, state });
      if (hidNow(id)) orig.call(obj, false);
    } catch (err) {
      console.warn('[hud] could not hook', id, err);
    }
    return obj;
  },

  /** Re-applies a visibility toggle to every object of that kind, immediately. */
  applyVisibility(id) {
    const set = hud._visible[id];
    if (!set) return;
    for (const entry of set) {
      const obj = entry.ref.deref();
      if (!obj) { set.delete(entry); continue; } // the game has thrown it away
      try { entry.orig.call(obj, hidNow(id) ? false : entry.state.want); } catch {}
    }
  },

  /**
   * Called by the patched game code when it creates its battle settings.
   * Turns "isCenteredLayout" into a live value: the preset's layout while the
   * custom interface is on, otherwise your own game setting.
   * (While custom is on, the game would also save the preset's value as your
   * setting if you change another battle setting.)
   */
  centeredSetting(obj, key, value) {
    let original = value;
    try {
      Object.defineProperty(obj, key, {
        get: () => (settings.custom ? baseOf() === 'centered' : original),
        set: (v) => { original = v; },
        enumerable: true,
        configurable: true,
      });
    } catch {
      obj[key] = value;
    }
    return value;
  },

  /**
   * Called with the team score panel's anchor object (scaling, x, y). All
   * parts of the panel are laid out through that scaling object, so we swap it
   * for a wrapped copy that (1) multiplies the UI scale by your size factor and
   * (2) shifts every laid-out rectangle by your offset – the whole panel moves
   * and resizes as one piece, pixel for pixel, at any UI scale.
   */
  anchorHook(ob, id, names) {
    try {
      const keys = Object.keys(ob); // constructor order: scaling, x, y
      const base = ob[keys[0]];
      if (base && typeof base === 'object' && names) ob[keys[0]] = hud.scalingHook(base, id, names);
    } catch (err) {
      console.warn('[hud] anchor hook failed', id, err);
    }
    return ob;
  },

  /**
   * Wraps one of the game's scaling objects (what turns an element's layout
   * into screen pixels). Everything laid out through it can then be resized
   * (size factor) and shifted (pinned position) live, every frame.
   * owner: the element itself, to report its on-screen box to the editor.
   */
  scalingHook(base, id, names, owner) {
    if (!base || typeof base !== 'object' || !names) return base;
    const follows = byId[id] && byId[id].follows;
    const unionParts = byId[id] && byId[id].union ? (hud._parts[id] = hud._parts[id] || new Map()) : null;
    if (id === 'supplies') hud._supHooked = true;
    if (owner) hud._owners[id] = { owner, names };
    hud._names = names;
    const L = id === 'radar'
      ? () => { const v = prof().radar; return v && v.qx !== undefined ? v : {}; }
      : () => prof().layout[id] || {};
    try {
      const proxy = new Proxy(base, {
        get(target, key, receiver) {
          if (key === names.scale) {
            const v = target[key];
            const f = follows ? 1 : L().s;
            return typeof v === 'number' && f > 0 ? v * f : v;
          }
          if (key !== names.layout) return Reflect.get(target, key);
          return function (t, n, out) {
            const r = target[names.layout].call(receiver, t, n, out);
            try {
              let sh;
              if (follows) {
                // where the game would draw it (the whole element, not this part)
                const d = makeRect(names);
                target[names.layout].call(receiver, t, owner || n, d);
                hud._fdef[id] = { x: d.x, y: d.y, h: d.h, S: target[names.scale] };
                sh = followTarget(id, d, target[names.scale]);
              } else {
                // the point everything scales around = where it lands at scale 0
                const q = makeRect(names);
                target[names.layout].call({ [names.scale]: 0 }, t, n, q);
                const piv = { x: q.x, y: q.y, W: t[names.w](), H: t[names.h](), S: target[names.scale] };
                hud._pivot[id] = piv;
                if (id === 'radar') adoptRadarPin();
                const l = L();
                if (l.W && l.S0 === undefined && piv.S > 0) { const st = pinStore(id); if (st) { st.S0 = piv.S; save(); } }
                sh = canvasShift(l, piv);
              }
              const dy = hidNow(id) ? 100000 : sh.y; // far below = hidden
              if (sh.x) out[names.setX](out[names.x]() + sh.x);
              if (dy) out[names.setY](out[names.y]() + dy);
              if (owner && n === owner) {
                hud._laid[id] = { x: out[names.x](), y: out[names.y](), w: out[names.w](), h: out[names.h](), at: performance.now() };
              } else if (unionParts) {
                // elements made of several parts: remember each part, the box is their union
                unionParts.set(n, { x: out[names.x](), y: out[names.y](), w: out[names.w](), h: out[names.h](), at: performance.now() });
              }
            } catch {}
            return r;
          };
        },
      });
      hud._proxyIds.set(proxy, id);
      return proxy;
    } catch (err) {
      console.warn('[hud] scaling hook failed', id, err);
      return base;
    }
  },

  /*
   * An element drawn inside a rectangle the game computes from the screen size (the kill feed: patch killFeed).
   * Wraps that function: the rectangle shifted by the editor's offset (pinned like score / fund, no size), reported as
   * the element's box. k = the rectangle's field names { x, y, w, h }. A copy is shifted (the game may keep its own).
   */
  areaHook(f, id, k) {
    if (typeof f !== 'function' || !k) return f;
    return function (...args) {
      const r = f.apply(this, args);
      try {
        if (!r || typeof r[k.x] !== 'number' || typeof r[k.y] !== 'number') return r;
        const vw = viewFast();
        const piv = { x: r[k.x], y: r[k.y], W: vw ? vw.W : 0, H: vw ? vw.H : 0, S: 1 };
        hud._pivot[id] = piv;
        const sh = canvasShift(prof().layout[id] || {}, piv);
        let out = r;
        if (sh.x || sh.y) {
          out = Object.assign(Object.create(Object.getPrototypeOf(r)), r);
          out[k.x] = r[k.x] + sh.x;
          out[k.y] = r[k.y] + sh.y;
        }
        hud._laid[id] = { x: out[k.x], y: out[k.y], w: out[k.w], h: out[k.h], at: performance.now() };
        adoptCanvasPin(id);
        return out;
      } catch (e) { return r; }
    };
  },

  /** Where an element is really drawn: run the game's own placement for it. */
  drawn(id, node, viewRect, names) {
    try {
      const o = makeRect(names);
      node[names.place](viewRect, o);
      hud._laid[id] = { x: o.x, y: o.y, w: o.w, h: o.h, at: performance.now() };
      adoptCanvasPin(id);
    } catch {}
  },
  _pivot: {},
  _fdef: {},
  _owners: {},
  _parts: {},
  _proxyIds: new WeakMap(),

  /*
   * Overdrive time left. The game keeps the overdrive's charge (0-100) and a
   * charge rate the server sets for your turret (and changes for boosts),
   * and adds rate x frame time every frame. We get both each frame, so the
   * time left is exact: (100 - charge) / rate. The only unknown is the unit
   * of the frame time, which is read once from how fast the charge moves.
   */
  _od: { charge: null, rate: 0, lastAt: 0, units: [], unit: 0, shown: null },
  odCharge(charge, rate) {
    const od = hud._od;
    const now = performance.now();
    if (od.charge !== null && rate > 0 && rate === od.rate && charge > od.charge && charge - od.charge < 2 && now - od.lastAt > 4 && now - od.lastAt < 500) {
      od.units.push((charge - od.charge) / (rate * (now - od.lastAt) / 1000));
      if (od.units.length > 40) od.units.shift();
      if (od.units.length >= 10) {
        const m = [...od.units].sort((a, b) => a - b)[od.units.length >> 1];
        // snap to the likely unit (per millisecond or per second) when close
        od.unit = Math.abs(m / 1000 - 1) < 0.25 ? 1000 : Math.abs(m - 1) < 0.25 ? 1 : m;
      }
    }
    od.charge = charge;
    od.rate = rate;
    od.lastAt = now;
  },
  odText(p, node) {
    try {
      const n = hud._names;
      if (!n || hud._proxyIds.get(node[n.sc]) !== 'overdrive') return p + '%'; // not the overdrive (e.g. mobile nuclear)
      return hud.odFormat(p);
    } catch {
      return p + '%';
    }
  },
  odFormat(p) {
    const fmt = settings.odFormat || 'pct';
    const od = hud._od;
    const perSec = od.rate * od.unit;
    if (fmt === 'pct' || !(perSec > 0) || p >= 100 || od.charge === null) { od.shown = null; return p + '%'; }
    let left = Math.max(0, Math.ceil((100 - od.charge) / perSec));
    // The game runs the charge ahead on its own and the server now and then
    // sends the real value, which can be a little lower: hold the time for a
    // moment instead of counting up. Bigger jumps (overdrive used, slower
    // charging) are shown as they are.
    if (od.shown != null && left > od.shown && left - od.shown <= 3) left = od.shown;
    od.shown = left;
    return fmt === 'sec' ? left + 's' : Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  },
  odRefresh() {}, // (the game redraws the overdrive text every frame)

  /*
   * Stronger flag blink on the CTF score. The game blinks a white copy of the
   * flag with value v (0..1, fast while carried, slow while dropped). With the
   * same v: the score number goes from its team colour to white, and the dark
   * box behind it to a vivid team colour: a layer exactly over the box (where
   * the game really draws it), slightly inset and rounded like the box, that
   * only ever lightens, so the white number and flag stay on top. The number
   * is always lighter than the box, so the two never meet.
   */
  _blink: new Map(), // score box -> { el, at, base, keys, max, col, blue, rect, dropAt }
  _flags: {}, // 'blue' / 'red' -> { state, dropAt, seen }
  ctfBlink(box, v, bg, text, field, mode, names, state) {
    try {
      let st = hud._blink.get(box);
      const blinkOn = settings.ctfBlink !== false && v > 0.001;
      if (!st) {
        let base = text[field];
        if (base && base.__tkOrig) base = base.__tkOrig; // never take our own (whitened) colour as the original
        const keys = Object.keys(base).filter((k) => typeof base[k] === 'number').slice(0, 3);
        if (keys.length < 3) return;
        const max = keys.some((k) => base[k] > 1) ? 255 : 1;
        const col = Object.assign(Object.create(Object.getPrototypeOf(base)), base);
        Object.defineProperty(col, '__tkOrig', { value: base });
        const blue = base[keys[2]] > base[keys[0]];
        const el = document.createElement('div');
        el.className = 'tk-ctf-blink';
        el.style.cssText = `position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483000;mix-blend-mode:lighten;opacity:0;background:${blue ? 'rgb(0,140,255)' : 'rgb(255,40,40)'}`;
        (document.body || document.documentElement).append(el);
        st = { el, base, keys, max, col, blue, at: 0, rect: null, dropAt: null, born: performance.now() };
        hud._blink.set(box, st);
        hud.blinkSweep();
      }
      st.at = performance.now();
      // the flag of this side: dropped (1) after being carried (2) starts the return timer.
      // Kept per team, not per box: the game rebuilds its boxes (scoreboard hidden and
      // shown again, HUD rebuilt) and the countdown has to survive that.
      const side = st.blue ? 'blue' : 'red';
      const fs = hud._flags[side] || (hud._flags[side] = { state: undefined, dropAt: null, seen: 0 });
      const now = performance.now();
      if (now - fs.seen > 3000) { fs.state = undefined; fs.dropAt = null; } // not seen for a while: another battle
      // a rebuilt box starts out "at base" until the game hands it the real state
      const settling = now - st.born < 1500 && state !== 1 && fs.state === 1 && fs.dropAt != null;
      if (!settling) {
        if (state === 1 && fs.state === 2) fs.dropAt = now;
        if (state !== 1) fs.dropAt = null;
        fs.state = state;
      }
      fs.seen = now;
      st.dropAt = fs.dropAt;
      // where the game really draws the box (through its anchor: moved / resized panel); only when it's needed: blinking,
      // a return timer up, the HUD editor, not known yet (0.2.17: measured on all ~290 calls a second, two thirds of the
      // client's time in a CTF battle)
      const vw = blinkOn || st.dropAt != null || editLayer || !st.rect ? viewNow() : null;
      if (vw) {
        const o = makeRect(names);
        bg[names.place]({ [names.w]: () => vw.W, [names.h]: () => vw.H }, o);
        st.rect = { x: vw.ox + o.x * vw.kx, y: vw.oy + o.y * vw.ky, w: o.w * vw.kx, h: o.h * vw.ky };
      }
      if (!blinkOn) {
        if (text[field] !== st.base) text[field] = st.base;
        st.el.style.opacity = '0';
      } else {
        // number: team colour -> white
        for (const k of st.keys) st.col[k] = st.base[k] + (st.max - st.base[k]) * v;
        text[field] = st.col;
        // box: dark -> vivid team colour, slightly inset and rounded like the box
        // (behind the pause menu / a panel (battleExtrasPlace): covered or darkened by it as the score box itself)
        if (st.rect && !st.el.hasAttribute('data-tk-behind') && coveredAt(st.rect.x + st.rect.w / 2, st.rect.y + st.rect.h / 2)) {
          st.el.style.opacity = '0'; // a game screen (settings, garage, ...) is over the battle there
        } else if (st.rect) {
          const { x, y, w, h } = st.rect;
          // the whole box, edge to edge (the game draws it on whole pixels)
          const s = st.el.style;
          const L = Math.round(x), T = Math.round(y);
          s.left = L + 'px';
          s.top = T + 'px';
          s.width = Math.max(0, Math.round(x + w) - L) + 'px';
          s.height = Math.max(0, Math.round(y + h) - T) + 'px';
          s.borderRadius = Math.max(1.5, h * 0.1) + 'px';
          s.opacity = String(Math.min(1, v) * 0.85);
        }
      }
      flagTimers();
    } catch (e) {
      hud.warn('flag blink', e);
    }
  },
  _sweep: 0,
  /** Layers of score boxes the game stopped drawing (battle left, HUD rebuilt) go away. */
  blinkSweep() {
    if (hud._sweep) return;
    hud._sweep = setInterval(() => {
      const now = performance.now();
      for (const [box, st] of hud._blink) {
        if (now - st.at > 1000) { st.el.remove(); hud._blink.delete(box); flagTimers(); }
        else if (now - st.at > 150) st.el.style.opacity = '0'; // not drawn right now (paused, alt-tab)
      }
      if (!hud._blink.size) { clearInterval(hud._sweep); hud._sweep = 0; }
    }, 150);
  },

  /**
   * Your hits (patch myStats): the server's list of TargetTankDamage for the shooter; `f` names its fields.
   * Added to this round's stats (see battleTimer: they start and end with the timer's round).
   */
  dmgOut(list, f) {
    try {
      const s = hud._my;
      if (!s || s.done || !list) return;
      const arr = Array.isArray(list) ? list : Object.values(list).find(Array.isArray) || [];
      let enemies = 0;
      for (const d of arr) {
        if (!d) continue;
        const a = +d[f.amount];
        // (in full, as the server reports it: an enemy's remaining health is never sent to your client, so a
        // killing hit can't be cut to what its target had left)
        if (a > 0) { s.dealt += a; s.hits++; }
        if (d[f.crit]) s.crits++;
        if (a > 0 && myHitEnemy(d, f)) enemies++;
      }
      // (multi-hits, 0.2.15, his wish: one shot hitting 2, 3 ... enemies; the server reports a shot's hits together,
      // a tank already destroyed takes no damage, so all of them were alive)
      if (enemies >= 2) { s.multi = s.multi || {}; s.multi[enemies] = (s.multi[enemies] || 0) + 1; }
    } catch (e) { /* the battle goes on */ }
  },
  /**
   * Your HP (patch myStats: the own HP bar's health event): a drop is damage taken, a rise health restored
   * (healing turrets, repair kits). A respawn (mySpawn) starts the count from the new tank's HP. Only your tank's (patch
   * myStats hooks the supplies component, which only your tank has; 0.2.14: the bar over every tank counted teammates).
   */
  myHp(hp, max) {
    try {
      const s = hud._my;
      hp = +hp;
      if (!s || s.done || !(hp >= 0)) return;
      const last = s.hp;
      s.hp = hp;
      // (dead: the respawn's full HP may come before the new tank is yours (onTankPossessed): not health restored)
      if (last == null || s.dead) return;
      if (hp < last) s.taken += last - hp;
      else if (hp > last && !(last <= 0 && hp >= +max * 0.99)) s.healed += hp - last; // (not dead -> full)
    } catch (e) { /* never into the game's health event */ }
  },
  /** Your tank was (re)spawned: its HP is the new starting point (the respawn's full HP, if it came already). */
  mySpawn() { try { if (hud._my && !(hud._my.hp > 0)) { hud._my.hp = null; } } catch (e) { /* the game goes on */ } },
  /**
   * Your tank's state (patch myStats, 0.2.8): dead -> alive again starts the HP count anew (respawn).
   * 0.2.14: the killing hit: the game sets your health to 0 only AFTER the state turned dead (the health component
   * answers the dead state with health 0), and that came in while dead = ignored: every killing hit was lost. What
   * was left counts as taken the moment you die (state DEAD / DEAD_PHANTOM; not DISABLED, the other not-alive state).
   * The respawn's full HP (it comes while dead) stays the starting point: cleared, the first hit after a respawn was
   * the start and didn't count.
   */
  myAlive(alive, state) {
    try {
      const s = hud._my;
      if (!s) return;
      alive = !!alive;
      const died = !alive && /^DEAD/.test(String(state || ''));
      if (died && !s.gone && !s.done && s.hp > 0) { s.taken += s.hp; s.hp = 0; }
      if (died) s.gone = true;
      if (alive) s.gone = false;
      if (alive && s.dead && !(s.hp > 0)) s.hp = null;
      s.dead = !alive;
    } catch (e) { /* the game goes on */ }
  },
  /** The battle chat on the end screen too (patch endChat; with the see-through end screen)? */
  endChat() { return settings.endScreen !== false; },
  // patch tankSpin: the hangar tank's spin after letting go: speed cap (game 20) and slowing down per second (game 7);
  // setting tankSpin (on: 100 / 1, his pick; a hard flick spins for well over a minute)
  spinMax() { return settings.tankSpin === false ? 20 : 100; },
  // patch listFooterReal: the game's own footer on the battle list screen too (setting listFooter)
  listFooterOn() { return settings.listFooter !== false; },
  spinDecel(d) { return settings.tankSpin === false ? d : 1; },
  // patch endCamera: every frame, after the game's camera wrote its position / rotation (only acts while Alt orbits)
  cam(pos, rot) { if (hud._orbit) orbitFrame(pos, rot); },
  /** Flag messages: text for a flag event (null = off). %s = "[clan] name". */
  flagText(kind, withPlayer) {
    if (settings.flagMessages === false || flagSec(kind) === 0) return null;
    if (kind === 'taken') return '%s has taken the flag';
    if (kind === 'dropped') return '%s has dropped the flag';
    if (kind === 'returned') return withPlayer ? '%s has returned the flag' : 'The flag has been returned';
    return null;
  },
  /** How long a flag message stays (ms); 0 = the game's 4 s. Taken/dropped are short, they come often. */
  flagMs(kind) { return flagSec(kind) * 1000; },
  /** The game's own named messages: how long one of this type stays (0 = the game's 4 s). */
  msgMs(type) {
    const name = type && typeof type === 'object' ? Object.values(type).find((v) => typeof v === 'string') : String(type);
    if (name !== 'CTF_DELIVERED_FLAG' || settings.flagMessages === false) return 0; // the game's 4 s
    const sec = flagSec('captured');
    return sec ? sec * 1000 : 1; // 0 = gone right away
  },
  flagFormat(tmpl, name, clan) {
    return tmpl.split('%s').join(clan ? `[${clan}] ${name}` : String(name));
  },
  _warned: {},
  warn(what, err) {
    if (hud._warned[what]) return;
    hud._warned[what] = true;
    try { ipcRenderer.send('tk:log', `${what} failed: ${err && err.message}`); } catch {}
  },

  /** Game store (from the battle HUD) and the game settings' update action: for "Show chat". */
  _store: null,
  _storePath: null,
  _setAct: null,
  chatStore(store, path) {
    if (store && typeof store === 'object') { hud._store = store; hud._storePath = path; }
  },
  settingsAction(cls, info) { hud._setAct = { cls, info }; },
  /** Every store the game makes (patch gameStore); the lobby's is found by what's in it. */
  _stores: [],
  gameStore(store) { if (store && !hud._stores.includes(store)) hud._stores.push(store); },
  // (patch friendsLive: a friend's subscription to their online / battle notices is never let go: ids seen in a
  // friends list, friendSeen; the server's answer to a re-subscribe came ~30 s late, a battle left meanwhile never)
  subKeep(id) { const k = longHex(id); return !!k && friendSeen.has(k); },
  // (patch keepHangar: the hangar keeps drawing under the settings; asked by the game on every store change)
  // (patch battleBehind: the battle stays in front (keeps running) while the settings are open over it)
  // (and Invitations, 0.2.19: the same panel look over the battle / the hangar)
  keepBattle() { try { const s = lobbyStore(), g = s && gameScreen(s); return settings.settingsOverlay !== false && (g === 'Lobby.Settings' || panelScreen(g)); } catch (e) { return false; } },
  keepHangar(store) { try { const g = gameScreen(store); return settings.settingsOverlay !== false && (g === 'Lobby.Settings' || panelScreen(g)); } catch (e) { return false; } },

  /*
   * Battle list during a battle: the pause menu item opens the game's battle
   * list on top of the battle (patch battleList). While it's up there's no
   * lobby header with its back arrow, so the client shows its own button.
   */
  battleListLabel() { return 'Battle list'; },
  /** Pause menu item on? (Extras; takes effect the next time the battle's pause menu is built.) */
  battleListEnabled() { return settings.battleList !== false; },
  /** Pause menu key labels (patch battleList, 0.2.10): F Invite friends, B Battle list; none when the game shows none. */
  // (the pause menu's ACCOUNTS item, 0.2.19: with the switcher on)
  accountsInPause() { return settings.accounts !== false; },
  openAccountsMid() { if (!hud._accOpen) openAccounts(true, true); },
  // (ACCOUNTS shows the switcher's own key (F2 by default, his wish 0.2.19; it works there through the switcher's key))
  pauseKey(kind, gameLabel) {
    if (kind === 'accounts') return gameLabel == null ? null : (keyText(ownKey('accountsKey', ACCOUNTS_KEY)) || null); return gameLabel == null ? null : PAUSE_KEYS[kind] ? PAUSE_KEYS[kind].label : null; },
  /** Battle creation: the option switches toggle right in the list (no "Custom options" view)? */
  createInline() { return settings.createInline !== false; },
  selfMenu() { return settings.selfMenu !== false; },
  /** A supply button's new count (patch mySupplies): your supplies used, for the end screen. */
  supCount(type, before, after) { try { mySupplyCount(String(type), before, after); } catch (e) { /* stats only */ } },
  /** The players' menu: is it you? (the game's answer, and the client's from your id: patch selfMenu) */
  isMe(userId, game) {
    try {
      const nav = window.__tkNav, store = lobbyStore();
      const me = nav && nav.me && store ? nav.me(store) : null;
      const h = me && longHex(me.id);
      const mine = !!(h && h === longHex(userId));
      if (mine && !game && !hud._isMeLogged) { hud._isMeLogged = true; ipcRenderer.send('tk:log', 'self menu: the game did not see you in its menu (taken as you)'); }
      return mine || !!game;
    } catch (e) { return !!game; }
  },
  /** The players' menu's "Report the gameplay (n)" (its VOTE_FOR_USER item, in a battle): left out on your own name. */
  selfExtras(isLocal) { return !!isLocal && settings.selfMenu !== false; },
  /** The game's Log out (patch logoutAsk): asked first with several saved accounts; true = asked, run() logs out. */
  logoutAsk(run) { try { return logoutAsk(run); } catch (e) { hud.warn('log out', e); return false; } },
  /** "Remember me" unticked on the login screen (patch rememberMe): asked first; true = asked, run() unticks. */
  rememberOff(run, login) { try { return rememberOff(run, login); } catch (e) { hud.warn('remember me', e); return false; } },
  /*
   * A tank's engine sound, each frame (patch engineRev; states SILENT 0, IDLE 1, MOVING 2, TURNING 3; query.__tkDir =
   * the controls' direction -1 / 0 / 1). Moving on and the direction flipped (W -> S quickly, the game stays MOVING and
   * its sound ran on): restart() = the moving sound from its start (his wish, 0.2.20). The last direction is kept on the
   * engine component (one per tank); 0 (no key for a moment) doesn't count.
   */
  engineDir(cur, q, next, comp, restart) {
    try {
      const d = q && q.__tkDir;
      if (!d || !comp) return;
      const last = comp.__tkDir;
      comp.__tkDir = d;
      if (last && last !== d && cur && cur.k3_1 === 2 && next && next.k3_1 === 2) restart(comp);
    } catch (e) { /* the game's sound as it was */ }
  },
  battleScreen(on) {
    if (hud._blOn === !!on) return;
    hud._blOn = !!on;
    // not during the game's render; the presets button goes with the list right away (back in the battle
    // it stayed up to the next 1 s tick)
    setTimeout(() => {
      backToBattleButton();
      try { presetButton(); } catch (e) { hud.warn('battle presets', e); }
      try { mmSearchTick(); } catch (e) { hud.warn('Esc back to the battle', e); } // (the fullscreen Esc lock at once)
    }, 0);
  },
  /**
   * Pause menu "Battle list". When the list is loaded it opens right away. Otherwise
   * (the server drops it when a battle starts) it's requested, "Loading battles…" shows as
   * a battle message, and the list opens once it has arrived.
   */
  openBattleList(store) {
    const nav = window.__tkNav;
    if (!nav || !store) return;
    hud._blStore = store;
    hookJoin(store); hookJoin(hud._store);
    if (blLoaded(store)) { blOpenOnMine(store); return; }
    if (hud._blPending) return; // already asked
    try { nav.request(store); } catch (e) { hud.warn('battle list request', e); }
    // a spinner on the pause menu's "Battle list" item (battle messages are dimmed by the menu)
    if (!pauseItemSpinner(true)) battleMessage(store, 'Loading battles\u2026');
    const started = Date.now();
    let seen = Date.now();
    hud._blPending = setInterval(() => {
      // (back in the battle before the list came, 0.2.14, his wish: the pause menu gone for 0.3 s = the wait ends, the list
      // doesn't open. Before: its AFK countdown is gone then (not 0), and the list opened over the battle)
      if (pauseMenuUp()) seen = Date.now();
      else if (Date.now() - seen > 300) {
        clearInterval(hud._blPending); hud._blPending = null;
        pauseItemSpinner(false);
        return;
      }
      pauseItemSpinner(true);
      if (blLoaded(store)) {
        clearInterval(hud._blPending); hud._blPending = null;
        pauseItemSpinner(false);
        // not if the battle went on meanwhile (pause over) or another screen is up
        const left = afkLeft(store);
        if (!hud._blOn && left !== 0) blOpenOnMine(store);
      } else if (Date.now() - started > 10000) {
        clearInterval(hud._blPending); hud._blPending = null;
        pauseItemSpinner(false);
        battleMessage(store, 'The server didn\u2019t send the battle list');
      }
    }, 150);
  },
  /**
   * Players' context menu (patch friendMenu): "Go to battle" when that player is in a battle
   * of the battle list. Called while the game draws the menu, so it only reads.
   */
  menuBattle(userId, store) {
    try {
      const nav = window.__tkNav;
      if (settings.friendBattles === false || !nav || !nav.battleOf || !store) return null;
      // (not for you, nor for a player of the battle you're in: Tab, end screen, battle chat)
      const me = nav.me && nav.me(store);
      if (me && longHex(me.id) === longHex(userId)) return null;
      const s = nav.inBattle && nav.inBattle(store) && nav.matchSnap && nav.matchSnap(store);
      if (s && s.players && s.players.some((p) => longHex(p.id) === longHex(userId))) return null;
      const b = nav.battleOf(store, userId);
      if (!b) return null;
      // (nor for a player of the battle the battle list has selected: clicked in its preview, that battle is right there;
      // 0.2.19, his wish)
      // (the lobby's store holds the battle list, also when it's open over a battle)
      try {
        const ls = lobbyStore() || store;
        if (nav.selected && nav.selected(ls, b.battle) && (gameScreen(ls) === 'Lobby.Battles.List' || hud._blOn)) return null;
      } catch (e) { /* offered */ }
      return { text: 'Go to battle', click: () => { goToBattle(store, b); } };
    } catch (e) { hud.warn('menu battle', e); return null; }
  },
  backToBattle() {
    const nav = window.__tkNav, store = hud._blStore || hud._store;
    if (!nav || !store) return;
    // the game's own "return to battle" (what the garage does), then its lobby back as a fallback
    try { store.cas(nav.toBattle()); } catch (e) { hud.warn('back to battle', e); }
    setTimeout(() => { if (hud._blOn) { try { store.cas(nav.back()); } catch (e) { hud.warn('back to battle (back)', e); } } }, 500);
  },
  /** Current value of a game setting (only showChat for now), null if not known yet. */
  gameSetting(name) {
    try {
      if (name !== 'showChat' || !hud._store || !hud._storePath) return null;
      const [a, b, c] = hud._storePath;
      return !!hud._store[a][b][c];
    } catch { return null; }
  },
  setGameSetting(name, value) {
    try {
      if (name !== 'showChat' || !hud._store || !hud._setAct) return false;
      const { cls, info } = hud._setAct;
      const [a, b] = hud._storePath;
      const gs = hud._store[a][b];
      const next = new gs.constructor(...info.fields.map((f) => (f === info.chat ? !!value : gs[f])));
      hud._store[info.dispatch](new cls(next));
      return true;
    } catch (err) {
      console.warn('[hud] could not change the game setting', err);
      return false;
    }
  },

  /** Translated labels of game settings, as the settings screen shows them (for locking, any language). */
  _labels: {},
  label(id, text) {
    if (typeof text === 'string' && text) hud._labels[id] = text;
    return text;
  },

  /** Centered interface: show the alteration buttons the game leaves out? */
  devicesCentered() {
    return !!(settings.custom && baseOf() === 'centered' && cur().hidden.sideButtons === false);
  },
  /*
   * The centered supply bar with the alteration buttons shown by the client (patch supplyButtons, 0.2.9): they're placed on
   * their own (sideButtons), so the bar leaves them out of its width (devOut) and lays out the others first, in their
   * order, then the alteration buttons after them (supSlot: the slot for the game's slot d; d = 0 starts a pass). So the
   * supplies sit where they do with the alteration buttons off (they used to move a slot to the left).
   */
  devOut(isDev) { return !!isDev && hud.devicesCentered(); },
  supSlot(bar, d, isDev) {
    if (!hud.devicesCentered()) return d;
    if (+d === 0 || !bar.__tkPass) bar.__tkPass = { other: 0, dev: 0 };
    const p = bar.__tkPass;
    return isDev ? (+bar.__tkS || 0) + p.dev++ : p.other++;
  },

  /** Called by the patched game code with an element's on-screen rectangle (canvas pixels). */
  _laid: {},
  laidOut(id, rect, getters) {
    try {
      const [gx, gy, gw, gh] = getters;
      hud._laid[id] = { x: rect[gx](), y: rect[gy](), w: rect[gw](), h: rect[gh](), at: performance.now() };
      adoptCanvasPin(id);
    } catch {}
  },

  /** Called by the patched game code when the UI scale changes. */
  onScale(s) {
    if (typeof s === 'number' && s > 0) {
      hud.scale = s;
      hud.scaleKnown = true;
    }
  },

  /**
   * Called by the patched game code each time it builds the battle HUD.
   * `fn` rebuilds it again with the same settings – the same thing the game
   * does itself when you switch the centered interface on/off mid-battle.
   */
  _rebuild: null,
  onHudCreate(fn) {
    if (!hud._rebuild) ipcRenderer.send('tk:log', 'battle HUD built by patched game script');
    hud._rebuild = fn;
    hud._hudCreatedAt = performance.now();
    for (const m of Object.values(hud._parts)) m.clear();
  },

  /** Only rebuild while a battle is actually on screen. */
  canRebuild() {
    return !!hud._rebuild && !!document.querySelector('.BattleHudComponentStyle-hudContainer');
  },

  /**
   * Rebuilds the HUD so radar/supply changes show now. As smooth as the game
   * allows: at most once per frame, and it only waits longer if a rebuild
   * turns out to be expensive (gap = 2x the last rebuild's cost, max 100 ms),
   * so it can't drag the frame rate down.
   */
  _lastRebuild: 0,
  _lastCost: 0,
  _queued: false,
  requestRebuild() {
    if (!hud.canRebuild()) return false;
    if (hud._queued) return true; // one is already coming and will read the newest values
    hud._queued = true;
    const run = () => requestAnimationFrame(() => {
      hud._queued = false;
      if (!hud.canRebuild()) return;
      const t0 = performance.now();
      hud._rebuildStart = t0;
      try {
        hud._rebuild();
      } catch (err) {
        console.warn('[hud] live rebuild failed, changes apply next battle', err);
        hud._rebuild = null;
      }
      hud._lastRebuild = performance.now();
      hud._lastCost = hud._lastRebuild - t0;
      if (hud._onRebuilt) requestAnimationFrame(() => hud._onRebuilt && hud._onRebuilt());
    });
    const gap = Math.min(100, hud._lastCost * 2);
    const wait = hud._lastRebuild + gap - performance.now();
    if (wait > 0) setTimeout(run, wait);
    else run();
    return true;
  },
};
window.__tkHud = hud;

// ======================================================== 5. CSS for HTML parts

let styleEl = null;
const TAB_TABLE = '[class*="BattleTabStatisticComponentStyle-"][class*="TableContainer"]';

/*
 * The game gives the Tab table's cells fixed widths, so hidden columns would
 * leave an empty strip on the right. While the table is open, the nickname
 * column takes over that room (the stats stay at the right edge as usual).
 * Measured, so it fits whatever widths the game uses. Always (also with nothing
 * hidden): the header cells get the widths of the row cells under them (the
 * game's own header sits 3-4 px off its numbers, 0.2.12).
 */
let tabFitEl = null;
let tabFitCss = '';
let tabFitKey = ''; // (the hidden columns the kept widths were measured for)
let tabFitSig = ''; // (hidden columns + the table's size at the last measuring: measured again only when it changes)
let tabKdWatch = null; // (MutationObserver: the K/D column right when Tab's rows appear)
let tabFitLoaded = false; // (the kept widths of the last page load read)
// (once: one measuring from the Tab watcher, without starting another timer chain)
let tabWasOpen = false;
function tabFitTick(once) {
  let css = '';
  try { tabKdTick(); } catch (err) { hud.warn('tab K/D', err); }
  const key = TAB_COLS.filter((c) => !c.client && settings.tabHide[c.id]).map((c) => c.id).join(',');
  const nick0 = document.querySelector('td.BattleTabStatisticComponentStyle-nicknameCell');
  const table0 = nick0 && nick0.closest('table');
  const tr0 = table0 && table0.getBoundingClientRect();
  // (the widths of the last page load, same hidden columns and window size: Tab's first opening after a start / F5
  // showed the game's widths until the first measuring, then jumped. 0.2.12)
  if (!tabFitLoaded) {
    tabFitLoaded = true;
    try {
      const k = JSON.parse(localStorage.getItem('tk-tabfit') || 'null');
      if (k && k.key === key && k.vw === innerWidth && k.vh === innerHeight && typeof k.css === 'string') { tabFitCss = k.css; tabFitKey = key; }
    } catch { /* (none kept) */ }
  }
  // (the cell counts too: the K/D cell arriving changes the widths to measure)
  const head0 = table0 && [...table0.rows].find((tr) => tr.querySelector('th'));
  const sig = tr0 && tr0.width > 20 ? `${key}|${Math.round(tr0.width)}|${Math.round(tr0.height > 0 ? 1 : 0)}|${head0 ? head0.cells.length : 0}|${nick0.parentElement.cells.length}` : '';
  if (sig && sig === tabFitSig && tabFitKey === key) {
    css = tabFitCss; // (nothing changed: the widths stand)
  } else {
    const nick = nick0;
    const table = table0;
    if (table) {
      // (measured on the game's own layout: with the client's widened nickname column still on, the game's rows squeezed
      // the other columns to the right instead of overflowing, so there seemed to be no room left and a wrong width stayed,
      // e.g. after changing the columns while Tab was closed. Taken off and put back in one go: never on screen. 0.2.4)
      if (sig && tabFitEl && tabFitEl.textContent) tabFitEl.textContent = '';
      const widen = (row) => {
        const r = row.getBoundingClientRect();
        const cells = [...row.cells].filter((c) => getComputedStyle(c).display !== 'none' && c.getBoundingClientRect().width > 0);
        if (r.width < 20 || cells.length < 2) return null;
        const first = cells[0].getBoundingClientRect();
        const last = cells[cells.length - 1].getBoundingClientRect();
        return Math.max(80, Math.round(first.width + (r.right - last.right)));
      };
      const head = [...table.rows].find((tr) => tr.querySelector('th'));
      const row = nick.closest('tr');
      const wTd = key ? widen(row) : null; // (the nickname column takes the hidden columns' room)
      const rule = (w) => `width:${w}px!important;min-width:${w}px!important;max-width:${w}px!important;flex:0 0 ${w}px!important;box-sizing:border-box!important`;
      if (wTd) css += `td.BattleTabStatisticComponentStyle-nicknameCell{${rule(wTd)}}\n`;
      // (the header's NICKNAME cell ends where the rows' next column starts: measured separately it came out 8 px wider
      // than the rows' (their cells have padding and an empty protection-module cell in between), so every header icon
      // sat ~3 px right of its numbers. The rest of both rows share the same room the same way. 0.2.12)
      let wTh = null;
      if (head && head.cells[0]) {
        if (!tabFitEl || !tabFitEl.isConnected) { tabFitEl = document.createElement('style'); tabFitEl.id = 'tk-tab-fit'; (document.head || document.documentElement).append(tabFitEl); }
        tabFitEl.textContent = css;
        const next = [...row.cells].find((c) => c !== nick && getComputedStyle(c).display !== 'none' && c.getBoundingClientRect().width > 0);
        if (next) wTh = Math.max(80, +(next.getBoundingClientRect().left - head.cells[0].getBoundingClientRect().left).toFixed(2));
      }
      if (!wTh && head && key) wTh = widen(head);
      if (wTh) css += `${TAB_TABLE} th:first-child{${rule(wTh)}}\n`;
      // (the other header cells as wide as the row cells under them: the rows' cells share the row's room and came out
      // 1 px wider each than the header's fixed ones, so the icons drifted further off towards the right. 0.2.12)
      if (head && wTh) {
        const shown = (c) => getComputedStyle(c).display !== 'none' && c.getBoundingClientRect().width > 0;
        const ths = [...head.cells].slice(1).filter(shown);
        const tds = [...row.cells].filter((c) => c !== nick && shown(c));
        if (ths.length === tds.length) {
          ths.forEach((th, i) => {
            const n = [...head.children].indexOf(th) + 1;
            css += `${TAB_TABLE} th:nth-child(${n}){${rule(+tds[i].getBoundingClientRect().width.toFixed(2))}}\n`;
          });
        }
      }
      if (wTd || wTh) {
        tabFitSig = sig; // (measured: stands until the columns or the table's size change)
        try { localStorage.setItem('tk-tabfit', JSON.stringify({ key, vw: innerWidth, vh: innerHeight, css })); } catch { /* (kept for this page only) */ }
      }
      if (!wTd && !wTh && tabFitKey === key) css = tabFitCss; // closed: keep the last widths for next time
    } else if (tabFitKey === key) css = tabFitCss; // (only for the same hidden columns: other columns, other room)
  }
  if (!tabFitEl || !tabFitEl.isConnected) { tabFitEl = document.createElement('style'); tabFitEl.id = 'tk-tab-fit'; (document.head || document.documentElement).append(tabFitEl); }
  // (always written back: the measuring above took it off)
  if (tabFitEl.textContent !== css) tabFitEl.textContent = css;
  tabFitCss = css;
  tabFitKey = key;
  if (!tabKdWatch && document.body) {
    // (the K/D column as soon as Tab opens or a row comes, not with the next tick: a game kills / deaths cell that is
    // the last of its row has no K/D cell yet; numbers changing in an open Tab are taken by the tick. Right in the
    // observer, before the page is drawn: after a frame's wait Tab was drawn once without it, and the columns, which
    // share the row's width, jumped narrower a frame later, 0.2.12)
    tabKdWatch = new MutationObserver(() => {
      // (Tab just opened: the column widths right here too, before the first frame (0.2.17, his find: the timer measured up
      // to 0.6 s later, the columns visibly moved into place the first time))
      const open = !!document.querySelector('td.BattleTabStatisticComponentStyle-nicknameCell');
      if (open && !tabWasOpen) { tabWasOpen = true; try { tabFitTick(true); } catch (err) { hud.warn('tab widths', err); } }
      else if (!open) tabWasOpen = false;
      // (disconnected players' rows greyed out in the same frame as Tab draws them)
      if (open && tabAway.map.size) { try { tabAwayRows(); } catch (err) { hud.warn('tab away rows', err); } }
      // (the end screen's GS numbers lined up here too, before the frame: on the 250 ms tick they snapped into place, 0.2.17)
      if (settings.endScreen !== false && document.querySelector('.BattleKillBoardComponentStyle-tableContainer td.BattleKillBoardComponentStyle-col2')) {
        try { gsAlign(); } catch (err) { hud.warn('end screen GS', err); }
      }
      if (settings.tabHide.kdr) return;
      if (document.querySelector('td.BattleTabStatisticComponentStyle-dlCell')
        && document.querySelector(`td.BattleTabStatisticComponentStyle-dlCell:last-child, ${TAB_TABLE} th:last-child:not([data-tk-kdr])`)) {
        try { tabKdTick(); } catch (err) { hud.warn('tab K/D', err); }
      }
    });
    tabKdWatch.observe(document.body, { childList: true, subtree: true });
  }
  if (once !== true) setTimeout(tabFitTick, document.querySelector('td.BattleTabStatisticComponentStyle-nicknameCell') ? 200 : 600);
}

/*
 * K/D column in Tab (setting tabHide.kdr off = shown): one cell after the game's kills / deaths cell (td.dlCell, text
 * "kills/deaths") in every row, its header "K/D" after the last header cell. The game's cell classes minus dlCell (its
 * hide rule and lookups stay the game's); the game styles a 7th column already (width, divider line). Header text in
 * the NICKNAME header's font. React leaves cells it doesn't know alone; a cell it adds later is put before ours again.
 */
function kdText(k, d) { return (d ? k / d : k).toFixed(2); }
function tabKdTick() {
  const mine = document.querySelectorAll('[data-tk-kdr]');
  if (settings.tabHide.kdr) { mine.forEach((el) => el.remove()); return; }
  const dls = document.querySelectorAll('td.BattleTabStatisticComponentStyle-dlCell');
  if (!dls.length) return;
  const tables = new Set();
  for (const dl of dls) {
    const tr = dl.parentElement;
    if (!tr) continue;
    tables.add(tr.closest('table'));
    let c = tr.querySelector(':scope > td[data-tk-kdr]');
    if (!c) { c = document.createElement('td'); c.setAttribute('data-tk-kdr', ''); c.append(document.createElement('span')); }
    const cls = dl.className.split(/\s+/).filter((x) => x && x !== 'BattleTabStatisticComponentStyle-dlCell').join(' ');
    if (c.className !== cls) c.className = cls;
    if (tr.lastElementChild !== c) tr.append(c);
    const src = dl.querySelector('span');
    const sp = c.firstChild;
    if (src && sp.className !== src.className) sp.className = src.className;
    const m = /(\d+)\s*\/\s*(\d+)/.exec(dl.textContent || '');
    const t = m ? kdText(+m[1], +m[2]) : '';
    if (sp.textContent !== t) sp.textContent = t;
  }
  for (const table of tables) {
    const head = table && [...table.rows].find((tr) => tr.querySelector('th'));
    if (!head) continue;
    let th = head.querySelector(':scope > th[data-tk-kdr]');
    if (!th) {
      const last = [...head.cells].filter((x) => !x.hasAttribute('data-tk-kdr')).pop();
      const first = head.cells[0];
      if (!last || !first) continue;
      th = last.cloneNode(false);
      th.removeAttribute('id');
      th.setAttribute('data-tk-kdr', '');
      const label = document.createElement('span');
      label.textContent = 'K/D';
      // (the NICKNAME header's text look: font, colour, spacing)
      const txt = [first, ...first.querySelectorAll('*')].find((x) => [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) || first;
      const cs = getComputedStyle(txt);
      label.style.cssText = `font-family:${cs.fontFamily};font-size:${cs.fontSize};font-weight:${cs.fontWeight};color:${cs.color};letter-spacing:${cs.letterSpacing};text-transform:${cs.textTransform}`;
      th.style.textAlign = 'center';
      th.append(label);
    }
    if (head.lastElementChild !== th) head.append(th);
  }
}

/**
 * Shift/size of an HTML element for the current window (null = untouched).
 * Pinned elements keep their distance to their pinned screen point, scaled
 * with the page's rem (the game's HTML HUD shrinks with narrow windows):
 *   shift = (pin - anchor) * window + (shift0 + (anchor - pin) * window0) / rem0 * rem
 * css: the same as CSS calc(), so it follows the window without any script.
 */
const htmlTrim = {}; // id -> { x, y, size }: measured correction for the current window size
const sizeKey = () => innerWidth + 'x' + innerHeight;

function htmlLayout(id) {
  const l0 = prof().layout[id];
  if (!l0) return null;
  // (numbers only: these go into the page's stylesheet, and layouts come in shared codes: a text there could add CSS of
  // its own, 0.1.235)
  const l = {};
  for (const [k, v] of Object.entries(l0)) l[k] = typeof v === 'number' ? (Number.isFinite(v) ? v : 0) : typeof v === 'boolean' ? v : undefined;
  const s = l.s > 0 && l.s < 20 ? l.s : 1;
  if (l.home) return { dx: 0, dy: 0, s, css: '0px 0px' }; // at its own place (flag timers: beside the score)
  if (!l.W) {
    const dx = l.dx || 0;
    const dy = l.dy || 0;
    return { dx, dy, s, css: `${dx}px ${dy}px` };
  }
  const R0 = l.R0 || remPx();
  const fx = (l.px ?? 0) - (l.ax ?? 0);
  const fy = (l.py ?? 0) - (l.ay ?? 0);
  const ox = ((l.dx || 0) - fx * l.W) / R0;
  const oy = ((l.dy || 0) - fy * l.H) / R0;
  const r = remPx();
  const n4 = (v) => Math.round(v * 10000) / 10000;
  const t = htmlTrim[id] && htmlTrim[id].size === sizeKey() ? htmlTrim[id] : { x: 0, y: 0 };
  return {
    dx: fx * innerWidth + ox * r + t.x,
    dy: fy * innerHeight + oy * r + t.y,
    s,
    css: `calc(${n4(fx * 100)}vw + ${n4(ox)}rem + ${n4(t.x)}px) calc(${n4(fy * 100)}vh + ${n4(oy)}rem + ${n4(t.y)}px)`,
  };
}

/*
 * The game's own layout doesn't always shrink exactly in proportion (line
 * heights, rounding). After a window change, measure where each moved HTML
 * part really is and trim the difference (once per window size; moving is
 * exact, so one step is enough). Parts that aren't on screen keep the
 * formula until they show up.
 */
function trimHtml() {
  if (!settings.custom) return;
  const key = sizeKey();
  let changed = false;
  for (const el of ELEMENTS) {
    if (el.canvas || el.follows || el.parent || prof().hidden[el.id]) continue;
    const l = prof().layout[el.id];
    if (!l || !l.W || l.rx0 === undefined) continue;
    const t = htmlTrim[el.id] && htmlTrim[el.id].size === key ? htmlTrim[el.id] : null;
    if (t && t.done) continue;
    if (innerWidth === l.W && innerHeight === l.H) { htmlTrim[el.id] = { x: 0, y: 0, size: key, done: true }; if (t && (t.x || t.y)) changed = true; continue; }
    const node = document.querySelector(el.sel);
    if (!node) continue;
    const r = node.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const k = remPx() / (l.R0 || remPx());
    const wantX = l.px * innerWidth + k * (l.rx0 - l.px * l.W);
    const wantY = l.py * innerHeight + k * (l.ry0 - l.py * l.H);
    if (l.ref !== 'a') {
      // pinned by 0.1.13: its reference point was measured on the pinned side; move it to the anchored corner
      const f = l.s || 1;
      l.rx0 = Math.round((l.rx0 + (l.ax - l.px) * (l.w0 || 0) * f) * 10) / 10;
      l.ry0 = Math.round((l.ry0 + (l.ay - l.py) * (l.h0 || 0) * f) * 10) / 10;
      l.ref = 'a';
      save();
    }
    const gotX = r.left + l.ax * r.width;
    const gotY = r.top + l.ay * r.height;
    const base = t || { x: 0, y: 0 };
    htmlTrim[el.id] = { x: base.x + wantX - gotX, y: base.y + wantY - gotY, size: key, done: true };
    changed = true;
  }
  if (changed) applyCss();
}

/*
 * HTML parts are placed by the game's CSS relative to some corner (chat:
 * bottom left). We remember that corner (ax/ay) and where you put the part
 * (px/py); when the window changes size, the difference is made up.
 */
function pinHtml(id) {
  const el = byId[id];
  const l = cur().layout[id];
  if (!el || el.canvas || el.follows || el.parent || !l || l.home) return;
  const node = document.querySelector(el.sel);
  if (!node) return;
  const r = node.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  Object.assign(l, {
    W: innerWidth, H: innerHeight,
    px: pinOf(cx, innerWidth), py: pinOf(cy, innerHeight),
    ax: pinOf(cx - (l.dx || 0), innerWidth), ay: pinOf(cy - (l.dy || 0), innerHeight), // where the game would have it
    w0: node.offsetWidth, h0: node.offsetHeight, R0: remPx(),
  });
  // Reference point on the element: the corner the game anchors it by (chat box:
  // bottom left). That corner stays put when the element grows or shrinks
  // (chat box open/closed, longer text), so measuring there is reliable.
  l.rx0 = Math.round((r.left + l.ax * r.width) * 10) / 10;
  l.ry0 = Math.round((r.top + l.ay * r.height) * 10) / 10;
  l.ref = 'a';
  delete htmlTrim[id];
  delete l.fol;
  pinFollowers(id, l);
}

/** Elements placed with an older version get pinned the first time they're on screen. */
function adoptHtmlPins() {
  if (!settings.custom) return;
  let changed = false;
  for (const el of ELEMENTS) {
    const l = cur().layout[el.id];
    if (el.canvas || el.follows || el.parent || !l || l.home || !(l.dx || l.dy || (l.s && l.s !== 1))) continue;
    if (l.W && l.rx0 !== undefined) continue;
    if (l.W) {
      // pinned by 0.1.11/0.1.12: take its current spot as the new reference
      const node = document.querySelector(el.sel);
      const r = node && node.getBoundingClientRect();
      if (!r || r.width < 2 || r.height < 2) continue;
      const eff = htmlLayout(el.id);
      l.dx = Math.round(eff.dx);
      l.dy = Math.round(eff.dy);
      delete l.W;
    }
    pinHtml(el.id);
    if (l.W) changed = true;
  }
  if (changed) save();
}

function cssText() {
  let css = '';
  for (const el of ELEMENTS) {
    if (el.canvas) continue;
    if (prof().hidden[el.id]) css += `${el.sel}{visibility:hidden!important}\n`;
    // (the whole HUD hidden with its key: the chat still shows while you type in it. By opacity, not visibility: a hidden
    // input can't take the focus, so opening the chat did nothing (it stayed hidden, and after the key brought the HUD
    // back the chat was open without its input: no typing; 0.2.10)
    else if (hud._allHidden) css += el.id === 'chat' ? `${el.sel}:not(:focus-within){opacity:0!important;pointer-events:none!important}\n`
      : el.id === 'chatLogBtn' ? '' : `${el.sel}{visibility:hidden!important}\n`;
    const l = htmlLayout(el.id);
    if (l && (l.dx || l.dy || (l.s && l.s !== 1))) {
      // `translate`/`scale` combine with the game's own `transform` instead of replacing it.
      css += `${el.sel}{translate:${l.css}!important;scale:${l.s}!important}\n`;
    }
  }
  // the end screen (patch endChat: the battle's HUD under the results, only its chat showing): your player
  // info and FPS & ping show too, as set up here (not if you hid them)
  if (settings.endScreen !== false && !hud._allHidden) {
    const B ='html:not([data-tk-endsolid]) .BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer';
    const show = [];
    if (!prof().hidden.playerInfo) show.push('.UserInfoContainerStyle-userTitleContainer');
    if (!prof().hidden.fps) show.push('.BattleHudFpsComponentStyle-container');
    if (show.length) css += `${show.map((x) => `${B} ${x}, ${B} ${x} *`).join(', ')}{visibility:visible!important}\n`;
  }
  // (greyed, the game's control can't be used; the row itself takes the click: its i shows why, 0.2.19, his wish)
  css += '[data-tk-locked]{cursor:default}'
    + '[data-tk-locked]>:not([data-tk-lockinf]){opacity:.4!important;filter:grayscale(1)!important}'
    + '[data-tk-locked] :not([data-tk-lockinf]){pointer-events:none!important}\n'
    + '[data-tk-lockinf]{position:absolute;z-index:3;display:grid;place-items:center;width:1.05em;height:1.05em;border-radius:50%;box-sizing:border-box;'
    + 'border:1px solid rgba(191,213,255,.45);color:rgba(191,213,255,.85);font:italic 700 .72em/1 Georgia,serif;cursor:default;translate:0 -50%}'
    + '[data-tk-lockinf]:hover,[data-tk-lockinf].show{color:#fff;border-color:#fff;background:rgba(255,255,255,.08)}'
    + '[data-tk-lockinf]::after{content:attr(data-tip);position:absolute;left:50%;bottom:calc(100% + .6em);translate:-50% 3px;width:max-content;max-width:22em;'
    + 'white-space:normal;padding:.5em .75em;border-radius:.35em;font:normal 1.15em/1.35 RubikRegular,sans-serif;color:#fff;text-align:left;background:#0d1114;'
    + 'border:1px solid rgba(191,213,255,.3);box-shadow:0 .3em 1em rgba(0,0,0,.5);opacity:0;pointer-events:none;transition:opacity .12s ease,translate .12s ease}'
    + '[data-tk-lockinf]:hover::after,[data-tk-lockinf].show::after{opacity:1;translate:-50% 0}\n';
  // room for the copy buttons inside the chat log, left of each message
  if (settings.copyButtons !== false) css += '.ChatComponentStyle-messageRow{margin-left:26px!important}\n';
  // Tab statistics without the turret/hull alteration columns: the row cells
  // by their own names, the header cells by position (it's a real table:
  // nickname, GS, turret alteration, hull alteration, score, K/D)
  // the bar of protection modules under the Tab tables ("×2" per module) keeps its room when there are none (e.g.
  // Railgun Masters): an empty strip at the bottom. It is the block right after the tables' scroll box.
  css += '.BattleTabStatisticComponentStyle-commonBlockScroll + div:empty{display:none!important}\n';
  css += 'html[data-tk-orbit],html[data-tk-orbit] *{cursor:grabbing!important}\n'; // (end screen: turning the camera)
  // the whole HUD hidden (its key) on the end screen: the results box (the game's table container), the client's
  // strip / stats / scroll bar / Reset camera and the ESC / SPACE buttons go too: only the battlefield (opacity too:
  // a child set visible would show through visibility alone). Space / Esc still work.
  if (hud._allHidden) {
    // (the battle messages wherever their box sits, also outside the HUD container; their rows set no visibility of
    // their own, but opacity too to be sure)
    css += '.BattleMessagesComponentStyle-container,.BattleMessagesComponentStyle-container *{visibility:hidden!important;opacity:0!important}\n';
    css += ':is([class*="BattleKillBoardComponentStyle-"],[class*="BattleResultNavigationComponentStyle-"],'
      + '[data-tk-mystats],[data-tk-endbar],[data-tk-endscroll],[data-tk-camreset]){visibility:hidden!important;opacity:0!important}\n';
  }
  const off = TAB_COLS.filter((c) => !c.client && settings.tabHide[c.id]);
  if (off.length) {
    const sel = [];
    for (const c of off) {
      for (const cell of c.cells) sel.push(`.BattleTabStatisticComponentStyle-${cell}`);
      sel.push(`${TAB_TABLE} th:nth-child(${c.n})`);
    }
    css += `${sel.join(',')}{display:none!important}\n`;
  }
  return css;
}

function applyCss() {
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'tk-hud-css';
  }
  if (!styleEl.isConnected && document.head) document.head.appendChild(styleEl);
  // (only when it differs: new style text makes the page restyle everything)
  const css = cssText();
  if (styleEl.textContent !== css) styleEl.textContent = css;
}

// ============================================================= 6. radar geometry

/*
 * The battle's HUD space and how it maps to the window. The game lays its HUD out in the canvas's FULL size (its CSS
 * size x the screen's pixel ratio) and only draws it smaller when the "image resolution" setting renders the canvas
 * below that (canvas = resolution x CSS size x ratio, stretched to the window). Its pixel size was used here before:
 * at the lowest resolution (half size) every client part on the HUD came out twice too big and too far right (the
 * flag blink, its return timer off screen; 0.2.5, found with a logged measurement). At full resolution both are equal.
 */
/** view() kept for a frame (8 ms): the game's per-frame hooks (both flags' score boxes) share one measuring. */
let viewAt = -1, viewVal = null;
function viewNow() {
  const t = performance.now();
  if (t - viewAt < 8) return viewVal;
  viewAt = t;
  viewVal = view();
  return viewVal;
}
function view() {
  const c = document.querySelector('.BattleComponentStyle-canvasContainer canvas');
  if (!c || !c.width || !c.height) return null;
  const r = c.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round((c.clientWidth || r.width) * dpr) || c.width;
  const H = Math.round((c.clientHeight || r.height) * dpr) || c.height;
  return { W, H, ox: r.left, oy: r.top, kx: r.width / W, ky: r.height / H };
}

function radarValues(mode) {
  const v = settings.custom && mode === baseOf() && cur().radar;
  return { ...RADAR_DEFAULTS[mode], ...(v ? (v.qx !== undefined ? v : radarPinned(mode, v)) : {}) };
}

/** Live shift of the radar (canvas px) from its pinned anchor. */
function radarShift() {
  const v = settings.custom && cur().radar;
  if (!v || v.qx === undefined) return { x: 0, y: 0 };
  return canvasShift(v, hud._pivot.radar);
}

/** Radar moved with an older version (or before its anchor was known): pin it to the current screen. */
function adoptRadarPin() {
  if (!settings.custom || !hud.mode || hud.mode !== baseOf()) return;
  const v = cur().radar;
  const piv = hud._pivot.radar;
  if (!v || v.qx !== undefined || !piv || !hud.scaleKnown) return;
  const now = radarPinned(hud.mode, v); // where it is on this screen
  const cv = { W: piv.W, H: piv.H, ox: 0, oy: 0, kx: 1, ky: 1 };
  const r = radarToScreen(hud.mode, now, cv);
  cur().radar = { x: now.x, y: now.y, size: now.size, W: piv.W, H: piv.H, qx: round2(piv.x), qy: round2(piv.y), S0: piv.S,
    px: v.px ?? pinOf(r.left + r.width / 2, piv.W), py: v.py ?? pinOf(r.top + r.height / 2, piv.H) };
  save();
}

/** Radar values for the current window size (keeps its spot when the window changes). */
function radarPinned(mode, v) {
  const vw = view();
  if (!vw || !hud.scaleKnown) return v;
  const cv = { W: vw.W, H: vw.H, ox: 0, oy: 0, kx: 1, ky: 1 }; // canvas pixels
  if (!v.W) {
    // placed with an older version: remember the current window as its reference
    const r = radarToScreen(mode, v, cv);
    Object.assign(v, { W: cv.W, H: cv.H, left: r.left, top: r.top, px: pinOf(r.left + r.width / 2, cv.W), py: pinOf(r.top + r.height / 2, cv.H) });
    save();
    return v;
  }
  if (v.W === cv.W && v.H === cv.H) return v;
  const size = v.size * hud.scale;
  const rect = { left: v.left + v.px * (cv.W - v.W), top: v.top + v.py * (cv.H - v.H), width: size, height: size };
  return { ...v, ...screenToRadar(mode, rect, cv), size: v.size };
}

/**
 * Game units -> window rectangle. Mirrors the game's own layout math:
 *  centered: anchor bottom-center, scaled around that anchor
 *  normal:   anchor top-left, inside a 16:9 safe area
 */
function radarToScreen(mode, v, vw) {
  const s = hud.scale;
  const { W, H } = vw;
  const size = v.size * s;
  let left;
  let top;
  if (mode === 'centered') {
    left = 0.5 * W + s * (v.x - 0.5 * v.size);
    top = H + s * (v.y - v.size);
  } else {
    const safe = (W - H * Math.min(W / H, 16 / 9)) / 2;
    left = safe + s * v.x;
    top = s * v.y;
  }
  return { left: vw.ox + left * vw.kx, top: vw.oy + top * vw.ky, width: size * vw.kx, height: size * vw.ky };
}

/** Window rectangle -> game units (inverse of radarToScreen). */
function screenToRadar(mode, rect, vw) {
  const s = hud.scale;
  const { W, H } = vw;
  const left = (rect.left - vw.ox) / vw.kx;
  const top = (rect.top - vw.oy) / vw.ky;
  const size = rect.width / vw.kx / s;
  const round = (n) => Math.round(n * 10) / 10;
  if (mode === 'centered') {
    return { x: round((left - 0.5 * W) / s + 0.5 * size), y: round((top - H) / s + size), size: round(size) };
  }
  const safe = (W - H * Math.min(W / H, 16 / 9)) / 2;
  return { x: round((left - safe) / s), y: round(top / s), size: round(size) };
}

// ================================================= measured canvas elements
// (team score, battle fund): we don't predict where they end up – the game
// reports their real rectangle each time it lays them out.

/** Union of the recently drawn parts of a multi-part element. */
function unionRect(id) {
  const parts = hud._parts[id];
  if (!parts) return;
  const now = performance.now();
  let latest = 0;
  for (const [node, r] of parts) {
    if (now - r.at > 2000) parts.delete(node);
    else latest = Math.max(latest, r.at);
  }
  let u = null;
  let at = 0;
  for (const r of parts.values()) {
    // only what was drawn in the latest frame (old copies from before a rebuild would stretch the box)
    if (latest - r.at > 40 || r.w < 1 || r.h < 1 || r.y > 50000) continue;
    u = u ? { x0: Math.min(u.x0, r.x), y0: Math.min(u.y0, r.y), x1: Math.max(u.x1, r.x + r.w), y1: Math.max(u.y1, r.y + r.h) }
      : { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
    at = Math.max(at, r.at);
  }
  if (u) hud._laid[id] = { x: u.x0, y: u.y0, w: u.x1 - u.x0, h: u.y1 - u.y0, at };
}

/** Window rectangle of a measured element, or null if not on screen. */
function measuredRect(id, freshOnly) {
  if (byId[id] && byId[id].union) unionRect(id);
  const e = hud._laid[id];
  const vw = view();
  if (!e || !vw || prof().hidden[id]) return null;
  if (e.at < (hud._hudCreatedAt || 0)) return null;                 // from an earlier battle/HUD
  if (freshOnly && e.at < (hud._rebuildStart || 0)) return null;    // not laid out since the last rebuild yet
  if (![e.x, e.y, e.w, e.h].every(Number.isFinite) || e.w < 2 || e.h < 2) return null;
  if (e.y > vw.H * 1.5 || e.y < -vw.H) return null;                 // parked off-screen
  return { left: vw.ox + e.x * vw.kx, top: vw.oy + e.y * vw.ky, width: e.w * vw.kx, height: e.h * vw.ky };
}

const round2 = (n) => Math.round(n * 100) / 100;

/*
 * Score and fund are shifted in screen (canvas) pixels after the game places
 * them, so moving is exact: 10 px of mouse = 10 px on screen, no guessing.
 * Stored as layout[id] = { tx, ty, s } (s = size factor, score only).
 */
function setCanvasLayout(id, l, rect) {
  const { dx, dy, W, H, qx, qy, px, py, S0, ...rest } = l; // (other elements use dx/dy; these don't)
  const out = { ...rest, tx: round2(l.tx || 0), ty: round2(l.ty || 0) };
  if (id === 'fund' || id === 'killFeed') delete out.s;
  const piv = hud._pivot[id];
  const vw = view();
  if (piv && piv.W && rect && vw) {
    const cx = (rect.left + rect.width / 2 - vw.ox) / vw.kx;
    const cy = (rect.top + rect.height / 2 - vw.oy) / vw.ky;
    Object.assign(out, { W: piv.W, H: piv.H, qx: round2(piv.x), qy: round2(piv.y), S0: piv.S, px: pinOf(cx, piv.W), py: pinOf(cy, piv.H) });
  }
  cur().layout[id] = out;
  if (!byId[id].live) hud.requestRebuild(); // live elements follow every frame by themselves
}

/** Score/fund placed with an older version: remember the current screen as its reference. */
function adoptCanvasPin(id) {
  if (!settings.custom || prof().hidden[id]) return;
  const l = prof().layout[id];
  const piv = hud._pivot[id];
  const e = hud._laid[id];
  if (!l || l.W || !(l.tx || l.ty) || !piv || !piv.W || !e) return;
  Object.assign(l, { W: piv.W, H: piv.H, qx: round2(piv.x), qy: round2(piv.y), S0: piv.S, px: pinOf(e.x + e.w / 2, piv.W), py: pinOf(e.y + e.h / 2, piv.H) });
  save();
}

/** Current (pinned) layout of score/fund, as if it had been set at this screen size. */
function canvasLayoutNow(id) {
  const l = { tx: 0, ty: 0, s: 1, ...(cur().layout[id] || {}) };
  const sh = canvasShift(l, hud._pivot[id]);
  return { ...l, tx: sh.x, ty: sh.y };
}

// ======================================================= 7. UI: menu + editor

const SNAP = 10;        // px distance at which elements snap to the center lines
const MIN_SCALE = 0.3;
const MAX_SCALE = 4;

const UI_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: system-ui, "Segoe UI", sans-serif; }
  .panel {
    --accent: #2ea8ff; --accent2: #1c7fd0; --line: rgba(140, 200, 240, .12); --muted: #86a6b9; --text: #dcebf4;
    position: fixed; top: 64px; left: 50%; transform: translateX(-50%);
    width: 372px; max-height: calc(100vh - 16px); display: flex; flex-direction: column;
    pointer-events: auto; color: var(--text); font-size: 13px; line-height: 1.35;
    background: linear-gradient(180deg, rgba(20, 38, 54, .94), rgba(9, 19, 29, .96));
    backdrop-filter: blur(14px) saturate(140%);
    border: 1px solid rgba(120, 190, 240, .2); border-radius: 14px;
    box-shadow: 0 18px 50px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.06);
    overflow: hidden; animation: pop .14s ease-out;
  }
  .panel.again { animation: none; }
  @keyframes pop { from { opacity: 0; translate: 0 -6px; } to { opacity: 1; translate: 0 0; } }
  .panel.dragging { box-shadow: 0 24px 60px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,255,255,.06); }

  /* header = drag handle */
  .panel h1 {
    margin: 0; padding: 12px 14px 12px 10px; display: flex; align-items: center; gap: 8px;
    font-size: 15px; font-weight: 700; color: #fff; letter-spacing: .01em;
    cursor: grab; user-select: none; border-bottom: 1px solid var(--line);
    background: linear-gradient(180deg, rgba(255,255,255,.05), rgba(255,255,255,0));
  }
  .panel.dragging h1 { cursor: grabbing; }
  .panel h1 .grip { color: #5f8299; font-size: 17px; line-height: 1; padding: 0 2px; transition: color .15s; }
  .panel h1:hover .grip { color: #a9cbe0; }
  .panel h1 .logo {
    display: grid; place-items: center; width: 24px; height: 24px; border-radius: 7px;
    background: linear-gradient(135deg, var(--accent), #6a5cff); box-shadow: 0 2px 10px rgba(46,168,255,.35);
  }
  .panel h1 .logo svg { width: 14px; height: 14px; stroke: #fff; fill: none; stroke-width: 2.2; }
  .panel h1 .ver { font-size: 11px; font-weight: 600; color: #8fb6cc; background: rgba(255,255,255,.06); padding: 2px 7px; border-radius: 99px; }
  .panel h1 .spacer { flex: 1; }
  .panel h1 .name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .panel h1 .back { margin-left: -4px; }
  .panel h1 .back svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }

  /* overview: one tile per page */
  .tile { display: flex; align-items: center; justify-content: flex-start; gap: 12px; width: 100%; margin: 0 0 10px; padding: 12px; text-align: left;
    border-radius: 11px; background: rgba(255,255,255,.035); border: 1px solid var(--line); box-shadow: none; }
  .tile:hover { background: rgba(46,168,255,.10); border-color: rgba(46,168,255,.35); }
  .tile .tico { flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 9px; background: rgba(46,168,255,.14); }
  .tile .tico svg { width: 19px; height: 19px; stroke: var(--accent); stroke-width: 2; }
  .tile .tt { flex: 1; min-width: 0; }
  .tile .tt b { display: block; font-size: 13.5px; color: #fff; font-weight: 650; }
  .tile .tt small { display: block; color: var(--muted); font-size: 11.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tile .tarrow svg { width: 16px; height: 16px; stroke: #8fb2c6; stroke-width: 2.4; }
  .page-home .body { padding-bottom: 12px; } /* (as much as above the tiles) */
  /* (no footer: the body keeps the panel's bottom spacing itself) */
  .panel.nofoot .body { padding-bottom: 14px; }
  /* the home page: a grid of areas, two per row */
  .tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; } /* (minmax 0: a long summary can't widen its column) */
  .tiles .tile { margin: 0; padding: 10px 8px 10px 10px; gap: 9px; }
  .tiles .tile .tico { width: 30px; height: 30px; border-radius: 8px; }
  .tiles .tile .tico svg { width: 16px; height: 16px; }
  .tiles .tile .tt b { font-size: 12.5px; line-height: 1.2; overflow-wrap: anywhere; } /* (long titles wrap: "Players & accounts" was cut) */
  .tiles .tile .tt small { font-size: 11px; }
  .tiles .tile .tarrow svg { width: 13px; height: 13px; }
  .tile.warn .tt small { color: #ffcf70; }
  .areacard { margin-top: 0; }
  .areanote { padding: 10px 12px; color: var(--muted); font-size: 11.5px; line-height: 1.45; border-top: 1px solid var(--line); }
  .areanote:first-child { border-top: 0; }
  .panel:not(.page-home):not(.page-hud) .sec:first-child, .page-home .tile:first-child { margin-top: 0; }
  kbd { font: 600 10.5px system-ui, sans-serif; color: #a9c6d8; background: rgba(255,255,255,.06); border: 1px solid rgba(160,210,240,.2); border-bottom-width: 2px; border-radius: 5px; padding: 1px 6px; }
  .x { flex: none; width: 26px; height: 26px; padding: 0; display: grid; place-items: center; border-radius: 7px; background: transparent; border: 0; color: #8fb2c6; font-size: 17px; cursor: pointer; }
  .x:hover { background: rgba(255,255,255,.08); color: #fff; }

  /* (bottom as much as the sides, 0.2.17, his find: it was 4 px over the footer; a last child's own bottom margin doesn't add to it) */
  .body { padding: 12px 14px 14px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #2b4a5e transparent; }
  .body > :last-child { margin-bottom: 0; }

  /* master switch card */
  .master {
    display: flex; align-items: center; gap: 12px; padding: 11px 12px; border-radius: 11px; cursor: pointer; user-select: none;
    background: rgba(255,255,255,.035); border: 1px solid var(--line);
  }
  .master.on { background: linear-gradient(135deg, rgba(46,168,255,.16), rgba(106,92,255,.08)); border-color: rgba(46,168,255,.35); }
  .master .t { flex: 1; }
  .master .t b { display: block; font-size: 13.5px; color: #fff; font-weight: 650; }
  .master .t small { color: var(--muted); font-size: 11.5px; }
  .master .t small.lock { display: block; margin-top: 3px; font-size: 10.5px; opacity: .8; }
  .pwrap { margin-bottom: 4px; }
  .switch { appearance: none; width: 40px; height: 23px; margin: 0; border-radius: 12px; background: #34495a; position: relative; cursor: pointer; transition: background .18s; flex: none; }
  .switch::after { content: ''; position: absolute; left: 3px; top: 3px; width: 17px; height: 17px; border-radius: 50%; background: #dfeaf1; transition: left .18s; box-shadow: 0 1px 3px rgba(0,0,0,.4); }
  .switch:checked { background: var(--accent); }
  .switch:checked::after { left: 20px; background: #fff; }

  .segs { position: relative; display: flex; margin: 10px 0 4px; padding: 3px; border-radius: 10px; background: rgba(0,0,0,.28); border: 1px solid var(--line); }
  .segs .pill { position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc(50% - 3px); border-radius: 7px; background: linear-gradient(180deg, #2a9cf0, #1a78c4); box-shadow: 0 2px 8px rgba(30,140,220,.35); transition: transform .18s ease; }
  .segs.right .pill { transform: translateX(100%); }
  .segs .seg { position: relative; flex: 1; border: 0; background: transparent; padding: 6px; font-weight: 650; color: #9fbdd0; border-radius: 7px; }
  .segs .seg:hover { background: transparent; color: #fff; }
  .segs .seg.active { color: #fff; }
  .hint2 { font-size: 11.5px; color: var(--muted); margin: 4px 2px 0; }

  /* sections (click the title to fold) */
  .sec { margin-top: 12px; }
  .panel h2 { cursor: pointer; user-select: none; padding: 3px 4px; margin: 0 -2px 4px; border-radius: 6px; transition: background .12s; }
  .panel h2:hover { background: rgba(255,255,255,.05); }
  .panel h2 .spacer { flex: 1; }
  .secchev { display: grid; place-items: center; color: #8fb2c6; }
  .secchev svg { width: 14px; height: 14px; stroke: currentColor !important; fill: none; stroke-width: 2.4; transition: transform .18s; }
  .sec.collapsed .secchev svg { transform: rotate(-90deg); }
  .seckids { display: grid; grid-template-rows: 1fr; transition: grid-template-rows .18s ease; }
  .sec.collapsed .seckids { grid-template-rows: 0fr; }
  .seckids > div { overflow: hidden; }
  .sec.off .panel h2, .sec.off h2 { pointer-events: auto; }

  /* presets */
  .presets { margin: 10px 0 4px; }
  .pbar { display: flex; gap: 6px; }
  .ppick { flex: 1; justify-content: flex-start; gap: 8px; padding: 7px 10px; min-width: 0; background: rgba(0,0,0,.28); border: 1px solid var(--line); }
  .ppick:hover, .ppick.open { background: rgba(255,255,255,.07); border-color: rgba(46,168,255,.45); }
  .ppick .pname { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #fff; }
  .pcaret { display: grid; place-items: center; color: #8fb2c6; }
  .ppick.open .pcaret svg { transform: rotate(180deg); }
  .pcaret svg { transition: transform .18s; }
  .pbadge { flex: none; font-size: 10px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; padding: 2px 6px; border-radius: 99px; }
  .pbadge.normal { color: #b9e4ff; background: rgba(46,168,255,.16); }
  .pbadge.centered { color: #d8ccff; background: rgba(140,110,255,.2); }
  .picon { flex: none; width: 34px; padding: 0; background: rgba(0,0,0,.28); border: 1px solid var(--line); }
  .picon.disabled { opacity: .35; cursor: default; }
  .presets { position: relative; }
  .plist { position: absolute; z-index: 20; top: 40px; left: 0; right: 0; padding: 4px; border-radius: 10px;
    background: linear-gradient(180deg, rgba(22, 42, 60, .99), rgba(12, 24, 36, .99)); border: 1px solid rgba(46,168,255,.35);
    box-shadow: 0 14px 34px rgba(0,0,0,.6); display: flex; flex-direction: column; gap: 2px; max-height: 240px; overflow-y: auto;
    opacity: 0; translate: 0 -4px; pointer-events: none; visibility: hidden; transition: opacity .12s, translate .12s, visibility 0s .12s; }
  .plist.open { opacity: 1; translate: 0 0; pointer-events: auto; visibility: visible; transition: opacity .12s, translate .12s; }
  .pitem { justify-content: flex-start; gap: 8px; padding: 7px 9px; border: 0; background: transparent; font-weight: 600; }
  .pitem .pname { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pitem:hover { background: rgba(255,255,255,.07); }
  .pitem.active { background: rgba(46,168,255,.16); color: #fff; }
  .pwheel { flex: none; display: grid; place-items: center; width: 24px; height: 24px; margin: -3px -4px -3px 0; border-radius: 6px; color: rgba(255,255,255,.28); }
  .pwheel svg { width: 15px; height: 15px; stroke: currentColor; stroke-width: 2; fill: none; }
  .pwheel:hover { color: rgba(255,255,255,.75); background: rgba(255,255,255,.08); }
  .pwheel.on { color: #76ff33; }
  .phint { margin: 6px 2px 0; font-size: 11px; color: var(--muted); line-height: 1.35; }
  /* (0.2.5: solid fills: the current HUD's segment was see-through and the wheel washed out over the battle) */
  .tk-wheel { position: fixed; inset: 0; z-index: 2000004; pointer-events: auto; cursor: default; background: rgba(0,0,0,.5);
    font-family: RubikRegular, system-ui, sans-serif; color: #fff; animation: tkWheelIn .12s ease-out; }
  @keyframes tkWheelIn { from { opacity: 0; transform: scale(.96); } }
  .tk-wheel .ring { position: absolute; left: 50%; top: 50%; width: 380px; height: 380px; translate: -50% -50%; overflow: visible;
    filter: drop-shadow(0 6px 22px rgba(0,0,0,.7)); }
  .tk-wheel .ring path { fill: rgb(12,30,42); stroke: rgba(191,213,255,.35); stroke-width: 1.5; transition: fill .08s; }
  .tk-wheel .ring path.cur { fill: rgb(22,64,98); stroke: rgb(46,168,255); }
  .tk-wheel .ring path.hov { fill: rgb(52,112,24); stroke: #76ff33; stroke-width: 3; }
  .tk-wheel .lab { position: absolute; translate: -50% -50%; display: flex; flex-direction: column; align-items: center; gap: 5px; max-width: 120px;
    text-align: center; pointer-events: none; text-shadow: 0 1px 3px rgba(0,0,0,.9); }
  .tk-wheel .lab b { font-size: 15px; font-weight: 700; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tk-wheel .lab.cur b { color: #a9dcff; }
  .tk-wheel .lab.hov b { color: #fff; }
  .tk-wheel .centre { position: absolute; left: 50%; top: 50%; translate: -50% -50%; width: 126px; height: 126px; border-radius: 50%; display: flex;
    flex-direction: column; align-items: center; justify-content: center; gap: 3px; text-align: center; pointer-events: none;
    background: rgb(8,20,28); border: 1.5px solid rgba(191,213,255,.35); }
  .tk-wheel .centre small { font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: rgba(191,213,255,.85); }
  .tk-wheel .centre b { font-size: 15px; max-width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tk-wheel .centre i { font-style: normal; font-size: 10px; color: rgba(191,213,255,.6); margin-top: 2px; }
  .pform { margin-top: 6px; padding: 10px; border-radius: 10px; background: rgba(0,0,0,.3); border: 1px solid rgba(46,168,255,.3); display: flex; flex-direction: column; gap: 8px; }
  .pform.float { position: absolute; z-index: 20; top: 40px; left: 0; right: 0; margin: 0;
    background: linear-gradient(180deg, rgba(22, 42, 60, .99), rgba(12, 24, 36, .99)); border-color: rgba(46,168,255,.4);
    box-shadow: 0 14px 34px rgba(0,0,0,.6); }
  .pform.enter { animation: pfin .12s ease-out; }
  @keyframes pfin { from { opacity: 0; translate: 0 -4px; } to { opacity: 1; translate: 0 0; } }
  .picon.active { background: rgba(46,168,255,.18); border-color: rgba(46,168,255,.5); color: #fff; }
  .pformtitle { font-weight: 700; color: #fff; }
  .pformlabel { font-size: 11px; color: var(--muted); margin-bottom: -4px; }
  .pinput { width: 100%; padding: 7px 9px; border-radius: 7px; border: 1px solid rgba(150,205,240,.3); background: rgba(0,0,0,.35); color: #fff; font: 600 13px system-ui, "Segoe UI", sans-serif; outline: none; }
  .pinput:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(46,168,255,.2); }
  .pformbtns { display: flex; gap: 6px; justify-content: flex-end; }
  button.small { flex: none; padding: 5px 12px; font-size: 12px; }
  .minisegs.wide { display: flex; }
  .minisegs.wide .miniseg { flex: 1; }
  .minisegs.grid2 { display: grid; grid-template-columns: 1fr 1fr; }
  .pcode { display: flex; flex-direction: column; gap: 6px; }
  .pcode.hidden { display: none; }
  .prow { display: flex; gap: 6px; align-items: center; }
  .prow .pinput { flex: 1; min-width: 0; }
  .pinput.code { font: 500 11.5px ui-monospace, Consolas, monospace; color: #bfe3ff; }
  .pstatus { font-size: 11.5px; color: var(--muted); min-height: 0; }
  .pstatus:empty { display: none; }
  .pstatus.ok { color: #7ee2a8; }
  .pstatus.bad { color: #ff8f8f; }
  .sec.off > h2 { opacity: .45; }
  .sec.off .card > :not(.always) { opacity: .45; pointer-events: none; }
  .panel h2 { display: flex; align-items: center; gap: 7px; margin: 0 2px 6px; font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #8fb2c6; }
  .panel h2 svg { width: 14px; height: 14px; stroke: var(--accent); fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .card { border-radius: 11px; background: rgba(255,255,255,.03); border: 1px solid var(--line); overflow: hidden; }
  .row { display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 6px 10px; cursor: pointer; user-select: none; transition: background .12s; }
  .row + .row, .row + .group, .group + .row { border-top: 1px solid rgba(140,200,240,.07); }
  .row:hover { background: rgba(255,255,255,.045); }
  .row .lbl { flex: 1; min-width: 0; }
  .row .lbl small { color: var(--muted); font-size: 11.5px; margin-left: 5px; }
  .row .tag { font-size: 10.5px; font-weight: 600; color: #ffcf70; background: rgba(255,207,112,.1); padding: 1px 7px; border-radius: 99px; white-space: nowrap; }
  .row.off { opacity: .45; cursor: default; }

  /* checkbox */
  .row input[type=checkbox] {
    appearance: none; flex: none; width: 18px; height: 18px; margin: 0; border-radius: 5px; cursor: pointer;
    border: 1.5px solid #4a6c82; background: rgba(0,0,0,.2); display: grid; place-items: center; transition: background .12s, border-color .12s;
  }
  .row:hover input[type=checkbox] { border-color: #6f97b0; }
  .row input[type=checkbox]:checked, .row input[type=checkbox]:indeterminate { background: var(--accent); border-color: var(--accent); }
  .row input[type=checkbox]::after { content: ''; width: 10px; height: 10px; background: #fff; transform: scale(0); transition: transform .1s; }
  .row input[type=checkbox]:checked::after { transform: scale(1); clip-path: polygon(14% 52%, 0 66%, 38% 100%, 100% 22%, 86% 8%, 38% 72%); }
  .row input[type=checkbox]:indeterminate::after { transform: scale(1); height: 2px; border-radius: 1px; clip-path: none; }
  .row input:disabled { cursor: default; }

  /* small segmented choice */
  .row.choice { cursor: default; }
  .row.slider { cursor: default; }
  .group.kids-off .kids .row, .row.dep-off { opacity: .4; pointer-events: none; }
  .msecs-box { margin-left: auto; display: inline-flex; align-items: center; gap: 8px; }
  .msecs { width: 110px; accent-color: var(--accent); cursor: pointer; }
  .msecs-val { min-width: 34px; text-align: right; font-size: 12px; color: var(--text); font-variant-numeric: tabular-nums; }
  .minisegs { display: inline-flex; padding: 2px; gap: 2px; border-radius: 7px; background: rgba(0,0,0,.28); border: 1px solid var(--line); }
  .minisegs .miniseg { flex: none; padding: 3px 9px; font-size: 11.5px; border: 0; border-radius: 5px; background: transparent; color: #9fbdd0; box-shadow: none; }
  .minisegs .miniseg:hover { background: rgba(255,255,255,.08); color: #fff; }
  .minisegs .miniseg.active { background: linear-gradient(180deg, #2a9cf0, #1a78c4); color: #fff; }

  /* collapsible group */
  .group .row.head .count { font-size: 11px; color: var(--muted); }
  .chev { flex: none; width: 24px; height: 24px; margin: -4px -4px -4px 0; padding: 0; border: 0; border-radius: 6px; background: transparent; color: #8fb2c6; cursor: pointer; display: grid; place-items: center; }
  .chev:hover { background: rgba(255,255,255,.08); color: #fff; }
  .chev svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; transition: transform .18s; }
  .group.open .chev svg { transform: rotate(90deg); }
  .kids { display: grid; grid-template-rows: 0fr; transition: grid-template-rows .18s ease; background: rgba(0,0,0,.14); }
  .group.open .kids { grid-template-rows: 1fr; }
  .kids > div { overflow: hidden; }
  .kids .row { padding-left: 38px; border-top: 1px solid rgba(140,200,240,.06); }

  /* footer */
  .foot { padding: 12px 14px 12px; border-top: 1px solid var(--line); background: rgba(0,0,0,.16); }
  .buttons { display: flex; gap: 8px; }
  button {
    flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    padding: 8px 10px; font: 650 13px system-ui, "Segoe UI", sans-serif; color: #e9f4fa; cursor: pointer;
    background: rgba(255,255,255,.06); border: 1px solid rgba(150,205,240,.18); border-radius: 8px; transition: background .12s, border-color .12s;
  }
  button:hover { background: rgba(255,255,255,.11); }
  button.primary { background: linear-gradient(180deg, #2a9cf0, #1a78c4); border-color: #3aa8f5; box-shadow: 0 3px 12px rgba(30,140,220,.3); }
  button.primary:hover { background: linear-gradient(180deg, #38a8f7, #1f86d6); }
  button.danger { color: #ffb4b4; border-color: rgba(255,120,120,.3); background: rgba(255,90,90,.07); }
  button.danger:hover { background: rgba(255,90,90,.16); }
  button.danger.armed { color: #fff; background: #b93a44; border-color: #e05561; }
  button svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
  button:disabled { opacity: .4; cursor: default; }
  .status { display: flex; align-items: center; gap: 7px; margin-top: 10px; font-size: 11.5px; color: var(--muted); }
  .status::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #3ddc84; box-shadow: 0 0 8px rgba(61,220,132,.7); flex: none; }
  .foot > .status:first-child { margin-top: 0; } /* (its gap is for buttons above it) */
  .status.warn { color: #ffcf70; align-items: flex-start; }
  .status.warn::before { background: #ffb020; box-shadow: 0 0 8px rgba(255,176,32,.6); margin-top: 4px; }
  .fb .send { font: inherit; font-size: 11.5px; font-weight: 600; color: #fff; cursor: pointer; padding: 5px 10px; border-radius: 6px;
    background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.22); }
  .fb { display: flex; flex-direction: column; gap: 10px; }
  .fb .kinds { display: flex; gap: 6px; }
  .fb .kinds button { flex: 1; font: inherit; font-size: 12.5px; font-weight: 600; color: var(--muted); cursor: pointer; padding: 7px; border-radius: 7px;
    background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.14); }
  .fb .kinds button.on { color: #fff; background: rgba(46,168,255,.18); border-color: rgba(46,168,255,.6); }
  .fb textarea, .fb input[type=text] { font: inherit; font-size: 12.5px; color: #fff; background: rgba(0,0,0,.28); border: 1px solid rgba(255,255,255,.18);
    border-radius: 7px; padding: 8px 9px; outline: none; box-sizing: border-box; width: 100%; }
  .fb textarea { min-height: 110px; resize: vertical; line-height: 1.4; }
  .fb textarea:focus, .fb input[type=text]:focus { border-color: rgba(46,168,255,.7); }
  .fb .count { align-self: flex-end; margin-top: -6px; font-size: 10.5px; color: var(--muted); }
  .fb label.tick { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; cursor: pointer; }
  .fb label.tick small { display: block; color: var(--muted); font-size: 10.5px; margin-top: 2px; }
  .fb .sendrow { display: flex; align-items: center; gap: 10px; }
  .fb .send { padding: 7px 16px; font-size: 12.5px; background: rgba(118,255,51,.16); border-color: rgba(118,255,51,.6); }
  .fb .send:hover { background: rgba(118,255,51,.28); }
  .fb .send:disabled { opacity: .45; cursor: default; }
  .fb .wait { position: relative; flex: none; width: 26px; height: 26px; display: grid; place-items: center; }
  .fb .wait svg { position: absolute; inset: 0; width: 100%; height: 100%; transform: rotate(-90deg); }
  .fb .wait .trk { fill: none; stroke: rgba(255,255,255,.14); stroke-width: 2.4; }
  .fb .wait .arc { fill: none; stroke: #ffcf70; stroke-width: 2.4; stroke-linecap: round; stroke-dasharray: 100; transition: stroke-dashoffset .25s linear; }
  .fb .wait b { position: relative; font-size: 10px; font-weight: 700; color: #ffcf70; font-variant-numeric: tabular-nums; }
  .fbbtn { display: flex; align-items: center; gap: 10px; width: 100%; margin-top: 30px; padding: 10px 12px; box-sizing: border-box; cursor: pointer;
    font: inherit; color: #fff; text-align: left; border-radius: 10px; border: 1px solid rgba(118,255,51,.32);
    background: linear-gradient(90deg, rgba(118,255,51,.10), rgba(46,168,255,.07)); transition: border-color .12s, background .12s; }
  .fbbtn:hover { border-color: rgba(118,255,51,.65); background: linear-gradient(90deg, rgba(118,255,51,.17), rgba(46,168,255,.11)); }
  .fbbtn svg { flex: none; width: 18px; height: 18px; stroke: #76ff33; stroke-width: 2; fill: none; }
  .fbbtn span { font-size: 12.5px; font-weight: 650; }
  .fbbtn small { margin-left: auto; font-size: 11px; color: var(--muted); }
  .fb .drop { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 58px; padding: 8px; box-sizing: border-box; border-radius: 8px;
    border: 1.5px dashed rgba(255,255,255,.2); color: var(--muted); font-size: 11.5px; text-align: center; cursor: pointer; outline: none;
    transition: border-color .12s, background .12s; }
  .fb .drop:hover { border-color: rgba(255,255,255,.35); }
  .fb .drop:focus { border-style: solid; border-color: rgba(46,168,255,.75); background: rgba(46,168,255,.08); color: #fff; }
  .fb .drop.over { border-color: #76ff33; background: rgba(118,255,51,.08); color: #fff; }
  .fb .drop .thumb { flex: none; border-radius: 5px; box-shadow: 0 2px 8px rgba(0,0,0,.5); }
  .fb .drop .rm { flex: 1; font: inherit; font-size: 11.5px; color: #fff; cursor: pointer; padding: 5px 9px; border-radius: 6px; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.2); }
  .fb .drop .rm:hover { background: rgba(255,102,102,.18); border-color: rgba(255,102,102,.6); }
  .fb .drop .rm.exp { flex: none; display: grid; place-items: center; width: 30px; padding: 5px 0; }
  .fb .drop .rm.exp:hover { background: rgba(46,168,255,.2); border-color: rgba(46,168,255,.7); }
  .fb .drop .rm.exp svg { width: 14px; height: 14px; stroke: currentColor; stroke-width: 2.2; fill: none; stroke-linecap: round; stroke-linejoin: round; }
  .fbprev { position: fixed; z-index: 30; padding: 6px; border-radius: 10px; pointer-events: auto; cursor: zoom-out; background: rgba(8,22,32,.97);
    border: 1px solid rgba(191,213,255,.25); box-shadow: 0 10px 34px rgba(0,0,0,.6); animation: tkWheelIn .12s ease-out; }
  .fbprev canvas { display: block; border-radius: 6px; }
  .fb .sendrow { position: relative; }
  .fbtip { position: absolute; left: 0; bottom: calc(100% + 8px); max-width: 100%; padding: 6px 10px; border-radius: 7px; font-size: 11.5px; font-weight: 600;
    color: #fff; background: rgb(14,32,44); border: 1px solid rgba(255,255,255,.2); box-shadow: 0 4px 14px rgba(0,0,0,.5); cursor: pointer;
    opacity: 0; translate: 0 4px; pointer-events: none; transition: opacity .15s, translate .15s; white-space: nowrap; }
  .fbtip.on { opacity: 1; translate: 0 0; pointer-events: auto; }
  .fbtip.warn { color: #ffcf70; border-color: rgba(255,207,112,.45); }
  .fbtip.ok { color: #76ff33; border-color: rgba(118,255,51,.45); }
  .fb .send.waiting { opacity: .55; }
  .upd { display: flex; align-items: center; gap: 10px; margin-top: 8px; font-size: 11.5px; color: var(--muted); }
  .upd .ut { flex: 1; min-width: 0; }
  .upd .ut.new { color: #fff; }
  .upd .ut.warn { color: #ffcf70; }
  /* (the i after "updates paused": what it means, on hover; looks like the "Downloading assets" notice's i, 0.2.17) */
  .upd .ut.hasinf { display: flex; align-items: center; gap: 6px; }
  .upd .inf { position: relative; flex: none; display: grid; place-items: center; width: 15px; height: 15px; border-radius: 50%; box-sizing: border-box;
    border: 1px solid rgba(191,213,255,.45); color: rgba(191,213,255,.85); font: italic 700 10px/1 Georgia, serif; cursor: default; }
  .upd .inf:hover { color: #fff; border-color: #fff; background: rgba(255,255,255,.08); }
  .upd .inf::after { content: attr(data-tip); position: absolute; left: 50%; bottom: calc(100% + 8px); translate: -50% 3px; width: max-content; max-width: 250px;
    white-space: normal; padding: 6px 9px; border-radius: 5px; font: normal 11.5px/1.35 RubikRegular, sans-serif; color: #fff; text-align: left; background: #0a1a24;
    border: 1px solid rgba(191,213,255,.3); box-shadow: 0 4px 12px rgba(0,0,0,.5); opacity: 0; pointer-events: none; transition: opacity .12s ease, translate .12s ease; z-index: 5; }
  .upd .inf:hover::after, .upd .inf.show::after { opacity: 1; translate: -50% 0; }
  .upd .inf.show { color: #fff; border-color: #fff; background: rgba(255,255,255,.08); }
  /* (greyed but clickable: a click shows the i's text; no hover look, his wish) */
  .upd button.off, .upd button.off:hover { opacity: .45; cursor: default; background: rgba(46,168,255,.16); }
  .upd button { flex: none; font: inherit; font-size: 11.5px; font-weight: 600; color: #fff; cursor: pointer; padding: 5px 10px; border-radius: 6px;
    background: rgba(46,168,255,.16); border: 1px solid rgba(46,168,255,.45); }
  .upd button:hover { background: rgba(46,168,255,.28); }
  .upd button:disabled { opacity: .45; cursor: default; }
  .upd button.rf { width: 24px; height: 24px; padding: 4px; display: grid; place-items: center; color: rgba(255,255,255,.7); background: transparent; border-color: transparent; }
  .upd button.rf:hover { color: #fff; background: rgba(255,255,255,.08); }
  .upd button.rf:disabled { opacity: 1; }
  .upd button.rf svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
  .upd button.rf.spin svg { animation: tkRfSpin 1s linear infinite; }
  @keyframes tkRfSpin { to { transform: rotate(360deg); } }
  .upd .bar { height: 3px; border-radius: 2px; background: rgba(255,255,255,.12); margin-top: 4px; overflow: hidden; }
  .upd .bar i { display: block; height: 100%; background: var(--accent); }

  .copylayer { position: fixed; inset: 0; pointer-events: none; z-index: 1999999; }
  /* (0.2.14, his wish: three buttons side by side: Leave (icon, as wide as the time), Back to the battle (the join buttons'
     green), the AFK time) */
  /* (0.2.18, his wish: lower (12 px from the bottom), less tall (36 px), a grip showing it can be dragged) */
  .tk-blbar { position: fixed; left: 50%; bottom: 12px; transform: translateX(-50%); z-index: 2000002; display: flex; align-items: stretch; gap: 8px;
    white-space: nowrap; pointer-events: none; }
  .tk-blbar > * { pointer-events: auto; box-shadow: 0 6px 20px rgba(0,0,0,.45); }
  .tk-back { display: flex; align-items: center; gap: 8px; height: 36px; box-sizing: border-box; padding: 0 18px 0 14px; border-radius: 8px; cursor: pointer;
    border: 1px solid rgba(118,255,51,.45); background: rgba(24, 48, 20, .95); color: rgb(118,255,51);
    font: 700 13px/1 'RubikRegular', 'Rubik', 'Segoe UI', sans-serif; letter-spacing: .03em;
    text-transform: uppercase; white-space: nowrap; transition: background .12s, color .12s, border-color .12s; }
  .tk-back:hover { background: rgba(36, 72, 28, .97); border-color: rgba(118,255,51,.75); }
  .tk-back.tk-leave { justify-content: center; min-width: 36px; padding: 0; border-color: rgba(255,255,255,.16); background: rgba(12, 20, 30, .92);
    color: rgba(255,140,140,.95); }
  .tk-back.tk-leave:hover { background: rgba(60, 20, 22, .95); border-color: rgba(255,90,90,.55); color: rgb(255,170,170); }
  .tk-afk { display: flex; align-items: center; height: 36px; box-sizing: border-box; padding: 0 12px; border-radius: 8px;
    border: 1px solid rgba(255,255,255,.16); background: rgba(12, 20, 30, .92); color: rgba(255,255,255,.7);
    font: 500 14px/1 'RubikRegular', 'Rubik', 'Segoe UI', sans-serif; }
  .tk-blgrip { display: flex; align-items: center; justify-content: center; width: 22px; height: 36px; box-sizing: border-box; border-radius: 8px; cursor: grab;
    border: 1px solid rgba(255,255,255,.12); background: rgba(12, 20, 30, .92); color: #5f8299; transition: color .15s, border-color .15s; }
  .tk-blgrip:hover { color: #a9cbe0; border-color: rgba(255,255,255,.24); }
  .tk-blgrip svg { width: 10px; height: 16px; fill: currentColor; }
  .tk-blbar.dragging, .tk-blbar.dragging * { cursor: grabbing !important; }
  .tk-afk b { color: #fff; font-weight: 700; font-variant-numeric: tabular-nums; transition: color .2s; }
  .tk-afk.urgent b { color: #ff2a2a; }
  .tk-bltoast { position: fixed; left: 50%; top: 16%; transform: translate(-50%, -4px); z-index: 2000003; pointer-events: none; color: #fff;
    padding: 12px 22px; border-radius: 10px; background: rgba(12, 20, 30, .88); box-shadow: 0 6px 20px rgba(0,0,0,.45);
    font: 500 17px/1.2 'RubikRegular', 'Rubik', 'Segoe UI', sans-serif; opacity: 0; transition: opacity .15s, transform .15s; }
  .tk-bltoast.on { opacity: 1; transform: translate(-50%, 0); }
  .tk-back svg { flex: none; width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
  .copylayer .copy {
    position: fixed; pointer-events: auto; flex: none; width: 20px; height: 20px; padding: 0; display: grid; place-items: center;
    border-radius: 5px; border: 1px solid transparent; background: transparent; color: #a9c3d4; box-shadow: none;
    opacity: .45; transition: opacity .12s, background .12s, color .12s, border-color .12s;
  }
  .copylayer .copy svg { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2.1; stroke-linecap: round; stroke-linejoin: round; }
  /* pointer over the message: a bit clearer; over the button: a real button */
  .copylayer .copy.near { opacity: .85; background: rgba(255,255,255,.06); border-color: rgba(150,205,240,.22); color: #dcebf4; }
  .copylayer .copy:hover { opacity: 1; background: #1a78c4; border-color: rgba(120,200,255,.6); color: #fff; }
  .copylayer .copy.done { opacity: 1; background: #1f9d55; border-color: #3ddc84; color: #fff; }
  .edit { position: fixed; inset: 0; pointer-events: auto; background: rgba(0, 14, 24, .22); cursor: default; }
  .toolbar {
    position: fixed; top: 76px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 12px;
    padding: 8px 10px 8px 14px; color: #d9e8f1; font-size: 13px; white-space: nowrap;
    background: rgba(7, 19, 28, .95); border: 1px solid #24465b; border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,.5);
  }
  .toolbar { cursor: grab; user-select: none; }
  .toolbar.dragging { cursor: grabbing; box-shadow: 0 10px 34px rgba(0,0,0,.65); }
  .toolbar .grip { color: #6f93a8; font-size: 16px; line-height: 1; margin-right: -4px; }
  .toolbar button { flex: none; padding: 6px 12px; cursor: pointer; }
  .toolbar .note { color: #ffcf70; }
  .box { position: fixed; border: 1px dashed rgba(120, 200, 255, .7); background: rgba(60, 170, 255, .08); cursor: move; }
  .box:hover { background: rgba(60, 170, 255, .16); }
  .box.round { border-radius: 50%; }
  .box.sel { border: 2px solid #3cb4ff; background: rgba(60, 170, 255, .14); }
  .box .name {
    position: absolute; left: -1px; bottom: 100%; margin-bottom: 3px; padding: 1px 6px; font-size: 11px; color: #fff;
    background: rgba(10, 60, 95, .9); border-radius: 3px; white-space: nowrap; pointer-events: none;
  }
  .box.round .name { left: 50%; transform: translateX(-50%); }
  .h { position: absolute; width: 11px; height: 11px; background: #fff; border: 2px solid #1677b3; display: none; }
  .box.sel .h { display: block; }
  .h.nw { left: -7px; top: -7px; cursor: nwse-resize; }
  .h.ne { right: -7px; top: -7px; cursor: nesw-resize; }
  .h.sw { left: -7px; bottom: -7px; cursor: nesw-resize; }
  .h.se { right: -7px; bottom: -7px; cursor: nwse-resize; }
  .box.big { pointer-events: none; background: transparent; }
  .box.big .name, .box.big .h { pointer-events: auto; }
  .box.big .name { cursor: move; }
  .toolbar, .hint { z-index: 2000000; }
  .guide { position: fixed; z-index: 2000001; background: #00e5ff; box-shadow: 0 0 6px #00e5ff; display: none; pointer-events: none; }
  .guide.v { top: 0; bottom: 0; width: 1px; }
  .guide.h { left: 0; right: 0; height: 1px; }
  .hint { position: fixed; left: 50%; top: 50%; transform: translate(-50%, -50%); color: #fff; font-size: 15px;
    background: rgba(7,19,28,.9); padding: 12px 18px; border-radius: 8px; }
`;

let host = null;
let root = null;
let panel = null;
let editLayer = null;
let patchReport = [];
let selected = null;   // element id
let drag = null;       // active drag/resize state
let rafId = 0;
const boxes = new Map(); // id -> box div

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const c of children) el.append(c);
  return el;
}

function ensureHost() {
  if (host && host.isConnected) return;
  host = h('div', { id: 'tk-hud-ui' });
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  root = host.attachShadow({ mode: 'open' });
  root.append(h('style', {}, UI_CSS));
  // Keep our clicks away from the game's own listeners further up the page.
  for (const type of ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove', 'click', 'dblclick', 'wheel', 'contextmenu']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }
  document.body.appendChild(host);
}

function releaseMouse() {
  if (document.pointerLockElement) document.exitPointerLock();
}

function patchOk(el) {
  if (!el.canvas) return true;
  const relevant = patchReport.filter((p) => el.patches.includes(p.id));
  return relevant.length > 0 && relevant.some((p) => p.ok);
}

// ------------------------------------------------------------------- menu

const svg = (inner, vb = '0 0 24 24') => {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="${vb}" aria-hidden="true">${inner}</svg>`;
  return t.content.firstChild;
};

/** Opens (or redraws) the F8 menu; `page` switches page, without it the current one stays. */
async function openMenu(page) {
  if (page) menuPage = page;
  ensureHost();
  releaseMouse();
  try { patchReport = await ipcRenderer.invoke('tk:patch-report'); } catch { patchReport = []; }
  const again = !!panel;
  const scroll = panel ? panel.querySelector('.body')?.scrollTop || 0 : 0;
  if (panel) panel.remove();
  if (menuPage !== 'feedback') fbPreviewClose(); // (another page: the feedback picture's big view goes)
  const on = settings.custom;

  const setHidden = (el, hide) => {
    if (hide) cur().hidden[el.id] = true;
    else delete cur().hidden[el.id];
  };
  const afterChange = (els) => {
    applyCss();
    let rebuild = false;
    for (const el of els) {
      if (el.visibility) hud.applyVisibility(el.id);
      else if (el.canvas && !el.live) rebuild = true;
    }
    if (rebuild) hud.requestRebuild();
    save();
  };

  const row = (el, onChange) => {
    const available = patchOk(el);
    const centeredOff = el.centeredOff && baseOf() === 'centered';
    const box = h('input', { type: 'checkbox' });
    box.checked = centeredOff ? cur().hidden[el.id] === false : !prof().hidden[el.id];
    box.disabled = !available || !on;
    box.addEventListener('change', () => {
      if (centeredOff) {
        // off unless turned on (the game leaves these out of the centered interface)
        if (box.checked) cur().hidden[el.id] = false; else delete cur().hidden[el.id];
        applyCss();
        hud.requestRebuild();
        save();
      } else {
        setHidden(el, !box.checked);
        afterChange([el]);
      }
      if (onChange) onChange();
    });
    const tag = !available ? 'unavailable' : on && el.canvas && (!el.live || centeredOff) && !el.visibility && !hud.canRebuild() ? 'next battle' : '';
    const lbl = h('span', { class: 'lbl' }, centeredOff && el.labelCentered ? el.labelCentered : el.label);
    const hint = centeredOff && el.hintCentered ? el.hintCentered : el.hint;
    if (hint) lbl.append(h('small', {}, hint));
    const r = h('label', { class: 'row' + (available && on ? '' : ' off') }, box, lbl);
    if (tag) r.append(h('span', { class: 'tag' }, tag));
    if (el.key) r.append(h('kbd', {}, el.key));
    if (!el.sub) return r;
    // options that belong to this element fold out under it
    const wrap = h('div', { class: 'group' + (settings.menuUi.open[el.id] ? ' open' : '') + (el.sub.some((it) => it.always) ? ' always' : '') });
    r.classList.add('head');
    r.append(chevron(wrap, el.id, 'More options'));
    // with the element itself off, its options don't apply (only while the custom interface is on)
    const syncKids = () => wrap.classList.toggle('kids-off', on && !box.checked);
    syncKids();
    box.addEventListener('change', syncKids);
    const kids = h('div', {}, ...el.sub.map((it) => (it.choice ? choiceRow(it) : it.slider ? sliderRow(it) : featureRow(it))));
    wrap.append(r, h('div', { class: 'kids' }, kids));
    return wrap;
  };

  /** The little arrow that folds a group open/closed (state is remembered). */
  function chevron(wrap, key, title) {
    const b = h('button', { class: 'chev', title });
    b.append(svg('<path d="M9 6l6 6-6 6"/>'));
    b.addEventListener('click', (e) => {
      e.preventDefault();
      wrap.classList.toggle('open');
      settings.menuUi.open[key] = wrap.classList.contains('open');
      save();
    });
    return b;
  }

  // A game setting, changed the same way the game's settings screen does it.
  const gameRow = (it) => {
    const value = hud.gameSetting(it.game);
    const box = h('input', { type: 'checkbox' });
    box.checked = value !== false;
    box.disabled = value === null;
    box.addEventListener('change', () => {
      if (!hud.setGameSetting(it.game, box.checked)) box.checked = !box.checked;
    });
    const lbl = h('span', { class: 'lbl' }, it.label);
    if (it.hint) lbl.append(h('small', {}, it.hint));
    const r = h('label', { class: 'row' + (value === null ? ' off' : '') }, box, lbl);
    if (value === null) r.append(h('span', { class: 'tag' }, 'in battle'));
    return r;
  };

  // Client features (work with or without the custom interface).
  const featureRow = (it) => {
    const box = h('input', { type: 'checkbox' });
    const available = !it.patches || patchReport.some((p) => it.patches.includes(p.id) && p.ok);
    box.checked = settings[it.feature] !== false;
    box.disabled = !available;
    box.addEventListener('change', () => {
      settings[it.feature] = box.checked; applyCss(); save();
      if (it.feature === 'spotify' && !box.checked) closeSpotify();
      document.querySelectorAll('[data-tk-keyrow]').forEach(paintKeyRow);
      root.querySelectorAll(`[data-dep="${it.feature}"]`).forEach((d) => d.classList.toggle('dep-off', !box.checked));
    });
    const lbl = h('span', { class: 'lbl' }, it.label);
    if (it.hint) lbl.append(h('small', {}, it.hint));
    const row = h('label', { class: 'row' + (available ? '' : ' na') + (it.always ? ' always' : '') }, box, lbl);
    if (!available) row.append(h('span', { class: 'tag' }, 'unavailable'));
    return row;
  };

  // A column of the Tab statistics table (client setting).
  const tabRow = (it) => {
    const box = h('input', { type: 'checkbox' });
    box.checked = !settings.tabHide[it.tab];
    box.addEventListener('change', () => {
      if (box.checked) delete settings.tabHide[it.tab]; else settings.tabHide[it.tab] = true;
      applyCss(); save();
    });
    const lbl = h('span', { class: 'lbl' }, it.label);
    if (it.hint) lbl.append(h('small', {}, it.hint));
    return h('label', { class: 'row' }, box, lbl);
  };

  // How long a flag message stays: 1-5 seconds (client setting).
  const sliderRow = (it) => {
    const available = !it.patches || patchReport.some((p) => it.patches.includes(p.id) && p.ok);
    const range = h('input', { type: 'range', min: '0', max: '5', step: '0.5', class: 'msecs' });
    const val = h('span', { class: 'msecs-val' });
    const show = () => { val.textContent = Number(range.value) ? `${range.value} s` : 'off'; };
    range.value = String(flagSec(it.slider));
    range.disabled = !available;
    show();
    range.addEventListener('input', () => {
      settings.flagSec = { ...(settings.flagSec || {}), [it.slider]: Number(range.value) };
      show(); save();
    });
    const lbl = h('span', { class: 'lbl' }, it.label);
    if (it.hint) lbl.append(h('small', {}, it.hint));
    const r = h('div', { class: 'row slider' + (it.always ? ' always' : '') + (available ? '' : ' na') }, lbl, h('span', { class: 'msecs-box' }, range, val));
    if (it.dep) { r.dataset.dep = it.dep; r.classList.toggle('dep-off', settings[it.dep] === false); }
    return r;
  };

  // A small segmented choice (client setting).
  const choiceRow = (it) => {
    const cur0 = settings[it.choice] || it.options[0][0];
    const segs = h('span', { class: 'minisegs' });
    for (const [val, text] of it.options) {
      const b = h('button', { class: 'miniseg' + (val === cur0 ? ' active' : '') }, text);
      b.addEventListener('click', (e) => {
        e.preventDefault();
        settings[it.choice] = val;
        for (const x of segs.children) x.classList.toggle('active', x === b);
        save();
        hud.odRefresh(true);
      });
      segs.append(b);
    }
    return h('div', { class: 'row choice' }, h('span', { class: 'lbl' }, it.label), segs);
  };

  // A group: one checkbox for all, unfold to pick single ones.
  const group = (g) => {
    const els = g.items.map((id) => byId[id]);
    const usable = els.filter(patchOk);
    const all = h('input', { type: 'checkbox' });
    const count = h('span', { class: 'count' });
    const sync = () => {
      const shown = usable.filter((el) => !prof().hidden[el.id]).length;
      all.checked = shown === usable.length && shown > 0;
      all.indeterminate = shown > 0 && shown < usable.length;
      count.textContent = `${shown}/${usable.length}`;
    };
    all.disabled = !on || !usable.length;
    all.addEventListener('change', () => {
      const show = all.checked; // after a click on a mixed state the browser checks it: show all
      for (const el of usable) setHidden(el, !show);
      afterChange(usable);
      for (const k of kids.querySelectorAll('input')) k.checked = show;
      sync();
    });
    const wrap = h('div', { class: 'group' + (settings.menuUi.open[g.group] ? ' open' : '') });
    const chev = chevron(wrap, g.group, 'Show each button');
    const head = h('label', { class: 'row head' + (on && usable.length ? '' : ' off') }, all, h('span', { class: 'lbl' }, g.group), count, chev);
    const kids = h('div', {}, ...els.map((el) => row(el, sync)));
    wrap.append(head, h('div', { class: 'kids' }, kids));
    sync();
    return wrap;
  };

  // Master switch
  const sw = h('input', { type: 'checkbox', class: 'switch' });
  sw.checked = on;
  sw.addEventListener('change', () => {
    settings.custom = sw.checked;
    applyAll();
    openMenu();
  });

  const presetPicker = buildPresetPicker();

  const resetBtn = h('button', { class: 'danger' });
  resetBtn.append(svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'), 'Reset');
  resetBtn.disabled = !on;
  let armed = false;
  resetBtn.addEventListener('click', () => {
    if (!armed) { armed = true; resetBtn.classList.add('armed'); resetBtn.lastChild.textContent = 'Sure? Click again'; return; }
    const { name, base: b } = cur();
    settings.presets[settings.preset] = { ...emptyPreset(), name, base: b };
    applyAll();
    openMenu();
  });
  const editBtn = h('button', { class: 'primary', onclick: () => { closeMenu(); openEditor(); } });
  editBtn.append(svg('<path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>'), 'Edit layout');
  editBtn.disabled = !on;

  const closeX = h('button', { class: 'x', onclick: closeMenu }, '×');
  const logo = h('span', { class: 'logo' });
  logo.append(svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 10h4M7 14h7"/>'));
  const base = baseOf();

  const section = (sec, key) => {
    const collapsed = !!settings.menuUi.collapsed[key];
    const head = h('h2', {});
    const arrow = h('span', { class: 'secchev' });
    arrow.append(svg('<path d="M6 9l6 6 6-6"/>'));
    head.append(svg(ICONS[sec.icon]), h('span', { class: 'sectitle' }, sec.title), h('span', { class: 'spacer' }), arrow);
    const items = sec.items.map((it) => (typeof it === 'string' ? row(byId[it]) : it.note ? h('div', { class: 'areanote' }, it.note) : it.feature ? featureRow(it) : it.tab ? tabRow(it) : it.choice ? choiceRow(it) : it.game ? gameRow(it) : group(it)));
    const el = h('div', { class: 'sec' + (on || sec.always ? '' : ' off') + (collapsed ? ' collapsed' : '') },
      head, h('div', { class: 'seckids' }, h('div', {}, h('div', { class: 'card' }, ...items))));
    head.addEventListener('click', () => {
      el.classList.toggle('collapsed');
      settings.menuUi.collapsed[key] = el.classList.contains('collapsed');
      save();
    });
    return el;
  };

  // pages: the overview (a grid of areas), the battle interface, one page per area (MENU_AREAS)
  const go = (p) => { panel.querySelector('.body').scrollTop = 0; openMenu(p); };
  const PAGES = { hud: 'Battle HUD', feedback: 'Feedback' };
  for (const a of MENU_AREAS) PAGES[a.id] = a.title;
  if (!PAGES[menuPage]) menuPage = 'home';
  const area = MENU_AREAS.find((a) => a.id === menuPage);
  const usable = (it) => !it.patches || patchReport.some((p) => it.patches.includes(p.id) && p.ok);
  const tile = (p, icon, title, sub, warn = false) => {
    const b = h('button', { class: 'tile' + (warn ? ' warn' : '') });
    const ic = h('span', { class: 'tico' });
    ic.append(svg(ICONS[icon]));
    const arrow = h('span', { class: 'tarrow' });
    arrow.append(svg('<path d="M9 6l6 6-6 6"/>'));
    b.append(ic, h('span', { class: 'tt' }, h('b', {}, title), h('small', {}, sub)), arrow);
    b.addEventListener('click', (e) => { e.preventDefault(); go(p); });
    return b;
  };
  const areaTile = (a) => {
    const feats = areaItems(a).filter((it) => it.feature);
    const na = feats.filter((it) => !usable(it)).length;
    const onN = feats.filter((it) => usable(it) && settings[it.feature] !== false).length;
    const sub = feats.length === 1 ? (na ? 'unavailable' : onN ? 'On' : 'Off') : `${onN} of ${feats.length} on${na ? ` · ${na} unavailable` : ''}`;
    return tile(a.id, a.icon, a.title, sub, !!na);
  };
  let body, foot;
  if (menuPage === 'hud') {
    body = [
      h('label', { class: 'master' + (on ? ' on' : '') }, h('span', { class: 't' },
        h('b', {}, 'Custom battle interface'),
        h('small', {}, on ? 'Your own layout is active' : 'Off – the game\'s own interface'),
        on ? h('small', { class: 'lock' }, 'The game\'s own "center of the screen" and "interface size" options are locked while this is on.') : ''), sw),
      on ? h('div', { class: 'pwrap' }, presetPicker) : '',
      section(IN_BATTLE, IN_BATTLE.title),
      ...MENU_SECTIONS.map((sec) => section(sec, sec.title))];
    foot = [h('div', { class: 'buttons' }, editBtn, resetBtn), statusLine()];
  } else if (menuPage === 'feedback') {
    body = [feedbackForm()];
    foot = [];
  } else if (area) {
    // (patches of this page's features that failed: said here, on its own page)
    const na = areaItems(area).filter((it) => it.feature && !usable(it));
    body = area.sections.map((sec) => section({ ...sec, always: true }, `${area.id}:${sec.title}`));
    foot = [na.length ? h('div', { class: 'status warn' }, `A game update changed some code: ${na.map((it) => it.label).join(', ')} not working right now.`) : statusLine()];
  } else {
    // (feedback: its own wide button under the four tiles, set apart from them; 0.2.5)
    const fb = h('button', { class: 'fbbtn' });
    fb.append(svg('<path d="M4.5 5.5h15v10h-9l-4.5 3.5v-3.5h-1.5z" stroke-linejoin="round"/><path d="M8.5 9.5h7M8.5 12h4.5" stroke-linecap="round"/>'),
      h('span', {}, 'Send feedback'), h('small', {}, 'Bug or idea'));
    fb.addEventListener('click', (e) => { e.preventDefault(); go('feedback'); });
    body = [h('div', { class: 'tiles' },
      tile('hud', 'hud', 'Battle HUD', on ? `Custom · ${cur().name || BASE_LABEL[baseOf()]}` : 'Game\'s own'),
      ...MENU_AREAS.map(areaTile)), fb];
    foot = [statusLine(), updateLine()];
  }
  foot = foot.filter(Boolean);
  const back = h('button', { class: 'x back' });
  back.append(svg('<path d="M15 6l-6 6 6 6"/>'));
  back.addEventListener('click', (e) => { e.preventDefault(); go('home'); });
  const head = menuPage === 'home'
    ? [logo, h('span', { class: 'name' }, APP_NAME), h('span', { class: 'ver' }, VERSION ? 'v' + VERSION : '')]
    : [back, h('span', { class: 'name' }, PAGES[menuPage])];

  panel = h('div', { class: 'panel page-' + menuPage + (foot.length ? '' : ' nofoot') },
    h('h1', {},
      h('span', { class: 'grip' }, '⠿'), ...head,
      h('span', { class: 'spacer' }), h('kbd', {}, menuKeyText()), closeX),
    h('div', { class: 'body' }, ...body),
    foot.length ? h('div', { class: 'foot' }, ...foot) : '');
  if (again) panel.classList.add('again'); // redrawn after a click: no pop-in
  root.append(panel);
  panel.querySelector('.body').scrollTop = scroll;
  makeMenuDraggable(panel);
  if (!again) { try { mmSearchTick(); } catch (e) { /* the next tick */ } } // (fullscreen: Esc lock while it is open)
}

// ------------------------------------------------------------ share codes
/*
 * A preset as one copyable line: "TKHUD1." + base64url(deflate(JSON)).
 * Holds the name, the game interface it builds on, hidden elements and
 * positions/sizes (stored relative to the screen, so they fit other window
 * sizes too). Codes come from other people: only known elements, plain
 * numbers, booleans and short strings are taken over.
 */
const SHARE_PREFIX = 'TKHUD1.';
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,23}$/;
const isElement = (id) => Object.prototype.hasOwnProperty.call(byId, id);

async function pipeBytes(bytes, stream, limit = 200000) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) { reader.cancel(); throw new Error('too big'); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function encodePreset(p) {
  const data = { n: p.name, b: p.base === 'centered' ? 'centered' : 'normal', h: p.hidden || {}, l: p.layout || {}, r: p.radar || null };
  const json = JSON.stringify(data, (k, v) => (typeof v === 'number' ? Math.round(v * 10000) / 10000 : v));
  const z = await pipeBytes(new TextEncoder().encode(json), new CompressionStream('deflate-raw'));
  let bin = '';
  for (const b of z) bin += String.fromCharCode(b);
  return SHARE_PREFIX + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function cleanValue(v, depth) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') return v.length <= 32 ? v : undefined;
  if (depth > 0 && v && typeof v === 'object' && !Array.isArray(v)) {
    const o = {};
    let n = 0;
    for (const [k, x] of Object.entries(v)) {
      if (!SAFE_KEY.test(k) || k === 'constructor' || ++n > 64) continue;
      const c = cleanValue(x, depth - 1);
      if (c !== undefined) o[k] = c;
    }
    return o;
  }
  return undefined;
}

/** Share code -> preset (without id), or throws with a message for the user. */
async function decodePreset(text) {
  const m = String(text || '').replace(/\s+/g, '').match(/TKHUD1\.([A-Za-z0-9_-]{8,40000})/);
  if (!m) throw new Error('That isn\'t a HUD share code (they start with TKHUD1.)');
  let data;
  try {
    const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    data = JSON.parse(new TextDecoder().decode(await pipeBytes(bytes, new DecompressionStream('deflate-raw'))));
  } catch {
    throw new Error('This code is damaged or incomplete. Copy it again in full.');
  }
  if (!data || typeof data !== 'object') throw new Error('This code is damaged or incomplete.');
  const out = { ...emptyPreset(), name: (typeof data.n === 'string' && data.n.trim().slice(0, 32)) || 'Shared HUD', base: data.b === 'centered' ? 'centered' : 'normal' };
  for (const [id, v] of Object.entries(data.h && typeof data.h === 'object' ? data.h : {})) {
    if (isElement(id) && typeof v === 'boolean') out.hidden[id] = v;
  }
  for (const [id, v] of Object.entries(data.l && typeof data.l === 'object' ? data.l : {})) {
    if (!isElement(id) || id === 'radar') continue;
    const c = cleanValue(v, 3);
    if (c && typeof c === 'object') out.layout[id] = c;
  }
  const r = cleanValue(data.r, 2);
  out.radar = r && typeof r === 'object' ? r : null;
  delete out.hidden.chat;
  delete out.hidden.chatHistory;
  return out;
}

function shareSummary(p) {
  const moved = Object.keys(p.layout).length + (p.radar ? 1 : 0);
  const hidden = Object.values(p.hidden).filter((v) => v === true).length;
  return `"${p.name}" · based on the game's ${BASE_LABEL[p.base].toLowerCase()} interface · ${moved} moved/resized, ${hidden} hidden`;
}

function uniqueName(name) {
  const names = new Set(Object.values(settings.presets).map((p) => p.name));
  if (!names.has(name)) return name;
  for (let i = 2; ; i++) {
    const n = `${name.slice(0, 27)} (${i})`;
    if (!names.has(n)) return n;
  }
}

// ------------------------------------------------------------ presets UI
const presetUi = { list: false, mode: null, from: 'copy', decoded: null, fresh: false }; // mode: null | 'new' | 'rename' | 'share' | 'delete'
const BASE_LABEL = { normal: 'Normal', centered: 'Centered' };
const isBuiltin = (id) => Object.prototype.hasOwnProperty.call(BUILTIN, id);

function selectPreset(id) {
  if (!settings.presets[id]) return;
  settings.preset = id;
  presetUi.list = false;
  applyAll();
  openMenu();
}

function nextPresetName() {
  const names = new Set(Object.values(settings.presets).map((p) => p.name));
  for (let i = 1; ; i++) if (!names.has(`My preset ${i}`)) return `My preset ${i}`;
}

/**
 * Preset picker: the active preset (name + which game interface it builds
 * on), a list to switch, and new / rename / delete. Your own presets can be
 * deleted; the two built-in ones can be renamed and reset, not deleted.
 */
function buildPresetPicker() {
  const p = cur();
  const badge = (b) => h('span', { class: 'pbadge ' + b }, BASE_LABEL[b]);
  const icon = (paths, title, onclick, extra = '') => {
    const b = h('button', { class: 'picon' + extra, title });
    b.append(svg(paths));
    b.addEventListener('click', (e) => { e.preventDefault(); onclick(b, e); });
    return b;
  };
  const caret = h('span', { class: 'pcaret' });
  caret.append(svg('<path d="M6 9l6 6 6-6"/>'));
  const pick = h('button', { class: 'ppick' + (presetUi.list ? ' open' : '') },
    h('span', { class: 'pname' }, p.name), badge(p.base), caret);
  pick.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (presetUi.mode) { presetUi.mode = null; presetUi.list = true; openMenu(); return; } // close the form first
    setList(!presetUi.list);
  });
  // each button opens its panel over the menu; clicking it again closes it
  const toggle = (mode) => {
    presetUi.list = false;
    if (presetUi.mode === mode) { presetUi.mode = null; } else { presetUi.mode = mode; presetUi.from = 'copy'; presetUi.fresh = true; }
    openMenu();
  };
  const on = (mode) => (presetUi.mode === mode ? ' active' : '');
  const bar = h('div', { class: 'pbar' }, pick,
    icon('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>', 'Rename', () => toggle('rename'), on('rename')),
    icon('<path d="M12 5v14M5 12h14"/>', 'New preset (or paste a share code)', () => toggle('new'), on('new')),
    icon('<circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8l7.4-4.3M8.3 13.2l7.4 4.3"/>', 'Share: copy a code others can paste', () => toggle('share'), on('share')),
    icon('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', isBuiltin(settings.preset) ? 'Built-in presets can\'t be deleted (use Reset)' : 'Delete this preset',
      (b, e) => {
        if (isBuiltin(settings.preset)) return;
        // (Shift + click: deleted at once, no question; as every bin of the client)
        if (e && e.shiftKey) { const fallback = p.base === 'centered' ? 'centered' : 'normal'; delete settings.presets[settings.preset]; presetUi.mode = null; selectPreset(fallback); return; }
        toggle('delete');
      },
      isBuiltin(settings.preset) ? ' disabled' : on('delete')));
  const fresh = presetUi.fresh;
  presetUi.fresh = false;
  const out = h('div', { class: 'presets' }, bar);

  // the list drops down over whatever is below it (the menu keeps its size)
  const list = h('div', { class: 'plist' + (presetUi.list ? ' open' : '') });
  for (const [id, pr] of Object.entries(settings.presets)) {
    // (the wheel icon: this HUD in the HUD wheel or not, without switching to it)
    const inWheel = hudWheelIds().includes(id);
    const wheel = h('span', { class: 'pwheel' + (inWheel ? ' on' : '') });
    wheel.append(svg(WHEEL_ICON));
    wheel.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const ids = hudWheelIds().filter((x) => x !== id);
      if (!wheel.classList.contains('on')) ids.push(id);
      settings.hudWheel = ids;
      save();
      wheel.classList.toggle('on');
      
      const hint = out.querySelector('.phint');
      if (hint) hint.textContent = wheelHint();
    });
    const item = h('button', { class: 'pitem' + (id === settings.preset ? ' active' : '') },
      h('span', { class: 'pname' }, pr.name), badge(pr.base), wheel);
    item.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (id === settings.preset) setList(false); else selectPreset(id); });
    list.append(item);
  }
  list.addEventListener('click', (e) => e.stopPropagation());
  out.append(list, h('div', { class: 'phint' }, wheelHint()));
  if (presetUi.list) setList(true);
  function setList(open) {
    presetUi.list = open;
    pick.classList.toggle('open', open);
    list.classList.toggle('open', open);
    if (open) {
      const close = (e) => { if (!list.isConnected || !presetUi.list) return cleanup(); if (e.type === 'keydown' && e.key !== 'Escape') return; if (e.type === 'keydown') e.stopPropagation(); setList(false); };
      const cleanup = () => { root.removeEventListener('click', close); window.removeEventListener('keydown', close, true); };
      setTimeout(() => { root.addEventListener('click', close); window.addEventListener('keydown', close, true); });
      setList.cleanup = cleanup;
    } else if (setList.cleanup) { setList.cleanup(); setList.cleanup = null; }
  }

  if (presetUi.mode === 'new' || presetUi.mode === 'rename') {
    const isNew = presetUi.mode === 'new';
    const input = h('input', { class: 'pinput', type: 'text', maxlength: '32', placeholder: 'Preset name', spellcheck: 'false' });
    input.value = isNew ? nextPresetName() : p.name;
    const done = () => {
      const name = input.value.trim().slice(0, 32);
      if (!name) { input.focus(); return; }
      if (isNew) {
        const id = 'p' + Date.now().toString(36);
        const from = presetUi.from;
        if (from === 'code' && !presetUi.decoded) { // no valid code yet
          const st = root.querySelector('.pstatus');
          if (st && !st.textContent) { st.className = 'pstatus bad'; st.textContent = 'Paste a share code first.'; }
          return;
        }
        const fresh = from === 'code'
          ? { ...JSON.parse(JSON.stringify(presetUi.decoded)), name }
          : from === 'copy'
            ? { ...JSON.parse(JSON.stringify(cur())), name }
            : { ...emptyPreset(), name, base: from };
        presetUi.decoded = null;
        settings.presets[id] = fresh;
        presetUi.mode = null;
        selectPreset(id);
      } else {
        cur().name = name;
        presetUi.mode = null;
        save();
        openMenu();
      }
    };
    const cancel = () => { presetUi.mode = null; openMenu(); };
    input._onEnter = done;
    input._onEscape = cancel;
    const form = h('div', { class: 'pform' }, h('div', { class: 'pformtitle' }, isNew ? 'New preset' : 'Rename preset'), input);
    if (isNew) {
      const opts = [['copy', 'Copy this one'], ['normal', 'Game\'s normal'], ['centered', 'Game\'s centered'], ['code', 'Share code']];
      const segs = h('div', { class: 'minisegs wide grid2' });
      // share code field (shown for "Share code")
      const codeIn = h('input', { class: 'pinput code', type: 'text', placeholder: 'Paste a code: TKHUD1.…', spellcheck: 'false' });
      const pasteBtn = h('button', { class: 'small' }, 'Paste');
      const status = h('div', { class: 'pstatus' });
      const codeBox = h('div', { class: 'pcode' + (presetUi.from === 'code' ? '' : ' hidden') }, h('div', { class: 'prow' }, codeIn, pasteBtn), status);
      let typedName = false;
      input.addEventListener('input', () => {
        typedName = true;
        if (input.value.includes(SHARE_PREFIX)) { // pasted the code into the name field
          codeIn.value = input.value; input.value = nextPresetName(); typedName = false;
          choose('code'); check(); codeIn.focus();
        }
      });
      let seq = 0;
      const check = async () => {
        const my = ++seq;
        presetUi.decoded = null;
        status.className = 'pstatus';
        status.textContent = '';
        if (!codeIn.value.trim()) return;
        try {
          const pr = await decodePreset(codeIn.value);
          if (my !== seq) return;
          presetUi.decoded = pr;
          status.className = 'pstatus ok';
          status.textContent = '✓ ' + shareSummary(pr);
          if (!typedName) input.value = uniqueName(pr.name);
        } catch (err) {
          if (my !== seq) return;
          status.className = 'pstatus bad';
          status.textContent = err.message;
        }
      };
      codeIn.addEventListener('input', check);
      codeIn._onEnter = () => done();
      codeIn._onEscape = () => cancel();
      pasteBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        try { codeIn.value = await ipcRenderer.invoke('tk:paste'); } catch {}
        check();
      });
      const choose = (val) => {
        presetUi.from = val;
        for (const x of segs.children) x.classList.toggle('active', x._val === val);
        codeBox.classList.toggle('hidden', val !== 'code');
        if (val === 'code') setTimeout(() => codeIn.focus(), 0);
      };
      for (const [val, text] of opts) {
        const b = h('button', { class: 'miniseg' + (presetUi.from === val ? ' active' : '') }, text);
        b._val = val;
        b.addEventListener('click', (e) => { e.preventDefault(); choose(val); });
        segs.append(b);
      }
      form.append(h('div', { class: 'pformlabel' }, 'Start from'), segs, codeBox);
    }
    const ok = h('button', { class: 'primary small' }, isNew ? 'Create' : 'Save');
    ok.addEventListener('click', (e) => { e.preventDefault(); done(); });
    const no = h('button', { class: 'small' }, 'Cancel');
    no.addEventListener('click', (e) => { e.preventDefault(); cancel(); });
    form.append(h('div', { class: 'pformbtns' }, no, ok));
    out.append(form);
    setTimeout(() => { input.focus(); input.select(); }, 0);
  }

  if (presetUi.mode === 'share') {
    const codeOut = h('input', { class: 'pinput code', type: 'text', readonly: 'readonly', spellcheck: 'false', value: '…' });
    const note = h('div', { class: 'pstatus' });
    const copy = () => { ipcRenderer.send('tk:copy', codeOut.value); note.className = 'pstatus ok'; note.textContent = '✓ Copied. Others paste it under + → Share code.'; codeOut.select(); };
    encodePreset(p).then((code) => { codeOut.value = code; copy(); }).catch(() => { note.className = 'pstatus bad'; note.textContent = 'Could not make a code.'; });
    codeOut.addEventListener('focus', () => codeOut.select());
    const close = () => { presetUi.mode = null; openMenu(); };
    codeOut._onEscape = close;
    codeOut._onEnter = close;
    const again = h('button', { class: 'small' }, 'Copy again');
    again.addEventListener('click', (e) => { e.preventDefault(); copy(); });
    const ok = h('button', { class: 'primary small' }, 'Done');
    ok.addEventListener('click', (e) => { e.preventDefault(); close(); });
    out.append(h('div', { class: 'pform' }, h('div', { class: 'pformtitle' }, `Share "${p.name}"`),
      h('div', { class: 'hint2' }, 'This code holds the layout: which game interface it builds on, what\'s hidden, and where everything is and how big. It fits other screen sizes too.'),
      codeOut, note, h('div', { class: 'pformbtns' }, again, ok)));
  }

  if (presetUi.mode === 'delete') {
    const yes = h('button', { class: 'danger armed small' }, 'Delete');
    yes.addEventListener('click', (e) => {
      e.preventDefault();
      const fallback = p.base === 'centered' ? 'centered' : 'normal';
      delete settings.presets[settings.preset];
      presetUi.mode = null;
      selectPreset(fallback);
    });
    const no = h('button', { class: 'small' }, 'Cancel');
    no.addEventListener('click', (e) => { e.preventDefault(); presetUi.mode = null; openMenu(); });
    out.append(h('div', { class: 'pform' }, h('div', { class: 'pformtitle' }, `Delete "${p.name}"?`),
      h('div', { class: 'hint2' }, 'Its positions, sizes and hidden elements are removed.'), h('div', { class: 'pformbtns' }, no, yes)));
  }
  const form = out.querySelector('.pform');
  if (form) {
    form.classList.add('float');
    if (fresh) form.classList.add('enter');
    form.addEventListener('click', (e) => e.stopPropagation());
    if (presetUi.mode === 'share' || presetUi.mode === 'delete') {
      // these hold nothing typed: a click elsewhere (or Esc) closes them
      const close = (e) => {
        if (!form.isConnected) return cleanup();
        if (e.type === 'keydown' && e.key !== 'Escape') return;
        if (e.type === 'click' && bar.contains(e.composedPath()[0])) return; // the buttons handle themselves
        cleanup(); presetUi.mode = null; openMenu();
      };
      const cleanup = () => { root.removeEventListener('click', close); window.removeEventListener('keydown', close, true); };
      setTimeout(() => { root.addEventListener('click', close); window.addEventListener('keydown', close, true); });
    }
  }
  return out;
}

/** The F8 menu can be dragged by its title; double-click the title to put it back. */
function makeMenuDraggable(p) {
  const title = p.querySelector('h1');
  const place = (x, y) => {
    const r = p.getBoundingClientRect();
    x = clamp(x, 0, Math.max(0, innerWidth - r.width));
    y = clamp(y, 0, Math.max(0, innerHeight - 40));
    Object.assign(p.style, { left: x + 'px', top: y + 'px', transform: 'none' });
    return { x: Math.round(x), y: Math.round(y) };
  };
  if (settings.menu) place(settings.menu.x, settings.menu.y);
  fitMenu(p);
  // (a page / section of another height, the window resized: fitted again)
  // (each redraw builds a new panel: the old one's watcher goes with it)
  const ro = new ResizeObserver(() => { if (p.isConnected) fitMenu(p); else ro.disconnect(); });
  ro.observe(p);
  title.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    p.classList.add('dragging');
    const r = p.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    title.setPointerCapture(e.pointerId);
    const move = (ev) => { settings.menu = place(ev.clientX - dx, ev.clientY - dy); };
    const up = () => { p.classList.remove('dragging'); title.removeEventListener('pointermove', move); title.removeEventListener('pointerup', up); fitMenu(p); save(); };
    title.addEventListener('pointermove', move);
    title.addEventListener('pointerup', up);
  });
  title.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    settings.menu = null;
    Object.assign(p.style, { left: '', top: '', transform: '' });
    fitMenu(p);
    save();
  });
}
/*
 * The menu kept inside the window: your spot (settings.menu, or the default 64px from the top), moved up / left only
 * as far as a taller page needs (never above 8px); back at your spot once there's room. Not while being dragged.
 */
const MENU_TOP = 64;
function fitMenu(p) {
  if (!p || !p.isConnected || p.classList.contains('dragging')) return;
  const r = p.getBoundingClientRect();
  const top = Math.round(Math.max(8, Math.min(settings.menu ? settings.menu.y : MENU_TOP, innerHeight - r.height - 8)));
  if (p.style.top !== `${top}px`) p.style.top = `${top}px`;
  if (settings.menu) {
    const left = Math.round(Math.max(0, Math.min(settings.menu.x, innerWidth - r.width)));
    if (p.style.left !== `${left}px`) p.style.left = `${left}px`;
  }
}
window.addEventListener('resize', () => { if (panel) fitMenu(panel); });

/** After switching custom on/off or changing preset: apply everything now. */
function applyAll() {
  applyCss();
  for (const el of ELEMENTS) if (el.visibility) hud.applyVisibility(el.id);
  hud.requestRebuild(); // also re-reads the centered/normal choice
  lockGameToggle();
  save();
}

/*
 * Greys out the game's own "Battle interface in the center of the screen"
 * option while the custom interface decides it. (Clicking it would have no
 * effect anyway.) Found by its English label; in other languages it simply
 * stays as it is.
 */
const GAME_TOGGLE_LABELS = ['Battle interface in the center of the screen', 'Battle interface size'];
function lockGameToggle() {
  for (const el of document.querySelectorAll('[data-tk-locked]')) {
    if (!settings.custom) { el.removeAttribute('data-tk-locked'); el.removeAttribute('title'); el.querySelectorAll(':scope > [data-tk-lockinf]').forEach((x) => x.remove()); }
  }
  if (!settings.custom || !document.body) return;
  // labels as the game's settings screen shows them (in your language), plus English
  const labels = new Set([hud._labels.centered, hud._labels.uiSize, ...GAME_TOGGLE_LABELS].filter(Boolean));
  for (const label of labels) {
    // elements with a text of their own equal to the label (the size label also holds "(75%)")
    const found = document.evaluate(`//*[text()[normalize-space(.)=${xpathString(label)}]]`,
      document.body, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < found.snapshotLength; i++) {
      let row = found.snapshotItem(i);
      if (row.closest('#tk-hud-ui')) continue;
      for (let up = 0; up < 5 && row.parentElement; up++) {
        row = row.parentElement;
        if (row.querySelector('input, [role="switch"], [role="slider"], [class*="witch"], [class*="oggle"], [class*="heckbox"], [class*="lider"]')) break;
      }
      if (!row.hasAttribute('data-tk-locked')) {
        row.setAttribute('data-tk-locked', '');
        if (getComputedStyle(row).position === 'static') row.style.position = 'relative';
        // (a click anywhere on the greyed row: its i shows why for a few seconds, as F8's "updates paused")
        row.addEventListener('click', (e) => {
          const i = row.querySelector(':scope > [data-tk-lockinf]');
          if (!i || !row.hasAttribute('data-tk-locked')) return;
          e.preventDefault(); e.stopPropagation();
          i.classList.add('show');
          clearTimeout(i._t);
          i._t = setTimeout(() => i.classList.remove('show'), 4000);
        }, true);
      }
      lockInfo(row, found.snapshotItem(i));
    }
  }
}
/** The i right after a locked row's label (placed by the label's own text, so it sits there in any language). */
const LOCK_WHY = 'Set by your custom battle interface (F8 › Battle HUD): it decides where the HUD sits and how big it is. Turn that off to use these.';
function lockInfo(row, label) {
  let i = row.querySelector(':scope > [data-tk-lockinf]');
  if (!i) {
    i = document.createElement('span');
    i.setAttribute('data-tk-lockinf', '');
    i.setAttribute('data-tip', LOCK_WHY);
    i.textContent = 'i';
    row.append(i);
  }
  // (right after the label's own text, not its box: the size label's box is as wide as the row)
  const range = document.createRange();
  range.selectNodeContents(label);
  const t = range.getBoundingClientRect(), r = row.getBoundingClientRect();
  if (!t.width || !r.width) return;
  const fs = parseFloat(getComputedStyle(label).fontSize) || 16;
  const left = `${Math.round(t.right - r.left + fs * 0.5)}px`, top = `${Math.round(t.top - r.top + t.height / 2)}px`;
  if (i.style.left !== left) i.style.left = left;
  if (i.style.top !== top) i.style.top = top;
}

// ------------------------------------------------------------ menu key
/*
 * The key(s) that open this menu, set like the game's own keys: an extra row
 * at the end of the game's settings › Controls, built from the game's own row
 * (same look). Up to three keys, with Ctrl/Alt/Shift if wanted. The main
 * process catches them before the game; this side tells it when a text field
 * has focus (so a letter key still types) and when a slot waits for a key.
 */
const MENU_KEY_DEFAULT = [{ code: 'F8' }, null, null];
const KEY_NAMES = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', PageUp: 'PgU', PageDown: 'PgDn',
  Tab: 'TAB', ShiftLeft: 'L Shift', ShiftRight: 'R Shift', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl', AltLeft: 'L Alt', AltRight: 'R Alt',
  Escape: 'Esc', Backspace: 'Backspace', Delete: 'Del', Insert: 'Ins', Enter: 'Enter', CapsLock: 'Caps' };
function keyText(k) {
  if (!k) return '';
  let c = KEY_NAMES[k.code] || k.code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num');
  // ("Shift+F10", "Ctrl+F": his choice over the game's "CTRL Backslash")
  return [k.ctrl && 'Ctrl', k.alt && 'Alt', k.shift && 'Shift', c].filter(Boolean).join('+');
}
function menuKeyText() {
  return keyText(settings.menuKeys.find(Boolean)) || 'no key';
}
const sameKeys = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// text fields: a bound letter key must still type there
(() => {
  const isText = (el) => el && (el.isContentEditable || (el.tagName === 'TEXTAREA') ||
    (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|color|file)$/i.test(el.type)));
  let last = false;
  const tell = () => {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    const now = isText(el);
    if (now !== last) { last = now; ipcRenderer.send('tk:typing', now); }
  };
  document.addEventListener('focusin', tell, true);
  document.addEventListener('focusout', () => setTimeout(tell, 0), true);
})();

// ------------------------------------------------------------ flag return timers
/*
 * CTF: while a team's flag lies dropped, a countdown (30 s, after which the
 * game returns it) next to that team's score box. It starts when the flag goes
 * from carried to dropped and disappears as soon as the game reports it picked
 * up or back at base. Two HUD elements (blue / red): in the editor they can be
 * moved and resized like the others (and snap to each other); while editing
 * they show as a preview. Their own place is next to their score box, so they
 * go along when the score panel is moved.
 */
const FLAG_RETURN_S = 30;
const flagTimerEls = {};
function flagTimerEl(side) {
  let el = flagTimerEls[side];
  if (el && el.isConnected) return el;
  if (!document.getElementById('tk-flagtimer-css')) {
    const st = document.createElement('style');
    st.id = 'tk-flagtimer-css';
    st.textContent = `
.tk-flagtimer{position:fixed;left:0;top:0;z-index:2147482990;pointer-events:none;display:none;align-items:center;gap:.32em;
  padding:.16em .5em .16em .22em;border-radius:.5em;background:rgba(0,0,0,.38);white-space:nowrap;
  font-family:'RubikRegular','Rubik','Segoe UI',Arial,sans-serif;font-weight:700;line-height:1;font-variant-numeric:tabular-nums;color:var(--c)}
.tk-flagtimer.on{display:flex}
.tk-flagtimer svg{width:1.2em;height:1.2em;transform:rotate(-90deg);flex:none}
.tk-flagtimer circle{fill:none;stroke-width:3.2}
.tk-flagtimer .trk{stroke:rgba(255,255,255,.14)}
.tk-flagtimer .arc{stroke:var(--c);stroke-linecap:round}
.tk-flagtimer .num{min-width:1.15em;text-align:right}
.tk-flagtimer.urgent .num{animation:tkft .45s ease-in-out infinite alternate}
.tk-flagtimer.preview{opacity:.8}
@keyframes tkft{to{color:#fff}}`;
    (document.head || document.documentElement).append(st);
  }
  el = document.createElement('div');
  el.id = `tk-flagtimer-${side}`;
  el.className = 'tk-flagtimer';
  el.style.setProperty('--c', side === 'blue' ? 'rgb(64,170,255)' : 'rgb(255,82,82)');
  el.innerHTML = '<svg viewBox="0 0 20 20"><circle class="trk" cx="10" cy="10" r="8"/><circle class="arc" cx="10" cy="10" r="8" pathLength="100" stroke-dasharray="100" stroke-dashoffset="0"/></svg><span class="num">30</span>';
  (document.body || document.documentElement).append(el);
  flagTimerEls[side] = el;
  return el;
}
/*
 * Is the battle visible at this point, or is a game screen (settings, garage,
 * chat log, ...) over it? On top there must be the battle canvas or a part of
 * the battle's own interface. Checked a few times a second per spot.
 */
const coverCache = new Map();
function coveredAt(x, y) {
  const key = `${Math.round(x / 8)},${Math.round(y / 8)}`;
  const now = performance.now();
  const c = coverCache.get(key);
  if (c && now - c.at < 200) return c.v;
  let v = false;
  if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight) {
    // top to bottom: invisible layers don't count; the battle (canvas or its own
    // interface) means visible; anything with a real background means covered
    for (const e of document.elementsFromPoint(x, y)) {
      // (menus opened during a battle live inside the battle's own page, so only the canvas counts)
      if (e.tagName === 'CANVAS' || e === document.body || e === document.documentElement) break;
      if (e.id === 'tk-hud-ui') { v = true; break; } // our own menu / editor over it
      const cs = getComputedStyle(e);
      const bg = cs.backgroundColor.match(/[\d.]+/g);
      const alpha = bg ? (bg.length > 3 ? +bg[3] : 1) : 0;
      if (cs.visibility !== 'hidden' && +cs.opacity > 0.3 && (alpha > 0.3 || cs.backgroundImage !== 'none')) { v = true; break; }
    }
  }
  if (coverCache.size > 64) coverCache.clear();
  coverCache.set(key, { v, at: now });
  return v;
}

function blLoaded(store) {
  try { return !!(window.__tkNav && store && window.__tkNav.loaded(store)); } catch (e) { return false; }
}

/** A game number that may be a Kotlin Long (two 32-bit halves) as a plain number. */
function longNum(v) {
  if (typeof v === 'number') return v;
  if (!v || typeof v !== 'object') return null;
  const parts = Object.values(v).filter((x) => typeof x === 'number');
  if (parts.length !== 2) return null;
  return parts[1] * 4294967296 + (parts[0] >>> 0);
}

/** Milliseconds until the AFK kick while paused, 0 if not paused, null if not known. */
/** The battle's pause menu is on screen. */
function pauseMenuUp() {
  return [...document.querySelectorAll('[class*="BattlePauseMenuComponentStyle-"]')].some((x) => x.getClientRects().length && x.getBoundingClientRect().width > 0);
}
function afkLeft(store) {
  try {
    const nav = window.__tkNav;
    const end = longNum(nav && nav.afk(store || hud._blStore || hud._store));
    if (end == null || end < 1e12) return null;
    const left = end - Date.now();
    return left > 0 && left < 3600e3 ? left : 0;
  } catch (e) { return null; }
}

/**
 * Joining from the battle list during a battle: the server refuses the game's Fight while
 * you're in a battle, so it's held back, the battle is left the way the pause menu's
 * "Leave the battle" does it, and once the lobby has that battle again it's sent.
 */
function hookJoin(store) {
  const nav = window.__tkNav;
  if (!nav || !nav.fightId || !store || store.__tkJoinHook || typeof store.cas !== 'function') return;
  const orig = store.cas;
  store.cas = function (a) {
    try {
      // while joining from a battle, the lobby selecting the battle you left shows your target instead
      if (hud._joinTarget != null && nav.selectId && a) {
        const sid = nav.selectId(a);
        if (sid != null && !nav.sameId(sid, hud._joinTarget)) return orig.call(this, nav.select(hud._joinTarget));
      }
      const id = a && nav.fightId(a);
      if (id != null && hud._blOn && nav.inBattle(store)) { joinAfterLeaving(store, a, id, orig); return undefined; }
    } catch (e) { hud.warn('join', e); }
    return orig.apply(this, arguments);
  };
  store.__tkJoinHook = true;
}

function joinAfterLeaving(store, fight, id, dispatch) {
  const nav = window.__tkNav;
  if (hud._joining) return;
  hud._joinTarget = id;
  try { dispatch.call(store, nav.leave()); } catch (e) { hud.warn('leave for join', e); hud._joinTarget = null; toast('Couldn\u2019t leave the battle', 4000); return; }
  const started = Date.now();
  let readySince = 0, joinedAt = 0;
  const done = () => { clearInterval(hud._joining); hud._joining = null; hud._joinTarget = null; };
  // out of the battle, the game selects the battle you left: keep the one you're joining
  const keepSelection = () => {
    try {
      if (nav.select && !nav.inBattle(store) && nav.hasBattle(store, id) && !nav.selected(store, id)) dispatch.call(store, nav.select(id));
    } catch (e) { /* not there yet */ }
  };
  hud._joining = setInterval(() => {
    keepSelection();
    if (joinedAt) {
      if (Date.now() - joinedAt > 2500) done();
      return;
    }
    let ready = false;
    try { ready = !nav.inBattle(store) && nav.loaded(store) && nav.hasBattle(store, id); } catch (e) { ready = false; }
    if (ready) {
      readySince = readySince || Date.now();
      if (Date.now() - readySince > 800) { // settled in the lobby
        joinedAt = Date.now();
        try { dispatch.call(store, fight); } catch (e) { hud.warn('join after leaving', e); }
      }
    } else readySince = 0;
    if (hud._joining && !joinedAt && Date.now() - started > 20000) {
      done();
      toast('Couldn\u2019t join: the lobby didn\u2019t load in time', 5000);
    }
  }, 150);
}

/**
 * Opens the battle list on a battle (from a friend / the players' menu): its format tab, the
 * battle selected, the list; the way the game's own format tiles open it. During a battle the
 * list opens on top (patch battleList), and joining goes through hookJoin like there.
 */
function goToBattle(store, b) {
  const nav = window.__tkNav;
  if (!nav || !store || !b) return;
  hud._blStore = store;
  hookJoin(store); hookJoin(hud._store);
  try {
    store.cas(nav.selectFormat(b.format));
    store.cas(nav.select(b.battle));
    store.cas(nav.list());
  } catch (e) { hud.warn('go to battle', e); }
}

/*
 * The battle list opened from a battle (pause menu, 0.2.10, his wish): on the battle you're in, its format tab and the
 * battle selected (as goToBattle does), then scrolled into view once the list shows it. Matchmaking battles are never in
 * the list: then the list as before.
 */
function blOpenOnMine(store) {
  const nav = window.__tkNav;
  let mine = null;
  try {
    const s = nav.matchSnap && nav.matchSnap(store);
    const hex = s && longHex(s.battle);
    if (hex && nav.allBattles) mine = (nav.allBattles(store) || []).find((b) => longHex(b.battle) === hex) || null;
  } catch (e) { mine = null; }
  if (mine) {
    try { store.cas(nav.selectFormat(mine.format)); store.cas(nav.select(mine.battle)); } catch (e) { hud.warn('battle list on your battle', e); mine = null; }
  }
  store.cas(nav.list());
  if (mine) blRevealSelected();
}
/*
 * Out of the battle while its battle list was up (0.2.14, his wish): left with the bar's leave button or kicked for being
 * AFK, the in-battle list stayed in its "over a battle" state (Back to the battle, its bar) in the lobby. While that list
 * is up, the battle you're in is kept; the moment it's gone: the in-battle mode ends, and once the lobby has the battle
 * list (asked for after 1 s if it hasn't), the lobby's own battle list opens on that battle's tab with it selected and
 * scrolled to (the battle itself may be gone: then just the list). Not when you left to join another battle (the join
 * takes it from there), not when you went back to the battle (forgotten then).
 */
function blLeaveWatch() {
  const nav = window.__tkNav, store = hud._blStore || lobbyStore();
  if (!nav || !store || !nav.inBattle) return;
  let inB = false;
  try { inB = !!nav.inBattle(store); } catch (e) { return; }
  if (inB) {
    hookModals(store);
    // (another lobby screen over the battle: friends list, clan, garage, settings ... (0.2.19, his find: an AFK kick in
    // the friends list went unseen, its back then went to the gone battle: a white screen). The battle is kept as with the
    // battle list; out of it, the same way out: the battle list on it, the screen history emptied, the kick box shown)
    let scr = '';
    try { scr = gameScreen(lobbyStore()); } catch (e) { scr = ''; }
    if (!hud._blOn && scr && !/^Battle/.test(scr)) {
      try {
        const s = nav.matchSnap && nav.matchSnap(store);
        if (s && s.battle != null) hud._blLeft = { hex: longHex(s.battle), at: 0, asked: false, off: 0, covered: scr };
      } catch (e) { /* next tick */ }
      return;
    }
    // (the list closed while still in the battle: back to it, the battle forgotten after 1.5 s. Not at once: kicked for
    // being AFK, the game closes the list a moment before the battle is over, and that kick went unnoticed)
    if (!hud._blOn) {
      const L0 = hud._blLeft;
      if (L0 && !L0.off) L0.off = Date.now();
      // (AFK: still in the battle 5 s after the time ran out: no kick came, the client leaves)
      if (L0 && L0.afk && !L0.forced && Date.now() - L0.off > 5000) { L0.forced = true; blLeaveNow('AFK, no kick came'); }
      if (L0 && Date.now() - L0.off > (L0.afk ? 15000 : 1500)) hud._blLeft = null;
      return;
    }
    const L1 = hud._blLeft;
    if (L1 && L1.afk) {
      // (AFK with the list up: no kick 5 s after the battle came out of the background: the client leaves)
      if (!L1.forced && L1.afkAt && Date.now() - L1.afkAt > 5000) { L1.forced = true; blLeaveNow('AFK, no kick came'); }
      return;
    }
    try {
      const s = nav.matchSnap && nav.matchSnap(store);
      if (s && s.battle != null) hud._blLeft = { hex: longHex(s.battle), at: 0, asked: false, off: 0 };
    } catch (e) { /* next tick */ }
    return;
  }
  const L = hud._blLeft;
  if (!L) return;
  if (hud._joining || hud._joinTarget != null) { hud._blLeft = null; return; }
  if (!L.at) {
    L.at = Date.now();
    try { hud.battleScreen(false); } catch (e) { /* its bar goes with the next tick */ }
  }
  let loaded = false;
  try { loaded = !!nav.loaded(store); } catch (e) { loaded = false; }
  if (!loaded) {
    if (!L.asked && Date.now() - L.at > 1000) { L.asked = true; try { nav.request(store); } catch (e) { hud.warn('battle list after leaving', e); } }
    if (Date.now() - L.at > 15000) hud._blLeft = null; // (no list came: left where the game put you)
    return;
  }
  // (settled in the lobby first: the game's own way back there comes after the exit. Out from under another screen: as
  // soon as the game has left that screen (its own way back done), at most the same 0.8 s)
  let moved = false;
  if (L.covered) { try { moved = gameScreen(store) !== L.covered; } catch (e) { moved = false; } }
  if (!moved && Date.now() - L.at < 800) return;
  hud._blLeft = null;
  let b = null;
  try { b = L.hex && nav.allBattles ? (nav.allBattles(store) || []).find((x) => longHex(x.battle) === L.hex) || null : null; } catch (e) { b = null; }
  // (the game itself takes you to its battle list after a leave / an AFK kick (with its "removed from battle due to
  // inactivity" box over it): then only the battle selected and scrolled to; opening the list again closed that box)
  let onList = false;
  try { onList = gameScreen(store) === 'Lobby.Battles.List'; } catch (e) { onList = false; }
  try {
    if (b) { store.cas(nav.selectFormat(b.format)); store.cas(nav.select(b.battle)); }
    // (out from under another screen: always anew, so the history is emptied even when the game showed its list itself)
    if (!onList || L.covered) {
      // (the history emptied first (patch resetBack): its back no longer goes to the gone battle (a white screen))
      const box = hud._modal && hud._modal.at > L.at - 6000 ? hud._modal : null;
      if (window.__tkResetBack) window.__tkResetBack(store);
      store.cas(nav.list());
      // (a GoTo closes the game's boxes: the kick box that came with the exit shown again, unless it's still there)
      if (box) setTimeout(() => modalBack(store, box), 150);
    }
    if (b) blRevealSelected();
    ipcRenderer.send('tk:log', `battle list after leaving the battle${b ? ': on it' : ' (the battle is gone)'}${onList ? ' (the game showed it already)' : ''}`);
  } catch (e) { hud.warn('battle list after leaving', e); }
}
setInterval(() => { try { blLeaveWatch(); } catch (e) { /* next tick */ } }, 200);
/** The game's boxes (alerts) on the lobby store, the last one kept (AddModal(screenId=StandardAlert(...)): its action). */
function hookModals(store) {
  if (!store || store.__tkModalHook || typeof store.cas !== 'function') return;
  const orig = store.cas;
  store.cas = function (a) {
    try {
      if (a && typeof a === 'object' && !hud._modalBusy) {
        const str = String(a);
        if (str.startsWith('AddModal(') && /Alert\(/.test(str)) { hud._modal = { a, at: Date.now(), str }; setTimeout(kickFront, 0); }
      }
    } catch (e) { /* only the note */ }
    return orig.apply(this, arguments);
  };
  store.__tkModalHook = true;
}
/*
 * A game box while a lobby screen covers your battle (his test: the AFK kick's "removed from battle" showed over Invite
 * friends, but the game still had you in the battle a minute later: a battle behind a lobby screen is in the background
 * and its server messages wait, the exit too; going back to it then = a white screen). The battle brought to the front
 * once (the game's own "leave background", patch battleFront): what waits goes through, the exit takes you out, and
 * blLeaveWatch opens the battle list. No kick behind the box: the battle just runs on behind the screen until the next
 * change of screen.
 */
function kickFront() {
  if (!accInBattle() || hud._blOn || !window.__tkBattleFront) return;
  let scr = '';
  try { scr = gameScreen(lobbyStore()); } catch (e) { return; }
  if (!scr || /^Battle/.test(scr)) return;
  try { window.__tkBattleFront(); } catch (e) { hud.warn('kick: battle to the front', e); return; }
  // (his test: brought to the front, the game still had you in the battle a minute later: the server's kick only removes
  // you there. When the game's own AFK time has run out (the box is the kick, no other one), the game's leave (the pause
  // menu's) runs; blLeaveWatch then opens the battle list)
  const afk = afkLeft(hud._store);
  if (afk !== 0) return;
  // (at once (his wish: the screen closed late); then the way out checked every 50 ms instead of the 200 ms tick)
  blLeaveNow('AFK kick while another screen was over the battle');
  let n = 0;
  const fast = () => { try { blLeaveWatch(); } catch (e) { /* the tick */ } if (hud._blLeft && ++n < 60) setTimeout(fast, 50); };
  setTimeout(fast, 50);
}
/** A kept box shown again when the screen state no longer has it (the client's own GoTo closed it). */
function modalBack(store, box) {
  try {
    const f = store.bas_1;
    const ms = f && Object.values(f).find((v) => v && typeof v === 'object' && String(v).startsWith('ModalScreen('));
    const inner = box.str.slice('AddModal(screenId='.length, -1);
    if (ms && String(ms).includes(inner)) return;
    hud._modalBusy = true;
    try { store.cas(box.a); } finally { hud._modalBusy = false; }
  } catch (e) { hud.warn('kick box', e); }
}
/** The selected battle scrolled into view, as soon as the list has drawn it (up to 3 s). */
// (0.2.14: kept in view for 2 s after it showed: the list goes on changing after it came (the client's map sort moves
// the rows a moment later, rows come in): scrolled to once, it ended up out of view. Stops at the first wheel, key or
// click of yours)
function blRevealSelected() {
  const started = performance.now();
  let found = 0, stop = false;
  const mine = () => { stop = true; };
  for (const t of ['wheel', 'keydown', 'pointerdown']) window.addEventListener(t, mine, { capture: true, once: true });
  const done = () => { for (const t of ['wheel', 'keydown', 'pointerdown']) window.removeEventListener(t, mine, { capture: true }); };
  const step = () => {
    if (stop) { done(); return; }
    const f = blItems();
    const sel = f && f.items.find(blIsSelected);
    const now = performance.now();
    if (sel) {
      if (!found) found = now;
      try {
        if (f.tiles) sel.scrollIntoView({ block: 'nearest', inline: 'center' });
        else if (!blRowShown(sel)) blScrollTo(sel, f.items);
      } catch (e) { /* stays where it is */ }
    }
    if ((found && now - found < 2000) || (!found && now - started < 3000)) requestAnimationFrame(step); else done();
  };
  requestAnimationFrame(step);
}
/** A list row fully inside its scrolling box (not under the table's header). */
function blRowShown(row) {
  let box = row.parentElement;
  for (; box && box !== document.body; box = box.parentElement) {
    const oy = getComputedStyle(box).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && box.scrollHeight > box.clientHeight + 1) break;
  }
  if (!box || box === document.body) return true;
  const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
  let top = b.top + box.clientTop;
  const head = box.querySelector('.ProBattlesComponentStyle-cellPlayers.ProBattlesComponentStyle-alignment');
  if (head) { const h = head.parentElement.getBoundingClientRect(); if (h.top <= top + 2 && h.bottom > top) top = h.bottom; }
  return r.top >= top - 1 && r.bottom <= b.top + box.clientTop + box.clientHeight + 1;
}

/** A Kotlin Long (two 32-bit halves) as the game writes it in hex (friend rows' ids). */
function longHex(v) {
  if (typeof v === 'number') return v.toString(16);
  if (!v || typeof v !== 'object') return null;
  const p = Object.values(v).filter((x) => typeof x === 'number');
  if (p.length !== 2) return null;
  return ((BigInt(p[1]) << 32n) | BigInt(p[0] >>> 0)).toString(16);
}

/*
 * Friends list: under a friend's "PRO", the map and score of their battle (from the battle
 * list, which the client loads in the background while the friends screen is up; the server
 * never tells a friend's battle otherwise). A click on it goes to the battle. Rows have the
 * friend's id (hex) as DOM id; the status box is FriendListComponentStyle-blockOnline.
 */
// (also the pause menu's "Invite friends" screen in a battle: the same rows, id = the friend's id in hex,
// its status box InvitationWindowsComponentStyle-onlineContainer = "online" + the PRO / MM label)
const FR_INVITE = '.InvitationWindowsComponentStyle-onlineContainer';
const FR_BOX = `.FriendListComponentStyle-blockOnline, ${FR_INVITE}`;
/*
 * "Press any button to start": the game skips it while window.skipEntranceAnyKey is set (main.js adds the
 * URL flag), asked every time that screen shows. With the servers down it fails, shows the screen again,
 * skips again: endlessly. The flag says "skip" for the first 3 times only, then the screen waits for a key
 * as without the flag. Back to 3 once the main menu is reached (the next disconnect gets its 3 tries).
 */
(() => {
  let val, asks = 0;
  Object.defineProperty(window, 'skipEntranceAnyKey', {
    configurable: true,
    get() {
      if (!val) return val;
      asks++;
      if (asks === 4) ipcRenderer.send('tk:log', 'start screen: skipped 3 times without getting in, waiting for a key now');
      return asks <= 3 ? val : false;
    },
    set(v) { val = v; },
  });
  hud._skipReset = () => { asks = 0; };
})();
/*
 * The game's own "Exit the game" box before a log out shows unless window.noLogoutConfirmation is set (a URL flag, read
 * each time the top bar is built). With the account switcher on, the client's own question (logoutAsk) always asks
 * instead: one box, not two in a row (0.2.15). Always, not "when the account is saved": right after a start the client
 * didn't know the account yet, and the game's box came (and the client's after it).
 */
(() => {
  let val;
  Object.defineProperty(window, 'noLogoutConfirmation', {
    configurable: true,
    // (only with the patch in (its mark): a game update breaking it brings the game's box back, never no question)
    get() { return val || (settings.accounts !== false && !!window.__tkLogoutPatched); },
    set(v) { val = v; },
  });
})();
/** Who is logged in here ({ key, name }), straight from the game (the account switcher's hud._accMe comes a tick later). */
function accNow() {
  try {
    const nav = window.__tkNav, store = lobbyStore();
    const me = nav && nav.me && store ? nav.me(store) : null;
    if (me) return { key: longHex(me.id) || String(me.id), name: String(me.name || '') };
  } catch (e) { /* not yet */ }
  return hud._accMe || null;
}
function friendsTick() {
  // (in the main menu: the start screen's 3 automatic tries are back for the next disconnect)
  if (hud._skipReset && document.querySelector(`.${MS}playButtonContainer`)) hud._skipReset();
  try { matchTick(); } catch (e) { hud.warn('match history', e); }
  try { friendLines(); } catch (e) { hud.warn('friend battles', e); }
  // (in a battle with the pause menu up: the battle list already, for its Invite friends screen)
  try { const nav = window.__tkNav, s = lobbyStore(); if (nav && s && nav.inBattle) askListInvite(nav, s); } catch (e) { hud.warn('battle list request (pause)', e); }
  listTick();
  setTimeout(friendsTick, 1000);
}
/** The battle list's own parts (columns, friend counts): every second and right after the list changes. */
function listTick() {
  try { darkBg(); } catch (e) { hud.warn('darker background', e); }
  try { settingsOverlay(); } catch (e) { hud.warn('settings over the main menu', e); }
  try { linkBox(); } catch (e) { hud.warn('battle link box', e); }
  try { learnTabs(); } catch (e) { hud.warn('battle list tabs', e); }
  try { learnModes(); } catch (e) { hud.warn('modes page', e); }
  try { readPickWindow(); } catch (e) { hud.warn('play window names', e); }
  try { playQuick(); } catch (e) { hud.warn('play buttons', e); }
  try { playFavourite(); } catch (e) { hud.warn('favourite button', e); }
  // (after the quick buttons: the link field goes under them, the history button above the news)
  try { menuLinkBox(); } catch (e) { hud.warn('menu link box', e); }
  try { historyButton(); } catch (e) { hud.warn('match history button', e); }
  try { accCapture(); accButton(); } catch (e) { hud.warn('account switcher', e); }
  try { loginBack(); } catch (e) { hud.warn('2FA back', e); }
  try { topClock(); } catch (e) { hud.warn('top bar clock', e); }
  try { tweakedPlank(); } catch (e) { hud.warn('tweaked plank', e); }
  try { profileName(); } catch (e) { hud.warn('profile name', e); }
  try { profileManager(); profileManagerAhead(); } catch (e) { hud.warn('profile manager', e); }
  try { optionsAllLinks(); } catch (e) { hud.warn('battle creation all on/off', e); }
  try { newsCorners(); } catch (e) { hud.warn('news corners', e); }
  try { listHoverFix(); } catch (e) { hud.warn('battle list hover', e); }
  try { presetButton(); } catch (e) { hud.warn('battle presets', e); }
  try { if (document.querySelector(FR_BOX)) friendLines(); } catch (e) { hud.warn('friend battles', e); }
  try { preloadList(); } catch (e) { hud.warn('battle list preload', e); }
  // (a paint picked by the client: the game's rarity restore stays off until the garage is left (patch paintRarity))
  if (window.__tkPaintPick && !document.querySelector('.GarageCommonStyle-garageContainer, .GarageMenuComponentStyle-garageMenuContainer')) window.__tkPaintPick = 0;
  try { garageBar(); } catch (e) { hud.warn('garage bar', e); }
  try { paintsCard(); } catch (e) { hud.warn('paints card', e); }
  try { garageSearch(); } catch (e) { hud.warn('garage search', e); }
  try { altSearch(); } catch (e) { hud.warn('augment search', e); }
  try { listColumns(); } catch (e) { hud.warn('battle list columns', e); }
  try { listFriends(); } catch (e) { hud.warn('battle list friends', e); }
  try { numKeyTick(); } catch (e) { hud.warn('number keys', e); }
  try { footerTick(); } catch (e) { hud.warn('footer buttons', e); }
  try { mmSearchTick(); } catch (e) { hud.warn('Esc ends the search', e); }
  try { copyLinkBadge(); } catch (e) { hud.warn('copy link key', e); }
}
let listTickQueued = false;
function watchList() {
  new MutationObserver(() => {
    if (listTickQueued) return;
    listTickQueued = true;
    requestAnimationFrame(() => {
      listTickQueued = false;
      // (the account button as soon as the top bar is there, on any screen)
      try { accButton(); } catch (e) { hud.warn('account switcher', e); }
      try { topClock(); } catch (e) { hud.warn('top bar clock', e); }
      try { profileName(); } catch (e) { hud.warn('profile name', e); }
      try { mmSearchTick(); } catch (e) { hud.warn('Esc ends the search', e); } // (the search notice: Esc at once)
      // (the 2FA step's Back: at once, not on the next tick; only while nobody is logged in: no cost in the lobby / battles)
      try { if (!hud._accMe || document.querySelector('[data-tk-2faback]')) loginBack(); } catch (e) { hud.warn('2FA back', e); }
      if (document.querySelector(`.${PB}battlesContainer, .${PB}scrollBattlePick, .${ANN}mainContainer, [data-tk-menulink], .${MS}playButtonContainer, [data-tk-playrow], [data-tk-presetbtn], .${BP}modeCards, ${FR_BOX}, ${MODE_CARD}, .GarageCommonStyle-garageContainer, [data-tk-gbar], [data-tk-paintbox], [data-tk-gsearch], .BattleOptionsComponentStyle-commonBlockCheckBoxCreateBattle, .SettingsComponentStyle-scrollingMenu, [data-tk-profiles], [class*="ScrollingCardsComponentStyle-"]`)) listTick();
    });
  }).observe(document.body, { childList: true, subtree: true });
  // (the window resizing changes no element, nor do the game's slide-in animations: follow them
  // too, so the client's parts land where they belong)
  const soon = () => {
    if (listTickQueued) return;
    listTickQueued = true;
    requestAnimationFrame(() => { listTickQueued = false; listTick(); });
  };
  window.addEventListener('resize', soon);
  document.addEventListener('animationend', soon, true);
  document.addEventListener('transitionend', soon, true);
}

/*
 * Battle list: how many friends are in each team, as a green person icon + number left of the
 * left team's count and right of the right team's ("[👤1] 4 VS 4 [👤1]"; in DM after the count).
 * The players cell is drawn by a component with the battle id in its props, found through
 * React's fiber on the cell (the rows themselves have no id).
 */
const FT_ICON = '<svg viewBox="0 0 24 24" width="1em" height="1em" style="display:block"><circle cx="12" cy="7.5" r="4.2" fill="currentColor"/>'
  + '<path d="M3.5 21c.6-4.6 4-7.2 8.5-7.2s7.9 2.6 8.5 7.2z" fill="currentColor"/></svg>';
function reactBattleId(el) {
  const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
  let f = k && el[k];
  for (let i = 0; f && i < 10; i++, f = f.return) {
    const p = f.memoizedProps;
    if (p && typeof p === 'object' && p.battleId != null) return p.battleId;
  }
  return null;
}
/** The pill: green person icon + white number, beside the team counts (placed by listFriends). */
function friendBadge(side, n) {
  const el = document.createElement('span');
  el.setAttribute('data-tk-ft', side);
  // sizes in em of the cell's text (the game scales its interface with the window through font sizes);
  // at a 16px cell font these are 20px high, 12px icon and number
  el.style.cssText = 'position:absolute;top:50%;transform:translateY(-50%);box-sizing:border-box;display:flex;align-items:center;'
    + 'gap:.25em;height:1.25em;padding:0 .44em 0 .31em;border-radius:.625em;white-space:nowrap;pointer-events:auto;'
    + 'background:linear-gradient(180deg,rgba(118,255,51,.22),rgba(118,255,51,.1));border:max(1px,.0625em) solid rgba(118,255,51,.45)';
  const icon = document.createElement('span');
  // (a hair higher: the icon's shoulders make it look lower than the number)
  icon.style.cssText = 'display:flex;width:.75em;height:.75em;color:#76ff33;transform:translateY(-.05em)';
  icon.innerHTML = FT_ICON.replace('width="1em" height="1em"', 'width="100%" height="100%"');
  const num = document.createElement('span');
  num.style.cssText = 'font-size:.75em;line-height:1;font-weight:700;color:#fff;font-variant-numeric:tabular-nums';
  num.textContent = String(n);
  el.append(icon, num);
  
  return el;
}
/*
 * Battle list: a field for a battle link (".../#/battle=2aaaaabafedcff8b", or just the id) between
 * the V and Q hints. Enter or the magnifier: the battle opens in the list, on its tab, selected (as
 * "Go to battle" does). The game reads such links only from the address when the page loads, so the
 * client looks the id up in the battle list (asking the server for the list when it isn't loaded).
 */
const LINK_ICON = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">'
  + '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>';
/**
 * A battle link field (input + magnifier; Enter, the magnifier or right click "Paste and go" open
 * the battle). `look`: its box style; `base`: the transform it keeps (the shake goes around it).
 */
function linkField(placeholder, look, base) {
  const box = document.createElement('div');
  box._base = base || '';
  box._placeholder = placeholder;
  box.style.cssText = `display:flex;align-items:center;box-sizing:border-box;transition:border-color .15s;${look}`;
  const input = document.createElement('input');
  input.setAttribute('data-tk-input', '');
  input.type = 'text';
  input.spellcheck = false;
  input.placeholder = placeholder;
  input.style.cssText = 'flex:1;min-width:0;height:100%;box-sizing:border-box;padding:0 .2em 0 .7em;border:0;outline:0;background:transparent;'
    + 'color:#fff;font:inherit;font-size:.85em';
  const go = document.createElement('button');
  go.type = 'button';
  go.style.cssText = 'flex:none;width:2em;height:100%;padding:0 .45em;border:0;background:transparent;color:rgba(255,255,255,.8);cursor:pointer;display:flex;align-items:center';
  go.innerHTML = LINK_ICON;
  const run = () => openBattleLink(input.value, box);
  input._onEnter = run;
  input._onEscape = () => { input.value = ''; input.blur(); };
  go.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); run(); });
  box.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); linkMenu(e.clientX, e.clientY, input, run); });
  for (const t of ['mousedown', 'pointerdown', 'click']) box.addEventListener(t, (e) => e.stopPropagation());
  box.append(input, go);
  return box;
}
/*
 * Main menu: the same field under the quick buttons below PLAY, as wide as them (the menu list moves
 * down for it, see playQuick). Without the quick buttons: right above the announcements banner.
 * In the look of the menu's dark panels, fixed to the screen.
 */
const ANN = 'AnnouncementHomeScreenComponentStyle-';
const menuLinkOn = () => settings.battleLink !== false && !!window.__tkNav && !!window.__tkNav.allBattles;
/**
 * Shown only while nothing of the game lies over `el` (a window, the garage, ...). The client's own parts
 * on top don't count (the PLAY block lies over the hidden PLAY, for one).
 */
// (also the client's own windows and pop-ups: the match history's / presets' dark backdrop is no game
// layer; taken for one, it faded the main menu parts on top of the backdrop's own dimming)
const CLIENT_PARTS = '[data-tk-plank],[data-tk-lfstrip],[data-tk-colline],[data-tk-playrow],[data-tk-quickrow],[data-tk-fav],[data-tk-menulink],[data-tk-optall],[data-tk-presetbtn],[data-tk-paintbox],[data-tk-gbar],[data-tk-gsearch],[data-tk-toast],[data-tk-fb],#tk-hud-ui,'
  + '[data-tk-hist],[data-tk-presets],[data-tk-acc],[data-tk-spotify],[data-tk-linkmenu],[data-tk-gsuggest],[data-tk-accnote],[data-tk-footer]';
/**
 * How the game covers `el`: 'free'; 'dim' (a see-through layer over the whole screen, e.g. the servers
 * restart notice: the client's parts dim along, like the game's own); 'hidden' (a window over it).
 */
function coverAt(el, r) {
  if (freeAt(el, r)) return 'free';
  const at = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((x) => !x.closest(CLIENT_PARTS) && x.tagName !== 'CANVAS');
  if (!at) return 'free';
  // (a layer: the covering element or one of its parents spans the screen with a see-through background)
  for (let x = at, i = 0; x && x !== document.body && i < 6; x = x.parentElement, i++) {
    const xr = x.getBoundingClientRect();
    if (xr.width >= innerWidth * 0.9 && xr.height >= innerHeight * 0.9) {
      // (the lobby chat's layer over the page, ChatComponentStyle-closeArea (a 35 % grey tint, closes the chat on a click
      // outside; found with a log 0.2.9): the game greys the page itself, the client's parts don't fade on top of it)
      if (String(x.className).split(/\s+/).includes('ChatComponentStyle-closeArea')) return 'free';
      const bg = getComputedStyle(x).backgroundColor;
      const m = bg && bg.match(/rgba\([^)]*,\s*([\d.]+)\)/);
      if (m && +m[1] > 0 && +m[1] < 1) return 'dim';
    }
  }
  return 'hidden';
}
/** The client's main menu part as the game covers it (see coverAt). */
function coverLook(part, kind) {
  const disp = kind === 'hidden' ? 'none' : '', op = kind === 'dim' ? '.35' : '', pe = kind === 'dim' ? 'none' : '';
  if (part.style.visibility !== (disp ? 'hidden' : '')) part.style.visibility = disp ? 'hidden' : '';
  if (part.style.opacity !== op) part.style.opacity = op;
  if (part.style.pointerEvents !== pe) part.style.pointerEvents = pe;
}
function freeAt(el, r) {
  // (3D views are background: behind the hidden PLAY there's only the hangar's. Which one is the battle's
  // can't be told reliably by its classes: whether a battle covers the lobby is asked by meaning where
  // needed, see presetButton)
  const at = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((x) => !x.closest(CLIENT_PARTS) && x.tagName !== 'CANVAS');
  return !at || el.contains(at) || at.contains(el);
}
function menuLinkBox() {
  const play = document.querySelector(`.${MS}playButtonContainer`);
  const row = document.querySelector('[data-tk-playrow]');
  const banner = document.querySelector(`.${ANN}mainContainer`);
  let box = document.querySelector('[data-tk-menulink]');
  const pr = play && play.getBoundingClientRect(), br = banner && banner.getBoundingClientRect();
  // under PLAY when the quick buttons are on (they're right of PLAY; the menu list moves down for the
  // field in playQuick), else above the announcements banner
  const underRow = !!(play && pr.width && row && settings.playButtons !== false);
  const rr = pr;
  if ((!underRow && !(banner && br.width)) || !menuLinkOn()) { if (box) box.remove(); return; }
  if (!box) {
    // (solid: nothing of the hangar shows through)
    box = linkField('Got a battle link? Paste it here to join', 'position:fixed;z-index:5;background:rgb(8,24,34);border:1px solid rgba(255,255,255,.16);'
      + 'box-shadow:0 .25em 1em rgba(0,0,0,.35);font-family:BaseFontMedium,FallbackFontMedium,RubikRegular,sans-serif');
    box.setAttribute('data-tk-menulink', '');
    document.body.append(box);
  }
  let want, shown;
  if (underRow) {
    // under the PLAY block's "Quick access" row (else under the block), as wide as the block
    const fs = parseFloat(getComputedStyle(play).fontSize) || 16;
    const h = Math.round(2.4 * fs), gap = Math.round(0.5 * fs);
    const grid = row.getBoundingClientRect();
    // (from the rows' own places, not their drawn ones: a hovered tile is scaled)
    const quick = document.querySelector('[data-tk-quickrow]');
    const qTop = quick ? parseFloat(quick.style.top) : NaN, qH = quick ? parseFloat(quick.style.height) : NaN;
    const below = Number.isFinite(qTop) && Number.isFinite(qH) ? qTop + qH : grid.top + parseFloat(row.style.height || grid.height);
    want = { left: `${Math.round(grid.left)}px`, top: `${Math.round(below + gap)}px`, width: `${Math.round(parseFloat(row.style.width) || grid.width)}px`, height: `${h}px`,
      fontSize: `${fs}px`, borderRadius: `${Math.round(0.45 * fs)}px` };
    shown = coverAt(play, pr);
  } else {
    const bs = getComputedStyle(banner);
    const fs = parseFloat(bs.fontSize) || 16;
    const h = Math.round(2.6 * fs), gap = Math.round(0.6 * fs);
    want = { left: `${Math.round(br.left)}px`, top: `${Math.round(br.top - gap - h)}px`, width: `${Math.round(br.width)}px`, height: `${h}px`,
      fontSize: `${fs}px`, borderRadius: bs.borderTopLeftRadius && bs.borderTopLeftRadius !== '0px' ? bs.borderTopLeftRadius : `${Math.round(0.3 * fs)}px` };
    shown = coverAt(banner, br);
  }
  for (const k in want) if (box.style[k] !== want[k]) box.style[k] = want[k];
  // dimmed along with a see-through layer of the game, hidden under a window (as the PLAY block)
  if (box.style.display !== 'flex') box.style.display = 'flex';
  coverLook(box, shown);
}
/* ------------------------------------------------------------------ match history
 * Every battle you play is recorded (window.__tkNav.matchSnap, patch battleList): once a second
 * while you're in it, sent to main.js (match-history.json, the last 300) every 15 s and at its end.
 * The end: the game's BattleResult arrives (result: win / loss / draw; DM: your place). Left before
 * that (or the client closed): "left", with the score and players as last seen. A battle that goes
 * on with a new round (PRO battles) is a new entry per round. Duration: from when the client first
 * saw you in it to the end (your time in that battle).
 */
// the modes' short names as players say them (the game's BattleMode enum)
const MODE_SHORT = { AS: 'ASL', RUGBY: 'RGB', TUTORIAL: '', HOLIDAY: '' };
const modeShort = (m) => (m ? (m in MODE_SHORT ? MODE_SHORT[m] : String(m)) : '');
/** A game number as a JS number (Kotlin Long: two 32-bit halves). */
function kNum(v) {
  if (typeof v === 'number') return v;
  if (v == null) return null;
  if (typeof v === 'object') {
    const p = Object.values(v).filter((x) => typeof x === 'number');
    if (p.length === 2) return p[1] * 4294967296 + (p[0] >>> 0);
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
hud._hist = [];
ipcRenderer.invoke('tk:history-get').then((l) => { if (Array.isArray(l)) hud._hist = l; }).catch(() => {});
function histPut(entry) {
  const clean = JSON.parse(JSON.stringify(entry, (k, v) => (k.startsWith('_') ? undefined : v)));
  ipcRenderer.send('tk:history-put', clean);
  const i = hud._hist.findIndex((x) => x.key === clean.key);
  if (i >= 0) hud._hist[i] = clean; else hud._hist.unshift(clean);
  hud._hist.sort((a, b) => (b.start || 0) - (a.start || 0));
  if (hud._hist.length > 300) hud._hist.length = 300;
  entry._saved = Date.now();
  if (hud._histOpen) renderHistory();
}
function matchFill(cur, s) {
  cur.map = String(s.mapShort || s.map || cur.map || '').trim() || null;
  cur.mode = s.mode != null ? String(s.mode) : cur.mode || null;
  cur.mm = !!s.mm;
  cur.custom = s.custom ? String(s.custom) : null;
  cur.formatId = s.formatId || null;
  cur.formatName = s.formatName || null;
  cur.limit = kNum(s.limit);
  cur.fund = kNum(s.fund);
  cur.teams = { A: kNum(s.teams && s.teams.TEAM_A) || 0, B: kNum(s.teams && s.teams.TEAM_B) || 0 };
  // everyone as last seen; who isn't there any more stays (marked gone)
  const prev = new Map((cur.players || []).map((p) => [p.id, p]));
  const now = new Set();
  for (const p of s.players) {
    const id = longHex(p.id) || String(p.id);
    now.add(id);
    prev.set(id, { id, name: p.name != null ? String(p.name) : '?', clan: p.clan ? String(p.clan) : '', rank: kNum(p.rank),
      team: p.team != null ? String(p.team) : null, gs: kNum(p.gs), score: kNum(p.score) || 0, kills: kNum(p.kills) || 0,
      deaths: kNum(p.deaths) || 0, cr: kNum(p.cr), stars: kNum(p.stars), me: !!p.me, gone: p.online === false });
  }
  for (const [id, p] of prev) if (!now.has(id)) p.gone = true;
  cur.players = [...prev.values()];
  cur.teamMode = cur.players.some((p) => p.team === 'TEAM_A' || p.team === 'TEAM_B');
  // your place: in your team (team modes) or among everyone (DM), by score
  const me = cur.players.find((p) => p.me);
  if (me) {
    const field = cur.players.filter((p) => !p.gone || p.me).filter((p) => !cur.teamMode || p.team === me.team);
    cur.place = 1 + field.filter((p) => p.score > me.score).length;
    cur.of = field.length;
  }
}
function matchResult(cur) {
  const me = cur.players.find((p) => p.me);
  if (!me) return 'done';
  if (!cur.teamMode) return 'dm';
  const mine = me.team === 'TEAM_A' ? cur.teams.A : cur.teams.B, other = me.team === 'TEAM_A' ? cur.teams.B : cur.teams.A;
  return mine > other ? 'win' : mine < other ? 'loss' : 'draw';
}
function matchTick() {
  if (settings.matchHistory === false) return;
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !nav.matchSnap || !nav.inBattle || !store) return;
  let s = null;
  try { if (nav.inBattle(store)) s = nav.matchSnap(store); } catch (e) { hud.warn('match snapshot', e); }
  let cur = hud._match;
  const id = s && longHex(s.battle);
  const end = (c) => { // left (or closed) before the end: kept with what was seen, unless it was only a moment
    if (!c.result) { c.result = 'left'; c.end = Date.now(); if (c.end - c.start >= 10000) histPut(c); }
  };
  if (!s || !id || !s.players || !s.players.length) {
    if (cur) { end(cur); hud._match = null; }
    return;
  }
  // another battle, or the next round of this one after its end
  // (the next round never continues the kept entry (0.2.16): the kept key is the round before's, every new round of a
  // battle overwrote the one before, one entry with the first round's start for a whole evening in one battle)
  const nextRound = !!(cur && cur.id === id && cur.result && !s.done);
  if (cur && (cur.id !== id || (cur.result && !s.done))) { end(cur); cur = hud._match = null; }
  if (!cur) {
    // (a result already there when the client first sees the battle: the round you came into just
    // ended, or one the game still holds from before; it only counts once it was gone in between)
    // (acc: the account that played it: with two account windows both record into the same file, each window's
    // history shows its own account's battles)
    const meP = (s.players || []).find((p) => p.me);
    // (the same battle after F5 / the client reopened: its entry goes on, keptBattle)
    const kept = nextRound ? null : keptBattle(id);
    // (nor an entry whose round was over (F5 on the results): it's finished, the next round gets its own)
    const km = kept && kept.match && kept.match.key && !kept.match.over ? kept.match : null;
    cur = hud._match = { key: km ? km.key : `${id}-${Date.now()}`, id, acc: meP ? longHex(meP.id) || String(meP.id) : null, start: km ? km.start : Date.now(), result: null, _saved: Date.now(), _staleDone: !!s.done };
  }
  if (cur.result) return; // ended: until you leave or the next round starts
  if (!s.done) cur._staleDone = false;
  // (your own row may come a moment after the battle's: the account filled in then; without it the battle showed in
  // every account window's history)
  if (!cur.acc) { const meP = s.players.find((p) => p.me); if (meP) cur.acc = longHex(meP.id) || String(meP.id); }
  matchFill(cur, s);
  // your own stats of this round (damage dealt, distance), see battleTimer
  const my = hud._my;
  if (my && my.id === id) {
    cur.my = { dealt: Math.round(my.dealt), hits: my.hits, crits: my.crits, taken: Math.round(my.taken), healed: Math.round(my.healed), dist: Math.round(my.dist) };
    if (my.sup && Object.values(my.sup).some((n) => n > 0)) cur.my.sup = { ...my.sup };
    if (my.multi && Object.values(my.multi).some((n) => n > 0)) cur.my.multi = { ...my.multi };
  }
  cur.end = Date.now();
  if (s.done && !cur._staleDone) {
    cur.result = matchResult(cur); histPut(cur);
  }
  else if (Date.now() - cur._saved > 15000) histPut(cur);
}

const TRASH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/></svg>';
const HIST_ICON = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M3 12a9 9 0 1 0 2.6-6.4"/><path d="M3 4v4.5h4.5"/><path d="M12 7.5V12l3 2"/></svg>';
const CRYSTAL_ICON = '<svg viewBox="0 0 24 24" width="1em" height="1em" style="vertical-align:-.12em" fill="rgb(0,212,255)"><path d="M6 3h12l4 6-10 12L2 9z"/></svg>';
const RESULT_LOOK = {
  win: { text: 'WIN', color: 'rgb(118,255,51)', bg: 'rgba(118,255,51,.12)' },
  loss: { text: 'LOSS', color: 'rgb(255,102,102)', bg: 'rgba(255,102,102,.12)' },
  draw: { text: 'DRAW', color: 'rgba(255,255,255,.85)', bg: 'rgba(255,255,255,.08)' },
  left: { text: 'LEFT', color: 'rgba(255,255,255,.45)', bg: 'rgba(255,255,255,.04)' },
};
const resultLook = (e) => (e.result === 'dm' ? { text: `#${e.place || '?'}`, color: e.place === 1 ? 'rgb(255,204,0)' : '#fff', bg: 'rgba(255,255,255,.08)' }
  : RESULT_LOOK[e.result || 'left'] || RESULT_LOOK.left);
const fmtDur = (ms) => {
  const s = Math.max(0, Math.round((ms || 0) / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
};

/*
 * Main menu: "MATCH HISTORY" as an entry of its own after SETTINGS. A copy of the game's last entry
 * (its look and hover), with a history icon and the client's own click (a copy has none of React's).
 * The icon is whatever the game uses there: an svg (its drawing swapped), an img (its picture) or a
 * mask / background picture.
 */
function historyButton() {
  const ul = document.querySelector(`.${MS}blockMainMenu ul`) || document.querySelector(`.${MS}blockMainMenu`);
  let item = document.querySelector('[data-tk-histitem]');
  if (!ul || settings.matchHistory === false || !window.__tkNav || !window.__tkNav.matchSnap) { if (item) item.remove(); return; }
  const items = [...ul.children].filter((x) => x.tagName === 'LI' && !x.hasAttribute('data-tk-histitem'));
  const model = items[items.length - 1];
  if (!model) return;
  if (item && item.parentElement === ul && item.previousElementSibling === model) return;
  if (item) item.remove();
  item = model.cloneNode(true);
  item.setAttribute('data-tk-histitem', '');
  item.querySelectorAll('[class]').forEach((x) => { for (const c of [...x.classList]) if (/activeItem|-new$|\bnew\b/.test(c) && !/noNew/.test(c)) x.classList.remove(c); });
  // the text: the longest text node (the entry's name)
  const texts = [];
  const walk = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) if (walk.currentNode.nodeValue.trim()) texts.push(walk.currentNode);
  texts.sort((a, b) => b.nodeValue.trim().length - a.nodeValue.trim().length);
  if (texts[0]) {
    const upper = texts[0].nodeValue === texts[0].nodeValue.toUpperCase();
    texts[0].nodeValue = upper ? 'MATCH HISTORY' : 'Match history';
    texts.slice(1).forEach((t) => { t.nodeValue = ''; }); // (badges, counters)
  }
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) item.addEventListener(t, (e) => e.stopPropagation());
  item.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openHistory(); });
  model.after(item);
  // the copied entry's badges (the game's yellow "new" dot, an img right of the text) out: only the icon
  // (left of the text) stays
  const textEl = texts[0] && texts[0].parentElement;
  if (textEl) {
    const tr = textEl.getBoundingClientRect();
    for (const x of [...item.querySelectorAll('*')]) {
      if (!x.isConnected || x.contains(textEl) || textEl.contains(x)) continue;
      const r = x.getBoundingClientRect();
      if (r.width && r.left >= tr.right - 1) x.remove();
    }
  }
  // the icon (once it's in the page: styles are only computed there). The game's: an empty div whose
  // class (PrimaryMenuItemComponentStyle-itemLiOption ...) paints a colour through a mask picture.
  const svg = item.querySelector('svg');
  const img = item.querySelector('img');
  if (svg) {
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.innerHTML = '<path d="M3 12a9 9 0 1 0 2.6-6.4" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<path d="M3 4v4.5h4.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'
      + '<path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>';
  } else if (img) {
    img.src = `data:image/svg+xml,${encodeURIComponent(HIST_ICON.replace('currentColor', '#fff'))}`;
    img.removeAttribute('srcset');
  } else {
    const pic = [...item.querySelectorAll('*')].find((x) => { const cs = getComputedStyle(x); return (cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none') || (cs.backgroundImage && cs.backgroundImage !== 'none'); });
    if (pic) {
      const cs = getComputedStyle(pic);
      // (no picture URL: the page doesn't show data: pictures as masks. The game's mask off, the icon
      // drawn inside in the colour the mask painted)
      const masked = (cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none');
      const color = masked ? cs.backgroundColor : 'rgb(191,213,255)';
      for (const p of ['mask-image', '-webkit-mask-image', 'background-image']) pic.style.setProperty(p, 'none', 'important');
      pic.style.setProperty('background-color', 'transparent', 'important');
      pic.style.setProperty('color', color, 'important');
      pic.style.setProperty('display', 'flex', 'important');
      pic.style.setProperty('align-items', 'center', 'important');
      pic.style.setProperty('justify-content', 'center', 'important');
      // (the game's icons don't fill their box: this one at 70% of it, centred)
      pic.innerHTML = HIST_ICON.replace('stroke-width="2.2"', 'stroke-width="3"').replace('width="100%" height="100%"', 'width="70%" height="70%"');
    }
  }
}

/* The Match history window: a list of your battles, newest first; a click opens the scoreboard. */
const HIST_CSS = `
[data-tk-hist] { position: fixed; inset: 0; z-index: 2147481000; display: flex; align-items: center; justify-content: center;
  background: rgba(0,0,0,.6); font-family: RubikRegular, sans-serif; color: #fff; font-size: 14px; opacity: 0; transition: opacity .07s ease; }
[data-tk-hist].tkh-in { opacity: 1; }
[data-tk-hist][data-closing] { pointer-events: none; }
[data-tk-hist] * { box-sizing: border-box; }
.tkh-toast { position: fixed; left: 50%; bottom: 1.6vh; z-index: 3; display: flex; align-items: center; gap: 8px; padding: 9px 16px;
  border-radius: 8px; background: rgba(12,28,38,.96); border: 1px solid rgba(255,102,102,.35); box-shadow: 0 8px 24px rgba(0,0,0,.5);
  color: #fff; font-size: 13px; white-space: nowrap; pointer-events: none; opacity: 0; transform: translate(-50%, 8px);
  transition: opacity .15s ease, transform .15s ease; }
.tkh-toast.on { opacity: 1; transform: translate(-50%, 0); }
.tkh-toast svg { width: 15px; height: 15px; color: rgb(255,120,120); flex: none; }
.tkh-panel { position: relative; width: min(1040px, 94vw); max-height: 88vh; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  background: linear-gradient(180deg, #0d2230 0%, #07141c 100%); border: 1px solid rgba(255,255,255,.1); box-shadow: 0 20px 60px rgba(0,0,0,.65); }
.tkh-head { flex: none; display: flex; align-items: center; gap: 14px; padding: 16px 20px; border-bottom: 1px solid rgba(255,255,255,.08); }
.tkh-title { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 19px; letter-spacing: .05em; }
.tkh-title svg { width: 22px; height: 22px; color: rgb(191,213,255); }
.tkh-chips { flex: 1; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.tkh-chip { position: relative; padding: 4px 10px; border-radius: 99px; font-size: 12px; font-weight: 700; letter-spacing: .03em; background: rgba(255,255,255,.07);
  color: rgba(255,255,255,.75); border: 1px solid transparent; }
button.tkh-chip { font-family: inherit; cursor: pointer; transition: border-color .12s, background .12s; }
button.tkh-chip:hover, button.tkh-chip.on { border-color: rgba(255,255,255,.25); background: rgba(255,255,255,.11); }
.tkh-chip.cat { color: #fff; }
.tkh-chip .arr { margin-left: 6px; font-size: 9px; color: rgba(255,255,255,.5); }
/* (the category menu / win rate box float above the whole window: inside it, a short window cut them off) */
.tkh-pop { position: fixed; z-index: 2; min-width: 190px; max-height: calc(100vh - 16px); overflow-y: auto; padding: 6px; border-radius: 8px; background: #0f2633;
  border: 1px solid rgba(255,255,255,.14); box-shadow: 0 10px 30px rgba(0,0,0,.55); text-align: left; cursor: default; font-size: 12px; font-weight: 700; color: rgba(255,255,255,.75);
  scrollbar-width: thin; }
.tkh-opt { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 5px; font-weight: 400; color: rgba(255,255,255,.85); cursor: pointer; white-space: nowrap; }
.tkh-opt:hover { background: rgba(255,255,255,.08); }
.tkh-opt.sel { color: #fff; font-weight: 700; }
.tkh-opt.sel::before { content: "✓"; color: rgb(118,255,51); margin-right: -2px; }
.tkh-opt .c { margin-left: auto; color: rgba(255,255,255,.45); font-weight: 400; }
.tkh-opt.sep { margin-top: 4px; border-top: 1px solid rgba(255,255,255,.08); border-radius: 0 0 5px 5px; }
.tkh-line { display: flex; gap: 18px; padding: 5px 10px; font-weight: 400; white-space: nowrap; }
.tkh-line b { margin-left: auto; }
.tkh-line.h { font-size: 10px; letter-spacing: .1em; color: rgba(255,255,255,.45); font-weight: 700; padding-bottom: 2px; }
.tkh-toggle { display: flex; align-items: center; gap: 6px; color: rgba(255,255,255,.65); cursor: pointer; user-select: none; font-size: 13px; }
.tkh-toggle input { accent-color: rgb(118,255,51); cursor: pointer; margin: 0; }
.tkh-close { border: 0; background: transparent; color: rgba(255,255,255,.6); font-size: 20px; line-height: 1; cursor: pointer; padding: 2px 4px; border-radius: 4px; }
.tkh-close:hover { color: #fff; background: rgba(255,255,255,.08); }
.tkh-trash { display: flex; align-items: center; border: 0; background: transparent; color: rgb(255,102,102); cursor: pointer; padding: 4px 6px; border-radius: 4px; }
.tkh-trash svg { width: 18px; height: 18px; }
.tkh-trash:hover, .tkh-trash.on { background: rgba(255,102,102,.14); color: rgb(255,140,140); }
.tkh-confirm { padding: 4px 10px 8px; font-weight: 400; color: rgba(255,255,255,.85); white-space: normal; max-width: 260px; line-height: 1.4; }
.tkh-btns { display: flex; justify-content: flex-end; gap: 6px; padding: 2px 6px 4px; }
.tkh-btn { border: 0; border-radius: 5px; padding: 6px 12px; font: inherit; font-weight: 700; cursor: pointer; }
.tkh-btn.del { background: rgb(220,60,60); color: #fff; }
.tkh-btn.del:hover { background: rgb(240,80,80); }
.tkh-btn.cancel { background: rgba(255,255,255,.08); color: rgba(255,255,255,.85); }
.tkh-btn.cancel:hover { background: rgba(255,255,255,.14); }
.tkh-list { flex: 1; overflow-y: auto; padding: 12px 16px 18px; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.2) transparent; }
.tkh-empty { padding: 60px 20px; text-align: center; color: rgba(255,255,255,.5); }
.tkh-item { display: flex; align-items: flex-start; gap: 8px; margin-top: 8px; }
.tkh-item:first-child { margin-top: 0; }
.tkh-card { position: relative; flex: 1; min-width: 0; border-radius: 8px; overflow: hidden; background: rgba(255,255,255,.035);
  border: 1px solid rgba(255,255,255,.06); transition: background .12s, border-color .12s; }
.tkh-card::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--tkh-c); }
.tkh-card:hover { background: rgba(255,255,255,.055); border-color: rgba(255,255,255,.14); }
.tkh-row { display: grid; grid-template-columns: 62px minmax(0,1fr) 150px repeat(5, 74px) 16px; align-items: center; gap: 10px;
  padding: 12px 14px 12px 18px; cursor: pointer; }
.tkh-res { font-weight: 700; font-size: 15px; letter-spacing: .06em; color: var(--tkh-c); }
.tkh-map { font-weight: 700; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tkh-map span { color: rgba(255,255,255,.55); font-weight: 400; }
.tkh-sub { margin-top: 2px; font-size: 12px; color: rgba(255,255,255,.5); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tkh-score { display: grid; grid-template-columns: 1fr auto 1fr; align-items: end; text-align: center; }
.tkh-score .t { font-size: 10px; letter-spacing: .1em; color: rgba(255,255,255,.45); font-weight: 700; }
.tkh-score .n { font-size: 22px; font-weight: 700; line-height: 1.1; color: rgba(255,255,255,.55); }
.tkh-score .mine .t { color: rgb(191,213,255); }
.tkh-score .mine .n { color: #fff; }
.tkh-score .sep { font-size: 20px; color: rgba(255,255,255,.35); padding: 0 6px; line-height: 1.1; }
.tkh-score .dm { grid-column: 1 / -1; }
.tkh-stat { text-align: right; }
.tkh-stat .l { font-size: 10px; letter-spacing: .1em; color: rgba(255,255,255,.4); font-weight: 700; }
.tkh-stat .v { font-size: 15px; font-weight: 700; white-space: nowrap; }
.tkh-stat .v small { font-size: 12px; color: rgba(255,255,255,.45); font-weight: 400; }
.tkh-chev { color: rgba(255,255,255,.35); transition: transform .15s; font-size: 12px; }
.tkh-card.open .tkh-chev { transform: rotate(90deg); }
.tkh-board { display: flex; gap: 14px; padding: 4px 16px 16px 18px; flex-wrap: wrap; }
.tkh-team { flex: 1 1 360px; min-width: 0; border-radius: 6px; background: rgba(0,0,0,.18); overflow: hidden; }
.tkh-team-h { display: flex; align-items: center; gap: 8px; padding: 8px 12px; background: rgba(255,255,255,.05); font-weight: 700; letter-spacing: .06em; }
.tkh-team-h .sc { margin-left: auto; font-size: 18px; }
.tkh-tag { padding: 1px 7px; border-radius: 99px; font-size: 10px; letter-spacing: .08em; background: rgba(191,213,255,.15); color: rgb(191,213,255); }
.tkh-tr { display: grid; gap: 8px; padding: 5px 12px; align-items: center; font-size: 13px; }
.tkh-tr.h { font-size: 10px; letter-spacing: .1em; color: rgba(255,255,255,.4); font-weight: 700; padding-top: 7px; padding-bottom: 4px; }
.tkh-tr:not(.h):nth-child(odd) { background: rgba(255,255,255,.02); }
.tkh-tr.me { background: rgba(255,204,0,.13) !important; }
/* (your own name in a muted yellow, the clan tag a little dimmer) */
.tkh-tr.me .nm { color: rgb(240,205,100); }
.tkh-tr.me .nm i { color: rgba(240,205,100,.65); }
.tkh-tr.gone { color: rgba(255,255,255,.38); }
.tkh-tr .r { text-align: right; }
.tkh-tr .b { font-weight: 700; }
.tkh-tr .nm { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tkh-tr .nm i { font-style: normal; color: rgba(255,255,255,.5); }
.tkh-note { flex-basis: 100%; font-size: 12px; color: rgba(255,255,255,.45); }
.tkh-del { flex: none; width: 34px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  box-sizing: border-box; padding: 0; border-radius: 7px; border: 1px solid rgba(255,102,102,.35); background: rgba(220,60,60,.22);
  color: rgb(255,120,120); cursor: pointer; transition: background .12s, color .12s, border-color .12s; font: 9px RubikRegular, sans-serif; }
.tkh-del svg { width: 16px; height: 16px; }
.tkh-del:hover { background: rgba(220,60,60,.42); border-color: rgba(255,102,102,.6); color: rgb(255,170,170); }
.tkh-del.armed { background: rgb(220,60,60); border-color: rgb(220,60,60); color: #fff; }
.tkh-mine { flex-basis: 100%; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 10px 2.2em; padding: 10px 16px;
  border-radius: 8px; background: rgba(3,14,22,.45); border: 1px solid rgba(191,213,255,.08); font-family: BaseFontMedium, FallbackFontMedium, RubikRegular, sans-serif;
  font-size: 14px; white-space: nowrap; }
.tkh-lefttog { flex-basis: 100%; display: flex; align-items: center; justify-content: flex-end; gap: 7px; margin-bottom: -4px; font-size: 12px;
  color: rgba(255,255,255,.55); cursor: pointer; user-select: none; }
.tkh-lefttog:hover { color: #fff; }
.tkh-lefttog .bx { width: 12px; height: 12px; border-radius: 3px; border: 1px solid rgba(255,255,255,.4); box-sizing: border-box; }
.tkh-lefttog.on .bx { background: rgb(118,255,51); border-color: rgb(118,255,51); box-shadow: inset 0 0 0 2px rgba(10,20,28,.9); }
/* the teams as in the old Tanki Online: ALFA (left) red, BRAVO (right) blue */
.tkh-team.tkh-red { background: linear-gradient(180deg, rgba(150,38,24,.5) 0%, rgba(110,24,14,.42) 100%); border: 1px solid rgba(255,120,100,.22); }
.tkh-team.tkh-red .tkh-team-h { background: rgba(185,48,30,.55); }
.tkh-team.tkh-blue { background: linear-gradient(180deg, rgba(34,86,160,.5) 0%, rgba(20,58,120,.42) 100%); border: 1px solid rgba(110,170,255,.22); }
.tkh-team.tkh-blue .tkh-team-h { background: rgba(40,100,185,.55); }
.tkh-team.tkh-red .tkh-tr:not(.h):nth-child(odd), .tkh-team.tkh-blue .tkh-tr:not(.h):nth-child(odd) { background: rgba(255,255,255,.035); }
.tkh-team.tkh-red .tkh-tr.h, .tkh-team.tkh-blue .tkh-tr.h { color: rgba(255,255,255,.55); }
.tkh-team .tkh-tag { background: rgba(255,255,255,.16); color: #fff; }
.tkh-score .tkh-sa .t { color: rgb(255,125,105); }
.tkh-score .tkh-sb .t { color: rgb(120,175,255); }
/* the window adapts to its width (the game window can be small): its own width decides, not the screen's */
.tkh-panel { container-type: inline-size; container-name: tkh; }
.tkh-stats { display: contents; }
@container tkh (max-width: 900px) {
  .tkh-row { grid-template-columns: 54px minmax(0,1fr) 128px repeat(5, 62px) 14px; gap: 8px; }
  .tkh-stat .v { font-size: 14px; }
}
@container tkh (max-width: 760px) {
  /* the chips on a line of their own under the title */
  .tkh-head { flex-wrap: wrap; row-gap: 10px; }
  .tkh-title { flex: 1; }
  .tkh-chips { order: 3; flex: 1 1 100%; }
  /* each battle on two lines: result, map and score; under them the five numbers */
  .tkh-row { grid-template-columns: 54px minmax(0,1fr) auto 14px; row-gap: 8px; }
  .tkh-stats { display: flex; grid-column: 2 / 4; grid-row: 2; justify-content: space-between; gap: 10px; }
  .tkh-stat { text-align: left; }
  .tkh-chev { grid-column: 4; grid-row: 1; }
}
@container tkh (max-width: 480px) {
  .tkh-row { grid-template-columns: 44px minmax(0,1fr) auto 12px; padding: 10px 10px 10px 14px; }
  .tkh-res { font-size: 13px; }
  .tkh-stats { grid-column: 1 / 4; }
  .tkh-board { padding: 4px 8px 12px 10px; }
}
`;
/**
 * A rank's picture (1 Recruit .. 31 Legend; the game's normal small ones, patch rankPics), or null. The Legend
 * levels go on counting from 31 (Legend 66 = 96): all with the Legend picture, as in the game.
 */
function rankPicUrl(rank) {
  const list = window.__tkRankPics;
  const n = Math.min(31, Math.round(+rank));
  if (!Array.isArray(list) || !(n >= 1 && n <= 31) || !list[n - 1]) return null;
  return `https://s.eu.tankionline.com/${list[n - 1]}`;
}
const histEsc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TEAM_NAME = { TEAM_A: 'ALFA', TEAM_B: 'BRAVO' };
function openHistory() {
  if (hud._histOpen) return;
  hud._histOpen = true;
  // (one still fading out goes at once: the lookups below would find it first)
  document.querySelectorAll('[data-tk-hist]').forEach((x) => x.remove());
  hud._histExpanded = new Set();
  hud._histPop = null;
  if (!document.getElementById('tk-hist-css')) {
    const st = document.createElement('style');
    st.id = 'tk-hist-css';
    st.textContent = HIST_CSS;
    document.head.append(st);
  }
  const back = document.createElement('div');
  back.setAttribute('data-tk-hist', '');
  back.innerHTML = `<div class="tkh-panel"><div class="tkh-head"><div class="tkh-title">${HIST_ICON}<span>MATCH HISTORY</span></div>`
    + '<div class="tkh-chips" data-tk-histsum></div>'
    + '<label class="tkh-toggle"><input type="checkbox" data-tk-input> Show left battles</label>'
    + `<button type="button" class="tkh-trash" data-tk-pop="clear">${TRASH_ICON}</button>`
    + '<button type="button" class="tkh-close">✕</button></div><div class="tkh-list" data-tk-histlist></div></div>';
  const cb = back.querySelector('.tkh-toggle input');
  cb.checked = settings.histShowLeft !== false;
  cb.addEventListener('change', () => { settings.histShowLeft = cb.checked; save(); renderHistory(); });
  back.querySelector('.tkh-close').addEventListener('click', closeHistory);
  back.querySelector('.tkh-trash').addEventListener('click', (e) => {
    // (Shift + click: the shown battles deleted at once, no question)
    if (e.shiftKey && (hud._histDelKeys || []).length) { histDelete(); return; }
    hud._histPop = hud._histPop === 'clear' ? null : 'clear'; histPopRender();
  });
  // (the game below gets nothing: no clicks, wheel or keys while it's open; Esc closes)
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel', 'contextmenu']) back.addEventListener(t, (e) => e.stopPropagation());
  back.addEventListener('mousedown', (e) => {
    if (e.target === back) { closeHistory(); return; }
    // (a click outside the category menu / win rate box closes it)
    if (hud._histPop && !e.target.closest('[data-tk-pop], .tkh-pop')) { hud._histPop = null; histPopRender(); }
  });
  // (the window is centred: a size change moves the chips, so an open box closes; and it scales along)
  hud._histResize = () => { histUnpin(); histScale(); if (hud._histPop) { hud._histPop = null; histPopRender(); } };
  window.addEventListener('resize', hud._histResize);
  hud._histKeys = (e) => {
    if (!hud._histOpen) return;
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); closeHistory(); }
  };
  for (const t of ['keydown', 'keyup', 'keypress']) window.addEventListener(t, hud._histKeys, true);
  document.body.append(back);
  histScale();
  // (a quick fade in: 0.07 s, HIST_CSS)
  void back.offsetWidth;
  back.classList.add('tkh-in');
  // (the newest from the file)
  ipcRenderer.invoke('tk:history-get').then((l) => { if (Array.isArray(l)) { hud._hist = l; if (hud._histOpen) renderHistory(); } }).catch(() => {});
  renderHistory();
}
function closeHistory() {
  hud._histOpen = false;
  // (a quick fade out, then gone; it takes no clicks meanwhile)
  document.querySelectorAll('[data-tk-hist]').forEach((e) => {
    if (e.hasAttribute('data-closing')) return;
    e.setAttribute('data-closing', '');
    e.classList.remove('tkh-in');
    setTimeout(() => e.remove(), 90);
  });
  if (hud._histKeys) for (const t of ['keydown', 'keyup', 'keypress']) window.removeEventListener(t, hud._histKeys, true);
  if (hud._histResize) window.removeEventListener('resize', hud._histResize);
}
/**
 * The window shrinks with the game window, as the game's own interface does: full size from 1600 x 900
 * up (as at 1920 x 1080), smaller windows proportionally, down to 45 %. Scaled as a whole (transform), its
 * layout keeps the full-size width, so it stays on one line; only a very narrow, tall window still gets
 * the two-line rows (the container queries in HIST_CSS).
 */
function histScale() {
  const panel = document.querySelector('[data-tk-hist] .tkh-panel');
  if (!panel) return;
  const s = Math.min(1, Math.max(0.45, Math.min(innerWidth / 1600, innerHeight / 900)));
  hud._histS = s;
  const want = { transform: s < 1 ? `scale(${s.toFixed(3)})` : '', width: `${Math.round(Math.min(1040, (innerWidth * 0.94) / s))}px`,
    maxHeight: `${Math.round((innerHeight * 0.88) / s)}px` };
  for (const k in want) if (panel.style[k] !== want[k]) panel.style[k] = want[k];
}
/**
 * The open chip's box (category menu or win rate numbers), in a layer of its own above the whole window,
 * under its chip. Opening / closing only switches the chips' "on" look: redrawing them made a hovered
 * chip lose its hover look for a moment (a blink on closing).
 */
function histPopRender() {
  const back = document.querySelector('[data-tk-hist]');
  if (!back) return;
  back.querySelectorAll('.tkh-pop').forEach((x) => x.remove());
  const pop = hud._histPop;
  back.querySelectorAll('[data-tk-pop]').forEach((b) => b.classList.toggle('on', b.getAttribute('data-tk-pop') === pop));
  const chip = pop && back.querySelector(`[data-tk-pop="${pop}"]`);
  const html = pop && hud._histPopHtml && hud._histPopHtml[pop];
  if (!chip || !html) return;
  const box = document.createElement('div');
  box.className = 'tkh-pop';
  box.innerHTML = html;
  back.append(box);
  // (as small as the window: scaled from its top left corner, under the chip)
  const s = hud._histS || 1;
  if (s < 1) { box.style.transformOrigin = 'top left'; box.style.transform = `scale(${s.toFixed(3)})`; }
  const cr = chip.getBoundingClientRect(), w = box.offsetWidth * s;
  box.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, cr.left)))}px`;
  box.style.top = `${Math.round(cr.bottom + 6 * s)}px`;
  box.querySelectorAll('[data-cat]').forEach((o) => o.addEventListener('click', () => {
    hud._histCat = o.getAttribute('data-cat') || null; hud._histPop = null; renderHistory();
  }));
  const del = box.querySelector('[data-act="del"]');
  if (del) del.addEventListener('click', histDelete);
  const cancel = box.querySelector('[data-act="cancel"]');
  if (cancel) cancel.addEventListener('click', () => { hud._histPop = null; histPopRender(); });
}
/** The bin's Delete: the shown category's battles out of the history (the file in main.js), then drawn again. */
async function histDelete() {
  const keys = (hud._histDelKeys || []).slice();
  hud._histPop = null;
  if (!keys.length) { histPopRender(); return; }
  const drop = new Set(keys);
  await ipcRenderer.invoke('tk:history-delete', keys).catch(() => null);
  hud._hist = (hud._hist || []).filter((e) => !drop.has(e.key));
  // (a battle still going on comes back with its next save: it isn't over yet)
  hud._histExpanded = new Set();
  histKeepPlace(renderHistory);
  histToast(keys.length === 1 ? 'Battle deleted' : `${keys.length} battles deleted`);
}
/**
 * Drawn again after a deletion without anything moving under the mouse: the window (centred, so a shorter list moved its
 * top down) keeps its top where it was, the list its scroll position. The next battle takes the deleted one's place,
 * its bin under the pointer: mass deleting is click, click, click. Until the window is closed or the game window resized.
 */
function histKeepPlace(render) {
  const back = document.querySelector('[data-tk-hist]:not([data-closing])');
  const panel = back && back.querySelector('.tkh-panel');
  const list = back && back.querySelector('[data-tk-histlist]');
  if (!panel || !list) { render(); return; }
  const top = panel.getBoundingClientRect().top, st = list.scrollTop;
  render();
  list.scrollTop = st;
  back.style.alignItems = 'flex-start';
  // (the window may be scaled around its centre: measured, the margin moves it 1:1)
  const m = parseFloat(panel.style.marginTop) || 0;
  panel.style.marginTop = `${m + (top - panel.getBoundingClientRect().top)}px`;
}
/** Back to the centred window (game window resized). */
function histUnpin() {
  const back = document.querySelector('[data-tk-hist]:not([data-closing])');
  const panel = back && back.querySelector('.tkh-panel');
  if (back) back.style.alignItems = '';
  if (panel) panel.style.marginTop = '';
}
/**
 * A short message under the history window (deletions): fades in, ~2 s, fades out. At the screen's bottom, outside the
 * window (inside it, it moved up with the window as the list got shorter); in the window's backdrop, so it goes with it.
 */
function histToast(text) {
  const back = document.querySelector('[data-tk-hist]:not([data-closing])');
  if (!back) return;
  let t = back.querySelector(':scope > .tkh-toast');
  if (!t) { t = document.createElement('div'); t.className = 'tkh-toast'; back.append(t); }
  t.innerHTML = `${TRASH_ICON}<span></span>`;
  t.lastChild.textContent = text;
  clearTimeout(t._hide);
  void t.offsetWidth;
  t.classList.add('on');
  t._hide = setTimeout(() => t.classList.remove('on'), 2000);
}
/** The account logged in in this window (its id in hex, as the history stores it), or null. */
function myAccKey() {
  if (hud._accMe && hud._accMe.key) return hud._accMe.key;
  try {
    const nav = window.__tkNav, store = lobbyStore();
    const me = nav && nav.me && store ? nav.me(store) : null;
    return me ? longHex(me.id) || String(me.id) : null;
  } catch (e) { return null; }
}
/** A battle's category for the filter: Matchmaking, else its type (Pro battles, Railgun Master ...). */
const histCat = (e) => (e.mm ? 'Matchmaking' : e.formatName && e.formatId !== 'NO_FORMAT' ? String(e.formatName) : 'Other');
function renderHistory() {
  const list = document.querySelector('[data-tk-histlist]');
  if (!list) return;
  // (only this window's account's battles; older ones without an account show everywhere)
  const mine = myAccKey();
  const every = hud._hist.filter((e) => !e.acc || !mine || e.acc === mine).map((e) => (e.result ? e : { ...e, result: 'left' }));
  // the categories there are (Matchmaking first, then by number of battles), and the chosen one
  const cats = new Map();
  for (const e of every) cats.set(histCat(e), (cats.get(histCat(e)) || 0) + 1);
  const catList = [...cats.keys()].sort((a, b) => (b === 'Matchmaking') - (a === 'Matchmaking') || (a === 'Other') - (b === 'Other') || cats.get(b) - cats.get(a));
  if (hud._histCat && !cats.has(hud._histCat)) hud._histCat = null;
  const all = hud._histCat ? every.filter((e) => histCat(e) === hud._histCat) : every;
  const shown = settings.histShowLeft === false ? all.filter((e) => e.result !== 'left') : all;
  const sum = document.querySelector('[data-tk-histsum]');
  if (sum) {
    const n = (r) => all.filter((e) => e.result === r).length;
    const played = n('win') + n('loss') + n('draw');
    // (the chips; their boxes are drawn by histPopRender, above the window)
    let h = `<button type="button" class="tkh-chip cat" data-tk-pop="cat">${histEsc(hud._histCat || 'All battles')}<span class="arr">▼</span></button>`;
    h += `<span class="tkh-chip">${all.length} battle${all.length === 1 ? '' : 's'}</span>`;
    // the win rate (won of won + lost + draws; DM has no win); a click shows the numbers
    h += `<button type="button" class="tkh-chip" data-tk-pop="rate" style="color:rgb(191,213,255)">${played ? `${Math.round((100 * n('win')) / played)}%` : '–'} win rate</button>`;
    const line = (l, v, c) => `<div class="tkh-line"${c ? ` style="color:${c}"` : ''}>${l}<b>${v}</b></div>`;
    // (the bin: all battles of the category shown, the left ones too)
    const catName = hud._histCat || 'All battles';
    // (only once this window's account is known: before that the list holds every account's battles, and the bin
    // would have deleted the other window's too)
    hud._histDelKeys = mine ? all.map((e) => e.key) : [];
    const nDel = hud._histDelKeys.length;
    hud._histPopHtml = {
      clear: !mine ? '<div class="tkh-confirm">Your account isn’t known yet: try again in a moment.</div>' : nDel
        ? `<div class="tkh-line h">${histEsc(catName).toUpperCase()}</div><div class="tkh-confirm">Delete ${nDel === 1 ? 'this battle' : `these ${nDel} battles`}${hud._histCat ? ` in ${histEsc(catName)}` : ''} from your match history? This can't be undone.</div>`
          + '<div class="tkh-btns"><button type="button" class="tkh-btn cancel" data-act="cancel">Cancel</button><button type="button" class="tkh-btn del" data-act="del">Delete</button></div>'
        : '<div class="tkh-confirm">Nothing to delete here.</div>',
      cat: `<div class="tkh-opt${hud._histCat ? '' : ' sel'}" data-cat="">All battles<span class="c">${every.length}</span></div>`
        + catList.map((c, i) => `<div class="tkh-opt${hud._histCat === c ? ' sel' : ''}${i === 0 ? ' sep' : ''}" data-cat="${histEsc(c)}">${histEsc(c)}<span class="c">${cats.get(c)}</span></div>`).join(''),
      rate: `<div class="tkh-line h">${histEsc(hud._histCat || 'All battles').toUpperCase()}</div>`
        + line('Won', n('win'), 'rgb(118,255,51)') + line('Lost', n('loss'), 'rgb(255,102,102)') + line('Draws', n('draw'))
        + line('Left', n('left'), 'rgba(255,255,255,.55)') + (n('dm') ? line('Deathmatch (no win rate)', n('dm'), 'rgba(255,255,255,.55)') : ''),
    };
    // (only redrawn when its text changed: a redrawn chip under the mouse blinks)
    if (sum._html !== h) {
      sum._html = h;
      sum.innerHTML = h;
      sum.querySelectorAll('[data-tk-pop]').forEach((b) => b.addEventListener('click', () => {
        hud._histPop = hud._histPop === b.getAttribute('data-tk-pop') ? null : b.getAttribute('data-tk-pop');
        histPopRender();
      }));
    }
    histPopRender();
  }
  const top = list.scrollTop;
  list.textContent = '';
  if (!shown.length) {
    list.innerHTML = `<div class="tkh-empty">${all.length ? 'Only left battles so far (switch on "Show left battles").' : 'No battles yet: every battle you play from now on shows up here.'}</div>`;
    return;
  }
  for (const e of shown) list.append(historyRow(e));
  list.scrollTop = top;
}
/** "Island", the format ("Railgun Master") and the battle's own name when it isn't just the map's. */
function histType(e) {
  const map = String(e.map || '').trim();
  const own = e.custom && !String(e.custom).trim().toLowerCase().startsWith(map.toLowerCase()) ? String(e.custom).trim() : null;
  return [e.formatName && e.formatId !== 'NO_FORMAT' ? e.formatName : null, e.mm ? 'Matchmaking' : null, own].filter(Boolean).join(' · ');
}
function historyRow(e) {
  const card = document.createElement('div');
  card.className = 'tkh-card';
  const look = resultLook(e);
  card.style.setProperty('--tkh-c', look.color);
  const me = (e.players || []).find((p) => p.me);
  const d = new Date(e.start || 0);
  const when = `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  const type = histType(e);
  // the score as the game shows it: ALFA left, BRAVO right, yours white
  let score;
  if (e.teamMode) {
    const side = (tm, n) => `<div class="${tm === 'TEAM_A' ? 'tkh-sa' : 'tkh-sb'}${me && me.team === tm ? ' mine' : ''}"><div class="t">${TEAM_NAME[tm]}</div><div class="n">${n}</div></div>`;
    score = side('TEAM_A', e.teams.A) + '<div class="sep">:</div>' + side('TEAM_B', e.teams.B);
  } else score = `<div class="dm mine"><div class="t">POINTS</div><div class="n">${me ? me.score : '–'}</div></div>`;
  const stat = (l, v) => `<div class="tkh-stat"><div class="l">${l}</div><div class="v">${v}</div></div>`;
  const row = document.createElement('div');
  row.className = 'tkh-row';
  row.innerHTML = `<div class="tkh-res">${look.text}</div>`
    + `<div><div class="tkh-map">${histEsc(String(e.map || 'Battle').trim())} <span>${histEsc(modeShort(e.mode))}</span></div>`
    + `<div class="tkh-sub">${histEsc(type ? `${type} · ${when}` : when)}</div></div>`
    + `<div class="tkh-score">${score}</div>`
    // (the five numbers in one group: columns of the row when it's wide, a line of their own when narrow)
    + '<div class="tkh-stats">'
    + stat('SCORE', me ? me.score : '–')
    + stat('K / D', me ? `${me.kills}<small> / </small>${me.deaths}` : '–')
    + stat('PLACE', e.place ? `#${e.place}<small> / ${e.of}</small>` : '–')
    + stat('CRYSTALS', me && me.cr != null ? `${CRYSTAL_ICON} ${me.cr.toLocaleString()}` : '–')
    + stat('TIME', fmtDur((e.end || e.start) - e.start))
    + '</div><div class="tkh-chev">▶</div>';
  // (one scoreboard open at a time: opening one closes the other)
  row.addEventListener('click', () => {
    const wasOpen = hud._histExpanded.has(e.key);
    hud._histExpanded.clear();
    document.querySelectorAll('[data-tk-hist] .tkh-card.open').forEach((c) => { c.classList.remove('open'); const b = c.querySelector('.tkh-board'); if (b) b.remove(); });
    if (!wasOpen) { hud._histExpanded.add(e.key); card.append(historyBoard(e)); card.classList.add('open'); histReveal(card.parentElement); }
  });
  card.append(row);
  // this battle out of the history: a red bin to the right of the entry (70 % of its row's height); the first click asks
  // ("Sure?"), a second one within 3 s deletes (as the presets' ✕)
  const item = document.createElement('div');
  item.className = 'tkh-item';
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'tkh-del';
  del.innerHTML = TRASH_ICON;
  const disarm = () => { clearTimeout(del._t); del.classList.remove('armed'); del.innerHTML = TRASH_ICON; };
  del.addEventListener('click', async (ev) => {
    ev.stopPropagation();
    // (Shift + click: deleted at once)
    if (!del.classList.contains('armed') && !ev.shiftKey) {
      del.classList.add('armed');
      del.innerHTML = `${TRASH_ICON}<span>Sure?</span>`;
      del._t = setTimeout(disarm, 3000);
      return;
    }
    disarm();
    await ipcRenderer.invoke('tk:history-delete', [e.key]).catch(() => null);
    hud._hist = (hud._hist || []).filter((x) => x.key !== e.key);
    hud._histExpanded.delete(e.key);
    histKeepPlace(renderHistory);
    histToast('Battle deleted');
  });
  item.addEventListener('mouseleave', disarm);
  for (const t of ['mousedown', 'pointerdown']) del.addEventListener(t, (ev) => ev.stopPropagation());
  // (as tall as the row minus a little, centred on it; the row's height changes with the window: followed)
  const fit = () => {
    const h = row.offsetHeight;
    if (!h) return;
    const want = Math.round(h * 0.7);
    del.style.height = `${want}px`;
    del.style.marginTop = `${Math.round((h + 2 - want) / 2)}px`; // (+2: the card's border)
  };
  try { new ResizeObserver(fit).observe(row); } catch (err) { requestAnimationFrame(fit); }
  item.append(card, del);
  if (hud._histExpanded.has(e.key)) { card.append(historyBoard(e)); card.classList.add('open'); }
  return item;
}
/**
 * A battle just opened: the list scrolls (quickly, 0.18 s) so all of it and the next entry show, but never
 * past its top (taller than the list: its top at the top). The window may be scaled (histScale): screen px / scale.
 */
function histReveal(item) {
  const list = item && item.closest('.tkh-list');
  if (!list) return;
  const s = hud._histS || 1, pad = 10 * s;
  const lr = list.getBoundingClientRect(), cr = item.getBoundingClientRect();
  // (down to the next battle's entry too, so the next one to open shows; its top never above the list)
  const next = item.nextElementSibling;
  const bottom = next ? next.getBoundingClientRect().bottom : cr.bottom;
  const d = Math.min(bottom - (lr.bottom - pad), cr.top - (lr.top + pad));
  if (d <= 0) return;
  const from = list.scrollTop, to = Math.min(list.scrollHeight - list.clientHeight, from + d / s);
  const t0 = performance.now();
  cancelAnimationFrame(hud._histRevealRaf);
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 180);
    list.scrollTop = from + (to - from) * (1 - (1 - k) ** 3); // (ease out)
    if (k < 1) hud._histRevealRaf = requestAnimationFrame(step);
  };
  hud._histRevealRaf = requestAnimationFrame(step);
}
/** The scoreboard as it was at the end (or when you left): ALFA left, BRAVO right (as the game); DM one table. */
function historyBoard(e) {
  const box = document.createElement('div');
  box.className = 'tkh-board';
  // (the game's player list of a battle keeps everyone who was ever in it, also those who left in an earlier round,
  // their numbers back at 0 with the new round: someone gone with no score, kills or deaths didn't play this round;
  // never shown, also in battles recorded before 0.2.8)
  const all = (e.players || []).filter((p) => p.me || !p.gone || p.score || p.kills || p.deaths);
  // players who left during the round: hidden unless the battle's toggle shows them (per battle, until the client restarts)
  if (!hud._histShowLeft) hud._histShowLeft = new Set();
  const leftN = all.filter((p) => p.gone && !p.me).length;
  const showLeft = hud._histShowLeft.has(e.key);
  const ps = showLeft ? all : all.filter((p) => p.me || !p.gone);
  const me = ps.find((p) => p.me);
  if (leftN) {
    const tog = document.createElement('div');
    tog.className = `tkh-lefttog${showLeft ? ' on' : ''}`;
    tog.innerHTML = `<span class="bx"></span>Show players who left (${leftN})`;
    tog.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (showLeft) hud._histShowLeft.delete(e.key); else hud._histShowLeft.add(e.key);
      box.replaceWith(historyBoard(e));
    });
    box.append(tog);
  }
  // (the same columns in both tables, so they line up)
  const hasCr = ps.some((p) => p.cr != null);
  const cols = `grid-template-columns:22px minmax(0,1fr) 56px 34px 34px${hasCr ? ' 64px' : ''}`;
  const table = (title, sc, players, mine, colour) => {
    const list = players.slice().sort((a, b) => b.score - a.score);
    let h = `<div class="tkh-team-h">${title}${mine ? '<span class="tkh-tag">YOUR TEAM</span>' : ''}${sc != null ? `<span class="sc">${sc}</span>` : ''}</div>`
      + `<div class="tkh-tr h" style="${cols}"><span>#</span><span>PLAYER</span><span class="r">SCORE</span><span class="r">K</span><span class="r">D</span>${hasCr ? '<span class="r">CRYSTALS</span>' : ''}</div>`;
    if (!list.length) h += `<div class="tkh-tr gone" style="${cols}"><span></span><span>–</span></div>`;
    list.forEach((p, i) => {
      h += `<div class="tkh-tr${p.me ? ' me' : ''}${p.gone ? ' gone' : ''}" style="${cols}"${p.gone ? '' : ''}>`
        + `<span>${i + 1}</span><span class="nm">${rankPicUrl(p.rank) ? `<img src="${rankPicUrl(p.rank)}" alt="" style="width:1.3em;height:1.3em;vertical-align:-.3em;margin-right:.35em">` : ''}`
        + `${p.clan ? `<i>[${histEsc(p.clan)}]</i> ` : ''}${histEsc(p.name)}${p.gone ? ' <i>(left)</i>' : ''}</span>`
        + `<span class="r b">${p.score}</span><span class="r">${p.kills}</span><span class="r">${p.deaths}</span>`
        + (hasCr ? `<span class="r">${p.cr != null ? p.cr.toLocaleString() : ''}</span>` : '') + '</div>';
    });
    const t = document.createElement('div');
    t.className = `tkh-team${colour ? ` tkh-${colour}` : ''}`;
    t.innerHTML = h;
    return t;
  };
  if (e.teamMode) {
    for (const tm of ['TEAM_A', 'TEAM_B']) box.append(table(TEAM_NAME[tm], tm === 'TEAM_A' ? e.teams.A : e.teams.B, ps.filter((p) => p.team === tm), !!me && me.team === tm, tm === 'TEAM_A' ? 'red' : 'blue'));
  } else box.append(table('PLAYERS', null, ps, false));
  if (e.my) {
    // your stats as on the end screen: titles, icons, numbers (0s dimmed) | supplies used
    const n = document.createElement('div');
    n.className = 'tkh-mine';
    n.innerHTML = myStatsHtml(e.my);
    box.append(n);
  }
  if (e.result === 'left') {
    const n = document.createElement('div');
    n.className = 'tkh-note';
    n.textContent = 'You left before the end: score and players as they were when you left.';
    box.append(n);
  }
  return box;
}

function linkBox() {
  const nav = document.querySelector(`.${PB}navigationBlock`);
  let box = document.querySelector('[data-tk-linkbox]');
  if (!nav || settings.battleLink === false || !window.__tkNav || !window.__tkNav.allBattles) {
    if (box) box.remove();
    if (!nav && settings.battleLink !== false && document.querySelector(`.${PB}battlesContainer, .${PB}scrollBattlePick`)) linkDiag(`no bar (navigationBlock) found; nav api: ${!!(window.__tkNav && window.__tkNav.allBattles)}`);
    return;
  }
  const v = nav.querySelector(`.${PB}commonBlockHotkeyV`);
  const tabs = nav.querySelector(`.${PB}section`);
  if (!v) { if (box) box.remove(); linkDiag(`no V hint in the bar (tabs: ${!!tabs})`); return; }
  if (!box || box.parentElement !== nav) {
    if (box) box.remove();
    box = linkField('Battle link', 'position:absolute;z-index:2;height:2.1em;border:1px solid rgba(255,255,255,.45);border-radius:.375em;background:rgba(0,0,0,.25)', 'translateY(-50%)');
    box.setAttribute('data-tk-linkbox', '');
    if (getComputedStyle(nav).position === 'static') nav.style.position = 'relative';
    nav.append(box);
  }
  // in the middle between the V hint and the tabs (the Q hint), at most 16em wide, at least 1em
  // from each; vertically centred in the bar
  const nr = nav.getBoundingClientRect(), vr = v.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(nav).fontSize) || 16;
  let room = 16 * fs, space = null;
  if (tabs) {
    // where the tabs start: the leftmost element showing text (the Q hint); not a wrapper spanning
    // the whole bar, nor the tab strip's empty parts (they start far more to the left)
    let start = Infinity;
    for (const e of tabs.querySelectorAll('*')) {
      if (e.children.length || !e.textContent.trim()) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.left > vr.right) start = Math.min(start, r.left);
    }
    if (start < Infinity) { space = start - vr.right; room = Math.min(room, space - 2 * fs); }
  }
  const left = vr.right - nr.left + (space != null ? (space - room) / 2 : fs);
  const want = { left: `${Math.round(left)}px`, top: `${Math.round(vr.top - nr.top + vr.height / 2)}px`, width: `${Math.round(room)}px` };
  box.style.display = room < 6 * fs ? 'none' : 'flex';
  if (room < 6 * fs) linkDiag(`no room: ${Math.round(room)}px (V ends at ${Math.round(vr.right)}, font ${fs}px)`);
  if (box.style.left !== want.left) box.style.left = want.left;
  if (box.style.top !== want.top) { box.style.top = want.top; box.style.transform = 'translateY(-50%)'; }
  if (box.style.width !== want.width) box.style.width = want.width;
}
/**
 * Right click on the link field: "Paste and go" (paste the clipboard and open the battle) and
 * "Paste", in a small menu like the game's own context menus.
 */
function linkMenu(x, y, input, run) {
  document.querySelectorAll('[data-tk-linkmenu]').forEach((e) => e.remove());
  const menu = document.createElement('div');
  menu.setAttribute('data-tk-linkmenu', '');
  menu.style.cssText = 'position:fixed;z-index:2147483000;min-width:11em;padding:.35em 0;border-radius:.375em;box-sizing:border-box;'
    + 'background:rgba(0,25,38,.97);border:1px solid rgba(255,255,255,.12);box-shadow:0 .5em 1.5em rgba(0,0,0,.5);'
    + 'font-family:RubikRegular,sans-serif;font-size:15px;color:#fff;user-select:none';
  const close = () => { menu.remove(); window.removeEventListener('mousedown', away, true); window.removeEventListener('keydown', esc, true); window.removeEventListener('blur', close); window.removeEventListener('resize', close); };
  const away = (e) => { if (!menu.contains(e.target)) close(); };
  const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
  const paste = async () => {
    try { return String(await ipcRenderer.invoke('tk:paste') || '').trim(); } catch (e) { return ''; }
  };
  const item = (text, act) => {
    const it = document.createElement('div');
    it.textContent = text;
    it.style.cssText = 'padding:.45em 1.1em;cursor:pointer;white-space:nowrap';
    it.addEventListener('mouseenter', () => { it.style.background = 'rgba(255,255,255,.08)'; });
    it.addEventListener('mouseleave', () => { it.style.background = ''; });
    it.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    it.addEventListener('click', async (e) => { e.preventDefault(); e.stopPropagation(); close(); await act(); });
    return it;
  };
  menu.append(
    item('Paste and go', async () => { input.value = await paste(); run(); }),
    item('Paste', async () => { input.value = await paste(); input.focus(); input.setSelectionRange(input.value.length, input.value.length); }),
  );
  document.body.append(menu);
  // at the mouse, kept on screen
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, innerWidth - r.width - 4)}px`;
  menu.style.top = `${Math.min(y, innerHeight - r.height - 4)}px`;
  setTimeout(() => {
    window.addEventListener('mousedown', away, true);
    window.addEventListener('keydown', esc, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
  }, 0);
}
/*
 * Main menu: quick buttons under PLAY for the tiles of the game's Play window (Quick battle, Pro
 * battles, Modes, the event), saving a click. A button opens the Play window hidden and clicks
 * that tile, so the game does exactly what the tile does (its own checks: rank, group, search,
 * event). The names are the tiles' own (the game's language), read from the window once each time
 * the main menu appears (it's opened hidden and closed again); a locked tile's button is dimmed.
 */
const MS = 'MainScreenComponentStyle-', BP = 'BattlePickComponentStyle-';
function pickTiles(cards) {
  const left = cards.querySelector(`.${BP}cardContentLeft`), right = cards.querySelector(`.${BP}cardContentRight`);
  const kids = (el) => (el ? [...el.children] : []);
  // right column: Pro battles (left out in a group) and the event, known by its own picture class
  const isEvent = (el) => !!el.querySelector(`.${BP}cardImgEvent, .${BP}disableCardImgEvent`);
  const tiles = { quick: kids(left)[0], modes: kids(left)[1], pro: kids(right).find((e) => !isEvent(e)), event: kids(right).find(isEvent) };
  const out = {};
  for (const k of Object.keys(tiles)) {
    const el = tiles[k];
    if (!el) continue;
    const t = el.querySelector(`.${BP}descriptionBattle, .${BP}disableDescriptionBattle`);
    const leaf = t && [...t.querySelectorAll('*'), t].find((e) => !e.children.length && e.textContent.trim());
    const name = leaf ? leaf.textContent.trim() : '';
    if (!name) continue;
    const off = !!el.querySelector(`.${BP}disableDescriptionBattle, .${BP}disableCardImg, .${BP}disableCardImgEvent, .${BP}blockNotAvailable`);
    // the tile's picture (a background image somewhere in it), for the quick button
    let img = null;
    for (const e of [el, ...el.querySelectorAll('*')]) {
      const bg = getComputedStyle(e).backgroundImage;
      const u = bg && /url\((["']?)(.*?)\1\)/.exec(bg);
      if (u && !/\.svg/i.test(u[2])) { img = u[2]; break; }
    }
    out[k] = { el, name, off, img };
  }
  return out;
}
/*
 * Opens the Play window and runs `then(cards)` (which clicks a tile) before it is painted. Meanwhile
 * (only then) the window's own elements are hidden: they get data-tk-pickhide, and a rule hides them
 * while <html> has data-tk-picking. Nothing is closed by the client: a tile click makes the game go
 * on (and close its window itself); a locked tile leaves the real window there, shown again.
 */
function withPickWindow(then) {
  const play = document.querySelector(`.${MS}buttonPlay`) || document.querySelector(`.${MS}playButtonContainer`);
  if (!play || hud._picking) return false;
  if (!document.getElementById('tk-pick-css')) {
    const st = document.createElement('style');
    st.id = 'tk-pick-css';
    st.textContent = 'html[data-tk-picking] [data-tk-pickhide] { visibility: hidden !important; }';
    document.head.append(st);
  }
  const html = document.documentElement;
  let ran = false;
  const end = () => {
    obs.disconnect(); clearTimeout(timer);
    // shown again a moment later (the window is gone by then if the game went on)
    setTimeout(() => {
      html.removeAttribute('data-tk-picking');
      document.querySelectorAll('[data-tk-pickhide]').forEach((x) => x.removeAttribute('data-tk-pickhide'));
      hud._picking = false;
    }, 400);
  };
  const seen = () => {
    const cards = document.querySelector(`.${BP}modeCards`);
    if (!cards || ran) return;
    ran = true;
    // the window's own elements, up to (not including) what also holds the main menu
    for (let w = cards; w && w !== document.body && !w.querySelector(`.${MS}playButtonContainer`); w = w.parentElement) w.setAttribute('data-tk-pickhide', '');
    try { then(cards); } catch (e) { hud.warn('play window', e); }
    end();
  };
  const obs = new MutationObserver(seen);
  obs.observe(document.body, { childList: true, subtree: true });
  const timer = setTimeout(end, 1500);
  hud._picking = true;
  html.setAttribute('data-tk-picking', '');
  play.click();
  seen();
  return true;
}
/** The Play window's tiles (names, pictures, locked), read whenever it is open; kept in the settings. */
function readPickWindow() {
  const cards = document.querySelector(`.${BP}modeCards`);
  if (!cards || cards === hud._pickReadFrom) return;
  hud._pickReadFrom = cards;
  const t = pickTiles(cards);
  if (!Object.keys(t).length) return;
  const names = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, { name: v.name, off: v.off, img: v.img }]));
  if (JSON.stringify(names) !== JSON.stringify(settings.playTiles || null)) { settings.playTiles = names; save(); }
}
const PICK_DEFAULT = { quick: { name: 'Quick battle' }, pro: { name: 'Pro battles' }, modes: { name: 'Modes' } };
// the block's corners: only its top ones round (the Quick access row sits right under it)
// (inside the block's 1px frame: a little less round, so the corners nest)
const PLAY_ROUND = { quick: 'calc(.45em - 1px) 0 0 0', pro: '0 calc(.45em - 1px) 0 0', modes: '0', event: '0' };
// the lines: rgba(255,255,255,.16) over the tiles' #0b1e2a, as a solid colour (the block's background shows
// through its 1px gaps; tiles have no borders of their own: changing their width on hover made them jump)
const PLAY_LINE = 'rgb(50,66,76)';
function playQuick() {
  const block = document.querySelector(`.${MS}playButtonContainer`);
  let row = document.querySelector('[data-tk-playrow]');
  const r = block && block.getBoundingClientRect();
  // PLAY itself is hidden (the block takes its place; hidden, not removed: the quick buttons open the game's
  // Play window through it)
  let hide = document.getElementById('tk-play-css');
  if (settings.playButtons !== false && !hide) {
    hide = document.createElement('style');
    hide.id = 'tk-play-css';
    hide.textContent = `.${MS}playButtonContainer { visibility: hidden !important; }`;
    document.head.append(hide);
  } else if (settings.playButtons === false && hide) hide.remove();
  if (!block || !r.width || settings.playButtons === false) {
    if (row) row.remove();
    document.querySelectorAll('[data-tk-menushift]').forEach((e) => { e.style.transform = ''; e.removeAttribute('data-tk-menushift'); });
    return;
  }
  // the names and pictures as last seen in the Play window (until it was opened once: plain names)
  const names = settings.playTiles && Object.keys(settings.playTiles).length ? settings.playTiles : PICK_DEFAULT;
  if (!row) {
    row = document.createElement('div');
    row.setAttribute('data-tk-playrow', '');
    // (one block in four in PLAY's place: Quick battle, Pro battles / Modes, event)
    // (one layer above the Quick access row: a hovered tile grows over it)
    row.style.cssText = 'position:fixed;z-index:6;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:1fr 1fr;box-sizing:border-box;font-family:RubikRegular,sans-serif;'
      + `background:${PLAY_LINE};border:1px solid ${PLAY_LINE};border-radius:.45em .45em 0 0`;
    for (const t of ['mousedown', 'pointerdown', 'click']) row.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(row);
  }
  const key = JSON.stringify(names);
  if (row._key !== key) {
    row._key = key;
    row.textContent = '';
    // each tile grows from the block's centre outwards under the mouse (Quick battle up and left, ...):
    // it never covers the other three
    const corner = { quick: 'right bottom', pro: 'left bottom', modes: 'right top', event: 'left top' };
    const cell = { quick: '1 / 1', pro: '1 / 2', modes: '2 / 1', event: '2 / 2' };
    for (const k of ['quick', 'pro', 'modes', 'event']) {
      if (!names[k]) continue;
      // a tile: the Play window tile's picture, a dark fade from the bottom, the name bottom-left
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-tk-tile', k); // (which one: the number keys, numKeyTargets)
      // (one 1px line between the four: the block's gaps; only the block's outer corners rounded)
      // (will-change: always its own layer, so starting the scale doesn't repaint it: that blinked the frame)
      b.style.cssText = `grid-area:${cell[k]};position:relative;z-index:1;min-width:0;min-height:0;width:100%;height:100%;padding:0;border-radius:${PLAY_ROUND[k]};cursor:pointer;overflow:hidden;`
        + `font:inherit;color:#fff;background:#0b1e2a;border:0;transform-origin:${corner[k]};will-change:transform;`
        + 'transition:transform .18s ease,box-shadow .18s ease,border-radius .18s ease';
      const pic = document.createElement('span');
      pic.style.cssText = 'position:absolute;inset:0;background-position:center;background-size:cover;filter:brightness(.8) saturate(.95);'
        + 'transition:filter .15s,transform .25s';
      if (names[k].img) pic.style.backgroundImage = `url("${names[k].img}")`;
      const fade = document.createElement('span');
      fade.style.cssText = 'position:absolute;inset:0;background:linear-gradient(to top,rgba(2,14,22,.92) 0%,rgba(2,14,22,.55) 45%,rgba(2,14,22,.1) 100%)';
      const label = document.createElement('span');
      label.textContent = names[k].name;
      // (the game's bold font, as its menu entries)
      label.style.cssText = 'position:absolute;left:.7em;right:.5em;bottom:.55em;text-align:left;font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;'
        + 'font-size:.95em;line-height:1.1;letter-spacing:.02em;text-transform:uppercase;white-space:normal;text-shadow:0 1px 3px rgba(0,0,0,.8)';
      // the hover frame: drawn on top (an inset shadow), so the tile's size never changes
      const frame = document.createElement('span');
      frame.style.cssText = 'position:absolute;inset:0;border-radius:inherit;pointer-events:none;box-shadow:inset 0 0 0 2px rgba(118,255,51,.85);'
        + 'opacity:0;transition:opacity .12s';
      b.append(pic, fade, label, frame);
      // (a locked tile: its contents faded, the tile itself stays solid over the block's line colour)
      if (names[k].off) { pic.style.opacity = label.style.opacity = '.5'; pic.style.filter = 'grayscale(1) brightness(.6)'; }
      b.addEventListener('mouseenter', () => {
        frame.style.opacity = '1';
        if (!names[k].off) {
          pic.style.filter = 'brightness(1) saturate(1.05)'; pic.style.transform = 'scale(1.06)';
          b.style.transform = 'scale(1.06)'; b.style.zIndex = '2'; b.style.boxShadow = '0 .5em 1.4em rgba(0,0,0,.5)';
          // (lifted out of the block: its outer corner round, the bottom ones too)
          b.style.borderRadius = ({ quick: '.45em 0 0 0', pro: '0 .45em 0 0', modes: '0 0 0 .45em', event: '0 0 .45em 0' })[k];
        }
      });
      b.addEventListener('mouseleave', () => {
        frame.style.opacity = '0';
        pic.style.transform = '';
        b.style.transform = ''; b.style.zIndex = '1'; b.style.boxShadow = '';
        b.style.borderRadius = PLAY_ROUND[k];
        pic.style.filter = names[k].off ? 'grayscale(1) brightness(.6)' : 'brightness(.8) saturate(.95)';
      });
      b.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        withPickWindow((cards) => {
          const t = pickTiles(cards)[k];
          if (t) t.el.click();
        });
      });
      row.append(b);
    }
  }
  // the block in PLAY's place, a little bigger (12%, from PLAY's top left; the four touching); right
  // under it "Quick access", then the battle link field: the menu list moves down for them
  const fs = parseFloat(getComputedStyle(block).fontSize) || 16;
  const gap = Math.round(0.5 * fs);
  const bw = Math.round(r.width * 1.12), bh = Math.round(r.height * 1.12);
  const want = { left: `${Math.round(r.left)}px`, top: `${Math.round(r.top)}px`, width: `${bw}px`, height: `${bh}px`,
    gap: '1px', fontSize: `${fs}px` };
  for (const k in want) if (row.style[k] !== want[k]) row.style[k] = want[k];
  // dimmed along with a see-through layer of the game (servers restart), hidden under a window
  coverLook(row, coverAt(block, r));
  // (moved down, the menu list's box reaches over the icons at the bottom left: only its entries take the mouse)
  if (!document.getElementById('tk-menushift-css')) {
    const st = document.createElement('style');
    st.id = 'tk-menushift-css';
    // (the list itself is a tall ul: only its entries take the mouse; the game's client info line at the
    // bottom is a full-width strip of text over the icons too)
    st.textContent = '[data-tk-menushift], [data-tk-menushift] ul { pointer-events: none !important; }'
      + ' [data-tk-menushift] li, [data-tk-menushift] li * { pointer-events: auto !important; }'
      + ' .ClientInfoComponentStyle-main { pointer-events: none !important; }';
    document.head.append(st);
  }
  const menu = document.querySelector(`.${MS}blockMainMenu`);
  if (menu) {
    const cur = parseFloat((menu.style.transform.match(/-?[\d.]+/) || [0])[0]) || 0;
    const top = menu.getBoundingClientRect().top - cur;
    // (the block (bigger than PLAY), the "Quick access" row right under it, the battle link field: 2.4em each)
    const quick = Math.round(2.4 * fs);
    const link = menuLinkOn() ? gap + Math.round(2.4 * fs) : 0;
    const need = Math.max(0, Math.round(r.top + bh + quick + link + gap - top));
    const tr = need ? `translateY(${need}px)` : '';
    if (menu.style.transform !== tr) { menu.style.transform = tr; menu.setAttribute('data-tk-menushift', ''); }
  }
}
/**
 * In the lobby (not in a battle) the battle list is asked for when it isn't loaded (as the game's
 * Pro Battles screen does), so the friends list has its battles right away. At most every 15 s.
 */
function preloadList() {
  if (settings.friendBattles === false && settings.listFriends === false) return;
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !store || !nav.loaded) return;
  askList(nav, store);
}
/**
 * Asks the server for the battle list (friend lines, battle list friends) while it isn't there:
 * soon again if the first ask goes unanswered: right after start the lobby answers only after some
 * seconds (log: asks at 3.5 s and 5.5 s unanswered, the one at 9.5 s answered in 1.8 s), so every
 * 1.5 s for the first 8 asks, then every 15 s.
 */
function askList(nav, store) {
  // The request (the Pro Battles screen's own, handled by the game's lobby battle-select model, which
  // asks the server) must never go out around a battle start: the server drops the list when a battle
  // starts, and asks made while the battle loaded were answered into the battle, waking the lobby there
  // (Tab opened the lobby chat in battle, 0.1.113-0.1.131). So:
  if (nav.loaded(store)) { hud._frTries = 0; hud._listHad = true; return; }
  // 1) the list just went away (had it, now not): a battle is starting; wait (the battle itself resets this)
  if (hud._listHad) { hud._listHad = false; hud._listGone = Date.now(); }
  if (nav.inBattle(store)) { hud._listGone = 0; return; }
  if (hud._listGone && Date.now() - hud._listGone < 15000) return;
  // 2) only while a lobby screen is showing and not covered (by the battle's loading screen, say). (Main
  // menu: PLAY, not the menu list, which the client makes ignore the mouse, so the check would see through
  // it; garage: its cards / item row)
  const lobby = [...document.querySelectorAll(`.${MS}playButtonContainer, .${PB}battlesContainer, .${PB}scrollBattlePick, .MountedItemsStyle-containerBlockGarage, .ListItemsComponentStyle-itemsListContainer, ${FR_BOX}`)]
    .find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && freeAt(el, r); });
  if (!lobby) return;
  const wait = (hud._frTries || 0) < 8 ? 1500 : 15000;
  if (hud._frTries && Date.now() - (hud._frAsked || 0) < wait) return;
  hud._frAsked = Date.now();
  hud._frTries = (hud._frTries || 0) + 1;
  try { nav.request(store); } catch (e) { hud.warn('battle list request', e); }
}

/**
 * In a battle, for the pause menu's "Invite friends" screen: the battle list is asked for (the server
 * dropped it at the battle's start), as the pause menu's battle list does: already when the pause menu
 * opens (the answer takes a second or two, so it's mostly there when Invite friends opens), and on that
 * screen. Safe only with patch chatTabBattle (asked in a battle, the lobby chat took Tab before it):
 * without it, no lines there. At most every 1.5 s for the first 8 asks, then every 15 s.
 */
function askListInvite(nav, store) {
  if (settings.friendBattles === false || !nav.inBattle(store)) return;
  if (nav.loaded(store)) { hud._invTries = 0; return; }
  // (not on the results screen: it is an auto-pause too, its AFK countdown runs; not in a battle's first 3 s: the
  // server drops the list as a battle starts. 15 s until 0.2.13: a margin from before patch chatTabBattle (0.1.136) fixed
  // the real cause (an early answer woke the lobby chat's Tab in the battle); this ask runs only with that patch on, and
  // an ask the server drops is asked again after 1.5 s)
  if (document.querySelector(RESULTS_SEL)) return;
  if (!hud._bt || Date.now() - hud._bt.start < 3000) return;
  const box = document.querySelector(FR_INVITE);
  const br = box && box.getBoundingClientRect();
  const onScreen = !!(br && br.width && freeAt(box, br));
  // (paused = the pause menu itself is on screen and its AFK countdown runs)
  const pause = [...document.querySelectorAll('[class*="BattlePauseMenuComponentStyle-"]')].some((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  if (!onScreen && !(pause && (afkLeft(store) || 0) > 0)) return;
  if (hud._chatTabOk == null) {
    if (!hud._reportAsking) {
      hud._reportAsking = true;
      ipcRenderer.invoke('tk:patch-report').then((r) => { hud._chatTabOk = Array.isArray(r) && r.some((p) => p.id === 'chatTabBattle' && p.ok); })
        .catch(() => { hud._chatTabOk = false; });
    }
    return;
  }
  if (!hud._chatTabOk) return;
  const wait = (hud._invTries || 0) < 8 ? 1500 : 15000;
  if (hud._invTries && Date.now() - (hud._invAsked || 0) < wait) return;
  hud._invAsked = Date.now();
  hud._invTries = (hud._invTries || 0) + 1;
  try { nav.request(store); } catch (e) { hud.warn('battle list request (invite friends)', e); }
}

/*
 * The favourite: a label in the PLAY tile (bottom right), "★ Railgun Master ▾". It opens the battle
 * list on that tab; ▾ (or a right click) picks the tab. The tab names are the battle list's own (the
 * game's language), read whenever the list is open; English until then.
 */
const FAV_DEFAULT = ['Pro battles', 'Railgun Master', 'Sport', 'Parkour', 'Hyper'];
// the Modes page (div.blockCard.descriptionMode, its name in an h2), in its order
const MODE_DEFAULT = ['Quick battle', 'Team deathmatch', 'Control points', 'Capture the flag', 'Siege', 'Juggernaut', 'Rugby', 'Assault'];
const MODE_CARD = '.blockCard.descriptionMode';
/** A name the game writes in capitals (the Modes page) in normal case: "TEAM DEATHMATCH" -> "Team deathmatch". */
const niceCase = (s) => (s && s === s.toUpperCase() && s !== s.toLowerCase() ? s.charAt(0) + s.slice(1).toLowerCase() : s);
/** The favourite: { name } (a battle list tab) or { mode: true, name, index } (a Modes page card). */
function favOf() {
  const f = settings.playFav;
  if (!f) return null;
  if (typeof f === 'string') return { name: f };
  return f.mode ? { mode: true, name: f.mode, index: f.index } : null;
}
/** The Modes page's card names (read whenever it is open; kept in the settings). */
function learnModes() {
  const names = [...document.querySelectorAll(`${MODE_CARD} h2`)].map((h) => h.textContent.trim()).filter(Boolean);
  if (names.length >= 4 && JSON.stringify(names) !== JSON.stringify(settings.modeNames || null)) { settings.modeNames = names; save(); }
}
/*
 * A matchmaking mode: the Play window (hidden) -> its Modes tile -> the Modes page, whose cards stay
 * hidden until the chosen one is clicked (by its name, else by its place). The game does the rest.
 */
function openMode(f) {
  if (!document.getElementById('tk-modepick-css')) {
    const st = document.createElement('style');
    st.id = 'tk-modepick-css';
    st.textContent = `html[data-tk-modepick] ${MODE_CARD} { visibility: hidden !important; }`;
    document.head.append(st);
  }
  const html = document.documentElement;
  const ok = withPickWindow((cards) => {
    const t = pickTiles(cards).modes;
    if (!t || t.off) return; // (locked: the Play window shows)
    html.setAttribute('data-tk-modepick', '');
    t.el.click();
    const started = Date.now();
    clearInterval(hud._modeWait);
    hud._modeWait = setInterval(() => {
      const list = [...document.querySelectorAll(MODE_CARD)];
      if (list.length) {
        clearInterval(hud._modeWait);
        const card = list.find((c) => { const h = c.querySelector('h2'); return h && tabKey(h.textContent) === tabKey(f.name); }) || list[f.index];
        if (card) card.click();
        setTimeout(() => html.removeAttribute('data-tk-modepick'), 300);
      } else if (Date.now() - started > 4000) { clearInterval(hud._modeWait); html.removeAttribute('data-tk-modepick'); }
    }, 30);
  });
  if (!ok) html.removeAttribute('data-tk-modepick');
}
const tabKey = (s) => String(s || '').trim().toLowerCase();
/** The battle list's tab names (read whenever it is open; kept in the settings). */
function learnTabs() {
  const tabs = document.querySelector(`.${PB}navigationBlock .${PB}section`);
  if (!tabs) return;
  const names = [];
  for (const e of tabs.querySelectorAll('*')) {
    if (e.children.length) continue;
    const t = e.textContent.trim();
    if (t.length > 1 && !/^\d+$/.test(t) && !names.includes(t)) names.push(t);
  }
  if (names.length >= 2 && JSON.stringify(names) !== JSON.stringify(settings.listTabs || null)) { settings.listTabs = names; save(); }
}
/** The battle list's tab element with that name (to click it). */
function listTab(name) {
  const tabs = document.querySelector(`.${PB}navigationBlock .${PB}section`);
  if (!tabs) return null;
  for (const e of tabs.querySelectorAll('*')) if (!e.children.length && tabKey(e.textContent) === tabKey(name)) return e;
  return null;
}
/** Opens the battle list on the tab with that name. */
function openListTab(name) {
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !store) return;
  // a battle of that type: its format object, selected the way the game's format cards do
  const b = nav.loaded(store) ? (nav.allBattles(store) || []).find((x) => tabKey(x.formatName) === tabKey(name)) : null;
  try {
    if (b && b.format) store.cas(nav.selectFormat(b.format));
    store.cas(nav.list());
  } catch (e) { hud.warn('favourite', e); return; }
  if (b) return;
  // otherwise: click its tab once the list is there
  const started = Date.now();
  clearInterval(hud._favWait);
  hud._favWait = setInterval(() => {
    const t = listTab(name);
    if (t) { clearInterval(hud._favWait); t.click(); } else if (Date.now() - started > 5000) clearInterval(hud._favWait);
  }, 100);
}
/** A small menu at the mouse (the look of the game's context menus): items [{text, act, on}]. */
function chooseMenu(x, y, title, items) {
  document.querySelectorAll('[data-tk-linkmenu]').forEach((e) => e.remove());
  const menu = document.createElement('div');
  menu.setAttribute('data-tk-linkmenu', '');
  menu.style.cssText = 'position:fixed;z-index:2147483000;min-width:12em;padding:.35em 0;border-radius:.375em;box-sizing:border-box;'
    + 'background:rgba(0,25,38,.97);border:1px solid rgba(255,255,255,.12);box-shadow:0 .5em 1.5em rgba(0,0,0,.5);'
    + 'font-family:RubikRegular,sans-serif;font-size:15px;color:#fff;user-select:none';
  // (in and out quickly: a fade with a small slide from its top; a closing menu no longer takes clicks)
  const SHUT = 'translateY(-.35em) scale(.98)';
  const close = () => {
    if (menu._closing) return;
    menu._closing = true;
    menu.setAttribute('data-tk-closing', '');
    window.removeEventListener('mousedown', away, true); window.removeEventListener('keydown', esc, true); window.removeEventListener('blur', close); window.removeEventListener('resize', close);
    menu.style.pointerEvents = 'none';
    menu.style.opacity = '0';
    menu.style.transform = SHUT;
    setTimeout(() => menu.remove(), 140);
  };
  menu._close = close;
  const away = (e) => { if (!menu.contains(e.target)) close(); };
  const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
  if (title) {
    const h = document.createElement('div');
    h.textContent = title;
    h.style.cssText = 'padding:.3em 1.1em .45em;font-size:.75em;letter-spacing:.06em;text-transform:uppercase;color:rgba(255,255,255,.5)';
    menu.append(h);
  }
  for (const it of items) {
    if (it.head) { // a group heading
      const g = document.createElement('div');
      g.textContent = it.head;
      g.style.cssText = 'padding:.55em 1.1em .2em;font-size:.68em;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.38);border-top:1px solid rgba(255,255,255,.07);margin-top:.25em';
      menu.append(g);
      continue;
    }
    const el = document.createElement('div');
    el.textContent = (it.on ? '★ ' : '') + it.text;
    el.style.cssText = `padding:.45em 1.1em;cursor:pointer;white-space:nowrap;${it.on ? 'color:#ffd24a' : ''}`;
    el.addEventListener('mouseenter', () => { el.style.background = 'rgba(255,255,255,.08)'; });
    el.addEventListener('mouseleave', () => { el.style.background = ''; });
    el.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    el.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); close(); it.act(); });
    menu.append(el);
  }
  document.body.append(menu);
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
  // (measured first at its real size, then started shut and opened on the next frames)
  menu.style.opacity = '0';
  menu.style.transform = SHUT;
  menu.style.transformOrigin = 'top left';
  menu.style.transition = 'opacity .12s ease-out, transform .12s ease-out';
  requestAnimationFrame(() => requestAnimationFrame(() => { if (!menu._closing) { menu.style.opacity = '1'; menu.style.transform = 'none'; } }));
  setTimeout(() => {
    window.addEventListener('mousedown', away, true);
    window.addEventListener('keydown', esc, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
  }, 0);
}
function playFavourite() {
  const block = document.querySelector(`.${MS}playButtonContainer`);
  const grid = document.querySelector('[data-tk-playrow]');
  let fav = document.querySelector('[data-tk-fav]');
  let quick = document.querySelector('[data-tk-quickrow]');
  const r = block && block.getBoundingClientRect();
  if (!block || !r.width || !grid || settings.playButtons === false) { if (fav) fav.remove(); if (quick) quick.remove(); return; }
  // the row under the PLAY block: "Quick access" and the favourite's dropdown (in the look of the link field)
  if (!quick) {
    quick = document.createElement('div');
    quick.setAttribute('data-tk-quickrow', '');
    // (the game's own fonts and the same frame as the PLAY block and the link field)
    quick.style.cssText = 'position:fixed;z-index:5;display:flex;align-items:stretch;box-sizing:border-box;overflow:hidden;'
      + 'background:rgb(8,24,34);border:1px solid rgba(255,255,255,.16);box-shadow:0 .25em 1em rgba(0,0,0,.35);font-family:BaseFontMedium,FallbackFontMedium,RubikRegular,sans-serif';
    const lab = document.createElement('span');
    lab.textContent = 'Quick access';
    lab.style.cssText = 'flex:none;display:flex;align-items:center;padding:0 .9em;font-size:.72em;letter-spacing:.08em;text-transform:uppercase;color:rgba(191,213,255,.75);'
      + 'border-right:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03)';
    quick.append(lab);
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'click']) quick.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(quick);
  }
  const choose = (x, y) => {
    const tabs = settings.listTabs && settings.listTabs.length ? settings.listTabs : FAV_DEFAULT;
    // (not Quick battle: it has its own button)
    const modes = (settings.modeNames && settings.modeNames.length ? settings.modeNames : MODE_DEFAULT).slice(1);
    const cur = favOf();
    const pickIt = (v) => () => { settings.playFav = v; save(); if (fav) fav._key = null; };
    chooseMenu(x, y, 'Choose your favourite mode for quick access', [
      { head: 'Battle list' },
      ...tabs.map((n) => ({ text: n, on: !!cur && !cur.mode && tabKey(cur.name) === tabKey(n), act: pickIt(n) })),
      { head: 'Matchmaking' },
      ...modes.map((n, i) => ({ text: niceCase(n), on: !!cur && !!cur.mode && tabKey(cur.name) === tabKey(n), act: pickIt({ mode: n, index: i + 1 }) })),
    ]);
  };
  if (!fav) {
    fav = document.createElement('div');
    fav.setAttribute('data-tk-fav', '');
    // (the rest of the "Quick access" row: the favourite, then a chevron to choose another)
    fav.style.cssText = 'flex:1;min-width:0;display:flex;align-items:stretch;box-sizing:border-box';
    const go = document.createElement('button');
    go.type = 'button';
    go.setAttribute('data-tk-favgo', '');
    go.style.cssText = 'flex:1;min-width:0;display:flex;align-items:center;gap:.5em;padding:0 .9em;border:0;background:transparent;color:#fff;cursor:pointer;'
      + 'font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:.82em;letter-spacing:.03em;text-transform:uppercase;white-space:nowrap;overflow:hidden;transition:background .12s';
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.innerHTML = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9.5l6 6 6-6"/></svg>';
    
    pick.style.cssText = 'flex:none;display:flex;align-items:center;justify-content:center;width:2.6em;border:0;border-left:1px solid rgba(255,255,255,.1);'
      + 'background:transparent;color:rgba(191,213,255,.8);cursor:pointer;font:inherit;transition:background .12s,color .12s';
    for (const b of [go, pick]) {
      b.addEventListener('mouseenter', () => { b.style.background = 'rgba(255,255,255,.07)'; b.style.color = '#fff'; });
      b.addEventListener('mouseleave', () => { b.style.background = 'transparent'; b.style.color = b === pick ? 'rgba(191,213,255,.8)' : '#fff'; });
    }
    go.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const f = favOf();
      if (f && f.mode) openMode(f); else if (f) openListTab(f.name); else { const br = fav.getBoundingClientRect(); choose(br.left, br.bottom + 4); }
    });
    // (a second click on ▾ closes the list: the list closes itself on any press outside it, the arrow
    // too, so the click after it would open it again; pointerdown comes first and notes it was open)
    pick.addEventListener('pointerdown', () => { pick._wasOpen = !!document.querySelector('[data-tk-linkmenu]:not([data-tk-closing])'); });
    pick.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      // (already closing by the press outside it: let it fade out)
      if (pick._wasOpen) { pick._wasOpen = false; document.querySelectorAll('[data-tk-linkmenu]').forEach((x) => (x._close ? x._close() : x.remove())); return; }
      const br = fav.getBoundingClientRect(); choose(br.left, br.bottom + 4);
    });
    fav.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); choose(e.clientX, e.clientY); });
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'click']) fav.addEventListener(t, (e) => e.stopPropagation());
    fav.append(go, pick);
  }
  if (fav.parentElement !== quick) quick.append(fav);
  const fv = favOf();
  const key = fv ? JSON.stringify(fv) : '';
  if (fav._key !== key) {
    fav._key = key;
    const go = fav.querySelector('[data-tk-favgo]');
    go.textContent = '';
    const star = document.createElement('span');
    star.textContent = '★';
    star.style.cssText = 'color:#ffd24a;font-size:1.15em;line-height:1';
    go.append(star, fv ? fv.name : 'Favourite');
    go.title = '';
  }
  // the row right under the PLAY block (touching: its top corners square, the block's bottom ones too),
  // as wide as it; dimmed / hidden with the block when the game covers the menu
  const fs = parseFloat(getComputedStyle(block).fontSize) || 16;
  const gr = grid.getBoundingClientRect();
  const rad = Math.round(0.45 * fs);
  const want = { left: `${Math.round(gr.left)}px`, top: `${Math.round(gr.top + parseFloat(grid.style.height || gr.height))}px`, width: `${Math.round(gr.width)}px`,
    height: `${Math.round(2.4 * fs)}px`, fontSize: `${fs}px`, borderRadius: `0 0 ${rad}px ${rad}px`, borderTopWidth: '0px' };
  for (const k in want) if (quick.style[k] !== want[k]) quick.style[k] = want[k];
  coverLook(quick, coverAt(block, r));
}
/* ------------------------------------------------------------------ garage
 * Item views: the game's tab bar (Q, Turrets ... Paints, E) in GarageMenuComponentStyle-
 * garageMenuContainer > MenuComponentStyle-blockButtonsQECommunity (-buttonQE, then
 * MenuComponentStyle-mainMenuItem, the active one -activeMenu); the carousel
 * ListItemsComponentStyle-itemsListContainer (paints: inside PaintsCollectionComponentStyle-
 * blockPaints with the rarity row). Main screen: MountedItemsStyle-containerBlockGarage with the
 * cards (MountedItemsStyle-commonBlockForTurretsHulls ...), the GS box TankParametersStyle-
 * leftParamsContainer. Tabs by place: 0 turrets, 1 hulls, 2 grenades, 3 drones, 4 protection,
 * 5 supplies, 6 paints.
 */
const G_TAB_CAT = { 0: 'WEAPON', 1: 'ARMOR', 4: 'RESISTANCE_MODULE', 6: 'PAINT' };
const garageTabs = () => [...document.querySelectorAll('.GarageMenuComponentStyle-garageMenuContainer .MenuComponentStyle-mainMenuItem')];
const garageTabIndex = () => garageTabs().findIndex((t) => t.classList.contains('-activeMenu'));
function garageData() {
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !nav.garageItems || !store) return null;
  try { return nav.garageItems(store); } catch (e) { return null; }
}
/*
 * An item's picture. Its preview is a resource: an id and a version (Kotlin Longs, two 32-bit
 * halves). The game's images are at <host>/<id high 32 bits>/<low >> 16>/<low >> 8 & 255>/<low & 255>/
 * <version>/image.webp, every part in octal (e.g. 0/114/144/10/27006222040251).
 */
function itemPic(i) {
  const isLong = (v) => v && typeof v === 'object' && Object.values(v).length === 2 && Object.values(v).every((x) => typeof x === 'number');
  const find = (v, d) => { // the object holding the id and version Longs
    if (!v || typeof v !== 'object' || d > 3) return null;
    if (typeof v === 'string') return null;
    const longs = Object.values(v).filter(isLong);
    if (longs.length >= 2) return longs;
    for (const x of Object.values(v)) { const r = find(x, d + 1); if (r) return r; }
    return null;
  };
  if (typeof (i && i.preview) === 'string') return /^https?:/.test(i.preview) ? i.preview : null;
  const l = find(i && i.preview, 0);
  if (!l) return null;
  const [idLo, idHi] = Object.values(l[0]), [vLo, vHi] = Object.values(l[1]);
  const lo = idLo >>> 0, oct = (n) => n.toString(8);
  const version = ((BigInt(vHi >>> 0) << 32n) | BigInt(vLo >>> 0)).toString(8);
  if (!hud._resHost) { // the host the game's own item pictures come from
    const img = [...document.images].find((x) => /\/image\.(webp|png|svg)/.test(x.src));
    hud._resHost = img ? new URL(img.src).origin : 'https://s.eu.tankionline.com';
  }
  return `${hud._resHost}/${oct(idHi >>> 0)}/${oct(lo >>> 16)}/${oct((lo >>> 8) & 255)}/${oct(lo & 255)}/${version}/image.webp`;
}

/** A: the tab bar again under the carousel (the mouse is down there); the carousel moves up for it. */
function garageBar() {
  const menu = document.querySelector('.GarageMenuComponentStyle-garageMenuContainer .MenuComponentStyle-blockButtonsQECommunity');
  const list = document.querySelector('.ListItemsComponentStyle-itemsListContainer');
  let bar = document.querySelector('[data-tk-gbar]');
  const shifted = document.querySelector('[data-tk-gshift]');
  // the game's own bar at the top: invisible (still there, the copy clicks its tabs)
  let hide = document.getElementById('tk-gbar-css');
  if (settings.garageTools !== false && !hide) {
    hide = document.createElement('style');
    hide.id = 'tk-gbar-css';
    // (the lift is a rule, so a newly shown carousel is up there right away, no jump)
    hide.textContent = 'body:has([data-tk-gbar]) .GarageMenuComponentStyle-garageMenuContainer { visibility: hidden !important; }'
      + ' body:has([data-tk-gbar]) .PaintsCollectionComponentStyle-blockPaints,'
      + ' body:has([data-tk-gbar]) .ListItemsComponentStyle-itemsListContainer:not(.PaintsCollectionComponentStyle-blockPaints .ListItemsComponentStyle-itemsListContainer)'
      // (protection: the slots + UNEQUIP ALL sit right above the carousel, so they go up with it)
      + ', body:has([data-tk-gbar]) .GarageProtectionsComponentStyle-blockParametersProtection > :has(.GarageProtectionsComponentStyle-containerEquipmentCannon)'
      + ' { translate: 0 calc(-1 * var(--tk-glift, 0px)) !important; z-index: 3; }'
      // (moved up, the carousel lies in the tank preview's area: above it, so it takes clicks; and no
      // slide-in, which looked like a jump with the carousel up there)
      + ' body:has([data-tk-gbar]) .PaintsCollectionComponentStyle-blockPaints.-appearFromBottom,'
      + ' body:has([data-tk-gbar]) .PaintsCollectionComponentStyle-blockPaints .-appearFromBottom,'
      + ' body:has([data-tk-gbar]) .ListItemsComponentStyle-itemsListContainer.-appearFromBottom { animation: none !important; }';
    document.head.append(hide);
  } else if (settings.garageTools === false && hide) hide.remove();
  if (shifted) { shifted.style.translate = ''; shifted.removeAttribute('data-tk-gshift'); } // (0.1.97's way)
  if (!menu || !list || settings.garageTools === false) {
    if (bar) bar.remove();
    return;
  }
  const items = [...menu.querySelectorAll('.MenuComponentStyle-mainMenuItem')];
  const sig = items.map((t) => `${t.textContent}|${t.classList.contains('-activeMenu')}`).join(',');
  if (!bar) {
    bar = document.createElement('div');
    bar.setAttribute('data-tk-gbar', '');
    bar.style.cssText = 'position:fixed;z-index:5;display:flex;justify-content:center';
    for (const t of ['mousedown', 'pointerdown']) bar.addEventListener(t, (e) => e.stopPropagation());
    bar.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const m = document.querySelector('.GarageMenuComponentStyle-garageMenuContainer .MenuComponentStyle-blockButtonsQECommunity');
      if (!m) return;
      const qe = e.target.closest('.-buttonQE'), tab = e.target.closest('.MenuComponentStyle-mainMenuItem');
      if (qe) { const all = [...bar.querySelectorAll('.-buttonQE')]; const orig = [...m.querySelectorAll('.-buttonQE')][all.indexOf(qe)]; if (orig) orig.click(); }
      else if (tab) { const all = [...bar.querySelectorAll('.MenuComponentStyle-mainMenuItem')]; const orig = [...m.querySelectorAll('.MenuComponentStyle-mainMenuItem')][all.indexOf(tab)]; if (orig) orig.click(); }
    });
    document.body.append(bar);
  }
  if (bar._sig !== sig) { // a copy of the game's bar (its look); clicks go to the game's own tabs
    bar._sig = sig;
    bar.textContent = '';
    const copy = menu.cloneNode(true);
    copy.querySelectorAll('.MenuComponentStyle-mainMenuItem, .-buttonQE').forEach((x) => { x.style.cursor = 'pointer'; });
    bar.append(copy);
  }
  // the bar right above the info line at the bottom; the carousel (with the paints' rarity row) up
  // just enough to sit above it. (CSS translate, apart from the transform the game animates)
  const mr = menu.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(menu).fontSize) || 16;
  const gap = Math.round(0.3 * fs);
  const info = document.querySelector('.ClientInfoComponentStyle-container') || document.querySelector('.ClientInfoComponentStyle-main');
  const infoTop = info && info.getBoundingClientRect().height ? info.getBoundingClientRect().top : innerHeight;
  const barTop = Math.round(infoTop - gap - mr.height);
  // (z-index needs a positioned element: the carousel block gets position relative if it has none)
  const block = list.closest('.PaintsCollectionComponentStyle-blockPaints') || list;
  if (getComputedStyle(block).position === 'static') block.style.position = 'relative';
  const root = document.documentElement;
  const cur = parseFloat(root.style.getPropertyValue('--tk-glift')) || 0;
  const bottom0 = list.getBoundingClientRect().bottom + cur; // (where the game has it)
  const lift = Math.max(0, Math.round(bottom0 - (barTop - gap)));
  if (Math.abs(lift - cur) >= 1) root.style.setProperty('--tk-glift', `${lift}px`);
  const want = { left: `${Math.round(mr.left)}px`, top: `${barTop}px`, width: `${Math.round(mr.width)}px`, height: `${Math.round(mr.height)}px` };
  for (const k in want) if (bar.style[k] !== want[k]) bar.style[k] = want[k];
}

/**
 * B: your paint as a little box inside the Hulls card on the garage's main screen (top right, the
 * title is top left, devices and the upgrade arrow at the bottom), like the favourite in PLAY.
 * A click opens the paints with yours selected (not the hulls).
 */
function paintsCard() {
  document.querySelectorAll('[data-tk-paintcard]').forEach((x) => x.remove()); // (0.1.96-0.1.105's card)
  const box = document.querySelector('.MountedItemsStyle-containerBlockGarage');
  const cards = box ? [...box.querySelectorAll('.MountedItemsStyle-commonBlockForTurretsHulls')] : [];
  // the Hulls card: by the game's tab name if known, else the second of Turrets / Hulls
  const hullName = settings.garageTabNames && settings.garageTabNames[1];
  const hulls = (hullName && cards.find((c) => { const t = c.querySelector('h1'); return t && t.textContent.trim().toLowerCase() === String(hullName).trim().toLowerCase(); })) || cards[1];
  let pb = document.querySelector('[data-tk-paintbox]');
  const r = hulls && hulls.getBoundingClientRect();
  if (!hulls || !r.width || settings.garageTools === false) { if (pb) pb.remove(); return; }
  if (!pb) {
    pb = document.createElement('div');
    pb.setAttribute('data-tk-paintbox', '');
    // (the picture fills the box; a light frame like the device icons at the bottom of the card. A box of its own,
    // not inside the card: inside, hovering it lit the whole Hulls card up (0.1.199))
    pb.style.cssText = 'position:fixed;z-index:6;box-sizing:border-box;border-radius:.3em;overflow:hidden;cursor:pointer;'
      + 'background:rgba(191,213,255,.12) center/cover no-repeat;border:.125em solid rgba(191,213,255,.45);'
      + 'box-shadow:inset 0 0 0 1px rgba(0,0,0,.35);transition:border-color .12s, scale .18s ease-in-out;transform-origin:center';
    // (hover: the game's yellow frame of its garage cards, rgb(255, 204, 0), no glow; and a little bigger)
    pb.addEventListener('mouseenter', () => { pb.style.borderColor = 'rgb(255,204,0)'; pb.style.scale = '1.08'; });
    pb.addEventListener('mouseleave', () => { pb.style.borderColor = 'rgba(191,213,255,.45)'; pb.style.scale = '1'; });
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) pb.addEventListener(t, (e) => e.stopPropagation());
    pb.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openPaints(); });
    document.body.append(pb);
  }
  pb._host = hulls;
  paintBoxFollow();
  const paint = (garageData() || []).find((i) => i.category === 'PAINT' && i.mounted);
  const src = paint && itemPic(paint);
  const bg = src ? `url("${src}")` : 'none';
  if (pb._bg !== bg) { pb._bg = bg; pb.style.backgroundImage = bg; }
}
/*
 * The paint box on its card every frame while the card is there: top right inside it, its size in em of the card's
 * text (the game scales by font size). So it flies in with the card when the game slides the cards in (it used to be
 * placed once a pass: left behind, then jumping). One getBoundingClientRect a frame, only on that screen.
 */
function paintBoxFollow() {
  if (hud._pbFollow) return;
  const step = () => {
    const pb = document.querySelector('[data-tk-paintbox]');
    const card = pb && pb._host;
    if (!pb || !card || !card.isConnected) { hud._pbFollow = 0; return; }
    const r = card.getBoundingClientRect();
    const fs = parseFloat(getComputedStyle(card).fontSize) || 16;
    const inset = Math.round(0.6 * fs), w = Math.round(4.2 * fs), h = Math.round(2.8 * fs);
    const want = { left: `${Math.round(r.right - inset - w)}px`, top: `${Math.round(r.top + inset)}px`, width: `${w}px`, height: `${h}px` };
    for (const k in want) if (pb.style[k] !== want[k]) pb.style[k] = want[k];
    hud._pbFollow = requestAnimationFrame(step);
  };
  step(); // (placed at once: a new box doesn't show in the corner for a frame)
}
/*
 * "TWEAKED" board over the game's logo on the main menu (0.2.11, his idea and sketch; setting tweakedBanner): a rough piece
 * of wood (PLANK_SVG) with the word carved in yellow, tilted up to the right over the logo's right part (plankLogo). When the
 * main menu is the first screen after the client starts or F5 it falls straight down into place once the main menu has
 * settled, bounces a little, and the logo shakes as it lands. Grows under the mouse, a click opens the F8 menu. Kept on the logo every frame (the header
 * slides in); gone under a game window, dimmed under a see-through layer (coverAt).
 */
const PLANK_TILT = -24;
// (it drops each time the main menu is the first screen after the client starts or F5, his wish; a battle first (F5 in a
// battle reconnects to it): not when the main menu comes later. hud._plankDone: dropped / not any more on this page)
// The board (viewBox 340 x 110, stretched to the box): an uneven outline with broken ends, wood shading across and along,
// grain lines clipped to it, a knot, a crack from the bottom edge, a nail at each end, a dark rim and a soft drop shadow.
const PLANK_SVG = '<svg viewBox="0 0 340 110" preserveAspectRatio="none" style="position:absolute;inset:-6% -2%;width:104%;height:112%;overflow:visible;'
  + 'filter:drop-shadow(0 .12em .18em rgba(0,0,0,.65))"><defs>'
  + '<linearGradient id="tkw1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c08d5a"/><stop offset=".45" stop-color="#a7743f"/><stop offset="1" stop-color="#7d522a"/></linearGradient>'
  + '<linearGradient id="tkw2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".22"/><stop offset=".18" stop-color="#000" stop-opacity="0"/>'
  + '<stop offset=".55" stop-color="#fff" stop-opacity=".05"/><stop offset=".85" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></linearGradient>'
  + '<clipPath id="tkwc"><path id="tkwp" d="M9 17 L27 11 L44 15 L70 9 L101 13 L133 7 L170 12 L205 6 L238 11 L268 7 L297 12 L322 9 L333 18 L327 31 L335 44 L329 58 L336 71 L328 84 L333 97 L309 102 '
  + 'L282 98 L250 104 L214 99 L178 105 L141 100 L104 104 L72 99 L43 104 L19 99 L7 92 L12 78 L4 66 L11 53 L5 40 L12 28 Z"/></clipPath></defs>'
  + '<g clip-path="url(#tkwc)"><rect width="340" height="110" fill="url(#tkw1)"/><rect width="340" height="110" fill="url(#tkw2)"/>'
  + '<g fill="none" stroke="#4e2f14" stroke-linecap="round" opacity=".45">'
  + '<path d="M0 24 C60 21 110 27 170 23 S280 20 340 25" stroke-width="1.6"/><path d="M14 36 C80 33 140 39 205 35" stroke-width="1.1"/>'
  + '<path d="M120 47 C180 45 250 50 340 46" stroke-width="1.3"/><path d="M0 58 C50 60 90 55 150 59" stroke-width="1"/>'
  + '<path d="M30 71 C110 68 170 74 250 70 S320 68 340 72" stroke-width="1.5"/><path d="M0 84 C70 86 130 81 190 85" stroke-width="1.1"/>'
  + '<path d="M170 93 C220 91 280 95 340 92" stroke-width="1.4"/></g>'
  + '<g fill="none" stroke="#4a2b11"><ellipse cx="262" cy="80" rx="15" ry="5.5" stroke-width="1.6" fill="#8a5a2c" fill-opacity=".7"/>'
  + '<ellipse cx="262" cy="80" rx="7" ry="2.4" stroke-width="1.1"/><path d="M228 79 C240 74 250 73 247 80 M277 81 C290 86 300 84 312 82" stroke-width="1.1" opacity=".6"/></g>'
  + '<path d="M96 104 L100 92 L97 86 L102 79" fill="none" stroke="#3b220c" stroke-width="1.4" stroke-linecap="round"/>'
  + '<rect width="340" height="110" fill="none" stroke="#fff3dc" stroke-opacity=".18" stroke-width="3" transform="translate(0 2)"/></g>'
  + '<use href="#tkwp" fill="none" stroke="#4a2a10" stroke-opacity=".8" stroke-width="1.6" stroke-linejoin="round"/>'
  + '<path d="M28 13 L44 17 L70 11 L101 15 L133 9 L170 14 L205 8 L238 13 L268 9 L297 14" fill="none" stroke="#f0c993" stroke-opacity=".35" stroke-width="1.4"/>'
  + '<g><circle cx="24" cy="56" r="5" fill="#59524a"/><circle cx="23" cy="55" r="3.4" fill="#a39b8f"/><circle cx="22.2" cy="54.2" r="1.2" fill="#e5dfd4"/>'
  + '<circle cx="316" cy="54" r="5" fill="#59524a"/><circle cx="315" cy="53" r="3.4" fill="#a39b8f"/><circle cx="314.2" cy="52.2" r="1.2" fill="#e5dfd4"/></g></svg>';
/*
 * The logo: only the main menu's, UserInfoContainerStyle-blockForIconTankiOnline > img (the iconTankiOnline picture; the
 * block is the bar's full width, the picture centred in it; from his outerHTML). No fallback: other screens' top bar titles
 * (BreadcrumbsComponentStyle-rootTitle, e.g. BATTLE LIST with its info icon) got the board (0.2.11).
 */
function plankLogo() {
  return [...document.querySelectorAll('.UserInfoContainerStyle-blockForIconTankiOnline img')].find((x) => x.getClientRects().length && /iconTankiOnline/i.test(x.src)) || null;
}
function tweakedPlank() {
  const logo = settings.tweakedBanner === false ? null : plankLogo();
  const r = logo && logo.getClientRects().length ? logo.getBoundingClientRect() : null;
  let p = document.querySelector('[data-tk-plank]');
  const cover = r && r.width > 20 ? coverAt(logo, r) : 'hidden';
  if (!hud._plankDone && accInBattle()) hud._plankDone = true; // (a battle came first)
  if (cover === 'hidden') { if (p) p.remove(); hud._plankSince = 0; return; }
  const dropped = !!hud._plankDone;
  if (!p) {
    // (the first time: only once the main menu stood still for a moment, so the fall is seen)
    if (!dropped) {
      const now = performance.now();
      if (!hud._plankSince) hud._plankSince = now;
      // (1 s, his tuning (0.2.12; 0.6 s before))
      const wait = 1000 - (now - hud._plankSince);
      if (wait > 0) { clearTimeout(hud._plankWait); hud._plankWait = setTimeout(() => { try { tweakedPlank(); } catch (e) { /* next tick */ } }, wait + 20); return; }
    }
    p = document.createElement('div');
    p.setAttribute('data-tk-plank', '');
    // (under the mouse it grows a little, smoothly; a click opens the F8 menu: 0.2.11, his wish)
    // (0.2.11, his wish after the first look: a rough piece of wood like a sign board (his picture), not a neat plank, not
    // cartoony: an SVG board with broken edges, grain, a knot, a crack and two nails; the letters burnt-in yellow on top)
    p.style.cssText = 'position:fixed;z-index:2147480000;box-sizing:border-box;display:flex;align-items:center;justify-content:center;cursor:pointer;'
      + 'scale:1;transition:scale .2s ease-out,filter .2s ease-out;'
      + `rotate:${PLANK_TILT}deg;`
      // (a carved sign's letters: Rockwell Extra Bold, a heavy slab serif (on his PC), Georgia if it's missing)
      + 'color:rgb(242,192,24);font-family:"Rockwell Extra Bold",Rockwell,Georgia,serif;font-weight:800;letter-spacing:.06em;'
      + 'white-space:nowrap;line-height:1;padding-left:.1em';
    // (engraved: yellow paint in cut letters: a dark edge inside the top (the cut's shadow), a light wood edge under it;
    // each letter a little tilted / shifted, cut by hand)
    const cut = [[-3, 0.02], [2, -0.03], [-1.5, 0.03], [3, -0.02], [-2, 0.02], [1.5, -0.03], [-2.5, 0.01]];
    const letters = [...'TWEAKED'].map((c, i) => `<b style="display:inline-block;font-weight:inherit;color:rgb(242,192,24)!important;-webkit-text-fill-color:rgb(242,192,24)!important;rotate:${cut[i][0]}deg;translate:0 ${cut[i][1]}em">${c}</b>`).join('');
    p.innerHTML = `${PLANK_SVG}<span style="position:relative;translate:0 -.07em;`
      + 'text-shadow:0 -.05em 0 rgba(38,19,4,.95),.03em -.03em .01em rgba(38,19,4,.7),0 .05em 0 rgba(255,226,168,.4),0 0 .12em rgba(60,30,6,.55)">'
      + `${letters}</span>`;
    p.addEventListener('mouseenter', () => { p.style.scale = '1.1'; p.style.filter = 'brightness(1.12)'; });
    p.addEventListener('mouseleave', () => { p.style.scale = '1'; p.style.filter = ''; });
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) p.addEventListener(t, (e) => e.stopPropagation());
    p.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (editLayer) return;
      if (panel) closeMenu(); else openMenu('home');
    });
    document.body.append(p);
    plankPlace(p, logo);
    plankFollow(p, logo);
    if (!dropped) {
      hud._plankDone = true;
      plankDrop(p, logo);
    }
  }
  p._logo = logo;
  const op = cover === 'dim' ? '.35' : '';
  if (p.style.opacity !== op) p.style.opacity = op;
}
/** The plank on the logo: over its right part, its size from the logo's (the game scales its header). */
function plankPlace(p, logo) {
  const r = logo.getBoundingClientRect();
  // (a board, a bit taller than the first plank; the letters a little smaller in it)
  const w = Math.round(r.width * 0.68), h = Math.round(r.height * 0.47);
  // (a little further right than the first try, his wish; the letters as big as on the first plank again)
  const cx = r.left + r.width * 0.9, cy = r.top + r.height * 0.62;
  const want = { left: `${Math.round(cx - w / 2)}px`, top: `${Math.round(cy - h / 2)}px`, width: `${w}px`, height: `${h}px`, fontSize: `${Math.round(h * 0.47)}px` };
  for (const k in want) if (p.style[k] !== want[k]) p.style[k] = want[k];
}
function plankFollow(p) {
  if (p._follow) return;
  const step = () => {
    if (!p.isConnected || !p._logo || !p._logo.isConnected) { p._follow = 0; if (p.isConnected) p.remove(); return; }
    plankPlace(p, p._logo);
    p._follow = requestAnimationFrame(step);
  };
  p._follow = requestAnimationFrame(step);
}
/** The fall: straight down from above the screen, speeding up; on landing a little bounce and wobble, the logo shakes. */
function plankDrop(p, logo) {
  const r = p.getBoundingClientRect();
  const fall = Math.round(r.bottom + 60);
  const T = PLANK_TILT, dur = 950, hit = 0.5;
  p.animate([
    { offset: 0, translate: `0 ${-fall}px`, rotate: `${T}deg`, easing: 'cubic-bezier(.55,0,1,.45)' },
    { offset: hit, translate: '0 0', rotate: `${T}deg`, easing: 'ease-out' },
    { offset: 0.62, translate: '0 -.35em', rotate: `${T + 4}deg`, easing: 'ease-in' },
    { offset: 0.76, translate: '0 0', rotate: `${T - 2.5}deg`, easing: 'ease-out' },
    { offset: 0.88, translate: '0 0', rotate: `${T + 1}deg` },
    { offset: 1, translate: '0 0', rotate: `${T}deg` },
  ], { duration: dur, fill: 'backwards' });
  setTimeout(() => {
    if (!logo.isConnected) return;
    logo.animate([
      { translate: '0 0' }, { translate: '-4px 3px' }, { translate: '4px -2px' }, { translate: '-3px 1px' }, { translate: '2px -1px' }, { translate: '0 0' },
    ], { duration: 380, easing: 'ease-out' });
  }, Math.round(dur * hit));
}

/** Opens the Paints view: with the equipped paint (the game's GoToGarageAndSelectItem), else via the tabs. */
function openPaints() {
  const nav = window.__tkNav, store = lobbyStore();
  const paint = (garageData() || []).find((i) => i.category === 'PAINT' && i.mounted);
  if (paint && nav && nav.garageGo && store) { try { store.cas(nav.garageGo(paint.item)); return; } catch (e) { hud.warn('open paints', e); } }
  const like = document.querySelector('.MountedItemsStyle-commonBlockForTurretsHulls');
  if (!like) return;
  like.click();
  const started = Date.now();
  clearInterval(hud._paintWait);
  hud._paintWait = setInterval(() => {
    const tabs = garageTabs();
    if (tabs[6]) { clearInterval(hud._paintWait); tabs[6].click(); } else if (Date.now() - started > 3000) clearInterval(hud._paintWait);
  }, 50);
}

/*
 * C: item search above the carousel (right) for turrets, hulls, protection and paints: suggestions
 * in a scrollable list; paints of any rarity and protection by name or type (its text) too.
 * Turrets and hulls are searched together (either tab; a tag says which, the open tab's first).
 * Turrets / hulls you don't have can't be opened (the game shows them as "?"): said so.
 * Paints show their rarity (the game's filter colours) and the favourite star instead of a level.
 */
// both turrets and hulls in either of their tabs
const searchCats = (cat) => (cat === 'WEAPON' || cat === 'ARMOR' ? ['WEAPON', 'ARMOR'] : [cat]);
// the paints' rarity filter colours (its diamonds), the favourite star's yellow
const RARITY_COL = { COMMON: '#c9d6ff', UNCOMMON: '#76ff33', RARE: '#1cd3ff', EPIC: '#a97dff', LEGENDARY: '#ffc400', SPECIAL: '#ff4141', EXOTIC: '#ff4141' };
const RARITY_ICON = (col) => `<svg viewBox="0 0 10 10" style="width:.8em;height:.8em;display:block"><path d="M5 0L10 5L5 10L0 5Z" fill="${col}"/></svg>`;
const FAV_ICON = '<svg viewBox="0 0 24 24" style="width:.95em;height:.95em;display:block"><path d="M12 2.2l2.95 6.6 7.2.7-5.43 4.83 1.6 7.07L12 17.7l-6.32 3.7 1.6-7.07L1.85 9.5l7.2-.7z" fill="#ffb800"/></svg>';
function garageSearch() {
  const list = document.querySelector('.ListItemsComponentStyle-itemsListContainer');
  const idx = garageTabIndex();
  const cat = G_TAB_CAT[idx];
  let box = document.querySelector('[data-tk-gsearch]');
  // (the tab names, for the Paints card's title)
  const tabs = garageTabs();
  if (tabs.length >= 7) { const names = tabs.map((t) => t.textContent.trim()); if (JSON.stringify(names) !== JSON.stringify(settings.garageTabNames || null)) { settings.garageTabNames = names; save(); } }
  if (!list || !cat || settings.garageTools === false) { if (box) { box.remove(); closeSuggest(); } return; }
  if (!box) {
    box = document.createElement('div');
    box.setAttribute('data-tk-gsearch', '');
    box.style.cssText = 'position:fixed;z-index:6;display:flex;align-items:center;box-sizing:border-box;border-radius:.375em;'
      + 'background:rgba(2,14,22,.72);border:1px solid rgba(255,255,255,.3);font-family:RubikRegular,sans-serif;transition:border-color .15s';
    const input = document.createElement('input');
    input.setAttribute('data-tk-input', '');
    input.type = 'text';
    input.spellcheck = false;
    input.style.cssText = 'flex:1;min-width:0;height:100%;box-sizing:border-box;padding:0 .2em 0 .7em;border:0;outline:0;background:transparent;color:#fff;font:inherit;font-size:.85em';
    const icon = document.createElement('span');
    icon.style.cssText = 'flex:none;width:2em;height:100%;padding:0 .5em;box-sizing:border-box;color:rgba(255,255,255,.75);display:flex;align-items:center';
    icon.innerHTML = LINK_ICON;
    box.append(input, icon);
    for (const t of ['mousedown', 'pointerdown', 'click']) box.addEventListener(t, (e) => e.stopPropagation());
    input.addEventListener('input', () => suggest(box));
    input.addEventListener('focus', () => { if (input.value.trim()) suggest(box); });
    input.addEventListener('blur', () => setTimeout(closeSuggest, 150));
    input._onEscape = () => { if (document.querySelector('[data-tk-gsuggest]')) closeSuggest(); else { input.value = ''; input.blur(); } };
    input._onEnter = () => { const s = document.querySelector('[data-tk-gsuggest]'); if (s && s._pick) s._pick(); };
    input._onKey = (e) => {
      const s = document.querySelector('[data-tk-gsuggest]');
      if (!s || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      e.preventDefault();
      s._move(e.key === 'ArrowDown' ? 1 : -1);
    };
    document.body.append(box);
  }
  // (the text stays when going between the turrets and hulls tabs: one search for both)
  const grp = searchCats(cat).join();
  if (box._grp !== grp) { box._grp = grp; box.querySelector('input').value = ''; closeSuggest(); }
  box._cat = cat;
  const names = { WEAPON: 'turrets and hulls', ARMOR: 'turrets and hulls', RESISTANCE_MODULE: 'protection modules', PAINT: 'paints' };
  const ph = `Search ${names[cat]}`;
  const input = box.querySelector('input');
  if (input.placeholder !== ph && !box._sayTimer) input.placeholder = ph;
  // right above the carousel (paints: above their rarity row), right-aligned, 18em wide
  const anchor = list.closest('.PaintsCollectionComponentStyle-blockPaints') || list;
  const ar = anchor.getBoundingClientRect(), lr = list.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(list).fontSize) || 16;
  const h = Math.round(2.2 * fs), w = Math.round(18 * fs);
  const want = { left: `${Math.round(lr.right - w - fs)}px`, top: `${Math.round(ar.top - h - 0.6 * fs)}px`, width: `${w}px`, height: `${h}px`, fontSize: `${fs}px` };
  for (const k in want) if (box.style[k] !== want[k]) box.style[k] = want[k];
}
/*
 * Search in a turret's / hull's AUGMENTS, SKINS and SHOT COLOR (the garage's sub-screen with the grid
 * SkinsAndAlterationsStyle-SkinsVerticalComponent; cards have their name in SkinCellStyle-nameDevices, locked ones
 * ("?") none). The field sits left of the tab row's Q (outside the row: the tabs stay centred), in the look of the
 * item search. Typing hides the cards that don't match (all words, anywhere in the name; locked ones while
 * searching), Enter picks the first match (the card's own click), Esc empties the field. A new tab: an empty field.
 */
function altSearch() {
  const grid = document.querySelector('.SkinsAndAlterationsStyle-SkinsVerticalComponent');
  const row = grid && document.querySelector('.GarageCommonStyle-garageContainer .MenuComponentStyle-blockButtonsQECommunity');
  const q = row && row.querySelector('.-buttonQE');
  let box = document.querySelector('[data-tk-asearch]');
  if (!grid || !q || settings.garageTools === false) {
    if (box) box.remove();
    altCloseSuggest(); altFilter(null, '');
    document.querySelectorAll('[data-tk-alocksum]').forEach((e) => e.remove());
    document.querySelectorAll('[data-tk-alock]').forEach((e) => e.removeAttribute('data-tk-alock'));
    return;
  }
  if (!document.getElementById('tk-asearch-css')) {
    const st = document.createElement('style');
    st.id = 'tk-asearch-css';
    st.textContent = '[data-tk-ahide], [data-tk-alock] { display: none !important; } [data-tk-alocksum] { order: 99999; cursor: default !important; }';
    document.head.appendChild(st);
  }
  if (!box) {
    box = document.createElement('div');
    box.setAttribute('data-tk-asearch', '');
    box.style.cssText = 'position:fixed;z-index:6;display:flex;align-items:center;box-sizing:border-box;border-radius:.375em;'
      + 'background:rgba(2,14,22,.72);border:1px solid rgba(255,255,255,.3);font-family:RubikRegular,sans-serif;transition:border-color .15s';
    const input = document.createElement('input');
    input.setAttribute('data-tk-input', '');
    input.type = 'text';
    input.spellcheck = false;
    input.style.cssText = 'flex:1;min-width:0;height:100%;box-sizing:border-box;padding:0 .2em 0 .7em;border:0;outline:0;background:transparent;color:#fff;font:inherit;font-size:.85em';
    const icon = document.createElement('span');
    icon.style.cssText = 'flex:none;width:2em;height:100%;padding:0 .5em;box-sizing:border-box;color:rgba(255,255,255,.75);display:flex;align-items:center';
    icon.innerHTML = LINK_ICON;
    box.append(input, icon);
    for (const t of ['mousedown', 'pointerdown', 'click']) box.addEventListener(t, (e) => e.stopPropagation());
    const run = () => {
      const g = document.querySelector('.SkinsAndAlterationsStyle-SkinsVerticalComponent');
      if (g) g.scrollTop = 0;
      altFilter(g, input.value);
      altSuggest(box);
    };
    input.addEventListener('input', run);
    input.addEventListener('focus', () => { if (input.value.trim()) altSuggest(box); });
    input.addEventListener('blur', () => setTimeout(altCloseSuggest, 150));
    input._onEscape = () => {
      if (document.querySelector('[data-tk-asuggest]')) altCloseSuggest();
      else if (input.value) { input.value = ''; run(); } else input.blur();
    };
    input._onEnter = () => { const s = document.querySelector('[data-tk-asuggest]'); if (s && s._pick) s._pick(); };
    input._onKey = (e) => {
      const s = document.querySelector('[data-tk-asuggest]');
      if (!s || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      e.preventDefault();
      s._move(e.key === 'ArrowDown' ? 1 : -1);
    };
    document.body.append(box);
  }
  const input = box.querySelector('input');
  // (another tab: its own names, an empty field)
  const act = row.querySelector('.-activeMenu');
  const tab = act ? act.textContent.trim() : '';
  if (box._tab !== tab) { box._tab = tab; input.value = ''; altCloseSuggest(); }
  // (the list follows the field: under it)
  const pane = document.querySelector('[data-tk-asuggest]');
  if (pane) { const br = box.getBoundingClientRect(); pane.style.left = `${Math.round(br.left)}px`; pane.style.top = `${Math.round(br.bottom + 6)}px`; }
  const ph = tab ? `Search ${tab.toLowerCase()}` : 'Search';
  if (input.placeholder !== ph) input.placeholder = ph;
  // (the cards come and go with the game's redraws: the filter again every pass)
  const n = altFilter(grid, input.value);
  altLocked(grid, !!input.value.trim());
  const col = input.value.trim() && !n ? 'rgba(255,102,102,.85)' : 'rgba(255,255,255,.3)';
  // left of Q, its middle on the row's, 16em wide (the tab row's text size)
  const qr = q.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(row).fontSize) || 16;
  const h = Math.round(2.2 * fs), w = Math.round(16 * fs);
  const want = { left: `${Math.round(qr.left - w - 1.2 * fs)}px`, top: `${Math.round(qr.top + qr.height / 2 - h / 2)}px`, width: `${w}px`, height: `${h}px`, fontSize: `${fs}px`, borderColor: col };
  for (const k in want) if (box.style[k] !== want[k]) box.style[k] = want[k];
}
function altCloseSuggest() { document.querySelectorAll('[data-tk-asuggest]').forEach((e) => e.remove()); }
/*
 * The locked cards (a "?" each, no name) hidden; one card in their look at the end of the grid instead: "<n> more to
 * unlock" (a copy of one of them, CSS order puts it last whatever the game adds). Not while searching.
 */
function altLocked(grid, searching) {
  const locked = [], own = grid.querySelector(':scope > [data-tk-alocksum]');
  for (const c of grid.children) {
    if (c === own) continue;
    const isLocked = !c.querySelector('.SkinCellStyle-nameDevices') && !!c.querySelector('img[src*="unavailable"]');
    if (isLocked) locked.push(c);
    if (isLocked !== c.hasAttribute('data-tk-alock')) c.toggleAttribute('data-tk-alock', isLocked);
  }
  if (!locked.length) { if (own) own.remove(); return; }
  let sum = own;
  if (!sum) {
    sum = locked[0].cloneNode(true);
    sum.removeAttribute('data-tk-alock');
    sum.removeAttribute('data-tk-ahide');
    sum.setAttribute('data-tk-alocksum', '');
    const label = document.createElement('p');
    label.className = 'SkinCellStyle-nameDevices';
    label.setAttribute('data-tk-alocktext', '');
    sum.prepend(label);
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click']) sum.addEventListener(t, (e) => { e.stopPropagation(); e.preventDefault(); });
    grid.append(sum);
  }
  const text = `${locked.length} more to unlock`;
  const label = sum.querySelector('[data-tk-alocktext]');
  if (label && label.textContent !== text) label.textContent = text;
  
  sum.toggleAttribute('data-tk-ahide', searching);
}
/** A card of the grid as a suggestion: name, picture, rarity, equipped / price / owned. */
function altCard(c) {
  if (c.hasAttribute('data-tk-alocksum')) return null;
  const nameEl = c.querySelector('.SkinCellStyle-nameDevices');
  const name = nameEl ? nameEl.textContent.trim() : '';
  if (!name) return null;
  const img = c.querySelector('img.SkinCellStyle-iconCell');
  const rc = c.querySelector('[class*="SkinCellComponentStyle-gradientCategoryDevices-"]');
  const m = rc && /SkinCellComponentStyle-gradientCategoryDevices-([A-Z_]+)/.exec(rc.className);
  const price = c.querySelector('.SquarePriceButtonComponentStyle-priceStyle');
  return {
    name,
    pic: img && !/unavailable\./.test(img.src) ? img.src : null,
    rarity: m ? m[1] : null,
    mounted: !!c.querySelector('.SkinCellStyle-mountIcon'),
    price: price ? price.textContent.replace(/\s+/g, ' ').trim() : null,
    // (rubies or crystals: from the coin icon's picture)
    coin: (() => {
      const ic = price && price.querySelector('[class*="iconCoin"]');
      const bg = ic ? getComputedStyle(ic).backgroundImage : '';
      return /ruby/i.test(bg) ? 'ruby' : /crystal/i.test(bg) ? 'crystal' : null;
    })(),
  };
}
/** The grid's card with this name (looked up again when picked: the game redraws its cards). */
const altCardNamed = (name) => [...document.querySelectorAll('.SkinsAndAlterationsStyle-SkinsVerticalComponent > *')]
  .find((c) => { const n = c.querySelector('.SkinCellStyle-nameDevices'); return n && n.textContent.trim() === name; });
/**
 * Suggestions under the field: the matching cards (best match first: names starting with the text, then the grid's
 * order) with picture, rarity and state; arrow keys move, Enter / a click picks: the field empties, all cards show
 * again, the picked card scrolls into the middle and gets the game's own click (selected, its description on the left).
 */
function altSuggest(box) {
  altCloseSuggest();
  const input = box.querySelector('input');
  const q = input.value.trim().toLowerCase();
  const grid = document.querySelector('.SkinsAndAlterationsStyle-SkinsVerticalComponent');
  if (!q || !grid) return;
  const words = q.split(/\s+/);
  const hits = [...grid.children].map(altCard).filter((x) => x && words.every((w) => x.name.toLowerCase().includes(w)))
    .map((x, n) => ({ x, n, r: x.name.toLowerCase().startsWith(q) ? 0 : 1 })).sort((a, b) => a.r - b.r || a.n - b.n).map((h) => h.x);
  const pane = document.createElement('div');
  pane.setAttribute('data-tk-asuggest', '');
  const br = box.getBoundingClientRect();
  pane.style.cssText = `position:fixed;z-index:2147482000;left:${Math.round(br.left)}px;width:${Math.round(Math.max(br.width, 300))}px;top:${Math.round(br.bottom + 6)}px;`
    + 'max-height:52vh;overflow-y:auto;box-sizing:border-box;padding:.3em 0;border-radius:.375em;background:rgba(0,25,38,.97);'
    + 'border:1px solid rgba(255,255,255,.12);box-shadow:0 .5em 1.5em rgba(0,0,0,.5);font-family:RubikRegular,sans-serif;font-size:14px;color:#fff;scrollbar-width:thin';
  if (!hits.length) {
    const none = document.createElement('div');
    none.textContent = 'Nothing found';
    none.style.cssText = 'padding:.6em 1em;color:rgba(255,255,255,.5)';
    pane.append(none);
  }
  const rows = [];
  let at = 0;
  // (picked: its whole name in the field, so the grid shows just that card; selected with the game's own click)
  const pick = (h) => {
    input.value = h.name; input.blur(); altCloseSuggest();
    grid.scrollTop = 0;
    altFilter(grid, h.name);
    const card = altCardNamed(h.name);
    if (card) pressCard(card);
  };
  hits.slice(0, 80).forEach((h, n) => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:.7em;padding:.35em .8em;cursor:pointer';
    const pic = document.createElement('span');
    pic.style.cssText = `flex:none;width:2.6em;height:2.6em;background:${h.pic ? `url("${h.pic}") center/contain no-repeat` : 'rgba(255,255,255,.05)'};border-radius:.25em`;
    const txt = document.createElement('span');
    txt.style.cssText = 'flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.25';
    const nm = document.createElement('span');
    nm.textContent = h.name;
    nm.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600';
    const sub = document.createElement('span');
    sub.style.cssText = 'display:flex;align-items:center;gap:.4em;font-size:.8em;color:rgba(255,255,255,.55);white-space:nowrap;overflow:hidden';
    // (the rarity shows in the picture's frame: only the state here)
    const state = document.createElement('span');
    state.textContent = h.mounted ? 'Equipped' : h.price ? h.price : 'Owned';
    if (h.mounted) state.style.color = 'rgb(118,255,51)';
    else if (h.price && h.coin) state.style.color = h.coin === 'ruby' ? '#ff6b6b' : '#4fd8ff';
    sub.append(state);
    txt.append(nm, sub);
    row.append(pic, txt);
    row.addEventListener('mouseenter', () => { at = n; mark(); });
    row.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    row.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); pick(h); });
    rows.push(row);
    pane.append(row);
  });
  const mark = () => rows.forEach((r, n) => { r.style.background = n === at ? 'rgba(255,255,255,.08)' : ''; });
  pane._move = (d) => { if (!rows.length) return; at = (at + d + rows.length) % rows.length; mark(); rows[at].scrollIntoView({ block: 'nearest' }); };
  pane._pick = () => { if (hits[at]) pick(hits[at]); };
  mark();
  for (const t of ['mousedown', 'pointerdown', 'wheel']) pane.addEventListener(t, (e) => e.stopPropagation());
  document.body.append(pane);
}
/** Cards of `grid` not matching `text` hidden (none: all shown again). -> how many match. */
function altFilter(grid, text) {
  const words = String(text || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const cards = grid ? [...grid.children] : [...document.querySelectorAll('[data-tk-ahide]')];
  let n = 0;
  for (const c of cards) {
    if (c.hasAttribute('data-tk-alocksum')) continue; // (altLocked's own card)
    let hide = false;
    if (grid && words.length) {
      const name = c.querySelector('.SkinCellStyle-nameDevices');
      const t = name ? name.textContent.toLowerCase() : '';
      hide = !t || !words.every((w) => t.includes(w));
    }
    if (!hide && grid) n++;
    if (hide !== c.hasAttribute('data-tk-ahide')) c.toggleAttribute('data-tk-ahide', hide);
  }
  return n;
}
function closeSuggest() { document.querySelectorAll('[data-tk-gsuggest]').forEach((e) => e.remove()); }
function suggest(box) {
  closeSuggest();
  const input = box.querySelector('input');
  const q = input.value.trim().toLowerCase();
  if (!q) return;
  const cat = box._cat;
  const cats = searchCats(cat);
  const words = q.split(/\s+/);
  const textOf = (i) => {
    let t = String(i.name || '');
    if (i.category === 'RESISTANCE_MODULE') { try { t += ` ${(i.types || []).join(' ')} ${i.description || ''} ${String(i.properties || '')}`; } catch (e) { /* name only */ } }
    return t.toLowerCase();
  };
  // a protection's type for the suggestion: "Badger (Freeze)" (the game's "Freeze resistance", shortened)
  const shown = (i) => {
    const ty = (i.types || []).map((x) => String(x).replace(/\s+resistance$/i, '').trim()).filter(Boolean);
    return ty.length ? `${i.name} (${ty.join(', ')})` : String(i.name);
  };
  // one per name (and kind): the equipped one, else the highest modification you own, else the first
  const keyOf = (i) => `${i.category}|${String(i.name).toLowerCase()}`;
  const best = new Map(), topMod = new Map();
  for (const i of garageData() || []) {
    if (!cats.includes(i.category) || !i.name || i.visible === false) continue;
    const k = keyOf(i);
    if (typeof i.mod === 'number') topMod.set(k, Math.max(topMod.get(k) ?? -1, i.mod));
    const b = best.get(k);
    const score = (x) => (x.mounted ? 2 : 0) + (x.owned ? 1 : 0);
    if (!b || score(i) > score(b) || (score(i) === score(b) && i.owned && (i.mod ?? 0) > (b.mod ?? 0))) best.set(k, i);
  }
  // the level as its card shows it: "MK1-0" (turrets, hulls), "LVL-16" (protection), "MAX" (top
  // level of the last modification); only for items you own. Paints have none (they can't be upgraded).
  const levelOf = (i) => {
    if (!i.owned || typeof i.level !== 'number' || i.category === 'PAINT') return null;
    const lastMod = typeof i.mod !== 'number' || i.mod >= (topMod.get(keyOf(i)) ?? -1);
    if (i.maxLevel && lastMod) return { text: 'MAX', max: true };
    if (i.category === 'WEAPON' || i.category === 'ARMOR') return { text: `MK${(i.mod || 0) + 1}-${i.level}` };
    return { text: `LVL-${i.level}` };
  };
  // best match first; then the open tab's kind; then by name
  const hits = [...best.values()].filter((i) => { const t = textOf(i); return words.every((w) => t.includes(w)); })
    .map((i) => { const n = String(i.name).toLowerCase(); return { i, r: n.startsWith(q) ? 0 : n.includes(q) ? 1 : 2, o: i.category === cat ? 0 : 1 }; })
    .sort((a, b) => a.r - b.r || a.o - b.o || String(a.i.name).localeCompare(String(b.i.name))).map((x) => x.i);
  const pane = document.createElement('div');
  pane.setAttribute('data-tk-gsuggest', '');
  const br = box.getBoundingClientRect();
  pane.style.cssText = `position:fixed;z-index:2147482000;left:${Math.round(br.left)}px;width:${Math.round(br.width)}px;bottom:${Math.round(innerHeight - br.top + 6)}px;`
    + 'max-height:46vh;overflow-y:auto;box-sizing:border-box;padding:.3em 0;border-radius:.375em;background:rgba(0,25,38,.97);'
    + 'border:1px solid rgba(255,255,255,.12);box-shadow:0 .5em 1.5em rgba(0,0,0,.5);font-family:RubikRegular,sans-serif;font-size:14px;color:#fff;scrollbar-width:thin';
  if (!hits.length) {
    const none = document.createElement('div');
    none.textContent = 'Nothing found';
    none.style.cssText = 'padding:.6em 1em;color:rgba(255,255,255,.5)';
    pane.append(none);
  }
  const rows = [];
  let at = 0;
  const lockedKind = (i) => i.category === 'WEAPON' || i.category === 'ARMOR';
  const pick = (i) => {
    if (lockedKind(i) && !i.owned) return;
    input.value = ''; input.blur(); closeSuggest();
    const viaGame = () => {
      const nav = window.__tkNav, store = lobbyStore();
      try { store.cas(nav.garageGo(i.item)); } catch (e) { hud.warn('garage search', e); return; }
      centreCard(i.name);
    };
    // turrets / hulls: their card in the carousel stands for one of several modifications, so the
    // card itself is clicked (as by hand: selected and marked); the rest through the game's action.
    // The other kind's: its tab first (as by hand), then its card once that carousel is there.
    if (lockedKind(i)) {
      const key = String(i.name).toLowerCase();
      const tabAt = i.category === 'WEAPON' ? 0 : 1;
      const findCard = () => [...document.querySelectorAll('.ListItemsComponentStyle-itemsListContainer .garage-item')]
        .find((c) => c.textContent.trim().toLowerCase().startsWith(key));
      if (garageTabIndex() === tabAt) { const card = findCard(); if (card) tapCard(card); else viaGame(); return; }
      const tab = garageTabs()[tabAt];
      if (!tab) { viaGame(); return; }
      tab.click();
      const started = Date.now();
      clearInterval(hud._gsWait);
      hud._gsWait = setInterval(() => {
        const card = garageTabIndex() === tabAt && findCard();
        if (card) { clearInterval(hud._gsWait); tapCard(card); } else if (Date.now() - started > 2500) { clearInterval(hud._gsWait); viaGame(); }
      }, 50);
      return;
    }
    viaGame();
  };
  const kindName = { WEAPON: 'Turret', ARMOR: 'Hull' };
  hits.slice(0, 80).forEach((i, n) => {
    const row = document.createElement('div');
    const locked = lockedKind(i) && !i.owned;
    row.style.cssText = `display:flex;align-items:center;gap:.6em;padding:.35em .8em;cursor:${locked ? 'default' : 'pointer'};${locked ? 'opacity:.55' : ''}`;
    const pic = document.createElement('span');
    const src = itemPic(i);
    pic.style.cssText = `flex:none;width:3.2em;height:2.2em;background:${src ? `url("${src}") center/contain no-repeat` : 'rgba(255,255,255,.05)'};border-radius:.25em`;
    const txt = document.createElement('span');
    txt.style.cssText = 'flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.2';
    const nm = document.createElement('span');
    nm.textContent = shown(i);
    nm.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600';
    const lv = levelOf(i);
    if (lv) { // (like the card: the level lighter after the name, MAX green)
      const t = document.createElement('span');
      t.textContent = ` ${lv.text}`;
      t.style.cssText = `font-weight:400;color:${lv.max ? 'rgb(118,255,51)' : 'rgba(255,255,255,.6)'}`;
      nm.append(t);
    }
    // paints: the rarity diamond and, for favourites, the star right after the name
    const col = i.category === 'PAINT' && RARITY_COL[String(i.rarity || '').toUpperCase()];
    const head = document.createElement('span');
    head.style.cssText = 'display:flex;align-items:center;gap:.35em;min-width:0';
    head.append(nm);
    nm.style.minWidth = '0';
    if (col) {
      const d = document.createElement('span');
      d.style.cssText = 'flex:none';
      
      d.innerHTML = RARITY_ICON(col);
      head.append(d);
    }
    if (i.category === 'PAINT' && i.favorite) {
      const s = document.createElement('span');
      s.style.cssText = 'flex:none';
      
      s.innerHTML = FAV_ICON;
      head.append(s);
    }
    const sub = document.createElement('span');
    sub.style.cssText = 'font-size:.8em;color:rgba(255,255,255,.55);white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    const rarityText = i.rarity && !col ? ` · ${String(i.rarity).toLowerCase()}` : '';
    sub.textContent = locked ? 'You don’t have this item yet' : i.mounted ? 'Equipped' : i.owned ? 'Owned' : `Not owned${rarityText}`;
    txt.append(head, sub);
    row.append(pic, txt);
    // turrets and hulls searched together: which one it is, on the right
    if (cats.length > 1 && kindName[i.category]) {
      const tag = document.createElement('span');
      tag.textContent = kindName[i.category];
      tag.style.cssText = 'flex:none;font-size:.72em;letter-spacing:.04em;text-transform:uppercase;color:rgba(191,213,255,.75);'
        + 'border:1px solid rgba(191,213,255,.25);border-radius:.3em;padding:.1em .45em';
      row.append(tag);
    }
    row.addEventListener('mouseenter', () => { at = n; mark(); });
    row.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    row.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); pick(i); });
    rows.push(row);
    pane.append(row);
  });
  const mark = () => rows.forEach((r, n) => { r.style.background = n === at ? 'rgba(255,255,255,.08)' : ''; });
  pane._move = (d) => { if (!rows.length) return; at = (at + d + rows.length) % rows.length; mark(); rows[at].scrollIntoView({ block: 'nearest' }); };
  pane._pick = () => { if (hits[at]) pick(hits[at]); };
  mark();
  for (const t of ['mousedown', 'pointerdown']) pane.addEventListener(t, (e) => e.stopPropagation());
  document.body.append(pane);
}
/**
 * After the game's own "go to item" (paints, protection): it selects the item but doesn't scroll the
 * carousel, so its card is scrolled to the middle, as a tapped card is. Found by its name (a text of
 * its own equal to it: "Prodigi" isn't "Prodigy 2.0"), once the carousel shows it; once more a moment
 * later in case the game was still settling its list.
 */
function centreCard(name) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return;
  const find = () => [...document.querySelectorAll('.ListItemsComponentStyle-itemsListContainer .garage-item')]
    .find((c) => [...c.querySelectorAll('*')].some((x) => !x.children.length && x.textContent.trim().toLowerCase() === key));
  const started = Date.now();
  clearInterval(hud._centreWait);
  hud._centreWait = setInterval(() => {
    const card = find();
    if (card) {
      clearInterval(hud._centreWait);
      card.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'auto' });
      setTimeout(() => { const again = find(); if (again) again.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'auto' }); }, 300);
    } else if (Date.now() - started > 2500) clearInterval(hud._centreWait);
  }, 50);
}
/*
 * A card pressed like by the mouse, once: pointer / mouse down and up, then the click, on what lies under its middle
 * (one frame later: the grid has just been filtered). The augment grid ignored a bare click(). Selects only: equipping
 * is the game's Space / button. The game takes two presses within 0.5 s as a double-click (= equip): the same card
 * isn't pressed again within 0.7 s (e.g. Enter and then a click on the same suggestion).
 */
function pressCard(card) {
  const name = (card.querySelector('.SkinCellStyle-nameDevices') || card).textContent.trim();
  if (hud._pressed && hud._pressed.name === name && Date.now() - hud._pressed.at < 700) return;
  hud._pressed = { name, at: Date.now() };
  requestAnimationFrame(() => {
    if (!card.isConnected) return;
    const r = card.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    const target = hit && card.contains(hit) ? hit : card;
    const o = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, view: window };
    const p = { ...o, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    target.dispatchEvent(new PointerEvent('pointerdown', { ...p, buttons: 1 }));
    target.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...p, buttons: 0 }));
    target.dispatchEvent(new MouseEvent('mouseup', { ...o, buttons: 0 }));
    target.dispatchEvent(new MouseEvent('click', { ...o, buttons: 0, detail: 1 }));
  });
}
/**
 * A tap on a garage carousel card as by hand. The card doesn't use click: it counts its own
 * pointerdown + pointerup (primary, same pointerId, < 20px apart; 2 within 0.5 s = double = equip),
 * so one down/up pair goes to what lies at the card's centre once it's scrolled into view.
 */
function tapCard(card) {
  card.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'auto' });
  requestAnimationFrame(() => {
    const r = card.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    const target = hit && (card.contains(hit) || hit.contains(card)) ? hit : card;
    const o = { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y, button: 0 };
    target.dispatchEvent(new PointerEvent('pointerdown', { ...o, buttons: 1 }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 }));
  });
}
/** Why the link field isn't shown, once per page load (hud-log.txt). */
function linkDiag(msg) {
  if (hud._linkDiag === msg) return;
  hud._linkDiag = msg;
  ipcRenderer.send('tk:log', `battle link field: ${msg}`);
}
function openBattleLink(text, box) {
  const input = box.querySelector('input');
  const say = (msg) => { // a short note in the field itself
    input.value = '';
    input.placeholder = msg;
    box.style.borderColor = 'rgba(255,95,95,.8)';
    // and a short shake (around the translate that centres it in the bar)
    box.animate([0, -6, 6, -4, 4, -2, 0].map((x) => ({ transform: `${box._base || ''} translateX(${x}px)` })),
      { duration: 380, easing: 'ease-out' });
    clearTimeout(box._sayTimer);
    box._sayTimer = setTimeout(() => { input.placeholder = box._placeholder || 'Battle link'; box.style.borderColor = ''; }, 3000);
  };
  if (!(text || '').trim()) return; // empty: nothing to look for
  const m = /battle=([0-9a-f]+)/i.exec(text || '') || /^\s*([0-9a-f]{8,16})\s*$/i.exec(text || '');
  if (!m) { say('Not a battle link'); return; }
  const hex = m[1].toLowerCase().replace(/^0+/, '');
  const nav = window.__tkNav, store = hud._blOn && hud._blStore ? hud._blStore : lobbyStore();
  if (!nav || !store) { say('The battle list isn’t ready'); return; }
  const find = () => (nav.loaded(store) ? (nav.allBattles(store) || []).find((b) => longHex(b.battle) === hex) : null);
  const open = (b) => { input.value = ''; input.blur(); goToBattle(store, b); };
  // not in the list (private battles never are): the game's own link handling, as when the page is
  // opened with the link (patch battleLink; the server answers)
  const viaGame = () => {
    const id = m[1].toLowerCase().padStart(16, '0');
    let ok = false;
    try { ok = !!(window.__tkLink && window.__tkLink(store, id)); } catch (e) { hud.warn('battle link', e); }
    if (!ok) { say('Battle not found'); return; }
    input.value = ''; input.blur();
    hookJoin(store); hookJoin(hud._store);
  };
  const b = find();
  if (b) { open(b); return; }
  if (nav.loaded(store)) { viaGame(); return; }
  // the list isn't loaded (after a battle): ask for it, then look again
  try { nav.request(store); } catch (e) { hud.warn('battle list request', e); }
  const started = Date.now();
  clearInterval(box._wait);
  box._wait = setInterval(() => {
    if (nav.loaded(store)) {
      clearInterval(box._wait);
      const again = find();
      if (again) open(again); else viaGame();
    } else if (Date.now() - started > 8000) { clearInterval(box._wait); viaGame(); }
  }, 150);
}

/*
 * Battle list (list view) columns: name | map | team size | duration | score | fund. The game
 * has name (with the fund inside, right) 50% and three columns of 16%. The client adds a map
 * column (the map in the game's language: a battle keeps the name its creator gave it, often a
 * default name in another language) and moves the fund to a column of its own: the game's fund is
 * hidden and a copy follows it. Widths: name 40%, the rest 12% each. The order is CSS (flex
 * order), so the game's cells stay where React has them.
 */
const PB = 'ProBattlesComponentStyle-';
const BL_COLS_CSS = `
  .${PB}battlesContainer .${PB}cellName { width: 44% !important; min-width: 44% !important; max-width: 44% !important; order: 0 !important; }
  .${PB}battlesContainer .${PB}cellPlayers, .${PB}battlesContainer [data-tk-col="map"] { width: 13% !important; min-width: 13% !important; max-width: 13% !important; }
  .${PB}battlesContainer .${PB}cellTime, .${PB}battlesContainer .${PB}cellScore { width: 10% !important; min-width: 10% !important; max-width: 10% !important; }
  .${PB}battlesContainer [data-tk-col="fund"] { flex: 1 1 auto !important; width: auto !important; min-width: 7% !important; max-width: none !important;
    justify-content: flex-end !important; padding-right: 1em !important; }
  /* header cells: the header row's height; row cells: 3em and centred like the game's own (short divider lines) */
  .${PB}battlesContainer [data-tk-col][data-tk-head] { align-self: stretch !important; height: auto !important; }
  .${PB}battlesContainer [data-tk-col]:not([data-tk-head]) { align-self: center !important; height: 3em !important; }
  /* between the name and the map: a short line (space above and below) instead of the full-height border */
  .${PB}battlesContainer [data-tk-col="map"]:not([data-tk-head]) { border-left: 0 !important; position: relative; }
  .${PB}battlesContainer [data-tk-col="map"]:not([data-tk-head])::before { content: ''; position: absolute; left: 0; top: 24%; bottom: 24%;
    width: 1px; background: rgba(255, 255, 255, .15); }
  .${PB}battlesContainer .${PB}cellPlayers { order: 2 !important; }
  .${PB}battlesContainer .${PB}cellTime { order: 3 !important; }
  .${PB}battlesContainer .${PB}cellScore { order: 4 !important; }
  .${PB}battlesContainer [data-tk-col][data-tk-col="map"] { order: 1 !important; }
  .${PB}battlesContainer [data-tk-col][data-tk-col="fund"] { order: 5 !important; }
  .${PB}battlesContainer [data-tk-head] { cursor: pointer; }
  .${PB}battlesContainer [data-tk-col] { box-sizing: border-box; display: flex; align-items: center; justify-content: center;
    gap: .25em; overflow: hidden; white-space: nowrap; padding: 0 .375em; }
  .${PB}battlesContainer [data-tk-col] > .tk-colt { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .tk-colt.tk-ticking { text-overflow: clip; }
  .tk-colt.tk-ticking > span { display: inline-block; }
  .${PB}battlesContainer th { cursor: pointer; }
  [data-tk-fundhidden] { display: none !important; }
  [data-tk-namewide] { width: 100% !important; }
`;
function listColumns() {
  const box = document.querySelector(`.${PB}battlesContainer`);
  let st = document.getElementById('tk-bl-cols');
  const on = settings.listColumns !== false;
  if (!box || !on) {
    if (st && !on) st.remove();
    if (!on) {
      document.querySelectorAll('[data-tk-col]').forEach((e) => e.remove());
      document.querySelectorAll('[data-tk-fundhidden]').forEach((e) => e.removeAttribute('data-tk-fundhidden'));
      document.querySelectorAll('[data-tk-namewide]').forEach((e) => e.removeAttribute('data-tk-namewide'));
      hud._sortCol = null;
      document.querySelectorAll('[data-tk-sorted]').forEach(unsortRows);
    }
    return;
  }
  if (!st) { st = document.createElement('style'); st.id = 'tk-bl-cols'; st.textContent = BL_COLS_CSS; document.head.append(st); }
  const nav = window.__tkNav, store = hud._blOn && hud._blStore ? hud._blStore : lobbyStore();
  const anyRow = box.querySelector(BL_CELL);
  const flex = !anyRow || getComputedStyle(anyRow.parentElement).display === 'flex';
  const cell = (row, kind, like) => {
    let c = row.querySelector(`:scope > [data-tk-col="${kind}"]`);
    if (!c) {
      c = document.createElement('div');
      c.setAttribute('data-tk-col', kind);
      row.append(c);
    }
    // the look of a game cell, without its column class (that one has the game cell's order) and
    // without the header's "this column is sorted" highlight
    const cls = like ? like.className.split(/\s+/).filter((x) => x !== `${PB}cellTime` && x !== 'TableComponentStyle-activeHeaderColumn').join(' ') : '';
    if (like && c.className !== cls) c.className = cls;
    if (!flex) { // (no flex order: put it in place)
      const after = kind === 'map' ? row.firstElementChild : row.lastElementChild;
      if (after !== c && after.nextElementSibling !== c) after.after(c);
    }
    return c;
  };
  const text = (c, t) => {
    let s = c.querySelector(':scope > .tk-colt');
    if (!s || !s.firstElementChild) {
      c.textContent = '';
      s = document.createElement('span'); s.className = 'tk-colt';
      s.append(document.createElement('span'));
      c.append(s);
      c.addEventListener('mouseenter', () => tickerStart(s));
      c.addEventListener('mouseleave', () => tickerStop(s));
    }
    if (s._full !== t) { tickerStop(s); s._full = t; s._fitKey = null; }
    fitText(s);
    if (c.title) c.title = '';
  };
  // header: "MAP" after the name, the crystal over the fund
  const head = box.querySelector(`.${PB}cellPlayers.${PB}alignment`);
  const headRow = head && head.parentElement;
  let crystal = null;
  // rows
  for (const pc of box.querySelectorAll(BL_CELL)) {
    const row = pc.parentElement;
    if (!row) continue;
    const time = row.querySelector(`:scope > .${PB}cellTime`) || pc;
    // the map
    const id = reactBattleId(pc);
    let map = null;
    try { map = id != null && nav && nav.battleMap && store ? nav.battleMap(store, id) : null; } catch (e) { map = null; }
    text(cell(row, 'map', time), map || '');
    // the fund: the name cell's right part (the crystal and the number) moves to its own column
    const name = row.querySelector(`:scope > .${PB}cellName`);
    const parts = name ? [...name.children] : [];
    // the fund: the crystal and a number (not just any picture: while a row is hovered the game shows the
    // battle's option icons in this cell instead, and those were taken for the fund and hidden)
    const isFund = (el) => !!el && !!el.querySelector('img') && /^[\d\s  .,]+$/.test(el.textContent.trim()) && /\d/.test(el.textContent);
    const last = parts.length >= 2 ? parts[parts.length - 1] : null;
    const fund = last && isFund(last) ? last : null;
    // (the game puts the name back into the same elements after the hover: marks that don't fit any more
    // go, or the name stayed hidden)
    for (const ch of parts) {
      if (ch !== fund && ch.hasAttribute('data-tk-fundhidden')) ch.removeAttribute('data-tk-fundhidden');
      if (!(fund && ch === parts[0]) && ch.hasAttribute('data-tk-namewide')) ch.removeAttribute('data-tk-namewide');
    }
    const fc = cell(row, 'fund', time);
    if (fund) {
      if (!fund.hasAttribute('data-tk-fundhidden')) fund.setAttribute('data-tk-fundhidden', '');
      if (!parts[0].hasAttribute('data-tk-namewide')) parts[0].setAttribute('data-tk-namewide', '');
      const img = fund.querySelector('img');
      crystal = crystal || img;
      const t = fund.textContent.trim();
      if (fc._t !== t) { // (while the row is hovered the game shows options instead: the last value stays)
        fc._t = t;
        fc.textContent = '';
        const i = img.cloneNode(true);
        i.style.cssText = 'width:.75em;height:.75em;flex:none';
        const s = document.createElement('span');
        s.className = 'tk-colt';
        s.textContent = t;
        const num = [...fund.querySelectorAll('*')].find((e) => !e.children.length && e.textContent.trim());
        s.style.color = getComputedStyle(num || fund).color;
        fc.append(i, s);
      }
    }
  }
  if (headRow) {
    const hTime = headRow.querySelector(`:scope > .${PB}cellTime`) || head;
    if (crystal) hud._crystalSrc = crystal.src;
    sortHeader(cell(headRow, 'map', hTime), 'map', hTime, headRow);
    sortHeader(cell(headRow, 'fund', hTime), 'fund', hTime, headRow);
    const s = clientSort();
    for (const th of headRow.children) if (!th.hasAttribute('data-tk-col')) gameArrows(th, !!s);
    if (!headRow._tkSortWatch) {
      headRow._tkSortWatch = true;
      headRow.addEventListener('click', (e) => gameHeaderClick(e, headRow), true);
    }
  }
  clientSortRows(box);
}

/*
 * The client's sortable headers (map, fund): a copy of the duration header, so the icon and the
 * sort arrows are the game's own elements. The icon is a mask shape (the clock): for the map its
 * shape becomes a pin, for the fund it shows the crystal picture; size and spacing stay the game's.
 * Click: descending, ascending, back to the default (map descending).
 */
const MAP_MASK = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="5 2 14 20">'
  + '<path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.6A2.6 2.6 0 1 1 12 6.4a2.6 2.6 0 0 1 0 5.2z"/></svg>')}")`;
// 1st click: down arrow (map A to Z, the default; fund highest first); 2nd: up arrow; 3rd: the default
function sortHeader(h, kind, hTime, headRow) {
  h.setAttribute('data-tk-head', kind);
  h.classList.remove('TableComponentStyle-activeHeaderColumn');
  if (!h._built) {
    h._built = true;
    h.textContent = '';
    const copy = hTime.cloneNode(true);
    const arrows = copy.querySelector('.TableComponentStyle-commonSort');
    const icon = arrows && arrows.previousElementSibling;
    if (icon) icon.setAttribute('data-tk-icon', '');
    while (copy.firstChild) h.append(copy.firstChild);
    h.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const s = clientSort();
      if (s && s.col === kind && s.dir === -1) hud._sortDir = 1; // 2nd click: ascending
      else if (s && s.col === kind) { hud._sortCol = 'map'; hud._sortDir = -1; } // 3rd: the default
      else { hud._sortCol = kind; hud._sortDir = -1; } // 1st: descending
      listTick();
    });
    for (const t of ['mousedown', 'pointerdown', 'mouseup']) h.addEventListener(t, (e) => e.stopPropagation());
  }
  const icon = h.querySelector('[data-tk-icon]');
  if (icon && kind === 'map' && !icon.hasAttribute('data-tk-pin')) {
    icon.setAttribute('data-tk-pin', '');
    icon.style.webkitMaskImage = MAP_MASK;
    icon.style.maskImage = MAP_MASK;
    // the pin is narrower than the round clock: its box as wide as the pin, so the game's own
    // spacing to the arrows is what shows
    // (in em, so it scales with the game's interface like the height does)
    const ics = getComputedStyle(icon);
    const hgt = parseFloat(ics.height), fs = parseFloat(ics.fontSize);
    if (hgt > 0 && fs > 0) { icon.style.width = `${((hgt * 0.7) / fs).toFixed(3)}em`; icon.style.minWidth = icon.style.width; }
  }
  if (icon && kind === 'fund' && hud._crystalSrc && !icon.style.backgroundImage) {
    icon.style.webkitMaskImage = 'none';
    icon.style.maskImage = 'none';
    icon.style.background = `url("${hud._crystalSrc}") center / contain no-repeat`;
  }
  const s = clientSort();
  const on = s && s.col === kind ? s.dir : 0;
  if (h.title) h.title = '';
  // 1st click: the down arrow green (as the game's 1st click), 2nd: the up arrow
  paintArrows(h, on === 1, on === -1);
}
/** The client's sort in effect: { col: 'map' | 'fund', dir: -1 1st click (down arrow; map A-Z, fund
 *  highest first) / 1 2nd click }, or null (the game's). When the list opens: map A-Z. */
function clientSort() {
  if (hud._sortCol === undefined) { hud._sortCol = 'map'; hud._sortDir = -1; }
  return hud._sortCol ? { col: hud._sortCol, dir: hud._sortDir } : null;
}
/** The game's own arrows: grey while the client sorts, the game's colours otherwise. */
function gameArrows(th, grey) {
  const a = th.querySelectorAll(SORT_ARROW);
  if (grey) paintArrows(th, false, false);
  else a.forEach((x) => { if (x.hasAttribute('data-tk-painted')) { x.style.backgroundColor = ''; x.removeAttribute('data-tk-painted'); } });
}
/*
 * The game's sort arrows: two elements (TableComponentStyle-sortIndicatorUpDown), a mask shape
 * filled with the background colour: green when active. The client paints them inline (the up
 * one = descending, as the game's default column shows it), grey taken from an inactive arrow.
 */
const SORT_ARROW = '.TableComponentStyle-sortIndicatorUpDown';
const SORT_GREEN = 'rgb(118, 255, 51)';
function sortGrey() {
  if (hud._sortGrey) return hud._sortGrey;
  for (const a of document.querySelectorAll(SORT_ARROW)) {
    if (a.hasAttribute('data-tk-painted') || a.closest('[data-tk-col]')) continue;
    const c = getComputedStyle(a).backgroundColor;
    if (c && c !== SORT_GREEN && c !== 'rgba(0, 0, 0, 0)') { hud._sortGrey = c; return c; }
  }
  return 'rgba(191, 213, 255, .6)';
}
function paintArrows(cell, up, down) {
  const a = cell.querySelectorAll(SORT_ARROW);
  if (a.length !== 2) return;
  const grey = sortGrey();
  [[a[0], up], [a[1], down]].forEach(([el, on]) => {
    const c = on ? SORT_GREEN : grey;
    if (el.style.backgroundColor !== c) el.style.backgroundColor = c;
    el.style.filter = '';
    el.setAttribute('data-tk-painted', '');
  });
}
/** The game's table (its React state: selectedColumnIndex, reversedSorting) from a header cell. */
function reactTable(el) {
  const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
  let f = k && el[k];
  for (let i = 0; f && i < 25; i++, f = f.return) {
    const p = f.memoizedProps;
    if (f.stateNode && f.stateNode.setState && p && 'defaultSelectedColumnIndex' in p) return f.stateNode;
  }
  return null;
}
function reactTableState(el) {
  const t = reactTable(el);
  if (!t) return null;
  const s = t.state || {};
  return { table: t, explicit: s.selectedColumnIndex != null, index: s.selectedColumnIndex != null ? s.selectedColumnIndex : t.props.defaultSelectedColumnIndex, reversed: !!s.reversedSorting };
}
/*
 * A click on one of the game's own column headers: the map sort ends; and a column sorted the
 * second way (the game's 2nd click) goes back to the game's default order on the 3rd click
 * (the game would only flip it again).
 */
function gameHeaderClick(e, headRow) {
  const th = e.target.closest && e.target.closest('th, [scope]');
  if (!th || th.parentElement !== headRow || th.hasAttribute('data-tk-col')) return;
  const st = reactTableState(th);
  const index = [...headRow.children].filter((c) => !c.hasAttribute('data-tk-col')).indexOf(th);
  if (clientSort()) {
    // from the client's sort to this column: the game's 1st click (descending), whatever it had before
    hud._sortCol = null;
    if (st && st.explicit && st.index === index) {
      e.preventDefault(); e.stopPropagation();
      try { st.table.setState({ selectedColumnIndex: index, reversedSorting: true }); } catch (err) { hud.warn('sort', err); }
    }
    listTick();
    return;
  }
  if (!st) return;
  if (st.explicit && st.index === index && !st.reversed) {
    // 3rd click: back to the default (map, descending)
    e.preventDefault(); e.stopPropagation();
    try { st.table.setState({ selectedColumnIndex: null, reversedSorting: false }); } catch (err) { hud.warn('reset sort', err); }
    hud._sortCol = 'map'; hud._sortDir = -1;
    listTick();
  }
}
function unsortRows(parent) {
  parent.removeAttribute('data-tk-sorted');
  parent.style.display = ''; parent.style.flexDirection = '';
  [...parent.children].forEach((r) => { r.style.order = ''; r.style.marginTop = ''; r.style.marginBottom = ''; });
}
/** The client's sort (map / fund): the rows get a CSS order (their container is a flex column meanwhile). */
function clientSortRows(box) {
  const rows = [...box.querySelectorAll(BL_CELL)].map((c) => c.parentElement).filter(Boolean);
  const parent = rows.length ? rows[0].parentElement : null;
  if (!parent) return;
  const s = clientSort();
  const dir = s ? s.dir : 0;
  if (!dir) {
    if (parent.hasAttribute('data-tk-sorted')) unsortRows(parent);
    return;
  }
  if (!parent.hasAttribute('data-tk-sorted')) {
    // the gap between rows as the game has it: in a flex column margins add up instead of merging,
    // so each row keeps its top margin and the bottom one makes up the rest of the gap
    const gap = rows.length >= 2 ? Math.max(0, rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().bottom) : 0;
    const top = parseFloat(getComputedStyle(rows[0]).marginTop) || 0;
    parent.setAttribute('data-tk-sorted', `${top},${Math.max(0, gap - top)}`);
    if (getComputedStyle(parent).display !== 'flex') { parent.style.display = 'flex'; parent.style.flexDirection = 'column'; }
  }
  const [mt, mb] = parent.getAttribute('data-tk-sorted').split(',').map((v) => `${parseFloat(v) || 0}px`);
  rows.forEach((r) => { if (r.style.marginTop !== mt) r.style.marginTop = mt; if (r.style.marginBottom !== mb) r.style.marginBottom = mb; });
  // the value: the map name, or the fund as a number; rows without one go last
  const valueOf = (r) => {
    if (s.col === 'fund') { const f = r.querySelector(':scope > [data-tk-col="fund"]'); const n = f && f._t ? parseInt(f._t.replace(/\D/g, ''), 10) : NaN; return Number.isFinite(n) ? n : null; }
    const m = r.querySelector(':scope > [data-tk-col="map"] .tk-colt');
    return m && m.textContent ? m.textContent : null;
  };
  const cmp = (a, b) => (typeof a === 'number' ? a - b : a.localeCompare(b));
  // 1st click (dir -1): the map A to Z, the fund highest first; 2nd click the other way
  const sign = s.col === 'map' ? -dir : dir;
  const sorted = rows.map((r, i) => ({ r, i, v: valueOf(r) }))
    .sort((a, b) => (a.v != null && b.v != null ? sign * cmp(a.v, b.v) : a.v != null ? -1 : b.v != null ? 1 : 0) || a.i - b.i);
  sorted.forEach((x, i) => { const o = String(i); if (x.r.style.order !== o) x.r.style.order = o; });
}
/*
 * A map name too long for its cell scrolls while the mouse is on it: to its end and back, again and
 * again, with a short stop at each end (like the game's long nicknames; no highlight). Idle it ends
 * in "...".
 */
/*
 * A name too long for its cell, cut by the client: the longest start that fits plus "…" (the
 * browser's own "…" leaves the rest of a letter empty on the right; this way the text is as wide
 * as it is, and the cell centres it with the same space on both sides).
 */
function fitText(s) {
  const cell = s.parentElement, inner = s.firstElementChild;
  if (!cell || !inner || s._tick) return;
  const cs = getComputedStyle(cell);
  const avail = cell.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  const full = s._full || '';
  const key = `${full}|${avail}`;
  if (s._fitKey === key) return;
  s._fitKey = key;
  inner.textContent = full;
  if (avail <= 0 || inner.offsetWidth <= avail) { s._fit = full; return; }
  let lo = 0, hi = full.length;
  while (lo < hi) { // the longest start that fits with "…"
    const mid = Math.ceil((lo + hi) / 2);
    inner.textContent = `${full.slice(0, mid).trimEnd()}…`;
    if (inner.offsetWidth <= avail) lo = mid; else hi = mid - 1;
  }
  s._fit = `${full.slice(0, lo).trimEnd()}…`;
  inner.textContent = s._fit;
}
function tickerStart(s) {
  tickerStop(s);
  if (!s._fit || s._fit === s._full) return; // fits: nothing to scroll
  const inner = s.firstElementChild;
  inner.textContent = s._full;
  s.classList.add('tk-ticking');
  const dist = inner.scrollWidth - s.clientWidth;
  if (dist <= 0) { tickerStop(s); return; }
  const move = Math.max(600, (dist / 35) * 1000), stop = 700, total = 2 * (move + stop);
  s._tick = inner.animate([
    { transform: 'translateX(0)', offset: 0 },
    { transform: 'translateX(0)', offset: stop / total },
    { transform: `translateX(-${dist}px)`, offset: (stop + move) / total },
    { transform: `translateX(-${dist}px)`, offset: (2 * stop + move) / total },
    { transform: 'translateX(0)', offset: 1 },
  ], { duration: total, iterations: Infinity, easing: 'linear' });
}
function tickerStop(s) {
  if (s._tick) { s._tick.cancel(); s._tick = null; }
  s.classList.remove('tk-ticking');
  if (s._fit != null && s.firstElementChild && s.firstElementChild.textContent !== s._fit) s.firstElementChild.textContent = s._fit;
}
function listFriends() {
  const cells = document.querySelectorAll(BL_CELL);
  const mine = document.querySelectorAll('[data-tk-ft]');
  const nav = window.__tkNav, store = hud._blOn && hud._blStore ? hud._blStore : lobbyStore();
  if (!cells.length || settings.listFriends === false || !nav || !nav.friendTeams || !store || !nav.loaded(store)) {
    mine.forEach((e) => e.remove());
    return;
  }
  const byHex = new Map();
  for (const t of nav.friendTeams(store) || []) { const k = longHex(t.battle); if (k) byHex.set(k, t); }
  for (const cell of cells) {
    // the list and the tiles only, not the selected battle's preview on the right
    if (!cell.closest(`.${PB}battlesContainer, .${PB}scrollBattlePick`)) {
      cell.querySelectorAll(':scope > [data-tk-ft]').forEach((e) => e.remove());
      continue;
    }
    const id = reactBattleId(cell);
    const t = id != null ? byHex.get(longHex(id)) : null;
    const spans = [...cell.children].filter((c) => !c.hasAttribute('data-tk-ft'));
    const team = spans.length >= 3; // "a", "VS", "b"; DM has one count
    const want = { a: t ? (team ? t.a : 0) : 0, b: t ? (team ? t.b : t.a + t.b + t.none) : 0 };
    if (!spans.length) continue;
    // out of the flow (the counts stay where the game has them), 10px beside the first / last count
    const cr = cell.getBoundingClientRect();
    const first = spans[0].getBoundingClientRect(), last = spans[spans.length - 1].getBoundingClientRect();
    for (const side of ['a', 'b']) {
      let el = cell.querySelector(`:scope > [data-tk-ft="${side}"]`);
      const n = want[side];
      if (!n) { if (el) el.remove(); continue; }
      if (!el || el.lastChild.textContent !== String(n)) {
        if (el) el.remove();
        el = friendBadge(side, n);
        if (getComputedStyle(cell).position === 'static') cell.style.position = 'relative';
        cell.append(el);
      }
      const prop = side === 'a' ? 'right' : 'left', other = side === 'a' ? 'left' : 'right';
      // 10px beside the counts at a 16px cell font (scales with the game's interface)
      const gap = (parseFloat(getComputedStyle(cell).fontSize) || 16) * 0.625;
      const px = `${Math.round(side === 'a' ? cr.right - first.left + gap : last.right - cr.left + gap)}px`;
      if (el.style[prop] !== px) el.style[prop] = px;
      // a very small window: no room beside the team sizes, so no pill (instead of overlapping them)
      const er = el.getBoundingClientRect();
      const fits = er.left >= cr.left - 0.5 && er.right <= cr.right + 0.5;
      const vis = fits ? '' : 'hidden';
      if (el.style.visibility !== vis) el.style.visibility = vis;
      if (el.style[other]) el.style[other] = '';
    }
  }
}
/**
 * The game's "PRO" label under ONLINE is hidden while the client's line shows the battle (that
 * line says the type itself). Hidden, not changed: the game redraws it. (b null: shown again.)
 */
function friendFormat(box, b) {
  const online = box.firstElementChild;
  if (online && online.style.marginTop) online.style.marginTop = ''; // (0.1.60 moved ONLINE; not any more)
  const own = box.querySelector(':scope > [data-tk-fmt]');
  const label = [...box.children].find((c) => c !== online && !c.hasAttribute('data-tk-fmt'));
  const text = b && b.formatId && b.formatId !== 'CLASSIC' && b.formatName ? b.formatName : null;
  // the type ("Railgun Master", the game's "PRO battles") as big as the map line under it (.875em of the row)
  const row = box.closest('[id]');
  const rowSize = row ? parseFloat(getComputedStyle(row).fontSize) : 0;
  const size = b && rowSize > 0 ? `${Math.round(rowSize * 0.875 * 10) / 10}px` : '';
  // ... and in the map line's font (the row's; the game's label has its own), normal weight
  const font = b && row ? getComputedStyle(row).fontFamily : '';
  const looks = (x) => {
    if (x.style.fontSize !== size) x.style.fontSize = size;
    if (x.style.fontFamily !== font) x.style.fontFamily = font;
    const w = b ? '400' : '';
    if (x.style.fontWeight !== w) x.style.fontWeight = w;
  };
  if (!text || !label) {
    if (own) own.remove();
    if (label && label.style.display === 'none') label.style.display = '';
    if (label) looks(label);
    return;
  }
  if (label.style.fontSize || label.style.fontFamily || label.style.fontWeight) { label.style.fontSize = ''; label.style.fontFamily = ''; label.style.fontWeight = ''; }
  let el = own;
  if (!el) {
    el = document.createElement(label.tagName);
    el.setAttribute('data-tk-fmt', '');
    label.after(el);
  }
  if (el.className !== label.className) el.className = label.className;
  if (el.textContent !== text) el.textContent = text;
  if (label.style.display !== 'none') label.style.display = 'none';
  looks(el);
}

/** The game store with the lobby's battle list in it (from patch gameStore, else the battle HUD's). */
function lobbyStore() {
  const nav = window.__tkNav;
  if (!nav) return null;
  for (const s of [hud._store, ...hud._stores]) {
    try { if (s && s.bas_1) { nav.loaded(s); return s; } } catch (e) { /* not that one */ }
  }
  return null;
}
/*
 * Test mode (source only: main answers true only with env TK_TEST=1 and not installed): helpers for the live tests
 * (tests/live, Playwright). The page itself has __tkHud / __tkNav; this adds what only the preload / main can do.
 */
(() => {
  let on = false;
  try { on = ipcRenderer.sendSync('tk:test-mode') === true; } catch (e) { on = false; }
  if (!on) return;
  window.__tkTest = {
    patchReport: () => ipcRenderer.invoke('tk:patch-report'),
    accounts: () => ipcRenderer.invoke('tk:acc-list'),
    openAccount: (key) => ipcRenderer.invoke('tk:acc-open', key, gamePrefs()),
    settings: () => JSON.parse(JSON.stringify(settings)),
    store: () => lobbyStore(),
    screen: () => { const s = lobbyStore(); return s ? gameScreen(s) : null; },
    me: () => accNow(),
    inBattle: () => accInBattle(),
    friendSeen: () => [...friendSeen],
    hex: (v) => longHex(v),
    profList: () => ipcRenderer.invoke('tk:prof-list'),
    history: () => ipcRenderer.invoke('tk:history-get'),
    tweakKeys: () => TWEAK_KEYS.map((k) => k.id),
    f11Cell: () => accFullscreenCell(),
    // (the main menu is up and nothing of the game lies over it: an ad / news box at the start, Esc closes those)
    menuFree: () => {
      const play = document.querySelector(`.${MS}playButtonContainer`);
      if (!play || !play.getClientRects().length) return 'no main menu';
      const c = coverAt(play, play.getBoundingClientRect());
      return c === 'free' ? 'ok' : c;
    },
    // (why the friends key would do nothing now: 'ok' or the first reason)
    friendsKeyWhy: () => {
      if (keyWait || panel || editLayer) return 'a client window / key wait is open';
      const a = document.activeElement;
      if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return `typing in ${a.tagName}.${a.className}`;
      if (hud._histOpen || hud._accOpen || document.querySelector('[data-tk-presets]')) return 'history / switcher / presets open';
      const play = document.querySelector(`.${MS}playButtonContainer`);
      if (!play || !play.getClientRects().length) return 'no main menu';
      const c = coverAt(play, play.getBoundingClientRect());
      return c === 'free' ? 'ok' : `main menu ${c}`;
    },
    log: (s) => ipcRenderer.send('tk:log', `TEST ${s}`),
  };
})();
/** Friends' ids (hex) seen in a friends list (or Invite friends) this page load: patch friendsLive keeps them subscribed. */
const friendSeen = new Set();
function friendLines() {
  const boxes = document.querySelectorAll(FR_BOX);
  for (const x of boxes) { const row = x.closest('[id]'); if (row) friendSeen.add(row.id.toLowerCase()); }
  const mine = document.querySelectorAll('[data-tk-fb]');
  const nav = window.__tkNav, store = lobbyStore();
  if (!boxes.length || settings.friendBattles === false || !nav || !nav.friendBattles || !store) {
    if (boxes.length && !store && Date.now() - (hud._frDiagAt || 0) > 10000) {
      hud._frDiagAt = Date.now();
      ipcRenderer.send('tk:log', `friends diag: no game store (stores seen: ${hud._stores.length}, nav: ${!!nav})`);
    }
    mine.forEach((e) => e.remove());
    boxes.forEach((x) => { if (x.style.transform) x.style.transform = ''; friendFormat(x, null); });
    return;
  }
  let found;
  if (nav.loaded(store)) {
    found = nav.friendBattles(store) || [];
    hud._frCache = { at: Date.now(), found };
  } else {
    // not in a battle: ask for the list (as the game's Pro Battles screen does); in one: only on the
    // pause menu / its Invite friends screen
    askList(nav, store);
    askListInvite(nav, store);
    // look again soon (not only with the 1s tick): the fresh lines show as soon as the list is there
    clearTimeout(hud._frSoon);
    hud._frSoon = setTimeout(() => { try { friendLines(); } catch (e) { /* next tick */ } }, 150);
    // meanwhile the last known ones (the server takes a second or two to answer), up to 3 minutes old
    const c = hud._frCache;
    if (c && Date.now() - c.at < 180000) found = c.found;
    else {
      mine.forEach((e) => e.remove());
      boxes.forEach((x) => { if (x.style.transform) x.style.transform = ''; friendFormat(x, null); });
      return;
    }
  }
  const byHex = new Map();
  for (const b of found) { const k = longHex(b.user); if (k) byHex.set(k, b); }
  for (const box of boxes) {
    const row = box.closest('[id]');
    const b = row && byHex.get(row.id.toLowerCase());
    if (box.style.transform) box.style.transform = ''; // (0.1.56 moved the box; not any more)
    friendFormat(box, b);
    let line = row && row.querySelector(':scope > [data-tk-fb]');
    if (!b) { if (line) line.remove(); continue; }
    if (!line) {
      // one line at the bottom right (ONLINE at the top right, where the game has it)
      line = document.createElement('div');
      line.setAttribute('data-tk-fb', '');
      line.style.cssText = 'position:absolute;z-index:1;white-space:nowrap;overflow:hidden;'
        + 'text-overflow:ellipsis;max-width:55%;font-size:.875em;font-weight:400;line-height:1.2;text-align:right;color:rgba(255,255,255,.62);'
        + 'cursor:pointer;pointer-events:auto';
      line.addEventListener('mouseenter', () => { line.style.color = '#fff'; });
      line.addEventListener('mouseleave', () => { line.style.color = 'rgba(255,255,255,.62)'; });
      // not the row's own click (that opens the menu)
      for (const t of ['pointerdown', 'mousedown', 'mouseup', 'click']) line.addEventListener(t, (e) => e.stopPropagation());
      line.addEventListener('click', (e) => { e.preventDefault(); if (line._b) goToBattle(lobbyStore(), line._b); });
      if (getComputedStyle(row).position === 'static') row.style.position = 'relative';
      row.append(line);
    }
    line._b = b;
    // "Railgun Master · Zone  4:5": the type (PRO for Pro Battles), the map (never the battle's own
    // name), the score in the game's order (left team : right team), their team's in white; without
    // teams: their points : the best other's
    const type = b.formatId && b.formatId !== 'CLASSIC' && b.formatName ? b.formatName : 'PRO';
    // the mode right after the map ("Sandbox CTF"): short names as players say them (MODE_SHORT)
    const mode = modeShort(b.mode);
    const key = `${type}|${b.map}|${mode}|${b.a}|${b.b}|${b.side}|${b.mine}|${b.other}`;
    if (line._key !== key) {
      line._key = key;
      line.textContent = '';
      const grey = 'rgba(255,255,255,.62)';
      // (the map and mode in normal weight, the score bold)
      const sc = (v, color) => { const s = document.createElement('span'); s.textContent = String(v); s.style.color = color; s.style.fontWeight = '700'; return s; };
      const [l, r] = b.teams
        ? [sc(b.a, b.side === 'TEAM_A' ? '#fff' : grey), sc(b.b, b.side === 'TEAM_B' ? '#fff' : grey)]
        : [sc(b.mine, '#fff'), sc(b.other, grey)];
      line.append(`${b.map || 'Battle'}${mode ? ` ${mode}` : ''} – `, l, sc(':', grey), r);
    }
    // right edge as ONLINE; as far from the bottom as ONLINE is from the top
    const rr = row.getBoundingClientRect(), br = box.getBoundingClientRect();
    const on = box.firstElementChild ? box.firstElementChild.getBoundingClientRect() : br;
    const right = `${Math.max(0, Math.round(rr.right - br.right))}px`;
    const bottom = `${Math.max(4, Math.round(on.top - rr.top))}px`;
    if (line.style.right !== right) line.style.right = right;
    if (line.style.bottom !== bottom) line.style.bottom = bottom;
    if (line.style.top) { line.style.top = ''; line.style.transform = ''; }
  }
}

/**
 * Spinner on the pause menu's "Battle list" item (found by its text). Returns false when
 * the item isn't on screen.
 */
function pauseItemSpinner(on) {
  if (!on) { document.querySelectorAll('[data-tk-blspin]').forEach((e) => e.remove()); return true; }
  if (!document.getElementById('tk-blspin-style')) {
    const st = document.createElement('style');
    st.id = 'tk-blspin-style';
    st.textContent = '@keyframes tkBlSpin{to{transform:rotate(360deg)}}'
      + '[data-tk-blspin]{display:inline-block;flex:none;width:.9em;height:.9em;margin-left:.6em;vertical-align:-.1em;box-sizing:border-box;'
      + 'border:.16em solid rgba(255,255,255,.25);border-top-color:#fff;border-radius:50%;animation:tkBlSpin .8s linear infinite;pointer-events:none}';
    document.head.append(st);
  }
  const label = (hud.battleListLabel() || '').trim().toLowerCase();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeValue.trim().toLowerCase() !== label) continue;
    const el = n.parentElement;
    if (!el || el.closest('#tk-hud-ui') || !el.getClientRects().length) continue;
    if (!el.querySelector('[data-tk-blspin]')) { const sp = document.createElement('span'); sp.setAttribute('data-tk-blspin', ''); el.append(sp); }
    return true;
  }
  return false;
}

/** A short notice in the middle of the screen (outside battles, where battle messages don't show). */
function toast(text, ms) {
  ensureHost();
  let t = root.querySelector('.tk-bltoast');
  if (!t) { t = h('div', { class: 'tk-bltoast' }); root.append(t); }
  t.textContent = text;
  // (a quick fade in and out, 0.15 s; a new text while one shows just takes its place)
  clearTimeout(hud._toastTimer);
  clearTimeout(hud._toastGone);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('on')));
  hud._toastTimer = setTimeout(() => {
    t.classList.remove('on');
    hud._toastGone = setTimeout(() => t.remove(), 160);
  }, ms || 4000);
}

/*
 * Flag messages with the battle log's icon (it is drawn on the 3D canvas; its pictures are the game's CTF flag icons,
 * window.__tkFlagPics from patch supplyPics): taken -> the other team's flag carried, dropped -> it dropped,
 * returned -> the player's own flag at its base, captured -> the player's own base (where it was delivered; the
 * other team's "at base" looked just like "carried", 0.1.209). The player's team: the message's colour (the game
 * paints it in the team's colour: blue rgb(80, 182, 255)). The messages are BattleMessagesComponentStyle-message
 * spans in reused rows; the game rewrites a span's innerHTML on every update (also right before the fade: the icon
 * was thrown out) and fades the ROW (opacity transition, 1 s): the icon is put back whenever it's missing (its own
 * observer) and fades with the row.
 */
const FLAG_KIND = [[/ has taken the flag$/, 'taken'], [/ has dropped the flag$/, 'dropped'], [/(^The flag has been returned$| has returned the flag$)/, 'returned'],
  [/ (captured|delivered) the flag/i, 'captured']];
function flagIcons() {
  const pics = window.__tkFlagPics;
  if (!pics || settings.flagMessages === false) return;
  for (const span of document.querySelectorAll('.BattleMessagesComponentStyle-message')) {
    const text = span.textContent.trim();
    const kind = text && (FLAG_KIND.find(([re]) => re.test(text)) || [])[1];
    let pic = null;
    if (kind) {
      // (the player's team by the message's colour: more blue than red = blue)
      const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(getComputedStyle(span).color);
      if (m && Math.abs(+m[1] - +m[3]) >= 40) { // (white / grey: no team to tell)
        const team = +m[3] > +m[1] ? 'blue' : 'red', other = team === 'blue' ? 'red' : 'blue';
        pic = pics[kind === 'taken' ? `${other}_delivering` : kind === 'dropped' ? `${other}_delivering_down` : `${team}_base`];
      }
    }
    const want = pic ? `https://s.eu.tankionline.com/${pic}` : null;
    const icon = span.querySelector(':scope > [data-tk-flagicon]');
    if (icon && icon.getAttribute('src') === want) continue;
    if (icon) icon.remove();
    if (!want) continue;
    const img = document.createElement('img');
    img.setAttribute('data-tk-flagicon', '');
    img.src = want;
    // (a fixed box, so the text doesn't shift when the picture arrives, and negative margins above and below: it
    // doesn't make the message's row any taller than the game's own text does; it made the background taller and the
    // rows jump as the game rewrote them, 0.2.4)
    img.style.cssText = 'display:inline-block;width:1.2em;height:1.2em;object-fit:contain;vertical-align:middle;'
      + 'margin:-.4em .4em -.4em 0;pointer-events:none';
    span.prepend(img);
  }
}
function flagIconsWatch() {
  const box = document.querySelector('.BattleMessagesComponentStyle-container');
  if (!box || box._tkFlagWatch) return;
  box._tkFlagWatch = new MutationObserver(() => { try { flagIcons(); } catch (e) { /* the messages go on */ } });
  box._tkFlagWatch.observe(box, { subtree: true, childList: true, characterData: true });
  flagIcons();
}
/** A plain white battle message (the game's own when available). */
function battleMessage(store, text) {
  if (window.__tkMsg && window.__tkMsg(store, text)) return;
  toast(text, 4000);
}

/**
 * While the battle list is open during a battle (and loaded): "Back to the battle" at the
 * bottom center, with the AFK countdown of the pause menu beside it.
 */
function backToBattleButton() {
  ensureHost();
  clearTimeout(hud._blTimer);
  let bar = root.querySelector('.tk-blbar');
  // (gone at once when you're being taken out: the leave button pressed, the AFK time run out; 0.2.14, his wish: it
  // stayed until the battle was over)
  const show = hud._blOn && !hud._blBarOff && blLoaded(hud._blStore || hud._store);
  if (!show) {
    if (bar) bar.remove();
    if (!hud._blOn) { hud._blAfkSeen = false; hud._blAfkLeft = false; hud._blBarOff = false; } // (the next list over a battle anew)
    if (hud._blOn) hud._blTimer = setTimeout(backToBattleButton, 200);
    return;
  }
  if (!bar) {
    bar = h('div', { class: 'tk-blbar' });
    const b = h('button', { class: 'tk-back' });
    b.append(svg('<path d="M19 12H5M11 6l-6 6 6 6"/>'), h('span', {}, 'Back to the battle'));
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); hud.backToBattle(); });
    // (left of it: leave the battle, 0.2.14, his wish: the pause menu's own leave (ExitFromBattleAndGoToLobby); a second
    // click within 3 s, as the client's other buttons that can't be undone)
    const lv = h('button', { class: 'tk-back tk-leave' });
    // (just the icon, as wide as the time (0.2.14, his wish), its label on hover)
    lv.append(svg('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11"/>'));
    floatTip(lv, () => 'Leave current battle', bar);
    // (one click, his wish; afterwards the lobby's battle list on the battle you left: blLeaveWatch)
    lv.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      // (the battle's own store, as the pause menu's leave does (module 21300: was().cas(new Exit..(false))); the lobby's
      // store, the battle list's, did nothing)
      hud._blBarOff = true;
      bar.remove();
      blLeaveNow('button');
    });
    const afk = h('div', { class: 'tk-afk' });
    afk.append(h('b', {}, ''));
    floatTip(afk, () => 'Time until you are kicked from your current battle', bar);
    // (the grip: shows the bar can be moved; any part of it drags, 0.2.18)
    const grip = h('div', { class: 'tk-blgrip' });
    grip.innerHTML = '<svg viewBox="0 0 10 16"><circle cx="2.5" cy="3" r="1.4"/><circle cx="7.5" cy="3" r="1.4"/><circle cx="2.5" cy="8" r="1.4"/><circle cx="7.5" cy="8" r="1.4"/><circle cx="2.5" cy="13" r="1.4"/><circle cx="7.5" cy="13" r="1.4"/></svg>';
    // (double-click on it: back to the bottom middle)
    grip.addEventListener('dblclick', (e) => { e.preventDefault(); e.stopPropagation(); settings.blBarPos = null; save(); blBarPlace(bar); });
    bar.append(grip, lv, b, afk);
    root.append(bar);
    blBarDrag(bar);
  }
  blBarPlace(bar);
  const left = afkLeft();
  const afk = bar.querySelector('.tk-afk');
  if (left) {
    const sec = Math.ceil(left / 1000);
    afk.querySelector('b').textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
    afk.classList.toggle('urgent', sec <= 10);
    afk.style.display = '';
  } else afk.style.display = 'none';
  // (the leave button as wide as the time, without it its own 46 px)
  const lv = bar.querySelector('.tk-leave');
  const lw = left && afk.offsetWidth ? `${afk.offsetWidth}px` : '';
  if (lv && lv.style.width !== lw) lv.style.width = lw;
  // (the AFK time ran out over the list, 0.2.14: the game doesn't run a battle it doesn't show, so the server's kick (and
  // the game's "removed from battle due to inactivity" box) waited behind the list ("Back to the battle" then gave a
  // white screen). The battle is taken out of the background (patch battleFront), the list stays: the kick comes as from
  // the pause menu, blLeaveWatch selects the battle on the game's list; no kick within 5 s: the client leaves itself.
  // Without the patch: back to the battle view for the kick)
  if (left > 0) hud._blAfkSeen = true;
  else if (left === 0 && hud._blAfkSeen && !hud._blAfkLeft) {
    hud._blAfkLeft = true;
    hud._blBarOff = true;
    if (bar.isConnected) bar.remove();
    if (hud._blLeft) { hud._blLeft.afk = true; hud._blLeft.afkAt = Date.now(); }
    const front = typeof window.__tkBattleFront === 'function';
    ipcRenderer.send('tk:log', `battle list: AFK time ran out, ${front ? 'battle out of the background' : 'back to the battle'} for the kick`);
    try { if (front) window.__tkBattleFront(); else hud.backToBattle(); } catch (e) { blLeaveNow('AFK time ran out'); }
  }
  hud._blTimer = setTimeout(backToBattleButton, 250);
}
/*
 * The bar can be moved (0.2.18, his wish: over a long list it covered the last battle): drag it by any of its three parts
 * (a press that moves more than 5 px is a drag, not a click); it snaps to the screen's middle (left / right) and stays in
 * the window. Kept as the bar's centre in parts of the window (settings.blBarPos { x, y }), so a window of another size
 * puts it in the same spot. Never set: the bottom middle, as before.
 */
function blBarPlace(bar) {
  const p = settings.blBarPos;
  if (bar._tkDrag) return;
  if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') {
    if (bar.style.left) { bar.style.left = ''; bar.style.top = ''; bar.style.bottom = ''; bar.style.transform = ''; }
    return;
  }
  const w = bar.offsetWidth, hh = bar.offsetHeight;
  const L = Math.round(Math.max(6, Math.min(innerWidth - w - 6, p.x * innerWidth - w / 2)));
  const T = Math.round(Math.max(6, Math.min(innerHeight - hh - 6, p.y * innerHeight - hh / 2)));
  const want = { left: `${L}px`, top: `${T}px`, bottom: 'auto', transform: 'none' };
  for (const k in want) if (bar.style[k] !== want[k]) bar.style[k] = want[k];
}
function blBarDrag(bar) {
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const r = bar.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, ox = sx - r.left, oy = sy - r.top;
    let moved = false;
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
      if (!moved) { moved = true; bar._tkDrag = true; bar.classList.add('dragging'); }
      const w = bar.offsetWidth, hh = bar.offsetHeight;
      let L = Math.max(6, Math.min(innerWidth - w - 6, ev.clientX - ox));
      const T = Math.max(6, Math.min(innerHeight - hh - 6, ev.clientY - oy));
      if (Math.abs(L + w / 2 - innerWidth / 2) < 16) L = innerWidth / 2 - w / 2; // (snaps to the middle)
      Object.assign(bar.style, { left: `${Math.round(L)}px`, top: `${Math.round(T)}px`, bottom: 'auto', transform: 'none' });
    };
    const up = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      if (!moved) return;
      bar._tkDrag = false;
      bar.classList.remove('dragging');
      const rr = bar.getBoundingClientRect();
      settings.blBarPos = { x: (rr.left + rr.width / 2) / innerWidth, y: (rr.top + rr.height / 2) / innerHeight };
      save();
      // (the button under the pointer mustn't take the drag's end as a click)
      const eat = (ce) => { ce.preventDefault(); ce.stopImmediatePropagation(); };
      window.addEventListener('click', eat, true);
      setTimeout(() => window.removeEventListener('click', eat, true), 0);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
  });
}
/** Out of the battle the way the pause menu's leave does it (the battle's own store). */
function blLeaveNow(why) {
  const nav = window.__tkNav, store = hud._store || hud._blStore;
  if (!nav || !nav.leave || !store) return;
  try { store.cas(nav.leave()); } catch (err) { hud.warn('leave the battle', err); }
  ipcRenderer.send('tk:log', `leave battle: ${why} (${store === hud._store ? 'battle' : 'lobby'} store)`);
}

/*
 * Arrow keys in the game's battle list (lobby and the pause menu's battle list).
 * Found in the game script: every battle has a players cell (ProBattlesComponentStyle-
 * cellPlayers + -fontCellRegular; the table header's has -alignment instead). In the list
 * view (in -battlesContainer) that cell sits right in the row; in the tile view (in
 * -scrollBattlePick) it's inside the card, which has the battle id as its DOM id. The
 * selected battle has the game's green ring (box-shadow rgb(118, 255, 51), hover is blue).
 * Moving = clicking the next battle, like the mouse.
 */
const BL_CELL = '.ProBattlesComponentStyle-cellPlayers.ProBattlesComponentStyle-fontCellRegular';
function blItems() {
  const cells = [...document.querySelectorAll(BL_CELL)].filter((c) => c.getClientRects().length && !c.closest('#tk-hud-ui'));
  if (!cells.length) return null;
  const rows = cells.filter((c) => c.closest('.ProBattlesComponentStyle-battlesContainer')).map((c) => c.parentElement);
  // in the order on screen (sorting by map reorders them with CSS)
  if (rows.length) return { tiles: false, items: rows.map((r) => ({ r, y: r.getBoundingClientRect().top })).sort((a, b) => a.y - b.y).map((x) => x.r) };
  // (the selected battle's preview on the right is the same card, with the same id: only the grid's count)
  const cards = [];
  for (const c of cells) {
    if (!c.closest('.ProBattlesComponentStyle-scrollBattlePick')) continue;
    const card = c.parentElement && c.parentElement.closest('[id]');
    if (card && card.querySelectorAll(BL_CELL).length === 1 && !cards.includes(card)) cards.push(card);
  }
  return cards.length ? { tiles: true, items: cards } : null;
}
const blIsSelected = (el) => /118,\s*255,\s*51/.test(getComputedStyle(el).boxShadow);
/** Whether the list is on top (no dialog over it): what's at its middle belongs to it. */
function blOnTop(el) {
  const box = el.closest('.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick') || el.parentElement;
  const r = box.getBoundingClientRect();
  const x = (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, y = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2;
  const at = document.elementFromPoint(x, y);
  return !!at && (box.contains(at) || at.contains(box));
}
/** The battle next to `cur` in a direction, by where the tiles are on screen. */
function blTileNext(items, cur, key) {
  const c = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; };
  const a = c(cur);
  const vert = key === 'ArrowUp' || key === 'ArrowDown';
  const sign = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
  let best = null, bestScore = Infinity;
  for (const el of items) {
    if (el === cur) continue;
    const b = c(el);
    const main = (vert ? b.y - a.y : b.x - a.x) * sign; // distance along the arrow
    const side = Math.abs(vert ? b.x - a.x : b.y - a.y);
    if (main < (vert ? a.h : a.w) / 2) continue; // not in that direction
    if (!vert && side > a.h / 2) continue; // left/right: same row only
    const score = main * 1000 + side; // nearest row/column first, then the closest in it
    if (score < bestScore) { bestScore = score; best = el; }
  }
  return best;
}
function blArrowKey(e) {
  if (settings.battleListKeys === false || panel || editLayer || keyWait) return false;
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return false;
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return false;
  const found = blItems();
  if (!found) return false;
  const { tiles, items } = found;
  if (!tiles && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return false;
  if (!blOnTop(items[0])) return false;
  const cur = items.find(blIsSelected);
  let next;
  if (!cur) next = items[0];
  else if (tiles) next = blTileNext(items, cur, e.key);
  else next = items[items.indexOf(cur) + (e.key === 'ArrowDown' ? 1 : -1)];
  // list view at its end: a held key stops there, a fresh press goes round to the other end
  if (!next && cur && !tiles && !e.repeat) next = e.key === 'ArrowDown' ? items[0] : items[items.length - 1];
  // (list view: selected first, scrolled once the game has drawn its green frame on it (0.2.18, his find: scrolled first,
  // the old frame showed one row off for a frame before the new one came: it seemed to jump). At most 6 frames)
  if (next && !tiles && blScrollBox(next)) {
    next.click();
    let n = 0;
    const scroll = () => {
      if (!next.isConnected) return;
      if (!blIsSelected(next) && ++n < 6) { requestAnimationFrame(scroll); return; }
      blScrollTo(next, items);
    };
    if (blIsSelected(next)) blScrollTo(next, items); else requestAnimationFrame(scroll);
  } else if (next) {
    next.click();
    // (list view: only up / down. The rows are a little wider than the list once its scroll bar takes
    // room, so "into view" also slid the list sideways: shifted right, the green frame cut off on the left)
    const sideways = [];
    if (!tiles) for (let p = next.parentElement; p && p !== document.body; p = p.parentElement) sideways.push([p, p.scrollLeft]);
    next.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    for (const [p, left] of sideways) if (p.scrollLeft !== left) p.scrollLeft = left;
  }
  return true; // the list's key, even at its end (the game mustn't get it)
}

/*
 * The mouse wheel through the battles (0.2.9, his wish; with the arrow keys' setting battleListKeys): list view only. One notch = one
 * battle (a trackpad's small steps add up to 100 px). At the first / last battle it stops; it goes round to the other
 * end only with the wheel resting there 0.16 s first (each notch against the end restarts that wait: a slowly turned
 * wheel sends its notches far apart, a "pause between turns" rule went round at once). Moves as Up / Down (blArrowKey).
 */
/*
 * 0.2.11 (his wish): anywhere on the battle list screen, not only over the rows: the list is the one thing the wheel can
 * mean there. A long list scrolls as usual, Ctrl + wheel goes through it battle by battle (the selection moves, the list
 * scrolls along: blArrowKey / blScrollTo); a short list battle by battle either way (his final pick).
 * Not over something that scrolls itself (the preview's player list when it's longer than its box ...), not with a game
 * window / layer over the list (battle creation, news, chat ...), not with a client window open.
 */
let blWheelSum = 0;
window.addEventListener('wheel', (e) => {
  if (settings.battleListKeys === false || panel || editLayer || keyWait || e.altKey || e.shiftKey || !e.deltaY) return;
  if (wheelSt.el || hud._presetOpen || hud._histOpen || hud._accOpen || document.querySelector('[data-tk-presets], [data-tk-hist], [data-tk-spotify]')) return;
  // (the list = its battle rows (list view); its own scrolling box = the nearest one around the rows: the game's table
  // body, TableComponentStyle-tBody (found with a log, 0.2.11: searched from the battlesContainer it was missed, so the
  // list counted as "something else that scrolls itself")
  const f0 = blItems();
  if (!f0 || f0.tiles || !f0.items.length) return;
  const row0 = f0.items[0];
  const box = row0.closest(`.${PB}battlesContainer`) || row0.parentElement;
  let scroller = null;
  for (let el = row0.parentElement; el && el !== document.body; el = el.parentElement) {
    const oy = getComputedStyle(el).overflowY;
    if (oy === 'auto' || oy === 'scroll') { scroller = el; break; }
  }
  // (nothing of the game over it: tested in the middle of the part you SEE. A long list's box is taller than the screen,
  // its middle lay under the footer strip at the bottom: "covered", so the wheel scrolled as usual, 0.2.11)
  const br = box.getBoundingClientRect(), sr = scroller ? scroller.getBoundingClientRect() : br;
  const top = Math.max(br.top, sr.top, 0), bottom = Math.min(br.bottom, sr.bottom, innerHeight);
  const left = Math.max(br.left, sr.left, 0), right = Math.min(br.right, sr.right, innerWidth);
  if (bottom - top < 10 || right - left < 10) return;
  if (!freeAt(box, { left, top, width: right - left, height: bottom - top })) return;
  // (whatever under the mouse scrolls itself keeps the wheel; with Ctrl the list takes it all the same, e.g. over the
  // preview's long player list, 0.2.18, his wish)
  if (!e.ctrlKey) for (let el = e.target; el && el.nodeType === 1 && el !== document.body; el = el.parentElement) {
    if (el === scroller) break;
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) return;
  }
  const px0 = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
  // A long list (scroll bar): the plain wheel scrolls it as usual (his pick), also with the mouse elsewhere on the screen:
  // smoothly, towards a target quick notches add up to (each smooth scroll started from where the last one was); over the
  // list the browser's own scrolling. Ctrl + wheel goes through the battles (taken from the browser: it would zoom the
  // page). A short list: battle by battle either way.
  if (!e.ctrlKey && scroller && scroller.scrollHeight > scroller.clientHeight + 1) {
    if (scroller.contains(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const base = scroller._tkTo != null ? scroller._tkTo : scroller.scrollTop;
    const to = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, base + px0));
    scroller._tkTo = to;
    scroller.scrollTo({ top: to, behavior: 'smooth' });
    clearTimeout(scroller._tkToT);
    scroller._tkToT = setTimeout(() => { scroller._tkTo = null; }, 450);
    return;
  }
  const px = px0;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (Math.sign(px) !== Math.sign(blWheelSum)) blWheelSum = 0;
  blWheelSum += px;
  const move = (key, repeat) => {
    try { blArrowKey({ key, repeat, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, target: document.body, composedPath: () => [document.body] }); } catch (err) { hud.warn('battle list wheel', err); }
  };
  // (where the selection is: the game's green ring shows a moment after a click, so it's counted along here)
  const f = blItems();
  const n = f && !f.tiles ? f.items.length : 0;
  let at = n ? f.items.findIndex(blIsSelected) : -1;
  while (Math.abs(blWheelSum) >= 100) {
    const down = blWheelSum > 0;
    blWheelSum -= down ? 100 : -100;
    const key = down ? 'ArrowDown' : 'ArrowUp';
    const atEnd = at >= 0 && (down ? at === n - 1 : at === 0);
    // (at the first / last battle it stays: no going round to the other end any more, 0.2.11, his wish)
    if (!atEnd) {
      move(key, true);
      at = at < 0 ? 0 : at + (down ? 1 : -1);
    }
  }
}, { capture: true, passive: false });

/*
 * List view: scroll the list so the whole row shows, its green frame too (a box-shadow outside the row, which
 * "into view" left out: first row's top / last row's bottom line cut off). First / last row = the list's very
 * top / end; others keep the gap between rows (at least 4 px) free around them. False = no scrolling box found.
 */
/** The box a list row scrolls in (one with something to scroll), or null. */
function blScrollBox(row) {
  for (let box = row.parentElement; box && box !== document.body; box = box.parentElement) {
    const oy = getComputedStyle(box).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && box.scrollHeight > box.clientHeight + 1) return box;
  }
  return null;
}
function blScrollTo(row, items) {
  const box = blScrollBox(row);
  if (!box) return false;
  const i = items.indexOf(row);
  if (i === 0) { box.scrollTop = 0; return true; }
  if (i === items.length - 1) { box.scrollTop = box.scrollHeight; return true; }
  const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
  let top = b.top + box.clientTop;
  const bottom = top + box.clientHeight;
  // a table header stuck over the top of the scrolling box covers rows
  const head = box.querySelector('.ProBattlesComponentStyle-cellPlayers.ProBattlesComponentStyle-alignment');
  if (head) { const h = head.parentElement.getBoundingClientRect(); if (h.top <= top + 2 && h.bottom > top && h.bottom < bottom) top = h.bottom; }
  const r0 = items[0].getBoundingClientRect(), r1 = items[1].getBoundingClientRect();
  const pad = Math.max(4, r1.top - r0.bottom);
  if (r.top - pad < top) box.scrollTop -= top - (r.top - pad);
  else if (r.bottom + pad > bottom) box.scrollTop += r.bottom + pad - bottom;
  return true;
}

/** Center of an element's own place (flag timers, the battle timer): its spot without any move. */
function homeCenter(el) {
  if (el.id !== 'flagTimerBlue' && el.id !== 'flagTimerRed' && !el.home) return null;
  const node = document.querySelector(el.sel);
  if (!node || !node.classList.contains('on')) return null;
  return { x: parseFloat(node.style.left) + node.offsetWidth / 2, y: parseFloat(node.style.top) + node.offsetHeight / 2 };
}

/*
 * A CTF battle running and on screen? (the flag timer only there: rugby's ball blinks the score box the same way, and
 * after leaving the timer stayed on the loading screen until the blink layers were cleared). Asked at most twice a
 * second.
 */
function ctfNow() {
  const t = performance.now();
  if (hud._ctfAt && t - hud._ctfAt < 500) return hud._ctf;
  hud._ctfAt = t;
  let ok = false;
  try {
    const nav = window.__tkNav, store = lobbyStore();
    const s = nav && nav.inBattle && store && nav.inBattle(store) && nav.matchSnap ? nav.matchSnap(store) : null;
    ok = !!s && String(s.mode || '') === 'CTF' && !!document.querySelector('.BattleComponentStyle-canvasContainer');
  } catch (e) { ok = false; }
  hud._ctf = ok;
  return ok;
}
function flagTimers() {
  const now = performance.now();
  const editing = !!editLayer;
  const on = settings.flagTimer !== false && (editing || ctfNow());
  for (const side of ['blue', 'red']) {
    let st = null;
    for (const s of hud._blink.values()) if (s.blue === (side === 'blue') && now - s.at < 1000) st = s;
    const left = st && st.dropAt != null ? Math.max(0, FLAG_RETURN_S - (now - st.dropAt) / 1000) : null;
    const behind = !!(flagTimerEls[side] && flagTimerEls[side].hasAttribute('data-tk-behind'));
    const show = on && !hud._endHide && st && st.rect && (left != null || editing) && (editing || behind || !coveredAt(st.rect.x + st.rect.w / 2, st.rect.y + st.rect.h / 2));
    const el = show || flagTimerEls[side] ? flagTimerEl(side) : null;
    if (!el) continue;
    el.classList.toggle('on', !!show);
    if (!show) continue;
    const secs = left != null ? Math.ceil(left) : FLAG_RETURN_S;
    const num = el.lastChild;
    if (num.textContent !== String(secs)) num.textContent = String(secs);
    el.querySelector('.arc').setAttribute('stroke-dashoffset', String(100 - 100 * (left != null ? left : FLAG_RETURN_S) / FLAG_RETURN_S));
    el.classList.toggle('urgent', left != null && left <= 5);
    el.classList.toggle('preview', left == null);
    // its own place: beside its score box, outside (blue left of it, red right of it), same height
    const r = st.rect;
    const fs = Math.max(11, r.h * 0.64);
    el.style.fontSize = fs + 'px';
    const gap = Math.max(4, r.h * 0.22);
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = (side === 'blue' ? r.x - gap - w : r.x + r.w + gap) + 'px';
    el.style.top = (r.y + (r.h - h) / 2) + 'px';
  }
}

/*
 * Battle timer: how long you've been in this battle, counting up from the moment the client sees you in
 * it. When the round ends (the game's results are up) it stands still; with the next round it starts
 * again from 0:00. Shown in the Tab statistics, on the line of the battle's name, right (F8 > Battle: on / off);
 * its time also goes to the end screen's strip (Duration).
 */
function battleTimerEl() {
  let el = document.getElementById('tk-battletimer');
  if (el) return el;
  if (!document.getElementById('tk-battletimer-css')) {
    const st = document.createElement('style');
    st.id = 'tk-battletimer-css';
    // (plain white, no background; font, size, weight and shadow taken from the Tab statistics' title each time,
    // see battleTimer. Numbers that don't jiggle)
    st.textContent = `
#tk-battletimer{position:fixed;left:0;top:0;z-index:2147482990;pointer-events:none;display:none;align-items:center;gap:.3em;
  white-space:nowrap;color:#fff;font-family:'RubikRegular','Rubik','Segoe UI',Arial,sans-serif;font-weight:700;line-height:1.2;
  font-variant-numeric:tabular-nums}
#tk-battletimer.on{display:flex}
#tk-battletimer svg{width:.82em;height:.82em;flex:none;transform:translateY(-.03em)}
#tk-battletimer.done .num{color:rgba(255,255,255,.6)}
#tk-battletimer.preview{opacity:.8}`;
    (document.head || document.documentElement).append(st);
  }
  el = document.createElement('div');
  el.id = 'tk-battletimer';
  // (a clock as bold as the text, then the time)
  el.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">'
    + '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg><span class="num">0:00</span>';
  (document.body || document.documentElement).append(el);
  return el;
}
/*
 * The battle you're in, kept in the page's storage every second (0.2.14): its timer's start, your stats, the match history
 * entry's key. A page loaded again (F5, the client reopened, a crash) coming back into the SAME battle within 10 min goes
 * on with them (the timer started at 0 again and the history got a second entry). Cleared when you leave the battle.
 */
var BATTLE_KEEP = 'tk-battle';
function keptBattle(id) {
  try {
    const k = JSON.parse(localStorage.getItem(BATTLE_KEEP) || 'null');
    return k && k.id === id && Date.now() - k.at < 600000 ? k : null;
  } catch (e) { return null; }
}
function battleTimer() {
  const on = settings.battleTimer !== false;
  const nav = window.__tkNav, store = lobbyStore();
  let s = null;
  try { if (nav && nav.matchSnap && store && nav.inBattle(store)) s = nav.matchSnap(store); } catch (e) { s = null; }
  const id = s && longHex(s.battle);
  const now = Date.now();
  let t = hud._bt;
  // (your stats go with the timer's round: new with it, stopped at its end; kept after the battle for the
  // end screen until the next one)
  const fresh = () => { hud._my = { id, dealt: 0, hits: 0, crits: 0, taken: 0, healed: 0, hp: null, dist: 0, last: null, done: false, diag: false, sup: {} }; };
  // (the HUD hidden with its key (V) comes back with the battle: out of it, or joined into another (his find, 0.2.13))
  if (hud._allHidden && ((!id && nav && store) || (id && t && t.id !== id))) { try { hudToggleAll(false); } catch (e) { hud.warn('hide HUD reset', e); } }
  if (!id) {
    // (left a battle this page was in: its kept time goes; at a page start (t null) nothing is cleared, the battle comes back
    // a moment later)
    if (t && nav && store) { try { localStorage.removeItem(BATTLE_KEEP); } catch (e) { /* */ } }
    t = hud._bt = null;
  } else if (!t || t.id !== id) {
    window.__tkChatLast = null; // (patch chatKeep: the chat history's last message is the old battle's)
    // joined (or another battle). The same battle again after F5 / the client reopened (within 10 min): its time and your
    // stats go on from where they were (they started from 0, his friend's find, 0.2.14)
    const k = !t ? keptBattle(id) : null;
    if (k && k.bt && !(k.bt.done && !s.done)) {
      t = hud._bt = { id, start: k.bt.start, done: !!s.done, end: s.done ? k.bt.end || now : null };
      if (k.my && k.my.id === id) hud._my = { ...k.my, last: null, hp: null, diag: false, done: !!s.done }; else { fresh(); if (s.done) hud._my.done = true; }
    } else { t = hud._bt = { id, start: now, done: !!s.done, end: s.done ? now : null }; fresh(); if (s.done) hud._my.done = true; }
  }
  else if (t.done && !s.done) { t.start = now; t.done = false; t.end = null; fresh(); } // the next round: from 0:00
  else if (!t.done && s.done) { t.done = true; t.end = now; if (hud._my) { hud._my.done = true; myStatsLog(); } } // the round is over: stands still
  if (t && !t.done) myDistance();
  if (t && now - (hud._btKept || 0) > 1000) {
    hud._btKept = now;
    const m = hud._match && hud._match.id === id ? { key: hud._match.key, start: hud._match.start, over: !!hud._match.result } : null;
    try { localStorage.setItem(BATTLE_KEEP, JSON.stringify({ id, at: now, bt: { start: t.start, done: t.done, end: t.end }, my: hud._my, match: m })); } catch (e) { /* only a convenience */ }
  }
  // (the flag timers also from here: they were only updated when the game drew its score box; and the score boxes'
  // blink layers go at once when the battle is gone: they stayed until their own clean-up, up to a second)
  try { flagTimers(); } catch (e) { hud.warn('flag timers', e); }
  if (hud._blink.size && (!id || !document.querySelector('.BattleComponentStyle-canvasContainer'))) {
    for (const st of hud._blink.values()) st.el.remove();
    hud._blink.clear();
  }
  if (t) { try { flagIconsWatch(); } catch (e) { hud.warn('flag icons', e); } }
  try { myStatsPanel(); } catch (e) { hud.warn('end screen stats', e); }
  // shown in the Tab statistics: right on the line of the battle's name, in that title's look
  let el = document.getElementById('tk-battletimer');
  const tt = t ? tabTitle() : null;
  try { if (tt) tabIconsCss(); } catch (e) { hud.warn('tab icons', e); }
  const tab = on ? tt : null;
  // (no Tab / timer off: the option icons and the title the client moved aside get their place back)
  const unshift = (x) => {
    if (x && x._icons && x._icons.style.translate) x._icons.style.translate = '';
    if (x && x._title && x._title.style.translate) x._title.style.translate = '';
  };
  if (!tab) { if (el) { el.classList.remove('on'); unshift(el); } return; }
  el = battleTimerEl();
  const text = fmtDur((t.done ? t.end : now) - t.start);
  const num = el.lastChild;
  if (num.textContent !== text) num.textContent = text;
  el.classList.toggle('done', !!t.done);
  const cs = getComputedStyle(tab.leaf);
  const look = { fontSize: cs.fontSize, fontFamily: cs.fontFamily, fontWeight: cs.fontWeight, letterSpacing: cs.letterSpacing, textShadow: cs.textShadow };
  for (const k in look) if (el.style[k] !== look[k]) el.style[k] = look[k];
  el.classList.add('on');
  // The title's row: the game shows the battle's option icons at its right end (not inside the row: found by probing the
  // screen along the title's line from the name to the right; their block = the topmost element there that doesn't hold
  // the title). His choice: the timer RIGHT of them: the block is moved left by the timer's width and a gap, the timer
  // takes the end where they stopped, centred on them. Without icons: the row's end, centred on the title. Probed again
  // only when the title moves (once per Tab opening).
  // (matchmaking: the game centres the title in its row (no creator's name, no option icons) and the timer sat on it: there
  // the title goes left, level with the table's text, the timer right, level with its end (his wish, 0.2.14). Measured
  // where the game puts it: the client's shift taken off)
  const tblk = tab.leaf.parentElement && tab.leaf.parentElement !== tab.row ? tab.leaf.parentElement : tab.leaf;
  if (el._title && el._title !== tblk && el._title.style.translate) el._title.style.translate = '';
  el._title = tblk;
  const tShift = parseFloat(tblk.style.translate) || 0;
  const lr0 = tab.leaf.getBoundingClientRect(), rr = tab.row.getBoundingClientRect();
  const lr = { left: lr0.left - tShift, right: lr0.right - tShift, top: lr0.top, height: lr0.height };
  const pad = lr.left - rr.left;
  const centred = pad > 24 && Math.abs(pad - (rr.right - lr.right)) < 6;
  const probeKey = `${Math.round(lr.right)}|${Math.round(lr.top)}|${Math.round(rr.right)}`;
  if (el._probeKey !== probeKey || (el._icons && !el._icons.isConnected)) {
    el._probeKey = probeKey;
    unshift(el);
    el._icons = null;
    const y = lr.top + lr.height / 2;
    for (let x = Math.round(lr.right + 8); x < rr.right; x += 3) {
      const hit = document.elementFromPoint(x, y);
      if (!hit || el.contains(hit) || hit.contains(tab.leaf)) continue; // (the panel / row behind the title)
      // (something not of the Tab over it, e.g. the F8 menu: taken for the icons, the timer went to its right end, the
      // screen's edge, and the menu was moved aside. Probed again once it's gone, 0.2.14)
      if (!tab.panel.contains(hit)) { el._probeKey = ''; break; }
      let blk = hit;
      while (blk.parentElement && !blk.parentElement.contains(tab.leaf)) blk = blk.parentElement;
      el._icons = blk;
      el._iconHit = hit; // (an icon itself: its middle is the line's)
      break;
    }
  }
  const gap = Math.max(10, Math.round(pad * 0.6));
  let right = rr.right - pad, mid = lr.top + lr.height / 2;
  let tWant = '';
  if (centred && !el._icons && tab.table) {
    const tr = tab.table.getBoundingClientRect();
    const cells = tab.table.querySelectorAll('tr:first-child > :is(th, td)');
    const inL = cells.length ? parseFloat(getComputedStyle(cells[0]).paddingLeft) || 0 : 0;
    const inR = cells.length ? parseFloat(getComputedStyle(cells[cells.length - 1]).paddingRight) || 0 : 0;
    if (tr.width > (lr.right - lr.left) * 1.5) {
      tWant = `${Math.round(tr.left + inL - lr.left)}px 0`;
      right = tr.right - inR;
    }
  }
  if (tblk.style.translate !== tWant) tblk.style.translate = tWant;
  if (el._icons) {
    const shift = Math.round(el.offsetWidth + gap);
    const tr = `-${shift}px 0`;
    const was = parseFloat(el._icons.style.translate) || 0;
    const ir = el._icons.getBoundingClientRect();
    right = ir.right - was; // (where the icons ended before being moved)
    const hr = el._iconHit && el._iconHit.isConnected ? el._iconHit.getBoundingClientRect() : ir;
    mid = hr.top + hr.height / 2;
    if (el._icons.style.translate !== tr) el._icons.style.translate = tr;
  }
  const left = `${Math.round(right - el.offsetWidth)}px`;
  const top = `${Math.round(mid - el.offsetHeight / 2)}px`;
  if (el.style.left !== left) el.style.left = left;
  if (el.style.top !== top) el.style.top = top;
}
/*
 * The Tab title is the game's own (the name the battle's creator gave it). 0.1.214-0.2.0 added the battle's type
 * ("Scope CTF (PRO battles)"); dropped in 0.2.1, his choice: with names that have brackets of their own it read oddly.
 * Only the battle option icons' colour is set here.
 */
function tabIconsCss() {
  // (the battle's option icons: the game's own style gives them its blue-grey, white under the mouse; something of
  // the game's icon classes painted them white all the time: his choice, the blue-grey)
  if (!document.getElementById('tk-tabicons-css')) {
    const st = document.createElement('style');
    st.id = 'tk-tabicons-css';
    st.textContent = '.BattleTabStatisticComponentStyle-colorIconBattleOptions { background-color: rgb(191, 213, 255) !important; }'
      + ' .BattleTabStatisticComponentStyle-colorIconBattleOptions:hover { background-color: #fff !important; }';
    document.head.appendChild(st);
  }
}
/**
 * The Tab statistics' title (the battle's name above the table): { leaf, row }, null while Tab isn't open.
 * The panel is the biggest BattleTabStatisticComponentStyle element on screen; its title the first text above
 * the table; its row the title's first ancestor well wider than it.
 */
function tabTitle() {
  let panel = null, area = 0;
  for (const p of document.querySelectorAll('[class*="BattleTabStatisticComponentStyle-"]')) {
    const r = p.getBoundingClientRect();
    if (r.width * r.height > area && getComputedStyle(p).visibility !== 'hidden') { area = r.width * r.height; panel = p; }
  }
  if (!panel || area < 5000) return null;
  const table = panel.querySelector('table');
  const tt = table ? table.getBoundingClientRect().top : Infinity;
  const leaf = [...panel.querySelectorAll('*')].find((x) => {
    if (x.children.length || x.textContent.trim().length < 2 || x.closest('table')) return false;
    const r = x.getBoundingClientRect();
    return r.width > 0 && r.bottom <= tt + 1;
  });
  if (!leaf) return null;
  const lw = leaf.getBoundingClientRect().width;
  let row = leaf.parentElement;
  while (row && row !== panel && row.getBoundingClientRect().width < lw * 2.5) row = row.parentElement;
  return { leaf, row: row || panel, table, panel };
}
/*
 * Your stats of the round (hud._my): damage dealt (patch myStats -> __tkHud.dmgOut) and distance driven
 * (window.__tkPos(): your tank's position in game units, read 4 times a second while the round runs).
 * Game units: 100 = 1 m (the engine works in centimetres). A step longer than 15 m in a quarter second is no
 * driving (respawn, teleport, a stalled page): not counted; nor is standing still (under 2 cm).
 */
const UNITS_PER_M = 100;
function myVec(v) {
  if (!v || typeof v !== 'object') return null;
  const n = Object.values(v).filter((x) => typeof x === 'number');
  return n.length >= 3 ? n.slice(0, 3) : null;
}
function myDistance() {
  const s = hud._my;
  if (!s || s.done) return;
  let p = null;
  try { p = typeof window.__tkPos === 'function' ? myVec(window.__tkPos()) : null; } catch (e) { p = null; }
  if (!s.diag) { // (once per round: is the position there? for hud-log.txt)
    s.diag = true;
    ipcRenderer.send('tk:log', `my stats: position ${typeof window.__tkPos === 'function' ? (p ? `ok ${p.map((x) => Math.round(x)).join(',')}` : 'no tank yet') : 'missing (patch myStats)'}`);
  }
  if (!p) { s.last = null; return; }
  if (s.last) {
    const d = Math.hypot(p[0] - s.last[0], p[1] - s.last[1], p[2] - s.last[2]);
    if (d > 2 && d < 15 * UNITS_PER_M) s.dist += d;
  }
  s.last = p;
}
/*
 * Supplies you used in the round (patch mySupplies): the battle's supply buttons report each new count with the old
 * one (__tkHud.supCount). Lower = used, the whole difference (drones that use several at once, of one type or of
 * several types together, are counted in full); higher (start of the battle, a supply box picked up) isn't counted.
 * A drop of more than 20 in one go is the game resetting a count, not use: ignored. Types: FIRST_AID, DOUBLE_ARMOR,
 * DOUBLE_DAMAGE, NITRO, MINE, GOLD_BOX, GRENADE ... (the game's supply type names).
 */
const SUP_MAX_DROP = 20;
const SUP_TYPES = ['FIRST_AID', 'DOUBLE_ARMOR', 'DOUBLE_DAMAGE', 'NITRO', 'MINE'];
const SUP_EXTRA = ['GOLD_BOX', 'NUCLEAR', 'GRENADE']; // (shown only when used)
function mySupplyCount(type, before, after) {
  if ((hud._supLog = (hud._supLog || 0) + 1) <= 4) ipcRenderer.send('tk:log', `my stats: supply ${type} ${before} -> ${after}`);
  const s = hud._my;
  if (!s || s.done || typeof before !== 'number' || typeof after !== 'number' || after < 0 || after >= before) return;
  const n = before - after;
  if (n > SUP_MAX_DROP) return;
  s.sup[type] = (s.sup[type] || 0) + n;
}
/** The supplies' pictures: the garage's supply items (by English name, else by their order), the equipped grenade. */
const SUP_NAME = { FIRST_AID: /repair|first.?aid/i, DOUBLE_ARMOR: /armou?r/i, DOUBLE_DAMAGE: /damage/i, NITRO: /speed|nitro/i, MINE: /\bmines?\b/i, GOLD_BOX: /gold/i };
function supplyPics() {
  if (hud._supPics && Object.keys(hud._supPics).length >= SUP_TYPES.length) return hud._supPics;
  // the game's own small supply icons (the garage's supplies bar; patch supplyPics); the grenade: your equipped one
  const own = window.__tkSupplyPics;
  if (own && typeof own === 'object' && SUP_TYPES.every((t) => own[t])) {
    const pics = {};
    for (const [t, p] of Object.entries(own)) pics[t] = `https://s.eu.tankionline.com/${p}`;
    const gr = (garageData() || []).find((i) => i.category === 'GRENADE' && i.mounted);
    if (gr) pics.GRENADE = itemPic(gr);
    hud._supPics = pics;
    return pics;
  }
  const items = garageData();
  if (!items) return hud._supPics || {};
  const inv = items.filter((i) => i.category === 'INVENTORY');
  const pics = {};
  for (const [t, re] of Object.entries(SUP_NAME)) { const i = inv.find((x) => re.test(String(x.name || ''))); if (i) pics[t] = itemPic(i); }
  if (SUP_TYPES.some((t) => !pics[t])) { // (another language: the garage's order, repair kit first)
    const byPos = inv.filter((i) => typeof i.position === 'number').sort((a, b) => a.position - b.position);
    SUP_TYPES.forEach((t, n) => { if (!pics[t] && byPos[n]) pics[t] = itemPic(byPos[n]); });
  }
  const gr = items.find((i) => i.category === 'GRENADE' && i.mounted);
  if (gr) pics.GRENADE = itemPic(gr);
  hud._supPics = pics;
  return pics;
}
const SUP_LABEL = { FIRST_AID: 'Repair kit', DOUBLE_ARMOR: 'Double armor', DOUBLE_DAMAGE: 'Double damage', NITRO: 'Speed boost', MINE: 'Mine', GOLD_BOX: 'Gold box', NUCLEAR: 'Nuclear energy', GRENADE: 'Grenade' };
function myStatsLog() {
  const s = hud._my;
  if (s) ipcRenderer.send('tk:log', `my stats: round over: dealt ${Math.round(s.dealt)} (${s.hits} hits, ${s.crits} crits), taken ${Math.round(s.taken)}, restored ${Math.round(s.healed)}, distance ${Math.round(s.dist)} units`);
}
const fmtDist = (units) => {
  const m = (units || 0) / UNITS_PER_M;
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : 1)} km`;
};
const fmtNum = (n) => Math.round(n || 0).toLocaleString();
/**
 * The end screen: see-through (the battlefield stays visible; the table on a dark glass panel) and your
 * stats under the table. CSS by the game's own names (BattleKillBoardComponentStyle-tableContainer in the
 * battle's canvas container); setting endScreen (F8 > Extras).
 */
function myStatsPanel() {
  const on = settings.endScreen !== false;
  let css = document.getElementById('tk-endscreen-css');
  if (on && !css) {
    css = document.createElement('style');
    css.id = 'tk-endscreen-css';
    // (the battle behind it stops being drawn when the results come; when the countdown runs out the game
    // clears it (white). So from the countdown's last second on (html[data-tk-endsolid]) the game's own results
    // screen as it is (his choice, after a copied picture of the battle didn't match). The game waits for
    // Continue there. Matchmaking's results have no countdown (the game shows Continue without one) and the battle
    // behind them goes white at some point too: there the game's own background stays, html[data-tk-endsee] = see-through
    // only while a countdown runs, 0.2.14)
    const root = 'html:not([data-tk-endsolid]) .BattleComponentStyle-canvasContainer > div:has(.BattleKillBoardComponentStyle-tableContainer)';
    const see = 'html[data-tk-endsee]:not([data-tk-endsolid]) .BattleComponentStyle-canvasContainer > div:has(.BattleKillBoardComponentStyle-tableContainer)';
    // (the table's box: as tall as its rows, not the game's fixed height: neither the box nor the table itself
    // stretched (both had it); scrolls when there are many)
    css.textContent = `${see}, ${see} > div { background-color: transparent !important; background-image: none !important; }
${root} .BattleKillBoardComponentStyle-tableContainer { height: auto !important; min-height: 0 !important; max-height: 62vh !important; overflow-y: auto !important;
  align-self: flex-start !important; flex: 0 0 auto !important;
  background: rgba(3,14,22,.8) !important; border-radius: .6em !important; padding: 4.6em .8em .6em !important; box-shadow: 0 .6em 2em rgba(0,0,0,.45) !important; }
${root} .BattleKillBoardComponentStyle-tableContainer table, ${root} .BattleKillBoardComponentStyle-tableContainer tbody,
${root} .BattleKillBoardComponentStyle-tableContainer thead { height: auto !important; min-height: 0 !important; max-height: none !important; overflow: visible !important; }
/* (the table over the panel's full width: the game kept room on the right for its scroll bar, so the rows
   sat off-centre) */
${root} .BattleKillBoardComponentStyle-tableContainer table, ${root} .BattleKillBoardComponentStyle-tableContainer tbody,
${root} .BattleKillBoardComponentStyle-tableContainer thead { width: 100% !important; margin-left: 0 !important; margin-right: 0 !important;
  padding-right: 0 !important; scrollbar-gutter: auto !important; box-sizing: border-box !important; }
/* (the rows' area had a scroll box of its own: grown with the rows, no bar; the panel scrolls if ever needed) */
${root} .BattleKillBoardComponentStyle-tableContainer * { scrollbar-width: none !important; }
${root} .BattleKillBoardComponentStyle-tableContainer { scrollbar-width: none !important; }
/* the game's VICTORY header at the top: its result and score are in the client's strip above the columns */
${root} .BattleResultHeaderComponentStyle-accountTeams { visibility: hidden !important; }
/* the ESC / SPACE buttons: the panel's dark glass behind them (a layer under the game's own look) */
${root} [class*="BattleResultNavigationComponentStyle-button"] { position: relative; isolation: isolate; }
${root} [class*="BattleResultNavigationComponentStyle-button"]::before { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  border-radius: inherit; background: rgba(3,14,22,.8); box-shadow: 0 .6em 2em rgba(0,0,0,.45); }
/* (Continue while it can be pressed: green, as the game's own; once pressed the game makes it
   disabledButtonWithTimer: that dims, so the difference shows on the dark glass too) */
${root} .BattleResultNavigationComponentStyle-buttonNextWithTimer::before { background: linear-gradient(rgba(118,255,51,.24), rgba(118,255,51,.1)), rgba(3,14,22,.85);
  box-shadow: inset 0 0 0 1px rgba(118,255,51,.6), 0 .6em 2em rgba(0,0,0,.45); animation: tkEndGlow 2.2s ease-in-out infinite; }
/* (a slow, soft green glow that comes and goes: Continue waits for you) */
@keyframes tkEndGlow {
  0%, 100% { box-shadow: inset 0 0 0 1px rgba(118,255,51,.5), 0 0 0 0 rgba(118,255,51,0), 0 .6em 2em rgba(0,0,0,.45); }
  50% { box-shadow: inset 0 0 0 2px rgba(118,255,51,.95), 0 0 1.6em .3em rgba(118,255,51,.6), 0 .6em 2em rgba(0,0,0,.45); }
}
${root} .BattleResultNavigationComponentStyle-disabledButtonWithTimer { opacity: .5; }
/* the battle HUD under the results (patch endChat): only its chat and chat log show (your layout); above the
   results, but its hidden parts take no clicks. In the last second (the game's own look) none of it. */
.BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer,
.BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer * { visibility: hidden !important; }
html:not([data-tk-endsolid]) .BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer [class*="ChatComponentStyle-"],
html:not([data-tk-endsolid]) .BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer [class*="ChatComponentStyle-"] * { visibility: visible !important; }
.BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer { z-index: 5 !important; }
/* (the HUD's VICTORY / DEFEAT banner with its dark layer sits outside its container: not over the results) */
.BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) [class*="BattleFinishStyle-"] { display: none !important; }
/* (the client's own end screen parts go in the same frame as the game's results table: the timer that removes them
   came up to a tick later, e.g. leaving before the next round) */
body:not(:has(.BattleKillBoardComponentStyle-tableContainer)) :is([data-tk-mystats], [data-tk-endbar], [data-tk-endscroll], [data-tk-camreset]) { display: none !important; }
/* (GS: digits of one width where the font has them; the numbers' right edges are lined up by gsAlign()) */
.BattleKillBoardComponentStyle-col2 > span[class*="GearScoreStyle-"] { font-variant-numeric: tabular-nums; }`;
    (document.head || document.documentElement).append(css);
  } else if (!on && css) css.remove();
  // the countdown on the "next" button: from its last second on the game's own look
  const cd = document.querySelector('.BattleResultNavigationComponentStyle-buttonWithTimer');
  const secs = cd ? parseInt(cd.textContent.replace(/\D+/g, ''), 10) : NaN;
  const solid = on && !Number.isNaN(secs) && secs <= 1;
  const docEl = document.documentElement;
  if (solid !== docEl.hasAttribute('data-tk-endsolid')) docEl.toggleAttribute('data-tk-endsolid', solid);
  const see = on && !Number.isNaN(secs) && secs > 1;
  if (see !== docEl.hasAttribute('data-tk-endsee')) docEl.toggleAttribute('data-tk-endsee', see);
  // (the game's own results look from here on: the hidden HUD (its key) comes back, all of it, for the next round)
  if (solid && hud._allHidden) hudToggleAll(false);
  let box = document.querySelector('[data-tk-mystats]');
  const table = on && !solid && document.querySelector('.BattleKillBoardComponentStyle-tableContainer');
  // the HUD's canvas parts (radar, scoreboard, supplies ...) away while the results are up (hidNow); the radar,
  // scoreboard and fund are only laid out when the HUD is built: one rebuild as the results come
  const endHide = on && !!document.querySelector(RESULTS_SEL);
  if (endHide !== !!hud._endHide) {
    hud._endHide = endHide;
    try { hud.applyVisibility('ownBars'); } catch (e) { /* not there */ }
    // (and again when they go: the next round may keep this HUD, its radar / scoreboard laid out hidden)
    try { hud.requestRebuild(); } catch (e) { hud.warn('end screen rebuild', e); }
  }
  try { endBar(on && !solid); } catch (e) { hud.warn('end screen bar', e); }
  try { if (on) gsAlign(); } catch (e) { hud.warn('end screen GS', e); }
  try { endScroll(table || null); } catch (e) { hud.warn('end screen scroll bar', e); }
  const s = hud._my;
  const r = table && table.getBoundingClientRect();
  const docEl2 = document.documentElement;
  if (!table || !s || !r.width) { if (box) box.remove(); docEl2.removeAttribute('data-tk-mystatson'); endBoxCorners(null); return; }
  if (!box) {
    box = document.createElement('div');
    box.setAttribute('data-tk-mystats', '');
    // (the results panel's footer: right under it, as wide, the same glass, a thin line between; the panel's bottom
    // corners square while it's there: html[data-tk-mystatson])
    box.style.cssText = 'position:fixed;z-index:2147480000;display:flex;align-items:center;justify-content:center;gap:2.2em;box-sizing:border-box;padding:.75em 1.6em;'
      + 'border-radius:0 0 .6em .6em;background:rgba(3,14,22,.8);border-top:1px solid rgba(191,213,255,.14);box-shadow:0 .9em 2em rgba(0,0,0,.45);color:#fff;pointer-events:none;'
      + 'font-family:BaseFontMedium,FallbackFontMedium,RubikRegular,sans-serif;white-space:nowrap';
    document.body.append(box);
  }
  // the results box (the table container itself, rounded 0.6em all round) squares its bottom corners while the stats sit
  // under it: set on the element (inline, important; a stylesheet rule didn't win, 0.2.8), taken off with the stats
  if (hud._sqEl !== table) { endBoxCorners(null); hud._sqEl = table; }
  for (const c of ['border-bottom-left-radius', 'border-bottom-right-radius']) {
    if (table.style.getPropertyValue(c) !== '0px' || table.style.getPropertyPriority(c) !== 'important') table.style.setProperty(c, '0px', 'important');
  }
  if (!docEl2.hasAttribute('data-tk-mystatson')) docEl2.setAttribute('data-tk-mystatson', '');
  const html = myStatsHtml(s);
  if (box._html !== html) { box._html = html; box.innerHTML = html; }
  // right under the panel, as wide as it, in the table's text size
  const fs = `${parseFloat(getComputedStyle(table).fontSize) || 16}px`;
  const want = { fontSize: fs, left: `${Math.round(r.left)}px`, top: `${Math.round(r.bottom)}px`, width: `${Math.round(r.width)}px` };
  for (const k in want) if (box.style[k] !== want[k]) box.style[k] = want[k];
}
// the stats' icons (line drawings in currentColor, the size of the text)
const END_ICON = {
  dealt: '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
  taken: '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M12 3l8 3v6c0 4.6-3.3 7.8-8 9-4.7-1.2-8-4.4-8-9V6z"/></svg>',
  healed: '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v9M7.5 12h9"/></svg>',
  dist: '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="18" r="2.2"/><path d="M8 17.2c4-1 2-5.2 6-6.4s3.6-4 3.6-4"/><path d="M15.2 4.6 18 3.8l.6 2.9"/></svg>',
};
/** Your stats of a round as a strip (the end screen's footer, the match history): stats with icons | supplies used. */
/*
 * A hit of yours on an enemy (multi-hits): damage, not a heal (the indicator's type: DAMAGE / HEAL / DEBUG_INFO), and the
 * target not a teammate: its player id (a Kotlin Long somewhere in the target object; looked for by value among the
 * battle's players) on another team than yours, or no teams (DM). Not found: counted (an enemy, as far as can be told).
 */
let myHitPl = null, myHitPlAt = 0;
function myHitEnemy(d, f) {
  if (f.type && d[f.type] != null && String(d[f.type]) !== 'DAMAGE') return false;
  let t = null;
  try { t = f.target && typeof d[f.target] === 'function' ? d[f.target]() : null; } catch (e) { t = null; }
  if (!t) return true;
  const now = Date.now();
  if (!myHitPl || now - myHitPlAt > 1000) {
    myHitPlAt = now;
    myHitPl = null;
    try {
      const nav = window.__tkNav, store = hud._store || lobbyStore();
      const snap = nav && nav.matchSnap && store ? nav.matchSnap(store) : null;
      if (snap && snap.players) {
        const byId = new Map(snap.players.map((p) => [longHex(p.id), p]));
        const meObj = nav.me ? nav.me(store) : null;
        const me = meObj ? byId.get(longHex(meObj.id)) : null;
        myHitPl = { byId, team: me ? String(me.team) : null };
      }
    } catch (e) { myHitPl = null; }
  }
  if (!myHitPl) return true;
  // the target's player: the first value in it (own fields, one level down) that is a player's id
  let p = null;
  const look = (o, deep) => {
    if (!o || typeof o !== 'object') return;
    for (const v of Object.values(o)) {
      if (p) return;
      const h = longHex(v);
      if (h && myHitPl.byId.has(h)) { p = myHitPl.byId.get(h); return; }
      if (deep && v && typeof v === 'object' && !Array.isArray(v)) look(v, false);
    }
  };
  look(t, true);
  // (checked 2026-11-28 in a Railgun CTF battle: the target's player is found by its id, team against yours)
  if (!p) return true;
  const team = String(p.team);
  return !myHitPl.team || !/^TEAM_[AB]$/.test(myHitPl.team) || team !== myHitPl.team;
}
const MULTI_NAME = { 2: 'Double', 3: 'Triple', 4: 'Quadruple', 5: 'Quintuple' };
function myStatsHtml(s) {
  // a stat: its small title, under it an icon (the supplies' style) and the number; a 0 dimmed (it says nothing)
  const DIM = 'rgba(255,255,255,.4)';
  const item = (label, icon, value, zero, sub) => `<span style="display:flex;flex-direction:column;align-items:center;gap:.25em">`
    + `<span style="font-size:.68em;letter-spacing:.08em;color:rgba(191,213,255,.75)">${label}</span>`
    + `<span style="display:flex;align-items:center;gap:.4em"><span style="display:flex;width:1.05em;height:1.05em;color:${zero ? 'rgba(191,213,255,.35)' : 'rgba(191,213,255,.85)'}">${icon}</span>`
    + `<span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.15em;${zero ? `color:${DIM}` : ''}">${value}</span>`
    + `${sub ? `<small style="font-size:.7em;color:rgba(255,255,255,.55)">${sub}</small>` : ''}</span></span>`;
  // (health restored only once you got some back; the supplies once one was used: then all five, 0s too, and gold
  // box, nuclear energy, grenade if they were used)
  const dealt = Math.round(s.dealt || 0), taken = Math.round(s.taken || 0), healed = Math.round(s.healed || 0);
  const stats = item('DAMAGE DEALT', END_ICON.dealt, fmtNum(dealt), !dealt, s.hits ? `${s.hits} hits${s.crits ? ` · ${s.crits} crits` : ''}` : '')
    + item('DAMAGE TAKEN', END_ICON.taken, fmtNum(taken), !taken)
    + (healed > 0 ? item('HEALTH RESTORED', END_ICON.healed, fmtNum(healed), false) : '')
    // (multi-hits, once there are any: how many shots hit several enemies, under it how many of each)
    + (() => {
      const m = s.multi || {};
      const ks = Object.keys(m).map(Number).filter((k) => k >= 2 && m[k] > 0).sort((a, b) => a - b);
      if (!ks.length) return '';
      const total = ks.reduce((n, k) => n + m[k], 0);
      // (names up to 5 (double ... quintuple), from 6 on the number ("1 7-hit", "2 12-hits"); at most 4 kinds in the
      // line: with more, the first three and the biggest one ("best 39-hit"), 0.2.15, his wish: up to 39 enemies a shot)
      const one = (k) => `${m[k]} ${MULTI_NAME[k] ? MULTI_NAME[k].toLowerCase() : `${k}-hit`}${m[k] > 1 ? 's' : ''}`;
      const big = ks[ks.length - 1];
      const sub = ks.length <= 4 ? ks.map(one).join(' · ') : `${ks.slice(0, 3).map(one).join(' · ')} · best ${MULTI_NAME[big] ? MULTI_NAME[big].toLowerCase() : `${big}-hit`}`;
      return item('MULTI-HITS', END_ICON.dealt, fmtNum(total), false, sub);
    })()
    + item('DISTANCE', END_ICON.dist, fmtDist(s.dist), Math.round((s.dist || 0) / UNITS_PER_M) === 0);
  const sup = s.sup || {};
  let supGroup = '';
  if (Object.values(sup).some((n) => n > 0)) {
    const pics = supplyPics();
    const one = (t) => {
      const n = sup[t] || 0;
      const pic = pics[t] ? `<span style="width:1.55em;height:1.55em;background:url(&quot;${pics[t]}&quot;) center/contain no-repeat;${n ? '' : 'opacity:.4'}"></span>`
        : `<span style="font-size:.7em;letter-spacing:.06em;color:rgba(191,213,255,.75)">${SUP_LABEL[t].toUpperCase()}</span>`;
      return `<span style="display:flex;align-items:center;gap:.35em">${pic}`
        + `<span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.1em;${n ? '' : `color:${DIM}`}">${n}</span></span>`;
    };
    // (a thin upright line between the stats and the supplies)
    supGroup = '<span style="align-self:stretch;width:1px;background:rgba(191,213,255,.16)"></span>'
      + `<span style="display:flex;flex-direction:column;align-items:center;gap:.3em"><span style="font-size:.68em;letter-spacing:.08em;color:rgba(191,213,255,.75)">SUPPLIES USED</span>`
      + `<span style="display:flex;gap:1.1em;align-items:center">${[...SUP_TYPES, ...SUP_EXTRA.filter((t) => sup[t] > 0)].map(one).join('')}</span></span>`;
  }
  return `<span style="display:flex;gap:1.8em;align-items:center">${stats}</span>${supGroup}`;
}
/*
 * The battle chat on the end screen (patch endChat): when its input opens, the game adds a window click
 * listener that closes it for any click outside the input, during the very click that opened it (so it
 * closed right away). Clicks and presses in that chat stop before the window. (Outside it they close it, as
 * in the game.)
 */
// (the end screen: the results table is up; the chat there is the HUD's own, under the results)
const endScreenUp = () => !!document.querySelector(RESULTS_SEL);
const isEndChat = (t) => {
  const c = t && t.closest && t.closest('.BattleChatComponentStyle-rootDesktop');
  return !!c && endScreenUp();
};
for (const type of ['click', 'pointerdown', 'mousedown']) document.addEventListener(type, (e) => { if (isEndChat(e.target)) e.stopPropagation(); });
// (Enter opens the chat on its keydown and moves the focus into the chat's input; without a cancelled default
// the browser then sends that Enter's keypress into the input. In a battle the battle's controls cancel it;
// on the end screen they're off: cancelled here, only for an Enter not typed into a text field.)
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.defaultPrevented || settings.endScreen === false) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (document.querySelector('.BattleChatComponentStyle-rootDesktop') && endScreenUp()) e.preventDefault();
}, true);
/** The results box's bottom corners back to the game's (round) when the stats footer goes. */
function endBoxCorners(el) {
  const t = hud._sqEl;
  if (t && t !== el) { t.style.removeProperty('border-bottom-left-radius'); t.style.removeProperty('border-bottom-right-radius'); }
  hud._sqEl = el;
}
/*
 * Look around on the end screen (setting endCamera, patch endCamera): Alt + click on the battlefield turns the camera
 * around your tank with the mouse (wheel: closer / further) while Alt is held. Letting go of Alt only stops the turning:
 * the view stays, and a "Reset camera" button (bottom centre) hands the camera back to the game (it snaps back to its
 * own view); Alt + click again turns on from where it is. Gone by itself with the end screen. The game's camera keeps
 * running underneath: every frame, after it wrote its position / rotation, orbitFrame overwrites them (Euler x = pitch,
 * z = yaw, as the engine's own look-at helper writes them). The orbit starts exactly at the game's view: its centre is
 * the point on the view line nearest your tank. Mouse events are kept from the game while turning (the turret stays as
 * it is). The pointer is locked while turning (endless turning, no screen edge): the game's input only resets its own
 * mouse state on a pointer lock change (onPointerLockChange: buttons released, mouse look 0; nothing opens) and its
 * mouse listeners sit on the canvas, behind the window capture here. Without the lock (refused) plain movement works.
 */
const ORBIT_SPEED = 0.005; // radians per mouse pixel
function orbitAllowed() {
  return settings.endCamera !== false && settings.endScreen !== false && Array.isArray(window.__tkVec) && endScreenUp()
    && !document.documentElement.hasAttribute('data-tk-endsolid');
}
/** Turning starts (Alt + click): a new orbit, or the kept one turns on. */
function orbitStart() {
  if (!hud._orbit) hud._orbit = { init: false, da: 0, de: 0, zoom: 1, n: 0 };
  hud._orbit.on = true;
  document.documentElement.setAttribute('data-tk-orbit', '');
  orbitButton(false);
  try {
    const p = document.body.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* plain movement then */ }
}
/** Turning stops (Alt let go): the view stays, the reset button shows. */
function orbitPause() {
  const o = hud._orbit;
  if (!o || !o.on) return;
  o.on = false;
  document.documentElement.removeAttribute('data-tk-orbit');
  if (document.pointerLockElement === document.body) document.exitPointerLock();
  orbitButton(true);
}
/** Camera back to the game (reset button, end screen gone, switched off). */
function orbitStop() {
  if (!hud._orbit) return;
  orbitPause();
  hud._orbit = null;
  orbitButton(false);
}
function orbitButton(show) {
  let b = document.querySelector('[data-tk-camreset]');
  if (!show) { if (b) { clearInterval(b._tkCheck); b.remove(); } return; }
  if (b) return;
  // (a div, not a button: a focused button would take the Space key, which is the end screen's Continue)
  b = document.createElement('div');
  b.setAttribute('data-tk-camreset', '');
  b.textContent = 'Reset camera';
  b.style.cssText = 'position:fixed;left:50%;bottom:4%;transform:translateX(-50%);z-index:2147483000;padding:.55em 1.3em;'
    + 'font:14px RubikRegular,sans-serif;color:#fff;background:rgba(14,24,34,.78);border:1px solid rgba(255,255,255,.18);'
    + 'border-radius:6px;cursor:pointer;user-select:none;transition:background .15s,border-color .15s';
  b.addEventListener('mouseenter', () => { b.style.background = 'rgba(30,52,70,.9)'; b.style.borderColor = 'rgba(118,255,51,.7)'; });
  b.addEventListener('mouseleave', () => { b.style.background = 'rgba(14,24,34,.78)'; b.style.borderColor = 'rgba(255,255,255,.18)'; });
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) b.addEventListener(type, (e) => e.stopPropagation());
  b.addEventListener('click', () => orbitStop());
  // (gone with the end screen even when the game stops drawing frames, e.g. once the countdown ends)
  b._tkCheck = setInterval(() => { if (!orbitAllowed()) orbitStop(); }, 500);
  document.body.append(b);
}
function orbitFrame(pos, rot) {
  const o = hud._orbit;
  const [X, Y, Z] = window.__tkVec || [];
  if (!X || ((o.n++ % 30) === 0 && !orbitAllowed())) { orbitStop(); return; }
  if (!o.init) {
    const pitch = rot[X], yaw = rot[Z];
    const d = [-Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch)];
    const p0 = [pos[X], pos[Y], pos[Z]];
    if (![...p0, pitch, yaw].every(Number.isFinite)) { orbitStop(); return; }
    let tank = null;
    try { tank = typeof window.__tkPos === 'function' ? myVec(window.__tkPos()) : null; } catch (e) { tank = null; }
    let dist = 600;
    if (tank) {
      const along = (tank[0] - p0[0]) * d[0] + (tank[1] - p0[1]) * d[1] + (tank[2] - p0[2]) * d[2];
      if (along > 150 && along < 5000) dist = along;
    }
    Object.assign(o, { pivot: p0.map((v, i) => v + d[i] * dist), r: dist, e: -pitch, a: Math.PI - yaw, init: true });
  }
  o.a += o.da;
  o.e = Math.min(1.45, Math.max(-0.15, o.e + o.de));
  o.r = Math.min(5000, Math.max(150, o.r * o.zoom));
  o.da = 0; o.de = 0; o.zoom = 1;
  const ce = Math.cos(o.e);
  pos[X] = o.pivot[0] + o.r * ce * Math.sin(o.a);
  pos[Y] = o.pivot[1] + o.r * ce * Math.cos(o.a);
  pos[Z] = o.pivot[2] + o.r * Math.sin(o.e);
  rot[X] = -o.e;
  rot[Y] = 0;
  rot[Z] = Math.PI - o.a;
}
const orbitTurning = () => !!(hud._orbit && hud._orbit.on);
const orbitSwallow = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
window.addEventListener('pointerdown', (e) => {
  if (orbitTurning()) { orbitSwallow(e); return; }
  if (!e.altKey || e.button !== 0 || !orbitAllowed()) return;
  const t = e.target;
  if (t && t.closest && t.closest('.BattleKillBoardComponentStyle-tableContainer, [data-tk-mystats], [data-tk-camreset], [class*="ChatComponentStyle-"], button, input, textarea, a, #tk-hud-ui')) return;
  if (t && t.nodeType === 1 && getComputedStyle(t).cursor === 'pointer') return;
  orbitSwallow(e);
  orbitStart();
}, true);
for (const type of ['mousedown', 'mouseup', 'pointerup', 'click', 'dblclick', 'contextmenu', 'pointermove']) {
  window.addEventListener(type, (e) => { if (orbitTurning()) orbitSwallow(e); }, true);
}
window.addEventListener('mousemove', (e) => {
  if (!orbitTurning()) return;
  if (!e.altKey) { orbitPause(); return; } // (Alt let go while another window had the focus)
  orbitSwallow(e);
  hud._orbit.da -= e.movementX * ORBIT_SPEED;
  hud._orbit.de += e.movementY * ORBIT_SPEED;
}, true);
window.addEventListener('wheel', (e) => {
  if (!orbitTurning()) return;
  orbitSwallow(e);
  hud._orbit.zoom *= Math.pow(1.0015, e.deltaY);
}, { capture: true, passive: false });
window.addEventListener('keyup', (e) => { if (e.key === 'Alt' && orbitTurning()) { orbitSwallow(e); orbitPause(); } }, true);
window.addEventListener('blur', orbitPause);
// (diagnostic, for hud-log.txt: errors of the page around the end of a battle (the next round didn't show
// in 0.1.173): the first 25 of a session, with where they happened)
let pageErrors = 0;
const logPageError = (what, err, where) => {
  if (pageErrors >= 25) return;
  pageErrors++;
  const stack = err && err.stack ? String(err.stack).split('\n').slice(0, 4).join(' | ') : '';
  ipcRenderer.send('tk:log', `page error (${what}): ${String((err && err.message) || err).slice(0, 200)}${where ? ` @ ${where}` : ''}${stack ? ` :: ${stack.slice(0, 500)}` : ''}`);
};
window.addEventListener('error', (e) => logPageError('error', e.error || e.message, e.filename ? `${String(e.filename).split('/').pop()}:${e.lineno}:${e.colno}` : ''));
window.addEventListener('unhandledrejection', (e) => logPageError('promise', e.reason, ''));
/*
 * The end screen's info strip, in the empty space at the top of the results panel (above the column titles):
 * left the map with its mode and under it the battle's type (Railgun Master, Matchmaking ...), in the middle the result with
 * the score (instead of the game's VICTORY header, hidden), right the battle's duration (the battle timer:
 * from when you joined to the round's end).
 */
/*
 * End screen GS column (0.2.17, his find: still off with 0.2.16's CSS width): the numbers' right edges lined up. Measured,
 * not guessed: from 9 999 on the game draws the number in another style (bestGS: gradient text, its own font class) plus
 * a blurred copy as its glow (a second span), and a fixed width didn't fit that. Each cell's number (and its glow) is
 * moved with `translate` so its right edge sits where the widest number's would, centred in the column: the table's own
 * layout is untouched. Layout values only (offsetLeft / offsetWidth: a translate doesn't change them).
 */
function gsAlign() {
  const cells = document.querySelectorAll('.BattleKillBoardComponentStyle-tableContainer td.BattleKillBoardComponentStyle-col2');
  if (!cells.length) return;
  const rows = [];
  let widest = 0;
  for (const td of cells) {
    const spans = [...td.children].filter((x) => x.tagName === 'SPAN' && /GearScoreStyle-/.test(x.className));
    const main = spans.find((x) => !/bestGsLight/.test(x.className)) || spans[0];
    if (!main || !main.offsetWidth) continue;
    const w = main.getBoundingClientRect().width;
    rows.push({ td, main, spans });
    if (w > widest) widest = w;
  }
  for (const { td, main, spans } of rows) {
    // (where the right edge goes: the widest number centred in the cell; on screen, minus the shift it has already)
    const tr = td.getBoundingClientRect(), mr = main.getBoundingClientRect();
    const had = parseFloat(main.style.translate) || 0;
    const want = tr.left + (tr.width + widest) / 2;
    const dx = Math.round((want - (mr.right - had)) * 10) / 10;
    const v = Math.abs(dx) < 0.3 ? '' : `${dx}px`;
    for (const s of spans) if (s.style.translate !== v) s.style.translate = v;
  }
}
function endBar(show) {
  let bar = document.querySelector('[data-tk-endbar]');
  const table = show && document.querySelector('.BattleKillBoardComponentStyle-tableContainer');
  const thead = table && table.querySelector('thead');
  const nav = window.__tkNav, store = lobbyStore();
  let s = null;
  try { if (thead && nav && nav.matchSnap && store) s = nav.matchSnap(store); } catch (e) { s = null; }
  if (!thead || !s) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.setAttribute('data-tk-endbar', '');
    bar.style.cssText = 'position:fixed;z-index:2147480000;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;box-sizing:border-box;'
      + 'pointer-events:none;color:#fff;font-family:BaseFontMedium,FallbackFontMedium,RubikRegular,sans-serif;white-space:nowrap';
    document.body.append(bar);
  }
  // the battle: its name (the map's if it has none), under it mode / format / the map when the name isn't it
  // (top: the map with its mode, "Island CTF"; under it the battle's type: "Railgun Master", Matchmaking ...
  // A battle its creator named himself (a name not starting with the map's): that name on top, the map with
  // its mode and the type under it. Default names start with the map's name: not shown twice)
  const map = String(s.mapShort || s.map || '').trim();
  const mapMode = [map || 'Battle', modeShort(s.mode)].filter(Boolean).join(' ');
  const type = s.mm ? 'Matchmaking' : s.formatName && s.formatId !== 'NO_FORMAT' ? String(s.formatName) : '';
  const custom = String(s.custom || '').trim();
  const own = custom && map && !custom.toLowerCase().startsWith(map.toLowerCase()) ? custom : '';
  const name = own || mapMode;
  const sub = own ? [mapMode, type].filter(Boolean).join(' · ') : type;
  // the result: teams by score (yours white), without teams your place
  const me = (s.players || []).find((p) => p.me);
  const ts = s.teams || {};
  // (by the players' teams, as the match history: DM has team score fields too, 0 : 0 (it showed "DRAW 0 : 0"), 0.2.14)
  const teamMode = (s.players || []).some((p) => p.team != null && /^TEAM_[AB]$/.test(String(p.team)));
  let res = '', col = '#fff', score = '';
  if (me && teamMode) {
    const a = +ts.TEAM_A || 0, b = +ts.TEAM_B || 0;
    const mine = me.team === 'TEAM_A' ? a : b, other = me.team === 'TEAM_A' ? b : a;
    res = mine > other ? 'VICTORY' : mine < other ? 'DEFEAT' : 'DRAW';
    col = mine > other ? 'rgb(118,255,51)' : mine < other ? 'rgb(255,102,102)' : '#fff';
    // (your team's number blue, the other's red, as the game's table draws the teams (yours always blue), 0.2.17, his
    // wish; ALFA / BRAVO colours before. Yours bright, the other's dimmed)
    const n = (v, tm) => `<span style="color:${me.team === tm ? 'rgb(96,164,255)' : 'rgb(255,112,92)'};opacity:${me.team === tm ? 1 : 0.55}">${v}</span>`;
    score = `${n(a, 'TEAM_A')}<span style="color:rgba(255,255,255,.35);padding:0 .3em">:</span>${n(b, 'TEAM_B')}`;
  } else if (me) {
    const place = 1 + (s.players || []).filter((p) => !p.me && p.score > me.score).length;
    res = `#${place}`;
    col = place === 1 ? 'rgb(255,204,0)' : '#fff';
  }
  const t = hud._bt;
  const dur = t ? fmtDur((t.done ? t.end : Date.now()) - t.start) : '–';
  const small = 'font-size:.72em;letter-spacing:.08em;color:rgba(191,213,255,.75);text-transform:uppercase';
  const html = `<span style="display:flex;flex-direction:column;gap:.15em;min-width:0"><span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.15em;overflow:hidden;text-overflow:ellipsis">${histEsc(name)}</span>`
    + `<span style="${small}">${histEsc(sub)}</span></span>`
    + `<span style="display:flex;flex-direction:column;align-items:center;gap:.1em"><span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.6em;line-height:1.1;letter-spacing:.06em;color:${col}">${res}</span>`
    + `${score ? `<span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.9em;line-height:1.1;font-variant-numeric:tabular-nums">${score}</span>` : ''}</span>`
    + `<span style="display:flex;flex-direction:column;align-items:flex-end;gap:.15em"><span style="${small}">Duration</span>`
    + `<span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.15em;font-variant-numeric:tabular-nums">${dur}</span></span>`;
  if (bar._html !== html) { bar._html = html; bar.innerHTML = html; }
  // in the panel's empty top (from its top edge to the column titles), with the table's side padding
  const r = table.getBoundingClientRect(), hr = thead.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(table).fontSize) || 16;
  const want = { left: `${Math.round(r.left + 1.2 * fs)}px`, width: `${Math.round(r.width - 2.4 * fs)}px`, top: `${Math.round(r.top + 0.8 * fs)}px`,
    height: `${Math.max(Math.round(2.6 * fs), Math.round(hr.top - r.top - 1.8 * fs))}px`, fontSize: `${fs}px` };
  for (const k in want) if (bar.style[k] !== want[k]) bar.style[k] = want[k];
  // (a part with something of the game over it, e.g. a friend's invitation box, goes unseen until it's gone: the strip
  // sits above the whole page, its duration stood on the invitation, 0.2.16, his find)
  const panel = table.closest('.BattleComponentStyle-canvasContainer > div') || table;
  for (const part of bar.children) {
    const pr = part.getBoundingClientRect();
    const pts = [[0.5, 0.5], [0.05, 0.1], [0.95, 0.1], [0.05, 0.9], [0.95, 0.9]];
    const hid = !!pr.width && pts.some(([x, y]) => !freeAt(panel, { left: pr.left + pr.width * x, top: pr.top + pr.height * y, width: 0, height: 0 }));
    const v = hid ? 'hidden' : '';
    if (part.style.visibility !== v) part.style.visibility = v;
  }
}
/*
 * Many players: the results panel scrolls (mouse wheel), its own bar hidden; the client's slim bar runs right
 * next to the panel, outside it, only when there's something to scroll. Its handle can be dragged, a click on
 * the track jumps there.
 */
/*
 * The column titles stay in place while the rows scroll (0.2.18, his find: the whole panel scrolled, so the rows slid
 * up over the titles and the strip): the titles moved down by the scrolled amount, and each row cut off where it goes
 * above the titles' bottom edge (hidden when it's all above). Cut, not covered: the panel is see-through, a cover would
 * show as a darker band.
 */
function endHeadPin(box) {
  const thead = box && box.querySelector('thead');
  if (!thead) return;
  const y = Math.round(box.scrollTop);
  const tf = y ? `translateY(${y}px)` : '';
  if (thead.style.transform !== tf) { thead.style.transform = tf; thead.style.position = y ? 'relative' : ''; thead.style.zIndex = y ? '2' : ''; }
  const hb = thead.getBoundingClientRect().bottom;
  for (const tr of box.querySelectorAll('tbody > tr')) {
    const r = tr.getBoundingClientRect();
    const cut = y && r.top < hb ? Math.min(r.height, Math.ceil(hb - r.top)) : 0;
    const vis = cut >= r.height ? 'hidden' : '';
    if (tr.style.visibility !== vis) tr.style.visibility = vis;
    const cp = cut && cut < r.height ? `inset(${cut}px 0 0 0)` : '';
    for (const td of tr.children) if (td.style.clipPath !== cp) td.style.clipPath = cp;
  }
}
function endScroll(box) {
  try { endHeadPin(box); } catch (e) { hud.warn('end screen titles', e); }
  let bar = document.querySelector('[data-tk-endscroll]');
  const need = box && box.scrollHeight > box.clientHeight + 2;
  if (!need) { if (bar) bar.remove(); return; }
  if (!bar) {
    bar = document.createElement('div');
    bar.setAttribute('data-tk-endscroll', '');
    bar.style.cssText = 'position:fixed;z-index:2147480000;width:6px;border-radius:3px;background:rgba(3,14,22,.8);box-shadow:0 .4em 1.2em rgba(0,0,0,.4);cursor:pointer';
    const th = document.createElement('div');
    th.style.cssText = 'position:absolute;left:0;right:0;border-radius:3px;background:rgba(255,255,255,.35);transition:background .12s';
    th.addEventListener('mouseenter', () => { th.style.background = 'rgba(255,255,255,.6)'; });
    th.addEventListener('mouseleave', () => { if (!bar._drag) th.style.background = 'rgba(255,255,255,.35)'; });
    bar.append(th);
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click']) bar.addEventListener(t, (e) => e.stopPropagation());
    // (drag the handle; a click on the track: the handle's middle there)
    bar.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const b = bar._box;
      if (!b) return;
      const r = bar.getBoundingClientRect(), tr = th.getBoundingClientRect();
      const range = r.height - tr.height;
      const span = b.scrollHeight - b.clientHeight;
      let grab = e.clientY - tr.top;
      if (e.target !== th) { grab = tr.height / 2; b.scrollTop = Math.max(0, Math.min(span, ((e.clientY - r.top - grab) / range) * span)); }
      bar._drag = true;
      const move = (ev) => { b.scrollTop = Math.max(0, Math.min(span, ((ev.clientY - r.top - grab) / range) * span)); endScroll(b); };
      const up = () => { bar._drag = false; th.style.background = 'rgba(255,255,255,.35)'; window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); };
      window.addEventListener('pointermove', move, true);
      window.addEventListener('pointerup', up, true);
    });
    document.body.append(bar);
  }
  bar._box = box;
  // (follows the panel's own scrolling, the wheel, right away)
  if (!box.__tkScrollHook) { box.__tkScrollHook = true; box.addEventListener('scroll', () => { try { endScroll(box); } catch (e) { /* next tick */ } }); }
  const r = box.getBoundingClientRect();
  const th = bar.firstChild;
  const thH = Math.max(24, r.height * (box.clientHeight / box.scrollHeight));
  const thTop = (r.height - thH) * (box.scrollTop / Math.max(1, box.scrollHeight - box.clientHeight));
  const want = { left: `${Math.round(r.right + 8)}px`, top: `${Math.round(r.top)}px`, height: `${Math.round(r.height)}px` };
  for (const k in want) if (bar.style[k] !== want[k]) bar.style[k] = want[k];
  th.style.height = `${Math.round(thH)}px`;
  th.style.top = `${Math.round(thTop)}px`;
}
/** The end of a round's results table (the game's BattleResultStyle / BattleResultHeaderComponentStyle ...) on screen? */
function battleResultsUp() {
  for (const x of document.querySelectorAll('[class*="BattleResultStyle-"], [class*="BattleResultHeaderComponentStyle-"], [class*="BattleResultNavigationComponentStyle-"]')) {
    const r = x.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && getComputedStyle(x).visibility !== 'hidden') return true;
  }
  return false;
}
setInterval(() => { try { battleTimer(); } catch (e) { hud.warn('battle timer', e); } }, 250);
setInterval(() => { try { chatBtnMeasure(); } catch (e) { /* next tick */ } }, 500);

/*
 * The chat log button (the red one at the chat input's right end) only exists while the chat input is open: in the HUD
 * editor (chat closed) it was "not on screen" and could never be picked (0.2.14). Each time it shows, its place inside
 * the chat box is kept (localStorage tk-chatbtn: its centre from the chat box's bottom left and its size, with the
 * layouts it had then); the editor draws its frame from that while the button itself is gone.
 */
const CHATBTN_KEEP = 'tk-chatbtn';
const CHATIN_KEEP = 'tk-chatin';
const CHAT_INPUT = '[class*="BattleChatComponentStyle-inputContainer"]';
function chatBtnMeasure() {
  chatInMeasure();
  const def = byId.chatLogBtn, chat = byId.chat;
  if (!def || !chat || prof().hidden.chatLogBtn) return;
  const node = document.querySelector(def.sel), root = node && document.querySelector(chat.sel);
  if (!node || !root) return;
  const b = node.getBoundingClientRect(), r = root.getBoundingClientRect();
  if (b.width < 2 || b.height < 2 || r.width < 2) return;
  const own = htmlLayout('chatLogBtn') || {}, ps = parentScale(def);
  const rec = { x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.bottom, w: b.width, h: b.height,
    dx: own.dx || 0, dy: own.dy || 0, s: own.s || 1, ps };
  const old = hud._chatBtn;
  if (old && ['x', 'y', 'w', 'h', 'dx', 'dy', 's', 'ps'].every((k) => Math.abs(old[k] - rec[k]) < 0.5)) return;
  hud._chatBtn = rec;
  try { localStorage.setItem(CHATBTN_KEEP, JSON.stringify(rec)); } catch (e) { /* kept for this page only */ }
}
/*
 * The chat box's frame in the editor (0.2.14): the chat element is wider than what shows (it holds the red button's
 * room too), so the frame is the input field: live while the chat is open, else its kept place (localStorage
 * tk-chatin: from the chat element's bottom left, with the chat's scale then). Never seen: the whole element, as before.
 */
function chatInMeasure() {
  const root = byId.chat && document.querySelector(byId.chat.sel);
  const inp = root && root.querySelector(CHAT_INPUT);
  if (!inp) return;
  const b = inp.getBoundingClientRect(), r = root.getBoundingClientRect();
  if (b.width < 2 || b.height < 2 || r.width < 2) return;
  const s = (htmlLayout('chat') || {}).s || 1;
  const rec = { x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.bottom, w: b.width, h: b.height, s };
  const old = hud._chatIn;
  if (old && ['x', 'y', 'w', 'h', 's'].every((k) => Math.abs(old[k] - rec[k]) < 0.5)) return;
  hud._chatIn = rec;
  try { localStorage.setItem(CHATIN_KEEP, JSON.stringify(rec)); } catch (e) { /* kept for this page only */ }
}
function chatInRect(root) {
  const inp = root.querySelector(CHAT_INPUT);
  if (inp) {
    const b = inp.getBoundingClientRect();
    if (b.width >= 2 && b.height >= 2) return { left: b.left, top: b.top, width: b.width, height: b.height };
  }
  let rec = hud._chatIn;
  if (!rec) { try { rec = hud._chatIn = JSON.parse(localStorage.getItem(CHATIN_KEEP) || 'null'); } catch (e) { rec = null; } }
  if (!rec) return null;
  const r = root.getBoundingClientRect();
  if (r.width < 2) return null;
  const k = ((htmlLayout('chat') || {}).s || 1) / (rec.s || 1);
  const w = rec.w * k, h = rec.h * k;
  return { left: r.left + rec.x * k - w / 2, top: r.bottom + rec.y * k - h / 2, width: w, height: h };
}
/** Where the chat log button would be (editor, chat closed), or null if it was never seen. */
function chatBtnGhost() {
  let rec = hud._chatBtn;
  if (!rec) { try { rec = hud._chatBtn = JSON.parse(localStorage.getItem(CHATBTN_KEEP) || 'null'); } catch (e) { rec = null; } }
  const root = rec && document.querySelector(byId.chat.sel);
  if (!root) return null;
  const r = root.getBoundingClientRect();
  if (r.width < 2) return null;
  const own = htmlLayout('chatLogBtn') || {}, ps = parentScale(byId.chatLogBtn), k = ps / (rec.ps || 1);
  // (its own shift is in the chat box's scaled space, its own scale around its centre)
  const cx = (rec.x - rec.dx * rec.ps) * k + (own.dx || 0) * ps;
  const cy = (rec.y - rec.dy * rec.ps) * k + (own.dy || 0) * ps;
  const f = ((own.s || 1) / (rec.s || 1)) * k, w = rec.w * f, h = rec.h * f;
  return { left: r.left + cx - w / 2, top: r.bottom + cy - h / 2, width: w, height: h };
}
// (the Tab statistics open and close with the Tab key: the timer follows right away, not with the next
// quarter-second tick: checked over the next frames after each press / release)
for (const type of ['keydown', 'keyup']) {
  window.addEventListener(type, (e) => {
    if (e.code !== 'Tab' || settings.battleTimer === false || !hud._bt) return;
    const run = () => { try { battleTimer(); } catch (err) { /* next tick */ } };
    requestAnimationFrame(() => { run(); requestAnimationFrame(run); });
    setTimeout(run, 60);
  }, true);
}

/*
 * The client's own keys as rows in the game's Controls settings (group "Tanki Tweaks"): copies of the
 * game's last row, one key each. The menu (settings.menuKeys[0], default F8) and the Spotify panel
 * (settings.spotifyKey, default F9; greyed out while the panel is switched off in F8, Extras).
 */
// (a key setting of its own: its default until set, null = no key)
function ownKey(name, def) { return settings[name] === undefined ? def : settings[name]; }
// (was Alt+C up to 0.1.201)
var PRESETS_KEY = { code: 'KeyC', alt: true }; // (Shift+C 0.1.202-0.1.211: Shift+click joins a battle in the list)
// The Spotify keys' earlier defaults: Shift+F10 / F11 / F12 (0.1.195-0.1.210) set off the game's alteration (its Shift),
// Alt+F10 / F11 / F12 (0.1.211-0.2.4) clash with recording tools (Nvidia ShadowPlay saves a clip on Alt+F10). Still on
// either, they become Ctrl+F10 / F11 / F12 (0.2.5; the game uses Ctrl for nothing there). Keys someone chose stay.
(() => {
  let moved = false;
  for (const [name, code] of [['spotifyPrevKey', 'F10'], ['spotifyToggleKey', 'F11'], ['spotifyNextKey', 'F12']]) {
    if (sameKeys([settings[name]], [{ code, shift: true }]) || sameKeys([settings[name]], [{ code, alt: true }])) { settings[name] = { code, ctrl: true }; moved = true; }
  }
  // (and the presets' Shift+C of 0.1.202-0.1.211: Shift+click joins a battle in the battle list)
  if (sameKeys([settings.presetsKey], [{ code: 'KeyC', shift: true }])) { settings.presetsKey = { ...PRESETS_KEY }; moved = true; }
  if (moved) setTimeout(save, 0);
})();
const spotifyKeysOff = () => settings.spotify === false || settings.spotifyHotkeys === false;
const TWEAK_KEYS = [
  { id: 'hudMenu', label: 'Tanki Tweaks menu', tip: 'Opens the Goku’s Tanki Tweaks menu', def: { code: 'F8' },
    get: () => settings.menuKeys[0], off: () => false },
  { id: 'searchKey', setting: 'searchKey', label: 'Search field', tip: 'Into the search / battle link field of the screen you’re on (main menu, battle list, garage, augments, presets)', def: { code: 'KeyF', ctrl: true },
    off: () => false },
  { id: 'presetsKey', setting: 'presetsKey', label: 'Battle presets', tip: 'Opens / closes your battle presets (in the battle list, where its PRESETS button shows)', def: PRESETS_KEY,
    off: () => settings.battlePresetsOn === false },
  { id: 'hudWheelKey', setting: 'hudWheelKey', label: 'HUD wheel', tip: 'Tapped: the next HUD of your wheel. Held: a wheel to pick one with the mouse (add HUDs in F8 › Battle HUD, wheel icon in the preset list)', def: HUD_WHEEL_KEY,
    off: () => false },
  { id: 'hudHideKey', setting: 'hudHideKey', label: 'Hide / show HUD', tip: 'In a battle: every HUD part away, or back', def: HUD_HIDE_KEY,
    off: () => false },
  { id: 'friendsKey', setting: 'friendsKey', label: 'Friends list', tip: 'Main menu and battle list: opens your friends list', def: FRIENDS_KEY,
    off: () => false },
  { id: 'copyLinkKey', setting: 'copyLinkKey', label: 'Copy battle link', tip: 'Battle list: the selected battle’s Copy link', def: COPY_LINK_KEY,
    off: () => false },
  { id: 'accountsKey', setting: 'accountsKey', label: 'Account switcher', tip: 'Opens / closes the account switcher (its button in the top bar)', def: ACCOUNTS_KEY,
    off: () => settings.accounts === false },
  { id: 'spotifyKey', setting: 'spotifyKey', label: 'Spotify panel', tip: 'Opens the Spotify panel', def: { code: 'F9' },
    off: () => settings.spotify === false },
  { id: 'spotifyPrevKey', setting: 'spotifyPrevKey', label: 'Previous song', tip: 'Spotify: back to the previous song (Premium)', def: { code: 'F10', ctrl: true },
    off: spotifyKeysOff },
  { id: 'spotifyToggleKey', setting: 'spotifyToggleKey', label: 'Play / pause', tip: 'Spotify: play or pause (Premium)', def: { code: 'F11', ctrl: true },
    off: spotifyKeysOff },
  { id: 'spotifyNextKey', setting: 'spotifyNextKey', label: 'Next song', tip: 'Spotify: skip to the next song (Premium)', def: { code: 'F12', ctrl: true },
    off: spotifyKeysOff },
];
for (const d of TWEAK_KEYS) if (d.setting && !d.get) d.get = () => ownKey(d.setting, d.def);
let keyWait = null; // { id, cell } while a row waits for a key
function controlsTick() {
  try { controlsRow(); } catch (e) { hud.warn('controls row', e); }
  try { controlsGroups(); } catch (e) { hud.warn('controls groups', e); }
  setTimeout(controlsTick, 400);
}
function controlsRow() {
  const K = 'KeyboardSettingsComponentStyle-';
  const labels = [...document.querySelectorAll(`.${K}label`)].filter((l) => !l.closest('[data-tk-keyrow]'));
  if (!labels.length) return;
  const rowOf = (l) => { let r = l; while (r.parentElement && !r.querySelector(`.${K}keyInput`)) r = r.parentElement; return r; };
  const lastRow = rowOf(labels[labels.length - 1]);
  let after = lastRow;
  for (const def of TWEAK_KEYS) {
    let mine = document.querySelector(`[data-tk-keyrow="${def.id}"]`);
    if (mine && mine.parentElement === lastRow.parentElement) { paintKeyRow(mine); after = mine; continue; }
    if (mine) mine.remove();
    // a copy of the game's own row, without its handlers
    mine = lastRow.cloneNode(true);
    mine.setAttribute('data-tk-keyrow', def.id);
    const label = mine.querySelector(`.${K}label`);
    label.textContent = '';
    // (just the name: no tooltips or info icons, his choice 0.2.5)
    label.style.display = 'flex';
    label.style.alignItems = 'center';
    const nameEl = document.createElement('span');
    nameEl.textContent = def.label;
    nameEl.style.cssText = 'display:inline-block;white-space:nowrap';
    label.append(nameEl);
    for (const r of mine.querySelectorAll(`.${K}imageReset, .${K}defaultChange`)) r.remove();
    const cells = [...mine.querySelectorAll(`.${K}keyInput`)].slice(0, 3);
    cells.slice(1).forEach((cell) => { cell.style.visibility = 'hidden'; });
    const cell = cells[0];
    cell.removeAttribute('id');
    cell.style.cursor = 'pointer';
    cell.addEventListener('mousedown', (e) => { e.stopPropagation(); e.preventDefault(); });
    cell.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); if (!def.off()) waitForKey(def.id, cell); });
    cell.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); if (!def.off()) setTweakKey(def.id, null); });
    // the game's "reset to default" icon, taken from a row that shows one
    const icon = document.querySelector(`.${K}imageReset`);
    if (icon) {
      const holder = icon.closest(`.${K}defaultChange`) || icon;
      const reset = holder.cloneNode(true);
      reset.setAttribute('data-tk-keyreset', '');
      reset.style.cursor = 'pointer';
      
      reset.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); if (!def.off()) setTweakKey(def.id, { ...def.def }); });
      cell.parentElement.insertBefore(reset, cell);
    }
    after.after(mine);
    after = mine;
    paintKeyRow(mine);
  }
}
/*
 * The game's Controls list in groups. The game's rows are not moved (the game
 * keeps redrawing them): the list is laid out as a column, every row gets a
 * place by group, and small headings go in between. Rows are known by their
 * place in the game's own (fixed) order, so it works in every language; if the
 * game ever has a different number of rows, the English names are used.
 */
const CONTROL_GROUPS = [
  { title: 'Driving', ids: ['turnLeft', 'turnRight', 'forward', 'backward'] },
  { title: 'Turret & shooting', ids: ['turretLeft', 'turretRight', 'turretCenter', 'shoot'] },
  { title: 'Battle', ids: ['dropFlag', 'grenade', 'selfDestruct'] },
  { title: 'Camera', ids: ['cameraUp', 'cameraDown'] },
  { title: 'Interface', ids: ['statistics', 'garage', 'pause'] },
  { title: 'Tanki Tweaks', ids: TWEAK_KEYS.map((d) => d.id) },
];
// the game's order (after the overdrive & supplies block)
const CONTROL_ORDER = ['turretLeft', 'turretRight', 'turretCenter', 'turnLeft', 'turnRight', 'forward', 'backward', 'shoot',
  'garage', 'selfDestruct', 'statistics', 'cameraUp', 'cameraDown', 'dropFlag', 'grenade', 'pause'];
const CONTROL_NAMES = { 'rotate turret left': 'turretLeft', 'rotate turret right': 'turretRight', 'center turret': 'turretCenter',
  'turn tank left': 'turnLeft', 'turn tank right': 'turnRight', 'move tank forward': 'forward', 'move tank backwards': 'backward',
  shoot: 'shoot', 'quick garage': 'garage', 'self-destruction': 'selfDestruct', statistics: 'statistics', 'move camera up': 'cameraUp',
  'move camera down': 'cameraDown', 'drop flag': 'dropFlag', 'throw grenade': 'grenade', pause: 'pause' };
function controlsGroups() {
  const K = 'KeyboardSettingsComponentStyle-';
  const labels = [...document.querySelectorAll(`.${K}label`)];
  if (labels.length < 4) return;
  const rowOf = (l) => { let r = l; while (r.parentElement && !r.querySelector(`.${K}keyInput`)) r = r.parentElement; return r; };
  const rows = labels.map(rowOf);
  const list = rows[0].parentElement;
  if (!list || rows.some((r) => r.parentElement !== list)) return; // not one list: leave it alone
  const game = rows.filter((r) => !r.hasAttribute('data-tk-keyrow'));
  const byIndex = game.length === CONTROL_ORDER.length;
  const idOf = (r, i) => {
    if (byIndex) return CONTROL_ORDER[i];
    return CONTROL_NAMES[r.querySelector(`.${K}label`).textContent.trim().toLowerCase()] || null;
  };
  if (getComputedStyle(list).display !== 'flex') { list.style.display = 'flex'; list.style.flexDirection = 'column'; }
  const place = new Map();
  game.forEach((r, i) => place.set(r, idOf(r, i)));
  for (const r of rows) if (r.hasAttribute('data-tk-keyrow')) place.set(r, r.getAttribute('data-tk-keyrow') || 'hudMenu');
  const groupOf = (id) => CONTROL_GROUPS.findIndex((g) => g.ids.includes(id));
  // everything in the list: rows by group, the rest (supplies block, reset button) before / after
  const kids = [...list.children].filter((c) => !c.hasAttribute('data-tk-ctlhead'));
  const firstRow = kids.findIndex((c) => place.has(c));
  kids.forEach((c, i) => {
    let order;
    if (place.has(c)) {
      const g = groupOf(place.get(c));
      order = g < 0 ? 900 + i : 100 * (g + 1) + CONTROL_GROUPS[g].ids.indexOf(place.get(c)) + 1;
    } else order = i < firstRow ? i - 1000 : 10000 + i;
    if (c.style.order !== String(order)) c.style.order = String(order);
  });
  // headings
  CONTROL_GROUPS.forEach((g, i) => {
    let head = list.querySelector(`:scope > [data-tk-ctlhead="${i}"]`);
    const used = [...place.values()].some((id) => g.ids.includes(id));
    if (!used) { if (head) head.remove(); return; }
    if (!head) {
      head = document.createElement('div');
      head.setAttribute('data-tk-ctlhead', String(i));
      head.textContent = g.title;
      head.style.cssText = 'font-weight:700;font-size:12px;letter-spacing:.09em;text-transform:uppercase;color:#8fa6bd;'
        + 'padding:18px 0 6px;margin-bottom:4px;border-bottom:1px solid rgba(255,255,255,.08);';
      list.append(head);
    }
    if (head.textContent !== g.title) head.textContent = g.title;
    head.style.order = String(100 * (i + 1));
  });
  if (!list.querySelector(':scope > [data-tk-ctlhead="other"]') && [...place.values()].some((id) => groupOf(id) < 0)) {
    const head = document.createElement('div');
    head.setAttribute('data-tk-ctlhead', 'other');
    head.textContent = 'Other';
    head.style.cssText = 'font-weight:700;font-size:12px;letter-spacing:.09em;text-transform:uppercase;color:#8fa6bd;padding:18px 0 6px;margin-bottom:4px;border-bottom:1px solid rgba(255,255,255,.08);order:899';
    list.append(head);
  }
}

function paintKeyRow(row) {
  const K = 'KeyboardSettingsComponentStyle-';
  const def = TWEAK_KEYS.find((d) => d.id === row.getAttribute('data-tk-keyrow')) || TWEAK_KEYS[0];
  const cell = row.querySelector(`.${K}keyInput`);
  if (!cell) return;
  // keys the game itself uses (other rows), to warn about doubles
  const used = new Map();
  for (const c of document.querySelectorAll(`.${K}keyInput`)) {
    if (c.closest('[data-tk-keyrow]')) continue;
    // ("CTRL Backslash" there, "Ctrl+Backslash" here: compared without spaces and +)
    const t = c.textContent.trim().toUpperCase().replace(/[\s+]+/g, '');
    if (!t) continue;
    let r = c; while (r.parentElement && !r.querySelector(`.${K}label`)) r = r.parentElement;
    const l = r.querySelector(`.${K}label`);
    used.set(t, l ? l.textContent.trim() : 'another key');
  }
  const off = def.off();
  const waiting = keyWait && keyWait.id === def.id;
  const k = def.get();
  const text = waiting ? '…' : keyText(k);
  const clash = !waiting && !off && k && used.get(text.toUpperCase().replace(/[\s+]+/g, ''));
  setCellText(cell, text);
  cell.style.outline = waiting ? '2px solid #ffcc33' : clash ? '2px solid #ff6b6b' : '';
  cell.style.outlineOffset = '-2px';
  cell.style.cursor = off ? 'default' : 'pointer';
  // switched off: no hover highlight, no clicks (the game's hover style can't reach it)
  const pe = off ? 'none' : '';
  if (cell.style.pointerEvents !== pe) cell.style.pointerEvents = pe;
  cell.removeAttribute('title');
  const op = off ? '0.4' : '';
  if (row.style.opacity !== op) row.style.opacity = op;
  const reset = row.querySelector('[data-tk-keyreset]');
  if (reset) reset.style.visibility = off || sameKeys([k], [def.def]) ? 'hidden' : 'visible';
}
/** Put text into a copied key cell, keeping its inner layout (the deepest element holding text). */
function setCellText(cell, text) {
  let el = cell;
  while (el.children.length === 1) el = el.children[0];
  if (el.children.length) {
    const leaf = [...el.querySelectorAll('*')].reverse().find((x) => !x.children.length && x.textContent.trim());
    if (leaf) { leaf.textContent = text; return; }
  }
  el.textContent = text;
}
/** A client key: set (the other client key with the same key loses it), told to main.js at once. */
function setTweakKey(id, key) {
  // (the same key on another client row: taken off there)
  if (key) {
    for (const d of TWEAK_KEYS) {
      if (d.id === id || !sameKeys([d.get()], [key])) continue;
      if (d.id === 'hudMenu') settings.menuKeys = [null, null, null]; else settings[d.setting] = null;
    }
  }
  if (id === 'hudMenu') settings.menuKeys = [key, null, null];
  else { const d = TWEAK_KEYS.find((x) => x.id === id); if (d) settings[d.setting] = key; }
  ipcRenderer.send('tk:menu-keys', settings.menuKeys);
  ipcRenderer.send('tk:spotify-key', settings.spotifyKey || null);
  save();
  document.querySelectorAll('[data-tk-keyrow]').forEach(paintKeyRow);
  if (panel) { const kbd = panel.querySelector('.head kbd'); if (kbd) kbd.textContent = menuKeyText(); }
}
function waitForKey(id, cell) {
  if (keyWait) keyWait.done();
  const onKey = (e) => {
    if (/^(Shift|Control|Alt|Meta)(Left|Right)$/.test(e.code)) return; // wait for the actual key
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code === 'Escape') done();
    else if (e.code === 'Backspace' || e.code === 'Delete') { done(); setTweakKey(id, null); }
    else { done(); setTweakKey(id, { code: e.code, ...(e.ctrlKey && { ctrl: true }), ...(e.altKey && { alt: true }), ...(e.shiftKey && { shift: true }) }); }
  };
  const swallow = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  const away = (e) => { if (!cell.contains(e.target)) done(); };
  const done = () => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', swallow, true);
    window.removeEventListener('mousedown', away, true);
    keyWait = null;
    ipcRenderer.send('tk:keys-listening', false);
    document.querySelectorAll('[data-tk-keyrow]').forEach(paintKeyRow);
  };
  keyWait = { id, cell, done };
  ipcRenderer.send('tk:keys-listening', true);
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', swallow, true);
  setTimeout(() => window.addEventListener('mousedown', away, true), 0);
  paintKeyRow(cell.closest('[data-tk-keyrow]'));
}

/** A string literal for XPath (handles quotes in translated labels). */
function xpathString(s) {
  if (!s.includes('"')) return `"${s}"`;
  if (!s.includes("'")) return `'${s}'`;
  return 'concat(' + s.split('"').map((p) => `"${p}"`).join(`, '"', `) + ')';
}

function statusLine() {
  if (!patchReport.length) {
    return h('div', { class: 'status warn' },
      'Game script not patched on this load, so radar and supplies can\'t be changed. Press F5; if this stays, ' +
      'send hud-log.txt from %APPDATA%\\Goku\'s Tanki Tweaks.');
  }
  const failed = patchReport.filter((p) => !p.ok);
  if (!failed.length) return h('div', { class: 'status' }, `All patches active (${patchReport.length}/${patchReport.length})`);
  return h('div', { class: 'status warn' },
    'A game update changed some code. Not working right now: ' + failed.map((p) => p.label).join(', '));
}

// ----------------------------------------------------------------- updates
/*
 * Updates of the client itself (main.js / updater.js does the work; 0.2.3): the F8 home page's last line (version,
 * Check for updates / Update / Restart now) and a notice in the lobby when a new version is there (not in a battle;
 * Update / Later / Skip this version). The state comes from main.js (tk:update).
 */
const RELEASES = 'https://github.com/vamosalaplaya17/GokusTankiTweaks/releases';
let upd = (() => { try { return ipcRenderer.sendSync('tk:update-state'); } catch (e) { return null; } })() || { status: 'idle' };
let updLineEl = null;
const updLater = new Set(); // (versions you said "Later" to: not shown again until the next start)
const UPD_PAUSED = 'Updates aren’t public right now. The client keeps checking and offers the next version once they are.';
function updateLine() {
  const s = upd, v = `Version ${VERSION}`;
  const btn = (label, fn, disabled = false) => {
    const b = h('button', {}, label);
    b.disabled = disabled;
    b.addEventListener('click', (e) => { e.preventDefault(); fn(); });
    return b;
  };
  const check = () => ipcRenderer.invoke('tk:update-check').catch(() => {});
  let text, cls = '', button = null, bar = null, info = '';
  let infEl = null, infTimer = 0;
  // (the i's text shown as on hover, for 4 s or until the pointer leaves the button that asked)
  const infShow = () => {
    if (!infEl) return;
    clearTimeout(infTimer);
    infEl.classList.add('show');
    infTimer = setTimeout(() => infEl.classList.remove('show'), 4000);
  };
  switch (s.status) {
    case 'source': text = v; break; // (run from the source code: no updates here; his choice, no explanation)
    // (the releases not public right now (private repository, no login that sees them): sounds intended, the i says more; 0.2.17, his wording)
    case 'unavailable': text = `${v} · updates paused`; info = UPD_PAUSED;
      // (a real check again (0.2.19, his wish: greyed, nobody could look); it checks by itself every 10 minutes too)
      button = btn('Check for updates', check); break;
    case 'portable': text = v; button = btn('Open releases', () => window.open(RELEASES)); break;
    case 'checking': text = 'Checking for updates…'; button = btn('Check for updates', check, true);
      if (s.paused) info = UPD_PAUSED; break; // (the i stays while it checks again)
    case 'available': text = `Version ${s.version} available${s.skipped ? ' (skipped)' : ''} · you have ${VERSION}`; cls = 'new';
      button = btn('Update', () => { updFollow = true; ipcRenderer.invoke('tk:update-download').catch(() => {}); }); break;
    case 'downloading': text = `Downloading ${s.version}… ${Math.floor(s.percent || 0)}%${updNums(s).filter(Boolean).map((x) => ` · ${x.replace(/<\/?b>/g, '')}`).join('')}`; cls = 'new';
      bar = h('div', { class: 'bar' }, h('i', { style: `width:${Math.max(2, Math.min(100, s.percent || 0))}%` })); break;
    case 'ready': text = `Version ${s.version} is ready: it installs when you restart`; cls = 'new';
      button = btn('Restart now', () => ipcRenderer.invoke('tk:update-install').catch(() => {})); break;
    case 'error': text = `Can't check for updates: ${s.error || 'unknown error'}`; cls = 'warn'; button = btn('Try again', check); break;
    case 'none': text = `${v} · up to date`; button = btn('Check for updates', check); break;
    default: text = v; button = btn('Check for updates', check);
  }
  const t = h('span', { class: `ut ${cls}` }, text);
  if (info) {
    t.classList.add('hasinf');
    infEl = h('span', { class: 'inf', 'data-tip': info }, 'i');
    t.append(infEl);
    if (button) button.addEventListener('pointerleave', () => { clearTimeout(infTimer); infEl.classList.remove('show'); });
  }
  if (bar) t.append(bar);
  // (an update shown or downloaded: the arrow looks again, in case a newer one came out meanwhile; 0.2.10)
  const again = ['available', 'ready'].includes(s.status) ? updRefreshBtn(s) : null;
  updLineEl = h('div', { class: 'upd' }, t, ...(again ? [again] : []), ...(button ? [button] : []));
  return updLineEl;
}
/** The small refresh arrow (F8 line): checks again; spins while it does. */
function updRefreshBtn(s) {
  const b = document.createElement('button');
  b.className = `rf${s.rechecking ? ' spin' : ''}`;
  b.innerHTML = UPD_ICON.load;
  b.disabled = !!s.rechecking;
  b.addEventListener('click', (e) => { e.preventDefault(); ipcRenderer.invoke('tk:update-check').catch(() => {}); });
  return b;
}

/*
 * Feedback (0.2.5; main.js sends it to the Discord webhook): a page of the F8 menu (the wide button under the four
 * tiles). Bug or Idea, the text (1500), no name (his choice: anyone could type anyone's), a picture the player adds
 * (Ctrl+V of one they took, or a file dropped on the form; shown small with a remove button) and the client's details
 * (ticked, saying what goes along). The draft stays while the menu is closed or another page is open. Keys typed here
 * stay here (the game must not drive the tank while you write in a battle). One a minute: a countdown ring beside
 * Send; Send pressed meanwhile says so.
 */
const fbDraft = { kind: 'bug', text: '', details: true, image: null, bitmap: null }; // image: JPEG bytes; bitmap: for showing it
function fbWhere() {
  try {
    const nav = window.__tkNav, s = lobbyStore();
    if (accInBattle()) {
      const m = nav && nav.matchSnap && s ? nav.matchSnap(s) : null;
      return `in a battle${m && m.mode ? ` (${m.mode})` : ''}`;
    }
  } catch (e) { /* by the screen then */ }
  const seen = (sel) => { const el = document.querySelector(sel); return !!el && el.getClientRects().length > 0; };
  if (seen('.SettingsComponentStyle-scrollingMenu')) return 'settings';
  if (seen('.GarageCommonStyle-garageContainer')) return 'garage';
  if (seen('.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick')) return 'battle list';
  if (seen(`.${MS}playButtonContainer`)) return 'main menu';
  return 'other screen';
}
/**
 * A picture (any format the page can show) as a JPEG of at most 1600 px wide: { bytes, bitmap } or an error text.
 * The bitmap is for showing it: drawn on a canvas, since the game page's security rules block such pictures in <img>.
 */
async function fbPicture(blob) {
  if (!blob || !/^image\//.test(blob.type || '')) return 'Not a picture';
  if (blob.size > 25 * 1024 * 1024) return 'Picture too big';
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 1600 / bmp.width);
    const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const jpg = await c.convertToBlob({ type: 'image/jpeg', quality: 0.84 });
    if (jpg.size > 4 * 1024 * 1024) return 'Picture too big';
    return { bytes: new Uint8Array(await jpg.arrayBuffer()), bitmap: c.transferToImageBitmap() };
  } catch (e) {
    return 'Can\'t read that picture';
  }
}
/** The bitmap drawn into a new canvas of at most w x h (its proportions kept). */
function fbCanvas(bitmap, w, hgt) {
  const k = Math.min(w / bitmap.width, hgt / bitmap.height, 1);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bitmap.width * k));
  c.height = Math.max(1, Math.round(bitmap.height * k));
  c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
  return c;
}
/** The big view of the picture beside the menu (right of it, or left without room); closes on a click or Esc. */
function fbPreviewToggle(bitmap) {
  const old = root && root.querySelector('.fbprev');
  if (old || !bitmap || !panel) { fbPreviewClose(); return; }
  const pr = panel.getBoundingClientRect();
  const roomR = innerWidth - pr.right - 24, roomL = pr.left - 24;
  const w = Math.min(560, Math.max(roomR, roomL)), hgt = Math.min(innerHeight * 0.7, 420);
  if (w < 160) return;
  const c = fbCanvas(bitmap, w, hgt);
  const el = h('div', { class: 'fbprev' }, c);
  el.style.top = `${Math.round(Math.max(12, pr.top))}px`;
  el.style.left = `${Math.round(roomR >= roomL ? pr.right + 12 : pr.left - 12 - c.width - 12)}px`;
  el.addEventListener('click', (e) => { e.preventDefault(); fbPreviewClose(); });
  root.append(el);
  hud._fbPrevKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fbPreviewClose(); } };
  window.addEventListener('keydown', hud._fbPrevKey, true);
}
function fbPreviewClose() {
  const el = root && root.querySelector('.fbprev');
  if (el) el.remove();
  if (hud._fbPrevKey) { window.removeEventListener('keydown', hud._fbPrevKey, true); hud._fbPrevKey = null; }
}
function feedbackForm() {
  const d = fbDraft;
  fbPreviewClose();
  const stopKeys = (el) => { for (const t of ['keydown', 'keyup', 'keypress']) el.addEventListener(t, (e) => e.stopPropagation()); return el; };
  const kinds = h('div', { class: 'kinds' });
  const area = stopKeys(h('textarea', { maxlength: '1500', spellcheck: 'true' }));
  const setKind = (k) => {
    d.kind = k;
    for (const b of kinds.children) b.classList.toggle('on', b.dataset.k === k);
    area.placeholder = k === 'idea' ? 'What would you like to see?' : 'What happened? What did you do just before?';
  };
  for (const [k, label] of [['bug', 'Bug'], ['idea', 'Idea']]) {
    const b = h('button', {}, label);
    b.dataset.k = k;
    b.addEventListener('click', (e) => { e.preventDefault(); setKind(k); });
    kinds.append(b);
  }
  area.value = d.text;
  const count = h('div', { class: 'count' }, `${d.text.length} / 1500`);
  area.addEventListener('input', () => { d.text = area.value; count.textContent = `${area.value.length} / 1500`; });
  const tick = (key, label, small) => {
    const box = h('input', { type: 'checkbox' });
    box.checked = !!d[key];
    box.addEventListener('change', () => { d[key] = box.checked; });
    return h('label', { class: 'tick' }, box, h('span', {}, label, small ? h('small', {}, small) : ''));
  };
  const send = h('button', { class: 'send' }, 'Send');
  // messages: a small bubble over Send, gone after a moment or on a click (0.2.5, his wish: was a line beside Send)
  const tip = h('div', { class: 'fbtip' });
  let tipTimer = 0;
  const say = (text, cls = '') => {
    clearTimeout(tipTimer);
    tip.textContent = text;
    tip.className = `fbtip ${cls}`;
    if (!text) return;
    requestAnimationFrame(() => tip.classList.add('on'));
    if (cls !== 'busy') tipTimer = setTimeout(() => tip.classList.remove('on'), 2600);
  };
  tip.addEventListener('click', (e) => { e.preventDefault(); clearTimeout(tipTimer); tip.classList.remove('on'); });
  // the picture: the box is clicked first (then Ctrl+V goes to it), or a file is dropped on the form
  const drop = h('div', { class: 'drop', tabindex: '0' });
  const showPic = () => {
    drop.textContent = '';
    if (!d.image) { drop.append(h('span', { class: 'drophint' })); return; }
    const thumb = fbCanvas(d.bitmap, 140, 70);
    thumb.className = 'thumb';
    const rm = h('button', { class: 'rm' }, 'Remove');
    rm.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fbPreviewClose(); d.image = null; d.bitmap = null; showPic(); });
    const big = h('button', { class: 'rm exp' });
    big.append(svg('<path d="M14 4h6v6M20 4l-8 8M10 20H4v-6M4 20l8-8"/>'));
    big.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fbPreviewToggle(d.bitmap); });
    drop.append(thumb, rm, big);
  };
  const hintText = () => { const s = drop.querySelector('.drophint'); if (s) s.textContent = drop.matches(':focus') ? 'Now press Ctrl+V' : 'Picture: click here, then Ctrl+V, or drop a file'; };
  drop.addEventListener('focus', hintText);
  drop.addEventListener('blur', hintText);
  stopKeys(drop);
  const takePic = async (blob) => {
    const r = await fbPicture(blob);
    if (typeof r === 'string') { say(r, 'warn'); return; }
    fbPreviewClose();
    d.image = r.bytes; d.bitmap = r.bitmap;
    showPic();
  };
  showPic();
  hintText();
  // one a minute: a ring like the flag return timer's runs down beside Send; Send pressed meanwhile says so (0.2.5)
  const ring = h('span', { class: 'wait' });
  ring.innerHTML = '<svg viewBox="0 0 20 20"><circle class="trk" cx="10" cy="10" r="8"/><circle class="arc" cx="10" cy="10" r="8" pathLength="100"/></svg><b></b>';
  let waitTimer = 0, waitEnd = 0, dayDone = false;
  const waiting = () => dayDone || Date.now() < waitEnd;
  const waitFor = (secs) => {
    clearInterval(waitTimer);
    if (secs < 0) { dayDone = true; send.classList.add('waiting'); ring.style.display = 'none'; return; }
    waitEnd = Date.now() + secs * 1000;
    const tick = () => {
      const left = Math.max(0, (waitEnd - Date.now()) / 1000);
      if (!ring.isConnected || left <= 0) { clearInterval(waitTimer); ring.style.display = 'none'; send.classList.remove('waiting'); return; }
      ring.style.display = '';
      send.classList.add('waiting');
      ring.querySelector('b').textContent = String(Math.ceil(left));
      ring.querySelector('.arc').setAttribute('stroke-dashoffset', String(100 - (100 * left) / 60));
    };
    tick();
    waitTimer = setInterval(tick, 250);
  };
  ring.style.display = 'none';
  ipcRenderer.invoke('tk:feedback-ready').then((r) => {
    if (!r || !r.ready) { send.disabled = true; say('Not set up in this version', 'warn'); return; }
    waitFor(r.wait || 0);
  }).catch(() => {});
  let busy = false;
  send.addEventListener('click', async (e) => {
    e.preventDefault();
    if (busy) return;
    if (waiting()) { say(dayDone ? '20 sent today: more tomorrow' : 'Wait for the timer to send again', 'warn'); return; }
    if (d.text.trim().length < 3) { say('Write a few words first', 'warn'); area.focus(); return; }
    busy = true;
    send.disabled = true;
    say('Sending…', 'busy');
    try {
      const details = d.details ? { where: fbWhere(), window: `${innerWidth}x${innerHeight}`, screen: `${screen.width}x${screen.height}`, scale: window.devicePixelRatio } : null;
      const r = await ipcRenderer.invoke('tk:feedback-send', { kind: d.kind, text: d.text, image: d.image, details });
      if (r && r.ok) {
        d.text = ''; area.value = ''; count.textContent = '0 / 1500';
        fbPreviewClose(); d.image = null; d.bitmap = null; showPic();
        say('Sent. Thank you!', 'ok');
        waitFor(60);
      } else {
        say((r && r.error) || 'Not sent', 'warn');
        if (r && r.wait) waitFor(r.wait);
      }
    } catch (err) {
      say('Not sent', 'warn');
    }
    busy = false;
    send.disabled = false;
  });
  setKind(d.kind);
  const form = h('div', { class: 'fb' }, kinds, area, count, drop,
    tick('details', 'Add client details', 'Version, patch status, Windows version, screen size and which screen you were on. Never your account.'),
    h('div', { class: 'sendrow' }, send, ring, tip),
    h('div', { class: 'count' }, 'Sent anonymously, with a random number of this install.'));
  // Ctrl+V into the picture box once it's selected (clicked); elsewhere Ctrl+V pastes as usual. Listened to on the
  // window (a box that can't be typed in gets no paste of its own); gone once the form is gone.
  const onPaste = (e) => {
    if (!form.isConnected) { window.removeEventListener('paste', onPaste, true); return; }
    if (root.activeElement !== drop) return;
    const item = [...((e.clipboardData && e.clipboardData.items) || [])].find((x) => x.kind === 'file' && /^image\//.test(x.type));
    e.preventDefault();
    e.stopPropagation();
    if (item) takePic(item.getAsFile()); else say('No picture copied', 'warn');
  };
  window.addEventListener('paste', onPaste, true);
  // a picture file dragged onto the form
  form.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); });
  form.addEventListener('dragleave', (e) => { if (!form.contains(e.relatedTarget)) drop.classList.remove('over'); });
  form.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation();
    drop.classList.remove('over');
    const file = [...((e.dataTransfer && e.dataTransfer.files) || [])].find((x) => /^image\//.test(x.type));
    if (file) takePic(file); else say('Not a picture', 'warn');
  });
  return form;
}
// (a file dropped anywhere else on the game would make the window open it and leave the game: never)
window.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
window.addEventListener('drop', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });

/* The notice in the lobby: a new version (unless skipped or "Later" this start; a check you asked for in F8 shows it
   anyway), then its download and "Restart now". Never over a battle: it waits for the lobby. */
const UPD_CSS = `
[data-tk-update] { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; width: 320px; box-sizing: border-box; padding: 14px 14px 12px;
  border-radius: 12px; overflow: hidden; color: #fff; font: 13px RubikRegular, system-ui, sans-serif;
  background: linear-gradient(160deg, rgba(14,36,50,.97), rgba(6,18,27,.97)); border: 1px solid rgba(255,255,255,.1);
  box-shadow: 0 14px 40px rgba(0,0,0,.6), 0 0 0 1px rgba(0,0,0,.3);
  opacity: 0; transform: translateX(24px); transition: opacity .22s ease, transform .22s ease; }
[data-tk-update].in { opacity: 1; transform: none; }
[data-tk-update]::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 2px; background: linear-gradient(90deg, #76ff33, #2ea8ff); }
[data-tk-update].warn::before { background: #ffb020; }
[data-tk-update] .row { display: flex; gap: 12px; align-items: flex-start; }
[data-tk-update] .ic { flex: none; width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center;
  background: rgba(118,255,51,.14); color: #76ff33; box-shadow: inset 0 0 0 1px rgba(118,255,51,.35); }
[data-tk-update].warn .ic { background: rgba(255,176,32,.14); color: #ffb020; box-shadow: inset 0 0 0 1px rgba(255,176,32,.35); }
[data-tk-update] .ic svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2.3; stroke-linecap: round; stroke-linejoin: round; }
[data-tk-update] .ic.spin svg { animation: tkUpdSpin 1s linear infinite; }
@keyframes tkUpdSpin { to { transform: rotate(360deg); } }
[data-tk-update] .tx { flex: 1; min-width: 0; padding-top: 1px; }
[data-tk-update] .t { font-weight: 700; font-size: 14px; }
[data-tk-update] .s { margin-top: 3px; color: rgba(191,213,255,.78); font-size: 12px; line-height: 1.4; }
[data-tk-update] .s b { color: #fff; font-weight: 600; }
[data-tk-update] .s a { color: #76ff33; cursor: pointer; text-decoration: none; }
[data-tk-update] .s a:hover { text-decoration: underline; }
[data-tk-update] .x { flex: none; margin: -4px -4px 0 0; width: 24px; height: 24px; border: 0; border-radius: 6px; background: transparent;
  color: rgba(255,255,255,.45); font-size: 16px; line-height: 1; cursor: pointer; }
[data-tk-update] .x:hover { color: #fff; background: rgba(255,255,255,.08); }
[data-tk-update] .rf { flex: none; margin: -4px 0 0 0; width: 24px; height: 24px; padding: 4px; border: 0; border-radius: 6px; background: transparent;
  color: rgba(255,255,255,.45); cursor: pointer; display: grid; place-items: center; }
[data-tk-update] .rf:hover { color: #fff; background: rgba(255,255,255,.08); }
[data-tk-update] .rf:disabled { cursor: default; color: rgba(255,255,255,.75); background: transparent; }
[data-tk-update] .rf svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
[data-tk-update] .rf.spin svg { animation: tkUpdSpin 1s linear infinite; }
[data-tk-update] .rf + .x { margin-left: -8px; }
[data-tk-update] .b { display: flex; gap: 8px; margin-top: 13px; }
[data-tk-update] .b button { flex: 1; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; padding: 8px 10px; border-radius: 8px; color: #fff;
  background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.16); transition: background .12s, border-color .12s; }
[data-tk-update] .b button:hover { background: rgba(255,255,255,.12); border-color: rgba(255,255,255,.3); }
[data-tk-update] .b button.main { flex: 1.6; color: #08160a; background: #76ff33; border-color: #76ff33; }
[data-tk-update] .b button.main:hover { background: #8dff55; }
[data-tk-update] .skip { display: block; margin: 9px auto 0; padding: 0; border: 0; background: none; font: inherit; font-size: 11px;
  color: rgba(191,213,255,.55); cursor: pointer; }
[data-tk-update] .skip:hover { color: #fff; text-decoration: underline; }
[data-tk-update] .bar { position: relative; height: 6px; border-radius: 3px; background: rgba(255,255,255,.1); margin-top: 12px; overflow: hidden; }
[data-tk-update] .nums { display: flex; justify-content: space-between; margin-top: 6px; font-size: 11.5px; color: rgba(191,213,255,.78); font-variant-numeric: tabular-nums; }
[data-tk-update] .nums b { color: #fff; font-weight: 600; }
[data-tk-update] .bar i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 3px; background: linear-gradient(90deg, #76ff33, #2ea8ff); transition: width .3s; }`;
// (the notice's icons: download, spinning arrows while it loads, a tick when ready, ! on an error)
const UPD_ICON = {
  get: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/></svg>',
  load: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.35-5.65"/><path d="M20 4v4.5h-4.5"/></svg>',
  done: '<svg viewBox="0 0 24 24"><path d="M5 12.5 10 17.5 19.5 7"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 7v6.5M12 17.2v.3"/></svg>',
};
let updFollow = false; // (you clicked Update: the notice follows the download to "Restart now")
/** The download in numbers: [<b>34.2</b> of 96.4 MB, 5.3 MB/s] ('' each while not known yet). */
function updNums(s) {
  const mb = (b) => (b / 1048576).toFixed(1);
  return [s.total > 0 ? `<b>${mb(s.done || 0)}</b> of ${mb(s.total)} MB` : '', s.speed > 0 ? `${mb(s.speed)} MB/s` : ''];
}
/** The notice slides out the way it came, then goes. */
function updHide(el) {
  if (!el || el._going) return;
  el._going = true;
  el.classList.remove('in');
  setTimeout(() => el.remove(), 230);
}
function updateNotice() {
  const s = upd;
  let el = document.querySelector('[data-tk-update]:not([data-going])');
  if (el && el._going) el = null;
  // (only in the lobby once it's there: no battle running, and the lobby's top bar loaded; an update found during a battle
  // waits for that. The top bar also shows in a battle's settings, but then a battle is running. 0.2.5)
  const inLobby = !accInBattle() && !!accFullscreenCell();
  const wanted = inLobby && (
    (s.status === 'available' && (!s.skipped || s.manual) && !updLater.has(s.version))
    || (updFollow && ['downloading', 'ready', 'error'].includes(s.status)));
  if (!wanted) { if (el) updHide(el); return; }
  if (!document.getElementById('tk-update-css')) {
    const st = document.createElement('style'); st.id = 'tk-update-css'; st.textContent = UPD_CSS; document.head.append(st);
  }
  const key = `${s.status}|${s.version}|${s.status === 'downloading' ? `${Math.floor(s.percent || 0)},${updNums(s).join(',')}` : ''}|${s.status === 'error' ? s.error || '' : ''}|${!!s.rechecking}`;
  if (el && el._key === key) return;
  const fresh = !el;
  if (!el) {
    el = document.createElement('div');
    el.setAttribute('data-tk-update', '');
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel']) el.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(el);
  }
  // (the download's progress only moves its bar: the rest stays, so it doesn't flicker)
  if (s.status === 'downloading' && el._state === 'downloading') {
    el._key = key;
    const pct = Math.max(2, Math.min(100, s.percent || 0));
    el.querySelector('.bar i').style.width = `${pct}%`;
    el.querySelector('.pct').textContent = `${Math.floor(s.percent || 0)}%`;
    const [a, b] = updNums(s);
    el.querySelector('.nums').innerHTML = `<span>${a}</span><span>${b}</span>`;
    return;
  }
  el._key = key;
  el._state = s.status;
  const esc = histEsc;
  // (available / ready: a small arrow left of the × looks again for a newer version; it spins while it does. 0.2.10)
  const again = ['available', 'ready'].includes(s.status)
    ? `<button class="rf${s.rechecking ? ' spin' : ''}" data-a="refresh"${s.rechecking ? ' disabled' : ''}>${UPD_ICON.load}</button>` : '';
  const head = (icon, title, sub, x = true, spin = false) => `<div class="row"><div class="ic${spin ? ' spin' : ''}">${UPD_ICON[icon]}</div>`
    + `<div class="tx"><div class="t">${title}</div><div class="s">${sub}</div></div>${again}${x ? '<button class="x" data-a="x">×</button>' : ''}</div>`;
  el.classList.toggle('warn', s.status === 'error');
  if (s.status === 'available') {
    el.innerHTML = head('get', 'Update available', `<b>${esc(VERSION)}</b> → <b>${esc(s.version)}</b> · <a data-a="notes">What's new ↗</a>`)
      + '<div class="b"><button class="main" data-a="update">Update</button><button data-a="later">Later</button></div>'
      + '<button class="skip" data-a="skip">Skip this version</button>';
  } else if (s.status === 'downloading') {
    el.innerHTML = head('load', `Downloading ${esc(s.version)}`, 'You can keep playing · <span class="pct"></span>', false, true)
      + '<div class="bar"><i></i></div><div class="nums"></div>';
    el.querySelector('.bar i').style.width = `${Math.max(2, Math.min(100, s.percent || 0))}%`;
    el.querySelector('.pct').textContent = `${Math.floor(s.percent || 0)}%`;
    const [a, b] = updNums(s);
    el.querySelector('.nums').innerHTML = `<span>${a}</span><span>${b}</span>`;
  } else if (s.status === 'ready') {
    el.innerHTML = head('done', 'Ready to install', `<b>${esc(s.version)}</b> installs when the client restarts`)
      + '<div class="b"><button class="main" data-a="install">Restart now</button><button data-a="close">Later</button></div>';
  } else {
    el.innerHTML = head('warn', 'Update failed', esc(s.error || 'unknown error')) + '<div class="b"><button data-a="close">Close</button></div>';
  }
  if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  el.onclick = (e) => {
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const act = a.getAttribute('data-a');
    if (act === 'notes') window.open(RELEASES);
    else if (act === 'update') { updFollow = true; ipcRenderer.invoke('tk:update-download').catch(() => {}); }
    else if (act === 'later' || (act === 'x' && s.status === 'available')) { updLater.add(s.version); updHide(el); }
    else if (act === 'skip') { updLater.add(s.version); ipcRenderer.invoke('tk:update-skip', s.version).catch(() => {}); updHide(el); }
    else if (act === 'install') ipcRenderer.invoke('tk:update-install').catch(() => {});
    else if (act === 'refresh') ipcRenderer.invoke('tk:update-check').catch(() => {});
    else if (act === 'close' || act === 'x') { updFollow = false; updHide(el); }
  };
}
ipcRenderer.on('tk:update', (_e, s) => {
  try {
    if (!s || typeof s !== 'object') return;
    upd = s;
    if (s.status === 'available' && s.manual) updLater.delete(s.version); // (asked for in F8: shown again)
    if (updLineEl && updLineEl.isConnected) updLineEl.replaceWith(updateLine());
    updateNotice();
  } catch (e) { /* only a notice */ }
});
// (a battle ending / starting: the notice follows)
setInterval(() => { try { updateNotice(); } catch (e) { /* next time */ } }, 2000);
// (the first update check as soon as the lobby is loaded, 0.2.17, his wish (was 15 s after the start): told once per page;
// updater.js checks then if it hasn't yet)
const updLoadedTimer = setInterval(() => {
  try { if (!accInBattle() && accFullscreenCell()) { clearInterval(updLoadedTimer); ipcRenderer.send('tk:update-loaded'); patchNotice(); } } catch (e) { /* next time */ }
}, 500);
/*
 * After a game update (2026-12-03, his wish: robust against game updates): patches that don't match the new script are
 * said once per game script in the lobby (which ones: F8's footer), not found out from a feature that does nothing.
 */
async function patchNotice() {
  const rep = await ipcRenderer.invoke('tk:patch-report').catch(() => []);
  const failed = (rep || []).filter((p) => !p.ok && !p.skipped);
  const script = rep && rep[0] && rep[0].script;
  if (!failed.length || !script) return;
  let seen = '';
  try { seen = localStorage.getItem('tk-patchwarn') || ''; } catch (e) { /* none */ }
  if (seen === script) return;
  try { localStorage.setItem('tk-patchwarn', script); } catch (e) { /* shown again next time */ }
  toast(`Game update: ${failed.length} ${failed.length === 1 ? 'feature isn’t' : 'features aren’t'} working right now (F8 shows which)`, 8000);
}

/*
 * "Downloading assets" bottom right (0.2.14, his wish after a friend's first start on a slow line: menus without their
 * pictures for a while, no sign why). main.js counts the game's open downloads (tk:assets = how many, sent while some
 * take over a second). Not in a battle (its loading screen has its own bar); above the update notice when that shows;
 * goes 0.6 s after the last one is in.
 */
const ASSETS_CSS = `
[data-tk-assets] { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; display: flex; flex-direction: column;
  box-sizing: border-box; padding: 9px 14px 9px 9px; border-radius: 12px; overflow: hidden; pointer-events: none; color: #fff;
  font: 13px RubikRegular, system-ui, sans-serif; background: linear-gradient(160deg, rgba(14,36,50,.97), rgba(6,18,27,.97));
  border: 1px solid rgba(255,255,255,.1); box-shadow: 0 14px 40px rgba(0,0,0,.6), 0 0 0 1px rgba(0,0,0,.3);
  opacity: 0; transform: translateX(24px); transition: opacity .22s ease, transform .22s ease, bottom .22s ease; }
[data-tk-assets].in { opacity: 1; transform: none; }
[data-tk-assets]::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 2px; background: linear-gradient(90deg, #76ff33, #2ea8ff); }
[data-tk-assets] .ic { flex: none; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center;
  background: rgba(46,168,255,.14); color: #2ea8ff; box-shadow: inset 0 0 0 1px rgba(46,168,255,.35); }
[data-tk-assets] .ic svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; animation: tkUpdSpin 1s linear infinite; }
[data-tk-assets] .t { font-weight: 700; }
[data-tk-assets] .n { margin-left: 6px; color: rgba(191,213,255,.78); font-size: 12px; font-variant-numeric: tabular-nums; }
[data-tk-assets] .row { display: flex; align-items: center; gap: 10px; }
[data-tk-assets] .i { pointer-events: auto; flex: none; width: 18px; height: 18px; margin-left: 2px; padding: 0; border-radius: 50%; cursor: pointer;
  border: 1px solid rgba(191,213,255,.45); background: transparent; color: rgba(191,213,255,.85); font: italic 700 11px Georgia, serif; line-height: 16px; }
[data-tk-assets] .i:hover, [data-tk-assets].open .i { color: #fff; border-color: #fff; background: rgba(255,255,255,.08); }
[data-tk-assets] .more { max-width: 250px; max-height: 0; overflow: hidden; opacity: 0; font-size: 11.5px; line-height: 1.4; color: rgba(255,255,255,.7);
  transition: max-height .2s ease, opacity .2s ease, margin .2s ease; }
[data-tk-assets].open .more { max-height: 120px; opacity: 1; margin-top: 8px; }
@keyframes tkUpdSpin { to { transform: rotate(360deg); } }`;
let assetsOpen = 0, assetsOffAt = 0;
function assetsNote() {
  if (!document.body) return;
  let el = document.querySelector('[data-tk-assets]');
  let inBattle = false;
  try { inBattle = accInBattle(); } catch (e) { inBattle = false; }
  const want = assetsOpen > 0 && !inBattle;
  if (!want) {
    if (el && el.classList.contains('in') && !assetsOffAt) assetsOffAt = Date.now();
    if (el && el.classList.contains('in') && (inBattle || Date.now() - assetsOffAt >= 600)) {
      el.classList.remove('in');
      const gone = el;
      setTimeout(() => { if (!gone.classList.contains('in')) gone.remove(); }, 250);
    }
    return;
  }
  assetsOffAt = 0;
  if (!document.getElementById('tk-assets-css')) {
    const st = document.createElement('style'); st.id = 'tk-assets-css'; st.textContent = ASSETS_CSS; (document.head || document.documentElement).append(st);
  }
  if (!el) {
    el = document.createElement('div');
    el.setAttribute('data-tk-assets', '');
    // (the i: what this is about, folded out below on a click, 0.2.14, his wish)
    el.innerHTML = '<div class="row"><span class="ic"><svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 9 9"/></svg></span><span class="t">Downloading assets</span>'
      + '<span class="n"></span><button type="button" class="i">i</button></div>'
      + '<div class="more">The game is downloading its pictures, sounds and maps. This happens on the first start and after game updates, and takes longer on a slow line: until it’s done, some buttons and menus may stay empty.</div>';
    const ib = el.querySelector('.i');
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) ib.addEventListener(t, (e) => e.stopPropagation());
    ib.addEventListener('click', (e) => { e.stopPropagation(); el.classList.toggle('open'); });
    document.body.append(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  } else el.classList.add('in');
  const n = `${assetsOpen} ${assetsOpen === 1 ? 'file' : 'files'}`;
  const nEl = el.querySelector('.n');
  if (nEl.textContent !== n) nEl.textContent = n;
  const u = document.querySelector('[data-tk-update]:not([data-going])');
  const bottom = `${u && u.offsetHeight ? 18 + u.offsetHeight + 10 : 18}px`;
  if (el.style.bottom !== bottom) el.style.bottom = bottom;
}
ipcRenderer.on('tk:assets', (_e, n) => { assetsOpen = Math.max(0, Number(n) || 0); try { assetsNote(); } catch (e) { /* only a notice */ } });
setInterval(() => { if (assetsOpen || document.querySelector('[data-tk-assets]')) { try { assetsNote(); } catch (e) { /* next time */ } } }, 300);

function closeMenu() {
  if (panel) panel.remove();
  panel = null;
  fbPreviewClose(); // (the feedback picture's big view goes with the menu)
  try { mmSearchTick(); } catch (e) { /* the next tick */ } // (the Esc lock let go, unless something else needs it)
}

// ----------------------------------------------------------------- editor

function openEditor() {
  ensureHost();
  releaseMouse();
  if (editLayer || !settings.custom) return;
  selected = null;

  // (Done: back to the Battle HUD page of the menu it was opened from, as F8 does)
  const doneBtn = h('button', { class: 'primary', onclick: () => { closeEditor(); openMenu('hud'); } }, 'Done');
  const resetSel = h('button', { onclick: resetSelected }, 'Reset selected');
  const note = h('span', { class: 'note' });
  const grip = h('span', { class: 'grip' }, '⠿');
  const toolbar = h('div', { class: 'toolbar' },
    grip, h('span', {}, 'Drag to move · corners to resize · snaps to center and to other elements (Shift: no snapping) · Esc to finish'), note, resetSel, doneBtn);
  editLayer = h('div', { class: 'edit' },
    h('div', { class: 'guide v' }),
    h('div', { class: 'guide h' }),
    toolbar);
  editLayer.addEventListener('pointerdown', (e) => {
    if (e.target === editLayer) select(null);
  });
  root.append(editLayer);
  editLayer._note = note;
  makeToolbarDraggable(toolbar);
  loop();
}

/**
 * The toolbar can be dragged anywhere (grab it anywhere except the buttons),
 * so it never covers the element you want to edit. Its spot is remembered.
 */
function makeToolbarDraggable(bar) {
  const place = (x, y) => {
    const r = bar.getBoundingClientRect();
    x = clamp(x, 0, Math.max(0, innerWidth - r.width));
    y = clamp(y, 0, Math.max(0, innerHeight - r.height));
    Object.assign(bar.style, { left: x + 'px', top: y + 'px', transform: 'none' });
    return { x: Math.round(x), y: Math.round(y) };
  };
  if (settings.toolbar) requestAnimationFrame(() => place(settings.toolbar.x, settings.toolbar.y));

  bar.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    e.stopPropagation();
    const r = bar.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('dragging');
    const move = (ev) => { settings.toolbar = place(ev.clientX - dx, ev.clientY - dy); };
    const up = () => {
      bar.classList.remove('dragging');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      save();
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
  });
  // Double-click the bar (not a button): back to the default spot (top center, below the team score).
  bar.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    settings.toolbar = null;
    Object.assign(bar.style, { left: '', top: '', transform: '' });
    save();
  });
}

function closeEditor() {
  cancelAnimationFrame(rafId);
  if (editLayer) editLayer.remove();
  editLayer = null;
  drag = null;
  boxes.clear();
}

function select(id) {
  selected = id;
  for (const [bid, box] of boxes) box.classList.toggle('sel', bid === id);
}

function resetSelected() {
  if (!selected) return;
  if (selected === 'radar') {
    cur().radar = null;
    hud.requestRebuild();
  } else if (SHIFTED.includes(selected)) {
    delete cur().layout[selected];
    hud.requestRebuild();
  } else {
    delete cur().layout[byId[selected].follows || selected];
  }
  applyCss();
  save();
}

/** Toolbar note: radar status and anything that can't be edited right now. */
function updateNote(missing) {
  if (!editLayer) return;
  const parts = [];
  if (['radar', ...SHIFTED].includes(selected) && !hud.canRebuild()) parts.push('Changes show from the next battle');
  if (selected === 'radar' && !hud.scaleKnown) parts.push('UI scale not detected yet, box may be off');
  if (missing.length === 1) parts.push('Not on screen: ' + missing[0]);
  else if (missing.length > 1) parts.push(`${missing.length} elements not on screen`);
  const text = parts.join(' · ');
  if (editLayer._note.textContent !== text) {
    editLayer._note.textContent = text;
    
  }
}

/** Current window rectangle of an element, or null if not on screen. */
/** Canvas elements we shift (and size) through their anchor. */
const SHIFTED = ['score', 'fund', 'overdrive', 'sideButtons', 'supplies', 'killFeed'];
const lastRect = {};

/** Ask the game where an element would be drawn right now (goes through our hook, which records it). */
function placeOwner(id) {
  const o = hud._owners[id];
  const vw = view();
  if (!o || !vw) return;
  try {
    const screen = { [o.names.w]: () => vw.W, [o.names.h]: () => vw.H };
    o.owner[o.names.place](screen, makeRect(o.names));
  } catch {}
}

function rectOf(el) {
  if (el.id === 'radar') {
    const vw = view();
    if (!vw || !hud.mode || prof().hidden.radar) return null;
    const r = radarToScreen(hud.mode, radarValues(hud.mode), vw);
    const sh = radarShift();
    return { ...r, left: r.left + sh.x * vw.kx, top: r.top + sh.y * vw.ky };
  }
  if (el.id === 'chatHistory') placeOwner(el.id); // the game only draws it while there are lines to show
  if (SHIFTED.includes(el.id) || el.id === 'chatHistory') {
    const r = measuredRect(el.id, false);
    if (r) lastRect[el.id] = r;
    // while dragging, keep showing where it was until the game reports the new spot
    return r || (drag && drag.el.id === el.id ? lastRect[el.id] : null);
  }
  if (el.canvas) return null; // supplies etc.: toggle only
  if (prof().hidden[el.id]) return null;
  const node = document.querySelector(el.sel);
  if (!node) return el.id === 'chatLogBtn' ? chatBtnGhost() : null; // (only there while the chat input is open)
  if (el.id === 'chat') { const c = chatInRect(node); if (c) return c; } // (the input field, not the wider element)
  if (el.content) {
    // Union of the parts that actually show something (e.g. visible messages).
    let u = null;
    for (const part of node.querySelectorAll(el.content)) {
      const p = part.getBoundingClientRect();
      if (p.width < 2 || p.height < 2 || !part.textContent.trim()) continue;
      u = u
        ? { l: Math.min(u.l, p.left), t: Math.min(u.t, p.top), r: Math.max(u.r, p.right), b: Math.max(u.b, p.bottom) }
        : { l: p.left, t: p.top, r: p.right, b: p.bottom };
    }
    if (u) return { left: u.l, top: u.t, width: u.r - u.l, height: u.b - u.t };
  }
  const r = node.getBoundingClientRect();
  return r.width >= 2 && r.height >= 2 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
}

/** Element name for the current preset (some differ in the centered interface). */
function labelOf(el) {
  return el.centeredOff && baseOf() === 'centered' && el.labelCentered ? el.labelCentered : el.label;
}

function makeBox(el) {
  const box = h('div', { class: 'box' + (el.id === 'radar' ? ' round' : '') },
    h('span', { class: 'name' }, labelOf(el)));
  for (const corner of el.resizable === false ? [] : ['nw', 'ne', 'sw', 'se']) {
    const handle = h('div', { class: 'h ' + corner });
    handle.addEventListener('pointerdown', (e) => startDrag(e, el, corner));
    box.append(handle);
  }
  box.addEventListener('pointerdown', (e) => {
    if (e.target.classList.contains('h')) return;
    startDrag(e, el, null);
  });
  editLayer.append(box);
  return box;
}

/** Keeps the boxes on top of the elements every frame (the game re-renders). */
function loop() {
  if (!editLayer) return;
  let any = false;
  const missing = [];
  for (const el of ELEMENTS) {
    const r = rectOf(el);
    let box = boxes.get(el.id);
    if (!r) {
      if (box) { box.remove(); boxes.delete(el.id); }
      if (el.movable !== false && !el.optional && !prof().hidden[el.id]) {
        missing.push(el.id === 'radar' && !hud.mode ? 'Radar (game script not patched, see F8 menu)' : labelOf(el));
      }
      continue;
    }
    any = true;
    if (!box) {
      box = makeBox(el);
      boxes.set(el.id, box);
      box.classList.toggle('sel', selected === el.id);
    }
    Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    // Smaller boxes on top; screen-sized ones are only grabbed by their name tag.
    const area = r.width * r.height;
    box.style.zIndex = String(Math.max(1, 1000000 - Math.round(area / 10)));
    box.classList.toggle('big', area > 0.35 * innerWidth * innerHeight);
  }
  let hint = editLayer.querySelector('.hint');
  if (!any && !hint) editLayer.append(h('div', { class: 'hint' }, 'Join a battle to edit the HUD.'));
  if (any && hint) hint.remove();
  updateNote(any ? missing : []);
  rafId = requestAnimationFrame(loop);
}

// --------------------------------------------------------- drag & resize

const OPPOSITE = { nw: 'se', ne: 'sw', sw: 'ne', se: 'nw' };

function cornerPoint(r, corner) {
  return {
    x: corner.includes('w') ? r.left : r.left + r.width,
    y: corner.includes('n') ? r.top : r.top + r.height,
  };
}

/** An element's layout as if it had been set at the current window size. */
function layoutNow(id) {
  if (SHIFTED.includes(id)) return canvasLayoutNow(id);
  const l = { dx: 0, dy: 0, s: 1, ...(cur().layout[id] || {}) };
  const now = byId[id] && !byId[id].canvas ? htmlLayout(id) : null;
  return now ? { ...l, dx: Math.round(now.dx), dy: Math.round(now.dy) } : l;
}

function startDrag(e, el, corner) {
  e.preventDefault();
  e.stopPropagation();
  select(el.id);
  const r = rectOf(el);
  if (!r) return;
  drag = {
    el,
    corner,                                   // null = move
    x0: e.clientX,
    y0: e.clientY,
    r0: r,
    fixed: corner ? cornerPoint(r, OPPOSITE[corner]) : null,
    target: el.follows || el.id,              // dragging the chat history moves the chat box
    layout0: layoutNow(el.follows || el.id),
    pointerId: e.pointerId,
  };
  e.target.setPointerCapture(e.pointerId);
  window.addEventListener('pointermove', onDragMove, true);
  window.addEventListener('pointerup', onDragEnd, true);
}

function showGuides(v, hz, gx = innerWidth / 2, gy = innerHeight / 2) {
  if (!editLayer) return;
  editLayer.querySelector('.guide.v').style.cssText = `display:${v ? 'block' : 'none'};left:${gx}px`;
  editLayer.querySelector('.guide.h').style.cssText = `display:${hz ? 'block' : 'none'};top:${gy}px`;
}

/*
 * Lining up with other elements: the moved box's left edge / center / right
 * edge (and top / middle / bottom) snap to another box's, when within SNAP px.
 * Returns the correction and where to draw the guide.
 */
function snapToOthers(el, rect) {
  // (a part inside another one snaps to it too: the chat log button to the chat box, 0.2.14; the other way not, the
  // button moves along with the chat)
  const skip = new Set([el.id, el.follows, ...ELEMENTS.filter((x) => x.parent === el.id || x.follows === el.id).map((x) => x.id)]);
  const xs = [rect.left, rect.left + rect.width / 2, rect.left + rect.width];
  const ys = [rect.top, rect.top + rect.height / 2, rect.top + rect.height];
  let bx = null, by = null;
  for (const [id, box] of boxes) {
    if (skip.has(id)) continue;
    const o = box.getBoundingClientRect();
    if (o.width < 2 || o.height < 2) continue;
    for (const a of xs) for (const b of [o.left, o.left + o.width / 2, o.right]) {
      const d = b - a;
      if (Math.abs(d) < SNAP && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, at: b };
    }
    for (const a of ys) for (const b of [o.top, o.top + o.height / 2, o.bottom]) {
      const d = b - a;
      if (Math.abs(d) < SNAP && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, at: b };
    }
  }
  return { bx, by };
}

function onDragMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  e.preventDefault();
  const { el, r0 } = drag;
  const ddx = e.clientX - drag.x0;
  const ddy = e.clientY - drag.y0;

  if (!drag.corner) {
    // ---- move, with snapping of the element's center to the screen's center lines
    let mx = ddx;
    let my = ddy;
    const cx = r0.left + r0.width / 2 + mx;
    const cy = r0.top + r0.height / 2 + my;
    // (Shift held: no snapping at all, 0.2.14, his wish)
    const free = e.shiftKey;
    const snapV = !free && Math.abs(cx - innerWidth / 2) < SNAP;
    const snapH = !free && Math.abs(cy - innerHeight / 2) < SNAP;
    if (snapV) mx += innerWidth / 2 - cx;
    if (snapH) my += innerHeight / 2 - cy;
    // otherwise line up with other elements (edges and centers)
    let gx, gy;
    const o = free ? {} : snapToOthers(el, { left: r0.left + mx, top: r0.top + my, width: r0.width, height: r0.height });
    if (!snapV && o.bx) { mx += o.bx.d; gx = o.bx.at; }
    if (!snapH && o.by) { my += o.by.d; gy = o.by.at; }
    // elements with a place of their own (flag timers beside the score) snap back into it
    drag.home = false;
    const home = !free && homeCenter(el);
    if (home) {
      const hx = home.x - (r0.left + r0.width / 2 + ddx), hy = home.y - (r0.top + r0.height / 2 + ddy);
      if (Math.abs(hx) < SNAP * 1.5 && Math.abs(hy) < SNAP * 1.5) {
        mx = ddx + hx; my = ddy + hy; drag.home = true; gx = home.x; gy = home.y;
      }
    }
    showGuides(snapV || !!o.bx || drag.home, snapH || !!o.by || drag.home, gx, gy);
    if (drag.home) {
      const s0 = (cur().layout[el.id] || {}).s;
      cur().layout[el.id] = s0 && s0 !== 1 ? { s: s0, home: true } : { home: true };
      applyCss();
      return;
    }

    if (el.id === 'radar') {
      setRadarRect({ left: r0.left + mx, top: r0.top + my, width: r0.width, height: r0.height });
    } else if (SHIFTED.includes(el.id)) {
      const vw = view();
      if (vw) setCanvasLayout(el.id, { ...drag.layout0, tx: drag.layout0.tx + mx / vw.kx, ty: drag.layout0.ty + my / vw.ky },
        { left: r0.left + mx, top: r0.top + my, width: r0.width, height: r0.height });
    } else {
      const ps = parentScale(el);
      setLayout(drag.target, { ...drag.layout0, home: undefined, dx: Math.round((drag.layout0.dx || 0) + mx / ps), dy: Math.round((drag.layout0.dy || 0) + my / ps) });
    }
    return;
  }

  // ---- resize from a corner; the opposite corner stays where it is, aspect ratio is kept
  const F = drag.fixed;
  const ratio = Math.max(Math.abs(e.clientX - F.x) / r0.width, Math.abs(e.clientY - F.y) / r0.height);

  if (SHIFTED.includes(el.id)) {
    const s = clamp(drag.layout0.s * ratio, 0.4, 3);
    const k = s / drag.layout0.s;
    const w = r0.width * k;
    const hh = r0.height * k;
    const vw = view();
    const pv = hud._pivot[el.id];
    if (!vw || !pv) return;
    // The game scales the panel around a fixed point; with that point known,
    // pick the shift that keeps the opposite corner exactly where it is.
    const l0 = drag.layout0;
    const px = vw.ox + pv.x * vw.kx;
    const py = vw.oy + pv.y * vw.ky;
    const left0 = r0.left - l0.tx * vw.kx;     // where it would be without our shift
    const top0 = r0.top - l0.ty * vw.ky;
    const wantLeft = drag.corner.includes('w') ? F.x - w : F.x;
    const wantTop = drag.corner.includes('n') ? F.y - hh : F.y;
    const left = px + k * (left0 - px);
    const top = py + k * (top0 - py);
    setCanvasLayout(el.id, { ...l0, s: Math.round(s * 1000) / 1000, tx: (wantLeft - left) / vw.kx, ty: (wantTop - top) / vw.ky },
      { left: wantLeft, top: wantTop, width: w, height: hh });
    return;
  }

  if (el.id === 'radar') {
    const size = Math.max(30, r0.width * ratio);
    const left = drag.corner.includes('w') ? F.x - size : F.x;
    const top = drag.corner.includes('n') ? F.y - size : F.y;
    setRadarRect({ left, top, width: size, height: size });
    return;
  }

  const s = clamp(drag.layout0.s * ratio, MIN_SCALE, MAX_SCALE);
  const next = { ...drag.layout0, s: Math.round(s * 1000) / 1000 };
  setLayout(el.id, next);
  // Scaling happens around the element's center; shift it so the fixed corner stays put.
  const r = rectOf(el); // (the chat log button: its kept place while the chat is closed)
  if (!r) return;
  const now = cornerPoint(r, OPPOSITE[drag.corner]);
  const ps = parentScale(el);
  setLayout(el.id, { ...next, dx: Math.round(next.dx + (F.x - now.x) / ps), dy: Math.round(next.dy + (F.y - now.y) / ps) });
}

function onDragEnd(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (drag.home) { const l = cur().layout[drag.el.id]; if (l && !l.s) delete cur().layout[drag.el.id]; applyCss(); }
  drag = null;
  showGuides(false, false);
  window.removeEventListener('pointermove', onDragMove, true);
  window.removeEventListener('pointerup', onDragEnd, true);
  save();
}

/** Elements inside another one (chat log button in the chat box) move in its scaled space. */
function parentScale(el) {
  if (!el.parent) return 1;
  const p = htmlLayout(el.parent);
  return (p && p.s) || 1;
}

function setLayout(id, l) {
  const { W, H, px, py, ax, ay, R0, rx0, ry0, ref, fol, ...rest } = l; // re-pinned below for the current window
  cur().layout[id] = rest;
  applyCss();
  pinHtml(id);
}

function setRadarRect(rect) {
  const vw = view();
  if (!vw || !hud.mode || hud.mode !== baseOf()) return;
  const v = screenToRadar(hud.mode, rect, vw);
  const left = (rect.left - vw.ox) / vw.kx;
  const top = (rect.top - vw.oy) / vw.ky;
  const size = rect.width / vw.kx;
  const px = pinOf(left + size / 2, vw.W);
  const py = pinOf(top + size / 2, vw.H);
  const piv = hud._pivot.radar;
  cur().radar = piv && piv.W
    ? { ...v, W: piv.W, H: piv.H, qx: round2(piv.x), qy: round2(piv.y), S0: piv.S, px, py } // shifted live by the game's anchor
    : { ...v, W: vw.W, H: vw.H, left, top, px, py };
  hud.requestRebuild(); // show it in the game right away
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

// ------------------------------------------------------- copy buttons (chat log)
/*
 * A small copy button next to every message in the chat log (and the lobby
 * chat, which looks the same). The buttons live in our own overlay and are
 * placed over the game's messages each frame – nothing is added to the
 * game's page. Click: copies the message. Shift+click: "name: message".
 */
const COPY_ROW = '.ChatComponentStyle-messageRow';
const COPY_CLIP = '.ChatComponentStyle-messagesContainer';
const COPY_ICON = '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>';
const DONE_ICON = '<path d="M5 12l5 5 9-10"/>';
let copyLayer = null;
const copyPool = [];
const mousePos = { x: -1, y: -1 };
addEventListener('mousemove', (e) => { mousePos.x = e.clientX; mousePos.y = e.clientY; }, true);

function messageText(row, withName) {
  const msg = row.querySelector('.ChatComponentStyle-message');
  const text = (msg ? msg.innerText : row.innerText).trim();
  if (!withName) return text;
  const who = row.querySelector('.ChatComponentStyle-chatUserLabelsContainer');
  const name = who ? who.innerText.trim().replace(/:$/, '') : '';
  return name ? `${name}: ${text}` : text;
}

function copyButton() {
  const b = h('button', { class: 'copy' });
  b.append(svg(COPY_ICON));
  b.addEventListener('click', (e) => {
    if (!b._row) return;
    ipcRenderer.send('tk:copy', messageText(b._row, e.shiftKey));
    b.replaceChildren(svg(DONE_ICON));
    b.classList.add('done');
    clearTimeout(b._t);
    b._t = setTimeout(() => { b.replaceChildren(svg(COPY_ICON)); b.classList.remove('done'); }, 1200);
  });
  copyLayer.append(b);
  copyPool.push(b);
  return b;
}

function copyTick() {
  const rows = settings.copyButtons === false || !document.body ? [] : document.querySelectorAll(COPY_ROW);
  let used = 0;
  if (rows.length) {
    ensureHost();
    if (!copyLayer || !copyLayer.isConnected) { copyLayer = h('div', { class: 'copylayer' }); root.append(copyLayer); copyPool.length = 0; }
    for (const row of rows) {
      const r = row.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight) continue;
      const clip = row.closest(COPY_CLIP);
      const c = clip ? clip.getBoundingClientRect() : { top: 0, bottom: innerHeight, right: innerWidth };
      if (r.bottom < c.top + 6 || r.top > c.bottom - 6) continue; // scrolled out of view
      const b = copyPool[used] || copyButton();
      used++;
      b._row = row;
      // in the room we make left of each message (see cssText); inside it only at the screen edge
      const outside = r.left - 23 >= 0;
      b.style.left = (outside ? r.left - 23 : r.left + 3) + 'px';
      b.style.top = Math.max(c.top, r.top + 3) + 'px';
      b.style.display = '';
      const near = mousePos.x >= r.left - 26 && mousePos.x <= r.right && mousePos.y >= r.top && mousePos.y <= r.bottom;
      b.classList.toggle('near', near);
    }
  }
  for (let i = used; i < copyPool.length; i++) copyPool[i].style.display = 'none';
  if (used) requestAnimationFrame(copyTick);
  else setTimeout(copyTick, 400);
}

// ---------------------------------------------------------------- wiring

/*
 * Battle list: a hovered row shows the battle's option icons instead of its name (the row's React state
 * isOvered, set on mouse enter, cleared on mouse leave). With a quick sweep the leave sometimes never
 * comes (the official client too): the row keeps its icons. Rows the game thinks are hovered while the
 * mouse isn't on them get it cleared, as the game's own leave would.
 */
function overedRow(el) {
  const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
  for (let f = k && el[k], i = 0; f && i < 12; f = f.return, i++) {
    const n = f.stateNode;
    if (n && n.state && typeof n.state === 'object' && 'isOvered' in n.state && typeof n.setState === 'function') return n;
  }
  return null;
}
function listHoverFix() {
  const box = document.querySelector(`.${PB}battlesContainer, .${PB}scrollBattlePick`);
  if (!box) return;
  for (const pc of box.querySelectorAll(BL_CELL)) {
    const row = pc.parentElement;
    if (!row || row.matches(':hover')) continue;
    const inst = overedRow(row) || overedRow(pc);
    if (inst && inst.state.isOvered) { try { inst.setState({ isOvered: false }); } catch (e) { /* next time */ } }
  }
}
// (on mouse moves over the page, at most every 120 ms, while the battle list is there)
document.addEventListener('mousemove', () => {
  if (hud._hoverFixAt && Date.now() - hud._hoverFixAt < 120) return;
  hud._hoverFixAt = Date.now();
  try { listHoverFix(); } catch (e) { /* next move */ }
}, true);

/*
 * The main menu's news banner (bottom right) rounds only its top corners; its bottom strip (Q, dots, E)
 * runs into square ones. Its bottom corners get the game's own top rounding, the strip is cut to them.
 */
function newsCorners() {
  const ban = document.querySelector(`.${ANN}mainContainer`);
  if (!ban) return;
  // the game's rounding: on the banner itself, or else on the first part inside it that has one
  let rad = getComputedStyle(ban).borderTopLeftRadius;
  if (!rad || rad === '0px') {
    const inner = [...ban.querySelectorAll('*')].slice(0, 40).find((x) => { const r = getComputedStyle(x).borderTopLeftRadius; return r && r !== '0px'; });
    rad = inner ? getComputedStyle(inner).borderTopLeftRadius : null;
  }
  if (!rad || rad === '0px') return;
  if (ban.style.borderRadius !== rad) {
    ban.style.borderRadius = rad;
    ban.style.overflow = 'hidden';
  }
}

/* ------------------------------------------------------------------ battle creation: all on / off
 * Two links next to the game's "reset all" under the option switches: "All on" / "All off". They click
 * the switches that differ (as you would; the game's own rules run: switching Supplies off also takes
 * Drones, Grenades, Nuclear), a few rounds until nothing changes. "All on" leaves Private alone. The
 * option behind a row is its React key (the game's option name, e.g. "Supplies"), any language.
 */
const OPT_ROW = '.BattleOptionsSectionComponentStyle-checkBoxSettingsCreateBattle';
function reactKey(el) {
  const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
  for (let f = k && el[k], i = 0; f && i < 8; f = f.return, i++) if (typeof f.key === 'string' && f.key) return f.key;
  return null;
}
function optionsAll(on) {
  if (hud._optAllBusy) return;
  hud._optAllBusy = true;
  let round = 0;
  const step = () => {
    let clicked = 0;
    for (const row of document.querySelectorAll(OPT_ROW)) {
      const input = row.querySelector('input[type="checkbox"]');
      if (!input || input.disabled) continue;
      const key = reactKey(row) || '';
      const isPrivate = /private/i.test(key) || (!key && row === document.querySelector(OPT_ROW));
      const want = on ? !isPrivate || input.checked : false;
      if (input.checked !== want) { input.click(); clicked++; }
    }
    // (the game's rules may switch others along: again until nothing differs, at most 5 rounds)
    if (clicked && ++round < 5) setTimeout(step, 80); else hud._optAllBusy = false;
  };
  step();
}
/*
 * The links are the client's own element on top (fixed), not in the game's row: the game redraws that
 * row whenever an option changes (a link inside it was thrown out and put back: it blinked), and the row
 * isn't made for more content. In line with "reset all", at the left edge of the switch list, in its font.
 */
function optionsAllLinks() {
  const box = document.querySelector('.BattleOptionsComponentStyle-commonBlockCheckBoxCreateBattle');
  const reset = box && box.nextElementSibling && box.nextElementSibling.querySelector('a');
  let mine = document.querySelector('[data-tk-optall]');
  const br = box && box.getBoundingClientRect(), rr = reset && reset.getBoundingClientRect();
  if (!reset || !br.width || !rr.width || settings.createInline === false) {
    if (mine) mine.remove();
    if (settings.createInline === false) { const st = document.getElementById('tk-optall-css'); if (st) st.remove(); }
    return;
  }
  if (!mine) {
    mine = document.createElement('div');
    mine.setAttribute('data-tk-optall', '');
    mine.style.cssText = 'position:fixed;z-index:5;display:flex;align-items:center;gap:1.4em;white-space:nowrap';
    for (const [text, on] of [['All on', true], ['All off', false]]) {
      const a = document.createElement('span');
      a.textContent = text;
      a.style.cssText = 'cursor:pointer;transition:color .12s';
      a.addEventListener('mouseenter', () => { a.style.color = '#fff'; });
      a.addEventListener('mouseleave', () => { a.style.color = ''; });
      a.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); optionsAll(on); });
      mine.append(a);
    }
    // the whole setup as a battle preset (patch battlePresets)
    if (window.__tkCreateApi && settings.battlePresetsOn !== false) {
      const sep = document.createElement('span');
      sep.textContent = '|';
      sep.style.opacity = '.35';
      const a = document.createElement('span');
      a.textContent = 'Save preset';
      a.style.cssText = 'cursor:pointer;transition:color .12s';
      a.addEventListener('mouseenter', () => { a.style.color = '#fff'; });
      a.addEventListener('mouseleave', () => { a.style.color = ''; });
      a.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); presetSave(a); });
      mine.append(sep, a);
    }
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) mine.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(mine);
  }
  // the font of "reset all" (size, weight, colour, capitals); left at the list's edge, centred on its line
  // the game's "reset all" is a link 100% wide (the whole row resets, and the row lights up on hover):
  // only its text now, right-aligned as before, and only it lights up
  if (!document.getElementById('tk-optall-css')) {
    const st = document.createElement('style');
    st.id = 'tk-optall-css';
    const row = '.BattleOptionsComponentStyle-commonBlockCheckBoxCreateBattle + div';
    st.textContent = `${row}, ${row}:hover { background: none !important; justify-content: flex-end !important; }`
      + ` ${row} > a { width: auto !important; flex: none !important; cursor: pointer; transition: color .12s; }`
      + ` ${row} > a:hover { color: #fff !important; }`;
    document.head.append(st);
  }
  const cs = getComputedStyle(reset);
  const want = { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, letterSpacing: cs.letterSpacing,
    textTransform: cs.textTransform, color: cs.color, left: `${Math.round(br.left + 2)}px`, top: `${Math.round(rr.top)}px`, height: `${Math.round(rr.height)}px` };
  for (const k in want) if (mine.style[k] !== want[k]) mine.style[k] = want[k];
  // hidden while something lies over the switch list (a window, another screen)
  const disp = freeAt(box, br) ? 'flex' : 'none';
  if (mine.style.display !== disp) mine.style.display = disp;
}

/* ------------------------------------------------------------------ battle presets
 * Saved battle setups (settings.battlePresets): "Save preset" in battle creation takes the screen as it
 * is (window.__tkCreateApi().snap, patch battlePresets); the presets button above the battle list's
 * create button (+, C) lists them, a click creates that battle at once (create: the game's own
 * CreateBattle, as START sends it).
 */
const PRESET_ICON = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M6 3h12v18l-6-4.5L6 21z"/><path d="M12 7.5v5M9.5 10h5"/></svg>';
/** The state of the nearest class component above `el` whose state has all `keys`. */
function stateAbove(el, keys) {
  const k = el && Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
  for (let f = k && el[k], i = 0; f && i < 60; f = f.return, i++) {
    const st = f.stateNode && f.stateNode.state;
    if (st && typeof st === 'object' && keys.every((x) => x in st)) return st;
  }
  return null;
}
function presetSnap() {
  const api = window.__tkCreateApi && window.__tkCreateApi();
  const panel = document.querySelector('.BattleOptionsComponentStyle-rightBlock');
  const ls = stateAbove(panel, ['selectedOptions', 'maxPlayers', 'timeLimit']);
  const cs = stateAbove(panel, ['activeFormat', 'activeMode', 'activeMap']);
  if (!api || !ls || !cs) return null;
  return api.snap(cs, ls);
}
const presetLine = (p) => [`${p.mapName || 'Map'} ${modeShort(p.mode)}`.trim(), p.format && p.format !== 'NO_FORMAT' ? p.formatName : 'PRO',
  `${p.maxPlayers} players`, `${p.timeLimit === '∞' || !+p.timeLimit ? '∞' : `${p.timeLimit} min`}`,
  `score ${p.scoreLimit === '∞' || !+p.scoreLimit ? '∞' : p.scoreLimit}`].join(' · ');
/** "Save preset" next to "All on / All off": a name (map + mode to start with), then it's kept. */
function presetSave(anchor) {
  const p = presetSnap();
  if (!p) { flashNote(anchor, 'Can\'t read the battle setup here'); return; }
  const old = document.querySelector('[data-tk-presetname]');
  if (old) old.remove();
  const r = anchor.getBoundingClientRect();
  const box = document.createElement('div');
  box.setAttribute('data-tk-presetname', '');
  box.style.cssText = `position:fixed;z-index:2147480900;left:${Math.round(r.left)}px;bottom:${Math.round(innerHeight - r.top + 8)}px;display:flex;gap:6px;align-items:center;`
    + 'padding:8px;border-radius:8px;background:#0f2633;border:1px solid rgba(255,255,255,.16);box-shadow:0 10px 30px rgba(0,0,0,.55);font-family:RubikRegular,sans-serif;font-size:13px';
  const input = document.createElement('input');
  input.setAttribute('data-tk-input', '');
  input.value = `${p.mapName || 'Battle'} ${modeShort(p.mode)}${p.format && p.format !== 'NO_FORMAT' && p.formatName ? ` (${p.formatName})` : ''}`.trim();
  input.maxLength = 40;
  input.style.cssText = 'width:15em;padding:6px 8px;border-radius:5px;border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.3);color:#fff;font:inherit;outline:0';
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.textContent = 'Save';
  ok.style.cssText = 'padding:6px 12px;border:0;border-radius:5px;background:rgb(118,255,51);color:#08151d;font:inherit;font-weight:700;cursor:pointer';
  const done = () => { box.remove(); document.removeEventListener('mousedown', away, true); };
  const away = (e) => { if (!box.contains(e.target)) done(); };
  const commit = () => {
    const name = input.value.trim() || input.placeholder || 'Preset';
    settings.battlePresets = [...(settings.battlePresets || []).filter((x) => x.label !== name), { ...p, label: name, saved: Date.now() }];
    save();
    done();
    lobbyToast(`Saved preset: ${name}`);
  };
  ok.addEventListener('click', commit);
  input._onEnter = commit;
  input._onEscape = done;
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') commit(); if (e.key === 'Escape') done(); });
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click']) box.addEventListener(t, (e) => e.stopPropagation());
  box.append(input, ok);
  document.body.append(box);
  setTimeout(() => { document.addEventListener('mousedown', away, true); input.focus(); input.select(); }, 0);
}
/*
 * A lobby message like the battle messages: centred under the top bar, fades in and out after 3 s.
 * kind 'ok' (a preset's battle was created): with a green check and a green accent.
 */
function lobbyToast(text, kind) {
  document.querySelectorAll('[data-tk-toast]').forEach((x) => x.remove());
  // (a good bit under the top bar, about where battle messages show)
  const header = document.querySelector('.BreadcrumbsComponentStyle-headerContainer');
  const top = Math.round(Math.max(header ? header.getBoundingClientRect().bottom + 90 : 0, innerHeight * 0.17));
  const ok = kind === 'ok';
  const t = document.createElement('div');
  t.setAttribute('data-tk-toast', '');
  t.style.cssText = `position:fixed;z-index:2147480900;left:50%;top:${top}px;translate:-50% -8px;opacity:0;transition:opacity .25s ease,translate .25s ease;pointer-events:none;`
    + 'display:flex;align-items:center;gap:.6em;padding:.7em 1.3em;border-radius:.5em;max-width:70vw;'
    + 'font-family:RubikRegular,sans-serif;font-size:16px;font-weight:700;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.6);'
    + `background:${ok ? 'linear-gradient(90deg, rgba(118,255,51,.22), rgba(4,18,28,.9) 40%)' : 'rgba(4,18,28,.88)'};`
    + `border:1px solid ${ok ? 'rgba(118,255,51,.55)' : 'rgba(255,255,255,.16)'};box-shadow:0 .5em 1.5em rgba(0,0,0,.45)`;
  if (ok) {
    const check = document.createElement('span');
    check.textContent = '✓';
    check.style.cssText = 'color:rgb(118,255,51);font-size:1.15em';
    t.append(check);
  }
  const span = document.createElement('span');
  span.textContent = text;
  span.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  t.append(span);
  document.body.append(t);
  requestAnimationFrame(() => requestAnimationFrame(() => { t.style.opacity = '1'; t.style.translate = '-50% 0'; }));
  setTimeout(() => { t.style.opacity = '0'; t.style.translate = '-50% -8px'; }, 3000);
  setTimeout(() => t.remove(), 3400);
}
/** A short note above an element (fades). */
function flashNote(anchor, text) {
  const r = anchor.getBoundingClientRect();
  const n = document.createElement('div');
  n.textContent = text;
  n.style.cssText = `position:fixed;z-index:2147480900;left:${Math.round(r.left)}px;bottom:${Math.round(innerHeight - r.top + 8)}px;padding:6px 10px;border-radius:6px;`
    + 'background:#0f2633;border:1px solid rgba(255,255,255,.16);color:#fff;font:13px RubikRegular,sans-serif;transition:opacity .3s;pointer-events:none';
  document.body.append(n);
  setTimeout(() => { n.style.opacity = '0'; }, 1600);
  setTimeout(() => n.remove(), 2000);
}
/** The battle list's create button (+, hotkey C): bottom left, found by its "C" label. */
function createButtonCell() {
  if (!document.querySelector(`.${PB}battlesContainer, .${PB}scrollBattlePick`)) return null;
  let found;
  try { found = document.evaluate('//body//*[normalize-space(text())="C"]', document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); } catch (e) { return null; }
  for (let n = 0; n < found.snapshotLength; n++) {
    const t = found.snapshotItem(n);
    if (t.closest('[data-tk-presetbtn], #tk-hud-ui')) continue;
    const tr = t.getBoundingClientRect();
    if (tr.left > 200 || tr.top < innerHeight * 0.6) continue;
    // up to the block: the biggest one still button-sized
    let el = t, cell = null;
    for (let i = 0; el && el !== document.body && i < 6; i++, el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (r.width > 200 || r.height > 160) break;
      if (r.width >= 40 && r.height >= 40) cell = el;
    }
    if (cell) return cell;
  }
  return null;
}
/** The computed style of the letter inside a game key label (its text look). */
function letter0(box) {
  const leaf = [...box.querySelectorAll('*')].reverse().find((x) => !x.children.length && x.textContent.trim()) || box;
  return getComputedStyle(leaf);
}
function presetButton() {
  let btn = document.querySelector('[data-tk-presetbtn]');
  const cell = settings.battlePresetsOn === false || !window.__tkCreateApi ? null : createButtonCell();
  const r = cell && cell.getBoundingClientRect();
  // (in a battle the lobby stays in the page under the battle: then only while the pause menu's battle
  // list shows (hud._blOn, told by patch battleList))
  const battleOver = accInBattle() && !hud._blOn;
  // (covered: by a game window; our own presets panel over it doesn't count)
  if (!cell || !r.width || battleOver) { if (btn) btn.remove(); if (hud._presetOpen) closePresets(); return; }
  // (a window of the game over the create button: gone. A layer over the whole page (the lobby chat's grey, which closes
  // the chat on a click; a see-through notice): it stays like the create button under it, greyed, and the click goes
  // to that layer. It used to go away with the chat / news open)
  const cover = hud._presetOpen ? 'free' : coverAt(cell, r);
  if (cover === 'hidden') { if (btn) btn.remove(); return; }
  const layer = !hud._presetOpen && !freeAt(cell, r);
  if (!btn) {
    btn = document.createElement('div');
    btn.setAttribute('data-tk-presetbtn', '');
    
    // (above the game's layers: its battle list sidebar lay over a low one and took the clicks)
    // (a calm counterpart to the green create button below: blue-grey, the icon in the middle like its +,
    // the word under it; under the mouse brighter and the icon white: no zoom, it made the icon hop)
    const base = 'linear-gradient(0deg, rgba(191,213,255,.14) 0%, rgba(191,213,255,.03) 100%)';
    const hover = 'linear-gradient(0deg, rgba(191,213,255,.26) 0%, rgba(191,213,255,.07) 100%)';
    btn.style.cssText = 'position:fixed;z-index:2147480000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.35em;box-sizing:border-box;cursor:pointer;'
      + `color:rgb(191,213,255);background:${base};border-top:1px solid rgba(191,213,255,.18);font-family:RubikRegular,sans-serif;transition:background .15s,color .15s`;
    btn.innerHTML = `<span data-i style="width:1.9em;height:1.9em;margin-top:.4em">${PRESET_ICON}</span>`
      + '<span style="font-size:.62em;font-weight:700;letter-spacing:.1em">PRESETS</span>';
    const icon = btn.querySelector('[data-i]');
    btn._icon = icon; btn._word = icon.nextElementSibling;
    btn.addEventListener('mouseenter', () => { btn.style.background = hover; btn.style.color = '#fff'; });
    btn.addEventListener('mouseleave', () => { btn.style.background = base; btn.style.color = 'rgb(191,213,255)'; });
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) btn.addEventListener(t, (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (hud._presetOpen) closePresets(); else openPresets(btn); });
    // its key (default Alt+C, Controls › Tanki Tweaks) as a label like the game's "C" on the create button. The game
    // draws that box through its surroundings (a copy loses it), so the label takes over the C's computed look.
    const letter = [...cell.querySelectorAll('*')].find((x) => !x.children.length && x.textContent.trim() === 'C');
    let gameKey = letter;
    for (let el = letter; el && el !== cell; el = el.parentElement) {
      const bg = getComputedStyle(el).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') { gameKey = el; break; }
    }
    if (gameKey) {
      const k = document.createElement('span');
      k.textContent = keyText(ownKey('presetsKey', PRESETS_KEY));
      k.style.cssText = 'position:absolute;margin:0;white-space:nowrap;box-sizing:border-box;display:flex;align-items:center;justify-content:center';
      btn.append(k);
      btn._key = k;
      btn._gameKey = gameKey;
    }
    document.body.append(btn);
  }
  {
    const look = { opacity: cover === 'dim' ? '.35' : '', filter: layer && cover !== 'dim' ? 'brightness(.65)' : '', pointerEvents: layer ? 'none' : '' };
    for (const k in look) if (btn.style[k] !== look[k]) btn.style[k] = look[k];
  }
  // the label: the game's "C" look (box, letter, font) at the same spot as in its button, a fifth smaller
  // ("Alt+C" is much wider than "C": at full size it reached down onto the icon). Its text follows the key setting
  // (no key: no label).
  if (btn._key) {
    const kt = keyText(ownKey('presetsKey', PRESETS_KEY));
    if (btn._key.textContent !== kt) btn._key.textContent = kt;
    const d = kt ? 'flex' : 'none';
    if (btn._key.style.display !== d) btn._key.style.display = d;
  }
  if (btn._key && btn._gameKey && btn._gameKey.isConnected) {
    const gr = btn._gameKey.getBoundingClientRect();
    const gs = getComputedStyle(btn._gameKey);
    const ls = letter0(btn._gameKey);
    const kh = Math.round(gr.height * 0.8);
    const look = { left: `${Math.round(gr.left - r.left)}px`, top: `${Math.round(gr.top - r.top)}px`, height: `${kh}px`,
      minWidth: `${kh}px`, padding: `0 ${Math.max(3, Math.round(kh * 0.22))}px`, background: gs.backgroundColor,
      borderRadius: gs.borderRadius, color: ls.color, fontFamily: ls.fontFamily, fontSize: `${(parseFloat(ls.fontSize) * 0.8).toFixed(2)}px`,
      fontWeight: ls.fontWeight, letterSpacing: ls.letterSpacing };
    for (const x in look) if (btn._key.style[x] !== look[x]) btn._key.style[x] = look[x];
  }
  // right above the create button, as wide and as tall as it
  const fs = parseFloat(getComputedStyle(cell).fontSize) || 16;
  const h = Math.round(r.height);
  const want = { left: `${Math.round(r.left)}px`, top: `${Math.round(r.top - h)}px`, width: `${Math.round(r.width)}px`, height: `${h}px`, fontSize: `${fs}px` };
  for (const k in want) if (btn.style[k] !== want[k]) btn.style[k] = want[k];
  // icon and word clear of the label: moved down as far as needed (padding on top shifts the centred
  // column by half of it), never past the button's bottom edge
  if (btn._key && btn._key.isConnected && btn._icon && btn._word) {
    const pad = parseFloat(btn.style.paddingTop) || 0;
    const kr = btn._key.getBoundingClientRect(), br = btn.getBoundingClientRect();
    const iconTop = btn._icon.offsetTop + br.top - pad / 2;
    const wordBottom = btn._word.offsetTop + btn._word.offsetHeight + br.top - pad / 2;
    // (a gap of 3px)
    const need = kr.bottom + 3 - iconTop;
    const room = br.bottom - 4 - wordBottom;
    const shift = Math.max(0, Math.min(need, room));
    const p = `${Math.round(shift * 2)}px`;
    if (btn.style.paddingTop !== p) btn.style.paddingTop = p;
  }
  presetFollow();
}
/*
 * The button checked every frame while it's there: the news window slides in without a DOM change or an animationend, so
 * the button stayed over it until the next tick (0.2.9). Ends when the button goes (covered: a page change brings it back).
 */
function presetFollow() {
  if (hud._presetRaf) return;
  hud._presetRaf = requestAnimationFrame(() => {
    hud._presetRaf = 0;
    if (!document.querySelector('[data-tk-presetbtn]')) return;
    try { presetButton(); } catch (e) { hud.warn('battle presets', e); }
  });
}
/*
 * Number keys (0.2.5, his design; setting numberKeys): 1-5 in the main menu (Quick battle, Pro battles, Modes, the event,
 * your Quick access favourite), 1-n on the Pro battles screen (its format cards, left to right) and on the Modes page
 * (its cards in reading order). Each shows its number at its top right, in the look of the game's key labels (copied
 * from the top bar's "F11" label), a touch smaller. Only when that screen is up and nothing covers it, never in a
 * battle (1-5 are the supplies there), never while typing or with one of the client's windows open.
 */
const FMT_CARD = '[class*="ScrollingCardsComponentStyle-cardName"]';
function numKeyLook() {
  if (hud._numLook) return hud._numLook;
  const cell = accFullscreenCell();
  const txt = cell && [...cell.querySelectorAll('*')].find((x) => !x.children.length && x.textContent.trim() === 'F11');
  let box = txt;
  for (let el = txt; el && el !== cell; el = el.parentElement) {
    const bg = getComputedStyle(el).backgroundColor;
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') { box = el; break; }
  }
  if (!box) return null; // (until the top bar has shown once)
  const bs = getComputedStyle(box), ts = getComputedStyle(txt), h = box.getBoundingClientRect().height;
  hud._numLook = { bg: bs.backgroundColor, color: ts.color, radius: bs.borderRadius, font: ts.fontFamily, weight: ts.fontWeight, h: Math.max(14, Math.round(h * 0.85)), fs: parseFloat(ts.fontSize) * 0.85 };
  return hud._numLook;
}
/** The number label on `host` (top right; inline at the end for a row), or removed with n = null. */
function numBadge(host, n, inline = false) {
  let b = host.querySelector(':scope > [data-tk-numkey]');
  if (n == null || settings.numberKeys === false) { if (b) b.remove(); return; }
  const L = numKeyLook();
  if (!L) return;
  if (!b) {
    b = document.createElement('span');
    b.setAttribute('data-tk-numkey', '');
    if (!inline && getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.append(b);
  }
  if (b.textContent !== String(n)) b.textContent = String(n);
  const css = `${inline ? 'margin-left:auto;' : 'position:absolute;top:.45em;right:.45em;'}z-index:3;flex:none;display:flex;align-items:center;justify-content:center;box-sizing:border-box;`
    + `pointer-events:none;height:${L.h}px;min-width:${L.h}px;padding:0 ${Math.round(L.h * 0.25)}px;background:${L.bg};color:${L.color};border-radius:${L.radius};`
    + `font-family:${L.font};font-weight:${L.weight};font-size:${L.fs.toFixed(1)}px;line-height:1;text-shadow:none;letter-spacing:0`;
  if (b._css !== css) { b._css = css; b.style.cssText = css; }
}
/** What the number keys reach right now: [{ n, el (what to click) }] for the screen that's up, or null. */
function numKeyTargets() {
  if (settings.numberKeys === false || accInBattle()) return null;
  // (the Pro battles screen: its format cards, left to right; a card = the block around one name with its CHOOSE)
  const names = [...document.querySelectorAll(FMT_CARD)].filter((x) => x.getClientRects().length);
  if (names.length) {
    const cards = names.map((nm) => {
      let card = nm;
      while (card.parentElement && card.parentElement.querySelectorAll(FMT_CARD).length === 1) card = card.parentElement;
      return card;
    }).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    const r0 = cards[0].getBoundingClientRect();
    if (coverAt(cards[0], r0) === 'free') {
      return cards.map((card, i) => ({ n: i + 1, host: card, el: card.querySelector('[class*="ScrollingCardsComponentStyle-selectCard"]') || card }));
    }
    return null;
  }
  // (the Modes page: its cards in reading order)
  const modes = [...document.querySelectorAll(MODE_CARD)].filter((x) => x.getClientRects().length);
  if (modes.length) {
    const pos = (c) => c.getBoundingClientRect();
    modes.sort((a, b) => (Math.abs(pos(a).top - pos(b).top) > 20 ? pos(a).top - pos(b).top : pos(a).left - pos(b).left));
    if (coverAt(modes[0], pos(modes[0])) !== 'free') return null;
    return modes.map((card, i) => ({ n: i + 1, host: card, el: card }));
  }
  // (the main menu: the four tiles, then the favourite)
  const row = document.querySelector('[data-tk-playrow]');
  const block = document.querySelector(`.${MS}playButtonContainer`);
  if (!row || !block || row.style.visibility === 'hidden' || row.style.pointerEvents === 'none' || !row.getClientRects().length) return null;
  if (coverAt(block, block.getBoundingClientRect()) !== 'free') return null;
  const out = [];
  const order = ['quick', 'pro', 'modes', 'event'];
  for (const b of row.querySelectorAll(':scope > button[data-tk-tile]')) out.push({ n: order.indexOf(b.getAttribute('data-tk-tile')) + 1, host: b, el: b });
  const fav = document.querySelector('[data-tk-favgo]');
  if (fav && fav.getClientRects().length) out.push({ n: 5, host: fav, el: fav, inline: true });
  return out;
}
/** The number labels where they belong (listTick and right after page changes); gone elsewhere. */
function numKeyTick() {
  const t = numKeyTargets() || [];
  const keep = new Set(t.map((x) => x.host));
  for (const b of document.querySelectorAll('[data-tk-numkey]')) if (!keep.has(b.parentElement)) b.remove();
  for (const x of t) numBadge(x.host, x.n, !!x.inline);
}
// (the game scales its labels with the window: the copied look is taken again)
window.addEventListener('resize', () => { hud._numLook = null; });

/*
 * The lobby footer's four buttons (news, chat, friends, clan) on the battle list too (0.2.9, his wish; setting
 * listFooter): copied from the main menu (look and place, kept in hud._foot whenever the main menu shows them) and shown
 * at the same spot on the battle list (next to the create button), as long as the list is up and nothing covers it. A
 * click runs the game's own item (patch listFooter: window.__tkFooter = its MenuItems, window.__tkFooterF their field
 * names): canShow / enabled checked, loadData first and onClick once loaded, as the footer itself does. The friends button
 * shows its key (friendsKey, F) as a label like the game's key labels, on the main menu too.
 */
const FOOT_CLS = ['newsButton', 'chatButton', 'friendButton', 'clanButton'];
/** The icon inside a footer button: its svg / img, else its smallest drawn child (the label sits at its corner). */
function footIcon(host) {
  const pic = host.querySelector('svg, img');
  if (pic && pic.getBoundingClientRect().width) return pic;
  const pics = [...host.querySelectorAll('svg, img')];
  // (a picture still loading (slow internet): none yet; the smallest child was another part of the button, the label sat
  // beside the ring, 0.2.14. Only an img that hasn't loaded: a picture that is just never drawn (a hidden badge) made the
  // battle list's strip wait for ever)
  // (at most 5 s: an img that never loads)
  if (!host._tkSeen) host._tkSeen = Date.now();
  if (pics.some((p) => p.tagName === 'IMG' && !p.complete) && Date.now() - host._tkSeen < 5000) return null;
  let best = null, area = Infinity;
  for (const el of host.querySelectorAll('*')) {
    if (el.hasAttribute('data-tk-fkey') || el.textContent.trim()) continue; // (not a key label like the create button's "C")
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4 && r.width * r.height < area) { best = el; area = r.width * r.height; }
  }
  return best || host;
}
function keyBadge(host, text, attr) {
  let b = host.querySelector(`:scope > [${attr}]`);
  const L = text && numKeyLook();
  if (!L) { if (b) b.remove(); return; }
  if (!b) {
    b = document.createElement('span');
    b.setAttribute(attr, '');
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.append(b);
  }
  if (b.textContent !== text) b.textContent = text;
  // (at the icon's top right corner, overlapping it a little: the button's box is wider than its icon; a scaled
  // copy measures in screen px, the label sits in its own px)
  const icon = footIcon(host);
  if (!icon) { b.remove(); return; } // (back once its picture is drawn)
  const hr = host.getBoundingClientRect(), ir = icon.getBoundingClientRect();
  const k = host.offsetWidth ? hr.width / host.offsetWidth : 1;
  // (just right of the icon, not over it; raised half its height)
  // (the friends icon is a ring of dots: the label at one of its dots, at 45 degrees on the
  // ring's outer edge; ir = the icon's box, so the point is its centre + half its size times cos/sin 45)
  const cx = ir.left + ir.width / 2, cy = ir.top + ir.height / 2;
  // (0.2.9, his pick: the label's TOP left corner diagonally off the ring's BOTTOM right dot (45 degrees down right on its
  // outer edge); +2 px each way so its rounded corner doesn't sit on the dot)
  const left = Math.round((cx + ir.width * 0.354 - hr.left) / k + 2), top = Math.round((cy + ir.height * 0.354 - hr.top) / k + 2);
  const css = `position:absolute;left:${left}px;top:${top}px;z-index:3;display:flex;align-items:center;justify-content:center;`
    + `box-sizing:border-box;pointer-events:none;height:${L.h}px;min-width:${L.h}px;padding:0 ${Math.round(L.h * 0.25)}px;background:${L.bg};color:${L.color};`
    + `border-radius:${L.radius};font-family:${L.font};font-weight:${L.weight};font-size:${L.fs.toFixed(1)}px;line-height:1;text-shadow:none;letter-spacing:0`;
  if (b._css !== css) { b._css = css; b.style.cssText = css; }
}
/*
 * Round trips from the battle list's copies (0.2.9): the news window belongs to the main menu screen (from the battle list
 * its switch only showed the next time in the lobby): the copy goes to the main menu (the lobby's back step), opens it
 * there, and once it's closed again the battle list comes back. The clan page is a screen of its own whose back goes to
 * the main menu: arriving there from it, the battle list comes back. hud._footRet = { kind, at, phase, seen }; footerTick
 * runs it; given up after 10 min or in a battle.
 */
function footFromList(i) {
  const nav = window.__tkNav, store = lobbyStore();
  if (i === 0 && nav && store) {
    hud._footRet = { kind: 'news', at: Date.now(), phase: 'toMenu' };
    try { store.cas(nav.back()); } catch (e) { hud.warn('news from the battle list', e); hud._footRet = null; footRun(i); }
    return;
  }
  if (i === 3) hud._footRet = { kind: 'clan', at: Date.now(), phase: 'away' };
  footRun(i);
  if (i === 3) clanWatch();
}
/*
 * Clan trip from the battle list, back without the main menu (found 0.2.9 with a log of the game's screen state): on the
 * list the game is on "Lobby.Battles.List" (history [Lobby.Home]), the clan page "Lobby.Clans.Info" (history [Home,
 * Battles.List]); its back goes to Battles.List, whose list data was dropped meanwhile, so that screen steps back once
 * more, to "Lobby.Home" (history empty). Watched in the store every frame (not the page): the moment it's Lobby.Home
 * after a clan screen, the battle list opens (nav.list), before the main menu is drawn. Somewhere else (garage ...):
 * left alone.
 */
function gameScreen(store) {
  try {
    const f = store && store.bas_1;
    if (!f) return '';
    if (!hud._scrKey || !f[hud._scrKey] || !String(f[hud._scrKey]).startsWith('Screen(current=')) {
      hud._scrKey = Object.keys(f).find((k) => f[k] && typeof f[k] === 'object' && String(f[k]).startsWith('Screen(current=')) || null;
    }
    const scr = hud._scrKey && f[hud._scrKey];
    const cur = scr && Object.values(scr).find((v) => v && typeof v.m === 'function');
    return cur ? String(cur.m()) : '';
  } catch (e) { return ''; }
}
/*
 * The 2FA step ("Security code", screen Entrance.Login2FA) has no way back to the password form (0.2.15, his wish):
 * a "Back" link left in the row of the game's "Cannot enter" link, in its look. Click = the game's own back (the step
 * was pushed onto the screen stack: GoTo(Entrance.Login2FA, history)); still there 0.4 s later: the page starts again
 * (no login saved yet: the login screen).
 */
function loginBack() {
  try { loginFocus(); } catch (e) { hud.warn('login focus', e); }
  const nav = window.__tkNav, store = lobbyStore();
  let el = document.querySelector('[data-tk-2faback]');
  const input = store && nav && gameScreen(store) === 'Entrance.Login2FA'
    && [...document.querySelectorAll('input')].find((x) => x.offsetParent && !/^(hidden|checkbox|password)$/.test(x.type));
  if (!input) { if (el) el.remove(); return; }
  // (the code field gets the focus once per showing of the step: type the code right away, 0.2.15, his wish; the
  // form also has a hidden decoy text input: the code field is the one limited to 6)
  const code = document.querySelector('form input[maxlength="6"]') || input;
  if (hud._2faFocus !== code) {
    hud._2faFocus = code;
    const a = document.activeElement;
    if (!(a && a !== code && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.offsetParent)) { try { code.focus(); } catch (e) { /* */ } }
  }
  const ir = input.getBoundingClientRect();
  // ("Cannot enter": the lowest text under the field, within its width and 160 px)
  let link = null, lr = null;
  for (const x of document.querySelectorAll('body *')) {
    if (x.closest('[data-tk-2faback]') || ![...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = x.getBoundingClientRect();
    if (!r.width || r.top < ir.bottom || r.top > ir.bottom + 160 || r.left < ir.left - 4 || r.right > ir.right + 4) continue;
    if (!lr || r.top > lr.top) { link = x; lr = r; }
  }
  if (!link) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.setAttribute('data-tk-2faback', '');
    el.textContent = 'Back';
    el.style.cssText = 'position:fixed;z-index:2147483000;cursor:pointer;white-space:nowrap;';
    el.addEventListener('mouseenter', () => { el.style.textDecoration = 'underline'; });
    el.addEventListener('mouseleave', () => { el.style.textDecoration = ''; });
    el.addEventListener('click', () => {
      el.remove();
      const s = lobbyStore();
      try { s.cas(window.__tkNav.back()); } catch (e) { hud.warn('2FA back', e); }
      setTimeout(() => { if (gameScreen(lobbyStore()) === 'Entrance.Login2FA') location.reload(); }, 400);
    });
    document.body.append(el);
  }
  const cs = getComputedStyle(link);
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'color', 'lineHeight', 'letterSpacing']) if (el.style[k] !== cs[k]) el.style[k] = cs[k];
  const left = `${Math.round(ir.left)}px`, top = `${Math.round(lr.top)}px`;
  if (el.style.left !== left) el.style.left = left;
  if (el.style.top !== top) el.style.top = top;
}
window.addEventListener('resize', () => { try { if (document.querySelector('[data-tk-2faback]')) loginBack(); } catch (e) { /* next tick */ } });
/*
 * The login form (Entrance.LoginByPassword, 0.2.15, his wish): its first empty field (the name; after the 2FA step's
 * Back the password) gets the focus once per showing of the form: type right away. Not while another field has it.
 */
function loginFocus() {
  if (gameScreen(lobbyStore()) !== 'Entrance.LoginByPassword') { hud._loginFocus = null; return; }
  const vis = (x) => x && x.offsetParent;
  const name = [...document.querySelectorAll('form input:not([type=password]):not([type=hidden]):not([type=checkbox])')].find(vis);
  const pass = [...document.querySelectorAll('form input[type=password]')].find(vis);
  if (!name || hud._loginFocus === name) return;
  hud._loginFocus = name;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && vis(a)) return;
  const to = !name.value ? name : pass && !pass.value ? pass : null;
  if (to) { try { to.focus(); } catch (e) { /* */ } }
}
function clanWatch() {
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !store) return;
  const ret = hud._footRet;
  if (!ret || ret.kind !== 'clan') return;
  ret.watch = true;
  let seen = false, listSince = 0;
  const step = () => {
    if (hud._footRet !== ret || Date.now() - ret.at > 600000) return;
    const name = gameScreen(store);
    if (/^Lobby\.(Self)?Clans\./.test(name)) { seen = true; listSince = 0; } else if (seen && name === 'Lobby.Home') {
      hud._footRet = null;
      try { store.cas(nav.list()); } catch (e) { hud.warn('back to the battle list', e); }
      return;
    } else if (seen && name === 'Lobby.Battles.List') {
      // (passing through on the way back; if it stays, the list was there after all: done)
      if (!listSince) listSince = Date.now(); else if (Date.now() - listSince > 1500) { hud._footRet = null; return; }
    } else if (seen && name) { hud._footRet = null; return; } // (garage, friends ...: left alone)
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
/*
 * Any clan page opened from the battle list (0.2.18, his find: a player's name in the list > their clan > back landed
 * on the main menu): the same watch as the strip's clan button, started by the screen watch below when the list goes
 * straight to a clan screen (unless one runs already).
 */
/*
 * And from ANY screen (0.2.18, his wish: back always to the previous screen): the game's back from a screen opened over
 * the battle list lands on the list, finds its data dropped and steps back once more by itself, to Lobby.Home (the
 * official game does it too). Watched every frame: Lobby.Battles.List reached from another screen (not Home) and left
 * for Lobby.Home within 1.5 s with no click / key of yours in between = that second step: the list opens again. Going to
 * the main menu yourself (a click or key, or the list shown longer) is left alone.
 */
const screenWatch = { prev: '', listAt: 0, from: '', input: 0 };
for (const t of ['pointerdown', 'keydown']) window.addEventListener(t, () => { screenWatch.input = performance.now(); }, true);
(function screenStep() {
  try {
    const nav = window.__tkNav, store = nav ? lobbyStore() : null;
    const name = store ? gameScreen(store) : '';
    if (name && name !== screenWatch.prev) {
      const now = performance.now();
      if (name === 'Lobby.Battles.List' && screenWatch.prev && screenWatch.prev !== 'Lobby.Home') { screenWatch.listAt = now; screenWatch.from = screenWatch.prev; }
      else if (name === 'Lobby.Home' && screenWatch.prev === 'Lobby.Battles.List' && screenWatch.listAt && now - screenWatch.listAt < 1500
        && screenWatch.input < screenWatch.listAt && !(hud._footRet && hud._footRet.kind === 'clan') && !accInBattle()) {
        screenWatch.listAt = 0;
        try { store.cas(nav.list()); } catch (e) { hud.warn('back to the battle list', e); }
      } else if (name !== 'Lobby.Battles.List') screenWatch.listAt = 0;
      // (a clan page straight from the list: the strip's clan watch, which also catches a back that skips the list's frame)
      if (screenWatch.prev === 'Lobby.Battles.List' && /^Lobby\.(Self)?Clans\./.test(name) && !(hud._footRet && hud._footRet.kind === 'clan') && !accInBattle()) {
        hud._footRet = { kind: 'clan', at: Date.now(), phase: 'away' };
        clanWatch();
      }
      screenWatch.prev = name;
    }
  } catch (e) { /* next frame */ }
  requestAnimationFrame(screenStep);
}());
function footReturnTick() {
  const ret = hud._footRet;
  if (!ret) return;
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !store || accInBattle() || Date.now() - ret.at > 600000) { hud._footRet = null; return; }
  const play = document.querySelector(`.${MS}playButtonContainer`);
  const menuFree = !!play && play.getClientRects().length > 0 && coverAt(play, play.getBoundingClientRect()) === 'free';
  const toList = () => { hud._footRet = null; try { store.cas(nav.list()); } catch (e) { hud.warn('back to the battle list', e); } };
  if (ret.kind === 'news') {
    if (ret.phase === 'toMenu') {
      if (menuFree) { ret.phase = 'open'; ret.openAt = Date.now(); footRun(0); return; }
      // (the list opened from another screen (Pro battles ...): one back step lands there; up to 3, 1.2 s apart)
      if ((ret.backs || 1) < 3 && Date.now() - (ret.backAt || ret.at) > 1200) {
        ret.backs = (ret.backs || 1) + 1; ret.backAt = Date.now();
        try { store.cas(nav.back()); } catch (e) { hud._footRet = null; }
      } else if ((ret.backs || 1) >= 3 && Date.now() - (ret.backAt || ret.at) > 3000) hud._footRet = null;
      return;
    }
    if (!menuFree) { ret.seen = true; return; } // (the news window over the main menu)
    if (ret.seen) toList(); // (closed again)
    else if (Date.now() - ret.openAt > 2500) hud._footRet = null; // (never showed: stays on the main menu)
    return;
  }
  // clan: away on its page, then the main menu (its back): the list again (only without the store watch, clanWatch)
  if (ret.watch) return;
  if (!menuFree) { ret.seen = true; return; }
  if (ret.seen || Date.now() - ret.at > 1500) toList();
}
function footRun(i) {
  const F = window.__tkFooterF, it = (window.__tkFooter || [])[i];
  if (!F || !it) return;
  try { if (typeof it[F.canShow] === 'function' && !it[F.canShow]()) return; } catch (e) { /* as shown */ }
  if (it[F.enabled] === false) return;
  const go = () => { try { it[F.onClick](); } catch (e) { hud.warn('footer button', e); } };
  const load = it[F.loadData], done = it[F.isLoaded];
  if (typeof load !== 'function') { go(); return; }
  try { load(); } catch (e) { /* the click still goes */ }
  const t0 = Date.now();
  const wait = () => {
    let ok = true;
    try { ok = typeof done !== 'function' || !!done(); } catch (e) { ok = true; }
    if (ok) go(); else if (Date.now() - t0 < 5000) setTimeout(wait, 100);
  };
  wait();
}
function footerTick() {
  try { footReturnTick(); } catch (e) { hud.warn('footer round trip', e); hud._footRet = null; }
  const fk = keyText(ownKey('friendsKey', FRIENDS_KEY));
  // the main menu: its own buttons; the friends one gets its key label; look and place copied
  const real = FOOT_CLS.map((c) => document.querySelector(`.FooterComponentStyle-${c}`));
  if (real[2] && real[2].getClientRects().length) keyBadge(real[2], fk, 'data-tk-fkey');
  // the game's own footer on the battle list (patch listFooterReal): placed like the copies were, no copies then
  const onList = document.querySelector(`.${PB}battlesContainer, .${PB}scrollBattlePick`);
  // (no battle list: the strip goes, and the game's footer is its own again. 0.2.15: nothing removed it; where the game
  // kept the footer's container into another screen, the strip's tab stayed on screen)
  if (!onList) {
    document.querySelectorAll('[data-tk-lfstrip]').forEach((x) => x.remove());
    document.querySelectorAll('[data-tk-lfoot]').forEach((x) => x.removeAttribute('data-tk-lfoot'));
  }
  if (onList && realListFooter(onList)) {
    const old = document.querySelector('[data-tk-footer]');
    if (old) old.remove();
    return;
  }
  colLine(null, null);
  if (!onList && real.every((el) => el && el.getClientRects().length)) {
    const rects = real.map((el) => el.getBoundingClientRect());
    const sig = `${innerWidth}x${innerHeight}|${rects.map((r) => `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}`).join('|')}`;
    if (!hud._foot || hud._foot.sig !== sig || Date.now() - hud._foot.at > 5000) {
      const items = real.map((el, i) => {
        const c = el.cloneNode(true);
        c.querySelectorAll('[data-tk-fkey], [data-tk-numkey]').forEach((x) => x.remove());
        c.removeAttribute('id');
        // (its text size where it sits: the copies sized themselves from the battle list's and came out bigger)
        const pcs = getComputedStyle(el.parentElement || el);
        // (where its icon starts inside it: the copies are placed by their icons)
        const ir = (footIcon(el) || el).getBoundingClientRect();
        return { clone: c, r: rects[i], iconDx: ir.left - rects[i].left, iconW: ir.width, fs: pcs.fontSize, lh: pcs.lineHeight, ff: pcs.fontFamily };
      });
      hud._foot = { sig, at: Date.now(), W: innerWidth, H: innerHeight, items };
    }
  }
  // the battle list (lobby, not covered): the copies at the same spot
  let box = document.querySelector('[data-tk-footer]');
  const list = document.querySelector(`.${PB}battlesContainer`) || document.querySelector(`.${PB}scrollBattlePick`);
  const show = settings.listFooter !== false && hud._foot && window.__tkFooter && window.__tkFooterF && !accInBattle()
    && list && list.getClientRects().length && coverAt(list, list.getBoundingClientRect()) === 'free'
    && !hud._histOpen && !document.querySelector('[data-tk-presets]');
  if (!show) { if (box) box.remove(); footPad(null, 0); return; }
  if (!box || box._sig !== hud._foot.sig) {
    if (box) box.remove();
    box = document.createElement('div');
    box.setAttribute('data-tk-footer', '');
    box._sig = hud._foot.sig;
    box.style.cssText = 'position:fixed;inset:0;z-index:5;pointer-events:none';
    // (a strip in the page's background behind the buttons: battle rows scrolling down there slide under it instead of
    // showing through the icons; it takes their clicks too)
    const strip = document.createElement('div');
    strip.setAttribute('data-strip', '');
    strip.style.cssText = 'position:absolute;pointer-events:auto';
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel']) strip.addEventListener(t, (e) => e.stopPropagation());
    box.append(strip);
    box._items = [];
    hud._foot.items.forEach((x, i) => {
      const w = document.createElement('div');
      w.style.cssText = `position:absolute;pointer-events:auto;transform-origin:0 0;font-size:${x.fs};line-height:${x.lh};font-family:${x.ff}`;
      const c = x.clone.cloneNode(true);
      w.append(c);
      for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) w.addEventListener(t, (e) => e.stopPropagation());
      w.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); footFromList(i); });
      box.append(w);
      box._items.push(w);
    });
    document.body.append(box);
  }
  // (the game scales its interface with the window: same height from the bottom, sizes along with the height; across:
  // the first icon as far right of the create button's border as the icons are from each other (news to chat), the
  // rest keep their spacing)
  const s = innerHeight / hud._foot.H;
  const its = hud._foot.items;
  const cell = createButtonCell();
  const cr = cell && cell.getBoundingClientRect();
  let x0 = its[0].r.left * s;
  if (cr && cr.width) {
    const iconGap = ((its[1].r.left + its[1].iconDx) - (its[0].r.left + its[0].iconDx + its[0].iconW)) * s;
    x0 = cr.right + Math.max(0, iconGap) - its[0].iconDx * s;
  }
  box._items.forEach((w, i) => {
    const r = its[i].r;
    const want = { left: `${Math.round(x0 + (r.left - its[0].r.left) * s)}px`, top: `${Math.round(innerHeight - (hud._foot.H - r.top) * s)}px`,
      width: `${Math.round(r.width)}px`, height: `${Math.round(r.height)}px`, transform: s === 1 ? '' : `scale(${s.toFixed(4)})` };
    for (const k in want) if (w.style[k] !== want[k]) w.style[k] = want[k];
    if (i === 2) keyBadge(w.firstChild, fk, 'data-tk-fkey');
  });
  // the strip: from the create button's right edge (else a gap left of the first button) to a gap past the last one,
  // as tall as the create button (else the buttons' height); the page's own background colour
  const strip = box.querySelector(':scope > [data-strip]');
  const b0 = box._items[0].getBoundingClientRect(), bN = box._items[box._items.length - 1].getBoundingClientRect();
  const iconGap = Math.max(0, ((its[1].r.left + its[1].iconDx) - (its[0].r.left + its[0].iconDx + its[0].iconW)) * s);
  const sx = cr && cr.width ? cr.right : b0.left - iconGap;
  const sy = cr && cr.height ? cr.top : Math.min(b0.top, bN.top) - iconGap / 2;
  const sh = cr && cr.height ? cr.height : Math.max(b0.bottom, bN.bottom) - sy + iconGap / 2;
  // (right end: the clan icon's right edge plus the same gap as on the left, not its wider click area)
  const last = its[its.length - 1];
  const iconRight = bN.left + (last.iconDx + last.iconW) * s;
  const bg = footPageBg(list);
  const sw = { left: `${Math.round(sx)}px`, top: `${Math.round(sy)}px`, width: `${Math.max(0, Math.round(iconRight + iconGap - sx))}px`,
    height: `${Math.round(sh)}px`, backgroundColor: bg.color, backgroundImage: bg.image, backgroundAttachment: 'fixed',
    backgroundSize: bg.size, backgroundPosition: bg.pos, backgroundRepeat: bg.repeat };
  for (const k in sw) if (strip.style[k] !== sw[k]) strip.style[k] = sw[k];
  // the list: as much room at its end as the strip covers of it, so its last battle can be scrolled above the strip
  footPad(list, sy);
}
/*
 * The battle list's news / chat / friends / clan buttons (0.2.13, his idea): the client's OWN strip right of the create
 * button, with copies of the game's footer buttons (its look, hover, notification dots, kept in step), a click on one =
 * a click on the game's button. The game's footer (patch listFooterReal) stays where the game puts it, unseen and
 * untouchable: its news window and clan dialog are drawn next to its bar, not in it, so they work as on the main menu.
 * (0.2.9-0.2.12 moved and clipped the game's own footer box: its layout and the corrections fought, the strip blinked
 * and shifted by a pixel.) The strip: from the sidebar column's right edge (snapped to the same pixel by the browser),
 * as tall as the create button and level with it, the page's background (rows slide under), the sidebar's grey line on
 * top and right, the top right corner rounded; a tab at its right end folds it to just the tab (closed each time the
 * battle list comes, his choice). -> false when there is no such footer (copies of the old kind then).
 */
function realListFooter(list) {
  const lf = [...document.querySelectorAll('.FooterComponentStyle-footer')].find((f) => f.parentElement && f.parentElement.contains(list));
  if (!lf || !lf.parentElement) return false;
  if (!document.getElementById('tk-lfoot-css')) {
    const st = document.createElement('style');
    st.id = 'tk-lfoot-css';
    // (out of the page's flow too, 0.2.14: unseen, it still took its room at the bottom of the screen: the battle preview
    // ended above it with a short player list (room for the game's version line) and reached the bottom with a long one:
    // the join buttons jumped; in the browser (no footer there) the preview always reaches the bottom)
    st.textContent = '[data-tk-lfoot]{visibility:hidden!important;pointer-events:none!important;position:absolute!important;left:0;bottom:0}'
      + '[data-tk-lfstrip]{position:absolute;box-sizing:border-box;overflow:hidden;pointer-events:none}'
      + '[data-tk-lfstrip]:not([data-ok]){visibility:hidden}'
      + '[data-tk-lfstrip][data-off],[data-tk-lfstrip][data-off] *{visibility:hidden!important;pointer-events:none!important}'
      // (open, it takes the mouse itself: its empty room let it through to the battles behind, one lit up, 0.2.13)
      + '[data-tk-lfstrip][data-open]{pointer-events:auto}'
      + '[data-tk-lfstrip][data-ok]{transition:width .25s ease}'
      + '[data-tk-lfstrip] > ul{position:absolute;margin:0;padding:0;transition:opacity .2s ease}'
      + '[data-tk-lfstrip]:not([data-open]) > ul{opacity:0;pointer-events:none!important}'
      + '[data-tk-lfstrip] li{pointer-events:auto}'
      + '[data-tk-lfstrip] li[data-tk-lfhide]{visibility:hidden!important;pointer-events:none!important}'
      + '[data-tk-lftab]{position:absolute;top:0;bottom:0;right:0;pointer-events:auto;cursor:pointer;display:flex;align-items:center;'
      + 'justify-content:center;background:rgba(255,255,255,.07);color:rgb(191,213,255);transition:background .12s,color .12s}'
      + '[data-tk-lftab]:hover{background:rgba(255,255,255,.15);color:#fff}'
      + '[data-tk-lftab] svg{width:62%;max-width:18px;height:auto;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round;transition:transform .25s ease}'
      + '[data-tk-lfstrip][data-open] [data-tk-lftab] svg{transform:rotate(180deg)}';
    document.head.append(st);
  }
  if (!lf.hasAttribute('data-tk-lfoot')) lf.setAttribute('data-tk-lfoot', '');
  const ul = lf.querySelector('ul');
  const btns = FOOT_CLS.map((c) => lf.querySelector(`.FooterComponentStyle-${c}`));
  // (the clan button comes only once the clan's data is there, up to a second after the others: placed without it, its
  // room kept free. The first two are needed (the gap between icons); not there yet: again next frame)
  // (and their pictures drawn: on a slow line they load late, the row was laid out from other parts of the buttons and
  // kept, 0.2.14)
  // (not ready: again next frame, up to 6 s (then the 1 s tick); one chain at a time. 0.2.14: 1 s before, and the create
  // button not laid out yet (the list coming in from a battle) waited for the 1 s tick: the strip came late)
  const later = () => {
    if (lf._tkRaf || (lf._tkWait = (lf._tkWait || 0) + 1) > 360) return true;
    lf._tkRaf = requestAnimationFrame(() => { lf._tkRaf = 0; try { realListFooter(list); } catch (e) { /* the 1 s tick goes on */ } });
    return true;
  };
  if (!ul || !btns[0] || !btns[1] || btns.some((b) => b && !footIcon(b))) return later();
  const cell = createButtonCell();
  const cr = cell && cell.getBoundingClientRect();
  if (!cr || !cr.width || !cr.height) return later();
  lf._tkWait = 0;
  // (the grey line right of the create button is the sidebar column's border: the strip starts at that column's right
  // edge, its line and colour copied)
  let edge = cr.right, line = null, lineEl = null;
  for (let el = cell, i = 0; el && el !== document.body && i < 8; el = el.parentElement, i++) {
    const r = el.getBoundingClientRect();
    if (r.width > innerWidth * 0.25 || r.left > cr.left + 2) break;
    if (r.right > edge) edge = r.right;
    const cs = getComputedStyle(el);
    if (!line && parseFloat(cs.borderRightWidth) > 0 && cs.borderRightStyle !== 'none') { line = `${cs.borderRightWidth} solid ${cs.borderRightColor}`; lineEl = el; }
  }
  if (line) hud._lfLine = line;
  line = hud._lfLine || '1px solid rgba(255,255,255,.15)';
  colLine(lf, lineEl);
  let strip = lf.parentElement.querySelector(':scope > [data-tk-lfstrip]');
  if (!strip) {
    strip = document.createElement('div');
    strip.setAttribute('data-tk-lfstrip', '');
    const tab = document.createElement('div');
    tab.setAttribute('data-tk-lftab', '');
    tab.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 5.5 15.5 12 9 18.5"/></svg>';
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) tab.addEventListener(t, (e) => e.stopPropagation());
    tab.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      strip._open = !strip._open;
      try { realListFooter(list); } catch (err) { /* the 1 s tick goes on */ }
    });
    strip.append(tab);
    // (a copied button pressed = the game's own pressed; the clan page's way back is watched as before)
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) strip.addEventListener(t, (e) => { if (e.target.closest('li')) e.stopPropagation(); });
    strip.addEventListener('click', (e) => {
      const li = e.target.closest('li');
      if (!li || !strip.contains(li)) return;
      e.preventDefault(); e.stopPropagation();
      const kind = FOOT_CLS.find((c) => li.classList.contains(`FooterComponentStyle-${c}`));
      const real = kind && lf.querySelector(`.FooterComponentStyle-${kind}`);
      if (!real) return;
      if (kind === 'clanButton') { hud._footRet = { kind: 'clan', at: Date.now(), phase: 'away' }; clanWatch(); }
      real.click();
    });
    lf.after(strip);
  }
  const open = !!strip._open;
  strip.toggleAttribute('data-open', open);
  // the copies: the game's button row as it is (its own size, so it lays out the same), rebuilt when it changes (a
  // notification dot, the clan button coming)
  const sig = ul.innerHTML.replace(/<span data-tk-fkey[^]*?<\/span>/g, '');
  let copy = strip.querySelector(':scope > ul');
  if (!copy || strip._sig !== sig) {
    strip._sig = sig;
    const c = ul.cloneNode(true);
    c.removeAttribute('style');
    c.querySelectorAll('[data-tk-fkey],[data-tk-numkey]').forEach((x) => x.remove());
    if (copy) copy.replaceWith(c); else strip.prepend(c);
    copy = c;
    strip._placedKey = '';
  }
  // geometry: from the game's (unseen, unmoving) row; measured anew only when the window's size changes or the row was
  // rebuilt (copies measured on screen would move with a hovered icon's animation)
  // (in a battle (its battle list from the pause menu) only the friends button: news, chat and clan do nothing there,
  // 0.2.14, his wish)
  let only = false;
  try { only = accInBattle() && !!btns[2]; } catch (e) { only = false; }
  const key = `${innerWidth}x${innerHeight}|${cr.left.toFixed(2)},${cr.top.toFixed(2)},${cr.height.toFixed(2)}|${edge.toFixed(2)}|${only}`;
  if (strip._placedKey !== key) {
    const ur = ul.getBoundingClientRect();
    const icons = btns.map((b) => (b ? footIcon(b).getBoundingClientRect() : null));
    const gap = Math.max(0, icons[1].left - icons[0].right);
    const step = icons[1].left - icons[0].left;
    let li = 3;
    while (!icons[li]) li--;
    const first = only ? 2 : 0; // (the icon at the strip's start)
    const lastRight = only ? icons[2].width : icons[li].right + (3 - li) * step - icons[0].left; // (from the first shown icon's left)
    const tabW = Math.max(14, Math.round(Math.min(gap * 0.8, cr.height * 0.28)));
    const bw = parseFloat(line) || 1;
    const rad = `${Math.max(6, Math.round(cr.height * 0.1))}px`;
    const op = strip.offsetParent;
    const pr = op ? op.getBoundingClientRect() : { left: 0, top: 0 };
    const W = Math.round(gap + lastRight + gap) + tabW + bw;
    strip._geo = { W, tabW, bw };
    const st = { left: `${edge - pr.left + (strip._fx || 0)}px`, top: `${cr.top - pr.top + (strip._fy || 0)}px`, height: `${cr.height}px`,
      borderTop: line, borderRight: line, borderTopRightRadius: rad, backgroundColor: '', backgroundImage: '' };
    const bg = footPageBg(list);
    Object.assign(st, { backgroundColor: bg.color, backgroundImage: bg.image, backgroundAttachment: 'fixed', backgroundSize: bg.size,
      backgroundPosition: bg.pos, backgroundRepeat: bg.repeat });
    for (const k in st) if (strip.style[k] !== st[k]) strip.style[k] = st[k];
    // the copied row: as wide as the game's; its news icon one gap right of the strip's edge, the icons centred on its height
    const cs = getComputedStyle(ul);
    copy.style.width = `${ur.width}px`;
    copy.style.height = `${ur.height}px`;
    copy.style.display = cs.display;
    copy.style.left = `${gap - (icons[first].left - ur.left)}px`;
    for (const l of copy.querySelectorAll(':scope > li')) l.toggleAttribute('data-tk-lfhide', only && !l.matches('.FooterComponentStyle-friendButton') && !l.querySelector('.FooterComponentStyle-friendButton'));
    copy.style.top = `${(cr.height - bw) / 2 - (icons[0].top + icons[0].height / 2 - ur.top)}px`;
    const tab = strip.querySelector('[data-tk-lftab]');
    tab.style.width = `${tabW}px`;
    if (btns[2]) {
      const f = copy.querySelector('.FooterComponentStyle-friendButton');
      if (f) keyBadge(f, keyText(ownKey('friendsKey', FRIENDS_KEY)), 'data-tk-fkey');
    }
    // (checked where it really is: the container's edge can shift it; the difference kept as a correction)
    const sr = strip.getBoundingClientRect();
    const dx = edge - sr.left, dy = cr.top - sr.top;
    if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1) {
      strip._fx = (strip._fx || 0) + dx; strip._fy = (strip._fy || 0) + dy;
      strip.style.left = `${edge - pr.left + strip._fx}px`;
      strip.style.top = `${cr.top - pr.top + strip._fy}px`;
    }
    strip._placedKey = key;
  } else {
    // (placed: still where it belongs? A correction measured while the game animated the lobby in kept the strip off by
    // that much (his find, 0.2.17: shifted left over the create button until F5). More than 1 px off: placed anew, the
    // correction measured again)
    const sr = strip.getBoundingClientRect();
    if (Math.abs(sr.left - edge) > 1 || Math.abs(sr.top - cr.top) > 1) {
      strip._fx = 0; strip._fy = 0; strip._placedKey = '';
      try { realListFooter(list); } catch (e) { /* the next tick */ }
      return true;
    }
  }
  const g = strip._geo;
  const w = `${open ? g.W : g.tabW + g.bw}px`;
  if (strip.style.width !== w) strip.style.width = w;
  // (unseen while the list itself isn't shown: still on the page but not displayed, or a battle over the lobby)
  let off = !list.getClientRects().length;
  try { off = off || (accInBattle() && !hud._blOn); } catch (e) { /* as it is */ }
  strip.toggleAttribute('data-off', off);
  if (!strip.hasAttribute('data-ok')) requestAnimationFrame(() => strip.setAttribute('data-ok', ''));
  // the list: room at its end only for what the game's layout cuts off; the open strip simply covers the list (his
  // choice, 0.2.13: the room for it made the list longer the moment it opened)
  footPad(list, Infinity);
  return true;
}
/*
 * The sidebar's grey line beside the create button, on down to the screen's bottom (0.2.12): the game's column (and its
 * border line) ends ~32 px above it, where its own footer bar used to start; on the battle list the footer is the
 * client's strip now and that bit stayed empty. A copy of the column's box (same left, width, border) right under it, in
 * the footer's container after the footer (game windows still go over it): the browser puts its line on the very pixel
 * of the game's (drawn inside the strip, half a pixel off, it came out blurred to half its brightness).
 */
function colLine(lf, col) {
  let el = document.querySelector('[data-tk-colline]');
  const r = col && lf && lf.parentElement ? col.getBoundingClientRect() : null;
  if (!r || r.bottom >= innerHeight - 0.5) { if (el) el.remove(); return; }
  if (!el || el.parentElement !== lf.parentElement) {
    if (el) el.remove();
    el = document.createElement('div');
    el.setAttribute('data-tk-colline', '');
    lf.after(el);
  }
  const op = el.offsetParent;
  const pr = op ? op.getBoundingClientRect() : { left: 0, top: 0 };
  const cs = getComputedStyle(col);
  const st = { position: 'absolute', pointerEvents: 'none', boxSizing: 'border-box', left: `${r.left - pr.left}px`, top: `${r.bottom - pr.top}px`,
    width: `${r.width}px`, height: `${innerHeight - r.bottom}px`, borderRight: `${cs.borderRightWidth} solid ${cs.borderRightColor}` };
  for (const k in st) if (el.style[k] !== st[k]) el.style[k] = st[k];
}
/**
 * The page's background behind the battle list, to copy onto the strip: the first ancestor drawing one (a picture /
 * gradient, else a colour; the colour alone came out black: the look is its gradient). Its picture is pinned to the
 * screen at that element's box (background-attachment fixed), so the strip shows exactly the part it covers.
 */
function footPageBg(list) {
  for (let el = list; el && el !== document.documentElement; el = el.parentElement) {
    const cs = getComputedStyle(el);
    const img = cs.backgroundImage && cs.backgroundImage !== 'none';
    const col = cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
    if (!img && !col) continue;
    const r = el.getBoundingClientRect();
    // (found 0.2.9: a full-screen div.-container with radial-gradient(rgb(32,48,64), rgb(3,8,13)), no colour of its own)
    return { color: col ? cs.backgroundColor : 'transparent', image: img ? cs.backgroundImage : 'none',
      size: img ? `${Math.round(r.width)}px ${Math.round(r.height)}px` : 'auto', pos: img ? `${Math.round(r.left)}px ${Math.round(r.top)}px` : '0px 0px',
      repeat: img ? 'no-repeat' : 'repeat' };
  }
  return { color: 'rgb(10,17,25)', image: 'none', size: 'auto', pos: '0px 0px', repeat: 'repeat' };
}
/**
 * Room at the end of the battle list (list view) down to `stripTop`: an empty block after the rows INSIDE their own
 * scrolling box (the game's table body, the rows' nearest scrolling box), as tall as the part of it the strip covers
 * (+8 px), as a ::after (no element of ours among the game's rows); none with the strip closed / gone (list null).
 * Not padding on the rows box around it (0.2.9-0.2.11): that made the whole screen taller, not the scrolling longer:
 * the create button and "Choose a battle" moved with every open / close and the strip no longer matched the button
 * (0.2.12). Never on a box that holds the sidebar too (it got shorter, 0.2.9). The tile view scrolls sideways: left alone.
 */
function footPad(list, stripTop) {
  const rows = list && list.classList.contains(`${PB}battlesContainer`) ? list : null;
  let sc = null;
  if (rows) {
    const f0 = blItems();
    const row0 = f0 && !f0.tiles && f0.items[0];
    for (let el = row0 ? row0.parentElement : null; el && el !== document.body; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll') { sc = el; break; }
    }
    if (sc && !rows.contains(sc)) sc = null;
  }
  const old = hud._footPadEl;
  if (old && old !== sc) { old.removeAttribute('data-tk-lfpad'); old.style.removeProperty('--tk-lfpad'); hud._footPadEl = null; }
  if (!sc) return;
  hud._footPadEl = sc;
  if (!document.getElementById('tk-lfpad-css')) {
    const st = document.createElement('style');
    st.id = 'tk-lfpad-css';
    // (last also when the map sort puts the rows in a flex order)
    st.textContent = '[data-tk-lfpad]::after{content:"";display:block;flex:none;order:2147483647;height:var(--tk-lfpad,0px);pointer-events:none}';
    document.head.append(st);
  }
  if (!sc.hasAttribute('data-tk-lfpad')) sc.setAttribute('data-tk-lfpad', '');
  // (the scrolling box reaches below what a box around it shows: the game's layout cut the last battle's bottom off even
  // scrolled to the end; that hidden part is room too, strip open or not, 0.2.13. Measured without the room itself:
  // the box's own size doesn't change with it)
  let visB = innerHeight;
  for (let el = sc.parentElement; el && el !== document.documentElement; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if (cs.overflowY !== 'visible' || cs.overflowX !== 'visible') visB = Math.min(visB, el.getBoundingClientRect().bottom);
  }
  const scB = sc.getBoundingClientRect().bottom;
  const hidden = Math.max(0, scB - visB);
  const covered = Math.max(0, Math.min(scB, visB) - stripTop);
  const want = hidden + covered > 0.5 ? `${Math.round(hidden + covered + (covered > 0 ? 8 : 2))}px` : '0px';
  if (sc.style.getPropertyValue('--tk-lfpad') !== want) sc.style.setProperty('--tk-lfpad', want);
}

/*
 * Friends list key (0.2.9, his wish; setting friendsKey, default F; Controls › Tanki Tweaks): opens the friends list as the
 * lobby footer's friends button does (patch friendsKey: window.__tkFriends()), on the main menu and on the battle list
 * (patch viewListL moved the battle preview's "View list" from F to L). Never in a battle (F = Drop Flag), while typing,
 * with a client window open or a game window over the screen.
 */
function friendsKeyScreen() {
  // (in a battle only over its battle list (pause menu): the battle is paused there, F isn't the flag drop; 0.2.14)
  if (typeof window.__tkFriends !== 'function' || (accInBattle() && !hud._blOn)) return false;
  if (hud._histOpen || hud._accOpen || document.querySelector('[data-tk-presets]')) return false;
  const shown = (el) => el && el.getClientRects().length && coverAt(el, el.getBoundingClientRect()) === 'free';
  return !!(shown(document.querySelector(`.${MS}playButtonContainer`)) || shown(document.querySelector(`.${PB}battlesContainer`))
    || shown(document.querySelector(`.${PB}scrollBattlePick`)));
}
window.addEventListener('keydown', (e) => {
  const k = ownKey('friendsKey', FRIENDS_KEY);
  if (keyWait || panel || editLayer || !wheelKeyIs(e, k) || e.repeat) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  let ok = false;
  try { ok = friendsKeyScreen(); } catch (err) { ok = false; }
  if (!ok) return;
  e.preventDefault(); e.stopImmediatePropagation();
  try { window.__tkFriends(); } catch (err) { hud.warn('friends key', err); }
}, true);

/*
 * Copy battle link key (0.2.9, his wish; setting copyLinkKey, default Ctrl+C; Controls › Tanki Tweaks): clicks the battle
 * preview's "Copy link" (the game's: it copies #/battle=<id> and shows LINK COPIED for 3 s). Its row is
 * BattleInfoComponentStyle-invite: Copy link first, Invite friends (the game's "I" label) second. Only while nothing of
 * the game lies over it (not even the lobby chat's grey layer, news ...), no client window is open and no text field has
 * the focus; selected text keeps its normal Ctrl+C. The key shows as a label right of COPY LINK, in the look of the row's
 * own "I" label.
 */
/*
 * The battle's pause menu keys (0.2.10, his wish): F = Invite friends, B = Battle list, labelled like the game's own P / I
 * (patch battleList passes the label as the item's hotKey text). The press runs the game's item (window.__tkPauseRun:
 * only if it's enabled and shown, like a click), while the pause menu itself is up and nothing covers it, no text field
 * has the focus and no client window is open.
 */
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || keyWait || panel || editLayer) return;
  const kind = Object.keys(PAUSE_KEYS).find((k) => PAUSE_KEYS[k].code === e.code);
  if (!kind || typeof window.__tkPauseRun !== 'function' || !accInBattle() || hud._blOn) return;
  if (kind === 'list' && !hud.battleListEnabled()) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  const menu = [...document.querySelectorAll('[class*="BattlePauseMenuComponentStyle-"]')].find((x) => x.getClientRects().length && x.getBoundingClientRect().width > 0);
  if (!menu || !freeAt(menu, menu.getBoundingClientRect())) return;
  const item = kind === 'invite' ? window.__tkPauseInvite : window.__tkPauseList;
  if (!item) return;
  e.preventDefault(); e.stopImmediatePropagation();
  try { window.__tkPauseRun(item); } catch (err) { hud.warn('pause menu key', err); }
}, true);

function copyLinkTarget() {
  for (const row of document.querySelectorAll('[class~="BattleInfoComponentStyle-invite"]')) {
    const el = row.firstElementChild;
    if (el && el.getClientRects().length) return { row, el };
  }
  return null;
}
function copyLinkUsable(t) {
  if (!t || (accInBattle() && !hud._blOn)) return false;
  if (panel || editLayer || hud._histOpen || hud._accOpen || document.querySelector('[data-tk-presets]')) return false;
  return freeAt(t.el, t.el.getBoundingClientRect());
}
function copyLinkBadge() {
  const t = copyLinkTarget();
  const old = document.querySelectorAll('[data-tk-copykey]');
  const host = t && t.el;
  for (const b of old) if (b.parentElement !== host) b.remove();
  const text = keyText(ownKey('copyLinkKey', COPY_LINK_KEY));
  let b = host && host.querySelector(':scope > [data-tk-copykey]');
  if (!host || !text) { if (b) b.remove(); return; }
  // (the look of the row's own key label, the "I" of Invite friends: its box with a background; else the top bar's)
  let look = null;
  const other = t.row.children[1];
  const leaf = other && [...other.querySelectorAll('*')].find((x) => !x.children.length && /^\S{1,6}$/.test(x.textContent.trim())
    && !x.closest('[data-tk-copykey]'));
  for (let el = leaf; el && el !== other; el = el.parentElement) {
    const bg = getComputedStyle(el).backgroundColor;
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') {
      const bs = getComputedStyle(el), ls = getComputedStyle(leaf);
      look = { bg: bs.backgroundColor, color: ls.color, radius: bs.borderRadius, font: ls.fontFamily, weight: ls.fontWeight,
        h: Math.round(el.getBoundingClientRect().height), fs: parseFloat(ls.fontSize) };
      break;
    }
  }
  if (!look) look = numKeyLook();
  if (!look) return;
  if (!b) {
    b = document.createElement('span');
    b.setAttribute('data-tk-copykey', '');
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.append(b);
  }
  if (b.textContent !== text) b.textContent = text;
  // (right of the text COPY LINK / LINK COPIED, centred on it: CSS anchor positioning, so the browser keeps it there when the
  // text changes; measured once a tick it jumped when COPY LINK turned into LINK COPIED and back)
  const txt = [...host.querySelectorAll('*')].find((x) => !x.children.length && x.textContent.trim() && !x.closest('[data-tk-copykey]')) || host;
  if (txt.style.getPropertyValue('anchor-name') !== '--tk-copylink') txt.style.setProperty('anchor-name', '--tk-copylink');
  const css = `position:absolute;position-anchor:--tk-copylink;left:calc(anchor(right) + ${Math.round(look.h * 0.45)}px);top:anchor(center);translate:0 -50%;`
    + 'z-index:3;display:flex;align-items:center;justify-content:center;box-sizing:border-box;'
    + `pointer-events:none;white-space:nowrap;height:${look.h}px;min-width:${look.h}px;padding:0 ${Math.round(look.h * 0.25)}px;background:${look.bg};`
    + `color:${look.color};border-radius:${look.radius};font-family:${look.font};font-weight:${look.weight};font-size:${look.fs.toFixed(1)}px;`
    + 'line-height:1;text-shadow:none;letter-spacing:0';
  if (b._css !== css) { b._css = css; b.style.cssText = css; }
}
window.addEventListener('keydown', (e) => {
  const k = ownKey('copyLinkKey', COPY_LINK_KEY);
  if (keyWait || !wheelKeyIs(e, k) || e.repeat) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  const sel = window.getSelection && window.getSelection();
  if (sel && String(sel).trim()) return; // (selected text: copied as usual)
  const t = copyLinkTarget();
  let ok = false;
  try { ok = copyLinkUsable(t); } catch (err) { ok = false; }
  if (!ok) return;
  e.preventDefault(); e.stopImmediatePropagation();
  try { t.el.click(); } catch (err) { hud.warn('copy link key', err); }
}, true);

/*
 * Esc ends a battle search (0.2.5, his wish; setting escCancel): while the game's search notice (Quick battle, an event,
 * any matchmaking mode: MatchmakingWaitComponentStyle, its cancelButton) shows on the main menu. main.js catches the
 * key before the page and before the browser (in fullscreen the browser would leave fullscreen on Esc) while this page
 * says so (tk:mm-search), and hands it back as tk:mm-esc. One of the game's screens open (garage ...): Esc stays the
 * game's (back); one of the client's windows open: Esc closes that first.
 */
function mmSearchTick() {
  const btn = document.querySelector('.MatchmakingWaitComponentStyle-cancelButton');
  const shows = !!btn && btn.getClientRects().length > 0 && getComputedStyle(btn).visibility !== 'hidden';
  const play = shows && document.querySelector(`.${MS}playButtonContainer`);
  const on = !!(shows && play && settings.escCancel !== false && coverAt(play, play.getBoundingClientRect()) === 'free');
  if (on !== !!hud._mmOn) { hud._mmOn = on; ipcRenderer.send('tk:mm-search', on); }
  // (the lock also while news / chat / friends / clan is open: Esc closes them, escCloseTarget)
  let closable = false;
  try { closable = !!hud._escHold || !!panel || !!escCloseTarget() || blEscOk(); } catch (e) { closable = !!hud._escHold; }
  mmEscLock(on || closable);
}
/*
 * In fullscreen the browser takes Esc for itself (leaves fullscreen) BEFORE main.js can catch it (0.2.5's first try:
 * the first Esc left fullscreen, the second ended the search). The Keyboard Lock API (made for games) hands a short Esc
 * to the page while the page holds it; holding Esc still leaves fullscreen. Held only while Esc should end a search,
 * and only in fullscreen (it does nothing outside it).
 */
/*
 * Esc closes the news window, the lobby chat, the friends list and the clan page (0.2.9, his wish), each the game's own
 * way: news = the footer's news button (it toggles, window.__tkFooter[0]), chat = a click on its ChatComponentStyle-
 * closeArea layer (it closes on a click outside), friends / clan = the game's back step (screens Lobby.Friends.* /
 * Lobby.Clans.* / Lobby.SelfClans.*; from the battle list, clanWatch brings the list back). Not in a battle, not with a
 * client window / F8 open (they take Esc themselves), not while typing (except in the chat itself). In fullscreen the
 * keyboard lock (mmEscLock) is held while one of them is open, else Esc would leave fullscreen first.
 */
function escCloseTarget() {
  // (in a battle only over its battle list: the footer opens news / chat / friends there too)
  if ((accInBattle() && !hud._blOn) || panel || editLayer || hud._histOpen || hud._accOpen || document.querySelector('[data-tk-presets]')) return null;
  const vis = (el) => !!el && el.getClientRects().length > 0;
  if (vis(document.querySelector('[class*="NewsComponentStyle-"]'))) return 'news';
  if (vis(document.querySelector('.ChatComponentStyle-closeArea'))) return 'chat';
  if (/^Lobby\.(Friends|Clans|SelfClans)\./.test(gameScreen(lobbyStore()))) return 'screen';
  return null;
}
function escClose(kind) {
  if (kind === 'news') {
    const F = window.__tkFooterF, it = (window.__tkFooter || [])[0];
    if (F && it && typeof it[F.onClick] === 'function') { it[F.onClick](); return true; }
    return false;
  }
  if (kind === 'chat') {
    const ca = document.querySelector('.ChatComponentStyle-closeArea');
    if (!ca) return false;
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) ca.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
    return true;
  }
  if (kind === 'screen') {
    const nav = window.__tkNav, store = lobbyStore();
    if (!nav || !store) return false;
    try { store.cas(nav.back()); return true; } catch (e) { return false; }
  }
  return false;
}
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const a = document.activeElement;
  const typing = a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  let kind = null;
  try { kind = escCloseTarget(); } catch (err) { kind = null; }
  if (!kind || (typing && !(kind === 'chat' && a.closest('[class*="ChatComponentStyle-"]')))) return;
  let done = false;
  try { done = escClose(kind); } catch (err) { hud.warn('Esc closes', err); }
  if (done) { e.preventDefault(); e.stopImmediatePropagation(); escHold(); }
}, true);
/*
 * An Esc the client used: the fullscreen keyboard lock stays until the key is let go (+ 0.3 s). Released at once (the
 * screen it was held for went away on the press), the browser took the still-held Esc and left fullscreen (0.2.10, back
 * to the battle from its list).
 */
function escHold() {
  hud._escHold = true;
  clearTimeout(hud._escHoldMax);
  hud._escHoldMax = setTimeout(escHoldEnd, 3000); // (no keyup seen: not forever)
}
function escHoldEnd() {
  clearTimeout(hud._escHoldMax);
  if (!hud._escHold) return;
  hud._escHold = false;
  try { mmSearchTick(); } catch (e) { /* next tick */ }
}
window.addEventListener('keyup', (e) => { if (e.key === 'Escape' && hud._escHold) setTimeout(escHoldEnd, 300); }, true);
// (the held key's repeats: not on to the screen that came back, e.g. the battle's pause menu)
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.repeat && hud._escHold) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
window.addEventListener('blur', () => { if (hud._escHold) escHoldEnd(); });
/*
 * Esc on the battle list opened from a battle (0.2.10, his wish): back to the battle (the client's "Back to the battle"),
 * in fullscreen too (the keyboard lock is held meanwhile, mmEscLock). Only with the list itself on top: news / chat /
 * friends over it close first (above), a game window over it (battle creation, a dialog) keeps the game's Esc; not while
 * typing (the link field empties itself) or with a client window open.
 */
function blEscOk() {
  if (!hud._blOn || !accInBattle() || panel || editLayer || wheelSt.el || hud._histOpen || hud._accOpen) return false;
  if (document.querySelector('[data-tk-presets], [data-tk-spotify], [data-tk-worldclock]:not([data-closing])')) return false;
  const list = [...document.querySelectorAll('.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick')].find((x) => x.getClientRects().length);
  return !!list && freeAt(list, list.getBoundingClientRect());
}
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  let ok = false;
  try { ok = blEscOk(); } catch (err) { ok = false; }
  if (!ok) return;
  e.preventDefault(); e.stopImmediatePropagation();
  escHold();
  try { hud.backToBattle(); } catch (err) { hud.warn('Esc back to the battle', err); }
}, true);
function mmEscLock(on) {
  const kb = navigator.keyboard;
  if (!kb || !kb.lock) return;
  const want = !!(on && document.fullscreenElement);
  if (want === !!hud._escLock) return;
  hud._escLock = want;
  if (!want) { try { kb.unlock(); } catch (e) { /* not held */ } return; }
  kb.lock(['Escape']).then(() => {
    if (!hud._escLockLogged) { hud._escLockLogged = true; ipcRenderer.send('tk:log', 'Esc ends the search: keyboard lock taken (fullscreen)'); }
  }).catch((e) => {
    hud._escLock = false;
    if (!hud._escLockLogged) { hud._escLockLogged = true; ipcRenderer.send('tk:log', `Esc ends the search: keyboard lock refused (${e && e.message})`); }
  });
}
// (fullscreen on / off: the lock follows)
document.addEventListener('fullscreenchange', () => { try { mmEscLock(!!hud._mmOn || !!hud._escHold || !!panel || !!escCloseTarget() || blEscOk()); } catch (e) { /* next change */ } });
// (which element the game puts into fullscreen: main.js puts it back after a reload; 0.2.5)
document.addEventListener('fullscreenchange', () => {
  try {
    const el = document.fullscreenElement;
    if (!el) return;
    const sel = el === document.documentElement ? 'html' : el.id ? `#${CSS.escape(el.id)}` : el === document.body ? 'body' : 'html';
    sessionStorage.setItem('tk-fs-el', sel);
  } catch (e) { /* the page itself then */ }
});
ipcRenderer.on('tk:mm-esc', () => {
  try {
    const clientOpen = panel || editLayer || wheelSt.el || hud._presetOpen || hud._accOpen
      || document.querySelector('[data-tk-worldclock]:not([data-closing]), [data-tk-hist], [data-tk-spotify]');
    if (clientOpen) {
      // (handed on as a key press: the client's windows close on Esc themselves)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      return;
    }
    const btn = document.querySelector('.MatchmakingWaitComponentStyle-cancelButton');
    if (btn) btn.click();
    mmSearchTick();
  } catch (e) { hud.warn('Esc ends the search', e); }
});
window.addEventListener('keydown', (e) => {
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  if (!m || e.repeat || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || keyWait) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  // (one of the client's own windows open: the keys stay theirs / the game's)
  if (panel || editLayer || hud._presetOpen || hud._accOpen || wheelSt.el || document.querySelector('[data-tk-hist], [data-tk-worldclock]:not([data-closing]), [data-tk-spotify]')) return;
  const t = numKeyTargets();
  const hit = t && t.find((x) => x.n === +m[1]);
  if (!hit) return;
  e.preventDefault(); e.stopImmediatePropagation();
  hit.el.click();
}, true);

/*
 * Ctrl+F: into the client's search field on screen (its text selected: typing replaces it). The first one that
 * shows and isn't under a window of the game: the presets panel's search, augments, garage items, the battle list's
 * link field, the main menu's. Not while typing in one of the game's own fields (chat ...).
 */
// (0.2.15: also the game's own friends list search: its shared search component inside the friends screen,
// FriendListComponentStyle-containerFriends > ... > SearchInputComponentStyle-searchInput > input; seen in his DOM)
const SEARCH_FIELDS = ['[data-tk-setsearch] input', '.tkp-search input', '[data-tk-asearch] input', '[data-tk-gsearch] input', '[data-tk-linkbox] input', '[data-tk-menulink] input',
  '.FriendListComponentStyle-containerFriends .SearchInputComponentStyle-searchInput input',
  '[class*="FriendRequestComponentStyle-"] .SearchInputComponentStyle-searchInput input',
  // (the pause menu's Invite friends screen in a battle: the same search, in its header)
  '.InvitationWindowsComponentStyle-header .SearchInputComponentStyle-searchInput input'];
function searchFieldOnScreen() {
  for (const sel of SEARCH_FIELDS) {
    for (const input of document.querySelectorAll(sel)) {
      const r = input.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || getComputedStyle(input).visibility === 'hidden') continue;
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const box = input.closest('[data-tk-asearch], [data-tk-gsearch], [data-tk-linkbox], [data-tk-menulink]') || input.parentElement;
      if (top && (box.contains(top) || top === input)) return input;
    }
  }
  return null;
}
window.addEventListener('keydown', (e) => {
  // (the key from the game's Controls settings, Tanki Tweaks: default Ctrl+F)
  const k = ownKey('searchKey', { code: 'KeyF', ctrl: true });
  if (!k || keyWait || e.code !== k.code || e.ctrlKey !== !!k.ctrl || e.altKey !== !!k.alt || e.shiftKey !== !!k.shift || e.metaKey) return;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !a.hasAttribute('data-tk-input')) return;
  // (a plain key, e.g. "/", still types in a field)
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !k.ctrl && !k.alt) return;
  const input = searchFieldOnScreen();
  if (!input) return;
  e.preventDefault(); e.stopImmediatePropagation();
  input.focus();
  input.select();
}, true);
// The presets key (default Alt+C; Controls › Tanki Tweaks) opens / closes the presets while the button is there
// (before the game: its own C would create). Not while typing in a field (Shift+C types a "C" there).
window.addEventListener('keydown', (e) => {
  const k = ownKey('presetsKey', PRESETS_KEY);
  if (!k || keyWait || e.repeat || e.code !== k.code || e.ctrlKey !== !!k.ctrl || e.altKey !== !!k.alt || e.shiftKey !== !!k.shift || e.metaKey) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName)) && !k.ctrl && !k.alt) return;
  const btn = document.querySelector('[data-tk-presetbtn]');
  if (!btn || settings.battlePresetsOn === false) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (hud._presetOpen) closePresets(); else openPresets(btn);
}, true);
/*
 * HUD wheel (0.2.5, his design): your picked HUD presets (F8 › Battle HUD, the wheel icon in the preset list; none by
 * default) on one key, default Alt+H (Controls › Tanki Tweaks). Tapped: the next HUD of the wheel at once (a short
 * note says which). Held (250 ms): a wheel in the middle of the screen with their names; the mouse points at one,
 * letting go of the key (or a click) switches to it; the middle or Esc keeps the current one. Switching turns the
 * custom battle interface on, like choosing a preset in F8.
 */
var HUD_WHEEL_KEY = { code: 'KeyH', alt: true };
var WHEEL_ICON = '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.6"/><path d="M12 3.5v6.1M12 14.4v6.1M3.5 12h6.1M14.4 12h6.1"/>';
function hudWheelIds() {
  const p = settings.presets || {};
  return (Array.isArray(settings.hudWheel) ? settings.hudWheel : []).filter((id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(p, id));
}
function wheelHint() {
  const n = hudWheelIds().length, k = keyText(ownKey('hudWheelKey', HUD_WHEEL_KEY)) || 'no key';
  return n ? `HUD wheel (${n}): ${k} tapped = next HUD, held = pick one with the mouse.`
    : `HUD wheel: add HUDs with the wheel icon in this list, then ${k} switches between them.`;
}
var wheelSt = { down: false, timer: 0, el: null, hover: -1, ids: [] };
function wheelApply(id) {
  const p = settings.presets[id];
  if (!p) return;
  settings.custom = true;
  settings.preset = id;
  presetUi.list = false;
  applyAll();
  if (panel) openMenu();
  toast(`HUD: ${p.name} (${BASE_LABEL[p.base] || p.base})`, 1500);
}
function wheelNext() {
  const ids = hudWheelIds();
  if (!ids.length) { toast('No HUDs in the wheel yet: add them in F8 › Battle HUD (wheel icon in the preset list)', 3000); return; }
  const at = settings.custom ? ids.indexOf(settings.preset) : -1;
  const id = ids[(at + 1) % ids.length];
  if (id === settings.preset && settings.custom) { toast(`Only one HUD in the wheel (${settings.presets[id].name})`, 2000); return; }
  wheelApply(id);
}
function wheelOpen() {
  const ids = hudWheelIds();
  if (!ids.length) { wheelNext(); return; }
  ensureHost();
  releaseMouse(); // (the game may hold the mouse for aiming: the pointer is needed here)
  wheelSt.ids = ids;
  wheelSt.hover = -1;
  const n = ids.length, R = 190, r0 = 66, mid = (R + r0) / 2; // (R: half the ring's CSS width, .tk-wheel .ring)
  const el = h('div', { class: 'tk-wheel' });
  const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ring.setAttribute('viewBox', `${-R} ${-R} ${2 * R} ${2 * R}`);
  ring.setAttribute('class', 'ring');
  const pt = (a, rad) => `${(Math.cos(a) * rad).toFixed(2)} ${(Math.sin(a) * rad).toFixed(2)}`;
  const step = (2 * Math.PI) / n;
  const sectors = ids.map((id, i) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    if (n === 1) {
      path.setAttribute('d', `M ${-R} 0 A ${R} ${R} 0 1 0 ${R} 0 A ${R} ${R} 0 1 0 ${-R} 0 M ${-r0} 0 A ${r0} ${r0} 0 1 1 ${r0} 0 A ${r0} ${r0} 0 1 1 ${-r0} 0 Z`);
      path.setAttribute('fill-rule', 'evenodd');
    } else {
      // (segment i centred on its label: the first at the top, then clockwise; a hair of a gap between them)
      const a0 = -Math.PI / 2 + (i - 0.5) * step + 0.012, a1 = -Math.PI / 2 + (i + 0.5) * step - 0.012, big = step > Math.PI ? 1 : 0;
      path.setAttribute('d', `M ${pt(a0, R)} A ${R} ${R} 0 ${big} 1 ${pt(a1, R)} L ${pt(a1, r0)} A ${r0} ${r0} 0 ${big} 0 ${pt(a0, r0)} Z`);
    }
    if (id === settings.preset && settings.custom) path.classList.add('cur');
    ring.append(path);
    return path;
  });
  el.append(ring);
  const labels = ids.map((id, i) => {
    const p = settings.presets[id], a = -Math.PI / 2 + i * step;
    const lab = h('div', { class: 'lab' + (id === settings.preset && settings.custom ? ' cur' : '') },
      h('b', {}, p.name), h('span', { class: `pbadge ${p.base}` }, BASE_LABEL[p.base] || p.base));
    lab.style.left = `calc(50% + ${(n === 1 ? 0 : Math.cos(a) * mid).toFixed(1)}px)`;
    lab.style.top = `calc(50% + ${(n === 1 ? -mid : Math.sin(a) * mid).toFixed(1)}px)`;
    el.append(lab);
    return lab;
  });
  const cTitle = h('small', {}, 'HUD'), cName = h('b', {}, settings.custom ? (cur().name || '') : "Game's own");
  const centre = h('div', { class: 'centre' }, cTitle, cName, h('i', {}, 'Esc: keep'));
  el.append(centre);
  const pickAt = (x, y) => {
    const b = ring.getBoundingClientRect(), dx = x - (b.left + b.width / 2), dy = y - (b.top + b.height / 2);
    if (Math.hypot(dx, dy) < r0 * (b.width / (2 * R))) return -1; // (the middle: keep the current one)
    if (n === 1) return 0;
    const a = (Math.atan2(dy, dx) + Math.PI / 2 + 2 * Math.PI + step / 2) % (2 * Math.PI);
    return Math.floor(a / step) % n;
  };
  const show = (i) => {
    wheelSt.hover = i;
    sectors.forEach((s, j) => s.classList.toggle('hov', j === i));
    labels.forEach((l, j) => l.classList.toggle('hov', j === i));
    const p = i >= 0 ? settings.presets[ids[i]] : null;
    cName.textContent = p ? p.name : (settings.custom ? (cur().name || '') : "Game's own");
    cTitle.textContent = p ? 'Switch to' : 'HUD';
  };
  // (outside the ring: nothing lit, a click there closes it like the middle)
  const outside = (x, y) => { const b = ring.getBoundingClientRect(); return Math.hypot(x - (b.left + b.width / 2), y - (b.top + b.height / 2)) > b.width / 2 + 8; };
  el.addEventListener('pointermove', (e) => show(outside(e.clientX, e.clientY) ? -1 : pickAt(e.clientX, e.clientY)));
  for (const t of ['pointerdown', 'mousedown', 'mouseup', 'pointerup', 'contextmenu', 'wheel']) el.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); });
  el.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    show(outside(e.clientX, e.clientY) ? -1 : pickAt(e.clientX, e.clientY));
    wheelClose(true); // (a HUD: switch to it; the middle or outside: keep the current one)
  });
  root.append(el);
  wheelSt.el = el;
}
function wheelClose(apply) {
  clearTimeout(wheelSt.timer);
  wheelSt.timer = 0;
  wheelSt.down = false;
  const el = wheelSt.el;
  wheelSt.el = null;
  if (!el) return;
  el.remove();
  const id = wheelSt.hover >= 0 ? wheelSt.ids[wheelSt.hover] : null;
  if (apply && id && !(id === settings.preset && settings.custom)) wheelApply(id);
}
function wheelKeyIs(e, k) {
  return !!k && e.code === k.code && e.ctrlKey === !!k.ctrl && e.altKey === !!k.alt && e.shiftKey === !!k.shift && !e.metaKey;
}
window.addEventListener('keydown', (e) => {
  if (wheelSt.el && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); wheelSt.hover = -1; wheelClose(false); return; }
  const k = ownKey('hudWheelKey', HUD_WHEEL_KEY);
  if (keyWait || !wheelKeyIs(e, k)) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName)) && !k.ctrl && !k.alt) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat || wheelSt.down) return; // (held: the key repeats; the wheel opens once, from the timer)
  if (wheelSt.el) { wheelSt.hover = -1; wheelClose(false); return; } // (pressed again while it's open: closes it)
  wheelSt.down = true;
  wheelSt.timer = setTimeout(() => { wheelSt.timer = 0; if (wheelSt.down) wheelOpen(); }, 250);
}, true);
window.addEventListener('keyup', (e) => {
  if (!wheelSt.down) return;
  const k = ownKey('hudWheelKey', HUD_WHEEL_KEY) || {};
  // (letting go of the key or of one of its modifiers ends it: Alt may come up first)
  const ended = e.code === k.code || (k.alt && e.key === 'Alt') || (k.ctrl && e.key === 'Control') || (k.shift && e.key === 'Shift');
  if (!ended) return;
  e.preventDefault(); e.stopImmediatePropagation();
  // (held long enough for the wheel: it stays open until a HUD is clicked, a click outside, Esc or the key again; 0.2.5)
  if (wheelSt.el) { wheelSt.down = false; return; }
  // (let go before the wheel came: a tap, the next HUD)
  clearTimeout(wheelSt.timer);
  wheelSt.timer = 0;
  wheelSt.down = false;
  try { wheelNext(); } catch (err) { hud.warn('HUD wheel', err); }
}, true);
/*
 * Hide / show the whole HUD (key hudHideKey, default V; Controls › Tanki Tweaks): in a battle every HUD part goes
 * (hud._allHidden: the HTML parts by CSS, the canvas ones through hidNow like a preset's hidden parts, laid out again
 * by a rebuild), the same key brings it back. Not saved: a new start shows the HUD. The chat shows while you type in it.
 */
function hudToggleAll(on) {
  hud._allHidden = on;
  document.documentElement.toggleAttribute('data-tk-hudoff', on);
  applyCss();
  for (const el of ELEMENTS) if (el.visibility) { try { hud.applyVisibility(el.id); } catch (e) { /* not there */ } }
  // (the centre dot: patch aimDot; the kill feed (patch battleLog) is an element with visibility above)
  for (const id of ['aimDot']) { try { hud.applyVisibility(id); } catch (e) { /* not there */ } }
  try { hud.requestRebuild(); } catch (e) { hud.warn('hide HUD rebuild', e); }
}
window.addEventListener('keydown', (e) => {
  const k = ownKey('hudHideKey', HUD_HIDE_KEY);
  // (while Alt turns the end screen's camera, the key works with Alt held too: Alt belongs to the camera then, 0.2.18, his wish)
  const hit = wheelKeyIs(e, k) || (!!k && !k.alt && e.altKey && orbitTurning()
    && wheelKeyIs({ code: e.code, ctrlKey: e.ctrlKey, altKey: false, shiftKey: e.shiftKey, metaKey: e.metaKey }, k));
  if (keyWait || panel || editLayer || !hit) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName))) return;
  if (!hud._allHidden && !accInBattle()) return;
  // (not in the end screen's last second: the game's own results look, everything shows)
  if (document.documentElement.hasAttribute('data-tk-endsolid')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  hudToggleAll(!hud._allHidden);
}, true);
window.addEventListener('keyup', (e) => {
  const k = ownKey('hudHideKey', HUD_HIDE_KEY);
  if (k && e.code === k.code && (hud._allHidden || accInBattle())) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
// (the window losing focus with the key held: nothing switches)
// (an open wheel stays: it closes only as above)
window.addEventListener('blur', () => { if (wheelSt.down && !wheelSt.el) { clearTimeout(wheelSt.timer); wheelSt.timer = 0; wheelSt.down = false; } });

/*
 * The presets: a panel in the middle of the screen (like Match history). A search field (name, map,
 * mode, type), cards one under the other (scrolls): the map's picture, the preset's name, a mode badge, type
 * and map, and the limits as the game's creation screen shows them (players, time, score, as icons);
 * a lock when private. A click on a card creates that battle; ✕ (on hover) deletes it (click twice).
 */
const PRESET_CSS = `
[data-tk-presets] { position: fixed; inset: 0; z-index: 2147480800; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.55);
  font-family: RubikRegular, sans-serif; color: #fff; font-size: 14px; opacity: 0; transition: opacity .18s ease; }
[data-tk-presets].tkp-in { opacity: 1; }
[data-tk-presets] * { box-sizing: border-box; }
.tkp-panel { width: min(640px, 92vw); max-height: 82vh; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  background: linear-gradient(180deg, #0d2230 0%, #07141c 100%); border: 1px solid rgba(255,255,255,.1); box-shadow: 0 20px 60px rgba(0,0,0,.65);
  translate: 0 10px; transition: translate .18s ease; }
/* (with an editor open the window may be taller: card + editor fit as a whole on smaller screens too, 0.2.15) */
.tkp-panel:has(.tkp-edit) { max-height: 94vh; }
[data-tk-presets].tkp-in .tkp-panel { translate: 0 0; }
.tkp-head { flex: none; display: flex; align-items: center; gap: 14px; padding: 14px 18px; border-bottom: 1px solid rgba(255,255,255,.08); }
.tkp-title { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 18px; letter-spacing: .05em; white-space: nowrap; }
.tkp-title span { width: 22px; height: 22px; color: rgb(191,213,255); display: flex; }
.tkp-search { flex: 1; display: flex; align-items: center; gap: 8px; padding: 0 10px; height: 34px; border-radius: 6px; border: 1px solid rgba(255,255,255,.18);
  background: rgba(0,0,0,.25); }
.tkp-search:focus-within { border-color: rgba(191,213,255,.6); }
.tkp-search svg { width: 16px; height: 16px; flex: none; color: rgba(255,255,255,.5); }
.tkp-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: #fff; font: inherit; }
.tkp-close { border: 0; background: transparent; color: rgba(255,255,255,.6); font-size: 20px; line-height: 1; cursor: pointer; padding: 2px 4px; border-radius: 4px; }
.tkp-close:hover { color: #fff; background: rgba(255,255,255,.08); }
.tkp-grid { flex: 1; overflow-y: auto; padding: 14px 16px 18px; display: grid; grid-template-columns: 1fr; gap: 8px; align-content: start;
  scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.2) transparent; }
.tkp-empty { grid-column: 1 / -1; padding: 50px 20px; text-align: center; color: rgba(255,255,255,.5); line-height: 1.5; }
.tkp-card { position: relative; display: flex; align-items: stretch; gap: 14px; padding: 8px; border-radius: 8px; cursor: pointer;
  background: rgba(255,255,255,.035); border: 1px solid rgba(255,255,255,.08); transition: border-color .12s, background .12s, box-shadow .12s; }
/* (hover grey, the selected one (arrow keys, Enter creates it) green: both looked the same, 0.2.17, his wish) */
.tkp-card:hover { background: rgba(255,255,255,.06); border-color: rgba(255,255,255,.32); }
.tkp-card.tkp-sel, .tkp-card.tkp-sel:hover { background: rgba(255,255,255,.06); border-color: rgba(118,255,51,.85); box-shadow: 0 0 0 1px rgba(118,255,51,.3); }
.tkp-card > .tkp-grip { flex: none; align-self: stretch; display: flex; align-items: center; margin: -8px -10px -8px -4px; padding: 0 4px; font-size: 15px;
  color: rgba(191,213,255,.3); cursor: grab; user-select: none; touch-action: none; }
.tkp-card > .tkp-grip:hover, .tkp-card.drag > .tkp-grip { color: #fff; }
.tkp-card.drag { z-index: 3; cursor: grabbing; background: #10283a; box-shadow: 0 10px 24px rgba(0,0,0,.55); }
.tkp-card.drag * { cursor: grabbing; }
.tkp-pic { flex: none; width: 136px; height: 77px; border-radius: 5px; background: #12293a center / cover no-repeat; border: 1px solid rgba(255,255,255,.08); }
.tkp-info { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 4px; }
.tkp-top { display: flex; align-items: center; gap: 8px; padding-right: 2.2em; }
.tkp-name { min-width: 0; font-weight: 700; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tkp-sub { font-size: 12px; color: rgba(255,255,255,.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tkp-mode { flex: none; padding: 1px 8px; border-radius: 99px; font-size: 11px; font-weight: 700; letter-spacing: .06em; color: rgb(191,213,255);
  background: rgba(191,213,255,.1); border: 1px solid rgba(191,213,255,.3); }
.tkp-lock { flex: none; width: 14px; height: 14px; color: rgb(255,204,0); }
.tkp-stats { display: flex; gap: 8px; margin-top: 2px; }
.tkp-stat { display: flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 99px; background: rgba(0,0,0,.3); font-weight: 700; font-size: 13px; }
.tkp-stat svg { width: 13px; height: 13px; color: rgb(191,213,255); }
.tkp-stat img { width: 16px; height: 16px; object-fit: contain; }
.tkp-stat.tkp-rk { min-width: 0; white-space: nowrap; }
.tkp-stat.tkp-rk span { overflow: hidden; text-overflow: ellipsis; }
.tkp-stat.tkp-rk b { font-weight: 400; color: rgba(255,255,255,.45); }
.tkp-stats { min-width: 0; }
.tkp-acts { position: absolute; top: 8px; right: 8px; display: flex; gap: 4px; visibility: hidden; }
.tkp-card:hover .tkp-acts, .tkp-acts.tkp-show { visibility: visible; }
.tkp-x { min-width: 30px; height: 28px; border: 0; border-radius: 5px; padding: 0 9px; cursor: pointer; background: rgba(255,255,255,.07); color: rgba(255,255,255,.65); font: inherit; font-size: 15px; }
.tkp-x:hover { color: #fff; background: rgba(255,255,255,.12); }
/* (on hover: edit in the cards' green frame colour, delete in red; 0.2.15, his wish) */
.tkp-x[data-edit] { transition: color .12s, background .12s; }
.tkp-x[data-edit]:hover { color: rgb(118,255,51); background: rgba(118,255,51,.14); }
.tkp-x[data-del] { transition: color .12s, background .12s; }
.tkp-x[data-del]:hover { color: rgb(255,110,110); background: rgba(255,90,90,.16); }
.tkp-x.tkp-sure { color: rgb(255,120,120); font-weight: 700; }
.tkp-card.tkp-editing { border-color: rgba(191,213,255,.6); border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
/* (a card being edited isn't a button: no green "press to create" look, no hand) */
.tkp-card.tkp-editing, .tkp-card.tkp-editing:hover, .tkp-card.tkp-editing.tkp-sel { cursor: default; background: rgba(255,255,255,.035);
  border-color: rgba(191,213,255,.6); box-shadow: none; }
.tkp-edit { margin-top: -9px; padding: 12px 14px 14px; border: 1px solid rgba(191,213,255,.6); border-top: 0; border-radius: 0 0 8px 8px; background: rgba(0,0,0,.22);
  display: flex; flex-direction: column; gap: 12px; cursor: default; }
.tkp-row { display: flex; gap: 10px; align-items: flex-end; }
.tkp-f { display: flex; flex-direction: column; gap: 4px; font-size: 11px; letter-spacing: .06em; color: rgba(255,255,255,.5); font-weight: 700; }
.tkp-f input { height: 32px; padding: 0 9px; border-radius: 5px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.3); color: #fff; font: inherit;
  font-size: 14px; font-weight: 400; letter-spacing: 0; outline: 0; }
.tkp-f input:focus { border-color: rgba(191,213,255,.7); }
.tkp-f.tkp-wide { flex: 1; }
.tkp-f.tkp-num input { width: 72px; text-align: center; }
.tkp-opts { display: grid; grid-template-columns: 1fr 1fr; grid-auto-flow: column; gap: 2px 18px; }
.tkp-opt { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 5px 2px; font-size: 13px; cursor: pointer;
  border-bottom: 1px solid rgba(255,255,255,.05); user-select: none; }
.tkp-sw { flex: none; position: relative; width: 34px; height: 18px; border-radius: 99px; background: rgba(255,255,255,.15); transition: background .15s; }
.tkp-sw::after { content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #cfd8e6; transition: left .15s, background .15s; }
.tkp-opt.tkp-on .tkp-sw { background: rgba(118,255,51,.35); }
.tkp-opt.tkp-on .tkp-sw::after { left: 18px; background: rgb(118,255,51); }
.tkp-opt.tkp-off { opacity: .35; cursor: help; }
.tkp-opt { position: relative; }
.tkp-why { position: fixed; z-index: 2147483000; max-width: 260px; padding: 6px 10px; border-radius: 6px; font: 12px/1.35 RubikRegular, sans-serif; box-sizing: border-box;
  color: #fff; background: #0a1a24; border: 1px solid rgba(255,204,0,.45); box-shadow: 0 6px 16px rgba(0,0,0,.55); pointer-events: none;
  opacity: 0; translate: 0 3px; transition: opacity .12s ease, translate .12s ease; }
.tkp-why.in { opacity: 1; translate: 0 0; }
.tkp-why.bad { border-color: rgba(255,102,102,.6); }
.tkp-btn.tkp-dis, .tkp-btn.tkp-dis:hover { opacity: .45; filter: grayscale(1) !important; cursor: default !important; }
.tkp-btn.tkp-bad, .tkp-split .tkp-btn.tkp-bad { opacity: .5; filter: none; background: rgb(255,90,90) !important; color: #fff !important; animation: tkp-shake .4s ease; }
@keyframes tkp-shake { 0%, 100% { translate: 0; } 20% { translate: -5px; } 40% { translate: 5px; } 60% { translate: -3px; } 80% { translate: 3px; } }
.tkp-btns { display: flex; justify-content: flex-end; gap: 8px; }
.tkp-btn { padding: 7px 16px; border-radius: 5px; border: 0; cursor: pointer; font: inherit; font-weight: 700; font-size: 13px; }
.tkp-btn.tkp-save { background: rgb(118,255,51); color: #08151d; }
.tkp-btn.tkp-cancel { background: rgba(255,255,255,.08); color: rgba(255,255,255,.8); }
.tkp-btn:hover { filter: brightness(1.12); }
.tkp-split { display: flex; width: 150px; }
.tkp-split .tkp-save { flex: 4; border-radius: 5px 0 0 5px; }
.tkp-split .tkp-plus { position: relative; flex: 1; padding: 7px 0; border-radius: 0 5px 5px 0; background: rgb(118,255,51); color: #08151d;
  border-left: 1px solid rgba(8,21,29,.35); font-size: 16px; line-height: 1; }
.tkp-plus[data-tip]:hover::after { content: attr(data-tip); position: absolute; right: 0; bottom: calc(100% + 8px); padding: 5px 9px; border-radius: 5px;
  white-space: nowrap; background: #0f2633; border: 1px solid rgba(255,255,255,.18); color: #fff; font-size: 12px; font-weight: 400;
  box-shadow: 0 6px 16px rgba(0,0,0,.5); pointer-events: none; }
.tkp-note { font-size: 11px; color: rgba(255,255,255,.45); }
.tkp-rank { display: flex; align-items: center; gap: 7px; width: 190px; height: 32px; padding: 0 9px 0 6px; border-radius: 5px; border: 1px solid rgba(255,255,255,.2);
  background: rgba(0,0,0,.3); color: #fff; font: inherit; font-size: 14px; font-weight: 400; letter-spacing: 0; cursor: pointer; text-align: left; }
.tkp-rank:hover, .tkp-rank.tkp-open { border-color: rgba(191,213,255,.7); }
.tkp-rank img, .tkp-rlist img { flex: none; width: 22px; height: 22px; object-fit: contain; }
.tkp-rank span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tkp-rank i { flex: none; font-style: normal; font-size: 10px; color: rgba(255,255,255,.5); }
.tkp-rlist { position: fixed; z-index: 2147483001; max-height: 260px; overflow-y: auto; padding: 4px; box-sizing: border-box; border-radius: 6px;
  background: #0a1a24; border: 1px solid rgba(191,213,255,.45); box-shadow: 0 10px 24px rgba(0,0,0,.6); font: 13px RubikRegular, sans-serif; color: #fff;
  scrollbar-width: thin; }
.tkp-rlist div { display: flex; align-items: center; gap: 8px; padding: 4px 8px; border-radius: 4px; cursor: pointer; white-space: nowrap; }
.tkp-rlist div:hover { background: rgba(191,213,255,.12); }
.tkp-rlist div.tkp-cur { background: rgba(118,255,51,.16); color: rgb(150,255,100); }
.tkp-modes { display: flex; gap: 4px; }
.tkp-mb { height: 32px; min-width: 42px; padding: 0 8px; border-radius: 5px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.3);
  color: rgba(255,255,255,.75); font: inherit; font-size: 12px; font-weight: 700; letter-spacing: .03em; cursor: pointer; }
.tkp-mb:hover { border-color: rgba(191,213,255,.7); color: #fff; }
.tkp-mb.on { border-color: rgba(118,255,51,.8); background: rgba(118,255,51,.14); color: rgb(150,255,100); cursor: default; }
.tkp-map, .tkp-row3 .tkp-rank { width: 100%; }
.tkp-row3 .tkp-f { flex: 1; min-width: 0; }
.tkp-map img { width: 40px !important; height: 24px !important; object-fit: cover !important; border-radius: 3px; }
.tkp-mlist img { width: 64px !important; height: 38px !important; object-fit: cover !important; border-radius: 4px; }
.tkp-mlist { max-height: 340px; padding-top: 0; scroll-padding-top: 40px; }
.tkp-mlist .tkp-ls { position: sticky; top: 0; z-index: 1; display: block; padding: 4px 0 4px; background: #0a1a24; cursor: default; }
.tkp-mlist .tkp-ls:hover { background: #0a1a24; }
.tkp-mlist .tkp-ls input { width: 100%; height: 28px; padding: 0 8px; border-radius: 4px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.3);
  color: #fff; font: inherit; outline: 0; box-sizing: border-box; }
.tkp-mlist .tkp-ls input:focus { border-color: rgba(191,213,255,.7); }
.tkp-mlist .tkp-none { color: rgba(255,255,255,.45); cursor: default; }
.tkp-mlist .tkp-none:hover { background: none; }
.tkp-rank:disabled { opacity: .5; cursor: default; border-color: rgba(255,255,255,.2); }
.tkp-name-in { flex: 0 1 15em; min-width: 0; height: 26px; padding: 0 7px; border-radius: 5px; border: 1px solid rgba(255,255,255,.25); background: rgba(0,0,0,.3);
  color: #fff; font: inherit; font-weight: 700; font-size: 16px; outline: 0; }
.tkp-name-in:focus { border-color: rgba(191,213,255,.7); }
.tkp-f input::placeholder { color: rgba(255,255,255,.35); }
.tkp-rlist div.tkp-hl { background: rgba(191,213,255,.16); }
.tkp-rlist div.tkp-cur.tkp-hl { background: rgba(118,255,51,.26); }
.tkp-row2 .tkp-f.tkp-num input { width: 58px; }
/* (hover, 0.2.15, his wish: a colour change and a little grow, no glow. The grow is more room around the text, not a
   scale: scaled text was drawn bolder and the browser switched between both looks. Save and + grow as one block; a
   calmer green than the game's bright one) */
.tkp-btn.tkp-save, .tkp-split .tkp-plus { background: rgb(96,214,44); }
.tkp-btns .tkp-btn { transition: background-color .15s ease, color .15s ease, padding .15s ease, margin .15s ease; }
.tkp-btns .tkp-btn:hover { filter: none; }
.tkp-btns > .tkp-btn:not(.tkp-dis):hover { padding: 8px 18px; margin: -1px -2px; }
.tkp-split { transition: width .15s ease, margin .15s ease; }
.tkp-split:not(:has(.tkp-dis)):hover { width: 156px; margin: -1px -3px; }
.tkp-split:not(:has(.tkp-dis)):hover .tkp-btn { padding-top: 8px; padding-bottom: 8px; }
.tkp-btns .tkp-btn.tkp-save:not(.tkp-dis):hover, .tkp-split .tkp-plus:hover { background: rgb(118,232,62); }
.tkp-btns .tkp-btn.tkp-cancel:hover { background: rgba(255,255,255,.16); color: #fff; }
.tkp-msg { flex: none; padding: 0 18px 12px; font-size: 12px; color: rgb(255,140,140); }
`;
const PRESET_STAT_ICON = {
  players: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="7.5" r="4.5"/><path d="M3.5 21c0-4.4 3.8-7.5 8.5-7.5s8.5 3.1 8.5 7.5z"/></svg>',
  time: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>',
  score: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 3h2v18H5zM8 4h11l-2.5 4L19 12H8z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 10V7.5a5 5 0 0 1 10 0V10h1.5v11h-13V10zm2.5 0h5V7.5a2.5 2.5 0 0 0-5 0z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>',
};
const presetLimit = (v) => (v == null || v === '' || v === '∞' || !+v ? '∞' : String(+v));
function openPresets() {
  closePresets();
  if (!document.getElementById('tk-preset-css')) { const st = document.createElement('style'); st.id = 'tk-preset-css'; st.textContent = PRESET_CSS; document.head.append(st); }
  hud._presetOpen = true;
  hud._presetSure = null;
  hud._presetQuery = '';
  hud._presetEdit = null;
  hud._presetSel = 0; // (the card the arrow keys are on: Enter creates it)
  // (in battle with mouse controls there'd be no pointer; the presets are a lobby thing anyway)
  const el = document.createElement('div');
  el.setAttribute('data-tk-presets', '');
  el.innerHTML = `<div class="tkp-panel"><div class="tkp-head"><div class="tkp-title"><span>${PRESET_ICON}</span>BATTLE PRESETS</div>`
    + `<label class="tkp-search">${PRESET_STAT_ICON.search}<input data-tk-input spellcheck="false" placeholder="Search presets (name, map, mode)"></label>`
    + '<button type="button" class="tkp-close">✕</button></div><div class="tkp-grid"></div><div class="tkp-msg"></div></div>';
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
  el.addEventListener('mousedown', (e) => { if (e.target === el) closePresets(); });
  el.querySelector('.tkp-close').addEventListener('click', closePresets);
  const input = el.querySelector('.tkp-search input');
  input.addEventListener('input', () => { hud._presetQuery = input.value; hud._presetSel = 0; renderPresets(); });
  // Enter: the selected one (arrow keys; the first found); Esc: clear the search, then close
  input._onEnter = () => { const list = presetFiltered(), it = list[Math.min(hud._presetSel || 0, list.length - 1)]; if (it) presetCreate(it.p); };
  input._onEscape = () => { if (input.value) { input.value = ''; hud._presetQuery = ''; renderPresets(); } else closePresets(); };
  hud._presetKeys = (e) => {
    // (an open rank list closes first)
    if (e.key === 'Escape' && document.querySelector('.tkp-rlist')) { e.stopPropagation(); e.preventDefault(); presetRankClose(); }
    else if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (input.value) input._onEscape(); else closePresets(); }
    else if (e.key === 'Enter' && (document.activeElement === input || !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test((document.activeElement || {}).tagName || ''))) { e.stopPropagation(); e.preventDefault(); input._onEnter(); }
    // (up / down through the cards, not while a preset is being edited: its fields)
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hud._presetEdit == null) {
      e.stopPropagation(); e.preventDefault();
      presetSelMove(e.key === 'ArrowDown' ? 1 : -1);
    }
    // (every other key stays away from the game while the presets are open, 0.2.15: its Shift joined the battle open
    // behind them (left team). The game listens on the window after this; F-keys pass. The client's own fields got
    // their keys already, its own lists listen here too)
    else if (!/^F\d+$/.test(e.key)) e.stopPropagation();
  };
  hud._presetKeysUp = (e) => { if (!/^F\d+$/.test(e.key)) e.stopPropagation(); };
  // (in the search field the client's text-field handler takes the keys first: arrows from there too)
  input._onKey = (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hud._presetEdit == null) { e.preventDefault(); presetSelMove(e.key === 'ArrowDown' ? 1 : -1); }
  };
  window.addEventListener('keydown', hud._presetKeys, true);
  window.addEventListener('keyup', hud._presetKeysUp, true);
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('tkp-in')));
  renderPresets();
  setTimeout(() => input.focus(), 0);
}
function closePresets() {
  hud._presetOpen = false;
  window.removeEventListener('keydown', hud._presetKeys, true);
  window.removeEventListener('keyup', hud._presetKeysUp, true);
  document.querySelectorAll('[data-tk-presets]').forEach((x) => { x.classList.remove('tkp-in'); x.style.pointerEvents = 'none'; setTimeout(() => x.remove(), 200); });
}
/** The presets matching the search (every word in name, map, mode or type), with their place in the list. */
function presetFiltered() {
  const words = String(hud._presetQuery || '').toLowerCase().split(/\s+/).filter(Boolean);
  return (settings.battlePresets || []).map((p, i) => ({ p, i })).filter(({ p }) => {
    const hay = `${p.label} ${p.mapName || ''} ${modeShort(p.mode)} ${p.mode || ''} ${p.formatName || 'pro'}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
function renderPresets(msg) {
  const el = document.querySelector('[data-tk-presets]:not([style*="pointer-events: none"])');
  if (!el) return;
  const grid = el.querySelector('.tkp-grid');
  const all = settings.battlePresets || [];
  const shown = presetFiltered();
  const api = window.__tkCreateApi && window.__tkCreateApi();
  const store = lobbyStore();
  grid.textContent = '';
  if (!shown.length) {
    grid.innerHTML = `<div class="tkp-empty">${all.length ? 'No preset matches the search.'
      : 'No presets yet.<br>Set up a battle in battle creation (+) and press <b style="color:#fff">Save preset</b> next to "All on / All off".'}</div>`;
  }
  for (const { p, i } of shown) {
    const card = document.createElement('div');
    card.className = 'tkp-card';
    card._tkI = i;
    let pic = null;
    try { pic = api && store ? api.image(store, p) : null; } catch (e) { /* no picture */ }
    const type = p.format && p.format !== 'NO_FORMAT' ? p.formatName : 'PRO battles';
    const priv = (p.options || []).some((o) => /private/i.test(o));
    const sure = hud._presetSure === i;
    // the map's picture small on the left, everything else to its right
    // (a grip to drag it into another place, 0.2.14, his wish: not while searching, only with more than one)
    const dragOk = all.length > 1 && !String(hud._presetQuery || '').trim();
    card.innerHTML = (dragOk ? '<span class="tkp-grip">⠿</span>' : '') + `<div class="tkp-pic"${pic ? ` style="background-image:url(&quot;${histEsc(pic)}&quot;)"` : ''}></div>`
      + `<div class="tkp-info"><div class="tkp-top"><div class="tkp-name">${histEsc(p.label)}</div>`
      + `<span class="tkp-mode">${histEsc(modeShort(p.mode) || p.mode || '')}</span>`
      + (priv ? `<span class="tkp-lock">${PRESET_STAT_ICON.lock}</span>` : '') + '</div>'
      + `<div class="tkp-sub">${histEsc([type, p.mapName].filter(Boolean).join(' · '))}</div>`
      + '<div class="tkp-stats">'
      + (() => { // players: per team in team modes ("4v4"), else all (DM)
        const teams = api && api.teams ? api.teams(p) : false, n = presetLimit(p.maxPlayers);
        return `<span class="tkp-stat">${PRESET_STAT_ICON.players}${histEsc(teams && n !== '∞' ? `${n}v${n}` : n)}</span>`;
      })()
      + `<span class="tkp-stat">${PRESET_STAT_ICON.time}${histEsc(presetLimit(p.timeLimit))}</span>`
      + `<span class="tkp-stat">${PRESET_STAT_ICON.score}${histEsc(presetLimit(p.scoreLimit))}</span>`
      // (who can join, 0.2.15, his wish: the range as the battle would get it (your rank now), pictures + names)
      + (() => {
        const rk = presetRanks(api, store, p);
        const lo = rk ? rk.min : +p.minRank || 0, hi = rk ? rk.max : +p.maxRank || 0;
        if (!lo || !hi) return '';
        const one = (r) => { const u = rankPicUrl(r); return `${u ? `<img src="${histEsc(u)}" alt="">` : ''}<span>${histEsc(presetRankName(api, r))}</span>`; };
        return `<span class="tkp-stat tkp-rk">${lo === hi ? one(lo) : `${one(lo)}<b>→</b>${one(hi)}`}</span>`;
      })()
      + '</div></div>'
      + `<div class="tkp-acts${sure || hud._presetEdit === i ? ' tkp-show' : ''}"><button type="button" class="tkp-x" data-edit>✎</button>`
      + `<button type="button" class="tkp-x${sure ? ' tkp-sure' : ''}" data-del>${sure ? 'Delete?' : '✕'}</button></div>`;
    
    if (hud._presetEdit === i) card.classList.add('tkp-editing');
    const grip = card.querySelector('.tkp-grip');
    if (grip) {
      grip.addEventListener('click', (e) => e.stopPropagation());
      grip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        grid.querySelectorAll('.tkp-edit').forEach((x) => x.remove()); // (an open editor closes: it hangs under its card)
        grid.querySelectorAll('.tkp-editing').forEach((x) => x.classList.remove('tkp-editing'));
        hud._presetEdit = null; hud._presetSure = null;
        listDrag(e, grid, card, grip, '.tkp-card', (cards) => {
          const list = settings.battlePresets || [];
          settings.battlePresets = cards.map((c) => list[c._tkI]).filter(Boolean);
          hud._presetSel = cards.indexOf(card);
          save();
          renderPresets();
        });
      });
    }
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-del]')) {
        // (Shift + click: gone at once, no "Delete?" first; 0.2.15, his wish)
        if (hud._presetSure === i || e.shiftKey) { settings.battlePresets = all.filter((_, j) => j !== i); save(); hud._presetSure = null; hud._presetEdit = null; }
        else hud._presetSure = i;
        renderPresets();
        return;
      }
      if (e.target.closest('[data-edit]')) { hud._presetEdit = hud._presetEdit === i ? null : i; hud._presetSure = null; hud._presetReveal = hud._presetEdit; renderPresets(); return; }
      // (a card being edited creates nothing, 0.2.15, his wish: only its edit / delete buttons act)
      if (hud._presetEdit === i) return;
      presetCreate(p);
    });
    grid.append(card);
    if (hud._presetEdit === i) grid.append(presetEditor(p, i, api, true, card));
  }
  el.querySelector('.tkp-msg').textContent = msg || '';
  // (an editor just opened: its card and the editor in view as a whole, the card's top first if both don't fit;
  // 0.2.15, his wish: it opened half outside the list)
  if (hud._presetReveal != null && hud._presetReveal === hud._presetEdit) {
    hud._presetReveal = null;
    requestAnimationFrame(() => {
      const ed = grid.querySelector('.tkp-edit'), cd = grid.querySelector('.tkp-card.tkp-editing');
      if (!ed || !cd) return;
      const g = grid.getBoundingClientRect(), top = cd.getBoundingClientRect().top - g.top - 6, bottom = ed.getBoundingClientRect().bottom - g.bottom + 6;
      const by = bottom > 0 ? Math.min(bottom, top) : top < 0 ? top : 0;
      if (by) grid.scrollBy({ top: by, behavior: 'smooth' });
    });
  }
  presetSelShow(true);
}
function presetSelMove(d) {
  const n = presetFiltered().length;
  if (!n) return;
  hud._presetSel = ((hud._presetSel || 0) + d + n) % n;
  presetSelShow();
}
/** The arrow keys' card marked (the hover look) and scrolled into view. */
function presetSelShow(quiet) {
  const cards = [...document.querySelectorAll('[data-tk-presets] .tkp-grid > .tkp-card')];
  if (!cards.length) return;
  hud._presetSel = Math.max(0, Math.min(hud._presetSel || 0, cards.length - 1));
  cards.forEach((c, n) => c.classList.toggle('tkp-sel', n === hud._presetSel));
  if (!quiet) cards[hud._presetSel].scrollIntoView({ block: 'nearest' });
}
/** A message in the presets panel's bottom line (without redrawing: an open editor keeps its entries). */
function presetMsg(text) {
  const m = document.querySelector('[data-tk-presets] .tkp-msg');
  if (m) m.textContent = text || '';
}
// battle options in a sensible order (the game's option names)
const PRESET_OPT_ORDER = ['Private', 'ClanBattle', 'AutoBalance', 'FriendlyFire', 'Bonuses', 'GoldBoxes', 'Upgrades', 'Devices', 'ReArmor',
  'Ultimates', 'Supplies', 'DependentCooldown', 'Nuclear', 'Drones', 'Grenades', 'ProtectionModules'];
const presetOptRank = (n) => { const i = PRESET_OPT_ORDER.indexOf(n); return i < 0 ? 100 : i; };
/** In a clan? (some battle options are for clan members only) */
function presetClan() {
  try { const nav = window.__tkNav, store = lobbyStore(); const me = nav && nav.me && store ? nav.me(store) : null; return !!(me && me.clan); } catch (e) { return false; }
}
/*
 * A preset's editor, under its row: name, players (per team in team modes, the map's maximum as the
 * limit), time, score (empty or ∞: no limit) and its options as switches: the game's names, and the
 * game's own rule which options show (by type, mode, clan and the options already on: they come and go
 * while you switch, as in battle creation; one that goes is switched off). Save keeps it; + saves a copy
 * under a new name. Map, mode and type: in battle creation (saved under the same name: replaced).
 */
/** A greyed-out option clicked: which option(s) to switch on for it, for 2.5 s above it. */
function presetWhy(row, o, ev) {
  document.querySelectorAll('.tkp-why').forEach((x) => x.remove());
  const n = o.needs || [];
  const q = (x) => `"${presetOptText(x)}"`;
  const list = n.length > 1 ? `${n.slice(0, -1).map(q).join(', ')} or ${q(n[n.length - 1])}` : n.length ? q(n[0]) : '';
  presetNote(row, list ? `Needs ${list} on.` : 'The game doesn’t offer this with the options on now.', ev ? ev.clientX - 14 : null);
}
/*
 * A short note floating over the page above `el` for 2.5 s (0.2.14, his wish: may stick out of the presets window):
 * starting at x (the pointer) or centred on el, inside the window, below el without room; goes when el goes.
 */
function presetNote(el, text, x0 = null, bad = false) {
  document.querySelectorAll('.tkp-why').forEach((x) => x.remove());
  const why = document.createElement('div');
  why.className = `tkp-why${bad ? ' bad' : ''}`;
  why.textContent = text;
  const r = el.getBoundingClientRect();
  document.body.append(why);
  const w = why.offsetWidth, hgt = why.offsetHeight;
  const x = Math.max(8, Math.min(innerWidth - w - 8, x0 != null ? x0 : r.left + r.width / 2 - w / 2));
  const y = r.top - hgt - 6 >= 8 ? r.top - hgt - 6 : r.bottom + 6;
  why.style.left = `${Math.round(x)}px`;
  why.style.top = `${Math.round(y)}px`;
  requestAnimationFrame(() => why.classList.add('in'));
  const gone = () => { why.classList.remove('in'); setTimeout(() => why.remove(), 150); };
  setTimeout(gone, 2500);
  const keep = setInterval(() => { if (!el.isConnected) { clearInterval(keep); gone(); } }, 200);
  setTimeout(() => clearInterval(keep), 2700);
}
/** Another preset (not number `except`) has this name already (any case)? */
function presetNameTaken(label, except = -1) {
  const n = String(label || '').trim().toLowerCase();
  return !!n && (settings.battlePresets || []).some((x, j) => j !== except && String((x && x.label) || '').trim().toLowerCase() === n);
}
/** "Name (2)", "(3)" ... the first one free (a name with a number counts on from its base). */
function presetFreeName(label) {
  const stem = String(label || '').trim().replace(/ (d+)$/, '');
  for (let k = 2; ; k++) if (!presetNameTaken(`${stem} (${k})`)) return `${stem} (${k})`;
}
/** A button pressed while its name is taken: red, a shake, the note above it. */
function presetNameBad(btn) {
  btn.classList.remove('tkp-bad');
  void btn.offsetWidth; // (the shake again on another press)
  btn.classList.add('tkp-bad');
  clearTimeout(btn._tkBad);
  btn._tkBad = setTimeout(() => btn.classList.remove('tkp-bad'), 700);
  presetNote(btn, 'Preset name already taken', null, true);
}
/*
 * A preset's rank range by the game's rule (battle creation's two pickers, 0.2.15, his wish): the lowest rank from the
 * config's lowest up to your rank, the highest from your rank up to the config's highest (your rank is always inside).
 * Unset: the map's default range. -> { lo, hi, user, min, max } or null (the game's data not there).
 */
function presetRanks(api, store, p) {
  let r = null;
  try { r = api && api.ranks && store ? api.ranks(store, p) : null; } catch (e) { r = null; }
  if (!r || !(+r.user > 0) || !(+r.min > 0) || !(+r.max >= +r.min)) return null;
  const lo = +r.min, hi = Math.min(+r.max, lo + 500), user = Math.min(Math.max(+r.user, lo), hi);
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  return { lo, hi, user, min: clamp(+p.minRank || +r.defMin || lo, lo, user), max: clamp(+p.maxRank || +r.defMax || hi, user, hi) };
}
const presetRankName = (api, r) => { let n = null; try { n = api && api.rankName ? api.rankName(r) : null; } catch (e) { n = null; } return n || (r > 30 ? `Legend ${r - 30}` : `Rank ${r}`); };
function presetRankClose() {
  document.querySelectorAll('.tkp-rlist').forEach((x) => x.remove());
  document.querySelectorAll('.tkp-rank.tkp-open').forEach((x) => x.classList.remove('tkp-open'));
}
/** A rank picker's list under its button: ranks a..b, the current one marked and in view; pick(rank). */
function presetRankList(btn, a, b, cur, api, pick) {
  const items = [];
  for (let r = a; r <= b; r++) {
    const pic = rankPicUrl(r);
    items.push({ html: `${pic ? `<img src="${histEsc(pic)}" alt="">` : ''}<span>${histEsc(presetRankName(api, r))}</span>`, cur: r === cur, pick: () => pick(r) });
  }
  presetPickList(btn, items);
}
/*
 * A picker's list under its button (ranks, maps, themes): items [{ html, cur, pick, q }], the current one marked and in
 * view. search: a field on top filtering by q (the map list, 0.2.15, his wish): Enter picks the first one shown.
 */
function presetPickList(btn, items, cls = '', search = false) {
  const was = btn.classList.contains('tkp-open');
  presetRankClose();
  if (was) return;
  const host = btn.closest('[data-tk-presets]') || document.body;
  const list = document.createElement('div');
  list.className = `tkp-rlist ${cls}`;
  const rows = [];
  for (const it of items) {
    const row = document.createElement('div');
    if (it.cur) row.className = 'tkp-cur';
    row.innerHTML = it.html;
    row.addEventListener('click', (e) => { e.stopPropagation(); presetRankClose(); it.pick(); });
    rows.push({ row, it });
    list.append(row);
  }
  // (keys, 0.2.15, his wish: up / down move a highlight over the rows shown (from the current one), Enter picks it)
  let hl = -1;
  const shownRows = () => rows.filter((x) => x.row.style.display !== 'none');
  // (scroll: into view for the keys only; the mouse's highlight scrolled a half-shown row in at the edges, the next row
  // came under the pointer, and the list ran on by itself)
  const setHl = (x, scroll = true) => {
    rows.forEach((r) => r.row.classList.remove('tkp-hl'));
    hl = x ? rows.indexOf(x) : -1;
    if (x) { x.row.classList.add('tkp-hl'); if (scroll) x.row.scrollIntoView({ block: 'nearest' }); }
  };
  const move = (d) => {
    const vis = shownRows();
    if (!vis.length) return;
    const at = vis.indexOf(rows[hl]);
    setHl(vis[at < 0 ? (d > 0 ? 0 : vis.length - 1) : Math.min(vis.length - 1, Math.max(0, at + d))]);
  };
  const pickHl = () => { const x = rows[hl] && rows[hl].row.style.display !== 'none' ? rows[hl] : shownRows()[0]; if (x) { presetRankClose(); x.it.pick(); } };
  for (const r of rows) r.row.addEventListener('mousemove', () => { if (rows[hl] !== r) setHl(r, false); });
  if (search) {
    const bar = document.createElement('div');
    bar.className = 'tkp-ls';
    bar.innerHTML = '<input data-tk-input spellcheck="false" placeholder="Search maps">';
    const none = document.createElement('div');
    none.className = 'tkp-none';
    none.textContent = 'No map matches.';
    none.style.display = 'none';
    list.prepend(bar);
    list.append(none);
    const inp = bar.querySelector('input');
    const filter = () => {
      const words = inp.value.toLowerCase().split(/\s+/).filter(Boolean);
      let n = 0;
      for (const { row, it } of rows) {
        const hit = words.every((w) => String(it.q || '').toLowerCase().includes(w));
        row.style.display = hit ? '' : 'none';
        if (hit) n++;
      }
      none.style.display = n ? 'none' : '';
      setHl(shownRows()[0] || null);
      list.scrollTop = 0; // (the matches from the top while typing, 0.2.15, his wish)
    };
    inp.addEventListener('input', filter);
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp._onEnter = pickHl;
    inp._onKey = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); } };
    inp._onEscape = () => { if (inp.value) { inp.value = ''; filter(); } else presetRankClose(); };
    setTimeout(() => inp.focus(), 0);
  }
  list.addEventListener('click', (e) => e.stopPropagation());
  host.append(list);
  btn.classList.add('tkp-open');
  const br = btn.getBoundingClientRect();
  list.style.minWidth = `${Math.round(br.width)}px`;
  const below = innerHeight - br.bottom - 8;
  list.style.left = `${Math.round(Math.min(br.left, innerWidth - list.offsetWidth - 8))}px`;
  if (below >= Math.min(list.offsetHeight, 160)) list.style.top = `${Math.round(br.bottom + 4)}px`;
  else list.style.top = `${Math.round(Math.max(8, br.top - list.offsetHeight - 4))}px`;
  const c = list.querySelector('.tkp-cur');
  if (c) list.scrollTop = c.offsetTop - list.clientHeight / 2 + c.offsetHeight / 2;
  const curRow = rows.find((x) => x.it.cur);
  if (curRow) { hl = rows.indexOf(curRow); curRow.row.classList.add('tkp-hl'); }
  const keys = (e) => {
    if (!list.isConnected) { window.removeEventListener('keydown', keys, true); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
    e.stopPropagation(); e.preventDefault();
    if (e.key === 'Enter') pickHl(); else move(e.key === 'ArrowDown' ? 1 : -1);
  };
  if (!search) window.addEventListener('keydown', keys, true);
  // (gone with the editor, or on a click anywhere else)
  const off = (e) => { if (!list.contains(e.target) && e.target !== btn && !btn.contains(e.target)) { presetRankClose(); window.removeEventListener('pointerdown', off, true); } };
  window.addEventListener('pointerdown', off, true);
  const keep = setInterval(() => { if (!btn.isConnected || !list.isConnected) { clearInterval(keep); list.remove(); window.removeEventListener('pointerdown', off, true); window.removeEventListener('keydown', keys, true); } }, 300);
}
// (the score field's name by the mode: what the score counts there)
const PRESET_SCORE_NAME = { DM: 'KILLS', TDM: 'KILLS', CTF: 'FLAGS', RUGBY: 'GOALS', CP: 'POINTS', AS: 'POINTS', SGE: 'POINTS' };
/** An option's name as shown in the editor: the game's CAPITALS in sentence case (PRIVATE -> Private), 0.2.15, his wish. */
const presetOptText = (t) => { const x = String(t || ''); return x && x === x.toUpperCase() ? x.charAt(0) + x.slice(1).toLowerCase() : x; };
/** A battle type's name as the cards show it (no type: PRO battles). */
const presetTypeName = (id, name) => (id && id !== 'NO_FORMAT' && name ? String(name) : 'PRO battles');
/** A map theme's name as shown (SUMMER -> Summer). */
const presetThemeName = (t) => (t ? String(t).charAt(0) + String(t).slice(1).toLowerCase().replace(/_/g, ' ') : '');
/*
 * The editor (0.2.15, his wish: mode, map and limits like battle creation). `p` = the preset or a draft of it (a mode or
 * map change builds the editor again from what's typed); maxPlayers 'max' = the map's maximum (the game sets that on a
 * mode / map change). The limits follow the game's checks on leaving a field: players empty = the mode's minimum,
 * else between it and the map's maximum; minutes / score empty or 0 = ∞, above the mode's maximum = the maximum; never
 * both ∞ (the game's START needs one of them).
 */
function presetEditor(p, i, api, focus = true, card = null) {
  const box = document.createElement('div');
  box.className = 'tkp-edit';
  const store = lobbyStore();
  // (the battle's own name (0.2.15): empty = the game's default for its map / type, shown as "Default"; an older
  // preset that kept the default as its name counts as empty)
  let dflt = null;
  try { dflt = api && api.defaultName && store ? api.defaultName(store, p) : null; } catch (e) { dflt = null; }
  if (p.name && dflt && p.name === dflt) p = { ...p, name: '' };
  const clan = presetClan();
  const on = new Set(p.options || []);
  const teams = api && api.teams ? api.teams(p) : true;
  let lim = null;
  try { lim = api && api.limits && store ? api.limits(store, p) : null; } catch (e) { lim = null; }
  let max = lim && lim.maxPlayers > 0 ? lim.maxPlayers : null;
  if (max == null) { try { max = api && store ? api.maxPlayers(store, p) : null; } catch (e) { max = null; } }
  const minPl = lim && lim.minPlayers > 0 ? lim.minPlayers : 1;
  const maxTime = lim && lim.maxTime > 0 ? lim.maxTime : 999, maxScore = lim && lim.maxScore > 0 ? lim.maxScore : 999;
  let modes = null, maps = null;
  try { modes = api && api.modes ? api.modes() : null; } catch (e) { modes = null; }
  try { maps = api && api.maps && store ? api.maps(store, p.mode) : null; } catch (e) { maps = null; }
  if (maps) maps.sort((a, b) => a.name.localeCompare(b.name) || String(a.theme).localeCompare(String(b.theme)));
  // (the battle types, 0.2.15, his wish: battle creation offers every type card; a type only sets the options there
  // are and the default battle name)
  let formats = null;
  try { formats = api && api.formats ? api.formats() : null; } catch (e) { formats = null; }
  if (formats && !formats.length) formats = null;
  const rk = presetRanks(api, store, p);
  const field = (label, value, cls, ph, tip) => `<label class="tkp-f ${cls}">${label}<input data-tk-input spellcheck="false" maxlength="${cls === 'tkp-wide' ? 40 : 3}" value="${histEsc(value)}" placeholder="${ph || ''}"></label>`;
  const inf = (v) => (v == null || v === '' || v === '∞' || !+v ? '' : String(+v));
  const plStart = p.maxPlayers === 'max' ? String(max || minPl) : p.maxPlayers;
  // (rows, 0.2.15, his wish: battle name + map; mode + players / minutes / score; theme + ranks)
  box.innerHTML = '<div class="tkp-row">'
    + field('BATTLE NAME', p.name || '', 'tkp-wide', 'Default')
    + (maps ? '<div class="tkp-f tkp-wide">MAP<button type="button" class="tkp-rank tkp-map"></button></div>' : '') + '</div>'
    + '<div class="tkp-row tkp-row2">'
    + (modes ? `<div class="tkp-f" style="margin-right:auto">MODE<div class="tkp-modes">${modes.map((m) => `<button type="button" class="tkp-mb${m === p.mode ? ' on' : ''}" data-m="${histEsc(m)}">${histEsc(modeShort(m) || m)}</button>`).join('')}</div></div>` : '')
    + field(teams ? 'PER TEAM' : 'PLAYERS', plStart, 'tkp-num', '')
    + field('MINUTES', inf(p.timeLimit), 'tkp-num', '∞')
    + field(PRESET_SCORE_NAME[p.mode] || 'SCORE', inf(p.scoreLimit), 'tkp-num', '∞') + '</div>'
    + (maps || rk || formats ? '<div class="tkp-row tkp-row3">'
      + (formats ? '<div class="tkp-f">TYPE<button type="button" class="tkp-rank tkp-type"></button></div>' : '')
      + (maps ? '<div class="tkp-f">THEME<button type="button" class="tkp-rank tkp-theme"></button></div>' : '')
      + (rk ? '<div class="tkp-f">MIN RANK<button type="button" class="tkp-rank" data-r="min"></button></div>'
        + '<div class="tkp-f">MAX RANK<button type="button" class="tkp-rank" data-r="max"></button></div>' : '') + '</div>' : '')
    + '<div class="tkp-opts"></div>'
    + `<div class="tkp-btns">${modes && maps && formats ? '' : '<span class="tkp-note" style="margin-right:auto;align-self:center">Map, mode and type: in battle creation.</span>'}`
    + '<button type="button" class="tkp-btn tkp-cancel">Cancel</button>'
    + '<span class="tkp-split"><button type="button" class="tkp-btn tkp-save">Save</button><button type="button" class="tkp-btn tkp-plus" data-tip="Save as a new preset">+</button></span></div>';
  // the switches: what the game shows for the options on right now (again after every switch)
  const grid = box.querySelector('.tkp-opts');
  let shown = null;
  const paintOpts = () => {
    let opts = null;
    try { opts = api ? api.options(p, [...on], clan) : null; } catch (e) { opts = null; }
    if (!opts) { grid.outerHTML = '<div class="tkp-note">The options can only be changed in battle creation right now (the game\'s list isn\'t loaded).</div>'; shown = null; return; }
    // in an order that makes sense (the game's own is mixed): rules, boxes, equipment, supplies and what
    // needs supplies right under them; the rest after. Filled column by column (groups stay together).
    opts.sort((a, b) => presetOptRank(a.name) - presetOptRank(b.name));
    grid.style.gridTemplateRows = `repeat(${Math.ceil(opts.length / 2)}, auto)`;
    // every option that's possible at all keeps its place; one the game doesn't offer with the options on
    // now is greyed out and off (as in battle creation, where it's hidden); again until nothing changes
    shown = new Set(opts.map((o) => o.name));
    let dropped = false;
    for (const o of opts) if (!o.available && on.has(o.name)) { on.delete(o.name); dropped = true; }
    if (dropped) { paintOpts(); return; }
    grid.textContent = '';
    for (const o of opts) {
      const row = document.createElement('div');
      row.className = `tkp-opt${on.has(o.name) ? ' tkp-on' : ''}${o.available ? '' : ' tkp-off'}`;
      row.innerHTML = `<span>${histEsc(presetOptText(o.label))}</span><span class="tkp-sw"></span>`;
      if (o.available) row.addEventListener('click', () => { if (on.has(o.name)) on.delete(o.name); else on.add(o.name); paintOpts(); });
      // (greyed out: a click says why, 0.2.14, his wish: the game offers it only with one of these on too; outside the
      // row's dimmed look, so the note isn't see-through)
      else row.addEventListener('click', (e) => presetWhy(row, o, e));
      // (0.2.14: a dangling "else" left from the tooltips' removal (0.2.5) put only the greyed-out ones in)
      grid.append(row);
    }
  };
  paintOpts();
  // the rank pickers (the game's rule: presetRanks)
  const paintRank = (btn) => {
    const r = rk[btn.dataset.r];
    const pic = rankPicUrl(r);
    btn.innerHTML = `${pic ? `<img src="${histEsc(pic)}" alt="">` : ''}<span>${histEsc(presetRankName(api, r))}</span><i>▾</i>`;
  };
  if (rk) {
    for (const btn of box.querySelectorAll('.tkp-rank[data-r]')) {
      paintRank(btn);
      const isMin = btn.dataset.r === 'min';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        presetRankList(btn, isMin ? rk.lo : rk.user, isMin ? rk.user : rk.hi, rk[btn.dataset.r], api, (r) => { rk[btn.dataset.r] = r; paintRank(btn); });
      });
    }
  }
  const [name, players, time, score] = [...box.querySelectorAll('input')];
  const cancel = () => { hud._presetEdit = null; renderPresets(); };
  // the limits as the game checks them on leaving a field (see above); digits only while typing
  const fixPlayers = () => {
    const v = String(players.value).trim(), n = parseInt(v, 10);
    const c = !v || !Number.isFinite(n) ? minPl : Math.min(Math.max(n, minPl), max || 99);
    if (String(c) !== v) players.value = String(c);
  };
  const fixLimit = (inp, most) => {
    const v = String(inp.value).trim(), n = parseInt(v, 10);
    const c = !v || !Number.isFinite(n) || n <= 0 ? '' : String(Math.min(n, most));
    if (c !== v) inp.value = c;
  };
  for (const inp of [players, time, score]) inp.addEventListener('input', () => { const c = inp.value.replace(/[^0-9]/g, ''); if (c !== inp.value) inp.value = c; });
  players.addEventListener('blur', fixPlayers);
  time.addEventListener('blur', () => fixLimit(time, maxTime));
  score.addEventListener('blur', () => fixLimit(score, maxScore));
  // (options the game doesn't show for this preset stay as they were)
  const optsNow = () => (p.options || []).filter((x) => shown && !shown.has(x)).concat([...on].filter((x) => !shown || shown.has(x)));
  // the battle type: a list of battle creation's types (the options and the default battle name follow it)
  const typeBtn = box.querySelector('.tkp-type');
  if (typeBtn && formats) {
    const cur = formats.find((x) => x.id === p.format);
    typeBtn.innerHTML = `<span>${histEsc(presetTypeName(cur ? cur.id : p.format, cur ? cur.name : p.formatName))}</span><i>▾</i>`;
    typeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      presetPickList(typeBtn, formats.map((x) => ({ html: `<span>${histEsc(presetTypeName(x.id, x.name))}</span>`, cur: x === cur,
        pick: () => { if (x !== cur) rebuild({ format: x.id, formatName: x.name }); } })));
    });
  }
  // the preset's own name: in its card's title while editing (0.2.15, his wish); the field stays through rebuilds
  let title = card && card.querySelector('.tkp-name-in');
  if (card && !title) {
    const nm = card.querySelector('.tkp-name');
    if (nm) {
      title = document.createElement('input');
      title.className = 'tkp-name-in';
      title.setAttribute('data-tk-input', '');
      title.spellcheck = false;
      title.maxLength = 40;
      title.value = p.label || '';
      title.placeholder = p.label || '';
      for (const t of ['click', 'mousedown', 'pointerdown']) title.addEventListener(t, (e) => e.stopPropagation());
      nm.replaceWith(title);
    }
  }
  const labelNow = () => (title ? title.value.trim() : '') || p.label;
  // what's typed and picked now (a mode / map change builds the editor again from it)
  const draft = () => ({ ...p, label: labelNow(), name: name.value.trim(), maxPlayers: String(players.value).trim(), timeLimit: String(time.value).trim() || '∞',
    scoreLimit: String(score.value).trim() || '∞', options: optsNow(), ...(rk ? { minRank: rk.min, maxRank: rk.max } : {}) });
  const rebuild = (changes) => {
    presetRankClose();
    const nb = presetEditor({ ...draft(), ...changes }, i, api, false, card);
    box.replaceWith(nb);
  };
  // the mode: the map stays if it has the mode, else the same map in another theme, else the first one offered
  for (const b of box.querySelectorAll('.tkp-mb')) {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const m = b.dataset.m;
      if (m === p.mode) return;
      let ml = null;
      try { ml = api.maps(store, m); } catch (err) { ml = null; }
      ml = (ml || []).sort((a, c) => a.name.localeCompare(c.name));
      const keep = ml.find((x) => x.map === p.map && (x.theme || null) === (p.theme || null)) || ml.find((x) => x.name === p.mapName) || ml[0];
      rebuild({ mode: m, maxPlayers: 'max', ...(keep ? { map: keep.map, theme: keep.theme, mapName: keep.name } : {}) });
    });
  }
  // the map and its theme (0.2.15, his wish: apart). Map: each map the game offers for the mode once (by name), with
  // a search; picked, its theme stays if it has it. Theme: the themes of that map the game offers for the mode.
  const mapBtn = box.querySelector('.tkp-map'), themeBtn = box.querySelector('.tkp-theme');
  if (mapBtn && maps) {
    const pics = new Map();
    const picOf = (x) => {
      const k = `${x.map}|${x.theme}`;
      if (!pics.has(k)) { let u = null; try { u = api.image(store, x); } catch (e) { u = null; } pics.set(k, u); }
      return pics.get(k);
    };
    const img = (x) => { const u = picOf(x); return u ? `<img src="${histEsc(u)}" alt="">` : ''; };
    const byName = new Map();
    for (const x of maps) { if (!byName.has(x.name)) byName.set(x.name, []); byName.get(x.name).push(x); }
    const cur = maps.find((x) => x.map === p.map && (x.theme || null) === (p.theme || null));
    const sameName = cur ? byName.get(cur.name) : (byName.get(p.mapName) || null);
    mapBtn.innerHTML = cur ? `${img(cur)}<span>${histEsc(cur.name)}</span><i>▾</i>` : `<span>${histEsc(p.mapName || 'Pick a map')}</span><i>▾</i>`;
    mapBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const items = [...byName.entries()].map(([nm, vs]) => {
        const show = vs.find((x) => (x.theme || null) === (p.theme || null)) || vs[0];
        return { html: `${img(show)}<span>${histEsc(nm)}</span>`, q: nm, cur: !!cur && cur.name === nm,
          pick: () => { if (!cur || cur.name !== nm) rebuild({ map: show.map, theme: show.theme, mapName: nm, maxPlayers: 'max' }); } };
      });
      presetPickList(mapBtn, items, 'tkp-mlist', true);
    });
    if (themeBtn) {
      themeBtn.innerHTML = cur ? `<span>${histEsc(presetThemeName(cur.theme) || '—')}</span><i>▾</i>` : '<span>—</span><i>▾</i>';
      if (!sameName || sameName.length < 2) themeBtn.disabled = true;
      themeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!sameName) return;
        presetPickList(themeBtn, sameName.map((x) => ({ html: `${img(x)}<span>${histEsc(presetThemeName(x.theme) || '—')}</span>`, cur: x === cur,
          pick: () => { if (x !== cur) rebuild({ map: x.map, theme: x.theme, mapName: x.name, maxPlayers: 'max' }); } })), 'tkp-mlist');
      });
    }
  }
  // the edited preset (or a message what's wrong)
  const read = () => {
    fixPlayers();
    fixLimit(time, maxTime);
    fixLimit(score, maxScore);
    const tm = String(time.value).trim(), sc = String(score.value).trim();
    if (!tm && !sc) return `Minutes and ${(PRESET_SCORE_NAME[p.mode] || 'score').toLowerCase()} can't both be ∞: set one of them.`;
    return { ...draft(), maxPlayers: String(players.value).trim(), timeLimit: tm || '∞', scoreLimit: sc || '∞' };
  };
  // (0.2.14, his wish: no two presets with one name: Save / Create preset greyed out while the name is taken, a press
  // = red, a shake and "Preset name already taken")
  const saveBtn = box.querySelector('.tkp-save');
  const nameCheck = () => saveBtn.classList.toggle('tkp-dis', presetNameTaken(labelNow(), i));
  const commit = () => {
    if (presetNameTaken(labelNow(), i)) { presetNameBad(saveBtn); return; }
    const np = read();
    if (typeof np === 'string') { presetMsg(np); return; }
    const list = (settings.battlePresets || []).slice();
    list[i] = np;
    settings.battlePresets = list;
    save();
    hud._presetEdit = null;
    renderPresets();
    lobbyToast(`Saved preset: ${np.label}`);
  };
  // + : the same, as a new preset; first its name (the edited one stays as it was)
  const asNew = () => {
    const np = read();
    if (typeof np === 'string') { presetMsg(np); return; }
    const btns = box.querySelector('.tkp-btns');
    const def = presetFreeName(np.label);
    btns.innerHTML = `<label class="tkp-f tkp-wide">NEW PRESET'S NAME<input data-tk-input spellcheck="false" maxlength="40" value="${histEsc(def)}" placeholder="${histEsc(def)}"></label>`
      + '<button type="button" class="tkp-btn tkp-cancel">Back</button><button type="button" class="tkp-btn tkp-save">Create preset</button>';
    btns.style.alignItems = 'flex-end';
    const nn = btns.querySelector('input');
    const mk = btns.querySelector('.tkp-save');
    const check = () => mk.classList.toggle('tkp-dis', presetNameTaken(nn.value.trim() || def));
    nn.addEventListener('input', check);
    const make = () => {
      const label = nn.value.trim() || def;
      if (presetNameTaken(label)) { presetNameBad(mk); return; }
      settings.battlePresets = [...(settings.battlePresets || []), { ...np, label, saved: Date.now() }];
      save();
      hud._presetEdit = null;
      renderPresets();
      lobbyToast(`Saved new preset: ${label}`);
    };
    nn._onEnter = make;
    nn._onEscape = () => renderPresets();
    mk.addEventListener('click', make);
    btns.querySelector('.tkp-cancel').addEventListener('click', () => renderPresets());
    setTimeout(() => { nn.focus(); nn.select(); }, 0);
  };
  for (const inp of [title, name, players, time, score]) if (inp) { inp._onEnter = commit; inp._onEscape = cancel; }
  // (a property, not a listener: the title field outlives a rebuild, its check must be this editor's)
  if (title) title.oninput = nameCheck;
  nameCheck();
  box.querySelector('.tkp-save').addEventListener('click', commit);
  box.querySelector('.tkp-plus').addEventListener('click', asNew);
  box.querySelector('.tkp-cancel').addEventListener('click', cancel);
  box.addEventListener('click', (e) => e.stopPropagation());
  // (the values into the game's ranges at once: a draft from a mode / map change (players: the map's maximum), and a
  // saved preset whose numbers don't fit any more, e.g. more players than its map takes)
  fixPlayers(); fixLimit(time, maxTime); fixLimit(score, maxScore);
  if (focus) setTimeout(() => (title || name).focus(), 0);
  return box;
}
/** A preset's battle, at once: the game's CreateBattle with the preset's setup. */
function presetCreate(p) {
  const api = window.__tkCreateApi && window.__tkCreateApi();
  const store = lobbyStore();
  if (!api || !store) { renderPresets('The game isn\'t ready for that yet.'); return; }
  let err;
  // (the ranks by the game's rule with your rank now: a rank up since saving could leave it outside the range)
  const rk = presetRanks(api, store, p);
  const q = rk ? { ...p, minRank: rk.min, maxRank: rk.max } : { ...p };
  // (and the numbers into the game's ranges: players by the mode / map, minutes / score by the mode)
  let lim = null;
  try { lim = api.limits ? api.limits(store, p) : null; } catch (e) { lim = null; }
  if (lim) {
    const n = parseInt(q.maxPlayers, 10);
    q.maxPlayers = String(Math.min(Math.max(Number.isFinite(n) ? n : lim.minPlayers, lim.minPlayers), lim.maxPlayers || 99));
    for (const [k, most] of [['timeLimit', lim.maxTime], ['scoreLimit', lim.maxScore]]) {
      const v = parseInt(q[k], 10);
      if (Number.isFinite(v) && v > 0 && most > 0 && v > most) q[k] = String(most);
    }
  }
  try { err = api.create(store, q); } catch (e) { err = String(e && e.message || e); }
  if (err) { ipcRenderer.send('tk:log', `battle preset "${p.label}": ${err}`); renderPresets(`Couldn't create it: ${err}`); return; }
  ipcRenderer.send('tk:log', `battle preset "${p.label}": created`);
  closePresets();
  lobbyToast(`Created battle with preset: ${p.label}`, 'ok');
  blRevealNew();
}
/*
 * A battle just created (preset): the game selects it once it's in the list, but doesn't scroll there (0.2.19, his find:
 * selected far down a long list, out of view). Waited for (another row than before turns selected, up to 8 s), then
 * scrolled to and kept in view as the list settles (blRevealSelected). A key, wheel or click of yours stops it.
 */
function blRevealNew() {
  const f0 = blItems();
  const before = f0 && f0.items.find(blIsSelected);
  const t0 = performance.now();
  let stop = false;
  const mine = () => { stop = true; };
  for (const t of ['wheel', 'keydown', 'pointerdown']) window.addEventListener(t, mine, { capture: true, once: true });
  const done = () => { for (const t of ['wheel', 'keydown', 'pointerdown']) window.removeEventListener(t, mine, { capture: true }); };
  const step = () => {
    if (stop) { done(); return; }
    const f = blItems();
    const sel = f && f.items.find(blIsSelected);
    if (sel && sel !== before) { done(); blRevealSelected(); return; }
    if (performance.now() - t0 < 8000) requestAnimationFrame(step); else done();
  };
  requestAnimationFrame(step);
}

/* ------------------------------------------------------------------ account switcher
 * The game remembers a login as a hash in localStorage ("entrance_hash_key"; older: "name-userHash")
 * and a device trusted for 2FA as "two_fa_hash_key"; at start it logs in with them (LoginViaHash).
 * Whoever you're logged in as is kept (accounts.js in main.js, encrypted) with those two; switching
 * writes another account's into localStorage and reloads, "Add account" clears the login hash and
 * reloads to the game's login screen (password, captcha and 2FA there as always). The button: a copy
 * of the top bar's fullscreen cell (the one with the "F11" label), right after it.
 */
const ACC_ICON = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor"><circle cx="9" cy="7.5" r="4"/>'
  + '<path d="M1.5 20.5c0-4 3.4-6.5 7.5-6.5s7.5 2.5 7.5 6.5v.5h-15z"/>'
  + '<path d="M16.5 5h5M19.5 2.8 21.7 5l-2.2 2.2M21.5 11h-5M18.5 8.8 16.3 11l2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ACC_KEYS = { hash: 'entrance_hash_key', old: 'name-userHash', single: 'single_entrance_hash_key', twofa: 'two_fa_hash_key' };
const accStore = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
// A window opened for an account ("open in a new window"; its own session): that account's saved login goes
// into the game's storage before the game starts (it logs in with it as with "remember me").
try {
  const boot = ipcRenderer.sendSync('tk:acc-boot');
  if (boot && boot.hash) {
    localStorage.setItem(ACC_KEYS.hash, boot.hash);
    localStorage.removeItem(ACC_KEYS.old);
    localStorage.removeItem(ACC_KEYS.single);
    if (boot.twofa) localStorage.setItem(ACC_KEYS.twofa, boot.twofa);
    // (its game settings came with its profile at the start: PROFILE)
  }
} catch (e) { /* the normal window */ }
/** The game's own settings from this window's storage (profiles; a new account window's first profile). */
function gamePrefs() {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      // (also the per-player ones, "<n>_settings.control...": main.js keeps the account's own)
      // (sound: "settings:audio.*", with a colon)
      // (and the key bindings "keys.<Action>.<n>", 0.2.15)
      // (the list / cards views are per player too, "<n>_display_battles_as_cards": the game reads and writes them only
      // in the player's layer; without the prefix they never reached a profile, so "Import from main account" missed it)
      // (an own regex, not GAME_PREF_KEY: writeGamePrefs calls this at start, before that const exists)
      if (/^(-?\d+_)?(settings[.:]|keys\.([A-Za-z]+\.\d+|mapping)$|display_battles_as_cards$|display_mission_as_cards$)|^user_changed_graphics_settings$/.test(k)) out[k] = localStorage.getItem(k);
    }
  } catch (e) { /* none */ }
  return out;
}
/** You and your login hash: saved whenever it's there (and changed). */
function accCapture() {
  // (not while a switch / add is going on: the storage already holds the next account's pass while the
  // game still shows the old account; saving then put one account's pass under another's name, 0.1.128-0.1.132)
  if (settings.accounts === false || hud._accBusy) return;
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !nav.me || !store) return;
  let me = null;
  try { me = nav.me(store); } catch (e) { /* not yet */ }
  if (!me) return;
  const key = longHex(me.id) || String(me.id);
  const hash = accStore(ACC_KEYS.hash) || accStore(ACC_KEYS.old);
  const twofa = accStore(ACC_KEYS.twofa);
  const score = me.score != null ? kNum(me.score) : null;
  hud._accMe = { key, name: String(me.name), clan: me.clan ? String(me.clan) : '', rank: kNum(me.rank), score, hasHash: !!hash };
  if (!hash) return;
  const sig = `${key}|${hash}|${twofa}|${hud._accMe.name}|${hud._accMe.clan}|${hud._accMe.rank}`;
  // (the experience points (the switcher's order, 0.2.18) change with every kill: saved along with the rest, else at most
  // every 5 minutes)
  const scoreDue = score != null && score !== hud._accScore && Date.now() - (hud._accScoreAt || 0) > 300000;
  if (hud._accSig === sig && !scoreDue) return;
  hud._accSig = sig;
  if (score != null) { hud._accScore = score; hud._accScoreAt = Date.now(); }
  ipcRenderer.invoke('tk:acc-save', { key, name: hud._accMe.name, clan: hud._accMe.clan, rank: hud._accMe.rank, score, hash, twofa: twofa || null })
    .then(() => { if (hud._accOpen) renderAccounts(); }).catch(() => {});
}
/*
 * Account profiles (main.js): once the game says who is logged in, main.js hears it (tk:profile-bind). The
 * account this window started with: from then on the game's settings here go into its profile (when they change,
 * at most every 3 s, and when the page closes). Another account with a profile: its game settings are written and
 * the page starts once more (at most once a minute, so a mix-up can't loop).
 */
/** Another profile's client settings into this page, in place (no new start). */
function takeClientSettings(s) {
  for (const k of Object.keys(s)) settings[k] = s[k];
  normalizePresets(); // (plain objects again: these settings may lack presets, or carry odd ones)
  applyCss();
}
/*
 * Logging in on the game's password form (0.2.15, his wish: one loading screen instead of two): when the login is about
 * to go out (a press / Enter there), the name typed goes to main.js (tk:profile-pre); a known account other than the
 * window's comes back with its profile, written now, before the game logs in and reads the player's settings. The bind
 * after the login then finds it right (no second start). Unknown names: the bind's new start, as before.
 */
let preBoundName = '';
function loginPreBind() {
  if (hud._profKey || hud._accBusy) return;
  if (gameScreen(lobbyStore()) !== 'Entrance.LoginByPassword') return;
  const f = document.querySelector('input:not([type=password]):not([type=hidden]):not([type=checkbox])');
  const name = f ? String(f.value || '').trim() : '';
  if (!name || name.toLowerCase() === preBoundName) return;
  preBoundName = name.toLowerCase();
  let r = null;
  try { r = ipcRenderer.sendSync('tk:profile-pre', name); } catch (e) { r = null; }
  if (!r || (!r.key && !r.fresh)) return;
  // (a new account (r.fresh): the game's battle / controls / sound / GAME tab at its defaults, this PC's graphics kept;
  // the bind after the login makes its profile out of that)
  let game = r.game;
  if (r.fresh) {
    game = { 'tk:clear': Array.isArray(r.clear) ? r.clear : [] };
    for (const [k, v] of Object.entries(gamePrefs())) if (/^settings\.graphics\./.test(k)) game[k] = v;
  }
  hud._profSwitching = true; // (the client's own write: not a change of yours for the storage watch)
  try { if (game && Object.keys(game).length) writeGamePrefs(game, r.key || null); } finally { hud._profSwitching = false; }
  if (r.settings && typeof r.settings === 'object') takeClientSettings(r.settings);
}
window.addEventListener('pointerdown', () => { try { loginPreBind(); } catch (e) { hud.warn('login profile', e); } }, true);
window.addEventListener('keydown', (e) => { if (e.key === 'Enter') { try { loginPreBind(); } catch (err) { hud.warn('login profile', err); } } }, true);
function profileBind() {
  if (hud._accBusy || hud._profBinding) return;
  const nav = window.__tkNav, store = lobbyStore();
  let me = null;
  try { me = nav && nav.me && store ? nav.me(store) : null; } catch (e) { me = null; }
  const key = me && (longHex(me.id) || null);
  if (!key || hud._profKey === key) return;
  hud._profBinding = true;
  ipcRenderer.invoke('tk:profile-bind', key, String(me.name || ''), gamePrefs()).then((r) => {
    hud._profBinding = false;
    // (the storage as it is goes into the profile once (0.2.15): marked as sent right away, what the profile lacked (the
    // key bindings, new in profiles) never got there until something changed)
    if (r && r.ok) { hud._profKey = key; hud._profPid = r.pid; hud._profSent = null; return; }
    if (r && r.reload) {
      let last = 0;
      try { last = +sessionStorage.getItem('tk-prof-reload') || 0; } catch (e) { /* none */ }
      // (the client's own write: not a change of yours for the storage watch, gamePrefTouched)
      hud._profSwitching = true;
      try { if (r.game && Object.keys(r.game).length) writeGamePrefs(r.game, key); } finally { hud._profSwitching = false; }
      hud._profKey = key;
      hud._profPid = r.pid;
      hud._profSent = JSON.stringify(gamePrefs());
      // (only with a login the game can start again with: logged in without "remember me", a new start would show the
      // login screen once more; then the settings are taken over here, the game's own from the next start)
      const canRestart = !!(accStore(ACC_KEYS.hash) || accStore(ACC_KEYS.old) || accStore(ACC_KEYS.single));
      if (canRestart && Date.now() - last > 60000) {
        try { sessionStorage.setItem('tk-prof-reload', String(Date.now())); } catch (e) { /* none */ }
        ipcRenderer.send('tk:log', 'profiles: another account than expected, its profile loaded: starting again');
        location.reload();
      } else if (r.settings && typeof r.settings === 'object') {
        // (no second start within a minute: this page takes the account's client settings over now, so its next save
        // doesn't put the previous account's into this profile; the game's own settings come with the next start)
        takeClientSettings(r.settings);
        ipcRenderer.send('tk:log', `profiles: another account than expected, its client settings taken over (${canRestart ? 'no second start within a minute' : 'no saved login to start again with'})`);
      }
    }
  }).catch(() => { hud._profBinding = false; });
}
function profileGameSave() {
  if (!hud._profKey || hud._accBusy || hud._profSwitching) return;
  const g = gamePrefs(), s = JSON.stringify(g);
  if (s === hud._profSent) return;
  hud._profSent = s;
  ipcRenderer.send('tk:profile-game', hud._profKey, hud._profPid, g);
}
setInterval(() => { try { profileBind(); } catch (e) { /* next time */ } }, 3000);
// (the game's settings: saved 0.3 s after the game writes one (storage watch below); this check catches anything missed)
setInterval(() => { try { if (!gameSaveTimer) profileGameSave(); } catch (e) { /* next time */ } }, 2000);

/*
 * The game writing one of its settings (you changed it on its settings screen): into the profile 0.3 s after the last
 * write, so a quick series of changes is one save. Watched on the storage itself (Storage.prototype: the game's own
 * localStorage calls; installed after the start-up write of the profile's settings).
 */
let gameSaveTimer = null;
const GAME_PREF_KEY = /^(-?\d+_)?(settings[.:]|keys\.([A-Za-z]+\.\d+|mapping)$|display_battles_as_cards$|display_mission_as_cards$)|^user_changed_graphics_settings$/;
function gamePrefTouched(k) {
  if (!GAME_PREF_KEY.test(String(k)) || hud._profSwitching || hud._accBusy) return;
  savedBusy();
  clearTimeout(gameSaveTimer);
  gameSaveTimer = setTimeout(() => {
    gameSaveTimer = null;
    // (nothing new for the profile, e.g. set back to what it was: main.js isn't asked, the note settles by itself)
    if (JSON.stringify(gamePrefs()) === hud._profSent) savedAck({ pid: hud._profPid, name: hud._profName, changed: false });
    else profileGameSave();
  }, 300);
}
try {
  const SP = Storage.prototype, set = SP.setItem, rem = SP.removeItem;
  // (REAL_LS: the stand-in of the login vault passes the game's writes on to the real storage)
  SP.setItem = function (k, v) { const r = set.call(this, k, v); try { if (this === REAL_LS) gamePrefTouched(k); } catch (e) { /* */ } return r; };
  SP.removeItem = function (k) { const r = rem.call(this, k); try { if (this === REAL_LS) gamePrefTouched(k); } catch (e) { /* */ } return r; };
} catch (e) { /* the 2 s check still saves them */ }

/*
 * "Saving… / Saved to <profile>" (his wish: see that a change went into the profile; 0.1.231: calm when changing
 * things quickly). Shown only while you're changing settings (the game's settings screen, the client menu, its layout
 * editor). A change -> "Saving…" at once; main.js answers every save (tk:prof-saved); once nothing more is waiting
 * (client save 0.25 s, game save 0.3 s after the last change) -> "Saved to <profile>" once, then it fades. On the
 * GAME tab the profile's "In use" tag says the same.
 */
const SAVED_CSS = `
[data-tk-saved] { position: fixed; left: 50%; bottom: 3.2vh; z-index: 2147483000; pointer-events: none; display: flex; align-items: center; gap: 8px;
  padding: 7px 14px 7px 11px; border-radius: 6px; background: rgba(0,25,38,.92); border: 1px solid rgba(255,255,255,.22); color: #fff;
  font: 13px RubikRegular, sans-serif; box-shadow: 0 4px 18px rgba(0,0,0,.45); opacity: 0; transform: translate(-50%, 6px);
  transition: opacity .18s, transform .18s, border-color .18s; white-space: nowrap; }
[data-tk-saved].on { opacity: 1; transform: translate(-50%, 0); }
[data-tk-saved].done { border-color: rgba(118,255,51,.5); }
[data-tk-saved] .ic { width: 15px; height: 15px; flex: none; display: grid; place-items: center; }
[data-tk-saved] .ic svg { width: 15px; height: 15px; color: rgb(118,255,51); }
[data-tk-saved] .spin { width: 11px; height: 11px; border-radius: 50%; border: 2px solid rgba(191,213,255,.3); border-top-color: rgb(191,213,255);
  animation: tk-saved-spin .7s linear infinite; }
@keyframes tk-saved-spin { to { transform: rotate(360deg); } }
[data-tk-saved] b { font-weight: 400; color: rgb(118,255,51); }
[data-tk-profiles] .tkp-tag { min-width: 5.2em; text-align: right; }
[data-tk-profiles] .tkp-tag.busy { color: rgb(191,213,255); }
[data-tk-profiles] .tkp-tag.saved { color: #fff; }`;
const SAVED_TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
let savedState = null, savedTimer = null;
const savedContext = () => !!(document.querySelector('.SettingsComponentStyle-scrollingMenu') || panel || editLayer);
const savesWaiting = () => saveTimer != null || gameSaveTimer != null;
function savedShow(state, name) {
  if (!document.getElementById('tk-saved-css')) {
    const st = document.createElement('style'); st.id = 'tk-saved-css'; st.textContent = SAVED_CSS; document.head.append(st);
  }
  let el = document.querySelector('[data-tk-saved]');
  if (!el) { el = document.createElement('div'); el.setAttribute('data-tk-saved', ''); document.body.append(el); }
  if (savedState !== state) {
    el.innerHTML = state === 'busy' ? '<span class="ic"><span class="spin"></span></span><span>Saving…</span>'
      : `<span class="ic">${SAVED_TICK}</span><span>Saved to <b>${histEsc(name || 'your profile')}</b></span>`;
    el.classList.toggle('done', state === 'saved');
  }
  savedState = state;
  // (still wanted by then: a hide in between, e.g. the window minimized past the 4 s timeout, must not bring it back)
  requestAnimationFrame(() => { if (savedState) el.classList.add('on'); });
  const tag = document.querySelector('[data-tk-profiles] .tkp-row.on .tkp-tag');
  if (tag) { tag.textContent = state === 'busy' ? 'Saving…' : '✓ Saved'; tag.classList.toggle('busy', state === 'busy'); tag.classList.toggle('saved', state === 'saved'); }
}
function savedHide() {
  savedState = null;
  clearTimeout(savedTimer);
  const el = document.querySelector('[data-tk-saved]');
  if (el) el.classList.remove('on');
  const tag = document.querySelector('[data-tk-profiles] .tkp-row.on .tkp-tag');
  if (tag) { tag.textContent = 'In use'; tag.classList.remove('busy', 'saved'); }
}
/** A change is on its way into the profile. */
function savedBusy() {
  if (!hud._profPid || !savedContext()) return;
  clearTimeout(savedTimer);
  savedShow('busy');
  savedTimer = setTimeout(savedHide, 4000); // (no answer: not left spinning)
}
/** main.js: a save of the profile is done (changed: it really changed something). */
function savedAck(info) {
  if (!info || info.pid !== hud._profPid) return;
  if (info.name) hud._profName = info.name;
  // (an answer with nothing new while nothing was shown: a window dragged, a name learnt ...)
  if (!info.changed && savedState !== 'busy') return;
  if (!savedContext()) { if (savedState) savedHide(); return; }
  if (savesWaiting()) return; // (more changes are on the way: their answer settles it)
  clearTimeout(savedTimer);
  savedShow('saved', hud._profName);
  savedTimer = setTimeout(savedHide, 1800);
}
ipcRenderer.on('tk:prof-saved', (_e, info) => { try { savedAck(info); } catch (e) { /* only a note */ } });

/*
 * The profile manager: at the top of the game's settings, GAME tab (its content has GameSettingsStyle-
 * gameSettingsBlock), above Language, in the game's look. The selected profile takes every change (client and game
 * settings). A click on another profile switches (the page starts again: the game reads its settings only at its
 * start; not in a battle, that would leave it). New = a copy of the selected one; double-click a name to rename;
 * share = a code into the clipboard; import = a code from the clipboard (a new profile).
 */
const PM_CSS = `
[data-tk-profiles] { margin: 0 0 1.4em; color: #fff; }
[data-tk-profiles] .tkp-hint { color: rgba(191,213,255,.72); font-size: .78em; margin: .25em 0 .8em; line-height: 1.35; max-width: 34em; }
[data-tk-profiles] .tkp-list { display: flex; flex-direction: column; gap: .35em; max-width: 30em; }
[data-tk-profiles] .tkp-row { display: flex; align-items: center; gap: .6em; padding: .5em .5em .5em .8em; border-radius: .35em;
  background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.12); cursor: pointer; }
[data-tk-profiles] .tkp-row:hover { border-color: rgba(191,213,255,.55); }
[data-tk-profiles] .tkp-row.on { border-color: rgb(118,255,51); background: linear-gradient(90deg, rgba(118,255,51,.16), rgba(118,255,51,.05) 60%); cursor: default;
  box-shadow: inset .28em 0 0 rgb(118,255,51), 0 0 .9em rgba(118,255,51,.18); }
[data-tk-profiles] .tkp-row { gap: .5em; }
[data-tk-profiles] .tkp-row .tkp-ic { --c: 191,213,255; width: 2.2em; height: 2.2em; padding: 0; justify-content: center; border-radius: 50%;
  color: rgb(var(--c)); background: rgba(var(--c),.12); transition: background .12s, color .12s, box-shadow .12s; }
[data-tk-profiles] .tkp-row .tkp-ic svg { width: 1.3em; height: 1.3em; }
[data-tk-profiles] .tkp-row .tkp-ic:hover { color: #fff; background: rgba(var(--c),.32); box-shadow: 0 0 0 1px rgba(var(--c),.6); }
[data-tk-profiles] .tkp-row .c-share { --c: 96,164,255; }
[data-tk-profiles] .tkp-row .c-reset { --c: 255,188,9; }
[data-tk-profiles] .tkp-row .c-paste { --c: 180,140,255; }
[data-tk-profiles] .tkp-row .c-del { --c: 255,102,102; }
[data-tk-profiles] .tkp-row .tkp-ic.del:hover, [data-tk-profiles] .tkp-row .tkp-ic.del.sure { color: #fff; }
[data-tk-profiles] .tkp-row .tkp-ic.sure { width: auto; padding: 0 .75em; border-radius: 1.1em; background: rgba(var(--c),.32); }
[data-tk-profiles] .tkp-big.prime { background: rgb(118,255,51); border-color: rgb(118,255,51); color: #08151d; font-weight: 700; }
[data-tk-profiles] .tkp-big.prime:hover { background: rgb(150,255,100); border-color: rgb(150,255,100); }
[data-tk-profiles] .tkp-row.multi { padding-left: .3em; }
[data-tk-profiles] .tkp-grip { flex: none; align-self: stretch; display: flex; align-items: center; padding: 0 .15em; margin-right: -.2em; font-size: 1.1em;
  color: rgba(191,213,255,.3); cursor: grab; user-select: none; touch-action: none; }
[data-tk-profiles] .tkp-grip:hover, [data-tk-profiles] .tkp-row.drag .tkp-grip { color: #fff; }
[data-tk-profiles] .tkp-row.drag { position: relative; z-index: 3; cursor: grabbing; box-shadow: 0 .5em 1.2em rgba(0,0,0,.55); }
[data-tk-profiles] .tkp-row.drag * { cursor: grabbing; }
[data-tk-profiles] .tkp-btn.tkp-star { padding: .2em; color: rgba(191,213,255,.4); }
[data-tk-profiles] .tkp-btn.tkp-star svg { width: 1.45em; height: 1.45em; }
[data-tk-profiles] .tkp-btn.tkp-star svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; }
[data-tk-profiles] .tkp-btn.tkp-star.main { color: rgb(255,204,0); cursor: default; background: none; }
[data-tk-profiles] .tkp-btn.tkp-star.main svg { fill: currentColor; }
[data-tk-profiles] .tkp-dot { flex: none; width: .55em; height: .55em; border-radius: 50%; background: rgba(255,255,255,.25); }
[data-tk-profiles] .on .tkp-dot { background: rgb(118,255,51); box-shadow: 0 0 .45em rgb(118,255,51); }
[data-tk-profiles] .tkp-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
[data-tk-profiles] .tkp-tag { flex: none; font-size: .72em; color: rgb(118,255,51); text-transform: uppercase; letter-spacing: .04em; }
[data-tk-profiles] .tkp-btn { flex: none; background: none; border: 0; color: rgb(191,213,255); cursor: pointer; padding: .25em .4em; border-radius: .25em;
  font: inherit; font-size: .8em; display: inline-flex; align-items: center; gap: .35em; }
[data-tk-profiles] .tkp-btn svg { width: 1.15em; height: 1.15em; }
[data-tk-profiles] .tkp-btn:hover { background: rgba(255,255,255,.1); color: #fff; }
[data-tk-profiles] .tkp-btn.del:hover, [data-tk-profiles] .tkp-btn.del.sure { color: rgb(255,102,102); }
[data-tk-profiles] .tkp-btn[data-tip] { position: relative; }
[data-tk-profiles] .tkp-btn[data-tip]:not(.sure):hover::after { content: attr(data-tip); position: absolute; bottom: calc(100% + .55em); left: 50%; translate: -50% 0;
  white-space: nowrap; font-size: .9em; padding: .3em .6em; border-radius: .3em; background: #0a1a24; border: 1px solid rgba(191,213,255,.3); color: #fff;
  box-shadow: 0 .3em .8em rgba(0,0,0,.45); pointer-events: none; z-index: 6; animation: tkp-tip .12s .35s both; }
@keyframes tkp-tip { from { opacity: 0; translate: -50% .2em; } to { opacity: 1; translate: -50% 0; } }
[data-tk-profiles] .tkp-bar { position: relative; display: flex; flex-wrap: wrap; gap: .6em; margin-top: .7em; }
[data-tk-profiles] .tkp-pop { position: absolute; z-index: 5; width: 19em; padding: .85em 1em .9em; border-radius: .45em; box-sizing: border-box;
  background: linear-gradient(180deg, #13303f 0%, #0a1a24 100%); border: 1px solid rgba(191,213,255,.3); box-shadow: 0 .8em 2em rgba(0,0,0,.55);
  opacity: 0; translate: 0 -.4em; transition: opacity .12s ease, translate .12s ease; }
[data-tk-profiles] .tkp-pop.in { opacity: 1; translate: 0 0; }
[data-tk-profiles] .tkp-pop.info { width: auto; max-width: 22em; }
[data-tk-profiles] .tkp-big.off, [data-tk-profiles] .tkp-big.off:hover { opacity: .4; border-color: rgba(255,255,255,.35); background: rgba(255,255,255,.06); cursor: default; }
[data-tk-profiles] .tkp-pop::before { content: ''; position: absolute; top: -.4em; left: var(--tkp-arrow, 2em); width: .7em; height: .7em; rotate: 45deg;
  background: #13303f; border-left: 1px solid rgba(191,213,255,.3); border-top: 1px solid rgba(191,213,255,.3); }
[data-tk-profiles] .tkp-pop-t { font-size: .85em; font-weight: 700; color: #fff; }
[data-tk-profiles] .tkp-pop-s { font-size: .75em; color: rgba(191,213,255,.75); margin-top: .3em; }
[data-tk-profiles] .tkp-pop .tkp-sh-err { margin-top: .4em; }
[data-tk-profiles] .tkp-pop-b { display: flex; gap: .5em; margin-top: .8em; }
[data-tk-profiles] .tkp-pop-b button { flex: 1; font: inherit; font-size: .78em; font-weight: 700; padding: .5em; border-radius: .3em; cursor: pointer;
  border: 1px solid rgba(255,255,255,.3); background: rgba(255,255,255,.06); color: rgba(255,255,255,.85); }
[data-tk-profiles] .tkp-pop-b button:hover { border-color: #fff; color: #fff; }
[data-tk-profiles] .tkp-pop-b .tkp-pop-yes { border-color: rgb(118,255,51); color: rgb(118,255,51); background: rgba(118,255,51,.1); }
[data-tk-profiles] .tkp-pop-b .tkp-pop-yes:hover { background: rgba(118,255,51,.2); color: rgb(118,255,51); }
[data-tk-profiles] .tkp-pop-b .tkp-pop-yes:disabled, [data-tk-profiles] .tkp-pop-b .tkp-pop-rep:disabled { opacity: .5; cursor: default; }
[data-tk-profiles] .tkp-pop-b .tkp-pop-rep { border-color: rgb(255,188,9); color: rgb(255,188,9); background: rgba(255,188,9,.1); }
[data-tk-profiles] .tkp-pop-b .tkp-pop-rep:hover { background: rgba(255,188,9,.2); color: rgb(255,188,9); }
[data-tk-profiles] .tkp-pop:not(.info) { width: 25em; }
[data-tk-profiles] .tkp-pop-b .tkp-pop-no { flex: .7; }
[data-tk-profiles] .tkp-big { font: inherit; font-size: .8em; color: #fff; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.35);
  border-radius: .3em; padding: .55em 1.1em; cursor: pointer; text-transform: uppercase; letter-spacing: .03em; }
[data-tk-profiles] .tkp-big:hover { border-color: #fff; background: rgba(255,255,255,.12); }
[data-tk-profiles] .tkp-note { font-size: .78em; color: rgb(255,188,9); min-height: 1.3em; margin-top: .45em; }
[data-tk-profiles] .tkp-share { margin: 0 0 .2em; padding: .75em .9em .8em; border-radius: .35em; background: rgba(0,0,0,.22); border: 1px solid rgba(191,213,255,.25); }
[data-tk-profiles] .tkp-sh-head { font-size: .78em; color: rgba(191,213,255,.85); margin-bottom: .6em; }
[data-tk-profiles] .tkp-sh-grid { display: grid; grid-template-columns: 1fr 1fr; gap: .45em 1em; }
[data-tk-profiles] .tkp-sh-part { display: flex; align-items: center; gap: .5em; font-size: .82em; cursor: pointer; user-select: none; }
[data-tk-profiles] .tkp-sh-part input { appearance: none; flex: none; width: 1.1em; height: 1.1em; margin: 0; border-radius: .2em; cursor: pointer;
  border: 1px solid rgba(255,255,255,.45); background: rgba(255,255,255,.06); display: grid; place-items: center; }
[data-tk-profiles] .tkp-sh-part input:checked { background: rgb(118,255,51); border-color: rgb(118,255,51); }
[data-tk-profiles] .tkp-sh-part input:checked::after { content: ''; width: .3em; height: .55em; border: solid #0b1a22; border-width: 0 .14em .14em 0;
  transform: translateY(-.06em) rotate(45deg); }
[data-tk-profiles] .tkp-sh-part:hover input:not(:checked) { border-color: #fff; }
[data-tk-profiles] .tkp-sh-bar { display: flex; align-items: center; gap: .6em; margin-top: .8em; }
[data-tk-profiles] .tkp-share.reset { border-color: rgba(255,102,102,.35); }
[data-tk-profiles] .tkp-big.danger:hover, [data-tk-profiles] .tkp-big.danger.sure { border-color: rgb(255,102,102); color: rgb(255,140,140); background: rgba(255,102,102,.1); }
[data-tk-profiles] .tkp-big:disabled { opacity: .4; cursor: default; border-color: rgba(255,255,255,.35); background: rgba(255,255,255,.06); }
[data-tk-profiles] .tkp-code { display: block; width: 100%; box-sizing: border-box; height: 5.6em; resize: none; font: .72em/1.35 Consolas, monospace; color: #fff;
  background: rgba(0,0,0,.35); border: 1px solid rgba(191,213,255,.35); border-radius: .3em; padding: .45em .55em; outline: none; word-break: break-all; }
[data-tk-profiles] .tkp-code:focus { border-color: rgba(191,213,255,.8); }
[data-tk-profiles] textarea.tkp-code { scrollbar-width: thin; scrollbar-color: rgba(191,213,255,.35) transparent; }
[data-tk-profiles] .tkp-code.line { height: auto; margin-top: .9em; padding: .6em .75em; font-size: .75em; white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis; color: rgba(255,255,255,.75); cursor: text; }
[data-tk-profiles] .tkp-code.line:focus { color: #fff; }
[data-tk-profiles] .tkp-big.ok, [data-tk-profiles] .tkp-big.ok:hover { border-color: rgb(118,255,51); color: rgb(118,255,51); background: rgba(118,255,51,.1); }
[data-tk-profiles] .tkp-code::placeholder { color: rgba(191,213,255,.45); }
[data-tk-profiles] .tkp-sh-err { font-size: .75em; color: rgb(255,140,140); }
[data-tk-profiles] .tkp-edit { flex: 1; min-width: 0; font: inherit; color: #fff; background: rgba(0,0,0,.35); border: 1px solid rgba(191,213,255,.6);
  border-radius: .25em; padding: .05em .35em; outline: none; }`;
const PM_SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>';
const PM_PASTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M12 9v7M9 13l3 3 3-3"/></svg>';
const PM_RESET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 2.6-6.4"/><path d="M3 4v5h5"/></svg>';
const PM_BIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
function profileManager() {
  const scroll = document.querySelector('.SettingsComponentStyle-scrollingMenu');
  const show = !!(scroll && scroll.querySelector('.GameSettingsStyle-gameSettingsBlock') && hud._profKey);
  let box = document.querySelector('[data-tk-profiles]');
  if (!show) { if (box) { box.remove(); hud._pmBox = box; } return; }
  if (box && box.parentElement === scroll && scroll.firstElementChild === box) return;
  if (box) box.remove();
  if (!document.getElementById('tk-profiles-css')) {
    const st = document.createElement('style');
    st.id = 'tk-profiles-css';
    st.textContent = PM_CSS;
    document.head.appendChild(st);
  }
  // (the box from the last time the tab was up, already filled: it comes in at its full height and is refreshed in place;
  // an empty new one filled a moment later made the tab jump, 0.2.19)
  box = box || hud._pmBox;
  if (!box) {
    box = document.createElement('div');
    box.setAttribute('data-tk-profiles', '');
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'dblclick', 'wheel']) box.addEventListener(t, (e) => e.stopPropagation());
  }
  hud._pmBox = box;
  scroll.insertBefore(box, scroll.firstChild);
  pmRender(box);
}
/** The profiles box built ahead (off the page) once the settings are open, so the GAME tab gets it filled at once. */
function profileManagerAhead() {
  if (hud._pmBox || !hud._profKey) return;
  const box = document.createElement('div');
  box.setAttribute('data-tk-profiles', '');
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'dblclick', 'wheel']) box.addEventListener(t, (e) => e.stopPropagation());
  if (!document.getElementById('tk-profiles-css')) { const st = document.createElement('style'); st.id = 'tk-profiles-css'; st.textContent = PM_CSS; document.head.appendChild(st); }
  hud._pmBox = box;
  pmRender(box, '', true);
}
async function pmRender(box, note = '', ahead = false) {
  const v = await ipcRenderer.invoke('tk:prof-list').catch(() => null);
  // (ahead: built off the page, ready for the GAME tab; profileManagerAhead)
  if (!box.isConnected && !(ahead && box === hud._pmBox)) return;
  box.textContent = '';
  // (the title in the game's own style, as its "Language")
  const h = document.createElement('h3');
  h.className = 'SettingsComponentStyle-dropDownTitle';
  h.textContent = 'Profiles';
  const hint = document.createElement('div');
  hint.className = 'tkp-hint';
  hint.textContent = 'Every setting (controls, mouse, graphics, sound, your HUD ...) is saved into the selected profile as you change it. Double-click a name to rename it.';
  box.append(h, hint);
  if (!v) { const n = document.createElement('div'); n.className = 'tkp-note'; n.textContent = 'Profiles show once the game has logged you in.'; box.append(n); return; }
  const list = document.createElement('div');
  list.className = 'tkp-list';
  for (const p of v.list) {
    const on = p.id === v.active;
    if (on) hud._profName = p.name;
    const row = document.createElement('div');
    const multi = v.list.length > 1;
    row.className = `tkp-row${on ? ' on' : ''}${multi ? ' multi' : ''}`;
    row._tkId = p.id;
    const dot = document.createElement('span'); dot.className = 'tkp-dot';
    const name = document.createElement('span'); name.className = 'tkp-name'; name.textContent = p.name;
    // (0.2.14, his wish, with more than one profile: a grip to drag the row into another place, and a star for the
    // account's main profile: deleting the one in use goes back to it)
    if (multi) {
      const grip = document.createElement('span');
      grip.className = 'tkp-grip'; grip.textContent = '⠿';
      grip.addEventListener('pointerdown', (e) => pmDrag(e, box, list, row, grip));
      grip.addEventListener('click', (e) => e.stopPropagation());
      const star = document.createElement('button');
      const isMain = p.id === v.main;
      star.className = `tkp-btn tkp-star${isMain ? ' main' : ''}`;
      star.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>';
      star.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (isMain) return;
        await ipcRenderer.invoke('tk:prof-main', p.id).catch(() => null);
        pmRender(box, `"${p.name}" is the main profile`);
      });
      row.append(grip, star);
    }
    row.append(dot, name);
    if (on) { const tag = document.createElement('span'); tag.className = 'tkp-tag'; tag.textContent = 'In use'; row.append(tag); }
    const share = document.createElement('button');
    share.className = 'tkp-btn tkp-ic c-share';  share.innerHTML = PM_SHARE; share.dataset.tip = 'Share code';
    share.addEventListener('click', (e) => { e.stopPropagation(); pmSharePanel(box, row, p, on, 'share'); });
    row.append(share);
    const reset = document.createElement('button');
    reset.className = 'tkp-btn tkp-ic c-reset';  reset.innerHTML = PM_RESET; reset.dataset.tip = 'Reset';
    reset.addEventListener('click', (e) => { e.stopPropagation(); pmSharePanel(box, row, p, on, 'reset'); });
    row.append(reset);
    // (a share code INTO this profile: replaces its settings, keeps its name. 0.2.14, his wish: a box to paste it into,
    // then Replace (before: straight from the clipboard))
    const paste = document.createElement('button');
    paste.className = 'tkp-btn tkp-ic c-paste';  paste.innerHTML = PM_PASTE; paste.dataset.tip = 'Paste code';
    paste.addEventListener('click', (e) => {
      e.stopPropagation();
      pmCodePanel(box, row, 'paste', `Paste a code into "${p.name}": it replaces this profile's settings`, 'Replace', async (code) => {
        if (on && accInBattle()) return 'Leave the battle to change the profile in use';
        if (on) { hud._profSwitching = true; saveNow(); }
        const r = await ipcRenderer.invoke('tk:prof-paste', p.id, on ? gamePrefs() : null, code).catch(() => null);
        if (!r || r.error) { hud._profSwitching = false; return (r && r.error) || 'Could not paste it'; }
        if (r.reload) { pmSwitchTo(r); return null; }
        pmRender(box, `"${p.name}" now has the code's ${r.parts || 'settings'}`);
        return null;
      });
    });
    row.append(paste);
    if (v.list.length > 1) {
      const del = document.createElement('button');
      del.className = 'tkp-btn tkp-ic del c-del';  del.innerHTML = PM_BIN; del.dataset.tip = 'Delete';
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        // (Shift + click: deleted at once)
        if (!del.classList.contains('sure') && !e.shiftKey) {
          del.classList.add('sure'); del.innerHTML = `${PM_BIN}<span>Delete?</span>`;
          setTimeout(() => { if (del.isConnected) { del.classList.remove('sure'); del.innerHTML = PM_BIN; } }, 3000);
          return;
        }
        if (on && accInBattle()) { pmNote(box, 'Leave the battle to delete the profile in use'); return; }
        const r = await ipcRenderer.invoke('tk:prof-delete', p.id).catch(() => null);
        if (r && r.reload) { pmSwitchTo(r); return; }
        pmRender(box, r ? `"${p.name}" deleted` : '');
      });
      row.append(del);
    }
    row.addEventListener('click', () => { if (!on) pmSelect(box, p.id); });
    name.addEventListener('dblclick', (e) => { e.stopPropagation(); pmRename(box, row, name, p); });
    list.append(row);
  }
  const bar = document.createElement('div');
  bar.className = 'tkp-bar';
  const add = document.createElement('button');
  add.className = 'tkp-big prime'; add.textContent = '+ New profile'; 
  add.addEventListener('click', async () => {
    saveNow();
    const r = await ipcRenderer.invoke('tk:prof-new', gamePrefs()).catch(() => null);
    if (!r) { pmNote(box, 'Could not add one (30 at most)'); return; }
    hud._profPid = r.pid;
    hud._profSent = JSON.stringify(gamePrefs());
    pmRender(box, 'New profile: a copy of the one you had, now in use');
  });
  const imp = document.createElement('button');
  imp.className = 'tkp-big'; imp.textContent = 'Import code'; 
  imp.addEventListener('click', () => {
    pmCodePanel(box, bar, 'import', 'Paste a code: it becomes a new profile, in use', 'Import', async (code) => {
      if (accInBattle()) return 'Leave the battle to import a profile';
      hud._profSwitching = true;
      saveNow();
      const r = await ipcRenderer.invoke('tk:prof-import', gamePrefs(), code).catch(() => null);
      if (!r || r.error) { hud._profSwitching = false; return (r && r.error) || 'Could not import it'; }
      pmSwitchTo(r);
      return null;
    });
  });
  bar.append(add, imp);
  // (0.2.14, his wish: the starred main account's settings as a new profile, in use, like Import code; not shown on the
  // main account itself or without one)
  if (v.fromMain) {
    const fm = document.createElement('button');
    fm.className = 'tkp-big'; fm.textContent = 'Import from main account';
    // (one of yours has exactly its settings already, main.js shareSame: greyed out; a click says why, his wish)
    const have = v.fromMainHave;
    if (have) fm.classList.add('off');
    // (asked first, his wish: a small card floating under the button, Import / Cancel; the button again, a click
    // elsewhere or Esc closes it)
    fm.addEventListener('click', () => {
      const was = bar.querySelector('.tkp-pop');
      if (was) { was._close(); return; }
      const pop = document.createElement('div');
      pop.className = 'tkp-pop';
      const t = document.createElement('div');
      t.className = 'tkp-pop-t';
      t.textContent = have ? 'Nothing new to import' : `Import all settings from ${v.fromMain}?`;
      const s = document.createElement('div');
      s.className = 'tkp-pop-s';
      s.textContent = have ? `The profile "${have}" has ${v.fromMain}'s settings already.` : `As a new profile, or into the one in use ("${(v.list.find((x) => x.id === v.active) || {}).name || 'current'}"). Your graphics stay.`;
      const err = document.createElement('div');
      err.className = 'tkp-sh-err';
      const row = document.createElement('div');
      row.className = 'tkp-pop-b';
      // (0.2.14, his wish: a new profile, or the one in use replaced)
      const go = document.createElement('button');
      go.className = 'tkp-pop-yes'; go.textContent = 'New profile';
      const rep = document.createElement('button');
      rep.className = 'tkp-pop-rep'; rep.textContent = 'Replace current';
      const no = document.createElement('button');
      no.className = 'tkp-pop-no'; no.textContent = 'Cancel';
      row.append(go, rep, no);
      pop.append(t, s, ...(have ? [] : [err, row]));
      if (have) pop.classList.add('info');
      const away = (e) => { if (!e.composedPath().includes(pop) && !e.composedPath().includes(fm)) close(); };
      const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
      const close = () => {
        window.removeEventListener('pointerdown', away, true);
        window.removeEventListener('keydown', esc, true);
        pop.classList.remove('in');
        setTimeout(() => pop.remove(), 120);
      };
      pop._close = close;
      if (have) setTimeout(() => { if (pop.isConnected && pop.classList.contains('in')) close(); }, 3000); // (just a note: goes by itself)
      no.addEventListener('click', close);
      const run = async (into) => {
        if (accInBattle()) { err.textContent = 'Leave the battle to import a profile'; return; }
        go.disabled = rep.disabled = true;
        hud._profSwitching = true;
        saveNow();
        const r = await ipcRenderer.invoke('tk:prof-from-main', gamePrefs(), into).catch(() => null);
        if (!r || r.error) { hud._profSwitching = false; go.disabled = rep.disabled = false; err.textContent = (r && r.error) || 'Could not import it'; return; }
        pmSwitchTo(r);
      };
      go.addEventListener('click', () => run('new'));
      rep.addEventListener('click', () => run('current'));
      // (under the button, its left edge lined up; the pointer over the button's middle)
      pop.style.left = `${fm.offsetLeft}px`;
      pop.style.top = `${fm.offsetTop + fm.offsetHeight + 10}px`;
      pop.style.setProperty('--tkp-arrow', `${Math.round(fm.offsetWidth / 2) - 6}px`);
      bar.append(pop);
      requestAnimationFrame(() => pop.classList.add('in'));
      window.addEventListener('pointerdown', away, true);
      window.addEventListener('keydown', esc, true);
    });
    bar.append(fm);
  }
  const nt = document.createElement('div');
  nt.className = 'tkp-note';
  nt.textContent = note;
  // (the game's own separator line under the block, as between its settings)
  const line = document.createElement('div');
  line.className = 'SettingsComponentStyle-borderLineOption';
  line.style.marginTop = '1em';
  box.append(list, bar, nt, line);
}
/*
 * Share: pick the parts the code carries (0.1.231, his wish). Opens under the profile's row; the choice is
 * remembered (this PC's browser storage). Pasting / importing such a code changes only those parts.
 */
const PM_SHARE_LS = 'tk-share-off';
// (reset, 0.1.233: the game's battle / controls / sound picked to begin with; HUD, switches, keys and battle presets
// only when ticked: presets are your own work)
const PM_RESET_ON = ['gBattle', 'gControl', 'gAudio'];
async function pmSharePanel(box, row, p, on, mode = 'share') {
  if (box._tkPanelBusy) return; // (a quick second click while its parts are asked: one panel, not two)
  const open = box.querySelector('.tkp-share');
  if (open) { const same = open.previousElementSibling === row && open.dataset.mode === mode; open.remove(); if (same) return; }
  if (on) { saveNow(); profileGameSave(); } // (the newest client and game settings into it first)
  box._tkPanelBusy = true;
  const parts = await ipcRenderer.invoke('tk:prof-parts', p.id).catch(() => null);
  box._tkPanelBusy = false;
  if (!parts || !row.isConnected) { pmNote(box, 'Could not read that profile'); return; }
  const reset = mode === 'reset';
  let off = [];
  if (reset) off = parts.map((x) => x.id).filter((x) => !PM_RESET_ON.includes(x));
  else try { off = JSON.parse(localStorage.getItem(PM_SHARE_LS) || '[]'); } catch (e) { /* all on */ }
  const el = document.createElement('div');
  el.className = `tkp-share${reset ? ' reset' : ''}`;
  el.dataset.mode = mode;
  const head = document.createElement('div');
  head.className = 'tkp-sh-head';
  head.textContent = reset ? `Reset "${p.name}": back to the defaults (graphics stay)` : `Share "${p.name}": what goes into the code`;
  const grid = document.createElement('div');
  grid.className = 'tkp-sh-grid';
  for (const x of parts) {
    const lab = document.createElement('label');
    lab.className = 'tkp-sh-part';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.value = x.id; cb.checked = !off.includes(x.id);
    const extra = x.n == null ? '' : x.id === 'hud' || x.id === 'battlePresets' ? ` (${x.n})` : x.n ? '' : ' (defaults)';
    const t = document.createElement('span');
    t.textContent = x.label + extra;
    lab.append(cb, t);
    grid.append(lab);
  }
  const bar = document.createElement('div');
  bar.className = 'tkp-sh-bar';
  const copy = document.createElement('button');
  copy.className = `tkp-big${reset ? ' danger' : ''}`; copy.textContent = reset ? 'Reset' : 'Copy code';
  const chosen = () => [...grid.querySelectorAll('input')].filter((c) => c.checked).map((c) => c.value);
  // (share: the code in a box above Copy code, 0.2.14, his wish: follows the ticks and, for the profile in use, your
  // changes (asked again every 1.5 s while the panel is open); a click in it selects it all, for Ctrl+C)
  const ta = reset ? null : pmCodeBox(true);
  const look = async () => {
    if (!ta || !el.isConnected) return;
    const want = chosen();
    const code = want.length ? await ipcRenderer.invoke('tk:prof-export', p.id, want, true).catch(() => null) : '';
    if (!el.isConnected || typeof code !== 'string' || ta.value === code) return;
    const all = document.activeElement === ta || (root && root.activeElement === ta);
    ta.value = code;
    if (all) ta.select();
  };
  if (ta) {
    const iv = setInterval(() => { if (!el.isConnected) clearInterval(iv); else look(); }, 1500);
  }
  grid.addEventListener('change', () => {
    copy.disabled = !chosen().length;
    if (reset) { copy.classList.remove('sure'); copy.textContent = 'Reset'; return; } // (the reset's ticks aren't kept)
    try { localStorage.setItem(PM_SHARE_LS, JSON.stringify([...grid.querySelectorAll('input')].filter((c) => !c.checked).map((c) => c.value))); } catch (e) { /* not kept */ }
    look();
  });
  copy.disabled = !chosen().length;
  copy.addEventListener('click', async () => {
    const want = chosen();
    if (reset) {
      // (asks once more, as delete: "Sure? Reset")
      if (!copy.classList.contains('sure')) {
        copy.classList.add('sure'); copy.textContent = 'Sure? Reset';
        setTimeout(() => { if (copy.isConnected) { copy.classList.remove('sure'); copy.textContent = 'Reset'; } }, 3000);
        return;
      }
      if (on && accInBattle()) { pmNote(box, 'Leave the battle to reset the profile in use'); return; }
      if (on) { hud._profSwitching = true; saveNow(); }
      const r = await ipcRenderer.invoke('tk:prof-reset', p.id, want, on ? gamePrefs() : null).catch(() => null);
      if (!r || r.error) { hud._profSwitching = false; pmNote(box, (r && r.error) || 'Could not reset it'); return; }
      if (r.reload) { pmSwitchTo(r); return; }
      pmRender(box, `"${p.name}": ${r.reset} back to the defaults`);
      return;
    }
    if (on) { saveNow(); profileGameSave(); } // (the newest settings in it)
    const code = await ipcRenderer.invoke('tk:prof-export', p.id, want).catch(() => null);
    if (typeof code !== 'string') { pmNote(box, 'Could not make its code'); return; }
    if (ta) ta.value = code;
    // ("Copied ✓": same size; the tick comes from another font, which made the button taller)
    if (!copy.style.width) { const b = copy.getBoundingClientRect(); copy.style.width = `${b.width}px`; copy.style.height = `${b.height}px`; }
    copy.textContent = 'Copied ✓';
    copy.classList.add('ok');
    clearTimeout(copy._tkT);
    copy._tkT = setTimeout(() => { if (copy.isConnected) { copy.textContent = 'Copy code'; copy.classList.remove('ok'); } }, 1500);
    pmNote(box, '');
  });
  // (All on / All off, as in battle creation)
  const setAll = (v) => { grid.querySelectorAll('input').forEach((c) => { c.checked = v; }); grid.dispatchEvent(new Event('change')); };
  const allOn = document.createElement('button');
  allOn.className = 'tkp-btn'; allOn.textContent = 'All on';
  allOn.addEventListener('click', () => setAll(true));
  const allOff = document.createElement('button');
  allOff.className = 'tkp-btn'; allOff.textContent = 'All off';
  allOff.addEventListener('click', () => setAll(false));
  bar.append(copy, allOn, allOff);
  el.append(head, grid, ...(ta ? [ta] : []), bar);
  row.after(el);
  if (ta) look(); // (only now: look() leaves a panel alone that isn't on the page; it came 1.5 s late)
}
/*
 * A profile dragged by its grip (0.2.14, his wish): the row follows the pointer and the list makes room as it passes a
 * neighbour's middle; let go = the new order saved (main.js tk:prof-order).
 */
function pmDrag(e, box, list, row, grip) {
  box.querySelectorAll('.tkp-share').forEach((x) => x.remove()); // (an open share / paste box under a row: closed)
  listDrag(e, list, row, grip, '.tkp-row', async (rows) => {
    await ipcRenderer.invoke('tk:prof-order', rows.map((r) => r._tkId)).catch(() => null);
    pmRender(box);
  });
}
/*
 * A list's row dragged by its grip (profiles, battle presets; 0.2.14): the row follows the pointer, the others make room
 * as it passes their middle; let go = done(rows in the new order), only when the order changed.
 */
function listDrag(e, list, row, grip, sel, done) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  const rows = () => [...list.querySelectorAll(`:scope > ${sel}`)];
  const before = rows();
  const grab = e.clientY - row.getBoundingClientRect().top;
  const mid = (r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; };
  const prevRow = () => { let p = row.previousElementSibling; while (p && !p.matches(sel)) p = p.previousElementSibling; return p; };
  const nextRow = () => { let n = row.nextElementSibling; while (n && !n.matches(sel)) n = n.nextElementSibling; return n; };
  row.classList.add('drag');
  try { grip.setPointerCapture(e.pointerId); } catch (err) { /* window listeners still follow */ }
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    ev.preventDefault();
    const y = ev.clientY;
    row.style.transform = '';
    for (let p = prevRow(); p && y < mid(p); p = prevRow()) p.before(row);
    for (let n = nextRow(); n && y > mid(n); n = nextRow()) n.after(row);
    row.style.transform = `translateY(${y - grab - row.getBoundingClientRect().top}px)`;
  };
  const up = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
    row.style.transform = '';
    row.classList.remove('drag');
    const now = rows();
    if (now.some((r, k) => r !== before[k])) done(now);
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
}
function pmNote(box, text) {
  const n = box.querySelector('.tkp-note');
  if (n) n.textContent = text;
}
/** A box for a profile code: shown (read only, selected on a click) or to paste into. */
function pmCodeBox(readOnly) {
  // (shown: one line, cut with "…", the whole code selected / copied; to paste into: a box of a few lines)
  const ta = document.createElement(readOnly ? 'input' : 'textarea');
  ta.className = readOnly ? 'tkp-code line' : 'tkp-code';
  ta.setAttribute('data-tk-input', '');
  ta.spellcheck = false;
  ta.readOnly = readOnly;
  if (readOnly) {
    for (const t of ['focus', 'click']) ta.addEventListener(t, () => ta.select());
    // (a click anywhere else lets go of it: the game's page keeps the focus where it is on many clicks, and the
    // selection stayed blue)
    ta.addEventListener('focus', () => {
      const away = (e) => {
        if (e.composedPath().includes(ta)) return;
        window.removeEventListener('pointerdown', away, true);
        if (!ta.isConnected) return;
        try { ta.setSelectionRange(0, 0); } catch (err) { /* gone */ }
        ta.blur();
      };
      window.addEventListener('pointerdown', away, true);
    });
  }
  else ta.placeholder = 'Paste the code here (Ctrl+V)';
  return ta;
}
/*
 * Paste a code (0.2.14, his wish: a box to paste into, then the button; before, paste / import took the clipboard at
 * once): a panel under `after` (a profile's row: into it; the bottom bar: Import). run(code) -> null = done, or an error
 * text shown in the panel. The same button again closes it.
 */
function pmCodePanel(box, after, mode, title, label, run) {
  const open = box.querySelector('.tkp-share');
  if (open) { const same = open.previousElementSibling === after && open.dataset.mode === mode; open.remove(); if (same) return; }
  const el = document.createElement('div');
  el.className = 'tkp-share';
  el.dataset.mode = mode;
  const head = document.createElement('div');
  head.className = 'tkp-sh-head';
  head.textContent = title;
  const ta = pmCodeBox(false);
  const bar = document.createElement('div');
  bar.className = 'tkp-sh-bar';
  const go = document.createElement('button');
  go.className = `tkp-big${mode === 'paste' ? ' danger' : ''}`; go.textContent = label;
  const ok = () => /TKPROF1\.[A-Za-z0-9_-]{8,}/.test(ta.value);
  go.disabled = true;
  const err = document.createElement('span');
  err.className = 'tkp-sh-err';
  ta.addEventListener('input', () => { go.disabled = !ok(); err.textContent = ''; });
  go.addEventListener('click', async () => {
    if (!ok() || go.disabled) return;
    go.disabled = true;
    const msg = await run(ta.value.trim());
    if (msg && el.isConnected) { err.textContent = msg; go.disabled = !ok(); }
  });
  const cancel = document.createElement('button');
  cancel.className = 'tkp-btn'; cancel.textContent = 'Cancel';
  cancel.addEventListener('click', () => el.remove());
  bar.append(go, cancel, err);
  el.append(head, ta, bar);
  after.after(el);
  requestAnimationFrame(() => ta.focus());
}
async function pmSelect(box, id) {
  if (accInBattle()) { pmNote(box, 'Leave the battle to change profiles'); return; }
  hud._profSwitching = true;
  saveNow(); // (a change still waiting goes into the profile you leave)
  const r = await ipcRenderer.invoke('tk:prof-select', id, gamePrefs()).catch(() => null);
  if (!r || r.same) { hud._profSwitching = false; return; }
  pmSwitchTo(r);
}
/** Another profile in use: its game settings into the storage, the page starts again with it. */
function pmSwitchTo(r) {
  hud._profSwitching = true;
  if (r.game && typeof r.game === 'object') writeGamePrefs(r.game, hud._profKey);
  hud._profPid = r.pid;
  ipcRenderer.send('tk:log', 'profiles: profile changed, starting again');
  setTimeout(() => location.reload(), 120);
}
function pmRename(box, row, name, p) {
  const input = document.createElement('input');
  input.className = 'tkp-edit';
  input.setAttribute('data-tk-input', '');
  input.value = p.name;
  input.maxLength = 40;
  let done = false;
  const finish = async (keep) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (keep && v && v !== p.name) {
      const r = await ipcRenderer.invoke('tk:prof-rename', p.id, v).catch(() => null);
      pmRender(box, r && r.error ? r.error : '');
    } else pmRender(box);
  };
  input._onEnter = () => finish(true);
  input._onEscape = () => finish(false);
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
  name.replaceWith(input);
  input.focus();
  input.select();
}
window.addEventListener('pagehide', () => { try { profileGameSave(); } catch (e) { /* closing */ } });
/** The top bar's fullscreen cell: the block around the "F11" label (cached while it's there). */
/*
 * The top bar's fullscreen cell ("F11"), for the account button and the clock beside it. Found by its place IN the top
 * bar (the wide, low block around it), not on the screen: the game slides its bar in (e.g. the settings opened from
 * the pause menu), and measured against the window it only counted once the slide had ended, so the buttons came
 * late (0.2.4).
 */
function topBarOf(el) {
  for (let e = el, i = 0; e && e !== document.body && i < 14; i++, e = e.parentElement) {
    const r = e.getBoundingClientRect();
    // (nearly the window's width and in its upper part: not a row of the Controls list, which has "F11" too)
    if (r.width >= innerWidth * 0.75 && r.height >= 30 && r.height < 160 && r.top < innerHeight * 0.3) return e;
  }
  return null;
}
function accFullscreenCell() {
  if (hud._accCell && hud._accCell.isConnected && hud._accCell.getBoundingClientRect().height > 0) return hud._accCell;
  hud._accCell = null;
  // (quick: by the classes the cell had when it was last found, no 250 ms wait. After leaving a battle the buttons came
  // ~0.25 s after the top bar: the search had just run in the battle; 0.2.12)
  if (hud._accCellCls) {
    for (const c of document.querySelectorAll(hud._accCellCls)) {
      if (c.matches('[data-tk-accbtn], [data-tk-clock]') || c.closest('#tk-hud-ui') || !c.nextElementSibling) continue;
      if (![c, ...c.querySelectorAll('*')].some((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim() === 'F11'))) continue;
      const r = c.getBoundingClientRect();
      const bar = topBarOf(c);
      if (r.height > 0 && bar && r.top - bar.getBoundingClientRect().top <= 4) { hud._accCell = c; return c; }
    }
  }
  // (the browser's own search for an element with the text "F11"; without a top bar, e.g. in battle,
  // at most every 250 ms)
  const since = Date.now() - (hud._accLook || 0);
  if (since < 250) {
    // (asked too early: once more when the 250 ms are up. Without it a bar sliding in, e.g. the settings from the pause
    // menu, waited for the next change on the page or the 1 s tick before its buttons came; 0.2.5)
    if (!hud._accRetry) hud._accRetry = setTimeout(() => { hud._accRetry = 0; try { accButton(); topClock(); } catch (e) { /* next tick */ } }, 255 - since);
    return null;
  }
  hud._accLook = Date.now();
  let found;
  try { found = document.evaluate('//body//*[normalize-space(text())="F11"]', document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); } catch (e) { return null; }
  for (let n = 0; n < found.snapshotLength; n++) {
    const tEl = found.snapshotItem(n);
    if (tEl.closest('[data-tk-accbtn], #tk-hud-ui')) continue;
    // (positions counted from the top bar's top, wherever the bar is right now)
    const bar = topBarOf(tEl);
    const top0 = bar ? bar.getBoundingClientRect().top : 0; // (no bar found: the window's top, as before)
    if (tEl.getBoundingClientRect().top - top0 > 60) continue;
    // up to the cell: the biggest button-sized block starting at the bar's very top
    let el = tEl, cell = null;
    for (let i = 0; el && el !== document.body && i < 8; i++, el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (r.width > 170 || r.height > 140) break;
      if (r.top - top0 <= 4 && r.width >= 40 && r.height >= 40) cell = el;
    }
    if (cell && cell.nextElementSibling) {
      hud._accCell = cell;
      if (cell.classList.length) hud._accCellCls = [...cell.classList].map((x) => `.${CSS.escape(x)}`).join('');
      return cell;
    }
  }
  return null;
}
/** A battle running (also while its pause menu shows the battle list)? */
function accInBattle() {
  try { const nav = window.__tkNav, store = lobbyStore(); return !!(nav && nav.inBattle && store && nav.inBattle(store)); } catch (e) { return false; }
}
/** The account button: usable in a battle too (its menu leaves out switching then); an open menu follows. */
function accLockLook(btn) {
  const inBattle = accInBattle();
  if (btn._locked === inBattle) return;
  btn._locked = inBattle;
  btn.style.opacity = '';
  btn.style.cursor = 'pointer';
  
  if (hud._accOpen) renderAccounts();
}
/** A short note right under the account button (where the eyes are when it's clicked); a toast without it. */
function accNote(text) {
  const btn = document.querySelector('[data-tk-accbtn]');
  const r = btn && btn.getBoundingClientRect();
  if (!r || !r.width) { lobbyToast(text); return; }
  document.querySelectorAll('[data-tk-accnote]').forEach((x) => x.remove());
  const n = document.createElement('div');
  n.setAttribute('data-tk-accnote', '');
  n.textContent = text;
  n.style.cssText = `position:fixed;z-index:2147480900;top:${Math.round(r.bottom + 8)}px;left:0;padding:6px 10px;border-radius:6px;white-space:nowrap;`
    + 'background:#0f2633;border:1px solid rgba(255,255,255,.16);color:#fff;font:13px RubikRegular,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.4);'
    + 'transition:opacity .3s;pointer-events:none';
  document.body.append(n);
  // centred under the button, kept inside the window
  const w = n.offsetWidth;
  n.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)))}px`;
  setTimeout(() => { n.style.opacity = '0'; }, 2200);
  setTimeout(() => n.remove(), 2600);
}
/**
 * Your name in the top bar (left, "[clan] name" over the XP bar): a click opens your profile, the address the
 * players' menu's Profile item opens (window.__tkProfile, patch selfMenu).
 */
// the game's hover colour of players' names (its nickname style: rgb 255,188,9 with the hand pointer)
const NAME_HOVER = 'rgb(255, 188, 9)';
function openMyProfile() {
  const s = lobbyStore(), m = s && window.__tkNav && window.__tkNav.me(s);
  const url = m && window.__tkProfile && window.__tkProfile(s, m.name);
  if (url) window.open(url, '_blank');
}
// Players' profiles (the menu's Profile item, your name top left) open in a window of the client, not the browser
// (a minimized browser stayed minimized): window.open of an address starting with the game's profile link
// (window.__tkProfile, patch selfMenu) goes to main.js (tk:open-profile).
{
  const open = window.open;
  window.open = function (url, ...rest) {
    try {
      const s = lobbyStore();
      const base = s && window.__tkProfile && (window.__tkProfile(s, 'x') || '').slice(0, -1);
      if (settings.profileWindow !== false && base && typeof url === 'string' && url.length > base.length && url.startsWith(base)) {
        ipcRenderer.send('tk:open-profile', url);
        return null;
      }
    } catch (e) { /* the normal way */ }
    return open.call(this, url, ...rest);
  };
}
/*
 * In a battle the Tab statistics layer (BattleTabStatisticComponentStyle-container) lies over the whole screen even
 * while Tab is closed, so your name in the player info never gets the mouse: hover and click found by position.
 */
function battleNameAt(x, y) {
  for (const el of document.querySelectorAll('.BattleHudComponentStyle-hudContainer [data-tk-profname]')) {
    const r = el.getBoundingClientRect();
    if (!r.width || x < r.left || x > r.right || y < r.top || y > r.bottom || getComputedStyle(el).visibility === 'hidden') continue;
    // (only under the name itself or that see-through layer: not under a menu or window of the game)
    const top = document.elementFromPoint(x, y);
    if (top && (el.contains(top) || (typeof top.className === 'string' && /(^|\s)BattleTabStatisticComponentStyle-container(\s|$)/.test(top.className)))) return el;
  }
  return null;
}
window.addEventListener('mousemove', (e) => {
  const el = settings.selfMenu === false ? null : battleNameAt(e.clientX, e.clientY);
  const old = document.querySelector('[data-tk-profhot]');
  if (old && old !== el) old.removeAttribute('data-tk-profhot');
  if (el && !el.hasAttribute('data-tk-profhot')) el.setAttribute('data-tk-profhot', '');
  document.documentElement.toggleAttribute('data-tk-profcursor', !!el);
}, { capture: true, passive: true });
for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click']) {
  window.addEventListener(t, (e) => {
    if (settings.selfMenu === false || e.button !== 0) return;
    const el = battleNameAt(e.clientX, e.clientY);
    if (!el || el.contains(e.target)) return; // (reached it directly: its own click)
    e.preventDefault(); e.stopPropagation();
    if (t === 'click') openMyProfile();
  }, true);
}
/** In `root`: the element with your name ("[clan] name"), the box holding both when the tag is apart. */
function myNameIn(root, me) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let hit = null;
  const tagged = `[${me.clan}] ${me.name}`;
  while (walk.nextNode()) {
    const v = walk.currentNode.nodeValue.replace(/\s+/g, ' ').trim();
    if (v === me.name || v === tagged) { hit = walk.currentNode.parentElement; break; }
  }
  if (!hit) return null;
  if (me.clan && !hit.textContent.includes('[') && hit.parentElement && hit.parentElement.textContent.replace(/\s+/g, ' ').trim() === tagged) hit = hit.parentElement;
  return hit;
}
/**
 * Your own name, patch selfMenu: (1) in the top bar (lobby) and the battle's player info (top left): hover in the
 * game's name colour, a click opens your profile (window.__tkProfile: the menu's Profile address); (2) your row in
 * Tab / the end screen's table: the game's menu opens there now (patch), the name gets the hover look the game
 * leaves out for you.
 */
function profileName() {
  const nav = window.__tkNav, store = lobbyStore();
  let me = null;
  try { me = settings.selfMenu !== false && window.__tkProfile && nav && nav.me && store ? nav.me(store) : null; } catch (e) { me = null; }
  if (me && !me.name) me = null;
  for (const a of ['data-tk-profname', 'data-tk-selfname']) {
    for (const el of document.querySelectorAll(`[${a}]`)) {
      if (!me || !el.textContent.includes(me.name)) { el.removeAttribute(a); if (a === 'data-tk-profname') el.removeAttribute('title'); }
    }
  }
  if (!me) return;
  if (!document.getElementById('tk-profname-css')) {
    const st = document.createElement('style');
    st.id = 'tk-profname-css';
    st.textContent = `[data-tk-profname], [data-tk-selfname] { cursor: pointer !important; pointer-events: auto !important; }
[data-tk-profname]:hover, [data-tk-profname]:hover *, [data-tk-selfname]:hover, [data-tk-selfname]:hover *,
[data-tk-profhot], [data-tk-profhot] * { color: ${NAME_HOVER} !important; }
html[data-tk-profcursor], html[data-tk-profcursor] * { cursor: pointer !important; }`;
    document.head.appendChild(st);
  }
  // (1) top bar, battle player info
  for (const box of document.querySelectorAll('.UserInfoContainerStyle-userTitleContainer')) {
    if (box.querySelector('[data-tk-profname]')) continue;
    const hit = myNameIn(box, me);
    if (!hit) continue;
    hit.setAttribute('data-tk-profname', '');
    
    if (hit._tkProf) continue;
    hit._tkProf = true;
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) hit.addEventListener(t, (e) => { if (hit.hasAttribute('data-tk-profname')) e.stopPropagation(); });
    hit.addEventListener('click', (e) => {
      if (!hit.hasAttribute('data-tk-profname')) return;
      e.preventDefault(); e.stopPropagation();
      openMyProfile();
    });
  }
  // (2) your row in Tab / the end screen (the game's own click opens the menu: only the look here)
  for (const table of document.querySelectorAll('[class*="BattleTabStatisticComponentStyle-"] table, .BattleKillBoardComponentStyle-tableContainer table')) {
    if (table.querySelector('[data-tk-selfname]')) continue;
    const hit = myNameIn(table, me);
    if (hit && !hit.querySelector('img')) hit.setAttribute('data-tk-selfname', '');
  }
}
/*
 * The time and date in the top bar (setting topClock): a copy of the game's fullscreen cell (the bar's height, lines,
 * spacing), emptied, right BEFORE it (between the crystals and fullscreen). The time big, the date small under it, in
 * the system's own format; the numbers in the look of the crystals' count. Updated every second.
 */
function topClock() {
  let clk = document.querySelector('[data-tk-clock]');
  const cell = settings.topClock === false ? null : accFullscreenCell();
  if (!cell) { if (clk) clk.remove(); return; }
  // (its sizes are taken from the top bar as it is when it's made; the game scales its bar with the window: the bar
  // at another size makes it anew, so it doesn't stay at the old size; 0.2.6)
  const num0 = document.querySelector('.HeaderCommonStyle-icons span');
  const sizeKey = `${Math.round(cell.getBoundingClientRect().width)}|${num0 ? getComputedStyle(num0).fontSize : ''}`;
  if (!clk || !clk.isConnected || clk.nextElementSibling !== cell || clk._size !== sizeKey) {
    if (clk) clk.remove();
    clk = cell.cloneNode(false); // (the cell itself, without its icon and "F11")
    clk._size = sizeKey;
    clk.setAttribute('data-tk-clock', '');
    clk.removeAttribute('title');
    const cs = getComputedStyle(cell);
    // (its right line would double the fullscreen cell's left one)
    if (parseFloat(cs.borderLeftWidth) > 0 && parseFloat(cs.borderRightWidth) > 0) clk.style.borderRight = 'none';
    const num = document.querySelector('.HeaderCommonStyle-icons span');
    const ns = num ? getComputedStyle(num) : null;
    clk.style.cssText += ';width:' + cs.width + ';min-width:' + cs.width + ';max-width:' + cs.width + ';padding:0;box-sizing:' + cs.boxSizing + ';display:flex;flex-direction:column;'
      + 'align-items:center;justify-content:center;gap:.1em;cursor:default;pointer-events:none;white-space:nowrap';
    const t = document.createElement('span');
    t.setAttribute('data-t', '');
    t.style.cssText = `color:#fff;font-family:${ns ? ns.fontFamily : 'inherit'};font-weight:${ns ? ns.fontWeight : 700};font-size:${ns ? `${parseFloat(ns.fontSize) * 1.27}px` : '1.5em'};line-height:1.1;font-variant-numeric:tabular-nums`;
    const d = document.createElement('span');
    d.setAttribute('data-d', '');
    d.style.cssText = `color:rgb(226,235,255);font-family:${ns ? ns.fontFamily : 'inherit'};font-size:${ns ? `${parseFloat(ns.fontSize) * 0.8}px` : '.95em'};line-height:1.1;letter-spacing:.02em`;
    // (the day written out under the date, a touch smaller)
    const w = d.cloneNode(false);
    w.removeAttribute('data-d');
    w.setAttribute('data-w', '');
    w.style.fontSize = ns ? `${parseFloat(ns.fontSize) * 0.7}px` : '.85em';
    w.style.opacity = '.8';
    w.style.color = 'rgb(191,213,255)'; // (the date lighter, the day the bar's blue: the two lines apart)
    clk.append(t, d, w);
    // (a click: the world clock under it; the game never sees these presses)
    for (const ev of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) clk.addEventListener(ev, (e) => e.stopPropagation());
    clk.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (settings.clockZones !== false) worldClockToggle(clk); });
    cell.before(clk);
  }
  // (clickable only with the world clock on)
  const zones = settings.clockZones !== false;
  if (clk.style.pointerEvents !== (zones ? 'auto' : 'none')) {
    clk.style.pointerEvents = zones ? 'auto' : 'none';
    clk.style.cursor = zones ? 'pointer' : 'default';
    
  }
  if (!zones) worldClockClose();
  const now = new Date();
  // (24 h or AM / PM, setting clockFormat; with AM / PM the "PM" small beside the time, which keeps its size)
  const [time, period] = clockText(now);
  // (his layout: the time, under it "23. Nov", under that the day written out: "Monday"; names in the system's language)
  // (his choice, the US form: "Nov. 23"; the dot only after a shortened name: "May 23"; German short months already end
  // in one, "Nov.": not twice)
  const mShort = now.toLocaleDateString(undefined, { month: 'short' }).replace(/\.$/, '');
  const mLong = now.toLocaleDateString(undefined, { month: 'long' });
  const date = `${mShort}${mShort.toLowerCase() === mLong.toLowerCase() ? '' : '.'} ${now.getDate()}`;
  const day = now.toLocaleDateString(undefined, { weekday: 'long' });
  const t = clk.querySelector('[data-t]'), d = clk.querySelector('[data-d]'), w = clk.querySelector('[data-w]');
  if (t && t._v !== `${time}|${period}`) {
    t._v = `${time}|${period}`;
    t.textContent = time;
    if (period) {
      const p = document.createElement('span');
      p.textContent = period;
      p.style.cssText = 'font-size:.5em;font-weight:600;margin-left:.2em;opacity:.85;letter-spacing:.02em';
      t.append(p);
    }
  }
  if (d && d.textContent !== date) d.textContent = date;
  if (w && w.textContent !== day) w.textContent = day;
}
setInterval(() => {
  try {
    if (document.querySelector('[data-tk-clock]')) topClock(); else worldClockClose(); // (no top bar: no world clock)
    worldClockRender();
    worldClockPlace();
  } catch (e) { /* next second */ }
}, 1000);

/** A time as [time, period] in the clock's format: ['21:06', ''] or ['9:06', 'PM']; tz = another time zone. */
function clockText(d, tz) {
  const h12 = settings.clockFormat === '12';
  const parts = new Intl.DateTimeFormat(h12 ? 'en-US' : undefined, { hour: h12 ? 'numeric' : '2-digit', minute: '2-digit', hourCycle: h12 ? 'h12' : 'h23',
    ...(tz ? { timeZone: tz } : {}) }).formatToParts(d);
  const v = (type) => (parts.find((p) => p.type === type) || {}).value || '';
  return [`${v('hour')}:${v('minute')}`, h12 ? v('dayPeriod').toUpperCase() : ''];
}

/*
 * World clock (0.2.5, his wish, setting clockZones): a click on the top bar's clock shows the time in big cities where
 * Tanki is played, like a phone's world clock: the city, today / tomorrow / yesterday there, the difference to you,
 * the time in the clock's format. Your own time zone is marked. Closes on a click outside, Esc or the clock again.
 */
const WORLD_CITIES = [
  ['Los Angeles', 'America/Los_Angeles'], ['New York', 'America/New_York'], ['São Paulo', 'America/Sao_Paulo'],
  ['London', 'Europe/London'], ['Berlin', 'Europe/Berlin'], ['Kyiv', 'Europe/Kyiv'], ['Istanbul', 'Europe/Istanbul'],
  ['Moscow', 'Europe/Moscow'], ['Dubai', 'Asia/Dubai'], ['New Delhi', 'Asia/Kolkata'], ['Tokyo', 'Asia/Tokyo'], ['Sydney', 'Australia/Sydney'],
];
const WC_CSS = `
[data-tk-worldclock] { position: fixed; z-index: 2147483000; width: 290px; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden; color: #fff;
  font: 13px RubikRegular, system-ui, sans-serif; background: rgba(8,22,32,.97); border: 1px solid rgba(191,213,255,.22);
  box-shadow: 0 10px 34px rgba(0,0,0,.6); opacity: 0; translate: 0 -6px; transition: opacity .14s, translate .14s; }
[data-tk-worldclock].in { opacity: 1; translate: 0 0; }
[data-tk-worldclock] .wh { padding: 10px 14px; font-weight: 700; font-size: 12px; letter-spacing: .08em; color: rgba(255,255,255,.7); background: rgba(255,255,255,.04); }
[data-tk-worldclock] .wl { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 6px 6px; scrollbar-width: thin; }
[data-tk-worldclock] .wr { display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 7px; transition: background .12s; }
[data-tk-worldclock] .wr:hover { background: rgba(255,255,255,.07); }
[data-tk-worldclock] .wr.me { background: rgba(118,255,51,.08); }
[data-tk-worldclock] .wr.me:hover { background: rgba(118,255,51,.14); }
[data-tk-worldclock] .wc { flex: 1; min-width: 0; }
[data-tk-worldclock] .wc b { display: block; font-size: 13.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
[data-tk-worldclock] .wc small { display: block; margin-top: 1px; font-size: 11px; color: rgba(191,213,255,.65); }
[data-tk-worldclock] .wr.me .wc small { color: rgb(118,255,51); }
[data-tk-worldclock] .wt { flex: none; font-size: 21px; font-weight: 700; font-variant-numeric: tabular-nums; }
[data-tk-worldclock] .wt i { font-style: normal; font-size: 11px; font-weight: 600; margin-left: 3px; opacity: .8; }`;
const wcFmt = new Map();
function wcFormat(tz, opts) {
  const key = `${tz}|${JSON.stringify(opts)}`;
  if (!wcFmt.has(key)) wcFmt.set(key, new Intl.DateTimeFormat('en-CA', { ...opts, ...(tz ? { timeZone: tz } : {}) }));
  return wcFmt.get(key);
}
/** Minutes east of UTC in a time zone right now (from its "GMT+05:30"). */
function wcOffset(tz, d) {
  const name = (wcFormat(tz, { timeZoneName: 'longOffset' }).formatToParts(d).find((p) => p.type === 'timeZoneName') || {}).value || 'GMT';
  const m = /GMT([+-])(\d{1,2}):?(\d{2})?/.exec(name);
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +(m[3] || 0)) : 0;
}
function worldClockToggle(clk) {
  if (document.querySelector('[data-tk-worldclock]:not([data-closing])')) { worldClockClose(); return; }
  if (!document.getElementById('tk-worldclock-css')) {
    const st = document.createElement('style'); st.id = 'tk-worldclock-css'; st.textContent = WC_CSS; document.head.append(st);
  }
  const el = document.createElement('div');
  el.setAttribute('data-tk-worldclock', '');
  el.innerHTML = '<div class="wh">WORLD CLOCK</div><div class="wl"></div>';
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel']) el.addEventListener(t, (e) => e.stopPropagation());
  document.body.append(el);
  worldClockPlace(el, clk);
  worldClockRender();
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  hud._wcOutside = (e) => { if (!e.target.closest('[data-tk-worldclock], [data-tk-clock]')) worldClockClose(); };
  hud._wcKeys = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); worldClockClose(); } };
  window.addEventListener('mousedown', hud._wcOutside, true);
  window.addEventListener('keydown', hud._wcKeys, true);
}
/*
 * Under the clock, its middle under the clock's middle, inside the window; again on every window change and every
 * second (0.2.6: placed once, it was cut off when the window got smaller and stayed there when it grew again).
 */
function worldClockPlace(el = document.querySelector('[data-tk-worldclock]:not([data-closing])'), clk = document.querySelector('[data-tk-clock]')) {
  if (!el || !clk) return;
  const r = clk.getBoundingClientRect();
  const w = Math.min(290, innerWidth - 16);
  const top = `${Math.round(r.bottom + 6)}px`;
  const left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)))}px`;
  const maxH = `${Math.max(120, Math.round(innerHeight - r.bottom - 20))}px`;
  if (el.style.top !== top) el.style.top = top;
  if (el.style.left !== left) el.style.left = left;
  if (el.style.width !== `${w}px`) el.style.width = `${w}px`;
  if (el.style.maxHeight !== maxH) el.style.maxHeight = maxH;
}
window.addEventListener('resize', () => { try { topClock(); worldClockPlace(); } catch (e) { /* next second */ } });
function worldClockClose() {
  const el = document.querySelector('[data-tk-worldclock]:not([data-closing])');
  if (!el) return;
  window.removeEventListener('mousedown', hud._wcOutside, true);
  window.removeEventListener('keydown', hud._wcKeys, true);
  // (fades out the way it came in; marked meanwhile, so it no longer counts as open and takes no clicks)
  el.setAttribute('data-closing', '');
  el.style.pointerEvents = 'none';
  el.classList.remove('in');
  setTimeout(() => el.remove(), 160);
}
function worldClockRender() {
  const el = document.querySelector('[data-tk-worldclock]:not([data-closing])');
  if (!el) return;
  const list = el.querySelector('.wl');
  const now = new Date();
  const myTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const myOff = -now.getTimezoneOffset();
  const dayOf = (tz) => wcFormat(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const myDay = dayOf(myTz);
  // (marked: the city of the PC's own time zone, whoever's PC it is; one that isn't in the list gets its own row at the
  // top, named after its zone: "America/Chicago" -> Chicago)
  const cities = WORLD_CITIES.some(([, z]) => z === myTz) || !myTz ? WORLD_CITIES
    : [[myTz.split('/').pop().replace(/_/g, ' '), myTz], ...WORLD_CITIES];
  const rows = cities.map(([city, tz]) => {
    let off, day, time, period;
    try { off = wcOffset(tz, now); day = dayOf(tz); [time, period] = clockText(now, tz); } catch (e) { return ''; }
    const rel = day === myDay ? 'Today' : day > myDay ? 'Tomorrow' : 'Yesterday';
    const diff = off - myOff;
    const h = Math.abs(diff) / 60;
    const dTxt = diff === 0 ? 'same time' : `${diff > 0 ? '+' : '−'}${Number.isInteger(h) ? h : h.toFixed(1)} h`;
    const me = tz === myTz;
    return `<div class="wr${me ? ' me' : ''}"><div class="wc"><b>${histEsc(city)}</b><small>${me ? 'Your time zone' : `${rel}, ${dTxt}`}</small></div>`
      + `<div class="wt">${time}${period ? `<i>${period}</i>` : ''}</div></div>`;
  }).join('');
  if (list._html !== rows) { list._html = rows; list.innerHTML = rows; }
}
function accButton() {
  let btn = document.querySelector('[data-tk-accbtn]');
  const cell = settings.accounts === false ? null : accFullscreenCell();
  // (no top bar: the switcher under the button goes with it; the one in the middle (the battle's pause menu) stays)
  if (!cell) { if (btn) btn.remove(); if (hud._accOpen && !document.querySelector('[data-tk-acc].tka-mid')) closeAccounts(); return; }
  // (the copied "F11" label shows the switcher's own key instead (0.2.18, his wish; F2 by default, none: no label))
  const keyLabel = (b) => {
    const k = keyText(ownKey('accountsKey', ACCOUNTS_KEY));
    const el = b._tkKeyEl;
    if (!el) return;
    if (!k) { if (el.style.display !== 'none') el.style.display = 'none'; return; }
    if (el.style.display) el.style.display = '';
    if (el._tkText.nodeValue !== k) el._tkText.nodeValue = k;
  };
  if (btn && btn.isConnected && btn.previousElementSibling === cell) { accLockLook(btn); keyLabel(btn); return; }
  if (btn) btn.remove();
  btn = cell.cloneNode(true);
  btn.setAttribute('data-tk-accbtn', '');

  btn.style.cursor = 'pointer';
  // (the copy's left line is double with the fullscreen cell's right one: without it then)
  const cs = getComputedStyle(cell);
  if (parseFloat(cs.borderRightWidth) > 0 && parseFloat(cs.borderLeftWidth) > 0) btn.style.borderLeft = 'none';
  // the copy's "F11" label: kept (its look), its text = the switcher's key; more than one: the others go
  const walk = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
  const f11 = [];
  while (walk.nextNode()) if (walk.currentNode.nodeValue.trim() === 'F11') f11.push(walk.currentNode);
  f11.forEach((t, i) => {
    let el = t.parentElement;
    while (el && el !== btn && el.parentElement !== btn && el.parentElement && el.parentElement.textContent.trim() === 'F11') el = el.parentElement;
    if (i === 0 && el && el !== btn) { btn._tkKeyEl = el; el._tkText = t; return; }
    if (el && el !== btn) el.remove(); else t.nodeValue = '';
  });
  keyLabel(btn);
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) btn.addEventListener(t, (e) => e.stopPropagation());
  btn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    // (also in a battle: switching is left out there, opening an account in a window and removing are not)
    if (hud._accOpen) closeAccounts(); else openAccounts();
  });
  cell.after(btn);
  accLockLook(btn);
  // the icon (in the page now: styles are computed there): the game's fullscreen icon swapped for a person
  const svg = btn.querySelector('svg'), img = btn.querySelector('img');
  let pic = svg || img || [...btn.querySelectorAll('*')].find((x) => { const cs = getComputedStyle(x); return (cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none') || (cs.backgroundImage && cs.backgroundImage !== 'none'); });
  if (pic) {
    const cs = getComputedStyle(pic);
    const masked = (cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none');
    const color = masked ? cs.backgroundColor : cs.color || '#fff';
    const box = document.createElement('span');
    box.style.cssText = `display:flex;align-items:center;justify-content:center;color:${color}`;
    const r = pic.getBoundingClientRect();
    box.style.width = `${Math.round(r.width) || 24}px`;
    box.style.height = `${Math.round(r.height) || 24}px`;
    box.innerHTML = ACC_ICON;
    pic.replaceWith(box);
  }
}
/*
 * The switcher's key (0.2.18, his wish; setting accountsKey, default F2; Controls › Tanki Tweaks): opens / closes it
 * wherever its button is (the lobby's top bar); Esc closes it as before. Not while typing in a field of the game's.
 */
window.addEventListener('keydown', (e) => {
  if (keyWait || settings.accounts === false || !wheelKeyIs(e, ownKey('accountsKey', ACCOUNTS_KEY))) return;
  const a = document.activeElement;
  // (not while typing in the game's fields; the client's own (the settings search, focused when they open) don't count)
  if (!hud._accOpen && a && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName)) && !a.hasAttribute('data-tk-input')) return;
  // (in a battle: under the top bar's button when that bar is there (settings, battle list ... over the battle), else, with
  // the pause menu up, in the middle of the screen as its ACCOUNTS item, 0.2.19 his wish)
  const btnUp = [...document.querySelectorAll('[data-tk-accbtn]')].some((b) => b.getClientRects().length);
  const mid = !hud._accOpen && !btnUp && accInBattle() && pauseMenuUp();
  if (!hud._accOpen && !mid && !document.querySelector('[data-tk-accbtn]')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  if (hud._accOpen) closeAccounts(); else openAccounts(true, mid);
}, true);
const ACC_CSS = `
/* (as wide as its longest row, 300 px at least, 560 at most (0.2.18: long names were cut at a fixed 300; fixed 600 and
   400 were tried, his pick: growing); the notes at the bottom wrap inside that width and don't widen it) */
[data-tk-acc] { position: fixed; z-index: 2147480800; width: max-content; min-width: 300px; max-width: min(560px, calc(100vw - 16px)); border-radius: 10px; overflow: hidden; font-family: RubikRegular, sans-serif; font-size: 13px;
  color: #fff; background: linear-gradient(180deg, #0f2533 0%, #08151d 100%); border: 1px solid rgba(255,255,255,.12); box-shadow: 0 14px 40px rgba(0,0,0,.6);
  opacity: 0; translate: 0 -8px; transition: opacity .16s ease, translate .16s ease; }
[data-tk-acc].tka-in { opacity: 1; translate: 0 0; }
/* (from the battle's pause menu: in the middle of the screen) */
[data-tk-acc].tka-mid { left: 50%; top: 50%; transform: translate(-50%, -50%); }
[data-tk-acc] * { box-sizing: border-box; }
.tka-head { display: flex; align-items: center; gap: 10px; padding: 7px 8px 7px 14px; font-weight: 700; font-size: 12px; letter-spacing: .08em; color: rgba(255,255,255,.7); background: rgba(255,255,255,.04); }
/* (the search, 0.2.18, his wish: right of the title; Ctrl+F puts you in it) */
.tka-search { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 8px; border-radius: 6px; cursor: text;
  background: rgba(0,0,0,.28); border: 1px solid rgba(255,255,255,.1); color: rgba(255,255,255,.45); transition: border-color .12s; }
.tka-search:focus-within { border-color: rgba(46,168,255,.6); color: rgba(255,255,255,.7); }
.tka-search svg { flex: none; width: 13px; height: 13px; }
.tka-search input { flex: 1; min-width: 0; border: 0; outline: 0; padding: 0; background: transparent; color: #fff; font: 12.5px RubikRegular, sans-serif; letter-spacing: 0; }
.tka-search input::placeholder { color: rgba(255,255,255,.35); }
.tka-list { max-height: 50vh; overflow-y: auto; padding: 6px; scrollbar-width: thin; }
.tka-row { display: flex; align-items: center; gap: 10px; padding: 8px; border-radius: 7px; cursor: pointer; transition: background .12s; }
/* (the main account on top with a little room under it, 0.2.18, his wish) */
.tka-row.tka-mainrow { margin-bottom: 10px; }
.tka-row:hover { background: rgba(255,255,255,.07); }
/* (the row the arrow keys are on: Enter switches to it, Shift + Enter opens it in a window) */
.tka-row.tka-sel { background: rgba(255,255,255,.07); box-shadow: inset 0 0 0 1px rgba(191,213,255,.45); }
.tka-row.tka-cur { cursor: default; background: rgba(118,255,51,.07); }
.tka-av { flex: none; width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 14px; color: #08151d; }
.tka-av.tka-rank { border-radius: 6px; background: transparent; }
.tka-av.tka-rank img { width: 30px; height: 30px; object-fit: contain; }
.tka-nm { flex: 1; min-width: 0; }
.tka-nm div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tka-nm .tka-n { font-weight: 700; }
.tka-nm .tka-n i { font-style: normal; color: rgba(255,255,255,.5); font-weight: 400; }
.tka-nm .tka-s { font-size: 11px; color: rgba(255,255,255,.45); margin-top: 1px; }
.tka-tag { flex: none; padding: 2px 8px; border-radius: 99px; font-size: 10px; font-weight: 700; letter-spacing: .06em; color: rgb(118,255,51); background: rgba(118,255,51,.12); }
/* (an account open in another window: blue, like yours is green; 0.2.18, his wish: it hardly showed) */
.tka-row.tka-else { background: rgba(46,168,255,.07); }
.tka-row.tka-else:hover { background: rgba(46,168,255,.13); }
.tka-row.tka-else .tka-s { color: rgb(130,195,255); }
.tka-tag.tka-open { color: rgb(130,195,255); background: rgba(46,168,255,.16); }
.tka-x { flex: none; border: 0; background: transparent; color: rgba(255,255,255,.35); font: inherit; font-size: 13px; cursor: pointer; padding: 3px 6px; border-radius: 4px; }
.tka-x:hover { color: #fff; background: rgba(255,255,255,.08); }
.tka-x.tka-sure { color: rgb(255,120,120); font-size: 11px; font-weight: 700; }
.tka-w { flex: none; display: flex; align-items: center; justify-content: center; width: 26px; height: 24px; border: 0; background: transparent; color: rgba(255,255,255,.45);
  cursor: pointer; padding: 0; border-radius: 4px; }
.tka-w svg { width: 15px; height: 15px; }
.tka-w:hover { color: #fff; background: rgba(255,255,255,.08); }
.tka-w:disabled { opacity: .3; cursor: default; background: transparent; }
/* (0.2.14, his ask: what the two buttons do: floating over the page above the button, floatTip) */
.tka-row.tka-nosw { cursor: default; }
.tka-star { flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; border: 0; background: transparent; padding: 0;
  border-radius: 4px; cursor: pointer; color: rgba(255,255,255,.28); }
.tka-star svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; }
.tka-star:hover { color: #fff; background: rgba(255,255,255,.08); }
.tka-star.on { color: rgb(255,204,0); }
.tka-star.on svg { fill: currentColor; }
.tka-row .tka-star { margin: 0 -4px 0 -2px; }
/* (drag to reorder, 0.2.19, his wish) */
.tka-grip { flex: none; align-self: stretch; display: flex; align-items: center; width: 10px; margin: 0 -6px 0 -2px; font-size: 14px; color: rgba(255,255,255,.22);
  cursor: grab; touch-action: none; user-select: none; }
.tka-grip:hover, .tka-row.drag .tka-grip { color: #fff; }
/* (back to the order by XP: in the main account's grip slot while an own order is set) */
/* (its room in the row = the grip's (10 px less 8 px of margins): with more, the star and name moved 1 px, his find) */
.tka-xpsort { flex: none; display: flex; align-items: center; justify-content: center; width: 16px; height: 22px; margin: 0 -8px 0 -6px; padding: 0;
  border: 0; border-radius: 4px; background: transparent; color: rgba(255,255,255,.4); cursor: pointer; }
.tka-xpsort svg { width: 13px; height: 13px; }
.tka-xpsort:hover { color: #fff; background: rgba(255,255,255,.08); }
.tka-grip.tka-nogrip { cursor: default; pointer-events: none; }
.tka-row.drag { position: relative; z-index: 3; cursor: grabbing; background: rgb(24,32,40); box-shadow: 0 6px 16px rgba(0,0,0,.55); transition: none; }
.tka-row.drag * { cursor: grabbing; }
.tka-nostar { cursor: default; pointer-events: none; }
.tka-ask { margin: 0 0 8px; padding: 10px 12px; border-radius: 7px; background: rgba(255,204,0,.07); border: 1px solid rgba(255,204,0,.3); }
.tka-ask b { display: block; font-size: 13px; margin-bottom: 4px; }
.tka-ask p { margin: 0 0 10px; font-size: 11.5px; line-height: 1.4; color: rgba(255,255,255,.65); }
.tka-ask div { display: flex; gap: 8px; }
.tka-ask button { flex: 1; padding: 7px; border-radius: 6px; font: inherit; font-weight: 700; font-size: 12px; cursor: pointer; border: 1px solid rgba(255,255,255,.25);
  background: transparent; color: rgba(255,255,255,.85); }
.tka-ask button:hover { border-color: #fff; color: #fff; }
.tka-ask button.tka-yes { border-color: rgb(255,204,0); color: rgb(255,204,0); background: rgba(255,204,0,.1); }
.tka-ask button.tka-yes:hover { background: rgba(255,204,0,.2); }
.tka-add:disabled { opacity: .4; cursor: default; border-color: rgba(255,255,255,.25); }
/* (the handle at the bottom edge: the list's height, dragged (0.2.18, his wish); kept in settings.accListH) */
.tka-size { height: 9px; cursor: ns-resize; display: flex; align-items: center; justify-content: center; }
.tka-size::before { content: ""; width: 36px; height: 3px; border-radius: 2px; background: rgba(255,255,255,.18); transition: background .12s; }
.tka-size:hover::before, [data-tk-acc].tka-sizing .tka-size::before { background: rgba(255,255,255,.45); }
[data-tk-acc].tka-sizing, [data-tk-acc].tka-sizing * { cursor: ns-resize !important; user-select: none; }
.tka-foot { width: 0; min-width: 100%;  padding: 8px; border-top: 1px solid rgba(255,255,255,.08); }
.tka-add { width: 100%; border: 1px dashed rgba(255,255,255,.25); background: transparent; color: rgba(255,255,255,.85); border-radius: 7px; padding: 9px; font: inherit; font-weight: 700; cursor: pointer; }
.tka-add:hover { border-color: rgb(118,255,51); color: #fff; }
/* (+ Add account and Open all side by side, 0.2.18) */
.tka-btns { display: flex; gap: 8px; }
.tka-btns .tka-add { flex: 1; width: auto; }
/* (Open all only as wide as its text; + Add account takes the rest, his wish) */
.tka-btns .tka-all { flex: none; padding: 9px 14px; }
.tka-all:hover { border-color: rgb(46,168,255); }
.tka-note { padding: 4px 8px 8px; font-size: 11px; line-height: 1.4; color: rgba(255,255,255,.5); }
.tka-note.tka-warn { color: rgb(255,200,90); }
`;
/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", else the date ("Nov. 12", the top clock's form). */
function accAgo(t) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(new Date(t))) / 864e5);
  if (days === 0) return `${Math.floor(s / 3600)} h ago`;
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  const d = new Date(t);
  const mon = d.toLocaleDateString(undefined, { month: 'short' }).replace(/\.$/, '');
  const full = mon.toLowerCase() === d.toLocaleDateString(undefined, { month: 'long' }).toLowerCase();
  return `${mon}${full ? '' : '.'} ${d.getDate()}${d.getFullYear() !== new Date().getFullYear() ? `, ${d.getFullYear()}` : ''}`;
}
const accColor = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${h % 360},65%,68%)`; };
/*
 * A button's label floating over the page (0.2.14, his wish: it may stick out of a client window; the account
 * switcher's buttons): after 0.35 s on it, above it and centred, inside the window (below it without room); gone when
 * the pointer leaves, on a press or when the button goes. text() = '' shows none.
 */
const FTIP_CSS = `.tk-ftip { position: fixed; z-index: 2147483600; pointer-events: none; white-space: nowrap; box-sizing: border-box; padding: 4px 8px; border-radius: 5px;
  font: 11.5px/1.3 RubikRegular, sans-serif; color: #fff; background: #0a1a24; border: 1px solid rgba(191,213,255,.3); box-shadow: 0 4px 12px rgba(0,0,0,.5);
  opacity: 0; translate: 0 3px; transition: opacity .12s ease, translate .12s ease; }
.tk-ftip.in { opacity: 1; translate: 0 0; }
.tk-ftip.bad { border-color: rgba(255,102,102,.6); }`;
// (box: the element whose top / bottom it keeps clear of, e.g. the bar a button sits in; el itself if none)
function floatTip(el, text, box = null) {
  let timer = 0, tip = null, watch = 0;
  const hide = () => {
    clearTimeout(timer); clearInterval(watch);
    if (tip) { const t = tip; tip = null; t.classList.remove('in'); setTimeout(() => t.remove(), 130); }
  };
  // (show(text, bad): at once, e.g. after a first click; bad = a red edge)
  const show = (s, bad = false) => {
    hide();
    if (!s || !el.isConnected) return;
    if (!document.getElementById('tk-ftip-css')) { const st = document.createElement('style'); st.id = 'tk-ftip-css'; st.textContent = FTIP_CSS; document.head.append(st); }
    document.querySelectorAll('.tk-ftip').forEach((x) => x.remove());
    tip = document.createElement('div');
    tip.className = `tk-ftip${bad ? ' bad' : ''}`;
    tip.textContent = s;
    document.body.append(tip);
    const r = el.getBoundingClientRect(), v = box ? box.getBoundingClientRect() : r, w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.round(Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)))}px`;
    tip.style.top = `${Math.round(v.top - h - 8 >= 6 ? v.top - h - 8 : v.bottom + 8)}px`;
    const t = tip;
    requestAnimationFrame(() => t.classList.add('in'));
    watch = setInterval(() => { if (!el.isConnected) hide(); }, 200);
  };
  el.addEventListener('pointerenter', () => {
    clearTimeout(timer);
    timer = setTimeout(() => show(text()), 350);
  });
  el.addEventListener('pointerleave', hide);
  el.addEventListener('pointerdown', hide);
  return { show, hide };
}
// (focusSearch: opened by its key: the search field ready to type in, 0.2.18, his wish)
// (mid: in the middle of the screen, from the battle's pause menu (ACCOUNTS / A / F2), 0.2.19)
function openAccounts(focusSearch = false, mid = false) {
  if (hud._accOpen) return;
  const btn = document.querySelector('[data-tk-accbtn]');
  if (!btn && !mid) return;
  if (!document.getElementById('tk-acc-css')) { const st = document.createElement('style'); st.id = 'tk-acc-css'; st.textContent = ACC_CSS; document.head.append(st); }
  hud._accOpen = true;
  hud._accSure = null;
  hud._accAsk = null; // (the star's "sure?" box)
  const el = document.createElement('div');
  el.setAttribute('data-tk-acc', '');
  hud._accQuery = '';
  hud._accSel = -1; // (the row the arrow keys are on; none until they're used or something is searched)
  el.innerHTML = '<div class="tka-head"><span>ACCOUNTS</span><label class="tka-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>'
    + '<input data-tk-input spellcheck="false" placeholder="Search"></label></div><div class="tka-list"></div><div class="tka-foot"></div><div class="tka-size"></div>';
  accSizer(el);
  const search = el.querySelector('.tka-search input');
  search.addEventListener('input', () => { hud._accQuery = search.value; hud._accSel = search.value ? 0 : -1; renderAccounts(); });
  if (focusSearch) requestAnimationFrame(() => { if (search.isConnected) search.focus(); });
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
  // under the button, right edges lined up (inside the window); from the pause menu: in the middle
  if (mid) el.classList.add('tka-mid');
  else {
    const r = btn.getBoundingClientRect();
    el.style.top = `${Math.round(r.bottom + 6)}px`;
    accPlace(el);
  }
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('tka-in')));
  // closes on a click elsewhere or Esc
  hud._accOutside = (e) => { if (!e.target.closest('[data-tk-acc], [data-tk-accbtn]')) closeAccounts(); };
  hud._accKeys = (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation(); e.preventDefault();
    // (the star's question first, then the search, then the switcher itself)
    if (hud._accAsk) { hud._accAsk = null; renderAccounts(); } else if (search.value) { search.value = ''; hud._accQuery = ''; hud._accSel = -1; renderAccounts(); } else closeAccounts();
  };
  // (the switcher's keys, from the key guard (it keeps every key from the game and the client while it's open), 0.2.18,
  // his wish: Ctrl+F the search, up / down through the rows, Enter switches, Shift + Enter opens in a new window)
  hud._accNav = (e) => {
    if (e.key === 'Escape') { hud._accKeys(e); return; }
    if (wheelKeyIs(e, ownKey('searchKey', { code: 'KeyF', ctrl: true }))) { e.preventDefault(); search.focus(); search.select(); return; }
    const rows = [...el.querySelectorAll('.tka-list .tka-row')];
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      // (out of the search field: the arrows go through the rows from here)
      if (document.activeElement === search) search.blur();
      if (!rows.length) return;
      const d = e.key === 'ArrowDown' ? 1 : -1;
      // (your own, active account is skipped: nothing to switch to, 0.2.18, his wish)
      let i = hud._accSel < 0 ? (d > 0 ? -1 : rows.length) : hud._accSel;
      for (let n = 0; n < rows.length; n++) {
        i = (i + d + rows.length) % rows.length;
        if (!rows[i].classList.contains('tka-cur')) { accSel(el, i); return; }
      }
      return;
    }
    if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.repeat) {
      const row = rows[hud._accSel];
      if (!row || !row._tkAcc) return;
      e.preventDefault();
      row._tkAcc(e.shiftKey);
    }
  };
  window.addEventListener('mousedown', hud._accOutside, true);
  window.addEventListener('keydown', hud._accKeys, true);
  renderAccounts();
}
function closeAccounts() {
  hud._accOpen = false;
  hud._accNav = null;
  window.removeEventListener('mousedown', hud._accOutside, true);
  window.removeEventListener('keydown', hud._accKeys, true);
  document.querySelectorAll('[data-tk-acc]').forEach((el) => { el.classList.remove('tka-in'); el.style.pointerEvents = 'none'; setTimeout(() => el.remove(), 180); });
}
/** The list's height: as dragged (the handle at the bottom edge), else half the window as before; never past the window's bottom. */
function accListHeight(el) {
  const list = el && el.querySelector('.tka-list');
  if (!list) return;
  const h = settings.accListH;
  const want = typeof h === 'number' && h > 0 ? `${Math.round(h)}px` : '';
  if (list.style.maxHeight !== want) list.style.maxHeight = want;
}
function accSizer(el) {
  const grip = el.querySelector('.tka-size');
  accListHeight(el);
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const list = el.querySelector('.tka-list');
    const y0 = e.clientY, h0 = list.getBoundingClientRect().height;
    // (the most: down to the window's bottom edge; the least: about two rows)
    const rest = el.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
    const max = Math.max(110, innerHeight - list.getBoundingClientRect().top - rest - 8);
    el.classList.add('tka-sizing');
    const move = (ev) => { list.style.maxHeight = `${Math.round(Math.max(100, Math.min(max, h0 + ev.clientY - y0)))}px`; };
    const up = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      el.classList.remove('tka-sizing');
      settings.accListH = parseFloat(list.style.maxHeight) || null;
      save();
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
  });
}
/** Under the account button, right edges lined up, inside the window (again after each render: its width follows the rows). */
function accPlace(el) {
  const btn = document.querySelector('[data-tk-accbtn]');
  if (!btn || !el || el.classList.contains('tka-mid')) return;
  const r = btn.getBoundingClientRect(), w = el.offsetWidth || 300;
  const left = `${Math.max(8, Math.round(Math.min(innerWidth - w - 8, r.right - w)))}px`;
  if (el.style.left !== left) el.style.left = left;
}
/** The arrow keys' row: marked, kept in view. */
function accSel(el, i) {
  const rows = [...el.querySelectorAll('.tka-list .tka-row')];
  hud._accSel = i;
  rows.forEach((r, n) => r.classList.toggle('tka-sel', n === i));
  if (rows[i]) rows[i].scrollIntoView({ block: 'nearest' });
}
// (a refresh arrow, his pick: "Reset order")
const XP_SORT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
async function renderAccounts() {
  const el = document.querySelector('[data-tk-acc]:not([style*="pointer-events: none"])');
  if (!el || el.querySelector('.tka-row.drag')) return; // (not under a row being dragged; its drop renders again)
  const list = await ipcRenderer.invoke('tk:acc-list').catch(() => []);
  if (el.querySelector('.tka-row.drag')) return;
  const me = hud._accMe;
  const box = el.querySelector('.tka-list');
  box.innerHTML = '';
  // the main account first, always; then by experience points, most first (0.2.18, his wish; was: you first, then by
  // name); not known yet (never seen since 0.2.18): after those, by name. Yours: the game's number right now
  const accs = (list || []).slice();
  if (me && !accs.some((a) => a.key === me.key)) accs.push({ key: me.key, name: me.name, clan: me.clan, saved: false });
  const xp = (a) => (me && a.key === me.key && me.score != null ? me.score : typeof a.score === 'number' ? a.score : -1);
  // (your own order once you dragged (0.2.19, his wish): those with a place first, in it; the rest after, by XP)
  const ord = (a) => (Number.isInteger(a.order) ? a.order : Infinity);
  accs.sort((a, b) => (!!b.main - !!a.main) || (ord(a) - ord(b) || 0) || (xp(b) - xp(a)) || String(a.name).localeCompare(String(b.name)));
  // (the search: name or clan, any case)
  const q = String(hud._accQuery || '').trim().toLowerCase();
  if (q) for (let i = accs.length - 1; i >= 0; i--) if (!(`${accs[i].clan || ''} ${accs[i].name || ''}`).toLowerCase().includes(q)) accs.splice(i, 1);
  // three things per account: switch to it (a click on it; not in a battle), open it in a window of its own,
  // remove it from the list. Not for your own (active) one; an account open in another window: its window
  // comes to the front instead (it can't run twice)
  const inBattle = accInBattle();
  const main = (list || []).find((a) => a.main);
  hud._accMain = main ? main.key : null;
  const listed = new Set((list || []).map((a) => a.key));
  const STAR = '<svg viewBox="0 0 24 24"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>';
  const WIN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
    + '<rect x="3" y="5" width="13" height="13" rx="2"/><path d="M13 3h8v8M21 3l-9 9"/></svg>';
  for (const a of accs) {
    const cur = !!me && a.key === me.key;
    const canSwitch = !cur && a.saved && !a.elsewhere && !inBattle;
    const used = a.used ? `Used ${accAgo(a.used)} · ` : '';
    const status = cur ? (a.saved ? 'Logged in' : 'Logged in, not saved')
      : a.elsewhere ? 'Open in another window'
        : !a.saved ? 'Needs a new login: + Add account'
          : inBattle ? `${used}leave the battle to switch` : `${used}click to switch`;
    const row = document.createElement('div');
    row.className = `tka-row${cur ? ' tka-cur' : ''}${!cur && !canSwitch ? ' tka-nosw' : ''}${a.main && accs.length > 1 ? ' tka-mainrow' : ''}${!cur && a.elsewhere ? ' tka-else' : ''}`;
    const rk = cur && me && me.rank != null ? me.rank : a.rank;
    const pic = rankPicUrl(rk);
    const rkName = +rk > 30 ? `Legend ${+rk - 30}` : rk ? `Rank ${rk}` : '';
    // (the star left of the rank, his pick; a gap of its size for an account that can't be starred: rows stay in line)
    // (the grip: drag to reorder; not the main account (always on top) nor while searching; a gap of its size otherwise)
    const dragOk = listed.has(a.key) && !a.main && !q;
    // (the main account's slot: back to the order by experience points, while an own order is set (his wish))
    const xpBtn = a.main && !q && (list || []).some((x) => Number.isInteger(x.order));
    row.innerHTML = (xpBtn ? `<button type="button" class="tka-xpsort" data-tip="Reset order">${XP_SORT_ICON}</button>`
      : `<span class="tka-grip${dragOk ? '' : ' tka-nogrip'}">${dragOk ? '⠿' : ''}</span>`)
      + (listed.has(a.key) ? `<button type="button" class="tka-star${a.main ? ' on' : ''}">${STAR}</button>` : '<span class="tka-star tka-nostar"></span>')
      + (pic ? `<div class="tka-av tka-rank"><img src="${pic}" alt=""></div>`
      : `<div class="tka-av" style="background:${accColor(a.name)}">${histEsc(String(a.name || '?').charAt(0).toUpperCase())}</div>`)
      + `<div class="tka-nm"><div class="tka-n">${a.clan ? `<i>[${histEsc(a.clan)}]</i> ` : ''}${histEsc(a.name)}</div>`
      + `<div class="tka-s">${status.charAt(0).toUpperCase()}${status.slice(1)}</div></div>`
      + (cur ? '<span class="tka-tag">ACTIVE</span>'
        : (a.elsewhere ? '<span class="tka-tag tka-open">OPEN</span>' : '') + `<button type="button" class="tka-w" data-tip="${a.elsewhere ? 'Show its window' : 'Open in a new window'}"${a.saved || a.elsewhere ? '' : ' disabled'}>${WIN_ICON}</button>`
          + `<button type="button" class="tka-x${hud._accSure === a.key ? ' tka-sure' : ''}" data-tip="Remove from the list">${hud._accSure === a.key ? 'Remove?' : '✕'}</button>`);
    row.querySelectorAll('[data-tip]').forEach((b) => floatTip(b, () => (b.disabled || b.classList.contains('tka-sure') ? '' : b.dataset.tip)));
    // (the star: this one is the main account; the starred one again: none, 0.2.14; asked first, his wish)
    const star = row.querySelector('.tka-star');
    if (star) star.addEventListener('click', (e) => { e.stopPropagation(); hud._accAsk = a.key; renderAccounts(); });
    row._tkKey = a.key;
    const xs = row.querySelector('.tka-xpsort');
    if (xs) xs.addEventListener('click', async (e) => { e.stopPropagation(); await ipcRenderer.invoke('tk:acc-order', null).catch(() => null); renderAccounts(); });
    const grip = row.querySelector('.tka-grip');
    if (dragOk) {
      grip.addEventListener('pointerdown', (e) => listDrag(e, box, row, grip, '.tka-row', async (rows) => {
        // (the main account stays on top: only the others' order is saved)
        await ipcRenderer.invoke('tk:acc-order', rows.map((r) => r._tkKey).filter((k) => k && k !== hud._accMain)).catch(() => null);
        renderAccounts();
      }));
    }
    // (a drag's click never switches the account)
    if (grip) grip.addEventListener('click', (e) => e.stopPropagation());
    // (Enter / Shift + Enter on it: as a click / Shift + click)
    if (!cur) row._tkAcc = (shift) => { if (shift || a.elsewhere) { if (a.saved || a.elsewhere) accOpenWindow(a, row); } else if (canSwitch) accSwitch(a.key, row); };
    if (!cur) {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.tka-x')) {
          if (hud._accSure === a.key) { ipcRenderer.invoke('tk:acc-remove', a.key).then(() => { hud._accSure = null; renderAccounts(); }); }
          else { hud._accSure = a.key; renderAccounts(); }
          return;
        }
        // (Shift + click = the window button, 0.2.15, his wish: in a battle too)
        if (e.target.closest('.tka-w') || a.elsewhere || e.shiftKey) { if (a.saved || a.elsewhere) accOpenWindow(a, row); return; }
        if (canSwitch) accSwitch(a.key, row);
      });
      // (no text selection by Shift + click)
      row.addEventListener('mousedown', (e) => { if (e.shiftKey) e.preventDefault(); });
      // (with Shift held over it the grey line says so, 0.2.15, his wish)
      if (a.saved && !a.elsewhere) {
        row.dataset.tkShift = status.charAt(0).toUpperCase() + status.slice(1);
        for (const t of ['mouseenter', 'mousemove', 'mouseleave']) row.addEventListener(t, (e) => accShiftText(t !== 'mouseleave' && e.shiftKey, t === 'mouseleave' ? null : row));
      }
    }
    box.append(row);
  }
  if (!accs.length) box.innerHTML = `<div class="tka-note">${q ? 'No account found.' : 'No accounts yet.'}</div>`;
  else if (hud._accSel >= 0) {
    // (the marked row never your own active one: the next one after it)
    const rows = [...box.querySelectorAll('.tka-row')];
    let i = Math.min(hud._accSel, rows.length - 1);
    while (i < rows.length && rows[i].classList.contains('tka-cur')) i++;
    if (i < rows.length) accSel(el, i); else { hud._accSel = -1; rows.forEach((r) => r.classList.remove('tka-sel')); }
  }
  accPlace(el);
  const foot = el.querySelector('.tka-foot');
  // (Open all: every saved account that isn't yours and isn't open in a window already; the search doesn't count)
  const openAll = (list || []).filter((a) => a.saved && !a.elsewhere && !(me && a.key === me.key));
  // (a star clicked: what it changes, Make main / Remove or Cancel, 0.2.14)
  const ask = hud._accAsk && accs.find((a) => a.key === hud._accAsk);
  const askHtml = !ask ? '' : ask.main
    ? `<div class="tka-ask"><b>Remove ${histEsc(ask.name)} as main account?</b><p>Other accounts can't import its settings then (Game settings › Profiles).</p>`
      + '<div><button type="button" class="tka-yes">Remove</button><button type="button" class="tka-no">Cancel</button></div></div>'
    : `<div class="tka-ask"><b>Make ${histEsc(ask.name)} your main account?</b><p>${main ? `${histEsc(main.name)} won’t be the main account any more. ` : ''}`
      + 'Your other accounts can import its settings in Game settings › Profiles (Import from main account; graphics stay their own).</p>'
      + '<div><button type="button" class="tka-yes">Make main</button><button type="button" class="tka-no">Cancel</button></div></div>';
  foot.innerHTML = askHtml
    + (me && !me.hasHash ? '<div class="tka-note tka-warn">This account isn’t remembered by the game, so it can’t be saved: log out and in again with "Remember me" on.</div>' : '')
    + `<div class="tka-btns"><button type="button" class="tka-add"${inBattle ? ' disabled' : ''}>+ Add account</button>`
    + (openAll.length ? `<button type="button" class="tka-add tka-all">Open all (${openAll.length})</button>` : '') + '</div>'
    + `<div class="tka-note">${inBattle ? 'In a battle: open accounts in a window of their own; switching and adding after the battle.' : 'Opens the game’s login screen: log in there with "Remember me" (2FA as always). Your saved accounts stay saved.'}</div>`;
  foot.querySelector('.tka-add').addEventListener('click', accAdd);
  const allBtn = foot.querySelector('.tka-all');
  // (asked first: it can slow the PC down; Don't ask again = settings.accOpenAllAsk false, 0.2.18, his wish)
  if (allBtn) allBtn.addEventListener('click', () => {
    if (settings.accOpenAllAsk === false) { accOpenAll(openAll); return; }
    closeAccounts();
    tkAsk({
      title: `Open ${openAll.length} accounts?`,
      text: 'Each one is a whole game in a window of its own: while they load and run, your PC has more to do and the game can run slower.',
      go: 'Yes', no: 'No', tick: 'Don’t ask again',
      onGo: (ticked) => { if (ticked) { settings.accOpenAllAsk = false; save(); } accOpenAll(openAll); },
    });
  });
  if (ask) {
    foot.querySelector('.tka-yes').addEventListener('click', () => { hud._accAsk = null; ipcRenderer.invoke('tk:acc-main', ask.key).then(() => renderAccounts()).catch(() => renderAccounts()); });
    foot.querySelector('.tka-no').addEventListener('click', () => { hud._accAsk = null; renderAccounts(); });
  }
}
/*
 * The game's Log out (patch logoutAsk, 0.2.15, his wish): with more than one saved account in the switcher, a box asks
 * first, saying what it means for the switcher; Log out = the game's own logout after all, Cancel / Esc / a click
 * beside it = nothing happens. -> true = asked (the game's step waits for run()).
 */
const LOGOUT_CSS = `
[data-tk-logout] { position: fixed; inset: 0; z-index: 2147483300; display: flex; align-items: center; justify-content: center;
  background: rgba(0,0,0,.55); font: 13px/1.45 RubikRegular, sans-serif; color: #fff; opacity: 0; transition: opacity .14s ease; }
[data-tk-logout].in { opacity: 1; }
[data-tk-logout] .box { width: min(380px, 90vw); box-sizing: border-box; padding: 18px 20px 16px; border-radius: 12px;
  background: linear-gradient(180deg, #0f2533 0%, #08151d 100%); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 18px 50px rgba(0,0,0,.6);
  translate: 0 6px; transition: translate .14s ease; }
[data-tk-logout].in .box { translate: 0 0; }
[data-tk-logout] h3 { margin: 0 0 8px; font-size: 16px; font-weight: 700; }
[data-tk-logout] p { margin: 0 0 16px; color: rgba(255,255,255,.72); }
[data-tk-logout] .row { display: flex; gap: 8px; justify-content: flex-end; }
[data-tk-logout] .tick { display: flex; align-items: center; gap: 8px; margin: -6px 0 16px; cursor: pointer; color: rgba(255,255,255,.85); user-select: none; }
[data-tk-logout] .tick input { width: 15px; height: 15px; margin: 0; accent-color: rgb(255,110,110); cursor: pointer; }
[data-tk-logout] .tick:hover { color: #fff; }
[data-tk-logout] button { min-width: 96px; padding: 8px 14px; border-radius: 7px; font: 700 13px RubikRegular, sans-serif; cursor: pointer;
  border: 1px solid rgba(255,255,255,.22); background: rgba(255,255,255,.06); color: rgba(255,255,255,.9); }
[data-tk-logout] button:hover { border-color: #fff; color: #fff; }
[data-tk-logout] button.go { border-color: rgba(255,90,90,.6); background: rgba(255,90,90,.16); color: rgb(255,150,150); }
[data-tk-logout] button.go:hover { background: rgba(255,90,90,.28); color: #fff; }
[data-tk-logout] button.keep { border-color: rgba(118,255,51,.6); background: rgba(118,255,51,.16); color: rgb(118,255,51); }
[data-tk-logout] button.keep:hover { background: rgba(118,255,51,.28); color: rgb(150,255,100); }`;
/*
 * A question box over the game (0.2.15: Log out, Remember me): title, text, the go button (red unless keep = the safe
 * one is green) and the other one; Esc / a click beside it = the other one. The first button has the focus (Enter).
 */
// (tick: a checkbox's label (unticked at first); onGo gets whether it's ticked)
function tkAsk({ title, text, go, no, onGo, onNo, safeFirst = false, tick = '' }) {
  if (document.querySelector('[data-tk-logout]')) return false;
  if (!document.getElementById('tk-logout-css')) { const st = document.createElement('style'); st.id = 'tk-logout-css'; st.textContent = LOGOUT_CSS; document.head.append(st); }
  const el = document.createElement('div');
  el.setAttribute('data-tk-logout', '');
  el.innerHTML = `<div class="box"><h3>${histEsc(title)}</h3><p>${histEsc(text)}</p>`
    + (tick ? `<label class="tick"><input type="checkbox"><span>${histEsc(tick)}</span></label>` : '')
    + '<div class="row"></div></div>';
  const row = el.querySelector('.row');
  const tickBox = el.querySelector('.tick input');
  const bNo = document.createElement('button'); bNo.type = 'button'; bNo.className = safeFirst ? 'keep' : 'no'; bNo.textContent = no;
  const bGo = document.createElement('button'); bGo.type = 'button'; bGo.className = 'go'; bGo.textContent = go;
  row.append(bNo, bGo);
  const done = (yes) => {
    window.removeEventListener('keydown', keys, true);
    el.classList.remove('in');
    setTimeout(() => el.remove(), 150);
    try { if (yes) onGo(!!(tickBox && tickBox.checked)); else if (onNo) onNo(); } catch (e) { hud.warn('question box', e); }
  };
  const keys = (e) => { e.stopImmediatePropagation(); if (e.key === 'Escape') { e.preventDefault(); done(false); } };
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
  el.addEventListener('click', (e) => { if (e.target === el) done(false); });
  bNo.addEventListener('click', () => done(false));
  bGo.addEventListener('click', () => done(true));
  window.addEventListener('keydown', keys, true);
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { try { bNo.focus(); } catch (e) { /* */ } }, 0);
  return true;
}
function logoutAsk(run) {
  if (document.querySelector('[data-tk-logout]')) return true;
  if (settings.accounts === false) return false; // (the game's own box asked already)
  const me = accNow();
  const name = (me && me.name) || 'this account';
  let saved = false;
  try { saved = !!(me && me.key && ipcRenderer.sendSync('tk:acc-known', { key: me.key })); } catch (e) { saved = false; }
  // (0.2.15: the game's log out only clears this window's login, the switcher's keeps working; tested by him. Saved
  // there: it stays unless ticked; not saved: a plain question, in place of the game's)
  return tkAsk({
    title: `Log out of ${name}?`,
    text: saved ? 'It stays in the account switcher: you can switch back to it any time.' : 'It isn’t saved in the account switcher: you’d log in with your password again.',
    tick: saved ? 'Also remove it from the account switcher' : '',
    go: 'Log out', no: 'Cancel',
    onGo: (remove) => {
      ipcRenderer.send('tk:log', `log out: confirmed${remove ? ', removed from the switcher' : ''}`);
      if (!remove) { run(); return; }
      hud._accBusy = true; // (not saved again before the page goes)
      ipcRenderer.invoke('tk:acc-remove', me.key).catch(() => {}).finally(run);
    },
    onNo: () => ipcRenderer.send('tk:log', 'log out: cancelled'),
  });
}
/*
 * "Remember me" unticked on the login screen (patch rememberMe, 0.2.15, his wish): asked first. Keep it on = the box
 * clicked again (it ticks itself and sets the flag back); Turn off = run().
 */
let tkLastClick = null;
window.addEventListener('pointerdown', (e) => { tkLastClick = e.composedPath ? e.composedPath()[0] : e.target; }, true);
function rememberOff(run, login) {
  if (settings.accounts === false) return false;
  // (asked only for a login not saved in the account switcher yet, 0.2.15: a saved one keeps its saved login. The name
  // from the game's login state, else the login field; an e-mail never matches: asked)
  // (on the form the name field as typed: the state kept the name of an earlier try (2FA step, Back, another name);
  // on the 2FA step, where the only field is the code, the state's)
  const state = typeof login === 'string' ? login.trim() : '';
  let name = '';
  if (gameScreen(lobbyStore()) !== 'Entrance.Login2FA') {
    const f = document.querySelector('input:not([type=password]):not([type=hidden]):not([type=checkbox])');
    name = f ? String(f.value || '').trim() : '';
  }
  name = name || state;
  try { if (name && ipcRenderer.sendSync('tk:acc-known', { name })) return false; } catch (e) { /* asked */ }
  const box = tkLastClick;
  return tkAsk({
    title: 'Turn off Remember me?',
    text: 'Without it, this account can’t be added to the account switcher, and the game asks for your login at every start.',
    go: 'Turn off', no: 'Keep it on', safeFirst: true,
    onGo: () => run(),
    // (a click event, not .click(): the pointer may have been on the box's tick mark, an SVG without click())
    onNo: () => { try { if (box && box.isConnected) box.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); } catch (e) { /* stays unticked */ } },
  });
}
/*
 * Shift held over an account row (account switcher): its grey line reads "Open in a new window" (Shift + click does
 * that); back to its own text without Shift or the mouse. `over` = the row under the mouse (null: none).
 */
let accShiftRow = null;
function accShiftText(shift, over = accShiftRow) {
  accShiftRow = over && over.isConnected ? over : null;
  for (const r of document.querySelectorAll('[data-tk-acc] .tka-row[data-tk-shift]')) {
    const s = r.querySelector('.tka-s');
    const text = shift && r === accShiftRow ? 'Open in a new window' : r.dataset.tkShift;
    if (s && s.textContent !== text) s.textContent = text;
  }
}
for (const t of ['keydown', 'keyup']) window.addEventListener(t, (e) => { if (e.key === 'Shift' && accShiftRow) accShiftText(t === 'keydown'); }, true);
window.addEventListener('blur', () => { if (accShiftRow) accShiftText(false); });
/** An account in a window of its own (its own session, logged in with its saved pass); open already: that window to the front. */
async function accOpenWindow(a, row) {
  const r = await ipcRenderer.invoke('tk:acc-open', a.key, gamePrefs()).catch(() => 'failed');
  if (row && r !== 'opened' && r !== 'focused') row.querySelector('.tka-s').textContent = r === 'not saved' ? 'Not saved any more: use Add account' : 'Could not open it';
  if (r === 'opened' || r === 'focused') closeAccounts();
}
/*
 * Open all (0.2.18, his wish): the other saved accounts each in a window of their own, one after another 0.8 s apart (2 s was slow; each
 * window is a whole game: all at once made the PC choke while they loaded). The switcher closes; a note counts along.
 */
async function accOpenAll(accs) {
  closeAccounts();
  let n = 0;
  for (const a of accs) {
    accNote(`Opening accounts… ${++n} / ${accs.length}`);
    await ipcRenderer.invoke('tk:acc-open', a.key, gamePrefs()).catch(() => 'failed');
    if (n < accs.length) await new Promise((r) => setTimeout(r, 800));
  }
}
/** Another account: its login hash (and 2FA trust) into the game's storage, then the game starts again. */
async function accSwitch(key, row) {
  if (accInBattle()) { closeAccounts(); accNote('Leave the battle to switch accounts'); return; }
  accCapture(); // (you're kept with your newest hash first)
  const a = await ipcRenderer.invoke('tk:acc-get', key).catch(() => null);
  if (!a || !a.hash) { if (row) row.querySelector('.tka-s').textContent = 'Not saved any more: use Add account'; return; }
  if (row) row.querySelector('.tka-s').textContent = 'Switching…';
  hud._accBusy = true;
  try {
    localStorage.setItem(ACC_KEYS.hash, a.hash);
    localStorage.removeItem(ACC_KEYS.old);
    localStorage.removeItem(ACC_KEYS.single);
    if (a.twofa) localStorage.setItem(ACC_KEYS.twofa, a.twofa);
  } catch (e) { hud._accBusy = false; hud.warn('account switch', e); return; }
  ipcRenderer.send('tk:log', `accounts: switching to ${a.name}`);
  setTimeout(() => location.reload(), 150);
}
/** A new account: the login hash out of the game's storage (you stay saved), then the game's login screen. */
function accAdd() {
  if (accInBattle()) { closeAccounts(); accNote('Leave the battle to switch accounts'); return; }
  accCapture();
  hud._accBusy = true;
  try { localStorage.removeItem(ACC_KEYS.hash); localStorage.removeItem(ACC_KEYS.old); localStorage.removeItem(ACC_KEYS.single); } catch (e) { hud._accBusy = false; hud.warn('add account', e); return; }
  ipcRenderer.send('tk:log', 'accounts: adding an account (login screen)');
  setTimeout(() => location.reload(), 150);
}

/* ------------------------------------------------------------------ Stuck keys
 * (0.2.20, his find; the official client does it too "every now and then"). The game's battle input (window keydown /
 * keyup / blur, callableName "onKeyUp" / "onBlur") handles a key's release only while its input is on (State
 * inputEnabled); a key let go while it's off (the F9 panel, a screen over the battle, the mouse given back ...) stays
 * pressed in the game: the tank drives on by itself. A release of a key that isn't pressed changes nothing there (its key
 * state acts only on a change), so for 3 s after each real release, and after the moments its input comes back (F9 panel
 * closed, mouse taken back, window focus, Esc / Enter let go), the release is sent again for each control key that isn't
 * held. In a battle only.
 */
const KEY_CTRL = /^(Key[A-Z]|Digit\d|Arrow(Up|Down|Left|Right)|Space|Numpad\w+|Shift(Left|Right)|Control(Left|Right)|Comma|Period|Slash|Semicolon|Quote|Bracket(Left|Right)|Backslash|Minus|Equal|Backquote)$/;
const keyHeld = new Set(), keySeen = new Set(), keyUpAt = new Map();
let keyTimer = 0;
window.addEventListener('keydown', (e) => { if (e.isTrusted && KEY_CTRL.test(e.code)) { keyHeld.add(e.code); keySeen.add(e.code); keyUpAt.delete(e.code); } }, true);
window.addEventListener('keyup', (e) => {
  if (!e.isTrusted) return;
  keyHeld.delete(e.code);
  if (KEY_CTRL.test(e.code)) keyUpAt.set(e.code, Date.now());
  if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'NumpadEnter') keysRelease();
  keyTick();
}, true);
window.addEventListener('blur', () => keyHeld.clear());
window.addEventListener('focus', () => keysRelease());
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) keysRelease(); });
/** Every control key seen that isn't held now: its release sent again for the next 3 s. */
function keysRelease() {
  const now = Date.now();
  for (const c of keySeen) if (!keyHeld.has(c)) keyUpAt.set(c, now);
  keyTick();
}
function keyTick() {
  if (keyTimer || !keyUpAt.size) return;
  keyTimer = setInterval(() => {
    const now = Date.now();
    let battle = false, covered = false;
    // (only with the battle itself in front: settings (their key rows listen to releases too), panels, the pause menu or a
    // text field = the battle's input is off anyway; the 3 s start again once they're gone)
    try {
      const a = document.activeElement;
      battle = accInBattle();
      covered = battle && (!!document.querySelector(`[data-tk-panel], ${SET_BLOCK}, #modal-root [class*="BattlePauseMenuComponentStyle-"]`)
        || !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)));
    } catch (err) { /* not yet */ }
    for (const [code, at] of keyUpAt) {
      if (keyHeld.has(code)) { keyUpAt.delete(code); continue; }
      if (covered) { keyUpAt.set(code, now); continue; }
      if (now - at > 3000) { keyUpAt.delete(code); continue; }
      if (battle) { try { window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true, cancelable: true })); } catch (err) { /* next */ } }
    }
    if (!keyUpAt.size) { clearInterval(keyTimer); keyTimer = 0; }
  }, 300);
}

/* ------------------------------------------------------------------ Spotify panel
 * F9 (settings.spotifyKey, caught in main.js) opens a small panel: the song playing on your Spotify
 * (cover, title, artists), time played / left (click the bar to jump), previous / play-pause / next,
 * shuffle, repeat (off, playlist, song) and the volume. Login and every Spotify call are in main.js
 * (spotify.js); this page only asks ('tk:spotify') and shows the answer. Draggable by its top bar
 * (settings.spotifyPos). Spotify is asked once a second while it's open; the bar runs on in between.
 */
const SP_ICON = {
  note: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zM9.5 12 18 6v12z"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M10.59 9.17 5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/></svg>',
  vol: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>',
  mute: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.59 3L19 9.59 17.59 8.17 15.17 10.6 12.76 8.17 11.34 9.59 13.76 12l-2.42 2.41 1.42 1.42 2.41-2.42 2.42 2.42L19 14.41z"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 6h12v2H3zm0 5h12v2H3zm0 5h8v2H3zm14-10h4v2h-2v8.5a2.5 2.5 0 1 1-2-2.45z"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35 10.55 20.03C5.4 15.36 2 12.27 2 8.5 2 5.41 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.41 22 8.5c0 3.77-3.4 6.86-8.55 11.54z"/></svg>',
  heartOff: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.41 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.41 19.58 3 16.5 3zm-4.4 15.55-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z"/></svg>',
};
const SP_CSS = `
[data-tk-spotify] { position: fixed; z-index: 2147480500; width: 340px; border-radius: 10px; overflow: hidden; font-family: RubikRegular, sans-serif;
  font-size: 13px; color: #fff; background: linear-gradient(180deg, #0f2533 0%, #08151d 100%); border: 1px solid rgba(255,255,255,.12);
  box-shadow: 0 14px 40px rgba(0,0,0,.6); user-select: none; opacity: 0; translate: 0 14px; transition: opacity .2s ease, translate .2s ease; }
[data-tk-spotify].tks-in { opacity: 1; translate: 0 0; }
[data-tk-spotify] * { box-sizing: border-box; }
[data-tk-spotify] svg { display: block; }
.tks-head { display: flex; align-items: center; gap: 8px; padding: 9px 10px 9px 12px; background: rgba(255,255,255,.04); cursor: move; }
.tks-head .tks-logo { flex: none; display: flex; width: 16px; height: 16px; color: #1ed760; }
.tks-head .tks-logo svg { width: 16px; height: 16px; }
.tks-head .tks-name { font-weight: 700; letter-spacing: .08em; font-size: 12px; }
.tks-head .tks-dev { flex: 1; min-width: 0; color: rgba(255,255,255,.45); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tks-x { border: 0; background: transparent; color: rgba(255,255,255,.55); cursor: pointer; font: inherit; font-size: 15px; line-height: 1; padding: 3px 5px; border-radius: 4px; }
.tks-x:hover { color: #fff; background: rgba(255,255,255,.08); }
.tks-body { padding: 14px; }
.tks-song { display: flex; gap: 12px; align-items: center; }
.tks-cover { flex: none; width: 56px; height: 56px; border-radius: 5px; background: rgba(255,255,255,.06) center/cover no-repeat; display: flex; align-items: center; justify-content: center; color: rgba(255,255,255,.25); }
.tks-cover svg { width: 26px; height: 26px; }
.tks-title { font-weight: 700; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* (the heart: in / out of your Liked Songs, 0.2.20) */
.tks-like { flex: none; border: 0; background: transparent; padding: 4px; border-radius: 50%; display: flex; cursor: pointer; color: rgba(255,255,255,.55); transition: color .12s, transform .12s; }
.tks-like svg { width: 20px; height: 20px; }
.tks-like:hover { color: #fff; transform: scale(1.08); }
.tks-like.tks-on { color: #1ed760; }
.tks-like:disabled { opacity: .5; cursor: default; transform: none; }
.tks-artist { margin-top: 3px; color: rgba(255,255,255,.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tks-bar { position: relative; height: 14px; margin-top: 14px; cursor: pointer; }
.tks-bar::before { content: ""; position: absolute; left: 0; right: 0; top: 5px; height: 4px; border-radius: 2px; background: rgba(255,255,255,.14); }
.tks-fill { position: absolute; left: 0; top: 5px; height: 4px; border-radius: 2px; background: #fff; }
.tks-bar:hover .tks-fill { background: #1ed760; }
.tks-dot { position: absolute; top: 2px; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: #fff; opacity: 0; transition: opacity .12s; }
.tks-bar:hover .tks-dot { opacity: 1; }
.tks-times { display: flex; justify-content: space-between; font-size: 11px; color: rgba(255,255,255,.5); margin-top: 2px; }
.tks-ctrl { display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: 8px; }
.tks-b { position: relative; border: 0; background: transparent; color: rgba(255,255,255,.75); cursor: pointer; padding: 4px; border-radius: 50%; display: flex; transition: color .12s, transform .12s; }
.tks-b svg { width: 22px; height: 22px; }
.tks-b:hover { color: #fff; transform: scale(1.08); }
.tks-b.tks-sm svg { width: 18px; height: 18px; }
.tks-b.tks-on { color: #1ed760; }
.tks-b.tks-on::after { content: ""; position: absolute; left: 50%; bottom: -3px; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: #1ed760; }
.tks-b .tks-one { position: absolute; right: -1px; top: 0; font-size: 8px; font-weight: 700; background: #1ed760; color: #08151d; border-radius: 99px; padding: 0 3px; line-height: 11px; }
.tks-b.tks-big { width: 42px; height: 42px; align-items: center; justify-content: center; background: #fff; color: #08151d; }
.tks-b.tks-big:hover { background: #fff; color: #08151d; transform: scale(1.06); }
.tks-b.tks-big svg { width: 24px; height: 24px; }
.tks-vol { display: flex; align-items: center; gap: 8px; margin-top: 12px; color: rgba(255,255,255,.65); }
.tks-vol svg { width: 18px; height: 18px; flex: none; cursor: pointer; }
.tks-vol input { flex: 1; accent-color: #1ed760; cursor: pointer; height: 4px; }
.tks-vol .tks-pct { width: 30px; text-align: right; font-size: 11px; color: rgba(255,255,255,.5); }
.tks-msg { color: rgba(255,255,255,.7); line-height: 1.45; }
.tks-err { margin-top: 10px; font-size: 12px; color: rgb(255,140,140); min-height: 0; }
.tks-login { margin-top: 12px; width: 100%; border: 0; border-radius: 99px; padding: 10px; font: inherit; font-weight: 700; letter-spacing: .04em; cursor: pointer;
  background: #1ed760; color: #08151d; }
.tks-login:hover { background: #3be477; }
.tks-login:disabled { opacity: .6; cursor: default; }
.tks-link { margin-top: 10px; font-size: 11px; color: rgba(255,255,255,.45); cursor: pointer; text-decoration: underline; }
.tks-id { margin-top: 8px; width: 100%; padding: 7px 9px; border-radius: 6px; border: 1px solid rgba(255,255,255,.18); background: rgba(0,0,0,.25); color: #fff; font: inherit; font-size: 12px; outline: 0; user-select: text; }
/* (where the song plays from, and the playlists page, 0.2.17) */
.tks-ctx { display: flex; align-items: center; gap: 8px; margin-top: 12px; padding: 7px 9px; border-radius: 6px; cursor: pointer;
  background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.08); transition: background .12s, border-color .12s; }
.tks-ctx:hover { background: rgba(255,255,255,.09); border-color: rgba(30,215,96,.45); }
.tks-ctx .ic { flex: none; display: flex; color: #1ed760; }
.tks-ctx .ic svg { width: 16px; height: 16px; }
.tks-ctx .tx { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: rgba(255,255,255,.85); }
.tks-ctx .tx b { font-weight: 700; color: rgba(255,255,255,.5); font-size: 11px; letter-spacing: .06em; text-transform: uppercase; margin-right: 4px; }
.tks-ctx i { flex: none; font-style: normal; font-size: 10px; color: rgba(255,255,255,.5); }
.tks-pl-top { display: flex; align-items: center; gap: 8px; }
.tks-pl-back { flex: none; border: 0; background: rgba(255,255,255,.07); color: rgba(255,255,255,.8); width: 28px; height: 28px; border-radius: 6px; cursor: pointer;
  font: inherit; font-size: 16px; line-height: 1; }
.tks-pl-back:hover { background: rgba(255,255,255,.14); color: #fff; }
.tks-pl-q { flex: 1; min-width: 0; height: 28px; padding: 0 9px; border-radius: 6px; border: 1px solid rgba(255,255,255,.18); background: rgba(0,0,0,.25);
  color: #fff; font: inherit; font-size: 12px; outline: 0; user-select: text; }
.tks-pl-q:focus { border-color: rgba(30,215,96,.6); }
.tks-pl-list { margin-top: 10px; max-height: 300px; overflow-y: auto; scrollbar-width: thin; }
.tks-pl { display: flex; align-items: center; gap: 10px; padding: 5px 6px; border-radius: 6px; cursor: pointer; }
.tks-pl.hl { background: rgba(255,255,255,.08); }
.tks-pl.cur .n { color: #1ed760; }
.tks-pl .pc { flex: none; width: 40px; height: 40px; border-radius: 4px; background: rgba(255,255,255,.06) center/cover no-repeat; display: flex;
  align-items: center; justify-content: center; color: rgba(255,255,255,.25); }
.tks-pl .pc svg { width: 18px; height: 18px; }
.tks-pl .n { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tks-pl .m { margin-top: 2px; font-size: 11px; color: rgba(255,255,255,.45); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tks-pl-none { padding: 8px 6px; color: rgba(255,255,255,.5); }
.tks-foot { display: flex; justify-content: flex-end; margin-top: 10px; }
.tks-foot span { font-size: 11px; color: rgba(255,255,255,.35); cursor: pointer; }
.tks-foot span:hover { color: rgba(255,255,255,.7); text-decoration: underline; }
`;
const sp = { el: null, state: null, at: 0, timer: null, tick: null, busy: false, volUntil: 0, waiting: false, err: '', showId: false, coverFor: null };
const spCall = (action, value) => ipcRenderer.invoke('tk:spotify', { action, value }).catch((e) => ({ error: String(e && e.message || e) }));
const spTime = (ms) => { const s = Math.max(0, Math.floor((ms || 0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function toggleSpotify() { if (sp.el) closeSpotify(); else openSpotify(); }
/*
 * In battle with mouse controls the game holds the mouse (the browser's pointer lock): the panel lets
 * it go while it's open (you get a pointer) and gives it back when it's closed with F9 / ✕ / a click
 * outside the panel (that click closes it anywhere, 0.2.20).
 */
document.addEventListener('pointerlockchange', () => {
  if (sp.el && sp.lockEl && document.pointerLockElement) { sp.lockEl = null; closeSpotify(); }
});
function openSpotify() {
  if (sp.el || settings.spotify === false) return;
  try { const nn = root && root.querySelector('.tk-spnote'); if (nn) nn.classList.remove('in'); } catch (e) { /* no note */ }
  sp.lockEl = null;
  const held = document.pointerLockElement;
  if (held) { sp.lockEl = held; try { document.exitPointerLock(); } catch (e) { /* nothing held */ } }
  if (!document.getElementById('tk-spotify-css')) { const st = document.createElement('style'); st.id = 'tk-spotify-css'; st.textContent = SP_CSS; document.head.append(st); }
  const el = document.createElement('div');
  el.setAttribute('data-tk-spotify', '');
  el.innerHTML = `<div class="tks-head"><span class="tks-logo">${SP_ICON.note}</span><span class="tks-name">SPOTIFY</span><span class="tks-dev"></span>`
    + '<button type="button" class="tks-x">✕</button></div><div class="tks-body"></div>';
  // (the game below gets none of the panel's clicks, wheel or typing. A key / button RELEASE is kept from it only when the
  // panel had its press: W held, a click on the panel (its button takes the focus), W let go = the release went to the
  // panel and the game drove on by itself (his find, 0.2.20))
  const downs = new Set();
  for (const t of ['mousedown', 'pointerdown', 'click', 'wheel', 'contextmenu', 'keypress']) el.addEventListener(t, (e) => e.stopPropagation());
  // (only a fresh press counts: W held from before sends repeats to a focused panel button, and counting those kept W's
  // release from the game again, his 2nd find)
  el.addEventListener('keydown', (e) => { if (!e.repeat) downs.add(`k${e.code}`); e.stopPropagation(); });
  el.addEventListener('pointerdown', (e) => downs.add(`p${e.button}`));
  el.addEventListener('mousedown', (e) => downs.add(`m${e.button}`));
  el.addEventListener('keyup', (e) => { if (downs.delete(`k${e.code}`)) e.stopPropagation(); });
  el.addEventListener('pointerup', (e) => { if (downs.delete(`p${e.button}`)) e.stopPropagation(); });
  el.addEventListener('mouseup', (e) => { if (downs.delete(`m${e.button}`)) e.stopPropagation(); });
  // (a clicked button / the volume slider doesn't keep the keyboard: the keys go on driving the tank; text fields keep it)
  el.addEventListener('click', () => setTimeout(spDropFocus, 0));
  el.addEventListener('change', () => setTimeout(spDropFocus, 0));
  el.querySelector('.tks-x').addEventListener('click', closeSpotify);
  // dragged by its top bar; the place is kept
  const head = el.querySelector('.tks-head');
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => { el.style.left = `${Math.max(0, Math.min(innerWidth - r.width, ev.clientX - dx))}px`; el.style.top = `${Math.max(0, Math.min(innerHeight - 40, ev.clientY - dy))}px`; el.style.bottom = 'auto'; };
    const up = () => { window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', up, true); settings.spotifyPos = { x: parseFloat(el.style.left), y: parseFloat(el.style.top) }; save(); };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
  });
  // where it was dragged to; else at the bottom in the middle (above the game's info line)
  const pos = settings.spotifyPos;
  if (pos && pos.x >= 0 && pos.x < innerWidth - 60 && pos.y >= 0 && pos.y < innerHeight - 40) { el.style.left = `${pos.x}px`; el.style.top = `${pos.y}px`; }
  else { el.style.left = `${Math.round((innerWidth - 340) / 2)}px`; el.style.bottom = '40px'; }
  document.body.append(el);
  // (slides up and fades in)
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('tks-in')));
  sp.el = el;
  sp.err = '';
  spRender();
  spPoll();
  sp.tick = setInterval(spProgress, 250);
  window.addEventListener('pointerdown', spOutside, true);
}
// (a click anywhere outside the panel closes it (his wish, 0.2.20); the click itself still goes to the game)
function spOutside(e) {
  if (!sp.el) { window.removeEventListener('pointerdown', spOutside, true); return; }
  if (e.composedPath().includes(sp.el)) return;
  closeSpotify();
}
/** The keyboard out of the panel, unless a text field has it (search, Client ID). */
function spDropFocus(always = false) {
  const a = document.activeElement;
  const el = sp.el || a && a.closest && a.closest('[data-tk-spotify]');
  if (!a || !el || !el.contains(a)) return;
  if (!always && a.tagName === 'INPUT' && a.type !== 'range') return;
  try { a.blur(); } catch (e) { /* stays */ }
}
function closeSpotify() {
  window.removeEventListener('pointerdown', spOutside, true);
  spDropFocus(true);
  keysRelease();
  clearTimeout(sp.timer); clearInterval(sp.tick);
  sp.view = null; // (opened again: the player, not the playlists page)
  // the mouse back to the game (it held it when the panel opened)
  const lockEl = sp.lockEl;
  sp.lockEl = null;
  if (lockEl && lockEl.isConnected && !document.pointerLockElement) {
    try {
      const r = lockEl.requestPointerLock();
      if (r && r.catch) r.catch((e) => ipcRenderer.send('tk:log', `spotify: mouse back to the game refused: ${e && e.message}`));
    } catch (e) { ipcRenderer.send('tk:log', `spotify: mouse back to the game failed: ${e && e.message}`); }
  }
  // (slides down and fades out, then goes)
  const el = sp.el;
  if (el) { el.classList.remove('tks-in'); el.style.pointerEvents = 'none'; setTimeout(() => el.remove(), 220); }
  sp.el = null;
}
async function spPoll() {
  clearTimeout(sp.timer);
  if (!sp.el) return;
  const s = await spCall('state');
  if (!sp.el) return;
  let wait = 1000;
  if (s && s.retryAfter) wait = Math.max(1000, s.retryAfter * 1000);
  // (a like on its way: the heart stays as clicked, the answer may still be the old one)
  if (s && !s.error && sp.liking && sp.state && s.uri === sp.state.uri) s.liked = sp.state.liked;
  if (s && !s.error) { sp.state = s; sp.at = Date.now(); sp.err = ''; } else if (s && s.error) { sp.state = { ...(sp.state || {}), loggedIn: s.loggedIn !== false }; sp.err = s.error; }
  spRender();
  sp.timer = setTimeout(spPoll, wait);
}
/** A button's action, then the state again soon (Spotify needs a moment). */
async function spDo(action, value, optimistic) {
  if (optimistic && sp.state) { optimistic(sp.state); sp.at = Date.now(); spRender(); }
  const r = await spCall(action, value);
  if (r && r.error) { sp.err = r.error; spRender(); }
  clearTimeout(sp.timer);
  sp.timer = setTimeout(spPoll, 350);
}
function spProgress() {
  const s = sp.state;
  if (!sp.el || !s || !s.active || !s.duration) return;
  const now = Math.min(s.duration, s.progress + (s.playing ? Date.now() - sp.at : 0));
  const fill = sp.el.querySelector('.tks-fill'), dot = sp.el.querySelector('.tks-dot'), t = sp.el.querySelectorAll('.tks-times span');
  const pct = `${(100 * now) / s.duration}%`;
  if (fill) fill.style.width = pct;
  if (dot) dot.style.left = pct;
  if (t.length === 2) { t[0].textContent = spTime(now); t[1].textContent = `-${spTime(s.duration - now)}`; }
}
function spRender() {
  const el = sp.el;
  if (!el) return;
  const body = el.querySelector('.tks-body');
  const s = sp.state;
  el.querySelector('.tks-dev').textContent = s && s.device ? `· ${s.device}` : '';
  const err = sp.err ? `<div class="tks-err">${histEsc(sp.err)}</div>` : '';
  // not logged in: the login (with your own app's Client ID if you want)
  if (s && s.loggedIn === false) {
    const key = `login|${sp.waiting}|${sp.showId}|${sp.err}`;
    if (body._key === key) return;
    body._key = key;
    body.innerHTML = `<div class="tks-msg">${sp.waiting ? 'Log in on the Spotify page that opened in your browser, then come back here.' : 'Show and control what you play on Spotify (Premium) right here in the game.'}</div>`
      + `<button type="button" class="tks-login"${sp.waiting ? ' disabled' : ''}>${sp.waiting ? 'Waiting for the login…' : 'Log in with Spotify'}</button>`
      + (sp.showId ? `<input class="tks-id" data-tk-input spellcheck="false" placeholder="Client ID of your own Spotify app" value="${histEsc(s.clientId || '')}">`
        : '<div class="tks-link">Use your own Spotify app (Client ID)</div>') + err;
    body.querySelector('.tks-login').addEventListener('click', async () => {
      const id = body.querySelector('.tks-id');
      sp.waiting = true; sp.err = ''; spRender();
      const r = await spCall('login', id ? id.value : null);
      sp.waiting = false;
      if (r && r.error) sp.err = r.error;
      spPoll();
    });
    const link = body.querySelector('.tks-link');
    if (link) link.addEventListener('click', () => { sp.showId = true; spRender(); });
    return;
  }
  if (!s) { if (body._key !== 'wait') { body._key = 'wait'; body.innerHTML = '<div class="tks-msg">Asking Spotify…</div>'; } return; }
  // (the playlists page, 0.2.17: opened from the player's "from" row or the idle page's link)
  if (sp.view === 'lists') { spListsRender(body); return; }
  if (!s.active || !s.title) {
    // (Play on this PC, 0.2.17, his wish: Spotify open but nothing played since its start counts as no device at all;
    // the button moves playback to this PC's Spotify and starts it, the app started first if it isn't running)
    const key = `idle|${sp.err}|${sp.waking}`;
    if (body._key === key) return;
    body._key = key;
    body.innerHTML = '<div class="tks-msg">Nothing is playing right now.</div>'
      + `<button type="button" class="tks-login tks-wake"${sp.waking ? ' disabled' : ''}>${sp.waking ? 'Starting Spotify…' : 'Play on this PC'}</button>`
      + `<div class="tks-ctx" data-lists><span class="ic">${SP_ICON.list}</span><span class="tx">Choose a playlist</span><i>▾</i></div>` + err
      + '<div class="tks-foot"><span data-out>Log out</span></div>';
    body.querySelector('[data-lists]').addEventListener('click', () => { sp.view = 'lists'; spRender(); });
    body.querySelector('.tks-wake').addEventListener('click', async () => {
      sp.waking = true; sp.err = ''; spRender();
      const r = await spCall('wake');
      sp.waking = false;
      if (r && r.error) sp.err = r.error;
      spPoll();
    });
    body.querySelector('[data-out]').addEventListener('click', async () => { await spCall('logout'); sp.state = null; spPoll(); });
    return;
  }
  // the player (built once, then only updated)
  if (body._key !== 'player') {
    body._key = 'player';
    body.innerHTML = '<div class="tks-song"><div class="tks-cover"></div><div style="min-width:0;flex:1"><div class="tks-title"></div><div class="tks-artist"></div></div><button type="button" class="tks-like"></button></div>'
      + '<div class="tks-bar"><div class="tks-fill"></div><div class="tks-dot"></div></div><div class="tks-times"><span></span><span></span></div>'
      + `<div class="tks-ctrl"><button type="button" class="tks-b tks-sm" data-a="shuffle">${SP_ICON.shuffle}</button>`
      + `<button type="button" class="tks-b" data-a="prev">${SP_ICON.prev}</button>`
      + '<button type="button" class="tks-b tks-big" data-a="play"></button>'
      + `<button type="button" class="tks-b" data-a="next">${SP_ICON.next}</button>`
      + `<button type="button" class="tks-b tks-sm" data-a="repeat">${SP_ICON.repeat}</button></div>`
      + `<div class="tks-vol"><span data-mute></span><input type="range" min="0" max="100" step="1" data-tk-input><span class="tks-pct"></span></div>`
      + `<div class="tks-ctx" data-lists><span class="ic">${SP_ICON.list}</span><span class="tx"></span><i>▾</i></div>`
      + '<div class="tks-err"></div><div class="tks-foot"><span data-out>Log out</span></div>';
    body.querySelector('[data-lists]').addEventListener('click', () => { sp.view = 'lists'; spRender(); });
    body.querySelector('.tks-bar').addEventListener('click', (e) => {
      const st = sp.state; if (!st || !st.duration) return;
      const r = e.currentTarget.getBoundingClientRect();
      const ms = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * st.duration);
      spDo('seek', ms, (x) => { x.progress = ms; });
    });
    body.querySelector('[data-a="play"]').addEventListener('click', () => { const p = sp.state && sp.state.playing; spDo(p ? 'pause' : 'play', null, (x) => { x.progress = x.progress + (x.playing ? Date.now() - sp.at : 0); x.playing = !p; }); });
    body.querySelector('.tks-like').addEventListener('click', spLike);
    body.querySelector('[data-a="prev"]').addEventListener('click', () => spDo('prev'));
    body.querySelector('[data-a="next"]').addEventListener('click', () => spDo('next'));
    body.querySelector('[data-a="shuffle"]').addEventListener('click', () => { const v = !(sp.state && sp.state.shuffle); spDo('shuffle', v, (x) => { x.shuffle = v; }); });
    // repeat: off -> the playlist -> this song -> off (as in Spotify)
    body.querySelector('[data-a="repeat"]').addEventListener('click', () => { const order = ['off', 'context', 'track']; const v = order[(order.indexOf(sp.state && sp.state.repeat) + 1) % 3]; spDo('repeat', v, (x) => { x.repeat = v; }); });
    const vol = body.querySelector('.tks-vol input');
    let volTimer = null;
    vol.addEventListener('input', () => {
      sp.volUntil = Date.now() + 2000;
      body.querySelector('.tks-vol .tks-pct').textContent = `${vol.value}%`;
      if (sp.state) sp.state.volume = +vol.value;
      clearTimeout(volTimer);
      volTimer = setTimeout(() => spDo('volume', +vol.value), 200);
    });
    // the speaker: mute, and back to the volume before
    body.querySelector('[data-mute]').addEventListener('click', () => {
      const cur = sp.state ? sp.state.volume : 0;
      const v = cur > 0 ? 0 : (sp.lastVol || 50);
      if (cur > 0) sp.lastVol = cur;
      sp.volUntil = Date.now() + 2000;
      spDo('volume', v, (x) => { x.volume = v; });
    });
    body.querySelector('[data-out]').addEventListener('click', async () => { await spCall('logout'); sp.state = null; spPoll(); });
  }
  body.querySelector('.tks-title').textContent = s.title;
  body.querySelector('.tks-artist').textContent = s.artists;
  // the cover: Spotify's picture; if the page can't load it, fetched by main.js. (Kept per cover box:
  // a reopened panel has a new, empty one)
  const cv = body.querySelector('.tks-cover');
  if (cv._for !== s.cover) {
    cv._for = s.cover;
    cv.innerHTML = SP_ICON.note;
    cv.style.backgroundImage = '';
    if (s.cover) {
      const want = s.cover;
      const img = new Image();
      img.onload = () => { if (cv._for === want) { cv.innerHTML = ''; cv.style.backgroundImage = `url("${want}")`; } };
      img.onerror = async () => {
        const r = await spCall('cover', want);
        if (r && r.data && cv._for === want) { cv.innerHTML = ''; cv.style.backgroundImage = `url("${r.data}")`; }
        else if (cv._for === want) ipcRenderer.send('tk:log', `spotify: cover failed ${want} ${r && r.error}`);
      };
      img.src = want;
    }
  }
  const heart = body.querySelector('.tks-like');
  heart.style.display = s.canLike ? '' : 'none';
  const hk = s.liked ? 'heart' : 'heartOff';
  if (heart._k !== hk) { heart._k = hk; heart.innerHTML = SP_ICON[hk]; }
  heart.classList.toggle('tks-on', !!s.liked);
  heart.disabled = !!sp.liking;
  const play = body.querySelector('[data-a="play"]');
  const pk = s.playing ? 'pause' : 'play';
  if (play._k !== pk) { play._k = pk; play.innerHTML = SP_ICON[pk];  }
  body.querySelector('[data-a="shuffle"]').classList.toggle('tks-on', !!s.shuffle);
  const rep = body.querySelector('[data-a="repeat"]');
  rep.classList.toggle('tks-on', s.repeat !== 'off');
  const one = rep.querySelector('.tks-one');
  if (s.repeat === 'track' && !one) rep.insertAdjacentHTML('beforeend', '<span class="tks-one">1</span>');
  if (s.repeat !== 'track' && one) one.remove();
  
  const volBox = body.querySelector('.tks-vol');
  volBox.style.display = s.canVolume && s.volume != null ? '' : 'none';
  if (s.volume != null && Date.now() > sp.volUntil) {
    const vol = volBox.querySelector('input');
    if (+vol.value !== s.volume) vol.value = s.volume;
    volBox.querySelector('.tks-pct').textContent = `${s.volume}%`;
  }
  const mk = s.volume === 0 ? 'mute' : 'vol';
  const mute = volBox.querySelector('[data-mute]');
  if (mute._k !== mk) { mute._k = mk; mute.innerHTML = SP_ICON[mk];  }
  // where the song plays from (Spotify's context): the playlist's / album's name; a single song: an invitation to pick one
  const c = s.context;
  const kind = c ? SP_CTX[c.type] || '' : '';
  // (a name Spotify won't give: its own playlists (ids "37i9dQZF1…": This Is, Daily Mix, radios) can't be read by apps
  // since late 2024; then "by Spotify", else just the kind, 0.2.17)
  const byS = c && c.type === 'playlist' && /:37i9dQZF1/.test(c.uri);
  const ctxHtml = !c ? 'Choose a playlist' : c.type === 'collection' ? '<b>Liked Songs</b>'
    : `<b>${histEsc(kind)}</b>${c.name ? histEsc(c.name) : byS ? '<span style="color:rgba(255,255,255,.55)">by Spotify</span>' : ''}`;
  const ctxEl = body.querySelector('.tks-ctx .tx');
  if (ctxEl && ctxEl._html !== ctxHtml) { ctxEl._html = ctxHtml; ctxEl.innerHTML = ctxHtml; }
  body.querySelector('.tks-err').textContent = sp.err || '';
  spProgress();
}
/*
 * The heart (0.2.20, his wish): the song into / out of your Liked Songs, shown at once. A login from before 0.2.20 lacks
 * the permission: Spotify's login page opens (as "Log in again" on the playlists page), then the like is sent.
 */
async function spLike() {
  const s = sp.state;
  if (!s || !s.uri || sp.liking) return;
  const uri = s.uri, on = !s.liked;
  sp.liking = true;
  s.liked = on; sp.err = ''; spRender();
  let r = await spCall('like', { uri, on });
  if (r && r.needLogin) {
    sp.err = 'Liking songs needs one more permission: log in on the Spotify page that opened in your browser.';
    spRender();
    const l = await spCall('login');
    r = l && l.error ? l : await spCall('like', { uri, on });
    if (r && r.needLogin) r = { error: 'Spotify didn’t give the permission.' };
  }
  sp.liking = false;
  if (sp.state && sp.state.uri === uri) sp.state.liked = r && r.ok ? r.liked : !on;
  sp.err = r && r.error ? r.error : '';
  spRender();
}
const SP_CTX = { playlist: 'Playlist', album: 'Album', artist: 'Artist', show: 'Podcast' };
/*
 * The panel's playlists page (0.2.17, his wish): your playlists (cover, name, songs, owner) with a search; arrows + Enter
 * or a click plays one from its start (next / back / shuffle then stay in it), back to the player. The one playing is
 * green. A login from before 0.2.17 lacks the permission: a button to log in again. Kept a minute.
 */
function spListsRender(body) {
  if (body._key !== 'lists') {
    body._key = 'lists';
    body.innerHTML = '<div class="tks-pl-top"><button type="button" class="tks-pl-back">‹</button>'
      + '<input class="tks-pl-q" data-tk-input spellcheck="false" placeholder="Search playlists"></div>'
      + '<div class="tks-pl-list"><div class="tks-pl-none">Loading playlists…</div></div><div class="tks-err"></div>';
    const back = () => { sp.view = null; body._key = ''; spRender(); };
    body.querySelector('.tks-pl-back').addEventListener('click', back);
    const q = body.querySelector('.tks-pl-q');
    q.addEventListener('input', () => spListsFill(body));
    q._onEscape = () => { if (q.value) { q.value = ''; spListsFill(body); } else back(); };
    q._onEnter = () => { const r = body._rows && body._rows[body._hl]; if (r) spListsPlay(body, r.uri); };
    q._onKey = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); spListsMove(body, e.key === 'ArrowDown' ? 1 : -1); } };
    setTimeout(() => { try { q.focus(); } catch (e) { /* */ } }, 0);
    spListsLoad(body);
  }
  const cur = sp.state && sp.state.context ? sp.state.context.uri : null;
  body.querySelectorAll('.tks-pl').forEach((r) => r.classList.toggle('cur', r.dataset.uri === cur));
}
async function spListsLoad(body) {
  const box = body.querySelector('.tks-pl-list');
  if (sp.lists && Date.now() - sp.listsAt < 60000) { spListsFill(body); return; }
  const r = await spCall('playlists');
  if (body._key !== 'lists' || !box.isConnected) return;
  if (r && r.needLogin) {
    box.innerHTML = '<div class="tks-msg">To show your playlists, log in to Spotify once more (it asks for one more permission).</div>'
      + '<button type="button" class="tks-login">Log in again</button>';
    box.querySelector('.tks-login').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.disabled = true; b.textContent = 'Waiting for the login…';
      const l = await spCall('login');
      if (l && l.error) { b.disabled = false; b.textContent = 'Log in again'; const er = body.querySelector('.tks-err'); if (er) er.textContent = l.error; return; }
      sp.lists = null;
      box.innerHTML = '<div class="tks-pl-none">Loading playlists…</div>';
      spListsLoad(body);
    });
    return;
  }
  if (!r || r.error || !r.list) { box.innerHTML = `<div class="tks-pl-none">${histEsc((r && r.error) || 'Couldn’t load your playlists.')}</div>`; return; }
  sp.lists = r.list;
  sp.listsAt = Date.now();
  spListsFill(body);
}
function spListsFill(body) {
  const box = body.querySelector('.tks-pl-list'), q = body.querySelector('.tks-pl-q');
  if (!box || !sp.lists) return;
  const words = String(q ? q.value : '').toLowerCase().split(/\s+/).filter(Boolean);
  const rows = sp.lists.filter((p) => words.every((w) => `${p.name} ${p.owner}`.toLowerCase().includes(w)));
  body._rows = rows;
  const cur = sp.state && sp.state.context ? sp.state.context.uri : null;
  box.textContent = '';
  if (!rows.length) { box.innerHTML = `<div class="tks-pl-none">${sp.lists.length ? 'No playlist matches.' : 'You have no playlists yet.'}</div>`; body._hl = -1; return; }
  rows.forEach((p, i) => {
    const el = document.createElement('div');
    el.className = `tks-pl${p.uri === cur ? ' cur' : ''}`;
    el.dataset.uri = p.uri;
    const meta = [p.count != null ? `${p.count} song${p.count === 1 ? '' : 's'}` : '', p.owner].filter(Boolean).join(' · ');
    el.innerHTML = `<div class="pc">${SP_ICON.list}</div><div style="min-width:0;flex:1"><div class="n">${histEsc(p.name || 'Playlist')}</div><div class="m">${histEsc(meta)}</div></div>`;
    el.addEventListener('click', () => spListsPlay(body, p.uri));
    el.addEventListener('mousemove', () => { if (body._hl !== i) spListsHl(body, i, false); });
    if (p.cover) spCoverInto(el.querySelector('.pc'), p.cover);
    box.append(el);
  });
  // (the highlight: on the one playing when not searching, else the first match)
  const at = words.length ? 0 : Math.max(0, rows.findIndex((p) => p.uri === cur));
  spListsHl(body, at, true);
  if (words.length) box.scrollTop = 0;
}
function spListsHl(body, i, scroll) {
  const els = body.querySelectorAll('.tks-pl');
  els.forEach((e, k) => e.classList.toggle('hl', k === i));
  body._hl = i;
  if (scroll && els[i]) els[i].scrollIntoView({ block: 'nearest' });
}
function spListsMove(body, d) {
  const n = (body._rows || []).length;
  if (!n) return;
  spListsHl(body, Math.min(n - 1, Math.max(0, (body._hl < 0 ? -1 : body._hl) + d)), true);
}
function spListsPlay(body, uri) {
  sp.view = null;
  body._key = '';
  sp.err = '';
  spRender();
  spDo('playContext', uri);
}
/** A Spotify picture into a box: loaded by the page, else fetched by main.js (kept for the panel's life). */
const spCovers = new Map();
function spCoverInto(el, url) {
  const set = (u) => { el.innerHTML = ''; el.style.backgroundImage = `url("${u}")`; };
  if (spCovers.has(url)) { set(spCovers.get(url)); return; }
  const img = new Image();
  img.onload = () => { spCovers.set(url, url); if (el.isConnected) set(url); };
  img.onerror = async () => {
    const r = await spCall('cover', url);
    if (r && r.data) { spCovers.set(url, r.data); if (el.isConnected) set(r.data); }
  };
  img.src = url;
}
ipcRenderer.on('tk:toggle-spotify', () => { try { toggleSpotify(); } catch (e) { hud.warn('spotify panel', e); } });
/*
 * After a Spotify key (default Ctrl+F10 / F11 / F12, main.js) or a song starting by itself: a small card at the bottom
 * centre for 2.5 s (0.2.14: was the top; none while the F9 panel is open), in the F9 panel's look (0.2.12, his wish: the pill was plain): the cover with what happened on it
 * (⏮ ⏭ ▶ ⏸ ♪), the title, the artist below; or why it didn't work. Fades like the panel (0.2 s). Out of the way of
 * the battle (not the big toast).
 */
const SPN_CSS = `
.tk-spnote { position: fixed; bottom: 14px; left: 50%; z-index: 2147483000; display: flex; align-items: center; gap: 10px;
  max-width: min(420px, 80vw); padding: 7px 14px 7px 7px; border-radius: 10px; box-sizing: border-box; pointer-events: none;
  background: linear-gradient(180deg, #0f2533 0%, #08151d 100%); border: 1px solid rgba(255,255,255,.12);
  box-shadow: 0 10px 30px rgba(0,0,0,.55); color: #fff; font: 13px/1.25 RubikRegular, system-ui, sans-serif;
  opacity: 0; transform: translate(-50%, 14px); transition: opacity .2s ease, transform .2s ease; }
.tk-spnote.in { opacity: 1; transform: translate(-50%, 0); }
.tk-spnote .cv { position: relative; flex: none; width: 40px; height: 40px; border-radius: 6px; display: flex; align-items: center;
  justify-content: center; color: rgba(255,255,255,.3); background: rgba(255,255,255,.06) center/cover no-repeat; }
.tk-spnote .cv > svg { width: 20px; height: 20px; }
.tk-spnote .ac { position: absolute; right: -5px; bottom: -5px; width: 19px; height: 19px; border-radius: 50%; display: flex;
  align-items: center; justify-content: center; background: #1ed760; color: #08151d; box-shadow: 0 0 0 2px #0b1c27; }
.tk-spnote .ac svg { width: 11px; height: 11px; }
.tk-spnote .tx { min-width: 0; }
.tk-spnote .t { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tk-spnote .a { margin-top: 2px; font-size: 11.5px; color: rgba(255,255,255,.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tk-spnote .cv.spin::after { content: ""; position: absolute; inset: 10px; border-radius: 50%; border: 2.5px solid rgba(30,215,96,.25);
  border-top-color: #1ed760; animation: tkSpSpin .8s linear infinite; }
@keyframes tkSpSpin { to { transform: rotate(360deg); } }
.tk-spnote.err { padding: 9px 14px; border-color: rgba(255,176,32,.4); }
.tk-spnote.err .t { font-weight: 600; color: #ffcf7a; white-space: normal; }`;
ipcRenderer.on('tk:spotify-hotkey', (_e, action, r) => {
  try {
    // ('auto' = a new song by itself, autoplay ...: main.js / spotify.js watch(); only with the Spotify feature on)
    if (action === 'auto' && (settings.spotify === false || settings.spotifyAutoNote === false)) return;
    // (the F9 panel open: it shows the song itself; only a failure still gets a note)
    if (sp.el && r && !r.error) return;
    ensureHost();
    if (!root.querySelector('#tk-spnote-css')) root.append(h('style', { id: 'tk-spnote-css' }, SPN_CSS));
    let n = root.querySelector('.tk-spnote');
    if (!n) {
      n = h('div', { class: 'tk-spnote' });
      root.append(n);
      void n.offsetWidth; // (so its first showing fades in too)
    }
    const st = r && r.state;
    const err = !r || r.error;
    n.classList.toggle('err', !!err);
    n.textContent = '';
    if (err) {
      n.append(h('div', { class: 'tx' }, h('div', { class: 't' }, `Spotify: ${(r && r.error) || 'didn’t work'}`)));
    } else if (r.starting) {
      // (Spotify wasn't running: being started; the song's note replaces this one, 0.2.18, his wish)
      const cv = h('div', { class: 'cv spin' });
      n.append(cv, h('div', { class: 'tx' }, h('div', { class: 't' }, 'Starting Spotify…')));
    } else {
      const kind = action === 'auto' ? 'note' : action === 'prev' ? 'prev' : action === 'next' ? 'next' : r.playing ? 'play' : 'pause';
      const cv = h('div', { class: 'cv' });
      cv.innerHTML = SP_ICON.note;
      const ac = h('div', { class: 'ac' });
      ac.innerHTML = SP_ICON[kind];
      cv.append(ac);
      const title = st && st.title ? st.title : (action === 'toggle' ? (r.playing ? 'Playing' : 'Paused') : 'Spotify');
      const tx = h('div', { class: 'tx' }, h('div', { class: 't' }, title));
      if (st && st.artists) tx.append(h('div', { class: 'a' }, st.artists));
      n.append(cv, tx);
      // the cover: Spotify's picture, or (the page can't load it) fetched by main.js; the last one kept
      const want = st && st.cover;
      const put = (url) => { if (cv.isConnected) { cv.firstChild && cv.firstChild.nodeName.toLowerCase() === 'svg' && cv.firstChild.remove(); cv.style.backgroundImage = `url("${url}")`; } };
      if (want && hud._spNoteCover && hud._spNoteCover.url === want) put(hud._spNoteCover.data);
      else if (want) {
        const img = new Image();
        img.onload = () => { hud._spNoteCover = { url: want, data: want }; put(want); };
        img.onerror = async () => {
          const c = await spCall('cover', want);
          if (c && c.data) { hud._spNoteCover = { url: want, data: c.data }; put(c.data); }
        };
        img.src = want;
      }
    }
    n.classList.add('in');
    clearTimeout(hud._spNoteTimer);
    // ("Starting Spotify…" stays until the result replaces it, at most 20 s)
    hud._spNoteTimer = setTimeout(() => n.classList.remove('in'), r && r.starting ? 20000 : 2500);
  } catch (e) { hud.warn('spotify key note', e); }
});
// Another window (a second account) saved settings: taken over here, so this window's next save doesn't put its
// old copy back. (The F8 menu, if open, shows them from its next opening; the HUD's look right away.)
ipcRenderer.on('tk:settings', (_e, next) => {
  try {
    if (!next || typeof next !== 'object') return;
    for (const k of Object.keys(next)) settings[k] = next[k];
    normalizePresets(); // (plain objects again: these settings may lack presets, or carry odd ones)
    applyCss();
  } catch (e) { hud.warn('settings from another window', e); }
});

ipcRenderer.on('tk:toggle-menu', () => {
  if (editLayer) { closeEditor(); openMenu('hud'); return; }
  if (panel) closeMenu();
  else openMenu('home');
});

for (const type of ['keydown', 'keyup', 'keypress']) {
  window.addEventListener(type, (e) => {
    const t = e.composedPath && e.composedPath()[0];
    if (!t || t.tagName !== 'INPUT') return;
    // (the client's fields: in its own layer, or marked data-tk-input in the game's page)
    if (!t.hasAttribute('data-tk-input') && (!host || !host.shadowRoot || t.getRootNode() !== host.shadowRoot)) return;
    // our own text field: the game must not see these keys (the text still goes into the field)
    e.stopImmediatePropagation();
    if (type === 'keydown' && e.key === 'Enter' && t._onEnter) { e.preventDefault(); t._onEnter(); }
    if (type === 'keydown' && e.key === 'Escape' && t._onEscape) { e.preventDefault(); t._onEscape(); }
    if (type === 'keydown' && t._onKey) t._onKey(e); // (e.g. arrow keys through suggestions)
  }, true);
}

const blKeysDown = new Set(); // arrows the battle list took (their keyup is the list's too)
window.addEventListener('keydown', (e) => {
  if (!/^Arrow(Up|Down|Left|Right)$/.test(e.key)) return;
  let took = false;
  try { took = blArrowKey(e); } catch (err) { hud.warn('battle list keys', err); }
  if (!took) return;
  blKeysDown.add(e.code);
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
window.addEventListener('keyup', (e) => {
  if (!blKeysDown.delete(e.code)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && editLayer) {
    e.preventDefault();
    e.stopImmediatePropagation();
    closeEditor();
    return;
  }
  // Esc closes the F8 menu (0.2.14, his wish). What is open inside it closes first (its own Esc handlers, added later:
  // the preset list, the share / delete box, the feedback picture's big view; text fields with their own Esc are taken
  // before this). In fullscreen the keyboard lock is held while the menu is open (mmSearchTick), held on to the keyup.
  if (e.key !== 'Escape' || e.repeat || !panel || keyWait || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  if (presetUi.list || presetUi.mode === 'share' || presetUi.mode === 'delete' || hud._fbPrevKey) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  escHold();
  closeMenu();
}, true);

let resizeTimer = null;
window.addEventListener('resize', () => {
  remCache = 0;
  viewCache = null;
  applyCss(); // HTML parts follow by themselves (CSS calc); this re-reads the size
  requestAnimationFrame(trimHtml);
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (settings.custom) hud.requestRebuild(); trimHtml(); }, 150); // radar etc.
});


window.addEventListener('DOMContentLoaded', () => {
  setTimeout(copyTick, 1000);
  setTimeout(tabFitTick, 1000);
  setTimeout(controlsTick, 1000);
  setTimeout(friendsTick, 1000);
  watchList();
  applyCss();
  lockGameToggle();
  // Re-attach our stylesheet if the page ever drops it.
  new MutationObserver(() => { if (styleEl && !styleEl.isConnected) applyCss(); })
    .observe(document.head, { childList: true });
  let lockTimer = null;
  new MutationObserver(() => {
    if (!settings.custom || lockTimer) return;
    lockTimer = setTimeout(() => { lockTimer = null; lockGameToggle(); adoptHtmlPins(); trimHtml(); }, 300);
  }).observe(document.body, { childList: true, subtree: true });
});

// Exposed for testing in DevTools: __tkHudDebug.openMenu() etc.
window.__tkHudDebug = { openMenu, openEditor, closeEditor, settings, hud, radarToScreen, screenToRadar, applyCss };

/*
 * Disconnected players in Tab (0.2.17, his wish; patch tabAway, setting tabAway). In the battle the server sends one
 * "removed" for a disconnect (F5, window closed) and a real leave; only the battle list (BattlesSelect, asked in the
 * battle as the pause menu's Invite friends does) still has a disconnected player in the battle, until the game kicks
 * him ~90 s after (measured 2026-11-29: out of the list at +91 s; a real leave: out at once). So: a player going offline
 * is checked against the list (asked once if it isn't there, again every 3 s while it's missing); still in this battle =
 * away: his Tab row stays (window.__tkHud.tabAway), greyed out, with the time left; back online, out of the list (kick,
 * leave) or 95 s gone by: gone from Tab. Not decided within 6 s (no list): not shown.
 * (0.2.19, his find: a real leaver got the timer for a moment: the list update that drops him comes a little after the
 * battle's "left". So the row is greyed at once without a timer; the timer after awayGrace (learnt) of still being listed;
 * dropped from the list meanwhile: hidden at once, no timer. A first try kept the row normal meanwhile: it flashed.)
 */
const AWAY_KICK_S = 90;
/*
 * How long a player is checked before his timer shows (0.2.19, his wish: "as fast as the server allows"). A disconnect
 * sends nothing (he just stays in the list); only a real leave sends the list update that drops him. So the wait is as
 * long as the server takes for that update: learnt from the real leaves seen (the longest of the last 10, a third more
 * plus 0.15 s, 0.3 .. 2 s), kept for the next starts (localStorage tk-awaygrace); 1 s until one is seen.
 */
const awayGrace = (() => {
  let seen = [];
  try { const v = JSON.parse(localStorage.getItem('tk-awaygrace') || '[]'); if (Array.isArray(v)) seen = v.filter((x) => Number.isFinite(x)).slice(-10); } catch (e) { seen = []; }
  return {
    ms: () => (seen.length ? Math.max(300, Math.min(2000, Math.round(Math.max(...seen) * 1.33 + 150))) : 1000),
    learn(ms) {
      if (!(ms >= 0 && ms < 5000)) return;
      seen = [...seen, ms].slice(-10);
      try { localStorage.setItem('tk-awaygrace', JSON.stringify(seen)); } catch (e) { /* this start only */ }
    },
  };
})();
const tabAway = { map: new Map(), prev: null, bid: null, askAt: 0 }; // map: hex id -> { name, at, raw, state 'check' | 'away' }
// (the game asks this the moment a player drops out (it redraws Tab at once), before the 0.5 s tick has seen it: a player
// still known as online here has just dropped out, so his check starts right now and the row is kept. Answered "no"
// until the tick, the row disappeared and came back, his find 0.2.19)
hud.tabAway = (id) => {
  const k = longHex(id);
  let a = tabAway.map.get(k);
  if (!a && settings.tabAway !== false && tabAway.prev && tabAway.prev.has(k)) {
    const p = tabAway.prev.get(k);
    a = { name: String(p.name || ''), at: Date.now(), raw: p.id, state: 'check' };
    tabAway.map.set(k, a);
    tabAway.prev.delete(k);
    // (greyed in the next frame, once the game has drawn Tab, not up to 0.1 s later)
    requestAnimationFrame(() => { try { tabAwayRows(); } catch (e) { /* the tick */ } });
  }
  return !!a && (a.state === 'away' || a.state === 'check');
};
function awayAsk(nav, store) {
  if (Date.now() - tabAway.askAt < 3000) return;
  try {
    if (nav.loaded(store) || document.querySelector(RESULTS_SEL)) return;
    if (!hud._bt || Date.now() - hud._bt.start < 3000) return; // (the server drops the list as a battle starts)
    if (hud._chatTabOk === false) return; // (the in-battle ask needs patch chatTabBattle, as askListInvite)
    tabAway.askAt = Date.now();
    if (hud._chatTabOk == null) {
      ipcRenderer.invoke('tk:patch-report').then((r) => {
        hud._chatTabOk = Array.isArray(r) && r.some((p) => p.id === 'chatTabBattle' && p.ok);
        if (hud._chatTabOk) { try { nav.request(store); } catch (e) { /* next time */ } }
      }).catch(() => { hud._chatTabOk = false; });
      return;
    }
    nav.request(store);
  } catch (e) { hud.warn('tab away: battle list', e); }
}
function awayTick() {
  const nav = window.__tkNav, store = lobbyStore();
  let s = null;
  if (settings.tabAway !== false) {
    try { s = nav && store && nav.inBattle && nav.inBattle(store) && nav.matchSnap ? nav.matchSnap(store) : null; } catch (e) { s = null; }
  }
  // (matchmaking: its battles are never in the battle list, so nothing to check and nothing asked; 0.2.18, his find)
  if (!s || !s.players || s.mm) { tabAway.prev = null; tabAway.map.clear(); return; }
  const bid = longHex(s.battle);
  if (bid !== tabAway.bid) { tabAway.bid = bid; tabAway.prev = null; tabAway.map.clear(); }
  const on = new Map(s.players.filter((p) => p.online !== false).map((p) => [longHex(p.id), p]));
  const now = Date.now();
  if (tabAway.prev) for (const [id, p] of tabAway.prev) if (!on.has(id)) {
    tabAway.map.set(id, { name: String(p.name || ''), at: now, raw: p.id, state: 'check' });
  }
  tabAway.prev = on;
  if (!tabAway.map.size) return;
  let listed = null; // (the loaded list's answer per player; null: no list)
  const loaded = (() => { try { return nav.loaded(store); } catch (e) { return false; } })();
  if (!loaded) awayAsk(nav, store);
  // (an away player kicked / gone: 'gone' for 5 s, his row hidden at once (tabAwayRows); Tab drops it with the game's next
  // update. Without it the row came back bright for a moment, 0.2.17, his find)
  // (also while still being checked: the row was kept meanwhile, so it's hidden at once too)
  const gone = (id, a, left = false) => {
    // (a real leave: how long the server took to drop him from the list, for the next waits; also when it came after the
    // timer already showed (the wait was too short: it grows). A kick (~90 s) isn't learnt: only under 5 s)
    if (left && (a.state === 'check' || a.state === 'away')) awayGrace.learn(now - a.at);
    a.state = 'gone'; a.goneAt = now;
  };
  for (const [id, a] of tabAway.map) {
    if (on.has(id)) { tabAway.map.delete(id); continue; } // (back)
    if (a.state === 'gone') { if (now - a.goneAt > 5000) tabAway.map.delete(id); continue; }
    const age = (now - a.at) / 1000;
    if (age > AWAY_KICK_S + 5) { gone(id, a); continue; }
    if (!loaded) { if (a.state === 'check' && age > 6) gone(id, a); continue; }
    try { listed = nav.battleOf(store, a.raw); } catch (e) { listed = null; }
    const here = !!listed && longHex(listed.battle) === bid;
    if (here) {
      if (a.state === 'check' && now - a.at >= awayGrace.ms()) a.state = 'away';
    } else gone(id, a, true); // (left, or kicked)
  }
}
// (every 0.5 s; every 0.1 s while a player is being checked, so the timer comes right when the grace is over)
setInterval(() => { try { awayTick(); } catch (e) { hud.warn('tab away', e); } }, 500);
setInterval(() => { try { if ([...tabAway.map.values()].some((a) => a.state === 'check')) { awayTick(); tabAwayRows(); } } catch (e) { /* the 0.5 s tick */ } }, 100);
/** Tab's rows of away players: greyed out, the time until the kick after the name (from the Tab watcher and the tick). */
function tabAwayRows() {
  const cells = document.querySelectorAll('td.BattleTabStatisticComponentStyle-nicknameCell');
  if (!cells.length) return;
  // (a player being checked: greyed at once, no timer yet; then the timer (still in the battle) or gone, his wish 0.2.19)
  const away = [...tabAway.map.values()];
  for (const td of cells) {
    const tr = td.parentElement;
    if (!tr) continue;
    const t = (td.textContent || '').replace(/\s*\d+:\d\d\s*$/, '').trim();
    const a = away.find((x) => x.name && (t === x.name || t.endsWith(` ${x.name}`) || t.endsWith(`]${x.name}`)));
    let tm = td.querySelector('[data-tk-awayt]');
    if (!a) { if (tr.hasAttribute('data-tk-away')) tr.removeAttribute('data-tk-away'); tr.removeAttribute('data-tk-awaygone'); if (tm) tm.remove(); continue; }
    if (!tr.hasAttribute('data-tk-away')) tr.setAttribute('data-tk-away', '');
    tr.toggleAttribute('data-tk-awaygone', a.state === 'gone');
    if (a.state === 'check') { if (tm) tm.remove(); continue; }
    const left = Math.max(0, Math.ceil(AWAY_KICK_S - (Date.now() - a.at) / 1000));
    const txt = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    if (!tm) {
      tm = document.createElement('span');
      tm.setAttribute('data-tk-awayt', '');
      // (a click on the timer isn't a click on the name: the game's player menu only from the name, his find 0.2.19)
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'contextmenu']) tm.addEventListener(t, (e) => e.stopPropagation());
      const host = [...td.querySelectorAll('*')].reverse().find((x) => x.children.length === 0 && (x.textContent || '').trim()) || td;
      (host.parentElement || td).append(tm);
    }
    if (tm.textContent !== txt) tm.textContent = txt;
  }
  if (!document.getElementById('tk-away-css')) {
    const st = document.createElement('style');
    st.id = 'tk-away-css';
    st.textContent = 'tr[data-tk-awaygone] { display: none !important; } tr[data-tk-away] > td { opacity: .45; } [data-tk-awayt] { cursor: default; margin-left: .5em; font-size: .85em; color: rgba(255,255,255,.85); font-variant-numeric: tabular-nums; }';
    document.head.append(st);
  }
}
setInterval(() => { try { tabAwayRows(); } catch (e) { hud.warn('tab away rows', e); } }, 250);



/*
 * The players' menu in the battle list (0.2.19, his wish): Copy name, Profile, Write publicly, Add to friends / Private
 * message, then the rest; the name with its rank stays on top. Only while the battle list is on screen (lobby or over a
 * battle) and not for a menu opened from the chat or the friends list over it; elsewhere the game's order. Sorted by CSS
 * order (the menu made a flex column) the moment it appears (watched in the page's changes), by the entries' English
 * texts. The menu: ContextMenuStyle-menu, the rank line -menuItemRank, the entries plain rows with a span.
 */
const MENU_ORDER = ['Copy name', 'Profile', 'Write publicly', 'Add to friends', 'Private message'];
let menuDownAt = null;
window.addEventListener('pointerdown', (e) => { menuDownAt = e.target; }, true);
function menuOrderFix() {
  const m = document.querySelector('.ContextMenuStyle-menu');
  if (!m) return;
  const items = [...m.children];
  const sig = items.map((x) => x.textContent).join('|');
  if (m._tkSig === sig) return;
  m._tkSig = sig;
  const list = document.querySelector(`.${PB}battlesContainer, .${PB}scrollBattlePick`);
  const t = menuDownAt;
  const fromList = !!list && list.getClientRects().length > 0
    && !(t && t.closest && t.closest('[class*="ChatComponentStyle"], [class*="FriendList"], [class*="FriendRequest"], [class*="InvitationWindows"]'));
  if (!fromList) {
    if (m.style.display === 'flex') { m.style.display = ''; m.style.flexDirection = ''; items.forEach((x) => { x.style.order = ''; }); }
    return;
  }
  m.style.display = 'flex';
  m.style.flexDirection = 'column';
  items.forEach((x, i) => {
    const k = MENU_ORDER.indexOf(x.textContent.trim());
    x.style.order = x.classList.contains('ContextMenuStyle-menuItemRank') ? '-1' : String(k >= 0 ? k : 10 + i);
  });
}
// (started once the page has its document: at the preload's start there is none yet, and observing it threw, which
// stopped everything after it in this file)
const menuWatchStart = () => {
  try { new MutationObserver(() => { try { menuOrderFix(); } catch (e) { /* the game's order then */ } }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) { hud.warn('menu order', e); }
};
if (document.documentElement) menuWatchStart(); else window.addEventListener('DOMContentLoaded', menuWatchStart, { once: true });

// (the darker background from the very start: the loading screen shows before anything else of the client runs)
try { darkBg(); } catch (e) { /* the 1 s tick sets it */ }
try { settingsOverlay(); } catch (e) { /* the 1 s tick sets it */ }
