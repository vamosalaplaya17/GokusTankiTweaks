const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./sandbox.js');
const { preloadFns } = require('./preload-fns.js');

test('a queued invitation keeps its own link through long waits and replies from the same player', () => {
  const first = { from: 1, battle: 100, at: 1 }, second = { from: 1, battle: 200, at: 20001 };
  const a = {}, b = {}, reply = {}, inv = { id: 1, note: a };
  const window = { __tkInvite: inv, __tkInviteBattle: second, __tkInviteNotes: new WeakMap([[a, first], [b, second]]) };
  const { invNow, invNowId } = preloadFns(['invNow', 'invNowId', 'longHex'], {
    window, hud: {}, invStore: () => null, Date: { now: () => 20002 },
  });
  assert.equal(invNow(true).ib, first);
  assert.equal(invNowId(), a);
  inv.note = reply;
  assert.equal(invNow(true).ib, null);
  assert.equal(invNowId(), reply);
  inv.note = b;
  assert.equal(invNow().ib, second);
});

test('reply suppression is isolated by account and expires separately for each answer', () => {
  let now = 0;
  const { invReplyDuplicate: duplicate } = preloadFns(['invReplies', 'invReplyDuplicate', 'longHex'], {
    Date: { now: () => now },
  });
  assert.equal(duplicate(7, 'ACCEPTED', 'a'), false);
  assert.equal(duplicate(7, 'ACCEPTED', 'b'), false);
  now += 10000;
  assert.equal(duplicate(7, 'REJECTED', 'a'), false);
  now += 20000;
  assert.equal(duplicate(7, 'ACCEPTED', 'a'), false);
  assert.equal(duplicate(7, 'REJECTED', 'a'), true);
  duplicate(7, null, 'b');
  assert.equal(duplicate(7, 'ACCEPTED', 'a'), true);
});

test('open History updates elapsed minutes and hours in place across midnight, even for finished battles', () => {
  const at = Date.UTC(2026, 11, 16, 23, 59, 30);
  let now = at;
  const item = { row: { at, finished: true }, age: {}, status: {}, button: {} };
  const { invHistoryUpdate } = preloadFns(['invHistoryUpdate', 'invAvailability', 'invAge'], {
    invHistory: { view: { isConnected: true }, account: 'aa', rows: [item] },
    invAccount: () => 'aa', lobbyStore: () => null, window: {}, invBattles: () => null,
    invHistoryPreview() {}, Date: { now: () => now },
  });
  for (const [seconds, label] of [
    [-1, 'Just now'], [0, 'Just now'], [59, 'Just now'], [60, '1 minute ago'],
    [120, '2 minutes ago'], [3599, '59 minutes ago'], [3600, '1 hour ago'],
    [7199, '1 hour ago'], [7200, '2 hours ago'], [90000, '25 hours ago'],
  ]) {
    now = at + seconds * 1000;
    invHistoryUpdate();
    assert.equal(item.age.data, label);
    assert.equal(item.button.disabled, true);
  }
});

test('History uses the first map preview sent to Replays and keeps its fallback on a failed image', () => {
  const sent = [], images = [];
  const catalog = [{ name: 'Island', url: 'day.webp' }, { name: 'Island', url: 'night.webp' }];
  const { replayMaps, invHistoryPreview } = preloadFns(['lobbyMaps', 'replayMaps', 'invHistoryPreview'], {
    window: { __tkCreateApi: () => ({ pics: () => catalog }), __tkNav: { battleMap: (_, id) => id === '123' && 'Island' } },
    lobbyStore: () => ({}), performance: { now: () => 1 },
    ipcRenderer: { send: (channel, rows) => sent.push([channel, rows]) },
    document: { createElement: () => ({ remove() { images.splice(images.indexOf(this), 1); } }) },
  });
  const item = { map: 'Island', preview: { append: img => images.push(img) } };
  invHistoryPreview(item);
  assert.equal(images.length, 0);
  replayMaps();
  replayMaps();
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'tk:replay-maps');
  assert.equal(sent[0][1].length, 1);
  invHistoryPreview(item);
  invHistoryPreview(item);
  assert.equal(images.length, 1);
  assert.equal(images[0].src, 'day.webp');
  assert.equal(images[0].src, sent[0][1][0].url);
  images[0].onerror();
  invHistoryPreview(item);
  assert.equal(images.length, 0);
  item.retryAt = 0;
  invHistoryPreview(item);
  assert.equal(images[0].src, 'day.webp');
  invHistoryPreview({ map: 'Остров', preview: item.preview }, {}, { battle: '123' });
  assert.equal(images[1].src, 'day.webp');
});

