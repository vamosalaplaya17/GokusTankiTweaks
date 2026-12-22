/*
 * Disconnected players in Tab (0.2.17, his wish; patch tabAway, setting tabAway). In the battle the server sends one
 * "removed" for a disconnect (F5, window closed) and a real leave; only the battle list (BattlesSelect, asked in the
 * battle as the pause menu's Invite friends does) still has a disconnected player in the battle, until the game kicks
 * him ~90 s after. Time from the observed drop, including time spent waiting for the list. If the check takes
 * more than 6 s, hide the provisional row but let a late list confirm the original countdown. Stop on a return,
 * a confirmed leave, the end of the round or the 90 s deadline.
 * (0.2.19, his find: a real leaver got the timer for a moment: the list update that drops him comes a little after the
 * battle's "left". So the row is greyed at once without a timer; the timer after awayGrace (learnt) of still being listed;
 * dropped from the list meanwhile: hidden at once, no timer. A first try kept the row normal meanwhile: it flashed.)
 */
const AWAY_KICK_S = 90;
/*
 * How long a player is checked before his timer shows (0.2.19, his wish: "as fast as the server allows"). A disconnect
 * sends nothing (he just stays in the list); only a real leave sends the list update that drops him. So the wait is as
 * long as the server takes for that update: learnt from the real leaves seen (the longest of the last 10, a third more
 * plus 0.15 s, 0.3 .. 2 s), kept for the next starts (localStorage tk-awaygrace); 1 s until one is seen.
 */
