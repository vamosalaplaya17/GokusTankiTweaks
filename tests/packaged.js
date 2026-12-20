'use strict';

// Run after npm run dist. Verify the files locally, then launch a temporary
// copy with empty app data. Never install, publish or sign in.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const asar = require('@electron/asar');
const { _electron } = require('@playwright/test');
const { version, build, productName } = require('../package.json');
const root = path.dirname(__dirname);
const dist = path.join(root, 'dist');
const original = path.join(dist, 'win-unpacked');
const image = path.join(original, 'resources', 'app.asar');

function artifacts() {
  const file = name => fs.readFileSync(path.join(dist, name));
  const [setup, portable] = [build.nsis, build.portable].map(target =>
    target.artifactName.replace('${version}', version).replace('${ext}', 'exe'));
  const sums = file('SHA256SUMS.txt').toString().trim().split(/\r?\n/);
  const hash = (data, alg = 'sha256', enc = 'hex') => crypto.createHash(alg).update(data).digest(enc);
  const installer = file(setup);
  assert.deepEqual(sums.sort(), [hash(installer) + '  ' + setup, hash(file(portable)) + '  ' + portable].sort());
  const update = require('js-yaml').load(file('latest.yml').toString());
  const sha512 = hash(installer, 'sha512', 'base64');
  assert.equal(update.version, version);
  assert.equal(update.path, setup);
  assert.equal(update.sha512, sha512);
  assert.deepEqual(update.files, [{ url: setup, sha512, size: installer.length }]);
  const map = JSON.parse(gunzipSync(file(setup + '.blockmap')));
  assert.equal(map.files.length, 1);
  const [{ sizes, checksums, offset }] = map.files;
  assert.equal(offset, 0);
  assert.equal(sizes.length, checksums.length);
  assert.equal(sizes.reduce((a, b) => a + b, 0), installer.length);
  console.log('Installer, portable, update metadata and blockmap coverage OK');
}

function archive() {
  const entries = asar.listPackage(image).map(x => x.replaceAll('\\', '/'));
  const read = name => asar.extractFile(image, name);
  assert.equal(JSON.parse(read('package.json')).version, version);
  assert(!entries.some(x => /\/(?:src\/page|tests|notes|\.git)\/|\/(?:secrets\.json|\.env|\.dev\.vars)$|\.tkreplay$/i.test(x)));
  const source = path.join(root, 'src');
  for (const name of fs.readdirSync(source).filter(n => n.endsWith('.js') || n === 'feedback-url.json')) {
    assert(read('src/' + name).equals(fs.readFileSync(path.join(source, name))), 'Stale package file ' + name);
  }
  assert.match(JSON.parse(read('src/feedback-url.json')).url, /^https:\/\/gtt-feedback\.[a-z0-9-]+\.workers\.dev\/feedback$/);
  assert(!/discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d+\//i.test(fs.readFileSync(image, 'latin1')));
  console.log('Packaged sources and feedback configuration OK');
}

async function startup(tmp) {
  const base = path.join(tmp, 'client'), data = path.join(tmp, 'data');
  fs.cpSync(original, base, { recursive: true });
  fs.mkdirSync(data);
  // Set appData before the real entry point computes userData and starts the updater.
  const resources = path.join(base, 'resources');
  for (const suffix of ['', '.unpacked']) {
    const file = path.join(resources, 'app.asar' + suffix);
    if (fs.existsSync(file)) fs.renameSync(file, path.join(resources, 'real.asar' + suffix));
  }
  const wrapper = path.join(resources, 'app');
  fs.mkdirSync(wrapper);
  fs.writeFileSync(path.join(wrapper, 'package.json'), JSON.stringify({ name: 'tk-packed-check', version, main: 'check.js' }));
  fs.writeFileSync(path.join(wrapper, 'check.js'), "require('electron').app.setPath('appData'," + JSON.stringify(data) + "); require('../real.asar/src/main.js');");
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(TK_|ELECTRON_RUN_AS_NODE)/i.test(k)));
  const app = await _electron.launch({ executablePath: path.join(base, build.win.executableName + '.exe'), env, cwd: base, timeout: 45000 });
  try {
    const dir = path.join(data, productName);
    const info = await app.evaluate(({ app }) => [app.getVersion(), app.isPackaged, app.getPath('userData'), !!global.__tkTest]);
    assert.deepEqual(info, [version, true, dir, false]);
    const log = path.join(dir, 'hud-log.txt');
    let report;
    for (let i = 0; i < 100 && !report; i++) {
      await new Promise(resolve => setTimeout(resolve, 500));
      if (fs.existsSync(log)) report = fs.readFileSync(log, 'utf8').split(/\r?\n/).find(s => s.includes(' patched ') && s.includes(':ok'));
    }
    assert(report && !/FAILED|SKIPPED|BROKE THE SCRIPT/.test(report), 'Missing or failed patch report');
    const count = report.match(/:ok\b/g).length;
    assert(count > 50);
    console.log('Packaged patch checks passed: ' + count);
    const page = app.windows().find(p => p.url().includes('tankionline.com'));
    await page.waitForFunction(() => !!window.__tkHud, null, { timeout: 25000 });
    assert.equal(await page.evaluate(() => !!window.__tkTest), false);
    // The loading screen can show F8 even when the game never reaches login.
    // Require a stable document across startup and menu interaction.
    // __tkHud is installed in preload, before the initial DOMContentLoaded.
    // Count game script loads in the whole run, including any before F8.
    const loads = () => fs.readFileSync(log, 'utf8').split(/\r?\n/).filter(s => s.includes(' patched ') && s.includes(':ok')).length;
    const ready = await page.waitForFunction(() => {
      if (document.querySelector('input[type=password]')?.getClientRects().length) return 'login';
      const text = document.body?.innerText || '';
      if (/log in via/i.test(text) && /game account/i.test(text)) return 'provider';
      if (text.includes('ControlChannelDisconnectException')) return 'ControlChannelDisconnectException';
      if (/press any/i.test(text) && /connection/i.test(text) && /error/i.test(text)) return 'game connection error';
      return null;
    }, null, { timeout: 30000 });
    const state = await ready.jsonValue();
    if (state === 'provider') {
      await page.getByText('Game account', { exact: true }).click({ timeout: 5000 });
      const password = page.locator('input[type=password]:visible').first();
      const signIn = page.getByText('Authorization', { exact: true });
      await password.or(signIn).first().waitFor({ timeout: 10000 });
      if (!await password.isVisible()) await signIn.click({ timeout: 5000 });
      await password.waitFor({ timeout: 10000 });
    } else assert.equal(state, 'login', 'Packaged startup after ' + loads() + ' game loads: ' + state);
    await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().includes('tankionline.com')).webContents;
      for (const type of ['keyDown', 'keyUp']) wc.sendInputEvent({ type, keyCode: 'F8' });
    });
    const panel = page.locator('#tk-hud-ui .panel').first();
    await panel.waitFor({ state: 'visible', timeout: 12000 });
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden', timeout: 5000 });
    assert.equal(loads(), 1, 'unexpected game reload during startup');
    console.log('Packaged login screen, isolated data, ' + count + ' patches and F8 open/close OK');
  } finally { await app.close(); }
}

async function run() {
  artifacts();
  archive();
  if (process.argv.includes('--files-only')) return;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-packaged-'));
  try { await startup(tmp); } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); }
}
run().catch(err => { console.error(err); process.exitCode = 1; });
