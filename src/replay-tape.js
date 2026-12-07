'use strict';

/**
 * A replay file's records (replays.js) -> what the replay window plays (0.3.1, stage 2 of notes/replay.md): the battle's packets as the server would
 * send them, ready to hand to the game, the recorded camera, and when to start. Everything is copied into a few arrays (one message to the window).
 *
 * - What came in goes back in as it was.
 * - The recorder's own tank: the server never sent it back to him, so what his client sent becomes what everybody else was sent (OWN, ownShot).
 *   His shots: most turrets (SHOTS). The recording has all of them, so files made now gain the others later.
 * - His tank's way: as it was drawn for him (20 times a second). A file without that (the very first ones): worked out from what his client sent (ownWay).
 * - "Loaded" (the game's answer once a player's parts are there): the tape waits there until the replay's game has said the same.
 */

const ID = (b, at) => b.subarray(at, at + 8).toString('hex');
const hex = (s) => Buffer.from(s, 'hex');
const LOADED = '19368b1c6aca5814';
const MOVE = '44eb92059fda7def';
// (sent -> received: the method, bytes left out in front: the client's time, for two of them a number after it)
const OWN = {
  [MOVE]: ['513e03aef8d44344', 6], '711e4f0028314036': ['1b097f994d858f42', 6], '7e58df31d0eab62d': ['7c8ee3ef8df4715b', 6],
  '6852c2c4158e67ff': ['6e9c40477fdfadcc', 4], '1e6f085027515223': ['0bde1279d5073770', 4],
};
const FIRE = ['1ab8318fd78220d7', '0537d624f028b5c6']; // (Railgun)
/*
 * Shaft: a shot, a shot through the scope -> both the same for the others; the scope on, off. What the others never get, but the recorder's view needs (steps of
 * kind 2, patch replayScope): the scope is being opened, shot through it.
 * The server adds how hard a tank was hit, the file doesn't have it. Only "harder than a normal shot" (2 with his values, aimed 6.5) matters: the game divides what's above by
 * Shaft's 1000 energy again, so the hardest hit pushes 0.2 % more than the weakest. 0 = normal, 20 = aimed. Walls don't use it.
 */
const SHAFT = { shot: '3f341b2812ac05c8', aimed: '27ae0f49337130df', fire: '728f5db695375bde', open: '16ed8d11c1f33370' };
const SCOPE = { '6e5387415410e579': '2c2ec5148efdd8ac', '2ac3e1088edd6256': '0eb973b3fa9781b3' };
/*
 * What else a turret sends and the others get as the same thing (out of the game's script: both sides' arguments and what they do): sent -> received, how long
 * its arguments are, how many bytes in front go (4 = the client's time), true = the shooter comes first instead. Another length: left out, nothing is guessed.
 * Hits aren't in here: the others' games let the shot fly on their own. Not in here at all (the server adds something of its own): Hammer, Isida,
 * Tesla, Magnum, a rocket without a target (Striker, Scorpion), Gauss' aimed hit, Terminator's shot.
 */
const SHOTS = {
  '2c8a39b5487ff264': ['1db76ecf1c560691', 4, 4, true], '6ac771ac1b3d5f9b': ['114630e913eae172', 4, 4, true], // Railgun: charging, nothing shot
  '4c1dc500ead589a3': ['311412f414f11500', 21, 4, true], '154e2c7b172b8dd5': ['4cd69e23cc96e078', 5, 4, true], // Twins: shot, shot into a wall it stands at
  '60baac4c54ea37e9': ['42d9e697a0608ef4', 21, 4, true], '06e64bd51d02e3c9': ['1a234bf188319504', 5, 4, true], // Tsunami
  '09781c9a2d4c7a6d': ['0ab9e5f6e93da710', 20, 4, true], '101abde54d066c3b': ['2c0366276d755778', 4, 4, true], // Smoky
  '21c406678fe549eb': ['655dd7af94bf24ce', 20, 4, true], '461cb01d418cc307': ['7a4e71195c92c07a', 4, 4, true], // Thunder
  '50e02b9f1b794277': ['7602d61bbcfe2826', 14, 4, true], '55679c9ae565be05': ['57a8438d307deb12', 4, 4, true], // Ricochet
  '16e507e432651f68': ['2d4df0aef9b9bd25', 14, 8, true], '71c5ac519f2d45ab': ['2f829aa0a2980033', 4, 4, false], '4ee91b79253ac0fb': ['01885791a955137d', 4, 4, false], // Vulcan: shot, on, off
  '02297625a12bbd61': ['239651f74327d66c', 4, 4, false], '2c64e67ecfe41527': ['071c2ee799a9b9fc', 4, 4, false], // Firebird: on, off
  '19aa4ac6fac065df': ['5ff09c2b0d9ed1ac', 4, 4, false], '2549f23fbfb97619': ['6e731dcfbf72e2c4', 4, 4, false], // Freeze: on, off
  '29588efccc71957f': ['629c95969550460e', 20, 4, false], '6e3cb61a4cf3fb65': ['00f67a35e4206b18', 4, 4, false], // Gauss: shot, into a wall, aiming on, off
  '5b2dd5cf1207e0c8': ['629793951a51e6b0', 4, 4, false], '088120e2db7fb0b4': ['0d995dc17ca0892c', 4, 4, false],
  '451f596010ba67c6': ['02e4c2c43d142f3e', 20, 4, false], '6681e66fbef14a82': ['795d62e4ba8126fa', 4, 4, false], // Scorpion: shot, into a wall, launcher open, closed
  '5e8a3a7cdfaa5184': ['3f652478a34fe504', 4, 4, false], '5e8a3a7cdfad9a8c': ['3f652478a34c9bfc', 4, 4, false],
  '546f35f23dc0a0fd': ['249b503fec732a2f', 5, 4, false], '74ec3a67aceb8aa3': ['7509fffa73231ec5', 33, 4, false], // rockets: into a wall, to a place
};

