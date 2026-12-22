/*
 * Profiles, every way through main.js (his wish 2026-12-04: "very thorough profile tests"): a page's start (first profile
 * ever, a new account, F5, a saved login of another account), the bind after the login, the login form's pre-bind, the
 * game's settings coming in, client settings (into the profile in use only, other windows told), and each button of the
 * profiles box (select, new, rename, delete, star, order, parts, share, paste, reset, import, from the main account),
 * profiles.json from older versions or broken, and the limits. In the sandbox: temp data folder, fake Electron.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { load } = require('./sandbox.js');

const EXPOSE = ['DEFAULT_SETTINGS', 'LEARNT_KEYS', 'PART_IDS', 'userPrefix', 'exportCode', 'importCode', 'writeProfiles'];
const STUBS = { './spotify': { register() {}, watch() {} }, './updater': { register() {}, start() {} } };
const KEY = '1a2b3c4d5e', KEY2 = '7f00aa11', KEY3 = 'abc123';
const ALL_GROUPS = ['settings.battle', 'settings.control', 'keys', 'settings:audio'];

/** main.js in the sandbox; `files` = what its data folder holds before the start; `wins` = the windows it sees. */
function main({ files = null, wins = null, disk = null } = {}) {
  let dir;
  if (files) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-unit-'));
    const ud = path.join(dir, 'appData', "Goku's Tanki Tweaks");
    fs.mkdirSync(ud, { recursive: true });
    for (const [n, v] of Object.entries(files)) fs.writeFileSync(path.join(ud, n), typeof v === 'string' ? v : JSON.stringify(v));
  }
  const electron = wins ? { BrowserWindow: { getAllWindows: () => wins, fromWebContents: () => null, getFocusedWindow: () => null } } : undefined;
  const s = load('src/main.js', { expose: EXPOSE, stubs: disk ? { ...STUBS, './disk': disk } : STUBS, ...(dir ? { dir } : {}), ...(electron ? { electron } : {}) });
  s.D = s.fns.DEFAULT_SETTINGS;
  s.pre = (key) => `${s.fns.userPrefix(key)}_`;
  /** profiles.json as written (the save timers run first). */
  s.saved = () => { s.flush(); return s.read('profiles.json'); };
  s.acct = (key) => s.saved().accounts[key];
  s.prof = (key, id) => { const a = s.acct(key); return a.list.find((x) => x.id === (id || a.active)); };
  /** What main.js sent to page `pg` on `ch`. */
  s.got = (pg, ch) => s.fake.sent.filter(([id, c]) => id === pg.sender.id && c === ch).map((x) => x[2]);
  return s;
}
/** A page that has started and logged in as `key` (the first account ever gets the page's settings as they are). */
async function loggedIn(s, key, name, game = {}, id) {
  const pg = s.page(id);
  s.send('tk:settings-get', pg, { hash: null, game });
  await s.invoke('tk:profile-bind', pg, key, name, game);
  return pg;
}
const code = (o) => 'TKPROF1.' + zlib.deflateRawSync(Buffer.from(JSON.stringify(o))).toString('base64url');

test('a failed profile write never confirms success and retries the newest edit without losing the previous file', async () => {
  const real = require('../../src/disk.js');
  let blocked = false;
  const s = main({ disk: { ...real, write(file, ...args) {
    if (blocked && file.endsWith('profiles.json')) throw Object.assign(new Error('full'), { code: 'ENOSPC' });
    real.write(file, ...args);
  } } });
  try {
    const pg = await loggedIn(s, KEY, 'One');
    s.flush();
    const before = s.read('profiles.json');
    const sent = () => s.got(pg, 'tk:prof-saved');
    blocked = true;
    s.send('tk:settings-set', pg, { custom: true }, { key: KEY, pid: '1', seq: 1 });
    assert.deepEqual(sent(), []);
    s.flush();
    assert.equal(sent().at(-1).failed, true);
    assert.deepEqual(s.read('profiles.json'), before);
    s.send('tk:profile-game', pg, KEY, '1', { 'settings.battle.x': 'yes' }, 2);
    assert.equal(sent().length, 1);
    blocked = false;
    s.flush();
    assert.deepEqual(sent().at(-1), { pid: '1', name: 'Default', changed: true, seq: 2 });
    const p = s.read('profiles.json').accounts[KEY].list[0];
    assert.equal(p.client.custom, true);
    assert.equal(p.game['settings.battle.x'], 'yes');
  } finally { s.cleanup(); }
});

test('a device settings error warns once per outage and saves the latest changes on recovery', () => {
  const wins = [], real = require('../../src/disk.js');
  let blocked = true;
  const s = main({ wins, disk: { ...real, write(file, ...args) {
    if (blocked && file.endsWith('settings.json')) throw new Error('device busy');
    real.write(file, ...args);
  } } });
  try {
    const pg = s.page(1);
    wins.push({ isDestroyed: () => false, webContents: pg.sender });
    s.send('tk:settings-get', pg, { hash: null, game: {} });
    s.send('tk:settings-set', pg, { darkBg: !s.D.darkBg });
    s.flush();
    s.flush();
    assert.deepEqual(s.got(pg, 'tk:save-failed'), ['settings']);
    s.send('tk:settings-set', pg, { custom: !s.D.custom });
    blocked = false;
    s.flush();
    assert.equal(s.read('hud-settings.json').custom, !s.D.custom);
    assert.equal(s.read('hud-settings.json').darkBg, !s.D.darkBg);
  } finally { s.cleanup(); }
});

