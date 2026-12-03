/*
 * Release checks (npm run test:release; skipped in a plain npm test): no DIAG left, the feedback webhook file there,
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
  for (const f of fs.readdirSync(path.join(ROOT, 'src')).filter((x) => x.endsWith('.js'))) {
    fs.readFileSync(path.join(ROOT, 'src', f), 'utf8').split('\n').forEach((line, i) => {
      if (/[`'"]DIAG /.test(line)) hits.push(`src/${f}:${i + 1}`);
    });
  }
  assert.deepStrictEqual(hits, []);
});

test('src/secrets.json is there (the feedback form needs it in the build)', opts, () => {
  const s = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'secrets.json'), 'utf8'));
  assert.ok(typeof s.feedbackWebhook === 'string' && s.feedbackWebhook.startsWith('https://'));
});

test('no trace files in the repo folder', opts, () => {
  assert.deepStrictEqual(fs.readdirSync(ROOT).filter((f) => /^trace-.*\.json$/.test(f)), []);
});

test('the changelog\'s top entry is this version', opts, () => {
  const v = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const top = (fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').match(/^## (\S+)/m) || [])[1];
  assert.strictEqual(top, v);
});
