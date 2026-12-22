const { test } = require('node:test');
const assert = require('node:assert/strict');

exports.register = getPage => {
  test('Results share the space left by missing equipment and center labels beside sort arrows', async () => {
    const report = await getPage().evaluate(() => {
      const col = 'BattleKillBoardComponentStyle-col';
      const cells = (tag, values) => values.map((value, i) =>
        `<${tag} class="${col}${i ? i + 1 : '1WithOutStar'}"><span>${value}</span>` +
        (tag === 'th' ? '<div class="TableComponentStyle-commonSort">↕</div>' : '') + `</${tag}>`).join('');
      const player = cells('td', ['[Test] LongPlayerName', '9 001', 717, 46, 40, '1.15', '2 357']);
      document.body.innerHTML = `<style>body{font:9.6px Arial}table,thead,tbody{display:block}
        tr{display:flex;width:71.25em;height:2.5em}td,th{display:flex;align-items:center;justify-content:center}
        th>span{margin-left:.75em}.TableComponentStyle-commonSort{width:.65em;margin:0 .65em}</style>
        <div class="BattleKillBoardComponentStyle-tableContainer"><table>
        <thead><tr>${cells('th', ['Nickname', 'GS', 'Score', 'K', 'D', 'K/D', '◆'])}</tr></thead>
        <tbody><tr id="selfUserBg">${player}</tr></tbody><tbody><tr id="teamRowSpace"></tr></tbody>
        <tbody><tr id="enemyCommand">${player}</tr></tbody></table></div>`;
      window.__tkTeamSide = () => -1;
      ui.myStatsPanel();
      const row = document.querySelector('#selfUserBg'), rect = el => el.getBoundingClientRect();
      const mid = el => rect(el).x + rect(el).width / 2;
      const headingsFit = head => [...row.cells].slice(1).every(cell => {
        const label = head.querySelector('.' + cell.className + ' > span');
        const arrows = rect(label.nextElementSibling);
        return Math.abs(mid(label) - mid(cell)) < 1 && arrows.left > rect(label).right && arrows.right <= rect(cell).right;
      });
      const standard = headingsFit(document.querySelector('thead tr'));
      window.__tkTeamSide = () => 1;
      ui.myStatsPanel();
      return {
        balanced: rect(row.cells[0]).width < rect(row).width * .38 && row.cells[0].scrollWidth <= row.cells[0].clientWidth,
        standard, legacy: headingsFit(document.querySelector('[data-tk-head2]')),
      };
    });
    assert.deepEqual(report, { balanced: true, standard: true, legacy: true });
  });

  test('Results align 10 000 GS, sortable headers, modules and rewards across sorting and sync changes', async () => {
    const report = await getPage().evaluate(() => {
      const k = 'BattleKillBoardComponentStyle-', c = k + 'col';
      const row = (tag, values) => '<tr>' + values.map((value, i) =>
        `<${tag} class="${c + (i + 1)}"><span>${value}</span></${tag}>`).join('') + '</tr>';
      const data = ['Same name', '10 000', 5000, 100, 25, '4.00', '12 345', 5];
      document.body.innerHTML = `<style>table,thead,tbody{display:block}tr{display:flex;width:71.25em;height:2.5em}
        td,th{display:flex;align-items:center;justify-content:center}body{font:12px Arial}</style>
        <div class="${k}tableContainer"><table>
        <thead>${row('th', ['Player', 'GS', 'Score', 'K', 'D', 'K/D', 'Gems', 'Stars'])}</thead>
        <tbody>${row('td', data)}</tbody><tbody><tr id="teamRowSpace"></tr></tbody>
        <tbody>${row('td', data)}</tbody></table></div>`;
      const first = '9223372036854775806', second = '9223372036854775807';
      const player = (id, percent) => ({
        id, weaponIcon: '/shaft_resistance.svg', weaponDevice: '920005132726', weaponDeviceIcon: '/test.svg',
        hullIcon: '/Wasp.svg', hullDevice: '1931009779506', hullDeviceIcon: '/test.svg',
        modules: [{ type: 'RAILGUN_RESISTANCE', icon: '/railgun_resistance.svg', amount: percent }],
      });
      let reads = 0, sorts = 0;
      window.__tkNav = { loaded() {}, endEquipment() { reads++; return [player(first, 46), player(second, 50)]; } };
      window.__tkTeamSide = () => 0;
      ui.hud._store = { bas_1: {} };
      const rows = [...document.querySelectorAll('tbody tr:not(#teamRowSpace)')];
      rows[0].id = 'selfUserBg';
      rows[1].id = 'blueCommand';
      const bind = (i, id) => {
        rows[i].cells[1].__reactFiber$test = { stateNode: { props: { itemKey: 'UserBattleStat(id=' + id + ', uid=Same name)' } } };
      };
      bind(0, first); bind(1, second);
      document.querySelector('th.' + c + '4').onclick = () => sorts++;
      ui.myStatsPanel();
      const options = ui.replayTabOptions(), results = options.results;
      const header = document.querySelector('thead tr'), other = document.querySelector('[data-tk-head2]');
      const status = () => [2, 4, 5, 6, 7, 8, 'modules'].map(key => {
        const sel = key === 'modules' ? '.tk-result-modules' : '.' + c + key;
        const parts = [header, other, ...rows].map(el => el.querySelector(sel).getBoundingClientRect());
        return parts.every(r => r.width === parts[0].width && r.x === parts[0].x) ? !!parts[0].width : 'misaligned';
      });
      const amounts = () => rows.map(row => row.querySelector('.tk-result-module h3')?.textContent);
      const gs = rows[0].cells[1];
      const start = status(), amountsBefore = amounts(), fits = gs.offsetWidth > gs.firstChild.offsetWidth;
      const totals = document.querySelector('.tk-result-totals').textContent;
      const tip = row => {
        const cell = rows[0].querySelector(row);
        cell.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        const text = document.querySelector('#tk-tab-tip')?.textContent;
        cell.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
        return text;
      };
      const tips = ['.tk-result-device', '.tk-result-defence', '.tk-result-module'].map(tip);
      other.querySelector('.' + c + '4').click();
      bind(0, second); bind(1, first);
      ui.myStatsPanel();
      const amountsAfter = amounts();
      options.toggle('kd'); options.toggle('modules');
      const linked = status(), hasTotals = !!document.querySelector('.tk-result-totals').offsetWidth;
      results.toggle('sync'); results.toggle('stars'); results.toggle('crystals'); results.toggle('modules');
      options.toggle('kd');
      const custom = status();
      results.toggle('sync');
      const back = status();
      results.reset(); options.reset();
      bind(0, '42'); ui.myStatsPanel();
      return { start, fits, tips, amountsBefore, amountsAfter, totals, sorts, reads, linked, hasTotals, custom, back,
        missing: rows[0].querySelector('.tk-result-device').textContent, last: status() };
    });
    const all = Array(7).fill(true);
    assert.deepEqual(report, {
      start: all, fits: true, tips: ['Heavy capacitors', 'Blaster', 'Railgun · 46%'],
      amountsBefore: ['46', '50'], amountsAfter: ['50', '46'], totals: '×2', reads: 1, sorts: 1,
      linked: [true, false, false, true, true, true, false], hasTotals: true,
      custom: [true, false, false, true, false, false, true],
      back: [true, true, true, true, true, true, false], missing: '–', last: all,
    });
  });
};
