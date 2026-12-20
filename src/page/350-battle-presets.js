/*
 * The presets: a panel in the middle of the screen (like Match history). A search field (name, map,
 * mode, type), cards one under the other (scrolls): the map's picture, the preset's name, a mode badge, type
 * and map, and the limits as the game's creation screen shows them (players, time, score, as icons);
 * a lock when private. A click on a card creates that battle; ✕ (on hover) deletes it (click twice).
 */
const PRESET_CSS = `
[data-tk-presets] { position: fixed; inset: 0; z-index: 2147480800; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.55);
  font-family: RubikRegular, sans-serif; color: #fff; font-size: 14px; opacity: 0; transition: opacity .18s ease; }
[data-tk-presets].tkp-in { opacity: 1; }
[data-tk-presets] * { box-sizing: border-box; }
.tkp-panel { width: min(640px, 92vw); max-height: 82vh; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  background: linear-gradient(180deg, #0d2230 0%, #07141c 100%); border: 1px solid rgba(255,255,255,.1); box-shadow: 0 20px 60px rgba(0,0,0,.65);
  translate: 0 10px; transition: translate .18s ease; }
/* (with an editor open the window may be taller: card + editor fit as a whole on smaller screens too, 0.2.15) */
.tkp-panel:has(.tkp-edit) { max-height: 94vh; }
[data-tk-presets].tkp-in .tkp-panel { translate: 0 0; }
.tkp-head { flex: none; display: flex; align-items: center; gap: 14px; padding: 14px 18px; border-bottom: 1px solid rgba(255,255,255,.08); }
.tkp-title { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 18px; letter-spacing: .05em; white-space: nowrap; }
.tkp-title span { width: 22px; height: 22px; color: rgb(191,213,255); display: flex; }
.tkp-search { flex: 1; display: flex; align-items: center; gap: 8px; padding: 0 10px; height: 34px; border-radius: 6px; border: 1px solid rgba(255,255,255,.18);
  background: rgba(0,0,0,.25); }
.tkp-search:focus-within { border-color: rgba(191,213,255,.6); }
.tkp-search svg { width: 16px; height: 16px; flex: none; color: rgba(255,255,255,.5); }
.tkp-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: #fff; font: inherit; }
.tkp-close { border: 0; background: transparent; color: rgba(255,255,255,.6); font-size: 20px; line-height: 1; cursor: pointer; padding: 2px 4px; border-radius: 4px; }
.tkp-close:hover { color: #fff; background: rgba(255,255,255,.08); }
.tkp-grid { flex: 1; overflow-y: auto; padding: 14px 16px 18px; display: grid; grid-template-columns: 1fr; gap: 8px; align-content: start;
  scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.2) transparent; }
.tkp-empty { grid-column: 1 / -1; padding: 50px 20px; text-align: center; color: rgba(255,255,255,.5); line-height: 1.5; }
.tkp-card { position: relative; display: flex; align-items: stretch; gap: 14px; padding: 8px; border-radius: 8px; cursor: pointer;
  background: rgba(255,255,255,.035); border: 1px solid rgba(255,255,255,.08); transition: border-color .12s, background .12s, box-shadow .12s; }
/* (hover grey, the selected one (arrow keys, Enter creates it) green: both looked the same, 0.2.17, his wish) */
.tkp-card:hover { background: rgba(255,255,255,.06); border-color: rgba(255,255,255,.32); }
.tkp-card.tkp-sel, .tkp-card.tkp-sel:hover { background: rgba(255,255,255,.06); border-color: rgba(118,255,51,.85); box-shadow: 0 0 0 1px rgba(118,255,51,.3); }
.tkp-card > .tkp-grip { flex: none; align-self: stretch; display: flex; align-items: center; margin: -8px -10px -8px -4px; padding: 0 4px; font-size: 15px;
  color: rgba(191,213,255,.3); cursor: grab; user-select: none; touch-action: none; }
.tkp-card > .tkp-grip:hover, .tkp-card.drag > .tkp-grip { color: #fff; }
.tkp-card.drag { z-index: 3; cursor: grabbing; background: #10283a; box-shadow: 0 10px 24px rgba(0,0,0,.55); }
.tkp-card.drag * { cursor: grabbing; }
.tkp-pic { flex: none; width: 136px; height: 77px; border-radius: 5px; background: #12293a center / cover no-repeat; border: 1px solid rgba(255,255,255,.08); }
.tkp-info { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: 4px; }
.tkp-top { display: flex; align-items: center; gap: 8px; padding-right: 2.2em; }
.tkp-name { min-width: 0; font-weight: 700; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tkp-sub { font-size: 12px; color: rgba(255,255,255,.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tkp-mode { flex: none; padding: 1px 8px; border-radius: 99px; font-size: 11px; font-weight: 700; letter-spacing: .06em; color: rgb(191,213,255);
  background: rgba(191,213,255,.1); border: 1px solid rgba(191,213,255,.3); }
.tkp-lock { flex: none; width: 14px; height: 14px; color: rgb(255,204,0); }
.tkp-stats { display: flex; gap: 8px; margin-top: 2px; }
.tkp-stat { display: flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 99px; background: rgba(0,0,0,.3); font-weight: 700; font-size: 13px; }
.tkp-stat svg { width: 13px; height: 13px; color: rgb(191,213,255); }
.tkp-stat img { width: 16px; height: 16px; object-fit: contain; }
.tkp-stat.tkp-rk { min-width: 0; white-space: nowrap; }
.tkp-stat.tkp-rk span { overflow: hidden; text-overflow: ellipsis; }
.tkp-stat.tkp-rk b { font-weight: 400; color: rgba(255,255,255,.45); }
.tkp-stats { min-width: 0; }
.tkp-acts { position: absolute; top: 8px; right: 8px; display: flex; gap: 4px; visibility: hidden; }
.tkp-card:hover .tkp-acts, .tkp-acts.tkp-show { visibility: visible; }
.tkp-x { min-width: 30px; height: 28px; border: 0; border-radius: 5px; padding: 0 9px; cursor: pointer; background: rgba(255,255,255,.07); color: rgba(255,255,255,.65); font: inherit; font-size: 15px; }
.tkp-x:hover { color: #fff; background: rgba(255,255,255,.12); }
/* (on hover: edit in the cards' green frame colour, delete in red; 0.2.15, his wish) */
.tkp-x[data-edit] { transition: color .12s, background .12s; }
.tkp-x[data-edit]:hover { color: rgb(118,255,51); background: rgba(118,255,51,.14); }
.tkp-x[data-del] { transition: color .12s, background .12s; }
.tkp-x[data-del]:hover { color: rgb(255,110,110); background: rgba(255,90,90,.16); }
.tkp-x.tkp-sure { color: rgb(255,120,120); font-weight: 700; }
.tkp-card.tkp-editing { border-color: rgba(191,213,255,.6); border-bottom-left-radius: 0; border-bottom-right-radius: 0; }
/* (a card being edited isn't a button: no green "press to create" look, no hand) */
.tkp-card.tkp-editing, .tkp-card.tkp-editing:hover, .tkp-card.tkp-editing.tkp-sel { cursor: default; background: rgba(255,255,255,.035);
  border-color: rgba(191,213,255,.6); box-shadow: none; }
.tkp-edit { margin-top: -9px; padding: 12px 14px 14px; border: 1px solid rgba(191,213,255,.6); border-top: 0; border-radius: 0 0 8px 8px; background: rgba(0,0,0,.22);
  display: flex; flex-direction: column; gap: 12px; cursor: default; }
.tkp-row { display: flex; gap: 10px; align-items: flex-end; }
.tkp-f { display: flex; flex-direction: column; gap: 4px; font-size: 11px; letter-spacing: .06em; color: rgba(255,255,255,.5); font-weight: 700; }
.tkp-f input { height: 32px; padding: 0 9px; border-radius: 5px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.3); color: #fff; font: inherit;
  font-size: 14px; font-weight: 400; letter-spacing: 0; outline: 0; }
.tkp-f input:focus { border-color: rgba(191,213,255,.7); }
.tkp-f.tkp-wide { flex: 1; }
.tkp-f.tkp-num input { width: 72px; text-align: center; }
.tkp-opts { display: grid; grid-template-columns: 1fr 1fr; grid-auto-flow: column; gap: 2px 18px; }
.tkp-opt { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 5px 2px; font-size: 13px; cursor: pointer;
  border-bottom: 1px solid rgba(255,255,255,.05); user-select: none; }
.tkp-sw { flex: none; position: relative; width: 34px; height: 18px; border-radius: 99px; background: rgba(255,255,255,.15); transition: background .15s; }
.tkp-sw::after { content: ""; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: #cfd8e6; transition: left .15s, background .15s; }
.tkp-opt.tkp-on .tkp-sw { background: rgba(118,255,51,.35); }
.tkp-opt.tkp-on .tkp-sw::after { left: 18px; background: rgb(118,255,51); }
.tkp-opt.tkp-off { opacity: .35; cursor: help; }
.tkp-opt { position: relative; }
.tkp-why { position: fixed; z-index: 2147483000; max-width: 260px; padding: 6px 10px; border-radius: 6px; font: 12px/1.35 RubikRegular, sans-serif; box-sizing: border-box;
  color: #fff; background: #0a1a24; border: 1px solid rgba(255,204,0,.45); box-shadow: 0 6px 16px rgba(0,0,0,.55); pointer-events: none;
  opacity: 0; translate: 0 3px; transition: opacity .12s ease, translate .12s ease; }
.tkp-why.in { opacity: 1; translate: 0 0; }
.tkp-why.bad { border-color: rgba(255,102,102,.6); }
.tkp-btn.tkp-dis, .tkp-btn.tkp-dis:hover { opacity: .45; filter: grayscale(1) !important; cursor: default !important; }
.tkp-btn.tkp-bad, .tkp-split .tkp-btn.tkp-bad { opacity: .5; filter: none; background: rgb(255,90,90) !important; color: #fff !important; animation: tkp-shake .4s ease; }
@keyframes tkp-shake { 0%, 100% { translate: 0; } 20% { translate: -5px; } 40% { translate: 5px; } 60% { translate: -3px; } 80% { translate: 3px; } }
.tkp-btns { display: flex; justify-content: flex-end; gap: 8px; }
.tkp-btn { padding: 7px 16px; border-radius: 5px; border: 0; cursor: pointer; font: inherit; font-weight: 700; font-size: 13px; }
.tkp-btn.tkp-save { background: rgb(118,255,51); color: #08151d; }
.tkp-btn.tkp-cancel { background: rgba(255,255,255,.08); color: rgba(255,255,255,.8); }
.tkp-btn:hover { filter: brightness(1.12); }
.tkp-split { display: flex; width: 150px; }
.tkp-split .tkp-save { flex: 4; border-radius: 5px 0 0 5px; }
.tkp-split .tkp-plus { position: relative; flex: 1; padding: 7px 0; border-radius: 0 5px 5px 0; background: rgb(118,255,51); color: #08151d;
  border-left: 1px solid rgba(8,21,29,.35); font-size: 16px; line-height: 1; }
.tkp-plus[data-tip]:hover::after { content: attr(data-tip); position: absolute; right: 0; bottom: calc(100% + 8px); padding: 5px 9px; border-radius: 5px;
  white-space: nowrap; background: #0f2633; border: 1px solid rgba(255,255,255,.18); color: #fff; font-size: 12px; font-weight: 400;
  box-shadow: 0 6px 16px rgba(0,0,0,.5); pointer-events: none; }
.tkp-note { font-size: 11px; color: rgba(255,255,255,.45); }
.tkp-rank { display: flex; align-items: center; gap: 7px; width: 190px; height: 32px; padding: 0 9px 0 6px; border-radius: 5px; border: 1px solid rgba(255,255,255,.2);
  background: rgba(0,0,0,.3); color: #fff; font: inherit; font-size: 14px; font-weight: 400; letter-spacing: 0; cursor: pointer; text-align: left; }
.tkp-rank:hover, .tkp-rank.tkp-open { border-color: rgba(191,213,255,.7); }
.tkp-rank img, .tkp-rlist img { flex: none; width: 22px; height: 22px; object-fit: contain; }
.tkp-rank span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tkp-rank i { flex: none; font-style: normal; font-size: 10px; color: rgba(255,255,255,.5); }
.tkp-rlist { position: fixed; z-index: 2147483001; max-height: 260px; overflow-y: auto; padding: 4px; box-sizing: border-box; border-radius: 6px;
  background: #0a1a24; border: 1px solid rgba(191,213,255,.45); box-shadow: 0 10px 24px rgba(0,0,0,.6); font: 13px RubikRegular, sans-serif; color: #fff;
  scrollbar-width: thin; }
.tkp-rlist div { display: flex; align-items: center; gap: 8px; padding: 4px 8px; border-radius: 4px; cursor: pointer; white-space: nowrap; }
.tkp-rlist div:hover { background: rgba(191,213,255,.12); }
.tkp-rlist div.tkp-cur { background: rgba(118,255,51,.16); color: rgb(150,255,100); }
.tkp-modes { display: flex; gap: 4px; }
.tkp-mb { height: 32px; min-width: 42px; padding: 0 8px; border-radius: 5px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.3);
  color: rgba(255,255,255,.75); font: inherit; font-size: 12px; font-weight: 700; letter-spacing: .03em; cursor: pointer; }
.tkp-mb:hover { border-color: rgba(191,213,255,.7); color: #fff; }
.tkp-mb.on { border-color: rgba(118,255,51,.8); background: rgba(118,255,51,.14); color: rgb(150,255,100); cursor: default; }
.tkp-map, .tkp-row3 .tkp-rank { width: 100%; }
.tkp-row3 .tkp-f { flex: 1; min-width: 0; }
.tkp-map img { width: 40px !important; height: 24px !important; object-fit: cover !important; border-radius: 3px; }
.tkp-mlist img { width: 64px !important; height: 38px !important; object-fit: cover !important; border-radius: 4px; }
.tkp-mlist { max-height: 340px; padding-top: 0; scroll-padding-top: 40px; }
.tkp-mlist .tkp-ls { position: sticky; top: 0; z-index: 1; display: block; padding: 4px 0 4px; background: #0a1a24; cursor: default; }
.tkp-mlist .tkp-ls:hover { background: #0a1a24; }
.tkp-mlist .tkp-ls input { width: 100%; height: 28px; padding: 0 8px; border-radius: 4px; border: 1px solid rgba(255,255,255,.2); background: rgba(0,0,0,.3);
  color: #fff; font: inherit; outline: 0; box-sizing: border-box; }
.tkp-mlist .tkp-ls input:focus { border-color: rgba(191,213,255,.7); }
.tkp-mlist .tkp-none { color: rgba(255,255,255,.45); cursor: default; }
.tkp-mlist .tkp-none:hover { background: none; }
.tkp-rank:disabled { opacity: .5; cursor: default; border-color: rgba(255,255,255,.2); }
.tkp-name-in { flex: 0 1 15em; min-width: 0; height: 26px; padding: 0 7px; border-radius: 5px; border: 1px solid rgba(255,255,255,.25); background: rgba(0,0,0,.3);
  color: #fff; font: inherit; font-weight: 700; font-size: 16px; outline: 0; }
.tkp-name-in:focus { border-color: rgba(191,213,255,.7); }
.tkp-f input::placeholder { color: rgba(255,255,255,.35); }
.tkp-rlist div.tkp-hl { background: rgba(191,213,255,.16); }
.tkp-rlist div.tkp-cur.tkp-hl { background: rgba(118,255,51,.26); }
.tkp-row2 .tkp-f.tkp-num input { width: 58px; }
/* (hover, 0.2.15, his wish: a colour change and a little grow, no glow. The grow is more room around the text, not a
   scale: scaled text was drawn bolder and the browser switched between both looks. Save and + grow as one block; a
   calmer green than the game's bright one) */
.tkp-btn.tkp-save, .tkp-split .tkp-plus { background: rgb(96,214,44); }
.tkp-btns .tkp-btn { transition: background-color .15s ease, color .15s ease, padding .15s ease, margin .15s ease; }
.tkp-btns .tkp-btn:hover { filter: none; }
.tkp-btns > .tkp-btn:not(.tkp-dis):hover { padding: 8px 18px; margin: -1px -2px; }
.tkp-split { transition: width .15s ease, margin .15s ease; }
.tkp-split:not(:has(.tkp-dis)):hover { width: 156px; margin: -1px -3px; }
.tkp-split:not(:has(.tkp-dis)):hover .tkp-btn { padding-top: 8px; padding-bottom: 8px; }
.tkp-btns .tkp-btn.tkp-save:not(.tkp-dis):hover, .tkp-split .tkp-plus:hover { background: rgb(118,232,62); }
.tkp-btns .tkp-btn.tkp-cancel:hover { background: rgba(255,255,255,.16); color: #fff; }
.tkp-msg { flex: none; padding: 0 18px 12px; font-size: 12px; color: rgb(255,140,140); }
`;
const PRESET_STAT_ICON = {
  players: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="7.5" r="4.5"/><path d="M3.5 21c0-4.4 3.8-7.5 8.5-7.5s8.5 3.1 8.5 7.5z"/></svg>',
  time: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/></svg>',
  score: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 3h2v18H5zM8 4h11l-2.5 4L19 12H8z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 10V7.5a5 5 0 0 1 10 0V10h1.5v11h-13V10zm2.5 0h5V7.5a2.5 2.5 0 0 0-5 0z"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>',
};
/*
 * A preset's numbers in the game's ranges (0.2.25, his find: 999v999): players by the mode / map (the game's own field
 * takes two digits), minutes / score by the mode. Used wherever a preset is shown, saved or created: a shared or older
 * one can hold anything.
 */
