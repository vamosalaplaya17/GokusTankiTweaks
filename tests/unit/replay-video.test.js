'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const video = require('../../src/replay-video');
const { load } = require('./sandbox');

test('MP4 export defaults to high profile 1080p60 and only uses approved settings from the page or disk', () => {
  const defaults = { height: 1080, fps: 60, encoder: 'H.264', quality: 2 };
  assert.deepEqual(video.settings(), defaults);
  assert.deepEqual(video.format(), { width: 1920, height: 1080, fps: 60,
    codec: 'avc1.64002a', bitrate: 48000000 });
  for (const bad of [{ encoder: 'AV1' }, { fps: 120 }, { height: -30 }, { quality: '2' }, { quality: 3 }]) {
    assert.deepEqual(video.settings({ ...defaults, height: 720, ...bad }), defaults);
  }
  const options = { height: 1440, fps: 30, encoder: 'HEVC', quality: 1 };
  assert.deepEqual(video.settings({ ...options, width: 50000, codec: 'unsupported', bitrate: 5 }), options);
  assert.deepEqual(video.format(options), { width: 2560, height: 1440, fps: 30,
    codec: 'hvc1.1.6.H153.B0', bitrate: 27000000 });
});

test('only full exports take a roster selection, while clip cameras come from the save', () => {
  const tape = { from: 45000, end: 90000, names: { '-1,2': 'Player' } };
  const pick = { ...video.settings(), player: '-1,2' };
  const clip = { at: 48000, end: 56000 };
  assert.deepEqual(video.playback(tape, null, pick).camera, [{ at: 45000, id: '-1,2' }]);
  assert.deepEqual(video.settings(pick), video.settings(), 'a selection never leaks into the next export');
  assert.throws(() => video.playback(tape, null, { player: 'toString' }), /Player unavailable/);
  assert.deepEqual(video.playback(tape, clip, pick).camera, [], 'legacy clip uses original view');
  const camera = [{ at: 48000, id: '' }, { at: 49000, id: '-1,2', high: 0.6 }];
  assert.deepEqual(video.playback(tape, { ...clip, camera }, pick).camera, camera);
});

test('MP4 uses the playable round and saved absolute clip bounds', () => {
  const tape = { from: 45000, end: 90000 };
  assert.deepEqual(video.range(tape), { start: 45000, end: 90000 });
  assert.deepEqual(video.range(tape, { at: 48000, end: 56000 }), { start: 48000, end: 56000 });
  assert.deepEqual(video.range(tape, { at: 44000, end: 91000 }), { start: 45000, end: 90000 });
  for (const clip of [{ at: 50000, end: 0 }, { at: 98000, end: 100000 }, { at: NaN, end: 55000 }]) {
    assert.throws(() => video.range(tape, clip));
  }
});

test('MP4 capture rejects requests without an active private replay', () => {
  const wc = { mainFrame: {} };
  assert.equal(video.allowed(wc), false);
  video.capture({ userGesture: true, videoRequested: true, frame: wc.mainFrame }, grant => assert.equal(grant, null));
});

test('private export taps game audio, primes both sources and streams fixed-rate MP4 chunks in order', async () => {
  const page = await fs.readFile(path.join(__dirname, '../../src/replay-page.js'), 'utf8');
  const source = page.slice(page.indexOf('async function recordVideo('), page.indexOf('/** The bar fits in left'));
  const config = video.format({ encoder: 'HEVC', fps: 60, height: 2160, quality: 2 });
  const calls = [], writes = [];
  const track = { applyConstraints(c) { assert.equal(c.width.exact, 3840); assert.equal(c.height.exact, 2160); },
    stop() { calls.push('release'); } };
  const stereo = { stop() { calls.push('release audio'); } };
  const mix = { stream: { getAudioTracks: () => [stereo], getTracks: () => [stereo] } };
  const output = {
    context: { createMediaStreamDestination: () => mix, resume() {} },
    connect(dest) { assert.equal(dest, mix); calls.push('connect'); },
    disconnect(dest) { assert.equal(dest, mix); calls.push('disconnect'); },
  };
  const fake = { mediaDevices: { getDisplayMedia(c) {
    assert.equal(c.audio, false, 'no Chromium audio processing on the game mix');
    return { getVideoTracks: () => [track], getTracks: () => [track] };
  } } };
  const preview = { videoWidth: 3840, videoHeight: 2160, play() {}, pause() {} };
  class Source {
    constructor(input, settings, options) {
      this.errorPromise = new Promise(() => {});
      this.name = settings.codec;
      assert.equal(options.timestampBase, 'zero');
      if (input === track) {
        assert.equal(this.name, 'hevc');
        assert.equal(settings.quality.bitrate, 120000000);
        assert.equal(settings.fullCodecString, 'hvc1.1.6.H153.B0');
        assert.equal(options.frameRate, null, 'capture timestamps stay unrounded');
        assert.equal(settings.transform.frameRate, 60);
      } else {
        assert.equal(input, stereo);
        assert.equal(this.name, 'aac');
        assert.equal(settings.quality.bitrate, 192000);
      }
    }
    pause() { calls.push('pause ' + this.name); }
    resume() { calls.push('resume ' + this.name); }
  }
  const M = {
    MediaStreamVideoTrackSource: Source, MediaStreamAudioTrackSource: Source,
    Quality: class { constructor({ bitrate }) { this.bitrate = bitrate; } },
    Mp4OutputFormat: class {},
    AppendOnlyStreamTarget: class { constructor(stream) { this.writer = stream.getWriter(); } },
    Output: class {
      constructor({ target }) { this.target = target; }
      addVideoTrack(v, metadata) { assert.equal(metadata.frameRate, 60); }
      addAudioTrack() {}
      start() { calls.push('start'); }
      async finalize() {
        const bytes = new Uint8Array(4 * 1024 * 1024 + 3);
        bytes.set(Buffer.from('end'), bytes.length - 3);
        await this.target.writer.write(bytes);
        await this.target.writer.close();
      }
    },
  };
  const run = new Function('T', 'document', 'navigator', 'M', 'ipcRenderer', 'calls', 'output', `
    const real = {timeout: resolve => resolve()}, dead = false, over = false, pos = () => 1;
    let paused = true;
    const tick = () => calls.push(paused ? 'end' : 'play'), sound = () => {}, say = what => calls.push(what);
    ${source}
    return recordVideo(M);
  `);
  const invoke = async (ch, bytes) => { assert.equal(ch, 'tk:rp-video-write'); writes.push(bytes); return true; };
  await run({ video: { ...config, start: 0, end: 1 } }, { createElement: () => preview }, fake, M, { invoke }, calls, output);
  assert.deepEqual(calls, ['connect', 'start', 'pause hevc', 'pause aac', 'resume hevc', 'resume aac',
    'play', 'end', 'video-done', 'disconnect', 'release', 'release audio']);
  assert.deepEqual(writes.map(x => x.length), [4 * 1024 * 1024, 3]);
  assert.equal(Buffer.from(writes[1]).toString(), 'end');

  // Old game scripts can lack the mixer hook. They must still request only
  // the private tab audio and release capture if that track isn't available.
  const legacy = { mediaDevices: { getDisplayMedia(c) {
    assert.deepEqual(c.audio, { channelCount: 2, echoCancellation: false, noiseSuppression: false, autoGainControl: false });
    return { getVideoTracks: () => [track], getAudioTracks: () => [], getTracks: () => [track] };
  } } };
  calls.length = 0;
  await assert.rejects(run({ video: config }, {}, legacy, M, { invoke }, calls, null), /audio unavailable/);
  assert.deepEqual(calls, ['release']);
});

