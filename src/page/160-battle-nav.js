// ------------------------------------------------------------ flag return timers
/*
 * CTF: while a team's flag lies dropped, a countdown (30 s, after which the
 * game returns it) next to that team's score box. It starts when the flag goes
 * from carried to dropped and disappears as soon as the game reports it picked
 * up or back at base. Two HUD elements (blue / red): in the editor they can be
 * moved and resized like the others (and snap to each other); while editing
 * they show as a preview. Their own place is next to their score box, so they
 * go along when the score panel is moved.
 */
const FLAG_RETURN_S = 30;
// Flag messages carry the relation before any Legacy Team Colors swap. Keep
// the deadline on that team, independent of how often the HUD is rebuilt.
function flagState(team, state, now, event, newBox = false) {
  const f = hud._flags[team] || (hud._flags[team] = { dropAt: null });
  if (f.seen > now) { f.state = f.eventAt = undefined; f.dropAt = null; }
  if (event) f.eventAt = now;
  else {
    // The score renderer can trail the event. A new box can also briefly
    // report base. Never ignore a fresh pickup just because the box is new.
    if (now - f.eventAt < 120 && state !== f.state) return f.dropAt;
    if (newBox && state === 0 && f.state === 1) return f.dropAt;
    if (now - f.seen > 3000 && f.state === 2) f.state = undefined;
  }
  // Seeing a dropped flag when joining gives no information about its age.
  if (state !== 1) f.dropAt = null;
  else if (f.dropAt == null && (event || f.state === 2)) f.dropAt = now;
  f.state = state;
  f.seen = now;
  return f.dropAt;
}
function flagCountdown(dropAt, now) {
  if (dropAt == null || dropAt > now) return null;
  const ms = FLAG_RETURN_S * 1000 - (now - dropAt);
  if (ms <= 0) return null;
  return { urgent: ms <= 5000, text: String(Math.ceil(ms / 1000)),
    offset: (100 - ms / (FLAG_RETURN_S * 10)).toFixed(2) };
}
const flagTimerEls = {};
function flagTimerEl(side) {
  let el = flagTimerEls[side];
  if (el && el.isConnected) return el;
  if (!document.getElementById('tk-flagtimer-css')) {
    const st = document.createElement('style');
    st.id = 'tk-flagtimer-css';
    st.textContent = `
.tk-flagtimer{position:fixed;left:0;top:0;z-index:2147482990;pointer-events:none;display:none;align-items:center;gap:.32em;
  --inset:round(nearest,.16em,var(--ft-pixel,1px));--ring:round(nearest,1.2em,var(--ft-pixel,1px));
  padding:var(--inset) .5em var(--inset) .22em;
  border-radius:.5em;background:rgba(0,0,0,.38);white-space:nowrap;
  font-family:'RubikRegular','Rubik','Segoe UI',Arial,sans-serif;font-weight:700;line-height:1;font-variant-numeric:tabular-nums;color:var(--c)}
.tk-flagtimer.on{display:flex}
.tk-flagtimer svg{width:var(--ring);height:var(--ring);transform:rotate(-90deg);flex:none}
.tk-flagtimer circle{fill:none;stroke-width:3.2}
.tk-flagtimer .trk{stroke:rgba(255,255,255,.14)}
.tk-flagtimer .arc{stroke:var(--c);stroke-linecap:round}
.tk-flagtimer .num{min-width:1.15em;width:2ch;text-align:right;text-box:trim-both cap alphabetic}
.tk-flagtimer.urgent .num{animation:tkft .45s ease-in-out infinite alternate}
.tk-flagtimer.preview{opacity:.8}
@keyframes tkft{to{color:#fff}}`;
    (document.head || document.documentElement).append(st);
  }
  el = document.createElement('div');
  el.id = `tk-flagtimer-${side}`;
  el.className = 'tk-flagtimer';
  el.style.setProperty('--c', side === 'blue' ? 'rgb(64,170,255)' : 'rgb(255,82,82)');
  el.innerHTML = '<svg viewBox="0 0 20 20"><circle class="trk" cx="10" cy="10" r="8"/><circle class="arc" cx="10" cy="10" r="8" pathLength="100" stroke-dasharray="100" stroke-dashoffset="0"/></svg><span class="num">30</span>';
  el._arc = el.querySelector('.arc');
  (document.body || document.documentElement).append(el);
  flagTimerEls[side] = el;
  return el;
}
/*
 * Is the battle visible at this point, or is a game screen (settings, garage,
 * chat log, ...) over it? On top there must be the battle canvas or a part of
 * the battle's own interface. Checked a few times a second per spot.
 */