test('late client saves cannot follow the window into another account or profile', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One');
    const { pid } = await s.invoke('tk:prof-new', pg, {});
    s.send('tk:settings-set', pg, { custom: true }, { key: KEY, pid: '1' });
    s.send('tk:settings-set', pg, { custom: true }, { key: KEY2, pid });
    assert.equal(s.prof(KEY).client.custom, false);
    s.send('tk:settings-set', pg, { custom: true }, { key: KEY, pid });
    assert.equal(s.prof(KEY).client.custom, true);
    assert.equal(s.prof(KEY, '1').client.custom, false);
  } finally { s.cleanup(); }
});

test('preview, import and paste respect the recipient’s selection, graphics and shared replay quota', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One');
    const game = { 'settings.battle.x': 'mine', 'settings.graphics.q': 'mine' };
    s.send('tk:settings-set', pg, { darkBg: true, replayMax: '500' });
    const text = code({ v: 1, name: 'Setup', parts: ['hud', 'features', 'gBattle', 'hud', 'unknown'],
      client: { custom: true, darkBg: false, replayMax: '0' }, game: { 'settings.battle.x': 'other', 'settings.graphics.q': 'other' } });
    const before = s.acct(KEY);
    const preview = await s.invoke('tk:prof-preview', pg, text);
    assert.equal(preview.name, 'Setup');
    assert.deepEqual(preview.parts.map(x => x.id), ['hud', 'features', 'gBattle']);
    for (const bad of ['TKPROF1.aaaaaaaa', code({ v: 1, client: {}, parts: 'hud' }), code({ v: 1, client: [] })]) {
      assert.ok((await s.invoke('tk:prof-preview', pg, bad)).error);
    }
    assert.ok((await s.invoke('tk:prof-import', pg, game, text, [])).error);
    assert.ok((await s.invoke('tk:prof-paste', pg, '1', game, text, ['gAudio'])).error);
    assert.deepEqual(s.acct(KEY), before);
    const { pid } = await s.invoke('tk:prof-import', pg, game, text, ['hud']);
    const p = s.prof(KEY);
    assert.equal(p.client.custom, true);
    assert.equal(p.client.darkBg, true);
    assert.deepEqual(p.game, game);
    await s.invoke('tk:prof-paste', pg, pid, game, text, ['features', 'gBattle']);
    const pasted = s.prof(KEY);
    assert.equal(pasted.client.darkBg, false);
    assert.equal(pasted.client.replayMax, '500');
    assert.deepEqual(pasted.game, { ...game, 'settings.battle.x': 'other' });
    assert.equal(s.prof(KEY, '1').client.custom, false);
  } finally { s.cleanup(); }
});

test('main import previews the selected profile, rejects a stale choice and can copy just the HUD', async () => {
  const s = main();
  try {
    const a = await loggedIn(s, KEY, 'Main', {}, 1);
    await s.invoke('tk:acc-save', a, { key: KEY, name: 'Main', hash: 'test' });
    const b = await loggedIn(s, KEY2, 'Two', {}, 2);
    const old = (await s.invoke('tk:prof-list', b)).source;
    const { pid } = await s.invoke('tk:prof-new', a, {});
    s.send('tk:settings-set', a, { custom: true, darkBg: false });
    const { source } = await s.invoke('tk:prof-list', b);
    assert.equal(source.id, pid);
    assert.equal(source.name, s.prof(KEY).name);
    assert.ok(source.parts.some(p => p.id === 'hud'));
    const before = s.acct(KEY2);
    assert.ok((await s.invoke('tk:prof-from-main', b, {}, 'current', ['hud'], old)).error);
    assert.deepEqual(s.acct(KEY2), before);
    const result = await s.invoke('tk:prof-from-main', b, {}, 'current', ['hud'], source);
    assert.equal(result.reload, true);
    assert.equal(s.prof(KEY2).client.custom, true);
    assert.equal(s.prof(KEY2).client.darkBg, true);
  } finally { s.cleanup(); }
});
test('the first profile ever: the settings you had and the game\'s storage, as they are (the PC\'s vsync stays the PC\'s)', async () => {
  const s = main({ files: { 'hud-settings.json': { tabAway: false, darkBg: false, vsync: false } } });
  try {
    const pg = s.page(1);
    const game = { 'settings.battle.aimDot': 'false', [`${s.pre(KEY)}settings.control.mouse`]: '5', [`${s.pre(KEY2)}settings.control.mouse`]: 'theirs',
      'settings.graphics.q': 'low', 'tk-battle': 'client', 'entrance_hash_key': 'secret' };
    const start = s.send('tk:settings-get', pg, { hash: null, game });
    assert.equal(start.key, null, 'no account known yet');
    assert.equal(start.settings.tabAway, false);
    assert.equal(start.settings.vsync, false);
    assert.deepEqual(await s.invoke('tk:profile-bind', pg, KEY, 'Me', game), { ok: true, pid: '1' }, 'no second start');
    const p = s.prof(KEY);
    assert.equal(p.name, 'Default');
    assert.equal(p.client.tabAway, false);
    assert.equal(p.client.darkBg, false);
    assert.ok(!('vsync' in p.client), 'vsync is the PC\'s, not the profile\'s');
    assert.deepEqual(p.game, { 'settings.battle.aimDot': 'false', '@settings.control.mouse': '5', 'settings.graphics.q': 'low' },
      'its own layer as @, another player\'s keys, client keys and the login left out');
    assert.equal(s.acct(KEY).name, 'Me');
    assert.equal(s.saved().last, KEY);
  } finally { s.cleanup(); }
});

