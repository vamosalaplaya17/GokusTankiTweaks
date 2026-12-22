/*
 * Replays, stages 2 + 3 (0.3.1): what the replay window plays (src/replay-tape.js), its page script with a made-up game (src/replay-page.js), what its network lets
 * through (src/replay-window.js), its patches of the game's script, main.js around it. No recorded battle in here: those hold real players' names.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { load } = require('./sandbox.js');
const { gameScript } = require('./game-script.js');
const patcher = require('../../src/patcher.js');
const { tape, laterRound, steady, frame, OWN, SHOTS, FIRE: RAIL, SHAFT, SCOPE, MOVES, ALIAS, KILLED, SPAWNED, MARK, FLAG, GOLD, FINISH, PEOPLE, teamsFull, railHealth } = require('../../src/replay-tape.js');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8');
const bytes = (...x) => Buffer.concat(x.map((y) => (typeof y === 'string' ? Buffer.from(y, 'hex') : Buffer.from(y))));
const SPACE = '2aaaaabafef60001', TANK = '0000000000001234', GUN = 'ffffffff80000001', TARGET = '0000000000005678';
const MOVE = '44eb92059fda7def', LOADED = '19368b1c6aca5814', FIRE = '1ab8318fd78220d7', CHARGE = '2c8a39b5487ff264';
const inn = (ms, data, bits = 0, map = []) => ({ kind: 0, ms, bits, map: Buffer.from(map), data: Buffer.from(data) });
const out = (ms, data, bits = 0, map = []) => ({ kind: 1, ms, bits, map: Buffer.from(map), data });
const cam = (ms, x = 0, yaw = 0) => ({ kind: 3, ms, pos: [x, 0, 0], rot: [0, 0, yaw] });
const START = [out(0, bytes([3], Buffer.alloc(32), SPACE)), inn(10, [1, 2, 3]), inn(1000, [4, 5])];

/** A packet as the server sends it, read again: { bits (as many as fit), map, data }. */
function unframe(b) {
  let p = b[0] & 128 ? 4 : 2;
  const size = p === 4 ? ((b[0] & 63) << 24) + (b[1] << 16) + (b[2] << 8) + b[3] : ((b[0] & 63) << 8) + b[1];
  assert.equal(b.length, p + size, 'its length');
  const h = b[p];
  let map;
  if (h & 128) {
    const n = h & 64 ? ((h & 63) << 16) + (b[p + 1] << 8) + b[p + 2] : h & 63;
    p += h & 64 ? 3 : 1; map = Buffer.from(b.subarray(p, p + n)); p += n;
  } else {
    const n = (h >> 5) & 3, raw = [h & 31, ...b.subarray(p + 1, p + 1 + n)];
    map = Buffer.alloc(n + 1);
    for (let i = 0; i <= n; i++) map[i] = ((raw[i] << 3) & 255) | (i < n ? raw[i + 1] >> 5 : 0);
    p += n + 1;
  }
  return { map, data: Buffer.from(b.subarray(p)) };
}
const steps = (t) => [...t.ms].map((ms, i) => ({ ms, kind: t.kind[i], b: Buffer.from(t.bytes.subarray(t.at[i], t.at[i + 1])) }));

test('tape: a packet comes out as the server would send it, whatever its size', () => {
  for (const bits of [0, 3, 5, 6, 13, 14, 21, 22, 29, 30, 200, 700]) {
    const map = Buffer.alloc((bits + 7) >> 3);
    for (let i = 0; i < bits; i++) if ((i * 7) % 3 === 0) map[i >> 3] |= 128 >> (i & 7);
    for (const len of [0, 1, 300, 20000]) {
      const data = Buffer.alloc(len, 0x5a), r = unframe(frame(bits, map, data));
      for (let i = 0; i < bits; i++) assert.equal(r.map[i >> 3] & (128 >> (i & 7)), map[i >> 3] & (128 >> (i & 7)), `bit ${i} of ${bits}`);
      assert.ok(r.data.equals(data), `${len} bytes`);
    }
  }
});

test('tape: what came in stays, the own tank becomes one like the others, "loaded" = wait, unknown messages are left out', () => {
  const place = `aabbcc${'00'.repeat(20)}`;
  const list = [...START, out(1500, bytes(SPACE, LOADED, [0, 0, 0, 7]), 1, [0]), out(2000, bytes(TANK, MOVE, [9, 9, 9, 9, 8, 8], place), 2, [0b11000000]),
    out(2100, bytes(GUN, CHARGE, [9, 9, 9, 9])), out(2200, bytes(GUN, '1111111111111111', [9, 9, 9, 9])), inn(3000, [6])];
  const t = tape(list), s = steps(t);
  assert.deepEqual(s.map((x) => [x.ms, x.kind]), [[10, 0], [1000, 0], [1500, 1], [2000, 0], [2100, 0], [3000, 0]]);
  assert.deepEqual([...t.space], [...bytes(SPACE)]);
  assert.deepEqual([...s[2].b], [0, 0, 0, 7]);
  const move = unframe(s[3].b);
  assert.equal(move.data.toString('hex'), `${TANK}513e03aef8d44344${place}`, 'without its time');
  assert.equal(move.map[0] & 0b11100000, 0b01100000, 'a 0 in front of its bits');
  assert.equal(unframe(s[4].b).data.toString('hex'), `${GUN}1db76ecf1c560691${TANK}`, 'the shooter is the own tank');
  assert.ok(!Buffer.from(t.bytes).includes(Buffer.alloc(8, 0x11)));
  assert.equal(t.end, 3000);
});

test('tape: an own shot: hit point, targets and their hit points, nothing behind them; one that doesn\'t fit its length is left out', () => {
  const point = Buffer.alloc(12, 1), hit = Buffer.alloc(12, 2), move = out(1200, bytes(TANK, MOVE, Buffer.alloc(29)));
  const shot = (map, ...args) => steps(tape([...START, move, out(2000, bytes(GUN, FIRE, [9, 9, 9, 9], ...args), 5, [map])])).slice(3);
  const all = shot(0, point, [1], TARGET, [1], hit, 'ffff');
  assert.equal(unframe(all[0].b).data.toString('hex'), bytes(GUN, '0537d624f028b5c6', TANK, point, [1], TARGET, [1], hit).toString('hex'));
  const wall = unframe(shot(0b01100000, point, 'ffff')[0].b);
  assert.equal(wall.data.toString('hex'), bytes(GUN, '0537d624f028b5c6', TANK, point).toString('hex'));
  assert.equal(wall.map[0] & 0b11110000, 0b00110000);
  assert.equal(shot(0, point, [200], TARGET).length, 0);
  assert.equal(steps(tape([...START, out(2000, bytes(GUN, FIRE, [9, 9, 9, 9], point), 5, [0b01100000])])).length, 2, 'whose shot it is isn\'t known');
});

test('tape: the other turrets\' shots: the shooter instead of the client\'s time, or just without it; only with the length they have', () => {
  const move = out(1200, bytes(TANK, MOVE, Buffer.alloc(29)));
  const one = (method, args, bits = 0) => steps(tape([...START, move, out(2000, bytes(GUN, method, args), bits, [0])])).slice(3).map((x) => unframe(x.b).data.toString('hex'));
  const shot = Buffer.concat([Buffer.from([9, 9, 9, 9, 1, 0, 0, 0, 7]), Buffer.alloc(12, 3)]);
  assert.deepEqual(one('4c1dc500ead589a3', shot), [`${GUN}311412f414f11500${TANK}0100000007${'03'.repeat(12)}`], 'Twins: shooter, barrel, number, direction');
  assert.deepEqual(one('02297625a12bbd61', [9, 9, 9, 9]), [`${GUN}239651f74327d66c`], 'Firebird on');
  assert.deepEqual(one('16e507e432651f68', [9, 9, 9, 9, 0, 0, 0, 7, 1, 1, 2, 2, 3, 3]), [`${GUN}2d4df0aef9b9bd25${TANK}010102020303`], 'Vulcan: no number');
  assert.deepEqual(one('4c1dc500ead589a3', shot.subarray(1)), []);
  assert.deepEqual(one('4c1dc500ead589a3', shot, 3), []);
  for (const [k, [to, len, cut]] of Object.entries(SHOTS)) assert.ok(/^[0-9a-f]{16}$/.test(k) && /^[0-9a-f]{16}$/.test(to) && cut <= len, k);
  assert.equal(new Set(Object.values(SHOTS).map((x) => x[0])).size, Object.keys(SHOTS).length, 'each its own');
});

test('tape: Shaft: both kinds of shots become the one the others get, the scope on and off; what only the recorder\'s view needs is a step of its own', () => {
  const move = out(1200, bytes(TANK, MOVE, Buffer.alloc(29))), point = Buffer.alloc(12, 1), hit = Buffer.alloc(12, 2);
  const one = (method, args, bits = 0, map = 0) => steps(tape([...START, move, out(2000, bytes(GUN, method, args), bits, [map])])).slice(3);
  const fired = (x) => { const r = unframe(x.b); return [r.data.toString('hex'), r.map[0] & 0b11110000]; };
  const is = (...a) => bytes(GUN, SHAFT.fire, TANK, ...a, [0, 0, 0, 0]).toString('hex');
  const hard = (...a) => is(...a).replace(/0{8}$/, '41a00000'); // (20: more than a normal shot's)
  const time = [9, 9, 9, 9], rest = [0, 5]; // (a number behind it, for the server)
  assert.deepEqual(one(SHAFT.shot, bytes(time, point, rest), 5, 0b01111000).map(fired), [[is(point), 0b00110000]], 'a wall');
  assert.deepEqual(one(SHAFT.shot, bytes(time, rest), 5, 0b11111000).map(fired), [[is(), 0b01110000]], 'nothing hit');
  assert.deepEqual(one(SHAFT.shot, bytes(time, TARGET, hit, rest, point, point), 5, 0b10000000).map(fired), [[is(TARGET, hit), 0b01000000]], 'a tank, nothing of what follows');
  const aimed = one(SHAFT.aimed, bytes(time, point, rest), 5, 0b01111000);
  assert.deepEqual([aimed[0].kind, [...aimed[0].b], fired(aimed[1])[0]], [2, [1], hard(point)], 'through the scope: the view is told first');
  assert.deepEqual(one(SHAFT.shot, bytes(time, TARGET, rest), 5, 0b10000000), [], 'too short');
  assert.deepEqual(one(SHAFT.shot, bytes(time, point, rest), 3, 0b01100000), [], 'other bits');
  assert.deepEqual(one(SHAFT.open, time).map((x) => [x.kind, [...x.b]]), [[2, [0]]], 'being opened');
  for (const [a, b] of Object.entries(SCOPE)) assert.deepEqual(one(a, []).map((x) => unframe(x.b).data.toString('hex')), [`${GUN}${b}${TANK}`], 'on, off');
});

test('replay page: Shaft\'s scope steps go to the scope, not to the game; without a Shaft there nothing happens', async () => {
  const move = out(1200, bytes(TANK, MOVE, Buffer.alloc(29)));
  for (const there of [true, false]) {
    const P = page(tape([...START, cam(1000), move, out(1400, bytes(GUN, SHAFT.open, [0, 0, 0, 1])), out(1600, bytes(GUN, SHAFT.aimed, [0, 0, 0, 1, 0, 5]), 5, [0b11111000]), inn(2000, [1])]));
    const told = [];
    if (there) P.window.__tkScope = (n) => told.push([n, Math.round(P.window.__tkReplay().pos / 100)]);
    await connect(P); say(P, 1); await P.run(1500);
    assert.deepEqual(told, there ? [[0, 14], [1, 16]] : []);
    assert.equal(P.window.__tkReplay().errors, 0);
    assert.equal(P.got.length, 5, 'the start, the move, the shot, the last one');
  }
});

test('tape: the messages it knows are in the game\'s script', async () => {
  const { code } = await gameScript();
  const num = (n) => { const m = /^(-?\d+?)(0{3,})$/.exec(String(n)); return m ? `(?:${n}|${m[1]}e${m[2].length})` : String(n); };
  const gone = [...Object.entries(OWN).flatMap(([a, b]) => [a, b[0]]), ...Object.entries(SHOTS).flatMap(([a, b]) => [a, b[0]]), ...RAIL, ...Object.values(SHAFT), ...Object.entries(SCOPE).flat(), ...Object.keys(MOVES), ALIAS, KILLED, SPAWNED, ...Object.values(FLAG), GOLD, FINISH]
    .filter((h) => !new RegExp(`\\(${num(parseInt(h.slice(8), 16) | 0)},${num(parseInt(h.slice(0, 8), 16) | 0)}\\)`).test(code));
  assert.deepEqual(gone, []);
});

test('tape: where the round begins; a file without a battle throws', () => {
  const list = [...START, cam(1400), cam(1500, 5), inn(60000, [1]), inn(90000, [2])];
  assert.equal(tape(list, { start: 1e6, from: 1e6 + 1900 }).from, 1900);
  assert.equal(tape(list, { start: 1e6, from: 1e6 + 900 }).from, 1400, 'not before there\'s a camera');
  assert.equal(tape(list, { start: 1e6, from: 1e6 + 61000 }).from, 61000);
  for (const meta of [{}, { start: 'x', from: 5 }, { start: 5, from: 1e12 }, { start: 1e12, from: 5 }]) assert.equal(tape(list, meta).from, 1400, JSON.stringify(meta));
  for (const bad of [[], [inn(1, [1])], START.slice(0, 2), [out(0, bytes([4], Buffer.alloc(40))), inn(1, [1]), inn(2, [1])]]) assert.throws(() => tape(bad), /no battle/);
});

test('tape: Continue pairs the right results and restart even with late history, bad clocks and an overlapping tail', () => {
  const start = '78da1f38696374f4';
  const cmd = (ms, method, id = SPACE) => [inn(ms, bytes(id, method, TARGET)), { kind: 2, ms, obj: id, method, at: 16 }];
  const list = [...START, ...cmd(2000, KILLED, TANK), ...cmd(3000, FINISH), ...cmd(8000, start),
    ...cmd(11000, KILLED, TANK), ...cmd(13000, FINISH), cam(13200), ...cmd(15500, start, TANK),
    ...cmd(16000, start), ...cmd(16020, KILLED, TANK), cam(17000), ...cmd(22000, FINISH), cam(22500),
    ...cmd(24000, start), ...cmd(24500, KILLED, TANK), cam(26000)];
  for (const meta of [{ start: 500, from: 17100 }, { start: 500, from: 9e8 }, {}]) {
    const t = tape(list, meta);
    assert.equal(t.from, 16000);
    assert.equal(t.end, 22500);
    assert.deepEqual([...t.kills.ms], [16020]);
    assert.deepEqual([...t.marks.ms], [22000]);
    assert.ok(t.ms.includes(3000), 'earlier setup stays available to the game');
    assert.ok(!t.ms.includes(24000), 'the following round cannot play');
  }
  const first = tape([...START, cam(1200), ...cmd(1300, start), cam(3000)]);
  assert.equal(first.from, 1200, 'a start without prior results is not Continue');
});

test('tape: a later round: the fighting before it is left out, what builds the battle stays, the time in between is closed; a first round is untouched', () => {
  const JOINED = '6a09fce46efe601a', CHAT = '4b951e0598455a81', NUMBERS = '5835cf9eafb37b61', ALL_NUMBERS = '517bdaa79a867e55';
  const one = (ms, obj, method) => [inn(ms, bytes(obj, method, [0])), { kind: 2, ms, obj, method, at: 16 }];
  const two = (ms, a, b) => [inn(ms, bytes(...a, [0], ...b, [0])), { kind: 2, ms, obj: a[0], method: a[1], at: 16 }, { kind: 2, ms, obj: b[0], method: b[1], at: 33 }];
  const list = [...START, ...one(2000, SPACE, JOINED), out(2500, bytes(SPACE, LOADED, [0, 0, 0, 1])), out(3000, bytes(TANK, MOVE, Buffer.alloc(30))),
    ...one(5000, TARGET, SPAWNED), ...one(6000, GUN, RAIL[1]), ...two(7000, [TARGET, KILLED], [SPACE, NUMBERS]), inn(8000, [0xee]),
    ...two(9000, [TARGET, KILLED], [SPACE, CHAT]), ...one(60000, SPACE, CHAT), ...one(200000, TARGET, SPAWNED),
    ...one(210000, SPACE, ALL_NUMBERS), ...one(239700, SPACE, NUMBERS), ...one(239800, TARGET, SPAWNED), cam(240000), ...one(246000, TARGET, SPAWNED), inn(250000, [0xee]), cam(250000)];
  const meta = { start: 1e6, from: 1e6 + 240000, key: 'k' }, c = laterRound(list, meta);
  const packets = (l) => l.filter((x) => x.kind < 2).map((x) => x.ms);
  // (gone: his driving, a spawn, a shot, a kill with its numbers, movement, the last spawn. Stays: a kill with a chat line in its packet, and all from the last fighting on)
  assert.deepEqual(packets(c.list), [0, 10, 1000, 2000, 2500, 3500, 4500, 5500, 35200, 35300, 41500, 45500]);
  assert.deepEqual(c.list.filter((x) => x.kind === 2).map((x) => [x.ms, x.method]), [[2000, JOINED], [3500, KILLED], [3500, CHAT], [4500, CHAT], [5500, ALL_NUMBERS], [35200, NUMBERS], [35300, SPAWNED], [41500, SPAWNED]]);
  assert.deepEqual(c.list.filter((x) => x.kind === 3).map((x) => x.ms), [35500, 45500]);
  assert.deepEqual(c.meta, { start: 1e6, from: 1e6 + 35500, key: 'k' });
  assert.match(c.says, /^a later round: 6 packets .* 205 s closed: it begins 36 s into the file instead of 240 s$/);
  assert.equal(list.find((x) => x.kind === 3).ms, 240000, 'the list it got is as it was');
  const t = tape(list, meta), all = steps(t).filter((s) => s.kind === 0).map((s) => s.b.toString('hex'));
  assert.equal(t.from, 35500);
  assert.equal(t.trim, c.says);
  const saved = page(t, null, (_w, _d, p) => {
    p.T = { watch: { items: [{ at: 6000, relative: true, note: 'Bookmark 22' }] } };
  });
  assert.equal(saved.window.__tkReplay.marks().find(m => m.k === 'bookmark').t, 41500);
  assert.equal(all.filter((b) => b.includes(KILLED)).length, 1);
  assert.ok(!all.some((b) => b.includes(RAIL[1])));
  // not a later round: it begins in the first two minutes, nothing says where, no fighting before it, nothing but fighting kept by something else in its packet
  for (const m of [{ start: 1e6, from: 1e6 + 100000 }, {}, { start: 1e6 }, { start: 1e6, from: 1e6 + 9e6 }]) { const x = laterRound(list, m); assert.equal(x.list, list, JSON.stringify(m)); assert.equal(x.says, ''); }
  const quiet = list.filter((x) => x.ms > 200000 || x.ms < 2600 || x.ms === 9000 || x.ms === 60000);
  assert.equal(laterRound(quiet, meta).list, quiet);
  assert.equal(tape(list, { start: 1e6, from: 1e6 + 100000 }).trim, '');
});

/** src/replay-page.js with a made-up window; run(ms) lets the time go by. */
let nextSee, nextMarks; // (what the last replay left of the settings' switches, of the highlights')
function page(t, client = null, more = null) {
  const P = { now: 0, jobs: [], said: [], sent: [], hears: {}, got: [] };
  const performance = { now: () => P.now, timeOrigin: 1.7e12 };
  let raf = []; // (every one asked for is called, as a browser does: with room for one only, the page's own frames ended at the first jump's cover)
  const store = { old: 'login' };
  const window = { setTimeout: (f, ms) => { P.jobs.push({ at: P.now + (ms || 0), f }); return 1; }, requestAnimationFrame: (f) => { raf.push(f); return 1; }, addEventListener: (n, f) => { (P.hears[n] = P.hears[n] || []).push(f); }, __tkVec: ['x', 'y', 'z'] };
  const localStorage = { clear: () => { for (const k of Object.keys(store)) delete store[k]; }, setItem: (k, v) => { store[k] = v; } };
  class MutationObserver { constructor(f) { (P.watchers = P.watchers || []).push((changes = []) => f(changes, this)); } observe() {} disconnect() {} takeRecords() { return []; } }
  // (P.T: more of the window's answer (the manager: id, shelf, carry); P.answer(channel, ...): what an invoke gets, else its first argument back)
  const ipcRenderer = { sendSync: (ch) => (ch === 'tk:rp-tape' ? { tape: t, ram: P.ram, see: nextSee, marks: nextMarks, game: { 'settings.graphics.fog': 'false' }, client, ...(P.T || {}) } : null), send: (ch, ...a) => { P.sent.push(ch); P.said.push(a); (P.sends = P.sends || []).push([ch, ...a]); }, invoke: async (ch, ...a) => { P.sent.push(ch); (P.asked = P.asked || []).push([ch, ...a]); return P.answer ? P.answer(ch, ...a) : a[0]; } };
  const navigator = { sendBeacon: () => true, serviceWorker: { register: () => 'real' } };
  P.document = { documentElement: null };
  if (more) more(window, P.document, P);
  new Function('require', 'window', 'document', 'performance', 'navigator', 'location', 'localStorage', 'MutationObserver', 'Function', read('src/replay-page.js'))(
    () => ({ ipcRenderer }), window, P.document, performance, navigator, { protocol: 'https:' }, localStorage, MutationObserver,
    function (arg, body) { return new Function('window', arg, body).bind(null, window); }); // (the client's script in it: the same window)
  P.run = async (ms, each = 2) => {
    for (const end = P.now + ms; P.now < end;) {
      P.now += each;
      for (let i = 0; i < 50; i++) { const due = P.jobs.filter((j) => j.at <= P.now); if (!due.length) break; P.jobs = P.jobs.filter((j) => j.at > P.now); for (const j of due) j.f(); }
      if (raf.length) { const l = raf; raf = []; for (const f of l) f(P.now); }
      if (window.__tkReplay().jumping) await new Promise((r) => setImmediate(r)); // (a run goes on by messages, not by time)
    }
  };
  return Object.assign(P, { window, navigator, store });
}
/** The game's side: both connections up to the point where the tape runs. */
async function connect(P) {
  const a = P.control = new P.window.WebSocket('wss://x'); a.onmessage = (e) => { P.first = Buffer.from(e.data); };
  await P.run(10); a.send(new Uint8Array([1])); await P.run(20);
  const b = new P.window.WebSocket('wss://x'); b.onmessage = (e) => P.got.push([Math.round(P.window.__tkReplay().pos), Buffer.from(e.data).subarray(3).toString('hex')]);
  await P.run(10); b.send(new Uint8Array([3])); await P.run(20);
  P.sock = b;
}
const say = (P, n) => P.sock.send(new Uint8Array(bytes([0, 20, 0], SPACE, LOADED, [0, 0, 0, n])));

test('replay page: a made-up server; the battle comes at its recorded times and waits where the recording had to load', async () => {
  const P = page(tape([...START, out(1500, bytes(SPACE, LOADED, [0, 0, 0, 2]), 1, [0]), inn(1600, [6]), inn(2000, [7])]));
  assert.deepEqual(P.store, { 'settings.graphics.fog': 'false' }, 'only the settings it was given');
  assert.equal(P.navigator.sendBeacon(), false);
  await connect(P);
  assert.equal(P.first.toString('hex'), bytes([0, 44, 0, 2], Buffer.alloc(33), [32], SPACE).toString('hex'), 'where the battle is');
  assert.deepEqual(P.got.map((x) => x[1]), ['010203'], 'the first packet, then it waits for the game');
  await P.run(5000);
  assert.equal(P.got.length, 1);
  say(P, 1);
  await P.run(400);
  assert.deepEqual(P.got.map((x) => x[1]), ['010203', '0405']);
  await P.run(3000);
  const a = P.window.__tkReplay().pos;
  await P.run(3000);
  assert.equal(P.got.length, 2, 'stands at the recorded "loaded"');
  assert.equal(P.window.__tkReplay().pos, a, 'its time stands too, also between its looks at the game (else frames went on and the next one jumped back)');
  assert.ok(a >= 1500 && a < 1520, `at ${a}`);
  say(P, 2);
  await P.run(2500);
  assert.deepEqual(P.got.slice(2).map((x) => x[1]), ['06', '07']);
  assert.ok(Math.abs(P.got[3][0] - 2000) < 12, `at ${P.got[3][0]}`);
  assert.ok(P.window.__tkReplay().over, 'the end');
  assert.deepEqual(P.said.map((x) => x.join(' ')), ['playing ', 'sound on', 'waited 5900 ms for the game at 0:01.5', 'sound off', 'over 0 errors'], 'a long wait goes into the log');
});

test('replay page: a later round cannot fast-forward the one-minute loading timeout', async () => {
  const P = page({ ...tape([...START, inn(450000, [6])]), from: 321000 });
  const w = P.window, fired = [];
  w.setTimeout(() => fired.push('loader'), 60000);
  const cleared = w.setTimeout(() => fired.push('cleared'), 60000);
  await connect(P);
  say(P, 1);
  w.setTimeout(() => fired.push('battle'), 60000);
  await P.run(1000);
  assert.ok(w.__tkReplay().playing && w.__tkReplay().pos >= 321000);
  assert.deepEqual(fired, ['battle'], 'battle timers still follow the recording');
  w.clearTimeout(cleared);
  await P.run(60000, 100);
  assert.deepEqual(fired, ['battle', 'loader'], 'only an uncancelled loader times out after a real minute');
});

test('replay page: a game that never loads what the recording did: says so instead of standing there', async () => {
  const P = page(tape([...START, out(1500, bytes(SPACE, LOADED, [0, 0, 0, 2]), 1, [0]), inn(1600, [6])]));
  await connect(P);
  say(P, 1);
  await P.run(33000, 20);
  assert.equal(P.said.at(-1)[0], 'stuck');
});

test('replay page: the recorded camera: smooth in between, still in a gap, no gliding to another place', async () => {
  const cams = [cam(1000, 0), cam(1050, 10), cam(1100, 20), cam(1150, 30), cam(3000, 40, 3), cam(3050, 5000, 3.05), cam(3100, 5010, 3.1), cam(3150, 5020, -3.1)];
  const P = page(tape([...START, ...cams, inn(9000, [1])].sort((a, b) => a.ms - b.ms)));
  await connect(P);
  say(P, 1);
  const got = new Map();
  for (let i = 0; i < 1300; i++) { await P.run(2); const p = { x: 0, y: 0, z: 0 }, r = { x: 0, y: 0, z: 0 }; P.window.__tkHud.cam(p, r); got.set(P.window.__tkReplay().pos, [p.x, r.z]); }
  const at = (ms) => [...got].reduce((a, b) => (Math.abs(b[0] - ms) < Math.abs(a[0] - ms) ? b : a))[1];
  assert.ok(Math.abs(at(1075)[0] - 15) < 1.5, `between two: ${at(1075)[0]}`);
  assert.equal(at(2500)[0], 30, 'stands still');
  assert.ok(at(2970)[0] > 30 && at(2970)[0] < 40, 'moves on just before the next');
  assert.equal(at(3040)[0], 40, 'a jump is a cut');
  assert.ok(Math.abs(Math.abs(at(3125)[1]) - Math.PI) < 0.1, `the short way round: ${at(3125)[1]}`);
});

const tank = (ms, x, turret = [0.5, 0], quat = [1, 0, 0, 0]) => ({ kind: 4, ms, pos: [x, 0, 200], quat, turret });
/** The own tank and the zoom in every frame for `ms`: at(t) = [what the game had or the replay put there]. */
async function watch(P, ms) {
  const got = [];
  P.window.__tkTank = { pos: 'pos', rot: 'rot', quat: ['w', 'x', 'y', 'z'], turn: 'turn', up: 'up' };
  for (let i = 0; i < ms / 2; i++) {
    await P.run(2);
    const p = { x: -1, y: -1, z: -1 }, r = { w: 0.6, x: 0, y: 0, z: 0.8 }, m = { turn: 9, up: 9 }, all = { f: 1.05 };
    P.window.__tkHud.tank(p, r); P.window.__tkHud.turret(m); P.window.__tkHud.cam({}, {}, all, 'f');
    got.push([P.window.__tkReplay().pos, { x: p.x, w: r.w, n: Math.hypot(r.w, r.x, r.y, r.z), turn: m.turn, fov: all.f }]);
  }
  return (t) => got.reduce((a, b) => (Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a))[1];
}

test('replay page: the own tank goes its recorded way, turret and zoom too; where nothing is known the game\'s own stays', async () => {
  const q = Math.SQRT1_2;
  const list = [cam(1000), cam(1050, 1), tank(1100, 0), tank(1150, 10), tank(1200, 20, [0.7, 0.1]), tank(1250, 30, [0.7, 0.1], [q, 0, 0, q]), tank(2000, 9000), tank(2050, 9010),
    { kind: 5, ms: 1400, fov: 1 }, { kind: 5, ms: 1450, fov: 0.5 }];
  const P = page(tape([...START, ...list, inn(5000, [1])].sort((a, b) => a.ms - b.ms)));
  await connect(P); say(P, 1);
  const at = await watch(P, 2300);
  assert.deepEqual([at(1050).x, at(1050).w, at(1050).turn], [-1, 0.6, 9], 'before its first place');
  assert.ok(Math.abs(at(1175).x - 15) < 1 && Math.abs(at(1175).turn - 0.6) < 0.03, `${at(1175).x} ${at(1175).turn}`);
  assert.ok(Math.abs(at(1225).n - 1) < 1e-6 && at(1225).w < 1 && at(1225).w > q, 'a rotation stays one');
  assert.equal(at(1290).x, 30);
  assert.equal(at(1700).x, -1, 'dead, until it\'s back somewhere else');
  assert.ok(at(2025).x > 8990);
  assert.equal(at(1300).fov, 1.05, 'the game\'s own zoom');
  assert.ok(at(1425).fov < 1 && at(1425).fov > 0.5 && Math.abs(at(1600).fov - 0.5) < 1e-6);
});

test('adaptive playback holds a stationary hull, bounds recoil and yields to the game during a missing turn', async () => {
  const pose = (ms, x, turn) => tank(ms, x, [turn, 0]);
  const samples = [cam(1000), pose(1000, 0, 3.1), pose(1300, 0, 3.1),
    pose(1320, 60, -3.1), pose(1410, 60, -3.1), pose(1420, 50, -3.12),
    pose(1430, 60, -3.1), pose(1520, 60, -3.1), pose(1980, 60, -3.08), inn(3000, [1])];
  const list = [...START, ...samples];
  const P = page(tape(list, { motion: 1 }));
  await connect(P); say(P, 1);
  const at = await watch(P, 2200);
  assert.equal(at(1270).x, 0);
  assert.ok(Math.abs(Math.abs(at(1310).turn) - Math.PI) < 0.02, 'short way around the angle wrap');
  for (let t = 1324; t <= 1510; t += 2) {
    assert.ok(at(t).x >= 50 && at(t).x <= 60, 'no overshoot into the adjacent still frames');
  }
  assert.ok(at(1420).x < 52, 'a brief reversal is retained');
  assert.equal(at(1750).x, -1, 'no recorded pose across a gap, even if only the turret changed');
  assert.equal(at(2010).x, 60);
  const old = page(tape(list));
  await connect(old); say(old, 1);
  assert.equal((await watch(old, 2000))(1750).x, 60, 'old files retain the implicit hold');
});

test('adaptive playback keeps the brief lean and gun movement around a remote shot', () => {
  const drawn = [0, 10, 20, 30, 40].map((dt, i) => {
    const lean = i === 2 ? 0.07 : 0;
    return { ...tank(1100 + dt, 100, [i < 2 ? 0 : 0.15, 0], [Math.cos(lean), Math.sin(lean), 0, 0]), id: TARGET, kind: 9 };
  });
  const T = tape([...START, cam(1000), ...drawn, inn(1500, [0])], { motion: 1 });
  assert.deepEqual([...T.seen.ms], drawn.map(x => x.ms));
  assert.ok(Math.abs(T.seen.v[2 * 9 + 4] - Math.sin(0.07)) < 1e-6);
  assert.equal(T.seen.v[9 + 7], 0);
  assert.ok(Math.abs(T.seen.v[2 * 9 + 7] - 0.15) < 1e-6);
});

test('replay camera stays still when a wreck bounces before the next camera sample', async () => {
  // 264 ms between camera samples. The moving tank was sampled 50 ms earlier.
  const camera = (ms, z) => ({ kind: 3, ms, pos: [-560, -1134, z], rot: [-0.596, 0, -0.453] });
  const hull = (ms, x, z) => ({ ...tank(ms, x), pos: [x, 0, z] });
  const list = [camera(1000, 1165.5), camera(1264, 1166), camera(1319, 1169.5),
    hull(1000, 0, 56), hull(1214, -4, 67), hull(1264, -6, 80.25), hull(1319, -9, 89.75)];
  const P = page(tape([...START, ...list, inn(5000, [1])].sort((a, b) => a.ms - b.ms)));
  await connect(P); say(P, 1);
  let count = 0;
  for (let i = 0; i < 200; i++) {
    await P.run(2);
    const { pos, cam } = P.window.__tkReplay();
    if (pos < 1150 || pos > 1264) continue;
    count++;
    assert.ok(Math.abs(cam[0] + 560) < 0.001 && Math.abs(cam[1] + 1134) < 0.001, 'no sideways shake');
    assert.ok(cam[2] >= 1165.4 && cam[2] <= 1166, `at ${pos} ms the camera rose to ${cam[2]}`);
  }
  assert.ok(count > 40);
});

test('a wall impact cannot tug a steadily moving replay camera, even across the yaw wrap', async () => {
  // The hull reverses at the wall. The camera carries on at one unit/ms.
  const list = [...START];
  for (const [k, x] of [300, 200, 100, 110, 125].entries()) {
    const ms = 1000 + k * 100, yaw = (k < 2 ? Math.PI : -Math.PI) + (k - 2) * 0.0015;
    list.push({ ...cam(ms, 0, yaw), pos: [300 - k * 100, 1200, 1000] }, tank(ms, x));
  }
  const P = page(tape([...list, inn(5000, [1])], { motion: 1 }));
  await connect(P); say(P, 1);
  let count = 0;
  for (let i = 0; i < 200; i++) {
    await P.run(2);
    const { pos, cam: eye } = P.window.__tkReplay();
    if (pos < 1100 || pos > 1300) continue;
    count++;
    assert.ok(Math.abs(eye[0] - (1300 - pos)) < 0.01 && Math.abs(eye[1] - 1200) < 0.01,
      `at ${pos} ms the camera moved to ${eye.slice(0, 2)}`);
  }
  assert.ok(count > 80);
});

test('a camera cut with a tank still present cannot pull the view toward the next scene', async () => {
  for (const motion of [0, 1]) {
    const list = [...START];
    for (const [ms, x, yaw] of [[1000, -9000, 0], [1100, -9000, 0], [1150, 500, 2], [1200, 500, 2]]) {
      list.push(cam(ms, x, yaw), tank(ms, 0));
    }
    const P = page(tape([...list, inn(5000, [1])], { motion }));
    await connect(P); say(P, 1);
    for (let i = 0; i < 100; i++) {
      await P.run(2);
      const { pos, cam: eye } = P.window.__tkReplay();
      assert.ok(Math.abs(eye[0] - (pos < 1150 ? -9000 : 500)) < 0.001, `at ${pos} ms: ${eye[0]}`);
    }
  }
});

for (const motion of [0, 1]) test(`replay page: a fast turn goes round the tank even with 40 degrees between samples (motion ${motion})`, async () => {
  const step = (40 * Math.PI) / 180, list = [];
  for (let k = 0; k < 8; k++) {
    const ms = 1000 + k * 50, a = k * step;
    list.push({ kind: 3, ms, pos: [Math.sin(a) * 1000, -Math.cos(a) * 1000, 1500], rot: [-0.6, 0, a] }, tank(ms, 0));
  }
  const P = page(tape([...START, ...list, inn(5000, [1])].sort((a, b) => a.ms - b.ms), { motion }));
  await connect(P); say(P, 1);
  const got = [];
  for (let i = 0; i < 300; i++) { await P.run(2); const p = { x: 0, y: 0, z: 0 }, r = { x: 0, y: 0, z: 0 }; P.window.__tkHud.cam(p, r); got.push([P.window.__tkReplay().pos, Math.hypot(p.x, p.y), r.z]); }
  const mid = got.filter(([t]) => t > 1060 && t < 1290);
  assert.ok(mid.length > 50);
  for (const [t, far, yaw] of mid) assert.ok(Math.abs(far - 1000) < 2, `${t}: ${far.toFixed(1)} from the tank (on the circle: 1000)`);
  assert.ok(mid.some(([, , yaw]) => Math.abs(yaw - 2.5 * step) < 0.05), 'and it turns in between');
});

test('replay page: the reload bar as recorded, between 0 and 1; none in a file without it', async () => {
  const fills = [[1000, 1], [1100, 1], [1150, 0], [1200, 0.1], [1250, 0.2], [1300, 0.3], [2000, 1]].map(([ms, fill]) => ({ kind: 6, ms, fill }));
  const P = page(tape([...START, cam(1000), ...fills, inn(5000, [1])].sort((a, b) => a.ms - b.ms)));
  assert.equal(P.window.__tkHud.reload(), 1, 'before it plays');
  await connect(P); say(P, 1);
  const got = [];
  for (let i = 0; i < 700; i++) { await P.run(2); got.push([P.window.__tkReplay().pos, P.window.__tkHud.reload()]); }
  const at = (t) => got.reduce((a, b) => (Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a))[1];
  assert.ok(got.every(([, v]) => v >= 0 && v <= 1));
  assert.ok(at(1090) > 0.95 && at(1152) < 0.05, `${at(1090)} ${at(1152)}`);
  assert.ok(Math.abs(at(1225) - 0.15) < 0.03 && Math.abs(at(1600) - 0.3) < 0.01, `${at(1225)} ${at(1600)}`);
  assert.equal(page(tape(START)).window.__tkHud.reload, undefined);
});

