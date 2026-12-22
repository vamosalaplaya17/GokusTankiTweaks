// ------------------------------------------------------------ share codes
/*
 * A preset as one copyable line: "TKHUD1." + base64url(deflate(JSON)).
 * Holds the name, the game interface it builds on, hidden elements and
 * positions/sizes (stored relative to the screen, so they fit other window
 * sizes too). Codes come from other people: only known elements, plain
 * numbers and booleans are taken over.
 */
const SHARE_PREFIX = 'TKHUD1.';
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_]{0,23}$/;
const isElement = (id) => Object.prototype.hasOwnProperty.call(byId, id);

async function pipeBytes(bytes, stream, limit = 200000) {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > limit) { reader.cancel(); throw new Error('too big'); }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function encodePreset(p) {
  const data = { n: p.name, b: p.base === 'centered' ? 'centered' : 'normal', h: p.hidden || {}, l: p.layout || {}, r: p.radar || null, t: presetTab(p.tab) };
  const json = JSON.stringify(data, (k, v) => (typeof v === 'number' ? Math.round(v * 10000) / 10000 : v));
  const z = await pipeBytes(new TextEncoder().encode(json), new CompressionStream('deflate-raw'));
  let bin = '';
  for (const b of z) bin += String.fromCharCode(b);
  return SHARE_PREFIX + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function cleanValue(v, depth) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') return v === 'a' ? v : undefined; // (a layout's only text is ref: 'a'; another one would reach the game's drawing as a number)
  if (depth > 0 && v && typeof v === 'object' && !Array.isArray(v)) {
    const o = {};
    let n = 0;
    for (const [k, x] of Object.entries(v)) {
      if (!SAFE_KEY.test(k) || k === 'constructor' || ++n > 64) continue;
      const c = cleanValue(x, depth - 1);
      if (c !== undefined) o[k] = c;
    }
    return o;
  }
  return undefined;
}

