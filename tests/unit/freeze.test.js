/* Freezes: src/freeze.js (the page asked every 2 s; what's logged when it doesn't answer or draws nothing) and the client's
 * observers' loop guard (015-perf loopGuard). Fake page, window and clock. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { EventEmitter } = require('events');
const { preloadFns } = require('./preload-fns.js');
const FILE = path.join(__dirname, '..', '..', 'src', 'freeze.js');

function page(t, id) {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  delete require.cache[FILE];
  const freeze = require(FILE);
  const c = new EventEmitter();
  const log = [];
  const st = { answers: true, drew: true, front: true, tools: false, stack: 'Error\n    at hang (https://s.eu.tankionline.com/static/js/main.1.js:1:22)\n    at tick (https://x/y.js:3:4)' };
  Object.assign(c, { id, isDestroyed: () => false, isDevToolsOpened: () => st.tools, mainFrame: { collectJavaScriptCallStack: async () => st.stack },
    send: (_ch, n) => { st.asked = n; if (st.answers) freeze.pong(id, { n, drew: st.drew, visible: true, battle: true }); } });
  freeze.watch(c, { log: (l) => log.push(l), win: { isDestroyed: () => false, isFocused: () => st.front, isMinimized: () => false } });
  const run = async (s) => { for (let i = 0; i < s * 2; i++) { t.mock.timers.tick(500); for (let k = 0; k < 8; k++) await Promise.resolve(); } };
  return { freeze, c, log, st, run };
}

test('freeze: nothing said while the page answers, loads or has its console open', async (t) => {
  const { freeze, c, log, st, run } = page(t, 1);
  st.answers = false;
  await run(20); // (not there yet: a page loading isn't asked)
  assert.deepEqual(log, []);
  freeze.pong(1, { n: 0 });
  st.answers = true;
  await run(20);
  st.tools = true; st.answers = false;
  await run(20);
  st.tools = false;
  c.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  await run(20);
  assert.deepEqual(log, []);
  assert.equal(freeze.frozen(1), false);
});

test('freeze: a page that stops answering: how long, where, what it runs; F5 knows; back again', async (t) => {
  const { freeze, log, st, run } = page(t, 2);
  freeze.pong(2, { n: 0 });
  await run(5);
  st.answers = false;
  await run(12);
  assert.match(log[0], /^page frozen: no answer for 4 s \(window in front, in a battle\)$/);
  assert.match(log[1], /^page frozen, running: .*hang \(?main\.1\.js:1:22 < tick \(?y\.js:3:4/);
  assert.equal(log.filter((l) => /running/).length <= 4, true);
  assert.equal(freeze.frozen(2), true);
  freeze.pong(2, { n: st.asked, drew: true, visible: true });
  assert.match(log.at(-1), /^page answers again after \d+(\.\d)? s$/);
  assert.equal(freeze.frozen(2), false);
});

test('freeze: it answers but draws nothing (graphics): only with the window in front', async (t) => {
  const { freeze, log, st, run } = page(t, 3);
  freeze.pong(3, { n: 0 });
  st.front = false; st.drew = false;
  await run(20);
  assert.deepEqual(log, []);
  st.front = true;
  await run(12);
  assert.equal(log.length, 1);
  assert.match(log[0], /^picture frozen: no frame drawn for \d+ s, the page's script runs on \(in a battle\)$/);
  st.drew = true;
  await run(3);
  assert.match(log.at(-1), /^the picture moves again after/);
});

test('freeze: the policy header only on the game page, what it has stays', () => {
  const freeze = require(FILE);
  let f = null;
  const ses = { webRequest: { onHeadersReceived: (_filter, g) => { assert.equal(f, null, 'once per session'); f = g; } } };
  freeze.stackHeader(ses);
  freeze.stackHeader(ses);
  const ask = (d) => { let r = null; f(d, (x) => { r = x; }); return r; };
  assert.deepEqual(ask({ resourceType: 'mainFrame', responseHeaders: { A: ['1'] } }), { responseHeaders: { A: ['1'], 'Document-Policy': ['include-js-call-stacks-in-crash-reports'] } });
  assert.deepEqual(ask({ resourceType: 'mainFrame', responseHeaders: { 'document-policy': ['x'] } }).responseHeaders['document-policy'], ['x, include-js-call-stacks-in-crash-reports']);
  assert.deepEqual(ask({ resourceType: 'xhr', responseHeaders: {} }), {});
});

test('loop guard: an observer that keeps running without a timer getting its turn is left out until one does', () => {
  let now = 0;
  const timers = [], sent = [];
  const { loopGuard } = preloadFns(['perfLabels', 'perfSrcLabels', 'perfLabel', 'loopGuard'], { performance: { now: () => now }, window: { setTimeout: (f) => timers.push(f) }, ipcRenderer: { send: (_c, l) => sent.push(l) } });
  let runs = 0;
  const job = function kdTick() { runs++; };
  const g = loopGuard(job, job);
  // (many at once, but quickly: fine)
  for (let i = 0; i < 5000; i++) g([], null);
  assert.equal(runs, 5000);
  timers.splice(0).forEach((f) => f());
  // (on and on)
  for (let i = 0; i < 5000; i++) { now += 1; g([], null); }
  assert.ok(runs < 6100, `stopped (${runs - 5000})`);
  assert.match(sent[0], /^endless loop stopped: observer kdTick/);
  assert.ok(sent.length <= 5);
  // (a timer had its turn: it works again)
  const was = runs;
  timers.splice(0).forEach((f) => f());
  g([], null);
  assert.equal(runs, was + 1);
});
