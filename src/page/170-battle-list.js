/** The battle list's own parts (columns, friend counts): every second and right after the list changes. */
function listTick() {
  perfStep('darker background', darkBg);
  perfStep('background picture', bgPicPlace);
  perfStep('chat log card', chatLogCard);
  perfStep('chat log text', chatLookCss);
  perfStep('settings over the main menu', settingsOverlay);
  perfStep('battle link box', linkBox);
  perfStep('battle list tabs', learnTabs);
  perfStep('modes page', learnModes);
  perfStep('play window names', readPickWindow);
  perfStep('play buttons', playQuick);
  perfStep('favourite button', playFavourite);
  // (after the quick buttons: the link field goes under them, the history button above the news)
  perfStep('menu link box', menuLinkBox);
  if (lobbyMenu) perfStep('menu visibility', checkLobbyMenu);
  perfStep('match history button', historyButton);
  perfStep('replay map pictures', replayMaps);
  perfStep('account switcher', () => { accCapture(); accButton(); });
  perfStep('2FA back', loginBack);
  perfStep('top bar clock', topClock);
  perfStep('tweaked plank', tweakedPlank);
  perfStep('profile name', profileName);
  perfStep('profile manager', () => { profileManager(); profileManagerAhead(); });
  perfStep('battle creation all on/off', optionsAllLinks);
  perfStep('news corners', newsCorners);
  perfStep('battle list hover', listHoverFix);
  perfStep('battle presets', presetButton);
  perfStep('battle list preload', preloadList);
  // (a paint picked by the client: the game's rarity restore stays off until the garage is left (patch paintRarity))
  if (window.__tkPaintPick && !document.querySelector('.GarageCommonStyle-garageContainer, .GarageMenuComponentStyle-garageMenuContainer')) window.__tkPaintPick = 0;
  perfStep('garage bar', garageBar);
  perfStep('paints card', paintsCard);
  perfStep('garage presets', garagePresetTick);
  perfStep('garage search', garageSearch);
  perfStep('augment search', altSearch);
  perfStep('battle list columns', listColumns);
  perfStep('battle list friends', listFriends);
  perfStep('number keys', numKeyTick);
  perfStep('footer buttons', footerTick);
  perfStep('Esc ends the search', mmSearchTick);
  perfStep('copy link key', copyLinkBadge);
}
let listTickQueued = false, listFullFrame = false;
// Text in game rows often changes without a new element. Observe character data only
// in the live table. A ticker, a badge or a search result must not wake the entire lobby.
const listDecorations = '[data-tk-ft],[data-tk-col],[data-tk-gsuggest],[data-tk-asuggest],[data-tk-toast],[data-tk-clock],#tk-hud-ui';
function listDecoration(m) {
  const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
  // Opening or closing History affects the footer. Its rows and hover effects don't.
  return !!el?.closest(listDecorations + ',[data-tk-hist]') || (m.type === 'childList' &&
    [...m.addedNodes, ...m.removedNodes].every(n => n.nodeType === 1 && n.matches(listDecorations)));
}
function watchList() {
  let table = null, rowFrame = 0;
  const rows = new MutationObserver(changes => {
    if (rowFrame || listTickQueued || changes.every(listDecoration)) return;
    rowFrame = requestAnimationFrame(() => {
      rowFrame = 0;
      if (listTickQueued || !table?.isConnected) return;
      perfStep('battle list columns', listColumns);
      perfStep('battle list friends', listFriends);
    });
  });
  const bindTable = () => {
    const next = document.querySelector('.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick');
    if (table === next) return;
    rows.disconnect();
    table = next;
    if (table) rows.observe(table, { characterData: true, subtree: true });
  };
  bindTable();
  const queue = () => {
    if (listTickQueued) return;
    listTickQueued = true;
    requestAnimationFrame(function listFrame() {
      listTickQueued = false;
      bindTable();
      const full = listFullFrame;
      listFullFrame = false;
      // Start on the panel shell, even before the game mounts its first online row.
      if (full || hud._frVisible || hud._frWaiting || document.querySelector(FRIEND_LISTS + ', ' + FR_BOX + ', [class*="BattlePauseMenuComponentStyle-"]')) {
        perfStep('friend battles', friendPanelTick);
      }
      if (full || table || document.querySelector(`.${ANN}mainContainer, [data-tk-menulink], .${MS}playButtonContainer, [data-tk-playrow], [data-tk-presetbtn], [data-tk-lfstrip], .${BP}modeCards, ${MODE_CARD}, ${CREATE_CARDS.join()}, .GarageCommonStyle-garageContainer, [data-tk-gbar], [data-tk-paintbox], [data-tk-gsearch], .BattleOptionsComponentStyle-commonBlockCheckBoxCreateBattle, .SettingsComponentStyle-scrollingMenu, [data-tk-profiles], [class*="ScrollingCardsComponentStyle-"]`)) { listTick(); return; }
      // (the account button as soon as the top bar is there, on any screen)
      perfStep('account switcher', accButton);
      perfStep('top bar clock', topClock);
      perfStep('profile name', profileName);
      perfStep('Esc ends the search', mmSearchTick); // (the search notice: Esc at once)
      // (the 2FA step's Back: at once, not on the next tick; only while nobody is logged in: no cost in the lobby / battles)
      perfStep('2FA back', () => { if (!hud._accMe || document.querySelector('[data-tk-2faback]')) loginBack(); });
    });
  };
  new MutationObserver(changes => {
    if (!listTickQueued && !changes.every(listDecoration)) queue();
  }).observe(document.body, { childList: true, subtree: true });
  // (the window resizing changes no element, nor do the game's slide-in animations: follow them
  // too, so the client's parts land where they belong)
  const soon = (e) => {
    if (e.target?.closest?.('[data-tk-hist]')) return;
    listFullFrame = true;
    queue();
  };
  window.addEventListener('resize', soon);
  document.addEventListener('fullscreenchange', soon);
  document.fonts?.addEventListener('loadingdone', soon);
  document.addEventListener('animationend', soon, true);
  document.addEventListener('transitionend', soon, true);
}

