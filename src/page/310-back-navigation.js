/*
 * The 2FA step ("Security code", screen Entrance.Login2FA) has no way back to the password form (0.2.15, his wish):
 * a "Back" link left in the row of the game's "Cannot enter" link, in its look. Click = the game's own back (the step
 * was pushed onto the screen stack: GoTo(Entrance.Login2FA, history)); still there 0.4 s later: the page starts again
 * (no login saved yet: the login screen).
 */
function loginBack() {
  try { loginFocus(); } catch (e) { hud.warn('login focus', e); }
  const nav = window.__tkNav, store = lobbyStore();
  let el = document.querySelector('[data-tk-2faback]');
  const input = store && nav && gameScreen(store) === 'Entrance.Login2FA'
    && [...document.querySelectorAll('input')].find((x) => x.offsetParent && !/^(hidden|checkbox|password)$/.test(x.type));
  if (!input) { if (el) el.remove(); return; }
  // (the code field gets the focus once per showing of the step: type the code right away, 0.2.15, his wish; the
  // form also has a hidden decoy text input: the code field is the one limited to 6)
  const code = document.querySelector('form input[maxlength="6"]') || input;
  if (hud._2faFocus !== code) {
    hud._2faFocus = code;
    const a = document.activeElement;
    if (!(a && a !== code && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.offsetParent)) { try { code.focus(); } catch (e) { /* */ } }
  }
  const ir = input.getBoundingClientRect();
  // ("Cannot enter": the lowest text under the field, within its width and 160 px)
  let link = null, lr = null;
  for (const x of document.querySelectorAll('body *')) {
    if (x.closest('[data-tk-2faback]') || ![...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const r = x.getBoundingClientRect();
    if (!r.width || r.top < ir.bottom || r.top > ir.bottom + 160 || r.left < ir.left - 4 || r.right > ir.right + 4) continue;
    if (!lr || r.top > lr.top) { link = x; lr = r; }
  }
  if (!link) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.setAttribute('data-tk-2faback', '');
    el.textContent = 'Back';
    el.style.cssText = 'position:fixed;z-index:2147483000;cursor:pointer;white-space:nowrap;';
    el.addEventListener('mouseenter', () => { el.style.textDecoration = 'underline'; });
    el.addEventListener('mouseleave', () => { el.style.textDecoration = ''; });
    el.addEventListener('click', () => {
      el.remove();
      const s = lobbyStore();
      try { s.cas(window.__tkNav.back()); } catch (e) { hud.warn('2FA back', e); }
      setTimeout(() => { if (gameScreen(lobbyStore()) === 'Entrance.Login2FA') location.reload(); }, 400);
    });
    document.body.append(el);
  }
  const cs = getComputedStyle(link);
  for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'color', 'lineHeight', 'letterSpacing']) if (el.style[k] !== cs[k]) el.style[k] = cs[k];
  const left = `${Math.round(ir.left)}px`, top = `${Math.round(lr.top)}px`;
  if (el.style.left !== left) el.style.left = left;
  if (el.style.top !== top) el.style.top = top;
}
window.addEventListener('resize', () => { try { if (document.querySelector('[data-tk-2faback]')) loginBack(); } catch (e) { /* next tick */ } });
/*
 * The login form (Entrance.LoginByPassword, 0.2.15, his wish): its first empty field (the name; after the 2FA step's
 * Back the password) gets the focus once per showing of the form: type right away. Not while another field has it.
 */
