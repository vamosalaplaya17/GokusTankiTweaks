/*
 * The switcher's key (0.2.18, his wish; setting accountsKey, default F2; Controls › Tanki Tweaks): opens / closes it
 * wherever its button is (the lobby's top bar); Esc closes it as before. Not while typing in a field of the game's.
 */
window.addEventListener('keydown', (e) => {
  if (keyWait || settings.accounts === false || !wheelKeyIs(e, ownKey('accountsKey', ACCOUNTS_KEY))) return;
  const a = document.activeElement;
  // (not while typing in the game's fields; the client's own (the settings search, focused when they open) don't count)
  if (!hud._accOpen && a && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName)) && !a.hasAttribute('data-tk-input')) return;
  // (in a battle: under the top bar's button when that bar is there (settings, battle list ... over the battle), else, with
  // the pause menu up, in the middle of the screen as its ACCOUNTS item, 0.2.19 his wish)
  const btnUp = [...document.querySelectorAll('[data-tk-accbtn]')].some((b) => b.getClientRects().length);
  const mid = !hud._accOpen && !btnUp && accInBattle() && pauseMenuUp();
  if (!hud._accOpen && !mid && !document.querySelector('[data-tk-accbtn]')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  if (hud._accOpen) closeAccounts(); else openAccounts(true, mid);
}, true);
const ACC_CSS = `
/* (as wide as its longest row, 300 px at least, 560 at most (0.2.18: long names were cut at a fixed 300; fixed 600 and
   400 were tried, his pick: growing); the notes at the bottom wrap inside that width and don't widen it) */
[data-tk-acc] { position: fixed; z-index: 2147480800; width: max-content; min-width: 300px; max-width: min(560px, calc(100vw - 16px)); border-radius: 10px; overflow: hidden; font-family: RubikRegular, sans-serif; font-size: 13px;
  color: #fff; background: linear-gradient(180deg, #0f2533 0%, #08151d 100%); border: 1px solid rgba(255,255,255,.12); box-shadow: 0 14px 40px rgba(0,0,0,.6);
  opacity: 0; translate: 0 -8px; transition: opacity .16s ease, translate .16s ease; }
[data-tk-acc].tka-in { opacity: 1; translate: 0 0; }
/* (from the battle's pause menu: in the middle of the screen) */
[data-tk-acc].tka-mid { left: 50%; top: 50%; transform: translate(-50%, -50%); }
[data-tk-acc] * { box-sizing: border-box; }
.tka-head { display: flex; align-items: center; gap: 10px; padding: 7px 8px 7px 14px; font-weight: 700; font-size: 12px; letter-spacing: .08em; color: rgba(255,255,255,.7); background: rgba(255,255,255,.04); }
/* (the search, 0.2.18, his wish: right of the title; Ctrl+F puts you in it) */
.tka-search { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 8px; border-radius: 6px; cursor: text;
  background: rgba(0,0,0,.28); border: 1px solid rgba(255,255,255,.1); color: rgba(255,255,255,.45); transition: border-color .12s; }
.tka-search:focus-within { border-color: rgba(46,168,255,.6); color: rgba(255,255,255,.7); }
.tka-search svg { flex: none; width: 13px; height: 13px; }
.tka-search input { flex: 1; min-width: 0; border: 0; outline: 0; padding: 0; background: transparent; color: #fff; font: 12.5px RubikRegular, sans-serif; letter-spacing: 0; }
.tka-search input::placeholder { color: rgba(255,255,255,.35); }
.tka-list { max-height: 50vh; overflow-y: auto; padding: 6px; scrollbar-width: thin; }
.tka-row { display: flex; align-items: center; gap: 10px; padding: 8px; border-radius: 7px; cursor: pointer; transition: background .12s; }
/* (the main account on top with a little room under it, 0.2.18, his wish) */
.tka-row.tka-mainrow { margin-bottom: 10px; }
.tka-row:hover { background: rgba(255,255,255,.07); }
/* (the row the arrow keys are on: Enter switches to it, Shift + Enter opens it in a window) */
.tka-row.tka-sel { background: rgba(255,255,255,.07); box-shadow: inset 0 0 0 1px rgba(191,213,255,.45); }
.tka-row.tka-cur { cursor: default; background: rgba(118,255,51,.07); }
.tka-av { flex: none; width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 14px; color: #08151d; }
.tka-av.tka-rank { border-radius: 6px; background: transparent; }
.tka-av.tka-rank img { width: 30px; height: 30px; object-fit: contain; }
.tka-nm { flex: 1; min-width: 0; }
.tka-nm div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tka-nm .tka-n { font-weight: 700; }
.tka-nm .tka-n i { font-style: normal; color: rgba(255,255,255,.5); font-weight: 400; }
.tka-nm .tka-s { font-size: 11px; color: rgba(255,255,255,.45); margin-top: 1px; }
.tka-tag { flex: none; padding: 2px 8px; border-radius: 99px; font-size: 10px; font-weight: 700; letter-spacing: .06em; color: rgb(118,255,51); background: rgba(118,255,51,.12); }
/* (an account open in another window: blue, like yours is green; 0.2.18, his wish: it hardly showed) */
.tka-row.tka-else { background: rgba(46,168,255,.07); }
.tka-row.tka-else:hover { background: rgba(46,168,255,.13); }
.tka-row.tka-else .tka-s { color: rgb(130,195,255); }
.tka-tag.tka-open { color: rgb(130,195,255); background: rgba(46,168,255,.16); }
.tka-x { flex: none; border: 0; background: transparent; color: rgba(255,255,255,.35); font: inherit; font-size: 13px; cursor: pointer; padding: 3px 6px; border-radius: 4px; }
.tka-x:hover { color: #fff; background: rgba(255,255,255,.08); }
.tka-x.tka-sure { color: rgb(255,120,120); font-size: 11px; font-weight: 700; }
.tka-w { flex: none; display: flex; align-items: center; justify-content: center; width: 26px; height: 24px; border: 0; background: transparent; color: rgba(255,255,255,.45);
  cursor: pointer; padding: 0; border-radius: 4px; }
.tka-w svg { width: 15px; height: 15px; }
.tka-w:hover { color: #fff; background: rgba(255,255,255,.08); }
.tka-w:disabled { opacity: .3; cursor: default; background: transparent; }
/* (0.2.14, his ask: what the two buttons do: floating over the page above the button, floatTip) */
.tka-row.tka-nosw { cursor: default; }
.tka-star { flex: none; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px; border: 0; background: transparent; padding: 0;
  border-radius: 4px; cursor: pointer; color: rgba(255,255,255,.28); }
.tka-star svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; }
.tka-star:hover { color: #fff; background: rgba(255,255,255,.08); }
.tka-star.on { color: rgb(255,204,0); }
.tka-star.on svg { fill: currentColor; }
.tka-row .tka-star { margin: 0 -4px 0 -2px; }
/* (drag to reorder, 0.2.19, his wish) */
.tka-grip { flex: none; align-self: stretch; display: flex; align-items: center; width: 10px; margin: 0 -6px 0 -2px; font-size: 14px; color: rgba(255,255,255,.22);
  cursor: grab; touch-action: none; user-select: none; }
.tka-grip:hover, .tka-row.drag .tka-grip { color: #fff; }
/* (back to the order by XP: in the main account's grip slot while an own order is set) */
/* (its room in the row = the grip's (10 px less 8 px of margins): with more, the star and name moved 1 px, his find) */
.tka-xpsort { flex: none; display: flex; align-items: center; justify-content: center; width: 16px; height: 22px; margin: 0 -8px 0 -6px; padding: 0;
  border: 0; border-radius: 4px; background: transparent; color: rgba(255,255,255,.4); cursor: pointer; }
.tka-xpsort svg { width: 13px; height: 13px; }
.tka-xpsort:hover { color: #fff; background: rgba(255,255,255,.08); }
.tka-grip.tka-nogrip { cursor: default; pointer-events: none; }
.tka-row.drag { position: relative; z-index: 3; cursor: grabbing; background: rgb(24,32,40); box-shadow: 0 6px 16px rgba(0,0,0,.55); transition: none; }
.tka-row.drag * { cursor: grabbing; }
.tka-nostar { cursor: default; pointer-events: none; }
.tka-ask { margin: 0 0 8px; padding: 10px 12px; border-radius: 7px; background: rgba(255,204,0,.07); border: 1px solid rgba(255,204,0,.3); }
.tka-ask b { display: block; font-size: 13px; margin-bottom: 4px; }
.tka-ask p { margin: 0 0 10px; font-size: 11.5px; line-height: 1.4; color: rgba(255,255,255,.65); }
.tka-ask div { display: flex; gap: 8px; }
.tka-ask button { flex: 1; padding: 7px; border-radius: 6px; font: inherit; font-weight: 700; font-size: 12px; cursor: pointer; border: 1px solid rgba(255,255,255,.25);
  background: transparent; color: rgba(255,255,255,.85); }
.tka-ask button:hover { border-color: #fff; color: #fff; }
.tka-ask button.tka-yes { border-color: rgb(255,204,0); color: rgb(255,204,0); background: rgba(255,204,0,.1); }
.tka-ask button.tka-yes:hover { background: rgba(255,204,0,.2); }
.tka-add:disabled { opacity: .4; cursor: default; border-color: rgba(255,255,255,.25); }
/* (the handle at the bottom edge: the list's height, dragged (0.2.18, his wish); kept in settings.accListH) */
.tka-size { height: 9px; cursor: ns-resize; display: flex; align-items: center; justify-content: center; }
.tka-size::before { content: ""; width: 36px; height: 3px; border-radius: 2px; background: rgba(255,255,255,.18); transition: background .12s; }
.tka-size:hover::before, [data-tk-acc].tka-sizing .tka-size::before { background: rgba(255,255,255,.45); }
[data-tk-acc].tka-sizing, [data-tk-acc].tka-sizing * { cursor: ns-resize !important; user-select: none; }
.tka-foot { width: 0; min-width: 100%;  padding: 8px; border-top: 1px solid rgba(255,255,255,.08); }
.tka-add { width: 100%; border: 1px dashed rgba(255,255,255,.25); background: transparent; color: rgba(255,255,255,.85); border-radius: 7px; padding: 9px; font: inherit; font-weight: 700; cursor: pointer; }
.tka-add:hover { border-color: rgb(118,255,51); color: #fff; }
/* (+ Add account and Open all side by side, 0.2.18) */
.tka-btns { display: flex; gap: 8px; }
.tka-btns .tka-add { flex: 1; width: auto; }
/* (Open all only as wide as its text; + Add account takes the rest, his wish) */
.tka-btns .tka-all { flex: none; padding: 9px 14px; }
.tka-all:hover { border-color: rgb(46,168,255); }
.tka-note { padding: 4px 8px 8px; font-size: 11px; line-height: 1.4; color: rgba(255,255,255,.5); }
.tka-note.tka-warn { color: rgb(255,200,90); }
`;
/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", else the date ("Nov. 12", the top clock's form). */
function accAgo(t) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(new Date(t))) / 864e5);
  if (days === 0) return `${Math.floor(s / 3600)} h ago`;
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  const d = new Date(t);
  const mon = d.toLocaleDateString(undefined, { month: 'short' }).replace(/\.$/, '');
  const full = mon.toLowerCase() === d.toLocaleDateString(undefined, { month: 'long' }).toLowerCase();
  return `${mon}${full ? '' : '.'} ${d.getDate()}${d.getFullYear() !== new Date().getFullYear() ? `, ${d.getFullYear()}` : ''}`;
}
const accColor = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${h % 360},65%,68%)`; };
/*
 * A button's label floating over the page (0.2.14, his wish: it may stick out of a client window; the account
 * switcher's buttons): after 0.35 s on it, above it and centred, inside the window (below it without room); gone when
 * the pointer leaves, on a press or when the button goes. text() = '' shows none.
 */
const FTIP_CSS = `.tk-ftip { position: fixed; z-index: 2147483600; pointer-events: none; white-space: nowrap; box-sizing: border-box; padding: 4px 8px; border-radius: 5px;
  font: 11.5px/1.3 RubikRegular, sans-serif; color: #fff; background: #0a1a24; border: 1px solid rgba(191,213,255,.3); box-shadow: 0 4px 12px rgba(0,0,0,.5);
  opacity: 0; translate: 0 3px; transition: opacity .12s ease, translate .12s ease; }
