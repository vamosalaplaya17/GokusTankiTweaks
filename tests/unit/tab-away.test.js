const test = require('node:test');
const assert = require('node:assert/strict');
const { preloadFns } = require('./preload-fns');

function battle() {
  const x = { ms: 0, loaded: true, settings: {}, roster: {}, members: new Set([1, 2]),
    learns: [], asks: 0, draws: 0, checks: 0 };
  const nav = {
    inBattle: () => true,
    awayRoster: () => x.roster,
    loaded: () => x.loaded,
    battleMember(store, battle, id) {
      x.checks++;
      assert.equal(battle, x.roster.battle);
      if (x.error) throw new Error('list changing');
      return x.members.has(id);
    },
  };
  Object.assign(x, preloadFns(['activeTab', 'cur', 'tabAway', 'longHex', 'AWAY_KICK_S', 'awayStart', 'awayTick'], {
    tabWasOpen: false, settings: x.settings, PROFILE: {}, window: { __tkNav: nav }, lobbyStore: () => ({}),
    performance: { now: () => x.ms }, awayAsk: () => x.asks++,
    awayGrace: { learn: ms => x.learns.push(ms), ms: () => 500 },
    tabAwayRows: () => x.draws++,
  }));
  x.set = (...ids) => { x.roster = { battle: 11, players: ids.map(id => ({ id, name: 'Test' + id })) }; };
  x.tick = ms => { x.ms = ms; x.awayTick(); };
  x.set(1, 2);
  x.tick(0);
  x.rows = x.tabAway.map;
  return x;
}

test('Tab starts once before the roster tick, separates a real leave and clears a reconnect', () => {
  const x = battle();
  x.awayStart('1', x.tabAway.prev.get('1'), 10);
  x.set();
  x.tick(100);
  assert.equal(x.rows.get('1').at, 10);
  assert.equal(x.rows.get('1').state, 'check');
  x.members.delete(2);
  x.tick(350);
  assert.equal(x.rows.get('2').state, 'gone');
  assert.deepEqual(x.learns, [250]);
  x.tick(510);
  assert.equal(x.rows.get('1').state, 'away');
  const draws = x.draws;
  x.tick(800);
  assert.equal(x.draws, draws);
  x.tick(1010);
  assert.equal(x.draws, draws + 1);
  x.set(1);
  x.tick(1100);
  assert.ok(!x.rows.has('1'));
  x.set();
  x.tick(2000);
  assert.equal(x.rows.get('1').at, 2000);
  assert.equal(x.rows.get('1').state, 'check');
  assert.equal(x.asks, 0);
});

test('Tab hides an unconfirmed drop, accepts a late list and expires on the original deadline', () => {
  const x = battle();
  x.loaded = false;
  x.set();
  x.tick(1000);
  assert.equal(x.asks, 1, 'one shared request for simultaneous drops');
  x.tick(7100);
  assert.equal(x.rows.get('1').state, 'waiting');
  x.tick(8200);
  assert.equal(x.asks, 1);
  x.loaded = true;
  x.members.delete(2);
  x.tick(9700);
  assert.equal(x.rows.get('1').state, 'away');
  assert.equal(x.rows.get('2').state, 'gone');
  assert.deepEqual(x.learns, []);
  x.error = true;
  x.tick(12000);
  assert.equal(x.rows.get('1').state, 'away');
  x.loaded = false;
  x.tick(90999);
  assert.equal(x.rows.get('1').state, 'away');
  x.tick(91000);
  assert.equal(x.rows.get('1').state, 'gone');
  x.tick(97000);
  assert.equal(x.rows.size, 0);
  assert.equal(x.asks, 2);
});

test('Tab never carries a timer into another battle, matchmaking, results or a disabled setting', () => {
  for (const change of [x => x.roster = { ...x.roster, battle: 22 }, x => x.roster = { ...x.roster, mm: true },
    x => x.roster = null, x => x.settings.tabAway = false, x => x.roster = { ...x.roster, done: true },
    x => Object.assign(x.settings, { custom: true, preset: 'mine', presets: { mine: { tab: { tabAway: false } } } })]) {
    const x = battle();
    x.set(1);
    x.tick(100);
    x.tick(1100);
    assert.equal(x.rows.get('2').state, 'away');
    change(x);
    x.tick(1200);
    assert.equal(x.rows.size, 0);
  }
});
