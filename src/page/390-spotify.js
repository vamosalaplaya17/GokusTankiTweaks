/* ------------------------------------------------------------------ Spotify panel
 * F9 (settings.spotifyKey, caught in main.js) opens a small panel: the song playing on your Spotify
 * (cover, title, artists), time played / left (click the bar to jump), previous / play-pause / next,
 * shuffle, repeat (off, playlist, song) and the volume. Login and every Spotify call are in main.js
 * (spotify.js); this page only asks ('tk:spotify') and shows the answer. Draggable by its top bar
 * (settings.spotifyPos). Spotify is asked once a second while it's open; the bar runs on in between.
 */
// BEGIN shared Spotify panel
const SP_ICON = {
  note: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 6h2v12H6zM9.5 12 18 6v12z"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 5h4v14h-4zM13.5 5h4v14h-4z"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M10.59 9.17 5.41 4 4 5.41l5.17 5.17 1.42-1.41zM14.5 4l2.04 2.04L4 18.59 5.41 20 17.96 7.46 20 9.5V4h-5.5zm.33 9.41-1.41 1.41 3.13 3.13L14.5 20H20v-5.5l-2.04 2.04-3.13-3.13z"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z"/></svg>',
  vol: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>',
  mute: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.59 3L19 9.59 17.59 8.17 15.17 10.6 12.76 8.17 11.34 9.59 13.76 12l-2.42 2.41 1.42 1.42 2.41-2.42 2.42 2.42L19 14.41z"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 6h12v2H3zm0 5h12v2H3zm0 5h8v2H3zm14-10h4v2h-2v8.5a2.5 2.5 0 1 1-2-2.45z"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 21.35 10.55 20.03C5.4 15.36 2 12.27 2 8.5 2 5.41 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.41 22 8.5c0 3.77-3.4 6.86-8.55 11.54z"/></svg>',
  heartOff: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M16.5 3c-1.74 0-3.41.81-4.5 2.09C10.91 3.81 9.24 3 7.5 3 4.42 3 2 5.41 2 8.5c0 3.78 3.4 6.86 8.55 11.54L12 21.35l1.45-1.32C18.6 15.36 22 12.28 22 8.5 22 5.41 19.58 3 16.5 3zm-4.4 15.55-.1.1-.1-.1C7.14 14.24 4 11.39 4 8.5 4 6.5 5.5 5 7.5 5c1.54 0 3.04.99 3.57 2.36h1.87C13.46 5.99 14.96 5 16.5 5c2 0 3.5 1.5 3.5 3.5 0 2.89-3.14 5.74-7.9 10.05z"/></svg>',
};
const SP_CSS = `
[data-tk-spotify] { position: fixed; z-index: 2147480500; width: 340px; max-width: 100vw; max-height: calc(100vh - 8px); box-sizing: border-box;
  border-radius: 10px; overflow: hidden auto; font-family: RubikRegular, sans-serif;
  font-size: 13px; color: #fff; background: linear-gradient(180deg, #0f2533 0%, #08151d 100%); border: 1px solid rgba(255,255,255,.12);
  box-shadow: 0 14px 40px rgba(0,0,0,.6); user-select: none; opacity: 0; translate: 0 14px; transition: opacity .2s ease, translate .2s ease; }
[data-tk-spotify].tks-in { opacity: 1; translate: 0 0; }
[data-tk-spotify] * { box-sizing: border-box; }
[data-tk-spotify] svg { display: block; }
.tks-head { display: flex; align-items: center; gap: 8px; padding: 9px 10px 9px 12px; background: rgba(255,255,255,.04); cursor: move; }
.tks-head .tks-logo { flex: none; display: flex; width: 16px; height: 16px; color: #1ed760; }
.tks-head .tks-logo svg { width: 16px; height: 16px; }
.tks-head .tks-name { font-weight: 700; letter-spacing: .08em; font-size: 12px; }
.tks-head .tks-dev { flex: 1; min-width: 0; color: rgba(255,255,255,.45); font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tks-x { border: 0; background: transparent; color: rgba(255,255,255,.55); cursor: pointer; font: inherit; font-size: 15px; line-height: 1; padding: 3px 5px; border-radius: 4px; }
.tks-x:hover { color: #fff; background: rgba(255,255,255,.08); }
.tks-body { padding: 14px; }
.tks-song { display: flex; gap: 12px; align-items: center; }
.tks-cover { flex: none; width: 56px; height: 56px; border-radius: 5px; background: rgba(255,255,255,.06) center/cover no-repeat; display: flex; align-items: center; justify-content: center; color: rgba(255,255,255,.25); }
.tks-cover svg { width: 26px; height: 26px; }
.tks-title { font-weight: 700; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* (the heart: in / out of your Liked Songs, 0.2.20) */
.tks-like { flex: none; border: 0; background: transparent; padding: 4px; border-radius: 50%; display: flex; cursor: pointer; color: rgba(255,255,255,.55); transition: color .12s, transform .12s; }
.tks-like svg { width: 20px; height: 20px; }
.tks-like:hover { color: #fff; transform: scale(1.08); }
.tks-like.tks-on { color: #1ed760; }
.tks-like:disabled { opacity: .5; cursor: default; transform: none; }
.tks-artist { margin-top: 3px; color: rgba(255,255,255,.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tks-bar { position: relative; height: 14px; margin-top: 14px; cursor: pointer; }
.tks-bar::before { content: ""; position: absolute; left: 0; right: 0; top: 5px; height: 4px; border-radius: 2px; background: rgba(255,255,255,.14); }
.tks-fill { position: absolute; left: 0; top: 5px; height: 4px; border-radius: 2px; background: #fff; }
.tks-bar:hover .tks-fill { background: #1ed760; }
.tks-dot { position: absolute; top: 2px; width: 10px; height: 10px; margin-left: -5px; border-radius: 50%; background: #fff; opacity: 0; transition: opacity .12s; }
.tks-bar:hover .tks-dot { opacity: 1; }
.tks-times { display: flex; justify-content: space-between; font-size: 11px; color: rgba(255,255,255,.5); margin-top: 2px; }
.tks-ctrl { display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: 8px; }
.tks-b { position: relative; border: 0; background: transparent; color: rgba(255,255,255,.75); cursor: pointer; padding: 4px; border-radius: 50%; display: flex; transition: color .12s, transform .12s; }
.tks-b svg { width: 22px; height: 22px; }
.tks-b:hover { color: #fff; transform: scale(1.08); }
.tks-b.tks-sm svg { width: 18px; height: 18px; }
.tks-b.tks-on { color: #1ed760; }
.tks-b.tks-on::after { content: ""; position: absolute; left: 50%; bottom: -3px; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: #1ed760; }
.tks-b .tks-one { position: absolute; right: -1px; top: 0; font-size: 8px; font-weight: 700; background: #1ed760; color: #08151d; border-radius: 99px; padding: 0 3px; line-height: 11px; }
.tks-b.tks-big { width: 42px; height: 42px; align-items: center; justify-content: center; background: #fff; color: #08151d; }
.tks-b.tks-big:hover { background: #fff; color: #08151d; transform: scale(1.06); }
.tks-b.tks-big svg { width: 24px; height: 24px; }
.tks-vol { display: flex; align-items: center; gap: 8px; margin-top: 12px; color: rgba(255,255,255,.65); }
.tks-vol svg { width: 18px; height: 18px; flex: none; cursor: pointer; }
.tks-vol input { flex: 1; accent-color: #1ed760; cursor: pointer; height: 4px; }
.tks-vol .tks-pct { width: 30px; text-align: right; font-size: 11px; color: rgba(255,255,255,.5); }
.tks-msg { color: rgba(255,255,255,.7); line-height: 1.45; }
.tks-err { margin-top: 10px; font-size: 12px; color: rgb(255,140,140); min-height: 0; }
.tks-login { margin-top: 12px; width: 100%; border: 0; border-radius: 99px; padding: 10px; font: inherit; font-weight: 700; letter-spacing: .04em; cursor: pointer;
  background: #1ed760; color: #08151d; }
.tks-login:hover { background: #3be477; }
.tks-login:disabled { opacity: .6; cursor: default; }
.tks-link { margin-top: 10px; font-size: 11px; color: rgba(255,255,255,.45); cursor: pointer; text-decoration: underline; }
.tks-setup { margin-top: 12px; padding: 11px 12px 12px; border-radius: 8px; background: rgba(255,255,255,.045); border: 1px solid rgba(255,255,255,.08); }
.tks-setup .hd { color: #fff; font-size: 12px; font-weight: 700; letter-spacing: .03em; }
.tks-setup .why { margin-top: 3px; color: rgba(255,255,255,.55); font-size: 11.5px; line-height: 1.45; }
.tks-step { display: flex; gap: 9px; margin-top: 10px; color: rgba(255,255,255,.75); font-size: 12px; line-height: 1.45; }
.tks-step .n { flex: none; width: 18px; height: 18px; margin-top: 1px; border-radius: 50%; background: #1ed760; color: #06140b; font-size: 11px; font-weight: 700; display: flex; align-items: center; justify-content: center; }
.tks-step .t { flex: 1; min-width: 0; }
.tks-step b { color: #fff; font-weight: 600; }
.tks-step a { color: #1ed760; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.tks-uri { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin: 5px 0 4px; padding: 3px 3px 3px 8px; border-radius: 6px; background: rgba(0,0,0,.35); color: #fff; font-family: Consolas, monospace; font-size: 11px; user-select: text; }
.tks-uri button { flex: none; border: 0; border-radius: 4px; padding: 3px 8px; background: rgba(255,255,255,.12); color: #fff; font-family: RubikRegular, sans-serif; font-size: 10.5px; cursor: pointer; }
.tks-uri button:hover { background: rgba(255,255,255,.22); }
.tks-uri button.ok { background: rgba(30,215,96,.25); }
.tks-wait { margin-top: 10px; font-size: 12px; line-height: 1.45; color: rgba(255,255,255,.6); }
.tks-wait .tks-link { display: inline; margin: 0 0 0 4px; font-size: 12px; color: rgba(255,255,255,.85); }
.tks-links { display: flex; justify-content: space-between; gap: 10px; }
.tks-id { margin-top: 8px; width: 100%; padding: 7px 9px; border-radius: 6px; border: 1px solid rgba(255,255,255,.18); background: rgba(0,0,0,.25); color: #fff; font: inherit; font-size: 12px; outline: 0; user-select: text; }
/* (where the song plays from, and the playlists page, 0.2.17) */
.tks-ctx { display: flex; align-items: center; gap: 8px; margin-top: 12px; padding: 7px 9px; border-radius: 6px; cursor: pointer;
  background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.08); transition: background .12s, border-color .12s; }
.tks-ctx:hover { background: rgba(255,255,255,.09); border-color: rgba(30,215,96,.45); }
.tks-ctx .ic { flex: none; display: flex; color: #1ed760; }
.tks-ctx .ic svg { width: 16px; height: 16px; }
.tks-ctx .tx { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: rgba(255,255,255,.85); }
.tks-ctx .tx b { font-weight: 700; color: rgba(255,255,255,.5); font-size: 11px; letter-spacing: .06em; text-transform: uppercase; margin-right: 4px; }
.tks-ctx i { flex: none; font-style: normal; font-size: 10px; color: rgba(255,255,255,.5); }
.tks-ctx.open { background: rgba(255,255,255,.09); border-color: rgba(30,215,96,.45); }
/* (the playlists: a list that drops out of that row, over the panel, down or up, 0.3.1) */
[data-tk-spdrop] { position: fixed; z-index: 2147480501; display: flex; flex-direction: column; gap: 8px; padding: 8px; border-radius: 8px; box-sizing: border-box;
  font-family: RubikRegular, sans-serif; font-size: 13px; color: #fff; background: #0c1e2a; border: 1px solid rgba(30,215,96,.45);
  box-shadow: 0 14px 40px rgba(0,0,0,.65); user-select: none; }
@keyframes tkSpDropIn { from { opacity: 0; } to { opacity: 1; } }
@media (prefers-reduced-motion: no-preference) { [data-tk-spdrop] { animation: tkSpDropIn .12s ease-out; } }
[data-tk-spdrop].up { flex-direction: column-reverse; }
[data-tk-spdrop] * { box-sizing: border-box; }
[data-tk-spdrop] svg { display: block; }
.tks-pl-q { flex: none; width: 100%; height: 28px; padding: 0 9px; border-radius: 6px; border: 1px solid rgba(255,255,255,.18); background: rgba(0,0,0,.25);
  color: #fff; font: inherit; font-size: 12px; outline: 0; user-select: text; }
.tks-pl-q:focus { border-color: rgba(30,215,96,.6); }
.tks-pl-list { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: thin; }
.tks-pl-list .tks-login { margin-top: 8px; }
.tks-pl { display: flex; align-items: center; gap: 10px; padding: 5px 6px; border-radius: 6px; cursor: pointer; }
.tks-pl.hl { background: rgba(255,255,255,.08); }
.tks-pl.cur .n { color: #1ed760; }
.tks-pl .pc { flex: none; width: 40px; height: 40px; border-radius: 4px; background: rgba(255,255,255,.06) center/cover no-repeat; display: flex;
  align-items: center; justify-content: center; color: rgba(255,255,255,.25); }
.tks-pl .pc svg { width: 18px; height: 18px; }
.tks-pl .pc.liked { background: linear-gradient(135deg, #4818e8, #b5dace); color: white; }
.tks-pl .n { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tks-pl .m { margin-top: 2px; font-size: 11px; color: rgba(255,255,255,.45); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tks-pl-none { padding: 8px 6px; color: rgba(255,255,255,.5); }
.tks-foot { display: flex; justify-content: flex-end; margin-top: 10px; }
.tks-foot span { font-size: 11px; color: rgba(255,255,255,.35); cursor: pointer; }
.tks-foot span:hover { color: rgba(255,255,255,.7); text-decoration: underline; }
`;
const sp = { el: null, state: null, at: 0, timer: null, tick: null, busy: false, volUntil: 0, waiting: false, err: '', loginErr: '', idDraft: null, guide: false, checking: false, coverFor: null };
const spCall = (action, value) => ipcRenderer.invoke('tk:spotify', { action, value }).catch((e) => ({ error: String(e && e.message || e) }));
const spTime = (ms) => { const s = Math.max(0, Math.floor((ms || 0) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function toggleSpotify() { if (sp.el) closeSpotify(); else openSpotify(); }
/*
 * In battle with mouse controls the game holds the mouse (the browser's pointer lock): the panel lets
 * it go while it's open (you get a pointer) and gives it back when it's closed with F9 / ✕ / a click
 * outside the panel (that click closes it anywhere, 0.2.20).
 */
document.addEventListener('pointerlockchange', () => {
  if (sp.el && sp.lockEl && document.pointerLockElement) { sp.lockEl = null; closeSpotify(); }
});
function openSpotify() {
  if (sp.el || settings.spotify === false) return;
  try { const nn = root && root.querySelector('.tk-spnote'); if (nn) nn.classList.remove('in'); } catch (e) { /* no note */ }
  sp.lockEl = null;
  const held = !sp.layer && document.pointerLockElement;
  if (held) { sp.lockEl = held; try { document.exitPointerLock(); } catch (e) { /* nothing held */ } }
  if (!(sp.layer || document).getElementById('tk-spotify-css')) { const st = document.createElement('style'); st.id = 'tk-spotify-css'; st.textContent = SP_CSS; (sp.layer || document.head).append(st); }
  const el = document.createElement('div');
  el.setAttribute('data-tk-spotify', '');
  el.innerHTML = `<div class="tks-head"><span class="tks-logo">${SP_ICON.note}</span><span class="tks-name">SPOTIFY</span><span class="tks-dev"></span>`
    + '<button type="button" class="tks-x">✕</button></div><div class="tks-body"></div>';
  spShield(el);
  // (a clicked button / the volume slider doesn't keep the keyboard: the keys go on driving the tank; text fields keep it)
  el.addEventListener('click', () => setTimeout(spDropFocus, 0));
  el.addEventListener('change', () => setTimeout(spDropFocus, 0));
  el.querySelector('.tks-x').addEventListener('click', closeSpotify);
  // dragged by its top bar; the place is kept
  const head = el.querySelector('.tks-head');
  head.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    sp.cancelDrag?.();
    if (sp.layer) head.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      el.style.bottom = 'auto';
      spFit(ev.clientX - dx, ev.clientY - dy);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', stop, true);
      window.removeEventListener('blur', stop);
      sp.cancelDrag = null;
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      stop();
      // (only dragged: just a click on the bar saved no height, and from the next start the panel opened below the screen, 0.3.0)
      const x = parseFloat(el.style.left), y = parseFloat(el.style.top);
      if (Number.isFinite(x) && Number.isFinite(y)) { settings.spotifyPos = { x, y, v: 2 }; save(); }
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', stop, true);
    window.addEventListener('blur', stop);
    sp.cancelDrag = stop;
  });
  // where it was dragged to; else at the bottom in the middle (above the game's info line)
  // (places from before 0.2.25 (no v) dropped once: back to the default, his wish with the bigger login page)
  const sv = settings.spotifyPos, pos = sv && sv.v === 2 && Number.isFinite(sv.x) && Number.isFinite(sv.y) ? sv : null;
  if (pos && pos.x >= 0 && pos.x < innerWidth - 60 && pos.y >= 0 && pos.y < innerHeight - 40) { el.style.left = `${pos.x}px`; el.style.top = `${pos.y}px`; }
  else { el.style.left = '0px'; el.style.bottom = '40px'; }
  (sp.layer || document.body).append(el);
  // (slides up and fades in)
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('tks-in')));
  sp.el = el;
  if (sp.onPanel) sp.onPanel(true);
  // Loading, the player, login and errors all have different heights. Fit before paint on each size change.
  sp.size = new ResizeObserver(() => {
    if (sp.el !== el) return;
    spFit();
    if (sp.pl) spPlPlace(sp.pl.el, sp.pl.row);
  });
  sp.size.observe(el);
  sp.err = '';
  spRender();
  spPoll();
  sp.tick = setInterval(spProgress, 250);
  window.addEventListener('pointerdown', spOutside, true);
}
/*
 * The game below gets none of the panel's (and its playlist list's) clicks, wheel or typing. A key / button RELEASE is kept
 * from it only when the panel had its press: W held, a click on the panel (its button takes the focus), W let go = the
 * release went to the panel and the game drove on by itself (his find, 0.2.20).
 */
