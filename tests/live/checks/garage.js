/*
 * Garage: the paint box on the overview, the client's tab bar and item search (each tab: turrets + hulls together,
 * protection by name or type, paints with rarity / star), picking from it, and the Augments / Skins / Shot color screens
 * (search, "<n> more to unlock"). Nothing is bought or equipped: NEVER Enter here (on an item's screen Enter = buy /
 * upgrade); picks are clicks on suggestions, only of what you have on (one press selects; two within 0.5 s would equip).
 */
const { expect, poll, check, home, screen } = require('../client.js');

const TABS = { WEAPON: 0, ARMOR: 1, RESISTANCE_MODULE: 4, PAINT: 6 };
const PH = { WEAPON: 'turrets and hulls', ARMOR: 'turrets and hulls', RESISTANCE_MODULE: 'protection modules', PAINT: 'paints' };
const GRID = '.SkinsAndAlterationsStyle-SkinsVerticalComponent';

/** The open item tab's place (0 turrets ... 6 paints), -1 when none. */
const tabNow = (page) => page.evaluate(() => [...document.querySelectorAll('.GarageMenuComponentStyle-garageMenuContainer .MenuComponentStyle-mainMenuItem')]
  .findIndex((t) => t.classList.contains('-activeMenu')));

/** Into the garage through the main menu's GARAGE (its overview), with its items loaded. */
async function toGarage(client) {
  const { page } = client;
  await home(client);
  await page.locator('.MainScreenComponentStyle-blockMainMenu').getByText(/^garage$/i).first().click();
  await poll(() => screen(page), { timeout: 30000 }).toMatch(/^Garage\b/);
  await poll(() => page.evaluate(() => (window.__tkNav.garageItems(window.__tkTest.store()) || []).length), { timeout: 30000 }).toBeGreaterThan(0);
}

/** An item of the garage's data: what you have on in `cat` (else `alt`: 'owned' / 'favorite'). */
const itemOf = (page, cat, alt = null) => page.evaluate(({ cat, alt }) => {
  const all = (window.__tkNav.garageItems(window.__tkTest.store()) || []).filter((i) => i && i.name && i.category === cat && i.visible !== false);
  const it = (alt === 'favorite' ? all.find((i) => i.favorite) : null) || all.find((i) => i.mounted) || (alt === 'owned' ? all.find((i) => i.owned) : null);
  return it ? { name: String(it.name).trim(), types: (it.types || []).map(String), rarity: it.rarity ? String(it.rarity) : null, favorite: !!it.favorite, mounted: !!it.mounted } : null;
}, { cat, alt });

/** The item tab of `cat` open (through the game's "go to item" with what you have on there), inside the garage. */
async function toTab(client, cat) {
  const { page } = client;
  const go = () => page.evaluate((cat) => {
    const s = window.__tkTest.store(), nav = window.__tkNav;
    const it = (nav.garageItems(s) || []).find((i) => i && i.category === cat && i.mounted && i.item);
    if (!it) return false;
    s.cas(nav.garageGo(it.item));
    return true;
  }, cat);
  if (!(await go())) throw new Error(`nothing on in ${cat}`);
  // (from the overview the game's action can stop there the first time: once more)
  try { await poll(() => tabNow(page), { timeout: 6000 }).toBe(TABS[cat]); } catch (e) { await go(); await poll(() => tabNow(page), { timeout: 20000 }).toBe(TABS[cat]); }
  await expect(page.locator('[data-tk-gsearch] input')).toBeVisible();
}

/** Another tab through the client's bar (its copy at the bottom; the game's own one is hidden). */
async function barTab(page, cat) {
  await page.locator('[data-tk-gbar] .MenuComponentStyle-mainMenuItem').nth(TABS[cat]).click();
  await poll(() => tabNow(page)).toBe(TABS[cat]);
}

const field = (page) => page.locator('[data-tk-gsearch] input');
const pane = (page) => page.locator('[data-tk-gsuggest]');
const rows = (page) => pane(page).locator(':scope > div');
const rowOf = (page, name) => rows(page).filter({ hasText: name });

