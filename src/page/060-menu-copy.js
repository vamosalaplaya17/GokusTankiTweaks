/*
 * The main menu behind the settings (0.2.19, his wish: "all the buttons you would see in the background disappear"): the
 * game takes the main menu out of the page for its settings screen, so a copy of it (cloneNode of the main menu's screen,
 * its top bar left out: the settings have their own) is taken the moment you press on one of its items, and shown under
 * the settings, above the running hangar, blurred with it. The copy lives in a shadow root (#tk-menucopy): document-wide
 * lookups (the client's and the game's) never find it, and nothing in it can be clicked; the page's style rules are copied
 * into it so it looks the same.
 */
const menuCopy = { node: null, at: 0, shown: 0, kind: '', scroll: [] };
// In a battle the router replaces the list inside canvasContainer. Take just that screen before Friends or Invite friends.
function battleListCopy() {
  if (settings.settingsOverlay === false || !hud._blOn) return;
  try {
    const list = document.querySelector('.BattleComponentStyle-canvasContainer :is(.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick, [data-tk-lfstrip])');
    if (list) menuCopyTake('battleList', list);
  } catch (err) { hud.warn('panel: battle list copy', err); }
}
function menuCopyTake(kind = 'menu', from = null) {
  // (from: an element of the screen to copy (the battle list); else the main menu)
  const play = from || document.querySelector(`.${MS}playButtonContainer`);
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
  if (bar && scr.contains(bar)) {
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
  menuCopy.scroll = scroll;
  menuCopy.at = Date.now();
  menuCopy.kind = kind;
}
function menuCopyShow(kind = 'menu', layer = null) {
  if (!menuCopy.node || menuCopy.kind !== kind || menuCopy.shown === menuCopy.at || Date.now() - menuCopy.at > 10000) return;
  const root = document.getElementById('root');
  if (!root) return;
  const id = layer ? 'tk-battlelistcopy' : 'tk-menucopy';
  let host = document.getElementById(id);
  if (!host) {
    host = document.createElement('div');
    host.id = id;
    host.inert = true;
    host.attachShadow({ mode: 'open' });
    if (!layer) root.insertBefore(host, document.getElementById('modal-root'));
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
  host.setAttribute('data-tk-for', kind);
  for (const [el, top] of menuCopy.scroll) el.scrollTop = top;
  menuCopy.shown = menuCopy.at;
  if (layer) { menuCopy.node = null; menuCopy.scroll = []; }
}
// The preview row holds Copy link first and Invite friends last. Capture the click before the game replaces the list.
document.addEventListener('click', (e) => {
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
// (and I: the preview's Invite friends, 0.2.25; not while typing: every i would copy the screen)
window.addEventListener('keydown', (e) => {
  if (settings.settingsOverlay === false) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  menuCopyOnHome(/^[fi]$/i.test(e.key || '') && !e.ctrlKey && !e.altKey && !e.metaKey);
}, true);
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
  const behind = document.getElementById('tk-battlelistcopy');
  if (behind && !PANELS.some((p) => behind.parentElement.querySelector(p.card))) behind.remove();
  // An ignored key must never leave a pending list behind Invite friends opened later from pause.
  if (menuCopy.kind === 'battleList' && menuCopy.node && document.querySelector('.BattleHudComponentStyle-hudContainer')) {
    menuCopy.node = null;
    menuCopy.scroll = [];
  }
  try { if (!document.getElementById('tk-darkbg')) darkBg(); } catch (err) { /* next change */ }
  try { bgPicPlace(); } catch (err) { /* the tick */ } // (with the battle list itself, before it's drawn)
  try { if (settings.chatLogCard !== false && !document.getElementById('tk-chatcard')) chatLogCard(); } catch (err) { /* next change */ }
  if (settings.settingsOverlay !== false && document.querySelector(SET_BLOCK)) { try { settingsOverlay(); } catch (err) { /* next tick */ } }
  // (the battle extras under a panel / the settings / the pause menu the moment it shows, before it's drawn: from the 150 ms
  // tick only they stayed bright on top for a moment, his find)
  if (document.querySelector('[data-tk-behind]') || document.querySelector('.BattleComponentStyle-canvasContainer :is([data-tk-panel], ' + SET_BLOCK + '), #modal-root [class*="BattlePauseMenuComponentStyle-"]')) { try { battleExtrasPlace(); } catch (err) { /* the tick */ } }
  if (settings.settingsOverlay !== false && PANELS.some((p) => document.querySelector(`${p.card}:not([data-tk-panel])`))) { try { settingsOverlay(); panelOverlay(); } catch (err) { /* next change */ } }
  else if (document.querySelector('[data-tk-panel]')) { try { panelMeasure(); } catch (err) { /* next change */ } }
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
