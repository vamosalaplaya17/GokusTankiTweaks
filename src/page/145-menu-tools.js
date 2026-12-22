// Reuse each setting's own controls so dependencies and side effects still run.
function menuSetting(it) {
  if (typeof it === 'string') {
    const off = byId[it].centeredOff && baseOf() === 'centered';
    return ['hud.' + it, off ? cur().hidden[it] === false : !cur().hidden[it], !off];
  }
  if (TAB_OPTIONS.includes(it)) {
    const key = it.tab ? 'tab.' + it.tab : it.feature;
    return [key, tabOptionOn(it), it.tab ? true : PROFILE.defaults?.[key]];
  }
  if (it.result) {
    const value = resultOptionOn(it);
    return ['results.' + it.result, value, it.result !== 'sync' && activeTab().resultColumns?.sync !== false ? value : true];
  }
  if (it.slider) return ['flag.' + it.slider, flagSec(it.slider), FLAG_SEC_DEFAULT[it.slider]];
  const key = it.feature || it.choice || (it.chatLook && 'chat' + it.chatLook[0].toUpperCase() + it.chatLook.slice(1));
  if (key) return [key, settings[key], PROFILE.defaults?.[key]];
}
function menuList(key) {
  const ui = settings.menuUi;
  if (!Array.isArray(ui[key])) ui[key] = [];
  return ui[key];
}
function menuTrack(it, node) {
  const spec = menuSetting(it);
  if (!spec) return node;
  const [id] = spec, stars = menuList('stars');
  const star = h('button', { type: 'button', class: 'qstar', 'aria-label': 'Favorite ' + (it.result ? 'results ' : '') + (byId[it]?.label || it.label) });
  const paint = () => {
    star.setAttribute('aria-pressed', String(stars.includes(id)));
    star.textContent = stars.includes(id) ? '★' : '☆';
  };
  paint();
  star.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    if (stars.includes(id)) stars.splice(stars.indexOf(id), 1); else stars.push(id);
    paint(); save();
    if (menuPage === 'stars') openMenu();
  });
  const line = node.matches('.row') ? node : node.querySelector('.row');
  line.append(star);
  const recent = () => {
    const list = menuList('recent');
    if (list[0] === id) return;
    settings.menuUi.recent = [id, ...list.filter(k => k !== id)].slice(0, 15);
    save();
  };
  line.addEventListener('click', recent);
  line.addEventListener('change', recent);
  return node;
}
function menuReview(page, render) {
  const items = new Map(), out = [];
  function add(it) {
    const el = typeof it === 'string' ? byId[it] : it;
    const spec = menuSetting(it);
    if (spec) items.set(spec[0], it);
    for (const child of el.sub || el.items || []) add(child);
  }
  for (const sec of MENU_SECTIONS) sec.items.forEach(add);
  for (const area of MENU_AREAS) areaItems(area).forEach(add);
  for (const key of page === 'changed' ? items.keys() : menuList(page)) {
    const it = items.get(key);
    if (!it) continue;
    const [, value, def] = menuSetting(it);
    if (page === 'changed' && (def === undefined || value === def || key === 'replayMax')) continue;
    const row = menuTrack(it, render(it));
    const box = h('div', { class: 'review' }, row);
    if (def !== undefined && key !== 'replayMax') {
      const label = v => it.options?.find(a => a[0] === v)?.[1] ?? (v == null ? 'Game' : v === true ? 'On' : v === false ? 'Off' : String(v));
      const info = h('span'), reset = h('button', { class: 'restore' }, 'Restore');
      const sync = () => {
        const now = menuSetting(it)[1];
        info.textContent = label(now) + '  ·  Default ' + label(def);
        reset.hidden = now === def;
        reset.disabled = !!row.querySelector('input:disabled, .miniseg:disabled');
      };
      reset.onclick = () => {
        if (it.slider) {
          const range = row.querySelector('input');
          range.value = def; range.dispatchEvent(new Event('input'));
        } else if (it.chatLook) row.querySelector('.lreset').click();
        else if (it.choice) [...row.querySelectorAll('.miniseg')].find(b => b.dataset.v === def)?.click();
        else row.querySelector('input').click();
        sync();
      };
      sync();
      for (const event of ['change', 'click', 'input']) row.addEventListener(event, sync);
      box.append(h('div', { class: 'quicknav' }, info, reset));
    }
    out.push(box);
  }
  if (page === 'changed') {
    if (settings.custom && PROFILE.defaults?.custom === false) {
      const restore = h('button', { class: 'restore', onclick: () => { settings.custom = false; applyAll(); openMenu(); } }, 'Restore');
      out.unshift(h('div', { class: 'review' }, h('div', { class: 'row' }, 'Custom battle interface'),
        h('div', { class: 'quicknav' }, 'On · Default Off · Keeps your presets', restore)));
    }
    for (const d of TWEAK_KEYS) {
      if (keyText(d.get()) === keyText(d.def)) continue;
      const conflict = keyConflict(d.id, d.def);
      const b = h('button', { class: 'restore', onclick: () => { setTweakKey(d.id, d.def || null); openMenu(); } }, conflict ? 'Used by ' + conflict.label : 'Restore');
      b.disabled = !!conflict;
      out.push(h('div', { class: 'review' }, h('div', { class: 'row' }, d.label, h('kbd', {}, keyText(d.get()) || 'None')),
        h('div', { class: 'quicknav' }, 'Default ' + (keyText(d.def) || 'None'), b)));
    }
  }
  return out.length ? out : [h('div', { class: 'msnone' }, page === 'stars' ? 'Click ☆ beside a setting to keep it here.' : page === 'changed' ? 'No changes to individual controls.' : 'Your recently used controls will appear here.')];
}

