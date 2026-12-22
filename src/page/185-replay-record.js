// Replay scoreboards use the opening account's current friends. Only return flags
// for recorded players. The replay has no login, profile URL or live game store.
async function replayPlayerAction(action, players) {
  const nav = window.__tkNav, store = lobbyStore(), p = players[0];
  if (!store || !nav || !p) return null;
  if (action === 'profile') {
    const url = window.__tkProfile && window.__tkProfile(store, encodeURIComponent(p.name));
    if (!url || !/^https:\/\/(?:[a-z0-9-]+\.)*tankionline\.com\//i.test(url)) return null;
    ipcRenderer.send('tk:open-profile', url);
    return true;
  }
  // An explicit zero from the game means the player has left the recorded clan.
  const clans = histClans(true);
  const clanId = x => clans.get(x.id)?.hex ?? x.cid;
  if (action === 'marks') {
    const friends = histFriends();
    return players.map(x => ({ friend: friends.has(x.id), clan: !!clanId(x) && clanId(x) !== '0' }));
  }
  if (action !== 'clan') return null;
  const me = nav.me(store), live = clans.get(p.id);
  const cid = clanId(p);
  if (!me || !cid || cid === '0') return null;
  if (nav.inBattle(store) && gameScreen(store) === 'Battle') return 'battle';
  // The game's own clan uses the footer. For other clans use the same flow as
  // match history, preferring the current membership over a recorded clan ID.
  if (cid === clans.get(longHex(me.id))?.hex || (me.clan && p.id === longHex(me.id))) {
    footRun(3);
  } else {
    const id = live?.long || hexLong(cid, me.id);
    if (!id || !nav.showClan) return null;
    nav.showClan(store, id);
  }
  for (let i = 0; i < 55; i++) {
    if (/^Lobby\.(Self)?Clans(?:\.|$)/.test(gameScreen(store))) return true;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return null;
}
ipcRenderer.on('tk:replay-players', async (_event, token, action, players) => {
  let answer = null;
  try { answer = await replayPlayerAction(action, players); } catch (e) { hud.warn('replay player', e); }
  ipcRenderer.send('tk:replay-players-result', token, answer);
});

/* ------------------------------------------------------------------ replays: the recorder (0.3.1, stage 1 of notes/replay.md)
 * With the setting "replays" on, every battle is recorded: the packets its connection brings, what your own tank sends (the server doesn't
 * send that back to you), your camera and zoom, your reload bar, and your tank and the others' as you saw them. Only reading: nothing is sent, asked for or changed. One file per round = per match history entry,
 * from joining to leaving, or to 10 s after the results came; main.js writes it (src/replays.js: the file format).
 *
 * - Which connection: each one opens with a packet of its own ([3, session hash, id]); a battle's has the battlefield model's id in the first
 *   thing that comes in. Every other connection (login, lobby, chat) is left alone from then on. The session hash is never kept.
 * - Of what you send only what the tank, hull and turret objects send is kept, and "loaded" (the replay has to wait there). The rest goes to
 *   the battle itself: chat, pings, your graphics card and settings: not for a file that can be shared.
 * - A later round needs what built the battle (players, tanks, flags): everything but movement is kept since you joined (base) and starts its file.
 */
const REC = { by: new WeakMap(), cur: null, tank: null, fill: null, aim: null, dot: null, who: new WeakMap(), others: new Map() }; // (tank: your hull and turret, drawn in this frame; fill: your reload bar, 0 - 1; aim: Shaft's reticle in the scope; dot: how high the one in the middle stands, 0 - 1)
// (ids of the game's protocol: the same in every game version so far, a unit test looks for them in the script. Movement: not in base)
const REC_MOVE = new Set(['513e03aef8d44344', '1b097f994d858f42', '7c8ee3ef8df4715b', '6e9c40477fdfadcc', '0bde1279d5073770', '313e2d3c89ad6cb1', // in (the last one: ping's answer)
  '44eb92059fda7def', '711e4f0028314036', '7e58df31d0eab62d', '6852c2c4158e67ff', '1e6f085027515223']); // out
const REC_LOADED = '19368b1c6aca5814';
// Incoming weapons that put the shooter's id first. The patch worker and
// sandboxed preload can't import replay-tape. Tests check these against its
// Railgun, Shaft and SHOTS decoders, like REC_MOVE above.
const REC_SHOOTERS = new Set(['0537d624f028b5c6', '728f5db695375bde', '1db76ecf1c560691', '114630e913eae172',
  '311412f414f11500', '4cd69e23cc96e078', '42d9e697a0608ef4', '1a234bf188319504', '0ab9e5f6e93da710',
  '2c0366276d755778', '655dd7af94bf24ce', '7a4e71195c92c07a', '7602d61bbcfe2826', '57a8438d307deb12', '2d4df0aef9b9bd25']);
const REC_FINISH = '5d96382b26309b29', REC_START = '78da1f38696374f4';
const REC_RESULT_MS = 10000, REC_SEND_MS = 5000, REC_MAX = 40e6, REC_BASE_MAX = 16e6;

/* a growing list of records; last = its last record's time (ms since the connection opened), had = its last camera (3), tank (4), zoom (5), reload bar (6), Shaft's reticle (7) */
function recWriter() { return { buf: new Uint8Array(8192), n: 0, last: 0, had: { 3: [0, 0, 0, 0, 0, 0], 4: [0, 0, 0, 0, 0, 0, 0, 0, 0], 5: [0], 6: [0], 7: [0, 0, 0], 8: [0], 10: [0, 0, 0, 0, 0, 0], 11: [0, 0, 0, 0] }, who: new Map() }; }
// (who: the other tanks this list has named: their player's id (hex) -> { n: its number, had: its last numbers })
function recCopy(w) { return { buf: w.buf.slice(0, Math.max(8192, w.n)), n: w.n, last: w.last, had: { ...w.had }, who: new Map([...w.who].map(([k, o]) => [k, { n: o.n, had: o.had }])) }; }
function recRoom(w, k) {
  if (w.n + k <= w.buf.length) return;
  const b = new Uint8Array(Math.max(w.buf.length * 2, w.n + k));
  b.set(w.buf.subarray(0, w.n));
  w.buf = b;
}
function recNum(w, v) {
  recRoom(w, 6);
  while (v > 127) { w.buf[w.n++] = (v % 128) | 128; v = Math.floor(v / 128); }
  w.buf[w.n++] = v;
}
function recBytes(w, b) { recRoom(w, b.length); w.buf.set(b, w.n); w.n += b.length; }
function recHead(w, kind, ms) {
  recRoom(w, 1);
  w.buf[w.n++] = kind;
  recNum(w, Math.max(0, ms - w.last));
  w.last = Math.max(w.last, ms);
}
/** A packet with its commands (p: recPacket). */
function recWrite(w, p) {
  recHead(w, p.dir, p.ms);
  recNum(w, p.bits);
  recNum(w, p.data.length);
  recBytes(w, p.map);
  recBytes(w, p.data);
  for (const c of p.cmds) { recHead(w, 2, p.ms); recBytes(w, c.ids); recNum(w, c.at); }
}
const recHex = (b, at) => { let s = ''; for (let i = at; i < at + 8; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16); return s; };
/** Record battles: 'never', 'manual' (recorded, kept when you say so: the end screen's button, the notice after the battle), 'always' (0.3.1, his wish 2026-12-10;
 * before: the switch replays, which still decides while replayMode is '': on = always, else manual, the default since 2026-12-11, his wish). */
function recMode() { return ['never', 'manual', 'always'].includes(settings.replayMode) ? settings.replayMode : settings.replays === true ? 'always' : 'manual'; }
const recOn = () => recMode() !== 'never' && settings.matchHistory !== false;
let recDirEl = null; // (F8's replays folder row: how far moving them is, from main.js)
ipcRenderer.on('tk:replay-moving', (_e, m) => {
  if (!recDirEl || !recDirEl.isConnected || !m) return;
  // (over: the row that asked hears it from its own answer; one made meanwhile, F8 opened again, asks how things are now)
  if (m.over) { if (!recDirEl._asking && recDirEl._again) recDirEl._again(); return; }
  if (Number.isFinite(m.done) && Number.isFinite(m.all)) recDirEl.textContent = `Moving ${m.done} of ${m.all} replays…`;
});
// (main.js: this round's recording couldn't begin, the chosen replays folder can't be reached (its drive is gone): said once, nothing more is sent, no Save replay for it)
ipcRenderer.on('tk:replay-off', (_e, key) => {
  if (typeof key !== 'string' || !recKeys.delete(key)) return;
  if (REC.cur && REC.cur.key === key) recDrop(REC.cur);
  toast('Not recording: the replays folder can\'t be reached', 4000);
});
ipcRenderer.on('tk:replay-failed', (_e, key, reason, partial) => {
  const c = REC.cur;
  if (!recKeys.has(key) || c?.failedKey === key) return;
  if (c?.key === key) c.failedKey = key;
  if (!partial) recKeys.delete(key);
  const why = reason === 'full' ? 'Disk full' : reason === 'limit' ? 'Replay too large' : 'Couldn’t write replay';
  toast(why + (partial ? '. Recording stopped early.' : '. This round isn’t being recorded.'), 6000);
});
// The results can appear in both streams. Once Continue starts the next
// round, only that stream gets the new packets and camera samples.
const recEach = (c, f) => { if (!c.next || c.roundAt == null) f(c.out); if (c.next) f(c.next); };
const recDrop = (c) => { c.off = true; c.out = c.next = c.base = c.pend = c.writer = c.write = null; if (REC.cur === c) { REC.cur = null; REC.others.clear(); } };
/** The packets since the last one that came in, now that its commands are known (what the game sends while it reads one waits behind it). */
function recCommit(c) {
  const l = c.pend;
  if (!l || !l.length) return;
  c.pend = [];
  for (const p of l) {
    recEach(c, (w) => recWrite(w, p));
    // (movement only: not needed to build the battle. No command seen: kept to be safe)
    if (p.heavy || !p.seen) { if (c.base.n < REC_BASE_MAX) recWrite(c.base, p); else c.full = true; }
    if (p.finish) {
      c.between = true;
      if (c.key && !c.next) c.next = recCopy(c.base);
    }
  }
  if (c.out.n > REC_MAX || c.next?.n > REC_MAX) recDrop(c);
}
/** Patch replayRec: a packet, decoded, before the game reads it (dir 0) / before it goes out (1). h = its connection, e = its buffer. */
hud.recPacket = function recPacket(dir, h, e) {
  const F = window.__tkRec;
  let c = REC.by.get(h);
  if ((c && c.off) || !F) return;
  // (switched off in a battle: recTick ends its file. Switched on later: from the next battle)
  if (!recOn()) { if (!c) REC.by.set(h, { off: true }); else if (c !== REC.cur) recDrop(c); return; }
  const d = e[F.data], m = e[F.map], from = d[F.pos];
  const b = new Uint8Array(d[F.buffer], d[F.offset] + from, d[F.limit] - from);
  const now = performance.now();
  if (!c) {
    if (dir !== 1 || b.length !== 41 || b[0] !== 3) { REC.by.set(h, { off: true }); return; }
    c = { id: recHex(b, 33), t0: now, at: performance.timeOrigin + now, ins: 0, battle: false, out: recWriter(), next: null, base: recWriter(), pend: [], key: null, sent: 0, resAt: 0, idle: 0, camAt: 0 };
    c.hex = c.id.replace(/^0+/, ''); // (as the game's own ids are written: longHex)
    REC.by.set(h, c);
  }
  const first = !c.open;
  c.open = true;
  if (dir === 1 && !first) {
    const obj = recHex(b, 0), method = recHex(b, 8);
    if (b.length < 16 || (obj === c.id && method !== REC_LOADED)) return;
  }
  if (dir === 0) recCommit(c);
  if (c.off) return;
  const bits = m[F.bits], mask = m[F.mask], ml = (bits + 7) >> 3;
  const p = { dir, ms: Math.round(now - c.t0), bits, map: new Uint8Array(mask.buffer, mask.byteOffset, ml).slice(), data: b.slice(), cmds: [], seen: false, heavy: false, from };
  if (first) p.data.fill(0, 1, 33); // (the session's hash)
  if (dir === 1) {
    p.seen = true; p.heavy = first || !REC_MOVE.has(recHex(b, 8));
    if (!first && p.heavy) c.action = true;
  }
  else if (!c.battle) {
    if (!recHas(b, F.battle)) { recDrop(c); return; }
    c.battle = true;
    if (REC.cur && REC.cur !== c) recFinish(REC.cur, true);
    REC.cur = c;
    REC.fill = REC.aim = REC.tank = REC.dot = null;
  }
  c.pend.push(p);
};
/** Is the model's id (8 bytes) somewhere in b? */
function recHas(b, id) {
  for (let i = b.indexOf(id[0]); i >= 0 && i + 8 <= b.length; i = b.indexOf(id[0], i + 1)) {
    let k = 1;
    while (k < 8 && b[i + k] === id[k]) k++;
    if (k === 8) return true;
  }
  return false;
}
/** Patch replayRec: one command of the packet, before its model reads it. What isn't movement is listed (what happened when, for the timeline). */
hud.recCommand = function recCommand(object, method, e) {
  const c = REC.cur, F = window.__tkRec;
  const p = c && c.pend[0];
  if (!p || p.dir !== 0 || !F || REC.by.get(object[F.space]()) !== c) return;
  const ids = new Uint8Array(16), v = new DataView(ids.buffer);
  const long = (o, at) => { const k = Object.values(o).filter((x) => typeof x === 'number'); v.setInt32(at, k[1]); v.setInt32(at + 4, k[0]); };
  long(object[F.id](), 0);
  long(method, 8);
  p.seen = true;
  const command = recHex(ids, 8);
  if (REC_MOVE.has(command)) return;
  const at = e[F.data][F.pos] - p.from;
  if (REC_SHOOTERS.has(command) && at >= 0 && at + 8 <= p.data.length) {
    (c.shots ||= new Set()).add(recHex(p.data, at));
  }
  if ((command === REC_FINISH || command === REC_START) && recHex(ids, 0) === c.id) {
    if (command === REC_FINISH) p.finish = true;
    else if (c.between) {
      // Capture this before history's next poll, even if the packet is
      // still pending when that poll assigns the new file its key.
      c.between = false;
      c.roundAt = p.ms;
      if (c.key && hud._match?.key === c.key) hud._match._continued = true;
    }
  }
  p.heavy = true;
  p.cmds.push({ ids, at });
};
/** Patch recTank: your tank as it's drawn in this frame (every frame, before the camera; not called while there is none). */
hud.recTank = function recTank(hull, turret) { if (REC.cur) REC.tank = [hull, turret]; };
/** Patch recWho: a tank comes into the battle; id = its player's (a Long: two halves). */
hud.recWho = function recWho(id, tank) { if (tank && typeof tank === 'object') REC.who.set(tank, id); };
/** Patch recTank: another player's tank as it's drawn in this frame (who: the tank recWho named; the main menu's and the garage's have no name). */
hud.recOther = function recOther(who, hull, turret) {
  if (!REC.cur || !hull || typeof hull !== 'object') return;
  let e = REC.others.get(hull);
  if (!e) {
    const l = REC.who.get(who), p = l && typeof l === 'object' ? Object.values(l).filter((x) => typeof x === 'number') : [];
    if (p.length !== 2) return;
    const id = new Uint8Array(8);
    new DataView(id.buffer).setInt32(0, p[1]); new DataView(id.buffer).setInt32(4, p[0]);
    REC.others.set(hull, e = { id, key: recHex(id, 0), turret, seen: false });
  }
  e.turret = turret; e.seen = true;
};
/** Another tank's numbers (kind 9) as the difference to its last ones in this list; nothing when they're the same. The first time: its id. */
function recOtherWrite(w, ms, e, v, anchor = false) {
  let o = w.who.get(e.key);
  const fresh = !o;
  if (fresh) w.who.set(e.key, o = { n: w.who.size, had: [0, 0, 0, 0, 0, 0, 0, 0, 0] });
  else if (!anchor && o.had.every((x, i) => x === v[i])) return;
  recHead(w, 9, ms);
  recNum(w, o.n);
  if (fresh) recBytes(w, e.id);
  v.forEach((x, i) => { const d = x - o.had[i]; recNum(w, d < 0 ? -d * 2 - 1 : d * 2); });
  o.had = v;
}
/** Patch recReload: how full your reload bar is, every frame it's handed to the HUD. */
hud.recReload = function recReload(v) { if (REC.cur) REC.fill = v; };
/** Patch recAim: how far Shaft's outer reticle is beside the middle (radians), does the turret move; every frame in the scope. */
hud.recAim = function recAim(side, up, moving) { if (REC.cur) REC.aim = [side, up, moving ? 1 : 0]; };
/** Patch recDot: how high the dot in the middle stands, every frame. */
hud.recDot = function recDot(v) { if (REC.cur) REC.dot = v; };
/** Numbers (whole ones) of a kind, as the difference to its last ones; nothing when they're the same. */
function recNumbers(w, kind, ms, v, anchor = false) {
  const had = w.had[kind];
  if (!anchor && had.every((x, i) => x === v[i])) return;
  recHead(w, kind, ms);
  if (kind === 3) w.firstCamera ??= w.last;
  v.forEach((x, i) => { const d = x - had[i]; recNum(w, d < 0 ? -d * 2 - 1 : d * 2); });
  w.had[kind] = v;
}
// The last two rendered poses give linear and angular velocity without
// depending on the game's physics fields (which can differ from the draw).
// Keep the range of slopes from the saved pose that still passes within
// tolerance of each observed frame since. Keep both sides of abrupt changes.
// These frame pairs carry the velocities in the normal delta stream.
// Tolerances are in the file's integer units. The server supplies the other
// tanks' paths, so spend their extra samples mainly on lean and gun movement.
const REC_ERROR = {
  3: [3, 3, 3, 4, 4, 4],
  4: [3, 3, 3, 12, 12, 12, 12, 6, 6],
  9: [64, 64, 28, 95, 60, 60, 95, 24, 24],
};
const REC_INTERVAL = 1000 / 120, REC_GAP = 120; // ms, REC_GAP matches HOLD in replay-page.js
function recPose(c, s, ms, v, anchor = false) {
  let written = false;
  recEach(c, w => {
    // A second packet, the one-second HUD update or Continue may already
    // have advanced this writer past the optional lead-in frame.
    if (ms < w.last) return;
    written = true;
    if (s.kind === 9) recOtherWrite(w, ms, s, v, anchor);
    else recNumbers(w, s.kind, ms, v, anchor);
  });
  return written;
}
function recOrigin(s, ms, v) {
  s.base = v;
  s.at = ms;
  s.lo.fill(-Infinity); s.hi.fill(Infinity);
}
function recFit(s, v, age) {
  const error = REC_ERROR[s.kind];
  let miss = 0;
  for (let j = 0; j < v.length; j++) {
    const speed = (v[j] - s.base[j]) / age, margin = error[j] / age;
    if (speed < s.lo[j]) miss = Math.max(miss, (s.lo[j] - speed) / margin);
    if (speed > s.hi[j]) miss = Math.max(miss, (speed - s.hi[j]) / margin);
    s.lo[j] = Math.max(s.lo[j], speed - margin);
    s.hi[j] = Math.min(s.hi[j], speed + margin);
  }
  return miss;
}
function recObserve(c, s, kind, v, force) {
  if (!v.every(Number.isFinite)) return;
  const ms = c.frame, dt = ms - s.ms, age = ms - s.at;
  const first = !s.base, gap = dt >= REC_GAP;
  if (first) {
    s.kind = kind;
    s.lo = new Float64Array(v.length);
    s.hi = new Float64Array(v.length);
  }
  let save = first || gap || c.fresh;
  if (!first && !gap) {
    const miss = recFit(s, v, age);
    const changed = v.some((x, i) => x !== s.base[i]);
    const fast = miss > 4 || v.some((x, i) => i >= 3 && Math.abs(x - s.prev[i]) >= (kind === 3 ? 180 : 300));
    // End a standstill with a repeated pose, even for tiny movements. That
    // makes a long gap with DIFFERENT endpoints an actual loss of frames.
    const resume = changed && s.still && age >= 45;
    const bridge = changed && age >= REC_GAP;
    save ||= fast || resume || (changed && (force || age >= 100 || dt >= 49));
    if (s.ms > s.at && (miss || (force && changed) || fast || resume || bridge)) {
      // Gradual curve: start the next segment on the previous frame.
      // Sharp impact, shot or reversal: retain the new frame as well.
      if (recPose(c, s, s.ms, s.prev, resume)) {
        recOrigin(s, s.ms, s.prev);
        save ||= !changed || age > 65;
        if (!save) recFit(s, v, dt);
      } else save = true;
    }
  }
  if (save) {
    c.write.push(s);
    recOrigin(s, ms, v);
  }
  s.still = !save && v.every((x, i) => x === s.base[i]);
  s.prev = v;
  s.ms = ms;
}
function recHull(c, s, kind, hull, turret, F, V, force) {
  const p = hull[F.pos], r = hull[F.rot], q = F.quat;
  const v = [Math.round(p[V[0]] * 4), Math.round(p[V[1]] * 4), Math.round(p[V[2]] * 4),
    Math.round(r[q[0]] * 10000), Math.round(r[q[1]] * 10000), Math.round(r[q[2]] * 10000), Math.round(r[q[3]] * 10000),
    Math.round(turret[F.turn] * 4000), Math.round(turret[F.up] * 4000)];
  // Opposite signs describe the same rotation. Keep the nearer hemisphere.
  const a = s.prev;
  if (a && v[3] * a[3] + v[4] * a[4] + v[5] * a[5] + v[6] * a[6] < 0) for (let i = 3; i <= 6; i++) v[i] = -v[i];
  recObserve(c, s, kind, v, force);
}
// Close a pending straight segment before sending the buffer or changing rounds.
function recLastPose(c, s) {
  if (s && !s.still && s.ms > s.at && recPose(c, s, s.ms, s.prev)) recOrigin(s, s.ms, s.prev);
}
function recFlushMotion(c) {
  if (REC.cur !== c) return;
  recLastPose(c, c.camera); recLastPose(c, c.mine);
  for (const e of REC.others.values()) recLastPose(c, e);
}
/** Inspect rendered frames up to 120 Hz, keeping only the points each track needs.
 * Ignore the main menu's camera after leaving the battle. */
function recCam(pos, rot, fov, view) {
  const c = REC.cur, now = performance.now(), V = window.__tkVec, F = window.__tkTank, own = REC.tank;
  REC.tank = null;
  if (c && own && view) c.view = view;
  if (!c || !V || (c.view && view !== c.view)) return;
  // A deadline instead of a fixed delay keeps 144 Hz from rounding down to 72.
  if (now < c.due && !c.action && !c.shots?.size) return;
  const ms = Math.round(now - c.t0);
  if (ms === c.frame) return;
  c.due = (c.due > now - REC_INTERVAL && now >= c.due ? c.due : now) + REC_INTERVAL;
  if (ms - c.frame >= REC_GAP) recFlushMotion(c);
  c.frame = ms;
  c.write ||= [];
  c.fresh = c.writer !== (c.next || c.out) || c.pend[0]?.finish;
  const whole = (l, by) => l.map(x => Math.round(x * by));
  const camera = [...whole(V.map(k => pos[k]), 2), ...whole(V.map(k => rot[k]), 4000)];
  const zoom = Math.round(fov * 10000);
  const action = c.action || (Number.isFinite(zoom) && c.zoom != null && Math.abs(zoom - c.zoom) > 10);
  recObserve(c, c.camera ||= {}, 3, camera, action);
  if (own && F) recHull(c, c.mine ||= {}, 4, own[0], own[1], F, V, action);
  else recLastPose(c, c.mine);
  for (const [hull, e] of F ? REC.others : []) {
    if (!e.seen) {
      recLastPose(c, e);
      if (e.ms == null || ms - e.ms > 5000) REC.others.delete(hull);
      continue;
    }
    e.seen = false;
    try { recHull(c, e, 9, hull, e.turret, F, V, c.shots?.has(e.key)); }
    catch (err) { REC.others.delete(hull); }
  }
  c.action = false;
  c.shots?.clear();
  recCommit(c);
  if (c.off) return;
  c.writer = c.next || c.out;
  for (const s of c.write) recPose(c, s, ms, s.prev);
  c.write.length = 0;
  if (now - c.camAt < 49 && !action) return;
  c.camAt = now;
  const all = [];
  if (Number.isFinite(zoom)) { all.push([5, [zoom]]); c.zoom = zoom; }
  if (REC.fill != null) all.push([6, whole([REC.fill], 1000)]);
  if (REC.dot != null) all.push([8, whole([REC.dot], 10000)]);
  if (REC.aim) all.push([7, [...whole(REC.aim.slice(0, 2), 20000), REC.aim[2]]]);
  REC.aim = null;
  for (const [kind, v] of all) if (v.every(Number.isFinite)) recEach(c, w => recNumbers(w, kind, ms, v));
}

/**
 * Your rank and XP for the replay's box at the top left (kind 10, his wish 2026-12-10): the battle's connection doesn't bring them (the lobby's does), so they're read
 * from the game's state of the player: 'User(isUserPropertiesLoaded=' ..., its fields by the names in its toString. -> [XP, rank, the rank's lowest XP, its highest XP,
 * premium 0 / 1, normalized rank] or null. The class is known by its toString function; where it sits in the state is kept.
 */
const REC_USER = { key: null, fn: null, f: null };
function recUser() {
  const st = hud._store && hud._store.bas_1;
  if (!st || typeof st !== 'object') return null;
  const is = (o) => !!o && typeof o === 'object' && typeof o.toString === 'function' && (o.toString === REC_USER.fn
    || (/^function\s*\(\)\s*\{\s*return\s*"User\(isUserPropertiesLoaded="/.test(String(o.toString)) && (REC_USER.fn = o.toString, REC_USER.f = null, true)));
  let u = REC_USER.key != null && is(st[REC_USER.key]) ? st[REC_USER.key] : null;
  if (!u) for (const k of Object.keys(st)) if (is(st[k])) { REC_USER.key = k; u = st[k]; break; }
  if (!u) return null;
  if (!REC_USER.f) { REC_USER.f = {}; for (const m of String(u.toString).matchAll(/(?:\(|, )(\w+)="\+(?:[\w$]+\()?this\.([\w$]+)/g)) REC_USER.f[m[1]] = m[2]; }
  const f = REC_USER.f, b = u[f.rankBounds], two = b && typeof b === 'object' ? Object.values(b).filter((x) => typeof x === 'number') : [];
  const v = [u[f.score], u[f.rank], two[0], two[1], u[f.hasPremium] ? 1 : 0, u[f.normalizedRank]];
  return two.length === 2 && v.every((x) => Number.isInteger(x) && Math.abs(x) < 2e9) ? v : null;
}
/** Your FPS and ping as the game's box shows them (it writes them straight into its two value fields, each in its colour: green / yellow / red):
 * [fps, ping (-1: none), the FPS colour, the ping colour (0xRRGGBB, -1: none)]; null without the box (the game's own setting "Show FPS and ping" off). */
function recFps() {
  const l = typeof document.querySelectorAll === 'function' ? document.querySelectorAll('.BattleHudFpsComponentStyle-value') : [];
  if (l.length !== 2) return null;
  const n = (e) => { const x = parseInt(e.textContent, 10); return Number.isFinite(x) && x >= 0 && x < 1e6 ? x : -1; };
  const rgb = (e) => { const m = /^rgba?\((\d+), (\d+), (\d+)/.exec(e.style.color || ''); return m ? (m[1] << 16) | (m[2] << 8) | +m[3] : -1; };
  const v = [n(l[0]), n(l[1]), rgb(l[0]), rgb(l[1])];
  return v[0] < 0 ? null : v;
}
function bookmarkRound() {
  const c = REC.cur, m = hud._match;
  if (!c?.key || c.key !== m?.key || m.result || m._continued || m._staleDone || !recOn()) return null;
  if (c.between || c.roundAt != null || c.resAt || c.failedKey === c.key || c.pend.some(p => p.finish)) return null;
  return c;
}

async function recBookmark(c) {
  // Match replay-tape's time zero. Earlier rounds can be trimmed differently
  // at playback, so store the elapsed time, not the connection's clock.
  const now = Math.round(performance.now() - c.t0), key = c.key;
  if (c.first) recSend(c, false);
  if (c.off) return;
  const from = Math.max(0, c.out.firstCamera || 0, Math.round(c.start - c.at));
  const elapsed = Math.max(0, now - from);
  const n = await ipcRenderer.invoke('tk:replay-bookmark', key, elapsed).catch(() => null);
  // The result may arrive while the write is in flight. Count the mark for
  // that round even if it's too late to show its confirmation in battle.
  const match = hud._match;
  if (Number.isSafeInteger(n) && match?.key === key) match._bookmarks = (match._bookmarks || 0) + 1;
  if (bookmarkRound() !== c || c.key !== key) return;
  if (n === 'full') return toast('This replay already has 100 saved moments', 2500);
  if (!Number.isSafeInteger(n)) return toast('Couldn’t save bookmark', 2500);
  ensureHost();
  root.querySelector('.tk-bookmark')?.remove();
  const time = fmtDur(Math.floor(elapsed / 1000) * 1000).padStart(5, '0');
  const notice = h('div', { class: 'tk-bookmark', role: 'status' }, `Bookmark ${n} set at `, h('b', {}, time));
  root.append(notice);
  setTimeout(() => notice.remove(), BOOKMARK_NOTICE_MS);
}

/** What's new goes to main.js (over: the recording ends with it). */
function recSend(c, over) {
  recFlushMotion(c);
  recCommit(c);
  if (c.off || !c.key) return;
  const w = c.out;
  if (!w.n && !c.first && !over) return;
  // Still close the file at the round boundary and keep building the next round's base.
  const stopped = c.failedKey === c.key;
  if (!stopped || over) ipcRenderer.send('tk:replay-data', { key: c.key, first: c.first, motion: 1, over: !!over, at: c.at, from: c.start, end: c.at + w.last, bytes: stopped ? new Uint8Array(0) : w.buf.slice(0, w.n) });
  c.first = false;
  w.n = 0;
  c.sent = performance.now();
}
/** This round's recording is over; what comes next waits for the next round's entry (gone: the connection is done with). */
function recFinish(c, gone) {
  recSend(c, true);
  c.key = null;
  if (gone || c.off || c.full) { recDrop(c); return; }
  c.out = c.next || recCopy(c.base);
  c.next = null;
  c.resAt = 0;
}
let recUnavailableKey = null;
/** Every second, after matchTick: the match history's entry (hud._match) says which round this is. */
function recTick() {
  const c = REC.cur;
  if (!c) {
    // A missing replayRec hook never opens a writer, so there won't be a
    // storage failure or a Keep prompt to tell the player what happened.
    const round = hud._match;
    if (round?.key && !round.result && !round._staleDone && !window.__tkRec && recOn() && recUnavailableKey !== round.key) {
      recUnavailableKey = round.key;
      toast('Replay recorder unavailable. This battle isn’t being recorded.', 6000);
    }
    return;
  }
  if (!recOn()) { recFinish(c, true); return; }
  const m = hud._match && hud._match.id === c.hex ? hud._match : null, now = performance.now();
  if (c.key && (!m || m.key !== c.key)) recFinish(c, false);
  if (c.off) return;
  // (no entry yet: the battle is still loading. After one: out of the battle)
  c.idle = m ? 0 : c.idle + 1;
  // The post-round countdown can outlast the normal 15 s exit grace.
  const idleLimit = !c.had ? 300 : c.between ? 60 : 15;
  if (c.idle > idleLimit) { recDrop(c); return; }
  if (!c.key && m && !m.result && !m._continued && !m._staleDone) {
    c.key = m.key;
    c.start = c.roundAt == null ? m.start : c.at + c.roundAt;
    c.roundAt = null;
    c.first = c.had = true;
    c.sent = 0;
    // After a reconnect, Save replay also keeps earlier parts of this round.
    const previous = recPend.filter(p => p.key === m.key);
    if (previous.length) m._bookmarks = pendingBookmarks(previous);
    // Keep recent keys for late failure notices after Continue. Lobby decisions
    // for older rounds live separately until they have left the pending list.
    if (recKeys.size >= 16) recKeys.delete(recKeys.values().next().value);
    recKeys.add(m.key);
  }
  if (!c.key) return;
  if (m.result && !c.resAt) { recCommit(c); if (c.off) return; c.resAt = now; c.next ||= recCopy(c.base); }
  // (your rank and XP as the box at the top left shows them: when they changed)
  const u = recUser();
  if (u) { recCommit(c); if (!c.off) recEach(c, (w) => recNumbers(w, 10, Math.round(now - c.t0), u)); }
  // (your FPS and ping as the box at the top right shows them: when they changed)
  const f = recFps();
  if (f) { recCommit(c); if (!c.off) recEach(c, (w) => recNumbers(w, 11, Math.round(now - c.t0), f)); }
  if (c.resAt && now - c.resAt > REC_RESULT_MS) { recFinish(c, false); return; }
  if (now - c.sent > REC_SEND_MS) recSend(c, false);
}
// (F5 / the window closed: what the last seconds brought)
window.addEventListener('pagehide', () => { if (REC.cur) recSend(REC.cur, false); });
const recKeys = new Set(); // (the rounds recorded in this page: the end screen's Save replay is there for them)
const endKeepSeen = new Set(); // (the rounds whose end screen showed Save replay (240): never asked about in the lobby)

/*
 * Manual (0.3.1, his wish 2026-12-10): after a battle, in the lobby, a notice at the bottom right like the update's asks about what wasn't kept:
 * Keep / Discard. Only battles left before their result: a round whose end screen showed Save replay is thrown away unasked (0.3.4). Unanswered for 15 s it goes as Discard (0.3.4, his
 * pick; a line along its bottom shrinks meanwhile; it waits while the mouse is on it or the client isn't the window in front). Also discarded: the next battle
 * begins (main.js throws them away then) or the client closes.
 */
const KEEP_NOTE_MS = 15000;
let recPend = []; // (main.js tk:replay-pending: [{ key, map, mode, duration, bookmarks }])
const pendingBookmarks = list => list.reduce((n, p) => n + (p.bookmarks || 0), 0);
const recPendLabel = (p) => [p.map, modeShort(p.mode), p.duration == null ? '' : fmtDur(p.duration)].filter(Boolean).join(' ');
let recPendRequest = 0;
const recPendAsk = () => {
  const request = ++recPendRequest;
  return ipcRenderer.invoke('tk:replay-pending').then(l => {
    if (request !== recPendRequest) return;
    recPend = Array.isArray(l) ? l : [];
    const relevant = new Set(recPend.map(p => p.key));
    for (const key of endKeepSeen) if (!recKeys.has(key) && !relevant.has(key)) endKeepSeen.delete(key);
    recPendNotice();
  }).catch(() => {});
};
ipcRenderer.on('tk:replay-pending', recPendAsk);
recPendAsk();
const KEEP_NOTE_ICON = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M3 4v5h5M3.3 8.6A9 9 0 1 1 3.2 15"/><path fill="currentColor" stroke="none" d="M10 7.8v8.4l6.5-4.2z"/></svg>';
const BOOKMARK_COUNT_CSS = `
[data-tk-bookmarks] { display: inline-flex; align-items: center; justify-content: center; gap: .36em; flex: none;
  white-space: nowrap; line-height: 1; font-variant-numeric: tabular-nums; color: #e3dcff; }
[data-tk-bookmarks] svg { width: .84em; height: 1.05em; fill: #bca8ff; stroke: none; }`;
function replayBookmarkBadge(parent, n) {
  const old = parent.querySelector('[data-tk-bookmarks]');
  if (!n) { old?.remove(); return; }
  if (old?.dataset.tkBookmarks === String(n)) return;
  const badge = old || document.createElement('span');
  badge.dataset.tkBookmarks = String(n);
  badge.setAttribute('aria-label', n === 1 ? '1 bookmark' : `${n} bookmarks`);
  badge.innerHTML = '<svg aria-hidden="true" viewBox="0 0 12 16"><path d="M2 0h8a2 2 0 0 1 2 2v13a.75.75 0 0 1-1.2.6L6 12 1.2 15.6A.75.75 0 0 1 0 15V2a2 2 0 0 1 2-2Z"/></svg>';
  badge.prepend('×' + n);
  if (!old) parent.append(badge);
}
function recPendNotice() {
  let el = document.querySelector('[data-tk-keepnote]');
  if (el && el._going) el = null;
  const inLobby = !!document.body && !accInBattle() && !!accFullscreenCell();
  // (a round whose end screen showed Save replay and wasn't saved there: not wanted, thrown away here, never asked (0.3.4, his wish). Still being
  // recorded ('later'): main tells again once it waits, then it goes)
  const seen = inLobby ? recPend.filter((p) => endKeepSeen.has(p.key)) : [];
  if (seen.length) {
    recPend = recPend.filter((p) => !seen.includes(p));
    for (const p of seen) ipcRenderer.invoke('tk:replay-keep', p.key, 'drop').catch(() => {});
  }
  const l = inLobby ? recPend : [];
  if (!l.length) { if (el) updHide(el); return; }
  if (!document.getElementById('tk-keepnote-css')) {
    const st = document.createElement('style'); st.id = 'tk-keepnote-css';
    st.textContent = UPD_CSS.split('[data-tk-update]').join('[data-tk-keepnote]') + BOOKMARK_COUNT_CSS + `
[data-tk-keepnote] { background: linear-gradient(135deg,#1d2025,#0e1013); }
[data-tk-keepnote]::before { display: none; }
[data-tk-keepnote] .ic { border-radius: 10px; }
[data-tk-keepnote] .title { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
[data-tk-keepnote] [data-tk-bookmarks] { padding: 5px 8px; border-radius: 6px; font-size: 13px; font-weight: 600;
  background: rgba(181,156,255,.12); box-shadow: inset 0 0 0 1px rgba(181,156,255,.25); }
[data-tk-keepnote] .tm { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: rgba(118,255,51,.75); transform-origin: left; }`;
    document.head.append(st);
  }
  const bookmarks = pendingBookmarks(l);
  const key = l.map((p) => p.key).join(',') + '/' + bookmarks;
  const fresh = !el;
  if (!el) {
    el = document.createElement('div');
    el.setAttribute('data-tk-keepnote', '');
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel']) el.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(el);
  }
  // (above the update notice when that shows)
  const upd = document.querySelector('[data-tk-update]');
  const bottom = `${18 + (upd && !upd._going ? upd.offsetHeight + 10 : 0)}px`;
  if (el.style.bottom !== bottom) el.style.bottom = bottom;
  if (el._key === key) return;
  el._key = key;
  const n = l.length;
  el.innerHTML = `<div class="row"><div class="ic">${KEEP_NOTE_ICON}</div><div class="tx"><div class="title"><div class="t"></div></div><div class="s"></div></div></div>`
    + '<div class="b"><button class="main" data-a="keep">Keep</button><button data-a="drop">Discard</button></div><div class="tm"></div>';
  el.querySelector('.t').textContent = n === 1 ? 'Keep the replay?' : `Keep ${n} replays?`;
  replayBookmarkBadge(el.querySelector('.title'), bookmarks);
  el.querySelector('.s').textContent = l.slice(0, 3).map(recPendLabel).join(' · ') + (n > 3 ? ' …' : '');
  if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  const answer = async (how) => {
    if (el._busy) return;
    el._busy = true;
    for (const p of l) await ipcRenderer.invoke('tk:replay-keep', p.key, how).catch(() => {});
    recPend = recPend.filter((p) => !l.includes(p));
    updHide(el);
    if (how === 'keep') histReplaysAgain();
  };
  el.onclick = (e) => {
    const a = e.target.closest('[data-a]');
    if (a) answer(a.getAttribute('data-a'));
  };
  // (15 s from now, again in full when what it asks about changed; only counted while it can be seen and the mouse isn't on it)
  const tm = el.querySelector('.tm'), me = {};
  el._timer = me;
  let left = KEEP_NOTE_MS, last = performance.now();
  const tick = (now) => {
    if (el._timer !== me || el._going || el._busy || !el.isConnected) return;
    const dt = Math.min(100, now - last);
    last = now;
    if (document.visibilityState === 'visible' && document.hasFocus() && !el.matches(':hover')) left -= dt;
    tm.style.transform = `scaleX(${Math.max(0, left / KEEP_NOTE_MS)})`;
    if (left <= 0) { answer('drop'); return; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
setInterval(() => { try { recPendNotice(); } catch (e) { /* next time */ } }, 1000);

/* The maps' pictures for the replay manager's cards (stage 6): the replay window has no lobby, so the lobby tells main which picture each map has
 * (main.js tk:replay-maps -> userData/map-pics.json). When the game knows its maps, again when it knows more (patch battlePresets: __tkCreateApi().pics). */
// Keep the same name → preview lookup for invitation history in this window.
const lobbyMaps = { pictures: new Map(), at: -1e9 };
function replayMaps() {
  // (the create-battle maps are there first, the battle list's (maps nobody can create a battle on now) later: told again when there are more; looked at every 10 s once told)
  if (!window.__tkCreateApi || (lobbyMaps.pictures.size && performance.now() - lobbyMaps.at < 10000)) return;
  lobbyMaps.at = performance.now();
  const api = window.__tkCreateApi(), store = lobbyStore();
  const l = api && api.pics && store ? api.pics(store) : null;
  const first = new Map(); // (the first picture of each map: its create-battle one, else its default theme's)
  for (const x of Array.isArray(l) ? l : []) if (x && x.url && x.name && !first.has(x.name)) first.set(x.name, x.url);
  if (![...first].some(([name, url]) => lobbyMaps.pictures.get(name) !== url)) return;
  for (const [name, url] of lobbyMaps.pictures) if (!first.has(name)) first.set(name, url);
  lobbyMaps.pictures = first;
  ipcRenderer.send('tk:replay-maps', [...first].map(([name, url]) => ({ name, url })));
}
