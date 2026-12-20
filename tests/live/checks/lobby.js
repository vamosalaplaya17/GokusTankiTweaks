// Lobby basics: the client on the real game with everything patched, its main parts there and working.
const fs = require('fs');
const path = require('path');
const { expect, poll, check, home, screen } = require('../client.js');

module.exports = async function lobby(client) {
  const { page } = client;
  let replayDir = null; // (F8's replays folder row says where)

  await check('every patch is active on the served game script', async () => {
    const report = await page.evaluate(() => window.__tkTest.patchReport());
    expect(report.length).toBeGreaterThan(50);
    expect(report.filter((r) => !r.ok).map((r) => `${r.id}:${r.matches}`)).toEqual([]);
    // (the page's game names (classes, screens, toString texts) checked on the served script too)
    const names = report.find((r) => r.id === 'gameNames');
    expect(names && names.checked).toBeGreaterThan(100);
  });

  await check('the client times its own work (015-perf): timers labelled, a small share', async () => {
    const r = await page.evaluate(() => window.__tkTest.perf());
    expect(r.top.length).toBeGreaterThan(3);
    expect(r.top.some((i) => i.kind === 'timer' && ['listTick', 'battleExtrasPlace', 'battleTimer'].includes(i.label))).toBe(true);
    expect(r.share).toBeLessThan(5);
  });

  await check('F8 opens the menu with all patches active, Esc closes it', async () => {
    await client.press('F8');
    const status = page.locator('#tk-hud-ui .status').first();
    await expect(status).toContainText(/All patches active \((\d+)\/\1\)/);
    await client.press('Escape');
    await expect(status).toBeHidden();
  });

  await check('F8 replays: Never / Manual / Always, Always\' two switches only with Always, Unlimited, the folder where they are', async () => {
    const ui = page.locator('#tk-hud-ui');
    await client.press('F8');
    const mode = ui.locator('.found .row.choice', { hasText: 'Record battles' }).first();
    let was = null;
    replayDir = null;
    try {
      await ui.locator('.msearch input').fill('replays');
      await expect(mode.locator('.miniseg')).toHaveText(['Never', 'Manual', 'Always']);
      was = await mode.locator('.miniseg.active').textContent();
      const zero = ui.locator('.found .row', { hasText: 'Save battles with score 0' }).first(), left = ui.locator('.found .row', { hasText: 'Save battles you left early' }).first();
      await mode.locator('.miniseg', { hasText: 'Always' }).click();
      await expect(zero).toBeVisible();
      await expect(left).toBeVisible();
      await mode.locator('.miniseg', { hasText: 'Manual' }).click();
      await expect(zero).toBeHidden();
      await expect(left).toBeHidden();
      await poll(() => page.evaluate(() => window.__tkTest.settings().replayMode)).toBe('manual');
      await expect(ui.locator('.found .row.choice', { hasText: 'Keep at most' }).first().locator('.miniseg').last()).toHaveText('Unlimited');
      await expect(ui.locator('.found .row.choice', { hasText: 'Folder' }).first().locator('.tk-path')).toContainText(/\S/);
      replayDir = await ui.locator('.found .row.choice', { hasText: 'Folder' }).first().locator('.tk-path').textContent();
    } finally {
      if (was) await mode.locator('.miniseg', { hasText: was }).click(); // (as it was)
      await ui.locator('.msearch input').fill(''); // (Esc would empty the search first)
      await client.press('Escape');
      await expect(ui.locator('.status').first()).toBeHidden();
    }
  });

  // (Manual: a recording nobody answered yet. A made-up one in the replays folder, its battle in no match history; Discard only: nothing of it stays)
  await check('replays, Manual: the notice in the lobby asks about a recording that waits; Discard throws it away', async () => {
    expect(replayDir, 'the folder from F8').toBeTruthy();
    expect(path.resolve(replayDir)).toBe(path.join(client.replayRoot, 'replays'));
    const file = path.join(replayDir, '7aaaaaaaaaaaaaa1-1700000000000.tkpending');
    fs.mkdirSync(replayDir, { recursive: true });
    fs.writeFileSync(file, 'test');
    try {
      await home(client);
      await client.app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('tk:replay-pending'); });
      const note = page.locator('[data-tk-keepnote]');
      await expect(note).toBeVisible();
      await expect(note.locator('.t')).toHaveText('Keep the replay?');
      await note.locator('[data-a="drop"]').click();
      await expect(note).toHaveCount(0);
      await poll(() => fs.existsSync(file)).toBe(false);
    } finally { fs.rmSync(file, { force: true }); }
  });

  await check('main menu: TWEAKED plank, quick buttons, match history entry', async () => {
    await home(client);
    for (const sel of ['[data-tk-plank]', '[data-tk-quickrow]', '[data-tk-histitem]']) await expect(page.locator(sel).first(), sel).toBeAttached();
  });

  await check('battle list: loads, strip + presets button, arrow down selects another battle', async () => {
    await home(client);
    await page.evaluate(() => window.__tkTest.store().cas(window.__tkNav.list()));
    await poll(() => screen(page)).toBe('Lobby.Battles.List');
    // (opening the screen alone doesn't ask the server for the list; the client asks with the game's own request)
    await page.evaluate(() => { const s = window.__tkTest.store(); if (!window.__tkNav.loaded(s)) window.__tkNav.request(s); });
    await poll(() => page.evaluate(() => { const s = window.__tkTest.store(); return window.__tkNav.loaded(s) ? window.__tkNav.allBattles(s).length : -1; }),
      { timeout: 30000, message: 'battle list loaded with battles' }).toBeGreaterThan(0);
    await expect(page.locator('[data-tk-lfstrip]').first()).toBeAttached();
    await expect(page.locator('[data-tk-presetbtn]').first()).toBeAttached();
    // (the selected battle's place in the list; nav.selected(store, id) only compares)
    const sel = () => page.evaluate(() => { const s = window.__tkTest.store(), nav = window.__tkNav; return nav.allBattles(s).findIndex((b) => nav.selected(s, b.battle)); });
    const before = await sel();
    await client.press('Down');
    await poll(sel).not.toBe(before);
  });

  await check('battle list strip: match history, garage, friends, clan; M the match history, G opens the garage, back = the battle list', async () => {
    const strip = page.locator('[data-tk-lfstrip]').first();
    const shown = () => page.evaluate(() => [...document.querySelectorAll('[data-tk-lfstrip] > ul > li')].filter((l) => !l.hasAttribute('data-tk-lfhide'))
      .map((l) => (l.getAttribute('data-tk-lfown') || (/(news|chat|friend|clan)Button/.exec(l.outerHTML) || [])[1])));
    await poll(async () => (await shown()).slice(0, 3)).toEqual(['history', 'garage', 'friend']);
    expect((await shown()).filter((x) => x === 'news' || x === 'chat')).toEqual([]);
    await expect(strip.locator('[data-tk-lfown="garage"] [data-tk-fkey]')).toHaveText('G');
    const mask = await page.evaluate(() => [...document.querySelectorAll('[data-tk-lfown="garage"] *')].map((x) => getComputedStyle(x).maskImage).find((m) => m && m !== 'none'));
    expect(mask).toContain('iconLobbyMenuGarage');
    const back = async () => {
      await page.evaluate(() => window.__tkTest.store().cas(window.__tkNav.back()));
      await poll(() => screen(page)).toBe('Lobby.Battles.List');
      await page.waitForTimeout(1200); // (the game can step on to the main menu: the list comes back)
      await poll(() => screen(page)).toBe('Lobby.Battles.List');
    };
    await strip.locator('[data-tk-lftab]').click();
    await page.waitForTimeout(400);
    // the match history: its button, M closes and opens it, Esc
    const hist = page.locator('[data-tk-hist]:not([data-closing])');
    await expect(strip.locator('[data-tk-lfown="history"] [data-tk-fkey]')).toHaveText('M');
    await strip.locator('[data-tk-lfown="history"]').click();
    await expect(hist).toBeVisible();
    await client.press('m');
    await expect(hist).toHaveCount(0);
    await client.press('m');
    await expect(hist).toBeVisible();
    await client.press('Escape');
    await expect(hist).toHaveCount(0);
    expect(await screen(page)).toBe('Lobby.Battles.List');
    // (pressed as long as a hand does)
    await strip.locator('[data-tk-lfown="garage"]').hover();
    await strip.locator('[data-tk-lfown="garage"]').click({ delay: 250 });
    await poll(() => screen(page), { timeout: 30000 }).toBe('Garage');
    await back();
    await expect(page.locator('[data-tk-lfstrip][data-ok] [data-tk-lfown="garage"]').first()).toBeAttached();
    for (let i = 0; i < 6; i++) { // (more than once: the game's two steps back fell into one frame only now and then)
      await client.press('g');
      await poll(() => screen(page)).toBe('Garage');
      await back();
    }
  });

  // (the game data the client reads through __tkNav: after a game update these returned empty while their patch said ok)
  await check('game data: you, the battle list\'s battles and players, a player\'s battle with its map and mode', async () => {
    const d = await page.evaluate(() => {
      const s = window.__tkTest.store(), nav = window.__tkNav;
      const me = nav.me(s), all = nav.allBattles(s) || [], st = nav.battleStats(s);
      const info = st && st.sample != null ? nav.battleOf(s, st.sample) : null;
      const plain = (o) => o && Object.fromEntries(Object.entries(o).filter(([, v]) => v == null || typeof v !== 'object').map(([k, v]) => [k, v]));
      return {
        me: plain(me), battles: all.length, typed: all.filter((b) => b.battle != null && b.formatName).length,
        stats: plain(st), info: plain(info), inList: !!info && nav.hasBattle(s, info.battle),
        mapOf: info ? nav.battleMap(s, info.battle) : null, friendBattles: Array.isArray(nav.friendBattles(s)), friendTeams: Array.isArray(nav.friendTeams(s)),
        modes: window.__tkCreateApi ? window.__tkCreateApi().modes() : [],
        pics: window.__tkCreateApi && window.__tkCreateApi().pics ? window.__tkCreateApi().pics(s) : [],
        listedMaps: [...new Set(all.map((b) => nav.battleMap(s, b.battle)).filter(Boolean))],
      };
    });
    expect(d.me && d.me.name, 'your name').toBeTruthy();
    expect(d.me.rank, 'your rank').toBeGreaterThan(0);
    expect(d.battles).toBeGreaterThan(0);
    expect(d.typed, 'battles with their type').toBe(d.battles);
    expect(d.stats.loaded).toBe(true);
    expect(d.stats.players, 'players in the listed battles').toBeGreaterThan(0);
    expect(d.info, 'a listed player\'s battle').toBeTruthy();
    expect(d.info.name, 'its name').toBeTruthy();
    expect(d.info.map, 'its map').toBeTruthy();
    expect(d.modes, 'its mode').toContain(d.info.mode);
    expect(d.inList).toBe(true);
    expect(d.mapOf).toBe(d.info.map);
    expect(d.friendBattles && d.friendTeams, 'friends\' battles / teams (lists, maybe empty)').toBe(true);
    // (the replay manager's cards: each map's picture, only the game's own pictures (replay-shelf.js PIC))
    const { PIC } = require('../../../src/replay-shelf.js'), good = d.pics.filter((p) => p.name && PIC.test(String(p.url)));
    expect(d.pics.length, 'the maps and their pictures').toBeGreaterThan(10);
    expect(good.length, `pictures the replay window may load: ${JSON.stringify(d.pics.filter((p) => !PIC.test(String(p.url))).slice(0, 3))}`).toBeGreaterThan(d.pics.length * 0.9);
    expect(d.pics.map((p) => p.name), 'the listed battle\'s map among them').toContain(d.info.map);
    const named = new Set(good.map((p) => p.name));
    expect(d.listedMaps.filter((m) => !named.has(m)), 'every map of the battle list has a picture (also maps nobody can create a battle on)').toEqual([]);
  });

  await check('account switcher: F2 opens it with every saved account, Esc closes it', async () => {
    await home(client);
    const accounts = await page.evaluate(() => window.__tkTest.accounts());
    if (!accounts.length) return;
    await client.press('F2');
    const box = page.locator('[data-tk-acc]');
    await expect(box).toBeVisible();
    await expect(box.locator('.tka-row')).toHaveCount(accounts.length);
    await client.press('Escape');
    await expect(box).toBeHidden();
  });

  await check('main menu: G opens the garage, back = the main menu', async () => {
    await home(client);
    await poll(() => page.evaluate(() => window.__tkTest.menuFree())).toBe('ok');
    await client.press('g');
    await poll(() => screen(page), { timeout: 30000 }).toBe('Garage');
    await page.evaluate(() => window.__tkTest.store().cas(window.__tkNav.back()));
    await poll(() => screen(page)).toBe('Lobby.Home');
  });

  await check('friends list: F opens it, rows show and are remembered (friendsLive), Esc closes it', async () => {
    await home(client);
    const why = await page.evaluate(() => window.__tkTest.friendsKeyWhy());
    expect(why, 'the friends key may act on the main menu').toBe('ok');
    await client.press('F');
    await poll(() => screen(page)).toMatch(/^Lobby\.Friends\./);
    await expect(page.locator('.FriendListComponentStyle-blockOnline').first()).toBeVisible();
    await poll(() => page.evaluate(() => window.__tkTest.friendSeen().length)).toBeGreaterThan(0);
    await client.press('Escape');
    await poll(() => screen(page)).toBe('Lobby.Home');
  });
};
