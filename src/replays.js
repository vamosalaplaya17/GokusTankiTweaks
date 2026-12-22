'use strict';

/**
 * Replay files (0.3.1, notes/replay.md): what a battle's connection carried, recorded by the page (185-replay-record.js), one file per round in
 * <userData>/replays, named by the match history entry's key.
 *
 * File: "TKREPLAY", version (u16), then frames [type u8][length u32][payload], little endian, only ever added to: a crash or a power cut leaves
 * everything up to the last whole frame.
 *   type 1 = JSON about the battle (several: the later ones add to the earlier ones)
 *   type 2 = records: [raw length u32][deflate], the 32 KB before it are its dictionary (as small as one long stream, each frame still readable on its own)
 * Records: [kind u8][ms since the record before, number][...]; number = 7 bits per byte, lowest first, the top bit = more follow; signed ones zigzag.
 *   kind 0 / 1 = a packet in / out: bits of its optional map, length (numbers), the map, its data
 *   kind 2 = a command inside the packet before it: object id 8, method id 8 (big endian, like in the packets), where its arguments start (number)
 *   kind 3 = the own camera: x y z in half units, pitch roll yaw in 1/4000 rad, each the (signed) difference to the camera before
 *   kind 4 = the own tank as it was drawn: x y z in quarter units, its rotation (quaternion w x y z) in 1/10000, the turret's angle on the hull and the
 *            barrel's up / down in 1/4000 rad, differences again (the very first files have none)
 *   kind 5 = the camera's field of view (up and down) in 1/10000 rad, the difference
 *   kind 6 = how full the reload bar is in 1/1000, the difference
 *   kind 7 = Shaft's outer reticle beside the middle (to the side, up / down) in 1/20000 rad, is the turret moving (0 / 1), differences; only in the scope
 *   kind 8 = how high the dot in the middle of the screen stands (0 = lowest) in 1/10000, the difference
 *   kind 9 = another player's tank as the recorder's game drew it: its number in this file (number; the first time: + its player's id, 8 bytes like in the
 *            packets), then kind 4's nine numbers, the differences to that tank's last ones
 *   kind 10 = the recorder's XP, rank, his rank's lowest and highest XP, premium (0 / 1), normalized rank: the differences (the box at the top left; once a second, when it changed)
 *   kind 11 = the recorder's FPS, ping (-1: none), the FPS colour, the ping colour (0xRRGGBB, -1: none): the differences (the game's FPS & ping box; once a second, when it changed)
 *   3 - 9 used to come at ~20 Hz when changed. motion:1 uses the same deltas at variable intervals, including a stationary point before movement resumes.
 * Nothing in here runs or trusts what a file says: read() checks every length (files can come from someone else).
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAGIC = Buffer.from('TKREPLAY');
const VERSION = 1;
const EXT = '.tkreplay';
const PEND = '.tkpending'; // (Manual: a recording waiting for Keep / Discard; never listed, never played)
const WINDOW = 32768;
const SLICE = 49152;       // (raw bytes per frame: packed in a moment, the main process never stands still for one)
const MAX_FILE = 100e6, MAX_RAW = 400e6, MAX_META = 2e6;
const KEY = /^[0-9a-f]{1,16}-\d{10,16}$/; // (the match history's key: battle id, time; it becomes a file name)

const head = () => { const b = Buffer.alloc(10); MAGIC.copy(b); b.writeUInt16LE(VERSION, 8); return b; };
const frame = (type, payload) => { const h = Buffer.alloc(5); h[0] = type; h.writeUInt32LE(payload.length, 1); return Buffer.concat([h, payload]); };
const metaFrame = (meta) => frame(1, Buffer.from(JSON.stringify(meta), 'utf8'));
/** One frame of records; dict = the raw bytes before it. */
function dataFrame(raw, dict) {
  const n = Buffer.alloc(4); n.writeUInt32LE(raw.length);
  return frame(2, Buffer.concat([n, zlib.deflateRawSync(raw, { level: 9, ...(dict.length ? { dictionary: dict } : {}) })]));
}
const lastOf = (a, b) => (b.length >= WINDOW ? b.subarray(b.length - WINDOW) : Buffer.concat([a.subarray(Math.max(0, a.length + b.length - WINDOW)), b]));

