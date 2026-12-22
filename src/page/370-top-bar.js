/** The top bar's fullscreen cell: the block around the "F11" label (cached while it's there). */
/*
 * The top bar's fullscreen cell ("F11"), for the account button and the clock beside it. Found by its place IN the top
 * bar (the wide, low block around it), not on the screen: the game slides its bar in (e.g. the settings opened from
 * the pause menu), and measured against the window it only counted once the slide had ended, so the buttons came
 * late (0.2.4).
 */
function topBarOf(el) {
  for (let e = el, i = 0; e && e !== document.body && i < 14; i++, e = e.parentElement) {
    const r = e.getBoundingClientRect();
    // (nearly the window's width and in its upper part: not a row of the Controls list, which has "F11" too)
    if (r.width >= innerWidth * 0.75 && r.height >= 30 && r.height < 160 && r.top < innerHeight * 0.3) return e;
  }
  return null;
}
function accFullscreenCell() {
  if (window.__tkRpSkip) return null;
  if (hud._accCell && hud._accCell.isConnected && hud._accCell.getBoundingClientRect().height > 0) return hud._accCell;
  hud._accCell = null;
  // (quick: by the classes the cell had when it was last found, no 250 ms wait. After leaving a battle the buttons came
  // ~0.25 s after the top bar: the search had just run in the battle; 0.2.12)
  if (hud._accCellCls) {
    for (const c of document.querySelectorAll(hud._accCellCls)) {
      if (c.matches('[data-tk-accbtn], [data-tk-clock]') || c.closest('#tk-hud-ui') || !c.nextElementSibling) continue;
      if (![c, ...c.querySelectorAll('*')].some((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim() === 'F11'))) continue;
      const r = c.getBoundingClientRect();
      const bar = topBarOf(c);
      if (r.height > 0 && bar && r.top - bar.getBoundingClientRect().top <= 4) { hud._accCell = c; return c; }
    }
  }
  // (the browser's own search for an element with the text "F11"; without a top bar, e.g. in battle,
  // at most every 250 ms)
  const since = Date.now() - (hud._accLook || 0);
  if (since < 250) {
    // (asked too early: once more when the 250 ms are up. Without it a bar sliding in, e.g. the settings from the pause
    // menu, waited for the next change on the page or the 1 s tick before its buttons came; 0.2.5)
    if (!hud._accRetry) hud._accRetry = setTimeout(() => { hud._accRetry = 0; try { accButton(); topClock(); } catch (e) { /* next tick */ } }, 255 - since);
    return null;
  }
  hud._accLook = Date.now();
  let found;
  try { found = document.evaluate('//body//*[normalize-space(text())="F11"]', document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); } catch (e) { return null; }
  for (let n = 0; n < found.snapshotLength; n++) {
    const tEl = found.snapshotItem(n);
    if (tEl.closest('[data-tk-accbtn], #tk-hud-ui')) continue;
    // (positions counted from the top bar's top, wherever the bar is right now)
    const bar = topBarOf(tEl);
    const top0 = bar ? bar.getBoundingClientRect().top : 0; // (no bar found: the window's top, as before)
    if (tEl.getBoundingClientRect().top - top0 > 60) continue;
    // up to the cell: the biggest button-sized block starting at the bar's very top
    let el = tEl, cell = null;
    for (let i = 0; el && el !== document.body && i < 8; i++, el = el.parentElement) {
      const r = el.getBoundingClientRect();
      if (r.width > 170 || r.height > 140) break;
      if (r.top - top0 <= 4 && r.width >= 40 && r.height >= 40) cell = el;
    }
    if (cell && cell.nextElementSibling) {
      hud._accCell = cell;
      if (cell.classList.length) hud._accCellCls = [...cell.classList].map((x) => `.${CSS.escape(x)}`).join('');
      return cell;
    }
  }
  return null;
}
/** A battle running (also while its pause menu shows the battle list)? */
function accInBattle() {
  try { const nav = window.__tkNav, store = lobbyStore(); return !!(nav && nav.inBattle && store && nav.inBattle(store)); } catch (e) { return false; }
}
/** The account button: usable in a battle too (its menu leaves out switching then); an open menu follows. */
function accLockLook(btn) {
  const inBattle = accInBattle();
  if (btn._locked === inBattle) return;
  btn._locked = inBattle;
  btn.style.opacity = '';
  btn.style.cursor = 'pointer';
  
  if (hud._accOpen) renderAccounts();
}
/** A short note right under the account button (where the eyes are when it's clicked); a toast without it. */
function accNote(text) {
  const btn = document.querySelector('[data-tk-accbtn]');
  const r = btn && btn.getBoundingClientRect();
  if (!r || !r.width) { lobbyToast(text); return; }
  document.querySelectorAll('[data-tk-accnote]').forEach((x) => x.remove());
  const n = document.createElement('div');
  n.setAttribute('data-tk-accnote', '');
  n.textContent = text;
  n.style.cssText = `position:fixed;z-index:2147480900;top:${Math.round(r.bottom + 8)}px;left:0;padding:6px 10px;border-radius:6px;white-space:nowrap;`
    + 'background:#0f2633;border:1px solid rgba(255,255,255,.16);color:#fff;font:13px RubikRegular,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.4);'
    + 'transition:opacity .3s;pointer-events:none';
  document.body.append(n);
  // centred under the button, kept inside the window
  const w = n.offsetWidth;
  n.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)))}px`;
  setTimeout(() => { n.style.opacity = '0'; }, 2200);
  setTimeout(() => n.remove(), 2600);
}
/**
 * Your name in the top bar (left, "[clan] name" over the XP bar): a click opens your profile, the address the
 * players' menu's Profile item opens (window.__tkProfile, patch selfMenu).
 */
// the game's hover colour of players' names (its nickname style: rgb 255,188,9 with the hand pointer)
const NAME_HOVER = 'rgb(255, 188, 9)';
function openMyProfile() {
  const s = lobbyStore(), m = s && window.__tkNav && window.__tkNav.me(s);
  const url = m && window.__tkProfile && window.__tkProfile(s, m.name);
  if (url) window.open(url, '_blank');
}
// Players' profiles (the menu's Profile item, your name top left) open in a window of the client, not the browser
// (a minimized browser stayed minimized): window.open of an address starting with the game's profile link
// (window.__tkProfile, patch selfMenu) goes to main.js (tk:open-profile).
{
  const open = window.open;
  window.open = function (url, ...rest) {
    try {
      const s = lobbyStore();
      const base = s && window.__tkProfile && (window.__tkProfile(s, 'x') || '').slice(0, -1);
      if (settings.profileWindow !== false && base && typeof url === 'string' && url.length > base.length && url.startsWith(base)) {
        ipcRenderer.send('tk:open-profile', url);
        return null;
      }
    } catch (e) { /* the normal way */ }
    return open.call(this, url, ...rest);
  };
}
/*
 * In a battle the Tab statistics layer (BattleTabStatisticComponentStyle-container) lies over the whole screen even
 * while Tab is closed, so your name in the player info never gets the mouse: hover and click found by position.
 */
function battleNameAt(x, y) {
  for (const el of document.querySelectorAll('.BattleHudComponentStyle-hudContainer [data-tk-profname]')) {
    const r = el.getBoundingClientRect();
    if (!r.width || x < r.left || x > r.right || y < r.top || y > r.bottom || getComputedStyle(el).visibility === 'hidden') continue;
    // (only under the name itself or that see-through layer: not under a menu or window of the game)
    const top = document.elementFromPoint(x, y);
    if (top && (el.contains(top) || (typeof top.className === 'string' && /(^|\s)BattleTabStatisticComponentStyle-container(\s|$)/.test(top.className)))) return el;
  }
  return null;
}
window.addEventListener('mousemove', (e) => {
  const el = settings.selfMenu === false ? null : battleNameAt(e.clientX, e.clientY);
  const old = document.querySelector('[data-tk-profhot]');
  if (old && old !== el) old.removeAttribute('data-tk-profhot');
  if (el && !el.hasAttribute('data-tk-profhot')) el.setAttribute('data-tk-profhot', '');
  document.documentElement.toggleAttribute('data-tk-profcursor', !!el);
}, { capture: true, passive: true });
for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click']) {
  window.addEventListener(t, (e) => {
    if (settings.selfMenu === false || e.button !== 0) return;
    const el = battleNameAt(e.clientX, e.clientY);
    if (!el || el.contains(e.target)) return; // (reached it directly: its own click)
    e.preventDefault(); e.stopPropagation();
    if (t === 'click') openMyProfile();
  }, true);
}
/** In `root`: the element with your name ("[clan] name"), the box holding both when the tag is apart. */
function myNameIn(root, me) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let hit = null;
  const tagged = `[${me.clan}] ${me.name}`;
  while (walk.nextNode()) {
    const v = walk.currentNode.nodeValue.replace(/\s+/g, ' ').trim();
    if (v === me.name || v === tagged) { hit = walk.currentNode.parentElement; break; }
  }
  if (!hit) return null;
  if (me.clan && !hit.textContent.includes('[') && hit.parentElement && hit.parentElement.textContent.replace(/\s+/g, ' ').trim() === tagged) hit = hit.parentElement;
  return hit;
}
/**
 * Your own name, patch selfMenu: (1) in the top bar (lobby) and the battle's player info (top left): hover in the
 * game's name colour, a click opens your profile (window.__tkProfile: the menu's Profile address); (2) your row in
 * Tab / the end screen's table: the game's menu opens there now (patch), the name gets the hover look the game
 * leaves out for you.
 */
function profileName() {
  const nav = window.__tkNav, store = lobbyStore();
  let me = null;
  try { me = settings.selfMenu !== false && window.__tkProfile && nav && nav.me && store ? nav.me(store) : null; } catch (e) { me = null; }
  if (me && !me.name) me = null;
  for (const a of ['data-tk-profname', 'data-tk-selfname']) {
    for (const el of document.querySelectorAll(`[${a}]`)) {
      if (!me || !el.textContent.includes(me.name)) { el.removeAttribute(a); if (a === 'data-tk-profname') el.removeAttribute('title'); }
    }
  }
  if (!me) return;
  if (!document.getElementById('tk-profname-css')) {
    const st = document.createElement('style');
    st.id = 'tk-profname-css';
    st.textContent = `[data-tk-profname], [data-tk-selfname] { cursor: pointer !important; pointer-events: auto !important; }
