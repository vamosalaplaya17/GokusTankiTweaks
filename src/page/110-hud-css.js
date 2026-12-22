// ======================================================== 5. CSS for HTML parts

let styleEl = null;
const TAB_TABLE = '[class*="BattleTabStatisticComponentStyle-"][class*="TableContainer"]';

/*
 * The game gives the Tab table's cells fixed widths, so hidden columns would
 * leave an empty strip on the right. While the table is open, the nickname
 * column takes over that room (the stats stay at the right edge as usual).
 * Measured, so it fits whatever widths the game uses. Always (also with nothing
 * hidden): the header cells get the widths of the row cells under them (the
 * game's own header sits 3-4 px off its numbers, 0.2.12).
 */
let tabFitEl = null;
let tabFitCss = '';
let tabFitKey = ''; // (the hidden columns the kept widths were measured for)
let tabFitSig = ''; // (hidden columns + the table's size at the last measuring: measured again only when it changes)
let tabKdWatch = null; // (MutationObserver: the K/D column right when Tab's rows appear)
let tabFitLoaded = false; // (the kept widths of the last page load read)
// (once: one measuring from the Tab watcher, without starting another timer chain)
let tabWasOpen = false;
function tabFitTick(once) {
  try { tabFit(once); } catch (err) { hud.warn('tab widths', err); } // (the chain goes on whatever one measuring ran into)
  if (once !== true) setTimeout(tabFitTick, document.querySelector('td.BattleTabStatisticComponentStyle-nicknameCell') ? 200 : 600);
}
function tabFit(once) {
  let css = '';
  try { legacyTabTick(); } catch (err) { hud.warn('legacy team colours', err); }
  try { tabSideMark(once === true); } catch (err) { hud.warn('tab sides', err); }
  try { tabKdTick(); } catch (err) { hud.warn('tab K/D', err); }
  const key = TAB_COLS.filter((c) => !c.client && settings.tabHide[c.id]).map((c) => c.id).join(',');
  const nick0 = document.querySelector('td.BattleTabStatisticComponentStyle-nicknameCell');
  const table0 = nick0 && nick0.closest('table');
  const tr0 = table0 && table0.getBoundingClientRect();
  // (the widths of the last page load, same hidden columns and window size: Tab's first opening after a start / F5
  // showed the game's widths until the first measuring, then jumped. 0.2.12)
  if (!tabFitLoaded) {
    tabFitLoaded = true;
    try {
      const k = JSON.parse(localStorage.getItem('tk-tabfit') || 'null');
      if (k && k.key === key && k.vw === innerWidth && k.vh === innerHeight && typeof k.css === 'string') { tabFitCss = k.css; tabFitKey = key; }
    } catch { /* (none kept) */ }
  }
  // (the cell counts too: the K/D cell arriving changes the widths to measure)
  const head0 = table0 && [...table0.rows].find((tr) => tr.querySelector('th'));
  const sig = tr0 && tr0.width > 20 ? `${key}|${Math.round(tr0.width)}|${Math.round(tr0.height > 0 ? 1 : 0)}|${head0 ? head0.cells.length : 0}|${nick0.parentElement.cells.length}|${document.documentElement.getAttribute('data-tk-legacytab') || ''}` : '';
  if (sig && sig === tabFitSig && tabFitKey === key) {
    css = tabFitCss; // (nothing changed: the widths stand)
  } else {
    const nick = nick0;
    const table = table0;
    if (table) {
      // (measured on the game's own layout: with the client's widened nickname column still on, the game's rows squeezed
      // the other columns to the right instead of overflowing, so there seemed to be no room left and a wrong width stayed,
      // e.g. after changing the columns while Tab was closed. Taken off and put back in one go: never on screen. 0.2.4)
      if (sig && tabFitEl && tabFitEl.textContent) tabFitEl.textContent = '';
      const widen = (row) => {
        const r = row.getBoundingClientRect();
        const cells = [...row.cells].filter((c) => getComputedStyle(c).display !== 'none' && c.getBoundingClientRect().width > 0);
        if (r.width < 20 || cells.length < 2) return null;
        const first = cells[0].getBoundingClientRect();
        const last = cells[cells.length - 1].getBoundingClientRect();
        return Math.max(80, Math.round(first.width + (r.right - last.right)));
      };
      const head = [...table.rows].find((tr) => tr.querySelector('th'));
      const row = nick.closest('tr');
      const wTd = key ? widen(row) : null; // (the nickname column takes the hidden columns' room)
      const rule = (w) => `width:${w}px!important;min-width:${w}px!important;max-width:${w}px!important;flex:0 0 ${w}px!important;box-sizing:border-box!important`;
      if (wTd) css += `td.BattleTabStatisticComponentStyle-nicknameCell{${rule(wTd)}}\n`;
      // (the header's NICKNAME cell ends where the rows' next column starts: measured separately it came out 8 px wider
      // than the rows' (their cells have padding and an empty protection-module cell in between), so every header icon
      // sat ~3 px right of its numbers. The rest of both rows share the same room the same way. 0.2.12)
      let wTh = null;
      if (head && head.cells[0]) {
        if (!tabFitEl || !tabFitEl.isConnected) { tabFitEl = document.createElement('style'); tabFitEl.id = 'tk-tab-fit'; (document.head || document.documentElement).append(tabFitEl); }
        tabFitEl.textContent = css;
        const next = [...row.cells].find((c) => c !== nick && getComputedStyle(c).display !== 'none' && c.getBoundingClientRect().width > 0);
        if (next) wTh = Math.max(80, +(next.getBoundingClientRect().left - head.cells[0].getBoundingClientRect().left).toFixed(2));
      }
      if (!wTh && head && key) wTh = widen(head);
      if (wTh) css += `${TAB_TABLE} th:first-child{${rule(wTh)}}\n`;
      // (the other header cells as wide as the row cells under them: the rows' cells share the row's room and came out
      // 1 px wider each than the header's fixed ones, so the icons drifted further off towards the right. 0.2.12)
      if (head && wTh) {
        const shown = (c) => getComputedStyle(c).display !== 'none' && c.getBoundingClientRect().width > 0;
        const ths = [...head.cells].slice(1).filter(shown);
        const tds = [...row.cells].filter((c) => c !== nick && shown(c));
        if (ths.length === tds.length) {
          ths.forEach((th, i) => {
            const n = [...head.children].indexOf(th) + 1;
            css += `${TAB_TABLE} th:nth-child(${n}){${rule(+tds[i].getBoundingClientRect().width.toFixed(2))}}\n`;
          });
        }
      }
      if (wTd || wTh) {
        tabFitSig = sig; // (measured: stands until the columns or the table's size change)
        try { localStorage.setItem('tk-tabfit', JSON.stringify({ key, vw: innerWidth, vh: innerHeight, css })); } catch { /* (kept for this page only) */ }
      }
      if (!wTd && !wTh && tabFitKey === key) css = tabFitCss; // closed: keep the last widths for next time
    } else if (tabFitKey === key) css = tabFitCss; // (only for the same hidden columns: other columns, other room)
  }
  if (!tabFitEl || !tabFitEl.isConnected) { tabFitEl = document.createElement('style'); tabFitEl.id = 'tk-tab-fit'; (document.head || document.documentElement).append(tabFitEl); }
  // (always written back: the measuring above took it off)
  if (tabFitEl.textContent !== css) tabFitEl.textContent = css;
  tabFitCss = css;
  tabFitKey = key;
  if (!tabKdWatch && document.body) {
    // (the K/D column as soon as Tab opens or a row comes, not with the next tick: a game kills / deaths cell that is
    // the last of its row has no K/D cell yet; numbers changing in an open Tab are taken by the tick. Right in the
    // observer, before the page is drawn: after a frame's wait Tab was drawn once without it, and the columns, which
    // share the row's width, jumped narrower a frame later, 0.2.12)
    tabKdWatch = new MutationObserver((records) => {
      // (Tab just opened: the column widths right here too, before the first frame (0.2.17, his find: the timer measured up
      // to 0.6 s later, the columns visibly moved into place the first time))
      const nick = 'td.BattleTabStatisticComponentStyle-nicknameCell';
      const open = !!document.querySelector(nick), opening = open && !tabWasOpen;
      if (open && !tabWasOpen) { tabWasOpen = true; tabFitTick(true); }
      else if (!open) tabWasOpen = false;
      // (a player more or less: Legacy Team Colors' row height with it)
      else { try { legacyTabTick(); } catch (err) { hud.warn('legacy tab', err); } }
      // (disconnected players' rows greyed out in the same frame as Tab draws them)
      if (open && tabAway.map.size && (opening || records.some(r => r.target.closest?.(nick)
        || [...r.addedNodes].some(n => n.nodeType === 1 && (n.matches(nick) || n.querySelector(nick)))))) {
        try { tabAwayRows(); } catch (err) { hud.warn('tab away rows', err); }
      }
      // (the end screen's GS numbers lined up here too, before the frame: on the 250 ms tick they snapped into place, 0.2.17)
      if (settings.endScreen !== false && document.querySelector('.BattleKillBoardComponentStyle-tableContainer td.BattleKillBoardComponentStyle-col2')) {
        try { gsAlign(); } catch (err) { hud.warn('end screen GS', err); }
      }
      // (Legacy Team Colors' two blocks on the end screen in the same frame too, also after a click on a title)
      if (document.documentElement.hasAttribute('data-tk-legacyend') || document.querySelector('.BattleKillBoardComponentStyle-tableContainer')) {
        try { legacyEndTick(); } catch (err) { hud.warn('legacy end screen', err); }
        if (settings.endScreen !== false) { try { endFit(document.querySelector('.BattleKillBoardComponentStyle-tableContainer')); } catch (err) { hud.warn('end screen rows', err); } }
      }
      // (the end screen's own look (see-through, strip, your stats) in the same frame as the game's results, 0.2.21 his
      // find: on the 250 ms tick the game's own results showed for a moment first; again once its countdown is there)
      if (settings.endScreen !== false && document.querySelector(RESULTS_SEL)) {
        const de = document.documentElement;
        if (!hud._endHide || (!de.hasAttribute('data-tk-endsee') && !de.hasAttribute('data-tk-endsolid')
          && document.querySelector('.BattleResultNavigationComponentStyle-buttonWithTimer'))) {
          try { myStatsPanel(); } catch (err) { hud.warn('end screen stats', err); }
        }
      }
      // (the screenshot button with them, not on the tick: it came up to 0.25 s later, 0.3.0 his find)
      if (settings.endShot !== false && !document.querySelector('[data-tk-endshot]') && document.querySelector('.BattleKillBoardComponentStyle-tableContainer')) {
        try { endShotButton(); } catch (err) { hud.warn('end screen screenshot button', err); }
      }
      if (settings.tabHide.kdr) return;
      if (document.querySelector('td.BattleTabStatisticComponentStyle-dlCell')
        && document.querySelector(`td.BattleTabStatisticComponentStyle-dlCell:last-child, ${TAB_TABLE} th:last-child:not([data-tk-kdr])`)) {
        try { tabKdTick(); } catch (err) { hud.warn('tab K/D', err); }
      }
    });
    tabKdWatch.observe(document.body, { childList: true, subtree: true });
  }
}

