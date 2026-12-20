/*
 * The battle list's match history / garage / friends / clan buttons (0.2.13, his idea; match history and garage instead of
 * news and chat 0.2.25, his wish: the news / chat buttons' copies with other pictures, so size, colour and hover are the
 * row's; STRIP_OWN): the client's OWN strip right of the create button, with copies of the game's footer buttons (its look, hover, notification dots, kept in step), a click on one =
 * a click on the game's button. The game's footer (patch listFooterReal) stays where the game puts it, unseen and
 * untouchable: its news window and clan dialog are drawn next to its bar, not in it, so they work as on the main menu.
 * (0.2.9-0.2.12 moved and clipped the game's own footer box: its layout and the corrections fought, the strip blinked
 * and shifted by a pixel.) The strip: from the sidebar column's right edge (snapped to the same pixel by the browser),
 * as tall as the create button and level with it, the page's background (rows slide under), the sidebar's grey line on
 * top and right, the top right corner rounded; a tab at its right end folds it to just the tab (closed each time the
 * battle list comes, his choice). -> false when there is no such footer (copies of the old kind then).
 */
function realListFooter(list) {
  if (!list.isConnected) return false;
  const lf = [...document.querySelectorAll('.FooterComponentStyle-footer')].find((f) => f.parentElement && f.parentElement.contains(list));
  // The game can keep the screen and replace either the list or its footer.
  let strip = document.querySelector('[data-tk-lfstrip]');
  if (strip && (strip._list !== list || strip._footer !== lf || strip.parentElement !== lf?.parentElement)) {
    strip.remove();
    strip = null;
  }
  if (!lf || !lf.parentElement) return false;
  if (!document.getElementById('tk-lfoot-css')) {
    const st = document.createElement('style');
    st.id = 'tk-lfoot-css';
    // (out of the page's flow too, 0.2.14: unseen, it still took its room at the bottom of the screen: the battle preview
    // ended above it with a short player list (room for the game's version line) and reached the bottom with a long one:
    // the join buttons jumped; in the browser (no footer there) the preview always reaches the bottom)
    st.textContent = '[data-tk-lfoot]{visibility:hidden!important;pointer-events:none!important;position:absolute!important;left:0;bottom:0}'
      + '[data-tk-lfstrip]{position:absolute;box-sizing:border-box;overflow:hidden;pointer-events:auto}'
      + '[data-tk-lfstrip]:not([data-ok]){visibility:hidden}'
      + '[data-tk-lfstrip][data-off],[data-tk-lfstrip][data-off] *{visibility:hidden!important;pointer-events:none!important}'
      // The strip takes clicks until the slide finishes, so they cannot reach a battle underneath.
      + '[data-tk-lfstrip][data-ok]{transition:width .25s ease}'
      + '[data-tk-lfstrip] > ul{position:absolute;margin:0;padding:0;transition:opacity .2s ease}'
      + '[data-tk-lfstrip]:not([data-open]) > ul{opacity:0}'
      + '[data-tk-lfstrip] li{pointer-events:auto}'
      + '[data-tk-lfstrip] li[data-tk-lfhide]{visibility:hidden!important;pointer-events:none!important}'
      + '[data-tk-lftab]{position:absolute;top:0;bottom:0;right:0;pointer-events:auto;cursor:pointer;display:flex;align-items:center;'
      + 'justify-content:center;background:rgba(255,255,255,.07);color:rgb(191,213,255);transition:background .12s,color .12s}'
      + '[data-tk-lftab]:hover{background:rgba(255,255,255,.15);color:#fff}'
      + '[data-tk-lftab] svg{width:62%;max-width:18px;height:auto;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round;transition:transform .25s ease}'
      + '[data-tk-lfstrip][data-open] [data-tk-lftab] svg{transform:rotate(180deg)}';
    document.head.append(st);
  }
  if (!lf.hasAttribute('data-tk-lfoot')) lf.setAttribute('data-tk-lfoot', '');
  const only = accInBattle() || !!hud._blOn;
  if (settings.listFooter === false || (only && !hud._blOn) || !list.getClientRects().length) {
    if (strip) {
      strip._open = false;
      strip.setAttribute('data-off', '');
      strip.removeAttribute('data-open');
      if (strip._geo) strip.style.width = `${strip._geo.tabW + strip._geo.bw}px`;
    }
    colLine(null, null);
    return true;
  }
  const ul = lf.querySelector('ul');
  const btns = FOOT_CLS.map((c) => lf.querySelector(`.FooterComponentStyle-${c}`));
  // (the clan button comes only once the clan's data is there, up to a second after the others: placed without it, its
  // room kept free. The first two are needed (the gap between icons); not there yet: again next frame)
  // (and their pictures drawn: on a slow line they load late, the row was laid out from other parts of the buttons and
  // kept, 0.2.14)
  // (not ready: again next frame, up to 6 s (then the 1 s tick); one chain at a time. 0.2.14: 1 s before, and the create
  // button not laid out yet (the list coming in from a battle) waited for the 1 s tick: the strip came late)
  const later = () => {
    if (strip) strip.setAttribute('data-off', '');
    if (lf._tkRaf || (lf._tkWait = (lf._tkWait || 0) + 1) > 360) return true;
    lf._tkRaf = requestAnimationFrame(() => {
      lf._tkRaf = 0;
      if (!lf.parentElement?.contains(list)) return;
      try { realListFooter(list); } catch (e) { /* the 1 s tick goes on */ }
    });
    return true;
  };
  if (!ul || !btns[0] || !btns[1] || (only && !btns[2]) || btns.some((b) => b && !footIcon(b))) return later();
  const cell = createButtonCell();
  const cr = cell && cell.getBoundingClientRect();
  if (!cr || !cr.width || !cr.height) return later();
  lf._tkWait = 0;
  // (the grey line right of the create button is the sidebar column's border: the strip starts at that column's right
  // edge, its line and colour copied)
  let edge = cr.right, line = null, lineEl = null;
  for (let el = cell, i = 0; el && el !== document.body && i < 8; el = el.parentElement, i++) {
    const r = el.getBoundingClientRect();
    if (r.width > innerWidth * 0.25 || r.left > cr.left + 2) break;
    if (r.right > edge) edge = r.right;
    const cs = getComputedStyle(el);
    if (!line && parseFloat(cs.borderRightWidth) > 0 && cs.borderRightStyle !== 'none') { line = `${cs.borderRightWidth} solid ${cs.borderRightColor}`; lineEl = el; }
  }
  if (line) hud._lfLine = line;
  line = hud._lfLine || '1px solid rgba(255,255,255,.15)';
  colLine(lf, lineEl);
  if (!strip) {
    strip = document.createElement('div');
    strip._list = list;
    strip._footer = lf;
    strip.setAttribute('data-tk-lfstrip', '');
    const tab = document.createElement('div');
    tab.setAttribute('data-tk-lftab', '');
    tab.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 5.5 15.5 12 9 18.5"/></svg>';
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) tab.addEventListener(t, (e) => e.stopPropagation());
    tab.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!strip.isConnected || strip.hasAttribute('data-off') || !lf.parentElement?.contains(list)) return;
      strip._open = !strip._open;
      try { realListFooter(list); } catch (err) { /* the 1 s tick goes on */ }
    });
    strip.append(tab);
    // (a copied button pressed = the game's own pressed; the clan page's way back is watched as before)
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) strip.addEventListener(t, (e) => { if (e.target.closest('li')) e.stopPropagation(); });
    strip.addEventListener('click', (e) => {
      const li = e.target.closest('li');
      if (!li || !strip.contains(li)) return;
      e.preventDefault(); e.stopPropagation();
      if (!strip._open || !strip.isConnected || strip.hasAttribute('data-off') || li.hasAttribute('data-tk-lfhide')
          || !lf.parentElement?.contains(list) || settings.listFooter === false) return;
      const mine = STRIP_OWN.find((x) => x.id === li.getAttribute('data-tk-lfown'));
      const kind = FOOT_CLS.find((c) => li.classList.contains(`FooterComponentStyle-${c}`) || li.querySelector(`.FooterComponentStyle-${c}`));
      if ((accInBattle() || hud._blOn) && (!hud._blOn || kind !== 'friendButton')) return;
      if (mine) { mine.run(); return; }
      const real = kind && lf.querySelector(`.FooterComponentStyle-${kind}`);
      if (!real) return;
      if (kind === 'friendButton') battleListCopy();
      if (kind === 'clanButton') { hud._footRet = { kind: 'clan', at: Date.now(), phase: 'away' }; clanWatch(); }
      real.click();
    });
    lf.after(strip);
  }
  const open = !!strip._open;
  strip.toggleAttribute('data-open', open);
  // the copies: the game's button row as it is (its own size, so it lays out the same), rebuilt when it changes (a
  // notification dot, the clan button coming)
  const own = only ? [] : STRIP_OWN.filter((x) => x.on());
  const sig = `${own.map((x) => x.id)}|${ul.innerHTML.replace(/<span data-tk-fkey[^]*?<\/span>/g, '')}`;
  let copy = strip.querySelector(':scope > ul');
  if (!copy || strip._sig !== sig) {
    strip._sig = sig;
    const c = ul.cloneNode(true);
    c.removeAttribute('style');
    c.querySelectorAll('[data-tk-fkey],[data-tk-numkey]').forEach((x) => x.remove());
    if (copy) copy.replaceWith(c); else strip.prepend(c);
    copy = c;
    strip._placedKey = '';
    ownCopies(copy, own);
  }
  if (copy.inert !== !open) copy.inert = !open;
  // geometry: from the game's (unseen, unmoving) row; measured anew only when the window's size changes or the row was
  // rebuilt (copies measured on screen would move with a hovered icon's animation)
  // (in a battle (its battle list from the pause menu) only the friends button: the others do nothing there, 0.2.14, his wish)
  const labels = numKeyLook() ? [keyText(ownKey('friendsKey', FRIENDS_KEY)), ...own.map(x => keyText(x.key()))] : [];
  const labelKey = labels.join('|');
  const key = `${innerWidth}x${innerHeight}|${cr.left.toFixed(2)},${cr.top.toFixed(2)},${cr.height.toFixed(2)}|${edge.toFixed(2)}|${only}|${bgPic.canvas && bgPic.canvas.isConnected ? bgPic.ver : ''}`;
  if (strip._placedKey !== key || strip._labels !== labelKey) {
    const ur = ul.getBoundingClientRect();
    const icons = btns.map((b) => (b ? footIcon(b).getBoundingClientRect() : null));
    const gap = Math.max(0, icons[1].left - icons[0].right);
    const step = icons[1].left - icons[0].left;
    let li = 3;
    while (!icons[li]) li--;
    // (the icon at the strip's start: the client's own ones sit right before friends, in the places of news and chat)
    const first = 2 - copy.querySelectorAll('[data-tk-lfown]').length;
    const x0 = only ? icons[2].left : icons[0].left + first * step;
    const lastRight = only ? icons[2].width : icons[li].right + (3 - li) * step - x0; // (from the first shown icon's left)
    const tabW = Math.max(14, Math.round(Math.min(gap * 0.8, cr.height * 0.28)));
    const bw = parseFloat(line) || 1;
    const rad = `${Math.max(6, Math.round(cr.height * 0.1))}px`;
    const op = strip.offsetParent;
    const pr = op ? op.getBoundingClientRect() : { left: 0, top: 0 };
    const W = Math.round(gap + lastRight + gap) + tabW + bw;
    strip._geo = { W, tabW, bw };
    const st = { left: `${edge - pr.left + (strip._fx || 0)}px`, top: `${cr.top - pr.top + (strip._fy || 0)}px`, height: `${cr.height}px`,
      borderTop: line, borderRight: line, borderTopRightRadius: rad, backgroundColor: '', backgroundImage: '' };
    const bg = footPageBg(list);
    Object.assign(st, { backgroundColor: bg.color, backgroundImage: bg.image, backgroundAttachment: 'fixed', backgroundSize: bg.size,
      backgroundPosition: bg.pos, backgroundRepeat: bg.repeat });
    for (const k in st) if (strip.style[k] !== st[k]) strip.style[k] = st[k];
    bgStrip(strip, edge, cr.top + bw, W, cr.height - bw);
    // the copied row: as wide as the game's; its first shown icon one gap right of the strip's edge, centred on its height
    const cs = getComputedStyle(ul);
    copy.style.width = `${ur.width}px`;
    copy.style.height = `${ur.height}px`;
    copy.style.display = cs.display;
    copy.style.left = `${gap - (x0 - ur.left)}px`;
    for (const l of copy.querySelectorAll(':scope > li')) {
      const has = (c) => l.matches(`.FooterComponentStyle-${c}`) || !!l.querySelector(`.FooterComponentStyle-${c}`);
      l.toggleAttribute('data-tk-lfhide', has('friendButton') ? false : only || ((has('newsButton') || has('chatButton')) && !l.hasAttribute('data-tk-lfown')));
    }
    const anchor = only ? icons[2] : icons[0];
    copy.style.top = `${(cr.height - bw) / 2 - (anchor.top + anchor.height / 2 - ur.top)}px`;
    const tab = strip.querySelector('[data-tk-lftab]');
    tab.style.width = `${tabW}px`;
    if (btns[2]) {
      const f = copy.querySelector('.FooterComponentStyle-friendButton');
      if (f) keyBadge(f, labels[0], 'data-tk-fkey');
    }
    for (const [i, x] of own.entries()) {
      const l = copy.querySelector(`[data-tk-lfown="${x.id}"]`);
      if (l) keyBadge(l.matches('[class*="FooterComponentStyle-"]') ? l : l.firstElementChild, labels[i + 1], 'data-tk-fkey');
    }
    // (checked where it really is: the container's edge can shift it; the difference kept as a correction)
    const sr = strip.getBoundingClientRect();
    const dx = edge - sr.left, dy = cr.top - sr.top;
    if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1) {
      strip._fx = (strip._fx || 0) + dx; strip._fy = (strip._fy || 0) + dy;
      strip.style.left = `${edge - pr.left + strip._fx}px`;
      strip.style.top = `${cr.top - pr.top + strip._fy}px`;
    }
    strip._placedKey = key;
    strip._labels = labelKey;
  } else {
    // (placed: still where it belongs? A correction measured while the game animated the lobby in kept the strip off by
    // that much (his find, 0.2.17: shifted left over the create button until F5). More than 1 px off: placed anew, the
    // correction measured again)
    const sr = strip.getBoundingClientRect();
    if (Math.abs(sr.left - edge) > 1 || Math.abs(sr.top - cr.top) > 1) {
      strip._fx = 0; strip._fy = 0; strip._placedKey = '';
      try { realListFooter(list); } catch (e) { /* the next tick */ }
      return true;
    }
  }
  const g = strip._geo;
  const w = `${open ? g.W : g.tabW + g.bw}px`;
  if (strip.style.width !== w) strip.style.width = w;
  strip.removeAttribute('data-off');
  if (!strip.hasAttribute('data-ok')) requestAnimationFrame(() => strip.setAttribute('data-ok', ''));
  // the list: room at its end only for what the game's layout cuts off; the open strip simply covers the list (his
  // choice, 0.2.13: the room for it made the list longer the moment it opened)
  footPad(list, Infinity);
  return true;
}
/**
 * The strip's own buttons, left to right before friends: on() = shown, pic() = its picture's address (drawn through the
 * icon's mask in the row's colour), size = how large in the icon's box, key() = its key's label, run() = the click.
 */
