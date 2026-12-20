/** The game store with the lobby's battle list in it (from patch gameStore, else the battle HUD's). */
function lobbyStore() {
  const nav = window.__tkNav;
  if (!nav) return null;
  const first = hud._store;
  try { if (first?.bas_1) { nav.loaded(first); return first; } } catch (e) { /* check the other stores */ }
  for (const s of hud._stores) {
    if (s === first) continue;
    try { if (s && s.bas_1) { nav.loaded(s); return s; } } catch (e) { /* not that one */ }
  }
  return null;
}
/*
 * Test mode (source only: main answers true only with env TK_TEST=1 and not installed): helpers for the live tests
 * (tests/live, Playwright). The page itself has __tkHud / __tkNav; this adds what only the preload / main can do.
 */
(() => {
  let on = false;
  try { on = ipcRenderer.sendSync('tk:test-mode') === true; } catch (e) { on = false; }
  if (!on) return;
  window.__tkTest = {
    patchReport: () => ipcRenderer.invoke('tk:patch-report'),
    perf: () => perfReport(),
    accounts: () => ipcRenderer.invoke('tk:acc-list'),
    openAccount: (key) => ipcRenderer.invoke('tk:acc-open', key, gamePrefs()),
    settings: () => JSON.parse(JSON.stringify(settings)),
    store: () => lobbyStore(),
    screen: () => { const s = lobbyStore(); return s ? gameScreen(s) : null; },
    me: () => accNow(),
    inBattle: () => accInBattle(),
    friendSeen: () => [...friendSeen],
    hex: (v) => longHex(v),
    profList: () => ipcRenderer.invoke('tk:prof-list'),
    // (the live profile tests: the page's game settings; a switch the way the box makes it (the page starts again); the
    // calls their clean-up needs (an export only as a look: the clipboard stays))
    gamePrefs: () => gamePrefs(),
    profSelect: (id) => pmSelect(document.createElement('div'), id),
    profCall: (ch, ...a) => (/^tk:prof-(list|delete|main|order|parts)$/.test(ch) ? ipcRenderer.invoke(ch, ...a)
      : ch === 'tk:prof-export' ? ipcRenderer.invoke(ch, a[0], a[1], true) : Promise.resolve(null)),
    history: () => ipcRenderer.invoke('tk:history-get'),
    tweakKeys: () => TWEAK_KEYS.map((k) => k.id),
    f11Cell: () => accFullscreenCell(),
    // (the numbers the number keys reach right now: the labels can stay a moment after the screen changed)
    numKeys: () => (numKeyTargets() || []).map((x) => x.n),
    // (an item's picture path as the client builds it: paint cards are found by it)
    itemPicPath: (cat, name) => { const i = (garageData() || []).find((x) => x.category === cat && String(x.name).trim() === name); const u = i && itemPic(i); return u ? new URL(u).pathname : null; },
    // (the main menu is up and nothing of the game lies over it: an ad / news box at the start, Esc closes those)
    menuFree: () => {
      const play = document.querySelector(`.${MS}playButtonContainer`);
      if (!play || !play.getClientRects().length) return 'no main menu';
      const c = coverAt(play, play.getBoundingClientRect());
      return c === 'free' ? 'ok' : c;
    },
    // (why the friends key would do nothing now: 'ok' or the first reason)
    friendsKeyWhy: () => {
      if (keyWait || panel || editLayer) return 'a client window / key wait is open';
      const a = document.activeElement;
      if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return `typing in ${a.tagName}.${a.className}`;
      if (hud._histOpen || hud._accOpen || document.querySelector('[data-tk-presets]')) return 'history / switcher / presets open';
      const play = document.querySelector(`.${MS}playButtonContainer`);
      if (!play || !play.getClientRects().length) return 'no main menu';
      const c = coverAt(play, play.getBoundingClientRect());
      return c === 'free' ? 'ok' : `main menu ${c}`;
    },
    log: (s) => ipcRenderer.send('tk:log', `TEST ${s}`),
    // battle presets: the list put back after the checks, the creation screen read, the create button's place, and
    // presetCreate held back (never a real battle from a test: what it would send is recorded instead)
    // (written at once: a run that ends right after putting yours back lost the 250 ms save, the test preset came back)
    setPresets: (list) => { settings.battlePresets = list; save(); saveNow(); if (document.querySelector('[data-tk-presets]')) renderPresets(); },
    presetSnap: () => presetSnap(),
    createRect: () => { const c = createButtonCell(); if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; },
    holdCreate: (on) => { hud._testCreates = on ? [] : null; },
    creates: () => JSON.parse(JSON.stringify(hud._testCreates || [])),
    // the battle checks (tests/live/checks/battle.js, a private battle with nobody else in it): what the client knows there, settings
    // for the run (put back after), the match history without the test's battles, a way out
    battle: () => ({ hidden: !!hud._allHidden, list: !!hud._blOn, pause: pauseMenuUp(), edit: !!editLayer, boxes: [...boxes.keys()], afk: afkLeft(),
      flip: !!(window.__tkTeamFlip && window.__tkTeamFlip()), dist: hud._my ? hud._my.dist : null }),
    snap: () => { const nav = window.__tkNav, s = lobbyStore(); return nav && s && nav.inBattle(s) ? JSON.parse(JSON.stringify(nav.matchSnap(s))) : null; },
    // (an endless loop of the client's own: an observer answering its own change; off = over)
    loop: (off) => {
      document.querySelectorAll('[data-tk-looptest]').forEach((x) => x.remove());
      if (off) return;
      const el = document.createElement('div');
      el.setAttribute('data-tk-looptest', '');
      document.body.append(el);
      const loopTest = () => { if (el.isConnected) el.replaceChildren(document.createElement('i')); };
      new MutationObserver(loopTest).observe(el, { childList: true });
      loopTest();
    },
    setSome: (o) => { Object.assign(settings, JSON.parse(JSON.stringify(o))); applyCss(); save(); saveNow(); },
    historySet: async (list) => {
      const now = await ipcRenderer.invoke('tk:history-get'), keep = new Set(list.map((x) => x.key));
      const gone = now.filter((x) => !keep.has(x.key)).map((x) => x.key), there = new Set(now.map((x) => x.key));
      if (gone.length) await ipcRenderer.invoke('tk:history-delete', gone);
      for (const x of list) if (!there.has(x.key)) ipcRenderer.send('tk:history-put', x);
      hud._hist = await ipcRenderer.invoke('tk:history-get');
      return hud._hist.length;
    },
    leave: () => blLeaveNow('test'),
    presetsClose: () => { closePresets(); document.querySelectorAll('[data-tk-presetname]').forEach((x) => x.remove()); },
  };
})();
/** Friends' ids (hex) seen in a friends list (or Invite friends) this page load: patch friendsLive keeps them subscribed. */
const friendSeen = new Set();
function friendLines(boxes, byHex, stale) {
  const orphaned = new Set(document.querySelectorAll('[data-tk-fb]'));
  const positions = [];
  for (const box of boxes) {
    const row = box.closest('[id]');
    const id = row?.id.toLowerCase();
    if (id && !hud._accBusy) friendSeen.add(id);
    const b = id && byHex?.get(id);
    if (box.style.transform) box.style.transform = ''; // (0.1.56 moved the box; not any more)
    friendFormat(box, stale ? null : b);
    let line = row && row.querySelector(':scope > [data-tk-fb]');
    if (!b) continue;
    orphaned.delete(line);
    if (!line) {
      // one line at the bottom right (ONLINE at the top right, where the game has it)
      line = document.createElement('div');
      line.setAttribute('data-tk-fb', '');
      line.style.cssText = 'position:absolute;z-index:1;white-space:nowrap;overflow:hidden;'
        + 'text-overflow:ellipsis;max-width:55%;font-size:.875em;font-weight:400;line-height:1.2;text-align:right;color:rgba(255,255,255,.62);'
        + 'cursor:pointer;pointer-events:auto';
      line.addEventListener('mouseenter', () => { line.style.color = '#fff'; });
      line.addEventListener('mouseleave', () => { line.style.color = 'rgba(255,255,255,.62)'; });
      // not the row's own click (that opens the menu)
      for (const t of ['pointerdown', 'mousedown', 'mouseup', 'click']) line.addEventListener(t, (e) => e.stopPropagation());
      line.addEventListener('click', (e) => {
        e.preventDefault();
        const nav = window.__tkNav, store = lobbyStore(), shown = line._b;
        if (!shown || !store || !nav.loaded(store) || settings.friendBattles === false || hud._accBusy) return;
        // A row can have been recycled or the player may have changed battles since it was painted.
        const live = nav.battleOf(store, shown.user);
        if (live && longHex(shown.user) === row.id.toLowerCase() && longHex(live.battle) === longHex(shown.battle)) goToBattle(store, live);
        else friendPanelTick();
      });
      if (getComputedStyle(row).position === 'static') row.style.position = 'relative';
      row.append(line);
    }
    line._b = stale ? null : b;
    // "Zone CTF – 4:5": the map (never the battle's own name), the score in the game's order (left team : right team),
    // their team's in white; without teams: their points : the best other's. A private battle (0.2.22, his wish): a lock
    // before the map (its type under ONLINE: friendFormat)
    // the mode right after the map ("Sandbox CTF"): short names as players say them (MODE_SHORT)
    const mode = modeShort(b.mode);
    const key = `${stale}|${b.priv}|${b.map}|${mode}|${b.teams}|${b.a}|${b.b}|${b.side}|${b.mine}|${b.other}`;
    if (line._key !== key) {
      line._key = key;
      line.style.pointerEvents = stale ? 'none' : 'auto';
      line.style.opacity = stale ? '.75' : '';
      line.textContent = '';
      const grey = 'rgba(255,255,255,.62)';
      // (the map and mode in normal weight, the score bold)
      const sc = (v, color) => { const s = document.createElement('span'); s.textContent = String(v); s.style.color = color; s.style.fontWeight = '700'; return s; };
      const [l, r] = b.teams
        ? [sc(b.a, b.side === 'TEAM_A' ? '#fff' : grey), sc(b.b, b.side === 'TEAM_B' ? '#fff' : grey)]
        : [sc(b.mine, '#fff'), sc(b.other, grey)];
      if (b.priv) {
        const k = document.createElement('i');
        k.innerHTML = INV_LOCK;
        k.style.cssText = 'display:inline-block;width:.95em;height:.95em;margin-right:.3em;vertical-align:-.1em';
        k.firstChild.style.cssText = 'display:block;width:100%;height:100%';
        line.append(k);
      }
      const place = `${b.map || 'Battle'}${mode ? ` ${mode}` : ''}`;
      if (stale) line.append('Last seen · ' + place);
      else line.append(place + ' – ', l, sc(':', grey), r);
    }
    positions.push({ row, box, line });
  }
  for (const line of orphaned) line.remove();
  // Measure after all row content is in place. Don't force layout on each
  // individual score change by mixing geometry reads with position writes.
  for (const item of positions) {
    const { row, box } = item;
    const rr = row.getBoundingClientRect(), br = box.getBoundingClientRect();
    const on = box.firstElementChild ? box.firstElementChild.getBoundingClientRect() : br;
    item.right = `${Math.max(0, Math.round(rr.right - br.right))}px`;
    item.bottom = `${Math.max(4, Math.round(on.top - rr.top))}px`;
  }
  for (const { line, right, bottom } of positions) {
    if (line.style.right !== right) line.style.right = right;
    if (line.style.bottom !== bottom) line.style.bottom = bottom;
    if (line.style.top) { line.style.top = ''; line.style.transform = ''; }
  }
}