/** A packet as the server sends it (length, optional map, data; not zipped). */
function frame(bits, map, data) {
  const b = (i) => (i < map.length ? map[i] : 0);
  const next = (i) => ((b(i) >> 3) + (b(i - 1) << 5)) & 255;
  let m;
  if (bits <= 5) m = [b(0) >> 3];
  else if (bits <= 13) m = [(b(0) >> 3) + 32, next(1)];
  else if (bits <= 21) m = [(b(0) >> 3) + 64, next(1), next(2)];
  else if (bits <= 29) m = [(b(0) >> 3) + 96, next(1), next(2), next(3)];
  else { const n = (bits + 7) >> 3; m = [...(n < 64 ? [128 + n] : [192 + (n >> 16), (n >> 8) & 255, n & 255]), ...map.subarray(0, n)]; }
  const size = m.length + data.length;
  const head = size < 16384 ? [size >> 8, size & 255] : [(size >>> 24) | 128, (size >> 16) & 255, (size >> 8) & 255, size & 255];
  return Buffer.concat([Buffer.from(head), Buffer.from(m), data]);
}

/** One of the own tank's messages as the others got it: [bits, map, data], or null (nothing for them, or not known yet). */
function ownMessage(x, me) {
  if (x.data.length < 16) return null;
  const method = ID(x.data, 8), obj = x.data.subarray(0, 8);
  if (OWN[method]) {
    if (x.data.length < 20) return null;
    const [to, cut] = OWN[method];
    // (a 0 bit in front of its optional map: object and method are written out, not an alias)
    const bits = 1 + x.bits, map = Buffer.alloc((bits + 7) >> 3);
    for (let i = 0; i < x.bits; i++) if (x.map[i >> 3] & (128 >> (i & 7))) map[(i + 1) >> 3] |= 128 >> ((i + 1) & 7);
    return [bits, map, Buffer.concat([obj, hex(to), x.data.subarray(16 + cut)])];
  }
  if (!me) return null;
  const s = SHOTS[method];
  if (s) return x.bits === 0 && x.data.length === 16 + s[1] ? [1, Buffer.from([0]), Buffer.concat([obj, hex(s[0]), ...(s[3] ? [me] : []), x.data.subarray(16 + s[2])])] : null;
  if (SCOPE[method]) return x.bits === 0 && x.data.length === 16 ? [1, Buffer.from([0]), Buffer.concat([obj, hex(SCOPE[method]), me])] : null;
  if (method === SHAFT.shot || method === SHAFT.aimed) {
    // the hit point on the map, the tank hit, the point on it (a set bit = not there), then what was for the server only
    if (x.bits !== 5 || !x.map.length || x.data.length < 20) return null;
    const no = [0, 1, 2].map((i) => !!(x.map[0] & (128 >> i))), n = 20 + (no[0] ? 0 : 12) + (no[1] ? 0 : 8) + (no[2] ? 0 : 12);
    if (x.data.length < n + 2) return null;
    const hard = Buffer.alloc(4);
    if (method === SHAFT.aimed) hard.writeFloatBE(20);
    return [4, Buffer.from([(x.map[0] & 224) >> 1]), Buffer.concat([obj, hex(SHAFT.fire), me, x.data.subarray(20, n), hard])];
  }
  if (method !== FIRE[0] || !x.map.length || x.data.length < 20) return null;
  // the hit point on the map, the tanks hit, the hit points on them (a set bit = not there); what follows was for the server only
  const a = x.data.subarray(20), no = [0, 1, 2].map((i) => !!(x.map[0] & (128 >> i)));
  let n = 0;
  if (!no[0]) n += 12;
  if (!no[1]) n += 1 + a[n] * 8;
  if (!no[2]) n += 1 + a[n] * 12;
  if (!(n <= a.length)) return null;
  return [4, Buffer.from([(no[0] ? 64 : 0) | (no[1] ? 32 : 0) | (no[2] ? 16 : 0)]), Buffer.concat([obj, hex(FIRE[1]), me, a.subarray(0, n)])];
}

