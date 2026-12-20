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
  // (a replay's jump writes hundreds of messages nobody sees: none of them is looked at, the ones left at its end are (hud.afterRun, replay-page.js runTo))
  box._tkFlagWatch = new MutationObserver(() => { if (window.__tkRpSkip && window.__tkRpSkip()) return; try { flagIcons(); } catch (e) { /* the messages go on */ } });
  box._tkFlagWatch.observe(box, { subtree: true, childList: true, characterData: true });
  flagIcons();
}
/** A replay's jump is over (replay-page.js): what was left out on the way. */
hud.afterRun = () => { try { flagIcons(); } catch (e) { /* the messages go on */ } };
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
  if (hud._blOn) hud._blTimer = setTimeout(backToBattleButton, 250); // (first: it goes on whatever happens below)
  let bar = root.querySelector('.tk-blbar');
  // (gone at once when you're being taken out: the leave button pressed, the AFK time run out; 0.2.14, his wish: it
  // stayed until the battle was over)
  const show = hud._blOn && !hud._blBarOff && blLoaded(hud._blStore || hud._store);
  if (!show) {
    if (bar) bar.remove();
    if (!hud._blOn) { hud._blAfkSeen = false; hud._blAfkLeft = false; hud._blBarOff = false; } // (the next list over a battle anew)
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
let blPending = null, blPendingTimer = 0;
function blCancelMove() {
  clearTimeout(blPendingTimer);
  blPending = null;
}
window.addEventListener('pointerdown', blCancelMove, true);
function blArrowKey(e, snapshot = null, steps = 1) {
  if (settings.battleListKeys === false || panel || editLayer || keyWait || numKeyBusy() || e.isComposing) return false;
  if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return false;
  const t = e.composedPath ? e.composedPath()[0] : e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return false;
  const found = snapshot || blItems();
  if (!found) return false;
  const { tiles, items } = found;
  if (!tiles && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return false;
  if (!blOnTop(items[0])) return false;
  hud._stopReveal?.();
  // React can draw the ring several frames after a click. Count from the latest request.
  const cur = items.includes(blPending) ? blPending : items.find(blIsSelected);
  let next;
  if (!cur) next = items[e.key === 'ArrowDown' ? Math.min(items.length, steps) - 1 : 0];
  else if (tiles) next = blTileNext(items, cur, e.key);
  else {
    const index = items.indexOf(cur), to = index + (e.key === 'ArrowDown' ? steps : -steps);
    if (e.repeat && (to < 0 || to >= items.length)) {
      const last = Math.max(0, Math.min(to, items.length - 1));
      if (last !== index) next = items[last];
    } else next = items[to];
  }
  // list view at its end: a held key stops there, a fresh press goes round to the other end
  if (!next && cur && !tiles && !e.repeat) next = e.key === 'ArrowDown' ? items[0] : items[items.length - 1];
  // (list view: selected first, scrolled once the game has drawn its green frame on it (0.2.18, his find: scrolled first,
  // the old frame showed one row off for a frame before the new one came: it seemed to jump). At most 6 frames)
  if (next) {
    blCancelMove();
    blPending = next;
    blPendingTimer = setTimeout(blCancelMove, 220);
  }
  if (next && !tiles && blScrollBox(next)) {
    next.click();
    let n = 0;
    const scroll = () => {
      if (blPending !== next || !next.isConnected) return;
      if (!blIsSelected(next)) { if (++n < 6) requestAnimationFrame(scroll); return; }
      const live = blItems();
      if (live && live.items.includes(next)) blScrollTo(next, live.items);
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
let blWheelSum = 0, blWheelAt = 0;
window.addEventListener('wheel', (e) => {
  if (settings.battleListKeys === false || panel || editLayer || keyWait || e.altKey || e.shiftKey || e.metaKey || !e.deltaY || lobbyMenu) return;
  if (!document.querySelector('.ProBattlesComponentStyle-battlesContainer')) return;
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
  const px0 = wheelPx(e);
  hud._stopReveal?.();
  // A long list (scroll bar): the plain wheel scrolls it as usual (his pick), also with the mouse elsewhere on the screen:
  // gliding towards a target quick notches add up to (wheelGlide, 0.3.4: was a smooth scrollTo per notch, which stalled); over the
  // list the browser's own scrolling. Ctrl + wheel goes through the battles (taken from the browser: it would zoom the
  // page). A short list: battle by battle either way.
  if (!e.ctrlKey && scroller && scroller.scrollHeight > scroller.clientHeight + 1) {
    blCancelMove();
    blWheelSum = 0;
    if (scroller.contains(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    wheelGlide(scroller, px0);
    return;
  }
  const px = px0;
  e.preventDefault();
  e.stopImmediatePropagation();
  const now = performance.now();
  if (now - blWheelAt > 350 || Math.sign(px) !== Math.sign(blWheelSum)) blWheelSum = 0;
  blWheelAt = now;
  blWheelSum += px;
  // One snapshot and one selection per event, even when Windows batches several notches.
  const steps = Math.floor(Math.abs(blWheelSum) / 100);
  if (!steps) return;
  const key = blWheelSum > 0 ? 'ArrowDown' : 'ArrowUp';
  blWheelSum %= 100;
  try { blArrowKey({ key, repeat: true, target: document.body }, f0, steps); }
  catch (err) { hud.warn('battle list wheel', err); }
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

// The score hook supplies the mode, box and team. A drop normally updates
// one side at most 30 times/s. The slower sweep also hides stale layers.
function flagTimers() {
  if (window.__tkRpSkip?.()) return;
  const now = performance.now();
  for (const side of ['blue', 'red']) {
    let st = null;
    for (const s of hud._blink.values()) if (s.blue === (side === 'blue') && now - s.at < 1000) st = s;
    if (flagTimerEls[side] || st?.dropAt != null || editLayer) paintFlagTimer(side, st, now);
  }
}
function paintFlagTimer(side, st, now) {
  const editing = !!editLayer;
  const r = st?.rect;
  const timer = st?.mode === 3 ? flagCountdown(st.dropAt, now) : null;
  let el = flagTimerEls[side];
  const show = settings.flagTimer !== false && r && !hud._endHide && !hud._allHidden
    && (editing || (timer && !hud._bt?.done && (el?.hasAttribute('data-tk-behind') || !coveredAt(r.x + r.w / 2, r.y + r.h / 2))));
  if (!show) { if (el?.classList.contains('on')) el.classList.remove('on'); return; }
  el = flagTimerEl(side);
  if (!el.classList.contains('on')) el.classList.add('on');
  const text = timer?.text || String(FLAG_RETURN_S);
  if (el.lastChild.textContent !== text) el.lastChild.firstChild.data = text;
  const offset = timer?.offset || '0';
  if (el._offset !== offset) { el._arc.setAttribute('stroke-dashoffset', offset); el._offset = offset; }
  el.classList.toggle('urgent', !!timer?.urgent);
  el.classList.toggle('preview', !timer);
  // Reserve two digits so the ring stays put when 10 becomes 9.
  const legacy = !!window.__tkTeamLegacy?.();
  const key = [r.x, r.y, r.w, r.h, legacy, devicePixelRatio].join('|');
  if (el._position === key) return;
  // Snap the ring and both vertical insets to the same physical pixel grid.
  el.style.setProperty('--ft-pixel', 1 / devicePixelRatio + 'px');
  el.style.fontSize = Math.max(11, r.h * 0.64) + 'px';
  const gap = Math.max(4, r.h * 0.22);
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = ((side === 'blue') !== legacy ? r.x - gap - w : r.x + r.w + gap) + 'px';
  el.style.top = (r.y + (r.h - h) / 2) + 'px';
  el._position = w && h ? key : null;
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
    const age = k ? Date.now() - k.at : -1;
    return k && k.id === id && age >= 0 && age < 600000 ? k : null;
  } catch (e) { return null; }
}
// Use the game's monotonic clock while a page is alive (also the replay
// clock). Wall time only bridges a reload. Freeze the same value for results.
function battleElapsed(t, tick = performance.now()) {
  return Math.max(0, t.done ? t.end - t.start : t.elapsed + tick - t.anchor);
}
function battleTimeText(t) {
  return fmtDur(Math.floor(battleElapsed(t) / 1000) * 1000);
}
function startBattleClock(id, done, keep, now, tick) {
  const saved = keep?.bt;
  const resume = Number.isFinite(saved?.start) && !(saved.done && !done);
  const elapsed = !resume ? 0 : Number.isFinite(saved.elapsed)
    ? saved.elapsed + (saved.done ? 0 : Math.max(0, now - keep.at))
    : Math.max(0, (saved.end || now) - saved.start);
  const start = resume ? saved.start : now;
  return { id, start, done, anchor: tick, elapsed, end: done ? start + elapsed : null,
    pendingMatch: resume ? keep.match : null };
}
function battleTimer() {
  const nav = window.__tkNav, store = lobbyStore();
  let s = null, inBattle = null;
  try {
    if (nav && store) {
      inBattle = nav.inBattle(store);
      if (inBattle) s = nav.battleClock ? nav.battleClock(store) : nav.matchSnap(store);
    }
  } catch (e) { /* a changing store isn't a confirmed exit */ }
  const id = s && longHex(s.battle);
  const now = Date.now(), tick = performance.now();
  let t = hud._bt;
  if (!id && t && inBattle !== false) {
    hud._btMissing ??= tick;
    if (tick - hud._btMissing < 1500) { tabTimerDraw(); return; }
  }
  hud._btMissing = null;
  const changed = t && (t.id !== id || t.done !== !!s?.done);
  if (changed) {
    hud._flags = {};
    for (const st of hud._blink.values()) st.dropAt = null;
    hud._btKept = null;
  }
  // (your stats go with the timer's round: new with it, stopped at its end; kept after the battle for the
  // end screen until the next one)
  const fresh = () => { hud._my = { id, dealt: 0, hits: 0, crits: 0, taken: 0, healed: 0, hp: null, dist: 0, last: null, done: false, diag: false, sup: {} }; };
  // (the HUD hidden with its key (V) comes back with the battle: out of it, or joined into another (his find, 0.2.13))
  // (_hideStays: a replay, a jump there builds the same battle again)
  if (hud._allHidden && !hud._hideStays && ((!id && nav && store) || (id && t && t.id !== id))) { try { hudToggleAll(false); } catch (e) { hud.warn('hide HUD reset', e); } }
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
    t = hud._bt = startBattleClock(id, !!s.done, k, now, tick);
    hud._btKept = null;
    if (k?.my?.id === id && !(k.bt?.done && !s.done)) {
      hud._my = { ...k.my, last: null, hp: null, diag: false, done: !!s.done };
    } else { fresh(); hud._my.done = !!s.done; }
  } else if (t.done && !s.done) {
    t = hud._bt = startBattleClock(id, false, null, now, tick);
    fresh();
  } else if (!t.done && s.done) {
    t.end = t.start + battleElapsed(t, tick);
    t.done = true;
    if (hud._my) { hud._my.done = true; myStatsLog(); }
  }
  if (t && !t.done) myDistance();
  if (t && (hud._btKept == null || tick - hud._btKept >= 1000)) {
    hud._btKept = tick;
    // The timer can resume before the first history tick after F5. Do not
    // overwrite the saved match key with null during that interval.
    if (hud._match?.id === id) t.pendingMatch = { key: hud._match.key, start: hud._match.start, over: !!hud._match.result };
    const bt = { start: t.start, done: t.done, end: t.end, elapsed: battleElapsed(t, tick) };
    try { localStorage.setItem(BATTLE_KEEP, JSON.stringify({ id, at: now, bt, my: hud._my, match: t.pendingMatch })); } catch (e) { /* only a convenience */ }
  }
  if (hud._blink.size && (!id || !document.querySelector('.BattleComponentStyle-canvasContainer'))) {
    for (const st of hud._blink.values()) st.el.remove();
    hud._blink.clear();
  }
  try { flagTimers(); } catch (e) { hud.warn('flag timers', e); }
  if (t) { try { flagIconsWatch(); } catch (e) { hud.warn('flag icons', e); } }
  try { myStatsPanel(); } catch (e) { hud.warn('end screen stats', e); }
  try { endShotButton(); } catch (e) { hud.warn('end screen screenshot button', e); }
  tabTimerDraw();
}
// Opening or closing Tab only needs a display update. Keep stat sampling,
// persistence and flag painting on their own schedules.
function tabTimerDraw() {
  const on = settings.battleTimer !== false;
  const t = hud._bt;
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
  const text = battleTimeText(t);
  const num = el.lastChild;
  if (num.textContent !== text) num.firstChild.data = text;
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
 * the table; its row the game's strip (else the title's first ancestor well wider than it).
 */
function tabTitle() {
  const cached = hud._tabTitle;
  if (cached?.leaf.isConnected && cached.table?.isConnected && cached.panel.contains(cached.table)
    && cached.row.contains(cached.leaf) && cached.leaf.getClientRects().length && getComputedStyle(cached.panel).visibility !== 'hidden') return cached;
  hud._tabTitle = null;
  if (!document.querySelector('[class*="BattleTabStatisticComponentStyle-"]')) return null;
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
  // (the game's title strip; by width only without it: in Legacy Team Colors' narrow Tab a long name is most of the strip)
  const strip = leaf.closest('.BattleTabStatisticComponentStyle-header');
  let row = strip || leaf.parentElement;
  while (!strip && row && row !== panel && row.getBoundingClientRect().width < lw * 2.5) row = row.parentElement;
  return hud._tabTitle = { leaf, row: row || panel, table, panel };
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
  // (the grenade is the equipped one: looked up again after a while, else another one kept the first one's picture)
  if (hud._supPics && Object.keys(hud._supPics).length >= SUP_TYPES.length && Date.now() - hud._supPicsAt < 10000) return hud._supPics;
  hud._supPicsAt = Date.now();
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
