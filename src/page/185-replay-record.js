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
const recEach = (c, f) => { f(c.out); if (c.next) f(c.next); };
const recDrop = (c) => { c.off = true; c.out = c.next = c.base = c.pend = null; if (REC.cur === c) { REC.cur = null; REC.others.clear(); } };
/** The packets since the last one that came in, now that its commands are known (what the game sends while it reads one waits behind it). */
function recCommit(c) {
  const l = c.pend;
  if (!l || !l.length) return;
  c.pend = [];
  for (const p of l) {
    recEach(c, (w) => recWrite(w, p));
    // (movement only: not needed to build the battle. No command seen: kept to be safe)
    if (p.heavy || !p.seen) { if (c.base.n < REC_BASE_MAX) recWrite(c.base, p); else c.full = true; }
  }
  if (c.out.n > REC_MAX) recDrop(c);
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
  if (dir === 1) { p.seen = true; p.heavy = first || !REC_MOVE.has(recHex(b, 8)); }
  else if (!c.battle) {
    if (!recHas(b, F.battle)) { recDrop(c); return; }
    c.battle = true;
    if (REC.cur && REC.cur !== c) recFinish(REC.cur, true);
    REC.cur = c;
    REC.fill = REC.aim = null;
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
  if (REC_MOVE.has(recHex(ids, 8))) return;
  p.heavy = true;
  p.cmds.push({ ids, at: e[F.data][F.pos] - p.from });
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
    REC.others.set(hull, e = { id, key: recHex(id, 0), turret, seen: false, idle: 0, quat: null });
  }
  e.turret = turret; e.seen = true;
};
/** Another tank's numbers (kind 9) as the difference to its last ones in this list; nothing when they're the same. The first time: its id. */
function recOtherWrite(w, ms, e, v) {
  let o = w.who.get(e.key);
  const fresh = !o;
  if (fresh) w.who.set(e.key, o = { n: w.who.size, had: [0, 0, 0, 0, 0, 0, 0, 0, 0] });
  else if (o.had.every((x, i) => x === v[i])) return;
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
function recNumbers(w, kind, ms, v) {
  const had = w.had[kind];
  if (had.every((x, i) => x === v[i])) return;
  recHead(w, kind, ms);
  v.forEach((x, i) => { const d = x - had[i]; recNum(w, d < 0 ? -d * 2 - 1 : d * 2); });
  w.had[kind] = v;
}
/** Your camera, its zoom, your reload bar, your tank and the others', 20 times a second, all from the same frame (hud.cam: every frame, after the game and the client's end screen camera wrote it).
 * view = the 3D world's own camera object. The main menu's tank has a world too: after leaving, its camera came in until recTick saw that the battle is gone. Only the one your tank is drawn in counts. */
function recCam(pos, rot, fov, view) {
  const c = REC.cur, now = performance.now(), V = window.__tkVec, F = window.__tkTank, own = REC.tank;
  REC.tank = null;
  if (c && own && view) c.view = view;
  if (!c || !V || now - c.camAt < 49 || (c.view && view !== c.view)) return;
  c.camAt = now;
  const xyz = (o) => [o[V[0]], o[V[1]], o[V[2]]], whole = (l, by) => l.map((x) => Math.round(x * by));
  const all = [[3, [...whole(xyz(pos), 2), ...whole(xyz(rot), 4000)]], [5, whole([fov], 10000)]];
  if (REC.fill != null) all.push([6, whole([REC.fill], 1000)]);
  if (REC.dot != null) all.push([8, whole([REC.dot], 10000)]);
  if (REC.aim) all.push([7, [...whole(REC.aim.slice(0, 2), 20000), REC.aim[2]]]);
  REC.aim = null;
  if (own && F) {
    // (a rotation is the same with every sign turned round: the way that's closer to the last one)
    const q = whole(F.quat.map((k) => own[0][F.rot][k]), 10000), last = c.quat || q;
    c.quat = q.reduce((s, x, i) => s + x * last[i], 0) < 0 ? q.map((x) => -x) : q;
    all.push([4, [...whole(xyz(own[0][F.pos]), 4), ...c.quat, ...whole([own[1][F.turn], own[1][F.up]], 4000)]]);
  }
  // (the others drawn since the last time; one that hasn't been for 5 s is gone: left, or its battle is over)
  const others = [];
  for (const [hull, e] of F ? REC.others : []) {
    if (!e.seen) { if (++e.idle > 100) REC.others.delete(hull); continue; }
    e.seen = false; e.idle = 0;
    try {
      const q = whole(F.quat.map((k) => hull[F.rot][k]), 10000), last = e.quat || q;
      e.quat = q.reduce((s, x, i) => s + x * last[i], 0) < 0 ? q.map((x) => -x) : q;
      others.push([e, [...whole(xyz(hull[F.pos]), 4), ...e.quat, ...whole([e.turret[F.turn], e.turret[F.up]], 4000)]]);
    } catch (err) { REC.others.delete(hull); }
  }
  recCommit(c);
  if (c.off) return;
  for (const [kind, v] of all) if (v.every(Number.isFinite)) recEach(c, (w) => recNumbers(w, kind, Math.round(now - c.t0), v));
  for (const [e, v] of others) if (v.every(Number.isFinite)) recEach(c, (w) => recOtherWrite(w, Math.round(now - c.t0), e, v));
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
/** What's new goes to main.js (over: the recording ends with it). */
function recSend(c, over) {
  recCommit(c);
  if (c.off || !c.key) return;
  const w = c.out;
  if (!w.n && !c.first && !over) return;
  ipcRenderer.send('tk:replay-data', { key: c.key, first: c.first, over: !!over, at: c.at, from: c.start, end: c.at + w.last, bytes: w.buf.slice(0, w.n) });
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
/** Every second, after matchTick: the match history's entry (hud._match) says which round this is. */
function recTick() {
  const c = REC.cur;
  if (!c) return;
  if (!recOn()) { recFinish(c, true); return; }
  const m = hud._match && hud._match.id === c.hex ? hud._match : null, now = performance.now();
  if (c.key && (!m || m.key !== c.key)) recFinish(c, false);
  if (c.off) return;
  // (no entry yet: the battle is still loading. After one: out of the battle)
  c.idle = m ? 0 : c.idle + 1;
  if (c.idle > (c.had ? 15 : 300)) { recDrop(c); return; }
  if (!c.key && m && !m.result) { c.key = m.key; c.start = m.start; c.first = c.had = true; c.sent = 0; recKeys.add(m.key); }
  if (!c.key) return;
  if (m.result && !c.resAt) { recCommit(c); c.resAt = now; c.next = recCopy(c.base); }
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
let recPend = []; // (main.js tk:replay-pending: [{ key, map, mode, duration }])
const recPendLabel = (p) => [p.map, modeShort(p.mode), p.duration == null ? '' : fmtDur(p.duration)].filter(Boolean).join(' ');
const recPendAsk = () => ipcRenderer.invoke('tk:replay-pending').then((l) => { recPend = Array.isArray(l) ? l : []; recPendNotice(); }).catch(() => {});
ipcRenderer.on('tk:replay-pending', recPendAsk);
recPendAsk();
const KEEP_NOTE_ICON = '<svg viewBox="0 0 24 24" style="fill:currentColor;stroke:none"><path d="M8.500 5.500v13l10-6.500z"/></svg>';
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
    st.textContent = UPD_CSS.split('[data-tk-update]').join('[data-tk-keepnote]')
      + '[data-tk-keepnote] .tm { position: absolute; left: 0; right: 0; bottom: 0; height: 2px; background: rgba(118,255,51,.75); transform-origin: left; }';
    document.head.append(st);
  }
  const key = l.map((p) => p.key).join(',');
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
  el.innerHTML = `<div class="row"><div class="ic">${KEEP_NOTE_ICON}</div><div class="tx"><div class="t"></div><div class="s"></div></div></div>`
    + '<div class="b"><button class="main" data-a="keep">Keep</button><button data-a="drop">Discard</button></div><div class="tm"></div>';
  el.querySelector('.t').textContent = n === 1 ? 'Keep the replay?' : `Keep ${n} replays?`;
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
  if (first.size <= lobbyMaps.pictures.size) return;
  lobbyMaps.pictures = first;
  ipcRenderer.send('tk:replay-maps', [...first].map(([name, url]) => ({ name, url })));
}
