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
  { id: 'searchKey', setting: 'searchKey', label: 'Search field', tip: 'Into the search / battle link field of the screen you’re on (main menu, battle list, match history, garage, augments, presets)', def: { code: 'KeyF', ctrl: true },
    off: () => false },
  { id: 'presetsKey', setting: 'presetsKey', label: 'Battle presets', tip: 'Opens / closes your battle presets (in the battle list, where its PRESETS button shows)', def: PRESETS_KEY,
    off: () => settings.battlePresetsOn === false },
  { id: 'hudWheelKey', setting: 'hudWheelKey', label: 'HUD wheel', tip: 'Tapped: the next HUD of your wheel. Held: a wheel to pick one with the mouse (add HUDs in F8 › Battle HUD, wheel icon in the preset list)', def: HUD_WHEEL_KEY,
    off: () => false },
  { id: 'hudHideKey', setting: 'hudHideKey', label: 'Hide / show HUD', tip: 'In a battle: every HUD part away, or back', def: HUD_HIDE_KEY,
    off: () => false },
  { id: 'friendsKey', setting: 'friendsKey', label: 'Friends list', tip: 'Main menu and battle list: opens your friends list', def: FRIENDS_KEY,
    off: () => false },
  { id: 'garageKey', setting: 'garageKey', label: 'Garage', tip: 'Main menu and battle list: opens the garage', def: GARAGE_KEY,
    off: () => false },
  { id: 'historyKey', setting: 'historyKey', label: 'Match history', tip: 'Main menu and battle list: opens / closes your match history', def: HISTORY_KEY,
    off: () => settings.matchHistory === false },
  { id: 'bookmarkKey', setting: 'bookmarkKey', label: 'Replay bookmark', tip: 'Mark this moment while recording a battle. In Manual mode, keep the replay to keep its bookmarks.', def: BOOKMARK_KEY,
    off: () => !recOn() },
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
// An older profile may already use Alt+B for another action.
if (sameShortcut(ownKey('bookmarkKey', BOOKMARK_KEY), BOOKMARK_KEY) && keyConflict('bookmarkKey', BOOKMARK_KEY)) settings.bookmarkKey = null;
let keyWait = null; // { id, cell } while a row waits for a key
function controlsTick() {
  if (keyWait && !keyWait.cell.isConnected) keyWait.done(); // (the settings are gone: the next key is no longer its)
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
      
      reset.addEventListener('click', (e) => {
        e.stopPropagation(); e.preventDefault();
        if (def.off()) return;
        const conflict = keyConflict(def.id, def.def);
        if (conflict) {
          waitForKey(def.id, cell);
          keyWait.pending = def.def;
          keyWait.warning = conflict.label + ' · press ' + keyText(def.def) + ' to move';
          setCellText(cell, keyWait.warning);
        } else setTweakKey(def.id, { ...def.def });
      });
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
  { title: 'Battle', ids: ['dropFlag', 'grenade', 'emotes', 'emoteMode', 'selfDestruct'] },
  { title: 'Camera', ids: ['cameraUp', 'cameraDown'] },
  { title: 'Interface', ids: ['statistics', 'garage', 'pause'] },
  { title: 'Tanki Tweaks', ids: TWEAK_KEYS.map((d) => d.id) },
];
// the game's order (after the overdrive & supplies block; the action enum's order): picked by the number of rows.
// Update #850 (2026-12-04): Drop Flag merged into Drop Grenade (F), emote selector (R) + emote send mode added.
const CONTROL_ORDERS = [
  ['turretLeft', 'turretRight', 'turretCenter', 'turnLeft', 'turnRight', 'forward', 'backward', 'shoot',
    'garage', 'selfDestruct', 'statistics', 'cameraUp', 'cameraDown', 'grenade', 'pause', 'emotes', 'emoteMode'],
  ['turretLeft', 'turretRight', 'turretCenter', 'turnLeft', 'turnRight', 'forward', 'backward', 'shoot',
    'garage', 'selfDestruct', 'statistics', 'cameraUp', 'cameraDown', 'dropFlag', 'grenade', 'pause'],
];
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
  const byIndex = CONTROL_ORDERS.find((o) => o.length === game.length);
  const idOf = (r, i) => {
    if (byIndex) return byIndex[i];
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
  const text = waiting ? keyWait.warning || '…' : keyText(k);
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
function sameShortcut(a, b) {
  return !!a && !!b && a.code === b.code && !!a.ctrl === !!b.ctrl && !!a.alt === !!b.alt && !!a.shift === !!b.shift;
}
function keyConflict(id, key) {
  return key && TWEAK_KEYS.find(d => d.id !== id && sameShortcut(d.get(), key));
}
/** A client key: set (the other client key with the same key loses it), told to main.js at once. */
function setTweakKey(id, key) {
  // (the same key on another client row: taken off there)
  if (key) {
    for (const d of TWEAK_KEYS) {
      if (d.id === id || !sameShortcut(d.get(), key)) continue;
      if (d.id === 'hudMenu') settings.menuKeys = [null, null, null]; else settings[d.setting] = null;
    }
  }
  if (id === 'hudMenu') settings.menuKeys = [key, null, null];
  else { const d = TWEAK_KEYS.find((x) => x.id === id); if (d) settings[d.setting] = key; }
  ipcRenderer.send('tk:menu-keys', settings.menuKeys);
  ipcRenderer.send('tk:spotify-binding', settings.spotifyKey || null);
  save();
  document.querySelectorAll('[data-tk-keyrow]').forEach(paintKeyRow);
  if (panel) { const kbd = panel.querySelector('h1 kbd'); if (kbd) kbd.textContent = menuKeyText(); }
}
function waitForKey(id, cell) {
  if (keyWait) keyWait.done();
  const onKey = (e) => {
    if (/^(Shift|Control|Alt|Meta)(Left|Right)$/.test(e.code)) return; // wait for the actual key
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code === 'Escape') done();
    else if (e.code === 'Backspace' || e.code === 'Delete') { done(); setTweakKey(id, null); }
    else if (!e.repeat) {
      const key = { code: e.code, ...(e.ctrlKey && { ctrl: true }), ...(e.altKey && { alt: true }), ...(e.shiftKey && { shift: true }) };
      const clash = keyConflict(id, key);
      if (clash && !sameShortcut(keyWait.pending, key)) {
        keyWait.pending = key;
        keyWait.warning = clash.label + ' · press again to move';
        setCellText(cell, keyWait.warning);
        return;
      }
      done(); setTweakKey(id, key);
    }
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
  setTimeout(() => { if (keyWait && keyWait.done === done) window.addEventListener('mousedown', away, true); }, 0);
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
  // (the patches; the game names the client looks for are an entry of their own (main.js, names: true))
  const patches = patchReport.filter((p) => !p.names);
  const names = patchReport.find((p) => p.names);
  const failed = patches.filter((p) => !p.ok);
  const nameLine = names && !names.ok
    ? h('div', { class: 'status warn' }, `A game update renamed parts the client looks for (${(names.parts || []).join(', ')}): those may not work. hud-log.txt lists them.`)
    : null;
  const main = !failed.length
    ? h('div', { class: 'status' }, `All patches active (${patches.length}/${patches.length})`)
    : h('div', { class: 'status warn' }, 'A game update changed some code. Not working right now: ' + failed.map((p) => p.label).join(', '));
  return nameLine ? h('div', {}, main, nameLine) : main;
}