/** The carousel's card of `name` (a paint: by its picture, its cards have no name) lies in the carousel's view. */
const cardInView = (page, name, cat) => page.evaluate(({ name, cat }) => {
  const key = name.toLowerCase();
  const pic = cat === 'PAINT' ? window.__tkTest.itemPicPath(cat, name) : null;
  const path = (u) => { try { return new URL(u).pathname; } catch (e) { return null; } };
  const list = document.querySelector('.ListItemsComponentStyle-itemsListContainer');
  const card = [...document.querySelectorAll('.ListItemsComponentStyle-itemsListContainer .garage-item')].find((c) => (pic
    ? [...c.querySelectorAll('img')].some((im) => path(im.src) === pic)
    : c.textContent.trim().toLowerCase().startsWith(key)));
  if (!list || !card) return 'no card';
  const l = list.getBoundingClientRect(), r = card.getBoundingClientRect(), mid = r.left + r.width / 2;
  return mid > l.left && mid < l.right ? 'in view' : 'out of view';
}, { name, cat });

/*
 * The augment grid: named cards (shown or not), the locked "?" cards, the client's "<n> more to unlock" card: its text,
 * shown, and last on screen (CSS order puts it after whatever the game adds).
 */
const gridState = (page) => page.evaluate((sel) => {
  const g = document.querySelector(sel);
  if (!g) return null;
  const shown = (c) => getComputedStyle(c).display !== 'none';
  const sum = g.querySelector(':scope > [data-tk-alocksum]');
  const cards = [...g.children].filter((c) => c !== sum);
  const nameOf = (c) => { const n = c.querySelector('.SkinCellStyle-nameDevices'); return n ? n.textContent.trim() : ''; };
  const locked = cards.filter((c) => !nameOf(c) && c.querySelector('img[src*="unavailable"]'));
  let sumLast = null;
  if (sum && shown(sum)) {
    const s = sum.getBoundingClientRect();
    sumLast = cards.filter(shown).every((c) => { const r = c.getBoundingClientRect(); return r.top < s.top - 2 || (Math.abs(r.top - s.top) <= 2 && r.left < s.left); });
  }
  return {
    named: cards.filter(nameOf).map((c) => ({ name: nameOf(c), shown: shown(c), mounted: !!c.querySelector('.SkinCellStyle-mountIcon') })),
    locked: locked.length, lockedShown: locked.filter(shown).length,
    sum: sum ? sum.textContent.trim() : null, sumShown: !!sum && shown(sum), sumLast,
  };
}, GRID);

/** "<n> more to unlock" = the locked cards, all of them hidden; none locked = no such card. */
async function sumRight(page, where) {
  // (the game fills the grid in a moment, the client's pass follows: until the card says what the grid has)
  const agrees = (g) => !!g && g.named.length > 0 && g.sum === (g.locked ? `${g.locked} more to unlock` : null);
  await poll(async () => agrees(await gridState(page)), { timeout: 10000 }).toBe(true).catch(() => {});
  const g = await gridState(page);
  expect(g, `${where}: the grid`).toBeTruthy();
  expect(g.sum, `${where}: the card for the ${g.locked} locked ones`).toBe(g.locked ? `${g.locked} more to unlock` : null);
  expect(g.lockedShown, `${where}: locked cards hidden`).toBe(0);
  if (g.locked) {
    expect(g.sumShown, `${where}: the sum card shown`).toBe(true);
    expect(g.sumLast, `${where}: the sum card last`).toBe(true);
  }
  return g;
}