function spShield(el) {
  const downs = new Set();
  for (const t of ['mousedown', 'pointerdown', 'click', 'wheel', 'contextmenu', 'keypress']) el.addEventListener(t, (e) => e.stopPropagation());
  // (only a fresh press counts: W held from before sends repeats to a focused panel button, and counting those kept W's
  // release from the game again, his 2nd find)
  el.addEventListener('keydown', (e) => { if (!e.repeat) downs.add(`k${e.code}`); e.stopPropagation(); });
  el.addEventListener('pointerdown', (e) => downs.add(`p${e.button}`));
  el.addEventListener('mousedown', (e) => downs.add(`m${e.button}`));
  el.addEventListener('keyup', (e) => { if (downs.delete(`k${e.code}`)) e.stopPropagation(); });
  el.addEventListener('pointerup', (e) => { if (downs.delete(`p${e.button}`)) e.stopPropagation(); });
  el.addEventListener('mouseup', (e) => { if (downs.delete(`m${e.button}`)) e.stopPropagation(); });
}
// (a click anywhere outside the panel closes it (his wish, 0.2.20); the click itself still goes to the game. The playlist
// list is part of it; a click beside the list, on the panel, closes only the list)
function spOutside(e) {
  if (!sp.el) { window.removeEventListener('pointerdown', spOutside, true); return; }
  const path = e.composedPath();
  const o = sp.pl;
  if (o && path.includes(o.el)) return;
  if (o && !path.includes(o.row)) spPlClose(); // (its row: the row's own click closes it)
  if (path.includes(sp.el)) return;
  closeSpotify();
}
/** The keyboard out of the panel, unless a text field has it (search, Client ID). */
function spDropFocus(always = false) {
  const a = (sp.layer || document).activeElement;
  const el = sp.el || a && a.closest && a.closest('[data-tk-spotify]');
  if (!a || !el || !el.contains(a)) return;
  if (!always && a.tagName === 'INPUT' && a.type !== 'range') return;
  try { a.blur(); } catch (e) { /* stays */ }
}
function closeSpotify() {
  sp.cancelDrag?.();
  sp.checking = false;
  sp.poll = null;
  window.removeEventListener('pointerdown', spOutside, true);
  if (sp.size) { sp.size.disconnect(); sp.size = null; }
  spDropFocus(true);
  clearTimeout(sp.timer); clearInterval(sp.tick);
  spPlClose(); // (the playlist list goes with it)
  // the mouse back to the game (it held it when the panel opened)
  const lockEl = sp.lockEl;
  sp.lockEl = null;
  if (lockEl && lockEl.isConnected && !document.pointerLockElement) {
    try {
      const r = lockEl.requestPointerLock();
      if (r && r.catch) r.catch((e) => ipcRenderer.send('tk:log', `spotify: mouse back to the game refused: ${e && e.message}`));
    } catch (e) { ipcRenderer.send('tk:log', `spotify: mouse back to the game failed: ${e && e.message}`); }
  }
  // (slides down and fades out, then goes)
  const el = sp.el;
  if (el) { el.classList.remove('tks-in'); el.style.pointerEvents = 'none'; setTimeout(() => el.remove(), 220); }
  sp.el = null;
  if (sp.onPanel) sp.onPanel(false);
}
async function spPoll() {
  clearTimeout(sp.timer);
  if (!sp.el) return;
  const poll = sp.poll = { like: sp.lastLike };
  const s = await spCall('state');
  if (!sp.el || poll !== sp.poll) return;
  let wait = 1000;
  // (Spotify says wait: main.js sends nothing until then, so asking it costs nothing; every 30 s at most, the time left in
  // the text stays right and a wait of hours can't overflow the timer, 0.3.1)
  if (s && s.retryAfter) wait = Math.min(30000, Math.max(1000, s.retryAfter * 1000));
  // (a like on its way: the heart stays as clicked, the answer may still be the old one)
  if (s && !s.error && (sp.liking || poll.like !== sp.lastLike) && sp.state && s.uri === sp.state.uri) s.liked = sp.state.liked;
  if (s && !s.error) {
    if (s.canVolume && s.volume != null && sp.volTarget != null && (sp.volSending || sp.volTimer || Date.now() < sp.volUntil)) s.volume = sp.volTarget;
    sp.state = s; sp.at = Date.now();
    if (!(sp.errUntil > sp.at)) sp.err = '';
  } else if (s && s.error) { sp.state = { ...(sp.state || {}), loggedIn: s.loggedIn !== false }; sp.err = s.error; }
  spRender();
  sp.timer = setTimeout(spPoll, wait);
}
// A successful poll right after a refused command used to clear its message before you could read it.
function spActionError(message) {
  sp.err = message;
  sp.errUntil = Date.now() + 4000;
  spRender();
}
/** A button's action, then the state again soon (Spotify needs a moment). */
async function spDo(action, value, optimistic) {
  const el = sp.el;
  if (optimistic) { sp.poll = null; clearTimeout(sp.timer); }
  if (optimistic && sp.state) { optimistic(sp.state); sp.at = Date.now(); spRender(); }
  const r = await spCall(action, value);
  if (!el || el !== sp.el) return;
  if (r && r.error) spActionError(r.error);
  else sp.errUntil = 0;
  clearTimeout(sp.timer);
  sp.timer = setTimeout(spPoll, 350);
}
// Send the first movement immediately. While Spotify catches up, keep just the latest
// position. Mute uses the same queue so an old slider request can't undo it.
function spVolume(value) {
  sp.volTarget = value;
  sp.volUntil = Date.now() + 1500;
  if (sp.state) sp.state.volume = value;
  spVolumeSend();
}
async function spVolumeSend() {
  if (sp.volSending || sp.volTimer) return;
  const wait = (sp.volAfter || 0) - Date.now();
  if (wait > 0) {
    sp.volTimer = setTimeout(() => { sp.volTimer = null; spVolumeSend(); }, wait);
    return;
  }
  sp.volSending = true;
  sp.volAfter = Date.now() + 200;
  const value = sp.volTarget;
  try { await spDo('volume', value); }
  finally {
    sp.volSending = false;
    if (value !== sp.volTarget) spVolumeSend();
  }
}
function spDrawVolume(body, value) {
  const box = body.querySelector('.tks-vol'), vol = box.querySelector('input');
  if (+vol.value !== value) vol.value = value;
  box.querySelector('.tks-pct').textContent = `${value}%`;
  const mute = box.querySelector('[data-mute]'), icon = value === 0 ? 'mute' : 'vol';
  if (mute._k !== icon) { mute._k = icon; mute.innerHTML = SP_ICON[icon]; }
}
function spProgress() {
  const s = sp.state;
  if (!sp.el || !s || !s.active || !s.duration) return;
  const now = Math.min(s.duration, s.progress + (s.playing ? Date.now() - sp.at : 0));
  const fill = sp.el.querySelector('.tks-fill'), dot = sp.el.querySelector('.tks-dot'), t = sp.el.querySelectorAll('.tks-times span');
  const pct = `${(100 * now) / s.duration}%`;
  if (fill) fill.style.width = pct;
  if (dot) dot.style.left = pct;
  if (t.length === 2) { t[0].textContent = spTime(now); t[1].textContent = `-${spTime(s.duration - now)}`; }
}
function spFit(x, y) {
  const el = sp.el;
  if (!el) return;
  // Layout sizes ignore the slide-in animation. Keep the default bottom anchor until dragged.
  const right = Math.max(0, innerWidth - el.offsetWidth), bottom = Math.max(0, innerHeight - el.offsetHeight);
  if (y == null && !el.style.top) {
    const room = sp.room ? sp.room() : innerWidth;
    el.style.left = `${Math.round(Math.max(0, room - el.offsetWidth) / 2)}px`;
    el.style.bottom = `${Math.min(sp.layer ? 92 : 40, bottom)}px`;
    return;
  }
  el.style.left = `${Math.max(0, Math.min(right, x ?? parseFloat(el.style.left)))}px`;
  el.style.top = `${Math.max(0, Math.min(bottom - 8, y ?? parseFloat(el.style.top)))}px`;
}
function spRender() {
  spDraw();
  spPlSync();
}
function spDraw() {
  const el = sp.el;
  if (!el) return;
  const body = el.querySelector('.tks-body');
  const s = sp.state;
  el.querySelector('.tks-dev').textContent = s && s.device ? `· ${s.device}` : '';
  const err = sp.err ? `<div class="tks-err">${histEsc(sp.err)}</div>` : '';
  // not logged in: the login. The Client ID field always shows (0.2.25, his friend's setup: it hid behind a link that was
  // gone once a login waited, and showed the client's own app's ID): every user's own Spotify app (his call: the client has
  // none). Waiting: Cancel (a Spotify error page never answers). Login errors stay until the next try.
  if (s && s.loggedIn === false) {
    if (sp.layer) {
      body._key = 'replay-login';
      body.innerHTML = '<div class="tks-msg">Log in to Spotify from F9 in the game window.</div>';
      return;
    }
    sp.lists = null;
    if (s.refused && !sp.waiting) sp.loginErr = s.refused;
    const lerr = sp.loginErr ? `<div class="tks-err">${histEsc(sp.loginErr)}</div>` : '';
    const key = `login|${sp.waiting}|${sp.loginErr || ''}|${!!sp.guide}|${s.clientId || ''}`;
    if (body._key === key) return;
    const was = body.querySelector('.tks-id');
    if (was) sp.idDraft = was.value;
    body._key = key;
    const idv = sp.idDraft != null ? sp.idDraft : (s.clientId || '');
    // (what a Client ID is and how to get one, right here: without it the field meant nothing to a new user, his find;
    // shown until an ID was saved once)
    const step = (n, t) => `<div class="tks-step"><span class="n">${n}</span><span class="t">${t}</span></div>`;
    // (the steps also on request: "Setup steps" under the field, 0.2.25 his find: a wrong ID left no way back to them)
    const steps = s.clientId && !sp.guide ? '' : '<div class="tks-setup"><div class="hd">One-time setup · about 2 minutes</div>'
      + '<div class="why">Spotify lets programs reach your account only through an “app” you register yourself (free). Its Client ID connects this panel to you.</div>'
      + step(1, 'Open the <a data-dash>Spotify Developer Dashboard</a> and log in.')
      + step(2, '<b>Create app</b> with any name and description. Add this <b>Redirect URI</b>:'
        + '<span class="tks-uri">http://127.0.0.1:43821/callback<button type="button" data-copyuri>Copy</button></span>Tick <b>Web API</b>, then <b>Save</b>.')
      + step(3, 'In the app’s <b>Settings</b>, copy the <b>Client ID</b> and paste it below.')
      + '</div>';
    body.innerHTML = '<div class="tks-msg">Show and control what you play on Spotify (Premium) right here in the game.</div>' + steps
      + `<input class="tks-id" data-tk-input spellcheck="false" placeholder="Client ID of your Spotify app" value="${histEsc(idv)}"${sp.waiting ? ' disabled' : ''}>`
      + `<div class="tks-links">${s.clientId ? `<span class="tks-link" data-guide>${sp.guide ? 'Hide setup steps' : 'Setup steps'}</span>` : ''}<span class="tks-link" data-howto>Full guide and help</span></div>`
      + `<button type="button" class="tks-login"${idv.trim() && !sp.waiting ? '' : ' disabled'}>${sp.waiting ? 'Waiting for the login…' : 'Log in with Spotify'}</button>`
      // (waiting: the same page, only the button and a note change: a page of its own made the panel jump small and back
      // during the quick Client ID check, his find)
      + (sp.waiting ? '<div class="tks-wait">Log in on the Spotify page in your browser, then come back here. An error page there? Cancel, then check the Redirect URI in your app’s settings. <span class="tks-link" data-cancel>Cancel</span></div>' : lerr);
    // (greyed while the field is empty: your own app's Client ID is needed)
    const btn = body.querySelector('.tks-login');
    const cancel = body.querySelector('[data-cancel]');
    if (cancel) cancel.addEventListener('click', () => { spCall('cancel'); });
    body.querySelector('.tks-id').addEventListener('input', (e) => {
      sp.checking = false;
      btn.disabled = sp.waiting || !e.target.value.trim();
    });
    const go = async () => {
      const id = body.querySelector('.tks-id');
      if (sp.waiting || sp.checking || !id || !id.value.trim()) return;
      sp.idDraft = id ? id.value : '';
      // (the Client ID checked first, the page left as it is meanwhile (only the button greyed): a wrong ID's answer
      // comes in a moment, the waiting note flashed for a frame before the error, his find)
      const check = sp.checking = {};
      btn.disabled = true;
      const c = await spCall('check', sp.idDraft);
      if (sp.checking !== check || sp.el !== el) return;
      sp.checking = false;
      if (!id.isConnected) return;
      if (!c || c.error) { sp.loginErr = (c && c.error) || 'No answer. Try again.'; btn.disabled = false; spRender(); return; }
      sp.waiting = true; sp.loginErr = ''; spRender();
      const r = await spCall('login', sp.idDraft);
      sp.waiting = false;
      if (r && r.error) sp.loginErr = r.error;
      if (r && r.ok) { sp.idDraft = null; sp.loginErr = ''; }
      spPoll();
    };
    body.querySelector('.tks-login').addEventListener('click', go);
    body.querySelector('.tks-id')._onEnter = go;
    body.querySelector('[data-howto]').addEventListener('click', () => window.open(`${RELEASES.slice(0, -'/releases'.length)}#spotify-panel`));
    const gl = body.querySelector('[data-guide]');
    if (gl) gl.addEventListener('click', () => { sp.guide = !sp.guide; spRender(); });
    const dash = body.querySelector('[data-dash]');
    if (dash) dash.addEventListener('click', () => window.open('https://developer.spotify.com/dashboard'));
    const cu = body.querySelector('[data-copyuri]');
    if (cu) cu.addEventListener('click', () => { ipcRenderer.send('tk:copy', 'http://127.0.0.1:43821/callback'); cu.textContent = 'Copied'; cu.classList.add('ok'); setTimeout(() => { cu.textContent = 'Copy'; cu.classList.remove('ok'); }, 1500); });
    return;
  }
  if (!s) { if (body._key !== 'wait') { body._key = 'wait'; body.innerHTML = '<div class="tks-msg">Asking Spotify…</div>'; } return; }
  if (!s.active || !s.title) {
    // (Play on this PC, 0.2.17, his wish: Spotify open but nothing played since its start counts as no device at all;
    // the button moves playback to this PC's Spotify and starts it, the app started first if it isn't running)
    const key = `idle|${sp.err}|${sp.waking}`;
    if (body._key === key) return;
    body._key = key;
    body.innerHTML = '<div class="tks-msg">Nothing is playing right now.</div>'
      + `<button type="button" class="tks-login tks-wake"${sp.waking ? ' disabled' : ''}>${sp.waking ? 'Starting Spotify…' : 'Play on this PC'}</button>`
      + `<div class="tks-ctx" data-lists><span class="ic">${SP_ICON.list}</span><span class="tx">Choose a playlist</span><i>▾</i></div>` + err
      + '<div class="tks-foot"><span data-out>Log out</span></div>';
    body.querySelector('[data-lists]').addEventListener('click', (e) => spPlToggle(e.currentTarget));
    body.querySelector('.tks-wake').addEventListener('click', async () => {
      sp.waking = true; sp.err = ''; spRender();
      const r = await spCall('wake');
      sp.waking = false;
      if (r && r.error) spActionError(r.error);
      spPoll();
    });
    body.querySelector('[data-out]').addEventListener('click', async () => { await spCall('logout'); sp.state = null; spPoll(); });
    return;
  }
  // the player (built once, then only updated)
  if (body._key !== 'player') {
    body._key = 'player';
    body.innerHTML = '<div class="tks-song"><div class="tks-cover"></div><div style="min-width:0;flex:1"><div class="tks-title"></div><div class="tks-artist"></div></div><button type="button" class="tks-like"></button></div>'
      + '<div class="tks-bar"><div class="tks-fill"></div><div class="tks-dot"></div></div><div class="tks-times"><span></span><span></span></div>'
      + `<div class="tks-ctrl"><button type="button" class="tks-b tks-sm" data-a="shuffle">${SP_ICON.shuffle}</button>`
      + `<button type="button" class="tks-b" data-a="prev">${SP_ICON.prev}</button>`
      + '<button type="button" class="tks-b tks-big" data-a="play"></button>'
      + `<button type="button" class="tks-b" data-a="next">${SP_ICON.next}</button>`
      + `<button type="button" class="tks-b tks-sm" data-a="repeat">${SP_ICON.repeat}</button></div>`
      + `<div class="tks-vol"><span data-mute></span><input type="range" min="0" max="100" step="1" data-tk-input><span class="tks-pct"></span></div>`
      + `<div class="tks-ctx" data-lists><span class="ic">${SP_ICON.list}</span><span class="tx"></span><i>▾</i></div>`
      + '<div class="tks-err"></div><div class="tks-foot"><span data-out>Log out</span></div>';
    body.querySelector('[data-lists]').addEventListener('click', (e) => spPlToggle(e.currentTarget));
    body.querySelector('.tks-bar').addEventListener('click', (e) => {
      const st = sp.state; if (!st || !st.duration) return;
      const r = e.currentTarget.getBoundingClientRect();
      const ms = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * st.duration);
      spDo('seek', ms, (x) => { x.progress = ms; });
    });
    body.querySelector('[data-a="play"]').addEventListener('click', () => { const p = sp.state && sp.state.playing; spDo(p ? 'pause' : 'play', null, (x) => { x.progress = x.progress + (x.playing ? Date.now() - sp.at : 0); x.playing = !p; }); });
    body.querySelector('.tks-like').addEventListener('click', spLike);
    body.querySelector('[data-a="prev"]').addEventListener('click', () => spDo('prev'));
    body.querySelector('[data-a="next"]').addEventListener('click', () => spDo('next'));
    body.querySelector('[data-a="shuffle"]').addEventListener('click', () => { const v = !(sp.state && sp.state.shuffle); spDo('shuffle', v, (x) => { x.shuffle = v; }); });
    // repeat: off -> the playlist -> this song -> off (as in Spotify)
    body.querySelector('[data-a="repeat"]').addEventListener('click', () => { const order = ['off', 'context', 'track']; const v = order[(order.indexOf(sp.state && sp.state.repeat) + 1) % 3]; spDo('repeat', v, (x) => { x.repeat = v; }); });
    const vol = body.querySelector('.tks-vol input');
    vol.addEventListener('input', () => {
      spVolume(+vol.value);
      spDrawVolume(body, +vol.value);
    });
    // the speaker: mute, and back to the volume before
    body.querySelector('[data-mute]').addEventListener('click', () => {
      const cur = sp.state ? sp.state.volume : 0;
      const v = cur > 0 ? 0 : (sp.lastVol || 50);
      if (cur > 0) sp.lastVol = cur;
      spVolume(v);
      spDrawVolume(body, v);
    });
    body.querySelector('[data-out]').addEventListener('click', async () => { await spCall('logout'); sp.state = null; spPoll(); });
  }
  body.querySelector('.tks-title').textContent = s.title;
  body.querySelector('.tks-artist').textContent = s.artists;
  // the cover: Spotify's picture; if the page can't load it, fetched by main.js. (Kept per cover box:
  // a reopened panel has a new, empty one)
  const cv = body.querySelector('.tks-cover');
  if (cv._for !== s.cover) {
    cv._for = s.cover;
    cv.innerHTML = SP_ICON.note;
    cv.style.backgroundImage = '';
    if (s.cover) {
      const want = s.cover;
      const img = new Image();
      img.onload = () => { if (cv._for === want) { cv.innerHTML = ''; cv.style.backgroundImage = `url("${want}")`; } };
      img.onerror = async () => {
        const r = await spCall('cover', want);
        if (r && r.data && cv._for === want) { cv.innerHTML = ''; cv.style.backgroundImage = `url("${r.data}")`; }
        else if (cv._for === want) ipcRenderer.send('tk:log', `spotify: cover failed ${want} ${r && r.error}`);
      };
      img.src = want;
    }
  }
  const heart = body.querySelector('.tks-like');
  heart.style.display = s.canLike ? '' : 'none';
  const hk = s.liked ? 'heart' : 'heartOff';
  if (heart._k !== hk) { heart._k = hk; heart.innerHTML = SP_ICON[hk]; }
  heart.classList.toggle('tks-on', !!s.liked);
  heart.disabled = !!sp.liking;
  const play = body.querySelector('[data-a="play"]');
  const pk = s.playing ? 'pause' : 'play';
  if (play._k !== pk) { play._k = pk; play.innerHTML = SP_ICON[pk];  }
  body.querySelector('[data-a="shuffle"]').classList.toggle('tks-on', !!s.shuffle);
  const rep = body.querySelector('[data-a="repeat"]');
  rep.classList.toggle('tks-on', s.repeat !== 'off');
  const one = rep.querySelector('.tks-one');
  if (s.repeat === 'track' && !one) rep.insertAdjacentHTML('beforeend', '<span class="tks-one">1</span>');
  if (s.repeat !== 'track' && one) one.remove();
  
  const volBox = body.querySelector('.tks-vol');
  volBox.style.display = s.canVolume && s.volume != null ? '' : 'none';
  if (s.volume != null) spDrawVolume(body, s.volume);
  // where the song plays from (Spotify's context): the playlist's / album's name; a single song: an invitation to pick one
  const c = s.context;
  const kind = c ? SP_CTX[c.type] || '' : '';
  // (a name Spotify won't give: its own playlists (ids "37i9dQZF1…": This Is, Daily Mix, radios) can't be read by apps
  // since late 2024; then "by Spotify", else just the kind, 0.2.17)
  const byS = c && c.type === 'playlist' && /:37i9dQZF1/.test(c.uri);
  const ctxHtml = !c ? 'Choose a playlist' : c.type === 'collection' ? '<b>Liked Songs</b>'
    : `<b>${histEsc(kind)}</b>${c.name ? histEsc(c.name) : byS ? '<span style="color:rgba(255,255,255,.55)">by Spotify</span>' : ''}`;
  const ctxEl = body.querySelector('.tks-ctx .tx');
  if (ctxEl && ctxEl._html !== ctxHtml) { ctxEl._html = ctxHtml; ctxEl.innerHTML = ctxHtml; }
  body.querySelector('.tks-err').textContent = sp.err || '';
  spProgress();
}
/*
 * The heart (0.2.20, his wish): the song into / out of your Liked Songs, shown at once. A login from before 0.2.20 lacks
 * the permission: Spotify's login page opens (as "Log in again" on the playlists page), then the like is sent.
 */
