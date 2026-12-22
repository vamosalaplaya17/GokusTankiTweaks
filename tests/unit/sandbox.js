/*
 * Runs a main-process file (src/main.js, accounts.js, updater.js) without Electron and without the game: a fake
 * `electron` (temp folders, no windows, a recording ipcMain, a reversible safeStorage), timers that only run when the
 * test flushes them, and any other module swapped by name. Nothing touches the real data folder.
 *
 *   const s = load('src/main.js', { expose: ['exportCode', ...], stubs: { './spotify': {...} } });
 *   s.fns.exportCode(...); await s.invoke('tk:prof-new', s.page(1), game); s.send('tk:vault-get', s.page(1)); s.flush();
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('module');

const ROOT = path.join(__dirname, '..', '..');

/** A thing that takes any property / call and gives itself back (Menu, shell, nativeImage ... nobody here needs). */
function noop() {
  const p = new Proxy(function () {}, {
    get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => '' : p),
    apply: () => p,
    construct: () => p,
  });
  return p;
}

function fakeElectron(dir, opts) {
  const paths = { appData: path.join(dir, 'appData'), userData: path.join(dir, 'userData'), temp: path.join(dir, 'temp') };
  for (const d of Object.values(paths)) fs.mkdirSync(d, { recursive: true });
  const on = {}, handle = {};
  const appOn = {}; // (app.on: name -> listeners, run by s.app(name, ...args))
  let clip = '';
  const sent = []; // (wc.send calls: [wc id, channel, data])
  return {
    sent,
    ipc: { on, handle },
    appOn,
    clipboard: () => clip,
    electron: new Proxy({
      app: new Proxy({
        getPath: (n) => paths[n] || paths.temp,
        setPath: (n, v) => { paths[n] = v; fs.mkdirSync(v, { recursive: true }); },
        getVersion: () => opts.version || require(path.join(ROOT, 'package.json')).version,
        isPackaged: !!opts.packaged,
        whenReady: () => new Promise(() => {}), // (never: no windows)
        requestSingleInstanceLock: () => true,
        on: (n, f) => { (appOn[n] = appOn[n] || []).push(f); }, once() {}, quit() {}, exit() {}, setAppUserModelId() {},
        commandLine: { appendSwitch() {}, hasSwitch: () => false, getSwitchValue: () => '' },
      }, { get: (t, k) => (k in t ? t[k] : noop()) }),
      BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null, getFocusedWindow: () => null },
      ipcMain: { on: (n, f) => { on[n] = f; }, once: (n, f) => { on[n] = f; }, handle: (n, f) => { handle[n] = f; }, removeHandler: (n) => { delete handle[n]; }, removeAllListeners() {} },
      clipboard: { writeText: (t) => { clip = String(t); }, readText: () => clip },
      // (reversible, like DPAPI only for this "user": what's written must not contain the plain text)
      safeStorage: {
        isEncryptionAvailable: () => opts.encryption !== false,
        encryptString: (s) => Buffer.from('ENC1' + Buffer.from(String(s), 'utf8').toString('hex')),
        decryptString: (b) => { const t = Buffer.from(b).toString(); if (!t.startsWith('ENC1')) throw new Error('not ours'); return Buffer.from(t.slice(4), 'hex').toString('utf8'); },
      },
      // (more parts for one test: shell (openExternal), ...)
      ...(opts.electron || {}),
    }, { get: (t, k) => (k in t ? t[k] : noop()) }),
    paths,
  };
}

/**
 * Loads `file` (repo path) as a CommonJS module in its own function scope. opts: expose (top-level names to hand
 * back, consts included), stubs ({ request: exports } instead of the real module), env (process.env additions),
 * packaged, version, encryption, fake (an earlier load's fake electron, to share ipcMain / folders), dir, globals
 * ({ fetch, AbortSignal ... } seen by the file instead of the real ones), electron ({ shell, ... } added to the fake
 * electron), timeScale (real timers instead of flush(), every delay divided by it: a 2.5 s wait takes 25 ms at 100;
 * all of them cleared by cleanup()).
 */
