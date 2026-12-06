// ----------------------------------------------------------------- updates
/*
 * Updates of the client itself (main.js / updater.js does the work; 0.2.3): the F8 home page's last line (version,
 * Check for updates / Update / Restart now) and a notice in the lobby when a new version is there (not in a battle;
 * Update / Later / Skip this version). The state comes from main.js (tk:update).
 */
const RELEASES = 'https://github.com/vamosalaplaya17/GokusTankiTweaks/releases';
let upd = (() => { try { return ipcRenderer.sendSync('tk:update-state'); } catch (e) { return null; } })() || { status: 'idle' };
let updLineEl = null;
const updLater = new Set(); // (versions you said "Later" to: not shown again until the next start)
const UPD_PAUSED = 'Updates aren’t public right now. The client keeps checking and offers the next version once they are.';
function updateLine() {
  const s = upd, v = `Version ${VERSION}`;
  const btn = (label, fn, disabled = false) => {
    const b = h('button', {}, label);
    b.disabled = disabled;
    b.addEventListener('click', (e) => { e.preventDefault(); fn(); });
    return b;
  };
  const check = () => ipcRenderer.invoke('tk:update-check').catch(() => {});
  let text, cls = '', button = null, bar = null, info = '';
  let infEl = null, infTimer = 0;
  // (the i's text shown as on hover, for 4 s or until the pointer leaves the button that asked)
  const infShow = () => {
    if (!infEl) return;
    clearTimeout(infTimer);
    infEl.classList.add('show');
    infTimer = setTimeout(() => infEl.classList.remove('show'), 4000);
  };
  switch (s.status) {
    case 'source': text = v; break; // (run from the source code: no updates here; his choice, no explanation)
    // (the releases not public right now (private repository, no login that sees them): sounds intended, the i says more; 0.2.17, his wording)
    case 'unavailable': text = `${v} · updates paused`; info = UPD_PAUSED;
      // (a real check again (0.2.19, his wish: greyed, nobody could look); it checks by itself every 10 minutes too)
      button = btn('Check for updates', check); break;
    case 'portable': text = v; button = btn('Open releases', () => window.open(RELEASES)); break;
    case 'checking': text = 'Checking for updates…'; button = btn('Check for updates', check, true);
      if (s.paused) info = UPD_PAUSED; break; // (the i stays while it checks again)
    case 'available': text = `Version ${s.version} available${s.skipped ? ' (skipped)' : ''} · you have ${VERSION}`; cls = 'new';
      button = btn('Update', () => { updFollow = true; ipcRenderer.invoke('tk:update-download').catch(() => {}); }); break;
    case 'downloading': text = `Downloading ${s.version}… ${Math.floor(s.percent || 0)}%${updNums(s).filter(Boolean).map((x) => ` · ${x.replace(/<\/?b>/g, '')}`).join('')}`; cls = 'new';
      bar = h('div', { class: 'bar' }, h('i', { style: `width:${Math.max(2, Math.min(100, s.percent || 0))}%` })); break;
    case 'ready': text = `Version ${s.version} is ready: it installs when you restart`; cls = 'new';
      button = btn('Restart now', () => ipcRenderer.invoke('tk:update-install').catch(() => {})); break;
    case 'error': text = `Can't check for updates: ${s.error || 'unknown error'}`; cls = 'warn'; button = btn('Try again', check); break;
    case 'none': text = `${v} · up to date`; button = btn('Check for updates', check); break;
    default: text = v; button = btn('Check for updates', check);
  }
  const t = h('span', { class: `ut ${cls}` }, text);
  if (info) {
    t.classList.add('hasinf');
    infEl = h('span', { class: 'inf', 'data-tip': info }, 'i');
    t.append(infEl);
    if (button) button.addEventListener('pointerleave', () => { clearTimeout(infTimer); infEl.classList.remove('show'); });
  }
  if (bar) t.append(bar);
  // (an update shown or downloaded: the arrow looks again, in case a newer one came out meanwhile; 0.2.10)
  const again = ['available', 'ready'].includes(s.status) ? updRefreshBtn(s) : null;
  updLineEl = h('div', { class: 'upd' }, t, ...(again ? [again] : []), ...(button ? [button] : []));
  return updLineEl;
}
/** The small refresh arrow (F8 line): checks again; spins while it does. */
function updRefreshBtn(s) {
  const b = document.createElement('button');
  b.className = `rf${s.rechecking ? ' spin' : ''}`;
  b.innerHTML = UPD_ICON.load;
  b.disabled = !!s.rechecking;
  b.addEventListener('click', (e) => { e.preventDefault(); ipcRenderer.invoke('tk:update-check').catch(() => {}); });
  return b;
}

