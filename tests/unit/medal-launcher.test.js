'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { namedRuntime, medalRunning } = require('../../scripts/start');

test('the Medal launcher only reuses a link to this Electron runtime', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-medal-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const electron = path.join(dir, 'electron.exe');
  fs.writeFileSync(electron, 'runtime');
  const named = namedRuntime(electron);
  assert.equal(path.basename(named), require('../../package.json').build.win.executableName + '.exe');
  assert.equal(namedRuntime(electron), named);
  assert.equal(fs.readFileSync(named, 'utf8'), 'runtime');
  fs.unlinkSync(named);
  fs.writeFileSync(named, 'other');
  assert.throws(() => namedRuntime(electron), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(named, 'utf8'), 'other');
});

test('the source launcher checks for Medal only on Windows and fails closed', async () => {
  const unexpected = () => assert.fail('must not start tasklist');
  assert.equal(await medalRunning('linux', unexpected), false);
  assert.equal(await medalRunning('darwin', unexpected), false);
  const check = (text, err) => medalRunning('win32', (_, args, options, done) => {
    assert.ok(args.includes('IMAGENAME eq MedalEncoder.exe'));
    assert.equal(options.windowsHide, true);
    done(err, text);
  });
  assert.equal(await check('"MedalEncoder.exe","123","Console"'), true);
  assert.equal(await check('No matching tasks.'), false);
  assert.equal(await check('"MedalEncoder.exe","123"', new Error('timeout')), false);
});