test('replay page: Shaft\'s reticle where it was; in the middle in a file without it', async () => {
  const aims = [[1000, [0, 0, 0]], [1050, [0.1, -0.05, 1]], [1500, [0.1, -0.05, 0]]].map(([ms, aim]) => ({ kind: 7, ms, aim }));
  const P = page(tape([...START, cam(1000), ...aims, inn(5000, [1])].sort((a, b) => a.ms - b.ms)));
  assert.deepEqual(P.window.__tkHud.aim(), [0, 0, 0], 'before it plays');
  await connect(P); say(P, 1);
  const got = [];
  for (let i = 0; i < 400; i++) { await P.run(2); got.push([P.window.__tkReplay().pos, P.window.__tkHud.aim()]); }
  const at = (t) => got.reduce((a, b) => (Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a))[1].map((x) => Math.round(x * 100) / 100);
  assert.deepEqual(at(1300), [0.1, -0.05, 1]);
  assert.deepEqual(at(1600), [0.1, -0.05, 0]);
  const N = page(tape([...START, cam(1000), inn(5000, [1])]));
  await connect(N); say(N, 1); await N.run(100);
  assert.deepEqual(N.window.__tkHud.aim(), [0, 0, 0]);
});

test('tape: the dot in the middle in a file without it: how high the camera was, from how far it looks down; a wall in the way, the scope: left out', () => {
  // (the game's own curve: at 0.5 1273 behind, 1597 up, at 0.25 1051 and 819; it looks 10 degrees higher; what it circles is 80 over the tank)
  const at = (ms, back, up, pitch = Math.atan2(up, back) - Math.PI / 18) => ({ kind: 3, ms, pos: [0, -back, 280 + up], rot: [-pitch, 0, 0] });
  const list = [tank(1000, 0), at(1000, 1273.1, 1596.9), at(1050, 1050.9, 819.2), at(1800, 1050.9, 819.2), at(1950, 1050.9, 819.2), at(2000, 1050.9 * 0.7, 819.2 * 0.7, 0.45), at(2050, -50, -90, 0), at(2200, 1050.9, 819.2), at(2400, 1050.9, 819.2)];
  const T = tape([...START.slice(0, 2), ...list, inn(5000, [1])]);
  assert.deepEqual([...T.dotMs], [950, 1000, 1750, 2350], 'not at 1950 (just before the wall) nor at 2200 (just after it)');
  [0.5, 0.25, 0.25, 0.25].forEach((h, i) => assert.ok(Math.abs(T.dot[i] - h) < 0.002, `${i}: ${T.dot[i]}`));
  const real = tape([...START.slice(0, 2), ...list, { kind: 8, ms: 2500, dot: 0.7 }, inn(5000, [1])]);
  assert.deepEqual([...real.dotMs], [2500], 'recorded: that one');
});

test('replay page: the dot in the middle as recorded, whatever the camera does', async () => {
  const dots = [[1000, 0.2], [1050, 0.3], [1100, 0.4], [1900, 0.1]].map(([ms, dot]) => ({ kind: 8, ms, dot }));
  const P = page(tape([...START, cam(1000), tank(1000, 0), ...dots, inn(5000, [1])].sort((a, b) => a.ms - b.ms)));
  await connect(P); say(P, 1);
  const got = [];
  for (let i = 0; i < 600; i++) { await P.run(2); got.push([P.window.__tkReplay().pos, P.window.__tkHud.dot()]); }
  const at = (t) => got.reduce((a, b) => (Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a))[1];
  assert.ok(Math.abs(at(1075) - 0.35) < 0.02 && Math.abs(at(1500) - 0.4) < 1e-6 && Math.abs(at(1950) - 0.1) < 1e-6, `${at(1075)} ${at(1500)} ${at(1950)}`);
});

test('tape: a file without the drawn tank: its way out of what was sent, a curve through places and speeds', async () => {
  const place = (x, vx, yaw) => {
    const bits = [[x * 4 + 2 ** 18, 19], [2 ** 18, 19], [800 + 2 ** 18, 19], [4096, 13], [4096, 13], [Math.round(yaw / 0.0007669904) + 4096, 13], [vx + 4096, 13], [4096, 13], [4096, 13], [0, 39], [0, 10]].map(([v, n]) => v.toString(2).padStart(n, '0')).join('');
    return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  };
  const sent = (ms, x, vx, yaw = 0) => out(ms, bytes(TANK, MOVE, [9, 9, 9, 9, 8, 8], place(x, vx, yaw)));
  // (speeding up: 0 -> 600 in a second, x = 300 t^2; then it stands; then it's somewhere else)
  const t = tape([...START, sent(2000, 0, 0), sent(2300, 27, 180, 0.3), sent(2600, 108, 360, 0.6), sent(4600, 108, 0, 0.6), sent(4800, 5000, 0)]);
  const at = (ms) => { const i = t.tankMs.indexOf(ms); assert.ok(i >= 0, `${ms}`); return [...t.tank.subarray(i * 9, i * 9 + 9)]; };
  for (const ms of [2000, 2100, 2300, 2450, 2600]) { const x = 300 * ((ms - 2000) / 1000) ** 2; assert.ok(Math.abs(at(ms)[0] - x) < 0.6, `${ms}: ${at(ms)[0]}, not ${x}`); }
  assert.equal(at(2000)[2], 200);
  const yaw = (ms) => 2 * Math.atan2(at(ms)[6], at(ms)[3]);
  assert.ok(Math.abs(yaw(2150) - 0.15) < 0.003 && Math.abs(yaw(2600) - 0.6) < 0.001);
  assert.ok(Number.isNaN(at(2100)[7]), 'the turret stays the game\'s');
  assert.deepEqual([...t.tankMs].filter((x) => x > 2600), [4600, 4800]);
});

