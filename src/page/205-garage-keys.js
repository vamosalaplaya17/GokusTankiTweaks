/*
 * Garage number keys (0.2.25, his roadmap; setting numberKeys, labels and key handling shared with the other number keys:
 * numKeyTargets). The overview: its cards in the order they stand there (1 drones, 2 grenades, 3 turrets, 4 hulls), 5
 * protection, 6 the client's paint box, 7 presets. The protection tab: 1-4 pick a slot (only unlocked ones; the same key again drops
 * the pick), a click on a slot picks it too: the next module equipped (Space, double click, the game's button) goes into it and replaces what's there, also
 * with another slot free (patch protSlots: the game itself only ever fills free slots, and asks for one when all are
 * full: the keys answer that too). After that the game goes on to the next free slot by itself, as always. Delete with a
 * slot picked takes out that module only; without a pick it's the game's own key for "unequip all".
 * Also in the garage opened from a battle's pause menu; never while the battle itself is in front (1-4 are supplies).
 */
const PROT_SLOT = '.GarageProtectionsComponentStyle-equipmentResistance';
const prot = { pick: null, comp: null, empty: false };
const PROT_FULL = '.GarageProtectionsComponentStyle-mountedResist, .GarageProtectionsComponentStyle-mountedResistActive, .GarageProtectionsComponentStyle-disableSlotHasResist';
// (the game's protection screen, per slot it draws: is it the active one? A pick takes the place of the game's own)
hud.protOn = (comp, i, active) => {
  prot.comp = comp;
  return prot.pick == null ? active : prot.pick === i;
};
// (the game equips a module: the slot picked for it, or null = its own rule. Good for one module)
hud.protTake = () => {
  protCheck();
  const p = prot.pick;
  if (p == null) return null;
  prot.pick = null;
  requestAnimationFrame(protDraw);
  return p;
};
function protDraw() {
  try { if (prot.comp) prot.comp.forceUpdate(); } catch (e) { /* the screen is gone */ }
  numKeyTick();
}
/** A picked slot that was empty and has a module now (the slot's own "+", a double click): the pick is used up. */
function protCheck() {
  const s = prot.pick == null ? null : protSlots()[prot.pick];
  if (!s) return;
  if (!s.matches(PROT_FULL)) prot.empty = true;
  else if (prot.empty) { prot.pick = null; prot.empty = false; requestAnimationFrame(protDraw); }
}
function protDrop() {
  if (prot.pick == null) return;
  prot.pick = null;
  protDraw();
}
/** The unlocked slots on screen, left to right (a locked one has nothing in it; greyed ones can't be changed now). */
const protSlots = () => [...document.querySelectorAll(PROT_SLOT)].filter((s) => s.getClientRects().length
  && s.querySelector('.GarageProtectionsComponentStyle-resistanceIcon')
  && !s.matches('.GarageProtectionsComponentStyle-disableSlotFree, .GarageProtectionsComponentStyle-disableSlotHasResist'));
function protKey(i) {
  const st = prot.comp && prot.comp.state;
  // (all slots full and a module waiting: the game asks for the slot itself)
  if (st && st.needSelectSlotToMount === true) { const s = protSlots()[i]; if (s) s.click(); return; }
  prot.pick = prot.pick === i ? null : i;
  prot.empty = false;
  protCheck();
  protDraw();
}
/** Is a part of the garage really in front? (freeAt looks through canvases: a battle's counts here) */
function garageFront(el) {
  const r = el.getBoundingClientRect();
  if (!r.width) return false;
  for (const x of document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2)) {
    if (x.closest(CLIENT_PARTS)) continue;
    if (el.contains(x) || x.contains(el)) return true;
    if (x.tagName !== 'CANVAS' || x.closest('.BattleComponentStyle-canvasContainer')) return false;
  }
  return false;
}
/** The garage's number keys right now (as numKeyTargets), or null. */
function garageKeyTargets() {
  if (garagePanel) return [];
  if (prot.pick != null && !document.querySelector(PROT_SLOT)) prot.pick = null; // (left the screen)
  const cards = document.querySelector('.MountedItemsStyle-containerBlockGarage');
  const slots = cards ? [] : protSlots();
  if ((!cards && !slots.length) || !/^Garage\b/.test(gameScreen(lobbyStore()))) return null;
  if (slots.length) {
    // (no patch: nothing would come of a pick)
    if (!prot.comp || !garageFront(slots[0])) return null;
    protCheck();
    return slots.map((s, i) => ({ n: i + 1, host: s, run: () => protKey(i), on: prot.pick === i,
      pos: 'position:absolute;left:50%;top:calc(100% + .5em);translate:-50% 0;' }));
  }
  const list = [...cards.querySelectorAll('.MountedItemsStyle-commonBlockDrone, .MountedItemsStyle-commonBlockGrenades, .MountedItemsStyle-commonBlockForTurretsHulls')];
  if (!list.length || !list.some(garageFront)) return null;
  const out = list.map((c, i) => {
    // (right after the card's title: its top right corner is the paint box's on the hulls)
    const host = c.querySelector('.MountedItemsStyle-tankPartNameContainer') || c;
    const h1 = host.querySelector('h1');
    const L = numKeyLook();
    let pos = null;
    if (h1 && L) {
      const range = document.createRange();
      range.selectNodeContents(h1);
      const t = range.getBoundingClientRect(), b = host.getBoundingClientRect();
      pos = `position:absolute;left:${Math.round(t.right - b.left + L.h * 0.5)}px;top:${Math.round((t.top + t.bottom) / 2 - b.top - L.h / 2)}px;`;
    }
    return { n: i + 1, host, el: c, pos };
  });
  const cell = document.querySelector('.MountedItemsStyle-resistanceContainer > .MountedItemsStyle-commonForCellResistenceName');
  if (cell && cell.getClientRects().length) {
    out.push({ n: list.length + 1, host: cell.parentElement.parentElement, el: cell, pos: 'position:absolute;left:0;bottom:calc(100% + .4em);' });
  }
  const paint = document.querySelector('[data-tk-paintbox]');
  if (paint && paint.getClientRects().length) out.push({ n: list.length + 2, host: paint, el: paint, pos: 'position:absolute;top:2px;right:2px;' });
  const presets = document.querySelector('[data-tk-loadouts]');
  if (presets && presets.getClientRects().length) out.push({ n: 7, host: presets.querySelector('span'), el: presets, inline: true });
  return out;
}
// (a slot clicked with the mouse is picked like by its key (his wish 0.2.25: the module in the slot you selected is
// replaced, not a free slot filled). Not while the game asks for a slot itself)
document.addEventListener('click', (e) => {
  const el = e.isTrusted && e.target instanceof Element && e.target.closest(PROT_SLOT);
  if (!el) return;
  const i = protSlots().indexOf(el);
  const st = prot.comp && prot.comp.state;
  if (i < 0 || !st) return;
  if (st.needSelectSlotToMount === true) { setTimeout(protDrop, 0); return; }
  if (prot.pick === i) return;
  prot.pick = i;
  prot.empty = false;
  protCheck();
  setTimeout(protDraw, 0);
}, true);
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.code !== 'Delete' || prot.pick == null || e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || keyWait) return;
  const a = shortcutFocus();
  if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
  if (numKeyBusy()) return;
  const t = garageKeyTargets();
  const hit = t && t.find((x) => x.on);
  if (!hit) return;
  // (also with the slot empty already: a second press must not become the game's "unequip all")
  e.preventDefault(); e.stopImmediatePropagation();
  const x = !e.repeat && hit.host.querySelector('img[src*="iconDeleteSelect"]');
  if (x) x.click();
}, true);