/*
 * Battle list: how many friends are in each team, as a green person icon + number left of the
 * left team's count and right of the right team's ("[👤1] 4 VS 4 [👤1]"; in DM after the count).
 * The players cell is drawn by a component with the battle id in its props, found through
 * React's fiber on the cell (the rows themselves have no id).
 */
const FT_ICON = '<svg viewBox="0 0 24 24" width="1em" height="1em" style="display:block"><circle cx="12" cy="7.5" r="4.2" fill="currentColor"/>'
  + '<path d="M3.5 21c.6-4.6 4-7.2 8.5-7.2s7.9 2.6 8.5 7.2z" fill="currentColor"/></svg>';
function reactBattleId(el) {
  const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
  let f = k && el[k];
  for (let i = 0; f && i < 10; i++, f = f.return) {
    const p = f.memoizedProps;
    if (p && typeof p === 'object' && p.battleId != null) return p.battleId;
  }
  return null;
}
/** The pill: green person icon + white number, beside the team counts (placed by listFriends). */
function friendBadge(side, n) {
  const el = document.createElement('span');
  el.setAttribute('data-tk-ft', side);
  // sizes in em of the cell's text (the game scales its interface with the window through font sizes);
  // at a 16px cell font these are 20px high, 12px icon and number
  el.style.cssText = 'position:absolute;top:50%;transform:translateY(-50%);box-sizing:border-box;display:flex;align-items:center;'
    + 'gap:.25em;height:1.25em;padding:0 .44em 0 .31em;border-radius:.625em;white-space:nowrap;pointer-events:auto;'
    + 'background:linear-gradient(180deg,rgba(118,255,51,.22),rgba(118,255,51,.1));border:max(1px,.0625em) solid rgba(118,255,51,.45)';
  const icon = document.createElement('span');
  // (a hair higher: the icon's shoulders make it look lower than the number)
  icon.style.cssText = 'display:flex;width:.75em;height:.75em;color:#76ff33;transform:translateY(-.05em)';
  icon.innerHTML = FT_ICON.replace('width="1em" height="1em"', 'width="100%" height="100%"');
  const num = document.createElement('span');
  num.style.cssText = 'font-size:.75em;line-height:1;font-weight:700;color:#fff;font-variant-numeric:tabular-nums';
  num.textContent = String(n);
  el.append(icon, num);
  
  return el;
}
/*
 * Battle list: a field for a battle link (".../#/battle=2aaaaabafedcff8b", or just the id) between
 * the V and Q hints. Enter or the magnifier: the battle opens in the list, on its tab, selected (as
 * "Go to battle" does). The game reads such links only from the address when the page loads, so the
 * client looks the id up in the battle list (asking the server for the list when it isn't loaded).
 */
const LINK_ICON = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">'
  + '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>';
/**
 * A battle link field (input + magnifier; Enter, the magnifier or right click "Paste and go" open
 * the battle). `look`: its box style; `base`: the transform it keeps (the shake goes around it).
 */
