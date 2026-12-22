'use strict';

// One private playback at a time. Its display-media source can only be its
// own main frame. Neither the manager nor a game ever gets capture permission.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Height, AVC level, HEVC level, and target Mbps for each quality at 60 fps.
const SIZES = [
  [720, '2a', '123', [8, 14, 24]],
  [1080, '2a', '123', [14, 26, 48]],
  [1440, '33', '153', [22, 42, 72]],
  [2160, '34', '153', [42, 75, 120]],
];
const profiles = [];
for (const [height, avc, hevc, rates] of SIZES) {
  for (const encoder of ['H.264', 'HEVC']) {
    const codec = encoder === 'H.264' ? `avc1.6400${avc}` : `hvc1.1.6.H${hevc}.B0`;
    for (const fps of [24, 30, 60]) {
      profiles.push({ width: height * 16 / 9, height, encoder, fps, codec,
        mbps: rates.map(n => fps === 60 ? n : Math.round(n * 0.65)) });
    }
  }
}
const defaults = { height: 1080, encoder: 'H.264', fps: 60, quality: 2 };
const profile = o => profiles.find(p => p.height === o?.height && p.fps === o.fps && p.encoder === o.encoder);
function settings(value) {
  if (!profile(value) || ![0, 1, 2].includes(value.quality)) return { ...defaults };
  const { height, encoder, fps, quality } = value;
  return { height, encoder, fps, quality };
}
function format(options) {
  const o = settings(options);
  const { width, height, fps, codec, mbps } = profile(o);
  return { width, height, fps, codec, bitrate: mbps[o.quality] * 1000000 };
}

function range(tape, clip) {
  const start = clip ? Math.max(tape.from, clip.at) : tape.from;
  const end = clip ? Math.min(tape.end, clip.end) : tape.end;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new Error('Empty replay range');
  return { start, end };
}

function playback(tape, clip, options) {
  const bounds = range(tape, clip);
  // Only a full round can override the recorded view. A legacy clip has
  // no camera samples and plays from the recorder's perspective.
  let camera = clip?.camera || [];
  if (!clip && options?.player) {
    const id = options.player;
    if (typeof id !== 'string' || !Object.hasOwn(tape.names, id)) throw new Error('Player unavailable in this replay');
    camera = [{ at: bounds.start, id }];
  }
  return { ...bounds, ...format(options), camera };
}

// A recording can be several GB. Keep only the header and the current chunk
// in the main process. A failure or cancellation leaves an existing MP4 alone.
async function output(file) {
  const tmp = path.join(path.dirname(file), `.tk-${randomUUID()}.part`);
  const handle = await fs.open(tmp, 'wx');
  let head = Buffer.alloc(0), pending = Promise.resolve(), closed = false;
  return {
    write(bytes) {
      if (closed || !(bytes instanceof Uint8Array) || bytes.byteLength > 32 * 1024 * 1024) throw new Error('Invalid video data');
      const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      if (head.length < 65536) head = Buffer.concat([head, b.subarray(0, 65536 - head.length)]);
      pending = pending.then(() => handle.writeFile(b));
      return pending;
    },
    async finish(save) {
      if (closed) return;
      closed = true;
      try {
        try { await pending; } finally { await handle.close(); }
        if (save) {
          if (head.toString('ascii', 4, 8) !== 'ftyp' || !head.includes('vide') || !head.includes('soun') || !head.includes('moof')) throw new Error('No video frames or audio');
          const stat = await fs.lstat(tmp, { bigint: true });
          await fs.rename(tmp, file);
          return { file, stat };
        }
      } finally { await fs.unlink(tmp).catch(() => {}); }
    },
  };
}

// Only the manager that saved the video gets a short-lived, single-use ID.
// The path stays in main. Reject a file replaced while the notice was visible.
const saved = new WeakMap();
function offerOpen(owner, result) {
  const id = randomUUID();
  saved.set(owner, { ...result, id, expires: Date.now() + 15000 });
  return id;
}
async function openSaved(owner, id) {
  const item = saved.get(owner);
  if (!item || item.id !== id) return false;
  saved.delete(owner);
  if (Date.now() > item.expires || !/\.mp4$/i.test(item.file)) return false;
  try {
    const now = await fs.lstat(item.file, { bigint: true });
    if (!now.isFile() || now.dev !== item.stat.dev || now.ino !== item.stat.ino || now.size !== item.stat.size || owner.isDestroyed()) return false;
    return await require('electron').shell.openPath(item.file) === '';
  } catch { return false; }
}

let active = null;
const is = x => !!active?.win && (x === active.win || x === active.win.webContents);
const state = () => active?.state || null;
const allowed = wc => !!active?.request && is(wc);
function capture(req, callback) {
  const wc = active?.win?.webContents;
  if (!wc || wc.isDestroyed() || !allowed(wc) || !req.userGesture || !req.videoRequested || req.frame !== wc.mainFrame) return callback(null);
  active.request = false;
  active.tabAudio = req.audioRequested;
  callback({ video: wc.mainFrame, ...(req.audioRequested && { audio: wc.mainFrame, enableLocalEcho: false }) });
}

