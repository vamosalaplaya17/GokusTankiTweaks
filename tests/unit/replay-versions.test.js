const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { keep } = require('../../src/replay-script');
const { load } = require('./sandbox');

const old = 'main.00112233.js', recent = 'main.12121212.js', current = 'main.abc12345.js';
const signature = '0123456789ab';
const missing = async () => { throw Object.assign(new Error('HTTP 404'), { gone: true }); };
function cache(t) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tk-build-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = f => path.join(dir, f);
  const open = (options = {}) => keep({
    dir: () => dir, sign: () => signature, log() {}, download: missing,
    make: async (name, source) => name + ': ' + source, ...options,
  });
  return { file, open };
}

test('game and client updates preserve the recorded build after removal from the game server', async t => {
  const { open, file } = cache(t);
  const used = new Set([old]);
  const k = open({ needed: async () => used });
  await k.source(old, 'first build');
  fs.utimesSync(file(old + '.gz'), 10, 10);
  await k.source(recent, 'later build');
  await k.source(current, 'current build');
  await k.trim();
  const upgrade = open({ sign: () => 'bbbbbbbbbbbb', needed: async () => used });
  assert.equal(upgrade.has(old), true);
  assert.equal(await upgrade.code(old), old + ': first build');
  for (let i = 0; i < 100 && !fs.existsSync(file(old + '.bbbbbbbbbbbb')); i++) await new Promise(r => setTimeout(r, 5));
  assert.ok(fs.existsSync(file(old + '.bbbbbbbbbbbb')));
  used.clear();
  await k.trim();
  assert.equal(k.archived(old), false, 'unreferenced old versions can age out');
});

test('an earlier client’s checked copy can recover its exact build if the server or new patcher cannot', async t => {
  const { open, file } = cache(t);
  const code = 'working replay';
  const earlier = file(old + '.aaaaaaaaaaaa');
  fs.writeFileSync(earlier, crypto.createHash('sha1').update(code).digest('hex') + '\n' + code);
  assert.equal(open().has(old), true);
  assert.equal(await open().code(old), code);
  await assert.rejects(open().code(recent), { gone: true });
  await open().source(old, 'old original');
  const broken = () => open({ make: async () => { throw new Error('patch mismatch'); } });
  assert.equal(await broken().code(old), code);
  fs.appendFileSync(earlier, 'changed');
  await assert.rejects(broken().code(old), /patch mismatch/);
});

test('damaged or swapped sources are fetched once, invalid recording names never cause a download', async t => {
  const { open, file } = cache(t);
  const requests = [];
  const k = open({ download: async name => { requests.push(name); return 'recovered'; } });
  await k.source(current, 'different game version');
  fs.copyFileSync(file(current + '.gz'), file(old + '.gz'));
  assert.deepEqual(await Promise.all([k.source(old), k.source(old)]), ['recovered', 'recovered']);
  assert.equal(await open().source(old), 'recovered');
  fs.writeFileSync(file(old + '.gz'), 'cut off');
  await assert.rejects(open().source(old), { gone: true });
  for (const bad of ['../' + old, old + '?new', 'https://example.org/' + old, [old]]) {
    await assert.rejects(k.code(bad), /invalid game version/);
  }
  assert.deepEqual(requests, [old]);
});

test('the replay picker and preflight accept a cached older build even after a negative server check', async () => {
  const s = load('src/main.js', { expose: ['replayCode', 'scriptState', 'scriptCheck', 'scriptSeen'] });
  try {
    const { replayCode, scriptState, scriptCheck, scriptSeen } = s.fns;
    scriptSeen.set(old, 'gone');
    assert.equal(scriptState(old), 'gone');
    await replayCode.source(old, 'local game');
    assert.equal(scriptState(old), 'ok');
    assert.equal(await scriptCheck(old), '');
  } finally { s.cleanup(); }
});

test('upgrade backs up each library build once, including pending saves, and reuses the live download', async () => {
  const requests = [];
  const s = load('src/main.js', {
    expose: ['replayCode', 'replayDir', 'preserveReplayBuilds', 'replayBuilds'],
    electron: { net: { fetch: async url => {
      requests.push(url);
      return { ok: true, body: [Buffer.from('older game script')] };
    } } },
  });
  try {
    const { replayCode, replayDir, preserveReplayBuilds, replayBuilds } = s.fns;
    fs.mkdirSync(replayDir(), { recursive: true });
    const record = (id, script, ext = 'tkreplay') => {
      const meta = Buffer.from(JSON.stringify({ client: '0.3.1', script }));
      const head = Buffer.alloc(15);
      head.write('TKREPLAY'); head.writeUInt16LE(1, 8); head[10] = 1; head.writeUInt32LE(meta.length, 11);
      fs.writeFileSync(path.join(replayDir(), `${id}-1700000000000.${ext}`), Buffer.concat([head, meta]));
    };
    record(1, old); record(2, old); record(3, recent, 'tkpending'); record(4, current);
    record(5, '../not-a-script');
    assert.deepEqual(await replayBuilds(), new Set([old, recent, current]));
    await preserveReplayBuilds(current, 'already downloaded');
    await preserveReplayBuilds(current, 'already downloaded');
    assert.deepEqual(requests.sort(), [old, recent].map(n => 'https://s.eu.tankionline.com/static/js/' + n));
    assert.equal(await replayCode.source(current), 'already downloaded');
    assert.equal(await replayCode.source(old), 'older game script');
  } finally { s.cleanup(); }
});