.tk-ftip.in { opacity: 1; translate: 0 0; }
.tk-ftip.bad { border-color: rgba(255,102,102,.6); }`;
// (box: the element whose top / bottom it keeps clear of, e.g. the bar a button sits in; el itself if none)
function floatTip(el, text, box = null) {
  let timer = 0, tip = null, watch = 0;
  const hide = () => {
    clearTimeout(timer); clearInterval(watch);
    if (tip) { const t = tip; tip = null; t.classList.remove('in'); setTimeout(() => t.remove(), 130); }
  };
  // (show(text, bad): at once, e.g. after a first click; bad = a red edge)
  const show = (s, bad = false) => {
    hide();
    if (!s || !el.isConnected) return;
    if (!document.getElementById('tk-ftip-css')) { const st = document.createElement('style'); st.id = 'tk-ftip-css'; st.textContent = FTIP_CSS; document.head.append(st); }
    document.querySelectorAll('.tk-ftip').forEach((x) => x.remove());
    tip = document.createElement('div');
    tip.className = `tk-ftip${bad ? ' bad' : ''}`;
    tip.textContent = s;
    document.body.append(tip);
    const r = el.getBoundingClientRect(), v = box ? box.getBoundingClientRect() : r, w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = `${Math.round(Math.max(6, Math.min(innerWidth - w - 6, r.left + r.width / 2 - w / 2)))}px`;
    tip.style.top = `${Math.round(v.top - h - 8 >= 6 ? v.top - h - 8 : v.bottom + 8)}px`;
    const t = tip;
    requestAnimationFrame(() => t.classList.add('in'));
    watch = setInterval(() => { if (!el.isConnected) hide(); }, 200);
  };
  el.addEventListener('pointerenter', () => {
    clearTimeout(timer);
    timer = setTimeout(() => show(text()), 350);
  });
  el.addEventListener('pointerleave', hide);
  el.addEventListener('pointerdown', hide);
  return { show, hide };
}
// (focusSearch: opened by its key: the search field ready to type in, 0.2.18, his wish)
// (mid: in the middle of the screen, from the battle's pause menu (ACCOUNTS / A / F2), 0.2.19)
function openAccounts(focusSearch = false, mid = false) {
  if (hud._accOpen) return;
  const btn = document.querySelector('[data-tk-accbtn]');
  if (!btn && !mid) return;
  if (!document.getElementById('tk-acc-css')) { const st = document.createElement('style'); st.id = 'tk-acc-css'; st.textContent = ACC_CSS; document.head.append(st); }
  hud._accOpen = true;
  hud._accSure = null;
  hud._accAsk = null; // (the star's "sure?" box)
  const el = document.createElement('div');
  el.setAttribute('data-tk-acc', '');
  hud._accQuery = '';
  hud._accSel = -1; // (the row the arrow keys are on; none until they're used or something is searched)
  el.innerHTML = '<div class="tka-head"><span>ACCOUNTS</span><label class="tka-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>'
    + '<input data-tk-input spellcheck="false" placeholder="Search"></label></div><div class="tka-list"></div><div class="tka-foot"></div><div class="tka-size"></div>';
  accSizer(el);
  const search = el.querySelector('.tka-search input');
  search.addEventListener('input', () => { hud._accQuery = search.value; hud._accSel = search.value ? 0 : -1; renderAccounts(); });
  if (focusSearch) requestAnimationFrame(() => { if (search.isConnected) search.focus(); });
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
  // under the button, right edges lined up (inside the window); from the pause menu: in the middle
  if (mid) el.classList.add('tka-mid');
  else {
    const r = btn.getBoundingClientRect();
    el.style.top = `${Math.round(r.bottom + 6)}px`;
    accPlace(el);
  }
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('tka-in')));
  // closes on a click elsewhere or Esc
  hud._accOutside = (e) => { if (!e.target.closest('[data-tk-acc], [data-tk-accbtn]')) closeAccounts(); };
  hud._accKeys = (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation(); e.preventDefault();
    // (the star's question first, then the search, then the switcher itself)
    if (hud._accAsk) { hud._accAsk = null; renderAccounts(); } else if (search.value) { search.value = ''; hud._accQuery = ''; hud._accSel = -1; renderAccounts(); } else closeAccounts();
  };
  // (the switcher's keys, from the key guard (it keeps every key from the game and the client while it's open), 0.2.18,
  // his wish: Ctrl+F the search, up / down through the rows, Enter switches, Shift + Enter opens in a new window)
  hud._accNav = (e) => {
    if (e.key === 'Escape') { hud._accKeys(e); return; }
    if (wheelKeyIs(e, ownKey('searchKey', { code: 'KeyF', ctrl: true }))) { e.preventDefault(); search.focus(); search.select(); return; }
    const rows = [...el.querySelectorAll('.tka-list .tka-row')];
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      // (out of the search field: the arrows go through the rows from here)
      if (document.activeElement === search) search.blur();
      if (!rows.length) return;
      const d = e.key === 'ArrowDown' ? 1 : -1;
      // (your own, active account is skipped: nothing to switch to, 0.2.18, his wish)
      let i = hud._accSel < 0 ? (d > 0 ? -1 : rows.length) : hud._accSel;
      for (let n = 0; n < rows.length; n++) {
        i = (i + d + rows.length) % rows.length;
        if (!rows[i].classList.contains('tka-cur')) { accSel(el, i); return; }
      }
      return;
    }
    if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && !e.repeat) {
      const row = rows[hud._accSel];
      if (!row || !row._tkAcc) return;
      e.preventDefault();
      row._tkAcc(e.shiftKey);
    }
  };
  window.addEventListener('mousedown', hud._accOutside, true);
  window.addEventListener('keydown', hud._accKeys, true);
  renderAccounts();
}
function closeAccounts() {
  hud._accOpen = false;
  hud._accNav = null;
  window.removeEventListener('mousedown', hud._accOutside, true);
  window.removeEventListener('keydown', hud._accKeys, true);
  document.querySelectorAll('[data-tk-acc]').forEach((el) => { el.classList.remove('tka-in'); el.style.pointerEvents = 'none'; setTimeout(() => el.remove(), 180); });
}
/** The list's height: as dragged (the handle at the bottom edge), else half the window as before; never past the window's bottom. */
function accListHeight(el) {
  const list = el && el.querySelector('.tka-list');
  if (!list) return;
  const h = settings.accListH;
  const want = typeof h === 'number' && h > 0 ? `${Math.round(h)}px` : '';
  if (list.style.maxHeight !== want) list.style.maxHeight = want;
}
function accSizer(el) {
  const grip = el.querySelector('.tka-size');
  accListHeight(el);
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const list = el.querySelector('.tka-list');
    const y0 = e.clientY, h0 = list.getBoundingClientRect().height;
    // (the most: down to the window's bottom edge; the least: about two rows)
    const rest = el.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
    const max = Math.max(110, innerHeight - list.getBoundingClientRect().top - rest - 8);
    el.classList.add('tka-sizing');
    const move = (ev) => { list.style.maxHeight = `${Math.round(Math.max(100, Math.min(max, h0 + ev.clientY - y0)))}px`; };
    const up = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      el.classList.remove('tka-sizing');
      settings.accListH = parseFloat(list.style.maxHeight) || null;
      save();
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
  });
}
/** Under the account button, right edges lined up, inside the window (again after each render: its width follows the rows). */
function accPlace(el) {
  const btn = document.querySelector('[data-tk-accbtn]');
  if (!btn || !el || el.classList.contains('tka-mid')) return;
  const r = btn.getBoundingClientRect(), w = el.offsetWidth || 300;
  const left = `${Math.max(8, Math.round(Math.min(innerWidth - w - 8, r.right - w)))}px`;
  if (el.style.left !== left) el.style.left = left;
}
/** The arrow keys' row: marked, kept in view. */
function accSel(el, i) {
  const rows = [...el.querySelectorAll('.tka-list .tka-row')];
  hud._accSel = i;
  rows.forEach((r, n) => r.classList.toggle('tka-sel', n === i));
  if (rows[i]) rows[i].scrollIntoView({ block: 'nearest' });
}
// (a refresh arrow, his pick: "Reset order")
const XP_SORT_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
async function renderAccounts() {
  const el = document.querySelector('[data-tk-acc]:not([style*="pointer-events: none"])');
  if (!el || el.querySelector('.tka-row.drag')) return; // (not under a row being dragged; its drop renders again)
  const list = await ipcRenderer.invoke('tk:acc-list').catch(() => []);
  if (el.querySelector('.tka-row.drag')) return;
  const me = hud._accMe;
  const box = el.querySelector('.tka-list');
  box.innerHTML = '';
  // the main account first, always; then by experience points, most first (0.2.18, his wish; was: you first, then by
  // name); not known yet (never seen since 0.2.18): after those, by name. Yours: the game's number right now
  const accs = (list || []).slice();
  if (me && !accs.some((a) => a.key === me.key)) accs.push({ key: me.key, name: me.name, clan: me.clan, saved: false });
  const xp = (a) => (me && a.key === me.key && me.score != null ? me.score : typeof a.score === 'number' ? a.score : -1);
  // (your own order once you dragged (0.2.19, his wish): those with a place first, in it; the rest after, by XP)
  const ord = (a) => (Number.isInteger(a.order) ? a.order : Infinity);
  accs.sort((a, b) => (!!b.main - !!a.main) || (ord(a) - ord(b) || 0) || (xp(b) - xp(a)) || String(a.name).localeCompare(String(b.name)));
  // (the search: name or clan, any case)
  const q = String(hud._accQuery || '').trim().toLowerCase();
  if (q) for (let i = accs.length - 1; i >= 0; i--) if (!(`${accs[i].clan || ''} ${accs[i].name || ''}`).toLowerCase().includes(q)) accs.splice(i, 1);
  // three things per account: switch to it (a click on it; not in a battle), open it in a window of its own,
  // remove it from the list. Not for your own (active) one; an account open in another window: its window
  // comes to the front instead (it can't run twice)
  const inBattle = accInBattle();
  const main = (list || []).find((a) => a.main);
  hud._accMain = main ? main.key : null;
  const listed = new Set((list || []).map((a) => a.key));
  const STAR = '<svg viewBox="0 0 24 24"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>';
  const WIN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'
    + '<rect x="3" y="5" width="13" height="13" rx="2"/><path d="M13 3h8v8M21 3l-9 9"/></svg>';
  for (const a of accs) {
    const cur = !!me && a.key === me.key;
    const canSwitch = !cur && a.saved && !a.elsewhere && !inBattle;
    const used = a.used ? `Used ${accAgo(a.used)} · ` : '';
    const status = cur ? (a.saved ? 'Logged in' : 'Logged in, not saved')
      : a.elsewhere ? 'Open in another window'
        : !a.saved ? 'Needs a new login: + Add account'
          : inBattle ? `${used}leave the battle to switch` : `${used}click to switch`;
    const row = document.createElement('div');
    row.className = `tka-row${cur ? ' tka-cur' : ''}${!cur && !canSwitch ? ' tka-nosw' : ''}${a.main && accs.length > 1 ? ' tka-mainrow' : ''}${!cur && a.elsewhere ? ' tka-else' : ''}`;
    const rk = cur && me && me.rank != null ? me.rank : a.rank;
    const pic = rankPicUrl(rk);
    const rkName = +rk > 30 ? `Legend ${+rk - 30}` : rk ? `Rank ${rk}` : '';
    // (the star left of the rank, his pick; a gap of its size for an account that can't be starred: rows stay in line)
    // (the grip: drag to reorder; not the main account (always on top) nor while searching; a gap of its size otherwise)
    const dragOk = listed.has(a.key) && !a.main && !q;
    // (the main account's slot: back to the order by experience points, while an own order is set (his wish))
    const xpBtn = a.main && !q && (list || []).some((x) => Number.isInteger(x.order));
    row.innerHTML = (xpBtn ? `<button type="button" class="tka-xpsort" data-tip="Reset order">${XP_SORT_ICON}</button>`
      : `<span class="tka-grip${dragOk ? '' : ' tka-nogrip'}">${dragOk ? '⠿' : ''}</span>`)
      + (listed.has(a.key) ? `<button type="button" class="tka-star${a.main ? ' on' : ''}">${STAR}</button>` : '<span class="tka-star tka-nostar"></span>')
      + (pic ? `<div class="tka-av tka-rank"><img src="${pic}" alt=""></div>`
      : `<div class="tka-av" style="background:${accColor(a.name)}">${histEsc(String(a.name || '?').charAt(0).toUpperCase())}</div>`)
      + `<div class="tka-nm"><div class="tka-n">${a.clan ? `<i>[${histEsc(a.clan)}]</i> ` : ''}${histEsc(a.name)}</div>`
      + `<div class="tka-s">${status.charAt(0).toUpperCase()}${status.slice(1)}</div></div>`
      + (cur ? '<span class="tka-tag">ACTIVE</span>'
        : (a.elsewhere ? '<span class="tka-tag tka-open">OPEN</span>' : '') + `<button type="button" class="tka-w" data-tip="${a.elsewhere ? 'Show its window' : 'Open in a new window'}"${a.saved || a.elsewhere ? '' : ' disabled'}>${WIN_ICON}</button>`
          + `<button type="button" class="tka-x${hud._accSure === a.key ? ' tka-sure' : ''}" data-tip="Remove from the list">${hud._accSure === a.key ? 'Remove?' : '✕'}</button>`);
    row.querySelectorAll('[data-tip]').forEach((b) => floatTip(b, () => (b.disabled || b.classList.contains('tka-sure') ? '' : b.dataset.tip)));
    // (the star: this one is the main account; the starred one again: none, 0.2.14; asked first, his wish)
    const star = row.querySelector('.tka-star');
    if (star) star.addEventListener('click', (e) => { e.stopPropagation(); hud._accAsk = a.key; renderAccounts(); });
    row._tkKey = a.key;
    const xs = row.querySelector('.tka-xpsort');
    if (xs) xs.addEventListener('click', async (e) => { e.stopPropagation(); await ipcRenderer.invoke('tk:acc-order', null).catch(() => null); renderAccounts(); });
    const grip = row.querySelector('.tka-grip');
    if (dragOk) {
      grip.addEventListener('pointerdown', (e) => listDrag(e, box, row, grip, '.tka-row', async (rows) => {
        // (the main account stays on top: only the others' order is saved)
        await ipcRenderer.invoke('tk:acc-order', rows.map((r) => r._tkKey).filter((k) => k && k !== hud._accMain)).catch(() => null);
        renderAccounts();
      }));
    }
    // (a drag's click never switches the account)
    if (grip) grip.addEventListener('click', (e) => e.stopPropagation());
    // (Enter / Shift + Enter on it: as a click / Shift + click)
    if (!cur) row._tkAcc = (shift) => { if (shift || a.elsewhere) { if (a.saved || a.elsewhere) accOpenWindow(a, row); } else if (canSwitch) accSwitch(a.key, row); };
    if (!cur) {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.tka-x')) {
          if (hud._accSure === a.key) { ipcRenderer.invoke('tk:acc-remove', a.key).catch(() => {}).then(() => { hud._accSure = null; renderAccounts(); }); }
          else { hud._accSure = a.key; renderAccounts(); }
          return;
        }
        // (Shift + click = the window button, 0.2.15, his wish: in a battle too)
        if (e.target.closest('.tka-w') || a.elsewhere || e.shiftKey) { if (a.saved || a.elsewhere) accOpenWindow(a, row); return; }
        if (canSwitch) accSwitch(a.key, row);
      });
      // (no text selection by Shift + click)
      row.addEventListener('mousedown', (e) => { if (e.shiftKey) e.preventDefault(); });
      // (with Shift held over it the grey line says so, 0.2.15, his wish)
      if (a.saved && !a.elsewhere) {
        row.dataset.tkShift = status.charAt(0).toUpperCase() + status.slice(1);
        for (const t of ['mouseenter', 'mousemove', 'mouseleave']) row.addEventListener(t, (e) => accShiftText(t !== 'mouseleave' && e.shiftKey, t === 'mouseleave' ? null : row));
      }
    }
    box.append(row);
  }
  if (!accs.length) box.innerHTML = `<div class="tka-note">${q ? 'No account found.' : 'No accounts yet.'}</div>`;
  else if (hud._accSel >= 0) {
    // (the marked row never your own active one: the next one after it)
    const rows = [...box.querySelectorAll('.tka-row')];
    let i = Math.min(hud._accSel, rows.length - 1);
    while (i < rows.length && rows[i].classList.contains('tka-cur')) i++;
    if (i < rows.length) accSel(el, i); else { hud._accSel = -1; rows.forEach((r) => r.classList.remove('tka-sel')); }
  }
  accPlace(el);
  const foot = el.querySelector('.tka-foot');
  // (Open all: every saved account that isn't yours and isn't open in a window already; the search doesn't count)
  const openAll = (list || []).filter((a) => a.saved && !a.elsewhere && !(me && a.key === me.key));
  // (a star clicked: what it changes, Make main / Remove or Cancel, 0.2.14)
  const ask = hud._accAsk && accs.find((a) => a.key === hud._accAsk);
  const askHtml = !ask ? '' : ask.main
    ? `<div class="tka-ask"><b>Remove ${histEsc(ask.name)} as main account?</b><p>Other accounts can't import its settings then (Game settings › Profiles).</p>`
      + '<div><button type="button" class="tka-yes">Remove</button><button type="button" class="tka-no">Cancel</button></div></div>'
    : `<div class="tka-ask"><b>Make ${histEsc(ask.name)} your main account?</b><p>${main ? `${histEsc(main.name)} won’t be the main account any more. ` : ''}`
      + 'Your other accounts can import its settings in Game settings › Profiles (Import from main account; graphics stay their own).</p>'
      + '<div><button type="button" class="tka-yes">Make main</button><button type="button" class="tka-no">Cancel</button></div></div>';
  foot.innerHTML = askHtml
    + (me && !me.hasHash ? '<div class="tka-note tka-warn">This account isn’t remembered by the game, so it can’t be saved: log out and in again with "Remember me" on.</div>' : '')
    + `<div class="tka-btns"><button type="button" class="tka-add"${inBattle ? ' disabled' : ''}>+ Add account</button>`
    + (openAll.length ? `<button type="button" class="tka-add tka-all">Open all (${openAll.length})</button>` : '') + '</div>'
    + `<div class="tka-note">${inBattle ? 'In a battle: open accounts in a window of their own; switching and adding after the battle.' : 'Opens the game’s login screen: log in there with "Remember me" (2FA as always). Your saved accounts stay saved.'}</div>`;
  foot.querySelector('.tka-add').addEventListener('click', accAdd);
  const allBtn = foot.querySelector('.tka-all');
  // (asked first: it can slow the PC down; Don't ask again = settings.accOpenAllAsk false, 0.2.18, his wish)
  if (allBtn) allBtn.addEventListener('click', () => {
    if (settings.accOpenAllAsk === false) { accOpenAll(openAll); return; }
    closeAccounts();
    tkAsk({
      title: `Open ${openAll.length} accounts?`,
      text: 'Each one is a whole game in a window of its own: while they load and run, your PC has more to do and the game can run slower.',
      go: 'Yes', no: 'No', tick: 'Don’t ask again',
      onGo: (ticked) => { if (ticked) { settings.accOpenAllAsk = false; save(); } accOpenAll(openAll); },
    });
  });
  if (ask) {
    foot.querySelector('.tka-yes').addEventListener('click', () => { hud._accAsk = null; ipcRenderer.invoke('tk:acc-main', ask.key).then(() => renderAccounts()).catch(() => renderAccounts()); });
    foot.querySelector('.tka-no').addEventListener('click', () => { hud._accAsk = null; renderAccounts(); });
  }
}
/*
 * The game's Log out (patch logoutAsk, 0.2.15, his wish): with more than one saved account in the switcher, a box asks
 * first, saying what it means for the switcher; Log out = the game's own logout after all, Cancel / Esc / a click
 * beside it = nothing happens. -> true = asked (the game's step waits for run()).
 */
