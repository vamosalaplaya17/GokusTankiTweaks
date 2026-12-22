/**
 * The end screen: see-through (the battlefield stays visible; the table on a dark glass panel) and your
 * stats under the table. CSS by the game's own names (BattleKillBoardComponentStyle-tableContainer in the
 * battle's canvas container); setting endScreen (F8 > Extras).
 */
function myStatsPanel() {
  const on = settings.endScreen !== false;
  // The Tab observer calls this before the results' first paint. The :has()
  // rules for HUD descendants are costly even on pages with no results.
  const endHide = on && !!document.querySelector(RESULTS_SEL);
  let css = document.getElementById('tk-endscreen-css');
  if (endHide && !css) {
    css = document.createElement('style');
    css.id = 'tk-endscreen-css';
    // (the battle behind it stops being drawn when the results come; when the countdown runs out the game
    // clears it (white). So from the countdown's last second on (html[data-tk-endsolid]) the game's own results
    // screen as it is (his choice, after a copied picture of the battle didn't match). The game waits for
    // Continue there. Matchmaking's results have no countdown (the game shows Continue without one) and the battle
    // behind them goes white at some point too: there the game's own background stays, html[data-tk-endsee] = see-through
    // only while a countdown runs, 0.2.14)
    const root = 'html:not([data-tk-endsolid]) .BattleComponentStyle-canvasContainer > div:has(.BattleKillBoardComponentStyle-tableContainer)';
    const see = 'html[data-tk-endsee]:not([data-tk-endsolid]) .BattleComponentStyle-canvasContainer > div:has(.BattleKillBoardComponentStyle-tableContainer)';
    // (the table's box: as tall as its rows, not the game's fixed height: neither the box nor the table itself
    // stretched (both had it); with many the teams' rows scroll: endFit)
    css.textContent = `${see}, ${see} > div { background-color: transparent !important; background-image: none !important; }
${root} .BattleKillBoardComponentStyle-tableContainer { height: auto !important; min-height: 0 !important; max-height: none !important; overflow: visible !important;
  align-self: flex-start !important; flex: 0 0 auto !important;
  background: rgba(14,17,20,.97) !important; border-radius: .6em !important; padding: 4.6em .8em .6em !important; box-shadow: 0 .6em 2em rgba(0,0,0,.45) !important; }
${root} .BattleKillBoardComponentStyle-tableContainer table, ${root} .BattleKillBoardComponentStyle-tableContainer thead { height: auto !important; min-height: 0 !important; max-height: none !important; overflow: visible !important; }
/* (the table over the panel's full width: the game kept room on the right for its scroll bar, so the rows
   sat off-centre) */
${root} .BattleKillBoardComponentStyle-tableContainer table, ${root} .BattleKillBoardComponentStyle-tableContainer tbody,
${root} .BattleKillBoardComponentStyle-tableContainer thead { width: 100% !important; margin-left: 0 !important; margin-right: 0 !important;
  padding-right: 0 !important; scrollbar-gutter: auto !important; box-sizing: border-box !important; }
/* (the titles in the flow: the game's float (fixed) with room left above the rows; made relative only while scrolled, all
   rows jumped down by a title's height on the first bit of scrolling and the last one ended out of view, 0.2.25) */
${root} .BattleKillBoardComponentStyle-tableContainer table thead { position: relative !important; }
${root} .BattleKillBoardComponentStyle-tableContainer table thead + tbody { margin-top: .45em !important; }
/* (the teams' rows: so many at once (--tk-endshow: endFit), the bar in the panel's edge next to them. Also in the last second's own
   look of the game: its one body has a least height, three of them would push each other out) */
.BattleKillBoardComponentStyle-tableContainer table tbody { display: block !important; flex: 0 0 auto !important; height: auto !important; min-height: 0 !important;
  max-height: calc(${END_ROW}em * var(--tk-endshow, 12) - .3125em + 1px) !important; overflow: hidden auto !important; overscroll-behavior: contain; scrollbar-width: auto !important; scrollbar-color: auto !important; }
/* (everybody in view: nothing to scroll. The browser counts a pixel more than the rows are tall, enough for a bar, 0.3.1) */
.BattleKillBoardComponentStyle-tableContainer table tbody[data-tk-all] { max-height: none !important; overflow: hidden !important; }
.BattleKillBoardComponentStyle-tableContainer table tbody ~ tbody { margin-top: 0 !important; }
${root} .BattleKillBoardComponentStyle-tableContainer table tbody { width: calc(100% + .6em) !important; margin-right: -.6em !important; }
${root} .BattleKillBoardComponentStyle-tableContainer table tbody tr { width: 71.25em !important; }
.BattleKillBoardComponentStyle-tableContainer table tbody::-webkit-scrollbar { width: .35em; }
.BattleKillBoardComponentStyle-tableContainer table tbody::-webkit-scrollbar-track { background: rgba(255,255,255,.12); border: 0; border-radius: .2em; }
.BattleKillBoardComponentStyle-tableContainer table tbody::-webkit-scrollbar-thumb { background: rgb(188,188,188); border-radius: .2em; }
/* Keep the game's result until the replacement has the player's score. */
html:not([data-tk-endsolid]) body:has(> [data-tk-endbar]) .BattleResultHeaderComponentStyle-accountTeams { visibility: hidden !important; }
/* Wrap whole groups first, then individual stats for unusually long breakdowns.
   The single-line divider from history would sit on its own between lines. */
[data-tk-mystats] { flex-wrap: wrap; gap: .8em 3em; }
[data-tk-mystats] > span:empty { display: none !important; }
[data-tk-mystats] > span:first-child { flex-wrap: wrap; justify-content: center; row-gap: .8em !important; }
/* the ESC / SPACE buttons: the panel's dark glass behind them (a layer under the game's own look) */
${root} [class*="BattleResultNavigationComponentStyle-button"] { position: relative; isolation: isolate; }
${root} [class*="BattleResultNavigationComponentStyle-button"]::before { content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  border-radius: inherit; background: rgba(3,14,22,.8); box-shadow: 0 .6em 2em rgba(0,0,0,.45); }
/* (Continue while it can be pressed: green, as the game's own; once pressed the game makes it
   disabledButtonWithTimer: that dims, so the difference shows on the dark glass too) */
${root} .BattleResultNavigationComponentStyle-buttonNextWithTimer::before { background: linear-gradient(rgba(118,255,51,.24), rgba(118,255,51,.1)), rgba(3,14,22,.85);
  box-shadow: inset 0 0 0 1px rgba(118,255,51,.6), 0 .6em 2em rgba(0,0,0,.45); animation: tkEndGlow 2.2s ease-in-out infinite; }
/* (a slow, soft green glow that comes and goes: Continue waits for you) */
@keyframes tkEndGlow {
  0%, 100% { box-shadow: inset 0 0 0 1px rgba(118,255,51,.5), 0 0 0 0 rgba(118,255,51,0), 0 .6em 2em rgba(0,0,0,.45); }
  50% { box-shadow: inset 0 0 0 2px rgba(118,255,51,.95), 0 0 1.6em .3em rgba(118,255,51,.6), 0 .6em 2em rgba(0,0,0,.45); }
}
${root} .BattleResultNavigationComponentStyle-disabledButtonWithTimer { opacity: .5; }
/* the battle HUD under the results (patch endChat): only its chat and chat log show (your layout); above the
   results, but its hidden parts take no clicks. In the last second (the game's own look) none of it. */
.BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer,
.BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer * { visibility: hidden !important; }
html:not([data-tk-endsolid]) .BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer [class*="ChatComponentStyle-"],
html:not([data-tk-endsolid]) .BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer [class*="ChatComponentStyle-"] * { visibility: visible !important; }
.BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer { z-index: 5 !important; }
/* (the HUD's VICTORY / DEFEAT banner with its dark layer sits outside its container: not over the results) */
.BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) [class*="BattleFinishStyle-"] { display: none !important; }
/* (the client's own end screen parts go in the same frame as the game's results table: the timer that removes them
   came up to a tick later, e.g. leaving before the next round) */
body:not(:has(.BattleKillBoardComponentStyle-tableContainer)) :is([data-tk-mystats], [data-tk-endbar], [data-tk-camreset], [data-tk-endshot], [data-tk-endkeep], [data-tk-shotnote]) { display: none !important; }
/* The fixed header and footer sit outside the game's shaded modal layer. */
html[data-tk-endhalt]:not([data-tk-taking-shot]) :is([data-tk-mystats], [data-tk-endbar]) { filter: brightness(.5) !important; }
html[data-tk-endhalt]:not([data-tk-taking-shot]) [data-tk-mystats][data-tk-covered] { visibility: hidden !important; }
html[data-tk-endhalt] [data-tk-camreset] { visibility: hidden !important; }
/* (GS: digits of one width where the font has them; the numbers' right edges are lined up by gsAlign()) */
.BattleKillBoardComponentStyle-col2 > span[class*="GearScoreStyle-"] { font-variant-numeric: tabular-nums; }`;
    (document.head || document.documentElement).append(css);
  } else if (!endHide && css) css.remove();
  // the countdown on the "next" button: from its last second on the game's own look
  const cd = document.querySelector('.BattleResultNavigationComponentStyle-buttonWithTimer');
  const secs = cd ? parseInt(cd.textContent.replace(/\D+/g, ''), 10) : NaN;
  const solid = on && !Number.isNaN(secs) && secs <= 1;
  const docEl = document.documentElement;
  if (solid !== docEl.hasAttribute('data-tk-endsolid')) docEl.toggleAttribute('data-tk-endsolid', solid);
  const see = on && !Number.isNaN(secs) && secs > 1;
  if (see !== docEl.hasAttribute('data-tk-endsee')) docEl.toggleAttribute('data-tk-endsee', see);
  // (the game's own results look from here on: the hidden HUD (its key) comes back, all of it, for the next round)
  if (solid && hud._allHidden) hudToggleAll(false);
  let box = document.querySelector('[data-tk-mystats]');
  const results = document.querySelector('.BattleKillBoardComponentStyle-tableContainer');
  hud._endHalt = results && endHaltNotice();
  const halt = !!hud._endHalt;
  if (halt !== docEl.hasAttribute('data-tk-endhalt')) docEl.toggleAttribute('data-tk-endhalt', halt);
  if (halt && orbitTurning()) orbitPause();
  const table = on && !solid && results;
  if (results) { try { resultTableUpdate(results); } catch (e) { hud.warn('result columns', e); } }
  // the HUD's canvas parts (radar, scoreboard, supplies ...) away while the results are up (hidNow); the radar,
  // scoreboard and fund are only laid out when the HUD is built: one rebuild as the results come
  if (endHide !== !!hud._endHide) {
    hud._endHide = endHide;
    applyCss();
    try { hud.applyVisibility('ownBars'); } catch (e) { /* not there */ }
    // (and again when they go: the next round may keep this HUD, its radar / scoreboard laid out hidden)
    try { hud.requestRebuild(); } catch (e) { hud.warn('end screen rebuild', e); }
  }
  try { endBar(on && !solid); } catch (e) { hud.warn('end screen bar', e); }
  try { if (on) gsAlign(); } catch (e) { hud.warn('end screen GS', e); }
  try { legacyEndTick(); } catch (e) { hud.warn('legacy end screen', e); }
  const s = hud._myEnd !== undefined ? hud._myEnd : hud._my; // (_myEnd: the replay window, as counted in the battle)
  const r = table && table.getBoundingClientRect();
  const docEl2 = document.documentElement;
  if (!table || !s || !r.width) {
    if (box) box.remove();
    docEl2.removeAttribute('data-tk-mystatson');
    endBoxCorners(null);
    if (r?.width) endFit(table);
    return;
  }
  if (!box) {
    box = document.createElement('div');
    box.setAttribute('data-tk-mystats', '');
    // (the results panel's footer: right under it, as wide, the same glass, a thin line between; the panel's bottom
    // corners square while it's there: html[data-tk-mystatson])
    box.style.cssText = 'position:fixed;z-index:2147480000;display:flex;align-items:center;justify-content:center;box-sizing:border-box;padding:.75em 1.6em;'
      + 'border-radius:0 0 .6em .6em;background:rgba(14,17,20,.97);border-top:1px solid rgba(191,213,255,.14);box-shadow:0 .9em 2em rgba(0,0,0,.45);color:#fff;pointer-events:none;'
      + 'font-family:BaseFontMedium,FallbackFontMedium,RubikRegular,sans-serif;white-space:nowrap';
    document.body.append(box);
  }
  // the results box (the table container itself, rounded 0.6em all round) squares its bottom corners while the stats sit
  // under it: set on the element (inline, important; a stylesheet rule didn't win, 0.2.8), taken off with the stats
  if (hud._sqEl !== table) { endBoxCorners(null); hud._sqEl = table; }
  for (const c of ['border-bottom-left-radius', 'border-bottom-right-radius']) {
    if (table.style.getPropertyValue(c) !== '0px' || table.style.getPropertyPriority(c) !== 'important') table.style.setProperty(c, '0px', 'important');
  }
  if (!docEl2.hasAttribute('data-tk-mystatson')) docEl2.setAttribute('data-tk-mystatson', '');
  const html = myStatsHtml(s);
  if (box._html !== html) { box._html = html; box.innerHTML = html; }
  // right under the panel, as wide as it, in the table's text size
  const fs = `${parseFloat(getComputedStyle(table).fontSize) || 16}px`;
  const want = { fontSize: fs, left: `${Math.round(r.left)}px`, top: `${Math.round(r.bottom)}px`, width: `${Math.round(r.width)}px` };
  // (the game draws the battle chat log over its results: the footer goes under it the same way, the part under the
  // chat log cut away (his find: the footer lay over the chat log). The footer sits on top of the page, so: clipped)
  for (const k in want) if (box.style[k] !== want[k]) box.style[k] = want[k];
  // Measure after wrapping, before the footer and buttons follow the table's new bottom.
  endFit(table);
  // (the chat log cut-out and the panel's look every frame while it's up: on the 250 ms tick it lay over the chat log
  // sliding in for a moment, and kept its colour while the game faded / dimmed the results, his find)
  box._table = table;
  if (!box._follow) {
    const step = () => {
      if (!box.isConnected) { box._follow = 0; return; }
      try { endFooterFollow(box); } catch (e) { /* next frame */ }
      box._follow = requestAnimationFrame(step);
    };
    box._follow = requestAnimationFrame(step);
  }
  endFooterFollow(box);
}
/** The end screen footer's per-frame part: the chat log's cut-out (endUnderChat) and the results panel's opacity /
 * filter (what the game puts on it or its parents) copied. */
