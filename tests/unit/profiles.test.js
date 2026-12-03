/*
 * Profiles and share codes (main.js) without the game: main.js runs in the sandbox (temp data folder, fake Electron), the
 * tests talk to it like the page does (ipcMain handlers) and call its code functions directly.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const { load } = require('./sandbox.js');

const EXPOSE = ['exportCode', 'importCode', 'withCode', 'cleanCodeClient', 'shareSame', 'cleanGame', 'gameOut', 'userPrefix', 'DEFAULT_SETTINGS',
  'LEARNT_KEYS', 'DEVICE_KEYS', 'PART_IDS', 'writeProfiles'];
const STUBS = { './spotify': { register() {}, watch() {} }, './updater': { register() {}, start() {} } };
const main = (opts = {}) => load('src/main.js', { expose: EXPOSE, stubs: STUBS, ...opts });

const KEY = '1a2b3c4d5e'; // (an account id in hex, as the page sends it)
const KEY2 = '7f00aa11';

/** A profile with a bit of everything in it. */
function sample(D) {
  return {
    name: 'Mine',
    client: {
      ...structuredClone(D),
      custom: true,
      preset: 'p1',
      presets: { p1: { name: 'Big radar', base: 'normal', hidden: { chat: true }, layout: { radar: { x: 0.1, y: 0.2, s: 1.5 } } } },
      battlePresets: [{ id: 'b1', name: 'CTF night', mode: 'CTF', map: 'Highways' }],
      menuKeys: [{ code: 'F7' }],
      friendsKey: { code: 'KeyG' },
      tabAway: false,
      playTiles: { learnt: true }, // (learnt from this PC: never in a code)
      vsync: false, // (the PC's)
    },
    game: {
      'settings.battle.aimDot': 'true',
      '@settings.control.mouseSensitivity': '7',
      '@keys.DropFlag.0': 'KeyV,false',
      '@keys.mapping': 'saved',
      'settings:audio.volume': '0.4',
      'settings.graphics.shadows': 'false', // (the PC's: never in a code)
      'settings.game.chat': 'true', // (GAME tab: not shared)
      display_battles_as_cards: 'true',
    },
  };
}

test('share code: all parts there and back, without what belongs to the PC', () => {
  const s = main();
  try {
    const { exportCode, importCode, DEFAULT_SETTINGS: D, PART_IDS } = s.fns;
    const p = sample(D);
    const code = exportCode(p);
    assert.match(code, /^TKPROF1\.[A-Za-z0-9_-]+$/);
    const d = importCode(`some text around it ${code} and after`);
    assert.equal(typeof d, 'object', d);
    assert.equal(d.name, 'Mine');
    assert.deepEqual([...d.parts].sort(), [...PART_IDS].sort());
    for (const k of ['custom', 'preset', 'presets', 'battlePresets', 'menuKeys', 'friendsKey', 'tabAway']) assert.deepEqual(d.client[k], p.client[k], k);
    assert.ok(!('playTiles' in d.client), 'learnt keys stay out');
    assert.ok(!('vsync' in d.client), 'device keys stay out');
    assert.deepEqual(d.game, {
      'settings.battle.aimDot': 'true', '@settings.control.mouseSensitivity': '7', '@keys.DropFlag.0': 'KeyV,false', '@keys.mapping': 'saved',
      'settings:audio.volume': '0.4', display_battles_as_cards: 'true',
    });
  } finally { s.cleanup(); }
});

test('share code: only the picked parts', () => {
  const s = main();
  try {
    const { exportCode, importCode, DEFAULT_SETTINGS: D } = s.fns;
    const p = sample(D);
    const hud = importCode(exportCode(p, ['hud']));
    assert.deepEqual(hud.parts, ['hud']);
    assert.deepEqual(Object.keys(hud.client).sort(), Object.keys(hud.client).filter((k) => ['custom', 'preset', 'presets', 'odFormat', 'toolbar', 'hudWheel'].includes(k)).sort());
    assert.deepEqual(hud.client.presets, p.client.presets);
    assert.deepEqual(hud.game, {});
    const ctl = importCode(exportCode(p, ['gControl', 'nonsense']));
    assert.deepEqual(ctl.parts, ['gControl']);
    assert.deepEqual(ctl.client, {});
    assert.deepEqual(ctl.game, { '@settings.control.mouseSensitivity': '7', '@keys.DropFlag.0': 'KeyV,false', '@keys.mapping': 'saved' });
  } finally { s.cleanup(); }
});

