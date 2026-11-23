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
 * rank, hash, twofa }, tk:acc-get key -> { hash, twofa }, tk:acc-remove key.
 */

const { app, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');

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
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (Array.isArray(raw)) list = raw.map((a) => ({ key: a.key, name: a.name, clan: a.clan || '', rank: a.rank || null, saved: a.saved || 0, hash: dec(a.hash), twofa: dec(a.twofa) }));
  } catch { /* none yet */ }
  return list;
}
function store() {
  const out = list.map((a) => ({ key: a.key, name: a.name, clan: a.clan, rank: a.rank, saved: a.saved, hash: enc(a.hash), twofa: enc(a.twofa) }));
  try {
    const tmp = file() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(out));
    fs.renameSync(tmp, file());
  } catch (err) { log('accounts: could not save:', err && err.message); }
}

/** fromGame(event): the request came from the game's own page (main.js); nobody else gets an answer. */
function register(ipcMain, logger, fromGame = () => false) {
  if (logger) log = logger;
  let warned = false;
  ipcMain.handle('tk:acc-list', (e) => (fromGame(e) ? load().map((a) => ({ key: a.key, name: a.name, clan: a.clan, rank: a.rank, saved: !!a.hash })) : []));
  ipcMain.handle('tk:acc-save', (e, a) => {
    if (!fromGame(e)) return false;
    if (!a || typeof a.key !== 'string' || typeof a.name !== 'string' || typeof a.hash !== 'string' || !a.hash) return false;
    if (!canEncrypt()) { if (!warned) { warned = true; log('accounts: Windows encryption unavailable, logins are not saved'); } return false; }
    load();
    // a pass belongs to one account: the one the game is logged in with right now (the page only saves
    // then). Another saved account with the same pass got it by the switching race of 0.1.128-0.1.132:
    // its pass is cleared (it needs "Add account" once more).
    let fixed = false;
    for (const x of list) {
      if (x.key !== a.key && x.hash && x.hash === a.hash) { log(`accounts: ${x.name} had ${a.name}'s login pass: cleared, log in again with Add account`); x.hash = null; x.twofa = null; fixed = true; }
    }
    const cur = list.find((x) => x.key === a.key);
    const next = { key: a.key, name: a.name.slice(0, 64), clan: typeof a.clan === 'string' ? a.clan.slice(0, 16) : '', rank: a.rank || null,
      hash: a.hash, twofa: typeof a.twofa === 'string' && a.twofa ? a.twofa : (cur && cur.twofa) || null, saved: Date.now() };
    if (!fixed && cur && cur.hash === next.hash && cur.twofa === next.twofa && cur.name === next.name && cur.clan === next.clan && cur.rank === next.rank) return true;
    if (cur) Object.assign(cur, next); else list.push(next);
    store();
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
    if (list.length !== n) store();
    return true;
  });
}

module.exports = { register };
