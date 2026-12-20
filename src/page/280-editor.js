// ----------------------------------------------------------------- editor

/** The game's battle HUD is there (what the editor works on). */
const hudThere = () => !!document.querySelector('.BattleHudComponentStyle-hudContainer');
let editHudAt = 0; // (when the open editor last saw it)
function openEditor() {
  ensureHost();
  releaseMouse();
  if (editLayer || !settings.custom || !hudThere()) return;
  selected = null;
  editHudAt = performance.now();

  // (Done: back to the Battle HUD page of the menu it was opened from, as F8 does)
  const doneBtn = h('button', { class: 'primary', onclick: () => { closeEditor(); openMenu('hud'); } }, 'Done');
  const resetSel = h('button', { onclick: resetSelected }, 'Reset selected');
  const note = h('span', { class: 'note' });
  const grip = h('span', { class: 'grip' }, '⠿');
  const tips = h('div', { class: 'hudpop tips', popover: 'manual' },
    h('div', {}, h('b', {}, 'Ctrl+click'), 'Select multiple'),
    h('div', {}, h('b', {}, 'Arrows'), 'Move by 1 px'),
    h('div', {}, h('b', {}, 'Shift+arrow'), 'Move by 10 px'),
    h('div', {}, h('b', {}, 'Shift+drag'), 'Move without snapping'),
    note);
  const toolbar = h('div', { class: 'toolbar' },
    grip, ...layoutToolbar(), resetSel, editorPopupButton('Tips', tips), tips, doneBtn);
  editLayer = h('div', { class: 'edit' },
    h('div', { class: 'guide v' }),
    h('div', { class: 'guide h' }),
    toolbar);
  editLayer.addEventListener('pointerdown', (e) => {
    const active = editLayer._popup;
    if (active && !active.pop.contains(e.target) && !active.button.contains(e.target)) active.close();
    if (e.target === editLayer) select(null);
  }, true);
  root.append(editLayer);
  editLayer._note = note;
  layoutControls();
  makeToolbarDraggable(toolbar);
  try { mmSearchTick(); } catch (e) { /* the next tick */ } // (fullscreen: Esc is the editor's)
  loop();
}

function editorPopupButton(label, pop) {
  const button = h('button', { type: 'button', 'aria-expanded': 'false' }, label);
  const close = () => {
    pop.hidePopover();
    button.setAttribute('aria-expanded', 'false');
    editLayer._popup = null;
  };
  button.addEventListener('click', () => {
    if (pop.matches(':popover-open')) return close();
    editLayer._popup?.close();
    showHudPopup(pop, button);
    button.setAttribute('aria-expanded', 'true');
    editLayer._popup = { pop, button, close };
  });
  return button;
}

/**
 * The toolbar can be dragged anywhere (grab it anywhere except the buttons),
 * so it never covers the element you want to edit. Its spot is remembered.
 */
function makeToolbarDraggable(bar) {
  const place = (x, y) => {
    const r = bar.getBoundingClientRect();
    x = clamp(x, 0, Math.max(0, innerWidth - r.width));
    y = clamp(y, 0, Math.max(0, innerHeight - r.height));
    Object.assign(bar.style, { left: x + 'px', top: y + 'px', transform: 'none' });
    return { x: Math.round(x), y: Math.round(y) };
  };
  if (settings.toolbar) requestAnimationFrame(() => place(settings.toolbar.x, settings.toolbar.y));
  // Avoid pushing Done off-screen when selecting several items expands a moved toolbar.
  const resize = new ResizeObserver(() => {
    if (!bar.isConnected) { resize.disconnect(); return; }
    if (bar.style.transform === 'none') {
      const r = bar.getBoundingClientRect();
      place(r.left, r.top);
    }
  });
  resize.observe(bar);
  bar._resize = resize;

  bar.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button,input,label,.hudpop')) return;
    e.preventDefault();
    e.stopPropagation();
    const r = bar.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('dragging');
    const move = (ev) => { settings.toolbar = place(ev.clientX - dx, ev.clientY - dy); };
    const up = () => {
      bar.classList.remove('dragging');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      save();
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
  });
  // Double-click the bar (not a button): back to the default spot (top center, below the team score).
  bar.addEventListener('dblclick', (e) => {
    if (e.target.closest('button,input,label,.hudpop')) return;
    settings.toolbar = null;
    Object.assign(bar.style, { left: '', top: '', transform: '' });
    save();
  });
}