test('share code: broken and hostile codes', () => {
  const s = main();
  try {
    const { importCode, DEFAULT_SETTINGS: D } = s.fns;
    const make = (o) => 'TKPROF1.' + zlib.deflateRawSync(Buffer.from(JSON.stringify(o))).toString('base64url');
    assert.equal(importCode('hello'), 'That is no profile code');
    assert.equal(importCode(''), 'That is no profile code');
    assert.equal(importCode('TKPROF1.notdeflateatall'), 'That profile code is broken');
    assert.equal(importCode(make({ v: 2, client: {} })), 'That profile code is broken');
    assert.equal(importCode(make({ v: 1, client: {}, parts: ['nope'] })), 'That profile code is empty');
    const boolKey = Object.keys(D).find((k) => typeof D[k] === 'boolean' && !['vsync'].includes(k));
    const d = importCode(make({
      v: 1, name: 'Bad\u0001Name\u0007', parts: ['hud', 'features'],
      client: JSON.parse(`{"__proto__":{"polluted":true},"notASetting":1,"${boolKey}":"yes","preset":"ghost","presets":{"a":{"name":"${'x'.repeat(300)}","n":1e999,"ok":"fine"}}}`),
      game: { 'settings.battle.x': 'ok', evil: 'no', 'settings.battle.y': 5 },
    }));
    assert.equal(typeof d, 'object', d);
    assert.equal(d.name, 'BadName');
    assert.equal({}.polluted, undefined, 'no prototype pollution');
    assert.ok(!Object.prototype.hasOwnProperty.call(d.client, '__proto__'));
    assert.ok(!('notASetting' in d.client), 'unknown settings dropped');
    assert.ok(!(boolKey in d.client), 'a switch must stay a switch');
    assert.ok(!('preset' in d.client), 'selected preset must be one of the code\'s own');
    // (1e999 turns into null when the code is written as JSON: plain data, kept)
    assert.deepEqual(d.client.presets, { a: { n: null, ok: 'fine' } }, 'long texts dropped');
    assert.deepEqual(d.game, { 'settings.battle.x': 'ok' }, 'only shared game groups, strings');
    // (battle isn't one of the code's parts: taking the code over leaves the profile's battle settings alone)
    const into = s.fns.withCode({ client: {}, game: { 'settings.battle.x': 'mine' } }, d);
    assert.equal(into.game['settings.battle.x'], 'mine');
    const name = importCode(make({ v: 1, client: {}, parts: ['hud'] }));
    assert.equal(name.name, 'Imported');
  } finally { s.cleanup(); }
});

test('share code from before parts existed: all client parts, game parts it has keys of', () => {
  const s = main();
  try {
    const { importCode } = s.fns;
    const make = (o) => 'TKPROF1.' + zlib.deflateRawSync(Buffer.from(JSON.stringify(o))).toString('base64url');
    const d = importCode(make({ v: 1, name: 'Old', client: { custom: true }, game: { 'settings.battle.aimDot': 'false' } }));
    assert.ok(d.parts.includes('hud') && d.parts.includes('features') && d.parts.includes('keys') && d.parts.includes('battlePresets'));
    assert.ok(d.parts.includes('gBattle'));
    assert.ok(!d.parts.includes('gAudio') && !d.parts.includes('gControl'), 'no sound / controls keys: those stay yours');
  } finally { s.cleanup(); }
});

test('withCode: carried parts replaced whole, the rest kept', () => {
  const s = main();
  try {
    const { withCode, DEFAULT_SETTINGS: D } = s.fns;
    const base = sample(D);
    const got = withCode(base, { parts: ['battlePresets', 'gBattle'], client: {}, game: { 'settings.battle.damage': 'false' } });
    assert.deepEqual(got.client.battlePresets, D.battlePresets, 'a carried part the code has nothing of = defaults');
    assert.deepEqual(got.client.presets, base.client.presets, 'HUD not carried: kept');
    assert.equal(got.client.friendsKey.code, 'KeyG', 'keys not carried: kept');
    assert.equal(got.game['settings.battle.aimDot'], undefined, 'battle group replaced whole');
    assert.equal(got.game['settings.battle.damage'], 'false');
    assert.equal(got.game['settings.graphics.shadows'], 'false', 'graphics always kept');
    assert.equal(got.game['@settings.control.mouseSensitivity'], '7', 'controls not carried: kept');
    assert.deepEqual(got.own, ['gBattle'], 'the carried game group is owned now');
    assert.ok(!('vsync' in got.client));
  } finally { s.cleanup(); }
});

