/*
 * Legacy Team Colors in Tab (0.2.25, his wish): the teams one below the other like in Flash, ALFA's on top in red, BRAVO's below
 * in blue, whichever team you're in. Everything else is the game's: the rows (height, gaps, rounded corners, dividers,
 * the two tints, GS colours), title strip, options, timer, augments (his call after seeing Flash-like rows: "styled the same
 * as the new rows"). The title row stands once, over both teams; the panel is half as wide.
 * The game's two tables (yours = blueTeamTableContainer, first; the other = redTeamTableContainer; a flex row) are only
 * turned into a column, ordered and, in ALFA, their tints swapped: html[data-tk-legacytab] = your colour. The rows of
 * both teams together get about half the window's height (LEGACY_TAB_ROWS; his find: 10 v 10 filled the whole screen): 12 rows
 * at the usual 16:9 / 16:10 / 21:9, whatever the size (the game's em grows with the window), more in a tall window. With more
 * players each team scrolls on its own (legacyTabShare: 6 and 6, a smaller team lends its room) and opens at the top (his call).
 * (The lower table's title row lies under the upper one's, hidden but there: tabFitTick measures the widths on it.)
 * Not in DM, not as a spectator, nor with the switch off: the game's Tab.
 */
const LEGACY_TAB_GAP = 3.4; // (em of the window kept free above and below the panel: the score at the bottom stays in view)
const LEGACY_TAB_ROWS = 0.52; // (of the window's height for the rows: 12 at 16:9 with a little to spare)
function legacyTabCss() {
  const S = '.BattleTabStatisticComponentStyle-';
  const on = 'html[data-tk-legacytab]', red = 'html[data-tk-legacytab="red"]', blue = 'html[data-tk-legacytab="blue"]';
  const mine = `${S}blueTeamTableContainer`, other = `${S}redTeamTableContainer`;
  const T = `${on} :is(${mine}, ${other})`;
  const tint = (c) => `--row-background-color: rgba(${c}, .15) !important; --selected-row-background-color: rgba(${c}, .25) !important;`;
  return `${red} ${mine} table tbody { ${tint('254, 102, 102')} }
${red} ${other} table tbody { ${tint('0, 212, 255')} }
${blue} ${mine} { order: 2 !important; }
${blue} ${other} { order: 1 !important; }
${on} ${S}containerInsideTeams { width: 40.2em !important; max-height: calc(100vh - ${LEGACY_TAB_GAP}em) !important; }
${on} ${S}containerInsideTeams ${S}tablesContainer { flex-direction: column !important; align-items: flex-start !important; justify-content: flex-start !important; width: 100% !important; }
${T} table { display: block !important; margin-top: 0 !important; padding: 0 0 .3em .5em !important; }
${blue} ${other} table, ${red} ${mine} table { padding-bottom: 1.2em !important; }
${T} table tbody { display: block; width: 38.5em; max-height: calc(2.813em * var(--tk-tabshow, 99)); overflow: hidden auto; overscroll-behavior: contain;
  margin: 0 0 -2px -2px; padding: 0 0 2px 2px; }
${T} table tbody[data-tk-all] { max-height: none; overflow: hidden; }
${T} table tbody::-webkit-scrollbar { width: .35em; }
${T} table tbody::-webkit-scrollbar-track { background: rgba(255,255,255,.12); border-radius: .2em; }
${T} table tbody::-webkit-scrollbar-thumb { background: rgb(188,188,188); border-radius: .2em; }
${red} ${other} thead, ${blue} ${mine} thead { visibility: hidden !important; pointer-events: none; }
${on} ${S}containerInsideTeams > ${S}commonBlockScroll + div:not(${S}commonContainerIconOptions) { flex: none; flex-wrap: wrap; row-gap: .3em; height: auto !important; min-height: 1em; margin-top: .5em !important; }
${on} ${S}containerInsideTeams ${S}header pre > span { display: inline-block; vertical-align: top; margin-top: .11em !important; max-width: var(--tk-tabname, 32em); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }`;
}
/** Rows each team shows at once with room for `room`: all of them, else the smaller team whole up to half the room. */
function legacyTabShare(a, b, room) {
  if (a + b <= room) return [a, b];
  const half = Math.floor(room / 2), small = Math.min(a, b, half);
  return a <= b ? [small, Math.min(b, room - small)] : [Math.min(a, room - small), small];
}
/** With Tab's other marks (tabFitTick: before its first frame, then every 200 ms while it's open) and on every row change. */
function legacyTabTick() {
  const de = document.documentElement;
  if (!de) return;
  const box = document.querySelector('.BattleTabStatisticComponentStyle-containerInsideTeams');
  let side = -1;
  try { side = window.__tkTeamSide ? window.__tkTeamSide() : -1; } catch (e) { side = -1; }
  const want = side === 0 ? 'red' : side === 1 ? 'blue' : null;
  if (de.getAttribute('data-tk-legacytab') !== want) { if (want) de.setAttribute('data-tk-legacytab', want); else de.removeAttribute('data-tk-legacytab'); }
  if (!want) return;
  if (!document.getElementById('tk-legacytab')) {
    const st = document.createElement('style');
    st.id = 'tk-legacytab';
    st.textContent = legacyTabCss();
    (document.head || de).append(st);
  }
  if (!box) return;
  const set = (k, v, el = box) => { if (el && el.style.getPropertyValue(k) !== v) el.style.setProperty(k, v); };
  const bodies = ['blue', 'red'].map((c) => box.querySelector(`.BattleTabStatisticComponentStyle-${c}TeamTableContainer tbody`));
  const scroll = box.querySelector('.BattleTabStatisticComponentStyle-commonBlockScroll');
  if (scroll && bodies[0] && bodies[1]) {
    // (everything of the panel but the rows, as it is now: strip, titles, gaps, augments on one line or two)
    const em = parseFloat(getComputedStyle(box).fontSize) || 16;
    const rest = box.offsetHeight - scroll.clientHeight + scroll.scrollHeight - bodies[0].offsetHeight - bodies[1].offsetHeight;
    const room = Math.max(4, Math.floor(Math.min(innerHeight * LEGACY_TAB_ROWS, innerHeight - LEGACY_TAB_GAP * em - rest - 6) / (2.813 * em)));
    legacyTabShare(bodies[0].rows.length, bodies[1].rows.length, room).forEach((n, k) => {
      set('--tk-tabshow', String(n), bodies[k]);
      bodies[k].toggleAttribute('data-tk-all', n >= bodies[k].rows.length); // (everybody in view: no bar, 240 endFit)
    });
  }
  // (the battle's name ends before the options: the strip is half as wide as the game's)
  const icons = box.querySelector('.BattleTabStatisticComponentStyle-commonContainerIconOptions');
  const r = icons && icons.getBoundingClientRect();
  if (r && r.width) set('--tk-tabname', `${Math.max(60, Math.round(r.left - box.getBoundingClientRect().left - 22))}px`);
}
