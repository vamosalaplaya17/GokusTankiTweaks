/*
 * Pure helpers of the page script (src/preload.js), cut out and run alone (preload-fns.js), and two checks over its text:
 * no regex that lost its backslashes (a shell heredoc ate them more than once: presetFreeName's "/ (d+)$/" made copies
 * "Name (2) (2)", found 2026-12-04) and no histEsc text inside a single-quoted attribute (histEsc doesn't escape ').
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { preloadFns, block, PRELOAD_LINES, whereCode } = require('./preload-fns.js');

test('start fallback permits one skip across reloads until success or a later visit', () => {
  const data = new Map();
  const storage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v), removeItem: k => data.delete(k) };
  let now = 0;
  function load(sessionStorage = storage, on = true) {
    const hud = {}, window = {};
    preloadFns(['installStartSkip'], { window, hud, sessionStorage, Date: { now: () => now } }).installStartSkip();
    window.skipEntranceAnyKey = on;
    return { ask: () => window.skipEntranceAnyKey, ready: hud._skipReset };
  }
  assert.equal(load(storage, false).ask(), false);
  assert.equal(load().ask(), true);
  const reloaded = load();
  assert.equal(reloaded.ask(), false);
  assert.equal(reloaded.ask(), false);
  const blockedStorage = load(null);
  assert.deepEqual(Array.from({ length: 3 }, blockedStorage.ask), [true, false, false]);
  reloaded.ready();
  assert.equal(data.size, 0);
  assert.equal(load().ask(), true);
  now += 60001;
  assert.equal(load().ask(), true);
});

test('battle log records garage changes and one exit check per window without item IDs', () => {
  const logs = [], later = [], items = [{ category: 'WEAPON', mounted: true, id: 101 }, { category: 'ARMOR', mounted: true, id: 102 }];
  const page = () => preloadFns(['battleTrace', 'directBattleExit', 'battleGear', 'longHex'], {
    hud: {}, window: {}, garageData: () => items, ipcRenderer: { send: (_, msg) => logs.push(msg) },
    setTimeout: fn => later.push(fn), lobbyStore: () => ({}), gameScreen: () => 'Lobby.Home',
    document: { querySelector: () => null }, accFullscreenCell: () => null,
  }).battleTrace;
  const first = page(), second = page();
  first(true, 'Battle');
  second(true, 'Battle');
  second(true, 'Garage');
  second(true, 'Garage.ItemInfo');
  items[0].id = 103;
  second(true, 'Garage');
  second(true, 'Battle');
  second(true, 'Battle');
  second(false);
  second(false);
  assert.equal(later.length, 1);
  later.shift()();
  assert.deepEqual(logs, [
    'battle garage opened', 'battle garage -> Battle, turret or hull changed=true',
    'battle exit from Battle, list return=false', 'battle exit +5s: Lobby.Home, top bar=false, list=false, pending=false',
  ]);
  first(false);
  first(true, 'Battle');
  later.shift()();
  assert.equal(logs.length, 5, 'no late snapshot in the next battle');
});

test('battle exit: recover an empty Battle or BattleResult once, only while the same idle lobby has the list', () => {
  function run(o = {}) {
    const calls = [], timers = [], hud = { ...o.before };
    const store = { cas: action => calls.push(action) };
    const nav = { inBattle: () => !!o.inBattle, loaded: () => !o.unloaded, list: () => 'list' };
    const window = { __tkNav: nav, __tkRpSkip: o.replay ? () => false : undefined, __tkResetBack: s => calls.push(s === store ? 'reset' : 'wrong store') };
    let active = store;
    const { battleTrace, screenSee } = preloadFns(['battleTrace', 'directBattleExit', 'screenSee', 'screenWatch', 'endScreenUp'], {
      hud, window, ipcRenderer: { send() {} }, performance: { now: () => 1 },
      setTimeout: (f, ms) => timers.push({ f, ms }), lobbyStore: () => active, gameScreen: () => o.screen || o.from || 'Battle',
      RESULTS_SEL: '.results', document: { querySelector: sel => sel === '.results' ? o.results : o.list }, accFullscreenCell: () => o.bar,
    });
    battleTrace(true, o.from || 'Battle');
    battleTrace(false);
    battleTrace(false);
    screenSee(o.from || 'Battle');
    assert.deepEqual(timers.map(t => t.ms), [5000]);
    assert.deepEqual(calls, []);
    if (o.changedStore) active = { ...store };
    if (o.wentAway) { screenSee('Lobby.Home'); screenSee(o.from || 'Battle'); }
    if (o.rejoined) { battleTrace(true, 'Battle'); battleTrace(false); }
    Object.assign(hud, o.after);
    timers[0].f();
    return calls;
  }
  assert.deepEqual(run(), ['reset', 'list']);
  assert.deepEqual(run({ from: 'BattleResult' }), ['reset', 'list']);
  for (const o of [
    { from: 'BattleResult', results: true }, { from: 'BattleResult', wentAway: true }, { from: 'BattleResult', screen: 'Battle' },
    { from: 'BattleResult', inBattle: true }, { from: 'BattleResult', unloaded: true }, { screen: 'BattleResult' }, { results: true },
    { bar: true }, { list: true }, { screen: 'Lobby.Battles.List' }, { screen: 'Battle.Results' }, { from: 'Friends' },
    { unloaded: true }, { inBattle: true }, { replay: true }, { changedStore: true }, { wentAway: true }, { rejoined: true },
    { before: { _blLeft: {} }, after: { _blLeft: null } }, { before: { _joining: 1 }, after: { _joining: null } },
    { after: { _joinTarget: 0 } }, { after: { _blOn: true } }, { after: { _modal: { at: Date.now() } } },
  ]) assert.deepEqual(run(o), [], JSON.stringify(o));
});

test('Spotify sends volume during a drag, keeps the last value and orders mute after a slow request', async () => {
  const sp = { state: { volume: 70 } }, sent = [], timers = [], replies = [];
  let now = 0;
  const { spVolume } = preloadFns(['spVolume', 'spVolumeSend'], {
    sp, Date: { now: () => now },
    setTimeout: (fn, delay) => timers.push({ fn, at: now + delay }),
    spDo: (action, value) => new Promise(resolve => { sent.push([action, value]); replies.push(resolve); }),
  });
  spVolume(65);
  assert.deepEqual(sent, [['volume', 65]], 'first movement goes out immediately');
  replies.shift()();
  await new Promise(resolve => setImmediate(resolve));
  now = 40; spVolume(60);
  now = 120; spVolume(45);
  now = 180; spVolume(30);
  assert.equal(sp.state.volume, 30);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].at, 200, 'the timer does not restart on input');
  now = 200; timers.shift().fn();
  assert.deepEqual(sent.at(-1), ['volume', 30]);
  now = 240; spVolume(25);
  now = 450; spVolume(0);
  assert.equal(sent.length, 2, 'only one volume request at a time');
  replies.shift()();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent, [['volume', 65], ['volume', 30], ['volume', 0]]);
  replies.shift()();
});

test('Spotify fits the expanded player, drag and smaller windows while keeping the default bottom anchor', () => {
  const el = { style: { top: '560px', left: '800px' }, offsetWidth: 340, offsetHeight: 100 };
  const { spFit } = preloadFns(['spFit'], { sp: { el }, innerWidth: 960, innerHeight: 680 });
  spFit();
  assert.deepEqual(el.style, { top: '560px', left: '620px' });
  el.offsetHeight = 325;
  spFit();
  assert.equal(el.style.top, '347px');
  spFit(-20, 650);
  assert.deepEqual(el.style, { top: '347px', left: '0px' });
  el.style = {};
  spFit();
  assert.deepEqual(el.style, { bottom: '40px', left: '310px' });
});

test('histEsc: the four HTML characters, nothing else; null and undefined = empty', () => {
  const { histEsc } = preloadFns(['histEsc']);
  assert.equal(histEsc('<a href="x">Tom & Jerry</a>'), '&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&lt;/a&gt;');
  assert.equal(histEsc(null), '');
  assert.equal(histEsc(undefined), '');
  assert.equal(histEsc(42), '42');
  assert.equal(histEsc('it\'s'), 'it\'s');
});

test('preset names: taken in any case (but not by itself), the next free "(n)" counts on from the base name', () => {
  const settings = { battlePresets: [{ label: 'Rail CTF' }, { label: 'Rail CTF (2)' }, { label: 'Other' }] };
  const { presetNameTaken, presetFreeName } = preloadFns(['presetNameTaken', 'presetFreeName'], { settings });
  assert.equal(presetNameTaken('rail ctf'), true);
  assert.equal(presetNameTaken('  RAIL CTF  '), true);
  assert.equal(presetNameTaken('Rail CTF', 0), false, 'its own name, while editing it');
  assert.equal(presetNameTaken(''), false);
  assert.equal(presetNameTaken('New'), false);
  assert.equal(presetFreeName('Rail CTF'), 'Rail CTF (3)');
  assert.equal(presetFreeName('Rail CTF (2)'), 'Rail CTF (3)', 'a copy of a copy: not "Rail CTF (2) (2)"');
  assert.equal(presetFreeName('Other'), 'Other (2)');
  assert.equal(presetFreeName('Year (1999) cup'), 'Year (1999) cup (2)', 'only a "(n)" at the end counts');
});

test('the player\'s storage prefix: Kotlin Long hashCode (low ^ high) of the hex id', () => {
  const { userPrefix } = preloadFns(['userPrefix']);
  assert.equal(userPrefix('1'), '1');
  assert.equal(userPrefix('100000001'), '0');
  assert.equal(userPrefix('ffffffff'), '-1');
  assert.equal(userPrefix('1234567890abcdef'), String((0x90abcdef | 0) ^ 0x12345678));
  assert.equal(userPrefix('not hex'), null);
});

test('longHex: a Kotlin Long (two 32-bit halves) as the game writes it in hex', () => {
  const { longHex } = preloadFns(['longHex']);
  assert.equal(longHex({ a: 1, b: 1 }), '100000001');
  assert.equal(longHex({ a: -1, b: 0 }), 'ffffffff');
  assert.equal(longHex({ a: 0x90abcdef | 0, b: 0x12345678 }), '1234567890abcdef');
  assert.equal(longHex(255), 'ff');
  assert.equal(longHex(null), null);
  assert.equal(longHex({ a: 1 }), null);
});

test('hexLong: back to a Long of the given one\'s class (match history clan ids), longHex round trip', () => {
  const { longHex, hexLong } = preloadFns(['longHex', 'hexLong']);
  function Long(lo, hi) { this.lo = lo; this.hi = hi; }
  const like = new Long(0, 0);
  for (const [lo, hi] of [[1, 1], [-1, 0], [0x90abcdef | 0, 0x12345678], [5, -1], [-7, -2], [0, 0]]) {
    const l = hexLong(longHex(new Long(lo, hi)), like);
    assert.ok(l instanceof Long);
    assert.deepEqual([l.lo, l.hi], [lo, hi]);
  }
  assert.equal(hexLong('ff', null), null);
  assert.equal(hexLong('', like), null);
  assert.equal(hexLong('xyz', like), null);
});

test('key labels: Ctrl / Alt / Shift first, short names for arrows and friends', () => {
  const { keyText } = preloadFns(['KEY_NAMES', 'keyText']);
  assert.equal(keyText({ code: 'F8' }), 'F8');
  assert.equal(keyText({ code: 'KeyF', ctrl: true }), 'Ctrl+F');
  assert.equal(keyText({ code: 'Digit5', alt: true, shift: true }), 'Alt+Shift+5');
  assert.equal(keyText({ code: 'ArrowUp' }), 'Up');
  assert.equal(keyText({ code: 'Numpad7' }), 'Num7');
  assert.equal(keyText(null), '');
});

test('modes and preset texts: short mode names, sentence-case options, type and theme names, ∞ limits', () => {
  const f = preloadFns(['MODE_SHORT', 'modeShort', 'presetOptText', 'presetTypeName', 'presetThemeName', 'presetLimit']);
  assert.equal(f.modeShort('CTF'), 'CTF');
  assert.equal(f.modeShort('AS'), 'ASL');
  assert.equal(f.modeShort('RUGBY'), 'RGB');
  assert.equal(f.modeShort('TUTORIAL'), '');
  assert.equal(f.modeShort(null), '');
  assert.equal(f.presetOptText('BONUS BOXES'), 'Bonus boxes');
  assert.equal(f.presetOptText('Already mixed'), 'Already mixed');
  assert.equal(f.presetTypeName('NO_FORMAT', 'whatever'), 'PRO battles');
  assert.equal(f.presetTypeName('SPORT', 'Sport'), 'Sport');
  assert.equal(f.presetThemeName('SUMMER_NIGHT'), 'Summer night');
  for (const v of [null, '', '∞', '0', 0]) assert.equal(f.presetLimit(v), '∞', String(v));
  assert.equal(f.presetLimit('15'), '15');
});

test('battle presets: the numbers always in the game\'s ranges (999 players)', () => {
  const { presetFit } = preloadFns(['presetFit']);
  const api = (lim) => ({ limits: () => lim });
  const L = { minPlayers: 1, maxPlayers: 10, maxTime: 60, maxScore: 100 };
  const fit = (p, a = api(L)) => { const q = presetFit(a, {}, p); return [q.maxPlayers, q.timeLimit, q.scoreLimit]; };
  assert.deepEqual(fit({ maxPlayers: '999', timeLimit: '9999', scoreLimit: '∞' }), ['10', '60', '∞']);
  assert.deepEqual(fit({ maxPlayers: '4', timeLimit: '15', scoreLimit: '7' }), ['4', '15', '7'], 'fitting ones stay');
  assert.deepEqual(fit({ maxPlayers: '', timeLimit: '∞', scoreLimit: '500' }), ['1', '∞', '100']);
  assert.deepEqual(fit({ maxPlayers: '-3', timeLimit: '', scoreLimit: '1' }), ['1', '', '1']);
  // (the map or the limits unknown: two digits like the game's own field)
  assert.equal(fit({ maxPlayers: '999' }, api({ ...L, maxPlayers: null }))[0], '99');
  assert.equal(fit({ maxPlayers: '999' }, api(null))[0], '99');
  assert.equal(fit({ maxPlayers: '999' }, null)[0], '99');
  assert.equal(fit({ maxPlayers: '999' }, { limits: () => { throw new Error('x'); } })[0], '99');
});

test('Tab: a countdown after a numeric nickname suffix never changes the name or re-triggers the row watcher', () => {
  let now = 0, timer = null, changes = 0, css;
  const attrs = () => {
    const m = new Map();
    return {
      hasAttribute: (k) => m.has(k), getAttribute: (k) => m.get(k), setAttribute: (k, v) => m.set(k, v),
      toggleAttribute: (k, on) => on ? m.set(k, '') : m.delete(k), removeAttribute: (k) => m.delete(k),
    };
  };
  const tr = attrs();
  const td = {
    parentElement: tr,
    get textContent() { return '[ABC]Player007' + (timer?.textContent || ''); },
    querySelector: () => timer, querySelectorAll: () => [{ children: [], textContent: 'Player007', parentElement: td }],
    append(el) { changes++; timer = el; },
  };
  const document = {
    querySelectorAll: () => [td], getElementById: () => css, head: { append(el) { css = el; } },
    createElement: () => ({ ...attrs(), style: { setProperty() {} }, addEventListener() {}, remove() { changes++; timer = null; } }),
  };
  const player = { name: 'Player007', state: 'check', at: now };
  const tabAway = { map: new Map([[1, player]]) };
  const { tabAwayRows: render } = preloadFns(['AWAY_KICK_S', 'tabAwayRows'], { tabAway, document, performance: { now: () => now } });
  render();
  assert.ok(tr.hasAttribute('data-tk-away'));
  assert.equal(timer, null);
  player.state = 'away';
  render();
  render(); // MutationObserver immediately sees the inserted span.
  assert.equal(changes, 1);
  assert.match(css.textContent, /content: attr\(data-tk-awayt\)/);
  for (const [ms, time] of [[0, '1:30'], [1000, '1:29'], [31000, '0:59'], [75000, '0:15'], [85000, '0:05'], [90000, '0:00']]) {
    now = ms;
    render();
    assert.equal(timer.getAttribute('data-tk-awayt'), time);
    assert.equal(timer.hasAttribute('data-tk-soon'), ms >= 75000);
    assert.equal(timer.hasAttribute('data-tk-final'), ms >= 85000);
    assert.equal(td.textContent, '[ABC]Player007');
    assert.equal(changes, 1);
  }
  player.state = 'gone';
  render();
  assert.ok(tr.hasAttribute('data-tk-awaygone'));
  assert.equal(timer, null);
  tabAway.map.clear();
  render();
  assert.ok(!tr.hasAttribute('data-tk-awaygone') && !tr.hasAttribute('data-tk-away'));
});

test('Legacy Team Colors in Tab: the rows each team shows when there is no room for all', () => {
  const { legacyTabShare: f } = preloadFns(['legacyTabShare']);
  assert.deepEqual([...f(4, 8, 24)], [4, 8], 'all fit');
  assert.deepEqual([...f(20, 20, 24)], [12, 12]);
  assert.deepEqual([...f(4, 30, 24)], [4, 20], 'the smaller team whole');
  assert.deepEqual([...f(30, 4, 24)], [20, 4]);
  assert.deepEqual([...f(15, 30, 25)], [12, 13]);
  assert.deepEqual([...f(0, 30, 24)], [0, 24]);
});

test('preset ranks: the game\'s rule (lowest up to your rank, highest from your rank), the map\'s default when unset', () => {
  const { presetRanks } = preloadFns(['presetRanks']);
  const api = (r) => ({ ranks: () => r });
  const r = { min: 1, max: 31, user: 20, defMin: 5, defMax: 25 };
  assert.deepEqual({ ...presetRanks(api(r), {}, {}) }, { lo: 1, hi: 31, user: 20, min: 5, max: 25 });
  assert.deepEqual({ ...presetRanks(api(r), {}, { minRank: 12, maxRank: 28 }) }, { lo: 1, hi: 31, user: 20, min: 12, max: 28 });
  // (saved when you were higher / lower: back into the rule's ranges)
  assert.deepEqual({ ...presetRanks(api(r), {}, { minRank: 25, maxRank: 10 }) }, { lo: 1, hi: 31, user: 20, min: 20, max: 20 });
  assert.equal(presetRanks(api({ ...r, user: 0 }), {}, {}), null, 'no rank known');
  assert.equal(presetRanks(api(null), {}, {}), null);
  assert.equal(presetRanks(null, {}, {}), null);
});

test('no regex in the sources lost its backslashes ("(d+)" meant as "\\(\\d+\\)")', () => {
  const root = path.join(__dirname, '..', '..');
  const hits = [];
  for (const f of require('../../scripts/build-preload.js').sources()) {
    fs.readFileSync(path.join(root, f), 'utf8').split('\n').forEach((l, i) => {
      if (/(?<!\\)\((?:d|s|w|S|D|W)[+*?]\)/.test(l)) hits.push(`${f}:${i + 1}: ${l.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(hits, []);
});

test('histEsc text never inside a single-quoted HTML attribute (it doesn\'t escape \')', () => {
  const hits = [];
  PRELOAD_LINES.forEach((l, i) => { if (/=\s*'[^'\n]*\$\{\s*histEsc\(/.test(l) || /=\s*'\s*\+\s*histEsc\(/.test(l)) hits.push(whereCode(i)); });
  assert.deepEqual(hits, []);
});

test('perf (015-perf): labels, timed wraps and hooks, the report', () => {
  const f = preloadFns(['PERF', 'perfItem', 'perfAdd', 'perfLabels', 'perfSrcLabels', 'perfLabel', 'perfWrap', 'perfHooks', 'perfHook',
    'perfReset', 'perfReport'], { performance });
  assert.equal(f.perfLabel(function listTick() {}), 'listTick');
  assert.equal(f.perfLabel(() => { try { battleTimer(); } catch (e) { /* x */ } }), 'battleTimer'); // eslint-disable-line no-undef
  assert.equal(f.perfLabel(() => { if (a) awayTick(); }), 'awayTick'); // eslint-disable-line no-undef
  assert.equal(f.perfLabel(() => el.remove()), 'remove'); // eslint-disable-line no-undef
  assert.equal(f.perfLabel(() => 1), 'anonymous');
  const w = f.perfWrap(function job(x) { return x * 2; }, 'timer');
  assert.equal(w(21), 42);
  assert.throws(() => f.perfWrap(() => { throw new Error('x'); }, 'timer')(), /x/);
  const self = { n: 5 };
  const h = f.perfHook('scalingHook', function (k) { return this.n + k; });
  assert.equal(h.call(self, 1), 6);
  assert.equal(f.perfHook('scalingHook', h === null ? null : f.perfHooks.get('scalingHook').fn), h, 'one wrapper per hook');
  const r = f.perfReport();
  const by = Object.fromEntries(r.top.map((i) => [`${i.kind} ${i.label}`, i.runs]));
  assert.deepEqual(by, { 'timer job': 1, 'timer anonymous': 1, 'hook scalingHook': 1 });
  f.perfReset();
  assert.deepEqual(f.perfReport().top, []);
});

