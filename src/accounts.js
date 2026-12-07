'use strict';

/**
 * Account switcher (main process). The game remembers a login ("remember me") as a hash in its page's
 * localStorage ("entrance_hash_key"), and a device it trusts for 2FA as "two_fa_hash_key"; at start it
 * logs in with them. The page sends both here for the account you're logged in with, and gets them back
 * for the one you switch to (it writes them into localStorage and reloads). Kept in userData
 * accounts.json, each hash encrypted with Electron's safeStorage (Windows' own encryption; never
 * written unencrypted). No passwords, no 2FA codes: those are only ever typed into the game's own
 * login screen. Only the game's own page gets answers (fromGame, from main.js).
 *
 * IPC: tk:acc-list -> [{ key, name, clan, rank, saved }] (no hashes), tk:acc-save { key, name, clan,
 * rank, hash, twofa }, tk:acc-get key -> { hash, twofa }, tk:acc-remove key, tk:acc-main key (star / unstar the main account).
 */

const { app, safeStorage } = require('electron');
const path = require('path');
const disk = require('./disk');

const file = () => path.join(app.getPath('userData'), 'accounts.json');
let list = null; // [{ key, name, clan, rank, hash, twofa, saved }] (hashes in plain text only in memory)
let log = () => {};

// A pass is only ever written encrypted: without Windows' encryption it isn't saved at all (the
// account then needs "Add account" again after a restart). (Unencrypted ones of older versions, { p },
// are still read once and written back encrypted.)
const canEncrypt = () => { try { return safeStorage.isEncryptionAvailable(); } catch { return false; } };
const enc = (s) => (s && canEncrypt() ? { e: safeStorage.encryptString(s).toString('base64') } : null);
const dec = (v) => {
  if (!v) return null;
  try { return v.e ? safeStorage.decryptString(Buffer.from(v.e, 'base64')) : v.p || null; } catch { return null; }
};

function load() {
  if (list) return list;
  list = [];
  try {
    const raw = disk.read(file(), Array.isArray);
    if (raw) list = raw.filter((a) => a && typeof a === 'object').map((a) => ({ key: a.key, name: a.name, clan: a.clan || '', rank: a.rank || null, score: typeof a.score === 'number' ? a.score : null, saved: a.saved || 0, used: a.used || 0, main: !!a.main, ...(Number.isInteger(a.order) ? { order: a.order } : {}), hash: dec(a.hash), twofa: dec(a.twofa) }));
  } catch (err) { log('accounts: not read to the end:', err && err.message); }
  return list;
}
function store() {
  const out = list.map((a) => ({ key: a.key, name: a.name, clan: a.clan, rank: a.rank, ...(typeof a.score === 'number' ? { score: a.score } : {}), saved: a.saved, used: a.used || 0, ...(a.main ? { main: true } : {}), ...(Number.isInteger(a.order) ? { order: a.order } : {}), hash: enc(a.hash), twofa: enc(a.twofa) }));
  try { disk.write(file(), JSON.stringify(out)); } catch (err) { log('accounts: could not save:', err && err.message); }
}

/*
 * Which window runs which account right now (webContents id -> account key): learnt from each window's own
 * saves (the page saves whoever is logged in there). With it the list says "open in another window", and
 * such an account is neither switched to nor opened a second time (the server would throw one out).
 */
const live = new Map();
const liveElsewhere = (sender, key) => [...live.entries()].some(([id, k]) => k === key && id !== sender.id);
const liveWindowOf = (key) => [...live.entries()].find(([, k]) => k === key);
/*
 * "Last used" (the switcher's list): stamped when a window starts running an account (a switch, a new window, a
 * login) and when it stops (switched away, its window closed). Older entries without it fall back to `saved`.
 */
function touch(key) {
  const a = key && load().find((x) => x.key === key);
  if (!a) return false;
  a.used = Date.now();
  return true;
}

/**
 * fromGame(event): the request came from the game's own page (main.js); nobody else gets an answer.
 * openWindow(account, focusId): main.js opens an account in a window of its own (or brings the window with
 * that webContents id to the front).
 */
