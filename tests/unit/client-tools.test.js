const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { preloadFns } = require('./preload-fns');
const { moments } = require('../../src/replay-events');
const { MARK } = require('../../src/replay-tape');

test('one shot, a streak and a quiet capture have distinct activity and highlight behaviour', () => {
  const marks = { ids: ['1,2', '4,5'], who: [0, 1, 1], n: [1, 3, 1], kind: [MARK.home, MARK.hits, MARK.home], ms: [12000, 30000, 33000] };
  const m = moments({ from: 0, end: 60000, me: [4, 5], marks });
  assert.deepEqual(m.events.map(x => [x.kind, x.mine]), [['hit', true]]);
  assert.equal(m.bins[12].top.kind, 'capture');
  assert.equal(m.bins[30].top.n, 3);
  assert.equal(m.best.kind, 'hit');
  assert.deepEqual(m.reel, [{ at: 26500, end: 35000, id: '4,5' }]);
  assert.deepEqual(moments({ from: 0, end: 15000, marks }).reel, []);
});

test('busy bars feature a single play and one distinct secondary play without duplicating kills', () => {
  const ids = ['1,2', '4,5'];
  const m = moments({ from: 0, end: 1200000, names: { '1,2': 'Sky', '4,5': 'Ace' },
    kills: { ms: [1000, 2000, 3000, 21000], ids, who: [0, 0, 0, 1], by: [1, 1, 1, 0] },
    marks: { ms: [5000, 6000, 7000], kind: [MARK.taken, MARK.hits, MARK.hits], ids, who: [0, 0, 1], n: [1, 2, 2] } });
  const [busy, single, empty] = m.bins;
  assert.equal(busy.top.name, 'Sky');
  assert.equal(busy.top.kind, 'hit');
  assert.equal(busy.other.kind, 'multi');
  assert.equal(busy.other.n, 3);
  assert.equal(busy.other.name, 'Ace');
  assert.equal(single.top.victim, 'Ace');
  assert.equal(single.other, null);
  assert.equal(empty.top, null);
});

test('moment search respects the trimmed round and the four-second kill streak gap per player', () => {
  const t = { from: 10000, end: 50000, me: [4, 5], names: { '4,5': 'Alex' },
    kills: { ids: ['1,2', '4,5'], by: [1, 1, 0, 1, 1, 1], ms: [9999, 10000, 11000, 14000, 18000, 22001] },
    marks: { ids: ['1,2'], who: [0, -1, 0], n: [], kind: [MARK.home, MARK.gold, MARK.home], ms: [24000, 38000, 51000] } };
  const m = moments(t);
  assert.deepEqual(m.events.map(x => x.kind), ['multi', 'gold']);
  assert.equal(m.events[0].n, 3);
  assert.equal(m.events[0].name, 'Alex');
  assert.equal(m.best.id, '4,5');
  assert.equal(m.heat.length, 60);
  assert.equal(m.reel[0].at, t.from);
  assert.ok(m.reel.some(x => x.end >= 18000 && x.at <= 10000));
  assert.ok(m.reel.every((x, i) => x.end <= t.end && (!i || x.at > m.reel[i - 1].end)));
  assert.deepEqual(moments({ from: 0, end: 1 }).reel, []);
});

test('calendar periods use local Mondays across years, include whole months and keep the last 20 active days', () => {
  const { historyPeriods, historyScale } = preloadFns(['historyPeriods', 'historyScale']);
  const games = Array.from({ length: 28 }, (_, i) => ({ e: { start: new Date(2027, 0, 4-i, 9).getTime() } }));
  const weeks = historyPeriods(games, 'week');
  assert.equal(weeks.at(-1).games.length, 1);
  assert.equal(weeks.at(-2).games.length, 7);
  assert.equal(weeks.at(-2).start.getTime(), new Date(2026, 11, 28).getTime());
  const months = historyPeriods(games, 'month');
  assert.equal(months.length, 2);
  assert.equal(months[0].games.length, 24);
  assert.equal(historyPeriods(games, 'day').length, 20);
  const winRate = historyScale('winRate', 42);
  assert.equal(winRate.ceiling, 100);
  assert.deepEqual([...winRate.ticks], ['0%', '25%', '50%', '75%', '100%']);
  for (const [k, max] of [['time', 20281000], ['time', 0], ['kd', .05], ['crystals', 12345]]) {
    const scale = historyScale(k, max);
    assert.ok(scale.ceiling > 0 && scale.ceiling >= max);
    assert.equal(new Set(scale.ticks).size, 5);
  }
});