/** A sent place (the last 23 bytes): x y z in quarter units (19 bits each), its three angles and its speed per second (13 bits each). */
function placeOf(data) {
  const b = data.subarray(data.length - 23);
  let p = 0;
  const bits = (n) => { let v = 0; for (let i = 0; i < n; i++, p++) v = v * 2 + ((b[p >> 3] >> (7 - (p & 7))) & 1); return v; };
  const three = (n, by) => [0, 1, 2].map(() => (bits(n) - 2 ** (n - 1)) * by);
  return { pos: three(19, 0.25), rot: three(13, 0.0007669904), vel: three(13, 1) };
}
/** The game's order: around x, then y, then z -> w x y z. */
function quatOf([x, y, z]) {
  const [a, b, c] = [x, y, z].map((v) => Math.cos(v / 2)), [s, t, u] = [x, y, z].map((v) => Math.sin(v / 2));
  return [a * b * c + s * t * u, s * b * c - a * t * u, a * t * c + s * b * u, a * b * u - s * t * c];
}
/**
 * The own tank's way out of what was sent: its place and speed about 3 times a second while driving. The others' games can only guess on from each one
 * and correct themselves at the next; here the next one is known: a curve through both, 20 points a second. -> [[ms, x y z, w x y z, turret]] (NaN: the game's own)
 */
function ownWay(list) {
  const l = list.filter((x) => x.kind === 1 && x.data.length >= 43 && ID(x.data, 8) === MOVE).map((x) => ({ ms: x.ms, ...placeOf(x.data) })), out = [];
  let last = null;
  const put = (ms, pos, q) => { if (last && q.reduce((s, v, i) => s + v * last[i], 0) < 0) q = q.map((v) => -v); const n = Math.hypot(...q) || 1; last = q.map((v) => v / n); out.push([ms, ...pos, ...last, NaN, NaN]); };
  l.forEach((a, i) => {
    const b = l[i + 1], q = quatOf(a.rot);
    put(a.ms, a.pos, q);
    const h = b ? b.ms - a.ms : 0;
    // (every 2 s: standing. Much farther than it can drive: put somewhere else)
    if (h < 60 || h > 600 || Math.hypot(...a.pos.map((x, k) => b.pos[k] - x - ((a.vel[k] + b.vel[k]) / 2) * (h / 1000))) > 300) return;
    let to = quatOf(b.rot);
    if (to.reduce((s, v, k) => s + v * last[k], 0) < 0) to = to.map((v) => -v);
    const from = last;
    for (let t = 50; t < h - 25; t += 50) {
      const s = t / h, s2 = s * s, s3 = s2 * s, k1 = (s3 - 2 * s2 + s) * (h / 1000), k2 = (s3 - s2) * (h / 1000);
      put(a.ms + t, a.pos.map((x, k) => (2 * s3 - 3 * s2 + 1) * x + k1 * a.vel[k] + (3 * s2 - 2 * s3) * b.pos[k] + k2 * b.vel[k]), from.map((x, k) => x + (to[k] - x) * s));
    }
  });
  return out;
}

/**
 * How high the dot in the middle stood, for files without it -> [[ms, 0 - 1]]: it follows the camera's height (0 - 1), which is worked out of how far the camera looked
 * down: the game moves it along this curve (behind the tank, over it) and looks 10 degrees higher than the tank. The view needs 0.25 s to get there, the dot only 0.2 s.
 * Left out, with a moment before and after: where the camera isn't as high over the tank as it would be for that (a wall in the way, Shaft's scope, dead).
 */