const awayGrace = (() => {
  let seen = [];
  try { const v = JSON.parse(localStorage.getItem('tk-awaygrace') || '[]'); if (Array.isArray(v)) seen = v.filter((x) => Number.isFinite(x)).slice(-10); } catch (e) { seen = []; }
  return {
    ms: () => (seen.length ? Math.max(300, Math.min(2000, Math.round(Math.max(...seen) * 1.33 + 150))) : 1000),
    learn(ms) {
      if (!(ms >= 0 && ms < 5000)) return;
      seen = [...seen, ms].slice(-10);
      try { localStorage.setItem('tk-awaygrace', JSON.stringify(seen)); } catch (e) { /* this start only */ }
    },
  };
})();
const tabAway = { map: new Map(), prev: null, roster: null, bid: null, askAt: -Infinity };
function awayStart(id, p, now) {
  const a = { name: String(p.name || ''), at: now, raw: p.id, state: 'check' };
  tabAway.map.set(id, a);
  return a;
}
// Tab can redraw before the roster tick. Start the same check here so the row
// never disappears and comes back, and never restart it on the next tick.
hud.tabAway = (id) => {
  if (activeTab().tabAway === false) return false;
  const k = longHex(id);
  let a = tabAway.map.get(k);
  if (!a && tabAway.prev?.has(k)) {
    a = awayStart(k, tabAway.prev.get(k), performance.now());
    requestAnimationFrame(() => { try { tabAwayRows(); } catch (e) { /* the tick */ } });
  }
  return !!a && a.state !== 'gone';
};
function awayAsk(nav, store) {
  if (Date.now() - tabAway.askAt < 3000) return;
  try {
    if (nav.loaded(store) || document.querySelector(RESULTS_SEL)) return;
    if (!hud._bt || hud._bt.done || Date.now() - hud._bt.start < 3000 || !friendBattleSafe()) return;
    tabAway.askAt = Date.now();
    friendRequest(nav, store, friendSession(nav, store), false);
  } catch (e) { hud.warn('tab away: battle list', e); }
}
function awayTick() {
  const nav = window.__tkNav, store = activeTab().tabAway !== false && nav && lobbyStore();
  let s = null;
  if (store && nav.inBattle?.(store)) {
    try { s = nav.awayRoster(store, tabAway.roster); }
    catch (e) { s = nav.matchSnap?.(store); } // older collection implementation
  }
  if (!s || s.mm || s.done) {
    tabAway.roster = tabAway.prev = tabAway.bid = null;
    tabAway.map.clear();
    if (tabAway.dirty) tabAwayRows();
    return;
  }
  const now = performance.now();
  let draw = false;
  if (s !== tabAway.roster) {
    const bid = longHex(s.battle);
    if (bid !== tabAway.bid) {
      tabAway.bid = bid;
      tabAway.prev = null;
      tabAway.map.clear();
      tabAway.askAt = -Infinity;
      draw = tabAway.dirty;
    }
    const on = new Map();
    for (const p of s.players) if (p.online !== false) on.set(longHex(p.id), p);
    if (tabAway.prev) for (const [id, p] of tabAway.prev) {
      if (!on.has(id) && !tabAway.map.has(id)) { awayStart(id, p, now); draw = true; }
    }
    tabAway.prev = on;
    tabAway.roster = s;
  }
  let loaded, ask = false;
  for (const [id, a] of tabAway.map) {
    if (tabAway.prev.has(id)) {
      tabAway.map.delete(id);
      draw = true;
      continue;
    }
    if (a.state === 'gone') {
      // Keep stale rows hidden until the game has had a chance to replace them.
      if (now - a.goneAt > 5000 && !tabWasOpen) tabAway.map.delete(id);
      continue;
    }
    const age = now - a.at;
    const before = a.state;
    let here = null;
    if (age < AWAY_KICK_S * 1000) {
      try {
        loaded ??= nav.loaded(store);
        if (loaded) {
          if (nav.battleMember) here = nav.battleMember(store, s.battle, a.raw);
          else here = longHex(nav.battleOf(store, a.raw)?.battle) === tabAway.bid;
        }
      } catch (e) { /* no evidence of a leave */ }
    }
    if (age >= AWAY_KICK_S * 1000 || here === false) {
      if (here === false && !a.waited) awayGrace.learn(age);
      a.state = 'gone';
      a.goneAt = now;
    } else if (here === true) {
      if (age >= awayGrace.ms()) a.state = 'away';
    } else {
      a.waited = true;
      if (before === 'check' && age >= 6000) a.state = 'waiting';
      if (loaded === false && a.state !== 'waiting') ask = true;
    }
    const second = Math.floor(age / 1000);
    if (before !== a.state || (a.state === 'away' && a.second !== second)) draw = true;
    a.second = second;
  }
  if (ask) awayAsk(nav, store);
  if (draw) tabAwayRows();
}
// A roster check is normally just a reference comparison. Follow reconnects
// closely while someone is away, and touch the DOM only on a visible change.
let awayPass = 0;
setInterval(() => {
  try {
    if (tabAway.map.size || ++awayPass >= 3) { awayPass = 0; awayTick(); }
  } catch (e) { hud.warn('tab away', e); }
}, 100);
/** Tab's rows of away players: greyed out, the time until the kick after the name (from the Tab watcher and the tick). */
function tabAwayRows() {
  if (!tabAway.map.size && !tabAway.dirty) return;
  const cells = document.querySelectorAll('td.BattleTabStatisticComponentStyle-nicknameCell');
  tabAway.dirty = !!(cells.length && tabAway.map.size);
  if (!cells.length) return;
  const now = performance.now();
  // (a player being checked: greyed at once, no timer yet; then the timer (still in the battle) or gone, his wish 0.2.19)
  const away = [...tabAway.map.values()].sort((a, b) => b.name.length - a.name.length);
  for (const td of cells) {
    const tr = td.parentElement;
    if (!tr) continue;
    // Keep the timer out of textContent. "Player7" + "1:30" used to lose the 7 on the next observer pass,
    // so the row stopped matching and the watcher removed and re-added its own timer forever.
    const t = (td.textContent || '').trim();
    const a = away.find((x) => x.name && (t === x.name || t.endsWith(` ${x.name}`) || t.endsWith(`]${x.name}`)));
    let tm = td.querySelector('[data-tk-awayt]');
    if (!a) { if (tr.hasAttribute('data-tk-away')) tr.removeAttribute('data-tk-away'); if (tr.hasAttribute('data-tk-awaygone')) tr.removeAttribute('data-tk-awaygone'); if (tm) tm.remove(); continue; }
    if (!tr.hasAttribute('data-tk-away')) tr.setAttribute('data-tk-away', '');
    tr.toggleAttribute('data-tk-awaygone', a.state === 'gone' || a.state === 'waiting');
    if (a.state !== 'away') { if (tm) tm.remove(); continue; }
    const left = Math.max(0, Math.ceil(AWAY_KICK_S - (now - a.at) / 1000));
    const txt = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    if (!tm) {
      tm = document.createElement('span');
      tm.setAttribute('role', 'timer');
      // (a click on the timer isn't a click on the name: the game's player menu only from the name, his find 0.2.19)
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'contextmenu']) tm.addEventListener(t, (e) => e.stopPropagation());
      const host = [...td.querySelectorAll('*')].reverse().find((x) => x.children.length === 0 && (x.textContent || '').trim());
      (host?.parentElement || td).append(tm);
    }
    if (tm.getAttribute('data-tk-awayt') !== txt) {
      tm.setAttribute('data-tk-awayt', txt);
      tm.setAttribute('aria-label', 'Disconnected, about ' + left + ' seconds left to reconnect');
      tm.style.setProperty('--tk-remaining', (left / AWAY_KICK_S) + 'turn');
      tm.toggleAttribute('data-tk-soon', left <= 15);
      tm.toggleAttribute('data-tk-final', left <= 5);
    }
  }
  if (!document.getElementById('tk-away-css')) {
    const st = document.createElement('style');
    st.id = 'tk-away-css';
    st.textContent = `
      tr[data-tk-awaygone] { display: none !important; }
      tr[data-tk-away] > td:not(:has([data-tk-awayt])),
      tr[data-tk-away] :has(> [data-tk-awayt]) > :not([data-tk-awayt]) { opacity: .48; }
      tr[data-tk-away] [data-tk-awayt] {
        display: inline-flex; align-items: center; flex: none; gap: .32em; margin-left: .5em;
        vertical-align: middle; cursor: default; white-space: nowrap; font-size: .86em;
        font-variant-numeric: tabular-nums; line-height: 1.15; color: #d3e6f8 !important;
      }
      tr[data-tk-away] [data-tk-awayt][data-tk-soon] { color: #ffce69 !important; }
      tr[data-tk-away] [data-tk-awayt][data-tk-final] { color: #ff927c !important; }
      [data-tk-awayt]::before {
        content: ''; width: .87em; height: .87em; border-radius: 50%;
        background: conic-gradient(currentColor var(--tk-remaining), #ffffff45 0);
        mask: radial-gradient(closest-side, transparent 56%, #000 65%);
      }
      [data-tk-awayt]::after { content: attr(data-tk-awayt); }`;
    document.head.append(st);
  }
}



