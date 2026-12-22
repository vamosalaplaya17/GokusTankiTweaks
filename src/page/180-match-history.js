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
const TRASH_ICON = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="m5.5 9 .8 10a2 2 0 0 0 2 1.8h7.4a2 2 0 0 0 2-1.8l.8-10M10 10.5v6M14 10.5v6"/>'
  + '<path class="lid" d="M3.5 6h17M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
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
  border-radius: 8px; background: #17181a; border: 1px solid rgba(255,102,102,.35); box-shadow: 0 8px 24px rgba(0,0,0,.5);
  color: #fff; font-size: 13px; white-space: nowrap; pointer-events: none; opacity: 0; transform: translate(-50%, 8px);
  transition: opacity .15s ease, transform .15s ease; }
.tkh-toast.on { opacity: 1; transform: translate(-50%, 0); }
.tkh-toast svg { width: 15px; height: 15px; color: rgb(255,120,120); flex: none; }
.tkh-panel { position: relative; width: min(1140px, 94vw); max-height: var(--tkh-height,88vh); display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  --hist-green:#76ff33; --hist-muted:#a5abb4; --hist-line:1px solid #ffffff17;
  background:radial-gradient(50% 100% at 50% 100%,var(--tk-bg1,#08090a),var(--tk-bg2,#010101));
  border:1px solid #ffffff24; box-shadow:0 20px 60px rgba(0,0,0,.65); }
.tkh-head { flex: none; display: flex; align-items: center; gap: 14px; padding: 16px 20px; border-bottom: 1px solid rgba(255,255,255,.08); }
.tkh-title { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 19px; letter-spacing: .05em; }
.tkh-title svg { width: 22px; height: 22px; color: var(--hist-green); }
.tkh-chips { flex: 1; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.tkh-chip { position: relative; padding: 4px 10px; border-radius: 99px; font-size: 12px; font-weight: 700; letter-spacing: .03em; background: rgba(255,255,255,.07);
  color: rgba(255,255,255,.75); border: 1px solid transparent; }
button.tkh-chip { font-family: inherit; cursor: pointer; transition: border-color .12s, background .12s; }
button.tkh-chip:hover, button.tkh-chip.on { border-color: rgba(255,255,255,.25); background: rgba(255,255,255,.11); }
.tkh-chip.cat { color: #fff; }
.tkh-chip .arr { margin-left: 6px; font-size: 9px; color: rgba(255,255,255,.5); }
/* (the category menu / win rate box float above the whole window: inside it, a short window cut them off) */
.tkh-pop { position: fixed; z-index: 2; min-width: 190px; max-height: calc(100vh - 16px); overflow-y: auto; padding: 6px; border-radius: 8px; background: #151619;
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
.tkh-filter { display:grid; place-items:center; width:30px; height:30px; border:0; border-radius:50%; background:transparent; color:var(--hist-muted); cursor:pointer }
.tkh-filter:hover,.tkh-filter.on { color:white; background:#ffffff20 }
.tkh-filter.active { color:#76ff33 }
.tkh-filter:disabled { opacity:.4; cursor:default; background:none }
.tkh-pop.filter { width:220px; box-sizing:border-box; border-radius:12px }
.tkh-pop.filter .tkh-line.h { color:#a5abb4; padding:6px 10px 4px }
.tkh-switch { display:flex; align-items:center; gap:8px; width:100%; height:32px; padding:0 10px; border:0; border-radius:8px; background:none; color:white; font:inherit; font-size:13px; cursor:pointer }
.tkh-switch:hover { background:#ffffff14 }
.tkh-switch span { margin-left:auto; font-size:11px; color:#a5abb4 }
.tkh-switch i { width:22px; height:12px; border-radius:6px; background:#ffffff38; position:relative }
.tkh-switch i::after { content:''; position:absolute; left:2px; top:2px; width:8px; height:8px; border-radius:50%; background:white }
.tkh-switch[aria-checked=true] i { background:#4fce2c }
.tkh-switch[aria-checked=true] i::after { transform:translateX(10px) }
.tkh-close { border: 0; background: transparent; color: rgba(255,255,255,.6); font-size: 20px; line-height: 1; cursor: pointer; padding: 2px 4px; border-radius: 4px; }
.tkh-close:hover { color: #fff; background: rgba(255,255,255,.08); }
.tkh-trash, .tkh-del, .tkh-chev { display:flex; align-items:center; justify-content:center; padding:0; border:0; border-radius:7px;
  background:transparent; color:var(--hist-muted); cursor:pointer; font:inherit; transition:background .14s, color .14s }
.tkh-trash { height:30px; gap:6px; padding:0 9px; font-size:12px; font-weight:700 }
.tkh-trash svg, .tkh-del svg, .tkh-chev svg { width:18px; height:18px; transition:transform .16s }
.tkh-trash .lid, .tkh-del .lid { transform-origin:19px 6px; transition:transform .16s }
:is(.tkh-trash,.tkh-del):is(:hover,:focus-visible,.on) { background:#ff63631c; color:#ff8585 }
:is(.tkh-trash,.tkh-del):is(:hover,:focus-visible,.on) .lid { transform:rotate(12deg) }
.tkh-row button:focus-visible, .tkh-trash:focus-visible { outline:2px solid currentColor; outline-offset:1px }
.tkh-confirm { padding: 4px 10px 8px; font-weight: 400; color: rgba(255,255,255,.85); white-space: normal; max-width: 260px; line-height: 1.4; }
.tkh-btns { display: flex; justify-content: flex-end; gap: 6px; padding: 2px 6px 4px; }
.tkh-btn { border: 0; border-radius: 5px; padding: 6px 12px; font: inherit; font-weight: 700; cursor: pointer; }
.tkh-btn.del { background: rgb(220,60,60); color: #fff; }
.tkh-btn.del:hover { background: rgb(240,80,80); }
.tkh-btn.cancel { background: rgba(255,255,255,.08); color: rgba(255,255,255,.85); }
.tkh-btn.cancel:hover { background: rgba(255,255,255,.14); }
.tkh-list { flex: 1; overflow-y: auto; padding: 12px 16px 18px; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.2) transparent; }
.tkh-views,.tkh-report .switches { display:flex; align-items:center; gap:3px; background:#ffffff0a; border:var(--hist-line); border-radius:9px; padding:3px; width:fit-content; max-width:100% }
.tkh-views { margin-right:auto }
.tkh-views button,.tkh-report .switches button { background:transparent; color:var(--hist-muted); padding:7px 12px; font-weight:600; font-family:inherit; font-size:13px; border:none; border-radius:6px; cursor:pointer }
.tkh-views button:hover,.tkh-report .switches button:hover { color:white }
.tkh-views [aria-pressed=true],.tkh-report .switches [aria-pressed=true] { background:#76ff331a; color:var(--hist-green); box-shadow:inset 0 0 0 1px #76ff3326 }
.tkh-filters { display:flex; gap:12px; align-items:center; flex-wrap:wrap; padding:10px 20px 0 }
.tkh-panel.stats { height:var(--tkh-height,88vh) }
.tkh-panel.stats .tkh-head .tkh-search,.tkh-panel.stats .tkh-filters,.tkh-panel.stats .tkh-chips > :not(.cat) { display:none }
.tkh-panel.stats .tkh-chips { flex:none; max-width:100% }
.tkh-panel.stats .tkh-chip.cat { border-radius:7px; padding:7px 12px; border-color:#ffffff21 }
.tkh-panel.stats .tkh-list { padding-top:16px; scrollbar-gutter:stable }
.tkh-report { display:grid; grid-template-columns:minmax(0,1.58fr) minmax(370px,1fr); gap:14px; font-size:13px;
  color:#f4f5f6; font-variant-numeric:tabular-nums }
.tkh-report section { min-width:0; border:var(--hist-line); border-radius:12px; background:linear-gradient(120deg,#17181b,#101113); padding:18px 20px }
.tkh-report h3 { display:flex; align-items:center; gap:9px; margin:0 0 16px; height:26px;
  font:500 16px BaseFontBold, RubikRegular, sans-serif; text-transform:uppercase; letter-spacing:.03em; color:white }
.tkh-report .statIcon { width:21px; height:21px; display:inline-flex; flex:none; color:var(--hist-green) }
.tkh-report .statIcon svg { width:100%; height:100% }
.tkh-report small { display:block; font-size:12px; color:var(--hist-muted); line-height:1.35; margin:0 }
.tkh-report .switches { flex-wrap:wrap }
.tkh-report .overview,.tkh-report .breakdown { grid-column:1/-1 }
.tkh-report .overview { padding:18px; background:radial-gradient(ellipse 32% 170% at 0% 50%,#76ff330e,transparent),linear-gradient(105deg,#17181b,#101113) }
.tkh-report .metrics { display:grid; align-items:center; grid-template-columns:252px repeat(5,minmax(0,1fr)) }
.tkh-report .teamRate { order:-1; display:flex; gap:16px; align-items:center }
.tkh-report .outcomes { flex:none; display:grid; place-items:center; width:106px; height:106px; border-radius:50%; background:#ffffff1a }
.tkh-report .metrics strong { display:block; color:white; font:500 clamp(20px,2.2cqw,25px) BaseFontBold, RubikRegular, sans-serif; overflow-wrap:anywhere }
.tkh-report .outcomes strong { display:grid; place-items:center; width:88px; height:88px; border-radius:50%; background:#16181a }
.tkh-report .legend { min-width:101px; font-size:12px; color:var(--hist-muted) }
.tkh-report .legend span { display:flex; align-items:center; gap:7px; color:#d5d8de; font-size:13px; margin-top:6px }
.tkh-report .legend span::before { content:''; width:7px; height:7px; background:var(--outcome); border-radius:2px }
.tkh-report .legend b { margin-left:auto; color:white }
.tkh-report .metric { text-align:center; border-left:var(--hist-line); padding-inline:6px }
.tkh-report .metric .statIcon { color:#bfc7d4; width:22px; height:22px }
.tkh-report .metric strong { margin:7px 0 4px }
.tkh-report .metrics small { font-size:11px; text-transform:uppercase; font-weight:700; letter-spacing:.05em }
.tkh-report .activity .tkh-more { --accent:var(--hist-green) }
.tkh-report .activity [data-metric="kd"] { --accent:#ffc54e }
.tkh-report .activity [data-metric="crystals"] { --accent:#00d4ff }
.tkh-report .interval,.tkh-report .clearRange { background:#202124; color:white; border:1px solid #ffffff20; border-radius:6px;
  font:inherit; font-size:12px; padding:5px 8px; cursor:pointer; color-scheme:dark }
.tkh-report .interval { float:right }
.tkh-report .interval:hover,.tkh-report .clearRange:hover { border-color:#ffffff60 }
.tkh-report .graphArea { display:grid; grid-template-columns:auto minmax(0,1fr); gap:10px; margin:10px 3px 0 }
.tkh-report .yTicks,.tkh-report .xTicks { display:flex; justify-content:space-between; color:var(--hist-muted); font-size:11px }
.tkh-report .yTicks { flex-direction:column-reverse; text-align:right; line-height:0 }
.tkh-report .xTicks { grid-column:2; height:14px; position:relative }
.tkh-report .xTicks span { position:absolute; left:clamp(2.5em,var(--x),100% - 2.5em); translate:-50% 0; white-space:nowrap }
.tkh-report .graphArea span { color:inherit }
.tkh-report .trend { display:flex; height:145px; position:relative; touch-action:pan-y; user-select:none;
  background:repeating-linear-gradient(to top,#ffffff17 0 1px,transparent 1px 25%); box-shadow:inset 0 1px #ffffff17,inset 0 -1px #ffffff38 }
.tkh-report .trend svg { position:absolute; inset:0; width:100%; height:100%; overflow:visible; color:var(--accent); pointer-events:none }
.tkh-report .trend path { stroke:currentColor; stroke-width:2; stroke-linejoin:round; fill:none }
.tkh-report .trend button { flex:1; position:relative; min-width:0; padding:0; border:0; background:none; cursor:crosshair }
.tkh-report .trend button::after { content:''; position:absolute; top:var(--y); left:50%; translate:-50% -50%; width:6px; height:6px;
  background:var(--accent); box-shadow:0 0 0 2px #151719; border-radius:50% }
.tkh-report .trend button.missing::after { background:#737680; border-radius:1px }
.tkh-report .trend button.selected { background:color-mix(in srgb,var(--accent) 15%,transparent) }
.tkh-report .trend button.hot:not(.selected) { background:#ffffff0b }
.tkh-report .trend button.hot::before { content:''; position:absolute; inset:0 50% 0 auto; border-left:1px dashed #ffffff47 }
.tkh-report .trend button.hot::after { box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 35%,transparent); background:white }
.tkh-report .graphReadout { display:grid; align-items:center; min-height:44px }
.tkh-report .graphReadout [hidden] { display:none }
.tkh-report .graphTip { display:flex; align-items:center; gap:10px; flex-wrap:wrap }
.tkh-report .graphTip b { color:var(--accent) }
.tkh-report .graphSummary { display:flex; align-items:center; gap:6px; min-height:30px; margin-top:8px }
.tkh-report .graphSummary small { flex:1 }
.tkh-report .records h3 .statIcon { color:#ffcb54 }
.tkh-report .records .tkh-more { display:grid; min-height:calc(100% - 42px); grid-auto-rows:1fr }
.tkh-report .records article { display:grid; grid-template-columns:38px minmax(0,1fr) auto 34px; align-items:center; gap:12px; padding:10px 0; min-height:60px }
.tkh-report .records:not(:has(.tkh-play)) article { grid-template-columns:38px minmax(0,1fr) auto }
.tkh-report article + article { border-top:var(--hist-line) }
.tkh-report .records article .statIcon { width:38px; height:38px; padding:8px; border-radius:9px; color:#ffcb54; background:#ffcb5412 }
.tkh-report .records article span { font-size:14px; font-weight:700; overflow-wrap:anywhere }
.tkh-report .records small { margin-top:4px; font-weight:400 }
.tkh-report .records b { font:500 19px BaseFontBold, RubikRegular, sans-serif; color:white }
.tkh-report .records .tkh-play { width:34px }
.tkh-report:has(.breakdown) { min-height:100%; grid-template-rows:auto auto 1fr }
.tkh-report .breakdown { min-height:255px; display:flex; flex-direction:column; padding-bottom:12px }
.tkh-report .breakdown :is(.tkh-more,.groups) { min-height:0; flex:1; display:flex; flex-direction:column }
.tkh-report .breakdown .switches { margin:-48px 0 10px auto }
.tkh-report .groupRows { flex:1; contain:size; overflow:auto; scrollbar-width:thin; scrollbar-gutter:stable; margin-right:-12px; padding-right:8px }
.tkh-report .groupRows table { width:100%; min-width:450px; table-layout:fixed; border-spacing:0; text-align:right; color:#d5d8de; font:inherit }
.tkh-report .groupRows th,.tkh-report .groupRows td { padding:0; text-align:right; overflow-wrap:anywhere }
.tkh-report .groupRows th:first-child { text-align:left }
.tkh-report .groupRows thead { position:sticky; top:0; background:#151619; color:var(--hist-muted) }
.tkh-report .groupRows thead th { width:13%; text-transform:uppercase; font-size:11px; letter-spacing:.05em; border-bottom:var(--hist-line) }
.tkh-report .groupRows thead th:first-child { width:auto }
.tkh-report .groupRows [data-key=winRate] { width:23% }
.tkh-report .groupRows [data-key=wins] { width:10% }
.tkh-report .groupRows thead button { font:inherit; letter-spacing:inherit; text-transform:inherit; color:inherit; background:none;
  padding:0; border:0; cursor:pointer; display:flex; align-items:center; justify-content:end; gap:7px; width:100%; min-height:30px }
.tkh-report .groupRows thead button::before { content:''; flex:none; width:6px; height:6px; border:solid currentColor;
  border-width:0 1.5px 1.5px 0; transform:translateY(-2px) rotate(45deg); opacity:.5 }
.tkh-report .groupRows thead button:is(:hover,:focus-visible) { color:white }
.tkh-report .groupRows thead [aria-sort] { color:var(--hist-green) }
.tkh-report .groupRows [aria-sort] button::before { opacity:1 }
.tkh-report .groupRows [aria-sort=ascending] button::before { transform:translateY(2px) rotate(225deg) }
.tkh-report .groupRows tbody th { color:white; font-size:14px; padding:8px 0 }
.tkh-report .groupRows tbody tr + tr > * { border-top:var(--hist-line) }
.tkh-report .groupRows tbody tr:hover { background:#ffffff06 }
.tkh-report .groupRows .played { color:var(--hist-muted) }
.tkh-report .mateTools { display:flex; gap:10px; justify-content:space-between; align-items:center; flex-wrap:wrap; margin-bottom:5px }
.tkh-report .mateTools .tkh-search { flex-basis:218px; border-radius:7px; height:30px }
.tkh-report .mateTools button { background:none; color:var(--hist-muted); border:none; cursor:pointer; padding:4px }
.tkh-report .mateTools button:hover { color:white }
.tkh-report .groupRows .tkh-empty { padding:24px 0 }
.tkh-report .breakdown .rate { display:grid; grid-template-columns:minmax(0,110px) 40px; align-items:center; justify-content:end; gap:10px; color:white; font-weight:700 }
.tkh-report .breakdown .rate::before { content:''; height:5px; border-radius:3px;
  background:linear-gradient(90deg,var(--hist-green) var(--wins),#ffffff1f var(--wins)) }
@container tkh (max-width: 965px) {
  .tkh-report { grid-template-columns:minmax(0,1fr) }
  .tkh-report:has(.breakdown) { grid-template-rows:auto auto auto 1fr }
  .tkh-report .metrics { grid-template-columns:repeat(5,minmax(0,1fr)); row-gap:20px }
  .tkh-report .teamRate { grid-column:1/-1; justify-content:center }
  .tkh-report .metric:first-child { border:0 }
  .tkh-report .records .tkh-more { grid-template-columns:repeat(2,minmax(0,1fr)); column-gap:22px }
  .tkh-report .records article:nth-child(2) { border:0 }
}
@container tkh (max-width: 760px) {
  .tkh-report section { padding:14px }
  .tkh-report .metrics { grid-template-columns:repeat(6,minmax(0,1fr)) }
  .tkh-report .metrics strong { font-size:21px }
  .tkh-report .metric { border:0; grid-column:span 3 }
  .tkh-report .teamRate { grid-column:span 4 }
  .tkh-report .metric:first-child { grid-column:span 2 }
  .tkh-report .records .tkh-more { grid-template-columns:auto }
  .tkh-report .records article:nth-child(2) { border-top:var(--hist-line) }
  .tkh-report .breakdown .switches { margin:0 0 10px }
  .tkh-report .breakdown { min-height:340px }
  .tkh-report .groupRows thead th { font-size:10px; letter-spacing:0 }
  .tkh-report .groupRows thead button { gap:4px }
  .tkh-report .groupRows [data-key=avg] { width:19% }
  .tkh-report .groupRows [data-key=winRate] { width:17% }
  .tkh-report .groupRows [data-key=wins] { width:13% }
  .tkh-report .groupRows [data-key=n] { width:15% }
  .tkh-report .groupRows tbody th { font-size:13px }
  .tkh-report .breakdown .rate { display:block }
  .tkh-report .breakdown .rate::before { display:none }
}
.tkh-empty { padding: 60px 20px; text-align: center; color: rgba(255,255,255,.5); }
/* (the rows out of sight aren't laid out or painted: up to 300 of them; as high as one that was: histFit) */
.tkh-item { margin-top: 8px; content-visibility: auto; contain-intrinsic-height: auto var(--tkh-h, 66px); }
.tkh-item:empty { height:var(--tkh-h, 66px) }
.tkh-item:first-child { margin-top: 0; }
.tkh-card { position: relative; border-radius: 9px; overflow: hidden; background: #ffffff0f;
  border: 1px solid rgba(255,255,255,.06); transition: background .12s, border-color .12s; }
.tkh-card:is(:hover,:focus-within,.open) { background:#ffffff17; border-color:#ffffff30 }
.tkh-row { display:grid; grid-template-columns:74px minmax(0,1fr) 126px 62px 78px 58px 84px 62px 34px 38px;
  align-items:center; gap:8px; min-height:64px; padding-right:8px; cursor:pointer }
.tkh-res { align-self:stretch; display:grid; place-items:center; padding-right:6px; border-left:3px solid currentColor;
  font:700 14px BaseFontBold, RubikRegular, sans-serif; letter-spacing:.04em; color:var(--tkh-c);
  background:linear-gradient(105deg,var(--tkh-bg),transparent 135%); clip-path:polygon(0 0,100% 0,80% 100%,0 100%) }
/* The replay button lines up across recordings. A map with no recording gets the entire column. */
.tkh-match { min-width:0; display:flex; align-items:center; justify-content:space-between; gap:10px }
/* Fill the 64px summary and keep the first line anchored when the details wrap. */
.tkh-info { min-width:0; padding-block:12px }
.tkh-map, .tkh-sub i { white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.tkh-map { font-weight:700; font-size:16px; line-height:20px }
.tkh-sub { display:flex; margin-top:4px; font-size:12px; line-height:16px; color:var(--hist-muted); white-space:nowrap; overflow:hidden }
.tkh-sub i { font-style:normal }
.tkh-sub time { flex:none; margin-left:5px }
.tkh-card.open :is(.tkh-map,.tkh-sub i) { white-space:normal; overflow-wrap:anywhere }
.tkh-card.open .tkh-sub { display:block; white-space:normal }
.tkh-card.open time { white-space:nowrap }
.tkh-play { flex:none; display:flex; align-items:center; justify-content:center; gap:4px; width:88px; height:34px;
  font:700 12px BaseFontBold, RubikRegular, sans-serif; letter-spacing:.04em; cursor:pointer;
  color:#68e0ff; background:linear-gradient(115deg,#00cdff24,#00cdff0d); border:1px solid #42d4ff57; border-radius:7px;
  transition:background-color .15s, color .15s, box-shadow .15s }
.tkh-play svg { width:16px; height:16px }
.tkh-play:enabled:is(:hover,:focus-visible) { background-color:#42d4ff; color:#041c2b; box-shadow:0 0 16px #00cdff38 }
.tkh-play:disabled { opacity:.55; cursor:progress }
.tkh-score { display: grid; grid-template-columns: 1fr auto 1fr; align-items: end; text-align: center; }
.tkh-score .t { font-size: 10px; letter-spacing: .1em; color: rgba(255,255,255,.45); font-weight: 700; }
.tkh-score .n { font-size: 22px; font-weight: 700; line-height: 1.1; color: rgba(255,255,255,.55); }
.tkh-score .mine .t { color: rgb(191,213,255); }
.tkh-score .mine .n { color: #fff; }
.tkh-score .sep { font-size: 20px; color: rgba(255,255,255,.35); padding: 0 6px; line-height: 1.3; }
.tkh-score .dm { grid-column: 1 / -1; }
.tkh-stat { text-align: right; }
.tkh-stat .l { font-size: 10px; letter-spacing: .08em; color: var(--hist-muted); font-weight: 700; margin-bottom: 3px; }
.tkh-stat .v { font-size: 15px; font-weight: 700; white-space: nowrap; }
.tkh-stat .v small { font-size: 12px; color: rgba(255,255,255,.45); font-weight: 400; }
.tkh-chev { height:34px }
.tkh-chev:is(:hover,:focus-visible), .tkh-card.open .tkh-chev { color:white; background:#ffffff14 }
.tkh-card.open .tkh-chev svg { transform:rotate(180deg) }
.tkh-del { height:36px; position:relative }
.tkh-del::before { content:''; position:absolute; left:-5px; height:22px; border-left:1px solid #aacfff26 }
.tkh-del.armed { background:#c54047; color:white; font-size:11px; font-weight:700 }
.tkh-board { display: flex; gap: 8px; padding: 8px 8px 8px 10px; flex-wrap: wrap; }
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
.tkh-mine { flex-basis: 100%; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 10px 2.2em; padding: 10px 16px;
  border-radius: 8px; background: #0006; border: var(--hist-line); font-family: BaseFontMedium, FallbackFontMedium, RubikRegular, sans-serif;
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
@container tkh (max-width: 960px) {
  .tkh-row { grid-template-columns: 66px minmax(0,1fr) 106px 52px 68px 52px 76px 54px 30px 36px; gap: 6px; }
  .tkh-stat .v { font-size: 14px; }
}
@container tkh (max-width: 860px) {
  .tkh-row { grid-template-columns: 66px minmax(0,1fr) 120px 34px 38px; padding-block: 10px; row-gap: 10px; }
  .tkh-res { grid-row:1 / 3; margin-block:-10px }
  .tkh-info { padding-block:0 }
  .tkh-stats { display: flex; grid-column: 2 / 4; grid-row: 2; justify-content: space-between; gap: 6px; }
  .tkh-stat { text-align: left; }
}
@container tkh (max-width: 760px) {
  /* the chips and the search on a line of their own under the title */
  .tkh-head { flex-wrap: wrap; row-gap: 10px; }
  .tkh-title { flex: 1; }
  .tkh-chips { flex: 1 1 auto; }
  .tkh-views { order: 3; }
  .tkh-head .tkh-search { order: 4; }
  .tkh-panel.stats .tkh-chips { order:4 }
  .tkh-panel.stats .tkh-title { flex-basis:80% }
}
@container tkh (max-width: 590px) {
  .tkh-report .xTicks span:nth-child(even):not(:last-child) { display:none }
  .tkh-report .teamRate { gap:10px }
  .tkh-report .outcomes { width:82px; height:82px }
  .tkh-report .outcomes strong { width:68px; height:68px }
  .tkh-row { grid-template-columns: 58px minmax(0,1fr) 94px 30px 36px; }
  .tkh-res { font-size: 12px; grid-row:1; margin-bottom:0 }
  .tkh-play { width:34px; font-size:0; gap:0 }
  .tkh-stats { grid-column: 1 / -1; padding-left:10px }
  .tkh-board { padding: 6px 4px 6px 6px; }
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
    + `<button type="button" class="tkh-trash" data-tk-pop="clear" aria-label="Clear visible battles">${TRASH_ICON}Clear</button>`
    + '</div><div class="tkh-list" data-tk-histlist></div></div>';
  const views = back.querySelectorAll('.tkh-views button');
  views.forEach((button, i) => button.addEventListener('click', () => {
    if (hud._histStats === !!i) return;
    const list = back.querySelector('[data-tk-histlist]');
    if (i) hud._histScroll = list.scrollTop;
    hud._histStats = !!i; hud._histPop = null;
    histUnpin();
    back.querySelector('.tkh-panel').classList.toggle('stats', !!i);
    // Statistics only needs the category. Use the space freed by the hidden link search.
    const chips = back.querySelector('.tkh-chips');
    if (i) back.querySelector('.tkh-close').before(chips);
    else back.querySelector('.tkh-filters').prepend(chips);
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
  stopHistoryRows();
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
  panel.style.setProperty('--tkh-height', `${Math.round((innerHeight * 0.88) / s)}px`);
  const want = { transform: s < 1 ? `scale(${s.toFixed(3)})` : '', width: `${Math.round(Math.min(1140, (innerWidth * 0.94) / s))}px` };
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
  stopHistoryRows();
  list.textContent = '';
  if (hud._histStats && all.length) { list.append(historyReport(all)); return; }
  if (!shown.length) {
    list.innerHTML = `<div class="tkh-empty">${q != null ? (q ? 'This battle isn’t in your match history.' : 'Not a battle link.') : all.length ? 'All battles here are hidden by your filters.' : 'No battles yet: every battle you play from now on shows up here.'}</div>`;
    return;
  }
  // Keep the full scrollbar and filter/delete counts. Build the controls only
  // for the first screen and as each row approaches it, including after a jump.
  const rows = document.createDocumentFragment(), pending = new Map();
  const first = Math.max(0, Math.floor(top / ((list._tkHigh || 66) + 8)) - 2);
  const count = Math.ceil(innerHeight / (hud._histS || 1) / 66) + 4;
  const fill = (item, entry) => {
    try { historyRow(entry, item); }
    catch (err) { item.remove(); hud.warn('match history row', err); }
  };
  for (const [i, e] of shown.entries()) {
    const item = document.createElement('div');
    item.className = 'tkh-item';
    rows.append(item);
    if ((i >= first && i < first + count) || hud._histExpanded.has(e.key)) fill(item, e);
    else pending.set(item, e);
  }
  list.append(rows);
  if (top) list.scrollTop = top;
  if (!pending.size) return;
  histNear = new IntersectionObserver((entries, observer) => {
    if (observer !== histNear) return;
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !pending.has(target)) continue;
      observer.unobserve(target);
      fill(target, pending.get(target));
      pending.delete(target);
    }
  }, { root: list, rootMargin: '400px 0px' });
  for (const item of pending.keys()) histNear.observe(item);
}
let histNear = null;
function stopHistoryRows() {
  histFit.disconnect();
  histNear?.disconnect();
  histNear = null;
}
/** "Island", the format ("Railgun Master") and the battle's own name when it isn't just the map's. */
function histType(e) {
  const map = String(e.map || '').trim();
  const own = e.custom && !String(e.custom).trim().toLowerCase().startsWith(map.toLowerCase()) ? String(e.custom).trim() : null;
  return [e.formatName && e.formatId !== 'NO_FORMAT' ? e.formatName : null, e.mm ? 'Matchmaking' : null, own].filter(Boolean).join(' · ');
}
// Reserve the same height for offscreen entries so deleting a row keeps the next one under the pointer.
// Measure just the summary, never the expanded scoreboard. No per-row layout reads.
const histFit = new ResizeObserver((all) => {
  const row = all.find(x => x.borderBoxSize[0].blockSize && !x.target.parentElement?.classList.contains('open'));
  if (!row) return;
  const high = row.borderBoxSize[0].blockSize + 2; // card border
  const list = row.target.closest('[data-tk-histlist]');
  if (!list || list._tkHigh === high) return;
  list._tkHigh = high;
  requestAnimationFrame(() => list.style.setProperty('--tkh-h', `${high}px`));
});
const HIST_DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }), HIST_HOUR = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
function historyRow(e, item) {
  const card = document.createElement('div');
  card.className = 'tkh-card';
  const look = resultLook(e);
  card.style.setProperty('--tkh-c', look.color);
  card.style.setProperty('--tkh-bg', look.bg);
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
  row.innerHTML = `<div class="tkh-res">${look.text}</div>`
    + `<div class="tkh-match"><div class="tkh-info"><div class="tkh-map">${histEsc(String(e.map || 'Battle').trim())} ${histEsc(modeShort(e.mode))}</div>`
    + `<div class="tkh-sub">${type ? `<i>${histEsc(type)}</i><time>· ${when}</time>` : when}</div></div>`
    + (recorded ? `<button type="button" class="tkh-play" aria-label="Watch replay">${PLAY_ICON}REPLAY</button>` : '')
    + '</div>'
    + `<div class="tkh-score">${score}</div>`
    // (the five numbers in one group: columns of the row when it's wide, a line of their own when narrow)
    + '<div class="tkh-stats">'
    + stat('SCORE', me ? me.score : '–')
    + stat('K / D', me ? `${me.kills}<small> / </small>${me.deaths}` : '–')
    + stat('PLACE', e.place ? `#${e.place}<small> / ${e.of}</small>` : '–')
    + stat('CRYSTALS', me && me.cr != null ? `${CRYSTAL_ICON} ${me.cr.toLocaleString()}` : '–')
    + stat('TIME', fmtDur((e.end || e.start) - e.start))
    + '</div><button type="button" class="tkh-chev" aria-label="Scoreboard" aria-expanded="false">'
    + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></button>';
  const play = recorded ? row.querySelector('.tkh-play') : null;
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
  const expand = () => {
    card.append(historyBoard(e));
    card.classList.add('open');
    row.querySelector('.tkh-chev').setAttribute('aria-expanded', 'true');
  };
  row.addEventListener('click', () => {
    const wasOpen = hud._histExpanded.has(e.key);
    hud._histExpanded.clear();
    document.querySelectorAll('[data-tk-hist] .tkh-card.open').forEach((c) => {
      c.classList.remove('open');
      c.querySelector('.tkh-chev').setAttribute('aria-expanded', 'false');
      c.querySelector('.tkh-board')?.remove();
    });
    if (!wasOpen) { hud._histExpanded.add(e.key); expand(); histReveal(card.parentElement); }
  });
  card.append(row);
  // The bin stays in the same spot when armed and when the scoreboard opens.
  const del = document.createElement('button');
  del.type = 'button';
  del.className = 'tkh-del';
  del.innerHTML = TRASH_ICON;
  del.setAttribute('aria-label', 'Delete battle');
  const disarm = () => {
    if (!del.classList.contains('armed')) return;
    clearTimeout(del._t);
    del.classList.remove('armed');
    del.setAttribute('aria-label', 'Delete battle');
    del.innerHTML = TRASH_ICON;
  };
  del.addEventListener('click', async (ev) => {
    ev.stopPropagation();
    // (Shift + click: deleted at once)
    if (!del.classList.contains('armed') && !ev.shiftKey) {
      del.classList.add('armed');
      del.setAttribute('aria-label', 'Confirm delete battle');
      del.textContent = 'Sure?';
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
  row.append(del);
  histFit.observe(row);
  item.append(card);
  if (hud._histExpanded.has(e.key)) expand();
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
