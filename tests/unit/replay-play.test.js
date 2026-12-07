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
const { tape, frame, OWN, SHOTS, FIRE: RAIL, SHAFT, SCOPE } = require('../../src/replay-tape.js');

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
  const list = [...START, out(1500, bytes(SPACE, LOADED, [0, 0, 0, 7]), 1, [0]), out(2000, bytes(TANK, MOVE, [9, 9, 9, 9, 8, 8], 'aabbcc'), 2, [0b11000000]),
    out(2100, bytes(GUN, CHARGE, [9, 9, 9, 9])), out(2200, bytes(GUN, '1111111111111111', [9, 9, 9, 9])), inn(3000, [6])];
  const t = tape(list), s = steps(t);
  assert.deepEqual(s.map((x) => [x.ms, x.kind]), [[10, 0], [1000, 0], [1500, 1], [2000, 0], [2100, 0], [3000, 0]]);
  assert.deepEqual([...t.space], [...bytes(SPACE)]);
  assert.deepEqual([...s[2].b], [0, 0, 0, 7]);
  const move = unframe(s[3].b);
  assert.equal(move.data.toString('hex'), `${TANK}513e03aef8d44344aabbcc`, 'without its time');
  assert.equal(move.map[0] & 0b11100000, 0b01100000, 'a 0 in front of its bits');
  assert.equal(unframe(s[4].b).data.toString('hex'), `${GUN}1db76ecf1c560691${TANK}`, 'the shooter is the own tank');
  assert.ok(!Buffer.from(t.bytes).includes(Buffer.alloc(8, 0x11)));
  assert.equal(t.end, 3000);
});