module.exports = async function garage(client) {
  const { page } = client;

  await check('garage overview: the paint box comes in with its card (as see-through, every frame)', async () => {
    await home(client);
    await page.evaluate(() => {
      const got = window.__tkFades = [];
      const t0 = performance.now();
      const step = () => {
        const pb = document.querySelector('[data-tk-paintbox]');
        const card = [...document.querySelectorAll('.MountedItemsStyle-commonBlockForTurretsHulls')].pop();
        if (pb && card) {
          let o = 1;
          for (let x = card; x && x !== document.documentElement; x = x.parentElement) o *= parseFloat(getComputedStyle(x).opacity);
          got.push([o, parseFloat(getComputedStyle(pb).opacity)]);
        }
        if (performance.now() - t0 < 15000 && got.length < 120) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
    await page.locator('.MainScreenComponentStyle-blockMainMenu').getByText(/^garage$/i).first().click();
    await poll(() => page.evaluate(() => window.__tkFades.length), { timeout: 20000 }).toBeGreaterThanOrEqual(120);
    const got = await page.evaluate(() => window.__tkFades);
    // (the test's look and the client's can be a frame apart)
    expect(got.filter(([c, b], i) => Math.abs(c - b) > 0.02 && !(got[i - 1] && Math.abs(got[i - 1][0] - b) < 0.02))).toEqual([]);
    expect(got[got.length - 1]).toEqual([1, 1]);
    if (process.env.TK_SHOW) console.log('FADES', JSON.stringify(got.slice(0, 40)));
  });

  await check('garage overview: your paint in the Hulls card, a click opens the paints', async () => {
    await toGarage(client);
    await expect(page.locator('.MountedItemsStyle-containerBlockGarage').first()).toBeVisible({ timeout: 15000 });
    const box = page.locator('[data-tk-paintbox]');
    await expect(box).toBeVisible();
    await poll(() => box.evaluate((b) => b.style.backgroundImage), { message: 'the paint\'s picture' }).toMatch(/image\.webp/);
    await box.click();
    await poll(() => tabNow(page), { timeout: 10000 }).toBe(TABS.PAINT);
  });

  await check('garage: the bar shows, Ctrl+F searches the garage, Esc closes the suggestions then empties the search', async () => {
    await toTab(client, 'PAINT');
    await expect(page.locator('[data-tk-gbar]').first()).toBeAttached();
    const input = field(page);
    // (the garage may still be building its view and take the focus back: Ctrl+F again then, for up to 10 s; a flaky
    // failure in a full run, 2026-12-03)
    await expect(async () => {
      await client.press('f', ['control']);
      await expect(input).toBeFocused({ timeout: 2000 });
    }).toPass({ timeout: 10000 });
    const want = (await itemOf(page, 'PAINT')).name;
    await input.fill(want.slice(0, Math.min(5, want.length)));
    await expect(pane(page)).toBeVisible();
    await expect(pane(page)).toContainText(want);
    // (first Esc: the suggestions go; second: the field empties)
    await client.press('Escape');
    await expect(pane(page)).toHaveCount(0);
    await client.press('Escape');
    await expect(input).toHaveValue('');
  });

  await check('garage search on each tab: turrets and hulls together, protection by name and type, paints with rarity / favourite star, "Nothing found", arrow keys', async () => {
    await toTab(client, 'WEAPON');
    for (const cat of ['WEAPON', 'ARMOR', 'RESISTANCE_MODULE', 'PAINT']) {
      await barTab(page, cat);
      await expect(field(page), `${cat}: its field`).toHaveAttribute('placeholder', `Search ${PH[cat]}`);
      const it = await itemOf(page, cat, 'owned');
      if (!it) continue;
      await field(page).fill(it.name);
      await expect(rowOf(page, it.name).first(), `${cat}: ${it.name} found`).toBeVisible();
      if (it.mounted) await expect(rowOf(page, it.name).first()).toContainText('Equipped');
      if (cat === 'WEAPON' || cat === 'ARMOR') {
        // (the other kind in the same search, with its tag)
        const other = cat === 'WEAPON' ? 'ARMOR' : 'WEAPON';
        const o = await itemOf(page, other, 'owned');
        if (o) {
          await field(page).fill(o.name);
          await expect(rowOf(page, o.name).first(), `${cat}: the ${other} ${o.name} found too`).toContainText(other === 'ARMOR' ? 'Hull' : 'Turret');
        }
      }
      if (cat === 'RESISTANCE_MODULE' && it.types.length) {
        // (by its type: "Firebird" for "Firebird resistance")
        const word = it.types[0].replace(/\s+resistance$/i, '').trim();
        await field(page).fill(word);
        await expect(rowOf(page, it.name).first(), `protection by its type "${word}"`).toBeVisible();
        await expect(rowOf(page, it.name).first()).toContainText(`(${word}`);
      }
      if (cat === 'PAINT') {
        if (it.rarity) expect(await rowOf(page, it.name).first().locator('svg path[d^="M5 0"]').count(), `${it.name}: its rarity diamond`).toBe(1);
        const fav = await itemOf(page, 'PAINT', 'favorite');
        if (fav && fav.favorite) {
          await field(page).fill(fav.name);
          await expect(rowOf(page, fav.name).first().locator('svg path[fill="#ffb800"]'), `${fav.name}: the favourite star`).toHaveCount(1);
        }
        // arrow keys move the mark (Enter is never pressed here: on an item's screen it buys / upgrades)
        await field(page).fill('a');
        expect(await rows(page).count(), 'several paints with an a').toBeGreaterThan(2);
        const lit = () => rows(page).evaluateAll((rs) => { const i = rs.findIndex((r) => /255, 255, 255/.test(r.style.background)); return i >= 0 ? i : `${i} of ${rs.length} [${rs.slice(0, 3).map((r) => r.style.background).join('|')}]`; });
        // (the marked row, and whether the field still has the focus: the suggestions go with it)
        const st = async () => `row ${await lit()}, focus ${await field(page).evaluate((e) => e === document.activeElement)}`
          + (await rows(page).count() ? '' : ` (value "${await field(page).inputValue()}", tab ${await tabNow(page)}, panes ${await pane(page).count()})`);
        expect(await st()).toBe('row 0, focus true');
        await client.press('Down');
        await poll(st).toBe('row 1, focus true');
        await client.press('Up');
        await poll(st).toBe('row 0, focus true');
      }
      await field(page).fill('zzqqxx-nothing-like-this');
      await expect(pane(page), `${cat}: nothing`).toHaveText('Nothing found');
      await client.press('Escape');
      await client.press('Escape');
      await expect(field(page)).toHaveValue('');
    }
  });

  await check('garage search: a pick goes to the item (your hull from the Turrets tab: Hulls opens; your paint: scrolled to)', async () => {
    await toTab(client, 'WEAPON');
    const hull = await itemOf(page, 'ARMOR');
    if (hull) {
      await field(page).fill(hull.name);
      await rowOf(page, hull.name).first().click();
      await poll(() => tabNow(page), { timeout: 5000 }).toBe(TABS.ARMOR);
      await expect(field(page)).toHaveValue('');
      await poll(() => cardInView(page, hull.name, 'ARMOR'), { timeout: 5000 }).toBe('in view');
    }
    // the same pick, then away at once: it stays there (the pick's wait for the card pulled back to the hulls, up to 2.5 s later)
    if (hull) {
      await barTab(page, 'WEAPON');
      await field(page).fill(hull.name);
      await expect(rowOf(page, hull.name).first()).toBeVisible();
      await page.evaluate(async ({ name, hulls, away }) => {
        const tabs = () => [...document.querySelectorAll('.GarageMenuComponentStyle-garageMenuContainer .MenuComponentStyle-mainMenuItem')];
        [...document.querySelectorAll('[data-tk-gsuggest] > div')].find((x) => x.textContent.includes(name)).click();
        for (let i = 0; i < 200 && !tabs()[hulls].classList.contains('-activeMenu'); i++) await new Promise((r) => { setTimeout(r, 5); });
        tabs()[away].click();
      }, { name: hull.name, hulls: TABS.ARMOR, away: TABS.RESISTANCE_MODULE });
      await poll(() => tabNow(page)).toBe(TABS.RESISTANCE_MODULE);
      await page.waitForTimeout(2800);
      expect(await tabNow(page), 'still on the tab you went to').toBe(TABS.RESISTANCE_MODULE);
    }
    const paint = await itemOf(page, 'PAINT');
    if (paint) {
      await barTab(page, 'PAINT');
      await field(page).fill(paint.name);
      await rowOf(page, paint.name).first().click();
      await expect(field(page)).toHaveValue('');
      await poll(() => cardInView(page, paint.name, 'PAINT'), { timeout: 5000 }).toBe('in view');
    }
  });

  await check('augments (F on your turret): Ctrl+F, the search filters the grid, a pick, "<n> more to unlock" = the locked ones; Skins and Shot color too; your hull\'s', async () => {
    await toTab(client, 'WEAPON');
    await page.evaluate(() => document.activeElement && document.activeElement.blur()); // (F into a field would only type)
    await client.press('f'); // (the game's own key for Augments/Skins)
    await poll(() => screen(page), { timeout: 10000 }).toBe('Garage.WeaponAlterations');
    const input = page.locator('[data-tk-asearch] input');
    await expect(input).toBeVisible();
    await expect(input).toHaveAttribute('placeholder', 'Search augments');
    const g = await sumRight(page, 'augments');
    await expect(async () => {
      await client.press('f', ['control']);
      await expect(input).toBeFocused({ timeout: 2000 });
    }).toPass({ timeout: 10000 });
    // a word of a card's name: only the cards with it, the sum card not while searching
    const named = g.named.filter((c) => c.name);
    expect(named.length, 'cards with a name').toBeGreaterThan(0);
    const word = named[named.length - 1].name.split(/\s+/).sort((a, b) => b.length - a.length)[0].replace(/"/g, '').toLowerCase();
    await input.fill(word);
    const want = named.filter((c) => c.name.toLowerCase().includes(word)).map((c) => c.name);
    await poll(async () => (await gridState(page)).named.filter((c) => c.shown).map((c) => c.name), { message: `cards with "${word}"` }).toEqual(want);
    expect((await gridState(page)).sumShown, 'no sum card while searching').toBe(false);
    await expect(page.locator('[data-tk-asuggest] > div')).toHaveCount(want.length);
    await input.fill('zzqqxx-nothing-like-this');
    await poll(async () => (await gridState(page)).named.filter((c) => c.shown).length).toBe(0);
    await expect(page.locator('[data-tk-asuggest]')).toHaveText('Nothing found');
    await poll(() => page.locator('[data-tk-asearch]').evaluate((b) => b.style.borderColor), { message: 'the field red' }).toMatch(/255, 102, 102/);
    // a pick (only the one you have on: a press selects it): just that card shown, its name in the field
    const on = named.find((c) => c.mounted);
    if (on) {
      await input.fill(on.name);
      await page.locator('[data-tk-asuggest] > div').filter({ hasText: on.name }).first().click();
      await expect(input).toHaveValue(on.name);
      await poll(async () => (await gridState(page)).named.filter((c) => c.shown).map((c) => c.name)).toEqual([on.name]);
      await input.focus();
    }
    // Esc: the suggestions, then the field empties: everything back, the sum card too
    for (let n = 0; n < 2 && (await input.inputValue()); n++) await client.press('Escape');
    await expect(input).toHaveValue('');
    await poll(async () => (await gridState(page)).named.every((c) => c.shown)).toBe(true);
    await sumRight(page, 'augments after the search');
    // the other tabs: their own field (empty), their own sum
    const tabs = page.locator('.GarageCommonStyle-garageContainer .MenuComponentStyle-blockButtonsQECommunity .MenuComponentStyle-mainMenuItem');
    for (const [k, name] of [[1, 'skins'], [2, 'shot color']]) {
      await input.fill('x');
      await tabs.nth(k).click();
      await expect(input, `${name}: its field`).toHaveAttribute('placeholder', `Search ${name}`);
      await expect(input).toHaveValue('');
      await sumRight(page, name);
    }
    await home(client);
    await toGarage(client);
    await toTab(client, 'ARMOR');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await client.press('f');
    await poll(() => screen(page), { timeout: 10000 }).toBe('Garage.HullAlterations');
    await sumRight(page, 'hull augments');
    await home(client);
  });

  await check('garage: number keys on the overview, a protection slot picked and dropped (nothing equipped)', async () => {
    await toGarage(client);
    const keys = () => page.evaluate(() => window.__tkTest.numKeys());
    const overviewKeys = [1, 2, 3, 4, 5, 6, 7];
    await poll(keys, { timeout: 10000 }).toEqual(overviewKeys);
    await page.evaluate(() => document.activeElement?.blur());
    await client.press('7');
    const presets = page.locator('[data-tk-gp]');
    await expect(presets).toBeVisible();
    await client.press('Escape');
    await expect(presets).toHaveCount(0);
    await poll(() => screen(page)).toBe('Garage');
    await poll(keys, { timeout: 10000 }).toEqual(overviewKeys);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    // the paints (6), and back: to the overview, not the lobby
    await client.press('6');
    await poll(() => tabNow(page), { timeout: 10000 }).toBe(TABS.PAINT);
    await page.evaluate(() => window.__tkTest.store().cas(window.__tkNav.back()));
    await poll(() => screen(page), { timeout: 10000 }).toBe('Garage');
    await poll(keys, { timeout: 10000 }).toEqual(overviewKeys);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await client.press('5');
    await poll(() => tabNow(page), { timeout: 10000 }).toBe(TABS.RESISTANCE_MODULE);
    await poll(async () => (await keys()).length, { timeout: 10000 }).toBeGreaterThan(0);
    // the active slot as the game draws it (its own "active" classes), by place
    const active = () => page.evaluate(() => [...document.querySelectorAll('.GarageProtectionsComponentStyle-equipmentResistance')]
      .map((x, i) => (x.matches('.GarageProtectionsComponentStyle-mountedResistActive, .GarageProtectionsComponentStyle-freeSlotActive') ? i + 1 : 0)).filter(Boolean));
    const mounted = () => page.evaluate(() => (window.__tkNav.garageItems(window.__tkTest.store()) || []).filter((i) => i.category === 'RESISTANCE_MODULE' && i.mounted).map((i) => String(i.name)).sort());
    const before = await active(), had = await mounted();
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    for (const n of await keys()) {
      await client.press(String(n));
      await poll(active, { message: `slot ${n} picked` }).toEqual([n]);
    }
    await client.press(String((await keys()).length));
    await poll(active, { message: 'the same key again: the game\'s own slot' }).toEqual(before);
    expect(await mounted(), 'the modules as they were').toEqual(had);
    await home(client);
  });

  /*
   * What equipping WOULD do with a slot picked: every store's dispatch keeps actions about (un)mounting to itself
   * (written down, never sent on) before anything is pressed, checked with one of them first.
   */
  await check('garage: a module for a picked slot replaces the one in it, by key and by click (held back, nothing equipped)', async () => {
    await toGarage(client);
    await toTab(client, 'RESISTANCE_MODULE');
    const mounted = () => page.evaluate(() => (window.__tkNav.garageItems(window.__tkTest.store()) || []).filter((i) => i.category === 'RESISTANCE_MODULE' && i.mounted).map((i) => String(i.name)).sort());
    const had = await mounted();
    const held = await page.evaluate(() => {
      const s = window.__tkTest.store();
      let p = s;
      while (p && !Object.prototype.hasOwnProperty.call(p, 'cas')) p = Object.getPrototypeOf(p);
      if (!p) return false;
      const orig = p.cas;
      window.__tkHeld = [];
      window.__tkUnhold = () => { p.cas = orig; };
      p.cas = function (a) { const t = String(a); if (/mount/i.test(t.slice(0, 60))) { window.__tkHeld.push(t.slice(0, 60)); return undefined; } return orig.apply(this, arguments); };
      s.cas({ toString: () => 'TestMount(' });
      return window.__tkHeld.length === 1;
    });
    try {
      expect(held, 'equip actions are held back').toBe(true);
      const slots = page.locator('.GarageProtectionsComponentStyle-equipmentResistance');
      const full = await page.evaluate(() => [...document.querySelectorAll('.GarageProtectionsComponentStyle-equipmentResistance')]
        .findIndex((x) => x.matches('.GarageProtectionsComponentStyle-mountedResist, .GarageProtectionsComponentStyle-mountedResistActive')));
      expect(full, 'a slot with a module in it').toBeGreaterThanOrEqual(0);
      for (const how of ['key', 'click']) {
        if (how === 'key') { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await client.press(String(full + 1)); } else await slots.nth(full).click({ position: { x: 8, y: 8 } });
        // (one you have and don't wear, through the game's own "go to item")
        await page.evaluate(() => {
          const s = window.__tkTest.store();
          const it = window.__tkNav.garageItems(s).find((i) => i.category === 'RESISTANCE_MODULE' && i.owned && !i.mounted && i.item);
          s.cas(window.__tkNav.garageGo(it.item));
          window.__tkHeld.length = 0;
        });
        await page.waitForTimeout(600);
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        await client.press('Space');
        await poll(() => page.evaluate(() => window.__tkHeld.map((t) => t.replace(/\(.*$/s, ''))), { message: `picked by ${how}: out with the old one, in with the new one` })
          .toEqual(['GarageResistanceUnMount', 'GarageResistanceMount']);
      }
      expect(await mounted(), 'the modules as they were').toEqual(had);
    } finally {
      await home(client);
      await page.evaluate(() => window.__tkUnhold && window.__tkUnhold());
    }
  });
};