function endFooterFollow(box) {
  const table = box._table;
  if (!table || !table.isConnected) return;
  const r = table.getBoundingClientRect();
  const footer = { left: r.left, right: r.right, width: r.width, top: r.bottom, bottom: r.bottom + box.offsetHeight };
  const clip = endUnderChat(footer);
  // The fixed stats strip can cross the countdown on short scoreboards.
  const notice = hud._endHalt?.getBoundingClientRect();
  const covered = !!notice && footer.top < notice.bottom && footer.bottom > notice.top
    && footer.left < notice.right && footer.right > notice.left;
  if (covered !== box.hasAttribute('data-tk-covered')) box.toggleAttribute('data-tk-covered', covered);
  let op = 1, filter = '';
  for (let n = table; n && n !== document.body && n.nodeType === 1; n = n.parentElement) {
    const cs = getComputedStyle(n);
    op *= parseFloat(cs.opacity) || (cs.opacity === '0' ? 0 : 1);
    if (!filter && cs.filter && cs.filter !== 'none') filter = cs.filter;
  }
  const o = op >= 0.999 ? '' : String(Math.round(op * 1000) / 1000);
  // (and its place: the table's height can change between two ticks)
  const top = `${Math.round(r.bottom)}px`;
  if (r.width && box.style.top !== top) box.style.top = top;
  if (box.style.clipPath !== clip) box.style.clipPath = clip;
  if (box.style.opacity !== o) box.style.opacity = o;
  if (box.style.filter !== filter) box.style.filter = filter;
  endShotPlace(table, undefined, { opacity: o, filter }, notice);
}
/** clip-path for a client part of the end screen so the battle chat log (a game window drawn over the results) stays on
 * top of it: the side the chat log covers cut away; '' = nothing over it. */
