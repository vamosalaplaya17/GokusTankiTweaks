/*
 * Battle presets (his wish 2026-12-04: everything but creating a battle): saved from battle creation, the creation
 * screen's switches (in place, All off / All on), the editor's game data, the presets panel, editing, saving as a new
 * preset, deleting, and a card's click / Enter (held back in test mode: __tkTest.holdCreate records what presetCreate
 * would send; the game's actions are built with api.build and never sent). Lobby only: the creation screen is left
 * without START. His own presets are put back at the end. Test presets: "TKTEST <id>".
 */
const { expect, poll, check, home, screen } = require('../client.js');

const OPT_ROW = '.BattleOptionsSectionComponentStyle-checkBoxSettingsCreateBattle';
const panel = (page) => page.locator('body > [data-tk-presets]');

/** On the battle list with the list loaded. */
async function toList(client) {
  const { page } = client;
  await home(client);
  await page.evaluate(() => window.__tkTest.store().cas(window.__tkNav.list()));
  await poll(() => screen(page)).toBe('Lobby.Battles.List');
  await page.evaluate(() => { const s = window.__tkTest.store(); if (!window.__tkNav.loaded(s)) window.__tkNav.request(s); });
  await poll(() => page.evaluate(() => { const s = window.__tkTest.store(); return window.__tkNav.loaded(s) ? window.__tkNav.allBattles(s).length : -1; }),
    { timeout: 30000 }).toBeGreaterThan(0);
}

/*
 * The creation screen's switches: [{ key, priv, checked, disabled }]. key = the row's text (the game's rows lost their
 * option-name keys in update #850); Private = the first row.
 */
const optState = (page) => page.evaluate((sel) => [...document.querySelectorAll(sel)].map((row, i) => {
  const input = row.querySelector('input[type="checkbox"]');
  const key = row.textContent.trim();
  return { key, priv: i === 0 || /private/i.test(key), checked: !!(input && input.checked), disabled: !input || input.disabled };
}), OPT_ROW);

/** The switches back to `want` (by text), one at a time: the game handles a click with the options as last drawn. */
async function optRestore(page, want) {
  let calm = 0;
  for (let n = 0; n < 40; n++) {
    const at = (await optState(page)).findIndex((o) => { const w = want.find((x) => x.key === o.key); return w && !o.disabled && o.checked !== w.checked; });
    // (done once it held twice, 300 ms apart: the game's redraw can still flip one back)
    if (at < 0) { if (++calm >= 2) return; await page.waitForTimeout(300); continue; }
    calm = 0;
    const was = (await optState(page))[at].checked;
    await page.evaluate(({ sel, i }) => document.querySelectorAll(sel)[i].querySelector('input[type="checkbox"]').click(), { sel: OPT_ROW, i: at });
    await poll(async () => { const s = await optState(page); return s[at] && s[at].checked; }, { timeout: 2000 }).toBe(!was).catch(() => {});
  }
}

/** The test presets in the settings. */
const testPresets = (page) => page.evaluate(() => (window.__tkTest.settings().battlePresets || []).filter((p) => /^TKTEST /.test(p.label)));

/** The presets panel open, filtered to the test presets. */
async function openPanel(client) {
  const { page } = client;
  if (!(await panel(page).count())) await client.press('c', ['alt']);
  await expect(panel(page)).toBeVisible();
  const input = panel(page).locator('.tkp-search input');
  await input.fill('TKTEST');
  return input;
}
/** A card's ✎ (edit) or ✕ (del) pressed: the mouse over the card first (they show on hover). */
async function cardAct(page, label, what, opts) {
  const card = cardOf(page, label);
  await card.hover();
  await card.locator(`[data-${what}]`).click(opts);
}
const cardOf = (page, label) => panel(page).locator('.tkp-card').filter({ has: page.locator(`.tkp-name:text-is("${label}"), .tkp-name-in`) });

