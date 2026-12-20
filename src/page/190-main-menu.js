/*
 * Main menu: quick buttons under PLAY for the tiles of the game's Play window (Quick battle, Pro
 * battles, Modes, the event), saving a click. A button opens the Play window hidden and clicks
 * that tile, so the game does exactly what the tile does (its own checks: rank, group, search,
 * event). Learn the names and pictures when the actual tiles arrive, including when a shortcut opened the window.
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
// A slow screen can arrive after Esc, another shortcut or a click elsewhere.
// Stop looking as soon as the user takes over, even if they later reopen the same screen.
let cancelLobbyChoice = null;
function waitForLobbyChoice(find, run, cancel, ms) {
  cancelLobbyChoice?.();
  const stop = () => {
    observer.disconnect();
    clearTimeout(timer);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('pointerdown', abort, true);
    cancelLobbyChoice = null;
  };
  const abort = () => { stop(); cancel(); };
  const key = e => { if (!e.repeat) abort(); };
  const check = () => {
    const target = find();
    if (!target) return;
    stop();
    run(target);
  };
  const observer = new MutationObserver(check);
  const timer = setTimeout(abort, ms);
  cancelLobbyChoice = abort;
  window.addEventListener('keydown', key, true);
  window.addEventListener('pointerdown', abort, true);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  check();
}
/** Wait for the requested tile, even if the game renders the window first. Reveal the real picker on cancellation. */
function withPickWindow(then, tile) {
  const play = document.querySelector(`.${MS}buttonPlay`) || document.querySelector(`.${MS}playButtonContainer`);
  if (!play || hud._picking) return false;
  cancelLobbyChoice?.();
  if (!document.getElementById('tk-pick-css')) {
    const st = document.createElement('style');
    st.id = 'tk-pick-css';
    st.textContent = 'html[data-tk-picking] [data-tk-pickhide] { visibility: hidden !important; }';
    document.head.append(st);
  }
  const html = document.documentElement;
  const my = hud._pickN = (hud._pickN || 0) + 1;
  const reveal = () => {
    if (hud._pickN !== my) return;
    hud._picking = false;
    html.removeAttribute('data-tk-picking');
    document.querySelectorAll('[data-tk-pickhide]').forEach(x => x.removeAttribute('data-tk-pickhide'));
  };
  hud._picking = true;
  html.setAttribute('data-tk-picking', '');
  play.click();
  waitForLobbyChoice(() => {
    const cards = document.querySelector(`.${BP}modeCards`);
    if (!cards) return null;
    // Never hide a shared root when the game unmounts PLAY before rendering its picker.
    for (let w = cards; w && !w.matches('body,#root,#app-root,#modal-root') && !w.contains(play); w = w.parentElement) {
      w.setAttribute('data-tk-pickhide', '');
    }
    const tiles = readPickWindow(cards);
    return (tile ? tiles[tile] : Object.keys(tiles).length) && { cards, tiles };
  }, ({ cards, tiles }) => {
    hud._picking = false;
    try { then(cards, tiles); } catch (e) { hud.warn('play window', e); }
    setTimeout(reveal, 400);
  }, reveal, 1500);
  return true;
}
/** The game can mount an empty picker first, then fill or update those same nodes. */
function readPickWindow(cards = document.querySelector(`.${BP}modeCards`)) {
  if (!cards) return;
  const tiles = pickTiles(cards);
  // A group can lack Pro battles and there isn't always an event.
  if (tiles.quick && tiles.modes) {
    const names = Object.fromEntries(Object.entries(tiles).map(([k, v]) => [k, { name: v.name, off: v.off, img: v.img }]));
    if (JSON.stringify(names) !== JSON.stringify(settings.playTiles || null)) { settings.playTiles = names; save(); }
  }
  return tiles;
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
    document.querySelectorAll('[data-tk-menushift]').forEach((e) => { e.style.removeProperty('--tk-menu-shift'); e.removeAttribute('data-tk-menushift'); });
    return;
  }
  // the names and pictures as last seen in the Play window (until it was opened once: plain names)
  const cached = settings.playTiles;
  const names = cached?.quick?.name && cached.modes?.name ? cached : PICK_DEFAULT;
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
        withPickWindow((_cards, tiles) => tiles[k].el.click(), k);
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
    st.textContent = '[data-tk-menushift] { translate: 0 var(--tk-menu-shift); }'
      + ' [data-tk-menushift], [data-tk-menushift] ul { pointer-events: none !important; }'
      + ' [data-tk-menushift] li, [data-tk-menushift] li * { pointer-events: auto !important; }'
      + ' .ClientInfoComponentStyle-main { pointer-events: none !important; }';
    document.head.append(st);
  }
  const menu = document.querySelector(`.${MS}blockMainMenu`);
  if (menu) {
    // The game can animate the menu with its own transform. Only subtract our vertical offset.
    const cur = parseFloat(menu.style.getPropertyValue('--tk-menu-shift')) || 0;
    const top = menu.getBoundingClientRect().top - cur;
    // (the block (bigger than PLAY), the "Quick access" row right under it, the battle link field: 2.4em each)
    const quick = Math.round(2.4 * fs);
    const link = menuLinkOn() ? gap + Math.round(2.4 * fs) : 0;
    const need = Math.max(0, Math.round(r.top + bh + quick + link + gap - top));
    if (need !== cur) {
      if (need) menu.style.setProperty('--tk-menu-shift', `${need}px`);
      else menu.style.removeProperty('--tk-menu-shift');
      menu.toggleAttribute('data-tk-menushift', !!need);
    }
  }
}
// Prepare the last known rows before the first visit, even if a battle
// starts and the server drops its list before the user opens a picker.
function preloadList() {
  if (settings.friendBattles === false && settings.listFriends === false) return;
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !store || !nav.loaded || hud._accBusy || window.__tkRpSkip) return;
  const s = friendSession(nav, store);
  if (!friendReady(nav, store, s)) {
    if (!nav.inBattle(store)) askList(nav, store);
    return;
  }
  if (settings.friendBattles !== false && nav.friendBattles && !nav.inBattle(store) && !hud._frVisible) {
    friendSnapshot(nav, store, s, true);
  }
}

