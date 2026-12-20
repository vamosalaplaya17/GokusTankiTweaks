/* ------------------------------------------------------------------ match history
 * Every battle you play is recorded (window.__tkNav.matchSnap, patch battleList): once a second
 * while you're in it, sent to main.js (match-history.json, the last 300) every 15 s and at its end.
 * The end: the game's BattleResult arrives (result: win / loss / draw; DM: your place). Left before
 * that (or the client closed): "left", with the score and players as last seen. A battle that goes
 * on with a new round (PRO battles) is a new entry per round. Duration: from when the client first
 * saw you in it to the end (your time in that battle).
 */
// the modes' short names as players say them (the game's BattleMode enum)
const MODE_SHORT = { AS: 'ASL', RUGBY: 'RGB', TUTORIAL: '', HOLIDAY: '' };
const modeShort = (m) => (m ? (m in MODE_SHORT ? MODE_SHORT[m] : String(m)) : '');
/** A game number as a JS number (Kotlin Long: two 32-bit halves). */
function kNum(v) {
  if (typeof v === 'number') return v;
  if (v == null) return null;
  if (typeof v === 'object') {
    const p = Object.values(v).filter((x) => typeof x === 'number');
    if (p.length === 2) return p[1] * 4294967296 + (p[0] >>> 0);
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
hud._hist = [];
ipcRenderer.invoke('tk:history-get').then((l) => { if (Array.isArray(l)) hud._hist = l; }).catch(() => {});
// (which of them have a replay: asked for again when the window opens)
hud._histReplays = new Set();
hud._histFavs = new Set(); // (battles with a starred replay: the bins say so, stage 6)
ipcRenderer.invoke('tk:replay-keys').then((l) => { if (Array.isArray(l)) hud._histReplays = new Set(l); }).catch(() => {});
/** Which battles have a replay / a starred one, asked anew (the manager deleted one: its ▶ goes). */
function histReplaysAgain() {
  return Promise.all([ipcRenderer.invoke('tk:replay-keys').catch(() => null), ipcRenderer.invoke('tk:replay-favs').catch(() => null)]).then(([keys, favs]) => {
    const was = JSON.stringify([[...hud._histReplays].sort(), [...hud._histFavs].sort()]);
    if (Array.isArray(keys)) hud._histReplays = new Set(keys);
    if (Array.isArray(favs)) hud._histFavs = new Set(favs);
    if (hud._histOpen && JSON.stringify([[...hud._histReplays].sort(), [...hud._histFavs].sort()]) !== was) histKeepPlace(renderHistory);
  });
}
ipcRenderer.on('tk:replay-gone', () => { histReplaysAgain(); });
/** What deleting these battles takes with it (his wish: "this will delete its replay too"): '' none, else a sentence. */
function histReplaysToo(keys) {
  const n = keys.filter((k) => hud._histReplays.has(k)).length, fav = keys.filter((k) => hud._histFavs.has(k)).length;
  if (!n) return '';
  if (keys.length === 1) return `This will delete its ${fav ? 'favourite ' : ''}replay too`;
  return `This will delete ${n === 1 ? 'a replay' : `${n} replays`} too${fav ? ` (${fav === n ? (n === 1 ? 'a favourite' : 'all favourites') : `${fav} favourite${fav === 1 ? '' : 's'}`})` : ''}.`;
}
function histPut(entry) {
  const clean = JSON.parse(JSON.stringify(entry, (k, v) => (k.startsWith('_') ? undefined : v)));
  ipcRenderer.send('tk:history-put', clean);
  const i = hud._hist.findIndex((x) => x.key === clean.key);
  if (i >= 0) hud._hist[i] = clean; else hud._hist.unshift(clean);
  hud._hist.sort((a, b) => (b.start || 0) - (a.start || 0));
  if (hud._hist.length > 300) hud._hist.length = 300;
  entry._saved = Date.now();
  if (hud._histOpen) renderHistory();
}
// The end screen uses the live roster (online), history keeps departed players (gone).
// Tied scores share a place, independent of how the table is currently sorted.
function matchPlacing(players, me, teamMode) {
  const score = kNum(me.score) || 0;
  let place = 1, of = 1;
  for (const p of players) {
    if (p.me || p.gone || p.online === false || (teamMode && p.team !== me.team)) continue;
    of++;
    if (kNum(p.score) > score) place++;
  }
  return { place, of };
}
function matchFill(cur, s) {
  cur.map = String(s.mapShort || s.map || cur.map || '').trim() || null;
  cur.mode = s.mode != null ? String(s.mode) : cur.mode || null;
  cur.mm = !!s.mm;
  cur.custom = s.custom ? String(s.custom) : null;
  cur.formatId = s.formatId || null;
  cur.formatName = s.formatName || null;
  cur.limit = kNum(s.limit);
  cur.fund = kNum(s.fund);
  cur.teams = { A: kNum(s.teams && s.teams.TEAM_A) || 0, B: kNum(s.teams && s.teams.TEAM_B) || 0 };
  // everyone as last seen; who isn't there any more stays (marked gone)
  const prev = new Map((cur.players || []).map((p) => [p.id, p]));
  const now = new Set();
  const clans = histClans(); // (clan ids for the history's Clan item, his wish)
  for (const p of s.players) {
    const id = longHex(p.id) || String(p.id);
    now.add(id);
    const cl = clans.get(id), old = prev.get(id);
    const cid = cl ? cl.hex : old && old.cid ? old.cid : undefined;
    prev.set(id, { id, cid, name: p.name != null ? String(p.name) : '?', clan: p.clan ? String(p.clan) : '', rank: kNum(p.rank),
      team: p.team != null ? String(p.team) : null, gs: kNum(p.gs), score: kNum(p.score) || 0, kills: kNum(p.kills) || 0,
      deaths: kNum(p.deaths) || 0, cr: kNum(p.cr), stars: kNum(p.stars), me: !!p.me, gone: p.online === false });
  }
  for (const [id, p] of prev) if (!now.has(id)) p.gone = true;
  cur.players = [...prev.values()];
  cur.teamMode = cur.players.some((p) => p.team === 'TEAM_A' || p.team === 'TEAM_B');
  // your place: in your team (team modes) or among everyone (DM), by score
  const me = cur.players.find((p) => p.me);
  if (me) Object.assign(cur, matchPlacing(cur.players, me, cur.teamMode));
}
function matchResult(cur) {
  const me = cur.players.find((p) => p.me);
  if (!me) return 'done';
  if (!cur.teamMode) return 'dm';
  const mine = me.team === 'TEAM_A' ? cur.teams.A : cur.teams.B, other = me.team === 'TEAM_A' ? cur.teams.B : cur.teams.A;
  return mine > other ? 'win' : mine < other ? 'loss' : 'draw';
}
function matchTick() {
  if (settings.matchHistory === false) return;
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !nav.matchSnap || !nav.inBattle || !store) return;
  let s = null;
  try { if (nav.inBattle(store)) s = nav.matchSnap(store); } catch (e) { hud.warn('match snapshot', e); }
  let cur = hud._match;
  const id = s && longHex(s.battle);
  const end = (c) => { // left (or closed) before the end: kept with what was seen, unless it was only a moment
    if (!c.result && !c._staleDone) { c.result = 'left'; c.end = c.end || Date.now(); // (last seen a tick ago; recording off or the PC asleep in between: not counted)
      if (c.end - c.start >= 10000) histPut(c); }
  };
  if (!s || !id || !s.players || !s.players.length) {
    // Continue can briefly clear the roster before the next team assignment.
    // Keep the finished key until the same battle actually starts again.
    if (cur?.result && cur.id === id) return;
    if (cur) { end(cur); hud._match = null; }
    return;
  }
  // another battle, or the next round of this one after its end
  // (the next round never continues the kept entry (0.2.16): the kept key is the round before's, every new round of a
  // battle overwrote the one before, one entry with the first round's start for a whole evening in one battle)
  const nextRound = !!(cur && cur.id === id && (cur.result || cur._continued || cur._staleDone) && !s.done);
  if (cur && (cur.id !== id || nextRound)) { end(cur); cur = hud._match = null; }
  if (!cur) {
    // (a result already there when the client first sees the battle: the round you came into just
    // ended, or one the game still holds from before; it only counts once it was gone in between)
    // (acc: the account that played it: with two account windows both record into the same file, each window's
    // history shows its own account's battles)
    const meP = (s.players || []).find((p) => p.me);
    // (the same battle after F5 / the client reopened: its entry goes on, keptBattle)
    const kept = nextRound ? null : keptBattle(id);
    // (nor an entry whose round was over (F5 on the results): it's finished, the next round gets its own)
    const km = kept && !kept.bt?.done && kept.match && kept.match.key && !kept.match.over ? kept.match : null;
    cur = hud._match = { key: km ? km.key : `${id}-${Date.now()}`, id, acc: meP ? longHex(meP.id) || String(meP.id) : null, start: km ? km.start : Date.now(), result: null, _saved: Date.now(), _staleDone: !!s.done };
  }
  if (cur.result || cur._staleDone) return; // never save a new entry for results already on screen
  // (your own row may come a moment after the battle's: the account filled in then; without it the battle showed in
  // every account window's history)
  if (!cur.acc) { const meP = s.players.find((p) => p.me); if (meP) cur.acc = longHex(meP.id) || String(meP.id); }
  matchFill(cur, s);
  // your own stats of this round (damage dealt, distance), see battleTimer
  const my = hud._my;
  if (my && my.id === id) {
    cur.my = { dealt: Math.round(my.dealt), hits: my.hits, crits: my.crits, taken: Math.round(my.taken), healed: Math.round(my.healed), dist: Math.round(my.dist) };
    if (my.sup && Object.values(my.sup).some((n) => n > 0)) cur.my.sup = { ...my.sup };
    if (my.multi && Object.values(my.multi).some((n) => n > 0)) cur.my.multi = { ...my.multi };
  }
  cur.end = Date.now();
  if (s.done) {
    cur.result = matchResult(cur); histPut(cur);
  }
  else if (Date.now() - cur._saved > 15000) histPut(cur);
}

const PLAY_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M8.500 5.500v13l10-6.500z"/></svg>';
const TRASH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v6M14 11v6"/></svg>';
const HIST_ICON = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M3 12a9 9 0 1 0 2.6-6.4"/><path d="M3 4v4.5h4.5"/><path d="M12 7.5V12l3 2"/></svg>';
const CRYSTAL_ICON = '<svg viewBox="0 0 24 24" width="1em" height="1em" style="vertical-align:-.12em" fill="rgb(0,212,255)"><path d="M6 3h12l4 6-10 12L2 9z"/></svg>';
const RESULT_LOOK = {
  win: { text: 'WIN', color: 'rgb(118,255,51)', bg: 'rgba(118,255,51,.12)' },
  loss: { text: 'LOSS', color: 'rgb(255,102,102)', bg: 'rgba(255,102,102,.12)' },
  draw: { text: 'DRAW', color: 'rgba(255,255,255,.85)', bg: 'rgba(255,255,255,.08)' },
  left: { text: 'LEFT', color: 'rgba(255,255,255,.45)', bg: 'rgba(255,255,255,.04)' },
};
const resultLook = (e) => (e.result === 'dm' ? { text: `#${e.place || '?'}`, color: e.place === 1 ? 'rgb(255,204,0)' : '#fff', bg: 'rgba(255,255,255,.08)' }
  : RESULT_LOOK[e.result || 'left'] || RESULT_LOOK.left);
const fmtDur = (ms) => {
  const s = Math.max(0, Math.round((ms || 0) / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
};

/*
 * Main menu: "MATCH HISTORY" as an entry of its own after SETTINGS. A copy of the game's last entry
 * (its look and hover), with a history icon and the client's own click (a copy has none of React's).
 * The icon is whatever the game uses there: an svg (its drawing swapped), an img (its picture) or a
 * mask / background picture.
 */
function histReady() { return settings.matchHistory !== false && !!window.__tkNav && !!window.__tkNav.matchSnap; }
/*
 * And REPLAYS right under it (0.3.1, stage 6, his wish: "under the match history entry in the main menu ... as its own entry, with just a "play video" icon"):
 * the replay window with the manager's panel, no replay yet. Shown when battles are recorded or a replay is there (no dead entry for who never recorded).
 */
const REPLAY_ICON = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M7.500 5.200v13.600l11-6.800z" fill="currentColor"/></svg>'; // (the play triangle alone, its corners rounded by the stroke; his words 2026-12-10: "just that triangle itself, without the border")
const MENU_ITEMS = [
  { attr: 'data-tk-histitem', words: ['MATCH HISTORY', 'Match history'], icon: HIST_ICON, on: () => histReady(), click: () => openHistory() },
  { attr: 'data-tk-replayitem', words: ['REPLAYS', 'Replays'], icon: REPLAY_ICON, on: () => histReady() && (recMode() !== 'never' || hud._histReplays.size > 0), click: () => openReplays() },
];
function historyButton() { let after = null; for (const m of MENU_ITEMS) after = menuItem(m, after) || after; }
/** The manager's window (main.js tk:replay-shelf); a reason why not as a toast. */
async function openReplays() {
  const why = await ipcRenderer.invoke('tk:replay-shelf').catch(() => 'Couldn\'t open the replays');
  if (why) toast(why, 2200);
}
/** One of our main menu entries after `after` (else after the game's last one); -> it, or null (not shown). */
function menuItem(m, after) {
  const ul = document.querySelector(`.${MS}blockMainMenu ul`) || document.querySelector(`.${MS}blockMainMenu`);
  let item = document.querySelector(`[${m.attr}]`);
  if (!ul || !m.on()) { if (item) item.remove(); return null; }
  const items = [...ul.children].filter((x) => x.tagName === 'LI' && !MENU_ITEMS.some((o) => x.hasAttribute(o.attr)));
  const model = items[items.length - 1];
  if (!model) { if (item) item.remove(); return null; }
  const prev = after && after.parentElement === ul ? after : model;
  if (item && item.parentElement === ul && item.previousElementSibling === prev) return item;
  if (item) item.remove();
  item = model.cloneNode(true);
  item.setAttribute(m.attr, '');
  // The game can reuse this row while navigating. Its IDs and selected state belong to the original.
  for (const x of [item, ...item.querySelectorAll('[class],[id]')]) {
    x.removeAttribute('id');
    for (const c of [...x.classList]) if (/activeItem|-new$|\bnew\b/.test(c) && !/noNew/.test(c)) x.classList.remove(c);
  }
  // the text: the longest text node (the entry's name)
  const texts = [];
  const walk = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) if (walk.currentNode.nodeValue.trim()) texts.push(walk.currentNode);
  texts.sort((a, b) => b.nodeValue.trim().length - a.nodeValue.trim().length);
  if (texts[0]) {
    const upper = texts[0].nodeValue === texts[0].nodeValue.toUpperCase();
    texts[0].nodeValue = upper ? m.words[0] : m.words[1];
    texts.slice(1).forEach((t) => { t.nodeValue = ''; }); // (badges, counters)
  }
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) item.addEventListener(t, (e) => e.stopPropagation());
  item.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); m.click(); });
  prev.after(item);
  // the copied entry's badges (the game's yellow "new" dot, an img right of the text) out: only the icon
  // (left of the text) stays
  const textEl = texts[0] && texts[0].parentElement;
  if (textEl) {
    const tr = textEl.getBoundingClientRect();
    for (const x of [...item.querySelectorAll('*')]) {
      if (!x.isConnected || x.contains(textEl) || textEl.contains(x)) continue;
      const r = x.getBoundingClientRect();
      if (r.width && r.left >= tr.right - 1) x.remove();
    }
  }
  // the icon (once it's in the page: styles are only computed there). The game's: an empty div whose
  // class (PrimaryMenuItemComponentStyle-itemLiOption ...) paints a colour through a mask picture.
  const svg = item.querySelector('svg');
  const img = item.querySelector('img');
  if (svg) {
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.innerHTML = m.icon.replace(/^<svg[^>]*>|<\/svg>$/g, '').replace(/<(path|rect)/g, '<$1 fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"').replace(/fill="none"([^>]*) fill="currentColor"/, 'fill="currentColor"$1');
  } else if (img) {
    img.src = `data:image/svg+xml,${encodeURIComponent(m.icon.replace(/currentColor/g, '#fff'))}`;
    img.removeAttribute('srcset');
  } else {
    const pic = [...item.querySelectorAll('*')].find((x) => { const cs = getComputedStyle(x); return (cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none') || (cs.backgroundImage && cs.backgroundImage !== 'none'); });
    if (pic) {
      const cs = getComputedStyle(pic);
      // (no picture URL: the page doesn't show data: pictures as masks. The game's mask off, the icon
      // drawn inside in the colour the mask painted)
      const masked = (cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none');
      const color = masked ? cs.backgroundColor : 'rgb(191,213,255)';
      for (const p of ['mask-image', '-webkit-mask-image', 'background-image']) pic.style.setProperty(p, 'none', 'important');
      pic.style.setProperty('background-color', 'transparent', 'important');
      pic.style.setProperty('color', color, 'important');
      // (the game's hover: its ring round the box, cut away by its mask, and the colour it paints turns white:
      // no ring here, and our drawing takes the colour the game would paint now)
      pic.style.setProperty('box-shadow', 'none', 'important');
      if (masked) {
        pic.style.setProperty('transition', 'none', 'important');
        const tint = () => {
          pic.style.removeProperty('background-color');
          const c = getComputedStyle(pic).backgroundColor;
          pic.style.setProperty('background-color', 'transparent', 'important');
          if (c && c !== 'rgba(0, 0, 0, 0)') pic.style.setProperty('color', c, 'important');
        };
        for (const t of ['mouseover', 'mouseout']) item.addEventListener(t, () => requestAnimationFrame(tint));
      }
      pic.style.setProperty('display', 'flex', 'important');
      pic.style.setProperty('align-items', 'center', 'important');
      pic.style.setProperty('justify-content', 'center', 'important');
      // (the game's icons don't fill their box: this one at 70% of it, centred)
      pic.innerHTML = m.icon.replace('stroke-width="2.2"', 'stroke-width="3"').replace('width="100%" height="100%"', 'width="70%" height="70%"');
    }
  }
  return item;
}

/* The Match history window: a list of your battles, newest first; a click opens the scoreboard. */
const HIST_CSS = `
[data-tk-hist] { position: fixed; inset: 0; z-index: 2147481000; display: flex; align-items: center; justify-content: center;
  background: rgba(0,0,0,.6); font-family: RubikRegular, sans-serif; color: #fff; font-size: 14px; opacity: 0; transition: opacity .07s ease; }
[data-tk-hist].tkh-in { opacity: 1; }
[data-tk-hist][data-closing] { pointer-events: none; }
[data-tk-hist] * { box-sizing: border-box; }
.tkh-toast { position: fixed; left: 50%; bottom: 1.6vh; z-index: 3; display: flex; align-items: center; gap: 8px; padding: 9px 16px;
  border-radius: 8px; background: rgba(12,28,38,.96); border: 1px solid rgba(255,102,102,.35); box-shadow: 0 8px 24px rgba(0,0,0,.5);
  color: #fff; font-size: 13px; white-space: nowrap; pointer-events: none; opacity: 0; transform: translate(-50%, 8px);
  transition: opacity .15s ease, transform .15s ease; }
.tkh-toast.on { opacity: 1; transform: translate(-50%, 0); }
.tkh-toast svg { width: 15px; height: 15px; color: rgb(255,120,120); flex: none; }
.tkh-panel { position: relative; width: min(1040px, 94vw); max-height: 88vh; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  background: linear-gradient(180deg, #0d2230 0%, #07141c 100%); border: 1px solid rgba(255,255,255,.1); box-shadow: 0 20px 60px rgba(0,0,0,.65); }
.tkh-head { flex: none; display: flex; align-items: center; gap: 14px; padding: 16px 20px; border-bottom: 1px solid rgba(255,255,255,.08); }
.tkh-title { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 19px; letter-spacing: .05em; }
.tkh-title svg { width: 22px; height: 22px; color: rgb(191,213,255); }
.tkh-chips { flex: 1; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.tkh-chip { position: relative; padding: 4px 10px; border-radius: 99px; font-size: 12px; font-weight: 700; letter-spacing: .03em; background: rgba(255,255,255,.07);
  color: rgba(255,255,255,.75); border: 1px solid transparent; }
button.tkh-chip { font-family: inherit; cursor: pointer; transition: border-color .12s, background .12s; }
button.tkh-chip:hover, button.tkh-chip.on { border-color: rgba(255,255,255,.25); background: rgba(255,255,255,.11); }
.tkh-chip.cat { color: #fff; }
.tkh-chip .arr { margin-left: 6px; font-size: 9px; color: rgba(255,255,255,.5); }
/* (the category menu / win rate box float above the whole window: inside it, a short window cut them off) */
.tkh-pop { position: fixed; z-index: 2; min-width: 190px; max-height: calc(100vh - 16px); overflow-y: auto; padding: 6px; border-radius: 8px; background: #0f2633;
  border: 1px solid rgba(255,255,255,.14); box-shadow: 0 10px 30px rgba(0,0,0,.55); text-align: left; cursor: default; font-size: 12px; font-weight: 700; color: rgba(255,255,255,.75);
  scrollbar-width: thin; }
.tkh-opt { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border-radius: 5px; font-weight: 400; color: rgba(255,255,255,.85); cursor: pointer; white-space: nowrap; }
.tkh-opt:hover { background: rgba(255,255,255,.08); }
.tkh-opt.sel { color: #fff; font-weight: 700; }
.tkh-opt.sel::before { content: "✓"; color: rgb(118,255,51); margin-right: -2px; }
.tkh-opt .c { margin-left: auto; color: rgba(255,255,255,.45); font-weight: 400; }
.tkh-opt.sep { margin-top: 4px; border-top: 1px solid rgba(255,255,255,.08); border-radius: 0 0 5px 5px; }
.tkh-line { display: flex; gap: 18px; padding: 5px 10px; font-weight: 400; white-space: nowrap; }
.tkh-line b { margin-left: auto; }
.tkh-line.h { font-size: 10px; letter-spacing: .1em; color: rgba(255,255,255,.45); font-weight: 700; padding-bottom: 2px; }
.tkh-search { flex: 0 1 190px; min-width: 110px; display: flex; align-items: center; gap: 6px; box-sizing: border-box; height: 28px; padding: 0 9px; border-radius: 99px; border: 1px solid rgba(255,255,255,.14);
  background: rgba(0,0,0,.2); cursor: text; transition: border-color .12s; }
.tkh-search:focus-within { border-color: rgba(191,213,255,.6); }
.tkh-search svg { flex: none; width: 13px; height: 13px; color: rgba(255,255,255,.5); }
.tkh-search input { flex: 1; min-width: 0; padding: 0; border: 0; outline: 0; background: transparent; color: #fff; font: inherit; font-size: 12px; }
.tkh-filter { display:grid; place-items:center; width:30px; height:30px; border:0; border-radius:50%; background:transparent; color:#9fc3da; cursor:pointer }
.tkh-filter:hover,.tkh-filter.on { color:white; background:rgba(160,205,235,.15) }
.tkh-filter.active { color:#76ff33 }
.tkh-filter:disabled { opacity:.4; cursor:default; background:none }
.tkh-pop.filter { width:220px; box-sizing:border-box; border-radius:12px; background:#0c1f2c; border-color:rgba(160,205,235,.16) }
.tkh-pop.filter .tkh-line.h { color:#8fb2c6; padding:6px 10px 4px }
.tkh-switch { display:flex; align-items:center; gap:8px; width:100%; height:32px; padding:0 10px; border:0; border-radius:8px; background:none; color:#dcebf4; font:inherit; font-size:13px; cursor:pointer }
.tkh-switch:hover { background:rgba(160,205,235,.12) }
.tkh-switch span { margin-left:auto; font-size:11px; color:#8fb2c6 }
.tkh-switch i { width:22px; height:12px; border-radius:6px; background:rgba(160,205,235,.22); position:relative }
.tkh-switch i::after { content:''; position:absolute; left:2px; top:2px; width:8px; height:8px; border-radius:50%; background:white }
.tkh-switch[aria-checked=true] i { background:#4fce2c }
.tkh-switch[aria-checked=true] i::after { transform:translateX(10px) }
.tkh-close { border: 0; background: transparent; color: rgba(255,255,255,.6); font-size: 20px; line-height: 1; cursor: pointer; padding: 2px 4px; border-radius: 4px; }
.tkh-close:hover { color: #fff; background: rgba(255,255,255,.08); }
.tkh-trash { display: flex; align-items: center; border: 0; background: transparent; color: rgb(255,102,102); cursor: pointer; padding: 4px 6px; border-radius: 4px; }
.tkh-trash svg { width: 18px; height: 18px; }
.tkh-trash:hover, .tkh-trash.on { background: rgba(255,102,102,.14); color: rgb(255,140,140); }
.tkh-confirm { padding: 4px 10px 8px; font-weight: 400; color: rgba(255,255,255,.85); white-space: normal; max-width: 260px; line-height: 1.4; }
.tkh-btns { display: flex; justify-content: flex-end; gap: 6px; padding: 2px 6px 4px; }
.tkh-btn { border: 0; border-radius: 5px; padding: 6px 12px; font: inherit; font-weight: 700; cursor: pointer; }
.tkh-btn.del { background: rgb(220,60,60); color: #fff; }
.tkh-btn.del:hover { background: rgb(240,80,80); }
.tkh-btn.cancel { background: rgba(255,255,255,.08); color: rgba(255,255,255,.85); }
.tkh-btn.cancel:hover { background: rgba(255,255,255,.14); }
.tkh-list { flex: 1; overflow-y: auto; padding: 12px 16px 18px; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.2) transparent; }
.tkh-views { display:flex; align-items:center; gap:5px; background:#020b1466; border-radius:9px; padding:3px; margin-right:auto }
.tkh-views button,.tkh-report .switches button { background:transparent; color:#aac4d7; padding:7px 12px; font-weight:600; font-family:inherit; font-size:13px; border:none; border-radius:7px; cursor:pointer }
.tkh-views button:hover,.tkh-report .switches button:hover { color:white }
.tkh-views [aria-pressed=true],.tkh-report .switches [aria-pressed=true] { background:#275373; color:white }
.tkh-filters { display:flex; gap:12px; align-items:center; flex-wrap:wrap; padding:10px 20px 0 }
.tkh-panel.stats .tkh-search,.tkh-panel.stats .tkh-filter,.tkh-panel.stats .tkh-trash,.tkh-panel.stats .tkh-chips > :not(.cat) { display:none }
.tkh-report { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(340px,100%),1fr)); gap:14px; color:#d5e8f4; font-size:13px }
.tkh-report section { border-radius:12px; background:#0b1c2b85; padding:14px; min-width:0 }
.tkh-report section:first-child { grid-column:1/-1; background:linear-gradient(105deg,#163d49,#102437) }
.tkh-report h3 { margin:0 0 10px; font-size:15px; color:#fff }
.tkh-report article { display:flex; gap:9px; align-items:center; min-height:32px; border-top:1px solid #ffffff0f; padding:9px 0 }
.tkh-report article span { flex:1; overflow-wrap:anywhere }
.tkh-report article b { color:#baf19d; text-align:right }
.tkh-report small { display:block; font-size:12px; color:#9fbdd1; margin:4px 0 }
.tkh-report .wide { grid-column:1/-1 }
.tkh-report .switches { display:flex; flex-wrap:wrap; gap:4px; margin:4px 0 12px }
.tkh-report .metrics { display:grid; grid-template-columns:repeat(auto-fit,minmax(104px,1fr)); gap:12px }
.tkh-report .metrics strong { display:block; font-size:24px; font-weight:600; color:white }
.tkh-report .graphArea { display:grid; grid-template-columns:auto minmax(0,1fr); gap:10px; margin:20px 2px 0; font-variant-numeric:tabular-nums }
.tkh-report .yTicks,.tkh-report .xTicks { display:flex; justify-content:space-between; color:#98b7cb; font-size:11px }
.tkh-report .yTicks { flex-direction:column-reverse; text-align:right; line-height:0 }
.tkh-report .xTicks { grid-column:2; gap:0 }
.tkh-report .xTicks span:only-child { margin:auto }
.tkh-report .graphArea span { color:inherit }
.tkh-report .trend { display:flex; height:132px; position:relative; touch-action:pan-y; user-select:none; background:repeating-linear-gradient(to top,#9fd4f025 0 1px,transparent 1px 25%); box-shadow:inset 0 1px #9fd4f025,inset 0 -1px #688194 }
.tkh-report .trend svg { position:absolute; inset:0; width:100%; height:100%; overflow:visible; stroke:#57bce8; stroke-width:2; fill:none }
.tkh-report .trend button { flex:1; position:relative; min-width:0; padding:0; border:0; background:none; cursor:crosshair }
.tkh-report .trend button::after { content:''; position:absolute; top:var(--y); left:50%; translate:-50% -50%; width:6px; height:6px; background:#85d8fb; border-radius:50% }
.tkh-report .trend button.missing::after { background:#738492; border-radius:1px }
.tkh-report .trend button.selected { background:#57bce82b }
.tkh-report .trend button.hot { background:#9fd4f01c }
.tkh-report .trend button.hot::after { box-shadow:0 0 0 4px #57bce840; background:white }
.tkh-report .graphReadout { display:grid; align-items:center; min-height:42px; padding:0 10px; text-align:center; border-radius:8px; background:#061623; color:#fff; font-variant-numeric:tabular-nums }
.tkh-report .graphReadout [hidden] { display:none }
.tkh-report .graphReadout small { margin:0 }
.tkh-report .graphTip b { color:#b8ebff }
.tkh-report .graphSummary { display:flex; align-items:center; gap:6px; min-height:36px; margin-top:5px }
.tkh-report .graphSummary small { flex:1; margin:0 }
.tkh-report .clearRange { background:#275373; color:#fff; cursor:pointer; padding:4px 8px; border:0; border-radius:6px; font:inherit }
.tkh-report .metrics strong { overflow-wrap:anywhere; font-variant-numeric:tabular-nums }
.tkh-report .interval { float:right; color:#cee7f6; background:#142b3c; border:1px solid #ffffff24; border-radius:6px; padding:4px; font:inherit; font-size:12px }
.tkh-report .outcomes { display:flex; height:8px; overflow:hidden; border-radius:6px; margin-top:14px }
.tkh-report .legend { display:flex; gap:16px; flex-wrap:wrap; margin-top:7px; font-size:12px }
.tkh-empty { padding: 60px 20px; text-align: center; color: rgba(255,255,255,.5); }
/* (the rows out of sight aren't laid out or painted: up to 300 of them; as high as one that was: histFit) */
.tkh-item { display: flex; align-items: flex-start; gap: 8px; margin-top: 8px; content-visibility: auto; contain-intrinsic-height: auto var(--tkh-h, 61px); }
.tkh-item:first-child { margin-top: 0; }
.tkh-card { position: relative; flex: 1; min-width: 0; border-radius: 8px; overflow: hidden; background: rgba(255,255,255,.035);
  border: 1px solid rgba(255,255,255,.06); transition: background .12s, border-color .12s; }
.tkh-card::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: var(--tkh-c); }
.tkh-card:hover { background: rgba(255,255,255,.055); border-color: rgba(255,255,255,.14); }
.tkh-row { display: grid; grid-template-columns: 62px minmax(0,1fr) 150px repeat(5, 74px) 16px; align-items: center; gap: 10px;
  padding: 12px 14px 12px 18px; cursor: pointer; }
.tkh-res { font-weight: 700; font-size: 15px; letter-spacing: .06em; color: var(--tkh-c); }
/* (a battle with a replay: its result is the replay's button, a small ▶ under the word; hovered, a green "▶ REPLAY" over it. His choice 2026-12-10, instead of a green
   button beside the bin and an empty place in rows without one) */
button.tkh-res { position: relative; display: flex; flex-direction: column; align-items: flex-start; gap: 3px; margin: 0; padding: 0; border: 0; background: none;
  font-family: inherit; text-align: left; cursor: pointer; }
button.tkh-res .w { color: var(--tkh-c); } /* (the game's "body span { color: white }" otherwise) */
button.tkh-res .pl { display: flex; color: rgb(140,255,85); } button.tkh-res .pl svg { width: 15px; height: 15px; margin-left: -2px; }
button.tkh-res .hv { position: absolute; inset: -9px -2px -9px -8px; display: flex; align-items: center; justify-content: center; gap: 4px; border-radius: 7px;
  border: 1px solid rgba(118,255,51,.6); background: rgb(38,72,24); color: #fff; font-size: 11px; letter-spacing: .04em; white-space: nowrap; opacity: 0; transition: opacity .12s; }
button.tkh-res .hv svg { width: 11px; height: 11px; flex: none; }
button.tkh-res:hover .hv, button.tkh-res:focus-visible .hv { opacity: 1; }
button.tkh-res:disabled { opacity: .5; cursor: default; } button.tkh-res:disabled .hv { opacity: 0; }
.tkh-map { font-weight: 700; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tkh-map span { color: rgba(255,255,255,.55); font-weight: 400; }
.tkh-sub { margin-top: 2px; font-size: 12px; color: rgba(255,255,255,.5); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tkh-score { display: grid; grid-template-columns: 1fr auto 1fr; align-items: end; text-align: center; }
.tkh-score .t { font-size: 10px; letter-spacing: .1em; color: rgba(255,255,255,.45); font-weight: 700; }
.tkh-score .n { font-size: 22px; font-weight: 700; line-height: 1.1; color: rgba(255,255,255,.55); }
.tkh-score .mine .t { color: rgb(191,213,255); }
.tkh-score .mine .n { color: #fff; }
.tkh-score .sep { font-size: 20px; color: rgba(255,255,255,.35); padding: 0 6px; line-height: 1.1; }
.tkh-score .dm { grid-column: 1 / -1; }
.tkh-stat { text-align: right; }
.tkh-stat .l { font-size: 10px; letter-spacing: .1em; color: rgba(255,255,255,.4); font-weight: 700; }
.tkh-stat .v { font-size: 15px; font-weight: 700; white-space: nowrap; }
.tkh-stat .v small { font-size: 12px; color: rgba(255,255,255,.45); font-weight: 400; }
.tkh-chev { color: rgba(255,255,255,.35); transition: transform .15s; font-size: 12px; }
.tkh-card.open .tkh-chev { transform: rotate(90deg); }
.tkh-board { display: flex; gap: 14px; padding: 4px 16px 16px 18px; flex-wrap: wrap; }
.tkh-team { flex: 1 1 360px; min-width: 0; border-radius: 6px; background: rgba(0,0,0,.18); overflow: hidden; }
.tkh-team-h { display: flex; align-items: center; gap: 8px; padding: 8px 12px; background: rgba(255,255,255,.05); font-weight: 700; letter-spacing: .06em; }
.tkh-team-h .sc { margin-left: auto; font-size: 18px; }
.tkh-tag { padding: 1px 7px; border-radius: 99px; font-size: 10px; letter-spacing: .08em; background: rgba(191,213,255,.15); color: rgb(191,213,255); }
.tkh-tr { display: grid; gap: 8px; padding: 5px 12px; align-items: center; font-size: 13px; }
.tkh-tr.h { font-size: 10px; letter-spacing: .1em; color: rgba(255,255,255,.4); font-weight: 700; padding-top: 7px; padding-bottom: 4px; }
.tkh-tr:not(.h):nth-child(odd) { background: rgba(255,255,255,.02); }
.tkh-tr.me { background: rgba(255,204,0,.13) !important; }
/* (your own name in a muted yellow, the clan tag a little dimmer) */
.tkh-tr.me .nm { color: rgb(240,205,100); }
.tkh-tr.me .nm i { color: rgba(240,205,100,.65); }
.tkh-tr.gone { color: rgba(255,255,255,.38); }
.tkh-tr .r { text-align: right; }
.tkh-tr .b { font-weight: 700; }
.tkh-tr .nm { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tkh-tr .nm i { font-style: normal; color: rgba(255,255,255,.5); }
.tkh-tr .pn { cursor: pointer; color: inherit; } /* (the game's "body span { color: white }" otherwise: friends' names stayed white) */
.tkh-tr.fr .nm { color: rgb(255,221,44); }
.tkh-tr.fr .nm i { color: rgba(255,221,44,.6); }
.tkh-tr .pn:hover { text-decoration: underline; }
.tkh-note { flex-basis: 100%; font-size: 12px; color: rgba(255,255,255,.45); }
/* (to the right of a battle: the bin; its replay is on its result, button.tkh-res) */
.tkh-side { flex: none; display: flex; gap: 6px; }
.tkh-del { flex: none; width: 34px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
  box-sizing: border-box; padding: 0; border-radius: 7px; border: 1px solid rgba(255,102,102,.35); background: rgba(220,60,60,.22);
  color: rgb(255,120,120); cursor: pointer; transition: background .12s, color .12s, border-color .12s; font: 9px RubikRegular, sans-serif; }
.tkh-del svg { width: 16px; height: 16px; }
.tkh-del:hover { background: rgba(220,60,60,.42); border-color: rgba(255,102,102,.6); color: rgb(255,170,170); }
.tkh-del.armed { background: rgb(220,60,60); border-color: rgb(220,60,60); color: #fff; }
.tkh-mine { flex-basis: 100%; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 10px 2.2em; padding: 10px 16px;
  border-radius: 8px; background: rgba(3,14,22,.45); border: 1px solid rgba(191,213,255,.08); font-family: BaseFontMedium, FallbackFontMedium, RubikRegular, sans-serif;
  font-size: 14px; white-space: nowrap; }
.tkh-lefttog { flex-basis: 100%; display: flex; align-items: center; justify-content: flex-end; gap: 7px; margin-bottom: -4px; font-size: 12px;
  color: rgba(255,255,255,.55); cursor: pointer; user-select: none; }
.tkh-lefttog:hover { color: #fff; }
.tkh-lefttog .bx { width: 12px; height: 12px; border-radius: 3px; border: 1px solid rgba(255,255,255,.4); box-sizing: border-box; }
.tkh-lefttog.on .bx { background: rgb(118,255,51); border-color: rgb(118,255,51); box-shadow: inset 0 0 0 2px rgba(10,20,28,.9); }
/* the teams as in the old Tanki Online: ALFA (left) red, BRAVO (right) blue */
.tkh-team.tkh-red { background: linear-gradient(180deg, rgba(150,38,24,.5) 0%, rgba(110,24,14,.42) 100%); border: 1px solid rgba(255,120,100,.22); }
.tkh-team.tkh-red .tkh-team-h { background: rgba(185,48,30,.55); }
.tkh-team.tkh-blue { background: linear-gradient(180deg, rgba(34,86,160,.5) 0%, rgba(20,58,120,.42) 100%); border: 1px solid rgba(110,170,255,.22); }
.tkh-team.tkh-blue .tkh-team-h { background: rgba(40,100,185,.55); }
.tkh-team.tkh-red .tkh-tr:not(.h):nth-child(odd), .tkh-team.tkh-blue .tkh-tr:not(.h):nth-child(odd) { background: rgba(255,255,255,.035); }
.tkh-team.tkh-red .tkh-tr.h, .tkh-team.tkh-blue .tkh-tr.h { color: rgba(255,255,255,.55); }
.tkh-team .tkh-tag { background: rgba(255,255,255,.16); color: #fff; }
.tkh-score .tkh-sa .t { color: rgb(255,125,105); }
.tkh-score .tkh-sb .t { color: rgb(120,175,255); }
/* the window adapts to its width (the game window can be small): its own width decides, not the screen's */
.tkh-panel { container-type: inline-size; container-name: tkh; }
.tkh-stats { display: contents; }
@container tkh (max-width: 900px) {
  .tkh-row { grid-template-columns: 54px minmax(0,1fr) 128px repeat(5, 62px) 14px; gap: 8px; }
  .tkh-stat .v { font-size: 14px; }
}
@container tkh (max-width: 760px) {
  /* the chips and the search on a line of their own under the title */
  .tkh-head { flex-wrap: wrap; row-gap: 10px; }
  .tkh-title { flex: 1; }
  .tkh-chips { flex: 1 1 auto; }
  .tkh-views { order: 3; }
  .tkh-search { order: 4; }
  /* each battle on two lines: result, map and score; under them the five numbers */
  .tkh-row { grid-template-columns: 54px minmax(0,1fr) auto 14px; row-gap: 8px; }
  .tkh-stats { display: flex; grid-column: 2 / 4; grid-row: 2; justify-content: space-between; gap: 10px; }
  .tkh-stat { text-align: left; }
  .tkh-chev { grid-column: 4; grid-row: 1; }
}
@container tkh (max-width: 480px) {
  .tkh-row { grid-template-columns: 44px minmax(0,1fr) auto 12px; padding: 10px 10px 10px 14px; }
  .tkh-res { font-size: 13px; }
  button.tkh-res .hv { font-size: 0; gap: 0; } button.tkh-res .hv svg { width: 14px; height: 14px; } /* (narrow: the ▶ alone) */
  .tkh-stats { grid-column: 1 / 4; }
  .tkh-board { padding: 4px 8px 12px 10px; }
}
`;
/**
 * A rank's picture (1 Recruit .. 31 Legend; the game's normal small ones, patch rankPics), or null. The Legend
 * levels go on counting from 31 (Legend 66 = 96): all with the Legend picture, as in the game.
 */
function rankPicUrl(rank) {
  const list = window.__tkRankPics;
  const n = Math.min(31, Math.round(+rank));
  if (!Array.isArray(list) || !(n >= 1 && n <= 31) || !list[n - 1]) return null;
  return `https://s.eu.tankionline.com/${list[n - 1]}`;
}
const histEsc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TEAM_NAME = { TEAM_A: 'ALFA', TEAM_B: 'BRAVO' };
function openHistory() {
  if (hud._histOpen) return;
  hud._histOpen = true;
  hud._histStats = false;
  // (one still fading out goes at once: the lookups below would find it first)
  document.querySelectorAll('[data-tk-hist]').forEach((x) => x.remove());
  hud._histExpanded = new Set();
  hud._histPop = null;
  hud._histFind = null;
  if (!document.getElementById('tk-hist-css')) {
    const st = document.createElement('style');
    st.id = 'tk-hist-css';
    st.textContent = HIST_CSS;
    document.head.append(st);
  }
  const back = document.createElement('div');
  back.setAttribute('data-tk-hist', '');
  back.innerHTML = `<div class="tkh-panel"><div class="tkh-head"><div class="tkh-title">${HIST_ICON}<span>MATCH HISTORY</span></div>`
    + '<div class="tkh-views"><button type="button" aria-pressed="true">Matches</button><button type="button" data-tk-stats aria-pressed="false">Statistics</button></div>'
    + `<label class="tkh-search">${LINK_ICON}<input type="text" data-tk-input spellcheck="false" placeholder="Battle link"></label>`
    + '<button type="button" class="tkh-close">✕</button></div><div class="tkh-filters"><div class="tkh-chips" data-tk-histsum></div>'
    + '<button type="button" class="tkh-filter" data-tk-pop="filter" aria-label="Filter battles" aria-expanded="false">'
    + '<svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M2.5 3.5h11l-4.3 5v4.3L6.8 14V8.5z"/></svg></button>'
    + `<button type="button" class="tkh-trash" data-tk-pop="clear">${TRASH_ICON}</button>`
    + '</div><div class="tkh-list" data-tk-histlist></div></div>';
  const views = back.querySelectorAll('.tkh-views button');
  views.forEach((button, i) => button.addEventListener('click', () => {
    if (hud._histStats === !!i) return;
    const list = back.querySelector('[data-tk-histlist]');
    if (i) hud._histScroll = list.scrollTop;
    hud._histStats = !!i; hud._histPop = null;
    back.querySelector('.tkh-panel').classList.toggle('stats', !!i);
    views.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
    renderHistory();
    list.scrollTop = i ? 0 : hud._histScroll || 0;
  }));
  back.querySelector('.tkh-filter').addEventListener('click', () => {
    hud._histPop = hud._histPop === 'filter' ? null : 'filter'; histPopRender();
  });
  // (search by battle link, 0.3.1, his wish: while typing the window stays where it is, the list from its top)
  const find = back.querySelector('.tkh-search input');
  const search = () => {
    const q = histQuery(find.value);
    if (q === hud._histFind) return;
    hud._histFind = q; hud._histPop = null;
    histKeepPlace(renderHistory);
    back.querySelector('[data-tk-histlist]').scrollTop = 0;
  };
  find.addEventListener('input', search);
  find._onEscape = () => {
    if (document.querySelector('[data-tk-linkmenu]')) { document.body.dispatchEvent(new MouseEvent('mousedown')); return; } // (its Paste menu first)
    if (hud._histPop === 'filter') { hud._histPop = null; histPopRender(); back.querySelector('.tkh-filter').focus(); return; }
    if (!hud._histStats && find.value) { find.value = ''; search(); } else closeHistory();
  };
  find._onEnter = search;
  find.parentElement.addEventListener('contextmenu', (e) => { e.preventDefault(); linkMenu(e.clientX, e.clientY, find, search); });
  back.querySelector('.tkh-close').addEventListener('click', closeHistory);
  back.querySelector('.tkh-trash').addEventListener('click', (e) => {
    // (Shift + click: the shown battles deleted at once, no question)
    if (e.shiftKey && (hud._histDelKeys || []).length) { histDelete(); return; }
    hud._histPop = hud._histPop === 'clear' ? null : 'clear'; histPopRender();
  });
  // (the game below gets nothing: no clicks, wheel or keys while it's open; Esc closes)
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel', 'contextmenu']) back.addEventListener(t, (e) => e.stopPropagation());
  back.addEventListener('wheel', () => invMenuClose(), { passive: true }); // (a name's menu stays where it opened: closed when the list scrolls)
  back.addEventListener('mousedown', (e) => {
    if (e.target === back) { closeHistory(); return; }
    // (a click outside the category menu / win rate box closes it)
    if (hud._histPop && !e.target.closest('[data-tk-pop], .tkh-pop')) { hud._histPop = null; histPopRender(); }
  });
  // (the window is centred: a size change moves the chips, so an open box closes; and it scales along)
  hud._histResize = () => { histUnpin(); histScale(); if (hud._histPop) { hud._histPop = null; histPopRender(); } };
  window.addEventListener('resize', hud._histResize);
  hud._histKeys = (e) => {
    if (!hud._histOpen) return;
    e.stopPropagation();
    if (e.key === 'Escape' && e.type === 'keydown' && document.querySelector('[data-tk-invmenu]')) { e.preventDefault(); invMenuClose(); return; } // (a name's menu first)
    if (e.key === 'Escape' && e.type === 'keydown') { e.preventDefault(); find._onEscape(); } // (the search is emptied first)
  };
  for (const t of ['keydown', 'keyup', 'keypress']) window.addEventListener(t, hud._histKeys, true);
  document.body.append(back);
  histScale();
  // (a quick fade in: 0.07 s, HIST_CSS)
  void back.offsetWidth;
  back.classList.add('tkh-in');
  // (the newest from the file)
  // (and which of them have a replay: their ▶ Replay button)
  Promise.all([ipcRenderer.invoke('tk:history-get'), ipcRenderer.invoke('tk:replay-keys', true).catch(() => []), ipcRenderer.invoke('tk:replay-favs').catch(() => [])]).then(([l, keys, favs]) => {
    // (drawn again only when something is new: usually it all shows already)
    const sign = () => JSON.stringify([hud._hist, [...hud._histReplays].sort(), [...hud._histFavs].sort()]), was = sign();
    hud._histReplays = new Set(keys);
    hud._histFavs = new Set(Array.isArray(favs) ? favs : []);
    if (Array.isArray(l)) hud._hist = l;
    if (hud._histOpen && sign() !== was) renderHistory();
  }).catch(() => {});
  renderHistory();
}
function closeHistory() {
  hud._histOpen = false;
  invMenuClose();
  // (a quick fade out, then gone; it takes no clicks meanwhile)
  document.querySelectorAll('[data-tk-hist]').forEach((e) => {
    if (e.hasAttribute('data-closing')) return;
    e.setAttribute('data-closing', '');
    e.classList.remove('tkh-in');
    setTimeout(() => e.remove(), 90);
  });
  if (hud._histKeys) for (const t of ['keydown', 'keyup', 'keypress']) window.removeEventListener(t, hud._histKeys, true);
  if (hud._histResize) window.removeEventListener('resize', hud._histResize);
}
/**
 * The window shrinks with the game window, as the game's own interface does: full size from 1600 x 900
 * up (as at 1920 x 1080), smaller windows proportionally, down to 45 %. Scaled as a whole (transform), its
 * layout keeps the full-size width, so it stays on one line; only a very narrow, tall window still gets
 * the two-line rows (the container queries in HIST_CSS).
 */
function histScale() {
  const panel = document.querySelector('[data-tk-hist] .tkh-panel');
  if (!panel) return;
  const s = Math.min(1, Math.max(0.45, Math.min(innerWidth / 1600, innerHeight / 900)));
  hud._histS = s;
  const want = { transform: s < 1 ? `scale(${s.toFixed(3)})` : '', width: `${Math.round(Math.min(1040, (innerWidth * 0.94) / s))}px`,
    maxHeight: `${Math.round((innerHeight * 0.88) / s)}px` };
  for (const k in want) if (panel.style[k] !== want[k]) panel.style[k] = want[k];
}
/**
 * The open chip's box (category menu or win rate numbers), in a layer of its own above the whole window,
 * under its chip. Opening / closing only switches the chips' "on" look: redrawing them made a hovered
 * chip lose its hover look for a moment (a blink on closing).
 */
function histPopRender() {
  const back = document.querySelector('[data-tk-hist]');
  if (!back) return;
  back.querySelectorAll('.tkh-pop').forEach((x) => x.remove());
  const pop = hud._histPop;
  back.querySelector('.tkh-filter').setAttribute('aria-expanded', String(pop === 'filter'));
  back.querySelectorAll('[data-tk-pop]').forEach((b) => b.classList.toggle('on', b.getAttribute('data-tk-pop') === pop));
  const chip = pop && back.querySelector(`[data-tk-pop="${pop}"]`);
  const html = pop && hud._histPopHtml && hud._histPopHtml[pop];
  if (!chip || !html) return;
  const box = document.createElement('div');
  box.className = pop === 'filter' ? 'tkh-pop filter' : 'tkh-pop';
  box.innerHTML = html;
  back.append(box);
  // (as small as the window: scaled from its top left corner, under the chip)
  const s = hud._histS || 1;
  if (s < 1) { box.style.transformOrigin = 'top left'; box.style.transform = `scale(${s.toFixed(3)})`; }
  const cr = chip.getBoundingClientRect(), w = box.offsetWidth * s;
  const left = pop === 'filter' ? cr.right - w : cr.left;
  box.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, left)))}px`;
  box.style.top = `${Math.round(cr.bottom + 6 * s)}px`;
  box.querySelectorAll('[data-show]').forEach((button) => button.addEventListener('click', () => {
    const key = button.dataset.show;
    settings[key] = settings[key] === false;
    save();
    histKeepPlace(renderHistory);
    back.querySelector(`[data-show="${key}"]`)?.focus({ preventScroll: true });
  }));
  box.querySelectorAll('[data-cat]').forEach((o) => o.addEventListener('click', () => {
    // (a category chosen: the search is over)
    const find = back.querySelector('.tkh-search input');
    if (find) find.value = '';
    hud._histFind = null;
    hud._histCat = o.getAttribute('data-cat') || null; hud._histPop = null; renderHistory();
  }));
  const del = box.querySelector('[data-act="del"]');
  if (del) del.addEventListener('click', histDelete);
  const cancel = box.querySelector('[data-act="cancel"]');
  if (cancel) cancel.addEventListener('click', () => { hud._histPop = null; histPopRender(); });
}
/** The bin's Delete: the shown category's battles out of the history (the file in main.js), then drawn again. */
async function histDelete() {
  const keys = (hud._histDelKeys || []).slice();
  hud._histPop = null;
  if (!keys.length) { histPopRender(); return; }
  const drop = new Set(keys);
  await ipcRenderer.invoke('tk:history-delete', keys).catch(() => null);
  hud._hist = (hud._hist || []).filter((e) => !drop.has(e.key));
  for (const k of keys) { hud._histReplays.delete(k); hud._histFavs.delete(k); }
  // (a battle still going on comes back with its next save: it isn't over yet)
  hud._histExpanded = new Set();
  histKeepPlace(renderHistory);
  histToast(keys.length === 1 ? 'Battle deleted' : `${keys.length} battles deleted`);
}
/**
 * Drawn again after a deletion without anything moving under the mouse: the window (centred, so a shorter list moved its
 * top down) keeps its top where it was, the list its scroll position. The next battle takes the deleted one's place,
 * its bin under the pointer: mass deleting is click, click, click. Until the window is closed or the game window resized.
 */
function histKeepPlace(render) {
  const back = document.querySelector('[data-tk-hist]:not([data-closing])');
  const panel = back && back.querySelector('.tkh-panel');
  const list = back && back.querySelector('[data-tk-histlist]');
  if (!panel || !list) { render(); return; }
  const top = panel.getBoundingClientRect().top, st = list.scrollTop;
  render();
  list.scrollTop = st;
  back.style.alignItems = 'flex-start';
  // (the window may be scaled around its centre: measured, the margin moves it 1:1)
  const m = parseFloat(panel.style.marginTop) || 0;
  // Enabling a filter can take an empty list to a full window. Keep its bottom on screen.
  const rect = panel.getBoundingClientRect();
  const nextTop = Math.min(top, innerHeight - rect.height - 8);
  panel.style.marginTop = `${m + (nextTop - rect.top)}px`;
  if (nextTop !== top && hud._histPop) histPopRender();
}
/** Back to the centred window (game window resized). */
function histUnpin() {
  const back = document.querySelector('[data-tk-hist]:not([data-closing])');
  const panel = back && back.querySelector('.tkh-panel');
  if (back) back.style.alignItems = '';
  if (panel) panel.style.marginTop = '';
}
/**
 * A short message under the history window (deletions): fades in, ~2 s, fades out. At the screen's bottom, outside the
 * window (inside it, it moved up with the window as the list got shorter); in the window's backdrop, so it goes with it.
 */
function histToast(text, icon = TRASH_ICON) {
  const back = document.querySelector('[data-tk-hist]:not([data-closing])');
  if (!back) return;
  let t = back.querySelector(':scope > .tkh-toast');
  if (!t) { t = document.createElement('div'); t.className = 'tkh-toast'; back.append(t); }
  t.innerHTML = `${icon}<span></span>`;
  t.lastChild.textContent = text;
  clearTimeout(t._hide);
  void t.offsetWidth;
  t.classList.add('on');
  t._hide = setTimeout(() => t.classList.remove('on'), 2000);
}
/** The account logged in in this window (its id in hex, as the history stores it), or null. */
function myAccKey() {
  if (hud._accMe && hud._accMe.key) return hud._accMe.key;
  try {
    const nav = window.__tkNav, store = lobbyStore();
    const me = nav && nav.me && store ? nav.me(store) : null;
    return me ? longHex(me.id) || String(me.id) : null;
  } catch (e) { return null; }
}
/** A battle's category for the filter: Matchmaking, else its type (Pro battles, Railgun Master ...). */
const histCat = (e) => (e.mm ? 'Matchmaking' : e.formatName && e.formatId !== 'NO_FORMAT' ? String(e.formatName) : 'Other');
/** What the search field asks for: null = nothing, '' = no battle link, else the battle's id or a part of it ("…#/battle=2aaaaabafedcff8b", "#/battle=…" or the id alone). */
function histQuery(text) {
  const s = String(text || '').trim();
  const m = /battle=([0-9a-f]*)$/i.exec(s) || /battle=([0-9a-f]+)/i.exec(s) || /^([0-9a-f]+)$/i.exec(s);
  return !s || (m && !m[1]) ? null : m ? m[1].toLowerCase().replace(/^0+(?=.)/, '') : '';
}
const histFound = (e, q) => q !== '' && String(e.id || String(e.key).split('-')[0]).includes(q);
const histFilters = [
  ['histShowLeft', 'Battles you left', (e) => e.result === 'left'],
  ['histShowZero', 'Score 0', (e) => {
    const score = e.players?.find?.((p) => p?.me)?.score;
    return score === 0 || score === '0';
  }],
];
function renderHistory() {
  const list = document.querySelector('[data-tk-histlist]');
  if (!list) return;
  // (only this window's account's battles; older ones without an account show everywhere)
  const mine = myAccKey();
  const every = hud._hist.filter((e) => !e.acc || !mine || e.acc === mine).map((e) => (e.result ? e : { ...e, result: 'left' }));
  // the categories there are (Matchmaking first, then by number of battles), and the chosen one
  const cats = new Map();
  for (const e of every) cats.set(histCat(e), (cats.get(histCat(e)) || 0) + 1);
  const catList = [...cats.keys()].sort((a, b) => (b === 'Matchmaking') - (a === 'Matchmaking') || (a === 'Other') - (b === 'Other') || cats.get(b) - cats.get(a));
  if (hud._histCat && !cats.has(hud._histCat)) hud._histCat = null;
  // (a battle looked for by its link: in all of them, whatever category is chosen, left ones too; the numbers and the bin are about the ones found)
  // Keep the Matches search when changing views, but never filter Statistics by a hidden link.
  const q = hud._histStats ? null : hud._histFind ?? null;
  const all = q != null ? every.filter((e) => histFound(e, q)) : hud._histCat ? every.filter((e) => histCat(e) === hud._histCat) : every;
  const hidden = q != null || hud._histStats ? [] : histFilters.filter(([key]) => settings[key] === false);
  const shown = hidden.length ? all.filter((e) => !hidden.some(([, , match]) => match(e))) : all;
  const sum = document.querySelector('[data-tk-histsum]');
  if (sum) {
    const filter = document.querySelector('.tkh-filter');
    filter.disabled = q != null;
    filter.classList.toggle('active', !!hidden.length);
    const n = (r) => shown.filter((e) => e.result === r).length;
    const played = n('win') + n('loss') + n('draw');
    // (the chips; their boxes are drawn by histPopRender, above the window)
    const catName = q != null ? 'Found' : hud._histCat || 'All battles';
    let h = `<button type="button" class="tkh-chip cat" data-tk-pop="cat">${histEsc(catName)}<span class="arr">▼</span></button>`;
    h += `<span class="tkh-chip">${shown.length} battle${shown.length === 1 ? '' : 's'}</span>`;
    // the win rate (won of won + lost + draws; DM has no win); a click shows the numbers
    h += `<button type="button" class="tkh-chip" data-tk-pop="rate" style="color:rgb(191,213,255)">${played ? `${Math.round((100 * n('win')) / played)}%` : '–'} win rate</button>`;
    const line = (l, v, c) => `<div class="tkh-line"${c ? ` style="color:${c}"` : ''}>${l}<b>${v}</b></div>`;
    // Keep hidden battles out of both bulk delete and Shift+click.
    // (only once this window's account is known: before that the list holds every account's battles, and the bin
    // would have deleted the other window's too)
    hud._histDelKeys = mine ? shown.map((e) => e.key) : [];
    const nDel = hud._histDelKeys.length;
    hud._histPopHtml = {
      filter: '<div class="tkh-line h">SHOW</div>' + histFilters.map(([key, label, match]) =>
        `<button type="button" class="tkh-switch" role="switch" aria-checked="${settings[key] !== false}" data-show="${key}"><i></i>${label}<span aria-hidden="true">${all.filter(match).length}</span></button>`).join(''),
      clear: !mine ? '<div class="tkh-confirm">Your account isn’t known yet: try again in a moment.</div>' : nDel
        ? `<div class="tkh-line h">${histEsc(catName).toUpperCase()}</div><div class="tkh-confirm">Delete ${nDel === 1 ? 'this battle' : `these ${nDel} battles`}${hud._histCat && q == null ? ` in ${histEsc(catName)}` : ''} from your match history?${histReplaysToo(hud._histDelKeys) ? ` ${histReplaysToo(hud._histDelKeys)}` : ''} This can't be undone.</div>`
          + '<div class="tkh-btns"><button type="button" class="tkh-btn cancel" data-act="cancel">Cancel</button><button type="button" class="tkh-btn del" data-act="del">Delete</button></div>'
        : '<div class="tkh-confirm">Nothing to delete here.</div>',
      cat: `<div class="tkh-opt${hud._histCat || q != null ? '' : ' sel'}" data-cat="">All battles<span class="c">${every.length}</span></div>`
        + catList.map((c, i) => `<div class="tkh-opt${hud._histCat === c && q == null ? ' sel' : ''}${i === 0 ? ' sep' : ''}" data-cat="${histEsc(c)}">${histEsc(c)}<span class="c">${cats.get(c)}</span></div>`).join(''),
      rate: `<div class="tkh-line h">${histEsc(catName).toUpperCase()}</div>`
        + line('Won', n('win'), 'rgb(118,255,51)') + line('Lost', n('loss'), 'rgb(255,102,102)') + line('Draws', n('draw'))
        + line('Left', n('left'), 'rgba(255,255,255,.55)') + (n('dm') ? line('Deathmatch (no win rate)', n('dm'), 'rgba(255,255,255,.55)') : ''),
    };
    // (only redrawn when its text changed: a redrawn chip under the mouse blinks)
    if (sum._html !== h) {
      sum._html = h;
      sum.innerHTML = h;
      sum.querySelectorAll('[data-tk-pop]').forEach((b) => b.addEventListener('click', () => {
        hud._histPop = hud._histPop === b.getAttribute('data-tk-pop') ? null : b.getAttribute('data-tk-pop');
        histPopRender();
      }));
    }
    histPopRender();
  }
  const top = list.scrollTop;
  list.textContent = '';
  if (hud._histStats && all.length) { list.append(historyReport(all)); return; }
  if (!shown.length) {
    list.innerHTML = `<div class="tkh-empty">${q != null ? (q ? 'This battle isn’t in your match history.' : 'Not a battle link.') : all.length ? 'All battles here are hidden by your filters.' : 'No battles yet: every battle you play from now on shows up here.'}</div>`;
    return;
  }
  for (const e of shown) { try { list.append(historyRow(e)); } catch (err) { hud.warn('match history row', err); } } // (a damaged entry: the others still show)
  list.scrollTop = top;
}
/** "Island", the format ("Railgun Master") and the battle's own name when it isn't just the map's. */
function histType(e) {
  const map = String(e.map || '').trim();
  const own = e.custom && !String(e.custom).trim().toLowerCase().startsWith(map.toLowerCase()) ? String(e.custom).trim() : null;
  return [e.formatName && e.formatId !== 'NO_FORMAT' ? e.formatName : null, e.mm ? 'Matchmaking' : null, own].filter(Boolean).join(' · ');
}
/**
 * The bins (with the replay button beside them, .tkh-side): as tall as their row minus a little, centred on it; the row's height changes with the window: followed. ONE observer, its heights taken from
 * what it reports: a bin measuring its own row (offsetHeight) had the whole list laid out again for each of 300 rows, 3 s every time it was drawn.
 */