module.exports = async function presets(client) {
  const { page } = client;
  // (yours, without test presets a broken run left behind)
  const had = await page.evaluate(() => window.__tkTest.settings().battlePresets || []);
  const mine = had.filter((p) => !/^TKTEST /.test(String(p.label || '')));
  if (mine.length !== had.length) await page.evaluate((list) => window.__tkTest.setPresets(list), mine);
  const id = Date.now().toString(36);
  const NAME = `TKTEST ${id}`;
  let snap = null;
  await page.evaluate(() => window.__tkTest.holdCreate(true));
  try {
    await check('battle creation: the screen read, Save preset there', async () => {
      await toList(client);
      const at = await page.evaluate(() => window.__tkTest.createRect());
      expect(at, 'the create button').toBeTruthy();
      await page.mouse.click(at.x, at.y);
      await expect(page.locator('.BattleOptionsComponentStyle-rightBlock')).toBeVisible({ timeout: 10000 });
      await poll(() => page.evaluate(() => window.__tkTest.presetSnap()), { timeout: 10000 }).toBeTruthy();
      snap = await page.evaluate(() => window.__tkTest.presetSnap());
      for (const k of ['format', 'mode', 'map', 'mapName', 'maxPlayers']) expect(snap[k], `the creation screen read: ${k}`).toBeTruthy();
      expect(Array.isArray(snap.options)).toBe(true);
      await expect(page.locator('body > [data-tk-optall]')).toContainText('Save preset');
    });

    await check('battle creation: a switch flips in place, All off / All on (put back after)', async () => {
      await expect(page.locator('.BattleOptionsComponentStyle-rightBlock')).toBeVisible();
      const links = page.locator('body > [data-tk-optall]');
      await expect(links).toContainText('All on');
      await expect(links).toContainText('All off');
      const before = await optState(page);
      expect(before.length, 'option switches').toBeGreaterThan(2);
      try {
        // a switch flips right there (patch createInline: no "Custom options" view); on its switch: the text doesn't toggle
        const k = before.findIndex((o) => !o.disabled && !o.priv);
        expect(k).toBeGreaterThanOrEqual(0);
        const row = page.locator(OPT_ROW).nth(k);
        await row.scrollIntoViewIfNeeded();
        const bb = await row.boundingBox();
        await row.click({ position: { x: bb.width - 30, y: bb.height / 2 } });
        await poll(async () => { const s = await optState(page); return s[k] && s[k].checked; }).toBe(!before[k].checked);
        await expect(page.locator('.BattleOptionsComponentStyle-rightBlock')).toBeVisible();
        // All off: every switch off (the ones still on are named); All on: every one but Private on
        await links.getByText('All off', { exact: true }).click();
        await poll(async () => (await optState(page)).filter((o) => !o.disabled && o.checked).map((o) => o.key), { timeout: 5000 }).toEqual([]);
        await links.getByText('All on', { exact: true }).click();
        await poll(async () => (await optState(page)).filter((o) => !o.disabled && !o.checked && !o.priv).map((o) => o.key), { timeout: 5000 }).toEqual([]);
        expect((await optState(page)).filter((o) => o.priv && o.checked).map((o) => o.key), 'All on leaves Private off').toEqual([]);
      } finally {
        await optRestore(page, before);
      }
      await poll(async () => (await optState(page)).map((o) => o.checked), { message: 'the switches as they were', timeout: 3000 }).toEqual(before.map((o) => o.checked));
    });

    await check('battle creation: Save preset keeps the screen\'s setup (the same name replaces it)', async () => {
      await expect(page.locator('.BattleOptionsComponentStyle-rightBlock')).toBeVisible();
      // (the switches put back one by one just before: the game can still be taking the last click; wait till it holds still)
      const read = () => page.evaluate(() => JSON.stringify(window.__tkTest.presetSnap()));
      let last = null;
      await poll(async () => { const a = await read(); const same = a === last; last = a; return same; }, { intervals: [300] }).toBe(true);
      snap = JSON.parse(last);
      if (!snap) throw new Error('the creation screen wasn\'t read');
      const links = page.locator('body > [data-tk-optall]');
      // Save preset: name box, Enter keeps it (the screen's setup); the same name again replaces it
      for (let n = 0; n < 2; n++) {
        await links.getByText('Save preset', { exact: true }).click();
        const box = page.locator('body > [data-tk-presetname] input');
        await expect(box).toBeFocused();
        await box.fill(NAME);
        await client.press('Enter');
        await expect(page.locator('body > [data-tk-presetname]')).toHaveCount(0);
      }
      const saved = await testPresets(page);
      expect(saved.map((p) => p.label), 'saved once (the same name replaces)').toEqual([NAME]);
      for (const k of ['format', 'mode', 'map', 'theme', 'mapName', 'maxPlayers', 'timeLimit', 'scoreLimit']) expect(saved[0][k], k).toEqual(snap[k]);
      expect([...saved[0].options].sort()).toEqual([...snap.options].sort());
      await toList(client);
    });

    await check('battle presets: the game\'s data for the editor (modes, maps, limits, ranks, options, types, names, the create actions)', async () => {
      const r = await page.evaluate((name) => {
        const api = window.__tkCreateApi && window.__tkCreateApi();
        const s = window.__tkTest.store();
        const p = (window.__tkTest.settings().battlePresets || []).find((x) => x.label === name);
        if (!api) return { err: 'no __tkCreateApi' };
        if (!p) return { err: 'no test preset' };
        const maps = api.maps(s, p.mode) || [];
        const b = api.build(s, p);
        return {
          modes: api.modes(), formats: api.formats(), maps: maps.length, hasMap: maps.some((m) => m.map === p.map && (m.theme || null) === (p.theme || null)),
          limits: api.limits(s, p), maxPlayers: api.maxPlayers(s, p), teams: api.teams(p), ranks: api.ranks(s, p), rankName: api.rankName(1),
          options: api.options(p, p.options, false), defaultName: api.defaultName(s, p), image: api.image(s, p), mode: p.mode, format: p.format,
          build: typeof b === 'string' ? b : !!(b && b.create && b.after),
        };
      }, NAME);
      expect(r.err).toBeUndefined();
      expect(r.modes).toEqual(expect.arrayContaining(['DM', 'TDM', 'CTF']));
      expect(r.modes).toContain(r.mode);
      expect(r.formats.map((f) => f.id)).toContain(r.format);
      expect(r.maps).toBeGreaterThan(0);
      expect(r.hasMap, 'the preset\'s map among the mode\'s maps').toBe(true);
      expect(r.limits.minPlayers).toBeGreaterThanOrEqual(1);
      expect(r.limits.maxPlayers).toBeGreaterThanOrEqual(r.limits.minPlayers);
      expect(r.limits.maxTime).toBeGreaterThan(0);
      expect(r.limits.maxScore).toBeGreaterThan(0);
      expect(r.maxPlayers).toBe(r.limits.maxPlayers);
      expect(typeof r.teams).toBe('boolean');
      expect(r.ranks.user).toBeGreaterThan(0);
      expect(r.ranks.max).toBeGreaterThanOrEqual(r.ranks.min);
      expect(r.rankName).toBeTruthy();
      expect(r.options.length).toBeGreaterThan(2);
      for (const o of r.options) { expect(o.name).toBeTruthy(); expect(o.label).toBeTruthy(); expect(typeof o.available).toBe('boolean'); }
      expect(r.defaultName).toBeTruthy();
      expect(r.image).toMatch(/^https?:/);
      expect(r.build, 'the game\'s create actions built for the preset').toBe(true);
    });

    await check('battle presets panel: the card, search, arrow keys, rank / type lists', async () => {
      await toList(client);
      const input = await openPanel(client);
      await expect(cardOf(page, NAME)).toHaveCount(1);
      await expect(panel(page).locator('.tkp-card')).toHaveCount(1);
      await input.fill(`TKTEST ${id} zzqqxx`);
      await expect(panel(page).locator('.tkp-card')).toHaveCount(0);
      await expect(panel(page).locator('.tkp-empty')).toContainText('No preset matches');
      await input.fill('');
      const all = (await page.evaluate(() => window.__tkTest.settings().battlePresets || [])).length;
      await expect(panel(page).locator('.tkp-card')).toHaveCount(all);
      if (all > 1) {
        await expect(panel(page).locator('.tkp-card').nth(0)).toHaveClass(/tkp-sel/);
        await client.press('ArrowDown');
        await expect(panel(page).locator('.tkp-card').nth(1)).toHaveClass(/tkp-sel/);
        await client.press('ArrowUp');
        await expect(panel(page).locator('.tkp-card').nth(0)).toHaveClass(/tkp-sel/);
      }
      await input.fill('TKTEST');
      await cardAct(page, NAME, 'edit');
      const ed = panel(page).locator('.tkp-edit');
      await expect(ed).toBeVisible();
      await expect(cardOf(page, NAME).locator('.tkp-name-in')).toHaveValue(NAME);
      // rank list (min: your rank and below), closed again by Esc (the panel stays)
      const minBtn = ed.locator('.tkp-rank[data-r="min"]');
      if (await minBtn.count()) {
        await minBtn.click();
        await expect(panel(page).locator('.tkp-rlist > div').first()).toBeVisible();
        await client.press('Escape');
        await expect(panel(page).locator('.tkp-rlist')).toHaveCount(0);
        await expect(panel(page)).toBeVisible();
      }
      // type list: every FORMAT card
      const typeBtn = ed.locator('.tkp-type');
      if (await typeBtn.count()) {
        const n = await page.evaluate(() => window.__tkCreateApi().formats().length);
        await typeBtn.click();
        await expect(panel(page).locator('.tkp-rlist > div')).toHaveCount(n);
        await typeBtn.click();
        await expect(panel(page).locator('.tkp-rlist')).toHaveCount(0);
      }
      await ed.locator('.tkp-cancel').click();
      await expect(ed).toHaveCount(0);
    });

    await check('battle presets editor: mode, map search, limits by the game\'s rules, an option, Save', async () => {
      await openPanel(client);
      await cardAct(page, NAME, 'edit');
      const ed = panel(page).locator('.tkp-edit');
      await expect(ed).toBeVisible();
      const old = (await testPresets(page))[0];
      // another mode (DM if it isn't already: no teams, a players field)
      const mode = old.mode === 'DM' ? 'TDM' : 'DM';
      await ed.locator(`.tkp-mb[data-m="${mode}"]`).click();
      await expect(ed.locator(`.tkp-mb[data-m="${mode}"]`)).toHaveClass(/\bon\b/);
      // a map from the list by its search, Enter picks it
      await ed.locator('.tkp-map').click();
      const list = panel(page).locator('.tkp-mlist');
      await expect(list).toBeVisible();
      const rows = list.locator(':scope > div:not(.tkp-ls):not(.tkp-none)');
      const names = (await rows.allInnerTexts()).map((t) => t.trim()).filter(Boolean);
      expect(names.length, 'maps for the mode').toBeGreaterThan(0);
      const pick = names.find((n) => n !== old.mapName) || names[0];
      await list.locator('.tkp-ls input').fill(pick);
      await expect(rows.filter({ hasText: pick }).first()).toBeVisible();
      await client.press('Enter');
      await expect(list).toHaveCount(0);
      await expect(ed.locator('.tkp-map')).toContainText(pick);
      // players: too many = the map's most; minutes and score both empty = refused
      const [, players, minutes, score] = await ed.locator('input').all();
      // (while typing already: 999 never stands there)
      await players.fill('');
      await players.pressSequentially('999');
      const typed = await players.inputValue();
      await players.blur();
      const most = parseInt(await players.inputValue(), 10);
      expect(typed, 'too many players: the most at once').toBe(String(most));
      expect(most).toBeGreaterThan(0);
      expect(most).toBeLessThan(999);
      await minutes.fill('');
      await score.fill('');
      await ed.locator('.tkp-save').click();
      await expect(panel(page).locator('.tkp-msg')).toContainText('both be ∞');
      await minutes.fill('999');
      await minutes.blur();
      const maxTime = parseInt(await minutes.inputValue(), 10);
      await minutes.fill('7');
      // an option switched
      const opt = ed.locator('.tkp-opt:not(.tkp-off)').first();
      await opt.click();
      await ed.locator('.tkp-save').click();
      await expect(ed).toHaveCount(0);
      const now = (await testPresets(page))[0];
      expect(now.mode).toBe(mode);
      expect(now.mapName).toBe(pick);
      expect(now.timeLimit).toBe('7');
      expect(now.maxPlayers).toBe(String(most));
      const lim = await page.evaluate((p) => window.__tkCreateApi().limits(window.__tkTest.store(), p), now);
      expect(most, 'players = the map\'s most (per team in team modes)').toBe(lim.maxPlayers);
      expect(maxTime, 'minutes = the mode\'s most').toBe(Math.min(999, lim.maxTime));
      expect(JSON.stringify([...now.options].sort()), 'an option changed').not.toBe(JSON.stringify([...old.options].sort()));
    });

    await check('battle presets: + saves a copy, names stay unique, Delete? then gone, Shift+click at once', async () => {
      await openPanel(client);
      await cardAct(page, NAME, 'edit');
      let ed = panel(page).locator('.tkp-edit');
      // (0.3.0: Back and Esc from "+" keep what you had changed)
      const mins = ed.locator('input').nth(2);
      const was = await mins.inputValue();
      for (const how of ['Back', 'Esc']) {
        await mins.fill(how === 'Back' ? '9' : '11');
        await ed.locator('.tkp-plus').click();
        await expect(ed.locator('.tkp-btns input')).toBeFocused();
        if (how === 'Back') await ed.locator('.tkp-btns .tkp-cancel').click(); else await client.press('Escape');
        await expect(ed.locator('.tkp-plus')).toBeVisible();
        await expect(mins, `${how}: the changed minutes`).toHaveValue(how === 'Back' ? '9' : '11');
      }
      await mins.fill(was);
      await ed.locator('.tkp-plus').click();
      const nn = ed.locator('.tkp-btns input');
      await expect(nn).toHaveValue(`${NAME} (2)`);
      await ed.locator('.tkp-btns .tkp-save').click();
      await poll(async () => (await testPresets(page)).map((p) => p.label).sort()).toEqual([NAME, `${NAME} (2)`]);
      await expect(panel(page).locator('.tkp-card')).toHaveCount(2);
      // the copy renamed to the first one's name: Save greyed, a press says so
      const COPY = `${NAME} (2)`;
      await cardAct(page, COPY, 'edit');
      ed = panel(page).locator('.tkp-edit');
      const title = panel(page).locator('.tkp-name-in');
      await title.fill(NAME);
      await expect(ed.locator('.tkp-save')).toHaveClass(/tkp-dis/);
      await ed.locator('.tkp-save').click();
      await expect(page.locator('.tkp-why.bad')).toContainText('already taken');
      await title.fill(`${NAME} b`);
      await expect(ed.locator('.tkp-save')).not.toHaveClass(/tkp-dis/);
      await ed.locator('.tkp-cancel').click();
      expect((await testPresets(page)).map((p) => p.label).sort(), 'Cancel kept the name').toEqual([NAME, COPY]);
      // delete: first press asks, the second deletes; Shift+click at once
      await cardAct(page, COPY, 'del');
      await expect(cardOf(page, COPY).locator('[data-del]')).toHaveText('Delete?');
      await cardAct(page, COPY, 'del');
      await poll(async () => (await testPresets(page)).map((p) => p.label)).toEqual([NAME]);
      await cardAct(page, NAME, 'del', { modifiers: ['Shift'] });
      await poll(async () => (await testPresets(page)).length).toBe(0);
      await expect(panel(page).locator('.tkp-empty')).toBeVisible();
      await client.press('Escape'); // (clears the search)
      await client.press('Escape'); // (closes)
      await expect(panel(page)).toHaveCount(0);
    });

    await check('battle presets: a card\'s click and Enter create its battle (held back: the setup checked, no battle)', async () => {
      // a preset whose numbers no longer fit (too many players, too long): the battle gets the game's limits
      const p = await page.evaluate((name) => {
        const api = window.__tkCreateApi(), s = window.__tkTest.store();
        const mode = api.modes().includes('CTF') ? 'CTF' : api.modes()[0];
        const m = api.maps(s, mode)[0];
        const f = api.formats()[0];
        const q = { label: name, format: f.id, formatName: f.name, mode, map: m.map, theme: m.theme, mapName: m.name, name: '',
          maxPlayers: '999', timeLimit: '9999', scoreLimit: '∞', options: [], saved: Date.now() };
        window.__tkTest.setPresets([...(window.__tkTest.settings().battlePresets || []), q]);
        return { q, lim: api.limits(s, q), rk: api.ranks(s, q) };
      }, `${NAME} c`);
      await toList(client);
      await openPanel(client);
      await expect(panel(page).locator('.tkp-card')).toHaveCount(1);
      // (the card shows what the battle would get, not the saved 999)
      const stats = panel(page).locator('.tkp-card .tkp-stat');
      await expect(stats.nth(0)).toHaveText(new RegExp(`^${p.lim.maxPlayers}(v${p.lim.maxPlayers})?$`));
      await expect(stats.nth(1)).toHaveText(String(p.lim.maxTime));
      await panel(page).locator('.tkp-card').first().click();
      await expect(panel(page)).toHaveCount(0);
      let made = await page.evaluate(() => window.__tkTest.creates());
      expect(made.length, 'one battle asked for').toBe(1);
      expect(made[0].label).toBe(`${NAME} c`);
      expect(made[0].map).toBe(p.q.map);
      expect(made[0].maxPlayers).toBe(String(p.lim.maxPlayers));
      expect(made[0].timeLimit).toBe(String(p.lim.maxTime));
      expect(made[0].minRank).toBeLessThanOrEqual(p.rk.user);
      expect(made[0].maxRank).toBeGreaterThanOrEqual(p.rk.user);
      expect(await page.evaluate((q) => { const b = window.__tkCreateApi().build(window.__tkTest.store(), q); return typeof b === 'string' ? b : !!(b && b.create); }, made[0]),
        'the game\'s create actions built').toBe(true);
      // Enter in the search: the selected (first found) one, once
      await openPanel(client);
      await client.press('Enter');
      await expect(panel(page)).toHaveCount(0);
      made = await page.evaluate(() => window.__tkTest.creates());
      expect(made.length, 'Enter asked for one more').toBe(2);
      expect(made[1].label).toBe(`${NAME} c`);
      expect(await screen(page), 'still on the battle list (no battle)').toBe('Lobby.Battles.List');
    });
  } finally {
    await page.evaluate((list) => { window.__tkTest.holdCreate(false); window.__tkTest.setPresets(list); }, mine).catch(() => {});
    await page.evaluate(() => window.__tkTest.presetsClose()).catch(() => {});
  }
  await check('battle presets: yours as they were', async () => {
    expect(await page.evaluate(() => window.__tkTest.settings().battlePresets || [])).toEqual(mine);
    await home(client);
  });
};
