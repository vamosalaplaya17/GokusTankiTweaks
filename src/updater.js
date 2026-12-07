'use strict';

/**
 * Updates (main process): the installed client looks for a newer release on the project's GitHub page and, when
 * you agree, downloads and installs it (electron-updater; it reads the release's latest.yml, which `npm run dist`
 * makes, and downloads the Setup .exe).
 *
 * Who can update (0.2.17, his wish): everyone checks. A PC with the GitHub CLI logged in (`gh auth token`, borrowed for
 * each check, kept in memory, sent only to GitHub; nothing stored) checks with that login: works with the repository
 * private or public. Without it (or a login that can't see the repository) the check goes without a login: works
 * once the repository is public; while it's private GitHub answers "not found" -> status 'unavailable' ("unable to
 * update" in F8).
 *
 * Only the installed version (Setup .exe) can update itself. Run from the source (npm start): git pull is the
 * update; the portable .exe: download the new one.
 *
 * The page (preload.js) shows the state: a notice when an update is there (Update / Later / Skip this version) and
 * a line in the F8 menu (Check for updates). IPC: tk:update-state -> state (sync), tk:update-check (a check you
 * asked for: also shows a skipped version), tk:update-download, tk:update-install, tk:update-skip(version).
 * Every change goes to all windows as tk:update. Checks: when the lobby is loaded (tk:update-loaded; 60 s at the latest), then every 10 minutes (EVERY).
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
 * restart) | 'error' | 'unavailable' (the releases can't be reached without a login: the repository is private, 0.2.17) |
 * 'source' (npm start) | 'portable'. version = the new one; skipped = you skipped it.
 */
// (paused: a check found the releases not public; stays through later checks until one gets through, 0.2.19)
let state = { paused: false, status: 'idle', current: app.getVersion(), version: null, percent: 0, done: 0, total: 0, speed: 0, error: null, skipped: false, manual: false, rechecking: false };
/*
 * A check while an update is already shown (available) or downloaded (ready): `rechecking` instead of 'checking', so the
 * notice and the F8 line stay and only the refresh arrow spins (0.2.10, his wish: 0.2.8 found, 0.2.9 out meanwhile, no
 * way to look again). A newer version found then replaces the shown one; the downloaded one stays ready otherwise.
 */
