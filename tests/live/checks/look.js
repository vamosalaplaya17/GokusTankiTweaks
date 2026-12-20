/*
 * 0.2.25's parts that need the real page: the own background picture (picked through F8, the file dialog answered by the
 * test; your own picture is put back), the end screen's screenshot button (on a stand-in for the results panel: never a
 * battle), the number keys in battle creation and M on the main menu. Nothing is chosen or created: the cards' clicks
 * are held back and only written down.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { expect, poll, check, home, screen } = require('../client.js');
const recordings = require('../../../src/replays');

// Keep the real folder read-only. Only copy a completed replay that is in
// this account's visible history, then let the worker remove the entire copy.
async function copyReplay(client) {
  const { page, replayRoot } = client;
  const data = await client.app.evaluate(() => global.__tkTest.dataDir());
  const prefs = path.join(data, 'replay-dir.json');
  const folder = fs.existsSync(prefs) && JSON.parse(fs.readFileSync(prefs, 'utf8')).dir;
  const source = folder || path.join(data, 'replays');
  const { owner, keys } = await page.evaluate(async () => {
    const t = window.__tkTest, owner = t.me().key, s = t.settings();
    const keys = (await t.history()).filter(e => e.acc === owner && e.result && e.end - e.start > 10000 &&
      (s.histShowLeft !== false || e.result !== 'left') &&
      (s.histShowZero !== false || Number(e.players?.find(p => p.me)?.score) !== 0)).map(e => e.key);
    return { owner, keys };
  });
  for (const key of keys) {
    if (!recordings.KEY.test(key)) continue;
    const name = key + recordings.EXT, from = path.join(source, name);
    if (!fs.existsSync(from)) continue;
    let recording;
    try { recording = recordings.metaOf(from); } catch { continue; }
    const { meta, cut } = recording;
    if (cut || meta.entry?.key !== key || recordings.ownerOf(meta) !== owner) continue;
    const target = path.join(replayRoot, 'replays');
    fs.mkdirSync(target, { recursive: true });
    fs.copyFileSync(from, path.join(target, name), fs.constants.COPYFILE_EXCL);
    console.log('  Copied one completed recording for the playback check');
    return true;
  }
  return false;
}

/** On the battle list, loaded. */
async function toList(client) {
  const { page } = client;
  await home(client);
  await page.evaluate(() => window.__tkTest.store().cas(window.__tkNav.list()));
  await poll(() => screen(page)).toBe('Lobby.Battles.List');
  await page.evaluate(() => { const s = window.__tkTest.store(); if (!window.__tkNav.loaded(s)) window.__tkNav.request(s); });
}