const coverCache = new Map();
function coveredAt(x, y) {
  const key = `${Math.round(x / 8)},${Math.round(y / 8)}`;
  const now = performance.now();
  const c = coverCache.get(key);
  if (c && now - c.at < 200) return c.v;
  let v = false;
  if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight) {
    // top to bottom: invisible layers don't count; the battle (canvas or its own
    // interface) means visible; anything with a real background means covered
    for (const e of document.elementsFromPoint(x, y)) {
      // (menus opened during a battle live inside the battle's own page, so only the canvas counts)
      if (e.tagName === 'CANVAS' || e === document.body || e === document.documentElement) break;
      if (e.id === 'tk-hud-ui') { v = true; break; } // our own menu / editor over it
      const cs = getComputedStyle(e);
      const bg = cs.backgroundColor.match(/[\d.]+/g);
      const alpha = bg ? (bg.length > 3 ? +bg[3] : 1) : 0;
      if (cs.visibility !== 'hidden' && +cs.opacity > 0.3 && (alpha > 0.3 || cs.backgroundImage !== 'none')) { v = true; break; }
    }
  }
  if (coverCache.size > 64) coverCache.clear();
  coverCache.set(key, { v, at: now });
  return v;
}

function blLoaded(store) {
  try { return !!(window.__tkNav && store && window.__tkNav.loaded(store)); } catch (e) { return false; }
}

// A foreign clan replaces the list. Native Back can therefore resume the
// battle. Replace the clan explicitly, keeping the pause session intact.
// The game's list renderer draws nothing until BattlesSelect is loaded.
function blReturnFromClan(visit, store) {
  const nav = window.__tkNav, source = lobbyStore(), start = Date.now();
  const screen = gameScreen(store);
  visit.pending = true;
  const cancel = () => {
    visit.pending = false;
    visit.host?.removeAttribute('data-tk-return');
  };
  let asked = false;
  const active = () => window.__tkNav === nav && lobbyStore() === source && nav.inBattle(store) && !hud._accBusy && !endScreenUp();
  const open = () => {
    try {
      if (hud._blClan !== visit || !store || !active() || !/^Lobby\.Clans\./.test(screen) || gameScreen(store) !== screen) {
        cancel();
        return;
      }
      if (!nav.loaded(store)) {
        const elapsed = Date.now() - start;
        if (elapsed >= 10000) {
          cancel();
          toast('Battle list did not load. Try Back again.', 3000);
          return;
        }
        // Show the inert list immediately. Keep the real clan mounted until
        // the live rows are available, or bring it back if loading fails.
        if (!asked) {
          asked = true;
          visit.host?.setAttribute('data-tk-return', '');
          ipcRenderer.send('tk:log', 'battle clan: requesting the dropped list');
          nav.request(store);
        }
        setTimeout(open, elapsed < 1000 ? 16 : 100);
        return;
      }
      ipcRenderer.send('tk:log', 'battle clan: opening the loaded list');
      backFromPanel(store, nav, nav.list(false), visit.pick);
      const list = screenNow(store);
      setTimeout(() => {
        cancel();
        try {
          if (hud._blClan || !hud._blOn || !active() || screenNow(store) !== list) return;
          const current = gameScreen(store), loaded = blLoaded(store);
          const visible = !!document.querySelector('.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick');
          ipcRenderer.send('tk:log', `battle clan +1s: ${current}, loaded=${loaded}, list=${visible}`);
          // A second unload after mounting needs its own request, even if Back had to load the list.
          if (!loaded && !visible && current === 'Lobby.Battles.List') nav.request(store);
        } catch (err) { hud.warn('battle list after clan', err); }
      }, 1000);
    } catch (err) {
      cancel();
      hud.warn('battle clan return', err);
      toast('Couldn’t open the battle list. Try Back again.', 3000);
    }
  };
  open();
}