/** Another player's place as it's sent: x y z, speed along x, angle around z, how fast that changes. */
const placed = (x, vx = 0, yaw = 0, spin = 0, y = 0) => {
  const bits = [[x * 4 + 2 ** 18, 19], [y * 4 + 2 ** 18, 19], [800 + 2 ** 18, 19], [4096, 13], [4096, 13], [yaw / 0.0007669904 + 4096, 13], [vx + 4096, 13], [4096, 13], [4096, 13], [4096, 13], [4096, 13], [spin / 0.005 + 4096, 13], [0, 10]].map(([v, n]) => Math.round(v).toString(2).padStart(n, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
};
const PLACE = '513e03aef8d44344', cmd = (ms, obj, method, at) => ({ kind: 2, ms, obj, method, at });
const alias = (ms, n, obj, method) => [inn(ms, bytes(SPACE, ALIAS, [n], obj, method)), cmd(ms, SPACE, ALIAS, 16)];

test('adaptive playback joins a held loading pose to the first report even across a gap in rendered frames', async () => {
  const pose = (ms, x) => ({ ...tank(ms, x), kind: 9, id: TARGET });
  const held = Array.from({ length: 9 }, (_, i) => pose(1000 + i * 95, 0));
  const reports = [inn(1900, bytes(TARGET, PLACE, placed(520, 800))), inn(2200, bytes(TARGET, PLACE, placed(760, 800)))];
  const build = (extra, meta = { motion: 1 }) => tape(
    [...START, cam(1500), ...held, ...reports, ...extra, inn(3000, [0])].sort((a, b) => a.ms - b.ms), meta);
  const snap = [pose(1910, 520), pose(1960, 560)];
  assert.equal(build(snap, {}).ways.ms[0], 1900, 'legacy file');
  assert.equal(build([]).ways.ms[0], 1900, 'no confirmation of the jump');
  assert.equal(build([...snap, pose(1300, 90)]).ways.ms[0], 1900, 'already driving');
  assert.equal(build([...snap, inn(1800, bytes(TARGET, SPAWNED, [0])), cmd(1800, TARGET, SPAWNED, 16)]).ways.ms[0], 1900, 'respawn');
  const T = build(snap), P = page(T);
  assert.equal(T.ways.ms[0], 1000);
  P.window.__tkTank = { quat: ['w', 'x', 'y', 'z'] };
  await connect(P); say(P, 1);
  const positions = [];
  const draw = () => {
    const ms = P.window.__tkReplay().pos;
    const p = { x: ms < 1910 ? 0 : 520, y: 0, z: 200 };
    P.window.__tkHud.hull({ lo: 0x5678, hi: 0 }, p, { w: 1, x: 0, y: 0, z: 0 });
    if (ms >= T.from && ms <= 2100) positions.push(p.x);
    P.window.requestAnimationFrame(draw);
  };
  draw();
  await P.run(2500, 8);
  assert.ok(positions.length > 50 && positions[0] > 0 && positions.at(-1) > 600);
  assert.ok(positions.every((x, i) => !i || (x >= positions[i - 1] && x - positions[i - 1] < 12)), 'no leap at the first update');
});

test('adaptive remote playback paces late position reports without following a temporary rewind', async () => {
  const l = [[2000, 0], [3450, 350], [3750, 650], [3900, 1900], [4200, 2200]]
    .map(([ms, x]) => inn(ms, bytes(TARGET, PLACE, placed(x, 1000))));
  for (let ms = 2000; ms <= 4200; ms += 20) {
    const x = ms - 2000 - (ms >= 3500 && ms < 3900 ? 1100 : 0);
    l.push({ ...tank(ms, x), kind: 9, id: TARGET });
  }
  const list = [...START, cam(1200), ...l, inn(5000, [0])].sort((a, b) => a.ms - b.ms);
  const T = tape(list, { motion: 1 }), P = page(T);
  assert.deepEqual([...tape(list).ways.ms], [2000, 3450, 3750, 3900, 4200], 'legacy timing unchanged');
  P.window.__tkTank = { quat: ['w', 'x', 'y', 'z'] };
  await connect(P); say(P, 1);
  const seen = [];
  const draw = () => {
    const p = { x: 0, y: 0, z: 200 };
    P.window.__tkHud.hull({ lo: 0x5678, hi: 0 }, p, { w: 1, x: 0, y: 0, z: 0 });
    const ms = P.window.__tkReplay().pos;
    if (ms > 2300 && ms < 4100) seen.push([ms, p.x]);
    P.window.requestAnimationFrame(draw);
  };
  draw();
  await P.run(4500, 10);
  assert.ok(seen.length > 100 && seen.every(([ms, x]) => Math.abs(x - (ms - 2030)) < 12));
});

test('adaptive remote playback spaces uneven reports of a steady turn in place', () => {
  const reports = [0, 150, 360, 400, 600, 750].map((dt, i) =>
    inn(2000 + dt, bytes(TARGET, PLACE, placed(0, 0, 0.45 * i, 3))));
  const { ways } = tape([...START, ...reports], { motion: 1 });
  assert.equal(ways.ms.length, reports.length);
  assert.ok(ways.ms.every((ms, i) => Math.abs(ms - 2000 - i * 150) < 30), String(ways.ms));
});

test('adaptive remote turret catch-up uses the held time around the turn, without moving a shot or crossing a gap', () => {
  // After a long hold straight ahead the remote model catches up in steps
  // every 30 ms, then holds the new direction. The barrel elevation is separate.
  const steps = [0, -0.48, -1.06, -1.59, -2.01, -2.33, -2.57, -2.73, -2.84, -2.92, -2.97, -3.01, -3.05];
  const poses = [];
  for (let ms = 1000; ms <= 3450; ms += ms < 2000 || ms >= 2360 ? 100 : 30) {
    const a = steps[Math.max(0, Math.min(steps.length - 1, (ms - 2000) / 30))];
    poses.push({ ...tank(ms, 40, [a, 0.2]), kind: 9, id: TARGET });
  }
  const angles = (samples, extra = []) => {
    const { seen } = tape([...START, cam(1000), ...samples, ...extra, inn(3800, [0])].sort((a, b) => a.ms - b.ms), { motion: 1 });
    return Array.from(seen.ms, (ms, i) => {
      assert.equal(seen.v[i * 9 + 8], Math.fround(0.2));
      return seen.v[i * 9 + 7];
    });
  };
  const turned = angles(poses);
  assert.equal(turned[0], 0);
  assert.equal(turned.at(-1), Math.fround(-3.05));
  assert.ok(turned.every((v, i) => !i || (v <= turned[i - 1] && turned[i - 1] - v < (poses[i].ms - poses[i - 1].ms) * 0.002)));
  assert.equal(poses[10].turret[0], 0);
  const shotAt = pack(2120, ['ffffffff80000009', RAIL[1], bytes(TARGET, f32(2000), f32(500), f32(300))]);
  const firing = angles(poses, shotAt);
  assert.equal(firing[8], 0, 'do not start earlier when the correction includes a shot');
  assert.ok(firing[14] < -1.9);
  assert.equal(angles(poses.filter(x => x.ms !== 1900))[8], 0, 'a sampling gap breaks the hold');
  assert.equal(angles(poses, [inn(1995, bytes(TARGET, SPAWNED, [0])), cmd(1995, TARGET, SPAWNED, 16)])[8], 0);
});

test('adaptive remote corrections smooth the short way around a turret wrap and stop at life boundaries', () => {
  const samples = [];
  for (let i = 0; i <= 30; i++) {
    const gun = i < 10 ? 3 : i < 20 ? -3 : 1;
    samples.push({ ...tank(2000 + i * 10, i < 10 ? 0 : i < 20 ? 50 : 100, [gun, 0.1]), kind: 9, id: TARGET });
  }
  const list = [...START, ...samples, inn(2195, bytes(TARGET, SPAWNED, [0])), cmd(2195, TARGET, SPAWNED, 16)].sort((a, b) => a.ms - b.ms);
  const { seen } = tape(list, { motion: 1 });
  const x = i => seen.v[i * 9], gun = i => seen.v[i * 9 + 7];
  assert.ok(x(9) > 0 && x(10) - x(9) < 10 && x(10) < 50);
  assert.ok(Math.abs(gun(10) + 2 * Math.PI - gun(9)) < 0.05 && Math.abs(gun(9)) > 3);
  assert.deepEqual([x(19), x(20), gun(19), gun(20)], [50, 100, -3, 1]);
  assert.ok(samples[9].turret[0] === 3 && samples[10].pos[0] === 50);
});

test('tape: the other tanks\' places out of the packets: written out or by alias, several in one, before and after something else; what only looks like one isn\'t', () => {
  const l = [...START, inn(2000, bytes(TARGET, PLACE, placed(100))), ...alias(2050, 7, TARGET, PLACE), ...alias(2060, 8, TARGET, '6e9c40477fdfadcc'), ...alias(2070, 9, TANK, PLACE),
    inn(2300, bytes([8, 1, 2], [7], placed(130), [9], placed(500))),
    // (something listed with places around it, its own end isn't written anywhere)
    inn(2600, bytes([7], placed(160), GUN, CHARGE, [1, 2, 3, 250], [9], placed(530))), cmd(2600, GUN, CHARGE, 40),
    inn(2900, bytes([7], placed(60000))), inn(3000, bytes([7], placed(190))), inn(3100, bytes([99], placed(1)))];
  const { ways: w } = tape(l), of = (k) => Array.from({ length: w.at[k + 1] - w.at[k] }, (_x, i) => w.v[(w.at[k] + i) * 15]);
  assert.deepEqual(w.ids, [`${0x5678},0`, `${0x1234},0`]);
  assert.deepEqual([of(0), of(1)], [[100, 130, 160, 190], [500, 530]]);
  assert.deepEqual(tape([...START, cam(3000)]).ways.ids, [], 'nobody else');
});

test('replay page: another tank drives as steadily as it did, though its places come 3 times a second and late by turns; dead and back it\'s the game\'s', async () => {
  // 1200 units a second along x, turning 0.5 a second; the server sends every 50 ms what it has
  const late = [0, 45, 10, 30, 49, 5, 38, 20, 0, 44, 12, 31], l = [];
  for (let i = 0; i < 12; i++) { const t = 2000 + i * 300; l.push(inn(t + late[i], bytes(TARGET, PLACE, placed(((t - 2000) / 1000) * 1200, 1200, 0.5 * ((t - 2000) / 1000), 0.5)))); }
  l.push(inn(5400, bytes(TARGET, KILLED, [0])), cmd(5400, TARGET, KILLED, 16), inn(8000, bytes(TARGET, PLACE, placed(-9000))), inn(8300, bytes(TARGET, PLACE, placed(-9000))), inn(9900, [1]));
  const P = page(tape([...START, cam(1200), ...l].sort((a, b) => a.ms - b.ms)));
  P.window.__tkTank = { quat: ['w', 'x', 'y', 'z'] };
  await connect(P); say(P, 1);
  const seen = [];
  const f = () => { const p = { x: 77, y: 5, z: 6 }, r = { w: 1, x: 0, y: 0, z: 0 }; P.window.__tkHud.hull({ lo: 0x5678, hi: 0 }, p, r); P.window.__tkHud.hull(undefined, p, r); seen.push([P.window.__tkReplay().pos, p.x, 2 * Math.atan2(r.z, r.w), Math.hypot(r.w, r.x, r.y, r.z)]); P.window.requestAnimationFrame(f); };
  f();
  await P.run(9000, 8);
  const some = (a, b) => seen.filter((x) => x[0] > a && x[0] < b), d = some(2500, 5000), off = d.map((x) => x[1] - ((x[0] - 2000) / 1000) * 1200), mid = off.reduce((s, x) => s + x, 0) / off.length;
  assert.ok(off.every((x) => Math.abs(x - mid) < 12) && Math.abs(mid) < 90, `on its way: ${Math.min(...off)} .. ${Math.max(...off)}`);
  const v = d.slice(1).map((x, i) => ((x[1] - d[i][1]) / (x[0] - d[i][0])) * 1000).filter(Number.isFinite);
  assert.ok(d.length > 200 && v.filter((x) => Math.abs(x - 1200) > 260).length < v.length / 50, `its speed: ${Math.min(...v)} .. ${Math.max(...v)}`);
  assert.ok(d.every((x) => Math.abs(x[2] - 0.5 * ((x[0] - 2000) / 1000)) < 0.05 && Math.abs(x[3] - 1) < 1e-6), 'turning');
  assert.ok(some(6000, 7900).every((x) => x[1] === 77), 'dead: where the game has it');
  assert.ok(some(8100, 8250).every((x) => x[1] === -9000), 'back, somewhere else: at once');
  assert.ok(some(0, 1900).every((x) => x[1] === 77) && P.window.__tkReplay().errors === 0);
});

test('tape: another tank as drawn: the jump where the recorder\'s game put its guess right is taken out, into the way around it (0.6 s before, 0.6 s after); braking, a hit, a gap, a tank put somewhere else stay as they are', () => {
  // 600 units a second along x, a sample every 50 ms; at sample 20 the game puts it 40 units further and turns hull and turret by 0.2; at 40 it runs into a wall; for 5 s it isn't drawn and is 500 units on then
  const make = () => Array.from({ length: 80 }, (_x, i) => {
    const x = (i < 40 ? i * 30 : 1200) + (i >= 20 ? 40 : 0) + (i >= 50 ? 500 : 0), a = i >= 20 ? 0.2 : 0;
    return [1000 + i * 50 + (i >= 50 ? 5000 : 0), x, 7, 200, Math.cos(a / 2), 0, 0, Math.sin(a / 2), 1 + a, 0.05];
  });
  const raw = make(), l = make(), n = steady(l);
  assert.equal(n, 3, 'place, hull, turret: once each');
  const step = (s, i) => s[i][1] - s[i - 1][1], yaw = (s) => 2 * Math.atan2(s[7], s[4]);
  assert.equal(step(raw, 20), 70);
  for (let i = 1; i < 40; i++) assert.ok(Math.abs(step(l, i) - 30) < 3, `${i}: ${step(l, i)} units in its step`);
  for (let i = 1; i < 50; i++) assert.ok(Math.abs(yaw(l[i]) - yaw(l[i - 1])) < 0.015 && Math.abs(l[i][8] - l[i - 1][8]) < 0.015, `${i}: turning`);
  const half = 40 * 0.4686; // (smoothstep 25 ms before the middle of 1.2 s)
  assert.ok(Math.abs(l[19][1] - raw[19][1] - half) < 0.01 && Math.abs(l[20][1] - raw[20][1] + half) < 0.01, 'half of it before the jump, half after');
  assert.ok(Math.abs(yaw(l[19]) - 0.2 * 0.4686) < 2e-3 && Math.abs(yaw(l[20]) - 0.2 * 0.5314) < 2e-3 && Math.abs(l[19][8] - 1 - 0.2 * 0.4686) < 1e-4 && Math.abs(l[20][8] - 1 - 0.2 * 0.5314) < 1e-4, 'hull and turret the same way');
  for (const i of [0, 5, 7, 32, 39, 40, 41, 49, 50, 60, 79]) assert.deepEqual(l[i], raw[i], `${i}: untouched (more than 0.6 s from it, the wall, the gap)`);
  assert.ok(l.every((s) => Math.abs(Math.hypot(s[4], s[5], s[6], s[7]) - 1) < 1e-9 && s[2] === 7 && s[9] === 0.05));
  assert.equal(steady(l), 0, 'nothing left');
  // (a jump 0.2 s after the first sample and 0.1 s before a gap: only as far as the samples go, none of them beyond; 1000 units at once = it was put somewhere else)
  const short = () => Array.from({ length: 30 }, (_x, i) => [1000 + i * 50 + (i >= 7 ? 3000 : 0), i * 30 + (i >= 5 ? 40 : 0) + (i >= 20 ? 1000 : 0), 7, 200, 1, 0, 0, 0, 1, 0.05]), s0 = short(), s1 = short();
  assert.equal(steady(s1), 1);
  assert.deepEqual([s1[0], s1[6], s1[7], s1[19], s1[20]], [s0[0], s0[6], s0[7], s0[19], s0[20]], 'the first one, the last before the gap, behind it, the put one');
  for (let i = 1; i < 7; i++) assert.ok(step(s1, i) > 30 && step(s1, i) < 45, `${i}: ${step(s1, i)}`);
  assert.equal(step(s1, 20), 1030);
  // (through tape(): the samples it hands on are the steady ones)
  const T = tape([...START, cam(900), ...raw.map((s) => ({ kind: 9, ms: s[0], id: TARGET, pos: s.slice(1, 4), quat: s.slice(4, 8), turret: s.slice(8) })), inn(9000, [1])]);
  assert.ok(Math.abs(T.seen.v[19 * 9] - l[19][1]) < 0.01 && Math.abs(T.seen.v[19 * 9] - raw[19][1]) > 18);
});
test('tape: the recorder\'s game ran at one frame a second for a while: a tank written down once a second didn\'t stand in between; those lonely samples go, the gap is "not known" (a cut), a tank that did stand keeps its gap', async () => {
  const { lostWays } = require('../../src/replay-tape.js');
  // (a circle of 125 units round 1900 / -390, 490 units a second, 20 times a second; then one sample a second for 6 s; then 20 a second again, somewhere else)
  const at = (ms) => { const a = (ms / 1000) * 3.92; return [ms, 1900 + 125 * Math.cos(a), -390 + 125 * Math.sin(a), 384, 1, 0, 0, 0, 0, 0]; };
  const l = [];
  for (let t = 1000; t <= 3000; t += 50) l.push(at(t));
  for (let t = 4000; t <= 9000; t += 1000) l.push(at(t + 130));
  for (let t = 10000; t <= 10500; t += 50) l.push([t, 5000, 0, 100, 1, 0, 0, 0, 0, 0]);
  // (stood for 2 s, then on from there; a hitch of 150 ms while it drove on; a short pair between two hitches)
  l.push([12500, 5000, 0, 100, 1, 0, 0, 0, 0, 0]);
  for (let t = 12550; t <= 13000; t += 50) l.push([t, 5000 + (t - 12500), 0, 100, 1, 0, 0, 0, 0, 0]);
  for (let t = 13150; t <= 13200; t += 50) l.push([t, 5000 + (t - 12500), 0, 100, 1, 0, 0, 0, 0, 0]);
  for (let t = 13400; t <= 14000; t += 50) l.push([t, 5000 + (t - 12500), 0, 100, 1, 0, 0, 0, 0, 0]);
  const n = l.length, cuts = lostWays(l);
  assert.equal(l.length, n - 6 - 2, 'the six lonely ones and the short pair are gone');
  assert.ok(!l.some((x) => (x[0] > 3000 && x[0] < 10000) || (x[0] > 13000 && x[0] < 13400)));
  assert.deepEqual(cuts, [6500, 13200], 'not known in the two gaps; where it stood (10500 - 12500): no cut');
  // (a death in a gap: that cut is there already; the list's ends are kept however short)
  const m = [[1000, 0, 0, 0, 1, 0, 0, 0, 0, 0], [3000, 900, 0, 0, 1, 0, 0, 0, 0, 0], [3050, 910, 0, 0, 1, 0, 0, 0, 0, 0]];
  assert.deepEqual([lostWays(m, [2000]), m.length, lostWays(m), lostWays([]), lostWays([m[0]])], [[], 3, [2000], [], []]);
  // (through tape() and the page: the tank is the game's own in the gap, not standing at its last sample and leaping to the next)
  const T = tape([...START, cam(900), ...l.map((x) => ({ kind: 9, ms: x[0], id: TARGET, pos: x.slice(1, 4), quat: x.slice(4, 8), turret: x.slice(8) })), inn(15000, [1])]);
  assert.deepEqual([T.seen.ms.length, [...T.seen.cuts]], [l.length, [6500, 13200]]);
});
test('replay page: another tank in a new file: where it is and which way it points = the curve through what was sent, how it leans and its turret = as the recorder\'s game drew it; no place sent: all as drawn', async () => {
  // sent: along x at 1200 a second, pointing straight. Drawn: 50 units to the side, turned by 0.3, leaning back by 0.1, 20 times a second, the turret turning; killed at 4000, back at 6000 somewhere else
  const tilted = [Math.cos(0.15) * Math.cos(0.05), Math.cos(0.15) * Math.sin(0.05), Math.sin(0.15) * Math.sin(0.05), Math.sin(0.15) * Math.cos(0.05)]; // (around z by 0.3, then x by 0.1)
  const l = [], seenAs = (ms, x, y, turn) => ({ kind: 9, ms, id: TARGET, pos: [x, y, 200], quat: tilted, turret: [turn, 0.05] });
  for (let i = 0; i < 7; i++) { const t = 2000 + i * 300; l.push(inn(t, bytes(TARGET, PLACE, placed(((t - 2000) / 1000) * 1200, 1200)))); }
  for (let t = 2500; t <= 3900; t += 50) l.push(seenAs(t, ((t - 2000) / 1000) * 1200, 50, (t - 2500) / 1000));
  l.push(inn(4000, bytes(TARGET, KILLED, [0])), cmd(4000, TARGET, KILLED, 16), inn(6000, bytes(TARGET, SPAWNED, [0])), cmd(6000, TARGET, SPAWNED, 16));
  // (killed, it goes on saying where its wreck is: slower, then standing, until it's back)
  l.push(inn(4200, bytes(TARGET, PLACE, placed(2500, 300))), inn(4500, bytes(TARGET, PLACE, placed(2590, 300))), inn(5000, bytes(TARGET, PLACE, placed(2600))), inn(5800, bytes(TARGET, PLACE, placed(2600))));
  for (let t = 6100; t <= 6500; t += 50) l.push(seenAs(t, -3000, 0, 1));
  l.push(seenAs(7500, -3000, 0, 1), seenAs(7550, -2990, 0, 1), inn(9000, [1]));
  const T = tape([...START, cam(1200), ...l].sort((a, b) => a.ms - b.ms));
  assert.deepEqual([T.seen.ids, [...T.seen.at], [...T.seen.cuts], [...T.seen.cutAt]], [['22136,0'], [0, 40], [4000, 6000], [0, 2]]);
  assert.deepEqual([T.ways.ids, [...T.ways.v].filter((_x, i) => i % 15 === 14).slice(5)], [['22136,0'], [1, 1, 1, 3, 2, 0]], 'the way goes on through the kill (3500, 3800, wreck: 4200, 4500, 5000, 5800) and ends where it comes back');
  const P = page(T);
  P.window.__tkTank = { quat: ['w', 'x', 'y', 'z'], pos: 'pos', rot: 'rot', mount: 'mount', turn: 'turn', up: 'up' };
  await connect(P); say(P, 1);
  const seen = [], id = { lo: 0x5678, hi: 0 };
  const f = () => {
    const hull = { pos: { x: 77, y: 5, z: 6 }, rot: { w: 1, x: 0, y: 0, z: 0 }, mount: { x: 0, y: 0, z: 0 } }, gun = { turn: -2, up: 0 };
    P.window.__tkHud.hull(id, hull.pos, hull.rot); P.window.__tkHud.gun(id, gun, hull);
    seen.push([P.window.__tkReplay().pos, hull.pos.x, hull.pos.y, gun.turn, gun.up, hull.rot.w, hull.rot.x, hull.rot.y, hull.rot.z]); P.window.requestAnimationFrame(f);
  };
  f();
  await P.run(8500, 8);
  assert.equal(P.window.__tkReplay().errors, 0);
  const some = (a, b) => seen.filter((x) => x[0] > a && x[0] < b), d = some(2800, 3880), on = some(2800, 3700);
  assert.ok(on.length > 80 && on.every((x) => Math.abs(x[1] - ((x[0] - 30 - 2000) / 1000) * 1200) < 12 && Math.abs(x[2]) < 0.5), 'on the curve, not where it was drawn beside it');
  assert.ok(on.every((x) => Math.abs(x[5] - Math.cos(0.05)) < 1e-3 && Math.abs(x[6] - Math.sin(0.05)) < 1e-3 && Math.abs(x[7]) < 1e-3 && Math.abs(x[8]) < 1e-3), 'pointing as the curve does, leaning back as it was drawn');
  assert.ok(d.every((x) => Math.abs(x[3] - (x[0] - 2500) / 1000) < 0.01 && Math.abs(x[4] - 0.05) < 1e-6), 'its turret and barrel too');
  assert.ok(some(2300, 2490).every((x) => Math.abs(x[2]) < 1 && x[1] !== 77 && Math.abs(x[6]) < 1e-6), 'before the first one: the curve alone');
  const over = some(2500, 2800).map((x) => x[6]);
  assert.ok(over.every((y, i) => !i || y >= over[i - 1] - 1e-6) && over[0] < 0.02, 'it begins to lean without a jump');
  assert.ok(some(3900, 3950).every((x) => Math.abs(x[2]) < 1), 'the last sample before it is killed: still on the curve, which goes on');
  const dying = some(3700, 4600);
  assert.ok(dying.length > 80 && dying.every((x, i) => !i || (x[1] - dying[i - 1][1] > -0.5 && x[1] - dying[i - 1][1] < 20)), 'killed: the wreck goes on along the way, no jump');
  assert.ok(some(4250, 4480).every((x) => x[1] > 2480 && x[1] < 2600) && some(5100, 5750).every((x) => Math.abs(x[1] - 2600) < 3), 'where the wreck says it is');
  assert.ok(some(5830, 5990).length > 10 && some(5880, 5990).every((x) => x[1] === 77 && x[3] === -2), 'nothing said any more: the game\'s own');
  assert.ok(some(6350, 6500).every((x) => x[1] === -3000 && x[3] === 1), 'back');
  assert.ok(some(6600, 7400).every((x) => x[1] === -3000 && x[3] === 1), 'it stood: nothing written, still there');
  // (an old file: no such samples, the curve as ever)
  assert.deepEqual(tape([...START, cam(1200), ...l.filter((x) => x.kind !== 9)]).seen.ids, []);
});
test('replay page: a tank that is the game\'s own (no way known) and is put right by the game in one frame: drawn from where it was to where it is over 0.2 s; driving on, the game\'s own untouched', async () => {
  // two places, then nothing is said: the game's own. It drives 4 units a frame; at frame 150 the game puts it 40 units on, at 300 it turns it by 0.5; at 450 it's back somewhere else
  const P = page(tape([...START, cam(1200), inn(2000, bytes(TARGET, PLACE, placed(0, 0))), inn(2300, bytes(TARGET, PLACE, placed(0, 0))), inn(9000, [1])]));
  P.window.__tkTank = { quat: ['w', 'x', 'y', 'z'], pos: 'pos', rot: 'rot', mount: 'mount', turn: 'turn', up: 'up' };
  await connect(P); say(P, 1);
  const seen = [], id = { lo: 0x5678, hi: 0 }; let n = -1;
  const f = () => {
    if (P.window.__tkReplay().pos > 2700) n++;
    const a = n >= 300 ? 0.5 : 0, x = 1000 + Math.max(0, n) * 4 + (n >= 150 ? 40 : 0) + (n >= 450 ? 5000 : 0), hull = { pos: { x, y: 5, z: 6 }, rot: { w: Math.cos(a / 2), x: 0, y: 0, z: Math.sin(a / 2) } };
    P.window.__tkHud.hull(id, hull.pos, hull.rot);
    if (n >= 0) seen.push([n, hull.pos.x, x, 2 * Math.atan2(hull.rot.z, hull.rot.w), a]);
    P.window.requestAnimationFrame(f);
  };
  f();
  await P.run(7500, 8);
  assert.ok(seen.length > 500 && P.window.__tkReplay().errors === 0);
  const of = (a, b) => seen.filter((x) => x[0] >= a && x[0] < b), step = (l, j) => l.slice(1).map((x, i) => x[j] - l[i][j]);
  assert.ok(of(2, 150).every((x) => x[1] === x[2] && x[3] === 0), 'driving: the game\'s own');
  assert.ok(step(of(140, 200), 1).every((d) => d > -1e-9 && d < 7), 'put 40 units on: no frame with more than 7');
  assert.ok(Math.abs(of(150, 151)[0][1] - of(150, 151)[0][2] + 40) < 4.5 && of(180, 300).every((x) => x[1] === x[2]), 'from where it was, there after 0.2 s');
  assert.ok(step(of(290, 350), 3).every((d) => d > -1e-9 && d < 0.04) && of(330, 450).every((x) => Math.abs(x[3] - 0.5) < 1e-9 && x[1] === x[2]), 'turned by 0.5: the same');
  assert.ok(of(450, 500).every((x) => x[1] === x[2]), 'back somewhere else: there at once');
});
test('replay page: nothing said of a driving tank for 1.5 s: the game\'s own way turns into the way to its next place, no leap when that comes; over 3 s, or it can\'t have got there: the game\'s own', async () => {
  // 1000 a second along x; places at 2000 and 2300, the next one only at 3800 and 150 units to the side, where the game didn't have it
  const l = [[2000, 0, 0], [2300, 300, 0], [3800, 1800, 150], [4100, 2100, 150]].map(([t, x, y]) => inn(t, bytes(TARGET, PLACE, placed(x, 1000, 0, 0, y))));
  const T = tape([...START, cam(1200), ...l, inn(9000, [1])]), kinds = (t) => [...t.ways.v].filter((_x, i) => i % 15 === 14);
  assert.deepEqual(kinds(T), [1, 4, 1, 0]);
  const far = (t, x) => tape([...START, cam(1200), ...[[2000, 0], [2300, 300], [t, x], [t + 300, x + 300]].map(([ms, at]) => inn(ms, bytes(TARGET, PLACE, placed(at, 1000)))), inn(9000, [1])]);
  assert.deepEqual([kinds(far(5400, 3400)), kinds(far(3300, 2400))], [[1, 0, 1, 0], [1, 0, 1, 0]], '3.1 s; 2100 units in a second');
  const P = page(T);
  P.window.__tkTank = { quat: ['w', 'x', 'y', 'z'], pos: 'pos', rot: 'rot', mount: 'mount', turn: 'turn', up: 'up' };
  await connect(P); say(P, 1);
  const seen = [], id = { lo: 0x5678, hi: 0 };
  const f = () => {
    // (the game: straight on, and at once where the place says when it comes)
    const t = P.window.__tkReplay().pos, hull = { pos: { x: t - 2000, y: t >= 3800 ? 150 : 0, z: 200 }, rot: { w: 1, x: 0, y: 0, z: 0 } };
    P.window.__tkHud.hull(id, hull.pos, hull.rot);
    seen.push([t, hull.pos.x, hull.pos.y]); P.window.requestAnimationFrame(f);
  };
  f();
  await P.run(4500, 8);
  const of = (a, b) => seen.filter((x) => x[0] > a && x[0] < b), all = of(2100, 4400), step = (j) => all.slice(1).map((x, i) => x[j] - all[i][j]);
  assert.ok(all.length > 250 && P.window.__tkReplay().errors === 0);
  assert.ok(step(1).every((d) => d > 4 && d < 12) && step(2).every((d) => d > -0.01 && d < 2.5), 'no frame with a leap, forwards or to the side');
  assert.ok(of(2400, 2600).every((x) => Math.abs(x[2]) < 5) && of(3000, 3100).every((x) => x[2] > 15 && x[2] < 80) && of(3790, 4400).every((x) => Math.abs(x[2] - 150) < 2), 'the game\'s own at first, at the next place when it comes');
});
test('replay page: another turret: where a message puts it right it doesn\'t jump', async () => {
  const { P, S } = await following(), seen = [];
  const gun = { turn: 0 }, hull = { pos: { x: 0, y: 0, z: 0 }, rot: { w: 1, x: 0, y: 0, z: 0 }, mount: { x: 0, y: 0, z: 0 } };
  let a = 0, t = 0;
  const f = () => { const p = S().pos; a += p - t < 100 ? (p - t) * 0.001 : 0; t = p; if (seen.length === 100) a += 0.3; gun.turn = a; P.window.__tkHud.gun({ lo: 9, hi: 9 }, gun, hull); seen.push([a, gun.turn]); P.window.requestAnimationFrame(f); };
  f();
  await P.run(2000, 8);
  const step = seen.slice(1).map((x, i) => x[1] - seen[i][1]);
  assert.ok(seen.length > 200 && Math.max(...step.slice(20)) < 0.04, `${Math.max(...step.slice(20))}`);
  assert.ok(Math.abs(seen[160][0] - seen[160][1]) < 0.01 && Math.abs(seen[95][0] - seen[95][1]) < 0.02, 'and gets there');
});

test('tape: only a valid final placing reaches the results panel', () => {
  const place = (place, of, result = 'win') => tape(START, { entry: { place, of, result } }).placing;
  assert.deepEqual(place(3, 4), { place: 3, of: 4 });
  assert.deepEqual(place(1, 23, 'dm'), { place: 1, of: 23 });
  for (const bad of [[1, 4, 'left'], [4, 3], [0, 2], ['1', 2], [1, '<img>'], [1.5, 3], [1, 100000]]) {
    assert.equal(place(...bad), null);
  }
});

test('tape: whose eyes: the recorder\'s id and team, his numbers; only numbers (they\'re written into the page)', () => {
  const of = (entry) => { const t = tape(START, { entry }); return [t.me, t.alfa, t.my]; };
  assert.deepEqual(of({ acc: '11', players: [{ id: '1', team: 'TEAM_B' }, { id: '100000002', team: 'TEAM_A', me: true }] }), [[2, 1], true, null]);
  assert.deepEqual(of({ acc: 'ffffffff', players: [{ id: '1', team: 'TEAM_A' }] }), [[-1, 0], false, null]);
  for (const bad of [undefined, null, 'x', {}, { acc: '<b>', players: 'x' }, { acc: 5, players: [null, { me: true, id: {} }] }]) assert.deepEqual(of(bad), [null, false, null]);
  const my = { dealt: 5, hits: '<img src=x>', taken: NaN, other: 1, sup: { MINE: 2, '<b>': 1, NITRO: 'x' }, multi: { 2: 1, a: 1 } };
  assert.deepEqual(of({ my })[2], { dealt: 5, sup: { MINE: 2 }, multi: { 2: 1 } });
});

test('replay page: the client\'s script runs there for the HUD, and reaches nobody', async () => {
  const code = `const { ipcRenderer: i } = require('electron');
    window.seen = { version: i.sendSync('tk:version'), s: i.sendSync('tk:settings-get'), other: i.sendSync('tk:accounts') };
    i.send('tk:settings-save', { a: 1 }); i.send('tk:log', 'hello'); i.on('x', () => {}); i.once('y', () => {});
    window.font = i.invoke('tk:font', 'Rubik'); window.never = i.invoke('tk:history-get');
    window.__tkHud = { mine: 1, cam: 'the client\\'s own' };`;
  const P = page({ ...tape(START), me: [7, 0], alfa: true, my: { dealt: 5 } }, { code, settings: { custom: true }, version: '1.2.3' });
  const w = P.window;
  assert.deepEqual([w.seen.version, w.seen.s.settings, w.seen.other], ['1.2.3', { custom: true }, null]);
  assert.equal(w.seen.s.replay, true);
  assert.deepEqual(P.sent, ['tk:rp-say', 'tk:rp-font']);
  assert.deepEqual(P.said, [['client', 'hello']]);
  assert.equal(await w.font, 'Rubik');
  assert.equal(await Promise.race([w.never, new Promise((r) => setTimeout(r, 20, 'nothing'))]), 'nothing');
  assert.deepEqual([w.__tkHud.mine, typeof w.__tkHud.cam, w.__tkHud._myEnd, w.__tkRpMe, w.__tkRpAlfa], [1, 'function', { dealt: 5 }, [7, 0], true]);
  assert.equal(w.__tkHud.reload, undefined, 'no reload bar in this file');
  // (a script that breaks: the game's own HUD)
  const Q = page(tape(START), { code: 'throw new Error("no")', settings: {}, version: '1' });
  assert.equal(typeof Q.window.__tkHud.cam, 'function');
});

/** A key in the replay window, then everything that follows from it (a jump runs on a MessageChannel: real time). */
async function press(P, code, ms = 100) {
  for (const f of P.hears.keydown) f({ type: 'keydown', code, cancelable: true, preventDefault() {}, stopImmediatePropagation() {} });
  for (let i = 0; i < 400; i++) { await new Promise((r) => { setImmediate(r); }); if (P.window.__tkReplay().jumping) await P.run(2); else break; }
  await P.run(ms);
}
/** 40 s: something that counts every 5 s (its second), movement (0xee, its second) every second. */
const LONG = () => [...START, ...Array.from({ length: 38 }, (_x, i) => i + 2).flatMap((n) => [inn(n * 1000, [0xee, n]), ...(n % 5 ? [] : [inn(n * 1000 + 1, [0xaa, n]), { kind: 2, ms: n * 1000 + 1, obj: TANK, method: FIRE, at: 0 }])])];

test('tape: what is movement only is marked: nothing listed behind it; never the first two packets', () => {
  const t = tape([...LONG(), out(39500, bytes(TANK, MOVE, Buffer.alloc(29)))]), l = steps(t).map((x, i) => [x.b.subarray(3).toString('hex'), t.light[i]]);
  assert.deepEqual(l.slice(0, 2).map((x) => x[1]), [0, 0]);
  assert.ok(l.filter((x) => x[0].startsWith('ee')).every((x) => x[1] === 1) && l.filter((x) => x[0].startsWith('aa')).every((x) => x[1] === 0));
  assert.equal(l.at(-1)[1], 1, 'the own tank\'s way');
});

test('replay page: pause stands still, one frame on, play goes on', async () => {
  const P = page(tape(LONG())), at = () => P.window.__tkReplay().pos;
  await connect(P);
  say(P, 1);
  await P.run(4000);
  await press(P, 'Space');
  const a = at();
  await P.run(3000);
  assert.equal(at(), a);
  assert.equal(P.said.at(-1).join(' '), 'sound off');
  await press(P, 'Period');
  assert.ok(Math.abs(at() - a - 17) <= 1, `one frame: ${at() - a}`);
  await press(P, 'Space', 1000);
  assert.ok(Math.abs(at() - a - 1017) < 20, `${at() - a}`);
  assert.equal(P.said.at(-1).join(' '), 'sound on');
});

test('replay page: a jump forward gives the game everything but old movement, and goes on from there', async () => {
  const P = page(tape(LONG()));
  await connect(P);
  say(P, 1);
  await P.run(3000);
  const had = P.got.length, from = P.window.__tkReplay().pos;
  for (let i = 0; i < 6; i++) for (const f of P.hears.keydown) f({ type: 'keydown', code: 'ArrowRight', cancelable: true, preventDefault() {}, stopImmediatePropagation() {} }); // (6 x 5 s, asked at once)
  await press(P, 'F1', 0);
  const s = P.window.__tkReplay(), got = P.got.slice(had).map((x) => x[1]);
  assert.ok(!s.jumping && Math.abs(s.pos - from - 30000) < 20, `${from} -> ${s.pos}`);
  assert.deepEqual(got.filter((x) => x.startsWith('aa')), [5, 10, 15, 20, 25, 30].map((n) => `aa${n.toString(16).padStart(2, '0')}`));
  const moved = got.filter((x) => x.startsWith('ee')).map((x) => parseInt(x.slice(2), 16)).filter((n) => n > 8); // (up to 8: the first key's own goal)
  assert.ok(moved[0] * 1000 >= s.pos - 16000 && moved[0] * 1000 < s.pos - 13000 && moved.at(-1) === Math.floor(s.pos / 1000), `movement ${moved}`);
});

test('replay page: a long jump: far before its goal the game makes no particles (nobody sees them), in its last 15 s and while it plays it does', async () => {
  const P = page(tape(LONG())), seen = [];
  await connect(P); say(P, 1);
  await P.run(3000);
  const f = () => { seen.push([P.window.__tkReplay().pos, P.window.__tkRpFx()]); P.window.requestAnimationFrame(f); };
  f();
  await P.run(200);
  assert.ok(seen.length > 20 && seen.every((x) => !x[1]), 'playing');
  seen.length = 0;
  for (let i = 0; i < 6; i++) for (const g of P.hears.keydown) g({ type: 'keydown', code: 'ArrowRight', cancelable: true, preventDefault() {}, stopImmediatePropagation() {} });
  await press(P, 'F1', 0);
  const goal = P.window.__tkReplay().pos, off = seen.filter((x) => x[1]), on = seen.filter((x) => !x[1]);
  assert.ok(off.length >= 1 && off.every((x) => x[0] <= goal - 15000 + 20), `none: ${off.map((x) => x[0])}, the goal ${goal}`);
  assert.ok(on.filter((x) => x[0] > goal - 15000 + 20).length > 50 && seen.filter((x) => x[0] > goal - 15000 + 20).every((x) => !x[1]), 'the last seconds: all of them');
  seen.length = 0;
  await P.run(200);
  assert.ok(seen.length > 20 && seen.every((x) => !x[1]), 'playing again');
});

test('a long jump: a far step ends 1 ms after a tank was killed that comes back (some steps over it left it without turret and name for good), its last time only; not after one that doesn\'t', async () => {
  const died = (ms, back) => [inn(ms, bytes(TARGET, KILLED, [0])), cmd(ms, TARGET, KILLED, 16), inn(back, bytes(TARGET, SPAWNED, [0])), cmd(back, TARGET, SPAWNED, 16)];
  const gone = [inn(11000, bytes(OTHER, KILLED, [0])), cmd(11000, OTHER, KILLED, 16)];
  const T = tape([...LONG(), ...died(5000, 7000), ...died(9000, 12000), ...gone].sort((x, y) => x.ms - y.ms));
  assert.deepEqual([[...T.reborn], [...T.rebornOf]], [[5000, 9000], [0, 0]]);
  const P = page(T), seen = [];
  await connect(P); say(P, 1);
  await P.run(3000);
  const f = () => { seen.push(P.window.__tkReplay().pos); P.window.requestAnimationFrame(f); };
  f();
  for (let i = 0; i < 6; i++) for (const g of P.hears.keydown) g({ type: 'keydown', code: 'ArrowRight', cancelable: true, preventDefault() {}, stopImmediatePropagation() {} });
  await press(P, 'F1', 0);
  const goal = P.window.__tkReplay().pos, far = seen.filter((x) => x > 3500 && x <= goal - 15000 + 1);
  assert.ok(far.some((x) => x >= 9000 && x <= 9002), `steps: ${far}`);
  assert.ok(!far.some((x) => x >= 11000 && x <= 11002) && far.length <= 4, `steps: ${far}`);
  assert.ok(!far.some((x) => x >= 5000 && x <= 5002), `an earlier time it died: the last one sets it right (hundreds of kills on the way cost seconds): ${far}`);
});

test('tape: every tank\'s deaths and returns (a self-destruct is a death); a packet of nothing but a tank\'s life counts until that tank\'s next return, its last life for good', () => {
  const SUICIDE = '5876abc036af71a1';
  const life = (ms, who, m) => [inn(ms, bytes(who, m, [0])), cmd(ms, who, m, 16)];
  const l = [...LONG(), ...life(5500, TARGET, KILLED), ...life(7500, TARGET, SPAWNED), ...life(9500, TARGET, SUICIDE), ...life(11500, OTHER, KILLED), ...life(12500, TARGET, SPAWNED)].sort((x, y) => x.ms - y.ms);
  const T = tape(l), L = T.lives, id = (hex) => { const v = BigInt(`0x${hex}`); return [v, v >> 32n].map((y) => Number(BigInt.asIntN(32, y))).join(); };
  assert.deepEqual([[...L.ms], [...L.who].map((k) => L.ids[k]), [...L.on]], [[5500, 7500, 9500, 11500, 12500], [TARGET, TARGET, TARGET, OTHER, TARGET].map(id), [0, 1, 0, 0, 1]]);
  const at = (ms) => { const i = [...T.ms].indexOf(ms); return [T.light[i], T.until[i]]; };
  assert.deepEqual([5500, 7500, 9500, 11500, 12500].map(at), [[2, 7500], [2, 12500], [2, 12500], [2, Infinity], [2, Infinity]]);
  assert.deepEqual(at(3000), [1, 0], 'movement as before');
  // (a packet that says something else too stays for good, and with it the spawn of the life it speaks of: the game never hears of the death of a tank it didn't see come)
  const mixed = [...LONG(), ...life(4500, TARGET, SPAWNED), inn(6500, bytes(TARGET, KILLED, [0], OTHER, '00000000000000aa')), cmd(6500, TARGET, KILLED, 16), cmd(6500, OTHER, '00000000000000aa', 25), ...life(8500, TARGET, SPAWNED)].sort((x, y) => x.ms - y.ms);
  const M = tape(mixed), am = (ms) => { const i = [...M.ms].indexOf(ms); return [M.light[i], M.until[i]]; };
  assert.deepEqual([am(4500), am(6500)[0], am(8500)], [[2, Infinity], 0, [2, Infinity]]);
});

test('replay page: a long jump leaves out the lives that are over before its last 15 s, and gives the game each tank\'s life of that moment', async () => {
  const life = (ms, who, m) => [inn(ms, bytes(who, m, [0])), cmd(ms, who, m, 16)], hex = (who, m) => bytes(who, m, [0]).toString('hex');
  const l = [...LONG(), ...life(5500, TARGET, KILLED), ...life(7500, TARGET, SPAWNED), ...life(9500, TARGET, KILLED), ...life(11500, OTHER, KILLED), ...life(12500, TARGET, SPAWNED)].sort((x, y) => x.ms - y.ms);
  const P = page(tape(l));
  await connect(P); say(P, 1);
  await P.run(3000);
  const had = P.got.length, from = P.window.__tkReplay().pos;
  for (let i = 0; i < 6; i++) for (const g of P.hears.keydown) g({ type: 'keydown', code: 'ArrowRight', cancelable: true, preventDefault() {}, stopImmediatePropagation() {} });
  await press(P, 'F1', 0);
  const got = P.got.slice(had).map((x) => x[1]), n = (x) => got.filter((y) => y === x).length;
  assert.ok(Math.abs(P.window.__tkReplay().pos - from - 30000) < 20, `${from} -> ${P.window.__tkReplay().pos}`);
  assert.deepEqual([n(hex(TARGET, KILLED)), n(hex(TARGET, SPAWNED)), n(hex(OTHER, KILLED))], [0, 1, 1], 'the tank\'s return at 12.5 s (its life now) and the other one\'s death, not what was before');
  assert.equal(P.window.__tkReplay().errors, 0);
});

test('replay page: the turret of a tank that is alive at the tape\'s place is never blown off (patch replayBlow asks); a dead one\'s and an unknown tank\'s as the game does it; with the patch no far step ends at a kill', async () => {
  const life = (ms, who, m) => [inn(ms, bytes(who, m, [0])), cmd(ms, who, m, 16)];
  const T = tape([...LONG(), ...life(5500, TARGET, KILLED), ...life(7500, TARGET, SPAWNED), ...life(9500, TARGET, KILLED), ...life(12500, TARGET, SPAWNED)].sort((x, y) => x.ms - y.ms));
  const long = (hex) => { const v = BigInt(`0x${hex}`); return { low: Number(BigInt.asIntN(32, v)), high: Number(BigInt.asIntN(32, v >> 32n)) }; };
  const P = page(T), seen = [];
  await connect(P); say(P, 1);
  await P.run(3000);
  const may = () => [P.window.__tkRpBlow(long(TARGET)), P.window.__tkRpBlow(long(OTHER)), P.window.__tkRpBlow(undefined)];
  assert.deepEqual(may(), [true, true, true], 'nothing known of it yet: the game\'s own way');
  await P.run(2500);
  assert.deepEqual(may(), [true, true, true], `dead at ${P.window.__tkReplay().pos}`);
  await P.run(2000);
  assert.deepEqual(may(), [false, true, true], `back at 7.5 s: not now (${P.window.__tkReplay().pos})`);
  P.window.__tkRpBlowOk = 1;
  const f = () => { seen.push(P.window.__tkReplay().pos); P.window.requestAnimationFrame(f); };
  f();
  for (let i = 0; i < 6; i++) for (const g of P.hears.keydown) g({ type: 'keydown', code: 'ArrowRight', cancelable: true, preventDefault() {}, stopImmediatePropagation() {} });
  await press(P, 'F1', 0);
  const goal = P.window.__tkReplay().pos, far = seen.filter((x) => x > 8500 && x <= goal - 15000 + 1);
  assert.ok(far.length >= 1 && !far.some((x) => x >= 9500 && x <= 9502), `steps: ${far}`);
  assert.deepEqual(may(), [false, true, true], 'alive since 12.5 s');
});

test('replay emotes respect hide and replacement while loading, without dropping chat or another tank’s emote', async () => {
  const patch = patcher.REPLAY_PATCHES.find(p => p.id === 'replayEmote');
  const source = [
    'function description(){var t="EmojiData [";return t+"displayDurationMs = "+this.ms.toString()}',
    'const unit=0,proto=x=>x,model={enabled:true},files=(a,b)=>b,load=(a,b,done)=>pending.push(done),line=(id,data)=>data.name;',
    'const chat={send:x=>out.push("chat "+x)},post=(self,t,x)=>out.push(x.name),off={name:"hide"};',
    'function Icon(d,x){this.name=x.name}',
    'proto(model).active=function(t,n,i){var r,e,u,s,a=chat;load(0,files(0,n),(r=a,e=t,u=n,s=this,function(){return r.send(line(e.id(),u)),post(s,e,new Icon(s.range,u)),unit}))},',
    'proto(model).passive=function(t,n){if(!this.enabled)return unit;var i,r,e;load(0,files(0,n),(i=this,r=t,e=n,function(){return post(i,r,new Icon(i.range,e)),unit}))},',
    'proto(model).hide=function(t){post(this,t,off)};return model;',
  ].join('');
  const result = patch.apply(source);
  assert.equal(result.matches, 1);
  assert.equal(patch.apply(result.code).matches, 0);
  assert.equal(patch.apply(source.replace('post(this,t,off)', 'different(this,t,off)')).matches, 0);
  const P = page(tape(LONG())), pending = [], out = [];
  await connect(P); say(P, 1); await P.run(3000);
  const model = new Function('window', 'pending', 'out', result.code)(P.window, pending, out);
  const a = { id: () => ({ low: 12, high: 1 }) }, b = { id: () => ({ low: 12, high: 2 }) };
  model.passive(a, { name: 'sleep', ms: 3600000 });
  model.passive(b, { name: 'other', ms: 3600000 });
  model.hide(a);
  pending.shift()(); pending.shift()();
  assert.deepEqual(out.splice(0), ['hide', 'other']);
  model.active(a, { name: 'old', ms: 10000 });
  model.active(a, { name: 'new', ms: 10000 });
  model.hide(a); // a passive hide should not cancel an active emote
  pending.pop()(); pending.pop()();
  assert.deepEqual(out.splice(0), ['hide', 'chat new', 'new', 'chat old']);
  model.passive(a, { name: 'late', ms: 1700 });
  await P.run(2000); pending.shift()();
  assert.deepEqual(out, []);
});

test('replay page: asked for a nearer place while a long jump runs: when something left out on the way counts there, the battle is built anew and everything of its last 15 s given', async () => {
  const P = page(tape(LONG()));
  await connect(P); say(P, 1);
  await P.run(3000);
  const oldSprite = P.window.__tkRpEmote('old', 3600000, true);
  let again = 0;
  P.control.onmessage = () => {
    again++;
    const b = new P.window.WebSocket('wss://x');
    P.got = [];
    b.onopen = () => b.send(new Uint8Array([3]));
    b.onmessage = (m) => { P.got.push([0, Buffer.from(m.data).subarray(3).toString('hex')]); if (P.got.length === 1) b.send(new Uint8Array([1])); };
  };
  const key = (code) => { for (const g of P.hears.keydown) g({ type: 'keydown', code, cancelable: true, preventDefault() {}, stopImmediatePropagation() {} }); };
  // (asked in one of the game's frames on the way, as a click would come: after the first far step, to 29 s, still ahead: the movement from 14 s on counts there)
  let mid = 0;
  const f = () => { const at = P.window.__tkReplay().pos; if (!mid && at >= 20000 && at < 28000) { mid = at; key('ArrowLeft'); key('ArrowLeft'); } P.window.requestAnimationFrame(f); };
  f();
  for (let i = 0; i < 7; i++) key('ArrowRight'); // (to the end, 39 s: its far steps leave the movement before 24 s out)
  await press(P, 'F1', 0);
  assert.ok(mid >= 20000, `asked on its way: ${mid}`);
  const s = P.window.__tkReplay(), moved = P.got.map((x) => x[1]).filter((x) => x.startsWith('ee')).map((x) => parseInt(x.slice(2), 16));
  assert.ok(!s.jumping && Math.abs(s.pos - 29000) < 20, `${s.pos}`);
  assert.equal(again, 1, 'built anew');
  assert.equal(oldSprite(), false, 'a pending sprite from the previous battle cannot appear after a rewind');
  assert.deepEqual(moved.filter((n) => n >= 14), [14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29], `movement ${moved}`);
  assert.ok(!moved.some((n) => n > 2 && n < 13), `old movement left out: ${moved}`);
});

test('tape: a place that stays a tank\'s newest for more than 15 s is kept as a packet of its own, up to its next place, its death or its return', () => {
  const far = '0000000000007777';
  const l = [...START, ...alias(1500, 7, TARGET, PLACE), ...alias(1510, 8, OTHER, PLACE), inn(2000, bytes([7], placed(100), [8], placed(900))), inn(3000, bytes([8], placed(910))),
    inn(20000, bytes([7], placed(130))), inn(30000, bytes(TARGET, KILLED, [0])), cmd(30000, TARGET, KILLED, 16), inn(31000, bytes(far, PLACE, placed(5))), inn(60000, bytes([7], placed(160))), inn(90000, [1])];
  const A = tape(l).again, of = (i) => Buffer.from(A.bytes.subarray(A.at[i], A.at[i + 1]));
  assert.deepEqual([[...A.ms], [...A.to], [...A.who].map((k) => A.ids[k])], [[2000, 60000, 3000], [20000, Infinity, Infinity], [`${0x5678},0`, `${0x5678},0`, `${0x9abc},0`]], 'not the one before its death (10 s), not one written out');
  const p = unframe(of(0));
  assert.deepEqual([p.data.toString('hex'), p.map[0] & 0b11111000, of(0).length], [bytes([7], placed(100)).toString('hex'), 0b10000000, 27], 'as the server sends one place: its alias, one bit set');
});

test('replay page: a long jump tells the game once more where a tank stands that hasn\'t moved for long, four times on the way; not one the game doesn\'t draw (it left), not on a short jump', async () => {
  const anna = '0000000700000002', bert = '0000000700000004', stands = bytes([7], placed(4321)).toString('hex'), left = bytes([8], placed(1234)).toString('hex');
  const list = [...LONG(), cam(1400, 50, 0.6), ...alias(1500, 7, anna, PLACE), ...alias(1510, 8, bert, PLACE), inn(2500, bytes([7], placed(4321))), inn(2600, bytes([8], placed(1234)))].sort((x, y) => x.ms - y.ms);
  const P = page(tape(list), null, followed), right = () => { for (const f of P.hears.keydown) f({ type: 'keydown', code: 'ArrowRight', cancelable: true, preventDefault() {}, stopImmediatePropagation() {} }); };
  await connect(P); say(P, 1);
  for (const f of P.watchers) f();
  P.tank('Anna', 5000, 0); P.tank('Zed', 0, 9000);
  P.draws();
  await P.run(4000, 8);
  const count = (hex) => P.got.filter((x) => x[1] === hex).length;
  assert.deepEqual([count(stands), count(left)], [1, 1], 'as recorded');
  right();
  await press(P, 'F1', 0);
  assert.deepEqual([count(stands), count(left)], [1, 1], '5 s on: nothing was left out');
  for (let i = 0; i < 5; i++) right();
  await press(P, 'F1', 0);
  assert.deepEqual([count(stands), count(left), P.window.__tkReplay().errors], [5, 1, 0]);
});

test('replay page: a jump back ends the connection, opens the battle again and runs up to it; what the old one still sends goes nowhere', async () => {
  const P = page(tape(LONG()));
  await connect(P);
  say(P, 1);
  await P.run(20000);
  const old = P.sock, opened = [];
  let closed = 0;
  old.onclose = () => { closed++; };
  // the game's side of it: told where the battle is, it connects once more
  const first = P.window.__tkReplay().pos;
  P.control.onmessage = (e) => {
    opened.push(Buffer.from(e.data).toString('hex'));
    const b = new P.window.WebSocket('wss://x');
    P.got = [];
    b.onopen = () => b.send(new Uint8Array([3]));
    b.onmessage = (m) => { P.got.push([0, Buffer.from(m.data).subarray(3).toString('hex')]); if (P.got.length === 1) { old.send(new Uint8Array([9])); b.send(new Uint8Array([1])); } };
  };
  await press(P, 'ArrowLeft', 0);
  const s = P.window.__tkReplay();
  assert.equal(closed, 1);
  assert.deepEqual(opened, [bytes([0, 10, 0, 32], SPACE).toString('hex')]);
  assert.ok(Math.abs(s.pos - first + 5000) < 20, `${first} -> ${s.pos}`);
  assert.equal(P.window.__tkRpAgain, 1);
  assert.deepEqual(P.got.slice(0, 2).map((x) => x[1]), ['010203', '0405'], 'from the start');
  assert.ok(P.got.some((x) => x[1] === 'aa0a') && !P.got.some((x) => x[1] === 'aa14'));
  await P.run(7000);
  assert.ok(P.got.some((x) => x[1] === 'aa14'), 'plays on');
});

test('replay page: the game\'s chances get the same start before every build of the battle (patch replaySeed): one number per replay, given when the battle\'s connection is opened, the first time and after a jump back', async () => {
  const P = page(tape(LONG())), seeds = [];
  assert.equal(P.window.__tkRpSeedV, undefined, 'not before the battle');
  P.window.__tkRpSeed = (n) => seeds.push(n);
  await connect(P);
  const seed = P.window.__tkRpSeedV;
  assert.ok(Number.isInteger(seed) && seed === (seed | 0), `a 32-bit number: ${seed}`);
  assert.deepEqual(seeds, [seed], 'the game\'s own generator too, if it is there already');
  new P.window.WebSocket('wss://x');
  assert.deepEqual(seeds, [seed, seed], 'again for the next build');
  const other = page(tape([...LONG().slice(0, 1).map((x) => ({ ...x })), ...LONG().slice(1)]), null, null);
  await connect(other);
  assert.equal(other.window.__tkRpSeedV, seed, 'the same replay: the same number');
});

test('replay page: a jump back opens the battle only once the old picture is out of the page', async () => {
  const P = page(tape(LONG()));
  await connect(P); say(P, 1);
  await P.run(20000);
  const old = { isConnected: true };
  P.document.querySelector = () => old;
  let opened = 0;
  P.control.onmessage = () => { opened++; };
  P.window.__tkReplay.jump(5000);
  await P.run(400);
  assert.equal(opened, 0);
  old.isConnected = false;
  await P.run(20);
  assert.equal(opened, 1);
});

// ------------------------------------------------------------------- the review of 2026-12-08: standing tanks, jumps, frame rates, late places, a game that changed
const TURRET = '1b097f994d858f42', PING = '313e2d3c89ad6cb1', OTHER = '0000000000009abc';

test('tape: a tank\'s place, turret and tracks count up to the next one of their kind, the last ones for good; a ping never', () => {
  const mine = () => out(0, bytes(TANK, MOVE, Buffer.alloc(29)));
  const l = [...START, inn(2000, bytes(TARGET, PLACE, placed(100))), inn(3000, bytes(TARGET, TURRET, [1, 2, 3, 4])), inn(4000, bytes(TARGET, PING, Buffer.alloc(8))),
    inn(5000, bytes(OTHER, PLACE, placed(900), TARGET, PLACE, placed(130))), inn(7000, bytes(OTHER, PLACE, placed(910))), inn(30000, bytes(TARGET, PLACE, placed(160))),
    { ...mine(), ms: 31000 }, { ...mine(), ms: 32000 }];
  const t = tape(l);
  assert.deepEqual([...t.ms].slice(2), [2000, 3000, 4000, 5000, 7000, 30000, 31000, 32000]);
  assert.deepEqual([...t.until].slice(2), [5000, Infinity, 0, 30000, Infinity, Infinity, 32000, Infinity]);
  assert.ok([...t.light].slice(2).every((x) => x === 1));
});

test('replay page: a jump keeps what a tank said last, however long ago: it stands where it stood, not where it came into the battle', async () => {
  const once = bytes(TARGET, PLACE, placed(4321)), gun = bytes(TARGET, TURRET, [1, 2, 3, 4]), other = (i) => bytes(OTHER, PLACE, placed(i));
  const list = [...LONG(), inn(10500, once), inn(10600, gun), ...Array.from({ length: 28 }, (_x, i) => inn((i + 9) * 1000 + 500, other(i)))].sort((a, b) => a.ms - b.ms);
  const P = page(tape(list));
  await connect(P); say(P, 1);
  await P.run(3000);
  const had = P.got.length;
  for (let i = 0; i < 6; i++) for (const f of P.hears.keydown) f({ type: 'keydown', code: 'ArrowRight', cancelable: true, preventDefault() {}, stopImmediatePropagation() {} });
  await press(P, 'F1', 0);
  const s = P.window.__tkReplay(), got = new Set(P.got.slice(had).map((x) => x[1]));
  assert.ok(Math.abs(s.pos - 34000) < 50, `${s.pos}`);
  assert.ok(got.has(once.toString('hex')) && got.has(gun.toString('hex')), 'said 23 s before, never again');
  const there = Array.from({ length: 28 }, (_x, i) => i).filter((i) => got.has(other(i).toString('hex'))).map((i) => i + 9.5);
  assert.deepEqual(there, [18.5, 19.5, 20.5, 21.5, 22.5, 23.5, 24.5, 25.5, 26.5, 27.5, 28.5, 29.5, 30.5, 31.5, 32.5, 33.5], 'of one that drives: the last 15 s and the one before');
});

/** Another tank in every frame of `ms`: [[the replay's time, x (77: the game's own), its angle around z]]. */
async function others(P, ms, lo = 0x5678) {
  const seen = [];
  P.window.__tkTank = { quat: ['w', 'x', 'y', 'z'] };
  const f = () => { const p = { x: 77, y: 5, z: 6 }, r = { w: 1, x: 0, y: 0, z: 0 }; P.window.__tkHud.hull({ lo, hi: 0 }, p, r); seen.push([P.window.__tkReplay().pos, p.x, 2 * Math.atan2(r.z, r.w)]); P.window.requestAnimationFrame(f); };
  f();
  await P.run(ms, 8);
  return (a, b) => seen.filter((x) => x[0] > a && x[0] < b);
}

test('replay page: another tank that stands is drawn where it stands, for as long as it does, and gets to its next place without going back', async () => {
  // (it says where it is every 30 s only, with a rest of speed and turning in it: a curve through that took it 900 units away and round its axis)
  const l = [inn(2000, bytes(TARGET, PLACE, placed(100, 30, 0, 0.2))), inn(32000, bytes(TARGET, PLACE, placed(105))), inn(32300, bytes(TARGET, PLACE, placed(105))), inn(33500, [1])];
  const T = tape([...START, cam(1200), ...l]);
  assert.deepEqual([T.ways.v[14], T.ways.v[29]], [2, 1], 'it stands, then a way');
  const P = page(T);
  await connect(P); say(P, 1);
  const some = await others(P, 33000);
  const stood = some(2400, 31500), moved = some(31500, 32300);
  assert.ok(stood.length > 3000 && stood.every((x) => x[1] === 100 && Math.abs(x[2]) < 1e-6), `${Math.min(...stood.map((x) => x[1]))} .. ${Math.max(...stood.map((x) => x[1]))}`);
  assert.ok(moved.every((x, i) => x[1] >= 100 && x[1] <= 105.001 && (!i || x[1] >= moved[i - 1][1] - 1e-3)), `only forward: ${moved.filter((x, i) => i && x[1] < moved[i - 1][1] - 1e-3).map((x) => `${x[0]}:${x[1]}`).slice(0, 5)} ${Math.max(...moved.map((x) => x[1]))}`);
  assert.ok(some(32100, 32300).every((x) => Math.abs(x[1] - 105) < 0.01) && P.window.__tkReplay().errors === 0);
});

test('replay page: another tank that ran into something on its way is never drawn beyond where it got to (it went on into the ground after a fall, or into the wall, and came back)', async () => {
  // (600 units a second, then only 20 units on in half a second and at rest: something stopped it. A curve with its speed went 40 units too far)
  const l = [inn(2000, bytes(TARGET, PLACE, placed(0, 600))), inn(2300, bytes(TARGET, PLACE, placed(180, 600))), inn(2800, bytes(TARGET, PLACE, placed(200))), inn(3100, bytes(TARGET, PLACE, placed(200))),
    inn(3400, bytes(TARGET, PLACE, placed(200))), inn(4500, [1])];
  const T = tape([...START, cam(1200), ...l]);
  assert.deepEqual([[...T.ways.ms].slice(0, 4), T.ways.v[14], T.ways.v[29], T.ways.v[44]], [[2000, 2300, 2800, 3100], 1, 3, 1], 'a way, stopped on the way, a way');
  const P = page(T);
  await connect(P); say(P, 1);
  const some = await others(P, 3300);
  const hit = some(2340, 2830);
  assert.ok(hit.length > 50 && hit.every((x, i) => x[1] >= 180 && x[1] <= 200.001 && (!i || x[1] >= hit[i - 1][1] - 1e-3)), `between both, only forward: ${Math.min(...hit.map((x) => x[1]))} .. ${Math.max(...hit.map((x) => x[1]))}`);
  assert.ok(some(2500, 2830).some((x) => x[1] > 195), 'and it gets there');
  assert.ok(some(2840, 3300).every((x) => Math.abs(x[1] - 200) < 0.01) && P.window.__tkReplay().errors === 0);
});

test('tape: a place that came a quarter of a second late is put where it belongs', () => {
  // 1000 units a second, said every 300 ms; the fifth one came 250 ms late, just before the sixth
  const l = [...START, ...Array.from({ length: 10 }, (_x, i) => inn(2000 + i * 300 + (i === 4 ? 250 : 0), bytes(TARGET, PLACE, placed(i * 300, 1000))))];
  const w = tape(l).ways, off = [...w.ms].map((t, i) => Math.round(t - 2000 - i * 300));
  assert.ok(off.every((x) => Math.abs(x) < 60), `${off}`);
  const fast = off.slice(1).map((x, i) => 300000 / (300 + x - off[i]));
  assert.ok(fast.every((x) => x > 800 && x < 1250), `its speed between them: ${fast.map(Math.round)}`);
});

test('tape: a place read behind something else is a guess: it doesn\'t take the place of one read for certain at the same moment', () => {
  const guess = (ms, x) => [inn(ms, bytes(GUN, CHARGE, [1, 2, 3, 250], [7], placed(x))), cmd(ms, GUN, CHARGE, 16)];
  const rest = [inn(2300, bytes([7], placed(130))), inn(2600, bytes([7], placed(160)))];
  const of = (l) => { const w = tape([...START, ...alias(1500, 7, TARGET, PLACE), ...l, ...rest]).ways; return Array.from({ length: w.at[1] }, (_x, i) => w.v[i * 15]); };
  assert.deepEqual(of([inn(2000, bytes([7], placed(100))), ...guess(2002, 900)]), [100, 130, 160]);
  assert.deepEqual(of([...guess(2000, 900), inn(2002, bytes([7], placed(100)))]), [100, 130, 160], 'the other way round: the certain one');
  assert.deepEqual(of(guess(2000, 90)), [90, 130, 160], 'nothing else there: the guess');
});

test('tape: an own message of another length than today\'s is left out (the game changed it)', () => {
  const own = (n) => steps(tape([...START, out(2000, bytes(TANK, MOVE, Buffer.alloc(n)))])).length - 2;
  assert.deepEqual([own(29), own(28), own(30), own(0)], [1, 0, 0, 0]);
});

test('replay page: a recording at 25 - 48 frames a second (a sample every 62 - 80 ms) is as steady as one at 60', async () => {
  const gaps = [62, 80, 70, 66, 75], l = [];
  for (let t = 1100, i = 0; t < 3000; t += gaps[i++ % 5]) l.push(cam(t, t - 1100), tank(t, (t - 1100) * 2));
  const P = page(tape([...START, cam(1000, -100), ...l, inn(5000, [1])]));
  P.window.__tkTank = { pos: 'pos', rot: 'rot', quat: ['w', 'x', 'y', 'z'], turn: 'turn', up: 'up' };
  await connect(P); say(P, 1);
  const seen = [];
  for (let i = 0; i < 1000; i++) {
    await P.run(2);
    const c = { x: 0, y: 0, z: 0 }, p = { x: -1, y: -1, z: -1 };
    P.window.__tkHud.cam(c, { x: 0, y: 0, z: 0 }); P.window.__tkHud.tank(p, { w: 1, x: 0, y: 0, z: 0 });
    seen.push([P.window.__tkReplay().pos, c.x, p.x]);
  }
  const d = seen.filter((x) => x[0] > 1300 && x[0] < 2800), fast = (k) => d.slice(20).map((x, i) => ((x[k] - d[i][k]) / (x[0] - d[i][0])) * 1000);
  assert.ok(d.length > 600 && fast(1).every((v) => Math.abs(v - 1000) < 60), `the camera: ${Math.round(Math.min(...fast(1)))} .. ${Math.round(Math.max(...fast(1)))}`);
  assert.ok(fast(2).every((v) => Math.abs(v - 2000) < 120), `the tank: ${Math.round(Math.min(...fast(2)))} .. ${Math.round(Math.max(...fast(2)))}`);
});

test('replay page: the own tank dead and back close by: the game\'s own until it\'s there again, no gliding over; without a death in between it stood', async () => {
  const dead = [inn(1300, bytes(TANK, KILLED, [0])), cmd(1300, TANK, KILLED, 16), inn(3000, bytes(TANK, SPAWNED, [0])), cmd(3000, TANK, SPAWNED, 16)];
  const list = (cut) => [...START, cam(1000), out(1010, bytes(TANK, MOVE, Buffer.alloc(29))), tank(1100, 0), tank(1150, 10), tank(1200, 20), tank(1250, 30), ...(cut ? dead : []),
    tank(3050, 500), tank(3100, 510), tank(3150, 520), inn(5000, [1])];
  assert.deepEqual([[...tape(list(true)).tankCuts], [...tape(list(false)).tankCuts]], [[1300, 3000], []]);
  for (const cut of [true, false]) {
    const P = page(tape(list(cut)));
    await connect(P); say(P, 1);
    const at = await watch(P, 2300);
    assert.equal(at(1270).x, 30);
    if (cut) assert.deepEqual([at(1700).x, at(3030).x], [-1, -1], 'the game\'s');
    else assert.ok(at(1700).x === 30 && at(3030).x > 30 && at(3030).x < 500, `it stood, then went there: ${at(3030).x}`);
    assert.ok(Math.abs(at(3075).x - 505) < 2, `${at(3075).x}`);
  }
});

test('replay page: a game that never gets to the battle: said after a minute in which no file came, not while one is on its way; not once it plays', async () => {
  const stuck = (P) => P.said.filter((x) => x[0] === 'stuck').map((x) => x[1]);
  const P = page(tape(START));
  await P.run(58000, 50);
  assert.deepEqual(stuck(P), []);
  await P.run(10000, 50);
  assert.deepEqual(stuck(P), ['the battle never began']);
  let done = null;
  const Q = page(tape(START), null, (w) => { w.fetch = () => new Promise((r) => { done = r; }); });
  Q.window.fetch('https://x/file');
  await Q.run(150000, 50);
  assert.deepEqual(stuck(Q), [], 'a slow line');
  done({ ok: false });
  await new Promise((r) => { setImmediate(r); });
  await Q.run(55000, 50);
  assert.deepEqual(stuck(Q), []);
  await Q.run(15000, 50);
  assert.deepEqual(stuck(Q), ['the battle never began']);
  const R = page(tape(LONG()));
  await connect(R); say(R, 1);
  await R.run(70000, 50);
  assert.deepEqual([stuck(R), R.window.__tkReplay().over], [[], true]);
});

test('replay page: two "loaded" in one message both count', async () => {
  const P = page(tape([...START, out(1500, bytes(SPACE, LOADED, [0, 0, 0, 2]), 1, [0]), inn(1600, [6]), out(1700, bytes(SPACE, LOADED, [0, 0, 0, 3]), 1, [0]), inn(1800, [7])]));
  await connect(P); say(P, 1);
  await P.run(400);
  P.sock.send(new Uint8Array(bytes([0, 20, 0], SPACE, LOADED, [0, 0, 0, 2], [0, 20, 0], SPACE, LOADED, [0, 0, 0, 3])));
  await P.run(2500);
  assert.deepEqual(P.got.map((x) => x[1]), ['010203', '0405', '06', '07']);
  assert.ok(P.window.__tkReplay().over);
});

/** A frame's camera: [place, rotation, field of view (9: the game's own)]. */
const camNow = (P) => { const p = { x: 1, y: 2, z: 3 }, r = { x: 0, y: 0, z: 0 }, all = { f: 9 }; P.window.__tkHud.cam(p, r, all, 'f'); return [[p.x, p.y, p.z], [r.x, r.y, r.z], all.f]; };
const hit = (P, type, e) => { for (const f of P.hears[type]) f({ type, cancelable: true, preventDefault() {}, stopImmediatePropagation() {}, ...e }); };

test('replay page: F2 = the spectator: from where the player looks, flies in real time, also paused and in slow motion; F1 = the recorded camera again', async () => {
  const P = page(tape([...LONG(), cam(1000, 50, 0.6), { kind: 5, ms: 1500, fov: 0.5 }].sort((a, b) => a.ms - b.ms))), S = () => P.window.__tkReplay();
  hit(P, 'keydown', { code: 'F2' });
  assert.equal(S().eyes, 1, 'not before it plays');
  await connect(P); say(P, 1);
  await P.run(4000);
  const mine = camNow(P);
  assert.equal(mine[2], 0.5);
  hit(P, 'keydown', { code: 'KeyW' }); await P.run(200); hit(P, 'keyup', { code: 'KeyW' });
  assert.deepEqual(camNow(P), mine, 'the recorded one stays');
  hit(P, 'keydown', { code: 'F2' });
  assert.deepEqual([camNow(P)[0], camNow(P)[2], P.window.__tkHud.away()], [mine[0], 9, true], 'the same place, without his zoom');
  await press(P, 'Space');
  const at = S().pos, fly = async (ms, ...keys) => { const a = camNow(P)[0]; for (const code of keys) hit(P, 'keydown', { code, ctrlKey: keys.includes('ControlLeft') }); await P.run(ms); for (const code of keys) hit(P, 'keyup', { code }); const l = P.window.__tkRpLook; await P.run(1500); return camNow(P)[0].map((x, i) => Math.round(x - a[i])).concat(typeof l === 'function' ? [] : ['no look']); };
  const [, , yaw] = camNow(P)[1], on = await fly(300, 'KeyW'), side = await fly(300, 'KeyD'), up = await fly(300, 'ControlLeft'), down = await fly(300, 'ShiftLeft'), both = await fly(300, 'ControlLeft', 'KeyW');
  assert.ok(Math.abs(on[0] * Math.cos(yaw) + on[1] * Math.sin(yaw)) < 3 && Math.hypot(...on) > 600, `where it looks: ${on}`);
  assert.ok(Math.abs(-side[0] * Math.sin(yaw) + side[1] * Math.cos(yaw)) < 3 && side[0] * Math.cos(yaw) + side[1] * Math.sin(yaw) > 600 && side[2] === 0, `to the right: ${side}`);
  assert.ok(up[0] === 0 && up[1] === 0 && up[2] > 600 && Math.abs(down[2] + up[2]) < 60, `up: ${up}, down: ${down}`);
  assert.ok(Math.abs(up[2] / Math.hypot(...side) - 0.9) < 0.02, 'Ctrl and Shift move 10% slower than strafing');
  assert.ok(Math.abs(both[0] - on[0]) < 60 && Math.abs(both[1] - on[1]) < 60 && both[2] > on[2] + 600, `up and on: ${both}`);
  assert.ok(Math.abs(S().pos - at) <= 10, `the replay stands: ${at} -> ${S().pos}`);
  P.window.__tkReplay.setSpeed(0.1);
  await press(P, 'Space');
  assert.ok(P.window.__tkRpLook(), 'slow motion: every frame');
  const same = await fly(300, 'ControlLeft');
  assert.ok(Math.abs(same[2] - up[2]) < 60, `not slowed down: ${same} / ${up}`);
  hit(P, 'keydown', { code: 'F1' });
  assert.deepEqual([camNow(P)[2], P.window.__tkHud.away(), S().spot], [0.5, false, null]);
  assert.equal(S().errors, 0);
});

test('replay page: the spectator looks around with the mouse button held, which is no click on the picture, a click still is one; the game hears nothing of it', async () => {
  const P = page(tape([START[0], ...LONG().slice(1), cam(1400, 50, 0.6)].sort((a, b) => a.ms - b.ms)), null, filmed), S = () => P.window.__tkReplay(), way = { composedPath: () => [], button: 0 };
  const drag = async (dx, dy) => { hit(P, 'pointerdown', { ...way, clientX: 300, clientY: 200 }); for (let i = 1; i <= 10; i++) { hit(P, 'pointermove', { ...way, clientX: 300 + (dx * i) / 10, clientY: 200 + (dy * i) / 10 }); await P.run(8, 8); } hit(P, 'pointerup', { ...way }); hit(P, 'click', { ...way }); };
  await connect(P); say(P, 1);
  for (const f of P.watchers) f(); // (the page is there: the bar is built)
  await P.run(4000, 8);
  camNow(P);
  hit(P, 'keydown', { code: 'F2' });
  const was = camNow(P)[1];
  await drag(100, 40);
  const now = camNow(P)[1], px = (0.1 * Math.PI) / 180;
  assert.ok(Math.abs(now[2] - was[2] + 100 * px) < 1e-6 && Math.abs(now[0] - was[0] + 40 * px) < 1e-6, `right and down: ${was} -> ${now}`);
  assert.ok(!S().paused);
  await drag(0, -5000);
  assert.ok(camNow(P)[1][0] < Math.PI / 2, 'not over the top');
  await P.run(400, 8);
  await drag(0, 0);
  assert.ok(S().paused, 'a click');
  hit(P, 'keydown', { code: 'F1' });
  await drag(100, 0);
  assert.ok(!S().paused, 'F1: nothing to turn, a click');
});

test('replay page: looking around goes on without the button until Esc, which is the page\'s then; a click still pauses; no mouse to be had: only while it\'s held', async () => {
  let gives = true;
  const texts = [];
  const told = (P, k) => { for (const f of P.hears[k]) f({ type: k, stopImmediatePropagation() {} }); };
  const P = page(tape([...LONG(), cam(1400, 50, 0.6)].sort((x, y) => x.ms - y.ms)), null, (w, d, p) => {
    filmed(w, d, p);
    const later = w.setTimeout, make = d.createElement;
    d.createElement = (n) => { const x = make(n); if (n === 'span') Object.defineProperty(x, 'textContent', { set: (v) => texts.push(v) }); return x; };
    w.Element = class { requestPointerLock() { if (gives) d.pointerLockElement = this; p.locks = (p.locks || 0) + 1; later(() => told(p, gives ? 'pointerlockchange' : 'pointerlockerror'), 5); } };
    d.exitPointerLock = () => { d.pointerLockElement = null; later(() => told(p, 'pointerlockchange'), 5); };
  });
  const S = () => P.window.__tkReplay(), way = { composedPath: () => [], button: 0 }, esc = () => P.said.filter((x) => x[0] === 'esc').map((x) => x[1]).join(' ');
  const hints = () => texts.join('');
  const move = async (dx, n = 10) => { for (let i = 1; i <= n; i++) { hit(P, 'pointermove', { ...way, clientX: 300 + (dx * i) / n, clientY: 200, movementX: dx / n, movementY: 0 }); await P.run(8, 8); } };
  const down = () => hit(P, 'pointerdown', { ...way, clientX: 300, clientY: 200 }), up = () => { hit(P, 'pointerup', way); hit(P, 'click', way); };
  await connect(P); say(P, 1);
  for (const f of P.watchers) f();
  await P.run(4000, 8);
  camNow(P);
  hit(P, 'keydown', { code: 'F2' });
  down(); await move(100); up();
  assert.ok(!S().paused && P.locks === 1);
  const a = camNow(P)[1][2];
  await P.run(3000, 8); await move(50);
  assert.ok(Math.abs(camNow(P)[1][2] - a + (5 * Math.PI) / 180) < 1e-6, 'without the button');
  assert.ok(!S().bar, 'the bar stays away');
  assert.equal(esc(), 'on');
  down(); up();
  assert.ok(S().paused, 'a click');
  down(); await move(40); up();
  assert.ok(S().paused, 'the button held again: no click');
  hit(P, 'keydown', { code: 'Escape' });
  assert.ok(!hints().includes('again'), 'the first Esc only lets the mouse go');
  await P.run(300, 8);
  hit(P, 'keydown', { code: 'Escape', repeat: true });
  assert.ok(!hints().includes('again'), 'held: not the next one');
  hit(P, 'keydown', { code: 'Escape' });
  assert.ok(hints().endsWith('Escagain to close the replay'), hints());
  const b = camNow(P)[1][2];
  await move(100);
  assert.deepEqual([camNow(P)[1][2], P.document.pointerLockElement, esc()], [b, null, 'on off']);
  gives = false;
  down(); await move(100); up();
  assert.ok(Math.abs(camNow(P)[1][2] - b) > 0.1 && P.locks === 2, 'held: turns, asked once');
  const c = camNow(P)[1][2];
  await move(100);
  assert.equal(camNow(P)[1][2], c, 'let go');
  assert.equal(esc(), 'on off on off');
  assert.equal(S().errors, 0);
});

test('replay page: standing still it draws again for the HUD\'s key, a HUD built anew and another window size', async () => {
  const P = page(tape([...LONG(), cam(1400, 50, 0.6)].sort((x, y) => x.ms - y.ms)), null, filmed), S = () => P.window.__tkReplay(), H = P.window.__tkHud;
  await connect(P); say(P, 1);
  for (const f of P.watchers) f();
  await P.run(4000, 8);
  camNow(P);
  await press(P, 'Space');
  await P.run(100, 8);
  let n = 0;
  const frame = () => { if (P.window.__tkRpLook()) n++; P.window.requestAnimationFrame(frame); }, drawn = async (ms) => { n = 0; await P.run(ms, 8); return n; };
  frame();
  assert.equal(await drawn(400), 0, 'nothing to draw');
  H._allHidden = true;
  assert.ok(await drawn(400) > 0, 'V');
  H.onHudCreate(() => {});
  assert.ok(await drawn(400) > 0, 'built anew');
  let asked = 0;
  H.requestRebuild = () => { asked++; };
  hit(P, 'resize', {}); hit(P, 'resize', {});
  assert.ok(await drawn(400) > 0, 'another size');
  assert.equal(asked, 1, 'laid out again, once');
  assert.equal(await drawn(400), 0);
  assert.ok(S().paused && S().errors === 0);
});

test('replay page: the spectator: the right mouse button or Alt + the mouse wheel changes how fast he flies, keys pressed with Alt held fly too, F3 the smooth camera; neither moves the player\'s view', async () => {
  const P = page(tape([...LONG(), cam(1400, 50, 0.6)].sort((x, y) => x.ms - y.ms)), null, filmed), S = () => P.window.__tkReplay(), way = { composedPath: () => [], button: 0 };
  await connect(P); say(P, 1);
  for (const f of P.watchers) f();
  await P.run(4000, 8);
  camNow(P);
  const wheel = (n, y = 100) => { for (let i = 0; i < Math.abs(n); i++) hit(P, 'wheel', { ...way, altKey: true, deltaY: -Math.sign(n) * y, deltaMode: 0 }); };
  wheel(3); hit(P, 'keydown', { code: 'F3' });
  assert.deepEqual([S().pace, S().smooth], [1, false], 'only as the spectator');
  hit(P, 'keydown', { code: 'F2' });
  // (how far up in each frame of 8 ms: Ctrl held for 1 s, then 3 s without)
  const up = async () => { const l = []; let z = camNow(P)[0][2]; const go = async (n) => { for (let i = 0; i < n; i++) { await P.run(8, 8); const y = camNow(P)[0][2]; l.push(y - z); z = y; } }; hit(P, 'keydown', { code: 'ControlLeft' }); await go(125); hit(P, 'keyup', { code: 'ControlLeft' }); await go(375); return l; };
  const sum = (l) => l.reduce((x, y) => x + y, 0), jerk = (l) => Math.max(...l.slice(2).map((x, i) => Math.abs(x - 2 * l[i + 1] + l[i])));
  const one = await up();
  wheel(-3);
  assert.equal(S().pace, 0.5);
  hit(P, 'wheel', { ...way, altKey: true, deltaX: -100, deltaY: 0, deltaMode: 0, shiftKey: true });
  assert.equal(S().pace, 0.6, 'on the way down: Shift makes it scroll sideways');
  wheel(-1);
  const half = await up();
  assert.ok(Math.abs(sum(half) / sum(one) - 0.5) < 0.03, `half as far: ${sum(half)} / ${sum(one)}`);
  wheel(2, 10); assert.equal(S().pace, 0.5, 'a touchpad: not with every bit');
  wheel(50); assert.equal(S().pace, 4); wheel(-50); assert.equal(S().pace, 0.05); wheel(9);
  assert.equal(S().pace, 1);
  hit(P, 'wheel', { ...way, buttons: 2, deltaY: -100, deltaMode: 0 });
  assert.deepEqual([S().pace, S().speed], [1.25, 1], 'the right mouse button held: the same, the replay as fast as before');
  hit(P, 'wheel', { ...way, buttons: 2, deltaY: 100, deltaMode: 0 });
  const z = camNow(P)[0][2];
  hit(P, 'keydown', { code: 'ControlLeft', altKey: true }); await P.run(400, 8); hit(P, 'keyup', { code: 'ControlLeft', altKey: true });
  assert.ok(camNow(P)[0][2] > z, 'a key pressed while Alt is held flies (his report 2026-12-10: it did not)');
  await P.run(2000, 8);
  hit(P, 'keydown', { code: 'F3' });
  assert.ok(S().smooth && P.said.at(-1).join(' ') === 'flying 1 true', 'kept for the next replay');
  const soft = await up();
  assert.ok(jerk(soft) < jerk(one) / 2 && soft.at(-1) === 0 && sum(soft) > 0.7 * sum(one), `no jerk: ${jerk(soft)} / ${jerk(one)}, ${sum(soft)} / ${sum(one)}`);
  // (the mouse: the camera comes after it, and gets there)
  const yaw = () => camNow(P)[1][2], was = yaw(), px = (0.1 * Math.PI) / 180;
  hit(P, 'pointerdown', { ...way, clientX: 0, clientY: 0 }); hit(P, 'pointermove', { ...way, clientX: 200, clientY: 0 });
  await P.run(40, 8);
  const soon = (was - yaw()) / (200 * px);
  hit(P, 'pointerup', { ...way }); await P.run(2500, 8);
  assert.ok(soon > 0 && soon < 0.3 && Math.abs(was - yaw() - 200 * px) < 1e-6, `${soon}, then ${was - yaw()}`);
  assert.equal(S().errors, 0);
});
test('replay volume changes before pointerup, stays independent of speed and restores after mute', async () => {
  const P = page(tape(LONG()), null, (w, d, p) => { filmed(w, d, p); p.T = { volume: 35 }; });
  const node = { gain: { setTargetAtTime(v) { this.value = v; } }, context: { currentTime: 1 }, connect(to) { this.to = to; } };
  const ctx = { createGain: () => node, destination: {} };
  assert.equal(P.window.__tkRpOutput(ctx), node);
  assert.equal(node.to, ctx.destination);
  assert.equal(node.gain.value, 0.35);
  await connect(P); say(P, 1);
  for (const f of P.watchers) f();
  await P.run(1000, 8);
  const R = P.window.__tkReplay, b = R.bar();
  b.level.getBoundingClientRect = () => ({ left: 10, width: 100 });
  const drag = (kind, clientX) => hit(P, kind, { clientX, button: 0, composedPath: () => [b.level, b.volume, b.host] });
  const click = k => hit(P, 'click', { composedPath: () => [{ dataset: { do: k } }, b.host] });
  click('volume');
  drag('pointerdown', 30);
  assert.equal(node.gain.value, 0.2);
  drag('pointermove', 85);
  assert.equal(node.gain.value, 0.75);
  drag('pointerup', 85);
  drag('pointermove', 65);
  assert.equal(node.gain.value, 0.75);
  assert.equal(R().speed, 1);
  click('mute'); assert.equal(node.gain.value, 0);
  click('mute'); assert.equal(node.gain.value, 0.75);
  assert.deepEqual(P.said.filter(([what]) => what === 'volume').map(([, value]) => value), ['20', '75', '0', '75']);
});

test('replay page: plain wheel only adjusts spectator flight. Hold T for playback or tap T for the bar', async () => {
  const P = page(tape([...LONG(), cam(1400, 50, 0.6)].sort((x, y) => x.ms - y.ms)), null, filmed), S = () => P.window.__tkReplay(), R = P.window.__tkReplay, way = { composedPath: () => [], button: 0 };
  await connect(P); say(P, 1);
  for (const f of P.watchers) f();
  await P.run(4000, 8);
  const wheel = (n, more = {}) => { for (let i = 0; i < Math.abs(n); i++) hit(P, 'wheel', { ...way, deltaY: -Math.sign(n) * 100, deltaMode: 0, ...more }); };
  const tDown = (more = {}) => hit(P, 'keydown', { code: 'KeyT', ...more });
  const tUp = () => hit(P, 'keyup', { code: 'KeyT' });
  wheel(2);
  wheel(-1, { composedPath: () => [R.bar().line] });
  assert.deepEqual([S().speed, S().pace], [1, 1], 'player view ignores plain wheel on the picture and timeline');
  tDown();
  wheel(1);
  assert.deepEqual([S().speed, S().pace, R.told()], [1.25, 1, 'Speed 1.25x'], 'T + wheel: a step up');
  wheel(9);
  assert.deepEqual([S().speed, R.told()], [2, 'Speed 2x'], 'no further than the slider goes');
  wheel(-3); assert.equal(S().speed, 1.25);
  R.setSpeed(0.6); wheel(1); assert.equal(S().speed, 0.75, 'from between two steps: the next one');
  R.setSpeed(0.6); wheel(-1); assert.equal(S().speed, 0.5);
  wheel(-9); assert.equal(S().speed, 0.1);
  hit(P, 'wheel', { ...way, deltaY: -10, deltaMode: 0 }); assert.equal(S().speed, 0.1, 'a touchpad: not with every bit');
  tUp();
  wheel(1, { altKey: true }); wheel(1, { buttons: 2 });
  assert.deepEqual([S().speed, S().pace], [0.1, 1], 'with Alt or the right mouse button: nothing in his own view');
  tDown(); wheel(1); tUp();
  assert.deepEqual([S().speed, S().pace, S().pinned], [0.25, 1, false], 'T + wheel works in player view too');
  wheel(-1);
  assert.equal(S().speed, 0.25, 'plain wheel does nothing after releasing T');
  tDown(); wheel(-1); tUp();
  camNow(P);
  hit(P, 'keydown', { code: 'F2' });
  assert.equal(S().eyes, 2, 'spectator camera active');
  tDown(); hit(P, 'blur', {}); tUp();
  wheel(1);
  assert.deepEqual([S().speed, S().pace, R.told()], [0.1, 1.25, 'Flight speed 1.25x']);
  tDown();
  wheel(3);
  tDown({ repeat: true });
  wheel(1, { composedPath: () => [R.bar().line] });
  tUp();
  assert.deepEqual([S().speed, S().pace, S().pinned], [1, 1.25, false], 'T + wheel on the picture and timeline leaves the bar alone');
  wheel(-1);
  assert.deepEqual([S().speed, S().pace], [1, 1], 'wheel changes flight again as soon as T is released');
  const a = S().pos; await P.run(1000, 8);
  R.setSpeed(0.5); const b = S().pos; await P.run(1000, 8);
  assert.ok(Math.abs(b - a - 1000) < 20 && Math.abs(S().pos - b - 500) < 20, 'and it plays so');
  R.setSpeed(1);
  // T
  await P.run(4000, 8);
  assert.deepEqual([S().up, S().pinned], [false, false], 'nothing moved: no bar');
  tDown(); tUp(); await P.run(6000, 8);
  assert.deepEqual([S().up, S().pinned], [true, true], 'T: up, and it stays');
  tDown({ repeat: true }); tUp(); tDown({ ctrlKey: true }); tUp(); await P.run(16, 8);
  assert.equal(S().up, true, 'not held down, not with Ctrl');
  tDown(); wheel(1); tUp();
  assert.deepEqual([S().speed, S().pinned], [1.25, true], 'adjusting playback keeps the bar pinned');
  tDown(); tUp(); await P.run(16, 8);
  assert.deepEqual([S().up, S().pinned], [false, false], 'T again: away');
  hit(P, 'pointermove', { ...way, clientX: 300, clientY: 300 }); await P.run(16, 8);
  assert.equal(S().up, true, 'the mouse brings it back as before');
  await P.run(3000, 8);
  assert.equal(S().up, false, 'for a while');
  hit(P, 'pointermove', { ...way, clientX: 320, clientY: 300 }); await P.run(16, 8);
  tDown(); tUp(); await P.run(16, 8);
  assert.deepEqual([S().up, S().pinned], [false, false], 'up by the mouse: T puts it away');
  assert.equal(S().errors, 0);
});

/** A battle with four players, me = Goku; P.tank(name, x, y, angle of the hull, of the turret on it): drawn there in every frame from now on (null: no tank). */
function followed(w, d, P) {
  filmed(w, d, P);
  class Vec { constructor() { this.x = this.y = this.z = 0; } }
  const ids = { Goku: 1, Anna: 2, Zed: 3, bert: 4 }, vec = (x, y, z) => Object.assign(new Vec(), { x, y, z }), at = new Map();
  P.players = [['Zed', 'TEAM_A'], ['Goku', 'TEAM_B'], ['bert', 'TEAM_A', 'CL'], ['Anna', 'TEAM_B']].map(([name, team, clan]) => ({ id: { lo: ids[name], hi: 7 }, name, team, clan, me: name === 'Goku', online: true }));
  w.__tkTank = { pos: 'pos', rot: 'rot', quat: ['w', 'x', 'y', 'z'], turn: 'turn', up: 'up', mount: 'mount' };
  w.__tkNav = { matchSnap: () => ({ players: P.players }) };
  w.__tkHud = { _store: { bas_1: {} }, _stores: [] };
  P.free = 1;
  w.__tkCast = (_part, from, way) => { assert.ok(from instanceof Vec && way instanceof Vec); return way.x || way.y ? P.free : 1; };
  P.tank = (name, x, y, hull = 0, turn = 0) => { if (x == null) at.delete(name); else at.set(name, [{ pos: vec(x, y, 100), rot: { w: Math.cos(hull / 2), x: 0, y: 0, z: Math.sin(hull / 2) }, mount: vec(0, 0, 50) }, { turn }]); };
  P.draws = () => { const f = () => { for (const [n, [hull, gun]] of at) w.__tkHud.gun({ lo: ids[n], hi: 7 }, { ...gun }, hull); P.cam = camNow(P); w.requestAnimationFrame(f); }; f(); };
}
const following = async (more = [], meta = undefined) => {
  const P = page(tape([...LONG(), cam(1400, 50, 0.6), ...more].sort((x, y) => x.ms - y.ms), meta), null, followed), S = () => P.window.__tkReplay();
  const who = () => { const p = P.window.__tkReplay.players().find((x) => x.id === S().who); return p ? p.name : S().who; };
  await connect(P); say(P, 1);
  for (const f of P.watchers) f();
  P.tank('Anna', 5000, 0); P.tank('Zed', 0, 9000, Math.PI / 2);
  P.draws();
  await P.run(6000, 8);
  return { P, S, who };
};

test('replay page: only the player under the camera carries a small flag, nobody in spectator mode', async () => {
  const { P } = await following([], { entry: { acc: '700000001' } });
  const small = P.window.__tkRpFlag, me = { lo: 1, hi: 7 }, teammate = { lo: 2, hi: 7 };
  const flags = () => [small(me), small(teammate), small(null)];
  assert.deepEqual(flags(), [true, false, false]);
  const view = async (code) => { hit(P, 'keydown', { code }); await P.run(24, 8); };
  await view('F6');
  assert.deepEqual(flags(), [false, true, false]);
  await view('F2');
  assert.deepEqual(flags(), [false, false, false]);
  await view('F1');
  assert.deepEqual(flags(), [false, true, false]);
  await view('F1');
  assert.deepEqual(flags(), [true, false, false]);
});

test('replay page: F6 / F7 = another player, from behind his turret; F2 starts there, F1 goes back to him, once more to the recorder', async () => {
  const { P, S, who } = await following(), near = (a, b, d = 1) => a.every((x, i) => Math.abs(x - b[i]) <= d), mine = P.cam, K = (code) => hit(P, 'keydown', { code });
  assert.deepEqual(P.window.__tkReplay.players().map((p) => p.name), ['Anna', 'Goku', 'bert', 'Zed'], 'the recorder\'s team first, by name');
  K('F6'); await P.run(16, 8);
  assert.equal(who(), 'Anna');
  const [p, r] = P.cam;
  assert.ok(near([p[0], r[1], r[2]], [5000, 0, 0]) && p[1] < -700 && p[1] > -1100 && p[2] > 400 && r[0] < -0.2, `behind and above it, looking down: ${p} ${r}`);
  assert.ok(P.window.__tkHud.away() && !S().bar, 'from outside; the bar stays away');
  assert.deepEqual([...P.window.__tkHud._away].sort(), ['aimDot', 'effects', 'emoteButton', 'overdrive', 'ownBars', 'radar', 'sideButtons', 'supplies'], 'another player\'s view: nothing of the recorder\'s (his radar neither: this script can\'t put its middle elsewhere)');
  K('F6'); await P.run(16, 8);
  assert.equal(who(), 'Zed', 'round the end');
  assert.ok(near([P.cam[1][2]], [Math.PI / 2], 1e-3) && P.cam[0][0] > 700 && Math.abs(P.cam[0][1] - 9000) < 1, `its hull turned to the left: ${P.cam[0]}`);
  K('F7'); await P.run(16, 8);
  // the turret turns: the camera goes after it, without a jerk
  P.tank('Anna', 5000, 0, 0, 1);
  const yaw = [];
  for (let i = 0; i < 500; i++) { await P.run(8, 8); yaw.push(P.cam[1][2]); }
  assert.ok(yaw[0] < 0.05 && yaw.every((x, i) => !i || x >= yaw[i - 1]) && Math.abs(yaw.at(-1) - 1) < 0.02, `${yaw[0]} .. ${yaw.at(-1)}`);
  // paused: it stands; the spectator from there; back
  await press(P, 'Space', 8);
  const stood = P.cam;
  await P.run(500, 8);
  assert.ok(near([...P.cam[0], ...P.cam[1]], [...stood[0], ...stood[1]], 0.01));
  let built = 0;
  P.window.__tkHud.requestRebuild = () => { built++; return true; };
  K('F2');
  assert.ok(near(S().spot.p, stood[0], 0.01) && who() === 'Anna');
  assert.deepEqual([...P.window.__tkHud._away].sort(), ['aimDot', 'effects', 'emoteButton', 'overdrive', 'ownBars', 'radar', 'sideButtons', 'supplies'], 'the spectator: nothing of the recorder\'s on the HUD, his radar neither');
  K('KeyW'); await P.run(400, 8); hit(P, 'keyup', { code: 'KeyW' }); await P.run(800, 8);
  assert.ok(Math.hypot(...P.cam[0].map((x, i) => x - stood[0][i])) > 500);
  K('F1'); await P.run(30, 8);
  assert.ok(S().eyes === 1 && who() === 'Anna' && near(P.cam[0], stood[0], 0.1), 'the same player');
  assert.equal(built, 0, 'the HUD is never built anew for it (that shows the chat lines twice)');
  K('F1'); await P.run(30, 8);
  assert.deepEqual([S().who, P.cam[0], P.window.__tkHud.away(), P.window.__tkHud._away], [null, mine[0], false, null], 'what the recorder saw, with his HUD');
  assert.equal(S().errors, 0);
});
test('replay page: F8 opens the Tab switches and reset leaves shared display preferences alone', async () => {
  const P = page(tape(LONG()), null, (w, d, p) => {
    followed(w, d, p);
    w.__tkHud.replayTab = {
      items: [{ key: 'modules', label: 'Protection modules' }], values: () => [!p.hidden], changed: () => !!p.hidden,
      toggle: k => { p.hidden = k; }, reset: () => { p.hidden = null; },
    };
  });
  await connect(P); say(P, 1);
  for (const f of P.watchers) f();
  P.draws();
  await P.run(100, 8);
  const R = P.window.__tkReplay, b = R.bar(), start = R.see();
  const classes = new Set();
  b.see.classList.toggle = (name, on) => on ? classes.add(name) : classes.delete(name);
  b.see.classList.contains = name => classes.has(name);
  assert.match(b.root.innerHTML, /data-do="tab-option" data-k="modules"/);
  key(P, 'Space'); key(P, 'F8');
  await P.run(100, 8);
  assert.ok(classes.has('show-tab') && classes.has('on') && R().paused);
  const click = action => hit(P, 'click', { composedPath: () => [{ dataset: { do: action, k: 'modules' } }, b.see, b.host] });
  click('tab-option');
  assert.equal(P.hidden, 'modules');
  click('tab-reset');
  assert.equal(P.hidden, null);
  key(P, 'F8');
  await P.run(100, 8);
  assert.ok(!classes.has('on') && R().paused);
  assert.deepEqual(R.see(), start);
  assert.ok(!P.said.some(([k]) => k === 'see'));
});
test('replay page: F8 reveals independent result switches only after turning off sync', async () => {
  const keys = ['sync', 'modules', 'crystals', 'stars'];
  let modules = true, results = keys.map(() => true);
  const P = page(tape(LONG()), null, (w, d, p) => {
    followed(w, d, p);
    w.__tkHud.replayTab = {
      items: [{ key: 'modules', label: 'Protection modules' }], values: () => [modules], changed: () => !modules,
      toggle: () => { modules = !modules; }, reset: () => { modules = true; },
      results: {
        items: keys.map(key => ({ key, label: key })), synced: () => results[0],
        values: () => results[0] ? [true, modules, true, true] : results,
        changed: () => results.some(on => !on), reset: () => { results.fill(true); },
        toggle: key => { const i = keys.indexOf(key); results[i] = !results[i]; },
      },
    };
  });
  await connect(P); say(P, 1);
  for (const f of P.watchers) f();
  P.draws();
  await P.run(100, 8);
  const b = P.window.__tkReplay.bar();
  const click = (action, k) => hit(P, 'click', { composedPath: () => [{ dataset: { do: action, k } }, b.see, b.host] });
  const [, panel] = b.boards;
  for (const x of panel.switches) x.setAttribute = (name, value) => { x[name] = value; };
  const checked = () => panel.switches.map(x => x['aria-checked']);
  key(P, 'Space'); key(P, 'F8');
  assert.match(b.root.innerHTML, /data-do="results-option" data-k="sync"/);
  assert.ok(b.resultSettings.hidden);
  click('tab-option', 'modules');
  assert.deepEqual(checked(), ['true', 'false', 'true', 'true']);
  for (const key of keys.slice(1)) click('results-option', key);
  assert.ok(results.every(Boolean) && panel.switches.slice(1).every(x => x['aria-disabled'] === 'true'));
  click('results-option', 'sync');
  assert.ok(!b.resultSettings.hidden && panel.switches.slice(1).every(x => x['aria-disabled'] === 'false'));
  click('results-option', 'crystals');
  click('tab-reset');
  assert.deepEqual(checked(), ['false', 'true', 'false', 'true']);
  click('tab-option', 'modules');
  click('results-reset');
  assert.ok(b.resultSettings.hidden && !modules);
  assert.deepEqual(checked(), ['true', 'false', 'true', 'true']);
  assert.ok(!P.said.some(([k]) => k === 'see'));
  assert.equal(P.window.__tkReplay().errors, 0);
});
test('replay page: the timeline has one radar control and restores its hidden state before changing views', async () => {
  const P = page(tape(LONG()), null, (w, d, p) => {
    followed(w, d, p);
    w.__tkRpRadar = 1;
    p.T = { see: { radar: false } };
  });
  await connect(P); say(P, 1);
  for (const f of P.watchers) f();
  P.draws();
  await P.run(100, 8);
  const R = P.window.__tkReplay, H = P.window.__tkHud, html = R.bar().root.innerHTML;
  assert.deepEqual([...H._away], ['radar']);
  assert.equal(html.match(/data-k="radar"/g)?.length, 1);
  assert.match(html, /Show radar/);
  const controls = [...html.matchAll(/data-do="(set|marks|cam|players|shelf|hide)"/g)].map(m => m[1]);
  assert.deepEqual(controls, ['set', 'marks', 'cam', 'players', 'hide', 'shelf']);
  const button = { dataset: { do: 'see', k: 'radar', s: '0' } };
  hit(P, 'click', { composedPath: () => [button, R.bar().host] });
  assert.equal(R.see().radar, true);
  assert.equal(H._away, null);
});
test('replay page: one radar switch follows either team and the spectator, and team chat stays private', async () => {
  const { P, S, who } = await following(), H = P.window.__tkHud, R = P.window.__tkReplay, K = (code) => hit(P, 'keydown', { code });
  class V3 { constructor(x, y, z) { Object.assign(this, { x, y, z }); } }
  const v = new V3(1, 2, 3), tank = (lo) => ({ tkId: { lo, hi: 7 } }), mine = tank(1), xyz = (o) => [o.x, o.y, o.z];
  const away = () => (H._away ? [...H._away].sort() : []), REST = ['aimDot', 'effects', 'emoteButton', 'overdrive', 'ownBars', 'sideButtons', 'supplies'];
  P.window.__tkRpRadar = 1;
  let redrawn = 0; P.window.__tkRpChat = () => { redrawn++; }; // (patch replayTeamChat: the chat on the picture made anew, team lines left out)
  assert.deepEqual([R.see().radar, H.radarAt(v) === v, H.radarAt(v, tank(2), mine) === v, xyz(H.radarAt(v, mine, mine))[0], H.teamLine()], [true, true, true, 1e9, true],
    'his own view: the game\'s, his own tank without a mark as in the game; his team chat');
  R.setSee('radar', 0, false);
  assert.deepEqual(away(), ['radar'], 'the recorder can hide the radar too');
  R.setSee('radar', 0, true);
  assert.deepEqual(away(), []);
  K('F6'); await P.run(16, 8);
  assert.equal(who(), 'Anna');
  const mid = H.radarAt(v);
  assert.ok(mid instanceof V3 && mid !== v && xyz(v).join() === '1,2,3', 'a vector of the same kind, his left as it was');
  assert.deepEqual([xyz(mid), xyz(H.radarAt(v, mine, mine)), xyz(H.radarAt(v, tank(2), mine))[0], away(), H.teamLine()], [[5000, 0, 100], [5000, 0, 100], 1e9, REST, true],
    'Anna\'s view: her radar, centred on her tank, the recorder\'s with a mark, hers without; nothing else of his; his team\'s chat is hers too');
  assert.equal(redrawn, 0, 'a team line was drawn, and she may see it: the chat stays');
  K('F6'); await P.run(16, 8);
  assert.deepEqual([who(), xyz(H.radarAt(v)), H.teamLine()], ['Zed', [0, 9000, 100], false], 'follow the opposing tank without exposing team chat');
  assert.equal(redrawn, 1, 'the team lines that were up go with the view: the chat is made anew, once');
  R.setSee('radar', 0, false);
  assert.deepEqual([away(), R.see().radar], [[...REST, 'radar'].sort(), false], 'off for the followed player');
  K('F2');
  assert.ok(away().includes('radar'), 'stays off when changing camera');
  R.setSee('radar', 0, true);
  assert.deepEqual([away(), H.teamLine()], [REST, false], 'the spectator has a radar and no team chat');
  assert.equal(redrawn, 1, 'no team line was drawn since: not again');
  assert.deepEqual(xyz(H.radarAt(v)), [S().spot.p[0], S().spot.p[1], 100], 'centred on him, as high as the tank nearest to him');
  assert.equal(xyz(H.radarAt(v, tank(2), mine))[0], S().spot.p[0], 'every tank has its mark');
  R.setSee('radar', 0, false);
  assert.deepEqual(away(), [...REST, 'radar'].sort(), 'switched off');
  delete P.window.__tkRpRadar; R.setSee('radar', 0, true);
  assert.ok(away().includes('radar'), 'a script that can\'t: never the recorder\'s radar in another view');
  K('F1'); await P.run(30, 8); K('F1'); await P.run(30, 8);
  assert.deepEqual([S().who, H._away, H.radarAt(v) === v, H.teamLine()], [null, null, true, true], 'back to the recorder: all his');
  assert.equal(redrawn, 2, 'back where they are seen: the chat anew once more, with them');
  K('F2');
  assert.equal(redrawn, 3, 'one was drawn in his view again: gone for the spectator');
  delete P.window.__tkRpChat; K('F1'); await P.run(30, 8); H.teamLine(); K('F2'); // (a script without that part: nothing to call, no error)
  assert.equal(S().errors, 0);
});
test('replay page: behind another player, Q lifts the camera and E lowers it while held, paused too; it stays so for the next player; in the recorder\'s own view the keys do nothing', async () => {
  const { P, S, who } = await following(), mine = P.cam, K = (code) => hit(P, 'keydown', { code }), up = (code) => hit(P, 'keyup', { code }), high = () => P.cam[0][2];
  K('KeyQ'); await P.run(600, 8); up('KeyQ'); await P.run(600, 8);
  assert.deepEqual([S().who, P.cam[0]], [null, mine[0]], 'his own camera is the recorded one');
  K('F6'); await P.run(1500, 8);
  const was = high();
  K('KeyQ'); await P.run(500, 8); up('KeyQ');
  const rising = high();
  await P.run(1500, 8);
  assert.ok(who() === 'Anna' && rising > was + 50 && high() > was + 500, `up: ${was} -> ${rising} -> ${high()}`);
  const top = high();
  await P.run(500, 8);
  assert.ok(Math.abs(high() - top) < 5, 'let go: it stays');
  K('KeyE'); await P.run(2000, 8); up('KeyE'); await P.run(1500, 8);
  const low = high();
  assert.ok(low < was - 100 && low > 100, `down to the lowest: ${low}`);
  K('F6'); await P.run(1500, 8);
  assert.ok(who() === 'Zed' && Math.abs(high() - low) < 20, `the next player from as low: ${high()}`);
  await press(P, 'Space', 8);
  const stood = high();
  K('KeyQ'); await P.run(400, 8); up('KeyQ'); await P.run(100, 8);
  assert.ok(S().paused && high() > stood + 300, `paused: ${stood} -> ${high()}`);
  assert.equal(S().errors, 0);
});

test('replay page: the followed one is dead: the camera stays, then goes to where he comes back; closer before a wall; he leaves: what the recorder saw', async () => {
  const { P, S, who } = await following(), K = (code) => hit(P, 'keydown', { code }), mine = P.cam[0];
  K('F6'); await P.run(200, 8);
  const was = P.cam[0];
  P.tank('Anna', null); await P.run(3000, 8);
  assert.deepEqual(P.cam[0], was);
  P.tank('Anna', -8000, 0); await P.run(16, 8);
  assert.ok(Math.abs(P.cam[0][0] + 8000) < 1, 'no gliding there');
  P.free = 0.3; await P.run(2000, 8);
  assert.ok(P.cam[0][1] > -400 && P.cam[0][2] > 170 + 140, `a wall: closer, not too low: ${P.cam[0]}`);
  P.free = 1;
  // (chosen while he's dead: where he was)
  P.tank('Zed', null); await P.run(100, 8); K('F6'); await P.run(16, 8);
  assert.ok(who() === 'Zed' && Math.abs(P.cam[0][1] - 9000) < 1);
  P.players = P.players.filter((p) => p.name !== 'Zed'); await P.run(1000, 8);
  assert.deepEqual(P.cam[0], mine);
  // (never had a tank)
  P.window.__tkReplay.follow(P.window.__tkReplay.players().find((p) => p.name === 'bert')); await P.run(16, 8);
  assert.deepEqual([who(), P.cam[0]], ['bert', mine]);
  P.tank('bert', 100, 100); await P.run(16, 8);
  assert.ok(Math.abs(P.cam[0][0] - 100) < 1, 'as soon as he has one');
  assert.equal(S().errors, 0);
});

test('replay page: F4 = the auto switch: somebody else every few seconds, sooner when he died, never a dead one; whoever is chosen by hand stays; paused it waits', async () => {
  const { P, S, who } = await following(), K = (code) => hit(P, 'keydown', { code }), name = () => who() || 'Goku';
  P.tank('Goku', 0, 0); P.tank('bert', 300, 0); await P.run(16, 8);
  K('F4'); await P.run(16, 8);
  assert.ok(S().auto && name() !== 'Goku', 'at once');
  const watch = async (ms) => { const l = [[name(), 0]]; for (let t = 0; t < ms; t += 8) { await P.run(8, 8); if (name() !== l.at(-1)[0]) l.push([name(), t]); } return l; };
  await press(P, 'Space', 8);
  assert.equal((await watch(30000)).length, 1, 'paused');
  await press(P, 'Space', 8);
  const l = await watch(21000);
  assert.ok(l.length >= 2 && l.slice(2).every((x, i) => x[1] - l[i + 1][1] >= 7900), JSON.stringify(l));
  // he dies: the wreck for a moment, then another one; not back to him while he's dead
  K('F4'); K('F4'); await P.run(16, 8); // (off and on = somebody new: his time isn't up for 8 s)
  const dead = name(), p = P.players.find((x) => x.name === dead);
  p.deaths = 1;
  const m = await watch(4000);
  assert.ok(m.length === 2 && m[1][1] > 1500 && m[1][1] < 3500, `${dead}: ${JSON.stringify(m)}`);
  K('F7'); await P.run(16, 8);
  assert.ok(!S().auto && S().errors === 0, 'chosen by hand');
  K('F4'); assert.ok(S().auto && name() !== dead);
  K('F2'); assert.ok(!S().auto && S().eyes === 2, 'the spectator');
  K('F4'); await P.run(16, 8); assert.ok(S().auto && S().eyes === 1);
  K('F4'); assert.ok(!S().auto);
});

/** Somebody is killed: the packet and its listed command (the killer's id is the first thing behind it). */
const kill = (ms, who, by) => [inn(ms, bytes(who, KILLED, by, [0, 0, 0x17, 0x70])), cmd(ms, who, KILLED, 16)];
const ANNA = '0000000700000002', ZED = '0000000700000003', BERT = '0000000700000004', GOKU = '0000000700000001';

test('tape: who was killed when and by whom', () => {
  const k = tape([...START, ...kill(3000, ANNA, GOKU), ...kill(5000, BERT, ZED), ...kill(7000, BERT, BERT), ...kill(8000, GOKU, '0000000000000000'), inn(9000, [1])]).kills;
  assert.deepEqual([[...k.ms], [...k.who].map((i) => k.ids[i]), [...k.by].map((i) => k.ids[i] || null)], [[3000, 5000, 7000, 8000], ['2,7', '4,7', '4,7', '1,7'], ['1,7', '3,7', null, null]]);
  assert.deepEqual([...tape([...START, inn(9000, [1])]).kills.ms], []);
});

// A Railgun Master battle, made up: Goku (the recorder) and Anna against Zed and bert. A packet = its commands one after the other ([tank or turret, method, what it says]).
const HEALTH = '297d8dcfcab30f91', CRIT = '0978d52a126ef183', NUMBERS = '162aba28333e3558', RAIL_CC = '171562dd6e76ff2f', CHARGING = '1db76ecf1c560691';
const f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatBE(v); return b; };
const pack = (ms, ...cmds) => { let at = 0; const l = []; for (const [obj, m, says] of cmds) { l.push(cmd(ms, obj, m, at + 16)); at += 16 + bytes(says).length; } return [inn(ms, bytes(...cmds.flatMap(([obj, m, says]) => [obj, m, says]))), ...l]; };
const born = (who, team, full) => [who, SPAWNED, bytes([0, 0, 0, team], Buffer.alloc(24), [full >> 8, full & 255], [0, 1])];
const shot = (gun, by, ...at) => [gun, RAIL[1], bytes(by, Buffer.alloc(12), [at.length], ...at, [at.length], Buffer.alloc(12 * at.length))];
const GUNS = { [ZED]: 'ffffffff80000003', [BERT]: 'ffffffff80000004', [ANNA]: 'ffffffff80000002' };
/** Zed's Railgun loses half behind a tank, bert's and Anna's have no factor in the file. mate: what Anna's health says after Zed's shot through her into Goku. */
const railBattle = (mate = 590) => [...START, out(1100, bytes(GOKU, MOVE, Buffer.alloc(29))),
  inn(1200, bytes([1, 2], GUNS[ZED], [9, 9, 9], RAIL_CC, [0, 0, 4, 0x4c], f32(0.5), [7])),
  ...pack(2000, born(GOKU, 1, 1200), born(ANNA, 1, 1200), born(ZED, 0, 1200), born(BERT, 0, 1300)),
  // Zed through Anna into Goku, a normal shot: 610, and half of it behind her. Both are the recorder's team: their health is sent
  ...pack(3000, shot(GUNS[ZED], ZED, ANNA, GOKU), [ANNA, HEALTH, f32(mate)], [GOKU, HEALTH, f32(895)]),
  // Anna hits Zed, critical: nobody says his health
  ...pack(4000, shot(GUNS[ANNA], ANNA, ZED), [ZED, CRIT, []]),
  // Goku's own shot doesn't come back, its number does: 610 on bert
  ...pack(5000, [GOKU, NUMBERS, bytes([1], [0], f32(610), [0, 0, 0, 0], [0], BERT)]),
  // bert through Zed (his teammate: no damage, but a place) and an empty entry into Anna: his factor isn't in the file
  ...pack(6000, shot(GUNS[BERT], BERT, ZED, '0000000000000000', ANNA), [ANNA, HEALTH, f32(mate - 610 * 0.93651 ** 2)]),
  // Anna on bert again, then she kills him
  ...pack(7000, shot(GUNS[ANNA], ANNA, BERT)),
  ...pack(8000, shot(GUNS[ANNA], ANNA, BERT), [BERT, KILLED, bytes(ANNA, [0, 0, 0x17, 0x70])]),
  inn(9000, [1])];
test('tape: Railgun Master: the enemies\' health worked out of spawns, shots, criticals, the shooter\'s factor and the own numbers, told as the server would', () => {
  const t = tape(railBattle()), told = steps(t).map((s) => ({ ms: s.ms, ...unframe(s.b) })).filter((s) => s.data.length === 20 && s.data.subarray(8, 16).toString('hex') === HEALTH && !s.data.subarray(0, 8).equals(Buffer.from(ANNA, 'hex')) && !s.data.subarray(0, 8).equals(Buffer.from(GOKU, 'hex')));
  assert.ok(t.rail.ok, t.rail.says);
  assert.match(t.rail.says, /fits 5, doesn't 0, .* turrets with a factor 1 of 3, shots without one 1, empty entries 1$/);
  assert.deepEqual(told.map((s) => [s.ms, s.data.subarray(0, 8).toString('hex'), Math.round(s.data.readFloatBE(16) * 10) / 10, [...s.map]]),
    [[4000, ZED, 90, [0]], [5000, BERT, 690, [0]], [7000, BERT, 80, [0]]], 'after each hit, behind its packet; none for a dead tank or for those whose health is sent');
  const at = steps(t).findIndex((s) => s.ms === 4000);
  assert.equal(steps(t)[at + 1].ms, 4000, 'right behind the shot\'s packet');
});
const battleOptions = (...options) => inn(1100, bytes('66b71fab7366f25d', [1, 0, options.length], ...options.map(n => [0, 0, 0, n])));
const activeTank = (id, team, hp) => bytes(id, '1dd92f87b3f87698', [hp >> 8, hp & 255, 0, 0, 0, 0, 3], Buffer.alloc(31), [0, 0, 0, team]);
test('Railgun Master: a shooter already in battle only damages a teammate with recorded friendly fire', () => {
  for (const [options, on] of [[[], false], [[battleOptions(6, 15)], false], [[battleOptions(6, 7, 15)], true]]) {
    const list = [...options, inn(1200, bytes(activeTank(ZED, 0, 900), activeTank(ANNA, 1, 1000), GUNS[ZED], RAIL_CC, [0, 0, 4, 76], f32(0.5))),
      ...pack(1500, born(BERT, 0, 1300)), ...pack(2000, shot(GUNS[ZED], ZED, BERT, ANNA)),
      ...pack(2500, born(ZED, 1, 1200)), ...pack(3000, shot(GUNS[ZED], ZED, BERT))];
    const q = railHealth(list);
    assert.deepEqual(q.at.get(list.findIndex(x => x.ms === 2000)), on ? [[BERT, 690], [ANNA, 695]] : [[ANNA, 695]]);
    assert.deepEqual(q.at.get(list.findIndex(x => x.ms === 3000)), on ? [[BERT, 80]] : [[BERT, 690]], 'respawn changes the shooter’s side');
  }
});
test('Railgun Master: a teammate in the shot is not a second enemy for highlights, free-for-all has no teammates', () => {
  for (const team of [0, 2]) {
    const list = [...START, inn(1200, bytes(activeTank(ZED, team, 1200), activeTank(BERT, team, 1200), activeTank(ANNA, team === 2 ? 2 : 1, 1200))),
      ...pack(2000, shot(GUNS[ZED], ZED, BERT, ANNA)), inn(3000, [1])];
    assert.equal(railHealth(list).hits, team === 2 ? 2 : 1);
    assert.deepEqual([...tape(list).marks.kind], team === 2 ? [MARK.hits] : []);
  }
});
test('Railgun Master: a simultaneous enemy hit and health update cannot switch on friendly fire', () => {
  const list = [battleOptions(15), ...pack(1200, born(GOKU, 1, 1200), born(ANNA, 1, 1200), born(BERT, 0, 1200), born(ZED, 0, 1200)),
    ...pack(2000, shot(GUNS[ANNA], ANNA, GOKU), shot(GUNS[ZED], ZED, GOKU), [GOKU, HEALTH, f32(590)]),
    ...pack(3000, shot(GUNS[ZED], ZED, BERT), shot(GUNS[ANNA], ANNA, BERT))];
  const q = railHealth(list, Buffer.from(GOKU, 'hex'));
  assert.deepEqual([q.hits, q.good, q.bad], [2, 1, 0]);
  assert.deepEqual([...q.at.values()], [[[BERT, 590]]]);
});
test('Railgun Master: unknown shooters cannot cause guessed damage and own numbers respect friendly fire', () => {
  for (const on of [false, true]) {
    const list = [battleOptions(on ? 7 : 6), ...pack(1200, born(GOKU, 1, 1200), born(ANNA, 1, 1200)),
      ...pack(2000, shot(GUNS[ZED], ZED, ANNA)),
      ...pack(3000, [GOKU, NUMBERS, bytes([1, 0], f32(610), Buffer.alloc(5), ANNA)])];
    const q = railHealth(list, Buffer.from(GOKU, 'hex'));
    assert.equal(q.hits, 0);
    assert.deepEqual([...q.at.values()], on ? [[[ANNA, 590]]] : []);
  }
});
test('replay results: count friendly damage only when enabled, exclude heals, preserve incomplete totals and saved data', () => {
  const number = (id, amount, type, crit) => bytes([crit], f32(amount), [0, 0, 0, type, 0], id);
  const saved = { dealt: 1970, hits: 3, crits: 1, taken: 400, sup: {}, multi: {} };
  const replay = (on, my) => tape([...START, out(1050, bytes(GOKU, MOVE, Buffer.alloc(29))), battleOptions(on ? 7 : 6),
    ...pack(1200, born(GOKU, 1, 1200), born(ANNA, 1, 1200), born(ZED, 0, 1200)),
    ...pack(2000, [GOKU, NUMBERS, bytes([3], number(ANNA, 1110, 0, 1), number(ZED, 610, 0, 0), number(GOKU, 250, 1, 0))]),
    inn(3000, [1])], { entry: { acc: GOKU, my } }).my;
  assert.deepEqual(replay(false, saved), { ...saved, dealt: 610, hits: 1, crits: 0 });
  assert.deepEqual(replay(true, saved), { ...saved, dealt: 1720, hits: 2, crits: 1 });
  const incomplete = { ...saved, hits: 4, dealt: 2580 };
  assert.deepEqual(replay(false, incomplete), incomplete);
  assert.equal(saved.dealt, 1970);
});
test('tape: a battle where the worked out health doesn\'t fit what\'s sent gets none of it', () => {
  const t = tape(railBattle(500)), n = steps(tape(railBattle())).length;
  assert.ok(!t.rail.ok && /doesn't [1-9]/.test(t.rail.says), t.rail.says);
  assert.equal(steps(t).length, n - 3, 'nothing is told');
  assert.ok(!tape([...START, inn(9000, [1])]).rail.ok, 'no Railgun at all');
});
test('tape: Railgun Master: what every other player\'s Railgun did when (came in, began to charge, shot) and how long it charges and reloads, for their reload bars', () => {
  const g = tape([...railBattle().slice(0, -1), ...pack(8500, [GUNS[ZED], CHARGING, bytes(ZED)]), inn(9000, [1])]).rail.guns, of = (n) => [...g.ms.subarray(g.at[n], g.at[n + 1])].map((ms, i) => [ms, g.kind[g.at[n] + i]]);
  assert.deepEqual(g.ids, ['2,7', '3,7', '4,7'], 'not the recorder: his bar is recorded');
  assert.deepEqual([of(0), of(1), of(2)], [[[2000, 0], [4000, 2], [7000, 2], [8000, 2]], [[2000, 0], [3000, 2], [8500, 1]], [[2000, 0], [6000, 2]]]);
  assert.deepEqual([g.charge, g.reload], [[1100, 1100, 1100], [2600, 2600, 2600]], 'the file\'s times, the usual ones where it has none');
  assert.equal(tape(railBattle(500)).rail.guns, null, 'none where the battle isn\'t understood');
});
test('tape: where each Railgun shot of another player went, out of its message: with tanks hit or without, down on the floor too; none in it, or no shooter: left out', () => {
  const to = (x, y, z) => bytes(f32(x), f32(y), f32(z)), G = GUNS[ZED];
  const a = tape([...START,
    ...pack(2000, [G, RAIL[1], bytes(ZED, to(1500, -2500.5, 300), [1], ANNA, [1], Buffer.alloc(12))]), // (through Anna, on to a wall)
    ...pack(3000, [G, RAIL[1], bytes(ZED, to(-800, 40, 120))]), // (nobody hit)
    ...pack(4000, [G, RAIL[1], bytes(ZED, to(7000, 9000, -0.000192))], [ANNA, HEALTH, f32(500)]), // (into the floor)
    ...pack(5000, [G, RAIL[1], bytes(ZED, [1], ANNA, [1], to(20, 30, 40))]), // (no point in it: the tanks hit come first)
    ...pack(6000, [G, RAIL[1], bytes(ZED)]), // (nothing but the shooter, the packet ends)
    ...pack(7000, [G, RAIL[1], bytes('0000000000000000', to(100, 200, 300))]),
    ...pack(8000, [GUNS[BERT], RAIL[1], bytes(BERT, to(0, 0, 0))], [GUNS[BERT], RAIL[1], bytes(BERT, to(60, 0, 0))]),
    inn(9000, [1])]).aims;
  assert.deepEqual([a.ids, [...a.at], [...a.ms]], [['3,7', '4,7'], [0, 3, 4], [2000, 3000, 4000, 8000]]);
  assert.deepEqual([...a.to].map((x) => Math.round(x * 1e4) / 1e4), [1500, -2500.5, 300, -800, 40, 120, 7000, 9000, -0.0002, 60, 0, 0]);
  assert.deepEqual(tape(railBattle()).aims.ids, [], 'a file whose shots say no place');
});
test('tape: the highlights: flags taken, dropped by whoever had it, back at the base (by a tank or by nobody, only with a message), brought home; the gold box, the round\'s end; multi hits: his numbers on 2+ enemies, another one\'s Railgun through 2+ living enemies', () => {
  const B = (h) => (h ? Buffer.from(h, 'hex') : Buffer.alloc(0)), flag = (n) => [0, 0, 0, n], num = (who, v) => bytes([0], f32(v), [0, 0, 0, 0], [0], who);
  const t = tape([...START, out(1100, bytes(GOKU, MOVE, Buffer.alloc(29))),
    ...pack(2000, born(GOKU, 1, 1200), born(ANNA, 1, 1200), born(ZED, 0, 1200), born(BERT, 0, 1300)),
    ...pack(3000, [SPACE, FLAG.taken, bytes(flag(0), ZED)]),
    ...pack(4000, [SPACE, FLAG.dropped, bytes(flag(0), f32(1), f32(2), f32(3))]),
    ...pack(5000, [SPACE, FLAG.back, bytes(flag(0), ANNA, [1])]),
    ...pack(5500, [SPACE, FLAG.back, bytes(flag(1), [0])]),
    ...pack(6000, [SPACE, FLAG.back, bytes(flag(0), [1])]),
    ...pack(7000, [SPACE, FLAG.taken, bytes(flag(1), GOKU)]),
    ...pack(8000, [SPACE, FLAG.home, bytes(flag(1), flag(1), GOKU)]),
    ...pack(8500, ['ffffffff80000671', GOLD, B(ANNA)]),
    ...pack(9000, [GOKU, NUMBERS, bytes([3], num(ZED, 610), num(BERT, 610), num(ANNA, 300))]),
    ...pack(9200, [GOKU, NUMBERS, bytes([2], num(ZED, 610), num(ANNA, 300))]),
    ...pack(9500, shot(GUNS[ZED], ZED, GOKU, BERT, ANNA)),
    ...pack(9600, [ANNA, KILLED, bytes(BERT, [0, 0, 0x17, 0x70])]),
    ...pack(9700, shot(GUNS[BERT], BERT, ANNA, GOKU)),
    ...pack(10000, [SPACE, FINISH, bytes([1, 0])]), inn(11000, [1])], { entry: { acc: GOKU } });
  const K = Object.fromEntries(Object.entries(MARK).map(([k, v]) => [v, k])), M = t.marks;
  assert.deepEqual([...M.ms].map((ms, i) => [ms, K[M.kind[i]], M.who[i] >= 0 ? M.ids[M.who[i]] : null, M.n[i], M.side[i]]), [
    [3000, 'taken', '3,7', 0, 2], [4000, 'dropped', '3,7', 0, 2], [5000, 'back', '2,7', 0, 1], [6000, 'back', null, 0, 1], [7000, 'taken', '1,7', 0, 1], [8000, 'home', '1,7', 0, 1],
    [8500, 'gold', '2,7', 0, 1], [9000, 'hits', '1,7', 2, 1], [9500, 'hits', '3,7', 2, 2], [10000, 'round', null, 0, 0]]);
  assert.deepEqual(tape([...START, inn(9000, [1])]).marks.ms.length, 0);
});
test('flag journeys follow the right flag through a handoff, ignore returned flags and keep long waits out of highlights', () => {
  const { moments } = require('../../src/replay-events');
  const flag = n => [0, 0, 0, n];
  const t = tape([...START, out(1100, bytes(GOKU, MOVE, Buffer.alloc(29))),
    ...pack(2000, born(GOKU, 1, 1200), born(ANNA, 1, 1200), born(ZED, 0, 1200)),
    ...pack(5000, [SPACE, FLAG.taken, bytes(flag(1), GOKU)]),
    ...pack(7000, [SPACE, FLAG.taken, bytes(flag(0), ZED)]),
    ...pack(12000, [SPACE, FLAG.dropped, bytes(flag(1), f32(1), f32(2), f32(3))]),
    ...pack(13000, [SPACE, FLAG.back, bytes(flag(0), [0])]),
    ...pack(14000, [SPACE, FLAG.taken, bytes(flag(1), ANNA)]),
    ...pack(21000, [SPACE, FLAG.home, bytes(flag(1), flag(1), ANNA)]),
    ...pack(25000, [SPACE, FLAG.taken, bytes(flag(0), ZED)]),
    ...pack(82000, [SPACE, FLAG.home, bytes(flag(0), flag(0), ZED)]), inn(90000, [1])],
    { entry: { players: [{ id: GOKU, me: true, name: 'Me', team: 'TEAM_B' }, { id: ZED, name: 'Zed', team: 'TEAM_A' }] } });
  assert.equal(t.sides['3,7'], 2);
  const m = moments(t);
  assert.deepEqual(m.deliveries.map(x => [x.pickup, x.capture]), [[5000, 21000], [25000, 82000]]);
  assert.equal(m.reel.length, 1);
  assert.ok(m.reel[0].at < 5000 && m.reel[0].end > 21000);
  assert.equal(m.reel[0].id, '1,7');
  assert.deepEqual(m.reel[0].changes, [{ at: 12500, id: '2,7' }]);
});
test('tape: Railgun Master: when both teams got full and when that was over; who was there at first from what builds the battle, then joins (with the team\'s count), leaves and a swap between rounds; nothing between a round\'s end and the next start, then only that they\'re full; other battles: none', () => {
  const NEWB = '0000000700000009', team = (n) => [0, 0, 0, n];
  const l = [...START,
    inn(500, bytes([7], Buffer.from('Sandbox'), [0], [0, 0, 0, 2], [3], Buffer.from('CTF'), GOKU, ANNA, ZED)), // (what builds the battle: 2 a team, Goku, Anna, Zed there)
    ...pack(2000, [SPACE, PEOPLE.join, bytes(BERT, [2], 'aa', ZED, 'bbbb', BERT, team(1))]), // (Bravo: 2 now)
    ...pack(3000, [SPACE, PEOPLE.leave, bytes(ANNA)]),
    ...pack(4000, [SPACE, PEOPLE.join, bytes(NEWB, [2], GOKU, 'cc', NEWB, team(0))], ['ffffffff80000671', GOLD, bytes(ZED)]), // (another command behind it)
    ...pack(5000, [SPACE, PEOPLE.swap, bytes([2], 'dd', GOKU, 'ee', ZED, [1], 'ff', NEWB)]),
    ...pack(6000, [SPACE, FINISH, bytes([1, 0])]), ...pack(6500, [SPACE, PEOPLE.join, bytes(ANNA, [2], NEWB, ANNA, team(1))]), // (full again after the round: not said then)
    ...pack(7000, [SPACE, '78da1f38696374f4', bytes([0, 0, 0, 0])]), // (but when the next one starts)
    ...pack(7500, [SPACE, FINISH, bytes([1, 0])]), ...pack(7600, [SPACE, PEOPLE.leave, bytes(ZED)]), ...pack(8000, [SPACE, '78da1f38696374f4', bytes([0, 0, 0, 0])]), // (short at the start: not said)
    ...pack(8500, [SPACE, PEOPLE.join, bytes(ZED, [2], GOKU, ZED, team(0))]), // (full again: said)
    inn(9000, [1])];
  const players = [[GOKU, 'TEAM_A'], [ANNA, 'TEAM_A'], [ZED, 'TEAM_B'], [BERT, 'TEAM_B'], [NEWB, 'TEAM_A']].map(([id, t]) => ({ id: id.replace(/^0+/, ''), team: t }));
  const meta = { entry: { acc: GOKU, map: 'Sandbox', mode: 'CTF', formatName: 'Railgun Master', players } };
  assert.deepEqual(teamsFull(l, meta), [{ ms: 2000, full: true, a: 2, b: 2 }, { ms: 3000, full: false, a: 1, b: 2 }, { ms: 4000, full: true, a: 2, b: 2 }, { ms: 5000, full: false, a: 2, b: 1 }, { ms: 7000, full: true, a: 2, b: 2 }, { ms: 8500, full: true, a: 2, b: 2 }]);
  const M = tape(l, meta).marks, K = Object.fromEntries(Object.entries(MARK).map(([k, v]) => [v, k]));
  assert.deepEqual([...M.ms].map((ms, i) => [ms, K[M.kind[i]], M.n[i]]).filter((x) => x[1] === 'full' || x[1] === 'thin'), [[2000, 'full', 130], [3000, 'thin', 66], [4000, 'full', 130], [5000, 'thin', 129], [7000, 'full', 130], [8500, 'full', 130]]);
  assert.deepEqual(teamsFull(l, { entry: { ...meta.entry, formatName: 'PRO battles' } }), [], 'Railgun Master only');
  // (full where the replay starts: he joined at 2 v 1 and made it 2 v 2, or a later round that starts full: a marker there)
  const joined = [...START, inn(500, bytes([7], Buffer.from('Sandbox'), [0], [0, 0, 0, 2], [3], Buffer.from('CTF'), GOKU, ANNA, ZED, BERT)), ...pack(2000, [SPACE, PEOPLE.leave, bytes(ZED)]), inn(9000, [1])];
  assert.deepEqual(teamsFull(joined, meta, 600), [{ ms: 600, full: true, a: 2, b: 2 }, { ms: 2000, full: false, a: 2, b: 1 }]);
  const cut = tape([...joined.slice(0, START.length + 1), cam(1500), cam(1530)], meta);
  assert.deepEqual([...cut.marks.ms], [1500], 'full at the first camera even if the recording ends before another packet');
  assert.deepEqual(teamsFull(l, meta, 4500).filter((c) => c.ms === 4500), [{ ms: 4500, full: true, a: 2, b: 2 }], 'a later start');
  assert.deepEqual(teamsFull(l, meta, 2100).filter((c) => c.ms === 2100), [], 'not twice: "full" 0.1 s before it');
});

test('replay page: the highlights of the watched player (kills, deaths, multi kills) and everybody\'s on the timeline; Up / Down = 3 s before the one before / after; each kind switched off and on, kept for the next replay', async () => {
  const more = [...kill(15000, ZED, GOKU), ...kill(17000, BERT, GOKU), ...kill(25000, GOKU, ANNA), ...kill(33000, ZED, GOKU), ...pack(37000, [SPACE, FINISH, bytes([1, 0])])];
  nextMarks = { kills: true, deaths: true }; // (off at first since 2026-12-10)
  const { P, S } = await following(more), R = P.window.__tkReplay, K = (code) => hit(P, 'keydown', { code }), l = () => R.marks().map((m) => [m.t, m.k]);
  nextMarks = undefined;
  assert.deepEqual(l(), [[15000, 'kills'], [15000, 'multi'], [17000, 'kills'], [25000, 'deaths'], [33000, 'kills'], [37000, 'round']]);
  assert.deepEqual(R.marks().map(R.groupText), ['2-kill streak', '2-kill streak', 'Killed bert', 'Killed by Anna', 'Killed Zed', 'Round over']);
  // (a jump back: the game's side connects once more, as in "a jump back ends the connection")
  P.control.onmessage = () => { const b = new P.window.WebSocket('wss://x'); b.onopen = () => b.send(new Uint8Array([3])); let n = 0; b.onmessage = () => { if (++n === 1) b.send(new Uint8Array([1])); }; };
  const go = async (code) => { K(code); await P.run(400, 8); return [Math.round((S().pos - 300) / 500) * 500, R.told()]; }; // (a jump back takes a moment of it)
  assert.ok(S().pos < 11000, `${S().pos}`);
  assert.deepEqual(await go('ArrowDown'), [12000, '2-kill streak']);
  assert.deepEqual(await go('ArrowDown'), [14000, 'Killed bert']);
  await P.run(2000, 8); // (still before bert's kill: Up = the one before it)
  assert.deepEqual(await go('ArrowUp'), [12000, '2-kill streak']);
  assert.deepEqual(await go('ArrowUp'), [12500, 'No highlight before this']);
  await P.run(6000, 8); // (past both: Up = the last one that's over, again)
  assert.deepEqual(await go('ArrowUp'), [14000, 'Killed bert']);
  R.setMark('kills', false); R.setMark('round', false);
  assert.deepEqual(l(), [[15000, 'multi'], [25000, 'deaths']]);
  assert.equal(P.said.at(-1).join(' '), 'marks {"deaths":true,"round":false}', 'only what differs from how it is at first');
  K('F6'); await P.run(16, 8);
  assert.deepEqual(l(), [], 'Anna\'s: her kill is switched off');
  R.setMark('kills', true);
  assert.deepEqual(l(), [[25000, 'kills']], 'Anna\'s');
  assert.equal(S().errors, 0);
  nextMarks = { kills: true, deaths: false, round: true };
  const next = await following(more);
  nextMarks = undefined;
  assert.deepEqual(next.P.window.__tkReplay.marks().map((m) => m.k), ['kills', 'multi', 'kills', 'kills', 'round'], 'the next replay starts with what was set');
});

test('replay page: Railgun Master\'s full teams on the timeline, his team\'s count first', async () => {
  const team = (n) => [0, 0, 0, n], players = [[GOKU, 'TEAM_B'], [ANNA, 'TEAM_B'], [ZED, 'TEAM_A'], [BERT, 'TEAM_A']].map(([id, t]) => ({ id: id.replace(/^0+/, ''), team: t }));
  const more = [inn(500, bytes([7], Buffer.from('Sandbox'), [0], [0, 0, 0, 2], [3], Buffer.from('CTF'), GOKU, ANNA, ZED)),
    ...pack(15000, [SPACE, PEOPLE.join, bytes(BERT, [2], ZED, BERT, team(0))]), ...pack(25000, [SPACE, PEOPLE.leave, bytes(ANNA)])];
  const { P, S } = await following(more, { entry: { acc: GOKU, map: 'Sandbox', mode: 'CTF', formatName: 'Railgun Master', players } }), R = P.window.__tkReplay;
  const l = R.marks().filter((m) => m.k === 'full' || m.k === 'thin');
  assert.deepEqual(l.map((m) => [m.t, m.k, R.groupText(m)]), [[15000, 'full', 'Teams full  2 v 2'], [25000, 'thin', 'Teams no longer full  1 v 2']]);
  R.setMark('thin', false);
  assert.deepEqual(R.marks().filter((m) => m.k === 'thin'), []);
  assert.equal(S().errors, 0);
});

test('replay page: snap to highlight is a switch, kept with the kinds\'; the timeline zooms in down to 20 s around a time, never out of the battle, all of it = not zoomed; it pages on when the time leaves at its right end, shows where a jump went, stays where he scrolled it', async () => {
  const { P, S } = await following([inn(120000, [9])]), R = P.window.__tkReplay;
  assert.equal(R.snap(), true);
  R.setSnap(false);
  assert.equal(P.said.at(-1).join(' '), 'marks {"snap":false}');
  R.setMark('gold', false);
  assert.match(P.said.at(-1).join(' '), /"gold":false.*"snap":false\}$/, 'one goes with the other');
  const [from, end] = R.viewOf(), len = end - from, w = () => { const [a, b] = R.viewOf(); return b - a; };
  assert.ok(len > 40000, `${len}`);
  // (the mouse wheel: round the playhead, which stays where it is on the line)
  const head = S().pos, share = () => { const [a, b] = R.viewOf(); return (head - a) / (b - a); }, s0 = share();
  R.zoomWheelBy({ deltaY: -120, deltaX: 0, deltaMode: 0, altKey: true, ctrlKey: false }); R.zoomWheelBy({ deltaY: -120, deltaX: 0, deltaMode: 0, altKey: true, ctrlKey: false });
  assert.ok(Math.abs(w() - len * 0.64) < 1 && Math.abs(share() - s0) < 1e-9, `${w()} ${share()} ${s0}`);
  R.zoomBy(100, from);
  R.zoomBy(0.5, from + len / 2);
  assert.deepEqual(R.viewOf().map(Math.round), [Math.round(from + len / 4), Math.round(from + (len * 3) / 4)], 'the middle stays where it is');
  R.zoomTo(from - 9000, from + 41000);
  assert.deepEqual(R.viewOf(), [from, from + 50000], 'not before the start');
  for (let i = 0; i < 30; i++) R.zoomBy(0.8, from + 10000);
  assert.deepEqual(R.viewOf().map(Math.round), [from + 6000, from + 26000], 'no less than 20 s, the mouse\'s time where it was');
  R.zoomTo(end - 5000, end + 15000);
  assert.deepEqual(R.viewOf(), [end - 20000, end], 'not past the end');
  R.zoomBy(100, end);
  assert.deepEqual(R.viewOf(), [from, end], 'all of it');
  // (following the time)
  R.zoomTo(from, from + 20000); R.followView(from + 25000);
  assert.deepEqual(R.viewOf(), [from, from + 20000], 'scrolled there by him: stays');
  R.followView(from + 10000); R.followView(from + 20500);
  assert.deepEqual(R.viewOf(), [from + 19500, from + 39500], 'the time left at the right end: a page on, the time near its left');
  R.followView(from + 21000); R.zoomTo(from + 60000, from + 80000); R.followView(from + 21100);
  assert.deepEqual(R.viewOf(), [from + 60000, from + 80000], 'scrolled away by him while it played: stays');
  R.jump(from + 30000); R.followView(from + 30000);
  assert.deepEqual(R.viewOf(), [from + 20000, from + 40000], 'a jump: where it went, in the middle');
  await P.run(400, 8);
  // (the marker: where the timeline was clicked; it stays, the wheel zooms round it, Backspace = back to it)
  const K = (code) => hit(P, 'keydown', { code }), wheel = () => R.zoomWheelBy({ deltaY: -120, deltaX: 0, deltaMode: 0, altKey: true, ctrlKey: false });
  R.zoomBy(100, from);
  K('Backspace');
  assert.deepEqual([R.told(), R.cue()], ['No marker yet: click on the timeline', null]);
  R.setCue(from + 70000);
  const c = (t) => { const [a, b] = R.viewOf(); return (t - a) / (b - a); };
  wheel(); wheel();
  assert.ok(Math.abs(c(from + 70000) - 0.5) < 1e-9 && Math.abs(w() - len * 0.64) < 1, `the marker in the middle: ${c(from + 70000)}`);
  R.zoomTo(from, from + 20000); wheel();
  assert.ok(Math.abs(c(from + 70000) - 0.5) < 1e-9, 'also from somewhere else');
  R.setCue(from + 5000); wheel();
  assert.deepEqual(R.viewOf(), [from, from + 20000], 'near the start: as near the middle as it goes');
  await P.run(2000, 8);
  assert.equal(R.cue(), from + 5000, 'it stays while the time goes on');
  P.control.onmessage = () => { const b = new P.window.WebSocket('wss://x'); b.onopen = () => b.send(new Uint8Array([3])); let n = 0; b.onmessage = () => { if (++n === 1) b.send(new Uint8Array([1])); }; };
  K('Backspace'); await P.run(600, 8);
  assert.ok(Math.abs(S().pos - (from + 5000)) < 700 && R.told() === 'Back to the marker', `${S().pos}`);
  assert.equal(S().errors, 0);
});

test('replay page: another player\'s Railgun: when it fires, its barrel points where the shot went, turned there before and back after; too far beside it, too near, a turret that isn\'t recorded: as it was', async () => {
  // sent: along x at 1200 a second, heading 0. Drawn 20 times a second: the hull upright, the turret at 0.1. Shots: 3200 at 0.3 from where it is then (2000 units off), 4500 at 1.1, 5500 at 0.3 but 100 units off
  const xAt = (t) => ((t - 30 - 2000) / 1000) * 1200, to = (t, a, far) => bytes(TARGET, f32(xAt(t) - Math.sin(a) * far), f32(Math.cos(a) * far), f32(300));
  const l = [];
  for (let i = 0; i < 20; i++) { const t = 2000 + i * 300; l.push(inn(t, bytes(TARGET, PLACE, placed(((t - 2000) / 1000) * 1200, 1200)))); }
  for (let t = 2500; t <= 7000; t += 50) l.push({ kind: 9, ms: t, id: TARGET, pos: [((t - 2000) / 1000) * 1200, 0, 200], quat: [1, 0, 0, 0], turret: [0.1, 0.05] });
  l.push(...pack(3200, ['ffffffff80000009', RAIL[1], to(3200, 0.3, 2000)]), ...pack(4500, ['ffffffff80000009', RAIL[1], to(4500, 1.1, 2000)]), ...pack(5500, ['ffffffff80000009', RAIL[1], to(5500, 0.3, 100)]), inn(9000, [1]));
  const watch = async (list, meta) => {
    const T = tape([...START, cam(1200), ...list].sort((a, b) => a.ms - b.ms), meta), P = page(T), seen = [], id = { lo: 0x5678, hi: 0 };
    P.window.__tkTank = { quat: ['w', 'x', 'y', 'z'], pos: 'pos', rot: 'rot', mount: 'mount', turn: 'turn', up: 'up' };
    await connect(P); say(P, 1);
    const f = () => {
      const hull = { pos: { x: 77, y: 5, z: 6 }, rot: { w: 1, x: 0, y: 0, z: 0 }, mount: { x: 0, y: 0, z: 0 } }, gun = { turn: -2, up: 0 };
      P.window.__tkHud.hull(id, hull.pos, hull.rot); P.window.__tkHud.gun(id, gun, hull);
      seen.push([P.window.__tkReplay().pos, gun.turn, gun.up]); P.window.requestAnimationFrame(f);
    };
    f();
    await P.run(7200, 8);
    assert.equal(P.window.__tkReplay().errors, 0);
    return { T, some: (a, b) => seen.filter((x) => x[0] > a && x[0] < b) };
  };
  const { T, some } = await watch(l);
  assert.deepEqual([T.aims.ids, [...T.aims.ms]], [['22136,0'], [3200, 4500, 5500]]);
  const soft = (u) => (u <= 0 ? 0 : u * u * (3 - 2 * u)), want = (t) => 0.1 + 0.2 * soft(t < 3200 ? 1 - (3200 - t) / 300 : 1 - (t - 3200) / 500), near = some(2700, 3900);
  assert.ok(near.length > 100 && near.every((x) => Math.abs(x[1] - want(x[0])) < 0.012 && Math.abs(x[2] - 0.05) < 1e-6), 'there over 0.3 s, back over 0.5 s; the barrel\'s height as drawn');
  assert.ok(some(3190, 3210).length > 0 && some(3190, 3210).every((x) => Math.abs(x[1] - 0.3) < 0.012), 'on the shot when it fires');
  const noisy = l.map(x => x.kind === 9 && x.ms === 3200 ? { ...x, turret: [0.2, 0.05] } : x);
  const firing = (await watch(noisy, { motion: 1 })).some(3195, 3205);
  assert.ok(firing.length && firing.every((x) => Math.abs(x[1] - 0.3) < 0.012), 'adaptive turret still aligned with the beam');
  // An uphill hit without a map endpoint. The impact is 200 units along
  // the other tank's local Y (world -X), with the shooter leaning sideways.
  const rolled = [Math.cos(0.15), 0, Math.sin(0.15), 0];
  const uphill = [];
  for (let ms = 2500; ms <= 6000; ms += 50) {
    uphill.push({ ...tank(ms, 0, [0.1, 0.05], rolled), kind: 9, id: TARGET });
    uphill.push({ kind: 9, ms, id: ANNA, pos: [0, 2000, 600], quat: [Math.SQRT1_2, 0, 0, Math.SQRT1_2], turret: [0, 0] });
  }
  const hit = (ms, payload) => pack(ms, ['ffffffff80000009', RAIL[1], bytes(TARGET, payload)]);
  const local = bytes([1], ANNA, [1], f32(0), f32(200), f32(0));
  uphill.push(...hit(3200, local), ...hit(4500, bytes(f32(-200), f32(2000), f32(-200))),
    ...hit(5500, local.subarray(0, local.length - 1)), inn(9000, [1]));
  const slopes = await watch(uphill, { motion: 1 });
  assert.deepEqual([...slopes.T.aims.ms], [3200, 4500], 'truncated hit ignored');
  for (const [ms, z] of [[3200, 400], [4500, -400]]) {
    const yaw = Math.atan2(200 * Math.cos(0.3) + z * Math.sin(0.3), 2000);
    const frames = slopes.some(ms - 10, ms + 10);
    assert.ok(frames.length && frames.every(([, turn, up]) => Math.abs(turn - yaw) < 0.002 && Math.abs(up - 0.05) < 1e-6),
      'aim in the hull plane without changing the recorded elevation');
  }
  assert.ok(some(2600, 2900).concat(some(3700, 4100)).every((x) => Math.abs(x[1] - 0.1) < 1e-6), 'before and after: as drawn');
  assert.ok(some(4100, 6900).length > 200 && some(4100, 6900).every((x) => Math.abs(x[1] - 0.1) < 1e-6), '1 rad beside the shot, or the point nearly in the tank: something else is wrong, left alone');
  // (an old file: the turret isn't recorded, so nothing says where it points at the shot)
  const old = (await watch(l.filter((x) => x.kind !== 9))).some(2700, 3900);
  assert.ok(old.length > 100 && old.every((x) => x[1] === old[0][1]), 'no recorded turret: nothing turned');
});
test('replay page: the settings\' two single switches: "Hide chat" takes the chat\'s lines away in every view, "Hide tooltips" the short texts at the top but not the one that asks for Esc again; both are kept for the next replay', async () => {
  const K = (P, code) => hit(P, 'keydown', { code });
  const { P, S } = await following(), H = P.window.__tkHud, R = P.window.__tkReplay;
  assert.deepEqual([H._away == null, R.seeCan('hide', 0), R.seeCan('hide', 1)], [true, true, true]);
  R.setSee('hide', 0, true);
  assert.deepEqual([[...H._away], P.said.at(-1).join(' ')], [['chatHistory'], 'see {"hp":[true,false],"gun":[false,false],"far":[true,false],"hide":[true,false],"radar":true,"info":[true,true]}'], 'his own view: only the chat is away');
  K(P, 'F2'); await P.run(16, 8);
  assert.ok(H._away.has('chatHistory') && H._away.has('radar') && H._away.size === 9, 'the spectator: with the rest');
  K(P, 'F1'); await P.run(16, 8);
  R.setSee('hide', 0, false);
  assert.equal(H._away, null, 'back');
  K(P, 'F4'); await P.run(16, 4);
  assert.equal(R.told(), 'Auto switch on');
  K(P, 'F4'); await P.run(16, 4);
  assert.equal(R.told(), 'Auto switch off');
  R.setSee('hide', 1, true);
  K(P, 'F4'); await P.run(16, 4);
  assert.deepEqual([R.told(), S().auto], ['Auto switch off', true], 'the key works, nothing is said');
  K(P, 'F4'); await P.run(16, 4);
  hit(P, 'keydown', { code: 'Escape', key: 'Escape' }); await P.run(16, 4);
  assert.equal(R.told(), 'Esc again to close the replay', 'what asks is still said');
  R.setSee('hide', 1, false);
  K(P, 'F4'); await P.run(16, 4);
  assert.equal(R.told(), 'Auto switch on');
  assert.equal(S().errors, 0);
  // the next replay starts with what was set
  nextSee = { hide: [true, true] };
  const next = await following(), H2 = next.P.window.__tkHud;
  nextSee = undefined;
  await next.P.run(16, 8);
  assert.deepEqual([[...H2._away], next.P.window.__tkReplay.see().hide], [['chatHistory'], [true, true]]);
  K(next.P, 'F4'); await next.P.run(16, 4);
  assert.deepEqual([next.P.window.__tkReplay.told(), next.S().errors], ['', 0]);
});
test('replay page: the bars\' settings, a switch for the viewer\'s team and one for his enemies: HP bars only where the health is known, reload bars out of the shots, plates at any distance', async () => {
  const id = (n) => ({ lo: n, hi: 7 }), K = (P, code) => hit(P, 'keydown', { code }), ME = { entry: { acc: GOKU } }, near = (x, y) => typeof x === 'number' && Math.abs(x - y) < 0.05;
  const cans = (R) => ['hp', 'gun', 'far'].map((k) => [R.seeCan(k, 0), R.seeCan(k, 1)].map(Number).join('')).join(' ');
  // a battle without a Railgun: an enemy's health isn't known, whatever is set (Goku 1 and Anna 2 against Zed 3 and bert 4)
  {
    const { P, S, who } = await following([], ME), H = P.window.__tkHud, R = P.window.__tkReplay;
    assert.deepEqual(R.see(), { hp: [true, false], gun: [false, false], far: [true, false], hide: [false, false], radar: true, info: [true, true] }, 'as the game is');
    assert.deepEqual([H.bar(id(2), true), H.bar(id(3), false), H.gunBar(id(2), true)], [true, false, null], 'his view: his team\'s HP, no enemy\'s');
    R.setSee('hp', 1, true); R.setSee('gun', 0, true); R.setSee('gun', 1, true);
    assert.deepEqual([H.bar(id(3), false), H.gunBar(id(2), true), H.gunBar(id(3), false), cans(R)], [false, null, null, '10 00 11'], 'nothing that isn\'t known, and the menu says which switch does something');
    K(P, 'F6'); await P.run(16, 8); K(P, 'F6'); await P.run(16, 8);
    assert.deepEqual([who(), H.bar(id(2), true), H.bar(id(1), false), H.bar(id(4), false), H.bar(id(3), false), cans(R)], ['Zed', true, true, false, false, '01 00 11'], 'an enemy\'s view: over his enemies with the switch, his own team\'s health isn\'t known');
    R.setSee('hp', 1, false);
    assert.deepEqual([H.bar(id(2), true), H.bar(id(1), false)], [false, false], 'without it: as he had it');
    assert.ok(H._away.has('ownBars') && H.plate(true, true, 9000) === false && H.plate(false, true, 9000) === false && H.plate(false, true, 100), 'the recorder\'s own bars are gone there, far plates of that one\'s enemies too');
    R.setSee('far', 1, true);
    assert.ok(H.plate(true, true, 9000) && H.plate(false, true, 9000), 'at any distance with the switch');
    K(P, 'F2'); await P.run(16, 8);
    assert.deepEqual([H.bar(id(2), true), H.bar(id(3), false), H.plate(false, false, 9000), H.plate(false, true, 9000)], [true, false, true, true], 'the spectator: the recorder\'s sides');
    assert.deepEqual([H.plate(true, true, 9000), H.bar(id(1), false), cans(R)], [true, true, '10 00 11'], 'the recorder\'s tank is one like the others there: the plate and HP bar his teammates have');
    R.setSee('far', 1, false); R.setSee('far', 0, false);
    assert.deepEqual([H.plate(false, false, 9000), H.plate(false, true, 9000), H.plate(false, true, 100)], [null, false, true], 'as the game does where nothing is set');
    assert.deepEqual([H.plate(true, true, 9000), H.plate(true, true, 100)], [false, true], 'his too');
    K(P, 'F1'); await P.run(16, 8); K(P, 'F1'); await P.run(16, 8);
    assert.deepEqual([S().who, H.plate(true, true, 100)], [null, false], 'his own view again: no plate over his tank, his own bars');
    assert.equal(S().errors, 0);
  }
  // a Railgun Master battle: it is. Zed begins to charge at 9.8 s and never shoots; the recorder's own bar is half full
  const more = [...railBattle().slice(START.length, -1), ...pack(9500, [GUNS[ZED], CHARGING, bytes(ZED)])].map((x) => ({ ...x, ms: x.ms + 300 }));
  const { P, S, who } = await following([...more, { kind: 6, ms: 1000, fill: 0.5 }, { kind: 6, ms: 38000, fill: 0.5 }], ME), H = P.window.__tkHud, R = P.window.__tkReplay;
  assert.deepEqual([H.bar(id(2), true), H.bar(id(3), false), H.plate(false, false, 9000), H.gunBar(id(4), false), cans(R)], [true, false, false, null, '11 11 11'], 'his view: as he had it');
  R.setSee('hp', 1, true);
  assert.deepEqual([H.bar(id(3), false), H.plate(false, false, 9000), P.said.at(-1).join(' ')], [true, false, 'see {"hp":[true,true],"gun":[false,false],"far":[true,false],"hide":[false,false],"radar":true,"info":[true,true]}'], 'enemies\' bars, on their plates; kept for the next replay');
  R.setSee('hp', 1, false); R.setSee('gun', 1, true);
  // bert shot at 6.3 s: 2.6 s to reload. Zed: full again long after his shot, running empty in 1.1 s from 9.8 s on, full again when no shot came
  while (S().pos < 6900) await P.run(8, 8);
  assert.ok(near(H.gunBar(id(4), false), (S().pos - 6300) / 2600), `${H.gunBar(id(4), false)} at ${S().pos}`);
  assert.deepEqual([H.gunBar(id(3), false), H.gunBar(id(2), true)], [1, null], 'only the side that\'s on');
  while (S().pos < 10300) await P.run(8, 8);
  assert.ok(near(H.gunBar(id(3), false), 1 - (S().pos - 9800) / 1100), `${H.gunBar(id(3), false)} at ${S().pos}`);
  while (S().pos < 11600) await P.run(8, 8);
  assert.equal(H.gunBar(id(3), false), 1);
  R.setSee('gun', 1, false);
  K(P, 'F6'); await P.run(16, 8); K(P, 'F6'); await P.run(16, 8);
  assert.deepEqual([who(), H.bar(id(4), false), H.bar(id(2), true), H.bar(id(1), false), H._away.has('ownBars')], ['Zed', true, false, false, true], 'an enemy\'s view: his teammates\' bars as he had them, none over his enemies, the recorder\'s own bars gone');
  assert.deepEqual([H.bar(id(3), false), H.gunBar(id(3), false), H.gunBar(id(4), false), H.gunBar(id(1), false)], [true, 1, null, null], 'his own tank has both bars, as he had them himself');
  R.setSee('hp', 1, true); R.setSee('gun', 1, true);
  assert.deepEqual([H.bar(id(2), true), H.bar(id(1), false), H.gunBar(id(2), true), H.gunBar(id(1), false), H.gunBar(id(4), false)], [true, true, 1, 0.5, null], 'with the switches: over his enemies too, the recorder\'s tank with the reload bar he had');
  K(P, 'F7'); await P.run(16, 8);
  assert.deepEqual([who(), H._away.has('ownBars'), H.gunBar(id(1), false), H.gunBar(id(4), false), H.bar(id(4), false)], ['Anna', true, null, 1, true], 'a teammate\'s view: the sides are hers');
  R.setSee('gun', 0, true);
  assert.equal(H.gunBar(id(1), false), 0.5);
  K(P, 'F2'); await P.run(16, 8);
  assert.deepEqual([H.bar(id(3), false), H.bar(id(2), true), H.gunBar(id(2), true), H.gunBar(id(3), false)], [true, true, 1, 1], 'the spectator: everybody\'s with the switches');
  assert.deepEqual([H.plate(true, true, 100), H.bar(id(1), false), H.gunBar(id(1), false), cans(R)], [true, true, 0.5, '11 11 11'], 'the recorder\'s too, with the reload bar he had');
  assert.equal(S().errors, 0);
});

test('replay page: the auto switch knows what comes: not to somebody who dies in the next seconds, and it stays with one who goes on killing', async () => {
  // from 10 s: Anna dies after 3 s, bert after 6 s (and again every 5 s), each time by Zed
  const { P, S, who } = await following([...kill(13000, ANNA, GOKU), ...[16000, 21000, 26000, 31000].flatMap((ms) => kill(ms, BERT, ZED))]), name = () => who() || 'Goku';
  P.tank('Goku', 0, 0); P.tank('bert', 300, 0);
  while (S().pos < 10000) await P.run(8, 8);
  hit(P, 'keydown', { code: 'F4' }); await P.run(16, 8);
  assert.equal(name(), 'Zed', 'the other two die in a moment');
  const seen = [];
  while (S().pos < 36000) { await P.run(8, 8); if (!seen.length || seen.at(-1)[0] !== name()) seen.push([name(), S().pos]); }
  assert.ok(seen.length >= 2 && seen[1][1] >= 33400 && seen[1][1] < 33700, `his time was up after 8 - 14 s, he stayed for his kills (the last one at 31 s, a moment more): ${JSON.stringify(seen)}`);
  assert.equal(S().errors, 0);
});

// F4 from 10 s. Keeping every tank drawn, even the wrecks, also checks the tape's life boundaries without scoreboard updates.
async function directed(events) {
  const { P, S, who } = await following(events);
  P.tank('Goku', 0, 0); P.tank('bert', 300, 0);
  while (S().pos < 10000) await P.run(8, 8);
  hit(P, 'keydown', { code: 'F4' });
  return { P, S, who };
}

test('F4 in a quiet battle prefers a view facing opponents and stays with the only moving tank', async () => {
  const { P, S, who } = await following();
  P.tank('Anna', 0, 0); P.tank('Zed', 0, 300); P.tank('bert', 0, 600);
  await P.run(32, 8);
  hit(P, 'keydown', { code: 'F4' });
  assert.equal(who(), 'Anna');
  for (let i = 0; i < 16; i++) {
    P.tank('Anna', i * 120, 0);
    await P.run(1000, 8);
    assert.equal(who(), 'Anna');
  }
  assert.equal(S().errors, 0);
});

test('F4 follows a flag run through the capture and gives it time to land', async () => {
  const flag = [0, 0, 0, 1];
  const { P, who, S } = await directed([
    ...pack(14000, [SPACE, FLAG.taken, bytes(flag, ZED)]),
    ...kill(15500, GOKU, ZED),
    ...kill(21000, BERT, ANNA),
    ...pack(25500, [SPACE, FLAG.home, bytes(flag, flag, ZED)]),
  ]);
  while (S().pos < 27900) { assert.equal(who(), 'Zed'); await P.run(100, 8); }
  await P.run(1000, 8);
  assert.notEqual(who(), 'Zed');
  assert.equal(S().errors, 0);
});

test('F4 prefers a double kill over a single kill, even when the first shot is far from the crowd', async () => {
  const { P, who, S } = await directed([...kill(14000, BERT, ANNA), ...kill(15000, GOKU, ZED), ...kill(18800, ANNA, ZED)]);
  assert.equal(who(), 'Zed');
  await P.run(11000, 8);
  assert.equal(who(), 'Zed');
  assert.equal(S().errors, 0);
});

test('F4 recognizes a flag interception, holds for the play and picks up a later gold box early', async () => {
  const flag = [0, 0, 0, 1];
  const { P, who, S } = await directed([
    ...pack(3000, born(ANNA, 1, 1200)),
    ...pack(8000, [SPACE, FLAG.taken, bytes(flag, GOKU)]),
    ...pack(12900, [SPACE, FLAG.dropped, bytes(flag, Buffer.alloc(12))]),
    ...kill(13200, GOKU, ZED), ...kill(15000, BERT, ANNA),
    ...pack(22500, [SPACE, GOLD, bytes(ANNA)]),
  ]);
  assert.equal(who(), 'Zed');
  await P.run(5500, 8);
  assert.equal(who(), 'Zed');
  await P.run(1700, 8);
  assert.equal(who(), 'Anna');
  assert.equal(S().errors, 0);
});

test('F4 ignores a capture after respawn, then reconsiders it after a seek', async () => {
  const flag = [0, 0, 0, 1];
  const { P, who, S } = await directed([
    ...kill(12000, ZED, ANNA), ...pack(15000, born(ZED, 0, 1200)),
    ...pack(18000, [SPACE, FLAG.home, bytes(flag, flag, ZED)]),
    ...pack(29500, [SPACE, FLAG.home, bytes(flag, flag, ZED)]),
  ]);
  assert.equal(who(), 'Anna');
  P.players.find(p => p.name === 'Zed').deaths = 1; // The death during the jump appears on the next scoreboard refresh.
  P.window.__tkReplay.jump(24000);
  await P.run(4000, 8);
  assert.ok(S().pos >= 27000 && S().auto);
  assert.equal(who(), 'Zed');
  assert.equal(S().errors, 0);
});

test('replay scoreboards colour current friends, keep names separate from following and address players by index', async () => {
  const P = page(tape(LONG()), null, (w, d, p) => {
    followed(w, d, p);
    p.T = { id: 'match', roster: ['Anna', 'bert'] };
    p.answer = (_ch, _id, action) => action === 'marks' ? [{ friend: false }, { friend: true, clan: true }] : true;
    w.innerWidth = 900; w.innerHeight = 600;
  });
  await connect(P); say(P, 1);
  for (const f of P.watchers) f();
  P.draws();
  await P.run(3000, 8);
  const d = P.document, find = d.querySelector, tab = {}, marked = 'data-tk-rp-friend';
  const name = textContent => {
    const attrs = new Set();
    return { textContent, matches: s => s.includes('nicknameCell'), hasAttribute: a => attrs.has(a),
      toggleAttribute: (a, on) => on ? attrs.add(a) : attrs.delete(a),
      getBoundingClientRect: () => ({ left: 880, top: 550, bottom: 575 }) };
  };
  const n = name('[ABC] bert'), result = name('[ABC]bert'), row = { tagName: 'TR', querySelector: () => n, hasAttribute: () => false };
  d.querySelector = s => s.startsWith('.BattleTabStatisticComponentStyle-container') ? tab : find(s);
  d.querySelectorAll = s => s.includes('BattleKillBoardComponentStyle-tableContainer') ? [result] : s === '.BattleTabStatisticComponentStyle-container tr' ? [row] : [];
  let menu;
  d.documentElement.append = el => { if (el.children.length) menu = el; };
  const create = d.createElement;
  d.createElement = tag => {
    const el = create(tag);
    el.append = child => el.children.push(child);
    el.getBoundingClientRect = () => ({ width: 130, height: 100 });
    return el;
  };
  await P.run(300, 8);
  assert.ok(n.hasAttribute(marked) && result.hasAttribute(marked));
  const click = (...path) => hit(P, 'click', { button: 0, isTrusted: true, composedPath: () => path });
  click(n, row, tab);
  assert.deepEqual(menu.children.map(b => b.textContent), ['Copy name', 'Profile', 'View clan']);
  assert.deepEqual([menu.style.left, menu.style.top], ['764px', '446px']);
  hit(P, 'keyup', { code: 'Tab' });
  n.textContent = 'Anna';
  await P.run(200, 8);
  assert.ok(!n.hasAttribute(marked), 'a re-used row loses its highlight');
  click(menu.children[0], menu);
  assert.deepEqual(P.asked.at(-1), ['tk:rp-player', 'match', 'copy', 1], 'still targets the player clicked before the sort');
  click(n, row, tab);
  assert.deepEqual(menu.children.map(b => b.textContent), ['Copy name', 'Profile']);
  click(menu.children[1], menu);
  assert.deepEqual(P.asked.at(-1), ['tk:rp-player', 'match', 'profile', 0]);
  click(result);
  click(menu.children[2], menu);
  assert.deepEqual(P.asked.at(-1), ['tk:rp-player', 'match', 'clan', 1]);
  const s = P.window.__tkReplay();
  assert.ok(!s.paused && !s.who && !s.errors);
});
test('replay page: a click on a Tab row beside the name follows him; none in Tab pauses', async () => {
  const { P, S, who } = await following(), find = P.document.querySelector, tab = {};
  P.document.querySelector = (s) => (s.startsWith('.BattleTabStatisticComponentStyle-container') ? tab : find(s));
  const click = async (text, onName = false) => {
    const name = { textContent: text }, row = { tagName: 'TR', querySelector: (s) => (s === '.BattleTabStatisticComponentStyle-nicknameCell span' ? name : null) }, way = { button: 0, clientX: 9, clientY: 9, composedPath: () => [...(onName ? [name] : []), { tagName: 'TD' }, row, tab] };
    for (const k of ['pointerdown', 'pointerup', 'click']) hit(P, k, way);
    await P.run(50, 8);
  };
  await click('[CL] bert', true);
  assert.equal(S().who, null, 'the name itself');
  await click('[CL] bert'); assert.equal(who(), 'bert');
  await click('Anna'); assert.equal(who(), 'Anna');
  await click('nobody'); assert.equal(who(), 'Anna');
  await click('Goku'); assert.equal(S().who, null, 'the recorder: what he saw');
  assert.ok(!S().paused && S().errors === 0);
});
test('replay page: the recorder\'s rank and XP in the game\'s box at the top left, in his own view, with its switch; an older file: never', async () => {
  function Bounds(a, b) { this.ib_1 = a; this.jb_1 = b; }
  function User() { this.bq_1 = false; this.kq_1 = 1; this.lq_1 = new Bounds(0, 0); this.mq_1 = 0; this.uq_1 = ''; this.vq_1 = null; this.yq_1 = false; this.bw_1 = 1; }
  // eslint-disable-next-line
  User.prototype.toString = function(){return"User(isUserPropertiesLoaded="+this.bq_1+", rank="+this.kq_1+", rankBounds="+this.lq_1.toString()+", score="+this.mq_1+", uid="+this.uq_1+", clanTag="+Am(this.vq_1)+", hasPremium="+this.yq_1+", normalizedRank="+this.bw_1+")"}; // eslint-disable-line
  const XP = [{ kind: 10, ms: 500, user: [1600123, 31, 1500000, 1700000, 1, 31] }, { kind: 10, ms: 20000, user: [1600250, 31, 1500000, 1700000, 1, 31] }];
  const { P, S } = await following(XP), H = P.window.__tkHud, R = P.window.__tkReplay, K = (code) => hit(P, 'keydown', { code }), at = new Set();
  P.document.documentElement = { hasAttribute: (a) => at.has(a), toggleAttribute: (a, on) => { if (on) at.add(a); else at.delete(a); }, append() {} };
  const u = new User(), was = u.lq_1;
  H._store.bas_1 = { aa_1: 1, eq_1: u };
  await P.run(100, 8);
  const box = () => [u.mq_1, u.kq_1, u.lq_1.ib_1, u.lq_1.jb_1, u.yq_1, u.bw_1, u.uq_1, u.vq_1, at.has('data-tk-rp-info')];
  assert.deepEqual(box(), [1600123, 31, 1500000, 1700000, true, 31, 'Goku', null, true], 'his numbers, name and clan from the battle; shown');
  assert.ok(u.lq_1 instanceof Bounds && u.lq_1 !== was && was.jb_1 === 0, 'bounds of the game\'s kind, its own');
  assert.ok(S().pos < 20000);
  while (S().pos < 20100) await P.run(100, 8);
  assert.equal(u.mq_1, 1600250, 'XP as it went');
  K('F6'); await P.run(100, 8);
  assert.equal(at.has('data-tk-rp-info'), false, 'another player\'s view: not his');
  K('F1'); await P.run(100, 8);
  assert.equal(at.has('data-tk-rp-info'), true);
  assert.deepEqual([R.seeCan('info', 0), R.seeCan('info', 1)], [true, false]);
  R.setSee('info', 0, false); await P.run(100, 8);
  assert.deepEqual([at.has('data-tk-rp-info'), S().errors], [false, 0], 'switched off');
  // an older file: no numbers, never shown, the switch pale
  const old = await following(), u2 = new User(), at2 = new Set();
  old.P.document.documentElement = { hasAttribute: (a) => at2.has(a), toggleAttribute: (a, on) => { if (on) at2.add(a); else at2.delete(a); }, append() {} };
  old.P.window.__tkHud._store.bas_1 = { eq_1: u2 };
  await old.P.run(200, 8);
  assert.deepEqual([u2.mq_1, u2.uq_1, at2.size, old.P.window.__tkReplay.seeCan('info', 0), old.S().errors], [0, '', 0, false, 0]);
  assert.ok(read('src/replay-page.js').includes('html:not([data-tk-rp-info]) .UserInfoContainerStyle-userTitleContainer { display: none !important; }'));
});
test('replay page: the recorder\'s FPS and ping in the game\'s box, in his own view, with its switch; what the game writes there is his again at once; an older file: never', async () => {
  const FP = [{ kind: 11, ms: 500, fps: [144, 31, 0x76ff33, 0x76ff33] }, { kind: 11, ms: 20000, fps: [38, -1, 0xffcc00, -1] }];
  const box = (doc, at) => {
    const field = () => ({ textContent: '0', style: { color: '' } }), l = [field(), field()], b = { querySelectorAll: (s) => (s === '.BattleHudFpsComponentStyle-value' ? l : []) }, find = doc.querySelector;
    doc.querySelector = (s) => (s === '.BattleHudFpsComponentStyle-container' ? b : find(s));
    doc.documentElement = { hasAttribute: (a) => at.has(a), toggleAttribute: (a, on) => { if (on) at.add(a); else at.delete(a); }, append() {} };
    return l;
  };
  const { P, S } = await following(FP), R = P.window.__tkReplay, K = (code) => hit(P, 'keydown', { code }), at = new Set(), l = box(P.document, at);
  await P.run(100, 8);
  const seen = () => [l[0].textContent, l[1].textContent, l[0].style.color, l[1].style.color, at.has('data-tk-rp-fps')];
  assert.deepEqual(seen(), ['144', '31', 'rgb(118, 255, 51)', 'rgb(118, 255, 51)', true], 'his numbers in his colours; shown');
  l[0].textContent = '240'; l[0].style.color = 'red'; await P.run(16, 8);
  assert.deepEqual(seen().slice(0, 3), ['144', '31', 'rgb(118, 255, 51)'], 'the replay window\'s own: written over');
  while (S().pos < 20100) await P.run(100, 8);
  assert.deepEqual(seen(), ['38', '31', 'rgb(255, 204, 0)', 'rgb(118, 255, 51)', true], 'as it went; no ping: the last one stays');
  K('F6'); await P.run(100, 8);
  assert.equal(at.has('data-tk-rp-fps'), false, 'another player\'s view: not his');
  K('F2'); await P.run(100, 8);
  assert.equal(at.has('data-tk-rp-fps'), false, 'the spectator: neither');
  K('F1'); await P.run(100, 8); K('F1'); await P.run(100, 8);
  assert.deepEqual([S().eyes, S().who, at.has('data-tk-rp-fps')], [1, null, true]);
  assert.deepEqual([R.seeCan('info', 0), R.seeCan('info', 1)], [false, true], 'a file with FPS but no rank: only that switch');
  R.setSee('info', 1, false); await P.run(100, 8);
  assert.deepEqual([at.has('data-tk-rp-fps'), S().errors], [false, 0], 'switched off');
  // an older file: never shown, the switch pale
  const old = await following(), at2 = new Set(), l2 = box(old.P.document, at2);
  await old.P.run(200, 8);
  assert.deepEqual([l2[0].textContent, at2.size, old.P.window.__tkReplay.seeCan('info', 1), old.S().errors], ['0', 0, false, 0]);
  assert.ok(read('src/replay-page.js').includes("html:not([data-tk-rp-fps]) .BattleHudFpsComponentStyle-container"));
});
test('replay page: in another player\'s view his Tab row is marked as the game marks the own one (his table\'s colour), the recorder\'s not; back in his view: his own again', async () => {
  const { P, S, who } = await following(), find = P.document.querySelector, findAll = P.document.querySelectorAll, tab = {}, K = (code) => hit(P, 'keydown', { code });
  const row = (text) => { const name = { textContent: text }, at = new Set(); return { text, tagName: 'TR', querySelector: (s) => (s === '.BattleTabStatisticComponentStyle-nicknameCell span' ? name : null), hasAttribute: (a) => at.has(a), toggleAttribute: (a, on) => { if (on) at.add(a); else at.delete(a); } }; };
  const rows = ['Goku', 'Anna', '[CL] bert', 'Zed', 'xAnna'].map(row), marked = () => rows.filter((r) => r.hasAttribute('data-tk-rp-who')).map((r) => r.text);
  P.document.querySelector = (s) => (s.startsWith('.BattleTabStatisticComponentStyle-container') ? tab : s === '[data-tk-rp-who]' ? (marked().length ? {} : null) : find(s));
  P.document.querySelectorAll = (s) => (s === '.BattleTabStatisticComponentStyle-container tr' ? rows : findAll ? findAll(s) : []);
  await P.run(300, 8);
  assert.deepEqual(marked(), [], 'his own view: the game marks his row');
  K('F6'); await P.run(300, 8);
  assert.deepEqual([who(), marked()], ['Anna', ['Anna']], 'Anna\'s, nobody else whose name ends the same');
  K('F6'); await P.run(300, 8);
  assert.deepEqual([who(), marked()], ['Zed', ['Zed']], 'an enemy\'s: his row (his table gives the colour)');
  K('F2'); await P.run(300, 8);
  assert.deepEqual(marked(), [], 'the spectator: nobody\'s');
  K('F1'); await P.run(300, 8); K('F1'); await P.run(300, 8);
  assert.deepEqual([S().who, marked(), S().errors], [null, [], 0]);
  assert.ok(read('src/replay-page.js').includes('html[data-tk-rp-spec] [data-tk-rp-who] { background-color: var(--selected-row-background-color) !important; }'), 'the colour the game gives his own row in that table');
});

test('replay page: the players\' search field: its letters are no keys of the replay or the HUD, Enter = the first one found', async () => {
  const { P, S, who } = await following();
  const heard = (type, code) => { let gone = 0, off = false; for (const f of P.hears[type]) { f({ type, code, cancelable: true, preventDefault() { off = true; }, stopImmediatePropagation() { gone++; } }); if (gone) break; } return [gone > 0, off]; };
  const { root, search } = P.window.__tkReplay.bar();
  hit(P, 'click', { composedPath: () => [{ dataset: { do: 'players' } }], button: 0 });
  search.value = ''; root.activeElement = search;
  await P.run(16, 8);
  search.value = 'cl'; await P.run(16, 8);
  assert.deepEqual(heard('keydown', 'Space'), [true, false], 'typed, nobody hears it');
  assert.ok(!S().paused);
  heard('keydown', 'Enter');
  assert.equal(who(), 'bert', 'the clan counts as well');
  assert.deepEqual(heard('keydown', 'Space'), [true, true], 'closed: a key again');
  assert.ok(S().paused && S().errors === 0);
});

test('replay page: another view on a kept picture: the game goes there itself, without the bar; what was kept is gone', async () => {
  const P = page(tape(LONG()), null, filmed), S = () => P.window.__tkReplay(), soon = async () => { for (let i = 0; i < 8; i++) { await new Promise((r) => setImmediate(r)); await P.run(8, 8); } };
  await connect(P); say(P, 1); P.draws();
  await P.run(2500, 8); await soon(); await P.run(9000, 8);
  camNow(P);
  hit(P, 'keydown', { code: 'F2' });
  assert.equal(S().film, null, 'seen through the other camera');
  await P.run(6000, 8); await soon();
  await press(P, 'Space', 8); await press(P, 'ArrowLeft', 8); await soon();
  assert.ok(S().film.view && !S().jumping);
  P.control.onmessage = () => {};
  hit(P, 'keydown', { code: 'F1' });
  assert.ok(S().jumping && S().eyes === 1);
});

test('replay page: the speed slider: 1x in the middle, 0.1x and 2x at its ends, there and back; the sounds are as much slower or faster', async () => {
  const { speedOf, placeOf } = page(tape(START)).window.__tkReplay;
  assert.deepEqual([0, 0.25, 0.48, 0.5, 0.52, 0.75, 1].map(speedOf), [0.1, 0.55, 1, 1, 1, 1.5, 2]);
  for (const x of [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2]) assert.equal(speedOf(placeOf(x)), x);
  // (a sound as the game makes one: its speed set before it starts)
  class Sound { constructor(rate) { this.playbackRate = { value: rate }; this.loop = false; } start() {} stop() { this.end(); } addEventListener(k, f) { if (k === 'ended') this.end = f; } }
  // (and a file played as it comes in)
  class Stream { constructor() { this.playbackRate = 1; this.defaultPlaybackRate = 1; this.preservesPitch = true; this.on = {}; } play() { return 'plays'; } pause() { this.on.pause(); } addEventListener(k, f) { this.on[k] = f; } }
  const P = page(tape(LONG()), null, (w) => { w.AudioBufferSourceNode = Sound; w.HTMLMediaElement = Stream; });
  await connect(P); say(P, 1);
  await P.run(3000);
  const one = new Sound(1.2); one.start();
  assert.equal(one.playbackRate.value, 1.2);
  P.window.__tkReplay.setSpeed(0.5);
  const a = P.window.__tkReplay().pos;
  await P.run(2000);
  assert.ok(Math.abs(P.window.__tkReplay().pos - a - 1000) < 10);
  assert.equal(P.said.at(-1).join(' '), 'sound on', 'slow: heard too (his question 2026-12-10)');
  const two = new Sound(1); two.start();
  assert.deepEqual([one.playbackRate.value, two.playbackRate.value], [0.6, 0.5], 'the one that plays and the next one: half as fast');
  const file = new Stream(), old = new Stream();
  assert.equal(file.play(), 'plays'); old.play();
  assert.deepEqual([file.playbackRate, file.defaultPlaybackRate, file.preservesPitch], [0.5, 0.5, false], 'a file too, lower like the others');
  old.pause();
  P.window.__tkReplay.setSpeed(0.25);
  assert.deepEqual([one.playbackRate.value, two.playbackRate.value], [0.3, 0.25]);
  two.stop();
  P.window.__tkReplay.setSpeed(2);
  assert.deepEqual([one.playbackRate.value, two.playbackRate.value], [2.4, 0.25], 'faster than 1x too (his report 2026-12-10); one that is over is left alone');
  assert.deepEqual([file.playbackRate, old.playbackRate], [2, 0.5]);
  const three = new Sound(1); three.start();
  assert.equal(three.playbackRate.value, 2);
  P.window.__tkReplay.setSpeed(1);
  assert.deepEqual([one.playbackRate.value, three.playbackRate.value, file.playbackRate, P.window.__tkReplay().sounds], [1.2, 1, 1, [2, 1]]);
});

test('replay page: keys and clicks don\'t reach the game, but for Tab', () => {
  const P = page(tape(START));
  const hit = (type, code) => { let gone = false; for (const f of P.hears[type]) f({ type, code, cancelable: true, preventDefault() {}, stopImmediatePropagation() { gone = true; } }); return gone; };
  assert.ok(hit('keydown', 'KeyW') && hit('keydown', 'Enter') && hit('mousedown') && hit('wheel') && hit('contextmenu'));
  assert.ok(!hit('keydown', 'Tab') && !hit('keyup', 'Tab'));
});

test('replay window: the HUD the battle was played with (the file\'s), not the one set now; an older file: the one set now; a file from someone else: only plain values', () => {
  const m = load('src/main.js', { expose: ['hudNow'], stubs: { './spotify': { register() {}, watch() {} }, './updater': { register() {}, start() {} } } });
  const mine = { hidden: { fund: true }, layout: { fps: { dx: 3, dy: -124, s: 1, ref: 'a' } }, radar: { x: 0, y: -70, size: 186.8 }, name: 'xpbp', base: 'centered' };
  const now = { custom: true, preset: 'p2', presets: { normal: { hidden: {}, layout: {} }, p1: mine, p2: { hidden: {}, layout: {}, name: 'other' } }, chatFont: 'x' };
  assert.deepEqual(m.fns.hudNow({ ...now, preset: 'p1' }), { custom: true, preset: 'p1', data: mine });
  assert.deepEqual([m.fns.hudNow({ ...now, custom: false }), m.fns.hudNow({ ...now, preset: 'gone' }), m.fns.hudNow(null)], [{ custom: false }, { custom: false }, { custom: false }]);
  assert.match(read('src/main.js'), /replays\.data\(id, d, \{ client: app\.getVersion\(\), script, hud: hudNow\(s\), acc: keyOfWin\(e\.sender\) \}\)/, 'into the file\'s first meta');
  const { fns } = load('src/replay-window.js', { expose: ['hudOf'] }), hudOf = fns.hudOf;
  const was = hudOf({ hud: { custom: true, preset: 'p1', data: mine } }, now);
  assert.deepEqual([was.custom, was.preset, was.presets.p1, was.presets.p2.name, was.chatFont], [true, 'p1', mine, 'other', 'x'], 'his recorded preset, the rest as now');
  assert.deepEqual(hudOf({ hud: { custom: true, preset: 'p9', data: mine } }, now).presets.p9, mine, 'a preset deleted since: as it was');
  assert.equal(hudOf({ hud: { custom: false } }, now).custom, false, 'played without a custom HUD');
  assert.equal(hudOf({}, now), now, 'an older file: as now');
  const bad = hudOf({ hud: { custom: true, preset: 'p1', data: { layout: { fps: { dx: 'x;} body{display:none', dy: Infinity, s: 1, ['__proto__']: { a: 1 } } }, name: '<b>', deep: { a: { b: { c: { d: 1 } } } } } } }, now).presets.p1;
  assert.deepEqual(JSON.parse(JSON.stringify(bad)), { layout: { fps: { s: 1 } }, deep: { a: { b: {} } } });
  assert.equal(hudOf({ hud: { custom: true, preset: '__proto__', data: mine } }, now), now);
});

test('recorded Tab choices round-trip with the HUD and override only playback display defaults', t => {
  const app = load('src/main.js', { expose: ['hudNow', 'replayFiles'] });
  const player = load('src/replay-window.js', { expose: ['replayHud'] });
  t.after(() => { app.cleanup(); player.cleanup(); });
  const page = app.page(1);
  const record = (start, settings) => {
    const key = SPACE + '-' + start;
    app.send('tk:settings-set', page, { ...settings, replayMode: 'always' });
    app.send('tk:history-put', page, { key, start, map: 'Sandbox' });
    app.send('tk:replay-data', page, { key, first: true, over: true, at: 1, from: 1, end: 2, bytes: new Uint8Array(100) });
    return app.fns.replayFiles.metaOf(path.join(app.paths.userData, 'replays', key + '.tkreplay')).meta.hud;
  };
  const tab = { battleTimer: false, tabSides: true, legacyTeams: true, tabHide: { device: true, kdr: true, totals: true }, resultColumns: {} };
  const layout = { layout: { fps: { dx: -42 } } };
  const synced = record(1700000000000, {
    ...tab, tabHide: { ...tab.tabHide, unknown: true, modules: 'yes' },
    custom: true, preset: 'mine', presets: { mine: layout }, tabAway: true, chatFont: 'private',
  });
  assert.deepEqual(synced, { custom: true, preset: 'mine', data: layout, tab });
  const independent = { sync: false, stars: false, hidden: { gs: true } };
  const now = { battleTimer: true, tabSides: false, legacyTeams: false, tabHide: { score: true }, resultColumns: independent, custom: false, chatFont: 'local', tabAway: false };
  const play = hud => player.fns.replayHud({ settings: now }, { hud });
  const { client, legacy } = play(synced);
  assert.deepEqual(client.settings.presets.mine, layout);
  assert.equal(legacy, true);
  assert.deepEqual(client.settings.tabHide, tab.tabHide);
  assert.deepEqual(client.settings.resultColumns, {}, 'recorded sync overrides separate viewer settings');
  assert.deepEqual([client.settings.battleTimer, client.settings.tabSides, client.settings.legacyTeams], [false, true, true]);
  assert.equal(client.settings.chatFont, 'local');
  client.settings.tabHide.gs = true;
  client.settings.resultColumns.sync = false;
  assert.deepEqual(synced.tab, tab);
  assert.deepEqual(now.tabHide, { score: true });
  assert.deepEqual(play(app.fns.hudNow({ custom: false, tabHide: {} })).client.settings.tabHide, {}, 'explicit all visible with stock HUD');
  assert.deepEqual(play({ custom: false }).client.settings.tabHide, now.tabHide, 'old HUD has no Tab choices');
  assert.deepEqual(play({ custom: false, tab: { tabHide: {} } }).client.settings.resultColumns, independent, 'older Tab-only recording');
  const invalid = play({ custom: false, tab: { chatFont: 'bad', tabAway: true, legacyTeams: 'yes', tabHide: [], battleTimer: 0, resultColumns: [] } });
  assert.equal(invalid.legacy, false);
  for (const k of Object.keys(now)) assert.deepEqual(invalid.client.settings[k], now[k]);

  const rail = { tabHide: { device: true, defence: true, modules: true, totals: true }, battleTimer: false, tabSides: true,
    resultColumns: { sync: false, crystals: false, hidden: { modules: true, kd: true } } };
  const mm = { tabHide: {}, battleTimer: true, tabSides: false };
  const profile = { ...now, custom: true, preset: 'rail', presets: {
    rail: { ...layout, tab: { ...rail, tabAway: false, legacyTeams: true } }, mm: { tab: mm },
  } };
  const recorded = record(1700000010000, profile);
  assert.deepEqual(recorded, { custom: true, preset: 'rail', data: layout, tab: { ...rail, legacyTeams: false } });
  assert.deepEqual(profile.presets.rail.tab.tabHide, rail.tabHide);
  profile.preset = 'mm';
  const replay = hud => player.fns.replayHud({ settings: profile }, { hud }).client.settings;
  const played = replay(recorded);
  assert.deepEqual(played.tabHide, rail.tabHide);
  assert.deepEqual(played.resultColumns, rail.resultColumns);
  delete played.resultColumns.hidden.kd;
  assert.equal(recorded.tab.resultColumns.hidden.kd, true, 'playback does not change the recorded result choices');
  assert.deepEqual(replay({ custom: false }).resultColumns, {}, 'active HUD follows Tab even if the standard interface does not');
  assert.deepEqual(replay({ custom: false }).tabHide, {}, 'old file inherits the selected HUD, including an explicit empty map');
  assert.deepEqual(app.fns.hudNow(profile).tab, { ...mm, legacyTeams: false, resultColumns: {} });
  profile.custom = false;
  assert.deepEqual(replay({ custom: false }).tabHide, now.tabHide);
  assert.deepEqual(replay({ custom: false }).resultColumns, independent);
});

test('replay results sanitize independent columns and remember them across sync and reset', t => {
  const player = load('src/replay-window.js', { expose: ['replayHud'] });
  t.after(() => player.cleanup());
  const hud = { custom: false, tab: { tabHide: { modules: true }, resultColumns: {
    sync: false, stars: false, crystals: false, chatFont: 'bad',
    hidden: { score: true, gs: 'yes', totals: true, unknown: true },
  } } };
  const settings = player.fns.replayHud({ settings: {} }, { hud }).client.settings;
  assert.deepEqual(settings.resultColumns, { sync: false, stars: false, crystals: false, hidden: { score: true, totals: true } });
  const { replayTabOptions } = require('./preload-fns').preloadFns([
    'TAB_COLS', 'TAB_OPTIONS', 'RESULT_OPTIONS', 'isObj', 'resultPreferences', 'activeTab',
    'tabOptionOn', 'setTabOption', 'resultOptionOn', 'setResultOption', 'replayTabOptions',
  ], { settings, PROFILE: { replay: true }, refreshTab() {} });
  const tab = replayTabOptions(), results = tab.results;
  const hidden = () => {
    const values = results.values();
    return Array.from(results.items, it => it.key).filter((k, i) => k !== 'sync' && !values[i]).sort();
  };
  assert.deepEqual(hidden(), ['crystals', 'score', 'stars', 'totals']);
  results.toggle('sync');
  assert.ok(results.synced() && results.changed());
  assert.deepEqual(hidden(), ['modules']);
  tab.toggle('gs');
  results.toggle('modules');
  results.toggle('crystals');
  assert.deepEqual(hidden(), ['gs', 'modules']);
  results.toggle('sync');
  assert.deepEqual(hidden(), ['crystals', 'score', 'stars', 'totals']);
  assert.equal(results.changed(), false);
  results.toggle('score');
  results.toggle('stars');
  assert.deepEqual(hidden(), ['crystals', 'totals']);
  results.reset();
  assert.deepEqual(hidden(), ['crystals', 'score', 'stars', 'totals']);
  assert.ok(!results.changed() && tab.changed());
});

test('replay window: the replay\'s switches (flight, bars, chat / tooltips, highlights, the manager\'s panel / group / playback switches) are kept after a restart, only what each may be', () => {
  const a = load('src/replay-window.js', { expose: ['readView', 'keepView', 'SWITCH', 'viewFile'] });
  assert.deepEqual(a.fns.SWITCH.flying({ pace: '1.5', smooth: true }), { pace: 1.5, smooth: true });
  assert.deepEqual(a.fns.SWITCH.flying({ pace: 'x' }), { pace: 1, smooth: false });
  assert.deepEqual(a.fns.SWITCH.marks({ kills: false, flags: true, bad: 3, 'Not-ok': true }), { kills: false, flags: true });
  assert.deepEqual(a.fns.SWITCH.see({ hp: [true, false], gun: [1, 0], hide: [false, true, false] }), { hp: [true, false] });
  for (const [radar, expected] of [[false, false], [true, true], [[false, false], false], [[false, true], true], [[true, false], true]]) {
    assert.deepEqual(a.fns.SWITCH.see({ radar }), { radar: expected });
  }
  const display = { radar: false, hide: [true, false], info: [false, true] };
  const snapshot = a.fns.SWITCH.see(display);
  display.hide[0] = false;
  assert.deepEqual(snapshot, { radar: false, hide: [true, false], info: [false, true] });
  a.fns.readView();
  assert.deepEqual(a.exports.view(), { flying: { pace: 1, smooth: false }, see: {}, marks: {}, shelf: { open: false, group: 'all', auto: false, repeat: false, shuffle: false, showLeft: true, showZero: true, showOther: true } }, 'nothing kept yet');
  a.exports.view({ flying: { pace: 2, smooth: true }, see: { hide: [true, false] }, marks: { flags: true, x: 'no' }, shelf: { open: true, group: 'fav', auto: true, shuffle: 'yes', showZero: false, showOther: false, showLeft: 'no' } });
  a.fns.keepView(); a.flush();
  const b = load('src/replay-window.js', { expose: ['readView'], fake: a.fake, dir: a.dir }); // (the client started again)
  b.fns.readView();
  assert.deepEqual(b.exports.view(), { flying: { pace: 2, smooth: true }, see: { hide: [true, false] }, marks: { flags: true }, shelf: { open: true, group: 'fav', auto: true, repeat: false, shuffle: false, showLeft: true, showZero: false, showOther: false } });
  fs.writeFileSync(a.fns.viewFile(), '{"flying": {"pace": 99}, "see": 5, "marks": [1], "shelf": {"group": "x", "open": 1}}');
  const c = load('src/replay-window.js', { expose: ['readView'], fake: a.fake, dir: a.dir });
  c.fns.readView();
  assert.deepEqual(c.exports.view(), { flying: { pace: 1, smooth: false }, see: {}, marks: {}, shelf: { open: false, group: 'all', auto: false, repeat: false, shuffle: false, showLeft: true, showZero: true, showOther: true } }, 'what can\'t be: as at first');
  // (a file from before 2026-12-10: every highlight switch in it; only what differed from how they were at first then is a choice)
  fs.writeFileSync(a.fns.viewFile(), JSON.stringify({ marks: { kills: true, deaths: true, multi: true, hits: false, home: true, flags: true, gold: true, round: true, snap: true } }));
  const o = load('src/replay-window.js', { expose: ['readView'], fake: a.fake, dir: a.dir });
  o.fns.readView();
  assert.deepEqual(o.exports.view().marks, { hits: false, flags: true });
  a.cleanup();
});

test('replay window: the bundled panel contains Spotify controls and notes without the game menu or settings listeners', () => {
  const { fns, cleanup } = load('src/replay-window.js', { expose: ['spotifyPanelSource'] });
  try {
    const source = fns.spotifyPanelSource({ code: read('src/preload.js') });
    assert.match(source, /tk:toggle-spotify/);
    assert.match(source, /tk:spotify-hotkey/);
    assert.doesNotMatch(source, /tk:settings|tk:toggle-menu|require\(/);
    assert.doesNotThrow(() => new Function(source));
    assert.equal(fns.spotifyPanelSource(null), '');
    assert.equal(fns.spotifyPanelSource({ code: source }), '', 'ignore incomplete panels');
  } finally { cleanup(); }
});

test('replay window: only GETs of the game\'s page and static files leave it', () => {
  const { fns, cleanup } = load('src/replay-window.js', { expose: ['allowed'] });
  const ok = (u, m = 'GET') => fns.allowed(m, u);
  assert.equal(ok('https://tankionline.com/play/?server=1'), 'get');
  assert.equal(ok('https://s.eu.tankionline.com/0/16723/image.webp'), 'get');
  assert.equal(ok('https://s.eu.tankionline.com/static/js/main.01e07fd1.js'), 'script');
  assert.equal(ok('https://replay.tankionline.com/config.xml'), 'config');
  for (const u of ['https://c1.eu.tankionline.com/config.xml', 'https://tankionline.com/', 'https://tankionline.com/player/x', 'https://tankionline.com/playground', 'https://replay.tankionline.com/x',
    'https://s.eu.tankionline.com.evil.com/a', 'https://evil.com/play/', 'http://tankionline.com/play/', 'https://tankionline.com:8443/play/', 'https://a:b@tankionline.com/play/', 'wss://c1.eu.tankionline.com/', 'file:///C:/x', 'nonsense']) assert.equal(ok(u), null, u);
  for (const m of ['POST', 'PUT', 'OPTIONS', 'HEAD', 'DELETE']) assert.equal(ok('https://tankionline.com/play/', m), null, m);
  cleanup();
});

test('the replay window\'s patches: each found once in today\'s script, the result runs; none of them is ever in a game window\'s script', async () => {
  const { code } = await gameScript();
  const r = patcher.replayScript(code);
  assert.deepEqual(r.failed, []);
  assert.equal(r.code.split('window.__tkRpFlag(').length, 2, 'one carried flag renderer');
  assert.equal(r.code.split('window.__tkRpOutput(').length, 2, 'one replay audio output');
  assert.ok(r.code.includes('window.__tkHud.cam(') && r.code.includes('window.__tkVec='));
  const game = patcher.applyPatches(code).code;
  assert.ok(r.hud, 'with the client\'s patches: the player\'s HUD');
  assert.ok(Math.abs(r.code.length - game.length) < 12000, `small changes: ${r.code.length - game.length}`);
  assert.ok(!r.code.includes('__tkHud.rec'), 'a replay isn\'t recorded');
  assert.ok(!r.code.includes('__tkHud.lobbyFps'), 'the lobby frame limit never applies to replay playback');
  assert.equal(r.code.split('(window.__tkRpAlfa?').length - 1, 15, 'the recorder\'s team in every place of it');
  assert.equal(r.code.split('&&!window.__tkRpMe').length - 1, 1, 'a player to Tab and the kill feed');
  assert.equal(r.code.split('||window.__tkRpSkip&&window.__tkRpSkip())return ').length - 1, 1, 'nothing is drawn in a jump');
  assert.equal(r.code.split('("ReplayTank")||t.').length - 1, 0, 'the own tank has both halves of the name plate, never one alone (its effect icons flew around)');
  assert.equal(r.code.split('("ReplayTank")&&t.').length - 1, 1, 'its plate as well as the HUD\'s parts');
  assert.equal(r.code.split('var tkV=window.__tkHud.plate?window.__tkHud.plate(').length - 1, 1, 'which plates are seen: asked every frame');
  assert.equal(r.code.split(/&&\(window\.__tkHud\.bar\?window\.__tkHud\.bar\(t\.[\w$]+\(\)\.tkId,!!t\.tkBar\):!!t\.tkBar\)/).length - 1, 1, 'a plate\'s HP bar: the replay page decides, for every tank');
  assert.equal(r.code.split(/\(null!=\(t\.tkGun=window\.__tkHud\.gunBar\?window\.__tkHud\.gunBar\(t\.[\w$]+\(\)\.tkId,!!t\.tkBar\):null\)\)/).length - 1, 1, 'its reload bar too: shown when the page gives a number');
  assert.equal(r.code.split(/;else if\(null!=this\.tkGun\)[\w$]+\.[\w$]+\(this\.tkGun\);else\{/).length - 1, 1,'and filled with that number');
  assert.ok(r.code.includes(';(window.__tkRpAgain||!(') && r.code.split('window.__tkRpAgain?0:').length === 2, 'a jump back leaves the battle from every screen, the results too (else: a white screen)');
  for (const x of ['recReload', 'recAim', 'recDot', 'recOther', 'recWho']) assert.ok(!r.code.includes(x) && game.includes(`window.__tkHud.${x}(`), x);
  {
    const patch = patcher.REPLAY_PATCHES.find(x => x.id === 'replayTrail');
    // Read the array filled at the end of replayTank's draw step and find its getter.
    const array = /window\.__tkHud\.gun\(.{1,450}?,this\.([\w$]+)\[[\w$]+\]\)\}while\(u<s\)/.exec(r.code)?.[1];
    assert.ok(array, 'the recorded pose feeds a set of visual transforms');
    const getter = [...r.code.matchAll(/\.([\w$]+)=function\(t\)\{return this\.([\w$]+)\[t\]\}/g)].find(m => m[2] === array)?.[1];
    assert.ok(getter);
    const trail = s => [...s.matchAll(/callableName="onRemoteShot"/g)].map(m => s.slice(m.index - 410, m.index)).find(x => x.includes(',5e4,16,'));
    const reads = s => trail(s).split('.' + getter + '(0)').length - 1;
    assert.equal(reads(r.code), 2, 'both trail reads follow the pose on screen');
    assert.equal(reads(game), 0, 'live rendering stays untouched');
    assert.equal(patch.apply(r.code).code, r.code, 'idempotent');
    assert.equal(patch.apply(game + trail(game) + 'callableName="onRemoteShot"').code, undefined, 'ambiguous match left alone');
  }
  assert.equal(r.code.split('{if(window.__tkRpFx&&window.__tkRpFx())return null;var n=this.').length - 1, 1, 'no particles are born far before a jump\'s goal');
  assert.deepEqual([r.failed, r.slow], [[], []]);
  assert.equal(r.code.split(/\{if\(\(!window\.__tkRpBlow\|\|window\.__tkRpBlow\(t\.[\w$]+\(\)\.tkId\)\)&&!t\./).length - 1, 1, 'a critical kill\'s turret flies off only when the replay page says so (not off a tank that is back)');
  assert.ok(r.code.includes('window.__tkRpBlowOk=1'));
  assert.equal(code.split(/"EmojiDisplayData\(texture="/).length - 1, 1);
  assert.equal(r.code.split('window.__tkRpEmote(').length - 1, 3, 'active, passive and hide in the replay only');
  assert.ok(/\.hashCode=function\(\)\{var t=[\w$]+\(this\.[\w$]+\);return t=([\w$]+)\(t,31\)\+[\w$]+\(this\.[\w$]+\)\|0,\1\(t,31\)\|0\},[^;]{0,80}\.equals=function\(t\)\{return this===t\|\|t instanceof [\w$]+&&[^;]{0,200}===t\.[\w$]+\}/.test(r.code.slice(r.code.indexOf('"EmojiDisplayData(texture="'), r.code.indexOf('"EmojiDisplayData(texture="') + 700)), 'the chat\'s emoji: their hash without the line (the game changes it in the set; a jump over much chat broke it)');
  assert.equal((r.code.match(/;t\.([\w$]+)\.[\w$]+\(\)>\(t\.[\w$]+\|\|7\);\)t\.\1\.[\w$]+\(0\);/g) || []).length, 1, 'the kill feed before it was laid out: its lines stay (it was empty after every jump back)');
  assert.equal((r.code.match(/=\("number"==typeof window\.__tkRpSeedV\?window\.__tkRpSeedV:Math\.random\(\)\*Math\.pow\(2,32\)\)\|0,t>>31\)\),window\.__tkRpSeed=function\(o\)\{return function\(n\)\{[\w$]+\(\),o\.[\w$]+=[\w$]+\(n\|0,\(n\|0\)>>31\)\}\}\(this\)\}/g) || []).length, 1, 'the game\'s chances start from what the replay page says, again before every build (the bushes changed after each jump back)');
  { const again = patcher.REPLAY_PATCHES.find((x) => x.id === 'replaySeed').apply(r.code); assert.ok(again.matches === 1 && again.code === r.code, 'a second time: nothing changes'); }
  assert.equal(r.code.split('window.__tkRpLook&&window.__tkRpLook()||').length - 1, 1, 'no frame limit for a camera that moves while it stands');
  assert.equal(r.code.split('window.__tkHud.away()').length - 1, 6, 'from outside: no reticle, no faded tank, its bars over it or gone, none of the player\'s own sounds, none of his damage numbers');
  assert.equal(r.code.split('titlesOff())||window.__tkHud.away())),n.').length - 1, 1, 'his damage numbers: hidden with V and from outside');
  assert.deepEqual(['window.__tkHud.radarAt?', 'window.__tkRpRadar=1', '!window.__tkHud.teamLine())return;'].map((x) => r.code.split(x).length - 1), [4, 1, 1], 'the radar\'s middle, asked at both places and for each mark; team lines');
  const marker = /function [\w$]+\(t,n\)\{var i=[\w$]+\([\w$]+\(t\),n\);if\(null==i\)return [\w$]+;var r=i,e=t\.[\w$]+,u=[^;]+?,s=\(window\.__tkHud\.radarAt\?/g;
  assert.equal(r.code.match(marker)?.length, 1, 'radar dots keep the original team relation when the camera moves to an opposing tank');
  assert.equal((r.code.match(/return function\(t,n\)\{if\(window\.__tkHud\.teamLine&&!window\.__tkHud\.teamLine\(\)\)return;t\.[\w$]+=t\.[\w$]+\(\)\.[\w$]+\(\);var i=new [\w$]+\(n\.[\w$]+,n\.[\w$]+\);[\w$]+\(t\)\.[\w$]+\(i\)\}\(t,n\),[\w$]+\};return n\.callableName="onTeamMessage"/g) || []).length, 1, 'a team line is left out where the chat on the picture takes it (the chat itself keeps it)');
  assert.equal((r.code.match(/\}\(window\.__tkRpChats=window\.__tkRpChats\|\|\[\]\)\.indexOf\(this\)<0&&window\.__tkRpChats\.push\(this\);window\.__tkRpChats\.length>6&&window\.__tkRpChats\.splice\(0,window\.__tkRpChats\.length-6\);window\.__tkRpChat=function\(\)\{var a=window\.__tkRpChats\|\|\[\],k,o,q=function\(o\)\{var c=o\.([\w$]+);o\.\1=function\(\)\{\};try\{([\w$]+)\(o\)\}finally\{o\.\1=c\}\};window\.__tkRpChatDue=0;for\(k=0;k<a\.length;k\+\+\)try\{q\(a\[k\]\)\}catch\(e\)\{\}if\(a\.length\)try\{o=a\[a\.length-1\],o\.\1\(o\.[\w$]+\)\}catch\(e\)\{\}\};\(function\(o\)\{var c=o\.\1;o\.\1=function\(\)\{\};try\{\2\(o\)\}finally\{o\.\1=c\}\}\)\(this\);window\.__tkRpChatDue\|\|\(window\.__tkRpChatDue=1,Promise\.resolve\(\)\.then\(function\(\)\{window\.__tkRpChatDue&&window\.__tkRpChat\(\)\}\)\)\},/g) || []).length, 1, 'the chat on the picture: an element is made anew without asking for its lines, then every element anew and the lines asked for once (two elements: no line twice)');
  assert.equal(r.code.split(',{tkSelf:!0})').length - 1, 2, 'the scope\'s two sounds are his own');
  for (const x of ['ReplayTank', '__tkRp', 'tkOver', 'tkSelf', '__tkHud.away', 'tkOwn', 'tkId', '__tkCast', '__tkHud.hull', '__tkHud.gun', 'tkTold', 'tkMost', '__tkHud.reload', 'radarAt', 'teamLine', 'radarFoe']) assert.ok(!game.includes(x), `${x} only in a replay`);
  const ids = patcher.ALL_PATCHES().map((p) => p.id);
  assert.deepEqual(ids.filter((id) => /^replay(?!Rec$)/.test(id)), []);
  // (a second copy of a place: nothing is guessed)
  const twice = code + code;
  assert.deepEqual(patcher.REPLAY_PATCHES.filter((p) => { try { return (p.apply(twice) || {}).code; } catch { return false; } }).map((p) => p.id), []);
  assert.deepEqual(patcher.replayScript('').slow, ['replayTrail', 'replayFx', 'replayBlow', 'replayVolume', 'replayFlag', 'replayEmoji', 'replayEmote', 'replayFeed', 'replaySeed', 'replayPlate', 'replayRadar', 'replayTeamChat'], 'missing optional patches do not stop playback');
  assert.deepEqual(patcher.replayScript('').failed, ['endCamera', 'replayWatch', 'replayTank', 'replayFollow', 'replayPrefs', 'replayMe', 'replayTeam', 'replayBars', 'replayNumbers', 'replayScore', 'replayHud', 'replayParts', 'replayDot', 'replayScope', 'replaySound', 'replayNoUser', 'replayStay', 'replayDraw', 'replayLook', 'replayAgain']);
  const names = patcher.pageNames(read('src/replay-page.js'));
  assert.ok(Object.keys(names.classes).length >= 5);
  assert.deepEqual(patcher.checkNames(code, names).gone, [], 'what it hides is still called so');
});

