'use strict';

/**
 * A replay file's records (replays.js) -> what the replay window plays (0.3.1, stage 2 of notes/replay.md): the battle's packets as the server would
 * send them, ready to hand to the game, the recorded camera, and when to start. Everything is copied into a few arrays (one message to the window).
 *
 * - What came in goes back in as it was.
 * - The recorder's own tank: the server never sent it back to him, so what his client sent becomes what everybody else was sent (OWN, ownShot).
 *   His shots: most turrets (SHOTS). The recording has all of them, so files made now gain the others later.
 * - His tank's way: as it was drawn for him. A file without that (the very first ones): worked out from what his client sent (ownWay).
 * - The other tanks' ways (otherWays): nobody has more of them than a place every 100 - 350 ms, but here the next one is known as well.
 * - "Loaded" (the game's answer once a player's parts are there): the tape waits there until the replay's game has said the same.
 */

const ID = (b, at) => b.toString('hex', at, at + 8);
const hex = (s) => Buffer.from(s, 'hex');
const packetBytes = data => Buffer.isBuffer(data) ? data : Buffer.from(data);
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
  const out = Buffer.allocUnsafe(head.length + size);
  out.set(head);
  out.set(m, head.length);
  out.set(data, head.length + m.length);
  return out;
}

/** One of the own tank's messages as the others got it: [bits, map, data], or null (nothing for them, or not known yet). */
function ownMessage(x, me) {
  if (x.data.length < 16) return null;
  const method = ID(x.data, 8), obj = x.data.subarray(0, 8);
  if (OWN[method]) {
    const [to, cut] = OWN[method];
    // (another length than today's: the game changed it, and what's cut off in front may be wrong. Left out: the own tank is drawn from what was recorded of it anyway)
    if (x.data.length !== 16 + cut + MOVES[to]) return null;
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

/** A sent place (the last 23 bytes): x y z in quarter units (19 bits each), its three angles, its speed and how fast it turns per second (13 bits each). */
function placeOf(data) {
  const b = data.subarray(data.length - 23);
  let p = 0;
  const bits = (n) => { let v = 0; for (let i = 0; i < n; i++, p++) v = v * 2 + ((b[p >> 3] >> (7 - (p & 7))) & 1); return v; };
  const three = (n, by) => [0, 1, 2].map(() => (bits(n) - 2 ** (n - 1)) * by);
  return { pos: three(19, 0.25), rot: three(13, 0.0007669904), vel: three(13, 1), spin: three(13, 0.005) };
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

/*
 * The other tanks. Movement comes several at a time in one packet, a command = its alias (1 byte) or object and method written out (8 + 8), then what it says: these are all of
 * them, with their lengths (movement isn't listed behind its packet, everything else is). ALIAS tells which byte stands for what: the byte, object, method.
 */
const PLACE = '513e03aef8d44344', ALIAS = '718238ca2a0aed76', KILLED = '30a02c532861ceb5', SPAWNED = '37e8893cede4fa6b';
const MOVES = { [PLACE]: 23, '1b097f994d858f42': 4, '7c8ee3ef8df4715b': 4, '6e9c40477fdfadcc': 2, '0bde1279d5073770': 3, '313e2d3c89ad6cb1': 8 }; // (place, turret twice, tracks, hover, ping)
const STARTS = new Set(Object.keys(MOVES).map((h) => parseInt(h.slice(0, 8), 16)));
const STATE = new Set(Object.keys(MOVES).filter((h) => h !== '313e2d3c89ad6cb1')); // (what stays true until the next one of its kind: all but the ping)
/**
 * -> { places: Map: tank (its player's id, hex) -> [{ ms, pos, rot, vel, spin (radians per second, around x y z), guess: true = read behind a listed command, and where
 * that one ends is a guess; raw: its bytes with the alias in front } or { ms, cut: true } (killed, back)], sure: Map: a packet's number in list -> [[object, method]] = the movement at its front, read for certain }
 */
function placesOf(list) {
  const alias = new Map(), out = new Map(), sure = new Map();
  const put = (obj, x) => { if (!out.has(obj)) out.set(obj, []); out.get(obj).push(x); };
  /** The movement command at i: [object, method, its data from, to] or null. */
  const one = (d, i) => {
    const a = alias.get(d[i]);
    if (a && MOVES[a[1]]) return i + 1 + MOVES[a[1]] <= d.length ? [a[0], a[1], i + 1, i + 1 + MOVES[a[1]], true] : null;
    if (i + 16 > d.length || !STARTS.has(d.readUInt32BE(i + 8))) return null;
    const m = ID(d, i + 8), n = MOVES[m];
    return n && i + 16 + n <= d.length ? [ID(d, i), m, i + 16, i + 16 + n] : null;
  };
  /** Nothing but movement from i to end: all of it, or null. */
  const run = (d, i, end) => { const l = []; while (i < end) { const c = one(d, i); if (!c || c[3] > end) return null; l.push(c); i = c[3]; } return l; };
  for (let n = 0; n < list.length; n++) {
    const { kind, ms, data: d } = list[n], packet = n;
    if (kind !== 0) continue;
    // (raw: one read for certain, by its alias: as it stands there, for placedAgain)
    const add = (l, guess) => { for (const [obj, m, a, b, short] of l || []) if (m === PLACE) put(obj, { ms, ...placeOf(d.subarray(a, b)), ...(guess ? { guess } : short ? { raw: Buffer.from(d.subarray(a - 1, b)) } : {}) }); };
    const listed = [];
    while (list[n + 1] && list[n + 1].kind === 2) listed.push(list[++n]);
    const starts = listed.map((c) => (c.at >= 16 && ID(d, c.at - 16) === c.obj && ID(d, c.at - 8) === c.method ? c.at - 16 : c.at - 1));
    const front = run(d, 0, starts.length ? starts[0] : d.length);
    add(front, false);
    if (front && front.length) sure.set(packet, front.map((c) => [c[0], c[1]]));
    listed.forEach((c, i) => {
      if (c.method === ALIAS && c.at + 17 <= d.length) alias.set(d[c.at], [ID(d, c.at + 1), ID(d, c.at + 9)]);
      if (c.method === KILLED || c.method === SPAWNED) put(c.obj, { ms, cut: true, dead: c.method === KILLED });
      // (where a listed one ends isn't known: the first place from which on there's nothing but movement)
      const end = i + 1 < starts.length ? starts[i + 1] : d.length;
      for (let e = c.at; e < end; e++) { const l = run(d, e, end); if (l) { add(l, true); break; } }
    });
  }
  return { places: out, sure };
}
const away = (a, b) => Math.hypot(...a.pos.map((x, k) => b.pos[k] - x));
/**
 * The server sends every 50 ms what came in since: a place can be so much older than the one after it, and the tank would drive in jerks. How long it really took from one to the
 * next is in the places and speeds; every time is moved so that this fits and it's still near where it came in (least squares, one row after the other).
 */
function rightTimes(l, adaptive) {
  const n = l.length, pull = 0.2, mid = Array(n).fill(pull), off = Array(n).fill(0), r = Array(n).fill(0);
  const fit = (i, w, error) => {
    mid[i] += w; mid[i + 1] += w; off[i] -= w;
    r[i] -= w * error; r[i + 1] += w * error;
  };
  for (let i = 0; i + 1 < n; i++) {
    const a = l[i], b = l[i + 1], h = b.ms - a.ms;
    if (h > LATE.gap || a.end) continue;
    // A tank spinning in place provides no linear timing signal. The same 30° turn
    // can arrive 40 ms after one report and 250 ms after another. Use the shortest
    // quaternion arc only while the reported angular velocity is steady.
    if (adaptive && h < 600) {
      const speed = Math.hypot(...a.spin.map((x, k) => (x + b.spin[k]) / 2));
      const change = Math.hypot(...a.spin.map((x, k) => x - b.spin[k]));
      if (speed > 1 && change < speed * 0.5) {
        const q = quatOf(a.rot), to = quatOf(b.rot);
        const angle = 2 * Math.acos(Math.min(1, Math.abs(q.reduce((s, x, k) => s + x * to[k], 0))));
        const took = 1000 * angle / speed;
        if (angle > 0.1 && took < 600 && Math.abs(took - h) < 200) {
          const w = Math.min(1, speed / 3) / (1 + change * change);
          fit(i, w, took - h);
        }
      }
    }
    const way = a.pos.map((x, k) => b.pos[k] - x), v = a.vel.map((x, k) => (x + b.vel[k]) / 2), fast = Math.hypot(...v);
    if (fast < 150) continue;
    const took = (1000 * way.reduce((s, x, k) => s + x * v[k], 0)) / (fast * fast);
    if (took < 0 || took > LATE.took || Math.abs(took - h) > LATE.off || Math.hypot(...way.map((x, k) => x - (v[k] * took) / 1000)) > 60) continue;
    const w = Math.min(1, fast / 600) / (1 + (Math.hypot(...a.vel.map((x, k) => b.vel[k] - x)) / 500) ** 2);
    fit(i, w, took - h);
  }
  for (let i = 1; i < n; i++) { const m = off[i - 1] / mid[i - 1]; mid[i] -= m * off[i - 1]; r[i] -= m * r[i - 1]; }
  for (let i = n - 1; i >= 0; i--) r[i] = (r[i] - (i + 1 < n ? off[i] * r[i + 1] : 0)) / mid[i];
  let last = -Infinity;
  return l.map((x, i) => { last = Math.max(last + 1, x.ms + Math.max(-LATE.most, Math.min(LATE.most, r[i]))); return { ...x, ms: last }; });
}
// (gap: ms between two that came in, more = not one way; took: ms the tank needed at most; off: so far apart the two may be; most: a time is moved by this at most)
const LATE = { gap: 1000, took: 600, off: 400, most: 350 };
const HIT = 60; // (units: two places' speeds so far from the way between them = something stopped the tank on the way)
// (most: s without a place of a tank that drove, up to which the way to the next one is still drawn (4); fast: units a second it can have made in that time)
const LONG = { most: 3, fast: 1800 };
// After silence a backlog of old positions can arrive immediately before a current one.
// Only redistribute those timestamps if the last hop is impossible at its reported speed
// and the whole run fits the elapsed time. Keep both ends fixed and never cross a spawn.
function paceBurst(l) {
  for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i];
    if (a.end || b.ms - a.ms < 800 || b.ms - a.ms >= LONG.most * 1000) continue;
    const distances = [away(a, b)];
    if (distances[0] < 20) continue;
    for (let j = i + 1; j < l.length && l[j].ms - b.ms < 800; j++) {
      const prev = l[j - 1], next = l[j], dt = next.ms - prev.ms;
      if (prev.end || dt <= 0) break;
      const hop = away(prev, next), total = distances.at(-1) + hop, elapsed = next.ms - a.ms;
      if (hop < 5) break;
      const speed = Math.max(LONG.fast, Math.hypot(...prev.vel), Math.hypot(...next.vel));
      if (hop > 300 + speed * dt / 1000 && total < LONG.fast * elapsed / 1000) {
        for (let k = i; k < j; k++) l[k] = { ...l[k], ms: a.ms + elapsed * distances[k - i] / total };
        break;
      }
      distances.push(total);
    }
  }
}
// On joining, the game can hold a tank at its loading position until the first
// movement report, then snap it forward. Only bridge a confirmed hold when that
// report agrees with the direction of travel and is reachable in the time given.
function openingPose(samples, first, reports, from) {
  const start = samples?.[0];
  if (!start || start[0] > from || first.ms <= from) return null;
  const seconds = (first.ms - start[0]) / 1000;
  if (seconds < 0.12 || seconds >= LONG.most) return null;
  const dx = first.pos[0] - start[1], dy = first.pos[1] - start[2], distance = Math.hypot(dx, dy);
  const [vx, vy] = first.vel, speed = Math.hypot(vx, vy);
  if (distance < 40 || distance > LONG.fast * seconds || speed < 60 || dx * vx + dy * vy < 0.8 * distance * speed) return null;
  if (reports.some(r => r.cut && r.ms > start[0] && r.ms <= first.ms)) return null;
  let held = false;
  for (const s of samples) {
    if (s[0] > first.ms + 120) break;
    if (s[0] >= first.ms - 60) {
      // Confirm the update against the rendered tank, including reports read
      // from the tail of a packet whose movement offset was inferred.
      if (held && Math.hypot(s[1] - first.pos[0], s[2] - first.pos[1], s[3] - first.pos[2]) < Math.min(60, distance / 3)) return start;
      continue;
    }
    if (Math.hypot(s[1] - start[1], s[2] - start[2]) > 5) return null;
    if (s[0] >= first.ms - 180) held = true;
  }
  return null;
}

/**
 * -> { ids (one per tank, the game's numbers: "low,high"), at (at[i] .. at[i + 1] = its places), ms, v (15 each: x y z, speed, rotation w x y z, how that changes per second,
 * its way to the next place: 1 = a curve through both, 2 = it stands until just before that one, 3 = a curve that stays between both (it ran into something), 4 = nothing
 * said for up to LONG.most s while it moved (his report 2026-12-09, "doing quite the leap": 1.6 s without a place, the game drove it on by itself and was 190 units off when
 * the next one came): the game's own way, turning more and more into the curve to the next place, 0 = not known) }:
 * replay-page.js draws that (wayAt).
 */
function otherWays(places, adaptive, drawn, from) {
  const ids = [], at = [0], ms = [], v = [];
  for (const [obj, all] of places) {
    let l = [];
    // (two at the same time: the later one counts, but not a guessed one over one read for certain)
    // (a way ends where the tank comes back, somewhere else. Not where it's killed: its wreck is the same thing flying on, and the tank goes on saying where it is, a few
    // times until it's back. His report 2026-12-09, "the dead tank ... is glitching around a little": with the way ended at the kill the wreck was the game's own until
    // its next place 0.1 s later, which the game takes in one frame: 34 units and 24 degrees at once (window/j-deadser.js). Without any way through a wreck's places the
    // game does that at each of them (tried: two such frames, 34 and 78 units))
    for (const x of all) { const a = l[l.length - 1]; if (x.cut) { if (a && !x.dead) a.end = true; } else if (a && !a.end && x.ms - a.ms < 5) { if (!x.guess || a.guess) l[l.length - 1] = x; } else l.push(x); }
    // (not places at all, something else that looked like some: far from the one before, and soon there's one near that again)
    const real = [];
    l.forEach((x, i) => { const a = real[real.length - 1]; if (!a || a.end || x.end || away(a, x) < 2500 || !l.slice(i + 1, i + 7).some((y) => away(a, y) < 2500)) real.push(x); });
    l = real;
    if (l.length < 2) continue;
    // (two that end up at the same moment: the later one)
    if (adaptive) paceBurst(l);
    l = rightTimes(l, adaptive).filter((x, i, all) => x.end || !all[i + 1] || all[i + 1].ms - x.ms >= 5);
    if (l.length < 2) continue;
    let last = null;
    l.forEach((x, i) => {
      const b = l[i + 1], h = b ? (b.ms - x.ms) / 1000 : 0;
      let q = quatOf(x.rot);
      if (last && q.reduce((s, y, k) => s + y * last[k], 0) < 0) q = q.map((y) => -y);
      last = q;
      const [w, i_, j, k] = q, [X, Y, Z] = x.spin, turn = [-X * i_ - Y * j - Z * k, X * w + Y * k - Z * j, Y * w + Z * i_ - X * k, Z * w + X * j - Y * i_].map((y) => y / 2);
      // (driving, the next one comes soon and is where it can have got to: 1. Standing it says so every few seconds only: 2, no curve through that, its speeds times
      // so many seconds would take it far away and back)
      // (miss: how far the two speeds are from the way between them. Much = it ran into something on the way, the ground after a fall, a wall, a tank: 3, a curve
      // that never leaves what's between both places; with those speeds it went on through the ground for a moment and came back, every dip of more than 20 units had > 60)
      const miss = b ? Math.hypot(...x.pos.map((y, n) => b.pos[n] - y - ((x.vel[n] + b.vel[n]) / 2) * h)) : 0;
      // On adaptive recordings the rendered tank can drift far away and snap back
      // during a gap. Keep the bounded path through both reports (also for shotTurn).
      let known = 0;
      if (b && !x.end) {
        if (h < 0.8) known = miss < HIT ? 1 : miss < 300 ? 3 : 0;
        else if (away(x, b) < 20 && Math.hypot(...x.vel) < 60) known = 2;
        else if (h < LONG.most && away(x, b) < LONG.fast * h) known = adaptive ? 3 : 4;
      }
      if (adaptive && i === 0 && known) {
        const start = openingPose(drawn.get(obj), x, all, from);
        if (start) {
          // A bounded segment from rest joins the first known velocity. The
          // original packets and the tank's recorded turret stay untouched.
          ms.push(start[0]);
          v.push(...start.slice(1, 4), 0, 0, 0, ...q, 0, 0, 0, 0, 3);
        }
      }
      ms.push(x.ms); v.push(...x.pos, ...x.vel, ...q, ...turn, known);
    });
    const id = BigInt(`0x${obj}`);
    ids.push([id, id >> 32n].map((y) => Number(BigInt.asIntN(32, y))).join());
    at.push(ms.length);
  }
  return { ids, at: Uint32Array.from(at), ms: Float64Array.from(ms), v: Float32Array.from(v) };
}

/**
 * After a jump the game has a tank that stands since before the last seconds only from the last place it sent. It turns its own tank there for a moment (~2.5 s) and
 * gives up: far off before, the hull stays off (seen: 53 and 131 degrees), and with it the turret, which holds its direction on the map. Told the same place again
 * on the way, it gets there (replay-page.js runTo). -> { ms (when it was sent), to (ms: up to there it's the tank's newest and the tank wasn't killed or back),
 * who (index into ids), ids ("low,high"), at (at[i] .. at[i + 1] = its packet), bytes }: every place that stays the newest for more than `least` ms, as a packet
 * of its own, which is what the server sends for one place (5 bits, the first one set, the alias, 23 bytes: 2,018 of them in two recordings).
 */
function placedAgain(places, least = 15000) {
  const ms = [], to = [], who = [], ids = [], parts = [];
  for (const [obj, all] of places) {
    const id = BigInt(`0x${obj}`), k = ids.push([id, id >> 32n].map((y) => Number(BigInt.asIntN(32, y))).join()) - 1;
    all.forEach((x, i) => {
      const end = all[i + 1] ? all[i + 1].ms : Infinity;
      if (!x.raw || end - x.ms <= least) return;
      ms.push(x.ms); to.push(end); who.push(k); parts.push(frame(5, Buffer.from([0x80]), x.raw));
    });
  }
  const at = new Uint32Array(parts.length + 1);
  parts.forEach((p, i) => { at[i + 1] = at[i] + p.length; });
  return { ms: Float64Array.from(ms), to: Float64Array.from(to), who: Uint32Array.from(who), ids, at, bytes: new Uint8Array(Buffer.concat(parts)) };
}

/**
 * Who was killed when, and by whom (the 8 bytes behind KILLED: the killer, in every one of 56 looked at) -> { ids ("low,high"), ms, who, by (index into ids; -1: by nobody
 * else) }: the auto switch looks ahead with it (replay-page.js autoNext).
 */
function fights(list, since = 0) {
  const ids = [], at = new Map(), ms = [], who = [], by = [];
  const k = (hex) => { if (!at.has(hex)) { const id = BigInt(`0x${hex}`); at.set(hex, ids.push([id, id >> 32n].map((y) => Number(BigInt.asIntN(32, y))).join()) - 1); } return at.get(hex); };
  let packet = null;
  for (const x of list) {
    if (x.kind === 0) packet = x;
    if (x.ms < since || x.kind !== 2 || x.method !== KILLED || !/^[0-9a-f]{16}$/.test(x.obj)) continue;
    const d = packet && packet.data, killer = d && x.at >= 0 && x.at + 8 <= d.length ? ID(d, x.at) : '';
    ms.push(x.ms); who.push(k(x.obj)); by.push(killer && killer !== x.obj && !/^0+$/.test(killer) ? k(killer) : -1);
  }
  return { ids, ms: Float64Array.from(ms), who: Uint32Array.from(who), by: Int32Array.from(by) };
}

/**
 * Every tank's deaths and returns -> { ids ("low,high"), ms, who (index into ids), on (1 = back in the battle, 0 = killed / destroyed itself) }, by time: whether a tank
 * is alive at a moment of the tape (replay-page.js aliveAt: the patch replayBlow asks, so a jump never takes a living tank's turret off).
 */
const SUICIDE = '5876abc036af71a1'; // (a self-destruct: no KILLED comes with it, the tank's next message is its spawn)
function lives(list) {
  const ids = [], at = new Map(), ms = [], who = [], on = [];
  for (const x of list) {
    if (x.kind !== 2 || (x.method !== KILLED && x.method !== SPAWNED && x.method !== SUICIDE) || !/^[0-9a-f]{16}$/.test(x.obj)) continue;
    if (!at.has(x.obj)) { const id = BigInt(`0x${x.obj}`); at.set(x.obj, ids.push([id, id >> 32n].map((y) => Number(BigInt.asIntN(32, y))).join()) - 1); }
    ms.push(x.ms); who.push(at.get(x.obj)); on.push(x.method === SPAWNED ? 1 : 0);
  }
  return { ids, ms: Float64Array.from(ms), who: Uint32Array.from(who), on: Uint8Array.from(on) };
}

/*
 * The timeline's highlights besides kills and deaths (those are tape.kills; stage 5, notes/replay.md "Stage 5"). Only what the messages say, nothing guessed (main.01e07fd1, the CTF model's
 * messages go to the battle's object):
 * - a flag: taken [flag 4][tank 8], brought home [flag 4][4][tank 8], back at its base [flag 4][tank 8 or nobody][with a message 1] (without a message: the server putting it back
 *   at a round's start, left out), dropped [flag 4][place 12]: by whoever took it last (nothing names him)
 * - the gold box taken [user 8] (its own object), the round over (the battle's object, the results come with it)
 * - a multi hit, as the client's own numbers count it (100-hud-runtime dmgOut): the recorder's damage numbers of one shot name 2+ enemies; everybody else's only where his
 *   shot names its tanks: a Railgun's (the tanks it went through, enemies of his that were alive)
 * - Railgun Master: both teams got full, that was over (teamsFull)
 * Not in it, as nothing in the file says so: other players' overdrives (only some come, to a few tanks), control points (no file of such a battle yet).
 * -> { ids ("low,high"), ms, kind (MARK), who (index into ids, -1: nobody), n (a multi hit: how many; teams: Alfa x 64 + Bravo), side (1 = the recorder's team, 2 = the others, 0 = no teams / not known) }
 */
const MARK = { taken: 0, home: 1, back: 2, dropped: 3, gold: 4, round: 5, hits: 6, full: 7, thin: 8 };
const FLAG = { taken: '750a4ae19a6069f3', home: '00bf9a7c29040850', back: '20c7366ba9b15390', dropped: '3607ed1cf926ad3d' }, GOLD = '7ebd8dde81faae29', FINISH = '5d96382b26309b29';
function highlights(list, me, meta = {}, from = NaN) {
  const mine = me ? me.toString('hex') : '', none = /^0+$/;
  const ids = [], at = new Map(), ms = [], kind = [], who = [], n = [], side = [];
  const k = (hex) => { if (!at.has(hex)) { const id = BigInt(`0x${hex}`); at.set(hex, ids.push([id, id >> 32n].map((y) => Number(BigInt.asIntN(32, y))).join()) - 1); } return at.get(hex); };
  const team = new Map(), died = new Map(), carrier = new Map(), flagOf = new Map(); // (tank -> its team; -> when it was killed; flag -> who has it; flag -> whose it is)
  // Keep the flag identity while decoding. Two flags can travel concurrently.
  const trips = new Map(), deliveries = [];
  for (const x of list) if (x.kind === 2 && x.method === SPAWNED) team.set(x.obj, null); // (every tank, for the shots' lists: its team comes with each spawn)
  const teams = () => new Set([...team.values()].filter((v) => v != null)).size > 1;
  const sideOf = (t) => (!teams() || team.get(t) == null || team.get(mine) == null ? 0 : team.get(t) === team.get(mine) ? 1 : 2);
  const foes = (a, b) => {
    if (a === b) return false;
    const by = team.get(a), target = team.get(b);
    if (by == null || target == null) return ![...team.values()].some(t => t === 0 || t === 1);
    return by === 2 || by !== target;
  };
  const add = (t, what, tank, count = 0, s = tank ? sideOf(tank) : 0) => {
    if (t < from) return;
    ms.push(t); kind.push(what); who.push(tank ? k(tank) : -1); n.push(count); side.push(s);
  };
  let d = null;
  for (const x of list) {
    if (x.kind === 0) {
      d = packetBytes(x.data);
      for (const { id, team: side } of loadedTanks(d)) { team.set(id, side); died.delete(id); }
    }
    if (x.kind !== 2 || !d || !(x.at >= 0)) continue;
    const a = x.at, m = x.method;
    if (m === SPAWNED) { if (a + 4 <= d.length) team.set(x.obj, d.readInt32BE(a)); died.delete(x.obj); }
    else if (m === KILLED) died.set(x.obj, x.ms);
    else if (m === FLAG.taken && a + 12 <= d.length) {
      const f = d.readInt32BE(a), t = ID(d, a + 4);
      if (x.ms >= from) {
        const trip = trips.get(f);
        const legs = trip?.at(-1)?.drop != null ? trip : [];
        legs.push({ at: x.ms, id: ids[k(t)] });
        trips.set(f, legs);
      }
      carrier.set(f, t);
      if (team.get(t) != null && teams()) flagOf.set(f, [...new Set(team.values())].find((v) => v != null && v !== team.get(t)));
      add(x.ms, MARK.taken, t);
    } else if (m === FLAG.home && a + 16 <= d.length) {
      const f = d.readInt32BE(a), t = ID(d, a + 8), legs = trips.get(f);
      if (legs && carrier.get(f) === t) deliveries.push({ legs, end: x.ms });
      trips.delete(f); carrier.delete(f);
      add(x.ms, MARK.home, t);
    } else if (m === FLAG.dropped && a + 4 <= d.length) {
      const f = d.readInt32BE(a), t = carrier.get(f), leg = trips.get(f)?.at(-1);
      if (t && leg) leg.drop = x.ms;
      carrier.delete(f); add(x.ms, MARK.dropped, t || '');
    }
    else if (m === FLAG.back && a + 5 <= d.length) {
      // (a tank or nobody: the bit for it is in the packet's map, which is for all its commands; a tank of this battle with a 0 / 1 behind it = one)
      const f = d.readInt32BE(a), t = a + 13 <= d.length ? ID(d, a + 4) : '', by = team.has(t) && d[a + 12] <= 1, told = by ? d[a + 12] : d[a + 4];
      trips.delete(f); carrier.delete(f);
      if (told !== 1) continue;
      const own = flagOf.get(f), s = by ? sideOf(t) : own == null || team.get(mine) == null ? 0 : own === team.get(mine) ? 1 : 2;
      add(x.ms, MARK.back, by ? t : '', 0, s);
    } else if (m === GOLD && a + 8 <= d.length) { const t = ID(d, a); add(x.ms, MARK.gold, team.has(t) ? t : ''); }
    else if (m === FINISH) {
      trips.clear(); carrier.clear(); flagOf.clear(); died.clear();
      add(x.ms, MARK.round, '');
    }
    else if (m === DAMAGES && mine && a < d.length) {
      // (his: [count][critical 1, damage 4, 4, killed 1, target 8] each)
      const hit = new Set();
      for (let j = 0; j < d[a] && a + 19 + j * 18 <= d.length; j++) { const e = d.subarray(a + 1 + j * 18, a + 19 + j * 18), t = ID(e, 10); if (e.readInt32BE(5) === 0 && e.readFloatBE(1) > 0 && foes(mine, t)) hit.add(t); }
      if (hit.size >= 2) add(x.ms, MARK.hits, mine, hit.size);
    } else if (m === FIRE[1] && a + 8 <= d.length) {
      // (a Railgun's: shooter 8, the point it ended 12 (not always), count + 8 each, the same count + 12 each; an empty entry: a wreck)
      const by = ID(d, a);
      for (const skip of [12, 0]) {
        const p = a + 8 + skip, c = d[p];
        if (!(c >= 1 && c <= 12) || p + 2 + c * 8 > d.length || d[p + 1 + c * 8] !== c) continue;
        const l = []; for (let j = 0; j < c; j++) l.push(ID(d, p + 1 + j * 8));
        if (!l.every((t) => team.has(t) || none.test(t))) continue;
        const hit = new Set(l.filter((t) => team.has(t) && foes(by, t) && !(died.get(t) < x.ms)));
        if (hit.size >= 2 && team.has(by)) add(x.ms, MARK.hits, by, hit.size);
        break;
      }
    }
  }
  for (const c of teamsFull(list, meta, from)) add(c.ms, c.full ? MARK.full : MARK.thin, '', c.a * 64 + c.b, 0);
  return { ids, ms: Float64Array.from(ms), kind: Uint8Array.from(kind), who: Int32Array.from(who), n: Uint16Array.from(n), side: Uint8Array.from(side), deliveries };
}

/*
 * Railgun Master (his wish 2026-12-10): when both teams got full, when that was over. Players coming and going are the team battle's statistics model's (main.01e07fd1, battle object):
 * userConnect [user 8][his team's users after it: count 1, each one ending with its id 8][team 4: 0 Alfa, 1 Bravo], userDisconnect [user 8], swapTeam [Alfa's users][Bravo's users] (teams
 * made anew between rounds). Who was there at first: the players of the history entry whose id is in the first packets (what builds the battle names everybody), but not one whose first
 * word is a join (he's named a moment before it). Their team: the entry's, which is the last one he had (a swap may have changed it): each join's count puts his team right.
 * Checked on all 17 files of 2026-12-10: every join's count as counted but the first in two later-round files (swapped teams), swapTeam's lists end where its arguments do.
 * Between a round's end and the next one's start: none (the results). At the start only that they're full (again), not that they're short (his words 2026-12-10).
 * Full where the replay starts (from): a marker there too (his wish 2026-12-10: "i join at 3v4 to make it a 4v4 ... the 'teams full' marker right when i joined ... or when a replay starts full").
 * -> [{ ms, full, a, b }]: the changes, and that they're full at its start.
 */
const PEOPLE = { join: '171053b0e9bd208f', leave: '0b04b3ed4235ad29', swap: '5039af8f69cab960' }, ROUND_START = '78da1f38696374f4';
function teamsFull(list, meta, from = NaN) {
  const e = meta && meta.entry && typeof meta.entry === 'object' ? meta.entry : {};
  if (e.formatName !== 'Railgun Master' || e.mode === 'DM' || e.teamMode === false) return [];
  const max = maxPeople(list, typeof e.map === 'string' ? e.map.trim().slice(0, 40) : '');
  if (!max) return [];
  const team = new Map();
  for (const q of Array.isArray(e.players) ? e.players.slice(0, 100) : []) if (q && typeof q.id === 'string' && /^[0-9a-f]{1,16}$/.test(q.id)) team.set(q.id.padStart(16, '0'), q.team === 'TEAM_A' ? 0 : q.team === 'TEAM_B' ? 1 : -1);
  const buf = (u) => (Buffer.isBuffer(u) ? u : Buffer.from(u.buffer, u.byteOffset, u.byteLength)); // (no copy)
  const ends = (i, p) => { let j = i + 1; while (j < list.length && list[j].kind > 2) j++; return j < list.length && list[j].kind === 2 && list[j].at >= 16 ? list[j].at - 16 : p.length; }; // (the next command of the packet: its head is 16 bytes)
  let first = -1, p = null;
  const firstWord = new Map();
  list.forEach((x, i) => { if (x.kind === 0) p = buf(x.data); else if (x.kind === 2 && p && (x.method === PEOPLE.join || x.method === PEOPLE.leave) && x.at + 8 <= p.length) { if (first < 0) first = i; const u = ID(p, x.at); if (!firstWord.has(u)) firstWord.set(u, x.method); } });
  const here = new Set(), ids = [...team.keys()].map((id) => [id, Buffer.from(id, 'hex')]);
  let seen = 0;
  for (const x of first < 0 ? list : list.slice(0, first)) {
    if (x.kind !== 0) continue;
    for (const [id, b] of ids) if (!here.has(id) && firstWord.get(id) !== PEOPLE.join && buf(x.data).indexOf(b) >= 0) here.add(id);
    if (++seen >= 60) break; // (what builds the battle is among the first)
  }
  const n = [0, 0];
  for (const id of here) if (team.get(id) >= 0) n[team.get(id)]++;
  const out = [];
  let full = n[0] >= max && n[1] >= max, over = false; // (over: between a round's end and the next one's start, his wish 2026-12-10: no marker)
  const now = (ms) => { const f = n[0] >= max && n[1] >= max; if (f !== full && !over) { full = f; out.push({ ms, full: f, a: n[0], b: n[1] }); } };
  p = null;
  let atFrom = null; // (how the teams are where the replay starts: full = a marker there, his wish 2026-12-10 (he joined at 3 v 4 and made it 4 v 4; a later round's file)
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    if (!atFrom && x.ms >= from) atFrom = { a: n[0], b: n[1] };
    if (x.kind === 0) { p = buf(x.data); continue; }
    if (x.kind !== 2 || !p || !(x.at >= 0)) continue;
    if (x.method === FINISH) { over = true; continue; }
    if (x.method === ROUND_START) { over = false; if (n[0] >= max && n[1] >= max) now(x.ms); else full = false; continue; } // (short at the start: not said, only when they're full again (his words 2026-12-10))
    if (x.method === PEOPLE.join && x.at + 9 <= p.length) {
      const end = ends(i, p), u = ID(p, x.at), c = p[x.at + 8], t = end >= x.at + 13 ? p.readInt32BE(end - 4) : -1;
      if (t !== 0 && t !== 1) continue;
      const was = team.get(u);
      if (here.has(u) && (was === 0 || was === 1)) n[was]--; // (a join of one who's there: counted once)
      here.add(u); team.set(u, t);
      n[t] = c >= 1 && c < 128 ? c : n[t] + 1; // (his team's count after it, as the server says)
      now(x.ms);
    } else if (x.method === PEOPLE.leave && x.at + 8 <= p.length) {
      const u = ID(p, x.at), t = team.get(u);
      if (!here.delete(u)) continue;
      if (t === 0 || t === 1) n[t] = Math.max(0, n[t] - 1);
      now(x.ms);
    } else if (x.method === PEOPLE.swap) {
      // (both lists: a count, then each user, which ends with his id; a team's users found by their ids, one after another)
      const known = [...new Set([...team.keys(), ...here])].map((id) => Buffer.from(id, 'hex'));
      const users = (at) => {
        if (at >= p.length || p[at] > 60) return null;
        const got = []; let pos = at + 1;
        for (let k = 0; k < p[at]; k++) { let best = -1, b = null; for (const u of known) { const o = p.indexOf(u, pos); if (o >= 0 && (best < 0 || o < best)) { best = o; b = u; } } if (best < 0) return null; got.push(b.toString('hex')); pos = best + 8; }
        return { got, end: pos };
      };
      const A = users(x.at), B = A && users(A.end);
      if (!A || !B || B.end !== ends(i, p)) continue; // (not as it should be: as it was)
      here.clear(); n[0] = A.got.length; n[1] = B.got.length;
      for (const u of A.got) { here.add(u); team.set(u, 0); }
      for (const u of B.got) { here.add(u); team.set(u, 1); }
      now(x.ms);
    }
  }
  if (atFrom && atFrom.a >= max && atFrom.b >= max && !out.some((c) => c.full && Math.abs(c.ms - from) < 300)) out.unshift({ ms: from, full: true, a: atFrom.a, b: atFrom.b });
  return out.sort((u, v) => u.ms - v.ms);
}