function endUnderChat(b) {
  if (!b || !b.width) return '';
  let cut = '';
  for (const w of document.querySelectorAll('.ChatComponentStyle-chatWindow')) {
    const c = w.getBoundingClientRect();
    if (!c.width || !c.height || c.left >= b.right || c.right <= b.left || c.top >= b.bottom || c.bottom <= b.top) continue;
    const st = getComputedStyle(w);
    if (st.visibility === 'hidden' || +st.opacity === 0) continue;
    // (from the side it comes in from: a chat log on the right cuts the right end, on the left the left)
    cut = c.left + c.width / 2 >= b.left + b.width / 2
      ? `inset(-3em ${Math.max(0, Math.round(b.right - c.left))}px -3em -3em)`
      : `inset(-3em -3em -3em ${Math.max(0, Math.round(c.right - b.left))}px)`;
  }
  return cut;
}
// the stats' icons (line drawings in currentColor, the size of the text)
const END_ICON = {
  dealt: '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>',
  taken: '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M12 3l8 3v6c0 4.6-3.3 7.8-8 9-4.7-1.2-8-4.4-8-9V6z"/></svg>',
  healed: '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v9M7.5 12h9"/></svg>',
  dist: '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="18" r="2.2"/><path d="M8 17.2c4-1 2-5.2 6-6.4s3.6-4 3.6-4"/><path d="M15.2 4.6 18 3.8l.6 2.9"/></svg>',
};
/** Your stats of a round as a strip (the end screen's footer, the match history): stats with icons | supplies used. */
/*
 * A hit of yours on an enemy (multi-hits): damage, not a heal (the indicator's type: DAMAGE / HEAL / DEBUG_INFO), and the
 * target not a teammate: its player id (a Kotlin Long somewhere in the target object; looked for by value among the
 * battle's players) on another team than yours, or no teams (DM). Not found: counted (an enemy, as far as can be told).
 */
let myHitPl = null, myHitPlAt = 0;
function myHitEnemy(d, f) {
  if (f.type && d[f.type] != null && String(d[f.type]) !== 'DAMAGE') return false;
  let t = null;
  try { t = f.target && typeof d[f.target] === 'function' ? d[f.target]() : null; } catch (e) { t = null; }
  if (!t) return true;
  const now = Date.now();
  if (!myHitPl || now - myHitPlAt > 1000) {
    myHitPlAt = now;
    myHitPl = null;
    try {
      const nav = window.__tkNav, store = hud._store || lobbyStore();
      const snap = nav && nav.matchSnap && store ? nav.matchSnap(store) : null;
      if (snap && snap.players) {
        const byId = new Map(snap.players.map((p) => [longHex(p.id), p]));
        const meObj = nav.me ? nav.me(store) : null;
        const me = meObj ? byId.get(longHex(meObj.id)) : null;
        myHitPl = { byId, team: me ? String(me.team) : null };
      }
    } catch (e) { myHitPl = null; }
  }
  if (!myHitPl) return true;
  // the target's player: the first value in it (own fields, one level down) that is a player's id
  let p = null;
  const look = (o, deep) => {
    if (!o || typeof o !== 'object') return;
    for (const v of Object.values(o)) {
      if (p) return;
      const h = longHex(v);
      if (h && myHitPl.byId.has(h)) { p = myHitPl.byId.get(h); return; }
      if (deep && v && typeof v === 'object' && !Array.isArray(v)) look(v, false);
    }
  };
  look(t, true);
  // (checked 2026-11-28 in a Railgun CTF battle: the target's player is found by its id, team against yours)
  if (!p) return true;
  const team = String(p.team);
  return !myHitPl.team || !/^TEAM_[AB]$/.test(myHitPl.team) || team !== myHitPl.team;
}
const MULTI_NAME = { 2: 'Double', 3: 'Triple', 4: 'Quadruple', 5: 'Quintuple' };
function myStatsHtml(s) {
  // a stat: its small title, under it an icon (the supplies' style) and the number; a 0 dimmed (it says nothing)
  const DIM = 'rgba(255,255,255,.4)';
  const item = (label, icon, value, zero, sub) => `<span style="display:flex;flex-direction:column;align-items:center;gap:.25em">`
    + `<span style="font-size:.68em;letter-spacing:.08em;color:rgba(191,213,255,.75)">${label}</span>`
    + `<span style="display:flex;align-items:center;gap:.4em"><span style="display:flex;width:1.05em;height:1.05em;color:${zero ? 'rgba(191,213,255,.35)' : 'rgba(191,213,255,.85)'}">${icon}</span>`
    + `<span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.15em;${zero ? `color:${DIM}` : ''}">${value}</span>`
    + `${sub ? `<small style="font-size:.7em;color:rgba(255,255,255,.55)">${sub}</small>` : ''}</span></span>`;
  // (health restored only once you got some back; the supplies once one was used: then all five, 0s too, and gold
  // box, nuclear energy, grenade if they were used)
  const dealt = Math.round(s.dealt || 0), taken = Math.round(s.taken || 0), healed = Math.round(s.healed || 0);
  const stats = item('DAMAGE DEALT', END_ICON.dealt, fmtNum(dealt), !dealt, s.hits ? `${s.hits} hits${s.crits ? ` · ${s.crits} crits` : ''}` : '')
    + item('DAMAGE TAKEN', END_ICON.taken, fmtNum(taken), !taken)
    + (healed > 0 ? item('HEALTH RESTORED', END_ICON.healed, fmtNum(healed), false) : '')
    // (multi-hits, once there are any: how many shots hit several enemies, under it how many of each)
    + (() => {
      const m = s.multi || {};
      const ks = Object.keys(m).map(Number).filter((k) => k >= 2 && m[k] > 0).sort((a, b) => a - b);
      if (!ks.length) return '';
      const total = ks.reduce((n, k) => n + m[k], 0);
      // (names up to 5 (double ... quintuple), from 6 on the number ("1 7-hit", "2 12-hits"); at most 4 kinds in the
      // line: with more, the first three and the biggest one ("best 39-hit"), 0.2.15, his wish: up to 39 enemies a shot)
      const one = (k) => `${m[k]} ${MULTI_NAME[k] ? MULTI_NAME[k].toLowerCase() : `${k}-hit`}${m[k] > 1 ? 's' : ''}`;
      const big = ks[ks.length - 1];
      const sub = ks.length <= 4 ? ks.map(one).join(' · ') : `${ks.slice(0, 3).map(one).join(' · ')} · best ${MULTI_NAME[big] ? MULTI_NAME[big].toLowerCase() : `${big}-hit`}`;
      return item('MULTI-HITS', END_ICON.dealt, fmtNum(total), false, sub);
    })()
    + item('DISTANCE', END_ICON.dist, fmtDist(s.dist), Math.round((s.dist || 0) / UNITS_PER_M) === 0);
  const sup = s.sup || {};
  let supGroup = '';
  if (Object.values(sup).some((n) => n > 0)) {
    const pics = supplyPics();
    const one = (t) => {
      const n = sup[t] || 0;
      const pic = pics[t] ? `<span style="width:1.55em;height:1.55em;background:url(&quot;${pics[t]}&quot;) center/contain no-repeat;${n ? '' : 'opacity:.4'}"></span>`
        : `<span style="font-size:.7em;letter-spacing:.06em;color:rgba(191,213,255,.75)">${SUP_LABEL[t].toUpperCase()}</span>`;
      return `<span style="display:flex;align-items:center;gap:.35em">${pic}`
        + `<span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.1em;${n ? '' : `color:${DIM}`}">${n}</span></span>`;
    };
    // (a thin upright line between the stats and the supplies)
    supGroup = '<span style="align-self:stretch;width:1px;background:rgba(191,213,255,.16)"></span>'
      + `<span style="display:flex;flex-direction:column;align-items:center;gap:.3em"><span style="font-size:.68em;letter-spacing:.08em;color:rgba(191,213,255,.75)">SUPPLIES USED</span>`
      + `<span style="display:flex;gap:1.1em;align-items:center">${[...SUP_TYPES, ...SUP_EXTRA.filter((t) => sup[t] > 0)].map(one).join('')}</span></span>`;
  }
  return `<span style="display:flex;gap:1.8em;align-items:center">${stats}</span>${supGroup}`;
}
/*
 * The battle chat on the end screen (patch endChat): when its input opens, the game adds a window click
 * listener that closes it for any click outside the input, during the very click that opened it (so it
 * closed right away). Clicks and presses in that chat stop before the window. (Outside it they close it, as
 * in the game.)
 */
