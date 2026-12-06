/*
 * All live checks in ONE test: every client start is a login, and Playwright starts a new client after each failed test
 * (many logins in a short time left the game on its loading screen, 2026-12-02). A failed check is recorded and the
 * next one runs on the same client. TK_ONLY=lobby,friends runs only those groups.
 */
const { test, expect, check } = require('./client.js');

const GROUPS = {
  lobby: require('./checks/lobby.js'),
  menu: require('./checks/menu.js'),
  battlelist: require('./checks/battlelist.js'),
  presets: require('./checks/presets.js'),
  garage: require('./checks/garage.js'),
  settings: require('./checks/settings.js'),
  profiles: require('./checks/profiles.js'),
  panels: require('./checks/panels.js'),
  look: require('./checks/look.js'),
  friends: require('./checks/friends.js'), // (last: ~2 minutes)
  battle: require('./checks/battle.js'), // (only when asked for: makes a private battle, npm run test:battle)
  freeze: require('./checks/freeze.js'), // (the very last: hangs the page and ends its process)
};
const ASKED = ['battle'];

test('live checks', async ({ client }) => {
  const only = String(process.env.TK_ONLY || '').split(',').map((x) => x.trim()).filter(Boolean);
  for (const [name, run] of Object.entries(GROUPS)) {
    if (only.length ? !only.includes(name) : ASKED.includes(name)) continue;
    await test.step(name, () => run(client));
  }
  // (last: nothing of the client failed meanwhile)
  await check('no client errors in the log', async () => {
    const bad = client.log().filter((l) => /^\S+\s+page[^:]*: .* failed: /.test(l) || (/page error/.test(l) && /preload|__tk/.test(l)));
    expect(bad).toEqual([]);
  });
});
