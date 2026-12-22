// Both header and body are flex rows. Keep the game's DOM order for React,
// clicks and the native hiding rules. Nicknames fill any room left by F8.
function tabBoardCss() {
  const S = '.BattleTabStatisticComponentStyle-';
  const T = `${S}container ${TAB_TABLE} table`;
  const columns = TAB_COLS.filter(c => c.id !== 'modules');
  const layout = columns.map((c, i) => {
    const cells = c.client ? '[data-tk-kdr]' : [`th:nth-child(${c.n})`, ...c.cells.map(k => 'td' + S + k)].join(',');
    return `${T} tr > :is(${cells}) { order: ${i + 1}; flex: 0 0 var(--tk-width-${c.id}, ${c.width}em); }`;
  }).join('\n');
  return `
${S}container {
  --tk-team: #68dcff; --tk-score: #ffda82; --tk-lines: #ffffff20;
  --tk-tab-font: 500 .875em BaseFontMedium, FallbackFontMedium, sans-serif;
}
${S}container :is(${S}containerInsideTeams, ${S}containerInsideResults, ${S}containerInside) {
  background: rgba(14, 17, 20, .97);
  box-shadow: inset 0 0 0 1px #ffffff1a, 0 .45em 1.6em #00000073;
}
${S}container ${S}header {
  background: rgba(0, 0, 0, .45); border-color: var(--tk-lines); border-radius: .5rem .5rem 0 0;
}
/* The native option strip is a sibling of the header. Give it and the
   clock their own columns without moving React's nodes. The header spans
   the full width so the game's custom name / map hover still works. */
[data-tk-tab-clock] {
  display: grid !important; grid-template-columns: minmax(0, 1fr) max-content max-content;
  grid-template-rows: auto minmax(0, 1fr); justify-items: center; align-items: center;
}
[data-tk-tab-clock] > * { grid-column: 1 / -1; }
/* The game's flex cross-axis centering would center an overflowing list
   over the heading in grid layout. Confine scrolling to the middle row. */
[data-tk-tab-clock] > ${S}commonBlockScroll { grid-row: 2; align-self: stretch; min-height: 0; height: auto; }
[data-tk-tab-clock] > ${S}header {
  grid-row: 1; display: grid !important; grid-template-columns: subgrid; justify-items: start;
}
[data-tk-tab-clock] > ${S}header > :is(pre, span) {
  grid-area: 1 / 1; min-width: 0; max-width: 100%; margin-block: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
[data-tk-tab-clock] > ${S}header > span { margin-left: .75em; max-width: calc(100% - 1.5em); }
[data-tk-tab-clock] > ${S}header pre > span {
  display: inline-block; vertical-align: middle; max-width: calc(100% - 1.5em) !important;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
[data-tk-tab-clock] > ${S}commonContainerIconOptions {
  grid-area: 1 / 2; position: relative !important; inset: auto !important;
}
${S}colorIconBattleOptions { background-color: #bfd5ff !important; }
${S}colorIconBattleOptions:hover { background-color: white !important; }
#tk-battletimer {
  grid-area: 1 / 3; position: relative; display: flex; align-items: center; gap: .3em;
  pointer-events: none; margin: 0 .75em; white-space: nowrap; color: white;
  font: 500 1.125em/1.2 BaseFontMedium, FallbackFontMedium, sans-serif; font-variant-numeric: tabular-nums;
}
#tk-battletimer svg { width: .82em; height: .82em; flex: none; transform: translateY(-.03em); }
#tk-battletimer.done .num { color: #ffffff99; }
${S}redTeamTableContainer, html[data-tk-legacytab="red"] ${S}blueTeamTableContainer { --tk-team: #ff8a89; }
html[data-tk-legacytab="red"] ${S}redTeamTableContainer { --tk-team: #68dcff; }
${S}dmTableContainer {
  ${columns.map(c => `--tk-width-${c.id}: ${c.dm}em;`).join(' ')}
}
${T} tr > :is(td, th) { box-sizing: border-box; min-width: 0; border-left: none !important; }
${T} tr > :is(td${S}nicknameCell, th:first-child) {
  flex: 1 1 0; max-width: none !important; margin-right: 0 !important;
}
${T} tr > td${S}nicknameCell { padding: 0 .44em !important; }
${layout}
${T} thead tr th:first-child h2 { color: var(--tk-team); letter-spacing: .035em; margin-left: .55em; }
${T} thead tr th[data-tk-kdr] span { color: #b7cde5; font: var(--tk-tab-font); }
${T} thead tr th:nth-child(5) .-maskImage { background-color: var(--tk-score) !important; }
${T} thead tr th:nth-child(3) .-maskImage { background-color: #80dedf !important; }
${T} thead tr th:nth-child(4) .-maskImage { background-color: #bfaaff !important; }
${T} tr > :is(td${S}scoreCell, td${S}dlCell, td[data-tk-kdr]) {
  font-variant-numeric: tabular-nums; background: #00000030;
}
${T} tr > :is(td${S}scoreCell, td${S}gsCell, td${S}levelsCell, td${S}resistanceModuleCell) {
  box-shadow: inset 1px 0 var(--tk-lines);
}
${T} tr td${S}scoreCell span { color: var(--tk-score); }
${T} tr td[data-tk-kdr="positive"] span { color: #79f1bf; }
${T} tr td[data-tk-kdr="negative"] span { color: #ffa299; }
/* Lighten the game's solid gear colors on dark rows. Max GS has its own gradient. */
${T} tr td${S}gsCell [class*="GearScoreStyle-gs_"] {
  -webkit-text-fill-color: color-mix(in srgb, currentColor 70%, white);
}
${T} tbody tr:hover { box-shadow: inset 0 0 0 1px var(--tk-team) !important; }
html:not([data-tk-rp-spec]) ${T} tr${S}selectedRowBackGround,
html[data-tk-rp-spec] ${T} tr[data-tk-rp-who] {
  box-shadow: inset .22em 0 #adff65, inset 0 0 0 1px #adff65b8 !important;
}
`;
}