const histFit = new ResizeObserver((all) => {
  let high = 0;
  const then = [];
  for (const x of all) {
    const del = x.target._tkDel, px = x.borderBoxSize[0].blockSize, h = Math.round(px);
    if (!h || !del) continue;
    high = high || px + 2;
    const want = Math.round(h * 0.7);
    const set = () => { del.style.height = `${want}px`; del.style.marginTop = `${Math.round((h + 2 - want) / 2)}px`; }; // (+2: the card's border)
    // (a new row's right away; a size that changes with the next frame: a smaller bin in here brings rows into view that can't be reported any more,
    // "ResizeObserver loop" in the log)
    if (del.style.height) then.push(set); else set();
  }
  // (the rows not laid out yet count as this high: else the list moves a few px when it's drawn again after a deletion)
  const list = high && document.querySelector('[data-tk-hist]:not([data-closing]) [data-tk-histlist]');
  if (list && list._tkHigh !== high) { list._tkHigh = high; then.push(() => list.style.setProperty('--tkh-h', `${high}px`)); }
  if (then.length) requestAnimationFrame(() => then.forEach((x) => x()));
});
const HIST_DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }), HIST_HOUR = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
function historyRow(e) {
  const card = document.createElement('div');
  card.className = 'tkh-card';
  const look = resultLook(e);
  card.style.setProperty('--tkh-c', look.color);
  const me = (e.players || []).find((p) => p.me);
  const d = new Date(e.start || 0);
  const when = `${HIST_DAY.format(d)}, ${HIST_HOUR.format(d)}`;
  const type = histType(e);
  // the score as the game shows it: ALFA left, BRAVO right, yours white
  let score;
  if (e.teamMode) {
    const side = (tm, n) => `<div class="${tm === 'TEAM_A' ? 'tkh-sa' : 'tkh-sb'}${me && me.team === tm ? ' mine' : ''}"><div class="t">${TEAM_NAME[tm]}</div><div class="n">${n}</div></div>`;
    score = side('TEAM_A', e.teams.A) + '<div class="sep">:</div>' + side('TEAM_B', e.teams.B);
  } else score = `<div class="dm mine"><div class="t">POINTS</div><div class="n">${me ? me.score : '–'}</div></div>`;
  const stat = (l, v) => `<div class="tkh-stat"><div class="l">${l}</div><div class="v">${v}</div></div>`;
  const row = document.createElement('div');
  row.className = 'tkh-row';
  const recorded = hud._histReplays.has(e.key);
  row.innerHTML = (recorded ? `<button type="button" class="tkh-res tkh-play"><span class="w">${look.text}</span><span class="pl">${PLAY_ICON}</span><span class="hv">${PLAY_ICON}REPLAY</span></button>` : `<div class="tkh-res">${look.text}</div>`)
    + `<div><div class="tkh-map">${histEsc(String(e.map || 'Battle').trim())} <span>${histEsc(modeShort(e.mode))}</span></div>`
    + `<div class="tkh-sub">${histEsc(type ? `${type} · ${when}` : when)}</div></div>`
    + `<div class="tkh-score">${score}</div>`
    // (the five numbers in one group: columns of the row when it's wide, a line of their own when narrow)
    + '<div class="tkh-stats">'
    + stat('SCORE', me ? me.score : '–')
    + stat('K / D', me ? `${me.kills}<small> / </small>${me.deaths}` : '–')
    + stat('PLACE', e.place ? `#${e.place}<small> / ${e.of}</small>` : '–')
    + stat('CRYSTALS', me && me.cr != null ? `${CRYSTAL_ICON} ${me.cr.toLocaleString()}` : '–')
    + stat('TIME', fmtDur((e.end || e.start) - e.start))
    + '</div><div class="tkh-chev">▶</div>';
  // its replay, in a window of its own (main.js tk:replay-play, replay-window.js): its result is the button
  const play = recorded ? row.querySelector('button.tkh-res') : null;
  if (play) {
    for (const t of ['mousedown', 'pointerdown']) play.addEventListener(t, (ev) => ev.stopPropagation());
    play.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      if (play.disabled) return;
      play.disabled = true;
      const why = await ipcRenderer.invoke('tk:replay-play', e.key).catch(() => 'This replay can\'t be played');
      play.disabled = false;
      if (why) histToast(why, '');
    });
  }
  // (one scoreboard open at a time: opening one closes the other)
  row.addEventListener('click', () => {
    const wasOpen = hud._histExpanded.has(e.key);
    hud._histExpanded.clear();
    document.querySelectorAll('[data-tk-hist] .tkh-card.open').forEach((c) => { c.classList.remove('open'); const b = c.querySelector('.tkh-board'); if (b) b.remove(); });
    if (!wasOpen) { hud._histExpanded.add(e.key); card.append(historyBoard(e)); card.classList.add('open'); histReveal(card.parentElement); }
  });
  card.append(row);
  // this battle out of the history: a red bin to the right of the entry (70 % of its row's height); the first click asks
  // ("Sure?"), a second one within 3 s deletes (as the presets' ✕)
  const item = document.createElement('div');
  item.className = 'tkh-item';
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'tkh-del';
  del.innerHTML = TRASH_ICON;
  const disarm = () => { clearTimeout(del._t); del.classList.remove('armed'); del.innerHTML = TRASH_ICON; };
  del.addEventListener('click', async (ev) => {
    ev.stopPropagation();
    // (Shift + click: deleted at once)
    if (!del.classList.contains('armed') && !ev.shiftKey) {
      del.classList.add('armed');
      del.innerHTML = `${TRASH_ICON}<span>Sure?</span>`;
      del._t = setTimeout(disarm, 3000);
      // (its replay goes with it: said below the window while it asks, stage 6)
      const too = histReplaysToo([e.key]);
      if (too) histToast(too, PLAY_ICON);
      return;
    }
    disarm();
    await ipcRenderer.invoke('tk:history-delete', [e.key]).catch(() => null);
    hud._hist = (hud._hist || []).filter((x) => x.key !== e.key);
    hud._histReplays.delete(e.key); hud._histFavs.delete(e.key);
    hud._histExpanded.delete(e.key);
    histKeepPlace(renderHistory);
    histToast('Battle deleted');
  });
  item.addEventListener('mouseleave', disarm);
  for (const t of ['mousedown', 'pointerdown']) del.addEventListener(t, (ev) => ev.stopPropagation());
  // (as tall as the bin was: histFit sets its box)
  const side = document.createElement('div');
  side.className = 'tkh-side';
  side.append(del);
  row._tkDel = side;
  histFit.observe(row);
  item.append(card, side);
  if (hud._histExpanded.has(e.key)) { card.append(historyBoard(e)); card.classList.add('open'); }
  return item;
}
/**
 * A battle just opened: the list scrolls (quickly, 0.18 s) so all of it and the next entry show, but never
 * past its top (taller than the list: its top at the top). The window may be scaled (histScale): screen px / scale.
 */
