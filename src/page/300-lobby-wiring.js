// ---------------------------------------------------------------- wiring

/*
 * Battle list: a hovered row shows the battle's option icons instead of its name (the row's React state
 * isOvered, set on mouse enter, cleared on mouse leave). With a quick sweep the leave sometimes never
 * comes (the official client too): the row keeps its icons. Rows the game thinks are hovered while the
 * mouse isn't on them get it cleared, as the game's own leave would.
 */
function overedRow(el) {
  const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
  for (let f = k && el[k], i = 0; f && i < 12; f = f.return, i++) {
    const n = f.stateNode;
    if (n && n.state && typeof n.state === 'object' && 'isOvered' in n.state && typeof n.setState === 'function') return n;
  }
  return null;
}
function listHoverFix() {
  const box = document.querySelector(`.${PB}battlesContainer, .${PB}scrollBattlePick`);
  if (!box) return;
  for (const pc of box.querySelectorAll(BL_CELL)) {
    const row = pc.parentElement;
    if (!row || row.matches(':hover')) continue;
    const inst = overedRow(row) || overedRow(pc);
    if (inst && inst.state.isOvered) { try { inst.setState({ isOvered: false }); } catch (e) { /* next time */ } }
  }
}
// (on mouse moves over the page, at most every 120 ms, while the battle list is there)
document.addEventListener('mousemove', () => {
  if (hud._hoverFixAt && Date.now() - hud._hoverFixAt < 120) return;
  hud._hoverFixAt = Date.now();
  try { listHoverFix(); } catch (e) { /* next move */ }
}, true);

/*
 * The main menu's news banner (bottom right) rounds only its top corners; its bottom strip (Q, dots, E)
 * runs into square ones. Its bottom corners get the game's own top rounding, the strip is cut to them.
 */
function newsCorners() {
  const ban = document.querySelector(`.${ANN}mainContainer`);
  if (!ban) return;
  // the game's rounding: on the banner itself, or else on the first part inside it that has one
  let rad = getComputedStyle(ban).borderTopLeftRadius;
  if (!rad || rad === '0px') {
    const inner = [...ban.querySelectorAll('*')].slice(0, 40).find((x) => { const r = getComputedStyle(x).borderTopLeftRadius; return r && r !== '0px'; });
    rad = inner ? getComputedStyle(inner).borderTopLeftRadius : null;
  }
  if (!rad || rad === '0px') return;
  if (ban.style.borderRadius !== rad) {
    ban.style.borderRadius = rad;
    ban.style.overflow = 'hidden';
  }
}

/* ------------------------------------------------------------------ battle creation: all on / off
 * Two links next to the game's "reset all" under the option switches: "All on" / "All off". They click
 * the switches that differ (as you would; the game's own rules run: switching Supplies off also takes
 * Drones, Grenades, Nuclear), a few rounds until nothing changes. "All on" leaves Private alone. The
 * option behind a row is its React key (the game's option name, e.g. "Supplies"), any language.
 */
const OPT_ROW = '.BattleOptionsSectionComponentStyle-checkBoxSettingsCreateBattle';
function reactKey(el) {
  const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
  for (let f = k && el[k], i = 0; f && i < 8; f = f.return, i++) if (typeof f.key === 'string' && f.key) return f.key;
  return null;
}
function optionsAll(on) {
  const firstRow = document.querySelector(OPT_ROW);
  const panel = firstRow?.closest('.BattleOptionsComponentStyle-rightBlock') ||
    firstRow?.closest('.BattleOptionsComponentStyle-commonBlockCheckBoxCreateBattle');
  if (!panel) return;
  // Finish the outstanding click before reversing direction. Never pick up
  // the next creation screen's switches if the original panel disappears.
  if (hud._optAllBusy?.panel === panel) { hud._optAllBusy.on = on; return; }
  const run = hud._optAllBusy = { panel, on };
  // One switch at a time (0.2.21, found by the live tests): the game handles a click with the options as last drawn, so
  // several clicks in one go kept only the last one (All off left 9 of 14 on). The next click once the last one shows;
  // the game's rules may switch others along. A switch the game doesn't change (its rules) is left alone.
  const stuck = new Set();
  let wait = null, waited = 0, steps = 0;
  const step = () => {
    if (hud._optAllBusy !== run) return;
    if (!panel.isConnected || settings.createInline === false) { hud._optAllBusy = null; return; }
    if (wait && wait.input.isConnected && wait.input.checked === wait.was) {
      if (waited++ < 15) { setTimeout(step, 30); return; }
      stuck.add(wait.input);
    }
    wait = null; waited = 0;
    const rows = panel.querySelectorAll(OPT_ROW);
    for (const row of rows) {
      const input = row.querySelector('input[type="checkbox"]');
      if (!input || input.disabled || stuck.has(input)) continue;
      // (the game's rows had the option's name as their React key; since update #850 they don't: Private is the first row)
      const key = reactKey(row) || '';
      const isPrivate = /private/i.test(key) || (!key && row === rows[0]);
      const want = run.on ? !isPrivate || input.checked : false;
      if (input.checked !== want && ++steps <= 60) {
        wait = { input, was: input.checked };
        input.click();
        setTimeout(step, 30);
        return;
      }
    }
    hud._optAllBusy = null;
  };
  step();
}
/*
 * The links are the client's own element on top (fixed), not in the game's row: the game redraws that
 * row whenever an option changes (a link inside it was thrown out and put back: it blinked), and the row
 * isn't made for more content. In line with "reset all", at the left edge of the switch list, in its font.
 */