/**
 * Spinner on the pause menu's "Battle list" item (found by its text). Returns false when
 * the item isn't on screen.
 */
function pauseItemSpinner(on) {
  if (!on) { document.querySelectorAll('[data-tk-blspin]').forEach((e) => e.remove()); return true; }
  if (!document.getElementById('tk-blspin-style')) {
    const st = document.createElement('style');
    st.id = 'tk-blspin-style';
    st.textContent = '@keyframes tkBlSpin{to{transform:rotate(360deg)}}'
      + '[data-tk-blspin]{display:inline-block;flex:none;width:.9em;height:.9em;margin-left:.6em;vertical-align:-.1em;box-sizing:border-box;'
      + 'border:.16em solid rgba(255,255,255,.25);border-top-color:#fff;border-radius:50%;animation:tkBlSpin .8s linear infinite;pointer-events:none}';
    document.head.append(st);
  }
  const label = (hud.battleListLabel() || '').trim().toLowerCase();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeValue.trim().toLowerCase() !== label) continue;
    const el = n.parentElement;
    if (!el || el.closest('#tk-hud-ui') || !el.getClientRects().length) continue;
    if (!el.querySelector('[data-tk-blspin]')) { const sp = document.createElement('span'); sp.setAttribute('data-tk-blspin', ''); el.append(sp); }
    return true;
  }
  return false;
}

/** A short notice in the middle of the screen (outside battles, where battle messages don't show). */
function toast(text, ms) {
  ensureHost();
  let t = root.querySelector('.tk-bltoast');
  if (!t) { t = h('div', { class: 'tk-bltoast' }); root.append(t); }
  t.textContent = text;
  // (a quick fade in and out, 0.15 s; a new text while one shows just takes its place)
  clearTimeout(hud._toastTimer);
  clearTimeout(hud._toastGone);
  requestAnimationFrame(() => requestAnimationFrame(() => t.classList.add('on')));
  hud._toastTimer = setTimeout(() => {
    t.classList.remove('on');
    hud._toastGone = setTimeout(() => t.remove(), 160);
  }, ms || 4000);
}

