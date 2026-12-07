/*
 * The client for the live tests: started once per run from the repo (npm start's way) in test mode (TK_TEST=1:
 * window.__tkTest in the page, global.__tkTest in main), with the normal data folder, so it logs in as usual.
 * The installed client and any npm start must be closed (one client per data folder).
 */
const path = require('path');
const fs = require('fs');
const { test: base, expect, _electron } = require('@playwright/test');

const ROOT = path.join(__dirname, '..', '..');

/** A game window's page by its account name in the title ("Tanki Online – <name>") or the main one. */
async function gamePages(app) {
  const out = [];
  for (const p of app.windows()) {
    let url = ''; try { url = p.url(); } catch (e) { continue; }
    if (/tankionline\.com/.test(url)) out.push(p);
  }
  return out;
}

/** Waits until a game page is in the lobby's main menu with the client set up. */
// (polled with evaluate, not waitForFunction: the page may reload once while starting (profile bind, skipped start
// screen), which ends a waitForFunction with an error)
async function lobbyReady(page, timeout = 120000) {
  const until = Date.now() + timeout;
  let last = 'not checked';
  while (Date.now() < until) {
    try {
      last = await page.evaluate(() => {
        const t = window.__tkTest, nav = window.__tkNav;
        if (!t) return 'no test mode in the page';
        if (!nav || !window.__tkHud) return 'game not patched / loaded yet';
        const me = t.me();
        if (!me || !me.name) return 'not logged in yet';
        const play = document.querySelector('.MainScreenComponentStyle-playButtonContainer');
        return play && play.getBoundingClientRect().width > 0 ? 'ok' : 'main menu not shown';
      });
      if (last === 'ok') return;
    } catch (e) { last = `page busy (${String(e.message).split('\n')[0]})`; }
    await new Promise((r) => setTimeout(r, 500));
  }
  const shot = path.join(ROOT, 'test-results', `start-failed-${Date.now()}.png`);
  try { fs.mkdirSync(path.dirname(shot), { recursive: true }); fs.writeFileSync(shot, await page.screenshot()); } catch (e) { /* closed */ }
  throw new Error(`lobby not reached in ${timeout / 1000} s: ${last} (screenshot ${shot})`);
}

/*
 * The game's boxes over the main menu at the start (offers to buy something, news when there's an announcement): Esc
 * until the main menu is free, at most 6 times. Logged, so a run shows what was in the way.
 */
async function clearPopups(page) {
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(i ? 900 : 2500); // (they come a moment after the main menu)
    const why = await page.evaluate(() => window.__tkTest.menuFree()).catch((e) => String(e.message));
    if (why === 'ok') { if (i) console.log(`  (closed ${i} box(es) over the main menu with Esc)`); return; }
    if (i === 5) throw new Error(`the main menu stays covered: ${why}`);
    await page.keyboard.press('Escape');
  }
}

/*
 * A key as if pressed on the keyboard: through Electron's sendInputEvent, so main's before-input-event (F8, F2, F9, the
 * Spotify keys) sees it like a real one (Playwright's own keys go straight into the page and skip it).
 * who: null = the main window, else an account window's account name. mods: ['control', 'shift', 'alt'].
 */
async function press(app, who, key, mods = []) {
  await app.evaluate(({ BrowserWindow }, a) => {
    const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && /tankionline\.com/.test(x.webContents.getURL()) && (a.who ? x.__tkAcc === a.who : !x.__tkAcc));
    if (!w) throw new Error(`no game window for ${a.who || 'main'}`);
    const wc = w.webContents;
    wc.focus();
    wc.sendInputEvent({ type: 'keyDown', keyCode: a.key, modifiers: a.mods });
    if (a.key.length === 1) wc.sendInputEvent({ type: 'char', keyCode: a.key, modifiers: a.mods });
    wc.sendInputEvent({ type: 'keyUp', keyCode: a.key, modifiers: a.mods });
  }, { who, key, mods });
}

/** The lines hud-log.txt got since `from` (bytes). */
function logSince(file, from) {
  try { const b = fs.readFileSync(file); return b.slice(from).toString('utf8').split('\n').filter(Boolean); } catch (e) { return []; }
}

let current = null; // (the running client, for check()'s screenshots)

