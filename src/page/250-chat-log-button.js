/*
 * The chat log button (the red one at the chat input's right end) only exists while the chat input is open: in the HUD
 * editor (chat closed) it was "not on screen" and could never be picked (0.2.14). Each time it shows, its place inside
 * the chat box is kept (localStorage tk-chatbtn: its centre from the chat box's bottom left and its size, with the
 * layouts it had then); the editor draws its frame from that while the button itself is gone.
 */
const CHATBTN_KEEP = 'tk-chatbtn';
const CHATIN_KEEP = 'tk-chatin';
const CHAT_INPUT = '[class*="BattleChatComponentStyle-inputContainer"]';
function chatBtnMeasure() {
  chatInMeasure();
  const def = byId.chatLogBtn, chat = byId.chat;
  if (!def || !chat || prof().hidden.chatLogBtn) return;
  const node = document.querySelector(def.sel), root = node && document.querySelector(chat.sel);
  if (!node || !root) return;
  const b = node.getBoundingClientRect(), r = root.getBoundingClientRect();
  if (b.width < 2 || b.height < 2 || r.width < 2) return;
  const own = htmlLayout('chatLogBtn') || {}, ps = parentScale(def);
  const rec = { x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.bottom, w: b.width, h: b.height,
    dx: own.dx || 0, dy: own.dy || 0, s: own.s || 1, ps };
  const old = hud._chatBtn;
  if (old && ['x', 'y', 'w', 'h', 'dx', 'dy', 's', 'ps'].every((k) => Math.abs(old[k] - rec[k]) < 0.5)) return;
  hud._chatBtn = rec;
  try { localStorage.setItem(CHATBTN_KEEP, JSON.stringify(rec)); } catch (e) { /* kept for this page only */ }
}
/*
 * The chat box's frame in the editor (0.2.14): the chat element is wider than what shows (it holds the red button's
 * room too), so the frame is the input field: live while the chat is open, else its kept place (localStorage
 * tk-chatin: from the chat element's bottom left, with the chat's scale then). Never seen: the whole element, as before.
 */
function chatInMeasure() {
  const root = byId.chat && document.querySelector(byId.chat.sel);
  const inp = root && root.querySelector(CHAT_INPUT);
  if (!inp) return;
  const b = inp.getBoundingClientRect(), r = root.getBoundingClientRect();
  if (b.width < 2 || b.height < 2 || r.width < 2) return;
  const s = (htmlLayout('chat') || {}).s || 1;
  const rec = { x: b.left + b.width / 2 - r.left, y: b.top + b.height / 2 - r.bottom, w: b.width, h: b.height, s };
  const old = hud._chatIn;
  if (old && ['x', 'y', 'w', 'h', 's'].every((k) => Math.abs(old[k] - rec[k]) < 0.5)) return;
  hud._chatIn = rec;
  try { localStorage.setItem(CHATIN_KEEP, JSON.stringify(rec)); } catch (e) { /* kept for this page only */ }
}
function chatInRect(root) {
  const inp = root.querySelector(CHAT_INPUT);
  if (inp) {
    const b = inp.getBoundingClientRect();
    if (b.width >= 2 && b.height >= 2) return { left: b.left, top: b.top, width: b.width, height: b.height };
  }
  let rec = hud._chatIn;
  if (!rec) { try { rec = hud._chatIn = JSON.parse(localStorage.getItem(CHATIN_KEEP) || 'null'); } catch (e) { rec = null; } }
  if (!rec) return null;
  const r = root.getBoundingClientRect();
  if (r.width < 2) return null;
  const k = ((htmlLayout('chat') || {}).s || 1) / (rec.s || 1);
  const w = rec.w * k, h = rec.h * k;
  return { left: r.left + rec.x * k - w / 2, top: r.bottom + rec.y * k - h / 2, width: w, height: h };
}
/** Where the chat log button would be (editor, chat closed), or null if it was never seen. */
function chatBtnGhost() {
  let rec = hud._chatBtn;
  if (!rec) { try { rec = hud._chatBtn = JSON.parse(localStorage.getItem(CHATBTN_KEEP) || 'null'); } catch (e) { rec = null; } }
  const root = rec && document.querySelector(byId.chat.sel);
  if (!root) return null;
  const r = root.getBoundingClientRect();
  if (r.width < 2) return null;
  const own = htmlLayout('chatLogBtn') || {}, ps = parentScale(byId.chatLogBtn), k = ps / (rec.ps || 1);
  // (its own shift is in the chat box's scaled space, its own scale around its centre)
  const cx = (rec.x - rec.dx * rec.ps) * k + (own.dx || 0) * ps;
  const cy = (rec.y - rec.dy * rec.ps) * k + (own.dy || 0) * ps;
  const f = ((own.s || 1) / (rec.s || 1)) * k, w = rec.w * f, h = rec.h * f;
  return { left: r.left + cx - w / 2, top: r.bottom + cy - h / 2, width: w, height: h };
}
// (the Tab statistics open and close with the Tab key: the timer follows right away, not with the next
// quarter-second tick: checked over the next frames after each press / release. Not on a held key's repeats (0.3.0): ~30 a
// second, 3 whole passes each, for as long as Tab was held)
for (const type of ['keydown', 'keyup']) {
  window.addEventListener(type, (e) => {
    if (e.code !== 'Tab' || e.repeat || activeTab().battleTimer === false || !hud._bt) return;
    const run = () => { try { tabTimerDraw(); } catch (err) { /* next tick */ } };
    requestAnimationFrame(() => { run(); requestAnimationFrame(run); });
    setTimeout(run, 60);
  }, true);
}