/** Share code -> preset (without id), or throws with a message for the user. */
async function decodePreset(text) {
  const m = String(text || '').replace(/\s+/g, '').match(/TKHUD1\.([A-Za-z0-9_-]{8,40000})/);
  if (!m) throw new Error('That isn\'t a HUD share code (they start with TKHUD1.)');
  let data;
  try {
    const bin = atob(m[1].replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    data = JSON.parse(new TextDecoder().decode(await pipeBytes(bytes, new DecompressionStream('deflate-raw'))));
  } catch {
    throw new Error('This code is damaged or incomplete. Copy it again in full.');
  }
  if (!data || typeof data !== 'object') throw new Error('This code is damaged or incomplete.');
  const out = { ...emptyPreset(), name: (typeof data.n === 'string' && data.n.trim().slice(0, 32)) || 'Shared HUD', base: data.b === 'centered' ? 'centered' : 'normal' };
  for (const [id, v] of Object.entries(data.h && typeof data.h === 'object' ? data.h : {})) {
    if (isElement(id) && typeof v === 'boolean') out.hidden[id] = v;
  }
  for (const [id, v] of Object.entries(data.l && typeof data.l === 'object' ? data.l : {})) {
    if (!isElement(id) || id === 'radar') continue;
    const c = cleanValue(v, 3);
    if (c && typeof c === 'object') out.layout[id] = c;
  }
  const r = cleanValue(data.r, 2);
  out.radar = r && typeof r === 'object' ? r : null;
  out.tab = presetTab(isObj(data.t) ? data.t : settings);
  delete out.hidden.chat;
  delete out.hidden.chatHistory;
  return out;
}

function shareSummary(p) {
  const moved = Object.keys(p.layout).length + (p.radar ? 1 : 0);
  const hidden = Object.values(p.hidden).filter((v) => v === true).length;
  return `"${p.name}" · based on the game's ${BASE_LABEL[p.base].toLowerCase()} interface · ${moved} moved/resized, ${hidden} hidden`;
}

function uniqueName(name) {
  const names = new Set(Object.values(settings.presets).map((p) => p.name));
  if (!names.has(name)) return name;
  for (let i = 2; ; i++) {
    const n = `${name.slice(0, 27)} (${i})`;
    if (!names.has(n)) return n;
  }
}

// ------------------------------------------------------------ presets UI
const presetUi = { list: false, mode: null, from: 'copy', decoded: null, fresh: false }; // mode: null | 'new' | 'rename' | 'share' | 'delete'
const BASE_LABEL = { normal: 'Normal', centered: 'Centered' };
const isBuiltin = (id) => Object.prototype.hasOwnProperty.call(BUILTIN, id);

function selectPreset(id) {
  if (!settings.presets[id]) return;
  settings.preset = id;
  presetUi.list = false;
  applyAll();
  openMenu();
}

function nextPresetName() {
  const names = new Set(Object.values(settings.presets).map((p) => p.name));
  for (let i = 1; ; i++) if (!names.has(`My preset ${i}`)) return `My preset ${i}`;
}

/**
 * Preset picker: the active preset (name + which game interface it builds
 * on), a list to switch, and new / rename / delete. Your own presets can be
 * deleted; the two built-in ones can be renamed and reset, not deleted.
 */
function buildPresetPicker() {
  const p = cur();
  const badge = (b) => h('span', { class: 'pbadge ' + b }, BASE_LABEL[b]);
  // (title: only what its picture doesn't say, his rule)
  const icon = (paths, title, onclick, extra = '') => {
    const b = h('button', { class: 'picon' + extra, ...(title ? { title } : {}) });
    b.append(svg(paths));
    b.addEventListener('click', (e) => { e.preventDefault(); onclick(b, e); });
    return b;
  };
  const caret = h('span', { class: 'pcaret' });
  caret.append(svg('<path d="M6 9l6 6 6-6"/>'));
  const pick = h('button', { class: 'ppick' + (presetUi.list ? ' open' : '') },
    h('span', { class: 'pname' }, p.name), badge(p.base), caret);
  pick.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (presetUi.mode) { presetUi.mode = null; presetUi.list = true; openMenu(); return; } // close the form first
    setList(!presetUi.list);
  });
  // each button opens its panel over the menu; clicking it again closes it
  const toggle = (mode) => {
    presetUi.list = false;
    if (presetUi.mode === mode) { presetUi.mode = null; } else { presetUi.mode = mode; presetUi.from = 'copy'; presetUi.fresh = true; }
    openMenu();
  };
  const on = (mode) => (presetUi.mode === mode ? ' active' : '');
  const bar = h('div', { class: 'pbar' }, pick,
    icon('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>', '', () => toggle('rename'), on('rename')),
    icon('<path d="M12 5v14M5 12h14"/>', 'New preset (or paste a share code)', () => toggle('new'), on('new')),
    icon('<circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8l7.4-4.3M8.3 13.2l7.4 4.3"/>', 'Share: copy a code others can paste', () => toggle('share'), on('share')),
    icon('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', isBuiltin(settings.preset) ? 'Built-in presets can\'t be deleted (use Reset)' : '',
      (b, e) => {
        if (isBuiltin(settings.preset)) return;
        // (Shift + click: deleted at once, no question; as every bin of the client)
        if (e && e.shiftKey) { const fallback = p.base === 'centered' ? 'centered' : 'normal'; delete settings.presets[settings.preset]; presetUi.mode = null; selectPreset(fallback); return; }
        toggle('delete');
      },
      isBuiltin(settings.preset) ? ' disabled' : on('delete')));
  const fresh = presetUi.fresh;
  presetUi.fresh = false;
  const out = h('div', { class: 'presets' }, bar);

  // the list drops down over whatever is below it (the menu keeps its size)
  const list = h('div', { class: 'plist' + (presetUi.list ? ' open' : '') });
  for (const [id, pr] of Object.entries(settings.presets)) {
    // (the wheel icon: this HUD in the HUD wheel or not, without switching to it)
    const inWheel = hudWheelIds().includes(id);
    const wheel = h('span', { class: 'pwheel' + (inWheel ? ' on' : '') });
    wheel.append(svg(WHEEL_ICON));
    wheel.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const ids = hudWheelIds().filter((x) => x !== id);
      if (!wheel.classList.contains('on')) ids.push(id);
      settings.hudWheel = ids;
      save();
      wheel.classList.toggle('on');
      
      const hint = out.querySelector('.phint');
      if (hint) hint.textContent = wheelHint();
    });
    const item = h('button', { class: 'pitem' + (id === settings.preset ? ' active' : '') },
      h('span', { class: 'pname' }, pr.name), badge(pr.base), wheel);
    item.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (id === settings.preset) setList(false); else selectPreset(id); });
    list.append(item);
  }
  list.addEventListener('click', (e) => e.stopPropagation());
  out.append(list, h('div', { class: 'phint' }, wheelHint()));
  if (presetUi.list) setList(true);
  function setList(open) {
    presetUi.list = open;
    pick.classList.toggle('open', open);
    list.classList.toggle('open', open);
    if (open) {
      const close = (e) => { if (!list.isConnected || !presetUi.list) return cleanup(); if (e.type === 'keydown' && e.key !== 'Escape') return; if (e.type === 'keydown') e.stopPropagation(); setList(false); };
      const cleanup = () => { root.removeEventListener('click', close); window.removeEventListener('keydown', close, true); };
      setTimeout(() => { root.addEventListener('click', close); window.addEventListener('keydown', close, true); });
      setList.cleanup = cleanup;
    } else if (setList.cleanup) { setList.cleanup(); setList.cleanup = null; }
  }

  if (presetUi.mode === 'new' || presetUi.mode === 'rename') {
    const isNew = presetUi.mode === 'new';
    const input = h('input', { class: 'pinput', type: 'text', maxlength: '32', placeholder: 'Preset name', spellcheck: 'false' });
    input.value = isNew ? nextPresetName() : p.name;
    const done = () => {
      const name = input.value.trim().slice(0, 32);
      if (!name) { input.focus(); return; }
      if (isNew) {
        const id = 'p' + Date.now().toString(36);
        const from = presetUi.from;
        if (from === 'code' && !presetUi.decoded) { // no valid code yet
          const st = root.querySelector('.pstatus');
          if (st && !st.textContent) { st.className = 'pstatus bad'; st.textContent = 'Paste a share code first.'; }
          return;
        }
        const fresh = from === 'code'
          ? { ...JSON.parse(JSON.stringify(presetUi.decoded)), name }
          : from === 'copy'
            ? { ...JSON.parse(JSON.stringify(cur())), name }
            : { ...emptyPreset(), name, base: from };
        presetUi.decoded = null;
        settings.presets[id] = fresh;
        presetUi.mode = null;
        selectPreset(id);
      } else {
        cur().name = name;
        presetUi.mode = null;
        save();
        openMenu();
      }
    };
    const cancel = () => { presetUi.mode = null; openMenu(); };
    input._onEnter = done;
    input._onEscape = cancel;
    const form = h('div', { class: 'pform' }, h('div', { class: 'pformtitle' }, isNew ? 'New preset' : 'Rename preset'), input);
    if (isNew) {
      const opts = [['copy', 'Copy this one'], ['normal', 'Game\'s normal'], ['centered', 'Game\'s centered'], ['code', 'Share code']];
      const segs = h('div', { class: 'minisegs wide grid2' });
      // share code field (shown for "Share code")
      const codeIn = h('input', { class: 'pinput code', type: 'text', placeholder: 'Paste a code: TKHUD1.…', spellcheck: 'false' });
      const pasteBtn = h('button', { class: 'small' }, 'Paste');
      const status = h('div', { class: 'pstatus' });
      const codeBox = h('div', { class: 'pcode' + (presetUi.from === 'code' ? '' : ' hidden') }, h('div', { class: 'prow' }, codeIn, pasteBtn), status);
      let typedName = false;
      input.addEventListener('input', () => {
        typedName = true;
        if (input.value.includes(SHARE_PREFIX)) { // pasted the code into the name field
          codeIn.value = input.value; input.value = nextPresetName(); typedName = false;
          choose('code'); check(); codeIn.focus();
        }
      });
      let seq = 0;
      const check = async () => {
        const my = ++seq;
        presetUi.decoded = null;
        status.className = 'pstatus';
        status.textContent = '';
        if (!codeIn.value.trim()) return;
        try {
          const pr = await decodePreset(codeIn.value);
          if (my !== seq) return;
          presetUi.decoded = pr;
          status.className = 'pstatus ok';
          status.textContent = '✓ ' + shareSummary(pr);
          if (!typedName) input.value = uniqueName(pr.name);
        } catch (err) {
          if (my !== seq) return;
          status.className = 'pstatus bad';
          status.textContent = err.message;
        }
      };
      codeIn.addEventListener('input', check);
      codeIn._onEnter = () => done();
      codeIn._onEscape = () => cancel();
      pasteBtn.addEventListener('click', async (e) => {
        e.preventDefault();
        try { codeIn.value = await ipcRenderer.invoke('tk:paste'); } catch {}
        check();
      });
      const choose = (val) => {
        presetUi.from = val;
        for (const x of segs.children) x.classList.toggle('active', x._val === val);
        codeBox.classList.toggle('hidden', val !== 'code');
        if (val === 'code') setTimeout(() => codeIn.focus(), 0);
      };
      for (const [val, text] of opts) {
        const b = h('button', { class: 'miniseg' + (presetUi.from === val ? ' active' : '') }, text);
        b._val = val;
        b.addEventListener('click', (e) => { e.preventDefault(); choose(val); });
        segs.append(b);
      }
      form.append(h('div', { class: 'pformlabel' }, 'Start from'), segs, codeBox);
    }
    const ok = h('button', { class: 'primary small' }, isNew ? 'Create' : 'Save');
    ok.addEventListener('click', (e) => { e.preventDefault(); done(); });
    const no = h('button', { class: 'small' }, 'Cancel');
    no.addEventListener('click', (e) => { e.preventDefault(); cancel(); });
    form.append(h('div', { class: 'pformbtns' }, no, ok));
    out.append(form);
    setTimeout(() => { input.focus(); input.select(); }, 0);
  }

  if (presetUi.mode === 'share') {
    const codeOut = h('input', { class: 'pinput code', type: 'text', readonly: 'readonly', spellcheck: 'false', value: '…' });
    const note = h('div', { class: 'pstatus' });
    const copy = () => { ipcRenderer.send('tk:copy', codeOut.value); note.className = 'pstatus ok'; note.textContent = '✓ Copied. Others paste it under + → Share code.'; codeOut.select(); };
    encodePreset(p).then((code) => { codeOut.value = code; copy(); }).catch(() => { note.className = 'pstatus bad'; note.textContent = 'Could not make a code.'; });
    codeOut.addEventListener('focus', () => codeOut.select());
    const close = () => { presetUi.mode = null; openMenu(); };
    codeOut._onEscape = close;
    codeOut._onEnter = close;
    const again = h('button', { class: 'small' }, 'Copy again');
    again.addEventListener('click', (e) => { e.preventDefault(); copy(); });
    const ok = h('button', { class: 'primary small' }, 'Done');
    ok.addEventListener('click', (e) => { e.preventDefault(); close(); });
    out.append(h('div', { class: 'pform' }, h('div', { class: 'pformtitle' }, `Share "${p.name}"`),
      h('div', { class: 'hint2' }, 'This code holds the layout: which game interface it builds on, what\'s hidden, and where everything is and how big. It fits other screen sizes too.'),
      codeOut, note, h('div', { class: 'pformbtns' }, again, ok)));
  }

  if (presetUi.mode === 'delete') {
    const yes = h('button', { class: 'danger armed small' }, 'Delete');
    yes.addEventListener('click', (e) => {
      e.preventDefault();
      const fallback = p.base === 'centered' ? 'centered' : 'normal';
      delete settings.presets[settings.preset];
      presetUi.mode = null;
      selectPreset(fallback);
    });
    const no = h('button', { class: 'small' }, 'Cancel');
    no.addEventListener('click', (e) => { e.preventDefault(); presetUi.mode = null; openMenu(); });
    out.append(h('div', { class: 'pform' }, h('div', { class: 'pformtitle' }, `Delete "${p.name}"?`),
      h('div', { class: 'hint2' }, 'Its positions, sizes and hidden elements are removed.'), h('div', { class: 'pformbtns' }, no, yes)));
  }
  const form = out.querySelector('.pform');
  if (form) {
    form.classList.add('float');
    if (fresh) form.classList.add('enter');
    form.addEventListener('click', (e) => e.stopPropagation());
    if (presetUi.mode === 'share' || presetUi.mode === 'delete') {
      // these hold nothing typed: a click elsewhere (or Esc) closes them
      const close = (e) => {
        if (!form.isConnected) return cleanup();
        if (e.type === 'keydown' && e.key !== 'Escape') return;
        if (e.type === 'click' && bar.contains(e.composedPath()[0])) return; // the buttons handle themselves
        cleanup(); presetUi.mode = null; openMenu();
      };
      const cleanup = () => { root.removeEventListener('click', close); window.removeEventListener('keydown', close, true); };
      setTimeout(() => { root.addEventListener('click', close); window.addEventListener('keydown', close, true); });
    }
  }
  return out;
}

