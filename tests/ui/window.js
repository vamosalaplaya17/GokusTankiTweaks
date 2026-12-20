// Standalone Chromium fixture. No client main process, saved accounts, game files or network.
const { app, BrowserWindow, session } = require('electron');

app.commandLine.appendSwitch('disable-background-networking');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const isolated = session.fromPartition('hud-fixture');
  const url = 'https://fixture.tankionline.com/';
  // Supply an empty page at a game origin for the preload's origin check.
  isolated.protocol.handle('https', () => new Response('<!doctype html><body></body>', {
    headers: { 'Content-Type': 'text/html' },
  }));
  isolated.webRequest.onBeforeRequest((req, done) => done({ cancel: req.url !== url }));
  const win = new BrowserWindow({
    show: false, useContentSize: true, width: 1280, height: 720,
    webPreferences: { session: isolated, sandbox: true, backgroundThrottling: false },
  });
  await win.loadURL(url);
});