/*
 * Enemies' health in a Railgun Master battle (his wish 2026-12-09; notes/replay.md "ENEMIES' HP IN A RAILGUN-ONLY BATTLE"). The server doesn't stream enemy health updates,
 * but there everything that changes it is in the file:
 * - current health and team come with an already active tank (TankCC), then full health with each spawn (u16 behind team, place, direction)
 * - a Railgun's shot (on the turret's object) names the tanks it went through, in order; an entry can be empty (most likely a wreck). Critical = TankCrit on the tank hit,
 *   in the same packet. Normal 610, critical 1110; a normal shot loses the shooter's factor for every place before the tank (teammates of the shooter and, assumed,
 *   empty entries count as places): the factor is RailgunCC's weakeningCoeff, sent with each tank (0.70741 - 0.93651 by the turret's Mk), behind RAIL_CC in the load
 * - the recorder's own shots don't come back, their damage numbers do (DamageIndicator: critical 1, damage float, type int, killed 1, target 8)
 * - a kill
 * Nothing is taken on trust: what's worked out is compared with what IS known (the sent health of the recorder's team, his own damage numbers, every kill), and only a
 * file where that fits (`ok`) gets the enemies' health, as health messages of its own (tape()). Any other battle (other turrets, supplies, upgrades) fails that at once.
 * -> { ok, good, bad, hits, at: Map: a packet's number in list -> [[tank (hex), health]], says: the numbers for the log, guns }
 * guns = the other players' reload bars (his wish 2026-12-09): { ids ("low,high"), at (at[i] .. at[i + 1] = its moments), ms, kind (0 = back in the battle: full, 1 = it starts charging:
 * the bar runs empty in `charge` ms, 2 = the shot: it fills in `reload` ms), charge, reload (ms per tank) }. The recorder's own bar was recorded and looks like that: empty 1.12 s
 * after "charging", full 2.62 s after the shot. Charging time = the int in front of the factor, reload = ShotCC's reloadMsec behind SHOT_CC, a few bytes on (2600 for every Mk seen).
 */
