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

