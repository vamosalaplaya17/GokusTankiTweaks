/*
 * Replays, stage 1 (0.3.1): the page's recorder (185-replay-record.js, run by replay-harness.js with made-up packets), the file format and the
 * store (src/replays.js), main.js around them. No recorded battle in here: those hold real players' names.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { recorder, BATTLE, play, threeRounds } = require('./replay-harness.js');
const { preloadFns } = require('./preload-fns.js');
const { load } = require('./sandbox.js');
const { gameScript } = require('./game-script.js');
const R = require('../../src/replays.js');

const ID = '2aaaaabafef60001', HEX = ID, TANK = '0000000000001234', GUN = 'ffffffff80000001';
const MOVE_IN = '513e03aef8d44344', MOVE_OUT = '44eb92059fda7def', LOADED = '19368b1c6aca5814', CHAT_OUT = '1af76983e46c3024', KILL = '30a02c532861ceb5', SHOT = '1ab8318fd78220d7';
const bytes = (...x) => Buffer.concat(x.map((y) => (typeof y === 'string' ? Buffer.from(y, 'hex') : Buffer.from(y))));
const KEY = `${HEX}-1700000000000`, KEY2 = `${HEX}-1700000100000`;

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tk-replay-'));
function shelf(dir, over = {}) {
  const hist = new Map([[KEY, { key: KEY, map: 'Sandbox' }], [KEY2, { key: KEY2 }]]), logs = [];
  return { hist, logs, ...R.store({ dir: () => dir, log: (...a) => logs.push(a.join(' ')), entry: (k) => hist.get(k) || null, limit: () => 0, ...over }) };
}
const files = (dir) => { try { return fs.readdirSync(dir).sort(); } catch { return []; } };

test('a stopped recording warns once and sends only the close marker before recording the next round', () => {
  const { rec, sent, sec } = play();
  const battle = {};
  rec.open(battle, ID);
  rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 5 };
  sec(5);
  assert.ok(sent[0].first);
  for (let i = 0; i < 2; i++) rec.heard['tk:replay-failed'](null, KEY, 'full', true);
  assert.equal(rec.toasts.length, 1);
  assert.match(rec.toasts[0], /Disk full/);
  assert.ok(rec.recKeys.has(KEY));
  const n = sent.length;
  rec.packetIn(battle, bytes('ffeeddcc'));
  sec(6);
  assert.equal(sent.length, n);
  rec.hud._match = { key: KEY2, id: HEX, start: 12 };
  sec(5);
  assert.deepEqual([sent[n].key, sent[n].over, sent[n].bytes.length], [KEY, true, 0]);
  assert.equal(sent[n + 1].key, KEY2);
  assert.ok(sent[n + 1].first && sent[n + 1].bytes.length);
  rec.heard['tk:replay-failed'](null, KEY2, 'write', false);
  assert.ok(!rec.recKeys.has(KEY2));
});

test('recorder: a battle from joining on; the session hash, chat and anything else sent to the battle itself stay out; other connections too', () => {
  const { rec, sent, sec, file } = play();
  const lobby = {}, battle = {};
  rec.open(lobby, '0000000000000777');
  rec.packetIn(lobby, bytes('00112233'));
  rec.packetOut(lobby, bytes('0000000000000777', LOADED, [1, 2, 3]));
  assert.equal(rec.REC.cur, null, 'the lobby is no battle');
  rec.open(battle, ID);
  rec.packetIn(battle, bytes([7, 7], BATTLE, [1]), [{ obj: ID, method: '2ca2091458b7b000', at: 2 }], 11, [0xff, 0xe0]);
  rec.packetOut(battle, bytes(ID, LOADED, [0, 0, 0, 1]), 1, [0x80]);
  sec(3);
  assert.equal(sent.length, 0, 'nothing is sent before the match history knows the battle');
  rec.hud._match = { key: KEY, id: HEX, start: 5, result: null };
  sec();
  rec.packetOut(battle, bytes(ID, CHAT_OUT, Buffer.from('hello')));
  rec.packetOut(battle, bytes(TANK, MOVE_OUT, [1, 1]));
  rec.packetOut(battle, bytes(GUN, SHOT, [2, 2]));
  rec.packetIn(battle, bytes('0102030405060708'), [{ obj: TANK, method: MOVE_IN, at: 1 }, { obj: TANK, method: KILL, at: 5 }]);
  rec.hud._match = null;
  sec();
  const l = file(KEY), hex = (x) => Buffer.from(x.data).toString('hex');
  assert.equal(hex(l[0]), `03${'00'.repeat(32)}${ID}`, 'the first packet without the session hash');
  assert.ok(!Buffer.concat(sent.map((d) => Buffer.from(d.bytes))).includes(Buffer.alloc(8, 0xaa)));
  assert.deepEqual(l.filter((x) => x.kind === 1).slice(1).map((x) => hex(x).slice(16, 32)), [LOADED, MOVE_OUT, SHOT]);
  const inn = l.filter((x) => x.kind === 0);
  assert.equal(hex(inn[0]), bytes([7, 7], BATTLE, [1]).toString('hex'));
  assert.deepEqual([inn[0].bits, Buffer.from(inn[0].map).toString('hex')], [11, 'ffe0']);
  assert.equal(hex(inn[1]), '0102030405060708');
  assert.deepEqual(l.filter((x) => x.kind === 2).map((x) => [x.obj, x.method, x.at]), [[ID, '2ca2091458b7b000', 2], [TANK, KILL, 5]], 'what isn\'t movement is listed');
  assert.deepEqual([sent[0].first, sent[0].from, sent.at(-1).over], [true, 5, true]);
  assert.equal(sent.filter((d) => d.first).length, 1);
});

test('recorder: the round ends 10 s after its results; the next round\'s file starts with what built the battle, without the movement before', () => {
  const { rec, sent, sec, file } = play();
  const battle = {}, move = (n) => rec.packetIn(battle, bytes([0xee, n]), [{ obj: TANK, method: MOVE_IN, at: 0 }]), big = (n) => rec.packetIn(battle, bytes([0xcc, n]), [{ obj: TANK, method: KILL, at: 0 }]);
  rec.open(battle, ID);
  rec.packetIn(battle, bytes(BATTLE), [{ obj: ID, method: '2ca2091458b7b000', at: 0 }]);
  const m = rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
  sec(2); move(1); big(1);
  // (a movement first, then something else in the same packet, sent something in between: the packet counts as a whole)
  rec.packetIn(battle, bytes([0xdd, 1]), [{ obj: TANK, method: MOVE_IN, at: 0 }, { obj: TANK, method: KILL, at: 1 }]);
  m.result = 'win';
  sec(5); move(2); big(2); // (on the results)
  assert.ok(!sent.some((d) => d.over));
  sec(8);
  assert.equal(sent.filter((d) => d.over).length, 1);
  move(3); big(3); // (after that: not in the first file any more, the second one has it)
  sec(10);
  rec.hud._match = { key: KEY2, id: HEX, start: 2, result: null };
  sec(); move(4); sec(6);
  rec.hud._match = null; sec(20);
  const seen = (k) => file(k).filter((x) => x.kind === 0).map((x) => Buffer.from(x.data).toString('hex')).slice(1);
  assert.deepEqual(seen(KEY), ['ee01', 'cc01', 'dd01', 'ee02', 'cc02']);
  assert.deepEqual(seen(KEY2), ['cc01', 'dd01', 'ee02', 'cc02', 'ee03', 'cc03', 'ee04'], 'movement only from the results on');
  const ms = file(KEY2).map((x) => x.ms);
  assert.ok(ms.every((x, i) => !i || x >= ms[i - 1]), 'times go on');
  assert.equal(rec.REC.cur, null, 'out of the battle: nothing is held any more');
});

test('recorder: Continue splits at the actual start packet regardless of the history poll or results timeout', () => {
  const finish = '5d96382b26309b29', start = '78da1f38696374f4';
  for (const delay of [2, 30]) {
    const { rec, sent, sec, file } = play();
    const battle = {};
    const command = method => rec.packetIn(battle, bytes(ID, method), [{ obj: ID, method, at: 16 }]);
    rec.open(battle, ID);
    rec.packetIn(battle, bytes(BATTLE));
    const m = rec.hud._match = { key: KEY, id: HEX, start: 5, result: null };
    sec(6);
    command(finish);
    m.result = 'win';
    sec(delay);
    rec.clock.now += 125;
    const when = rec.clock.now;
    command(start);
    command(MOVE_IN);
    rec.hud._match = { key: KEY2, id: HEX, start: 1.7e12 + when + 875, result: null };
    sec(6);
    rec.hud._match = null;
    sec();
    const active = sent.find(d => d.key === KEY2);
    assert.equal(active.from, 1.7e12 + when);
    assert.ok(sent.filter(d => d.key === KEY).every(d => d.end < active.from));
    assert.deepEqual(file(KEY).filter(x => x.kind === 2).map(x => x.method), [finish]);
    assert.deepEqual(file(KEY2).filter(x => x.kind === 2).map(x => x.method), [finish, start]);
    assert.equal(file(KEY2).filter(x => x.kind === 0 && x.ms === active.from - active.at).length, 2);
  }
});

test('Continue round trip: record three rounds, save, reopen and index only each round’s own events', t => {
  const { tape } = require('../../src/replay-tape');
  const { keys, hist, sent } = threeRounds();
  const dir = tmp(), store = shelf(dir, { entry: key => hist.get(key) });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const data of sent) assert.equal(store.data(1, data, {}), true);
  assert.deepEqual(files(dir), keys.map(k => k + '.tkreplay'));
  for (const [i, key] of keys.entries()) {
    const file = R.read(fs.readFileSync(path.join(dir, key + '.tkreplay')));
    assert.equal(file.cut, false);
    const replay = tape(R.records(file.raw), file.meta);
    assert.equal(replay.adaptive, true);
    assert.deepEqual(replay.placing, { place: i + 1, of: 4 });
    assert.equal(replay.my.dealt, 100 + i);
    assert.deepEqual(Array.from(replay.kills.ms, ms => ms - replay.from), [1000, 2000, 3000].slice(0, i + 1));
    assert.deepEqual(Array.from(replay.marks.ms, ms => ms - replay.from), [127000 + i * 1000]);
  }
});
test('opening a replay prepares the selected build and transfers the complete tape, including a later round', async t => {
  const { loadReplay } = require('../../src/replay-load');
  const { tape } = require('../../src/replay-tape');
  const { keys, hist, sent } = threeRounds();
  const dir = tmp(), store = shelf(dir, { entry: key => hist.get(key) });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const script = 'main.01e07fd1.js', logs = [], warmed = [];
  for (const data of sent) store.data(1, data, { script });
  const read = b => loadReplay(b, name => warmed.push(name), msg => logs.push(msg));
  const bytes = fs.readFileSync(path.join(dir, keys[2] + '.tkreplay'));
  const file = R.read(bytes);
  const result = await read(bytes);
  assert.deepEqual(result.meta, file.meta);
  assert.deepEqual(result.tape, tape(R.records(file.raw), file.meta));
  assert.deepEqual(warmed, [script]);
  const invalid = Buffer.from(bytes);
  invalid[8]++;
  await assert.rejects(read(invalid), /another version/);
  await assert.rejects(read(bytes.subarray(0, 3)), /not a replay/);
  assert.deepEqual(warmed, [script]);
  assert.deepEqual(logs, [], 'worker healthy, no main-thread fallback');
  const noWarm = await loadReplay(bytes, () => { throw Error('cache failed'); }, msg => logs.push(msg));
  assert.deepEqual(noWarm, result, 'an unavailable cache must not stop playback');
  assert.deepEqual(logs, ['replay: could not prepare the game in advance']);
});

test('Continue keeps history and recording aligned through missing results polls and an empty roster', () => {
  const { rec, sent, sec } = play(), battle = {}, saved = [];
  const snap = { battle: { lo: 0xfef60001 | 0, hi: 0x2aaaaaba }, players: [{ id: 1, me: true }], done: false };
  const { matchTick } = preloadFns(['matchTick', 'longHex'], {
    settings: {}, hud: rec.hud, lobbyStore: () => ({}), Date: { now: () => 1.7e12 + rec.clock.now },
    window: { __tkNav: { inBattle: () => true, matchSnap: () => snap } },
    keptBattle: () => null, histPut: e => saved.push(e.key), matchFill() {}, matchResult: () => 'win',
  });
  const tick = () => { matchTick(); sec(); };
  const command = method => rec.packetIn(battle, bytes(ID, method), [{ obj: ID, method, at: 16 }]);
  rec.open(battle, ID);
  rec.packetIn(battle, bytes(BATTLE));
  tick();
  const first = rec.hud._match.key;
  rec.clock.now += 13000;
  tick();
  command('5d96382b26309b29');
  rec.clock.now += 30000;
  command('78da1f38696374f4');
  tick();
  const second = rec.hud._match.key;
  assert.notEqual(second, first);
  assert.deepEqual(saved, [first]);
  command('5d96382b26309b29');
  snap.done = true;
  tick();
  snap.players = [];
  tick();
  assert.equal(rec.hud._match.key, second);
  rec.hud._match = null;
  sec(20);
  assert.ok(rec.REC.cur);
  snap.players = [{ id: 1, me: true }];
  tick();
  assert.equal(rec.REC.cur.key, null, 'the results alone do not open a new file');
  rec.clock.now += 12000;
  command('78da1f38696374f4');
  snap.done = false;
  tick();
  const third = rec.hud._match.key;
  assert.deepEqual(saved, [first, second]);
  assert.equal(new Set([first, second, third]).size, 3);
  assert.deepEqual(sent.filter(d => d.first).map(d => d.key), [first, second, third]);
});

test('recorder: what the game sends while it reads a packet comes after it, the packet keeps all its commands', () => {
  const { rec, sec, file } = play();
  const battle = {}, F = rec.window.__tkRec;
  rec.open(battle, ID);
  rec.packetIn(battle, bytes(BATTLE), [{ obj: ID, method: KILL, at: 0 }]);
  const real = rec.hud.recCommand;
  let n = 0;
  rec.hud.recCommand = (...a) => { real(...a); if (!n++) rec.packetOut(battle, bytes(ID, LOADED, [0, 0, 0, 1])); };
  rec.packetIn(battle, bytes([5, 5, 5]), [{ obj: TANK, method: MOVE_IN, at: 0 }, { obj: TANK, method: KILL, at: 1 }]);
  rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
  sec(); rec.hud._match = null; sec();
  assert.ok(F);
  assert.deepEqual(file(KEY).map((x) => x.kind), [1, 0, 2, 0, 2, 1]);
});

test('recorder: quick camera flicks at up to 120 Hz, slow straight pans take fewer samples, stops cost nothing', () => {
  const { rec, sec, file } = play();
  const battle = {}, at = [];
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
  sec();
  for (let i = 0; i < 144; i++) { // (a second at 144 fps)
    rec.clock.now += 1000 / 144;
    const p = { x: -12345.6 + i * 3, y: 900 - i, z: 250.25 }, r = { x: -1.9, y: 0, z: 3 - i * 0.05 };
    rec.recCam(p, r); at.push([p, r]);
  }
  rec.clock.now += 100; rec.recCam(...at.at(-1)); // (not moved)
  rec.recCam({ x: NaN, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  for (let i = 0; i < 144; i++) {
    rec.clock.now += 1000 / 144;
    rec.recCam({ x: i * 2, y: 1, z: 2 }, { x: 0, y: 0, z: i * 0.001 }, 1);
  }
  rec.hud._match = null; sec();
  const all = file(KEY).filter(x => x.kind === 3), cams = all.filter(x => x.ms <= 2000);
  assert.ok(cams.length >= 116 && cams.length <= 121, `${cams.length}`);
  assert.ok(all.length - cams.length <= 17, 'the slow pan fits in fewer samples than the old recorder');
  for (const c of cams) {
    const i = Math.round((c.ms - 1000) * 144 / 1000) - 1;
    for (const [k, j] of [['x', 0], ['y', 1], ['z', 2]]) {
      assert.ok(Math.abs(c.pos[j] - at[i][0][k]) <= 0.26);
      assert.ok(Math.abs(c.rot[j] - at[i][1][k]) < 0.0002);
    }
  }
});

test('adaptive recording brackets landings, recoil and shots on the firing tank without resampling everyone', () => {
  const { rec, sec, file } = play(), battle = {}, a = {}, b = {};
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 1 };
  sec();
  rec.hud.recWho({ lo: 1, hi: 0 }, a);
  rec.hud.recWho({ lo: 2, hi: 0 }, b);
  const hull = (x, z) => ({ pos: { x, y: 1, z }, rot: { w: 1, x: 0, y: 0, z: 0 } });
  const h1 = hull(0, 0), h2 = hull(0, 0), shooter = '0000000000000001';
  for (let i = 0; i <= 15; i++) {
    if (i === 4) {
      rec.clock.now = 2035;
      const method = '0537d624f028b5c6';
      rec.packetIn(battle, bytes(GUN, method, shooter), [{ obj: GUN, method, at: 16 }]);
    }
    if (i === 7) {
      rec.clock.now = 2065;
      rec.packetOut(battle, bytes(GUN, SHOT, [0, 0, 0, 0]));
    }
    rec.clock.now = 2000 + i * 10;
    const gun = { turn: i * 0.01, up: 0 };
    rec.hud.recTank(hull(i, Math.max(0, 100 - i * 10)), gun);
    h1.pos.x = h2.pos.x = i;
    h1.rot.x = i === 12 ? 0.1 : 0;
    rec.hud.recOther(a, h1, gun); rec.hud.recOther(b, h2, gun);
    rec.recCam({ x: i, y: 0, z: 100 }, { x: 0, y: 0, z: 0 }, 1);
  }
  rec.hud._match = null; sec();
  const l = file(KEY), mine = l.filter(x => x.kind === 4);
  const other = l.filter(x => x.kind === 9 && x.id === shooter);
  assert.deepEqual(l.filter(x => x.kind === 9 && x.id !== shooter).map(x => x.ms), [1000, 1100, 1150]);
  assert.ok(other.some(x => x.ms === 1030) && other.some(x => x.ms === 1040));
  assert.ok(l.some(x => x.kind === 2 && x.ms === 1035), 'the shot keeps its packet time');
  assert.ok(mine.some(x => x.ms === 1060) && mine.some(x => x.ms === 1070), 'own shot');
  assert.ok(mine.some(x => x.ms === 1100 && x.pos[2] === 0), 'landing');
  assert.deepEqual(other.filter(x => x.ms >= 1110 && x.ms <= 1130).map(x => x.quat[1]), [0, 0.1, 0]);
});

test('adaptive recording marks the end of a standstill and never invents a frame for an absent tank', () => {
  const { rec, sec, file } = play(), battle = {};
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 1 };
  sec();
  for (let i = 0; i <= 60; i++) {
    rec.clock.now = 2000 + i * 10;
    if (i <= 30 || i === 60) rec.hud.recTank({ pos: { x: 0, y: 0, z: 1 }, rot: { w: 1, x: 0, y: 0, z: 0 } }, { turn: i < 30 ? 0 : i / 1000, up: 0 });
    rec.recCam({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 0 }, 1);
  }
  rec.hud._match = null; sec();
  assert.deepEqual(file(KEY).filter(x => x.kind === 4).map(x => [x.ms, x.turret[0]]),
    [[1000, 0], [1290, 0], [1300, 0.03], [1600, 0.06]]);
});

test('adaptive recording keeps the last rendered pose before a stall and avoids false gaps at low FPS', () => {
  const { rec, sec, file } = play(), battle = {};
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 1 };
  sec();
  for (const ms of [0, 40, 80, 120, 160, 200, 520, 560]) {
    rec.clock.now = 2000 + ms;
    rec.recCam({ x: ms, y: 1, z: 2 }, { x: 0, y: 0, z: 0 }, 1);
  }
  rec.hud._match = null; sec();
  const times = file(KEY).filter(x => x.kind === 3).map(x => x.ms - 1000);
  assert.ok(times.includes(200) && times.includes(520) && times.includes(560));
  assert.deepEqual(times.filter((t, i) => i && t - times[i - 1] >= 120), [520]);
});

test('recorder: your tank as it was drawn and the zoom, with the camera; not while you have none, nothing when it stands', () => {
  const { rec, sec, file } = play();
  const battle = {}, seen = [];
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
  sec();
  const frame = (i, alive, fov = 1.05) => {
    rec.clock.now += 50;
    const a = i * 0.2, h = { pos: { x: -5000.3 + i * 25, y: 70.1, z: 200 }, rot: { w: Math.cos(a), x: 0, y: 0, z: Math.sin(a) } }, t = { turn: 3 - i * 0.1, up: 0 };
    if (i === 12) for (const k of 'wxyz') h.rot[k] *= -1; // (the same rotation)
    if (alive) { rec.hud.recTank(h, t); seen.push([h, t]); }
    rec.recCam({ x: i + 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, fov);
  };
  for (let i = 0; i < 20; i++) frame(i, true);
  for (let i = 20; i < 30; i++) frame(i, false, 0.4);
  frame(30, true, NaN);
  for (let i = 0; i < 5; i++) frame(30, true, 0.4);
  rec.hud._match = null; sec();
  const l = file(KEY), tanks = l.filter((x) => x.kind === 4);
  assert.equal(tanks.length, 21);
  tanks.forEach((x, i) => {
    const [h, t] = seen[i];
    assert.ok(Math.abs(x.pos[0] - h.pos.x) <= 0.13 && Math.abs(x.pos[1] - h.pos.y) <= 0.13 && x.pos[2] === 200);
    assert.ok(Math.abs(Math.abs(['w', 'x', 'y', 'z'].reduce((s, k, j) => s + h.rot[k] * x.quat[j], 0)) - 1) < 0.0002);
    if (i) assert.ok(i === 20 || x.quat.reduce((s, v, j) => s + v * tanks[i - 1].quat[j], 0) > 0.9, `${i}: turned round`);
    assert.ok(Math.abs(x.turret[0] - t.turn) < 0.0002);
  });
  assert.deepEqual(l.filter((x) => x.kind === 5).map((x) => x.fov), [1.05, 0.4]);
  const cams = new Set(l.filter((x) => x.kind === 3).map((x) => x.ms));
  assert.ok(tanks.every((x) => cams.has(x.ms)), 'camera and tank of the same moment');
});

test('recorder: your rank and XP from the game\'s state of the player, when they changed; not without that state', () => {
  const { rec, sec, file } = play();
  const battle = {};
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
  sec(2);
  // (the game's classes: what the box reads, by the names in its toString)
  function Bounds(a, b) { this.ib_1 = a; this.jb_1 = b; }
  function User() { this.bq_1 = true; this.kq_1 = 31; this.lq_1 = new Bounds(1500000, 1700000); this.mq_1 = 1600123; this.uq_1 = 'Someone'; this.vq_1 = 'CL'; this.yq_1 = true; this.bw_1 = 31; }
  // eslint-disable-next-line
  User.prototype.toString = function(){return"User(isUserPropertiesLoaded="+this.bq_1+", rank="+this.kq_1+", rankBounds="+this.lq_1.toString()+", score="+this.mq_1+", uid="+this.uq_1+", clanTag="+Am(this.vq_1)+", hasPremium="+this.yq_1+", normalizedRank="+this.bw_1+")"}; // eslint-disable-line
  const u = new User();
  rec.hud._store = { bas_1: { aa_1: 1, eq_1: u } };
  sec(2);
  u.mq_1 = 1600250; sec();
  rec.hud._store = { bas_1: { aa_1: 1, xx_1: Object.assign(new User(), { mq_1: 1700010, kq_1: 32, lq_1: new Bounds(1700000, 1900000), yq_1: false }) } }; sec();
  rec.hud._store = { bas_1: { aa_1: 1 } }; sec();
  rec.hud._match = null; sec();
  assert.deepEqual(file(KEY).filter((x) => x.kind === 10).map((x) => x.user), [[1600123, 31, 1500000, 1700000, 1, 31], [1600250, 31, 1500000, 1700000, 1, 31], [1700010, 32, 1700000, 1900000, 0, 31]]);
});

test('recorder: your FPS and ping as the game\'s box shows them, with their colours, when they changed; not without the box', () => {
  const { rec, sec, file } = play();
  const battle = {}, field = (text, color) => ({ textContent: text, style: { color } });
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
  sec(2);
  rec.document.fps = [field('144', 'rgb(118, 255, 51)'), field('31', 'rgb(118, 255, 51)')]; sec(2);
  rec.document.fps = [field('38', 'rgb(255, 204, 0)'), field('180', 'rgb(255, 204, 0)')]; sec();
  rec.document.fps = [field('60', ''), field('NaN', '')]; sec();
  rec.document.fps = [field('0', 'rgb(1, 2, 3)')]; sec();
  rec.document.fps = []; sec();
  rec.hud._match = null; sec();
  assert.deepEqual(file(KEY).filter((x) => x.kind === 11).map((x) => x.fps), [[144, 31, 0x76ff33, 0x76ff33], [38, 180, 0xffcc00, 0xffcc00], [60, -1, -1, -1]]);
});

test('recorder: the other tanks as they were drawn, each named once per file by its player\'s id; only tanks the battle named, only when drawn, nothing when one stands', () => {
  const { rec, sec, file } = play();
  const battle = {}, A = {}, B = {}, menu = {};
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  const m = rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
  sec();
  rec.hud.recWho({ lo: 0x5678, hi: 0x1d1 }, A); rec.hud.recWho({ lo: -2, hi: 0 }, B); rec.hud.recWho({ lo: 1, hi: 1 }, null);
  const tank = () => [{ pos: { x: 0, y: 70.1, z: 200 }, rot: { w: 1, x: 0, y: 0, z: 0 } }, { turn: 0.5, up: 0.1 }], a = tank(), b = tank(), other = tank();
  let n = 0;
  const frame = (drawB = true) => {
    rec.clock.now += 50; n++;
    a[0].pos.x = n * 25; a[1].turn = n * 0.01; a[0].rot = n % 2 ? { w: 0.6, x: 0, y: 0, z: 0.8 } : { w: -0.6, x: 0, y: 0, z: -0.8 }; // (the same rotation)
    rec.hud.recOther(A, a[0], a[1]); if (drawB) rec.hud.recOther(B, b[0], b[1]);
    rec.hud.recOther(menu, other[0], other[1]); rec.hud.recOther(undefined, tank()[0], other[1]);
    rec.recCam({ x: n, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 1);
  };
  for (let i = 0; i < 4; i++) frame();
  for (let i = 0; i < 3; i++) frame(false);
  b[0].pos.x = 40; frame(); frame();
  const of = (l, id) => l.filter((x) => x.kind === 9 && x.id === id), IDA = '000001d100005678', IDB = '00000000fffffffe';
  // (the results: the next round's file begins, both get what comes)
  m.result = 'win'; sec(); frame(); sec(11);
  rec.hud._match = { key: KEY2, id: HEX, start: 2, result: null };
  sec(); b[0].pos.x = 60; frame(); frame();
  rec.hud._match = null; sec(20);
  const l = file(KEY), one = of(l, IDA), two = of(l, IDB);
  assert.equal(l.filter((x) => x.kind === 9).length, one.length + two.length, 'nobody else');
  assert.deepEqual(one.map((x) => x.pos[0]), [25, 50, 75, 100, 125, 150, 175, 200, 225, 250]);
  assert.ok(one.every((x, i) => Math.abs(x.turret[0] - (i + 1) * 0.01) < 0.0002 && x.turret[1] === 0.1 && x.pos[2] === 200 && Math.abs(x.pos[1] - 70.1) < 0.13));
  assert.ok(one.every((x) => Math.abs(x.quat[0] - 0.6) < 1e-4 && Math.abs(x.quat[3] - 0.8) < 1e-4), 'its rotation never turns its signs round');
  assert.deepEqual(two.map((x) => [x.pos[0], x.turret[0]]), [[0, 0.5], [40, 0.5]], 'standing: once');
  const cams = new Set(l.filter((x) => x.kind === 3).map((x) => x.ms));
  assert.ok(one.every((x) => cams.has(x.ms)), 'with the camera of the same frame');
  const next = file(KEY2);
  assert.deepEqual(of(next, IDA).map((x) => x.pos[0]), [250, 275, 300], 'the next file from the results on, with their ids again');
  assert.deepEqual(of(next, IDB).map((x) => x.pos[0]), [40, 60]);
  assert.equal(rec.REC.others.size, 0, 'out of the battle: nothing is held any more');
});

test('file: another tank\'s number must be the next one or one named before', () => {
  const rec = (n, id) => Buffer.from([9, 0, n, ...(id ? Buffer.from(id, 'hex') : []), 2, 0, 0, 0, 0, 0, 0, 0, 0]);
  const l = R.records(Buffer.concat([rec(0, '0000000000001234'), rec(1, '0000000000005678'), rec(0)]));
  assert.deepEqual(l.map((x) => [x.id, x.pos[0]]), [['0000000000001234', 0.25], ['0000000000005678', 0.25], ['0000000000001234', 0.5]]);
  assert.throws(() => R.records(rec(1, '0000000000001234')), /damaged/);
  assert.equal(R.records(Buffer.from([9, 0, 0, 1, 2, 3]), true).length, 0, 'cut in its id: left out');
});

test('recorder: only the camera of the world your tank is in; the one of the main menu after leaving does not count', () => {
  const { rec, sec, file } = play();
  const battle = {}, world = {}, menu = {};
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
  sec();
  const frame = (x, view, tank) => {
    rec.clock.now += 50;
    if (tank) rec.hud.recTank({ pos: { x, y: 0, z: 0 }, rot: { w: 1, x: 0, y: 0, z: 0 } }, { turn: 0, up: 0 });
    rec.recCam({ x, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 1, view);
  };
  frame(1, world); // (not spawned yet)
  frame(2, world, true);
  frame(3, world); // (dead)
  frame(900, menu); frame(901, menu);
  frame(4, world, true);
  frame(902, menu);
  rec.hud._match = null; sec();
  assert.deepEqual(file(KEY).filter((x) => x.kind === 3).map((x) => x.pos[0]), [1, 2, 3, 4]);
});

test('recorder: the reload bar with the camera, only when it changed; not before there is one', () => {
  const { rec, sec, file } = play();
  const battle = {};
  rec.hud.recReload(0.5); // (no battle yet)
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
  sec();
  const frame = (i, v) => { rec.clock.now += 50; if (v != null) rec.hud.recReload(v); rec.recCam({ x: i, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 1); };
  [null, null, 1, 1, 0, 0.1234, 0.5, NaN, 1, 1].forEach((v, i) => frame(i + 1, v));
  rec.hud._match = null; sec();
  assert.deepEqual(file(KEY).filter((x) => x.kind === 6).map((x) => x.fill), [1, 0, 0.123, 0.5, 1]);
});

test('recorder: how high the dot in the middle stands, only when it changed', () => {
  const { rec, sec, file } = play();
  const battle = {};
  rec.hud.recDot(0.5); // (no battle yet)
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
  sec();
  [null, 0.33912, 0.33912, 0.33914, null, NaN, 1, 0].forEach((v, i) => { rec.clock.now += 50; if (v != null) rec.hud.recDot(v); rec.recCam({ x: i + 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 1); });
  rec.hud._match = null; sec();
  assert.deepEqual(file(KEY).filter((x) => x.kind === 8).map((x) => x.dot), [0.3391, 1, 0]);
});

test('recorder: Shaft\'s reticle: only while the scope is there, only when it changed', () => {
  const { rec, sec, file } = play();
  const battle = {};
  rec.hud.recAim(1, 1, true); // (no battle yet)
  rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
  rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
  sec();
  const frame = (i, v) => { rec.clock.now += 50; if (v) rec.hud.recAim(...v); rec.recCam({ x: i, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 1); };
  [null, [0.1, -0.05, true], [0.1, -0.05, true], null, [0.02, 0, false], [NaN, 0, false], null].forEach((v, i) => frame(i + 1, v));
  rec.hud._match = null; sec();
  assert.deepEqual(file(KEY).filter((x) => x.kind === 7).map((x) => x.aim), [[0.1, -0.05, 1], [0.02, 0, 0]]);
});

test('recorder: off = nothing is looked at; switched off in a battle ends its file, switched on there waits for the next one', () => {
  for (const settings of [{ replayMode: 'never' }, { replayMode: 'always', matchHistory: false }]) { // (nothing chosen = Manual since 2026-12-11: off is Never)
    const { rec, sent, sec } = play(settings);
    const battle = {};
    rec.open(battle, ID); rec.packetIn(battle, bytes(BATTLE));
    rec.hud._match = { key: KEY, id: HEX, start: 1, result: null };
    sec(10);
    assert.equal(rec.REC.cur, null);
    settings.replayMode = 'always'; settings.matchHistory = true;
    rec.packetIn(battle, bytes(BATTLE)); sec(10);
    assert.equal(sent.length, 0, 'switched on in the battle: its start is missing');
    const next = {};
    rec.open(next, '2aaaaabafef60002'); rec.packetIn(next, bytes(BATTLE));
    rec.hud._match = { key: '2aaaaabafef60002-1700000000001', id: '2aaaaabafef60002', start: 1, result: null };
    sec(2);
    assert.equal(sent.length, 1);
    settings.replayMode = 'never';
    rec.packetIn(next, bytes([1])); sec();
    assert.equal(sent.at(-1).over, true);
    assert.equal(rec.REC.cur, null);
  }
});

test('file: written in pieces, read back the same, with what the match history says; as small as one long stream', () => {
  const dir = tmp();
  try {
    const s = shelf(dir);
    const raw = Buffer.concat(Array.from({ length: 3000 }, (_, i) => bytes([0, 5, 0, 20], TANK, MOVE_IN, [i & 255, i >> 8, 7, 7])));
    for (let i = 0; i < raw.length; i += 2500) assert.equal(s.data(1, { key: KEY, first: !i, at: 1000, from: 2000, end: 9000 + i, bytes: new Uint8Array(raw.subarray(i, i + 2500)) }, { client: '0.3.1', script: 'main.x.js' }), true);
    s.data(1, { key: KEY, over: true, end: 99000, bytes: new Uint8Array(0) });
    assert.deepEqual(files(dir), [`${KEY}.tkreplay`]);
    const b = fs.readFileSync(path.join(dir, files(dir)[0])), r = R.read(b);
    assert.ok(r.raw.equals(raw));
    assert.deepEqual([r.version, r.cut], [1, false]);
    assert.deepEqual(r.meta, { key: KEY, start: 1000, from: 2000, client: '0.3.1', script: 'main.x.js', entry: { key: KEY, map: 'Sandbox' }, end: 99000 });
    assert.equal(R.records(r.raw).length, 3000);
    assert.ok(b.length < raw.length / 3, `${raw.length} -> ${b.length}`);
    // the client gone in the middle of writing: everything before is there
    const cut = R.read(b.subarray(0, Math.floor(b.length * 0.6)));
    assert.equal(cut.cut, true);
    assert.ok(cut.raw.length > 1000 && raw.subarray(0, cut.raw.length).equals(cut.raw));
    assert.ok(R.records(cut.raw, true).length > 40);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('file: something else, another version, damaged, lying about its size: a short reason, never a guess', () => {
  const dir = tmp();
  try {
    const s = shelf(dir);
    s.data(1, { key: KEY, first: true, over: true, at: 1, from: 1, end: 2, bytes: new Uint8Array(5000).fill(0) }, {});
    const good = fs.readFileSync(path.join(dir, `${KEY}.tkreplay`)), bad = (f) => { const b = Buffer.from(good); f(b); return () => R.read(b); };
    assert.throws(() => R.read(Buffer.from('hello')), /not a replay/);
    assert.throws(() => R.read(Buffer.alloc(0)), /not a replay/);
    assert.throws(bad((b) => { b[8] = 2; }), /another version/);
    const meta = good.readUInt32LE(11), at = 10 + 5 + meta; // (the first records' frame)
    assert.equal(good[at], 2);
    assert.throws(bad((b) => { b[at] = 9; }), /damaged/);
    assert.throws(bad((b) => { b.writeUInt32LE(6000, at + 5); }), /damaged/, 'less in it than it says');
    assert.throws(bad((b) => { b.writeUInt32LE(100, at + 5); }), /damaged/, 'more in it than it says');
    assert.throws(bad((b) => { b.writeUInt32LE(4e9, at + 5); }), /damaged/, 'a frame of 4 GB');
    assert.throws(bad((b) => { b.fill(0xff, at + 9, at + 14); }), /damaged/);
    assert.throws(bad((b) => { b[16] = 0; }), /damaged/, 'its JSON');
    assert.throws(() => R.records(Buffer.from([9, 0])), /damaged/, 'an unknown record');
    assert.throws(() => R.records(Buffer.from([0, 0, 0, 200, 1])), /damaged/, 'a record that ends too early');
    assert.throws(() => R.records(Buffer.from([0, 255, 255, 255, 255, 255, 255, 255])), /damaged/, 'a number without an end');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('store: no entry = no file (a few seconds in a battle), the same battle after F5 = a second file, wrong names refused, a later start ends the one before', () => {
  const dir = tmp();
  try {
    const s = shelf(dir), one = (key, o = {}) => s.data(1, { key, first: true, over: true, at: 1, from: 1, end: 2, bytes: new Uint8Array(10), ...o }, {});
    one(`${HEX}-1700000000999`);
    assert.deepEqual(files(dir), []);
    one(KEY); one(KEY);
    assert.deepEqual(files(dir), [`${KEY}.tkreplay`, `${KEY}~2.tkreplay`]);
    for (const key of ['../../evil', 'a/b-1700000000000', '', null, `${HEX}-1700000000000.exe`, 5]) assert.equal(one(key), false, String(key));
    assert.equal(s.data(1, { key: KEY2, at: 1, from: 1, bytes: new Uint8Array(5) }), false, 'its start was never seen');
    assert.equal(one(KEY2, { bytes: [1, 2, 3] }), false);
    one(KEY2, { over: false });
    one(KEY, { over: false });
    assert.ok(R.read(fs.readFileSync(path.join(dir, `${KEY2}.tkreplay`))).meta.entry, 'ended by the next one');
    // still being recorded: not deleted with its entry (it comes back with the next save)
    assert.equal(s.remove([KEY]), 2);
    assert.deepEqual(files(dir), [`${KEY2}.tkreplay`, `${KEY}~3.tkreplay`].sort());
    s.finish(1);
    assert.equal(s.remove([KEY]), 1);
    assert.equal(s.info().n, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('store: over the limit the oldest go first, the one that was just recorded stays', () => {
  const dir = tmp();
  try {
    let max = 1e9;
    const s = shelf(dir, { limit: () => max, entry: () => ({}) });
    const noise = () => new Uint8Array(require('crypto').randomBytes(20000));
    for (let i = 1; i <= 5; i++) {
      const key = `${HEX}-170000000000${i}`;
      if (i === 5) max = 65000;
      s.data(1, { key, first: true, at: 1, from: 1, end: 2, bytes: noise() }, {});
      if (i < 5) { s.finish(1); fs.utimesSync(path.join(dir, `${key}.tkreplay`), i, i); } else s.data(1, { key, over: true, end: 3, bytes: new Uint8Array(0) });
    }
    assert.deepEqual(files(dir).map((f) => f.slice(-10, -9)), ['3', '4', '5']);
    assert.ok(s.info().bytes <= 65000);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('main.js: only from the game\'s page, the replay goes with its match history entry when he deletes it (not when it drops off the history\'s end), closing the client ends the file', async () => {
  const s = load('src/main.js');
  try {
    const pg = s.page(1), dir = path.join(s.paths.userData, 'replays'), msg = (key, o) => ({ key, first: true, over: false, at: 1, from: 1, end: 2, bytes: new Uint8Array(100), ...o });
    s.send('tk:settings-set', pg, { replayMode: 'always' }); // (nothing chosen = Manual: its files wait as .tkpending)
    assert.deepEqual(await s.invoke('tk:replay-info', pg), { n: 0, bytes: 0 });
    s.send('tk:replay-data', s.page(2, 'https://example.com/'), msg(KEY));
    assert.equal(await s.invoke('tk:replay-info', s.page(2, 'https://example.com/')), null);
    assert.deepEqual(files(dir), []);
    for (const key of [KEY, KEY2]) { s.send('tk:history-put', pg, { key, start: 1, map: 'Sandbox' }); s.send('tk:replay-data', pg, msg(key, { over: key === KEY })); }
    assert.equal((await s.invoke('tk:replay-info', pg)).n, 2);
    s.app('will-quit');
    const r = R.read(fs.readFileSync(path.join(dir, `${KEY2}.tkreplay`)));
    assert.equal(r.meta.entry.map, 'Sandbox');
    assert.equal(r.raw.length, 100);
    await s.invoke('tk:history-delete', pg, [KEY]);
    assert.deepEqual(files(dir), [`${KEY2}.tkreplay`]);
    // (the 301st battle: the oldest entry goes. Its replay stays, in the manager without an entry: only the size limit or he deletes one, "Unlimited" isn't "the last 300 battles")
    for (let i = 0; i < 300; i++) s.send('tk:history-put', pg, { key: `n${i}`, start: 10 + i });
    assert.ok(!(await s.invoke('tk:history-get', pg)).some((x) => x.key === KEY2), 'out of the match history');
    assert.deepEqual(files(dir), [`${KEY2}.tkreplay`]);
  } finally { s.cleanup(); }
});

test('battle bookmark numbers are shared across windows and restarts, including discarded recordings', async () => {
  const s = load('src/main.js');
  const start = (app, page, key) => {
    app.send('tk:history-put', page, { key, start: 1, map: 'Sandbox' });
    app.send('tk:replay-data', page, { key, first: true, at: 1, from: 1000, end: 10000, bytes: new Uint8Array(100) });
  };
  try {
    const a = s.page(1), b = s.page(2);
    const mark = (p, key, ms = 4567) => s.invoke('tk:replay-bookmark', p, key, ms);
    assert.equal(await mark(a, KEY), null);
    s.send('tk:settings-set', a, { replayMode: 'always' });
    start(s, a, KEY);
    start(s, b, KEY2);
    assert.equal(await mark(s.page(1, 'https://example.com/'), KEY), null);
    assert.equal(await mark(a, KEY2), null);
    assert.equal(await mark(a, KEY, -1), null);
    assert.deepEqual(await Promise.all([mark(a, KEY), mark(b, KEY2)]), [1, 2]);
    s.send('tk:settings-set', a, { replayMode: 'never' });
    assert.equal(await mark(a, KEY), null);
    s.send('tk:settings-set', a, { replayMode: 'manual' });
    assert.equal(await mark(a, KEY, 6789), 3);
    s.send('tk:replay-data', a, { key: KEY, over: true, bytes: new Uint8Array() });
    assert.equal(await mark(a, KEY), null);
    assert.equal(await s.invoke('tk:replay-keep', a, KEY, 'drop'), 'gone');
    s.app('will-quit');
    const restart = load('src/main.js', { dir: s.dir });
    try {
      const pg = restart.page(1);
      restart.send('tk:settings-set', pg, { replayMode: 'always' });
      start(restart, pg, KEY);
      assert.equal(await restart.invoke('tk:replay-bookmark', pg, KEY, 2000), 4);
    } finally { restart.app('will-quit'); restart.cleanup(); }
  } finally { s.cleanup(); }
});

test('battle bookmarks respect the saved moment limit and stop after a write failure', t => {
  const dir = tmp(), errors = [];
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let number = 0, full = false;
  const next = () => ++number;
  const store = shelf(dir, { failed: (...args) => errors.push(args), write(...args) {
    if (full) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    return fs.writeSync(...args);
  } });
  const start = key => store.data(1, { key, first: true, at: 1, from: 1, end: 10000, bytes: new Uint8Array(100) });
  start(KEY);
  for (let i = 0; i < 100; i++) assert.equal(store.bookmark(1, KEY, i, next), i + 1);
  assert.equal(store.bookmark(1, KEY, 120, next), 'full');
  assert.equal(number, 100);
  start(KEY2);
  assert.equal(R.metaOf(store.byName(KEY)).meta.bookmarks.length, 100);
  full = true;
  assert.equal(store.bookmark(1, KEY2, 100, next), null);
  assert.equal(store.bookmark(1, KEY2, 200, next), null);
  assert.deepEqual(errors, [[1, KEY2, 'full', true]]);
  full = false;
  store.finish(1);
});

test('a missing recorder warns once per active round, never in the lobby or with recording off', () => {
  const rec = recorder();
  delete rec.window.__tkRec;
  rec.recTick();
  rec.hud._match = { key: KEY, id: HEX };
  rec.settings.replayMode = 'never';
  rec.recTick();
  rec.settings.replayMode = 'manual';
  rec.settings.matchHistory = false;
  rec.recTick();
  assert.deepEqual(rec.toasts, []);
  rec.settings.matchHistory = true;
  rec.recTick(); rec.recTick();
  assert.equal(rec.toasts.length, 1);
  assert.match(rec.toasts[0], /isn’t being recorded/);
  rec.hud._match = { key: KEY2, id: HEX };
  rec.recTick();
  assert.equal(rec.toasts.length, 2);
});

test('the client patch worker installs the recorder and reports it available to F8', async t => {
  const s = load('src/main.js', { expose: ['patchInWorker'] });
  t.after(() => s.cleanup());
  const { code } = await gameScript();
  const patched = await s.fns.patchInWorker(code, []);
  assert.ok(patched.report.some(p => p.id === 'replayRec' && p.ok));
  for (const hook of ['window.__tkHud.recPacket(', 'window.__tkHud.recCommand(', 'window.__tkRec=']) {
    assert.ok(patched.code.includes(hook), hook);
  }
});

test('the protocol\'s ids the recorder knows are in the game\'s script', async () => {
  const { code } = await gameScript(), { REC_MOVE, REC_LOADED, REC_SHOOTERS } = recorder();
  const { FIRE, SHAFT, SHOTS } = require('../../src/replay-tape');
  assert.deepEqual(REC_SHOOTERS, new Set([FIRE[1], SHAFT.fire, ...Object.values(SHOTS).filter(s => s[3]).map(s => s[0])]));
  const gone = [...REC_MOVE, REC_LOADED, ...REC_SHOOTERS].filter((h) => {
    const lo = parseInt(h.slice(8), 16) | 0, hi = parseInt(h.slice(0, 8), 16) | 0;
    // (a round number is written short: 1e3)
    const num = (n) => { const m = /^(-?\d+?)(0{3,})$/.exec(String(n)); return m ? `(?:${n}|${m[1]}e${m[2].length})` : String(n); };
    return !new RegExp(`\\(${num(lo)},${num(hi)}\\)`).test(code);
  });
  assert.deepEqual(gone, []);
});
