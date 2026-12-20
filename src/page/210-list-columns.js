/*
 * Battle list (list view) columns: name | map | team size | duration | score | fund. The game
 * has name (with the fund inside, right) 50% and three columns of 16%. The client adds a map
 * column (the map in the game's language: a battle keeps the name its creator gave it, often a
 * default name in another language) and moves the fund to a column of its own: the game's fund is
 * hidden and a copy follows it. Widths: name 40%, the rest 12% each. The order is CSS (flex
 * order), so the game's cells stay where React has them.
 */
const PB = 'ProBattlesComponentStyle-';
const BL_COLS_CSS = `
  .${PB}battlesContainer .${PB}cellName { width: 44% !important; min-width: 44% !important; max-width: 44% !important; order: 0 !important; }
  .${PB}battlesContainer .${PB}cellPlayers, .${PB}battlesContainer [data-tk-col="map"] { width: 13% !important; min-width: 13% !important; max-width: 13% !important; }
  .${PB}battlesContainer .${PB}cellTime, .${PB}battlesContainer .${PB}cellScore { width: 10% !important; min-width: 10% !important; max-width: 10% !important; }
  .${PB}battlesContainer [data-tk-col="fund"] { flex: 1 1 auto !important; width: auto !important; min-width: 7% !important; max-width: none !important;
    justify-content: flex-end !important; padding-right: 1em !important; }
  /* header cells: the header row's height; row cells: 3em and centred like the game's own (short divider lines) */
  .${PB}battlesContainer [data-tk-col][data-tk-head] { align-self: stretch !important; height: auto !important; }
  .${PB}battlesContainer [data-tk-col]:not([data-tk-head]) { align-self: center !important; height: 3em !important; }
  /* between the name and the map: a short line (space above and below) instead of the full-height border */
  .${PB}battlesContainer [data-tk-col="map"]:not([data-tk-head]) { border-left: 0 !important; position: relative; }
  .${PB}battlesContainer [data-tk-col="map"]:not([data-tk-head])::before { content: ''; position: absolute; left: 0; top: 24%; bottom: 24%;
    width: 1px; background: rgba(255, 255, 255, .15); }
  .${PB}battlesContainer .${PB}cellPlayers { order: 2 !important; }
  .${PB}battlesContainer .${PB}cellTime { order: 3 !important; }
  .${PB}battlesContainer .${PB}cellScore { order: 4 !important; }
  .${PB}battlesContainer [data-tk-col][data-tk-col="map"] { order: 1 !important; }
  .${PB}battlesContainer [data-tk-col][data-tk-col="fund"] { order: 5 !important; }
  .${PB}battlesContainer [data-tk-head] { cursor: pointer; }
  .${PB}battlesContainer [data-tk-col] { box-sizing: border-box; display: flex; align-items: center; justify-content: center;
    gap: .25em; overflow: hidden; white-space: nowrap; padding: 0 .375em; }
  .${PB}battlesContainer [data-tk-col] > .tk-colt { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .tk-colt.tk-ticking { text-overflow: clip; }
  .tk-colt.tk-ticking > span { display: inline-block; }
  .${PB}battlesContainer th { cursor: pointer; }
  [data-tk-fundhidden] { display: none !important; }
  [data-tk-namewide] { width: 100% !important; }
`;
function listColumns() {
  const box = document.querySelector(`.${PB}battlesContainer`);
  let st = document.getElementById('tk-bl-cols');
  const on = settings.listColumns !== false;
  if (!box || !on) {
    if (st && !on) st.remove();
    if (!on) {
      document.querySelectorAll('[data-tk-col]').forEach((e) => e.remove());
      document.querySelectorAll('[data-tk-fundhidden]').forEach((e) => e.removeAttribute('data-tk-fundhidden'));
      document.querySelectorAll('[data-tk-namewide]').forEach((e) => e.removeAttribute('data-tk-namewide'));
      hud._sortCol = null;
      document.querySelectorAll('[data-tk-sorted]').forEach(unsortRows);
    }
    return;
  }
  if (!st) { st = document.createElement('style'); st.id = 'tk-bl-cols'; st.textContent = BL_COLS_CSS; document.head.append(st); }
  const nav = window.__tkNav, store = hud._blOn && hud._blStore ? hud._blStore : lobbyStore();
  const anyRow = box.querySelector(BL_CELL);
  const flex = !anyRow || getComputedStyle(anyRow.parentElement).display === 'flex';
  const cell = (row, kind, like) => {
    let c = row.querySelector(`:scope > [data-tk-col="${kind}"]`);
    if (!c) {
      c = document.createElement('div');
      c.setAttribute('data-tk-col', kind);
      row.append(c);
    }
    // the look of a game cell, without its column class (that one has the game cell's order) and
    // without the header's "this column is sorted" highlight
    const cls = like ? like.className.split(/\s+/).filter((x) => x !== `${PB}cellTime` && x !== 'TableComponentStyle-activeHeaderColumn').join(' ') : '';
    if (like && c.className !== cls) c.className = cls;
    if (!flex) { // (no flex order: put it in place)
      const after = kind === 'map' ? row.firstElementChild : row.lastElementChild;
      if (after !== c && after.nextElementSibling !== c) after.after(c);
    }
    return c;
  };
  // (measured after all rows are written, all at once: one row at a time, the browser laid the whole list out again for each, 0.3.1)
  const fits = [], colours = [];
  const text = (c, t) => {
    let s = c.querySelector(':scope > .tk-colt');
    if (!s || !s.firstElementChild) {
      c.textContent = '';
      s = document.createElement('span'); s.className = 'tk-colt';
      s.append(document.createElement('span'));
      c.append(s);
      c.addEventListener('mouseenter', () => tickerStart(s));
      c.addEventListener('mouseleave', () => tickerStop(s));
    }
    if (s._full !== t) { tickerStop(s); s._full = t; s._fitKey = null; }
    fits.push(s);
    if (c.title) c.title = '';
  };
  // header: "MAP" after the name, the crystal over the fund
  const head = box.querySelector(`.${PB}cellPlayers.${PB}alignment`);
  const headRow = head && head.parentElement;
  let crystal = null;
  // rows
  for (const pc of box.querySelectorAll(BL_CELL)) {
    const row = pc.parentElement;
    if (!row) continue;
    const time = row.querySelector(`:scope > .${PB}cellTime`) || pc;
    // the map
    const id = reactBattleId(pc);
    let map = null;
    try { map = id != null && nav && nav.battleMap && store ? nav.battleMap(store, id) : null; } catch (e) { map = null; }
    text(cell(row, 'map', time), map || '');
    // the fund: the name cell's right part (the crystal and the number) moves to its own column
    const name = row.querySelector(`:scope > .${PB}cellName`);
    const parts = name ? [...name.children] : [];
    // the fund: the crystal and a number (not just any picture: while a row is hovered the game shows the
    // battle's option icons in this cell instead, and those were taken for the fund and hidden)
    const isFund = (el) => !!el && !!el.querySelector('img') && /^[\d\s  .,]+$/.test(el.textContent.trim()) && /\d/.test(el.textContent);
    const last = parts.length >= 2 ? parts[parts.length - 1] : null;
    const fund = last && isFund(last) ? last : null;
    // (the game puts the name back into the same elements after the hover: marks that don't fit any more
    // go, or the name stayed hidden)
    for (const ch of parts) {
      if (ch !== fund && ch.hasAttribute('data-tk-fundhidden')) ch.removeAttribute('data-tk-fundhidden');
      if (!(fund && ch === parts[0]) && ch.hasAttribute('data-tk-namewide')) ch.removeAttribute('data-tk-namewide');
    }
    const fc = cell(row, 'fund', time);
    if (fund) {
      if (!fund.hasAttribute('data-tk-fundhidden')) fund.setAttribute('data-tk-fundhidden', '');
      if (!parts[0].hasAttribute('data-tk-namewide')) parts[0].setAttribute('data-tk-namewide', '');
      const img = fund.querySelector('img');
      crystal = crystal || img;
      const t = fund.textContent.trim();
      if (fc._t !== t) { // (while the row is hovered the game shows options instead: the last value stays)
        fc._t = t;
        fc.textContent = '';
        const i = img.cloneNode(true);
        i.style.cssText = 'width:.75em;height:.75em;flex:none';
        const s = document.createElement('span');
        s.className = 'tk-colt';
        s.textContent = t;
        const num = [...fund.querySelectorAll('*')].find((e) => !e.children.length && e.textContent.trim());
        colours.push([s, num || fund]);
        fc.append(i, s);
      }
    }
  }
  const seen = colours.map(([, from]) => getComputedStyle(from).color);
  colours.forEach(([s], i) => { s.style.color = seen[i]; });
  fitTexts(fits);
  if (headRow) {
    const hTime = headRow.querySelector(`:scope > .${PB}cellTime`) || head;
    if (crystal) hud._crystalSrc = crystal.src;
    sortHeader(cell(headRow, 'map', hTime), 'map', hTime, headRow);
    sortHeader(cell(headRow, 'fund', hTime), 'fund', hTime, headRow);
    const s = clientSort();
    for (const th of headRow.children) if (!th.hasAttribute('data-tk-col')) gameArrows(th, !!s);
    if (!headRow._tkSortWatch) {
      headRow._tkSortWatch = true;
      headRow.addEventListener('click', (e) => gameHeaderClick(e, headRow), true);
    }
  }
  clientSortRows(box);
}

