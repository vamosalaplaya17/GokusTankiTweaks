// ================================================================= 4. HUD runtime

// The game's own radar values (also re-read from the patched code).
const RADAR_DEFAULTS = {
  centered: { x: 300, y: -20, size: 120 }, // anchor bottom-center
  normal: { x: 24, y: 100, size: 150 },    // anchor top-left
};

/*
 * Pinning: a moved element remembers which part of the screen it belongs to
 * (left/center/right, top/middle/bottom – by thirds) and the window size it
 * was placed at. When the window size changes (fullscreen on/off), it keeps
 * its distance to that edge or center instead of drifting.
 */
const pinOf = (c, size) => (c < size / 3 ? 0 : c > (2 * size) / 3 ? 1 : 0.5);

/*
 * Live shift (canvas px) of a canvas element for the current screen.
 * piv = where the game's anchor is now (x, y), the screen size (W, H) and
 * the game's HUD scale (S, it shrinks with narrow windows).
 * Keeps the element at the same spot relative to its pinned screen point,
 * with the distance scaled like the rest of the HUD:
 *   shift = (pin - anchor) + k * (shift0 + anchor0 - pin0),  k = S / S0
 */
function canvasShift(l, piv) {
  const tx = l.tx || 0;
  const ty = l.ty || 0;
  if (!l.W || !piv || !piv.W) return { x: tx, y: ty };
  const k = l.S0 > 0 && piv.S > 0 ? piv.S / l.S0 : 1;
  const px = l.px ?? 0;
  const py = l.py ?? 0;
  const x = px * piv.W - piv.x + k * (tx + l.qx - px * l.W);
  const y = py * piv.H - piv.y + k * (ty + l.qy - py * l.H);
  return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 }; // (a share code with parts missing: at its own place)
}

/** Root font size of the page: the game's HTML HUD is sized in rem, which shrinks with narrow windows. */
let remCache = 0;
function remPx() {
  if (!remCache) remCache = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return remCache;
}

/** view(), but cheap enough to call many times per frame. */
let viewCache = null;
let viewCacheAt = 0;
function viewFast() {
  const now = performance.now();
  if (!viewCache || now - viewCacheAt > 250) { viewCache = view(); viewCacheAt = now; }
  return viewCache;
}

/** Where a pin is stored (radar keeps it in its own values). */
function pinStore(id) {
  return id === 'radar' ? prof().radar : prof().layout[id];
}

/*
 * Followers (chat history -> chat box). When the chat box is pinned, the
 * history keeps its offset to the chat box's pinned screen point, scaled
 * with the HUD; otherwise it simply moves by as much as the chat box moved.
 * def = where the game would draw the history right now (canvas px), S = its scale.
 */
function followTarget(id, def, S) {
  const cl = prof().layout[byId[id].follows];
  if (cl && cl.W && !(cl.fol && cl.fol[id]) && settings.custom && innerWidth === cl.W && innerHeight === cl.H) {
    pinFollowers(byId[id].follows, cl); // chat box was pinned before the history was ever drawn
    if (cl.fol && cl.fol[id]) save();
  }
  const ref = cl && cl.W && cl.fol && cl.fol[id];
  const vw = viewFast();
  if (!ref || !vw || ref.yb === undefined) return followShift(id);
  // spacing scales like the chat box (rem), so the two stay lined up;
  // the history's bottom-left corner is what sticks
  const k = cl.R0 ? remPx() / cl.R0 : 1;
  const ex = (cl.px * innerWidth - vw.ox) / vw.kx;
  const ey = (cl.py * innerHeight - vw.oy) / vw.ky;
  return { x: ex + k * (ref.x - ref.ex) - def.x, y: ey + k * (ref.yb - ref.ey) - def.h - def.y };
}

/** Remember where the followers of a just-pinned element are, relative to its pin. */
function pinFollowers(id, l) {
  const vw = viewFast();
  for (const el of ELEMENTS) {
    if (followOf(el.id) !== id) continue;
    const d = hud._fdef[el.id];
    if (!d || !vw) continue;
    const sh = followShift(el.id); // = where it is now, moved along with the chat box
    l.fol = { ...(l.fol || {}), [el.id]: {
      x: round2(d.x + sh.x), yb: round2(d.y + d.h + sh.y),
      ex: round2((l.px * l.W - vw.ox) / vw.kx), ey: round2((l.py * l.H - vw.oy) / vw.ky),
    } };
  }
}

/** What an element follows now. The chat history can be detached from the chat box in the HUD editor (0.2.23, his wish;
 * layout.chatHistory.free): then it has a place of its own like the score box (tx / ty, pinned to the window). */
function followOf(id) {
  const el = byId[id];
  if (!el || !el.follows) return null;
  if (id === 'chatHistory') { const l = prof().layout.chatHistory; if (l && l.free) return null; }
  return el.follows;
}
/** A canvas element placed by tx / ty (SHIFTED), the detached chat history too. */
function shiftedNow(id) { return SHIFTED.includes(id) || (id === 'chatHistory' && !!byId[id] && !followOf(id)); }

/** Shift of an element that follows an HTML element: as much as that element moved (canvas px). */
function followShift(id) {
  const target = byId[id].follows;
  const c = htmlLayout(target);
  const vw = viewFast();
  if (!c || !vw) return { x: 0, y: 0 };
  const cl = prof().layout[target] || {};
  const k = cl.R0 ? remPx() / cl.R0 : 1;
  // stick to the top-left corner of the chat box (it scales around its center)
  const dx = c.dx + ((1 - c.s) * (cl.w0 || 0) * k) / 2;
  const dy = c.dy + ((1 - c.s) * (cl.h0 || 0) * k) / 2;
  return { x: dx / vw.kx, y: dy / vw.ky };
}

/** A bare rectangle with the game's setter/getter names. */
function makeRect(n) {
  const r = { x: 0, y: 0, w: 0, h: 0 };
  r[n.setX] = (v) => { r.x = v; }; r[n.setY] = (v) => { r.y = v; };
  if (n.setW) r[n.setW] = (v) => { r.w = v; };
  if (n.setH) r[n.setH] = (v) => { r.h = v; };
  r[n.x] = () => r.x; r[n.y] = () => r.y; r[n.w] = () => r.w; r[n.h] = () => r.h;
  return r;
}

/*
 * Key guard (0.2.18, his find: with the account switcher open, the battle list's Shift keys still joined the battle
 * behind it): registered before every other key listener of the client and the game, so it can keep a key from all of
 * them. While the switcher is open its own keys go to it (hud._accNav: Esc, Ctrl+F, arrows, Enter), every other key is
 * kept away (typing into its search field still works: that's the browser's own doing); F-keys pass (the menu /
 * Spotify keys are main.js's anyway).
 */
// (Esc closing a client window in fullscreen: the keyboard lock stays until the key is let go (escHold); before the guard, which keeps Esc)
window.addEventListener('keydown', (e) => {
  try { if (e.key === 'Escape' && !e.repeat && hud._escLock && escWindow()) escHold(); } catch (err) { /* the key goes on as usual */ }
}, true);
for (const type of ['keydown', 'keyup']) {
  window.addEventListener(type, (e) => {
    try {
      // (F-keys and the switcher's own open / close key pass: its handler closes it)
      if (!hud._accOpen || /^F\d+$/.test(e.key) || wheelKeyIs(e, ownKey('accountsKey', ACCOUNTS_KEY))) return;
      if (type === 'keydown' && hud._accNav) hud._accNav(e);
      // (Shift belongs to the switcher's own rows: Shift + click = open in a new window, the row's text shows it)
      if (e.key === 'Shift' && accShiftRow) accShiftText(type === 'keydown');
      e.stopImmediatePropagation();
    } catch (err) { /* the key goes on as usual */ }
  }, true);
}