const LOGOUT_CSS = `
[data-tk-logout] { position: fixed; inset: 0; z-index: 2147483300; pointer-events: auto; display: flex; align-items: center; justify-content: center;
  background: rgba(0,0,0,.55); font: 13px/1.45 RubikRegular, sans-serif; color: #fff; opacity: 0; transition: opacity .14s ease; }
[data-tk-logout].in { opacity: 1; }
[data-tk-logout] .box { width: min(380px, 90vw); box-sizing: border-box; padding: 18px 20px 16px; border-radius: 12px;
  background: linear-gradient(180deg, #0f2533 0%, #08151d 100%); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 18px 50px rgba(0,0,0,.6);
  translate: 0 6px; transition: translate .14s ease; }
[data-tk-logout].in .box { translate: 0 0; }
[data-tk-logout] h3 { margin: 0 0 8px; font-size: 16px; font-weight: 700; }
[data-tk-logout] p { margin: 0 0 16px; color: rgba(255,255,255,.72); }
[data-tk-logout] .btns { display: flex; gap: 8px; justify-content: flex-end; }
[data-tk-logout] .btns.three button { flex: 1 1 0; min-width: 0; white-space: nowrap; }
[data-tk-logout] button[data-tip] { position: relative; }
[data-tk-logout] button[data-tip]:is(:hover, :focus-visible)::after { content: attr(data-tip); position: absolute; left: 50%; bottom: calc(100% + 8px);
  translate: -50% 0; padding: 6px 9px; border-radius: 6px; background: #05121a; border: 1px solid rgba(255,255,255,.18);
  font: 400 12px RubikRegular, sans-serif; color: rgba(255,255,255,.9); white-space: nowrap; pointer-events: none; }
[data-tk-logout] .tick { display: flex; align-items: center; gap: 8px; margin: -6px 0 16px; cursor: pointer; color: rgba(255,255,255,.85); user-select: none; }
[data-tk-logout] .tick input { width: 15px; height: 15px; margin: 0; accent-color: rgb(255,110,110); cursor: pointer; }
[data-tk-logout] .tick:hover { color: #fff; }
[data-tk-logout] button { min-width: 96px; padding: 8px 14px; border-radius: 7px; font: 700 13px RubikRegular, sans-serif; cursor: pointer;
  border: 1px solid rgba(255,255,255,.22); background: rgba(255,255,255,.06); color: rgba(255,255,255,.9); }
[data-tk-logout] button:hover { border-color: #fff; color: #fff; }
[data-tk-logout] button.go { border-color: rgba(255,90,90,.6); background: rgba(255,90,90,.16); color: rgb(255,150,150); }
[data-tk-logout] button.go:hover { background: rgba(255,90,90,.28); color: #fff; }
[data-tk-logout] button.keep { border-color: rgba(118,255,51,.6); background: rgba(118,255,51,.16); color: rgb(118,255,51); }
[data-tk-logout] button.keep:hover { background: rgba(118,255,51,.28); color: rgb(150,255,100); }`;
/*
 * A question box over the game (0.2.15: Log out, Remember me): title, text, the go button (red unless keep = the safe
 * one is green) and the other one; Esc / a click beside it = the other one. The first button has the focus (Enter).
 */
