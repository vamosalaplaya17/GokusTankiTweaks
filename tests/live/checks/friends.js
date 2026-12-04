/*
 * Friends' online status stays right (patch friendsLive, 0.2.19): with a second saved account that is your friend.
 * The game stops listening 60 s after the friends list closes; unpatched, a friend who went offline after that still
 * showed ONLINE for ~30 s when the list opened again. ~3 minutes (two 65 s waits). TK_TEST_ALT=<name> picks the account.
 */
const { expect, poll, check, home, screen, lobbyReady } = require('../client.js');

const WAIT = 65000; // (past the game's 60 s unsubscribe)
const SEARCH = '.FriendListComponentStyle-containerFriends .SearchInputComponentStyle-searchInput input, .FriendListComponentStyle-containerFriends input.SearchInputComponentStyle-searchInput';

/** The friend row's status (ONLINE / OFFLINE ...) by the friend's id (hex), or null when not in the list. */
const status = (page, key) => page.evaluate((k) => {
  const box = [...document.querySelectorAll('.FriendListComponentStyle-blockOnline')].find((b) => { const r = b.closest('[id]'); return r && r.id.toLowerCase() === k; });
  return box ? box.innerText.trim().split('\n')[0].trim().toUpperCase() : null;
}, key);

/** Types into the friends list's search (the list only draws the rows in view: an offline friend far down isn't there). */
async function search(page, text) {
  const field = page.locator(SEARCH).first();
  await field.fill(text);
  await page.waitForTimeout(150); // (the rows follow the search a moment later; the status checks poll on)
}

async function openFriends(client, name) {
  await home(client);
  await client.press('F');
  await poll(() => screen(client.page)).toMatch(/^Lobby\.Friends\./);
  await expect(client.page.locator('.FriendListComponentStyle-blockOnline').first()).toBeVisible();
  if (name) await search(client.page, name);
}
async function closeFriends(client) {
  await search(client.page, '').catch(() => {});
  await client.page.evaluate(() => document.activeElement && document.activeElement.blur());
  await client.press('Escape');
  await poll(() => screen(client.page)).toBe('Lobby.Home');
}

module.exports = async function friends(client) {
  const { page, app } = client;
  let alt = null;

  await check('a second saved account that is your friend', async () => {
    const me = await page.evaluate(() => window.__tkTest.me());
    const accounts = (await page.evaluate(() => window.__tkTest.accounts())).filter((a) => a.saved && a.key !== me.key && !a.elsewhere
      && (!process.env.TK_TEST_ALT || a.name.toLowerCase() === process.env.TK_TEST_ALT.toLowerCase()));
    await openFriends(client);
    await expect(page.locator(SEARCH).first(), 'the friends list\'s search field').toBeVisible();
    for (const a of accounts) {
      await search(page, a.name);
      // (the row may follow the search a moment later)
      if (await poll(() => status(page, a.key), { timeout: 1500 }).not.toBeNull().then(() => true, () => false)) { alt = a; break; }
    }
    expect(alt, `none of the ${accounts.length} other saved account(s) is in your friends list (or TK_TEST_ALT not found)`).toBeTruthy();
    expect(await status(page, alt.key), `${alt.name} must be offline at the start`).toBe('OFFLINE');
    await closeFriends(client);
  });
  if (!alt) return;

  let altPage = null;
  await check(`${alt.name} logs in (own window): ONLINE in the friends list`, async () => {
    await page.waitForTimeout(WAIT);
    const opened = app.waitForEvent('window', { timeout: 60000 });
    expect(await page.evaluate((k) => window.__tkTest.openAccount(k), alt.key)).toBe('opened');
    altPage = await opened;
    await lobbyReady(altPage);
    await openFriends(client, alt.name);
    await poll(() => status(page, alt.key), { timeout: 10000 }).toBe('ONLINE');
    await closeFriends(client);
  });
  if (!altPage) return;

  await check(`${alt.name} closed after the list was closed > 60 s: OFFLINE at once`, async () => {
    await page.waitForTimeout(WAIT);
    await app.evaluate(({ BrowserWindow }, name) => { const w = BrowserWindow.getAllWindows().find((x) => x.__tkAcc === name); if (w) w.close(); }, alt.name);
    await page.waitForTimeout(3000);
    const t0 = Date.now();
    await openFriends(client, alt.name);
    // (unpatched: ONLINE for ~30 s; patched: the offline came while the list was closed)
    await poll(() => status(page, alt.key), { timeout: 5000 }).toBe('OFFLINE');
    console.log(`  ${alt.name} OFFLINE ${((Date.now() - t0) / 1000).toFixed(1)} s after opening the list`);
    await closeFriends(client);
  });
};