module.exports = async function look(client) {
  const { page, app } = client;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-live-'));

  await check('own background picture: picked in F8, behind the battle list and its strip, removed again (yours put back)', async () => {
    const dir = await app.evaluate(() => global.__tkTest.dataDir());
    const file = path.join(dir, 'background.jpg');
    const mine = fs.existsSync(file) ? fs.readFileSync(file) : null;
    const posFile = path.join(dir, 'background.json'), minePos = fs.existsSync(posFile) ? fs.readFileSync(posFile) : null;
    const pic = path.join(tmp, 'picture.png');
    // (a plain red 320 x 180 picture; the file dialog answers with it)
    await app.evaluate(({ dialog, nativeImage }, f) => {
      const b = Buffer.alloc(320 * 180 * 4);
      for (let i = 0; i < b.length; i += 4) { b[i + 2] = 200; b[i + 3] = 255; }
      process.getBuiltinModule('fs').writeFileSync(f, nativeImage.createFromBitmap(b, { width: 320, height: 180 }).toPNG());
      global.__tkDialog = dialog.showOpenDialog;
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] });
    }, pic);
    const ui = page.locator('#tk-hud-ui');
    // (the picture is plain red: what the canvas in the list's layer holds in its middle)
    const PIC = '#app-root canvas[data-tk-bgcanvas]';
    // (counted in the page: a locator also looks into the hidden copy behind the panels, #tk-menucopy's shadow root)
    const pics = () => page.evaluate((q) => document.querySelectorAll(q).length, PIC);
    const red = (sel) => page.evaluate((q) => {
      const c = [...document.querySelectorAll(q)].find((x) => x.width);
      if (!c) return 'none';
      const d = c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data;
      return d[0] > 60 && d[1] < 30 && d[2] < 30 && d[3] === 255 ? 'red' : [...d].join();
    }, sel);
    try {
      await toList(client);
      await client.press('F8');
      const q = ui.locator('.msearch input');
      await q.fill('background picture');
      const row = ui.locator('.found .row.choice', { hasText: 'Background picture' }).first();
      await row.locator('.miniseg').first().click();
      await poll(() => red(`${PIC}:not([data-tk-lfstrip] *)`), { timeout: 10000, message: 'the picture behind the battle list' }).toBe('red');
      expect(fs.existsSync(file)).toBe(true);
      await expect(row.locator('.miniseg').first()).toHaveText('Change…');
      // a tall one (blue, red, blue): its middle first; dragged down in the small view = its top; a double-click = the middle again
      await app.evaluate(({ nativeImage }, f) => {
        const b = Buffer.alloc(300 * 900 * 4);
        for (let i = 0; i < b.length; i += 4) { const y = Math.floor(i / 4 / 300); b[i + (y >= 300 && y < 600 ? 2 : 0)] = 200; b[i + 3] = 255; }
        process.getBuiltinModule('fs').writeFileSync(f, nativeImage.createFromBitmap(b, { width: 300, height: 900 }).toPNG());
      }, pic);
      await row.locator('.miniseg').first().click();
      await expect(row.locator('.lbl small')).toContainText('300 x 900');
      await poll(() => red(`${PIC}:not([data-tk-lfstrip] *)`)).toBe('red');
      const view = row.locator('.bgview');
      await view.scrollIntoViewIfNeeded();
      for (let i = 0; i < 6; i++) {
        const v = await view.boundingBox();
        await page.mouse.move(v.x + v.width / 2, v.y + 8);
        await page.mouse.down();
        await page.mouse.move(v.x + v.width / 2, v.y + v.height - 8, { steps: 4 });
        await page.mouse.up();
      }
      await poll(() => red(`${PIC}:not([data-tk-lfstrip] *)`), { message: 'its top' }).not.toBe('red');
      await poll(() => (fs.existsSync(posFile) ? JSON.parse(fs.readFileSync(posFile, 'utf8')).y : null), { message: 'kept' }).toBe(0);
      await view.dblclick();
      await poll(() => red(`${PIC}:not([data-tk-lfstrip] *)`), { message: 'the middle again' }).toBe('red');
      await client.press('Escape'); await client.press('Escape');
      await expect(ui.locator('.panel')).toBeHidden();
      await poll(() => red('[data-tk-lfstrip] canvas[data-tk-bgcanvas]'), { timeout: 8000, message: 'the strip next to the create button too' }).toBe('red');
      if (process.env.TK_SHOT) await page.screenshot({ path: process.env.TK_SHOT });
      // the copy behind the friends list keeps it
      if ((await page.evaluate(() => window.__tkTest.settings().settingsOverlay)) !== false) {
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        // every frame has it: the list's own one, then the copy's (it flashed: a frame with neither)
        await page.evaluate(() => {
          const got = window.__tkBgSeq = []; let n = 0;
          const step = () => {
            const c = document.getElementById('tk-menucopy');
            const copy = c && c.getClientRects().length && (c.shadowRoot || c).querySelector('canvas[data-tk-bgcanvas]');
            const now = copy ? 'copy' : document.querySelector('#app-root canvas[data-tk-bgcanvas]') ? 'list' : 'none';
            if (got[got.length - 1] !== now) got.push(now);
            if (++n < 90) requestAnimationFrame(step); else window.__tkBgSeqDone = true;
          };
          requestAnimationFrame(step);
        });
        await client.press('f');
        await poll(() => screen(page)).toMatch(/^Lobby\.Friends\./);
        await expect(page.locator('#tk-menucopy canvas[data-tk-bgcanvas]').first()).toBeAttached();
        await poll(() => page.evaluate(() => !!window.__tkBgSeqDone), { timeout: 15000 }).toBe(true);
        expect(await page.evaluate(() => window.__tkBgSeq), 'the picture while the friends list opens').toEqual(['list', 'copy']);
        await page.evaluate(() => window.__tkTest.store().cas(window.__tkNav.back()));
        await poll(() => screen(page)).toBe('Lobby.Battles.List');
      }
      // only there: not on the main menu; back on the list it's there in the very first frame the list is drawn
      await home(client);
      await poll(pics, { message: 'none on the main menu' }).toBe(0);
      await page.evaluate(() => {
        const got = window.__tkBgFrames = [];
        const step = () => {
          const l = document.querySelector('[class*="ProBattlesComponentStyle-"]');
          if (l && l.getClientRects().length) got.push(!!document.querySelector('#app-root canvas[data-tk-bgcanvas]'));
          if (got.length < 30) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
        window.__tkTest.store().cas(window.__tkNav.list());
      });
      await poll(() => page.evaluate(() => window.__tkBgFrames.length), { timeout: 15000 }).toBe(30);
      expect((await page.evaluate(() => window.__tkBgFrames)).indexOf(false), 'a frame of the list without it').toBe(-1);
      await client.press('F8');
      await q.fill('background picture');
      await ui.locator('.found .row.choice', { hasText: 'Background picture' }).first().getByText('Remove', { exact: true }).click();
      await poll(pics, { message: 'removed' }).toBe(0);
      expect(fs.existsSync(file)).toBe(false);
    } finally {
      for (let i = 0; i < 2 && (await ui.locator('.panel').isVisible()); i++) await client.press('Escape');
      if (mine) fs.writeFileSync(file, mine); else fs.rmSync(file, { force: true });
      if (minePos) fs.writeFileSync(posFile, minePos); else fs.rmSync(posFile, { force: true });
      await app.evaluate(({ dialog, BrowserWindow }) => {
        dialog.showOpenDialog = global.__tkDialog;
        for (const w of BrowserWindow.getAllWindows()) w.webContents.send('tk:bg');
      });
    }
  });

  await check('screenshot button: under the results panel (a stand-in), saves a PNG of the window, its note shows the file', async () => {
    await home(client);
    const old = await app.evaluate(({ app: a, shell }, d) => {
      const was = a.getPath('pictures');
      a.setPath('pictures', d);
      global.__tkShown = [];
      global.__tkShow = shell.showItemInFolder;
      shell.showItemInFolder = (f) => { global.__tkShown.push(f); };
      return was;
    }, tmp);
    const btn = page.locator('body > [data-tk-endshot]');
    try {
      if ((await page.evaluate(() => window.__tkTest.settings().endShot)) === false) return;
      await page.evaluate(() => {
        const d = document.createElement('div');
        d.className = 'BattleKillBoardComponentStyle-tableContainer';
        d.id = 'tk-test-table';
        d.style.cssText = 'position:fixed;left:400px;top:200px;width:600px;height:300px;font-size:16px;background:#123;z-index:9999';
        document.body.append(d);
        // (in the first frame the panel is drawn: before 0.3.0 with the next tick, up to 0.25 s later)
        window.__tkShotFirst = null;
        requestAnimationFrame(() => { window.__tkShotFirst = !!document.querySelector('[data-tk-endshot]'); });
      });
      await poll(() => page.evaluate(() => window.__tkShotFirst), { message: 'the button in the first frame of the panel' }).toBe(true);
      await expect(btn).toBeVisible({ timeout: 3000 });
      const b = await btn.boundingBox();
      expect(Math.round(b.x + b.width), 'right edges in line').toBe(1000);
      expect(Math.round(b.y), 'under the panel').toBe(510);
      await btn.click();
      const note = page.locator('[data-tk-shotnote]');
      await expect(page.locator('[data-tk-shotnote][data-file] b')).toHaveText('Screenshot saved');
      await page.waitForTimeout(700); // (come in; a double-click's 2nd click doesn't count on it)
      const nb = await note.boundingBox();
      expect([Math.round(nb.x + nb.width), Math.round(nb.y)], 'the card where the button was').toEqual([1000, 510]);
      expect(await note.locator('img').evaluate((i) => i.naturalWidth), 'with the picture').toBe(240);
      await expect(btn, 'the button away meanwhile').toBeHidden();
      const dir = path.join(tmp, 'Goku\'s Tanki Tweaks');
      const files = fs.readdirSync(dir);
      expect(files).toHaveLength(1);
      expect(files[0]).toMatch(/^Tanki .*\d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.png$/);
      const png = fs.readFileSync(path.join(dir, files[0]));
      expect(png.subarray(1, 4).toString()).toBe('PNG');
      expect(png.readUInt32BE(16), 'the whole window').toBeGreaterThanOrEqual(await page.evaluate(() => innerWidth));
      await note.click();
      await poll(() => app.evaluate(() => global.__tkShown.length)).toBe(1);
      await expect(note).toHaveCount(0);
      await expect(btn, 'back after the card').toBeVisible();
    } finally {
      await page.evaluate(() => { const d = document.getElementById('tk-test-table'); if (d) d.remove(); });
      await app.evaluate(({ app: a, shell }, d) => { a.setPath('pictures', d); shell.showItemInFolder = global.__tkShow; }, old);
    }
    await expect(btn, 'gone with the panel').toHaveCount(0, { timeout: 3000 });
  });

  await check('battle creation: the number keys press the format / game mode cards in reading order (held back)', async () => {
    if ((await page.evaluate(() => window.__tkTest.settings().numberKeys)) === false) return;
    await toList(client);
    await poll(() => page.evaluate(() => !!window.__tkTest.createRect())).toBe(true);
    const at = await page.evaluate(() => window.__tkTest.createRect());
    await page.mouse.click(at.x, at.y);
    await expect(page.locator('.BattleOptionsComponentStyle-rightBlock')).toBeVisible({ timeout: 10000 });
    const CARDS = '.FormatsSectionComponentStyle-card, .blockCard:not(.descriptionMode)';
    await page.evaluate((sel) => {
      window.__tkCards = [];
      window.__tkCardHold = (e) => {
        const c = e.target instanceof Element && e.target.closest(sel);
        if (!c) return;
        e.preventDefault(); e.stopImmediatePropagation();
        window.__tkCards.push((c.querySelector('[data-tk-numkey]') || {}).textContent);
      };
      window.addEventListener('click', window.__tkCardHold, true);
    }, CARDS);
    const tried = new Set();
    try {
      const before = await page.evaluate(() => JSON.stringify(window.__tkTest.presetSnap()));
      const tabs = page.getByText(/^(format|battle type|game mode|mode)s?$/i);
      for (let k = -1; k < await tabs.count(); k++) {
        if (k >= 0) { await tabs.nth(k).click().catch(() => {}); await page.waitForTimeout(500); }
        if (!(await page.locator(CARDS).count())) continue;
        const keys = await page.evaluate(() => window.__tkTest.numKeys());
        expect(keys).toEqual(keys.map((_, i) => i + 1));
        expect(keys.length).toBe(await page.locator(CARDS).count());
        await page.evaluate(() => { window.__tkCards.length = 0; if (document.activeElement) document.activeElement.blur(); });
        const some = keys.filter((n) => n <= 9);
        for (const n of some) await client.press(String(n));
        await poll(() => page.evaluate(() => window.__tkCards.slice()), { message: 'each key its own card' }).toEqual(some.map(String));
        tried.add(await page.locator('.FormatsSectionComponentStyle-card').count() ? 'format' : 'mode');
      }
      expect([...tried].sort(), 'both kinds of cards').toEqual(['format', 'mode']);
      expect(await page.evaluate(() => JSON.stringify(window.__tkTest.presetSnap())), 'the setup as it was').toBe(before);
    } finally {
      await page.evaluate(() => window.removeEventListener('click', window.__tkCardHold, true));
      await home(client);
    }
  });

  await check('main menu: M opens and closes the match history, not while typing', async () => {
    if ((await page.evaluate(() => window.__tkTest.settings().matchHistory)) === false) return;
    await home(client);
    await poll(() => page.evaluate(() => window.__tkTest.menuFree())).toBe('ok');
    const hist = page.locator('[data-tk-hist]:not([data-closing])');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await client.press('m');
    await expect(hist).toBeVisible();
    await client.press('m');
    await expect(hist).toHaveCount(0);
    const link = page.locator('body > [data-tk-menulink] input');
    if (await link.count()) {
      await link.focus();
      await client.press('m');
      await client.press('g');
      await page.waitForTimeout(300);
      await expect(link).toHaveValue('mg');
      await expect(hist).toHaveCount(0);
      expect(await screen(page)).toBe('Lobby.Home');
      await link.fill('');
      await page.evaluate(() => document.activeElement.blur());
    }
  });

  // (the first battle with a replay, if there's one: played for a moment in its own window)
  await check('match history: ▶ Replay plays the battle in a window of its own, Esc twice closes it, the game goes on', async () => {
    if ((await page.evaluate(() => window.__tkTest.settings().matchHistory)) === false) return;
    await home(client);
    if (!(await copyReplay(client))) { console.log('  (no completed recording available for this account)'); return; }
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await client.press('m');
    const hist = page.locator('[data-tk-hist]:not([data-closing])'), play = hist.locator('button.tkh-play').first();
    await expect(hist).toBeVisible();
    await expect(play).toBeVisible();
    const inWin = (js) => client.app.evaluate(async ({ BrowserWindow }, code) => {
      const w = BrowserWindow.getAllWindows().find((x) => /^Replay/.test(x.getTitle()));
      return w ? w.webContents.executeJavaScript(code).catch(() => null) : 'closed';
    }, js);
    try {
      await play.click();
      await poll(async () => { const s = await inWin('window.__tkReplay ? window.__tkReplay() : null'); return !!s && s.playing === true; }, { timeout: 60000, message: 'the replay plays' }).toBe(true);
      const a = await inWin('window.__tkReplay()');
      await page.waitForTimeout(2000);
      const b = await inWin('window.__tkReplay()');
      expect(b.pos - a.pos).toBeGreaterThan(1500);
      // pause, then back to its beginning (the battle is built again in the running game)
      const key = (keyCode) => client.app.evaluate(({ BrowserWindow }, k) => { const w = BrowserWindow.getAllWindows().find((x) => /^Replay/.test(x.getTitle())); for (const type of ['keyDown', 'keyUp']) w.webContents.sendInputEvent({ type, keyCode: k }); }, keyCode);
      await key('Space');
      await poll(async () => (await inWin('window.__tkReplay()')).paused).toBe(true);
      const p = await inWin('window.__tkReplay()');
      await page.waitForTimeout(500);
      expect((await inWin('window.__tkReplay()')).pos).toBe(p.pos);
      await key('Left');
      await poll(async () => { const s = await inWin('window.__tkReplay()'); return !!s && !s.jumping && s.pos < p.pos - 500; }, { timeout: 30000, message: 'the jump back' }).toBe(true);
      await key('Space');
      expect(b.errors).toBe(0);
      await expect(hist.locator('.tkh-toast.on')).toHaveCount(0);
    } finally {
      await client.app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => /^Replay/.test(x.getTitle())); if (w) for (let i = 0; i < 2; i++) w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); });
    }
    await poll(() => inWin('1')).toBe('closed');
    await page.bringToFront();
    await client.press('m');
    await expect(hist).toHaveCount(0);
  });

  fs.rmSync(tmp, { recursive: true, force: true });
};