/** The F8 menu can be dragged by its title; double-click the title to put it back. */
function makeMenuDraggable(p) {
  const title = p.querySelector('h1');
  const place = (x, y) => {
    const r = p.getBoundingClientRect();
    x = clamp(x, 0, Math.max(0, innerWidth - r.width));
    y = clamp(y, 0, Math.max(0, innerHeight - 40));
    Object.assign(p.style, { left: x + 'px', top: y + 'px', transform: 'none' });
    return { x: Math.round(x), y: Math.round(y) };
  };
  if (settings.menu) place(settings.menu.x, settings.menu.y);
  fitMenu(p);
  // (a page / section of another height, the window resized: fitted again)
  // (each redraw builds a new panel: the old one's watcher goes with it)
  const ro = new ResizeObserver(() => { if (p.isConnected) fitMenu(p); else ro.disconnect(); });
  ro.observe(p);
  title.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    e.preventDefault();
    p.classList.add('dragging');
    const r = p.getBoundingClientRect();
    const dx = e.clientX - r.left;
    const dy = e.clientY - r.top;
    title.setPointerCapture(e.pointerId);
    const move = (ev) => { settings.menu = place(ev.clientX - dx, ev.clientY - dy); };
    const up = () => { p.classList.remove('dragging'); title.removeEventListener('pointermove', move); title.removeEventListener('pointerup', up); fitMenu(p); save(); };
    title.addEventListener('pointermove', move);
    title.addEventListener('pointerup', up);
  });
  title.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    settings.menu = null;
    Object.assign(p.style, { left: '', top: '', transform: '' });
    fitMenu(p);
    save();
  });
}
/*
 * The menu kept inside the window: your spot (settings.menu, or the default 64px from the top), moved up / left only
 * as far as a taller page needs (never above 8px); back at your spot once there's room. Not while being dragged.
 */
