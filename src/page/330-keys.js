/*
 * Friends list key (0.2.9, his wish; setting friendsKey, default F; Controls › Tanki Tweaks): opens the friends list as the
 * lobby footer's friends button does (patch friendsKey: window.__tkFriends()), on the main menu and on the battle list
 * (patch viewListL moved the battle preview's "View list" from F to L). Never in a battle (F = the game's grenade / drop flag), while typing,
 * with a client window open or a game window over the screen.
 */
/** Follow focus through the HUD and player panels, where activeElement is just the host. */
function shortcutFocus() {
  let a = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a;
}
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229 || keyWait || !wheelKeyIs(e, ownKey('bookmarkKey', BOOKMARK_KEY))) return;
  const c = bookmarkRound();
  if (!c || hud._blOn || escWindow()) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!e.repeat) recBookmark(c).catch(err => hud.warn('replay bookmark', err));
}, true);
function friendsKeyScreen() {
  // (in a battle only over its battle list (pause menu): the battle is paused there, F isn't the flag drop; 0.2.14)
  if (typeof window.__tkFriends !== 'function' || (accInBattle() && !hud._blOn)) return false;
  if (lobbyMenu || hud._histOpen || hud._accOpen || document.querySelector('[data-tk-presets]')) return false;
  const shown = (el) => el && el.getClientRects().length && coverAt(el, el.getBoundingClientRect()) === 'free';
  return !!(shown(document.querySelector(`.${MS}playButtonContainer`)) || shown(document.querySelector(`.${PB}battlesContainer`))
    || shown(document.querySelector(`.${PB}scrollBattlePick`)));
}
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  const k = ownKey('friendsKey', FRIENDS_KEY);
  if (keyWait || panel || editLayer || !wheelKeyIs(e, k) || e.repeat) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  let ok = false;
  try { ok = friendsKeyScreen(); } catch (err) { ok = false; }
  if (!ok) return;
  e.preventDefault(); e.stopImmediatePropagation();
  battleListCopy();
  try { window.__tkFriends(); } catch (err) { hud.warn('friends key', err); }
}, true);

/*
 * Garage key (0.2.25, his wish; setting garageKey, default G; Controls › Tanki Tweaks): on the battle list (the strip's
 * garage button) and on the main menu (no label there, his wish): openGarage. Same conditions as the friends key; not in a battle's battle list.
 */
function garageKeyScreen() { return garageReady() && lobbyKeyFree(); }
/** The main menu or the battle list is in front, no client window open. */
function lobbyKeyFree() {
  if (lobbyMenu || hud._histOpen || hud._accOpen || document.querySelector('[data-tk-presets]')) return false;
  return [`.${MS}playButtonContainer`, `.${PB}battlesContainer`, `.${PB}scrollBattlePick`].some((q) => {
    const el = document.querySelector(q);
    return !!el && el.getClientRects().length > 0 && coverAt(el, el.getBoundingClientRect()) === 'free';
  });
}
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (keyWait || panel || editLayer || !wheelKeyIs(e, ownKey('garageKey', GARAGE_KEY)) || e.repeat) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  let ok = false;
  try { ok = garageKeyScreen(); } catch (err) { ok = false; }
  if (!ok) return;
  e.preventDefault(); e.stopImmediatePropagation();
  openGarage();
}, true);
/* Match history key (0.2.25, his wish; setting historyKey, default M): opens it where G opens the garage, closes it again. */
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (keyWait || panel || editLayer || !wheelKeyIs(e, ownKey('historyKey', HISTORY_KEY)) || e.repeat) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || /^(TEXTAREA|SELECT)$/.test(a.tagName) || (a.tagName === 'INPUT' && a.type !== 'checkbox'))) return;
  let ok = false;
  try { ok = hud._histOpen ? !tkAskOpen() : histReady() && !accInBattle() && lobbyKeyFree(); } catch (err) { ok = false; }
  if (!ok) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (hud._histOpen) closeHistory(); else openHistory();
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
  if (e.isComposing || e.keyCode === 229) return;
  if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || keyWait || panel || editLayer) return;
  const kind = Object.keys(PAUSE_KEYS).find((k) => PAUSE_KEYS[k].code === e.code);
  if (!kind || typeof window.__tkPauseRun !== 'function' || !accInBattle() || hud._blOn) return;
  if (kind === 'list' && !hud.battleListEnabled()) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  const menu = [...document.querySelectorAll('[class*="BattlePauseMenuComponentStyle-"]')].find((x) => x.getClientRects().length && x.getBoundingClientRect().width > 0);
  if (!menu || !freeAt(menu, menu.getBoundingClientRect())) return;
  const item = kind === 'invite' ? window.__tkPauseInvite : window.__tkPauseList;
  if (!item) return;
  e.preventDefault(); e.stopImmediatePropagation();
  try { window.__tkPauseRun(item); } catch (err) { hud.warn('pause menu key', err); }
}, true);