async function spLike() {
  const s = sp.state;
  if (!s || !s.uri || sp.liking) return;
  const uri = s.uri, on = !s.liked;
  sp.liking = true;
  s.liked = on; sp.err = ''; spRender();
  let r = await spCall('like', { uri, on });
  if (r && r.needLogin) {
    sp.err = 'Liking songs needs one more permission: log in on the Spotify page that opened in your browser.';
    spRender();
    const l = await spCall('login');
    r = l?.ok ? await spCall('like', { uri, on }) : l;
    if (r && r.needLogin) r = { error: 'Spotify didn’t give the permission.' };
  }
  sp.liking = false;
  sp.lastLike = {};
  if (r && r.ok) sp.listsAt = 0;
  if (sp.state && sp.state.uri === uri) sp.state.liked = r && r.ok ? r.liked : !on;
  sp.err = r && r.error ? r.error : '';
  spRender();
}
const SP_CTX = { playlist: 'Playlist', album: 'Album', artist: 'Artist', show: 'Podcast' };
/*
 * The panel's playlists (0.2.17, his wish; 0.3.1, his wish: no page of its own any more): a click on the playlist row drops
 * a list out of it, over the panel: down when there's room below the row, else up (then the search field is at its bottom,
 * next to the row, so it stays put while the list gets shorter). Your playlists (cover, name, songs, owner) with a search;
 * arrows + Enter or a click plays one from its start (next / back / shuffle then stay in it). The one playing is green.
 * Closed by the row again, Esc in the empty search, a click beside it. A login from before 0.2.17 lacks the permission: a
 * button to log in again. sp.pl = { el, row, rows (shown), hl, io (covers of the rows in view), cur }.
 */