test('MP4 chunks are written in order, and failed or cancelled exports never replace the destination', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tk-video-'));
  const dest = path.join(dir, 'game.mp4');
  try {
    await fs.writeFile(dest, 'original');
    const a = await video.output(dest);
    await a.write(Buffer.from('0000ftypmoovsounmoof'));
    await assert.rejects(a.finish(true), /No video frames/);
    const b = await video.output(dest);
    const pending = b.write(Buffer.from('partial'));
    assert.equal(await b.finish(false), undefined);
    await pending;
    assert.equal(await fs.readFile(dest, 'utf8'), 'original');
    const c = await video.output(dest);
    await Promise.all(['0000ftyp', 'moovvide', 'sounmoof', 'mdat'].map(s => c.write(Buffer.from(s))));
    await c.finish(true);
    assert.equal(await fs.readFile(dest, 'utf8'), '0000ftypmoovvidesounmoofmdat');
    assert.deepEqual(await fs.readdir(dir), ['game.mp4']);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('Open file is limited to the owning replay frame and its latest saved MP4, once', async () => {
  const opened = [], handlers = {};
  const owner = { mainFrame: {}, isDestroyed: () => false, on() {}, setWindowOpenHandler() {},
    ipc: { on() {}, handle(channel, fn) { handlers[channel] = fn; } } };
  class Win { webContents = owner; on() {} once() {} }
  let time = 0, error = '';
  const s = load('src/replay-video.js', {
    expose: ['offerOpen'], globals: { Date: { now: () => time } },
    electron: { BrowserWindow: Win, shell: { openPath: async file => { opened.push(file); return error; } } },
  });
  try {
    const w = load('src/replay-window.js', { fake: s.fake, dir: s.dir, expose: ['windowFor'], stubs: { './replay-video': s.exports } });
    w.fns.windowFor({}, 'Replay');
    const open = (id, frame = owner.mainFrame) => handlers['tk:rp-export-open']({ senderFrame: frame }, id);
    const dest = path.join(s.dir, 'Round 1.MP4');
    const output = await s.exports.output(dest);
    await output.write(Buffer.from('0000ftypmoovvidesounmoofmdat'));
    const result = await output.finish(true);
    const offer = () => s.fns.offerOpen(owner, result);
    const old = offer(), current = offer();
    assert.equal(await open(dest), false);
    assert.equal(await open(old), false);
    assert.equal(await open(current, {}), false);
    assert.equal(await s.exports.openSaved({}, current), false);
    assert.deepEqual(opened, []);
    assert.equal(await open(current), true);
    assert.equal(await open(current), false);
    assert.deepEqual(opened, [dest]);
    error = 'No player registered';
    assert.equal(await open(offer()), false);
    const expired = offer();
    time += 30000;
    assert.equal(await open(expired), false);
    const replaced = offer();
    await fs.rename(dest, path.join(s.dir, 'moved.mp4'));
    await fs.writeFile(dest, '0000ftypmoovvidesounmoofmdat');
    assert.equal(await open(replaced), false);
    await fs.unlink(dest);
    assert.equal(await open(offer()), false);
    assert.deepEqual(opened, [dest, dest]);
  } finally { s.cleanup(); }
});
