/* npm run players (scripts/fake-players.js): its numbers, and that an installed client never has it. The rest: npm run test:battle. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { sizes, code } = require('../../scripts/fake-players.js');

test('npm run players: the teams\' sizes', () => {
  const f = (...a) => sizes(['.', '--players', ...a]);
  assert.deepEqual(f(), [10, 10]);
  assert.deepEqual(f('12v8'), [12, 8]);
  assert.deepEqual(f('12', 'v', '8'), [12, 8]);
  assert.deepEqual(f('20'), [20, 20]);
  assert.deepEqual(f('999v0'), [50, 1]);
  new Function(code(['.', '--players', '3v4'])); // (parses)
});
test('made-up players: only from source', () => {
  const root = path.join(__dirname, '..', '..');
  const main = fs.readFileSync(path.join(root, 'src', 'main.js'), 'utf8');
  assert.match(main, /if \(!app\.isPackaged && process\.argv\.includes\('--players'\)\)/);
  assert.ok(!require('../../package.json').build.files.some((x) => x.startsWith('scripts')));
});
