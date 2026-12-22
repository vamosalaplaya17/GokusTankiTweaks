// Layout and interaction tests for the actual joined page script, in a hidden
// Electron window with synthetic game markup. Run just these with npm run test:ui.
const { describe, test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { _electron } = require('@playwright/test');
const { joined } = require('../../scripts/build-preload');
const { load } = require('./sandbox');
const { checkHudEditor } = require('../ui/hud-editor');

const headless = process.platform === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
describe('Offline HUD', { skip: headless && 'Electron needs a display' }, () => {
  let app, page, dir, defaults;
  const source = joined();
  const errors = [];
  before(async () => {
    const main = load('src/main.js', { expose: ['DEFAULT_SETTINGS'], stubs: {
      './spotify': { register() {}, watch() {} }, './updater': { register() {}, start() {} },
    } });
    try { defaults = structuredClone(main.fns.DEFAULT_SETTINGS); } finally { main.cleanup(); }
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-hud-ui-'));
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    app = await _electron.launch({
      args: ['--user-data-dir=' + dir, path.resolve(__dirname, '../ui/window.js')], env, timeout: 60000,
    });
    assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), dir);
    page = await app.firstWindow();
    page.on('pageerror', e => errors.push(e.message));
    await page.waitForURL('https://fixture.tankionline.com/');
  });
  after(async () => {
    if (app) await app.close();
    if (dir && path.dirname(dir) === path.resolve(os.tmpdir()) && path.basename(dir).startsWith('tk-hud-ui-')) {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  beforeEach(async () => {
    errors.length = 0;
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.reload();
    await page.evaluate(({ source, defaults }) => {
      const ipcRenderer = {
        sendSync: key => key === 'tk:settings-get' ? { settings: defaults } : key === 'tk:test-mode' ? true : null,
        send() {}, on() {}, once() {}, invoke: async () => null,
      };
      // Drive periodic updates explicitly. Timers, CSS and DOM observers still
      // run in Chromium. Expose helpers only in this test's local copy.
      const expose = 'return { hud, settings, ipcRenderer, applyCss, flagIconsWatch, paintFlagTimer, tabTimerDraw, tabFitTick, replayTabOptions, encodePreset, decodePreset, closeMenu, tabAway, tabAwayRows, myStatsPanel, endShotButton, REC, recWriter, recKeys, recPendAsk, inviteBox, pmCodePanel, pmRender, playQuick, playFavourite, readPickWindow, menuLinkBox, tweakedPlank, checkLobbyMenu, historyButton, numKeyTargets, numKeyTick, settingsOverlay, menuCopyTake, battleListCopy, panelMeasure, setCrawl, blItems, blKeysDown, clientSortRows, openBattleLink, garageSearch, garagePresetTick, altSearch, tapCard, pressCard, openPaints, wheelSt, fieldDowns, watchList, sp, openSpotify, closeSpotify, spPoll, openPresets, closePresets, optionsAll, presetSave, presetPickList, footerTick, copyPlace, chatLogCard, chatLookCss, webFontLoad, openMenu, openHistory, openEditor, layoutPick, boxes };';
      window.realInterval = window.setInterval;
      window.setInterval = () => 0;
      window.ui = new Function('require', source + '\n' + expose)(() => ({ ipcRenderer }));
      window.ui.applyCss();
    }, { source, defaults });
  });
  afterEach(() => assert.deepEqual(errors, []));

  require('../ui/replay-manager').register(() => page, () => dir);
  require('../ui/tab-equipment').register(() => page);
  require('../ui/result-columns').register(() => page);

  test('F8 overdrive changes the existing label as soon as a time format is selected', async () => {
    const writes = await page.evaluate(async () => {
      document.body.innerHTML = '<div class="BattleHudComponentStyle-hudContainer"></div>';
      const { hud, settings } = ui;
      settings.custom = true;
      settings.menuUi.open.overdrive = true;
      ui.ipcRenderer.invoke = async key => key === 'tk:patch-report'
        ? ['overdriveAnchor', 'overdriveText', 'overdriveCharge'].map(id => ({ id, ok: true })) : null;
      await ui.openMenu('hud');
      const root = document.querySelector('#tk-hud-ui').shadowRoot;
      const node = { anchor: {}, text: { draw: value => writes.push(value) } }, writes = [];
      hud._names = { sc: 'anchor' };
      hud._proxyIds.set(node.anchor, 'overdrive');
      hud._od.ratio = 1;
      hud.odCharge(17, 1, false);
      hud.odText(17, node, 'text', 'draw');
      for (const mode of ['mmss', 'sec', 'pct']) root.querySelector('.miniseg[data-v="' + mode + '"]').click();
      return writes;
    });
    assert.deepEqual(writes, ['1:23', '83s', '17%']);
  });

  test('Tab keeps the clock to the right of the options, restores them and handles a centred title', async () => {
    const report = await page.evaluate(() => {
      const prefix = 'BattleTabStatisticComponentStyle-';
      const box = document.createElement('section');
      box.className = prefix + 'containerInsideTeams';
      box.style.cssText = 'position:relative;display:flex;flex-direction:column;width:700px;font-size:16px';
      // The game mounts the options beside the header, after both teams.
      box.innerHTML = `<div class="${prefix}header" style="display:flex;align-items:center;width:100%;height:3em">
          <pre style="width:inherit"><span>Test battle</span></pre></div>
        <div class="${prefix}commonBlockScroll" style="width:100%;display:flex;max-height:120px;overflow:auto">
          <table style="width:50%"><tr><td>Alfa</td></tr></table><table style="width:50%"><tr><td>Bravo</td></tr></table>
        </div><aside class="${prefix}commonContainerIconOptions" style="position:absolute;right:.84375em;width:90px">Options</aside>`;
      document.body.append(box);
      const header = box.firstElementChild, icons = box.querySelector('aside');
      const rect = el => el.getBoundingClientRect();
      const edge = rect(icons).right;
      const t = ui.hud._bt = { done: true, start: 0, end: 59999 };
      ui.tabTimerDraw();
      const clock = () => document.getElementById('tk-battletimer');
      const aligned = () => {
        const name = rect(header.querySelector('span')), bar = rect(header), timer = rect(clock());
        return name.left >= bar.left && name.left < bar.left + 20 && name.width > 0 &&
          name.right < (icons.isConnected ? rect(icons).left : timer.left) &&
          (!icons.isConnected || (rect(icons).right < timer.left && rect(icons).top >= bar.top && rect(icons).bottom <= bar.bottom)) &&
          timer.top >= bar.top && timer.bottom <= bar.bottom && timer.width > 0 &&
          Math.abs(timer.right - (bar.right - parseFloat(getComputedStyle(clock()).fontSize) * .75)) < 1;
      };
      const first = aligned() && clock().textContent === '0:59' && Math.abs(rect(clock()).right - edge) <= 1;
      t.end = 3600000;
      ui.tabTimerDraw();
      const hour = aligned() && clock().textContent === '1:00:00';
      // No timer tick during a paused replay. A late set of icons and a
      // long custom name must still fit when the panel moves and shrinks.
      box.style.cssText += ';width:410px;margin:80px;font-size:12px';
      icons.style.width = '160px';
      header.querySelector('span').textContent = 'Very long battle name '.repeat(8);
      const resized = aligned();
      ui.settings.battleTimer = false;
      ui.tabTimerDraw();
      const restored = !clock() && Math.abs(rect(icons).right - rect(box).right + 12 * .84375) < 1;
      icons.remove();
      header.innerHTML = `<span class="${prefix}battleName">Matchmaking</span>`;
      header.style.justifyContent = 'center';
      ui.settings.battleTimer = true;
      ui.tabTimerDraw();
      const centered = aligned() && rect(clock()).left > rect(box.querySelector('table')).right;
      box.style.cssText += ';margin:0;width:1000px;font-size:18px';
      const expanded = aligned();
      const scroll = box.querySelector('.' + prefix + 'commonBlockScroll');
      const native = document.createElement('style');
      native.textContent = '.' + prefix + 'commonBlockScroll { align-self:center; height:inherit; margin-top:2.5em }';
      document.head.append(native);
      scroll.style.maxHeight = '';
      scroll.firstElementChild.style.height = '900px';
      box.style.maxHeight = '430px';
      const totals = document.createElement('div');
      totals.textContent = 'Protections';
      box.append(totals);
      const bounded = aligned() && scroll.scrollHeight > scroll.clientHeight &&
        rect(scroll).top >= rect(header).bottom + 44 && rect(scroll).bottom <= rect(totals).top;
      box.remove();
      return { first, hour, resized, restored, centered, expanded, bounded, closed: !clock() };
    });
    assert.deepEqual(report, { first: true, hour: true, resized: true, restored: true, centered: true, expanded: true, bounded: true, closed: true });
  });

  test('Tab greys a disconnected name, isolates timer clicks and restores a reused row', async () => {
    const report = await page.evaluate(() => {
      ui.tabFitTick(true);
      document.body.insertAdjacentHTML('beforeend', '<table><tr><td class="BattleTabStatisticComponentStyle-nicknameCell">' +
        '<div><span>[A] Player7</span></div></td></tr></table>');
      const row = document.querySelector('tr'), name = row.querySelector('span');
      let clicks = 0;
      row.onclick = () => clicks++;
      const p = { name: 'Player7', state: 'check' };
      ui.tabAway.map.set('1', p);
      ui.tabAwayRows();
      const pending = row.offsetWidth > 0 && +getComputedStyle(row.cells[0]).opacity < 1 && !row.querySelector('[role=timer]');
      p.state = 'away';
      const times = [0, 75000, 85000].map(elapsed => {
        p.at = performance.now() - elapsed;
        ui.tabAwayRows();
        const timer = row.querySelector('[role=timer]');
        timer.click();
        return [getComputedStyle(timer, '::after').content, timer.hasAttribute('data-tk-soon'), timer.hasAttribute('data-tk-final')];
      });
      const stable = row.querySelectorAll('[role=timer]').length === 1 && name.textContent === '[A] Player7' && +getComputedStyle(name).opacity < 1;
      ui.tabAway.map.clear();
      ui.tabAwayRows();
      const back = !row.querySelector('[role=timer]') && getComputedStyle(name).opacity === '1';
      p.state = 'gone';
      ui.tabAway.map.set('1', p);
      ui.tabAwayRows();
      const gone = !row.offsetWidth;
      name.textContent = 'Player70';
      ui.tabAwayRows();
      return { pending, stable, back, gone, reused: row.offsetWidth > 0, clicks, times };
    });
    assert.deepEqual(report, { pending: true, stable: true, back: true, gone: true, reused: true, clicks: 0,
      times: [['"1:30"', false, false], ['"0:15"', true, false], ['"0:05"', true, true]] });
    assert.ok(await page.evaluate(() => document.getElementById('tk-away-css') !== null));
    await page.evaluate(() => document.querySelector('table').remove());
    assert.equal(await page.locator('#tk-away-css').count(), 0);
  });

  test('CTF centres the ring and the visible digit height at fractional HUD sizes', async () => {
    const report = await page.evaluate(() => {
      const st = { mode: 3, dropAt: 0, rect: { x: 450, y: 120.25, w: 70, h: 22.5 } };
      const errors = [];
      for (const h of [16, 21, 22.5, 24, 26, 30, 32, 36]) for (const ms of [7000, 26000]) {
        st.rect.h = h;
        ui.paintFlagTimer('red', st, ms);
        const el = document.getElementById('tk-flagtimer-red');
        const box = el.getBoundingClientRect(), ring = el.querySelector('svg').getBoundingClientRect();
        const digits = el.querySelector('.num').getBoundingClientRect();
        const centre = r => (r.top + r.bottom) / 2;
        const pixel = n => Math.abs(n * devicePixelRatio - Math.round(n * devicePixelRatio)) < 0.03;
        if (!pixel(ring.height) || !pixel(ring.top - box.top) || Math.abs(centre(box) - centre(ring)) > 0.03 ||
            Math.abs(centre(digits) - centre(ring)) > 0.03 || digits.height >= parseFloat(getComputedStyle(el).fontSize) * 0.9) {
          errors.push([h, ms, box.height, ring.height, digits.height]);
        }
      }
      return errors;
    });
    assert.deepEqual(report, []);
  });

  test('CTF keeps both timers beside the scores through single digits, a side swap, pickup and results', async () => {
    const report = await page.evaluate(() => {
      const st = { mode: 3, dropAt: 0, rect: { x: 450, y: 120, w: 70, h: 32 } };
      const draw = (side, ms) => {
        ui.paintFlagTimer(side, st, ms);
        return document.getElementById('tk-flagtimer-' + side);
      };
      const blue = draw('blue', 0), red = draw('red', 0);
      const colours = [blue, red].map(el => [
        getComputedStyle(el.querySelector('.num')).color,
        getComputedStyle(el.querySelector('.arc')).stroke,
      ]);
      const initial = blue.getBoundingClientRect();
      const sides = initial.right < 450 && red.getBoundingClientRect().left > 520;
      const labels = [100, 20999, 21000, 24999, 25000, 29999].map(ms => {
        draw('blue', ms);
        const rect = blue.getBoundingClientRect();
        return [blue.textContent, blue.classList.contains('urgent'), rect.left === initial.left && rect.width === initial.width];
      });
      const style = getComputedStyle(blue.querySelector('.num'));
      const format = [style.textAlign, style.animationName, getComputedStyle(blue).boxShadow];
      const expired = !draw('blue', 30000).offsetWidth;
      window.__tkTeamLegacy = () => true;
      st.dropAt = 30001;
      const swapped = draw('blue', 30002).getBoundingClientRect().left > 520 && draw('red', 30002).getBoundingClientRect().right < 450;
      st.mode = 2;
      const picked = !draw('blue', 30003).offsetWidth;
      ui.hud._endHide = true;
      st.mode = 3;
      return { sides, labels, colours, format, expired, swapped, picked, results: !draw('red', 30004).offsetWidth };
    });
    assert.deepEqual(report, { sides: true, expired: true, swapped: true, picked: true, results: true,
      colours: [['rgb(64, 170, 255)', 'rgb(64, 170, 255)'], ['rgb(255, 82, 82)', 'rgb(255, 82, 82)']],
      format: ['right', 'tkft', 'none'],
      labels: [['30', false, true], ['10', false, true], ['9', false, true], ['6', false, true], ['5', true, true], ['1', true, true]] });
  });
  test('a redrawn invite stays single, a reply has no battle link and a dismissed card cannot come back', async () => {
    const report = await page.evaluate(() => {
      const note = {}, next = {};
      window.__tkInviteNotes = new WeakMap([[note, { from: 7, battle: 1, map: 'First', mode: 'ctf' }],
        [next, { from: 7, battle: 2, map: 'Second', mode: 'dm' }]]);
      window.__tkInvite = { id: 7, note };
      const mount = () => {
        const card = document.createElement('div');
        card.className = 'NotificationViewStyle-commonBlockNotification';
        card.innerHTML = '<div class="NotificationViewStyle-positionBlock"><div class="NotificationViewStyle-descriptionNotification">' +
          '<span>Player7</span><span>First CTF</span></div><div class="NotificationViewStyle-commonBlockButtonYesNo"><button>OK</button></div></div>';
        document.body.append(card);
        ui.inviteBox();
        return card;
      };
      const card = mount();
      const links = () => [...document.querySelectorAll('[data-tk-invgo]')].map(el => el.querySelector('span').textContent);
      const first = card.querySelector('[data-tk-invgo]');
      for (let i = 0; i < 10; i++) ui.inviteBox();
      const stable = first === card.querySelector('[data-tk-invgo]') && links().length === 1;
      card.remove();
      const updated = mount();
      const redraw = !!updated.querySelector('[data-tk-invnofade]') && !document.querySelector('[data-tk-invghost]');
      window.__tkInvite.note = {};
      ui.inviteBox();
      const reply = !links().length && !updated.querySelector('[data-tk-invmapline]');
      window.__tkInvite.note = next;
      ui.inviteBox();
      const second = links();
      updated.remove();
      window.__tkInvite = null;
      for (let i = 0; i < 5; i++) ui.inviteBox();
      const ghosts = [...document.querySelectorAll('[data-tk-invghost]')];
      return { stable, redraw, reply, second, inert: ghosts.length === 1 && ghosts[0].inert && ghosts[0] !== updated };
    });
    assert.deepEqual(report, { stable: true, redraw: true, reply: true, second: ['Second DM'], inert: true });
    await page.locator('[data-tk-invghost]').waitFor({ state: 'detached', timeout: 3000 });
    assert.equal(await page.locator('[data-tk-invcard]').count(), 0);
  });

  // Simulate only the game-owned table, the navigation timer and the game store.
  // Positioning, scroll limits, labels, buttons and visibility come from the client.
  function results({ count, legacy = false }) {
    document.querySelector("#result-fixture")?.remove();
    const style = document.createElement('style');
    style.id = 'result-fixture';
    style.textContent = 'body{margin:0;font:1.48vh Arial} .BattleKillBoardComponentStyle-tableContainer{width:73em;margin:10vh auto 0;box-sizing:border-box}' +
      'table,thead,tr{display:block}tr{height:2.5em;margin-bottom:.3125em}td,th{display:inline-flex;justify-content:center;width:10em}';
    document.head.append(style);
    const team = id => '<tbody>' + Array.from({ length: count }, (_, i) =>
      '<tr id="' + id + '"><td>Player ' + i + '</td><td class="BattleKillBoardComponentStyle-col2"><span class="GearScoreStyle-score">' +
      (i ? 9999 : 42) + '</span></td></tr>').join('') + '</tbody>';
    document.body.insertAdjacentHTML('beforeend', '<main class="BattleComponentStyle-canvasContainer"><div>' +
      '<div class="BattleResultHeaderComponentStyle-accountTeams">Game result</div>' +
      '<div class="BattleKillBoardComponentStyle-tableContainer"><table><thead><tr><th>Name</th><th>GS</th></tr></thead>' +
      team('enemyCommand') + '<tbody><tr id="teamRowSpace"></tr></tbody>' + team('blueCommand') +
      '</table></div><button class="BattleResultNavigationComponentStyle-buttonWithTimer">Continue 20</button></div></main>');
    const players = Array.from({ length: count }, (_, i) => ({ team: 'TEAM_A', me: i === 1, score: count - i }));
    window.snapshot = { battle: 17, done: true, players, map: 'Training', mode: 'CTF', teams: { TEAM_A: 7, TEAM_B: 3 } };
    window.__tkNav = { loaded: () => true, matchSnap: () => snapshot };
    window.__tkTeamLegacy = () => legacy;
    window.__tkTeamSide = () => legacy ? 0 : -1;
    ui.hud._store = { bas_1: {} };
    ui.hud._bt = { start: 0, end: 901000, done: true };
    ui.hud._my = { dealt: 122345, taken: 135034, healed: 112244, hits: 352, crits: 135, multi: { 2: 22, 3: 8, 4: 2, 5: 1 },
      sup: { DOUBLE_ARMOR: 19, NITRO: 34, DOUBLE_DAMAGE: 31, FIRST_AID: 11, MINE: 32, GOLD_BOX: 3, NUCLEAR: 4, GRENADE: 10 } };
    ui.settings.replayMode = 'manual';
    ui.hud._match = { key: 'round1', result: 'win' };
    ui.recKeys.add('round1');
    window.draw = () => { ui.myStatsPanel(); ui.endShotButton(); };
    draw();
  }

  for (const [width, height, count, legacy] of [[1072, 641, 4, false], [1280, 720, 20, true], [1920, 1080, 20, false]]) {
    test('results fit at ' + width + 'x' + height + ' with ' + count + ' players per side', async () => {
      await page.setViewportSize({ width, height });
      await page.evaluate(results, { count, legacy });
      const report = await page.evaluate(() => {
        const rect = q => document.querySelector(q).getBoundingClientRect();
        const table = rect('.BattleKillBoardComponentStyle-tableContainer'), foot = rect('[data-tk-mystats]');
        const save = rect('[data-tk-endkeep]'), shot = rect('[data-tk-endshot]');
        const stats = [...document.querySelectorAll('[data-tk-mystats] span')].filter(el => el.offsetWidth);
        const inside = stats.every(el => {
          const r = el.getBoundingClientRect();
          return r.left >= foot.left - 1 && r.right <= foot.right + 1 && r.bottom <= foot.bottom + 1;
        });
        const [a, , b] = document.querySelectorAll('tbody');
        a.scrollTop = 90;
        const gs = [...a.querySelectorAll('.GearScoreStyle-score')].map(x => x.getBoundingClientRect().right);
        return { width: innerWidth, height: innerHeight, inside: inside && stats.length > 10,
          attached: Math.abs(foot.top - table.bottom) < 2 && Math.abs(foot.width - table.width) < 2,
          actions: shot.right < save.left && Math.abs(save.right - table.right) < 1 && save.top === shot.top && save.top >= foot.bottom && shot.bottom <= innerHeight,
          aligned: Math.max(...gs) - Math.min(...gs) < 1,
          secondTitle: !!document.querySelector('[data-tk-head2]'),
          scroll: [a.scrollTop > 0, b.scrollTop > 0, b.scrollHeight > b.clientHeight + 1] };
      });
      assert.deepEqual(report, { width, height, inside: true, attached: true, actions: true, aligned: true,
        secondTitle: legacy, scroll: [count === 20, false, count === 20] });
    });
  }
  test('the final countdown restores the game screen, then removes all result controls on Continue', async () => {
    await page.evaluate(results, { count: 4 });
    const report = await page.evaluate(() => {
      const header = document.querySelector('.BattleResultHeaderComponentStyle-accountTeams');
      const controls = '[data-tk-mystats],[data-tk-endbar],[data-tk-endshot],[data-tk-endkeep]';
      const bar = document.querySelector('[data-tk-endbar]');
      const before = bar.textContent.includes('VICTORY') && bar.textContent.includes('7:3') &&
        bar.textContent.includes('#2 / 4') && bar.textContent.includes('15:01') &&
        getComputedStyle(header).visibility === 'hidden' && document.querySelectorAll(controls).length === 4;
      snapshot.players[0].online = false;
      draw();
      const frozen = bar.textContent.includes('#2 / 4');
      document.querySelector('.BattleResultNavigationComponentStyle-buttonWithTimer').textContent = 'Continue 1';
      draw();
      const last = document.documentElement.hasAttribute('data-tk-endsolid') && !document.querySelector(controls) &&
        getComputedStyle(header).visibility === 'visible';
      document.querySelector('main').remove();
      draw();
      return { before, frozen, last, cleared: !ui.hud._endHide && !document.querySelector(controls) &&
        !document.querySelector('[data-tk-endsolid],[data-tk-endsee],[data-tk-mystatson],#tk-endscreen-css') &&
        !document.getElementById('tk-hud-css').textContent.includes('BattleComponentStyle-canvasContainer:has(') };
    });
    assert.deepEqual(report, { before: true, frozen: true, last: true, cleared: true });
  });

  test('a missing player leaves the game header visible, then deathmatch shows place without a team score', async () => {
    await page.evaluate(results, { count: 4 });
    const report = await page.evaluate(() => {
      const header = document.querySelector('.BattleResultHeaderComponentStyle-accountTeams');
      snapshot.players = [];
      draw();
      const fallback = !document.querySelector('[data-tk-endbar]') && getComputedStyle(header).visibility === 'visible';
      snapshot.mode = 'DM';
      snapshot.teams = { TEAM_A: 0, TEAM_B: 0 };
      snapshot.players = [{ score: 12, online: false }, { score: 11 }, { me: true, score: 8 }, { score: 8 }];
      draw();
      const bar = document.querySelector('[data-tk-endbar]');
      return { fallback, result: bar.children[1].textContent, hasTeam: bar.textContent.includes('Team place') };
    });
    assert.deepEqual(report, { fallback: true, result: '#2 / 3', hasTeam: false });
  });

  function restartNotice() {
    const root = document.createElement('div');
    root.id = 'modal-root';
    root.innerHTML = '<div class="ModalStyle-shaded" style="position:fixed;inset:0;z-index:60;background:rgba(0,0,0,.5);display:grid;place-items:center">' +
      '<div class="ServerHaltAlertComponentStyle-container" style="padding:2em 3em;font:bold 1.6em Arial;text-align:center;background:#232932;color:white">' +
      '<span>Server restart in </span><div class="ServerHaltAlertComponentStyle-timer" style="margin-top:.7em;font-size:1.5em">01:00</div></div></div>';
    document.body.append(root);
    window.events = [];
    root.addEventListener('click', () => events.push('overlay'));
    ui.ipcRenderer.invoke = async (channel, key, how) => {
      if (channel === 'tk:replay-keep') {
        events.push([key, how]);
        return how === 'keep' ? 'later' : 'waits';
      }
      if (channel === 'tk:shot') {
        const shade = root.firstElementChild, css = q => getComputedStyle(document.querySelector(q));
        events.push(['shot', getComputedStyle(shade).opacity, css('[data-tk-endbar] > span').visibility,
          css('[data-tk-mystats]').filter, css('[data-tk-mystats]').visibility, css('[data-tk-endkeep]').visibility, css('[data-tk-endshot]').visibility]);
        return { file: 'score.png' };
      }
    };
  }

  async function clickCenter(el) {
    const { x, y, width, height } = await el.boundingBox();
    await page.mouse.click(x + width / 2, y + height / 2);
  }

  test('server restart keeps both results actions clickable and captures the scoreboard without the notice', async () => {
    await page.evaluate(results, { count: 3 });
    await page.evaluate(() => ui.tabFitTick(true));
    await page.evaluate(restartNotice);
    await page.locator('html[data-tk-endhalt]').waitFor({ timeout: 2000 });
    const save = page.locator('[data-tk-endkeep]'), camera = page.locator('[data-tk-endshot]');
    const positions = await page.evaluate(() => {
      const rect = q => document.querySelector(q).getBoundingClientRect();
      const a = rect('.ServerHaltAlertComponentStyle-container'), b = rect('[data-tk-endshot]'), c = rect('[data-tk-endkeep]');
      const foot = document.querySelector('[data-tk-mystats]');
      return [b.top > a.bottom, b.top === c.top, b.right < c.left, Math.abs(b.left + c.right - a.left - a.right) < 2,
        foot.getBoundingClientRect().top < a.bottom && getComputedStyle(foot).visibility === 'hidden'];
    });
    assert.deepEqual(positions, [true, true, true, true, true]);
    await clickCenter(save);
    assert.equal(await save.getAttribute('aria-pressed'), 'true');
    await clickCenter(camera);
    await page.locator('[data-tk-shotnote][data-done]').waitFor();
    assert.equal(await page.locator('.ModalStyle-shaded').evaluate(el => getComputedStyle(el).opacity), '1');
    await clickCenter(save);
    assert.equal(await save.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(await page.evaluate(() => events), [
      ['round1', 'keep'], ['shot', '0', 'visible', 'none', 'visible', 'hidden', 'hidden'], ['round1', 'undo'],
    ]);
    await page.evaluate(() => document.querySelector('#modal-root').remove());
    await page.locator('html[data-tk-endhalt]').waitFor({ state: 'detached', timeout: 2000 });
    assert.ok(await save.evaluate(el => {
      const r = el.getBoundingClientRect(), footer = document.querySelector('[data-tk-mystats]').getBoundingClientRect();
      return r.top > footer.bottom && Math.abs(r.right - footer.right) < 1;
    }));
  });

  test('forced results at the last second allow either action alone, without changing ordinary dialogs or recording modes', async () => {
    await page.setViewportSize({ width: 900, height: 480 });
    await page.evaluate(results, { count: 4 });
    await page.evaluate(restartNotice);
    const report = await page.evaluate(() => {
      const notice = document.querySelector('.ServerHaltAlertComponentStyle-container');
      notice.style.cssText += ';position:absolute;bottom:2px;left:50%;transform:translateX(-50%)';
      document.querySelector('.BattleResultNavigationComponentStyle-buttonWithTimer').textContent = 'Continue 0';
      ui.hud._match.result = null; // Results arrived before the history tick.
      const state = () => {
        draw();
        return ['endshot', 'endkeep'].map(id => {
          const el = document.querySelector('[data-tk-' + id + ']');
          if (!el) return false;
          const r = el.getBoundingClientRect(), x = r.left + r.width / 2;
          return r.bottom < notice.getBoundingClientRect().top && Math.abs(x - innerWidth / 2) <= 1 &&
            el.contains(document.elementFromPoint(x, r.top + r.height / 2)) ? true : 'misplaced';
        });
      };
      ui.settings.endShot = false;
      const manual = state();
      ui.recKeys.clear();
      const missing = state();
      ui.settings.endShot = true;
      ui.recKeys.add('round1');
      ui.settings.replayMode = 'always';
      const automatic = state();
      ui.settings.replayMode = 'never';
      const off = state();
      ui.settings.replayMode = 'manual';
      ui.hud._match.result = 'draw';
      notice.className = 'another-dialog';
      const ordinary = state();
      return { manual, missing, automatic, off, ordinary, cleaned: !document.documentElement.hasAttribute('data-tk-endhalt') };
    });
    assert.deepEqual(report, { manual: [false, true], missing: [false, false], automatic: [true, false],
      off: [true, false], ordinary: [false, false], cleaned: true });
  });

  test('a disconnect during a restart keeps Manual save tied to that scoreboard and restores the timer after capture failure', async () => {
    await page.evaluate(results, { count: 4 });
    await page.evaluate(restartNotice);
    await page.evaluate(() => {
      ui.settings.endScreen = false;
      ui.hud._match = null;
      const invoke = ui.ipcRenderer.invoke;
      ui.ipcRenderer.invoke = async (...args) => {
        if (args[0] === 'tk:shot') throw new Error('capture failed');
        return invoke(...args);
      };
      draw();
    });
    await clickCenter(page.locator('[data-tk-endshot]'));
    await page.locator('[data-tk-shotnote][data-done]').waitFor();
    assert.equal(await page.locator('.ModalStyle-shaded').evaluate(el => getComputedStyle(el).opacity), '1');
    await clickCenter(page.locator('[data-tk-endkeep]'));
    assert.deepEqual(await page.evaluate(() => events), [['round1', 'keep']]);
    await page.evaluate(() => {
      const table = document.querySelector('.BattleKillBoardComponentStyle-tableContainer');
      table.replaceWith(table.cloneNode(true));
      draw();
    });
    assert.equal(await page.locator('[data-tk-endkeep]').count(), 0);
  });

  test('results screenshot includes the footer and hides both controls even if Save replay is rebuilt', async () => {
    await page.evaluate(results, { count: 4 });
    await page.evaluate(() => {
      ui.hud._match._bookmarks = 3;
      ui.ipcRenderer.invoke = async (channel, name, frame) => {
        if (channel !== 'tk:shot') return null;
        const table = document.querySelector('.BattleKillBoardComponentStyle-tableContainer').getBoundingClientRect();
        const footer = document.querySelector('[data-tk-mystats]').getBoundingClientRect();
        const hidden = q => getComputedStyle(document.querySelector(q)).visibility === 'hidden';
        window.captured = {
          framed: frame.left === table.left / innerWidth && frame.right === table.right / innerWidth &&
            frame.top === table.top / innerHeight && frame.bottom === footer.bottom / innerHeight,
          clean: hidden('[data-tk-endshot]') && hidden('[data-tk-endkeep]') && hidden('[data-tk-bookmarks]'),
        };
        throw new Error('test failed capture');
      };
      document.querySelector('[data-tk-endshot]').click();
      document.querySelector('[data-tk-endkeep]').remove();
      draw();
    });
    await page.locator('[data-tk-shotnote][data-done]').waitFor();
    assert.deepEqual(await page.evaluate(() => window.captured), { framed: true, clean: true });
    assert.ok(await page.locator('[data-tk-endkeep]').isVisible(), 'restored even if saving failed');
  });

  test('the screenshot preview expands left and leaves Save replay in place', async () => {
    await page.evaluate(results, { count: 4 });
    await page.evaluate(() => {
      ui.ipcRenderer.invoke = async channel => channel === 'tk:shot' ? { file: 'test.jpg' } : null;
      window.saveLeft = document.querySelector('[data-tk-endkeep]').getBoundingClientRect().left;
      document.querySelector('[data-tk-endshot]').click();
    });
    const preview = page.locator('[data-tk-shotnote][data-file]');
    await preview.waitFor();
    const fits = await preview.evaluate(card => {
      const save = document.querySelector('[data-tk-endkeep]');
      const shot = document.querySelector('[data-tk-endshot]').getBoundingClientRect();
      const animation = card.getAnimations().find(a => a.animationName === 'tk-shotin');
      return [0, 100, 200].every(time => {
        if (animation) { animation.pause(); animation.currentTime = time; }
        const rect = card.getBoundingClientRect(), replay = save.getBoundingClientRect();
        return rect.left < shot.left && Math.abs(rect.right - shot.right) < 1 && rect.right < replay.left &&
          replay.left === window.saveLeft && getComputedStyle(save).visibility === 'visible';
      });
    });
    assert.ok(fits);
  });

  test('bookmarked results count only accepted presses, keep both controls aligned through Save and Undo, then reset', async () => {
    await page.evaluate(results, { count: 4 });
    const report = await page.evaluate(async () => {
      const { hud, REC, ipcRenderer } = ui;
      const match = hud._match;
      match.result = null;
      REC.cur = { key: match.key, out: ui.recWriter(), pend: [], at: 1, start: 2000, t0: performance.now() - 15300 };
      let finish;
      const replies = [203, null, 204, new Promise(resolve => { finish = resolve; })];
      ipcRenderer.invoke = async (ch, key, how) => ch === 'tk:replay-bookmark' ? replies.shift() : how === 'keep' ? 'kept' : 'waits';
      const flush = () => new Promise(resolve => setTimeout(resolve, 0));
      for (let i = 0; i < 4; i++) {
        window.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'KeyB', altKey: true }));
        await flush();
      }
      match.result = 'win';
      draw();
      const save = document.querySelector('[data-tk-endkeep]');
      const badge = () => save.querySelector('[data-tk-bookmarks]');
      const before = badge().textContent;
      finish(205);
      await flush();
      draw();
      const states = [];
      const rect = el => el.getBoundingClientRect();
      const shot = document.querySelector('[data-tk-endshot]'), left = rect(shot).left;
      for (let i = 0; i < 3; i++) {
        if (i) { save.click(); await flush(); draw(); }
        states.push([save.getAttribute('aria-pressed'), badge().textContent, !!badge().querySelector('svg'),
          rect(shot).left === left && rect(shot).right < rect(save).left && rect(badge()).right < rect(save).right]);
      }
      hud._match = { key: 'next', result: 'win' };
      ui.recKeys.add('next');
      draw();
      return { before, states, cleared: !document.querySelector('[data-tk-endkeep] [data-tk-bookmarks]') };
    });
    assert.deepEqual(report, { before: '×2', states: ['false', 'true', 'false'].map(on => [on, '×3', true, true]), cleared: true });
  });

  test('a delayed manual save cannot mark the following round as saved', async () => {
    await page.evaluate(results, { count: 4 });
    const report = await page.evaluate(async () => {
      const calls = [];
      let finish;
      ui.ipcRenderer.invoke = async (channel, key, how) => {
        if (channel !== 'tk:replay-keep') return;
        calls.push([key, how]);
        if (key === 'round1') return new Promise(resolve => { finish = resolve; });
        return how === 'keep' ? 'kept' : 'waits';
      };
      const save = () => document.querySelector('[data-tk-endkeep]');
      const flush = () => new Promise(resolve => setTimeout(resolve, 0));
      save().click();
      save().click();
      const busy = save().textContent;
      ui.hud._match = { key: 'round2', result: 'draw' };
      ui.recKeys.add('round2');
      ui.settings.endShot = false;
      draw();
      finish('kept');
      await flush();
      const next = save().textContent;
      save().click();
      await flush();
      const saved = save().textContent;
      save().click();
      await flush();
      return { calls, busy, next, saved, undone: save().textContent, noShot: !document.querySelector('[data-tk-endshot]') };
    });
    assert.deepEqual(report, { calls: [['round1', 'keep'], ['round2', 'keep'], ['round2', 'undo']],
      busy: 'Saving…', next: 'Save replay', saved: 'Replay saved', undone: 'Save replay', noShot: true });
  });

  test('chat log clips only the covered edge of the results footer and buttons', async () => {
    await page.evaluate(results, { count: 4 });
    const report = await page.evaluate(() => {
      const foot = document.querySelector('[data-tk-mystats]'), shot = document.querySelector('[data-tk-endshot]');
      const chat = document.createElement('div');
      document.body.append(chat);
      chat.className = 'ChatComponentStyle-chatWindow';
      chat.style.cssText = 'position:fixed;inset:0 0 0 55%;min-height:80vh';
      draw();
      const right = !!foot.style.clipPath && !!shot.style.clipPath;
      const previous = foot.style.clipPath;
      chat.style.inset = '0 55% 0 0';
      draw();
      const left = !!foot.style.clipPath && previous !== foot.style.clipPath && !shot.style.clipPath;
      chat.remove();
      draw();
      return { right, left, restored: !foot.style.clipPath && !shot.style.clipPath };
    });
    assert.deepEqual(report, { right: true, left: true, restored: true });
  });

  test('profile code preview ignores late replies and submits only the checked sections once', async () => {
    const report = await page.evaluate(async () => {
      const box = document.createElement('div'), row = document.createElement('div');
      box.append(row);
      document.body.append(box);
      const pending = {}, submitted = [];
      ui.ipcRenderer.invoke = (channel, code) => new Promise(resolve => {
        if (channel === 'tk:prof-preview') pending[code] = resolve;
        else resolve(null);
      });
      ui.pmCodePanel(box, row, 'import', 'Choose settings', 'Import', async (...args) => { submitted.push(args); });
      const ta = box.querySelector('textarea'), button = box.querySelector('button');
      const paste = value => { ta.value = value; ta.dispatchEvent(new Event('input')); };
      const tick = () => new Promise(resolve => setTimeout(resolve, 0));
      paste('broken');
      pending.broken({ error: 'Broken code' });
      await tick();
      const invalid = button.disabled && box.textContent.includes('Broken code');
      paste('first');
      paste('second');
      pending.second({ name: '<b>Setup</b>', parts: [{ id: 'hud', label: 'HUD', n: 2 }, { id: 'keys', label: 'Keys' }] });
      await tick();
      pending.first({ error: 'Wrong preview' });
      await tick();
      const visible = box.textContent.includes('<b>Setup</b>') && box.textContent.includes('HUD (2)') && !box.textContent.includes('Wrong preview');
      const [hud, keys] = box.querySelectorAll('input');
      keys.click();
      hud.click();
      const empty = button.disabled;
      hud.click();
      button.click();
      button.click();
      return { invalid, visible, empty, submitted };
    });
    assert.deepEqual(report, { invalid: true, visible: true, empty: true, submitted: [['second', ['hud']]] });
  });

  test('import from main identifies the selected profile and guards both actions against an empty selection', async () => {
    const report = await page.evaluate(async () => {
      const box = document.createElement('div');
      document.body.append(box);
      ui.ipcRenderer.invoke = async channel => channel === 'tk:prof-list' ? {
        list: [{ id: '1', name: 'Current' }], active: '1', main: '1', fromMain: 'Player A',
        source: { key: 'a1', id: '2', name: 'CTF', parts: [{ id: 'gAudio', label: 'Sound', n: 0 }] },
      } : null;
      await ui.pmRender(box);
      const button = [...box.querySelectorAll('button')].find(x => x.textContent === 'Import from main account');
      button.click();
      const pop = box.querySelector('.tkp-pop');
      const actions = [...pop.querySelectorAll('.tkp-pop-yes,.tkp-pop-rep')];
      const input = pop.querySelector('input');
      input.click();
      const disabled = actions.map(x => x.disabled);
      input.click();
      return { title: pop.querySelector('.tkp-pop-t').textContent, disabled, enabled: actions.every(x => !x.disabled) };
    });
    assert.deepEqual(report, { title: 'Import “CTF” from Player A?', disabled: [true, true], enabled: true });
  });
  function lobby() {
    document.body.insertAdjacentHTML('beforeend', '<main id="app-root"><section>' +
      '<div class="MainScreenComponentStyle-playButtonContainer" style="position:fixed;left:36px;top:48px;width:280px;height:110px;font-size:14px">' +
      '<button class="MainScreenComponentStyle-buttonPlay">PLAY</button></div>' +
      '<div class="MainScreenComponentStyle-blockMainMenu" style="position:fixed;top:170px;left:36px;transform:translateX(7px)">' +
      '<ul><li class="activeItem" id="garage"><span id="garage-label">GARAGE</span></li></ul></div></section></main>');
    window.__tkNav = { allBattles: () => [], matchSnap: () => null };
    Object.assign(ui.settings, { playButtons: true, battleLink: true, numberKeys: true, replayMode: 'manual', playTiles: null,
      playFav: { mode: 'Capture the flag', index: 1 } });
    window.draw = () => {
      ui.playQuick(); ui.playFavourite(); ui.menuLinkBox(); ui.historyButton(); ui.checkLobbyMenu();
    };
    window.home = document.querySelector('.MainScreenComponentStyle-blockMainMenu');
    window.clicks = [];
    document.querySelector('.MainScreenComponentStyle-buttonPlay').onclick = () => {
      clicks.push('play');
      const picker = document.createElement('div');
      picker.className = 'BattlePickComponentStyle-modeCards';
      document.body.append(picker);
    };
    window.fillPicker = () => {
      const picker = document.querySelector('.BattlePickComponentStyle-modeCards');
      const cell = name => '<div><span class="BattlePickComponentStyle-descriptionBattle">' + name + '</span></div>';
      picker.innerHTML = '<div class="BattlePickComponentStyle-cardContentLeft">' + cell('Quick') + cell('Modes') +
        '</div><div class="BattlePickComponentStyle-cardContentRight">' + cell('Pro') + '</div>';
      for (const tile of picker.querySelectorAll('span')) tile.parentElement.onclick = () => {
        clicks.push(tile.textContent);
        picker.remove();
      };
    };
    window.fillModes = names => {
      for (const name of names) {
        const card = document.createElement('div');
        card.className = 'blockCard descriptionMode';
        card.innerHTML = '<h2>' + name + '</h2>';
        card.onclick = () => clicks.push(name);
        document.body.append(card);
      }
    };
    draw();
  }

  function lobbyBoard() {
    ui.ipcRenderer.invoke = async key => key === 'tk:patch-report' ? [] : null;
    document.querySelector('#app-root').insertAdjacentHTML('beforeend',
      '<div class="UserInfoContainerStyle-blockForIconTankiOnline">' +
      '<img src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E#iconTankiOnline" style="position:fixed;left:540px;top:3px;width:180px;height:60px"></div>');
    ui.hud._plankDone = true;
    ui.tweakedPlank();
  }

  test('TWEAKED toggles F8 once per click, also from a subpage and while waiting for the menu', async () => {
    await page.evaluate(lobby);
    await page.evaluate(lobbyBoard);
    const menu = page.locator('#tk-hud-ui .panel');
    await page.mouse.click(702, 40);
    assert.equal(await menu.count(), 1);
    await page.mouse.click(702, 40);
    assert.equal(await menu.count(), 0, 'a second click closes Home');
    await page.evaluate(() => ui.openMenu('battle'));
    const layout = await menu.evaluate(el => {
      const board = document.querySelector('[data-tk-plank]').getBoundingClientRect(), r = el.getBoundingClientRect();
      return r.top >= board.bottom && r.bottom <= innerHeight;
    });
    assert.ok(layout, 'the tall subpage fits below the board');
    assert.ok(await page.evaluate(() => !!document.elementFromPoint(702, 40).closest('[data-tk-plank]')));
    await page.mouse.down();
    const pressed = await menu.count();
    await page.mouse.up();
    assert.equal(await menu.count(), 0, 'release must not reopen Home');
    assert.equal(pressed, 1, 'a press alone does not close F8');
    await page.evaluate(() => { ui.settings.menu = { x: 25, y: 15 }; });
    await page.mouse.click(702, 40);
    assert.equal(await menu.count(), 1);
    assert.deepEqual(await menu.evaluate(el => [el.style.left, el.style.top]), ['25px', '15px']);
    await page.mouse.click(10, 300);
    assert.equal(await menu.count(), 0, 'clicks outside still close F8');
    const pending = await page.evaluate(async () => {
      const board = document.querySelector('[data-tk-plank]');
      let finish;
      const report = new Promise(resolve => { finish = resolve; });
      ui.ipcRenderer.invoke = () => report;
      board.click(); board.click();
      finish([]);
      await report;
      return !!document.querySelector('#tk-hud-ui').shadowRoot.querySelector('.panel');
    });
    assert.equal(pending, false);
  });

  test('TWEAKED stays solid and darkens with PLAY under restart notices, even when hovered', async () => {
    await page.evaluate(lobby);
    await page.evaluate(lobbyBoard);
    await page.mouse.move(702, 40);
    const result = await page.evaluate(() => {
      const plank = document.querySelector('[data-tk-plank]'), play = document.querySelector('[data-tk-playrow]');
      const layer = document.createElement('div');
      layer.style.cssText = 'position:fixed;inset:0;z-index:100';
      document.body.append(layer);
      const levels = [];
      for (const alpha of [.4, .65]) {
        layer.style.background = 'rgba(0,0,0,' + alpha + ')';
        draw(); ui.tweakedPlank();
        levels.push([plank.inert, getComputedStyle(plank).opacity, plank.style.filter === play.style.filter,
          plank.style.pointerEvents, document.elementFromPoint(702, 40) === layer]);
      }
      layer.remove();
      draw(); ui.tweakedPlank();
      return { levels, restored: !plank.inert && !plank.style.filter && !plank.style.pointerEvents };
    });
    const blocked = [true, '1', true, 'none', true];
    assert.deepEqual(result, { levels: [blocked, blocked], restored: true });
    await page.mouse.click(702, 40);
    assert.equal(await page.locator('#tk-hud-ui .panel').count(), 1);
  });

  test('F8 keeps search in reach while scrolling and resets the list for a new query', async () => {
    await page.setViewportSize({ width: 900, height: 480 });
    await page.evaluate(() => {
      ui.ipcRenderer.invoke = async key => key === 'tk:patch-report' ? [] : null;
      return ui.openMenu('home');
    });
    const menu = page.locator('#tk-hud-ui .panel'), search = menu.locator('.msearch input');
    await search.fill('battle');
    const scrolling = await menu.evaluate(el => {
      const body = el.querySelector('.body'), input = el.querySelector('.msearch input');
      const y = input.getBoundingClientRect().top;
      body.scrollTop = body.scrollHeight;
      return [body.scrollTop > 100, y === input.getBoundingClientRect().top];
    });
    assert.deepEqual(scrolling, [true, true]);
    await page.keyboard.type('s');
    assert.equal(await menu.locator('.body').evaluate(body => body.scrollTop), 0);
    await search.fill('tweaked');
    assert.equal(await menu.locator('.found .row', { hasText: 'TWEAKED board' }).count(), 1);
    await page.keyboard.press('Escape');
    assert.equal(await search.inputValue(), '');
    await page.keyboard.press('Escape');
    assert.equal(await menu.count(), 0);
  });

  test('lobby actions stay aligned, preserve game transforms and stop taking focus under a game layer', async () => {
    await page.evaluate(lobby);
    const report = await page.evaluate(() => {
      const rect = q => document.querySelector(q).getBoundingClientRect();
      const grid = rect('[data-tk-playrow]'), quick = rect('[data-tk-quickrow]'), link = rect('[data-tk-menulink]');
      const before = home.getBoundingClientRect().top;
      draw(); draw();
      const stable = grid.bottom === quick.top && quick.bottom < link.top && link.bottom < before &&
        home.getBoundingClientRect().top === before && home.style.transform === 'translateX(7px)';
      const items = [...home.querySelectorAll('li')].map(x => x.textContent);
      const originals = home.querySelectorAll('[id]').length === 2 && home.querySelectorAll('.activeItem').length === 1;
      const cover = document.createElement('div');
      cover.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:50';
      document.body.append(cover);
      draw();
      const parts = [...document.querySelectorAll('[data-tk-playrow],[data-tk-quickrow],[data-tk-menulink]')];
      const dim = parts.every(x => x.inert) && !ui.numKeyTargets();
      cover.remove();
      draw();
      const restored = parts.every(x => !x.inert);
      ui.settings.playButtons = false;
      draw();
      const off = parts.every(x => !x.isConnected) && home.style.transform === 'translateX(7px)' &&
        home.getBoundingClientRect().top === 170 && getComputedStyle(document.querySelector('.MainScreenComponentStyle-buttonPlay')).visibility === 'visible';
      return { stable, items, originals, dim, restored, off };
    });
    assert.deepEqual(report, { stable: true, items: ['GARAGE', 'MATCH HISTORY', 'REPLAYS'], originals: true, dim: true, restored: true, off: true });
  });

  test('long Quick access menus scroll inside a small window, block numbers and close on Esc or navigation', async () => {
    await page.setViewportSize({ width: 650, height: 410 });
    await page.evaluate(lobby);
    const report = await page.evaluate(() => {
      ui.settings.listTabs = Array.from({ length: 25 }, (_, i) => 'Custom ' + i);
      const open = () => document.querySelector('[data-tk-fav] button:last-child').click();
      const popup = () => document.querySelector('[data-tk-linkmenu]:not([data-tk-closing])');
      const key = (key, code) => window.dispatchEvent(new KeyboardEvent('keydown', { key, code, cancelable: true }));
      open();
      const menu = popup();
      const fits = menu.offsetTop >= 0 && menu.offsetTop + menu.offsetHeight <= innerHeight && menu.scrollHeight > menu.clientHeight;
      menu.scrollTop = menu.scrollHeight;
      const scrolls = menu.scrollTop > 0;
      key('1', 'Digit1');
      key('Escape', 'Escape');
      const escaped = !popup();
      open();
      document.querySelector('#app-root').remove();
      draw();
      return { fits, scrolls, escaped, gone: !popup(), clicks };
    });
    assert.deepEqual(report, { fits: true, scrolls: true, escaped: true, gone: true, clicks: [] });
  });

  test('Paste replaces the favourite menu, Esc keeps the draft, and a late clipboard read cannot undo edits', async () => {
    await page.evaluate(lobby);
    const report = await page.evaluate(async () => {
      const field = document.querySelector('[data-tk-menulink] input');
      const open = () => field.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
      const popup = () => document.querySelector('[data-tk-linkmenu]:not([data-tk-closing])');
      const flush = () => new Promise(resolve => setTimeout(resolve, 0));
      field.value = 'draft';
      document.querySelector('[data-tk-fav] button:last-child').click();
      open();
      const replaced = document.querySelectorAll('[data-tk-linkmenu]').length === 1 && popup().lastChild.textContent === 'Paste';
      field.focus();
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      const escaped = !popup() && field.value === 'draft';
      let finish;
      ui.ipcRenderer.invoke = channel => channel === 'tk:paste' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve(null);
      open();
      popup().lastChild.click();
      field.value = 'new draft';
      finish('old');
      await flush();
      const preserved = field.value === 'new draft';
      open();
      popup().lastChild.click();
      finish('  copied  ');
      await flush();
      return { replaced, escaped, preserved, pasted: field.value, focus: document.activeElement === field };
    });
    assert.deepEqual(report, { replaced: true, escaped: true, preserved: true, pasted: 'copied', focus: true });
  });
  test('a shortcut waits for the requested tile and learns the completed Play window', async () => {
    await page.evaluate(lobby);
    const report = await page.evaluate(async () => {
      document.querySelector('[data-tk-tile="pro"]').click();
      ui.readPickWindow();
      const pending = ui.settings.playTiles === null;
      fillPicker();
      await Promise.resolve();
      return { pending, clicks, name: ui.settings.playTiles.pro.name };
    });
    assert.deepEqual(report, { pending: true, clicks: ['play', 'Pro'], name: 'Pro' });
  });

  for (const action of ['reordered', 'missing', 'cancelled']) {
    test('quick access uses the named mode only when available and still requested (' + action + ')', async () => {
      await page.evaluate(lobby);
      const report = await page.evaluate(async action => {
        document.querySelector('[data-tk-favgo]').click();
        fillPicker();
        await Promise.resolve();
        if (action === 'cancelled') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }));
        fillModes(['Quick', 'Siege', ...(action === 'missing' ? [] : ['CAPTURE THE FLAG'])]);
        await Promise.resolve();
        return { clicks, visible: !document.documentElement.hasAttribute('data-tk-modepick') };
      }, action);
      assert.deepEqual(report, { clicks: ['play', 'Modes', ...(action === 'reordered' ? ['CAPTURE THE FLAG'] : [])], visible: true });
    });
  }
  function panelScene() {
    ui.settings.settingsOverlay = true;
    document.body.insertAdjacentHTML('beforeend', '<div id="root"><div id="app-root"></div><div id="modal-root"></div></div>');
    window.appRoot = document.querySelector('#app-root');
    // Let the mutation handlers reconcile the panel. Geometry reads below force layout.
    window.frame = () => new Promise(resolve => setTimeout(resolve, 0));
    window.friends = '<div class="FriendListComponentStyle-containerFriends" style="font-size:16px">' +
      '<div class="FriendRequestComponentStyle-blockInformationCommunity" style="width:440px;margin:auto;height:56px"></div>' +
      '<div class="FriendListComponentStyle-scrollCommunity" style="height:250px;width:460px;margin:auto"></div></div>';
    window.invite = '<div class="InvitationWindowsComponentStyle-centerBlock" style="width:500px;margin:auto;font-size:16px">' +
      '<div class="InvitationWindowsComponentStyle-header" style="height:70px"></div>' +
      '<div class="InvitationWindowsComponentStyle-usersScroll" style="height:560px;max-height:550px;overflow:auto"></div>' +
      '<div class="InvitationWindowsComponentStyle-buttonsContainer" style="transform:translateX(3px)">' +
      '<button class="InvitationWindowsComponentStyle-backButton" style="height:50px">Back</button></div></div>';
    window.canBlur = e => getComputedStyle(e).backdropFilter.includes('blur(');
    window.screenLayer = (where, html) => {
      const layer = document.createElement('div');
      layer.style.cssText = 'position:absolute;inset:0;padding-top:90px;box-sizing:border-box';
      layer.innerHTML = html;
      where.append(layer);
      return layer;
    };
  }

  test('a rapid Home to list transition keeps the scrolled list behind Friends, then releases the copy', async () => {
    await page.evaluate(panelScene);
    const report = await page.evaluate(async () => {
      const home = screenLayer(appRoot, '<div class="MainScreenComponentStyle-playButtonContainer"></div>');
      ui.menuCopyTake();
      home.remove();
      const list = screenLayer(appRoot, '<div class="ProBattlesComponentStyle-battlesContainer" style="overflow:auto;height:90px">' +
        '<div style="height:800px"></div></div>');
      list.firstChild.scrollTop = 177;
      ui.menuCopyTake('menu', list.firstChild);
      list.remove();
      const layer = screenLayer(appRoot, friends);
      await frame();
      const host = document.querySelector('#tk-menucopy');
      const copy = host.shadowRoot.querySelector('.ProBattlesComponentStyle-battlesContainer');
      const first = { blurred: canBlur(layer), inert: host.inert, scroll: copy?.scrollTop };
      const replacement = screenLayer(appRoot, '');
      replacement.append(layer.firstChild);
      await frame();
      const moved = canBlur(replacement) && !canBlur(layer) && !layer.hasAttribute('data-tk-panelov');
      replacement.remove();
      await frame();
      const gone = !host.isConnected;
      screenLayer(appRoot, invite);
      await frame();
      return { ...first, moved, gone, stale: !!document.querySelector('#tk-menucopy') };
    });
    assert.deepEqual(report, { blurred: true, inert: true, scroll: 177, moved: true, gone: true, stale: false });
  });

  test('invite card stays above its buttons, ignores inside clicks and gives the game its styles back', async () => {
    await page.evaluate(panelScene);
    const report = await page.evaluate(async () => {
      const layer = screenLayer(appRoot, invite), block = layer.firstChild;
      const users = block.children[1], buttons = block.lastChild;
      let back = 0;
      buttons.firstChild.onclick = () => { back++; };
      await frame();
      const rect = () => buttons.firstChild.getBoundingClientRect();
      const before = rect().bottom;
      ui.panelMeasure();
      const fits = before < innerHeight - 20 && users.getBoundingClientRect().bottom <= rect().top + 1 && rect().bottom === before;
      block.firstChild.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      const bounds = block.getBoundingClientRect();
      layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: bounds.left - 10, clientY: bounds.top + 10 }));
      const inside = back;
      layer.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 12, clientY: 400 }));
      const outside = back;
      ui.settings.settingsOverlay = false;
      ui.settingsOverlay();
      const native = !canBlur(layer) && getComputedStyle(users).maxHeight === '550px' && buttons.style.transform === 'translateX(3px)' &&
        !block.hasAttribute('data-tk-panel') && getComputedStyle(block).position === 'static';
      ui.settings.settingsOverlay = true;
      ui.settingsOverlay();
      return { fits, inside, outside, native, restored: canBlur(layer) && rect().bottom === before };
    });
    assert.deepEqual(report, { fits: true, inside: 0, outside: 1, native: true, restored: true });
  });

  for (const kind of ['friends', 'invite']) {
    test('in-battle ' + kind + ' blurs the list when opened there and the live battle when opened from pause', async () => {
      await page.evaluate(panelScene);
      const report = await page.evaluate(async kind => {
        const battle = screenLayer(appRoot, '');
        battle.className = 'BattleComponentStyle-canvasContainer';
        const clock = document.createElement('div');
        clock.id = 'tk-battletimer';
        document.body.append(clock);
        let front = 0, show = 0;
        window.__tkBattleFront = () => front++;
        window.__tkBattleShow = () => show++;
        ui.hud._blOn = true;
        const list = screenLayer(battle, '<div class="ProBattlesComponentStyle-battlesContainer"></div>');
        ui.battleListCopy();
        list.remove();
        const layer = screenLayer(battle, window[kind]);
        await frame();
        const copy = document.querySelector('#tk-battlelistcopy');
        const fromList = !!copy && copy.nextElementSibling === layer && copy.inert && canBlur(layer) &&
          clock.parentElement === battle && clock.hasAttribute('data-tk-behind') && !front && !show;
        layer.remove();
        ui.hud._blOn = false;
        await frame();
        const closed = !copy?.isConnected && clock.parentElement === document.body && !clock.hasAttribute('data-tk-behind');
        const direct = screenLayer(battle, window[kind]);
        await frame();
        const fromPause = canBlur(direct) && !document.querySelector('#tk-battlelistcopy, #tk-menucopy') && front === 1 && show === 1;
        return { fromList, closed, fromPause };
      }, kind);
      assert.deepEqual(report, { fromList: true, closed: true, fromPause: true });
    });
  }

  test('the first Clan load keeps the lobby controls and number labels visible but inert until Home is replaced', async () => {
    await page.evaluate(lobby);
    const report = await page.evaluate(async () => {
      const app = document.querySelector('#app-root');
      app.insertAdjacentHTML('beforeend', '<div class="UserInfoContainerStyle-blockForIconTankiOnline">' +
        '<img src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E#iconTankiOnline" style="position:fixed;left:600px;top:10px;width:180px;height:80px"></div>' +
        '<button class="FooterComponentStyle-clanButton">Clan</button>');
      ui.hud._plankDone = true;
      ui.tweakedPlank();
      // Include the optional event tile so this lobby has all five numbers.
      ui.settings.playTiles = { quick: { name: 'Quick' }, pro: { name: 'Pro' }, modes: { name: 'Modes' }, event: { name: 'Event' } };
      draw();
      ui.hud._numLook = { bg: 'black', color: 'white', radius: '2px', font: 'Arial', weight: '600', h: 14, fs: 11 };
      ui.numKeyTick();
      const badges = [...document.querySelectorAll('[data-tk-numkey]')];
      const parts = ['playrow', 'quickrow', 'menulink', 'plank'].map(id => document.querySelector('[data-tk-' + id + ']'));
      const visible = el => el.isConnected && getComputedStyle(el).visibility === 'visible';
      app.querySelector('button.FooterComponentStyle-clanButton').click();
      const loader = document.createElement('div');
      loader.className = 'LobbyLoaderComponentStyle-container';
      loader.style.cssText = 'position:fixed;inset:0;z-index:100';
      document.body.append(loader);
      await new Promise(resolve => setTimeout(resolve, 0));
      draw(); ui.tweakedPlank(); ui.numKeyTick();
      const kept = parts.every(x => visible(x) && x.inert) && !ui.numKeyTargets();
      const labels = badges.filter(visible).map(x => x.textContent);
      app.replaceChildren();
      loader.remove();
      draw(); ui.tweakedPlank(); ui.numKeyTick();
      return { kept, labels, gone: [...parts, ...badges].every(x => !x.isConnected) };
    });
    assert.deepEqual(report, { kept: true, labels: ['1', '2', '3', '4', '5'], gone: true });
  });

  test('a quick lobby clan load skips the flash and a slow one still shows progress', async () => {
    await page.evaluate(panelScene);
    const report = await page.evaluate(async () => {
      appRoot.innerHTML = '<button class="FooterComponentStyle-clanButton"><span>Clan</span></button>';
      const mount = () => {
        const loader = document.createElement('div');
        loader.className = 'LobbyLoaderComponentStyle-container';
        appRoot.append(loader);
        return loader;
      };
      const click = () => appRoot.querySelector('span').click();
      appRoot.querySelector('button').onclick = mount;
      click();
      await frame();
      const quick = appRoot.lastChild, opacity = el => getComputedStyle(el).opacity;
      const hidden = opacity(quick) === '0' && getComputedStyle(quick).pointerEvents === 'auto';
      quick.remove();
      const other = mount();
      await frame();
      const unaffected = opacity(other) === '1';
      other.remove();
      click();
      await frame();
      const slow = appRoot.lastChild;
      const initial = opacity(slow);
      await new Promise(resolve => setTimeout(resolve, 680));
      return { hidden, unaffected, initial, delayed: opacity(slow), visit: !!ui.hud._blClan };
    });
    assert.deepEqual(report, { hidden: true, unaffected: true, initial: '0', delayed: '1', visit: false });
  });

  test('a quick lobby clan reopen keeps the cached Info visible only while its column is empty', async () => {
    await page.evaluate(panelScene);
    const report = await page.evaluate(async () => {
      const current = { name: 'Lobby.Home' };
      window.__tkNav = { loaded: () => true };
      ui.hud._store = { bas_1: { screen: { current, toString: () => 'Screen(current=...)' } } };
      appRoot.innerHTML = '<button class="FooterComponentStyle-clanButton">Clan</button><section></section>';
      appRoot.firstChild.click();
      current.name = 'Lobby.Clans.Info';
      const column = appRoot.lastChild;
      column.innerHTML = '<header>Clan</header><nav>Tabs</nav><div class="ClanInfoComponentStyle-horizontalWrapperClan">Cached</div>';
      await frame();
      column.replaceChildren();
      await frame();
      const held = column.querySelector('[inert]')?.textContent;
      column.insertAdjacentHTML('beforeend', '<header>Clan</header><div class="ClanInfoComponentStyle-horizontalWrapperClan">Updated</div>');
      await frame();
      return { held, fresh: column.textContent, copies: column.querySelectorAll('[inert]').length };
    });
    assert.deepEqual(report, { held: 'ClanTabsCached', fresh: 'ClanUpdated', copies: 0 });
  });

  for (const source of ['Home', 'list footer', 'list player']) test('lobby Clan keeps a blurred copy from ' + source + ' across tabs', async () => {
    await page.evaluate(panelScene);
    const report = await page.evaluate(async source => {
      const home = source === 'Home', previous = home ? 'Lobby.Home' : 'Lobby.Battles.List';
      const current = { name: previous };
      window.__tkNav = { inBattle: () => false, loaded: () => true, back: () => 'back' };
      const store = ui.hud._store = { bas_1: { screen: { current, toString: () => 'Screen(current=...)' } }, cas(action) {
        if (action === 'back') { current.name = previous; layer.replaceWith(origin); }
      } };
      const cls = home ? 'MainScreenComponentStyle-playButtonContainer' : 'ProBattlesComponentStyle-battlesContainer';
      const origin = screenLayer(appRoot, '<div class="' + cls + '" style="height:80px;overflow:auto"><div style="height:600px">Source</div></div>' +
        '<button class="FooterComponentStyle-clanButton">Clan</button>');
      if (!home) origin.firstChild.scrollTop = 168;
      if (source === 'list player') ui.hud.battleClanOpening();
      else {
        origin.lastChild.dispatchEvent(new PointerEvent('pointerdown', { bubbles:true }));
        origin.lastChild.click();
      }
      origin.remove();
      await frame();
      current.name = 'Lobby.Clans.Info';
      const header = '<div class="BreadcrumbsComponentStyle-headerContainer"></div>';
      let layer = screenLayer(appRoot, header + '<section class="ClanInfoComponentStyle-containerParametersClan"><header>Info</header></section>');
      layer.style.background = 'black';
      await frame();
      const copy = document.getElementById('tk-menucopy'), original = copy?.shadowRoot.querySelector('.' + cls);
      const info = canBlur(layer) && getComputedStyle(layer).backgroundColor === 'rgba(0, 0, 0, 0)' &&
        getComputedStyle(layer.lastChild, '::after').backgroundColor === 'rgb(16, 20, 25)';
      const hangar = ui.hud.keepHangar(store);
      current.name = 'Lobby.Clans.Members';
      layer.remove();
      await frame();
      layer = screenLayer(appRoot, header + '<section class="FriendListComponentStyle-containerMembers" style="display:flex;flex-direction:column;align-items:center">' +
        '<header style="width:700px">Members</header><div style="width:700px;height:400px"></div></section>');
      await frame();
      const members = canBlur(layer) && copy?.inert && copy === document.getElementById('tk-menucopy') &&
        !!copy.getClientRects().length && original?.textContent === 'Source' && (home || original.scrollTop === 168);
      if (source !== 'list player') {
        // The own clan's Requests tab reuses the Members wrapper but replaces its rows.
        for (const tab of ['Requests', 'Members']) {
          current.name = 'Lobby.Clans.' + tab;
          layer.querySelector('header').textContent = tab;
          await frame();
          if (!canBlur(layer) || copy !== document.getElementById('tk-menucopy') || ui.hud.keepHangar(store) !== home) {
            return { lostBackdropOn: tab };
          }
        }
      }
      ui.settings.settingsOverlay = false;
      ui.settingsOverlay();
      const disabled = !canBlur(layer) && !copy?.getClientRects().length && !ui.hud.keepHangar(store);
      ui.settings.settingsOverlay = true;
      ui.settingsOverlay();
      layer.dispatchEvent(new MouseEvent('click', { bubbles:true, clientX:20, clientY:250 }));
      await frame();
      return { info, hangar, members, disabled, closed: current.name === previous && !copy?.isConnected &&
        !appRoot.hasAttribute('data-tk-clan-open') && !ui.hud._blClan };
    }, source);
    assert.deepEqual(report, { info:true, hangar:source === 'Home', members:true, disabled:true, closed:true });
  });

  test('the clan background aligns Info and Members below the tabs with equal top and side insets', async () => {
    await page.evaluate(panelScene);
    const report = await page.evaluate(async () => {
      const battle = screenLayer(appRoot, '');
      battle.className = 'BattleComponentStyle-canvasContainer';
      const list = screenLayer(battle, '<div class="ProBattlesComponentStyle-battlesContainer"></div>');
      ui.hud.battleScreen(true);
      ui.hud.battleScreen(false, true);
      list.remove();
      const layer = screenLayer(battle, '<div class="BreadcrumbsComponentStyle-headerContainer"></div>');
      const results = [];
      for (const info of [true, false]) {
        const panel = document.createElement('section');
        panel.className = info ? 'ClanInfoComponentStyle-containerParametersClan' : 'FriendListComponentStyle-containerMembers';
        panel.style.cssText = 'display:flex;flex-direction:column;align-items:center;height:530px;font-size:12px;margin:0 auto;width:' + (info ? '71.25em' : '100%');
        panel.innerHTML = '<header style="width:71.25em;height:72px;margin-top:' + (info ? 0 : 10) + 'px"></header>' +
          '<div style="width:71.25em;height:300px;margin-top:8px;overflow:auto"></div>';
        const outer = info ? document.createElement('div') : panel;
        if (info) {
          outer.className = 'ClanInfoComponentStyle-horizontalWrapperClan';
          outer.style.cssText = 'display:flex;font-size:12px;margin-top:.5em';
          outer.append(panel);
        } else panel.style.marginTop = '10px';
        layer.append(outer);
        await frame();
        const box = () => panel.lastChild.getBoundingClientRect().toJSON();
        const before = box(), bg = getComputedStyle(panel, '::after');
        const head = panel.firstChild.getBoundingClientRect(), bounds = panel.getBoundingClientRect();
        const top = bounds.top + parseFloat(bg.top) + parseFloat(bg.marginTop);
        const left = bounds.left + parseFloat(bg.left) + parseFloat(bg.marginLeft);
        const painted = { color: bg.backgroundColor, width: Math.round(parseFloat(bg.width)),
          gap: +(top - layer.firstChild.getBoundingClientRect().bottom).toFixed(1),
          insets: [head.top - top, head.left - left, -parseFloat(bg.marginRight)].map(n => +n.toFixed(1)),
          height: Math.round(parseFloat(bg.height)), mouse: bg.pointerEvents };
        ui.settings.settingsOverlay = false;
        ui.settingsOverlay();
        const after = box();
        results.push({ ...painted, off: getComputedStyle(panel, '::after').content,
          stable: ['left', 'width', 'height'].every(key => before[key] === after[key]) });
        ui.settings.settingsOverlay = true;
        ui.settingsOverlay();
        outer.remove();
      }
      return results;
    });
    for (const card of report) assert.deepEqual(card, {
      color: 'rgb(16, 20, 25)', width: 870, height: 395, gap: 7.5, insets: [8.4, 8.4, 8.4], mouse: 'none', off: 'none', stable: true,
    });
  });

  test('the clan background contains the Members scrollbar and aligns virtual rows to their header', async () => {
    await page.evaluate(panelScene);
    const report = await page.evaluate(async () => {
      const battle = screenLayer(appRoot, '');
      battle.className = 'BattleComponentStyle-canvasContainer';
      const list = screenLayer(battle, '<div class="ProBattlesComponentStyle-battlesContainer"></div>');
      ui.hud.battleScreen(true);
      ui.hud.battleScreen(false, true);
      list.remove();
      const layer = screenLayer(battle, '<div class="BreadcrumbsComponentStyle-headerContainer"></div>' +
        '<section class="FriendListComponentStyle-containerMembers" style="font-size:14px;display:flex;flex-direction:column;align-items:center">' +
        '<header style="width:71.25em;height:50px"></header>' +
        '<table class="TableComponentStyle-table" style="display:flex;flex-direction:column;width:72.375em;margin-left:1.125em">' +
        '<thead><tr style="display:flex;width:71.25em"><th>Name</th></tr></thead>' +
        '<tbody class="TableComponentStyle-tBody" style="display:block;width:72.375em;height:350px;overflow:auto"></tbody></table></section>');
      const body = layer.querySelector('tbody');
      const rows = document.createElement('div');
      for (let i = 0; i < 32; i++) {
        const row = document.createElement('tr');
        row.style.cssText = 'display:flex;width:71.25em;height:35px';
        rows.append(row);
      }
      body.append(rows);
      await frame();
      body.scrollTop = 170;
      const right = sel => layer.querySelector(sel).getBoundingClientRect().right;
      return { inside: right('tbody') === right('header'), aligned: right('tbody tr') === right('thead tr'),
        fits: body.scrollWidth === body.clientWidth, scroll: body.scrollTop };
    });
    assert.deepEqual(report, { inside: true, aligned: true, fits: true, scroll: 170 });
  });

  test('a clan request covers the gap before Info and shows the same inert list immediately on Back', async () => {
    await page.evaluate(panelScene);
    const report = await page.evaluate(async () => {
      const battle = screenLayer(appRoot, '');
      battle.className = 'BattleComponentStyle-canvasContainer';
      const header = '<div class="BreadcrumbsComponentStyle-headerContainer">Header</div>';
      const list = screenLayer(battle, header + '<div class="ProBattlesComponentStyle-battlesContainer" style="height:80px;overflow:auto"><div style="height:800px">Battle</div></div>');
      list.lastChild.scrollTop = 264;
      const current = { name: 'Lobby.Battles.List' };
      window.loaded = true;
      window.actions = [];
      window.__tkNav = { inBattle: () => true, loaded: () => window.loaded, request: () => actions.push('request'),
        list: history => history === false ? 'list' : 'push' };
      const store = ui.hud._store = { bas_1: { screen: { current, toString: () => 'Screen(current=...)' } }, cas(action) {
        actions.push(action);
        current.name = 'Lobby.Battles.List';
        ui.hud.battleScreen(false);
        ui.hud.battleScreen(true);
        layer.replaceWith(list);
      } };
      ui.hud.battleScreen(true);
      ui.hud.battleClanOpening();
      const copy = document.querySelector('#tk-battlelistcopy');
      const visible = () => !!copy?.getClientRects().length && getComputedStyle(copy).visibility === 'visible';
      const covered = !visible() && !canBlur(list);
      window.loaded = false;
      list.remove();
      ui.hud.battleScreen(false);
      ui.hud.battleScreen(true);
      await frame();
      const gap = visible() && copy.inert && copy.shadowRoot.querySelector('.ProBattlesComponentStyle-battlesContainer').scrollTop === 264;
      current.name = 'Lobby.Clans.Info';
      ui.hud.battleScreen(false, true);
      await frame();
      const beforeHeader = visible();
      const layer = screenLayer(battle, header + '<div>Info</div>');
      await frame();
      const info = visible() && canBlur(layer) && copy.nextElementSibling === layer;
      ui.hud.backFromBattleClan(store);
      ui.hud.backFromBattleClan(store);
      await frame();
      const returning = visible() && copy.inert && getComputedStyle(layer).visibility === 'hidden';
      window.loaded = true;
      return { covered, gap, beforeHeader, info, returning };
    });
    assert.deepEqual(report, { covered: true, gap: true, beforeHeader: true, info: true, returning: true });
    await page.waitForFunction(() => actions.length === 2);
    assert.deepEqual(await page.evaluate(() => [actions, ui.hud._blOn, !!document.querySelector('#tk-battlelistcopy')]),
      [['request', 'list'], true, false]);
  });

  for (const close of ['Back', 'Escape', 'Back without blur', 'Back from Info', 'outside click']) test('in-battle clan returns to the list with ' + close, async () => {
    await page.evaluate(panelScene);
    const overlay = close !== 'Back without blur';
    const report = await page.evaluate(async ({ overlay, close }) => {
      ui.settings.settingsOverlay = overlay;
      ui.settingsOverlay();
      const battle = screenLayer(appRoot, '');
      battle.className = 'BattleComponentStyle-canvasContainer';
      const list = screenLayer(battle, '<div class="ProBattlesComponentStyle-battlesContainer">Selected battle</div>');
      const current = { name: 'Lobby.Battles.List' };
      window.actions = [];
      // The clan reply has replaced the list. Native Back would resume play.
      window.__tkNav = { inBattle: () => true, loaded: () => true, back: () => 'play', toBattle: () => 'play',
        list: history => history === false ? 'replace with list' : 'push list' };
      ui.hud._store = { bas_1: { screen: { current, toString: () => 'Screen(current=...)' } }, cas(action) {
        actions.push(action);
        if (action === 'replace with list') {
          current.name = 'Lobby.Battles.List';
          ui.hud.battleScreen(true);
          layer.replaceWith(list);
        } else if (action === 'play') {
          current.name = 'Battle';
          ui.hud.battleScreen(false);
          list.remove();
        }
      } };
      ui.hud.battleScreen(true);
      current.name = 'Lobby.Clans.Info';
      ui.hud.battleScreen(false, true);
      list.remove();
      const header = '<div class="BreadcrumbsComponentStyle-headerContainer"><button class="BreadcrumbsComponentStyle-backButton">Back</button></div>';
      let layer = screenLayer(battle, header + '<div class="ClanInfoComponentStyle-horizontalWrapperClan">Clan</div>');
      await frame();
      const copy = document.querySelector('#tk-battlelistcopy');
      const info = canBlur(layer);
      if (close !== 'Back from Info') {
        current.name = 'Lobby.Clans.Members';
        ui.hud.battleScreen(false, true);
        layer.remove();
        await frame();
        layer = screenLayer(battle, header + '<div class="FriendListComponentStyle-containerMembers" style="display:flex;flex-direction:column;align-items:center">' +
          '<div class="ClanCommonStyle-information" style="width:700px">Members</div><div style="width:700px;height:400px"></div></div>');
      }
      layer.querySelector('button').onclick = () => {
        if (!window.__tkHud.backFromBattleClan(ui.hud._store)) actions.push('Home');
      };
      await frame();
      const kept = copy?.shadowRoot.textContent === 'Selected battle' && copy.inert && copy.nextElementSibling === layer &&
        !!copy.getClientRects().length && copy === document.querySelector('#tk-battlelistcopy');
      return { info, kept, members: canBlur(layer), bar: ui.hud._blOn };
    }, { overlay, close });
    assert.deepEqual(report, { info: overlay, kept: overlay, members: overlay, bar: false });
    if (close === 'Escape') await page.keyboard.press('Escape');
    else if (close === 'outside click') {
      await page.mouse.click(640, 250);
      await page.mouse.click(285, 250);
      assert.deepEqual(await page.evaluate(() => actions), []);
      await page.mouse.click(150, 250);
    }
    else await page.locator('.BreadcrumbsComponentStyle-backButton').click();
    assert.deepEqual(await page.evaluate(() => [actions, ui.hud._blOn, !!document.querySelector('#tk-battlelistcopy'),
      window.__tkHud.backFromBattleClan(ui.hud._store)]), [['replace with list'], true, false, false]);
    await page.keyboard.press('Escape');
    assert.deepEqual(await page.evaluate(() => [actions, ui.hud._blOn]), [['replace with list', 'play'], false]);
  });

  test('clan Back restores the selected battle even when panel blur is off', async () => {
    await page.evaluate(panelScene);
    const report = await page.evaluate(async () => {
      ui.settings.settingsOverlay = false;
      const current = { name:'Lobby.Battles.List' };
      const actions = [];
      let selected = 7;
      window.__tkNav = { inBattle:() => true, loaded:() => true, allBattles:() => [{ battle:7 }],
        selected:(_, id) => id === selected, hasBattle:(_, id) => id === 7, select:id => id, list:() => 'list' };
      const store = ui.hud._store = { bas_1:{ screen:{ current, toString:() => 'Screen(current=...)' } }, cas(action) {
        actions.push(action);
        if (action === 'list') {
          current.name = 'Lobby.Battles.List';
          ui.hud.battleScreen(true);
        } else selected = action;
      } };
      ui.hud.battleScreen(true);
      ui.hud.battleClanOpening();
      current.name = 'Lobby.Clans.Info';
      selected = null;
      ui.hud.battleScreen(false, true);
      ui.hud.backFromBattleClan(store);
      await frame();
      return { actions, copy:!!document.getElementById('tk-battlelistcopy') };
    });
    assert.deepEqual(report, { actions:['list', 7], copy:false });
  });

  test('Friends keeps the battle card through the blurred snapshot and Esc back to the list', async () => {
    await page.evaluate(panelScene);
    await page.evaluate(async () => {
      const battle = screenLayer(appRoot, '');
      battle.className = 'BattleComponentStyle-canvasContainer';
      const list = screenLayer(battle, '<div class="ProBattlesComponentStyle-battlesContainer"></div>');
      const current = { name: 'Lobby.Battles.List' };
      let selected = 7;
      window.actions = [];
      window.__tkNav = { inBattle: () => true, loaded: () => true, allBattles: () => [{ battle: 5 }, { battle: 7 }],
        selected: (_, id) => id === selected, hasBattle: (_, id) => id === 7, select: id => id, back: () => 'back' };
      ui.hud._store = { bas_1: { screen: { current, toString: () => 'Screen(current=...)' } }, cas(action) {
        actions.push(action);
        if (action === 'back') {
          current.name = 'Lobby.Battles.List';
          layer.replaceWith(list);
          ui.hud._blOn = true;
        } else selected = action;
      } };
      ui.hud._blOn = true;
      ui.battleListCopy();
      list.remove();
      selected = null;
      current.name = 'Lobby.Friends.List';
      ui.hud._blOn = false;
      const layer = screenLayer(battle, window.friends);
      await frame();
    });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.actions.length === 2, null, { timeout: 2500 });
    assert.deepEqual(await page.evaluate(() => window.actions), ['back', 7]);
  });

  test('battle Settings blurs the battle once, keeps the clock behind the panel and restores it on close', async () => {
    await page.evaluate(panelScene);
    const report = await page.evaluate(async () => {
      const outer = screenLayer(appRoot, '<div class="BattleComponentStyle-canvasContainer"></div>');
      const battle = outer.firstChild;
      const clock = document.createElement('div');
      clock.id = 'tk-battletimer';
      document.body.append(clock);
      let front = 0, show = 0;
      window.__tkBattleFront = () => front++;
      window.__tkBattleShow = () => show++;
      const layer = screenLayer(battle, '<div class="SettingsComponentStyle-blockContentOptions"></div>');
      await frame();
      ui.settingsOverlay();
      const blurred = !canBlur(outer) && canBlur(layer) && !document.querySelector('#tk-menucopy');
      const behind = clock.parentElement === battle && clock.nextElementSibling === layer;
      layer.remove();
      await frame();
      return { front, show, blurred, behind, restored: clock.parentElement === document.body };
    });
    assert.deepEqual(report, { front: 1, show: 1, blurred: true, behind: true, restored: true });
  });
  test('settings blur without a hangar canvas, ignore sibling controls and stop scanning on a manual tab change', async () => {
    await page.evaluate(panelScene);
    const report = await page.evaluate(async () => {
      const layer = screenLayer(appRoot, '<div class="SettingsComponentStyle-blockContentOptions"><ul>' +
        ['Game', 'Graphics', 'Sound'].map(name => '<li class="SettingsMenuComponentStyle-menuItemOptions"><span>' + name + '</span></li>').join('') +
        '</ul><div class="SettingsComponentStyle-scrollingMenu"></div></div><button>Other</button>');
      const block = layer.firstChild;
      const tabs = [...block.querySelectorAll('li')];
      const select = i => tabs.forEach((tab, j) => tab.classList.toggle('SettingsMenuComponentStyle-activeItemOptions', i === j));
      select(0);
      tabs.forEach((tab, i) => { tab.onclick = () => select(i); });
      let back = 0;
      window.__tkNav = { back: () => 'back' };
      ui.hud._store = { bas_1: {}, cas: () => back++ };
      ui.settingsOverlay();
      const scanning = ui.setCrawl(block);
      tabs[2].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      tabs[2].click();
      layer.lastChild.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      await scanning;
      await frame();
      const chosen = tabs[2].className.includes('activeItemOptions') && !block.hasAttribute('data-tk-crawl');
      return { chosen, back, blur: canBlur(layer) };
    });
    assert.deepEqual(report, { chosen: true, back: 0, blur: true });
  });
  test('endurance across list, Friends, invites, battle Settings and Continue', async t => {
    const long = process.execArgv.includes('--test-name-pattern=endurance');
    const cycles = long ? 100 : 10;
    const cdp = await page.context().newCDPSession(page);
    const sample = async () => {
      await page.waitForTimeout(350);
      // Flush real compositor frames as well. Accelerated callbacks alone do
      // not release detached nodes still referenced by Blink's last paint.
      await page.evaluate(() => new Promise(resolve => nativeFrame(() => nativeFrame(() => resolve()))));
      await cdp.send('HeapProfiler.collectGarbage');
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
      await cdp.send('HeapProfiler.collectGarbage');
      const { usedSize } = await cdp.send('Runtime.getHeapUsage');
      const { nodes, jsEventListeners, documents } = await cdp.send('Memory.getDOMCounters');
      return { bytes: usedSize, nodes, listeners: jsEventListeners, documents };
    };
    try {
      await page.evaluate(panelScene);
      await page.evaluate(source => {
        // A hidden Chromium window can limit native animation frames to 1 Hz.
        // Advance visual callbacks on a short timer for this accelerated loop.
        window.nativeFrame = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = fn => setTimeout(() => fn(performance.now()), 8);
        window.cancelAnimationFrame = clearTimeout;
        ui.watchList();
        window.drawResults = new Function('return (' + source + ')')();
        window.exercise = async i => {
          const delays = [];
          const tick = async () => {
            const start = performance.now();
            await frame();
            delays.push(performance.now() - start);
          };
          const list = screenLayer(appRoot, '<div class="ProBattlesComponentStyle-battlesContainer" style="overflow:auto;height:160px">' +
            '<div style="height:32px">Battle</div>'.repeat(40) + '</div>');
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
          list.firstChild.scrollTop = 90 + i;
          ui.menuCopyTake('menu', list.firstChild);
          list.remove();
          const friendsPanel = screenLayer(appRoot, friends);
          await tick();
          if (!canBlur(friendsPanel) || !document.querySelector('#tk-menucopy')) throw Error('missing Friends backdrop');
          friendsPanel.remove();
          await tick();
          const overlay = screenLayer(appRoot, invite);
          await tick();
          overlay.remove();
          await tick();
          const outer = screenLayer(appRoot, '<div class="BattleComponentStyle-canvasContainer"></div>');
          const panel = screenLayer(outer.firstChild, '<div class="SettingsComponentStyle-blockContentOptions"></div>');
          ui.settingsOverlay();
          await tick();
          if (!canBlur(panel)) throw Error('missing battle blur');
          outer.remove();
          await tick();
          drawResults({ count: 4 + i % 5 });
          if (document.querySelectorAll('[data-tk-endbar]').length !== 1) throw Error('missing or duplicate result');
          document.querySelector('.BattleResultNavigationComponentStyle-buttonWithTimer').textContent = 'Continue 1';
          draw();
          document.querySelector('main').remove();
          draw();
          ui.hud._match = null;
          window.snapshot = null;
          await tick();
          const left = document.querySelector('#tk-menucopy,#tk-battlelistcopy,[data-tk-panelov],[data-tk-endbar],[data-tk-endshot],[data-tk-endkeep],[data-tk-mystats],[data-tk-endsolid]');
          if (left) throw Error('left behind after cycle ' + i + ': ' + left.outerHTML.slice(0, 100));
          return delays;
        };
      }, results.toString());
      const run = i => page.evaluate(i => exercise(i), i);
      for (let i = 0; i < 5; i++) await run(i);
      const baseline = await sample(), times = [];
      for (let i = 0; i < cycles; i++) times.push(...await run(i));
      const end = await sample();
      times.sort((a, b) => a - b);
      const p95 = times[Math.floor(times.length * 0.95)];
      t.diagnostic(cycles + ' cycles, post-GC ' + JSON.stringify(baseline) + ' -> ' + JSON.stringify(end) +
        ', p95 timer delay ' + p95.toFixed(1) + ' ms');
      assert.ok(end.nodes <= baseline.nodes + 150, 'DOM nodes accumulating');
      assert.ok(end.listeners <= baseline.listeners + 30, 'listeners accumulating');
      assert.ok(end.documents <= baseline.documents + 1, 'documents accumulating');
      assert.ok(end.bytes <= baseline.bytes + 3 * 1024 * 1024, 'heap growing');
      assert.ok(p95 < 250, 'event loop stalls');
    } finally { await cdp.detach(); }
  });
  test('battle list uses full map names, fast wheel and arrows follow pending selections and blur releases keys', async () => {
    const report = await page.evaluate(async () => {
      const table = document.createElement('section');
      table.className = 'ProBattlesComponentStyle-battlesContainer';
      table.style.cssText = 'height:104px;width:460px;overflow:auto';
      const body = document.createElement('div');
      table.append(body);
      document.body.append(table);
      const clicks = [];
      for (const name of ['Golf', 'Echo', 'Delta', 'Bravo', 'Alpha', 'Foxtrot', 'Charlie']) {
        const row = document.createElement('div');
        row.style.cssText = 'height:32px;flex-shrink:0';
        row.innerHTML = '<div class="ProBattlesComponentStyle-cellPlayers ProBattlesComponentStyle-fontCellRegular">1</div>' +
          '<div data-tk-col="map"><span class="tk-colt">Long map…</span></div>';
        row.querySelector('span')._full = 'Long map ' + name;
        row.id = name;
        row.onclick = () => clicks.push(name);
        body.append(row);
      }
      ui.clientSortRows(table);
      const order = ui.blItems().items.map(r => r.id).join(',');
      const ring = '0 0 0 2px rgb(118,255,51)';
      document.getElementById('Alpha').style.boxShadow = ring;
      table.dispatchEvent(new WheelEvent('wheel', { deltaY: 300, ctrlKey: true, bubbles: true, cancelable: true }));
      for (let i = 0; i < 2; i++) document.body.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'ArrowDown', code: 'ArrowDown', bubbles: true, cancelable: true, repeat: i > 0,
      }));
      document.getElementById('Alpha').style.boxShadow = '';
      document.getElementById('Foxtrot').style.boxShadow = ring;
      await new Promise(resolve => requestAnimationFrame(resolve));
      const held = ui.blKeysDown.has('ArrowDown');
      window.dispatchEvent(new Event('blur'));
      return { order, clicks, scrolled: table.scrollTop > 0, held, released: !ui.blKeysDown.size };
    });
    assert.deepEqual(report, { order: 'Alpha,Bravo,Charlie,Delta,Echo,Foxtrot,Golf', clicks: ['Delta', 'Echo', 'Foxtrot'],
      scrolled: true, held: true, released: true });
  });

  test('battle links ignore stale requests and malformed IDs, and defer private links to the game once', async () => {
    await page.evaluate(() => {
      window.setInterval = realInterval;
      window.links = [];
      ui.hud._store = { bas_1: {} };
      window.loaded = false;
      window.__tkNav = { loaded: () => loaded, request() {}, allBattles: () => [] };
      window.__tkLink = (_, id) => { links.push(id); return true; };
      const box = document.createElement('div');
      box.innerHTML = '<input>';
      document.body.append(box);
      const enter = value => { box.firstChild.value = value; ui.openBattleLink(value, box); };
      enter('0000abcd');
      box.firstChild.dispatchEvent(new Event('input'));
      enter('0000beef');
      loaded = true;
      enter('#/battle=ffee1234');
      enter('#/battle=0123456789abcdef0');
      enter('#/battle=ffffoops');
      loaded = false;
      enter('0000deaf');
      box.remove();
      loaded = true;
    });
    await page.waitForTimeout(340);
    assert.deepEqual(await page.evaluate(() => [links, !!ui.hud._cancelLink]), [['00000000ffee1234'], false]);
  });

  test('shadow inputs, IME confirmation, held Enter and lost focus leave shortcuts alone', async () => {
    await page.evaluate(lobby);
    const report = await page.evaluate(() => {
      const host = document.createElement('div');
      document.body.append(host);
      const input = document.createElement('input');
      input.setAttribute('data-tk-input', '');
      host.attachShadow({ mode: 'open' }).append(input);
      input.focus();
      let friends = 0, submits = 0;
      window.__tkFriends = () => friends++;
      input._onEnter = () => submits++;
      const key = (code, opts) => input.dispatchEvent(new KeyboardEvent('keydown', {
        key: code, code, composed: true, bubbles: true, cancelable: true, ...opts,
      }));
      key('KeyF'); key('Digit1');
      key('Enter', { isComposing: true });
      key('Enter'); key('Enter', { repeat: true });
      ui.wheelSt.down = true;
      window.dispatchEvent(new Event('blur'));
      return { submits, friends, clicks, clear: !ui.fieldDowns.size && !ui.wheelSt.down };
    });
    assert.deepEqual(report, { submits: 1, friends: 0, clicks: [], clear: true });
  });
  test('garage presets preview on selection and equip by button, double-click or Space', async () => {
    await page.evaluate(() => {
      const rows = ['WEAPON', 'ARMOR', 'PAINT', 'PAINT'].map((category, i) => ({
        category, name:'Part ' + i, base:i, id:i, item:i, mounted:i !== 3, mountable:true, owned:true, skins:[], shots:[],
      }));
      Object.assign(rows[0], { mod:6, level:19 });
      window.mounts = [];
      window.preview = [];
      window.augmentsLoaded = false;
      window.changePaint = () => { rows[2].mounted = false; rows[3].mounted = true; };
      ui.hud._accMe = { key:'garage-fixture' };
      ui.hud._store = {
        bas_1:{ screen:{ current:{ name:'Garage' }, toString:() => 'Screen(current=Garage)' } },
        cas:([kind, item]) => {
          if (kind === 'preview') return preview.push(item);
          mounts.push([kind, item]);
          rows[2].mounted = item === 2;
          rows[3].mounted = item === 3;
        },
      };
      window.__tkNav = {
        loaded:() => true, garageStatus:() => ({ slots:4, loaded:true, augmentsLoaded:window.augmentsLoaded }), garageItems:() => rows,
        garageScores:() => window.garageGS,
        garagePreview:x => ['preview', x], garageEquip:(...args) => args,
      };
      document.body.insertAdjacentHTML('beforeend', '<div class="BreadcrumbsComponentStyle-headerContainer">' +
        '<div class="BreadcrumbsComponentStyle-rootTitle" style="position:fixed;left:45%;width:10%;height:64px"></div>' +
        '<div class="BreadcrumbsComponentStyle-rightButtonsContainer" style="position:fixed;right:0;width:20%;height:64px"></div></div>' +
        '<button class="BreadcrumbsComponentStyle-backButton">Back</button>' +
        '<div class="GarageCommonStyle-garageContainer"><div class="MountedItemsStyle-containerBlockGarage">' +
        '<div class="GarageComponentStyle-tankPreview" style="position:fixed;left:35%;width:30%;top:20%;height:45%"></div>' +
        '<div style="width:220px;height:120px" class="MountedItemsStyle-commonBlockForTurretsHulls"></div>'.repeat(2) + '</div></div>');
      ui.garagePresetTick();
    });
    const gp = page.locator('[data-tk-gp]');
    const dialog = page.locator('[data-tk-gsave-dialog]');
    const presets = page.locator('[data-tk-loadouts]');
    assert.equal(await page.locator('[data-tk-gsave]').count(), 0);
    assert.equal(await page.evaluate(() => ui.numKeyTargets().find(t => t.n === 7)?.host.matches('[data-tk-loadouts] > span')), true);
    await presets.hover();
    assert.equal(await presets.locator('span').first().evaluate(el => getComputedStyle(el).color), 'rgb(118, 255, 51)');
    await presets.click();
    const search = gp.locator('.gp-search input');
    assert.equal(await search.isVisible(), false);
    assert.equal(await gp.locator('[data-tk-gsave]').isDisabled(), true);
    assert.equal(await gp.locator('.gp-note').textContent(), 'Loading augments…');
    await page.evaluate(() => { window.augmentsLoaded = true; ui.garagePresetTick(); });
    assert.equal(await gp.locator('[data-tk-gsave]').isEnabled(), true);
    await gp.locator('[data-tk-gsave]').click({ timeout:3000 });
    await dialog.locator('input').fill('Test <build>');
    await dialog.getByRole('button', { name:'Save preset' }).click();
    assert.equal(await dialog.count(), 0);
    assert.equal(await gp.locator('.gp-name').textContent(), 'Test <build>');
    const gs = gp.locator('.gp-gs strong');
    assert.equal(await gs.textContent(), 'GS —');
    await page.evaluate(() => {
      window.garageGS = { total:9001, WEAPON:5501, ARMOR:3500, DRONE:0, BAZOOKA:0, modules:0 };
      ui.garagePresetTick();
    });
    assert.equal(await gs.textContent(), 'GS 9\u2009001');
    assert.equal(await gs.evaluate(node => getComputedStyle(node).color), 'rgb(255, 0, 0)');
    await gp.locator('[data-tk-gsave]').click();
    await dialog.locator('input').fill('  TEST    <build> ');
    assert.equal(await dialog.getByRole('button', { name:'Save preset' }).isDisabled(), true);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    assert.equal(await gp.count(), 0);
    await page.keyboard.press('7');
    assert.equal(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2).className), 'GarageComponentStyle-tankPreview');
    assert.equal(await page.locator('[data-tk-gbar] [data-tk-loadout-tab].-activeMenu').count(), 1);
    assert.equal(await gp.locator('footer > [data-tk-gsave]').count(), 1);
    assert.equal(await page.locator('[data-tk-gbar] [data-tk-gsave]').count(), 0);
    const fits = await page.evaluate(() => {
      const bounds = selector => document.querySelector(selector).getBoundingClientRect();
      const save = bounds('[data-tk-gsave]'), card = bounds('.gp-track .gp-card');
      const left = bounds('[data-tk-gp] aside'), right = bounds('.gp-right');
      return save.width > 0 && card.right < save.left && save.bottom <= bounds('[data-tk-gbar]').top
        && Math.abs((card.left + save.right) / 2 - innerWidth / 2) < 6
        && left.top === right.top && left.bottom === right.bottom;
    });
    assert.equal(fits, true);
    assert.equal(await gp.locator('.gp-arrow:visible').count(), 0);
    assert.equal(await gp.locator('.gp-card .gp-gear').count(), 2);
    const centered = await gp.locator('.gp-gear > div').evaluateAll(groups => groups.map((group, i) => {
      const first = group.firstElementChild.getBoundingClientRect(), last = group.lastElementChild.getBoundingClientRect();
      const model = group.closest('.gp-card').querySelector('.gp-model').children[i % 2].getBoundingClientRect();
      return Math.abs(first.left + last.right - model.left - model.right) < 2;
    }));
    assert.deepEqual(centered, [true, true, true, true]);
    assert.equal(await gp.locator('.gp-skin').count(), 0);
    assert.deepEqual(await gp.locator('.gp-grade').allTextContents(), ['MK7-19']);
    const details = gp.locator('.gp-details');
    assert.deepEqual(await details.locator('.gp-detail').allTextContents(), ['No augment', 'Default shot color', 'No augment']);
    assert.equal(await details.first().getByRole('group', { name:'Shot color' }).count(), 1);
    assert.equal(await details.first().evaluate(row => {
      const [a, b] = [...row.children].map(c => c.getBoundingClientRect());
      const singleLine = [...row.querySelectorAll('span')].every(el => el.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)));
      return singleLine && a.right < b.left && a.top === b.top && row.scrollWidth <= row.clientWidth;
    }), true);
    assert.equal(await gp.locator('[data-part=BAZOOKA].gp-empty strong').textContent(), 'None');
    assert.equal(await gp.locator('.gp-protection small span').textContent(), '0 / 4');
    assert.equal(await gp.locator('.gp-slot.gp-empty').count(), 4);
    await page.locator('[data-tk-gsave]').click();
    await dialog.locator('input').fill('Second');
    await page.keyboard.press('Enter');
    assert.equal(await gp.locator('.gp-name').textContent(), 'Second');
    await gp.getByText('Rename', { exact:true }).click();
    await gp.locator('.gp-confirm input').fill('TEST <BUILD>');
    assert.equal(await gp.locator('.gp-primary').isDisabled(), true);
    await gp.locator('.gp-confirm input').fill('second');
    await gp.locator('.gp-primary').click();
    assert.equal(await gp.locator('.gp-name').textContent(), 'second');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await gp.locator('.gp-name').textContent(), 'Test <build>');
    await page.keyboard.press('ArrowRight');
    assert.equal(await gp.locator('.gp-name').textContent(), 'second');
    await gp.getByText('Delete', { exact:true }).click();
    await gp.getByText('Delete', { exact:true }).click();
    await page.keyboard.press('Escape');
    assert.equal(await gp.count(), 0);
    await page.evaluate(() => changePaint());
    await page.locator('[data-tk-loadouts]').click();
    assert.equal(await gp.locator('.gp-name').textContent(), 'Test <build>');
    assert.equal(await gs.textContent(), 'GS 9\u2009001');
    assert.deepEqual(await page.evaluate(() => preview.slice(-3)), [0, 1, 2]);
    await gp.locator('[data-tk-gsave]').click();
    assert.match(await dialog.locator('.gp-current').textContent(), /Part 3/); // equipped paint, even while previewing Part 2
    await dialog.locator('input').fill('Current');
    await page.keyboard.press('Space');
    assert.equal(await dialog.locator('input').inputValue(), 'Current ');
    await dialog.getByRole('button', { name:'Save preset' }).click();
    assert.deepEqual(await page.evaluate(() => preview.slice(-3)), [0, 1, 3]);
    assert.deepEqual(await page.evaluate(() => mounts), []);

    const cards = gp.locator('.gp-track .gp-card');
    assert.deepEqual(await gs.allTextContents(), ['GS 9\u2009001', 'GS 9\u2009001']);
    await page.evaluate(() => {
      Object.assign(window.garageGS, { total:9999, WEAPON:6499 });
      ui.garagePresetTick();
    });
    assert.equal(await gs.first().evaluate(node => getComputedStyle(node).backgroundClip), 'text');
    assert.equal(await cards.locator('.gp-card-title').evaluateAll(titles => titles.every(title =>
      title.scrollWidth <= title.clientWidth && title.querySelector('b').scrollWidth <= title.querySelector('b').clientWidth)), true);
    await page.keyboard.press('Control+f');
    assert.equal(await search.evaluate(el => el === document.activeElement), true);
    await page.keyboard.type('CuRrEnt part 3');
    assert.equal(await cards.count(), 1);
    assert.equal(await cards.locator('em').textContent(), '02');
    assert.equal(await search.evaluate(el => el === document.activeElement), true);
    await search.fill('missing');
    assert.equal(await cards.count(), 0);
    assert.equal(await gp.locator('.gp-no-results').isVisible(), true);
    assert.equal(await gp.locator('.gp-state button').count(), 0);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    assert.deepEqual(await page.evaluate(() => mounts), []);
    await gp.getByRole('button', { name:'Clear search' }).click();
    assert.equal(await cards.count(), 2);
    await search.fill('part');
    await page.keyboard.press('ArrowDown');
    assert.equal(await gp.locator('.gp-name').textContent(), 'Current');
    await page.keyboard.press('Escape');
    assert.equal(await search.inputValue(), '');
    assert.equal(await gp.isVisible(), true);
    assert.deepEqual(await page.evaluate(() => mounts), []);
    await cards.first().dblclick({ delay:60 });
    assert.deepEqual(await page.evaluate(() => mounts), [['mount', 2]]);
    await page.keyboard.press('Space'); // already equipped
    await search.fill('current');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowLeft');
    await cards.last().click();
    assert.equal(await gp.locator('.gp-name').textContent(), 'Current');
    assert.equal(await gp.locator('.gp-state button').getAttribute('aria-keyshortcuts'), 'Space');
    await page.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { code:'Space', repeat:true, bubbles:true })));
    assert.deepEqual(await page.evaluate(() => mounts), [['mount', 2]]);
    await page.keyboard.press('Space');
    assert.deepEqual(await page.evaluate(() => mounts), [['mount', 2], ['mount', 3]]);
    assert.equal(await search.inputValue(), 'current');
    await gp.getByRole('button', { name:'Clear search' }).click();
    await page.keyboard.press('ArrowRight');
    assert.deepEqual(await page.evaluate(() => preview.slice(-3)), [0, 1, 2]);
    await page.keyboard.press('Space');
    assert.deepEqual(await page.evaluate(() => mounts), [['mount', 2], ['mount', 3], ['mount', 2]]);
    await page.keyboard.press('ArrowLeft');
    await gp.locator('.gp-primary').click();
    assert.equal(await gp.locator('.gp-primary').textContent(), 'Equipped');
    await gp.getByText('Delete', { exact:true }).click();
    await gp.getByText('Delete', { exact:true }).click();
    await gp.locator('.gp-primary').click();
    assert.deepEqual(await page.evaluate(() => mounts.map(([, item]) => item)), [2, 3, 2, 3, 2]);
    assert.equal(await gp.locator('.gp-primary').textContent(), 'Equipped');
    await gp.getByText('Delete', { exact:true }).click();
    await gp.getByText('Delete', { exact:true }).click();
    assert.equal(await gp.locator('.gp-card').count(), 1);
    assert.equal(await gp.locator('.gp-name').textContent(), 'Current setup');
    assert.equal(await gp.locator('.gp-plus').isVisible(), true);
    assert.equal(await gp.locator('.gp-arrow:visible').count(), 0);
    await page.locator('.BreadcrumbsComponentStyle-backButton').click();
    assert.equal(await gp.count(), 0);
    assert.equal(await presets.isVisible(), true);
    assert.equal(await page.locator('[data-tk-gsave]').count(), 0);

    // On the first visit there are no item tabs yet. The store changes screens
    // before the menu and carousel mount, sometimes on separate frames.
    await presets.click();
    const bar = page.locator('[data-tk-gbar]');
    await page.evaluate(() => {
      window.openedCards = [];
      document.querySelectorAll('.MountedItemsStyle-commonBlockForTurretsHulls').forEach((card, i) => {
        card.onclick = () => {
          window.openedCards.push(i);
          ui.hud._store.bas_1.screen.current.name = 'Garage.ItemInfo';
        };
      });
    });
    await bar.locator('.MenuComponentStyle-mainMenuItem').nth(1).click();
    assert.deepEqual(await page.evaluate(() => window.openedCards), [1]);
    assert.equal(await gp.isVisible(), true);
    assert.equal(await presets.isVisible(), false);
    assert.equal(await bar.isVisible(), true);
    await page.evaluate(() => {
      document.querySelector('.GarageCommonStyle-garageContainer').innerHTML =
        '<div class="GarageMenuComponentStyle-garageMenuContainer"><div class="MenuComponentStyle-blockButtonsQECommunity" style="height:48px">' +
        '<div class="MenuComponentStyle-mainMenuItem">Turrets</div><div class="MenuComponentStyle-mainMenuItem -activeMenu">Hulls</div></div></div>';
      ui.garagePresetTick();
    });
    assert.equal(await gp.isVisible(), true);
    assert.equal(await bar.locator('.-activeMenu').textContent(), 'Presets');
    await page.evaluate(() => {
      document.querySelector('.GarageCommonStyle-garageContainer').insertAdjacentHTML('beforeend',
        '<div class="ListItemsComponentStyle-itemsListContainer" style="position:fixed;bottom:0;height:100px"></div>');
      ui.garagePresetTick();
    });
    assert.equal(await gp.count(), 0);
    assert.equal(await bar.locator('.-activeMenu').textContent(), 'Hulls');
    assert.equal(await bar.locator('[data-tk-loadout-tab] + [data-tk-gsave]').count(), 1);
    const list = await page.locator('.ListItemsComponentStyle-itemsListContainer').boundingBox();
    assert.ok(list.y + list.height <= (await bar.boundingBox()).y);
    await page.evaluate(() => {
      document.querySelector('[data-tk-gbar]').remove();
      document.querySelector('.GarageCommonStyle-garageContainer').innerHTML =
        '<div class="MenuComponentStyle-blockButtonsQECommunity" style="position:fixed;left:650px;top:80px">' +
        '<span class="-buttonQE">Q</span> Augments <span class="-buttonQE">E</span></div>';
      ui.garagePresetTick();
    });
    const save = await page.locator('[data-tk-gsave]').boundingBox();
    const end = await page.locator('.-buttonQE').last().boundingBox();
    assert.ok(save.x > end.x + end.width && save.x + save.width < 1280);
    assert.ok(Math.abs(save.y + save.height / 2 - end.y - end.height / 2) < 1);
  });

  test('garage search and augment results stay in bounds through resize, scaling and fullscreen layout changes', async () => {
    const cdp = await page.context().newCDPSession(page);
    try {
      await page.evaluate(() => {
        ui.hud._store = { bas_1: {} };
        window.__tkNav = { loaded: () => true, garageItems: () => Array.from({ length: 16 }, (_, n) =>
          ({ name: 'Blaster ' + n, category: 'WEAPON', owned: true })) };
        document.body.insertAdjacentHTML('beforeend', '<div class="GarageMenuComponentStyle-garageMenuContainer">' +
          '<div class="MenuComponentStyle-mainMenuItem -activeMenu">Turrets</div></div>' +
          '<div class="ListItemsComponentStyle-itemsListContainer" style="position:fixed;left:8px;top:80vh;width:90vw;height:18vh"></div>');
        ui.watchList();
        ui.garageSearch();
        const input = document.querySelector('[data-tk-gsearch] input');
        input.focus();
        input.value = 'Blaster';
        input.dispatchEvent(new Event('input'));
        window.bounds = (sel, pane) => {
          const box = document.querySelector(sel).getBoundingClientRect();
          const menu = document.querySelector(pane).getBoundingClientRect();
          const fits = r => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.height > 12;
          return fits(box) && fits(menu) && (menu.bottom <= box.top || menu.top >= box.bottom);
        };
      });
      for (const [width, height, scale] of [[800, 600, 1.5], [2560, 1080, 1], [1072, 641, 1.25], [960, 540, 2]]) {
        await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
        const state = await page.evaluate(async () => {
          document.dispatchEvent(new Event('fullscreenchange'));
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
          return [innerWidth, innerHeight, devicePixelRatio, bounds('[data-tk-gsearch]', '[data-tk-gsuggest]')];
        });
        assert.deepEqual(state, [width, height, scale, true]);
      }
      const result = await page.evaluate(() => {
        document.querySelector('.ListItemsComponentStyle-itemsListContainer').remove();
        ui.garageSearch();
        document.body.insertAdjacentHTML('beforeend', '<div class="GarageCommonStyle-garageContainer">' +
          '<div class="MenuComponentStyle-blockButtonsQECommunity"><span class="-buttonQE">Q</span><span class="-activeMenu">Augments</span></div>' +
          '<div class="SkinsAndAlterationsStyle-SkinsVerticalComponent">' +
          '<div><span class="SkinCellStyle-nameDevices">Fast reload</span></div>'.repeat(12) + '</div></div>');
        ui.altSearch();
        const input = document.querySelector('[data-tk-asearch] input');
        input.focus();
        input.value = 'reload';
        input.dispatchEvent(new Event('input'));
        const fit = bounds('[data-tk-asearch]', '[data-tk-asuggest]');
        document.querySelector('.GarageCommonStyle-garageContainer').remove();
        ui.altSearch();
        return [fit, !document.querySelector('[data-tk-asuggest],[data-tk-asearch],[data-tk-gsearch],[data-tk-gsuggest]')];
      });
      assert.deepEqual(result, [true, true]);
    } finally { await cdp.send('Emulation.clearDeviceMetricsOverride'); await cdp.detach(); }
  });

  test('garage ignores replaced and covered cards, double taps and stale Paints navigation', async () => {
    const counts = await page.evaluate(async () => {
      window.setInterval = realInterval;
      const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()));
      const card = document.createElement('button');
      card.textContent = 'Wasp';
      let taps = 0, augments = 0, paints = 0;
      card.onpointerup = () => taps++;
      card.onclick = () => augments++;
      document.body.append(card);
      ui.tapCard(card);
      card.textContent = 'Viking';
      await frame();
      ui.tapCard(card);
      await frame();
      ui.tapCard(card);
      await frame();
      const cover = document.createElement('div');
      cover.style.cssText = 'position:fixed;inset:0;z-index:99';
      document.body.append(cover);
      ui.pressCard(card);
      await frame();
      cover.remove();
      ui.pressCard(card);
      card.textContent = 'Other augment';
      await frame();
      ui.pressCard(card);
      await frame();
      document.body.insertAdjacentHTML('beforeend', '<div class="MountedItemsStyle-commonBlockForTurretsHulls"></div>');
      ui.openPaints();
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' }));
      document.body.insertAdjacentHTML('beforeend', '<div class="GarageMenuComponentStyle-garageMenuContainer">' +
        '<button class="MenuComponentStyle-mainMenuItem"></button>'.repeat(7) + '</div>');
      document.querySelector('.GarageMenuComponentStyle-garageMenuContainer').onclick = () => paints++;
      await new Promise(resolve => setTimeout(resolve, 110));
      return [taps, augments, paints];
    });
    assert.deepEqual(counts, [2, 1, 0]);
  });
  test('live count text refreshes friend badges without a full refresh or an observer loop', async () => {
    const report = await page.evaluate(async () => {
      const table = document.createElement('section');
      table.className = 'ProBattlesComponentStyle-battlesContainer';
      table.innerHTML = '<div><div style="width:300px;text-align:center" class="ProBattlesComponentStyle-cellPlayers ProBattlesComponentStyle-fontCellRegular"><span>3</span><span> VS </span><span>4</span></div></div>';
      document.body.append(table);
      const cell = table.firstChild.firstChild;
      cell.__reactFiber$test = { memoizedProps: { battleId: 23 } };
      ui.settings.listColumns = false;
      ui.settings.listFriends = true;
      ui.hud._store = { bas_1: {} };
      let count = 1, reads = 0;
      window.__tkNav = { loaded: () => true, friendTeams: () => {
        reads++;
        return [{ battle: 23, a: count, b: 0, none: 0 }];
      } };
      const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      ui.watchList();
      const badge = () => cell.querySelector('[data-tk-ft]')?.lastChild.textContent;
      cell.firstChild.firstChild.data = '4';
      await settle();
      const first = badge(), before = reads;
      count = 2;
      cell.firstChild.firstChild.data = '5';
      await settle();
      const second = badge(), after = reads;
      await settle();
      const idle = reads === after;
      cell.querySelectorAll(':scope > span:not([data-tk-ft])').forEach(el => el.remove());
      await settle();
      return { first, second, refreshed: after === before + 1, idle, cleared: !badge() };
    });
    assert.deepEqual(report, { first: '1', second: '2', refreshed: true, idle: true, cleared: true });
  });
  test('Spotify ignores late polls after reopening, closing while dragging removes the old listeners', async () => {
    const report = await page.evaluate(async () => {
      const replies = [];
      ui.ipcRenderer.invoke = () => new Promise(resolve => replies.push(resolve));
      const answer = async (index, title) => {
        replies[index]({ loggedIn: true, active: true, title, artists: 'Band', duration: 10000, progress: 10 });
        await new Promise(resolve => setTimeout(resolve, 0));
      };
      ui.openSpotify();
      ui.sp.el.querySelector('.tks-head').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7 }));
      ui.closeSpotify();
      ui.openSpotify();
      await answer(1, 'Current');
      await answer(0, 'Old');
      const current = ui.sp.el.querySelector('.tks-title').textContent;
      const before = ui.sp.el.style.left;
      window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 7, clientX: 120, clientY: 90 }));
      const stayed = ui.sp.el.style.left === before;
      ui.spPoll();
      ui.spPoll();
      await answer(3, 'Newest');
      await answer(2, 'Older');
      const newest = ui.sp.el.querySelector('.tks-title').textContent;
      ui.closeSpotify();
      return { current, stayed, newest };
    });
    assert.deepEqual(report, { current: 'Current', stayed: true, newest: 'Newest' });
  });

  test('Spotify Client ID accepts Enter and discards a pending check when the field changes', async () => {
    const calls = await page.evaluate(async () => {
      const seen = [];
      let finish;
      ui.ipcRenderer.invoke = async (_, { action }) => {
        if (action === 'state') return { loggedIn: false };
        seen.push(action);
        if (action === 'check') return new Promise(resolve => { finish = resolve; });
        return { cancelled: true };
      };
      const tick = () => new Promise(resolve => setTimeout(resolve, 0));
      ui.openSpotify();
      await tick();
      const input = ui.sp.el.querySelector('.tks-id');
      input.focus();
      const type = value => { input.value = value.repeat(32); input.dispatchEvent(new Event('input')); };
      type('a');
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
      type('b');
      finish?.({ ok: true });
      await tick();
      ui.sp.el.querySelector('.tks-login').click();
      finish?.({ ok: true });
      await tick();
      ui.closeSpotify();
      return seen;
    });
    assert.deepEqual(calls, ['check', 'check', 'login']);
  });
  function presetScene() {
    ui.hud._testCreates = [];
    ui.hud._store = { bas_1: {} };
    window.__tkNav = { loaded: () => true };
    window.__tkCreateApi = () => ({
      maps: () => [{ map: '1', theme: 'SUMMER', name: 'Sandbox' }],
      limits: () => ({ minPlayers: 1, maxPlayers: 8, maxTime: 30, maxScore: 100 }),
      options: () => [], teams: () => true, image: () => null,
      create() { throw Error('unexpected game action'); },
    });
    const base = { map: '1', mapName: 'Sandbox', theme: 'SUMMER', mode: 'CTF', format: 'NO_FORMAT',
      timeLimit: '15', scoreLimit: '∞', maxPlayers: '4', options: ['Private'] };
    ui.settings.battlePresets = [{ ...base, label: 'First' }, { ...base, label: 'Second' }];
    window.panelNow = () => [...document.querySelectorAll('[data-tk-presets]')].at(-1);
    window.presetKey = key => document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, code: key }));
  }

  test('battle presets keep Enter in the editor and ignore a second click during close', async () => {
    await page.evaluate(presetScene);
    const result = await page.evaluate(() => {
      ui.openPresets();
      panelNow().querySelectorAll('[data-edit]')[1].click();
      presetKey('Enter');
      const editing = ui.hud._presetOpen && !ui.hud._testCreates.length;
      ui.closePresets();
      ui.openPresets();
      const panel = panelNow();
      presetKey('ArrowDown');
      const selected = panel.querySelector('.tkp-sel .tkp-name')?.textContent;
      const card = panel.querySelectorAll('.tkp-card')[1];
      card.click();
      card.click();
      return { editing, selected, sent: ui.hud._testCreates.map(p => p.label) };
    });
    assert.deepEqual(result, { editing: true, selected: 'Second', sent: ['Second'] });
  });

  test('battle presets validate direct creation against current limits and playable maps', async () => {
    await page.evaluate(presetScene);
    const result = await page.evaluate(() => {
      const [a, b] = ui.settings.battlePresets;
      a.timeLimit = '∞';
      b.map = 'unavailable';
      for (let i = 0; i < 2; i++) {
        ui.openPresets();
        panelNow().querySelectorAll('.tkp-card')[i].click();
        if (!panelNow().querySelector('.tkp-msg').textContent) return 'missing explanation ' + i;
        ui.closePresets();
      }
      a.timeLimit = '999';
      a.maxPlayers = '99';
      ui.openPresets();
      panelNow().querySelector('.tkp-card').click();
      return ui.hud._testCreates.map(p => [p.label, p.timeLimit, p.maxPlayers, p.options]);
    });
    assert.deepEqual(result, [['First', '30', '8', ['Private']]]);
  });

  test('battle creation stops bulk changes on navigation and honours the latest All on or off', async () => {
    const report = await page.evaluate(async () => {
      const view = () => {
        const panel = document.createElement('div');
        panel.className = 'BattleOptionsComponentStyle-rightBlock';
        panel.innerHTML = '<div class="BattleOptionsComponentStyle-commonBlockCheckBoxCreateBattle">' +
          '<div class="BattleOptionsSectionComponentStyle-checkBoxSettingsCreateBattle"><input type="checkbox"></div>'.repeat(4) + '</div>';
        document.body.append(panel);
        return panel;
      };
      const settle = () => new Promise(resolve => setTimeout(resolve, 220));
      const first = view();
      ui.optionsAll(true);
      first.remove();
      const next = view();
      await settle();
      const stayed = next.querySelectorAll(':checked').length;
      ui.optionsAll(true);
      ui.optionsAll(false);
      await settle();
      const off = next.querySelectorAll(':checked').length;
      ui.optionsAll(true);
      await settle();
      return { stayed, off, on: [...next.querySelectorAll('input')].map(e => e.checked) };
    });
    assert.deepEqual(report, { stayed: 0, off: 0, on: [false, true, true, true] });
  });
  test('battle creation replaces a saved setup in place and keeps preset names unique', async () => {
    await page.evaluate(presetScene);
    const result = await page.evaluate(() => {
      const panel = document.createElement('div'), anchor = document.createElement('button');
      panel.className = 'BattleOptionsComponentStyle-rightBlock';
      panel.__reactFiber$test = { stateNode: { state: { selectedOptions: [], maxPlayers: '8', timeLimit: '15',
        activeFormat: {}, activeMode: {}, activeMap: {} } } };
      panel.append(anchor);
      document.body.append(panel);
      window.__tkCreateApi = () => ({ snap: () => ({ ...ui.settings.battlePresets[0], maxPlayers: '8' }) });
      const enter = name => {
        ui.presetSave(anchor);
        const input = document.querySelector('[data-tk-presetname] input');
        input.value = name;
        input._onEnter();
      };
      enter('first');
      const refused = !!document.querySelector('[data-tk-presetname]') && ui.settings.battlePresets.length === 2;
      enter('First');
      return { refused, cards: ui.settings.battlePresets.map(p => [p.label, p.maxPlayers]) };
    });
    assert.deepEqual(result, { refused: true, cards: [['First', '8'], ['Second', '4']] });
  });

  test('battle presets keep a long picker in the window and release its keys immediately', async () => {
    await page.setViewportSize({ width: 800, height: 540 });
    await page.evaluate(presetScene);
    const report = await page.evaluate(() => {
      ui.openPresets();
      ui.closePresets();
      const button = document.createElement('button');
      button.style.cssText = 'position:fixed;left:245px;top:302px;height:32px;width:220px';
      document.body.append(button);
      let picks = 0;
      const options = Array.from({ length: 30 }, (_, i) => ({ html: 'Map ' + i, pick: () => picks++ }));
      ui.presetPickList(button, options, 'tkp-mlist', true);
      const list = document.querySelector('.tkp-rlist'), rect = list.getBoundingClientRect();
      const fits = rect.top >= 8 && rect.bottom <= innerHeight - 8 && rect.height > 100;
      window.dispatchEvent(new Event('resize'));
      const closed = !list.isConnected && !button.classList.contains('tkp-open');
      ui.presetPickList(button, options);
      window.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      return { fits, closed, picks };
    });
    assert.deepEqual(report, { fits: true, closed: true, picks: 0 });
  });
  async function listStrip(battle = false) {
    await page.evaluate(battle => {
      ui.hud._store = { bas_1: {} };
      ui.hud._blOn = battle;
      ui.hud._numLook = { bg: 'black', color: 'white', radius: '2px', font: 'Arial', weight: '600', h: 14, fs: 11 };
      window.__tkNav = { loaded: () => true, inBattle: () => battle, matchSnap() {} };
      window.__tkGarage = { show: () => true, go() {}, icon: () => '/iconLobbyMenuGarage.svg' };
      document.body.insertAdjacentHTML('beforeend', '<main style="position:fixed;inset:0">' +
        '<div class="ProBattlesComponentStyle-battlesContainer" style="position:absolute;inset:0"></div>' +
        '<div style="position:absolute;bottom:0;width:90px;height:60px"><span>C</span></div>' +
        '<footer class="FooterComponentStyle-footer"><ul style="display:flex">' +
        ['news', 'chat', 'friend', 'clan'].map(k => '<li class="FooterComponentStyle-' + k + 'Button" ' +
          'style="display:flex;width:56px;height:48px;align-items:center;justify-content:center">' +
          '<i style="width:28px;height:28px;mask-image:linear-gradient(white,white)"></i></li>').join('') +
        '</ul></footer></main>');
      window.footer = document.querySelector('footer');
      window.clicks = [];
      footer.addEventListener('click', e => clicks.push(e.target.className));
      window.strip = () => document.querySelector('[data-tk-lfstrip]');
      window.toggleStrip = () => strip().querySelector('[data-tk-lftab]').click();
      window.stripItems = () => [...strip().querySelectorAll('li:not([data-tk-lfhide])')].map(li =>
        li.dataset.tkLfown || li.className.split('-')[1]);
      ui.footerTick();
    }, battle);
    await page.waitForSelector('[data-tk-lfstrip][data-ok]');
  }

  test('only Home behind a replay limits the hangar, never a battle or a lower player limit', async () => {
    const rates = await page.evaluate(() => {
      const { hud } = ui;
      const current = { name: 'Lobby.Home' };
      hud._store = { bas_1: { screen: { current, toString: () => 'Screen(current=' + current.name + ')' } } };
      let battle = false;
      window.__tkNav = { loaded() {}, inBattle: () => battle };
      const results = [hud.lobbyFps(144)];
      hud._replayFront = true;
      results.push(hud.lobbyFps(144), hud.lobbyFps(20));
      battle = true;
      results.push(hud.lobbyFps(144));
      battle = false;
      current.name = 'Garage.ItemInfo';
      results.push(hud.lobbyFps(144));
      current.name = 'Lobby.Home';
      hud._replayFront = false;
      return [...results, hud.lobbyFps(144)];
    });
    assert.deepEqual(rates, [144, 30, 20, 144, 144, 144]);
  });

  test('battle presets follow the create cell and detect moving covers without walking the page every frame', async () => {
    await listStrip();
    await page.evaluate(() => {
      window.__tkCreateApi = {};
      ui.watchList();
      window.gameLayer = document.createElement('div');
      gameLayer.style.cssText = 'position:fixed;inset:0;transform:translateX(110%);z-index:2000';
      document.body.append(gameLayer);
    });
    const btn = page.locator('[data-tk-presetbtn]');
    await btn.waitFor({ timeout: 5000 });
    const before = await btn.boundingBox();
    const hits = await page.evaluate(async () => {
      let full = 0;
      const original = document.elementsFromPoint;
      document.elementsFromPoint = function (...args) { full++; return original.apply(this, args); };
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
      document.elementsFromPoint = original;
      document.querySelector('main > div:nth-child(2)').style.bottom = '20px';
      return full;
    });
    assert.equal(hits, 0);
    await page.waitForFunction(y => document.querySelector('[data-tk-presetbtn]')?.getBoundingClientRect().top === y, before.y - 20);
    await page.evaluate(() => { gameLayer.className = 'ChatComponentStyle-closeArea'; gameLayer.style.transform = 'none'; });
    await page.waitForFunction(() => document.querySelector('[data-tk-presetbtn]')?.style.pointerEvents === 'none');
    await page.evaluate(() => { gameLayer.className = 'opaque'; });
    await btn.waitFor({ state: 'detached', timeout: 5000 });
  });

  test('list strip blocks fading buttons and keeps current shortcut labels', async () => {
    await listStrip();
    const report = await page.evaluate(() => {
      toggleStrip();
      const items = stripItems();
      const friend = () => strip().querySelector('.FooterComponentStyle-friendButton');
      ui.settings.friendsKey = { code: 'KeyJ' };
      ui.settings.garageKey = null;
      ui.footerTick();
      const keys = [...strip().querySelectorAll('[data-tk-fkey]')].map(x => x.textContent);
      // Finish opening synchronously, then hit-test the first instant of closing.
      strip().getBoundingClientRect();
      strip().getAnimations().forEach(a => a.finish());
      const rect = friend().getBoundingClientRect();
      friend().click();
      toggleStrip();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      hit.click();
      friend().click();
      return { items, keys, blocked: hit === strip(), clicks };
    });
    assert.deepEqual(report.items, ['history', 'garage', 'friendButton', 'clanButton']);
    assert.equal(report.blocked, true);
    assert.deepEqual(report.clicks, ['FooterComponentStyle-friendButton']);
    assert.deepEqual(report.keys, ['M', 'J']);
  });

  test('list strip follows the current game footer and disappears when it goes away', async () => {
    await listStrip();
    const report = await page.evaluate(() => {
      toggleStrip();
      const replacement = footer.cloneNode(true);
      replacement.addEventListener('click', () => clicks.push('new'));
      footer.replaceWith(replacement);
      ui.footerTick();
      if (!strip().hasAttribute('data-open')) toggleStrip();
      strip().querySelector('.FooterComponentStyle-friendButton').click();
      replacement.remove();
      ui.footerTick();
      return { clicks, gone: !strip() };
    });
    assert.deepEqual(report, { clicks: ['new'], gone: true });
  });

  test('list strip in battle waits for Friends and resets when returning to play', async () => {
    await listStrip(true);
    const report = await page.evaluate(() => {
      toggleStrip();
      const items = stripItems();
      const friend = footer.querySelector('.FooterComponentStyle-friendButton');
      strip().querySelector('.FooterComponentStyle-friendButton').click();
      strip().querySelector('.FooterComponentStyle-clanButton').click();
      friend.remove();
      ui.footerTick();
      const waiting = !strip() || strip().hasAttribute('data-off');
      footer.querySelector('ul').insertBefore(friend, footer.querySelector('li:last-child'));
      ui.footerTick();
      const restored = stripItems();
      ui.hud._blOn = false;
      ui.footerTick();
      const off = strip().hasAttribute('data-off');
      ui.hud._blOn = true;
      ui.footerTick();
      return { items, waiting, restored, off, folded: !strip().hasAttribute('data-open'), clicks };
    });
    assert.deepEqual(report, { items: ['friendButton'], waiting: true, restored: ['friendButton'], off: true, folded: true,
      clicks: ['FooterComponentStyle-friendButton'] });
  });

  test('list strip keeps notification updates and releases the footer on exit', async () => {
    await listStrip();
    const report = await page.evaluate(() => {
      toggleStrip();
      const friend = footer.querySelector('.FooterComponentStyle-friendButton');
      const dot = friend.appendChild(document.createElement('img'));
      ui.footerTick();
      const updated = strip().hasAttribute('data-open') && !!strip().querySelector('img');
      dot.remove();
      ui.footerTick();
      const cleared = !strip().querySelector('img');
      document.querySelector('.ProBattlesComponentStyle-battlesContainer').remove();
      ui.footerTick();
      return { updated, cleared, gone: !strip(), visible: getComputedStyle(footer).visibility };
    });
    assert.deepEqual(report, { updated: true, cleared: true, gone: true, visible: 'visible' });
  });
  async function chatScene(count = 8) {
    await page.evaluate(count => {
      ui.settings.copyButtons = true;
      ui.settings.chatLogCard = true;
      ui.applyCss();
      ui.chatLogCard();
      ui.chatLookCss();
      document.body.insertAdjacentHTML('beforeend', '<div class="BattleComponentStyle-canvasContainer"></div>' +
        '<div class="BattleHudComponentStyle-hudContainer"><div class="BattleChatComponentStyle-rootDesktop">' +
        '<div class="BattleChatComponentStyle-inputContainerAllies" style="display:flex;width:420px"><span>Send to team:</span><input></div></div></div>' +
        '<div class="ChatComponentStyle-chatWindow" style="position:fixed;right:0;width:440px;font-size:16px">' +
        '<div><div class="ChatComponentStyle-messagesContainer" style="max-height:210px"></div></div></div>');
      window.clip = document.querySelector('.ChatComponentStyle-messagesContainer');
      clip.innerHTML = Array.from({ length: count }, (_, i) =>
        '<div class="ChatComponentStyle-messageRow"><span class="ChatComponentStyle-chatUserLabelsContainer">Player:</span>' +
        '<span class="ChatComponentStyle-message">line ' + i + '</span></div>').join('');
      window.copied = [];
      ui.ipcRenderer.send = (name, value) => { if (name === 'tk:copy') copied.push(value); };
      window.chatUI = () => document.querySelector('#tk-hud-ui').shadowRoot;
      window.hoverCopy = (x, y) => {
        window.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y }));
        return !window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC', key: 'c', ctrlKey: true, cancelable: true }));
      };
      ui.copyPlace();
    }, count);
  }

  test('only the battle log uses the chat card, including a reused lobby chat window', async () => {
    await chatScene(2);
    const report = await page.evaluate(async () => {
      const card = clip.closest('.ChatComponentStyle-chatWindow');
      const visible = () => getComputedStyle(card).display === 'flex';
      const log = visible();
      const field = document.createElement('input');
      card.append(field);
      await Promise.resolve();
      const input = visible();
      field.remove();
      await Promise.resolve();
      const again = visible();
      document.querySelector('.BattleComponentStyle-canvasContainer').remove();
      await Promise.resolve();
      return [log, input, again, visible()];
    });
    assert.deepEqual(report, [true, false, true, false]);
  });

  test('leaving Friends removes the History rules that restyle unrelated lobby rows', async () => {
    const report = await page.evaluate(async () => {
      const host = document.createElement('div');
      host.innerHTML = '<div class="MenuComponentStyle-battleTitleCommunity"><div class="MenuComponentStyle-mainMenuItem"></div><div></div></div>' +
        '<div class="FriendListComponentStyle-containerFriends"></div>';
      document.body.append(host);
      await Promise.resolve();
      const mounted = !!document.querySelector('#tk-invhistory-css') && !!host.querySelector('[data-tk-invtab]');
      host.remove();
      await Promise.resolve();
      return [mounted, !!document.querySelector('#tk-invhistory-css')];
    });
    assert.deepEqual(report, [true, false]);
  });

  test('battle chat log copies only visible messages and respects selected text in other fields', async () => {
    await chatScene();
    const report = await page.evaluate(() => {
      clip.scrollTop = clip.scrollHeight;
      ui.copyPlace();
      const last = clip.lastElementChild, r = last.getBoundingClientRect();
      const x = r.left + 20, y = r.top + 10;
      const hidden = hoverCopy(x, clip.getBoundingClientRect().top - 14);
      const visible = hoverCopy(x, y);
      const range = document.createRange();
      range.selectNodeContents(last.lastElementChild);
      range.setEnd(last.lastElementChild.firstChild, 4);
      getSelection().addRange(range);
      hoverCopy(x, y);
      getSelection().removeAllRanges();
      const field = document.createElement('input');
      field.value = 'draft';
      chatUI().append(field);
      field.focus();
      field.select();
      const intercepted = hoverCopy(x, y);
      return { hidden, visible, intercepted, copied };
    });
    assert.deepEqual(report, { hidden: false, visible: true, intercepted: false, copied: ['line 7', 'line'] });
  });

  test('battle chat log keeps copy controls inside the scroll area and drops detached messages', async () => {
    await chatScene();
    const report = await page.evaluate(() => {
      const row = clip.children[1];
      clip.scrollTop = row.offsetTop + row.offsetHeight - 9;
      ui.copyPlace();
      const buttons = [...chatUI().querySelectorAll('.copy')].filter(b => b.offsetHeight);
      const bounds = clip.getBoundingClientRect();
      const inside = buttons.every(b => {
        const r = b.getBoundingClientRect(), q = b._row.getBoundingClientRect();
        return r.top >= Math.max(bounds.top, q.top) - 1 && r.bottom <= Math.min(bounds.bottom, q.bottom) + 1;
      });
      const b = buttons.find(x => x._row === clip.children[2]);
      b.dispatchEvent(new MouseEvent('click', { shiftKey: true }));
      b._row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
      const menu = chatUI().querySelector('.copymenu div');
      clip.closest('.ChatComponentStyle-chatWindow').remove();
      menu.click();
      b.click();
      ui.copyPlace();
      return { inside, copied, retained: buttons.some(b => !!b._row) };
    });
    assert.deepEqual(report, { inside: true, copied: ['Player: line 2'], retained: false });
  });

  test('battle chat applies a font already downloading from preview only if still selected', async () => {
    await chatScene();
    const report = await page.evaluate(async () => {
      let resolve, redraws = 0;
      ui.ipcRenderer.invoke = () => new Promise(r => { resolve = () => r([{ data: 'local("Arial")' }]); });
      ui.hud.requestRebuild = () => redraws++;
      const load = ui.webFontLoad('Inter');
      ui.settings.chatFont = 'Inter';
      ui.settings.chatLookLog = true;
      ui.chatLookCss();
      resolve();
      const ok = await load;
      const input = getComputedStyle(document.querySelector('input')).fontFamily;
      const log = getComputedStyle(clip.firstElementChild).fontFamily;
      const late = ui.webFontLoad('Roboto');
      ui.settings.chatFont = 'Roboto';
      ui.chatLookCss();
      ui.settings.chatFont = 'Arial';
      ui.chatLookCss();
      resolve();
      await late;
      return { ok, input, log, redraws, current: ui.hud.chatFont() };
    });
    assert.equal(report.ok, true);
    assert.equal(report.redraws, 1);
    assert.match(report.input, /tk Inter/);
    assert.match(report.log, /tk Inter/);
    assert.match(report.current, /Arial/);
  });

  test('battle bookmark shortcut fires once per press, respects typing and recording mode, and fades at bottom right', async () => {
    const report = await page.evaluate(async () => {
      const { hud, REC, settings, ipcRenderer } = ui;
      const calls = [];
      const key = '2aaaaabafef60001-1700000000000';
      ipcRenderer.send = ch => { if (ch === 'tk:replay-data') calls.push('started'); };
      ipcRenderer.invoke = async (ch, k, ms) => {
        if (ch !== 'tk:replay-bookmark' || k !== key) return null;
        calls.push(Math.floor(ms / 1000));
        return 40 + calls.length;
      };
      const press = (opts = {}) => !window.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, key: 'b', code: 'KeyB', altKey: true, ...opts,
      }));
      const skipped = [press()];
      settings.replayMode = 'manual';
      hud._match = { key };
      const c = REC.cur = { key, out: ui.recWriter(), pend: [], first: true, at: 1000, start: 3100, t0: performance.now() - 224200 };
      const input = document.body.appendChild(document.createElement('input'));
      input.focus();
      skipped.push(press());
      input.remove();
      skipped.push(press({ isComposing: true }), press({ ctrlKey: true }), press({ altKey: false }));
      settings.replayMode = 'never';
      skipped.push(press());
      settings.replayMode = 'always';
      c.failedKey = key;
      skipped.push(press());
      c.failedKey = null;
      hud._match.result = 'win';
      skipped.push(press());
      hud._match.result = null;
      const caught = press();
      for (let i = 0; i < 10; i++) press({ repeat: true });
      await new Promise(resolve => setTimeout(resolve, 0));
      const root = document.querySelector('#tk-hud-ui').shadowRoot;
      const first = root.querySelector('.tk-bookmark').textContent;
      settings.bookmarkKey = { code: 'KeyJ', ctrl: true };
      settings.replayMode = 'manual';
      skipped.push(press());
      c.out.firstCamera = 4200;
      c.t0 = performance.now() - 9200;
      press({ code: 'KeyJ', key: 'j', ctrlKey: true, altKey: false });
      await new Promise(resolve => setTimeout(resolve, 0));
      const notes = root.querySelectorAll('.tk-bookmark'), style = getComputedStyle(notes[0]);
      return { skipped: skipped.some(Boolean), caught, calls, first, n: notes.length, last: notes[0].textContent,
        duration: style.animationDuration, position: [style.position, style.bottom, style.right, style.pointerEvents] };
    });
    assert.deepEqual(report, { skipped: false, caught: true, calls: ['started', 222, 5], n: 1,
      first: 'Bookmark 42 set at 03:42', last: 'Bookmark 43 set at 00:05', duration: '1.8s', position: ['fixed', '32px', '24px', 'none'] });
    await page.locator('.tk-bookmark').waitFor({ state: 'detached', timeout: 5000 });
  });

  test('Manual reminder totals only the pending bookmarks and refreshes the same notice without a zero badge', async () => {
    const states = await page.evaluate(async () => {
      document.body.innerHTML = '<div id="fullscreen">F11</div>';
      ui.hud._accCell = document.querySelector('#fullscreen');
      const pending = [{ key: 'first', map: 'Sandbox', bookmarks: 1 }];
      ui.ipcRenderer.invoke = async ch => ch === 'tk:replay-pending' ? structuredClone(pending) : null;
      async function read() {
        await ui.recPendAsk();
        const el = document.querySelector('[data-tk-keepnote]');
        const badge = el.querySelector('[data-tk-bookmarks]');
        return [el.querySelector('.t').textContent, badge?.textContent || '', badge?.getAttribute('aria-label') || ''];
      }
      const first = await read();
      pending.push({ key: 'second', map: 'Island', bookmarks: 2 });
      const both = await read();
      for (const p of pending) p.bookmarks = 0;
      return [first, both, await read()];
    });
    assert.deepEqual(states, [['Keep the replay?', '×1', '1 bookmark'], ['Keep 2 replays?', '×3', '3 bookmarks'], ['Keep 2 replays?', '', '']]);
  });

  test('lobby F8 allows recording and Manual offers to keep a battle left before results', async () => {
    const report = await page.evaluate(async () => {
      document.body.innerHTML = '<div id="fullscreen">F11</div>';
      ui.hud._accCell = document.querySelector('#fullscreen');
      const kept = [];
      ui.ipcRenderer.invoke = async (key, ...args) => {
        if (key === 'tk:patch-report') return [{ id: 'replayRec', ok: true }];
        if (key === 'tk:replay-pending') return [{ key: 'left', map: 'Sandbox', mode: 'CTF', duration: 30000 }];
        if (key === 'tk:replay-keep') kept.push(args);
        return null;
      };
      ui.settings.replayMode = 'never';
      await ui.openMenu('battle');
      const root = document.querySelector('#tk-hud-ui').shadowRoot;
      const manual = root.querySelector('.miniseg[data-v="manual"]');
      manual.click();
      await ui.recPendAsk();
      const notice = document.querySelector('[data-tk-keepnote]');
      const question = notice.querySelector('.t').textContent;
      notice.querySelector('[data-a="keep"]').click();
      return { enabled: !manual.disabled, mode: ui.settings.replayMode, question, kept };
    });
    assert.deepEqual(report, { enabled: true, mode: 'manual', question: 'Keep the replay?', kept: [['left', 'keep']] });
  });

  test('F8 leaves a consistent star column and previews measured HUD positions', async () => {
    const report = await page.evaluate(async () => {
      document.body.innerHTML = '<div class="BattleHudComponentStyle-hudContainer"><div class="BattleHudFpsComponentStyle-container" style="position:fixed;left:1000px;top:50px;width:90px;height:40px">FPS</div></div>';
      ui.settings.custom = true;
      ui.ipcRenderer.invoke = async key => key === 'tk:patch-report' ? [] : null;
      await ui.openMenu('hud');
      const root = document.querySelector('#tk-hud-ui').shadowRoot;
      const stars = [...root.querySelectorAll('.qstar')].filter(s => s.offsetWidth);
      const positions = stars.map(s => s.getBoundingClientRect().right);
      const score = stars.find(s => s.getAttribute('aria-label') === 'Favorite Scoreboard');
      const height = score.parentElement.offsetHeight;
      return { height, n: stars.length, spread: Math.max(...positions) - Math.min(...positions) };
    });
    await page.evaluate(() => ui.openMenu('preview'));
    assert.ok(report.n > 5 && report.spread <= 1 && report.height < 50, JSON.stringify(report));
    await page.locator('#tk-hud-ui .part[data-id=fps]').hover();
    assert.match(await page.locator('#tk-hud-ui .hudreadout').textContent(), /X 1000.*Y 50/);
  });

  test('F8 chat fonts float within the viewport and leave the settings scroll position unchanged', async () => {
    await page.setViewportSize({ width: 490, height: 520 });
    await page.evaluate(async () => {
      document.body.innerHTML = '<div class="BattleHudComponentStyle-hudContainer"></div>';
      ui.ipcRenderer.invoke = async key => key === 'tk:patch-report' ? [{ id: 'chatLook', ok: true }] : null;
      ui.settings.menuUi.open.showChat = true;
      await ui.openMenu('hud');
    });
    const panel = page.locator('#tk-hud-ui .panel'), button = panel.locator('.fontbtn'), pop = panel.locator('.fontpop');
    const measure = () => panel.evaluate(el => {
      const body = el.querySelector('.body');
      return [el.offsetHeight, body.scrollHeight, body.scrollTop];
    });
    for (const edge of ['end', 'start']) {
      await button.evaluate((el, block) => el.scrollIntoView({ block }), edge);
      await button.hover({ timeout: 5000 });
      const before = await measure();
      await button.click();
      assert.ok(await pop.isVisible());
      const r = await pop.boundingBox(), anchor = await button.boundingBox();
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= 490 && r.y + r.height <= 520, JSON.stringify(r));
      assert.ok(r.y >= anchor.y + anchor.height || r.y + r.height <= anchor.y);
      assert.deepEqual(await measure(), before);
      if (edge === 'end') {
        await page.keyboard.press('ArrowUp');
        assert.ok(await pop.locator('.flist').evaluate(list => list.scrollTop > 0));
        assert.deepEqual(await measure(), before);
        await page.keyboard.press('Escape');
      } else {
        await page.keyboard.type('Rubik');
        await page.keyboard.press('Enter');
        assert.equal(await button.textContent(), 'Rubik');
      }
      assert.ok(!await pop.isVisible());
      assert.deepEqual(await measure(), before);
    }
    await button.click();
    await panel.locator('h1 .name').click();
    assert.ok(!await pop.isVisible());
    assert.ok(await panel.isVisible());
  });

  test('battle HUD editor restores the original preset after an interrupted edit', async () => {
    await page.evaluate(() => {
      document.body.innerHTML = '<div class="BattleHudComponentStyle-hudContainer"><div class="UserInfoContainerStyle-userTitleContainer" style="position:fixed;left:20px;top:15px;width:210px;height:50px">Player</div></div>';
      ui.settings.custom = true;
      ui.settings.toolbar = { x: 54, y: 112 };
    });
    const settings = () => page.evaluate(() => window.__tkTest.settings());
    const before = await settings();
    await assert.rejects(checkHudEditor(page, async () => {
      await page.evaluate(() => { ui.openEditor(); ui.layoutPick('playerInfo', false); });
      await page.keyboard.press('Shift+ArrowRight');
      const during = await settings();
      assert.notEqual(during.preset, before.preset);
      assert.equal(during.presets[during.preset].layout.playerInfo.dx, 10);
      assert.deepEqual(during.presets[before.preset], before.presets[before.preset]);
      throw new Error('simulated interruption');
    }), /simulated interruption/);
    const after = await settings();
    assert.equal(after.preset, before.preset);
    assert.deepEqual(after.presets, before.presets);
    assert.deepEqual(after.toolbar, before.toolbar);
    assert.equal(await page.locator('#tk-hud-ui .edit').count(), 0);
  });

  test('battle HUD editor moves player info, radar and scoreboard together and restores the preset', async () => {
    await page.evaluate(() => {
      // The hidden fixture can otherwise deliver just one editor frame per second.
      window.requestAnimationFrame = fn => setTimeout(() => fn(performance.now()), 16);
      window.cancelAnimationFrame = clearTimeout;
      document.body.innerHTML = '<div class="BattleComponentStyle-canvasContainer"><canvas width="1280" height="720" style="position:fixed;inset:0"></canvas></div>' +
        '<div class="BattleHudComponentStyle-hudContainer"><div class="UserInfoContainerStyle-userTitleContainer" style="position:fixed;left:20px;top:15px;width:210px;height:50px">Player</div>' +
        '<div class="BattleHudFpsComponentStyle-container" style="position:fixed;right:20px;top:10px;width:90px;height:40px">FPS</div></div>';
      ui.settings.custom = true;
      ui.settings.toolbar = { x: 120, y: 170 };
      ui.ipcRenderer.invoke = async key => key === 'tk:patch-report' ? [] : null;
      ui.settings.presets[ui.settings.preset].groups = [['playerInfo', 'fps']];
      ui.settings.presets[ui.settings.preset].layout.playerInfo = { dx: 36, dy: 45 };
      ui.applyCss();
      const { hud } = ui;
      // Feed a synthetic game rectangle through the production scaling hook.
      // The canvas is refreshed only when the editor asks the game to rebuild.
      const names = { layout: 'place', scale: 'scale', x: 'x0', y: 'y0', w: 'width', h: 'height',
        setX: 'left', setY: 'top', setW: 'wide', setH: 'high' };
      const score = hud.scalingHook({ scale: 1, place(screen, owner, out) {
        out.left(screen.width() / 2 - 100 * this.scale);
        out.top(12);
        out.wide(200 * this.scale);
        out.high(40 * this.scale);
      } }, 'score', names);
      hud.onScale(1);
      hud.onHudCreate(() => {
        hud.radar('normal', 'size', 150);
        const out = { left(v) { this.x = v; }, top(v) { this.y = v; }, wide(v) { this.w = v; }, high(v) { this.h = v; },
          x0() { return this.x; }, y0() { return this.y; }, width() { return this.w; }, height() { return this.h; } };
        score.place({ width: () => innerWidth, height: () => innerHeight }, null, out);
        hud.laidOut('score', out, ['x0', 'y0', 'width', 'height']);
      });
    });
    await checkHudEditor(page, async () => {
      await page.evaluate(() => ui.openMenu('hud'));
      // Playwright checks stability in its own world, where frames can still
      // take a second each. Allow another pair of frames after the menu slides in.
      await page.locator('#tk-hud-ui').getByText('Edit layout', { exact: true }).click({ timeout: 6000 });
    });
  });

  test('group drag moves both HUD elements and selection boxes by the same delta through release', async () => {
    const start = await page.evaluate(async () => {
      document.body.innerHTML = '<div class="BattleHudComponentStyle-hudContainer"><div class="BattleHudFpsComponentStyle-container" style="position:fixed;left:900px;top:200px;width:90px;height:40px">FPS</div><div class="UserInfoContainerStyle-userTitleContainer" style="position:fixed;left:200px;top:100px;width:210px;height:50px">Player</div></div>';
      ui.settings.custom = true;
      ui.applyCss(); ui.openEditor();
      await new Promise(requestAnimationFrame);
      ui.layoutPick('fps', false); ui.layoutPick('playerInfo', true);
      window.positions = async () => {
        await new Promise(requestAnimationFrame);
        return [ui.boxes.get('fps'), ui.boxes.get('playerInfo'), document.querySelector('.BattleHudFpsComponentStyle-container'), document.querySelector('.UserInfoContainerStyle-userTitleContainer')].map(e => {
          const r = e.getBoundingClientRect(); return [r.left, r.top];
        });
      };
      return positions();
    });
    const [x, y] = start[0];
    await page.mouse.move(x + 24, y + 20);
    await page.mouse.down();
    for (const [dx, dy] of [[40, 35], [-70, 95]]) {
      await page.mouse.move(x + 24 + dx, y + 20 + dy, { steps: 2 });
      const now = await page.evaluate(() => positions());
      assert.deepEqual(now, start.map(([a, b]) => [a + dx, b + dy]));
    }
    await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => positions()), start.map(([a, b]) => [a - 70, b + 95]));
    const bar = page.locator('#tk-hud-ui .toolbar');
    const button = name => bar.getByRole('button', { name, exact: true });
    const width = (await bar.boundingBox()).width;
    assert.ok(width < 760, 'Multi-selection bar width ' + width);
    await button('Group').click({ timeout: 5000 });
    assert.ok(await button('Ungroup').isVisible());
    await button('Ungroup').click();
    await button('Align').click();
    assert.equal((await bar.boundingBox()).width, width);
    assert.ok(await button('Space X').isDisabled());
    await page.keyboard.press('Escape');
    assert.ok(!await bar.locator('.arrange').isVisible());
    await button('Tips').click();
    assert.match(await bar.locator('.tips').textContent(), /Ctrl\+click/);
    await button('Align').click();
    assert.ok(!await bar.locator('.tips').isVisible());
    await button('Top').click();
    assert.ok(!await bar.locator('.arrange').isVisible());
    const aligned = await page.evaluate(() => positions());
    assert.equal(aligned[0][1], aligned[1][1]);
  });

  test('Match History keeps replay, scoreboard and delete actions independent', async () => {
    await page.evaluate(() => {
      const entries = ['win', 'loss', 'draw'].map((result, i) => ({
        key: result, result, map: 'Sandbox', mode: 'CTF', start: 10000, end: 20000,
        formatName: 'Railgun Master', custom: i === 0 ? 'A very long custom battle name' : '',
        players: [{ name: 'Me', me: true, score: 100, kills: 4, deaths: 2 }],
        teamMode: true, teams: { A: 7, B: 5 },
      }));
      ui.hud._accMe = { key: 'mine' };
      window.actions = [];
      ui.ipcRenderer.invoke = async (key, value) => {
        if (key === 'tk:history-get') return entries;
        if (key === 'tk:replay-keys') return ['win', 'draw'];
        if (key === 'tk:replay-favs') return ['win'];
        window.actions.push([key, value]);
        if (key === 'tk:replay-play') return new Promise(resolve => { window.finishReplay = resolve; });
      };
      ui.openHistory();
    });
    const rows = page.locator('.tkh-row'), first = rows.first(), play = first.getByRole('button', { name: 'Watch replay' });
    const chev = first.locator('.tkh-chev'), del = first.locator('.tkh-del');
    await play.waitFor();
    assert.equal(await rows.nth(1).locator('.tkh-play').count(), 0);
    assert.equal((await play.boundingBox()).x, (await rows.last().locator('.tkh-play').boundingBox()).x);
    // Narrow windows move the stats below the map and shorten Replay to an icon.
    const compact = await first.evaluate(row => {
      const panel = row.closest('.tkh-panel'), width = panel.style.width;
      panel.style.width = '510px';
      const box = cls => row.querySelector(cls).getBoundingClientRect();
      const fits = box('.tkh-play').right <= box('.tkh-score').left && box('.tkh-del').right <= row.getBoundingClientRect().right
        && box('.tkh-play').bottom <= box('.tkh-stats').top;
      panel.style.width = width;
      return fits;
    });
    assert.ok(compact);
    // Measure within the card, since expanding a short list recentres the whole panel.
    const title = first.locator('.tkh-map');
    const titleTop = await title.evaluate(el => el.offsetTop);
    await first.locator('.tkh-res').click();
    assert.equal(await chev.getAttribute('aria-expanded'), 'true');
    assert.equal(await title.evaluate(el => el.offsetTop), titleTop);
    const padding = await page.locator('.tkh-board').evaluate(el => {
      const style = getComputedStyle(el);
      return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft, style.gap];
    });
    assert.deepEqual(padding, ['8px', '8px', '8px', '10px', '8px']);
    await play.click();
    assert.equal(await play.isDisabled(), true);
    await page.evaluate(() => window.finishReplay('Recording unavailable'));
    assert.equal(await play.isEnabled(), true);
    assert.equal(await page.locator('.tkh-toast').textContent(), 'Recording unavailable');
    assert.equal(await chev.getAttribute('aria-expanded'), 'true');
    await del.click();
    assert.equal(await del.textContent(), 'Sure?');
    assert.match(await page.locator('.tkh-toast').textContent(), /favourite replay/);
    assert.equal(await page.locator('.tkh-board').count(), 1);
    await page.mouse.move(1, 1);
    await page.waitForSelector('.tkh-del.armed', { state: 'detached' });
    assert.deepEqual(await page.evaluate(() => window.actions), [['tk:replay-play', 'win']]);
    await rows.nth(1).locator('.tkh-chev').click();
    assert.equal(await chev.getAttribute('aria-expanded'), 'false');
    assert.equal(await title.evaluate(el => el.offsetTop), titleTop);
    assert.equal(await page.locator('.tkh-board').count(), 1);
    const old = await del.boundingBox();
    await del.click();
    await del.click();
    assert.equal(await rows.count(), 2);
    const next = await del.boundingBox();
    assert.ok(Math.abs(old.y - next.y) < 1 && old.x === next.x);
    await del.click({ modifiers: ['Shift'] });
    assert.equal(await rows.count(), 1);
    await page.getByRole('button', { name: 'Clear visible battles' }).click();
    assert.match(await page.locator('.tkh-confirm').textContent(), /delete its replay too/i);
    await page.locator('[data-act=cancel]').click();
    assert.equal(await rows.count(), 1);
    assert.deepEqual(await page.evaluate(() => window.actions), [
      ['tk:replay-play', 'win'], ['tk:history-delete', ['win']], ['tk:history-delete', ['loss']],
    ]);
  });

  test('Match History counts overlapping filters, saves both switches and protects hidden battles', async () => {
    await page.evaluate(() => {
      const entries = [['left', 21], [null, 0], ['loss', '0'], ['win', null], ['win', 12]].map(([result, score], i) => ({
        key: 'abc' + i, mm: i !== 4, start: 10000, end: 20000, map: 'Sandbox', mode: 'CTF', result,
        players: [{ name: 'Me', me: true, score }, { name: 'Other', score: 0 }],
      }));
      ui.hud._accMe = { key: 'mine' };
      ui.settings.histShowLeft = false;
      ui.ipcRenderer.invoke = async k => k === 'tk:history-get' ? entries : [];
      ui.ipcRenderer.send = (k, p) => { if (k === 'tk:settings-set') window.savedFilters = [p.histShowLeft, p.histShowZero]; };
      ui.openHistory();
    });
    const filter = page.getByRole('button', { name: 'Filter battles' });
    const left = page.getByRole('switch', { name: 'Battles you left' });
    const zero = page.getByRole('switch', { name: 'Score 0' });
    const cards = page.locator('.tkh-card');
    await filter.click();
    assert.equal(await left.getAttribute('aria-checked'), 'false');
    assert.equal(await zero.getAttribute('aria-checked'), 'true');
    assert.deepEqual(await page.locator('.tkh-switch span').allTextContents(), ['2', '2']);
    assert.equal(await cards.count(), 3);
    await zero.click();
    assert.equal(await cards.count(), 2);
    assert.deepEqual(await page.evaluate(() => ui.hud._histDelKeys), ['abc3', 'abc4']);
    assert.equal(await page.locator('[data-tk-pop=rate]').textContent(), '100% win rate');
    await page.waitForFunction(() => window.savedFilters?.[1] === false);
    assert.deepEqual(await page.evaluate(() => window.savedFilters), [false, false]);
    await left.click();
    assert.equal(await cards.count(), 3);
    await page.keyboard.press('Escape');
    assert.equal(await filter.getAttribute('aria-expanded'), 'false');
    await page.locator('[data-tk-pop=cat]').click();
    await page.locator('[data-cat=Other]').click();
    await filter.click();
    assert.deepEqual(await page.locator('.tkh-switch span').allTextContents(), ['0', '0']);
    assert.equal(await zero.getAttribute('aria-checked'), 'false');
    const search = page.locator('.tkh-search input');
    await search.fill('#/battle=abc1');
    assert.equal(await filter.isDisabled(), true);
    assert.deepEqual(await page.evaluate(() => ui.hud._histDelKeys), ['abc1']);
    await search.fill('');
    assert.deepEqual(await page.evaluate(() => ui.hud._histDelKeys), ['abc4']);
  });

  test('Match History keeps the filter attached when restoring a full list from empty', async () => {
    const sizes = await page.evaluate(async () => {
      const entries = Array.from({ length: 30 }, (_, i) => ({ key: String(i), result: 'left', players: [] }));
      ui.settings.histShowLeft = false;
      ui.ipcRenderer.invoke = async k => k === 'tk:history-get' ? entries : [];
      ui.openHistory();
      await new Promise(requestAnimationFrame);
      const filter = document.querySelector('.tkh-filter');
      filter.click();
      const empty = document.querySelector('.tkh-empty').textContent;
      document.querySelector('[data-show=histShowLeft]').click();
      return { empty, count: document.querySelectorAll('.tkh-item').length,
        fits: document.querySelector('.tkh-panel').getBoundingClientRect().bottom <= innerHeight,
        gap: document.querySelector('.tkh-pop').getBoundingClientRect().top - filter.getBoundingClientRect().bottom };
    });
    assert.match(sizes.empty, /hidden by your filters/);
    assert.equal(sizes.count, 30);
    assert.ok(sizes.fits && sizes.gap >= 0 && sizes.gap <= 7, JSON.stringify(sizes));
  });

  test('Match History builds nearby rows and keeps distant replays, counts and search after a scroll jump', async () => {
    await page.evaluate(() => {
      const entries = Array.from({ length: 300 }, (_, i) => ({
        key: (4096 + i).toString(16), result: 'win', map: 'Map ' + i,
        start: 10000, end: 21000, players: [{ me: true, score: 10 }],
      }));
      ui.hud._accMe = { key: 'mine' };
      ui.ipcRenderer.invoke = async (k, id) => {
        if (k === 'tk:history-get') return entries;
        if (k === 'tk:replay-keys') return [entries[299].key];
        if (k === 'tk:replay-play') { window.played = id; return ''; }
        return [];
      };
      ui.openHistory();
    });
    const list = page.locator('.tkh-list');
    await page.waitForFunction(() => document.querySelectorAll('.tkh-item').length === 300);
    assert.ok(await list.locator('.tkh-card').count() < 60);
    assert.equal(await page.evaluate(() => ui.hud._histDelKeys.length), 300);
    const height = await list.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollHeight; });
    const last = list.locator('.tkh-item').last();
    await last.locator('.tkh-play').click({ timeout: 5000 });
    assert.equal(await page.evaluate(() => window.played), '112b');
    assert.ok(Math.abs(await list.evaluate(el => el.scrollHeight) - height) < 3);
    assert.ok(await list.locator('.tkh-card').count() < 80);
    await page.locator('.tkh-search input').fill('1050');
    await list.getByText('Map 80', { exact: true }).waitFor({ timeout: 5000 });
    assert.equal(await list.locator('.tkh-item').count(), 1);
    assert.deepEqual(await page.evaluate(() => ui.hud._histDelKeys), ['1050']);
  });

  test('Statistics hides match-only controls, charts finished games and restores Matches', async () => {
    await page.evaluate(() => {
      const entries = Array.from({ length: 22 }, (_, i) => {
        const start = new Date(2026, 11, 20 - i, 12).getTime();
        return { key: String(i), start, end: start + 20000 + i*4000, map: 'Sandbox', mode: 'CTF',
          result: i === 0 ? 'left' : i % 3 ? 'win' : 'loss', players: [{ name: 'Me', me: true, score: 100 + (i*234)%1300, kills: i, deaths: i === 20 ? 2 : 4, cr: 100 }] };
      });
      ui.ipcRenderer.invoke = async k => k === 'tk:history-get' ? entries : [];
      ui.openHistory();
    });
    const search = page.locator('.tkh-search input');
    await search.fill('#/battle=abc123');
    await page.locator('[data-tk-stats]').click();
    assert.equal(await search.isVisible(), false);
    await page.locator('.tkh-report .trend').waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.tkh-filter').isVisible(), false);
    assert.ok(await page.locator('.tkh-head .tkh-chip.cat').isVisible());
    const layout = await page.locator('.tkh-report').evaluate(report => {
      const box = cls => report.querySelector(cls).getBoundingClientRect();
      const chart = box('.activity'), records = box('.records');
      // The panel scale can round the same edge differently for adjacent grid cells.
      const full = Math.abs(records.right - box('.overview').right) < 0.01;
      const panel = report.closest('.tkh-panel'), width = panel.style.width;
      panel.style.width = '540px';
      const stacked = box('.records').top > box('.activity').bottom && report.scrollWidth === report.clientWidth;
      panel.style.width = width;
      return { stacked, aligned: chart.top === records.top && chart.width > records.width, full };
    });
    assert.deepEqual(layout, { stacked: true, aligned: true, full: true });
    const points = page.locator('.tkh-report .trend button'), detail = page.locator('.tkh-report .detail');
    assert.equal(await points.count(), 20);
    assert.match(await page.locator('.tkh-report .trend path').getAttribute('d'), /^M.*L/);
    const tip = page.locator('.graphTip');
    const graph = page.locator('.tkh-report .trend'), initial = await graph.boundingBox();
    assert.equal(await tip.isVisible(), false);
    assert.deepEqual(await page.locator('.yTicks span').allTextContents(), ['0%', '25%', '50%', '75%', '100%']);
    await points.first().hover();
    // The chart keeps the most recent 20 active days, starting at i = 20.
    assert.match(await tip.textContent(), /Win rate 100% \(1 \/ 1\)/);
    const readout = await tip.boundingBox();
    assert.ok(readout.y + readout.height < initial.y);
    assert.equal((await graph.boundingBox()).y, initial.y);
    await page.mouse.move(1, 1);
    assert.equal(await tip.isVisible(), false);
    assert.equal(await page.locator('.trend button.hot').count(), 0);
    await points.nth(2).hover();
    await page.mouse.down();
    await points.first().hover();
    await page.mouse.up();
    assert.match(await detail.textContent(), /3 matches.*Win rate 67% \(2 \/ 3\)/);
    await page.locator('.tkh-report .switches').getByText('K/D', { exact: true }).click();
    assert.match(await detail.textContent(), /K\/D 5.70/);
    await page.locator('.tkh-report .switches').getByText('Battle time', { exact: true }).click();
    assert.match(await detail.textContent(), /3 matches.*Battle time 4:48/);
    await page.locator('.tkh-report .switches').getByText('Crystals', { exact: true }).click();
    assert.match(await detail.textContent(), /3 matches.*Crystals 300/);
    await page.locator('.clearRange').click();
    assert.equal(await page.locator('.trend button.selected').count(), 0);
    await page.locator('.tkh-report .interval').selectOption('week');
    assert.equal(await points.count(), 4);
    await page.locator('.tkh-report .interval').selectOption('month');
    assert.equal(await points.count(), 2);
    await points.last().hover();
    assert.match(await tip.textContent(), /Crystals 1.900.*19 matches/);
    assert.ok((await tip.boundingBox()).y < (await graph.boundingBox()).y);
    await page.locator('.tkh-views button').first().click();
    assert.ok(await search.isVisible());
    assert.ok(await page.locator('.tkh-filters .tkh-chip.cat').isVisible());
    assert.equal(await search.inputValue(), '#/battle=abc123');
    assert.equal(await page.locator('.tkh-filter').isVisible(), true);
  });

  test('Replay FPS and ping stay pinned when maximizing back to the recorded viewport', async () => {
    await page.evaluate(() => {
      window.__tkRpSkip = () => false;
      document.documentElement.style.fontSize = '16px';
      // The replay's controls give the counter a different starting Y from the live HUD.
      document.body.innerHTML = '<div class="BattleHudFpsComponentStyle-container" style="position:fixed;right:13px;top:104px;width:92px;line-height:19px">' +
        '<div>FPS 144</div><div>Ping 26</div></div>';
      ui.settings.custom = true;
      const preset = ui.settings.presets[ui.settings.preset];
      preset.layout.fps = { dx:3, dy:-124, s:1, W:1920, H:1057, px:1, py:0, ax:1, ay:0, R0:16, rx0:1910, ry0:11, ref:'a' };
      ui.applyCss();
    });
    for (const [width, height] of [[1920, 1057], [1280, 720], [1920, 1057]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => {
        const [fps, ping] = document.querySelector('.BattleHudFpsComponentStyle-container').children;
        const a = fps.getBoundingClientRect(), b = ping.getBoundingClientRect();
        return Math.abs(a.top - 11) < 0.1 && Math.abs(innerWidth - a.right - 10) < 0.1
          && b.top >= a.bottom && b.bottom <= innerHeight;
      }, null, { timeout:5000 });
    }
  });

  test('Moments previews plays and keeps manual saves without offering resume', async () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../src/replay-page.js'), 'utf8');
    const { moments } = require('../../src/replay-events');
    const { MARK } = require('../../src/replay-tape');
    const ids = ['1,4', '2,5'];
    const data = moments({ from: 10000, end: 1126000, me: [1, 4], names: { '1,4': 'Ace', '2,5': 'Sky' },
      kills: { ids, by: [0, 0, 0], ms: [384000, 386000, 387000] },
      marks: { ids, who: [0, 1, 1, 0, -1, 0, 1, 1], n: [1, 2, 2, 1, 1, 1, 1, 1],
        kind: [MARK.taken, MARK.hits, MARK.hits, MARK.dropped, MARK.back, MARK.home, MARK.gold, MARK.home],
        ms: [383000, 393000, 396000, 397000, 410000, 425000, 440000, 444000], side: [1, 2, 2, 1, 1, 1, 2, 2] } });
    const code = src.slice(src.indexOf('function shelfMake(o)'), src.indexOf('function shelfAlone('));
    await page.evaluate(({ code, data }) => {
      const make = new Function(code + '\nreturn shelfMake;')();
      const watch = { resume: 16000, items: [{ at: 11000, note: 'Bookmark' }, { at: 12000, end: 16000, note: 'Clip' }] };
      const card = { id: 'a', start: Date.now(), origin: 'own', size: 4000, map: 'Sandbox', type: 'Railgun Master', players: [], result: 'win' };
      const cards = [card, ...Array.from({ length: 15 }, (_, i) => ({ ...card, id: 'other' + i, why: 'Unavailable' }))];
      window.savedItems = null;
      const panel = window.replayPanel = make({ id: 'a', T: { shelf: { open: true }, moments: data, tape: { end: 1126000 }, watch },
        say() {}, changed() {}, invoke: async () => ({ cards }),
        watch: { ready: () => true, data: watch, save() { window.savedItems = structuredClone(watch.items); }, play: x => { window.point = x; },
          now: () => window.clipTime, beginClip: at => { window.clipStart = at; }, finishClip: () => ({ clipId: 'fixture' }) } });
      panel.root.addEventListener('click', e => panel.click(e.composedPath(), e));
    }, { code, data });
    const panel = page.locator('[data-tk-replay]');
    await panel.locator('[data-act=category]').evaluate(b => b.click());
    await panel.locator('[data-category="Railgun Master"]').evaluate(b => b.click());
    for (const width of [1560, 1720, 1920, 1280]) {
      await page.setViewportSize({ width, height: 720 });
      assert.ok(await panel.locator('.top').evaluate(top => {
        const label = top.querySelector('[data-act=category] span');
        return label.textContent === 'Railgun Master' && label.scrollWidth <= label.clientWidth &&
          top.querySelector('.currentMoments').getBoundingClientRect().right <= top.querySelector('[data-act=filter]').getBoundingClientRect().left;
      }), 'format fits alongside Moments at ' + width);
    }
    await panel.getByText('Events', { exact: true }).click();
    assert.deepEqual(await panel.locator('.pages button').allTextContents(), ['Library', 'Events', 'Bookmarks']);
    const momentsButton = panel.locator('.shelfTitle').getByText('Moments', { exact: true });
    const positions = () => panel.locator('.panel,.pages button,.foot').evaluateAll(nodes =>
      nodes.map(b => [b.offsetLeft, b.offsetTop, b.offsetWidth, b.offsetHeight]));
    const initial = await positions();
    const tabs = await panel.locator('.pages button').evaluateAll(nodes => nodes.map(b => [b.clientWidth, b.scrollWidth]));
    assert.ok(tabs.every(([w, content]) => Math.abs(w - tabs[0][0]) <= 1 && content <= w), JSON.stringify(tabs));
    const menu = panel.locator('.amounts'), first = panel.locator('.moment').filter({ hasText: 'Multi-hit' }).first();
    const before = await first.boundingBox();
    await panel.getByText('Multi-hit', { exact: true }).hover();
    assert.equal(await panel.locator('.amounts.open').count(), 0);
    const hit = panel.getByRole('button', { name: 'Multi-hit counts' });
    // Hidden Electron can take a second per animation frame on Windows. Use
    // Playwright's normal action timeout here as for the streak menu below.
    await hit.hover();
    assert.equal(await panel.locator('.amounts.open').count(), 0);
    await hit.click();
    await menu.locator('button').last().hover();
    assert.equal((await first.boundingBox()).y, before.y);
    const check = menu.getByRole('checkbox', { name: '2 tanks' });
    assert.ok(await check.isChecked());
    await check.click();
    assert.ok(!await check.isChecked());
    assert.equal(await first.count(), 0);
    await check.click();
    assert.equal(await first.count(), 1);
    await page.mouse.move(1, 1);
    assert.equal(await panel.locator('.amounts.open').count(), 1);
    const streak = panel.getByRole('button', { name: 'Kill streak counts' });
    await streak.hover();
    assert.equal(await hit.getAttribute('aria-expanded'), 'true');
    await hit.click();
    assert.equal(await panel.locator('.amounts.open').count(), 0);
    await streak.hover();
    assert.equal(await panel.locator('.amounts.open').count(), 0);
    await streak.click();
    await panel.locator('.amounts.open').waitFor({ timeout: 5000 });
    assert.equal(await panel.locator('.scope .chosen').first().textContent(), 'All');
    await panel.getByText('Library', { exact: true }).click();
    const search = panel.locator('.row input');
    await search.fill('Sandbox');
    const list = panel.locator('.list');
    await list.evaluate(el => { el.scrollTop = 170; });
    await momentsButton.click();
    assert.deepEqual(await positions(), initial);
    assert.equal(await momentsButton.getAttribute('aria-pressed'), 'true');
    await momentsButton.click();
    assert.equal(await panel.locator('.pages .chosen').textContent(), 'Library');
    assert.equal(await search.inputValue(), 'Sandbox');
    assert.equal(await list.evaluate(el => el.scrollTop), 170);
    await momentsButton.click();
    assert.equal(await panel.getByText(/Continue/).count(), 0);
    assert.equal(await page.evaluate(() => window.savedItems), null);
    await panel.getByText('Bookmarks', { exact: true }).click();
    assert.equal(await panel.locator('.moment').count(), 2);
    await search.fill('clip');
    assert.equal(await panel.locator('.moment').count(), 1);
    assert.match(await panel.locator('.moment').textContent(), /0:02 – 0:06/);
    await search.fill('');
    await momentsButton.click();
    await panel.getByRole('button', { name: 'Remove bookmark at 0:01' }).click();
    assert.deepEqual(await page.evaluate(() => window.savedItems), [{ at: 12000, end: 16000, note: 'Clip' }]);
    assert.equal(await panel.getByRole('button', { name: 'Remove clip at 0:02' }).count(), 1);
    await momentsButton.click();
    assert.equal(await panel.locator('.pages .chosen').textContent(), 'Bookmarks');
    assert.equal(await panel.locator('.moment').count(), 1);
    await momentsButton.click();
    await panel.locator('.momentNote').fill('Bridge');
    await panel.locator('.create .cut').evaluate(b => { window.clipTime = 50000; b.click(); });
    assert.equal(await page.evaluate(() => window.clipStart), 50000);
    assert.equal(await panel.locator('.momentNote').inputValue(), 'Bridge');
    await panel.locator('.create .saveClip').evaluate(b => { window.clipTime = 65000; b.click(); });
    assert.deepEqual(await page.evaluate(() => window.savedItems.at(-1)), { at: 50000, end: 65000, note: 'Bridge', clipId: 'fixture' });
    assert.equal(await panel.getByRole('button', { name: 'Export clip as MP4' }).count(), 2);
    assert.deepEqual(await positions(), initial);
    const bars = panel.locator('.heat button'), bar = bars.nth(20), info = panel.locator('.heatInfo');
    const layout = () => info.evaluate(el => ['.player', '.seek', '.play', '.also'].map(selector => {
      const rect = el.querySelector(selector).getBoundingClientRect();
      return rect.top - el.getBoundingClientRect().top;
    }));
    await bars.first().hover();
    assert.match(await info.textContent(), /No recorded events/);
    const empty = await layout();
    await bars.nth(22).hover();
    assert.deepEqual(await layout(), empty);
    assert.equal(await info.locator('.play').textContent(), 'Captured the flag');
    assert.equal(await info.locator('.team').textContent(), 'Blue');
    assert.equal(await info.locator('.also').textContent(), '');
    const offset = () => info.evaluate(el => el.querySelector('.player').getBoundingClientRect().left);
    const blueOffset = await offset();
    await bars.nth(23).hover();
    assert.equal(await info.locator('.also span').textContent(), 'Collected a gold box');
    await bar.hover();
    assert.deepEqual(await layout(), empty);
    assert.equal(await offset(), blueOffset);
    assert.equal(await info.locator('.player').textContent(), 'Sky');
    assert.equal(await info.locator('.team').textContent(), 'Red');
    assert.equal(await info.locator('.play').textContent(), 'Hit 2 tanks with one shot');
    assert.match(await info.locator('.also').textContent(), /Ace.*3-kill streak/);
    assert.equal(await panel.locator('.heatHead span').last().textContent(), '6:12 – 6:31');
    assert.match(await info.locator('.seek').textContent(), /Play from 6:20/);
    assert.equal(await bar.evaluate(b => b.style.getPropertyValue('--ink')), '#ff695c');
    await panel.locator('.heatHead').hover();
    assert.match(await info.textContent(), /Hover over a bar/);
    assert.equal(await panel.locator('.heatHead span').last().textContent(), '');
    await bar.click();
    assert.deepEqual(await page.evaluate(() => window.point), [{ at: 390000, id: '2,5' }]);
  });

  test('battle chat recalculates line count across consecutive text size and spacing changes', async () => {
    await chatScene();
    const report = await page.evaluate(async () => {
      ui.ipcRenderer.invoke = async key => key === 'tk:patch-report' ? [] : null;
      const rows = [];
      ui.hud.requestRebuild = () => rows.push(ui.hud.chatRows());
      await ui.openMenu('preview');
      const change = (max, value) => {
        const slider = chatUI().querySelector('input[type="range"][max="' + max + '"]');
        slider.value = value;
        slider.dispatchEvent(new Event('input'));
        slider.dispatchEvent(new Event('change'));
      };
      change(160, 125);
      change(250, 80);
      return { rows, count: ui.hud.chatRows() };
    });
    assert.deepEqual(report, { rows: [6, 8], count: 8 });
  });
  test('battle chat log measures nearby rows on long histories and follows appended messages', async () => {
    await chatScene(600);
    const report = await page.evaluate(async () => {
      const row = clip.firstElementChild;
      const rect = Element.prototype.getBoundingClientRect;
      let measured = 0;
      Element.prototype.getBoundingClientRect = function () {
        if (this.classList.contains('ChatComponentStyle-messageRow')) measured++;
        return rect.call(this);
      };
      const settle = async expected => {
        // The hidden fixture can deliver IntersectionObserver updates at 1 Hz.
        // Allow one full frame even when the new row just missed a delivery.
        for (let i = 0; i < 80; i++) {
          await new Promise(resolve => setTimeout(resolve, 20));
          measured = 0;
          ui.copyPlace();
          if (measured > 0 && measured < 40 && [...chatUI().querySelectorAll('.copy')].some(b => b._row === expected)) return true;
        }
        return false;
      };
      try {
        const first = await settle(row);
        const next = row.cloneNode(true);
        next.lastElementChild.textContent = 'latest';
        clip.append(next);
        clip.scrollTop = clip.scrollHeight;
        const last = await settle(next);
        const count = measured;
        const b = [...chatUI().querySelectorAll('.copy')].find(x => x._row === next);
        b?.click();
        clip.remove();
        return { first, last, count, copied, remaining: ui.copyPlace() };
      } finally { Element.prototype.getBoundingClientRect = rect; }
    });
    assert.ok(report.first && report.last && report.count < 40, JSON.stringify(report));
    assert.deepEqual(report.copied, ['latest']);
    assert.equal(report.remaining, 0);
  });

  test('battle chat keeps team and all input widths stable and restores the default look', async () => {
    await chatScene();
    const report = await page.evaluate(() => {
      const field = document.querySelector('input'), box = field.parentElement;
      const original = getComputedStyle(field).color;
      Object.assign(ui.settings, { chatColor: '#abcdef', chatSize: 1.6, chatLookLog: true, chatTime: 0 });
      ui.chatLookCss();
      field.value = 'draft';
      field.focus();
      const team = box.offsetWidth;
      box.className = 'BattleChatComponentStyle-inputContainerAll';
      box.firstElementChild.textContent = 'All:';
      const all = box.offsetWidth, size = getComputedStyle(field).fontSize;
      const color = getComputedStyle(clip.querySelector('.ChatComponentStyle-message')).color;
      const always = ui.hud.chatTime(10) > 60;
      const fade = [ui.hud.chatFade(0), ui.hud.chatFade(.175), ui.hud.chatFade(.35)];
      Object.assign(ui.settings, { chatColor: null, chatSize: 1, chatLookLog: false, chatTime: 10, chatFade: false });
      ui.chatLookCss();
      return { team, all, size, color, always, fade, full: ui.hud.chatFade(.1), seconds: ui.hud.chatTime(10),
        restored: getComputedStyle(field).color === original, draft: field.value, focus: field === document.activeElement };
    });
    assert.deepEqual(report, { team: 420, all: 420, size: '32px', color: 'rgb(171, 205, 239)', always: true,
      fade: [0, .5, 1], full: 1, seconds: 10, restored: true, draft: 'draft', focus: true });
  });
  test('battle chat card fits narrow windows and keeps compact rows copyable', async () => {
    await page.setViewportSize({ width: 480, height: 640 });
    await chatScene(2);
    const report = await page.evaluate(() => {
      const card = clip.closest('.ChatComponentStyle-chatWindow');
      card.style.minWidth = '37.5em';
      card.style.maxWidth = '70%';
      const row = clip.firstElementChild;
      row.style.fontSize = '8px';
      clip.lastElementChild.lastElementChild.textContent = 'a'.repeat(220);
      ui.copyPlace();
      const bounds = card.getBoundingClientRect();
      const b = [...chatUI().querySelectorAll('.copy')].find(x => x._row === row);
      const inside = !!b && b.getBoundingClientRect().height <= row.getBoundingClientRect().height + 1;
      b?.click();
      const fits = bounds.left > 0 && bounds.right < innerWidth && clip.scrollWidth <= clip.clientWidth;
      ui.settings.chatLogCard = false;
      ui.chatLogCard();
      return { inside, fits, copied, restored: getComputedStyle(card).minWidth };
    });
    assert.deepEqual(report, { inside: true, fits: true, copied: ['line 0'], restored: '600px' });
  });
  test('wrapped and recycled messages keep their backing, flag icon and fade', async () => {
    const result = await page.evaluate(async () => {
      const style = document.createElement('style');
      style.textContent = '.BattleMessagesComponentStyle-messageRow{display:flex;max-height:5rem;width:10rem}' +
        '.BattleMessagesComponentStyle-message{padding:.5em .8em;margin-bottom:.5em;background:rgba(26,26,26,.5);color:rgb(80,182,255)}';
      document.head.append(style);
      document.body.insertAdjacentHTML('beforeend', '<div class="BattleMessagesComponentStyle-container">' +
        '<div class="BattleMessagesComponentStyle-messageRow" style="opacity:1"><span class="BattleMessagesComponentStyle-message"></span></div></div>');
      const msg = document.querySelector('.BattleMessagesComponentStyle-message'), row = msg.parentElement;
      window.__tkFlagPics = { blue_base: 'blue.svg', red_delivering: 'red.svg' };
      ui.flagIconsWatch();
      msg.textContent = 'A long notification with several lines. '.repeat(4);
      const range = document.createRange();
      range.selectNodeContents(msg);
      const wrapped = range.getClientRects().length > 4 && range.getBoundingClientRect().bottom <= msg.getBoundingClientRect().bottom;
      row.style.transition = 'opacity 1s, max-height 1s 1s';
      row.style.opacity = '0';
      row.style.maxHeight = '0px';
      const animations = row.getAnimations();
      for (const a of animations) { a.pause(); a.currentTime = 500; }
      const opacity = +getComputedStyle(row).opacity;
      for (const a of animations) a.currentTime = 2000;
      const closed = row.offsetHeight === 0;
      row.style.opacity = '1';
      row.style.width = '40rem';
      const icons = [];
      for (const text of ['Player has taken the flag', 'Player has returned the flag', 'Player has returned the flag', 'Ready']) {
        msg.textContent = text;
        await Promise.resolve();
        icons.push([...msg.querySelectorAll('img')].map(img => new URL(img.src).pathname));
      }
      return { wrapped, closed, fading: opacity > 0 && opacity < 1, icons,
        restored: row.offsetHeight >= msg.offsetHeight && getComputedStyle(row).opacity === '1',
        background: getComputedStyle(msg).backgroundColor };
    });
    assert.deepEqual(result, { wrapped: true, closed: true, fading: true, restored: true,
      icons: [['/red.svg'], ['/blue.svg'], ['/blue.svg'], []], background: 'rgba(26, 26, 26, 0.42)' });
  });
});
