'use strict';

/**
 * Crash logs (0.2.25, his wish): userData/crash-logs/crash-<date>_<time>.txt (freeze-... for a hang), one text file per crash, the newest
 * KEEP stay. Only on this PC, nothing is sent. Not in the program's own folder: an update empties that one, and the portable
 * .exe unpacks into a new temp folder each time.
 *
 * What gets one: the game page's process, the graphics process or a helper ending by itself; the page or its picture
 * hanging for RECOVER or longer (src/freeze.js tells); an error nobody caught in the client's main process; the main process
 * crashing (its dump is found at the next start).
 *
 * In it: what happened, the versions, the PC (Windows, processor, memory, graphics card + driver, displays), what the crash dump
 * says (error, file + place in it, thread, stack, files of other programs in the process), the session's log.
 * NOT in it: account names, the Windows user and PC name, mail addresses, logins (scrub). The dump itself (Crashpad, a piece of
 * the process's memory: could hold a login) is read here and deleted at once.
 */

const { app, crashReporter, screen } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const KEEP = 30;
const RECOVER = 15000;  // (ms: a page that answers again before that only hung for a moment, its file goes)
const SAME = 10000;     // (ms: what ends within that of the last crash belongs to it, e.g. the page after the graphics process)
const LOG_LINES = 400;
const TEST = process.env.TK_TEST === '1' && !app.isPackaged;

const dir = () => path.join(app.getPath('userData'), TEST ? 'crash-logs-test' : 'crash-logs');
const dumpDir = () => app.getPath('crashDumps');

// ------------------------------------------------------------- the dump (Windows minidump)

const CODES = {
  0xc0000005: 'access violation', 0xc0000006: 'a page of memory could not be read', 0xc000001d: 'illegal instruction', 0xc0000094: 'division by zero',
  0xc00000fd: 'stack overflow', 0xc0000135: 'a file (DLL) is missing', 0xc0000142: 'a file (DLL) failed to start', 0xc0000374: 'heap corruption', 0xc0000409: 'fail fast (the program stopped itself)',
  0x80000003: 'breakpoint (a check in the browser failed)', 0xe0000008: 'out of memory', 0xc0000017: 'out of memory', 0x40010004: 'ended by Windows', 0x0517a7ed: 'no error: ended from outside',
};
const hex = (n) => `0x${n.toString(16)}`;
/** "0xc0000005 (access violation)"; small exit codes stay numbers. */
function codeText(n) {
  const u = Number(n) >>> 0;
  return u < 0x10000 ? String(u) : `${hex(u)}${CODES[u] ? ` (${CODES[u]})` : ''}`;
}

/** A minidump's facts, or null: { code, params, addr, tid, modules, threads: [{ tid, name, ip, stack }] } (x64). */
function readDump(b) {
  if (b.length < 32 || b.readUInt32LE(0) !== 0x504d444d) return null;
  const st = {}, n = b.readUInt32LE(8), at = b.readUInt32LE(12);
  for (let i = 0; i < n; i++) st[b.readUInt32LE(at + i * 12)] = b.readUInt32LE(at + i * 12 + 8);
  const str = (rva) => b.toString('utf16le', rva + 4, rva + 4 + b.readUInt32LE(rva));
  const out = { code: null, params: [], addr: 0n, tid: 0, modules: [], threads: [] };
  if (st[4]) {
    for (let i = 0, c = b.readUInt32LE(st[4]); i < c; i++) {
      const m = st[4] + 4 + i * 108, v = [b.readUInt32LE(m + 32), b.readUInt32LE(m + 36)];
      out.modules.push({ base: b.readBigUInt64LE(m), size: BigInt(b.readUInt32LE(m + 8)), file: str(b.readUInt32LE(m + 20)), version: v.flatMap((x) => [x >>> 16, x & 0xffff]).join('.') });
    }
  }
  const names = new Map();
  if (st[24]) for (let i = 0, c = b.readUInt32LE(st[24]); i < c; i++) { const e = st[24] + 4 + i * 12; try { names.set(b.readUInt32LE(e), str(Number(b.readBigUInt64LE(e + 4)))); } catch { /* no name */ } }
  let ctx = 0;
  if (st[6]) {
    const a = st[6];
    out.tid = b.readUInt32LE(a);
    out.code = b.readUInt32LE(a + 8);
    out.addr = b.readBigUInt64LE(a + 24);
    for (let i = 0, c = Math.min(15, b.readUInt32LE(a + 32)); i < c; i++) out.params.push(b.readBigUInt64LE(a + 40 + i * 8));
    ctx = b.readUInt32LE(a + 164);
  }
  if (st[3]) {
    for (let i = 0, c = b.readUInt32LE(st[3]); i < c; i++) {
      const t = st[3] + 4 + i * 48, tid = b.readUInt32LE(t), from = b.readBigUInt64LE(t + 24), size = b.readUInt32LE(t + 32), rva = b.readUInt32LE(t + 36);
      const x = tid === out.tid && ctx ? ctx : b.readUInt32LE(t + 44); // (the crashed thread: as it was then)
      const th = { tid, name: names.get(tid) || '', ip: 0n, stack: [] };
      try {
        const sp = b.readBigUInt64LE(x + 0x98);
        th.ip = b.readBigUInt64LE(x + 0xf8);
        const skip = sp > from ? Number(sp - from) : 0;
        for (let p = skip; p + 8 <= size; p += 8) th.stack.push(b.readBigUInt64LE(rva + p));
      } catch { /* (no stack in it) */ }
      out.threads.push(th);
    }
  }
  return out;
}