// (tick: a checkbox's label (unticked at first); onGo gets whether it's ticked. alt / onAlt: a third button between the
// two. parent: the F8 menu's shadow root for a question from the menu (on the page it would sit under the menu). goKeep:
// the go button green (nothing to warn about))
// (altTip: a hover label on the third button, his ask)
function tkAsk({ title, text, go, no, onGo, onNo, safeFirst = false, tick = '', alt = '', onAlt, altTip = '', parent = null, goKeep = false }) {
  if (tkAskOpen()) return false;
  const into = parent || document.body;
  if (!(parent ? parent.querySelector('#tk-logout-css') : document.getElementById('tk-logout-css'))) {
    const st = document.createElement('style'); st.id = 'tk-logout-css'; st.textContent = LOGOUT_CSS; (parent || document.head).append(st);
  }
  const el = document.createElement('div');
  el.setAttribute('data-tk-logout', '');
  el.innerHTML = `<div class="box"><h3>${histEsc(title)}</h3><p>${histEsc(text)}</p>`
    + (tick ? `<label class="tick"><input type="checkbox"><span>${histEsc(tick)}</span></label>` : '')
    + '<div class="btns"></div></div>'; // (not "row": the F8 menu has its own .row, a question can open in there)
  const row = el.querySelector('.btns');
  const tickBox = el.querySelector('.tick input');
  const bNo = document.createElement('button'); bNo.type = 'button'; bNo.className = safeFirst ? 'keep' : 'no'; bNo.textContent = no;
  const bGo = document.createElement('button'); bGo.type = 'button'; bGo.className = goKeep ? 'keep' : 'go'; bGo.textContent = go;
  row.append(bNo);
  if (alt) {
    row.classList.add('three'); // (three buttons: the same width)
    const bAlt = document.createElement('button'); bAlt.type = 'button'; bAlt.className = 'no'; bAlt.textContent = alt;
    if (altTip) bAlt.dataset.tip = altTip;
    bAlt.addEventListener('click', () => done('alt'));
    row.append(bAlt);
  }
  row.append(bGo);
  let over = false;
  const done = (yes) => {
    if (over) return; // (a double click: the answer counts once)
    over = true;
    window.removeEventListener('keydown', keys, true);
    el.classList.remove('in');
    setTimeout(() => el.remove(), 150);
    try { if (yes === 'alt') { if (onAlt) onAlt(); } else if (yes) onGo(!!(tickBox && tickBox.checked)); else if (onNo) onNo(); } catch (e) { hud.warn('question box', e); }
  };
  const keys = (e) => { e.stopImmediatePropagation(); if (e.key === 'Escape') { e.preventDefault(); done(false); } };
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
  el.addEventListener('click', (e) => { if (e.target === el) done(false); });
  bNo.addEventListener('click', () => done(false));
  bGo.addEventListener('click', () => done(true));
  window.addEventListener('keydown', keys, true);
  into.append(el);
  requestAnimationFrame(() => el.classList.add('in'));
  setTimeout(() => { try { bNo.focus(); } catch (e) { /* */ } }, 0);
  return true;
}
/** A question box is up (on the page or in the F8 menu). */
function tkAskOpen() {
  return !!(document.querySelector('[data-tk-logout]') || (typeof root !== 'undefined' && root && root.querySelector('[data-tk-logout]')));
}
function logoutAsk(run) {
  if (document.querySelector('[data-tk-logout]')) return true;
  if (settings.accounts === false) return false; // (the game's own box asked already)
  const me = accNow();
  const name = (me && me.name) || 'this account';
  let saved = false;
  try { saved = !!(me && me.key && ipcRenderer.sendSync('tk:acc-known', { key: me.key })); } catch (e) { saved = false; }
  // (0.2.15: the game's log out only clears this window's login, the switcher's keeps working; tested by him. Saved
  // there: it stays unless ticked; not saved: a plain question, in place of the game's)
  return tkAsk({
    title: `Log out of ${name}?`,
    text: saved ? 'It stays in the account switcher: you can switch back to it any time.' : 'It isn’t saved in the account switcher: you’d log in with your password again.',
    tick: saved ? 'Also remove it from the account switcher' : '',
    go: 'Log out', no: 'Cancel',
    onGo: (remove) => {
      ipcRenderer.send('tk:log', `log out: confirmed${remove ? ', removed from the switcher' : ''}`);
      if (!remove) { run(); return; }
      hud._accBusy = true; // (not saved again before the page goes)
      ipcRenderer.invoke('tk:acc-remove', me.key).catch(() => {}).finally(run);
    },
    onNo: () => ipcRenderer.send('tk:log', 'log out: cancelled'),
  });
}
/*
 * "Remember me" unticked on the login screen (patch rememberMe, 0.2.15, his wish): asked first. Keep it on = the box
 * clicked again (it ticks itself and sets the flag back); Turn off = run().
 */