function histReveal(item) {
  const list = item && item.closest('.tkh-list');
  if (!list) return;
  const s = hud._histS || 1, pad = 10 * s;
  const lr = list.getBoundingClientRect(), cr = item.getBoundingClientRect();
  // (down to the next battle's entry too, so the next one to open shows; its top never above the list)
  const next = item.nextElementSibling;
  const bottom = next ? next.getBoundingClientRect().bottom : cr.bottom;
  const d = Math.min(bottom - (lr.bottom - pad), cr.top - (lr.top + pad));
  if (d <= 0) return;
  const from = list.scrollTop, to = Math.min(list.scrollHeight - list.clientHeight, from + d / s);
  const t0 = performance.now();
  cancelAnimationFrame(hud._histRevealRaf);
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 180);
    list.scrollTop = from + (to - from) * (1 - (1 - k) ** 3); // (ease out)
    if (k < 1) hud._histRevealRaf = requestAnimationFrame(step);
  };
  hud._histRevealRaf = requestAnimationFrame(step);
}
/** Your friends' ids (hex) from the lobby's Friends state (patch battleList: nav.friendIds); empty when not there. */
function histFriends() {
  const nav = window.__tkNav, store = lobbyStore();
  try { return new Set(((nav && nav.friendIds && store && nav.friendIds(store)) || []).map(longHex).filter(Boolean)); } catch (err) { return new Set(); }
}
/** Clan ids by player id (hex -> { hex, long }) from the lobby's ClanUserInfo (patch battleList: nav.clans; the server
 * sends it for the players it shows you: battle list, friends, clan); players without a clan left out. */
