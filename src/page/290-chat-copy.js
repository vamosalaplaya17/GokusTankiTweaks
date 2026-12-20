// ------------------------------------------------------- copy buttons (chat log)
/*
 * A small copy button next to every message in the chat log (and the lobby
 * chat, which looks the same). The buttons live in our own overlay and are
 * placed over the game's messages each frame – nothing is added to the
 * game's page. Click: copies the message. Shift+click: "name: message".
 */
const COPY_ROW = '.ChatComponentStyle-messageRow';
const COPY_CLIP = '.ChatComponentStyle-messagesContainer';
const COPY_ICON = '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>';
const DONE_ICON = '<path d="M5 12l5 5 9-10"/>';
let copyLayer = null;
const copyPool = [];
const mousePos = { x: -1, y: -1 };
addEventListener('mousemove', (e) => { mousePos.x = e.clientX; mousePos.y = e.clientY; }, true);
addEventListener('blur', () => { mousePos.x = mousePos.y = -1; copyMenuClose(); });

function messageText(row, withName) {
  const msg = row.querySelector('.ChatComponentStyle-message');
  const text = (msg ? msg.innerText : row.innerText).trim();
  if (!withName) return text;
  const who = row.querySelector('.ChatComponentStyle-chatUserLabelsContainer');
  const name = who ? who.innerText.trim().replace(/:$/, '') : '';
  return name ? `${name}: ${text}` : text;
}

/* The checkmark belongs to the message, not the button (the pool's buttons go to other rows as the list moves): the
 * button, the battle chat log's right-click "Copy text" and Ctrl+C on a selection all mark it (0.2.22, his wish). */
const copyDone = new WeakMap();
function copyMark(row) { copyDone.set(row, { until: Date.now() + 1200, text: row.textContent }); }
function copyButton() {
  const b = h('button', { class: 'copy' });
  b.append(svg(COPY_ICON));
  b.addEventListener('pointerdown', () => { b._pressed = b._row; });
  b.addEventListener('click', (e) => {
    if (!b._row?.isConnected || (e.detail && b._pressed !== b._row)) return;
    ipcRenderer.send('tk:copy', messageText(b._row, e.shiftKey));
    copyMark(b._row);
  });
  copyLayer.append(b);
  copyPool.push(b);
  return b;
}

// Large logs can contain hundreds of rows. Track the ones in and just outside
// the scroll area instead of measuring the entire history every animation frame.
let copyWatch = null;
function copyRows() {
  const enabled = settings.copyButtons !== false && !!document.body;
  if (copyWatch) {
    if (enabled && copyWatch.clip.isConnected && document.querySelectorAll(COPY_CLIP).length === 1) return copyWatch.near;
    copyWatch.intersection.disconnect();
    copyWatch.changes.disconnect();
    copyWatch = null;
  }
  if (!enabled) return [];
  const rows = document.querySelectorAll(COPY_ROW);
  if (rows.length <= 48 || typeof IntersectionObserver !== 'function') return rows;
  const clip = rows[0].closest(COPY_CLIP);
  if (!clip || document.querySelectorAll(COPY_CLIP).length !== 1 || !clip.contains(rows[rows.length - 1])) return rows;
  const near = new Set(rows); // until the first observer delivery
  const intersection = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (e.isIntersecting && clip.contains(e.target)) near.add(e.target);
      else near.delete(e.target);
    }
  }, { root: clip, rootMargin: '160px 0px' });
  const track = (node, add) => {
    if (node.nodeType !== 1) return;
    const visit = row => {
      if (add) intersection.observe(row);
      else { intersection.unobserve(row); near.delete(row); }
    };
    if (node.matches(COPY_ROW)) visit(node);
    else node.querySelectorAll(COPY_ROW).forEach(visit);
  };
  const changes = new MutationObserver(records => {
    for (const m of records) {
      m.removedNodes.forEach(n => track(n, false));
      m.addedNodes.forEach(n => track(n, true));
    }
  });
  changes.observe(clip, { childList: true, subtree: true });
  rows.forEach(row => intersection.observe(row));
  copyWatch = { clip, intersection, changes, near };
  return rows;
}