test('main.js: the replay window is no game window: nothing is answered there; the settings it gets are no logins', async () => {
  const win = { open: async (o) => { win.o = o; return ''; }, close() {}, is: (x) => !!x && x.id === 9 };
  const s = load('src/main.js', { expose: ['fromGame', 'replayGame'], stubs: { './replay-window': win } });
  assert.equal(s.fns.fromGame(s.page(1)), true);
  assert.equal(s.fns.fromGame(s.page(9)), false);
  assert.deepEqual(await s.invoke('tk:history-get', s.page(9)), []);
  assert.deepEqual(await s.invoke('tk:replay-keys', s.page(9)), []);
  assert.match(await s.invoke('tk:replay-play', s.page(9), 'x'), /can't/);
  assert.match(await s.invoke('tk:replay-play', s.page(1), '../../x'), /gone/);
  assert.equal(win.o, undefined);
  assert.deepEqual(s.fns.replayGame(s.page(1).sender), { control_help_shown_key: 'true', user_changed_graphics_settings: 'true' });
  // a file of this battle: handed to the window
  const dir = path.join(s.paths.userData, 'replays'), key = '2aaaaabafef60001-1700000000000';
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${key}.tkreplay`), 'small');
  fs.writeFileSync(path.join(dir, `${key}~2.tkreplay`), 'the bigger one');
  assert.deepEqual(await s.invoke('tk:replay-keys', s.page(1)), [key]);
  assert.equal(await s.invoke('tk:replay-play', s.page(1), key), '');
  assert.equal(String(win.o.bytes), 'the bigger one');
  assert.ok(win.o.client.code.includes('window.__tkHud') && typeof win.o.client.settings === 'object', 'his HUD');
  assert.equal(win.o.client.font('../x'), null);
  s.cleanup();
});

test('replay script: made once, kept on the disk, made again when damaged or for another patcher; the newest two stay', async () => {
  const { keep } = require('../../src/replay-script.js');
  const dir = path.join(fs.mkdtempSync(path.join(require('os').tmpdir(), 'tk-rs-')), 'replay-script');
  const made = [], said = [];
  const m1 = 'main.11111111.js', m2 = 'main.22222222.js', gone = 'main.deadbeef.js';
  const a = 'aaaaaaaaaaaa', b = 'bbbbbbbbbbbb';
  let sign = a;
  const fresh = () => keep({ dir: () => dir, sign: () => sign, download: async () => 'original', log: (...x) => said.push(x.join(' ')), make: async (n) => { made.push(n); if (n === gone) throw Object.assign(new Error('HTTP 404'), { gone: true }); return `code of ${n} – ä\n`; } });
  const has = async (f) => { for (let i = 0; i < 200 && !fs.existsSync(path.join(dir, f)); i++) await new Promise((r) => setTimeout(r, 5)); };
  try {
    const k = fresh(), [x, y] = await Promise.all([k.code(m1), k.code(m1)]);
    assert.equal(x, 'code of main.11111111.js – ä\n'); assert.equal(y, x); assert.deepEqual(made, [m1], 'asked twice, made once');
    await has(m1 + '.' + a);
    assert.equal(await fresh().code(m1), x, 'the next start'); assert.equal(made.length, 1);
    // cut off, emptied, one letter changed
    const whole = fs.readFileSync(path.join(dir, m1 + '.' + a));
    for (const bad of [whole.subarray(0, 50), Buffer.alloc(0), Buffer.alloc(whole.length), Buffer.concat([whole.subarray(0, 45), Buffer.from('X'), whole.subarray(46)])]) {
      fs.writeFileSync(path.join(dir, m1 + '.' + a), bad);
      const n = made.length;
      assert.equal(await fresh().code(m1), x); assert.equal(made.length, n + 1);
      for (let i = 0; i < 200 && !fs.readFileSync(path.join(dir, m1 + '.' + a)).equals(whole); i++) await new Promise((r) => setTimeout(r, 5));
    }
    sign = b;
    await fresh().code(m1); assert.equal(made.length, 6, 'another patcher'); await has(m1 + '.' + b);
    await fresh().code(m2); await has(m2 + '.' + b);
    for (let i = 0; i < 200 && fs.readdirSync(dir).filter(f => /\.[ab]{12}$/.test(f)).length > 2; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(fs.readdirSync(dir).filter(f => /\.[ab]{12}$/.test(f)).length, 2); assert.ok(fs.existsSync(path.join(dir, m2 + '.' + b)));
    // gone on the server: said, and tried again the next time
    const g = fresh();
    for (let i = 0; i < 2; i++) await assert.rejects(g.code(gone), (e) => e.gone);
    assert.equal(made.filter((n) => n === gone).length, 2);
  } finally { fs.rmSync(path.dirname(dir), { recursive: true, force: true }); }
});

test('tape: how many may be in a team, from what builds the battle; not to be found: 0', () => {
  const { maxPeople } = require('../../src/replay-tape.js');
  const s = (x) => bytes([Buffer.byteLength(x)], Buffer.from(x));
  // (the other places the map's name is in: the map itself, the battle's name)
  const others = bytes(s('Sandbox'), [0, 0, 1, 0xf4], s('PRO battles'), s('Sandbox (Railgun Master)'), s('RAIL_MASTERS'));
  const cc = (map, n, mode, mm = 0) => inn(10, bytes(others, [0, 0, 0, 7, 0, 0, 0, 0], s(map), [mm, 0, 0, 0, n], s(mode), [0, 1, 0]));
  assert.equal(maxPeople([START[0], cc('Sandbox', 4, 'CTF')], 'Sandbox'), 4);
  assert.equal(maxPeople([inn(1, [1]), cc('Sandbox CTF', 10, 'CTF', 1)], 'Sandbox'), 10, 'a longer name');
  assert.equal(maxPeople([inn(10, others)], 'Sandbox'), 0);
  assert.equal(maxPeople([cc('Sandbox', 200, 'CTF')], 'Sandbox'), 0);
  for (const map of ['Island', '', null]) assert.equal(maxPeople([cc('Sandbox', 4, 'CTF')], map), 0);
  for (let n = 1; n < 12; n++) { const x = cc('Sandbox', 4, 'CTF'); maxPeople([inn(1, x.data.subarray(0, x.data.length - n))], 'Sandbox'); } // (cut off: nothing thrown)
});

/** A window with a battle's canvas and a made-up video encoder (for page()). P.draws() = the game begins to draw. */
function filmed(w, d, P) {
  const el = () => ({ style: { setProperty() {} }, dataset: {}, children: [], setAttribute() {}, getAttribute() { return null; }, hasAttribute: () => false, toggleAttribute() {}, append() {}, prepend() {}, remove() {}, addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }), scrollIntoView() {}, classList: { toggle() {}, remove() {}, add() {}, contains: () => false }, focus() {}, blur() {}, querySelectorAll: () => [], getContext: () => ({ drawImage: (p) => { P.shown = p.t; } }), attachShadow: () => el(), querySelector: () => el(), after(x) { P.over = x; } });
  const box = Object.assign(el(), { children: P.hud || [] });
  const canvas = Object.assign(el(), { tagName: 'CANVAS', width: 640, height: 360, isConnected: false, parentElement: box });
  Object.assign(d, { querySelector: (s) => (/canvasContainer canvas/.test(s) ? canvas : null), querySelectorAll: () => [], getAnimations: () => [], createElement: () => { const e = el(); e.remove = () => { e.gone = true; }; return e; }, body: el(), documentElement: el() });
  class GL { drawArrays() {} }
  w.WebGL2RenderingContext = GL;
  const at = () => Math.round(w.__tkReplay().pos);
  w.createImageBitmap = async (x) => ({ t: x.t == null ? at() : x.t, close() {} });
  w.VideoFrame = class { constructor(_c, o) { this.timestamp = o.timestamp; this.t = at(); } close() {} };
  w.VideoEncoder = class {
    static async isConfigSupported(c) { return { supported: c.bitrateMode !== 'quantizer' }; }
    constructor(o) { this.o = o; this.encodeQueueSize = 0; P.encoders = (P.encoders || 0) + 1; }
    configure() {} close() {} async flush() {}
    encode(v) { P.encoded = (P.encoded || 0) + 1; if (!P.off) this.o.output({ timestamp: v.timestamp, t: v.t, byteLength: 1000 }, { decoderConfig: {} }); }
  };
  w.VideoDecoder = class { constructor(o) { this.o = o; } configure() {} close() {} async flush() { if (P.mute) await new Promise(() => {}); } decode(k) { this.o.output({ timestamp: k.timestamp, t: k.t, close() {} }); } };
  const draw = () => { new GL().drawArrays(); w.requestAnimationFrame(draw); };
  P.draws = () => w.requestAnimationFrame(draw);
  // (the game's side of a battle built again: told where the battle is, it connects once more and builds its HUD)
  P.again = () => { P.control.onmessage = () => { P.built = (P.built || 0) + 1; const c = new w.WebSocket('wss://x'); c.onopen = () => c.send(new Uint8Array([3])); let n = 0; c.onmessage = () => { if (!n++) { c.send(new Uint8Array([1])); if (w.__tkHud && w.__tkHud.onHudCreate) w.__tkHud.onHudCreate(() => {}); } }; }; };
}
const key = (P, code) => { for (const g of P.hears.keydown) g({ type: 'keydown', code, cancelable: true, preventDefault() {}, stopImmediatePropagation() {} }); };
async function seekPage() {
  const P = page(tape(LONG()), null, filmed);
  await connect(P); say(P, 1); P.draws(); P.again();
  for (const f of P.watchers) f();
  await P.run(2500, 8);
  await new Promise(resolve => setImmediate(resolve)); // codec selection
  await P.run(19000, 8);
  const R = P.window.__tkReplay, line = R.bar().line;
  line.getBoundingClientRect = () => ({ left: 0, width: R().end - R().from });
  const point = (type, ms) => hit(P, type, { clientX: ms - R().from, clientY: 0, button: 0, composedPath: () => [line, R.bar().host] });
  const settle = async () => {
    for (let i = 0; i < 500 && R().jumping; i++) await P.run(2);
    assert.ok(!R().jumping && !R().errors);
  };
  return { P, R, point, settle };
}

test('timeline: a playing rewind previews the cached frame while rebuilding, then resumes the game and sound', async () => {
  const { P, R, settle } = await seekPage(), to = R().pos - 5000;
  key(P, 'ArrowLeft');
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(R().jumping && Math.abs(P.shown - to) < 20, String(P.shown));
  assert.equal(P.built, undefined);
  await settle();
  assert.equal(P.built, 1);
  assert.ok(Math.abs(R().pos - to) < 25 && !R().paused && !R().film?.view);
  await P.run(200, 8);
  assert.ok(R().pos > to + 150);
  assert.deepEqual(P.said.filter(x => x[0] === 'sound').at(-1), ['sound', 'on']);
});

test('timeline: drag previews are disposable, cancel leaves the game alone and release seeks exactly once', async () => {
  const { P, R, point, settle } = await seekPage(), start = R().pos;
  point('pointerdown', start);
  point('pointermove', start - 3000);
  point('pointermove', start - 6000);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(Math.abs(P.shown - (start - 6000)) < 20 && !R().jumping);
  point('pointercancel', start - 6000);
  await P.run(100, 8);
  assert.ok(R().pos > start && !P.built && R.cue() == null);
  assert.deepEqual(P.said.filter(x => x[0] === 'sound').at(-1), ['sound', 'on']);
  point('pointerdown', start);
  point('pointermove', start - 4000);
  point('pointerup', start - 4000);
  await settle();
  assert.ok(Math.abs(R().pos - (start - 4000)) < 25 && P.built === 1);
});

test('timeline: canceling a pending decode discards its result, and a missing decoder never delays a normal seek', async () => {
  const { P, R, point, settle } = await seekPage(), to = R().pos - 5000;
  let release;
  P.window.VideoDecoder.prototype.flush = () => new Promise(resolve => { release = resolve; });
  point('pointerdown', to);
  point('pointermove', to);
  await new Promise(resolve => setImmediate(resolve));
  point('pointercancel', to);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(P.shown, undefined);
  delete P.window.VideoDecoder;
  key(P, 'ArrowLeft');
  await settle();
  assert.ok(P.built === 1 && Math.abs(R().pos - to) < 25 && !R().paused);
});

test('timeline: held arrows accumulate from the last target, even on reversal, and a lost keyup cannot freeze playback', async () => {
  const { P, R, settle } = await seekPage(), start = R().pos;
  const repeat = code => hit(P, 'keydown', { code, repeat: true });
  for (const code of ['ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'ArrowRight']) { repeat(code); await P.run(48, 8); }
  assert.ok(!R().jumping && !P.built && R().pos === start);
  hit(P, 'keyup', { code: 'ArrowRight' });
  await settle();
  assert.ok(P.built === 1 && Math.abs(R().pos - (start - 10000)) < 25);
  const at = R().pos;
  repeat('ArrowRight'); await P.run(184, 8);
  await settle();
  assert.ok(Math.abs(R().pos - (at + 5000)) < 25);
  await P.run(200, 8);
  assert.ok(R().pos >= at + 5190 && !R().paused);
});

test('replay page: paused, the last seconds are there as pictures: back and on at once, playing goes on through them; a gap, further back, an encoder that doesn\'t answer: a jump', async () => {
  const P = page(tape(LONG()), null, filmed);
  const S = () => P.window.__tkReplay(), soon = async () => { for (let i = 0; i < 8; i++) { await new Promise((r) => setImmediate(r)); await P.run(8, 8); } };
  await connect(P);
  say(P, 1);
  P.draws();
  await P.run(2500, 8); await soon(); await P.run(14000, 8);
  assert.ok(S().film && S().film.to - S().film.from <= 11050 && S().film.to - S().film.from > 10000, `the last 11 s: ${JSON.stringify([S(), P.said.slice(-3)])}`);
  await press(P, 'Space', 8);
  await soon();
  const p0 = S().pos, got = P.got.length;
  for (let i = 1; i <= 12; i++) { const was = S().pos; await press(P, 'Comma', 8); await soon(); const s = S(); assert.ok(s.film.view && s.film.seen && !s.jumping && was - s.pos > 0 && was - s.pos < 30 && Math.abs(P.shown - s.pos) < 3, `step ${i}: ${was} -> ${s.pos}, shown ${P.shown}`); }
  const p12 = S().pos;
  await press(P, 'Period', 8); await soon();
  assert.ok(S().pos > p12 && S().film.view);
  await press(P, 'Space', 8); // (plays on)
  for (let i = 0; i < 60; i++) { await P.run(8, 8); await new Promise((r) => setImmediate(r)); }
  assert.ok(!S().film.view && !S().paused && S().pos > p0, `the game again: ${S().pos}, stood at ${p0}`);
  assert.ok(P.got.length - got < 4 && P.encoders === 1, 'no jump so far');
  // (5 s back while paused: a picture; far back: a jump, and then the pictures before its goal are there)
  P.again();
  await press(P, 'Space', 8); await soon();
  const p1 = S().pos;
  await press(P, 'ArrowLeft', 8); await soon();
  assert.ok(S().film.view && Math.abs(p1 - 5000 - S().pos) < 45, `${p1} -> ${S().pos}`);
  // (a picture that never comes: the game jumps there itself)
  P.mute = true;
  await press(P, 'ArrowLeft', 8);
  const p2 = S().pos;
  for (let i = 0; i < 250; i++) { await P.run(8, 8); await new Promise((r) => setImmediate(r)); }
  assert.ok(S().jumping || !S().film || !S().film.view, `no picture at ${p2}: ${JSON.stringify(S().film)}`);
});

test('replay page: a paused jump keeps the 15 pictures before its goal (they cost next to nothing, a whole second of them 0.2 - 0.5 s a jump); a step back with no picture behind it is a jump that keeps a second, without the first one drawn (no kill feed in it yet); they stay after it', async () => {
  const P = page(tape(LONG()), null, filmed);
  const S = () => P.window.__tkReplay(), soon = async () => { for (let i = 0; i < 8; i++) { await new Promise((r) => setImmediate(r)); await P.run(8, 8); } };
  await connect(P); say(P, 1); P.draws(); P.again();
  await P.run(2500, 8); await soon(); await P.run(1500, 8);
  await press(P, 'Space', 8); await soon();
  const p0 = S().pos;
  for (let i = 0; i < 3; i++) key(P, 'ArrowRight');
  await press(P, 'F1', 8); await soon();
  const a = S().film;
  assert.ok(S().paused && Math.abs(S().pos - p0 - 15000) < 20, `${p0} -> ${S().pos}`);
  assert.ok(a && a.n >= 14 && a.n <= 16 && Math.abs(a.to - S().pos) < 20 && a.to - a.from > 200 && a.to - a.from < 270, `the pictures before the goal: ${JSON.stringify(a)}`);
  // (another view and back: what was kept is gone, but for the new view's own picture. One frame back from there)
  camNow(P);
  hit(P, 'keydown', { code: 'F2' }); hit(P, 'keydown', { code: 'F1' });
  await soon();
  assert.ok((!S().film || S().film.n === 1) && !S().jumping && S().paused, `nothing kept behind him: ${JSON.stringify(S().film)}`);
  const p1 = S().pos, built = P.built || 0;
  key(P, 'Comma');
  assert.ok(S().jumping, 'a jump');
  for (let i = 0; i < 600 && S().jumping; i++) { await new Promise((r) => { setImmediate(r); }); await P.run(2); }
  const b = S().film, l = P.window.__tkReplay.film();
  assert.equal(P.built, built + 1, 'the battle built again');
  assert.ok(Math.abs(p1 - 17 - S().pos) < 3 && b && b.n >= 55 && b.n <= 60 && b.to - b.from > 900 && b.to - b.from < 1050 && Math.abs(b.to - S().pos) < 3, `a second before where he stepped to: ${JSON.stringify(b)} at ${S().pos}`);
  assert.ok(l.every((t, i) => !i || (t > l[i - 1] && t - l[i - 1] < 20)), 'in order, no hole');
  // (the HUD was built anew on the way and wants frames drawn for it: the jump's own; before 2026-12-12 the frame after the jump threw the pictures away)
  for (let i = 0; i < 6; i++) await P.run(8, 8);
  assert.equal(S().film && S().film.n, b.n, 'still there a few frames later');
  assert.equal(S().errors, 0);
});

test('replay page: paused at a kept picture with less than 11 s behind it: the battle is built again behind it and older pictures are made, piece by piece, in order and without a hole, until 10 - 11 s are there; no step back is a jump; the steps go on while they are made; playing meanwhile goes on from the picture', async () => {
  const P = page(tape(LONG()), null, filmed);
  const S = () => P.window.__tkReplay(), soon = async () => { for (let i = 0; i < 8; i++) { await new Promise((r) => setImmediate(r)); await P.run(8, 8); } };
  const until = async (ok, n = 6000) => { for (let i = 0; i < n && !ok(); i++) { await new Promise((r) => { setImmediate(r); }); await P.run(8, 8); } return ok(); };
  await connect(P); say(P, 1); P.draws(); P.again();
  await P.run(2500, 8); await soon(); await P.run(1500, 8);
  await press(P, 'Space', 8); await soon();
  for (let i = 0; i < 4; i++) key(P, 'ArrowRight');
  await press(P, 'F1', 8); await soon();
  const a = S().film, got = P.got.length;
  assert.ok(a && a.n <= 16 && S().paused && !P.built, `15 pictures: ${JSON.stringify(a)}`);
  key(P, 'Comma'); await soon();
  const p1 = S().pos;
  assert.ok(S().film.view && a.to - p1 > 0 && a.to - p1 < 30, 'one picture back');
  assert.ok(await until(() => S().film.older), `older ones are being made: ${JSON.stringify([S(), P.said.slice(-4)])}`);
  assert.equal(S().pos, p1, 'the picture stays');
  // (meanwhile: a step back and one on, in what's there)
  key(P, 'Comma');
  const p2 = S().pos;
  assert.ok(p1 - p2 > 0 && p1 - p2 < 30 && S().film.view && S().film.older, `a step back while they're made: ${p1} -> ${p2}`);
  key(P, 'Period');
  assert.equal(S().pos, p1);
  assert.ok(await until(() => !S().film.older && !S().jumping && p1 - S().film.from >= 10000), `10 s behind him: ${JSON.stringify(S().film)}`);
  await soon();
  const b = S().film, l = P.window.__tkReplay.film(), told = P.said.map((x) => x.join(' ')).filter((x) => /^film older: /.test(x));
  assert.ok(b.view && b.seen && S().paused && S().pos === p1 && Math.abs(b.to - a.to) < 3 && p1 - b.from < 11100, `where he was, no more than 11 s: ${JSON.stringify(b)}`);
  assert.ok(l.every((t, i) => !i || (t > l[i - 1] && t - l[i - 1] < 40)), `in order, no hole: ${l.map((t, i) => [Math.round(t), i ? Math.round(t - l[i - 1]) : 0]).filter((x) => x[1] <= 0 || x[1] >= 40).slice(0, 5)}`);
  assert.ok(told.length >= 3 && told.length <= 6 && P.built === told.length, `piece by piece: ${told.join(' | ')}, built ${P.built}`);
  assert.equal(P.got.length, got, 'the game got nothing twice at its end');
  // (no more of them once they're there; every step back is a picture)
  const n = P.built;
  for (let i = 1; i <= 30; i++) { const was = S().pos; key(P, 'Comma'); await soon(); assert.ok(S().film.view && !S().jumping && was - S().pos > 0 && was - S().pos < 30, `step ${i}: ${was} -> ${S().pos}`); }
  assert.equal(P.built, n);
  // (5 s back: a picture, and older ones again; play while they're made: on from the picture)
  key(P, 'ArrowLeft');
  const p3 = S().pos;
  assert.ok(S().film.view && !S().jumping, 'a picture');
  assert.ok(await until(() => S().film && S().film.older), 'older ones again');
  key(P, 'Space');
  assert.ok(await until(() => !S().jumping), 'the run ends');
  for (let i = 0; i < 20; i++) await P.run(8, 8);
  const c = S();
  assert.ok(!c.paused && !(c.film && (c.film.view || c.film.older)) && c.pos > p3 && c.pos < p3 + 1500, `plays from ${p3}: ${c.pos}, ${JSON.stringify(c.film)}`);
  assert.equal(c.errors, 0, JSON.stringify(P.said.filter((x) => x[0] === 'error')));
});

test('replay page: the rules of the classes the game makes while it runs (ksc-N) are copied for a kept HUD, each once, behind the sheet they came from; gone with the pictures', async () => {
  const part = (cls, kids = []) => ({ tagName: 'DIV', classList: cls, hasAttribute: () => false, setAttribute() {}, removeAttribute() {}, remove() {}, contains: () => false, style: {}, cloneNode() { return part(cls, kids); }, querySelectorAll: () => kids });
  const hud = [part(['BattleHudStyle-x', 'ksc-5'], [{ classList: ['ksc-7'] }])], css = [];
  const sheet = (id, rules) => ({ ownerNode: id == null ? null : { id, after(x) { css.push([id, x]); } }, cssRules: rules.map(([selectorText, body]) => ({ selectorText, cssText: `${selectorText}{${body}}` })) });
  const P = page(tape(LONG()), null, (w, d, X) => {
    X.hud = hud;
    filmed(w, d, X);
    d.styleSheets = [sheet('ksc-global-style_2', [['.ksc-5', 'top:0'], ['.ksc-9', 'top:9px'], ['.a .ksc-7:hover', 'left:0'], [undefined, '']]), sheet('other', [['.ksc-5', 'top:1px']]), sheet(null, []), sheet('ksc-global-style_3', [['.ksc-9 b', 'top:3px']])];
  });
  const S = () => P.window.__tkReplay();
  await connect(P); say(P, 1); P.draws();
  await P.run(2500, 8); for (let i = 0; i < 8; i++) { await new Promise((r) => setImmediate(r)); await P.run(8, 8); } await P.run(1000, 8);
  assert.ok(S().film && S().film.n > 20, JSON.stringify(S().film));
  assert.deepEqual(css.map(([id, x]) => [id, x.textContent]), [['ksc-global-style_2', '.ksc-5{top:0}\n.a .ksc-7:hover{left:0}\n']]);
  // (the HUD changes: only what's new)
  hud[0] = part(['ksc-5', 'ksc-9']);
  for (const f of P.watchers) f();
  await P.run(500, 8);
  assert.deepEqual(css.slice(1).map(([id, x]) => [id, x.textContent]), [['ksc-global-style_2', '.ksc-9{top:9px}\n'], ['ksc-global-style_3', '.ksc-9 b{top:3px}\n']]);
  assert.ok(css.every((x) => !x[1].gone));
  // (another view: the pictures go, their rules too)
  camNow(P);
  hit(P, 'keydown', { code: 'F2' });
  assert.equal(S().film, null);
  assert.ok(css.every((x) => x[1].gone), 'gone with the pictures');
  assert.equal(S().errors, 0, JSON.stringify(P.said.filter((x) => x[0] === 'error')));
});

test('replay previews keep independent HUD snapshots when only a flag blinks', async () => {
  const part = () => ({
    tagName: 'DIV', hasAttribute: () => false, count: 0, contains(el) { return el === this || el === this.child; },
    cloneNode() { this.count++; return { classList: [], querySelectorAll: () => [], removeAttribute() {} }; },
  });
  const game = part(), flag = part();
  game.child = {};
  const P = page(tape(LONG()), null, (w, d, state) => {
    state.hud = [game, flag];
    filmed(w, d, state);
  });
  await connect(P); say(P, 1); P.draws();
  await P.run(2500, 8);
  await new Promise(resolve => setImmediate(resolve));
  await P.run(300, 8);
  const change = async target => {
    for (const f of P.watchers) f([{ type: 'attributes', target }]);
    await P.run(50, 8);
  };
  assert.deepEqual([game.count, flag.count], [1, 1]);
  await change(flag); await change(flag);
  assert.deepEqual([game.count, flag.count], [1, 3]);
  await change(game.child);
  assert.deepEqual([game.count, flag.count], [2, 3]);
  assert.equal(P.window.__tkReplay().errors, 0);
});

test('replay page: a PC with little memory keeps less: by all of it and by what is free', () => {
  const of = (all, free) => page(tape(LONG()), null, (_w, _d, P) => { if (all) P.ram = { all: all * 2 ** 30, free: free * 2 ** 30 }; }).window.__tkReplay().room.of;
  assert.deepEqual([of(31, 14), of(15.4, 4), of(31, 2), of(7.4, 3), of(6, 1), of(3.8, 2), of(0)], [0, 0, 1, 1, 2, 2, 0]);
});

test('replay page: keeping pictures costs frames on a slow PC: no more of it; as slow without it, or fast enough: it stays', async () => {
  // (a frame takes `on` ms when a picture was kept in the one before it, else `without`)
  const off = async (on, without) => {
    const P = page(tape(LONG()), null, filmed);
    await connect(P); say(P, 1); P.draws();
    await P.run(2500, 8);
    for (let i = 0; i < 8; i++) { await new Promise((r) => setImmediate(r)); await P.run(8, 8); }
    for (let t = 0, ms = on; t < 10000; t += ms) { const n = P.encoded; await P.run(ms, ms); ms = P.encoded > n ? on : without; }
    const n = P.encoded, r = P.window.__tkReplay().room.off;
    await P.run(1000, on);
    return [r, P.encoded > n];
  };
  assert.deepEqual(await off(40, 25), [true, false]);
  assert.deepEqual(await off(40, 39), [false, true]);
  assert.deepEqual(await off(17, 13), [false, true]);
});

test('replay page: files, pictures and sounds are loaded and decoded once, each in its own copy; a failed one is asked again, no more than there is room for', async () => {
  const src = read('src/replay-page.js').replace(/\r\n/g, '\n'), a = src.indexOf('const FILES = {'), end = src.indexOf('// ----', a);
  assert.ok(a > 0 && end > a);
  const n = { get: 0, pic: 0, sound: 0 };
  let works = false;
  class Ctx { constructor(r) { this.sampleRate = r; } }
  Ctx.prototype.decodeAudioData = async function (buf) { n.sound++; structuredClone(buf, { transfer: [buf] }); return { length: 10, numberOfChannels: 2, id: n.sound }; };
  const window = {
    fetch: async (q, o) => { n.get++; return works ? new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/webp' } }) : new Response('', { status: 503 }); },
    createImageBitmap: async () => { n.pic++; return { width: 5, height: 5, id: n.pic, close() { this.id = 0; } }; },
    BaseAudioContext: Ctx,
  };
  const FILES = new Function('window', 'limits', `${src.slice(a, end)}return FILES;`)(window, { files: 1e6, decoded: 1e6 });
  const url = 'https://x/a.webp';
  assert.equal((await window.fetch(url)).status, 503);
  works = true;
  const one = await window.fetch(url), b1 = await one.arrayBuffer();
  new Uint8Array(b1)[0] = 9; // (the game's own copy)
  const two = await window.fetch(url), b2 = await two.arrayBuffer();
  assert.deepEqual([n.get, [...new Uint8Array(b2)], two.ok, two.url, two.headers.get('content-type')], [2, [1, 2, 3], true, url, 'image/webp']);
  await window.fetch(url, { method: 'GET' }); await window.fetch('blob:x');
  assert.equal(n.get, 4, 'with options, or no file: not touched');
  const pic = await window.createImageBitmap(await one.blob(), { premultiplyAlpha: 'none' });
  pic.close();
  const again = await window.createImageBitmap(await two.blob(), { premultiplyAlpha: 'none' });
  assert.ok(again === pic && pic.id === 1 && n.pic === 1, 'kept, although the game closed it');
  await window.createImageBitmap(await two.blob(), { premultiplyAlpha: 'default' });
  assert.equal(n.pic, 2, 'made in another way: another picture');
  const c = new Ctx(48000), bytes = (...l) => new Uint8Array(l).buffer;
  const s1 = await c.decodeAudioData(bytes(1, 2, 3));
  assert.equal(await new Promise((ok, bad) => { c.decodeAudioData(bytes(1, 2, 3), ok, bad); }), s1);
  assert.equal(n.sound, 1);
  await c.decodeAudioData(bytes(1, 2, 4)); await new Ctx(44100).decodeAudioData(bytes(1, 2, 3));
  assert.equal(n.sound, 3, 'another sound of the same length, another rate');
  FILES.made = 0;
  await c.decodeAudioData(bytes(7)); await c.decodeAudioData(bytes(7));
  assert.equal(n.sound, 5, 'no room: decoded each time');
});

test('replay page: a shader counts as made at once, whether its program works is still asked', () => {
  const asked = [];
  class GL { getShaderParameter(s, k) { asked.push(k); return 'the card\'s'; } getProgramParameter() { return 'the card\'s'; } }
  const src = read('src/replay-page.js').replace(/\r\n/g, '\n');
  const a = src.indexOf("for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {\n  const f = C && C.prototype.getShaderParameter;");
  assert.ok(a > 0);
  new Function('window', src.slice(a, src.indexOf('\n}\n', a) + 3))({ WebGL2RenderingContext: GL });
  const g = new GL();
  assert.equal(g.getShaderParameter({}, 0x8B81), true);
  assert.equal(g.getShaderParameter({}, 0x8B4F), 'the card\'s');
  assert.equal(g.getProgramParameter({}, 0x8B82), 'the card\'s');
  assert.deepEqual(asked, [0x8B4F]);
});

test('match history: drawn with one observer for the bins and no height read per row (3 s for 300 battles before)', () => {
  const src = read('src/page/180-match-history.js'), row = src.slice(src.indexOf('function historyRow('), src.indexOf('function histReveal('));
  assert.ok(row.length > 1000);
  assert.doesNotMatch(row.replace(/row\.addEventListener\('click'[\s\S]*?\n {2}\}\);/, ''), /offsetHeight|offsetWidth|getBoundingClientRect|new ResizeObserver|toLocale(Date|Time)String/);
  assert.equal(src.match(/new ResizeObserver/g).length, 1);
});

test('main.js: the open match history makes the newest replay ready; asked at the page\'s start, or with none there, nothing', async () => {
  const did = [], SCRIPT = /^main\.[0-9a-f]{6,20}\.js$/;
  const s = load('src/main.js', { expose: ['patchReports', 'replayFiles'], stubs: { './replay-window': { open: async () => '', close() {}, is: () => false, SCRIPT, prepare: () => did.push('page') },
    './replay-script': { keep: () => ({ code: async (n) => { did.push(n); } }) } } });
  const turn = async () => { s.flush(); await new Promise((r) => setTimeout(r, 5)); }, key = (n) => `2aaaaabafef60001-170000000000${n}`;
  try {
    s.send('tk:settings-set', s.page(1), { replayMode: 'always' }); // (nothing chosen = Manual: its files wait as .tkpending)
    await s.invoke('tk:replay-keys', s.page(1), true); await turn();
    assert.deepEqual(did, []);
    for (const [n, script] of [[1, 'main.00000001.js'], [2, 'main.00000002.js']]) {
      s.fns.patchReports.set(1, [{ script }]);
      s.send('tk:history-put', s.page(1), { key: key(n), start: n, map: 'Sandbox' });
      s.send('tk:replay-data', s.page(1), { key: key(n), first: true, over: true, at: 1, from: 1, end: 2, bytes: new Uint8Array(100) });
      fs.utimesSync(path.join(s.paths.userData, 'replays', `${key(n)}.tkreplay`), n, n);
    }
    assert.equal((await s.invoke('tk:replay-keys', s.page(1))).length, 2); await turn();
    assert.deepEqual(did, []);
    s.fns.replayFiles.read = () => { throw new Error('History must not decompress a battle to get its version'); };
    await s.invoke('tk:replay-keys', s.page(1), true); await turn();
    assert.deepEqual(did, ['page', 'main.00000002.js']);
  } finally { s.cleanup(); }
});

test('match history: searched by battle link: the whole link, its end, the id or a part of it; left battles too; something else finds nothing', () => {
  const { preloadFns } = require('./preload-fns.js');
  const { histQuery, histFound } = preloadFns(['histQuery', 'histFound']);
  const id = '2aaaaabafef65a67';
  for (const s of [`https://tankionline.com/play/#/battle=${id}`, `#/battle=${id}`, `  ${id} `, id.toUpperCase(), `https://tankionline.com/play/#/battle=${id}&x=1`]) assert.equal(histQuery(s), id, s);
  for (const s of ['', '  ', null, '#/battle=']) assert.equal(histQuery(s), null, String(s)); // (nothing asked for: the whole list)
  for (const s of ['zzz', 'https://tankionline.com/', 'Sandbox']) assert.equal(histQuery(s), '', s);
  assert.equal(histQuery('0000000000abcdef'), 'abcdef'); // (the history's ids have no zeros in front)
  const e = { id, key: `${id}-1796660374773` };
  assert.ok(histFound(e, id) && histFound(e, '65a67') && histFound({ key: e.key }, id));
  assert.ok(!histFound(e, '') && !histFound(e, '1234') && !histFound({ key: e.key }, '96660'), 'the time in the key is no id');
});

test('replay page: no two top-level functions with one name (the later one would silently replace the other, as the zoom\'s setView once did the views\')', () => {
  const names = [...read('src/replay-page.js').matchAll(/^(?:async )?function ([\w$]+)/gm)].map((m) => m[1]);
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
});

// the manager (stage 6) in the replay: Autoplay at the end, Repeat, R, the bar left of the panel (the panel itself: replay-shelf.test.js)
const SHELF_IDS = ['a', 'b', 'c', 'd'].map((x, i) => `2aaaaabafef6000${x}-170000000000${i}`);
const shelfCard = (id, o = {}) => ({ id, battle: id, bid: id.split('-')[0], size: 1, at: 1, origin: 'own', start: 1.7e12, len: 3000, map: 'Sandbox', mode: 'CTF', type: '', people: 0, teams: null, result: '', players: [], script: 'main.01e07fd1.js', fav: false, note: '', pic: '', why: '', round: 0, ...o });
/** A short replay (over at ~3.3 s) playing SHELF_IDS[0], the manager's switches sw; bad: the ones the window can't open (their reason). */
async function shelfPage(sw, bad = {}) {
  const P = page(tape([...START, inn(3000, [9])]), null, (w, d, p) => {
    filmed(w, d, p);
    p.T = { id: SHELF_IDS[0], shelf: { open: false, group: 'all', ...sw }, carry: { speed: 1 } };
    p.answer = (ch, id) => (ch === 'tk:rp-list' ? { cards: SHELF_IDS.map((x) => shelfCard(x)), limit: 1e9 } : ch === 'tk:rp-open' ? bad[id] || '' : undefined);
  });
  for (const f of P.watchers) f(); // (the page is there: the bar and the panel are built)
  await connect(P);
  say(P, 1);
  await P.run(200);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); // (the list)
  return P;
}
const opened = (P) => (P.asked || []).filter((a) => a[0] === 'tk:rp-open').map((a) => a[1]);