/*
 * The client's sortable headers (map, fund): a copy of the duration header, so the icon and the
 * sort arrows are the game's own elements. The icon is a mask shape (the clock): for the map its
 * shape becomes a pin, for the fund it shows the crystal picture; size and spacing stay the game's.
 * Click: descending, ascending, back to the default (map descending).
 */
const MAP_MASK = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="5 2 14 20">'
  + '<path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.6A2.6 2.6 0 1 1 12 6.4a2.6 2.6 0 0 1 0 5.2z"/></svg>')}")`;
// 1st click: down arrow (map A to Z, the default; fund highest first); 2nd: up arrow; 3rd: the default
function sortHeader(h, kind, hTime, headRow) {
  h.setAttribute('data-tk-head', kind);
  h.classList.remove('TableComponentStyle-activeHeaderColumn');
  if (!h._built) {
    h._built = true;
    h.textContent = '';
    const copy = hTime.cloneNode(true);
    const arrows = copy.querySelector('.TableComponentStyle-commonSort');
    const icon = arrows && arrows.previousElementSibling;
    if (icon) icon.setAttribute('data-tk-icon', '');
    while (copy.firstChild) h.append(copy.firstChild);
    h.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const s = clientSort();
      if (s && s.col === kind && s.dir === -1) hud._sortDir = 1; // 2nd click: ascending
      else if (s && s.col === kind) { hud._sortCol = 'map'; hud._sortDir = -1; } // 3rd: the default
      else { hud._sortCol = kind; hud._sortDir = -1; } // 1st: descending
      listTick();
    });
    for (const t of ['mousedown', 'pointerdown', 'mouseup']) h.addEventListener(t, (e) => e.stopPropagation());
  }
  const icon = h.querySelector('[data-tk-icon]');
  if (icon && kind === 'map' && !icon.hasAttribute('data-tk-pin')) {
    icon.setAttribute('data-tk-pin', '');
    icon.style.webkitMaskImage = MAP_MASK;
    icon.style.maskImage = MAP_MASK;
    // the pin is narrower than the round clock: its box as wide as the pin, so the game's own
    // spacing to the arrows is what shows
    // (in em, so it scales with the game's interface like the height does)
    const ics = getComputedStyle(icon);
    const hgt = parseFloat(ics.height), fs = parseFloat(ics.fontSize);
    if (hgt > 0 && fs > 0) { icon.style.width = `${((hgt * 0.7) / fs).toFixed(3)}em`; icon.style.minWidth = icon.style.width; }
  }
  if (icon && kind === 'fund' && hud._crystalSrc && !icon.style.backgroundImage) {
    icon.style.webkitMaskImage = 'none';
    icon.style.maskImage = 'none';
    icon.style.background = `url("${hud._crystalSrc}") center / contain no-repeat`;
  }
  const s = clientSort();
  const on = s && s.col === kind ? s.dir : 0;
  if (h.title) h.title = '';
  // 1st click: the down arrow green (as the game's 1st click), 2nd: the up arrow
  paintArrows(h, on === 1, on === -1);
}
/** The client's sort in effect: { col: 'map' | 'fund', dir: -1 1st click (down arrow; map A-Z, fund
 *  highest first) / 1 2nd click }, or null (the game's). When the list opens: map A-Z. */