// Never wake the lobby around a battle start. The server drops the list
// during that transition, before inBattle reliably reflects the new state.
function askList(nav, store, foreground = false) {
  const s = friendSession(nav, store);
  if (friendReady(nav, store, s) || nav.inBattle(store)) return;
  if (s.gone && Date.now() - s.gone < 15000) return;
  if (Date.now() - s.asked < 1500) return;
  const screens = `.${MS}playButtonContainer, .${PB}battlesContainer, .${PB}scrollBattlePick, .MountedItemsStyle-containerBlockGarage, .ListItemsComponentStyle-itemsListContainer`;
  const panels = `${FRIEND_LISTS}, ${FR_BOX}, [data-tk-invhistory]`;
  const lobby = [...document.querySelectorAll(foreground ? panels : screens + ', ' + panels)]
    .some(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && freeAt(el, r); });
  if (lobby) friendRequest(nav, store, s, foreground);
}

// Pause can start the request before the picker mounts. The in-battle list
// also opens Friends. Neither route needs to wait for an online row.
function askListInvite(nav, store) {
  if ((settings.friendBattles === false && !invHistory.view) || !nav.inBattle(store)) return;
  const s = friendSession(nav, store);
  if (friendReady(nav, store, s) || document.querySelector(RESULTS_SEL)) return;
  if (!hud._bt || hud._bt.done || Date.now() - hud._bt.start < 3000 || Date.now() - s.asked < 1500) return;
  const box = invHistory.view || document.querySelector(FRIEND_LISTS) || document.querySelector(FR_BOX);
  const br = box && box.getBoundingClientRect();
  const onScreen = !!(br && br.width && br.height && freeAt(box, br));
  if (!onScreen) {
    const pause = [...document.querySelectorAll('[class*="BattlePauseMenuComponentStyle-"]')]
      .some(x => { const r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
    if (!pause || !(afkLeft(store) > 0)) return;
  }
  if (friendBattleSafe()) friendRequest(nav, store, s, !!onScreen);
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
 * A reordered or missing favourite must never queue the card at its old position.
 * Leave the Modes page open for manual selection if its name no longer matches.
 */
function openMode(f) {
  if (!document.getElementById('tk-modepick-css')) {
    const st = document.createElement('style');
    st.id = 'tk-modepick-css';
    st.textContent = `html[data-tk-modepick] ${MODE_CARD} { visibility: hidden !important; }`;
    document.head.append(st);
  }
  withPickWindow((_cards, tiles) => {
    if (tiles.modes.off) return;
    const html = document.documentElement;
    const reveal = () => html.removeAttribute('data-tk-modepick');
    html.setAttribute('data-tk-modepick', '');
    tiles.modes.el.click();
    waitForLobbyChoice(() => {
      const cards = [...document.querySelectorAll(MODE_CARD)];
      const card = cards.find(c => tabKey(c.querySelector('h2')?.textContent) === tabKey(f.name));
      if (!card && (!cards.length || cards.some(c => !c.querySelector('h2')?.textContent.trim()))) return null;
      return { card };
    }, ({ card }) => {
      reveal();
      if (card) card.click();
      else lobbyToast('That favourite is unavailable. Choose a mode.');
    }, reveal, 4000);
  }, 'modes');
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
  cancelLobbyChoice?.();
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !store) return;
  // a battle of that type: its format object, selected the way the game's format cards do
  const b = nav.loaded(store) ? (nav.allBattles(store) || []).find((x) => tabKey(x.formatName) === tabKey(name)) : null;
  try {
    if (b && b.format) store.cas(nav.selectFormat(b.format));
    store.cas(nav.list());
  } catch (e) { hud.warn('favourite', e); return; }
  if (b && b.format) return;
  // Otherwise click its tab once the list is there, unless the user moved on.
  waitForLobbyChoice(() => listTab(name), tab => tab.click(), () => {}, 5000);
}
// The favourite picker and the battle link's Paste menu share one set of dismissal handlers.
let lobbyMenu = null;
function checkLobbyMenu() {
  const owner = lobbyMenu?._owner;
  if (owner && (!owner.isConnected || owner.closest('[inert]') || !owner.checkVisibility({ visibilityProperty: true }))) lobbyMenu._close();
}
window.addEventListener('keydown', e => {
  if (!lobbyMenu || e.key !== 'Escape') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  lobbyMenu._close();
}, true);
function chooseMenu(x, y, title, items, owner) {
  lobbyMenu?._close();
  document.querySelectorAll('[data-tk-linkmenu]').forEach(e => e.remove());
  const menu = document.createElement('div');
  lobbyMenu = menu;
  menu._owner = owner;
  menu.setAttribute('data-tk-linkmenu', '');
  menu.style.cssText = 'position:fixed;z-index:2147483000;min-width:min(12em,100vw - 8px);max-width:calc(100vw - 8px);max-height:calc(100vh - 8px);'
    + 'overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere;padding:.35em 0;border-radius:.375em;box-sizing:border-box;'
    + 'background:rgba(0,25,38,.97);border:1px solid rgba(255,255,255,.12);box-shadow:0 .5em 1.5em rgba(0,0,0,.5);'
    + 'font-family:RubikRegular,sans-serif;font-size:15px;color:#fff;user-select:none';
  // (in and out quickly: a fade with a small slide from its top; a closing menu no longer takes clicks)
  const SHUT = 'translateY(-.35em) scale(.98)';
  const close = () => {
    if (menu._closing) return;
    menu._closing = true;
    menu.setAttribute('data-tk-closing', '');
    if (lobbyMenu === menu) lobbyMenu = null;
    window.removeEventListener('mousedown', away, true);
    window.removeEventListener('blur', close);
    window.removeEventListener('resize', close);
    menu.style.pointerEvents = 'none';
    menu.style.opacity = '0';
    menu.style.transform = SHUT;
    setTimeout(() => menu.remove(), 140);
  };
  menu._close = close;
  const away = (e) => { if (!menu.contains(e.target)) close(); };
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
    el.style.cssText = `padding:.45em 1.1em;cursor:pointer;white-space:normal;${it.on ? 'color:#ffd24a' : ''}`;
    el.addEventListener('mouseenter', () => { el.style.background = 'rgba(255,255,255,.08)'; });
    el.addEventListener('mouseleave', () => { el.style.background = ''; });
    el.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    el.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (menu._closing) return;
      close();
      if (owner.isConnected) it.act();
    });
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
  window.addEventListener('mousedown', away, true);
  window.addEventListener('blur', close);
  window.addEventListener('resize', close);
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
    ], fav);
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
    const text = document.createElement('span');
    text.style.cssText = 'min-width:0;overflow:hidden;text-overflow:ellipsis';
    text.textContent = fv ? fv.name : 'Favourite';
    go.append(star, text);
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