/*
 * K/D column in Tab (setting tabHide.kdr off = shown): one cell after the game's kills / deaths cell (td.dlCell, text
 * "kills/deaths") in every row, its header "K/D" after the last header cell. The game's cell classes minus dlCell (its
 * hide rule and lookups stay the game's); the game styles a 7th column already (width, divider line). Header text in
 * the NICKNAME header's font. React leaves cells it doesn't know alone; a cell it adds later is put before ours again.
 */
/**
 * The switch flipped in a battle: shown at once. window.__tkTeamRefresh (patch legacyTeams) re-sends the game's "your team"
 * event like its battle restart does (flags, bases, markers, CP points, tank paint, tank titles), the HUD rebuild redoes
 * the score box / own HP bar and lays out the chat history (replayed by the game) and the kill feed again (both pick
 * their colours then), Tab follows its mark. Battle messages: the game writes each one's colour onto the element (on
 * every update, so a swap here lasts only until the game's next write, which has the new colours anyway): blue and red
 * swapped on the ones shown. Radar dots keep their colour (set when a tank comes into range).
 */
/*
 * The switch flipped in a battle where you're in Alfa (team battle, not spectating; his wish 2026-12-04):
 * asked first, as mines keep the colours of the switch as it was when you joined (patch legacyTeams: __tkMineLegacy)
 * until F5. Cancel / Continue (live) / Refresh (F5). True = asked (the box is put back until answered).
 */