const test = base.extend({
  client: [async ({}, use) => {
    const env = { ...process.env, TK_TEST: '1' };
    delete env.ELECTRON_RUN_AS_NODE; // (set in a shell, it makes electron a plain node)
    let app, kept = null;
    try {
      app = await _electron.launch({ args: [ROOT], cwd: ROOT, env, timeout: 60000 });
    } catch (e) {
      throw new Error(`the client didn't start (is the installed client or an npm start still open? one client per data folder): ${e.message}`);
    }
    const logFile = await app.evaluate(() => global.__tkTest && global.__tkTest.logFile());
    if (!logFile) throw new Error('no test mode in main.js (global.__tkTest missing)');
    let main = null;
    const until = Date.now() + 60000;
    while (!main && Date.now() < until) { main = (await gamePages(app))[0] || null; if (!main) await new Promise((r) => setTimeout(r, 300)); }
    if (!main) throw new Error('no game window within 60 s');
    await lobbyReady(main);
    await clearPopups(main);
    // (the log is emptied when the first window sets up: everything after is this run's)
    // (F1..F12 through Electron: main's before-input-event handles F8 / F2 / F9 ...; other keys into the page through
    // Playwright: Electron's sendInputEvent gives letters no `code` (KeyF), which the page's key settings compare)
    const viaPage = (key, mods = []) => main.keyboard.press([...mods.map((m) => ({ control: 'Control', shift: 'Shift', alt: 'Alt' })[m]), key].join('+'));
    const client = { app, page: main, logFile, logFrom: 0, lobbyReady, gamePages: () => gamePages(app), log: () => logSince(logFile, client.logFrom),
      press: (key, mods, who = null) => (!who && !/^F\d+$/.test(key) ? viaPage(key === 'Down' ? 'ArrowDown' : key === 'Up' ? 'ArrowUp' : key, mods) : press(app, who, key, mods)) };
    current = client;
    // (client.keepFiles(true) before a group changes your settings, (false) once it has put them back: a run whose window was closed in
    // between (2026-12-07) left its own settings and preset behind; then the files as they were are written back)
    const dir = await app.evaluate(({ app: a }) => a.getPath('userData'));
    client.keepFiles = (on) => { kept = on ? ['profiles.json', 'match-history.json'].map((f) => path.join(dir, f)).filter((f) => fs.existsSync(f)).map((f) => [f, fs.readFileSync(f)]) : null; };
    await use(client);
    await app.close().catch(() => {});
    if (kept) { for (const [f, data] of kept) fs.writeFileSync(f, data); console.log('  (the run ended before it put your settings back: profiles and match history restored from its copy)'); }
  }, { scope: 'worker', timeout: 180000 }],
});


/**
 * One check as a step of the test: a failure is recorded (the test fails at its end) with a screenshot of every game
 * window, and the next check runs on the same client (no new login).
 */
async function check(name, fn) {
  await test.step(name, async () => {
    try { await fn(); } catch (e) {
      expect.soft(String(e.message || e).split('\n').slice(0, 40).join('\n'), name).toBe('ok');
      const pages = current ? await current.gamePages() : [];
      // (also as files: test-results/shots/<check> <n>.png)
      const dir = path.join(ROOT, 'test-results', 'shots');
      try { fs.mkdirSync(dir, { recursive: true }); } catch (err) { /* there */ }
      for (const [i, p] of pages.entries()) {
        try {
          const body = await p.screenshot();
          await test.info().attach(`${name} (window ${i + 1})`, { body, contentType: 'image/png' });
          fs.writeFileSync(path.join(dir, `${name.replace(/[^\w ,.-]+/g, '').slice(0, 60)} ${i + 1}.png`), body);
        } catch (err) { /* closed */ }
      }
    }
  });
}

/** The game screen's name (Lobby.Home, Lobby.Battles.List, Lobby.Friends.List ...). */
const screen = (page) => page.evaluate(() => window.__tkTest.screen());

/*
 * expect.poll with short steps (its own: 100, 250, 500 ms, then every second: up to a second lost after each change,
 * 2026-12-04 his "they sometimes take a little time to launch the next operation").
 */
const poll = (fn, opts = {}) => expect.poll(fn, { intervals: [50, 50, 100, 100, 200], ...opts });

/** Back to the main menu (the game's own back, as often as needed; the next step as soon as the screen changed). */
async function home(client, page = client.page) {
  for (let i = 0; i < 6; i++) {
    const now = await screen(page);
    if (now === 'Lobby.Home') return;
    // (a key first (F24: bound to nothing), as a player's way home has one: without it, right after another screen's way back to the battle
    // list, it looks like the game's own second step back and the client opens the list again (310 screenSee))
    await page.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F24', code: 'F24' })); window.__tkTest.store().cas(window.__tkNav.back()); });
    await poll(() => screen(page), { timeout: 2000 }).not.toBe(now).catch(() => {});
  }
  expect(await screen(page), 'back to the main menu').toBe('Lobby.Home');
}

/** Electron's clipboard (read / write), so a test can put back what you had copied. */
const clip = {
  read: (client) => client.app.evaluate(({ clipboard }) => clipboard.readText()),
  write: (client, t) => client.app.evaluate(({ clipboard }, x) => clipboard.writeText(x), t),
};

module.exports = { test, expect, poll, check, home, screen, lobbyReady, clearPopups, clip, ROOT };
