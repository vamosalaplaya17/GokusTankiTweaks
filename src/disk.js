'use strict';

/**
 * The client's own files (settings, profiles, accounts, logins, match history): read and written in one place (0.3.0). Before, a file that
 * couldn't be read once (held by a virus scanner, emptied by a power cut) counted as "none yet" and the next save wrote over it:
 * every profile or saved login gone.
 *
 * read:  held by another program: tried again for a moment. Broken, or not what it should be (ok): its backup (<file>.bak).
 * write: into <file>.tmp, then renamed over the file (never a half-written one). bak: the file as this session found it stays as <file>.bak
 *        (made before the session's first write). A file that couldn't be read isn't written over: it stays as <file>.broken.
 * No backups of saved logins (accounts.json, logins.json, spotify-auth.json): a removed one must be gone.
 */

const fs = require('fs');

const good = new Set();   // (read fine in this session: worth a backup)
const bad = new Set();    // (there, but not readable: kept aside before the first write)
const backed = new Set(); // (its backup was made in this session)
const HELD = /^(EBUSY|EPERM|EACCES|EMFILE|ENFILE)$/;

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** fn(), again while another program holds the file (5 times, 40 ms apart). */
function patient(fn) {
  for (let i = 0; ; i++) {
    try { return fn(); } catch (err) {
      if (i >= 4 || !HELD.test(err && err.code)) throw err;
      pause(40);
    }
  }
}

// (what happened to a file, for the log; the settings are read before there is one)
let tell = null;
const news = [];
const say = (t) => { if (tell) tell(t); else news.push(t); };
function onNews(fn) { tell = fn; for (const t of news.splice(0)) fn(t); }

const name = (file) => file.split(/[\\/]/).pop();

/** A JSON file's content, or null (none there, or nothing of it readable). ok(data): is it what it should be. */
function read(file, ok = (d) => d != null) {
  const get = (f) => {
    const d = JSON.parse(patient(() => fs.readFileSync(f, 'utf8')));
    if (!ok(d)) throw new Error('not what it should be');
    return d;
  };
  try {
    const d = get(file);
    good.add(file);
    bad.delete(file);
    return d;
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    bad.add(file);
    const why = String((err && err.code) || (err && err.message) || err).slice(0, 80);
    try {
      const d = get(`${file}.bak`);
      say(`${name(file)} not readable (${why}): its backup is used`);
      return d;
    } catch { /* no backup */ }
    say(`${name(file)} not readable (${why}), no backup: starting over, the file is kept as ${name(file)}.broken`);
    return null;
  }
}

/** Writes `text`; throws when it can't. bak: see above. sync: on the disk for sure before it counts (a power cut). */
function write(file, text, { bak = false, sync = true } = {}) {
  if (bad.has(file)) {
    try { patient(() => fs.renameSync(file, `${file}.broken`)); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    bad.delete(file);
  } else if (bak && good.has(file) && !backed.has(file)) {
    try { fs.copyFileSync(file, `${file}.bak`); backed.add(file); } catch (err) { if (err.code !== 'ENOENT') say(`${name(file)}: no backup made (${err.code || err.message})`); }
  }
  const tmp = `${file}.tmp`;
  const fd = patient(() => fs.openSync(tmp, 'w'));
  try {
    fs.writeFileSync(fd, text);
    if (sync) fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  patient(() => fs.renameSync(tmp, file));
}

module.exports = { read, write, onNews };
