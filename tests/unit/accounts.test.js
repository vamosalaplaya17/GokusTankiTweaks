/*
 * Account switcher store and login vault (accounts.js) without the game: run in the sandbox (temp data folder, fake
 * Electron with a reversible "encryption" that stands in for Windows' DPAPI).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./sandbox.js');

/** accounts.js registered on the fake ipcMain; parts: webContents id -> storage name (main window 'default'). */
function accounts(opts = {}) {
  const s = load('src/accounts.js', opts);
  const opened = [];
  const parts = new Map();
  let nextWc = 100;
  s.exports.register(s.fake.electron.ipcMain, () => {}, (e) => !!(e && e.senderFrame && /^https:\/\/([\w-]+\.)*tankionline\.com\//.test(e.senderFrame.url)),
    (acc, focusId) => { opened.push(acc || { focus: focusId }); return acc ? s.page(nextWc++).sender : null; }, (wc) => parts.get(wc.id) || 'default');
  return { s, opened, parts };
}

test('switcher: saving, the main account, one pass per account, nothing in plain text on disk', async () => {
  const { s } = accounts();
  let s2 = null;
  try {
    const pg = s.page(1);
    assert.equal(await s.invoke('tk:acc-save', pg, { key: 'a1', name: 'Alpha', clan: 'CLN', rank: 20, hash: 'PASS-ALPHA-123', score: 5000 }), true);
    assert.equal(await s.invoke('tk:acc-save', pg, { key: 'b2', name: 'Bravo', hash: 'PASS-BRAVO-456', twofa: 'TWOFA-B' }), true);
    let list = await s.invoke('tk:acc-list', pg);
    assert.deepEqual(list.map((a) => [a.key, a.main, a.saved]), [['a1', true, true], ['b2', false, true]], 'the first account saved is the main one');
    assert.ok(list.every((a) => !('hash' in a) && !('twofa' in a)), 'the list never carries passes');
    assert.equal(list[1].elsewhere, false);
    // passes: back for the switch, never plain on disk
    assert.deepEqual(await s.invoke('tk:acc-get', pg, 'b2'), { hash: 'PASS-BRAVO-456', twofa: 'TWOFA-B', name: 'Bravo' });
    const disk = s.readText('accounts.json');
    for (const secret of ['PASS-ALPHA-123', 'PASS-BRAVO-456', 'TWOFA-B']) assert.ok(!disk.includes(secret), `${secret} not in accounts.json`);
    // a pass belongs to one account: the same pass saved for another clears the first one's
    await s.invoke('tk:acc-save', pg, { key: 'c3', name: 'Charlie', hash: 'PASS-BRAVO-456' });
    assert.equal(await s.invoke('tk:acc-get', pg, 'b2'), null);
    // known by key or name (any case), counted
    assert.equal(s.send('tk:acc-known', pg, { name: 'alpha' }), true);
    assert.equal(s.send('tk:acc-known', pg, { key: 'b2' }), false, 'no pass any more');
    assert.equal(s.send('tk:acc-count', pg), 2);
    // star: move it, take it off
    await s.invoke('tk:acc-main', pg, 'c3');
    list = await s.invoke('tk:acc-list', pg);
    assert.deepEqual(list.filter((a) => a.main).map((a) => a.key), ['c3']);
    await s.invoke('tk:acc-main', pg, 'c3');
    assert.equal((await s.invoke('tk:acc-list', pg)).some((a) => a.main), false);
    // own order (dragged): places by the keys sent; unknown keys and non-strings ignored; a later save keeps the place
    assert.equal(await s.invoke('tk:acc-order', pg, ['c3', 'nope', 7, 'b2', 'a1']), true);
    await s.invoke('tk:acc-save', pg, { key: 'b2', name: 'Bravo', hash: 'PASS-BRAVO-789', score: 10 });
    list = await s.invoke('tk:acc-list', pg);
    assert.deepEqual(Object.fromEntries(list.map((a) => [a.key, a.order])), { a1: 3, b2: 2, c3: 0 });
    assert.equal(await s.invoke('tk:acc-order', pg, 'a1'), false, 'not a list');
    // back to the XP order: every place forgotten, then set again for the rest of the test
    assert.equal(await s.invoke('tk:acc-order', pg, null), true);
    assert.ok((await s.invoke('tk:acc-list', pg)).every((a) => a.order === null));
    await s.invoke('tk:acc-order', pg, ['c3', 'b2', 'a1']);
    await s.invoke('tk:acc-order', pg, ['c3', 'nope', 7, 'b2', 'a1']);
    // remove; a fresh start reads the rest back with passes, score and order
    await s.invoke('tk:acc-remove', pg, 'c3');
    s2 = accounts({ dir: s.dir }).s;
    list = await s2.invoke('tk:acc-list', s2.page(1));
    assert.deepEqual(list.map((a) => a.key), ['a1', 'b2']);
    assert.equal(list[0].score, 5000);
    assert.deepEqual(list.map((a) => a.order), [3, 2]);
    assert.deepEqual(await s2.invoke('tk:acc-get', s2.page(1), 'a1'), { hash: 'PASS-ALPHA-123', twofa: null, name: 'Alpha' });
    // bad input refused
    assert.equal(await s.invoke('tk:acc-save', pg, { key: 'x', name: 'X' }), false);
    assert.equal(await s.invoke('tk:acc-save', pg, { key: 1, name: 'X', hash: 'h' }), false);
  } finally { s.cleanup(); if (s2) s2.cleanup(); }
});

test('switcher: an account open in another window is marked and focused, not opened twice', async () => {
  const { s, opened } = accounts();
  try {
    const main = s.page(1);
    await s.invoke('tk:acc-save', main, { key: 'a1', name: 'Alpha', hash: 'h1' });
    await s.invoke('tk:acc-save', s.page(2), { key: 'b2', name: 'Bravo', hash: 'h2' }); // (window 2 runs Bravo)
    let list = await s.invoke('tk:acc-list', main);
    assert.equal(list.find((a) => a.key === 'b2').elsewhere, true);
    assert.equal(await s.invoke('tk:acc-open', main, 'b2', {}), 'focused');
    assert.equal(await s.invoke('tk:acc-open', main, 'a1', {}), 'that is this window');
    assert.equal(await s.invoke('tk:acc-open', main, 'zz', {}), 'not saved');
    await s.invoke('tk:acc-save', main, { key: 'c3', name: 'Charlie', hash: 'h3' }); // (main window switched to Charlie)
    assert.equal(await s.invoke('tk:acc-open', main, 'a1', { 'settings.x': '1' }), 'opened');
    assert.equal(opened.at(-1).name, 'Alpha');
    assert.equal(opened.at(-1).hash, 'h1');
    list = await s.invoke('tk:acc-list', main);
    assert.equal(list.find((a) => a.key === 'a1').elsewhere, true, 'counted as open right away');
  } finally { s.cleanup(); }
});

test('switcher: without Windows encryption nothing is saved', async () => {
  const { s } = accounts({ encryption: false });
  try {
    assert.equal(await s.invoke('tk:acc-save', s.page(1), { key: 'a1', name: 'Alpha', hash: 'h1' }), false);
    assert.equal(s.readText('accounts.json'), '');
    assert.deepEqual(s.send('tk:vault-get', s.page(1)), { on: false });
  } finally { s.cleanup(); }
});

test('login vault: per storage, only login keys, encrypted on disk, read back after a restart', () => {
  const { s, parts } = accounts();
  let s2 = null;
  try {
    const main = s.page(1), win = s.page(2);
    parts.set(2, 'tkacc-b2');
    assert.deepEqual(s.send('tk:vault-get', main), { on: true, keys: {} });
    assert.equal(s.send('tk:vault-set', main, { entrance_hash_key: 'MAIN-PASS-XYZ', two_fa_hash_key: 'MAIN-2FA', 'settings.battle.x': 'not a login', single_entrance_hash_key: 42 }), true);
    assert.equal(s.send('tk:vault-set', win, { entrance_hash_key: 'WIN-PASS-QQQ' }), true);
    assert.deepEqual(s.send('tk:vault-get', main).keys, { entrance_hash_key: 'MAIN-PASS-XYZ', two_fa_hash_key: 'MAIN-2FA' }, 'only the login keys, strings');
    assert.deepEqual(s.send('tk:vault-get', win).keys, { entrance_hash_key: 'WIN-PASS-QQQ' }, 'each storage its own');
    const disk = s.readText('logins.json');
    assert.ok(disk.length > 0);
    for (const secret of ['MAIN-PASS-XYZ', 'MAIN-2FA', 'WIN-PASS-QQQ']) assert.ok(!disk.includes(secret), `${secret} not in logins.json`);
    // a copied data folder elsewhere: the "encryption" of another Windows user can't read it
    const raw = JSON.parse(disk);
    assert.deepEqual(Object.keys(raw.parts).sort(), ['default', 'tkacc-b2']);
    // restart: back
    s2 = accounts({ dir: s.dir }).s;
    assert.deepEqual(s2.send('tk:vault-get', s2.page(1)).keys, { entrance_hash_key: 'MAIN-PASS-XYZ', two_fa_hash_key: 'MAIN-2FA' });
    // logged out (keys gone): removed from the file
    s.send('tk:vault-set', main, {});
    assert.deepEqual(Object.keys(JSON.parse(s.readText('logins.json')).parts), ['tkacc-b2']);
    // other sites: nothing
    assert.deepEqual(s.send('tk:vault-get', s.page(3, 'https://example.com/')), { on: false });
    assert.equal(s.send('tk:vault-set', s.page(3, 'https://example.com/'), { entrance_hash_key: 'x' }), false);
  } finally { s.cleanup(); if (s2) s2.cleanup(); }
});