/** The process a dump is of, by its main thread's name. */
function dumpOf(d) {
  const has = (n) => d.threads.some((t) => t.name === n);
  return has('CrBrowserMain') ? 'main' : has('CrRendererMain') ? 'page' : has('CrGpuMain') ? 'graphics' : 'helper';
}

/** The dump as lines. env: exeDir, winDir (which files are whose). */
function dumpLines(d, { exeDir, winDir }) {
  const base = (f) => f.split(/[\\/]/).pop();
  const modOf = (a) => d.modules.find((m) => a >= m.base && a < m.base + m.size);
  const place = (a) => { const m = modOf(a); return m ? `${base(m.file)} +${hex(a - m.base)}` : `${hex(a)} (in no file)`; };
  const out = [];
  const m = modOf(d.addr), p = d.params;
  const how = (d.code === 0xc0000005 || d.code === 0xc0000006) && p.length > 1 ? `, ${p[0] === 1n ? 'writing to' : p[0] === 8n ? 'running' : 'reading'} ${hex(p[1])}` : '';
  out.push(`Error:    ${d.code == null ? 'unknown' : codeText(d.code)}${how}`, `At:       ${place(d.addr)}${m ? ` (version ${m.version})` : ''}`);
  // the crashed thread; the process's main thread too (a hung page ended from outside: that's the one that hung)
  const main = /^Cr(Browser|Renderer|Gpu)Main$/;
  for (const t of [...d.threads.filter((x) => x.tid === d.tid), ...d.threads.filter((x) => x.tid !== d.tid && main.test(x.name))]) {
    out.push('', `Thread ${t.name || t.tid}${t.tid === d.tid ? ' (crashed)' : ''}, what its stack points to (some of it can be old):`, `  ${place(t.ip)}`);
    let last = '', n = 0;
    for (const a of t.stack) {
      const f = modOf(a);
      // (the module's first page = its header: not code)
      if (!f || a - f.base < 0x1000n) continue;
      const line = place(a);
      if (line === last) continue;
      last = line;
      out.push(`  ${line}`);
      if (++n >= 40) break;
    }
  }
  const low = (s) => s.toLowerCase();
  const of = (f) => { const x = low(f); return exeDir && x.startsWith(low(exeDir)) ? 'client' : /\\driverstore\\/.test(x) ? 'driver' : winDir && x.startsWith(low(winDir)) ? 'windows' : 'other'; };
  for (const [k, title] of [['other', 'Files of other programs in this process (overlays, recorders, antivirus ...)'], ['driver', 'Drivers in this process']]) {
    const l = d.modules.filter((x) => of(x.file) === k).map((x) => `  ${base(x.file)} ${x.version}`);
    out.push('', `${title}:`, ...(l.length ? l : ['  none']));
  }
  return out;
}

/** The dumps lying there (path, time), newest first. */
function dumps() {
  const out = [];
  const look = (d, deep) => {
    let l = [];
    try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of l) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (deep) look(f, false); } else if (/\.dmp$/i.test(e.name)) { try { out.push({ f, at: fs.statSync(f).mtimeMs }); } catch { /* gone */ } }
    }
  };
  look(dumpDir(), true);
  return out.sort((a, b) => b.at - a.at);
}
/** Reads and deletes the dumps lying there: [{ of, at, lines }]. */
function takeDumps() {
  const env = { exeDir: path.dirname(process.execPath), winDir: process.env.SystemRoot || 'C:\\Windows' };
  const out = [];
  for (const { f, at } of dumps()) {
    try {
      const d = out.length < 4 ? readDump(fs.readFileSync(f)) : null;
      if (d) out.push({ of: dumpOf(d), at, lines: dumpLines(d, env) });
    } catch (err) { out.push({ of: 'helper', at, lines: [`(not readable: ${err && err.message})`] }); }
    try { fs.rmSync(f, { force: true }); } catch { /* the next start */ }
  }
  return out;
}

