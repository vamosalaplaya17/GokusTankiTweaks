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

// (the page script's parts, src/page/, joined: src/preload.js is generated from them)
const page = require('../../scripts/build-preload.js');
const SRC = page.code().split(/\r?\n/);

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
    if (depth <= 0 && /;\s*(\/\/.*)?$/.test(SRC[i])) return SRC.slice(cAt, i + 1).join('\n').replace(/^const /, 'var ');
  }
  throw new Error(`${name}: no end`);
}

/** The named declarations (in this order: dependencies first) run in a context with `globals`; returns them by name. */
function preloadFns(names, globals = {}) {
  const ctx = vm.createContext({ ...globals });
  vm.runInContext(names.map(cut).join('\n'), ctx, { filename: 'preload.js (cut)' });
  return Object.fromEntries(names.map((n) => [n, ctx[n]]));
}

/** The text of the one statement with `inside` in it: from the line that starts with `start` before it to the next line that is `end`. */
function block(start, inside, end) {
  const at = SRC.findIndex((l) => l.includes(inside));
  let from = at;
  while (from >= 0 && !SRC[from].startsWith(start)) from--;
  const to = SRC.findIndex((l, i) => i >= at && l === end);
  if (at < 0 || from < 0 || to < 0) throw new Error(`no statement "${start}" with "${inside}"`);
  return SRC.slice(from, to + 1).join('\n');
}

module.exports = { preloadFns, block, PRELOAD_LINES: SRC, whereCode: page.whereCode };
