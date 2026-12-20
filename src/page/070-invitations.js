/*
 * Battle invitations (0.2.19, his wish; setting inviteBox): the game's notification box for an invitation, a dark card with
 * its 10 s bar as a strip along the bottom (it was the whole background); the inviter's name opens a small menu (Copy
 * name, Profile); "Show in battle list" opens the list on the battle (the inviter's battle by his id: patch inviteInfo,
 * window.__tkInvite). The game closes the box on any click on it: the client's parts keep their clicks.
 * (The bar resetting while the box closed on the old time: patch inviteTimer.)
 */
const INV_BOX = '.NotificationViewStyle-positionBlock';
// The game's response has a player and a result, but no battle ID. Reset on a new
// outgoing invitation, even if the answer is the same as the last one.
const invReplies = new Map();
function invReplyDuplicate(player, response, account = '') {
  const hex = longHex(player);
  if (!hex) return false;
  const id = account + '/' + hex;
  const now = Date.now();
  for (const [key, results] of invReplies) {
    for (const [result, at] of results) if (now - at >= 30000) results.delete(result);
    if (!results.size) invReplies.delete(key);
  }
  if (response == null) { invReplies.delete(id); return false; }
  // Copies can be interleaved with a different response for the same recipient.
  const result = String(response), results = invReplies.get(id) || new Map();
  const duplicate = results.has(result);
  results.set(result, now);
  invReplies.set(id, results);
  return duplicate;
}
const INV_CSS = `
/* (the card is the outer box; the inner one carries the texts and the bar) */
html[data-tk-inv] .NotificationViewStyle-commonBlockNotification:has(${INV_BOX}[data-tk-invcard]) { overflow: hidden; border-radius: .75em; background: rgba(14, 17, 20, .96) !important;
  border: 1px solid rgba(255, 255, 255, .1); box-shadow: 0 1em 2.5em rgba(0, 0, 0, .55); }
/* (fade in: a new one, not one the game only rebuilt (switching screens); fade out: the removed box put back, see invFadeOut) */
@keyframes tkInvIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes tkInvOut { from { opacity: 1; } to { opacity: 0; } }
html[data-tk-inv] .NotificationViewStyle-commonBlockNotification:has(${INV_BOX}[data-tk-invcard]:not([data-tk-invnofade])) { animation: tkInvIn .09s ease-out; }
[data-tk-invghost] { position: fixed !important; margin: 0 !important; z-index: 2147482000 !important; pointer-events: none !important;
  animation: tkInvOut .09s ease-in forwards !important; }
html[data-tk-inv] ${INV_BOX}[data-tk-invcard] { position: relative; background: transparent !important; padding-bottom: .4em !important; }
/* (the game's bar is a full-size background (min sizes 460 x 212, under the text): a strip at the bottom now) */
html[data-tk-inv] ${INV_BOX}[data-tk-invcard] .NotificationViewStyle-progressBarNotification { position: absolute !important; inset: auto 0 0 0 !important;
  width: auto !important; height: .3em !important; min-width: 0 !important; min-height: 0 !important; max-height: .3em !important; overflow: hidden; z-index: 0 !important; }
html[data-tk-inv] ${INV_BOX}[data-tk-invcard] progress { position: static !important; display: block; width: 100% !important; height: 100% !important;
  min-width: 0 !important; min-height: 0 !important; max-height: 100% !important; }
html[data-tk-inv] ${INV_BOX}[data-tk-invcard] progress::-webkit-progress-bar { background: rgba(255, 255, 255, .08) !important; }
html[data-tk-inv] ${INV_BOX}[data-tk-invcard] progress::-webkit-progress-value { background: var(--tk-invbar, rgb(62, 130, 30)) !important; }
[data-tk-invname] { cursor: pointer; transition: color .12s; }
[data-tk-invname]:hover { color: rgb(255, 214, 102) !important; text-decoration: underline; }
[data-tk-invgo] { display: inline-flex; align-items: center; gap: .3em; margin-top: .45em; color: rgb(118, 200, 255); cursor: pointer; font-size: .9em; }
[data-tk-invgo]:hover { color: #fff; text-decoration: underline; }
[data-tk-invgo].off { color: rgba(255, 255, 255, .45); cursor: default; text-decoration: none; }
/* (the game's "body span { color: white }" otherwise) */
[data-tk-invgo] > span { color: inherit !important; }
[data-tk-invgo] i { display: inline-flex; width: .95em; height: .95em; color: rgb(255, 204, 0); }
[data-tk-invgo] i svg { width: 100%; height: 100%; }
html[data-tk-inv] [data-tk-invmapline] { display: none !important; }
[data-tk-invmenu] { position: fixed; z-index: 2147483000; min-width: 9em; padding: .3em; border-radius: .5em; background: rgba(12, 14, 16, .98);
  border: 1px solid rgba(255, 255, 255, .12); box-shadow: 0 .8em 2em rgba(0, 0, 0, .6); font-family: RubikRegular, sans-serif; font-size: 14px; color: #fff; }
[data-tk-invmenu] div { padding: .45em .8em; border-radius: .35em; cursor: pointer; white-space: nowrap; }
[data-tk-invmenu] div:hover { background: rgba(255, 255, 255, .08); }`;
const keepClick = (el, options) => { for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) el.addEventListener(t, (e) => e.stopPropagation(), options); };
function invReleaseName(el) {
  el._invClicks?.abort();
  delete el._invClicks;
  el.removeAttribute('data-tk-invname');
}
function invCssOn() {
  if (!document.getElementById('tk-inv-css')) { const st = document.createElement('style'); st.id = 'tk-inv-css'; st.textContent = INV_CSS; (document.head || document.documentElement).append(st); }
}
function invMenuClose() { document.querySelectorAll('[data-tk-invmenu]').forEach((x) => x.remove()); }
// (also the match history's names (his wish 2026-12-04): name handed in, clan tag already apart; opt.addFriend: an
// "Add to friends" item; opt.kind marks whose menu it is (data-tk-invmenu="<kind>"; "" = an invitation's))
function invMenu(nameEl, given, opt = {}) {
  invMenuClose();
  invCssOn();
  const name = given || nameEl.textContent.replace(/^\[[^\]]*\]\s*/, '').trim();
  const m = document.createElement('div');
  m.setAttribute('data-tk-invmenu', opt.kind || '');
  keepClick(m);
  const item = (text, fn) => { const d = document.createElement('div'); d.textContent = text; d.addEventListener('click', () => { invMenuClose(); fn(); }); m.append(d); };
  item('Copy name', () => { ipcRenderer.send('tk:copy', name); toast(`Copied: ${name}`, 1800); });
  const s = lobbyStore();
  const url = s && window.__tkProfile && window.__tkProfile(s, name);
  if (url) item('Profile', () => window.open(url, '_blank'));
  if (opt.addFriend) item('Add to friends', opt.addFriend);
  if (opt.clan) item('Clan', opt.clan);
  const r = nameEl.getBoundingClientRect();
  m.style.left = `${Math.round(r.left)}px`;
  m.style.top = `${Math.round(r.bottom + 4)}px`;
  document.body.append(m);
  setTimeout(() => window.addEventListener('pointerdown', function off(e) { if (!e.target.closest('[data-tk-invmenu]')) { invMenuClose(); window.removeEventListener('pointerdown', off, true); } }, true), 0);
}
const invStore = () => (hud._blOn && hud._blStore ? hud._blStore : lobbyStore());
/** A queued invitation can outlive several newer invites. Replies have no entry in the WeakMap.
 * Only fall back to the last sender on game versions without the queue hook. */