function loginFocus() {
  if (gameScreen(lobbyStore()) !== 'Entrance.LoginByPassword') { hud._loginFocus = null; return; }
  const vis = (x) => x && x.offsetParent;
  const name = [...document.querySelectorAll('form input:not([type=password]):not([type=hidden]):not([type=checkbox])')].find(vis);
  const pass = [...document.querySelectorAll('form input[type=password]')].find(vis);
  if (!name || hud._loginFocus === name) return;
  hud._loginFocus = name;
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && vis(a)) return;
  const to = !name.value ? name : pass && !pass.value ? pass : null;
  if (to) { try { to.focus(); } catch (e) { /* */ } }
}
function clanWatch() {
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !store) return;
  const ret = hud._footRet;
  if (!ret || ret.kind !== 'clan') return;
  ret.watch = true;
  const clanScreen = name => /^Lobby\.(Self)?Clans\./.test(name);
  let seen = clanScreen(gameScreen(store)), listSince = 0, listInput;
  const step = () => {
    if (hud._footRet !== ret) return;
    if (window.__tkNav !== nav || lobbyStore() !== store || Date.now() - ret.at > 600000) { hud._footRet = null; return; }
    const name = gameScreen(store);
    if (clanScreen(name)) { seen = true; listSince = 0; }
    else if (seen && name === 'Lobby.Home') {
      hud._footRet = null;
      // The game's automatic second Back and a player's quick second Back land on the same screen.
      if (listSince && screenWatch.input !== listInput) return;
      try { store.cas(nav.list()); } catch (e) { hud.warn('back to the battle list', e); }
      return;
    } else if (name === 'Lobby.Battles.List') {
      // (passing through on the way back; if it stays, the list was there after all: done)
      if (seen && !listSince) { listSince = Date.now(); listInput = screenWatch.input; }
      if (listSince && Date.now() - listSince > 1500) { hud._footRet = null; return; }
    } else if (name) { hud._footRet = null; return; } // Also retire a failed open when leaving the list.
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
/*
 * Any clan page opened from the battle list (0.2.18, his find: a player's name in the list > their clan > back landed
 * on the main menu): the same watch as the strip's clan button, started by the screen watch below when the list goes
 * straight to a clan screen (unless one runs already).
 */
/*
 * And from ANY screen (0.2.18, his wish: back always to the previous screen): the game's back from a screen opened over
 * the battle list lands on the list, finds its data dropped and steps back once more by itself, to Lobby.Home (the
 * official game does it too). Watched every frame and around every action of the store (0.2.25, found by the live test: both
 * steps can fall into one frame: back from the garage went to the main menu now and then): Lobby.Battles.List reached from
 * another screen (not Home) and left for Lobby.Home within 1.5 s with no click / key of yours in between = that second step:
 * the list opens again, next frame. Going to the main menu yourself (a click or key, or the list shown longer) is left alone.
 */
const screenWatch = { prev: '', listAt: 0, input: 0, reopen: false, seen: null, checked: -Infinity };
for (const t of ['pointerdown', 'keydown']) window.addEventListener(t, () => { screenWatch.input = performance.now(); }, true);
function screenSee(name) {
  const w = screenWatch;
  if (!name || name === w.prev) return;
  // Once the game leaves the exit screen, even a return to it is a new destination.
  if (hud._battleExit && name !== hud._battleExit.screen) hud._battleExit.store = null;
  const now = performance.now(), clan = !!(hud._footRet && hud._footRet.kind === 'clan');
  if (name === 'Lobby.Battles.List' && w.prev && w.prev !== 'Lobby.Home') w.listAt = now;
  else if (name === 'Lobby.Home' && w.prev === 'Lobby.Battles.List' && w.listAt && now - w.listAt < 1500 && w.input < w.listAt && !clan && !accInBattle()) {
    w.listAt = 0;
    w.reopen = true;
  } else if (name !== 'Lobby.Battles.List') w.listAt = 0;
  // (a clan page straight from the list: the strip's clan watch, which also catches a back that skips the list's frame)
  if (w.prev === 'Lobby.Battles.List' && /^Lobby\.(Self)?Clans\./.test(name) && !clan && !accInBattle()) {
    hud._footRet = { kind: 'clan', at: Date.now(), phase: 'away' };
    clanWatch();
  }
  w.prev = name;
  try { bgPicPlace(); } catch (e) { /* the tick */ }
}
/** The store's actions: the screen looked at before and after each (only when the game's screen state is another one). */
function hookScreens(store) {
  if (!store || store.__tkScreenHook || typeof store.cas !== 'function') return;
  const orig = store.cas;
  const look = () => {
    try {
      const f = store.bas_1, o = hud._scrKey && f ? f[hud._scrKey] : null;
      if (o && o === screenWatch.seen) return;
      screenWatch.seen = o;
      screenSee(gameScreen(store));
    } catch (e) { /* the frame watch */ }
  };
  store.cas = function () {
    look();
    const r = orig.apply(this, arguments);
    look();
    return r;
  };
  store.__tkScreenHook = true;
}
(function screenStep() {
  if (window.__tkRpSkip) return;
  try {
    const nav = window.__tkNav, store = nav ? lobbyStore() : null;
    if (store) {
      hookScreens(store);
      // The action hook already saw this state. Check object replacement every frame and
      // still poll for an in-place change, a missed action or a replacement store.
      const state = hud._scrKey && store.bas_1[hud._scrKey], now = performance.now();
      if (state && state === screenWatch.seen && screenWatch.store === store && !screenWatch.reopen &&
          now >= screenWatch.checked && now - screenWatch.checked < 100) return;
      const name = gameScreen(store);
      screenWatch.store = store;
      screenWatch.seen = store.bas_1[hud._scrKey];
      screenWatch.checked = now;
      screenSee(name);
      if (screenWatch.reopen) {
        screenWatch.reopen = false;
        if (name === 'Lobby.Home') { try { store.cas(nav.list()); } catch (e) { hud.warn('back to the battle list', e); } }
      }
    }
  } catch (e) { /* next frame */ } finally { requestAnimationFrame(screenStep); }
}());
function footReturnTick() {
  const ret = hud._footRet;
  if (!ret) return;
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !store || accInBattle() || Date.now() - ret.at > 600000) { hud._footRet = null; return; }
  const play = document.querySelector(`.${MS}playButtonContainer`);
  const menuFree = !!play && play.getClientRects().length > 0 && coverAt(play, play.getBoundingClientRect()) === 'free';
  const toList = () => { hud._footRet = null; try { store.cas(nav.list()); } catch (e) { hud.warn('back to the battle list', e); } };
  if (ret.kind === 'news') {
    if (ret.phase === 'toMenu') {
      if (menuFree) { ret.phase = 'open'; ret.openAt = Date.now(); footRun(0); return; }
      // (the list opened from another screen (Pro battles ...): one back step lands there; up to 3, 1.2 s apart)
      if ((ret.backs || 1) < 3 && Date.now() - (ret.backAt || ret.at) > 1200) {
        ret.backs = (ret.backs || 1) + 1; ret.backAt = Date.now();
        try { store.cas(nav.back()); } catch (e) { hud._footRet = null; }
      } else if ((ret.backs || 1) >= 3 && Date.now() - (ret.backAt || ret.at) > 3000) hud._footRet = null;
      return;
    }
    if (!menuFree) { ret.seen = true; return; } // (the news window over the main menu)
    if (ret.seen) toList(); // (closed again)
    else if (Date.now() - ret.openAt > 2500) hud._footRet = null; // (never showed: stays on the main menu)
    return;
  }
  // clan: away on its page, then the main menu (its back): the list again (only without the store watch, clanWatch)
  if (ret.watch) return;
  if (!menuFree) { ret.seen = true; return; }
  if (ret.seen || Date.now() - ret.at > 1500) toList();
}
function footRun(i, active) {
  const F = window.__tkFooterF, it = (window.__tkFooter || [])[i];
  if (!F || !it) return;
  try { if (typeof it[F.canShow] === 'function' && !it[F.canShow]()) return; } catch (e) { /* as shown */ }
  if (it[F.enabled] === false) return;
  const go = () => { try { it[F.onClick](); } catch (e) { hud.warn('footer button', e); } };
  const load = it[F.loadData], done = it[F.isLoaded];
  if (typeof load !== 'function') { go(); return; }
  try { load(); } catch (e) { /* the click still goes */ }
  const t0 = Date.now();
  const wait = () => {
    if (active && !active()) return;
    let ok = true;
    try { ok = typeof done !== 'function' || !!done(); } catch (e) { ok = true; }
    if (ok) go(); else if (Date.now() - t0 < 5000) setTimeout(wait, 100);
  };
  wait();
}
/*
 * The garage from the battle list (0.2.25, his wish: the strip's garage button and G): the main menu's GARAGE item itself
 * (patch listGarage: window.__tkGarage). Its GoTo keeps the battle list to go back to (the screen watch above opens the
 * list again when the game steps on to the main menu). Not in a battle.
 */
