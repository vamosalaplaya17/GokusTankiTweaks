/*
 * HUD wheel (0.2.5, his design): your picked HUD presets (F8 › Battle HUD, the wheel icon in the preset list; none by
 * default) on one key, default Alt+H (Controls › Tanki Tweaks). Tapped: the next HUD of the wheel at once (a short
 * note says which). Held (250 ms): a wheel in the middle of the screen with their names; the mouse points at one,
 * letting go of the key (or a click) switches to it; the middle or Esc keeps the current one. Switching turns the
 * custom battle interface on, like choosing a preset in F8.
 */
var WHEEL_ICON = '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.6"/><path d="M12 3.5v6.1M12 14.4v6.1M3.5 12h6.1M14.4 12h6.1"/>';
function hudWheelIds() {
  const p = settings.presets || {};
  return (Array.isArray(settings.hudWheel) ? settings.hudWheel : []).filter((id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(p, id));
}
function wheelHint() {
  const n = hudWheelIds().length, k = keyText(ownKey('hudWheelKey', HUD_WHEEL_KEY)) || 'no key';
  return n ? `HUD wheel (${n}): ${k} tapped = next HUD, held = pick one with the mouse.`
    : `HUD wheel: add HUDs with the wheel icon in this list, then ${k} switches between them.`;
}
var wheelSt = { down: false, timer: 0, el: null, hover: -1, ids: [] };
function wheelApply(id) {
  const p = settings.presets[id];
  if (!p) return;
  settings.custom = true;
  settings.preset = id;
  presetUi.list = false;
  applyAll();
  if (panel) openMenu();
  toast(`HUD: ${p.name} (${BASE_LABEL[p.base] || p.base})`, 1500);
}
function wheelNext() {
  const ids = hudWheelIds();
  if (!ids.length) { toast('No HUDs in the wheel yet: add them in F8 › Battle HUD (wheel icon in the preset list)', 3000); return; }
  const at = settings.custom ? ids.indexOf(settings.preset) : -1;
  const id = ids[(at + 1) % ids.length];
  if (id === settings.preset && settings.custom) { toast(`Only one HUD in the wheel (${settings.presets[id].name})`, 2000); return; }
  wheelApply(id);
}
function wheelOpen() {
  const ids = hudWheelIds();
  if (!ids.length) { wheelNext(); return; }
  ensureHost();
  releaseMouse(); // (the game may hold the mouse for aiming: the pointer is needed here)
  wheelSt.ids = ids;
  wheelSt.hover = -1;
  const n = ids.length, R = 190, r0 = 66, mid = (R + r0) / 2; // (R: half the ring's CSS width, .tk-wheel .ring)
  const el = h('div', { class: 'tk-wheel' });
  const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ring.setAttribute('viewBox', `${-R} ${-R} ${2 * R} ${2 * R}`);
  ring.setAttribute('class', 'ring');
  const pt = (a, rad) => `${(Math.cos(a) * rad).toFixed(2)} ${(Math.sin(a) * rad).toFixed(2)}`;
  const step = (2 * Math.PI) / n;
  const sectors = ids.map((id, i) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    if (n === 1) {
      path.setAttribute('d', `M ${-R} 0 A ${R} ${R} 0 1 0 ${R} 0 A ${R} ${R} 0 1 0 ${-R} 0 M ${-r0} 0 A ${r0} ${r0} 0 1 1 ${r0} 0 A ${r0} ${r0} 0 1 1 ${-r0} 0 Z`);
      path.setAttribute('fill-rule', 'evenodd');
    } else {
      // (segment i centred on its label: the first at the top, then clockwise; a hair of a gap between them)
      const a0 = -Math.PI / 2 + (i - 0.5) * step + 0.012, a1 = -Math.PI / 2 + (i + 0.5) * step - 0.012, big = step > Math.PI ? 1 : 0;
      path.setAttribute('d', `M ${pt(a0, R)} A ${R} ${R} 0 ${big} 1 ${pt(a1, R)} L ${pt(a1, r0)} A ${r0} ${r0} 0 ${big} 0 ${pt(a0, r0)} Z`);
    }
    if (id === settings.preset && settings.custom) path.classList.add('cur');
    ring.append(path);
    return path;
  });
  el.append(ring);
  const labels = ids.map((id, i) => {
    const p = settings.presets[id], a = -Math.PI / 2 + i * step;
    const lab = h('div', { class: 'lab' + (id === settings.preset && settings.custom ? ' cur' : '') },
      h('b', {}, p.name), h('span', { class: `pbadge ${p.base}` }, BASE_LABEL[p.base] || p.base));
    lab.style.left = `calc(50% + ${(n === 1 ? 0 : Math.cos(a) * mid).toFixed(1)}px)`;
    lab.style.top = `calc(50% + ${(n === 1 ? -mid : Math.sin(a) * mid).toFixed(1)}px)`;
    el.append(lab);
    return lab;
  });
  const cTitle = h('small', {}, 'HUD'), cName = h('b', {}, settings.custom ? (cur().name || '') : "Game's own");
  const centre = h('div', { class: 'centre' }, cTitle, cName, h('i', {}, 'Esc: keep'));
  el.append(centre);
  const pickAt = (x, y) => {
    const b = ring.getBoundingClientRect(), dx = x - (b.left + b.width / 2), dy = y - (b.top + b.height / 2);
    if (Math.hypot(dx, dy) < r0 * (b.width / (2 * R))) return -1; // (the middle: keep the current one)
    if (n === 1) return 0;
    const a = (Math.atan2(dy, dx) + Math.PI / 2 + 2 * Math.PI + step / 2) % (2 * Math.PI);
    return Math.floor(a / step) % n;
  };
  const show = (i) => {
    wheelSt.hover = i;
    sectors.forEach((s, j) => s.classList.toggle('hov', j === i));
    labels.forEach((l, j) => l.classList.toggle('hov', j === i));
    const p = i >= 0 ? settings.presets[ids[i]] : null;
    cName.textContent = p ? p.name : (settings.custom ? (cur().name || '') : "Game's own");
    cTitle.textContent = p ? 'Switch to' : 'HUD';
  };
  // (outside the ring: nothing lit, a click there closes it like the middle)
  const outside = (x, y) => { const b = ring.getBoundingClientRect(); return Math.hypot(x - (b.left + b.width / 2), y - (b.top + b.height / 2)) > b.width / 2 + 8; };
  el.addEventListener('pointermove', (e) => show(outside(e.clientX, e.clientY) ? -1 : pickAt(e.clientX, e.clientY)));
  for (const t of ['pointerdown', 'mousedown', 'mouseup', 'pointerup', 'contextmenu', 'wheel']) el.addEventListener(t, (e) => { e.preventDefault(); e.stopPropagation(); });
  el.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    show(outside(e.clientX, e.clientY) ? -1 : pickAt(e.clientX, e.clientY));
    wheelClose(true); // (a HUD: switch to it; the middle or outside: keep the current one)
  });
  root.append(el);
  wheelSt.el = el;
  try { mmSearchTick(); } catch (e) { /* the next tick */ } // (fullscreen: Esc is the wheel's)
}
function wheelClose(apply) {
  clearTimeout(wheelSt.timer);
  wheelSt.timer = 0;
  wheelSt.down = false;
  const el = wheelSt.el;
  wheelSt.el = null;
  if (!el) return;
  el.remove();
  const id = wheelSt.hover >= 0 ? wheelSt.ids[wheelSt.hover] : null;
  if (apply && id && !(id === settings.preset && settings.custom)) wheelApply(id);
}
function wheelKeyIs(e, k) {
  return !!k && e.code === k.code && e.ctrlKey === !!k.ctrl && e.altKey === !!k.alt && e.shiftKey === !!k.shift && !e.metaKey;
}
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (wheelSt.el && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); wheelSt.hover = -1; wheelClose(false); return; }
  const k = ownKey('hudWheelKey', HUD_WHEEL_KEY);
  if (keyWait || !wheelKeyIs(e, k)) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat || wheelSt.down) return; // (held: the key repeats; the wheel opens once, from the timer)
  if (wheelSt.el) { wheelSt.hover = -1; wheelClose(false); return; } // (pressed again while it's open: closes it)
  wheelSt.down = true;
  wheelSt.timer = setTimeout(() => { wheelSt.timer = 0; if (wheelSt.down) wheelOpen(); }, 250);
}, true);
window.addEventListener('keyup', (e) => {
  if (!wheelSt.down) return;
  const k = ownKey('hudWheelKey', HUD_WHEEL_KEY) || {};
  // (letting go of the key or of one of its modifiers ends it: Alt may come up first)
  const ended = e.code === k.code || (k.alt && e.key === 'Alt') || (k.ctrl && e.key === 'Control') || (k.shift && e.key === 'Shift');
  if (!ended) return;
  e.preventDefault();
  // (Alt / Ctrl / Shift let go first: the game had its press, so it gets its release too, 0.3.0)
  if (e.code === k.code) e.stopImmediatePropagation();
  // (held long enough for the wheel: it stays open until a HUD is clicked, a click outside, Esc or the key again; 0.2.5)
  if (wheelSt.el) { wheelSt.down = false; return; }
  // (let go before the wheel came: a tap, the next HUD)
  clearTimeout(wheelSt.timer);
  wheelSt.timer = 0;
  wheelSt.down = false;
  try { wheelNext(); } catch (err) { hud.warn('HUD wheel', err); }
}, true);
/*
 * Hide / show the whole HUD (key hudHideKey, default V; Controls › Tanki Tweaks): in a battle every HUD part goes
 * (hud._allHidden: the HTML parts by CSS, the canvas ones through hidNow like a preset's hidden parts, and their
 * whole layer; a rebuild only without the layer's patch), the same key brings it back. Not saved: a new start shows the HUD. The chat shows while you type in it.
 */
