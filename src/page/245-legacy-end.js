/*
 * Legacy Team Colors on the end screen (0.2.25, his wish, after a Flash screenshot): ALFA's players on top under an
 * orange-red title bar, BRAVO's below under a light blue one, GS white. The rows are the game's (height, gaps, rounded corners,
 * tints: his call after seeing Flash-like ones); only your own row is red in ALFA. The order comes from the patch
 * (legacyTeams, "end order"), the rows' team from their ids (blueCommand = BRAVO, enemyCommand = ALFA; your own row has
 * selfUserBg in either team: html[data-tk-legacyend] = your colour).
 * The game has one title row: it's the first block's bar (html[data-tk-legacyhead] = that block's colour). The second block's bar = a copy of the titles in the game's empty row between the teams
 * (#teamRowSpace; a click there = the same on the game's title). Not in DM, nor with the switch off: the game's look.
 */
const LEGACY_END = {
  red: { bar: 'rgb(207,89,36)', hi: 'rgb(226,110,54)' },
  blue: { bar: 'rgb(74,150,200)', hi: 'rgb(103,180,223)' },
};
function legacyEndCss() {
  const K = 'html[data-tk-legacyend] .BattleKillBoardComponentStyle-tableContainer';
  const B = `${K} table tbody`;
  const bar = (c) => `background: linear-gradient(${LEGACY_END[c].hi}, ${LEGACY_END[c].bar}) !important;`;
  return `html[data-tk-legacyend="red"] .BattleKillBoardComponentStyle-tableContainer table tbody #selfUserBg { background-color: rgba(254, 102, 102, .3) !important; }
html[data-tk-legacyhead="red"] .BattleKillBoardComponentStyle-tableContainer table thead tr { ${bar('red')} }
html[data-tk-legacyhead="blue"] .BattleKillBoardComponentStyle-tableContainer table thead tr { ${bar('blue')} }
${K} table thead tr, ${K} [data-tk-head2] { border-radius: .25rem; }
${B} #teamRowSpace { height: 4em !important; align-items: flex-end !important; }
${K} [data-tk-head2] { margin-bottom: .45em; }
${K} [data-tk-head2] { display: flex; justify-content: space-between; flex: 1 1 auto; height: 2.5em; }
${K} [data-tk-head2="red"] { ${bar('red')} }
${K} [data-tk-head2="blue"] { ${bar('blue')} }
${K} [data-tk-head2] > div { display: flex; align-items: center; justify-content: center; height: 2.5em; cursor: pointer; background: none !important; }
${K} [data-tk-head2] > div:first-child { justify-content: flex-start; }
${K} [data-tk-head2] > div > :first-child { margin-left: .75em; }
${K} [data-tk-head2] > div > :last-child { margin-right: .649em; }
${K} :is(thead, [data-tk-head2]) h2 { font-family: BaseFontMedium, FallbackFontMedium; font-style: normal; font-weight: 500; font-size: .875em; text-transform: uppercase; color: #fff !important; text-shadow: 0 1px 2px rgba(0,0,0,.45); }
${K} :is(thead, [data-tk-head2]) img { filter: brightness(0) invert(1); }
${B} td.BattleKillBoardComponentStyle-col2 > span { color: #fff !important; -webkit-text-fill-color: #fff; background: none !important; text-shadow: none !important; }
${B} td.BattleKillBoardComponentStyle-col2 > .GearScoreStyle-bestGsLight { display: none !important; }`;
}
/** A results row's team colour with Legacy Team Colors (null: a spacer). */
function legacyEndRow(tr, mine) {
  return tr.id === 'selfUserBg' ? mine : tr.id === 'enemyCommand' ? 'red' : tr.id === 'blueCommand' ? 'blue' : null;
}
/** Every page change while the results are up (before the frame) and on the battle's tick: cheap when nothing changed. */
function legacyEndTick() {
  const de = document.documentElement;
  const box = document.querySelector('.BattleKillBoardComponentStyle-tableContainer');
  let side = -1;
  try { side = box && window.__tkTeamSide ? window.__tkTeamSide() : -1; } catch (e) { side = -1; }
  const set = (k, v) => { if (de.getAttribute(k) !== v) { if (v == null) de.removeAttribute(k); else de.setAttribute(k, v); } };
  const rows = side >= 0 ? [...box.querySelectorAll('tbody > tr')] : [];
  const mine = side === 0 ? 'red' : 'blue';
  const first = rows.length ? legacyEndRow(rows[0], mine) : null;
  if (!first) {
    set('data-tk-legacyend', null);
    set('data-tk-legacyhead', null);
    if (box) box.querySelectorAll('[data-tk-head2]').forEach((x) => x.remove());
    return;
  }
  if (!document.getElementById('tk-legacyend')) {
    const st = document.createElement('style');
    st.id = 'tk-legacyend';
    st.textContent = legacyEndCss();
    (document.head || de).append(st);
  }
  set('data-tk-legacyend', mine);
  const gap = rows.findIndex((tr) => tr.id === 'teamRowSpace');
  const ths = [...box.querySelectorAll('thead th')];
  for (const tr of rows) if (tr.id !== 'teamRowSpace') tr.querySelectorAll(':scope > [data-tk-head2]').forEach((x) => x.remove());
  if (gap >= 0) {
    const sep = rows[gap], col = rows[gap + 1] ? legacyEndRow(rows[gap + 1], mine) : null;
    let h = sep.querySelector(':scope > [data-tk-head2]');
    if (!h) {
      h = document.createElement('div');
      h.addEventListener('click', (e) => {
        const i = [...h.children].findIndex((x) => x.contains(e.target));
        const th = box.querySelectorAll('thead th')[i];
        if (th) th.click();
      });
      sep.append(h);
    }
    if (h.getAttribute('data-tk-head2') !== (col || first)) h.setAttribute('data-tk-head2', col || first);
    const html = ths.map((th) => `<div class="${histEsc(th.className)}">${th.innerHTML}</div>`).join('');
    if (h._html !== html) { h._html = html; h.innerHTML = html; }
  }
  set('data-tk-legacyhead', first);
}