function spPlToggle(row) { if (sp.pl) spPlClose(); else spPlOpen(row); }
function spPlOpen(row) {
  const d = document.createElement('div');
  d.setAttribute('data-tk-spdrop', '');
  d.innerHTML = '<input class="tks-pl-q" data-tk-input spellcheck="false" placeholder="Search playlists">'
    + '<div class="tks-pl-list"><div class="tks-pl-none">Loading playlists…</div></div>';
  spShield(d);
  spPlPlace(d, row);
  (sp.layer || document.body).append(d);
  sp.pl = { el: d, row, rows: [], hl: -1, io: null, cur: null };
  row.classList.add('open');
  const q = d.querySelector('.tks-pl-q');
  q.addEventListener('input', () => spListsFill());
  q._onEscape = () => { if (q.value) { q.value = ''; spListsFill(); } else spPlClose(); };
  q._onEnter = () => { const p = sp.pl && sp.pl.rows[sp.pl.hl]; if (p) spListsPlay(p.uri); };
  q._onKey = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); spListsMove(e.key === 'ArrowDown' ? 1 : -1); } };
  setTimeout(() => { try { q.focus(); } catch (e) { /* */ } }, 0);
  spListsLoad();
}
function spPlPlace(d, row) {
  const r = row.getBoundingClientRect();
  const below = innerHeight - r.bottom - 12, above = r.top - 12;
  const up = below < 380 && above > below;
  d.classList.toggle('up', up);
  d.style.left = `${Math.round(r.left)}px`;
  d.style.width = `${Math.round(r.width)}px`;
  d.style.maxHeight = `${Math.min(380, up ? above : below)}px`;
  d.style.bottom = up ? `${Math.round(innerHeight - r.top + 4)}px` : '';
  d.style.top = up ? '' : `${Math.round(r.bottom + 4)}px`;
}
function spPlClose() {
  const o = sp.pl;
  if (!o) return;
  sp.pl = null;
  if (o.io) o.io.disconnect();
  o.row.classList.remove('open');
  o.el.remove();
}
/** After the panel was drawn: the list goes when its row did (another page of the panel); the playing one green. */
function spPlSync() {
  const o = sp.pl;
  if (!o) return;
  if (!sp.el || !o.row.isConnected) { spPlClose(); return; }
  const cur = sp.state && sp.state.context ? sp.state.context.uri : null;
  if (cur === o.cur) return;
  o.cur = cur;
  o.el.querySelectorAll('.tks-pl').forEach((x) => x.classList.toggle('cur', x.dataset.uri === cur));
}
window.addEventListener('resize', () => { spPlClose(); spFit(); });
async function spListsLoad() {
  const o = sp.pl;
  if (!o) return;
  const box = o.el.querySelector('.tks-pl-list');
  // (the list from before is there at once; asked again when it's older than 10 s (a playlist made meanwhile shows), and
  // drawn again only if something changed)
  if (sp.lists) spListsFill();
  if (sp.lists && Date.now() - sp.listsAt < 10000) return;
  const r = await spCall('playlists');
  if (sp.pl !== o) return;
  if (r && r.needLogin) {
    box.innerHTML = '<div class="tks-msg">To show your playlists, log in to Spotify once more (it asks for one more permission).</div>'
      + '<button type="button" class="tks-login">Log in again</button><div class="tks-err"></div>';
    box.querySelector('.tks-login').addEventListener('click', async (e) => {
      const b = e.currentTarget;
      b.disabled = true; b.textContent = 'Waiting for the login…';
      const l = await spCall('login');
      if (sp.pl !== o) return;
      if (l && l.error) { b.disabled = false; b.textContent = 'Log in again'; box.querySelector('.tks-err').textContent = l.error; return; }
      sp.lists = null;
      box.innerHTML = '<div class="tks-pl-none">Loading playlists…</div>';
      spListsLoad();
    });
    return;
  }
  if (!r || r.error || !r.list) {
    // (no answer this time: the list from before stays)
    if (!sp.lists) box.innerHTML = `<div class="tks-pl-none">${histEsc((r && r.error) || 'Couldn’t load your playlists.')}</div>`;
    return;
  }
  const same = !!sp.lists && JSON.stringify(sp.lists) === JSON.stringify(r.list);
  sp.lists = r.list;
  sp.listsAt = Date.now();
  if (!same) spListsFill(true);
}
// (keep: the same list drawn again with what Spotify has now: where you scrolled to and the marked row stay)
function spListsFill(keep = false) {
  const o = sp.pl;
  if (!o || !sp.lists) return;
  const box = o.el.querySelector('.tks-pl-list'), q = o.el.querySelector('.tks-pl-q');
  const words = String(q ? q.value : '').toLowerCase().split(/\s+/).filter(Boolean);
  const rows = sp.lists.filter((p) => words.every((w) => `${p.name} ${p.owner}`.toLowerCase().includes(w)));
  const was = keep && o.rows[o.hl] ? o.rows[o.hl].uri : null, top = box.scrollTop;
  o.rows = rows;
  const cur = sp.state && sp.state.context ? sp.state.context.uri : null;
  o.cur = cur;
  if (o.io) { o.io.disconnect(); o.io = null; }
  box.textContent = '';
  if (!rows.length) { box.innerHTML = `<div class="tks-pl-none">${sp.lists.length ? 'No playlist matches.' : 'You have no playlists yet.'}</div>`; o.hl = -1; return; }
  // (covers only of the rows in view and near it: with hundreds of playlists every picture was loaded at once)
  const io = new IntersectionObserver((es) => {
    for (const e of es) { if (e.isIntersecting) { io.unobserve(e.target); spCoverInto(e.target.querySelector('.pc'), e.target._cover); } }
  }, { root: box, rootMargin: '200px 0px' });
  o.io = io;
  rows.forEach((p, i) => {
    const el = document.createElement('div');
    el.className = `tks-pl${p.uri === cur ? ' cur' : ''}`;
    el.dataset.uri = p.uri;
    const meta = [p.count != null ? `${p.count} song${p.count === 1 ? '' : 's'}` : '', p.owner].filter(Boolean).join(' · ');
    const cover = p.type === 'collection' ? `<div class="pc liked">${SP_ICON.heart}</div>` : `<div class="pc">${SP_ICON.list}</div>`;
    el.innerHTML = `${cover}<div style="min-width:0;flex:1"><div class="n">${histEsc(p.name || 'Playlist')}</div><div class="m">${histEsc(meta)}</div></div>`;
    el.addEventListener('click', () => spListsPlay(p.uri));
    el.addEventListener('mousemove', () => { if (sp.pl === o && o.hl !== i) spListsHl(i, false); });
    if (p.cover) { el._cover = p.cover; io.observe(el); }
    box.append(el);
  });
  if (was) {
    box.scrollTop = top;
    spListsHl(Math.max(0, rows.findIndex((p) => p.uri === was)), false);
    return;
  }
  // (the highlight: on the one playing when not searching, else the first match)
  const at = words.length ? 0 : Math.max(0, rows.findIndex((p) => p.uri === cur));
  spListsHl(at, true);
  if (words.length) box.scrollTop = 0;
}
function spListsHl(i, scroll) {
  const o = sp.pl;
  if (!o) return;
  const els = o.el.querySelector('.tks-pl-list').children;
  if (els[o.hl]) els[o.hl].classList.remove('hl');
  if (els[i]) els[i].classList.add('hl');
  o.hl = i;
  if (scroll && els[i]) els[i].scrollIntoView({ block: 'nearest' });
}
function spListsMove(d) {
  const o = sp.pl;
  const n = o ? o.rows.length : 0;
  if (!n) return;
  spListsHl(Math.min(n - 1, Math.max(0, (o.hl < 0 ? -1 : o.hl) + d)), true);
}
function spListsPlay(uri) {
  spPlClose();
  if (sp.lists?.some((p) => p.uri === uri && p.type === 'collection' && p.count === 0)) return spActionError('No liked songs yet.');
  sp.err = '';
  spRender();
  spDo('playContext', uri);
}
/** A Spotify picture into a box: loaded by the page, else fetched by main.js (kept for the panel's life). */
const spCovers = new Map();
function spCoverInto(el, url) {
  const set = (u) => { el.innerHTML = ''; el.style.backgroundImage = `url("${u}")`; };
  if (spCovers.has(url)) { set(spCovers.get(url)); return; }
  const img = new Image();
  img.onload = () => { spCovers.set(url, url); if (el.isConnected) set(url); };
  img.onerror = async () => {
    const r = await spCall('cover', url);
    if (r && r.data) { spCovers.set(url, r.data); if (el.isConnected) set(r.data); }
  };
  img.src = url;
}
ipcRenderer.on('tk:toggle-spotify', () => { try { toggleSpotify(); } catch (e) { hud.warn('spotify panel', e); } });
ipcRenderer.on('tk:spotify-close', () => { if (sp.el) closeSpotify(); });
/*
 * After a Spotify key (default Ctrl+F10 / F11 / F12, main.js) or a song starting by itself: a small card at the bottom
 * centre for 2.5 s (0.2.14: was the top; none while the F9 panel is open), in the F9 panel's look (0.2.12, his wish: the pill was plain): the cover with what happened on it
 * (⏮ ⏭ ▶ ⏸ ♪), the title, the artist below; or why it didn't work. Fades like the panel (0.2 s). Out of the way of
 * the battle (not the big toast).
 */