test('match statistics exclude early exits and count only team results for win rate', () => {
  const { historyStats } = preloadFns(['historyStats']);
  const game = (start, result, kills) => ({ start, end: start + 90000, result, map: 'Island', mode: result === 'dm' ? 'DM' : 'CTF',
    players: [{ me: true, kills, team: result === 'dm' ? null : 'TEAM_B', gs: 1234 }, { name: 'Ally', team: 'TEAM_B' }, { name: 'Enemy', team: 'TEAM_A' }] });
  const r = historyStats([game(1, 'win', 2), game(120000, 'loss', 1), game(4200000, 'dm', 4), game(4500000, 'left', 55), { result: 'win' }]);
  assert.equal(r.records['Most kills'].value, 4);
  assert.equal(r.summary(r.games).winRate, 50);
  assert.equal(r.summary(r.modes.get('DM')).winRate, null);
  assert.equal(r.summary(r.games.filter(g => g.e.result === 'loss')).winRate, 0);
  assert.equal(r.mates.get('Ally').length, 2);
  assert.equal(r.mates.has('Enemy'), false);
  assert.equal(r.summary(r.games).time, 270000);
  assert.equal(r.summary(r.games).crystals, null);
  assert.equal(r.summary(r.games).kd, null);
  r.games[0].me.cr = 0;
  assert.equal(r.summary(r.games).crystals, 0);
  r.games[1].me.cr = 550;
  r.games[1].me.deaths = 4;
  assert.equal(r.summary(r.games).crystals, 550);
  assert.equal(r.summary(r.games).kd, 1.75);
  assert.equal(r.summary(r.games).played, 2);
  assert.equal(r.summary(r.games).wins, 1);
  assert.equal(r.summary(r.games).kills, 7);
  assert.equal(r.modes.size, 2);
  assert.equal(r.maps.size, 1);
});

test('layout alignment and equal gaps work with different widths in arbitrary selection order', () => {
  const { layoutOffsets, layoutGroups } = preloadFns(['layoutOffsets', 'layoutGroups'], { ELEMENTS: [1, 2, 3], byId: { a: {}, b: {}, c: {} } });
  const r = [{ left: 80, width: 15 }, { left: 0, width: 10 }, { left: 25, width: 20 }];
  assert.deepEqual([...layoutOffsets(r, true, 'space')], [0, 0, 10]);
  assert.deepEqual([...layoutOffsets(r, true, 1)], [0, 85, 50]);
  assert.deepEqual(JSON.parse(JSON.stringify(layoutGroups([['a','b','b'], ['b','c'], ['constructor','c']]))), [['a', 'b']]);
});

test('copying a layout preserves the source and canvas pin, and scales older offsets', () => {
  const { layoutCopy, canvasShift } = preloadFns(['layoutCopy', 'canvasShift'], { innerWidth: 1000, innerHeight: 500 });
  const src = { name: 'Example', layout: { a: { dx: -25, dy: 45 }, b: { tx: 15, ty: 5, W: 1000, H: 500, px: 1, py: .5, qx: 900, qy: 400, S0: 1 } } };
  const c = layoutCopy(src, 2000, 1200);
  assert.equal(c.layout.a.dx, -50); assert.equal(c.layout.a.dy, 108);
  assert.equal(src.layout.a.dy, 45);
  const pivot = { W: 2340, H: 1450, x: 345, y: 170, S: .8 };
  assert.deepEqual(canvasShift(c.layout.b, pivot), canvasShift(src.layout.b, pivot));
  assert.equal(src.layout.b.W, 1000);
});

test('overdrive rolling median agrees with a full sort through replacements and resets', () => {
  let now = 0;
  const od = { units: [], charge: null }, hud = { _od: od, odServer() {} };
  const code = fs.readFileSync(require.resolve('../../src/page/100-hud-runtime.js'), 'utf8').match(/  odCharge\(charge, rate\) \{[\s\S]*?\n  \},/)[0];
  const charge = new Function('hud', 'performance', 'return ({' + code + '}).odCharge')(hud, { now: () => now });
  for (let i = 0; i < 500; i++) {
    now += 5 + i % 9;
    if (i === 230) od.units = [];
    charge((i % 90) * .05, 1);
    if (od.units.length < 10) continue;
    const a = od.units.slice().sort((x, y) => x - y);
    assert.deepEqual(od.sorted, a);
    assert.equal(od.unit, a[a.length >> 1]);
  }
});