/*
 * Feedback (0.2.5; main.js sends it to the Discord webhook): a page of the F8 menu (the wide button under the four
 * tiles). Bug or Idea, the text (1500), no name (his choice: anyone could type anyone's), a picture the player adds
 * (Ctrl+V of one they took, or a file dropped on the form; shown small with a remove button) and the client's details
 * (ticked, saying what goes along). The draft stays while the menu is closed or another page is open. Keys typed here
 * stay here (the game must not drive the tank while you write in a battle). One a minute: a countdown ring beside
 * Send; Send pressed meanwhile says so.
 */
const fbDraft = { kind: 'bug', text: '', details: true, image: null, bitmap: null }; // image: JPEG bytes; bitmap: for showing it
function fbWhere() {
  try {
    const nav = window.__tkNav, s = lobbyStore();
    if (accInBattle()) {
      const m = nav && nav.matchSnap && s ? nav.matchSnap(s) : null;
      return `in a battle${m && m.mode ? ` (${m.mode})` : ''}`;
    }
  } catch (e) { /* by the screen then */ }
  const seen = (sel) => { const el = document.querySelector(sel); return !!el && el.getClientRects().length > 0; };
  if (seen('.SettingsComponentStyle-scrollingMenu')) return 'settings';
  if (seen('.GarageCommonStyle-garageContainer')) return 'garage';
  if (seen('.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick')) return 'battle list';
  if (seen(`.${MS}playButtonContainer`)) return 'main menu';
  return 'other screen';
}
/**
 * A picture (any format the page can show) as a JPEG of at most 1600 px wide: { bytes, bitmap } or an error text.
 * The bitmap is for showing it: drawn on a canvas, since the game page's security rules block such pictures in <img>.
 */