test('tape: an own shot: hit point, targets and their hit points, nothing behind them; one that doesn\'t fit its length is left out', () => {
  const point = Buffer.alloc(12, 1), hit = Buffer.alloc(12, 2), move = out(1200, bytes(TANK, MOVE, Buffer.alloc(10)));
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
  const move = out(1200, bytes(TANK, MOVE, Buffer.alloc(10)));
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
  const move = out(1200, bytes(TANK, MOVE, Buffer.alloc(10))), point = Buffer.alloc(12, 1), hit = Buffer.alloc(12, 2);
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
  const move = out(1200, bytes(TANK, MOVE, Buffer.alloc(10)));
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
  const gone = [...Object.entries(OWN).flatMap(([a, b]) => [a, b[0]]), ...Object.entries(SHOTS).flatMap(([a, b]) => [a, b[0]]), ...RAIL, ...Object.values(SHAFT), ...Object.entries(SCOPE).flat()]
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

/** src/replay-page.js with a made-up window; run(ms) lets the time go by. */
function page(t, client = null, more = null) {
  const P = { now: 0, jobs: [], said: [], sent: [], hears: {}, got: [] };
  const performance = { now: () => P.now, timeOrigin: 1.7e12 };
  let raf = null;
  const store = { old: 'login' };
  const window = { setTimeout: (f, ms) => { P.jobs.push({ at: P.now + (ms || 0), f }); return 1; }, requestAnimationFrame: (f) => { raf = f; return 1; }, addEventListener: (n, f) => { (P.hears[n] = P.hears[n] || []).push(f); }, __tkVec: ['x', 'y', 'z'] };
  const localStorage = { clear: () => { for (const k of Object.keys(store)) delete store[k]; }, setItem: (k, v) => { store[k] = v; } };
  class MutationObserver { observe() {} disconnect() {} takeRecords() { return []; } }
  const ipcRenderer = { sendSync: (ch) => (ch === 'tk:rp-tape' ? { tape: t, ram: P.ram, game: { 'settings.graphics.fog': 'false' }, client } : null), send: (ch, ...a) => { P.sent.push(ch); P.said.push(a); }, invoke: async (ch, ...a) => { P.sent.push(ch); return a[0]; } };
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
      if (raf) { const f = raf; raf = null; f(P.now); }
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
  await P.run(6000);
  assert.equal(P.got.length, 2, 'stands at the recorded "loaded"');
  say(P, 2);
  await P.run(2500);
  assert.deepEqual(P.got.slice(2).map((x) => x[1]), ['06', '07']);
  assert.ok(Math.abs(P.got[3][0] - 2000) < 12, `at ${P.got[3][0]}`);
  assert.ok(P.window.__tkReplay().over, 'the end');
  assert.deepEqual(P.said.map((x) => x.join(' ')), ['playing ', 'sound on', 'sound off', 'over 0 errors']);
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
  const t = tape([...LONG(), out(39500, bytes(TANK, MOVE, Buffer.alloc(40)))]), l = steps(t).map((x, i) => [x.b.subarray(3).toString('hex'), t.light[i]]);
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

test('replay page: the speed slider: 1x in the middle, 0.1x and 2x at its ends, there and back', async () => {
  const { speedOf, placeOf } = page(tape(START)).window.__tkReplay;
  assert.deepEqual([0, 0.25, 0.48, 0.5, 0.52, 0.75, 1].map(speedOf), [0.1, 0.55, 1, 1, 1, 1.5, 2]);
  for (const x of [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2]) assert.equal(speedOf(placeOf(x)), x);
  const P = page(tape(LONG()));
  await connect(P); say(P, 1);
  await P.run(3000);
  P.window.__tkReplay.setSpeed(0.5);
  const a = P.window.__tkReplay().pos;
  await P.run(2000);
  assert.ok(Math.abs(P.window.__tkReplay().pos - a - 1000) < 10);
  assert.equal(P.said.at(-1).join(' '), 'sound off', 'slow: no sound');
});

test('replay page: keys and clicks don\'t reach the game, but for Tab', () => {
  const P = page(tape(START));
  const hit = (type, code) => { let gone = false; for (const f of P.hears[type]) f({ type, code, cancelable: true, preventDefault() {}, stopImmediatePropagation() { gone = true; } }); return gone; };
  assert.ok(hit('keydown', 'KeyW') && hit('keydown', 'Enter') && hit('mousedown') && hit('wheel') && hit('contextmenu'));
  assert.ok(!hit('keydown', 'Tab') && !hit('keyup', 'Tab'));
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
  assert.ok(r.code.includes('window.__tkHud.cam(') && r.code.includes('window.__tkVec='));
  const game = patcher.applyPatches(code).code;
  assert.ok(r.hud, 'with the client\'s patches: the player\'s HUD');
  assert.ok(Math.abs(r.code.length - game.length) < 12000, `small changes: ${r.code.length - game.length}`);
  assert.ok(!r.code.includes('__tkHud.rec'), 'a replay isn\'t recorded');
  assert.equal(r.code.split('(window.__tkRpAlfa?').length - 1, 15, 'the recorder\'s team in every place of it');
  assert.equal(r.code.split('&&!window.__tkRpMe').length - 1, 1, 'a player to Tab and the kill feed');
  assert.equal(r.code.split('||window.__tkRpSkip&&window.__tkRpSkip())return ').length - 1, 1, 'nothing is drawn in a jump');
  assert.equal(r.code.split('("ReplayTank")||t.').length - 1, 1, 'the own tank has no name plate, not an empty one either (its effect icons flew around)');
  assert.ok(r.code.includes(';(window.__tkRpAgain||!(') && r.code.split('window.__tkRpAgain?0:').length === 2, 'a jump back leaves the battle from every screen, the results too (else: a white screen)');
  for (const x of ['recReload', 'recAim', 'recDot']) assert.ok(!r.code.includes(x) && game.includes(`window.__tkHud.${x}(`), x);
  for (const x of ['ReplayTank', '__tkRp', 'tkOwn', 'tkTold', 'tkMost', '__tkHud.reload']) assert.ok(!game.includes(x), `${x} only in a replay`);
  const ids = patcher.ALL_PATCHES().map((p) => p.id);
  assert.deepEqual(ids.filter((id) => /^replay(?!Rec$)/.test(id)), []);
  // (a second copy of a place: nothing is guessed)
  const twice = code + code;
  assert.deepEqual(patcher.REPLAY_PATCHES.filter((p) => { try { return (p.apply(twice) || {}).code; } catch { return false; } }).map((p) => p.id), []);
  assert.deepEqual(patcher.replayScript('').failed, ['endCamera', 'replayWatch', 'replayTank', 'replayPrefs', 'replayMe', 'replayTeam', 'replayBars', 'replayScore', 'replayHud', 'replayParts', 'replayDot', 'replayScope', 'replayNoUser', 'replayStay', 'replayDraw', 'replayAgain']);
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
  let sign = 'a';
  const fresh = () => keep({ dir: () => dir, sign: () => sign, log: (...x) => said.push(x.join(' ')), make: async (n) => { made.push(n); if (n === 'gone') throw Object.assign(new Error('HTTP 404'), { gone: true }); return `code of ${n} – ä\n`; } });
  const has = async (f) => { for (let i = 0; i < 200 && !fs.existsSync(path.join(dir, f)); i++) await new Promise((r) => setTimeout(r, 5)); };
  try {
    const k = fresh(), [x, y] = await Promise.all([k.code('m1'), k.code('m1')]);
    assert.equal(x, 'code of m1 – ä\n'); assert.equal(y, x); assert.deepEqual(made, ['m1'], 'asked twice, made once');
    await has('m1.a');
    assert.equal(await fresh().code('m1'), x, 'the next start'); assert.equal(made.length, 1);
    // cut off, emptied, one letter changed
    const whole = fs.readFileSync(path.join(dir, 'm1.a'));
    for (const bad of [whole.subarray(0, 50), Buffer.alloc(0), Buffer.alloc(whole.length), Buffer.concat([whole.subarray(0, 45), Buffer.from('X'), whole.subarray(46)])]) {
      fs.writeFileSync(path.join(dir, 'm1.a'), bad);
      const n = made.length;
      assert.equal(await fresh().code('m1'), x); assert.equal(made.length, n + 1);
      for (let i = 0; i < 200 && !fs.readFileSync(path.join(dir, 'm1.a')).equals(whole); i++) await new Promise((r) => setTimeout(r, 5));
    }
    sign = 'b';
    await fresh().code('m1'); assert.equal(made.length, 6, 'another patcher'); await has('m1.b');
    await fresh().code('m2'); await has('m2.b');
    for (let i = 0; i < 200 && fs.readdirSync(dir).length > 2; i++) await new Promise((r) => setTimeout(r, 5));
    assert.equal(fs.readdirSync(dir).length, 2); assert.ok(fs.existsSync(path.join(dir, 'm2.b')));
    // gone on the server: said, and tried again the next time
    const g = fresh();
    for (let i = 0; i < 2; i++) await assert.rejects(g.code('gone'), (e) => e.gone);
    assert.equal(made.filter((n) => n === 'gone').length, 2);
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
  const el = () => ({ style: {}, children: [], setAttribute() {}, hasAttribute: () => false, toggleAttribute() {}, append() {}, remove() {}, getContext: () => ({ drawImage: (p) => { P.shown = p.t; } }), attachShadow: () => el(), querySelector: () => el(), after(x) { P.over = x; } });
  const canvas = Object.assign(el(), { tagName: 'CANVAS', width: 640, height: 360, isConnected: false, parentElement: { children: [] } });
  Object.assign(d, { querySelector: (s) => (/canvasContainer canvas/.test(s) ? canvas : null), querySelectorAll: () => [], getAnimations: () => [], createElement: el, body: {}, documentElement: el() });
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
}
test('replay page: paused, the last seconds are there as pictures: back and on at once, playing goes on through them; a gap, further back, an encoder that doesn\'t answer: a jump', async () => {
  const P = page(tape(LONG()), null, filmed);
  const S = () => P.window.__tkReplay(), soon = async () => { for (let i = 0; i < 8; i++) { await new Promise((r) => setImmediate(r)); await P.run(8, 8); } };
  await connect(P);
  say(P, 1);
  P.draws();
  await P.run(2500, 8); await soon(); await P.run(14000, 8);
  assert.ok(S().film && S().film.to - S().film.from <= 10050 && S().film.to - S().film.from > 9000, `the last 10 s: ${JSON.stringify([S(), P.said.slice(-3)])}`);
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
  const src = read('src/replay-page.js'), a = src.indexOf("for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {\n  const f = C && C.prototype.getShaderParameter;");
  assert.ok(a > 0);
  new Function('window', src.slice(a, src.indexOf('\n}\n', a) + 3))({ WebGL2RenderingContext: GL });
  const g = new GL();
  assert.equal(g.getShaderParameter({}, 0x8B81), true);
  assert.equal(g.getShaderParameter({}, 0x8B4F), 'the card\'s');
  assert.equal(g.getProgramParameter({}, 0x8B82), 'the card\'s');
  assert.deepEqual(asked, [0x8B4F]);
});

test('match history: drawn with one observer for the bins and no height read per row (3 s for 300 battles before)', () => {
  const src = read('src/page/180-match-history.js'), row = src.slice(src.indexOf('function historyRow(e)'), src.indexOf('function histReveal('));
  assert.ok(row.length > 1000);
  assert.doesNotMatch(row.replace(/row\.addEventListener\('click'[\s\S]*?\n {2}\}\);/, ''), /offsetHeight|offsetWidth|getBoundingClientRect|new ResizeObserver|toLocale(Date|Time)String/);
  assert.equal(src.match(/new ResizeObserver/g).length, 1);
});

test('main.js: the open match history makes the newest replay ready; asked at the page\'s start, or with none there, nothing', async () => {
  const did = [], SCRIPT = /^main\.[0-9a-f]{6,20}\.js$/;
  const s = load('src/main.js', { expose: ['patchReports'], stubs: { './replay-window': { open: async () => '', close() {}, is: () => false, SCRIPT, prepare: () => did.push('page') },
    './replay-script': { keep: () => ({ code: async (n) => { did.push(n); } }) } } });
  const turn = async () => { s.flush(); await new Promise((r) => setTimeout(r, 5)); }, key = (n) => `2aaaaabafef60001-170000000000${n}`;
  try {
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