const STRIP_OWN = [
  { id: 'history', on: histReady, size: '100%', key: () => ownKey('historyKey', HISTORY_KEY), run: () => openHistory(),
    pic: () => `data:image/svg+xml,${encodeURIComponent(HIST_ICON.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ').replace('currentColor', '#fff').replace('stroke-width="2.2"', 'stroke-width="2.6"'))}` },
  // (its picture leaves a wide margin around the tank: drawn larger, as big as its neighbours, his wish)
  { id: 'garage', on: garageReady, size: '145%', key: () => ownKey('garageKey', GARAGE_KEY), run: () => openGarage(),
    pic: () => new URL(String(window.__tkGarage.icon()), document.baseURI).href },
];
/** The copied row's news / chat buttons as the client's own (the last of the two places first), no notification dot. */
function ownCopies(copy, own) {
  ['newsButton', 'chatButton'].slice(2 - own.length).forEach((cls, i) => {
    const b = copy.querySelector(`.FooterComponentStyle-${cls}`);
    const li = b && b.closest('li');
    let pic = '';
    try { pic = own[i].pic(); } catch (e) { pic = ''; }
    if (!li || !pic) return;
    li.querySelectorAll('img').forEach((x) => x.remove());
    // (the icon = the element the game draws through a mask)
    const icon = footMask(li);
    if (!icon) return;
    icon.style.maskImage = `url("${pic}")`;
    icon.style.maskSize = own[i].size;
    icon.style.maskPosition = 'center';
    li.setAttribute('data-tk-lfown', own[i].id);
  });
}
/*
 * The sidebar's grey line beside the create button, on down to the screen's bottom (0.2.12): the game's column (and its
 * border line) ends ~32 px above it, where its own footer bar used to start; on the battle list the footer is the
 * client's strip now and that bit stayed empty. A copy of the column's box (same left, width, border) right under it, in
 * the footer's container after the footer (game windows still go over it): the browser puts its line on the very pixel
 * of the game's (drawn inside the strip, half a pixel off, it came out blurred to half its brightness).
 */