function closeEditor() {
  cancelAnimationFrame(rafId);
  if (drag) onDragEnd({ pointerId: drag.pointerId });
  editLayer?.querySelector('.toolbar')?._resize?.disconnect();
  if (editLayer) editLayer.remove();
  editLayer = null;
  boxes.clear();
}

function select(id) { layoutPick(id, false); }
/** The chat history box's lock (bottom right, his wish): closed = on the chat box (moves with it), open = on its own. */
const LOCK_SVG = {
  on: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/></svg>',
  off: '<svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 7.6-1.8"/></svg>',
};
function selectSync() {
  const b = boxes.get('chatHistory');
  const lock = b && b.querySelector('.lock');
  if (!lock) return;
  const on = !!followOf('chatHistory');
  if (lock.dataset.on === String(on)) return;
  lock.dataset.on = String(on);
  lock.classList.toggle('open', !on);
  lock.innerHTML = on ? LOCK_SVG.on : LOCK_SVG.off;
}
/** Detach: the history keeps its place on screen and moves on its own from now on. Attach: it keeps its place too and
 * moves with the chat box from now on (his wish: locking put it back at the game's place): its distance from where the
 * chat box would put it is kept (ox / oy, canvas px at root font size oR, applied in the scaling hook). */
function toggleChatDetach() {
  const { ox, oy, oR, ...l } = { ...(cur().layout.chatHistory || {}) };
  const sh = hud._chatShift || [0, 0];
  if (followOf('chatHistory')) {
    const box = hud._laid.chatHistory, vw = view();
    l.free = true;
    l.tx = round2(sh[0] || 0);
    l.ty = round2(sh[1] > 50000 ? 0 : sh[1] || 0); // (far below = hidden by the client: no place)
    cur().layout.chatHistory = l;
    // (pinned to the window like the score box, from where it is now)
    if (box && vw) setCanvasLayout('chatHistory', l, { left: vw.ox + box.x * vw.kx, top: vw.oy + box.y * vw.ky, width: box.w * vw.kx, height: box.h * vw.ky });
  } else {
    const nl = l.rows ? { rows: l.rows } : {};
    cur().layout.chatHistory = nl;
    // (where the chat box would put it now, without an offset: the offset = the rest)
    const d = hud._fdef.chatHistory;
    if (d && sh[1] < 50000) {
      const f = followTarget('chatHistory', d, d.S);
      const dx = round2((sh[0] || 0) - f.x), dy = round2((sh[1] || 0) - f.y);
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) Object.assign(nl, { ox: dx, oy: dy, oR: remPx() });
    }
    if (!Object.keys(nl).length) delete cur().layout.chatHistory;
  }
  selectSync();
  applyCss();
  save();
}

function resetSelected() {
  if (!selected) return;
  if (selected === 'radar') {
    cur().radar = null;
    hud.requestRebuild();
  } else if (SHIFTED.includes(selected)) {
    delete cur().layout[selected];
    hud.requestRebuild();
  } else if (selected === 'chatHistory' && !followOf('chatHistory')) {
    // (detached: back on the chat box, at the game's place; its lines stay)
    const rows = (cur().layout.chatHistory || {}).rows;
    if (rows) cur().layout.chatHistory = { rows }; else delete cur().layout.chatHistory;
    selectSync();
  } else {
    delete cur().layout[byId[selected].follows || selected];
    if (selected === 'chatHistory' && cur().layout.chatHistory) { delete cur().layout.chatHistory; hud.requestRebuild(); }
  }
  applyCss();
  layoutCommit();
}

