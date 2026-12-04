// Battle list: link field, Ctrl+C copy link, presets panel (Alt+C). Never joins or creates a battle.
const { expect, poll, check, home, screen, clip } = require('../client.js');

/** On the battle list with the list loaded. */
async function toList(client) {
  const { page } = client;
  await home(client);
  await page.evaluate(() => window.__tkTest.store().cas(window.__tkNav.list()));
  await poll(() => screen(page)).toBe('Lobby.Battles.List');
  await page.evaluate(() => { const s = window.__tkTest.store(); if (!window.__tkNav.loaded(s)) window.__tkNav.request(s); });
  await poll(() => page.evaluate(() => { const s = window.__tkTest.store(); return window.__tkNav.loaded(s) ? window.__tkNav.allBattles(s).length : -1; }),
    { timeout: 30000 }).toBeGreaterThan(1);
}

module.exports = async function battlelist(client) {
  const { page } = client;
  let target = null; // (the hex id of the battle the link field selected)

  await check('battle list: a battle link in its field selects that battle', async () => {
    await toList(client);
    // (a battle of the current tab that isn't selected)
    target = await page.evaluate(() => {
      const s = window.__tkTest.store(), nav = window.__tkNav;
      const b = nav.allBattles(s).find((x) => !nav.selected(s, x.battle));
      return b ? window.__tkTest.hex(b.battle) : null;
    });
    expect(target).toBeTruthy();
    await client.press('f', ['control']);
    const input = page.locator('[data-tk-linkbox] input');
    await expect(input).toBeFocused();
    await input.fill(`https://tankionline.com/play/#/battle=${target}`);
    await client.press('Enter');
    await poll(() => page.evaluate((h) => { const s = window.__tkTest.store(), nav = window.__tkNav; const b = nav.allBattles(s).find((x) => window.__tkTest.hex(x.battle) === h); return !!b && nav.selected(s, b.battle); }, target),
      { timeout: 10000 }).toBe(true);
  });

  await check('battle list: the map and fund columns (header + every row), the maps from the game\'s data', async () => {
    await toList(client);
    const on = await page.evaluate(() => window.__tkTest.settings().listColumns !== false);
    const list = page.locator('.ProBattlesComponentStyle-battlesContainer').first();
    // (only in the list view, not the cards view; and only with the setting on)
    if (!on || !(await list.isVisible().catch(() => false))) return;
    await expect(list.locator('[data-tk-col="map"]').first()).toBeAttached();
    const d = await page.evaluate(() => {
      const box = document.querySelector('.ProBattlesComponentStyle-battlesContainer');
      const cells = (k) => [...box.querySelectorAll(`[data-tk-col="${k}"]:not([data-tk-head])`)];
      const s = window.__tkTest.store(), nav = window.__tkNav;
      const maps = new Set((nav.allBattles(s) || []).map((b) => nav.battleMap(s, b.battle)).filter(Boolean).map(String));
      return { head: ['map', 'fund'].map((k) => !!document.querySelector(`[data-tk-col="${k}"][data-tk-head]`)),
        rows: cells('map').length, fund: cells('fund').length, named: cells('map').filter((c) => maps.has(c.textContent.trim())).length,
        blank: cells('map').filter((c) => !c.textContent.trim()).length };
    });
    expect(d.head, 'header cells map, fund').toEqual([true, true]);
    expect(d.rows, 'rows with a map cell').toBeGreaterThan(0);
    expect(d.fund, 'a fund cell in every row').toBe(d.rows);
    expect(d.blank, 'rows without a map name').toBe(0);
    expect(d.named, 'map names from the game\'s data').toBe(d.rows);
  });

  await check('battle list: Ctrl+C copies the selected battle\'s link (your clipboard is put back)', async () => {
    if (!target) throw new Error('no battle selected by the step before');
    const had = await clip.read(client);
    try {
      await clip.write(client, '');
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await client.press('c', ['control']);
      await poll(() => clip.read(client), { timeout: 5000 }).toMatch(new RegExp(`battle=0*${target}\\b`, 'i'));
    } finally { await clip.write(client, had); }
  });

  await check('battle presets: Alt+C opens the panel with your presets, search filters, Esc closes it', async () => {
    await toList(client);
    const presets = (await page.evaluate(() => window.__tkTest.settings().battlePresets)) || [];
    await client.press('c', ['alt']);
    const panel = page.locator('[data-tk-presets]');
    await expect(panel).toBeVisible();
    const input = panel.locator('.tkp-search input');
    if (presets.length) {
      const name = String(presets[0].label || presets[0].name || '');
      if (name) {
        await expect(panel.locator('.tkp-grid')).toContainText(name);
        await input.fill('zzqqxx-nothing-like-this');
        await expect(panel.locator('.tkp-grid')).not.toContainText(name);
        await input.fill('');
      }
    }
    await input.focus();
    await client.press('Escape'); // (empty search: closes)
    await expect(panel).toHaveCount(0);
    await home(client);
  });
};
