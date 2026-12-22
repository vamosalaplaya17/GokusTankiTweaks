const { test } = require('node:test');
const assert = require('node:assert/strict');

exports.register = getPage => {
  test('Tab keeps both augments under the pointer and shows the right player’s protection percentages', async () => {
    const report = await getPage().evaluate(async () => {
      const prefix = 'BattleTabStatisticComponentStyle-';
      const root = document.createElement('div');
      root.className = prefix + 'container';
      root.style.fontSize = '12px';
      const table = team => `<div class="${prefix}${team}TeamTableContainer"><table>
        <thead><tr><th>Nickname</th><th>GS</th><th>Turret</th><th>Hull</th><th>Score</th><th>Kills</th></tr></thead>
        <tbody><tr>
          <td class="${prefix}nicknameCell">Player</td>
          <td class="${prefix}resistanceModuleCell" style="visibility:hidden;width:0">
            <div class="${prefix}defenceLabel"><div class="-maskImage" style="mask-image:url('/artillery_resistance.123.svg')"></div><h3>${team === 'red' ? 45 : 30}</h3></div>
            <div class="${prefix}defenceLabel"><img></div>
          </td>
          <td class="${prefix}gsCell">1234</td>
          <td class="${prefix}deviceCell"><div><div></div><div></div></div></td>
          <td class="${prefix}defenceCell"><div><div></div><div></div></div></td>
          <td class="${prefix}scoreCell">13</td><td class="${prefix}dlCell">6/2</td>
        </tr></tbody></table></div>`;
      root.innerHTML = `<style>
        table {border-spacing:0} tr {display:flex; width:38.125em; height:2.5em}
        th,td {display:flex; width:4.5em; padding:0} th:first-child,td:first-child {width:15.625em}
        .${prefix}tablesContainer {display:flex}
      </style><div class="${prefix}containerInsideTeams"><div class="${prefix}commonBlockScroll">
        <div class="${prefix}tablesContainer">${table('blue')}${table('red')}</div></div>
        <div><div id="total"><div class="-maskImage" style="mask-image:url('/artillery_resistance.123.svg')"></div>×2</div></div>
      </div>`;
      document.body.append(root);
      ui.tabFitTick(true);
      const rows = [...root.querySelectorAll('tbody tr')];
      const [nick, modules, gs, turret, hull, score, kd, ratio] = rows[1].cells;
      const tip = () => document.querySelector('#tk-tab-tip');
      const over = el => {
        el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
        return tip()?.textContent;
      };
      for (const cell of [turret, hull]) {
        cell.__reactFiber$test = { return: { memoizedProps: {
          itemKey: 'UserBattleStatistic(tankInfo=TankInfoCC [weaponDeviceId = 920005770320 hullDeviceId = 1931009779506 ])',
        } } };
        cell.style.visibility = 'hidden'; // game's normal hover action
      }
      const loud = el => getComputedStyle(el).visibility === 'visible' && el.offsetWidth > 0;
      const at = el => el.getBoundingClientRect().left;
      const alignment = () => {
        const headers = [...root.querySelectorAll('thead tr')[1].cells].filter(c => c.offsetWidth);
        const body = [...rows[1].cells].filter(c => c !== modules && c.offsetWidth);
        return headers.length === body.length && headers.every((c, i) => Math.abs(at(c) - at(body[i])) < 1 &&
          Math.abs(c.offsetWidth - body[i].offsetWidth) <= 1);
      };
      const ordered = cells => cells.every((el, i) => !i || at(el) > at(cells[i - 1]));
      const tint = el => getComputedStyle(el).backgroundColor;
      const label = modules.firstElementChild, icon = label.firstElementChild;
      const total = root.querySelector('#total');
      const n = nick.offsetWidth;
      const before = at(hull), report = {
        shown: [nick, modules, gs, turret, hull].every(loud), aligned: alignment(),
        order: ordered([nick, score, kd, ratio, gs, turret, hull, modules]),
        scoreWidth: Math.abs(score.offsetWidth - parseFloat(getComputedStyle(score).fontSize) * 4.1) <= 1,
        colors: tint(icon) === 'rgb(255, 85, 0)' && tint(icon) === tint(total.firstElementChild),
        flat: getComputedStyle(label).backgroundImage === 'none' && getComputedStyle(total, '::before').content === 'none',
        percent: getComputedStyle(modules.querySelector('h3'), '::after').content,
        empty: modules.lastElementChild.offsetWidth, first: over(rows[0].querySelector('h3')), second: over(modules.querySelector('h3')),
        gun: over(turret.firstElementChild.lastElementChild), hull: over(hull.firstElementChild.lastElementChild),
        stable: before === at(hull) && root.querySelectorAll('[role=tooltip]').length === 1,
        safe: getComputedStyle(tip()).pointerEvents === 'none' && tip().getBoundingClientRect().right <= innerWidth,
      };
      hull.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }));
      report.left = !tip();
      over(hull);
      rows[1].dispatchEvent(new Event('scroll'));
      report.scroll = !tip();
      const positive = getComputedStyle(ratio.firstChild).color;
      kd.textContent = '1/3';
      ui.tabFitTick(true);
      report.ratio = ratio.textContent === '0.33' && getComputedStyle(ratio.firstChild).color !== positive;
      icon.style.maskImage = 'url("/freeze_resistance.789.svg")';
      await Promise.resolve();
      report.changed = tint(icon) === 'rgb(0, 128, 255)';
      icon.style.backgroundColor = '#fe6666';
      await Promise.resolve();
      report.warning = tint(icon) === 'rgb(254, 102, 102)';
      icon.style.backgroundColor = 'white';
      await Promise.resolve();
      report.restored = tint(icon) === 'rgb(0, 128, 255)';
      icon.style.maskImage = 'url("/unknown_resistance.svg")';
      await Promise.resolve();
      report.unknown = tint(icon) === 'rgb(255, 255, 255)';
      const keys = ['score', 'kd', 'kdr', 'gs', 'device', 'defence', 'modules'];
      report.failures = [];
      for (let mask = 0; mask < 1 << keys.length; mask++) {
        const hidden = keys.filter((_, i) => mask & (1 << i));
        ui.settings.tabHide = Object.fromEntries(hidden.map(key => [key, true]));
        ui.applyCss(); ui.tabFitTick(true);
        const cells = [score, kd, rows[1].querySelector('[data-tk-kdr]'), gs, turret, hull, modules];
        const visible = cells.filter((_, i) => !hidden.includes(keys[i]));
        if (!alignment() || !ordered([nick, ...visible]) || !visible.every(loud) ||
            cells.some((cell, i) => hidden.includes(keys[i]) && cell?.offsetWidth) ||
            (hidden.some(k => k !== 'modules') && nick.offsetWidth <= n) || !total.offsetWidth) report.failures.push(mask);
      }
      ui.settings.tabHide = {};
      root.querySelectorAll('h3').forEach(el => el.remove());
      ui.applyCss(); ui.tabFitTick(true);
      report.none = !root.hasAttribute('data-tk-modules') && !loud(modules) && !!over(turret);
      root.remove();
      report.closed = !tip();
      return report;
    });
    assert.deepEqual(report, {
      shown: true, aligned: true, order: true, scoreWidth: true, colors: true, flat: true,
      percent: '"%"', empty: 0, first: 'Magnum · 30%', second: 'Magnum · 45%',
      gun: 'High pressure pump', hull: 'Blaster', stable: true, safe: true, left: true, scroll: true,
      ratio: true, changed: true, warning: true, restored: true, unknown: true,
      failures: [], none: true, closed: true,
    });
  });

  test('Replay Tab switches reset to the recorded choices without writing to F8 or starting the game clock', async () => {
    const report = await getPage().evaluate(async () => {
      const saved = [];
      ui.ipcRenderer.send = k => { if (k === 'tk:settings-set') saved.push(k); };
      ui.settings.tabHide = { kdr: true, totals: true };
      ui.settings.battleTimer = false;
      ui.settings.tabSides = true;
      ui.settings.legacyTeams = false;
      document.body.innerHTML = '<table><tbody><tr><td class="BattleTabStatisticComponentStyle-nicknameCell">Name</td><td class="BattleTabStatisticComponentStyle-dlCell">4/2</td></tr></tbody></table>';
      const opts = ui.replayTabOptions();
      const state = () => [opts.changed(), document.querySelector('td[data-tk-kdr]')?.textContent,
        ui.settings.battleTimer, ui.settings.tabSides, structuredClone(ui.settings.tabHide)];
      const keys = opts.items.map(it => it.key);
      for (const k of ['kdr', 'totals', 'score', 'battleTimer', 'tabSides', 'unknown']) opts.toggle(k);
      const changed = state();
      opts.reset();
      const restored = state();
      ui.settings.legacyTeams = true;
      const stacked = ui.replayTabOptions().items.some(it => it.key === 'tabSides');
      await new Promise(resolve => setTimeout(resolve, 350));
      return { keys, changed, restored, stacked, saved };
    });
    assert.deepEqual(report, {
      keys: ['score', 'kd', 'kdr', 'gs', 'device', 'defence', 'modules', 'totals', 'battleTimer', 'tabSides'],
      changed: [true, '2.00', true, false, { score: true }],
      restored: [false, undefined, false, true, { kdr: true, totals: true }], stacked: false, saved: [],
    });
  });

  test('F8 Tab settings follow Alt+H between Railgun Master and matchmaking while Tab is open', async () => {
    const report = await getPage().evaluate(async () => {
      const p = 'BattleTabStatisticComponentStyle-';
      document.body.innerHTML = `<div class="BattleHudComponentStyle-hudContainer"></div>
        <div class="${p}container"><div class="${p}containerInsideTeams">
        <div class="${p}header">Map</div><div class="${p}commonBlockScroll">
        <div class="${p}blueTeamTableContainer"><table><tbody><tr>
        <td class="${p}nicknameCell">Player</td><td class="${p}deviceCell">Turret</td>
        <td class="${p}defenceCell">Hull</td><td class="${p}dlCell">6/2</td>
        <td class="${p}resistanceModuleCell"><h3>45</h3></td></tr></tbody></table></div></div>
        <div id="totals"><div><div class="-maskImage"></div>×2</div></div></div></div>`;
      ui.hud._bt = { start: Date.now() - 3000 };
      ui.settings.custom = true;
      ui.settings.presets.normal.name = 'Railgun Master';
      ui.settings.presets.centered.name = 'Matchmaking';
      ui.tabFitTick(true);
      let saved;
      ui.ipcRenderer.send = (k, payload) => { if (k === 'tk:settings-set') saved = structuredClone(payload); };
      ui.ipcRenderer.invoke = async k => k === 'tk:patch-report' ? [{ id: 'battleList', ok: true }, { id: 'tabAway', ok: true }] : null;
      await ui.openMenu('battle');
      const root = document.querySelector('#tk-hud-ui').shadowRoot;
      const row = label => root.querySelector(`[aria-label="Favorite ${label}"]`)?.closest('.row');
      const moved = !row('Protection modules');
      await ui.openMenu('hud');
      const labels = ['Turret and augment', 'Hull and augment', 'Protection modules', 'Protection totals', 'K/D ratio', 'Battle timer'];
      const box = label => row(label).querySelector('input');
      const state = () => ['.' + p + 'deviceCell', '.' + p + 'defenceCell', '.' + p + 'resistanceModuleCell', '#totals', 'td[data-tk-kdr]', '#tk-battletimer']
        .map(s => !!document.querySelector(s)?.offsetWidth);
      const note = row(labels[0]).closest('.card').querySelector('.areanote').textContent;
      for (const label of labels) box(label).click();
      const rail = state();
      root.querySelector('.ppick').click();
      for (const wheel of root.querySelectorAll('.pwheel')) wheel.click();
      root.querySelectorAll('.pitem')[1].click();
      await new Promise(resolve => setTimeout(resolve, 0));
      const mm = state(), mmChecked = labels.every(label => box(label).checked);
      ui.closeMenu();
      const tap = () => {
        for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyH', key: 'h', altKey: true, cancelable: true }));
        return [ui.settings.preset, state()];
      };
      const wheel = [tap(), tap()];
      await new Promise(resolve => setTimeout(resolve, 350));
      const decoded = await ui.decodePreset(await ui.encodePreset(saved.presets.normal));
      return { moved, note, rail, mm, mmChecked, wheel, saved: [saved.presets.normal.tab.tabHide, saved.presets.centered.tab.tabHide, saved.tabHide],
        code: decoded.tab, order: saved.hudWheel };
    });
    const all = Array(6).fill(true), none = Array(6).fill(false);
    const hidden = { device: true, defence: true, modules: true, totals: true, kdr: true };
    assert.match(report.note, /Railgun Master/);
    assert.deepEqual(report, {
      moved: true, note: report.note, rail: none, mm: all, mmChecked: true,
      wheel: [['normal', none], ['centered', all]], saved: [hidden, {}, {}],
      code: { tabHide: hidden, battleTimer: false, tabSides: false, tabAway: true }, order: ['normal', 'centered'],
    });
  });

  test('F8 results follow Tab or remember separate columns per HUD, including in share codes', async () => {
    const report = await getPage().evaluate(async () => {
      document.body.innerHTML = '<div class="BattleHudComponentStyle-hudContainer"></div>';
      ui.settings.custom = true;
      ui.ipcRenderer.invoke = async k => k === 'tk:patch-report' ? [{ id: 'battleList', ok: true }] : null;
      await ui.openMenu('hud');
      const root = document.querySelector('#tk-hud-ui').shadowRoot;
      const row = key => root.querySelector(`[data-result-option="${key}"]`);
      const box = key => row(key).querySelector('input');
      const tab = label => root.querySelector(`[aria-label="Favorite ${label}"]`).closest('.row').querySelector('input');
      const section = row('sync').closest('.sec');
      const title = section.querySelector('.sectitle').textContent;
      const keys = [...section.querySelectorAll('[data-result-option]')].map(el => el.dataset.resultOption);
      const state = () => ({
        sync: box('sync').checked,
        hidden: keys.filter(k => k !== 'sync' && !box(k).checked),
        locks: keys.every(k => box(k).disabled === (k !== 'sync' && box('sync').checked) && !!row(k).offsetWidth !== box(k).disabled),
      });
      const share = async () => (await ui.decodePreset(await ui.encodePreset(ui.settings.presets.normal))).tab.resultColumns;
      const switchTo = async index => {
        root.querySelector('.ppick').click();
        root.querySelectorAll('.pitem')[index].click();
        await new Promise(resolve => setTimeout(resolve, 0));
      };
      const initial = state();
      tab('K/D ratio').click();
      const linked = state();
      box('sync').click();
      const split = state();
      for (const key of ['totals', 'crystals', 'stars']) box(key).click();
      tab('K/D ratio').click();
      const custom = state(), customCode = await share();
      box('sync').click();
      tab('Protection modules').click();
      const synced = state(), syncedCode = await share();
      await switchTo(1);
      const other = state();
      box('sync').click();
      box('score').click();
      const otherCustom = state();
      await switchTo(0);
      const back = state();
      box('sync').click();
      return { title, keys, initial, linked, split, custom, customCode,
        synced, syncedCode, other, otherCustom, back, restored: state() };
    });
    const state = (sync, ...hidden) => ({ sync, hidden, locks: true });
    const custom = state(false, 'kdr', 'totals', 'crystals', 'stars');
    const choices = { hidden: { kdr: true, totals: true }, crystals: false, stars: false };
    assert.deepEqual(report, {
      title: 'Tab statistics',
      keys: ['sync', 'score', 'kd', 'kdr', 'gs', 'device', 'defence', 'modules', 'totals', 'crystals', 'stars'],
      initial: state(true), linked: state(true, 'kdr'), split: state(false, 'kdr'), custom, customCode: { ...choices, sync: false },
      synced: state(true, 'modules'), syncedCode: choices, other: state(true), otherCustom: state(false, 'score'),
      back: state(true, 'modules'), restored: custom,
    });
  });

  test('F8 Tab switches update immediately, save independently and restore through search and favorites', async () => {
    const report = await getPage().evaluate(async () => {
      const p = 'BattleTabStatisticComponentStyle-';
      document.body.innerHTML = `<div class="BattleHudComponentStyle-hudContainer"></div>
        <div class="${p}container"><div class="${p}containerInsideTeams">
        <div class="${p}header">Map</div><div class="${p}commonBlockScroll">
        <div class="${p}blueTeamTableContainer"><table><tbody><tr>
        <td class="${p}nicknameCell">Player</td><td class="${p}dlCell">6/2</td>
        <td class="${p}resistanceModuleCell"><h3>45</h3></td></tr></tbody></table></div></div>
        <div id="totals"><div><div class="-maskImage"></div>×2</div></div>
        <div class="${p}commonContainerIconOptions">Option</div></div></div>`;
      ui.hud._bt = { start: Date.now() - 3000 };
      ui.tabFitTick(true);
      let saved;
      ui.ipcRenderer.send = (k, payload) => { if (k === 'tk:settings-set') saved = structuredClone(payload.tabHide); };
      ui.ipcRenderer.invoke = async k => k === 'tk:patch-report' ? [{ id: 'battleList', ok: true }] : null;
      await ui.openMenu('hud');
      const root = document.querySelector('#tk-hud-ui').shadowRoot;
      const star = label => root.querySelector(`[aria-label="Favorite ${label}"]`);
      const box = label => star(label).closest('.row').querySelector('input');
      const isOn = s => !!document.querySelector(s)?.offsetWidth;
      const state = () => ['td[data-tk-kdr]', '.' + p + 'resistanceModuleCell', '#totals', '#tk-battletimer', '.' + p + 'commonContainerIconOptions'].map(isOn);
      const start = state();
      const available = [box('Battle timer').disabled, box('Disconnected players in Tab').disabled];
      star('Protection modules').click();
      box('Protection modules').click();
      box('K/D ratio').click();
      box('Battle timer').click();
      const off = state();
      box('Battle timer').click();
      await ui.openMenu('home');
      const input = root.querySelector('.msearch input');
      input.value = 'scoreboard totals';
      input.dispatchEvent(new Event('input'));
      box('Protection totals').click();
      const totals = state();
      await new Promise(resolve => setTimeout(resolve, 350));
      const stored = saved;
      await ui.openMenu('stars');
      box('Protection modules').click();
      const restored = state();
      await ui.openMenu('changed');
      for (const label of ['K/D ratio', 'Protection totals']) star(label).closest('.review').querySelector('.restore').click();
      return { start, available, off, totals, stored, restored, end: state(), final: ui.settings.tabHide };
    });
    const all = [true, true, true, true, true];
    assert.deepEqual(report, {
      start: all, available: [false, true], off: [false, false, true, false, true],
      totals: [false, false, false, true, true], stored: { modules: true, kdr: true, totals: true },
      restored: [false, true, false, true, true], end: all, final: {},
    });
  });
};