function clientSort() {
  if (hud._sortCol === undefined) { hud._sortCol = 'map'; hud._sortDir = -1; }
  return hud._sortCol ? { col: hud._sortCol, dir: hud._sortDir } : null;
}
/** The game's own arrows: grey while the client sorts, the game's colours otherwise. */
function gameArrows(th, grey) {
  const a = th.querySelectorAll(SORT_ARROW);
  if (grey) paintArrows(th, false, false);
  else a.forEach((x) => { if (x.hasAttribute('data-tk-painted')) { x.style.backgroundColor = ''; x.removeAttribute('data-tk-painted'); } });
}
/*
 * The game's sort arrows: two elements (TableComponentStyle-sortIndicatorUpDown), a mask shape
 * filled with the background colour: green when active. The client paints them inline (the up
 * one = descending, as the game's default column shows it), grey taken from an inactive arrow.
 */
const SORT_ARROW = '.TableComponentStyle-sortIndicatorUpDown';
const SORT_GREEN = 'rgb(118, 255, 51)';
function sortGrey() {
  if (hud._sortGrey) return hud._sortGrey;
  for (const a of document.querySelectorAll(SORT_ARROW)) {
    if (a.hasAttribute('data-tk-painted') || a.closest('[data-tk-col]')) continue;
    const c = getComputedStyle(a).backgroundColor;
    if (c && c !== SORT_GREEN && c !== 'rgba(0, 0, 0, 0)') { hud._sortGrey = c; return c; }
  }
  return 'rgba(191, 213, 255, .6)';
}
function paintArrows(cell, up, down) {
  const a = cell.querySelectorAll(SORT_ARROW);
  if (a.length !== 2) return;
  const grey = sortGrey();
  [[a[0], up], [a[1], down]].forEach(([el, on]) => {
    const c = on ? SORT_GREEN : grey;
    if (el.style.backgroundColor !== c) el.style.backgroundColor = c;
    el.style.filter = '';
    el.setAttribute('data-tk-painted', '');
  });
}
/** The game's table (its React state: selectedColumnIndex, reversedSorting) from a header cell. */
function reactTable(el) {
  const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
  let f = k && el[k];
  for (let i = 0; f && i < 25; i++, f = f.return) {
    const p = f.memoizedProps;
    if (f.stateNode && f.stateNode.setState && p && 'defaultSelectedColumnIndex' in p) return f.stateNode;
  }
  return null;
}
function reactTableState(el) {
  const t = reactTable(el);
  if (!t) return null;
  const s = t.state || {};
  return { table: t, explicit: s.selectedColumnIndex != null, index: s.selectedColumnIndex != null ? s.selectedColumnIndex : t.props.defaultSelectedColumnIndex, reversed: !!s.reversedSorting };
}
/*
 * A click on one of the game's own column headers: the map sort ends; and a column sorted the
 * second way (the game's 2nd click) goes back to the game's default order on the 3rd click
 * (the game would only flip it again).
 */