function linkField(placeholder, look, base) {
  const box = document.createElement('div');
  box._base = base || '';
  box._placeholder = placeholder;
  box.style.cssText = `display:flex;align-items:center;box-sizing:border-box;transition:border-color .15s;${look}`;
  const input = document.createElement('input');
  input.setAttribute('data-tk-input', '');
  input.type = 'text';
  input.spellcheck = false;
  input.placeholder = placeholder;
  input.style.cssText = 'flex:1;min-width:0;height:100%;box-sizing:border-box;padding:0 .2em 0 .7em;border:0;outline:0;background:transparent;'
    + 'color:#fff;font:inherit;font-size:.85em';
  const go = document.createElement('button');
  go.type = 'button';
  go.style.cssText = 'flex:none;width:2em;height:100%;padding:0 .45em;border:0;background:transparent;color:rgba(255,255,255,.8);cursor:pointer;display:flex;align-items:center';
  go.innerHTML = LINK_ICON;
  const run = () => openBattleLink(input.value, box);
  input._onEnter = run;
  input._onEscape = () => { input.value = ''; input.blur(); };
  go.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); run(); });
  box.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); linkMenu(e.clientX, e.clientY, input, run); });
  for (const t of ['mousedown', 'pointerdown', 'click']) box.addEventListener(t, (e) => e.stopPropagation());
  box.append(input, go);
  return box;
}
/*
 * Main menu: the same field under the quick buttons below PLAY, as wide as them (the menu list moves
 * down for it, see playQuick). Without the quick buttons: right above the announcements banner.
 * In the look of the menu's dark panels, fixed to the screen.
 */
const ANN = 'AnnouncementHomeScreenComponentStyle-';
const menuLinkOn = () => settings.battleLink !== false && !!window.__tkNav && !!window.__tkNav.allBattles;
/**
 * Shown only while nothing of the game lies over `el` (a window, the garage, ...). The client's own parts
 * on top don't count (the PLAY block lies over the hidden PLAY, for one).
 */
// (also the client's own windows and pop-ups: the match history's / presets' dark backdrop is no game
// layer; taken for one, it faded the main menu parts on top of the backdrop's own dimming)
const CLIENT_PARTS = '[data-tk-plank],[data-tk-lfstrip],[data-tk-colline],[data-tk-playrow],[data-tk-quickrow],[data-tk-fav],[data-tk-menulink],[data-tk-optall],[data-tk-presetbtn],[data-tk-paintbox],[data-tk-gbar],[data-tk-gsearch],[data-tk-toast],[data-tk-fb],#tk-hud-ui,'
  + '[data-tk-hist],[data-tk-presets],[data-tk-acc],[data-tk-spotify],[data-tk-spdrop],[data-tk-linkmenu],[data-tk-gsuggest],[data-tk-accnote],[data-tk-footer]';
/**
 * How the game covers `el`: 'free'; 'dim' (a see-through layer over the whole screen, e.g. the servers
 * restart notice: the client's parts dim along, like the game's own); 'hidden' (a window over it)
 * or 'loading' (the lobby is still visible, with clicks and shortcuts blocked).
 */
function coverAt(el, r, at = coverTarget(r)) {
  if (freeAt(el, r, at)) return 'free';
  if (hud._clanLoader?.contains(at)) return 'loading';
  // (a layer: the covering element or one of its parents spans the screen with a see-through background)
  for (let x = at, i = 0; x && x !== document.body && i < 6; x = x.parentElement, i++) {
    const xr = x.getBoundingClientRect();
    if (xr.width >= innerWidth * 0.9 && xr.height >= innerHeight * 0.9) {
      // (the lobby chat's layer over the page, ChatComponentStyle-closeArea (a 35 % grey tint, closes the chat on a click
      // outside; found with a log 0.2.9): the game greys the page itself, the client's parts don't fade on top of it)
      if (String(x.className).split(/\s+/).includes('ChatComponentStyle-closeArea')) return 'free';
      const bg = getComputedStyle(x).backgroundColor;
      const m = bg && bg.match(/rgba\([^)]*,\s*([\d.]+)\)/);
      if (m && +m[1] > 0 && +m[1] < 1) { coverDim = +m[1]; return 'dim'; }
    }
  }
  return 'hidden';
}
/** How dark the last see-through layer coverAt found is (its background's alpha). */
let coverDim = 0.65;
/**
 * The client's main menu part as the game covers it (see coverAt). Dimmed = darkened as much as the game's
 * layer darkens what's under it, not see-through (his find 0.2.25: the hangar showed through at servers restart).
 */
