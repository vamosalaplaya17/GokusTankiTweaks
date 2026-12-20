const test = require('node:test');
const assert = require('node:assert/strict');
const { preloadFns } = require('./preload-fns');

test('CTF keeps separate deadlines across redraws and picks up a second drop immediately', () => {
  const { flagState: flag } = preloadFns(['flagState'], { hud: { _flags: {} } });
  assert.equal(flag('mine', 1, 0, false), null, 'no guessed deadline when joining');
  assert.equal(flag('mine', 2, 500, false), null);
  assert.equal(flag('mine', 1, 800, false), 800, 'score fallback');
  assert.equal(flag('mine', 1, 820, true), 800, 'duplicate drop');
  assert.equal(flag('other', 1, 1300, true), 1300, 'event with no preceding frame');
  assert.equal(flag('mine', 0, 1700, false, true), 800, 'rebuilt score defaults to base');
  assert.equal(flag('mine', 2, 1750, false, true), null, 'pickup in a new box');
  assert.equal(flag('mine', 1, 1800, true), 1800);
  assert.equal(flag('mine', 2, 1810, false), 1800, 'previous frame trails event');
  assert.equal(flag('mine', 2, 1820, true), null, 'actual event wins');
  assert.equal(flag('mine', 1, 1830, true), 1830);
  assert.equal(flag('other', 1, 8100, false), 1300, 'after backgrounding');
  assert.equal(flag('other', 0, 8200, true), null);
  assert.equal(flag('mine', 1, 8300, false), 1830);
  assert.equal(flag('mine', 1, 1100, false), null, 'clock moved backwards');
});

test('CTF counts down in whole seconds without rounding to zero or hanging at zero', () => {
  const { flagCountdown: show } = preloadFns(['FLAG_RETURN_S', 'flagCountdown']);
  assert.equal(show(null, 500), null);
  assert.equal(show(1000, 999), null);
  for (const [ms, value] of [[0, '30'], [1000, '29'], [24999, '6'], [25000, '5'],
    [25100, '5'], [26000, '4'], [29999, '1']]) {
    const t = show(1000, 1000 + ms);
    assert.equal(t.text, value);
    assert.equal(t.urgent, ms >= 25000);
    assert.ok(Math.abs(+t.offset - ms / 300) < .01);
  }
  assert.equal(show(1000, 31000), null);
});

function clock(save) {
  const x = { ms: 0, wall: 1000000, save, snap: { battle: 33, done: false }, active: true,
    hud: { _blink: new Map(), _flags: {} }, samples: 0 };
  const nav = { inBattle: () => x.active, battleClock: () => x.snap };
  Object.assign(x, preloadFns(['battleTimer', 'startBattleClock', 'battleElapsed', 'battleTimeText', 'fmtDur', 'keptBattle', 'longHex'], {
    hud: x.hud, window: { __tkNav: nav }, lobbyStore: () => ({}), BATTLE_KEEP: 'tk-battle',
    localStorage: { getItem: () => x.save, setItem: (_, value) => { x.save = value; }, removeItem() { x.save = null; } },
    Date: { now: () => x.wall }, performance: { now: () => x.ms },
    myDistance() { x.samples++; }, myStatsLog() {}, flagTimers() {}, flagIconsWatch() {},
    myStatsPanel() {}, endShotButton() {}, tabTimerDraw() {},
  }));
  x.tick = (ms, jump = 0) => {
    x.ms += ms;
    x.wall += ms + jump;
    x.battleTimer();
    return x.hud._bt ? x.battleTimeText(x.hud._bt) : null;
  };
  return x;
}

test('Tab uses whole elapsed seconds, tolerates a missing snapshot and freezes through results', () => {
  const x = clock();
  assert.equal(x.tick(0), '0:00');
  x.hud._my.hits = 7;
  assert.equal(x.tick(999, 300000), '0:00');
  assert.equal(x.tick(1), '0:01');
  x.snap = null;
  assert.equal(x.tick(1000), '0:02');
  x.snap = { battle: 33, done: false };
  assert.equal(x.tick(1000), '0:03');
  assert.equal(x.hud._my.hits, 7);
  x.snap.done = true;
  assert.equal(x.tick(3600000), '1:00:03');
  assert.equal(x.tick(20000), '1:00:03');
  assert.equal(x.hud._my.done, true);
  x.snap.done = false;
  assert.equal(x.tick(2000), '0:00');
  assert.equal(x.hud._my.hits, 0);
  x.active = false;
  assert.equal(x.tick(1000), null);
  assert.equal(x.save, null);
});

test('F5 restores elapsed time, round stats and match key before History wakes up', () => {
  const x = clock();
  x.tick(0);
  x.hud._match = { id: '21', key: '21-1000000', start: x.wall };
  x.hud._my.hits = 4;
  x.tick(15500);
  const y = clock(x.save);
  y.wall = x.wall + 7000;
  assert.equal(y.tick(0), '0:22');
  assert.equal(y.hud._my.hits, 4);
  assert.equal(JSON.parse(y.save).match.key, '21-1000000');
  assert.equal(y.tick(500), '0:23');
  const z = clock(x.save);
  z.wall = y.wall;
  z.snap.battle = 42;
  assert.equal(z.tick(0), '0:00');
  assert.equal(z.hud._my.hits, 0);
  const old = JSON.parse(x.save);
  delete old.bt.elapsed;
  const legacy = clock(JSON.stringify(old));
  legacy.wall = y.wall;
  assert.equal(legacy.tick(0), '0:23');
});