let tkLastClick = null;
window.addEventListener('pointerdown', (e) => { tkLastClick = e.composedPath ? e.composedPath()[0] : e.target; }, true);
function rememberOff(run, login) {
  if (settings.accounts === false) return false;
  // (asked only for a login not saved in the account switcher yet, 0.2.15: a saved one keeps its saved login. The name
  // from the game's login state, else the login field; an e-mail never matches: asked)
  // (on the form the name field as typed: the state kept the name of an earlier try (2FA step, Back, another name);
  // on the 2FA step, where the only field is the code, the state's)
  const state = typeof login === 'string' ? login.trim() : '';
  let name = '';
  if (gameScreen(lobbyStore()) !== 'Entrance.Login2FA') {
    const f = document.querySelector('input:not([type=password]):not([type=hidden]):not([type=checkbox])');
    name = f ? String(f.value || '').trim() : '';
  }
  name = name || state;
  try { if (name && ipcRenderer.sendSync('tk:acc-known', { name })) return false; } catch (e) { /* asked */ }
  const box = tkLastClick;
  return tkAsk({
    title: 'Turn off Remember me?',
    text: 'Without it, this account can’t be added to the account switcher, and the game asks for your login at every start.',
    go: 'Turn off', no: 'Keep it on', safeFirst: true,
    onGo: () => run(),
    // (a click event, not .click(): the pointer may have been on the box's tick mark, an SVG without click())
    onNo: () => { try { if (box && box.isConnected) box.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })); } catch (e) { /* stays unticked */ } },
  });
}
/*
 * Shift held over an account row (account switcher): its grey line reads "Open in a new window" (Shift + click does
 * that); back to its own text without Shift or the mouse. `over` = the row under the mouse (null: none).
 */
