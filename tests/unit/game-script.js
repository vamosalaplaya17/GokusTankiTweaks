/*
 * The game's current script for the tests: its name from the play page, downloaded once into .cache/game (gitignored:
 * nothing of the game goes into the repo). Offline: the newest one in the cache. TK_GAME_SCRIPT=<file> uses that file.
 */
const fs = require('fs');
const path = require('path');

const CACHE = path.join(__dirname, '..', '..', '.cache', 'game');
const PLAY = 'https://tankionline.com/play/';
const STATIC = 'https://s.eu.tankionline.com/static/js/';
const HEADERS = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' };

function newestCached() {
  try {
    const files = fs.readdirSync(CACHE).filter((f) => /^main\.[0-9a-f]+\.js$/.test(f));
    files.sort((a, b) => fs.statSync(path.join(CACHE, b)).mtimeMs - fs.statSync(path.join(CACHE, a)).mtimeMs);
    return files[0] || null;
  } catch (e) { return null; }
}

/** -> { name, code, offline } */
async function gameScript() {
  if (process.env.TK_GAME_SCRIPT) {
    const f = process.env.TK_GAME_SCRIPT;
    return { name: path.basename(f), code: fs.readFileSync(f, 'utf8'), offline: false };
  }
  let name = null;
  try {
    const html = await (await fetch(PLAY, { headers: HEADERS, signal: AbortSignal.timeout(15000) })).text();
    name = (html.match(/main\.[0-9a-f]+\.js/) || [])[0] || null;
  } catch (e) { /* offline */ }
  if (!name) {
    const cached = newestCached();
    if (!cached) throw new Error('game script: no network and nothing in .cache/game');
    return { name: cached, code: fs.readFileSync(path.join(CACHE, cached), 'utf8'), offline: true };
  }
  const file = path.join(CACHE, name);
  if (!fs.existsSync(file)) {
    const r = await fetch(STATIC + name, { headers: HEADERS, signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error(`game script: ${name} answered ${r.status}`);
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(file, await r.text());
  }
  fs.utimesSync(file, new Date(), new Date()); // (the newest = the one in use)
  return { name, code: fs.readFileSync(file, 'utf8'), offline: false };
}

module.exports = { gameScript, CACHE };