/** A game number that may be a Kotlin Long (two 32-bit halves) as a plain number. */
function longNum(v) {
  if (typeof v === 'number') return v;
  if (!v || typeof v !== 'object') return null;
  const parts = Object.values(v).filter((x) => typeof x === 'number');
  if (parts.length !== 2) return null;
  return parts[1] * 4294967296 + (parts[0] >>> 0);
}

/** Milliseconds until the AFK kick while paused, 0 if not paused, null if not known. */
/** The battle's pause menu is on screen. */
function pauseMenuUp() {
  return [...document.querySelectorAll('[class*="BattlePauseMenuComponentStyle-"]')].some((x) => x.getClientRects().length && x.getBoundingClientRect().width > 0);
}
function afkLeft(store) {
  try {
    const nav = window.__tkNav;
    const end = longNum(nav && nav.afk(store || hud._blStore || hud._store));
    if (end == null || end < 1e12) return null;
    const left = end - Date.now();
    return left > 0 && left < 3600e3 ? left : 0;
  } catch (e) { return null; }
}

/**
 * Joining from the battle list during a battle: the server refuses the game's Fight while
 * you're in a battle, so it's held back, the battle is left the way the pause menu's
 * "Leave the battle" does it, and once the lobby has that battle again it's sent.
 */
function hookJoin(store) {
  const nav = window.__tkNav;
  if (!nav || !nav.fightId || !store || store.__tkJoinHook || typeof store.cas !== 'function') return;
  const orig = store.cas;
  store.cas = function (a) {
    try {
      // while joining from a battle, the lobby selecting the battle you left shows your target instead
      if (hud._joinTarget != null && nav.selectId && a) {
        const sid = nav.selectId(a);
        if (sid != null && !nav.sameId(sid, hud._joinTarget)) return orig.call(this, nav.select(hud._joinTarget));
      }
      const id = a && nav.fightId(a);
      if (id != null && hud._blOn && nav.inBattle(store)) { joinAfterLeaving(store, a, id, orig); return undefined; }
    } catch (e) { hud.warn('join', e); }
    return orig.apply(this, arguments);
  };
  store.__tkJoinHook = true;
}

function joinAfterLeaving(store, fight, id, dispatch) {
  const nav = window.__tkNav;
  if (hud._joining) return;
  hud._joinTarget = id;
  try { dispatch.call(store, nav.leave()); } catch (e) { hud.warn('leave for join', e); hud._joinTarget = null; toast('Couldn\u2019t leave the battle', 4000); return; }
  const started = Date.now();
  let readySince = 0, joinedAt = 0;
  const done = () => { clearInterval(hud._joining); hud._joining = null; hud._joinTarget = null; };
  // out of the battle, the game selects the battle you left: keep the one you're joining
  const keepSelection = () => {
    try {
      if (nav.select && !nav.inBattle(store) && nav.hasBattle(store, id) && !nav.selected(store, id)) dispatch.call(store, nav.select(id));
    } catch (e) { /* not there yet */ }
  };
  hud._joining = setInterval(() => {
    keepSelection();
    if (joinedAt) {
      if (Date.now() - joinedAt > 2500) done();
      return;
    }
    let ready = false;
    try { ready = !nav.inBattle(store) && nav.loaded(store) && nav.hasBattle(store, id); } catch (e) { ready = false; }
    if (ready) {
      readySince = readySince || Date.now();
      if (Date.now() - readySince > 800) { // settled in the lobby
        joinedAt = Date.now();
        try { dispatch.call(store, fight); } catch (e) { hud.warn('join after leaving', e); }
      }
    } else readySince = 0;
    if (hud._joining && !joinedAt && Date.now() - started > 20000) {
      done();
      toast('Couldn\u2019t join: the lobby didn\u2019t load in time', 5000);
    }
  }, 150);
}

