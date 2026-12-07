/*
 * The feedback form's main side (main.js tk:feedback-send): what goes out, the limits, an answer that never comes. A made-up webhook and
 * a fake network: nothing is ever sent to the real one.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { load } = require('./sandbox.js');

const HOOK = 'https://discord.com/api/webhooks/1/made-up';
const ok = { ok: true, status: 200 };

/** main.js with the network answered by `net(url, init)`; its time limits (kept in `limits`) run out after 40 ms. */
function client(net) {
  const limits = [], calls = [];
  const readFileSync = (f, ...a) => (/secrets\.json$/.test(String(f)) ? JSON.stringify({ feedbackWebhook: HOOK }) : fs.readFileSync(f, ...a));
  const s = load('src/main.js', {
    stubs: { fs: { ...fs, readFileSync }, './spotify': { register() {}, watch() {} }, './updater': { register() {}, start() {} } },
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

test('feedback: the text without pings, no details unless asked for; then a minute\'s wait, 20 a day, only from the game', async () => {
  const c = client(() => ok);
  const file = `${c.s.paths.userData}/feedback.json`;
  const last = (o) => fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), ...o }));
  try {
    assert.match((await c.send({ text: ' x ' })).error, /few words/);
    assert.match((await c.send({ text: 'hello there' }, c.s.page(2, 'https://example.com/'))).error, /Not available/);
    assert.equal(c.calls.length, 0);
    assert.deepEqual(await c.send({ kind: 'idea', text: '@everyone hi\nline 2' }), { ok: true });
    const m = JSON.parse(c.calls[0].init.body);
    assert.ok(c.calls[0].url.startsWith(HOOK));
    assert.deepEqual(m.allowed_mentions, { parse: [] });
    assert.equal(m.embeds[0].description, '> @everyone hi\n> line 2');
    assert.deepEqual(m.embeds[0].fields, []);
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
