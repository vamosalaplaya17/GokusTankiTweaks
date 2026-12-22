// Exercise the private battle runner's setup and emergency cleanup without
// launching Electron, touching the Windows clipboard or creating a battle.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const battle = require('../live/checks/battle');
const vm = require('node:vm');
const { sendOnce } = require('../live/checks/private-invite');

test('one private invitation requires the verified sender, sole selected account and exact solo round', () => {
  let sent = 0, selected = ['bb'];
  const expected = { sender: 'aa', recipient: 'bb', battle: 'face', name: 'TKTEST sample' };
  const snap = { battle: 'face', custom: expected.name, mm: false, done: false, players: [{ me: true }] };
  const panel = { querySelectorAll: selector => selector.endsWith('selectedIcon')
    ? selected.map(id => ({ closest: () => ({ id }) }))
    : [{ getClientRects: () => [{}], click: () => sent++ }] };
  const context = vm.createContext({ document: { querySelector: () => panel },
    window: { __tkTest: { snap: () => snap, me: () => ({ key: 'aa' }), hex: id => id } } });
  const send = vm.runInContext('(' + sendOnce + ')', context);
  for (const change of [{ sender: 'ff' }, { recipient: 'cc' }, { name: 'other' }, { battle: 'beef' }]) {
    assert.equal(send({ ...expected, ...change }), false);
  }
  snap.mm = true;
  assert.equal(send(expected), false);
  snap.mm = false;
  snap.players.push({ me: false });
  assert.equal(send(expected), false);
  snap.players.pop();
  for (selected of [[], ['bb', 'cc'], ['cc']]) assert.equal(send(expected), false);
  assert.equal(sent, 0);
  selected = ['bb'];
  assert.equal(send(expected), true);
  assert.equal(send(expected), false);
  assert.equal(sent, 1);
});

test('a looping login stops after eight document loads and removes the startup listeners', async () => {
  const { lobbyReady } = require('../live/client');
  const page = new EventEmitter();
  page.evaluate = async () => {
    for (let i = 0; i < 8; i++) page.emit('domcontentloaded');
    return 'not logged in yet';
  };
  page.screenshot = async () => { throw new Error('page already closed'); };
  await assert.rejects(lobbyReady(page, 2000), /repeated document reloads/);
  assert.deepEqual(page.eventNames(), []);
});

test('a reconnect on startup stops lobby checks before any input', async () => {
  const { lobbyReady } = require('../live/client');
  const page = new EventEmitter();
  const context = vm.createContext({ window: { __tkNav: {}, __tkHud: {}, __tkTest: {
    me: () => ({ name: 'test' }), inBattle: () => true,
  } }, document: { body: { innerText: '' } } });
  let checks = 0;
  page.evaluate = async fn => { checks++; return vm.runInContext('(' + fn + ')()', context); };
  page.screenshot = async () => { throw new Error('page already closed'); };
  await assert.rejects(lobbyReady(page, 2000), /stopped before sending input.*reconnected to a battle/);
  assert.equal(checks, 1);
  assert.deepEqual(page.eventNames(), []);
});

test('battle cleanup waits for reconnect, leaves only the test round once and confirms lobby', () => {
  const name = 'TKTEST sample', window = {};
  const step = vm.runInNewContext('(' + battle.exitPrivateRound + ')', { window });
  let leaves = 0, active = true, screen = 'Battle';
  assert.equal(step(name), false);
  const snap = { custom: 'different round', mm: false, players: [{ me: true }] };
  window.__tkTest = { me: () => ({ key: 'aa' }), inBattle: () => active, snap: () => snap,
    screen: () => screen, leave: () => { leaves++; } };
  window.__tkHud = { _store: {} };
  assert.equal(step(name), false);
  snap.custom = name;
  snap.mm = true;
  assert.equal(step(name), false);
  assert.equal(leaves, 0);
  snap.mm = false;
  assert.equal(step(name), false);
  assert.equal(step(name), false);
  assert.equal(leaves, 1);
  active = false;
  assert.equal(step(name), false);
  screen = 'Lobby.Battles.List';
  assert.equal(step(name), true);
});

test('a document reload during battle setup preserves the backup and restores the clipboard and Pictures', async () => {
  const page = new EventEmitter();
  const locator = { filter: () => locator, first: () => locator, getByPlaceholder: () => locator };
  page.locator = () => locator;
  let pictures = 'original folder', text = 'original text', tmp, mode, backup, calls = 0;
  const app = { evaluate: async (fn, arg) => fn({
    app: { getPath: () => pictures, setPath: (_, dir) => { pictures = dir; } },
    clipboard: { readText: () => text, writeText: value => { text = value; } },
  }, arg) };
  const saved = { replayMode: 'manual', preset: 'mine', presets: { mine: { tab: { tabHide: { device: true }, battleTimer: false } } } };
  page.evaluate = async (_, options) => {
    calls++;
    if (calls === 1) return { set: saved };
    if (calls === 2) return [];
    assert.equal(calls, 3, 'no actions on the replacement page');
    mode = options;
    tmp = pictures;
    text = 'test text';
    page.emit('domcontentloaded');
    throw new Error('test document gone');
  };
  const client = { page, app, replayRoot: 'isolated', keepFiles: on => { backup = on; } };
  await assert.rejects(battle(client), /test document gone/);
  assert.match(client.interrupted.message, /reloaded/);
  assert.equal(mode.replayMode, process.env.TK_CHECK ? 'never' : 'always');
  assert.deepEqual(mode.presets.mine.tab, { tabHide: {}, battleTimer: true, tabSides: true });
  assert.deepEqual(saved.presets.mine.tab, { tabHide: { device: true }, battleTimer: false });
  assert.ok(mode.replaySaveLeft && mode.replaySaveZero);
  assert.equal(backup, true);
  assert.equal(text, 'original text');
  assert.equal(pictures, 'original folder');
  assert.equal(fs.existsSync(tmp), false);
  assert.equal(page.listenerCount('domcontentloaded'), 0);
});