function load(file, opts = {}) {
  const dir = opts.dir || fs.mkdtempSync(path.join(os.tmpdir(), 'tk-unit-'));
  const fake = opts.fake || fakeElectron(dir, opts);
  const timers = [];
  const live = new Set(); // (timeScale: the real timers running, cleared by cleanup)
  let timer, clear;
  if (opts.timeScale) {
    const k = opts.timeScale;
    timer = (fn, ms, repeat) => {
      const h = (repeat ? setInterval : setTimeout)(() => { if (!repeat) live.delete(h); fn(); }, Math.max(0, (ms || 0) / k));
      live.add(h);
      return h;
    };
    clear = (h) => { if (h) { clearTimeout(h); clearInterval(h); live.delete(h); } };
  } else {
    timer = (fn, ms, repeat) => { const t = { fn, ms, repeat, off: false, unref() { return t; }, ref() { return t; }, hasRef: () => false }; timers.push(t); return t; };
    clear = (t) => { if (t) t.off = true; };
  }
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^TK_/.test(k))), ...(opts.env || {}) };
  const proc = new Proxy(process, { get: (t, k) => (k === 'defaultApp' ? opts.defaultApp : k === 'env' ? env : k === 'stdout' ? opts.stdout : k === 'on' || k === 'once' || k === 'exit' ? () => {} : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
  const abs = path.join(ROOT, file);
  const realRequire = createRequire(abs);
  const req = (r) => {
    if (r === 'electron') return fake.electron;
    if (opts.stubs && r in opts.stubs) return opts.stubs[r];
    // (the client's own files: through this sandbox too, with the same fake electron)
    if (/^\.\.?\//.test(r) && /\.js$|^\.\/\w+$/.test(r) && !/package\.json$/.test(r)) {
      const sub = path.relative(ROOT, realRequire.resolve(r)).replace(/\\/g, '/');
      if (sub.startsWith('src/') && sub !== 'src/patcher.js') return load(sub, { ...opts, expose: [], stubs: opts.stubs, fake, dir }).exports;
    }
    return realRequire(r);
  };
  const src = fs.readFileSync(abs, 'utf8').replace(/^#!.*/, '');
  const names = opts.expose || [];
  const body = `${src}\n;return {${names.map((n) => `${n}: typeof ${n} === 'undefined' ? undefined : ${n}`).join(',')}};`;
  const fn = vm.compileFunction(body, ['require', 'module', 'exports', '__dirname', '__filename', 'process', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'setImmediate', 'console', ...Object.keys(opts.globals || {})], { filename: abs });
  const mod = { exports: {} };
  // (the client's console lines go to s.logs, not the test output)
  const logs = [];
  const quiet = { ...console, log: (...a) => logs.push(a.join(' ')), info: (...a) => logs.push(a.join(' ')), warn: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push(a.join(' ')) };
  const fns = fn(req, mod, mod.exports, path.dirname(abs), abs, proc, (f, ms) => timer(f, ms, false), (f, ms) => timer(f, ms, true), clear, clear, (f) => timer(f, 0, false), quiet, ...Object.values(opts.globals || {}));

  let nextId = 1;
  return {
    fns,
    logs,
    exports: mod.exports,
    fake,
    dir,
    paths: fake.paths,
    ipc: fake.ipc,
    /** A game page's IPC event (webContents id `id`; url: another site to check the "only the game" lock). */
    page(id = nextId++, url = 'https://tankionline.com/play/') {
      const listeners = {};
      const sender = { id, isDestroyed: () => false, send: (ch, data) => fake.sent.push([id, ch, data]), getURL: () => url,
        once: (n, f) => { listeners[n] = f; }, on: (n, f) => { listeners[n] = f; }, destroy: () => listeners.destroyed && listeners.destroyed() };
      return { sender, senderFrame: { url }, returnValue: undefined };
    },
    /** An event of Electron's app (browser-window-focus ...). */
    app(name, ...args) { for (const f of fake.appOn[name] || []) f(...args); },
    /** ipcMain.on (sync): the returnValue. */
    send(ch, event, ...args) {
      const f = fake.ipc.on[ch];
      if (!f) throw new Error(`no ipcMain.on('${ch}')`);
      event.returnValue = undefined;
      f(event, ...args);
      return event.returnValue;
    },
    /** ipcMain.handle (async): its answer. */
    invoke(ch, event, ...args) {
      const f = fake.ipc.handle[ch];
      if (!f) throw new Error(`no ipcMain.handle('${ch}')`);
      return Promise.resolve(f(event, ...args));
    },
    /** Runs the timers due (one-shot ones once; intervals once per call). */
    flush() {
      for (const t of timers.splice(0)) { if (!t.off) { t.fn(); if (t.repeat) timers.push(t); } }
    },
    read: (name) => { try { return JSON.parse(fs.readFileSync(path.join(fake.paths.userData, name), 'utf8')); } catch (e) { return null; } },
    readText: (name) => { try { return fs.readFileSync(path.join(fake.paths.userData, name), 'utf8'); } catch (e) { return ''; } },
    cleanup: () => { for (const h of live) { clearTimeout(h); clearInterval(h); } live.clear(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* busy */ } },
  };
}

module.exports = { load, ROOT };