const HEALTH = '297d8dcfcab30f91', CRIT = '0978d52a126ef183', DAMAGES = '162aba28333e3558', RAIL_CC = hex('171562dd6e76ff2f'), SHOT_CC = hex('6add17c90ddcf9bf');
const CHARGING = '1db76ecf1c560691', NO_HIT = '114630e913eae172'; // (a Railgun starts charging; its shot that hit nothing at all)
// (factor, charge, reload: for a turret whose own aren't in the file; near: so close counts as the same health)
const RAIL = { normal: 610, critical: 1110, factor: 0.93651, charge: 1100, reload: 2600, near: 1 };
const TANK_CC = hex('1dd92f87b3f87698'), BATTLEFIELD_CC = hex('66b71fab7366f25d');
const NO_LOADS = [];
// Before a first respawn: tank id, TankCC, HP, local, state, two ints, position/movement (23 bytes), team.
function loadedTanks(d) {
  let loads;
  for (let i = d.indexOf(TANK_CC, 8); i >= 0 && i + 50 <= d.length; i = d.indexOf(TANK_CC, i + 8)) {
    const hp = d.readInt16BE(i + 8), state = d.readInt32BE(i + 11), team = d.readInt32BE(i + 46);
    if (hp <= 0 || d[i + 10] > 1 || (state !== 2 && state !== 3) || team < 0 || team > 2) continue;
    const id = ID(d, i - 8);
    if (!/^0+$/.test(id)) (loads ??= []).push({ id, hp, team });
  }
  return loads || NO_LOADS;
}
// BattlefieldCC: active, debug, option count, then 32-bit option ids. Ignore model registrations and incomplete loads.
function friendlyFire(d) {
  for (let i = d.indexOf(BATTLEFIELD_CC); i >= 0 && i + 11 <= d.length; i = d.indexOf(BATTLEFIELD_CC, i + 8)) {
    const n = d[i + 10];
    if (d[i + 8] > 1 || d[i + 9] > 1 || n > 21 || i + 11 + 4 * n > d.length) continue;
    const options = new Set();
    for (let j = 0; j < n; j++) {
      const option = d.readInt32BE(i + 11 + 4 * j);
      if (option < 0 || option > 20) break;
      options.add(option);
    }
    if (options.size === n) return options.has(7);
  }
  return null;
}
function railHealth(list, me) {
  const mine = me ? me.toString('hex') : '', none = /^0+$/;
  // the packets with their commands; the tanks, whose health is sent, the turrets that shot
  const packets = [], tanks = new Set(), sent = new Set(), turrets = new Set(), shots = new Map(), gunOf = new Map(); // (shots: tank -> [[ms, kind]])
  const at = (who, ms, kind) => { if (!shots.has(who)) shots.set(who, []); shots.get(who).push([ms, kind]); };
  let friendly = null;
  for (let n = 0; n < list.length; n++) {
    if (list[n].kind !== 0) continue;
    const p = { n, d: packetBytes(list[n].data), cmds: [] };
    friendly ??= friendlyFire(p.d);
    p.loads = loadedTanks(p.d);
    for (const { id } of p.loads) tanks.add(id);
    while (list[n + 1] && list[n + 1].kind === 2) p.cmds.push(list[++n]);
    for (const c of p.cmds) {
      if (c.method === SPAWNED) { tanks.add(c.obj); at(c.obj, list[p.n].ms, 0); } else if (c.method === HEALTH) sent.add(c.obj);
      else if ((c.method === FIRE[1] || c.method === CHARGING || c.method === NO_HIT) && c.at + 8 <= p.d.length) { turrets.add(c.obj); const by = ID(p.d, c.at); gunOf.set(by, c.obj); at(by, list[p.n].ms, c.method === CHARGING ? 1 : 2); }
    }
    packets.push(p);
  }
  const shot = list.find((x) => x.kind === 1 && x.data.length >= 16 && ID(x.data, 8) === FIRE[0]), myTurret = shot ? ID(shot.data, 0) : '';
  if (myTurret) turrets.add(myTurret);
  // each turret's factor: the RailgunCC behind the turret's id in what loaded its tank
  const factor = new Map(), times = new Map(), ids = [...turrets].map((t) => [t, hex(t)]);
  if (ids.length) {
    for (const { d } of packets) {
      for (let i = d.indexOf(RAIL_CC); i >= 0 && i + 16 <= d.length; i = d.indexOf(RAIL_CC, i + 8)) {
        const f = d.readFloatBE(i + 12);
        if (!(f > 0 && f <= 1)) continue;
        let best = -1, whose = '';
        for (const [t, b] of ids) { const at = d.subarray(0, i).lastIndexOf(b); if (at > best) { best = at; whose = t; } }
        if (!whose) continue;
        factor.set(whose, f);
        const charge = d.readInt32BE(i + 8), s = d.subarray(i + 16, i + 216).indexOf(SHOT_CC), reload = s >= 0 && i + 28 + s <= d.length ? d.readInt32BE(i + 24 + s) : 0;
        times.set(whose, [charge >= 100 && charge <= 20000 ? charge : RAIL.charge, reload >= 100 && reload <= 60000 ? reload : RAIL.reload]);
      }
    }
  }
  const myFactor = factor.get(myTurret) || RAIL.factor;
  /** The tanks a shot names, in order ('' = an empty entry), or null: shooter 8, the hit point on the map 12 (optional), count + 8 each, the same count + 12 each. */
  const named = (d, at) => {
    for (const skip of [12, 0]) {
      const p = at + 8 + skip, n = d[p];
      if (!(n >= 1 && n <= 12) || p + 2 + n * 8 > d.length || d[p + 1 + n * 8] !== n) continue;
      const l = []; for (let i = 0; i < n; i++) l.push(ID(d, p + 1 + i * 8));
      if (l.every((x) => tanks.has(x) || none.test(x))) return l.map((x) => (none.test(x) ? '' : x));
    }
    return null;
  };
  const run = () => {
    const s = { ok: false, good: 0, bad: 0, hits: 0, own: 0, guessed: 0, empty: 0, at: new Map(), indicators: [] };
    const tank = new Map(); // tank -> { hp, team, alive }
    // NONE (2) is free-for-all. Only the recorded battle option can enable teammate damage.
    const canHit = (by, t) => by !== t && (by.team === 2 || by.team !== t.team || friendly === true);
    for (const { n, d, cmds, loads } of packets) {
      for (const { id, team, hp } of loads) tank.set(id, { hp, team, alive: true });
      const crit = new Set(), killed = new Map(), touched = new Set();
      for (const c of cmds) {
        if (c.method === CRIT) crit.add(c.obj);
        else if (c.method === KILLED) killed.set(c.obj, c.at + 8 <= d.length ? ID(d, c.at) : '');
        else if (c.method === SPAWNED && c.at + 30 <= d.length) tank.set(c.obj, { hp: d.readUInt16BE(c.at + 28), team: d.readInt32BE(c.at), alive: true });
      }
      for (const c of cmds) {
        if (c.method !== FIRE[1] || c.at + 8 > d.length) continue;
        const l = named(d, c.at), by = tank.get(ID(d, c.at));
        if (!l) continue;
        if (!factor.has(c.obj) && l.length > 1) s.guessed++;
        const f = factor.get(c.obj) || RAIL.factor;
        l.forEach((id, k) => {
          const t = id && tank.get(id);
          if (!id) s.empty++;
          if (!by || !t || !t.alive || !canHit(by, t)) return; // still counts as a place for the next tank's weakening
          s.hits++;
          t.hp -= crit.has(id) ? RAIL.critical : RAIL.normal * f ** k;
          touched.add(id);
        });
      }
      for (const c of cmds) {
        if (c.method === DAMAGES) {
          const count = d[c.at];
          for (let k = 0; k < count && c.at + 19 + k * 18 <= d.length; k++) {
            const e = d.subarray(c.at + 1 + k * 18, c.at + 19 + k * 18), id = ID(e, 10), v = e.readFloatBE(1), t = tank.get(id);
            // These are also the recorder's end-screen numbers in any battle. Type 0 = DAMAGE, 1 = HEAL, 2 = DEBUG_INFO.
            const by = tank.get(mine), damage = e.readInt32BE(5) === 0 && id !== mine && (!by || !t || canHit(by, t));
            if (v > 0) s.indicators.push({ ms: list[n].ms, amount: v, crit: !!e[0], damage });
            if (!damage) continue;
            s.own++;
            // (is it this format's damage: the critical one, or the normal one behind 0 - 4 places with his turret's factor)
            const fits = e[0] ? Math.abs(v - RAIL.critical) < RAIL.near : [0, 1, 2, 3, 4].some((p) => Math.abs(v - RAIL.normal * myFactor ** p) < RAIL.near);
            if (fits) s.good++; else s.bad++;
            if (t && t.alive) { t.hp -= v; touched.add(id); }
          }
        } else if (c.method === HEALTH && c.at + 4 <= d.length) {
          const t = tank.get(c.obj), real = d.readFloatBE(c.at);
          if (!t) continue;
          if (Math.abs(Math.max(0, t.hp) - real) < RAIL.near) s.good++; else s.bad++;
          t.hp = real;
        }
      }
      for (const [id, by] of killed) {
        const t = tank.get(id);
        if (!t) continue;
        // (worked out health left at a kill by somebody else's shot = damage that wasn't seen. His own kills: the number comes after the kill)
        if (!sent.has(id) && t.alive && by !== mine && by !== id && tanks.has(by)) { if (t.hp <= RAIL.near) s.good++; else s.bad++; }
        t.alive = false; t.hp = 0;
      }
      const tell = [];
      for (const id of touched) {
        const t = tank.get(id);
        if (!t.alive || sent.has(id) || id === mine) continue;
        if (t.hp <= RAIL.near) { s.bad++; t.hp = 1; } // (it would be dead and isn't: too much was taken off somewhere. A sliver until its next spawn)
        tell.push([id, t.hp]);
      }
      if (tell.length) s.at.set(n, tell);
    }
    return s;
  };
  const s = run();
  s.shots = shots; // Also keep the shooter and firing time for playback corrections.
  s.ok = s.good >= 3 && s.bad * 50 <= s.good;
  const who = [...shots.keys()].filter((id) => id !== mine && tanks.has(id)), all = who.flatMap((id) => shots.get(id)), n = who.map((id) => shots.get(id).length);
  s.guns = { ids: who.map((id) => { const v = BigInt(`0x${id}`); return [v, v >> 32n].map((y) => Number(BigInt.asIntN(32, y))).join(); }), at: Uint32Array.from([0, ...n.map(((sum) => (x) => (sum += x))(0))]),
    ms: Float64Array.from(all, (x) => x[0]), kind: Uint8Array.from(all, (x) => x[1]), charge: who.map((id) => (times.get(gunOf.get(id)) || [RAIL.charge])[0]), reload: who.map((id) => (times.get(gunOf.get(id)) || [0, RAIL.reload])[1]) };
  s.says = `health ${s.ok ? 'worked out' : 'not worked out'}: fits ${s.good}, doesn't ${s.bad}, Railgun hits ${s.hits}, own numbers ${s.own}, turrets with a factor ${factor.size} of ${turrets.size}${s.guessed ? `, shots without one ${s.guessed}` : ''}, empty entries ${s.empty}${friendly ? ', friendly fire' : ''}`;
  return s;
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

/*
 * What his game drew of another tank is its own guess between the places the server sends, and it puts the guess right in ONE frame: a jump (his file of 2026-12-09, 7 tanks:
 * over 30 units once a second per tank, over 8 units twice; his own tank: 99 % under 4. His words: "in the real game, the tanks look pretty laggy as well ... they often don't
 * drive forwards, but just jump slightly ... in the replay, it's definitely more extreme": a curve through samples 55 ms apart makes a lurch of 0.15 s out of one frame).
 * A replay knows what comes: where a step can't be a change of speed (its speed isn't between the one before and the one after, by more than `least`), the part that's too
 * much is taken out of the step and put into the way around it, over `span` ms, the part `after` of them behind the jump (a smooth step; up to a gap where one is nearer).
 * Around it, not before it (the first try: all of it over the 350 ms before; his look: "a little like boats and they jump around more"): what the jumps are, measured in his
 * file (.cache/replay/jumpshape.js, fastjump.js, wobble.js): two of three come within 75 ms of a place, nearly all along the hull; a tank at full, even speed is put on
 * or back by about 39 units (33 ms of its way) at every second place, back a little more often than on: when a place arrives, not another speed. Spread before each jump
 * that was a surge each time (its speed over 0.15 s against over 0.7 s: half the time 52 units a second off, his own tank 11); spread 0.6 s to both sides, pushes on and
 * back take each other away (26). The same
 * for the hull's rotation and the turret's angle. Everything a change of speed does explain stays: driving off, braking, running into something, the recoil of a shot;
 * so does a step of more than `most` (it was put somewhere else).
 * l: one tank's samples [ms, x y z, w x y z, turret, barrel], changed in place; gaps of `hold` ms or more (it stood, or wasn't drawn) are never looked across.
 */
const STEADY = { place: 3, turn: 0.02, gun: 0.01, most: [400, 1, 1], span: 1200, after: 0.5, hold: 120, rounds: 3 };
function steady(l, adaptive = false) {
  // (written out number by number, 2026-12-12: with small arrays for every step it took 0.76 s of the 1.3 s a 34-minute recording needs before its window opens; the
  // sums are in the order they always were, so the result is the same to the last bit: checked on every file he has)
  const TAU = 2 * Math.PI, turns = (x) => x - TAU * Math.round(x / TAU), hold = STEADY.hold, n = l.length;
  const least = adaptive ? [6, 0.04] : [STEADY.place, STEADY.turn, STEADY.gun], most = adaptive ? [800, 1.5] : STEADY.most;
  // (the step from sample j - 1 to j: kind 0 = the place, 1 = the turn as a vector, seen from the hull, 2 = the turret; into o)
  const o = [0, 0, 0];
  const step = (k, j) => {
    const p = l[j - 1], c = l[j];
    if (k === 0) { o[0] = c[1] - p[1]; o[1] = c[2] - p[2]; o[2] = c[3] - p[3]; return; }
    if (k === 2) { o[0] = turns(c[8] - p[8]); return; }
    const a = p[4], b = -p[5], cc = -p[6], d = -p[7], e = c[4], f = c[5], g = c[6], h = c[7];
    const q0 = a * e - b * f - cc * g - d * h, q1 = a * f + b * e + cc * h - d * g, q2 = a * g - b * h + cc * e + d * f, q3 = a * h + b * g - cc * f + d * e, s = q0 < 0 ? -2 : 2;
    o[0] = q1 * s; o[1] = q2 * s; o[2] = q3 * s;
  };
  let taken = 0;
  for (let round = 0; round < (adaptive ? 1 : STEADY.rounds); round++) {
    let some = 0;
    for (let i = 2; i + 1 < n; i++) {
      const dt0 = l[i - 1][0] - l[i - 2][0], dt1 = l[i][0] - l[i - 1][0], dt2 = l[i + 1][0] - l[i][0];
      if (!(dt0 > 0 && dt0 < hold) || !(dt1 > 0 && dt1 < hold) || !(dt2 > 0 && dt2 < hold)) continue;
      let corrected = false;
      for (let k = 0; k < least.length; k++) {
        // (the step at i beside the line between the speeds before and after it: what's too much, d)
        let d0 = 0, d1 = 0, d2 = 0, far = 0;
        if (k === 2) {
          step(k, i - 1); const a0 = o[0] / dt0;
          step(k, i + 1); const b0 = o[0] / dt2;
          step(k, i); const c0 = o[0] / dt1;
          const ab0 = b0 - a0, ac0 = c0 - a0, nn = 0 + ab0 * ab0, kk = nn ? Math.max(0, Math.min(1, (0 + ac0 * ab0) / nn)) : 0;
          d0 = (ac0 - kk * ab0) * dt1;
          far = Math.hypot(d0);
        } else {
          step(k, i - 1); const a0 = o[0] / dt0, a1 = o[1] / dt0, a2 = o[2] / dt0;
          step(k, i + 1); const b0 = o[0] / dt2, b1 = o[1] / dt2, b2 = o[2] / dt2;
          step(k, i); const c0 = o[0] / dt1, c1 = o[1] / dt1, c2 = o[2] / dt1;
          const ab0 = b0 - a0, ab1 = b1 - a1, ab2 = b2 - a2, ac0 = c0 - a0, ac1 = c1 - a1, ac2 = c2 - a2;
          const nn = 0 + ab0 * ab0 + ab1 * ab1 + ab2 * ab2, kk = nn ? Math.max(0, Math.min(1, (0 + ac0 * ab0 + ac1 * ab1 + ac2 * ab2) / nn)) : 0;
          d0 = (ac0 - kk * ab0) * dt1; d1 = (ac1 - kk * ab1) * dt1; d2 = (ac2 - kk * ab2) * dt1;
          far = Math.hypot(d0, d1, d2);
        }
        if (!(far > least[k]) || far > most[k]) continue;
        // A short recorded impact can be real. Only soften sudden rotation when the
        // position also jumped, or the angle itself snapped over ten degrees.
        if (adaptive) {
          if (dt1 > 50 || (k && !corrected && far < Math.PI / 18)) continue;
          if (!k) corrected = true;
        }
        // (into the way around it: the samples before it go towards where it leads, those after it come from where it began; never across a gap, up to it instead)
        const at = (l[i - 1][0] + l[i][0]) / 2;
        const span = adaptive ? (k ? 160 : Math.min(600, Math.max(180, 2 * far))) : STEADY.span;
        let a = i - 1, b = i, from = at - span * (1 - STEADY.after), to = at + span * STEADY.after;
        while (a > 0 && l[a - 1][0] >= from && l[a][0] - l[a - 1][0] < hold) a--;
        while (b + 1 < n && l[b + 1][0] <= to && l[b + 1][0] - l[b][0] < hold) b++;
        if (!(a > 0 && l[a][0] - l[a - 1][0] < hold)) from = Math.max(from, l[a][0]);
        if (!(b + 1 < n && l[b + 1][0] - l[b][0] < hold)) to = Math.min(to, l[b][0]);
        for (let j = a; j <= b; j++) {
          const s = l[j], u = Math.max(0, Math.min(1, (s[0] - from) / (to - from))), g = u * u * (3 - 2 * u), w = j < i ? g : g - 1;
          if (k === 0) { s[1] += d0 * w; s[2] += d1 * w; s[3] += d2 * w; }
          else if (k === 2) s[8] += d0 * w;
          else {
            const qa = s[4], qb = s[5], qc = s[6], qd = s[7], e = 1, f = d0 * w / 2, gg = d1 * w / 2, h = d2 * w / 2;
            const q0 = qa * e - qb * f - qc * gg - qd * h, q1 = qa * f + qb * e + qc * h - qd * gg, q2 = qa * gg - qb * h + qc * e + qd * f, q3 = qa * h + qb * gg - qc * f + qd * e, m = Math.hypot(q0, q1, q2, q3) || 1;
            s[4] = q0 / m; s[5] = q1 / m; s[6] = q2 / m; s[7] = q3 / m;
          }
        }
        some++;
      }
    }
    taken += some;
    if (!some) break;
  }
  return taken;
}

// A remote turret can sit centred for a second, then catch up in a series of
// huge steps (over 120 degrees in 160 ms). Spread just this correction over
// the nearby held poses. Work in unwrapped angles to keep the direction.
function paceGun(l, angle, shots) {
  const near = i => l[i][0] > l[i - 1][0] && l[i][0] - l[i - 1][0] < STEADY.hold;
  for (let i = 1; i < l.length; i++) {
    if (Math.abs(angle[i] - angle[i - 1]) < 0.16 || Math.abs(l[i - 1][8]) > 0.04 || !near(i)) continue;
    const start = l[i - 1][0], base = angle[i - 1];
    let b = i;
    while (b + 1 < l.length && near(b + 1) && l[b + 1][0] <= start + 160) b++;
    if (Math.abs(angle[b] - base) < 0.85) continue;
    // Let the catch-up settle, stopping at a reversal or a new turn.
    const sign = Math.sign(angle[b] - base);
    while (b + 1 < l.length && near(b + 1) && l[b + 1][0] <= start + 350 && sign * (angle[b + 1] - angle[b]) >= -0.01) b++;
    const target = angle[b], half = Math.min(1100, Math.abs(target - base) * 350);
    let a = i - 1;
    while (a > 0 && near(a) && l[a - 1][0] >= start - half && Math.abs(angle[a - 1] - base) < 0.04) a--;
    if (start - l[a][0] < 250) continue;
    while (b + 1 < l.length && near(b + 1) && l[b + 1][0] <= start + half + 150 && Math.abs(angle[b + 1] - target) < 0.08) b++;
    // Leave the samples used to interpolate an actual shot untouched.
    if (shots?.some(([ms, kind]) => kind === 2 && ms >= l[a][0] - STEADY.hold && ms <= l[b][0] + STEADY.hold)) continue;
    const dt = l[b][0] - l[a][0], turn = angle[b] - angle[a];
    for (let j = a + 1; j < b; j++) {
      // Constant speed with a short acceleration and braking ramp.
      const u = (l[j][0] - l[a][0]) / dt, ramp = 0.15;
      const x = u < ramp ? u * u / (2 * ramp) : u > 1 - ramp ? 1 - ramp - (1 - u) ** 2 / (2 * ramp) : u - ramp / 2;
      const next = angle[a] + turn * x / (1 - ramp);
      l[j][8] += next - angle[j];
      angle[j] = next;
    }
    i = b;
  }
}

// Average the turret over equal time before and after each pose. Weight by elapsed
// time, since fast turns have many more recorded samples than steady movement.
// Keep short isolated reactions and the endpoints at gaps and life changes intact.
function settleGun(l, shots) {
  const tau = 2 * Math.PI, radius = 45;
  const angle = new Float64Array(l.length);
  for (let i = 1; i < l.length; i++) {
    const delta = l[i][8] - l[i - 1][8];
    angle[i] = angle[i - 1] + delta - tau * Math.round(delta / tau);
  }
  paceGun(l, angle, shots);
  for (let i = 1; i + 1 < l.length; i++) {
    const start = l[i][0] - radius, end = l[i][0] + radius;
    let a = i, b = i;
    while (a > 0 && l[a][0] > start && l[a][0] > l[a - 1][0] && l[a][0] - l[a - 1][0] < STEADY.hold) a--;
    while (b + 1 < l.length && l[b][0] < end && l[b + 1][0] > l[b][0] && l[b + 1][0] - l[b][0] < STEADY.hold) b++;
    if (l[a][0] > start || l[b][0] < end) continue;
    let sum = 0;
    for (let j = a; j < b; j++) {
      const t = l[j][0], next = l[j + 1][0];
      const lo = Math.max(start, t), hi = Math.min(end, next);
      const u = ((lo + hi) / 2 - t) / (next - t);
      sum += (hi - lo) * (angle[j] + u * (angle[j + 1] - angle[j]));
    }
    l[i][8] += sum / (2 * radius) - angle[i];
  }
}

/**
 * The recorder's own game stood or ran slowly for a while (his report 2026-12-12: "Ms.Support is glitching insanely" at 7:58 of a battle: his game made one frame a
 * second for 20 s there, so a tank that drove circles was written down once a second, and the replay let it stand for a second and leap 250 units, again and again).
 * A gap of `hold` ms or more between two samples means "it stood" only when the next one is where the last one was. Somewhere else (`moved` units): nothing is known of
 * the way between. Samples left alone between such gaps (fewer than `few` in a row) are taken out of l: one a second says nothing of a way. -> the ms in the middle of
 * each such gap that is left: cuts for replay-page.js track() (not known there: the curve through the sent places, or the game's own). `died`: the ms it was killed /
 * came back; a gap with one of them in it has its cut already.
 */
const LOST = { hold: 120, moved: 40, few: 4 };
function lostWays(l, died = []) {
  const gone = (a, b) => b[0] - a[0] >= LOST.hold && Math.hypot(b[1] - a[1], b[2] - a[2], b[3] - a[3]) > LOST.moved;
  const keep = [];
  for (let a = 0; a < l.length;) {
    let b = a;
    while (b + 1 < l.length && !gone(l[b], l[b + 1])) b++;
    if (b - a + 1 >= LOST.few || a === 0 || b === l.length - 1) for (let k = a; k <= b; k++) keep.push(l[k]);
    a = b + 1;
  }
  if (keep.length < l.length) l.splice(0, l.length, ...keep);
  const cuts = [];
  for (let k = 0; k + 1 < l.length; k++) if (gone(l[k], l[k + 1]) && !died.some((t) => t > l[k][0] && t <= l[k + 1][0])) cuts.push((l[k][0] + l[k + 1][0]) / 2);
  return cuts;
}

// Keep the full precision poses through smoothing, then write straight to
// the player's buffers. Large recordings can have over 100,000 poses.
function tankPose({ ms, pos: p, quat: q, turret: t }) {
  return [ms, p[0], p[1], p[2], q[0], q[1], q[2], q[3], t[0], t[1]];
}
function packPoses(groups, count) {
  const ms = new Float64Array(count), v = new Float32Array(count * 9);
  let i = 0, j = 0;
  for (const group of groups) for (const pose of group) {
    ms[i++] = pose[0];
    for (let k = 1; k <= 9; k++) v[j++] = pose[k];
  }
  return { ms, v };
}

/**
 * The other tanks as the recorder's game drew them (kind 9, his wish 2026-12-09: "why can't other tanks be as accurate?"; files recorded from then on): what the server
 * sends of a tank is its place 3 times a second, but his game moved it with its own physics in between, with the recoil of its shots and the way it rocks; the jumps where his
 * game put its guess right are softened with shorter windows in adaptive recordings. by: id (hex)
 * -> [[ms, x y z, rotation w x y z, turret, barrel]]. -> { ids ("low,high"), at (at[i] .. at[i + 1] = its samples), ms, v (9 each, like tank), cutAt, cuts (ms: it was
 * killed / came back, or the recorder's game lost its way there: lostWays(); cutAt[i] .. cutAt[i + 1]) }; a file without them: no ids. Where a tank has none (dead, far before the first one) the curve through what was sent stays.
 */
function drawnTanks(by, list, adaptive, shots) {
  const ids = [], at = [0], groups = [], cutAt = [0], cuts = [], died = new Map([...by.keys()].map((k) => [k, []]));
  for (const x of list) if (x.kind === 2 && (x.method === KILLED || x.method === SPAWNED) && died.has(x.obj)) died.get(x.obj).push(x.ms);
  for (const [hex, l] of by) {
    if (!/^[0-9a-f]{16}$/.test(hex)) continue;
    const id = BigInt(`0x${hex}`);
    ids.push([id, id >> 32n].map((y) => Number(BigInt.asIntN(32, y))).join());
    const lost = lostWays(l, died.get(hex));
    if (!adaptive) steady(l);
    else {
      // Separate lives even if the last wreck and first respawn samples are adjacent.
      let start = 0;
      for (const cut of [...died.get(hex), Infinity]) {
        let end = start;
        while (end < l.length && l[end][0] < cut) end++;
        const life = l.slice(start, end);
        steady(life, true);
        settleGun(life, shots.get(hex));
        start = end;
      }
    }
    groups.push(l);
    at.push(at.at(-1) + l.length); cuts.push(...died.get(hex).concat(lost).sort((a, b) => a - b)); cutAt.push(cuts.length);
  }
  return { ids, at: Uint32Array.from(at), ...packPoses(groups, at.at(-1)), cutAt: Uint32Array.from(cutAt), cuts: Float64Array.from(cuts) };
}

/**
 * Where the other players' Railgun shots went (his picture 2026-12-09, "it looks like horizontal aimbot": the barrel beside its own beam). What a game knows of another turret
 * is a guess between a few messages; in his file his own game had the barrel 4 degrees beside the shot half the time, over 15 for every tenth one, and the replay drew that.
 * The shot itself says where it went: fire = shooter 8, [the point in the world where the beam ended, 3 floats], [targets: how many, 8 each, how many again, a point on each
 * (seen from that tank)]. A shot that hit nothing at all has the shooter only, and what follows it in the packet (movement) isn't a point: the three floats count when they're
 * a place on a map (within 30 000 units, 5 000 up or down, no number that's almost nothing: what isn't a point reads as 1e-38 or so, a beam into the floor has -0.0002 as its
 * height; his file: 295 of 327). replay-page.js still leaves a barrel alone that would have to turn far.
 * If there's no map point, a hit can still supply an offset in the struck tank's
 * coordinates. Keep the target alongside it so playback can use its pose at firing.
 * -> { ids ("low,high": the shooters), at (at[i] .. at[i + 1] = its shots), ms, to (3 each), targets (shot index -> tank id for local points) }.
 */
function shotAims(list, drawn, mine) {
  const by = new Map(), sane = (v) => v.every((x) => Number.isFinite(x) && (x === 0 || Math.abs(x) > 1e-5)) && Math.abs(v[0]) < 30000 && Math.abs(v[1]) < 30000 && Math.abs(v[2]) < 5000 && v.some((x) => Math.abs(x) > 50);
  let d = null;
  for (const x of list) {
    if (x.kind === 0) d = packetBytes(x.data);
    if (x.kind !== 2 || x.method !== FIRE[1] || !d || !(x.at >= 0) || x.at + 20 > d.length) continue;
    const who = ID(d, x.at), at = x.at + 8;
    if (/^0+$/.test(who)) continue;
    const point = p => [0, 4, 8].map(o => d.readFloatBE(p + o));
    let to = point(at), target = null;
    if (!sane(to)) {
      // [count][8-byte ids][same count][12-byte hit points]. Reject unrelated
      // bytes after a miss, including the next command in the same packet.
      const count = d[at], points = at + 1 + count * 8;
      if (!drawn || !count || count > 12 || points + 1 + count * 12 > d.length || d[points] !== count) continue;
      target = ID(d, at + 1);
      if (target === who || (target !== mine && !drawn.has(target))) continue;
      to = point(points + 1);
      if (!to.every(Number.isFinite) || Math.hypot(...to) > 600) continue;
    }
    if (!by.has(who)) by.set(who, []);
    by.get(who).push({ ms: x.ms, to, target });
  }
  const ids = [], at = [0], ms = [], to = [], targets = {};
  const key = hex => {
    const id = BigInt(`0x${hex}`);
    return [id, id >> 32n].map(y => Number(BigInt.asIntN(32, y))).join();
  };
  for (const [hex, l] of by) {
    ids.push(key(hex));
    for (const s of l) {
      if (s.target) targets[ms.length] = key(s.target);
      ms.push(s.ms); to.push(...s.to);
    }
    at.push(ms.length);
  }
  return { ids, at: Uint32Array.from(at), ms: Float64Array.from(ms), to: Float32Array.from(to), targets };
}

/*
 * A LATER ROUND (he stayed in the battle and it began again; his question 2026-12-09: "why can't every round simply be treated as a new round?"). Its file begins with
 * everything but movement since he joined, because some of it still counts: who is there, with what tank, the chat. Most of it doesn't: an hour of kills, shots and
 * tanks coming back, and the game went through all of it before the replay opened and at every jump back (his 4th round: 4321 s, 11 421 packets in front of the round).
 * So what belongs to ONE LIFE of a tank is left out up to the last fighting before the round: a new round puts every tank in again and counts from nothing. And the
 * time between what's left is closed to `gap`. A packet can only go whole (its optional map is for all its commands), so it goes when all of its commands are of
 * that kind; one command not in LIFE keeps it. Nothing after the last fighting is touched: the round's end, the results, what begins the new round (the numbers set
 * back, 0.3 s before it in his files, the fighting ended 30 s before).
 * LIFE, from the game's script (.cache/replay/weapons.js <script> 0 99999999: each model's messages), what goes to
 * - a tank: spawn + what gets it ready, its speeds (sent with every spawn), active, health, kill, push, self-destruct, temperature, critical hit, damage numbers, who hit
 *   it; its effects (on, off, all off: the server sends "all off" with a death) and their look
 * - an effect's own object: on, off
 * - a turret: every shot / aiming / on - off message of every turret (what they get: SHOTS' and Shaft's too)
 * - the battle: the numbers that change with a kill (all of them come again when a round begins), the flag a killed tank lets go of
 * NOT in it, so it stays: tanks coming and going, equipment, flags taken / returned / brought home, points, mines, boxes, overdrive charge, drones, chat, anything unknown.
 * SEEN only with Railgun (his three later rounds, flags): the same picture 5 minutes into the round with and without, 0 errors. Other turrets, supplies: from the script.
 * -> { list, meta (from moved by what was closed), says ('' = not a later round) }. list's records are new objects where their time changed.
 */
const TANK_LIFE = [SPAWNED, '6dc63e0a4209b5c9', '7ef6b246525cb3ee', '437b3755b6cb856a', '297d8dcfcab30f91', KILLED, '30a02c53285f5af9', '5876abc036af71a1', '7bcaf340e9dfccdd',
  '0978d52a126ef183', '162aba28333e3558', '4eac34910a67150a', '6cadc1e034bd55c1', '576db4e75892a588', '21ac80433d363f71', '7b2060c1b0b9f7e1', '0097100b089139a5', '3976765ab738bd1e',
  '518df28bdc089bfa', '25e45c90d72c2a59', '08ec278bb74b69a3'];
const BATTLE_LIFE = ['78db3b4f82912593', '5835cf9eafb37b61', '5e4542cfc696c7f1', '3607ed1cf926ad3d'];
// (turrets, beside SHOTS / FIRE / SHAFT / SCOPE: Isida, laser pointer, Tesla + its ball, Magnum, Hammer, rockets, Vulcan, Gauss, Ricochet, Tsunami, Terminator, Bonk)
const GUN_LIFE = [...Object.values(SHOTS).map((x) => x[0]), FIRE[1], SHAFT.fire, ...Object.values(SCOPE), '16cd0c1c2e4a29d6',
  '17165d6b6c5197ef', '550865f5d815bbbe', '344abb86421f7d00', '17166b6ba84d85f9', '7c67f4d0a0f264f3', '3efa7a134f73b5dd', '67bb7025f857cf05', '3ba407fb1d120390',
  '65cbd5be0e7df0d2', '63916dda4ea9859d', '573111fb4c9fab6b', '5415d458f4daef46', '68a475054bc189f6', '77b55cfa65611d7a', '23d6855d3eb49304',
  '4f826a4f49669f70', '05b178710ee1fcc5', '2e825c9a2430e563', '6356e25a91357d85', '13ef196836b2448e', '01c90b6a9fcd58b0', '103721cb119b2ae9', '7509bb991bda9d92',
  '2f8290480efd628d', '1b522c39864ea676', '30a1d1a638217a22', '7b29698408562091', '57a847913623a09b', '24f35ad039521aeb', '203068d5ae6af6fb',
  '48f238ff8e58e5d8', '26efeda52ce0b2fc', '61d73a6606d6171e', '68a1088ab44800a8', '68a1088ab444b7a0', '166423faf4a4f4d2', '4384d49f1e2ba4fa', '1664219ae80261c4', '79c35e11ed329800'];
const LIFE = new Set([...TANK_LIFE, ...BATTLE_LIFE, ...GUN_LIFE]), FOUGHT = new Set([KILLED, SPAWNED, ...GUN_LIFE]);
/**
 * Until when a jump still needs a packet whose commands are all LIFE -> Map: its number in list -> ms (Infinity: always). A long jump leaves such a packet out
 * when what it says is over before the jump's last seconds begin (replay-page.js feed: light 2, until), like old movement: a tank's earlier lives, numbers that
 * were told again since, shots long over. Each command by what it is:
 * - a tank's life (spawn, health, kill ...): until that tank's next life begins (its next spawn; prepareToSpawn belongs to the spawn right after it)
 * - a player's numbers 5835cf (deaths, kills, score: all of them each time, the player's id at byte 10): until his next ones; the fund 78db3b: until the next;
 *   a team's list 5e4542 (its team in the last 4 bytes): until that team's next
 * - a turret's shots: not at all (over when they're over)
 * - the flag a killed tank lets go of (3607ed): always
 * A packet goes whole or not at all (its optional map covers all its commands). One that stays for good and says something of a tank's life (a kill that
 * dropped the flag, one with another command beside it): that life's spawn stays for good too, so the game never hears of the death of a tank it never saw come.
 * Seen on his files (2026-12-11, notes/replay.md "FASTER JUMPS"): the same tanks, players' numbers and picture at the goal as with everything fed, 0 errors.
 */
const PREPARE = '6dc63e0a4209b5c9', STAT = '5835cf9eafb37b61', FUND = '78db3b4f82912593', TEAM_LIST = '5e4542cfc696c7f1', FLAG_DROP = '3607ed1cf926ad3d';
function lifeNeeds(list) {
  const out = new Map(), GUN = new Set(GUN_LIFE), TANK = new Set(TANK_LIFE);
  const next = new Map(), next2 = new Map(); // (next: a key -> when it comes the next time, going backwards; next2: the time after that)
  const whole = new Set(), before = new Set(); // (tanks whose life here has to stay whole: back to its spawn; then the prepareToSpawn in front of that)
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].kind !== 0) continue;
    const x = list[i], cmds = [];
    for (let j = i + 1; j < list.length && list[j].kind === 2; j++) cmds.push(list[j]);
    if (!cmds.length) continue;
    let need = cmds.every((c) => LIFE.has(c.method)) ? x.ms : null;
    const keys = [];
    cmds.forEach((c, k) => {
      const end = k + 1 < cmds.length ? cmds[k + 1].at : x.data.length;
      let key = null, at = Infinity;
      if (GUN.has(c.method)) at = x.ms;
      else if (c.method === STAT) key = c.at + 18 <= x.data.length ? `s${ID(x.data, c.at + 10)}` : null;
      else if (c.method === FUND) key = 'f';
      else if (c.method === TEAM_LIST) { const e = c.at + 1 + x.data[c.at] * 18; key = e + 4 <= end ? `t${x.data.subarray(e, e + 4).toString('hex')}` : null; } // (how many, 18 bytes each, the team)
      else if (c.method === FLAG_DROP) at = Infinity;
      else if (TANK.has(c.method)) {
        const m = c.method === PREPARE ? next2 : next;
        at = m.has(`l${c.obj}`) ? m.get(`l${c.obj}`) : Infinity;
        if (c.method === PREPARE ? before.has(c.obj) : whole.has(c.obj)) at = Infinity;
      }
      if (key) { at = next.has(key) ? next.get(key) : Infinity; keys.push(key); }
      if (need != null) need = Math.max(need, at);
    });
    // (it stays for good: so does the rest of every life it says something of, back to that life's spawn)
    const stays = need == null || need === Infinity;
    for (const c of cmds) {
      if (!TANK.has(c.method)) continue;
      if (c.method === SPAWNED) {
        if (stays || whole.has(c.obj)) before.add(c.obj); else before.delete(c.obj);
        whole.delete(c.obj); keys.push(`l${c.obj}`);
      } else if (c.method === PREPARE) { if (stays) before.add(c.obj); }
      else { before.delete(c.obj); if (stays) whole.add(c.obj); }
    }
    for (const k of keys) { if (next.has(k)) next2.set(k, next.get(k)); else next2.delete(k); next.set(k, x.ms); }
    if (need != null) out.set(i, need);
  }
  return out;
}
// (least: a round that begins later than this into the file is a later one; before: fighting counts up to this long before the round, what sets the numbers back comes right before it)
const ROUND = { least: 120000, gap: 1000, before: 3000 };
// A later file replays earlier setup, including all earlier results. Old
// recordings timestamped Continue on the next history tick. Match the actual
// finish/start pair to that tick or to the camera starting on those results.
// Only the battle's own commands count. Preserve whole packets on either side.
function recordedRound(list, meta) {
  const first = list.find(x => x.kind === 1);
  if (first?.data.length !== 41) return { list };
  const battle = ID(first.data, 33), end = list[list.length - 1].ms;
  const hint = Number.isFinite(meta.from) && Number.isFinite(meta.start) ? meta.from - meta.start : -1;
  const camera = list.find(x => x.kind === 3)?.ms;
  const at = Math.max(camera ?? -1, hint >= 0 && hint < end ? hint : -1);
  if (at < 0) return { list };
  let packet = -1, finish = null, start = null;
  for (let i = 0; i < list.length; i++) {
    const x = list[i];
    if (x.kind === 0) packet = i;
    if (x.kind !== 2 || x.obj !== battle || packet < 0) continue;
    if (x.method === FINISH) finish = x.ms;
    if (x.method !== ROUND_START || finish == null || x.ms <= finish) continue;
    if (finish > at) {
      // The old recording caught the next round before the history poll.
      if (list[packet - 1]?.ms > at) return { list: list.slice(0, packet), start };
      break;
    }
    if (x.ms < end && (x.ms <= at || camera >= finish)) {
      start = x.ms;
    }
    finish = null;
  }
  return { list, start };
}
function laterRound(list, meta = {}, start = null) {
  const same = { list, meta, says: '' };
  const round = Number.isFinite(meta.from) && Number.isFinite(meta.start) ? meta.from - meta.start : -1;
  if (!list.length || round < ROUND.least || round >= list[list.length - 1].ms) return same;
  let last = -1;
  const before = Math.min(round, start ?? round) - ROUND.before;
  for (const x of list) { if (x.ms >= before) break; if (x.kind === 2 && FOUGHT.has(x.method)) last = x.ms; }
  if (last < 0) return same;
  const first = list.find((x) => x.kind === 1), kept = [];
  let gone = false, ins = 0, packets = 0, bytes = 0;
  for (const [i, x] of list.entries()) {
    if (x.ms > last) { kept.push(x); continue; }
    if (x.kind === 0) {
      // (its commands are listed right behind it; none = movement only, but for the first two, which build the battle)
      let all = true;
      for (let j = i + 1; all && j < list.length && list[j].kind === 2; j++) all = LIFE.has(list[j].method);
      gone = ++ins > 2 && all;
    } else if (x.kind === 1) gone = x !== first && !(x.data.length >= 20 && ID(x.data, 8) === LOADED); // (his own: only the answers the game waits for)
    else if (x.kind !== 2) gone = false;
    if (!gone) kept.push(x); else if (x.kind < 2) { packets++; bytes += x.data.length; }
  }
  if (!packets) return same;
  let cut = 0, was = null;
  const out = kept.map((x) => {
    if (was != null && x.ms - was > ROUND.gap) cut += x.ms - was - ROUND.gap;
    was = x.ms <= last ? x.ms : null;
    return cut ? { ...x, ms: x.ms - cut } : x;
  });
  const s = (ms) => Math.round(ms / 1000);
  return { list: out, meta: { ...meta, from: meta.from - cut }, says: `a later round: ${packets} packets (${Math.round(bytes / 1024)} KB) of the fighting before it left out, ${s(cut)} s closed: it begins ${s(round - cut)} s into the file instead of ${s(round)} s` };
}