/*
 * The players' menu in the battle list (0.2.19, his wish): Copy name, Profile, Write publicly, Add to friends / Private
 * message, then the rest; the name with its rank stays on top. Only while the battle list is on screen (lobby or over a
 * battle) and not for a menu opened from the chat or the friends list over it; elsewhere the game's order. Sorted by CSS
 * order (the menu made a flex column) the moment it appears (watched in the page's changes), by the entries' English
 * texts. The menu: ContextMenuStyle-menu, the rank line -menuItemRank, the entries plain rows with a span.
 */
const MENU_ORDER = ['Copy name', 'Profile', 'Write publicly', 'Add to friends', 'Private message'];
let menuDownAt = null;
window.addEventListener('pointerdown', (e) => { menuDownAt = e.target; }, true);
function menuOrderFix() {
  const m = document.querySelector('.ContextMenuStyle-menu');
  if (!m) return;
  const items = [...m.children];
  const sig = items.map((x) => x.textContent).join('|');
  if (m._tkSig === sig) return;
  m._tkSig = sig;
  const list = document.querySelector(`.${PB}battlesContainer, .${PB}scrollBattlePick`);
  const t = menuDownAt;
  const fromList = !!list && list.getClientRects().length > 0
    && !(t && t.closest && t.closest('[class*="ChatComponentStyle"], [class*="FriendList"], [class*="FriendRequest"], [class*="InvitationWindows"]'));
  if (!fromList) {
    if (m.style.display === 'flex') { m.style.display = ''; m.style.flexDirection = ''; items.forEach((x) => { x.style.order = ''; }); }
    return;
  }
  m.style.display = 'flex';
  m.style.flexDirection = 'column';
  items.forEach((x, i) => {
    const k = MENU_ORDER.indexOf(x.textContent.trim());
    x.style.order = x.classList.contains('ContextMenuStyle-menuItemRank') ? '-1' : String(k >= 0 ? k : 10 + i);
  });
}
// Use the existing document watcher. Text changes elsewhere don't require a document-wide search.
function menuOrderChanges(records) {
  for (const r of records) {
    if (r.target.closest?.('.ContextMenuStyle-menu')) return menuOrderFix();
    for (const node of r.addedNodes) {
      if (node.nodeType === 1 && (node.classList.contains('ContextMenuStyle-menu') || node.querySelector('.ContextMenuStyle-menu'))) return menuOrderFix();
    }
  }
}

// (the darker background from the very start: the loading screen shows before anything else of the client runs)
try { darkBg(); } catch (e) { /* the 1 s tick sets it */ }
try { chatLogCard(); } catch (e) { /* set with the next save */ }
try { settingsOverlay(); } catch (e) { /* the 1 s tick sets it */ }
