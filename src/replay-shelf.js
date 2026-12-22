'use strict';

/**
 * The replay manager's side in the main process (0.3.1, stage 6 of notes/replay.md): the list the replay window's panel shows, favourites with their notes,
 * the maps' pictures. The page never gets a path: a replay is named by its file's name (replays.js NAME), checked here.
 *
 * - list(): a card per file, out of its meta frames only (replays.js metaOf: the data frames are hopped over); kept in memory per file (name + size + time),
 *   read a few files per turn so the main process never stands still for long. No index file: 0.4 ms a file (his 17, 2026-12-10), 300 files ~0.1 s, once a session.
 * - favourites: userData/replay-favs.json { <name>: { at, note } } through disk.js. The size limit never deletes one (replays.js store kept()).
 * - map pictures: userData/map-pics.json { <map name>: url }, told by the lobby page (it knows the maps, the replay window doesn't).
 * Texts out of a file (names, clans, map) can come from someone else one day: capped here, the page puts them in as text only.
 * Every card has an origin: 'own' now; replays from friends (later, import) will live in a folder of their own and never count as match history.
 */

const path = require('path');
const replays = require('./replays');
const disk = require('./disk');
const { maxPeople, playerKey } = require('./replay-tape');
const { eventReader } = require('./replay-events');

// A clip is identified independently of its time range. Two cuts of the
// same play can have different cameras. Never take a path from an export IPC.
function savedCamera(samples, at, end) {
  const result = [];
  if (!Array.isArray(samples)) return result;
  // Bound samples by the clip's actual time span. A long free-camera shot
  // must not lose its final player switches to a fixed sample count.
  let last = at - 1;
  for (const s of samples) {
    if (!Number.isInteger(s?.at) || s.at <= last || s.at > end) continue;
    if (Array.isArray(s.eye) && s.eye.length === 5 && s.eye.every(x => Number.isFinite(x) && Math.abs(x) < 1e7)) {
      result.push({ at: s.at, eye: s.eye });
    } else if (typeof s.id === 'string' && (!s.id || /^-?\d{1,10},-?\d{1,10}$/.test(s.id))) {
      const sample = { at: s.at, id: s.id };
      if (s.id && Number.isFinite(s.high) && s.high >= 0 && s.high <= 1) sample.high = s.high;
      result.push(sample);
    } else continue;
    last = s.at;
  }
  return result;
}

function watchData(d) {
  const ms = x => Math.max(0, Math.min(86400000, int(x)));
  const items = (Array.isArray(d?.items) ? d.items : []).filter(isObj).slice(0, 100).map(x => {
    const at = ms(x.at), end = ms(x.end) > at ? ms(x.end) : 0;
    const item = { at, end, note: text(x.note, 100) };
    if (!end && x.relative === true) item.relative = true;
    if (end && typeof x.clipId === 'string' && /^[a-f0-9-]{36}$/.test(x.clipId)) {
      item.clipId = x.clipId;
      item.camera = savedCamera(x.camera, at, end);
    }
    return item;
  });
  // The round start translates tape times into displayed times. Ignore old resume positions.
  return Number.isFinite(d?.from) ? { from: ms(d.from), items } : { items };
}

// In-battle marks are relative to the playable round. The library can show
// their times without unpacking the battle or calculating the tape's lead-in.
function recordedBookmarks(meta) {
  const items = replays.bookmarksOf(meta)
    .map(x => ({ at: x.elapsed, end: 0, note: `Bookmark ${x.n}`, relative: true }));
  return items.length ? { from: 0, items } : null;
}

