/*
 * Freezes (0.2.25, his report: "joined a battle, pressed Tab while spawning, the whole picture frozen, couldn't even F5;
 * happened quite a few times"). Nothing of it was in the log: a hung page throws no error, and Electron's own "unresponsive"
 * comes late and only says that. So every page is asked every 2 s (tk:ping -> tk:pong, src/page/016-alive.js):
 *  - no answer for 4 s = the page's script hangs: logged with what it's running, asked 3 times (the same place each time =
 *    an endless loop there; collectJavaScriptCallStack needs the page's Document-Policy header: stackHeader)
 *  - it answers, but the window is in front and no frame was drawn for 4 s = the picture hangs, not the script (graphics)
 *  - the client's own process stood still (its timer came late): said too
 * F5 on a hung page: frozen() says so, main.js ends the page's process (a reload waits for the page) and it's loaded again.
 */
const EVERY = 2000, LIMIT = 4000;
const STACK_POLICY = 'include-js-call-stacks-in-crash-reports';
const watched = new Map(); // webContents id -> state

/** A call stack on one line: the first `most` places, files by their name. */
function stackLine(s, most = 12) {
  return String(s).split('\n').map((l) => l.trim().replace(/^at /, '').replace(/\(?(?:https?|file|node|chrome-extension):[^\s)]*\/([^/\s)]+?)\)?$/, '$1')).filter(Boolean).slice(0, most).join(' < ').slice(0, 1500);
}

/** The game page's response gets the policy that lets its call stack be read while it hangs. One listener per session. */
const sessions = new WeakSet();
function stackHeader(ses) {
  if (sessions.has(ses)) return;
  sessions.add(ses);
  ses.webRequest.onHeadersReceived({ urls: ['https://tankionline.com/play*', 'https://*.tankionline.com/play*'] }, (d, done) => {
    if (d.resourceType !== 'mainFrame') { done({}); return; }
    const h = { ...(d.responseHeaders || {}) };
    const key = Object.keys(h).find((k) => k.toLowerCase() === 'document-policy') || 'Document-Policy';
    h[key] = [[...[].concat(h[key] || []), STACK_POLICY].join(', ')];
    done({ responseHeaders: h });
  });
}

/** opts: log, win (its window), now (tests), on(id, 'page' | 'picture', 'start' | 'more' | 'end', { text, ms }) (crash.js: the freeze's own file). */
function watch(contents, { log, win, now = Date.now, on = () => {} }) {
  const tell = (what, ev, text, ms, full) => { log(text); try { on(contents.id, what, ev, { text: full || text, ms }); } catch (err) { log('freeze log:', String(err)); } };
  const s = { asked: 0, n: 0, alive: false, hungAt: 0, drawAt: 0, still: false, tickAt: now(), where: '', was: '', info: '', stacks: 0 };
  watched.set(contents.id, s);
  const reset = () => { s.was = s.where || s.was; s.asked = 0; s.alive = false; s.hungAt = 0; s.drawAt = 0; s.still = false; s.where = ''; };
  const front = () => !win.isDestroyed() && win.isFocused() && !win.isMinimized();
  const stack = async () => {
    for (let i = 0; i < 3 && s.hungAt; i++) {
      let t = null;
      const got = await Promise.race([
        Promise.resolve().then(() => contents.mainFrame.collectJavaScriptCallStack()).catch((e) => `(not readable: ${e && e.message})`),
        new Promise((ok) => { t = setTimeout(() => ok(null), 3000); }),
      ]);
      clearTimeout(t);
      if (!s.hungAt || contents.isDestroyed()) return;
      const none = 'no script (the browser itself: layout, graphics ...)';
      tell('page', 'more', `page frozen, running: ${got ? stackLine(got) : none}`, 0, `It was running: ${got ? String(got).slice(0, 6000) : none}`);
      await new Promise((ok) => setTimeout(ok, 1500));
    }
  };
  const tick = () => {
    if (contents.isDestroyed()) { clearInterval(timer); watched.delete(contents.id); return; }
    const t = now(), gap = t - s.tickAt;
    s.tickAt = t;
    // (this process stood still itself, or the PC slept: nothing to say about the page from that time)
    if (gap > EVERY + 2500) {
      if (gap < 60000) log(`the client's own process stood still for ${(gap / 1000 - EVERY / 1000).toFixed(1)} s`);
      s.asked = 0;
      s.drawAt = t;
    }
    // (a developer console open may hold the script on purpose)
    if (!s.alive || contents.isDevToolsOpened()) { s.asked = 0; return; }
    if (s.asked) {
      if (!s.hungAt && t - s.asked >= LIMIT) {
        s.hungAt = s.asked;
        tell('page', 'start', `page frozen: no answer for ${((t - s.asked) / 1000).toFixed(0)} s (${front() ? 'window in front' : 'window in the background'}${s.where ? `, ${s.where}` : ''})`);
        stack();
      }
      return;
    }
    s.asked = t;
    contents.send('tk:ping', ++s.n);
  };
  const timer = setInterval(tick, EVERY);
  if (timer.unref) timer.unref();
  contents.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) reset(); });
  contents.on('render-process-gone', reset);
  s.pong = (m) => {
    const t = now();
    s.alive = true;
    if (!m || m.n !== s.n || !s.asked) return; // (n 0: the page says it's there)
    s.asked = 0;
    s.where = m.battle ? 'in a battle' : 'in the lobby';
    if (typeof m.info === 'string' && /^[\w .:]{1,60}$/.test(m.info)) s.info = m.info;
    if (s.hungAt) { tell('page', 'end', `page answers again after ${((t - s.hungAt) / 1000).toFixed(1)} s`, t - s.hungAt); s.hungAt = 0; s.drawAt = t; }
    // (m.drew: a frame was drawn since the last time it was asked)
    if (m.drew || !front() || !m.visible) {
      if (s.still) tell('picture', 'end', m.drew ? `the picture moves again after ${((t - s.drawAt) / 1000).toFixed(1)} s` : 'the window went to the background, the picture still frozen', m.drew ? t - s.drawAt : 1e9);
      s.drawAt = t;
      s.still = false;
    } else if (!s.still && t - s.drawAt >= LIMIT) {
      s.still = true;
      tell('picture', 'start', `picture frozen: no frame drawn for ${((t - s.drawAt) / 1000).toFixed(0)} s, the page's script runs on (${s.where})`);
    }
  };
  return s;
}

const pong = (id, m) => { const s = watched.get(id); if (s) s.pong(m); };
/** The page hasn't answered for a while (F5: a plain reload would wait for it). */
const frozen = (id, now = Date.now) => { const s = watched.get(id); return !!s && (!!s.hungAt || (!!s.asked && now() - s.asked > 2500)); };

/** Where the page was and the game's own version line (crash logs). */
const info = (id) => { const s = watched.get(id); return s ? { where: s.where || s.was, info: s.info } : {}; };

module.exports = { watch, pong, frozen, info, stackHeader, stackLine };