test('taskbar flash (410-background): once per invitation and battle start, nothing for what was there at the page\'s start', () => {
  const sent = [], window = { __tkInviteBattle: { at: 5 }, __tkInvite: { at: 1 } }, settings = {};
  let inBattle = true;
  const { flashTick } = preloadFns(['flashSeen', 'flashTick'], { window, settings, accInBattle: () => inBattle, ipcRenderer: { send: (ch, what) => sent.push(what) } });
  flashTick();
  assert.deepEqual(sent, [], 'the first look');
  // (the box's own time runs on every second while it's up)
  window.__tkInviteBattle = { at: 9 };
  for (let i = 2; i < 12; i++) { window.__tkInvite = { at: i }; flashTick(); }
  assert.deepEqual(sent, ['invitation']);
  inBattle = false; flashTick(); inBattle = true; flashTick(); flashTick();
  assert.deepEqual(sent, ['invitation', 'battle starting']);
  settings.flashAway = false; window.__tkInviteBattle = { at: 20 }; flashTick();
  settings.flashAway = true; flashTick();
  assert.equal(sent.length, 2, 'off: nothing, also not once it\'s on again');
});

test('garage from the battle list (310 openGarage): the game\'s "load, then go" once; not locked or in a battle', () => {
  const run = (o = {}) => {
    const got = [], G = { show: () => !o.locked, go: () => {}, load: () => {}, loaded: () => false };
    const window = { __tkGarage: G, __tkNav: { goLoad: (...a) => a } };
    const f = preloadFns(['garageReady', 'openGarage'], { window, hud: { warn: (w, e) => { throw e; } }, accInBattle: () => !!o.battle, lobbyStore: () => ({ cas: (a) => got.push(a) }) });
    f.openGarage(); f.openGarage();
    return { got, G };
  };
  const { got, G } = run();
  assert.deepEqual(got, [[G.go, G.load, G.loaded]], 'a second press right after does nothing');
  for (const o of [{ locked: true }, { battle: true }]) assert.deepEqual(run(o).got, []);
});