test('a new account (not the first): the defaults, what the client learnt on this PC, of the game only the graphics; its groups cleared', async () => {
  const s = main();
  try {
    const a = await loggedIn(s, KEY, 'One', {}, 1);
    s.send('tk:settings-set', a, { tabAway: false, playTiles: { quick: 'Q' } });
    // (window 2 starts as the last account, then the game says it's another one)
    const b = s.page(2);
    const game = { 'settings.battle.aimDot': 'false', 'settings.graphics.q': 'high', user_changed_graphics_settings: 'true', 'settings:audio.volume': '0.2' };
    assert.equal(s.send('tk:settings-get', b, { hash: null, game }).key, KEY);
    const r = await s.invoke('tk:profile-bind', b, KEY2, 'Two', game);
    assert.equal(r.reload, true, 'the page starts again with its profile');
    assert.equal(r.settings.tabAway, s.D.tabAway, 'not the other account\'s switches');
    assert.deepEqual(r.settings.playTiles, { quick: 'Q' }, 'what the client learnt on this PC stays');
    assert.deepEqual([...r.game['tk:clear']].sort(), [...ALL_GROUPS].sort(), 'battle, controls, keys and sound at the game\'s defaults');
    assert.equal(r.game['settings.graphics.q'], 'high', 'the PC\'s graphics');
    assert.equal(r.game['settings.battle.aimDot'], undefined);
    assert.equal(r.game['settings:audio.volume'], undefined);
    assert.deepEqual(s.prof(KEY2).own.sort(), ['gAudio', 'gBattle', 'gControl']);
    assert.equal(s.prof(KEY).client.tabAway, false, 'the first account\'s profile untouched');
  } finally { s.cleanup(); }
});

test('F5 in the same account: the storage is the newest (into the profile), nothing written back', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One', { 'settings.battle.aimDot': 'true' }, 1);
    const now = { 'settings.battle.aimDot': 'false', 'settings.battle.damage': 'true' };
    const r = s.send('tk:settings-get', pg, { hash: null, game: now });
    assert.equal(r.key, KEY);
    assert.equal(r.game, null, 'the storage stays as it is');
    assert.equal(r.pid, '1');
    assert.deepEqual(s.prof(KEY).game, now);
  } finally { s.cleanup(); }
});

test('a saved login of another account in this window: its profile comes, the storage goes into the one it had', async () => {
  const s = main();
  try {
    const a = await loggedIn(s, KEY, 'One', { 'settings.battle.aimDot': 'true' }, 1);
    // (account 2: saved in the switcher with its pass, a profile with its own game settings)
    const b = await loggedIn(s, KEY2, 'Two', {}, 2);
    s.send('tk:profile-game', b, KEY2, '1', { 'settings.battle.aimDot': 'false', [`${s.pre(KEY2)}settings.control.mouse`]: '9' });
    assert.equal(await s.invoke('tk:acc-save', b, { key: KEY2, name: 'Two', hash: 'pass-two' }), true);
    // window 1 starts again with account 2's pass in its storage (the switcher)
    const r = s.send('tk:settings-get', a, { hash: 'pass-two', game: { 'settings.battle.aimDot': 'changed in one' } });
    assert.equal(r.key, KEY2);
    assert.equal(r.game['settings.battle.aimDot'], 'false');
    assert.equal(r.game[`${s.pre(KEY2)}settings.control.mouse`], '9', 'its own layer under its own number');
    assert.equal(s.prof(KEY).game['settings.battle.aimDot'], 'changed in one', 'what window 1 had went into account 1\'s profile');
  } finally { s.cleanup(); }
});

test('the bind after the login: the same account = ok (its name kept up to date), another one = start again, odd ids refused', async () => {
  const s = main();
  try {
    const a = await loggedIn(s, KEY, 'One', {}, 1);
    assert.deepEqual(await s.invoke('tk:profile-bind', a, KEY, 'One renamed', {}), { ok: true, pid: '1' });
    assert.equal(s.acct(KEY).name, 'One renamed');
    await loggedIn(s, KEY2, 'Two', {}, 2);
    const r = await s.invoke('tk:profile-bind', a, KEY2, 'Two', {});
    assert.equal(r.reload, true);
    assert.equal(r.pid, s.acct(KEY2).active);
    assert.ok(r.settings && r.game, 'its client and game settings (taken over if the page can\'t start again)');
    for (const bad of ['', 'not hex!', 'a'.repeat(33), 5, null]) assert.equal(await s.invoke('tk:profile-bind', a, bad, 'x', {}), null, String(bad));
  } finally { s.cleanup(); }
});

