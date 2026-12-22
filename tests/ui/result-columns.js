const { test } = require('node:test');
const assert = require('node:assert/strict');

exports.register = getPage => {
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