const PATH = [[545, 145], [1395, 930], [1565, 2245], [760, 3105]], AHEAD = 50;
const onPath = (h) => [0, 1].map((j) => (1 - h) ** 3 * PATH[0][j] + 3 * h * (1 - h) ** 2 * PATH[1][j] + 3 * h * h * (1 - h) * PATH[2][j] + h ** 3 * PATH[3][j]);
function madeDot(camMs, cam, way) {
  const all = [];
  let k = 0;
  camMs.forEach((ms, i) => {
    while (k + 1 < way.length && way[k + 1][0] <= ms) k++;
    if (!way.length || way[k][0] > ms) return;
    const c = cam.slice(i * 6, i * 6 + 6);
    let a = 0, b = 1;
    for (let n = 0; n < 14; n++) { const m = (a + b) / 2, [back, up] = onPath(m); if (Math.atan2(up, back) - Math.PI / 18 < -c[3]) a = m; else b = m; }
    const [back, up] = onPath(a);
    all.push({ ms, h: a, off: c[2] - way[k][3] - up, far: Math.abs(Math.hypot(c[0] - way[k][1], c[1] - way[k][2]) - back) });
  });
  // (the point the camera circles is a bit over the tank's: the same all the time)
  const mid = all.map((x) => x.off).sort((a, b) => a - b)[all.length >> 1];
  let bad = -Infinity;
  for (const x of all) { x.low = x.off - mid < -40 || x.far > 600; if (x.low) bad = x.ms; x.out = x.low || x.ms - bad < 300; }
  bad = Infinity;
  for (const x of [...all].reverse()) { if (x.low) bad = x.ms; if (bad - x.ms < 110) x.out = true; }
  return all.filter((x) => !x.out).map((x) => [Math.max(0, x.ms - AHEAD), x.h]);
}

/**
 * -> { space (the battle's id, 8 bytes), ms / kind / at (one per step, at[i] .. at[i + 1] = its bytes; kind 0 = a packet for the game, 1 = wait for its
 * "loaded" with the number in these 4 bytes, 2 = Shaft's scope: 0 = being opened, 1 = shot through it), light (1 = movement only: a jump leaves the old ones out), bytes, camMs, cam (6 per camera: x y z, pitch roll yaw), tankMs, tank (9: x y z, rotation w x y z, turret
 * angle, barrel), zoomMs, zoom (1: field of view), fillMs, fill (1: the reload bar, 0 - 1), aimMs, aim (3: Shaft's reticle), dotMs, dot (1: the dot's height, 0 - 1), from (ms: where the round begins), end (ms) }.
 * list: records(), meta: the file's. Throws when there's no battle in it.
 */
