'use strict';

/**
 * The game's script made ready for the replay window, kept (0.3.1): making it takes ~4 s, and it's the same for every replay of a game version.
 * In userData/replay-script, one file per game version and patcher: "<name>.<sign>", its first line = the checksum of the rest (a file cut off or emptied by a
 * power cut is made again). Keep the newest two and one per game build still used by a recording.
 * The original game scripts stay compressed next to them, independent of the patcher version.
 * Only the app's cache and the game's own server supply code. A recording contributes a name only.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const { gzip, gunzip } = require('zlib');
const pack = promisify(gzip), unpack = promisify(gunzip);

const KEEP = 2;
const SCRIPT = /^main\.[0-9a-f]{6,20}\.js$/;
const PREPARED = /^(main\.[0-9a-f]{6,20}\.js)\.[0-9a-f]{12}$/;
const sum = (text) => crypto.createHash('sha1').update(text).digest('hex');
const digest = (name, code) => crypto.createHash('sha256').update(name).update('\n').update(code).digest('hex');

async function write(full, bytes) {
  await fs.promises.mkdir(path.dirname(full), { recursive: true });
  const tmp = full + '.' + crypto.randomBytes(6).toString('hex') + '.tmp';
  try {
    await fs.promises.writeFile(tmp, bytes, { flag: 'wx' });
    await fs.promises.rename(tmp, full);
  } catch (e) {
    await fs.promises.unlink(tmp).catch(() => {});
    throw e;
  }
}

async function prepared(full) {
  const t = await fs.promises.readFile(full, 'utf8');
  if (t[40] !== '\n' || t.slice(0, 40) !== sum(t.slice(41))) throw new Error('checksum mismatch');
  return t.slice(41);
}

function keep({ dir, sign, make, log, download, needed = async () => new Set() }) {
  const sources = new Map(), pending = new Map();
  const sourceFile = name => path.join(dir(), name + '.gz');
  const valid = name => typeof name === 'string' && SCRIPT.test(name);
  const warn = err => log('replay script: not kept:', String(err.code || err.message));
  const older = name => {
    try { return fs.readdirSync(dir()).filter(f => PREPARED.exec(f)?.[1] === name && f !== `${name}.${sign()}`); }
    catch { return []; }
  };
  function has(name) {
    return valid(name) && (sources.has(name) || fs.existsSync(sourceFile(name)) ||
      fs.existsSync(path.join(dir(), `${name}.${sign()}`)) || older(name).length > 0);
  }
  // Independent of the recording format and of the patcher. Verify both contents and build name.
  async function original(name, live) {
    const full = sourceFile(name);
    try {
      const bytes = await fs.promises.readFile(full);
      const code = (await unpack(bytes.subarray(64), { maxOutputLength: 64 * 1024 * 1024 })).toString('utf8');
      if (bytes.subarray(0, 64).toString() === digest(name, code)) return code;
      throw new Error('checksum mismatch');
    } catch (e) { if (e.code !== 'ENOENT') log('replay script: damaged original', name); }
    const code = live || await download(name);
    if (!code || /^\s*</.test(code)) throw new Error('invalid game script');
    try {
      const packed = await pack(code, { level: 4 });
      await write(full, Buffer.concat([Buffer.from(digest(name, code)), packed]));
    } catch (e) { warn(e); } // a full disk must not block playback
    return code;
  }
  function source(name, live) {
    if (!valid(name)) return Promise.reject(new Error('invalid game version'));
    if (!sources.has(name)) sources.set(name, original(name, live).finally(() => sources.delete(name)));
    return sources.get(name);
  }

  // Prune completed cache files only. A missing library or an in-progress move must not evict anything.
  async function trim() {
    const folder = dir(), entries = [];
    for (const f of await fs.promises.readdir(folder)) {
      const raw = f.endsWith('.gz'), name = raw ? f.slice(0, -3) : PREPARED.exec(f)?.[1];
      if (!valid(name)) continue;
      const stat = await fs.promises.stat(path.join(folder, f)).catch(() => null);
      if (stat) entries.push({ f, raw, name, at: stat.mtimeMs });
    }
    if ([true, false].every(raw => entries.filter(e => e.raw === raw).length <= KEEP)) return;
    const used = await needed();
    if (!used) return;
    for (const raw of [true, false]) {
      const kept = new Set();
      const files = entries.filter(e => e.raw === raw).sort((a, b) => b.at - a.at);
      for (const [i, { f, name }] of files.entries()) {
        if (i < KEEP || (used.has(name) && !kept.has(name)) || pending.has(name) || sources.has(name)) kept.add(name);
        else await fs.promises.unlink(path.join(folder, f)).catch(() => {});
      }
    }
  }

  let job = null; // (the last one asked for: { name, code })
  async function load(name) {
    const folder = dir(), file = `${name}.${sign()}`, full = path.join(folder, file);
    try { return await prepared(full); }
    catch (e) { if (e.code !== 'ENOENT') log('replay script: the kept one is damaged, made again'); }
    let code;
    try { code = await make(name, await source(name)); }
    catch (err) {
      // Upgrade from a client that kept only patched copies, or a new patcher that no longer matches an old game.
      const candidates = await Promise.all(older(name).map(async f => {
        const file = path.join(folder, f);
        const stat = await fs.promises.stat(file).catch(() => null);
        return { file, at: stat ? stat.mtimeMs : 0 };
      }));
      for (const candidate of candidates.sort((a, b) => b.at - a.at)) {
        try {
          const previous = await prepared(candidate.file);
          log('replay script: using previous local patch for', name, String(err.message));
          return previous;
        } catch { /* try another intact copy of this exact game build */ }
      }
      throw err;
    }
    // (not waited for: the replay opens meanwhile)
    write(full, `${sum(code)}\n${code}`).then(trim).catch(warn);
    return code;
  }
  return {
    has, source, trim,
    archived: name => valid(name) && fs.existsSync(sourceFile(name)),
    code(name) {
      if (!valid(name)) return Promise.reject(new Error('invalid game version'));
      if (job && job.name === name) return job.code;
      if (!pending.has(name)) pending.set(name, load(name).finally(() => pending.delete(name)));
      const mine = job = { name, code: pending.get(name) };
      mine.code.catch(() => { if (job === mine) job = null; });
      return mine.code;
    },
  };
}

module.exports = { keep, SCRIPT };