function optionsAllLinks() {
  const box = document.querySelector('.BattleOptionsComponentStyle-commonBlockCheckBoxCreateBattle');
  const reset = box && box.nextElementSibling && box.nextElementSibling.querySelector('a');
  let mine = document.querySelector('[data-tk-optall]');
  const br = box && box.getBoundingClientRect(), rr = reset && reset.getBoundingClientRect();
  if (!reset || !br.width || !rr.width || settings.createInline === false) {
    if (mine) mine.remove();
    document.querySelector('[data-tk-presetname]')?._dismiss();
    if (settings.createInline === false) { const st = document.getElementById('tk-optall-css'); if (st) st.remove(); }
    return;
  }
  const canSave = !!window.__tkCreateApi && settings.battlePresetsOn !== false;
  if (mine && mine._canSave !== canSave) {
    document.querySelector('[data-tk-presetname]')?._dismiss();
    mine.remove();
    mine = null;
  }
  if (!mine) {
    mine = document.createElement('div');
    mine.setAttribute('data-tk-optall', '');
    mine._canSave = canSave;
    mine.style.cssText = 'position:fixed;z-index:5;display:flex;align-items:center;gap:1.4em;white-space:nowrap';
    for (const [text, on] of [['All on', true], ['All off', false]]) {
      const a = document.createElement('span');
      a.textContent = text;
      a.style.cssText = 'cursor:pointer;transition:color .12s';
      a.addEventListener('mouseenter', () => { a.style.color = '#fff'; });
      a.addEventListener('mouseleave', () => { a.style.color = ''; });
      a.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); optionsAll(on); });
      mine.append(a);
    }
    // the whole setup as a battle preset (patch battlePresets)
    if (canSave) {
      const sep = document.createElement('span');
      sep.textContent = '|';
      sep.style.opacity = '.35';
      const a = document.createElement('span');
      a.textContent = 'Save preset';
      a.style.cssText = 'cursor:pointer;transition:color .12s';
      a.addEventListener('mouseenter', () => { a.style.color = '#fff'; });
      a.addEventListener('mouseleave', () => { a.style.color = ''; });
      a.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); presetSave(a); });
      mine.append(sep, a);
    }
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) mine.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(mine);
  }
  // the font of "reset all" (size, weight, colour, capitals); left at the list's edge, centred on its line
  // the game's "reset all" is a link 100% wide (the whole row resets, and the row lights up on hover):
  // only its text now, right-aligned as before, and only it lights up
  if (!document.getElementById('tk-optall-css')) {
    const st = document.createElement('style');
    st.id = 'tk-optall-css';
    const row = '.BattleOptionsComponentStyle-commonBlockCheckBoxCreateBattle + div';
    st.textContent = `${row}, ${row}:hover { background: none !important; justify-content: flex-end !important; }`
      + ` ${row} > a { width: auto !important; flex: none !important; cursor: pointer; transition: color .12s; }`
      + ` ${row} > a:hover { color: #fff !important; }`;
    document.head.append(st);
  }
  const cs = getComputedStyle(reset);
  const want = { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, letterSpacing: cs.letterSpacing,
    textTransform: cs.textTransform, color: cs.color, left: `${Math.round(br.left + 2)}px`, top: `${Math.round(rr.top)}px`, height: `${Math.round(rr.height)}px` };
  for (const k in want) if (mine.style[k] !== want[k]) mine.style[k] = want[k];
  // hidden while something lies over the switch list (a window, another screen)
  const disp = freeAt(box, br) ? 'flex' : 'none';
  if (mine.style.display !== disp) mine.style.display = disp;
}

/* ------------------------------------------------------------------ battle presets
 * Saved battle setups (settings.battlePresets): "Save preset" in battle creation takes the screen as it
 * is (window.__tkCreateApi().snap, patch battlePresets); the presets button above the battle list's
 * create button (+, C) lists them, a click creates that battle at once (create: the game's own
 * CreateBattle, as START sends it).
 */