async function fbPicture(blob) {
  if (!blob || !/^image\//.test(blob.type || '')) return 'Not a picture';
  if (blob.size > 25 * 1024 * 1024) return 'Picture too big';
  try {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 1600 / bmp.width);
    const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const jpg = await c.convertToBlob({ type: 'image/jpeg', quality: 0.84 });
    if (jpg.size > 4 * 1024 * 1024) return 'Picture too big';
    return { bytes: new Uint8Array(await jpg.arrayBuffer()), bitmap: c.transferToImageBitmap() };
  } catch (e) {
    return 'Can\'t read that picture';
  }
}
/** The bitmap drawn into a new canvas of at most w x h (its proportions kept). */
function fbCanvas(bitmap, w, hgt) {
  const k = Math.min(w / bitmap.width, hgt / bitmap.height, 1);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bitmap.width * k));
  c.height = Math.max(1, Math.round(bitmap.height * k));
  c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
  return c;
}
/** The big view of the picture beside the menu (right of it, or left without room); closes on a click or Esc. */
function fbPreviewToggle(bitmap) {
  const old = root && root.querySelector('.fbprev');
  if (old || !bitmap || !panel) { fbPreviewClose(); return; }
  const pr = panel.getBoundingClientRect();
  const roomR = innerWidth - pr.right - 24, roomL = pr.left - 24;
  const w = Math.min(560, Math.max(roomR, roomL)), hgt = Math.min(innerHeight * 0.7, 420);
  if (w < 160) return;
  const c = fbCanvas(bitmap, w, hgt);
  const el = h('div', { class: 'fbprev' }, c);
  el.style.top = `${Math.round(Math.max(12, pr.top))}px`;
  el.style.left = `${Math.round(roomR >= roomL ? pr.right + 12 : pr.left - 12 - c.width - 12)}px`;
  el.addEventListener('click', (e) => { e.preventDefault(); fbPreviewClose(); });
  root.append(el);
  hud._fbPrevKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fbPreviewClose(); } };
  window.addEventListener('keydown', hud._fbPrevKey, true);
}
function fbPreviewClose() {
  const el = root && root.querySelector('.fbprev');
  if (el) el.remove();
  if (hud._fbPrevKey) { window.removeEventListener('keydown', hud._fbPrevKey, true); hud._fbPrevKey = null; }
}
function feedbackForm() {
  const d = fbDraft;
  fbPreviewClose();
  const stopKeys = (el) => { for (const t of ['keydown', 'keyup', 'keypress']) el.addEventListener(t, (e) => e.stopPropagation()); return el; };
  const kinds = h('div', { class: 'kinds' });
  const area = stopKeys(h('textarea', { maxlength: '1500', spellcheck: 'true' }));
  const setKind = (k) => {
    d.kind = k;
    for (const b of kinds.children) b.classList.toggle('on', b.dataset.k === k);
    area.placeholder = k === 'idea' ? 'What would you like to see?' : 'What happened? What did you do just before?';
  };
  for (const [k, label] of [['bug', 'Bug'], ['idea', 'Idea']]) {
    const b = h('button', {}, label);
    b.dataset.k = k;
    b.addEventListener('click', (e) => { e.preventDefault(); setKind(k); });
    kinds.append(b);
  }
  area.value = d.text;
  const count = h('div', { class: 'count' }, `${d.text.length} / 1500`);
  area.addEventListener('input', () => { d.text = area.value; count.textContent = `${area.value.length} / 1500`; });
  const tick = (key, label, small) => {
    const box = h('input', { type: 'checkbox' });
    box.checked = !!d[key];
    box.addEventListener('change', () => { d[key] = box.checked; });
    return h('label', { class: 'tick' }, box, h('span', {}, label, small ? h('small', {}, small) : ''));
  };
  const send = h('button', { class: 'send' }, 'Send');
  // messages: a small bubble over Send, gone after a moment or on a click (0.2.5, his wish: was a line beside Send)
  const tip = h('div', { class: 'fbtip' });
  let tipTimer = 0;
  const say = (text, cls = '') => {
    clearTimeout(tipTimer);
    tip.textContent = text;
    tip.className = `fbtip ${cls}`;
    if (!text) return;
    requestAnimationFrame(() => tip.classList.add('on'));
    if (cls !== 'busy') tipTimer = setTimeout(() => tip.classList.remove('on'), 2600);
  };
  tip.addEventListener('click', (e) => { e.preventDefault(); clearTimeout(tipTimer); tip.classList.remove('on'); });
  // the picture: the box is clicked first (then Ctrl+V goes to it), or a file is dropped on the form
  const drop = h('div', { class: 'drop', tabindex: '0' });
  const showPic = () => {
    drop.textContent = '';
    if (!d.image) { drop.append(h('span', { class: 'drophint' })); return; }
    const thumb = fbCanvas(d.bitmap, 140, 70);
    thumb.className = 'thumb';
    const rm = h('button', { class: 'rm' }, 'Remove');
    rm.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fbPreviewClose(); d.image = null; d.bitmap = null; showPic(); });
    const big = h('button', { class: 'rm exp' });
    big.append(svg('<path d="M14 4h6v6M20 4l-8 8M10 20H4v-6M4 20l8-8"/>'));
    big.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fbPreviewToggle(d.bitmap); });
    drop.append(thumb, rm, big);
  };
  const hintText = () => { const s = drop.querySelector('.drophint'); if (s) s.textContent = drop.matches(':focus') ? 'Now press Ctrl+V' : 'Picture: click here, then Ctrl+V, or drop a file'; };
  drop.addEventListener('focus', hintText);
  drop.addEventListener('blur', hintText);
  stopKeys(drop);
  const takePic = async (blob) => {
    const r = await fbPicture(blob);
    if (typeof r === 'string') { say(r, 'warn'); return; }
    fbPreviewClose();
    d.image = r.bytes; d.bitmap = r.bitmap;
    showPic();
  };
  showPic();
  hintText();
  // one a minute: a ring like the flag return timer's runs down beside Send; Send pressed meanwhile says so (0.2.5)
  const ring = h('span', { class: 'wait' });
  ring.innerHTML = '<svg viewBox="0 0 20 20"><circle class="trk" cx="10" cy="10" r="8"/><circle class="arc" cx="10" cy="10" r="8" pathLength="100"/></svg><b></b>';
  let waitTimer = 0, waitEnd = 0, dayDone = false;
  const waiting = () => dayDone || Date.now() < waitEnd;
  const waitFor = (secs) => {
    clearInterval(waitTimer);
    if (secs < 0) { dayDone = true; send.classList.add('waiting'); ring.style.display = 'none'; return; }
    waitEnd = Date.now() + secs * 1000;
    const tick = () => {
      const left = Math.max(0, (waitEnd - Date.now()) / 1000);
      if (!ring.isConnected || left <= 0) { clearInterval(waitTimer); ring.style.display = 'none'; send.classList.remove('waiting'); return; }
      ring.style.display = '';
      send.classList.add('waiting');
      ring.querySelector('b').textContent = String(Math.ceil(left));
      ring.querySelector('.arc').setAttribute('stroke-dashoffset', String(100 - (100 * left) / 60));
    };
    tick();
    waitTimer = setInterval(tick, 250);
  };
  ring.style.display = 'none';
  ipcRenderer.invoke('tk:feedback-ready').then((r) => {
    if (!r || !r.ready) { send.disabled = true; say('Not set up in this version', 'warn'); return; }
    waitFor(r.wait || 0);
  }).catch(() => {});
  let busy = false;
  send.addEventListener('click', async (e) => {
    e.preventDefault();
    if (busy) return;
    if (waiting()) { say(dayDone ? '20 sent today: more tomorrow' : 'Wait for the timer to send again', 'warn'); return; }
    if (d.text.trim().length < 3) { say('Write a few words first', 'warn'); area.focus(); return; }
    busy = true;
    send.disabled = true;
    say('Sending…', 'busy');
    try {
      const details = d.details ? { where: fbWhere(), window: `${innerWidth}x${innerHeight}`, screen: `${screen.width}x${screen.height}`, scale: window.devicePixelRatio } : null;
      const r = await ipcRenderer.invoke('tk:feedback-send', { kind: d.kind, text: d.text, image: d.image, details });
      if (r && r.ok) {
        d.text = ''; area.value = ''; count.textContent = '0 / 1500';
        fbPreviewClose(); d.image = null; d.bitmap = null; showPic();
        say('Sent. Thank you!', 'ok');
        waitFor(60);
      } else {
        say((r && r.error) || 'Not sent', 'warn');
        if (r && r.wait) waitFor(r.wait);
      }
    } catch (err) {
      say('Not sent', 'warn');
    }
    busy = false;
    send.disabled = false;
  });
  setKind(d.kind);
  const form = h('div', { class: 'fb' }, kinds, area, count, drop,
    tick('details', 'Add client details', 'Version, patch status, Windows version, screen size and which screen you were on. Never your account.'),
    h('div', { class: 'sendrow' }, send, ring, tip),
    h('div', { class: 'count' }, 'Sent anonymously, with a random number of this install.'));
  // (crash logs (src/crash.js): only once there are any)
  ipcRenderer.invoke('tk:crash-logs').then((n) => {
    if (!n) return;
    const b = h('button', { class: 'logs' }, `Open crash logs (${n})`);
    b.addEventListener('click', (e) => { e.preventDefault(); ipcRenderer.send('tk:crash-open'); });
    form.append(b);
  }).catch(() => {});
  // Ctrl+V into the picture box once it's selected (clicked); elsewhere Ctrl+V pastes as usual. Listened to on the
  // window (a box that can't be typed in gets no paste of its own); gone once the form is gone.
  const onPaste = (e) => {
    if (!form.isConnected) { window.removeEventListener('paste', onPaste, true); return; }
    if (root.activeElement !== drop) return;
    const item = [...((e.clipboardData && e.clipboardData.items) || [])].find((x) => x.kind === 'file' && /^image\//.test(x.type));
    e.preventDefault();
    e.stopPropagation();
    if (item) takePic(item.getAsFile()); else say('No picture copied', 'warn');
  };
  window.addEventListener('paste', onPaste, true);
  // a picture file dragged onto the form
  form.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); drop.classList.add('over'); });
  form.addEventListener('dragleave', (e) => { if (!form.contains(e.relatedTarget)) drop.classList.remove('over'); });
  form.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation();
    drop.classList.remove('over');
    const file = [...((e.dataTransfer && e.dataTransfer.files) || [])].find((x) => /^image\//.test(x.type));
    if (file) takePic(file); else say('Not a picture', 'warn');
  });
  return form;
}
// (a file dropped anywhere else on the game would make the window open it and leave the game: never)
window.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
window.addEventListener('drop', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });

