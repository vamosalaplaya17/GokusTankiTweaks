// The friends list as a panel like the settings (0.2.19, setting settingsOverlay): the card drawn behind its contents, the
// screen it came from behind it (main menu / battle list), the REQUEST tab, a click beside. Looks only: nothing sent,
// no request accepted or declined.
const { expect, poll, check, home, screen } = require('../client.js');

const CARD = '[data-tk-panel="friends"]';

/** The drawn card's rectangle (from its measured vars) and the window's size. */
const card = (page) => page.evaluate((sel) => {
  const b = document.querySelector(sel);
  if (!b || !b.style.getPropertyValue('--tk-pw')) return null;
  const r = b.getBoundingClientRect(), v = (k) => parseFloat(b.style.getPropertyValue(k));
  return { left: r.left + v('--tk-pl'), top: r.top + v('--tk-pt'), width: v('--tk-pw'), height: v('--tk-ph'), W: innerWidth, H: innerHeight };
}, CARD);

/** The copy of a screen behind the panel: which one it is (shadow root #tk-menucopy). */
const copy = (page) => page.evaluate(`(${(tabsTop) => {
  const h = document.getElementById('tk-menucopy');
  if (!h || getComputedStyle(h).display === 'none') return null;
  const r = h.shadowRoot;
  const t = r.querySelector('[class*="ProBattlesComponentStyle-battlesContainer"]');
  return { menu: !!r.querySelector('[class*="MainScreenComponentStyle-playButtonContainer"]'), list: !!t, tabsTop: tabsTop(r),
    presets: !!r.querySelector('[data-tk-presetbtn]') };
}})(${tabsTop})`);
/** The battle list's format tab row (its "PRO BATTLES" text), its top; in the page or in the copy's shadow root. */
function tabsTop(root) {
  // (by its own text: with the number of battles next to it the label has children)
  const own = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
  const el = [...root.querySelectorAll('*')].find((e) => /^pro battles$/i.test(own(e)) && e.getClientRects().length);
  return el ? Math.round(el.getBoundingClientRect().top) : null;
}

async function openFriends(client) {
  await client.press('F');
  await poll(() => screen(client.page)).toMatch(/^Lobby\.Friends\./);
  await poll(() => card(client.page), { timeout: 10000 }).toBeTruthy();
}

/** A click on the screen's bare background, left of the card, half way down. */
async function clickBeside(page) {
  const c = await card(page);
  await page.mouse.click(Math.max(5, c.left / 2), c.top + c.height / 2);
}

