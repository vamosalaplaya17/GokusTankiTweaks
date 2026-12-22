'use strict';

// Build only the selected replay. The large packet and motion records stay
// in this short-lived worker, leaving the lobby and player free to respond.
const { Worker, workerData, parentPort, isMainThread } = require('node:worker_threads');
const replays = require('./replays');
const { tape, maxPeople } = require('./replay-tape');
const { SCRIPT } = require('./replay-script');

function decode(bytes, ready) {
  const { meta, raw, cut } = replays.read(bytes);
  const name = String(meta.script || '');
  if (SCRIPT.test(name)) ready(name);
  const list = replays.records(raw, cut || !meta.end);
  const t = tape(list, meta), e = meta.entry;
  const people = e?.mode && e.mode !== 'DM' && e.teamMode !== false
    ? maxPeople(list, typeof e.map === 'string' ? e.map.trim().slice(0, 40) : '') : 0;
  return { meta, tape: t, people };
}

// The tape's numeric data is stored in dedicated typed arrays. Transfer
// them without cloning another copy into the main process.
function buffers(t, out = new Set()) {
  for (const v of Object.values(t)) {
    if (ArrayBuffer.isView(v)) out.add(v.buffer);
    else if (v && typeof v === 'object' && !Array.isArray(v)) buffers(v, out);
  }
  return out;
}

if (!isMainThread && workerData?.replayBytes) {
  const b = workerData.replayBytes;
  try {
    const result = decode(Buffer.from(b.buffer, b.byteOffset, b.byteLength), name => parentPort.postMessage({ name }));
    parentPort.postMessage({ result }, [...buffers(result.tape)]);
  } catch (e) { parentPort.postMessage({ error: e.message }); }
}

function loadReplay(bytes, ready, log = () => {}) {
  return new Promise((resolve, reject) => {
    const warm = name => {
      try { ready?.(name); }
      catch (err) { log('replay: could not prepare the game in advance', String(err)); }
    };
    // Keep playback available on a runtime that cannot start a worker.
    // Invalid recordings take the normal error path and are never retried.
    let done = false;
    const fallback = err => {
      if (done) return;
      done = true;
      log('replay: worker unavailable', err.message);
      try { resolve(decode(bytes, warm)); } catch (e) { reject(e); }
    };
    let w;
    try { w = new Worker(__filename, { workerData: { replayBytes: bytes } }); }
    catch (e) { fallback(e); return; }
    w.once('error', fallback);
    w.once('exit', () => { if (!done) fallback(new Error('Worker exited before decoding')); });
    w.on('message', data => {
      if (done) return;
      if (data.name) { warm(data.name); return; }
      done = true;
      if (data.result) resolve(data.result);
      else reject(new Error(data.error));
    });
  });
}

module.exports = { loadReplay };
