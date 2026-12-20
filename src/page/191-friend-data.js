// The server supplies a single PRO battle list. Friends, invite pickers, History
// and Tab's disconnect checks share it. No user-by-user requests or saved IDs.
function friendSession(nav, store) {
  const account = !hud._accBusy && nav.me ? longHex(nav.me(store)?.id) : null;
  let s = hud._frList;
  if (!s || s.store !== store || s.account !== account) {
    if (account && hud._frAccount && hud._frAccount !== account) friendSeen.clear();
    if (account) hud._frAccount = account;
    // A replacement store must not bypass the battle-start cooldown.
    const gone = s?.loaded && !nav.loaded(store) ? Date.now() : s?.gone || 0;
    s = hud._frList = { store, account, tries: 0, asked: -Infinity, urgent: -Infinity, loaded: false, gone };
  }
  return s;
}

function friendReady(nav, store, s) {
  if (nav.loaded(store)) {
    s.tries = 0;
    s.asked = s.urgent = -Infinity;
    s.loaded = true;
    s.gone = 0;
    return true;
  }
  if (s.loaded) {
    s.loaded = false;
    s.gone = Date.now();
    s.revision = null;
  }
  if (nav.inBattle(store)) s.gone = 0;
  return false;
}

// Keep the original burst and backoff. A foreground opening can interrupt
// background backoff once per 15 s, never within 1.5 s of another request.
function friendRequest(nav, store, s, foreground) {
  if (hud._accBusy || window.__tkRpSkip || nav.loaded(store)) return;
  const now = Date.now(), age = now - s.asked;
  if (age < 1500) return;
  if (s.tries >= 8 && age < 15000) {
    if (!foreground || now - s.urgent < 15000) return;
    s.urgent = now;
  }
  s.tries++;
  s.asked = now;
  try { nav.request(store); } catch (e) { hud.warn('battle list request', e); }
}

// Request the compatibility report only once. The caller must re-check the
// current store, battle and visible panels after the asynchronous reply.
function friendBattleSafe() {
  if (hud._chatTabOk != null) return hud._chatTabOk;
  if (!hud._reportAsking) {
    hud._reportAsking = true;
    ipcRenderer.invoke('tk:patch-report').then(r => {
      hud._chatTabOk = Array.isArray(r) && r.some(p => p.id === 'chatTabBattle' && p.ok);
      if (hud._chatTabOk) friendPanelTick();
    }, () => { hud._chatTabOk = false; }).catch(e => hud.warn('friend panels', e));
  }
  return false;
}

// On a loaded list, do one walk for all friends and team badges. Store slices
// normally change by replacement. Also refresh periodically for in-place updates.
function friendSnapshot(nav, store, s, warm = false) {
  const now = Date.now(), old = s.snapshot;
  if (!friendReady(nav, store, s)) {
    if (!s.account || !old || now < old.at || now - old.at >= 180000) s.snapshot = null;
    return s.snapshot;
  }
  if (old && s.revision && now >= old.at) {
    if (warm && now - old.at < 15000) return old;
    if (now - old.at < 1000 && nav.friendRevision?.(store, s.revision) === s.revision) return old;
  }
  const byUser = new Map(), byBattle = new Map();
  for (const b of nav.friendBattles(store) || []) {
    const user = longHex(b.user), battle = longHex(b.battle);
    if (!user || !battle) continue;
    byUser.set(user, b);
    if (!byBattle.has(battle)) byBattle.set(battle, { a: 0, b: 0, none: 0 });
    const team = byBattle.get(battle);
    if (b.side === 'TEAM_A') team.a++;
    else if (b.side === 'TEAM_B') team.b++;
    else team.none++;
  }
  s.revision = nav.friendRevision?.(store) || null;
  return s.snapshot = { at: now, byUser, byBattle };
}

// The game may populate its store without changing a single DOM node. Watch
// just its loaded bit during a visible wait, then paint immediately and stop.
function friendWait(store) {
  if (hud._frWaiting === store) return;
  clearTimeout(hud._frSoon);
  hud._frWaiting = store;
  if (!store) return;
  const started = Date.now();
  let retry = started + 1500;
  function check() {
    if (hud._frWaiting !== store) return;
    try {
      const nav = window.__tkNav;
      if (!nav || hud._accBusy || !document.querySelector(FRIEND_LISTS + ', ' + FR_BOX)) { friendWait(null); return; }
      if (nav.loaded(store)) {
        friendPanelTick();
        return;
      }
      const now = Date.now();
      if (now >= retry) {
        // The lobby sometimes drops the first few requests on login.
        // Only retry through the ordinary visibility and transition guards.
        friendPanelTick();
        if (hud._frWaiting !== store) return;
        retry = now + 1500;
      }
      hud._frSoon = setTimeout(check, now - started < 4000 ? 50 : 250);
    } catch (e) { friendWait(null); hud.warn('friend panels', e); }
  }
  hud._frSoon = setTimeout(check, 50);
}

function friendPanelTick() {
  const panel = document.querySelector(FRIEND_LISTS), boxes = document.querySelectorAll(FR_BOX);
  const showing = panel || boxes.length;
  const enabled = settings.friendBattles !== false;
  const nav = window.__tkNav, store = nav && lobbyStore();
  if (!store || !nav.friendBattles || hud._accBusy || window.__tkRpSkip) {
    friendWait(null);
    if (hud._accBusy) hud._frList = null;
    if (showing || hud._frVisible) friendLines(boxes, null, false);
    hud._frVisible = !!showing;
    return;
  }
  const s = friendSession(nav, store);
  const visible = !!showing && (enabled || !!invHistory.rows?.length);
  const waiting = hud._frWaiting === store;
  const ready = friendReady(nav, store, s);
  friendWait(visible && !ready && !(nav.inBattle(store) && hud._chatTabOk === false) ? store : null);
  if (ready && waiting && invHistory.view) invHistoryUpdate();
  if (!ready && (enabled || invHistory.rows?.length)) {
    if (nav.inBattle(store)) askListInvite(nav, store);
    else if (visible) askList(nav, store, true);
  }
  if (showing || hud._frVisible) {
    const data = enabled && boxes.length ? friendSnapshot(nav, store, s) : null;
    friendLines(boxes, data?.byUser, !s.loaded);
  }
  hud._frVisible = !!showing;
}