async function start({ owner, id, clip, options, remember, prepare, log }) {
  if (active) return 'An export is already running';
  const { app, dialog, BrowserWindow } = require('electron');
  const job = active = { owner, log };
  let writer, timer;
  const update = (text, percent = null, done = false, openId = null) => {
    job.state = { text, percent, done, openId };
    if (!owner.isDestroyed()) owner.send('tk:rp-video-state', job.state);
  };
  async function finish(text, save = false) {
    if (job.ending) return;
    job.ending = true;
    clearTimeout(timer);
    if (job.win && !job.win.isDestroyed()) job.win.webContents.setAudioMuted(true);
    let result;
    try { result = await writer?.finish(save); }
    catch (err) { log('replay export:', String(err)); text = 'Could not save MP4'; }
    if (job.win && !job.win.isDestroyed()) job.win.destroy();
    if (active === job) {
      active = null;
      update(text, null, true, result && !owner.isDestroyed() ? offerOpen(owner, result) : null);
    }
  }
  const fail = err => {
    if (job.ending) return;
    log('replay export:', String(err));
    finish('MP4 export failed');
  };
  const timeout = () => {
    clearTimeout(timer);
    timer = setTimeout(() => fail('Replay stopped responding'), 120000);
  };
  job.cancel = () => finish('Export cancelled');
  try {
    const label = clip ? 'Clip' : 'Replay';
    const name = String(clip?.note || id).replace(/[^\p{L}\p{N} _-]/gu, '_').slice(0, 80);
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(owner), {
      title: `Export ${label.toLowerCase()} as MP4`, defaultPath: path.join(app.getPath('videos'), `${label} - ${name}.mp4`),
      filters: [{ name: 'MP4 video', extensions: ['mp4'] }],
    });
    if (job.ending) return '';
    if (result.canceled || !result.filePath) { active = null; return null; }
    if (!/\.mp4$/i.test(result.filePath)) { active = null; return 'Choose an .mp4 file'; }
    saved.delete(owner);
    remember?.(settings(options));
    update('Preparing MP4…');
    timeout();
    const { data, session, url, font } = await prepare(job);
    if (job.ending) return '';
    // Sandboxed preloads cannot require npm packages. Only the private
    // exporter loads this bundled browser build, never code from a replay.
    const muxer = await fs.readFile(path.join(path.dirname(require.resolve('mediabunny')), 'mediabunny.min.cjs'), 'utf8');
    if (job.ending) return '';
    const config = data.video = playback(data.tape, clip, options);
    writer = await output(result.filePath);
    if (job.ending) { await writer.finish(false); return ''; }
    const win = job.win = new BrowserWindow({
      show: false, frame: false, width: config.width, height: config.height, enableLargerThanScreen: true, skipTaskbar: true,
      webPreferences: { session, preload: path.join(__dirname, 'replay-page.js'), sandbox: true,
        contextIsolation: false, nodeIntegration: false, backgroundThrottling: false },
    });
    // On Windows the initial bounds can be clamped to the monitor even
    // for a hidden, frameless window with enableLargerThanScreen.
    win.setContentSize(config.width, config.height);
    const wc = win.webContents;
    wc.setAudioMuted(true);
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', e => e.preventDefault());
    wc.once('render-process-gone', () => fail('Renderer exited'));
    wc.once('destroyed', () => fail('Window closed'));
    wc.ipc.on('tk:rp-tape', e => { e.returnValue = e.senderFrame === wc.mainFrame ? data : null; });
    wc.ipc.handle('tk:rp-font', (_, name) => typeof name === 'string' && font ? font(name) : null);
    wc.ipc.on('tk:rp-say', (e, what, text) => {
      if (e.senderFrame !== wc.mainFrame || job.ending) return;
      if (what === 'stuck' || what === 'video-failed') fail(text);
      if (what === 'error') log('replay export:', String(text).slice(0, 250));
      if (what === 'video-ready' && !job.started) {
        job.request = job.started = true;
        // Supply activation only to this private replay's self-capture request.
        wc.executeJavaScript(`window.__tkReplay.recordVideo((setTimeout, clearTimeout, setInterval, clearInterval, Date, performance) => {
          ${muxer}
          return Mediabunny;
        })`, true).catch(fail);
      }
      if (what === 'video-progress') {
        if (job.tabAudio && wc.isAudioMuted()) wc.setAudioMuted(false);
        timeout();
        update(`Exporting ${label.toLowerCase()}`, Math.max(0, Math.min(99, Number(text) || 0)));
      }
      if (what === 'video-done') finish('MP4 saved', true);
    });
    wc.ipc.handle('tk:rp-video-write', async (e, bytes) => {
      if (!job.started || job.ending || e.senderFrame !== wc.mainFrame) return false;
      try { await writer.write(bytes); return true; } catch (err) { fail(err); return false; }
    });
    wc.loadURL(url).catch(fail);
  } catch (err) { fail(err); }
  return '';
}

function cancel(owner) { if (active?.owner === owner) active.cancel(); }
module.exports = { profiles, settings, format, range, playback, output, start, cancel, openSaved, state, is, allowed, capture, source: () => active };
