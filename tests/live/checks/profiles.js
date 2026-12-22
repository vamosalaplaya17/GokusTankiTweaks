/*
 * Profiles in the game's settings (GAME tab), through the real box (his wish 2026-12-04: "very thorough"): the list,
 * + New profile, rename, the share panel and its code, paste into a profile, reset, the star, dragging, Delete? /
 * Shift+click, Import code (the page starts again on it) and back to yours by a click on its row (again), Import from
 * main account's box (never imported). Only test profiles ("TKTEST <id> ...") are changed; the game setting used is a
 * made-up one (settings.battle.tktest: the game never reads it). Yours are put back and checked at the end (the one in
 * use, the star, the order, the share ticks, the clipboard); leftovers of a broken run are removed first.
 */
const zlib = require('zlib');
const { expect, poll, check, home, screen, clip, clearPopups } = require('../client.js');

const box = (page) => page.locator('[data-tk-profiles]').first();
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A profile's row by its exact name. */
const row = (page, name) => box(page).locator('.tkp-row', { has: page.locator('.tkp-name', { hasText: new RegExp(`^${reEsc(name)}$`) }) });
const list = (page) => page.evaluate(() => window.__tkTest.profList());
const call = (page, ch, ...a) => page.evaluate(({ ch, a }) => window.__tkTest.profCall(ch, ...a), { ch, a });
const mkCode = (o) => 'TKPROF1.' + zlib.deflateRawSync(Buffer.from(JSON.stringify(o))).toString('base64url');
const readCode = (c) => JSON.parse(zlib.inflateRawSync(Buffer.from(String(c).slice(8), 'base64url')).toString('utf8'));
const TEST = /^TKTEST /;