/**
 * Opens the battle list on a battle (from a friend / the players' menu): its format tab, the
 * battle selected, the list; the way the game's own format tiles open it. During a battle the
 * list opens on top (patch battleList), and joining goes through hookJoin like there.
 */
function goToBattle(store, b) {
  const nav = window.__tkNav;
  if (!nav || !store || !b) return;
  hud._blStore = store;
  hookJoin(store); hookJoin(hud._store);
  try {
    // Replace Friends. The list itself removes older list entries on mount.
    const fromFriends = /^Lobby\.Friends\./.test(gameScreen(store));
    store.cas(nav.selectFormat(b.format));
    store.cas(nav.select(b.battle));
    store.cas(nav.list(!fromFriends));
  } catch (e) { hud.warn('go to battle', e); }
}

/*
 * The battle list opened from a battle (pause menu, 0.2.10, his wish): on the battle you're in, its format tab and the
 * battle selected (as goToBattle does), then scrolled into view once the list shows it. Matchmaking battles are never in
 * the list: then the list as before.
 */
function blOpenOnMine(store) {
  const nav = window.__tkNav;
  let mine = null;
  try {
    const s = nav.matchSnap && nav.matchSnap(store);
    const hex = s && longHex(s.battle);
    if (hex && nav.allBattles) mine = (nav.allBattles(store) || []).find((b) => longHex(b.battle) === hex) || null;
  } catch (e) { mine = null; }
  if (mine) {
    try { store.cas(nav.selectFormat(mine.format)); store.cas(nav.select(mine.battle)); } catch (e) { hud.warn('battle list on your battle', e); mine = null; }
  }
  store.cas(nav.list());
  if (mine) blRevealSelected();
}

// Only at garage boundaries. Compare locally, never log the inventory or item IDs.
function battleGear() {
  const items = garageData();
  if (!items) return null;
  const ids = ['WEAPON', 'ARMOR'].map(cat => longHex(items.find(i => i.mounted && i.category === cat)?.id));
  return ids.every(Boolean) ? ids.join('/') : null;
}

// A direct exit can leave the game on an empty Battle or BattleResult screen even after the lobby
// has its list. Check once, on the same store. Never interrupt a join or a replay.
function directBattleExit() {
  // The replay page installs this hook for its entire lifetime, including between seeks.
  return !hud._blLeft && !hud._blOn && !hud._joining && hud._joinTarget == null && !window.__tkRpSkip;
}

function battleTrace(inBattle, screen) {
  const prev = hud._battleScreen;
  if (inBattle) {
    hud._battleExit = null;
    if (!screen || screen === prev) return;
    hud._battleScreen = screen;
    const garage = /^Garage(\.|$)/;
    if (garage.test(screen) && !garage.test(prev)) {
      hud._battleGear = battleGear();
      ipcRenderer.send('tk:log', 'battle garage opened');
    } else if (!garage.test(screen) && garage.test(prev)) {
      const before = hud._battleGear, after = battleGear();
      hud._battleGear = null;
      const changed = before && after ? before !== after : 'unknown';
      ipcRenderer.send('tk:log', `battle garage -> ${screen}, turret or hull changed=${changed}`);
    }
    return;
  }
  if (!prev) return;
  hud._battleScreen = '';
  hud._battleGear = null;
  ipcRenderer.send('tk:log', `battle exit from ${prev}, list return=${!!hud._blLeft}`);
  const canRecover = (prev === 'Battle' || prev === 'BattleResult') && directBattleExit();
  const exit = { at: Date.now(), screen: prev, store: canRecover ? lobbyStore() : null };
  hud._battleExit = exit;
  setTimeout(() => {
    try {
      if (hud._battleExit !== exit) return; // a new battle invalidates even a short gap between exits
      hud._battleExit = null;
      const store = lobbyStore(), screenNow = gameScreen(store) || 'unknown';
      const list = !!document.querySelector('.ProBattlesComponentStyle-battlesContainer');
      const bar = !!accFullscreenCell();
      ipcRenderer.send('tk:log', `battle exit +5s: ${screenNow}, top bar=${bar}, list=${list}, pending=${!!hud._blLeft}`);
      if (!store || store !== exit.store || screenNow !== exit.screen || bar || list || !directBattleExit() || endScreenUp()) return;
      const nav = window.__tkNav;
      if (!nav || !nav.list || nav.inBattle(store) || !nav.loaded(store) || !window.__tkResetBack) return;
      if (hud._modal && hud._modal.at > exit.at - 6000) return; // GoTo would dismiss an alert
      window.__tkResetBack(store);
      store.cas(nav.list());
      ipcRenderer.send('tk:log', `battle exit: opened the loaded list from an empty ${screenNow} screen`);
    } catch (e) { /* page closing */ }
  }, 5000);
}
/*
 * Out of the battle while its battle list was up (0.2.14, his wish): left with the bar's leave button or kicked for being
 * AFK, the in-battle list stayed in its "over a battle" state (Back to the battle, its bar) in the lobby. While that list
 * is up, the battle you're in is kept; the moment it's gone: the in-battle mode ends, and once the lobby has the battle
 * list (asked for after 1 s if it hasn't), the lobby's own battle list opens on that battle's tab with it selected and
 * scrolled to (the battle itself may be gone: then just the list). Not when you left to join another battle (the join
 * takes it from there), not when you went back to the battle (forgotten then).
 */