function gameHeaderClick(e, headRow) {
  const th = e.target.closest && e.target.closest('th, [scope]');
  if (!th || th.parentElement !== headRow || th.hasAttribute('data-tk-col')) return;
  const st = reactTableState(th);
  const index = [...headRow.children].filter((c) => !c.hasAttribute('data-tk-col')).indexOf(th);
  if (clientSort()) {
    // from the client's sort to this column: the game's 1st click (descending), whatever it had before
    hud._sortCol = null;
    if (st && st.explicit && st.index === index) {
      e.preventDefault(); e.stopPropagation();
      try { st.table.setState({ selectedColumnIndex: index, reversedSorting: true }); } catch (err) { hud.warn('sort', err); }
    }
    listTick();
    return;
  }
  if (!st) return;
  if (st.explicit && st.index === index && !st.reversed) {
    // 3rd click: back to the default (map, descending)
    e.preventDefault(); e.stopPropagation();
    try { st.table.setState({ selectedColumnIndex: null, reversedSorting: false }); } catch (err) { hud.warn('reset sort', err); }
    hud._sortCol = 'map'; hud._sortDir = -1;
    listTick();
  }
}
function unsortRows(parent) {
  parent.removeAttribute('data-tk-sorted');
  parent.style.display = ''; parent.style.flexDirection = '';
  [...parent.children].forEach((r) => { r.style.order = ''; r.style.marginTop = ''; r.style.marginBottom = ''; });
}
/** The client's sort (map / fund): the rows get a CSS order (their container is a flex column meanwhile). */
function clientSortRows(box) {
  const rows = [...box.querySelectorAll(BL_CELL)].map((c) => c.parentElement).filter(Boolean);
  const parent = rows.length ? rows[0].parentElement : null;
  if (!parent) return;
  const s = clientSort();
  const dir = s ? s.dir : 0;
  if (!dir) {
    if (parent.hasAttribute('data-tk-sorted')) unsortRows(parent);
    return;
  }
  if (!parent.hasAttribute('data-tk-sorted')) {
    // the gap between rows as the game has it: in a flex column margins add up instead of merging,
    // so each row keeps its top margin and the bottom one makes up the rest of the gap
    const gap = rows.length >= 2 ? Math.max(0, rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().bottom) : 0;
    const top = parseFloat(getComputedStyle(rows[0]).marginTop) || 0;
    parent.setAttribute('data-tk-sorted', `${top},${Math.max(0, gap - top)}`);
    if (getComputedStyle(parent).display !== 'flex') { parent.style.display = 'flex'; parent.style.flexDirection = 'column'; }
  }
  const [mt, mb] = parent.getAttribute('data-tk-sorted').split(',').map((v) => `${parseFloat(v) || 0}px`);
  rows.forEach((r) => { if (r.style.marginTop !== mt) r.style.marginTop = mt; if (r.style.marginBottom !== mb) r.style.marginBottom = mb; });
  // the value: the map name, or the fund as a number; rows without one go last
  const valueOf = (r) => {
    if (s.col === 'fund') { const f = r.querySelector(':scope > [data-tk-col="fund"]'); const n = f && f._t ? parseInt(f._t.replace(/\D/g, ''), 10) : NaN; return Number.isFinite(n) ? n : null; }
    const m = r.querySelector(':scope > [data-tk-col="map"] .tk-colt');
    return m?._full || m?.textContent || null;
  };
  const cmp = (a, b) => (typeof a === 'number' ? a - b : a.localeCompare(b));
  // 1st click (dir -1): the map A to Z, the fund highest first; 2nd click the other way
  const sign = s.col === 'map' ? -dir : dir;
  const sorted = rows.map((r, i) => ({ r, i, v: valueOf(r) }))
    .sort((a, b) => (a.v != null && b.v != null ? sign * cmp(a.v, b.v) : a.v != null ? -1 : b.v != null ? 1 : 0) || a.i - b.i);
  sorted.forEach((x, i) => { const o = String(i); if (x.r.style.order !== o) x.r.style.order = o; });
}
/*
 * A map name too long for its cell scrolls while the mouse is on it: to its end and back, again and
 * again, with a short stop at each end (like the game's long nicknames; no highlight). Idle it ends
 * in "...".
 */