/* The notice in the lobby: a new version (unless skipped or "Later" this start; a check you asked for in F8 shows it
   anyway), then its download and "Restart now". Never over a battle: it waits for the lobby. */
const UPD_CSS = `
[data-tk-update] { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; width: 320px; box-sizing: border-box; padding: 14px 14px 12px;
  border-radius: 12px; overflow: hidden; color: #fff; font: 13px RubikRegular, system-ui, sans-serif;
  background: linear-gradient(160deg, rgba(14,36,50,.97), rgba(6,18,27,.97)); border: 1px solid rgba(255,255,255,.1);
  box-shadow: 0 14px 40px rgba(0,0,0,.6), 0 0 0 1px rgba(0,0,0,.3);
  opacity: 0; transform: translateX(24px); transition: opacity .22s ease, transform .22s ease; }
[data-tk-update].in { opacity: 1; transform: none; }
[data-tk-update]::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 2px; background: linear-gradient(90deg, #76ff33, #2ea8ff); }
[data-tk-update].warn::before { background: #ffb020; }
[data-tk-update] .row { display: flex; gap: 12px; align-items: flex-start; }
[data-tk-update] .ic { flex: none; width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center;
  background: rgba(118,255,51,.14); color: #76ff33; box-shadow: inset 0 0 0 1px rgba(118,255,51,.35); }
[data-tk-update].warn .ic { background: rgba(255,176,32,.14); color: #ffb020; box-shadow: inset 0 0 0 1px rgba(255,176,32,.35); }
[data-tk-update] .ic svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2.3; stroke-linecap: round; stroke-linejoin: round; }
[data-tk-update] .ic.spin svg { animation: tkUpdSpin 1s linear infinite; }
@keyframes tkUpdSpin { to { transform: rotate(360deg); } }
[data-tk-update] .tx { flex: 1; min-width: 0; padding-top: 1px; }
[data-tk-update] .t { font-weight: 700; font-size: 14px; }
[data-tk-update] .s { margin-top: 3px; color: rgba(191,213,255,.78); font-size: 12px; line-height: 1.4; }
[data-tk-update] .s b { color: #fff; font-weight: 600; }
[data-tk-update] .s a { color: #76ff33; cursor: pointer; text-decoration: none; }
[data-tk-update] .s a:hover { text-decoration: underline; }
[data-tk-update] .x { flex: none; margin: -4px -4px 0 0; width: 24px; height: 24px; border: 0; border-radius: 6px; background: transparent;
  color: rgba(255,255,255,.45); font-size: 16px; line-height: 1; cursor: pointer; }
[data-tk-update] .x:hover { color: #fff; background: rgba(255,255,255,.08); }
[data-tk-update] .rf { flex: none; margin: -4px 0 0 0; width: 24px; height: 24px; padding: 4px; border: 0; border-radius: 6px; background: transparent;
  color: rgba(255,255,255,.45); cursor: pointer; display: grid; place-items: center; }
[data-tk-update] .rf:hover { color: #fff; background: rgba(255,255,255,.08); }
[data-tk-update] .rf:disabled { cursor: default; color: rgba(255,255,255,.75); background: transparent; }
[data-tk-update] .rf svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
[data-tk-update] .rf.spin svg { animation: tkUpdSpin 1s linear infinite; }
[data-tk-update] .rf + .x { margin-left: -8px; }
[data-tk-update] .b { display: flex; gap: 8px; margin-top: 13px; }
[data-tk-update] .b button { flex: 1; font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; padding: 8px 10px; border-radius: 8px; color: #fff;
  background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.16); transition: background .12s, border-color .12s; }
[data-tk-update] .b button:hover { background: rgba(255,255,255,.12); border-color: rgba(255,255,255,.3); }
[data-tk-update] .b button.main { flex: 1.6; color: #08160a; background: #76ff33; border-color: #76ff33; }
[data-tk-update] .b button.main:hover { background: #8dff55; }
[data-tk-update] .skip { display: block; margin: 9px auto 0; padding: 0; border: 0; background: none; font: inherit; font-size: 11px;
  color: rgba(191,213,255,.55); cursor: pointer; }
[data-tk-update] .skip:hover { color: #fff; text-decoration: underline; }
[data-tk-update] .bar { position: relative; height: 6px; border-radius: 3px; background: rgba(255,255,255,.1); margin-top: 12px; overflow: hidden; }
[data-tk-update] .nums { display: flex; justify-content: space-between; margin-top: 6px; font-size: 11.5px; color: rgba(191,213,255,.78); font-variant-numeric: tabular-nums; }
[data-tk-update] .nums b { color: #fff; font-weight: 600; }
[data-tk-update] .bar i { position: absolute; left: 0; top: 0; bottom: 0; border-radius: 3px; background: linear-gradient(90deg, #76ff33, #2ea8ff); transition: width .3s; }`;
// (the notice's icons: download, spinning arrows while it loads, a tick when ready, ! on an error)
const UPD_ICON = {
  get: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/></svg>',
  load: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.35-5.65"/><path d="M20 4v4.5h-4.5"/></svg>',
  done: '<svg viewBox="0 0 24 24"><path d="M5 12.5 10 17.5 19.5 7"/></svg>',
  warn: '<svg viewBox="0 0 24 24"><path d="M12 7v6.5M12 17.2v.3"/></svg>',
};
let updFollow = false; // (you clicked Update: the notice follows the download to "Restart now")
/** The download in numbers: [<b>34.2</b> of 96.4 MB, 5.3 MB/s] ('' each while not known yet). */
function updNums(s) {
  const mb = (b) => (b / 1048576).toFixed(1);
  return [s.total > 0 ? `<b>${mb(s.done || 0)}</b> of ${mb(s.total)} MB` : '', s.speed > 0 ? `${mb(s.speed)} MB/s` : ''];
}
/** The notice slides out the way it came, then goes. */
function updHide(el) {
  if (!el || el._going) return;
  el._going = true;
  el.classList.remove('in');
  setTimeout(() => el.remove(), 230);
}
function updateNotice() {
  const s = upd;
  let el = document.querySelector('[data-tk-update]:not([data-going])');
  if (el && el._going) el = null;
  // (only in the lobby once it's there: no battle running, and the lobby's top bar loaded; an update found during a battle
  // waits for that. The top bar also shows in a battle's settings, but then a battle is running. 0.2.5)
  const inLobby = !accInBattle() && !!accFullscreenCell();
  const wanted = inLobby && (
    (s.status === 'available' && (!s.skipped || s.manual) && !updLater.has(s.version))
    || (updFollow && ['downloading', 'ready', 'error'].includes(s.status)));
  if (!wanted) { if (el) updHide(el); return; }
  if (!document.getElementById('tk-update-css')) {
    const st = document.createElement('style'); st.id = 'tk-update-css'; st.textContent = UPD_CSS; document.head.append(st);
  }
  const key = `${s.status}|${s.version}|${s.status === 'downloading' ? `${Math.floor(s.percent || 0)},${updNums(s).join(',')}` : ''}|${s.status === 'error' ? s.error || '' : ''}|${!!s.rechecking}`;
  if (el && el._key === key) return;
  const fresh = !el;
  if (!el) {
    el = document.createElement('div');
    el.setAttribute('data-tk-update', '');
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel']) el.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(el);
  }
  // (the download's progress only moves its bar: the rest stays, so it doesn't flicker)
  if (s.status === 'downloading' && el._state === 'downloading') {
    el._key = key;
    const pct = Math.max(2, Math.min(100, s.percent || 0));
    el.querySelector('.bar i').style.width = `${pct}%`;
    el.querySelector('.pct').textContent = `${Math.floor(s.percent || 0)}%`;
    const [a, b] = updNums(s);
    el.querySelector('.nums').innerHTML = `<span>${a}</span><span>${b}</span>`;
    return;
  }
  el._key = key;
  el._state = s.status;
  const esc = histEsc;
  // (available / ready: a small arrow left of the × looks again for a newer version; it spins while it does. 0.2.10)
  const again = ['available', 'ready'].includes(s.status)
    ? `<button class="rf${s.rechecking ? ' spin' : ''}" data-a="refresh"${s.rechecking ? ' disabled' : ''}>${UPD_ICON.load}</button>` : '';
  const head = (icon, title, sub, x = true, spin = false) => `<div class="row"><div class="ic${spin ? ' spin' : ''}">${UPD_ICON[icon]}</div>`
    + `<div class="tx"><div class="t">${title}</div><div class="s">${sub}</div></div>${again}${x ? '<button class="x" data-a="x">×</button>' : ''}</div>`;
  el.classList.toggle('warn', s.status === 'error');
  if (s.status === 'available') {
    el.innerHTML = head('get', 'Update available', `<b>${esc(VERSION)}</b> → <b>${esc(s.version)}</b> · <a data-a="notes">What's new ↗</a>`)
      + '<div class="b"><button class="main" data-a="update">Update</button><button data-a="later">Later</button></div>'
      + '<button class="skip" data-a="skip">Skip this version</button>';
  } else if (s.status === 'downloading') {
    el.innerHTML = head('load', `Downloading ${esc(s.version)}`, 'You can keep playing · <span class="pct"></span>', false, true)
      + '<div class="bar"><i></i></div><div class="nums"></div>';
    el.querySelector('.bar i').style.width = `${Math.max(2, Math.min(100, s.percent || 0))}%`;
    el.querySelector('.pct').textContent = `${Math.floor(s.percent || 0)}%`;
    const [a, b] = updNums(s);
    el.querySelector('.nums').innerHTML = `<span>${a}</span><span>${b}</span>`;
  } else if (s.status === 'ready') {
    el.innerHTML = head('done', 'Ready to install', `<b>${esc(s.version)}</b> installs when the client restarts`)
      + '<div class="b"><button class="main" data-a="install">Restart now</button><button data-a="close">Later</button></div>';
  } else {
    el.innerHTML = head('warn', 'Update failed', esc(s.error || 'unknown error')) + '<div class="b"><button data-a="close">Close</button></div>';
  }
  if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  el.onclick = (e) => {
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const act = a.getAttribute('data-a');
    if (act === 'notes') window.open(RELEASES);
    else if (act === 'update') { updFollow = true; ipcRenderer.invoke('tk:update-download').catch(() => {}); }
    else if (act === 'later' || (act === 'x' && s.status === 'available')) { updLater.add(s.version); updHide(el); }
    else if (act === 'skip') { updLater.add(s.version); ipcRenderer.invoke('tk:update-skip', s.version).catch(() => {}); updHide(el); }
    else if (act === 'install') ipcRenderer.invoke('tk:update-install').catch(() => {});
    else if (act === 'refresh') ipcRenderer.invoke('tk:update-check').catch(() => {});
    else if (act === 'close' || act === 'x') { updFollow = false; updHide(el); }
  };
}
ipcRenderer.on('tk:update', (_e, s) => {
  try {
    if (!s || typeof s !== 'object') return;
    upd = s;
    if (s.status === 'available' && s.manual) updLater.delete(s.version); // (asked for in F8: shown again)
    if (updLineEl && updLineEl.isConnected) updLineEl.replaceWith(updateLine());
    updateNotice();
  } catch (e) { /* only a notice */ }
});
// (a battle ending / starting: the notice follows)
setInterval(() => { try { updateNotice(); } catch (e) { /* next time */ } }, 2000);
// (the first update check as soon as the lobby is loaded, 0.2.17, his wish (was 15 s after the start): told once per page;
// updater.js checks then if it hasn't yet)
const updLoadedTimer = setInterval(() => {
  try { if (!accInBattle() && accFullscreenCell()) { clearInterval(updLoadedTimer); ipcRenderer.send('tk:update-loaded'); patchNotice(); hookWatch(); } } catch (e) { /* next time */ }
}, 500);
/*
 * After a game update (2026-12-03, his wish: robust against game updates): patches that don't match the new script are
 * said once per game script in the lobby (which ones: F8's footer), not found out from a feature that does nothing.
 */
