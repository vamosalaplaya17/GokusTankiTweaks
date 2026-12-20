/*
 * Friends' online status stays right (patch friendsLive, 0.2.19): with a second saved account that is your friend.
 * The game stops listening 60 s after the friends list closes; unpatched, a friend who went offline after that still
 * showed ONLINE for ~30 s when the list opened again. ~3 minutes (two 65 s waits). TK_TEST_ALT=<name> picks the account.
 */
const { expect, poll, check, home, screen, lobbyReady, clearPopups } = require('../client.js');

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

async function savedFriend(client) {
  const { page } = client;
  const me = await page.evaluate(() => window.__tkTest.me());
  const accounts = (await page.evaluate(() => window.__tkTest.accounts())).filter((a) => a.saved && a.key !== me.key && !a.elsewhere
    && (!process.env.TK_TEST_ALT || a.name.toLowerCase() === process.env.TK_TEST_ALT.toLowerCase()));
  await openFriends(client);
  await expect(page.locator(SEARCH).first(), 'the friends list\'s search field').toBeVisible();
  try {
    for (const a of accounts) {
      await search(page, a.name);
      if (await poll(() => status(page, a.key), { timeout: 2000 }).toBe('OFFLINE').then(() => true, () => false)) return a;
    }
    throw new Error('No offline saved friend account available');
  } finally { await closeFriends(client); }
}

async function openSavedFriend(client, alt) {
  const { app, page } = client;
  const [other, result] = await Promise.all([
    app.waitForEvent('window', { timeout: 60000 }),
    page.evaluate(k => window.__tkTest.openAccount(k), alt.key),
  ]);
  expect(result).toBe('opened');
  await lobbyReady(other);
  await clearPopups(other);
  expect(await other.evaluate(k => window.__tkTest.me()?.key === k && !window.__tkTest.inBattle(), alt.key)).toBe(true);
  return other;
}

module.exports = async function friends(client) {
  const { page, app } = client;
  let alt = null;
  await check('a second saved account that is your friend', async () => { alt = await savedFriend(client); });
  if (!alt) return;

  let altPage = null;
  await check('saved friend logs in in its own window and shows ONLINE', async () => {
    await page.waitForTimeout(WAIT);
    altPage = await openSavedFriend(client, alt);
    await openFriends(client, alt.name);
    await poll(() => status(page, alt.key), { timeout: 10000 }).toBe('ONLINE');
    await closeFriends(client);
  });
  if (!altPage) return;

  await check('Invitation History survives reopening Friends and stays local to the active window', async () => {
    await openFriends(client);
    const tab = page.locator('[data-tk-invtab]');
    const history = page.locator('[data-tk-invhistory]');
    for (let i = 0; i < 2; i++) {
      await tab.click();
      await expect(history).toHaveCount(1);
      await expect(history).toBeVisible();
      await expect(altPage.locator('[data-tk-invhistory]')).toHaveCount(0);
      await client.press('e');
      await expect(history).toHaveCount(0);
      await closeFriends(client);
      if (!i) await openFriends(client);
    }
  });

  await check('saved friend closed after the list was closed > 60 s: OFFLINE at once', async () => {
    await page.waitForTimeout(WAIT);
    await app.evaluate(({ BrowserWindow }, name) => { const w = BrowserWindow.getAllWindows().find((x) => x.__tkAcc === name); if (w) w.close(); }, alt.name);
    await page.waitForTimeout(3000);
    const t0 = Date.now();
    await openFriends(client, alt.name);
    // (unpatched: ONLINE for ~30 s; patched: the offline came while the list was closed)
    await poll(() => status(page, alt.key), { timeout: 5000 }).toBe('OFFLINE');
    console.log(`  Saved friend OFFLINE ${((Date.now() - t0) / 1000).toFixed(1)} s after opening the list`);
    await closeFriends(client);
  });
};
module.exports.savedFriend = savedFriend;
module.exports.openSavedFriend = openSavedFriend;
