/*
 * Release checks (npm run test:release; skipped in a plain npm test): no DIAG left, feedback relay configured,
 * no trace files, the changelog's top entry is exactly this version.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const ON = process.env.npm_lifecycle_event === 'test:release' || process.env.TK_RELEASE === '1';
const opts = { skip: ON ? false : 'release checks: npm run test:release' };

test('no DIAG logging left', opts, () => {
  const hits = [];
  for (const f of require('../../scripts/build-preload.js').sources()) {
    fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n').forEach((line, i) => {
      if (/[`'"]DIAG /.test(line)) hits.push(`${f}:${i + 1}`);
    });
  }
  assert.deepStrictEqual(hits, []);
});

test('public builds exclude the local webhook file', () => {
  const { files } = require('../../package.json').build;
  assert.ok(files.includes('!src/secrets.json') && files.indexOf('!src/secrets.json') > files.indexOf('src/**/*'));
  assert.ok(!fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8').includes('secrets.json'));
});

test('feedback is configured for the public Worker', opts, () => {
  const config = require('../../src/feedback-url.json');
  assert.deepEqual(Object.keys(config), ['url']);
  assert.match(config.url, /^https:\/\/gtt-feedback\.[a-z0-9-]+\.workers\.dev\/feedback$/);
});

test('no trace files in the repo folder', opts, () => {
  assert.deepStrictEqual(fs.readdirSync(ROOT).filter((f) => /^trace-.*\.json$/.test(f)), []);
});

test('the changelog\'s top entry is this version', opts, () => {
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const top = (fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').match(/^## (\S+)/m) || [])[1];
  assert.strictEqual(top, v);
});