async function patchNotice() {
  const rep = await ipcRenderer.invoke('tk:patch-report').catch(() => []);
  const failed = (rep || []).filter((p) => !p.ok && !p.skipped && !p.names);
  // (the game names the client looks for, main.js: gone ones = parts of the client that may do nothing now)
  const names = (rep || []).find((p) => p.names && !p.ok);
  const script = rep && rep[0] && rep[0].script;
  if ((!failed.length && !names) || !script) return;
  let seen = '';
  try { seen = localStorage.getItem('tk-patchwarn') || ''; } catch (e) { /* none */ }
  if (seen === script) return;
  try { localStorage.setItem('tk-patchwarn', script); } catch (e) { /* shown again next time */ }
  toast(failed.length
    ? `Game update: ${failed.length} ${failed.length === 1 ? 'feature isn’t' : 'features aren’t'} working right now (F8 shows which)`
    : 'Game update: some parts of the client may not work right now (F8 shows which)', 8000);
}
/*
 * Silent hooks (after update #850): a patch can match a new script and still sit where the game never runs it (the
 * injected APIs once returned '' while their patch said ok). The page learns which __tkHud hooks the game reaches; after
 * a game update, each battle of 2+ minutes logs the hooks that ran with earlier scripts and not yet with this one
 * ("hooks not reached yet ..." in hud-log.txt, when the list changed; some run only in certain modes / screens).
 * Per storage: localStorage tk-hooks { script, seen (earlier scripts), now (this one), logged }.
 */