function tape(list, meta = {}) {
  const first = list.find((x) => x.kind === 1), ins = list.filter((x) => x.kind === 0).length;
  if (!first || first.data.length !== 41 || first.data[0] !== 3 || ins < 2) throw new Error('no battle in it');
  const move = list.find((x) => x.kind === 1 && x !== first && x.data.length >= 16 && ID(x.data, 8) === MOVE);
  const me = move ? Buffer.from(move.data.subarray(0, 8)) : null;
  const ms = [], kind = [], light = [], parts = [], camMs = [], cam = [], zoomMs = [], zoom = [], fillMs = [], fill = [], aimMs = [], aim = [], dotMs = [], dot = [];
  let way = [];
  const add = (t, k, b, l = 0) => { ms.push(t); kind.push(k); light.push(l); parts.push(b); };
  let got = 0;
  for (const [i, x] of list.entries()) {
    // (the recorder lists every command that isn't movement behind its packet: none there = movement only)
    if (x.kind === 0) add(x.ms, 0, frame(x.bits, x.map, x.data), ++got > 2 && !(list[i + 1] && list[i + 1].kind === 2) ? 1 : 0);
    else if (x.kind === 3) { camMs.push(x.ms); cam.push(...x.pos, ...x.rot); }
    else if (x.kind === 4) way.push([x.ms, ...x.pos, ...x.quat, ...x.turret]);
    else if (x.kind === 5) { zoomMs.push(x.ms); zoom.push(x.fov); }
    else if (x.kind === 6) { fillMs.push(x.ms); fill.push(x.fill); }
    else if (x.kind === 7) { aimMs.push(x.ms); aim.push(...x.aim); }
    else if (x.kind === 8) { dotMs.push(x.ms); dot.push(x.dot); }
    else if (x.kind === 1 && x !== first) {
      if (x.data.length >= 20 && ID(x.data, 8) === LOADED) { add(x.ms, 1, x.data.subarray(16, 20)); continue; }
      const what = x.data.length >= 16 ? ID(x.data, 8) : '';
      if (what === SHAFT.open) add(x.ms, 2, Buffer.from([0]));
      if (what === SHAFT.aimed) add(x.ms, 2, Buffer.from([1]));
      const m = ownMessage(x, me);
      if (m) add(x.ms, 0, frame(...m), OWN[what] ? 1 : 0);
    }
  }
  if (!way.length) way = ownWay(list);
  if (!dot.length) for (const [t, h] of madeDot(camMs, cam, way)) { dotMs.push(t); dot.push(h); }
  const at = new Uint32Array(parts.length + 1);
  parts.forEach((p, i) => { at[i + 1] = at[i] + p.length; });
  const end = list[list.length - 1].ms, cam0 = camMs.length ? camMs[0] : 0;
  // (a later round's file begins with what built the battle; its first camera = the round before it was over)
  const round = Number.isFinite(meta.from) && Number.isFinite(meta.start) ? meta.from - meta.start : -1;
  const from = round >= 0 && round < end ? Math.max(cam0, round) : cam0;
  return { space: new Uint8Array(first.data.subarray(33, 41)), ms: Float64Array.from(ms), kind: Uint8Array.from(kind), light: Uint8Array.from(light), at, bytes: new Uint8Array(Buffer.concat(parts)),
    camMs: Float64Array.from(camMs), cam: Float32Array.from(cam), tankMs: Float64Array.from(way, (x) => x[0]), tank: Float32Array.from(way.flatMap((x) => x.slice(1))),
    zoomMs: Float64Array.from(zoomMs), zoom: Float32Array.from(zoom), fillMs: Float64Array.from(fillMs), fill: Float32Array.from(fill),
    aimMs: Float64Array.from(aimMs), aim: Float32Array.from(aim), dotMs: Float64Array.from(dotMs), dot: Float32Array.from(dot), from, end, ...whose(meta) };
}
/** The recorder's own numbers of the battle (its match history entry), only numbers: they're written into the page. */
function numbers(my) {
  if (!my || typeof my !== 'object') return null;
  const some = (o, key) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => key.test(k) && Number.isFinite(v)));
  return { ...some(my, /^(dealt|hits|crits|taken|healed|dist)$/), sup: some(my.sup, /^[A-Z_]{1,30}$/), multi: some(my.multi, /^\d{1,2}$/) };
}
/** Whose eyes: the recorder's id as the game's number ([low, high], null = not in the file), is he in team Alfa, his numbers. */
function whose(meta) {
  const e = meta.entry && typeof meta.entry === 'object' ? meta.entry : {};
  const p = (Array.isArray(e.players) ? e.players : []).find((x) => x && x.me === true) || {};
  const id = [p.id, e.acc].find((x) => typeof x === 'string' && /^[0-9a-f]{1,16}$/.test(x));
  const n = id ? BigInt(`0x${id}`) : 0n;
  return { me: n ? [Number(BigInt.asIntN(32, n)), Number(BigInt.asIntN(32, n >> 32n))] : null, alfa: p.team === 'TEAM_A', my: numbers(e.my) };
}

/**
 * How many players may be in a team (a battle without teams: in all), or 0: in what builds the battle, StatisticsModelCC: ... map's name, matchmaking (0 / 1), the number
 * (4 bytes), mode's name ("CTF") ... A text = its length, then its bytes.
 */
function maxPeople(list, map) {
  const name = Buffer.from(String(map || ''));
  if (!name.length) return 0;
  for (const { data: d } of list.filter((x) => x.kind === 0).slice(0, 20)) {
    for (let i = d.indexOf(name, 1); i > 0; i = d.indexOf(name, i + 1)) {
      const at = i + d[i - 1]; // (behind the name; it may be longer than the map's own)
      if (d[i - 1] < name.length || at + 6 > d.length || d[at] > 1) continue;
      const n = d.readUInt32BE(at + 1), len = d[at + 5];
      if (n > 0 && n <= 50 && len > 1 && len <= 20 && /^[A-Z][A-Za-z ]+$/.test(d.toString('latin1', at + 6, at + 6 + len))) return n;
    }
  }
  return 0;
}

module.exports = { tape, maxPeople, frame, LOADED, OWN, SHOTS, FIRE, SHAFT, SCOPE };
