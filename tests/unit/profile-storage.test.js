/*
 * A profile's game settings in the page's storage (preload.js gamePrefs / writeGamePrefs, run alone with a stand-in
 * localStorage): what is read for a profile, and what a profile switch writes, removes and leaves alone. These rules
 * decide whether one profile's controls / sound / key bindings leak into another one.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { preloadFns } = require('./preload-fns.js');

const KEY = '1a2b3c4d5e';
/** A Storage stand-in (key(i) / length like the real one). */
function storage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(String(k), String(v)); },
    removeItem: (k) => { m.delete(k); },
    all: () => Object.fromEntries(m),
  };
}
function page(init) {
  const localStorage = storage(init);
  const f = preloadFns(['userPrefix', 'settingsGroup', 'gamePrefs', 'writeGamePrefs'], { localStorage });
  // (gamePrefs' objects come from the cut-out code's own realm: plain ones here, else deepEqual compares prototypes)
  return { ...f, gamePrefs: () => ({ ...f.gamePrefs() }), ls: localStorage, n: f.userPrefix(KEY) };
}

test('read for a profile: the game\'s settings (plain and per player), key bindings, list views; not logins or the client\'s own', () => {
  const p = page();
  const keep = { 'settings.battle.aimDot': 'true', 'settings:audio.volume': '0.5', 'settings.graphics.q': 'low', [`${p.n}_settings.control.mouse`]: '3',
    '-12_settings.control.mouse': 'other', 'keys.Pause.0': 'KeyP,false', [`${p.n}_keys.Pause.1`]: 'Escape,false', [`${p.n}_keys.mapping`]: 'saved',
    display_battles_as_cards: 'true', [`${p.n}_display_mission_as_cards`]: 'false', user_changed_graphics_settings: 'true' };
  const drop = { entrance_hash_key: 'secret', 'tk-battle': '{}', 'keys.Pause': 'x', keysX: 'x', 'settingsX.a': 'x', 'x_settings.battle.a': 'x' };
  // (an index of 3+ digits is read here; main.js keeps 1-2 digits only)
  for (const [k, v] of Object.entries({ ...keep, ...drop })) p.ls.setItem(k, v);
  assert.deepEqual(p.gamePrefs(), keep);
});

test('the storage\'s groups: plain or the account\'s own layer', () => {
  const { settingsGroup } = page();
  assert.equal(settingsGroup('settings.battle.aimDot'), 'settings.battle');
  assert.equal(settingsGroup('settings:audio.volume'), 'settings:audio');
  assert.equal(settingsGroup('123_settings.control.x'), 'own:settings.control');
  assert.equal(settingsGroup('-5_keys.Pause.0'), 'own:keys');
  assert.equal(settingsGroup('keys.mapping'), 'keys');
  assert.equal(settingsGroup('display_battles_as_cards'), null);
  assert.equal(settingsGroup('entrance_hash_key'), null);
});

test('a profile written: its keys in, what it lacks of its groups out, other players\' keys and logins left alone', () => {
  const p = page();
  const own = `${p.n}_`;
  Object.entries({
    'settings.battle.aimDot': 'old', 'settings.battle.damage': 'gone', 'settings.graphics.shadows': 'gone too', 'settings.game.chat': 'gone too',
    [`${own}settings.control.mouse`]: 'old', [`${own}settings.control.invert`]: 'gone', '-77_settings.control.mouse': 'another player',
    entrance_hash_key: 'login', display_battles_as_cards: 'true',
  }).forEach(([k, v]) => p.ls.setItem(k, v));
  p.writeGamePrefs({ 'settings.battle.aimDot': 'new', [`${own}settings.control.mouse`]: 'new' }, KEY);
  assert.deepEqual(p.ls.all(), {
    'settings.battle.aimDot': 'new', [`${own}settings.control.mouse`]: 'new', '-77_settings.control.mouse': 'another player',
    entrance_hash_key: 'login', display_battles_as_cards: 'true', user_changed_graphics_settings: 'true',
  });
});

test('a profile without any of the account\'s own keys (older): the account\'s own layer stays as it is', () => {
  const p = page();
  p.ls.setItem(`${p.n}_settings.control.mouse`, 'mine');
  p.ls.setItem('settings.battle.x', 'old');
  p.writeGamePrefs({ 'settings.battle.aimDot': 'true' }, KEY);
  assert.equal(p.ls.getItem(`${p.n}_settings.control.mouse`), 'mine');
  assert.equal(p.ls.getItem('settings.battle.x'), null, 'plain settings: what profiles always held, so it goes');
});