const SPN_CSS = `
.tk-spnote { position: fixed; bottom: 14px; left: 50%; z-index: 2147483000; display: flex; align-items: center; gap: 10px;
  max-width: min(420px, 80vw); padding: 7px 14px 7px 7px; border-radius: 10px; box-sizing: border-box; pointer-events: none;
  background: linear-gradient(180deg, #0f2533 0%, #08151d 100%); border: 1px solid rgba(255,255,255,.12);
  box-shadow: 0 10px 30px rgba(0,0,0,.55); color: #fff; font: 13px/1.25 RubikRegular, system-ui, sans-serif;
  opacity: 0; transform: translate(-50%, 14px); transition: opacity .2s ease, transform .2s ease; }
.tk-spnote.in { opacity: 1; transform: translate(-50%, 0); }
.tk-spnote .cv { position: relative; flex: none; width: 40px; height: 40px; border-radius: 6px; display: flex; align-items: center;
  justify-content: center; color: rgba(255,255,255,.3); background: rgba(255,255,255,.06) center/cover no-repeat; }
.tk-spnote .cv > svg { width: 20px; height: 20px; }
.tk-spnote .ac { position: absolute; right: -5px; bottom: -5px; width: 19px; height: 19px; border-radius: 50%; display: flex;
  align-items: center; justify-content: center; background: #1ed760; color: #08151d; box-shadow: 0 0 0 2px #0b1c27; }
.tk-spnote .ac svg { width: 11px; height: 11px; }
.tk-spnote .tx { min-width: 0; }
.tk-spnote .t { font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tk-spnote .a { margin-top: 2px; font-size: 11.5px; color: rgba(255,255,255,.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tk-spnote .cv.spin::after { content: ""; position: absolute; inset: 10px; border-radius: 50%; border: 2.5px solid rgba(30,215,96,.25);
  border-top-color: #1ed760; animation: tkSpSpin .8s linear infinite; }
@keyframes tkSpSpin { to { transform: rotate(360deg); } }
.tk-spnote.err { padding: 9px 14px; border-color: rgba(255,176,32,.4); }
.tk-spnote.err .t { font-weight: 600; color: #ffcf7a; white-space: normal; }`;
ipcRenderer.on('tk:spotify-hotkey', (_e, action, r) => {
  try {
    // ('auto' = a new song by itself, autoplay ...: main.js / spotify.js watch(); only with the Spotify feature on)
    if (action === 'auto' && (settings.spotify === false || settings.spotifyAutoNote === false)) return;
    // (the F9 panel open: it shows the song itself; only a failure still gets a note)
    if (sp.el && r && !r.error) return;
    ensureHost();
    if (!root.querySelector('#tk-spnote-css')) root.append(h('style', { id: 'tk-spnote-css' }, SPN_CSS));
    let n = root.querySelector('.tk-spnote');
    if (!n) {
      n = h('div', { class: 'tk-spnote' });
      root.append(n);
      void n.offsetWidth; // (so its first showing fades in too)
    }
    const st = r && r.state;
    const err = !r || r.error;
    n.classList.toggle('err', !!err);
    n.textContent = '';
    if (err) {
      n.append(h('div', { class: 'tx' }, h('div', { class: 't' }, `Spotify: ${(r && r.error) || 'didn’t work'}`)));
    } else if (r.starting) {
      // (Spotify wasn't running: being started; the song's note replaces this one, 0.2.18, his wish)
      const cv = h('div', { class: 'cv spin' });
      n.append(cv, h('div', { class: 'tx' }, h('div', { class: 't' }, 'Starting Spotify…')));
    } else {
      const kind = action === 'auto' ? 'note' : action === 'prev' ? 'prev' : action === 'next' ? 'next' : r.playing ? 'play' : 'pause';
      const cv = h('div', { class: 'cv' });
      cv.innerHTML = SP_ICON.note;
      const ac = h('div', { class: 'ac' });
      ac.innerHTML = SP_ICON[kind];
      cv.append(ac);
      const title = st && st.title ? st.title : (action === 'toggle' ? (r.playing ? 'Playing' : 'Paused') : 'Spotify');
      const tx = h('div', { class: 'tx' }, h('div', { class: 't' }, title));
      if (st && st.artists) tx.append(h('div', { class: 'a' }, st.artists));
      n.append(cv, tx);
      // the cover: Spotify's picture, or (the page can't load it) fetched by main.js; the last one kept
      const want = st && st.cover;
      const put = (url) => { if (cv.isConnected) { cv.firstChild && cv.firstChild.nodeName.toLowerCase() === 'svg' && cv.firstChild.remove(); cv.style.backgroundImage = `url("${url}")`; } };
      if (want && hud._spNoteCover && hud._spNoteCover.url === want) put(hud._spNoteCover.data);
      else if (want) {
        const img = new Image();
        img.onload = () => { hud._spNoteCover = { url: want, data: want }; put(want); };
        img.onerror = async () => {
          const c = await spCall('cover', want);
          if (c && c.data) { hud._spNoteCover = { url: want, data: c.data }; put(c.data); }
        };
        img.src = want;
      }
    }
    n.classList.add('in');
    clearTimeout(hud._spNoteTimer);
    // ("Starting Spotify…" stays until the result replaces it, at most 20 s)
    hud._spNoteTimer = setTimeout(() => n.classList.remove('in'), r && r.starting ? 20000 : 2500);
  } catch (e) { hud.warn('spotify key note', e); }
});
// END shared Spotify panel
// Another window (a second account) saved settings: taken over here, so this window's next save doesn't put its
// old copy back. (The F8 menu, if open, shows them from its next opening; the HUD's look right away.)
ipcRenderer.on('tk:settings', (_e, next) => {
  try {
    if (!next || typeof next !== 'object') return;
    for (const k of Object.keys(next)) settings[k] = next[k];
    normalizePresets(); // (plain objects again: these settings may lack presets, or carry odd ones)
    refreshTab();
  } catch (e) { hud.warn('settings from another window', e); }
});

