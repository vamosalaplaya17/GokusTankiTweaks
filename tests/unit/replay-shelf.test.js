/*
 * The replay manager (stage 6): reading a file's meta only, the list the panel shows (src/replay-shelf.js), favourites / notes / pictures, deleting only
 * the replay, the window's requests (allowed), and the panel itself (src/replay-page.js shelfMake / shelfAlone in a small DOM: tests/unit/mini-dom.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { load } = require('./sandbox.js');
const { dom } = require('./mini-dom.js');
const R = require('../../src/replays.js');
const { shelf: shelfOf, cardOf, PIC } = require('../../src/replay-shelf.js');

const HEX = '2aaaaabafef60001', HEX2 = '2aaaaabafef60002', HEX3 = '2aaaaabafef60003';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tk-shelf-'));
const files = (dir) => { try { return fs.readdirSync(dir).sort(); } catch { return []; } };
/** A store in dir; entries: key -> the match history's entry. */
function storeIn(dir, entries = {}, over = {}) {
  const logs = [];
  return { logs, ...R.store({ dir: () => dir, log: (...a) => logs.push(a.join(' ')), entry: (k) => entries[k] || null, limit: () => 0, ...over }) };
}
/** One finished file: its battle, start, the match history's entry, the script it was played with. */
function write(s, key, entry, { script = 'main.01e07fd1.js', at = 1000, end = 61000, bytes = 3000, over = true } = {}) {
  s.data(7, { key, first: true, at, from: at + 500, end: at + 600, bytes: new Uint8Array(Buffer.alloc(bytes, 7)) }, { client: '0.3.1', script });
  if (over) s.data(7, { key, over: true, end, bytes: new Uint8Array(0) }); else s.finish(7);
}
const ENTRY = (o = {}) => ({ map: 'Sandbox', mode: 'CTF', formatName: 'Railgun Master', teams: { A: 7, B: 2 }, result: 'win', start: 1000, end: 61000,
  players: [{ name: 'Me', clan: 'CL', rank: 30, team: 'TEAM_A', score: 417, kills: 33, deaths: 12, me: true }, { name: 'Other', rank: 25, team: 'TEAM_B', score: 100, kills: 5, deaths: 9 },
    { name: 'Gone', rank: 20, team: 'TEAM_B', score: 40, kills: 1, deaths: 2, gone: true }, { name: 'NeverPlayed', team: 'TEAM_B', gone: true }], ...o });

