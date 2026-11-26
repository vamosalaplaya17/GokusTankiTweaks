'use strict';

/**
 * Updates (main process): the installed client looks for a newer release on the project's GitHub page and, when
 * you agree, downloads and installs it (electron-updater; it reads the release's latest.yml, which `npm run dist`
 * makes, and downloads the Setup .exe).
 *
 * The repository is private, so GitHub wants a login for it. None is stored here: the GitHub CLI's own login is
 * borrowed for each check (`gh auth token`, on this PC only, kept in memory, sent only to GitHub). No GitHub CLI or
 * not logged in: "can't check" (F8 says why).
 *
 * Only the installed version (Setup .exe) can update itself. Run from the source (npm start): git pull is the
 * update; the portable .exe: download the new one.
 *
 * The page (preload.js) shows the state: a notice when an update is there (Update / Later / Skip this version) and
 * a line in the F8 menu (Check for updates). IPC: tk:update-state -> state (sync), tk:update-check (a check you
 * asked for: also shows a skipped version), tk:update-download, tk:update-install, tk:update-skip(version).
 * Every change goes to all windows as tk:update. Checks: 15 s after the start, then every 10 minutes (EVERY).
 */

const { app, BrowserWindow } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const OWNER = 'vamosalaplaya17';
const REPO = 'GokusTankiTweaks';
const RELEASES_URL = `https://github.com/${OWNER}/${REPO}/releases`;
// (a check at start and every 10 minutes, so a new version shows while you play: 0.2.5, was 6 hours. With the GitHub
// login that's 6 of GitHub's 5000 requests an hour)
const EVERY = 10 * 60 * 1000;

let log = () => {};
let updater = null; // (electron-updater's autoUpdater, loaded only in the installed version)
/*
 * status: 'idle' | 'checking' | 'none' (up to date) | 'available' | 'downloading' | 'ready' (downloaded, installs on
 * restart) | 'error' | 'source' (npm start) | 'portable'. version = the new one; skipped = you skipped it.
 */
let state = { status: 'idle', current: app.getVersion(), version: null, percent: 0, error: null, skipped: false, manual: false };

const prefsFile = () => path.join(app.getPath('userData'), 'updater.json');
function prefs() {
  try { return JSON.parse(fs.readFileSync(prefsFile(), 'utf8')) || {}; } catch { return {}; }
}
function savePrefs(p) {
  try { fs.writeFileSync(prefsFile(), JSON.stringify(p)); } catch (err) { log('update: could not save its settings:', String(err && err.message || err)); }
}

function set(next) {
  state = { ...state, ...next };
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send('tk:update', state);
  }
}