test('battle bookmarks use the playable round offset once, jump exactly and stay visible when following another tank', async () => {
  const t = tape([...START, cam(1400, 50, 0.6), inn(24000, [9])], { start: 1000, from: 4100 });
  assert.equal(t.from, 3100);
  const point = { at: 4800, note: 'Bookmark 19', end: 0, relative: true };
  const P = page(t, null, (w, d, p) => {
    followed(w, d, p);
    p.T = { id: SHELF_IDS[0], moments: { from: t.from }, startAt: point, watch: { from: 0, items: [
      point, { at: 14500, end: 0, note: 'Defence' }, { at: 16000, end: 18000, note: 'Clip' },
    ] } };
    p.answer = ch => ch === 'tk:rp-list' ? { cards: [] } : true;
  });
  for (const f of P.watchers) f();
  await connect(P);
  say(P, 1);
  const R = P.window.__tkReplay;
  await P.run(1500, 8);
  const labels = () => R.marks().map(m => [m.t, R.groupText(m)]);
  assert.deepEqual(labels(), [[7900, 'Bookmark 19'], [14500, 'Defence']]);
  assert.ok(R().pos >= 7900 && R().pos <= 9400, `saved jump at ${R().pos}`);
  R.follow({ id: '2,7', name: 'Anna' });
  assert.deepEqual(labels(), [[7900, 'Bookmark 19'], [14500, 'Defence']]);
  hit(P, 'keydown', { code: 'ArrowDown' });
  await P.run(400, 8);
  assert.ok(R().pos >= 14500 && R().pos < 15000, `marker jump at ${R().pos}`);
  R.setMark('bookmark', false);
  assert.deepEqual(labels(), []);
});