/** A file's bytes -> { version, meta, raw (all records), cut (its end is missing) }; throws with a short reason when it isn't one. */
function read(buf) {
  if (buf.length > MAX_FILE) throw new Error('too big');
  if (buf.length < 10 || !buf.subarray(0, 8).equals(MAGIC)) throw new Error('not a replay');
  const version = buf.readUInt16LE(8);
  if (version !== VERSION) throw new Error('another version');
  const meta = {}, parts = [];
  let dict = Buffer.alloc(0), size = 0, at = 10, cut = false;
  while (at < buf.length) {
    if (at + 5 > buf.length) { cut = true; break; }
    const type = buf[at], len = buf.readUInt32LE(at + 1), p = buf.subarray(at + 5, at + 5 + len);
    if (p.length < len) { cut = true; break; }
    at += 5 + len;
    if (type === 1) {
      if (len > MAX_META) throw new Error('damaged');
      let m; try { m = JSON.parse(p.toString('utf8')); } catch { throw new Error('damaged'); }
      if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('damaged');
      for (const [k, v] of Object.entries(m)) if (k !== '__proto__') meta[k] = v;
    } else if (type === 2) {
      const n = len >= 4 ? p.readUInt32LE(0) : 0;
      size += n;
      if (!n || n > SLICE || size > MAX_RAW) throw new Error('damaged');
      let raw; try { raw = zlib.inflateRawSync(p.subarray(4), { maxOutputLength: n, ...(dict.length ? { dictionary: dict } : {}) }); } catch { throw new Error('damaged'); }
      if (raw.length !== n) throw new Error('damaged');
      parts.push(raw); dict = lastOf(dict, raw);
    } else throw new Error('damaged');
  }
  return { version, meta, raw: Buffer.concat(parts), cut };
}

/**
 * Only what a file says about itself, for the replay manager's list (stage 6): its meta frames, the data frames hopped over by their lengths (nothing of the
 * battle is unpacked, but `first` data frames when asked: the battle's size is in its first packets). -> { meta, cut, raw (those first records) }; throws
 * read()'s reasons. Synchronous, one file: 0.4 ms for one of his (2026-12-10, 17 files, ~120 frames each); the caller takes a few per turn.
 */
function metaOf(file, first = 0) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size, h = Buffer.alloc(10), meta = {}, parts = [];
    if (size > MAX_FILE) throw new Error('too big');
    if (size < 10 || fs.readSync(fd, h, 0, 10, 0) < 10 || !h.subarray(0, 8).equals(MAGIC)) throw new Error('not a replay');
    if (h.readUInt16LE(8) !== VERSION) throw new Error('another version');
    let at = 10, cut = false, dict = Buffer.alloc(0);
    const take = (len) => { const p = Buffer.alloc(len); if (fs.readSync(fd, p, 0, len, at + 5) < len) throw new Error('damaged'); return p; };
    while (at < size) {
      if (at + 5 > size) { cut = true; break; }
      fs.readSync(fd, h, 0, 5, at);
      const type = h[0], len = h.readUInt32LE(1);
      if (at + 5 + len > size) { cut = true; break; }
      if (type === 1) {
        if (len > MAX_META) throw new Error('damaged');
        let m; try { m = JSON.parse(take(len).toString('utf8')); } catch { throw new Error('damaged'); }
        if (!m || typeof m !== 'object' || Array.isArray(m)) throw new Error('damaged');
        for (const [k, v] of Object.entries(m)) if (k !== '__proto__') meta[k] = v;
      } else if (type === 2) {
        if (parts.length < first) {
          const p = take(len), n = len >= 4 ? p.readUInt32LE(0) : 0;
          if (!n || n > SLICE) throw new Error('damaged');
          let raw; try { raw = zlib.inflateRawSync(p.subarray(4), { maxOutputLength: n, ...(dict.length ? { dictionary: dict } : {}) }); } catch { throw new Error('damaged'); }
          parts.push(raw); dict = lastOf(dict, raw);
        }
      } else throw new Error('damaged');
      at += 5 + len;
    }
    return { meta, cut, raw: Buffer.concat(parts) };
  } finally { fs.closeSync(fd); }
}