function blLeaveWatch() {
  const nav = window.__tkNav, store = hud._blStore || lobbyStore();
  if (!nav || !store || !nav.inBattle) return;
  let inB = false;
  try { inB = !!nav.inBattle(store); } catch (e) { return; }
  if (inB) {
    hookModals(store);
    // (another lobby screen over the battle: friends list, clan, garage, settings ... (0.2.19, his find: an AFK kick in
    // the friends list went unseen, its back then went to the gone battle: a white screen). The battle is kept as with the
    // battle list; out of it, the same way out: the battle list on it, the screen history emptied, the kick box shown)
    let scr = '';
    try { scr = gameScreen(lobbyStore()); } catch (e) { scr = ''; }
    try { battleTrace(true, scr); } catch (e) { /* logging only */ }
    if (!hud._blOn && scr && !/^Battle/.test(scr)) {
      try {
        const s = nav.matchSnap && nav.matchSnap(store);
        if (s && s.battle != null) hud._blLeft = { hex: longHex(s.battle), at: 0, asked: false, off: 0, covered: scr };
      } catch (e) { /* next tick */ }
      return;
    }
    // (the list closed while still in the battle: back to it, the battle forgotten after 1.5 s. Not at once: kicked for
    // being AFK, the game closes the list a moment before the battle is over, and that kick went unnoticed)
    if (!hud._blOn) {
      const L0 = hud._blLeft;
      if (L0 && !L0.off) L0.off = Date.now();
      // (AFK: still in the battle 5 s after the time ran out: no kick came, the client leaves)
      if (L0 && L0.afk && !L0.forced && Date.now() - L0.off > 5000) { L0.forced = true; blLeaveNow('AFK, no kick came'); }
      if (L0 && Date.now() - L0.off > (L0.afk ? 15000 : 1500)) hud._blLeft = null;
      return;
    }
    const L1 = hud._blLeft;
    if (L1 && L1.afk) {
      // (AFK with the list up: no kick 5 s after the battle came out of the background: the client leaves)
      if (!L1.forced && L1.afkAt && Date.now() - L1.afkAt > 5000) { L1.forced = true; blLeaveNow('AFK, no kick came'); }
      return;
    }
    try {
      const s = nav.matchSnap && nav.matchSnap(store);
      if (s && s.battle != null) hud._blLeft = { hex: longHex(s.battle), at: 0, asked: false, off: 0 };
    } catch (e) { /* next tick */ }
    return;
  }
  try { battleTrace(false); } catch (e) { /* keep the regular list return independent */ }
  const L = hud._blLeft;
  if (!L) return;
  if (hud._joining || hud._joinTarget != null) { hud._blLeft = null; return; }
  if (!L.at) {
    L.at = Date.now();
    try { hud.battleScreen(false); } catch (e) { /* its bar goes with the next tick */ }
  }
  let loaded = false;
  try { loaded = !!nav.loaded(store); } catch (e) { loaded = false; }
  if (!loaded) {
    if (!L.asked && Date.now() - L.at > 1000) { L.asked = true; try { nav.request(store); } catch (e) { hud.warn('battle list after leaving', e); } }
    if (Date.now() - L.at > 15000) hud._blLeft = null; // (no list came: left where the game put you)
    return;
  }
  // (settled in the lobby first: the game's own way back there comes after the exit. Out from under another screen: as
  // soon as the game has left that screen (its own way back done), at most the same 0.8 s)
  let moved = false;
  if (L.covered) { try { moved = gameScreen(store) !== L.covered; } catch (e) { moved = false; } }
  if (!moved && Date.now() - L.at < 800) return;
  hud._blLeft = null;
  let b = null;
  try { b = L.hex && nav.allBattles ? (nav.allBattles(store) || []).find((x) => longHex(x.battle) === L.hex) || null : null; } catch (e) { b = null; }
  // (the game itself takes you to its battle list after a leave / an AFK kick (with its "removed from battle due to
  // inactivity" box over it): then only the battle selected and scrolled to; opening the list again closed that box)
  let onList = false;
  try { onList = gameScreen(store) === 'Lobby.Battles.List'; } catch (e) { onList = false; }
  try {
    if (b) { store.cas(nav.selectFormat(b.format)); store.cas(nav.select(b.battle)); }
    // (out from under another screen: always anew, so the history is emptied even when the game showed its list itself)
    if (!onList || L.covered) {
      // (the history emptied first (patch resetBack): its back no longer goes to the gone battle (a white screen))
      const box = hud._modal && hud._modal.at > L.at - 6000 ? hud._modal : null;
      if (window.__tkResetBack) window.__tkResetBack(store);
      store.cas(nav.list());
      // (a GoTo closes the game's boxes: the kick box that came with the exit shown again, unless it's still there)
      if (box) setTimeout(() => modalBack(store, box), 150);
    }
    if (b) blRevealSelected();
    ipcRenderer.send('tk:log', `battle list after leaving the battle${b ? ': on it' : ' (the battle is gone)'}${onList ? ' (the game showed it already)' : ''}`);
  } catch (e) { hud.warn('battle list after leaving', e); }
}
setInterval(() => { try { blLeaveWatch(); } catch (e) { /* next tick */ } }, 200);
/** The game's boxes (alerts) on the lobby store, the last one kept (AddModal(screenId=StandardAlert(...)): its action). */
function hookModals(store) {
  if (!store || store.__tkModalHook || typeof store.cas !== 'function') return;
  const orig = store.cas;
  // (an action's class is written out once: String(a) of every action cost its whole contents each time, 0.3.0)
  const kinds = new WeakMap();
  store.cas = function (a) {
    try {
      if (a && typeof a === 'object' && !hud._modalBusy) {
        const cls = a.constructor !== Object && a.constructor;
        let modal = cls ? kinds.get(cls) : undefined;
        if (modal === undefined) { modal = String(a).startsWith('AddModal('); if (cls) kinds.set(cls, modal); }
        const str = modal ? String(a) : '';
        if (modal && /Alert\(/.test(str)) { hud._modal = { a, at: Date.now(), str }; setTimeout(kickFront, 0); }
      }
    } catch (e) { /* only the note */ }
    return orig.apply(this, arguments);
  };
  store.__tkModalHook = true;
}
/*
 * A game box while a lobby screen covers your battle (his test: the AFK kick's "removed from battle" showed over Invite
 * friends, but the game still had you in the battle a minute later: a battle behind a lobby screen is in the background
 * and its server messages wait, the exit too; going back to it then = a white screen). The battle brought to the front
 * once (the game's own "leave background", patch battleFront): what waits goes through, the exit takes you out, and
 * blLeaveWatch opens the battle list. No kick behind the box: the battle just runs on behind the screen until the next
 * change of screen.
 */
function kickFront() {
  if (!accInBattle() || hud._blOn || !window.__tkBattleFront) return;
  let scr = '';
  try { scr = gameScreen(lobbyStore()); } catch (e) { return; }
  if (!scr || /^Battle/.test(scr)) return;
  try { window.__tkBattleFront(); } catch (e) { hud.warn('kick: battle to the front', e); return; }
  // (his test: brought to the front, the game still had you in the battle a minute later: the server's kick only removes
  // you there. When the game's own AFK time has run out (the box is the kick, no other one), the game's leave (the pause
  // menu's) runs; blLeaveWatch then opens the battle list)
  const afk = afkLeft(hud._store);
  if (afk !== 0) return;
  // (at once (his wish: the screen closed late); then the way out checked every 50 ms instead of the 200 ms tick)
  blLeaveNow('AFK kick while another screen was over the battle');
  let n = 0;
  const fast = () => { try { blLeaveWatch(); } catch (e) { /* the tick */ } if (hud._blLeft && ++n < 60) setTimeout(fast, 50); };
  setTimeout(fast, 50);
}
/** A kept box shown again when the screen state no longer has it (the client's own GoTo closed it). */
function modalBack(store, box) {
  try {
    const f = store.bas_1;
    const ms = f && Object.values(f).find((v) => v && typeof v === 'object' && String(v).startsWith('ModalScreen('));
    const inner = box.str.slice('AddModal(screenId='.length, -1);
    if (ms && String(ms).includes(inner)) return;
    hud._modalBusy = true;
    try { store.cas(box.a); } finally { hud._modalBusy = false; }
  } catch (e) { hud.warn('kick box', e); }
}
/** The selected battle scrolled into view, as soon as the list has drawn it (up to 3 s). */
// (0.2.14: kept in view for 2 s after it showed: the list goes on changing after it came (the client's map sort moves
// the rows a moment later, rows come in): scrolled to once, it ended up out of view. Stops at the first wheel, key or
// click of yours)
function blRevealSelected() {
  hud._stopReveal?.();
  const started = performance.now();
  let found = 0, timer = 0, frame = 0;
  const events = ['wheel', 'keydown', 'pointerdown', 'blur'];
  const done = () => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    for (const t of events) window.removeEventListener(t, done, true);
    hud._stopReveal = null;
  };
  hud._stopReveal = done;
  for (const t of events) window.addEventListener(t, done, { capture: true, passive: true });
  const step = () => {
    const f = blItems();
    if (found && !f) { done(); return; }
    const sel = f && f.items.find(blIsSelected);
    const now = performance.now();
    if (sel) {
      if (!found) found = now;
      try {
        if (f.tiles) sel.scrollIntoView({ block: 'nearest', inline: 'center' });
        else if (!blRowShown(sel)) blScrollTo(sel, f.items);
      } catch (e) { /* stays where it is */ }
    }
    if (found ? now - found < 2000 : now - started < 3000) {
      timer = setTimeout(() => { frame = requestAnimationFrame(step); }, found ? 100 : 50);
    } else done();
  };
  frame = requestAnimationFrame(step);
}
/** A list row fully inside its scrolling box (not under the table's header). */
function blRowShown(row) {
  let box = row.parentElement;
  for (; box && box !== document.body; box = box.parentElement) {
    const oy = getComputedStyle(box).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && box.scrollHeight > box.clientHeight + 1) break;
  }
  if (!box || box === document.body) return true;
  const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
  let top = b.top + box.clientTop;
  const head = box.querySelector('.ProBattlesComponentStyle-cellPlayers.ProBattlesComponentStyle-alignment');
  if (head) { const h = head.parentElement.getBoundingClientRect(); if (h.top <= top + 2 && h.bottom > top) top = h.bottom; }
  return r.top >= top - 1 && r.bottom <= b.top + box.clientTop + box.clientHeight + 1;
}

