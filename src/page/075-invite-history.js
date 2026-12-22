// The third Friends tab shares the game's panel, Q/E row and Back destination.
// Only the invitation handler records entries. Notification cards can be rebuilt,
// suppressed or show a reply to an outgoing invitation.
const invHistory = { tab: null, view: null, pending: null };
const INV_HISTORY_CSS = `
[data-tk-invtab] { position: relative; text-transform: uppercase; }
[data-tk-invtab][data-on] { color: #76ff33 !important; }
[data-tk-invtab][data-on]::after { content: ''; position: absolute; inset: auto 0 0; height: 1px; background: #76ff33; box-shadow: 0 0 .6em #76ff33; }
.MenuComponentStyle-battleTitleCommunity:has([data-tk-invtab][data-on]) .-activeMenu:not(:hover) { color: white !important; }
.MenuComponentStyle-battleTitleCommunity:has([data-tk-invtab][data-on]) .-menuItemActive { display: none !important; }
/* The search field sits at the top of its taller wrapper. Match the field itself. */
.InvitationWindowsComponentStyle-header [data-tk-invtab] { align-self: flex-start; margin-left: auto; height: 3.125em; padding: 0 1.4em; border: 0; background: #ffffff10;
  color: #bfd5fa; cursor: pointer; font: bold 1em RubikRegular, sans-serif; border-radius: .35em; }
.InvitationWindowsComponentStyle-header [data-tk-invtab]:hover { color: white; background: #ffffff20; }
.InvitationWindowsComponentStyle-centerBlock:has(> [data-tk-invhistory]) { position: relative; }
.InvitationWindowsComponentStyle-centerBlock:has(> [data-tk-invhistory]) > :is(.InvitationWindowsComponentStyle-usersScroll, .InvitationWindowsComponentStyle-buttonsContainer),
.InvitationWindowsComponentStyle-header:has([data-tk-invtab][data-on]) > :not([data-tk-invtab]) { visibility: hidden !important; pointer-events: none !important; }
.InvitationWindowsComponentStyle-centerBlock > [data-tk-invhistory] { top: 7em; left: 0; transform: none; width: calc(100% - 1.1em); height: calc(100% - 10em); }
.FriendListComponentStyle-containerFriends:has(> [data-tk-invhistory]) { position: relative; }
.FriendListComponentStyle-containerFriends:has(> [data-tk-invhistory]) > :not([data-tk-invhistory]) { visibility: hidden !important; pointer-events: none !important; }
[data-tk-invhistory] { position: absolute; left: 50%; transform: translateX(-50%); top: 0; display: flex; flex-direction: column;
  width: min(94%, 71em); height: calc(100% - 5em); color: white; font-family: RubikRegular, sans-serif; }
html[data-tk-setov] [data-tk-panel="friends"] > [data-tk-invhistory] { left: calc(var(--tk-pl) + 1.6em); transform: none;
  width: calc(var(--tk-pw) - 3.2em); height: calc(var(--tk-pt) + var(--tk-ph) - 1.4em); }
[data-tk-invhistory] header, .tkih-empty strong { font: bold 1.35em RubikRegular, sans-serif; }
[data-tk-invhistory] header { display: flex; justify-content: center; align-items: center; height: 2.4em; margin-bottom: .95em; flex: none; }
[data-tk-invhistory] header b { color: #ffbc09; margin-left: .5em; }
.tkih-empty { margin: auto; text-align: center; color: #c1d6f9; line-height: 1.55; }
.tkih-empty svg { display: block; width: 3.3em; margin: 0 auto 1em; opacity: .7; }
.tkih-empty strong { display: block; margin-bottom: .5em; color: white; }
.tkih-empty small { display: block; color: #99a6b9; font-size: .94em; margin-top: .2em; }
[data-tk-invrows] { container-type: inline-size; overflow-y: auto; scrollbar-color: #ffffff40 transparent; scrollbar-width: thin; }
[data-tk-invrows] button { width: 100%; display: grid; grid-template-columns: 6.4em minmax(0, 1fr) auto 11em; align-items: center; gap: 1em;
  padding: .5em 1.3em .5em .5em; margin-bottom: .5em; border: 0; border-radius: .4em; text-align: left;
  background: #ffffff19; color: white; font: 1em RubikRegular, sans-serif; cursor: pointer; transition: background .12s; }
[data-tk-invrows] button:enabled:hover { background: #76ff3326; }
[data-tk-invrows] button:focus-visible { outline: 2px solid #76ff33; outline-offset: -2px; }
[data-tk-invrows] .tkih-map { display: grid; place-items: center; position: relative; aspect-ratio: 16/9; overflow: hidden;
  border-radius: .26em; background: #131c26; color: #9eb4cd; }
.tkih-map img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.tkih-map svg { width: 1.7em; }
[data-tk-invrows] strong, [data-tk-invrows] small { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
[data-tk-invrows] strong { color: #76ff33; font-size: 1.2em; line-height: 1.3; }
[data-tk-invrows] small { margin-top: .25em; font-size: .99em; color: #d3e2f5; }
[data-tk-invrows] small svg { width: .95em; margin-right: .35em; vertical-align: -.1em; color: #ffbc09; }
[data-tk-invrows] time { display: flex; align-items: center; gap: .45em; white-space: nowrap; color: #b1c2d6; font-size: .95em; font-variant-numeric: tabular-nums; }
[data-tk-invrows] time svg { width: 1em; }
[data-tk-invrows] b { display: flex; align-items: center; justify-content: flex-end; gap: .6em; color: #76ff33; }
[data-tk-invrows] button:enabled b::after { content: ''; width: .42em; height: .42em; border: solid currentColor; border-width: 2px 2px 0 0; transform: rotate(45deg); }
[data-tk-invrows] button:disabled { filter: grayscale(1); opacity: .58; cursor: default; }
@container (max-width: 44em) {
  [data-tk-invrows] button { grid-template-columns: 5em minmax(0, 1fr) auto; gap: .2em .75em; padding-right: .75em; }
  [data-tk-invrows] .tkih-map, [data-tk-invrows] .tkih-details { grid-row: span 2; }
  [data-tk-invrows] small { white-space: normal; overflow-wrap: anywhere; line-height: 1.25; }
  [data-tk-invrows] time, [data-tk-invrows] b { grid-column: 3; justify-self: end; font-size: .9em; }
  [data-tk-invrows] time { align-self: end; }
  [data-tk-invrows] b { align-self: start; }
}
@container (max-width: 26em) {
  [data-tk-invrows] button { grid-template-columns: minmax(0, 1fr) auto; padding-left: .75em; }
  [data-tk-invrows] .tkih-map { display: none; }
  [data-tk-invrows] time, [data-tk-invrows] b { grid-column: 2; }
}
`;
function invAccount() {
  if (hud._accBusy || window.__tkRpSkip) return null;
  const store = lobbyStore(), me = store && window.__tkNav.me(store);
  return me && longHex(me.id);
}
// Battle links carry the unsigned 64-bit pattern, even if the game's Long is signed.
function invBattleHex(id) {
  const hex = longHex(id);
  return hex?.startsWith('-') ? BigInt.asUintN(64, -BigInt(`0x${hex.slice(1)}`)).toString(16) : hex;
}
async function invRemember(ib, name, receiver, readName) {
  if (hud._accBusy || window.__tkRpSkip) return;
  const account = longHex(receiver) || invAccount(), battle = invBattleHex(ib.battle);
  if (!account || !battle) {
    ipcRenderer.send('tk:log', 'invitation history: missing ' + (!account ? 'account' : 'battle ID'));
    return;
  }
  // The game can post the notification before the friend's UID arrives.
  // Wait only on this sender. Never take the name from a later popup.
  name = String(name || '').trim();
  if (!name) {
    for (const delay of [100, 250, 500, 1000, 2000]) {
      if (!readName) break;
      await new Promise(resolve => setTimeout(resolve, delay));
      if (invAccount() !== account) return;
      try { name = String(readName() || '').trim(); } catch { continue; }
      if (name) break;
    }
    if (!name) name = 'Unknown player';
  }
  const entry = { at: ib.at, battle, name: String(name), map: String(ib.map || ''), mode: modeShort(String(ib.mode || '').toUpperCase()), priv: ib.priv };
  if (ib.pro && !/\([^()]*\)\s*$/.test(entry.map)) entry.map += ' (PRO battle)';
  // The main process may not have bound the window yet. profileBind runs every
  // three seconds. Only retry an explicit refusal, always for the original account.
  let saved = await ipcRenderer.invoke('tk:invites', account, entry);
  if (!saved && hud._profKey !== account) {
    await new Promise(resolve => setTimeout(resolve, 3500));
    if (invAccount() !== account) return;
    saved = await ipcRenderer.invoke('tk:invites', account, entry);
  }
  if (!saved) {
    ipcRenderer.send('tk:log', 'invitation history: save rejected');
    return;
  }
  if (invHistory.view && invHistory.account === account) await invHistoryRead();
}
function invMissing() {
  const p = invHistory.pending;
  invHistory.pending = null;
  if (!p || Date.now() > p.until || invAccount() !== p.account || p.view !== invHistory.view) return;
  ipcRenderer.invoke('tk:invites', p.account, { battle: p.battle, finished: true }).then(invHistoryRead).catch(() => {});
}