const MENU_TOP = 64;
function fitMenu(p) {
  if (!p || !p.isConnected || p.classList.contains('dragging')) return;
  // Keep the lobby toggle reachable on long pages. The list can scroll
  // inside the panel. Dragging the menu still gives the full window back.
  const board = !settings.menu && document.querySelector('[data-tk-plank]');
  const y = board
    ? Math.min(Math.floor(innerHeight / 4), Math.max(MENU_TOP, Math.ceil(board.getBoundingClientRect().bottom) + 6))
    : settings.menu?.y ?? MENU_TOP;
  const limit = board ? `${innerHeight - y - 8}px` : '';
  if (p.style.maxHeight !== limit) p.style.maxHeight = limit;
  const r = p.getBoundingClientRect();
  const top = Math.round(Math.max(8, Math.min(y, innerHeight - r.height - 8)));
  if (p.style.top !== `${top}px`) p.style.top = `${top}px`;
  if (settings.menu) {
    const left = Math.round(Math.max(0, Math.min(settings.menu.x, innerWidth - r.width)));
    if (p.style.left !== `${left}px`) p.style.left = `${left}px`;
  }
}
window.addEventListener('resize', () => { if (panel) fitMenu(panel); });

/** After switching custom on/off or changing preset: apply everything now. */
function applyAll() {
  refreshTab();
  for (const el of ELEMENTS) if (el.visibility) hud.applyVisibility(el.id);
  hud.requestRebuild(); // also re-reads the centered/normal choice
  lockGameToggle();
  save();
}