/** The game's settings, GAME tab, the profiles box filled. */
async function gameTab(client) {
  const { page } = client;
  if (await screen(page) !== 'Lobby.Settings') {
    await home(client);
    await page.locator('.MainScreenComponentStyle-blockMainMenu').getByText(/^settings$/i).first().click();
    await poll(() => screen(page)).toBe('Lobby.Settings');
  }
  const at = await page.evaluate(() => {
    const el = [...document.querySelectorAll('[class*="Settings"] *')].find((e) => !e.children.length && /^game$/i.test(e.textContent.trim()) && e.getBoundingClientRect().width > 0);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (!at) throw new Error('no GAME tab');
  await page.mouse.click(at.x, at.y);
  await expect(box(page)).toBeVisible({ timeout: 10000 });
  const n = (await list(page)).list.length;
  await expect(box(page).locator('.tkp-row')).toHaveCount(n);
}

/** The page started again (marked before the action that restarts it), back in the lobby, ready. */
async function restarted(client) {
  const { page } = client;
  await poll(() => page.evaluate(() => !window.__tkMark).catch(() => false), { timeout: 15000, message: 'the page starts again' }).toBe(true);
  await client.lobbyReady(page);
  await clearPopups(page);
}
const mark = (page) => page.evaluate(() => { window.__tkMark = 1; });

module.exports = async function profiles(client) {
  const { page } = client;
  const id = Date.now().toString(36);
  const A = `TKTEST ${id} a`, B = `TKTEST ${id} b`, I = `TKTEST ${id} imported`;

  // (leftovers of a broken run: away first, yours in use)
  let v = await list(page);
  if (!v) throw new Error('no profiles for this account');
  const left = v.list.find((x) => x.id === v.active && TEST.test(x.name));
  if (left) {
    const mine = v.list.find((x) => x.id === v.main && !TEST.test(x.name)) || v.list.find((x) => !TEST.test(x.name));
    await mark(page);
    await page.evaluate((pid) => window.__tkTest.profSelect(pid), mine.id);
    await restarted(client);
    v = await list(page);
  }
  for (const x of v.list.filter((p) => TEST.test(p.name) && p.id !== v.active)) await call(page, 'tk:prof-delete', x.id);
  const orig = await list(page);
  const origSet = await page.evaluate(() => window.__tkTest.settings());
  const origGame = await page.evaluate(() => window.__tkTest.gamePrefs());
  const shareOff = await page.evaluate(() => localStorage.getItem('tk-share-off'));
  const hadClip = await clip.read(client);
  const ids = {};
  const idOf = async (name) => ((await list(page)).list.find((x) => x.name === name) || {}).id;
  const dark = origSet.darkBg !== false;

  try {
    await check('profiles box: every profile of the account, the one in use marked, its buttons', async () => {
      await gameTab(client);
      const inUse = orig.list.find((x) => x.id === orig.active).name;
      await expect(box(page).locator('.tkp-row.on .tkp-name')).toHaveText(inUse);
      await expect(box(page).locator('.tkp-row.on .tkp-tag')).toHaveText('In use');
      expect(await box(page).locator('.tkp-name').allInnerTexts()).toEqual(orig.list.map((x) => x.name));
      const multi = orig.list.length > 1;
      for (const sel of ['.c-share', '.c-reset', '.c-paste']) await expect(box(page).locator(sel)).toHaveCount(orig.list.length);
      await expect(box(page).locator('.c-del')).toHaveCount(multi ? orig.list.length : 0);
      await expect(box(page).locator('.tkp-star.main')).toHaveCount(multi ? 1 : 0);
      if (multi) await expect(row(page, orig.list.find((x) => x.id === orig.main).name).locator('.tkp-star')).toHaveClass(/main/);
    });

    await check('+ New profile: a copy of the one in use, now in use, no new start; rename by double-click (Enter keeps, Esc drops, a taken name refused)', async () => {
      await gameTab(client);
      await mark(page);
      await box(page).locator('.tkp-big.prime').click();
      await poll(async () => (await list(page)).list.length).toBe(orig.list.length + 1);
      const now = await list(page);
      const made = now.list.at(-1);
      expect(now.active, 'the new one in use').toBe(made.id);
      await expect(box(page).locator('.tkp-note')).toContainText('a copy of the one you had');
      expect(await page.evaluate(() => window.__tkMark), 'no new start').toBe(1);
      expect((await page.evaluate(() => window.__tkTest.settings())).darkBg !== false, 'the same settings').toBe(dark);
      // rename: Enter
      await row(page, made.name).locator('.tkp-name').dblclick();
      const edit = box(page).locator('.tkp-edit');
      await expect(edit).toBeFocused();
      await edit.fill(A);
      await client.press('Enter');
      await expect(row(page, A)).toHaveCount(1);
      ids.A = made.id;
      // Esc: nothing changes
      await row(page, A).locator('.tkp-name').dblclick();
      await box(page).locator('.tkp-edit').fill('should not stay');
      await client.press('Escape');
      await expect(row(page, A)).toHaveCount(1);
      // a name in use (any case)
      const taken = orig.list[0].name;
      await row(page, A).locator('.tkp-name').dblclick();
      await box(page).locator('.tkp-edit').fill(taken.toUpperCase() === taken ? taken.toLowerCase() : taken.toUpperCase());
      await client.press('Enter');
      await expect(box(page).locator('.tkp-note')).toHaveText('A profile has that name already');
      await expect(row(page, A)).toHaveCount(1);
    });

    await check('share: the parts with counts, the code follows the ticks, All off greys Copy code, Copy code copies it (your clipboard put back)', async () => {
      await gameTab(client);
      await row(page, A).locator('.c-share').click();
      const panel = box(page).locator('.tkp-share[data-mode="share"]');
      await expect(panel).toBeVisible();
      await expect(panel.locator('.tkp-sh-head')).toContainText(A);
      await expect(panel.locator('.tkp-sh-part')).toHaveCount(7);
      const labels = await panel.locator('.tkp-sh-part span').allInnerTexts();
      expect(labels.map((x) => x.replace(/ \(.*\)$/, ''))).toEqual(['HUD layouts', 'Tanki Tweaks switches', 'Tanki Tweaks keys', 'Battle presets', 'Game: battle', 'Game: controls', 'Game: sound']);
      const code = panel.locator('.tkp-code.line');
      const copy = panel.locator('.tkp-big', { hasText: /Copy code|Copied/ });
      await panel.locator('.tkp-btn', { hasText: 'All on' }).click();
      await poll(() => code.inputValue()).toMatch(/^TKPROF1\./);
      const all = readCode(await code.inputValue());
      expect(all.name).toBe(A);
      expect(all.parts.length).toBe(7);
      await panel.locator('.tkp-btn', { hasText: 'All off' }).click();
      await expect(copy).toBeDisabled();
      await poll(() => code.inputValue()).toBe('');
      // one part: the code has only it
      await panel.locator('.tkp-sh-part', { hasText: 'Battle presets' }).click();
      await poll(async () => { const c = await code.inputValue(); return c ? readCode(c).parts : null; }).toEqual(['battlePresets']);
      await expect(copy).toBeEnabled();
      await copy.click();
      await expect(copy).toHaveText('Copied ✓');
      expect(await clip.read(client)).toBe(await code.inputValue());
      await panel.locator('.tkp-btn', { hasText: 'All on' }).click();
      // the share button again closes it
      await row(page, A).locator('.c-share').click();
      await expect(panel).toHaveCount(0);
    });

    await check('paste a code into another profile: its settings replaced, its name kept; no code, no Replace', async () => {
      await gameTab(client);
      // (a second test profile in use, so A can be pasted into without a new start)
      await box(page).locator('.tkp-big.prime').click();
      await poll(async () => (await list(page)).list.length).toBe(orig.list.length + 2);
      const made = (await list(page)).list.at(-1);
      await row(page, made.name).locator('.tkp-name').dblclick();
      await box(page).locator('.tkp-edit').fill(B);
      await client.press('Enter');
      await expect(row(page, B)).toHaveCount(1);
      ids.B = made.id;
      await row(page, A).locator('.c-paste').click();
      const panel = box(page).locator('.tkp-share[data-mode="paste"]');
      const area = panel.locator('textarea.tkp-code');
      await expect(area).toBeFocused();
      const go = panel.locator('.tkp-big', { hasText: 'Replace' });
      await area.fill('not a code at all');
      await expect(go).toBeDisabled();
      await area.fill(mkCode({ v: 1, name: 'from the test', parts: ['features', 'gBattle'], client: { darkBg: !dark }, game: { 'settings.battle.tktest': 'yes' } }));
      await expect(go).toBeEnabled();
      await go.click();
      await expect(box(page).locator('.tkp-note')).toHaveText(`"${A}" now has the code's switches, game battle`);
      await expect(row(page, A)).toHaveCount(1);
      const d = readCode(await call(page, 'tk:prof-export', ids.A, ['features', 'gBattle']));
      expect(d.client.darkBg).toBe(!dark);
      expect(d.game).toEqual({ 'settings.battle.tktest': 'yes' });
      expect((await page.evaluate(() => window.__tkTest.settings())).darkBg !== false, 'the one in use untouched').toBe(dark);
    });

    await check('reset another profile: battle / controls / sound ticked to begin with, Sure? first, then back to the defaults (the rest kept)', async () => {
      await gameTab(client);
      await row(page, A).locator('.c-reset').click();
      const panel = box(page).locator('.tkp-share[data-mode="reset"]');
      await expect(panel).toBeVisible();
      const ticked = await panel.locator('.tkp-sh-part').evaluateAll((ls) => ls.filter((l) => l.querySelector('input').checked).map((l) => l.querySelector('input').value));
      expect(ticked).toEqual(['gBattle', 'gControl', 'gAudio']);
      const go = panel.locator('.tkp-big.danger');
      await go.click();
      await expect(go).toHaveText('Sure? Reset');
      await go.click();
      await expect(box(page).locator('.tkp-note')).toHaveText(`"${A}": game battle, game controls, game sound back to the defaults`);
      const d = readCode(await call(page, 'tk:prof-export', ids.A, ['features', 'gBattle']));
      expect(d.game, 'its battle settings gone').toEqual({});
      expect(d.client.darkBg, 'switches not picked: kept').toBe(!dark);
    });

    await check('star and order: the star makes a profile the main one; a row dragged by its grip takes its new place (yours put back)', async () => {
      await gameTab(client);
      await row(page, A).locator('.tkp-star').click();
      await poll(async () => (await list(page)).main).toBe(ids.A);
      await expect(row(page, A).locator('.tkp-star')).toHaveClass(/main/);
      await row(page, orig.list.find((x) => x.id === orig.main).name).locator('.tkp-star').click();
      await poll(async () => (await list(page)).main).toBe(orig.main);
      // B (last) dragged above the first row
      const grip = row(page, B).locator('.tkp-grip');
      const g = await grip.boundingBox(), top = await box(page).locator('.tkp-row').first().boundingBox();
      await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
      await page.mouse.down();
      for (let k = 1; k <= 8; k++) await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2 + (top.y + 2 - g.y - g.height / 2) * k / 8);
      await page.mouse.up();
      await poll(async () => (await list(page)).list[0].id).toBe(ids.B);
      await expect(box(page).locator('.tkp-name').first()).toHaveText(B);
      const back = [...orig.list.map((x) => x.id), ids.A, ids.B];
      await call(page, 'tk:prof-order', back);
      expect((await list(page)).list.map((x) => x.id)).toEqual(back);
    });

    await check('Delete?: the first press asks, the second deletes (not the one in use: no new start)', async () => {
      await gameTab(client);
      await mark(page);
      const del = row(page, A).locator('.c-del');
      await del.click();
      await expect(del).toContainText('Delete?');
      await del.click();
      await expect(row(page, A)).toHaveCount(0);
      expect((await list(page)).list.some((x) => x.id === ids.A)).toBe(false);
      expect(await page.evaluate(() => window.__tkMark), 'no new start').toBe(1);
    });

    await check('Import code: a new profile in use, the page starts again with its settings (switches, the game\'s battle settings, the HUD: yours + a test preset, exactly)', async () => {
      await gameTab(client);
      // (the HUD: your own, as a code of your profile carries it, plus a test HUD preset with moved / sized / hidden
      // elements, a radar and a follow pin, selected and in the wheel: so it can only have come from the code)
      const mine = readCode(await call(page, 'tk:prof-export', orig.active, ['hud'])).client;
      const pid = 'p' + id;
      const hud = {
        ...mine, custom: true, preset: pid, odFormat: mine.odFormat === 'sec' ? 'mmss' : 'sec', toolbar: { x: 0.37, y: 21 },
        presets: { ...(mine.presets || {}), [pid]: { name: `TKTEST ${id} HUD`, base: 'centered', hidden: { fps: true, btnTab: true },
          tab: { tabHide: { device: true }, battleTimer: false, tabSides: true, tabAway: false,
            resultColumns: { sync: false, crystals: false, hidden: { gs: true } } },
          layout: { radar: { tx: 40.5, ty: -12.25, s: 1.3, px: 0.2, py: 0.8, W: 1920, H: 1080, S0: 1 }, score: { tx: -15, ty: 30, s: 0.85 },
            chat: { tx: 5, ty: -60, px: 0.01, py: 0.9, W: 1920, H: 1080, R0: 16, fol: { chatHistory: { x: 18, yb: 880.5, ex: 20, ey: 950 } } } },
          radar: { x: 0.3, y: 0.6, size: 1.2, W: 1920, H: 1080, qx: 12.5, qy: 34.5, S0: 1 } } },
        hudWheel: [...(mine.hudWheel || []).filter((x) => x !== pid), pid],
      };
      await box(page).locator('.tkp-big', { hasText: 'Import code' }).click();
      const panel = box(page).locator('.tkp-share[data-mode="import"]');
      await panel.locator('textarea.tkp-code').fill(mkCode({ v: 1, name: I, parts: ['features', 'gBattle', 'hud'], client: { darkBg: !dark, ...hud }, game: { 'settings.battle.tktest': 'yes' } }));
      await mark(page);
      await panel.locator('.tkp-big', { hasText: 'Import' }).click();
      await restarted(client);
      const now = await list(page);
      expect(now.list.find((x) => x.id === now.active).name).toBe(I);
      ids.I = now.active;
      const set = await page.evaluate(() => window.__tkTest.settings());
      expect(set.darkBg !== false, 'its switches').toBe(!dark);
      expect(await page.evaluate(() => localStorage.getItem('settings.battle.tktest')), 'its game settings in the storage').toBe('yes');
      expect(await page.evaluate(() => !!document.getElementById('tk-darkbg')), 'the page follows').toBe(!dark);
      // the HUD in the page = the code's, key for key (chat / chat history hiding is the game's "Show chat": never kept)
      const want = JSON.parse(JSON.stringify(hud));
      for (const p of Object.values(want.presets)) if (p.hidden) { delete p.hidden.chat; delete p.hidden.chatHistory; }
      for (const k of ['custom', 'preset', 'presets', 'odFormat', 'toolbar', 'hudWheel']) expect(set[k], `HUD: ${k}`).toEqual(want[k]);
      await poll(async () => readCode(await call(page, 'tk:prof-export', now.active, ['hud'])).client, { message: 'the HUD saved in the new profile' }).toEqual(want);
      const names = Object.values(set.presets).map((p) => p.name); // (the page's order)
      // and the F8 menu's Battle HUD page shows it: switched on, the test preset picked, every preset listed, the wheel's marked
      await client.press('F8');
      const ui = page.locator('#tk-hud-ui');
      // (only open in a battle: a stand-in for its HUD)
      await page.evaluate(() => { const d = document.createElement('div'); d.className = 'BattleHudComponentStyle-hudContainer'; d.setAttribute('data-test-hud', ''); document.body.append(d); });
      await ui.locator('.tile', { hasText: 'Battle HUD' }).first().click();
      await expect(ui.locator('.ppick .pname')).toHaveText(`TKTEST ${id} HUD`);
      await ui.locator('.ppick').click();
      await expect(ui.locator('.plist .pitem .pname')).toHaveText(names);
      await expect(ui.locator('.plist .pitem.active .pname')).toHaveText(`TKTEST ${id} HUD`);
      expect(await ui.locator('.plist .pitem').evaluateAll((els) => els.map((e) => (e.querySelector('.pwheel.on') ? 1 : 0))), 'the wheel')
        .toEqual(Object.keys(set.presets).map((k) => (want.hudWheel.includes(k) ? 1 : 0)));
      // (Esc closes the list first, then the menu)
      await poll(async () => { if (await ui.locator('.panel').isVisible()) await client.press('Escape'); return ui.locator('.panel').isVisible(); }).toBe(false);
      await page.evaluate(() => document.querySelectorAll('[data-test-hud]').forEach((e) => e.remove()));
    });

    await check('back to yours by a click on its row: the page starts again with your settings and your game settings exactly as they were', async () => {
      await gameTab(client);
      await mark(page);
      await row(page, orig.list.find((x) => x.id === orig.active).name).locator('.tkp-name').click();
      await restarted(client);
      expect((await list(page)).active).toBe(orig.active);
      const set = await page.evaluate(() => window.__tkTest.settings());
      expect(set.darkBg !== false).toBe(dark);
      for (const k of ['custom', 'preset', 'presets', 'odFormat', 'toolbar', 'hudWheel']) expect(set[k], `your HUD: ${k}`).toEqual(origSet[k]);
      expect(await page.evaluate(() => localStorage.getItem('settings.battle.tktest')), 'the test profile\'s game setting gone').toBe(null);
      expect(await page.evaluate(() => window.__tkTest.gamePrefs()), 'your game settings').toEqual(origGame);
    });

    await check('Shift + delete: gone at once', async () => {
      await gameTab(client);
      for (const name of [B, I]) {
        await row(page, name).locator('.c-del').click({ modifiers: ['Shift'] });
        await expect(row(page, name)).toHaveCount(0);
      }
      expect((await list(page)).list.some((x) => TEST.test(x.name))).toBe(false);
    });

    await check('Import from main account: only on another account than the main one; its box asks first (Cancel / Esc close it)', async () => {
      await gameTab(client);
      const now = await list(page);
      const btn = box(page).locator('.tkp-big', { hasText: 'Import from main account' });
      if (!now.fromMain) { await expect(btn).toHaveCount(0); return; }
      await btn.click();
      const pop = box(page).locator('.tkp-pop');
      await expect(pop).toBeVisible();
      if (now.fromMainHave) { await expect(pop).toContainText('Nothing new to import'); return; }
      await expect(pop.locator('.tkp-pop-yes')).toHaveText('New profile');
      await expect(pop.locator('.tkp-pop-rep')).toHaveText('Replace current');
      await pop.locator('.tkp-pop-no').click();
      await expect(pop).toHaveCount(0);
      await btn.click();
      await expect(box(page).locator('.tkp-pop')).toBeVisible();
      await client.press('Escape');
      await expect(box(page).locator('.tkp-pop')).toHaveCount(0);
      expect((await list(page)).list.length, 'nothing imported').toBe(now.list.length);
    });
  } finally {
    // yours in use, the test profiles gone, the star, the order, the share ticks and the clipboard as they were
    try {
      let now = await list(page);
      if (now && now.active !== orig.active) {
        await mark(page);
        await page.evaluate((pid) => window.__tkTest.profSelect(pid), orig.active);
        await restarted(client);
        now = await list(page);
      }
      for (const x of (now ? now.list : []).filter((p) => TEST.test(p.name))) await call(page, 'tk:prof-delete', x.id);
      await call(page, 'tk:prof-main', orig.main);
      await call(page, 'tk:prof-order', orig.list.map((x) => x.id));
      await page.evaluate((v) => { if (v == null) localStorage.removeItem('tk-share-off'); else localStorage.setItem('tk-share-off', v); }, shareOff);
    } catch (e) { console.log(`  profiles clean-up: ${e.message}`); }
    await clip.write(client, hadClip).catch(() => {});
  }

  await check('profiles: yours as they were (names, order, the one in use, the star)', async () => {
    const now = await list(page);
    expect({ active: now.active, main: now.main, list: now.list.map((x) => [x.id, x.name]) })
      .toEqual({ active: orig.active, main: orig.main, list: orig.list.map((x) => [x.id, x.name]) });
    expect(await page.evaluate(() => window.__tkTest.settings().darkBg !== false)).toBe(dark);
    await home(client);
  });
};