/** Toolbar note: radar status and anything that can't be edited right now. */
function updateNote(missing) {
  if (!editLayer) return;
  const parts = [];
  if (['radar', ...SHIFTED].includes(selected) && !hud.canRebuild()) parts.push('Changes show from the next battle');
  if (selected === 'radar' && !hud.scaleKnown) parts.push('UI scale not detected yet, box may be off');
  if (missing.length === 1) parts.push('Not on screen: ' + missing[0]);
  else if (missing.length > 1) parts.push(`${missing.length} elements not on screen`);
  const text = parts.join(' · ');
  if (editLayer._note.textContent !== text) {
    editLayer._note.textContent = text;
    
  }
}

/** Current window rectangle of an element, or null if not on screen. */
/** Canvas elements we shift (and size) through their anchor. */
const SHIFTED = ['score', 'fund', 'overdrive', 'sideButtons', 'supplies', 'emoteButton', 'killFeed'];
const lastRect = {};

/** Ask the game where an element would be drawn right now (goes through our hook, which records it). */
function placeOwner(id) {
  const o = hud._owners[id];
  const vw = view();
  if (!o || !vw) return;
  try {
    const screen = { [o.names.w]: () => vw.W, [o.names.h]: () => vw.H };
    o.owner[o.names.place](screen, makeRect(o.names));
  } catch {}
}

function rectOf(el) {
  if (el.id === 'radar') {
    const vw = view();
    if (!vw || !hud.mode || prof().hidden.radar) return null;
    const r = radarToScreen(hud.mode, radarValues(hud.mode), vw);
    const sh = radarShift();
    return { ...r, left: r.left + sh.x * vw.kx, top: r.top + sh.y * vw.ky };
  }
  if (el.id === 'chatHistory') placeOwner(el.id); // the game only draws it while there are lines to show
  if (SHIFTED.includes(el.id) || el.id === 'chatHistory') {
    const r = measuredRect(el.id, false);
    if (r) lastRect[el.id] = r;
    // while dragging, keep showing where it was until the game reports the new spot
    return r || (drag && drag.el.id === el.id ? lastRect[el.id] : null);
  }
  if (el.canvas) return null; // supplies etc.: toggle only
  if (prof().hidden[el.id]) return null;
  const node = document.querySelector(el.sel);
  if (!node) return el.id === 'chatLogBtn' ? chatBtnGhost() : null; // (only there while the chat input is open)
  if (el.id === 'chat') { const c = chatInRect(node); if (c) return c; } // (the input field, not the wider element)
  if (el.content) {
    // Union of the parts that actually show something (e.g. visible messages).
    let u = null;
    for (const part of node.querySelectorAll(el.content)) {
      const p = part.getBoundingClientRect();
      if (p.width < 2 || p.height < 2 || !part.textContent.trim()) continue;
      u = u
        ? { l: Math.min(u.l, p.left), t: Math.min(u.t, p.top), r: Math.max(u.r, p.right), b: Math.max(u.b, p.bottom) }
        : { l: p.left, t: p.top, r: p.right, b: p.bottom };
    }
    if (u) return { left: u.l, top: u.t, width: u.r - u.l, height: u.b - u.t };
  }
  const r = node.getBoundingClientRect();
  return r.width >= 2 && r.height >= 2 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
}

/** Element name for the current preset (some differ in the centered interface). */
function labelOf(el) {
  return el.centeredOff && baseOf() === 'centered' && el.labelCentered ? el.labelCentered : el.label;
}

function makeBox(el) {
  const box = h('div', { class: 'box' + (el.id === 'radar' ? ' round' : '') },
    h('span', { class: 'name' }, labelOf(el)));
  // (the chat history: its top edge sets how many lines it keeps (chatRows), its right edge the line length (chatWidth))
  for (const corner of el.id === 'chatHistory' ? ['n', 'e'] : el.resizable === false ? [] : ['nw', 'ne', 'sw', 'se']) {
    const handle = h('div', { class: 'h ' + corner });
    handle.addEventListener('pointerdown', (e) => startDrag(e, el, corner));
    box.append(handle);
  }
  if (el.id === 'chatHistory') {
    const lock = h('button', { class: 'lock', type: 'button' });
    lock.addEventListener('pointerdown', (e) => e.stopPropagation());
    lock.addEventListener('click', (e) => { e.stopPropagation(); toggleChatDetach(); layoutCommit(); });
    box.append(lock);
  }
  box.addEventListener('pointerdown', (e) => {
    if (e.target.classList.contains('h')) return;
    startDrag(e, el, null);
  });
  editLayer.append(box);
  return box;
}

