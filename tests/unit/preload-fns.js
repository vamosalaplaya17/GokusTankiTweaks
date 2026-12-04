/*
 * Pure helpers of src/preload.js for unit tests: preload is one big page script (it needs the game's page), so its
 * top-level declarations are cut out by name and run alone in a vm context with the globals a test gives.
 *   const { histEsc, presetFreeName } = preloadFns(['histEsc', 'presetNameTaken', 'presetFreeName'], { settings: {...} });
 * A function declaration runs from "function <name>(" at a line's start to the next line that is just "}"; a const from
 * "const <name> =" to the first line ending in ";" where its brackets are closed.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'preload.js'), 'utf8').split(/\r?\n/);

function cut(name) {
  const fnAt = SRC.findIndex((l) => l.startsWith(`function ${name}(`) || l.startsWith(`async function ${name}(`));
  if (fnAt >= 0) {
    const end = SRC.findIndex((l, i) => i > fnAt && l === '}');
    if (end < 0) throw new Error(`${name}: no end`);
    return SRC.slice(fnAt, end + 1).join('\n');
  }
  const cAt = SRC.findIndex((l) => l.startsWith(`const ${name} =`));
  if (cAt < 0) throw new Error(`${name}: not a top-level function or const in preload.js`);
  let depth = 0;
  for (let i = cAt; i < SRC.length; i++) {
    for (const ch of SRC[i]) { if ('([{'.includes(ch)) depth++; else if (')]}'.includes(ch)) depth--; }
    if (depth <= 0 && /;\s*$/.test(SRC[i])) return SRC.slice(cAt, i + 1).join('\n').replace(/^const /, 'var ');
  }
  throw new Error(`${name}: no end`);
}

/** The named declarations (in this order: dependencies first) run in a context with `globals`; returns them by name. */
function preloadFns(names, globals = {}) {
  const ctx = vm.createContext({ ...globals });
  vm.runInContext(names.map(cut).join('\n'), ctx, { filename: 'preload.js (cut)' });
  return Object.fromEntries(names.map((n) => [n, ctx[n]]));
}

module.exports = { preloadFns, PRELOAD_LINES: SRC };