let hudHideDown = ''; // the key whose press was taken here: only its release is too (0.3.0: set to e.g. Alt+W, every release of W was, and the tank drove on)
function hudToggleAll(on) {
  hud._allHidden = on;
  document.documentElement.toggleAttribute('data-tk-hudoff', on);
  applyCss();
  for (const el of ELEMENTS) if (el.visibility) { try { hud.applyVisibility(el.id); } catch (e) { /* not there */ } }
  // (the centre dot: patch aimDot; the game's whole 2D layer with the flag markers: patch hideOverlay; the kill feed (patch battleLog) is an element with visibility above)
  for (const id of ['aimDot', 'overlay']) { try { hud.applyVisibility(id); } catch (e) { /* not there */ } }
  if (!layerHooked()) { try { hud.requestRebuild(); } catch (e) { hud.warn('hide HUD rebuild', e); } }
}
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  const k = ownKey('hudHideKey', HUD_HIDE_KEY);
  // (while Alt turns the end screen's camera, the key works with Alt held too: Alt belongs to the camera then, 0.2.18, his wish)
  const hit = wheelKeyIs(e, k) || (!!k && !k.alt && e.altKey && orbitTurning()
    && wheelKeyIs({ code: e.code, ctrlKey: e.ctrlKey, altKey: false, shiftKey: e.shiftKey, metaKey: e.metaKey }, k));
  if (keyWait || panel || editLayer || !hit) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  if (!hud._allHidden && !accInBattle()) return;
  // (not in the end screen's last second: the game's own results look, everything shows)
  if (document.documentElement.hasAttribute('data-tk-endsolid')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  hudHideDown = e.code;
  if (e.repeat) return;
  hudToggleAll(!hud._allHidden);
}, true);
window.addEventListener('keyup', (e) => {
  if (!hudHideDown || e.code !== hudHideDown) return;
  hudHideDown = '';
  e.preventDefault(); e.stopImmediatePropagation();
}, true);
// (the window losing focus with the key held: nothing switches)
// (an open wheel stays: it closes only as above)
function clearShortcutState() {
  clearTimeout(wheelSt.timer);
  wheelSt.timer = 0;
  wheelSt.down = false;
  hudHideDown = '';
  blKeysDown.clear();
  blCancelMove();
  blWheelSum = 0;
  fieldDowns.clear();
  shieldDowns.clear();
  if (hud._escHold) escHoldEnd();
}
window.addEventListener('blur', clearShortcutState);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearShortcutState(); });