/** The records in read()'s raw bytes: [{ kind, ms, ... }]. A last one that isn't whole (cut file) is left out; anything else wrong throws. */
function records(raw, cut = false) {
  const out = [], END = {};
  let at = 0, ms = 0;
  const had = { 3: [0, 0, 0, 0, 0, 0], 4: [0, 0, 0, 0, 0, 0, 0, 0, 0], 5: [0], 6: [0], 7: [0, 0, 0], 8: [0], 10: [0, 0, 0, 0, 0, 0], 11: [0, 0, 0, 0] };
  const who = []; // (kind 9: the tanks by their number, { id, had })
  // Only the integer deltas carry over to the next frame. Keep one running
  // array per tank and decode directly into the returned pose.
  const next = (l) => {
    for (let i = 0; i < l.length; i++) {
      const z = num();
      l[i] += z % 2 ? -(z + 1) / 2 : z / 2;
    }
    return l;
  };
  const tank = (kind, v) => ({
    kind, ms, pos: [v[0] / 4, v[1] / 4, v[2] / 4],
    quat: [v[3] / 10000, v[4] / 10000, v[5] / 10000, v[6] / 10000],
    turret: [v[7] / 4000, v[8] / 4000],
  });
  const take = (n) => { if (at + n > raw.length) throw END; const b = raw.subarray(at, at + n); at += n; return b; };
  // (one byte: read where it is, not through a piece of the file made for it; a 34-minute recording has 3 million of them)
  const byte = () => { if (at >= raw.length) throw END; return raw[at++]; };
  const num = () => { let v = 0, k = 1; for (let i = 0; i < 6; i++) { const b = byte(); v += (b & 127) * k; if (b < 128) return v; k *= 128; } throw new Error('damaged'); };
  try {
    while (at < raw.length) {
      const kind = byte(); ms += num();
      if (kind < 2) { const bits = num(), len = num(), map = take((bits + 7) >> 3); out.push({ kind, ms, bits, map, data: take(len) }); }
      else if (kind === 2) out.push({ kind, ms, obj: take(8).toString('hex'), method: take(8).toString('hex'), at: num() });
      else if (kind === 3) { const v = next(had[3]); out.push({ kind, ms, pos: [v[0] / 2, v[1] / 2, v[2] / 2], rot: [v[3] / 4000, v[4] / 4000, v[5] / 4000] }); }
      else if (kind === 4) out.push(tank(kind, next(had[4])));
      else if (kind === 5) out.push({ kind, ms, fov: next(had[5])[0] / 10000 });
      else if (kind === 6) out.push({ kind, ms, fill: next(had[6])[0] / 1000 });
      else if (kind === 7) { const v = next(had[7]); out.push({ kind, ms, aim: [v[0] / 20000, v[1] / 20000, v[2]] }); }
      else if (kind === 8) out.push({ kind, ms, dot: next(had[8])[0] / 10000 });
      else if (kind === 10) out.push({ kind, ms, user: next(had[10]).slice() }); // (your XP, rank, the rank's lowest / highest XP, premium, normalized rank)
      else if (kind === 11) out.push({ kind, ms, fps: next(had[11]).slice() }); // (your FPS, ping, their colours)
      else if (kind === 9) {
        const n = num();
        if (n > who.length || n > 4095) throw new Error('damaged');
        if (n === who.length) who.push({ id: take(8).toString('hex'), had: [0, 0, 0, 0, 0, 0, 0, 0, 0] });
        const o = who[n], pose = tank(kind, next(o.had));
        pose.id = o.id;
        out.push(pose);
      }
      else throw new Error('damaged');
    }
  } catch (e) { if (e !== END) throw e; if (!cut) throw new Error('damaged'); }
  return out;
}

/*
 * The store: which windows are recording, the files, the limit.
 * opts: dir() = the folder, log, entry(key) = its match history entry or null, limit(wc) = at most so many bytes (0: no limit), kept(name) = a favourite (stage 6): the
 * limit never deletes one (name = the file's name without .tkreplay). decide(entry, wc) = what a finished recording becomes: 'keep', 'drop' (Always with its
 * filters: score 0, left early) or 'ask' (Manual: a .tkpending file until it's kept or thrown away; the next battle and the client's end throw it away);
 * told() = the pending ones changed, a replay was saved (main tells the page: its "Keep the replay?" notice; the manager's list); alive(wc) = is that window still there;
 * asks(wc) = Manual as the recording begins: it's written as a .tkpending file from its first byte, so a crash leaves a waiting one (asked about after the next
 * start: main.js no longer throws them away there) and not a kept replay nobody was asked about.
 */