/** A hex id back to a Kotlin Long (low, high), made by the class of `like` (any Long the game handed out). */
function hexLong(hex, like) {
  if (!hex || !like || typeof like !== 'object') return null;
  try {
    const x = BigInt.asUintN(64, String(hex).startsWith('-') ? -BigInt(`0x${String(hex).slice(1)}`) : BigInt(`0x${hex}`));
    return new like.constructor(Number(x & 0xffffffffn) | 0, Number(x >> 32n) | 0);
  } catch (err) { return null; }
}
/** A Kotlin Long (two 32-bit halves) as the game writes it in hex (friend rows' ids). */
function longHex(v) {
  if (typeof v === 'number') return v.toString(16);
  if (!v || typeof v !== 'object') return null;
  const p = Object.values(v).filter((x) => typeof x === 'number');
  if (p.length !== 2) return null;
  return ((BigInt(p[1]) << 32n) | BigInt(p[0] >>> 0)).toString(16);
}

/*
 * Friends list: under a friend's "PRO", the map and score of their battle (from the battle
 * list, which the client loads in the background while the friends screen is up; the server
 * never tells a friend's battle otherwise). A click on it goes to the battle. Rows have the
 * friend's id (hex) as DOM id; the status box is FriendListComponentStyle-blockOnline.
 */