test('invitation history follows the account across windows and reloads, never another account or a new session', async () => {
  const s = load('src/main.js', { stubs: { './replay-window': { is: wc => wc.id === 9 } } });
  try {
    const bind = async (id, account) => {
      const pg = s.page(id);
      await s.invoke('tk:profile-bind', pg, account, 'Player', {});
      return pg;
    };
    const a = await bind(1, 'aa'), b = await bind(2, 'bb');
    const history = (pg, key, row) => s.invoke('tk:invites', pg, key, row);
    const row = { name: 'Friend', map: 'Island (Sport)', mode: 'CTF', battle: 'abcd', priv: true };
    assert.equal(await history(a, 'aa', row), true);
    assert.equal(await history(a, 'aa', { ...row, battle: 'bad link' }), null);
    assert.equal(await history(a, 'aa', { ...row, name: 'Second' }), true);
    assert.equal(await history(b, 'aa'), null);
    assert.equal(await history(b, 'aa', row), null);
    assert.equal(await history(s.page(9), 'aa'), null);
    assert.equal((await history(b, 'bb')).length, 0);
    await bind(1, 'bb');
    assert.equal(await history(a, 'aa'), null);
    assert.equal((await history(a, 'bb')).length, 0);
    const other = await bind(3, 'aa');
    assert.deepEqual(Array.from(await history(other, 'aa'), x => x.name), ['Second', 'Friend']);
    assert.equal(await history(other, 'aa', { battle: row.battle, finished: true }), true);
    await bind(1, 'aa');
    assert.ok((await history(s.page(1), 'aa')).every(x => x.finished && x.at > 0));
    const restarted = load('src/main.js');
    try {
      const pg = restarted.page(1);
      await restarted.invoke('tk:profile-bind', pg, 'aa', 'Player', {});
      assert.equal((await restarted.invoke('tk:invites', pg, 'aa')).length, 0);
    } finally { restarted.cleanup(); }
  } finally { s.cleanup(); }
});

test('incoming invitations keep the full game ID through storage, public lookup and private links', async () => {
  const s = load('src/main.js');
  try {
    const pg = s.page(1), store = {}, logs = [], links = [];
    await s.invoke('tk:profile-bind', pg, 'aa', 'Player', {});
    const battle = { lo: -6, hi: -153 }, h = {};
    const list = [{ battle }];
    const { invRemember, invBattles, invHistoryGo } = preloadFns([
      'invAccount', 'invRemember', 'longHex', 'invBattleHex', 'MODE_SHORT', 'modeShort',
      'invBattles', 'invHistoryGo', 'invAvailability',
    ], {
      hud: {}, invHistory: h, lobbyStore: () => store, hookJoin() {}, invHistoryUpdate() {},
      window: { __tkNav: { me: () => ({ id: { lo: 170, hi: 0 } }), loaded: () => true, allBattles: () => list },
        __tkLink: (_, id) => links.push(id) },
      ipcRenderer: { invoke: (ch, ...args) => s.invoke(ch, pg, ...args), send: (_, msg) => logs.push(msg) },
    });
    await invRemember({ battle, map: 'Island (Sport)', mode: 'ctf', priv: true, at: 5000 }, 'Friend');
    const rows = await s.invoke('tk:invites', pg, 'aa');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].battle, 'ffffff67fffffffa');
    assert.equal(rows[0].mode, 'CTF');
    assert.equal(rows[0].at, 5000);
    assert.equal(invBattles(store).get(rows[0].battle), list[0]);
    list.length = 0;
    Object.assign(h, { account: 'aa', view: { isConnected: true } });
    invHistoryGo(rows[0]);
    assert.deepEqual(links, [rows[0].battle]);
    assert.deepEqual(logs, []);
  } finally { s.cleanup(); }
});

test('History inserts delayed names by receipt time and preserves existing buttons and real re-invites', async () => {
  const s = load('src/main.js');
  try {
    const pg = s.page(1);
    await s.invoke('tk:profile-bind', pg, 'aa', 'Player', {});
    const save = (at, name) => s.invoke('tk:invites', pg, 'aa', { at, name, battle: 'abc', map: 'Island', mode: 'CTF' });
    const list = { children: [], insertBefore(button, before) {
      this.children.splice(before ? this.children.indexOf(before) : this.children.length, 0, button);
    } };
    const h = { account: 'aa', view: { isConnected: true, querySelector: key => key === 'header b' ? {} : list }, rows: [] };
    const { invHistoryRead } = preloadFns(['invHistoryRead'], {
      invHistory: h, invAccount: () => 'aa', invHistoryUpdate() {},
      ipcRenderer: { invoke: (ch, key) => s.invoke(ch, pg, key) },
      invHistoryRow: row => ({ row: { ...row }, button: { name: row.name } }),
    });
    await save(1000, 'First');
    await save(3000, 'Third');
    await invHistoryRead();
    const [third, first] = list.children;
    await save(2000, 'Second');
    await save(4000, 'First');
    await invHistoryRead();
    assert.deepEqual(list.children.map(b => b.name), ['First', 'Third', 'Second', 'First']);
    assert.equal(list.children[1], third);
    assert.equal(list.children[3], first);
    await s.invoke('tk:invites', pg, 'aa', { battle: 'abc', finished: true });
    await invHistoryRead();
    assert.ok(h.rows.every(item => item.row.finished));
    assert.equal(list.children.length, 4);
  } finally { s.cleanup(); }
});