test('back to the battle list (310 screenSee / hookScreens): the game\'s second step back seen inside one action, your own way home left alone', () => {
  const run = (o = {}) => {
    const hud = { _scrKey: 'scr' };
    const f = preloadFns(['screenWatch', 'screenSee', 'hookScreens'], { hud, performance: { now: () => 1000 }, accInBattle: () => !!o.battle, clanWatch: () => {}, gameScreen: (s) => s.bas_1.scr.name });
    // (an action = the screens it goes through; every next one is an action inside the one before, as the game's list does)
    const store = { bas_1: { scr: { name: 'Garage' } }, cas(names) { if (!names.length) return; this.bas_1 = { scr: { name: names[0] } }; if (names.length > 1) this.cas(names.slice(1)); } };
    f.hookScreens(store); f.hookScreens(store);
    f.screenSee('Garage');
    f.screenWatch.input = o.input || 900;
    store.cas(o.way || ['Lobby.Battles.List', 'Lobby.Home']);
    return f.screenWatch;
  };
  assert.equal(run().reopen, true);
  assert.equal(run({ way: ['Lobby.Home'] }).reopen, false, 'straight home (the home button)');
  assert.equal(run({ way: ['Lobby.Battles.List'] }).reopen, false, 'the list stays');
  assert.equal(run({ input: 1000 }).reopen, false, 'a key / click of yours in between');
  assert.equal(run({ battle: true }).reopen, false);
});

