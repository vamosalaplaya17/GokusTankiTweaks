/*
 * The main menu behind the settings (0.2.19, his wish: "all the buttons you would see in the background disappear"): the
 * game takes the main menu out of the page for its settings screen, so a copy of it (cloneNode of the main menu's screen,
 * its top bar left out: the settings have their own) is taken the moment you press on one of its items, and shown under
 * the settings, above the running hangar, blurred with it. The copy lives in a shadow root (#tk-menucopy): document-wide
 * lookups (the client's and the game's) never find it, and nothing in it can be clicked; the page's style rules are copied
 * into it so it looks the same.
 */
const menuCopy = { node: null, source: null, at: 0, kind: '', scroll: [], expire: null };
function forgetMenuCopy() {
  clearTimeout(menuCopy.expire);
  menuCopy.node = menuCopy.source = null;
  menuCopy.scroll = [];
}
// In a battle the router replaces the list inside canvasContainer. Take just that screen before Friends, Invite or Clan.
function battleListCopy() {
  if (settings.settingsOverlay === false) return;
  if (!hud._blOn) { menuCopyOnHome(); return; }
  try {
    const list = document.querySelector('.BattleComponentStyle-canvasContainer :is(.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick, [data-tk-lfstrip])');
    if (list) menuCopyTake('battleList', list);
  } catch (err) { hud.warn('panel: battle list copy', err); }
}
function battleListSelection() {
  const nav = window.__tkNav;
  if (!nav?.selected || !nav.allBattles) return;
  try {
    const store = lobbyStore();
    const pick = store && nav.allBattles(store)?.find(b => nav.selected(store, b.battle));
    if (pick) return { store, id:pick.battle };
  } catch (e) { /* the list can disappear while opening the panel */ }
}
// Mount under the still-live list before the game sends the clan request.
// The list and the clan can be absent at the same time for several frames.
function battleClanCopy(visit) {
  // Returning to the selected battle also works with the visual overlay disabled.
  visit.pick = battleListSelection();
  if (settings.settingsOverlay === false) return;
  battleListCopy();
  const layer = menuCopy.kind === 'battleList' && menuCopy.source?.closest('.BattleComponentStyle-canvasContainer > div');
  if (layer?.isConnected) visit.host = menuCopyShow('battleList', layer);
}
function menuCopyTake(kind = 'menu', from = null) {
  // (from: an element of the screen to copy (the battle list); else the main menu)
  const play = from || document.querySelector(`.${MS}playButtonContainer`);
  // Only coalesce presses on the same screen. Home and the battle list can be visited in one burst.
  if (menuCopy.node && play === menuCopy.source && Date.now() - menuCopy.at < 300) {
    // Pointerdown already captured this screen before the Clan click.
    if (kind === 'clan' && menuCopy.kind === 'menu') menuCopy.kind = kind;
    if (kind === menuCopy.kind) return;
  }
  forgetMenuCopy();
  const scr = play && play.closest(kind === 'battleList' ? '.BattleComponentStyle-canvasContainer > div' : '#app-root > div');
  if (!scr) return;
  const copy = scr.cloneNode(true);
  // cloneNode leaves scroll positions at zero. Restore them once the copy has a layout.
  const scroll = [];
  if (from) {
    const boxes = '.TableComponentStyle-tBody, .ProBattlesComponentStyle-scrollBattlePick, .ProBattlesComponentStyle-battlesContainer';
    const copies = copy.querySelectorAll(boxes);
    scr.querySelectorAll(boxes).forEach((el, i) => { if (el.scrollTop) scroll.push([copies[i], el.scrollTop]); });
  }
  const cell = accFullscreenCell();
  const bar = cell && topBarOf(cell);
  if (bar && scr.contains(bar) && !(kind === 'battleList' && hud._blClan)) {
    let c = copy;
    const path = [];
    for (let e = bar; e && e !== scr; e = e.parentElement) path.unshift([...e.parentElement.children].indexOf(e));
    for (const i of path) c = c && c.children[i];
    // (hidden, not taken out: on the battle list the top bar takes room, taken out everything below it moved up, his find)
    if (c && c !== copy) c.style.setProperty('visibility', 'hidden', 'important');
  }
  // (your background picture, its piece in the strip: a cloned canvas is empty, drawn again)
  const pics = [...scr.querySelectorAll('canvas[data-tk-bgcanvas]')];
  copy.querySelectorAll('canvas[data-tk-bgcanvas]').forEach((x, i) => { if (pics[i] && pics[i].width) x.getContext('2d').drawImage(pics[i], 0, 0); });
  copy.querySelectorAll('canvas:not([data-tk-bgcanvas]), video, iframe').forEach((x) => x.remove());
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
  // Friends can clear the selected card while switching between List and Requests.
  // Tie the selection to this snapshot so it cannot survive the panel that used it.
  if (kind === 'battleList' && !hud._blClan) wrap._tkSelection = battleListSelection();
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
  menuCopy.source = play;
  menuCopy.fromList = !!from;
  menuCopy.expire = setTimeout(forgetMenuCopy, 10000);
  menuCopy.scroll = scroll;
  menuCopy.at = Date.now();
  menuCopy.kind = kind;
}
function menuCopyShow(kind = 'menu', layer = null) {
  if (!menuCopy.node || menuCopy.kind !== kind || Date.now() - menuCopy.at > 10000) return;
  const root = document.getElementById('root');
  if (!root) return;
  const id = layer ? 'tk-battlelistcopy' : 'tk-menucopy';
  let host = document.getElementById(id);
  if (!host) {
    host = document.createElement('div');
    host.id = id;
    host.inert = true;
    host.attachShadow({ mode: 'open' });
    if (!layer) root.insertBefore(host, root.querySelector(':scope > #modal-root'));
  }
  if (layer) layer.parentElement.insertBefore(host, layer);
  // (the page's style rules: the game's own and the client's; sheets that can't be read are left out. Rules starting at
  // html / body can't reach into the copy: the game's white texts ("body span, body p ... { color: white }") come from the
  // copy root's white instead (rewritten to :host they outranked the game's class rules: other sizes))
  const css = [];
  for (const sh of document.styleSheets) { try { for (const r of sh.cssRules) if (!(r instanceof CSSFontFaceRule) && !(r instanceof CSSImportRule)) css.push(r.cssText); } catch (e) { /* not readable */ } }
  const sheet = new CSSStyleSheet();
  try { sheet.replaceSync(css.join('\n')); } catch (e) { /* the copy without them */ }
  host.shadowRoot.adoptedStyleSheets = [sheet];
  host.shadowRoot.replaceChildren(menuCopy.node);
  host.setAttribute('data-tk-for', layer && hud._blClan ? 'clan' : kind);
  for (const [el, top] of menuCopy.scroll) el.scrollTop = top;
  forgetMenuCopy();
  return host;
}
// Cold open uses GoToWithLoader. A warm open can show cached Info immediately,
// then empty the entire column while the server refreshes it. Keep those rows
// visible but inert until the game repopulates the same column.
function waitForClanLoader() {
  const selector = '.LobbyLoaderComponentStyle-container';
  if (document.querySelector(selector)) return;
  let loader, column, hold, reveal;
  const revealLoader = () => {
    loader?.style.removeProperty('opacity');
    if (loader && hud._clanLoader === loader) hud._clanLoader = null;
  };
  const finish = () => {
    watch.disconnect();
    hold?.remove();
    revealLoader();
    clearTimeout(timeout);
    clearTimeout(reveal);
  };
  const watch = new MutationObserver(records => {
    if (!column) {
      if (!loader && (loader = document.querySelector(selector))) {
        loader.style.setProperty('opacity', '0', 'important');
        // Home is still painted under this input shield until Clan mounts.
        if (document.querySelector(`.${MS}playButtonContainer`)) hud._clanLoader = loader;
        reveal = setTimeout(revealLoader, 600);
      }
      column = document.querySelector('.ClanInfoComponentStyle-horizontalWrapperClan')?.parentElement;
      if (!column) return;
      watch.disconnect();
      watch.observe(column, { childList: true });
    }
    if (!column.isConnected || gameScreen(lobbyStore()) !== 'Lobby.Clans.Info') return finish();
    if (hold) {
      if (column.childElementCount > 1 || !hold.isConnected) finish();
      return;
    }
    if (column.childElementCount) return;
    const removed = records.flatMap(r => [...r.removedNodes]);
    if (!removed.some(n => n.matches?.('.ClanInfoComponentStyle-horizontalWrapperClan'))) return;
    hold = document.createElement('div');
    hold.inert = true;
    hold.style.display = 'contents';
    for (const n of removed) hold.append(n.cloneNode(true));
    column.append(hold);
  });
  watch.observe(document, { childList: true, subtree: true });
  // Stop watching even if the request fails or the player leaves Home.
  const timeout = setTimeout(finish, 2000);
}
// Capture the click before the game replaces the list. The copied strip button
// forwards its click to the real footer button.
document.addEventListener('click', (e) => {
  const clan = e.target.closest?.('.FooterComponentStyle-clanButton');
  if (clan && !clan.closest('[data-tk-lfstrip]')) {
    menuCopyOnHome(true, 'clan');
    waitForClanLoader();
  }
  if (hud._blOn && e.target.closest?.('.BattleInfoComponentStyle-invite > :last-child:not(:first-child)')) battleListCopy();
}, true);
document.addEventListener('pointerdown', (e) => {
  if (settings.settingsOverlay === false || e.button !== 0 || !e.target.closest) return;
  // (the battle list: only its buttons (the strip's friends icon, the footer): not on every pick of a battle)
  // (and the preview's Invite friends: Invitations as a panel over the battle list, 0.2.25 his find: the lobby showed)
  menuCopyOnHome(!!e.target.closest('[data-tk-lfstrip], [data-tk-lfoot], button, [class*="utton"], [class~="BattleInfoComponentStyle-invite"]'));
}, true);
// (the friends list opens with F / the top bar's button too: the main menu copied on any press or key there, at most every
// 0.3 s)
// (also the battle list (0.2.19, his wish: the friends list opened there (F, or the strip's friends icon) shows the battle
// list behind it))
function menuCopyOnHome(blOk = true, kind = 'menu') {
  if (settings.settingsOverlay === false || accInBattle()) return;
  let g = '';
  try { g = gameScreen(lobbyStore()); } catch (err) { return; }
  if (g === 'Lobby.Home') { try { menuCopyTake(kind); } catch (err) { hud.warn('settings: main menu copy', err); } return; }
  if (g !== 'Lobby.Battles.List' || !blOk) return;
  const any = document.querySelector('.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick, [data-tk-lfstrip]');
  if (any) { try { menuCopyTake(kind, any); } catch (err) { hud.warn('friends: battle list copy', err); } }
}
// (on window: the game takes its keys (F) before the document hears them. Keys on the battle list: only F (the friends
// list; another key there (arrow keys through the battles) isn't worth a copy))
// (and I: the preview's Invite friends, 0.2.25; not while typing: every i would copy the screen)
window.addEventListener('keydown', (e) => {
  if (settings.settingsOverlay === false || e.repeat) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  menuCopyOnHome(/^[fi]$/i.test(e.key || '') && !e.ctrlKey && !e.altKey && !e.metaKey);
}, true);
window.addEventListener('resize', () => { try { settingsOverlay(); } catch (err) { /* next change */ } });
// (pictured while the pointer is on the main menu's items; drawn as soon as the settings' block shows up)
document.addEventListener('pointerover', (e) => {
  if (settings.settingsOverlay === false || !e.target.closest || !e.target.closest(`.${MS}blockMainMenu`)) return;
  settingsSnap();
}, true);
// (on the document itself: the client's page script starts before the page's HTML exists, document.documentElement is
// still null then. The first changes add the darker background's style before the loading screen is drawn)
new MutationObserver(records => {
  if (!document.documentElement) return;
  try { menuOrderChanges(records); } catch (e) { /* keep the game's order */ }
  try { if (!document.getElementById('tk-darkbg')) darkBg(); } catch (err) { /* next change */ }
  try { bgPicPlace(); } catch (err) { /* the tick */ } // (with the battle list itself, before it's drawn)
  try {
    markChatLog();
    if (settings.chatLogCard !== false && !document.getElementById('tk-chatcard')) chatLogCard();
  } catch (err) { /* next change */ }
  const behind = document.getElementById('tk-battlelistcopy');
  const menu = document.getElementById('tk-menucopy');
  const options = document.querySelector(SET_BLOCK);
  if (options || document.querySelector(PANEL_PARTS)) {
    try { settingsOverlay(); } catch (err) { hud.warn('panel overlay', err); }
  }
  // Info and Members replace the content below the same clan header. Retain the
  // original copy even if the whole header disappears for a render between tabs.
  const clanCopy = hud._blClan?.host;
  if (clanCopy) {
    const canvas = document.querySelector('.BattleComponentStyle-canvasContainer');
    const header = canvas?.querySelector('.BreadcrumbsComponentStyle-headerContainer');
    const layer = header?.closest('.BattleComponentStyle-canvasContainer > div');
    if (canvas && (clanCopy.parentElement !== canvas || (layer && clanCopy.nextElementSibling !== layer))) {
      canvas.insertBefore(clanCopy, layer || null);
    }
  } else if (behind && !behind.parentElement?.querySelector(FRIEND_LISTS)) behind.remove();
  // The lobby router replaces Home or the list. Keep the same snapshot
  // through Info, Members and Requests while the game remounts the header.
  const lobbyClan = menu?.getAttribute('data-tk-for') === 'clan';
  if (lobbyClan || (menuCopy.kind === 'clan' && menuCopy.node)) {
    const app = document.getElementById('app-root');
    if (app && clanPanel(gameScreen(lobbyStore())) && !accInBattle()) {
      if (lobbyClan || menuCopyShow('clan')) app.toggleAttribute('data-tk-clan-open', true);
    } else if (lobbyClan) {
      app?.removeAttribute('data-tk-clan-open');
      menu.remove();
    }
  }
  if (menu && !lobbyClan && !options && !document.querySelector(FRIEND_LISTS)) menu.remove();
  // Drop an unconsumed list when returning to the battle, after the new panel has had a chance to use it.
  if (menuCopy.kind === 'battleList' && menuCopy.node && !hud._blOn && !hud._blClan && document.querySelector('.BattleHudComponentStyle-hudContainer')) forgetMenuCopy();
  // (the battle extras under a panel / the settings / the pause menu the moment it shows, before it's drawn: from the 150 ms
  // tick only they stayed bright on top for a moment, his find)
  if (hud._blClan || document.querySelector('[data-tk-behind]') || document.querySelector('.BattleComponentStyle-canvasContainer :is([data-tk-panel], ' + SET_BLOCK + '), #modal-root [class*="BattlePauseMenuComponentStyle-"]')) { try { battleExtrasPlace(); } catch (err) { /* the tick */ } }
  if (invHistory.tab || document.querySelector(FRIEND_LISTS)) {
    try { invHistoryTabs(); } catch (err) { hud.warn('invitation history', err); }
  }
  // (the profiles box the moment the GAME tab is built, before it's drawn: from the 1 s tick it came a moment late and
  // everything below jumped down, his find 0.2.19)
  if (document.querySelector('.GameSettingsStyle-gameSettingsBlock')) { try { profileManager(); } catch (err) { /* the tick */ } }
  if (document.querySelector('.KeyboardSettingsComponentStyle-keyInput') || document.querySelector('[data-tk-keyhead]')) { try { keybindsHead(); } catch (err) { /* next change */ } }
  if (document.querySelector(INV_BOX) || invCard.el) { try { inviteBox(); } catch (err) { /* next change */ } } else if (document.querySelector('[data-tk-invmenu=""]')) document.querySelectorAll('[data-tk-invmenu=""]').forEach((x) => x.remove()); // (an invitation's menu only: not the match history's)
  else if (document.querySelector(SET_BLOCK)) { try { profileManagerAhead(); } catch (err) { /* built when shown */ } }
}).observe(document, { childList: true, subtree: true });
// Members spans the window. Measure its visible rows, including the painted
// padding. Only the bare column or one of its wrappers counts as outside.
document.addEventListener('click', (e) => {
  if (e.button !== 0 || !e.target.closest || e.defaultPrevented) return;
  const card = document.querySelector('.ClanInfoComponentStyle-containerParametersClan, .FriendListComponentStyle-containerMembers');
  if (!card || !e.target.contains(card) || card.closest('[inert]') || !card.firstElementChild) return;
  if (!clanPanel(gameScreen(lobbyStore())) || document.querySelector('#modal-root')?.innerText.trim()) return;
  const first = card.firstElementChild.getBoundingClientRect(), last = card.lastElementChild.getBoundingClientRect();
  const pad = -parseFloat(getComputedStyle(card, '::after').marginLeft) || 0;
  if (!first.width || e.clientY < first.top - pad) return;
  if (e.clientX >= first.left - pad && e.clientX <= first.right + pad && e.clientY <= last.bottom + pad) return;
  const kind = escCloseTarget();
  if ((kind === 'battleClan' || kind === 'screen') && escClose(kind)) {
    e.preventDefault();
    e.stopPropagation();
  }
}, true);
// (a panel screen (Invitations, friends list): a click beside its card (on its own screen, not the top bar, not on anything
// else of the screen's own, as its tabs) = back: Invitations its Back button, the friends list the game's back (in a
// battle: Esc, as there)
document.addEventListener('pointerdown', (e) => {
  if (settings.settingsOverlay === false || e.button !== 0 || !e.target.closest) return;
  const root = e.target.closest('[data-tk-panelov="root"]');
  const card = root && root.querySelector('[data-tk-panel]');
  if (!card) return;
  // (only on the screen's bare background: the marked layers themselves (or the friends block's empty sides), not a part
  // inside them (tabs, buttons))
  if (!e.target.hasAttribute('data-tk-panelov') && e.target !== card) return;
  // The card's padding is painted by a pointer-transparent pseudo-element. A click on it can target the layer.
  const b = card.getBoundingClientRect(), px = k => parseFloat(card.style.getPropertyValue(k)) || 0;
  const l = b.left + px('--tk-pl'), t = b.top + px('--tk-pt');
  if (!px('--tk-pw') || !px('--tk-ph')) return;
  if (e.clientX >= l && e.clientX <= l + px('--tk-pw') && e.clientY >= t && e.clientY <= t + px('--tk-ph')) return;
  const cell = accFullscreenCell();
  const bar = cell && topBarOf(cell);
  if (bar && bar.contains(e.target)) return;
  e.preventDefault(); e.stopPropagation();
  if (card.getAttribute('data-tk-panel') === 'invite') {
    const back = card.querySelector('[class*="InvitationWindowsComponentStyle-backButton"]');
    if (back) back.click();
    return;
  }
  if (root.closest('.BattleComponentStyle-canvasContainer')) { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true })); return; }
  const nav = window.__tkNav, store = lobbyStore();
  try { if (nav && store) store.cas(nav.back()); } catch (err) { hud.warn('panel: back', err); }
}, true);
// (a click beside the panel (not on it, not on the top bar, not on a drop-down list of the game's): back to where you were)
document.addEventListener('pointerdown', (e) => {
  if (settings.settingsOverlay === false || e.button !== 0) return;
  const block = document.querySelector(SET_BLOCK);
  const scr = block && e.target.closest ? e.target.closest(`#app-root > div:has(${SET_BLOCK})`) : null;
  if (!scr || block.contains(e.target) || !e.target.contains(block)) return;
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
