/*
 * The settings' tab list (0.2.19, his wish: "make the list prettier", "a search bar at the top"): compact rounded rows with
 * an icon each (by the tab's place: the game's order GAME BATTLE GRAPHICS SOUND CONTROLS ACCOUNT SECURITY SUPPORT, or by
 * the English name), the game's sliding highlight replaced by the active row's own look. Above them a search over every
 * setting: the game builds only the open tab, so each tab's labels are learnt when it shows (settings.settingsIndex,
 * learnt, never shared); tabs not known yet are gone through once when the search field gets the focus (their content
 * hidden meanwhile). A hit: its tab opens, the setting is scrolled into the middle and lights up for a moment.
 */
const SET_TAB_IDS = ['game', 'battle', 'graphics', 'sound', 'controls', 'account', 'security', 'support'];
const SET_TAB_ICON = {
  game: '<rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/>',
  battle: '<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  graphics: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  sound: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  controls: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
  security: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  support: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7M12 17h.01"/>',
};
const SET_LI = '[class*="SettingsMenuComponentStyle-menuItemOptions"]';
// (the learnt index's version: raised when the client adds texts to the tabs (2: "Keybinds"), then it's learnt once more)
const SET_INDEX_V = 2;
const setIndex = () => { const x = settings.settingsIndex; return x && typeof x === 'object' && x._v === SET_INDEX_V ? x : { _v: SET_INDEX_V }; };
const setTabMask = (id) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${SET_TAB_ICON[id]}</svg>`)}")`;
const SETTABS_CSS = `
html[data-tk-setov] ${SET_BLOCK} > ul { padding: 4.6em .8em .8em !important; box-sizing: border-box; gap: .55em; overflow-x: hidden !important; }
html[data-tk-setov] ${SET_BLOCK} [class*="SettingsMenuComponentStyle-slideMenuOptions"] { display: none !important; }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI} { height: 3em !important; min-height: 0 !important; flex: none !important; box-sizing: border-box;
  width: auto !important; max-width: 100%; align-self: stretch !important; padding: 0 1em !important; gap: .85em; align-items: center; border-radius: .55em; cursor: pointer; position: relative;
  transition: background-color .15s ease; }
/* (the game's own room left of the name: the icon is there now) */
html[data-tk-setov] ${SET_BLOCK} ${SET_LI} > span { margin: 0 !important; padding: 0 !important; color: rgba(255, 255, 255, .55); transition: color .15s ease; }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}:hover { background-color: rgba(255, 255, 255, .05); }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}:hover > span { color: rgba(255, 255, 255, .85); }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[class*="activeItemOptions"] { background: linear-gradient(90deg, rgba(255, 188, 9, .16), rgba(255, 255, 255, .04)); }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[class*="activeItemOptions"] > span { color: #fff; }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[class*="activeItemOptions"]::before { content: ''; position: absolute; left: 0; top: .7em; bottom: .7em; width: .2em;
  border-radius: .2em; background: rgb(255, 188, 9); }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[data-tk-tab]::after { content: ''; order: -1; flex: none; width: 1.15em; height: 1.15em; background-color: rgba(255, 255, 255, .5);
  -webkit-mask: var(--tk-tabicon) center / contain no-repeat; transition: background-color .15s ease; }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[data-tk-tab]:hover::after { background-color: rgba(255, 255, 255, .85); }
html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[data-tk-tab][class*="activeItemOptions"]::after { background-color: rgb(255, 188, 9); }
${SET_TAB_IDS.map((id) => `html[data-tk-setov] ${SET_BLOCK} ${SET_LI}[data-tk-tab="${id}"] { --tk-tabicon: ${setTabMask(id)}; }`).join('\n')}
html:not([data-tk-setov]) [data-tk-setsearch], html:not([data-tk-setov]) [data-tk-setres] { display: none !important; }
[data-tk-setsearch] { position: absolute; top: 1.6em; z-index: 4; display: flex; align-items: center; gap: .5em; box-sizing: border-box; height: 2.5em;
  padding: 0 .8em; border-radius: .55em; background: rgba(255, 255, 255, .06); border: 1px solid rgba(255, 255, 255, .1); transition: border-color .15s, background-color .15s; }
[data-tk-setsearch]:focus-within { border-color: rgba(191, 213, 255, .55); background: rgba(255, 255, 255, .09); }
[data-tk-setsearch] svg { flex: none; width: 1em; height: 1em; color: rgba(255, 255, 255, .5); }
[data-tk-setsearch] input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: #fff; font: inherit; font-size: .9em; }
[data-tk-setsearch] input::placeholder { color: rgba(255, 255, 255, .4); }
[data-tk-setres] { position: absolute; z-index: 5; box-sizing: border-box; max-height: 24em; overflow-y: auto; padding: .35em; border-radius: .6em;
  background: rgba(12, 14, 16, .98); border: 1px solid rgba(255, 255, 255, .1); box-shadow: 0 1em 2.5em rgba(0, 0, 0, .6); scrollbar-width: thin; }
[data-tk-setres] .r { display: flex; flex-direction: column; gap: .15em; padding: .5em .7em; border-radius: .4em; cursor: pointer; }
[data-tk-setres] .r.sel, [data-tk-setres] .r:hover { background: rgba(255, 255, 255, .08); }
[data-tk-setres] .l { color: #fff; font-size: .85em; }
[data-tk-setres] .l b { color: rgb(255, 188, 9); font-weight: inherit; }
[data-tk-setres] .t { color: rgba(255, 255, 255, .45); font-size: .7em; text-transform: uppercase; letter-spacing: .04em; }
[data-tk-setres] .n { padding: .6em .7em; color: rgba(255, 255, 255, .5); font-size: .8em; }
html[data-tk-setov] [data-tk-crawl] .SettingsComponentStyle-scrollingMenu { visibility: hidden; }
[data-tk-keyhead] { flex: none; margin: 1.4em 0 1em !important; }
[data-tk-sethit] { animation: tkSetHit 1.8s ease-out; border-radius: .4em; }
@keyframes tkSetHit { 0%, 35% { box-shadow: 0 0 0 .2em rgba(255, 188, 9, .8); background-color: rgba(255, 188, 9, .12); } 100% { box-shadow: 0 0 0 .2em rgba(255, 188, 9, 0); background-color: transparent; } }`;
/** The tabs: [{ li, id, name, on }] (id by place when the game shows its 8, else by the English name). */
function setTabs(block) {
  const lis = [...block.querySelectorAll(SET_LI)];
  return lis.map((li, i) => {
    const name = li.textContent.trim();
    const id = lis.length === SET_TAB_IDS.length ? SET_TAB_IDS[i] : (SET_TAB_IDS.find((x) => x === name.toLowerCase()) || null);
    return { li, id, name, on: [...li.classList].some((c) => /activeItemOptions$/.test(c)) };
  });
}
/** The open tab's setting labels (their own texts, values like "(75%)" left off; not the key boxes of Controls). */
function setLabels(block) {
  const box = block.querySelector('.SettingsComponentStyle-scrollingMenu');
  if (!box) return [];
  const out = new Set();
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest('[data-tk-profiles], [class*="keyInput"], [class*="KeyInput"], button, [data-tk-lockinf]')) continue;
    const own = [...el.childNodes].filter((x) => x.nodeType === 3).map((x) => x.nodeValue).join(' ').replace(/\s+/g, ' ').replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (own.length < 3 || own.length > 70 || /^[\d\s.,:%x+-]+$/.test(own)) continue;
    out.add(own);
  }
  return [...out];
}
// (sure: the crawl opened the tab and waited for it: no labels = the tab has none (Support), stored so it isn't gone
// through again on every focus (the flash, his find 0.2.19). Otherwise none = not built yet: nothing learnt)
function setLearn(block, sure = false) {
  const cur = setTabs(block).find((t) => t.on);
  if (!cur) return;
  const labels = setLabels(block);
  if (!labels.length && !sure) return;
  const idx = setIndex();
  if (JSON.stringify(idx[cur.name]) === JSON.stringify(labels) && settings.settingsIndex === idx) return;
  settings.settingsIndex = { ...idx, [cur.name]: labels };
  save();
}
const setFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
/** Opens a tab and waits until the game shows it (at most 0.6 s). */
async function setOpenTab(t, scan = null) {
  if (!t.li.isConnected) return false;
  (t.li.querySelector('span') || t.li).click();
  for (let i = 0; i < 20; i++) {
    await setFrame();
    if (!t.li.isConnected || settings.settingsOverlay === false || (scan && scan !== hud._setCrawling)) return false;
    if ([...t.li.classList].some((c) => /activeItemOptions$/.test(c))) { await setFrame(); return true; }
  }
  return false;
}
function stopSettingsScan() {
  if (!hud._setCrawling) return;
  hud._setCrawling.block.removeAttribute('data-tk-crawl');
  hud._setCrawling = null;
}
/** Tabs not learnt yet: gone through once, the content hidden meanwhile, then back to the tab you were on. */
async function setCrawl(block) {
  if (hud._setCrawling?.block === block || !block.isConnected || settings.settingsOverlay === false) return;
  stopSettingsScan();
  const idx = setIndex();
  const tabs = setTabs(block);
  const todo = tabs.filter((t) => !t.on && !idx[t.name]);
  if (!todo.length) return;
  const scan = hud._setCrawling = { block };
  const current = () => hud._setCrawling === scan && block.isConnected && settings.settingsOverlay !== false;
  const back = tabs.find((t) => t.on);
  block.setAttribute('data-tk-crawl', '');
  try {
    for (const t of todo) {
      const opened = await setOpenTab(t, scan);
      if (!current()) return;
      if (opened) setLearn(block, true);
    }
    if (back && current()) await setOpenTab(back, scan);
  } finally { if (hud._setCrawling === scan) stopSettingsScan(); }
}
function setSearchHits(q) {
  const idx = setIndex();
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const hits = [];
  for (const [tab, labels] of Object.entries(idx)) {
    if (!Array.isArray(labels)) continue;
    if (tab.toLowerCase().includes(s)) hits.push({ tab, label: null, r: tab.toLowerCase().startsWith(s) ? 0 : 1 });
    for (const l of labels || []) { const k = l.toLowerCase().indexOf(s); if (k >= 0) hits.push({ tab, label: l, r: k === 0 ? 0 : / /.test(l[k - 1]) ? 1 : 2 }); }
  }
  return hits.sort((a, b) => a.r - b.r || (a.label ? 1 : 0) - (b.label ? 1 : 0)).slice(0, 12);
}
/** A hit: its tab, the setting in the middle of the box, lit up for a moment. */
async function setGo(block, hit) {
  stopSettingsScan();
  const t = setTabs(block).find((x) => x.name === hit.tab);
  if (!t) return;
  if (!t.on && !await setOpenTab(t)) return;
  if (!hit.label) return;
  const box = block.querySelector('.SettingsComponentStyle-scrollingMenu');
  if (!box) return;
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let el = null;
  for (let n = walk.nextNode(); n && !el; n = walk.nextNode()) {
    const p = n.parentElement;
    const own = p && [...p.childNodes].filter((x) => x.nodeType === 3).map((x) => x.nodeValue).join(' ').replace(/\s+/g, ' ').replace(/\s*\([^)]*\)\s*$/, '').trim();
    if (own === hit.label) el = p;
  }
  if (!el) return;
  // (the setting's row: up from the label to the first box that's as wide as the content, or 4 steps)
  let row = el;
  for (let i = 0; i < 4 && row.parentElement && row.parentElement !== box; i++) {
    if (row.getBoundingClientRect().width > box.clientWidth * 0.6) break;
    row = row.parentElement;
  }
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  // (the frame tight around what the row shows (its switch / slider and label), not the row's box: that's often much
  // bigger, his find 0.2.19. Drawn in the content box at the row's place, so it scrolls along)
  const r0 = row.getBoundingClientRect();
  let u = null;
  for (const x of [row, ...row.querySelectorAll('*')]) {
    if (x.children.length && x !== el) continue;
    // (the label by its text, not its box: a title's box is as wide as the content)
    let r = x.getBoundingClientRect();
    if (x === el) { const g = document.createRange(); g.selectNodeContents(el); r = g.getBoundingClientRect(); }
    if (r.width < 2 || r.height < 2 || (r.width > r0.width * 0.95 && r.height < 4)) continue;
    u = u ? { l: Math.min(u.l, r.left), t: Math.min(u.t, r.top), r: Math.max(u.r, r.right), b: Math.max(u.b, r.bottom) } : { l: r.left, t: r.top, r: r.right, b: r.bottom };
  }
  if (!u) return;
  box.querySelectorAll(':scope > [data-tk-sethit]').forEach((x) => x.remove());
  const b = box.getBoundingClientRect();
  const pad = (parseFloat(getComputedStyle(el).fontSize) || 16) * 0.45;
  const frame = document.createElement('div');
  frame.setAttribute('data-tk-sethit', '');
  frame.style.cssText = `position:absolute;z-index:2;pointer-events:none;left:${Math.round(u.l - b.left + box.scrollLeft - pad)}px;top:${Math.round(u.t - b.top + box.scrollTop - pad)}px;`
    + `width:${Math.round(u.r - u.l + pad * 2)}px;height:${Math.round(u.b - u.t + pad * 2)}px`;
  box.append(frame);
  setTimeout(() => frame.remove(), 1900);
}
function setSearchUi(block) {
  let bar = block.querySelector(':scope > [data-tk-setsearch]');
  const ul = block.querySelector(':scope > ul');
  if (!ul) return;
  if (!bar) {
    bar = document.createElement('div');
    bar.setAttribute('data-tk-setsearch', '');
    bar.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>'
      + '<input data-tk-input spellcheck="false" placeholder="Search settings">';
    block.append(bar);
    const input = bar.querySelector('input');
    block.addEventListener('pointerdown', e => {
      block._tkFocusPending = false;
      if (hud._setCrawling?.block === block && e.target.closest(SET_LI)) stopSettingsScan();
    }, true);
    const res = document.createElement('div');
    res.setAttribute('data-tk-setres', '');
    res.hidden = true;
    block.append(res);
    let hits = [], sel = 0;
    const draw = () => {
      hits = setSearchHits(input.value);
      sel = Math.min(sel, Math.max(0, hits.length - 1));
      res.hidden = !input.value.trim();
      const b = bar.getBoundingClientRect(), k = block.getBoundingClientRect();
      res.style.left = `${Math.round(b.left - k.left)}px`;
      res.style.top = `${Math.round(b.bottom - k.top + 6)}px`;
      res.style.width = `${Math.round(Math.min(Math.max(b.width, 300), innerWidth - b.left - 8))}px`;
      res.style.maxHeight = `min(24em, ${Math.max(40, innerHeight - b.bottom - 14)}px)`;
      const q = input.value.trim();
      const mark = (s) => { const i = s.toLowerCase().indexOf(q.toLowerCase()); return i < 0 ? histEsc(s) : `${histEsc(s.slice(0, i))}<b>${histEsc(s.slice(i, i + q.length))}</b>${histEsc(s.slice(i + q.length))}`; };
      res.innerHTML = hits.length ? hits.map((h, i) => `<div class="r${i === sel ? ' sel' : ''}" data-i="${i}"><span class="l">${mark(h.label || h.tab)}</span>${h.label ? `<span class="t">${histEsc(h.tab)}</span>` : ''}</div>`).join('')
        : `<div class="n">${hud._setCrawling ? 'Looking through the tabs…' : 'Nothing found'}</div>`;
    };
    const pick = (i) => { const h = hits[i]; if (!h) return; input.value = ''; draw(); input.blur(); setGo(block, h); };
    input.addEventListener('input', () => { sel = 0; draw(); });
    input.addEventListener('focus', () => { setCrawl(block).then(() => { if (input.value) draw(); }); if (input.value) draw(); });
    input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) res.hidden = true; }, 150));
    // (arrow keys: through the results, or the tabs; called by the client's key handling for its fields, which keeps the
    // keys from the game and the hangar behind)
    input._onKey = (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const dir = e.key === 'ArrowDown' ? 1 : -1;
        // (results shown: through them; an empty field (the settings just opened): through the tabs, his wish)
        if (input.value.trim() && hits.length) {
          sel = (sel + dir + hits.length) % hits.length;
          draw();
          const row = res.children[sel];
          if (row.offsetTop < res.scrollTop) res.scrollTop = row.offsetTop;
          else if (row.offsetTop + row.offsetHeight > res.scrollTop + res.clientHeight) res.scrollTop = row.offsetTop + row.offsetHeight - res.clientHeight;
        } else if (!input.value.trim()) {
          if (e.repeat && Date.now() - (hud._setArrowAt || 0) < 120) return;
          hud._setArrowAt = Date.now();
          setStepTab(block, dir);
        }
      }
    };
    input._onEnter = () => pick(sel);
    // (Esc: empties the search; an empty one leaves it and the Esc goes on to the game, which closes its settings: with the
    // field focused on opening, a first Esc that only left the field felt like a dead key)
    input._onEscape = () => {
      if (input.value) { input.value = ''; draw(); return; }
      input.blur();
      setTimeout(() => {
        if (block.isConnected) document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true }));
      }, 0);
    };
    res.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); const r = e.target.closest('.r'); if (r) pick(+r.dataset.i); });
  }
  // (as wide as the tab list, over its top)
  const u = ul.getBoundingClientRect(), k = block.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(ul).fontSize) || 16;
  const left = `${Math.round(u.left - k.left + fs * 0.8)}px`, width = `${Math.round(u.width - fs * 1.6)}px`;
  if (bar.style.left !== left) bar.style.left = left;
  if (bar.style.width !== width) bar.style.width = width;
}
/*
 * Arrow keys up / down: the previous / next tab (0.2.19, his wish; wrapping at the ends). Not while typing, with a drop-down
 * of the game's open or while the tabs are being learnt; the keys don't reach the game or the hangar behind.
 */