test('the login form: a known name brings its profile before the login, an unknown one the defaults (no second start)', async () => {
  const s = main();
  try {
    await loggedIn(s, KEY, 'MainOne', {}, 1);
    const two = await loggedIn(s, KEY2, 'Two', {}, 2);
    s.send('tk:settings-set', two, { tabAway: false });
    const pg = await loggedIn(s, KEY, 'MainOne', {}, 3);
    // a known account (any case, spaces around): its profile, the window is its from now on
    const r = s.send('tk:profile-pre', pg, '  TWO ');
    assert.equal(r.key, KEY2);
    assert.equal(r.settings.tabAway, false);
    assert.ok(r.game, 'its game settings, written before the game logs in');
    assert.equal(s.send('tk:profile-pre', pg, 'two'), null, 'the window\'s own account: nothing');
    assert.deepEqual(await s.invoke('tk:profile-bind', pg, KEY2, 'Two', {}), { ok: true, pid: '1' }, 'the bind finds it right');
    // a name not known here: the defaults (learnt kept), the groups cleared; meanwhile nothing is saved to the window's account
    s.send('tk:settings-set', pg, { playTiles: { pro: 'P' } });
    const f = s.send('tk:profile-pre', pg, 'Newbie');
    assert.equal(f.fresh, true);
    assert.deepEqual([...f.clear].sort(), [...ALL_GROUPS].sort());
    assert.equal(f.settings.tabAway, s.D.tabAway);
    assert.deepEqual(f.settings.playTiles, { pro: 'P' });
    s.send('tk:settings-set', pg, { tabAway: true, darkBg: false });
    assert.equal(s.prof(KEY2).client.darkBg, s.D.darkBg, 'not into the account the window had');
    assert.deepEqual(await s.invoke('tk:profile-bind', pg, KEY3, 'Newbie', {}), { ok: true, pid: '1' }, 'its fresh profile, no second start');
    assert.equal(s.prof(KEY3).client.tabAway, s.D.tabAway);
    // (only in the account switcher, no profile here yet: like a new account)
    await s.invoke('tk:acc-save', s.page(4), { key: 'dd0001', name: 'Switchy', hash: 'pass-s' });
    assert.equal(s.send('tk:profile-pre', s.page(5), 'switchy').fresh, true);
    for (const bad of ['', '   ', 7, null]) assert.equal(s.send('tk:profile-pre', pg, bad), null, String(bad));
  } finally { s.cleanup(); }
});

test('the game\'s settings coming in: into the profile in use, "Saved" answered; another account\'s or an old profile\'s ignored', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One', {}, 1);
    const g = { 'settings.battle.aimDot': 'false', [`${s.pre(KEY)}keys.Pause.0`]: 'KeyP,false', [`${s.pre(KEY)}keys.mapping`]: 'saved' };
    s.send('tk:profile-game', pg, KEY, '1', g);
    assert.deepEqual(s.prof(KEY).game, { 'settings.battle.aimDot': 'false', '@keys.Pause.0': 'KeyP,false', '@keys.mapping': 'saved' });
    assert.deepEqual(s.got(pg, 'tk:prof-saved').at(-1), { pid: '1', name: 'Default', changed: true });
    s.send('tk:profile-game', pg, KEY, '1', g);
    assert.equal(s.got(pg, 'tk:prof-saved').at(-1).changed, false, 'the same again: nothing new');
    s.send('tk:profile-game', pg, KEY2, '1', { 'settings.battle.aimDot': 'x' });
    s.send('tk:profile-game', pg, KEY, '99', { 'settings.battle.aimDot': 'x' });
    assert.equal(s.prof(KEY).game['settings.battle.aimDot'], 'false', 'not the window\'s account / not the profile in use: ignored');
  } finally { s.cleanup(); }
});

test('client settings: into the profile in use only, the PC\'s keys out, other windows of the account told (not other accounts\')', async () => {
  const wins = [];
  const s = main({ wins });
  try {
    const a = await loggedIn(s, KEY, 'One', {}, 1);
    const a2 = await loggedIn(s, KEY, 'One', {}, 2);
    const b = await loggedIn(s, KEY2, 'Two', {}, 3);
    for (const pg of [a, a2, b]) wins.push({ isDestroyed: () => false, webContents: pg.sender });
    s.send('tk:settings-set', a, { darkBg: false, vsync: true, version: 99 });
    const p = s.prof(KEY);
    assert.equal(p.client.darkBg, false);
    assert.ok(!('vsync' in p.client) && !('version' in p.client), 'the PC\'s keys stay out of profiles');
    assert.equal(s.got(a, 'tk:prof-saved').at(-1).changed, true);
    assert.equal(s.got(a2, 'tk:settings').at(-1).darkBg, false, 'the other window of the account takes it over');
    assert.equal(s.got(b, 'tk:settings').length, 0, 'another account\'s window: nothing');
    assert.equal(s.prof(KEY2).client.darkBg, s.D.darkBg);
    s.send('tk:settings-set', a, { playTiles: { x: 1 }, menu: { x: 5 } });
    s.flush();
    assert.equal(s.got(a, 'tk:prof-saved').at(-1).changed, false, 'only what the client learnt / a dragged window: "Saved" stays calm');
    const n = s.got(a, 'tk:prof-saved').length;
    s.send('tk:settings-set', a, { darkBg: false });
    assert.equal(s.got(a, 'tk:prof-saved').length, n + 1, 'nothing changed: answered all the same');
    assert.equal(s.got(a, 'tk:prof-saved').at(-1).changed, false);
  } finally { s.cleanup(); }
});