ipcRenderer.on('tk:replay-front', (_e, on) => { hud._replayFront = on; });
const hud = {
  // Only the 3D hangar on Home competes with the replay here. Never cap
  // a battle, including a battle with the lobby still mounted underneath.
  lobbyFps(fps) {
    if (!hud._replayFront || fps <= 30 || accInBattle()) return fps;
    return gameScreen(lobbyStore()) === 'Lobby.Home' ? 30 : fps;
  },
  inviteReply(player, response) { return invReplyDuplicate(player, response, invAccount() || hud._profKey || ''); },
  inviteReceived(ib, name, receiver, readName) { invRemember(ib, name, receiver, readName).catch(e => hud.warn('invitation history', e)); },
  inviteMissing() { invMissing(); },
  scale: 1,          // the game's UI scale (learned from the patched setter)
  scaleKnown: false,
  mode: null,        // 'centered' | 'normal' – which radar layout the game used last

  /** Called by the patched game code whenever it lays out the radar. */
  radar(mode, key, def) {
    hud.mode = mode;
    if (RADAR_DEFAULTS[mode]) RADAR_DEFAULTS[mode][key] = def;
    // The replay anchor handles visibility each frame. Baking a hidden Y
    // into the initial layout would keep it offscreen after switching it on.
    if (key === 'y' && !hud.radarAt && hidLaid('radar')) return 100000;
    const v = settings.custom && mode === baseOf() ? cur().radar : null;
    if (!v) return def;
    const p = v.qx !== undefined ? v : radarPinned(mode, v); // with a pinned anchor the game keeps the values as saved
    return typeof p[key] === 'number' ? p[key] : def;
  },

  /**
   * Called with each of the game's three supply-bar anchor objects
   * (x, y as fractions of the screen). We turn their "y" into a live value:
   * 1 = bottom edge (game default), 3 = two screens below = hidden.
   */
  supplyAnchor(obj) {
    try {
      const keys = Object.keys(obj); // constructor order: scaling, x, y
      if (keys.length < 3) return obj;
      const yKey = keys[2];
      let original = obj[yKey];
      Object.defineProperty(obj, yKey, {
        get: () => (hidLaid('supplies') && !hud._supHooked ? 3 : original),
        set: (v) => { original = v; },
        enumerable: true,
        configurable: true,
      });
    } catch (err) {
      console.warn('[hud] supply anchor hook failed', err);
    }
    return obj;
  },

  /**
   * Called by the patched game code right after it creates a HUD object that
   * we can hide (own bars, nicknames, teammates' HP bars). We wrap the
   * object's own "set visible" method: while the toggle is off it always
   * passes `false`; otherwise it passes the game's own value through.
   * So this can hide things, but never show what the game hides.
   */
  _visible: {},                // id -> Set of { ref: WeakRef(obj), orig, state }
  hookVisible(obj, method, id) {
    try {
      const orig = obj && obj[method];
      if (typeof orig !== 'function') return obj;
      const state = { want: true }; // what the game last asked for (visible until told otherwise)
      obj[method] = function (v) {
        state.want = !!v;
        return orig.call(this, hidNow(id) ? false : v);
      };
      const set = (hud._visible[id] = hud._visible[id] || new Set());
      set.add({ ref: new WeakRef(obj), orig, state });
      if (set.size % 200 === 0) for (const x of set) if (!x.ref.deref()) set.delete(x); // (a new one per tank and spawn: the gone ones)
      if (hidNow(id)) orig.call(obj, false);
    } catch (err) {
      console.warn('[hud] could not hook', id, err);
    }
    return obj;
  },

  /** Patches titleAll, hideNumbers, hideStatus, hideEmotes, hidePointers, hidePoints, hideReticle: the HUD hidden with its key = nothing drawn over the battle either. */
  titlesOff() { return !!hud._allHidden; },

  /** Re-applies a visibility toggle to every object of that kind, immediately. */
  applyVisibility(id) {
    const set = hud._visible[id];
    if (!set) return;
    for (const entry of set) {
      const obj = entry.ref.deref();
      if (!obj) { set.delete(entry); continue; } // the game has thrown it away
      try { entry.orig.call(obj, hidNow(id) ? false : entry.state.want); } catch {}
    }
  },

  /**
   * Called by the patched game code when it creates its battle settings.
   * Turns "isCenteredLayout" into a live value: the preset's layout while the
   * custom interface is on, otherwise your own game setting.
   * (While custom is on, the game would also save the preset's value as your
   * setting if you change another battle setting.)
   */
  centeredSetting(obj, key, value) {
    let original = value;
    try {
      Object.defineProperty(obj, key, {
        get: () => (settings.custom ? baseOf() === 'centered' : original),
        set: (v) => { original = v; },
        enumerable: true,
        configurable: true,
      });
    } catch {
      obj[key] = value;
    }
    return value;
  },

  /**
   * Called with the team score panel's anchor object (scaling, x, y). All
   * parts of the panel are laid out through that scaling object, so we swap it
   * for a wrapped copy that (1) multiplies the UI scale by your size factor and
   * (2) shifts every laid-out rectangle by your offset – the whole panel moves
   * and resizes as one piece, pixel for pixel, at any UI scale.
   */
  anchorHook(ob, id, names) {
    try {
      const keys = Object.keys(ob); // constructor order: scaling, x, y
      const base = ob[keys[0]];
      if (base && typeof base === 'object' && names) ob[keys[0]] = hud.scalingHook(base, id, names);
    } catch (err) {
      console.warn('[hud] anchor hook failed', id, err);
    }
    return ob;
  },

  /**
   * Wraps one of the game's scaling objects (what turns an element's layout
   * into screen pixels). Everything laid out through it can then be resized
   * (size factor) and shifted (pinned position) live, every frame.
   * owner: the element itself, to report its on-screen box to the editor.
   */
  scalingHook(base, id, names, owner) {
    if (!base || typeof base !== 'object' || !names) return base;
    const unionParts = byId[id] && byId[id].union ? (hud._parts[id] = hud._parts[id] || new Map()) : null;
    if (id === 'supplies') hud._supHooked = true;
    if (owner) hud._owners[id] = { owner, names };
    hud._names = names;
    const L = id === 'radar'
      ? () => { const v = prof().radar; return v && v.qx !== undefined ? v : {}; }
      : () => prof().layout[id] || {};
    try {
      const proxy = new Proxy(base, {
        get(target, key, receiver) {
          if (key === names.scale) {
            const v = target[key];
            // (the chat history follows the chat box at its own size: the text size of the chat settings, 0.2.22)
            const f = id === 'chatHistory' ? hud.chatSize() : followOf(id) ? 1 : L().s;
            return typeof v === 'number' && f > 0 ? v * f : v;
          }
          if (key !== names.layout) return Reflect.get(target, key);
          return function (t, n, out) {
            const r = target[names.layout].call(receiver, t, n, out);
            try {
              let sh;
              if (followOf(id)) {
                // where the game would draw it (the whole element, not this part)
                const d = makeRect(names);
                target[names.layout].call(receiver, t, owner || n, d);
                hud._fdef[id] = { x: d.x, y: d.y, h: d.h, S: target[names.scale], rows: id === 'chatHistory' ? hud.chatRows() : 0 };
                sh = followTarget(id, d, target[names.scale]);
                // (the chat history locked to the chat box away from the game's place: its offset, 0.2.23)
                const fl = L();
                if (id === 'chatHistory' && (fl.ox || fl.oy)) {
                  const k = fl.oR ? remPx() / fl.oR : 1;
                  sh = { x: sh.x + k * (fl.ox || 0), y: sh.y + k * (fl.oy || 0) };
                }
              } else {
                // the point everything scales around = where it lands at scale 0
                const q = makeRect(names);
                target[names.layout].call({ [names.scale]: 0 }, t, n, q);
                const piv = { x: q.x, y: q.y, W: t[names.w](), H: t[names.h](), S: target[names.scale] };
                hud._pivot[id] = piv;
                if (id === 'chatHistory') {
                  // (detached: its lines' height for the editor's top handle, as when it follows)
                  const d = makeRect(names);
                  target[names.layout].call(receiver, t, owner || n, d);
                  hud._fdef[id] = { x: d.x, y: d.y, h: d.h, S: target[names.scale], rows: hud.chatRows() };
                }
                if (id === 'radar') adoptRadarPin();
                const l = L();
                if (l.W && l.S0 === undefined && piv.S > 0) { const st = pinStore(id); if (st) { st.S0 = piv.S; save(); } }
                sh = canvasShift(l, piv);
              }
              const dy = hidLaid(id) ? 100000 : sh.y; // far below = hidden
              if (id === 'chatHistory' && (!owner || n === owner)) hud._chatShift = [sh.x || 0, dy || 0];
              if (sh.x) out[names.setX](out[names.x]() + sh.x);
              if (dy) out[names.setY](out[names.y]() + dy);
              if (owner && n === owner) {
                hud._laid[id] = { x: out[names.x](), y: out[names.y](), w: out[names.w](), h: out[names.h](), at: performance.now() };
              } else if (unionParts) {
                // elements made of several parts: remember each part, the box is their union
                unionParts.set(n, { x: out[names.x](), y: out[names.y](), w: out[names.w](), h: out[names.h](), at: performance.now() });
              }
            } catch {}
            return r;
          };
        },
      });
      hud._proxyIds.set(proxy, id);
      return proxy;
    } catch (err) {
      console.warn('[hud] scaling hook failed', id, err);
      return base;
    }
  },

  /*
   * An element drawn inside a rectangle the game computes from the screen size (the kill feed: patch killFeed).
   * Wraps that function: the rectangle shifted by the editor's offset (pinned like score / fund, no size), reported as
   * the element's box. k = the rectangle's field names { x, y, w, h }. A copy is shifted (the game may keep its own).
   */
  areaHook(f, id, k) {
    if (typeof f !== 'function' || !k) return f;
    return function (...args) {
      const r = f.apply(this, args);
      try {
        if (!r || typeof r[k.x] !== 'number' || typeof r[k.y] !== 'number') return r;
        const vw = viewFast();
        const piv = { x: r[k.x], y: r[k.y], W: vw ? vw.W : 0, H: vw ? vw.H : 0, S: 1 };
        hud._pivot[id] = piv;
        const sh = canvasShift(prof().layout[id] || {}, piv);
        let out = r;
        if (sh.x || sh.y) {
          out = Object.assign(Object.create(Object.getPrototypeOf(r)), r);
          out[k.x] = r[k.x] + sh.x;
          out[k.y] = r[k.y] + sh.y;
        }
        hud._laid[id] = { x: out[k.x], y: out[k.y], w: out[k.w], h: out[k.h], at: performance.now() };
        adoptCanvasPin(id);
        return out;
      } catch (e) { return r; }
    };
  },

  /** Where an element is really drawn: run the game's own placement for it. */
  drawn(id, node, viewRect, names) {
    try {
      const o = makeRect(names);
      node[names.place](viewRect, o);
      hud._laid[id] = { x: o.x, y: o.y, w: o.w, h: o.h, at: performance.now() };
      adoptCanvasPin(id);
    } catch {}
  },
  /** Patch chatEmotes: the chat lines' shift this frame (0 = x, 1 = y), for the emote pictures drawn apart from them. */
  // (y: + CHAT_EMOTE_DY units: the game draws the picture above its line's middle; his find, 0.2.23)
  emoteShift(i, u) { const s = hud._chatShift; return ((s && s[i]) || 0) + (i === 1 && u > 0 ? CHAT_EMOTE_DY * u : 0); },
  // (the chat history's name icons (rank ...): CHAT_ICON_DY units, onto the text's middle)
  chatIconDy(u) { return u > 0 ? CHAT_ICON_DY * u : 0; },
  /** Patch legacyTeams: the switch Legacy Team Colors (the game decides the rest: team battle, team Alfa). */
  legacyTeams() { return settings.legacyTeams === true; },
  _pivot: {},
  _fdef: {},
  _owners: {},
  _parts: {},
  _proxyIds: new WeakMap(),

  /*
   * Overdrive time left (1:23 / 83s). The game adds rate x frame time to the charge every frame (stops at 99) and the
   * server sends its own charge every ~5 s, ROUNDED to a whole number (its charge rises 1.5 per message: +1, +2, +1 ...);
   * the game then counts on from that whole number, a bit faster than the server really charges (~2 %). So the game's
   * charge jumped by about ±0.5 every 5 s = ±1.7 s on the timer (measured in his battle 2026-12-04). "Ready" comes from the
   * server when its own charge reaches 100.
   * Start with the game's own charge. On server updates, fit a line to the recent samples to even out rounding.
   * Ease the countdown toward the estimated deadline. A kill, activation or boost can move it immediately.
   * Off-beat updates also start a new line so rounding cannot hide a small kill bonus.
   */
  _od: { charge: null, rate: 0, lastAt: 0, pts: [], ratio: 0, disp: null, dispAt: 0, srvAt: 0, gaps: [], readyAt: null },
  odCharge(charge, rate, server) {
    const od = hud._od;
    const now = performance.now();
    // Fresh tank / round, activation, booster change or a break in simulation.
    // The game supplies percent per second directly, independent of frame time.
    if (rate !== od.rate || charge === 0 || charge >= 100 || now < od.lastAt || (!server && now - od.lastAt > 1500)) {
      od.pts.length = od.gaps.length = 0;
      od.srvAt = od.fastTo = 0;
      od.disp = od.readyAt = null;
    }
    od.charge = charge;
    od.rate = rate;
    od.lastAt = now;
    if (server && rate > 0 && charge > 0 && charge < 100) hud.odServer(charge, now, rate);
    // At the local cap every frame repeats 99. Without server samples,
    // estimate the final percent once instead of restarting it every frame.
    else if (charge === 99 && rate > 0 && od.readyAt == null) od.readyAt = now + 1000 / (rate * hud.odRatio());
  },
  odRatio() {
    const od = hud._od;
    if (!od.ratio) {
      let r;
      try { r = Number(localStorage.getItem('tk-odratio')); } catch { /* use the observed default */ }
      od.ratio = r > 0.9 && r < 1.1 ? r : 0.98;
    }
    return od.ratio;
  },
  /** One of the server's numbers: onto the line, or a new line (kill, used ...) when it comes off the regular beat (the gap
   * since the last one clearly shorter than the usual one, learnt: ~5.1 s) or can't be the line's charge rounded (the line
   * says "between lo and hi now", a rounded number lies within half a unit of that, +0.2 for the speed's error). */
  odServer(v, now, rate) {
    const od = hud._od;
    const gap = od.srvAt ? now - od.srvAt : 0;
    od.srvAt = now;
    if (gap > 3000 && gap < 8000) { od.gaps.push(gap); if (od.gaps.length > 9) od.gaps.shift(); }
    const beat = od.gaps.length >= 3 ? [...od.gaps].sort((a, b) => a - b)[od.gaps.length >> 1] : 0;
    const f = hud.odFit(now, rate);
    if (!f || (beat && gap < beat * 0.85) || v - 0.5 > f.hi + 0.2 || v + 0.5 < f.lo - 0.2) {
      od.pts.length = 0;
      od.snap = true;
      od.fastTo = now + 15000;
    }
    od.pts.push({ t: now, v });
    if (od.pts.length > 60) od.pts.shift();
    // All points advance at the same rate. The deadline only changes on
    // a server sample, so there is no need to refit the line every frame.
    const next = hud.odFit(now, rate);
    od.readyAt = now + (100 - next.c) / next.k;
  },
  /**
   * The server's charge now: { c: charge at time now, k: charge per ms }; null without a number from it. Speed: the game's
   * rate x how much slower the server really charges (ratio, learnt from long stretches only: rounded numbers over a
   * short one say little; kept for the next start). Charge: each of the last numbers says "between v - 0.5 and v + 0.5"
   * back then; carried to now and overlapped, the middle of what's left (all of them: their mean when they disagree).
   */
  odFit(now, rate) {
    const od = hud._od, pts = od.pts, n = pts.length;
    if (!n) return null;
    const base = rate / 1000;
    hud.odRatio();
    if (n >= 15 && pts[n - 1].t - pts[0].t >= 90000 && od.fitAt !== pts[n - 1].t) {
      od.fitAt = pts[n - 1].t;
      const mt = pts.reduce((a, p) => a + p.t, 0) / n, mv = pts.reduce((a, p) => a + p.v, 0) / n;
      let sxy = 0, sxx = 0;
      for (const p of pts) { sxy += (p.t - mt) * (p.v - mv); sxx += (p.t - mt) ** 2; }
      const r = sxx > 0 ? sxy / sxx / base : 0;
      if (r > 0.9 && r < 1.1) { od.ratio = od.ratio * 0.9 + r * 0.1; try { localStorage.setItem('tk-odratio', od.ratio.toFixed(4)); } catch (e) { /* next time */ } }
    }
    const k = od.ratio * base;
    let lo = -Infinity, hi = Infinity, sum = 0;
    const last = pts.slice(-8);
    for (const p of last) {
      const m = p.v - k * (p.t - now);
      lo = Math.max(lo, m - 0.5); hi = Math.min(hi, m + 0.5); sum += m;
    }
    const c = lo <= hi ? (lo + hi) / 2 : sum / last.length;
    return lo <= hi ? { c, k, lo, hi } : { c, k, lo: c - 0.5, hi: c + 0.5 };
  },
  odText(p, node, field, setter) {
    try {
      const n = hud._names;
      if (!n || hud._proxyIds.get(node[n.sc]) !== 'overdrive') return p + '%'; // not the overdrive (e.g. mobile nuclear)
      const od = hud._od;
      if (field && setter) {
        if (od.label?.node.deref() !== node) od.label = { node: new WeakRef(node), field, setter };
        od.label.percent = p;
      }
      return hud.odFormat(p);
    } catch {
      return p + '%';
    }
  },
  // The game can wait a second between label draws. Repaint just the text
  // when F8 changes the format, without keeping an old HUD alive.
  odRefresh() {
    const label = hud._od.label, node = label?.node.deref();
    if (!node || !hud._names || hud._proxyIds.get(node[hud._names.sc]) !== 'overdrive') return;
    try { node[label.field][label.setter](hud.odFormat(label.percent)); }
    catch { hud._od.label = null; } // The game disposed this button. Wait for its replacement.
  },
  odFormat(p) {
    const fmt = settings.odFormat;
    const od = hud._od;
    if ((fmt !== 'mmss' && fmt !== 'sec') || !(od.rate > 0) || p >= 100 || od.charge === null) {
      od.disp = null;
      return p + '%';
    }
    // Repainting a paused frame or switching the text can't advance charge.
    const now = od.lastAt;
    const target = od.readyAt == null ? (100 - od.charge) / (od.rate * hud.odRatio()) : Math.max(0, (od.readyAt - now) / 1000);
    if (!Number.isFinite(target)) return p + '%';
    // the shown time runs down by itself, at most ±0.3 s per second towards the target; more than 4 s off: at once
    const el = Math.max(0, (now - od.dispAt) / 1000);
    let d = od.disp == null ? null : od.disp - el;
    if (d == null || od.snap || Math.abs(target - d) > 4) d = target;
    else { const sl = (now < (od.fastTo || 0) ? 0.6 : 0.3) * el; d += Math.max(-sl, Math.min(sl, target - d)); }
    od.snap = false;
    od.disp = Math.max(0, d);
    od.dispAt = now;
    // At 99 the game waits for server confirmation and then draws its
    // ready icon. Never show a finished countdown while still charging.
    const left = Math.max(1, Math.ceil(od.disp));
    return fmt === 'sec' ? left + 's' : Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  },

  /*
   * Stronger flag blink on the CTF score. The game blinks a white copy of the
   * flag with value v (0..1, fast while carried, slow while dropped). With the
   * same v: the score number goes from its team colour to white, and the dark
   * box behind it to a vivid team colour: a layer exactly over the box (where
   * the game really draws it), slightly inset and rounded like the box, that
   * only ever lightens, so the white number and flag stay on top. The number
   * is always lighter than the box, so the two never meet.
   */
  _blink: new Map(), // score box -> { el, at, base, keys, max, col, blue, rect, dropAt }
  _flags: {},
  flagEvent(kind, relation) {
    if (relation !== 0 && relation !== 1) return;
    flagState(relation === 0 ? 'mine' : 'other', kind === 'dropped' ? 1 : kind === 'taken' ? 2 : 0, performance.now(), true);
  },
  ctfBlink(box, v, bg, text, field, mode, names, state) {
    try {
      if (mode !== 3 && mode !== 6 && !editLayer) return;
      let st = hud._blink.get(box);
      const now = performance.now();
      const blinking = mode === 3 && (state === 1 || state === 2);
      const blinkOn = settings.ctfBlink !== false && (blinking || v > 0.001) && !hud._endHide && !hidNow('score');
      // the game gave this box the other colour (Legacy Team Colors switched): its layer and colours anew
      if (st) {
        const cur = text[field];
        if (cur && cur !== st.col && cur !== st.base && !cur.__tkOrig && (cur[st.keys[2]] > cur[st.keys[0]]) !== st.blue) {
          st.el.remove();
          hud._blink.delete(box);
          st = null;
        }
      }
      if (!st) {
        let base = text[field];
        if (base && base.__tkOrig) base = base.__tkOrig; // never take our own (whitened) colour as the original
        const keys = Object.keys(base).filter((k) => typeof base[k] === 'number').slice(0, 3);
        if (keys.length < 3) return;
        const max = keys.some((k) => base[k] > 1) ? 255 : 1;
        const col = Object.assign(Object.create(Object.getPrototypeOf(base)), base);
        Object.defineProperty(col, '__tkOrig', { value: base });
        const blue = base[keys[2]] > base[keys[0]];
        const el = document.createElement('div');
        el.className = 'tk-ctf-blink';
        el.style.cssText = `position:fixed;left:0;top:0;width:0;height:0;pointer-events:none;z-index:2147483000;mix-blend-mode:lighten;opacity:0;background:${blue ? 'rgb(0,140,255)' : 'rgb(255,40,40)'}`;
        (document.body || document.documentElement).append(el);
        // whose box: blue = yours, red = the other team; with Legacy Team Colors blue = BRAVO, red = ALFA
        let my = -1;
        try { my = window.__tkTeamSide ? window.__tkTeamSide() : -1; } catch (e) { my = -1; }
        const team = my < 0 ? (blue ? 'mine' : 'other') : ((blue ? 1 : 0) === my ? 'mine' : 'other');
        // A replaced box must not keep glowing underneath its replacement.
        for (const [old, layer] of hud._blink) if (layer.team === team && mode === 3 && now - layer.at > 2) {
          layer.el.remove();
          hud._blink.delete(old);
        }
        st = { el, base, keys, max, col, blue, team, at: 0, rect: null, dropAt: null, born: now, mode };
        hud._blink.set(box, st);
        hud.blinkSweep();
      }
      st.at = now;
      st.mode = mode;
      const previous = st.dropAt;
      if (state !== 0) st.ready = true;
      st.dropAt = mode === 3 ? flagState(st.team, state, now, false, !st.ready && now - st.born < 350) : null;
      // where the game really draws the box (through its anchor: moved / resized panel); only when it's needed: blinking,
      // a return timer up, the HUD editor, not known yet (0.2.17: measured on all ~290 calls a second, two thirds of the
      // client's time in a CTF battle)
      // (a replay's jump, window.__tkRpSkip: nothing is drawn on the way, so nothing is measured or painted here either, the flags' states go on. Measuring
      // made the page lay itself out at every step: over a second of a 7 s jump back in a long CTF battle)
      const skip = !!(window.__tkRpSkip && window.__tkRpSkip());
      const vw = !skip && (blinkOn || (st.dropAt != null && settings.flagTimer !== false) || editLayer || !st.rect) ? viewNow() : null;
      if (vw) {
        const o = makeRect(names);
        bg[names.place]({ [names.w]: () => vw.W, [names.h]: () => vw.H }, o);
        st.rect = { x: vw.ox + o.x * vw.kx, y: vw.oy + o.y * vw.ky, w: o.w * vw.kx, h: o.h * vw.ky };
      }
      if (skip) return;
      if (!blinkOn) {
        if (text[field] !== st.base) text[field] = st.base;
        if (st.el.style.opacity !== '0') st.el.style.opacity = '0';
      } else {
        // number: team colour -> white
        for (const k of st.keys) st.col[k] = st.base[k] + (st.max - st.base[k]) * v;
        text[field] = st.col;
        // box: dark -> vivid team colour, slightly inset and rounded like the box
        // (behind the pause menu / a panel (battleExtrasPlace): covered or darkened by it as the score box itself)
        if (st.rect && !st.el.hasAttribute('data-tk-behind') && coveredAt(st.rect.x + st.rect.w / 2, st.rect.y + st.rect.h / 2)) {
          st.el.style.opacity = '0'; // a game screen (settings, garage, ...) is over the battle there
        } else if (st.rect) {
          const { x, y, w, h } = st.rect;
          // the whole box, edge to edge (the game draws it on whole pixels)
          const s = st.el.style;
          const L = Math.round(x), T = Math.round(y);
          if (st.x !== x || st.y !== y || st.w !== w || st.h !== h) {
            st.x = x; st.y = y; st.w = w; st.h = h;
            s.left = L + 'px';
            s.top = T + 'px';
            s.width = Math.max(0, Math.round(x + w) - L) + 'px';
            s.height = Math.max(0, Math.round(y + h) - T) + 'px';
            s.borderRadius = Math.max(1.5, h * 0.1) + 'px';
          }
          // Keep the native phase and fast/slow distinction. A faint tint at
          // the trough keeps an absent flag distinguishable from one at base.
          const pulse = Math.max(0, Math.min(1, v));
          s.opacity = String(blinking ? 0.12 + pulse * 0.62 : pulse * 0.85);
        }
      }
      if (st.nextPaint == null || previous !== st.dropAt || ((st.dropAt != null || editLayer) && now >= st.nextPaint)) {
        st.nextPaint = now + 1000 / 30;
        paintFlagTimer(st.blue ? 'blue' : 'red', st, now);
      }
    } catch (e) {
      hud.warn('flag blink', e);
    }
  },
  _sweep: 0,
  /** Layers of score boxes the game stopped drawing (battle left, HUD rebuilt) go away. */
  blinkSweep() {
    if (hud._sweep) return;
    hud._sweep = setInterval(() => {
      const now = performance.now();
      for (const [box, st] of hud._blink) {
        if (now - st.at > 1000) { st.el.remove(); hud._blink.delete(box); flagTimers(); }
        else if (now - st.at > 150) st.el.style.opacity = '0'; // not drawn right now (paused, alt-tab)
      }
      if (!hud._blink.size) { clearInterval(hud._sweep); hud._sweep = 0; }
    }, 150);
  },

  /**
   * Your hits (patch myStats): the server's list of TargetTankDamage for the shooter; `f` names its fields.
   * Added to this round's stats (see battleTimer: they start and end with the timer's round).
   */
  dmgOut(list, f) {
    try {
      const s = hud._my;
      if (!s || s.done || !list) return;
      const arr = Array.isArray(list) ? list : Object.values(list).find(Array.isArray) || [];
      let enemies = 0;
      for (const d of arr) {
        if (!d) continue;
        const a = +d[f.amount];
        // (in full, as the server reports it: an enemy's remaining health is never sent to your client, so a
        // killing hit can't be cut to what its target had left)
        if (a > 0) { s.dealt += a; s.hits++; }
        if (d[f.crit]) s.crits++;
        if (a > 0 && myHitEnemy(d, f)) enemies++;
      }
      // (multi-hits, 0.2.15, his wish: one shot hitting 2, 3 ... enemies; the server reports a shot's hits together,
      // a tank already destroyed takes no damage, so all of them were alive)
      if (enemies >= 2) { s.multi = s.multi || {}; s.multi[enemies] = (s.multi[enemies] || 0) + 1; }
    } catch (e) { /* the battle goes on */ }
  },
  /**
   * Your HP (patch myStats: the own HP bar's health event): a drop is damage taken, a rise health restored
   * (healing turrets, repair kits). A respawn (mySpawn) starts the count from the new tank's HP. Only your tank's (patch
   * myStats hooks the supplies component, which only your tank has; 0.2.14: the bar over every tank counted teammates).
   */
  myHp(hp, max) {
    try {
      const s = hud._my;
      hp = +hp;
      if (!s || s.done || !(hp >= 0)) return;
      const last = s.hp;
      s.hp = hp;
      // (dead: the respawn's full HP may come before the new tank is yours (onTankPossessed): not health restored)
      if (last == null || s.dead) return;
      if (hp < last) s.taken += last - hp;
      else if (hp > last && !(last <= 0 && hp >= +max * 0.99)) s.healed += hp - last; // (not dead -> full)
    } catch (e) { /* never into the game's health event */ }
  },
  /** Your tank was (re)spawned: its HP is the new starting point (the respawn's full HP, if it came already). */
  mySpawn() { try { if (hud._my && !(hud._my.hp > 0)) { hud._my.hp = null; } } catch (e) { /* the game goes on */ } },
  /**
   * Your tank's state (patch myStats, 0.2.8): dead -> alive again starts the HP count anew (respawn).
   * 0.2.14: the killing hit: the game sets your health to 0 only AFTER the state turned dead (the health component
   * answers the dead state with health 0), and that came in while dead = ignored: every killing hit was lost. What
   * was left counts as taken the moment you die (state DEAD / DEAD_PHANTOM; not DISABLED, the other not-alive state).
   * The respawn's full HP (it comes while dead) stays the starting point: cleared, the first hit after a respawn was
   * the start and didn't count.
   */
  myAlive(alive, state) {
    try {
      const s = hud._my;
      if (!s) return;
      alive = !!alive;
      const died = !alive && /^DEAD/.test(String(state || ''));
      if (died && !s.gone && !s.done && s.hp > 0) { s.taken += s.hp; s.hp = 0; }
      if (died) s.gone = true;
      if (alive) s.gone = false;
      if (alive && s.dead && !(s.hp > 0)) s.hp = null;
      s.dead = !alive;
    } catch (e) { /* the game goes on */ }
  },
  /** The battle chat on the end screen too (patch endChat; with the see-through end screen)? */
  endChat() { return settings.endScreen !== false; },
  // patch tankSpin: the hangar tank's spin after letting go: speed cap (game 20) and slowing down per second (game 7);
  // setting tankSpin (on: 100 / 1, his pick; a hard flick spins for well over a minute)
  spinMax() { return settings.tankSpin === false ? 20 : 100; },
  // patch listFooterReal: the game's own footer on the battle list screen too (setting listFooter)
  listFooterOn() { return settings.listFooter !== false; },
  spinDecel(d) { return settings.tankSpin === false ? d : 1; },
  // patch endCamera: every frame, after the game's camera wrote its position / rotation (only acts while Alt orbits)
  // (and the recorder's, after that: 185-replay-record)
  cam(pos, rot, all, fov) { if (hud._orbit) orbitFrame(pos, rot); if (REC.cur) recCam(pos, rot, all[fov], all); },
  /** Flag messages: text for a flag event (null = off). %s = "[clan] name". */
  flagText(kind, withPlayer) {
    if (settings.flagMessages === false || flagSec(kind) === 0) return null;
    if (kind === 'taken') return '%s has taken the flag';
    if (kind === 'dropped') return '%s has dropped the flag';
    if (kind === 'returned') return withPlayer ? '%s has returned the flag' : 'The flag has been returned';
    return null;
  },
  /** How long a flag message stays (ms); 0 = the game's 4 s. Taken/dropped are short, they come often. */
  flagMs(kind) { return flagSec(kind) * 1000; },
  /** The game's own named messages: how long one of this type stays (0 = the game's 4 s). */
  msgMs(type) {
    const name = type && typeof type === 'object' ? Object.values(type).find((v) => typeof v === 'string') : String(type);
    if (name !== 'CTF_DELIVERED_FLAG' || settings.flagMessages === false) return 0; // the game's 4 s
    const sec = flagSec('captured');
    return sec ? sec * 1000 : 1; // 0 = gone right away
  },
  flagFormat(tmpl, name, clan) {
    return tmpl.split('%s').join(clan ? `[${clan}] ${name}` : String(name));
  },
  _warned: {},
  warn(what, err) {
    if (hud._warned[what]) return;
    hud._warned[what] = true;
    try { ipcRenderer.send('tk:log', `${what} failed: ${err && err.message}`); } catch {}
  },

  /** Game store (from the battle HUD) and the game settings' update action: for "Show chat". */
  _store: null,
  _storePath: null,
  _setAct: null,
  chatStore(store, path) {
    if (store && typeof store === 'object') { hud._store = store; hud._storePath = path; }
  },
  settingsAction(cls, info) { hud._setAct = { cls, info }; },
  /** Every store the game makes (patch gameStore); the lobby's is found by what's in it. */
  _stores: [],
  gameStore(store) { if (store && !hud._stores.includes(store)) hud._stores.push(store); },
  // (patch friendsLive: a friend's subscription to their online / battle notices is never let go: ids seen in a
  // friends list, friendSeen; the server's answer to a re-subscribe came ~30 s late, a battle left meanwhile never)
  subKeep(id) { const k = longHex(id); return !!k && friendSeen.has(k); },
  // (patch keepHangar: the hangar keeps drawing under the settings; asked by the game on every store change)
  // (patch battleBehind: the battle stays in front (keeps running) while the settings are open over it)
  // (and Invitations, 0.2.19: the same panel look over the battle / the hangar)
  keepBattle() { try { const s = lobbyStore(), g = s && gameScreen(s); return settings.settingsOverlay !== false && (g === 'Lobby.Settings' || panelScreen(g)); } catch (e) { return false; } },
  keepHangar(store) {
    try {
      const g = gameScreen(store);
      // Only Home's copy is transparent. The battle list has its own background.
      return settings.settingsOverlay !== false && (g === 'Lobby.Settings' || panelScreen(g) ||
        (clanPanel(g) && menuCopy.kind === 'clan' && !menuCopy.fromList && !accInBattle()));
    } catch (e) { return false; }
  },

  /*
   * Battle list during a battle: the pause menu item opens the game's battle
   * list on top of the battle (patch battleList). While it's up there's no
   * lobby header with its back arrow, so the client shows its own button.
   */
  battleListLabel() { return 'Battle list'; },
  /** Pause menu item on? (Extras; takes effect the next time the battle's pause menu is built.) */
  battleListEnabled() { return settings.battleList !== false; },
  /** Pause menu key labels (patch battleList, 0.2.10): F Invite friends, B Battle list; none when the game shows none. */
  // (the pause menu's ACCOUNTS item, 0.2.19: with the switcher on)
  accountsInPause() { return settings.accounts !== false; },
  openAccountsMid() { if (!hud._accOpen) openAccounts(true, true); },
  // (ACCOUNTS shows the switcher's own key (F2 by default, his wish 0.2.19; it works there through the switcher's key))
  pauseKey(kind, gameLabel) {
    if (kind === 'accounts') return gameLabel == null ? null : (keyText(ownKey('accountsKey', ACCOUNTS_KEY)) || null); return gameLabel == null ? null : PAUSE_KEYS[kind] ? PAUSE_KEYS[kind].label : null; },
  /** Battle creation: the option switches toggle right in the list (no "Custom options" view)? */
  createInline() { return settings.createInline !== false; },
  selfMenu() { return settings.selfMenu !== false; },
  /** A supply button's new count (patch mySupplies): your supplies used, for the end screen. */
  supCount(type, before, after) { try { mySupplyCount(String(type), before, after); } catch (e) { /* stats only */ } },
  /** The players' menu: is it you? (the game's answer, and the client's from your id: patch selfMenu) */
  isMe(userId, game) {
    try {
      const nav = window.__tkNav, store = lobbyStore();
      const me = nav && nav.me && store ? nav.me(store) : null;
      const h = me && longHex(me.id);
      const mine = !!(h && h === longHex(userId));
      if (mine && !game && !hud._isMeLogged) { hud._isMeLogged = true; ipcRenderer.send('tk:log', 'self menu: the game did not see you in its menu (taken as you)'); }
      return mine || !!game;
    } catch (e) { return !!game; }
  },
  /** The players' menu's "Report the gameplay (n)" (its VOTE_FOR_USER item, in a battle): left out on your own name. */
  selfExtras(isLocal) { return !!isLocal && settings.selfMenu !== false; },
  /** The game's Log out (patch logoutAsk): asked first with several saved accounts; true = asked, run() logs out. */
  logoutAsk(run) { try { return logoutAsk(run); } catch (e) { hud.warn('log out', e); return false; } },
  /** "Remember me" unticked on the login screen (patch rememberMe): asked first; true = asked, run() unticks. */
  rememberOff(run, login) { try { return rememberOff(run, login); } catch (e) { hud.warn('remember me', e); return false; } },
  /*
   * A tank's engine sound, each frame (patch engineRev; states SILENT 0, IDLE 1, MOVING 2, TURNING 3; query.__tkDir =
   * the controls' direction -1 / 0 / 1). Moving on and the direction flipped (W -> S quickly, the game stays MOVING and
   * its sound ran on): restart() = the moving sound from its start (his wish, 0.2.20). The last direction is kept on the
   * engine component (one per tank); 0 (no key for a moment) doesn't count.
   */
  engineDir(cur, q, next, comp, restart) {
    try {
      const d = q && q.__tkDir;
      if (!d || !comp) return;
      const last = comp.__tkDir;
      comp.__tkDir = d;
      if (last && last !== d && cur && cur.k3_1 === 2 && next && next.k3_1 === 2) restart(comp);
    } catch (e) { /* the game's sound as it was */ }
  },
  battleClanOpening(own = false) {
    if (own) waitForClanLoader();
    if (!hud._blOn) return menuCopyOnHome(true, 'clan');
    if (hud._blClan) return;
    const visit = hud._blClan = { opening: true, pending: false };
    // Nothing may mount if the clan is unavailable. Release an unused snapshot.
    setTimeout(() => {
      if (hud._blClan !== visit || !visit.opening) return;
      hud._blClan = null;
      visit.host?.remove();
    }, 10000);
    battleClanCopy(visit);
  },
  battleScreen(on, clan = false) {
    if (clan) {
      // Fallback for entry points other than the player menu.
      if (!hud._blClan && hud._blOn) hud.battleClanOpening();
      if (hud._blClan) {
        hud._blClan.opening = false;
        hud._blClan.host?.setAttribute('data-tk-clan-open', '');
      }
    } else if (hud._blClan && !(hud._blClan.opening && gameScreen(lobbyStore()) === 'Lobby.Battles.List')) {
      hud._blClan = null;
    }
    if (hud._blOn === !!on) return;
    hud._blOn = !!on;
    // not during the game's render; the presets button goes with the list right away (back in the battle
    // it stayed up to the next 1 s tick)
    setTimeout(() => {
      backToBattleButton();
      try { presetButton(); } catch (e) { hud.warn('battle presets', e); }
      try { mmSearchTick(); } catch (e) { hud.warn('Esc back to the battle', e); } // (the fullscreen Esc lock at once)
    }, 0);
  },
  // The native breadcrumb opens Home. Consume the click even while loading so
  // a repeated press or a failed request cannot send the player there.
  backFromBattleClan(store) {
    const visit = hud._blClan;
    if (!visit) return false;
    if (!visit.pending) blReturnFromClan(visit, store);
    return true;
  },
  /**
   * Pause menu "Battle list". When the list is loaded it opens right away. Otherwise
   * (the server drops it when a battle starts) it's requested, "Loading battles…" shows as
   * a battle message, and the list opens once it has arrived.
   */
  openBattleList(store) {
    const nav = window.__tkNav;
    if (!nav || !store) return;
    hud._blStore = store;
    hookJoin(store); hookJoin(hud._store);
    if (blLoaded(store)) { blOpenOnMine(store); return; }
    if (hud._blPending) return; // already asked
    try { nav.request(store); } catch (e) { hud.warn('battle list request', e); }
    // a spinner on the pause menu's "Battle list" item (battle messages are dimmed by the menu)
    if (!pauseItemSpinner(true)) battleMessage(store, 'Loading battles\u2026');
    const started = Date.now();
    let seen = Date.now();
    hud._blPending = setInterval(() => {
      // (back in the battle before the list came, 0.2.14, his wish: the pause menu gone for 0.3 s = the wait ends, the list
      // doesn't open. Before: its AFK countdown is gone then (not 0), and the list opened over the battle)
      if (pauseMenuUp()) seen = Date.now();
      else if (Date.now() - seen > 300) {
        clearInterval(hud._blPending); hud._blPending = null;
        pauseItemSpinner(false);
        return;
      }
      pauseItemSpinner(true);
      if (blLoaded(store)) {
        clearInterval(hud._blPending); hud._blPending = null;
        pauseItemSpinner(false);
        // not if the battle went on meanwhile (pause over) or another screen is up
        const left = afkLeft(store);
        if (!hud._blOn && left !== 0) blOpenOnMine(store);
      } else if (Date.now() - started > 10000) {
        clearInterval(hud._blPending); hud._blPending = null;
        pauseItemSpinner(false);
        battleMessage(store, 'The server didn\u2019t send the battle list');
      }
    }, 150);
  },
  /**
   * Players' context menu (patch friendMenu): "Go to battle" when that player is in a battle
   * of the battle list. Called while the game draws the menu, so it only reads.
   */
  menuBattle(userId, store) {
    try {
      const nav = window.__tkNav;
      if (settings.friendBattles === false || !nav || !nav.battleOf || !store) return null;
      // (not for you, nor for a player of the battle you're in: Tab, end screen, battle chat)
      const me = nav.me && nav.me(store);
      if (me && longHex(me.id) === longHex(userId)) return null;
      const s = nav.inBattle && nav.inBattle(store) && nav.matchSnap && nav.matchSnap(store);
      if (s && s.players && s.players.some((p) => longHex(p.id) === longHex(userId))) return null;
      const b = nav.battleOf(store, userId);
      if (!b) return null;
      // (nor for a player of the battle the battle list has selected: clicked in its preview, that battle is right there;
      // 0.2.19, his wish)
      // (the lobby's store holds the battle list, also when it's open over a battle)
      try {
        const ls = lobbyStore() || store;
        if (nav.selected && nav.selected(ls, b.battle) && (gameScreen(ls) === 'Lobby.Battles.List' || hud._blOn)) return null;
      } catch (e) { /* offered */ }
      return { text: 'Go to battle', click: () => { goToBattle(store, b); } };
    } catch (e) { hud.warn('menu battle', e); return null; }
  },
  backToBattle() {
    const nav = window.__tkNav, store = hud._blStore || hud._store;
    if (!nav || !store) return;
    // the game's own "return to battle" (what the garage does), then its lobby back as a fallback
    try { store.cas(nav.toBattle()); } catch (e) { hud.warn('back to battle', e); }
    setTimeout(() => { if (hud._blOn) { try { store.cas(nav.back()); } catch (e) { hud.warn('back to battle (back)', e); } } }, 500);
  },
  /** Current value of a game setting (only showChat for now), null if not known yet. */
  gameSetting(name) {
    try {
      if (name !== 'showChat' || !hud._store || !hud._storePath) return null;
      const [a, b, c] = hud._storePath;
      return !!hud._store[a][b][c];
    } catch { return null; }
  },
  setGameSetting(name, value) {
    try {
      if (name !== 'showChat' || !hud._store || !hud._setAct) return false;
      const { cls, info } = hud._setAct;
      const [a, b] = hud._storePath;
      const gs = hud._store[a][b];
      const next = new gs.constructor(...info.fields.map((f) => (f === info.chat ? !!value : gs[f])));
      hud._store[info.dispatch](new cls(next));
      return true;
    } catch (err) {
      console.warn('[hud] could not change the game setting', err);
      return false;
    }
  },

  /** Translated labels of game settings, as the settings screen shows them (for locking, any language). */
  _labels: {},
  label(id, text) {
    if (typeof text === 'string' && text) hud._labels[id] = text;
    return text;
  },

  /** Centered interface: show the alteration buttons the game leaves out? */
  devicesCentered() {
    return !!(settings.custom && baseOf() === 'centered' && cur().hidden.sideButtons === false);
  },
  /*
   * The centered supply bar with the alteration buttons shown by the client (patch supplyButtons, 0.2.9): they're placed on
   * their own (sideButtons), so the bar leaves them out of its width (barOut) and lays out the others first, in their
   * order, then the alteration buttons after them (supSlot: the slot for the game's slot d; d = 0 starts a pass). So the
   * supplies sit where they do with the alteration buttons off (they used to move a slot to the left).
   * (0.2.22) The emote button the same way once it's moved or hidden (its own element): after them all. kind: 0 supply,
   * 1 alteration, 2 emote.
   */
  emoteOut() {
    const p = prof(), l = p.layout && p.layout.emoteButton;
    return !!(p.hidden && p.hidden.emoteButton) || !!(l && (l.W || l.tx || l.ty));
  },
  // (the battle chat history's lines, patch chatRows (0.2.22, his wish): the preset's, set in the HUD editor by its top edge)
  // (the battle chat history's text, patch chatLook / its scale: colour 0xRRGGBB or null = the game's white, font, size)
  chatColorInt() { const c = settings.chatColor; return typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? parseInt(c.slice(1), 16) : null; },
  // (the chosen font's name, '' = the game's; the first ones were saved as keys: rubik, segoe ...)
  chatFontName() {
    const v = String(settings.chatFont || '').toLowerCase().replace(/\s+/g, '');
    return (v && CHAT_FONTS.find((x) => x.toLowerCase().replace(/\s+/g, '') === v || (v === 'segoe' && x === 'Segoe UI'))) || '';
  },
  // (its CSS family; a web font only once it's in the page: the chat history draws each letter once, a stand-in letter
  // would stay. Loaded -> the HUD is rebuilt with it)
  chatFont() {
    const n = hud.chatFontName();
    if (!n) return '';
    if (isWebFont(n) && !webFontOk.has(n)) {
      if (!webFontJobs.has(n)) webFontLoad(n);
      return '';
    }
    return chatFontCss(n);
  },
  chatSize() { const v = Number(settings.chatSize); return v >= 0.5 && v <= 2 ? v : 1; },
  // (the chat history's line spacing, patch chatLine: 1 = the game's 23 units a line)
  chatLine() { const v = Number(settings.chatLine); return v >= 0.8 && v <= 3 ? v : 1; },
  // (0.2.23, his wish: less clutter) the chat history's line length (patch chatWidth: 1 = the game's 480 units), how long
  // it stays after the last message (patch chatTime: seconds, 0 = always; 10 = the game's own value handed in) and its
  // fade out (the seconds left -> opacity, the last CHAT_FADE seconds)
  chatWidth() { const v = Number(settings.chatWidth); return v >= 0.3 && v <= 1 ? v : 1; },
  chatTime(def) {
    const v = Number(settings.chatTime);
    if (settings.chatTime === 0) return 1e7;
    return v >= 2 && v <= 60 && v !== 10 ? v : def;
  },
  chatFade(left) {
    if (settings.chatFade === false || !(left >= 0) || left >= CHAT_FADE) return 1;
    const k = left / CHAT_FADE;
    return k * k * (3 - 2 * k); // (smooth)
  },
  // (the spacing the layout's height was made with (chatRows), and the shift of the lines' top: the drawing hangs them from
  // the top, each line's text at the top of its step. The newest line's text stays where the game has it, right at the
  // bottom of the box (his find: it moved away from the chat box with more spacing), also before the next rebuild: box
  // bottom = top + max * 23u * laid, newest text from top + (max - 1) * 23u * now + shift)
  chatLineLayout() { hud._chatLineLaid = hud.chatLine(); return hud._chatLineLaid; },
  chatLineShift(u, max) {
    const laid = hud._chatLineLaid || 1, now = hud.chatLine();
    return 23 * u * (max * laid - 1 - (max - 1) * now);
  },
  // (lines shown: the editor's height is kept in lines at text size 100 % (layout rows); a bigger text = fewer lines in the
  // same height, the box only grows wider (his wish))
  chatRows() {
    const l = prof().layout.chatHistory, r = l && l.rows;
    const base = typeof r === 'number' && r >= 1 && r <= CHAT_ROWS_MAX * 2 ? r : 8;
    return clamp(Math.floor(base / (hud.chatSize() * hud.chatLine()) + 1e-6), 1, CHAT_ROWS_MAX);
  },
  barOut(kind) { return kind === 1 ? hud.devicesCentered() : kind === 2 ? hud.emoteOut() : false; },
  supSlot(bar, d, kind) {
    if (!hud.devicesCentered() && !hud.emoteOut()) return d;
    if (+d === 0 || !bar.__tkPass) bar.__tkPass = { other: 0, out: 0 };
    const p = bar.__tkPass;
    return hud.barOut(kind) ? (+bar.__tkS || 0) + p.out++ : p.other++;
  },

  /** Called by the patched game code with an element's on-screen rectangle (canvas pixels). */
  _laid: {},
  laidOut(id, rect, getters) {
    try {
      const [gx, gy, gw, gh] = getters;
      hud._laid[id] = { x: rect[gx](), y: rect[gy](), w: rect[gw](), h: rect[gh](), at: performance.now() };
      adoptCanvasPin(id);
    } catch {}
  },

  /** Called by the patched game code when the UI scale changes. */
  onScale(s) {
    if (typeof s === 'number' && s > 0) {
      hud.scale = s;
      hud.scaleKnown = true;
    }
  },

  /**
   * Called by the patched game code each time it builds the battle HUD.
   * `fn` rebuilds it again with the same settings – the same thing the game
   * does itself when you switch the centered interface on/off mid-battle.
   */
  _rebuild: null,
  onHudCreate(fn) {
    if (!hud._rebuild) ipcRenderer.send('tk:log', 'battle HUD built by patched game script');
    hud._rebuild = fn;
    hud._hudCreatedAt = performance.now();
    for (const m of Object.values(hud._parts)) m.clear();
  },

  /** Only rebuild while a battle is actually on screen. */
  canRebuild() {
    return !!hud._rebuild && !!document.querySelector('.BattleHudComponentStyle-hudContainer');
  },

  /**
   * Rebuilds the HUD so radar/supply changes show now. As smooth as the game
   * allows: at most once per frame, and it only waits longer if a rebuild
   * turns out to be expensive (gap = 2x the last rebuild's cost, max 100 ms),
   * so it can't drag the frame rate down.
   */
  _lastRebuild: 0,
  _lastCost: 0,
  _queued: false,
  requestRebuild() {
    if (!hud.canRebuild()) return false;
    if (hud._queued) return true; // one is already coming and will read the newest values
    hud._queued = true;
    const run = () => requestAnimationFrame(() => {
      hud._queued = false;
      if (!hud.canRebuild()) return;
      const t0 = performance.now();
      hud._rebuildStart = t0;
      try {
        hud._rebuild();
      } catch (err) {
        console.warn('[hud] live rebuild failed, changes apply next battle', err);
        hud._rebuild = null;
      }
      hud._lastRebuild = performance.now();
      hud._lastCost = hud._lastRebuild - t0;
      if (hud._onRebuilt) requestAnimationFrame(() => hud._onRebuilt && hud._onRebuilt());
    });
    const gap = Math.min(100, hud._lastCost * 2);
    const wait = hud._lastRebuild + gap - performance.now();
    if (wait > 0) setTimeout(run, wait);
    else run();
    return true;
  },
};
/*
 * What the game gets from a hook whose own code threw (015 perfHook): the game's value, as without the client. Not here = undefined:
 * the game asks "on?" or takes no answer (patches.test.js has that list: every hook is in one of the two).
 */