const HOOK_KEY = 'tk-hooks';
let hookScript = null, hookBattleAt = 0;
function hookState() { try { return JSON.parse(REAL_LS.getItem(HOOK_KEY) || 'null') || {}; } catch (e) { return {}; } }
function hookPut(st) { try { REAL_LS.setItem(HOOK_KEY, JSON.stringify(st)); } catch (e) { /* next time */ } }
async function hookWatch() {
  const rep = await ipcRenderer.invoke('tk:patch-report').catch(() => []);
  const script = rep && rep[0] && rep[0].script;
  if (!script) return;
  const st = hookState();
  if (st.script !== script) hookPut({ script, seen: [...new Set([...(st.seen || []), ...(st.now || [])])], now: [], logged: '' });
  hookScript = script;
  setInterval(hookTick, 5000);
  addEventListener('pagehide', hookSave);
}
function hookSave() {
  const st = hookState();
  if (!hookScript || st.script !== hookScript) return null;
  const now = new Set(st.now || []);
  const before = now.size;
  for (const k of hookRan) now.add(k);
  if (now.size !== before) { st.now = [...now]; hookPut(st); }
  return st;
}
function hookTick() {
  const st = hookSave();
  if (!st) return;
  if (accInBattle()) { if (!hookBattleAt) hookBattleAt = Date.now(); return; }
  if (!hookBattleAt) return;
  const long = Date.now() - hookBattleAt >= 120000;
  hookBattleAt = 0;
  if (!long || !(st.seen || []).length) return;
  const now = new Set(st.now || []);
  const silent = st.seen.filter((k) => !now.has(k) && typeof hud[k] === 'function').sort().join(' ');
  if (silent === (st.logged || '')) return;
  st.logged = silent;
  hookPut(st);
  ipcRenderer.send('tk:log', silent ? `hooks not reached yet on ${hookScript}: ${silent}` : `hooks: all reached again on ${hookScript}`);
}