/** Keeps the boxes on top of the elements every frame (the game re-renders). */
function loop() {
  if (!editLayer) return;
  // (out of the battle (left, kicked): the editor closes; a moment's grace for a HUD the game is just building again)
  if (hudThere()) editHudAt = performance.now();
  else if (performance.now() - editHudAt > 1000) { closeEditor(); return; }
  rafId = requestAnimationFrame(loop); // (first: an error below must not leave the boxes standing still)
  let any = false;
  const missing = [];
  for (const el of ELEMENTS) {
    // Keep every selection frame on the same pointer sample. Some game
    // elements update each frame, others only after a deferred HUD rebuild.
    const r = drag?.frames?.get(el.id) || rectOf(el);
    let box = boxes.get(el.id);
    if (!r) {
      if (box) { box.remove(); boxes.delete(el.id); }
      if (el.movable !== false && !el.optional && !prof().hidden[el.id]) {
        missing.push(el.id === 'radar' && !hud.mode ? 'Radar (game script not patched, see F8 menu)' : labelOf(el));
      }
      continue;
    }
    any = true;
    if (!box) {
      box = makeBox(el);
      boxes.set(el.id, box);
      box.classList.toggle('sel', layoutTools.ids.has(el.id));
      if (el.id === 'chatHistory') selectSync();
    }
    if (el.id === selected) layoutTools.fields.forEach((f, i) => {
      const value = String(Math.round(i ? r.top : r.left));
      if (root.activeElement !== f && f.value !== value) f.value = value;
    });
    const old = box._bounds;
    if (!old || old.left !== r.left || old.top !== r.top || old.width !== r.width || old.height !== r.height) {
      box._bounds = { left: r.left, top: r.top, width: r.width, height: r.height };
      Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
    }
    if (el.id === 'chatHistory') {
      const w = Math.round(hud.chatWidth() * 100);
      const nm = box.querySelector('.name'), t = `${labelOf(el)} · ${hud.chatRows()} lines${w !== 100 ? ` · ${w} % wide` : ''}`;
      if (nm && nm.textContent !== t) nm.textContent = t;
    }
    // Smaller boxes on top; screen-sized ones are only grabbed by their name tag.
    const area = r.width * r.height;
    const z = String(Math.max(1, 1000000 - Math.round(area / 10)));
    if (box.style.zIndex !== z) box.style.zIndex = z;
    // (the chat history grown to the top stays a normal box: grabbed anywhere, smaller ones still on top of it)
    box.classList.toggle('big', el.id !== 'chatHistory' && area > 0.35 * innerWidth * innerHeight);
    // (a box at the window's top: its name tag inside, else it sat above the screen)
    box.classList.toggle('top', r.top < 22);
  }
  updateNote(any ? missing : []);
}

// --------------------------------------------------------- drag & resize

const OPPOSITE = { nw: 'se', ne: 'sw', sw: 'ne', se: 'nw' };

function cornerPoint(r, corner) {
  return {
    x: corner.includes('w') ? r.left : r.left + r.width,
    y: corner.includes('n') ? r.top : r.top + r.height,
  };
}

/** An element's layout as if it had been set at the current window size. */
function layoutNow(id) {
  if (shiftedNow(id)) return canvasLayoutNow(id);
  const l = { dx: 0, dy: 0, s: 1, ...(cur().layout[id] || {}) };
  const now = byId[id] && !byId[id].canvas ? htmlLayout(id) : null;
  return now ? { ...l, dx: Math.round(now.dx), dy: Math.round(now.dy) } : l;
}