function legacyTeamsAsk(box) {
  if (!document.querySelector('.BattleHudComponentStyle-hudContainer')) return false;
  const want = box.checked;
  // (a battle without supplies (patch legacyTeams: __tkSupplies, the battle's Supplies option) has no mines: they follow
  // the switch at once, no question (his wish: asked in every battle with supplies, mines laid or not))
  if (window.__tkSupplies && !window.__tkSupplies()) { window.__tkMineLegacy = want; return false; }
  let side = -1;
  try { side = window.__tkTeamSide ? window.__tkTeamSide(true) : -1; } catch (err) { side = -1; }
  if (side !== 0) return false; // (only in Alfa, his call: in Bravo the mines' colours stay the same either way)
  box.checked = !want;
  const apply = () => { box.checked = want; settings.legacyTeams = want; applyCss(); save(); legacyTeamsLive(); };
  return tkAsk({
    parent: root,
    title: `Legacy Team Colors ${want ? 'on' : 'off'}`,
    text: 'Mines will change color only after the game is refreshed (F5). Refresh now?',
    no: 'Cancel', alt: 'Continue', go: 'Refresh', goKeep: true,
    altTip: 'Doesn’t refresh the game: mines keep their colors until F5',
    onAlt: apply,
    onGo: () => { apply(); saveNow(); setTimeout(() => location.reload(), 150); },
  }) || false;
}
const MSG_BLUE = 'rgb(80, 182, 255)', MSG_RED = 'rgb(255, 124, 124)'; // (the game's battle message colours)
function legacyTeamsLive() {
  try { legacyTabTick(); tabSideMark(true); } catch (err) { hud.warn('legacy team colours', err); }
  if (!document.querySelector('.BattleHudComponentStyle-hudContainer')) return; // (the handle stays from the last battle)
  try { if (window.__tkTeamRefresh) window.__tkTeamRefresh(); } catch (err) { hud.warn('legacy team refresh', err); }
  hud.requestRebuild();
  for (const span of document.querySelectorAll('.BattleMessagesComponentStyle-message')) {
    const c = span.style.color;
    if (c === MSG_BLUE || c === MSG_RED) span.style.color = c === MSG_BLUE ? MSG_RED : MSG_BLUE;
  }
  try { flagIcons(); } catch (err) { hud.warn('legacy flag icons', err); }
  // the chat input (open while switching): its look is picked when the game draws it: drawn again
  try {
    const box = document.querySelector('[class*="BattleChatComponentStyle-inputContainer"]');
    const k = box && Object.keys(box).find((x) => x.startsWith('__reactFiber$'));
    for (let f = k && box[k], i = 0; f && i < 40; f = f.return, i++) {
      const c = f.stateNode;
      if (c && typeof c.forceUpdate === 'function' && c.state && 'chatInputMode' in c.state) { c.forceUpdate(); break; }
    }
  } catch (err) { hud.warn('legacy chat input', err); }
}
/*
 * Tab in team Bravo (0.2.22, his wish, F8 switch tabSides, off by default; not only with Legacy Team Colors): Alfa's table left, Bravo's (yours) right,
 * like the join buttons. The game puts your team's table first (blueTeamTableContainer, then redTeamTableContainer, in
 * the flex row tablesContainer); CSS order swaps them, and their tables' left paddings (yours .5em, the other .875em: the
 * gap between them) swap with them. Your team read at most once a second, and right when Tab opens (before its frame).
 */
