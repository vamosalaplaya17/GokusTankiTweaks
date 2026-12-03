// Main menu: number keys, battle link field, top bar clock, match history, the account switcher's order, Esc on news.
const { expect, check, home, screen } = require('../client.js');

const free = (page) => page.evaluate(() => window.__tkTest.menuFree());

module.exports = async function menu(client) {
  const { page } = client;

  // (never 1 (quick battle) / 4 (event) / 5 (favourite): those start a matchmaking search)
  await check('number keys: labels on the main menu; 2 = Pro battles, 3 = Modes, with their own labels', async () => {
    await home(client);
    await expect.poll(() => page.locator('[data-tk-playrow] [data-tk-numkey]').count()).toBeGreaterThanOrEqual(4);
    await client.press('2');
    await expect.poll(() => screen(page)).toMatch(/^Lobby\.Battles\.(ProBattles|List)$/);
    if (await screen(page) === 'Lobby.Battles.ProBattles') await expect.poll(() => page.locator('[data-tk-numkey]').count()).toBeGreaterThan(0);
    await home(client);
    await client.press('3');
    await expect.poll(() => screen(page)).toBe('Lobby.Battles.Modes');
    await expect.poll(() => page.locator('[data-tk-numkey]').count()).toBeGreaterThan(0);
    await home(client);
  });

  await check('battle link field: Ctrl+F goes into it, a wrong link is refused, Esc empties it', async () => {
    await home(client);
    await client.press('f', ['control']);
    const input = page.locator('body > [data-tk-menulink] input');
    await expect(input).toBeFocused();
    await input.fill('no link here');
    await client.press('Enter');
    await expect(input).toHaveAttribute('placeholder', 'Not a battle link');
    await expect(input).toHaveValue('');
    await client.press('Escape');
    await expect(input).not.toBeFocused();
    expect(await screen(page)).toBe('Lobby.Home');
  });

  await check('top bar clock: a click opens the world clock, Esc closes it', async () => {
    await home(client);
    const clock = page.locator('[data-tk-clock]').first();
    await expect(clock).toBeVisible();
    await clock.click();
    const world = page.locator('[data-tk-worldclock]:not([data-closing])');
    await expect(world).toBeVisible();
    await client.press('Escape');
    await expect(world).toHaveCount(0);
    expect(await screen(page)).toBe('Lobby.Home');
  });

  await check('match history: the entry opens it with your battles, Esc closes it', async () => {
    await home(client);
    const n = (await page.evaluate(() => window.__tkTest.history())).length;
    await page.locator('[data-tk-histitem]').first().click();
    const win = page.locator('[data-tk-hist]');
    await expect(win).toBeVisible();
    await expect(win.locator('[data-tk-histlist]')).toBeVisible();
    if (n) await expect.poll(() => win.locator('[data-tk-histlist] > *').count(), { message: `${n} saved battles, none shown` }).toBeGreaterThan(0);
    await client.press('Escape');
    await expect(win).toHaveCount(0);
    expect(await free(page)).toBe('ok');
  });

  await check('account switcher: main account first, then your own order (dragged), then by experience points', async () => {
    await home(client);
    const me = await page.evaluate(() => window.__tkTest.me());
    const accounts = await page.evaluate(() => window.__tkTest.accounts());
    if (accounts.length < 2) return;
    await client.press('F2');
    const box = page.locator('[data-tk-acc]');
    await expect(box).toBeVisible();
    const shown = await box.locator('.tka-row .tka-n').evaluateAll((els) => els.map((e) => e.textContent.replace(/^\[[^\]]*\]\s*/, '').trim()));
    await client.press('Escape');
    await expect(box).toBeHidden();
    const main = accounts.find((a) => a.main);
    if (main) expect(shown[0], 'the main account first').toBe(main.name);
    // (yours sorts by the game's number right now, the others by the saved one: compare the others only)
    const others = shown.filter((n) => n !== (main && main.name) && n !== me.name);
    const acc = (n) => accounts.find((x) => x.name === n) || {};
    const score = (n) => (typeof acc(n).score === 'number' ? acc(n).score : -1);
    const place = (n) => (Number.isInteger(acc(n).order) ? acc(n).order : Infinity);
    // (those with a place in it, then the rest by XP)
    const want = others.slice().sort((a, b) => (place(a) - place(b) || 0) || (score(b) - score(a)));
    expect(others, 'order').toEqual(want);
  });

  // (looks only: never clicked, his order stays)
  await check('account switcher: "Reset order" in the main account\'s row exactly while an own order is set', async () => {
    await home(client);
    const accounts = await page.evaluate(() => window.__tkTest.accounts());
    if (!accounts.some((a) => a.main)) return;
    const own = accounts.some((a) => Number.isInteger(a.order));
    await client.press('F2');
    const box = page.locator('[data-tk-acc]');
    await expect(box).toBeVisible();
    const v = await box.evaluate((el) => {
      const rows = [...el.querySelectorAll('.tka-list .tka-row')];
      const main = rows.find((r) => r.querySelector('.tka-star.on'));
      return { inMain: !!(main && main.querySelector('.tka-xpsort')), anywhere: el.querySelectorAll('.tka-xpsort').length };
    });
    await client.press('Escape');
    await expect(box).toBeHidden();
    expect(v, own ? 'the button in the main row' : 'no button without an own order').toEqual(own ? { inMain: true, anywhere: 1 } : { inMain: false, anywhere: 0 });
  });

  // (looks only: the panel asks Spotify what's playing; no button is pressed, the music isn't touched)
  await check('Spotify panel: F9 opens it with your login\'s state, F9 closes it', async () => {
    if ((await page.evaluate(() => window.__tkTest.settings().spotify)) === false) return;
    await home(client);
    await client.press('F9');
    const panel = page.locator('[data-tk-spotify]');
    await expect(panel).toBeVisible();
    // (logged in: a song, "nothing playing" or an error from Spotify; not logged in: the login)
    await expect.poll(() => panel.innerText(), { timeout: 10000 }).toMatch(/\S{3,}/);
    await client.press('F9');
    await expect(panel).toHaveCount(0);
  });

  await check('news: opens from the footer, Esc closes it', async () => {
    await home(client);
    const news = page.locator('.FooterComponentStyle-newsButton').first();
    if (!(await news.isVisible())) return;
    await news.click();
    await expect.poll(() => free(page), { message: 'news over the main menu' }).not.toBe('ok');
    await client.press('Escape');
    await expect.poll(() => free(page)).toBe('ok');
  });
};