[data-tk-profname]:hover, [data-tk-profname]:hover *, [data-tk-selfname]:hover, [data-tk-selfname]:hover *,
[data-tk-profhot], [data-tk-profhot] * { color: ${NAME_HOVER} !important; }
html[data-tk-profcursor], html[data-tk-profcursor] * { cursor: pointer !important; }`;
    document.head.appendChild(st);
  }
  // (1) top bar, battle player info
  for (const box of document.querySelectorAll('.UserInfoContainerStyle-userTitleContainer')) {
    if (box.querySelector('[data-tk-profname]')) continue;
    const hit = myNameIn(box, me);
    if (!hit) continue;
    hit.setAttribute('data-tk-profname', '');
    
    if (hit._tkProf) continue;
    hit._tkProf = true;
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) hit.addEventListener(t, (e) => { if (hit.hasAttribute('data-tk-profname')) e.stopPropagation(); });
    hit.addEventListener('click', (e) => {
      if (!hit.hasAttribute('data-tk-profname')) return;
      e.preventDefault(); e.stopPropagation();
      openMyProfile();
    });
  }
  // (2) your row in Tab / the end screen (the game's own click opens the menu: only the look here)
  for (const table of document.querySelectorAll('[class*="BattleTabStatisticComponentStyle-"] table, .BattleKillBoardComponentStyle-tableContainer table')) {
    if (table.querySelector('[data-tk-selfname]')) continue;
    const hit = myNameIn(table, me);
    if (hit && !hit.querySelector('img')) hit.setAttribute('data-tk-selfname', '');
  }
}
/*
 * The time and date in the top bar (setting topClock): a copy of the game's fullscreen cell (the bar's height, lines,
 * spacing), emptied, right BEFORE it (between the crystals and fullscreen). The time big, the date small under it, in
 * the system's own format; the numbers in the look of the crystals' count. Updated every second.
 */
function topClock() {
  let clk = document.querySelector('[data-tk-clock]');
  const cell = settings.topClock === false ? null : accFullscreenCell();
  if (!cell) { if (clk) clk.remove(); return; }
  // (its sizes are taken from the top bar as it is when it's made; the game scales its bar with the window: the bar
  // at another size makes it anew, so it doesn't stay at the old size; 0.2.6)
  const num0 = document.querySelector('.HeaderCommonStyle-icons span');
  const sizeKey = `${Math.round(cell.getBoundingClientRect().width)}|${num0 ? getComputedStyle(num0).fontSize : ''}`;
  if (!clk || !clk.isConnected || clk.nextElementSibling !== cell || clk._size !== sizeKey) {
    if (clk) clk.remove();
    clk = cell.cloneNode(false); // (the cell itself, without its icon and "F11")
    clk._size = sizeKey;
    clk.setAttribute('data-tk-clock', '');
    clk.removeAttribute('title');
    const cs = getComputedStyle(cell);
    // (its right line would double the fullscreen cell's left one)
    if (parseFloat(cs.borderLeftWidth) > 0 && parseFloat(cs.borderRightWidth) > 0) clk.style.borderRight = 'none';
    const num = document.querySelector('.HeaderCommonStyle-icons span');
    const ns = num ? getComputedStyle(num) : null;
    clk.style.cssText += ';width:' + cs.width + ';min-width:' + cs.width + ';max-width:' + cs.width + ';padding:0;box-sizing:' + cs.boxSizing + ';display:flex;flex-direction:column;'
      + 'align-items:center;justify-content:center;gap:.1em;cursor:default;pointer-events:none;white-space:nowrap';
    const t = document.createElement('span');
    t.setAttribute('data-t', '');
    t.style.cssText = `color:#fff;font-family:${ns ? ns.fontFamily : 'inherit'};font-weight:${ns ? ns.fontWeight : 700};font-size:${ns ? `${parseFloat(ns.fontSize) * 1.27}px` : '1.5em'};line-height:1.1;font-variant-numeric:tabular-nums`;
    const d = document.createElement('span');
    d.setAttribute('data-d', '');
    d.style.cssText = `color:rgb(226,235,255);font-family:${ns ? ns.fontFamily : 'inherit'};font-size:${ns ? `${parseFloat(ns.fontSize) * 0.8}px` : '.95em'};line-height:1.1;letter-spacing:.02em`;
    // (the day written out under the date, a touch smaller)
    const w = d.cloneNode(false);
    w.removeAttribute('data-d');
    w.setAttribute('data-w', '');
    w.style.fontSize = ns ? `${parseFloat(ns.fontSize) * 0.7}px` : '.85em';
    w.style.opacity = '.8';
    w.style.color = 'rgb(191,213,255)'; // (the date lighter, the day the bar's blue: the two lines apart)
    clk.append(t, d, w);
    // (a click: the world clock under it; the game never sees these presses)
    for (const ev of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) clk.addEventListener(ev, (e) => e.stopPropagation());
    clk.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (settings.clockZones !== false) worldClockToggle(clk); });
    cell.before(clk);
  }
  // (clickable only with the world clock on)
  const zones = settings.clockZones !== false;
  if (clk.style.pointerEvents !== (zones ? 'auto' : 'none')) {
    clk.style.pointerEvents = zones ? 'auto' : 'none';
    clk.style.cursor = zones ? 'pointer' : 'default';
    
  }
  if (!zones) worldClockClose();
  const now = new Date();
  // (24 h or AM / PM, setting clockFormat; with AM / PM the "PM" small beside the time, which keeps its size)
  const [time, period] = clockText(now);
  // (his layout: the time, under it "23. Nov", under that the day written out: "Monday"; names in the system's language)
  // (his choice, the US form: "Nov. 23"; the dot only after a shortened name: "May 23"; German short months already end
  // in one, "Nov.": not twice)
  const mShort = now.toLocaleDateString(undefined, { month: 'short' }).replace(/\.$/, '');
  const mLong = now.toLocaleDateString(undefined, { month: 'long' });
  const date = `${mShort}${mShort.toLowerCase() === mLong.toLowerCase() ? '' : '.'} ${now.getDate()}`;
  const day = now.toLocaleDateString(undefined, { weekday: 'long' });
  const t = clk.querySelector('[data-t]'), d = clk.querySelector('[data-d]'), w = clk.querySelector('[data-w]');
  if (t && t._v !== `${time}|${period}`) {
    t._v = `${time}|${period}`;
    t.textContent = time;
    if (period) {
      const p = document.createElement('span');
      p.textContent = period;
      p.style.cssText = 'font-size:.5em;font-weight:600;margin-left:.2em;opacity:.85;letter-spacing:.02em';
      t.append(p);
    }
  }
  if (d && d.textContent !== date) d.textContent = date;
  if (w && w.textContent !== day) w.textContent = day;
}
setInterval(() => {
  try {
    if (document.querySelector('[data-tk-clock]')) topClock(); else worldClockClose(); // (no top bar: no world clock)
    worldClockRender();
    worldClockPlace();
  } catch (e) { /* next second */ }
}, 1000);