/*
 * Greys out the game's own "Battle interface in the center of the screen"
 * option while the custom interface decides it. (Clicking it would have no
 * effect anyway.) Found by its label (the game's own text, hud._labels).
 */
const GAME_TOGGLE_LABELS = ['Battle interface in the center of the screen', 'Battle interface size'];
function lockGameToggle() {
  for (const el of document.querySelectorAll('[data-tk-locked]')) {
    if (!settings.custom) { el.removeAttribute('data-tk-locked'); el.removeAttribute('title'); el.querySelectorAll(':scope > [data-tk-lockinf]').forEach((x) => x.remove()); }
  }
  // (only in the open settings: the whole page was searched up to 3 times a second, in every battle, 0.3.0)
  const box = settings.custom && document.querySelector(SET_BLOCK);
  if (!box) return;
  // labels as the game's settings screen shows them (in your language), plus English
  const labels = new Set([hud._labels.centered, hud._labels.uiSize, ...GAME_TOGGLE_LABELS].filter(Boolean));
  for (const label of labels) {
    // elements with a text of their own equal to the label (the size label also holds "(75%)")
    const found = document.evaluate(`.//*[text()[normalize-space(.)=${xpathString(label)}]]`,
      box, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < found.snapshotLength; i++) {
      let row = found.snapshotItem(i);
      if (row.closest('#tk-hud-ui')) continue;
      for (let up = 0; up < 5 && row.parentElement; up++) {
        row = row.parentElement;
        if (row.querySelector('input, [role="switch"], [role="slider"], [class*="witch"], [class*="oggle"], [class*="heckbox"], [class*="lider"]')) break;
      }
      if (!row.hasAttribute('data-tk-locked')) {
        row.setAttribute('data-tk-locked', '');
        if (getComputedStyle(row).position === 'static') row.style.position = 'relative';
        // (a click anywhere on the greyed row: its i shows why for a few seconds, as F8's "updates paused")
        row.addEventListener('click', (e) => {
          const i = row.querySelector(':scope > [data-tk-lockinf]');
          if (!i || !row.hasAttribute('data-tk-locked')) return;
          e.preventDefault(); e.stopPropagation();
          i.classList.add('show');
          clearTimeout(i._t);
          i._t = setTimeout(() => i.classList.remove('show'), 4000);
        }, true);
      }
      lockInfo(row, found.snapshotItem(i));
    }
  }
}
/** The i right after a locked row's label (placed by the label's own text, so it sits there in any language). */
const LOCK_WHY = 'Set by your custom battle interface (F8 › Battle HUD, in a battle): it decides where the HUD sits and how big it is. Turn that off to use these.';
function lockInfo(row, label) {
  let i = row.querySelector(':scope > [data-tk-lockinf]');
  if (!i) {
    i = document.createElement('span');
    i.setAttribute('data-tk-lockinf', '');
    i.setAttribute('data-tip', LOCK_WHY);
    i.textContent = 'i';
    row.append(i);
  }
  // (right after the label's own text, not its box: the size label's box is as wide as the row)
  const range = document.createRange();
  range.selectNodeContents(label);
  const t = range.getBoundingClientRect(), r = row.getBoundingClientRect();
  if (!t.width || !r.width) return;
  const fs = parseFloat(getComputedStyle(label).fontSize) || 16;
  const left = `${Math.round(t.right - r.left + fs * 0.5)}px`, top = `${Math.round(t.top - r.top + t.height / 2)}px`;
  if (i.style.left !== left) i.style.left = left;
  if (i.style.top !== top) i.style.top = top;
}

