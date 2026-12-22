/*
 * The game window itself (main.js createWindow / interceptGameScript) with a stand-in window: the game script's way through
 * the patcher (F5 meanwhile, a download that hangs, a patcher that never ends), no connection, the client's keys.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('events');
const { load } = require('./sandbox.js');
const fs = require('node:fs');
const path = require('node:path');

test('a closed console pipe stops console writes and leaves the file log running', () => {
  const stdout = new EventEmitter();
  const s = load('src/main.js', { stdout, expose: ['log', 'logFile', 'consoleMirror'] });
  try {
    const broken = Object.assign(new Error('broken pipe'), { code: 'EPIPE' });
    s.fns.log('before close');
    stdout.emit('error', broken);
    s.fns.log('after close');
    assert.ok(s.logs.some(line => line.includes('before close')));
    assert.ok(!s.logs.some(line => line.includes('after close')));
    assert.match(fs.readFileSync(s.fns.logFile(), 'utf8'), /after close/);
    let attempts = 0;
    const write = s.fns.consoleMirror(null, () => { attempts++; throw broken; });
    write('first'); write('again');
    assert.equal(attempts, 1);
    assert.throws(() => stdout.emit('error', new Error('other error')), /other error/);
  } finally { s.cleanup(); }
});

test('only unpackaged test clients can isolate match history, replays, folder preferences and bookmarks', () => {
  for (const [packaged, mode, isolated] of [[false, '1', true], [true, '1', false], [false, '0', false]]) {
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'tk-storage-'));
    const root = path.join(dir, 'scratch');
    fs.mkdirSync(root);
    const s = load('src/main.js', { dir, packaged, env: { TK_TEST: mode, TK_TEST_REPLAY_ROOT: root },
      expose: ['replayRoot', 'replayDir', 'replayDirFile', 'historyFile', 'loadHistory'] });
    try {
      const base = isolated ? root : s.paths.userData;
      assert.equal(s.fns.replayRoot(), base);
      assert.equal(s.fns.replayDir(), path.join(base, 'replays'));
      assert.equal(s.fns.replayDirFile(), path.join(base, 'replay-dir.json'));
      assert.equal(s.fns.historyFile(), path.join(base, 'match-history.json'));
      const original = Array.from({ length: 300 }, (_, i) => ({ key: 'match' + i, start: 300 - i }));
      fs.writeFileSync(path.join(s.paths.userData, 'match-history.json'), JSON.stringify(original));
      assert.equal(s.fns.loadHistory()[0].key, 'match0');
      s.send('tk:history-put', s.page(), { key: 'reconnected', start: 301 });
      s.flush();
      const written = JSON.parse(fs.readFileSync(s.fns.historyFile(), 'utf8'));
      assert.equal(written.length, 300);
      assert.equal(written[0].key, 'reconnected');
      if (isolated) assert.deepEqual(s.read('match-history.json'), original);
    } finally { s.cleanup(); }
  }
});

const SCRIPT = 'https://s.eu.tankionline.com/static/js/main.abc123.js';
const wait = async (f, what, ms = 8000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms;) { const r = f(); if (r) return r; await new Promise((ok) => setTimeout(ok, 5)); }
  throw new Error(`never came: ${what}`);
};

/** main.js with one game window. fetches: the script's downloads asked for, each { ok(text), fail(err), signal }. */
async function client() {
  const wins = [], fetches = [];
  let s = null;
  const errors = [];
  class Win extends EventEmitter {
    constructor({ title }) {
      super();
      this.title = title;
      this.gone = false;
      const wc = this.webContents = new EventEmitter();
      const alive = () => { if (this.gone) throw new TypeError('Object has been destroyed'); };
      Object.assign(wc, { id: 1 + wins.length, loaded: [], got: [], reloads: 0, isDestroyed: () => this.gone, isDevToolsOpened: () => false, tools: 0, toggleDevTools: () => { wc.tools++; },
        getUserAgent: () => 'UA', loadURL: async (u) => { alive(); wc.loaded.push(u); }, reload: () => { alive(); wc.reloads++; }, send: (ch) => wc.got.push(ch), sendInputEvent() {},
        setWindowOpenHandler() {}, getURL: () => 'https://tankionline.com/play/',
        session: { clearStorageData: async () => {}, webRequest: { onSendHeaders() {}, onCompleted() {}, onErrorOccurred() {}, onHeadersReceived() {} } } });
      const dbg = wc.debugger = new EventEmitter();
      // (a request of a page that's gone can't be answered any more, as in Chromium)
      const open = new Set();
      Object.assign(dbg, { attach() {}, cmds: [], sendCommand: async (m, p) => { dbg.cmds.push([m, p && p.requestId]); if (p && p.requestId && !open.delete(p.requestId)) throw new Error('Invalid InterceptionId.'); },
        ask: (id) => { open.add(id); dbg.emit('message', {}, 'Fetch.requestPaused', { requestId: id, request: { url: SCRIPT } }); }, drop: () => open.clear() });
      wins.push(this);
      s.app('web-contents-created', {}, wc);
    }
    getTitle() { return this.title; }
    setTitle(title) { this.title = title; }
    flashFrame() {}
    isDestroyed() { return this.gone; } isVisible() { return true; } isFocused() { return true; } isMinimized() { return false; } isFullScreen() { return false; } setFullScreen() {}
    static getAllWindows() { return wins.filter((w) => !w.gone); } static fromWebContents(wc) { return wins.find((w) => w.webContents.id === wc.id) || null; } static getFocusedWindow() { return null; }
  }
  const electron = { BrowserWindow: Win, net: { fetch: (url, o = {}) => new Promise((ok, no) => {
    if (!url.includes('/static/js/main.')) { no(new Error('not here')); return; }
    if (o.signal) o.signal.addEventListener('abort', () => no(o.signal.reason));
    fetches.push({ ok: (t) => ok(new Response(t)), fail: no });
  }) } };
  s = load('src/main.js', { expose: ['createWindow', 'patchReports', 'replaySpotifyInput', 'spotify', 'settingsFor'], electron });
  // (an error thrown inside one of the client's timers = Electron's message box)
  const flush = () => { try { s.flush(); } catch (e) { errors.push(e); } };
  const win = s.fns.createWindow();
  const wc = win.webContents;
  await wait(() => wc.loaded.length, 'the game page');
  const nav = () => { wc.debugger.drop(); wc.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false }); };
  nav();
  const key = (k, o = {}) => { let kept = false; wc.emit('before-input-event', { preventDefault: () => { kept = true; } }, { type: 'keyDown', key: k, code: k, control: false, alt: false, shift: false, meta: false, isAutoRepeat: false, ...o }); return kept; };
  const answers = () => wc.debugger.cmds.filter(([m]) => m !== 'Fetch.enable').map(([m, id]) => `${m.replace('Fetch.', '')} ${id}`);
  return { s, win, wc, nav, key, flush, fetches, errors, answers, report: () => s.fns.patchReports.get(wc.id) || [], send: (ch, v) => s.send(ch, s.page(wc.id), v) };
}

