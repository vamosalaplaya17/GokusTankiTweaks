'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFile, spawn } = require('node:child_process');
const { executableName } = require('../package.json').build.win;

async function medalRunning(platform, run = execFile) {
  if (platform !== 'win32') return false;
  const tasklist = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tasklist.exe');
  return new Promise((resolve) => {
    run(tasklist, ['/FI', 'IMAGENAME eq MedalEncoder.exe', '/FO', 'CSV', '/NH'],
      { windowsHide: true, timeout: 2000 }, (err, output) => resolve(!err && /^"MedalEncoder\.exe",/im.test(output)));
  });
}

// Medal recognises the client's executable name, but ignores plain electron.exe.
// Keep Electron's default app and runtime files in place. A hard link adds no
// second runtime to maintain and leaves the original available to Playwright.
function namedRuntime(electron) {
  const exe = path.join(path.dirname(electron), executableName + '.exe');
  try {
    fs.linkSync(electron, exe);
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const src = fs.statSync(electron, { bigint: true });
    const dest = fs.lstatSync(exe, { bigint: true });
    if (!dest.isFile() || !src.ino || src.dev !== dest.dev || src.ino !== dest.ino) throw err;
  }
  return exe;
}

async function start() {
  const electron = require('electron');
  let exe = electron;
  if (process.env.TK_TEST !== '1' && await medalRunning(process.platform)) {
    try { exe = namedRuntime(electron); }
    catch (err) { console.warn('Medal launch unavailable, using regular Electron:', err.message); }
  }
  const child = spawn(exe, ['.', ...process.argv.slice(2)], { stdio: 'inherit' });
  child.on('error', err => { console.error(err.message); process.exitCode = 1; });
  child.on('close', code => { process.exitCode = code ?? 1; });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
}

if (require.main === module) start();
module.exports = { namedRuntime, medalRunning };