// The loaded list is authoritative for public battles only. Never follow a
// private link in the background. Opening one is a navigation in the game.
function invAvailability(row, battles) {
  if (row.finished) return { text: 'Finished', disabled: true };
  if (battles?.has(row.battle)) return { text: 'View battle', disabled: false };
  if (row.priv) return { text: 'View private battle', disabled: false };
  return { text: battles ? 'Finished' : 'Checking…', disabled: true };
}
function invBattles(store) {
  const nav = window.__tkNav;
  const list = store && nav.loaded(store) && nav.allBattles(store);
  return list ? new Map(list.map(b => [invBattleHex(b.battle), b])) : null;
}
function invHistoryGo(row) {
  const h = invHistory, store = lobbyStore();
  if (!store || !h.view?.isConnected || !h.account || invAccount() !== h.account || h.pending?.until > Date.now()) return;
  const battles = invBattles(store), b = battles?.get(row.battle);
  if (invAvailability(row, battles).disabled) { invHistoryUpdate(); return; }
  if (b) {
    goToBattle(store, b);
    blRevealSelected();
    return;
  }
  hookJoin(store);
  h.pending = { account: h.account, battle: row.battle, view: h.view, until: Date.now() + 8000 };
  if (!window.__tkLink?.(store, row.battle.padStart(16, '0'))) {
    h.pending = null;
    toast('Couldn’t open this battle', 2500);
  } else invHistoryUpdate();
}
// The lobby may finish loading its map catalog after the panel opens. Keep the
// map icon for unknown names and failed downloads, without retrying every tick.
function invHistoryPreview(item, store, battle) {
  if (item.picture) return;
  // The invite carries the sender's translated name. Resolve by the original
  // battle ID in our own catalogue while it is still listed.
  let local = item.localMap;
  if (!local && battle && store) {
    try { local = item.localMap = window.__tkNav?.battleMap?.(store, battle.battle); } catch { /* catalogue still loading */ }
  }
  const url = lobbyMaps.pictures.get(local) || lobbyMaps.pictures.get(item.map.trim());
  if (!url) return;
  if (item.failed === url && (item.attempts >= 3 || Date.now() < item.retryAt)) return;
  if (item.failed !== url) item.attempts = 0;
  item.picture = true;
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.draggable = false;
  img.onerror = () => {
    img.remove();
    item.picture = false;
    item.failed = url;
    item.retryAt = Date.now() + 3000 * ++item.attempts;
  };
  img.src = url;
  item.preview.append(img);
}
function invAge(at, now) {
  const minutes = Math.floor((now - at) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
  const hours = Math.floor(minutes / 60);
  return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
}
function invHistoryUpdate() {
  const h = invHistory;
  if (!h.view?.isConnected) return;
  if (h.account !== invAccount()) { invHistoryClose(); return; }
  if (!h.rows?.length) return;
  const store = lobbyStore(), nav = window.__tkNav, battles = invBattles(store);
  if (!battles && store) {
    if (nav.inBattle(store)) askListInvite(nav, store);
    else askList(nav, store, true);
  }
  const now = Date.now();
  if (h.pending && h.pending.until <= now) h.pending = null;
  for (const item of h.rows) {
    const { row, button, status, age } = item;
    const label = invAge(row.at, now);
    if (age.data !== label) age.data = label;
    invHistoryPreview(item, store, battles?.get(row.battle));
    const state = invAvailability(row, battles);
    const text = h.pending?.battle === row.battle ? 'Opening…' : state.text;
    if (status.textContent !== text) status.textContent = text;
    const disabled = !!h.pending || state.disabled;
    if (button.disabled !== disabled) button.disabled = disabled;
  }
}
function invHistoryRow(row) {
  const button = document.createElement('button');
  button.type = 'button';
  button.innerHTML = '<span class="tkih-map" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17M15 5v17"/></svg></span>'
    + '<span class="tkih-details"><strong></strong><small></small></span>'
    + '<time><svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="10" cy="10" r="8"/><path d="M10 5v5l3 2"/></svg></time><b></b>';
  const [preview, details, time, status] = button.children;
  const [name, battle] = details.children;
  const age = document.createTextNode('');
  time.dateTime = new Date(row.at).toISOString();
  time.append(age);
  name.textContent = row.name;
  const [, map, format] = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(row.map) || [null, row.map, ''];
  if (row.priv) battle.innerHTML = INV_LOCK;
  battle.append([map, row.mode, format].filter(Boolean).join('  ·  ') || 'Battle');
  button.addEventListener('click', () => invHistoryGo(row));
  return { row, button, status, map, preview, age };
}
async function invHistoryRead() {
  const h = invHistory, { view, account } = h;
  if (!view || !account) return;
  const read = h.latestRead = {};
  const rows = await ipcRenderer.invoke('tk:invites', account);
  if (read !== h.latestRead || !view.isConnected || view !== h.view || account !== invAccount()) return;
  if (!rows?.length) h.rows = null;
  if (!rows) { view.textContent = 'Invitation history is unavailable'; return; }
  if (!rows.length) {
    view.innerHTML = '<div class="tkih-empty"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"><rect x="4" y="10" width="40" height="28" rx="4"/><path d="M5 13l19 14 19-14"/></svg>'
      + '<strong>NO INVITATIONS YET</strong><div>Battle invitations you receive during this session will appear here.</div>'
      + '<small>History is cleared when you close the client.</small></div>';
    return;
  }
  // Rows only arrive or change status during a session. Insert new ones without
  // replacing the list, losing keyboard focus or loading the same previews again.
  let list = view.querySelector('[data-tk-invrows]');
  if (!list) {
    view.innerHTML = '<header>BATTLE INVITATIONS <b></b></header><div data-tk-invrows></div>';
    list = view.lastElementChild;
    h.rows = [];
  }
  const existing = new Map(h.rows.map(item => [item.row.id, item]));
  view.querySelector('header b').textContent = rows.length;
  h.rows = rows.map((row, i) => {
    const item = existing.get(row.id);
    if (item) { item.row.finished = row.finished; return item; }
    const added = invHistoryRow(row);
    list.insertBefore(added.button, list.children[i] || null);
    return added;
  });
  invHistoryUpdate();
}
function invHistoryClose() {
  const h = invHistory;
  clearInterval(h.timer);
  h.view?.remove();
  h.tab?.removeAttribute('data-on');
  if (!h.picker) h.tab?.setAttribute('aria-selected', 'false');
  if (h.picker && h.tab) h.tab.textContent = 'History';
  h.view = h.rows = h.pending = h.account = null;
}
function invHistoryOpen() {
  const h = invHistory, account = invAccount();
  if (!account || h.view || !h.card?.isConnected) return;
  h.account = account;
  h.tab.setAttribute('data-on', '');
  if (!h.picker) h.tab.setAttribute('aria-selected', 'true');
  if (h.picker) h.tab.textContent = '‹ Invite friends';
  const view = h.view = document.createElement('section');
  view.setAttribute('data-tk-invhistory', '');
  h.card.append(view);
  invHistoryRead().catch(e => hud.warn('invitation history', e));
  h.timer = setInterval(() => { try { invHistoryUpdate(); } catch (e) { hud.warn('invitation history', e); } }, 1000);
}
function invHistoryTabs() {
  const h = invHistory;
  if (h.tab?.isConnected && h.card?.isConnected) {
    if (h.view && !h.view.isConnected) {
      if (h.account !== invAccount()) { invHistoryClose(); return; }
      h.card.append(h.view);
      invHistoryRead().catch(e => hud.warn('invitation history', e));
    }
    return;
  }
  if (h.tab) {
    invHistoryClose();
    h.tab.parentElement?.removeEventListener('click', invHistoryNative, true);
    h.tab.remove();
    h.tab = h.card = null;
  }
  const card = document.querySelector(FRIEND_LISTS);
  if (!card) {
    // Its :has() rules hide siblings of History. Once the panel closes,
    // leaving them active makes unrelated lobby changes restyle the page.
    document.getElementById('tk-invhistory-css')?.remove();
    return;
  }
  h.picker = card.matches(INVW_BLOCK);
  const tabs = h.picker ? card.querySelector('.InvitationWindowsComponentStyle-header')
    : document.querySelector('.MenuComponentStyle-battleTitleCommunity .MenuComponentStyle-mainMenuItem')?.parentElement;
  if (!tabs || (!h.picker && tabs.children.length !== 2)) return;
  if (!document.getElementById('tk-invhistory-css')) {
    const style = document.createElement('style');
    style.id = 'tk-invhistory-css';
    style.textContent = INV_HISTORY_CSS;
    document.head.append(style);
  }
  h.card = card;
  const tab = h.tab = document.createElement(h.picker ? 'button' : 'div');
  tab.setAttribute('data-tk-invtab', '');
  if (h.picker) tab.type = 'button';
  else {
    tab.className = 'MenuComponentStyle-mainMenuItem';
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', 'false');
    tabs.addEventListener('click', invHistoryNative, true);
  }
  tab.textContent = 'History';
  tab.addEventListener('click', () => h.picker && h.view ? invHistoryClose() : invHistoryOpen());
  tabs.append(tab);
}
function invHistoryNative(e) {
  if (invHistory.view && !invHistory.tab.contains(e.target)) invHistoryClose();
}
window.addEventListener('keydown', e => {
  const h = invHistory;
  if (!h.tab?.isConnected) return;
  if (h.picker) {
    // The game's Invite action could still have a selected recipient behind History.
    if (h.view && (e.code === 'KeyI' || e.code === 'Enter')) { e.preventDefault(); e.stopImmediatePropagation(); }
    return;
  }
  if (!['KeyQ', 'KeyE'].includes(e.code) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (panel || editLayer || keyWait || hud._accOpen || hud._histOpen || e.target?.closest?.('input,textarea,select,[contenteditable=true]')) return;
  const tabs = h.tab.parentElement, dir = e.code === 'KeyE' ? 1 : -1;
  if (!h.view && !tabs.children[dir === 1 ? 1 : 0].classList.contains('-activeMenu')) return;
  if (!freeAt(h.tab, h.tab.getBoundingClientRect())) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  if (!h.view) invHistoryOpen();
  else {
    invHistoryClose();
    const next = tabs.children[dir === 1 ? 0 : 1];
    if (!next.classList.contains('-activeMenu')) next.click();
  }
}, true);
