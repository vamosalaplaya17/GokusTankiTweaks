'use strict';

/**
 * The game's script made ready for the replay window, kept (0.3.1): making it takes ~4 s, and it's the same for every replay of a game version.
 * In userData/replay-script, one file per game version and patcher: "<name>.<sign>", its first line = the checksum of the rest (a file cut off or emptied by a
 * power cut is made again). The newest KEEP stay.
 * keep({ dir(), sign() = which patcher, make(name) -> promise of the code, log }) -> { code(name) -> promise }
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KEEP = 2;
const sum = (text) => crypto.createHash('sha1').update(text).digest('hex');

function keep({ dir, sign, make, log }) {
  let job = null; // (the last one asked for: { name, code })
  async function load(name) {
    const folder = dir(), file = `${name}.${sign()}`, full = path.join(folder, file);
    try {
      const t = await fs.promises.readFile(full, 'utf8');
      if (t[40] === '\n' && t.slice(0, 40) === sum(t.slice(41))) return t.slice(41);
      log('replay script: the kept one is damaged, made again');
    } catch { /* not there yet */ }
    const code = await make(name);
    // (not waited for: the replay opens meanwhile)
    (async () => {
      await fs.promises.mkdir(folder, { recursive: true });
      await fs.promises.writeFile(`${full}.tmp`, `${sum(code)}\n${code}`);
      await fs.promises.rename(`${full}.tmp`, full);
      const l = [];
      for (const f of await fs.promises.readdir(folder)) l.push({ f, at: f === file ? Infinity : (await fs.promises.stat(path.join(folder, f))).mtimeMs });
      for (const x of l.sort((a, b) => b.at - a.at).slice(KEEP)) await fs.promises.unlink(path.join(folder, x.f));
    })().catch((err) => log('replay script: not kept:', String((err && (err.code || err.message)) || err)));
    return code;
  }
  return {
    code(name) {
      if (job && job.name === name) return job.code;
      const mine = job = { name, code: load(name) };
      mine.code.catch(() => { if (job === mine) job = null; });
      return mine.code;
    },
  };
}

module.exports = { keep };