/** The previous / next tab (wrapping), from the arrow keys. */
function setStepTab(block, dir) {
  const tabs = setTabs(block);
  const at = tabs.findIndex((t) => t.on);
  if (at < 0 || hud._setCrawling) return false;
  const next = tabs[(at + dir + tabs.length) % tabs.length];
  (next.li.querySelector('span') || next.li).click();
  return true;
}
// Typing in the F8 menu's search (0.2.22): the keys stop here, before the client's other key listeners (number keys, F,
// V ...) and the game's (W drove the tank), all registered after this one; typing itself still happens (that's the
// key's default action). Esc goes on to the menu's own Esc handling, releases go everywhere (no held key kept from the
// game).
// (the F8 menu's open font list (chatLookRow): { close, row, key })
let fontPop = null;
for (const t of ['keydown', 'keypress']) {
  window.addEventListener(t, (e) => {
    if (e.key === 'Escape' || !root || !panel) return;
    const a = root.activeElement;
    if (a && a.closest && a.closest('.msearch')) {
      if (t === 'keydown' && fontPop && a.closest('.fontpop')) fontPop.key(e);
      e.stopImmediatePropagation();
    }
  }, true);
}
window.addEventListener('keydown', (e) => {
  if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  if (settings.settingsOverlay === false || !document.documentElement.hasAttribute('data-tk-setov') || hud._setCrawling || keyWait || panel) return;
  const block = document.querySelector(SET_BLOCK);
  if (!block) return;
  const a = document.activeElement;
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  if (document.querySelector('[class*="DropDownStyle-dropdownMenu"]')) return;
  if (!setTabs(block).some((t) => t.on)) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat && Date.now() - (hud._setArrowAt || 0) < 120) return;
  hud._setArrowAt = Date.now();
  setStepTab(block, e.key === 'ArrowDown' ? 1 : -1);
}, true);
/*
 * "Keybinds" above the key list in Controls (0.2.19, his wish; searchable like any label): in the game's own title look
 * (as its "Input device"), above the "Restore default buttons" block that belongs to the list.
 */