// (also the pause menu's "Invite friends" screen in a battle: the same rows, id = the friend's id in hex,
// its status box InvitationWindowsComponentStyle-onlineContainer = "online" + the PRO / MM label)
const FR_INVITE = '.InvitationWindowsComponentStyle-onlineContainer';
const FR_BOX = `.FriendListComponentStyle-blockOnline, ${FR_INVITE}`;
/*
 * The startError patch keeps the game's automatic start away from error
 * screens. If an update breaks that patch, allow only one skip per launch
 * attempt, even when the game reloads the entire page.
 */
function installStartSkip() {
  const key = 'tk-start-skips';
  let val, used = false;
  try {
    const saved = JSON.parse(sessionStorage.getItem(key));
    const age = Date.now() - saved?.at;
    used = age >= 0 && age < 60000;
  } catch (e) { /* storage unavailable: still limit attempts within this document */ }
  Object.defineProperty(window, 'skipEntranceAnyKey', {
    configurable: true,
    get() {
      if (!val || used) return false;
      used = true;
      try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now() })); } catch (e) { /* local guard */ }
      return val;
    },
    set(v) { val = v; },
  });
  hud._skipReset = () => {
    if (!used) return;
    used = false;
    try { sessionStorage.removeItem(key); } catch (e) { /* local counter */ }
  };
}
installStartSkip();
/*
 * The game's own "Exit the game" box before a log out shows unless window.noLogoutConfirmation is set (a URL flag, read
 * each time the top bar is built). With the account switcher on, the client's own question (logoutAsk) always asks
 * instead: one box, not two in a row (0.2.15). Always, not "when the account is saved": right after a start the client
 * didn't know the account yet, and the game's box came (and the client's after it).
 */
