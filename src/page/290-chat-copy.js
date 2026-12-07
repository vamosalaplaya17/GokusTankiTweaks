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
const copyDone = new WeakMap(); // row -> shown until
function copyMark(row) { copyDone.set(row, Date.now() + 1200); }
function copyButton() {
  const b = h('button', { class: 'copy' });
  b.append(svg(COPY_ICON));
  b.addEventListener('click', (e) => {
    if (!b._row) return;
    ipcRenderer.send('tk:copy', messageText(b._row, e.shiftKey));
    copyMark(b._row);
  });
  copyLayer.append(b);
  copyPool.push(b);
  return b;
}

function copyTick() {
  let used = 0;
  try { used = copyPlace(); } catch (e) { hud.warn('copy buttons', e); }
  if (used) requestAnimationFrame(copyTick);
  else setTimeout(copyTick, 400);
}
/** The buttons beside the messages on screen -> how many. Everything is measured first, then placed (in turns the browser laid the page out again per message). */
function copyPlace() {
  const rows = settings.copyButtons === false || !document.body ? [] : document.querySelectorAll(COPY_ROW);
  let used = 0;
  if (rows.length) {
    ensureHost();
    if (!copyLayer || !copyLayer.isConnected) { copyLayer = h('div', { class: 'copylayer' }); root.append(copyLayer); copyPool.length = 0; }
    const at = [];
    for (const row of rows) {
      const r = row.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight) continue;
      const clip = row.closest(COPY_CLIP);
      const c = clip ? clip.getBoundingClientRect() : { top: 0, bottom: innerHeight, right: innerWidth };
      if (r.bottom < c.top + 6 || r.top > c.bottom - 6) continue; // scrolled out of view
      at.push({ row, r, c });
    }
    for (const { row, r, c } of at) {
      const b = copyPool[used] || copyButton();
      used++;
      b._row = row;
      // in the room we make left of each message (see cssText); inside it only at the screen edge
      const outside = r.left - 23 >= 0;
      b.style.left = (outside ? r.left - 23 : r.left + 3) + 'px';
      b.style.top = Math.max(c.top, r.top + 3) + 'px';
      b.style.display = '';
      const near = mousePos.x >= r.left - 26 && mousePos.x <= r.right && mousePos.y >= r.top && mousePos.y <= r.bottom;
      b.classList.toggle('near', near);
      const done = (copyDone.get(row) || 0) > Date.now();
      if (done !== b.classList.contains('done')) { b.classList.toggle('done', done); b.replaceChildren(svg(done ? DONE_ICON : COPY_ICON)); }
    }
  }
  for (let i = used; i < copyPool.length; i++) copyPool[i].style.display = 'none';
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
  it.addEventListener('click', () => { ipcRenderer.send('tk:copy', messageText(row, false)); copyMark(row); copyMenuClose(); });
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
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.selectionStart !== a.selectionEnd) return;
  // a selection in the log (the game keeps its chat input focused while the log is open: then there's none), else the
  // message under the mouse (his wish), its button's room on the left included
  const sel = window.getSelection();
  const text = sel && sel.rangeCount ? sel.toString().trim() : '';
  const logRows = [...document.querySelectorAll(COPY_ROW)].filter((r) => logRow(r));
  let rows = text ? logRows.filter((r) => sel.containsNode(r, true)) : [];
  let out = text;
  if (!rows.length) {
    const row = logRows.find((r) => { const q = r.getBoundingClientRect(); return mousePos.x >= q.left - 26 && mousePos.x <= q.right && mousePos.y >= q.top && mousePos.y <= q.bottom; });
    if (!row) return;
    rows = [row];
    out = messageText(row, false);
  }
  e.preventDefault();
  e.stopImmediatePropagation();
  ipcRenderer.send('tk:copy', out);
  rows.forEach(copyMark);
}, true);