test('game settings: the account\'s own layer goes in as @ and comes back with its number', () => {
  const s = main();
  try {
    const { cleanGame, gameOut, userPrefix } = s.fns;
    const n = userPrefix(KEY);
    assert.match(n, /^-?\d+$/);
    const big = BigInt('0x' + KEY);
    assert.equal(n, String((Number(big & 0xffffffffn) | 0) ^ (Number(big >> 32n) | 0)), 'Kotlin Long hashCode');
    const store = { [`${n}_settings.control.x`]: '1', [`${n}_keys.Pause.0`]: 'KeyP,false', '999_settings.control.x': 'other player', 'settings.battle.a': 'b', 'tk-battle': 'client', 'settings.graphics.q': 'hi', 'settings.battle.long': 'x'.repeat(20001) };
    const g = cleanGame(store, KEY);
    assert.deepEqual(g, { '@settings.control.x': '1', '@keys.Pause.0': 'KeyP,false', 'settings.battle.a': 'b', 'settings.graphics.q': 'hi' });
    assert.deepEqual(gameOut(g, KEY), { [`${n}_settings.control.x`]: '1', [`${n}_keys.Pause.0`]: 'KeyP,false', 'settings.battle.a': 'b', 'settings.graphics.q': 'hi' });
  } finally { s.cleanup(); }
});

test('shareSame: the same settings under another name match, a changed switch doesn\'t', () => {
  const s = main();
  try {
    const { shareSame, DEFAULT_SETTINGS: D } = s.fns;
    const a = sample(D);
    const b = { ...structuredClone(a), name: 'Other name' };
    b.client.playTiles = { other: 1 }; // (learnt: doesn't count)
    b.game['settings.graphics.shadows'] = 'true'; // (graphics: doesn't count)
    assert.equal(shareSame(a, b), true);
    b.client.tabAway = true;
    assert.equal(shareSame(a, b), false);
  } finally { s.cleanup(); }
});

test('profiles: a whole session through the page\'s IPC, saved and read back', async () => {
  const s = main();
  let s2 = null;
  try {
    const pg = s.page(1);
    const game = { 'settings.battle.aimDot': 'true', 'settings.graphics.q': 'high' };
    // the page starts: no profiles yet; then the login tells the account
    const start = s.send('tk:settings-get', pg, { hash: null, game });
    assert.equal(start.key, null);
    const bind = await s.invoke('tk:profile-bind', pg, KEY, 'Tester', game);
    assert.equal(bind.ok, true, JSON.stringify(bind));
    let v = await s.invoke('tk:prof-list', pg);
    assert.deepEqual(v.list.map((x) => x.name), ['Default']);
    // new profile = copy, selected, named Profile 2
    v = await s.invoke('tk:prof-new', pg, game);
    assert.deepEqual(v.list.map((x) => x.name), ['Default', 'Profile 2']);
    assert.equal(v.active, v.pid);
    // a client setting goes into the selected profile only
    s.send('tk:settings-set', pg, { tabAway: false });
    // rename: taken name refused (any case), a free one taken; spaces squeezed
    let r = await s.invoke('tk:prof-rename', pg, v.pid, 'default');
    assert.equal(r.error, 'A profile has that name already');
    r = await s.invoke('tk:prof-rename', pg, v.pid, '  My   setup ');
    assert.deepEqual(r.list.map((x) => x.name), ['Default', 'My setup']);
    // share it: the code lands on the clipboard (look = only shown, not copied)
    const looked = await s.invoke('tk:prof-export', pg, v.pid, ['features'], true);
    assert.equal(s.fake.clipboard(), '');
    const code = await s.invoke('tk:prof-export', pg, v.pid, null);
    assert.equal(s.fake.clipboard(), code);
    assert.notEqual(looked, code);
    // import it: a new profile with the code's name, unique, selected, the page starts again with it
    const imp = await s.invoke('tk:prof-import', pg, game, code);
    assert.equal(imp.reload, true);
    assert.deepEqual(imp.list.map((x) => x.name), ['Default', 'My setup', 'My setup (2)']);
    // paste into Default (not in use): keeps its name, gets the settings
    const def = imp.list[0].id;
    const pasted = await s.invoke('tk:prof-paste', pg, def, game, code);
    assert.equal(pasted.pasted, 'Default');
    assert.equal((await s.invoke('tk:prof-paste', pg, def, game, 'junk')).error, 'That is no profile code');
    // reorder, star, delete the one in use: back to the main (starred) one
    const ids = imp.list.map((x) => x.id);
    v = await s.invoke('tk:prof-order', pg, [ids[2], ids[0], ids[1]]);
    assert.deepEqual(v.list.map((x) => x.id), [ids[2], ids[0], ids[1]]);
    assert.deepEqual((await s.invoke('tk:prof-order', pg, [ids[0], ids[0], ids[1]])).list.map((x) => x.id), [ids[2], ids[0], ids[1]], 'a broken order is ignored');
    v = await s.invoke('tk:prof-main', pg, ids[1]);
    assert.equal(v.main, ids[1]);
    v = await s.invoke('tk:prof-delete', pg, imp.active);
    assert.equal(v.reload, true);
    assert.equal(v.active, ids[1], 'deleting the one in use goes to the main profile');
    assert.equal(v.list.length, 2);
    // reset everything: defaults and named after its place
    const rs = await s.invoke('tk:prof-reset', pg, ids[1], s.fns.PART_IDS, game);
    assert.equal(rs.reload, true);
    assert.equal(rs.list.find((x) => x.id === ids[1]).name, `Profile ${rs.list.findIndex((x) => x.id === ids[1]) + 1}`);
    assert.equal((await s.invoke('tk:prof-reset', pg, ids[1], [], game)).error, 'Nothing picked');
    // the last one can't be deleted
    await s.invoke('tk:prof-delete', pg, ids[0]);
    assert.equal(await s.invoke('tk:prof-delete', pg, ids[1]), null);
    // saved to disk (after the save delay) and read back by a fresh start
    s.flush();
    const file = s.read('profiles.json');
    assert.ok(file && file.accounts[KEY], 'profiles.json written');
    s2 = main({ dir: s.dir, fake: undefined });
    const pg2 = s2.page(5);
    const again = s2.send('tk:settings-get', pg2, { hash: null, game });
    assert.equal(again.key, KEY, 'the main window\'s last account');
    const v2 = await s2.invoke('tk:prof-list', pg2);
    assert.deepEqual(v2.list.map((x) => x.name), file.accounts[KEY].list.map((x) => x.name));
  } finally { s.cleanup(); if (s2) s2.cleanup(); }
});