test('saved clip playback follows switches and interpolates free flight until a manual camera change', async () => {
  const camera = [{ at: 1500, id: '2,7', high: .3 }, { at: 3500, eye: [0, 100, 550, -.3, 0] },
    { at: 3600, eye: [100, 100, 550, -.3, 0] }, { at: 4500, id: '' }, { at: 6000, id: '3,7' }];
  const P = page(tape([...START, inn(11000, [9])]), null, (w, d, p) => {
    followed(w, d, p);
    p.T = { id: SHELF_IDS[0], moments: {}, startAt: { at: 1500, end: 7500, camera } };
    p.answer = ch => ch === 'tk:rp-list' ? { cards: [] } : true;
  });
  for (const f of P.watchers) f();
  await connect(P);
  say(P, 1);
  const state = P.window.__tkReplay;
  await P.run(1500, 8);
  assert.equal(state().who, '2,7');
  await P.run(3550 - state().pos, 5);
  assert.equal(state().eyes, 2);
  assert.ok(Math.abs(state().spot.p[0] - 50) < 10);
  await P.run(1200, 8);
  assert.equal(state().eyes, 1);
  assert.equal(state().who, null);
  state.follow({ id: '4,7', name: 'bert' });
  await P.run(1600, 8);
  assert.equal(state().who, '4,7');
  await P.run(1600, 8);
  assert.ok(state().paused);
  assert.equal(state().errors, 0);
});

