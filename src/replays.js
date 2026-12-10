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
 *   3 - 9 come 20 times a second, each only when it changed
 * Nothing in here runs or trusts what a file says: read() checks every length (files can come from someone else).
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAGIC = Buffer.from('TKREPLAY');
const VERSION = 1;
const EXT = '.tkreplay';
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

/** The records in read()'s raw bytes: [{ kind, ms, ... }]. A last one that isn't whole (cut file) is left out; anything else wrong throws. */
function records(raw, cut = false) {
  const out = [], END = {};
  let at = 0, ms = 0;
  const had = { 3: [0, 0, 0, 0, 0, 0], 4: [0, 0, 0, 0, 0, 0, 0, 0, 0], 5: [0], 6: [0], 7: [0, 0, 0], 8: [0], 10: [0, 0, 0, 0, 0, 0], 11: [0, 0, 0, 0] };
  const who = []; // (kind 9: the tanks by their number, { id, had })
  const next = (l) => l.map((x) => { const z = num(); return x + (z % 2 ? -(z + 1) / 2 : z / 2); }), differ = (kind) => had[kind] = next(had[kind]);
  const take = (n) => { if (at + n > raw.length) throw END; const b = raw.subarray(at, at + n); at += n; return b; };
  const num = () => { let v = 0, k = 1; for (let i = 0; i < 6; i++) { const b = take(1)[0]; v += (b & 127) * k; if (b < 128) return v; k *= 128; } throw new Error('damaged'); };
  try {
    while (at < raw.length) {
      const kind = take(1)[0]; ms += num();
      if (kind < 2) { const bits = num(), len = num(), map = take((bits + 7) >> 3); out.push({ kind, ms, bits, map, data: take(len) }); }
      else if (kind === 2) out.push({ kind, ms, obj: take(8).toString('hex'), method: take(8).toString('hex'), at: num() });
      else if (kind === 3) { const v = differ(3); out.push({ kind, ms, pos: v.slice(0, 3).map((x) => x / 2), rot: v.slice(3).map((x) => x / 4000) }); }
      else if (kind === 4) { const v = differ(4); out.push({ kind, ms, pos: v.slice(0, 3).map((x) => x / 4), quat: v.slice(3, 7).map((x) => x / 10000), turret: v.slice(7).map((x) => x / 4000) }); }
      else if (kind === 5) out.push({ kind, ms, fov: differ(5)[0] / 10000 });
      else if (kind === 6) out.push({ kind, ms, fill: differ(6)[0] / 1000 });
      else if (kind === 7) { const v = differ(7); out.push({ kind, ms, aim: [v[0] / 20000, v[1] / 20000, v[2]] }); }
      else if (kind === 8) out.push({ kind, ms, dot: differ(8)[0] / 10000 });
      else if (kind === 10) out.push({ kind, ms, user: differ(10) }); // (your XP, rank, the rank's lowest / highest XP, premium, normalized rank)
      else if (kind === 11) out.push({ kind, ms, fps: differ(11) }); // (your FPS, ping, their colours)
      else if (kind === 9) {
        const n = num();
        if (n > who.length || n > 4095) throw new Error('damaged');
        if (n === who.length) who.push({ id: take(8).toString('hex'), had: [0, 0, 0, 0, 0, 0, 0, 0, 0] });
        const o = who[n], v = o.had = next(o.had);
        out.push({ kind, ms, id: o.id, pos: v.slice(0, 3).map((x) => x / 4), quat: v.slice(3, 7).map((x) => x / 10000), turret: v.slice(7).map((x) => x / 4000) });
      }
      else throw new Error('damaged');
    }
  } catch (e) { if (e !== END) throw e; if (!cut) throw new Error('damaged'); }
  return out;
}

/*
 * The store: which windows are recording, the files, the limit.
 * opts: dir() = the folder, log, entry(key) = its match history entry or null, limit(wc) = at most so many bytes.
 */