// Keep native edge pins intact. Older, unpinned layouts only have pixel offsets.
function layoutCopy(source, W, H) {
  const copy = JSON.parse(JSON.stringify(source));
  for (const l of Object.values(copy.layout)) {
    if (!l || l.home) continue;
    if (l.W && l.H) {
      // Rebase the reference rectangle without changing distance to the chosen pin.
      for (const [dimension, key, delta] of [['W', 'x', W - l.W], ['H', 'y', H - l.H]]) {
        const pin = l['p' + key] ?? 0;
        if (Number.isFinite(l['q' + key])) l['q' + key] += pin * delta;
        if (Number.isFinite(l['r' + key + '0'])) l['r' + key + '0'] += pin * delta;
        if (Number.isFinite(l['d' + key])) l['d' + key] += (pin - (l['a' + key] ?? 0)) * delta;
        l[dimension] += delta;
      }
      continue;
    }
    for (const k of ['dx', 'tx', 'dy', 'ty']) if (Number.isFinite(l[k])) l[k] = Math.round(l[k] * (k.endsWith('x') ? W / innerWidth : H / innerHeight));
  }
  copy.name = source.name.slice(0, 16) + ' · ' + W + '×' + H;
  return copy;
}
function menuPreview(render) {
  const select = label => h('select', { 'aria-label': label });
  const presets = select('Source preset'), sizes = select('Preview size');
  for (const [id, p] of Object.entries(settings.presets)) presets.append(h('option', { value: id }, p.name));
  presets.value = settings.preset;
  for (const size of new Set([innerWidth + '×' + innerHeight, '1280×720', '1920×1080', '2560×1440', '3440×1440', '3840×2160'])) sizes.append(h('option', {}, size));
  const stage = h('div', { class: 'hudsample' });
  const readout = h('div', { class: 'hudreadout' });
  const sample = h('div', { class: 'fontsample' }, 'Team   Hold the flag!   01:23   Alex · 8/12');
  const copy = h('button', {}, 'Save as new preset');
  const source = () => layoutCopy(settings.presets[presets.value], ...sizes.value.split('×').map(Number));
  const draw = () => {
    const p = source(), [W, H] = sizes.value.split('×').map(Number);
    const live = settings.custom && presets.value === settings.preset && hudThere();
    const scale = Math.min(W / 1920, H / 1080), outside = [];
    let measured = 0;
    stage.style.aspectRatio = W + '/' + H;
    stage.replaceChildren();
    function part(id, text, x, y, w, h0) {
      if (p.hidden[id]) return;
      const def = byId[id], l = p.layout[id] || {};
      const r = live && def && rectOf(def);
      if (r) {
        const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const px = l.px ?? pinOf(cx, innerWidth), py = l.py ?? pinOf(cy, innerHeight);
        const ratio = Math.min(W / innerWidth, H / innerHeight);
        x = px + (cx - px * innerWidth) * ratio / W;
        y = py + (cy - py * innerHeight) * ratio / H;
        w = r.width * ratio; h0 = r.height * ratio;
        measured++;
      } else if (id === 'radar') {
        const mode = p.base === 'centered' ? 'centered' : 'normal';
        const v = p.radar || RADAR_DEFAULTS[mode];
        const k = v.W && v.S0 ? v.S0 : scale;
        const cw = v.W || W, ch = v.H || H;
        w = h0 = v.size * k;
        const cx = mode === 'centered' ? cw / 2 + k * v.x : k * v.x + w / 2;
        const cy = mode === 'centered' ? ch + k * v.y - w / 2 : k * v.y + h0 / 2;
        x = (cx + (v.px ?? 0) * (W - cw)) / W;
        y = (cy + (v.py ?? 0) * (H - ch)) / H;
      } else {
        const shift = canvasShift(l, { x: x * W, y: y * H, W, H, S: l.S0 });
        x += (l.dx ?? shift.x) / W;
        y += (l.dy ?? shift.y) / H;
        w *= scale * (l.s || 1); h0 *= scale * (l.s || 1);
      }
      const label = def?.label || id;
      const left = Math.round(x * W - w / 2), top = Math.round(y * H - h0 / 2);
      if (left < -1 || top < -1 || left + w > W + 1 || top + h0 > H + 1) outside.push(label);
      const detail = label + '  ·  X ' + left + '   Y ' + top + '  ·  ' + Math.round(w) + ' × ' + Math.round(h0) + ' px';
      const node = h('span', { class: 'part', 'data-id': id, tabindex: '0', 'aria-label': detail }, text);
      Object.assign(node.style, { left: 100*x+'%', top: 100*y+'%', width: 100*w/W+'%', height: 100*h0/H+'%' });
      node.onmouseenter = node.onfocus = () => { readout.textContent = detail; };
      node.onmouseleave = node.onblur = () => { readout.textContent = readout.dataset.summary; };
      stage.append(node);
    }
    part('playerInfo', '★  Player  ·  XP', .09, .055, 285, 62);
    part('fps', 'FPS  120', .958, .04, 110, 40);
    part('score', '⚑  3      1:32      2  ⚑', .5, .04, 340, 46);
    part('radar', '▲');
    part('killFeed', 'Blaze  ›  Echo', .91, .15, 265, 55);
    part('supplies', '1   2   3   4   5', .5, .925, 310, 75);
    part('overdrive', '78%', .64, .925, 95, 75);
    part('fund', '♦ 250', .94, .925, 164, 54);
    part('chat', 'Team  ·  Go!', .13, .86, 420, 55);
    part('clientInfo', 'UID  ·  Server', .875, .978, 396, 30);
    readout.textContent = readout.dataset.summary = (measured ? measured + ' measured, remaining positions estimated. ' : 'Estimated positions. ')
      + (outside.length ? 'Outside the screen — ' + outside.join(', ') : 'Hover over an element for its position and size.');
    sample.style.color = settings.chatColor || '#fff';
    sample.style.fontSize = 16 * hud.chatSize() + 'px';
    sample.style.fontFamily = chatFontCss(hud.chatFontName() || 'Segoe UI');
    sample.style.lineHeight = String(hud.chatLine() * 1.3);
  };
  copy.onclick = () => {
    const id = 'p' + Date.now().toString(36);
    const preset = source(), name = preset.name;
    const taken = new Set(Object.values(settings.presets).map(p => p.name));
    for (let i = 2; taken.has(preset.name); i++) {
      const suffix = ' (' + i + ')';
      preset.name = name.slice(0, 32 - suffix.length) + suffix;
    }
    settings.presets[id] = preset;
    selectPreset(id);
  };
  const chat = MENU_SECTIONS.flatMap(s => s.items).find(it => it.game === 'showChat').sub;
  const box = h('div', {}, h('div', { class: 'quicknav' }, presets, sizes, copy),
    stage, readout, h('div', { class: 'card' }, sample, ...chat.filter(x => x.chatLook && x.chatLook !== 'time').map(render)));
  for (const type of ['change', 'input', 'click']) box.addEventListener(type, e => {
    if (!stage.contains(e.target)) draw();
  });
  draw();
  return box;
}