test('profiles: a second account gets a fresh profile and can import from the main account', async () => {
  const s = main();
  try {
    const game = { 'settings.battle.aimDot': 'true' };
    const a = s.page(1), b = s.page(2);
    // the first account: its profile, a setting changed, saved in the switcher (first saved = main account)
    s.send('tk:settings-get', a, { hash: null, game });
    await s.invoke('tk:profile-bind', a, KEY, 'MainOne', game);
    s.send('tk:settings-set', a, { tabAway: false, custom: true });
    assert.equal(await s.invoke('tk:acc-save', a, { key: KEY, name: 'MainOne', hash: 'h-main' }), true);
    // the second account logs in in another window: a fresh profile (defaults), the page starts again with it
    s.send('tk:settings-get', b, { hash: null, game });
    const bind = await s.invoke('tk:profile-bind', b, KEY2, 'Second', game);
    assert.equal(bind.reload, true);
    assert.equal(bind.settings.tabAway, s.fns.DEFAULT_SETTINGS.tabAway, 'fresh = defaults, not the other account\'s');
    let v = await s.invoke('tk:prof-list', b);
    assert.equal(v.fromMain, 'MainOne');
    assert.equal(v.fromMainHave, null);
    const imp = await s.invoke('tk:prof-from-main', b, game);
    assert.equal(imp.reload, true);
    assert.deepEqual(imp.list.map((x) => x.name), ['Default', 'Imported from MainOne']);
    v = await s.invoke('tk:prof-list', b);
    assert.equal(v.fromMainHave, 'Imported from MainOne', '"Nothing new to import" now');
    assert.equal((await s.invoke('tk:prof-from-main', a, game)).error, 'This is the main account');
  } finally { s.cleanup(); }
});

test('only the game\'s own page gets answers', async () => {
  const s = main();
  try {
    const evil = s.page(9, 'https://tankionline.com.evil.example/');
    const http = s.page(10, 'http://tankionline.com/');
    for (const pg of [evil, http]) {
      assert.equal(await s.invoke('tk:prof-list', pg), null);
      assert.deepEqual(await s.invoke('tk:acc-list', pg), []);
      assert.equal(await s.invoke('tk:acc-get', pg, KEY), null);
      assert.deepEqual(s.send('tk:vault-get', pg), { on: false });
      assert.equal(s.send('tk:settings-get', pg, { hash: null, game: {} }).game, null);
      assert.equal(await s.invoke('tk:profile-bind', pg, KEY, 'x', {}), null);
    }
    assert.ok(s.send('tk:settings-get', s.page(11, 'https://c1.eu.tankionline.com/x'), { hash: null, game: {} }), 'subdomains are the game');
  } finally { s.cleanup(); }
});
