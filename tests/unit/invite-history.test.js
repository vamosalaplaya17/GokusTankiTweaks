const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./sandbox.js');
const { preloadFns } = require('./preload-fns.js');

test('History uses the first map preview sent to Replays and keeps its fallback on a failed image', () => {
  const sent = [], images = [];
  const catalog = [{ name: 'Island', url: 'day.webp' }, { name: 'Island', url: 'night.webp' }];
  const { replayMaps, invHistoryPreview } = preloadFns(['lobbyMaps', 'replayMaps', 'invHistoryPreview'], {
    window: { __tkCreateApi: () => ({ pics: () => catalog }) }, lobbyStore: () => ({}), performance: { now: () => 1 },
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
  const { invHistoryGo } = preloadFns(['invHistoryGo', 'invBattles', 'invAvailability', 'longHex'], {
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