let accShiftRow = null;
function accShiftText(shift, over = accShiftRow) {
  accShiftRow = over && over.isConnected ? over : null;
  for (const r of document.querySelectorAll('[data-tk-acc] .tka-row[data-tk-shift]')) {
    const s = r.querySelector('.tka-s');
    const text = shift && r === accShiftRow ? 'Open in a new window' : r.dataset.tkShift;
    if (s && s.textContent !== text) s.textContent = text;
  }
}
for (const t of ['keydown', 'keyup']) window.addEventListener(t, (e) => { if (e.key === 'Shift' && accShiftRow) accShiftText(t === 'keydown'); }, true);
window.addEventListener('blur', () => { if (accShiftRow) accShiftText(false); });
/** An account in a window of its own (its own session, logged in with its saved pass); open already: that window to the front. */
async function accOpenWindow(a, row) {
  const r = await ipcRenderer.invoke('tk:acc-open', a.key, gamePrefs()).catch(() => 'failed');
  if (row && r !== 'opened' && r !== 'focused') row.querySelector('.tka-s').textContent = r === 'not saved' ? 'Not saved any more: use Add account' : 'Could not open it';
  if (r === 'opened' || r === 'focused') closeAccounts();
}
/*
 * Open all (0.2.18, his wish): the other saved accounts each in a window of their own, one after another 0.8 s apart (2 s was slow; each
 * window is a whole game: all at once made the PC choke while they loaded). The switcher closes; a note counts along.
 */