function garageReady() {
  const G = window.__tkGarage;
  try { return !!(G && typeof G.go === 'function' && !accInBattle() && G.show()); } catch (e) { return false; }
}
function openGarage() {
  if (!garageReady() || hud._garageAt > Date.now() - 1000) return;
  hud._garageAt = Date.now();
  // (the game's own way for this item: its loading screen until the garage is there. The first time it can take a while:
  // waiting without a sign and at most 5 s, as the strip's buttons do, a click seemed to do nothing, his find)
  const G = window.__tkGarage, nav = window.__tkNav, store = lobbyStore();
  if (!nav || !nav.goLoad || !store) return;
  try { store.cas(nav.goLoad(G.go, G.load, G.loaded)); } catch (e) { hud.warn('garage from the battle list', e); }
}
function footerTick() {
  try { footReturnTick(); } catch (e) { hud.warn('footer round trip', e); hud._footRet = null; }
  const fk = keyText(ownKey('friendsKey', FRIENDS_KEY));
  // the main menu: its own buttons; the friends one gets its key label; look and place copied
  const real = FOOT_CLS.map((c) => document.querySelector(`.FooterComponentStyle-${c}`));
  if (real[2] && real[2].getClientRects().length) keyBadge(real[2], fk, 'data-tk-fkey');
  // the game's own footer on the battle list (patch listFooterReal): placed like the copies were, no copies then
  const onList = document.querySelector(`.${PB}battlesContainer, .${PB}scrollBattlePick`);
  // (no battle list: the strip goes, and the game's footer is its own again. 0.2.15: nothing removed it; where the game
  // kept the footer's container into another screen, the strip's tab stayed on screen)
  if (!onList) {
    document.querySelectorAll('[data-tk-lfstrip]').forEach((x) => x.remove());
    document.querySelectorAll('[data-tk-lfoot]').forEach((x) => x.removeAttribute('data-tk-lfoot'));
  }
  if (onList && realListFooter(onList)) {
    const old = document.querySelector('[data-tk-footer]');
    if (old) old.remove();
    return;
  }
  colLine(null, null);
  if (!onList && real.every((el) => el && el.getClientRects().length)) {
    const rects = real.map((el) => el.getBoundingClientRect());
    const sig = `${innerWidth}x${innerHeight}|${rects.map((r) => `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}`).join('|')}`;
    if (!hud._foot || hud._foot.sig !== sig || Date.now() - hud._foot.at > 5000) {
      const items = real.map((el, i) => {
        const c = el.cloneNode(true);
        c.querySelectorAll('[data-tk-fkey], [data-tk-numkey]').forEach((x) => x.remove());
        c.removeAttribute('id');
        // (its text size where it sits: the copies sized themselves from the battle list's and came out bigger)
        const pcs = getComputedStyle(el.parentElement || el);
        // (where its icon starts inside it: the copies are placed by their icons)
        const ir = (footIcon(el) || el).getBoundingClientRect();
        return { clone: c, r: rects[i], iconDx: ir.left - rects[i].left, iconW: ir.width, fs: pcs.fontSize, lh: pcs.lineHeight, ff: pcs.fontFamily };
      });
      hud._foot = { sig, at: Date.now(), W: innerWidth, H: innerHeight, items };
    }
  }
  // the battle list (lobby, not covered): the copies at the same spot
  let box = document.querySelector('[data-tk-footer]');
  const list = document.querySelector(`.${PB}battlesContainer`) || document.querySelector(`.${PB}scrollBattlePick`);
  const show = settings.listFooter !== false && hud._foot && window.__tkFooter && window.__tkFooterF && !accInBattle()
    && list && list.getClientRects().length && coverAt(list, list.getBoundingClientRect()) === 'free'
    && !hud._histOpen && !document.querySelector('[data-tk-presets]');
  if (!show) { if (box) box.remove(); footPad(null, 0); return; }
  if (!box || box._sig !== hud._foot.sig) {
    if (box) box.remove();
    box = document.createElement('div');
    box.setAttribute('data-tk-footer', '');
    box._sig = hud._foot.sig;
    box.style.cssText = 'position:fixed;inset:0;z-index:5;pointer-events:none';
    // (a strip in the page's background behind the buttons: battle rows scrolling down there slide under it instead of
    // showing through the icons; it takes their clicks too)
    const strip = document.createElement('div');
    strip.setAttribute('data-strip', '');
    strip.style.cssText = 'position:absolute;pointer-events:auto';
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel']) strip.addEventListener(t, (e) => e.stopPropagation());
    box.append(strip);
    box._items = [];
    hud._foot.items.forEach((x, i) => {
      const w = document.createElement('div');
      w.style.cssText = `position:absolute;pointer-events:auto;transform-origin:0 0;font-size:${x.fs};line-height:${x.lh};font-family:${x.ff}`;
      const c = x.clone.cloneNode(true);
      w.append(c);
      for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) w.addEventListener(t, (e) => e.stopPropagation());
      w.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); footFromList(i); });
      box.append(w);
      box._items.push(w);
    });
    document.body.append(box);
  }
  // (the game scales its interface with the window: same height from the bottom, sizes along with the height; across:
  // the first icon as far right of the create button's border as the icons are from each other (news to chat), the
  // rest keep their spacing)
  const s = innerHeight / hud._foot.H;
  const its = hud._foot.items;
  const cell = createButtonCell();
  const cr = cell && cell.getBoundingClientRect();
  let x0 = its[0].r.left * s;
  if (cr && cr.width) {
    const iconGap = ((its[1].r.left + its[1].iconDx) - (its[0].r.left + its[0].iconDx + its[0].iconW)) * s;
    x0 = cr.right + Math.max(0, iconGap) - its[0].iconDx * s;
  }
  box._items.forEach((w, i) => {
    const r = its[i].r;
    const want = { left: `${Math.round(x0 + (r.left - its[0].r.left) * s)}px`, top: `${Math.round(innerHeight - (hud._foot.H - r.top) * s)}px`,
      width: `${Math.round(r.width)}px`, height: `${Math.round(r.height)}px`, transform: s === 1 ? '' : `scale(${s.toFixed(4)})` };
    for (const k in want) if (w.style[k] !== want[k]) w.style[k] = want[k];
    if (i === 2) keyBadge(w.firstChild, fk, 'data-tk-fkey');
  });
  // the strip: from the create button's right edge (else a gap left of the first button) to a gap past the last one,
  // as tall as the create button (else the buttons' height); the page's own background colour
  const strip = box.querySelector(':scope > [data-strip]');
  const b0 = box._items[0].getBoundingClientRect(), bN = box._items[box._items.length - 1].getBoundingClientRect();
  const iconGap = Math.max(0, ((its[1].r.left + its[1].iconDx) - (its[0].r.left + its[0].iconDx + its[0].iconW)) * s);
  const sx = cr && cr.width ? cr.right : b0.left - iconGap;
  const sy = cr && cr.height ? cr.top : Math.min(b0.top, bN.top) - iconGap / 2;
  const sh = cr && cr.height ? cr.height : Math.max(b0.bottom, bN.bottom) - sy + iconGap / 2;
  // (right end: the clan icon's right edge plus the same gap as on the left, not its wider click area)
  const last = its[its.length - 1];
  const iconRight = bN.left + (last.iconDx + last.iconW) * s;
  const bg = footPageBg(list);
  const sw = { left: `${Math.round(sx)}px`, top: `${Math.round(sy)}px`, width: `${Math.max(0, Math.round(iconRight + iconGap - sx))}px`,
    height: `${Math.round(sh)}px`, backgroundColor: bg.color, backgroundImage: bg.image, backgroundAttachment: 'fixed',
    backgroundSize: bg.size, backgroundPosition: bg.pos, backgroundRepeat: bg.repeat };
  for (const k in sw) if (strip.style[k] !== sw[k]) strip.style[k] = sw[k];
  // the list: as much room at its end as the strip covers of it, so its last battle can be scrolled above the strip
  footPad(list, sy);
}