test('select: the one you leave keeps the page\'s game settings, the new one comes with its own (own layer, owned groups)', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One', { 'settings.battle.aimDot': 'true' }, 1);
    const v = await s.invoke('tk:prof-new', pg, { 'settings.battle.aimDot': 'true' });
    s.send('tk:profile-game', pg, KEY, v.pid, { 'settings.battle.aimDot': 'false', [`${s.pre(KEY)}settings.control.mouse`]: '3' });
    await s.invoke('tk:prof-reset', pg, v.pid, ['gAudio'], { 'settings.battle.aimDot': 'false', [`${s.pre(KEY)}settings.control.mouse`]: '3' });
    assert.equal(await s.invoke('tk:prof-select', pg, 'nope', {}), null);
    assert.deepEqual(await s.invoke('tk:prof-select', pg, v.pid, {}), { same: true });
    const r = await s.invoke('tk:prof-select', pg, '1', { 'settings.battle.aimDot': 'false', [`${s.pre(KEY)}settings.control.mouse`]: '4' });
    assert.equal(r.pid, '1');
    assert.deepEqual(r.game, { 'settings.battle.aimDot': 'true' });
    assert.equal(s.prof(KEY, v.pid).game['@settings.control.mouse'], '4', 'what the page had went into the one it left');
    const back = await s.invoke('tk:prof-select', pg, v.pid, {});
    assert.equal(back.game[`${s.pre(KEY)}settings.control.mouse`], '4', 'its own layer under the account\'s number');
    assert.deepEqual(back.game['tk:clear'], ['settings:audio'], 'a reset group: the page drops its keys');
    assert.equal(s.acct(KEY).active, v.pid);
  } finally { s.cleanup(); }
});

test('new profile: a copy of the one in use (owned groups too), the next free "Profile n", 30 at most', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One', {}, 1);
    s.send('tk:settings-set', pg, { darkBg: false });
    await s.invoke('tk:prof-reset', pg, '1', ['gBattle'], {});
    const v = await s.invoke('tk:prof-new', pg, { 'settings.battle.x': 'y' });
    assert.deepEqual(v.list.map((x) => x.name), ['Default', 'Profile 2']);
    assert.equal(v.active, v.pid);
    const p = s.prof(KEY);
    assert.equal(p.client.darkBg, false);
    assert.deepEqual(p.game, { 'settings.battle.x': 'y' }, 'the page\'s game settings now');
    assert.deepEqual(p.own, ['gBattle']);
    await s.invoke('tk:prof-rename', pg, v.pid, 'Profile 3');
    assert.equal((await s.invoke('tk:prof-new', pg, {})).list.at(-1).name, 'Profile 3 (2)', '"Profile 3" taken');
    for (let i = 0; i < 27; i++) assert.ok(await s.invoke('tk:prof-new', pg, {}), `profile ${i + 4}`);
    assert.equal((await s.invoke('tk:prof-list', pg)).list.length, 30);
    assert.equal(await s.invoke('tk:prof-new', pg, {}), null, 'no 31st');
    assert.equal((await s.invoke('tk:prof-import', pg, {}, s.fns.exportCode(s.prof(KEY)))).error, 'Too many profiles (30)');
  } finally { s.cleanup(); }
});

test('rename: spaces squeezed, 40 characters, its own name in another case is fine, empty does nothing', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One', {}, 1);
    await s.invoke('tk:prof-new', pg, {});
    assert.deepEqual((await s.invoke('tk:prof-rename', pg, '1', 'DEFAULT')).list.map((x) => x.name), ['DEFAULT', 'Profile 2']);
    assert.equal((await s.invoke('tk:prof-rename', pg, '2', '   ')).list[1].name, 'Profile 2');
    assert.equal((await s.invoke('tk:prof-rename', pg, '2', 'x'.repeat(60))).list[1].name, 'x'.repeat(40));
    assert.equal((await s.invoke('tk:prof-rename', pg, '2', ' default ')).error, 'A profile has that name already');
    assert.equal((await s.invoke('tk:prof-rename', pg, 'nope', 'Other')).list.length, 2, 'an unknown one: the list as it is');
  } finally { s.cleanup(); }
});

test('delete and star: the main one deleted = the first is main; the one in use deleted = back to the main one; never the last', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One', {}, 1);
    await s.invoke('tk:prof-new', pg, {});
    await s.invoke('tk:prof-new', pg, {});
    assert.equal((await s.invoke('tk:prof-main', pg, '2')).main, '2');
    assert.equal((await s.invoke('tk:prof-main', pg, 'nope')).main, '2', 'an unknown one: the star stays');
    let v = await s.invoke('tk:prof-delete', pg, '2');
    assert.equal(v.main, '1', 'the main one gone: the first is main');
    assert.equal(v.reload, undefined, 'not the one in use: no new start');
    v = await s.invoke('tk:prof-delete', pg, '3');
    assert.equal(v.reload, true);
    assert.equal(v.active, '1');
    assert.equal(v.pid, '1');
    assert.equal(await s.invoke('tk:prof-delete', pg, '1'), null, 'the last one stays');
    assert.equal(await s.invoke('tk:prof-delete', pg, 'nope'), null);
  } finally { s.cleanup(); }
});

test('the share panel\'s parts: HUD layouts and battle presets counted, the game\'s groups by keys; export of the picked ones only', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One', {}, 1);
    s.send('tk:settings-set', pg, { presets: { normal: { hidden: {}, layout: {} }, centered: { hidden: { chat: true } }, p1: { name: 'Mine' } }, battlePresets: [{ label: 'a' }, { label: 'b' }] });
    s.send('tk:profile-game', pg, KEY, '1', { 'settings.battle.a': '1', 'settings.battle.b': '2', [`${s.pre(KEY)}keys.Pause.0`]: 'KeyP,false' });
    const n = Object.fromEntries((await s.invoke('tk:prof-parts', pg, '1')).map((x) => [x.id, x.n]));
    assert.deepEqual(n, { hud: 2, features: null, keys: null, battlePresets: 2, gBattle: 2, gControl: 1, gAudio: 0 }, 'an unchanged Normal doesn\'t count');
    assert.equal(await s.invoke('tk:prof-parts', pg, 'nope'), null);
    assert.equal(await s.invoke('tk:prof-export', pg, '1', ['nonsense']), null);
    assert.equal(await s.invoke('tk:prof-export', pg, 'nope', null), null);
    const c = await s.invoke('tk:prof-export', pg, '1', ['battlePresets', 'gControl']);
    const d = s.fns.importCode(c);
    assert.deepEqual(d.parts, ['battlePresets', 'gControl']);
    assert.deepEqual(d.client, { battlePresets: [{ label: 'a' }, { label: 'b' }] });
    assert.deepEqual(d.game, { '@keys.Pause.0': 'KeyP,false' });
  } finally { s.cleanup(); }
});

