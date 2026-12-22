// Use the offline Electron fixture from hud-ui.test.js. The picker runs its full
// page script. Only the IPC transport and the handoff to playback are simulated.
const { describe, test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { threeRounds } = require('../unit/replay-harness');
const { store } = require('../../src/replays');
const { shelf } = require('../../src/replay-shelf');

function library(root) {
  const dir = fs.mkdtempSync(path.join(root, 'rounds-'));
  const { keys, hist, sent } = threeRounds();
  for (const [i, key] of keys.entries()) {
    Object.assign(hist.get(key), {
      acc: 'a1', map: 'Sandbox', mode: 'CTF', teams: { A: i + 1, B: 0 },
      mm: i === 0, formatName: i === 1 ? 'Railgun Master' : 'PRO battles',
      players: [
        { name: 'Ace', me: true, team: 'TEAM_A', score: 100 + i, kills: i + 1, deaths: i },
        { name: 'Rival' + i, team: 'TEAM_B', score: 10 },
        { name: 'Departed', team: 'TEAM_B', score: 5, gone: true },
      ],
    });
  }
  const files = store({ dir: () => dir, log() {}, entry: k => hist.get(k), limit: () => 0 });
  for (const data of sent) assert.ok(files.data(1, data, { script: 'main.12345678.js' }));
  const reopen = () => shelf({ store: files, userData: () => dir, log() {}, script: () => 'ok' });
  return { files, keys, hist, reopen };
}

// Use DOM clicks for state transitions to avoid a frame wait per button in a
// hidden window. Search, Escape and Enter go through Chromium's keyboard events.
const press = locator => locator.evaluate(el => el.click(), undefined, { timeout: 5000 });
const shown = locator => locator.waitFor({ state: 'visible', timeout: 5000 });

exports.register = (getPage, getDir) => {
  describe('Replay manager', () => {
    let page, data, api, panel, opened, scanned;
    before(async () => {
      page = getPage();
      await page.exposeFunction('replayRequest', async (channel, ...args) => {
        switch (channel) {
          case 'tk:rp-list': return { cards: await api.list(8, 'a1') };
          case 'tk:rp-events': scanned.push(args[0]); return api.events(args[0]);
          case 'tk:rp-open': opened.push(args); return '';
          case 'tk:rp-export-open': return args.length === 1 && args[0] === 'saved';
          case 'tk:rp-star': return api.star(...args);
          case 'tk:rp-note': return api.note(...args);
          case 'tk:rp-remove-bookmark': return api.removeBookmark(...args);
          case 'tk:rp-del': return api.remove(...args);
          default: throw new Error('Unexpected request ' + channel);
        }
      });
    });
    beforeEach(() => {
      data = library(getDir());
      api = data.reopen();
      opened = [];
      scanned = [];
      panel = page.locator('[data-tk-replay]');
    });
    const tab = name => press(panel.locator('.pages').getByText(name, { exact: true }));
    const card = i => panel.locator('.card[data-id="' + data.keys[i] + '"]');
    const action = (i, name) => press(card(i).locator('[data-act=' + name + ']'));
    const search = () => panel.locator('.row input');
    async function start() {
      const source = fs.readFileSync(path.resolve(__dirname, '../../src/replay-page.js'), 'utf8');
      await page.evaluate(source => {
        const ipcRenderer = {
          sendSync: ch => ch === 'tk:rp-tape' ? { alone: true } : null,
          invoke: (...args) => window.lastRequest = window.replayRequest(...args), on() {}, send() {},
        };
        new Function('require', source)(() => ({ ipcRenderer }));
      }, source);
      await shown(card(0));
    }

    test('MP4 saved places Open file on the right, closes on success and reports a missing video', async () => {
      await start();
      const notice = panel.locator('.videoState');
      const open = notice.getByRole('button', { name: 'Open file' });
      const saved = openId => page.evaluate(openId => window.__tkReplay.shelf().videoState({ text: 'MP4 saved', done: true, openId }), openId);
      await saved('saved');
      await shown(open);
      assert.ok(await notice.evaluate(row => {
        const label = row.querySelector('b').getBoundingClientRect();
        const button = row.querySelector('.openFile').getBoundingClientRect();
        const box = row.getBoundingClientRect();
        return button.left > label.left + box.width / 2 && button.right <= box.right &&
          button.top >= box.top && button.bottom <= box.bottom && button.top <= label.top && button.bottom >= label.bottom;
      }));
      await press(open);
      await notice.waitFor({ state: 'hidden', timeout: 5000 });
      await saved('missing');
      await press(open);
      await shown(notice.getByText('Could not open the saved MP4'));
      assert.equal(await open.count(), 0);
      assert.deepEqual(opened, []);
    });

    test('Replay battle type picker filters cards, bookmarks and event scans, leaving storage totals intact', async () => {
      for (const id of data.keys) assert.ok(api.watch(id, { from: 0, items: [{ at: 1000, note: 'Opening' }] }));
      await start();
      const picker = panel.locator('[data-act=category]'), menu = panel.locator('.typeMenu');
      const used = panel.locator('.used');
      assert.equal(await used.textContent(), '3 replays · 1 MB');
      await press(picker);
      await shown(menu);
      assert.deepEqual(await menu.locator('button').allTextContents(), ['All battles3', 'Matchmaking1', 'PRO battles1', 'Railgun Master1']);
      await page.keyboard.press('Escape');
      assert.equal(await menu.isVisible(), false);
      await press(picker);
      await press(menu.getByText('Railgun Master'));
      assert.equal(await picker.textContent(), 'Railgun Master');
      assert.deepEqual(await panel.locator('.card').evaluateAll(rows => rows.map(x => x.dataset.id)), [data.keys[1]]);
      await search().fill('Rival2');
      assert.equal(await panel.locator('.card').count(), 0);
      await search().fill('');
      await tab('Bookmarks');
      assert.equal(await panel.locator('.saved').count(), 1);
      assert.deepEqual(scanned, []);
      await tab('Events');
      await shown(panel.locator('.event').first());
      assert.deepEqual(scanned, [data.keys[1]]);
      assert.equal(await used.textContent(), '3 replays · 1 MB');
      await tab('Library');
      await press(picker);
      await press(menu.getByText('All battles'));
      assert.equal(await panel.locator('.card').count(), 3);
    });

    test('Replay menus keep the full panel, tabs and playback controls in place across long and empty lists', async () => {
      const items = Array.from({ length: 30 }, (_, i) => ({
        at: 135000 + i * 100, end: 144000 + i * 100, note: i ? 'Bridge' : 'A'.repeat(100),
      }));
      assert.ok(api.watch(data.keys[0], { from: 130000, items }));
      await start();
      const geometry = () => panel.evaluate(host => {
        const root = host.shadowRoot, box = root.querySelector('.panel');
        const layout = Array.from(root.querySelectorAll('.pages button,.foot'), node =>
          [node.offsetLeft, node.offsetTop, node.offsetWidth, node.offsetHeight]);
        const overflow = [...root.querySelectorAll('.list,.head,.top,.shelfTitle,.scope,.pages button,.entry,.at,.mp4,.forget,.foot')]
          .filter(node => node.scrollWidth > node.clientWidth + 1).map(node => node.className);
        return { width: box.offsetWidth, height: box.offsetHeight, layout, overflow };
      });
      for (const [width, height, expected] of [[1280, 720, 360], [1628, 900, 407], [1920, 1080, 440]]) {
        await page.setViewportSize({ width, height });
        await tab('Library');
        const initial = await geometry();
        assert.equal(initial.width, expected);
        assert.equal(initial.height, height - 32);
        assert.deepEqual(initial.overflow, []);
        await tab('Events');
        await shown(panel.locator('.event').first());
        assert.deepEqual(await geometry(), initial);
        await tab('Bookmarks');
        const saved = panel.locator('.saved').first();
        await shown(saved);
        assert.deepEqual(await geometry(), initial);
        assert.ok(await saved.evaluate(row => {
          const [play, exportButton, remove] = [...row.children].map(c => c.getBoundingClientRect());
          return play.right <= exportButton.left && exportButton.right <= remove.left && remove.right <= row.getBoundingClientRect().right;
        }));
        await search().fill('no such save');
        assert.deepEqual(await geometry(), initial);
        await search().fill('');
      }
    });

    test('Library keeps Continue rounds distinct, saves a favourite note and deletes only the confirmed file', async () => {
      await start();
      const list = panel.locator('.card');
      assert.deepEqual(await list.evaluateAll(els => els.map(el => el.dataset.id)), data.keys.slice().reverse());
      assert.deepEqual(await panel.locator('.card .t4').allTextContents(),
        ['Score 102 · K/D 3 / 2', 'Score 101 · K/D 2 / 1', 'Score 100 · K/D 1 / 0']);
      await action(1, 'players');
      const pop = panel.locator('.pop.on');
      assert.deepEqual(await pop.locator('.big b').allTextContents(), ['2', '0']);
      assert.deepEqual(await pop.locator('.nm').allTextContents(), ['Ace', 'Rival1']);
      await press(pop.locator('[data-act=left]'));
      assert.equal(await pop.locator('.gone .nm').textContent(), 'Departed');
      await page.keyboard.press('Escape');
      assert.equal(await pop.count(), 0);
      await action(1, 'star');
      await action(1, 'pen');
      await card(1).locator('.ed').fill('Middle round');
      await page.keyboard.press('Enter');
      await shown(card(1).locator('.note'));
      await page.evaluate(() => window.lastRequest);
      await page.reload();
      api = data.reopen();
      await start();
      await press(panel.locator('[data-act=group]'));
      await press(panel.locator('[data-g=fav]'));
      assert.equal(await list.count(), 1);
      assert.equal(await card(1).locator('.note').textContent(), 'Middle round');
      await search().fill('middle ROUND');
      await search().press('Enter');
      await page.evaluate(() => window.lastRequest);
      assert.deepEqual(opened, [[data.keys[1]]]);
      await action(1, 'bin');
      assert.ok(data.files.byName(data.keys[1]));
      assert.equal(await card(1).locator('.armed').textContent(), 'Sure?');
      await action(1, 'bin');
      await shown(panel.locator('.empty'));
      assert.equal(await panel.locator('.used').textContent(), '2 replays · 1 MB');
      assert.deepEqual((await data.reopen().list()).map(c => c.id), [data.keys[2], data.keys[0]]);
      assert.deepEqual(data.reopen().favKeys(), []);
      assert.deepEqual([...data.hist.keys()], data.keys);
      assert.deepEqual(scanned, []);
    });

    test('Bookmarks keeps clip boundaries and removes just one same-time save across restarts', async () => {
      const id = data.keys[1], before = fs.readFileSync(data.files.byName(id));
      const clip = { at: 135000, end: 144000, note: 'Flag run' };
      assert.ok(api.watch(id, { from: 130000, items: [{ at: clip.at, note: 'Pickup' }, clip] }));
      await start();
      await tab('Bookmarks');
      const remove = panel.getByRole('button', { name: /Remove bookmark.*Pickup/ });
      await press(remove);
      await remove.waitFor({ state: 'detached', timeout: 5000 });
      await search().fill('flag run');
      assert.match(await panel.locator('.moment').textContent(), /0:05 – 0:14/);
      await search().press('Enter');
      await page.evaluate(() => window.lastRequest);
      assert.deepEqual(opened, [[id, clip]]);
      assert.deepEqual(data.reopen().watch(id).items, [clip]);
      assert.deepEqual(fs.readFileSync(data.files.byName(id)), before);
      assert.deepEqual(scanned, []);
    });

    test('Bookmarks searches beyond the first page and keeps identical names tied to their own file', async () => {
      const items = Array.from({ length: 60 }, (_, i) => ({ at: 1000 * (i + 1), note: 'Play ' + i }));
      for (const id of data.keys) assert.ok(api.watch(id, { from: 0, items }));
      await start();
      await tab('Bookmarks');
      const rows = panel.locator('.forget');
      const more = panel.getByText('Show more', { exact: true });
      assert.equal(await rows.count(), 80);
      await search().fill('play 59');
      assert.equal(await rows.count(), 3);
      await press(panel.locator('.moment').last());
      await page.evaluate(() => window.lastRequest);
      assert.deepEqual(opened, [[data.keys[0], { at: 60000, end: 0, note: 'Play 59' }]]);
      await search().press('Escape');
      assert.equal(await search().inputValue(), '');
      await press(more);
      assert.equal(await rows.count(), 160);
      await press(more);
      assert.equal(await rows.count(), 180);
      assert.equal(await more.count(), 0);
      assert.deepEqual(scanned, []);
    });

    test('Events indexes real round files lazily and opens the correct filtered streak with its lead-in', async () => {
      await start();
      await search().fill('Rival1');
      assert.equal(await panel.locator('.card').count(), 1);
      assert.deepEqual(scanned, []);
      await tab('Events');
      await shown(panel.locator('.moment').filter({ hasText: '2-kill streak' }));
      await panel.locator('.list .caption').filter({ hasText: 'Scanning' }).waitFor({ state: 'hidden', timeout: 5000 });
      assert.deepEqual(scanned, data.keys.slice().reverse());
      const rows = panel.locator('.moment');
      assert.equal(await rows.count(), 2);
      await press(panel.getByRole('button', { name: 'Kill streak counts' }));
      const checks = panel.locator('.amounts [role=checkbox]');
      assert.deepEqual(await checks.allTextContents(), ['All counts', '2 kills', '3 kills']);
      await press(checks.last());
      assert.equal(await checks.first().getAttribute('aria-checked'), 'mixed');
      assert.match(await rows.textContent(), /2-kill streak.*0:01/);
      await press(rows);
      await page.evaluate(() => window.lastRequest);
      assert.deepEqual(opened, [[data.keys[1], { at: 127000, id: '-2147483647,-1' }]]);
      await tab('Library');
      assert.equal(await search().inputValue(), 'Rival1');
      await tab('Events');
      assert.equal(await rows.count(), 1);
      assert.equal(scanned.length, 3);
    });
  });

  // Keep the game account, category, score line and the presence of a recording
  // independent. A record without a file still counts, but cannot open a replay.
  async function statistics() {
    const page = getPage();
    await page.evaluate(() => {
      const game = (key, day, result, score, kills, deaths, cr, extra = {}) => {
        const start = new Date(2026, 11, day, 12).getTime();
        const team = result === 'dm' ? null : 'TEAM_A';
        return { key, start, end: start + 90000, acc: 'a1', mm: true, map: 'Island',
          mode: team ? 'CTF' : 'DM', result, players: [
            { me: true, name: 'Ace', team, score, kills, deaths, cr },
            { name: 'Ally', team }, { name: 'Rival', team: 'TEAM_B' },
          ], ...extra };
      };
      const games = [
        game('win', 1, 'win', 300, 6, 2, 20, { my: { dealt: 880 } }),
        game('draw', 2, 'draw', 0, 0, 0, undefined, { my: { healed: 55 } }),
        game('loss', 3, 'loss', 150, 3, 1, 0, { map: 'Sandbox' }),
        game('dm', 4, 'dm', 350, 7, 5, 80, { mm: false, formatName: 'Solo' }),
        game('left', 5, 'left', 999, 99, 99, 999, { mm: false, formatName: 'Training' }),
        game('other', 6, 'win', 999, 99, 99, 999, { acc: 'b2' }),
        game('spectator', 7, 'win', 999, 99, 99, 999, { players: [{ name: 'Rival' }] }),
      ];
      ui.hud._accMe = { key: 'a1' };
      ui.settings.histShowZero = false;
      window.highlights = [];
      ui.ipcRenderer.invoke = async (ch, ...args) => {
        if (ch === 'tk:history-get') return games;
        if (ch === 'tk:replay-keys') return ['win', 'draw', 'other'];
        if (ch === 'tk:replay-play') {
          window.highlights.push(args);
          if (window.highlights.length === 1) throw new Error('Window closed');
          return '';
        }
        return [];
      };
      ui.openHistory();
    });
    await shown(page.locator('.tkh-card').first());
    await press(page.locator('[data-tk-stats]'));
    const report = page.locator('.tkh-report');
    await shown(report);
    const category = async name => {
      await press(page.locator('[data-tk-pop=cat]'));
      await press(page.locator('[data-cat="' + name + '"]'));
    };
    return { page, report, category };
  }

  test('Statistics separates accounts, categories, team outcomes and teammates', async () => {
    const { page, report, category } = await statistics();
    const values = () => report.locator('.metrics strong').allTextContents();
    assert.deepEqual(await values(), ['4', '33%', '6:00', '2.00', '100', '200']);
    assert.deepEqual(await report.locator('.legend span').allTextContents(), ['Won 1', 'Drew 1', 'Lost 1']);
    await category('Matchmaking');
    assert.deepEqual(await values(), ['3', '33%', '4:30', '3.00', '20', '150']);
    const breakdown = report.locator('section').filter({ hasText: 'Breakdown' });
    const rows = breakdown.locator('tbody tr');
    const first = () => rows.first().locator('th,td').allTextContents();
    assert.deepEqual(await breakdown.locator('.switches button').allTextContents(), ['Maps', 'Modes', 'Teammates']);
    assert.equal(await breakdown.locator('[aria-pressed=true]').textContent(), 'Maps');
    assert.equal(await rows.count(), 2);
    assert.deepEqual(await first(), ['Island', '2', '150', '50%', '1 / 2', '3.00']);
    await press(breakdown.getByText('Modes', { exact: true }));
    assert.deepEqual(await first(), ['CTF', '3', '150', '33%', '1 / 3', '3.00']);
    await press(breakdown.getByText('Teammates', { exact: true }));
    assert.deepEqual(await first(), ['Ally', '3', '150', '33%', '1 / 3', '3.00']);
    await category('Solo');
    assert.deepEqual(await values(), ['1', '—', '1:30', '1.40', '80', '350']);
    assert.match(await report.locator('.teamRate').textContent(), /No team matches/);
    assert.equal(await report.locator('.trend button.missing').count(), 1);
    assert.match(await report.locator('.graphReadout').textContent(), /No team matches/);
    assert.deepEqual(await first(), ['Island', '1', '350', '—', '—', '1.40']);
    assert.equal(await breakdown.getByText('Teammates').count(), 0);
    await category('Training');
    assert.match(await report.textContent(), /No completed matches/);
    assert.equal(await report.locator('.trend, article').count(), 0);
    await category('');
    assert.equal(await page.locator('.trend button').count(), 4);
  });

  test('Statistics sorts counts and ratios independently and keeps the selected order when filtering', async () => {
    const page = getPage();
    await page.evaluate(() => {
      const games = [];
      function add(map, n, wins, score, kills, deaths, solo = false) {
        for (let i = 0; i < n; i++) {
          const start = Date.UTC(2026, 11, 1, 0, games.length);
          const team = solo ? null : 'TEAM_A';
          games.push({ key:String(start), start, end:start + 1000, map, mode:solo ? 'DM' : 'CTF',
            result:solo ? 'dm' : i < wins ? 'win' : 'loss',
            players:[{ me:true, name:'Me', team, score, kills, deaths }, { name:'Ally ' + map, team }] });
        }
      }
      add('A', 17, 12, 300, 2, 1);
      add('B', 5, 5, 500, 1, 1);
      add('C', 18, 3, 100, 4, 1);
      add('Solo', 1, 0, 200, 8, 0, true);
      ui.ipcRenderer.invoke = async key => key === 'tk:history-get' ? games : [];
      ui.openHistory();
    });
    await press(page.locator('[data-tk-stats]'));
    const box = page.locator('.breakdown');
    const names = () => box.locator('tbody th').allTextContents();
    const sort = key => press(box.locator('thead').getByRole('button', { name:key, exact:true }));
    assert.deepEqual(await names(), ['C', 'A', 'B', 'Solo']);
    assert.deepEqual(await box.locator('tbody tr').nth(1).locator('td').allTextContents(), ['17', '300', '71%', '12 / 17', '2.00']);
    await sort('Matches');
    assert.deepEqual(await names(), ['Solo', 'B', 'A', 'C']);
    assert.equal(await box.locator('[aria-sort=ascending]').textContent(), 'Matches');
    await sort('Avg score');
    assert.deepEqual(await names(), ['B', 'A', 'Solo', 'C']);
    await sort('Wins');
    assert.deepEqual(await names(), ['A', 'B', 'C', 'Solo']);
    await sort('Wins');
    assert.deepEqual(await names(), ['C', 'B', 'A', 'Solo']);
    await sort('Win rate');
    assert.deepEqual(await names(), ['B', 'A', 'C', 'Solo']);
    await sort('K/D');
    assert.deepEqual(await names(), ['C', 'A', 'B', 'Solo']);
    await sort('K/D');
    assert.deepEqual(await names(), ['B', 'A', 'C', 'Solo']);
    await press(box.getByText('Teammates', { exact:true }));
    assert.deepEqual(await names(), ['Ally B', 'Ally A', 'Ally C']);
    const input = box.getByRole('textbox');
    await input.fill('Ally B');
    await sort('Wins');
    assert.deepEqual(await names(), ['Ally B']);
    await input.fill('');
    assert.deepEqual(await names(), ['Ally A', 'Ally B', 'Ally C']);
    assert.equal(await box.locator('[aria-sort=descending]').textContent(), 'Wins');
  });

  test('Statistics weights win rate by matches, keeps the breakdown steady and searches only teammates', async () => {
    const page = getPage();
    await page.setViewportSize({ width: 1920, height: 1057 });
    await page.evaluate(() => {
      const entries = Array.from({ length: 25 }, (_, i) => {
        // A 24-win day followed by one loss. Monthly win rate must be 96%, not 50%.
        const start = new Date(2026, 11, i ? 23 : 24, 10, i * 10).getTime();
        return { key: 'abc' + i, start, end: start + 300000, result: i ? 'win' : 'loss', mode: 'CTF', map: 'Island',
          players: [{ name: 'Me', team: 'TEAM_A', me: true, score: 100, kills: i ? 3 : 1, deaths: i ? 1 : 3 },
            { name: i === 2 ? 'Night Owl' : 'Raven' + i, team: 'TEAM_A' }, { name: 'Night Rival', team: 'TEAM_B' }] };
      });
      ui.ipcRenderer.invoke = async key => key === 'tk:history-get' ? entries : [];
      ui.openHistory();
    });
    const link = page.locator('.tkh-head .tkh-search input');
    await link.fill('#/battle=abc1');
    await press(page.locator('[data-tk-stats]'));
    const box = page.locator('.breakdown');
    const choose = name => press(box.getByText(name, { exact: true }));
    const size = () => page.evaluate(() => ['.tkh-panel', '.breakdown'].map(sel => {
      const { top, height, width } = document.querySelector(sel).getBoundingClientRect();
      return [top, height, width];
    }));
    const initial = await size();
    const points = page.locator('.trend button');
    assert.equal(await points.count(), 2);
    assert.match(await points.first().getAttribute('aria-label'), /Win rate 100%/);
    assert.match(await points.last().getAttribute('aria-label'), /Win rate 0%/);
    await page.locator('.interval').selectOption('month');
    assert.match(await points.getAttribute('aria-label'), /Win rate 96% \(24 \/ 25\)/);
    assert.deepEqual(await size(), initial);
    await choose('Modes');
    assert.equal(await box.locator('tbody tr').count(), 1);
    assert.deepEqual(await size(), initial);
    await choose('Teammates');
    const search = box.getByRole('textbox', { name: 'Search teammates' });
    await page.keyboard.press('Control+f');
    assert.ok(await search.evaluate(el => el === document.activeElement));
    await page.keyboard.type('nIGHt o');
    assert.deepEqual(await box.locator('tbody th').allTextContents(), ['Night Owl']);
    await search.fill('night rival');
    assert.equal(await box.locator('tbody tr').count(), 0);
    assert.ok(await box.getByText('No matching teammates').isVisible());
    assert.deepEqual(await size(), initial);
    await page.keyboard.press('Escape');
    assert.equal(await box.locator('tbody tr').count(), 25);
    await search.fill('raven12');
    await choose('Maps');
    await choose('Teammates');
    assert.equal(await search.inputValue(), 'raven12');
    await press(box.getByRole('button', { name: 'Clear teammate search' }));
    assert.equal(await search.inputValue(), '');
    assert.deepEqual(await size(), initial);
    await press(page.locator('.tkh-views button').first());
    assert.equal(await link.inputValue(), '#/battle=abc1');
  });

  test('Statistics links each personal record to the right replay and allows retry after an open error', async () => {
    const { page, report, category } = await statistics();
    const records = report.locator('section').filter({ hasText: 'Personal records' });
    const record = label => records.locator('article').filter({ hasText: label });
    const play = label => record(label).getByRole('button', { name: 'Play highlight' });
    assert.equal(await record('Most kills').locator('b').textContent(), '7');
    assert.equal(await play('Most kills').count(), 0);
    assert.equal(await record('Most damage').locator('b').textContent(), '880');
    await press(play('Most damage'));
    assert.equal(await page.locator('.tkh-toast.on').textContent(), 'Could not open replay');
    assert.ok(await play('Most damage').isEnabled());
    await press(play('Most damage'));
    await press(play('Most healing'));
    await category('Matchmaking');
    assert.equal(await record('Most kills').locator('b').textContent(), '6');
    await press(play('Most kills'));
    assert.deepEqual(await page.evaluate(() => window.highlights),
      [['win', true], ['win', true], ['draw', true], ['win', true]]);
  });

  test('Statistics leaves gaps for unavailable values, plots zero rewards and recalculates monthly K/D', async () => {
    const { report } = await statistics();
    const graph = report.locator('.trend'), points = graph.locator('button');
    const chart = report.locator('.switches').first();
    const labels = () => points.evaluateAll(els => els.map(el => el.getAttribute('aria-label')));
    assert.deepEqual(await chart.locator('button').allTextContents(), ['Win rate', 'K/D', 'Battle time', 'Crystals']);
    assert.equal(await chart.locator('[aria-pressed=true]').textContent(), 'Win rate');
    assert.match((await labels())[3], /No team matches/);
    await report.locator('.interval').selectOption('month');
    assert.match((await labels())[0], /Win rate 33% \(1 \/ 3\)/);
    await report.locator('.interval').selectOption('day');
    await press(chart.getByText('Crystals', { exact: true }));
    assert.match((await labels())[1], /Not recorded/);
    assert.match((await labels())[2], /Crystals 0/);
    assert.equal(await graph.locator('button.missing').count(), 1);
    assert.equal((await graph.locator('path').getAttribute('d')).match(/M/g).length, 2);
    // Neither the fill nor the line may bridge the missing second payout.
    const fills = await graph.locator('polygon').evaluateAll(nodes => nodes.map(n => Array.from(n.points, p => p.x)));
    assert.deepEqual(fills, [[5, 5, 7, 7]]);
    await press(chart.getByText('K/D', { exact: true }));
    await points.nth(1).focus();
    assert.match(await report.locator('.graphTip').textContent(), /No deaths \(0 \/ 0\)/);
    await report.locator('.interval').selectOption('month');
    assert.equal(await points.count(), 1);
    assert.match((await labels())[0], /4 matches.*K\/D 2\.00 \(16 \/ 8\)/);
    assert.equal(await report.locator('.graphTip').isVisible(), false);
  });
};