function register(ipcMain, logger, fromGame = () => false, openWindow = null, partOf = () => 'default') {
  if (logger) log = logger;
  // (the login vault: the page asks for its storage's logins before the game starts, and sends them on every change)
  ipcMain.on('tk:vault-get', (e) => {
    if (!fromGame(e) || !canEncrypt()) { e.returnValue = { on: false }; return; }
    e.returnValue = { on: true, keys: vaultClean(vaultLoad()[partOf(e.sender)]) };
  });
  ipcMain.on('tk:vault-set', (e, keys) => {
    if (!fromGame(e) || !canEncrypt()) { e.returnValue = false; return; }
    const p = partOf(e.sender);
    const next = vaultClean(keys);
    const was = JSON.stringify(vaultLoad()[p] || {});
    if (was !== JSON.stringify(next)) {
      if (Object.keys(next).length) vault[p] = next; else delete vault[p];
      vaultStore();
    }
    e.returnValue = true;
  });
  let warned = false;
  const track = (sender) => {
    if (live.has(sender.id) || sender.__tkAccTracked) return;
    sender.__tkAccTracked = true;
    sender.once('destroyed', () => {
      const k = live.get(sender.id);
      live.delete(sender.id);
      if (touch(k) && canEncrypt()) store();
    });
  };
  // (how many accounts have a saved login: the game's Log out asks first with more than one, 0.2.15)
  // (is this account saved with a login, by its key or its name (any case)? Log out / Remember me ask by it, 0.2.15)
  ipcMain.on('tk:acc-known', (e, q) => {
    if (!fromGame(e) || !q || typeof q !== 'object') { e.returnValue = false; return; }
    const name = typeof q.name === 'string' ? q.name.trim().toLowerCase() : '';
    e.returnValue = load().some((a) => a.hash && ((typeof q.key === 'string' && a.key === q.key) || (name && String(a.name).toLowerCase() === name)));
  });
  ipcMain.handle('tk:acc-list', (e) => (fromGame(e) ? load().map((a) => ({ key: a.key, name: a.name, clan: a.clan, rank: a.rank, score: a.score, saved: !!a.hash,
    used: a.used || a.saved || 0, elsewhere: liveElsewhere(e.sender, a.key), main: !!a.main, order: Number.isInteger(a.order) ? a.order : null })) : []));
  // (the main account, 0.2.14, his wish: one starred account; other accounts' profiles can import its settings.
  // The same one again = none)
  ipcMain.handle('tk:acc-main', (e, key) => {
    if (!fromGame(e) || typeof key !== 'string') return false;
    load();
    const a = list.find((x) => x.key === key);
    if (!a) return false;
    const on = !a.main;
    for (const x of list) x.main = false;
    a.main = on;
    if (canEncrypt()) store();
    log(`accounts: main account ${on ? a.name : 'none'}`);
    return true;
  });
  ipcMain.handle('tk:acc-save', (e, a) => {
    if (!fromGame(e)) return false;
    if (!a || typeof a.key !== 'string' || typeof a.name !== 'string' || typeof a.hash !== 'string' || !a.hash) return false;
    track(e.sender);
    // (this window ran another account until now: that one was last used just now; this one starts being used)
    const was = live.get(e.sender.id);
    live.set(e.sender.id, a.key);
    if (!canEncrypt()) { if (!warned) { warned = true; log('accounts: Windows encryption unavailable, logins are not saved'); } return false; }
    load();
    let used = false;
    if (was && was !== a.key) used = touch(was);
    if (was !== a.key) used = touch(a.key) || used;
    // a pass belongs to one account: the one the game is logged in with right now (the page only saves
    // then). Another saved account with the same pass got it by the switching race of 0.1.128-0.1.132:
    // its pass is cleared (it needs "Add account" once more).
    let fixed = false;
    for (const x of list) {
      if (x.key !== a.key && x.hash && x.hash === a.hash) { log(`accounts: ${x.name} had ${a.name}'s login pass: cleared, log in again with Add account`); x.hash = null; x.twofa = null; fixed = true; }
    }
    const cur = list.find((x) => x.key === a.key);
    // (the first account ever saved is the main account, 0.2.14, his wish; the star can be moved or taken off)
    const first = !cur && !list.length;
    // (score: the experience points, for the switcher's order (0.2.18); none sent: the one known stays)
    const score = typeof a.score === 'number' && Number.isFinite(a.score) && a.score >= 0 ? Math.round(a.score) : (cur ? cur.score : null);
    const next = { key: a.key, name: a.name.slice(0, 64), clan: typeof a.clan === 'string' ? a.clan.slice(0, 16) : '', rank: a.rank || null, score,
      hash: a.hash, twofa: typeof a.twofa === 'string' && a.twofa ? a.twofa : (cur && cur.twofa) || null, saved: Date.now() };
    if (!cur) next.used = Date.now();
    if (first) next.main = true;
    if (!fixed && !used && cur && cur.hash === next.hash && cur.twofa === next.twofa && cur.name === next.name && cur.clan === next.clan && cur.rank === next.rank && cur.score === next.score) return true;
    if (cur) Object.assign(cur, next); else list.push(next);
    store();
    return true;
  });
  // (the switcher's own order, his wish (0.2.19): the accounts dragged by their grip, in the order shown; an account
  // without a place (added later) goes after them, by experience points)
  ipcMain.handle('tk:acc-order', (e, keys) => {
    // (null: back to the order by experience points, every place forgotten)
    if (fromGame(e) && keys === null) { load(); for (const a of list) delete a.order; if (canEncrypt()) store(); return true; }
    if (!fromGame(e) || !Array.isArray(keys)) return false;
    load();
    keys.filter((k) => typeof k === 'string').forEach((k, i) => { const a = list.find((x) => x.key === k); if (a) a.order = i; });
    if (canEncrypt()) store();
    return true;
  });
  ipcMain.handle('tk:acc-get', (e, key) => {
    if (!fromGame(e)) return null;
    const a = load().find((x) => x.key === key);
    return a && a.hash ? { hash: a.hash, twofa: a.twofa || null, name: a.name } : null;
  });
  ipcMain.handle('tk:acc-remove', (e, key) => {
    if (!fromGame(e)) return false;
    load();
    const n = list.length;
    list = list.filter((x) => x.key !== key);
    if (list.length === n) return true;
    if (canEncrypt()) { store(); return true; }
    // (without Windows' encryption store() would write everyone's login as none: only this one out of the file)
    try { const raw = disk.read(file(), Array.isArray); if (raw) disk.write(file(), JSON.stringify(raw.filter((x) => x && x.key !== key))); } catch (err) { log('accounts: could not save:', err && err.message); }
    return true;
  });
  // an account in a window of its own: not the asking window's own one; already open somewhere: that window
  // to the front. -> 'opened' | 'focused' | an error text
  ipcMain.handle('tk:acc-open', (e, key, prefs) => {
    if (!fromGame(e) || typeof key !== 'string' || !openWindow) return 'not available';
    if (live.get(e.sender.id) === key) return 'that is this window';
    const w = liveWindowOf(key);
    if (w) { openWindow(null, w[0]); return 'focused'; }
    const a = load().find((x) => x.key === key);
    if (!a || !a.hash) return 'not saved';
    if (touch(a.key) && canEncrypt()) store(); // (never written without encryption: the passes would be lost)
    // (counted as that window's account right away, before its page has even logged in; the opening window's
    // game settings go along: main.js makes the account's profile from them the first time)
    const wc = openWindow({ key: a.key, name: a.name, hash: a.hash, twofa: a.twofa || null, prefs }, null, e.sender);
    if (wc) { track(wc); live.set(wc.id, a.key); }
    log(`accounts: opened ${a.name} in a new window`);
    return 'opened';
  });
}

