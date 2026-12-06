/*
 * Freezes and crashes (src/freeze.js, src/crash.js, 015-perf loopGuard): an endless loop of the client's own is stopped and named in
 * the log, a hung page is in the log with what it was running, F5 gets out of it; each freeze / crash has its own file in crash-logs
 * (a test run's: crash-logs-test). LAST group: it ends the page's and the graphics process.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { expect, poll, check, home } = require('../client.js');

const RESULTS = path.join(__dirname, '..', '..', '..', 'test-results');

module.exports = async function freeze(client) {
  const { page, app } = client;
  const has = (re) => client.log().filter((l) => re.test(l));
  const data = await app.evaluate(({ app: a }) => ({ dir: a.getPath('userData'), dumps: a.getPath('crashDumps') }));
  const dir = path.join(data.dir, 'crash-logs-test');
  fs.rmSync(dir, { recursive: true, force: true });
  const files = (kind = '') => { try { return fs.readdirSync(dir).filter((f) => f.startsWith(kind)).sort(); } catch { return []; } };
  const read = (f) => (f ? fs.readFileSync(path.join(dir, f), 'utf8') : '');
  // (nothing about you in it: the account, the Windows user, the PC's name)
  const me = await page.evaluate(() => [...document.querySelectorAll('.ClientInfoComponentStyle-parameterText')].map((x) => (/^UID: (.+)/.exec(x.textContent.trim()) || [])[1]).filter(Boolean));
  const clean = (t) => { for (const n of [...me, os.userInfo().username, os.hostname()]) expect(t.toLowerCase().includes(n.toLowerCase()), 'a name in the crash log').toBe(false); };
  const keep = (f, as) => { fs.mkdirSync(RESULTS, { recursive: true }); fs.writeFileSync(path.join(RESULTS, as), read(f)); };
  const gameWin = (what) => app.evaluate(({ BrowserWindow }, w) => {
    const g = BrowserWindow.getAllWindows().find((x) => /tankionline/.test(x.webContents.getURL()));
    if (!g) return false;
    if (w === 'crash') { g.webContents.forcefullyCrashRenderer(); return true; }
    return g.webContents.executeJavaScript('!!(window.__tkTest && document.querySelector("#root, body > div"))').catch(() => false); // (not while it's loading)
  }, what);

  await check('an endless loop of a client observer is stopped, the page goes on, the log names it', async () => {
    await home(client);
    await page.evaluate(() => window.__tkTest.loop());
    await poll(() => has(/endless loop stopped/).length, { timeout: 8000 }).toBeGreaterThan(0);
    // (every observer that saw it says so: the place is the same)
    await poll(() => has(/endless loop stopped: observer loopTest .*data-tk-looptest/).length).toBe(1);
    expect(await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => ok(1))))).toBe(1);
    await page.evaluate(() => window.__tkTest.loop(true));
  });

  await check('a hung page: in the log with what it runs; F5 loads the game again; its own file says it all', async () => {
    expect(has(/frozen|crash log written/), 'nothing frozen, no crash log during the whole run').toEqual([]);
    const loads = has(/ patched /).length;
    await page.evaluate(() => { function tkHangTest() { const t = Date.now(); while (Date.now() - t < 90000); } window.setTimeout(tkHangTest, 50); });
    await poll(() => has(/page frozen: no answer/).length, { timeout: 15000 }).toBe(1);
    await poll(() => has(/page frozen, running: /).length, { timeout: 15000 }).toBeGreaterThan(0);
    expect(has(/page frozen, running: /)[0]).toContain('tkHangTest');
    await client.press('F5');
    await poll(() => has(/F5 on a frozen page/).length, { timeout: 5000 }).toBe(1);
    await poll(() => has(/ patched /).length, { timeout: 30000, message: 'the game loaded again' }).toBeGreaterThan(loads);
    await poll(() => gameWin(), { timeout: 30000 }).toBe(true);
    expect(files().length).toBe(1);
    expect(files()[0]).toMatch(/^freeze-\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d\.txt$/);
    const t = read(files()[0]);
    keep(files()[0], 'freeze log.txt');
    for (const re of [/: the game froze\n/, /Client: +\d+\.\d+\.\d+ \(source\), Electron/, /Game: +main\.\w+\.js, VER: \w+ UPD: \d+/, /Patches: +(\d+) of \1 active/, /Where: +in the lobby/,
      /Graphics: +\S.*driver \d/, /It was running: [^]*tkHangTest/, /F5 while the page gave no answer/, /Crash dump \(the game page\)[^]*Thread CrRendererMain/]) expect(t).toMatch(re);
    clean(t);
  });

  await check('a crash of the graphics process, then of the page: a file each, no dump stays, the game loads again', async () => {
    await app.evaluate(({ app: a }) => process.kill(a.getAppMetrics().find((m) => m.type === 'GPU').pid));
    await poll(() => files('crash-').length, { timeout: 15000 }).toBe(1);
    expect(read(files('crash-')[0])).toMatch(/: the graphics process crashed\n[^]*The graphics process ended: /);
    await new Promise((ok) => setTimeout(ok, 10500)); // (later than crash.js SAME: a crash of its own)
    await gameWin('crash');
    await poll(() => files('crash-').length, { timeout: 15000 }).toBe(2);
    await poll(() => /Crash dump \(the game page\)/.test(read(files('crash-')[1]))).toBe(true);
    const t = read(files('crash-')[1]);
    keep(files('crash-')[1], 'crash log.txt');
    expect(t).toMatch(/: the game crashed\n/);
    expect(t).toMatch(/Patches: +(\d+) of \1 active/);
    clean(t);
    expect(fs.readdirSync(path.join(data.dumps, 'reports')).filter((f) => /\.dmp$/.test(f)), 'no dump stays').toEqual([]);
    await poll(() => gameWin(), { timeout: 30000 }).toBe(true);
    fs.rmSync(dir, { recursive: true, force: true });
  });
};
