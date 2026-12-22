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
// An inline Tab clock already shares the scoreboard's layer and must stay there.
const BATTLE_EXTRAS = '.tk-ctf-blink, .tk-flagtimer, #tk-battletimer:not([data-tk-tab-clock] > *)';
function battleExtrasPlace() {
  const els = document.querySelectorAll(BATTLE_EXTRAS);
  if (!els.length) return;
  let layer = null;
  if (settings.settingsOverlay !== false) {
    const cont = document.querySelector('.BattleComponentStyle-canvasContainer');
    const panel = cont && (cont.querySelector('[data-tk-panel]') || cont.querySelector(SET_BLOCK));
    layer = panel ? panel.closest('[data-tk-panelov="root"]') || panel.closest('.BattleComponentStyle-canvasContainer > div') : null;
    if (!layer && hud._blClan) layer = cont?.querySelector(':scope > #tk-battlelistcopy');
    if (layer && layer.previousElementSibling?.id === 'tk-battlelistcopy') layer = layer.previousElementSibling;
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
  if (pos === 'static') block.setAttribute('data-tk-relative', '');
  // (the friends list shifted down a little, clear of the tab line: relative, the game's layout stays as it is)
  block.toggleAttribute('data-tk-lower', friends && (pos === 'static' || pos === 'relative'));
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
      const cur = parseFloat(block.style.getPropertyValue('--tk-request-x')) || 0;
      const d = Math.round(hr.left - (table.getBoundingClientRect().left - cur));
      if (d !== cur) block.style.setProperty('--tk-request-x', `${d}px`);
    }
  } else if (friends) {
    block.querySelector('[data-tk-reqtitle]')?.remove();
    block.style.removeProperty('--tk-request-x');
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
    block.style.removeProperty('--tk-buttons-y');
    block.style.removeProperty('--tk-users-max');
    const target = maxBottom - px;
    const d = Math.round(low() - target);
    if (d > 0) {
      if (users) block.style.setProperty('--tk-users-max', `${Math.max(80, Math.round(users.getBoundingClientRect().height - d))}px`);
      const d2 = Math.round(low() - target);
      if (d2 > 0) block.style.setProperty('--tk-buttons-y', `${-d2}px`);
    }
    // (the card ends the side gap below the buttons, whatever of the game's reaches lower)
    bo = low();
  }
  bo = friends && block.querySelector('.FriendListComponentStyle-scrollCommunity, [data-tk-invhistory]') ? maxBottom : Math.min(bo + (btns ? px : py), maxBottom);
  // (the top: clear of the top bar)
  const cell = accFullscreenCell();
  const bar = cell && topBarOf(cell);
  const minTop = bar ? bar.getBoundingClientRect().bottom + 0.8 * em : 0;
  const top = Math.max(t - py, minTop);
  const left = Math.max(4, l - px), right = Math.min(innerWidth - 4, r + px);
  const v = { '--tk-pl': left - b.left, '--tk-pt': top - b.top, '--tk-pw': Math.max(0, right - left), '--tk-ph': Math.max(0, bo - top) };
  for (const [k, n] of Object.entries(v)) { const val = `${Math.round(n)}px`; if (block.style.getPropertyValue(k) !== val) block.style.setProperty(k, val); }
}
const PANEL_PARTS = [...PANELS.map(p => p.card), '[data-tk-panel]', '[data-tk-panelov]'].join(',');
function panelOverlay() {
  const active = new Map(), layers = new Map();
  if (settings.settingsOverlay !== false) for (const p of PANELS) {
    for (const block of document.querySelectorAll(p.card)) {
      let root = null;
      for (let x = block.parentElement; x && !x.matches('body,#root,#app-root,.BattleComponentStyle-canvasContainer'); x = x.parentElement) {
        layers.set(x, '');
        root = x;
      }
      if (!root) continue;
      layers.set(root, 'root');
      active.set(block, { root, id: p.id });
    }
  }
  // The game can reuse an outer layer or move the same card between containers.
  for (const el of document.querySelectorAll('[data-tk-panelov]')) if (!layers.has(el)) el.removeAttribute('data-tk-panelov');
  for (const [el, role] of layers) if (el.getAttribute('data-tk-panelov') !== role) el.setAttribute('data-tk-panelov', role);
  for (const block of document.querySelectorAll('[data-tk-panel]')) if (!active.has(block)) {
    for (const name of ['data-tk-panel', 'data-tk-relative', 'data-tk-lower']) block.removeAttribute(name);
    block.querySelector('[data-tk-reqtitle]')?.remove();
    block._tkPanelRoot = null;
  }
  for (const [block, { root, id }] of active) {
    if (block.getAttribute('data-tk-panel') !== id) block.setAttribute('data-tk-panel', id);
    if (block._tkPanelRoot === root) continue;
    block._tkPanelRoot = root;
    // The rendered container is authoritative even while the game store is changing screens.
    if (root.parentElement.classList.contains('BattleComponentStyle-canvasContainer')) {
      menuCopyShow('battleList', root);
      if (!root.parentElement.querySelector(':scope > #tk-battlelistcopy')) {
        try { window.__tkBattleFront?.(); window.__tkBattleShow?.(); } catch (err) { /* game still loading */ }
      }
    } else menuCopyShow('menu');
  }
  panelMeasure();
  battleExtrasPlace();
}
/*
 * The wheel scrolls an open friends list from anywhere on the screen (0.3.4, his wish): the lobby's friends list (FRIENDS
 * and REQUEST), Invite friends (the pause menu's and the battle list's) and the friends list opened from a battle's
 * battle list. The game's classes, not the panel look: also with that switched off. Over the list's own scroll box the
 * browser scrolls as usual. Not over something else that scrolls itself (the lobby chat ...), not with a game window over
 * the list, not with a client window open, not with Ctrl / Alt / Shift.
 */