function store({ dir, log, entry, limit }) {
  const open = new Map(); // wc id -> { key, file, fd, dict, queue, raw, size }
  const fail = (r, err) => { if (!r.bad) { r.bad = true; r.queue = []; log('replay: not recorded further:', String((err && err.message) || err)); } };
  const add = (r, b) => { fs.writeSync(r.fd, b); r.size += b.length; };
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
    return names.filter((f) => f.endsWith(EXT)).map((f) => { try { const s = fs.statSync(path.join(dir(), f)); return { file: path.join(dir(), f), key: f.slice(0, -EXT.length).replace(/~\d+$/, ''), size: s.size, at: s.mtimeMs }; } catch { return null; } }).filter(Boolean);
  };
  const isOpen = (file) => [...open.values()].some((r) => r.file === file);
  const drop = (file) => { try { fs.unlinkSync(file); return true; } catch (err) { log('replay: could not delete a file:', err && (err.code || err.message)); return false; } };
  /** The oldest ones go until the rest fits. */
  function trim(max) {
    const l = files().sort((a, b) => a.at - b.at);
    let sum = l.reduce((s, f) => s + f.size, 0), n = 0;
    for (const f of l) { if (sum <= max) break; if (isOpen(f.file)) continue; if (drop(f.file)) { sum -= f.size; n++; } }
    if (n) log(`replay: ${n} old one(s) deleted (limit)`);
  }

  function start(wc, key, meta) {
    finish(wc);
    fs.mkdirSync(dir(), { recursive: true });
    // (the same battle again after F5: a file of its own)
    let file = path.join(dir(), key + EXT);
    for (let i = 2; fs.existsSync(file) && i < 100; i++) file = path.join(dir(), `${key}~${i}${EXT}`);
    const r = { key, file, fd: fs.openSync(file, 'wx'), dict: Buffer.alloc(0), queue: [], raw: 0, size: 0, began: Math.max(meta.start || 0, meta.from || 0) };
    open.set(wc, r);
    add(r, head()); add(r, metaFrame(meta));
    return r;
  }
  /** The recording of this window is over: what waits is written, then what the match history says about the battle. */
  function finish(wc, max = 0) {
    const r = open.get(wc);
    if (!r) return;
    while (r.queue.length) step(r);
    open.delete(wc);
    const e = entry(r.key);
    try { if (e && !r.bad) add(r, metaFrame({ entry: e, end: r.end || null })); } catch (err) { fail(r, err); }
    try { fs.closeSync(r.fd); } catch { /* closed */ }
    // (a few seconds in a battle: no match history entry, no replay)
    if (!e) { drop(r.file); return; }
    log(`replay: saved, ${(r.size / 1024).toFixed(0)} KB for ${Math.round(((r.end || r.began) - r.began) / 1000)} s${r.bad ? ' (not whole)' : ''}`);
    if (max) trim(max);
  }
  /** From the page: { key, at (time of the first record), from (the round's start), end, bytes, first, over }. more = what main adds to the first one. */
  function data(wc, d, more) {
    if (!d || typeof d !== 'object' || typeof d.key !== 'string' || !KEY.test(d.key) || !(d.bytes instanceof Uint8Array) || d.bytes.length > 60e6) return false;
    const time = (x) => (Number.isFinite(x) ? Math.round(x) : null);
    let r = open.get(wc);
    try {
      if (d.first) r = start(wc, d.key, { key: d.key, start: time(d.at), from: time(d.from), ...more });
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
    data, finish, trim,
    finishAll: () => { for (const wc of [...open.keys()]) finish(wc); },
    /** Match history entries are gone: their replays too (not one still being recorded: its entry comes back). */
    remove(keys) { const k = new Set(keys.map(String)); let n = 0; for (const f of files()) if (k.has(f.key) && !isOpen(f.file) && drop(f.file)) n++; return n; },
    /** The battles with a replay that can be played (not one still being recorded). */
    keys: () => [...new Set(files().filter((f) => !isOpen(f.file)).map((f) => f.key))],
    /** A battle's file (the game was loaded again in it: several, the biggest one), or null. */
    fileOf: (key) => { const l = files().filter((f) => f.key === key && !isOpen(f.file)).sort((a, b) => b.size - a.size); return l.length ? l[0].file : null; },
    /** The newest file, or null. */
    newest: () => { const l = files().filter((f) => !isOpen(f.file)).sort((a, b) => b.at - a.at); return l.length ? l[0].file : null; },
    info: () => { const l = files(); return { n: l.length, bytes: l.reduce((s, f) => s + f.size, 0) }; },
  };
}

module.exports = { read, records, store, EXT, VERSION, SLICE };