// (the end screen: the results table is up; the chat there is the HUD's own, under the results)
const endScreenUp = () => !!document.querySelector(RESULTS_SEL);
const isEndChat = (t) => {
  const c = t && t.closest && t.closest('.BattleChatComponentStyle-rootDesktop');
  return !!c && endScreenUp();
};
for (const type of ['click', 'pointerdown', 'mousedown']) document.addEventListener(type, (e) => { if (isEndChat(e.target)) e.stopPropagation(); });
// (Enter opens the chat on its keydown and moves the focus into the chat's input; without a cancelled default
// the browser then sends that Enter's keypress into the input. In a battle the battle's controls cancel it;
// on the end screen they're off: cancelled here, only for an Enter not typed into a text field.)
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.defaultPrevented || settings.endScreen === false) return;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (document.querySelector('.BattleChatComponentStyle-rootDesktop') && endScreenUp()) e.preventDefault();
}, true);
/** The results box's bottom corners back to the game's (round) when the stats footer goes. */
function endBoxCorners(el) {
  const t = hud._sqEl;
  if (t && t !== el) { t.style.removeProperty('border-bottom-left-radius'); t.style.removeProperty('border-bottom-right-radius'); }
  hud._sqEl = el;
}
/*
 * Look around on the end screen (setting endCamera, patch endCamera): Alt + click on the battlefield turns the camera
 * around your tank with the mouse (wheel: closer / further) while Alt is held. Letting go of Alt only stops the turning:
 * the view stays, and a "Reset camera" button (bottom centre) hands the camera back to the game (it snaps back to its
 * own view); Alt + click again turns on from where it is. Gone by itself with the end screen. The game's camera keeps
 * running underneath: every frame, after it wrote its position / rotation, orbitFrame overwrites them (Euler x = pitch,
 * z = yaw, as the engine's own look-at helper writes them). The orbit starts exactly at the game's view: its centre is
 * the point on the view line nearest your tank. Mouse events are kept from the game while turning (the turret stays as
 * it is). The pointer is locked while turning (endless turning, no screen edge): the game's input only resets its own
 * mouse state on a pointer lock change (onPointerLockChange: buttons released, mouse look 0; nothing opens) and its
 * mouse listeners sit on the canvas, behind the window capture here. Without the lock (refused) plain movement works.
 */
const ORBIT_SPEED = 0.005; // radians per mouse pixel
function orbitAllowed() {
  return settings.endCamera !== false && settings.endScreen !== false && Array.isArray(window.__tkVec) && endScreenUp()
    && !document.documentElement.hasAttribute('data-tk-endsolid') && !document.documentElement.hasAttribute('data-tk-endhalt');
}
/** Turning starts (Alt + click): a new orbit, or the kept one turns on. */
function orbitStart() {
  if (!hud._orbit) hud._orbit = { init: false, da: 0, de: 0, zoom: 1, n: 0 };
  hud._orbit.on = true;
  document.documentElement.setAttribute('data-tk-orbit', '');
  orbitButton(false);
  try {
    const p = document.body.requestPointerLock();
    if (p && p.catch) p.catch(() => {});
  } catch (e) { /* plain movement then */ }
}
/** Turning stops (Alt let go): the view stays, the reset button shows. */
function orbitPause() {
  const o = hud._orbit;
  if (!o || !o.on) return;
  o.on = false;
  document.documentElement.removeAttribute('data-tk-orbit');
  if (document.pointerLockElement === document.body) document.exitPointerLock();
  orbitButton(true);
}
/** Camera back to the game (reset button, end screen gone, switched off). */
function orbitStop() {
  if (!hud._orbit) return;
  orbitPause();
  hud._orbit = null;
  orbitButton(false);
}
function orbitButton(show) {
  let b = document.querySelector('[data-tk-camreset]');
  if (!show) { if (b) { clearInterval(b._tkCheck); b.remove(); } return; }
  if (b) return;
  // (a div, not a button: a focused button would take the Space key, which is the end screen's Continue)
  b = document.createElement('div');
  b.setAttribute('data-tk-camreset', '');
  b.textContent = 'Reset camera';
  b.style.cssText = 'position:fixed;left:50%;bottom:4%;transform:translateX(-50%);z-index:2147483000;padding:.55em 1.3em;'
    + 'font:14px RubikRegular,sans-serif;color:#fff;background:rgba(14,24,34,.78);border:1px solid rgba(255,255,255,.18);'
    + 'border-radius:6px;cursor:pointer;user-select:none;transition:background .15s,border-color .15s';
  b.addEventListener('mouseenter', () => { b.style.background = 'rgba(30,52,70,.9)'; b.style.borderColor = 'rgba(118,255,51,.7)'; });
  b.addEventListener('mouseleave', () => { b.style.background = 'rgba(14,24,34,.78)'; b.style.borderColor = 'rgba(255,255,255,.18)'; });
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click']) b.addEventListener(type, (e) => e.stopPropagation());
  b.addEventListener('click', () => orbitStop());
  // (gone with the end screen even when the game stops drawing frames, e.g. once the countdown ends)
  b._tkCheck = setInterval(() => { if (!orbitAllowed()) orbitStop(); }, 500);
  document.body.append(b);
}
function orbitFrame(pos, rot) {
  const o = hud._orbit;
  const [X, Y, Z] = window.__tkVec || [];
  if (!X || ((o.n++ % 30) === 0 && !orbitAllowed())) { orbitStop(); return; }
  if (!o.init) {
    const pitch = rot[X], yaw = rot[Z];
    const d = [-Math.sin(yaw) * Math.cos(pitch), Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch)];
    const p0 = [pos[X], pos[Y], pos[Z]];
    if (![...p0, pitch, yaw].every(Number.isFinite)) { orbitStop(); return; }
    let tank = null;
    try { tank = typeof window.__tkPos === 'function' ? myVec(window.__tkPos()) : null; } catch (e) { tank = null; }
    let dist = 600;
    if (tank) {
      const along = (tank[0] - p0[0]) * d[0] + (tank[1] - p0[1]) * d[1] + (tank[2] - p0[2]) * d[2];
      if (along > 150 && along < 5000) dist = along;
    }
    Object.assign(o, { pivot: p0.map((v, i) => v + d[i] * dist), r: dist, e: -pitch, a: Math.PI - yaw, init: true });
  }
  o.a += o.da;
  o.e = Math.min(1.45, Math.max(-0.15, o.e + o.de));
  o.r = Math.min(5000, Math.max(150, o.r * o.zoom));
  o.da = 0; o.de = 0; o.zoom = 1;
  const ce = Math.cos(o.e);
  pos[X] = o.pivot[0] + o.r * ce * Math.sin(o.a);
  pos[Y] = o.pivot[1] + o.r * ce * Math.cos(o.a);
  pos[Z] = o.pivot[2] + o.r * Math.sin(o.e);
  rot[X] = -o.e;
  rot[Y] = 0;
  rot[Z] = Math.PI - o.a;
}
const orbitTurning = () => !!(hud._orbit && hud._orbit.on);
const orbitSwallow = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
window.addEventListener('pointerdown', (e) => {
  if (orbitTurning()) { orbitSwallow(e); return; }
  if (!e.altKey || e.button !== 0 || !orbitAllowed()) return;
  const t = e.target;
  if (t && t.closest && t.closest('.BattleKillBoardComponentStyle-tableContainer, [data-tk-mystats], [data-tk-camreset], [class*="ChatComponentStyle-"], button, input, textarea, a, #tk-hud-ui')) return;
  if (t && t.nodeType === 1 && getComputedStyle(t).cursor === 'pointer') return;
  orbitSwallow(e);
  orbitStart();
}, true);
for (const type of ['mousedown', 'mouseup', 'pointerup', 'click', 'dblclick', 'contextmenu', 'pointermove']) {
  window.addEventListener(type, (e) => { if (orbitTurning()) orbitSwallow(e); }, true);
}
window.addEventListener('mousemove', (e) => {
  if (!orbitTurning()) return;
  if (!e.altKey) { orbitPause(); return; } // (Alt let go while another window had the focus)
  orbitSwallow(e);
  hud._orbit.da -= e.movementX * ORBIT_SPEED;
  hud._orbit.de += e.movementY * ORBIT_SPEED;
}, true);
window.addEventListener('wheel', (e) => {
  if (!orbitTurning()) return;
  orbitSwallow(e);
  hud._orbit.zoom *= Math.pow(1.0015, e.deltaY);
}, { capture: true, passive: false });
window.addEventListener('keyup', (e) => { if (e.key === 'Alt' && orbitTurning()) { orbitSwallow(e); orbitPause(); } }, true);
window.addEventListener('blur', orbitPause);
// (diagnostic, for hud-log.txt: errors of the page around the end of a battle (the next round didn't show
// in 0.1.173): the first 25 of a session, with where they happened)
let pageErrors = 0;
const logPageError = (what, err, where) => {
  if (pageErrors >= 25) return;
  pageErrors++;
  const stack = err && err.stack ? String(err.stack).split('\n').slice(0, 4).join(' | ') : '';
  ipcRenderer.send('tk:log', `page error (${what}): ${String((err && err.message) || err).slice(0, 200)}${where ? ` @ ${where}` : ''}${stack ? ` :: ${stack.slice(0, 500)}` : ''}`);
};
window.addEventListener('error', (e) => logPageError('error', e.error || e.message, e.filename ? `${String(e.filename).split('/').pop()}:${e.lineno}:${e.colno}` : ''));
window.addEventListener('unhandledrejection', (e) => logPageError('promise', e.reason, ''));
/*
 * The end screen's info strip, in the empty space at the top of the results panel (above the column titles):
 * left the map with its mode and under it the battle's type (Railgun Master, Matchmaking ...), in the middle the result with
 * the score (instead of the game's VICTORY header, hidden), right the battle's duration (the battle timer:
 * from when you joined to the round's end).
 */