function presetFit(api, store, p) {
  let lim = null;
  try { lim = api && api.limits && store ? api.limits(store, p) : null; } catch (e) { lim = null; }
  const min = lim && lim.minPlayers > 0 ? lim.minPlayers : 1, max = lim && lim.maxPlayers > 0 ? lim.maxPlayers : 99;
  const n = parseInt(p.maxPlayers, 10);
  const q = { ...p, maxPlayers: String(Math.min(Math.max(Number.isFinite(n) ? n : min, min), max)) };
  for (const [k, top] of [['timeLimit', lim && lim.maxTime], ['scoreLimit', lim && lim.maxScore]]) {
    const v = Number(q[k]), most = top > 0 ? top : 999;
    if (q[k] !== '') q[k] = Number.isInteger(v) && v > 0 ? String(Math.min(v, most)) : '∞';
  }
  return q;
}
const presetLimit = (v) => (v == null || v === '' || v === '∞' || !+v ? '∞' : String(+v));
function openPresets() {
  closePresets();
  if (!document.getElementById('tk-preset-css')) { const st = document.createElement('style'); st.id = 'tk-preset-css'; st.textContent = PRESET_CSS; document.head.append(st); }
  hud._presetOpen = true;
  hud._presetSure = null;
  hud._presetQuery = '';
  hud._presetEdit = null;
  hud._presetSel = 0; // (the card the arrow keys are on: Enter creates it)
  // (in battle with mouse controls there'd be no pointer; the presets are a lobby thing anyway)
  const el = document.createElement('div');
  el.setAttribute('data-tk-presets', '');
  el.innerHTML = `<div class="tkp-panel"><div class="tkp-head"><div class="tkp-title"><span>${PRESET_ICON}</span>BATTLE PRESETS</div>`
    + `<label class="tkp-search">${PRESET_STAT_ICON.search}<input data-tk-input spellcheck="false" placeholder="Search presets (name, map, mode)"></label>`
    + '<button type="button" class="tkp-close">✕</button></div><div class="tkp-grid"></div><div class="tkp-msg"></div></div>';
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'wheel', 'contextmenu']) el.addEventListener(t, (e) => e.stopPropagation());
  el.addEventListener('mousedown', (e) => { if (e.target === el) closePresets(); });
  el.querySelector('.tkp-close').addEventListener('click', closePresets);
  const input = el.querySelector('.tkp-search input');
  input.addEventListener('input', () => { hud._presetQuery = input.value; hud._presetSel = 0; hud._presetEdit = hud._presetSure = null; renderPresets(); });
  // Enter: the selected one (arrow keys; the first found); Esc: clear the search, then close
  input._onEnter = () => {
    if (el.inert || !hud._presetOpen || hud._presetEdit != null || hud._presetSure != null || el.querySelector('.tkp-rlist')) return;
    const list = presetFiltered(), it = list[Math.min(hud._presetSel || 0, list.length - 1)];
    if (it) presetCreate(it.p);
  };
  input._onEscape = () => { if (input.value) { input.value = ''; hud._presetQuery = ''; renderPresets(); } else closePresets(); };
  hud._presetKeys = (e) => {
    if (e.isComposing || e.keyCode === 229 || (e.repeat && (e.key === 'Enter' || e.key === 'Escape'))) {
      e.stopPropagation();
      if (e.repeat) e.preventDefault();
      return;
    }
    // (an open rank list closes first)
    if (e.key === 'Escape' && document.querySelector('.tkp-rlist')) { e.stopPropagation(); e.preventDefault(); presetRankClose(); }
    else if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); if (input.value) input._onEscape(); else closePresets(); }
    else if (e.key === 'Enter' && (document.activeElement === input || !/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test((document.activeElement || {}).tagName || ''))) { e.stopPropagation(); e.preventDefault(); input._onEnter(); }
    // (up / down through the cards, not while a preset is being edited: its fields)
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hud._presetEdit == null) {
      e.stopPropagation(); e.preventDefault();
      presetSelMove(e.key === 'ArrowDown' ? 1 : -1);
    }
    // (every other key stays away from the game while the presets are open, 0.2.15: its Shift joined the battle open
    // behind them (left team). The game listens on the window after this; F-keys pass. The client's own fields got
    // their keys already, its own lists listen here too)
    else if (!/^F\d+$/.test(e.key)) e.stopPropagation();
  };
  hud._presetKeysUp = (e) => { if (!/^F\d+$/.test(e.key)) e.stopPropagation(); };
  // (in the search field the client's text-field handler takes the keys first: arrows from there too)
  input._onKey = (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hud._presetEdit == null) { e.preventDefault(); presetSelMove(e.key === 'ArrowDown' ? 1 : -1); }
  };
  window.addEventListener('keydown', hud._presetKeys, true);
  window.addEventListener('keyup', hud._presetKeysUp, true);
  document.body.append(el);
  requestAnimationFrame(() => requestAnimationFrame(() => { if (!el.inert) el.classList.add('tkp-in'); }));
  renderPresets();
  setTimeout(() => { if (!el.inert && hud._presetEdit == null) input.focus(); }, 0);
}
function closePresets() {
  hud._presetOpen = false;
  window.removeEventListener('keydown', hud._presetKeys, true);
  window.removeEventListener('keyup', hud._presetKeysUp, true);
  presetRankClose();
  document.querySelectorAll('[data-tk-presets]:not([inert])').forEach((x) => {
    x.inert = true;
    x.classList.remove('tkp-in');
    x.style.pointerEvents = 'none';
    setTimeout(() => x.remove(), 200);
  });
}
/** The presets matching the search (every word in name, map, mode or type), with their place in the list. */
function presetFiltered() {
  const words = String(hud._presetQuery || '').toLowerCase().split(/\s+/).filter(Boolean);
  return (settings.battlePresets || []).map((p, i) => ({ p, i })).filter(({ p }) => {
    const hay = `${p.label} ${p.mapName || ''} ${modeShort(p.mode)} ${p.mode || ''} ${p.formatName || 'pro'}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
function renderPresets(msg) {
  const el = document.querySelector('[data-tk-presets]:not([inert])');
  if (!el) return;
  presetRankClose();
  const grid = el.querySelector('.tkp-grid');
  const all = settings.battlePresets || [];
  const shown = presetFiltered();
  const api = window.__tkCreateApi && window.__tkCreateApi();
  const store = lobbyStore();
  grid.textContent = '';
  if (!shown.length) {
    grid.innerHTML = `<div class="tkp-empty">${all.length ? 'No preset matches the search.'
      : 'No presets yet.<br>Set up a battle in battle creation (+) and press <b style="color:#fff">Save preset</b> next to "All on / All off".'}</div>`;
  }
  for (const { p, i } of shown) {
    const card = document.createElement('div');
    card.className = 'tkp-card';
    card._tkI = i;
    let pic = null;
    try { pic = api && store ? api.image(store, p) : null; } catch (e) { /* no picture */ }
    const type = p.format && p.format !== 'NO_FORMAT' ? p.formatName : 'PRO battles';
    const priv = (p.options || []).some((o) => /private/i.test(o));
    const sure = hud._presetSure === i;
    const fit = presetFit(api, store, p);
    // the map's picture small on the left, everything else to its right
    // (a grip to drag it into another place, 0.2.14, his wish: not while searching, only with more than one)
    const dragOk = all.length > 1 && !String(hud._presetQuery || '').trim();
    card.innerHTML = (dragOk ? '<span class="tkp-grip">⠿</span>' : '') + `<div class="tkp-pic"${pic ? ` style="background-image:url(&quot;${histEsc(pic)}&quot;)"` : ''}></div>`
      + `<div class="tkp-info"><div class="tkp-top"><div class="tkp-name">${histEsc(p.label)}</div>`
      + `<span class="tkp-mode">${histEsc(modeShort(p.mode) || p.mode || '')}</span>`
      + (priv ? `<span class="tkp-lock">${PRESET_STAT_ICON.lock}</span>` : '') + '</div>'
      + `<div class="tkp-sub">${histEsc([type, p.mapName].filter(Boolean).join(' · '))}</div>`
      + '<div class="tkp-stats">'
      + (() => { // players: per team in team modes ("4v4"), else all (DM)
        const teams = api && api.teams ? api.teams(p) : false, n = presetLimit(fit.maxPlayers);
        return `<span class="tkp-stat">${PRESET_STAT_ICON.players}${histEsc(teams && n !== '∞' ? `${n}v${n}` : n)}</span>`;
      })()
      + `<span class="tkp-stat">${PRESET_STAT_ICON.time}${histEsc(presetLimit(fit.timeLimit))}</span>`
      + `<span class="tkp-stat">${PRESET_STAT_ICON.score}${histEsc(presetLimit(fit.scoreLimit))}</span>`
      // (who can join, 0.2.15, his wish: the range as the battle would get it (your rank now), pictures + names)
      + (() => {
        const rk = presetRanks(api, store, p);
        const lo = rk ? rk.min : +p.minRank || 0, hi = rk ? rk.max : +p.maxRank || 0;
        if (!lo || !hi) return '';
        const one = (r) => { const u = rankPicUrl(r); return `${u ? `<img src="${histEsc(u)}" alt="">` : ''}<span>${histEsc(presetRankName(api, r))}</span>`; };
        return `<span class="tkp-stat tkp-rk">${lo === hi ? one(lo) : `${one(lo)}<b>→</b>${one(hi)}`}</span>`;
      })()
      + '</div></div>'
      + `<div class="tkp-acts${sure || hud._presetEdit === i ? ' tkp-show' : ''}"><button type="button" class="tkp-x" data-edit>✎</button>`
      + `<button type="button" class="tkp-x${sure ? ' tkp-sure' : ''}" data-del>${sure ? 'Delete?' : '✕'}</button></div>`;
    
    if (hud._presetEdit === i) card.classList.add('tkp-editing');
    const grip = card.querySelector('.tkp-grip');
    if (grip) {
      grip.addEventListener('click', (e) => e.stopPropagation());
      grip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        grid.querySelectorAll('.tkp-edit').forEach((x) => x.remove()); // (an open editor closes: it hangs under its card)
        grid.querySelectorAll('.tkp-editing').forEach((x) => x.classList.remove('tkp-editing'));
        hud._presetEdit = null; hud._presetSure = null;
        listDrag(e, grid, card, grip, '.tkp-card', (cards) => {
          const list = settings.battlePresets || [];
          settings.battlePresets = cards.map((c) => list[c._tkI]).filter(Boolean);
          hud._presetSel = cards.indexOf(card);
          save();
          renderPresets();
        });
      });
    }
    card.addEventListener('click', (e) => {
      if (el.inert || !card.isConnected) return;
      if (e.target.closest('[data-del]')) {
        // (Shift + click: gone at once, no "Delete?" first; 0.2.15, his wish)
        if (hud._presetSure === i || e.shiftKey) { settings.battlePresets = all.filter((_, j) => j !== i); save(); hud._presetSure = null; hud._presetEdit = null; }
        else hud._presetSure = i;
        renderPresets();
        return;
      }
      if (e.target.closest('[data-edit]')) { hud._presetEdit = hud._presetEdit === i ? null : i; hud._presetSure = null; hud._presetReveal = hud._presetEdit; renderPresets(); return; }
      // (a card being edited creates nothing, 0.2.15, his wish: only its edit / delete buttons act)
      if (hud._presetEdit === i) return;
      presetCreate(p);
    });
    grid.append(card);
    if (hud._presetEdit === i) grid.append(presetEditor(p, i, api, true, card));
  }
  el.querySelector('.tkp-msg').textContent = msg || '';
  // (an editor just opened: its card and the editor in view as a whole, the card's top first if both don't fit;
  // 0.2.15, his wish: it opened half outside the list)
  if (hud._presetReveal != null && hud._presetReveal === hud._presetEdit) {
    hud._presetReveal = null;
    requestAnimationFrame(() => {
      const ed = grid.querySelector('.tkp-edit'), cd = grid.querySelector('.tkp-card.tkp-editing');
      if (!ed || !cd) return;
      const g = grid.getBoundingClientRect(), top = cd.getBoundingClientRect().top - g.top - 6, bottom = ed.getBoundingClientRect().bottom - g.bottom + 6;
      const by = bottom > 0 ? Math.min(bottom, top) : top < 0 ? top : 0;
      if (by) grid.scrollBy({ top: by, behavior: 'smooth' });
    });
  }
  presetSelShow(true);
}
function presetSelMove(d) {
  const n = presetFiltered().length;
  if (!n) return;
  hud._presetSel = ((hud._presetSel || 0) + d + n) % n;
  presetSelShow();
}
/** The arrow keys' card marked (the hover look) and scrolled into view. */
function presetSelShow(quiet) {
  const cards = [...document.querySelectorAll('[data-tk-presets]:not([inert]) .tkp-grid > .tkp-card')];
  if (!cards.length) return;
  hud._presetSel = Math.max(0, Math.min(hud._presetSel || 0, cards.length - 1));
  cards.forEach((c, n) => c.classList.toggle('tkp-sel', n === hud._presetSel));
  if (!quiet) cards[hud._presetSel].scrollIntoView({ block: 'nearest' });
}
/** A message in the presets panel's bottom line (without redrawing: an open editor keeps its entries). */
function presetMsg(text) {
  const m = document.querySelector('[data-tk-presets]:not([inert]) .tkp-msg');
  if (m) m.textContent = text || '';
}
// battle options in a sensible order (the game's option names)
const PRESET_OPT_ORDER = ['Private', 'ClanBattle', 'AutoBalance', 'FriendlyFire', 'Bonuses', 'GoldBoxes', 'Upgrades', 'Devices', 'ReArmor',
  'Ultimates', 'Supplies', 'DependentCooldown', 'Nuclear', 'Drones', 'Grenades', 'ProtectionModules'];
const presetOptRank = (n) => { const i = PRESET_OPT_ORDER.indexOf(n); return i < 0 ? 100 : i; };
/** In a clan? (some battle options are for clan members only) */
function presetClan() {
  try { const nav = window.__tkNav, store = lobbyStore(); const me = nav && nav.me && store ? nav.me(store) : null; return !!(me && me.clan); } catch (e) { return false; }
}
/*
 * A preset's editor, under its row: name, players (per team in team modes, the map's maximum as the
 * limit), time, score (empty or ∞: no limit) and its options as switches: the game's names, and the
 * game's own rule which options show (by type, mode, clan and the options already on: they come and go
 * while you switch, as in battle creation; one that goes is switched off). Save keeps it; + saves a copy
 * under a new name. Map, mode and type: in battle creation (saved under the same name: replaced).
 */
/** A greyed-out option clicked: which option(s) to switch on for it, for 2.5 s above it. */
function presetWhy(row, o, ev) {
  document.querySelectorAll('.tkp-why').forEach((x) => x.remove());
  const n = o.needs || [];
  const q = (x) => `"${presetOptText(x)}"`;
  const list = n.length > 1 ? `${n.slice(0, -1).map(q).join(', ')} or ${q(n[n.length - 1])}` : n.length ? q(n[0]) : '';
  presetNote(row, list ? `Needs ${list} on.` : 'The game doesn’t offer this with the options on now.', ev ? ev.clientX - 14 : null);
}
/*
 * A short note floating over the page above `el` for 2.5 s (0.2.14, his wish: may stick out of the presets window):
 * starting at x (the pointer) or centred on el, inside the window, below el without room; goes when el goes.
 */
function presetNote(el, text, x0 = null, bad = false) {
  document.querySelectorAll('.tkp-why').forEach((x) => x.remove());
  const why = document.createElement('div');
  why.className = `tkp-why${bad ? ' bad' : ''}`;
  why.textContent = text;
  const r = el.getBoundingClientRect();
  document.body.append(why);
  const w = why.offsetWidth, hgt = why.offsetHeight;
  const x = Math.max(8, Math.min(innerWidth - w - 8, x0 != null ? x0 : r.left + r.width / 2 - w / 2));
  const y = r.top - hgt - 6 >= 8 ? r.top - hgt - 6 : r.bottom + 6;
  why.style.left = `${Math.round(x)}px`;
  why.style.top = `${Math.round(y)}px`;
  requestAnimationFrame(() => why.classList.add('in'));
  const gone = () => { why.classList.remove('in'); setTimeout(() => why.remove(), 150); };
  setTimeout(gone, 2500);
  const keep = setInterval(() => { if (!el.isConnected) { clearInterval(keep); gone(); } }, 200);
  setTimeout(() => clearInterval(keep), 2700);
}
/** Another preset (not number `except`) has this name already (any case)? */
function presetNameTaken(label, except = -1) {
  const n = String(label || '').trim().toLowerCase();
  return !!n && (settings.battlePresets || []).some((x, j) => j !== except && String((x && x.label) || '').trim().toLowerCase() === n);
}
/** "Name (2)", "(3)" ... the first one free (a name with a number counts on from its base). */
function presetFreeName(label) {
  const stem = String(label || '').trim().replace(/ \(\d+\)$/, '');
  for (let k = 2; ; k++) if (!presetNameTaken(`${stem} (${k})`)) return `${stem} (${k})`;
}
/** A button pressed while its name is taken: red, a shake, the note above it. */
function presetNameBad(btn) {
  btn.classList.remove('tkp-bad');
  void btn.offsetWidth; // (the shake again on another press)
  btn.classList.add('tkp-bad');
  clearTimeout(btn._tkBad);
  btn._tkBad = setTimeout(() => btn.classList.remove('tkp-bad'), 700);
  presetNote(btn, 'Preset name already taken', null, true);
}
/*
 * A preset's rank range by the game's rule (battle creation's two pickers, 0.2.15, his wish): the lowest rank from the
 * config's lowest up to your rank, the highest from your rank up to the config's highest (your rank is always inside).
 * Unset: the map's default range. -> { lo, hi, user, min, max } or null (the game's data not there).
 */
function presetRanks(api, store, p) {
  let r = null;
  try { r = api && api.ranks && store ? api.ranks(store, p) : null; } catch (e) { r = null; }
  if (!r || !(+r.user > 0) || !(+r.min > 0) || !(+r.max >= +r.min)) return null;
  const lo = +r.min, hi = Math.min(+r.max, lo + 500), user = Math.min(Math.max(+r.user, lo), hi);
  const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
  return { lo, hi, user, min: clamp(+p.minRank || +r.defMin || lo, lo, user), max: clamp(+p.maxRank || +r.defMax || hi, user, hi) };
}
const presetRankName = (api, r) => { let n = null; try { n = api && api.rankName ? api.rankName(r) : null; } catch (e) { n = null; } return n || (r > 30 ? `Legend ${r - 30}` : `Rank ${r}`); };
function presetRankClose() {
  document.querySelectorAll('.tkp-rlist').forEach((x) => x._dismiss());
  document.querySelectorAll('.tkp-rank.tkp-open').forEach((x) => x.classList.remove('tkp-open'));
}
/** A rank picker's list under its button: ranks a..b, the current one marked and in view; pick(rank). */
function presetRankList(btn, a, b, cur, api, pick) {
  const items = [];
  for (let r = a; r <= b; r++) {
    const pic = rankPicUrl(r);
    items.push({ html: `${pic ? `<img src="${histEsc(pic)}" alt="">` : ''}<span>${histEsc(presetRankName(api, r))}</span>`, cur: r === cur, pick: () => pick(r) });
  }
  presetPickList(btn, items);
}
/*
 * A picker's list under its button (ranks, maps, themes): items [{ html, cur, pick, q }], the current one marked and in
 * view. search: a field on top filtering by q (the map list, 0.2.15, his wish): Enter picks the first one shown.
 */
function presetPickList(btn, items, cls = '', search = false) {
  const was = btn.classList.contains('tkp-open');
  presetRankClose();
  if (was) return;
  const host = btn.closest('[data-tk-presets]') || document.body;
  const list = document.createElement('div');
  list.className = `tkp-rlist ${cls}`;
  const rows = [];
  for (const it of items) {
    const row = document.createElement('div');
    if (it.cur) row.className = 'tkp-cur';
    row.innerHTML = it.html;
    row.addEventListener('click', (e) => { e.stopPropagation(); presetRankClose(); it.pick(); });
    rows.push({ row, it });
    list.append(row);
  }
  // (keys, 0.2.15, his wish: up / down move a highlight over the rows shown (from the current one), Enter picks it)
  let hl = -1;
  const shownRows = () => rows.filter((x) => x.row.style.display !== 'none');
  // (scroll: into view for the keys only; the mouse's highlight scrolled a half-shown row in at the edges, the next row
  // came under the pointer, and the list ran on by itself)
  const setHl = (x, scroll = true) => {
    rows.forEach((r) => r.row.classList.remove('tkp-hl'));
    hl = x ? rows.indexOf(x) : -1;
    if (x) { x.row.classList.add('tkp-hl'); if (scroll) x.row.scrollIntoView({ block: 'nearest' }); }
  };
  const move = (d) => {
    const vis = shownRows();
    if (!vis.length) return;
    const at = vis.indexOf(rows[hl]);
    setHl(vis[at < 0 ? (d > 0 ? 0 : vis.length - 1) : Math.min(vis.length - 1, Math.max(0, at + d))]);
  };
  const pickHl = () => { const x = rows[hl] && rows[hl].row.style.display !== 'none' ? rows[hl] : shownRows()[0]; if (x) { presetRankClose(); x.it.pick(); } };
  for (const r of rows) r.row.addEventListener('mousemove', () => { if (rows[hl] !== r) setHl(r, false); });
  if (search) {
    const bar = document.createElement('div');
    bar.className = 'tkp-ls';
    bar.innerHTML = '<input data-tk-input spellcheck="false" placeholder="Search maps">';
    const none = document.createElement('div');
    none.className = 'tkp-none';
    none.textContent = 'No map matches.';
    none.style.display = 'none';
    list.prepend(bar);
    list.append(none);
    const inp = bar.querySelector('input');
    const filter = () => {
      const words = inp.value.toLowerCase().split(/\s+/).filter(Boolean);
      let n = 0;
      for (const { row, it } of rows) {
        const hit = words.every((w) => String(it.q || '').toLowerCase().includes(w));
        row.style.display = hit ? '' : 'none';
        if (hit) n++;
      }
      none.style.display = n ? 'none' : '';
      setHl(shownRows()[0] || null);
      list.scrollTop = 0; // (the matches from the top while typing, 0.2.15, his wish)
    };
    inp.addEventListener('input', filter);
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp._onEnter = pickHl;
    inp._onKey = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); } };
    inp._onEscape = () => { if (inp.value) { inp.value = ''; filter(); } else presetRankClose(); };
    setTimeout(() => inp.focus(), 0);
  }
  list.addEventListener('click', (e) => e.stopPropagation());
  host.append(list);
  btn.classList.add('tkp-open');
  const br = btn.getBoundingClientRect();
  list.style.minWidth = `${Math.round(br.width)}px`;
  const below = innerHeight - br.bottom - 12, above = br.top - 12;
  const down = below >= list.offsetHeight || below >= above;
  list.style.maxWidth = 'calc(100vw - 16px)';
  list.style.maxHeight = Math.max(0, Math.min(list.offsetHeight, down ? below : above)) + 'px';
  list.style.left = Math.max(8, Math.min(br.left, innerWidth - list.offsetWidth - 8)) + 'px';
  list.style.top = (down ? br.bottom + 4 : br.top - list.offsetHeight - 4) + 'px';
  const c = list.querySelector('.tkp-cur');
  if (c) list.scrollTop = c.offsetTop - list.clientHeight / 2 + c.offsetHeight / 2;
  const curRow = rows.find((x) => x.it.cur);
  if (curRow) { hl = rows.indexOf(curRow); curRow.row.classList.add('tkp-hl'); }
  const keys = (e) => {
    if (!list.isConnected || !btn.isConnected) { list._dismiss(); return; }
    if (e.isComposing || (e.repeat && e.key === 'Enter')) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
    e.stopPropagation(); e.preventDefault();
    if (e.key === 'Enter') pickHl(); else move(e.key === 'ArrowDown' ? 1 : -1);
  };
  if (!search) window.addEventListener('keydown', keys, true);
  // (gone with the editor, or on a click anywhere else)
  const off = (e) => { if (!list.contains(e.target) && !btn.contains(e.target)) list._dismiss(); };
  window.addEventListener('pointerdown', off, true);
  const keep = setInterval(() => { if (!btn.isConnected || !list.isConnected) list._dismiss(); }, 300);
  list._dismiss = () => {
    clearInterval(keep);
    window.removeEventListener('pointerdown', off, true);
    window.removeEventListener('keydown', keys, true);
    window.removeEventListener('resize', list._dismiss);
    btn.classList.remove('tkp-open');
    list.remove();
  };
  window.addEventListener('resize', list._dismiss);
}
// (the score field's name by the mode: what the score counts there)
const PRESET_SCORE_NAME = { DM: 'KILLS', TDM: 'KILLS', CTF: 'FLAGS', RUGBY: 'GOALS', CP: 'POINTS', AS: 'POINTS', SGE: 'POINTS' };
/** An option's name as shown in the editor: the game's CAPITALS in sentence case (PRIVATE -> Private), 0.2.15, his wish. */
const presetOptText = (t) => { const x = String(t || ''); return x && x === x.toUpperCase() ? x.charAt(0) + x.slice(1).toLowerCase() : x; };
/** A battle type's name as the cards show it (no type: PRO battles). */
const presetTypeName = (id, name) => (id && id !== 'NO_FORMAT' && name ? String(name) : 'PRO battles');
/** A map theme's name as shown (SUMMER -> Summer). */
const presetThemeName = (t) => (t ? String(t).charAt(0) + String(t).slice(1).toLowerCase().replace(/_/g, ' ') : '');
/*
 * The editor (0.2.15, his wish: mode, map and limits like battle creation). `p` = the preset or a draft of it (a mode or
 * map change builds the editor again from what's typed); maxPlayers 'max' = the map's maximum (the game sets that on a
 * mode / map change). The limits follow the game's checks on leaving a field: players empty = the mode's minimum,
 * else between it and the map's maximum; minutes / score empty or 0 = ∞, above the mode's maximum = the maximum; never
 * both ∞ (the game's START needs one of them).
 */
function presetEditor(p, i, api, focus = true, card = null) {
  const box = document.createElement('div');
  box.className = 'tkp-edit';
  const store = lobbyStore();
  // (the battle's own name (0.2.15): empty = the game's default for its map / type, shown as "Default"; an older
  // preset that kept the default as its name counts as empty)
  let dflt = null;
  try { dflt = api && api.defaultName && store ? api.defaultName(store, p) : null; } catch (e) { dflt = null; }
  if (p.name && dflt && p.name === dflt) p = { ...p, name: '' };
  const clan = presetClan();
  const on = new Set(p.options || []);
  const teams = api && api.teams ? api.teams(p) : true;
  let lim = null;
  try { lim = api && api.limits && store ? api.limits(store, p) : null; } catch (e) { lim = null; }
  let max = lim && lim.maxPlayers > 0 ? lim.maxPlayers : null;
  if (max == null) { try { max = api && store ? api.maxPlayers(store, p) : null; } catch (e) { max = null; } }
  const minPl = lim && lim.minPlayers > 0 ? lim.minPlayers : 1;
  const maxTime = lim && lim.maxTime > 0 ? lim.maxTime : 999, maxScore = lim && lim.maxScore > 0 ? lim.maxScore : 999;
  let modes = null, maps = null;
  try { modes = api && api.modes ? api.modes() : null; } catch (e) { modes = null; }
  try { maps = api && api.maps && store ? api.maps(store, p.mode) : null; } catch (e) { maps = null; }
  if (maps) maps.sort((a, b) => a.name.localeCompare(b.name) || String(a.theme).localeCompare(String(b.theme)));
  // (the battle types, 0.2.15, his wish: battle creation offers every type card; a type only sets the options there
  // are and the default battle name)
  let formats = null;
  try { formats = api && api.formats ? api.formats() : null; } catch (e) { formats = null; }
  if (formats && !formats.length) formats = null;
  const rk = presetRanks(api, store, p);
  const field = (label, value, cls, ph, tip) => `<label class="tkp-f ${cls}">${label}<input data-tk-input spellcheck="false" maxlength="${cls === 'tkp-wide' ? 40 : cls.includes('tkp-pl') ? 2 : 3}" value="${histEsc(value)}" placeholder="${ph || ''}"></label>`;
  const inf = (v) => (v == null || v === '' || v === '∞' || !+v ? '' : String(+v));
  const plStart = p.maxPlayers === 'max' ? String(max || minPl) : p.maxPlayers;
  // (rows, 0.2.15, his wish: battle name + map; mode + players / minutes / score; theme + ranks)
  box.innerHTML = '<div class="tkp-row">'
    + field('BATTLE NAME', p.name || '', 'tkp-wide', 'Default')
    + (maps ? '<div class="tkp-f tkp-wide">MAP<button type="button" class="tkp-rank tkp-map"></button></div>' : '') + '</div>'
    + '<div class="tkp-row tkp-row2">'
    + (modes ? `<div class="tkp-f" style="margin-right:auto">MODE<div class="tkp-modes">${modes.map((m) => `<button type="button" class="tkp-mb${m === p.mode ? ' on' : ''}" data-m="${histEsc(m)}">${histEsc(modeShort(m) || m)}</button>`).join('')}</div></div>` : '')
    + field(teams ? 'PER TEAM' : 'PLAYERS', plStart, 'tkp-num tkp-pl', '')
    + field('MINUTES', inf(p.timeLimit), 'tkp-num', '∞')
    + field(PRESET_SCORE_NAME[p.mode] || 'SCORE', inf(p.scoreLimit), 'tkp-num', '∞') + '</div>'
    + (maps || rk || formats ? '<div class="tkp-row tkp-row3">'
      + (formats ? '<div class="tkp-f">TYPE<button type="button" class="tkp-rank tkp-type"></button></div>' : '')
      + (maps ? '<div class="tkp-f">THEME<button type="button" class="tkp-rank tkp-theme"></button></div>' : '')
      + (rk ? '<div class="tkp-f">MIN RANK<button type="button" class="tkp-rank" data-r="min"></button></div>'
        + '<div class="tkp-f">MAX RANK<button type="button" class="tkp-rank" data-r="max"></button></div>' : '') + '</div>' : '')
    + '<div class="tkp-opts"></div>'
    + `<div class="tkp-btns">${modes && maps && formats ? '' : '<span class="tkp-note" style="margin-right:auto;align-self:center">Map, mode and type: in battle creation.</span>'}`
    + '<button type="button" class="tkp-btn tkp-cancel">Cancel</button>'
    + '<span class="tkp-split"><button type="button" class="tkp-btn tkp-save">Save</button><button type="button" class="tkp-btn tkp-plus" data-tip="Save as a new preset">+</button></span></div>';
  // the switches: what the game shows for the options on right now (again after every switch)
  const grid = box.querySelector('.tkp-opts');
  let shown = null;
  const paintOpts = () => {
    let opts = null;
    try { opts = api ? api.options(p, [...on], clan) : null; } catch (e) { opts = null; }
    if (!opts) { grid.outerHTML = '<div class="tkp-note">The options can only be changed in battle creation right now (the game\'s list isn\'t loaded).</div>'; shown = null; return; }
    // in an order that makes sense (the game's own is mixed): rules, boxes, equipment, supplies and what
    // needs supplies right under them; the rest after. Filled column by column (groups stay together).
    opts.sort((a, b) => presetOptRank(a.name) - presetOptRank(b.name));
    grid.style.gridTemplateRows = `repeat(${Math.ceil(opts.length / 2)}, auto)`;
    // every option that's possible at all keeps its place; one the game doesn't offer with the options on
    // now is greyed out and off (as in battle creation, where it's hidden); again until nothing changes
    shown = new Set(opts.map((o) => o.name));
    let dropped = false;
    for (const o of opts) if (!o.available && on.has(o.name)) { on.delete(o.name); dropped = true; }
    if (dropped) { paintOpts(); return; }
    grid.textContent = '';
    for (const o of opts) {
      const row = document.createElement('div');
      row.className = `tkp-opt${on.has(o.name) ? ' tkp-on' : ''}${o.available ? '' : ' tkp-off'}`;
      row.innerHTML = `<span>${histEsc(presetOptText(o.label))}</span><span class="tkp-sw"></span>`;
      if (o.available) row.addEventListener('click', () => { if (on.has(o.name)) on.delete(o.name); else on.add(o.name); paintOpts(); });
      // (greyed out: a click says why, 0.2.14, his wish: the game offers it only with one of these on too; outside the
      // row's dimmed look, so the note isn't see-through)
      else row.addEventListener('click', (e) => presetWhy(row, o, e));
      // (0.2.14: a dangling "else" left from the tooltips' removal (0.2.5) put only the greyed-out ones in)
      grid.append(row);
    }
  };
  paintOpts();
  // the rank pickers (the game's rule: presetRanks)
  const paintRank = (btn) => {
    const r = rk[btn.dataset.r];
    const pic = rankPicUrl(r);
    btn.innerHTML = `${pic ? `<img src="${histEsc(pic)}" alt="">` : ''}<span>${histEsc(presetRankName(api, r))}</span><i>▾</i>`;
  };
  if (rk) {
    for (const btn of box.querySelectorAll('.tkp-rank[data-r]')) {
      paintRank(btn);
      const isMin = btn.dataset.r === 'min';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        presetRankList(btn, isMin ? rk.lo : rk.user, isMin ? rk.user : rk.hi, rk[btn.dataset.r], api, (r) => { rk[btn.dataset.r] = r; paintRank(btn); });
      });
    }
  }
  const [name, players, time, score] = [...box.querySelectorAll('input')];
  const cancel = () => { hud._presetEdit = null; renderPresets(); };
  // the limits as the game checks them on leaving a field (see above); digits only while typing
  const fixPlayers = () => {
    const v = String(players.value).trim(), n = parseInt(v, 10);
    const c = !v || !Number.isFinite(n) ? minPl : Math.min(Math.max(n, minPl), max || 99);
    if (String(c) !== v) players.value = String(c);
  };
  const fixLimit = (inp, most) => {
    const v = String(inp.value).trim(), n = parseInt(v, 10);
    const c = !v || !Number.isFinite(n) || n <= 0 ? '' : String(Math.min(n, most));
    if (c !== v) inp.value = c;
  };
  // (above the maximum: the maximum at once, 0.2.25, his find: 999 stood there until the field was left)
  for (const [inp, most] of [[players, max || 99], [time, maxTime], [score, maxScore]]) {
    inp.addEventListener('input', () => { let c = inp.value.replace(/[^0-9]/g, ''); if (+c > most) c = String(most); if (c !== inp.value) inp.value = c; });
  }
  players.addEventListener('blur', fixPlayers);
  time.addEventListener('blur', () => fixLimit(time, maxTime));
  score.addEventListener('blur', () => fixLimit(score, maxScore));
  // (options the game doesn't show for this preset stay as they were)
  const optsNow = () => (p.options || []).filter((x) => shown && !shown.has(x)).concat([...on].filter((x) => !shown || shown.has(x)));
  // the battle type: a list of battle creation's types (the options and the default battle name follow it)
  const typeBtn = box.querySelector('.tkp-type');
  if (typeBtn && formats) {
    const cur = formats.find((x) => x.id === p.format);
    typeBtn.innerHTML = `<span>${histEsc(presetTypeName(cur ? cur.id : p.format, cur ? cur.name : p.formatName))}</span><i>▾</i>`;
    typeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      presetPickList(typeBtn, formats.map((x) => ({ html: `<span>${histEsc(presetTypeName(x.id, x.name))}</span>`, cur: x === cur,
        pick: () => { if (x !== cur) rebuild({ format: x.id, formatName: x.name }); } })));
    });
  }
  // the preset's own name: in its card's title while editing (0.2.15, his wish); the field stays through rebuilds
  let title = card && card.querySelector('.tkp-name-in');
  if (card && !title) {
    const nm = card.querySelector('.tkp-name');
    if (nm) {
      title = document.createElement('input');
      title.className = 'tkp-name-in';
      title.setAttribute('data-tk-input', '');
      title.spellcheck = false;
      title.maxLength = 40;
      title.value = p.label || '';
      title.placeholder = p.label || '';
      for (const t of ['click', 'mousedown', 'pointerdown']) title.addEventListener(t, (e) => e.stopPropagation());
      nm.replaceWith(title);
    }
  }
  const labelNow = () => (title ? title.value.trim() : '') || p.label;
  // what's typed and picked now (a mode / map change builds the editor again from it)
  const draft = () => ({ ...p, label: labelNow(), name: name.value.trim(), maxPlayers: String(players.value).trim(), timeLimit: String(time.value).trim() || '∞',
    scoreLimit: String(score.value).trim() || '∞', options: optsNow(), ...(rk ? { minRank: rk.min, maxRank: rk.max } : {}) });
  const rebuild = (changes) => {
    presetRankClose();
    const nb = presetEditor({ ...draft(), ...changes }, i, api, false, card);
    box.replaceWith(nb);
  };
  // the mode: the map stays if it has the mode, else the same map in another theme, else the first one offered
  for (const b of box.querySelectorAll('.tkp-mb')) {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const m = b.dataset.m;
      if (m === p.mode) return;
      let ml = null;
      try { ml = api.maps(store, m); } catch (err) { ml = null; }
      ml = (ml || []).sort((a, c) => a.name.localeCompare(c.name));
      const keep = ml.find((x) => x.map === p.map && (x.theme || null) === (p.theme || null)) || ml.find((x) => x.name === p.mapName) || ml[0];
      rebuild({ mode: m, maxPlayers: 'max', ...(keep ? { map: keep.map, theme: keep.theme, mapName: keep.name } : {}) });
    });
  }
  // the map and its theme (0.2.15, his wish: apart). Map: each map the game offers for the mode once (by name), with
  // a search; picked, its theme stays if it has it. Theme: the themes of that map the game offers for the mode.
  const mapBtn = box.querySelector('.tkp-map'), themeBtn = box.querySelector('.tkp-theme');
  if (mapBtn && maps) {
    const pics = new Map();
    const picOf = (x) => {
      const k = `${x.map}|${x.theme}`;
      if (!pics.has(k)) { let u = null; try { u = api.image(store, x); } catch (e) { u = null; } pics.set(k, u); }
      return pics.get(k);
    };
    const img = (x) => { const u = picOf(x); return u ? `<img src="${histEsc(u)}" alt="">` : ''; };
    const byName = new Map();
    for (const x of maps) { if (!byName.has(x.name)) byName.set(x.name, []); byName.get(x.name).push(x); }
    const cur = maps.find((x) => x.map === p.map && (x.theme || null) === (p.theme || null));
    const sameName = cur ? byName.get(cur.name) : (byName.get(p.mapName) || null);
    mapBtn.innerHTML = cur ? `${img(cur)}<span>${histEsc(cur.name)}</span><i>▾</i>` : `<span>${histEsc(p.mapName || 'Pick a map')}</span><i>▾</i>`;
    mapBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const items = [...byName.entries()].map(([nm, vs]) => {
        const show = vs.find((x) => (x.theme || null) === (p.theme || null)) || vs[0];
        return { html: `${img(show)}<span>${histEsc(nm)}</span>`, q: nm, cur: !!cur && cur.name === nm,
          pick: () => { if (!cur || cur.name !== nm) rebuild({ map: show.map, theme: show.theme, mapName: nm, maxPlayers: 'max' }); } };
      });
      presetPickList(mapBtn, items, 'tkp-mlist', true);
    });
    if (themeBtn) {
      themeBtn.innerHTML = cur ? `<span>${histEsc(presetThemeName(cur.theme) || '—')}</span><i>▾</i>` : '<span>—</span><i>▾</i>';
      if (!sameName || sameName.length < 2) themeBtn.disabled = true;
      themeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!sameName) return;
        presetPickList(themeBtn, sameName.map((x) => ({ html: `${img(x)}<span>${histEsc(presetThemeName(x.theme) || '—')}</span>`, cur: x === cur,
          pick: () => { if (x !== cur) rebuild({ map: x.map, theme: x.theme, mapName: x.name, maxPlayers: 'max' }); } })), 'tkp-mlist');
      });
    }
  }
  // the edited preset (or a message what's wrong)
  const read = () => {
    fixPlayers();
    fixLimit(time, maxTime);
    fixLimit(score, maxScore);
    const tm = String(time.value).trim(), sc = String(score.value).trim();
    if (!tm && !sc) return `Minutes and ${(PRESET_SCORE_NAME[p.mode] || 'score').toLowerCase()} can't both be ∞: set one of them.`;
    return { ...draft(), maxPlayers: String(players.value).trim(), timeLimit: tm || '∞', scoreLimit: sc || '∞' };
  };
  // (0.2.14, his wish: no two presets with one name: Save / Create preset greyed out while the name is taken, a press
  // = red, a shake and "Preset name already taken")
  const saveBtn = box.querySelector('.tkp-save');
  const nameCheck = () => saveBtn.classList.toggle('tkp-dis', presetNameTaken(labelNow(), i));
  const commit = () => {
    if (presetNameTaken(labelNow(), i)) { presetNameBad(saveBtn); return; }
    const np = read();
    if (typeof np === 'string') { presetMsg(np); return; }
    const list = (settings.battlePresets || []).slice();
    list[i] = np;
    settings.battlePresets = list;
    save();
    hud._presetEdit = null;
    renderPresets();
    lobbyToast(`Saved preset: ${np.label}`);
  };
  // + : the same, as a new preset; first its name (the edited one stays as it was)
  const asNew = () => {
    const np = read();
    if (typeof np === 'string') { presetMsg(np); return; }
    const btns = box.querySelector('.tkp-btns');
    const def = presetFreeName(np.label);
    btns.innerHTML = `<label class="tkp-f tkp-wide">NEW PRESET'S NAME<input data-tk-input spellcheck="false" maxlength="40" value="${histEsc(def)}" placeholder="${histEsc(def)}"></label>`
      + '<button type="button" class="tkp-btn tkp-cancel">Back</button><button type="button" class="tkp-btn tkp-save">Create preset</button>';
    btns.style.alignItems = 'flex-end';
    const nn = btns.querySelector('input');
    const mk = btns.querySelector('.tkp-save');
    const check = () => mk.classList.toggle('tkp-dis', presetNameTaken(nn.value.trim() || def));
    nn.addEventListener('input', check);
    const make = () => {
      const label = nn.value.trim() || def;
      if (presetNameTaken(label)) { presetNameBad(mk); return; }
      settings.battlePresets = [...(settings.battlePresets || []), { ...np, label, saved: Date.now() }];
      save();
      hud._presetEdit = null;
      renderPresets();
      lobbyToast(`Saved new preset: ${label}`);
    };
    nn._onEnter = make;
    nn._onEscape = () => rebuild({}); // (back to the editor with what's typed: it showed the saved preset again)
    mk.addEventListener('click', make);
    btns.querySelector('.tkp-cancel').addEventListener('click', () => rebuild({}));
    setTimeout(() => { nn.focus(); nn.select(); }, 0);
  };
  for (const inp of [title, name, players, time, score]) if (inp) { inp._onEnter = commit; inp._onEscape = cancel; }
  // (a property, not a listener: the title field outlives a rebuild, its check must be this editor's)
  if (title) title.oninput = nameCheck;
  nameCheck();
  box.querySelector('.tkp-save').addEventListener('click', commit);
  box.querySelector('.tkp-plus').addEventListener('click', asNew);
  box.querySelector('.tkp-cancel').addEventListener('click', cancel);
  box.addEventListener('click', (e) => e.stopPropagation());
  // (the values into the game's ranges at once: a draft from a mode / map change (players: the map's maximum), and a
  // saved preset whose numbers don't fit any more, e.g. more players than its map takes)
  fixPlayers(); fixLimit(time, maxTime); fixLimit(score, maxScore);
  if (focus) setTimeout(() => (title || name).focus(), 0);
  return box;
}
/** A preset's battle, at once: the game's CreateBattle with the preset's setup. */
function presetCreate(p) {
  const api = window.__tkCreateApi && window.__tkCreateApi();
  const store = lobbyStore();
  if (!api || !store) { renderPresets('The game isn\'t ready for that yet.'); return; }
  let err;
  // (the ranks by the game's rule with your rank now: a rank up since saving could leave it outside the range)
  const rk = presetRanks(api, store, p);
  const q = { ...presetFit(api, store, p), ...(rk ? { minRank: rk.min, maxRank: rk.max } : {}) };
  // Old or shared presets can bypass the editor. Check the same limits and
  // the maps currently offered for this player's rank and battle mode.
  if (!(+q.timeLimit > 0 || +q.scoreLimit > 0)) { presetMsg('Edit this preset and set a time or score limit.'); return; }
  const maps = api.maps?.(store, q.mode);
  if (maps && !maps.some(m => m.map === q.map && (!q.theme || m.theme === q.theme))) {
    presetMsg('This map or theme is unavailable for your rank or mode. Edit the preset to choose another.');
    return;
  }
  // (test mode only (window.__tkTest.holdCreate): recorded, no battle)
  if (hud._testCreates) { hud._testCreates.push(q); closePresets(); return; }
  try { err = api.create(store, q); } catch (e) { err = String(e && e.message || e); }
  if (err) { ipcRenderer.send('tk:log', `battle preset "${p.label}": ${err}`); renderPresets(`Couldn't create it: ${err}`); return; }
  ipcRenderer.send('tk:log', `battle preset "${p.label}": created`);
  closePresets();
  lobbyToast(`Created battle with preset: ${p.label}`, 'ok');
  blRevealNew();
}
/*
 * A battle just created (preset): the game selects it once it's in the list, but doesn't scroll there (0.2.19, his find:
 * selected far down a long list, out of view). Waited for (another row than before turns selected, up to 8 s), then
 * scrolled to and kept in view as the list settles (blRevealSelected). A key, wheel or click of yours stops it.
 */
function blRevealNew() {
  const f0 = blItems();
  const before = f0 && f0.items.find(blIsSelected);
  const t0 = performance.now();
  let stop = false;
  const mine = () => { stop = true; };
  for (const t of ['wheel', 'keydown', 'pointerdown']) window.addEventListener(t, mine, { capture: true, once: true });
  const done = () => { for (const t of ['wheel', 'keydown', 'pointerdown']) window.removeEventListener(t, mine, { capture: true }); };
  const step = () => {
    if (stop) { done(); return; }
    const f = blItems();
    const sel = f && f.items.find(blIsSelected);
    if (sel && sel !== before) { done(); blRevealSelected(); return; }
    if (performance.now() - t0 < 8000) requestAnimationFrame(step); else done();
  };
  requestAnimationFrame(step);
}