test('flag journey playback hands the camera to the new carrier without a seek, then stops', async () => {
  const P = page(tape([...START, inn(11000, [9])]), null, (w, d, p) => {
    filmed(w, d, p);
    p.T = { id: SHELF_IDS[0], moments: {}, startAt: { at: 1500, end: 7500, id: '1,7', changes: [{ at: 4500, id: '2,7' }] } };
    p.answer = ch => ch === 'tk:rp-list' ? { cards: [] } : true;
  });
  for (const f of P.watchers) f();
  await connect(P);
  say(P, 1);
  const state = P.window.__tkReplay;
  await P.run(1500, 8);
  assert.equal(state().who, '1,7');
  await P.run(3000, 8);
  assert.equal(state().who, '2,7');
  assert.equal(state().jumping, false);
  await P.run(4000, 8);
  assert.equal(state().paused, true);
  assert.equal(state().errors, 0);
});

test('replay page: Autoplay: at the end the next one with a 5 s countdown, then it opens; Esc: a quiet button, Enter plays it now; one that can\'t be opened: the one after it', async () => {
  const P = await shelfPage({ auto: true }), R = P.window.__tkReplay;
  await P.run(1500, 8);
  assert.equal(R().over, false);
  assert.deepEqual(P.sends.filter((x) => x[0] === 'tk:rp-ready'), [['tk:rp-ready', SHELF_IDS[1]]], 'its game script made ready in the last 30 s, once');
  await P.run(800, 8);
  assert.equal(R().over, true);
  assert.deepEqual(R.nextUp(), { id: SHELF_IDS[1], left: R.nextUp().left, run: true });
  await P.run(3000, 8);
  assert.ok(R.nextUp().left > 1500 && R.nextUp().left < 2200, `counts down: ${R.nextUp().left}`);
  assert.deepEqual(opened(P), []);
  await P.run(2200, 8);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(opened(P), [SHELF_IDS[1]], 'after 5 s');
  // Esc: no countdown, the button stays; Enter: now
  const Q = await shelfPage({ auto: true }), RQ = Q.window.__tkReplay;
  await Q.run(2300, 8);
  assert.equal(RQ.nextUp().run, true);
  await press(Q, 'Escape', 8);
  assert.equal(RQ.nextUp().run, false);
  await Q.run(6000, 8);
  assert.deepEqual(opened(Q), [], 'waits');
  await press(Q, 'Enter', 8);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(opened(Q), [SHELF_IDS[1]]);
  // the next one can't be opened: the one after it
  const B = await shelfPage({ auto: true }, { [SHELF_IDS[1]]: 'This replay is from an older version of the game' }), RB = B.window.__tkReplay;
  await B.run(2300, 8);
  RB.goNext();
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(opened(B), [SHELF_IDS[1], SHELF_IDS[2]]);
  assert.equal(RB.shelf().failed(SHELF_IDS[1]), true);
});