const FRIEND_LISTS = `.FriendListComponentStyle-containerFriends, ${INVW_BLOCK}`;
/** The card's scroll box: the tallest one inside that can scroll now (kept on the card while it still can). */
function friendScrollBox(card) {
  const history = card.querySelector('[data-tk-invrows]');
  if (history) return history.scrollHeight > history.clientHeight + 1 ? history : null;
  const ok = (el) => !!el && el.isConnected && card.contains(el) && el.scrollHeight > el.clientHeight + 1
    && /^(auto|scroll)$/.test(getComputedStyle(el).overflowY);
  if (ok(card._tkScroll)) return card._tkScroll;
  let best = null;
  for (const el of [card, ...card.querySelectorAll('*')]) if (ok(el) && (!best || el.clientHeight > best.clientHeight)) best = el;
  card._tkScroll = best;
  return best;
}
/** The wheel's distance in px (lines / pages as the browser counts them). */
const wheelPx = (e) => (e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY);
/*
 * A wheel notch as a glide (0.3.4, friends list beside the list; the battle list's long list too): every frame part of the way to the target (frame-rate
 * independent ease-out), so quick notches add up without the stalls of a smooth scrollTo restarted with each one (his
 * "glitchy"). The other way round: from where the list is now (it turns at once). Moved by anything else meanwhile (the
 * wheel over the list, the game): that wins, the glide stops. (Sending the notch back in through Electron's
 * sendInputEvent at the list's middle mixed with the real wheel's scroll sequence: a quick turn stopped scrolling.)
 */
function wheelGlide(el, px) {
  const g = el._tkGlide;
  const live = g && Math.abs(el.scrollTop - g.set) <= 1.5;
  let from = live ? g.to : el.scrollTop;
  if (live && Math.sign(px) !== Math.sign(g.to - el.scrollTop)) from = el.scrollTop;
  const to = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, from + px));
  if (live) { g.to = to; return; }
  const st = el._tkGlide = { to, pos: el.scrollTop, set: el.scrollTop, t: performance.now() };
  const step = (now) => {
    if (el._tkGlide !== st || !el.isConnected) return;
    // (someone else scrolled it: theirs)
    if (Math.abs(el.scrollTop - st.set) > 1.5) { el._tkGlide = null; return; }
    const dt = Math.min(64, now - st.t);
    st.t = now;
    st.pos += (st.to - st.pos) * (1 - Math.exp(-dt / 55));
    if (Math.abs(st.to - st.pos) < 0.5) st.pos = st.to;
    el.scrollTop = st.pos;
    st.set = el.scrollTop;
    if (st.pos === st.to) { el._tkGlide = null; return; }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
// (capture on the window: before the game and the battle list's wheel; stopPropagation, not Immediate: the client's other
// window listeners (closing the chat's copy menu ...) still see it)
window.addEventListener('wheel', (e) => {
  if (panel || editLayer || keyWait || e.altKey || e.shiftKey || e.ctrlKey || e.metaKey || !e.deltaY) return;
  if (wheelSt.el || hud._presetOpen || hud._histOpen || hud._accOpen || document.querySelector('[data-tk-presets], [data-tk-hist], [data-tk-spotify]')) return;
  const card = [...document.querySelectorAll(FRIEND_LISTS)].find((x) => x.getClientRects().length);
  if (!card) return;
  const box = friendScrollBox(card);
  if (!box || box.contains(e.target)) return;
  // (nothing of the game over it: tested in the middle of the part of the box you see)
  const br = box.getBoundingClientRect();
  const top = Math.max(br.top, 0), bottom = Math.min(br.bottom, innerHeight), left = Math.max(br.left, 0), right = Math.min(br.right, innerWidth);
  if (bottom - top < 10 || right - left < 10) return;
  if (!freeAt(card, { left, top, width: right - left, height: bottom - top })) return;
  for (let el = e.target; el && el.nodeType === 1 && el !== document.body; el = el.parentElement) {
    if (el === card) break;
    const oy = getComputedStyle(el).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight > el.clientHeight + 1) return;
  }
  e.preventDefault();
  e.stopPropagation();
  try { wheelGlide(box, wheelPx(e)); } catch (err) { hud.warn('friends list wheel', err); }
}, { capture: true, passive: false });