test('sound and key bindings: kept when the profile has none of them (older profiles), replaced when it has some', () => {
  const p = page();
  const own = `${p.n}_`;
  const fill = () => Object.entries({ 'settings:audio.volume': '0.3', 'settings:audio.music': '0', [`${own}settings:audio.volume`]: '0.9',
    [`${own}keys.Pause.0`]: 'KeyP,false', [`${own}keys.mapping`]: 'saved', [`${own}settings.control.mouse`]: '1' }).forEach(([k, v]) => p.ls.setItem(k, v));
  fill();
  p.writeGamePrefs({ [`${own}settings.control.mouse`]: '2' }, KEY);
  assert.equal(p.ls.getItem('settings:audio.volume'), '0.3', 'sound: kept');
  assert.equal(p.ls.getItem(`${own}settings:audio.volume`), '0.9');
  assert.equal(p.ls.getItem(`${own}keys.Pause.0`), 'KeyP,false', 'key bindings: kept');
  assert.equal(p.ls.getItem(`${own}keys.mapping`), 'saved');
  fill();
  p.writeGamePrefs({ 'settings:audio.volume': '0.5', [`${own}keys.Jump.0`]: 'Space,false', [`${own}keys.mapping`]: 'saved' }, KEY);
  assert.equal(p.ls.getItem('settings:audio.volume'), '0.5');
  assert.equal(p.ls.getItem('settings:audio.music'), null, 'the profile has sound: what it lacks of it goes');
  assert.equal(p.ls.getItem(`${own}keys.Pause.0`), null, 'the profile has key bindings: the others go');
  assert.equal(p.ls.getItem(`${own}keys.Jump.0`), 'Space,false');
});

test('owned groups (a reset, a new account, a code): the storage\'s keys of them go, plain and own, without keys in the profile', () => {
  const p = page();
  const own = `${p.n}_`;
  Object.entries({ 'settings:audio.volume': '0.3', [`${own}settings:audio.volume`]: '0.9', [`${own}keys.Pause.0`]: 'KeyP,false',
    'settings.battle.aimDot': 'x', 'settings.graphics.q': 'high', '-77_keys.Pause.0': 'another player' }).forEach(([k, v]) => p.ls.setItem(k, v));
  p.writeGamePrefs({ 'tk:clear': ['settings:audio', 'keys'], 'settings.graphics.q': 'high' }, KEY);
  assert.deepEqual(p.ls.all(), { 'settings.graphics.q': 'high', '-77_keys.Pause.0': 'another player', user_changed_graphics_settings: 'true' },
    'sound and keys cleared, battle (plain) gone as always, the clear list itself never stored');
});

test('no account known (a page before the login): only plain keys are touched', () => {
  const p = page();
  p.ls.setItem(`${p.n}_settings.control.mouse`, 'mine');
  p.ls.setItem('settings.battle.a', 'old');
  p.writeGamePrefs({ 'settings.battle.b': 'new', 'tk:clear': ['settings.control'] }, null);
  assert.equal(p.ls.getItem(`${p.n}_settings.control.mouse`), 'mine');
  assert.equal(p.ls.getItem('settings.battle.a'), null);
  assert.equal(p.ls.getItem('settings.battle.b'), 'new');
});

test('round trip: what gamePrefs reads, writeGamePrefs puts back exactly (a switch away and back changes nothing)', () => {
  const p = page();
  const own = `${p.n}_`;
  const mine = { 'settings.battle.aimDot': 'true', 'settings:audio.volume': '0.4', [`${own}settings.control.mouse`]: '7', [`${own}keys.Pause.0`]: 'KeyP,false',
    [`${own}keys.mapping`]: 'saved', 'settings.graphics.q': 'low', [`${own}display_battles_as_cards`]: 'true', user_changed_graphics_settings: 'true' };
  Object.entries(mine).forEach(([k, v]) => p.ls.setItem(k, v));
  const snap = p.gamePrefs();
  // another profile in between
  p.writeGamePrefs({ 'settings.battle.aimDot': 'false', 'tk:clear': ['settings:audio', 'settings.control', 'keys'] }, KEY);
  assert.notDeepEqual(p.gamePrefs(), snap);
  p.writeGamePrefs(snap, KEY);
  assert.deepEqual(p.gamePrefs(), mine);
});
