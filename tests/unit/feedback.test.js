/*
 * The feedback form's main side (main.js tk:feedback-send): what goes out, the limits, an answer that never comes. A made-up Worker and
 * a fake network: nothing is ever sent to the real one.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { load } = require('./sandbox.js');

const URL = 'https://gtt-feedback.example.workers.dev/feedback';
const ok = { ok: true, status: 204 };

/** main.js with the network answered by `net(url, init)`; its time limits (kept in `limits`) run out after 40 ms. */
function client(net, url = URL) {
  const limits = [], calls = [];
  const s = load('src/main.js', {
    packaged: true,
    stubs: { './feedback-url.json': { url }, './spotify': { register() {}, watch() {} }, './updater': { register() {}, start() {} } },
    electron: { net: { fetch: async (url, init) => { calls.push({ url, init }); return net(url, init); } } },
    globals: { AbortSignal: { timeout: (ms) => { limits.push(ms); return AbortSignal.timeout(40); } } },
  });
  return { s, calls, limits, send: (d, pg = s.page(1)) => s.invoke('tk:feedback-send', pg, d), ready: () => s.invoke('tk:feedback-ready', s.page(1)) };
}
const never = (_url, init) => new Promise((_ok, no) => { init.signal.addEventListener('abort', () => no(init.signal.reason)); });

test('feedback: a network that never answers ends with a short error, with a picture too; it can be sent again at once', async () => {
  const c = client(never);
  try {
    assert.deepEqual(await c.send({ kind: 'bug', text: 'it hangs' }), { error: 'No connection: try again later' });
    const jpg = new Uint8Array(200); jpg.set([0xff, 0xd8, 0xff]);
    assert.deepEqual(await c.send({ kind: 'bug', text: 'it hangs', image: jpg }), { error: 'No connection: try again later' });
    assert.deepEqual(c.limits, [30000, 90000], 'a picture gets more time');
    assert.equal((await c.ready()).wait, 0, 'not sent: no waiting');
  } finally { c.s.cleanup(); }
});

test('feedback: reports go only to the Worker, no details unless asked for, a minute apart, 20 a day, only from the game', async () => {
  const c = client(() => ok);
  const file = `${c.s.paths.userData}/feedback.json`;
  const last = (o) => fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ...o }));
  try {
    assert.match((await c.send({ text: ' x ' })).error, /few words/);
    assert.match((await c.send({ text: 'hello there' }, c.s.page(2, 'https://example.com/'))).error, /Not available/);
    assert.equal(c.calls.length, 0);
    assert.deepEqual(await c.send({ kind: 'idea', text: '@everyone hi\nline 2' }), { ok: true });
    const m = JSON.parse(c.calls[0].init.body);
    assert.equal(c.calls[0].url, URL);
    assert.equal(c.calls[0].init.redirect, 'error');
    assert.equal(m.text, '@everyone hi\nline 2');
    assert.match(m.id, /^[a-f0-9]{8}$/);
    assert.deepEqual(Object.keys(m).sort(), ['id', 'kind', 'text']);
    assert.ok((await c.send({ text: 'once more' })).wait > 50);
    assert.equal(c.calls.length, 1);
    // (the PC's clock was ahead when the last one was sent: no waiting for days)
    last({ last: Date.now() + 5 * 86400000 });
    assert.ok((await c.ready()).wait <= 60);
    last({ last: 0, count: 20 });
    assert.equal((await c.send({ text: 'number 21' })).wait, -1);
    last({ day: '2020-01-01' });
    assert.deepEqual(await c.send({ text: 'the next day' }), { ok: true });
  } finally { c.s.cleanup(); }
});

test('feedback: no direct Discord fallback, no success or local cooldown on a relay rejection', async () => {
  for (const url of ['', 'https://discord.com/api/webhooks/1/example', URL]) {
    const c = client(() => ({ status: 429, headers: new Headers({ 'Retry-After': '37' }) }), url);
    try {
      assert.equal((await c.ready()).ready, url === URL);
      const r = await c.send({ text: 'a report' });
      assert.ok(r.error);
      if (url === URL) assert.equal(r.wait, 37);
      assert.equal(c.calls.length, url === URL ? 1 : 0);
      assert.equal((await c.ready()).wait, 0);
    } finally { c.s.cleanup(); }
  }
});

test('feedback: packaged client to Worker with optional details and JPEG, no Discord pings', async () => {
  const { relay } = await import('../../feedback/relay.mjs');
  const jpg = new Uint8Array(200);
  jpg.set([255, 216, 255]); jpg.set([255, 217], 198);
  const env = {
    feedbackWebhook: 'https://discord.com/api/webhooks/1/example',
    BURST: { limit: async () => ({ success: true }) },
    GATE: { getByName: () => ({ reserve: () => 0 }) },
  };
  let upstream;
  const c = client((url, init) => relay(new Request(url, { ...init, headers: { ...init.headers,
    'CF-Connecting-IP': '192.0.2.1', 'Content-Length': String(init.body.length) } }), env, (_url, req) => { upstream = req; return ok; }));
  try {
    assert.deepEqual(await c.send({ text: '@everyone hi\nline 2', image: jpg, kind: 'idea',
      details: { screen: '1024x768', where: 'Lobby', window: '800x600', scale: 1 } }), { ok: true });
    const payload = JSON.parse(upstream.body.get('payload_json'));
    assert.deepEqual(payload.allowed_mentions, { parse: [] });
    assert.equal(payload.embeds[0].description, '> @everyone hi\n> line 2');
    assert.equal(payload.embeds[0].fields.length, 6);
    assert.equal(payload.embeds[0].fields[3].value, 'Lobby');
    assert.deepEqual(new Uint8Array(await upstream.body.get('files[0]').arrayBuffer()), jpg);
  } finally { c.s.cleanup(); }
});