/*
 * End screen GS column (0.2.17, his find: still off with 0.2.16's CSS width): the numbers' right edges lined up. Measured,
 * not guessed: from 9 999 on the game draws the number in another style (bestGS: gradient text, its own font class) plus
 * a blurred copy as its glow (a second span), and a fixed width didn't fit that. Each cell's number (and its glow) is
 * moved with `translate` so its right edge sits where the widest number's would, centred in the column: the table's own
 * layout is untouched. Layout values only (offsetLeft / offsetWidth: a translate doesn't change them).
 */
function gsAlign() {
  const cells = document.querySelectorAll('.BattleKillBoardComponentStyle-tableContainer td.BattleKillBoardComponentStyle-col2');
  if (!cells.length) return;
  const rows = [];
  let widest = 0;
  for (const td of cells) {
    const spans = [...td.children].filter((x) => x.tagName === 'SPAN' && /GearScoreStyle-/.test(x.className));
    const main = spans.find((x) => !/bestGsLight/.test(x.className)) || spans[0];
    if (!main || !main.offsetWidth) continue;
    const mr = main.getBoundingClientRect();
    rows.push({ tr: td.getBoundingClientRect(), mr, had: parseFloat(main.style.translate) || 0, spans });
    if (mr.width > widest) widest = mr.width;
  }
  for (const { tr, mr, had, spans } of rows) {
    // (where the right edge goes: the widest number centred in the cell; on screen, minus the shift it has already)
    const want = tr.left + (tr.width + widest) / 2;
    const dx = Math.round((want - (mr.right - had)) * 10) / 10;
    const v = Math.abs(dx) < 0.3 ? '' : `${dx}px`;
    for (const s of spans) if (s.style.translate !== v) s.style.translate = v;
  }
}
function endBar(show) {
  let bar = document.querySelector('[data-tk-endbar]');
  const table = show && document.querySelector('.BattleKillBoardComponentStyle-tableContainer');
  const thead = table && table.querySelector('thead');
  const nav = window.__tkNav, store = lobbyStore();
  let s = null;
  try { if (thead && nav && nav.matchSnap && store) s = nav.matchSnap(store); } catch (e) { s = null; }
  const me = s?.players?.find((p) => p.me);
  // DM also has two team score fields set to zero. Use the actual roster.
  const teamMode = !!me && s.players.some((p) => p.team === 'TEAM_A' || p.team === 'TEAM_B');
  if (!me || (teamMode && (me.team !== 'TEAM_A' && me.team !== 'TEAM_B' || !s.teams))) {
    if (bar) bar.remove();
    return;
  }
  if (!bar) {
    bar = document.createElement('div');
    bar.setAttribute('data-tk-endbar', '');
    bar.style.cssText = 'position:fixed;z-index:2147480000;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;box-sizing:border-box;'
      + 'pointer-events:none;color:#fff;font-family:BaseFontMedium,FallbackFontMedium,RubikRegular,sans-serif;white-space:nowrap';
    document.body.append(bar);
  }
  // the battle: its name (the map's if it has none), under it mode / format / the map when the name isn't it
  // (top: the map with its mode, "Island CTF"; under it the battle's type: "Railgun Master", Matchmaking ...
  // A battle its creator named himself (a name not starting with the map's): that name on top, the map with
  // its mode and the type under it. Default names start with the map's name: not shown twice)
  const map = String(s.mapShort || s.map || '').trim();
  const mapMode = [map || 'Battle', modeShort(s.mode)].filter(Boolean).join(' ');
  const type = s.mm ? 'Matchmaking' : s.formatName && s.formatId !== 'NO_FORMAT' ? String(s.formatName) : '';
  const custom = String(s.custom || '').trim();
  const own = custom && map && !custom.toLowerCase().startsWith(map.toLowerCase()) ? custom : '';
  const name = own || mapMode;
  const sub = own ? [mapMode, type].filter(Boolean).join(' · ') : type;
  // Prefer the saved finish. Otherwise keep the first result for this table
  // so players leaving during the countdown don't change the standings.
  const m = hud._match;
  const final = m?.result && !m._continued && m.id === longHex(s.battle) && m.place && m.of ? m : null;
  if (bar._table !== table || !s.done) { bar._table = table; bar._placing = null; }
  const { place, of } = hud._placingEnd || final || bar._placing || matchPlacing(s.players, me, teamMode);
  if (s.done && !bar._placing) bar._placing = { place, of };
  const ts = s.teams || {};
  let res = '', col = '#fff', score = '';
  if (teamMode) {
    const a = kNum(ts.TEAM_A) || 0, b = kNum(ts.TEAM_B) || 0;
    const mine = me.team === 'TEAM_A' ? a : b, other = me.team === 'TEAM_A' ? b : a;
    res = mine > other ? 'VICTORY' : mine < other ? 'DEFEAT' : 'DRAW';
    col = mine > other ? 'rgb(118,255,51)' : mine < other ? 'rgb(255,102,102)' : '#fff';
    // (your team's number blue, the other's red, as the game's table draws the teams (yours always blue), 0.2.17, his
    // wish; ALFA / BRAVO colours before. Yours bright, the other's dimmed)
    // (Legacy Team Colors: ALFA red, BRAVO blue, 0.2.22, his wish; only here: the match history keeps yours blue)
    let legacy = false;
    try { legacy = !!(window.__tkTeamLegacy && window.__tkTeamLegacy()); } catch (e) { legacy = false; }
    const blue = (tm) => (legacy ? tm === 'TEAM_B' : me.team === tm);
    const n = (v, tm) => `<span style="color:${blue(tm) ? 'rgb(96,164,255)' : 'rgb(255,112,92)'};opacity:${me.team === tm ? 1 : 0.55}">${v}</span>`;
    score = `${n(a, 'TEAM_A')}<span style="color:rgba(255,255,255,.35);padding:0 .3em">:</span>${n(b, 'TEAM_B')}`;
  } else {
    res = `#${place} / ${of}`;
    col = place === 1 ? 'rgb(255,204,0)' : '#fff';
  }
  const t = hud._bt;
  const dur = t ? battleTimeText(t) : '–';
  const small = 'font-size:.72em;letter-spacing:.08em;color:rgba(191,213,255,.75);text-transform:uppercase';
  const detail = (label, value) => `<span style="display:flex;flex-direction:column;align-items:flex-end;gap:.15em"><span style="${small}">${label}</span>`
    + `<span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.15em;font-variant-numeric:tabular-nums">${value}</span></span>`;
  const html = `<span style="display:flex;flex-direction:column;gap:.15em;min-width:0"><span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.15em;overflow:hidden;text-overflow:ellipsis">${histEsc(name)}</span>`
    + `<span style="${small};overflow:hidden;text-overflow:ellipsis">${histEsc(sub)}</span></span>`
    + `<span style="display:flex;flex-direction:column;align-items:center;gap:.1em"><span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.6em;line-height:1.1;letter-spacing:.06em;color:${col}">${res}</span>`
    + `${score ? `<span style="font-family:BaseFontBold,FallbackFontBold,RubikRegular,sans-serif;font-size:1.9em;line-height:1.1;font-variant-numeric:tabular-nums">${score}</span>` : ''}</span>`
    + '<span style="display:flex;justify-content:flex-end;gap:2em">'
    + (teamMode ? detail('Team place', `#${place} / ${of}`) : '') + detail('Duration', dur) + '</span>';
  if (bar._html !== html) { bar._html = html; bar.innerHTML = html; }
  // in the panel's empty top (from its top edge to the column titles), with the table's side padding
  const r = table.getBoundingClientRect(), hr = thead.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(table).fontSize) || 16;
  const want = { left: `${Math.round(r.left + 1.2 * fs)}px`, width: `${Math.round(r.width - 2.4 * fs)}px`, top: `${Math.round(r.top + 0.8 * fs)}px`,
    height: `${Math.max(Math.round(2.6 * fs), Math.round(hr.top - r.top - 1.8 * fs))}px`, fontSize: `${fs}px` };
  for (const k in want) if (bar.style[k] !== want[k]) bar.style[k] = want[k];
  // (a part with something of the game over it, e.g. a friend's invitation box, goes unseen until it's gone: the strip
  // sits above the whole page, its duration stood on the invitation, 0.2.16, his find)
  const panel = table.closest('.BattleComponentStyle-canvasContainer > div') || table;
  const shade = hud._endHalt?.parentElement;
  for (const part of bar.children) {
    const pr = part.getBoundingClientRect();
    const pts = [[0.5, 0.5], [0.05, 0.1], [0.95, 0.1], [0.05, 0.9], [0.95, 0.9]];
    const hid = !!pr.width && pts.some(([x, y]) => {
      const point = { left: pr.left + pr.width * x, top: pr.top + pr.height * y, width: 0, height: 0 };
      const at = coverTarget(point);
      return at !== shade && !freeAt(panel, point, at);
    });
    const v = hid ? 'hidden' : '';
    if (part.style.visibility !== v) part.style.visibility = v;
  }
}
/*
 * Screenshot button (0.2.25, his wish; setting endShot): a square of the panel's glass with a camera, under the
 * results panel (its stats footer), just left of Save replay when present. A click saves a closer view of the results without the buttons to Pictures\Goku's Tanki Tweaks
 * (main.js tk:shot), named after the battle and the time. The button turns into a card with the picture (a click shows the file),
 * then back (0.3.0, his wish: the button flashed (gone while the file was written), the note beside it looked plain).
 * A div, not a button: a focused button would take Space, the end screen's Continue.
 */