/**
 * -> { space (the battle's id, 8 bytes), ms / kind / at (one per step, at[i] .. at[i + 1] = its bytes; kind 0 = a packet for the game, 1 = wait for its
 * "loaded" with the number in these 4 bytes, 2 = Shaft's scope: 0 = being opened, 1 = shot through it), light (1 = movement only, 2 = nothing but tanks' lives / numbers (lifeNeeds): a jump leaves the old ones out), until (ms: up to
 * there it has a tank's newest place, turret or tracks, or its life / those numbers still count, so a jump to before that keeps it), bytes, camMs, cam (6 per camera: x y z, pitch roll yaw), tankMs, tank (9: x y z, rotation w x y z, turret
 * angle, barrel), tankCuts (ms: the own tank was killed, came back), reborn (ms: a tank was killed that came back later) + rebornOf (which tank, a number each), ways (the other tanks', otherWays), again (places a jump tells the game once more, placedAgain), kills (who was killed when, by whom: fights), lives (every tank's deaths and returns: lives), marks (the timeline's other highlights: highlights), names ("low,high" -> name, from the match history entry), seen (the other tanks as drawn, drawnTanks), aims (where their Railgun shots went, shotAims), zoomMs, zoom (1: field of view), fillMs, fill (1: the reload bar, 0 - 1), aimMs, aim (3: Shaft's reticle), dotMs, dot (1: the dot's height, 0 - 1), userMs, user (6: the recorder's XP, rank, its lowest / highest XP, premium, normalized rank: the box at the top left), fpsMs, fps (4: the recorder's FPS, ping, their colours: the FPS & ping box), from (ms: where the round begins), end (ms), trim (a later round: what was left out, for the log; else '') }.
 * list: records(), meta: the file's. Throws when there's no battle in it.
 */
