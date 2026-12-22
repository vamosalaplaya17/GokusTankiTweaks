'use strict';

// Windows, opt in: node_modules\.bin\electron.cmd tests/medal-focus.js
// Uses the real window manager and takes focus. No login, network or recorder.
const electron = require('electron');
const { app, BrowserWindow, Menu } = electron;
const { setTimeout: wait } = require('node:timers/promises');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const replayWindow = require('../src/replay-window');

const data = path.resolve(__dirname, '../.cache/medal-focus-test');
fs.mkdirSync(data, { recursive: true });
app.setPath('userData', data);
app.on('window-all-closed', () => {});

async function run() {
  Menu.setApplicationMenu(null);
  const title = 'Tanki Online', otherTitle = 'Tanki Online – Two';
  const saved = [];
  async function open(name, color, x) {
    const game = new BrowserWindow({ title: name, x, y: 80, width: 360 + x / 5, height: 280, show: false,
      webPreferences: { partition: name, sandbox: true, backgroundThrottling: false } });
    const wc = game.webContents;
    game.on('page-title-updated', e => e.preventDefault());
    wc.on('console-message', e => { if (e.message === 'pagehide') saved.push(name); });
    await wc.loadURL('data:text/html,' + encodeURIComponent(`<title>Page</title><body bgcolor="${color}"><input autofocus>`));
    await wc.executeJavaScript("window.addEventListener('pagehide', () => console.log('pagehide'))");
    game.show();
    return game;
  }
  const a = await open(title, 'red', 40);
  const b = await open(otherTitle, 'blue', 500);
  const mainPage = a.webContents, otherPage = b.webContents;
  const handle = a.getNativeWindowHandle(), otherHandle = b.getNativeWindowHandle();
  assert.notEqual(mainPage.session, otherPage.session);
  async function check(game) {
    await wait(250);
    assert.ok(a.getNativeWindowHandle().equals(handle));
    assert.ok(b.getNativeWindowHandle().equals(otherHandle));
    assert.equal(a.getTitle(), title);
    assert.equal(b.getTitle(), otherTitle);
    assert.ok(BrowserWindow.fromWebContents(mainPage) === a);
    assert.ok(BrowserWindow.fromWebContents(otherPage) === b);
    assert.ok(BrowserWindow.getFocusedWindow() === game);
    assert.ok(await game.webContents.executeJavaScript('document.hasFocus()'));
    const pixel = await a.webContents.capturePage({ x: 100, y: 120, width: 1, height: 1 });
    assert.equal(pixel.toBitmap().subarray(0, 3).toString('hex'), '0000ff'); // Main stays red (BGRA).
  }
  await check(b);
  // The old handoff was most visible with just one account maximized.
  const original = a.getBounds(), second = b.getBounds();
  b.maximize();
  await check(b);
  const changes = [];
  const record = () => changes.push('resize');
  for (const w of [a, b]) w.on('resize', record);
  for (const game of [a, b, a, b, a, b, a]) {
    game.focus();
    await check(game);
    assert.ok(!a.isMaximized() && b.isMaximized());
  }
  for (const w of [a, b]) w.off('resize', record);
  assert.deepEqual(changes, []);
  b.unmaximize();
  await wait(250);
  assert.deepEqual(a.getBounds(), original);
  assert.deepEqual(b.getBounds(), second);
  a.focus();
  await check(a);
  await a.webContents.executeJavaScript('document.documentElement.requestFullscreen().then(() => true)', true);
  await check(a);
  b.focus();
  await check(b);
  assert.ok(a.isFullScreen() && !b.isFullScreen());
  a.focus();
  await check(a);
  await a.webContents.executeJavaScript('document.exitFullscreen()');
  await check(a);
  b.maximize();
  b.focus();
  await check(b);
  b.minimize();
  await wait(250);
  a.focus();
  await check(a);
  assert.ok(b.isMinimized());
  assert.deepEqual(a.getBounds(), original);
  b.restore();
  b.focus();
  await check(b);
  assert.ok(b.isMaximized());
  assert.deepEqual(saved, []);
  // Open the real replay manager, with its game page prefetch disabled.
  electron.session.fromPartition('persist:tkreplay').fetch = async () => new Response('', { status: 503 });
  const openManager = async () => {
    assert.equal(replayWindow.openShelf({ from: b, log() {}, shelf: { list: async () => [], picOk: () => false } }), '');
    const player = BrowserWindow.getAllWindows().find(w => replayWindow.is(w));
    assert.ok(player && player !== a && player !== b);
    if (!player.isVisible()) await new Promise(resolve => player.once('show', resolve));
    await wait(250);
    assert.ok(player.isFocused() && !player.isMaximized());
    assert.ok(await player.webContents.executeJavaScript('!!window.__tkReplay?.()?.alone'));
    return player;
  };
  // Check native resize events too. The DOM can stay at the correct size
  // while Windows is visibly restoring and maximizing both frames.
  const bounds = b.getBounds(), restored = b.getNormalBounds();
  const resized = [];
  const onResize = () => resized.push(b.getBounds());
  b.on('resize', onResize);
  await b.webContents.executeJavaScript('window.sizes = []; window.addEventListener("resize", () => sizes.push([innerWidth, innerHeight]))');
  const replay = await openManager();
  const small = replay.getBounds(), replayHandle = replay.getNativeWindowHandle();
  replay.on('resize', () => resized.push(replay.getBounds()));
  for (let i = 0; i < 3; i++) {
    b.focus();
    await check(b);
    replay.focus();
    await check(replay);
    assert.ok(replay.getNativeWindowHandle().equals(replayHandle));
    assert.deepEqual(replay.getBounds(), small);
  }
  replay.close();
  await check(b);
  b.off('resize', onResize);
  assert.deepEqual(resized, []);
  assert.deepEqual(b.getBounds(), bounds);
  assert.deepEqual(b.getNormalBounds(), restored);
  assert.deepEqual(await b.webContents.executeJavaScript('sizes'), []);
  assert.deepEqual(saved, []);
  b.setFullScreen(true);
  await check(b);
  const fromFull = await openManager();
  assert.ok(b.isFullScreen());
  fromFull.close();
  await check(b);
  assert.ok(b.isFullScreen());
  b.setFullScreen(false);
  await check(b);
  b.close();
  await wait(250);
  assert.ok(b.isDestroyed());
  assert.ok(a.getNativeWindowHandle().equals(handle));
  a.close();
  await wait(250);
  assert.deepEqual(saved, [otherTitle, title]);
  assert.equal(BrowserWindow.getAllWindows().length, 0);
  console.log('Account focus, window handle, fullscreen, minimize, page saves and closing OK');
}

app.whenReady().then(run).then(() => app.quit(), err => { console.error(err.stack); app.exit(1); });
setTimeout(() => app.exit(2), 20000);