function startDrag(e, el, corner) {
  e.preventDefault();
  e.stopPropagation();
  if (!corner && (e.ctrlKey || e.metaKey)) { layoutPick(el.id, true); return; }
  if (corner || !layoutTools.ids.has(el.id)) select(el.id);
  const r = rectOf(el);
  if (!r) return;
  drag = {
    el,
    items: !corner && layoutTools.ids.size > 1 ? layoutItems() : null,
    corner,                                   // null = move
    x0: e.clientX,
    y0: e.clientY,
    r0: r,
    fixed: corner && OPPOSITE[corner] ? cornerPoint(r, OPPOSITE[corner]) : null,
    rows0: corner === 'n' ? hud.chatRows() : 0,
    w0: corner === 'e' ? hud.chatWidth() : 0,
    target: followOf(el.id) || el.id,         // dragging the chat history moves the chat box (unless detached)
    layout0: layoutNow(followOf(el.id) || el.id),
    pointerId: e.pointerId,
  };
  if (drag.items) {
    drag.frames = new Map();
    for (const id of layoutTools.ids) {
      const box = boxes.get(id);
      if (box?._bounds) drag.frames.set(id, { ...box._bounds, x0: box._bounds.left, y0: box._bounds.top });
    }
  }
  e.target.setPointerCapture(e.pointerId);
  window.addEventListener('pointermove', onDragMove, true);
  window.addEventListener('pointerup', onDragEnd, true);
  window.addEventListener('pointercancel', onDragEnd, true);
}

function showGuides(v, hz, gx = innerWidth / 2, gy = innerHeight / 2) {
  if (!editLayer) return;
  editLayer.querySelector('.guide.v').style.cssText = `display:${v ? 'block' : 'none'};left:${gx}px`;
  editLayer.querySelector('.guide.h').style.cssText = `display:${hz ? 'block' : 'none'};top:${gy}px`;
}

/*
 * Lining up with other elements: the moved box's left edge / center / right
 * edge (and top / middle / bottom) snap to another box's, when within SNAP px.
 * Returns the correction and where to draw the guide.
 */
function snapToOthers(el, rect) {
  // (a part inside another one snaps to it too: the chat log button to the chat box, 0.2.14; the other way not, the
  // button moves along with the chat)
  const skip = new Set([el.id, followOf(el.id), ...ELEMENTS.filter((x) => x.parent === el.id || followOf(x.id) === el.id).map((x) => x.id)]);
  const xs = [rect.left, rect.left + rect.width / 2, rect.left + rect.width];
  const ys = [rect.top, rect.top + rect.height / 2, rect.top + rect.height];
  let bx = null, by = null;
  for (const [id, box] of boxes) {
    if (skip.has(id)) continue;
    const o = box.getBoundingClientRect();
    if (o.width < 2 || o.height < 2) continue;
    for (const a of xs) for (const b of [o.left, o.left + o.width / 2, o.right]) {
      const d = b - a;
      if (Math.abs(d) < SNAP && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, at: b };
    }
    for (const a of ys) for (const b of [o.top, o.top + o.height / 2, o.bottom]) {
      const d = b - a;
      if (Math.abs(d) < SNAP && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, at: b };
    }
  }
  return { bx, by };
}

function onDragMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  e.preventDefault();
  const { el, r0 } = drag;
  const ddx = e.clientX - drag.x0;
  const ddy = e.clientY - drag.y0;
  if (drag.items) {
    const dx = Math.round(ddx), dy = Math.round(ddy);
    for (const r of drag.frames.values()) { r.left = r.x0 + dx; r.top = r.y0 + dy; }
    layoutTranslate(drag.items, dx, dy);
    return;
  }

  if (drag.corner === 'n') {
    // ---- the chat history's lines: one more per line height dragged up (the game rebuilds its HUD for each change), up to
    // the window's top (it grows upwards from its bottom)
    // (a line's height from the game's own last layout (the box measured at the press can be one rebuild behind: it let
    // the history grow past the window's top); the larger of the two)
    const fd = hud._fdef.chatHistory, vw = view();
    const live = fd && fd.rows > 0 && vw ? (fd.h / fd.rows) * vw.ky : 0;
    const rowPx = Math.max(4, r0.height / drag.rows0, live || 0);
    const fit = Math.max(1, Math.floor((r0.top + r0.height - CHAT_TOP_GAP) / rowPx));
    const rows = clamp(Math.round(drag.rows0 - ddy / rowPx), 1, Math.min(CHAT_ROWS_MAX, fit));
    if (rows !== hud.chatRows()) {
      const l = { ...(cur().layout.chatHistory || {}) };
      const base = Math.round(rows * hud.chatSize() * hud.chatLine() * 100) / 100; // (kept at size and spacing 100 %)
      if (Math.abs(base - 8) < 0.01) delete l.rows; else l.rows = base;
      if (Object.keys(l).length) cur().layout.chatHistory = l; else delete cur().layout.chatHistory;
      hud.requestRebuild();
    }
    return;
  }

  if (drag.corner === 'e') {
    // ---- the chat history's line length (0.2.23, his wish): the box's width, in 5 % steps of the game's (30-100 %); the game
    // lays its lines out again with each step (a HUD rebuild, like the lines above). It grows from its left edge.
    const w = clamp(Math.round((drag.w0 * (r0.width + ddx) / Math.max(1, r0.width)) * 20) / 20, 0.3, 1);
    if (w !== hud.chatWidth()) {
      settings.chatWidth = w;
      hud.requestRebuild();
    }
    return;
  }

  if (!drag.corner) {
    // ---- move, with snapping of the element's center to the screen's center lines
    let mx = ddx;
    let my = ddy;
    const cx = r0.left + r0.width / 2 + mx;
    const cy = r0.top + r0.height / 2 + my;
    // (Shift held: no snapping at all, 0.2.14, his wish)
    const free = e.shiftKey;
    const snapV = !free && Math.abs(cx - innerWidth / 2) < SNAP;
    const snapH = !free && Math.abs(cy - innerHeight / 2) < SNAP;
    if (snapV) mx += innerWidth / 2 - cx;
    if (snapH) my += innerHeight / 2 - cy;
    // otherwise line up with other elements (edges and centers)
    let gx, gy;
    const o = free ? {} : snapToOthers(el, { left: r0.left + mx, top: r0.top + my, width: r0.width, height: r0.height });
    if (!snapV && o.bx) { mx += o.bx.d; gx = o.bx.at; }
    if (!snapH && o.by) { my += o.by.d; gy = o.by.at; }
    // elements with a place of their own (flag timers beside the score) snap back into it
    drag.home = false;
    const home = !free && homeCenter(el);
    if (home) {
      const hx = home.x - (r0.left + r0.width / 2 + ddx), hy = home.y - (r0.top + r0.height / 2 + ddy);
      if (Math.abs(hx) < SNAP * 1.5 && Math.abs(hy) < SNAP * 1.5) {
        mx = ddx + hx; my = ddy + hy; drag.home = true; gx = home.x; gy = home.y;
      }
    }
    showGuides(snapV || !!o.bx || drag.home, snapH || !!o.by || drag.home, gx, gy);
    if (drag.home) {
      const s0 = (cur().layout[el.id] || {}).s;
      cur().layout[el.id] = s0 && s0 !== 1 ? { s: s0, home: true } : { home: true };
      applyCss();
      return;
    }

    if (el.id === 'radar') {
      setRadarRect({ left: r0.left + mx, top: r0.top + my, width: r0.width, height: r0.height });
    } else if (shiftedNow(el.id)) {
      const vw = view();
      if (vw) setCanvasLayout(el.id, { ...drag.layout0, tx: drag.layout0.tx + mx / vw.kx, ty: drag.layout0.ty + my / vw.ky },
        { left: r0.left + mx, top: r0.top + my, width: r0.width, height: r0.height });
    } else {
      const ps = parentScale(el);
      setLayout(drag.target, { ...drag.layout0, home: undefined, dx: Math.round((drag.layout0.dx || 0) + mx / ps), dy: Math.round((drag.layout0.dy || 0) + my / ps) });
    }
    return;
  }

  // ---- resize from a corner; the opposite corner stays where it is, aspect ratio is kept
  const F = drag.fixed;
  const ratio = Math.max(Math.abs(e.clientX - F.x) / r0.width, Math.abs(e.clientY - F.y) / r0.height);

  if (SHIFTED.includes(el.id)) {
    const s = clamp(drag.layout0.s * ratio, 0.4, 3);
    const k = s / drag.layout0.s;
    const w = r0.width * k;
    const hh = r0.height * k;
    const vw = view();
    const pv = hud._pivot[el.id];
    if (!vw || !pv) return;
    // The game scales the panel around a fixed point; with that point known,
    // pick the shift that keeps the opposite corner exactly where it is.
    const l0 = drag.layout0;
    const px = vw.ox + pv.x * vw.kx;
    const py = vw.oy + pv.y * vw.ky;
    const left0 = r0.left - l0.tx * vw.kx;     // where it would be without our shift
    const top0 = r0.top - l0.ty * vw.ky;
    const wantLeft = drag.corner.includes('w') ? F.x - w : F.x;
    const wantTop = drag.corner.includes('n') ? F.y - hh : F.y;
    const left = px + k * (left0 - px);
    const top = py + k * (top0 - py);
    setCanvasLayout(el.id, { ...l0, s: Math.round(s * 1000) / 1000, tx: (wantLeft - left) / vw.kx, ty: (wantTop - top) / vw.ky },
      { left: wantLeft, top: wantTop, width: w, height: hh });
    return;
  }

  if (el.id === 'radar') {
    const size = Math.max(30, r0.width * ratio);
    const left = drag.corner.includes('w') ? F.x - size : F.x;
    const top = drag.corner.includes('n') ? F.y - size : F.y;
    setRadarRect({ left, top, width: size, height: size });
    return;
  }

  const s = clamp(drag.layout0.s * ratio, MIN_SCALE, MAX_SCALE);
  const next = { ...drag.layout0, s: Math.round(s * 1000) / 1000 };
  setLayout(el.id, next);
  // Scaling happens around the element's center; shift it so the fixed corner stays put.
  const r = rectOf(el); // (the chat log button: its kept place while the chat is closed)
  if (!r) return;
  const now = cornerPoint(r, OPPOSITE[drag.corner]);
  const ps = parentScale(el);
  setLayout(el.id, { ...next, dx: Math.round(next.dx + (F.x - now.x) / ps), dy: Math.round(next.dy + (F.y - now.y) / ps) });
}