function histClans(includeEmpty = false) {
  const nav = window.__tkNav, store = lobbyStore(), out = new Map();
  try {
    for (const [u, c] of (nav && nav.clans && store && nav.clans(store)) || []) {
      const h = longHex(c), uh = longHex(u);
      if (h && uh && (includeEmpty || h !== '0')) out.set(uh, { hex: h, long: c });
    }
  } catch (err) { /* none */ }
  return out;
}
/** A player's clan in the game's clan screen: its players' menu's own actions (ShowForeignClan); the history closes. */
function histShowClan(hex, like) {
  const nav = window.__tkNav, store = lobbyStore();
  const id = like && longHex(like) === hex ? like : hexLong(hex, like);
  if (!id) { toast('Couldn’t open the clan', 2200); return; }
  try { nav.showClan(store, id); closeHistory(); } catch (err) { hud.warn('show clan', err); toast('Couldn’t open the clan', 2200); }
}
/** A friend request by name: the game's own AddFriend, as its players' menu sends it (the server answers as there). */
function histAddFriend(name) {
  const nav = window.__tkNav, store = lobbyStore();
  try {
    store.cas(nav.addFriend(name));
    toast(`Friend request sent to ${name}`, 2200);
  } catch (err) { hud.warn('add friend', err); toast('Couldn’t send the friend request', 2200); }
}
/** The scoreboard as it was at the end (or when you left): ALFA left, BRAVO right (as the game); DM one table. */
function historyBoard(e) {
  const box = document.createElement('div');
  box.className = 'tkh-board';
  // (the game's player list of a battle keeps everyone who was ever in it, also those who left in an earlier round,
  // their numbers back at 0 with the new round: someone gone with no score, kills or deaths didn't play this round;
  // never shown, also in battles recorded before 0.2.8)
  const all = (e.players || []).filter((p) => p.me || !p.gone || p.score || p.kills || p.deaths);
  // players who left during the round: hidden unless the battle's toggle shows them (per battle, until the client restarts)
  if (!hud._histShowLeft) hud._histShowLeft = new Set();
  const leftN = all.filter((p) => p.gone && !p.me).length;
  const showLeft = hud._histShowLeft.has(e.key);
  const ps = showLeft ? all : all.filter((p) => p.me || !p.gone);
  const me = ps.find((p) => p.me);
  const friends = histFriends(); // (their names in the game's friend yellow, his wish)
  if (leftN) {
    const tog = document.createElement('div');
    tog.className = `tkh-lefttog${showLeft ? ' on' : ''}`;
    tog.innerHTML = `<span class="bx"></span>Show players who left (${leftN})`;
    tog.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (showLeft) hud._histShowLeft.delete(e.key); else hud._histShowLeft.add(e.key);
      box.replaceWith(historyBoard(e));
    });
    box.append(tog);
  }
  // (the same columns in both tables, so they line up)
  const hasCr = ps.some((p) => p.cr != null);
  const cols = `grid-template-columns:22px minmax(0,1fr) 56px 34px 34px${hasCr ? ' 64px' : ''}`;
  const table = (title, sc, players, mine, colour) => {
    const list = players.slice().sort((a, b) => b.score - a.score);
    let h = `<div class="tkh-team-h">${title}${mine ? '<span class="tkh-tag">YOUR TEAM</span>' : ''}${sc != null ? `<span class="sc">${sc}</span>` : ''}</div>`
      + `<div class="tkh-tr h" style="${cols}"><span>#</span><span>PLAYER</span><span class="r">SCORE</span><span class="r">K</span><span class="r">D</span>${hasCr ? '<span class="r">CRYSTALS</span>' : ''}</div>`;
    if (!list.length) h += `<div class="tkh-tr gone" style="${cols}"><span></span><span>–</span></div>`;
    list.forEach((p, i) => {
      h += `<div class="tkh-tr${p.me ? ' me' : ''}${p.gone ? ' gone' : ''}${!p.me && friends.has(p.id) ? ' fr' : ''}" style="${cols}">`
        + `<span>${i + 1}</span><span class="nm">${rankPicUrl(p.rank) ? `<img src="${rankPicUrl(p.rank)}" alt="" style="width:1.3em;height:1.3em;vertical-align:-.3em;margin-right:.35em">` : ''}`
        + `<span class="pn" data-name="${histEsc(p.name)}" data-id="${histEsc(p.id)}"${p.cid ? ` data-cid="${histEsc(p.cid)}"` : ''}${p.me ? ' data-me="1"' : ''}>${p.clan ? `<i>[${histEsc(p.clan)}]</i> ` : ''}${histEsc(p.name)}</span>${p.gone ? ' <i>(left)</i>' : ''}</span>`
        + `<span class="r b">${p.score}</span><span class="r">${p.kills}</span><span class="r">${p.deaths}</span>`
        + (hasCr ? `<span class="r">${p.cr != null ? p.cr.toLocaleString() : ''}</span>` : '') + '</div>';
    });
    const t = document.createElement('div');
    t.className = `tkh-team${colour ? ` tkh-${colour}` : ''}`;
    t.innerHTML = h;
    return t;
  };
  // (a player's name: Copy name / Profile, the invitation card's menu)
  box.addEventListener('click', (ev) => {
    const pn = ev.target.closest('.pn');
    if (!pn) return;
    ev.stopPropagation();
    const name = pn.dataset.name;
    // (Add to friends: not for you, not for a friend already (asked now: the list may have changed since the board was drawn))
    const can = !pn.dataset.me && !histFriends().has(pn.dataset.id) && window.__tkNav && window.__tkNav.addFriend;
    // (Clan: the clan id known now (lobby) or recorded in the battle; not your own clan (the game opens that one its own way))
    const clans = window.__tkNav && window.__tkNav.showClan ? histClans() : null;
    const live = clans && clans.get(pn.dataset.id);
    const cid = live ? live.hex : clans && pn.dataset.cid;
    const meRow = me && clans ? clans.get(me.id) : null;
    const mine = (meRow && meRow.hex) || (me && me.cid);
    let like = live ? live.long : null;
    if (!like && clans) { const any = clans.values().next().value; like = any ? any.long : null; }
    const clan = !pn.dataset.me && cid && cid !== mine && like ? () => histShowClan(cid, like) : null;
    invMenu(pn, name, { kind: 'hist', addFriend: can ? () => histAddFriend(name) : null, clan });
  });
  if (e.teamMode) {
    for (const tm of ['TEAM_A', 'TEAM_B']) box.append(table(TEAM_NAME[tm], tm === 'TEAM_A' ? e.teams.A : e.teams.B, ps.filter((p) => p.team === tm), !!me && me.team === tm, tm === 'TEAM_A' ? 'red' : 'blue'));
  } else box.append(table('PLAYERS', null, ps, false));
  if (e.my) {
    // your stats as on the end screen: titles, icons, numbers (0s dimmed) | supplies used
    const n = document.createElement('div');
    n.className = 'tkh-mine';
    n.innerHTML = myStatsHtml(e.my);
    box.append(n);
  }
  if (e.result === 'left') {
    const n = document.createElement('div');
    n.className = 'tkh-note';
    n.textContent = 'You left before the end: score and players as they were when you left.';
    box.append(n);
  }
  return box;
}