test('History saves while the lobby changes, and retries a late profile bind only on the receiving account', async () => {
  const writes = [], hud = {}, store = {}, timers = [];
  let me = null, bound = false;
  const { invRemember } = preloadFns(['invAccount', 'invRemember', 'longHex', 'invBattleHex', 'MODE_SHORT', 'modeShort'], {
    hud, invHistory: {}, lobbyStore: () => store, window: { __tkNav: { me: () => me } },
    ipcRenderer: { invoke: async (_, key) => { writes.push(key); return bound || null; } },
    setTimeout: fn => timers.push(fn),
  });
  const receive = () => invRemember({ battle: 100 }, 'Friend', { lo: 170, hi: 0 });
  const arriving = receive();
  await new Promise(setImmediate);
  me = { id: 170 };
  bound = true;
  timers.shift()();
  await arriving;
  assert.deepEqual(writes, ['aa', 'aa']);
  bound = false;
  const switching = receive();
  await new Promise(setImmediate);
  me = { id: 187 };
  timers.shift()();
  await switching;
  assert.deepEqual(writes, ['aa', 'aa', 'aa']);
  hud._accBusy = true;
  await receive();
  assert.equal(writes.length, 3);
});

test('empty sender at dispatch resolves after dismissal, independently of newer invitations', async () => {
  const writes = [], hud = {}, store = {};
  let account = 170, attempts = 0;
  const { invRemember } = preloadFns(['invAccount', 'invRemember', 'longHex', 'invBattleHex', 'MODE_SHORT', 'modeShort'], {
    hud, invHistory: {}, lobbyStore: () => store, window: { __tkNav: { me: () => ({ id: account }) } },
    ipcRenderer: { invoke: async (_, key, row) => { writes.push([key, row.battle, row.name]); return true; } },
    setTimeout: fn => setImmediate(fn),
  });
  const first = invRemember({ battle: 100 }, '', 170, () => ++attempts > 1 ? 'First' : '');
  await invRemember({ battle: 101 }, 'Second', 170);
  await first;
  await invRemember({ battle: 102 }, ' ', 170, () => '');
  const switching = invRemember({ battle: 103 }, '', 170, () => 'Wrong account');
  account = 187;
  await switching;
  assert.deepEqual(writes, [['aa', '65', 'Second'], ['aa', '64', 'First'], ['aa', '66', 'Unknown player']]);
});

test('opening History cannot replace a newer read with a stale empty result', async () => {
  const reads = [], view = { isConnected: true }, h = { account: 'aa', view };
  const { invHistoryRead } = preloadFns(['invHistoryRead'], {
    invHistory: h, invAccount: () => 'aa', ipcRenderer: { invoke: () => new Promise(resolve => reads.push(resolve)) },
  });
  const first = invHistoryRead(), second = invHistoryRead();
  reads[1]([]);
  await second;
  assert.match(view.innerHTML, /NO INVITATIONS/);
  view.innerHTML = 'latest';
  reads[0]([]);
  await first;
  assert.equal(view.innerHTML, 'latest');
});

test('invitation status distinguishes an unloaded list, an expired battle and an unlisted private battle', () => {
  const { invAvailability } = preloadFns(['invAvailability']);
  const list = new Map(), row = { battle: 'abc' };
  assert.deepEqual({ ...invAvailability(row, null) }, { text: 'Checking…', disabled: true });
  list.set(row.battle, {});
  assert.equal(invAvailability(row, list).disabled, false);
  list.delete(row.battle);
  assert.deepEqual({ ...invAvailability(row, list) }, { text: 'Finished', disabled: true });
  assert.equal(invAvailability({ ...row, priv: true }, list).disabled, false);
  assert.equal(invAvailability({ ...row, priv: true, finished: true }, null).disabled, true);
});

test('the original battle ID wins when the inviter moves and the list is checked again on click', () => {
  const invited = { battle: 0xabcdef }, other = { battle: 0xfed };
  let list = [other, invited], account = 'aa';
  const actions = [], store = {};
  const { invHistoryGo } = preloadFns(['invHistoryGo', 'invBattles', 'invAvailability', 'invBattleHex', 'longHex'], {
    invHistory: { view: { isConnected: true }, account }, invAccount: () => account,
    window: { __tkNav: { loaded: () => true, allBattles: () => list } },
    lobbyStore: () => store, goToBattle: (s, b) => actions.push(b), blRevealSelected: () => {},
    invHistoryUpdate: () => actions.push('update'),
  });
  const row = { battle: 'abcdef' };
  invHistoryGo(row);
  list = [other];
  invHistoryGo(row);
  account = 'bb';
  invHistoryGo({ battle: 'fed' });
  assert.deepEqual(actions, [invited, 'update']);
});