/** A time as [time, period] in the clock's format: ['21:06', ''] or ['9:06', 'PM']; tz = another time zone. */
function clockText(d, tz) {
  const h12 = settings.clockFormat === '12';
  const parts = new Intl.DateTimeFormat(h12 ? 'en-US' : undefined, { hour: h12 ? 'numeric' : '2-digit', minute: '2-digit', hourCycle: h12 ? 'h12' : 'h23',
    ...(tz ? { timeZone: tz } : {}) }).formatToParts(d);
  const v = (type) => (parts.find((p) => p.type === type) || {}).value || '';
  return [`${v('hour')}:${v('minute')}`, h12 ? v('dayPeriod').toUpperCase() : ''];
}

/*
 * World clock (0.2.5, his wish, setting clockZones): a click on the top bar's clock shows the time in big cities where
 * Tanki is played, like a phone's world clock: the city, today / tomorrow / yesterday there, the difference to you,
 * the time in the clock's format. Your own time zone is marked. Closes on a click outside, Esc or the clock again.
 */
const WORLD_CITIES = [
  ['Los Angeles', 'America/Los_Angeles'], ['New York', 'America/New_York'], ['São Paulo', 'America/Sao_Paulo'],
  ['London', 'Europe/London'], ['Berlin', 'Europe/Berlin'], ['Kyiv', 'Europe/Kyiv'], ['Istanbul', 'Europe/Istanbul'],
  ['Moscow', 'Europe/Moscow'], ['Dubai', 'Asia/Dubai'], ['New Delhi', 'Asia/Kolkata'], ['Tokyo', 'Asia/Tokyo'], ['Sydney', 'Australia/Sydney'],
];
const WC_CSS = `
[data-tk-worldclock] { position: fixed; z-index: 2147483000; width: 290px; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden; color: #fff;
  font: 13px RubikRegular, system-ui, sans-serif; background: rgba(8,22,32,.97); border: 1px solid rgba(191,213,255,.22);
  box-shadow: 0 10px 34px rgba(0,0,0,.6); opacity: 0; translate: 0 -6px; transition: opacity .14s, translate .14s; }
[data-tk-worldclock].in { opacity: 1; translate: 0 0; }
[data-tk-worldclock] .wh { padding: 10px 14px; font-weight: 700; font-size: 12px; letter-spacing: .08em; color: rgba(255,255,255,.7); background: rgba(255,255,255,.04); }
[data-tk-worldclock] .wl { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 6px 6px; scrollbar-width: thin; }
[data-tk-worldclock] .wr { display: flex; align-items: center; gap: 10px; padding: 7px 8px; border-radius: 7px; transition: background .12s; }
[data-tk-worldclock] .wr:hover { background: rgba(255,255,255,.07); }
[data-tk-worldclock] .wr.me { background: rgba(118,255,51,.08); }
[data-tk-worldclock] .wr.me:hover { background: rgba(118,255,51,.14); }
[data-tk-worldclock] .wc { flex: 1; min-width: 0; }
[data-tk-worldclock] .wc b { display: block; font-size: 13.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
[data-tk-worldclock] .wc small { display: block; margin-top: 1px; font-size: 11px; color: rgba(191,213,255,.65); }
[data-tk-worldclock] .wr.me .wc small { color: rgb(118,255,51); }
[data-tk-worldclock] .wt { flex: none; font-size: 21px; font-weight: 700; font-variant-numeric: tabular-nums; }
[data-tk-worldclock] .wt i { font-style: normal; font-size: 11px; font-weight: 600; margin-left: 3px; opacity: .8; }`;
const wcFmt = new Map();
function wcFormat(tz, opts) {
  const key = `${tz}|${JSON.stringify(opts)}`;
  if (!wcFmt.has(key)) wcFmt.set(key, new Intl.DateTimeFormat('en-CA', { ...opts, ...(tz ? { timeZone: tz } : {}) }));
  return wcFmt.get(key);
}
/** Minutes east of UTC in a time zone right now (from its "GMT+05:30"). */
function wcOffset(tz, d) {
  const name = (wcFormat(tz, { timeZoneName: 'longOffset' }).formatToParts(d).find((p) => p.type === 'timeZoneName') || {}).value || 'GMT';
  const m = /GMT([+-])(\d{1,2}):?(\d{2})?/.exec(name);
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +(m[3] || 0)) : 0;
}
function worldClockToggle(clk) {
  if (document.querySelector('[data-tk-worldclock]:not([data-closing])')) { worldClockClose(); return; }
  if (!document.getElementById('tk-worldclock-css')) {
    const st = document.createElement('style'); st.id = 'tk-worldclock-css'; st.textContent = WC_CSS; document.head.append(st);
  }
  const el = document.createElement('div');
  el.setAttribute('data-tk-worldclock', '');
  el.innerHTML = '<div class="wh">WORLD CLOCK</div><div class="wl"></div>';
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel']) el.addEventListener(t, (e) => e.stopPropagation());
  document.body.append(el);
  worldClockPlace(el, clk);
  worldClockRender();
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
  hud._wcOutside = (e) => { if (!e.target.closest('[data-tk-worldclock], [data-tk-clock]')) worldClockClose(); };
  hud._wcKeys = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); worldClockClose(); } };
  window.addEventListener('mousedown', hud._wcOutside, true);
  window.addEventListener('keydown', hud._wcKeys, true);
}
/*
 * Under the clock, its middle under the clock's middle, inside the window; again on every window change and every
 * second (0.2.6: placed once, it was cut off when the window got smaller and stayed there when it grew again).
 */