async function accOpenAll(accs) {
  closeAccounts();
  let n = 0;
  for (const a of accs) {
    accNote(`Opening accounts… ${++n} / ${accs.length}`);
    await ipcRenderer.invoke('tk:acc-open', a.key, gamePrefs()).catch(() => 'failed');
    if (n < accs.length) await new Promise((r) => setTimeout(r, 800));
  }
}
/** Another account: its login hash (and 2FA trust) into the game's storage, then the game starts again. */
async function accSwitch(key, row) {
  if (accInBattle()) { closeAccounts(); accNote('Leave the battle to switch accounts'); return; }
  accCapture(); // (you're kept with your newest hash first)
  const a = await ipcRenderer.invoke('tk:acc-get', key).catch(() => null);
  if (!a || !a.hash) { if (row) row.querySelector('.tka-s').textContent = 'Not saved any more: use Add account'; return; }
  if (row) row.querySelector('.tka-s').textContent = 'Switching…';
  hud._accBusy = true;
  try {
    localStorage.setItem(ACC_KEYS.hash, a.hash);
    localStorage.removeItem(ACC_KEYS.old);
    localStorage.removeItem(ACC_KEYS.single);
    if (a.twofa) localStorage.setItem(ACC_KEYS.twofa, a.twofa);
  } catch (e) { hud._accBusy = false; hud.warn('account switch', e); return; }
  ipcRenderer.send('tk:log', `accounts: switching to ${a.name}`);
  setTimeout(() => location.reload(), 150);
}
/** A new account: the login hash out of the game's storage (you stay saved), then the game's login screen. */
function accAdd() {
  if (accInBattle()) { closeAccounts(); accNote('Leave the battle to switch accounts'); return; }
  accCapture();
  hud._accBusy = true;
  try { localStorage.removeItem(ACC_KEYS.hash); localStorage.removeItem(ACC_KEYS.old); localStorage.removeItem(ACC_KEYS.single); } catch (e) { hud._accBusy = false; hud.warn('add account', e); return; }
  ipcRenderer.send('tk:log', 'accounts: adding an account (login screen)');
  setTimeout(() => location.reload(), 150);
}

