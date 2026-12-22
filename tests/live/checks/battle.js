/*
 * npm run test:battle creates one PRIVATE battle of 1 player per team, 1 minute, no
 * supplies, made through a preset card of the client. Only you are ever in it: before every check the battle must be the
 * test's own ("TKTEST <id>") with you as its only player, else the rest is skipped and the battle left. The tank isn't driven:
 * one tap of W after joining, no periodic movement while waiting for results. Nothing is bought,
 * equipped or used up. Alfa first (Tab, Legacy Team Colors, V, chat: a stay of 10 s+, shorter ones aren't in the match history), out with the client's leave button, back in as
 * Bravo: everything else (Tab, F8, editor, pause menu, the battle list over the battle) while the round runs, then its
 * end (end screen, screenshot, match history). A new check that works in either team belongs into Bravo: that minute runs anyway.
 * test:battle:invite extends the round to two minutes for F5. The second account
 * declines one invitation in the lobby and never joins. Put back at the end:
 * your presets, settings, match history, clipboard.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { expect, poll, check, home, screen, clip } = require('../client.js');
const { tab: settingsTab } = require('./settings.js');
const { install: fakeInstall } = require('../../../scripts/fake-players.js');
const { checkHudEditor } = require('../../ui/hud-editor.js');
const invitation = require('./private-invite');

const HUD = '.BattleHudComponentStyle-hudContainer';
const TAB = 'BattleTabStatisticComponentStyle-';
const KILLS = '.BattleKillBoardComponentStyle-tableContainer';

// A reload can put the player straight back in the round. During teardown
// only leave this run's private battle, once per document, then wait for lobby.
function exitPrivateRound(name) {
  const t = window.__tkTest;
  const text = window.document?.body?.innerText || '';
  if (/ControlChannelDisconnectException/i.test(text) || (/press any/i.test(text) && /connection/i.test(text) && /error/i.test(text))) return 'disconnected';
  if (!t?.me()?.key) return false;
  if (!t.inBattle()) return /^Lobby\./.test(t.screen());
  const s = t.snap();
  if (!s || s.mm || s.custom !== name || !s.players?.some(p => p.me)) return false;
  if (window.__tkLeavingRound !== name && (window.__tkHud?._store || window.__tkHud?._blStore)) {
    window.__tkLeavingRound = name;
    t.leave();
  }
  return false;
}

// Check each completed stay as soon as possible. An unexpected reload during
// Bravo must not hide a missing Alfa segment or a broken F5 recording.
async function recordingsFor(root, count, key) {
  const R = require('../../../src/replays.js'), dir = path.join(root, 'replays');
  const finished = () => (fs.existsSync(dir) ? fs.readdirSync(dir) : [])
    .filter(f => f.endsWith(R.EXT) && R.NAME.test(f.slice(0, -R.EXT.length)))
    .map(f => path.join(dir, f)).filter(f => R.metaOf(f).meta.entry);
  await poll(() => finished().length, { timeout: 20000, message: 'finished replay files including any F5 segment' }).toBe(count);
  const recorded = finished().map(file => R.read(fs.readFileSync(file)));
  if (key) expect(recorded.filter(r => r.meta.entry.key === key), 'both F5 segments').toHaveLength(2);
  for (const r of recorded) {
    expect(r.cut, 'complete replay frames').toBe(false);
    const l = R.records(r.raw);
    expect(r.meta.script).toMatch(/^main\.[0-9a-f]+\.js$/);
    expect(l[0].data.length).toBeGreaterThanOrEqual(33);
    expect(l[0].data.subarray(1, 33).every((x) => x === 0), 'the session hash').toBe(true);
    for (const [kind, what] of [[0, 'packets in'], [1, 'packets out'], [2, 'commands'], [3, 'camera']]) expect(l.filter((x) => x.kind === kind).length, what).toBeGreaterThan(3);
    for (const [kind, what] of [[4, 'the own tank'], [5, 'the zoom']]) expect(l.filter((x) => x.kind === kind).length, what).toBeGreaterThan(0);
  }
  return recorded;
}

module.exports = async function battle(client) {
  const { page, app } = client;
  client.failFast = true;
  const ROUND_MIN = client.privateInvite ? 2 : 1; // Allow time for the intentional F5.
  const NAME = `TKTEST ${Date.now().toString(36)}`;
  const ui = page.locator('#tk-hud-ui');
  const search = ui.getByPlaceholder('Search', { exact: true });
  const T = (fn, arg) => page.evaluate(fn, arg);
  /** Made-up players in Tab / on the end screen: your team's and the other's size, you included (scripts/fake-players.js). */
  const players = async (mine, other) => { await page.evaluate(`(${fakeInstall})(1, 1)`); return T(([m, o]) => window.__tkFake.set(m, o), [mine, other]); };
  const state = () => T(() => window.__tkTest.battle());
  const snap = () => T(() => window.__tkTest.snap());
  const inBattle = () => T(() => window.__tkTest.inBattle());
  const blur = () => T(() => { if (document.activeElement) document.activeElement.blur(); });
  const card = page.locator('.BattleInfoComponentStyle-blockCard').filter({ hasText: NAME }).first();
  let stop = '', joined = 0, attemptedJoin = false;
  const only = process.env.TK_CHECK ? new RegExp(process.env.TK_CHECK, 'i') : null; // (while writing one: the battle, then only the checks named so)

  /** Still the test's own battle with nobody else in it? */
  async function alone() {
    const s = await snap();
    if (!s) return 'not in a battle';
    if (s.mm || String(s.custom) !== NAME) return `another battle (${s.custom || s.map})`;
    const others = (s.players || []).filter((p) => !p.me).map((p) => p.name);
    return others.length ? `somebody else is in the battle (${others.length})` : '';
  }
  /** One movement sample for the distance check, only in our private battle. */
  async function tapAfterJoining() {
    if (await alone()) return;
    const s = await state();
    if (s.pause || s.list || s.edit) return;
    await blur();
    await page.keyboard.down('w');
    await page.waitForTimeout(40);
    await page.keyboard.up('w');
  }
  /** One check inside the battle. */
  const wanted = (name) => !only || only.test(name);
  const inside = async (name, fn) => wanted(name) && check(name, async () => {
    if (stop) throw new Error(`skipped: ${stop}`);
    stop = await alone();
    if (stop) throw new Error(stop);
    await fn();
    if (!client.interrupted) await toFront();
  });
  /** Back to the battle itself, whatever a check left open (never on the end screen: Esc leaves the battle there). */
  async function toFront() {
    for (let i = 0; i < 6; i++) {
      const at = await screen(page);
      if (!(await inBattle()) || /^BattleResult/.test(at)) return;
      const beside = page.locator('.ChatComponentStyle-closeArea');
      if (await beside.count()) await beside.first().click({ position: { x: 900, y: 400 } }).catch(() => {});
      const s = await state();
      const open = await ui.locator('.panel').isVisible() || await page.locator('[data-tk-acc]').count() > 0;
      if (!s.edit && !s.list && !s.pause && !open && at === 'Battle') return;
      if (s.pause && !s.list && !open) await client.press('p');
      else if (!s.list && !open && !s.edit && at !== 'Battle') await T(() => window.__tkTest.store().cas(window.__tkNav.toBattle()));
      else await client.press('Escape');
      await page.waitForTimeout(500);
    }
  }
  async function pauseMenu() {
    await blur();
    if (!(await state()).pause) await client.press('p');
    await poll(async () => (await state()).pause, { message: 'the pause menu' }).toBe(true);
  }
  /** tabs: Tab pressed over and over from the click on (his freeze, 2026-12-06: Tab while spawning). */
  async function join(team, tabs = 0) {
    await expect(card).toBeVisible({ timeout: 15000 });
    // (what the game really asks the server for, for the message when the team is another one)
    await T(() => { const st = window.__tkTest.store(); window.__tkFights = []; if (st.__tkFightLog) return; st.__tkFightLog = true; const was = st.cas; st.cas = function (a) { const t = String(a); if (t.startsWith('Fight(')) window.__tkFights.push(t); return was.apply(this, arguments); }; });
    attemptedJoin = true;
    await page.getByText(new RegExp(`^join team ${team}$`, 'i')).first().click();
    for (let i = 0, up = 0; i < tabs && up < 8; i++) { if (await page.locator(HUD).count()) up++; await page.keyboard.down('Tab'); await page.waitForTimeout(120); await page.keyboard.up('Tab'); await page.waitForTimeout(80); }
    await poll(inBattle, { timeout: 40000 }).toBe(true);
    await expect(page.locator(HUD).first()).toBeVisible({ timeout: 60000 });
    await poll(async () => ((await snap()) || {}).custom, { timeout: 15000 }).toBe(NAME);
    await poll(async () => ((await snap()).players || []).filter((p) => p.me).map((p) => p.team), { timeout: 15000, message: `the team; asked for: ${await T(() => window.__tkFights.join(' | '))}` }).toEqual([team === 'alfa' ? 'TEAM_A' : 'TEAM_B']);
    joined = Date.now();
    await page.waitForTimeout(1500); // (the tank appears)
    await tapAfterJoining();
  }
  const tabDown = async () => { await blur(); await page.keyboard.down('Tab'); await expect(page.locator(`td.${TAB}nicknameCell`).first()).toBeVisible(); await page.waitForTimeout(400); };
  const tabUp = async () => { await page.keyboard.up('Tab'); await expect(page.locator(`td.${TAB}nicknameCell`)).toHaveCount(0); };

  /** Tab with Legacy Team Colors: made-up players added to the game's own tables, only in this page. */
  async function legacyTab(team) {
    await T(() => window.__tkTest.setSome({ legacyTeams: true }));
    try {
      await tabDown();
      // (a long battle name: cut off before the options; only the text on this page)
      if (team === 'bravo') await T((c) => { document.querySelector(`.${c}header pre > span`).firstChild.nodeValue = 'A very long battle name, longer than the whole strip of the narrow Tab CTF'; }, TAB);
      for (const [mates, foes] of [[3, 8], [5, 6], [19, 20]]) {
        const many = mates > 10;
        expect(await players(mates + 1, foes)).toBe('');
        const look = () => T((c) => {
          const box = document.querySelector(`.${c}containerInsideTeams`), p = box.getBoundingClientRect(), scroll = box.querySelector(`.${c}commonBlockScroll`);
          const block = (k) => { const body = box.querySelector(`.${c}${k}TeamTableContainer tbody`), rows = [...body.rows], r = body.getBoundingClientRect();
            return { rows, n: rows.length, top: r.top, end: r.bottom, more: body.offsetWidth > body.clientWidth, shown: Math.round(r.height / (rows[0].offsetHeight * 1.125)), me: rows.filter((r) => r.classList.contains(`${c}selectedRowBackGround`)).length,
              hue: [...new Set(rows.map((r) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(getComputedStyle(r).backgroundColor); return +m[1] > +m[3] ? 'red' : 'blue'; }))].join() }; };
          const [up, low] = [block('blue'), block('red')].sort((a, b) => a.top - b.top);
          const mid = r => {
            const xs = [...r.cells].map(x => x.getBoundingClientRect()).filter(b => b.width > 0).map(b => b.left + b.width / 2);
            const after = getComputedStyle(r, '::after');
            if (after.content === '"Protection"') xs.push(r.getBoundingClientRect().right - parseFloat(after.width) / 2);
            return xs.sort((a, b) => a - b);
          };
          const heads = [...box.querySelectorAll('thead tr')].filter((x) => getComputedStyle(x).visibility === 'visible');
          const off = heads.length ? mid(heads[0]).map((x, i) => Math.abs(x - mid(up.rows[0])[i])) : [99];
          const header = box.querySelector(`.${c}header`).getBoundingClientRect();
          const name = box.querySelector(`.${c}header pre > span`).getBoundingClientRect(), timer = box.querySelector('#tk-battletimer').getBoundingClientRect(), icons = box.querySelector(`.${c}commonContainerIconOptions`).getBoundingClientRect();
          return { n: [up.n, low.n], me: up.me ? 'top' : low.me ? 'bottom' : '', hues: `${up.hue}/${low.hue}`, below: low.top > up.end, heads: heads.length, lined: off.every((x) => x <= 3),
            teamScroll: [up.more, low.more], even: Math.abs(up.shown - low.shown) <= 1 || !up.more, row: (() => { const e = parseFloat(getComputedStyle(box).fontSize), a = up.rows[0].getBoundingClientRect(), b = up.rows[1].getBoundingClientRect(); return [(b.height / e).toFixed(1), ((b.top - a.bottom) / e).toFixed(1), getComputedStyle(up.rows[0].querySelector(`.${c}scoreCell`)).boxShadow.includes('inset')]; })(),
            inWindow: p.top >= 0 && p.bottom <= innerHeight && up.rows[0].getBoundingClientRect().right <= p.right, scrolls: scroll.scrollHeight > scroll.clientHeight + 1,
            strip: name.left >= header.left && name.right <= icons.left && icons.right <= timer.left && timer.left - icons.right < 40 &&
              timer.right <= header.right && [name, icons, timer].every(r => r.top >= header.top && r.bottom <= header.bottom),
            gs: new Set([...box.querySelectorAll(`.${c}gsCell > span`)].map((x) => getComputedStyle(x).color)).size > 1 };
        }, TAB);
        await poll(look).toEqual({ n: team === 'alfa' ? [mates + 1, foes] : [foes, mates + 1], me: team === 'alfa' ? 'top' : 'bottom', hues: 'red/blue', below: true, heads: 1, lined: true,
          teamScroll: many ? [true, true] : [false, false], even: true, row: ['2.5', '0.3', true], inWindow: true, scrolls: false, strip: true, gs: true }); // (gs: the game's colours)
        await page.screenshot({ path: path.join(shots, `legacy tab ${team} ${mates + 1} v ${foes}.png`) });
        if (!many) continue;
        // the wheel over a team scrolls that one to its last player, the other stays
        for (const c of ['blue', 'red']) {
          const body = page.locator(`.${TAB}${c}TeamTableContainer tbody`);
          const left = () => body.evaluate((b) => Math.round(b.scrollHeight - b.clientHeight - b.scrollTop));
          const far = await left();
          await body.hover();
          await page.mouse.wheel(0, 2000);
          await poll(left, { message: `the ${c} table scrolled to its end (from ${far})` }).toBeLessThanOrEqual(1);
          if (c === 'blue') expect(await page.locator(`.${TAB}redTeamTableContainer tbody`).evaluate((b) => b.scrollTop), 'the other team stays').toBe(0);
        }
        await page.screenshot({ path: path.join(shots, `legacy tab ${team} scrolled.png`) });
        // opened anew: both at the top again
        await tabUp();
        await tabDown();
        await page.waitForTimeout(500); // (a tick or two of the client's)
        expect(await T((c) => [...document.querySelectorAll(`.${c}containerInsideTeams tbody`)].map((b) => [b.scrollTop, b.scrollHeight > b.clientHeight + 1].join()), TAB)).toEqual(['0,true', '0,true']);
      }
    } finally { await tabUp(); await T(() => { if (window.__tkFake) window.__tkFake.off(); window.__tkTest.setSome({ legacyTeams: false }); }); }
  }

  // ---------------------------------------------------------------- the run's settings, what's put back
  const keep = await T(() => { const s = window.__tkTest.settings(); return { set: s, hist: null }; });
  keep.hist = await T(() => window.__tkTest.history());
  const mine = (keep.set.battlePresets || []).filter((p) => !/^TKTEST /.test(String(p.label || '')));
  const withTab = (tabHide = {}) => {
    const presets = structuredClone(keep.set.presets);
    Object.assign(presets[keep.set.preset].tab, { battleTimer: true, tabHide, tabSides: true });
    return presets;
  };
  const RUN = { custom: true, presets: withTab(), legacyTeams: false, battleList: true, endScreen: true, endShot: true, matchHistory: true, replays: true, copyButtons: true, numberKeys: true };
  if (wanted('Friends from the battle list') || wanted('Invite friends from the battle list')) Object.assign(RUN, { settingsOverlay: true, friendsKey: { code: 'KeyF' } });
  if (!client.replayRoot) throw new Error('The battle test needs an isolated replay folder');
  if (client.privateInvite && only) throw new Error('The invitation test requires a full private run');
  const pair = client.privateInvite ? await invitation.prepare(client) : null;
  if (pair) RUN.inviteBox = true;
  Object.assign(RUN, { replayMode: only ? 'never' : 'always', replaySaveLeft: true, replaySaveZero: true });
  const hadClip = await clip.read(client);
  const shots = path.join(__dirname, '..', '..', '..', 'test-results'); // (looked at by hand)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-battle-'));
  const pictures = await app.evaluate(({ app: a }, d) => { const was = a.getPath('pictures'); a.setPath('pictures', d); return was; }, tmp);
  client.keepFiles(true);
  // A new document loses the test hooks and the battle state. Don't keep sending
  // keys to the replacement page or report every remaining step as a UI failure.
  let expectReload = false, resumedKey = null;
  const interrupted = () => {
    if (expectReload) { expectReload = false; return; }
    client.interrupted = new Error('Game page reloaded during the private battle test at ' + new Date().toISOString());
  };
  client.monitorBattle = true;
  page.on('domcontentloaded', interrupted);
  try {
    await T((o) => window.__tkTest.setSome(o), RUN);
    await check('a preset card creates the private battle, Join team Alfa', async () => {
      await home(client);
      await T(() => window.__tkTest.store().cas(window.__tkNav.list()));
      await poll(() => screen(page)).toBe('Lobby.Battles.List');
      await T(() => { const s = window.__tkTest.store(); if (!window.__tkNav.loaded(s)) window.__tkNav.request(s); });
      await poll(() => T(() => { const s = window.__tkTest.store(); return window.__tkNav.loaded(s) ? window.__tkNav.allBattles(s).length : -1; }), { timeout: 30000 }).toBeGreaterThan(0);
      const preset = await T(({ name, min }) => {
        const s = window.__tkTest.store(), api = window.__tkCreateApi();
        const maps = api.maps(s, 'CTF') || [];
        const m = maps.find((x) => /^Sandbox/.test(x.name) && x.theme === 'SUMMER_DAY') || maps[0];
        const p = { format: 'NO_FORMAT', mode: 'CTF', map: m.map, theme: m.theme, mapName: m.name };
        const r = api.ranks(s, p);
        return { ...p, label: name, name, maxPlayers: '1', timeLimit: String(min), scoreLimit: '0', minRank: r.defMin, maxRank: r.defMax, options: ['Private', 'ReArmor'] };
      }, { name: NAME, min: ROUND_MIN });
      // (what the game would be sent, looked at before anything is: private, 1 per team, no supplies)
      const built = await T((p) => { const b = window.__tkCreateApi().build(window.__tkTest.store(), p); return typeof b === 'string' ? b : String(b.create); }, preset);
      expect(built).toMatch(/maxPeople=1,/);
      expect(built).toMatch(/selectedOptions=\[[^\]]*Private[^\]]*\]\)\)$/);
      expect(built.slice(built.lastIndexOf('selectedOptions='))).not.toContain('Supplies');
      await T((l) => window.__tkTest.setPresets(l), [...mine, preset]);
      await client.press('c', ['alt']);
      const panel = page.locator('body > [data-tk-presets]');
      await panel.locator('.tkp-search input').fill(NAME);
      await panel.locator('.tkp-card').first().click();
      await expect(panel).toHaveCount(0);
      await join('alfa');
    });
    if (!(await inBattle())) throw new Error('not in the test battle');

    await inside('the battle: built by the patched script, the client\'s number keys stay out of it', async () => {
      expect(client.log().some((l) => /battle HUD built by patched game script/.test(l))).toBe(true);
      const s = await snap();
      expect({ mode: s.mode, mm: s.mm, done: s.done }).toEqual({ mode: 'CTF', mm: false, done: false });
      expect(await T(() => window.__tkTest.numKeys()), '1-5 are the supplies here').toEqual([]);
      // nothing of the lobby's client parts over the battle
      expect(await T(() => [...document.querySelectorAll('[data-tk-playrow], [data-tk-menulink], [data-tk-presetbtn], [data-tk-lfstrip], [data-tk-gbar]')].filter((x) => x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden').length)).toBe(0);
    });

    if (pair) await inside('one private invite to a saved friend, decline, history and reply expiry', async () => {
      try {
        await pauseMenu();
        await client.press('f');
        await invitation.exchange(client, pair, NAME);
      } finally {
        await pair.other.close().catch(() => {});
        await page.bringToFront();
      }
    });

    if (pair) await inside('F5 returns to Alfa with the same battle clock and history entry', async () => {
      const readClock = () => T(() => {
        const h = window.__tkHud, m = h?._match, t = h?._bt;
        if (!m || !t || m.result || t.done) return null;
        return { key: m.key, start: t.start, elapsed: t.elapsed + performance.now() - t.anchor };
      });
      const before = await readClock();
      expect(before?.key).toBeTruthy();
      // Wait until main has received the regular 15 s history update.
      await poll(async () => (await T(() => window.__tkTest.history())).some(x => x.key === before.key), { timeout: 20000 }).toBe(true);
      if (client.interrupted) throw client.interrupted;
      expect(await alone()).toBe('');
      const at = Date.now();
      console.log('  Pressing F5 once after the first history save');
      expectReload = true;
      try {
        await Promise.all([page.waitForEvent('domcontentloaded', { timeout: 30000 }), client.press('F5')]);
        await page.waitForFunction(({ name, key }) => {
          const t = window.__tkTest, s = t?.snap();
          return t?.me()?.key === key && s?.custom === name && !s.done && !s.mm &&
            s.players?.some(p => p.me && p.team === 'TEAM_A') && window.__tkHud?._match && window.__tkHud._bt;
        }, { name: NAME, key: pair.me.key }, { timeout: Math.max(1000, 90000 - (Date.now() - at)) });
      } catch (error) {
        client.interrupted = new Error('F5 did not return to the private battle: ' + error.message);
        throw client.interrupted;
      } finally { expectReload = false; }
      expect(await alone()).toBe('');
      const after = await readClock();
      expect(after.key === before.key, 'the same history key').toBe(true);
      expect(after.start, 'the original battle clock').toBe(before.start);
      expect(after.elapsed).toBeGreaterThan(before.elapsed);
      expect(Date.now() - at).toBeLessThan(90000);
      resumedKey = before.key;
      console.log('  F5 reconnected in ' + (Date.now() - at) + ' ms with clock and history intact');
    });

    await inside('Tab: the timer counts up, the K/D column (also the empty team\'s title), the titles over their columns', async () => {
      await tabDown();
      try {
        const timer = page.locator('#tk-battletimer');
        await expect(timer).toHaveClass(/\bon\b/);
        const secs = async () => { const m = /(\d+):(\d\d)/.exec(await timer.innerText()); return m ? m[1] * 60 + +m[2] : -1; };
        const a = await secs();
        expect(a).toBeGreaterThanOrEqual(0);
        await poll(secs, { timeout: 3000 }).toBeGreaterThan(a);
        await expect(page.locator('td[data-tk-kdr]').first()).toHaveText(/^\d+[.,]\d\d$/);
        const cols = await T((c) => {
          const td = document.querySelector(`td.${c}nicknameCell`), table = td.closest('table');
          const head = [...table.rows].find((r) => r.querySelector('th'));
          // Compare in visual order. Protection has a generated heading at the right edge.
          const mid = (r) => {
            const xs = [...r.cells].map(x => x.getBoundingClientRect()).filter(b => b.width > 0)
              .map(b => Math.round(b.left + b.width / 2));
            const after = getComputedStyle(r, '::after');
            if (after.content === '"Protection"') xs.push(Math.round(r.getBoundingClientRect().right - parseFloat(after.width) / 2));
            return xs.sort((a, b) => a - b);
          };
          // (every table's titles, from its own left edge: the other team has no players, its K/D title is there too)
          const all = [...document.querySelectorAll(`[class*="${c}"][class*="TableContainer"] table`)].map((t) => {
            const h = [...t.rows].find((r) => r.querySelector('th'));
            const l = h ? h.getBoundingClientRect().left : 0;
            return { kd: h ? h.querySelectorAll('th[data-tk-kdr]').length : 0, last: !!h && h.lastElementChild.textContent, cols: h ? mid(h).map((x) => Math.round(x - l)) : [] };
          });
          return { head: mid(head), row: mid(td.parentElement), all };
        }, TAB);
        expect(cols.all.length, 'both teams\' tables').toBe(2);
        for (const t of cols.all) expect({ kd: t.kd, last: t.last }, JSON.stringify(cols.all)).toEqual({ kd: 1, last: 'K/D' });
        cols.all[0].cols.forEach((x, i) => expect(Math.abs(x - cols.all[1].cols[i]), `both tables' column ${i + 1}: ${JSON.stringify(cols.all)}`).toBeLessThanOrEqual(10));
        expect(cols.head.length).toBe(cols.row.length);
        cols.head.forEach((x, i) => expect(Math.abs(x - cols.row[i]), `column ${i + 1}: ${cols.head} / ${cols.row}`).toBeLessThanOrEqual(3));
      } finally { await tabUp(); }
    });

    await inside('Tab with Legacy Team Colors in Alfa: your red block on top, the blue one below', () => legacyTab('alfa'));

    await inside('Legacy Team Colors in Alfa: on and off from F8, at once (no supplies: no question)', async () => {
      const flip = async () => (await state()).flip;
      expect(await flip()).toBe(false);
      await client.press('F8');
      await search.fill('legacy team');
      const box = ui.locator('.found .row', { hasText: 'Legacy Team Colors' }).first().locator('input[type=checkbox]');
      await box.click();
      await poll(flip).toBe(true);
      await poll(() => T(() => document.documentElement.getAttribute('data-tk-legacytab'))).toBe('red');
      await box.click();
      await poll(flip).toBe(false);
      await poll(() => T(() => document.documentElement.getAttribute('data-tk-legacytab'))).toBe(null);
      await client.press('F8');
    });

    await inside('V hides the whole HUD and shows it again', async () => {
      const seen = () => T((q) => { const e = document.querySelector(`${q} .UserInfoContainerStyle-userTitleContainer, ${q} .BattleHudFpsComponentStyle-container, ${q} .BattleHudComponentStyle-buttonsContainer`); return !!e && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.getClientRects().length > 0; }, HUD);
      const before = await seen();
      await blur();
      await client.press('v');
      await poll(async () => (await state()).hidden).toBe(true);
      await poll(seen).toBe(false);
      await client.press('v');
      await poll(async () => (await state()).hidden).toBe(false);
      await poll(seen).toBe(before);
    });

    await inside('chat: typing never sets off the client\'s keys, the message in the chat log, its copy button', async () => {
      const text = `vmfg ${NAME}`.toLowerCase(); // (the game turns a message in capitals into small letters)
      const input = page.locator(`${HUD} .BattleChatComponentStyle-rootDesktop input`);
      await blur();
      await client.press('Enter');
      await expect(input).toBeVisible();
      await page.keyboard.type(text, { delay: 15 });
      await expect(input).toHaveValue(text);
      const s = await state();
      expect({ hidden: s.hidden, pause: s.pause, list: s.list }).toEqual({ hidden: false, pause: false, list: false });
      await client.press('Enter');
      // the chat log: its button next to the open input
      await page.waitForTimeout(300);
      if (!(await input.count())) await client.press('Enter');
      await expect(input).toBeVisible();
      await page.locator(`${HUD} .BattleChatComponentStyle-rootDesktop .-flexStartAlignEnd > .-flexCenterAlignCenter`).first().click();
      const row = page.locator('.ChatComponentStyle-messageRow').filter({ hasText: text }).first();
      await expect(row).toBeVisible();
      await row.hover({ timeout: 5000 });
      await ui.locator('.copylayer .copy.near').first().click();
      await poll(() => clip.read(client)).toBe(text);
      await page.locator('.ChatComponentStyle-closeArea').click({ position: { x: 900, y: 400 } }); // (the game's own way: a click beside it)
      await expect(row).toBeHidden();
    });

    await inside('out with the battle list\'s leave button: the lobby\'s list on that battle; back in as Bravo', async () => {
      await pauseMenu();
      await client.press('b');
      await expect(ui.locator('.tk-blbar')).toBeVisible({ timeout: 15000 });
      await page.waitForTimeout(Math.max(0, 12000 - (Date.now() - joined))); // (under 10 s: not in the match history)
      await ui.locator('.tk-blbar .tk-leave').click();
      await poll(inBattle, { timeout: 15000 }).toBe(false);
      await poll(() => screen(page), { timeout: 10000 }).toBe('Lobby.Battles.List');
      await expect(ui.locator('.tk-blbar')).toHaveCount(0);
      // (with the columns hidden and Legacy Team Colors on, Tab pressed all the way in)
      await T(o => window.__tkTest.setSome(o), { legacyTeams: true, presets: withTab({ device: true, defence: true }) });
      await join('bravo', 45);
      await T(o => window.__tkTest.setSome(o), { legacyTeams: false, presets: withTab() });
    });

    if (resumedKey) await check('both Alfa recordings survived F5 and leaving the battle', async () => {
      await recordingsFor(client.replayRoot, 2, resumedKey);
      console.log('  Verified both completed Alfa segments');
    });

    await inside('Tab in Bravo with "Bravo on the right": your table on the right', async () => {
      await tabDown();
      try {
        const x = await T((c) => { const r = document.querySelector(`td.${c}nicknameCell`).getBoundingClientRect(); return (r.left + r.width / 2) / innerWidth; }, TAB);
        expect(x).toBeGreaterThan(0.5);
      } finally { await tabUp(); }
    });

    await inside('Tab with Legacy Team Colors in Bravo: the red block on top, your blue one below', () => legacyTab('bravo'));

    await inside('Battle messages cover wrapped text, including a row reused after a fade', async () => {
      const fits = await T(() => {
        // Use the game's styles without changing a row the game owns.
        const source = document.querySelector('.BattleMessagesComponentStyle-messageRow');
        const row = source.cloneNode(true), msg = row.querySelector('.BattleMessagesComponentStyle-message');
        row.style.cssText = 'width:10rem;opacity:1';
        msg.textContent = 'A long battle message that wraps across several lines. '.repeat(3);
        const covered = (minLines) => {
          const text = document.createRange();
          text.selectNodeContents(msg);
          const box = msg.getBoundingClientRect();
          return text.getClientRects().length >= minLines && text.getBoundingClientRect().bottom <= box.bottom
            && box.bottom <= row.getBoundingClientRect().bottom && getComputedStyle(row).opacity === '1';
        };
        source.parentNode.appendChild(row);
        try {
          const wrapped = covered(4);
          row.style.opacity = '0';
          row.style.maxHeight = '0px';
          const collapsed = row.offsetHeight === 0;
          row.style.transition = 'opacity 1s, max-height 1s 1s';
          row.style.opacity = '1';
          msg.textContent = 'Player has returned the flag';
          row.style.width = 'auto';
          return { wrapped, collapsed, reused: covered(1) };
        } finally { row.remove(); }
      });
      expect(fits).toEqual({ wrapped: true, collapsed: true, reused: true });
    });

    await inside('F8 over the battle: nothing unavailable, W in its search doesn\'t reach the tank', async () => {
      await client.press('F8');
      await expect(ui.locator('.panel')).toBeVisible();
      // (landed and rolled out: the tank may only just have appeared, or had its touch of W)
      await page.waitForTimeout(Math.max(0, 9000 - (Date.now() - joined)));
      let last = -1;
      await poll(async () => { const d = (await state()).dist, still = d === last; last = d; return still; }, { intervals: [800] }).toBe(true);
      const d0 = (await state()).dist;
      await search.focus();
      await page.keyboard.down('w'); await page.waitForTimeout(300); await page.keyboard.up('w');
      await expect(search).toHaveValue(/w/);
      await page.waitForTimeout(400);
      expect((await state()).dist - d0, 'the tank stood still').toBeLessThan(5);
      await search.fill('battle');
      expect(await ui.locator('.found .tag', { hasText: 'unavailable' }).count()).toBe(0);
      await client.press('F8');
      await expect(ui.locator('.panel')).toBeHidden();
    });

    // Spend part of Bravo's round on the editor. No extra join or round.
    await inside('HUD editor: single drag, group HTML with radar and scoreboard, undo and redo', () =>
      checkHudEditor(page, async () => {
        await client.press('F8');
        await ui.locator('.tile', { hasText: 'Battle HUD' }).first().click({ timeout: 3000 });
        await ui.getByText('Edit layout', { exact: true }).click({ timeout: 3000 });
        await poll(async () => (await state()).edit, { timeout: 2500 }).toBe(true);
      }));

    await inside('pause menu: its keys; the battle list over the battle on your battle, its bar, Esc back', async () => {
      await pauseMenu();
      const keys = await page.locator('.BattlePauseMenuComponentStyle-hotKey').allInnerTexts();
      for (const k of ['F', 'B', 'F2']) expect(keys, 'the keys on the pause menu').toContain(k);
      await client.press('b');
      await poll(async () => (await state()).list, { timeout: 15000 }).toBe(true);
      const bar = ui.locator('.tk-blbar');
      await expect(bar).toBeVisible({ timeout: 15000 });
      await expect(card, 'your battle selected').toBeVisible({ timeout: 10000 });
      const left = async () => { const m = /(\d+):(\d\d)/.exec(await bar.locator('.tk-afk').innerText()); return m ? m[1] * 60 + +m[2] : -1; };
      const a = await left();
      expect(a).toBeGreaterThan(30);
      await poll(left, { timeout: 4000, message: 'the AFK time runs' }).toBeLessThan(a);
      await blur();
      await client.press('Escape');
      await poll(async () => (await state()).list, { message: 'Esc: back to the battle' }).toBe(false);
      await expect(bar).toHaveCount(0);
      expect(await inBattle()).toBe(true);
    });

    // Open the panel only. Never select anyone or send an invitation.
    const panelFromList = async (name, via) => {
      const invite = name === 'Invite friends';
      const selector = invite ? '[data-tk-panel="invite"]' : '[data-tk-panel="friends"]';
      await pauseMenu();
      await client.press('b');
      await poll(async () => (await state()).list, { timeout: 15000 }).toBe(true);
      await expect(card).toBeVisible();
      await blur();
      if (via === 'key') await client.press(invite ? 'i' : 'f');
      else if (invite) await page.locator('.BattleComponentStyle-canvasContainer .BattleInfoComponentStyle-invite > :last-child:not(:first-child)').click();
      else {
        const strip = page.locator('.BattleComponentStyle-canvasContainer [data-tk-lfstrip][data-ok]').first();
        if (await strip.getAttribute('data-open') === null) await strip.locator('[data-tk-lftab]').click();
        await strip.locator('.FooterComponentStyle-friendButton').click();
      }
      await expect(page.locator(selector)).toBeVisible({ timeout: 6000 });
      await page.waitForTimeout(350);
      await page.screenshot({ path: path.join(shots, `${name.toLowerCase()} over list ${via}.png`) });
      const behind = () => T((sel) => {
        const layer = document.querySelector(sel)?.closest('[data-tk-panelov="root"]');
        const host = layer?.previousElementSibling;
        const list = host?.shadowRoot?.querySelector('.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick');
        return !!(host?.inert && list?.getBoundingClientRect().width && getComputedStyle(host).isolation === 'isolate'
          && getComputedStyle(layer).backdropFilter.includes('blur'));
      }, selector);
      await poll(behind, { timeout: 2500 }).toBe(true);
      await blur();
      const history = page.locator('[data-tk-invhistory]');
      await page.locator('[data-tk-invtab]').click();
      await expect(history).toBeVisible();
      await poll(behind).toBe(true);
      expect(await inBattle()).toBe(true);
      if (invite) await page.locator('[data-tk-invtab]').click();
      else await client.press('e');
      await expect(history).toHaveCount(0);
      if (!invite && via === 'key') {
        await client.press('e');
        await poll(() => screen(page)).toBe('Lobby.Friends.Request');
        await expect(page.locator('[data-tk-reqtitle]')).toBeVisible();
        await poll(behind).toBe(true);
        await page.screenshot({ path: path.join(shots, 'friends requests.png') });
        await client.press('q');
        await poll(() => screen(page)).toBe('Lobby.Friends.List');
        await expect(page.locator('.FriendListComponentStyle-scrollCommunity')).toBeVisible();
        await poll(behind).toBe(true);
      }
      if (!invite && via === 'button') {
        // Simulate an invitation to this very test battle. Only view the card.
        await T(() => {
          const b = window.__tkTest.snap();
          window.__tkHud.inviteReceived({ battle: b.battle, map: b.map, mode: b.mode, priv: true }, 'Solo history test');
        });
        await page.locator('[data-tk-invtab]').click();
        await history.locator('button').filter({ hasText: 'Solo history test' }).click({ timeout: 4000 });
        await expect(history).toHaveCount(0);
        expect(await inBattle()).toBe(true);
      } else await client.press('Escape');
      await expect(page.locator('#tk-battlelistcopy')).toHaveCount(0, { timeout: 3000 });
      await poll(async () => (await state()).list, { timeout: 4000 }).toBe(true);
      await poll(() => screen(page)).toBe('Lobby.Battles.List');
      await expect(page.locator('.ProBattlesComponentStyle-battlesContainer').first()).toBeVisible({ timeout: 5000 });
      try { await expect(card).toBeVisible({ timeout: 5000 }); } catch (err) {
        await page.screenshot({ path: path.join(shots, `missing battle after ${name} ${via}.png`) }).catch(() => {});
        throw err;
      }
      await client.press('Escape');
      await poll(() => screen(page)).toBe('Battle');
      await expect(page.locator(HUD).first()).toBeVisible();
      await page.waitForTimeout(600); // Let backToBattle's 500 ms fallback finish before reopening the list.
    };
    for (const name of ['Friends', 'Invite friends']) for (const via of ['key', 'button']) {
      await inside(`${name} from the battle list (${via}): the list behind the panel, Esc back to the list`, () => panelFromList(name, via));
    }

    await inside('pause menu: the account switcher (F2) opens and closes, you stay in the battle', async () => {
      await pauseMenu();
      await client.press('F2');
      await expect(page.locator('[data-tk-acc]')).toBeVisible();
      await client.press('Escape');
      await expect(page.locator('[data-tk-acc]')).toHaveCount(0);
      expect(await inBattle()).toBe(true);
    });

    const pauseItem = (re) => page.locator('.BattlePauseMenuComponentStyle-menuButton').filter({ hasText: re }).first().click();
    await inside('pause menu: Invite friends (F) as a panel over the battle, Esc back', async () => {
      await pauseMenu();
      await client.press('f');
      await expect(page.locator('[data-tk-panel="invite"]')).toBeVisible({ timeout: 10000 });
      await page.locator('[data-tk-invtab]').click();
      await expect(page.locator('[data-tk-invhistory]')).toBeVisible();
      await expect(page.locator('#tk-battlelistcopy')).toHaveCount(0);
      expect(await inBattle()).toBe(true);
      await blur();
      await client.press('Escape');
      await poll(() => page.locator('[data-tk-panel]').count(), { message: 'the panel closes' }).toBe(0);
      await poll(() => screen(page)).toBe('Battle');
    });

    await inside('pause menu: the settings as a panel over the battle, with the client\'s profiles', async () => {
      await pauseMenu();
      await pauseItem(/^options$/i);
      await expect(page.locator('.SettingsComponentStyle-blockContentOptions')).toBeVisible({ timeout: 10000 });
      await settingsTab(page, /^game$/);
      await expect(page.locator('[data-tk-profiles]')).toBeVisible();
      expect(await inBattle()).toBe(true);
      await client.press('Escape');
      await expect(page.locator('.SettingsComponentStyle-blockContentOptions')).toHaveCount(0);
    });

    await inside('pause menu: the garage during a battle, its number keys there and gone again in the battle', async () => {
      await pauseMenu();
      await client.press('i');
      await poll(() => screen(page), { timeout: 20000 }).toMatch(/^Garage/);
      await poll(() => T(() => window.__tkTest.numKeys()), { timeout: 10000 }).toEqual([1, 2, 3, 4, 5, 6]);
      await T(() => window.__tkTest.store().cas(window.__tkNav.toBattle()));
      await poll(() => screen(page), { timeout: 10000 }).toBe('Battle');
      expect(await T(() => window.__tkTest.numKeys())).toEqual([]);
    });

    await inside('the round ends: end screen with the battle, the result, your stats, see-through', async () => {
      const until = Date.now() + (ROUND_MIN * 60 + 30) * 1000;
      for (;;) {
        const s = await snap();
        if (!s) {
          client.interrupted = new Error('Out of the battle before the round ended, results checks stopped');
          throw client.interrupted;
        }
        if (s.done) break;
        if (Date.now() > until) throw new Error('the round didn\'t end');
        await page.waitForTimeout(500);
      }
      await expect(page.locator(KILLS)).toBeVisible({ timeout: 15000 });
      const bar = page.locator('[data-tk-endbar]');
      await expect(bar).toContainText(NAME);
      await expect(bar).toContainText('DRAW');
      await expect(bar).toContainText(/Duration\s*\d:\d\d/i);
      await expect(page.locator('[data-tk-mystats]')).toContainText(/Distance/i);
      await poll(() => T(() => document.documentElement.hasAttribute('data-tk-endsee'))).toBe(true);
      // the strip and the footer sit on the panel
      const fit = await T((k) => { const r = (q) => document.querySelector(q).getBoundingClientRect(); const p = r(k), b = r('[data-tk-endbar]'), f = r('[data-tk-mystats]');
        return { bar: b.left >= p.left && b.right <= p.right && b.top >= p.top, foot: Math.abs(f.left - p.left) < 2 && Math.abs(f.width - p.width) < 2 && Math.abs(f.top - p.bottom) < 2 }; }, KILLS);
      expect(fit).toEqual({ bar: true, foot: true });
    });

    // (Legacy Team Colors' results: made-up players added to the game's own table, only in this page; really in Bravo, and as
    // if in Alfa: your team as the patch reads it)
    for (const team of ['bravo', 'alfa']) {
      if (wanted('end screen')) await check(`end screen with Legacy Team Colors, in ${team}: Alfa red on top, Bravo blue below, white GS`, async () => {
        if (stop) throw new Error(`skipped: ${stop}`);
        await T((alfa) => {
          window.__tkTest.setSome({ legacyTeams: true });
          const side = window.__tkSideReal = window.__tkSideReal || window.__tkTeamSide;
          window.__tkTeamSide = (on) => (side(on) < 0 ? -1 : alfa ? 0 : 1);
        }, team === 'alfa');
        expect(await players(3, 3)).toBe('');
        const want = team === 'alfa' ? { n: [3, 3], me: 'top' } : { n: [3, 3], me: 'bottom' };
        const look = () => T((k) => {
          const rows = [...document.querySelectorAll(`${k} tbody > tr`)], gap = rows.findIndex((r) => r.id === 'teamRowSpace');
          const data = (l) => l.filter((r) => r.id !== 'rowSpace' && r.id !== 'teamRowSpace');
          const top = data(rows.slice(0, gap)), low = data(rows.slice(gap));
          const hue = (e) => { const c = getComputedStyle(e), m = /rgba?\((\d+), (\d+), (\d+)/.exec(c.backgroundImage !== 'none' ? c.backgroundImage : c.backgroundColor); return +m[1] > +m[3] ? 'red' : 'blue'; };
          const h2 = document.querySelector(`${k} [data-tk-head2]`), th = document.querySelector(`${k} thead tr`);
          const mid = (e) => [...e.children].map((x) => { const b = x.getBoundingClientRect(); return Math.round(b.left + b.width / 2); });
          return { n: [top.length, low.length], me: top.some((r) => r.id === 'selfUserBg') ? 'top' : low.some((r) => r.id === 'selfUserBg') ? 'bottom' : '',
            rows: [...new Set(top.map(hue))].join() + '/' + [...new Set(low.map(hue))].join(), bars: h2 ? `${hue(th)}/${hue(h2)}` : 'no second bar', heads: document.querySelectorAll('[data-tk-head2]').length,
            lined: !!h2 && mid(h2).every((x, i) => Math.abs(x - mid(th)[i]) <= 1),
            gs: [...new Set([...document.querySelectorAll(`${k} tbody td:nth-child(2) > span`)].map((x) => getComputedStyle(x).color))].join() };
        }, KILLS);
        const good = { ...want, rows: 'red/blue', bars: 'red/blue', heads: 1, lined: true, gs: 'rgb(255, 255, 255)' };
        await poll(look).toEqual(good);
        // (the footer right under the panel)
        expect(await T((k) => Math.abs(document.querySelector('[data-tk-mystats]').getBoundingClientRect().top - document.querySelector(k).getBoundingClientRect().bottom), KILLS)).toBeLessThan(2);
        // a title of the second bar sorts like the game's own; the teams stay where they are
        const order = () => T((k) => [...document.querySelectorAll(`${k} tbody td:nth-child(3)`)].map((x) => x.textContent).join(), KILLS);
        const was = await order();
        await page.locator(`${KILLS} [data-tk-head2] > div`).nth(2).click();
        await poll(order).not.toBe(was);
        expect(await look()).toEqual(good);
        await page.locator(`${KILLS} [data-tk-head2] > div`).nth(2).click();
        await poll(order).toBe(was);
      });
    }
    // (his picture 2026-12-07: bars next to teams of 4 and 3 with everybody in view; a 9 999's glow in the last row, odd window sizes)
    if (wanted('end screen')) await check('end screen: no scroll bars while everybody fits, at any window size', async () => {
      if (stop) throw new Error(`skipped: ${stop}`);
      const win = (size) => app.evaluate(({ BrowserWindow }, s) => {
        const w = BrowserWindow.getAllWindows().find((x) => x.getTitle() === 'Tanki Online');
        if (s) { if (w.isMaximized()) w.unmaximize(); w.setContentSize(s[0], s[1]); } else w.maximize();
      }, size);
      await T(() => { if (window.__tkSideReal) window.__tkTeamSide = window.__tkSideReal; window.__tkTest.setSome({ legacyTeams: false }); });
      const bars = () => T((k) => [...document.querySelectorAll(`${k} tbody`)].filter((b) => b.querySelector('td')).map((b) => ({ bar: b.offsetWidth - b.clientWidth, over: b.scrollHeight - b.clientHeight, h: b.getBoundingClientRect().height,
        em: parseFloat(getComputedStyle(b).fontSize), rows: [...b.rows].map((r) => r.getBoundingClientRect().height).slice(0, 3), show: b.style.getPropertyValue('--tk-endshow') })), KILLS);
      const bad = [];
      try {
        for (const gs of [9999, 7034]) for (const size of [null, [1600, 900], [1366, 768], [1283, 791], [1187, 703], [1111, 667]]) {
          await win(size);
          await page.waitForTimeout(500);
          await T((v) => { if (window.__tkFake) window.__tkFake.gs = v; }, gs);
          for (const [a, b] of [[4, 3], [2, 4]]) {
            expect(await players(a, b)).toBe('');
            await page.waitForTimeout(400); // (a tick of the client's)
            const now = await bars();
            expect(now.length).toBe(2);
            if (now.some((x) => x.bar)) bad.push({ size, gs, teams: [a, b], now });
          }
        }
      } finally { await win(null); await T(() => { if (window.__tkFake) window.__tkFake.gs = null; }); await page.waitForTimeout(500); }
      expect(bad).toEqual([]);
    });
    // (each team scrolls on its own: the wheel over one moves only that one; titles, strip and your stats stay)
    for (const legacy of [true, false]) {
      if (wanted('end screen')) await check(`end screen, 20 v 20${legacy ? ' with' : ' without'} Legacy Team Colors: each team scrolls on its own`, async () => {
        if (stop) throw new Error(`skipped: ${stop}`);
        if (!legacy) {
          await T(() => { if (window.__tkSideReal) window.__tkTeamSide = window.__tkSideReal; window.__tkTest.setSome({ legacyTeams: false }); });
          await poll(() => T(() => document.querySelectorAll('[data-tk-head2]').length + document.documentElement.hasAttribute('data-tk-legacyend'))).toBe(0);
        }
        const look = () => T((k) => {
          const box = document.querySelector(k), p = box.getBoundingClientRect(), f = document.querySelector('[data-tk-mystats]').getBoundingClientRect();
          const all = [...box.querySelectorAll('tbody')], teams = all.filter((b) => b.querySelector('td'));
          return { bodies: all.length, between: all[1] && [...all[1].rows].map((r) => r.id).join(), n: teams.map((b) => [...b.rows].filter((r) => r.cells.length).length), more: teams.map((b) => b.offsetWidth > b.clientWidth),
            even: new Set(teams.map((b) => b.clientHeight)).size === 1, panel: box.scrollHeight <= box.clientHeight + 1, foot: Math.abs(f.top - p.bottom) < 2 && f.bottom <= innerHeight };
        }, KILLS);
        expect(await players(6, 6)).toBe('');
        await poll(look).toEqual({ bodies: 3, between: 'teamRowSpace', n: [6, 6], more: [false, false], even: true, panel: true, foot: true });
        expect(await players(20, 20)).toBe('');
        await poll(look).toEqual({ bodies: 3, between: 'teamRowSpace', n: [20, 20], more: [true, true], even: true, panel: true, foot: true });
        // (both start at the top)
        if (legacy) expect(await T((k) => [...document.querySelectorAll(`${k} tbody`)].map((b) => b.scrollTop), KILLS)).toEqual([0, 0, 0]);
        await T((k) => document.querySelectorAll(`${k} tbody`).forEach((b) => { b.scrollTop = 0; }), KILLS);
        await page.screenshot({ path: path.join(shots, `end screen 20 v 20${legacy ? ' legacy' : ''}.png`) });
        const heads = () => T((k) => [...document.querySelectorAll(`${k} thead, ${k} [data-tk-head2]`)].map((h) => Math.round(h.getBoundingClientRect().top)).join(), KILLS);
        const was = await heads();
        for (const i of [0, 2]) {
          const body = page.locator(`${KILLS} tbody`).nth(i);
          await body.hover();
          await page.mouse.wheel(0, 3000);
          await poll(() => body.evaluate((b) => Math.round(b.scrollHeight - b.clientHeight - b.scrollTop)), { message: `team ${i ? 2 : 1} scrolled to its end` }).toBeLessThanOrEqual(1);
          if (!i) expect(await page.locator(`${KILLS} tbody`).nth(2).evaluate((b) => b.scrollTop), 'the other team stays').toBe(0);
        }
        expect(await heads(), 'the titles stay').toBe(was);
        await page.screenshot({ path: path.join(shots, `end screen scrolled${legacy ? ' legacy' : ''}.png`) });
      });
    }

    if (wanted('end screen')) await check('end screen: the screenshot button saves the window', async () => {
      if (stop) throw new Error(`skipped: ${stop}`);
      // (under the stats footer, right edges in line, inside the window, nothing of the game's buttons under it)
      const at = await T((k) => {
        const q = (s) => { const e = document.querySelector(s); const r = e && e.getBoundingClientRect(); return r && r.width ? { l: r.left, r: r.right, t: r.top, b: r.bottom } : null; };
        const nav = [...document.querySelectorAll('[class*="BattleResultNavigationComponentStyle-button"]')].map((e) => e.getBoundingClientRect()).map((r) => ({ l: r.left, r: r.right, t: r.top, b: r.bottom }));
        return { table: q(k), foot: q('[data-tk-mystats]'), btn: q('body > [data-tk-endshot]'), save: q('[data-tk-endkeep]'), nav, h: innerHeight };
      }, KILLS);
      expect(Math.abs((at.save || at.btn).r - at.table.r), 'right edges in line').toBeLessThanOrEqual(1);
      if (at.save) expect(at.btn.r, 'camera left of Save replay').toBeLessThan(at.save.l);
      expect(at.btn.t, 'under the footer').toBeGreaterThan(at.foot ? at.foot.b : at.table.b);
      expect(at.btn.b, 'inside the window').toBeLessThanOrEqual(at.h);
      expect(at.nav.filter((n) => n.l < at.btn.r && n.r > at.btn.l && n.t < at.btn.b && n.b > at.btn.t), 'not over a button of the game').toEqual([]);
      await page.screenshot({ path: path.join(shots, 'end screen button.png') });
      await page.locator('body > [data-tk-endshot]').click();
      await expect(page.locator('[data-tk-shotnote][data-file]')).toHaveText(/Screenshot saved/);
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(shots, 'end screen card.png') });
      const dir = path.join(tmp, 'Goku\'s Tanki Tweaks');
      const files = fs.readdirSync(dir);
      expect(files.length).toBe(1);
      expect(files[0]).toMatch(/^Tanki Sandbox.* CTF \d{4}-\d\d-\d\d \d\d-\d\d-\d\d\.png$/);
      expect(fs.statSync(path.join(dir, files[0])).size).toBeGreaterThan(100000);
    });

    // Only finished files belonging to this run count. Pending Manual saves don't.
    if (!only) await check('replays: one file per connection, two history entries, no session hash', async () => {
      if (stop) throw new Error(`skipped: ${stop}`);
      const recorded = await recordingsFor(client.replayRoot, resumedKey ? 3 : 2, resumedKey);
      expect(new Set(recorded.map((r) => r.meta.entry.key)).size, 'one distinct match per stay').toBe(2);
    });

    if (!only) await check('after the battle: nothing left of it, the match history has both, the perf line is in the log', async () => {
      if (stop) throw new Error(`skipped: ${stop}`);
      await blur();
      await client.press('Escape'); // (the end screen's own: to the lobby)
      await poll(inBattle, { timeout: 20000 }).toBe(false);
      await poll(() => screen(page), { timeout: 10000 }).toMatch(/^Lobby\./);
      await poll(() => T(() => document.querySelectorAll('[data-tk-endbar], [data-tk-mystats], [data-tk-endshot], #tk-battletimer.on, .tk-flagtimer.on').length), { message: 'the client\'s battle parts' }).toBe(0);
      const had = new Set(keep.hist.map((x) => x.key));
      const fresh = async () => (await T(() => window.__tkTest.history())).filter((x) => !had.has(x.key));
      await poll(async () => (await fresh()).map((x) => x.result).sort(), { timeout: 10000 }).toEqual(['draw', 'left']);
      await poll(() => client.log().filter((l) => /perf battle/.test(l)).length, { timeout: 10000 }).toBeGreaterThan(0);
      const perf = client.log().filter((l) => /perf battle/.test(l)).pop();
      const share = parseFloat((/client ([\d.]+) %/.exec(perf) || [])[1]);
      console.log(`  (${perf.slice(perf.indexOf('perf battle'))})`);
      expect(share, 'the client\'s share of the time').toBeLessThan(6);
      // (the client keeps the game stores it has seen: not one more per battle, they'd never be freed)
      const stores = await T(() => window.__tkHud._stores.length);
      console.log(`  (game stores kept: ${stores})`);
      expect(stores, 'game stores kept after two battles').toBeLessThanOrEqual(2);
    });
  } finally {
    try {
      if (attemptedJoin && !page.isClosed()) {
        let exit;
        await poll(async () => {
          exit = await T(exitPrivateRound, NAME).catch(() => false);
          return exit !== false;
        }, { timeout: 90000, intervals: [250, 500, 1000], message: 'leaving the private battle' }).toBe(true);
        if (exit === 'disconnected') {
          console.log('  Disconnected before lobby, no automatic retry');
          client.interrupted ||= new Error('Disconnected before returning to the lobby');
        } else console.log('  Confirmed lobby before closing the client');
      }
      if (!client.interrupted) {
        await T((l) => window.__tkTest.setPresets(l), mine);
        const back = Object.fromEntries(Object.keys(RUN).map((k) => [k, keep.set[k]]));
        await T((o) => window.__tkTest.setSome(o), back);
        await page.waitForTimeout(1500); // (the last battle's entry is in)
        await T((l) => window.__tkTest.historySet(l), keep.hist);
        if (!client.interrupted) client.keepFiles(false);
      }
    } finally {
      page.off('domcontentloaded', interrupted);
      client.monitorBattle = false;
      try { await clip.write(client, hadClip); } finally {
        try { await app.evaluate(({ app: a }, d) => a.setPath('pictures', d), pictures); }
        finally { fs.rmSync(tmp, { recursive: true, force: true }); }
      }
    }
  }
  await check('nothing froze in the battle, no endless loop', async () => {
    expect(client.log().filter((l) => /frozen|endless loop|stood still|crash log written/.test(l))).toEqual([]);
  });
  await check('your presets, settings and match history as they were', async () => {
    const now = await T(() => window.__tkTest.settings());
    for (const k of Object.keys(RUN)) expect(now[k], k).toEqual(keep.set[k]);
    expect((now.battlePresets || []).length).toBe(mine.length);
    await poll(async () => (await T(() => window.__tkTest.history())).map((x) => x.key)).toEqual(keep.hist.map((x) => x.key));
  });
};
module.exports.exitPrivateRound = exitPrivateRound;