function invNow(render = false) {
  const inv = window.__tkInvite;
  if (!inv || inv.id == null) return null;
  const notes = inv.note && window.__tkInviteNotes;
  const mine = notes ? notes.get(inv.note) : window.__tkInviteBattle;
  if (!mine || longHex(mine.from) !== longHex(inv.id) || (!notes && Date.now() - mine.at >= 15000)) return { inv, ib: null };
  const nav = window.__tkNav, store = invStore();
  // Notifications can redraw on every lobby mutation. Resolve the display
  // once per invitation. Navigation always reads the live list again.
  const cached = hud._inviteDisplay;
  if (render && cached?.ib === mine && cached.store === store) return { inv, ib: mine, b: cached.b, nav, store };
  let b = null;
  try {
    if (nav && store && nav.loaded(store)) {
      b = nav.battleOf(store, inv.id);
      if (b && invBattleHex(b.battle) !== invBattleHex(mine.battle)) b = null;
    }
  } catch (e) { b = null; }
  if (render) hud._inviteDisplay = { ib: mine, store, b };
  return { inv, ib: mine, b, nav, store };
}
const INV_LOCK = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 10V7.5a5 5 0 0 1 10 0V10h1.5v11h-13V10zm2.5 0h5V7.5a2.5 2.5 0 0 0-5 0z"/></svg>';
/** The link's text: lock (private), map, mode, (type). No score (0.2.22, his call: the invitation carries none
 * (BattleInfoData: id, map name, mode, private, pro, range), from the battle list it came late or not at all). The loaded
 * list's battle (map in the game's language) only when there as the card came: the text never changes under him. */