function worldClockPlace(el = document.querySelector('[data-tk-worldclock]:not([data-closing])'), clk = document.querySelector('[data-tk-clock]')) {
  if (!el || !clk) return;
  const r = clk.getBoundingClientRect();
  const w = Math.min(290, innerWidth - 16);
  const top = `${Math.round(r.bottom + 6)}px`;
  const left = `${Math.round(Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)))}px`;
  const maxH = `${Math.max(120, Math.round(innerHeight - r.bottom - 20))}px`;
  if (el.style.top !== top) el.style.top = top;
  if (el.style.left !== left) el.style.left = left;
  if (el.style.width !== `${w}px`) el.style.width = `${w}px`;
  if (el.style.maxHeight !== maxH) el.style.maxHeight = maxH;
}
window.addEventListener('resize', () => { try { topClock(); worldClockPlace(); } catch (e) { /* next second */ } });
function worldClockClose() {
  const el = document.querySelector('[data-tk-worldclock]:not([data-closing])');
  if (!el) return;
  window.removeEventListener('mousedown', hud._wcOutside, true);
  window.removeEventListener('keydown', hud._wcKeys, true);
  // (fades out the way it came in; marked meanwhile, so it no longer counts as open and takes no clicks)
  el.setAttribute('data-closing', '');
  el.style.pointerEvents = 'none';
  el.classList.remove('in');
  setTimeout(() => el.remove(), 160);
}
function worldClockRender() {
  const el = document.querySelector('[data-tk-worldclock]:not([data-closing])');
  if (!el) return;
  const list = el.querySelector('.wl');
  const now = new Date();
  const myTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const myOff = -now.getTimezoneOffset();
  const dayOf = (tz) => wcFormat(tz, { year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const myDay = dayOf(myTz);
  // (marked: the city of the PC's own time zone, whoever's PC it is; one that isn't in the list gets its own row at the
  // top, named after its zone: "America/Chicago" -> Chicago)
  const cities = WORLD_CITIES.some(([, z]) => z === myTz) || !myTz ? WORLD_CITIES
    : [[myTz.split('/').pop().replace(/_/g, ' '), myTz], ...WORLD_CITIES];
  const rows = cities.map(([city, tz]) => {
    let off, day, time, period;
    try { off = wcOffset(tz, now); day = dayOf(tz); [time, period] = clockText(now, tz); } catch (e) { return ''; }
    const rel = day === myDay ? 'Today' : day > myDay ? 'Tomorrow' : 'Yesterday';
    const diff = off - myOff;
    const h = Math.abs(diff) / 60;
    const dTxt = diff === 0 ? 'same time' : `${diff > 0 ? '+' : '−'}${Number.isInteger(h) ? h : h.toFixed(1)} h`;
    const me = tz === myTz;
    return `<div class="wr${me ? ' me' : ''}"><div class="wc"><b>${histEsc(city)}</b><small>${me ? 'Your time zone' : `${rel}, ${dTxt}`}</small></div>`
      + `<div class="wt">${time}${period ? `<i>${period}</i>` : ''}</div></div>`;
  }).join('');
  if (list._html !== rows) { list._html = rows; list.innerHTML = rows; }
}
function accButton() {
  let btn = document.querySelector('[data-tk-accbtn]');
  const cell = settings.accounts === false ? null : accFullscreenCell();
  // (no top bar: the switcher under the button goes with it; the one in the middle (the battle's pause menu) stays)
  if (!cell) { if (btn) btn.remove(); if (hud._accOpen && !document.querySelector('[data-tk-acc].tka-mid')) closeAccounts(); return; }
  // (the copied "F11" label shows the switcher's own key instead (0.2.18, his wish; F2 by default, none: no label))
  const keyLabel = (b) => {
    const k = keyText(ownKey('accountsKey', ACCOUNTS_KEY));
    const el = b._tkKeyEl;
    if (!el) return;
    if (!k) { if (el.style.display !== 'none') el.style.display = 'none'; return; }
    if (el.style.display) el.style.display = '';
    if (el._tkText.nodeValue !== k) el._tkText.nodeValue = k;
  };
  if (btn && btn.isConnected && btn.previousElementSibling === cell) { accLockLook(btn); keyLabel(btn); return; }
  if (btn) btn.remove();
  btn = cell.cloneNode(true);
  btn.setAttribute('data-tk-accbtn', '');

  btn.style.cursor = 'pointer';
  // (the copy's left line is double with the fullscreen cell's right one: without it then)
  const cs = getComputedStyle(cell);
  if (parseFloat(cs.borderRightWidth) > 0 && parseFloat(cs.borderLeftWidth) > 0) btn.style.borderLeft = 'none';
  // the copy's "F11" label: kept (its look), its text = the switcher's key; more than one: the others go
  const walk = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
  const f11 = [];
  while (walk.nextNode()) if (walk.currentNode.nodeValue.trim() === 'F11') f11.push(walk.currentNode);
  f11.forEach((t, i) => {
    let el = t.parentElement;
    while (el && el !== btn && el.parentElement !== btn && el.parentElement && el.parentElement.textContent.trim() === 'F11') el = el.parentElement;
    if (i === 0 && el && el !== btn) { btn._tkKeyEl = el; el._tkText = t; return; }
    if (el && el !== btn) el.remove(); else t.nodeValue = '';
  });
  keyLabel(btn);
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) btn.addEventListener(t, (e) => e.stopPropagation());
  btn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    // (also in a battle: switching is left out there, opening an account in a window and removing are not)
    if (hud._accOpen) closeAccounts(); else openAccounts();
  });
  cell.after(btn);
  accLockLook(btn);
  // the icon (in the page now: styles are computed there): the game's fullscreen icon swapped for a person
  const svg = btn.querySelector('svg'), img = btn.querySelector('img');
  let pic = svg || img || [...btn.querySelectorAll('*')].find((x) => { const cs = getComputedStyle(x); return (cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none') || (cs.backgroundImage && cs.backgroundImage !== 'none'); });
  if (pic) {
    const cs = getComputedStyle(pic);
    const masked = (cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none');
    const color = masked ? cs.backgroundColor : cs.color || '#fff';
    const box = document.createElement('span');
    box.style.cssText = `display:flex;align-items:center;justify-content:center;color:${color}`;
    const r = pic.getBoundingClientRect();
    box.style.width = `${Math.round(r.width) || 24}px`;
    box.style.height = `${Math.round(r.height) || 24}px`;
    box.innerHTML = ACC_ICON;
    pic.replaceWith(box);
  }
}