function copyTick() {
  let used = 0;
  try { used = copyPlace(); } catch (e) { hud.warn('copy buttons', e); }
  if (used) requestAnimationFrame(copyTick);
  else setTimeout(copyTick, 400);
}
/** The buttons beside the messages on screen -> how many. Everything is measured first, then placed (in turns the browser laid the page out again per message). */
function copyPlace() {
  const rows = copyRows();
  let used = 0;
  if (rows.length || rows.size) {
    ensureHost();
    if (!copyLayer || !copyLayer.isConnected) { copyLayer = h('div', { class: 'copylayer' }); root.append(copyLayer); copyPool.length = 0; }
    const at = [], clips = new Map();
    for (const row of rows) {
      if (!row.isConnected) continue;
      const r = row.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight || r.right <= 0 || r.left >= innerWidth) continue;
      const clip = row.closest(COPY_CLIP);
      if (clip && !clips.has(clip)) clips.set(clip, clip.getBoundingClientRect());
      const c = clips.get(clip);
      const top = Math.max(0, r.top, c?.top ?? 0), bottom = Math.min(innerHeight, r.bottom, c?.bottom ?? innerHeight);
      const size = Math.min(20, r.height);
      if (bottom - top < size || (c && (r.right <= c.left || r.left >= c.right))) continue;
      if (!row.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      at.push({ row, r, size, y: Math.min(bottom - size, Math.max(top, r.top + 3)) });
    }
    for (const { row, r, size, y } of at) {
      const b = copyPool[used] || copyButton();
      used++;
      if (b._row !== row) b._pressed = null;
      b._row = row;
      // in the room we make left of each message (see cssText); inside it only at the screen edge
      const outside = r.left - 23 >= 0;
      b.style.left = (outside ? r.left - 23 : r.left + 3) + 'px';
      b.style.scale = size < 20 ? String(size / 20) : '';
      b.style.top = (y + (size - 20) / 2) + 'px';
      b.style.display = '';
      const near = mousePos.x >= r.left - 26 && mousePos.x <= r.right && mousePos.y >= r.top && mousePos.y <= r.bottom;
      b.classList.toggle('near', near);
      const mark = copyDone.get(row);
      const done = !!mark && mark.until > Date.now() && mark.text === row.textContent;
      if (done !== b.classList.contains('done')) { b.classList.toggle('done', done); b.replaceChildren(svg(done ? DONE_ICON : COPY_ICON)); }
    }
  }
  for (let i = used; i < copyPool.length; i++) {
    const b = copyPool[i];
    b._row = b._pressed = null;
    b.style.display = 'none';
    b.classList.remove('near');
  }
  if (copyMenuEl && !(copyMenuEl._row && copyMenuEl._row.isConnected)) copyMenuClose();
  return used;
}

/* The battle chat log (CHAT_CARD's window: in a battle, not the lobby chat): right-click a message -> "Copy text"; Ctrl+C copies
 * the message under the mouse (or a selection in the log) (0.2.22, his wish). Both mark the copied messages' buttons. */
let copyMenuEl = null;
function logRow(el) {
  const row = el && el.closest ? el.closest(COPY_ROW) : null;
  const win = row && row.closest('.ChatComponentStyle-chatWindow');
  try { return win && win.matches(CHAT_CARD) ? row : null; } catch (e) { return null; }
}
function copyMenuClose() { if (copyMenuEl) { copyMenuEl.remove(); copyMenuEl = null; } }
function copyMenu(row, x, y) {
  copyMenuClose();
  // (copy buttons off: no layer yet)
  ensureHost();
  if (!copyLayer || !copyLayer.isConnected) { copyLayer = h('div', { class: 'copylayer' }); root.append(copyLayer); copyPool.length = 0; }
  const m = h('div', { class: 'copymenu' });
  const it = h('div', {}, 'Copy text');
  const text = messageText(row, false);
  it.addEventListener('click', () => {
    if (row.isConnected && logRow(row) && messageText(row, false) === text) {
      ipcRenderer.send('tk:copy', text);
      copyMark(row);
    }
    copyMenuClose();
  });
  m.append(it);
  m._row = row;
  m.style.left = `${x}px`;
  m.style.top = `${y}px`;
  copyLayer.append(m);
  const r = m.getBoundingClientRect();
  if (r.right > innerWidth) m.style.left = `${Math.max(0, x - r.width)}px`;
  if (r.bottom > innerHeight) m.style.top = `${Math.max(0, y - r.height)}px`;
  copyMenuEl = m;
}
addEventListener('contextmenu', (e) => {
  const row = logRow(e.target);
  if (!row) return;
  e.preventDefault();
  e.stopPropagation();
  copyMenu(row, e.clientX, e.clientY);
}, true);
addEventListener('pointerdown', (e) => { if (copyMenuEl && !e.composedPath().includes(copyMenuEl)) copyMenuClose(); }, true);
addEventListener('wheel', () => copyMenuClose(), { capture: true, passive: true });
addEventListener('keydown', (e) => {
  if (copyMenuEl && e.key === 'Escape') { copyMenuClose(); e.preventDefault(); e.stopImmediatePropagation(); return; }
  if (!e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || e.code !== 'KeyC' || e.repeat) return;
  // (text selected in a field (the battle chat's input): the field's own copy)
  const a = shortcutFocus();
  if (e.defaultPrevented || e.isComposing || a?.isContentEditable || panel || editLayer) return;
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.selectionStart !== a.selectionEnd) return;
  // a selection in the log (the game keeps its chat input focused while the log is open: then there's none), else the
  // message under the mouse (his wish), its button's room on the left included
  const sel = window.getSelection();
  const text = sel && sel.rangeCount ? sel.toString().trim() : '';
  let rows = text ? [...document.querySelectorAll(COPY_ROW)].filter(r => sel.containsNode(r, true) && logRow(r)) : [];
  let out = text;
  if (text && !rows.length) return;
  if (!text) {
    // Hit-test the actual scroll viewport. Offscreen rows can have coordinates
    // under the mouse even when a different window is covering them.
    const { x, y } = mousePos;
    const hit = document.elementFromPoint(x, y);
    let row = logRow(hit);
    if (!row && hit === host && root) row = logRow(root.elementFromPoint(x, y)?.closest('.copy')?._row);
    if (!row && hit?.matches(COPY_CLIP)) {
      const beside = logRow(document.elementFromPoint(x + 26, y));
      if (beside && hit.contains(beside)) row = beside;
    }
    if (!row) return;
    rows = [row];
    out = messageText(row, false);
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  ipcRenderer.send('tk:copy', out);
  rows.forEach(copyMark);
}, true);