/*
 * I on the battle list (0.2.25, his find: "sometimes the hotkey doesn't work"): the game's I (the preview's Invite friends,
 * its key service on the document) is left to the game; when the screen hasn't changed a moment later, the client clicks
 * Invite friends itself, under the same conditions as Copy link (nothing over it, no text field, no client window). Logged,
 * with what had the focus, to find out why the game missed it.
 */
function inviteTarget() {
  const t = copyLinkTarget();
  const el = t && t.row.lastElementChild;
  return el && el !== t.el && el.getClientRects().length ? { row: t.row, el } : null;
}
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.code !== 'KeyI' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || keyWait || panel || editLayer) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  let t = null, store = null, before = '';
  try {
    t = inviteTarget();
    if (!t || !copyLinkUsable(t)) return;
    store = hud._blOn && hud._blStore ? hud._blStore : lobbyStore();
    before = gameScreen(store);
  } catch (err) { return; }
  if (before !== 'Lobby.Battles.List') return;
  battleListCopy();
  // A fast Back can put us on the list again before the fallback runs.
  // Only retry this press on the original button, with no newer input.
  const input = screenWatch.input;
  const focus = a ? `${a.tagName}${a.className && typeof a.className === 'string' ? '.' + a.className.split(' ')[0] : ''}` : 'none';
  setTimeout(() => {
    try {
      if (screenWatch.input !== input || gameScreen(store) !== before) return;
      const t2 = inviteTarget();
      if (t2?.el !== t.el || !copyLinkUsable(t2)) return;
      ipcRenderer.send('tk:log', `battle list: the game didn't take I (focus: ${focus}); Invite friends opened by the client`);
      t2.el.click();
    } catch (err) { hud.warn('invite key', err); }
  }, 150);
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
  if (e.isComposing || e.keyCode === 229) return;
  const k = ownKey('copyLinkKey', COPY_LINK_KEY);
  if (keyWait || !wheelKeyIs(e, k) || e.repeat) return;
  const a = shortcutFocus();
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
/** A client window that closes on Esc is open: in fullscreen the Esc is its (0.3.0: only F8 was; with the others open Esc left fullscreen instead). */
function escWindow() {
  return !!(lobbyMenu || panel || editLayer || wheelSt.el || hud._histOpen || hud._accOpen || hud._presetOpen || tkAskOpen()
    || document.querySelector('[data-tk-worldclock]:not([data-closing])'));
}
function mmSearchTick() {
  const btn = document.querySelector('.MatchmakingWaitComponentStyle-cancelButton');
  const shows = !!btn && btn.getClientRects().length > 0 && getComputedStyle(btn).visibility !== 'hidden';
  const play = shows && document.querySelector(`.${MS}playButtonContainer`);
  const on = !!(shows && play && settings.escCancel !== false && coverAt(play, play.getBoundingClientRect()) === 'free');
  if (on !== !!hud._mmOn) { hud._mmOn = on; ipcRenderer.send('tk:mm-search', on); }
  // (the lock also while news / chat / friends / clan is open: Esc closes them, escCloseTarget)
  let closable = false;
  try { closable = !!hud._escHold || escWindow() || !!escCloseTarget() || blEscOk(); } catch (e) { closable = !!hud._escHold; }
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
  if (panel || editLayer || hud._histOpen || hud._accOpen || document.querySelector('[data-tk-presets]')) return null;
  // Let the game close a missing-battle alert before backing out of History.
  if (document.querySelector('[data-tk-invhistory]') && document.querySelector('#modal-root')?.innerText.trim()) return null;
  // Friends replaces the list in the router, so _blOn is already false here. Use the same back step as in the lobby.
  if (accInBattle() && !hud._blOn) {
    if (hud._blClan && /^Lobby\.Clans\./.test(gameScreen(lobbyStore()))) {
      return document.querySelector('#modal-root')?.innerText.trim() ? null : 'battleClan';
    }
    return document.getElementById('tk-battlelistcopy') && /^Lobby\.Friends\./.test(gameScreen(lobbyStore())) ? 'screen' : null;
  }
  const vis = (el) => !!el && el.getClientRects().length > 0;
  if (vis(document.querySelector('[class*="NewsComponentStyle-"]'))) return 'news';
  if (vis(document.querySelector('.ChatComponentStyle-closeArea'))) return 'chat';
  if (/^Lobby\.(Friends|Clans|SelfClans)\./.test(gameScreen(lobbyStore()))) return 'screen';
  return null;
}
function backFromPanel(store, nav, destination = nav.back(), pick) {
  pick ??= document.getElementById('tk-battlelistcopy')?.shadowRoot?.firstElementChild?._tkSelection;
  store.cas(destination);
  if (!pick || pick.store !== store) return;
  // Only restore on the same list. Never navigate, join or replace a new selection.
  const input = screenWatch.input, until = performance.now() + 2000;
  const restore = () => {
    try {
      if (screenWatch.input !== input || lobbyStore() !== store || !accInBattle() || gameScreen(store) !== 'Lobby.Battles.List') return;
      if (!nav.loaded(store)) {
        if (performance.now() < until) setTimeout(restore, 100);
        return;
      }
      if (!nav.hasBattle(store, pick.id) || nav.selected(store, pick.id)) return;
      const battles = nav.allBattles(store);
      if (!battles || battles.some(b => nav.selected(store, b.battle))) return;
      store.cas(nav.select(pick.id));
      blRevealSelected();
    } catch (e) { hud.warn('battle list selection', e); }
  };
  setTimeout(restore, 0);
}
function escClose(kind) {
  if (kind === 'battleClan') return hud.backFromBattleClan(lobbyStore());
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
    try { backFromPanel(store, nav); return true; } catch (e) { return false; }
  }
  return false;
}
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key !== 'Escape' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const a = shortcutFocus();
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
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key !== 'Escape' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const a = shortcutFocus();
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
document.addEventListener('fullscreenchange', () => { try { mmEscLock(!!hud._mmOn || !!hud._escHold || escWindow() || !!escCloseTarget() || blEscOk()); } catch (e) { /* next change */ } });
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
    if (lobbyMenu) { lobbyMenu._close(); return; }
    // (typing in one of the client's fields: its own Esc. The Spotify panel doesn't close on Esc: open, it made this Esc do nothing, 0.3.0)
    const a = shortcutFocus();
    if (a && a._onEscape && a.hasAttribute('data-tk-input')) { a._onEscape(); return; }
    if (escWindow()) {
      // (handed on as a key press: the client's windows close on Esc themselves)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      return;
    }
    const btn = document.querySelector('.MatchmakingWaitComponentStyle-cancelButton');
    if (btn) btn.click();
    mmSearchTick();
  } catch (e) { hud.warn('Esc ends the search', e); }
});
/** One of the client's own windows open: the number keys stay theirs / the game's. */
const numKeyBusy = () => !!(lobbyMenu || panel || editLayer || hud._presetOpen || hud._accOpen || wheelSt.el || document.querySelector('[data-tk-hist], [data-tk-worldclock]:not([data-closing]), [data-tk-spotify]'));
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  if (!m || e.repeat || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || keyWait) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  if (numKeyBusy()) return;
  const t = numKeyTargets();
  const hit = t && t.find((x) => x.n === +m[1]);
  if (!hit) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (hit.run) hit.run(); else hit.el.click();
}, true);