const SHOT_SIZE = 2.6, SHOT_GAP = 0.6; // (em)
// A server halt can finish a battle and leave its results behind a blocking
// countdown. Only this specific notice should get the two local save actions.
function endHaltNotice() {
  const alert = document.querySelector('#modal-root .ServerHaltAlertComponentStyle-container');
  return alert?.getClientRects().length && getComputedStyle(alert).visibility !== 'hidden' ? alert : null;
}
const SHOT_ICON = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round">'
  + '<path d="M4 7h3l1.4-2.3A1.4 1.4 0 0 1 9.6 4h4.8a1.4 1.4 0 0 1 1.2.7L17 7h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/>'
  + '<circle cx="12" cy="13" r="4"/><circle cx="18.7" cy="10" r="1" stroke="none" fill="#91ff5b"/></svg>';
function endActionStyle() {
  if (document.getElementById('tk-shot-css')) return;
  const css = document.createElement('style');
  css.id = 'tk-shot-css';
  css.textContent = SHOT_CSS;
  (document.head || document.documentElement).append(css);
}
function endShotButton() {
  const halt = !!hud._endHalt;
  const results = (halt || !document.documentElement.hasAttribute('data-tk-endsolid')) && document.querySelector('.BattleKillBoardComponentStyle-tableContainer');
  const table = results && results.getBoundingClientRect().width ? results : null;
  const fs = table && Math.max(halt ? 13 : 0, parseFloat(getComputedStyle(table).fontSize) || 16);
  try { endKeepButton(table, halt, fs); } catch (e) { hud.warn('end screen save replay', e); }
  let b = document.querySelector('[data-tk-endshot]');
  if (!table || settings.endShot === false) {
    if (b) { b.remove(); shotCardGone(); }
    if (table) endShotPlace(table, null);
    return;
  }
  const fresh = !b;
  if (!b) {
    endActionStyle();
    b = document.createElement('div');
    b.setAttribute('data-tk-endshot', '');
    b.setAttribute('role', 'button');
    b.setAttribute('aria-label', 'Take screenshot');
    b.innerHTML = SHOT_ICON;
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup']) b.addEventListener(type, (e) => e.stopPropagation());
    b.addEventListener('click', (e) => { e.stopPropagation(); endShotTake(b); });
    floatTip(b, () => (b._busy ? '' : 'Take screenshot')); // (his wish)
    document.body.append(b);
  }
  if (b.style.fontSize !== `${fs}px`) b.style.fontSize = `${fs}px`;
  endShotPlace(table, b);
  // (as see-through as the panel from its first frame on)
  const foot = fresh && document.querySelector('[data-tk-mystats]');
  if (foot && foot._table) endFooterFollow(foot);
}
/** Lay out the actions from the right edge of the footer. The screenshot card grows to the left without moving Save replay. */
function endShotPlace(table, b = document.querySelector('[data-tk-endshot]'), look = null, notice = hud._endHalt?.getBoundingClientRect()) {
  const keep = document.querySelector('[data-tk-endkeep]');
  if (!b && !keep) return;
  const r = table.getBoundingClientRect();
  if (!r.width) return;
  const fs = parseFloat((keep || b).style.fontSize) || 16, size = SHOT_SIZE * fs;
  const foot = document.querySelector('[data-tk-mystats]');
  const gap = SHOT_GAP * fs, keepWidth = keep?.offsetWidth || 0;
  let edge = r.right, top = r.bottom + (foot ? foot.offsetHeight : 0) + gap;
  if (notice) {
    // Center the available buttons immediately below the message and timer.
    // A notice near the bottom leaves more room above it.
    const width = keepWidth + (b ? size : 0) + (keep && b ? gap : 0);
    edge = Math.min(innerWidth - 4, Math.max(width + 4, notice.left + (notice.width + width) / 2));
    top = notice.bottom + gap;
    if (top + (b ? 3.6 * fs : size) > innerHeight - 4) top = notice.top - gap - size;
  }
  top = Math.round(Math.max(4, Math.min(top, innerHeight - size - 4)));
  const fade = notice ? { opacity: '', filter: '' } : look || (foot ? {} : { opacity: '', filter: '' });
  const clip = rect => notice ? '' : endUnderChat(rect);
  const place = (el, right, width) => {
    const left = Math.round(right - width);
    const want = { left: `${left}px`, top: `${top}px`, clipPath: clip({ left, right: left + width, width, top, bottom: top + size }), ...fade };
    for (const k in want) if (el.style[k] !== want[k]) el.style[k] = want[k];
    return left;
  };
  const right = keep ? place(keep, edge, keepWidth) - gap : edge;
  if (!b) return;
  place(b, right, size);
  const c = shotCard && shotCard.el;
  if (!c || !c.isConnected) return;
  // Keep the right edge fixed even as the thumbnail loads and changes the card's width.
  const w = c.offsetWidth, h = c.offsetHeight;
  const ct = Math.min(notice && top < notice.top ? Math.round(top + size - h) : top, Math.round(innerHeight - h - 4));
  const at = { fontSize: `${fs}px`, right: `${innerWidth - right}px`, top: `${ct}px`, clipPath: clip({ left: right - w, right, width: w, top: ct, bottom: ct + h }) };
  if ('filter' in fade) at.filter = fade.filter;
  if ('opacity' in fade && !shotCard.going) at.opacity = fade.opacity;
  for (const k in at) if (c.style[k] !== at[k]) c.style[k] = at[k];
}
/** Fractions of the viewport, so the capture can have a different pixel density. The stats sit outside the table. */
function endShotFrame() {
  const table = document.querySelector('.BattleKillBoardComponentStyle-tableContainer')?.getBoundingClientRect();
  if (!table?.width || !table.height) return null;
  const footer = document.querySelector('[data-tk-mystats]')?.getBoundingClientRect();
  const header = document.querySelector('.BattleResultHeaderComponentStyle-accountTeams');
  const title = header && getComputedStyle(header).visibility === 'visible' && header.getBoundingClientRect();
  return {
    left: table.left / innerWidth, right: table.right / innerWidth,
    top: (title?.height ? Math.min(table.top, title.top) : table.top) / innerHeight,
    bottom: Math.max(table.bottom, footer?.bottom || 0) / innerHeight,
  };
}
/** The picture's name: "Tanki Island CTF 2026-12-06 21-14-05". */
function endShotName() {
  let s = null;
  try { const nav = window.__tkNav, store = lobbyStore(); if (nav && nav.matchSnap && store) s = nav.matchSnap(store); } catch (e) { s = null; }
  const map = s ? String(s.mapShort || s.map || '').trim() : '';
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  const when = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  return ['Tanki', map, s ? modeShort(s.mode) : '', when].filter(Boolean).join(' ');
}
let shotCard = null; // { el, over, going } (over: the mouse is on it, it stays)
const SHOT_CSS = BOOKMARK_COUNT_CSS + `
html[data-tk-taking-shot] :is([data-tk-endshot], [data-tk-endkeep], .tk-ftip) { visibility: hidden !important; }
/* Leave the modal in place to catch input and keep its timer running. */
html[data-tk-taking-shot] #modal-root > :has(.ServerHaltAlertComponentStyle-container) { opacity: 0 !important; transition: none !important; }
html[data-tk-taking-shot][data-tk-endhalt] [data-tk-endbar] > * { visibility: visible !important; }
html[data-tk-endhalt] :is([data-tk-endshot], [data-tk-endkeep], [data-tk-shotnote]) { z-index: 2147480001; }
[data-tk-endshot], [data-tk-endkeep] {
  position: fixed; z-index: 2147480000; box-sizing: border-box; height: ${SHOT_SIZE}em; display: flex;
  align-items: center; justify-content: center; border-radius: .6em; color: #eef4ff; cursor: pointer; user-select: none;
  background: linear-gradient(165deg,rgba(37,44,55,.98),rgba(12,16,22,.96)); border: 1px solid rgba(212,228,255,.33);
  box-shadow: 0 .25em .8em rgba(0,0,0,.35), inset 0 1px rgba(255,255,255,.06);
  transition: background-color .15s, border-color .15s, color .15s; }
[data-tk-endshot] { width: ${SHOT_SIZE}em; }
[data-tk-endshot] svg, [data-tk-endkeep] .i svg { display: block; width: 1.32em; height: 1.32em; }
[data-tk-endshot]:hover { color: #fff; background: #303b48; border-color: #caddff; }
[data-tk-endkeep] { gap: .55em; padding: 0 .95em 0 .75em; white-space: nowrap; color: white;
  font-family: BaseFontMedium, FallbackFontMedium, RubikMedium, sans-serif;
  border-color: #79da48; background: linear-gradient(108deg, rgba(102,231,45,.21),transparent 82%), #111d14; }
[data-tk-endkeep] .i { color: #8cff51; }
[data-tk-endkeep] .t { display: grid; text-align: center; font-size: .92em; line-height: 1.1; }
/* Reserve the saved label's width so the camera stays put through Save and Undo. */
[data-tk-endkeep] .t::after { content: 'Replay saved'; height: 0; overflow: hidden; visibility: hidden; }
[data-tk-endkeep] [data-tk-bookmarks] { padding-left: .78em; margin-left: .18em; border-left: 1px solid rgba(219,232,255,.25);
  font-size: .9em; height: 1.28em; }
[data-tk-endkeep]:hover { background-color: #243f1d; border-color: #a7ff75; }
[data-tk-endkeep][data-saved] { background: #10191a; border-color: rgba(136,236,99,.52); color: #99ff66; }
[data-tk-endkeep][data-saved]:hover { background-color: #20302b; border-color: #91e66a; }
[data-tk-endkeep][aria-busy="true"] { cursor: progress; }
[data-tk-endkeep]:active, [data-tk-endshot]:active { background-color: #11191c; color: #d3e2ec; }
@media (prefers-reduced-motion: no-preference) {
  [data-tk-endkeep]:not([data-saved])::after { content: ''; position: absolute; inset: -1px; border-radius: inherit;
    pointer-events: none; animation: tk-keepring 1.8s ease-out infinite; }
}
@keyframes tk-keepring { from { box-shadow: 0 0 0 0 rgba(133,255,76,.5); } 85%,100% { box-shadow: 0 0 0 .48em rgba(133,255,76,0); } }
[data-tk-shotnote] { position: fixed; z-index: 2147480000; display: flex; align-items: center; gap: .75em; box-sizing: border-box; height: 3.6em; padding: .35em 1em .35em .35em; border-radius: .6em;
  background: rgba(16,21,28,.96); border: 1px solid rgba(212,228,255,.33); box-shadow: 0 .25em .8em rgba(0,0,0,.35); color: #fff; white-space: nowrap; user-select: none;
  font-family: BaseFontMedium, FallbackFontMedium, RubikRegular, sans-serif; transition: border-color .15s, background .15s, opacity .2s; transform-origin: right center; animation: tk-shotin .2s ease-out; }
[data-tk-shotnote][data-file] { cursor: pointer; }
[data-tk-shotnote][data-file]:hover { border-color: rgba(191,213,255,.4); background: rgba(14,30,42,.94); }
[data-tk-shotnote] img { display: block; height: 100%; border-radius: .35em; box-shadow: 0 0 0 1px rgba(191,213,255,.18); }
[data-tk-shotnote] .t { display: flex; flex-direction: column; gap: .3em; line-height: 1; transition: opacity .15s; }
[data-tk-shotnote]:not([data-done]) .t { opacity: 0; }
[data-tk-shotnote] b { font-size: .95em; font-weight: normal; }
[data-tk-shotnote] small { font-size: .78em; color: rgba(191,213,255,.65); transition: color .15s; }
[data-tk-shotnote][data-file]:hover small { color: #76ff33; }
@keyframes tk-shotin { from { opacity: 0; transform: scale(.94); } }`;
function shotCardGone() { if (shotCard) { shotCard.el.remove(); shotCard = null; } }
/** The card where the button was; thumb: the picture (a data address) or null. */
function shotCardShow(b, thumb) {
  shotCardGone();
  const el = document.createElement('div');
  el.setAttribute('data-tk-shotnote', '');
  const t = document.createElement('div');
  t.className = 't';
  t.append(document.createElement('b'), document.createElement('small'));
  t.children[0].textContent = 'Screenshot saved';
  t.children[1].textContent = 'Show in folder';
  el.append(t);
  if (thumb) { const img = new Image(); img.draggable = false; img.src = thumb; img.onload = () => { const table = document.querySelector('.BattleKillBoardComponentStyle-tableContainer'); if (table) endShotPlace(table, b); }; el.insertBefore(img, t); }
  else el.style.paddingLeft = '1em';
  const card = shotCard = { el, over: false };
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']) el.addEventListener(type, (e) => e.stopPropagation());
  el.addEventListener('mouseenter', () => { card.over = true; });
  el.addEventListener('mouseleave', () => { card.over = false; });
  document.body.append(el);
  const table = document.querySelector('.BattleKillBoardComponentStyle-tableContainer');
  if (table) endShotPlace(table, b);
  return card;
}
let shotTaken = null; // (while one is taken: what to do with its small picture)
ipcRenderer.on('tk:shot-taken', (_e, thumb) => { if (shotTaken && typeof thumb === 'string' && thumb.startsWith('data:image/jpeg;')) shotTaken(thumb); });
async function endShotTake(b) {
  if (b._busy) return;
  b._busy = true;
  let card = null;
  shotTaken = (thumb) => {
    shotTaken = null;
    // The image is captured. Bring the countdown back even if writing the PNG takes a while.
    document.documentElement.removeAttribute('data-tk-taking-shot');
    if (b.isConnected) card = shotCardShow(b, thumb);
  };
  // Hide even a Save button added or replaced while we wait for the clean frame.
  document.querySelectorAll('.tk-ftip').forEach((x) => x.remove());
  b.style.visibility = 'hidden';
  document.documentElement.setAttribute('data-tk-taking-shot', '');
  let res = null;
  try {
    await new Promise((ok) => window.requestAnimationFrame(() => window.requestAnimationFrame(ok)));
    const frame = endShotFrame();
    if (frame && b.isConnected) res = await ipcRenderer.invoke('tk:shot', endShotName(), frame);
  } catch (e) { res = null; }
  finally {
    shotTaken = null;
    document.documentElement.removeAttribute('data-tk-taking-shot');
  }
  if (b.isConnected && (!card || !res)) card = shotCardShow(b, null);
  if (card) {
    const [title, sub] = card.el.querySelector('.t').children;
    if (!res) { title.textContent = 'Not saved'; sub.textContent = 'hud-log.txt says why'; } else card.el.setAttribute('data-file', '');
    card.el.setAttribute('data-done', '');
    const table = document.querySelector('.BattleKillBoardComponentStyle-tableContainer');
    if (table) endShotPlace(table, b);
    // (the 2nd click of a double-click on the button lands here: not yet)
    const from = performance.now() + 500;
    await new Promise((ok) => {
      card.el.addEventListener('click', () => { if (performance.now() < from) return; if (res) ipcRenderer.send('tk:shot-show', res.file); ok(); });
      const wait = (ms) => setTimeout(() => { if (card.over && card.el.isConnected) wait(500); else ok(); }, ms);
      wait(4000);
    });
    card.going = true;
    card.el.style.opacity = '0';
    await new Promise((ok) => setTimeout(ok, 200));
    if (shotCard === card) shotCardGone();
  }
  b._busy = false;
  b.style.visibility = '';
  b.animate([{ opacity: 0 }, {}], 200);
}
/*
 * Save replay (0.3.1, his wish 2026-12-10; Record battles: Manual): right of the screenshot button, with its words (no tip). A click keeps this round's
 * replay (main.js tk:replay-keep: still being recorded = kept as it ends), again = not kept. Not clicked: not kept, the lobby's notice doesn't ask about
 * a round whose end screen showed it (0.3.4, his wish: endKeepSeen, 185 recPendNotice; it asks only about battles left before their result).
 * 0.3.4 (his "i often end up forgetting"): until it's clicked it's green with a soft pulse round it; saved: calm again.
 */