ipcRenderer.on('tk:toggle-menu', () => {
  if (editLayer) { closeEditor(); openMenu('hud'); return; }
  toggleMenu();
});

for (const type of ['keydown', 'keyup', 'keypress']) {
  window.addEventListener(type, (e) => {
    const t = e.composedPath && e.composedPath()[0];
    // (the client's fields: in its own layer, or marked data-tk-input in the game's page)
    const ours = !!t && /^(INPUT|TEXTAREA)$/.test(t.tagName) && (t.hasAttribute('data-tk-input') || !!(host && host.shadowRoot && t.getRootNode() === host.shadowRoot));
    if (fieldRelease(e, ours) || !ours) return;
    // Let the IME accept or cancel a candidate without submitting the field.
    if (e.isComposing || e.keyCode === 229) { e.stopImmediatePropagation(); return; }
    // (Esc in the F8 menu's search: the menu's own Esc below empties it / closes the menu; taken here it did nothing, 0.2.25)
    if (e.key === 'Escape' && type === 'keydown' && panel && t.closest('.msearch')) return;
    // (a clicked checkbox / slider keeps the focus: Esc then did nothing in F8 and the match history, 0.3.0)
    if (e.key === 'Escape' && !t._onEscape && /^(checkbox|radio|range|color|textarea)$/.test(t.type)) return;
    // our own text field: the game must not see these keys (the text still goes into the field)
    e.stopImmediatePropagation();
    if (type === 'keydown' && e.key === 'Enter' && t._onEnter) { e.preventDefault(); if (!e.repeat) t._onEnter(); }
    if (type === 'keydown' && e.key === 'Escape' && t._onEscape) { e.preventDefault(); if (!e.repeat) t._onEscape(); }
    if (type === 'keydown' && t._onKey) t._onKey(e); // (e.g. arrow keys through suggestions)
  }, true);
}