function keybindsHead() {
  const box = document.querySelector(`${SET_BLOCK} .SettingsComponentStyle-scrollingMenu`);
  const first = box && box.querySelector('.KeyboardSettingsComponentStyle-keyInput');
  let h = document.querySelector('[data-tk-keyhead]');
  if (!first || settings.settingsOverlay === false) { if (h) h.remove(); return; }
  let blk = first;
  while (blk.parentElement && blk.parentElement !== box) blk = blk.parentElement;
  if (blk.parentElement !== box) return;
  const prev = blk.previousElementSibling;
  const at = prev && !prev.hasAttribute('data-tk-keyhead') && prev.querySelector('button, [class*="utton"]') && !prev.querySelector('input, [class*="witch"], [class*="lider"]') ? prev : blk;
  if (h && h.nextElementSibling === at) return;
  if (!h) {
    h = document.createElement('h3');
    h.setAttribute('data-tk-keyhead', '');
    h.className = 'SettingsComponentStyle-dropDownTitle';
    h.textContent = 'Keybinds';
  }
  box.insertBefore(h, at);
}
function settingsTabs(block) {
  for (const t of setTabs(block)) if (t.id && t.li.getAttribute('data-tk-tab') !== t.id) t.li.setAttribute('data-tk-tab', t.id);
  setSearchUi(block);
  // (the search field ready to type in when the settings open, his wish 0.2.19; once per opening)
  if (hud._setOpened !== block) {
    const input = block.querySelector(':scope > [data-tk-setsearch] input');
    if (input) {
      hud._setOpened = block;
      block._tkFocusPending = true;
      const before = document.activeElement;
      requestAnimationFrame(() => {
        if (!block._tkFocusPending) return;
        block._tkFocusPending = false;
        if (input.isConnected && settings.settingsOverlay !== false && (document.activeElement === document.body || document.activeElement === before && !block.contains(before))) input.focus({ preventScroll: true });
      });
    }
  }
  if (!hud._setCrawling) setLearn(block);
}