function store({ dir, log, entry, limit, kept = () => false, decide = () => 'keep', told = () => {}, alive = () => true, asks = () => false, account = () => null, failed = () => {}, write = fs.writeSync }) {
  const open = new Map(); // wc id -> { key, file, fd, dict, queue, raw, size }
  const wish = new Set(); // (battles kept on the end screen while still being recorded: kept when they're finished)
  const keptNow = new Map(); // (files of Manual kept in this session -> the window that recorded them: the end screen's button can take that back)
  const asked = new Map(); // (a waiting file's name -> the window that recorded it: only that window's next battle throws it away, not another account window's)
  function fail(r, err) {
    if (r.bad) return;
    r.bad = true;
    r.queue.length = 0;
    log('replay: not recorded further:', String(err?.message || err));
    const reason = err?.code === 'ENOSPC' ? 'full' : err?.message === 'too big' ? 'limit' : 'write';
    try { failed(r.wc, r.key, reason, r.raw > 0); } catch { /* closing */ }
  }
  // Only commit whole frames. A short write can precede a disk-full error.
  function add(r, b) {
    let n = 0;
    try {
      while (n < b.length) {
        const wrote = write(r.fd, b, n, b.length - n, r.size + n);
        if (!wrote) throw new Error('incomplete replay write');
        n += wrote;
      }
      r.size += n;
    } catch (err) {
      if (n) try { fs.ftruncateSync(r.fd, r.size); } catch { /* the reader tolerates a trailing fragment */ }
      throw err;
    }
  }
  /** The next piece waiting into the file. */
  function step(r) {
    const raw = r.queue.shift();
    if (!raw) return;
    try {
      if (r.size > MAX_FILE - 4 * SLICE || r.raw > MAX_RAW - SLICE) throw new Error('too big');
      add(r, dataFrame(raw, r.dict));
      r.dict = lastOf(r.dict, raw); r.raw += raw.length;
    } catch (err) { fail(r, err); }
  }
  // (a piece per turn: a later round starts with everything that built the battle, that can be a few MB)
  function pump(r) {
    if (r.pumping) return;
    r.pumping = true;
    const go = () => { step(r); if (r.queue.length) setImmediate(go); else r.pumping = false; };
    go();
  }
  const files = () => {
    let names = [];
    try { names = fs.readdirSync(dir()); } catch { return []; }
    // (only files named as ours: a copy made by hand ("… - Copy.tkreplay") can't be opened by its name, and isn't ours to delete)
    return names.filter((f) => f.endsWith(EXT) && NAME.test(f.slice(0, -EXT.length))).map((f) => { try { const s = fs.statSync(path.join(dir(), f)); return { file: path.join(dir(), f), name: f.slice(0, -EXT.length), key: f.slice(0, -EXT.length).replace(/~\d+$/, ''), size: s.size, at: s.mtimeMs }; } catch { return null; } }).filter(Boolean);
  };
  /** The recordings waiting for Keep / Discard (Manual): { file, name, key }. Not one still being recorded (Manual writes it under this ending). */
  const pendFiles = () => {
    let names = [];
    try { names = fs.readdirSync(dir()); } catch { return []; }
    return names.filter((f) => f.endsWith(PEND) && NAME.test(f.slice(0, -PEND.length))).map((f) => ({ file: path.join(dir(), f), name: f.slice(0, -PEND.length), key: f.slice(0, -PEND.length).replace(/~\d+$/, '') })).filter((f) => !isOpen(f.file));
  };
  /** A file renamed to the other ending (.tkreplay <-> .tkpending); a name that's taken there gets "~n". -> its new name, or null. */
  const turn = (file, name, ext) => {
    const key = name.replace(/~\d+$/, '');
    let to = name;
    for (let i = 2; fs.existsSync(path.join(dir(), to + ext)) && i < 100; i++) to = `${key}~${i}`;
    if (fs.existsSync(path.join(dir(), to + ext))) { log('replay: could not rename a file: every name is taken'); return null; } // (a rename would write over that one)
    try { fs.renameSync(file, path.join(dir(), to + ext)); return to; } catch (err) { log('replay: could not rename a file:', err && (err.code || err.message)); return null; }
  };
  const isOpen = (file) => [...open.values()].some((r) => r.file === file);
  const drop = (file) => { try { fs.unlinkSync(file); return true; } catch (err) { log('replay: could not delete a file:', err && (err.code || err.message)); return false; } };
  /** The oldest ones go until the rest fits; never a favourite (they still count: favourites alone over the limit = nothing more goes, full() says so). */
  function trim(max) {
    const l = files().sort((a, b) => a.at - b.at);
    let sum = l.reduce((s, f) => s + f.size, 0), n = 0;
    for (const f of l) { if (sum <= max) break; if (isOpen(f.file) || kept(f.name)) continue; if (drop(f.file)) { sum -= f.size; n++; } }
    if (n) log(`replay: ${n} old one(s) deleted (limit)`);
  }

  // A window can switch accounts, and a pending file can outlive its window.
  // Use the recorded identity first, falling back to the window for old files.
  function belongs(f, wc, meta) {
    if (wc == null) return true;
    let owner = ownerOf({ entry: entry(f.key) });
    if (!owner) {
      try { owner = ownerOf(meta || metaOf(f.file).meta); } catch { /* older or incomplete file */ }
    }
    if (owner) return owner === account(wc);
    const by = asked.get(f.name) ?? keptNow.get(f.name);
    return by == null || by === wc || !alive(by);
  }
  function start(wc, key, meta) {
    finish(wc);
    fs.mkdirSync(dir(), { recursive: true });
    // (the next battle: what still waits for Keep / Discard from another battle goes; another round of the same one waits on)
    const bid = key.split('-')[0];
    const old = pendFiles().filter((f) => f.key.split('-')[0] !== bid && belongs(f, wc));
    if (old.length) { for (const f of old) { drop(f.file); asked.delete(f.name); } log(`replay: ${old.length} not kept (the next battle began)`); told(); }
    // (the same battle again after F5: a file of its own. Manual: a waiting file from the start)
    const ext = asks(wc) ? PEND : EXT;
    let file = path.join(dir(), key + ext);
    for (let i = 2; fs.existsSync(file) && i < 100; i++) file = path.join(dir(), `${key}~${i}${ext}`);
    const r = { wc, key, file, acc: meta.acc, fd: fs.openSync(file, 'wx'), dict: Buffer.alloc(0), queue: [], raw: 0, size: 0, began: Math.max(meta.start || 0, meta.from || 0) };
    try { add(r, head()); add(r, metaFrame(meta)); } catch (err) {
      try { fs.closeSync(r.fd); } catch { /* unavailable */ }
      drop(file);
      throw err;
    }
    open.set(wc, r);
    return r;
  }
  // Keep the marks in the recording itself. Manual can rename a pending file,
  // discard it or recover it after a restart. No library entry until it's kept.
  function bookmark(wc, key, elapsed, nextNumber) {
    const r = open.get(wc);
    if (!r || r.bad || key !== r.key || !Number.isInteger(elapsed) || elapsed < 0 || elapsed > 86400000) return null;
    const marks = r.bookmarks || [];
    if (marks.length >= 100) return 'full';
    const n = nextNumber();
    const bookmarks = [...marks, { n, elapsed }];
    // The latest metadata frame supersedes the earlier one, like the end time.
    try { add(r, metaFrame({ bookmarks })); }
    catch (err) { fail(r, err); return null; }
    r.bookmarks = bookmarks;
    return n;
  }
  /** The recording of this window is over: what waits is written, then what the match history says about the battle. */
  function finish(wc, max = 0) {
    const r = open.get(wc);
    if (!r) return;
    while (r.queue.length) step(r);
    open.delete(wc);
    const e = entry(r.key) || (r.bad && r.raw ? {} : null);
    try { if (e && r.raw) add(r, metaFrame({ entry: e, end: r.bad ? null : r.end || null })); } catch (err) { fail(r, err); }
    try { fs.closeSync(r.fd); } catch (err) { fail(r, err); }
    // (a few seconds in a battle: no match history entry, no replay)
    if (!e || (r.bad && !r.raw)) { wish.delete(r.key); drop(r.file); return; }
    const waiting = r.file.endsWith(PEND), ext = waiting ? PEND : EXT; // (waiting: Manual as it began)
    const wished = wish.delete(r.key), how = wished ? 'keep' : decide(e, wc, r.acc);
    let name = path.basename(r.file, ext);
    const said = `${(r.size / 1024).toFixed(0)} KB for ${Math.round(((r.end || r.began) - r.began) / 1000)} s${r.bad ? ' (not whole)' : ''}`;
    if (how === 'drop') { drop(r.file); log(`replay: not saved (${said}): its battle isn't one to save`); return; }
    if (how === 'ask') { const to = waiting ? name : turn(r.file, name, PEND); if (to) { asked.set(to, wc); log(`replay: waits for Keep / Discard, ${said}`); told(); } return; }
    // (kept: on the end screen, or Manual was switched off in the battle. A name that can't be had: it waits on)
    if (waiting) { const to = turn(r.file, name, EXT); if (!to) { asked.set(name, wc); told(); return; } name = to; }
    if (wished) keptNow.set(name, wc);
    log(`replay: saved, ${said}`);
    if (max) trim(max);
    told(); // (the manager's list, if it's open: one more, and what the limit took)
  }
  /**
   * Manual: a battle's recording kept ('keep'), back to waiting ('undo', the end screen's button again), thrown away ('drop'); max = the limit.
   * -> 'kept' / 'waits' / 'gone' / 'later' (still being recorded: kept as it ends, or not).
   */
  function keep(key, how, max = 0, wc = null) {
    if (!KEY.test(String(key)) || !['keep', 'undo', 'drop'].includes(how)) return 'gone';
    const rec = [...open.values()].some((r) => r.key === key);
    const own = open.get(wc);
    if (wc != null && rec && (own?.key !== key || (own.acc && own.acc !== account(wc)))) return 'gone';
    const waiting = pendFiles().filter(f => f.key === key);
    if (wc != null && (waiting.some(f => !belongs(f, wc)) ||
      (how === 'undo' && files().some(f => f.key === key && keptNow.has(f.name) && !belongs(f, wc))))) return 'gone';
    let state = 'gone', n = 0;
    if (how === 'keep') {
      if (rec) wish.add(key);
      for (const f of waiting) { const to = turn(f.file, f.name, EXT); if (to) { keptNow.set(to, asked.get(f.name)); asked.delete(f.name); n++; } }
      state = rec ? 'later' : n ? 'kept' : files().some((f) => f.key === key) ? 'kept' : 'gone';
      if (n) { log(`replay: kept (${n})`); if (max) trim(max); }
    } else {
      wish.delete(key);
      if (how === 'undo') for (const f of files()) if (f.key === key && keptNow.has(f.name) && !isOpen(f.file)) { const to = turn(f.file, f.name, PEND); if (to) { asked.set(to, keptNow.get(f.name)); keptNow.delete(f.name); n++; } }
      if (how === 'drop') for (const f of waiting) if (drop(f.file)) { asked.delete(f.name); n++; }
      state = rec ? 'later' : how === 'undo' && pendFiles().some((f) => f.key === key) ? 'waits' : 'gone';
      if (n && how === 'drop') log(`replay: not kept (${n})`);
    }
    told();
    return state;
  }
  /** Every recording that waits for Keep / Discard goes (the client starts or closes: an unanswered one is discarded). */
  function dropPending() {
    const l = pendFiles();
    let n = 0;
    for (const f of l) if (drop(f.file)) { asked.delete(f.name); n++; }
    if (n) { log(`replay: ${n} not kept (never answered)`); told(); }
    return n;
  }
  /**
   * The replays (and the ones waiting) into another folder: renamed on the same drive (at once), copied and then deleted on another one. Not while one is
   * being recorded. All or nothing: what's done is undone when one fails. step(done, all) after each; commit() once they're all there, before the old copies
   * go (main.js writes down where the folder is: when that fails nothing has moved either). -> how many; throws with a short reason.
   */
  async function move(to, step = () => {}, commit = () => {}) {
    if (open.size) throw new Error('Not while a battle is being recorded');
    const from = dir();
    if (path.resolve(from).toLowerCase() === path.resolve(to).toLowerCase()) return 0;
    fs.mkdirSync(to, { recursive: true });
    const names = () => [...files().map((f) => path.basename(f.file)), ...pendFiles().map((f) => path.basename(f.file))].sort();
    const l = names();
    for (const f of l) if (fs.existsSync(path.join(to, f))) throw new Error('That folder has replays with the same names already');
    const done = [];
    let copy = false;
    try {
      for (const f of l) {
        const a = path.join(from, f), b = path.join(to, f);
        if (!copy) {
          try { fs.renameSync(a, b); done.push(f); step(done.length, l.length); continue; } catch (err) { if (err.code !== 'EXDEV') throw err; copy = true; }
        }
        await fs.promises.copyFile(a, b, fs.constants.COPYFILE_EXCL);
        done.push(f);
        step(done.length, l.length);
      }
      // (copying takes a while and the client goes on: a battle began, a replay was kept, thrown away or deleted meanwhile = nothing moves, the folder stays as it is and right)
      if (copy && (open.size || names().join('|') !== l.join('|'))) throw new Error('the replays changed meanwhile');
      commit();
    } catch (err) {
      for (const f of done) { try { if (copy) fs.unlinkSync(path.join(to, f)); else fs.renameSync(path.join(to, f), path.join(from, f)); } catch { /* left there */ } }
      throw new Error(err && err.code === 'ENOSPC' ? 'Not enough room there' : `Couldn't move them (${(err && (err.code || err.message)) || 'unknown'})`);
    }
    if (copy) for (const f of l) { try { fs.unlinkSync(path.join(from, f)); } catch (err) { log('replay: an old copy stayed:', err && (err.code || err.message)); } }
    log(`replay: ${l.length} moved${copy ? ' (copied: another drive)' : ''}`);
    return l.length;
  }
  /** From the page: { key, at (time of the first record), from (the round's start), end, bytes, first, over }. more = what main adds to the first one. */
  function data(wc, d, more) {
    if (!d || typeof d !== 'object' || typeof d.key !== 'string' || !KEY.test(d.key) || !(d.bytes instanceof Uint8Array) || d.bytes.length > 60e6) return false;
    const time = (x) => (Number.isFinite(x) ? Math.round(x) : null);
    let r = d.first ? null : open.get(wc);
    try {
      if (d.first) r = start(wc, d.key, { key: d.key, start: time(d.at), from: time(d.from), ...(d.motion === 1 ? { motion: 1 } : {}), ...more });
      if (!r || r.key !== d.key) return false; // (its start was never seen)
      if (!r.bad && d.bytes.length) {
        // (copied: the message's memory isn't ours to keep)
        const b = Buffer.from(d.bytes);
        for (let i = 0; i < b.length; i += SLICE) r.queue.push(b.subarray(i, i + SLICE));
        pump(r);
      }
      r.end = time(d.end) || r.end;
      if (d.over) finish(wc, limit(wc));
    } catch (err) { if (r) fail(r, err); else log('replay: not recorded:', String((err && err.message) || err)); return false; }
    return true;
  }
  return {
    data, bookmark, finish, trim, keep, dropPending, move,
    // Include bookmarks from pending files recovered after a restart. Read
    // just the metadata, once per file, for both ownership and the count.
    pending: (wc) => pendFiles().flatMap(f => {
      let meta = {};
      try { meta = metaOf(f.file).meta; } catch { /* still allow Keep / Discard */ }
      if (!belongs(f, wc, meta)) return [];
      const bookmarks = bookmarksOf(meta).length;
      return [{ name: f.name, key: f.key, ...(bookmarks && { bookmarks }) }];
    }),
    /** Is a window recording now (the folder can't move then). */
    busy: () => open.size > 0,
    finishAll: () => { for (const wc of [...open.keys()]) finish(wc); },
    /** Match history entries were deleted by him: their replays too, favourites as well: he was warned (not one still being recorded: its entry comes back). */
    remove(keys) { const k = new Set(keys.map(String)); let n = 0; for (const f of files()) if (k.has(f.key) && !isOpen(f.file) && drop(f.file)) n++; return n; },
    /** Can the folder be read now? A chosen one on a drive that's gone can't: "no files" then doesn't mean they were deleted. */
    reach: () => { try { fs.readdirSync(dir()); return true; } catch { return false; } },
    /** The battles with a replay that can be played (not one still being recorded). */
    keys: () => [...new Set(files().filter((f) => !isOpen(f.file)).map((f) => f.key))],
    /** A battle's file (the game was loaded again in it: several, the biggest one), or null. */
    fileOf: (key) => { const l = files().filter((f) => f.key === key && !isOpen(f.file)).sort((a, b) => b.size - a.size); return l.length ? l[0].file : null; },
    /** The newest file, or null. */
    newest: () => { const l = files().filter((f) => !isOpen(f.file)).sort((a, b) => b.at - a.at); return l.length ? l[0].file : null; },
    info: () => { const l = files(); return { n: l.length, bytes: l.reduce((s, f) => s + f.size, 0) }; },
    /** Every file with its name / battle key / size / time, and whether it's still being recorded (the manager's list). */
    files: () => files().map((f) => ({ ...f, open: isOpen(f.file) })),
    /** One file by its name (NAME), or null: none, or still being recorded. */
    byName(name) {
      // Event search asks once for each listed replay. Avoid re-statting the entire library per result.
      if (typeof name !== 'string' || !NAME.test(name)) return null;
      const file = path.join(dir(), name + EXT);
      try { return !isOpen(file) && fs.lstatSync(file).isFile() ? file : null; } catch { return null; }
    },
    /** Only this replay, by its name; its match history entry stays (the manager's bin). -> deleted? */
    removeOne(name) { const f = NAME.test(String(name)) && files().find((x) => x.name === name); return !!f && !isOpen(f.file) && drop(f.file); },
  };
}
const NAME = /^[0-9a-f]{1,16}-\d{10,16}(~\d{1,2})?$/; // (a file's name without .tkreplay: the key, "~2" after F5 in a battle)