const NOTE_MAX = 60, PLAYERS_MAX = 64, PIC = /^https:\/\/([a-z0-9-]+\.)*tankionline\.com\/[\w./-]{1,200}\.(webp|png|jpe?g)$/i;
const text = (x, n = 40) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n) : '');
const int = (x) => (Number.isFinite(Number(x)) ? Math.round(Number(x)) : 0);
const isObj = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
// (looked up by words out of a file: only what's really in it, never "constructor" and the like: a function can't be sent to the window, the whole list would be lost)
const own = (o, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const MODE = { AS: 'ASL', RUGBY: 'RGB', TUTORIAL: '', HOLIDAY: '' };
const DAY_MAX = 8.64e15; // (the last moment a Date can be: a later "start" in a file can't be written as a time)

/** A file's meta -> what its card shows (everything checked, nothing of it trusted). */
function cardOf(f, m, people) {
  const e = isObj(m.entry) ? m.entry : {}, ps = Array.isArray(e.players) ? e.players : [];
  const start = [e.start, m.start].find((x) => Number.isFinite(x) && x > 0 && x < DAY_MAX) || f.at;
  const began = Math.max(Number(m.start) || 0, Number(m.from) || 0), end = Number(m.end) || Number(e.end) || 0;
  const type = e.formatId === 'NO_FORMAT' ? '' : text(e.formatName);
  const players = ps.slice(0, PLAYERS_MAX).filter(isObj).map((p) => ({ name: text(p.name, 30), viewId: playerKey(p.id), clan: text(p.clan, 20), rank: Math.max(0, Math.min(99, int(p.rank))), team: p.team === 'TEAM_A' || p.team === 'TEAM_B' ? p.team : '',
    score: int(p.score), kills: int(p.kills), deaths: int(p.deaths), me: p.me === true, gone: p.gone === true }));
  const me = players.find((p) => p.me);
  return {
    id: f.name, battle: f.key, bid: f.key.split('-')[0], size: f.size, at: f.at, origin: 'own', start,
    len: end && began && end > began ? end - began : Math.max(0, (Number(e.end) || 0) - (Number(e.start) || 0)),
    map: text(e.map), mode: own(MODE, e.mode) ?? text(e.mode, 12), dm: e.mode === 'DM' || e.teamMode === false,
    type: e.mm ? 'Matchmaking' : type === 'PRO battles' ? 'PRO battle' : type, people: people || 0,
    teams: isObj(e.teams) ? { A: int(e.teams.A), B: int(e.teams.B) } : null, result: ['win', 'loss', 'draw', 'left', 'dm'].includes(e.result) ? e.result : (e.result ? 'left' : ''),
    place: int(e.place), of: int(e.of), team: me ? me.team : '', mine: me ? { score: me.score, kills: me.kills, deaths: me.deaths } : null,
    players, script: typeof m.script === 'string' && /^main\.[0-9a-f]{6,20}\.js$/.test(m.script) ? m.script : '', cut: !Number(m.end),
  };
}

/**
 * shelf({ store (replays.js store), userData(), log, script(name) -> 'ok' | 'gone' | 'unknown' (sync, what's known; check(name) finds out) })
 */
function shelf({ store, userData, log, script = () => 'unknown' }) {
  const favFile = () => path.join(userData(), 'replay-favs.json'), picFile = () => path.join(userData(), 'map-pics.json');
  let favs = null, pics = null;
  const journal = () => path.join(userData(), 'replay-moments.json'), index = eventReader();
  let watches;
  function loadWatches() {
    if (!watches) {
      watches = Object.create(null);
      for (const [id, d] of Object.entries(disk.read(journal(), isObj) || {})) {
        if (!replays.NAME.test(id)) continue;
        const saved = watchData(d);
        if (saved.items.length) watches[id] = saved;
        else if (d?.cleared === true) watches[id] = { items: [], cleared: true };
      }
    }
  }
  function recorded(name) {
    const file = store.byName(name);
    if (!file) return null;
    if (seen.has(name)) return seen.get(name).recorded;
    try { return recordedBookmarks(replays.metaOf(file).meta); }
    catch { return null; }
  }
  function watch(name, data) {
    loadWatches();
    if (data === undefined) return watches[name] || recorded(name) || watchData();
    if (!replays.NAME.test(name) || !isObj(data) || !store.byName(name)) return false;
    const old = watches[name];
    const saved = watchData(data);
    if (saved.items.length) watches[name] = saved;
    // An explicit deletion must keep the original marks from reappearing.
    else if (recorded(name)) watches[name] = { items: [], cleared: true };
    else delete watches[name];
    if (saveWatches()) return true;
    if (old) watches[name] = old; else delete watches[name];
    return false;
  }
  function removeBookmark(name, item) {
    if (!replays.NAME.test(name) || !isObj(item)) return false;
    const data = watch(name);
    const i = data.items.findIndex(x => x.at === item.at && x.end === item.end && x.note === item.note && x.clipId === item.clipId);
    if (i < 0) return false;
    return watch(name, { ...data, items: data.items.filter((_, j) => j !== i) });
  }
  function saveWatches() {
    try { disk.write(journal(), JSON.stringify(watches), { sync: false }); return true; }
    catch (err) { log('replays: could not save moments', String(err)); return false; }
  }
  async function events(name) {
    const x = seen.get(name), file = x && store.byName(name);
    if (!file) return null;
    if (x.events) return x.events;
    const result = await index(file);
    if (result) x.events = result;
    return result;
  }
  const seen = new Map(); // (name -> { sign, card, why }: read already this session)
  const favsNow = () => { if (!favs) { const d = disk.read(favFile(), isObj) || {}; favs = Object.create(null); for (const [k, v] of Object.entries(d)) if (replays.NAME.test(k) && isObj(v)) favs[k] = { at: int(v.at), note: text(v.note, NOTE_MAX) }; } return favs; };
  const picsNow = () => { if (!pics) { const d = disk.read(picFile(), isObj) || {}; pics = Object.create(null); for (const [k, v] of Object.entries(d)) if (text(k) && typeof v === 'string' && PIC.test(v)) pics[text(k)] = v; } return pics; };
  const keepFavs = () => { try { disk.write(favFile(), JSON.stringify(favs), { bak: true }); return true; } catch (err) { log('replays: favourites not kept:', String((err && err.message) || err)); return false; } };

  /** One file read (or what was read of it). */
  function look(f) {
    const sign = `${f.size} ${Math.round(f.at)}`, had = seen.get(f.name);
    if (had && had.sign === sign) return had;
    let card = null, why = '', owner = null, recorded = null;
    try {
      const r = replays.metaOf(f.file, 2);
      recorded = recordedBookmarks(r.meta);
      owner = replays.ownerOf(r.meta);
      let people = 0;
      try { const e = r.meta.entry; if (isObj(e) && e.mode && e.mode !== 'DM' && e.teamMode !== false) people = maxPeople(replays.records(r.raw, true), text(e.map)); } catch { /* not known */ }
      card = cardOf(f, r.meta, people);
    } catch (err) {
      const m = String((err && err.message) || err);
      why = m === 'another version' ? 'From another version of the client' : m === 'not a replay' ? 'Not a replay' : 'Damaged';
      card = { ...cardOf(f, {}, 0), map: '' };
    }
    const x = { sign, card, why, owner, recorded };
    seen.set(f.name, x);
    return x;
  }
  /** Every replay, the newest first. Read a few files per turn (spent: ms per turn at most). */
  async function list(spent = 8, account = null) {
    const files = store.files().filter((f) => !f.open), out = [];
    let t = Date.now();
    for (const f of files) {
      out.push(look(f));
      if (Date.now() - t > spent) { await new Promise((r) => setImmediate(r)); t = Date.now(); }
    }
    const fv = favsNow(), pc = picsNow(), asked = new Map(); // (asked: a game version's script once per list, not once per card)
    const state = (name) => { if (!asked.has(name)) asked.set(name, script(name)); return asked.get(name); };
    loadWatches();
    const cards = out.map(({ card, why, owner, recorded }) => {
      const s = card.script ? state(card.script) : 'gone';
      const c = { ...card, fav: !!fv[card.id], note: fv[card.id] ? fv[card.id].note : '', pic: card.map && pc[card.map] ? pc[card.map] : '',
        why: why || (!card.script ? 'Can\'t be played' : s === 'gone' ? 'Game version unavailable' : '') };
      if (account && owner && owner !== account) c.otherAccount = true;
      // Only the active replay needs the camera samples.
      const saved = watches[card.id] || recorded;
      if (saved?.items.length) c.bookmarks = { ...saved, items: saved.items.map(({ camera, ...item }) => item) };
      return c;
    });
    // (round: which round of its battle (same battle id, by their start), 0 = the only one)
    const by = new Map();
    for (const [i, c] of cards.entries()) {
      const key = c.bid + '/' + (out[i].owner || '');
      if (!by.has(key)) by.set(key, []);
      by.get(key).push(c);
    }
    for (const l of by.values()) l.sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1)).forEach((c, i) => { c.round = l.length > 1 ? i + 1 : 0; });
    // (the list: by time alone, the newest first; his words 2026-12-12: "i would rather have it ordered by time. that battles are from the same session is not relevant."
    // Before: a battle's rounds together in the order played, which looked unsorted since the cards no longer say "Round n")
    return cards.sort((a, b) => b.start - a.start || (a.id < b.id ? 1 : -1));
  }
  /** Starred or not (a note goes with its star). */
  function star(name, on) {
    if (!replays.NAME.test(String(name)) || !store.files().some((f) => f.name === name)) return false;
    const fv = favsNow();
    if (on && !fv[name]) fv[name] = { at: Date.now(), note: '' };
    else if (!on && fv[name]) delete fv[name];
    else return true;
    return keepFavs();
  }
  function note(name, t) {
    const fv = favsNow();
    if (!replays.NAME.test(String(name)) || !fv[name]) return false;
    fv[name].note = text(String(t || ''), NOTE_MAX);
    return keepFavs();
  }
  /** Only the replay (its match history entry stays); its star goes with it. */
  function remove(name) {
    if (!store.removeOne(name)) return false;
    seen.delete(name);
    loadWatches();
    if (watches[name]) { delete watches[name]; saveWatches(); }
    if (favsNow()[name]) { delete favs[name]; keepFavs(); }
    return true;
  }
  /** Files gone some other way (the match history's bins, the limit): their stars go too. */
  function tidy() {
    if (!store.reach()) return; // (the folder can't be read, a drive that's gone: its replays aren't deleted, their stars and notes stay)
    const fv = favsNow(), there = new Set(store.files().map((f) => f.name));
    const gone = Object.keys(fv).filter((k) => !there.has(k));
    for (const k of gone) delete fv[k];
    if (gone.length) keepFavs();
    loadWatches();
    const missing = Object.keys(watches).filter(k => !there.has(k));
    for (const k of missing) delete watches[k];
    if (missing.length) saveWatches();
    for (const k of [...seen.keys()]) if (!there.has(k)) seen.delete(k);
  }
  /** The lobby's maps: [{ name, url }] (several themes of one map: the first). -> changed? */
  function setPics(l) {
    if (!Array.isArray(l)) return false;
    const pc = picsNow(), fresh = Object.create(null);
    for (const x of l.slice(0, 400)) { const n = text(x && x.name); if (n && !(n in fresh) && typeof x.url === 'string' && PIC.test(x.url)) fresh[n] = x.url; }
    const next = Object.assign(Object.create(null), pc, fresh); // (a map gone from the game keeps its picture: old replays of it)
    if (JSON.stringify(next) === JSON.stringify(pc)) return false;
    pics = next;
    try { disk.write(picFile(), JSON.stringify(pics), { sync: false }); } catch (err) { log('replays: map pictures not kept:', String((err && err.message) || err)); }
    return true;
  }
  return {
    list, star, note, remove, tidy, setPics, watch, removeBookmark, events,
    /** Is this one a favourite (the size limit asks). */
    isFav: (name) => !!favsNow()[name],
    /** The battles (match history keys) with a starred replay among their files. */
    favKeys: () => [...new Set(Object.keys(favsNow()).map((k) => k.replace(/~\d+$/, '')))],
    /** May this picture be loaded in the replay window (replay-window.js allowed)? Only the maps' own. */
    picOk: (url) => PIC.test(String(url)) && Object.values(picsNow()).includes(String(url)),
  };
}

module.exports = { shelf, cardOf, NOTE_MAX, PIC, watchData };
