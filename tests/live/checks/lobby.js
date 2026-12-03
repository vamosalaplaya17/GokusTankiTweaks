// Lobby basics: the client on the real game with everything patched, its main parts there and working.
const { expect, check, home, screen } = require('../client.js');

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
    await expect.poll(() => screen(page)).toBe('Lobby.Battles.List');
    // (opening the screen alone doesn't ask the server for the list; the client asks with the game's own request)
    await page.evaluate(() => { const s = window.__tkTest.store(); if (!window.__tkNav.loaded(s)) window.__tkNav.request(s); });
    await expect.poll(() => page.evaluate(() => { const s = window.__tkTest.store(); return window.__tkNav.loaded(s) ? window.__tkNav.allBattles(s).length : -1; }),
      { timeout: 30000, message: 'battle list loaded with battles' }).toBeGreaterThan(0);
    await expect(page.locator('[data-tk-lfstrip]').first()).toBeAttached();
    await expect(page.locator('[data-tk-presetbtn]').first()).toBeAttached();
    // (the selected battle's place in the list; nav.selected(store, id) only compares)
    const sel = () => page.evaluate(() => { const s = window.__tkTest.store(), nav = window.__tkNav; return nav.allBattles(s).findIndex((b) => nav.selected(s, b.battle)); });
    const before = await sel();
    await client.press('Down');
    await expect.poll(sel).not.toBe(before);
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
    await expect.poll(() => screen(page)).toMatch(/^Lobby\.Friends\./);
    await expect(page.locator('.FriendListComponentStyle-blockOnline').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__tkTest.friendSeen().length)).toBeGreaterThan(0);
    await client.press('Escape');
    await expect.poll(() => screen(page)).toBe('Lobby.Home');
  });
};