function tape(all, about = {}) {
  const selected = recordedRound(all, about);
  const { list: records, meta, says: trim } = laterRound(selected.list, about, selected.start);
  const first = records.find((x) => x.kind === 1);
  if (!first || first.data.length !== 41 || first.data[0] !== 3) throw new Error('no battle in it');
  const move = selected.list.find((x) => x.kind === 1 && x !== first && x.data.length >= 16 && ID(x.data, 8) === MOVE);
  const me = move ? Buffer.from(move.data.subarray(0, 8)) : null;
  const ms = [], kind = [], light = [], until = [], parts = [], camMs = [], cam = [], zoomMs = [], zoom = [], fillMs = [], fill = [], aimMs = [], aim = [], dotMs = [], dot = [], userMs = [], user = [], fpsMs = [], fps = [];
  let way = [];
  const drawn = new Map(), adaptive = meta.motion === 1;
  // Extract the separate tracks once. Every packet analysis below uses the
  // same indices without walking the much larger set of motion samples.
  const list = [];
  let ins = 0;
  for (const x of records) {
    if (x.kind <= 2) { list.push(x); if (x.kind === 0) ins++; }
    else if (x.kind === 3) { camMs.push(x.ms); cam.push(...x.pos, ...x.rot); }
    else if (x.kind === 4) way.push(tankPose(x));
    else if (x.kind === 5) { zoomMs.push(x.ms); zoom.push(x.fov); }
    else if (x.kind === 6) { fillMs.push(x.ms); fill.push(x.fill); }
    else if (x.kind === 7) { aimMs.push(x.ms); aim.push(...x.aim); }
    else if (x.kind === 8) { dotMs.push(x.ms); dot.push(x.dot); }
    else if (x.kind === 10 && Array.isArray(x.user) && x.user.length === 6) { userMs.push(x.ms); user.push(...x.user); }
    else if (x.kind === 11 && Array.isArray(x.fps) && x.fps.length === 4) { fpsMs.push(x.ms); fps.push(...x.fps); }
    else if (x.kind === 9) { if (!drawn.has(x.id)) drawn.set(x.id, []); drawn.get(x.id).push(tankPose(x)); }
  }
  if (ins < 2) throw new Error('no battle in it');
  // Keep the final timestamp for team markers even if recording stopped
  // after the first camera but before the next packet.
  if (records.at(-1).kind > 2) list.push(records.at(-1));
  const add = (t, k, b, l = 0) => { ms.push(t); kind.push(k); light.push(l); until.push(0); parts.push(b); };
  /*
   * A jump leaves old movement out, but not what a tank said last: one that has stood somewhere for a minute would be where it came into the battle, its turret straight on.
   * The step just added says these things ([object, method]): each one's step before it is the newest until now.
   */
  const newest = new Map();
  const says = (l) => {
    const s = ms.length - 1;
    for (const [obj, m] of l || []) {
      if (!STATE.has(m)) continue;
      const was = newest.get(obj + m);
      if (was != null) until[was] = Math.max(until[was], ms[s]);
      newest.set(obj + m, s);
    }
  };
  const { places, sure } = placesOf(list);
  const rail = railHealth(list, me), f32 = (v) => { const b = Buffer.alloc(4); b.writeFloatBE(v); return b; };
  const needs = lifeNeeds(list);
  let got = 0;
  for (const [i, x] of list.entries()) {
    // (the recorder lists every command that isn't movement behind its packet: none there = movement only)
    if (x.kind === 0) { add(x.ms, 0, frame(x.bits, x.map, x.data), ++got > 2 && !(list[i + 1] && list[i + 1].kind === 2) ? 1 : 0); says(sure.get(i));
      if (got > 2 && needs.has(i)) { const s = ms.length - 1; light[s] = 2; until[s] = Math.max(until[s], needs.get(i)); } // (nothing but tanks' lives / numbers: needed until then, lifeNeeds)
      // (an enemy's health after this packet's shots, as the server would say it: a bit for "written out", the tank, the method, a float)
      if (rail.ok) for (const [obj, hp] of rail.at.get(i) || []) add(x.ms, 0, frame(1, Buffer.from([0]), Buffer.concat([hex(obj), hex(HEALTH), f32(hp)])));
    }
    else if (x.kind === 1 && x !== first) {
      if (x.data.length >= 20 && ID(x.data, 8) === LOADED) { add(x.ms, 1, x.data.subarray(16, 20)); continue; }
      const what = x.data.length >= 16 ? ID(x.data, 8) : '';
      if (what === SHAFT.open) add(x.ms, 2, Buffer.from([0]));
      if (what === SHAFT.aimed) add(x.ms, 2, Buffer.from([1]));
      const m = ownMessage(x, me);
      if (m) { add(x.ms, 0, frame(...m), OWN[what] ? 1 : 0); if (OWN[what]) says([[ID(x.data, 0), OWN[what][0]]]); }
    }
  }
  for (const s of newest.values()) until[s] = Infinity;
  // (the own tank's deaths and returns: nothing is written of it in between)
  const mine = me ? me.toString('hex') : '', tankCuts = list.filter((x) => x.kind === 2 && x.obj === mine && (x.method === KILLED || x.method === SPAWNED)).map((x) => x.ms);
  // (kills of tanks that came back, and whose: a jump's far step ends right after a tank's last one. Some far steps with a kill somewhere in them left the tank, once back, without its turret and name for good)
  const dead = new Map(), reborn = [], nth = new Map();
  for (const x of list) {
    if (x.kind !== 2) continue;
    if (x.method === KILLED) dead.set(x.obj, x.ms);
    else if (x.method === SPAWNED && dead.has(x.obj)) {
      if (!nth.has(x.obj)) nth.set(x.obj, nth.size);
      reborn.push([dead.get(x.obj), nth.get(x.obj)]); dead.delete(x.obj);
    }
  }
  reborn.sort((a, b) => a[0] - b[0]);
  if (!way.length) way = ownWay(list);
  if (!dot.length) for (const [t, h] of madeDot(camMs, cam, way)) { dotMs.push(t); dot.push(h); }
  const at = new Uint32Array(parts.length + 1);
  parts.forEach((p, i) => { at[i + 1] = at[i] + p.length; });
  const end = list[list.length - 1].ms, cam0 = camMs.length ? camMs[0] : 0;
  // (a later round's file begins with what built the battle; its first camera = the round before it was over)
  const round = Number.isFinite(meta.from) && Number.isFinite(meta.start) ? meta.from - meta.start : -1;
  const cut = selected.list[selected.list.length - 1].ms - end;
  const from = Math.max(cam0, selected.start != null ? selected.start - cut : round >= 0 && round < end ? round : 0);
  const player = whose(meta);
  correctDamage(player.my, rail.indicators, from);
  const own = packPoses([way], way.length);
  return { space: new Uint8Array(first.data.subarray(33, 41)), ms: Float64Array.from(ms), kind: Uint8Array.from(kind), light: Uint8Array.from(light), until: Float64Array.from(until), at, bytes: new Uint8Array(Buffer.concat(parts)),
    adaptive, camMs: Float64Array.from(camMs), cam: Float32Array.from(cam), tankMs: own.ms, tank: own.v, tankCuts: Float64Array.from(tankCuts), reborn: Float64Array.from(reborn, (x) => x[0]), rebornOf: Uint16Array.from(reborn, (x) => x[1]), ways: otherWays(places, adaptive, drawn, from), again: placedAgain(places), kills: fights(list, from), lives: lives(list), marks: highlights(list, me, meta, from), seen: drawnTanks(drawn, list, adaptive, rail.shots), aims: shotAims(list, adaptive ? drawn : null, mine),
    zoomMs: Float64Array.from(zoomMs), zoom: Float32Array.from(zoom), fillMs: Float64Array.from(fillMs), fill: Float32Array.from(fill),
    aimMs: Float64Array.from(aimMs), aim: Float32Array.from(aim), dotMs: Float64Array.from(dotMs), dot: Float32Array.from(dot), userMs: Float64Array.from(userMs), user: Float64Array.from(user), fpsMs: Float64Array.from(fpsMs), fps: Float64Array.from(fps), from, end, trim, rail: { ok: rail.ok, says: rail.says, guns: rail.ok ? rail.guns : null }, ...player };
}
// Older HUDs counted every positive indicator. Only correct the playback copy when this round reproduces the saved totals.
function correctDamage(my, indicators, from) {
  if (!my) return;
  const all = indicators.filter(x => x.ms >= from), hits = all.filter(x => x.damage);
  const total = list => Math.round(list.reduce((sum, x) => sum + x.amount, 0));
  const crits = list => list.filter(x => x.crit).length;
  if (all.length === hits.length || my.hits !== all.length || my.dealt !== total(all) || my.crits !== crits(all)) return;
  my.dealt = total(hits);
  my.hits = hits.length;
  my.crits = crits(hits);
}
/** The recorder's own numbers of the battle (its match history entry), only numbers: they're written into the page. */
function numbers(my) {
  if (!my || typeof my !== 'object') return null;
  const some = (o, key) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => key.test(k) && Number.isFinite(v)));
  return { ...some(my, /^(dealt|hits|crits|taken|healed|dist)$/), sup: some(my.sup, /^[A-Z_]{1,30}$/), multi: some(my.multi, /^\d{1,2}$/) };
}
/** The same signed low/high pair is used by the manager and the running game's tank map. */
function playerKey(hex) {
  if (typeof hex !== 'string' || !/^[0-9a-f]{1,16}$/i.test(hex)) return '';
  const v = BigInt('0x' + hex);
  return v ? [v, v >> 32n].map(y => Number(BigInt.asIntN(32, y))).join() : '';
}
/** Whose eyes: the recorder's id as the game's number ([low, high], null = not in the file), is he in team Alfa, his numbers. */
function whose(meta) {
  const e = meta.entry && typeof meta.entry === 'object' ? meta.entry : {};
  const p = (Array.isArray(e.players) ? e.players : []).find((x) => x && x.me === true) || {};
  const id = [p.id, e.acc].find((x) => typeof x === 'string' && /^[0-9a-f]{1,16}$/i.test(x));
  const n = id ? BigInt(`0x${id}`) : 0n;
  // (everybody's name, also of those who left before the moment one looks at: the highlights' texts)
  const names = {}, sides = {};
  for (const q of (Array.isArray(e.players) ? e.players : []).slice(0, 100)) {
    const key = playerKey(q?.id);
    if (!key || typeof q.name !== 'string') continue;
    names[key] = q.name.slice(0, 40);
    if (['TEAM_A', 'TEAM_B'].includes(p.team) && ['TEAM_A', 'TEAM_B'].includes(q.team)) sides[key] = q.team === p.team ? 1 : 2;
  }
  // The recorded end screen can outlast some players' connections. Use only
  // the two final numbers from history, never arbitrary replay text in the HUD.
  const placing = ['win', 'loss', 'draw', 'dm'].includes(e.result) && Number.isInteger(e.place) && Number.isInteger(e.of)
    && e.place > 0 && e.place <= e.of && e.of <= 100 ? { place: e.place, of: e.of } : null;
  return { me: n ? [Number(BigInt.asIntN(32, n)), Number(BigInt.asIntN(32, n >> 32n))] : null, alfa: p.team === 'TEAM_A', my: numbers(e.my), placing, names, sides };
}

