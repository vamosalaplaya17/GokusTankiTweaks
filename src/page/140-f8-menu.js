// ------------------------------------------------------------------- menu

const svg = (inner, vb = '0 0 24 24') => {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="${vb}" aria-hidden="true">${inner}</svg>`;
  return t.content.firstChild;
};

/*
 * The Battle HUD page only in a battle (0.2.25, his wish): its tile is greyed with a tip outside, and follows joining / leaving while
 * the menu is open; on that page when the battle goes: back to the first page (a moment's grace: the game may build its HUD again).
 */
let menuHudAt = 0;
let menuSeq = 0; // (openMenu waits for the patch report: a close meanwhile wins)
let menuOpening = false;
function toggleMenu() {
  if (panel || menuOpening) closeMenu();
  else openMenu('home');
}
setInterval(() => {
  if (!panel) return;
  const there = hudThere();
  if (there) menuHudAt = performance.now();
  if (panel._hudTile) panel._hudTile(there);
  if (panel._page === 'hud' && performance.now() - menuHudAt > 1000) openMenu('home');
}, 300);
/** Opens (or redraws) the F8 menu; `page` switches page, without it the current one stays. */
async function openMenu(page) {
  if (page) menuPage = page;
  if (hudThere()) menuHudAt = performance.now();
  else if (menuPage === 'hud' && !(panel && performance.now() - menuHudAt < 1000)) menuPage = 'home';
  ensureHost();
  releaseMouse();
  const seq = ++menuSeq;
  menuOpening = true;
  let report = [];
  try { report = await ipcRenderer.invoke('tk:patch-report'); } catch { report = []; }
  if (seq !== menuSeq) return; // (closed or opened again meanwhile)
  menuOpening = false;
  patchReport = Array.isArray(report) ? report : [];
  const again = !!panel;
  const searchHad = !!(panel && root && root.activeElement && root.activeElement.closest && root.activeElement.closest('.msearch'));
  const cameFrom = panel ? panel._page : null;
  let menuFocus = null;
  const scroll = panel ? panel.querySelector('.body')?.scrollTop || 0 : 0;
  fontPop?.close();
  if (panel) panel.remove();
  if (menuPage !== 'feedback') fbPreviewClose(); // (another page: the feedback picture's big view goes)
  const on = settings.custom;

  const setHidden = (el, hide) => {
    if (hide) cur().hidden[el.id] = true;
    else delete cur().hidden[el.id];
  };
  const afterChange = (els) => {
    applyCss();
    let rebuild = false;
    for (const el of els) {
      if (el.visibility) hud.applyVisibility(el.id);
      else if (el.canvas && !el.live) rebuild = true;
    }
    if (rebuild) hud.requestRebuild();
    save();
  };

  const row = (el, onChange) => {
    const available = patchOk(el);
    const centeredOff = el.centeredOff && baseOf() === 'centered';
    const box = h('input', { type: 'checkbox' });
    box.checked = centeredOff ? cur().hidden[el.id] === false : !prof().hidden[el.id];
    box.disabled = !available || !on;
    box.addEventListener('change', () => {
      if (centeredOff) {
        // off unless turned on (the game leaves these out of the centered interface)
        if (box.checked) cur().hidden[el.id] = false; else delete cur().hidden[el.id];
        applyCss();
        hud.requestRebuild();
        save();
      } else {
        setHidden(el, !box.checked);
        afterChange([el]);
      }
      if (onChange) onChange();
    });
    const tag = available ? '' : 'unavailable';
    const lbl = h('span', { class: 'lbl' }, centeredOff && el.labelCentered ? el.labelCentered : el.label);
    const hint = centeredOff && el.hintCentered ? el.hintCentered : el.hint;
    if (hint) lbl.append(h('small', {}, hint));
    const r = h('label', { class: 'row' + (available && on ? '' : ' off') }, box, lbl);
    if (tag) r.append(h('span', { class: 'tag' }, tag));
    if (el.key) r.append(h('kbd', {}, el.key));
    if (!el.sub) return r;
    // options that belong to this element fold out under it
    const wrap = h('div', { class: 'group' + (settings.menuUi.open[el.id] ? ' open' : '') + (el.sub.some((it) => it.always) ? ' always' : '') });
    r.classList.add('head');
    r.append(chevron(wrap, el.id));
    // with the element itself off, its options don't apply (only while the custom interface is on)
    const syncKids = () => wrap.classList.toggle('kids-off', on && !box.checked);
    syncKids();
    box.addEventListener('change', syncKids);
    const kids = h('div', {}, ...el.sub.map(itemRow));
    wrap.append(r, h('div', { class: 'kids' }, kids));
    return wrap;
  };

  /** The little arrow that folds a group open/closed (state is remembered). */
  function chevron(wrap, key) {
    const b = h('button', { class: 'chev' });
    b.append(svg('<path d="M9 6l6 6-6 6"/>'));
    b.addEventListener('click', (e) => {
      e.preventDefault();
      wrap.classList.toggle('open');
      settings.menuUi.open[key] = wrap.classList.contains('open');
      save();
    });
    return b;
  }

  // A game setting, changed the same way the game's settings screen does it.
  const gameRow = (it) => {
    const value = hud.gameSetting(it.game);
    const box = h('input', { type: 'checkbox' });
    box.checked = value !== false;
    box.disabled = value === null;
    box.addEventListener('change', () => {
      if (!hud.setGameSetting(it.game, box.checked)) box.checked = !box.checked;
    });
    const lbl = h('span', { class: 'lbl' }, it.label);
    if (it.hint) lbl.append(h('small', {}, it.hint));
    const r = h('label', { class: 'row' + (value === null ? ' off' : '') }, box, lbl);
    if (value === null) r.append(h('span', { class: 'tag' }, 'in battle'));
    if (!it.sub) return r;
    // (its options fold out under it, like an element's)
    const wrap = h('div', { class: 'group always' + (settings.menuUi.open[it.game] ? ' open' : '') });
    r.classList.add('head');
    r.append(chevron(wrap, it.game));
    wrap.append(r, h('div', { class: 'kids' }, h('div', {}, ...it.sub.map(itemRow))));
    return wrap;
  };

  /* The battle chat's text (0.2.22, his wish): colour (the message text; names keep the team colour, as the game), size, font.
   * The chat history: colour for new messages, size at once, a font rebuilds the HUD (its lines start over). The chat log
   * the same with "Apply to chat log too" (chatLookCss). */
  const CHAT_COLORS = [[null, '#ffffff'], ['#d6dde3', '#d6dde3'], ['#ffe27a', '#ffe27a'], ['#9fdcff', '#9fdcff'], ['#b4f28c', '#b4f28c'], ['#ffb8d9', '#ffb8d9']];
  // Both sliders change the same canvas layout. Compare against the last committed
  // count even when the previous change came from the other slider.
  let chatRowsShown = hud.chatRows();
  const chatLookRow = (it) => {
    const pid = { line: 'chatLine', width: 'chatWidth', time: 'chatTime' }[it.chatLook] || 'chatLook';
    const ok = patchReport.some((p) => p.id === pid && p.ok);
    // (a reset arrow beside the name, there while the value isn't the game's (his wish); rst.sync() after each change)
    const rst = h('button', { class: 'lreset' });
    rst.append(svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'));
    const lbl = h('span', { class: 'lbl' }, it.label, rst);
    const isDef = () => (it.chatLook === 'color' ? hud.chatColorInt() == null : it.chatLook === 'size' ? hud.chatSize() === 1
      : it.chatLook === 'line' ? hud.chatLine() === 1
        : it.chatLook === 'time' ? settings.chatTime !== 0 && hud.chatTime(10) === 10 : !hud.chatFontName());
    rst.sync = () => rst.classList.toggle('off', isDef());
    rst.sync();
    const done = () => { chatLookCss(); save(); rst.sync(); };
    let ctl;
    if (it.chatLook === 'color') {
      ctl = h('span', { class: 'swatches' });
      const own = h('input', { type: 'color' });
      own.value = settings.chatColor || '#ffffff';
      const ownBox = h('label', { class: 'swatch own' }, own);
      const paint = () => {
        const c = hud.chatColorInt() != null ? settings.chatColor.toLowerCase() : null;
        const listed = CHAT_COLORS.some(([v]) => v === c);
        for (const b of ctl.querySelectorAll('button.swatch')) b.classList.toggle('active', (b.dataset.c || null) === c);
        ownBox.classList.toggle('active', !!c && !listed);
        if (c && !listed) ownBox.style.background = c;
      };
      const pick = (v) => { settings.chatColor = v; paint(); done(); };
      for (const [v, shown] of CHAT_COLORS) {
        const b = h('button', { class: 'swatch' });
        b.style.background = shown;
        if (v) b.dataset.c = v;
        b.addEventListener('click', (e) => { e.preventDefault(); pick(v); });
        ctl.append(b);
      }
      own.addEventListener('input', () => pick(own.value.toLowerCase()));
      ctl.append(ownBox);
      paint();
      rst.addEventListener('click', (e) => { e.preventDefault(); pick(null); });
      return h('div', { class: 'row choice' + (ok ? '' : ' na') }, lbl, ctl);
    }
    if (it.chatLook === 'size' || it.chatLook === 'line') {
      // (size: 70-160 %; line spacing: 80-250 %, live (the drawing reads it each frame))
      const key = it.chatLook === 'size' ? 'chatSize' : 'chatLine';
      const range = h('input', { type: 'range', min: key === 'chatSize' ? '70' : '80', max: key === 'chatSize' ? '160' : '250', step: '5', class: 'msecs' });
      const val = h('span', { class: 'msecs-val' });
      range.value = String(Math.round((key === 'chatSize' ? hud.chatSize() : hud.chatLine()) * 100));
      const show = () => { val.textContent = `${range.value}%`; };
      show();
      range.addEventListener('input', () => { settings[key] = Number(range.value) / 100; show(); done(); });
      // (the history keeps its height: a new number of lines needs the game's HUD rebuilt, once the slider is let go)
      const rowsCheck = () => {
        const rows = hud.chatRows();
        if (rows !== chatRowsShown) { chatRowsShown = rows; hud.requestRebuild(); }
      };
      range.addEventListener('change', rowsCheck);
      rst.addEventListener('click', (e) => { e.preventDefault(); settings[key] = 1; range.value = '100'; show(); done(); rowsCheck(); });
      return h('div', { class: 'row slider' + (ok ? '' : ' na') }, lbl, h('span', { class: 'msecs-box' }, range, val));
    }
    if (it.chatLook === 'time') {
      // (2-60 s after the last message, the right end = always; live)
      const range = h('input', { type: 'range', min: '2', max: '61', step: '1', class: 'msecs' });
      const val = h('span', { class: 'msecs-val' });
      range.value = String(settings.chatTime === 0 ? 61 : hud.chatTime(10));
      const show = () => { val.textContent = range.value === '61' ? 'Always' : `${range.value} s`; };
      show();
      range.addEventListener('input', () => { settings.chatTime = range.value === '61' ? 0 : Number(range.value); show(); done(); });
      rst.addEventListener('click', (e) => { e.preventDefault(); settings.chatTime = 10; range.value = '10'; show(); done(); });
      return h('div', { class: 'row slider' + (ok ? '' : ' na') }, lbl, h('span', { class: 'msecs-box' }, range, val));
    }
    // font
    // (a button with the font in use; it opens the list with a search (0.2.22, his wish): every name in its own font, web
    // fonts loaded as they scroll into view; arrows + Enter, Esc closes it (fontPop))
    const fname = h('span', { class: 'fname' });
    const showName = () => {
      const n = hud.chatFontName();
      fname.textContent = n || 'Game';
      fname.style.fontFamily = n ? chatFontCss(n) : '';
      if (n) webFontLoad(n);
    };
    showName();
    const btn = h('button', { class: 'fontbtn', 'aria-expanded': 'false' }, fname);
    const input = h('input', { type: 'text', placeholder: 'Search fonts', spellcheck: 'false' });
    const list = h('div', { class: 'flist' });
    const pop = h('div', { class: 'hudpop fontpop', popover: 'manual' }, h('label', { class: 'msearch' }, svg(ICONS.search), input), list);
    const row = h('div', { class: 'row choice fontrow' + (ok ? '' : ' na') }, lbl, btn, pop);
    const all = [['', 'Game'], ...chatFontsHere().map((n) => [n, n])];
    let shown = [], hl = 0, io = null;
    const paint = (scroll) => {
      list.querySelectorAll('.fitem').forEach((x, i) => {
        x.classList.toggle('hl', i === hl);
        if (scroll && i === hl) x.scrollIntoView({ block: 'nearest', container: 'nearest' });
      });
    };
    const fill = () => {
      const q = input.value.trim().toLowerCase();
      const now = hud.chatFontName();
      shown = all.filter(([, t]) => !q || t.toLowerCase().includes(q));
      if (io) io.disconnect();
      io = new IntersectionObserver((ents) => {
        for (const en of ents) if (en.isIntersecting) { webFontLoad(en.target.dataset.f); io.unobserve(en.target); }
      }, { root: list, rootMargin: '120px' });
      list.replaceChildren(...shown.map(([v, t], i) => {
        const it = h('div', { class: 'fitem' + (v === now ? ' active' : '') }, t);
        if (v) {
          it.replaceChildren(h('small', {}, t), h('span', { style: 'font-family:' + chatFontCss(v) }, 'Team   Aa 08:15'));
          if (isWebFont(v)) { it.dataset.f = v; io.observe(it); }
        }
        it.addEventListener('pointermove', () => { if (hl !== i) { hl = i; paint(); } });
        it.addEventListener('click', (e) => { e.preventDefault(); pick(v); });
        return it;
      }));
      if (!shown.length) list.append(h('div', { class: 'fnone' }, 'No font found'));
      hl = q ? 0 : Math.max(0, shown.findIndex(([v]) => v === now));
      paint(pop.matches(':popover-open'));
    };
    const open = (on) => {
      btn.setAttribute('aria-expanded', String(on));
      row.classList.toggle('fopen', on);
      if (on) {
        fontPop?.close();
        input.value = '';
        fill();
        showHudPopup(pop, btn);
        paint(true);
        input.focus({ preventScroll: true });
        fontPop = { close: () => open(false), row, key };
      } else {
        pop.hidePopover();
        if (io) io.disconnect();
        if (fontPop && fontPop.row === row) fontPop = null;
      }
    };
    const pick = (v) => {
      settings.chatFont = v;
      showName();
      open(false);
      btn.focus({ preventScroll: true });
      done();
      hud.requestRebuild();
    };
    function key(e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (shown.length) { hl = (hl + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; paint(true); }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (shown[hl]) pick(shown[hl][0]);
      }
    }
    input.addEventListener('input', fill);
    btn.addEventListener('click', (e) => { e.preventDefault(); open(!pop.matches(':popover-open')); });
    rst.addEventListener('click', (e) => { e.preventDefault(); pick(''); });
    return row;
  };

  // Client features (work with or without the custom interface).
  const updateResults = () => {
    for (const row of root.querySelectorAll('[data-result-option]')) {
      const it = RESULT_OPTIONS.find(x => x.result === row.dataset.resultOption);
      const box = row.querySelector('input');
      box.disabled = it.result !== 'sync' && activeTab().resultColumns?.sync !== false;
      box.checked = resultOptionOn(it);
      row.classList.toggle('off', box.disabled);
    }
  };
  const resultRow = it => {
    const box = h('input', { type: 'checkbox' });
    const label = h('span', { class: 'lbl' }, it.result === 'sync' ? it.label : 'Results · ' + it.label);
    if (it.hint) label.append(h('small', {}, it.hint));
    const row = h('label', { class: 'row', 'data-result-option': it.result }, box, label);
    box.addEventListener('change', () => {
      setResultOption(it, box.checked);
      updateResults(); refreshTab(); save();
    });
    return row;
  };
  const usable = (it) => !it.patches || (it.requireAll
    ? it.patches.every(id => patchReport.some(p => p.id === id && p.ok))
    : patchReport.some(p => it.patches.includes(p.id) && p.ok));
  const featureRow = (it) => {
    const box = h('input', { type: 'checkbox' });
    const available = usable(it);
    const tab = TAB_OPTIONS.includes(it);
    box.checked = tab ? tabOptionOn(it) : settings[it.feature] !== false;
    box.disabled = !available;
    box.addEventListener('change', () => {
      if (it.feature === 'legacyTeams' && legacyTeamsAsk(box)) return;
      if (tab) {
        setTabOption(it, box.checked);
        updateResults();
        refreshTab(); save();
        return;
      }
      settings[it.feature] = box.checked; applyCss(); save();
      if (it.feature === 'spotify' && !box.checked) closeSpotify();
      if (it.feature === 'legacyTeams') legacyTeamsLive();
      document.querySelectorAll('[data-tk-keyrow]').forEach(paintKeyRow);
      root.querySelectorAll(`[data-dep="${it.feature}"]`).forEach((d) => d.classList.toggle('dep-off', !box.checked));
    });
    const lbl = h('span', { class: 'lbl' }, it.label);
    if (it.hint) lbl.append(h('small', {}, it.hint));
    const row = h('label', { class: 'row' + (available ? '' : ' na') + (it.always ? ' always' : '') }, box, lbl);
    if (!available) row.append(h('span', { class: 'tag' }, 'unavailable'));
    return row;
  };

  // How long a flag message stays: 1-5 seconds (client setting).
  const sliderRow = (it) => {
    const available = !it.patches || patchReport.some((p) => it.patches.includes(p.id) && p.ok);
    const range = h('input', { type: 'range', min: '0', max: '5', step: '0.5', class: 'msecs' });
    const val = h('span', { class: 'msecs-val' });
    const show = () => { val.textContent = Number(range.value) ? `${range.value} s` : 'off'; };
    range.value = String(flagSec(it.slider));
    range.disabled = !available;
    show();
    range.addEventListener('input', () => {
      settings.flagSec = { ...(settings.flagSec || {}), [it.slider]: Number(range.value) };
      show(); save();
    });
    const lbl = h('span', { class: 'lbl' }, it.label);
    if (it.hint) lbl.append(h('small', {}, it.hint));
    const r = h('div', { class: 'row slider' + (it.always ? ' always' : '') + (available ? '' : ' na') }, lbl, h('span', { class: 'msecs-box' }, range, val));
    if (it.dep) { r.dataset.dep = it.dep; r.classList.toggle('dep-off', settings[it.dep] === false); }
    return r;
  };

  // The own background picture (main.js keeps it): Choose… / Remove, and under it a small view of the window with it: drag =
  // another part, the slider = zoom, double-click = the middle again. What's wrong with a file goes into the hint's place.
  const bgPickRow = (it) => {
    const hint = h('small', {}, it.hint);
    const pick = h('button', { class: 'miniseg' }, 'Choose…');
    const rm = h('button', { class: 'miniseg' }, 'Remove');
    const view = h('canvas', { class: 'bgview' });
    const zoom = h('input', { type: 'range', min: '100', max: '300', step: '5', class: 'msecs' });
    const val = h('span', { class: 'msecs-val' });
    const part = h('div', { class: 'bgpart' }, view, h('div', { class: 'bgbar' }, h('small', {}, 'Drag to move, double-click to centre'), h('span', { class: 'msecs-box' }, h('small', {}, 'Zoom'), zoom, val)));
    const paint = () => {
      pick.textContent = bgPic.url ? 'Change…' : 'Choose…';
      rm.hidden = part.hidden = !bgPic.url;
      const src = bgPic.canvas;
      if (!src) return;
      const W = 640, H = Math.round(W * src.height / src.width);
      if (view.width !== W || view.height !== H) { view.width = W; view.height = H; }
      const g = view.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(src, 0, 0, W, H);
      zoom.value = String(Math.round(bgPic.pos.z * 100));
      val.textContent = `${zoom.value} %`;
    };
    bgPic.view = paint;
    paint();
    let raf = 0;
    const move = (p) => {
      bgPic.pos = { ...bgPic.pos, ...p };
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; bgPicDraw(); try { footerTick(); } catch (e) { /* its tick */ } }); // (the strip's piece too)
    };
    const keep = () => ipcRenderer.send('tk:bg-pos', bgPic.pos);
    let from = null;
    view.addEventListener('pointerdown', (e) => {
      if (e.button || !bgPic.img) return;
      e.preventDefault();
      view.setPointerCapture(e.pointerId);
      const r = view.getBoundingClientRect(), [, , w, hh] = bgRect(bgPic.img.naturalWidth, bgPic.img.naturalHeight, r.width, r.height, bgPic.pos);
      from = { x: e.clientX, y: e.clientY, pos: bgPic.pos, ox: w - r.width, oy: hh - r.height };
    });
    view.addEventListener('pointermove', (e) => {
      if (!from) return;
      const to = (p, d, over) => (over > 0.5 ? Math.min(1, Math.max(0, p - d / over)) : p);
      move({ x: to(from.pos.x, e.clientX - from.x, from.ox), y: to(from.pos.y, e.clientY - from.y, from.oy) });
    });
    const end = () => { if (from) { from = null; keep(); } };
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', end);
    view.addEventListener('dblclick', (e) => { e.preventDefault(); move({ x: 0.5, y: 0.5 }); keep(); });
    zoom.addEventListener('input', () => { move({ z: Number(zoom.value) / 100 }); val.textContent = `${zoom.value} %`; });
    zoom.addEventListener('change', keep);
    pick.addEventListener('click', async (e) => {
      e.preventDefault();
      try {
        let r = await ipcRenderer.invoke('tk:bg-pick'), pic = null;
        if (!r) return;
        if (r.bytes) {
          pic = await bgConvert(r.bytes);
          r = pic ? await ipcRenderer.invoke('tk:bg-save', pic.bytes) : { error: 'The client can’t read that picture.' };
        }
        const small = pic && Math.max(innerWidth * devicePixelRatio / pic.w, innerHeight * devicePixelRatio / pic.h) > 1.5;
        hint.textContent = r && r.error ? r.error : small ? `a small picture (${pic.w} x ${pic.h}), it can look blurry` : it.hint;
        if (r && r.ok) { await bgPicLoad(); paint(); }
      } catch (err) { hud.warn('background picture', err); }
    });
    rm.addEventListener('click', (e) => {
      e.preventDefault();
      hint.textContent = it.hint;
      ipcRenderer.invoke('tk:bg-remove').then(() => bgPicLoad()).then(paint, () => {});
    });
    return h('div', { class: 'row choice bgrow' }, h('span', { class: 'lbl' }, it.label, hint), h('span', { class: 'minisegs' }, pick, rm), part);
  };

  // A small segmented choice (client setting). Rows with show: { <this choice>: value } are there only with that value.
  const choiceRow = (it) => {
    // (the replays' size limit is their folder's, the same in every profile: main.js keeps it; shown as main has it, told when chosen)
    const ofMain = it.choice === 'replayMax';
    const cur0 = it.choice === 'replayMode' ? recMode() : ofMain ? '' : settings[it.choice] || it.options[0][0];
    const available = usable(it);
    const segs = h('span', { class: 'minisegs' });
    if (ofMain) ipcRenderer.invoke('tk:replay-dir').then((r) => { if (r && r.max && !segs.querySelector('.active')) for (const x of segs.children) x.classList.toggle('active', x.dataset.v === r.max); }).catch(() => {});
    for (const [val, text] of it.options) {
      const b = h('button', { class: 'miniseg' + (val === cur0 ? ' active' : '') }, text);
      b.dataset.v = val;
      b.disabled = !available;
      b.addEventListener('click', (e) => {
        e.preventDefault();
        if (ofMain) ipcRenderer.invoke('tk:replay-max', val).catch(() => {});
        settings[it.choice] = val;
          if (it.choice === 'odFormat') hud.odRefresh();
        for (const x of segs.children) x.classList.toggle('active', x === b);
        save();
        if (it.choice === 'bgDim') bgPicDraw();
        root.querySelectorAll(`[data-show="${it.choice}"]`).forEach((d) => { d.hidden = d.dataset.showIs !== val; });
      });
      segs.append(b);
    }
    const lbl = h('span', { class: 'lbl' }, it.label);
    if (it.hint) lbl.append(h('small', {}, it.hint));
    const row = h('div', { class: 'row choice' + (available ? '' : ' na') }, lbl, segs);
    if (!available) row.append(h('span', { class: 'tag' }, 'unavailable'));
    return row;
  };
  /** A row there only while a choice has a value (it.show = { replayMode: 'always' }). */
  const showIf = (it, row) => {
    const [k, v] = Object.entries(it.show || {})[0] || [];
    if (!k || !row || typeof row !== 'object') return row;
    row.dataset.show = k; row.dataset.showIs = v;
    row.hidden = (k === 'replayMode' ? recMode() : settings[k]) !== v;
    return row;
  };

  // The replays' folder (main.js keeps it): where, Change… (they move along: "Moving 3 of 17…"), Open, Default when it's a chosen one.
  const replayDirRow = (it) => {
    const where = h('small', { class: 'tk-path' }, '…'), lost = h('small', { class: 'tk-lost' }, 'Can\'t be reached: nothing is recorded');
    lost.hidden = true;
    const change = h('button', { class: 'miniseg' }, 'Change…'), open = h('button', { class: 'miniseg' }, 'Open'), back = h('button', { class: 'miniseg' }, 'Default');
    const btns = [change, open, back];
    const show = (r) => { if (!r) return; where.textContent = r.dir; lost.hidden = !r.gone; back.hidden = !r.custom; btns.forEach((b) => { b.disabled = !!r.moving; }); };
    const again = () => ipcRenderer.invoke('tk:replay-dir').then(show).catch(() => {});
    again();
    recDirEl = where; // (main says how far the move is: 185-replay-record.js)
    where._again = again; // (and when it's over: a row made while they moved has its buttons back)
    const pick = async (toDefault) => {
      btns.forEach((b) => { b.disabled = true; });
      where._asking = true;
      const r = await ipcRenderer.invoke('tk:replay-dir-pick', toDefault).catch(() => ({ error: 'Not changed' }));
      where._asking = false;
      btns.forEach((b) => { b.disabled = false; });
      if (r && r.error) { where.textContent = r.error; setTimeout(again, 4000); return; }
      if (r) show(r); else again();
    };
    change.addEventListener('click', (e) => { e.preventDefault(); pick(false); });
    back.addEventListener('click', (e) => { e.preventDefault(); pick(true); });
    open.addEventListener('click', (e) => { e.preventDefault(); ipcRenderer.invoke('tk:replay-dir-open').catch(() => {}); });
    return h('div', { class: 'row choice' }, h('span', { class: 'lbl' }, it.label, where, lost), h('span', { class: 'minisegs' }, change, open, back));
  };

  // How many replays there are and how big (main.js counts them as the row is made).
  const replayInfoRow = (it) => {
    const val = h('span', { class: 'count' });
    ipcRenderer.invoke('tk:replay-info').then((r) => { if (r) val.textContent = r.n ? `${r.n} · ${(r.bytes / 1e6).toFixed(1)} MB` : 'none yet'; }).catch(() => {});
    return h('div', { class: 'row choice' }, h('span', { class: 'lbl' }, it.label), val);
  };

  // A group: one checkbox for all, unfold to pick single ones.
  const group = (g) => {
    const els = g.items.map((id) => byId[id]);
    const usable = els.filter(patchOk);
    const all = h('input', { type: 'checkbox' });
    const count = h('span', { class: 'count' });
    const sync = () => {
      const shown = usable.filter((el) => !prof().hidden[el.id]).length;
      all.checked = shown === usable.length && shown > 0;
      all.indeterminate = shown > 0 && shown < usable.length;
      count.textContent = `${shown}/${usable.length}`;
    };
    all.disabled = !on || !usable.length;
    all.addEventListener('change', () => {
      const show = all.checked; // after a click on a mixed state the browser checks it: show all
      for (const el of usable) setHidden(el, !show);
      afterChange(usable);
      for (const k of kids.querySelectorAll('input')) k.checked = show;
      sync();
    });
    const wrap = h('div', { class: 'group' + (settings.menuUi.open[g.group] ? ' open' : '') });
    const chev = chevron(wrap, g.group);
    const head = h('label', { class: 'row head' + (on && usable.length ? '' : ' off') }, all, h('span', { class: 'lbl' }, g.group), count, chev);
    const kids = h('div', {}, ...els.map((el) => menuTrack(el.id, row(el, sync))));
    wrap.append(head, h('div', { class: 'kids' }, kids));
    sync();
    return wrap;
  };

  // Master switch
  const sw = h('input', { type: 'checkbox', class: 'switch' });
  sw.checked = on;
  sw.addEventListener('change', () => {
    settings.custom = sw.checked;
    applyAll();
    openMenu();
  });

  const presetPicker = buildPresetPicker();

  const resetBtn = h('button', { class: 'danger' });
  resetBtn.append(svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'), 'Reset');
  resetBtn.disabled = !on;
  let armed = false;
  resetBtn.addEventListener('click', () => {
    if (!armed) { armed = true; resetBtn.classList.add('armed'); resetBtn.lastChild.textContent = 'Sure? Click again'; return; }
    const { name, base: b } = cur();
    settings.presets[settings.preset] = { ...emptyPreset(), name, base: b };
    applyAll();
    openMenu();
  });
  const editBtn = h('button', { class: 'primary', onclick: () => { closeMenu(); openEditor(); } });
  editBtn.append(svg('<path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/>'), 'Edit layout');
  editBtn.disabled = !on;

  const closeX = h('button', { class: 'x', 'aria-label': 'Close settings', onclick: closeMenu }, '×');
  const logo = h('span', { class: 'logo' });
  logo.append(svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 10h4M7 14h7"/>'));
  const base = baseOf();

  const itemRow = (it) => showIf(it, menuTrack(it, itemRow0(it)));
  const itemRow0 = (it) => (typeof it === 'string' ? row(byId[it]) : it.chatLook ? chatLookRow(it) : it.slider ? sliderRow(it) : it.note ? h('div', { class: 'areanote' }, it.note) : it.result ? resultRow(it) : it.feature || it.tab ? featureRow(it) : it.bgPick ? bgPickRow(it) : it.replayInfo ? replayInfoRow(it) : it.replayDir ? replayDirRow(it) : it.choice ? choiceRow(it) : it.game ? gameRow(it) : group(it));
  const section = (sec, key) => {
    const collapsed = settings.menuUi.collapsed[key];
    const head = h('h2', {});
    const arrow = h('span', { class: 'secchev' });
    arrow.append(svg('<path d="M6 9l6 6 6-6"/>'));
    head.append(svg(ICONS[sec.icon]), h('span', { class: 'sectitle' }, sec.title), h('span', { class: 'spacer' }), arrow);
    const items = sec.items.map(itemRow);
    if (sec.icon === 'tab') {
      items.unshift(h('div', { class: 'areanote' }, on
        ? `Saved with “${cur().name}”. Switching HUDs also switches these settings.`
        : 'These choices apply to the standard interface. Enable the custom battle interface to set them per HUD.'));
    }
    const el = h('div', { class: 'sec' + (on || sec.always ? '' : ' off') + (collapsed ? ' collapsed' : '') },
      head, h('div', { class: 'seckids' }, h('div', {}, h('div', { class: 'card' }, ...items))));
    head.addEventListener('click', () => {
      el.classList.toggle('collapsed');
      settings.menuUi.collapsed[key] = el.classList.contains('collapsed');
      save();
    });
    return el;
  };

  // pages: the overview (a grid of areas), the battle interface, one page per area (MENU_AREAS)
  const go = (p) => { menuSearch = ''; panel.querySelector('.body').scrollTop = 0; openMenu(p); };
  const PAGES = { hud: 'Battle HUD', feedback: 'Feedback', changed: 'Changed settings', stars: 'Favorites', recent: 'Recently used', preview: 'HUD preview' };
  for (const a of MENU_AREAS) PAGES[a.id] = a.title;
  if (!PAGES[menuPage]) menuPage = 'home';
  const area = MENU_AREAS.find((a) => a.id === menuPage);
  const tile = (p, icon, title, sub, warn = false) => {
    const b = h('button', { class: 'tile' + (warn ? ' warn' : '') });
    const ic = h('span', { class: 'tico' });
    ic.append(svg(ICONS[icon]));
    const arrow = h('span', { class: 'tarrow' });
    arrow.append(svg('<path d="M9 6l6 6-6 6"/>'));
    b.append(ic, h('span', { class: 'tt' }, h('b', {}, title), h('small', {}, sub)), arrow);
    b.addEventListener('click', (e) => { e.preventDefault(); go(p); });
    return b;
  };
  const areaTile = (a) => {
    const feats = areaItems(a).filter((it) => it.feature);
    const na = feats.filter((it) => !usable(it)).length;
    const onN = feats.filter((it) => usable(it) && settings[it.feature] !== false).length;
    const sub = feats.length === 1 ? (na ? 'unavailable' : onN ? 'On' : 'Off') : `${onN} of ${feats.length} on${na ? ` · ${na} unavailable` : ''}`;
    return tile(a.id, a.icon, a.title, sub, !!na);
  };
  let body, foot, search, hudTile = null;
  if (menuPage === 'hud') {
    body = [
      h('label', { class: 'master' + (on ? ' on' : '') }, h('span', { class: 't' },
        h('b', {}, 'Custom battle interface'),
        h('small', {}, on ? 'Your own layout is active' : 'Off – the game\'s own interface'),
        on ? h('small', { class: 'lock' }, 'The game\'s own "center of the screen" and "interface size" options are locked while this is on.') : ''), sw),
      on ? h('div', { class: 'pwrap' }, presetPicker) : '',
      ...MENU_SECTIONS.map((sec) => section(sec, sec.title))];
    foot = [h('div', { class: 'buttons' }, editBtn, resetBtn), statusLine()];
  } else if (menuPage === 'preview') {
    body = [menuPreview(itemRow)];
    foot = [];
  } else if (['stars', 'recent', 'changed'].includes(menuPage)) {
    body = menuReview(menuPage, itemRow0);
    foot = [];
  } else if (menuPage === 'feedback') {
    body = [feedbackForm()];
    foot = [];
  } else if (area) {
    // (patches of this page's features that failed: said here, on its own page)
    const na = areaItems(area).filter((it) => it.feature && !usable(it));
    body = area.sections.map((sec) => section({ ...sec, always: true }, `${area.id}:${sec.title}`));
    foot = [na.length ? h('div', { class: 'status warn' }, `A game update changed some code: ${na.map((it) => it.label).join(', ')} not working right now.`) : statusLine()];
  } else {
    // (feedback: its own wide button under the tiles, set apart from them; 0.2.5)
    const fb = h('button', { class: 'fbbtn' });
    fb.append(svg('<path d="M4.5 5.5h15v10h-9l-4.5 3.5v-3.5h-1.5z" stroke-linejoin="round"/><path d="M8.5 9.5h7M8.5 12h4.5" stroke-linecap="round"/>'),
      h('span', {}, 'Send feedback'), h('small', {}, 'Bug or idea'));
    fb.addEventListener('click', (e) => { e.preventDefault(); go('feedback'); });
    const hudBtn = tile('hud', 'hud', 'Battle HUD', on ? `Custom · ${cur().name || BASE_LABEL[baseOf()]}` : 'Game\'s own');
    const hudWrap = h('span', { class: 'tipwrap' }, hudBtn);
    hudTile = (there) => {
      hudBtn.disabled = !there;
      if (there) delete hudWrap.dataset.tip; else hudWrap.dataset.tip = 'Join a battle first';
    };
    hudTile(hudThere());
    const tiles = h('div', { class: 'tiles' }, hudWrap,
      ...MENU_AREAS.map(areaTile));
    // the search: the rows of every page whose words (label, hint, section) hold all typed words, grouped by page and
    // section, usable right there
    const found = h('div', { class: 'found' });
    const input = h('input', { type: 'text', spellcheck: 'false', placeholder: 'Search', 'aria-label': 'Search settings' });
    input.value = menuSearch;
    const clear = h('button', { class: 'msclear', 'aria-label': 'Clear search' }, '×');
    search = h('label', { class: 'msearch' }, svg(ICONS.search), input, clear);
    const hay = (it, sec) => {
      const el = typeof it === 'string' ? byId[it] : null;
      const parts = el ? [el.label, el.hint, el.labelCentered, el.hintCentered, ...(el.sub || []).flatMap((x) => [x.label, x.hint])]
        : it.group ? [it.group, ...it.items.flatMap((id) => [byId[id].label, byId[id].hint])] : [it.label, it.hint, it.note];
      return [...parts, sec.title, sec.keywords, it.result && 'results end screen sync'].filter(Boolean).join(' ').toLowerCase();
    };
    const draw = () => {
      const words = menuSearch.toLowerCase().split(/\s+/).filter(Boolean);
      tiles.hidden = fb.hidden = !!words.length;
      clear.hidden = !menuSearch;
      if (!words.length) { found.replaceChildren(); return; }
      const pages = [{ id: 'hud', title: 'Battle HUD', sections: MENU_SECTIONS },
        ...MENU_AREAS.map((a) => ({ ...a, sections: a.sections.map((x) => ({ ...x, always: true })) }))];
      const out = [];
      for (const p of pages) {
        for (const sec of p.sections) {
          const hits = sec.items.filter((it) => { const t = hay(it, sec); return words.every((w) => t.includes(w)); });
          const result = hits.findIndex(it => it.result);
          if (result >= 0 && hits[result].result !== 'sync') hits.splice(result, 0, RESULT_OPTIONS[0]);
          if (hits.length) out.push(section({ ...sec, title: sec.title === p.title ? p.title : `${p.title} · ${sec.title}`, items: hits }, `search:${p.id}:${sec.title}`));
        }
      }
      found.replaceChildren(...(out.length ? out : [h('div', { class: 'msnone' }, 'Nothing found')]));
      updateResults();
    };
    input.addEventListener('input', () => {
      menuSearch = input.value;
      draw();
      panel.querySelector('.body').scrollTop = 0;
    });
    clear.addEventListener('click', (e) => { e.preventDefault(); input.value = ''; input.dispatchEvent(new Event('input')); input.focus(); });
    draw();
    body = [h('div', { class: 'quicknav' }, ...['changed', 'stars', 'recent', 'preview'].map((p, i) =>
      h('button', { onclick: () => go(p) }, ['Changed', '★ Favorites', 'Recent', 'HUD preview'][i]))), tiles, fb, found];
    menuFocus = input;
    foot = [statusLine(), updateLine()];
  }
  foot = foot.filter(Boolean);
  const back = h('button', { class: 'x back', 'aria-label': 'Back to settings overview' });
  back.append(svg('<path d="M15 6l-6 6 6 6"/>'));
  back.addEventListener('click', (e) => { e.preventDefault(); go('home'); });
  const head = menuPage === 'home'
    ? [logo, h('span', { class: 'name' }, APP_NAME), h('span', { class: 'ver' }, VERSION ? 'v' + VERSION : '')]
    : [back, h('span', { class: 'name' }, PAGES[menuPage])];

  panel = h('div', { class: 'panel page-' + menuPage + (foot.length ? '' : ' nofoot') },
    h('h1', {},
      h('span', { class: 'grip' }, '⠿'), ...head,
      h('span', { class: 'spacer' }), h('kbd', {}, menuKeyText()), closeX),
    search || '',
    h('div', { class: 'body' }, ...body),
    foot.length ? h('div', { class: 'foot' }, ...foot) : '');
  if (again) panel.classList.add('again'); // redrawn after a click: no pop-in
  root.append(panel);
  updateResults();
  panel.querySelector('.body').scrollTop = scroll;
  panel.querySelector('.body').addEventListener('scroll', e => {
    if (fontPop && e.target.contains(fontPop.row)) fontPop.close();
  });
  makeMenuDraggable(panel);
  // (the search keeps the keyboard through a redraw after a click on a found row; a fresh menu starts in it, and so does
  // the first page when you come back to it)
  panel._page = menuPage;
  panel._hudTile = hudTile;
  if (menuFocus && (!again || searchHad || cameFrom !== menuPage)) { menuFocus.focus(); menuFocus.setSelectionRange(menuFocus.value.length, menuFocus.value.length); }
  if (!again) { try { mmSearchTick(); } catch (e) { /* the next tick */ } } // (fullscreen: Esc lock while it is open)
}