const KEPT_ICON = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17.5 19.5 7"/></svg>';
let endKeepWas = { key: null, on: false }; // (this round's: kept or not, also when the button is made again)
async function endKeepChange(round) {
  if (round.busy) return;
  round.busy = true;
  const saving = !round.on;
  try {
    const res = await ipcRenderer.invoke('tk:replay-keep', round.key, saving ? 'keep' : 'undo');
    if (res === 'later' || res === (saving ? 'kept' : 'waits')) {
      round.on = saving;
      endKeepSeen.add(round.key);
      return;
    }
  } catch (e) { /* allow another attempt below */ }
  finally { round.busy = false; }
  // If saving failed and a copy still waits, offer it in the lobby instead
  // of treating an explicit save attempt like an untouched button.
  if (saving) endKeepSeen.delete(round.key);
  toast(saving ? 'Could not save the replay. Try again.' : 'Could not undo the replay save.', 4000);
}
function endKeepButton(table, halt, fs) {
  let b = document.querySelector('[data-tk-endkeep]');
  // A disconnect can clear match history while its scoreboard is still up.
  // Only reuse a recording already identified on this exact results table.
  const m = hud._match || (halt && table?._tkRecordedRound);
  // The forced result can arrive just before the history tick fills in m.result.
  if (!table || recMode() !== 'manual' || !m || (!m.result && !halt) || !recKeys.has(m.key)) { b?.remove(); return; }
  if (table._tkRecordedRound !== m) table._tkRecordedRound = m;
  if (endKeepWas.key !== m.key) {
    endKeepWas = { key: m.key, on: false };
    endKeepSeen.add(m.key);
    b?.remove();
    b = null;
  }
  const round = endKeepWas;
  if (!b) {
    endActionStyle();
    b = document.createElement('div');
    b.setAttribute('data-tk-endkeep', '');
    b.setAttribute('role', 'button');
    b.innerHTML = '<span class="i"></span><span class="t"></span>';
    b._look = () => {
      const on = round.on;
      b.toggleAttribute('data-saved', on);
      b.setAttribute('aria-pressed', String(on));
      b.setAttribute('aria-busy', String(!!round.busy));
      b.querySelector('.i').innerHTML = on ? KEPT_ICON : KEEP_NOTE_ICON;
      b.querySelector('.t').textContent = round.busy ? (on ? 'Undoing…' : 'Saving…') : on ? 'Replay saved' : 'Save replay';
    };
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup']) b.addEventListener(type, (e) => e.stopPropagation());
    b.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (round.busy || round !== endKeepWas) return;
      const change = endKeepChange(round);
      b._look();
      await change;
      const current = document.querySelector('[data-tk-endkeep]');
      if (current && round === endKeepWas) current._look();
    });
    b._look();
    document.body.append(b);
  }
  replayBookmarkBadge(b, m._bookmarks);
  if (b.style.fontSize !== `${fs}px`) b.style.fontSize = `${fs}px`;
}
/*
 * Many players: each team scrolls on its own like in Tab (0.2.25, his wish; with and without Legacy Team Colors; a deathmatch's one list too), titles,
 * strip and footer stay. The game draws one table body for everybody; patch endTeams hands it to __tkHud.endBodies before it's drawn:
 * made into three: the first team's rows, the empty row between (Legacy Team Colors' second title bar sits in it), the
 * other team's. Without the patch: one body that scrolls as a whole.
 * Rows shown: Tab's share of the window's height (LEGACY_TAB_ROWS, legacyTabShare: 6 and 6 at 16:9, a smaller team lends its room).
 */