function linkBox() {
  const nav = document.querySelector(`.${PB}navigationBlock`);
  let box = document.querySelector('[data-tk-linkbox]');
  if (!nav || settings.battleLink === false || !window.__tkNav || !window.__tkNav.allBattles) {
    if (box) box.remove();
    if (!nav && settings.battleLink !== false && document.querySelector(`.${PB}battlesContainer, .${PB}scrollBattlePick`)) linkDiag(`no bar (navigationBlock) found; nav api: ${!!(window.__tkNav && window.__tkNav.allBattles)}`);
    return;
  }
  const v = nav.querySelector(`.${PB}commonBlockHotkeyV`);
  const tabs = nav.querySelector(`.${PB}section`);
  if (!v) { if (box) box.remove(); linkDiag(`no V hint in the bar (tabs: ${!!tabs})`); return; }
  if (!box || box.parentElement !== nav) {
    if (box) box.remove();
    box = linkField('Battle link', 'position:absolute;z-index:2;height:2.1em;border:1px solid rgba(255,255,255,.45);border-radius:.375em;background:rgba(0,0,0,.25)', 'translateY(-50%)');
    box.setAttribute('data-tk-linkbox', '');
    if (getComputedStyle(nav).position === 'static') nav.style.position = 'relative';
    nav.append(box);
  }
  // in the middle between the V hint and the tabs (the Q hint), at most 16em wide, at least 1em
  // from each; vertically centred in the bar
  const nr = nav.getBoundingClientRect(), vr = v.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(nav).fontSize) || 16;
  let room = 16 * fs, space = null;
  if (tabs) {
    // where the tabs start: the leftmost element showing text (the Q hint); not a wrapper spanning
    // the whole bar, nor the tab strip's empty parts (they start far more to the left)
    let start = Infinity;
    for (const e of tabs.querySelectorAll('*')) {
      if (e.children.length || !e.textContent.trim()) continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && r.left > vr.right) start = Math.min(start, r.left);
    }
    if (start < Infinity) { space = start - vr.right; room = Math.min(room, space - 2 * fs); }
  }
  const left = vr.right - nr.left + (space != null ? (space - room) / 2 : fs);
  const want = { left: `${Math.round(left)}px`, top: `${Math.round(vr.top - nr.top + vr.height / 2)}px`, width: `${Math.round(room)}px` };
  box.style.display = room < 6 * fs ? 'none' : 'flex';
  if (room < 6 * fs) linkDiag(`no room: ${Math.round(room)}px (V ends at ${Math.round(vr.right)}, font ${fs}px)`);
  if (box.style.left !== want.left) box.style.left = want.left;
  if (box.style.top !== want.top) { box.style.top = want.top; box.style.transform = 'translateY(-50%)'; }
  if (box.style.width !== want.width) box.style.width = want.width;
}
/**
 * Right click on the link field: "Paste and go" (paste the clipboard and open the battle) and
 * "Paste", in a small menu like the game's own context menus.
 */
function linkMenu(x, y, input, run) {
  const paste = async go => {
    const before = input.value;
    const value = await ipcRenderer.invoke('tk:paste').catch(() => '');
    if (!input.isConnected || input.value !== before || !value || input.closest('[inert]')) return;
    input.value = String(value || '').trim();
    if (go) { run(); return; }
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.dispatchEvent(new Event('input'));
  };
  chooseMenu(x, y, '', [
    { text: 'Paste and go', act: () => paste(true) },
    { text: 'Paste', act: () => paste(false) },
  ], input);
}