/** The GitHub CLI's login (its token), or null. Looked up for each check: nothing of it is stored. */
function ghToken() {
  const tries = ['gh', path.join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe')];
  return new Promise((resolve) => {
    const next = (i) => {
      if (i >= tries.length) { resolve(null); return; }
      execFile(tries[i], ['auth', 'token'], { timeout: 8000, windowsHide: true }, (err, out) => {
        const t = !err && String(out || '').trim();
        if (t && /^[\w-]{20,255}$/.test(t)) resolve(t); else next(i + 1);
      });
    };
    next(0);
  });
}

/** A check: `manual` = you asked for it (F8): a skipped version is shown all the same. */
async function check(manual = false) {
  if (FAKE) { if (!['downloading', 'ready'].includes(state.status)) set({ status: 'available', version: FAKE, manual, skipped: false }); return state; }
  if (!updater) return state;
  if (['checking', 'downloading', 'ready'].includes(state.status)) { if (manual) set({ manual: true }); return state; }
  set({ status: 'checking', error: null, manual });
  const token = await ghToken();
  if (!token) {
    set({ status: 'error', error: 'No GitHub login: install the GitHub CLI and run "gh auth login" once' });
    return state;
  }
  try {
    updater.setFeedURL({ provider: 'github', owner: OWNER, repo: REPO, private: true, token });
    await updater.checkForUpdates();
  } catch (err) {
    set({ status: 'error', error: shortError(err) });
  }
  return state;
}

function shortError(err) {
  const m = String(err && err.message || err || 'unknown');
  if (/ENOTFOUND|ETIMEDOUT|ECONNRESET|net::ERR_/i.test(m)) return 'No connection to GitHub';
  if (/\b(401|403)\b|Bad credentials/i.test(m)) return 'GitHub refused the login: run "gh auth login" again';
  if (/\b404\b|latest\.yml/i.test(m)) return 'No release with update files found on GitHub';
  return m.split('\n')[0].slice(0, 160);
}

function register(ipcMain, logger, fromGame = () => false) {
  if (logger) log = logger;
  ipcMain.on('tk:update-state', (e) => { e.returnValue = fromGame(e) ? state : null; });
  ipcMain.handle('tk:update-check', (e) => (fromGame(e) ? check(true) : null));
  ipcMain.handle('tk:update-download', (e) => {
    if (!fromGame(e) || !['available'].includes(state.status)) return state;
    if (FAKE) { fakeDownload(); return state; }
    if (!updater) return state;
    set({ status: 'downloading', percent: 0 });
    updater.downloadUpdate().catch((err) => set({ status: 'error', error: shortError(err) }));
    return state;
  });
  ipcMain.handle('tk:update-install', (e) => {
    if (FAKE && fromGame(e) && state.status === 'ready') { log('update (test): would install now'); set({ status: 'none', version: null }); return true; }
    if (!fromGame(e) || !updater || state.status !== 'ready') return false;
    log(`update: installing ${state.version}, restarting`);
    // (silent: the installer runs without its pages, then the client starts again)
    setImmediate(() => updater.quitAndInstall(true, true));
    return true;
  });
  ipcMain.handle('tk:update-skip', (e, version) => {
    if (!fromGame(e) || typeof version !== 'string') return state;
    savePrefs({ ...prefs(), skip: version });
    log(`update: ${version} skipped`);
    set({ skipped: true });
    return state;
  });
}

/*
 * Test mode (0.2.6), only from the source (npm start) with TK_FAKE_UPDATE=<version> set: acts as if that version were
 * on GitHub (the notice, a download that takes 4 s, "Ready to install"; installing does nothing), to see the notice
 * without a release. Never in the installed client.
 */
const FAKE = !app.isPackaged && /^\d+\.\d+\.\d+$/.test(process.env.TK_FAKE_UPDATE || '') ? process.env.TK_FAKE_UPDATE : null;
function fakeDownload() {
  let p = 0;
  set({ status: 'downloading', percent: 0 });
  const t = setInterval(() => {
    p = Math.min(100, p + 7 + Math.random() * 6);
    if (p >= 100) { clearInterval(t); set({ status: 'ready', percent: 100 }); } else set({ percent: p });
  }, 300);
}

/** After the app is ready: set up the updater (installed version only) and check now and every few hours. */
function start() {
  if (FAKE) { log(`update: test mode, pretending ${FAKE} is out`); setTimeout(() => set({ status: 'available', version: FAKE, skipped: false }), 8000); return; }
  if (!app.isPackaged) { set({ status: 'source' }); return; }
  if (process.env.PORTABLE_EXECUTABLE_DIR) { set({ status: 'portable' }); return; }
  try {
    ({ autoUpdater: updater } = require('electron-updater'));
  } catch (err) {
    log('update: updater not available:', String(err && err.message || err));
    return;
  }
  updater.logger = null; // (its own log lines aren't needed; ours go to hud-log.txt)
  updater.autoDownload = false; // (only when you click Update)
  updater.autoInstallOnAppQuit = true; // (downloaded but not restarted: installed when the client closes)
  updater.on('update-available', (info) => {
    const v = info && info.version;
    const skipped = !!v && prefs().skip === v;
    log(`update: ${v} available${skipped ? ' (skipped)' : ''}`);
    set({ status: 'available', version: v, skipped });
  });
  updater.on('update-not-available', () => set({ status: 'none', version: null }));
  updater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round((p && p.percent) || 0) }));
  updater.on('update-downloaded', (info) => { log(`update: ${info && info.version} downloaded`); set({ status: 'ready', percent: 100 }); });
  updater.on('error', (err) => { log('update: error:', shortError(err)); set({ status: 'error', error: shortError(err) }); });
  setTimeout(() => check(false), 15000);
  setInterval(() => check(false), EVERY);
}

module.exports = { register, start, RELEASES_URL };
