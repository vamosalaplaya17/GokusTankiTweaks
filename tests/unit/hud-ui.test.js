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
      const expose = 'return { hud, settings, ipcRenderer, applyCss, flagIconsWatch, paintFlagTimer, tabTimerDraw, tabAway, tabAwayRows, myStatsPanel, endShotButton, recKeys, recPendAsk, inviteBox, pmCodePanel, pmRender, playQuick, playFavourite, readPickWindow, menuLinkBox, checkLobbyMenu, historyButton, numKeyTargets, settingsOverlay, menuCopyTake, battleListCopy, panelMeasure, setCrawl, blItems, blKeysDown, clientSortRows, openBattleLink, garageSearch, altSearch, tapCard, pressCard, openPaints, wheelSt, fieldDowns, watchList, sp, openSpotify, closeSpotify, spPoll, openPresets, closePresets, optionsAll, presetSave, presetPickList, footerTick, copyPlace, chatLogCard, chatLookCss, webFontLoad, openMenu, openHistory, openEditor, layoutPick, boxes };';
      window.realInterval = window.setInterval;
      window.setInterval = () => 0;
      window.ui = new Function('require', source + '\n' + expose)(() => ({ ipcRenderer }));
      window.ui.applyCss();
    }, { source, defaults });
  });
  afterEach(() => assert.deepEqual(errors, []));

  require('../ui/replay-manager').register(() => page, () => dir);

  test('Tab keeps the clock to the right of the options, restores them and handles a centred title', async () => {
    const report = await page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<section class="BattleTabStatisticComponentStyle-panel" style="width:700px">' +
        '<div class="BattleTabStatisticComponentStyle-header" style="display:flex;justify-content:space-between;padding:15px">' +
        '<span>Test battle</span><aside style="width:90px">Options</aside></div>' +
        '<table style="width:100%;height:100px"><tr><td style="padding:10px">Player</td></tr></table></section>');
      const title = document.querySelector('section span'), icons = document.querySelector('aside');
      const edge = icons.getBoundingClientRect().right;
      const t = ui.hud._bt = { done: true, start: 0, end: 59999 };
      ui.tabTimerDraw();
      const clock = document.querySelector('#tk-battletimer');
      const aligned = () => Math.abs(clock.getBoundingClientRect().right - edge) <= 1 &&
        icons.getBoundingClientRect().right < clock.getBoundingClientRect().left;
      const first = aligned() && clock.textContent === '0:59';
      t.end = 3600000;
      ui.tabTimerDraw();
      const hour = aligned() && clock.textContent === '1:00:00';
      ui.settings.battleTimer = false;
      ui.tabTimerDraw();
      const restored = icons.getBoundingClientRect().right === edge && !clock.offsetWidth;
      icons.remove();
      title.parentElement.style.justifyContent = 'center';
      ui.settings.battleTimer = true;
      ui.tabTimerDraw();
      const centered = title.getBoundingClientRect().right < clock.getBoundingClientRect().left &&
        Math.abs(clock.getBoundingClientRect().right - document.querySelector('table').getBoundingClientRect().right + 10) <= 1;
      document.querySelector('section').remove();
      ui.tabTimerDraw();
      return { first, hour, restored, centered, closed: !clock.offsetWidth };
    });
    assert.deepEqual(report, { first: true, hour: true, restored: true, centered: true, closed: true });
  });

  test('Tab greys a disconnected name, isolates timer clicks and restores a reused row', async () => {
    const report = await page.evaluate(() => {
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
        !document.querySelector('[data-tk-endsolid],[data-tk-endsee],[data-tk-mystatson]') };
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
      return { empty, count: document.querySelectorAll('.tkh-card').length,
        fits: document.querySelector('.tkh-panel').getBoundingClientRect().bottom <= innerHeight,
        gap: document.querySelector('.tkh-pop').getBoundingClientRect().top - filter.getBoundingClientRect().bottom };
    });
    assert.match(sizes.empty, /hidden by your filters/);
    assert.equal(sizes.count, 30);
    assert.ok(sizes.fits && sizes.gap >= 0 && sizes.gap <= 7, JSON.stringify(sizes));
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
    const points = page.locator('.tkh-report .trend button'), detail = page.locator('.tkh-report .detail');
    assert.equal(await points.count(), 20);
    assert.match(await page.locator('.tkh-report .trend path').getAttribute('d'), /^M.*L/);
    const tip = page.locator('.graphTip');
    const graph = page.locator('.tkh-report .trend'), initial = await graph.boundingBox();
    assert.equal(await tip.isVisible(), false);
    assert.equal(await page.locator('.yTicks span').count(), 5);
    await points.first().hover();
    assert.match(await tip.textContent(), /Battle time 1:40/);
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
    assert.match(await detail.textContent(), /3 matches.*Battle time 4:48/);
    await page.locator('.tkh-report .switches').getByText('K/D', { exact: true }).click();
    assert.match(await detail.textContent(), /K\/D 5.70/);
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
    assert.equal(await search.inputValue(), '#/battle=abc123');
    assert.equal(await page.locator('.tkh-filter').isVisible(), true);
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
      const card = { id: 'a', start: Date.now(), origin: 'own', size: 4000, map: 'Sandbox', players: [], result: 'win' };
      const cards = [card, ...Array.from({ length: 15 }, (_, i) => ({ ...card, id: 'other' + i, why: 'Unavailable' }))];
      window.savedItems = null;
      const panel = window.replayPanel = make({ id: 'a', T: { shelf: { open: true }, moments: data, tape: { end: 1126000 }, watch },
        say() {}, changed() {}, invoke: async () => ({ cards }),
        watch: { ready: () => true, data: watch, save() { window.savedItems = structuredClone(watch.items); }, play: x => { window.point = x; } } });
      panel.root.addEventListener('click', e => panel.click(e.composedPath(), e));
    }, { code, data });
    const panel = page.locator('[data-tk-replay]');
    await panel.getByText('Events', { exact: true }).click();
    assert.deepEqual(await panel.locator('.pages button').allTextContents(), ['Library', 'Events', 'Bookmarks']);
    const momentsButton = panel.locator('.shelfTitle').getByText('Moments', { exact: true });
    const positions = () => panel.locator('.pages button').evaluateAll(nodes => nodes.map(b => [b.offsetLeft, b.offsetTop, b.offsetWidth]));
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
        for (let i = 0; i < 30; i++) {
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
