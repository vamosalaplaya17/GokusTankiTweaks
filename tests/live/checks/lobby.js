// Lobby basics: the client on the real game with everything patched, its main parts there and working.
const { expect, poll, check, home, screen } = require('../client.js');

module.exports = async function lobby(client) {
  const { page } = client;

  await check('every patch is active on the served game script', async () => {
    const report = await page.evaluate(() => window.__tkTest.patchReport());
    expect(report.length).toBeGreaterThan(50);
    expect(report.filter((r) => !r.ok).map((r) => `${r.id}:${r.matches}`)).toEqual([]);
  });

  await check('F8 opens the menu with all patches active, Esc closes it', async () => {
    await client.press('F8');
    const status = page.locator('#tk-hud-ui .status').first();
    await expect(status).toContainText(/All patches active \((\d+)\/\1\)/);
    await client.press('Escape');
    await expect(status).toBeHidden();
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