test('editor undo and redo treat a gesture as one change and invalidate redo on a new edit', () => {
  const preset = { layout: {}, radar: null }, settings = { chatWidth: 1 };
  const { layoutTools: x, layoutCommit, layoutSnapshot, layoutUndo } = preloadFns(
    ['layoutTools', 'layoutCommit', 'layoutSnapshot', 'layoutUndo'],
    { cur: () => preset, settings, select() {}, drag: null, applyCss() {}, hud: { requestRebuild() {} }, save() {}, layoutControls() {} });
  x.last = layoutSnapshot();
  preset.layout.chat = { dx: 55 }; preset.radar = { x: 120 }; settings.chatWidth = .4; x.groups = [['chat','radar']];
  layoutCommit(); layoutCommit();
  assert.equal(x.past.length, 1);
  layoutUndo(false);
  assert.equal(preset.radar, null);
  assert.equal(settings.chatWidth, 1);
  layoutUndo(true);
  assert.equal(preset.layout.chat.dx, 55);
  assert.equal(preset.groups[0].length, 2);
  layoutUndo(false); preset.layout.score = { tx: 1 }; layoutCommit();
  assert.equal(x.future.length, 0);
});

test('a shortcut in use waits for a second physical press before reassigning it', () => {
  const events = {}, applied = [];
  const { waitForKey } = preloadFns(['sameShortcut', 'keyConflict', 'waitForKey'], {
    TWEAK_KEYS: [{ id: 'existing', label: 'Existing', get: () => ({ alt: true, code: 'KeyP', ctrl: false }) }],
    keyWait: null, ipcRenderer: { send() {} }, paintKeyRow() {}, setCellText() {}, setTimeout() {},
    document: { querySelectorAll: () => [] }, window: { addEventListener(k, f) { events[k] = f; }, removeEventListener(k) { delete events[k]; } },
    setTweakKey: (id, key) => applied.push([id, key.code]),
  });
  const press = repeat => events.keydown({ code: 'KeyP', altKey: true, repeat, preventDefault() {}, stopImmediatePropagation() {} });
  waitForKey('new', { closest() {} });
  press(false); press(true);
  assert.equal(applied.length, 0);
  press(false);
  assert.deepEqual(applied, [['new', 'KeyP']]);
});

test('screen watcher reacts to a replaced screen next frame and periodically checks in-place changes', () => {
  let time = 0, frame;
  const store = { bas_1: { current: { name: 'Home' } } }, watched = [];
  const code = fs.readFileSync(require.resolve('../../src/page/310-back-navigation.js'), 'utf8');
  const body = code.slice(code.indexOf('(function screenStep()'), code.indexOf('function footReturnTick()'));
  const f = new Function('window', 'hud', 'lobbyStore', 'hookScreens', 'screenWatch', 'performance', 'gameScreen', 'screenSee', 'requestAnimationFrame', body);
  f({ __tkNav: {} }, { _scrKey: 'current' }, () => store, () => {}, {}, { now: () => time }, s => s.bas_1.current.name, v => watched.push(v), next => { frame = next; });
  time = 10; frame();
  store.bas_1.current = { name: 'Battle' };
  time = 20; frame();
  store.bas_1.current.name = 'Settings';
  time = 120; frame();
  assert.deepEqual(watched, ['Home', 'Battle', 'Settings']);
});
test('an optional replay syntax failure leaves the rest of the script and HUD intact', () => {
  const { replayScript, ALL_PATCHES, REPLAY_PATCHES } = require('../../src/patcher');
  const end = ALL_PATCHES().find(x => x.id === 'endCamera'), was = end.apply;
  const fake = (id, suffix, optional) => ({ id, optional, apply: code => ({ code: code + suffix }) });
  const saved = REPLAY_PATCHES.splice(0, REPLAY_PATCHES.length, fake('first','var a=1;'), fake('invalid','var x=;',true), fake('last','var b=2;',true));
  try {
    end.apply = code => ({ code });
    const r = replayScript('var base=0;');
    assert.equal(r.hud, true);
    assert.deepEqual(r.failed, []);
    assert.deepEqual(r.slow, ['invalid']);
    assert.match(r.code, /var a=1;var b=2;/);
  } finally { end.apply = was; REPLAY_PATCHES.splice(0, REPLAY_PATCHES.length, ...saved); }
});