test('only the main window keeps the exact Medal title when accounts change focus', async () => {
  const { s, win, wc } = await client();
  try {
    const other = s.fns.createWindow({ key: 'second', name: 'Two' });
    const second = other.webContents;
    await wait(() => second.loaded.length, 'the second game page');
    for (const focused of [other, win, other]) {
      s.app('browser-window-focus', {}, focused);
      let blocked = false;
      focused.emit('page-title-updated', { preventDefault() { blocked = true; } }, 'Tanki Online');
      assert.ok(blocked);
      assert.equal(win.getTitle(), 'Tanki Online');
      assert.equal(other.getTitle(), 'Tanki Online – Two');
      assert.equal(win.webContents, wc);
      assert.equal(other.webContents, second);
    }
  } finally { s.cleanup(); }
});

test('replay shortcuts use the game bindings but send notes and F9 only to the replay', async () => {
  const { s, win, wc } = await client();
  const { replaySpotifyInput, spotify, settingsFor } = s.fns;
  const actions = [], messages = [];
  spotify.hotkey = async (action, starting) => { actions.push(action); starting(); return { ok: true }; };
  const replay = { isDestroyed: () => false, send: (...args) => messages.push(args.slice(0, 2)) };
  const key = (code, extra = {}, editing = false) => replaySpotifyInput({ code, ...extra }, win, editing, replay);
  assert.equal(key('F11'), false);
  assert.equal(key('F12'), false);
  assert.equal(key('F11', { control: true }), true);
  assert.equal(key('F11', { control: true, isAutoRepeat: true }), true);
  await Promise.resolve();
  assert.deepEqual(messages, [['tk:spotify-hotkey', 'starting'], ['tk:spotify-hotkey', 'toggle']]);
  assert.equal(key('F9'), true);
  assert.deepEqual(messages.at(-1), ['tk:toggle-spotify']);
  assert.deepEqual(wc.got.filter(ch => ch.includes('spotify')), ['tk:spotify-close']);
  const prefs = settingsFor(wc);
  prefs.spotifyNextKey = { code: 'KeyN' };
  assert.equal(key('KeyN', {}, true), false);
  assert.equal(key('KeyN'), true);
  assert.equal(key('F12', { control: true }), false);
  prefs.spotifyHotkeys = false;
  assert.equal(key('F11', { control: true }), false);
  prefs.spotify = false;
  assert.equal(key('F9'), false);
  assert.deepEqual(actions, ['toggle', 'next']);
});

test('game script: patched and handed over; the report is the page\'s', async () => {
  const c = await client();
  try {
    c.wc.debugger.ask('r1');
    (await wait(() => c.fetches[0], 'the download')).ok('var a=1;');
    await wait(() => c.answers().length, 'the answer');
    assert.deepEqual(c.answers(), ['fulfillRequest r1']);
    assert.ok(c.report().length > 50 && !c.report().some((p) => p.id === 'interceptor'));
  } finally { c.s.cleanup(); }
});

