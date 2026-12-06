// ============================================================= 6. radar geometry

/*
 * The battle's HUD space and how it maps to the window. The game lays its HUD out in the canvas's FULL size (its CSS
 * size x the screen's pixel ratio) and only draws it smaller when the "image resolution" setting renders the canvas
 * below that (canvas = resolution x CSS size x ratio, stretched to the window). Its pixel size was used here before:
 * at the lowest resolution (half size) every client part on the HUD came out twice too big and too far right (the
 * flag blink, its return timer off screen; 0.2.5, found with a logged measurement). At full resolution both are equal.
 */
/** view() kept for a frame (8 ms): the game's per-frame hooks (both flags' score boxes) share one measuring. */
let viewAt = -1, viewVal = null;
function viewNow() {
  const t = performance.now();
  if (t - viewAt < 8) return viewVal;
  viewAt = t;
  viewVal = view();
  return viewVal;
}
function view() {
  const c = document.querySelector('.BattleComponentStyle-canvasContainer canvas');
  if (!c || !c.width || !c.height) return null;
  const r = c.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round((c.clientWidth || r.width) * dpr) || c.width;
  const H = Math.round((c.clientHeight || r.height) * dpr) || c.height;
  return { W, H, ox: r.left, oy: r.top, kx: r.width / W, ky: r.height / H };
}

function radarValues(mode) {
  const v = settings.custom && mode === baseOf() && cur().radar;
  return { ...RADAR_DEFAULTS[mode], ...(v ? (v.qx !== undefined ? v : radarPinned(mode, v)) : {}) };
}

/** Live shift of the radar (canvas px) from its pinned anchor. */
function radarShift() {
  const v = settings.custom && cur().radar;
  if (!v || v.qx === undefined) return { x: 0, y: 0 };
  return canvasShift(v, hud._pivot.radar);
}

/** Radar moved with an older version (or before its anchor was known): pin it to the current screen. */
function adoptRadarPin() {
  if (!settings.custom || !hud.mode || hud.mode !== baseOf()) return;
  const v = cur().radar;
  const piv = hud._pivot.radar;
  if (!v || v.qx !== undefined || !piv || !hud.scaleKnown) return;
  const now = radarPinned(hud.mode, v); // where it is on this screen
  const cv = { W: piv.W, H: piv.H, ox: 0, oy: 0, kx: 1, ky: 1 };
  const r = radarToScreen(hud.mode, now, cv);
  cur().radar = { x: now.x, y: now.y, size: now.size, W: piv.W, H: piv.H, qx: round2(piv.x), qy: round2(piv.y), S0: piv.S,
    px: v.px ?? pinOf(r.left + r.width / 2, piv.W), py: v.py ?? pinOf(r.top + r.height / 2, piv.H) };
  save();
}

/** Radar values for the current window size (keeps its spot when the window changes). */
function radarPinned(mode, v) {
  const vw = view();
  if (!vw || !hud.scaleKnown) return v;
  const cv = { W: vw.W, H: vw.H, ox: 0, oy: 0, kx: 1, ky: 1 }; // canvas pixels
  if (!v.W) {
    // placed with an older version: remember the current window as its reference
    const r = radarToScreen(mode, v, cv);
    Object.assign(v, { W: cv.W, H: cv.H, left: r.left, top: r.top, px: pinOf(r.left + r.width / 2, cv.W), py: pinOf(r.top + r.height / 2, cv.H) });
    save();
    return v;
  }
  if (v.W === cv.W && v.H === cv.H) return v;
  const size = v.size * hud.scale;
  const rect = { left: v.left + v.px * (cv.W - v.W), top: v.top + v.py * (cv.H - v.H), width: size, height: size };
  return { ...v, ...screenToRadar(mode, rect, cv), size: v.size };
}

/**
 * Game units -> window rectangle. Mirrors the game's own layout math:
 *  centered: anchor bottom-center, scaled around that anchor
 *  normal:   anchor top-left, inside a 16:9 safe area
 */
function radarToScreen(mode, v, vw) {
  const s = hud.scale;
  const { W, H } = vw;
  const size = v.size * s;
  let left;
  let top;
  if (mode === 'centered') {
    left = 0.5 * W + s * (v.x - 0.5 * v.size);
    top = H + s * (v.y - v.size);
  } else {
    const safe = (W - H * Math.min(W / H, 16 / 9)) / 2;
    left = safe + s * v.x;
    top = s * v.y;
  }
  return { left: vw.ox + left * vw.kx, top: vw.oy + top * vw.ky, width: size * vw.kx, height: size * vw.ky };
}