(() => {
  let val;
  Object.defineProperty(window, 'noLogoutConfirmation', {
    configurable: true,
    // (only with the patch in (its mark): a game update breaking it brings the game's box back, never no question)
    get() { return val || (settings.accounts !== false && !!window.__tkLogoutPatched); },
    set(v) { val = v; },
  });
})();
/** Who is logged in here ({ key, name }), straight from the game (the account switcher's hud._accMe comes a tick later). */
function accNow() {
  try {
    const nav = window.__tkNav, store = lobbyStore();
    const me = nav && nav.me && store ? nav.me(store) : null;
    if (me) return { key: longHex(me.id) || String(me.id), name: String(me.name || '') };
  } catch (e) { /* not yet */ }
  return hud._accMe || null;
}
function friendsTick() {
  // F5 can reconnect directly into battle without showing the main menu.
  if (hud._skipReset && document.querySelector(`.${MS}playButtonContainer, .BattleHudComponentStyle-hudContainer`)) hud._skipReset();
  try { matchTick(); } catch (e) { hud.warn('match history', e); }
  try { recTick(); } catch (e) { hud.warn('replay', e); }
  perfStep('friend battles', friendPanelTick);
  try { listTick(); } catch (e) { hud.warn('lobby tick', e); }
  setTimeout(friendsTick, 1000);
}