const PRESET_ICON = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M6 3h12v18l-6-4.5L6 21z"/><path d="M12 7.5v5M9.5 10h5"/></svg>';
/** The state of the nearest class component above `el` whose state has all `keys`. */
function stateAbove(el, keys) {
  const k = el && Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
  for (let f = k && el[k], i = 0; f && i < 60; f = f.return, i++) {
    const st = f.stateNode && f.stateNode.state;
    if (st && typeof st === 'object' && keys.every((x) => x in st)) return st;
  }
  return null;
}
function presetSnap() {
  const api = window.__tkCreateApi && window.__tkCreateApi();
  const panel = document.querySelector('.BattleOptionsComponentStyle-rightBlock');
  const ls = stateAbove(panel, ['selectedOptions', 'maxPlayers', 'timeLimit']);
  const cs = stateAbove(panel, ['activeFormat', 'activeMode', 'activeMap']);
  if (!api || !ls || !cs) return null;
  const p = api.snap(cs, ls);
  return p && presetFit(api, lobbyStore(), p);
}
/** "Save preset" next to "All on / All off": a name (map + mode to start with), then it's kept. */
function presetSave(anchor) {
  if (hud._optAllBusy?.panel.isConnected) { flashNote(anchor, 'Wait for the switches to finish, then save again.'); return; }
  const p = presetSnap();
  if (!p) { flashNote(anchor, 'Can\'t read the battle setup here'); return; }
  const old = document.querySelector('[data-tk-presetname]');
  if (old) old._dismiss();
  const r = anchor.getBoundingClientRect();
  const box = document.createElement('div');
  box.setAttribute('data-tk-presetname', '');
  box.style.cssText = `position:fixed;z-index:2147480900;left:${Math.round(r.left)}px;bottom:${Math.round(innerHeight - r.top + 8)}px;display:flex;gap:6px;align-items:center;`
    + 'padding:8px;border-radius:8px;background:#0f2633;border:1px solid rgba(255,255,255,.16);box-shadow:0 10px 30px rgba(0,0,0,.55);font-family:RubikRegular,sans-serif;font-size:13px';
  const input = document.createElement('input');
  input.setAttribute('data-tk-input', '');
  input.value = `${p.mapName || 'Battle'} ${modeShort(p.mode)}${p.format && p.format !== 'NO_FORMAT' && p.formatName ? ` (${p.formatName})` : ''}`.trim();
  input.maxLength = 40;
  input.style.cssText = 'width:15em;padding:6px 8px;border-radius:5px;border:1px solid rgba(255,255,255,.25);background:rgba(0,0,0,.3);color:#fff;font:inherit;outline:0';
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.textContent = 'Save';
  ok.style.cssText = 'padding:6px 12px;border:0;border-radius:5px;background:rgb(118,255,51);color:#08151d;font:inherit;font-weight:700;cursor:pointer';
  const done = () => { box.remove(); document.removeEventListener('mousedown', away, true); };
  box._dismiss = done;
  const away = (e) => { if (!box.contains(e.target)) done(); };
  const commit = () => {
    const name = input.value.trim() || input.placeholder || 'Preset';
    if (!box.isConnected) return;
    const list = [...(settings.battlePresets || [])];
    const index = list.findIndex(x => x.label === name);
    if (index < 0 && presetNameTaken(name)) { flashNote(input, 'Preset name already taken'); return; }
    list[index < 0 ? list.length : index] = { ...p, label: name, saved: Date.now() };
    settings.battlePresets = list;
    save();
    done();
    lobbyToast(`Saved preset: ${name}`);
  };
  ok.addEventListener('click', commit);
  input._onEnter = commit;
  input._onEscape = done;
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') commit(); if (e.key === 'Escape') done(); });
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click']) box.addEventListener(t, (e) => e.stopPropagation());
  box.append(input, ok);
  document.body.append(box);
  document.addEventListener('mousedown', away, true);
  setTimeout(() => { if (box.isConnected) { input.focus(); input.select(); } }, 0);
}
/*
 * A lobby message like the battle messages: centred under the top bar, fades in and out after 3 s.
 * kind 'ok' (a preset's battle was created): with a green check and a green accent.
 */