/**
 * How many players may be in a team (a battle without teams: in all), or 0: in what builds the battle, StatisticsModelCC: ... map's name, matchmaking (0 / 1), the number
 * (4 bytes), mode's name ("CTF") ... A text = its length, then its bytes.
 */
function maxPeople(list, map) {
  const name = Buffer.from(String(map || ''));
  if (!name.length) return 0;
  let packets = 0;
  for (const x of list) {
    if (x.kind !== 0) continue;
    if (++packets > 20) break;
    const d = x.data;
    for (let i = d.indexOf(name, 1); i > 0; i = d.indexOf(name, i + 1)) {
      const at = i + d[i - 1]; // (behind the name; it may be longer than the map's own)
      if (d[i - 1] < name.length || at + 6 > d.length || d[at] > 1) continue;
      const n = d.readUInt32BE(at + 1), len = d[at + 5];
      if (n > 0 && n <= 50 && len > 1 && len <= 20 && /^[A-Z][A-Za-z ]+$/.test(d.toString('latin1', at + 6, at + 6 + len))) return n;
    }
  }
  return 0;
}

module.exports = { playerKey, lostWays, tape, lives, lifeNeeds, highlights, teamsFull, PEOPLE, MARK, FLAG, GOLD, FINISH, laterRound, ROUND, steady, STEADY, maxPeople, railHealth, frame, LOADED, OWN, SHOTS, FIRE, SHAFT, SCOPE, MOVES, ALIAS, KILLED, SPAWNED };