test('paste: from the box or the clipboard; into another profile = its name kept, the parts named; into the one in use = a new start', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One', {}, 1);
    await s.invoke('tk:prof-new', pg, {});
    const c = code({ v: 1, name: 'Theirs', parts: ['hud', 'gBattle'], client: { custom: true }, game: { 'settings.battle.aimDot': 'false' } });
    const r = await s.invoke('tk:prof-paste', pg, '1', null, c);
    assert.equal(r.pasted, 'Default');
    assert.equal(r.parts, 'HUD layouts, game battle');
    assert.equal(r.reload, undefined);
    assert.equal(s.prof(KEY, '1').client.custom, true);
    assert.deepEqual(s.prof(KEY, '1').own, ['gBattle']);
    // (no code in the box: the clipboard's)
    await s.invoke('tk:prof-export', pg, '1', ['hud']);
    const r2 = await s.invoke('tk:prof-paste', pg, '2', { 'settings.battle.aimDot': 'page' }, undefined);
    assert.equal(r2.reload, true, 'the one in use: the page starts again with it');
    assert.equal(r2.pid, '2');
    assert.equal(s.prof(KEY, '2').client.custom, true);
    assert.equal(s.prof(KEY, '2').game['settings.battle.aimDot'], 'page', 'the page\'s game settings went in first (not carried: kept)');
    assert.equal((await s.invoke('tk:prof-paste', pg, '1', null, 'TKPROF1.brokenbroken')).error, 'That profile code is broken');
    assert.equal((await s.invoke('tk:prof-paste', pg, 'nope', null, c)).error, 'Not ready yet');
  } finally { s.cleanup(); }
});

test('reset: the picked parts back to the defaults (the game\'s keys of them go, graphics stay); all of them = named after its place', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One', {}, 1);
    await s.invoke('tk:prof-new', pg, {});
    await s.invoke('tk:prof-select', pg, '1', {});
    s.send('tk:settings-set', pg, { custom: true, darkBg: false, battlePresets: [{ label: 'x' }] });
    s.send('tk:profile-game', pg, KEY, '1', { 'settings.battle.aimDot': 'false', 'settings.graphics.q': 'low', 'settings:audio.v': '1' });
    await s.invoke('tk:prof-rename', pg, '1', 'Mine');
    await s.invoke('tk:prof-select', pg, '2', { 'settings.battle.aimDot': 'false', 'settings.graphics.q': 'low', 'settings:audio.v': '1' });
    const r = await s.invoke('tk:prof-reset', pg, '1', ['gBattle', 'battlePresets', 'nonsense'], null);
    assert.equal(r.reset, 'Battle presets, game battle');
    const p = s.prof(KEY, '1');
    assert.equal(p.name, 'Mine', 'a partial reset keeps the name');
    assert.deepEqual(p.client.battlePresets, []);
    assert.equal(p.client.custom, true, 'HUD not picked: kept');
    assert.equal(p.client.darkBg, false, 'switches not picked: kept');
    assert.deepEqual(p.game, { 'settings.graphics.q': 'low', 'settings:audio.v': '1' });
    assert.deepEqual(p.own, ['gBattle']);
    await s.invoke('tk:prof-rename', pg, '2', 'Profile 1');
    const all = await s.invoke('tk:prof-reset', pg, '1', s.fns.PART_IDS, null);
    assert.equal(all.list[0].name, 'Profile 1 (2)', '"Profile 1" (its place) taken: the next free one');
    assert.equal(s.prof(KEY, '1').client.custom, s.D.custom);
    assert.equal(s.prof(KEY, '1').client.darkBg, s.D.darkBg);
    assert.equal(s.prof(KEY, '1').game['settings.graphics.q'], 'low', 'graphics never');
    assert.equal((await s.invoke('tk:prof-reset', pg, '1', ['nonsense'], null)).error, 'Nothing picked');
    const inUse = await s.invoke('tk:prof-reset', pg, '2', ['gAudio'], {});
    assert.equal(inUse.reload, true, 'the one in use: a new start');
    assert.deepEqual(inUse.game['tk:clear'], ['settings:audio']);
  } finally { s.cleanup(); }
});