// -------------------------------------------------------------------------- the text

/** Nothing about the person: names (accounts), the Windows user and PC name, folders with it, mail addresses, what's behind a link's ? or #. */
function scrub(text, { names = [], user = '', host = '' } = {}) {
  let s = String(text);
  s = s.replace(/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s"'<>|:*?]+(?: [^\\/"'<>|:*?\n]+(?=[\\/]))?/gi, '$1<user>');
  s = s.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<mail>');
  s = s.replace(/(https?:\/\/[^\s?#"')]+)[?#][^\s"')]*/g, '$1');
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hide = (list, as) => {
    const l = [...new Set(list.map((x) => String(x || '').trim()).filter((x) => x.length >= 3))].sort((a, b) => b.length - a.length);
    if (l.length) s = s.replace(new RegExp(`(?<![\\p{L}\\p{N}_])(?:${l.map(esc).join('|')})(?![\\p{L}\\p{N}_])`, 'giu'), as);
  };
  hide(names, '<account>');
  hide([user], '<user>');
  hide([host], '<pc>');
  return s;
}

const p2 = (n) => String(n).padStart(2, '0');
const stamp = (t) => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}-${p2(d.getMinutes())}-${p2(d.getSeconds())}`; };
const gb = (n) => `${(n / 1024 ** 3).toFixed(1)} GB`;
const dur = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`; };
function windowsName() {
  const [maj, , build] = os.release().split('.').map(Number);
  return maj === 10 ? `Windows ${build >= 22000 ? 11 : 10} (build ${build})` : `${os.type()} ${os.release()}`;
}

const H = { log: () => {}, logFile: () => '', names: () => [], game: () => ({}), settings: () => [] };
const startAt = Date.now();
let gpu = null;       // (the graphics cards: asked once after the start)
let memory = '';      // (the processes' memory, every 30 s: after a crash its process is gone from the list)
let quitting = false;

function pcLines() {
  const cpu = os.cpus();
  const out = [`Windows:    ${windowsName()}, ${os.arch()}`, `Processor:  ${cpu.length ? `${cpu[0].model.trim()} (${cpu.length} threads)` : '?'}`, `Memory:     ${gb(os.totalmem())}, ${gb(os.freemem())} free`];
  out.push(...(gpu && gpu.length ? gpu.map((g) => `Graphics:   ${g}`) : ['Graphics:   ?']));
  try { for (const d of screen.getAllDisplays()) out.push(`Display:    ${Math.round(d.size.width * d.scaleFactor)} x ${Math.round(d.size.height * d.scaleFactor)} at ${Math.round(d.scaleFactor * 100)} %, ${Math.round(d.displayFrequency)} Hz`); } catch { /* (before the start is done) */ }
  return out;
}
function clientLine() {
  const how = app.isPackaged ? (process.env.PORTABLE_EXECUTABLE_DIR ? 'portable' : 'installed') : 'source';
  return `${app.getVersion()} (${how}), Electron ${process.versions.electron}, Chromium ${process.versions.chrome}`;
}
async function askGpu() {
  try {
    const i = await app.getGPUInfo('basic');
    gpu = (i.gpuDevice || []).filter((g) => !/Basic Render/i.test(g.deviceString || '')).map((g) => `${g.deviceString || `device ${hex(g.vendorId)}:${hex(g.deviceId)}`}, driver ${g.driverVersion || '?'}`);
  } catch { /* stays "?" */ }
}
function memNow() {
  try { memory = `${app.getAppMetrics().map((m) => `${{ Browser: 'client', Tab: 'page', GPU: 'graphics' }[m.type] || m.name || m.type} ${Math.round(m.memory.workingSetSize / 1024)} MB`).join(', ')} (at ${new Date().toLocaleTimeString('en-GB')})`; } catch { /* the next time */ }
}

/** One crash's whole text. c: { title, at, what: [lines], dumps, last (the session before: its log), wc }; c.was: how things stood at the crash (the page is loaded again 1.5 s later). */
function text(c) {
  if (!c.was) {
    const ask = (f, none) => { try { return (c.last == null && f(c.wc)) || none; } catch { return none; } };
    c.was = { game: ask(H.game, {}), settings: ask(H.settings, []), memory, pc: pcLines() };
  }
  const logText = c.last != null ? c.last : (() => { try { return fs.readFileSync(H.logFile(), 'utf8'); } catch { return ''; } })();
  const lines = logText.split('\n').map((l) => l.trimEnd()).filter(Boolean);
  // (the session before: its own versions, from its log)
  const said = (re) => { for (let i = lines.length - 1; i >= 0; i--) { const m = re.exec(lines[i]); if (m) return m[1]; } return ''; };
  const g = c.was.game;
  const script = g.script || said(/ patched (?:\(kept\) )?\S*\/(main\.\w+\.js)/);
  const failed = g.patches ? g.patches.filter((p) => !p.ok).map((p) => p.id) : [];
  const set = c.was.settings;
  const head = [
    `Goku's Tanki Tweaks: ${c.title}`,
    '',
    `Time:       ${new Date(c.at).toString().replace(/ \(.*/, '')}`,
    `Client:     ${(c.last != null && said(/Z {2}client: (.*)/)) || clientLine()}`,
    `Game:       ${[script || 'script not loaded', g.info].filter(Boolean).join(', ')}`,
    ...(g.patches && g.patches.length ? [`Patches:    ${g.patches.length - failed.length} of ${g.patches.length} active${failed.length ? `, not: ${failed.join(', ')}` : ''}`] : []),
    ...(g.where ? [`Where:      ${g.where}`] : []),
    ...(c.last != null ? [] : [`Running:    ${dur(c.at - startAt)}`, ...(c.was.memory ? [`Used:       ${c.was.memory}`] : [])]),
    ...(set.length ? [`Changed:    ${set.join(', ')}`] : []),
    '',
    ...c.was.pc,
    '',
    'This file stays on this PC. It holds no account names, logins, Windows user or PC name.',
    '',
    '================ What happened ================',
    ...c.what,
  ];
  for (const d of c.dumps) head.push('', `================ Crash dump (${{ main: 'the client itself', page: 'the game page', graphics: 'the graphics process', helper: 'a helper process' }[d.of]}) ================`, ...d.lines);
  head.push('', `================ Log of the session${lines.length > LOG_LINES ? `, last ${LOG_LINES} lines` : ''} ================`, ...lines.slice(-LOG_LINES).map((l) => l.slice(0, 2500)));
  let user = '';
  try { user = os.userInfo().username; } catch { /* none */ }
  let names = [];
  try { names = H.names(); } catch { /* none */ }
  return `${scrub(head.join('\n'), { names, user, host: os.hostname() })}\n`;
}

/** Writes (again) a crash's file; a new one: the oldest go. */
function write(c) {
  try {
    if (!c.file) {
      fs.mkdirSync(dir(), { recursive: true });
      const base = path.join(dir(), `${c.kind}-${stamp(c.at)}`);
      c.file = `${base}.txt`;
      for (let i = 2; fs.existsSync(c.file) && i < 100; i++) c.file = `${base}_${i}.txt`;
      fs.writeFileSync(c.file, text(c));
      const old = list();
      for (const f of old.slice(KEEP)) fs.rmSync(path.join(dir(), f), { force: true });
      H.log(`crash log written: ${path.basename(c.file)}`);
    } else fs.writeFileSync(c.file, text(c));
  } catch (err) { H.log('crash log not written:', String(err && err.message || err)); }
}
/** The files there, newest first. */
function list() {
  try { return fs.readdirSync(dir()).filter((f) => /^(crash|freeze)-.*\.txt$/.test(f)).sort((a, b) => b.replace(/^\w+-/, '').localeCompare(a.replace(/^\w+-/, ''))); } catch { return []; }
}

// ------------------------------------------------------------------------ what happens

let last = null;           // the last crash (not a freeze)
const hangs = new Map();   // webContents id + what -> its freeze
const now = () => new Date().toISOString().slice(11, 19);

/** The dump comes with the crash, at times a moment later: the file is there at once, and again with the dump. */
async function withDump(c, wait = 10) {
  for (let i = 0; i < wait; i++) {
    const d = takeDumps();
    if (d.length) { c.dumps.push(...d); write(c); return; }
    await new Promise((ok) => setTimeout(ok, 250));
  }
}

/** A process of the client ended. type: 'page' | Electron's child process type ('GPU', 'Utility' ...); d: Electron's details; wc: the page's id. */
function gone(type, d, wc = null) {
  if (quitting || !d || d.reason === 'clean-exit') return null;
  // (helpers come and go: only a real crash; a page or the graphics process: whatever ended it)
  if (type !== 'page' && type !== 'GPU' && !/^(crashed|oom|launch-failed|integrity-failure|abnormal-exit)$/.test(d.reason)) return null;
  const who = type === 'page' ? 'The game page\'s process' : type === 'GPU' ? 'The graphics process' : `A helper process (${d.name || d.serviceName || type})`;
  const line = `${now()} UTC  ${who} ended: ${d.reason === 'oom' ? 'out of memory' : d.reason}, exit code ${codeText(d.exitCode)}`;
  // (a hung page ended with F5 or by the player: the end of that freeze)
  const h = type === 'page' && hangs.get(`${wc} page`);
  if (h) {
    hangs.delete(`${wc} page`);
    h.what.push(line);
    write(h);
    withDump(h);
    return h;
  }
  const t = Date.now();
  if (last && t - last.at < SAME) { last.what.push(line); write(last); withDump(last); return last; }
  last = { kind: 'crash', title: type === 'page' ? 'the game crashed' : type === 'GPU' ? 'the graphics process crashed' : 'a helper process crashed', at: t, what: [line], dumps: [], wc };
  write(last);
  withDump(last);
  return last;
}

/** From freeze.js. what: 'page' (no answer) | 'picture' (no frame); ev: 'start' | 'more' | 'end'; d: { text, ms }. */
function freeze(wc, what, ev, d = {}) {
  const key = `${wc} ${what}`;
  let c = hangs.get(key);
  if (ev === 'start') {
    c = { kind: 'freeze', title: what === 'page' ? 'the game froze' : 'the picture froze (the game went on behind it)', at: Date.now(), what: [], dumps: [], wc };
    hangs.set(key, c);
  }
  if (!c) return;
  c.what.push(`${now()} UTC  ${d.text}`);
  if (ev !== 'end') { write(c); return; }
  hangs.delete(key);
  if (d.ms >= RECOVER) { write(c); return; }
  try { if (c.file) { fs.rmSync(c.file, { force: true }); H.log(`crash log removed: it was over after ${(d.ms / 1000).toFixed(1)} s`); } } catch { /* stays */ }
}

/** F5 on a page that doesn't answer (its process is ended next): part of its freeze, or one of its own when it hadn't been told yet. */
function f5(wc) {
  freeze(wc, 'page', hangs.has(`${wc} page`) ? 'more' : 'start', { text: 'F5 while the page gave no answer: its process is ended, the game is loaded again' });
}

/** An error nobody caught in the main process (Electron's own message box still comes). */
let errors = 0;
function mainError(err) {
  if (++errors > 5) return;
  write({ kind: 'crash', title: 'an error in the client', at: Date.now(), what: [`${now()} UTC  An error nobody caught in the client's main process:`, String((err && err.stack) || err)], dumps: [], wc: null });
}

/** Before Electron is ready: dumps are written from now on (kept here, never uploaded). */
function early() {
  try {
    if (TEST) app.setPath('crashDumps', path.join(app.getPath('userData'), 'Crashpad-test'));
    crashReporter.start({ uploadToServer: false, compress: false });
  } catch (err) { H.log('crash dumps not available:', String(err && err.message || err)); }
  process.on('uncaughtExceptionMonitor', mainError);
  // (a promise nobody looked after: only a warning in a console nobody sees; into the log, the first few)
  let lost = 0;
  process.on('unhandledRejection', (err) => { if (++lost <= 20) H.log('main process, promise:', String((err && err.stack) || err).split('\n').slice(0, 4).join(' | ')); });
  app.on('before-quit', () => { quitting = true; });
  // (Windows shutting down or logging off ends the processes)
  app.on('browser-window-created', (_e, w) => w.on('session-end', () => { quitting = true; }));
}

/** Once the client is ready, BEFORE its log is started anew: a dump left over = the client itself crashed last time. */
function start(hooks) {
  Object.assign(H, hooks);
  let before = '';
  const left = dumps();
  if (left.length) { try { before = fs.readFileSync(H.logFile(), 'utf8'); } catch { /* none */ } }
  const found = left.length ? takeDumps() : [];
  askGpu().then(() => {
    // (only a page's or a helper's: from closing the client, nobody saw that)
    if (!found.some((d) => d.of === 'main')) return;
    write({ kind: 'crash', title: 'the client crashed', at: found.find((d) => d.of === 'main').at, what: ['The client itself ended by a crash (found at the next start).'], dumps: found, last: before, wc: null });
  });
  setTimeout(memNow, 10000);
  const t = setInterval(memNow, 30000);
  if (t.unref) t.unref();
}

module.exports = { early, start, gone, freeze, f5, mainError, list, dir, clientLine, scrub, readDump, dumpLines, dumpOf, codeText };