/*
 * A name too long for its cell, cut by the client: the longest start that fits plus "…" (the
 * browser's own "…" leaves the rest of a letter empty on the right; this way the text is as wide
 * as it is, and the cell centres it with the same space on both sides).
 */
function fitTexts(list) {
  const todo = [];
  for (const s of list) {
    const cell = s.parentElement, inner = s.firstElementChild;
    if (!cell || !inner || s._tick) continue;
    const cs = getComputedStyle(cell);
    const avail = cell.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const full = s._full || '', key = `${full}|${avail}|${cs.fontSize}|${cs.fontFamily}|${cs.letterSpacing}`;
    if (s._fitKey === key) continue;
    s._fitKey = key;
    todo.push({ s, inner, avail, full, lo: 0, hi: full.length });
  }
  const cut = (t, n) => `${t.full.slice(0, n).trimEnd()}…`;
  for (const t of todo) { t.s._fit = t.full; t.inner.textContent = t.full; }
  const long = todo.filter((t) => t.avail > 0 && t.inner.offsetWidth > t.avail);
  // the longest start that fits with "…": each round halves what's left, for all of them together
  for (let open = long.filter((t) => t.lo < t.hi); open.length; open = open.filter((t) => t.lo < t.hi)) {
    for (const t of open) { t.mid = Math.ceil((t.lo + t.hi) / 2); t.inner.textContent = cut(t, t.mid); }
    const fit = open.map((t) => t.inner.offsetWidth <= t.avail);
    open.forEach((t, i) => { if (fit[i]) t.lo = t.mid; else t.hi = t.mid - 1; });
  }
  for (const t of long) { t.s._fit = cut(t, t.lo); t.inner.textContent = t.s._fit; }
}
function tickerStart(s) {
  tickerStop(s);
  if (!s._fit || s._fit === s._full) return; // fits: nothing to scroll
  const inner = s.firstElementChild;
  inner.textContent = s._full;
  s.classList.add('tk-ticking');
  const dist = inner.scrollWidth - s.clientWidth;
  if (dist <= 0) { tickerStop(s); return; }
  const move = Math.max(600, (dist / 35) * 1000), stop = 700, total = 2 * (move + stop);
  s._tick = inner.animate([
    { transform: 'translateX(0)', offset: 0 },
    { transform: 'translateX(0)', offset: stop / total },
    { transform: `translateX(-${dist}px)`, offset: (stop + move) / total },
    { transform: `translateX(-${dist}px)`, offset: (2 * stop + move) / total },
    { transform: 'translateX(0)', offset: 1 },
  ], { duration: total, iterations: Infinity, easing: 'linear' });
}
function tickerStop(s) {
  if (s._tick) { s._tick.cancel(); s._tick = null; }
  s.classList.remove('tk-ticking');
  if (s._fit != null && s.firstElementChild && s.firstElementChild.textContent !== s._fit) s.firstElementChild.textContent = s._fit;
}
function listFriends() {
  const cells = document.querySelectorAll(BL_CELL);
  const mine = document.querySelectorAll('[data-tk-ft]');
  const nav = window.__tkNav, store = hud._blOn && hud._blStore ? hud._blStore : lobbyStore();
  if (!cells.length || settings.listFriends === false || !nav || !nav.friendTeams || !store || !nav.loaded(store)) {
    mine.forEach((e) => e.remove());
    return;
  }
  const data = settings.friendBattles !== false && nav.friendBattles && friendSnapshot(nav, store, friendSession(nav, store));
  const byHex = data?.byBattle || new Map();
  if (!data) for (const t of nav.friendTeams(store) || []) { const k = longHex(t.battle); if (k) byHex.set(k, t); }
  for (const cell of cells) {
    // the list and the tiles only, not the selected battle's preview on the right
    if (!cell.closest(`.${PB}battlesContainer, .${PB}scrollBattlePick`)) {
      cell.querySelectorAll(':scope > [data-tk-ft]').forEach((e) => e.remove());
      continue;
    }
    const id = reactBattleId(cell);
    const t = id != null ? byHex.get(longHex(id)) : null;
    const spans = [...cell.children].filter((c) => !c.hasAttribute('data-tk-ft'));
    // A recycled row can spend a frame with no counts at all.
    if (!t || !spans.length) {
      cell.querySelectorAll(':scope > [data-tk-ft]').forEach(el => el.remove());
      continue;
    }
    const team = spans.length >= 3; // "a", "VS", "b"; DM has one count
    const want = { a: team ? t.a : 0, b: team ? t.b : (t.a || 0) + (t.b || 0) + (t.none || 0) };
    if (!want.a && !want.b && !cell.querySelector(':scope > [data-tk-ft]')) continue;
    // out of the flow (the counts stay where the game has them), 10px beside the first / last count
    const cr = cell.getBoundingClientRect();
    const first = spans[0].getBoundingClientRect(), last = spans[spans.length - 1].getBoundingClientRect();
    for (const side of ['a', 'b']) {
      let el = cell.querySelector(`:scope > [data-tk-ft="${side}"]`);
      const n = want[side];
      if (!n) { if (el) el.remove(); continue; }
      if (!el || el.lastChild.textContent !== String(n)) {
        if (el) el.remove();
        el = friendBadge(side, n);
        if (getComputedStyle(cell).position === 'static') cell.style.position = 'relative';
        cell.append(el);
      }
      const prop = side === 'a' ? 'right' : 'left', other = side === 'a' ? 'left' : 'right';
      // 10px beside the counts at a 16px cell font (scales with the game's interface)
      const gap = (parseFloat(getComputedStyle(cell).fontSize) || 16) * 0.625;
      const px = `${Math.round(side === 'a' ? cr.right - first.left + gap : last.right - cr.left + gap)}px`;
      if (el.style[prop] !== px) el.style[prop] = px;
      // a very small window: no room beside the team sizes, so no pill (instead of overlapping them)
      const er = el.getBoundingClientRect();
      const fits = er.left >= cr.left - 0.5 && er.right <= cr.right + 0.5;
      const vis = fits ? '' : 'hidden';
      if (el.style.visibility !== vis) el.style.visibility = vis;
      if (el.style[other]) el.style[other] = '';
    }
  }
}
/**
 * The game's "PRO" label under ONLINE is hidden while the client's line shows the battle (that
 * line says the type itself). Hidden, not changed: the game redraws it. (b null: shown again.)
 */