let downloaded = null; // (the version downloaded and waiting for a restart)
let firstCheck = false; // (the first check after the start ran: from the loaded lobby or the 60 s fallback)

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
  if (FAKE) { fakeCheck(manual); return state; }
  if (!updater) return state;
  // (a download running: nothing; downloaded: only when you ask, the 10-minute checks leave it)
  if (state.status === 'checking' || state.rechecking || state.status === 'downloading' || (state.status === 'ready' && !manual)) {
    if (manual) set({ manual: true });
    return state;
  }
  if (asking) return state; // (a check asking for the login right now)
  asking = true;
  let token = null;
  try { token = await ghToken(); } finally { asking = false; }
  // (Update clicked while the login was looked up: the download goes on, no check into it)
  if (state.status === 'downloading' || (state.status === 'ready' && !manual)) return state;
  const re = ['available', 'ready'].includes(state.status);
  set(re ? { rechecking: true, error: null, manual: manual || state.manual } : { status: 'checking', error: null, manual });
  // (a failed check: shown as an error, unless an update was already shown / downloaded: that stays)
  const failed = (error) => {
    if (re) set({ rechecking: false, error }); else set({ status: 'error', error });
  };
  checking = true;
  try {
    let err = null;
    // with the GitHub login (this PC): the repository private or public
    if (token) {
      try {
        updater.setFeedURL({ provider: 'github', owner: OWNER, repo: REPO, private: true, token });
        await updater.checkForUpdates();
      } catch (e) { err = e; }
    }
    // without (or the login can't see it / was refused): the public releases
    if (!token || (err && notReachable(err))) {
      err = null;
      try {
        updater.setFeedURL({ provider: 'github', owner: OWNER, repo: REPO });
        await updater.checkForUpdates();
      } catch (e) { err = e; }
      if (err && notReachable(err)) {
        // (private repository: "unable to update"; an update already found / downloaded stays)
        if (re) set({ rechecking: false, paused: true }); else set({ status: 'unavailable', error: null, paused: true });
        if (!unavailLogged) { unavailLogged = true; log('update: releases not reachable without a login (private repository)'); }
        err = null;
      }
    }
    if (err) { log('update: check failed:', shortError(err)); failed(shortError(err)); }
  } finally {
    checking = false;
  }
  if (state.rechecking) set({ rechecking: false }); // (no answer event: nothing changed)
  return state;
}
let asking = false; // (check(): the GitHub login being looked up)
let unavailLogged = false; // ('unavailable' written to the log once per start, not every 10 minutes)
/** GitHub's answer "not found" / "no access" (a private repository seen without a login that can see it). */
function notReachable(err) {
  const m = String(err && err.message || err || '');
  return /\b(401|403|404)\b|Bad credentials|Not Found/i.test(m) && !/latest\.yml/i.test(m);
}
let checking = false; // (a check running: its errors are check()'s, not the updater's 'error' event's)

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
  // (a page's lobby is loaded: the first check now, if none ran yet; 0.2.17, was 15 s after the start)
  ipcMain.on('tk:update-loaded', (e) => { if (fromGame(e) && !firstCheck && !FAKE) { firstCheck = true; check(false); } });
  ipcMain.handle('tk:update-download', (e) => {
    if (!fromGame(e) || !['available'].includes(state.status)) return state;
    if (FAKE) { fakeDownload(); return state; }
    if (!updater) return state;
    set({ status: 'downloading', percent: 0, done: 0, total: 0, speed: 0 });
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
// (several versions, "0.2.10,0.2.11": the first shows after the start, checking again finds the next: the refresh arrow, 0.2.10)
const FAKE_LIST = app.isPackaged ? [] : String(process.env.TK_FAKE_UPDATE || '').split(',').map((x) => x.trim()).filter((x) => /^\d+\.\d+\.\d+$/.test(x));
const FAKE = FAKE_LIST[0] || null;
function fakeCheck(manual) {
  if (state.status === 'downloading' || state.rechecking) return;
  if (!['available', 'ready'].includes(state.status)) { set({ status: 'available', version: FAKE, manual, skipped: false }); return; }
  set({ rechecking: true, manual: manual || state.manual });
  setTimeout(() => {
    const next = FAKE_LIST[FAKE_LIST.indexOf(state.version) + 1];
    if (next) { downloaded = null; set({ status: 'available', version: next, skipped: false, rechecking: false }); } else set({ rechecking: false });
  }, 1200);
}
function fakeDownload() {
  // (a pretend 96 MB file at 4-9 MB/s, one step a second like the real progress events)
  const total = 96.4 * 1048576;
  let done = 0;
  set({ status: 'downloading', percent: 0, done: 0, total, speed: 0 });
  const t = setInterval(() => {
    const speed = (4 + Math.random() * 5) * 1048576;
    done = Math.min(total, done + speed);
    if (done >= total) { clearInterval(t); set({ status: 'ready', percent: 100, done: total, speed: 0 }); } else set({ percent: (done / total) * 100, done, speed });
  }, 1000);
}

/** After the app is ready: set up the updater (installed version only) and check now and every few hours. */
function start() {
  if (FAKE) { log(`update: test mode, pretending ${FAKE} is out`); setTimeout(() => set({ status: 'available', version: FAKE, skipped: false }), 8000); return; }
  // (test, source only: TK_FAKE_UPDATE=paused shows the "updates paused" line of a client that can't reach the releases)
  if (!app.isPackaged && process.env.TK_FAKE_UPDATE === 'paused') { set({ status: 'unavailable', paused: true }); return; }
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
    // (the one already downloaded: still ready to install)
    if (v && v === downloaded) { set({ status: 'ready', version: v, rechecking: false }); return; }
    // (Update clicked while a check was still running: its answer mustn't turn the running download back into "available")
    if (state.status === 'downloading') { set({ rechecking: false }); return; }
    const skipped = !!v && prefs().skip === v;
    if (v !== state.version || !state.rechecking) log(`update: ${v} available${skipped ? ' (skipped)' : ''}`);
    set({ status: 'available', version: v, skipped, rechecking: false, paused: false });
  });
  updater.on('update-not-available', () => {
    if (downloaded) { set({ status: 'ready', version: downloaded, rechecking: false }); return; }
    if (state.status === 'downloading') { set({ rechecking: false }); return; }
    set({ status: 'none', version: null, rechecking: false, paused: false });
  });
  // (bytes so far / of the file (the part that changed, when only that is downloaded) / per second)
  updater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round((p && p.percent) || 0),
    done: (p && p.transferred) || 0, total: (p && p.total) || 0, speed: (p && p.bytesPerSecond) || 0 }));
  updater.on('update-downloaded', (info) => {
    downloaded = (info && info.version) || state.version;
    log(`update: ${downloaded} downloaded`);
    set({ status: 'ready', version: downloaded, percent: 100 });
  });
  updater.on('error', (err) => {
    // (during a check, check() handles and logs it: an 'unavailable' repository wrote a line every 10 minutes otherwise)
    if (checking) return;
    log('update: error:', shortError(err));
    set({ status: 'error', error: shortError(err), rechecking: false });
  });
  // (the first check when the lobby is loaded (tk:update-loaded); this one only if that never comes, e.g. a start straight
  // into a battle or the login screen left open)
  setTimeout(() => { if (!firstCheck) { firstCheck = true; check(false); } }, 60000);
  setInterval(() => check(false), EVERY);
}

module.exports = { register, start, RELEASES_URL };