const blKeysDown = new Set(); // arrows the battle list took (their keyup is the list's too)
window.addEventListener('keydown', (e) => {
  if (!/^Arrow(Up|Down|Left|Right)$/.test(e.key)) return;
  let took = false;
  try { took = blArrowKey(e); } catch (err) { hud.warn('battle list keys', err); }
  if (!took) return;
  blKeysDown.add(e.code);
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
window.addEventListener('keyup', (e) => {
  if (!blKeysDown.delete(e.code)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && editLayer) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (editLayer._popup) { editLayer._popup.close(); return; }
    closeEditor();
    return;
  }
  // Esc closes the F8 menu (0.2.14, his wish). What is open inside it closes first (its own Esc handlers, added later:
  // the preset list, the share / delete box, the feedback picture's big view; text fields with their own Esc are taken
  // before this). In fullscreen the keyboard lock is held while the menu is open (mmSearchTick), held on to the keyup.
  if (e.key !== 'Escape' || e.repeat || !panel || keyWait || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  if (presetUi.list || presetUi.mode === 'share' || presetUi.mode === 'delete' || hud._fbPrevKey || tkAskOpen()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  escHold();
  if (fontPop) { fontPop.close(); return; } // (the font list closes first)
  // (a search typed in: Esc empties it first)
  const q = menuPage === 'home' && panel.querySelector('.msearch input');
  if (q && q.value) { menuSearch = ''; q.value = ''; q.dispatchEvent(new Event('input')); q.focus(); return; }
  closeMenu();
}, true);

// (a click beside the F8 menu closes it (0.2.22, his wish); not while the HUD editor is up, not on the client's own boxes in
// its layer (a preset list, a question: opened from the menu))
window.addEventListener('pointerdown', (e) => {
  if (fontPop && !e.composedPath().includes(fontPop.row)) fontPop.close();
  if ((!panel && !menuOpening) || editLayer || keyWait) return;
  const path = e.composedPath();
  if (path.includes(panel) || (host && path.includes(host))) return;
  // The board toggles on click. Closing on pointerdown first would reopen it.
  if (e.target.closest?.('[data-tk-plank]')) return;
  closeMenu();
}, true);

let resizeTimer = null;
window.addEventListener('resize', () => {
  fontPop?.close();
  editLayer?._popup?.close();
  remCache = 0;
  viewCache = null;
  applyCss(); // HTML parts follow by themselves (CSS calc); this re-reads the size
  requestAnimationFrame(trimHtml);
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (settings.custom) hud.requestRebuild(); trimHtml(); }, 150); // radar etc.
});


window.addEventListener('DOMContentLoaded', () => {
  setTimeout(copyTick, 1000);
  setTimeout(tabFitTick, 1000);
  // The replay also loads this HUD. Its virtual clock can advance minutes
  // in one seek, but it never opens the lobby or the game's settings.
  if (window.__tkRpSkip) chatLookCss();
  else {
    setTimeout(controlsTick, 1000);
    setTimeout(friendsTick, 1000);
    watchList();
  }
  applyCss();
  lockGameToggle();
  // Re-attach our stylesheet if the page ever drops it.
  new MutationObserver(() => { if (styleEl && !styleEl.isConnected) applyCss(); })
    .observe(document.head, { childList: true });
  let lockTimer = null;
  new MutationObserver(() => {
    if (!settings.custom || lockTimer) return;
    lockTimer = setTimeout(() => { lockTimer = null; lockGameToggle(); adoptHtmlPins(); trimHtml(); }, 300);
  }).observe(document.body, { childList: true, subtree: true });
});

// Exposed for testing in DevTools: __tkHudDebug.openMenu() etc.
window.__tkHudDebug = { openMenu, openEditor, closeEditor, settings, hud, radarToScreen, screenToRadar, applyCss };

