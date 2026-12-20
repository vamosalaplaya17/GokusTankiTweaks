// Editor gestures are single undo steps, including the radar and the chat's resize handles.
const layoutTools = { ids: new Set(), groups: [], past: [], future: [] };
function layoutGroups(groups) {
  const used = new Set(), result = [];
  if (Array.isArray(groups)) for (const raw of groups.slice(0, ELEMENTS.length)) {
    if (!Array.isArray(raw)) continue;
    const ids = [...new Set(raw.slice(0, ELEMENTS.length))].filter(k => typeof k === 'string' && Object.hasOwn(byId, k) && !used.has(k));
    if (ids.length > 1) { result.push(ids); ids.forEach(k => used.add(k)); }
  }
  return result;
}
function layoutSnapshot() {
  return JSON.stringify([cur().layout, cur().radar, settings.chatWidth ?? 1, layoutTools.groups]);
}
function layoutCommit() {
  const x = layoutTools, now = layoutSnapshot();
  if (now === x.last) return;
  x.past.push(x.last);
  if (x.past.length > 80) x.past.shift();
  x.future.length = 0;
  x.last = now;
  layoutControls();
  save();
}
function layoutUndo(redo) {
  const x = layoutTools, from = redo ? x.future : x.past;
  if (!from.length || drag) return;
  (redo ? x.past : x.future).push(x.last);
  x.last = from.pop();
  [cur().layout, cur().radar, settings.chatWidth, x.groups] = JSON.parse(x.last);
  cur().groups = x.groups;
  select(null);
  applyCss(); hud.requestRebuild(); save();
}
function layoutPick(id, extend) {
  const x = layoutTools, ids = x.ids;
  if (!extend) ids.clear();
  if (id) {
    const group = x.groups.find(g => g.includes(id)) || [id], remove = extend && ids.has(id);
    for (const k of group) if (remove) ids.delete(k); else ids.add(k);
  }
  selected = ids.has(id) ? id : [...ids].pop() || null;
  for (const [k, el] of boxes) el.classList.toggle('sel', ids.has(k));
  selectSync(); layoutControls();
}
function layoutGroup(on) {
  const x = layoutTools;
  x.groups = x.groups.filter(g => !g.some(k => x.ids.has(k)));
  if (on && x.ids.size > 1) x.groups.push([...x.ids]);
  cur().groups = x.groups;
  layoutCommit();
}
function layoutItems() {
  const ids = layoutTools.ids, used = new Set(), items = [];
  const targets = new Set([...ids].map(id => followOf(id) || id));
  for (const id of ids) {
    const el = byId[id], target = followOf(id) || id;
    if (!el || !boxes.has(id) || used.has(target) || (el.parent && targets.has(el.parent))) continue;
    const rect = rectOf(el);
    if (!rect) continue;
    used.add(target);
    items.push({ el, target, rect, l: layoutNow(target), scale: parentScale(el) });
  }
  return items;
}
function layoutMove(item, dx, dy, batch) {
  const { el, target, rect, l, scale } = item;
  const to = { left: rect.left + dx, top: rect.top + dy, width: rect.width, height: rect.height };
  if (el.id === 'radar') return setRadarRect(to);
  if (shiftedNow(el.id)) {
    const v = view();
    if (v) setCanvasLayout(el.id, { ...l, tx: l.tx + dx / v.kx, ty: l.ty + dy / v.ky }, to);
  } else setLayout(target, { ...l, home: undefined, dx: (l.dx || 0) + dx / scale, dy: (l.dy || 0) + dy / scale }, batch);
}
function layoutTranslate(items, dx, dy) {
  const batch = [];
  for (const item of items) {
    // The timer already follows the scoreboard. Moving both would double the shift.
    if (/^flagTimer(Blue|Red)$/.test(item.target) && items.some(x => x.target === 'score')) continue;
    layoutMove(item, dx, dy, batch);
  }
  if (batch.length) { applyCss(); batch.forEach(pinHtml); }
}
function layoutOffsets(rects, horizontal, mode) {
  const p = horizontal ? 'left' : 'top', size = horizontal ? 'width' : 'height';
  const low = Math.min(...rects.map(r => r[p])), high = Math.max(...rects.map(r => r[p] + r[size]));
  if (mode === 'space') {
    const order = rects.slice().sort((a, b) => a[p] - b[p]);
    const gap = (order.at(-1)[p] - low - order.slice(0, -1).reduce((n, r) => n + r[size], 0)) / (order.length - 1);
    let at = low;
    const result = new Map();
    for (const r of order) { result.set(r, at - r[p]); at += r[size] + gap; }
    return rects.map(r => result.get(r));
  }
  return rects.map(r => low + mode * (high - low - r[size]) - r[p]);
}
function layoutAlign(horizontal, mode) {
  const items = layoutItems();
  if (items.length < (mode === 'space' ? 3 : 2)) return;
  const offsets = layoutOffsets(items.map(x => x.rect), horizontal, mode);
  items.forEach((x, i) => layoutMove(x, horizontal ? offsets[i] : 0, horizontal ? 0 : offsets[i]));
  layoutCommit();
}
function layoutNudge(x, y) {
  layoutTranslate(layoutItems(), x, y);
  layoutCommit();
}
function layoutControls() {
  if (!editLayer || !layoutTools.controls) return;
  const { undo, redo, multi, xy, group, ungroup, spacing, arrange } = layoutTools.controls;
  undo.disabled = !layoutTools.past.length; redo.disabled = !layoutTools.future.length;
  multi.hidden = layoutTools.ids.size < 2;
  if (multi.hidden && editLayer._popup?.pop === arrange) editLayer._popup.close();
  for (const b of spacing) b.disabled = layoutTools.ids.size < 3;
  group.hidden = layoutTools.groups.some(g => g.length === layoutTools.ids.size && g.every(id => layoutTools.ids.has(id)));
  ungroup.hidden = !layoutTools.groups.some(g => g.some(id => layoutTools.ids.has(id)));
  xy.hidden = !selected;
}
function layoutToolbar() {
  const x = layoutTools;
  x.ids.clear(); x.groups = layoutGroups(cur().groups); x.past = []; x.future = []; x.last = layoutSnapshot();
  const btn = (label, run) => h('button', { type: 'button', onclick: run }, label);
  const undo = btn('Undo', () => layoutUndo(false)), redo = btn('Redo', () => layoutUndo(true));
  const xy = h('span', { class: 'layoutxy' });
  x.fields = ['left', 'top'].map((p, i) => {
    const input = h('input', { type: 'number', step: '1', 'aria-label': i ? 'Y position' : 'X position' });
    input.addEventListener('change', () => {
      const r = selected && rectOf(byId[selected]);
      if (!r || !Number.isFinite(input.valueAsNumber)) return;
      const d = clamp(input.valueAsNumber, 0, (i ? innerHeight : innerWidth) - 8) - r[p];
      layoutNudge(i ? 0 : d, i ? d : 0);
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') input.blur(); });
    xy.append(h('label', {}, i ? 'Y ' : 'X ', input));
    return input;
  });
  const group = btn('Group', () => layoutGroup(true)), ungroup = btn('Ungroup', () => layoutGroup(false));
  const spacing = [btn('Space X', () => layoutAlign(true, 'space')), btn('Space Y', () => layoutAlign(false, 'space'))];
  const arrange = h('div', { class: 'hudpop arrange', popover: 'manual' },
    ...['Left', 'Center X', 'Right', 'Top', 'Center Y', 'Bottom'].map((s, i) => btn(s, () => layoutAlign(i < 3, (i % 3) / 2))),
    h('div', { class: 'spacing' }, ...spacing));
  arrange.addEventListener('click', e => { if (e.target.closest('button')) editLayer._popup?.close(); });
  const multi = h('span', { class: 'layoutxy' }, group, ungroup, editorPopupButton('Align', arrange), arrange);
  x.controls = { undo, redo, multi, xy, group, ungroup, spacing, arrange };
  return [undo, redo, xy, multi];
}
window.addEventListener('keydown', e => {
  if (!editLayer || drag || (root.activeElement && root.activeElement.tagName === 'INPUT')) return;
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.code];
  if ((e.ctrlKey || e.metaKey) && ['KeyZ', 'KeyY'].includes(e.code)) layoutUndo(e.code === 'KeyY' || e.shiftKey);
  else if (selected && d) layoutNudge(...d.map(n => n * (e.shiftKey ? 10 : 1)));
  else return;
  e.preventDefault(); e.stopImmediatePropagation();
}, true);
