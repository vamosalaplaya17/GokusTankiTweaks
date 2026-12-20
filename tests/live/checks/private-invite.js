'use strict';

const { expect, poll } = require('../client');
const { savedFriend, openSavedFriend } = require('./friends');

// Resolve the target from an offline saved account, never from a search result alone.
async function prepare(client) {
  const me = await client.page.evaluate(() => window.__tkTest.me());
  const alt = await savedFriend(client);
  const other = await openSavedFriend(client, alt);
  expect(await other.evaluate(() => window.__tkTest.settings().inviteBox !== false), 'invitation cards enabled').toBe(true);
  await client.page.bringToFront();
  return { me, alt, other, sent: false };
}

// Runs in the sender's page. Verify the one selected row and click in the same
// task. Do not retry the click if the server response is late or missing.
function sendOnce({ sender, recipient, battle, name }) {
  const t = window.__tkTest, snap = t.snap();
  const panel = document.querySelector('.InvitationWindowsComponentStyle-centerBlock');
  const selected = panel?.querySelectorAll('.InvitationWindowsComponentStyle-selectedIcon');
  const buttons = panel?.querySelectorAll('.InvitationWindowsComponentStyle-inviteButton');
  if (sender === recipient || t.me()?.key !== sender || !snap || snap.mm || snap.done ||
      snap.custom !== name || !battle || t.hex(snap.battle) !== battle || snap.players?.length !== 1 || !snap.players[0].me ||
      selected?.length !== 1 || selected[0].closest('[id]')?.id.toLowerCase() !== recipient ||
      buttons?.length !== 1 || !buttons[0].getClientRects().length || window.__tkInviteTestSent) return false;
  window.__tkInviteTestSent = true;
  buttons[0].click();
  return true;
}

async function exchange(client, pair, name) {
  const { page } = client, { me, alt, other } = pair;
  const battle = await page.evaluate(() => window.__tkTest.hex(window.__tkTest.snap()?.battle));
  expect(battle).toBeTruthy();
  const box = page.locator('.InvitationWindowsComponentStyle-centerBlock:visible');
  await box.locator('input').first().fill(alt.name, { timeout: 8000 });
  const row = box.locator('[id="' + alt.key + '"]').filter({ has: page.locator('.InvitationWindowsComponentStyle-onlineContainer') });
  await expect(row).toBeVisible({ timeout: 8000 });
  expect((await row.innerText()).includes(alt.name)).toBe(true);
  const icon = '.InvitationWindowsComponentStyle-selectedIcon:visible';
  await expect(box.locator(icon)).toHaveCount(0);
  await row.click();
  await expect(row.locator(icon)).toHaveCount(1);
  await expect(box.locator(icon)).toHaveCount(1);
  expect(await other.evaluate(k => window.__tkTest.me()?.key === k && !window.__tkTest.inBattle(), alt.key)).toBe(true);
  expect(pair.sent).toBe(false);
  pair.sent = true;
  expect(await page.evaluate(sendOnce, { sender: me.key, recipient: alt.key, name, battle }), 'one saved recipient in our private round').toBe(true);
  console.log('  Sent one invitation to the verified saved account');

  const live = '[data-tk-invcard]:not([data-tk-invghost], [data-tk-invghost] *)';
  const incoming = other.locator(live).filter({ has: other.locator('[data-tk-invgo]') });
  await expect(incoming).toHaveCount(1, { timeout: 12000 });
  // Only decline this exact notification. Never use a global Y/N shortcut.
  const declined = await incoming.evaluate((card, { sender, recipient, battle }) => {
    const t = window.__tkTest, ib = card.querySelector('[data-tk-invgo]')?._invite;
    if (t.me()?.key !== recipient || t.hex(window.__tkInvite?.id) !== sender ||
        !ib?.priv || t.hex(ib.from) !== sender || t.hex(ib.battle) !== battle) return false;
    const buttons = card.querySelector('.NotificationViewStyle-commonBlockButtonYesNo');
    const no = [...buttons.querySelectorAll('*')].find(el => /^(no|decline|reject|n)$/i.test(el.innerText?.trim()) && el.getClientRects().length);
    if (!no) return false;
    no.click();
    return true;
  }, { sender: me.key, recipient: alt.key, battle });
  expect(declined, 'declined the private invitation').toBe(true);
  console.log('  Verified and declined the matching private invitation');
  await expect(incoming).toHaveCount(0, { timeout: 3000 });
  const reply = page.locator(live).filter({ hasText: alt.name });
  await expect(reply).toHaveCount(1, { timeout: 10000 });
  await expect(reply.locator('[data-tk-invgo]')).toHaveCount(0);
  await other.keyboard.press('f');
  await other.locator('[data-tk-invtab]').click({ timeout: 6000 });
  const rows = other.locator('[data-tk-invrows] button').filter({ hasText: me.name });
  await expect(rows).toHaveCount(1);
  await expect(rows.locator('small svg')).toHaveCount(1);
  await expect(rows.locator('small')).toContainText('CTF');
  await expect(reply).toHaveCount(0, { timeout: 16000 });
  await poll(() => other.evaluate(() => window.__tkTest.inBattle())).toBe(false);
  await other.keyboard.press('e');
  await other.locator('[data-tk-invtab]').click();
  await expect(rows).toHaveCount(1);
  await page.waitForTimeout(1800);
  await expect(reply).toHaveCount(0);
  await expect(incoming).toHaveCount(0);
  console.log('  Private invitation declined, one history row, reply expired without a repeat');
}

module.exports = { prepare, sendOnce, exchange };