function lobbyToast(text, kind) {
  document.querySelectorAll('[data-tk-toast]').forEach((x) => x.remove());
  // (a good bit under the top bar, about where battle messages show)
  const header = document.querySelector('.BreadcrumbsComponentStyle-headerContainer');
  const top = Math.round(Math.max(header ? header.getBoundingClientRect().bottom + 90 : 0, innerHeight * 0.17));
  const ok = kind === 'ok';
  const t = document.createElement('div');
  t.setAttribute('data-tk-toast', '');
  t.style.cssText = `position:fixed;z-index:2147480900;left:50%;top:${top}px;translate:-50% -8px;opacity:0;transition:opacity .25s ease,translate .25s ease;pointer-events:none;`
    + 'display:flex;align-items:center;gap:.6em;padding:.7em 1.3em;border-radius:.5em;max-width:70vw;'
    + 'font-family:RubikRegular,sans-serif;font-size:16px;font-weight:700;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.6);'
    + `background:${ok ? 'linear-gradient(90deg, rgba(118,255,51,.22), rgba(4,18,28,.9) 40%)' : 'rgba(4,18,28,.88)'};`
    + `border:1px solid ${ok ? 'rgba(118,255,51,.55)' : 'rgba(255,255,255,.16)'};box-shadow:0 .5em 1.5em rgba(0,0,0,.45)`;
  if (ok) {
    const check = document.createElement('span');
    check.textContent = '✓';
    check.style.cssText = 'color:rgb(118,255,51);font-size:1.15em';
    t.append(check);
  }
  const span = document.createElement('span');
  span.textContent = text;
  span.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
  t.append(span);
  document.body.append(t);
  requestAnimationFrame(() => requestAnimationFrame(() => { t.style.opacity = '1'; t.style.translate = '-50% 0'; }));
  setTimeout(() => { t.style.opacity = '0'; t.style.translate = '-50% -8px'; }, 3000);
  setTimeout(() => t.remove(), 3400);
}
/** A short note above an element (fades). */
function flashNote(anchor, text) {
  const r = anchor.getBoundingClientRect();
  const n = document.createElement('div');
  n.textContent = text;
  n.style.cssText = `position:fixed;z-index:2147480900;left:${Math.round(r.left)}px;bottom:${Math.round(innerHeight - r.top + 8)}px;padding:6px 10px;border-radius:6px;`
    + 'background:#0f2633;border:1px solid rgba(255,255,255,.16);color:#fff;font:13px RubikRegular,sans-serif;transition:opacity .3s;pointer-events:none';
  document.body.append(n);
  setTimeout(() => { n.style.opacity = '0'; }, 1600);
  setTimeout(() => n.remove(), 2000);
}
/** The battle list's create button (+, hotkey C): bottom left, found by its "C" label. */
function createButtonCell() {
  if (!document.querySelector(`.${PB}battlesContainer, .${PB}scrollBattlePick`)) return null;
  // (the label from last time first: the presets button asks every frame, and this searched the whole page each time, 0.3.0)
  const was = hud._createC;
  if (was && was.isConnected && was.textContent.trim() === 'C') { const c = createCellOf(was); if (c) return c; }
  hud._createC = null;
  let found;
  try { found = document.evaluate('//body//*[normalize-space(text())="C"]', document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); } catch (e) { return null; }
  for (let n = 0; n < found.snapshotLength; n++) {
    const t = found.snapshotItem(n), c = createCellOf(t);
    if (c) { hud._createC = t; return c; }
  }
  return null;
}
/** The create button around its "C" label, or null (another C on the page). */
function createCellOf(t) {
  if (t.closest('[data-tk-presetbtn], #tk-hud-ui')) return null;
  const tr = t.getBoundingClientRect();
  if (tr.left > 200 || tr.top < innerHeight * 0.6) return null;
  // up to the block: the biggest one still button-sized
  let el = t, cell = null;
  for (let i = 0; el && el !== document.body && i < 6; i++, el = el.parentElement) {
    const r = el.getBoundingClientRect();
    if (r.width > 200 || r.height > 160) break;
    if (r.width >= 40 && r.height >= 40) cell = el;
  }
  return cell;
}
/** The computed style of the letter inside a game key label (its text look). */
function letter0(box) {
  const leaf = [...box.querySelectorAll('*')].reverse().find((x) => !x.children.length && x.textContent.trim()) || box;
  return getComputedStyle(leaf);
}
function presetButton() {
  let btn = document.querySelector('[data-tk-presetbtn]');
  const cell = settings.battlePresetsOn === false || !window.__tkCreateApi ? null : createButtonCell();
  const r = cell && cell.getBoundingClientRect();
  // (in a battle the lobby stays in the page under the battle: then only while the pause menu's battle
  // list shows (hud._blOn, told by patch battleList))
  const battleOver = accInBattle() && !hud._blOn;
  // (covered: by a game window; our own presets panel over it doesn't count)
  if (!cell || !r.width || battleOver) { if (btn) btn.remove(); if (hud._presetOpen) closePresets(); return; }
  // (a window of the game over the create button: gone. A layer over the whole page (the lobby chat's grey, which closes
  // the chat on a click; a see-through notice): it stays like the create button under it, greyed, and the click goes
  // to that layer. It used to go away with the chat / news open)
  const at = hud._presetOpen ? null : coverTarget(r);
  const cover = coverAt(cell, r, at);
  if (cover === 'hidden') { if (btn) btn.remove(); return; }
  // The chat's click-away layer leaves the button visible, but owns the click.
  const layer = !freeAt(cell, r, at);
  if (!btn) {
    btn = document.createElement('div');
    btn.setAttribute('data-tk-presetbtn', '');
    
    // (above the game's layers: its battle list sidebar lay over a low one and took the clicks)
    // (a calm counterpart to the green create button below: blue-grey, the icon in the middle like its +,
    // the word under it; under the mouse brighter and the icon white: no zoom, it made the icon hop)
    const base = 'linear-gradient(0deg, rgba(191,213,255,.14) 0%, rgba(191,213,255,.03) 100%)';
    const hover = 'linear-gradient(0deg, rgba(191,213,255,.26) 0%, rgba(191,213,255,.07) 100%)';
    btn.style.cssText = 'position:fixed;z-index:2147480000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.35em;box-sizing:border-box;cursor:pointer;'
      + `color:rgb(191,213,255);background:${base};border-top:1px solid rgba(191,213,255,.18);font-family:RubikRegular,sans-serif;transition:background .15s,color .15s`;
    btn.innerHTML = `<span data-i style="width:1.9em;height:1.9em;margin-top:.4em">${PRESET_ICON}</span>`
      + '<span style="font-size:.62em;font-weight:700;letter-spacing:.1em">PRESETS</span>';
    const icon = btn.querySelector('[data-i]');
    btn._icon = icon; btn._word = icon.nextElementSibling;
    btn.addEventListener('mouseenter', () => { btn.style.background = hover; btn.style.color = '#fff'; });
    btn.addEventListener('mouseleave', () => { btn.style.background = base; btn.style.color = 'rgb(191,213,255)'; });
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) btn.addEventListener(t, (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (hud._presetOpen) closePresets(); else openPresets(btn); });
    // its key (default Alt+C, Controls › Tanki Tweaks) as a label like the game's "C" on the create button. The game
    // draws that box through its surroundings (a copy loses it), so the label takes over the C's computed look.
    const letter = [...cell.querySelectorAll('*')].find((x) => !x.children.length && x.textContent.trim() === 'C');
    let gameKey = letter;
    for (let el = letter; el && el !== cell; el = el.parentElement) {
      const bg = getComputedStyle(el).backgroundColor;
      if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') { gameKey = el; break; }
    }
    if (gameKey) {
      const k = document.createElement('span');
      k.textContent = keyText(ownKey('presetsKey', PRESETS_KEY));
      k.style.cssText = 'position:absolute;margin:0;white-space:nowrap;box-sizing:border-box;display:flex;align-items:center;justify-content:center';
      btn.append(k);
      btn._key = k;
      btn._gameKey = gameKey;
    }
    document.body.append(btn);
  }
  {
    const look = { opacity: cover === 'dim' ? '.35' : '', filter: layer && cover !== 'dim' ? 'brightness(.65)' : '', pointerEvents: layer ? 'none' : '' };
    for (const k in look) if (btn.style[k] !== look[k]) btn.style[k] = look[k];
  }
  // the label: the game's "C" look (box, letter, font) at the same spot as in its button, a fifth smaller
  // ("Alt+C" is much wider than "C": at full size it reached down onto the icon). Its text follows the key setting
  // (no key: no label).
  if (btn._key) {
    const kt = keyText(ownKey('presetsKey', PRESETS_KEY));
    if (btn._key.textContent !== kt) btn._key.textContent = kt;
    const d = kt ? 'flex' : 'none';
    if (btn._key.style.display !== d) btn._key.style.display = d;
  }
  if (btn._key && btn._gameKey && btn._gameKey.isConnected) {
    const gr = btn._gameKey.getBoundingClientRect();
    const gs = getComputedStyle(btn._gameKey);
    const ls = letter0(btn._gameKey);
    const kh = Math.round(gr.height * 0.8);
    const look = { left: `${Math.round(gr.left - r.left)}px`, top: `${Math.round(gr.top - r.top)}px`, height: `${kh}px`,
      minWidth: `${kh}px`, padding: `0 ${Math.max(3, Math.round(kh * 0.22))}px`, background: gs.backgroundColor,
      borderRadius: gs.borderRadius, color: ls.color, fontFamily: ls.fontFamily, fontSize: `${(parseFloat(ls.fontSize) * 0.8).toFixed(2)}px`,
      fontWeight: ls.fontWeight, letterSpacing: ls.letterSpacing };
    for (const x in look) if (btn._key.style[x] !== look[x]) btn._key.style[x] = look[x];
  }
  // right above the create button, as wide and as tall as it
  const fs = parseFloat(getComputedStyle(cell).fontSize) || 16;
  const h = Math.round(r.height);
  const want = { left: `${Math.round(r.left)}px`, top: `${Math.round(r.top - h)}px`, width: `${Math.round(r.width)}px`, height: `${h}px`, fontSize: `${fs}px` };
  for (const k in want) if (btn.style[k] !== want[k]) btn.style[k] = want[k];
  // icon and word clear of the label: moved down as far as needed (padding on top shifts the centred
  // column by half of it), never past the button's bottom edge
  if (btn._key && btn._key.isConnected && btn._icon && btn._word) {
    const pad = parseFloat(btn.style.paddingTop) || 0;
    const kr = btn._key.getBoundingClientRect(), br = btn.getBoundingClientRect();
    const iconTop = btn._icon.offsetTop + br.top - pad / 2;
    const wordBottom = btn._word.offsetTop + btn._word.offsetHeight + br.top - pad / 2;
    // (a gap of 3px)
    const need = kr.bottom + 3 - iconTop;
    const room = br.bottom - 4 - wordBottom;
    const shift = Math.max(0, Math.min(need, room));
    const p = `${Math.round(shift * 2)}px`;
    if (btn.style.paddingTop !== p) btn.style.paddingTop = p;
  }
  hud._presetAnchor = { btn, cell, rect: r, covered: layer };
  if (!hud._presetRaf) hud._presetRaf = requestAnimationFrame(followPreset);
}
/*
 * The button checked every frame while it's there: the news window slides in without a DOM change or an animationend, so
 * the button stayed over it until the next tick (0.2.9). Ends when the button goes (covered: a page change brings it back).
 */
