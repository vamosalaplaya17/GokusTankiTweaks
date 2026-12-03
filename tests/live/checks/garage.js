// Garage: the client's bar and item search (Ctrl+F). Nothing is bought or equipped.
const { expect, check, home } = require('../client.js');

module.exports = async function garage(client) {
  const { page } = client;

  await check('garage: the bar shows, Ctrl+F searches the garage, Esc closes the suggestions then empties the search', async () => {
    await home(client);
    // (the game's own "go to the garage on this item", with one of your paints: a category view, where the client's bar
    // is; the garage's items come with its first visit: the main menu's GARAGE first (its overview) if none yet)
    const go = () => page.evaluate(() => {
      const s = window.__tkTest.store(), nav = window.__tkNav;
      const items = (nav.garageItems(s) || []).filter((i) => i && i.name && i.item);
      // (the equipped paint: the garage then shows nothing other than what you have on)
      const it = items.find((i) => i.category === 'PAINT' && i.mounted) || items.find((i) => i.mounted);
      if (!it) return null;
      s.cas(nav.garageGo(it.item));
      return String(it.name);
    });
    let name = await go();
    if (!name) {
      await page.locator('.MainScreenComponentStyle-blockMainMenu').getByText(/^garage$/i).first().click();
      await expect.poll(async () => (name = await go()), { timeout: 30000, message: 'garage items after opening the garage' }).toBeTruthy();
    }
    // (the first visit loads the hangar)
    const where = () => page.evaluate(() => [
      `screen ${window.__tkTest.screen()}`,
      `garage ${!!document.querySelector('.GarageCommonStyle-garageContainer')}`,
      `menu ${!!document.querySelector('.GarageMenuComponentStyle-garageMenuContainer')}`,
      `QE ${!!document.querySelector('.GarageMenuComponentStyle-garageMenuContainer .MenuComponentStyle-blockButtonsQECommunity')}`,
      `list ${!!document.querySelector('.ListItemsComponentStyle-itemsListContainer')}`,
      `garageTools ${window.__tkTest.settings().garageTools}`,
    ].join(', '));
    // (from outside the garage the game's action stops at the garage's overview; inside it, it opens the item's category:
    // asked once more after a moment)
    const bar = page.locator('[data-tk-gbar]').first();
    try { await expect(bar).toBeAttached({ timeout: 6000 }); } catch (e) {
      await go();
      try { await expect(bar).toBeAttached({ timeout: 30000 }); } catch (err) { throw new Error(`no garage bar (went to ${name}; ${await where()})`); }
    }
    const input = page.locator('[data-tk-gsearch] input');
    await expect(input).toBeVisible();
    // (the garage may still be building its view and take the focus back: Ctrl+F again then, for up to 10 s; a flaky
    // failure in a full run, 2026-12-03)
    await expect(async () => {
      await client.press('f', ['control']);
      await expect(input).toBeFocused({ timeout: 2000 });
    }).toPass({ timeout: 10000 });
    const want = name || await page.evaluate(() => { const s = window.__tkTest.store(); const i = (window.__tkNav.garageItems(s) || []).find((x) => x.owned && x.name); return i ? String(i.name) : null; });
    expect(want, 'no garage items').toBeTruthy();
    await input.fill(want.slice(0, Math.min(5, want.length)));
    const pane = page.locator('[data-tk-gsuggest]');
    await expect(pane).toBeVisible();
    await expect(pane).toContainText(want);
    // (first Esc: the suggestions go; second: the field empties)
    await client.press('Escape');
    await expect(pane).toHaveCount(0);
    await client.press('Escape');
    await expect(input).toHaveValue('');
    await home(client);
  });
};