test('protection slots (205-garage-keys): a key picks, the same key drops, the game\'s slot question gets its click', () => {
  let drawn = 0;
  const clicked = [];
  const comp = { state: {}, forceUpdate: () => { drawn++; } };
  const full = [true, true, true, false];
  const hud = {};
  const f = preloadFns(['prot', 'PROT_FULL', 'protDraw', 'protCheck', 'protKey'], { hud, numKeyTick: () => {}, requestAnimationFrame: () => {},
    protSlots: () => [0, 1, 2, 3].map((i) => ({ click: () => clicked.push(i), matches: () => full[i] })) });
  f.prot.comp = comp;
  f.protKey(1);
  assert.equal(f.prot.pick, 1);
  f.protKey(3);
  assert.equal(f.prot.pick, 3, 'another key: that slot');
  f.protKey(3);
  assert.equal(f.prot.pick, null, 'the same key: dropped');
  assert.equal(drawn, 3, 'the slots drawn anew each time');
  // (picked empty, filled by the slot's own "+": not replaced by the next module; a full one picked stays picked)
  f.protKey(3); f.protCheck();
  assert.equal(f.prot.pick, 3);
  full[3] = true; f.protCheck();
  assert.equal(f.prot.pick, null, 'filled: the pick is used up');
  f.protKey(0); f.protCheck();
  assert.equal(f.prot.pick, 0);
  f.protKey(0);
  comp.state.needSelectSlotToMount = true;
  f.protKey(2);
  assert.deepEqual(clicked, [2]);
  assert.equal(f.prot.pick, null);
});

