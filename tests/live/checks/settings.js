// The game's settings: profiles in the GAME tab, the Tanki Tweaks key rows in Controls. Looks only: nothing changed.
const { expect, poll, check, home, screen } = require('../client.js');

/** The game's settings screen, through the main menu's SETTINGS item (English game texts). */
async function openSettings(client) {
  const { page } = client;
  await home(client);
  await page.locator('.MainScreenComponentStyle-blockMainMenu').getByText(/^settings$/i).first().click();
  await poll(() => screen(page)).toBe('Lobby.Settings');
}

/** A settings tab by its text (GAME, CONTROLS ...; any case). */
async function tab(page, re) {
  const at = await page.evaluate((src) => {
    const re = new RegExp(src, 'i');
    const el = [...document.querySelectorAll('[class*="Settings"] *')].find((e) => !e.children.length && re.test(e.textContent.trim()) && e.getBoundingClientRect().width > 0);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, re.source);
  if (!at) throw new Error(`no settings tab ${re}`);
  await page.mouse.click(at.x, at.y);
}

module.exports = async function settings(client) {
  const { page } = client;

  await check('settings, GAME tab: the profiles with the one in use', async () => {
    await openSettings(client);
    await tab(page, /^game$/);
    const box = page.locator('[data-tk-profiles]');
    await expect(box).toBeVisible({ timeout: 10000 });
    const v = await page.evaluate(() => window.__tkTest.profList());
    expect(v, 'no profiles for this account').toBeTruthy();
    for (const p of v.list) await expect(box).toContainText(p.name);
  });

  await check('settings, CONTROLS tab: every Tanki Tweaks key row', async () => {
    if (await screen(page) !== 'Lobby.Settings') await openSettings(client);
    await tab(page, /^controls?$/);
    const ids = await page.evaluate(() => window.__tkTest.tweakKeys());
    await poll(() => page.locator('[data-tk-keyrow]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tk-keyrow'))), { timeout: 10000 })
      .toEqual(ids);
  });

  await check('settings: the two HUD options of the game greyed with the i while the custom battle interface is on, free without it', async () => {
    const custom = await page.evaluate(() => window.__tkTest.settings().custom);
    const locked = page.locator('.SettingsComponentStyle-blockContentOptions [data-tk-locked]');
    try {
      for (const on of [false, true]) {
        await page.evaluate((c) => window.__tkTest.setSome({ custom: c }), on);
        await openSettings(client);
        let most = 0;
        for (const t of [/^game$/, /^battle$/, /^graphics$/]) {
          await tab(page, t).catch(() => {});
          await page.waitForTimeout(900);
          most = Math.max(most, await locked.count());
          if (most) { expect(await locked.locator('[data-tk-lockinf]').count()).toBe(most); break; }
        }
        expect(most, on ? 'greyed' : 'free').toBe(on ? 2 : 0);
      }
    } finally { await page.evaluate((c) => window.__tkTest.setSome({ custom: c }), custom); }
  });

  await check('settings over the hangar: the live hangar blurred behind the panel, a click beside it goes back', async () => {
    if ((await page.evaluate(() => window.__tkTest.settings().settingsOverlay)) === false) return;
    await openSettings(client);
    const scr = '#app-root > div:has(.SettingsComponentStyle-blockContentOptions)';
    expect(await page.evaluate((s) => getComputedStyle(document.querySelector(s)).backgroundImage, scr)).toBe('none');
    // (patch keepHangar: the hangar's canvas shown and blurred under the panel; without it the picture of the main menu)
    const hangar = await page.evaluate(() => { const c = document.querySelector('#app-root > canvas:not(#tankPreviewCanvas)'); return !!c && c.classList.contains('-visible'); });
    if (hangar) expect(await page.evaluate((s) => getComputedStyle(document.querySelector(s)).backdropFilter, scr)).toMatch(/blur/);
    else await expect(page.locator('#tk-setbg')).toBeVisible();
    expect(hangar, 'the hangar runs under the settings (patch keepHangar)').toBe(true);
    // (beside the panel, left of it, half way down)
    const box = await page.locator('.SettingsComponentStyle-blockContentOptions').boundingBox();
    await page.mouse.click(Math.max(5, box.x / 2), box.y + box.height / 2);
    await poll(() => screen(page)).toBe('Lobby.Home');
  });

  await check('settings search: "shadow" finds Dynamic shadows, Enter opens Graphics with it lit up', async () => {
    if ((await page.evaluate(() => window.__tkTest.settings().settingsOverlay)) === false) return;
    await openSettings(client);
    const input = page.locator('[data-tk-setsearch] input');
    await input.click();
    // (the tabs not learnt yet are gone through once)
    await poll(() => page.evaluate(() => !document.querySelector('[data-tk-crawl]') && Object.keys(window.__tkTest.settings().settingsIndex || {}).length), { timeout: 10000 }).toBeGreaterThan(5);
    await input.pressSequentially('shadow', { delay: 30 });
    await expect(page.locator('[data-tk-setres] .r').first()).toContainText(/shadow/i);
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-tk-tab="graphics"][class*="activeItemOptions"]')).toBeAttached();
    // (the frame tight around the setting: about the label's height, not a whole block)
    const frame = page.locator('[data-tk-sethit]');
    await expect(frame).toBeAttached();
    const fh = (await frame.boundingBox()).height;
    expect(fh, 'frame height').toBeLessThan(80);
    // (arrow down: the next tab, Sound)
    await client.press('Down');
    await expect(page.locator('[data-tk-tab="sound"][class*="activeItemOptions"]')).toBeAttached();
    await client.press('Up');
    await expect(page.locator('[data-tk-tab="graphics"][class*="activeItemOptions"]')).toBeAttached();
  });

  await check('settings search: focused when the settings open, arrow down = next tab, no second run through the tabs (flash)', async () => {
    if ((await page.evaluate(() => window.__tkTest.settings().settingsOverlay)) === false) return;
    await openSettings(client);
    const input = page.locator('[data-tk-setsearch] input');
    await expect(input).toBeFocused();
    await poll(() => page.evaluate(() => !document.querySelector('[data-tk-crawl]'))).toBe(true);
    const before = await page.evaluate(() => (document.querySelector('[class*="activeItemOptions"][data-tk-tab]') || {}).getAttribute && document.querySelector('[class*="activeItemOptions"][data-tk-tab]').getAttribute('data-tk-tab'));
    await client.press('Down');
    await poll(() => page.evaluate(() => document.querySelector('[class*="activeItemOptions"][data-tk-tab]').getAttribute('data-tk-tab'))).not.toBe(before);
    // (focus again: everything learnt, so no tab is opened behind the scenes)
    const crawled = await page.evaluate(() => new Promise((res) => {
      let seen = false;
      const mo = new MutationObserver(() => { if (document.querySelector('[data-tk-crawl]')) seen = true; });
      mo.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['data-tk-crawl'] });
      const i = document.querySelector('[data-tk-setsearch] input');
      i.blur(); i.focus();
      setTimeout(() => { mo.disconnect(); res(seen); }, 1200);
    }));
    expect(crawled, 'the tabs were gone through again').toBe(false);
    // (Esc in the empty, focused search: closes the settings at once, as the game's own Esc)
    await expect(input).toBeFocused();
    await page.keyboard.press('Escape');
    await poll(() => screen(page)).toBe('Lobby.Home');
  });

  await home(client).catch(() => {});
};
module.exports.tab = tab; // (battle.js: the settings over a battle)