/*
 * Ctrl+F: into the client's search field on screen (its text selected: typing replaces it). The first one that
 * shows and isn't under a window of the game: the presets panel's search, augments, garage items, the battle list's
 * link field, the main menu's. Not while typing in one of the game's own fields (chat ...).
 */
// (0.2.15: also the game's own friends list search: its shared search component inside the friends screen,
// FriendListComponentStyle-containerFriends > ... > SearchInputComponentStyle-searchInput > input; seen in his DOM)
const SEARCH_FIELDS = ['[data-tk-hist]:not([data-closing]) .tkh-search input', '[data-tk-setsearch] input', '.tkp-search input', '[data-tk-gp] .gp-search input', '[data-tk-asearch] input', '[data-tk-gsearch] input', '[data-tk-linkbox] input', '[data-tk-menulink] input',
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
  if (e.isComposing || e.keyCode === 229) return;
  // (the key from the game's Controls settings, Tanki Tweaks: default Ctrl+F)
  const k = ownKey('searchKey', { code: 'KeyF', ctrl: true });
  if (!k || keyWait || e.code !== k.code || e.ctrlKey !== !!k.ctrl || e.altKey !== !!k.alt || e.shiftKey !== !!k.shift || e.metaKey) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || a.tagName === 'SELECT')) return;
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
  if (e.isComposing || e.keyCode === 229) return;
  const k = ownKey('presetsKey', PRESETS_KEY);
  if (!k || keyWait || e.repeat || e.code !== k.code || e.ctrlKey !== !!k.ctrl || e.altKey !== !!k.alt || e.shiftKey !== !!k.shift || e.metaKey) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  const btn = document.querySelector('[data-tk-presetbtn]');
  if (!btn || settings.battlePresetsOn === false) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (hud._presetOpen) closePresets(); else openPresets(btn);
}, true);
