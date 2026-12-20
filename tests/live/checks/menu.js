// Main menu: number keys, battle link field, top bar clock, match history, the account switcher's order, Esc on news.
const fs = require('fs');
const path = require('path');
const { expect, poll, check, home, screen } = require('../client.js');

const free = (page) => page.evaluate(() => window.__tkTest.menuFree());

module.exports = async function menu(client) {
  const { page } = client;

  await check('main menu: Play, Quick access, optional link field and menu entries fit together', async () => {
    await home(client);
    if ((await page.evaluate(() => window.__tkTest.settings().playButtons)) === false) return;
    await poll(() => page.evaluate(() => {
      const rect = q => document.querySelector(q)?.getBoundingClientRect();
      const grid = rect('[data-tk-playrow]'), quick = rect('[data-tk-quickrow]'), link = rect('[data-tk-menulink]');
      const rows = [...document.querySelectorAll('.MainScreenComponentStyle-blockMainMenu li')]
        .map(e => e.getBoundingClientRect()).filter(r => r.height);
      return !!grid && !!quick && rows.length > 0 && Math.abs(quick.top - grid.bottom) <= 1 &&
        (!link || link.top >= quick.bottom - 1) && rows.every(r => r.top >= (link || quick).bottom - 1 && r.bottom <= innerHeight + 1);
    })).toBe(true);
    await page.locator('[data-tk-fav] > button:last-child').click();
    const popup = page.locator('[data-tk-linkmenu]:not([data-tk-closing])');
    await expect(popup).toBeVisible();
    await client.press('Escape');
    await expect(popup).toHaveCount(0);
    expect(await screen(page)).toBe('Lobby.Home');
  });

  // (never 1 (quick battle) / 4 (event) / 5 (favourite): those start a matchmaking search)
  await check('number keys: labels on the main menu; 2 = Pro battles, 3 = Modes, with their own labels', async () => {
    await home(client);
    // The fourth tile only exists during an event.
    await poll(() => page.locator('[data-tk-playrow] [data-tk-numkey]').count()).toBeGreaterThanOrEqual(3);
    const ready = () => poll(() => page.evaluate(() => window.__tkTest.numKeys()), { timeout: 5000 }).toEqual(expect.arrayContaining([2, 3]));
    await ready();
    await client.press('2');
    await poll(() => screen(page)).toMatch(/^Lobby\.Battles\.(ProBattles|List)$/);
    if (await screen(page) === 'Lobby.Battles.ProBattles') await poll(() => page.locator('[data-tk-numkey]').count()).toBeGreaterThan(0);
    await home(client);
    // (right after "back" the main menu can be still coming in: the keys act once nothing lies over it)
    await ready();
    await client.press('3');
    await poll(() => screen(page)).toBe('Lobby.Battles.Modes');
    await poll(() => page.locator('[data-tk-numkey]').count()).toBeGreaterThan(0);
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
    if (n) await poll(() => win.locator('[data-tk-histlist] > *').count(), { message: `${n} saved battles, none shown` }).toBeGreaterThan(0);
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

  // (typing only: no Enter, that would switch the account)
  await check('account switcher: the search shows only the accounts whose name has the text', async () => {
    await home(client);
    const accounts = await page.evaluate(() => window.__tkTest.accounts());
    if (accounts.length < 2) return;
    await client.press('F2');
    const box = page.locator('[data-tk-acc]');
    await expect(box).toBeVisible();
    const input = box.locator('.tka-search input');
    const name = accounts[accounts.length - 1].name;
    const part = name.slice(0, Math.max(3, Math.ceil(name.length / 2))).toLowerCase();
    const want = accounts.filter((a) => a.name.toLowerCase().includes(part)).length;
    await input.fill(part);
    await expect(box.locator('.tka-row:visible')).toHaveCount(want);
    await input.fill('zzqqxx-nobody');
    await expect(box.locator('.tka-row:visible')).toHaveCount(0);
    await input.fill('');
    await expect(box.locator('.tka-row:visible')).toHaveCount(accounts.length);
    await client.press('Escape');
    await poll(async () => { if (await box.isVisible()) await client.press('Escape'); return box.isVisible(); }, { timeout: 5000 }).toBe(false);
  });

  // (src/crash.js; a test run's crash logs have a folder of their own; the folder itself isn't opened)
  await check('F8 feedback: the crash logs\' button only with crash logs there', async () => {
    await home(client);
    const ui = page.locator('#tk-hud-ui'), dir = path.join(await client.app.evaluate(({ app }) => app.getPath('userData')), 'crash-logs-test');
    const open = async () => { await client.press('F8'); await ui.locator('.fbbtn').click(); await expect(ui.locator('.fb .send')).toBeVisible(); await page.waitForTimeout(300); };
    fs.rmSync(dir, { recursive: true, force: true });
    try {
      await open();
      await expect(ui.locator('.fb .logs')).toHaveCount(0);
      await client.press('F8');
      fs.mkdirSync(dir, { recursive: true });
      for (const f of ['crash-2026-01-01_10-00-00.txt', 'freeze-2026-01-02_10-00-00.txt', 'other.txt']) fs.writeFileSync(path.join(dir, f), 'test');
      await open();
      await expect(ui.locator('.fb .logs')).toHaveText('Open crash logs (2)');
      await page.screenshot({ path: path.join(__dirname, '..', '..', '..', 'test-results', 'crash logs button.png') });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
      if (await ui.locator('.panel').isVisible()) await client.press('F8');
    }
  });

  // (the Battle HUD page needs the game's battle HUD; a stand-in element for it, taken away again = the battle left)
  await check('F8 menu: Battle HUD greyed with a tip outside a battle, on with a HUD there; its page and the editor close when it goes', async () => {
    await home(client);
    const ui = page.locator('#tk-hud-ui'), edit = ui.locator('.foot button', { hasText: 'Edit layout' });
    const custom = await page.evaluate(() => window.__tkTest.settings().custom);
    const fake = (on) => page.evaluate((x) => {
      document.querySelectorAll('[data-test-hud]').forEach((e) => e.remove());
      if (x) { const d = document.createElement('div'); d.className = 'BattleHudComponentStyle-hudContainer'; d.setAttribute('data-test-hud', ''); document.body.append(d); }
    }, on);
    try {
      await page.evaluate(() => window.__tkTest.setSome({ custom: true }));
      await client.press('F8');
      const hudTile = ui.locator('.tile', { hasText: 'Battle HUD' }).first();
      await expect(hudTile).toBeDisabled();
      const tip = () => ui.locator('.tiles .tipwrap').evaluate((e) => getComputedStyle(e, '::after').content);
      const b = await hudTile.boundingBox(), next = await ui.locator('.tiles > .tile').first().boundingBox();
      expect([Math.round(b.width), Math.round(b.height)], 'as big as its neighbour').toEqual([Math.round(next.width), Math.round(next.height)]);
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await poll(tip).toBe('"Join a battle first"');
      await page.screenshot({ path: path.join(__dirname, '..', '..', '..', 'test-results', 'battle hud greyed.png') });
      await fake(true);
      await expect(hudTile).toBeEnabled();
      expect(await tip()).toBe('none');
      await hudTile.click();
      await expect(edit).toBeEnabled();
      expect(await ui.locator('.row .tag', { hasText: 'next battle' }).count()).toBe(0);
      // the battle goes: back on the first page, greyed again
      await fake(false);
      await expect(hudTile).toBeDisabled({ timeout: 4000 });
      await fake(true);
      await expect(hudTile).toBeEnabled();
      await hudTile.click();
      await edit.click();
      await expect(ui.locator('.edit .toolbar')).toBeVisible();
      await fake(false);
      await expect(ui.locator('.edit')).toHaveCount(0, { timeout: 4000 });
    } finally {
      await fake(false);
      await page.evaluate((c) => window.__tkTest.setSome({ custom: c }), custom);
      if (await ui.locator('.panel').isVisible()) await client.press('F8');
    }
  });

  // (every F8 page: what a game update broke shows as "unavailable" there; one switch on and off again)
  await check('F8 menu: every page without an unavailable feature; a switch saves and works (Darker background, put back)', async () => {
    await home(client);
    await client.press('F8');
    const ui = page.locator('#tk-hud-ui');
    await expect(ui.locator('.tile').first()).toBeVisible();
    const tiles = await ui.locator('.tile b').allInnerTexts();
    expect(tiles.length, 'the home page\'s tiles').toBeGreaterThanOrEqual(4);
    for (const t of tiles) {
      if (t === 'Battle HUD') continue; // (only in a battle: the battle tests open it)
      await ui.locator('.tile', { hasText: t }).first().click();
      await expect(ui.locator('.panel .x.back')).toBeVisible();
      await expect(ui.locator('.row').first(), `${t}: its switches`).toBeAttached();
      expect(await ui.locator('.row .tag', { hasText: 'unavailable' }).count(), `${t}: features unavailable`).toBe(0);
      await ui.locator('.panel .x.back').click();
      await expect(ui.locator('.tile').first()).toBeVisible();
    }
    // the search (0.2.22): words of a hint find its row (tiles gone meanwhile), nonsense finds nothing; the found row is the
    // real switch (used below); Esc empties the search first, a second Esc closes the menu
    const q = ui.locator('.msearch input');
    await expect(q, 'the search has the keyboard').toBeFocused();
    await q.fill('zzqqxx');
    await expect(ui.locator('.msnone')).toBeVisible();
    await q.fill('dark grey');
    await expect(ui.locator('.found label.row', { hasText: 'Darker background' })).toHaveCount(1);
    await expect(ui.locator('.tiles')).toBeHidden();
    const box = ui.locator('.found label.row', { hasText: 'Darker background' }).locator('input');
    const was = await page.evaluate(() => window.__tkTest.settings().darkBg !== false);
    try {
      for (const want of [!was, was]) {
        await box.dispatchEvent('click');
        await poll(() => page.evaluate(() => window.__tkTest.settings().darkBg !== false)).toBe(want);
        await poll(() => page.evaluate(() => !!document.getElementById('tk-darkbg')), { message: 'the dark colours' }).toBe(want);
      }
    } finally {
      if (await page.evaluate(() => window.__tkTest.settings().darkBg !== false) !== was) await box.dispatchEvent('click');
    }
    await expect(q, 'still searching after the clicks').toHaveValue('dark grey');
    await q.fill('replays');
    const modes = ui.locator('.found .choice', { hasText: 'Record battles' });
    const original = await modes.locator('.active').getAttribute('data-v');
    const choose = (mode) => modes.locator(`[data-v="${mode}"]`).dispatchEvent('click');
    const ask = ui.locator('.found [data-show="replayMode"][data-show-is="manual"]');
    const count = () => ui.locator('.found [data-show="replayMode"]:not([hidden])').count();
    const checked = () => page.evaluate(() => window.__tkTest.settings().replayAskLeftZero !== false);
    const previous = await checked();
    try {
      await choose('manual');
      expect(await count()).toBe(1);
      await expect(ask).not.toHaveAttribute('hidden');
      await ask.locator('input').dispatchEvent('click');
      expect(await checked()).toBe(!previous);
      await choose('always');
      expect(await count()).toBe(2);
      await expect(ask).toBeHidden();
      await choose('never');
      expect(await count()).toBe(0);
    } finally {
      await choose('manual');
      if (await checked() !== previous) await ask.locator('input').dispatchEvent('click');
      await choose(original);
    }
    await client.press('Escape');
    await expect(q).toHaveValue('');
    await expect(ui.locator('.tiles')).toBeVisible();
    await client.press('Escape');
    await expect(ui.locator('.panel')).toBeHidden();
  });

  // (0.3.0: only F8 closed; with the others open Esc left fullscreen. The keys through Electron, like a real keyboard's: Playwright's never reach the browser's own Esc)
  await check('fullscreen: Esc closes the client\'s open window and fullscreen stays (F8, match history, account switcher, world clock, presets)', async () => {
    await home(client);
    const full = () => page.evaluate(() => !!document.fullscreenElement);
    const key = (type) => client.app.evaluate(({ BrowserWindow }, t) => {
      const w = BrowserWindow.getAllWindows().find((x) => /tankionline\.com/.test(x.webContents.getURL()) && !x.__tkAcc);
      w.webContents.focus();
      w.webContents.sendInputEvent({ type: t, keyCode: 'Escape' });
    }, type);
    const esc = async () => { await key('keyDown'); await page.waitForTimeout(60); await key('keyUp'); };
    const enter = async () => {
      await client.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => /tankionline\.com/.test(x.webContents.getURL()) && !x.__tkAcc)
        .webContents.executeJavaScript('document.documentElement.requestFullscreen().then(() => 1)', true));
      await poll(full).toBe(true);
    };
    const blur = () => page.evaluate(() => document.activeElement && document.activeElement.blur());
    const set = await page.evaluate(() => window.__tkTest.settings());
    const accounts = await page.evaluate(() => window.__tkTest.accounts());
    const WINDOWS = [
      ['F8', () => client.press('F8'), page.locator('#tk-hud-ui .panel')],
      set.matchHistory !== false && ['match history', () => client.press('m'), page.locator('[data-tk-hist]:not([data-closing])')],
      accounts.length && ['account switcher', () => client.press('F2'), page.locator('[data-tk-acc]')],
      ['world clock', () => page.locator('[data-tk-clock]').first().click(), page.locator('[data-tk-worldclock]:not([data-closing])')],
      ['presets', () => client.press('c', ['alt']), page.locator('[data-tk-presets]')],
    ].filter(Boolean);
    try {
      await enter();
      for (const [name, open, box] of WINDOWS) {
        if (name === 'presets') {
          await page.evaluate(() => window.__tkTest.store().cas(window.__tkNav.list()));
          await poll(() => screen(page)).toBe('Lobby.Battles.List');
        } else await poll(() => free(page)).toBe('ok');
        await blur();
        await open();
        await expect(box, name).toBeVisible();
        await poll(() => page.evaluate(() => !!window.__tkHud._escLock), { message: `${name}: the keyboard lock` }).toBe(true);
        await esc();
        await expect(box, `${name}: closed`).toBeHidden();
        await page.waitForTimeout(700); // (the lock goes with the key)
        expect(await full(), `${name}: still fullscreen`).toBe(true);
      }
      if (process.env.TK_SHOW) { await home(client); await page.waitForTimeout(800); await esc(); await page.waitForTimeout(500); console.log('  Esc without a window leaves fullscreen:', !(await full())); }
    } finally {
      await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
      await poll(full).toBe(false);
      await home(client);
    }
  });

  // (looks only: the panel asks Spotify what's playing; no button is pressed, the music isn't touched)
  await check('Spotify panel: F9 opens it with your login\'s state, F9 closes it', async () => {
    if ((await page.evaluate(() => window.__tkTest.settings().spotify)) === false) return;
    await home(client);
    await client.press('F9');
    const panel = page.locator('[data-tk-spotify]');
    await expect(panel).toBeVisible();
    // (logged in: a song, "nothing playing" or an error from Spotify; not logged in: the login)
    await poll(() => panel.innerText(), { timeout: 10000 }).toMatch(/\S{3,}/);
    await client.press('F9');
    await expect(panel).toHaveCount(0);
  });

  await check('news: opens from the footer, Esc closes it', async () => {
    await home(client);
    const news = page.locator('.FooterComponentStyle-newsButton').first();
    if (!(await news.isVisible())) return;
    await news.click();
    await poll(() => free(page), { message: 'news over the main menu' }).not.toBe('ok');
    await client.press('Escape');
    await poll(() => free(page)).toBe('ok');
  });
};