function colLine(lf, col) {
  let el = document.querySelector('[data-tk-colline]');
  const r = col && lf && lf.parentElement ? col.getBoundingClientRect() : null;
  if (!r || r.bottom >= innerHeight - 0.5) { if (el) el.remove(); return; }
  if (!el || el.parentElement !== lf.parentElement) {
    if (el) el.remove();
    el = document.createElement('div');
    el.setAttribute('data-tk-colline', '');
    lf.after(el);
  }
  const op = el.offsetParent;
  const pr = op ? op.getBoundingClientRect() : { left: 0, top: 0 };
  const cs = getComputedStyle(col);
  const st = { position: 'absolute', pointerEvents: 'none', boxSizing: 'border-box', left: `${r.left - pr.left}px`, top: `${r.bottom - pr.top}px`,
    width: `${r.width}px`, height: `${innerHeight - r.bottom}px`, borderRight: `${cs.borderRightWidth} solid ${cs.borderRightColor}` };
  for (const k in st) if (el.style[k] !== st[k]) el.style[k] = st[k];
}
/** Your own background picture on the strip: the piece of it that lies there (window px), under the strip's contents. */
function bgStrip(strip, x, y, w, h) {
  let c = strip.querySelector(':scope > [data-tk-bgcanvas]');
  const src = bgPic.canvas && bgPic.canvas.isConnected ? bgPic.canvas : null;
  if (!src || w <= 0 || h <= 0) { if (c) c.remove(); return; }
  if (!c) { c = document.createElement('canvas'); c.setAttribute('data-tk-bgcanvas', ''); strip.append(c); }
  const k = src.width / innerWidth;
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.style.cssText = `position:absolute;left:0;top:0;width:${w}px;height:${h}px;z-index:-1;pointer-events:none`;
  strip.style.isolation = 'isolate';
  c.getContext('2d').drawImage(src, x * k, y * k, w * k, h * k, 0, 0, c.width, c.height);
}
/**
 * The page's background behind the battle list, to copy onto the strip: the first ancestor drawing one (a picture /
 * gradient, else a colour; the colour alone came out black: the look is its gradient). Its picture is pinned to the
 * screen at that element's box (background-attachment fixed), so the strip shows exactly the part it covers.
 */