function ownerOf(meta) {
  const e = meta?.entry;
  const me = Array.isArray(e?.players) && e.players.find(p => p?.me === true);
  const key = [e?.acc, me?.id, meta?.acc].find(x => typeof x === 'string' && /^[a-f0-9]{1,16}$/i.test(x));
  return key ? key.toLowerCase().replace(/^0+(?=.)/, '') : null;
}

function bookmarksOf(meta) {
  if (!Array.isArray(meta?.bookmarks)) return [];
  return meta.bookmarks.slice(0, 100).filter(x =>
    Number.isSafeInteger(x?.n) && x.n > 0 && Number.isInteger(x.elapsed) && x.elapsed >= 0 && x.elapsed <= 86400000);
}

// Shared by the recorder and the player. A replay may supply these display
// choices only. An empty tabHide means all columns were visible.
function tabSettings(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return null;
  const tab = {};
  for (const key of ['battleTimer', 'tabSides', 'legacyTeams']) {
    if (typeof source[key] === 'boolean') tab[key] = source[key];
  }
  const plain = o => !!o && typeof o === 'object' && !Array.isArray(o);
  const columns = hidden => {
    const out = {};
    for (const key of ['score', 'kd', 'kdr', 'gs', 'device', 'defence', 'modules', 'totals']) {
      if (hidden[key] === true) out[key] = true;
    }
    return out;
  };
  if (plain(source.tabHide)) tab.tabHide = columns(source.tabHide);
  const results = source.resultColumns;
  if (plain(results)) {
    tab.resultColumns = {};
    for (const key of ['sync', 'crystals', 'stars']) if (results[key] === false) tab.resultColumns[key] = false;
    if (plain(results.hidden)) tab.resultColumns.hidden = columns(results.hidden);
  }
  return Object.keys(tab).length ? tab : null;
}

// Resolve the selected HUD before recording, or before replacing the
// viewer's layout with a replay's. Team colors still belong to the profile.
function hudTabSettings(settings) {
  const base = tabSettings(settings);
  if (!settings?.custom || !settings.presets || !Object.hasOwn(settings.presets, settings.preset)) return base;
  const tab = tabSettings(settings.presets[settings.preset]?.tab);
  if (!tab) return base;
  delete tab.legacyTeams;
  const out = { ...base, ...tab };
  // An empty selection on the custom HUD means it follows Tab, even if the
  // standard interface was configured to show different columns.
  if (base?.resultColumns && !tab.resultColumns) out.resultColumns = {};
  return out;
}

module.exports = { read, records, metaOf, ownerOf, bookmarksOf, tabSettings, hudTabSettings, store, EXT, PEND, VERSION, SLICE, NAME, KEY };