function followPreset() {
  hud._presetRaf = 0;
  const { btn, cell, rect, covered } = hud._presetAnchor;
  if (!btn.isConnected) { hud._presetAnchor = null; return; }
  try {
    // Keep tracking moving overlays between list updates. A stationary,
    // unobstructed cell doesn't need the key, fonts and padding measured again.
    if (!covered && cell.isConnected) {
      const r = cell.getBoundingClientRect();
      if (r.left === rect.left && r.top === rect.top && r.width === rect.width && r.height === rect.height &&
          (hud._presetOpen || freeAt(cell, r))) {
        hud._presetRaf = requestAnimationFrame(followPreset);
        return;
      }
    }
    hud._presetAnchor = null;
    presetButton();
  } catch (e) { hud.warn('battle presets', e); }
}
/*
 * Number keys (0.2.5, his design; setting numberKeys): 1-5 in the main menu (Quick battle, Pro battles, Modes, the event,
 * your Quick access favourite), 1-n on the Pro battles screen (its format cards, left to right) and on the Modes page
 * (its cards in reading order). Each shows its number at its top right, in the look of the game's key labels (copied
 * from the top bar's "F11" label), a touch smaller. Only when that screen is up and nothing covers it, never in a
 * battle (1-5 are the supplies there), never while typing or with one of the client's windows open.
 * 0.2.25 (his roadmap): battle creation's FORMAT and GAME MODE cards in reading order (the game goes on to the next tab, as
 * after a click), and the garage (205-garage-keys.js).
 */