test('no top-level function declared twice (the parts share one scope: the later one silently replaces the earlier)', () => {
  const at = new Map();
  PRELOAD_LINES.forEach((l, i) => { const m = /^(?:async )?function\*? ?([\w$]+)\(/.exec(l); if (m) at.set(m[1], [...(at.get(m[1]) || []), whereCode(i)]); });
  assert.ok(at.size > 300, 'functions found');
  assert.deepEqual([...at].filter(([, w]) => w.length > 1).map(([n, w]) => `${n}: ${w.join(', ')}`), []);
});

// ---- 0.2.25: page logic with stand-in elements

/** An element with a place, a background and classes; parent / children as far as the tested code looks at them. */
const fakeEl = (r, bg = 'none', attrs = {}) => {
  const a = new Map(Object.entries(attrs));
  return { a, getBoundingClientRect: () => ({ left: r[0], top: r[1], width: r[2], height: r[3], right: r[0] + r[2], bottom: r[1] + r[3] }), getClientRects: () => (r[2] ? [1] : []),
    bg, style: {}, closest: () => null, hasAttribute: (n) => a.has(n), setAttribute: (n, v) => a.set(n, v), removeAttribute: (n) => a.delete(n) };
};

test('own background (030): drawn once as "cover" + darker, under the battle list only, anew for another size / setting, gone without a picture', () => {
  const G = 'radial-gradient(rgb(32, 48, 64), rgb(3, 8, 13))';
  const body = {}, drawn = [];
  // (the list in a box, in the full-screen layer with the gradient)
  const layer = Object.assign(fakeEl([0, 0, 1920, 1080], G), { parentElement: body, there: true, querySelector: () => (layer.there ? list : null), append: (c) => { c.parentElement = layer; c.isConnected = true; } });
  const small = Object.assign(fakeEl([0, 100, 1400, 900], G), { parentElement: layer });
  const list = Object.assign(fakeEl([0, 100, 1400, 900]), { parentElement: small });
  const canvas = () => { const c = { style: {}, isConnected: false, parentElement: null, setAttribute: () => {}, remove: () => { c.isConnected = false; c.parentElement = null; },
    getContext: () => ({ drawImage: (_i, ...a) => drawn.push(a), fillRect: (...a) => drawn.push(['dark', ...a]) }) }; return c; };
  const settings = { bgDim: '0.3' }, screenWatch = { prev: 'Lobby.Home' };
  const g = { window: { devicePixelRatio: 1 }, innerWidth: 1920, innerHeight: 1080, settings, screenWatch, getComputedStyle: (x) => ({ backgroundImage: x.bg }),
    document: { body, createElement: canvas, querySelector: () => list } };
  const f = preloadFns(['bgPic', 'BG_LIST', 'bgRect', 'bgPicDraw', 'bgPicPlace'], g);
  f.bgPicDraw(); f.bgPicPlace();
  assert.equal(f.bgPic.canvas, null, 'no picture');
  f.bgPic.img = { naturalWidth: 2560, naturalHeight: 1920 };
  f.bgPicDraw(); f.bgPicDraw();
  assert.deepEqual(drawn, [[0, -180, 1920, 1440], ['dark', 0, 0, 1920, 1080]], 'once, filling the window, centred');
  const c = f.bgPic.canvas;
  f.bgPicPlace();
  assert.equal(c.isConnected, false, 'not on the main menu');
  screenWatch.prev = 'Lobby.Battles.List';
  f.bgPicPlace(); f.bgPicPlace();
  assert.equal(c.parentElement, layer, 'the full-screen layer, not the smaller box');
  assert.equal(layer.style.isolation, 'isolate');
  for (const other of ['Garage', 'Lobby.Battles.List.InviteToBattle']) {
    screenWatch.prev = other; f.bgPicPlace();
    assert.equal(c.isConnected, true, 'the list is still drawn: it stays');
    layer.there = false; f.bgPicPlace();
    assert.equal(c.isConnected, false, other);
    layer.there = true;
    assert.equal(layer.style.isolation, '');
    screenWatch.prev = 'Lobby.Battles.List'; f.bgPicPlace();
    assert.equal(c.isConnected, true);
  }
  settings.bgDim = '0'; drawn.length = 0; const ver = f.bgPic.ver;
  f.bgPicDraw();
  assert.deepEqual(drawn, [[0, -180, 1920, 1440]], '"No" darker');
  assert.ok(f.bgPic.ver > ver, 'the strip draws its piece anew');
  f.bgPic.pos = { x: 0.5, y: 0, z: 1 }; drawn.length = 0;
  f.bgPicDraw(); f.bgPicDraw();
  assert.deepEqual(drawn, [[0, 0, 1920, 1440]], 'another part of it: drawn anew, once');
  f.bgPic.img = null; f.bgPicDraw();
  assert.equal(f.bgPic.canvas, null);
  assert.equal(c.isConnected, false, 'removed');
});

test('own background (030): fills the window whatever its shape, part and zoom; a picked one stays sharp enough for 4K', () => {
  const { bgRect, bgShrink } = preloadFns(['bgRect', 'bgShrink']);
  for (const [iw, ih] of [[1920, 1080], [4000, 3000], [5120, 1440], [1080, 2400], [300, 300], [8000, 500]]) {
    for (const [W, H] of [[1920, 1080], [3440, 1440], [1280, 1024]]) {
      for (const pos of [{ x: 0.5, y: 0.5, z: 1 }, { x: 0, y: 1, z: 1 }, { x: 1, y: 0, z: 2.4 }]) {
        const [x, y, w, h] = bgRect(iw, ih, W, H, pos), e = 1e-6;
        assert.ok(x <= e && y <= e && x + w >= W - e && y + h >= H - e, `${iw}x${ih} in ${W}x${H}`);
        assert.ok(Math.abs(w / h - iw / ih) < 1e-6, 'never stretched');
      }
    }
  }
  assert.equal(bgRect(1080, 2400, 1920, 1080, { x: 0.5, y: 0, z: 1 })[1] + 0, 0, 'top of a phone picture');
  const size = (w, h) => { const k = bgShrink(w, h); return [Math.round(w * k), Math.round(h * k)]; };
  assert.deepEqual(size(1920, 1080), [1920, 1080], 'never bigger');
  assert.deepEqual(size(5120, 1440), [5120, 1440], 'a very wide one keeps its height');
  assert.deepEqual(size(7680, 4320), [3840, 2160]);
  const [w, h] = size(6000, 8000);
  assert.ok(w * h <= 16.1e6 && w > 3000, `${w} x ${h}`);
});

test('the strip\'s piece of the own background (320 bgStrip): the part that lies there, none without the picture', () => {
  const drawn = [];
  const c = { style: {}, setAttribute: () => {}, remove: () => { strip.c = null; }, getContext: () => ({ drawImage: (_s, ...a) => drawn.push(a) }) };
  const strip = { style: {}, c: null, querySelector: () => strip.c, append: (x) => { strip.c = x; } };
  const bgPic = { canvas: { width: 2400, isConnected: true } };
  const { bgStrip } = preloadFns(['bgStrip'], { bgPic, innerWidth: 1920, document: { createElement: () => c } });
  bgStrip(strip, 94, 964, 388, 92);
  assert.deepEqual(drawn, [[117.5, 1205, 485, 115, 0, 0, 485, 115]], 'at 125 % Windows scaling');
  bgPic.canvas.isConnected = false;
  bgStrip(strip, 94, 964, 388, 92);
  assert.equal(strip.c, null);
});

test('main menu parts under a game layer (170 coverLook): darkened as much as the layer, hidden under a window, back to normal', () => {
  const { coverLook } = preloadFns(['coverLook'], { coverDim: 0.6 });
  const part = { style: { visibility: '', opacity: '', filter: '', pointerEvents: '' } };
  coverLook(part, 'dim');
  assert.deepEqual(part.style, { visibility: '', opacity: '', filter: 'brightness(0.40)', pointerEvents: 'none' });
  coverLook(part, 'hidden');
  assert.equal(part.style.visibility, 'hidden');
  coverLook(part, 'free');
  assert.deepEqual(part.style, { visibility: '', opacity: '', filter: '', pointerEvents: '' });
});

test('mouse jumps (235 jumpStep / jumpMove): the recorded jumps go, a hand\'s movement stays whatever its size', () => {
  const { jumpNew, jumpMove } = preloadFns(['JUMP_PART', 'JUMP_GAP', 'JUMP_BACK_MS', 'jumpNew', 'jumpStep', 'jumpMove']);
  // (samples as recorded 2026-12-10: [dx, dy, ms behind the one before]; jumpMove wants times)
  const run = (w, h, list, s = jumpNew()) => { let t = 1000; return jumpMove(s, list.map(([x, y, gap]) => [x, y, (t += gap)]), w, h); };
  // 1280x720, 1000 reports a second: the same jump twice (35 % of the width = 448), Windows' own 0,0 between them
  assert.deepEqual(run(1280, 720, [[0, 1, 0.5], [6, 0, 0.5], [5, 0, 0.7], [449, 254, 0.2], [0, 0, 0.1], [449, 254, 0], [0, 0, 0.1], [6, 1, 0.8]]), { x: 17, y: 2, n: 2 });
  // 1600x900: over the bottom edge zone only (35 % of the height = 315)
  assert.deepEqual(run(1600, 900, [[0, 1, 0.2], [0, 2, 0.3], [92, 319, 0.1], [0, 1, 0.1], [1, 1, 0.5]]), { x: 1, y: 5, n: 1 });
  // a jump that lands outside the edge zone comes straight back: both go, the hand's -1 of the way back stays
  assert.deepEqual(run(1600, 900, [[0, 1, 0.4], [0, 1, 0.3], [-312, 314, 0.3], [311, -314, 0.4], [-6, 1, 0.2]]), { x: -7, y: 3, n: 2 });
  // the way back in the next move (the jump's state is kept between moves)
  const s = jumpNew();
  assert.deepEqual(run(1600, 900, [[0, 1, 0.4], [-312, 314, 0.3]], s), { x: 0, y: 1, n: 1 });
  assert.deepEqual(run(1600, 900, [[311, -314, 0.4], [-6, 1, 0.2]], s), { x: -7, y: 1, n: 1 });
  // three in a row with the hand's samples between them
  assert.deepEqual(run(1600, 900, [[-3, 1, 0.4], [-359, 317, 0.4], [0, 1, 0.1], [-359, 316, 0.2], [-6, 1, 0.3], [-355, 316, 0.3]]), { x: -9, y: 3, n: 3 });
  // a hand's movement: after a hitch one big sample (far behind the one before), a flick with a slow mouse (8 ms apart)
  assert.equal(run(1280, 720, [[3, 0, 1], [600, 40, 40], [4, 0, 1]]), null);
  assert.equal(run(1280, 720, [[300, 10, 8], [420, 12, 8], [450, 9, 8], [380, 0, 8]]), null);
  // fast, but small against the window: 1000 reports a second, 120 px each
  assert.equal(run(1920, 1080, [[120, 5, 1], [120, 5, 1], [120, 5, 1]]), null);
  // nothing waits for a way back for long: the same way in the other direction 150 ms later is the hand's
  const late = jumpNew();
  assert.deepEqual(run(1600, 900, [[0, 1, 0.4], [-312, 314, 0.3]], late), { x: 0, y: 1, n: 1 });
  assert.equal(run(1600, 900, [[311, -314, 150]], late), null);
});

test('screenshot name (240 endShotName): battle, mode and time, also without a battle', () => {
  class FixedDate extends Date { constructor() { super(2026, 11, 6, 9, 4, 5); } }
  const name = (snap) => preloadFns(['endShotName'], { Date: FixedDate, window: { __tkNav: { matchSnap: () => snap } }, lobbyStore: () => ({}), modeShort: (m) => ({ CTF: 'CTF' }[m] || '') }).endShotName();
  assert.equal(name({ map: 'Island CTF', mapShort: 'Island', mode: 'CTF' }), 'Tanki Island CTF 2026-12-06 09-04-05');
  assert.equal(name(null), 'Tanki 2026-12-06 09-04-05');
});

test('number keys in battle creation (300 numKeyTargets): the cards in reading order, not under a window, in a battle or switched off', () => {
  const at = (x, y) => fakeEl([x, y, 200, 100]);
  // (as the page holds them; a row's cards can be a few px apart in height)
  const c = { b2: at(300, 305), a1: at(100, 100), b1: at(100, 300), a2: at(300, 104), hidden: fakeEl([0, 0, 0, 0]) };
  const run = (o = {}) => {
    const f = preloadFns(['CREATE_CARDS', 'numKeyTargets'], { settings: { numberKeys: !o.off }, garageKeyTargets: () => null, accInBattle: () => !!o.battle, innerWidth: 1920, innerHeight: o.low ? 50 : 1080,
      coverAt: () => (o.covered ? 'hidden' : 'free'), document: { querySelectorAll: (q) => (q === f0.CREATE_CARDS[o.modes ? 1 : 0] ? Object.values(c) : []), querySelector: () => null } });
    const t = f.numKeyTargets();
    return t && t.map((x) => [x.n, Object.keys(c).find((k) => c[k] === x.el)]);
  };
  const f0 = preloadFns(['CREATE_CARDS']);
  const want = [[1, 'a1'], [2, 'a2'], [3, 'b1'], [4, 'b2']];
  assert.deepEqual(run(), want);
  assert.deepEqual(run({ modes: true }), want, 'the game mode cards too');
  for (const o of [{ off: true }, { battle: true }, { covered: true }, { low: true }]) assert.equal(run(o), null, JSON.stringify(o));
});

test('battle list strip (320 ownCopies): match history and garage in front of friends, one alone right before friends', () => {
  const run = (own) => {
    const li = (cls) => {
      const a = new Map(), icon = { style: {}, mask: 'url(old)', hasAttribute: () => false };
      const l = { cls, icon, a, dot: true, setAttribute: (n, v) => a.set(n, v), closest: () => l,
        querySelectorAll: (q) => (q === 'img' ? (l.dot ? [{ remove: () => { l.dot = false; } }] : []) : [icon]) };
      return l;
    };
    const row = ['newsButton', 'chatButton'].map(li);
    const { ownCopies } = preloadFns(['footMask', 'ownCopies'], { getComputedStyle: (x) => ({ maskImage: x.mask }) });
    ownCopies({ querySelector: (q) => row.find((l) => q.endsWith(l.cls)) }, own);
    return row.map((l) => [l.a.get('data-tk-lfown') || null, l.icon.style.maskImage || null, l.dot]);
  };
  const H = { id: 'history', pic: () => 'h.svg', size: '100%' }, G = { id: 'garage', pic: () => 'g.svg', size: '145%' };
  assert.deepEqual(run([H, G]), [['history', 'url("h.svg")', false], ['garage', 'url("g.svg")', false]]);
  assert.deepEqual(run([G]), [[null, null, true], ['garage', 'url("g.svg")', false]]);
  assert.deepEqual(run([H]), [[null, null, true], ['history', 'url("h.svg")', false]], 'no gap where the garage was');
  assert.deepEqual(run([]).map((x) => x[0]), [null, null]);
  assert.deepEqual(run([{ ...G, pic: () => { throw new Error('no patch'); } }]).map((x) => x[0]), [null, null], 'no picture: the button stays out');
});

test('end screen (240 endBodies): the game\'s one table body as team, gap, team; a deathmatch, other tables and the switch off as they are', () => {
  const hud = {}, settings = {};
  vm.runInNewContext(block('hud.endBodies =', 'hud.endBodies =', '};'), { hud, settings });
  const row = (id) => ({ props: { id } }), gap = row('teamRowSpace');
  const body = (rows) => ({ type: 'tbody', key: null, props: { className: 'x', children: rows } });
  const ids = (b) => b.props.children.map((r) => r.props.id);
  const el = body([row('a1'), row('a2'), gap, row('b1')]), out = hud.endBodies(el);
  assert.deepStrictEqual([...out].map(ids).map((x) => [...x]), [['a1', 'a2'], ['teamRowSpace'], ['b1']]);
  assert.ok([...out].every((b) => b.type === 'tbody' && b.props.className === 'x'), 'the body\'s own look stays');
  assert.strictEqual(new Set([...out].map((b) => b.key)).size, 3, 'own keys');
  assert.strictEqual(el.props.children.length, 4, 'the game\'s own element untouched');
  for (const rows of [[row('a'), row('b')], [gap, row('b')], [row('a'), gap], [], undefined, row('a')]) assert.strictEqual(hud.endBodies(body(rows)), null);
  assert.strictEqual(hud.endBodies(null), null);
  settings.endScreen = false;
  assert.strictEqual(hud.endBodies(el), null);
});

test('battle list columns (210 fitTexts): cut like before, all rows measured together', () => {
  // (a made-up browser: 10 px a letter; a width asked for after a text was changed = the list laid out again)
  let dirty = false, layouts = 0;
  const ask = (v) => { if (dirty) { layouts++; dirty = false; } return v; };
  const cell = (full, avail) => {
    let txt = '';
    const inner = { get textContent() { return txt; }, set textContent(t) { txt = t; dirty = true; }, get offsetWidth() { return ask(txt.length * 10); } };
    return { _full: full, parentElement: { get clientWidth() { return ask(avail + 8); } }, firstElementChild: inner };
  };
  const { fitTexts } = preloadFns(['fitTexts'], { getComputedStyle: () => ({ paddingLeft: '4px', paddingRight: '4px' }) });
  const names = ['Sandbox', 'Highland Pass', 'Desert Strike at Night', '', 'Rio'];
  const rows = Array.from({ length: 60 }, (x, i) => cell(names[i % 5], 100));
  fitTexts(rows);
  assert.deepStrictEqual(rows.slice(0, 5).map((r) => r.firstElementChild.textContent), ['Sandbox', 'Highland…', 'Desert St…', '', 'Rio']);
  assert.deepStrictEqual(rows.slice(0, 5).map((r) => r._fit), ['Sandbox', 'Highland…', 'Desert St…', '', 'Rio']);
  assert.ok(layouts <= 8, layouts + ' layouts for 60 rows');
  // (nothing changed: nothing written; a hidden cell keeps the whole name; one that scrolls under the mouse is left alone)
  layouts = 0; dirty = false;
  fitTexts(rows);
  assert.ok(!dirty && !layouts);
  const hidden = cell('Highland Pass', 0), moving = Object.assign(cell('Highland Pass', 100), { _tick: {} });
  fitTexts([hidden, moving]);
  assert.strictEqual(hidden._fit, 'Highland Pass');
  assert.strictEqual(moving._fit, undefined);
});

test('perf (015 perfStep): an error stays in its step, the slow ones are named in a battle', () => {
  let now = 0;
  const warned = [];
  const { PERF, perfStep } = preloadFns(['PERF', 'perfStep'], { performance: { now: () => now }, hud: { warn: (w) => warned.push(w) } });
  perfStep('lobby', () => { now += 30; });
  assert.strictEqual(PERF.frameSteps.length, 0, 'only in a battle');
  PERF.battle = {};
  perfStep('quick', () => { now += 0.4; });
  perfStep('columns', () => { now += 12; });
  perfStep('broken', () => { now += 3; throw new Error('x'); });
  assert.strictEqual(JSON.stringify(PERF.frameSteps), '[["columns",12],["broken",3]]');
  assert.deepStrictEqual(warned, ['broken']);
});

test('end screen and history share places, including tied scores and players who left', () => {
  const { matchPlacing } = preloadFns(['kNum', 'matchPlacing']);
  const me = { me: true, team: 'TEAM_B', score: 100 };
  const players = [me, { team: 'TEAM_B', score: 100 }, { team: 'TEAM_B', score: 230 }, { team: 'TEAM_A', score: 180 },
    { team: 'TEAM_B', score: 130, online: false }, { team: 'TEAM_B', score: 150, gone: true }];
  assert.deepEqual({ ...matchPlacing(players, me, true) }, { place: 2, of: 3 });
  assert.deepEqual({ ...matchPlacing(players, me, false) }, { place: 3, of: 4 });
});

test('end screen: a failed manual save allows a retry, undo waits for confirmation and duplicate clicks are ignored', async () => {
  const round = { key: 'first', on: false }, endKeepSeen = new Set([round.key]), calls = [], notices = [];
  let answer;
  const { endKeepChange } = preloadFns(['endKeepChange'], { endKeepSeen, toast: text => notices.push(text),
    ipcRenderer: { invoke: (channel, key, action) => { calls.push([key, action]); return new Promise(resolve => { answer = resolve; }); } } });
  const save = endKeepChange(round);
  await endKeepChange(round);
  assert.equal(round.busy, true);
  answer('gone'); await save;
  assert.equal(round.on, false);
  assert.equal(endKeepSeen.has(round.key), false);
  const retry = endKeepChange(round);
  answer('later'); await retry;
  assert.equal(round.on, true);
  assert.equal(endKeepSeen.has(round.key), true);
  const undo = endKeepChange(round);
  answer('gone'); await undo;
  assert.equal(round.on, true);
  const again = endKeepChange(round);
  answer('waits'); await again;
  assert.equal(round.on, false);
  assert.equal(notices.length, 2);
  assert.deepEqual(calls, ['keep', 'keep', 'undo', 'undo'].map(action => ['first', action]));
});

test('end screen (240 endFit): the rows each team shows, a smaller one lends its room, never fewer than 4 in all', () => {
  const END_ROW = 2.8125, em = 16;
  let endShot = true, foot = 0, keep = false;
  const fit = (innerHeight, ...teams) => {
    const { endFit } = preloadFns(['LEGACY_TAB_ROWS', 'legacyTabShare', 'END_ROW', 'SHOT_SIZE', 'endFit'], { innerHeight, settings: { endShot }, getComputedStyle: () => ({ fontSize: em + 'px' }) });
    const bodies = teams.map((n) => {
      const v = {};
      return { v, n, toggleAttribute(k, on) { v[k] = on; }, rows: [...Array(n).fill({ id: '' }), { id: 'rowSpace' }], offsetHeight: n * END_ROW * em, style: { getPropertyValue: (k) => v[k] || '', setProperty: (k, x) => { v[k] = x; } } };
    });
    const rows = bodies.reduce((h, b) => h + b.offsetHeight, 0);
    const ownerDocument = { querySelector: q => q === '[data-tk-mystats]' ? { offsetHeight: foot } : keep };
    endFit({ ownerDocument, querySelectorAll: () => bodies, offsetHeight: 150 + rows, getBoundingClientRect: () => ({ top: 80 }) });
    for (const b of bodies) if (b.n) assert.strictEqual(b.v['data-tk-all'], Number(b.v['--tk-endshow']) >= b.n, 'a bar only when some are out of view');
    return bodies.map((b) => b.v['--tk-endshow'] && Number(b.v['--tk-endshow']));
  };
  const room = Math.floor((1080 * 0.52) / (END_ROW * em)); // (12 at 1080)
  assert.strictEqual(room, 12);
  assert.deepStrictEqual(fit(1080, 20, 20), [6, 6]);
  const [a, b] = fit(1080, 3, 20);
  assert.ok(a >= 3 && b > 6 && a + b <= room, `3 v 20: ${a} and ${b}`);
  assert.deepStrictEqual(fit(1080, 4, 3), [4, 3]);
  assert.deepStrictEqual(fit(1080, 30), [room], 'a deathmatch: one list');
  assert.strictEqual(fit(300, 20, 20).reduce((x, y) => x + y), 4, 'a tiny window');
  assert.deepStrictEqual(fit(1080, 0, 5).map((x) => !!x), [false, true], 'a team without players');
  // (a low window: the screenshot button under the panel keeps its room)
  const sum = (l) => l.reduce((x, y) => x + y);
  const withShot = sum(fit(640, 20, 20));
  endShot = false;
  assert.ok(withShot < sum(fit(640, 20, 20)), 'fewer rows with the button');
  keep = true;
  assert.equal(sum(fit(640, 20, 20)), withShot, 'Save replay also needs space without a screenshot button');
  foot = 134;
  assert.ok(sum(fit(640, 20, 20)) < withShot, 'a wrapped footer needs more room');
  assert.deepStrictEqual(fit(1080, 20, 20), [6, 6]);
  preloadFns(['LEGACY_TAB_ROWS', 'END_ROW', 'endFit']).endFit(null); // (no end screen: nothing)
});

test('end screen (240 endShotPlace): the button under the panel and its footer, right edges in line, never out of the window', () => {
  const place = ({ foot = 62, bottom = 500, innerHeight = 1080, look = null, chat = '' } = {}) => {
    const { endShotPlace } = preloadFns(['SHOT_SIZE', 'endShotPlace'], { hud: {}, innerHeight, shotCard: null, endUnderChat: () => chat, document: { querySelector: (q) => (foot && q === '[data-tk-mystats]' ? { offsetHeight: foot } : null) } });
    const b = { style: { fontSize: '16px' } };
    endShotPlace({ getBoundingClientRect: () => ({ right: 1200, bottom, width: 1100 }) }, b, look);
    return b.style;
  };
  const size = 2.6 * 16, at = place();
  assert.ok(Math.abs(parseFloat(at.left) + size - 1200) <= 0.5);
  assert.strictEqual(at.top, `${Math.round(500 + 62 + 9.6)}px`);
  assert.strictEqual(place({ foot: 0 }).top, `${Math.round(500 + 9.6)}px`, 'no stats: right under the table');
  assert.ok(parseFloat(place({ bottom: 1040 }).top) + size <= 1080, 'a full window');
  assert.strictEqual(place({ look: { opacity: '0.4', filter: '' } }).opacity, '0.4', 'fades with the panel');
  assert.strictEqual(place({ chat: 'inset(1px)' }).clipPath, 'inset(1px)', 'under the chat log');
});

test('end screen keeps Save replay on the right while the screenshot expands to the left', () => {
  const keep = { offsetWidth: 120, style: { fontSize: '16px' } };
  const b = { style: { fontSize: '16px' } };
  const card = { isConnected: true, offsetWidth: 260, offsetHeight: 58, style: {} };
  const els = { '[data-tk-mystats]': { offsetHeight: 62 }, '[data-tk-endkeep]': keep };
  const { endShotPlace } = preloadFns(['SHOT_SIZE', 'endShotPlace'], { hud: {}, innerWidth: 1280, innerHeight: 1080,
    shotCard: { el: card }, endUnderChat: () => '', document: { querySelector: q => els[q] || null } });
  const table = { getBoundingClientRect: () => ({ right: 1200, bottom: 500, width: 1100 }) };
  endShotPlace(table, b);
  assert.equal(keep.style.left, '1080px');
  assert.equal(keep.style.top, b.style.top);
  assert.equal(b.style.left, Math.round(1080 - 9.6 - 41.6) + 'px');
  assert.ok(Math.abs(1280 - parseFloat(card.style.right) - (1080 - 9.6)) < 0.01);
  keep.offsetWidth = 140;
  endShotPlace(table, null);
  assert.equal(keep.style.left, '1060px', 'screenshots off, replay label changed');
});
test('I on the battle list (330): Invite friends clicked only when the game didn\'t take the key', () => {
  const play = ({ after = 'Lobby.Battles.List', screen = 'Lobby.Battles.List', key = {}, focus = null, usable = true, panel = null, back = false, replaced = false } = {}) => {
    let on = null, now = screen, clicks = 0, wait = null, copied = 0;
    const screenWatch = { input: 1 };
    let button = { click: () => { clicks++; } };
    const log = [];
    vm.runInNewContext(block('window.addEventListener(', "e.code !== 'KeyI'", '}, true);'), {
      window: { addEventListener: (_, f) => { on = f; } }, document: { activeElement: focus }, shortcutFocus: () => focus, keyWait: null, panel, editLayer: null,
      screenWatch, inviteTarget: () => ({ el: button }), copyLinkUsable: () => usable, hud: { warn: (w, e) => { throw e; } },
      battleListCopy: () => { copied++; assert.equal(now, 'Lobby.Battles.List'); },
      lobbyStore: () => ({}), gameScreen: () => now, ipcRenderer: { send: (ch, t) => log.push(t) }, setTimeout: (f) => { wait = f; },
    });
    on({ code: 'KeyI', ...key });
    assert.equal(copied, wait ? 1 : 0, 'capture once before the key reaches the game, only for a usable invitation');
    if (back) screenWatch.input++;
    if (replaced) button = { ...button };
    now = after;
    if (wait) wait();
    return [clicks, log.length];
  };
  assert.deepStrictEqual(play(), [1, 1], 'the game missed it');
  assert.deepStrictEqual(play({ back: true }), [0, 0], 'Back already closed Invitations before the retry');
  assert.deepStrictEqual(play({ replaced: true }), [0, 0], 'old shortcut cannot click a replacement button');
  assert.deepStrictEqual(play({ after: 'Lobby.Other' }), [0, 0], 'the game took it');
  assert.deepStrictEqual(play({ screen: 'Lobby.Home', after: 'Lobby.Home' }), [0, 0], 'another screen');
  assert.deepStrictEqual(play({ key: { ctrlKey: true } }), [0, 0], 'Ctrl+I');
  assert.deepStrictEqual(play({ key: { repeat: true } }), [0, 0], 'held');
  assert.deepStrictEqual(play({ focus: { tagName: 'INPUT' } }), [0, 0], 'typing');
  assert.deepStrictEqual(play({ panel: {} }), [0, 0], 'F8 open');
  assert.deepStrictEqual(play({ usable: false }), [0, 0], 'the button greyed or covered');
});

test('lobby clan return respects a second Back and drops an abandoned clan request', () => {
  const run = () => {
    const calls = [], frames = [], hud = { _footRet: { kind: 'clan', at: Date.now() } };
    const store = { screen: 'Lobby.Battles.List', cas: a => calls.push(a) };
    const screenWatch = { input: 1 };
    const { clanWatch } = preloadFns(['clanWatch'], {
      hud, screenWatch, lobbyStore: () => store, gameScreen: s => s.screen,
      window: { __tkNav: { list: () => 'list' } }, requestAnimationFrame: f => frames.push(f),
    });
    clanWatch();
    return { calls, screenWatch, step(name) { store.screen = name; frames.shift()?.(); } };
  };
  const automatic = run();
  automatic.step('Lobby.Clans.Info');
  automatic.step('Lobby.Battles.List');
  automatic.step('Lobby.Home');
  assert.deepEqual(automatic.calls, ['list']);
  const manual = run();
  manual.step('Lobby.Clans.Members');
  manual.step('Lobby.Battles.List');
  manual.screenWatch.input++;
  manual.step('Lobby.Home');
  assert.deepEqual(manual.calls, []);
  const abandoned = run();
  abandoned.step('Lobby.Battles.List');
  abandoned.step('Lobby.Home');
  abandoned.step('Lobby.Clans.Info');
  abandoned.step('Lobby.Home');
  assert.deepEqual(abandoned.calls, []);
});

test('a late fallback clan button load cannot open a clan after leaving the list', () => {
  const calls = [], timers = [], hud = {}, store = { screen:'Lobby.Battles.List' };
  let ready = false;
  const clan = { load() {}, loaded:() => ready, open:() => calls.push('clan') };
  const { footFromList } = preloadFns(['footFromList', 'footRun', 'clanWatch'], {
    hud, lobbyStore:() => store, gameScreen:s => s.screen, requestAnimationFrame() {},
    setTimeout:fn => timers.push(fn), window:{ __tkNav:{}, __tkFooter:{ 3:clan },
      __tkFooterF:{ loadData:'load', isLoaded:'loaded', onClick:'open' } },
  });
  footFromList(3);
  store.screen = 'Lobby.Home';
  ready = true;
  timers.shift()();
  assert.deepEqual(calls, []);
  store.screen = 'Lobby.Battles.List';
  footFromList(3);
  assert.deepEqual(calls, ['clan']);
});

test('clan return waits for a dropped list and never asks the game to pop the battle', () => {
  const run = (loaded = false) => {
    const visit = {}, hud = { _blClan: visit }, calls = [], timers = [];
    const store = { loaded, screen: 'Lobby.Clans.Info', playing: true, current: {}, cas(action) {
      calls.push(action);
      this.screen = 'Lobby.Battles.List';
      this.current = {};
      hud._blClan = null;
      hud._blOn = true;
    } };
    const nav = { inBattle: s => s.playing, loaded: s => s.loaded, request: () => calls.push('request'),
      list: history => history === false ? 'list' : 'push', back: () => 'resume battle' };
    let now = 0;
    const { blReturnFromClan } = preloadFns(['blReturnFromClan', 'blLoaded', 'backFromPanel'], {
      hud, window: { __tkNav: nav }, gameScreen: s => s.screen, endScreenUp: () => false,
      lobbyStore: () => store.replaced ? {} : store, screenNow: s => s.current,
      Date: { now: () => now }, setTimeout: fn => timers.push(fn), ipcRenderer: { send() {} },
      document: { getElementById: () => null, querySelector: () => null }, toast: () => calls.push('toast'),
    });
    blReturnFromClan(visit, store);
    return { calls, hud, store, visit, tick: (ms = 100) => { now += ms; timers.shift()(); } };
  };
  const wait = run();
  wait.tick();
  assert.deepEqual(wait.calls, ['request']);
  wait.store.loaded = true;
  wait.tick();
  assert.deepEqual(wait.calls, ['request', 'list']);
  wait.store.loaded = false;
  wait.tick(1000);
  assert.deepEqual(wait.calls, ['request', 'list', 'request'], 'a second unload after mounting needs its own request');
  for (const change of [r => r.store.playing = false, r => r.store.screen = 'Battle',
    r => r.hud._blClan = {}, r => r.hud._accBusy = true, r => r.store.replaced = true]) {
    const r = run();
    change(r);
    r.store.loaded = true;
    r.tick();
    assert.deepEqual(r.calls, ['request']);
  }
  const timeout = run();
  timeout.tick(10000);
  assert.deepEqual(timeout.calls, ['request', 'toast']);
  assert.equal(timeout.visit.pending, false);
  const late = run(true);
  late.store.loaded = false;
  late.tick(1000);
  assert.deepEqual(late.calls, ['list', 'request']);
  for (const change of [r => r.store.current = {}, r => r.hud._blClan = {}, r => r.store.replaced = true]) {
    const r = run(true);
    r.store.loaded = false;
    change(r);
    r.tick(1000);
    assert.deepEqual(r.calls, ['list'], 'a previous visit must not reload another list');
  }
});

test('Esc from Friends restores a missing battle card only on the same live list', () => {
  function back({ selected, gone, changed, input, screen = 'Lobby.Battles.List', inBattle = true } = {}) {
    const actions = [], later = [];
    const screenWatch = { input: 1 };
    let loaded = false;
    const store = { cas: a => actions.push(a) };
    const nav = { back: () => 'back', loaded: () => loaded, hasBattle: () => !gone, allBattles: () => [{ battle: 1 }, { battle: 2 }],
      selected: (_, id) => id === selected, select: id => id };
    const copy = { shadowRoot: { firstElementChild: { _tkSelection: { store, id: 1 } } } };
    const { backFromPanel } = preloadFns(['backFromPanel'], {
      document: { getElementById: () => copy }, lobbyStore: () => changed ? {} : store,
      accInBattle: () => inBattle, gameScreen: () => screen, setTimeout: fn => later.push(fn),
      blRevealSelected: () => actions.push('reveal'), screenWatch, performance,
    });
    backFromPanel(store, nav);
    later.shift()();
    assert.deepEqual(actions, ['back']);
    loaded = true;
    if (input) screenWatch.input++;
    later.forEach(fn => fn());
    return actions;
  }
  assert.deepEqual(back(), ['back', 1, 'reveal']);
  for (const opts of [{ selected: 1 }, { selected: 2 }, { input: true }, { gone: true }, { changed: true }, { inBattle: false }, { screen: 'Battle' }]) {
    assert.deepEqual(back(opts), ['back']);
  }
});

test('Invite friends: only the invitation half of the battle preview captures the list, never a direct pause invitation', () => {
  let click;
  const list = {}, copies = [];
  const hud = { _blOn: true, warn: (_, err) => { throw err; } };
  const settings = { settingsOverlay: true };
  const document = { querySelector: () => list, addEventListener(type, fn, capture) {
    assert.equal(type, 'click');
    assert.ok(capture);
    click = fn;
  } };
  let lobby = 0;
  const { battleListCopy } = preloadFns(['battleListCopy'], { hud, settings, document,
    menuCopyOnHome: () => { lobby++; }, menuCopyTake: (...args) => copies.push(args) });
  vm.runInNewContext(block('document.addEventListener(', 'BattleInfoComponentStyle-invite > :last-child', '}, true);'),
    { document, hud, battleListCopy });
  const target = { closest: selector => selector === '.BattleInfoComponentStyle-invite > :last-child:not(:first-child)' ? target : null };
  click({ target: { closest: () => false } });
  assert.equal(copies.length, 0);
  click({ target });
  assert.deepEqual(copies, [['battleList', list]]);
  hud._blOn = false;
  click({ target });
  battleListCopy();
  assert.equal(lobby, 1, 'a remapped Friends key can open the lobby list without an F press');
  hud._blOn = true;
  settings.settingsOverlay = false;
  click({ target });
  assert.equal(copies.length, 1);
});
