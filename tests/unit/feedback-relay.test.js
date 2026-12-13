const test = require('node:test');
const assert = require('node:assert/strict');
const code = import('../../feedback/relay.mjs');
const url = 'https://gtt-feedback.example.workers.dev/feedback';
const valid = { kind: 'bug', text: 'Example report', id: '0123abcd' };

function request(data, headers = {}, target = url) {
  const body = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
  return new Request(target, { method: 'POST', body, headers: {
    'Content-Length': String(body.length), 'Content-Type': 'application/octet-stream',
    'CF-Connecting-IP': '192.0.2.10', ...headers,
  } });
}

function harness({ burst = true, retry = 0, upstream = 200 } = {}) {
  const sent = [], keys = [];
  const env = {
    feedbackWebhook: 'https://discord.com/api/webhooks/1/test-only',
    BURST: { limit: async () => ({ success: burst }) },
    GATE: { getByName: () => ({ reserve: (...args) => { keys.push(args); return retry; } }) },
  };
  const send = async (target, options) => {
    sent.push({ target, options });
    return new Response('private response', { status: upstream });
  };
  return { sent, keys, env, run: async req => (await code).relay(req, env, send) };
}

test('relay: rejects invalid reports and attachments before contacting Discord', async () => {
  const h = harness();
  for (const bad of [null, {}, { ...valid, text: 'x' }, { ...valid, kind: 'unknown' }, { ...valid, id: 'spoof' },
    { ...valid, details: { version: 123 } }, { ...valid, text: 'x'.repeat(1501) }, Buffer.from('{'),
    Buffer.from(JSON.stringify(valid) + '\n' + 'x'.repeat(150))]) assert.equal((await h.run(request(bad))).status, 400);
  for (const headers of [{ 'Content-Length': '0' }, { 'Content-Length': '5000000' }, { 'Content-Type': 'text/plain' },
    { 'CF-Connecting-IP': '' }, { 'Content-Encoding': 'gzip' }]) assert.equal((await h.run(request(valid, headers))).status, 400);
  assert.equal((await h.run(new Request(url))).status, 405);
  assert.equal((await h.run(request(valid, {}, url + '?thread_id=1'))).status, 404);
  h.env.feedbackWebhook = '';
  assert.equal((await h.run(request(valid))).status, 503);
  assert.equal(h.sent.length + h.keys.length, 0);
});

test('relay: reconstructs the message, ignores client destination, identity and mention overrides, hides upstream data', async () => {
  const h = harness();
  const r = await h.run(request({ ...valid, url: 'https://example.com', username: 'admin', embeds: [{}],
    allowed_mentions: { parse: ['everyone'] }, content: '@everyone', text: '@here\nhello' }));
  assert.equal(r.status, 204);
  assert.equal(await r.text(), '');
  const { target, options } = h.sent[0];
  assert.equal(target, h.env.feedbackWebhook + '?wait=true');
  assert.equal(options.redirect, 'manual');
  assert.deepEqual(Object.keys(options.headers), ['Content-Type']);
  const msg = JSON.parse(options.body);
  assert.deepEqual(msg.allowed_mentions.parse, []);
  assert.equal(msg.content, undefined);
  assert.notEqual(msg.username, 'admin');
  assert.equal(msg.embeds[0].description, '> @here\n> hello');
  assert.deepEqual(msg.embeds[0].fields, []);
  assert.ok(h.keys[0].every(key => /^[a-f0-9]{64}$/.test(key)));
  assert.notEqual(h.keys[0][0], h.keys[0][1]);
  for (const [status, expected] of [[302, 502], [401, 502], [429, 429], [500, 502]]) {
    const res = await harness({ upstream: status }).run(request(valid));
    assert.equal(res.status, expected);
    assert.equal(await res.text(), '');
  }
});

test('relay: burst and durable limits both stop delivery and return the retry time', async () => {
  for (const [settings, retry] of [[{ burst: false }, 60], [{ retry: 49 }, 49]]) {
    const h = harness(settings);
    const res = await h.run(request(valid));
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('Retry-After'), String(retry));
    assert.equal(h.sent.length, 0);
    assert.equal(h.keys.length, settings.burst === false ? 0 : 1);
  }
});

test('relay: SQLite quotas survive a changed ID or address, enforce UTC days and group IPv6 privacy addresses', async () => {
  const { DatabaseSync } = require('node:sqlite');
  const { reserve, networkOf } = await code;
  assert.equal(networkOf('2001:db8:0:1::1'), networkOf('2001:db8:0:1:abcd::2'));
  assert.notEqual(networkOf('2001:db8::1'), networkOf('2001:db8:0:1::1'));
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE limits (id TEXT PRIMARY KEY, last INTEGER, used INTEGER)');
    const sql = { exec: (q, ...args) => {
      const stmt = db.prepare(q);
      if (q.startsWith('SELECT')) return { toArray: () => stmt.all(...args) };
      stmt.run(...args);
    } };
    const take = (t, net = 'net', id = 'id') => reserve(sql, net, id, t);
    assert.equal(take(0), 0);
    assert.equal(take(1, 'net', 'changed'), 60);
    assert.equal(take(1000, 'new'), 59);
    assert.equal(take(1000, 'new', 'changed'), 1);
    assert.equal(take(2000, 'new', 'changed'), 0);
    for (let i = 1; i < 20; i++) assert.equal(take(60000 * i), 0);
    assert.equal(take(1200000), 85200);
    assert.equal(take(86400000), 0);
    assert.equal(take(86400001), 60);
  } finally { db.close(); }
});