/*
 * The login vault (0.2.15, his wish: a copied data folder must not log anyone in). The game keeps its "remember me" pass
 * (and the 2FA device trust) in its localStorage, which lies on disk unencrypted. The page (preload.js) keeps those keys
 * out of the storage: they live in the page's memory and here, per storage (the main window's = "default", an account
 * window's = its partition), encrypted with Windows' own encryption for this Windows user (safeStorage / DPAPI): a copy
 * on another PC or another Windows user can't decrypt them. userData logins.json { v:1, parts: { <part>: { e } } }.
 * Without Windows' encryption: off (the game's storage as before).
 */
const VAULT_KEYS = new Set(['entrance_hash_key', 'name-userHash', 'single_entrance_hash_key', 'two_fa_hash_key']);
const vaultFile = () => path.join(app.getPath('userData'), 'logins.json');
let vault = null; // { <part>: { key: value } } (plain only in memory)
function vaultLoad() {
  if (vault) return vault;
  vault = {};
  try {
    const raw = disk.read(vaultFile(), (d) => !!d && typeof d === 'object');
    for (const [p, v] of Object.entries((raw && raw.parts) || {})) {
      const s = dec(v);
      const o = s ? JSON.parse(s) : null;
      if (o && typeof o === 'object') vault[p] = o;
    }
  } catch { /* none yet */ }
  return vault;
}
function vaultStore() {
  const parts = {};
  for (const [p, o] of Object.entries(vault)) if (o && Object.keys(o).length) parts[p] = enc(JSON.stringify(o));
  try { disk.write(vaultFile(), JSON.stringify({ v: 1, parts })); } catch (err) { log('logins: could not save:', err && err.message); }
}
/** A storage's logins as the page should see them (only the vault's keys, strings). */
function vaultClean(o) {
  const out = {};
  for (const [k, v] of Object.entries(o || {})) if (VAULT_KEYS.has(k) && typeof v === 'string' && v.length <= 4096) out[k] = v;
  return out;
}

/** The saved account with this login pass (main.js: which account a window starts with), or null. */
function keyOfHash(hash) {
  if (!hash) return null;
  const a = load().find((x) => x.hash && x.hash === hash);
  return a ? a.key : null;
}
function nameOf(key) {
  const a = load().find((x) => x.key === key);
  return a ? a.name : '';
}

/** The starred main account's key, or null. */
function mainKey() {
  const a = load().find((x) => x.main);
  return a ? a.key : null;
}

/** A saved account's key by its name (any case), or null. */
function keyOfName(name) {
  const n = String(name || '').trim().toLowerCase();
  const a = n ? load().find((x) => String(x.name).toLowerCase() === n) : null;
  return a ? a.key : null;
}
/** Every saved account's name (crash logs leave them out). */
const allNames = () => load().map((a) => a.name).filter(Boolean);

module.exports = { register, keyOfHash, nameOf, keyOfName, mainKey, allNames };
