// Keep the native sortable cells and their handlers. Use the same order as
// Tab, with separate kills and deaths and the game's own rewards at the end.
const RESULT_COL = {
  name: '.BattleKillBoardComponentStyle-col1', proName: '.BattleKillBoardComponentStyle-col1WithOutStar',
  gs: '.BattleKillBoardComponentStyle-col2', score: '.BattleKillBoardComponentStyle-col3',
  kills: '.BattleKillBoardComponentStyle-col4', deaths: '.BattleKillBoardComponentStyle-col5',
  kdr: '.BattleKillBoardComponentStyle-col6', crystals: '.BattleKillBoardComponentStyle-col7', stars: '.BattleKillBoardComponentStyle-col8',
};
const RESULT_EXTRAS = { device: 'Turret', defence: 'Hull', modules: 'Protection' };
function resultTableCss() {
  const box = '[data-tk-results]', col = RESULT_COL;
  const row = `${box} :is(tr, [data-tk-head2])`;
  const head = `${box} :is(thead tr, [data-tk-head2])`;
  const layout = [
    ['score', 5.6], ['kd', 3.7, col.kills], ['kd', 3.7, col.deaths], ['kdr', 4.8], ['gs', 5.6],
    ['device', 4.3], ['defence', 4.3], ['modules', 10.5], ['crystals', 6], ['stars', 4.5],
  ];
  const show = Object.fromEntries(RESULT_OPTIONS.map(it => [it.result, resultOptionOn(it)]));
  // Reserve room for each value, then share spare space between the columns
  // actually present in this mode. The same flex bases apply to both headers.
  const rules = layout.map(([key, width, cell = col[key] || '.tk-result-' + key], i) => {
    const style = show[key] ? `order: ${i + 1}; flex: 1 0 ${width}em !important;` : 'display: none !important;';
    return `${row} > ${cell} { ${style} }`;
  });
  return `
${row} > :is(th,td,[class*="BattleKillBoardComponentStyle-col"],.tk-result-cell) {
  box-sizing: border-box; min-width: 0; white-space: nowrap; font-variant-numeric: tabular-nums;
}
${row} > :is(${col.name},${col.proName}) { flex: 2 1 17em !important; overflow: hidden; }
${rules.join('\n')}
/* Center the labels over the numbers. Keep the sort arrows beside the
   label without counting them towards its width. */
${head} > :not(:first-child) > :first-child { margin-inline: 0 !important; }
${head} > :not(:first-child) > .TableComponentStyle-commonSort {
  width: .75em !important; margin-inline: .35em -1.1em !important;
}
${head} > :not(.TableComponentStyle-activeHeaderColumn, :hover) > .TableComponentStyle-commonSort { opacity: .48; }
${box} td:is(${col.score},${col.gs},${col.crystals}) { box-shadow: inset 1px 0 #ffffff1a; }
${box} tbody tr#selfUserBg { box-shadow: inset .22em 0 #adff65, inset 0 0 0 1px #adff65b8 !important; }
${box} td${col.score} span { color: #ffda82; }
html:not([data-tk-legacyend]) ${box} td${col.gs} [class*="GearScoreStyle-gs_"] {
  -webkit-text-fill-color: color-mix(in srgb, currentColor 52%, white);
}
${box} td[data-tk-ratio="positive"] span { color: #79f1bf; }
${box} td[data-tk-ratio="negative"] span { color: #ffa299; }
${box} thead tr { background-color: #0006; border-radius: .25em; }
${row} > .tk-result-cell {
  display: flex; height: 100%; align-items: center; justify-content: center;
  cursor: default !important; color: white; gap: .16em;
}
${row} > .tk-result-cell > b { margin: 0 !important; color: #bfd5ff; font: 500 .875em BaseFontMedium,FallbackFontMedium,sans-serif; text-transform: uppercase; }
html[data-tk-legacyend] ${row} > .tk-result-cell > b { color: white; text-shadow: 0 1px 2px #0007; }
${box} td.tk-result-cell { background: #0003; }
${box} [data-tk-result-device], ${box} .tk-result-module { cursor: help !important; }
${box} [data-tk-result-device]:hover, ${box} .tk-result-module:hover { background-color: #daedff20; }
${box} .tk-result-icon { display: block; width: 1.18em; height: 1.18em; mask: center / contain no-repeat; background: white; margin: 0 !important; }
${box} .tk-result-icon + .tk-result-icon { opacity: .75; }
${row} > td.tk-result-modules { gap: 0; }
${box} .tk-result-module { display: flex; align-items: center; justify-content: center; flex-direction: column; width: 25%; margin: 0 !important; height: 100%; }
${box} .tk-result-module h3 { margin: 0; padding: 0; font: 500 .84em/1 BaseFontMedium,FallbackFontMedium,sans-serif; color: inherit; }
${box} .tk-result-module h3::after { content: '%'; font-size: .82em; }
${box} .tk-result-totals { display: ${show.totals ? 'flex' : 'none'}; justify-content: center; align-items: center; gap: .75em; padding-top: .65em; color: white; }
${box} .tk-result-totals > span { display: flex; gap: .18em; align-items: center; font: 500 .92em BaseFontMedium,FallbackFontMedium,sans-serif; }
`;
}