function friendFormat(box, b) {
  const online = box.firstElementChild;
  if (online && online.style.marginTop) online.style.marginTop = ''; // (0.1.60 moved ONLINE; not any more)
  const own = box.querySelector(':scope > [data-tk-fmt]');
  const label = [...box.children].find((c) => c !== online && !c.hasAttribute('data-tk-fmt'));
  // (a private battle: the game shows no type there; the client's, PRO battles too (0.2.22, his wish))
  const text = b && b.formatName && (b.priv || (b.formatId && b.formatId !== 'CLASSIC')) ? b.formatName : null;
  // the type ("Railgun Master", the game's "PRO battles") as big as the map line under it (.875em of the row)
  const row = box.closest('[id]');
  const rowSize = b && row ? parseFloat(getComputedStyle(row).fontSize) : 0;
  const size = b && rowSize > 0 ? `${Math.round(rowSize * 0.875 * 10) / 10}px` : '';
  // ... and in the map line's font (the row's; the game's label has its own), normal weight
  const font = b && row ? getComputedStyle(row).fontFamily : '';
  const looks = (x) => {
    if (x.style.fontSize !== size) x.style.fontSize = size;
    if (x.style.fontFamily !== font) x.style.fontFamily = font;
    const w = b ? '400' : '';
    if (x.style.fontWeight !== w) x.style.fontWeight = w;
  };
  // A private battle: the game draws no type under ONLINE and gives ONLINE its looser "not in a battle" style (line
  // height 1.375rem instead of 18px, module 82347's status block). The client's type there takes the looks of a public
  // battle's row (its ONLINE and label classes, learnt from one on screen, kept: localStorage tk-frpub); none seen yet:
  // ONLINE left as the game has it and a plain line laid over the room right under it (the game's label class alone is
  // placed elsewhere, a line in the flow lifted ONLINE: his tests).
  if (hud._frPub === undefined) { try { hud._frPub = JSON.parse(localStorage.getItem('tk-frpub')) || null; } catch (e) { hud._frPub = null; } }
  if (label && b && !b.priv && online) {
    const p = hud._frPub;
    if (!p || p.online !== online.className || p.label !== label.className || p.tag !== label.tagName) {
      hud._frPub = { online: online.className, label: label.className, tag: label.tagName };
      try { localStorage.setItem('tk-frpub', JSON.stringify(hud._frPub)); } catch (e) { /* next time */ }
    }
  }
  if (online) {
    const priv = !!(text && b && b.priv);
    if (online._tkSet != null && online.className !== online._tkSet) { online._tkCls = online.className; online._tkSet = null; }
    if (priv) {
      if (online._tkSet == null) online._tkCls = online.className;
      const cls = hud._frPub ? hud._frPub.online : online._tkCls;
      if (online.className !== cls) online.className = cls;
      online._tkSet = cls;
    } else if (online._tkSet != null) {
      online.className = online._tkCls;
      online._tkSet = null;
    }
  }
  if (!text) {
    if (own) own.remove();
    if (label && label.style.display === 'none') label.style.display = '';
    if (label) looks(label);
    return;
  }
  if (label && (label.style.fontSize || label.style.fontFamily || label.style.fontWeight)) { label.style.fontSize = ''; label.style.fontFamily = ''; label.style.fontWeight = ''; }
  let el = own;
  if (!el) {
    el = document.createElement(label ? label.tagName : hud._frPub ? hud._frPub.tag : 'div');
    el.setAttribute('data-tk-fmt', '');
    (label || online || box.lastChild).after(el);
  }
  const elCls = label ? label.className : hud._frPub ? hud._frPub.label : '';
  if (el.className !== elCls) el.className = elCls;
  const plain = !elCls;
  if (plain !== (el.style.position === 'absolute')) {
    el.style.position = plain ? 'absolute' : '';
    el.style.right = plain ? '0' : '';
    el.style.whiteSpace = plain ? 'nowrap' : '';
    el.style.color = plain ? 'rgba(255,255,255,.62)' : '';
    el.style.lineHeight = plain ? '1.2' : '';
  }
  if (plain && online) {
    if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    // (ONLINE's line is 1.375rem there, the type's 18px further down in a public row: the text's bottom, not the line's)
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const top = `${Math.round(online.offsetTop + online.offsetHeight - rem * 0.125)}px`;
    if (el.style.top !== top) el.style.top = top;
  } else if (el.style.top) el.style.top = '';
  if (el.textContent !== text) el.textContent = text;
  if (label && label.style.display !== 'none') label.style.display = 'none';
  looks(el);
}