function onDragEnd(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  if (drag.home) { const l = cur().layout[drag.el.id]; if (l && !l.s) delete cur().layout[drag.el.id]; applyCss(); }
  drag = null;
  showGuides(false, false);
  window.removeEventListener('pointermove', onDragMove, true);
  window.removeEventListener('pointerup', onDragEnd, true);
  window.removeEventListener('pointercancel', onDragEnd, true);
  layoutCommit();
}

/** Elements inside another one (chat log button in the chat box) move in its scaled space. */
function parentScale(el) {
  if (!el.parent) return 1;
  const p = htmlLayout(el.parent);
  return (p && p.s) || 1;
}

function setLayout(id, l, batch) {
  const { W, H, px, py, ax, ay, R0, rx0, ry0, ref, fol, ...rest } = l; // re-pinned below for the current window
  cur().layout[id] = rest;
  if (batch) { batch.push(id); return; }
  applyCss();
  pinHtml(id);
}

function setRadarRect(rect) {
  const vw = view();
  if (!vw || !hud.mode || hud.mode !== baseOf()) return;
  const v = screenToRadar(hud.mode, rect, vw);
  const left = (rect.left - vw.ox) / vw.kx;
  const top = (rect.top - vw.oy) / vw.ky;
  const size = rect.width / vw.kx;
  const px = pinOf(left + size / 2, vw.W);
  const py = pinOf(top + size / 2, vw.H);
  const piv = hud._pivot.radar;
  cur().radar = piv && piv.W
    ? { ...v, W: piv.W, H: piv.H, qx: round2(piv.x), qy: round2(piv.y), S0: piv.S, px, py } // shifted live by the game's anchor
    : { ...v, W: vw.W, H: vw.H, left, top, px, py };
  hud.requestRebuild(); // show it in the game right away
}

function clamp(n, lo, hi) {
  return Math.min(hi, Math.max(lo, n));
}