module.exports = async function panels(client) {
  const { page } = client;
  if ((await page.evaluate(() => window.__tkTest.settings().settingsOverlay)) === false) return;

  await check('friends list from the main menu: a card like the settings, the main menu behind, steady height', async () => {
    await home(client);
    await page.mouse.move(960, 600);
    await openFriends(client);
    const c = await card(page);
    expect(c.left, 'inside the window').toBeGreaterThan(0);
    expect(c.left + c.width).toBeLessThan(c.W);
    expect(c.top + c.height, 'above the window\'s bottom').toBeLessThan(c.H);
    // (the blur on the screen's own layer, the main menu's copy under it)
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('[data-tk-panelov="root"]')).backdropFilter)).toMatch(/blur/);
    expect(await copy(page), 'the main menu behind the card').toMatchObject({ menu: true, list: false });
    // (the list comes in two steps (online friends first): the card keeps its height, his find 2026-12-02)
    await page.waitForTimeout(2000);
    expect((await card(page)).height, 'the card didn\'t grow').toBe(c.height);
  });

  await check('friends list, REQUEST tab: as wide as the friends tab, a title with the number, the table lined up', async () => {
    if (!/^Lobby\.Friends\./.test(await screen(page))) await openFriends(client);
    const friendsCard = await card(page);
    await page.keyboard.press('e');
    await poll(() => screen(page)).toBe('Lobby.Friends.Request');
    await poll(() => page.locator('[data-tk-reqtitle]').count()).toBe(1);
    const c = await card(page);
    expect(Math.round(c.left), 'same left as the friends tab').toBe(Math.round(friendsCard.left));
    expect(Math.round(c.width), 'same width as the friends tab').toBe(Math.round(friendsCard.width));
    const v = await page.evaluate((sel) => {
      const b = document.querySelector(sel);
      const head = b.querySelector(':scope > [class*="FriendRequestComponentStyle-blockInformationCommunity"]').getBoundingClientRect();
      const table = b.querySelector(':scope > .TableComponentStyle-table');
      const thead = b.querySelector('.TableComponentStyle-thead');
      return { title: document.querySelector('[data-tk-reqtitle] b').textContent, rows: b.querySelectorAll('.TableComponentStyle-tBody > tr').length,
        headLeft: head.left, tableLeft: table ? table.getBoundingClientRect().left : head.left, theadShown: !!thead && getComputedStyle(thead).display !== 'none' };
    }, CARD);
    expect(v.title, 'the title counts the requests').toBe(String(v.rows));
    expect(Math.abs(v.tableLeft - v.headLeft), 'the table lined up with the header row').toBeLessThanOrEqual(1);
    expect(v.theadShown, 'no NAME / ACTION row').toBe(false);
    await page.keyboard.press('q');
    await poll(() => screen(page)).toBe('Lobby.Friends.List');
  });

  await check('friends list: a click beside the card goes back', async () => {
    if (!/^Lobby\.Friends\./.test(await screen(page))) { await home(client); await openFriends(client); }
    await clickBeside(page);
    await poll(() => screen(page)).toBe('Lobby.Home');
  });

  await check('Friends History: Q/E cycles through three tabs and a finished invitation is disabled', async () => {
    await home(client);
    await openFriends(client);
    const history = page.locator('[data-tk-invhistory]');
    await page.keyboard.press('q');
    await expect(history).toBeVisible();
    await page.evaluate(() => window.__tkHud.inviteReceived({ battle: 123, map: 'Island (Sport)', mode: 'CTF' }, 'History test'));
    const row = history.locator('button').filter({ hasText: 'History test' }).first();
    await expect(row).toBeDisabled();
    await expect(row).toContainText('Finished');
    await page.keyboard.press('e');
    await expect(history).toHaveCount(0);
    await page.keyboard.press('e');
    await poll(() => screen(page)).toBe('Lobby.Friends.Request');
    await page.keyboard.press('e');
    await expect(history).toBeVisible();
    await expect(row).toBeDisabled();
    await page.keyboard.press('q');
    await expect(page.locator('[data-tk-reqtitle]')).toBeVisible();
    await page.locator('[data-tk-invtab]').click();
    await clickBeside(page);
    await poll(() => screen(page)).toBe('Lobby.Home');
  });

  await check('friends list from the battle list (F): the battle list behind, in its own place, presets button too', async () => {
    await home(client);
    await page.evaluate(() => { const s = window.__tkTest.store(); s.cas(window.__tkNav.list()); window.__tkNav.request(s); });
    await poll(() => screen(page)).toBe('Lobby.Battles.List');
    await expect(page.locator('.ProBattlesComponentStyle-battlesContainer').first()).toBeVisible({ timeout: 15000 });
    // (the format tabs come with the server's answer, after the rows can already be there)
    await poll(() => page.evaluate(`(${tabsTop})(document)`), { timeout: 15000, message: 'the battle list\'s tab row (PRO BATTLES)' }).not.toBeNull();
    const realTop = await page.evaluate(`(${tabsTop})(document)`);
    const presets = await page.evaluate(() => { const p = document.querySelector('body > [data-tk-presetbtn]'); return !!p && p.getClientRects().length > 0; });
    await openFriends(client);
    const cp = await copy(page);
    expect(cp, 'the battle list behind the card').toMatchObject({ list: true, menu: false });
    // (the top bar is hidden in the copy, not taken out: taken out, everything moved up by its height, his find)
    expect(Math.abs(cp.tabsTop - realTop), 'the copy\'s tab row where the real one was').toBeLessThanOrEqual(3);
    if (presets) expect(cp.presets, 'the PRESETS button in the copy').toBe(true);
    await clickBeside(page);
    await poll(() => screen(page)).toBe('Lobby.Battles.List');
    await expect(page.locator('#tk-menucopy')).toHaveCount(0);
    await home(client);
  });

  await check('Invite friends over a selected lobby battle shows the list and keeps its buttons clear', async () => {
    await home(client);
    await page.evaluate(() => { const s = window.__tkTest.store(); s.cas(window.__tkNav.list()); window.__tkNav.request(s); });
    await poll(() => screen(page), { message: 'battle list before opening Invitations' }).toBe('Lobby.Battles.List');
    await expect(page.locator('.ProBattlesComponentStyle-battlesContainer').first()).toBeVisible();
    await poll(() => page.evaluate(() => window.__tkNav.loaded(window.__tkTest.store()))).toBe(true);
    // Select a preview only. Never enter the battle or select a recipient.
    await client.press('Down');
    const invite = page.locator('.BattleInfoComponentStyle-invite > :last-child:not(:first-child)').first();
    await expect(invite).toBeVisible();
    await client.press('i');
    await poll(() => screen(page)).toBe('Lobby.Battles.List.InviteToBattle');
    const picker = page.locator('[data-tk-panel="invite"]');
    await expect(picker).toBeVisible();
    expect(await copy(page)).toMatchObject({ list: true, menu: false });
    await poll(() => picker.evaluate(block => {
      const layer = block.closest('[data-tk-panelov="root"]');
      const list = block.querySelector('.InvitationWindowsComponentStyle-usersScroll');
      const back = block.querySelector('.InvitationWindowsComponentStyle-backButton');
      if (!layer || !list || !back) return false;
      const b = back.getBoundingClientRect();
      const bottom = block.getBoundingClientRect().top + parseFloat(block.style.getPropertyValue('--tk-pt')) + parseFloat(block.style.getPropertyValue('--tk-ph'));
      return getComputedStyle(layer).backdropFilter.includes('blur') && list.getBoundingClientRect().bottom <= b.top + 1 &&
        b.bottom < bottom && bottom <= innerHeight;
    })).toBe(true);
    await picker.locator('.InvitationWindowsComponentStyle-backButton').click();
    await poll(() => screen(page), { message: 'return to the selected battle after Back in Invitations' }).toBe('Lobby.Battles.List');
    await expect(page.locator('#tk-menucopy')).toHaveCount(0);
    await home(client);
  });
};