// ------------------------------------------------------------ menu key
/*
 * The key(s) that open this menu, set like the game's own keys: an extra row
 * at the end of the game's settings › Controls, built from the game's own row
 * (same look). Up to three keys, with Ctrl/Alt/Shift if wanted. The main
 * process catches them before the game; this side tells it when a text field
 * has focus (so a letter key still types) and when a slot waits for a key.
 */
const KEY_NAMES = { ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', PageUp: 'PgU', PageDown: 'PgDn',
  Tab: 'TAB', ShiftLeft: 'L Shift', ShiftRight: 'R Shift', ControlLeft: 'L Ctrl', ControlRight: 'R Ctrl', AltLeft: 'L Alt', AltRight: 'R Alt',
  Escape: 'Esc', Backspace: 'Backspace', Delete: 'Del', Insert: 'Ins', Enter: 'Enter', CapsLock: 'Caps' };
function keyText(k) {
  if (!k) return '';
  let c = KEY_NAMES[k.code] || k.code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num');
  // ("Shift+F10", "Ctrl+F": his choice over the game's "CTRL Backslash")
  return [k.ctrl && 'Ctrl', k.alt && 'Alt', k.shift && 'Shift', c].filter(Boolean).join('+');
}
function menuKeyText() {
  return keyText(settings.menuKeys.find(Boolean)) || 'no key';
}
const sameKeys = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// text fields: a bound letter key must still type there
(() => {
  const isText = (el) => el && (el.isContentEditable || (el.tagName === 'TEXTAREA') ||
    (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|color|file)$/i.test(el.type)));
  let last = false;
  const tell = () => {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    const now = isText(el);
    if (now !== last) { last = now; ipcRenderer.send('tk:typing', now); }
  };
  document.addEventListener('focusin', tell, true);
  document.addEventListener('focusout', () => setTimeout(tell, 0), true);
})();