function footPageBg(list) {
  for (let el = list; el && el !== document.documentElement; el = el.parentElement) {
    const cs = getComputedStyle(el);
    const img = cs.backgroundImage && cs.backgroundImage !== 'none';
    const col = cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent';
    if (!img && !col) continue;
    const r = el.getBoundingClientRect();
    // (found 0.2.9: a full-screen div.-container with radial-gradient(rgb(32,48,64), rgb(3,8,13)), no colour of its own)
    return { color: col ? cs.backgroundColor : 'transparent', image: img ? cs.backgroundImage : 'none',
      size: img ? `${Math.round(r.width)}px ${Math.round(r.height)}px` : 'auto', pos: img ? `${Math.round(r.left)}px ${Math.round(r.top)}px` : '0px 0px',
      repeat: img ? 'no-repeat' : 'repeat' };
  }
  return { color: 'rgb(10,17,25)', image: 'none', size: 'auto', pos: '0px 0px', repeat: 'repeat' };
}
/**
 * Room at the end of the battle list (list view) down to `stripTop`: an empty block after the rows INSIDE their own
 * scrolling box (the game's table body, the rows' nearest scrolling box), as tall as the part of it the strip covers
 * (+8 px), as a ::after (no element of ours among the game's rows); none with the strip closed / gone (list null).
 * Not padding on the rows box around it (0.2.9-0.2.11): that made the whole screen taller, not the scrolling longer:
 * the create button and "Choose a battle" moved with every open / close and the strip no longer matched the button
 * (0.2.12). Never on a box that holds the sidebar too (it got shorter, 0.2.9). The tile view scrolls sideways: left alone.
 */