function coverLook(part, kind) {
  if (part.inert !== (kind !== 'free')) part.inert = kind !== 'free';
  const disp = kind === 'hidden' ? 'none' : '', pe = kind === 'dim' ? 'none' : '';
  const fl = kind === 'dim' ? `brightness(${Math.max(0.15, 1 - coverDim).toFixed(2)})` : '';
  if (part.style.visibility !== (disp ? 'hidden' : '')) part.style.visibility = disp ? 'hidden' : '';
  if (part.style.opacity) part.style.opacity = '';
  if (part.style.filter !== fl) part.style.filter = fl;
  if (part.style.pointerEvents !== pe) part.style.pointerEvents = pe;
}
function coverTarget(r) {
  // The topmost element normally answers the question. Walking the entire
  // paint stack is expensive on a long battle list, especially every frame.
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const first = document.elementFromPoint(x, y);
  if (!first || (first.tagName !== 'CANVAS' && !first.closest(CLIENT_PARTS))) return first;
  // (3D views are background: behind the hidden PLAY there's only the hangar's. Which one is the battle's
  // can't be told reliably by its classes: whether a battle covers the lobby is asked by meaning where
  // needed, see presetButton)
  return document.elementsFromPoint(x, y).find(el => el.tagName !== 'CANVAS' && !el.closest(CLIENT_PARTS)) || null;
}
function freeAt(el, r, at = coverTarget(r)) {
  return !at || el.contains(at) || at.contains(el);
}
function menuLinkBox() {
  const play = document.querySelector(`.${MS}playButtonContainer`);
  const row = document.querySelector('[data-tk-playrow]');
  const banner = document.querySelector(`.${ANN}mainContainer`);
  let box = document.querySelector('[data-tk-menulink]');
  const pr = play && play.getBoundingClientRect(), br = banner && banner.getBoundingClientRect();
  // under PLAY when the quick buttons are on (they're right of PLAY; the menu list moves down for the
  // field in playQuick), else above the announcements banner
  const underRow = !!(play && pr.width && row && settings.playButtons !== false);
  const rr = pr;
  if ((!underRow && !(banner && br.width)) || !menuLinkOn()) { if (box) box.remove(); return; }
  if (!box) {
    // (solid: nothing of the hangar shows through)
    box = linkField('Got a battle link? Paste it here to join', 'position:fixed;z-index:5;background:rgb(8,24,34);border:1px solid rgba(255,255,255,.16);'
      + 'box-shadow:0 .25em 1em rgba(0,0,0,.35);font-family:BaseFontMedium,FallbackFontMedium,RubikRegular,sans-serif');
    box.setAttribute('data-tk-menulink', '');
    document.body.append(box);
  }
  let want, shown;
  if (underRow) {
    // under the PLAY block's "Quick access" row (else under the block), as wide as the block
    const fs = parseFloat(getComputedStyle(play).fontSize) || 16;
    const h = Math.round(2.4 * fs), gap = Math.round(0.5 * fs);
    const grid = row.getBoundingClientRect();
    // (from the rows' own places, not their drawn ones: a hovered tile is scaled)
    const quick = document.querySelector('[data-tk-quickrow]');
    const qTop = quick ? parseFloat(quick.style.top) : NaN, qH = quick ? parseFloat(quick.style.height) : NaN;
    const below = Number.isFinite(qTop) && Number.isFinite(qH) ? qTop + qH : grid.top + parseFloat(row.style.height || grid.height);
    want = { left: `${Math.round(grid.left)}px`, top: `${Math.round(below + gap)}px`, width: `${Math.round(parseFloat(row.style.width) || grid.width)}px`, height: `${h}px`,
      fontSize: `${fs}px`, borderRadius: `${Math.round(0.45 * fs)}px` };
    shown = coverAt(play, pr);
  } else {
    const bs = getComputedStyle(banner);
    const fs = parseFloat(bs.fontSize) || 16;
    const h = Math.round(2.6 * fs), gap = Math.round(0.6 * fs);
    want = { left: `${Math.round(br.left)}px`, top: `${Math.round(br.top - gap - h)}px`, width: `${Math.round(br.width)}px`, height: `${h}px`,
      fontSize: `${fs}px`, borderRadius: bs.borderTopLeftRadius && bs.borderTopLeftRadius !== '0px' ? bs.borderTopLeftRadius : `${Math.round(0.3 * fs)}px` };
    shown = coverAt(banner, br);
  }
  for (const k in want) if (box.style[k] !== want[k]) box.style[k] = want[k];
  // dimmed along with a see-through layer of the game, hidden under a window (as the PLAY block)
  if (box.style.display !== 'flex') box.style.display = 'flex';
  coverLook(box, shown);
}