test('import a code: a new profile in use, the code\'s parts over a copy of yours, its groups cleared; junk refused', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One', {}, 1);
    s.send('tk:settings-set', pg, { darkBg: false, custom: false, friendsKey: { code: 'KeyG' } });
    const c = code({ v: 1, name: 'Default', parts: ['hud', 'gBattle'], client: { custom: true, friendsKey: { code: 'KeyX' } }, game: { 'settings.battle.aimDot': 'false' } });
    const r = await s.invoke('tk:prof-import', pg, { 'settings.battle.mine': '1', 'settings.graphics.q': 'mine' }, c);
    assert.equal(r.reload, true);
    assert.deepEqual(r.list.map((x) => x.name), ['Default', 'Default (2)'], 'a free name');
    assert.equal(r.active, r.pid);
    const p = s.prof(KEY);
    assert.equal(p.client.custom, true, 'HUD carried');
    assert.equal(p.client.darkBg, false, 'switches not carried: yours');
    assert.deepEqual(p.client.friendsKey, { code: 'KeyG' }, 'keys not carried: yours (the code\'s key ignored)');
    assert.deepEqual(p.game, { 'settings.graphics.q': 'mine', 'settings.battle.aimDot': 'false' }, 'battle replaced whole, graphics yours');
    assert.deepEqual(r.game['tk:clear'], ['settings.battle']);
    for (const bad of ['', 'hello', 'TKPROF1.!!!!!!!!!!', code({ v: 1, client: {}, parts: [] })]) assert.equal(typeof (await s.invoke('tk:prof-import', pg, {}, bad)).error, 'string', bad);
    assert.equal((await s.invoke('tk:prof-list', pg)).list.length, 2, 'nothing added by those');
  } finally { s.cleanup(); }
});

test('import from the main account: refused without one / on itself / without its settings; as new, or into the one in use (named after it)', async () => {
  const s = main();
  try {
    const a = await loggedIn(s, KEY, 'MainOne', {}, 1);
    const b = await loggedIn(s, KEY2, 'Two', {}, 2);
    assert.equal((await s.invoke('tk:prof-from-main', b, {}, 'new')).error, 'No main account (star one in the account switcher)');
    // (the first account saved in the switcher is the main one; a main account that never ran here has no settings)
    await s.invoke('tk:acc-save', s.page(9), { key: 'ee0001', name: 'Ghost', hash: 'pass-g' });
    assert.equal((await s.invoke('tk:prof-from-main', b, {}, 'new')).error, 'The main account has no settings here yet');
    assert.equal((await s.invoke('tk:prof-list', b)).fromMain, null, 'no button then');
    // (a fresh data folder for the rest: MainOne the main account)
    s.cleanup();
    const t = main();
    try {
      const m = await loggedIn(t, KEY, 'MainOne', {}, 1);
      t.send('tk:settings-set', m, { custom: true, darkBg: false });
      t.send('tk:profile-game', m, KEY, '1', { 'settings.battle.aimDot': 'false', 'settings.graphics.q': 'theirs' });
      await t.invoke('tk:acc-save', m, { key: KEY, name: 'MainOne', hash: 'pass-m' });
      const two = await loggedIn(t, KEY2, 'Two', {}, 2);
      assert.equal((await t.invoke('tk:prof-from-main', m, {}, 'new')).error, 'This is the main account');
      assert.equal((await t.invoke('tk:prof-list', m)).fromMain, null);
      const r = await t.invoke('tk:prof-from-main', two, { 'settings.graphics.q': 'mine' }, 'new');
      assert.deepEqual(r.list.map((x) => x.name), ['Default', 'Imported from MainOne']);
      assert.equal(t.prof(KEY2).client.custom, true);
      assert.equal(t.prof(KEY2).game['settings.graphics.q'], 'mine', 'your graphics');
      assert.equal(t.prof(KEY2).game['settings.battle.aimDot'], 'false');
      assert.equal((await t.invoke('tk:prof-list', two)).fromMainHave, 'Imported from MainOne', 'greyed: "Nothing new to import"');
      // into the one in use (Default): named after it, the next free name
      await t.invoke('tk:prof-select', two, '1', {});
      const rep = await t.invoke('tk:prof-from-main', two, {}, 'current');
      assert.equal(rep.reload, true);
      assert.deepEqual(rep.list.map((x) => x.name), ['Imported from MainOne (2)', 'Imported from MainOne']);
      assert.equal(rep.list.length, 2, 'no new one');
    } finally { t.cleanup(); }
  } finally { s.cleanup(); }
});

test('legacy Tab switches migrate per profile and showing both augments survives a save and reload', () => {
  const list = [
    { id: '1', client: { tabAlterations: false } },
    { id: '2', client: { tabAlterations: false, tabHide: {} } },
    { id: '3', client: { tabAlterations: false, tabHide: { device: true, totals: true } } },
    { id: '4', client: { tabAlterations: true } },
  ];
  const s = main({ files: { 'profiles.json': { last: KEY, accounts: { [KEY]: { active: '1', list } } } } });
  let saved;
  try {
    const pg = s.page(1);
    const start = s.send('tk:settings-get', pg, { hash: null, game: {} });
    assert.deepEqual(start.settings.tabHide, { device: true, defence: true });
    assert.ok(!('tabAlterations' in start.settings));
    s.send('tk:settings-set', pg, { tabHide: {} }, { key: KEY, pid: '1' });
    saved = s.saved();
    const clients = saved.accounts[KEY].list.map(p => p.client);
    assert.deepEqual(clients.map(c => c.tabHide), [{}, {}, { device: true, totals: true }, {}]);
    assert.ok(clients.every(c => !('tabAlterations' in c)));
  } finally { s.cleanup(); }
  const next = main({ files: { 'profiles.json': saved } });
  try {
    const start = next.send('tk:settings-get', next.page(1), { hash: null, game: {} });
    assert.equal(start.pid, '1');
    assert.deepEqual(start.settings.tabHide, {});
    assert.ok(!('tabAlterations' in start.settings));
  } finally { next.cleanup(); }
});

