/*
 * Mouse jumps (setting mouseJumps, 0.3.1; his report 2026-12-10: "with mouse acceleration the camera sometimes does
 * one weird jump and it totally kills your aim, somewhat related to the polling rate").
 * Cause (Chromium, render_widget_host_view_event_handler.cc): a plain pointer lock (the game's with its "mouse
 * acceleration" setting on; off = unadjustedMovement = raw input, nothing thrown) keeps the hidden cursor in the window
 * by throwing it back to the centre once it's within 15 % of an edge (kMouseLockBorderPercentage, ShouldMoveToCenter /
 * MoveCursorToCenter). A movement = this place - the last one. A mouse report Windows works in at the moment of the
 * throw puts the cursor back where it was: the next move then reads "from the centre to there" = ONE sample of 35 % of
 * the window (CSS px) or more on an axis; if that place isn't in the edge zone itself, the next sample is the same way
 * back. The game adds every mousemove's movementX / Y to the camera unchecked (onMouseMove).
 * Measured (made-up mouse reports in an Electron window, notes/battle.md "MOUSE JUMPS"): never with raw input, never at
 * 500 reports a second, 4 in 8 s at 1000, 75 in 12 s at 8000; each jump <= 0.4 ms behind the sample before it.
 * Here: a move that could hold a jump has its raw samples looked through (pointermove's getCoalescedEvents; its
 * mousemove = their sum, with the last sample's time), and the jump is taken out of the mousemove the game reads right
 * after (own properties on the event: the game's window has no context isolation). Wrong only by leaving a jump in.
 */
const JUMP_PART = 0.3;     // of the window on one axis (Chromium throws back at 35 %)
const JUMP_GAP = 1.5;      // ms behind the sample before it: no hand moves that far that fast
const JUMP_BACK_MS = 100;  // a jump that stays inside the window comes back with the next sample
function jumpNew() { return { t: -1e9, back: null, backT: 0 }; }
/** One raw sample (dx, dy at t ms, window w x h); null = the hand's, else [dx, dy] to count instead. */
function jumpStep(s, dx, dy, t, w, h) {
  const gap = t - s.t;
  s.t = t;
  if (s.back) {
    // the way back: the same way in the other direction, plus the hand's bit (kept)
    const bx = dx + s.back[0], by = dy + s.back[1], tol = Math.max(8, 0.1 * Math.max(Math.abs(s.back[0]), Math.abs(s.back[1])));
    if (t - s.backT > JUMP_BACK_MS) s.back = null;
    else if (Math.abs(bx) <= tol && Math.abs(by) <= tol) { s.back = null; return [bx, by]; }
  }
  if ((Math.abs(dx) >= w * JUMP_PART || Math.abs(dy) >= h * JUMP_PART) && gap <= JUMP_GAP) {
    s.back = [dx, dy];
    s.backT = t;
    return [0, 0];
  }
  return null;
}
/** A whole move (its raw samples as [dx, dy, t]); null = nothing in it, else { x, y, n } = what the move is without its n jumps. */
function jumpMove(s, list, w, h) {
  let x = 0, y = 0, n = 0;
  for (const c of list) {
    const r = jumpStep(s, c[0], c[1], c[2], w, h);
    if (r) { n++; x += r[0]; y += r[1]; } else { x += c[0]; y += c[1]; }
  }
  return n ? { x, y, n } : null;
}
const jump = { s: jumpNew(), fix: null, n: 0 };
window.addEventListener('pointermove', (e) => {
  jump.fix = null;
  if (!document.pointerLockElement || settings.mouseJumps === false) return;
  const w = window.innerWidth, h = window.innerHeight, s = jump.s, mx = e.movementX, my = e.movementY;
  // (a jump shows in its move's sum, unless its way back is in the same move: then there's nothing to take out)
  if (!s.back && Math.abs(mx) < w * JUMP_PART * 0.8 && Math.abs(my) < h * JUMP_PART * 0.8) { s.t = e.timeStamp; return; }
  const raw = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
  const f = jumpMove(s, raw.length ? raw.map((c) => [c.movementX, c.movementY, c.timeStamp]) : [[mx, my, e.timeStamp]], w, h);
  if (!f) return;
  jump.fix = { mx, my, x: f.x, y: f.y };
  jump.n += f.n;
  // (the first ones of a session and every 50th: a mouse with a very high polling rate can have many)
  if (jump.n <= 5 || jump.n % 50 === 0) {
    try { ipcRenderer.send('tk:log', `mouse jump taken out: ${mx - f.x},${my - f.y} of a move of ${mx},${my} (${raw.length} samples, window ${w}x${h}, ${jump.n} this session)`); } catch (err) { /* no log */ }
  }
}, true);
window.addEventListener('mousemove', (e) => {
  const f = jump.fix;
  if (!f) return;
  jump.fix = null;
  if (e.movementX !== f.mx || e.movementY !== f.my) return;
  Object.defineProperty(e, 'movementX', { value: f.x, configurable: true });
  Object.defineProperty(e, 'movementY', { value: f.y, configurable: true });
}, true);
document.addEventListener('pointerlockchange', () => { jump.s = jumpNew(); jump.fix = null; });