const END_ROW = 2.8125; // (em: a row with the gap under it)
/** The game's table body (a React element) as the bodies to draw; null: as it is. Every table of the game comes here. */
hud.endBodies = (el) => {
  const rows = el && el.props && el.props.children;
  if (settings.endScreen === false || !Array.isArray(rows)) return null;
  const at = rows.findIndex((r) => r && r.props && r.props.id === 'teamRowSpace');
  if (at < 1 || at === rows.length - 1) return null;
  const part = (from, to, key) => ({ ...el, key, props: { ...el.props, children: rows.slice(from, to) } });
  return [part(0, at, 'tk-team1'), part(at, at + 1, 'tk-between'), part(at + 1, rows.length, 'tk-team2')];
};
/** Before the first frame (Tab's watcher) and on the battle's tick. */
function endFit(box) {
  const bodies = box ? [...box.querySelectorAll('tbody')].map((el) => ({ el, n: [...el.rows].filter((r) => !/^(rowSpace|teamRowSpace)$/.test(r.id)).length })).filter((b) => b.n) : [];
  if (!bodies.length) return;
  const em = parseFloat(getComputedStyle(box).fontSize) || 16;
  // (the panel from its top without the rows: strip, titles, the space between the teams; 5.5em: your stats under it, then the
  // screenshot button)
  const foot = box.ownerDocument?.querySelector('[data-tk-mystats]');
  const buttons = settings.endShot !== false || box.ownerDocument?.querySelector('[data-tk-endkeep]');
  const under = Math.max(5.5, (foot?.offsetHeight || 0) / em + 1) + (buttons ? SHOT_SIZE + SHOT_GAP : 0);
  const rest = box.getBoundingClientRect().top + box.offsetHeight - bodies.reduce((h, b) => h + b.el.offsetHeight, 0);
  const room = Math.max(4, Math.floor(Math.min(innerHeight * LEGACY_TAB_ROWS, innerHeight - rest - under * em) / (END_ROW * em)));
  const show = bodies.length === 2 ? legacyTabShare(bodies[0].n, bodies[1].n, room) : [room];
  bodies.forEach((b, k) => {
    const v = String(show[k]);
    if (b.el.style.getPropertyValue('--tk-endshow') !== v) b.el.style.setProperty('--tk-endshow', v);
    b.el.toggleAttribute('data-tk-all', show[k] >= b.n);
  });
}
setInterval(() => { try { battleTimer(); } catch (e) { hud.warn('battle timer', e); } }, 250);
setInterval(() => { try { chatBtnMeasure(); } catch (e) { /* next tick */ } }, 500);