// React reuses rows during sorting. Identify the player by the exact Kotlin
// Long, even for IDs larger than JS's safe integer range or identical names.
function resultPlayerId(cell, ids) {
  const key = Object.keys(cell).find(k => k.startsWith('__reactFiber$'));
  for (let f = key && cell[key], i = 0; f && i < 10; i++, f = f.return) {
    const stat = (f.stateNode?.props || f.memoizedProps)?.itemKey;
    if (!stat) continue;
    if (ids.has(stat)) return ids.get(stat);
    try {
      const id = /^UserBattleStat\(id=(-?\d+),/.exec(String(stat))?.[1];
      if (id && typeof stat === 'object') ids.set(stat, id);
      return id;
    }
    catch { return; }
  }
}

function resultIcon(url, color) {
  const icon = h('i', { class: 'tk-result-icon -maskImage' });
  icon.style.maskImage = 'url(' + JSON.stringify(url) + ')';
  if (color) icon.style.backgroundColor = color;
  return icon;
}
function resultModule(mod, own, total) {
  const type = tabModuleType({ maskImage: mod.icon });
  const color = own && type === own ? '#fe6666' : TAB_PROTECTION[type];
  const icon = resultIcon(mod.icon, color);
  const el = total ? h('span', {}, icon, '×' + total)
    : h('span', { class: 'tk-result-module' }, icon, h('h3', {}, String(mod.amount)));
  if (color === '#fe6666') el.style.color = color;
  return el;
}
function resultCell(key, data, own, header) {
  const cell = h(header ? 'th' : 'td', { class: 'tk-result-cell tk-result-' + key });
  if (header) cell.append(h('b', {}, RESULT_EXTRAS[key]));
  else if (key === 'modules') {
    for (const mod of data?.modules || []) cell.append(resultModule(mod, own));
  } else {
    const part = key === 'device' ? 'weapon' : 'hull';
    if (data?.[part + 'Icon']) {
      cell.append(resultIcon(data[part + 'Icon']));
      if (data[part + 'DeviceIcon']) cell.append(resultIcon(data[part + 'DeviceIcon']));
      if (data[part + 'Device']) cell.dataset.tkResultDevice = data[part + 'Device'];
    }
  }
  if (!cell.hasChildNodes()) cell.textContent = '–';
  return cell;
}

// A finished battle's loadouts are immutable. Resolve the game assets once
// per mounted table, then only rebind rows which changed after a sort.
const resultBoards = new WeakMap();
function resultTableUpdate(box) {
  const table = box?.querySelector('table');
  const head = table?.querySelector('thead tr');
  if (!head?.querySelector('th' + RESULT_COL.score)) return;
  const cells = table.querySelectorAll('tbody td' + RESULT_COL.gs);
  if (!cells.length) return;
  let board = resultBoards.get(table);
  if (!board) {
    board = { ids: new WeakMap() };
    resultBoards.set(table, board);
    box.toggleAttribute('data-tk-results', true);
    if (!tabEquipmentRoots.has(box)) {
      tabEquipmentRoots.add(box);
      tabEquipmentHover(box);
    }
  }
  if (!board.players) {
    const store = lobbyStore() || hud._store;
    const players = store && window.__tkNav?.endEquipment?.(store);
    if (players?.length) board.players = new Map(players.map(p => [p.id, p]));
  }
  const rows = [], totals = new Map();
  let own;
  for (const cell of cells) {
    const row = cell.parentElement;
    const player = board.players?.get(resultPlayerId(cell, board.ids));
    rows.push({ row, player });
    if (row.id === 'selfUserBg' && player) own = tabModuleType({ maskImage: player.weaponIcon });
    for (const mod of player?.modules || []) {
      if (!totals.has(mod.icon)) totals.set(mod.icon, { mod, count: 0 });
      totals.get(mod.icon).count++;
    }
    const ratio = row.querySelector('td' + RESULT_COL.kdr);
    if (ratio) {
      const k = Number(row.querySelector('td' + RESULT_COL.kills)?.textContent);
      const d = Number(row.querySelector('td' + RESULT_COL.deaths)?.textContent);
      const color = k > d ? 'positive' : k < d ? 'negative' : '';
      if (ratio.dataset.tkRatio !== color) ratio.dataset.tkRatio = color;
    }
  }
  const keys = [];
  if (rows.some(r => r.player?.weaponIcon)) keys.push('device');
  if (rows.some(r => r.player?.hullIcon)) keys.push('defence');
  if (totals.size) keys.push('modules');
  const layout = keys.join() + ':' + own;
  if (board.layout !== layout) {
    board.layout = layout;
    board.bound = new WeakMap();
  }
  const fill = (row, player, header) => {
    const last = board.bound.get(row);
    if (last && last.player === player && row.lastElementChild === last.end) return;
    for (const old of row.querySelectorAll(':scope > .tk-result-cell')) old.remove();
    for (const key of keys) row.append(resultCell(key, player, own, header));
    board.bound.set(row, { player, end: row.lastElementChild });
  };
  fill(head, null, true);
  for (const { row, player } of rows) fill(row, player, false);

  const counts = [...totals.values()].sort((a, b) => b.count - a.count || a.mod.type.localeCompare(b.mod.type));
  const signature = own + ':' + counts.map(({ mod, count }) => mod.type + count).join();
  if (board.totals !== signature) {
    board.totals = signature;
    box.querySelector('.tk-result-totals')?.remove();
    if (counts.length) box.append(h('div', { class: 'tk-result-totals' },
      ...counts.map(({ mod, count }) => resultModule(mod, own, count))));
  }
}
