const test = require('node:test');
const assert = require('node:assert/strict');
const { preloadFns } = require('./preload-fns');

function client() {
  const panel = { getBoundingClientRect: () => ({ width: 400, height: 300 }) };
  const x = { time: 100000, account: 1, visible: true, battle: false, ready: false, pause: false, store: {},
    revision: {}, scans: 0, requests: [], timers: new Set(), history: {}, updates: 0, settings: {}, reports: 0,
    rows: [], data: [{ user: 15, battle: 33, side: 'TEAM_A' }, { user: 16, battle: 33, side: 'TEAM_B' }],
    hud: { _bt: { start: 50000 }, _chatTabOk: true, warn(what, e) { throw e; } },
  };
  x.nav = {
    inBattle: () => x.battle, loaded: () => x.ready, me: () => ({ id: x.account }),
    request: () => x.requests.push(x.time), friendRevision: () => x.revision,
    friendBattles: () => { x.scans++; return x.data; },
  };
  const document = {
    querySelector: s => s === 'results' ? x.results : s.includes('panel') && x.visible ? panel : null,
    querySelectorAll: s => {
      if (s === 'box') return x.rows;
      if (s.includes('BattlePause')) return x.pause ? [panel] : [];
      return x.visible || s.includes('playButton') ? [panel] : [];
    },
  };
  Object.assign(x, preloadFns(['longHex', 'friendSession', 'friendReady', 'friendRequest', 'friendBattleSafe', 'friendSnapshot',
    'friendWait', 'friendPanelTick', 'askList', 'askListInvite', 'preloadList', 'awayAsk'], {
    Date: { now: () => x.time }, document, window: { __tkNav: x.nav }, hud: x.hud, settings: x.settings,
    friendSeen: new Set(), invHistory: x.history, tabAway: { askAt: 0 }, invHistoryUpdate() { x.updates++; },
    lobbyStore: () => x.store, freeAt: () => !x.covered, afkLeft: () => x.pause ? 20 : 0,
    FRIEND_LISTS: 'panel', FR_BOX: 'box', RESULTS_SEL: 'results', MS: '', PB: '',
    friendLines: (rows, data, stale) => { x.display = { data, stale }; },
    setTimeout(fn, ms) { const t = { fn, ms }; x.timers.add(t); return t; }, clearTimeout(t) { x.timers.delete(t); },
    ipcRenderer: { invoke() { x.reports++; return new Promise(resolve => { x.report = resolve; }); } },
  }));
  x.tick = () => {
    const [t] = x.timers;
    x.time += t.ms; x.timers.delete(t); t.fn();
  };
  return x;
}

test('Friends starts at panel mount before any rows, shares a request, and paints a silent response promptly', () => {
  const x = client();
  x.friendPanelTick(); x.preloadList(); x.friendPanelTick();
  assert.equal(x.requests.length, 1);
  assert.equal(x.timers.size, 1);
  x.rows.push({});
  x.history.view = {};
  x.ready = true;
  x.tick();
  assert.equal(x.time, 100050);
  assert.equal(x.updates, 1);
  assert.equal(x.display.data.get('f').battle, 33);
  assert.equal(x.timers.size, 0);
  for (let i = 0; i < 50; i++) x.friendPanelTick();
  assert.equal(x.scans, 1);
  const teams = x.hud._frList.snapshot.byBattle.get('21');
  assert.equal(teams.a, 1); assert.equal(teams.b, 1);
  x.revision = {}; x.data = []; x.friendPanelTick();
  assert.equal(x.display.data.size, 0);
  x.time += 1000; x.friendPanelTick();
  assert.equal(x.scans, 3);
});

test('warm lobby results are temporary, isolated by account and discarded when a fresh list is empty', () => {
  const x = client();
  x.visible = false; x.ready = true;
  x.preloadList(); x.preloadList();
  assert.equal(x.scans, 1);
  x.visible = true; x.battle = true; x.ready = false; x.rows.push({});
  x.friendPanelTick();
  assert.equal(x.display.stale, true);
  assert.equal(x.display.data.get('f').battle, 33);
  x.time += 180000; x.friendPanelTick();
  assert.equal(x.display.data, undefined);
  x.ready = true; x.friendPanelTick();
  x.account = 2; x.ready = false; x.friendPanelTick();
  assert.equal(x.display.data, undefined);
  x.ready = true; x.data = []; x.friendPanelTick();
  assert.equal(x.display.stale, false); assert.equal(x.display.data.size, 0);
});

test('pause, Invite Friends, History and Tab share in-flight work, closing cancels the waiter', () => {
  const x = client();
  x.battle = true; x.visible = false; x.pause = true;
  x.friendPanelTick();
  assert.equal(x.requests.length, 1);
  x.visible = true; x.pause = false;
  x.friendPanelTick(); x.awayAsk(x.nav, x.store);
  x.askListInvite(x.nav, x.store);
  assert.equal(x.requests.length, 1);
  x.visible = false; x.tick();
  assert.equal(x.timers.size, 0);
  x.time += 1500; x.friendPanelTick();
  assert.equal(x.requests.length, 1);
  x.visible = true; x.friendPanelTick();
  assert.equal(x.requests.length, 2);
});

test('an asynchronous Tab patch check wakes only a still-visible, safe invite screen', async () => {
  for (const reason of ['safe', 'failed', 'closed', 'ended', 'loading', 'covered']) {
    const x = client();
    x.battle = true; x.hud._chatTabOk = null;
    x.friendPanelTick(); x.friendPanelTick();
    assert.equal(x.reports, 1); assert.equal(x.requests.length, 0);
    if (reason === 'closed') x.visible = false;
    if (reason === 'ended') x.results = true;
    if (reason === 'loading') x.hud._bt.start = x.time;
    if (reason === 'covered') x.covered = true;
    x.report([{ id: 'chatTabBattle', ok: reason !== 'failed' }]);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(x.requests.length, reason === 'safe' ? 1 : 0, reason);
  }
});

test('foreground can interrupt background backoff once, never the battle start guard', () => {
  const x = client();
  x.visible = false;
  for (let i = 0; i < 9; i++) { x.preloadList(); x.time += 1500; }
  assert.equal(x.requests.length, 8);
  x.visible = true; x.friendPanelTick();
  assert.equal(x.requests.length, 9);
  x.time += 1600; x.friendPanelTick();
  assert.equal(x.requests.length, 9);
  x.ready = true; x.friendPanelTick();
  x.ready = false; x.friendPanelTick();
  x.time += 14999; x.friendPanelTick();
  assert.equal(x.requests.length, 9);
  x.time++; x.friendPanelTick();
  assert.equal(x.requests.length, 10);
});

test('incoming invite draws from one lookup, and a click never follows the sender to a different match', () => {
  let n = 0, battle = 31;
  const store = {}, window = { __tkInvite: { id: 11 }, __tkInviteBattle: { from: 11, battle, at: 1000 },
    __tkNav: { loaded: () => true, battleOf() { n++; return { battle }; } } };
  const { invNow } = preloadFns(['invNow','invBattleHex','longHex'], { window, hud: {}, invStore: () => store, Date: { now: () => 1100 } });
  assert.equal(invNow(true).b.battle, 31);
  battle = 32;
  assert.equal(invNow(true).b.battle, 31);
  assert.equal(n, 1);
  assert.equal(invNow().b, null);
  assert.equal(n, 2);
});