function footPad(list, stripTop) {
  const rows = list && list.classList.contains(`${PB}battlesContainer`) ? list : null;
  let sc = null;
  if (rows) {
    const f0 = blItems();
    const row0 = f0 && !f0.tiles && f0.items[0];
    for (let el = row0 ? row0.parentElement : null; el && el !== document.body; el = el.parentElement) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll') { sc = el; break; }
    }
    if (sc && !rows.contains(sc)) sc = null;
  }
  const old = hud._footPadEl;
  if (old && old !== sc) { old.removeAttribute('data-tk-lfpad'); old.style.removeProperty('--tk-lfpad'); hud._footPadEl = null; }
  if (!sc) return;
  hud._footPadEl = sc;
  if (!document.getElementById('tk-lfpad-css')) {
    const st = document.createElement('style');
    st.id = 'tk-lfpad-css';
    // (last also when the map sort puts the rows in a flex order)
    st.textContent = '[data-tk-lfpad]::after{content:"";display:block;flex:none;order:2147483647;height:var(--tk-lfpad,0px);pointer-events:none}';
    document.head.append(st);
  }
  if (!sc.hasAttribute('data-tk-lfpad')) sc.setAttribute('data-tk-lfpad', '');
  // (the scrolling box reaches below what a box around it shows: the game's layout cut the last battle's bottom off even
  // scrolled to the end; that hidden part is room too, strip open or not, 0.2.13. Measured without the room itself:
  // the box's own size doesn't change with it)
  let visB = innerHeight;
  for (let el = sc.parentElement; el && el !== document.documentElement; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if (cs.overflowY !== 'visible' || cs.overflowX !== 'visible') visB = Math.min(visB, el.getBoundingClientRect().bottom);
  }
  const scB = sc.getBoundingClientRect().bottom;
  const hidden = Math.max(0, scB - visB);
  const covered = Math.max(0, Math.min(scB, visB) - stripTop);
  const want = hidden + covered > 0.5 ? `${Math.round(hidden + covered + (covered > 0 ? 8 : 2))}px` : '0px';
  if (sc.style.getPropertyValue('--tk-lfpad') !== want) sc.style.setProperty('--tk-lfpad', want);
}