test('replays: a file\'s meta without its data (the manager\'s list); cut short, damaged, another version: the same reasons as reading it all', () => {
  const dir = tmp();
  try {
    const key = `${HEX}-1700000000000`, s = storeIn(dir, { [key]: ENTRY() });
    write(s, key, ENTRY(), { bytes: 200000 });
    const f = path.join(dir, `${key}.tkreplay`), whole = R.read(fs.readFileSync(f));
    const m = R.metaOf(f);
    assert.deepEqual(m.meta, whole.meta);
    assert.equal(m.cut, false);
    assert.equal(m.raw.length, 0, 'no data read');
    const two = R.metaOf(f, 2);
    assert.ok(two.raw.length > 0 && whole.raw.subarray(0, two.raw.length).equals(two.raw), 'the first data frames, as they are');
    // cut short (the client gone while writing): its meta without the end
    const b = fs.readFileSync(f), cut = path.join(dir, `${HEX}-1700000000001.tkreplay`);
    fs.writeFileSync(cut, b.subarray(0, Math.floor(b.length * 0.5)));
    const c = R.metaOf(cut);
    assert.equal(c.cut, true);
    assert.equal(c.meta.end, undefined);
    assert.equal(c.meta.script, 'main.01e07fd1.js');
    // the same reasons as read()
    const other = (fn) => { const x = Buffer.from(b); fn(x); fs.writeFileSync(cut, x); return () => R.metaOf(cut); };
    assert.throws(other((x) => { x[8] = 2; }), /another version/);
    assert.throws(other((x) => { x.fill(0, 0, 4); }), /not a replay/);
    assert.throws(other((x) => { x[16] = 0; }), /damaged/, 'its JSON');
    fs.writeFileSync(cut, 'hello');
    assert.throws(() => R.metaOf(cut), /not a replay/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('replays: over the size limit a favourite is never deleted, the oldest of the rest go', () => {
  const dir = tmp();
  try {
    let max = 1e9;
    const favs = new Set([`${HEX}-1700000000001`]);
    const s = storeIn(dir, {}, { limit: () => max, entry: () => ({}), kept: (n) => favs.has(n) });
    const noise = () => new Uint8Array(require('crypto').randomBytes(20000));
    for (let i = 1; i <= 5; i++) {
      const key = `${HEX}-170000000000${i}`;
      if (i === 5) max = 65000;
      s.data(1, { key, first: true, at: 1, from: 1, end: 2, bytes: noise() }, {});
      if (i < 5) { s.finish(1); fs.utimesSync(path.join(dir, `${key}.tkreplay`), i, i); } else s.data(1, { key, over: true, end: 3, bytes: new Uint8Array(0) });
    }
    assert.deepEqual(files(dir).map((f) => f.slice(-10, -9)), ['1', '4', '5'], 'the favourite (1) stays, 2 and 3 went');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('replays: one replay deleted by its name, never by a path; not the one being recorded', () => {
  const dir = tmp();
  try {
    const key = `${HEX}-1700000000000`, s = storeIn(dir, { [key]: ENTRY() });
    write(s, key, ENTRY());
    s.data(7, { key: `${HEX2}-1700000000000`, first: true, at: 1, from: 1, end: 2, bytes: new Uint8Array(10) }, {}); // (being recorded)
    for (const bad of ['../x', `${key}.tkreplay`, '', null, `..\\${key}`]) assert.equal(s.removeOne(bad), false, String(bad));
    assert.equal(s.removeOne(`${HEX2}-1700000000000`), false, 'still being recorded');
    assert.equal(s.byName(`${HEX2}-1700000000000`), null);
    assert.equal(s.byName(key), path.join(dir, `${key}.tkreplay`));
    assert.equal(s.removeOne(key), true);
    assert.deepEqual(files(dir), [`${HEX2}-1700000000000.tkreplay`]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('shelf: a card per file out of its meta; by time alone, the newest first, whatever battle a round belongs to; what can\'t be played says why', async () => {
  const dir = tmp(), ud = tmp();
  try {
    const k1 = `${HEX}-1700000000000`, k2 = `${HEX}-1700000100000`, k3 = `${HEX2}-1700000050000`;
    const s = storeIn(dir, { [k1]: ENTRY({ start: 1000 }), [k2]: ENTRY({ start: 2000, teams: { A: 1, B: 7 }, result: 'loss' }), [k3]: ENTRY({ start: 1500, map: 'Island', mm: true }) });
    write(s, k1, null); write(s, k2, null, { script: 'main.aaaaaa11.js' }); write(s, k3, null, { script: '../evil.js' });
    fs.writeFileSync(path.join(dir, `${HEX3}-1700000060000.tkreplay`), 'not one');
    const sh = shelfOf({ store: s, userData: () => ud, log: () => {}, script: (n) => (n === 'main.aaaaaa11.js' ? 'gone' : 'ok') });
    const l = await sh.list();
    assert.equal(l.length, 4);
    const by = Object.fromEntries(l.map((c) => [c.id, c]));
    // (k1 and k2: one battle, two rounds (1000, 2000); k3, another battle, began between them (1500): it stands between them)
    assert.deepEqual(l.map((c) => [c.id, c.round]), [[`${HEX3}-1700000060000`, 0], [k2, 2], [k3, 0], [k1, 1]], 'the damaged one: by its file\'s time');
    assert.equal(by[k1].map, 'Sandbox');
    assert.deepEqual(by[k1].teams, { A: 7, B: 2 });
    assert.equal(by[k1].result, 'win');
    assert.deepEqual(by[k1].mine, { score: 417, kills: 33, deaths: 12 });
    assert.equal(by[k1].team, 'TEAM_A');
    assert.equal(by[k1].len, 60000 - 500);
    assert.equal(by[k1].type, 'Railgun Master');
    assert.equal(by[k1].why, '');
    assert.equal(by[k1].players.length, 4);
    assert.equal(by[k3].type, 'Matchmaking');
    assert.equal(by[k3].why, 'Can\'t be played', 'no script it knows');
    assert.equal(by[k2].why, 'Game version unavailable');
    assert.equal(by[`${HEX3}-1700000060000`].why, 'Not a replay');
    // the texts in a file are capped
    const c = cardOf({ name: k1, key: k1, size: 1, at: 1 }, { entry: { map: 'x'.repeat(500), players: [{ name: 'n'.repeat(99), clan: 'c'.repeat(99), rank: 1e9, team: 'EVIL', me: 'yes' }] } }, 0);
    assert.deepEqual([c.map.length, c.players[0].name.length, c.players[0].clan.length, c.players[0].rank, c.players[0].team, c.players[0].me], [40, 30, 20, 99, '', false]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(ud, { recursive: true, force: true }); }
});

test('shelf: favourites and their notes are kept (also after a restart), go with their replay; deleting a replay leaves its match history entry', async () => {
  const dir = tmp(), ud = tmp();
  try {
    const k1 = `${HEX}-1700000000000`, k2 = `${HEX}-1700000100000`, s = storeIn(dir, { [k1]: ENTRY(), [k2]: ENTRY() });
    write(s, k1, null); write(s, k2, null);
    const sh = shelfOf({ store: s, userData: () => ud, log: () => {} });
    assert.equal(sh.star('../x', true), false);
    assert.equal(sh.star(`${HEX}-1799999999999`, true), false, 'no such replay');
    assert.equal(sh.note(k1, 'no star yet'), false);
    assert.equal(sh.star(k1, true), true);
    assert.equal(sh.note(k1, `  a good one\u0007 ${'x'.repeat(100)}`), true);
    const again = shelfOf({ store: s, userData: () => ud, log: () => {} }); // (the client started again)
    const l = await again.list();
    const c = l.find((x) => x.id === k1);
    assert.equal(c.fav, true);
    assert.equal(c.note, `a good one ${'x'.repeat(100)}`.slice(0, 60));
    assert.equal(again.isFav(k1), true);
    assert.deepEqual(again.favKeys(), [k1]);
    // unstarred: its note goes too
    again.star(k1, false); again.star(k1, true);
    assert.equal((await again.list()).find((x) => x.id === k1).note, '');
    // only the replay: the file goes, its star with it
    assert.equal(again.remove(k1), true);
    assert.deepEqual(files(dir), [`${k2}.tkreplay`]);
    assert.equal(again.isFav(k1), false);
    // deleted some other way (the match history's bin): tidy() lets its star go
    again.star(k2, true);
    fs.rmSync(path.join(dir, `${k2}.tkreplay`));
    again.tidy();
    assert.equal(again.isFav(k2), false);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ud, 'replay-favs.json'), 'utf8')), {});
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(ud, { recursive: true, force: true }); }
});

test('shelf: the maps\' pictures from the lobby, only the game\'s own pictures; the window loads only those', async () => {
  const dir = tmp(), ud = tmp();
  try {
    const k1 = `${HEX}-1700000000000`, s = storeIn(dir, { [k1]: ENTRY() });
    write(s, k1, null);
    const sh = shelfOf({ store: s, userData: () => ud, log: () => {} });
    const good = 'https://s.eu.tankionline.com/0/16723/176/146/31240625407541/image.webp';
    assert.equal(sh.setPics([{ name: 'Sandbox', url: good }, { name: 'Sandbox', url: 'https://s.eu.tankionline.com/other.webp' }, { name: 'A', url: 'http://s.eu.tankionline.com/a.webp' },
      { name: 'B', url: 'https://evil.com/b.webp' }, { name: 'C', url: 'https://s.eu.tankionline.com.evil.com/c.webp' }, { name: 'D', url: 'https://s.eu.tankionline.com/d.js' }, { name: 'E' }, null, 5]), true);
    assert.equal(sh.setPics([{ name: 'Sandbox', url: good }]), false, 'nothing new');
    assert.equal((await sh.list())[0].pic, good);
    assert.equal(sh.picOk(good), true);
    for (const u of ['https://s.eu.tankionline.com/other.webp', 'https://evil.com/b.webp', 'https://s.eu.tankionline.com/static/js/main.01e07fd1.js']) assert.equal(sh.picOk(u), false, u);
    assert.ok(PIC.test(good));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ud, 'map-pics.json'), 'utf8')), { Sandbox: good });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(ud, { recursive: true, force: true }); }
});

test('replay player actions use the opening window, a plain name and current friend and clan IDs', async t => {
  const { preloadFns } = require('./preload-fns');
  const app = load('src/main.js', { expose: ['replayPlayers', 'replayPlayerRequests'] });
  const replay = load('src/replay-window.js', { expose: ['replayRoster'] });
  t.after(() => { app.cleanup(); replay.cleanup(); });
  const rows = replay.fns.replayRoster([
    { name: 'A', id: 'a', cid: '11', url: 'https://other.invalid/' },
    { name: 'B', id: 'b', cid: '12' }, { name: 'C', id: 'c', cid: '13' },
    { name: 'D', id: 'd' }, { name: 'X\nY' }, null,
  ]);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[0], { name: 'A', id: 'a', cid: '11' });
  class Long { constructor(lo, hi = 0) { this.lo = lo; this.hi = hi; } }
  const game = app.page(), other = app.page(), opened = [], profiles = [];
  const wc = game.sender;
  wc.mainFrame = game.senderFrame;
  other.sender.mainFrame = other.senderFrame;
  let screen = 'Lobby.Home', active = false;
  const store = {}, nav = {
    inBattle: () => active, me: () => ({ id: new Long(14), clan: 'ABC' }),
    friendIds: () => [new Long(10)], clans: () => [[10, 25], [11, 0], [13, 30], [14, 30]].map(pair => pair.map(n => new Long(n))),
    showClan(s, id) { assert.equal(s, store); opened.push(id.lo); screen = 'Lobby.Clans.Info'; },
  };
  const page = preloadFns(['histFriends', 'histClans', 'longHex', 'hexLong', 'replayPlayerAction'], {
    window: { __tkNav: nav, __tkProfile: (_s, name) => 'https://ratings.tankionline.com/en/user/' + name },
    lobbyStore: () => store, gameScreen: () => screen, ipcRenderer: { send: (...a) => profiles.push(a) },
    footRun: i => { opened.push('footer' + i); screen = 'Lobby.SelfClans.Info'; },
  });
  wc.send = async (ch, token, action, list) => {
    assert.equal(ch, 'tk:replay-players');
    const result = 'tk:replay-players-result';
    app.send(result, other, token, 'wrong window');
    app.send(result, { ...game, senderFrame: other.senderFrame }, token, 'wrong frame');
    app.send(result, game, token, structuredClone(await page.replayPlayerAction(action, list)));
  };
  const ask = (action, i) => app.fns.replayPlayers(wc, action, i == null ? rows : [rows[i]]);
  assert.deepEqual(await ask('marks'), [
    { friend: true, clan: true }, { friend: false, clan: false }, { friend: false, clan: true }, { friend: false, clan: true },
  ]);
  assert.equal(ask('copy', 0), true);
  assert.equal(app.fake.clipboard(), 'A');
  assert.equal(await ask('profile', 1), true);
  assert.deepEqual(profiles, [['tk:open-profile', 'https://ratings.tankionline.com/en/user/B']]);
  assert.equal(await ask('clan', 0), true);
  assert.equal(await ask('clan', 1), null);
  assert.equal(await ask('clan', 2), true);
  assert.equal(await ask('clan', 3), true);
  active = true; screen = 'Battle';
  assert.equal(await ask('clan', 0), 'battle');
  assert.deepEqual(opened, [25, 19, 'footer3'], 'live ID, recorded fallback, own clan');
  wc.send = () => {};
  const pending = ask('marks');
  app.flush();
  assert.equal(await pending, null);
  assert.equal(app.fns.replayPlayerRequests.size, 0);
});

test('replay window: the manager\'s page without a replay and the maps\' pictures; a picture is never the game\'s script or page', () => {
  const { fns, cleanup } = load('src/replay-window.js', { expose: ['allowed'] });
  const yes = () => true, ok = (u, pic = () => false) => fns.allowed('GET', u, pic);
  assert.equal(ok('https://replay.tankionline.com/replays'), 'shelf');
  assert.equal(ok('https://replay.tankionline.com/replays?x=1'), null);
  assert.equal(ok('https://replay.tankionline.com/replays/x'), null);
  assert.equal(ok('https://s.eu.tankionline.com/0/1/image.webp', yes), 'pic');
  assert.equal(ok('https://s.eu.tankionline.com/0/1/image.webp'), 'get', 'not one of the maps\': as before');
  assert.equal(ok('https://s.eu.tankionline.com/static/js/main.01e07fd1.js', yes), 'script');
  assert.equal(ok('https://tankionline.com/play/?server=1', yes), 'get');
  assert.equal(ok('https://tankionline.com/play/x.js', yes), 'get');
  assert.equal(fns.allowed('POST', 'https://s.eu.tankionline.com/0/1/image.webp', yes), null);
  cleanup();
});

test('main.js: the manager\'s messages: the main menu opens it, the lobby tells the maps\' pictures, the match history asks for the favourites; only from the game\'s page', async () => {
  const win = { open: async () => '', close() {}, is: (x) => !!x && x.id === 9, changed() { win.changes = (win.changes || 0) + 1; }, openShelf: (o) => { win.o = o; return ''; } };
  const s = load('src/main.js', { expose: ['replayShelfApi'], stubs: { './replay-window': win } });
  assert.equal(await s.invoke('tk:replay-shelf', s.page(9)), 'Not here');
  assert.equal(win.o, undefined);
  assert.equal(await s.invoke('tk:replay-shelf', s.page(1)), '');
  assert.equal(typeof win.o.shelf.watch, 'function');
  assert.equal(win.o.shelf.removeBookmark('../x', {}), false);
  assert.equal(win.o.shelf.watch('../x', { items: [] }), false);
  assert.ok(win.o && win.o.shelf && typeof win.o.shelf.list === 'function' && typeof win.o.shelf.file === 'function' && win.o.shelf.limit > 0, 'with the list');
  s.send('tk:replay-maps', s.page(9), [{ name: 'Sandbox', url: 'https://s.eu.tankionline.com/0/1/image.webp' }]);
  assert.equal(win.changes, undefined, 'not from the replay window');
  s.send('tk:replay-maps', s.page(1), [{ name: 'Sandbox', url: 'https://s.eu.tankionline.com/0/1/image.webp' }]);
  assert.equal(win.changes, 1);
  assert.deepEqual(await s.invoke('tk:replay-favs', s.page(1)), []);
  assert.deepEqual(await s.invoke('tk:replay-favs', s.page(9)), []);
  assert.equal(win.o.shelf.file('../x'), null);
  s.cleanup();
});

// The review of 2026-12-10 (notes/replay.md "Stage 6" REVIEW)
test('shelf: the folder can\'t be read (a chosen one on a drive that\'s gone): stars and notes stay; a file\'s words that are names of every object ("constructor") don\'t lose the list', async () => {
  const dir = tmp(), ud = tmp();
  try {
    let where = dir;
    const k1 = `${HEX}-1700000000000`, k2 = `${HEX2}-1700000000000`;
    const s = storeIn(dir, { [k1]: ENTRY(), [k2]: ENTRY({ map: 'constructor', mode: 'toString', start: 1e300 }) }, { dir: () => where });
    write(s, k1, null); write(s, k2, null);
    const sh = shelfOf({ store: s, userData: () => ud, log: () => {} });
    assert.equal(sh.star(k1, true), true);
    assert.equal(sh.note(k1, 'my best one'), true);
    where = path.join(dir, 'drive-gone');
    sh.tidy(); // (main.js: after every Keep, after a delete in the match history)
    assert.deepEqual(await sh.list(), [], 'nothing to show now');
    where = dir;
    assert.equal(sh.isFav(k1), true, 'before: every star and note was gone');
    assert.equal(JSON.parse(fs.readFileSync(path.join(ud, 'replay-favs.json'), 'utf8'))[k1].note, 'my best one');
    // (before: pic and mode were functions, and a list with a function in it can't be sent to the window: no card at all)
    const l = await sh.list(), odd = l.find((c) => c.id === k2);
    assert.doesNotThrow(() => structuredClone(l));
    assert.deepEqual([odd.map, odd.mode, odd.pic, odd.fav], ['constructor', 'toString', '', false]);
    assert.ok(Number.isFinite(new Date(odd.start).getTime()), 'a start no clock can show: the file\'s own time');
    assert.equal(sh.isFav('constructor'), false);
    assert.equal(sh.setPics([{ name: 'constructor', url: 'https://s.eu.tankionline.com/0/1/image.webp' }]), true, 'a map may be called that');
    assert.equal((await sh.list()).find((c) => c.id === k2).pic, 'https://s.eu.tankionline.com/0/1/image.webp');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(ud, { recursive: true, force: true }); }
});

test('replay window: closed while the next replay is being opened from the manager: no new window for it; open still: it plays in the same one', async () => {
  const wins = [], handlers = {};
  class Win {
    constructor(options) { this.options = options; this.on_ = {}; this.dead = false; this.webContents = { ipc: { on() {}, handle(key, fn) { handlers[key] = fn; } }, setWindowOpenHandler() {}, on() {}, send() {}, setAudioMuted() {}, loadURL: async () => {}, insertCSS: async () => {} }; wins.push(this); }
    once(n, f) { this.on(n, f); }
    isVisible() { return !!this.shown; }
    show() { this.shown = true; }
    isFocused() { return !!this.focused; }
    isMinimized() { return !!this.minimized; }
    restore() { this.minimized = false; }
    focus() { this.focused = true; }
    on(n, f) { this.on_[n] = f; } setTitle() {} isDestroyed() { return this.dead; }
    close() { this.on_.close?.(); this.dead = true; if (this.on_.closed) this.on_.closed(); }
  }
  const ses = { protocol: { handle() {} }, webRequest: { onBeforeRequest() {} }, setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, on() {}, clearStorageData: async () => {}, fetch: async () => ({ ok: false, status: 500, text: async () => '', headers: { get: () => null } }) };
  let release;
  const { exports: W, cleanup } = load('src/replay-window.js', { electron: { BrowserWindow: Win, session: { fromPartition: () => ses } },
    stubs: { './replay-load': { loadReplay: async (bytes, ready) => {
      ready('main.01e07fd1.js');
      if (bytes[0]) await new Promise(resolve => { release = resolve; });
      return { meta: { script: 'main.01e07fd1.js', key: `${HEX}-1700000000000` }, tape: { rail: { says: '' }, end: 1000, from: 0, ms: [], camMs: [] }, people: 0 };
    } } } });
  let returns = 0;
  const from = { isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, focus: () => returns++,
    getBounds: () => ({ x: 0, y: 0, width: 1920, height: 1080 }) };
  const o = { from, log: () => {}, script: async () => 'code', game: {}, client: null, shelf: { picOk: () => false } };
  const browsing = [], cards = [{ script: 'main.00000000.js', why: 'Damaged' }, { script: 'main.aaaaaaaa.js' }, { script: 'main.bbbbbbbb.js' }];
  assert.equal(W.openShelf({ ...o, warm: name => browsing.push(name), shelf: { ...o.shelf, list: async () => cards } }), '');
  assert.deepEqual((await handlers['tk:rp-list']()).cards, cards);
  await handlers['tk:rp-list']();
  assert.deepEqual(browsing, ['main.aaaaaaaa.js'], 'prepares only the newest playable card once while browsing');
  const warmed = [];
  const pending = W.open({ ...o, bytes: Buffer.from([1]), warm: name => warmed.push(name), script: () => assert.fail('superseded') });
  assert.deepEqual(warmed, ['main.01e07fd1.js'], 'prepares the requested build while the tape is still being made');
  assert.equal(wins.length, 1);
  const { options } = wins[0];
  assert.equal(options.show, false);
  assert.equal(options.webPreferences.partition, 'persist:tkreplay');
  assert.deepEqual([options.x, options.y, options.width, options.height], [144, 81, 1632, 918]);
  assert.ok(!wins[0].isVisible());
  wins[0].on_['ready-to-show']();
  assert.ok(wins[0].isVisible() && W.is(wins[0]) && W.is(wins[0].webContents));
  wins[0].minimized = true;
  assert.equal(await W.open({ ...o, bytes: Buffer.alloc(1), id: `${HEX}-1700000000000`, check: async () => '' }), '');
  release();
  assert.equal(await pending, '', 'the older request cannot replace the newer replay');
  assert.equal(wins.length, 1, 'the next replay in the same window');
  assert.ok(wins[0].isMinimized() && !wins[0].focused, 'autoplay never steals focus');
  assert.equal(await W.open({ ...o, bytes: Buffer.alloc(1), id: `${HEX}-1700000000000` }), '');
  assert.ok(!wins[0].isMinimized() && wins[0].focused, 'Match History brings the existing replay window forward');
  // (he closes it while the game's server is asked about the script: up to 8 s)
  assert.equal(await W.open({ ...o, bytes: Buffer.alloc(1), id: `${HEX}-1700000000000`, check: async () => { wins[0].close(); return ''; } }), '');
  assert.equal(wins.length, 1, 'before: a second window opened by itself');
  assert.equal(returns, 1, 'closing the active player returns focus to the game');
  // (from the match history, no window: one is made)
  assert.equal(await W.open({ ...o, bytes: Buffer.alloc(1), id: `${HEX}-1700000000000` }), '');
  assert.equal(wins.length, 2);
  const closing = W.open({ ...o, bytes: Buffer.from([1]) });
  W.close();
  release();
  assert.equal(await closing, '');
  assert.equal(wins.length, 2, 'a late decode never reopens a closed player');
  wins[1].on_['ready-to-show']();
  assert.ok(wins[1].dead && !wins[1].isVisible(), 'late ready event cannot reopen a closed replay');
  assert.equal(returns, 1, 'closing a background player never steals focus');
  cleanup();
});

// ---- the panel (replay-page.js) in a small DOM ----

const PAGE = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'replay-page.js'), 'utf8');
const SRC = PAGE.slice(PAGE.indexOf('function shelfMake(o)'));
const card = (id, o = {}) => ({ id, battle: id, bid: id.split('-')[0], size: 1e6, at: 1, origin: 'own', start: 1.7e12, len: 60000, map: 'Sandbox', mode: 'CTF', dm: false, type: 'Railgun Master', people: 4,
  teams: { A: 7, B: 2 }, result: 'win', place: 0, of: 0, team: 'TEAM_A', mine: { score: 1, kills: 2, deaths: 3 }, players: [], script: 'main.01e07fd1.js', cut: false, fav: false, note: '', pic: '', why: '', round: 0, ...o });
const IDS = ['a', 'b', 'c', 'd', 'e'].map((x, i) => `${HEX.slice(0, 15)}${x}-170000000000${i}`);
/** The panel with these cards; id = the replay playing (none: the window without one). -> { s (the panel), P: what it asked / said, fire, document, window } */
async function panel({ cards = IDS.map((id) => card(id)), id = IDS[1], T = {}, alone = false, answer = {}, gone = false } = {}) {
  const D = dom(), P = { asked: [], said: [], timers: [], now: 0 };
  const invoke = async (ch, ...a) => {
    P.asked.push([ch, ...a]);
    if (ch in answer) return answer[ch](...a);
    if (ch === 'tk:rp-list') return { cards: JSON.parse(JSON.stringify(cards)), limit: 300e6, gone };
    return ch === 'tk:rp-open' ? '' : true;
  };
  const say = (w, t) => P.said.push([w, t]);
  const run = new Function('document', 'window', 'performance', 'MutationObserver', 'setTimeout', `${SRC}\nreturn { shelfMake, shelfAlone };`)(D.document, D.window, { now: () => P.now }, class { observe() {} disconnect() {} }, (f, ms) => P.timers.push([P.now + ms, f]));
  let s;
  if (alone) { run.shelfAlone(T, say, { invoke, on() {} }); s = D.window.__tkReplay.shelf(); }
  else s = run.shelfMake({ id, T, say, invoke, speed: () => 1.5, still: () => false, changed: () => {}, later: (f, ms) => P.timers.push([P.now + ms, f]), now: () => P.now, wall: () => 1.7e12 });
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  const q = (sel) => s.root.querySelector(sel);
  const click = async (sel) => { const e = q(sel); assert.ok(e, `there: ${sel}`); const way = e.path(); s.click(way, { preventDefault() {} }); for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
  const later = (ms) => { P.now += ms; const due = P.timers.filter((t) => t[0] <= P.now); P.timers = P.timers.filter((t) => t[0] > P.now); for (const t of due) t[1](); };
  return { s, P, q, click, later, ...D };
}

test('battle bookmarks follow Manual Keep and automatic saves into the library and stay deleted after restart', async t => {
  const dir = tmp(), ud = tmp();
  t.after(() => { for (const folder of [dir, ud]) fs.rmSync(folder, { recursive: true, force: true }); });
  const [id, other] = IDS;
  const store = storeIn(dir, { [id]: ENTRY(), [other]: ENTRY() }, {
    asks: wc => wc === 7, decide: (_, wc) => wc === 7 ? 'ask' : 'keep',
  });
  const open = () => shelfOf({ store, userData: () => ud, log() {} });
  let number = 39;
  for (const [wc, key] of [[7, id], [8, other]]) {
    store.data(wc, { key, first: true, at: 1000, from: 1500, end: 31000, bytes: new Uint8Array(100) }, { script: 'main.01e07fd1.js' });
    for (const ms of [12500, 20200]) store.bookmark(wc, key, ms, () => ++number);
    store.finish(wc);
  }
  assert.deepEqual((await open().list()).map(c => c.id), [other]);
  assert.equal(store.keep(id, 'keep', 0, 7), 'kept');
  const shelf = open(), cards = await shelf.list();
  const first = { at: 12500, end: 0, note: 'Bookmark 40', relative: true };
  const second = { at: 20200, end: 0, note: 'Bookmark 41', relative: true };
  assert.deepEqual(cards.find(c => c.id === id).bookmarks, { from: 0, items: [first, second] });
  assert.deepEqual(open().watch(id).items, [first, second]);
  assert.equal(shelf.watch(other).items[0].note, 'Bookmark 42');
  const ui = await panel({ cards, alone: true });
  const tab = [...ui.s.root.querySelectorAll('.pages button')].find(x => x.textContent === 'Bookmarks');
  ui.s.click(tab.path(), {});
  const row = [...ui.s.root.querySelectorAll('.moment')].find(b => b.textContent.includes('Bookmark 40'));
  assert.match(row.textContent, /Bookmark 40.*0:12/);
  assert.doesNotMatch(row.textContent, /Bookmark.*Bookmark/);
  ui.s.click(row.path(), {});
  assert.deepEqual(ui.P.asked.find(x => x[0] === 'tk:rp-open'), ['tk:rp-open', id, first]);
  assert.ok(shelf.removeBookmark(id, first));
  assert.deepEqual(open().watch(id).items, [second]);
  assert.ok(open().removeBookmark(id, second));
  assert.equal((await open().list()).find(c => c.id === id).bookmarks, undefined);
  assert.equal(open().watch(id).items.length, 0);
});

test('shelf: old progress is ignored while bookmarks and clips survive without changing the recording or star', async () => {
  const dir = tmp(), ud = tmp(), id = IDS[0];
  try {
    const store = storeIn(dir, { [id]: ENTRY() });
    write(store, id, null);
    const open = () => shelfOf({ store, userData: () => ud, log() {} });
    const journal = path.join(ud, 'replay-moments.json'), before = fs.readFileSync(store.byName(id));
    const legacy = JSON.stringify({
      [id]: { from: 100, resume: 5555, items: [{ at: 400, note: ' Note ' }, { at: 800, end: 1000, note: 'x'.repeat(140) }] },
      [IDS[1]]: { from: 100, resume: 9000, items: [] },
    });
    fs.writeFileSync(journal, legacy);
    const next = open();
    assert.equal(next.isFav(id), false);
    const w = next.watch(id);
    assert.deepEqual((await next.list())[0].bookmarks, w);
    assert.equal(w.from, 100);
    assert.equal(w.resume, undefined);
    assert.deepEqual(next.watch(IDS[1]), { items: [] });
    assert.equal(fs.readFileSync(journal, 'utf8'), legacy);
    assert.deepEqual(w.items[0], { at: 400, end: 0, note: 'Note' });
    assert.equal(w.items[1].end, 1000);
    assert.equal(w.items[1].note.length, 100);
    assert.ok(next.watch(id, w));
    assert.deepEqual(JSON.parse(fs.readFileSync(journal, 'utf8')), { [id]: { from: 100, items: w.items } });
    assert.deepEqual(open().watch(id), w);
    assert.equal(next.removeBookmark(id, { ...w.items[0], note: 'Wrong' }), false);
    assert.ok(next.removeBookmark(id, w.items[1]));
    assert.equal(next.removeBookmark(id, w.items[1]), false);
    assert.deepEqual(open().watch(id), { from: 100, items: [w.items[0]] });
    assert.deepEqual(fs.readFileSync(store.byName(id)), before);
    assert.ok(next.remove(id));
    assert.equal(open().watch(id).items.length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(ud, { recursive: true, force: true }); }
});

const exportVideo = require('../../src/replay-video');
const exportData = { exportProfiles: exportVideo.profiles, exportOptions: exportVideo.settings() };
test('equal clip bounds can retain different cameras after a restart and independent deletion', async () => {
  const dir = tmp(), ud = tmp(), id = IDS[0];
  try {
    const store = storeIn(dir, { [id]: ENTRY() });
    write(store, id, null);
    const open = () => shelfOf({ store, userData: () => ud, log() {} });
    const base = { at: 2000, end: 8000, note: 'Same' };
    const a = { ...base, clipId: crypto.randomUUID(), camera: [{ at: 2000, id: '-1,2', high: .3 }] };
    const b = { ...base, clipId: crypto.randomUUID(), camera: [{ at: 2000, eye: [3, 5, 6, .2, -.4] }, { at: 3000, id: '' }] };
    const invalid = [{ at: 2500, id: '' }, { at: 3100, eye: [NaN, 1, 2, 3, 4] }, { at: 3400, id: 'x' }, { at: 9000, id: '' }];
    assert.ok(open().watch(id, { items: [a, { ...b, camera: [...b.camera, ...invalid] }] }));
    const saved = open();
    assert.deepEqual(saved.watch(id).items, [a, b]);
    const rows = (await saved.list())[0].bookmarks.items;
    assert.equal(rows[1].camera, undefined);
    assert.equal(rows[1].clipId, b.clipId);
    assert.ok(saved.removeBookmark(id, rows[1]));
    assert.deepEqual(open().watch(id).items, [a]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(ud, { recursive: true, force: true }); }
});

test('full replay picker uses tank IDs, starts on the recorder and never overrides a saved clip', async () => {
  const id = IDS[0], clip = { at: 5, end: 6000, clipId: crypto.randomUUID() };
  const players = cardOf({ name: id, key: id }, { entry: ENTRY({ players: [
    { name: 'Me', id: '10', me: true }, { name: 'Other', id: '2ffffffff' }, { name: 'Bad', id: 'not-an-id' },
  ] }) }, 2).players;
  const cards = [card(id, { players, bookmarks: { items: [clip] } })];
  const { s, q, click, P, window, fire } = await panel({ alone: true, cards, T: exportData, answer: { 'tk:rp-export': () => '' } });
  window.VideoEncoder = window.AudioEncoder = { isConfigSupported: async () => ({ supported: true }) };
  await click('.card .mp4');
  const select = q('.exportView select');
  assert.deepEqual([...select.querySelectorAll('option')].map(x => x.value), ['', '-1,2']);
  select.value = '-1,2';
  fire(select, 'change');
  await click('.exportStart');
  assert.deepEqual(P.asked.at(-1), ['tk:rp-export', id, null, { ...exportData.exportOptions, player: '-1,2' }]);
  s.click([...s.root.querySelectorAll('.pages button')].find(x => x.textContent === 'Bookmarks').path(), {});
  await click('.tools .mp4');
  assert.ok(!q('.exportView'));
  await click('.exportStart');
  assert.deepEqual(P.asked.at(-1), ['tk:rp-export', id, clip, exportData.exportOptions]);
});

test('MP4 settings apply to both the replay and saved clips, without starting playback, with a cancellable progress row', async () => {
  const id = IDS[0], clip = { at: 13000, end: 17700, note: 'Test' };
  const cards = [card(id, { bookmarks: { from: 10000, items: [{ at: 10100, end: 0 }, clip] } })];
  const { s, q, click, P, window } = await panel({ alone: true, cards, T: exportData, answer: { 'tk:rp-export': () => '' } });
  window.VideoEncoder = window.AudioEncoder = { isConfigSupported: async () => ({ supported: true }) };
  await click('.card .mp4');
  assert.ok(s.small() && s.wantsEsc());
  assert.ok(!P.asked.some(([ch]) => ch === 'tk:rp-export'));
  const option = label => [...s.root.querySelectorAll('.exportChoices button')].find(x => x.textContent === label);
  const chosen = label => option(label).getAttribute('aria-pressed') === 'true';
  assert.ok(['1080p', '60 fps', 'H.264', 'Ultra'].every(chosen));
  assert.match(q('.exportEstimate b').textContent, /361 MB/);
  const changes = ['720p', '30 fps', 'H.265 / HEVC', 'High'];
  for (const label of changes) s.click(option(label).path(), {});
  assert.ok(changes.every(chosen));
  assert.match(q('.exportLabel small').textContent, /9 Mbps/);
  await click('.exportStart');
  const options = { encoder: 'HEVC', height: 720, fps: 30, quality: 1 };
  assert.deepEqual(P.asked.at(-1), ['tk:rp-export', id, null, options]);
  assert.ok(!s.small());
  s.videoState({ text: 'Exporting replay', percent: 35 });
  assert.equal(q('.videoState progress').value, 35);
  await click('.videoState .cancel');
  assert.deepEqual(P.asked.at(-1), ['tk:rp-export-cancel']);
  s.videoState({ text: 'Export cancelled', done: true });
  s.click([...s.root.querySelectorAll('.pages button')].find(x => x.textContent === 'Bookmarks').path(), {});
  assert.equal(s.root.querySelectorAll('.mp4').length, 1);
  await click('.tools .mp4');
  assert.ok(changes.every(chosen));
  assert.match(q('.exportEstimate b').textContent, /5 MB/);
  await click('.exportStart');
  assert.deepEqual(P.asked.at(-1), ['tk:rp-export', id, { at: 13000, end: 17700 }, options]);
  assert.ok(!P.asked.some(([ch]) => ch === 'tk:rp-open' || ch === 'tk:rp-del'));
});

test('MP4 completion offers Open file only on success and a late response leaves the next export alone', async () => {
  let complete;
  const { s, q, click, P, later } = await panel({ answer: {
    'tk:rp-export-open': () => new Promise(resolve => { complete = resolve; }),
  } });
  const open = q('.videoState .openFile');
  for (const state of [{ text: 'Preparing MP4…' }, { text: 'Export cancelled', done: true }, { text: 'Could not save MP4', done: true }]) {
    s.videoState(state);
    assert.ok(open.hidden);
  }
  s.videoState({ text: 'MP4 saved', done: true, openId: 'first' });
  assert.ok(!open.hidden && q('.videoState .cancel').hidden && q('.videoState progress').hidden);
  await click('.openFile');
  assert.ok(open.disabled);
  assert.deepEqual(P.asked.at(-1), ['tk:rp-export-open', 'first']);
  s.videoState({ text: 'Exporting clip', percent: 42 });
  complete(false);
  await new Promise(resolve => setImmediate(resolve));
  later(12000);
  assert.equal(q('.videoState b').textContent, 'Exporting clip · 42%');
  assert.ok(!q('.videoState').hidden && !q('.videoState .cancel').hidden && open.hidden);
  s.videoState({ text: 'MP4 saved', done: true, openId: 'second' });
  assert.ok(!open.disabled);
  later(11000);
  assert.ok(q('.videoState').hidden);
});

test('export sheet handles unavailable encoders, Escape and dismissal without starting an export', async () => {
  const { s, q, click, P, window } = await panel({ T: { ...exportData, exportOptions: { ...exportData.exportOptions, encoder: 'HEVC' } } });
  window.AudioEncoder = { isConfigSupported: async ({ codec }) => ({ supported: codec === 'mp4a.40.2' }) };
  window.VideoEncoder = { isConfigSupported: async ({ codec }) => ({ supported: codec.startsWith('avc1') }) };
  await click('.card .mp4');
  const encoders = [...s.root.querySelectorAll('.exportChoices button')].filter(x => x.textContent.startsWith('H.'));
  assert.ok(encoders[1].disabled);
  assert.equal(encoders[0].getAttribute('aria-pressed'), 'true');
  assert.ok(s.esc(false));
  assert.ok(!q('.exportForm'));
  await click('.card .mp4');
  await click('.exportClose');
  assert.ok(!q('.exportForm'));
  await click('.card .mp4');
  s.outside();
  assert.ok(!s.small());
  let resolve;
  window.AudioEncoder = { isConfigSupported: () => new Promise(done => { resolve = done; }) };
  await click('.card .mp4');
  s.outside();
  resolve({ supported: true });
  await new Promise(done => setImmediate(done));
  assert.ok(!s.small(), 'a late codec check cannot reopen a dismissed sheet');
  window.AudioEncoder = undefined;
  await click('.card .mp4');
  assert.ok(!q('.exportForm'));
  assert.match(s.state().flash, /unavailable/);
  assert.ok(!P.asked.some(([ch]) => ch === 'tk:rp-export'));
});

test('a late Library refresh cannot restore a previous account or change its autoplay queue', async () => {
  const pending = [];
  const answer = { 'tk:rp-list': () => new Promise(resolve => pending.push(resolve)) };
  const { s, q } = await panel({ answer, id: IDS[0], T: { shelf: { open: true, showOther: false, auto: true } } });
  const refresh = s.load();
  assert.equal(pending.length, 2);
  pending[1]({ cards: [card(IDS[0]), card(IDS[1], { otherAccount: true }), card(IDS[2])] });
  await refresh;
  pending[0]({ cards: [card(IDS[0]), card(IDS[1]), card(IDS[2], { otherAccount: true })] });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(s.state().shown, [IDS[0], IDS[2]]);
  assert.equal(s.state().next, IDS[2]);
  assert.equal(q('[data-id="' + IDS[1] + '"]'), null);
});

test('a bookmark write failure preserves the row and allows retry without deleting its replay', async () => {
  const item = { at: 4000, end: 0, note: 'Try again' };
  let attempts = 0;
  const answer = { 'tk:rp-remove-bookmark': () => ++attempts > 1 };
  const cards = [card(IDS[0], { bookmarks: { from: 0, items: [item] } })];
  const { s, P, click, q } = await panel({ alone: true, cards, answer });
  s.click([...s.root.querySelectorAll('.pages button')].find(x => x.textContent === 'Bookmarks').path(), {});
  await click('.forget');
  assert.match(q('.flash').textContent, /Could not remove/);
  assert.match(q('.moment').textContent, /Try again/);
  assert.ok(!q('.forget').disabled);
  await click('.forget');
  assert.equal(attempts, 2);
  assert.equal(q('.moment'), null);
  assert.deepEqual(s.state().shown, [IDS[0]]);
  assert.ok(!P.asked.some(([ch]) => ch === 'tk:rp-del'));
});

test('Bookmarks opens clips in other replays and removes only the chosen save without scanning events', async () => {
  const point = { at: 15100, end: 0, note: 'Defence' }, clip = { at: 24100, end: 29100, note: 'Handoff' };
  const cards = [card(IDS[0], { bookmarks: { from: 100, items: [point, clip] } }),
    card(IDS[2], { otherAccount: true, bookmarks: { from: 0, items: [point] } })];
  const { s, q, P, click } = await panel({ cards, alone: true, T: { shelf: { showOther: false } } });
  const tab = [...s.root.querySelectorAll('.pages button')].find(x => x.textContent === 'Bookmarks');
  s.click(tab.path(), {});
  assert.equal(s.root.querySelectorAll('.moment').length, 2);
  assert.match(q('.moment').textContent, /Bookmark.*Defence.*0:15.*Sandbox/);
  await click('.forget');
  assert.deepEqual(P.asked.find(x => x[0] === 'tk:rp-remove-bookmark'), ['tk:rp-remove-bookmark', IDS[0], point]);
  assert.equal(s.root.querySelectorAll('.moment').length, 1);
  assert.match(q('.moment').textContent, /Clip.*Handoff.*0:24 – 0:29/);
  await click('.moment');
  assert.deepEqual(P.asked.find(x => x[0] === 'tk:rp-open'), ['tk:rp-open', IDS[0], clip]);
  assert.equal(P.asked.some(x => ['tk:rp-del', 'tk:rp-events'].includes(x[0])), false);
});

test('the replay manager combines Only mine with event type and counts', async () => {
  const answer = { 'tk:rp-events': () => ({ from: 0, events: [
    { kind: 'multi', n: 3, at: 10000, id: '1,4', name: 'Ace' },
    { kind: 'hit', n: 2, at: 14000, id: '2,5', name: 'Player', mine: true },
    { kind: 'hit', n: 4, at: 18000, id: '2,5', name: 'Player', mine: true },
    { kind: 'multi', n: 6, at: 21000, id: '1,4', name: 'Ace' },
  ] }) };
  const { s, q } = await panel({ cards: [card(IDS[0])], alone: true, answer });
  assert.deepEqual([...s.root.querySelectorAll('.pages button')].map(b => b.textContent), ['Library', 'Events', 'Bookmarks']);
  assert.ok(!q('.currentMoments'));
  const press = name => s.click([...s.root.querySelectorAll('button')].find(x => x.textContent === name).path(), {});
  press('Events');
  await new Promise(resolve => setImmediate(resolve));
  press('Only mine');
  assert.match(q('.moment').textContent, /Multi-hit.*Player/);
  press('Multi-hit');
  assert.ok(!q('.amounts.open'));
  const arrow = i => s.click(s.root.querySelectorAll('.scope .arrow')[i].path(), {});
  const choices = () => [...s.root.querySelectorAll('.amounts button')].map(b => [b.textContent, b.getAttribute('aria-checked')]);
  arrow(0);
  assert.deepEqual(choices(), [['All counts', 'true'], ['2 tanks', 'true'], ['4 tanks', 'true']]);
  press('2 tanks');
  assert.ok(q('.amounts.open'));
  assert.equal(choices()[0][1], 'mixed');
  assert.match(q('.moment').textContent, /4 tanks/);
  assert.equal(s.root.querySelectorAll('.moment').length, 1);
  press('4 tanks');
  assert.ok(!q('.moment'));
  assert.equal(choices()[0][1], 'false');
  press('All counts');
  assert.equal(s.root.querySelectorAll('.moment').length, 2);
  press('2 tanks');
  press('Kill streak');
  assert.ok(!q('.moment'));
  press('Only mine');
  assert.match(q('.moment').textContent, /3-kill streak.*Ace/);
  arrow(1);
  assert.deepEqual(choices(), [['All counts', 'true'], ['3 kills', 'true'], ['6 kills', 'true']]);
  press('3 kills');
  assert.match(q('.moment').textContent, /6-kill streak/);
  press('All');
  assert.equal(s.root.querySelectorAll('.moment').length, 2);
  arrow(0);
  assert.deepEqual(choices(), [['All counts', 'mixed'], ['2 tanks', 'false'], ['4 tanks', 'true']]);
  assert.equal(s.root.querySelectorAll('.moment').length, 2);
  arrow(0);
  assert.ok(!q('.amounts.open'));
});

test('shelf event search is lazy and opens a three-kill streak at its lead-in with the right player', async () => {
  const answer = { 'tk:rp-events': () => ({ from: 0, events: [{ kind: 'multi', n: 3, at: 10000, id: '1,4', name: 'Ace' }] }) };
  const { s, q, P, click } = await panel({ cards: [card(IDS[0])], alone: true, answer });
  assert.equal(P.asked.some(x => x[0] === 'tk:rp-events'), false);
  const tab = [...s.root.querySelectorAll('button')].find(x => x.textContent === 'Events');
  s.click(tab.path(), {});
  await new Promise(resolve => setImmediate(resolve));
  assert.match(q('.moment').textContent, /Ace/);
  await click('.moment');
  assert.deepEqual(P.asked.find(x => x[0] === 'tk:rp-open'), ['tk:rp-open', IDS[0], { at: 6000, id: '1,4' }]);
});
test('panel: kept open or closed, groups and search; the playing card pale with its sign, a click on it does nothing; another card: that replay, what goes on with it carried over', async () => {
  const cards = IDS.map((id, i) => card(id, { fav: i === 3, note: i === 3 ? 'the comeback' : '', players: i === 4 ? [{ name: 'Sniper', clan: 'XY', rank: 20, team: 'TEAM_B', score: 5, kills: 1, deaths: 1 }] : [] }));
  const { s, P, q, click } = await panel({ cards, T: { shelf: { open: true, group: 'all' }, carry: { search: '', played: [IDS[0]] } } });
  assert.equal(s.isOpen(), true);
  assert.equal(s.root.querySelectorAll('.card').length, 5);
  assert.equal(q('.card.playing').dataset.id, IDS[1]);
  assert.ok(!q(`.card[data-id="${IDS[1]}"] [data-act=bin]`), 'no bin on the playing one');
  await click(`.card[data-id="${IDS[1]}"] .txt`);
  assert.equal(P.asked.filter((a) => a[0] === 'tk:rp-open').length, 0);
  // groups
  s.sw.group = 'fav'; s.render();
  assert.deepEqual(s.view().map((c) => c.id), [IDS[3]]);
  s.sw.group = 'friends'; s.render();
  assert.deepEqual(s.view(), []);
  assert.match(q('.list').textContent, /Replays from friends will be here/);
  await click('[data-act=group]'); await click('[data-act=g][data-g="all"]');
  assert.equal(s.sw.group, 'all');
  assert.ok(P.said.some(([w, t]) => w === 'shelf' && JSON.parse(t).group === 'all'), 'kept');
  // search: map, a player's name or clan, a note
  const find = q('input');
  for (const [x, n] of [['sniper', 1], ['xy', 1], ['comeback', 1], ['sandbox', 5], ['nothing', 0]]) { find.value = x; s.render(); assert.equal(s.view().length, n, x); }
  assert.match(q('.list').textContent, /Nothing found/);
  find.value = 'snip'; s.render();
  // another card: carried over (speed, search, what was played), then the window opens it
  await click(`.card[data-id="${IDS[4]}"] .txt`);
  const carry = P.said.find(([w]) => w === 'carry');
  assert.deepEqual(JSON.parse(carry[1]), { speed: 1.5, search: 'snip', category: '', played: [IDS[0], IDS[1]] });
  assert.deepEqual(P.asked.find((a) => a[0] === 'tk:rp-open'), ['tk:rp-open', IDS[4]]);
  assert.equal(s.isOpen(), false, 'selecting another recording closes the R panel');
  s.toggle();
  // Esc closes it, kept closed; R / the button: toggle()
  assert.equal(s.esc(), true);
  assert.equal(s.isOpen(), false);
  assert.ok(P.said.some(([w, t]) => w === 'shelf' && JSON.parse(t).open === false));
  s.toggle();
  assert.equal(s.isOpen(), true);
});

test('panel: a card that can\'t be played: pale with its reason, no click; one that fails when opened gets its reason', async () => {
  const cards = IDS.map((id, i) => card(id, { why: i === 2 ? 'From an older version of the game' : '' }));
  const { s, P, q, click } = await panel({ cards, answer: { 'tk:rp-open': () => 'This replay is from an older version of the game' } });
  s.setOpen(true);
  assert.ok(q(`.card[data-id="${IDS[2]}"]`).classList.contains('bad'));
  assert.match(q(`.card[data-id="${IDS[2]}"] .why`).textContent, /older version/);
  await click(`.card[data-id="${IDS[2]}"] .txt`);
  assert.equal(P.asked.filter((a) => a[0] === 'tk:rp-open').length, 0);
  await click(`.card[data-id="${IDS[3]}"] .txt`);
  assert.equal(s.failed(IDS[3]), true);
  assert.equal(s.isOpen(), true, 'failed selection leaves the list available');
  assert.ok(q(`.card[data-id="${IDS[3]}"]`).classList.contains('bad'));
  assert.match(q(`.card[data-id="${IDS[3]}"] .why`).textContent, /^It's from an older version/);
});

test('panel: star, note, bin ("Sure?" for 3 s, only the replay); the players popup with its "who left" toggle, Esc closes it first', async () => {
  const players = [{ name: 'Me', team: 'TEAM_A', score: 10, kills: 1, deaths: 0, me: true }, { name: 'Them', team: 'TEAM_B', score: 5, kills: 0, deaths: 1 },
    { name: 'Left', team: 'TEAM_B', score: 3, kills: 1, deaths: 0, gone: true }, { name: 'Never', team: 'TEAM_B', score: 0, kills: 0, deaths: 0, gone: true }];
  const cards = IDS.map((id) => card(id, { players }));
  const { s, P, q, click, later } = await panel({ cards, T: { shelf: { open: true } } });
  // (the mouse is on the star it clicks: the list is made anew, and the new card and star are told at once that they are under the mouse; before, the buttons began unseen and faded in again)
  const over = (t) => { for (const f of q('.list').heard.mouseover) f({ target: t }); };
  over(q(`.card[data-id="${IDS[0]}"] [data-act=star] svg`) || q(`.card[data-id="${IDS[0]}"] [data-act=star]`));
  const before = q(`.card[data-id="${IDS[0]}"]`);
  await click(`.card[data-id="${IDS[0]}"] [data-act=star]`);
  assert.ok(q(`.card[data-id="${IDS[0]}"]`) !== before, 'made anew');
  assert.deepEqual(s.root.querySelectorAll('.hot').map((x) => x.dataset.act || x.dataset.id), [IDS[0], 'star'], 'the card and its star, nothing else');
  over(q(`.card[data-id="${IDS[0]}"] .txt`));
  assert.deepEqual(s.root.querySelectorAll('.hot').map((x) => x.dataset.act || x.dataset.id), [], 'the mouse moved on: the browser\'s own hover again');
  over(q(`.card[data-id="${IDS[0]}"] [data-act=star]`));
  for (const f of q('.list').heard.mouseleave) f({});
  await click(`.card[data-id="${IDS[0]}"] [data-act=star]`);
  assert.equal(s.root.querySelectorAll('.hot').length, 0, 'the mouse is gone: nobody is told');
  await click(`.card[data-id="${IDS[0]}"] [data-act=star]`); // (starred again, for what follows)
  assert.deepEqual(P.asked.find((a) => a[0] === 'tk:rp-star'), ['tk:rp-star', IDS[0], true]);
  assert.ok(q(`.card[data-id="${IDS[0]}"] [data-act=star]`).classList.contains('on'));
  await click(`.card[data-id="${IDS[0]}"] [data-act=pen]`);
  const ed = q('.ed');
  assert.ok(ed && s.typing(), 'the note field, typed in');
  ed.value = 'Nice\u0001 one';
  s.typedKey({ type: 'keydown', code: 'Enter' });
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(P.asked.find((a) => a[0] === 'tk:rp-note'), ['tk:rp-note', IDS[0], 'Nice one']);
  assert.equal(q(`.card[data-id="${IDS[0]}"] .note`).textContent, 'Nice one');
  // bin: armed first, gone after 3 s; the second click deletes
  await click(`.card[data-id="${IDS[2]}"] [data-act=bin]`);
  assert.match(q(`.card[data-id="${IDS[2]}"] [data-act=bin]`).textContent, /Sure\?/);
  later(3100);
  assert.ok(!/Sure/.test(q(`.card[data-id="${IDS[2]}"] [data-act=bin]`).textContent));
  await click(`.card[data-id="${IDS[2]}"] [data-act=bin]`); await click(`.card[data-id="${IDS[2]}"] [data-act=bin]`);
  assert.deepEqual(P.asked.find((a) => a[0] === 'tk:rp-del'), ['tk:rp-del', IDS[2]]);
  assert.ok(!q(`.card[data-id="${IDS[2]}"]`));
  // the players popup: who played, by team; who left only with its toggle; who never played: never
  await click(`.card[data-id="${IDS[0]}"] [data-act=players]`);
  const names = () => s.root.querySelectorAll('.pop .tr:not(.h) .nm').map((x) => x.textContent);
  assert.deepEqual(names(), ['Me', 'Them']);
  assert.match(q('[data-act=left]').textContent, /Show players who left \(1\)/);
  assert.ok(q('.pop .tr.me'));
  await click('[data-act=left]');
  assert.deepEqual(names(), ['Me', 'Them', 'Left']);
  assert.ok(s.small() && s.wantsEsc());
  assert.equal(s.esc(), true);
  assert.equal(s.state().pop, null);
  assert.equal(s.isOpen(), true, 'the popup first, the panel stays');
});

test('panel: Autoplay\'s next one: the playable card below the playing one in the view, after the last the first; Shuffle: none twice until all were; Repeat: none', async () => {
  const cards = IDS.map((id, i) => card(id, { why: i === 2 ? 'Damaged' : '' }));
  const { s, q } = await panel({ cards, id: IDS[1] });
  assert.equal(s.nextCard(), null, 'Autoplay off');
  s.set('auto', true);
  assert.equal(s.nextCard().id, IDS[3], 'the one below can\'t be played: the next');
  assert.ok(q(`.card[data-id="${IDS[3]}"]`).classList.contains('next'), 'its tag');
  const at4 = await panel({ cards, id: IDS[4], T: { shelf: { auto: true } } });
  assert.equal(at4.s.nextCard().id, IDS[0], 'round to the first');
  // the playing one not in the view (search): the view's first
  const f = await panel({ cards: IDS.map((id, i) => card(id, { map: i < 2 ? 'Island' : 'Sandbox' })), id: IDS[0], T: { shelf: { auto: true } } });
  f.q('input').value = 'sandbox'; f.s.render();
  assert.equal(f.s.nextCard().id, IDS[2]);
  s.set('repeat', true);
  assert.equal(s.nextCard(), null, 'Repeat wins');
  s.set('repeat', false);
  // Shuffle: each replay played carries what was played to the next one; none twice until all were, then anew
  for (let round = 0; round < 3; round++) {
    let id = IDS[1], played = [];
    const order = [id];
    for (let i = 0; i < 6; i++) {
      const p = await panel({ cards, id, T: { shelf: { auto: true, shuffle: true }, carry: { played } } });
      const c = p.s.nextCard();
      assert.equal(p.s.nextCard().id, c.id, 'the same one until it plays');
      assert.ok(c.id !== id && c.id !== IDS[2], 'never the playing one or one that can\'t be played');
      order.push(c.id);
      played = [...new Set([...played, id])];
      id = c.id;
    }
    // (4 playable: the first 4 all different, the 5th starts anew)
    assert.equal(new Set(order.slice(0, 4)).size, 4, order.join(' '));
  }
});

test('panel: starting from the main menu clears saved open state even after changing filters', async () => {
  for (const filter of [false, true]) {
    const { s, P, click } = await panel({ alone: true, T: { alone: true, shelf: { open: true, auto: true } } });
    if (filter) {
      await click('[data-act=filter]');
      await click('[data-act=f][data-f="showZero"]');
      await click('[data-act=filter]');
    }
    await click(`.card[data-id="${IDS[0]}"] .txt`);
    assert.ok(P.asked.some(([ch]) => ch === 'tk:rp-open'));
    assert.equal(s.isOpen(), true, 'the picker remains visible until replaced');
    const saved = P.said.filter(([what]) => what === 'shelf').at(-1);
    assert.ok(saved, 'sent the new panel state');
    const shelf = JSON.parse(saved[1]);
    assert.equal(shelf.showZero, !filter);
    assert.equal(shelf.auto, true);
    const next = await panel({ T: { shelf } });
    assert.equal(next.s.isOpen(), false, 'playback starts with the panel closed');
  }
});

test('panel: the window without a replay: "Select a replay to watch", the panel can\'t close, no X', async () => {
  const { s, document } = await panel({ alone: true, T: { alone: true } });
  assert.match(document.body.textContent, /Select a replay to watch/);
  assert.equal(s.isOpen(), true);
  s.setOpen(false);
  assert.equal(s.isOpen(), true);
  assert.equal(s.esc(), false);
  assert.ok(!s.root.querySelector('[data-act=x]'));
  assert.equal(s.nextCard(), null);
  assert.equal(s.root.querySelectorAll('.card.playing').length, 0);
  const said = await panel({ alone: true, T: { alone: true, say: 'This replay can\'t be played' } });
  assert.match(said.document.body.textContent, /can't be played/);
  // (no cards because the chosen folder can't be reached: said, not "No replays yet")
  const none = await panel({ alone: true, T: { alone: true }, cards: [] }), lost = await panel({ alone: true, T: { alone: true }, cards: [], gone: true });
  assert.match(none.s.root.querySelector('.empty').textContent, /No replays yet/);
  assert.equal(lost.s.root.querySelector('.empty').textContent, 'Can\'t reach the replays folder.');
});

test('match history: deleting an entry or a category says its replays go too, and how many favourites among them', () => {
  const { preloadFns } = require('./preload-fns');
  const hud = { _histReplays: new Set(['a', 'b', 'c']), _histFavs: new Set(['b', 'c']) };
  const { histReplaysToo } = preloadFns(['histReplaysToo'], { hud });
  assert.equal(histReplaysToo(['x']), '', 'no replay: nothing to say');
  assert.equal(histReplaysToo(['a']), 'This will delete its replay too');
  assert.equal(histReplaysToo(['b']), 'This will delete its favourite replay too');
  assert.equal(histReplaysToo(['a', 'x']), 'This will delete a replay too.');
  assert.equal(histReplaysToo(['b', 'x']), 'This will delete a replay too (a favourite).');
  assert.equal(histReplaysToo(['a', 'b', 'x']), 'This will delete 2 replays too (1 favourite).');
  assert.equal(histReplaysToo(['b', 'c']), 'This will delete 2 replays too (all favourites).');
  assert.equal(histReplaysToo(['a', 'b', 'c']), 'This will delete 3 replays too (2 favourites).');
});

test('shelf switches account without stale card flags, unidentified files stay visible and autoplay respects the filter', async () => {
  const dir = tmp();
  try {
    const a = HEX + '-1700000000001', b = HEX + '-1700000000002', old = HEX2 + '-1700000000003';
    const store = storeIn(dir, { [a]: ENTRY({ acc: '00A1' }), [b]: ENTRY({ players: [{ me: true, id: 'b2' }] }), [old]: ENTRY() });
    for (const key of [a, b, old]) write(store, key);
    const sh = shelfOf({ store, userData: () => dir, log: () => {}, script: () => 'ok' });
    const cards = await sh.list(8, 'a1');
    assert.deepEqual(cards.filter(x => x.otherAccount).map(x => x.id), [b]);
    assert.deepEqual((await sh.list(8, 'b2')).filter(x => x.otherAccount).map(x => x.id), [a]);
    assert.ok(cards.every(x => !x.round), 'two accounts in one battle are not two rounds');
    const { s, click } = await panel({ cards, id: a, T: { shelf: { open: true } } });
    await click('[data-act=filter]');
    await click('[data-act=f][data-f="showOther"]');
    assert.equal(s.state().showOther, false);
    assert.deepEqual(s.view().map(x => x.id).sort(), [a, old].sort());
    s.set('auto', true);
    assert.equal(s.nextCard().id, old);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('battle types follow Match History, narrow the playback queue and keep the footer on the whole library', async () => {
  const cards = [
    card(IDS[0], { type: 'PRO battle', fav: true }),
    card(IDS[1], { type: '', result: 'left' }),
    card(IDS[2], { result: 'left' }),
    card(IDS[3], { type: 'Matchmaking' }),
    card(IDS[4], { fav: true }),
  ];
  const { s, q, click, P } = await panel({ cards, id: IDS[0], T: { shelf: { open: true, auto: true } } });
  const open = '[data-act=category]';
  await click(open);
  assert.deepEqual(s.root.querySelectorAll('[data-act=cat]').map(x => [x.dataset.category, x.querySelector('u').textContent]),
    [['', '5'], ['Matchmaking', '1'], ['Railgun Master', '2'], ['PRO battles', '1'], ['Other', '1']]);
  assert.equal(s.small(), true);
  assert.equal(s.esc(), true);
  assert.ok(q('.typeMenu').hidden && s.isOpen());
  await click(open);
  const railgun = s.root.querySelectorAll('[data-act=cat]').find(x => x.dataset.category === 'Railgun Master');
  s.click(railgun.path());
  assert.deepEqual(s.state().shown, [IDS[2], IDS[4]]);
  assert.equal(s.nextCard().id, IDS[2]);
  await click('[data-act=filter]');
  assert.equal(q('[data-f="showLeft"] u').textContent, '1');
  await click('[data-f="showLeft"]');
  assert.equal(s.nextCard().id, IDS[4]);
  assert.equal(q('.used span').textContent, '5 replays · 5 MB of 300 MB');
  await click(open);
  assert.equal(s.state().fmenu, false);
  assert.equal(q('[data-act=cat][aria-pressed=true] u').textContent, '2');
  await click('[data-act=group]');
  assert.ok(q('.typeMenu').hidden);
  await click('[data-g=fav]');
  await click(open);
  assert.equal(q('[data-category=""] u').textContent, '2');
  s.outside();
  assert.ok(q('.typeMenu').hidden);
  await s.play(IDS[4]);
  const carry = JSON.parse(P.said.find(([k]) => k === 'carry')[1]);
  assert.equal(carry.category, 'Railgun Master');
  const next = await panel({ cards, id: IDS[4], T: { carry, shelf: { auto: true } } });
  assert.equal(next.s.nextCard().id, IDS[2]);
});

test('the last replay of a type disappears on refresh, including older files without a format', async () => {
  const cards = [card(IDS[0], { type: '' }), card(IDS[1], { type: '<b>Test</b>' })];
  const { s, q, click } = await panel({ cards, alone: true });
  await click('[data-act=category]');
  assert.equal(q('.typeMenu b'), null);
  await click('[data-category="Other"]');
  assert.deepEqual(s.state().shown, [IDS[0]]);
  cards.shift();
  await s.load();
  assert.equal(s.state().category, '');
  assert.equal(q('.used span').textContent, '1 replay · 1 MB of 300 MB');
  cards.pop();
  await s.load();
  assert.equal(q('.used span').textContent, '0 replays · 0 MB of 300 MB');
});

test('panel: the filter: battles you left and battles with score 0 shown or not, kept; the playing one always shows; its counts', async () => {
  const cards = [card(IDS[0], { result: 'left' }), card(IDS[1], { result: 'left', mine: { score: 0, kills: 0, deaths: 0 } }), card(IDS[2], { result: '' }), card(IDS[3], { mine: { score: 0, kills: 0, deaths: 1 } }), card(IDS[4])];
  const { s, P, q, click } = await panel({ cards, id: IDS[1], T: { shelf: { open: true } } });
  assert.equal(s.view().length, 5, 'all at first');
  await click('[data-act=filter]');
  assert.ok(q('.fmenu').classList.contains('on') && s.wantsEsc());
  assert.deepEqual(s.root.querySelectorAll('[data-act=f] u').map((x) => x.textContent), ['3', '2', '0'], 'left (no result = left), score 0, other accounts');
  await click('[data-act=f][data-f="showLeft"]');
  assert.ok(q('.fmenu').classList.contains('on'), 'the menu stays');
  assert.ok(q('[data-act=filter]').classList.contains('on'), 'something hidden');
  assert.deepEqual(s.view().map((c) => c.id), [IDS[1], IDS[3], IDS[4]], 'the playing one stays');
  await click('[data-act=f][data-f="showZero"]');
  assert.deepEqual(s.view().map((c) => c.id), [IDS[1], IDS[4]]);
  const kept = JSON.parse(P.said.filter(([w]) => w === 'shelf').pop()[1]);
  assert.deepEqual([kept.showLeft, kept.showZero], [false, false]);
  s.set('auto', true);
  assert.equal(s.nextCard().id, IDS[4], 'Autoplay follows the filter');
  assert.equal(s.esc(), true);
  assert.ok(!q('.fmenu').classList.contains('on'));
  assert.equal(s.isOpen(), true, 'the menu first');
  // a new window with it kept; all hidden: said so
  const k = await panel({ cards: cards.slice(0, 2), id: '', T: { shelf: { open: true, showLeft: false, showZero: true } } });
  assert.deepEqual(k.s.view(), []);
  assert.match(k.q('.list').textContent, /All hidden by the filter/);
});