test('F5 while the script is still being patched: the old page\'s request says nothing about the new page', async () => {
  const c = await client();
  try {
    c.wc.debugger.ask('old');
    const f = await wait(() => c.fetches[0], 'the download');
    c.nav();
    c.wc.debugger.ask('new');
    f.ok('var a=1;');
    await wait(() => c.answers().includes('fulfillRequest new'), 'the new page\'s script');
    await new Promise((ok) => setTimeout(ok, 30));
    assert.equal(c.fetches.length, 1, 'one download for both');
    assert.ok(!c.report().some((p) => p.id === 'interceptor'), 'not "unavailable" though it is patched');
    assert.ok(c.report().length > 50);
  } finally { c.s.cleanup(); }
});

test('a download without any data: given up, tried once more, then the game unpatched; F5 starts a new one', async () => {
  const c = await client();
  try {
    c.wc.debugger.ask('r1');
    await wait(() => c.fetches.length === 1, 'the download');
    c.flush(); // (30 s without data)
    await wait(() => c.fetches.length === 2, 'the second try');
    c.flush();
    await wait(() => c.answers().length, 'the game goes on');
    assert.deepEqual(c.answers(), ['continueRequest r1']);
    assert.equal(c.report()[0].id, 'interceptor', 'F8 says so');
    c.nav();
    c.wc.debugger.ask('r2');
    (await wait(() => c.fetches[2], 'a new download')).ok('var a=1;');
    await wait(() => c.answers().includes('fulfillRequest r2'), 'patched this time');
  } finally { c.s.cleanup(); }
});

test('a patcher that never ends (a game update): the game unpatched after a while, not patched on the main thread', async () => {
  const c = await client();
  try {
    c.wc.debugger.ask('r1');
    const f = await wait(() => c.fetches[0], 'the download');
    f.ok(`var a=1;${'/* x */'.repeat(1000)}`);
    // (the time limit set with the worker's start runs out before the worker is done)
    for (let i = 0; i < 400 && !c.answers().length; i++) { c.flush(); await new Promise((ok) => setImmediate(ok)); }
    await wait(() => c.answers().length, 'the game goes on');
    assert.deepEqual(c.answers(), ['continueRequest r1']);
    assert.ok(!c.s.logs.some((l) => /main thread/.test(l)));
  } finally { c.s.cleanup(); }
});

test('network retries coalesce and cannot interrupt a newer game navigation', async () => {
  const c = await client();
  try {
    const fail = () => c.wc.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', 'x', true);
    fail(); fail();
    c.wc.emit('did-start-navigation', { isMainFrame: true, url: c.wc.loaded.at(-1) });
    c.flush();
    assert.equal(c.wc.loaded.filter(url => url.startsWith('https:')).length, 2);
    fail();
    c.nav();
    const count = c.wc.loaded.length;
    c.flush();
    assert.equal(c.wc.loaded.length, count);
    assert.ok(c.s.logs.some(line => line.includes('game page load failed -106')));
  } finally { c.s.cleanup(); }
});

test('no connection: tried again after 5 s; a window closed meanwhile is no error', async () => {
  const c = await client();
  try {
    const fail = () => c.wc.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', 'x', true);
    fail();
    assert.match(c.wc.loaded.at(-1), /^data:text\/html/);
    c.flush();
    assert.match(c.wc.loaded.at(-1), /^https:\/\/tankionline\.com\/play/);
    fail();
    c.win.gone = true;
    c.flush();
    await new Promise((ok) => setTimeout(ok, 10));
    assert.deepEqual(c.errors, []);
  } finally { c.s.cleanup(); }
});

test('the client\'s keys: held down they count once', async () => {
  const c = await client();
  try {
    const held = { isAutoRepeat: true };
    const n = (ch) => c.wc.got.filter((x) => x === ch).length;
    for (const [k, count] of [['F8', () => n('tk:toggle-menu')], ['F9', () => n('tk:toggle-spotify')], ['F5', () => c.wc.reloads], ['F12', () => c.wc.tools]]) {
      assert.ok(c.key(k), k);
      for (let i = 0; i < 5; i++) assert.ok(c.key(k, held), `${k} held: still kept from the game`);
      assert.equal(count(), 1, k);
    }
  } finally { c.s.cleanup(); }
});

test('a key slot waiting for a key / a text field: per window, and over with the page', async () => {
  const c = await client();
  try {
    c.send('tk:keys-listening', true);
    assert.ok(!c.key('F8'), 'the slot gets it');
    c.nav(); // (F5 while it waits)
    assert.ok(c.key('F8'), 'F8 works again');
    c.s.send('tk:keys-listening', c.s.page(77), true);
    assert.ok(c.key('F8'), 'another window\'s slot');
    c.send('tk:menu-keys', [{ code: 'KeyB' }, null, null]);
    c.send('tk:typing', true);
    assert.ok(!c.key('KeyB'), 'a letter is typed');
    c.nav();
    assert.ok(c.key('KeyB'));
  } finally { c.s.cleanup(); }
});