const HOOK_ELSE = {
  lobbyFps: (fps) => fps,
  // (an object of the game's handed through, or the game's value as the first argument)
  hookVisible: (o) => o, anchorHook: (o) => o, scalingHook: (o) => o, areaHook: (f) => f, supplyAnchor: (o) => o, chatTime: (def) => def, spinDecel: (d) => d,
  label: (id, text) => text, isMe: (id, game) => game, supSlot: (bar, d) => d,
  radar: (mode, key, def) => def, protOn: (c, i, own) => own,
  centeredSetting: (obj, key, value) => { obj[key] = value; return value; },
  odText: (p) => `${p}%`,
  // (the game's own numbers)
  spinMax: () => 20, chatRows: () => 8, chatLineLayout: () => 1, chatLine: () => 1, chatWidth: () => 1, chatFade: () => 1,
  chatLineShift: () => 0, chatIconDy: () => 0, emoteShift: () => 0,
  battleListEnabled: () => true, battleListLabel: () => 'Battle list',
};
// (the hooks the patched game code reaches: every function read through window.__tkHud; hookWatch below)
const hookRan = new Set();
// (each hook timed as the game calls it: 015-perf perfHook)
window.__tkHud = new Proxy(hud, { get(o, k) { const v = o[k]; if (typeof v === 'function' && typeof k === 'string') { hookRan.add(k); return perfHook(k, v); } return v; } });