/*
 * "Downloading assets" bottom right (0.2.14, his wish after a friend's first start on a slow line: menus without their
 * pictures for a while, no sign why). main.js counts the game's open downloads (tk:assets = how many, sent while some
 * take over a second). Not in a battle (its loading screen has its own bar); above the update notice when that shows;
 * goes 0.6 s after the last one is in.
 */
const ASSETS_CSS = `
[data-tk-assets] { position: fixed; right: 18px; bottom: 18px; z-index: 2147483000; display: flex; flex-direction: column;
  box-sizing: border-box; padding: 9px 14px 9px 9px; border-radius: 12px; overflow: hidden; pointer-events: none; color: #fff;
  font: 13px RubikRegular, system-ui, sans-serif; background: linear-gradient(160deg, rgba(14,36,50,.97), rgba(6,18,27,.97));
  border: 1px solid rgba(255,255,255,.1); box-shadow: 0 14px 40px rgba(0,0,0,.6), 0 0 0 1px rgba(0,0,0,.3);
  opacity: 0; transform: translateX(24px); transition: opacity .22s ease, transform .22s ease, bottom .22s ease; }
[data-tk-assets].in { opacity: 1; transform: none; }
[data-tk-assets]::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 2px; background: linear-gradient(90deg, #76ff33, #2ea8ff); }
[data-tk-assets] .ic { flex: none; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center;
  background: rgba(46,168,255,.14); color: #2ea8ff; box-shadow: inset 0 0 0 1px rgba(46,168,255,.35); }
[data-tk-assets] .ic svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2.6; stroke-linecap: round; animation: tkUpdSpin 1s linear infinite; }
[data-tk-assets] .t { font-weight: 700; }
[data-tk-assets] .n { margin-left: 6px; color: rgba(191,213,255,.78); font-size: 12px; font-variant-numeric: tabular-nums; }
[data-tk-assets] .row { display: flex; align-items: center; gap: 10px; }
[data-tk-assets] .i { pointer-events: auto; flex: none; width: 18px; height: 18px; margin-left: 2px; padding: 0; border-radius: 50%; cursor: pointer;
  border: 1px solid rgba(191,213,255,.45); background: transparent; color: rgba(191,213,255,.85); font: italic 700 11px Georgia, serif; line-height: 16px; }
[data-tk-assets] .i:hover, [data-tk-assets].open .i { color: #fff; border-color: #fff; background: rgba(255,255,255,.08); }
[data-tk-assets] .more { max-width: 250px; max-height: 0; overflow: hidden; opacity: 0; font-size: 11.5px; line-height: 1.4; color: rgba(255,255,255,.7);
  transition: max-height .2s ease, opacity .2s ease, margin .2s ease; }
[data-tk-assets].open .more { max-height: 120px; opacity: 1; margin-top: 8px; }
@keyframes tkUpdSpin { to { transform: rotate(360deg); } }`;
let assetsOpen = 0, assetsOffAt = 0;
function assetsNote() {
  if (!document.body) return;
  let el = document.querySelector('[data-tk-assets]');
  let inBattle = false;
  try { inBattle = accInBattle(); } catch (e) { inBattle = false; }
  const want = assetsOpen > 0 && !inBattle;
  if (!want) {
    if (el && el.classList.contains('in') && !assetsOffAt) assetsOffAt = Date.now();
    if (el && el.classList.contains('in') && (inBattle || Date.now() - assetsOffAt >= 600)) {
      el.classList.remove('in');
      const gone = el;
      setTimeout(() => { if (!gone.classList.contains('in')) gone.remove(); }, 250);
    }
    return;
  }
  assetsOffAt = 0;
  if (!document.getElementById('tk-assets-css')) {
    const st = document.createElement('style'); st.id = 'tk-assets-css'; st.textContent = ASSETS_CSS; (document.head || document.documentElement).append(st);
  }
  if (!el) {
    el = document.createElement('div');
    el.setAttribute('data-tk-assets', '');
    // (the i: what this is about, folded out below on a click, 0.2.14, his wish)
    el.innerHTML = '<div class="row"><span class="ic"><svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 9 9"/></svg></span><span class="t">Downloading assets</span>'
      + '<span class="n"></span><button type="button" class="i">i</button></div>'
      + '<div class="more">The game is downloading its pictures, sounds and maps. This happens on the first start and after game updates, and takes longer on a slow line: until it’s done, some buttons and menus may stay empty.</div>';
    const ib = el.querySelector('.i');
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) ib.addEventListener(t, (e) => e.stopPropagation());
    ib.addEventListener('click', (e) => { e.stopPropagation(); el.classList.toggle('open'); });
    document.body.append(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  } else el.classList.add('in');
  const n = `${assetsOpen} ${assetsOpen === 1 ? 'file' : 'files'}`;
  const nEl = el.querySelector('.n');
  if (nEl.textContent !== n) nEl.textContent = n;
  const u = document.querySelector('[data-tk-update]:not([data-going])');
  const bottom = `${u && u.offsetHeight ? 18 + u.offsetHeight + 10 : 18}px`;
  if (el.style.bottom !== bottom) el.style.bottom = bottom;
}
ipcRenderer.on('tk:assets', (_e, n) => { assetsOpen = Math.max(0, Number(n) || 0); try { assetsNote(); } catch (e) { /* only a notice */ } });
setInterval(() => { if (assetsOpen || document.querySelector('[data-tk-assets]')) { try { assetsNote(); } catch (e) { /* next time */ } } }, 300);

function closeMenu() {
  if (panel) panel.remove();
  panel = null;
  menuSearch = '';
  fbPreviewClose(); // (the feedback picture's big view goes with the menu)
  try { mmSearchTick(); } catch (e) { /* the next tick */ } // (the Esc lock let go, unless something else needs it)
}