/** Window rectangle -> game units (inverse of radarToScreen). */
function screenToRadar(mode, rect, vw) {
  const s = hud.scale;
  const { W, H } = vw;
  const left = (rect.left - vw.ox) / vw.kx;
  const top = (rect.top - vw.oy) / vw.ky;
  const size = rect.width / vw.kx / s;
  const round = (n) => Math.round(n * 10) / 10;
  if (mode === 'centered') {
    return { x: round((left - 0.5 * W) / s + 0.5 * size), y: round((top - H) / s + size), size: round(size) };
  }
  const safe = (W - H * Math.min(W / H, 16 / 9)) / 2;
  return { x: round((left - safe) / s), y: round(top / s), size: round(size) };
}

// ================================================= measured canvas elements
// (team score, battle fund): we don't predict where they end up – the game
// reports their real rectangle each time it lays them out.

/** Union of the recently drawn parts of a multi-part element. */
function unionRect(id) {
  const parts = hud._parts[id];
  if (!parts) return;
  const now = performance.now();
  let latest = 0;
  for (const [node, r] of parts) {
    if (now - r.at > 2000) parts.delete(node);
    else latest = Math.max(latest, r.at);
  }
  let u = null;
  let at = 0;
  for (const r of parts.values()) {
    // only what was drawn in the latest frame (old copies from before a rebuild would stretch the box)
    if (latest - r.at > 40 || r.w < 1 || r.h < 1 || r.y > 50000) continue;
    u = u ? { x0: Math.min(u.x0, r.x), y0: Math.min(u.y0, r.y), x1: Math.max(u.x1, r.x + r.w), y1: Math.max(u.y1, r.y + r.h) }
      : { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
    at = Math.max(at, r.at);
  }
  if (u) hud._laid[id] = { x: u.x0, y: u.y0, w: u.x1 - u.x0, h: u.y1 - u.y0, at };
}

/** Window rectangle of a measured element, or null if not on screen. */
function measuredRect(id, freshOnly) {
  if (byId[id] && byId[id].union) unionRect(id);
  const e = hud._laid[id];
  const vw = view();
  if (!e || !vw || prof().hidden[id]) return null;
  if (e.at < (hud._hudCreatedAt || 0)) return null;                 // from an earlier battle/HUD
  if (freshOnly && e.at < (hud._rebuildStart || 0)) return null;    // not laid out since the last rebuild yet
  if (![e.x, e.y, e.w, e.h].every(Number.isFinite) || e.w < 2 || e.h < 2) return null;
  if (e.y > vw.H * 1.5 || e.y < -vw.H) return null;                 // parked off-screen
  return { left: vw.ox + e.x * vw.kx, top: vw.oy + e.y * vw.ky, width: e.w * vw.kx, height: e.h * vw.ky };
}

const round2 = (n) => Math.round(n * 100) / 100;

/*
 * Score and fund are shifted in screen (canvas) pixels after the game places
 * them, so moving is exact: 10 px of mouse = 10 px on screen, no guessing.
 * Stored as layout[id] = { tx, ty, s } (s = size factor, score only).
 */
function setCanvasLayout(id, l, rect) {
  const { dx, dy, W, H, qx, qy, px, py, S0, ...rest } = l; // (other elements use dx/dy; these don't)
  const out = { ...rest, tx: round2(l.tx || 0), ty: round2(l.ty || 0) };
  if (id === 'fund' || id === 'killFeed') delete out.s;
  const piv = hud._pivot[id];
  const vw = view();
  if (piv && piv.W && rect && vw) {
    const cx = (rect.left + rect.width / 2 - vw.ox) / vw.kx;
    const cy = (rect.top + rect.height / 2 - vw.oy) / vw.ky;
    Object.assign(out, { W: piv.W, H: piv.H, qx: round2(piv.x), qy: round2(piv.y), S0: piv.S, px: pinOf(cx, piv.W), py: pinOf(cy, piv.H) });
  }
  cur().layout[id] = out;
  if (!byId[id].live) hud.requestRebuild(); // live elements follow every frame by themselves
}

/** Score/fund placed with an older version: remember the current screen as its reference. */
function adoptCanvasPin(id) {
  if (!settings.custom || prof().hidden[id]) return;
  const l = prof().layout[id];
  const piv = hud._pivot[id];
  const e = hud._laid[id];
  if (!l || l.W || !(l.tx || l.ty) || !piv || !piv.W || !e) return;
  Object.assign(l, { W: piv.W, H: piv.H, qx: round2(piv.x), qy: round2(piv.y), S0: piv.S, px: pinOf(e.x + e.w / 2, piv.W), py: pinOf(e.y + e.h / 2, piv.H) });
  save();
}

/** Current (pinned) layout of score/fund, as if it had been set at this screen size. */
function canvasLayoutNow(id) {
  const l = { tx: 0, ty: 0, s: 1, ...(cur().layout[id] || {}) };
  const sh = canvasShift(l, hud._pivot[id]);
  return { ...l, tx: sh.x, ty: sh.y };
}