test('legacy Tab settings from the device and profile codes respect newer column choices', () => {
  const s = main({ files: { 'hud-settings.json': { tabAlterations: false } } });
  try {
    const pg = s.page(1);
    const start = s.send('tk:settings-get', pg, { hash: null, game: {} });
    assert.deepEqual(start.settings.tabHide, { device: true, defence: true });
    s.send('tk:settings-set', pg, { tabHide: { defence: true } });
    s.flush();
    const stored = s.read('hud-settings.json');
    assert.deepEqual(stored.tabHide, { defence: true });
    assert.ok(!('tabAlterations' in stored));
    const fromCode = client => s.fns.importCode(code({ v: 1, parts: ['features'], client })).client;
    assert.deepEqual(fromCode({ tabAlterations: false }), { tabHide: { device: true, defence: true } });
    assert.deepEqual(fromCode({ tabAlterations: false, tabHide: {} }), { tabHide: {} });
    assert.deepEqual(fromCode({ tabAlterations: 'false' }), {});
  } finally { s.cleanup(); }
});

test('profiles.json from older versions or broken: read as far as it goes, defaults for new settings, never a crash', async () => {
  const files = {
    'profiles.json': {
      v: 2, last: KEY,
      accounts: {
        // (0.1.181: one profile per account, no list)
        [KEY]: { name: 'Old', client: { tabAway: false }, game: { 'settings.battle.a': '1', evil: 'x' } },
        [KEY2]: { name: 'N'.repeat(100), active: 'gone', main: 'gone', list: [null, { name: 'no id' }, { id: '5', name: 'L'.repeat(60), client: { darkBg: false, vsync: true }, own: ['gBattle', 'nonsense'] }, { id: '6' }] },
        [KEY3]: { name: 'Empty', list: [] },
        nothing: null,
      },
    },
  };
  const s = main({ files });
  try {
    const pg = s.page(1);
    const r = s.send('tk:settings-get', pg, { hash: null, game: {} });
    assert.equal(r.key, KEY, 'the last account');
    assert.equal(r.settings.tabAway, false);
    assert.equal(r.settings.darkBg, s.D.darkBg, 'a setting the old profile lacked: its default');
    assert.deepEqual((await s.invoke('tk:prof-list', pg)).list.map((x) => x.name), ['Profile 1']);
    s.fns.writeProfiles(); // (as read, cleaned)
    const a2 = s.acct(KEY2);
    assert.deepEqual(a2.list.map((x) => x.id), ['5', '6'], 'entries without an id dropped');
    assert.equal(a2.list[0].name, 'L'.repeat(40));
    assert.equal(a2.list[1].name, 'Profile');
    assert.equal(a2.active, '5');
    assert.equal(a2.main, '5');
    assert.equal(a2.name.length, 64);
    assert.deepEqual(a2.list[0].own, ['gBattle']);
    assert.ok(!('vsync' in a2.list[0].client));
    assert.deepEqual(s.acct(KEY).list[0].game, { 'settings.battle.a': '1' });
    assert.equal(s.saved().accounts[KEY3], undefined, 'an account without profiles: none');
  } finally { s.cleanup(); }
  for (const broken of ['{ not json', '', 'null', '[]', '{"accounts": 5}']) {
    const b = main({ files: { 'profiles.json': broken } });
    try {
      const pg = b.page(1);
      assert.equal(b.send('tk:settings-get', pg, { hash: null, game: {} }).key, null, broken);
      assert.deepEqual(await b.invoke('tk:profile-bind', pg, KEY, 'Me', {}), { ok: true, pid: '1' }, `${broken}: starts over`);
    } finally { b.cleanup(); }
  }
});

test('saved whole and atomically: profiles.json written after a moment, no half file left', async () => {
  const s = main();
  try {
    const pg = await loggedIn(s, KEY, 'One', {}, 1);
    await s.invoke('tk:prof-new', pg, {});
    s.flush();
    const ud = s.paths.userData;
    assert.ok(fs.existsSync(path.join(ud, 'profiles.json')));
    assert.ok(!fs.existsSync(path.join(ud, 'profiles.json.tmp')));
    assert.equal(s.read('profiles.json').accounts[KEY].list.length, 2);
  } finally { s.cleanup(); }
});

test('every profile call answers only the game\'s own page', async () => {
  const s = main();
  try {
    await loggedIn(s, KEY, 'One', {}, 1);
    const evil = s.page(9, 'https://tankionline.com.evil.example/');
    for (const ch of ['tk:prof-list', 'tk:prof-select', 'tk:prof-new', 'tk:prof-rename', 'tk:prof-delete', 'tk:prof-main', 'tk:prof-order', 'tk:prof-parts', 'tk:prof-export']) {
      assert.equal(await s.invoke(ch, evil, '1', {}), null, ch);
    }
    for (const ch of ['tk:prof-paste', 'tk:prof-reset', 'tk:prof-import', 'tk:prof-from-main']) {
      const r = await s.invoke(ch, evil, '1', ['gBattle'], 'x');
      assert.ok(r && r.error, ch);
    }
    assert.equal(s.send('tk:profile-pre', evil, 'One'), null);
    s.send('tk:profile-game', evil, KEY, '1', { 'settings.battle.a': 'evil' });
    s.send('tk:settings-set', evil, { darkBg: false });
    assert.equal(s.prof(KEY).game['settings.battle.a'], undefined);
    assert.equal(s.prof(KEY).client.darkBg, s.D.darkBg);
  } finally { s.cleanup(); }
});
