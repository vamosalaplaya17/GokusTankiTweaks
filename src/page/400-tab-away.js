/*
 * Disconnected players in Tab (0.2.17, his wish; patch tabAway, setting tabAway). In the battle the server sends one
 * "removed" for a disconnect (F5, window closed) and a real leave; only the battle list (BattlesSelect, asked in the
 * battle as the pause menu's Invite friends does) still has a disconnected player in the battle, until the game kicks
 * him ~90 s after (measured 2026-11-29: out of the list at +91 s; a real leave: out at once). So: a player going offline
 * is checked against the list (asked once if it isn't there, again every 3 s while it's missing); still in this battle =
 * away: his Tab row stays (window.__tkHud.tabAway), greyed out, with the time left; back online, out of the list (kick,
 * leave) or 95 s gone by: gone from Tab. Not decided within 6 s (no list): not shown.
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
const tabAway = { map: new Map(), prev: null, bid: null, askAt: 0 }; // map: hex id -> { name, at, raw, state 'check' | 'away' }
// (the game asks this the moment a player drops out (it redraws Tab at once), before the 0.5 s tick has seen it: a player
// still known as online here has just dropped out, so his check starts right now and the row is kept. Answered "no"
// until the tick, the row disappeared and came back, his find 0.2.19)
hud.tabAway = (id) => {
  const k = longHex(id);
  let a = tabAway.map.get(k);
  if (!a && settings.tabAway !== false && tabAway.prev && tabAway.prev.has(k)) {
    const p = tabAway.prev.get(k);
    a = { name: String(p.name || ''), at: Date.now(), raw: p.id, state: 'check' };
    tabAway.map.set(k, a);
    tabAway.prev.delete(k);
    // (greyed in the next frame, once the game has drawn Tab, not up to 0.1 s later)
    requestAnimationFrame(() => { try { tabAwayRows(); } catch (e) { /* the tick */ } });
  }
  return !!a && (a.state === 'away' || a.state === 'check');
};
function awayAsk(nav, store) {
  if (Date.now() - tabAway.askAt < 3000) return;
  try {
    if (nav.loaded(store) || document.querySelector(RESULTS_SEL)) return;
    if (!hud._bt || Date.now() - hud._bt.start < 3000) return; // (the server drops the list as a battle starts)
    if (hud._chatTabOk === false) return; // (the in-battle ask needs patch chatTabBattle, as askListInvite)
    tabAway.askAt = Date.now();
    if (hud._chatTabOk == null) {
      ipcRenderer.invoke('tk:patch-report').then((r) => {
        hud._chatTabOk = Array.isArray(r) && r.some((p) => p.id === 'chatTabBattle' && p.ok);
        if (hud._chatTabOk) { try { nav.request(store); } catch (e) { /* next time */ } }
      }).catch(() => { hud._chatTabOk = false; });
      return;
    }
    nav.request(store);
  } catch (e) { hud.warn('tab away: battle list', e); }
}
function awayTick() {
  const nav = window.__tkNav, store = lobbyStore();
  let s = null;
  if (settings.tabAway !== false) {
    try { s = nav && store && nav.inBattle && nav.inBattle(store) && nav.matchSnap ? nav.matchSnap(store) : null; } catch (e) { s = null; }
  }
  // (matchmaking: its battles are never in the battle list, so nothing to check and nothing asked; 0.2.18, his find)
  if (!s || !s.players || s.mm) { tabAway.prev = null; tabAway.map.clear(); return; }
  const bid = longHex(s.battle);
  if (bid !== tabAway.bid) { tabAway.bid = bid; tabAway.prev = null; tabAway.map.clear(); }
  const on = new Map(s.players.filter((p) => p.online !== false).map((p) => [longHex(p.id), p]));
  const now = Date.now();
  if (tabAway.prev) for (const [id, p] of tabAway.prev) if (!on.has(id)) {
    tabAway.map.set(id, { name: String(p.name || ''), at: now, raw: p.id, state: 'check' });
  }
  tabAway.prev = on;
  if (!tabAway.map.size) return;
  let listed = null; // (the loaded list's answer per player; null: no list)
  const loaded = (() => { try { return nav.loaded(store); } catch (e) { return false; } })();
  if (!loaded) awayAsk(nav, store);
  // (an away player kicked / gone: 'gone' for 5 s, his row hidden at once (tabAwayRows); Tab drops it with the game's next
  // update. Without it the row came back bright for a moment, 0.2.17, his find)
  // (also while still being checked: the row was kept meanwhile, so it's hidden at once too)
  const gone = (id, a, left = false) => {
    // (a real leave: how long the server took to drop him from the list, for the next waits; also when it came after the
    // timer already showed (the wait was too short: it grows). A kick (~90 s) isn't learnt: only under 5 s)
    if (left && (a.state === 'check' || a.state === 'away')) awayGrace.learn(now - a.at);
    a.state = 'gone'; a.goneAt = now;
  };
  for (const [id, a] of tabAway.map) {
    if (on.has(id)) { tabAway.map.delete(id); continue; } // (back)
    if (a.state === 'gone') { if (now - a.goneAt > 5000) tabAway.map.delete(id); continue; }
    const age = (now - a.at) / 1000;
    if (age > AWAY_KICK_S + 5) { gone(id, a); continue; }
    if (!loaded) { if (a.state === 'check' && age > 6) gone(id, a); continue; }
    try { listed = nav.battleOf(store, a.raw); } catch (e) { listed = null; }
    const here = !!listed && longHex(listed.battle) === bid;
    if (here) {
      if (a.state === 'check' && now - a.at >= awayGrace.ms()) a.state = 'away';
    } else gone(id, a, true); // (left, or kicked)
  }
}
// (every 0.5 s; every 0.1 s while a player is being checked, so the timer comes right when the grace is over)
setInterval(() => { try { awayTick(); } catch (e) { hud.warn('tab away', e); } }, 500);
setInterval(() => { try { if ([...tabAway.map.values()].some((a) => a.state === 'check')) { awayTick(); tabAwayRows(); } } catch (e) { /* the 0.5 s tick */ } }, 100);
/** Tab's rows of away players: greyed out, the time until the kick after the name (from the Tab watcher and the tick). */
function tabAwayRows() {
  const cells = document.querySelectorAll('td.BattleTabStatisticComponentStyle-nicknameCell');
  if (!cells.length) return;
  // (a player being checked: greyed at once, no timer yet; then the timer (still in the battle) or gone, his wish 0.2.19)
  const away = [...tabAway.map.values()];
  for (const td of cells) {
    const tr = td.parentElement;
    if (!tr) continue;
    // Keep the timer out of textContent. "Player7" + "1:30" used to lose the 7 on the next observer pass,
    // so the row stopped matching and the watcher removed and re-added its own timer forever.
    const t = (td.textContent || '').trim();
    const a = away.find((x) => x.name && (t === x.name || t.endsWith(` ${x.name}`) || t.endsWith(`]${x.name}`)));
    let tm = td.querySelector('[data-tk-awayt]');
    if (!a) { if (tr.hasAttribute('data-tk-away')) tr.removeAttribute('data-tk-away'); tr.removeAttribute('data-tk-awaygone'); if (tm) tm.remove(); continue; }
    if (!tr.hasAttribute('data-tk-away')) tr.setAttribute('data-tk-away', '');
    tr.toggleAttribute('data-tk-awaygone', a.state === 'gone');
    if (a.state !== 'away') { if (tm) tm.remove(); continue; }
    const left = Math.max(0, Math.ceil(AWAY_KICK_S - (Date.now() - a.at) / 1000));
    const txt = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    if (!tm) {
      tm = document.createElement('span');
      // (a click on the timer isn't a click on the name: the game's player menu only from the name, his find 0.2.19)
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'contextmenu']) tm.addEventListener(t, (e) => e.stopPropagation());
      const host = [...td.querySelectorAll('*')].reverse().find((x) => x.children.length === 0 && (x.textContent || '').trim());
      (host?.parentElement || td).append(tm);
    }
    if (tm.getAttribute('data-tk-awayt') !== txt) tm.setAttribute('data-tk-awayt', txt);
  }
  if (!document.getElementById('tk-away-css')) {
    const st = document.createElement('style');
    st.id = 'tk-away-css';
    st.textContent = 'tr[data-tk-awaygone] { display: none !important; } tr[data-tk-away] > td { opacity: .45; } [data-tk-awayt] { cursor: default; margin-left: .5em; font-size: .85em; color: rgba(255,255,255,.85); font-variant-numeric: tabular-nums; } [data-tk-awayt]::after { content: attr(data-tk-awayt); }';
    document.head.append(st);
  }
}
setInterval(() => { try { tabAwayRows(); } catch (e) { hud.warn('tab away rows', e); } }, 250);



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
// (started once the page has its document: at the preload's start there is none yet, and observing it threw, which
// stopped everything after it in this file)
const menuWatchStart = () => {
  try { new MutationObserver(() => { try { menuOrderFix(); } catch (e) { /* the game's order then */ } }).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) { hud.warn('menu order', e); }
};
if (document.documentElement) menuWatchStart(); else window.addEventListener('DOMContentLoaded', menuWatchStart, { once: true });

// (the darker background from the very start: the loading screen shows before anything else of the client runs)
try { darkBg(); } catch (e) { /* the 1 s tick sets it */ }
try { chatLogCard(); } catch (e) { /* set with the next save */ }
try { settingsOverlay(); } catch (e) { /* the 1 s tick sets it */ }
