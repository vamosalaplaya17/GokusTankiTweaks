// The private battle and the offline Electron fixture drive the same editor.
// Only the fixture supplies the game's layout measurements.
const assert = require('node:assert/strict');
const { expect } = require('@playwright/test');

const timeout = 4000;
const eventually = (read, message) => expect.poll(read, { message, timeout, intervals: [32, 60, 100] });

async function checkHudEditor(page, openEditor) {
  const snapshot = () => page.evaluate(() => {
    const { preset, presets, toolbar } = window.__tkTest.settings();
    return { preset, presets, toolbar };
  });
  const saved = await snapshot();
  const info = page.locator('.BattleHudComponentStyle-hudContainer .UserInfoContainerStyle-userTitleContainer').first();
  const original = await info.boundingBox({ timeout });
  const root = page.locator('#tk-hud-ui .edit');
  const apply = data => page.evaluate(o => {
    window.__tkTest.setSome(o);
    window.__tkHud.requestRebuild();
  }, data);
  try {
    // Keep the current base so this exercises either interface. Start without
    // hidden elements, existing groups, offsets or a toolbar covering a target.
    const preset = 'editor-test-' + Date.now();
    const scratch = { name: 'HUD test', base: saved.presets[saved.preset].base, hidden: {}, layout: {}, radar: null };
    await apply({ preset, presets: { ...saved.presets, [preset]: scratch }, toolbar: null });
    await openEditor();
    await eventually(() => root.locator('.box').count(), 'visible HUD parts have editor boxes').toBeGreaterThan(3);
    await exercise(page, root);
  } finally {
    // Escape on the results screen leaves the battle. Only send it to the editor.
    try {
      if (await root.isVisible()) await page.keyboard.press('Escape');
    } finally {
      await apply(saved);
    }
  }
  await expect(root).toBeHidden({ timeout });
  assert.deepEqual(await snapshot(), saved);
  if (original) await eventually(async () => {
    const r = await info.boundingBox({ timeout });
    return r ? Math.hypot(r.x - original.x, r.y - original.y) : Infinity;
  }, 'player info returned to the original preset').toBeLessThan(2);
}

async function exercise(page, root) {
  const box = label => root.locator('.box').filter({ has: page.getByText(label, { exact: true }) });
  const button = name => root.getByRole('button', { name, exact: true });
  const player = box('Player info');
  const parts = [player, box('Radar'), box('Scoreboard')];
  for (const part of parts) await expect(part).toBeVisible({ timeout });

  // Measure the actual HTML element as well as all three outlines. After
  // release the score box follows the game's reported canvas rectangle again.
  const positions = () => root.evaluate(async edit => {
    await new Promise(requestAnimationFrame);
    const boxes = [...edit.querySelectorAll('.box')];
    const nodes = ['Player info', 'Radar', 'Scoreboard'].map(label =>
      boxes.find(b => b.querySelector('.name').textContent === label));
    nodes.push(document.querySelector('.BattleHudComponentStyle-hudContainer .UserInfoContainerStyle-userTitleContainer'));
    if (nodes.some(n => !n)) return null;
    return nodes.map(n => {
      const { left, top } = n.getBoundingClientRect();
      return [left, top];
    });
  }, undefined, { timeout });
  const start = await positions();
  assert.ok(start, 'initial HUD geometry');
  const check = (dx, dy, message, single = false) => eventually(async () => {
    const now = await positions();
    if (!now) return Infinity;
    return Math.max(...now.map(([x, y], i) => {
      const moves = !single || i === 0 || i === 3;
      return Math.hypot(x - start[i][0] - (moves ? dx : 0), y - start[i][1] - (moves ? dy : 0));
    }));
  }, message).toBeLessThan(2);

  const drag = async single => {
    const b = await player.boundingBox({ timeout });
    const x = Math.floor(b.x + b.width / 2), y = Math.floor(b.y + b.height / 2);
    await page.mouse.move(x, y);
    if (single) await page.keyboard.down('Shift');
    try {
      await page.mouse.down();
      try {
        if (single) await page.mouse.move(x + 160, y + 90, { steps: 4 });
        else {
          await page.mouse.move(x + 16, y + 6);
          await check(16, 6, 'all three follow the pointer before release');
          await page.mouse.move(x + 36, y);
          await check(36, 0, 'second movement keeps the original spacing');
        }
      } finally { await page.mouse.up(); }
    } finally { if (single) await page.keyboard.up('Shift'); }
  };
  await drag(true);
  await check(160, 90, 'single Shift-drag moves only the player info', true);
  await button('Undo').click({ timeout });
  await check(0, 0, 'undo restores the original position');

  for (const part of parts) await part.click({ modifiers: ['Control'], timeout });
  await expect(root.locator('.box.sel')).toHaveCount(3, { timeout });
  await button('Group').click({ timeout });
  await expect(button('Ungroup')).toBeVisible({ timeout });
  await drag(false);
  await check(36, 0, 'release keeps both canvas elements and the HTML element together');
  await page.keyboard.press('Control+z');
  await check(0, 0, 'one undo reverses the entire drag');
  await page.keyboard.press('Control+y');
  await check(36, 0, 'redo restores all positions');
  await player.click({ timeout });
  await expect(root.locator('.box.sel')).toHaveCount(3, { timeout });
  await button('Ungroup').click({ timeout });
  await expect(button('Group')).toBeVisible({ timeout });
}

module.exports = { checkHudEditor };