test('replay page: Repeat: from its start at once at the end (over Autoplay); without Autoplay or Repeat nothing happens at the end', async () => {
  const P = await shelfPage({ auto: true, repeat: true }), R = P.window.__tkReplay;
  await P.run(2300, 8);
  for (let i = 0; i < 60 && (R().over || R().jumping); i++) { await new Promise((r) => setImmediate(r)); await P.run(8, 8); }
  assert.equal(R().over, false, 'from the start again');
  assert.ok(R().pos < 1500, `at ${R().pos}`);
  assert.equal(R.nextUp(), null);
  const Q = await shelfPage({}), RQ = Q.window.__tkReplay;
  await Q.run(2300, 8);
  assert.equal(RQ().over, true);
  assert.equal(RQ.nextUp(), null);
  await Q.run(6000, 8);
  assert.deepEqual(opened(Q), []);
});

test('replay page: R opens and closes the panel; the bar fits in left of it (the replay itself is never resized)', async () => {
  const P = await shelfPage({}), R = P.window.__tkReplay, s = R.shelf();
  assert.equal(s.isOpen(), false);
  await press(P, 'KeyR', 8);
  assert.equal(s.isOpen(), true);
  assert.ok(P.said.some((x) => x[0] === 'shelf' && JSON.parse(x[1]).open === true), 'kept');
  const host = R.bar().host, props = {};
  host.style.setProperty = (k, v) => { props[k] = v; };
  P.window.innerWidth = 1600;
  s.host.getBoundingClientRect = () => ({ left: 1220, width: 380, top: 0, height: 900 });
  await P.run(50, 8);
  assert.equal(host.style.right, '380px');
  assert.equal(props['--room'], '1220px');
  P.window.innerWidth = 800;
  s.host.getBoundingClientRect = () => ({ left: 420, width: 380, top: 0, height: 500 });
  await P.run(50, 8);
  assert.equal(props['--room'], '420px', 'resizing with the manager fixed still resizes the timeline');
  P.window.innerWidth = 1600;
  s.host.getBoundingClientRect = () => ({ left: 1400, width: 380, top: 0, height: 900 }); // (sliding out)
  await P.run(50, 8);
  assert.equal(host.style.right, '200px');
  await press(P, 'KeyR', 8);
  assert.equal(s.isOpen(), false);
});