function invRender(go, x = invNow(true)) {
  if (go._busy) return;
  const ib = x && x.ib;
  const b = x && x.b;
  // (the server's map name carries the type in brackets: "Island (Railgun Master)")
  const raw = ib && ib.map ? String(ib.map) : '';
  const br = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(raw);
  const priv = b ? !!b.priv : !!(ib && ib.priv);
  const map = (b && b.map) || (br ? br[1] : raw);
  const mode = modeShort(b ? b.mode : ib && ib.mode ? ib.mode.toUpperCase() : null);
  const type = b ? (b.formatId && b.formatId !== 'CLASSIC' && b.formatName ? b.formatName : 'PRO battle') : br ? br[2] : ib && ib.pro ? 'PRO battle' : '';
  const key = map ? `${priv}|${map}|${mode}|${type}` : '';
  if (go._key === key && go.childNodes.length) return;
  go._key = key;
  go.textContent = '';
  if (!map) { go.textContent = 'Show in battle list ›'; return; }
  if (priv) { const l = document.createElement('i'); l.innerHTML = INV_LOCK; go.append(l); }
  const t = document.createElement('span');
  t.textContent = `${map}${mode ? ` ${mode}` : ''}${type ? ` (${type})` : ''}`;
  go.append(t, '›');
}
/* Fades of the cards (his wish): the card shown now (outer box, its place, font size) and whose notification it is.
 * Rebuilt or closed: by the game's state, not the box's insides (his find: it still flashed while the friends list updated;
 * a half-built box looked like another one). While the game still shows that player's notification (window.__tkInvite,
 * patch inviteInfo; null once it's gone) a new box is the same one: no fade in, the old one no fade out. */
const invCard = { el: null, rect: null, font: '', key: '', last: null, live: null };
const invNowId = () => { const i = window.__tkInvite; return i && i.id != null ? i.note || longHex(i.id) : null; };
function invKey(box) {
  const desc = box.querySelector('.NotificationViewStyle-descriptionNotification');
  const lines = desc ? [...desc.children].filter((e) => !e.hasAttribute('data-tk-invgo')).length : 0;
  return `${desc && desc.firstElementChild ? desc.firstElementChild.textContent : ''}|${lines}|${box.querySelectorAll('button, [class*="button" i]').length}`;
}
function invTrack(box) {
  const outer = box.closest('.NotificationViewStyle-commonBlockNotification') || box;
  const r = outer.getBoundingClientRect();
  if (!r.width) return;
  invCard.el = outer;
  invCard.rect = r;
  invCard.font = getComputedStyle(outer).fontSize;
  invCard.key = invKey(box);
  invCard.last = { key: invCard.key, at: Date.now() };
  invCard.live = invNowId();
}
/** Fade a non-interactive copy. Never put the game's detached controls back on the page. */
function invFadeOut(boxes) {
  const old = invCard.el;
  if (!old || old.isConnected) return;
  invCard.el = null;
  // (rebuilt: the game still shows that player's notification)
  if (invCard.live && invNowId() === invCard.live) return;
  invCard.live = null;
  const r = invCard.rect;
  if (boxes.length || !r || settings.inviteBox === false) return;
  const el = old.cloneNode(true);
  el.inert = true;
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('data-tk-invghost', '');
  Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, fontSize: invCard.font, transform: 'none' });
  // (the client's mark: no fade in on the way out)
  el.querySelectorAll(INV_BOX).forEach((b) => b.setAttribute('data-tk-invnofade', ''));
  document.body.append(el);
  setTimeout(() => el.remove(), 120);
}
/** A notification's bar colour as the game draws it (its ::-webkit-progress-value rule; red for a refusal, green ...),
 * solid and darker like the invitation's (the game's green 118,255,51 -> 62,130,30). Cached per class. */