const CREATE_CARDS = ['.FormatsSectionComponentStyle-card', '.blockCard:not(.descriptionMode)'];
const FMT_CARD = '[class*="ScrollingCardsComponentStyle-cardName"]';
function numKeyLook() {
  if (hud._numLook) return hud._numLook;
  const cell = accFullscreenCell();
  const txt = cell && [...cell.querySelectorAll('*')].find((x) => !x.children.length && x.textContent.trim() === 'F11');
  let box = txt;
  for (let el = txt; el && el !== cell; el = el.parentElement) {
    const bg = getComputedStyle(el).backgroundColor;
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent') { box = el; break; }
  }
  if (!box) return null; // (until the top bar has shown once)
  const bs = getComputedStyle(box), ts = getComputedStyle(txt), h = box.getBoundingClientRect().height;
  hud._numLook = { bg: bs.backgroundColor, color: ts.color, radius: bs.borderRadius, font: ts.fontFamily, weight: ts.fontWeight, h: Math.max(14, Math.round(h * 0.85)), fs: parseFloat(ts.fontSize) * 0.85 };
  return hud._numLook;
}
/** The number label on `host` (top right; inline at the end for a row), or removed with n = null. */
function numBadge(host, n, inline = false, pos = null, on = false) {
  let b = host.querySelector(':scope > [data-tk-numkey]');
  if (n == null || settings.numberKeys === false) { if (b) b.remove(); return; }
  const L = numKeyLook();
  if (!L) return;
  if (!b) {
    b = document.createElement('span');
    b.setAttribute('data-tk-numkey', '');
    if (!inline && getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.append(b);
  }
  if (b.textContent !== String(n)) b.textContent = String(n);
  const css = `${inline ? 'margin-left:auto;' : pos || 'position:absolute;top:.45em;right:.45em;'}z-index:3;flex:none;display:flex;align-items:center;justify-content:center;box-sizing:border-box;`
    + `pointer-events:none;height:${L.h}px;min-width:${L.h}px;padding:0 ${Math.round(L.h * 0.25)}px;background:${on ? 'rgb(118,255,51)' : L.bg};color:${on ? '#001926' : L.color};border-radius:${L.radius};`
    + `font-family:${L.font};font-weight:${L.weight};font-size:${L.fs.toFixed(1)}px;line-height:1;text-shadow:none;letter-spacing:0`;
  if (b._css !== css) { b._css = css; b.style.cssText = css; }
}
/** Number key actions, or their visible labels when drawing the screen. */
function numKeyTargets(forLabels = false) {
  if (settings.numberKeys === false) return null;
  const garage = garageKeyTargets();
  if (garage) return garage;
  if (accInBattle()) return null;
  // (battle creation: its FORMAT or GAME MODE cards, whichever tab is open; the list can be scrolled: one card in view is enough)
  for (const sel of CREATE_CARDS) {
    const cards = [...document.querySelectorAll(sel)].filter((x) => x.getClientRects().length);
    if (!cards.length) continue;
    const at = new Map(cards.map((c) => [c, c.getBoundingClientRect()]));
    const inView = (r) => { const x = r.left + r.width / 2, y = r.top + r.height / 2; return x > 0 && y > 0 && x < innerWidth && y < innerHeight; };
    if (!cards.some((c) => inView(at.get(c)) && coverAt(c, at.get(c)) === 'free')) return null;
    cards.sort((a, b) => (Math.abs(at.get(a).top - at.get(b).top) > 20 ? at.get(a).top - at.get(b).top : at.get(a).left - at.get(b).left));
    return cards.map((card, i) => ({ n: i + 1, host: card, el: card }));
  }
  // (the Pro battles screen: its format cards, left to right; a card = the block around one name with its CHOOSE)
  const names = [...document.querySelectorAll(FMT_CARD)].filter((x) => x.getClientRects().length);
  if (names.length) {
    const cards = names.map((nm) => {
      let card = nm;
      while (card.parentElement && card.parentElement.querySelectorAll(FMT_CARD).length === 1) card = card.parentElement;
      return card;
    }).sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    const r0 = cards[0].getBoundingClientRect();
    if (coverAt(cards[0], r0) === 'free') {
      return cards.map((card, i) => ({ n: i + 1, host: card, el: card.querySelector('[class*="ScrollingCardsComponentStyle-selectCard"]') || card }));
    }
    return null;
  }
  // (the Modes page: its cards in reading order)
  const modes = [...document.querySelectorAll(MODE_CARD)].filter((x) => x.getClientRects().length);
  if (modes.length) {
    const pos = (c) => c.getBoundingClientRect();
    modes.sort((a, b) => (Math.abs(pos(a).top - pos(b).top) > 20 ? pos(a).top - pos(b).top : pos(a).left - pos(b).left));
    if (coverAt(modes[0], pos(modes[0])) !== 'free') return null;
    return modes.map((card, i) => ({ n: i + 1, host: card, el: card }));
  }
  // (the main menu: the four tiles, then the favourite)
  const row = document.querySelector('[data-tk-playrow]');
  const block = document.querySelector(`.${MS}playButtonContainer`);
  if (!row || !block || row.style.visibility === 'hidden' || row.style.pointerEvents === 'none' || !row.getClientRects().length) return null;
  // The transparent Clan loader blocks input while Home is still visible.
  const cover = coverAt(block, block.getBoundingClientRect());
  if (cover !== 'free' && !(forLabels && cover === 'loading')) return null;
  const out = [];
  const order = ['quick', 'pro', 'modes', 'event'];
  for (const b of row.querySelectorAll(':scope > button[data-tk-tile]')) out.push({ n: order.indexOf(b.getAttribute('data-tk-tile')) + 1, host: b, el: b });
  const fav = document.querySelector('[data-tk-favgo]');
  if (fav && fav.getClientRects().length) out.push({ n: 5, host: fav, el: fav, inline: true });
  return out;
}
/** The number labels where they belong (listTick and right after page changes); gone elsewhere. */
function numKeyTick() {
  const t = numKeyTargets(true) || [];
  const keep = new Set(t.map((x) => x.host));
  for (const b of document.querySelectorAll('[data-tk-numkey]')) if (!keep.has(b.parentElement)) b.remove();
  for (const x of t) numBadge(x.host, x.n, !!x.inline, x.pos, !!x.on);
}
// (the game scales its labels with the window: the copied look is taken again)
window.addEventListener('resize', () => { hud._numLook = null; });

/*
 * The lobby footer's four buttons (news, chat, friends, clan) on the battle list too (0.2.9, his wish; setting
 * listFooter): copied from the main menu (look and place, kept in hud._foot whenever the main menu shows them) and shown
 * at the same spot on the battle list (next to the create button), as long as the list is up and nothing covers it. A
 * click runs the game's own item (patch listFooter: window.__tkFooter = its MenuItems, window.__tkFooterF their field
 * names): canShow / enabled checked, loadData first and onClick once loaded, as the footer itself does. The friends button
 * shows its key (friendsKey, F) as a label like the game's key labels, on the main menu too.
 */
const FOOT_CLS = ['newsButton', 'chatButton', 'friendButton', 'clanButton'];
// The game draws the button through a CSS mask. Its separate img is the pulsing notification dot.
function footMask(host) {
  for (const el of host.querySelectorAll('*')) {
    if (el.tagName === 'IMG' || el.hasAttribute('data-tk-fkey')) continue;
    const mask = getComputedStyle(el).maskImage;
    if (mask && mask !== 'none') return el;
  }
  return null;
}
/**
 * Measure the masked icon for both the strip and its key labels. Fall back to the older picture layout below.
 * label: for the key label: none while a picture of the button isn't there yet (his report 2026-12-12: "sometimes the visible hotkey is misplaced, especially while
 * downloading assets": the game gives a picture its address only once it has the file, until then the img counts as complete and is 0 wide, so the smallest child
 * was taken at once and the label sat at that; the same after 5 s of a slow download). Up to a minute, then as before.
 */
function footIcon(host, label = false) {
  const mask = footMask(host);
  if (mask && mask.getBoundingClientRect().width) return mask;
  const pic = host.querySelector('svg, img');
  if (pic && pic.getBoundingClientRect().width) return pic;
  const pics = [...host.querySelectorAll('svg, img')];
  if (!host._tkSeen) host._tkSeen = Date.now();
  if (label && pics.some((p) => p.tagName === 'IMG' && !(p.complete && p.naturalWidth)) && Date.now() - host._tkSeen < 60000) return null;
  // (a picture still loading (slow internet): none yet; the smallest child was another part of the button, the label sat
  // beside the ring, 0.2.14. Only an img that hasn't loaded: a picture that is just never drawn (a hidden badge) made the
  // battle list's strip wait for ever)
  // (at most 5 s: an img that never loads)
  if (!host._tkSeen) host._tkSeen = Date.now();
  if (pics.some((p) => p.tagName === 'IMG' && !p.complete) && Date.now() - host._tkSeen < 5000) return null;
  let best = null, area = Infinity;
  for (const el of host.querySelectorAll('*')) {
    if (el.hasAttribute('data-tk-fkey') || el.textContent.trim()) continue; // (not a key label like the create button's "C")
    const r = el.getBoundingClientRect();
    if (r.width > 4 && r.height > 4 && r.width * r.height < area) { best = el; area = r.width * r.height; }
  }
  return best || host;
}
function keyBadge(host, text, attr) {
  let b = host.querySelector(`:scope > [${attr}]`);
  const L = text && numKeyLook();
  if (!L) { if (b) b.remove(); return; }
  if (!b) {
    b = document.createElement('span');
    b.setAttribute(attr, '');
    b.style.position = 'absolute'; // keep the new label out of layout while measuring the icon
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.append(b);
  }
  if (b.textContent !== text) b.textContent = text;
  // (at the icon's top right corner, overlapping it a little: the button's box is wider than its icon; a scaled
  // copy measures in screen px, the label sits in its own px)
  const icon = footIcon(host, true);
  // (a picture that comes: placed at once, not at the next tick a second later)
  for (const img of host.querySelectorAll('img')) if (!img._tkBadge) { img._tkBadge = true; img.addEventListener('load', () => { try { keyBadge(host, text, attr); } catch (e) { /* the tick does it */ } }); }
  if (!icon) { b.remove(); return; } // (back once its picture is drawn)
  const hr = host.getBoundingClientRect(), ir = icon.getBoundingClientRect();
  const k = host.offsetWidth ? hr.width / host.offsetWidth : 1;
  // (just right of the icon, not over it; raised half its height)
  // (the friends icon is a ring of dots: the label at one of its dots, at 45 degrees on the
  // ring's outer edge; ir = the icon's box, so the point is its centre + half its size times cos/sin 45)
  const cx = ir.left + ir.width / 2, cy = ir.top + ir.height / 2;
  // (0.2.9, his pick: the label's TOP left corner diagonally off the ring's BOTTOM right dot (45 degrees down right on its
  // outer edge); +2 px each way so its rounded corner doesn't sit on the dot)
  const left = Math.round((cx + ir.width * 0.354 - hr.left) / k + 2), top = Math.round((cy + ir.height * 0.354 - hr.top) / k + 2);
  const css = `position:absolute;left:${left}px;top:${top}px;z-index:3;display:flex;align-items:center;justify-content:center;`
    + `box-sizing:border-box;pointer-events:none;height:${L.h}px;min-width:${L.h}px;padding:0 ${Math.round(L.h * 0.25)}px;background:${L.bg};color:${L.color};`
    + `border-radius:${L.radius};font-family:${L.font};font-weight:${L.weight};font-size:${L.fs.toFixed(1)}px;line-height:1;text-shadow:none;letter-spacing:0`;
  if (b._css !== css) { b._css = css; b.style.cssText = css; }
}
/*
 * Round trips from the battle list's copies (0.2.9): the news window belongs to the main menu screen (from the battle list
 * its switch only showed the next time in the lobby): the copy goes to the main menu (the lobby's back step), opens it
 * there, and once it's closed again the battle list comes back. The clan page is a screen of its own whose back goes to
 * the main menu: arriving there from it, the battle list comes back. hud._footRet = { kind, at, phase, seen }; footerTick
 * runs it; given up after 10 min or in a battle.
 */
function footFromList(i) {
  const nav = window.__tkNav, store = lobbyStore();
  if (i === 0 && nav && store) {
    hud._footRet = { kind: 'news', at: Date.now(), phase: 'toMenu' };
    try { store.cas(nav.back()); } catch (e) { hud.warn('news from the battle list', e); hud._footRet = null; footRun(i); }
    return;
  }
  if (i !== 3) return footRun(i);
  const visit = hud._footRet = { kind: 'clan', at: Date.now(), phase: 'away' };
  footRun(i, () => hud._footRet === visit && lobbyStore() === store && gameScreen(store) === 'Lobby.Battles.List');
  clanWatch();
}
/*
 * Clan trip from the battle list, back without the main menu (found 0.2.9 with a log of the game's screen state): on the
 * list the game is on "Lobby.Battles.List" (history [Lobby.Home]), the clan page "Lobby.Clans.Info" (history [Home,
 * Battles.List]); its back goes to Battles.List, whose list data was dropped meanwhile, so that screen steps back once
 * more, to "Lobby.Home" (history empty). Watched in the store every frame (not the page): the moment it's Lobby.Home
 * after a clan screen, the battle list opens (nav.list), before the main menu is drawn. Somewhere else (garage ...):
 * left alone.
 */
function gameScreen(store) {
  const cur = screenNow(store);
  return cur ? screenName(cur) : '';
}
/**
 * A game screen's name: the last text its constructor sets (its parents' names before it). Read there, not through the
 * game's getter: that one's minified name (m) changes with a game update, and every use here would have gone quiet (0.3.0).
 */
function screenName(v) {
  const s = v && typeof v === 'object' ? Object.values(v).filter((x) => typeof x === 'string').pop() : '';
  return s && /^[A-Z]\w*(\.\w+)*$/.test(s) ? s : '';
}
/** The game's current screen itself, or null. */
function screenNow(store) {
  try {
    const f = store && store.bas_1;
    if (!f) return null;
    if (!hud._scrKey || !f[hud._scrKey] || !String(f[hud._scrKey]).startsWith('Screen(current=')) {
      hud._scrKey = Object.keys(f).find((k) => f[k] && typeof f[k] === 'object' && String(f[k]).startsWith('Screen(current=')) || null;
    }
    const scr = hud._scrKey && f[hud._scrKey];
    return (scr && Object.values(scr).find(screenName)) || null;
  } catch (e) { return null; }
}