function tabSideMark(force) {
  const de = document.documentElement;
  if (!de) return;
  const now = performance.now();
  if (!force && hud._tabSideAt && now - hud._tabSideAt < 1000) return;
  hud._tabSideAt = now;
  let on = false;
  try {
    const nav = window.__tkNav, store = lobbyStore();
    // (the whole match read only with the switch on: it ran every second in every battle)
    // (Legacy Team Colors: the tables stand one below the other, Alfa's always on top: no sides)
    if (settings.tabSides === true && !de.hasAttribute('data-tk-legacytab') && nav && nav.inBattle && nav.matchSnap && store && nav.inBattle(store)) {
      const s = nav.matchSnap(store);
      const me = s && (s.players || []).find((p) => p.me);
      on = settings.tabSides === true && !!me && String(me.team) === 'TEAM_B';
    }
  } catch (e) { on = false; }
  if (de.hasAttribute('data-tk-tabbravo') !== on) de.toggleAttribute('data-tk-tabbravo', on);
  if (!on || document.getElementById('tk-tabbravo')) return;
  const st = document.createElement('style');
  st.id = 'tk-tabbravo';
  const T = (c) => `html[data-tk-tabbravo] .BattleTabStatisticComponentStyle-${c}TeamTableContainer`;
  st.textContent = `${T('blue')} { order: 2 !important; }
${T('red')} { order: 1 !important; }
${T('blue')} table { padding: 0 0 1.5em .875em !important; }
${T('red')} table { padding: 0 0 1.5em .5em !important; }`;
  (document.head || de).append(st);
}
function kdText(k, d) { return (d ? k / d : k).toFixed(2); }
function tabKdTick() {
  const mine = document.querySelectorAll('[data-tk-kdr]');
  if (settings.tabHide.kdr) { mine.forEach((el) => el.remove()); return; }
  const dls = document.querySelectorAll('td.BattleTabStatisticComponentStyle-dlCell');
  if (!dls.length) return;
  // (every table, also a team's without players yet: it has its titles too, 0.2.25)
  const tables = new Set(document.querySelectorAll(`${TAB_TABLE} table`));
  for (const dl of dls) {
    const tr = dl.parentElement;
    if (!tr) continue;
    tables.add(tr.closest('table'));
    let c = tr.querySelector(':scope > td[data-tk-kdr]');
    if (!c) { c = document.createElement('td'); c.setAttribute('data-tk-kdr', ''); c.append(document.createElement('span')); }
    const cls = dl.className.split(/\s+/).filter((x) => x && x !== 'BattleTabStatisticComponentStyle-dlCell').join(' ');
    if (c.className !== cls) c.className = cls;
    if (tr.lastElementChild !== c) tr.append(c);
    const src = dl.querySelector('span');
    const sp = c.firstChild;
    if (src && sp.className !== src.className) sp.className = src.className;
    const m = /(\d+)\s*\/\s*(\d+)/.exec(dl.textContent || '');
    const t = m ? kdText(+m[1], +m[2]) : '';
    if (sp.textContent !== t) sp.textContent = t;
  }
  for (const table of tables) {
    const head = table && [...table.rows].find((tr) => tr.querySelector('th'));
    if (!head) continue;
    let th = head.querySelector(':scope > th[data-tk-kdr]');
    if (!th) {
      const last = [...head.cells].filter((x) => !x.hasAttribute('data-tk-kdr')).pop();
      const first = head.cells[0];
      if (!last || !first) continue;
      th = last.cloneNode(false);
      th.removeAttribute('id');
      th.setAttribute('data-tk-kdr', '');
      const label = document.createElement('span');
      label.textContent = 'K/D';
      // (the NICKNAME header's text look: font, colour, spacing)
      const txt = [first, ...first.querySelectorAll('*')].find((x) => [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) || first;
      const cs = getComputedStyle(txt);
      label.style.cssText = `font-family:${cs.fontFamily};font-size:${cs.fontSize};font-weight:${cs.fontWeight};color:${cs.color};letter-spacing:${cs.letterSpacing};text-transform:${cs.textTransform}`;
      th.style.textAlign = 'center';
      th.append(label);
    }
    if (head.lastElementChild !== th) head.append(th);
  }
}

/**
 * Shift/size of an HTML element for the current window (null = untouched).
 * Pinned elements keep their distance to their pinned screen point, scaled
 * with the page's rem (the game's HTML HUD shrinks with narrow windows):
 *   shift = (pin - anchor) * window + (shift0 + (anchor - pin) * window0) / rem0 * rem
 * css: the same as CSS calc(), so it follows the window without any script.
 */
const htmlTrim = {}; // id -> { x, y, size }: measured correction for the current window size
const sizeKey = () => innerWidth + 'x' + innerHeight;

function htmlLayout(id) {
  const l0 = prof().layout[id];
  if (!l0) return null;
  // (numbers only: these go into the page's stylesheet, and layouts come in shared codes: a text there could add CSS of
  // its own, 0.1.235)
  const l = {};
  for (const [k, v] of Object.entries(l0)) l[k] = typeof v === 'number' ? (Number.isFinite(v) ? v : 0) : typeof v === 'boolean' ? v : undefined;
  const s = l.s > 0 && l.s < 20 ? l.s : 1;
  if (l.home) return { dx: 0, dy: 0, s, css: '0px 0px' }; // at its own place (flag timers: beside the score)
  if (!l.W) {
    const dx = l.dx || 0;
    const dy = l.dy || 0;
    return { dx, dy, s, css: `${dx}px ${dy}px` };
  }
  const R0 = l.R0 || remPx();
  const fx = (l.px ?? 0) - (l.ax ?? 0);
  const fy = (l.py ?? 0) - (l.ay ?? 0);
  const ox = ((l.dx || 0) - fx * l.W) / R0;
  const oy = ((l.dy || 0) - fy * l.H) / R0;
  const r = remPx();
  const n4 = (v) => Math.round(v * 10000) / 10000;
  const t = htmlTrim[id] && htmlTrim[id].size === sizeKey() ? htmlTrim[id] : { x: 0, y: 0 };
  return {
    dx: fx * innerWidth + ox * r + t.x,
    dy: fy * innerHeight + oy * r + t.y,
    s,
    css: `calc(${n4(fx * 100)}vw + ${n4(ox)}rem + ${n4(t.x)}px) calc(${n4(fy * 100)}vh + ${n4(oy)}rem + ${n4(t.y)}px)`,
  };
}

/*
 * The game's own layout doesn't always shrink exactly in proportion (line
 * heights, rounding). After a window change, measure where each moved HTML
 * part really is and trim the difference (once per window size; moving is
 * exact, so one step is enough). Parts that aren't on screen keep the
 * formula until they show up.
 */
function trimHtml() {
  if (!settings.custom) return;
  const key = sizeKey();
  let changed = false;
  for (const el of ELEMENTS) {
    if (el.canvas || el.follows || el.parent || prof().hidden[el.id]) continue;
    const l = prof().layout[el.id];
    if (!l || !l.W || l.rx0 === undefined) continue;
    const t = htmlTrim[el.id] && htmlTrim[el.id].size === key ? htmlTrim[el.id] : null;
    if (t && t.done) continue;
    // The replay's top-right controls can differ in height even at the
    // recording resolution. Measure the FPS box against its saved corner.
    const replayFps = el.id === 'fps' && window.__tkRpSkip;
    if (!replayFps && innerWidth === l.W && innerHeight === l.H) { htmlTrim[el.id] = { x: 0, y: 0, size: key, done: true }; if (t && (t.x || t.y)) changed = true; continue; }
    const node = document.querySelector(el.sel);
    if (!node) continue;
    const r = node.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const k = remPx() / (l.R0 || remPx());
    const wantX = l.px * innerWidth + k * (l.rx0 - l.px * l.W);
    const wantY = l.py * innerHeight + k * (l.ry0 - l.py * l.H);
    if (l.ref !== 'a') {
      // pinned by 0.1.13: its reference point was measured on the pinned side; move it to the anchored corner
      const f = l.s || 1;
      l.rx0 = Math.round((l.rx0 + (l.ax - l.px) * (l.w0 || 0) * f) * 10) / 10;
      l.ry0 = Math.round((l.ry0 + (l.ay - l.py) * (l.h0 || 0) * f) * 10) / 10;
      l.ref = 'a';
      save();
    }
    const gotX = r.left + l.ax * r.width;
    const gotY = r.top + l.ay * r.height;
    const base = t || { x: 0, y: 0 };
    htmlTrim[el.id] = { x: base.x + wantX - gotX, y: base.y + wantY - gotY, size: key, done: true };
    changed = true;
  }
  if (changed) applyCss();
}

/*
 * HTML parts are placed by the game's CSS relative to some corner (chat:
 * bottom left). We remember that corner (ax/ay) and where you put the part
 * (px/py); when the window changes size, the difference is made up.
 */
function pinHtml(id) {
  const el = byId[id];
  const l = cur().layout[id];
  if (!el || el.canvas || el.follows || el.parent || !l || l.home) return;
  const node = document.querySelector(el.sel);
  if (!node) return;
  const r = node.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return;
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  Object.assign(l, {
    W: innerWidth, H: innerHeight,
    px: pinOf(cx, innerWidth), py: pinOf(cy, innerHeight),
    ax: pinOf(cx - (l.dx || 0), innerWidth), ay: pinOf(cy - (l.dy || 0), innerHeight), // where the game would have it
    w0: node.offsetWidth, h0: node.offsetHeight, R0: remPx(),
  });
  // Reference point on the element: the corner the game anchors it by (chat box:
  // bottom left). That corner stays put when the element grows or shrinks
  // (chat box open/closed, longer text), so measuring there is reliable.
  l.rx0 = Math.round((r.left + l.ax * r.width) * 10) / 10;
  l.ry0 = Math.round((r.top + l.ay * r.height) * 10) / 10;
  l.ref = 'a';
  delete htmlTrim[id];
  delete l.fol;
  pinFollowers(id, l);
}

/** Elements placed with an older version get pinned the first time they're on screen. */
function adoptHtmlPins() {
  if (!settings.custom) return;
  let changed = false;
  for (const el of ELEMENTS) {
    const l = cur().layout[el.id];
    if (el.canvas || el.follows || el.parent || !l || l.home || !(l.dx || l.dy || (l.s && l.s !== 1))) continue;
    if (l.W && l.rx0 !== undefined) continue;
    if (l.W) {
      // pinned by 0.1.11/0.1.12: take its current spot as the new reference
      const node = document.querySelector(el.sel);
      const r = node && node.getBoundingClientRect();
      if (!r || r.width < 2 || r.height < 2) continue;
      const eff = htmlLayout(el.id);
      l.dx = Math.round(eff.dx);
      l.dy = Math.round(eff.dy);
      delete l.W;
    }
    pinHtml(el.id);
    if (l.W) changed = true;
  }
  if (changed) save();
}

function cssText() {
  // The game's 5rem cap can squash the backing while the text keeps drawing.
  // Collapse from the actual height after the fade. A row reused mid-collapse
  // gets opacity 1 but can still have the old inline max-height:0 and transition.
  const row = '.BattleMessagesComponentStyle-container .BattleMessagesComponentStyle-messageRow';
  let css = `${row}{max-width:100%;flex-shrink:0;max-height:max-content;interpolate-size:allow-keywords}\n`
    + `${row}[style*="max-height"][style*="opacity: 1"]{max-height:max-content!important;transition:none!important}\n`
    + '.BattleMessagesComponentStyle-container .BattleMessagesComponentStyle-message{align-self:flex-start;overflow-wrap:anywhere;background-color:rgba(26,26,26,.42)!important}\n';
  for (const el of ELEMENTS) {
    if (el.canvas) continue;
    if (prof().hidden[el.id]) css += `${el.sel}{visibility:hidden!important}\n`;
    // (the whole HUD hidden with its key: the chat still shows while you type in it. By opacity, not visibility: a hidden
    // input can't take the focus, so opening the chat did nothing (it stayed hidden, and after the key brought the HUD
    // back the chat was open without its input: no typing; 0.2.10)
    else if (hud._allHidden) css += el.id === 'chat' ? `${el.sel}:not(:focus-within){opacity:0!important;pointer-events:none!important}\n`
      : el.id === 'chatLogBtn' ? '' : `${el.sel}{visibility:hidden!important}\n`;
    const l = htmlLayout(el.id);
    if (l && (l.dx || l.dy || (l.s && l.s !== 1))) {
      // `translate`/`scale` combine with the game's own `transform` instead of replacing it.
      css += `${el.sel}{translate:${l.css}!important;scale:${l.s}!important}\n`;
    }
  }
  // the end screen (patch endChat: the battle's HUD under the results, only its chat showing): your player
  // info and FPS & ping show too, as set up here (not if you hid them)
  if (settings.endScreen !== false && !hud._allHidden) {
    const B ='html:not([data-tk-endsolid]) .BattleComponentStyle-canvasContainer:has(.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]) .BattleHudComponentStyle-hudContainer';
    const show = [];
    if (!prof().hidden.playerInfo) show.push('.UserInfoContainerStyle-userTitleContainer');
    if (!prof().hidden.fps) show.push('.BattleHudFpsComponentStyle-container');
    if (show.length) css += `${show.map((x) => `${B} ${x}, ${B} ${x} *`).join(', ')}{visibility:visible!important}\n`;
  }
  // (greyed, the game's control can't be used; the row itself takes the click: its i shows why, 0.2.19, his wish)
  css += '[data-tk-locked]{cursor:default}'
    + '[data-tk-locked]>:not([data-tk-lockinf]){opacity:.4!important;filter:grayscale(1)!important}'
    + '[data-tk-locked] :not([data-tk-lockinf]){pointer-events:none!important}\n'
    + '[data-tk-lockinf]{position:absolute;z-index:3;display:grid;place-items:center;width:1.05em;height:1.05em;border-radius:50%;box-sizing:border-box;'
    + 'border:1px solid rgba(191,213,255,.45);color:rgba(191,213,255,.85);font:italic 700 .72em/1 Georgia,serif;cursor:default;translate:0 -50%}'
    + '[data-tk-lockinf]:hover,[data-tk-lockinf].show{color:#fff;border-color:#fff;background:rgba(255,255,255,.08)}'
    + '[data-tk-lockinf]::after{content:attr(data-tip);position:absolute;left:50%;bottom:calc(100% + .6em);translate:-50% 3px;width:max-content;max-width:22em;'
    + 'white-space:normal;padding:.5em .75em;border-radius:.35em;font:normal 1.15em/1.35 RubikRegular,sans-serif;color:#fff;text-align:left;background:#0d1114;'
    + 'border:1px solid rgba(191,213,255,.3);box-shadow:0 .3em 1em rgba(0,0,0,.5);opacity:0;pointer-events:none;transition:opacity .12s ease,translate .12s ease}'
    + '[data-tk-lockinf]:hover::after,[data-tk-lockinf].show::after{opacity:1;translate:-50% 0}\n';
  // room for the copy buttons inside the chat log, left of each message
  if (settings.copyButtons !== false) css += '.ChatComponentStyle-messageRow{margin-left:26px!important}\n';
  // Tab statistics without the turret/hull alteration columns: the row cells
  // by their own names, the header cells by position (it's a real table:
  // nickname, GS, turret alteration, hull alteration, score, K/D)
  // the bar of protection modules under the Tab tables ("×2" per module) keeps its room when there are none (e.g.
  // Railgun Masters): an empty strip at the bottom. It is the block right after the tables' scroll box.
  css += '.BattleTabStatisticComponentStyle-commonBlockScroll + div:empty{display:none!important}\n';
  css += 'html[data-tk-orbit],html[data-tk-orbit] *{cursor:grabbing!important}\n'; // (end screen: turning the camera)
  // the whole HUD hidden (its key) on the end screen: the results box (the game's table container), the client's
  // strip / stats / scroll bar / Reset camera and the ESC / SPACE buttons go too: only the battlefield (opacity too:
  // a child set visible would show through visibility alone). Space / Esc still work.
  if (hud._allHidden) {
    // (the battle messages wherever their box sits, also outside the HUD container; their rows set no visibility of
    // their own, but opacity too to be sure)
    css += '.BattleMessagesComponentStyle-container,.BattleMessagesComponentStyle-container *{visibility:hidden!important;opacity:0!important}\n';
    css += ':is([class*="BattleKillBoardComponentStyle-"],[class*="BattleResultNavigationComponentStyle-"],'
      + '[data-tk-mystats],[data-tk-endbar],[data-tk-camreset],[data-tk-endshot],[data-tk-endkeep],[data-tk-shotnote]){visibility:hidden!important;opacity:0!important}\n';
  }
  const off = TAB_COLS.filter((c) => !c.client && settings.tabHide[c.id]);
  if (off.length) {
    const sel = [];
    for (const c of off) {
      for (const cell of c.cells) sel.push(`.BattleTabStatisticComponentStyle-${cell}`);
      sel.push(`${TAB_TABLE} th:nth-child(${c.n})`);
    }
    css += `${sel.join(',')}{display:none!important}\n`;
  }
  return css;
}

function applyCss() {
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'tk-hud-css';
  }
  if (!styleEl.isConnected && document.head) document.head.appendChild(styleEl);
  // (only when it differs: new style text makes the page restyle everything)
  const css = cssText();
  if (styleEl.textContent !== css) styleEl.textContent = css;
}