function invBarColor(prog) {
  const key = `${prog.className}|${prog.parentElement ? prog.parentElement.className : ''}|${prog.closest(INV_BOX).className}`;
  const cache = hud._invBarCol || (hud._invBarCol = new Map());
  if (cache.has(key)) return cache.get(key);
  let found = null;
  for (const sh of document.styleSheets) {
    if (sh.ownerNode && sh.ownerNode.id === 'tk-inv-css') continue;
    let rules;
    try { rules = sh.cssRules; } catch (e) { continue; }
    for (const r of rules) {
      const sel = r.selectorText;
      if (!sel || !sel.includes('::-webkit-progress-value')) continue;
      const c = r.style.backgroundColor || r.style.background;
      if (!c) continue;
      for (const part of sel.split(',')) {
        const base = part.split('::-webkit-progress-value')[0].trim();
        try { if (part.includes('::-webkit-progress-value') && base && prog.matches(base)) found = c; } catch (e) { /* not a selector here */ }
      }
    }
  }
  const m = found && /rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(found);
  const h = !m && found && /#([0-9a-f]{6})\b/i.exec(found);
  const rgb = m ? [+m[1], +m[2], +m[3]] : h ? [0, 2, 4].map((i) => parseInt(h[1].slice(i, i + 2), 16)) : null;
  const out = rgb ? `rgb(${rgb.map((v) => Math.round(v * 0.52)).join(', ')})` : 'rgba(255, 255, 255, .35)';
  cache.set(key, out);
  return out;
}
/** The inviter's battle in the battle list (asked for when it isn't loaded), then the list on it. */
async function invGo(link) {
  const x = invNow();
  if (!x?.ib || x.ib !== link._invite || !x.nav || !x.store) return;
  const { nav, store, inv, ib } = x;
  const find = () => {
    try {
      const current = nav.loaded(store) ? nav.battleOf(store, inv.id) : null;
      return current && invBattleHex(current.battle) === invBattleHex(ib.battle) ? current : null;
    } catch (e) { return null; }
  };
  let b = x.b;
  // (not in the loaded list (private battles never are) or no list yet: the invited battle by its id (patch inviteBattle),
  // the game's GoToBattleInfoByBattleId as the battle link field: the server answers, private battles show too)
  const hex = !b ? invBattleHex(ib.battle) : null;
  if (hex && window.__tkLink) {
    let ok = false;
    try { ok = !!window.__tkLink(store, hex.padStart(16, '0')); } catch (e) { hud.warn('invitation: battle by id', e); }
    if (ok) { hookJoin(store); return; }
  }
  const say = (text) => { link._busy = true; link.classList.add('off'); link.textContent = text; };
  const done = () => { link._busy = false; link.classList.remove('off'); link._key = null; invRender(link); };
  if (!b && nav.loaded(store)) { say('Not in the battle list'); setTimeout(done, 2500); return; }
  if (!b) {
    // (the list not there yet (right after a login): the battle list opens at once, the battle is selected once it's in)
    say('Looking for the battle…');
    try { if (!nav.loaded(store)) nav.request(store); if (gameScreen(store) !== 'Lobby.Battles.List') store.cas(nav.list()); } catch (e) { /* asked */ }
    for (let i = 0; i < 40 && !b; i++) { await new Promise((r) => setTimeout(r, 200)); b = find(); }
  }
  if (!b) { say('Not in the battle list'); setTimeout(done, 2500); return; }
  done();
  // (the list just opened sets its own tab: once it's up, its tab and the battle are set directly, checked once more)
  const pick = () => { try { store.cas(nav.selectFormat(b.format)); store.cas(nav.select(b.battle)); } catch (e) { hud.warn('invitation: battle', e); } };
  if (gameScreen(store) === 'Lobby.Battles.List') pick(); else goToBattle(store, b);
  for (let i = 0; i < 2; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (!nav.selected(store, b.battle)) pick();
  }
}
function inviteBox() {
  const on = settings.inviteBox !== false;
  if (on !== document.documentElement.hasAttribute('data-tk-inv')) document.documentElement.toggleAttribute('data-tk-inv', on);
  if (!on) {
    clearInterval(hud._invTick);
    hud._invTick = hud._inviteDisplay = invCard.el = invCard.live = null;
    document.querySelectorAll('[data-tk-invgo], [data-tk-invghost]').forEach(el => el.remove());
    document.querySelectorAll('[data-tk-invname]').forEach(invReleaseName);
    return;
  }
  invCssOn();
  const boxes = [...document.querySelectorAll(INV_BOX)].filter((b) => !b.closest('[data-tk-invghost]'));
  invFadeOut(boxes);
  // (the card's line as the game redraws the box, while one is up)
  if (boxes.length && !hud._invTick) hud._invTick = setInterval(() => { try { inviteBox(); } catch (e) { /* next */ } }, 1000);
  else if (!boxes.length && hud._invTick) { clearInterval(hud._invTick); hud._invTick = hud._inviteDisplay = null; }
  for (const box of boxes) {
    const desc = box.querySelector('.NotificationViewStyle-descriptionNotification');
    const old = desc && desc.querySelector('[data-tk-invgo]');
    const x = desc && invNow(true);
    if (old && old._invite === x?.ib) { invRender(old, x); continue; }
    if (old) old.remove();
    if (desc) for (const line of desc.querySelectorAll('[data-tk-invmapline]')) line.removeAttribute('data-tk-invmapline');
    // (a user's notification (patch inviteInfo: window.__tkInvite, null for any other): the invitation and the answers
    // to yours ("... refused / is joining ..."): all as a card, the name with Copy name / Profile)
    const user = !!(desc && box.querySelector('.NotificationViewStyle-commonBlockButtonYesNo') && window.__tkInvite);
    const was = box.hasAttribute('data-tk-invcard');
    if (user && !was) {
      // (the same notification rebuilt by the game (its card just went): no fade in again)
      const key = invKey(box), last = invCard.last;
      if ((invCard.live && invNowId() === invCard.live) || (last && last.key === key && Date.now() - last.at < 1500)) box.setAttribute('data-tk-invnofade', '');
      box.setAttribute('data-tk-invcard', '');
      // (its fade in once: after it the card never replays it (his find: it flashed while the friends list updated))
      setTimeout(() => { if (box.isConnected) box.setAttribute('data-tk-invnofade', ''); }, 150);
    } else if (!user && was && !window.__tkInvite) {
      box.removeAttribute('data-tk-invcard');
      box.querySelectorAll('[data-tk-invname]').forEach(invReleaseName);
    }
    // (a card stays a card while the game redraws its insides: its texts / buttons are gone for a moment then, and taking
    // the card look away for it flashed the game's own look (his find, friends list open). Only another kind of
    // notification (window.__tkInvite null) takes it away)
    if (!box.hasAttribute('data-tk-invcard') || !desc) continue;
    invTrack(box);
    const nameEl = desc.firstElementChild;
    if (nameEl && !nameEl.hasAttribute('data-tk-invname')) {
      nameEl.setAttribute('data-tk-invname', '');
      const { signal } = nameEl._invClicks = new AbortController();
      keepClick(nameEl, { signal });
      nameEl.addEventListener('click', () => invMenu(nameEl), { signal });
    }
    // (an invitation TO you: the battle from the invitation (patch inviteBattle) by the same sender. Not the box saying
    // someone refused YOUR invitation (his find): that one's strip keeps the game's colour (red / green), darker)
    if (!(x && x.ib)) {
      const prog = box.querySelector('progress');
      const col = prog && invBarColor(prog);
      if (col && box.style.getPropertyValue('--tk-invbar') !== col) box.style.setProperty('--tk-invbar', col);
      continue;
    }
    if (box.style.getPropertyValue('--tk-invbar')) box.style.removeProperty('--tk-invbar');
    // (the game's own "Island (Railgun Master) CTF" line: the link says it now)
    if (x.ib.map) for (const el of desc.children) if (el !== desc.firstElementChild && el.textContent.trim().startsWith(String(x.ib.map))) el.setAttribute('data-tk-invmapline', '');
    const go = document.createElement('span');
    go._invite = x.ib;
    go.setAttribute('data-tk-invgo', '');
    invRender(go, x);
    keepClick(go);
    go.addEventListener('click', () => { if (!go.classList.contains('off')) invGo(go); });
    desc.append(go);
  }
}
function save() {
  try { darkBg(); bgPicDraw(); settingsOverlay(); inviteBox(); chatLogCard(); chatLookCss(); } catch (e) { /* only the look */ }
  // (a profile switch / paste / reset is on its way: this page's settings are the OLD profile's, a save now could land
  // after the new ones and undo them; what was pending went out with the switch's own saveNow first. 0.1.236)
  try { if (hud._profSwitching) return; } catch (e) { /* hud not set up yet: start-up */ }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
  // (a real change, not only a learnt name or a dragged window: "Saving…" while you change things)
  // (try: a save while the page's script is still being set up, before what this uses exists, must not throw)
  try { if (clientDirty()) savedBusy(); } catch (e) { /* only the note */ }
}
