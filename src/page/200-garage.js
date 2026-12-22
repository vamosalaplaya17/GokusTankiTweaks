/* ------------------------------------------------------------------ garage
 * Item views: the game's tab bar (Q, Turrets ... Paints, E) in GarageMenuComponentStyle-
 * garageMenuContainer > MenuComponentStyle-blockButtonsQECommunity (-buttonQE, then
 * MenuComponentStyle-mainMenuItem, the active one -activeMenu); the carousel
 * ListItemsComponentStyle-itemsListContainer (paints: inside PaintsCollectionComponentStyle-
 * blockPaints with the rarity row). Main screen: MountedItemsStyle-containerBlockGarage with the
 * cards (MountedItemsStyle-commonBlockForTurretsHulls ...), the GS box TankParametersStyle-
 * leftParamsContainer. Tabs by place: 0 turrets, 1 hulls, 2 grenades, 3 drones, 4 protection,
 * 5 supplies, 6 paints.
 */
const G_TAB_CAT = { 0: 'WEAPON', 1: 'ARMOR', 4: 'RESISTANCE_MODULE', 6: 'PAINT' };
const garageTabs = () => [...document.querySelectorAll('.GarageMenuComponentStyle-garageMenuContainer .MenuComponentStyle-mainMenuItem')];
const garageTabIndex = () => garageTabs().findIndex((t) => t.classList.contains('-activeMenu'));
function garageData() {
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !nav.garageItems || !store) return null;
  try { return nav.garageItems(store); } catch (e) { return null; }
}
/*
 * An item's picture. Its preview is a resource: an id and a version (Kotlin Longs, two 32-bit
 * halves). The game's images are at <host>/<id high 32 bits>/<low >> 16>/<low >> 8 & 255>/<low & 255>/
 * <version>/image.webp, every part in octal (e.g. 0/114/144/10/27006222040251).
 */
function itemPic(i) {
  const isLong = (v) => v && typeof v === 'object' && Object.values(v).length === 2 && Object.values(v).every((x) => typeof x === 'number');
  const find = (v, d) => { // the object holding the id and version Longs
    if (!v || typeof v !== 'object' || d > 3) return null;
    if (typeof v === 'string') return null;
    const longs = Object.values(v).filter(isLong);
    if (longs.length >= 2) return longs;
    for (const x of Object.values(v)) { const r = find(x, d + 1); if (r) return r; }
    return null;
  };
  if (typeof (i && i.preview) === 'string') return /^https?:/.test(i.preview) ? i.preview : null;
  const l = find(i && i.preview, 0);
  if (!l) return null;
  const [idLo, idHi] = Object.values(l[0]), [vLo, vHi] = Object.values(l[1]);
  const lo = idLo >>> 0, oct = (n) => n.toString(8);
  const version = ((BigInt(vHi >>> 0) << 32n) | BigInt(vLo >>> 0)).toString(8);
  if (!hud._resHost) { // the host the game's own item pictures come from
    const img = [...document.images].find((x) => /\/image\.(webp|png|svg)/.test(x.src));
    hud._resHost = img ? new URL(img.src).origin : 'https://s.eu.tankionline.com';
  }
  return `${hud._resHost}/${oct(idHi >>> 0)}/${oct(lo >>> 16)}/${oct((lo >>> 8) & 255)}/${oct(lo & 255)}/${version}/image.webp`;
}

// The overview hasn't mounted the game's menu styles yet. Use the same geometry
// and fonts for the extra tab and for the menu opened directly with 7.
const GARAGE_BAR_CSS = `
[data-tk-gbar] .tk-garage-menu {display:flex; align-items:center; justify-content:center; width:calc(100% - 6em); height:4em}
[data-tk-gbar] .tk-garage-tabs {display:flex; height:4em; padding-left:.2em; overflow-x:auto; scrollbar-width:none}
[data-tk-gbar] :is([data-tk-loadout-tab], .tk-garage-tabs > div) {display:flex; position:relative; align-items:center;
  justify-content:center; margin:0 1.25em; font:500 1em BaseFontBold,FallbackFontBold; text-transform:uppercase;
  color:white; white-space:nowrap; cursor:pointer; height:inherit}
[data-tk-gbar] :is([data-tk-loadout-tab], .tk-garage-tabs > div):is(:hover,.-activeMenu) {color:#76ff33}
[data-tk-gbar] [data-tk-loadout-tab].-activeMenu::after {content:""; position:absolute; bottom:0; width:100%;
  height:1px; background:#76ff33; box-shadow:0 0 .375em #76ff33; filter:drop-shadow(0 0 .375em #76ff33)}
`;

function garageOverviewMenu(names) {
  const key = text => h('div', { class:'-buttonQE' }, h('span', {}, text));
  const tabs = names.map(name => h('div', { class:'MenuComponentStyle-mainMenuItem' }, name));
  return h('div', { class:'tk-garage-menu' }, key('Q'), h('div', { class:'tk-garage-tabs' }, ...tabs), key('E'));
}

/** A: the tab bar again under the carousel (the mouse is down there); the carousel moves up for it. */
function garageBar() {
  // Keep the existing bar until the selected item page has mounted its carousel.
  if (garagePanel?.toTab != null) return;
  const menu = document.querySelector('.GarageMenuComponentStyle-garageMenuContainer .MenuComponentStyle-blockButtonsQECommunity');
  const list = document.querySelector('.ListItemsComponentStyle-itemsListContainer');
  let bar = document.querySelector('[data-tk-gbar]');
  const shifted = document.querySelector('[data-tk-gshift]');
  // the game's own bar at the top: invisible (still there, the copy clicks its tabs)
  let hide = document.getElementById('tk-gbar-css');
  if (settings.garageTools !== false && !hide) {
    hide = document.createElement('style');
    hide.id = 'tk-gbar-css';
    // (the lift is a rule, so a newly shown carousel is up there right away, no jump)
    hide.textContent = GARAGE_BAR_CSS + 'body:has([data-tk-gbar]) .GarageMenuComponentStyle-garageMenuContainer { visibility: hidden !important; }'
      + ' body:has([data-tk-gbar]) .PaintsCollectionComponentStyle-blockPaints,'
      + ' body:has([data-tk-gbar]) .ListItemsComponentStyle-itemsListContainer:not(.PaintsCollectionComponentStyle-blockPaints .ListItemsComponentStyle-itemsListContainer)'
      // (protection: the slots + UNEQUIP ALL sit right above the carousel, so they go up with it)
      + ', body:has([data-tk-gbar]) .GarageProtectionsComponentStyle-blockParametersProtection > :has(.GarageProtectionsComponentStyle-containerEquipmentCannon)'
      + ' { translate: 0 calc(-1 * var(--tk-glift, 0px)) !important; z-index: 3; }'
      // (moved up, the carousel lies in the tank preview's area: above it, so it takes clicks; and no
      // slide-in, which looked like a jump with the carousel up there)
      + ' body:has([data-tk-gbar]) .PaintsCollectionComponentStyle-blockPaints.-appearFromBottom,'
      + ' body:has([data-tk-gbar]) .PaintsCollectionComponentStyle-blockPaints .-appearFromBottom,'
      + ' body:has([data-tk-gbar]) .ListItemsComponentStyle-itemsListContainer.-appearFromBottom { animation: none !important; }';
    document.head.append(hide);
  } else if (settings.garageTools === false && hide) hide.remove();
  if (shifted) { shifted.style.translate = ''; shifted.removeAttribute('data-tk-gshift'); } // (0.1.97's way)
  if ((!garagePanel && (!menu || !list)) || settings.garageTools === false) {
    if (bar) bar.remove();
    return;
  }
  const items = garageTabs();
  const names = items.length ? items.map(t => t.textContent.trim()) :
    settings.garageTabNames || ['Turrets', 'Hulls', 'Grenades', 'Drones', 'Protection', 'Supplies', 'Paints'];
  const sig = [!!menu, !!garagePanel, items.findIndex(t => t.classList.contains('-activeMenu')), ...names].join('|');
  if (!bar) {
    bar = document.createElement('div');
    bar.setAttribute('data-tk-gbar', '');
    bar.style.cssText = 'position:fixed;z-index:5;display:flex;justify-content:center';
    for (const t of ['mousedown', 'pointerdown']) bar.addEventListener(t, (e) => e.stopPropagation());
    bar.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const m = document.querySelector('.GarageMenuComponentStyle-garageMenuContainer .MenuComponentStyle-blockButtonsQECommunity');
      const qe = e.target.closest('.-buttonQE'), tab = e.target.closest('.MenuComponentStyle-mainMenuItem');
      if (e.target.closest('[data-tk-loadout-tab]')) return openGaragePresets();
      if (qe) {
        const i = [...bar.querySelectorAll('.-buttonQE')].indexOf(qe);
        if (garagePanel) return garagePresetTab(i === 0 ? 6 : 0);
        if (garagePresetEdge(i === 0)) return openGaragePresets();
        m?.querySelectorAll('.-buttonQE')[i]?.click();
      } else if (tab) {
        const i = [...bar.querySelectorAll('.MenuComponentStyle-mainMenuItem')].indexOf(tab);
        if (garagePanel) return garagePresetTab(i);
        garageTabs()[i]?.click();
      }
    });
    document.body.append(bar);
  }
  if (bar._sig !== sig) { // a copy of the game's bar (its look); clicks go to the game's own tabs
    bar._sig = sig;
    bar.textContent = '';
    const copy = menu ? menu.cloneNode(true) : garageOverviewMenu(names);
    const first = copy.querySelector('.MenuComponentStyle-mainMenuItem');
    if (first && window.__tkNav?.garageStatus) {
      const tab = h('div', { 'data-tk-loadout-tab': '' }, 'Presets');
      if (garagePanel) {
        copy.querySelector('.-activeMenu')?.classList.remove('-activeMenu');
        copy.querySelector('.-menuItemActive')?.remove();
        tab.classList.add('-activeMenu');
      }
      first.before(tab);
    }
    copy.querySelectorAll('.MenuComponentStyle-mainMenuItem, .-buttonQE').forEach((x) => { x.style.cursor = 'pointer'; });
    bar.append(copy);
  }
  // the bar right above the info line at the bottom; the carousel (with the paints' rarity row) up
  // just enough to sit above it. (CSS translate, apart from the transform the game animates)
  const fs = parseFloat(getComputedStyle(menu || bar).fontSize) || 16;
  const mr = menu ? menu.getBoundingClientRect() : { left:3 * fs, width:innerWidth - 6 * fs, height:4 * fs };
  const gap = Math.round(0.3 * fs);
  const info = document.querySelector('.ClientInfoComponentStyle-container') || document.querySelector('.ClientInfoComponentStyle-main');
  const infoTop = info && info.getBoundingClientRect().height ? info.getBoundingClientRect().top : innerHeight;
  const barTop = Math.round(infoTop - gap - mr.height);
  const want = { left: `${Math.round(mr.left)}px`, top: `${barTop}px`, width: `${Math.round(mr.width)}px`, height: `${Math.round(mr.height)}px` };
  for (const k in want) if (bar.style[k] !== want[k]) bar.style[k] = want[k];
  if (garagePanel) {
    garagePanel.el.style.setProperty('--gp-nav', `${innerHeight - barTop + gap}px`);
    return;
  }
  // (z-index needs a positioned element: the carousel block gets position relative if it has none)
  const block = list.closest('.PaintsCollectionComponentStyle-blockPaints') || list;
  if (getComputedStyle(block).position === 'static') block.style.position = 'relative';
  const root = document.documentElement;
  const cur = parseFloat(root.style.getPropertyValue('--tk-glift')) || 0;
  const bottom0 = list.getBoundingClientRect().bottom + cur; // (where the game has it)
  const lift = Math.max(0, Math.round(bottom0 - (barTop - gap)));
  if (Math.abs(lift - cur) >= 1) root.style.setProperty('--tk-glift', `${lift}px`);
}

/**
 * B: your paint as a little box inside the Hulls card on the garage's main screen (top right, the
 * title is top left, devices and the upgrade arrow at the bottom), like the favourite in PLAY.
 * A click opens the paints with yours selected (not the hulls).
 */
function paintsCard() {
  document.querySelectorAll('[data-tk-paintcard]').forEach((x) => x.remove()); // (0.1.96-0.1.105's card)
  const box = document.querySelector('.MountedItemsStyle-containerBlockGarage');
  const cards = box ? [...box.querySelectorAll('.MountedItemsStyle-commonBlockForTurretsHulls')] : [];
  // the Hulls card: by the game's tab name if known, else the second of Turrets / Hulls
  const hullName = settings.garageTabNames && settings.garageTabNames[1];
  const hulls = (hullName && cards.find((c) => { const t = c.querySelector('h1'); return t && t.textContent.trim().toLowerCase() === String(hullName).trim().toLowerCase(); })) || cards[1];
  let pb = document.querySelector('[data-tk-paintbox]');
  const r = hulls && hulls.getBoundingClientRect();
  if (!hulls || !r.width || settings.garageTools === false) { if (pb) pb.remove(); return; }
  if (!pb) {
    pb = document.createElement('div');
    pb.setAttribute('data-tk-paintbox', '');
    // (the picture fills the box; a light frame like the device icons at the bottom of the card. A box of its own,
    // not inside the card: inside, hovering it lit the whole Hulls card up (0.1.199))
    pb.style.cssText = 'position:fixed;z-index:6;box-sizing:border-box;border-radius:.3em;overflow:hidden;cursor:pointer;'
      + 'background:rgba(191,213,255,.12) center/cover no-repeat;border:.125em solid rgba(191,213,255,.45);'
      + 'box-shadow:inset 0 0 0 1px rgba(0,0,0,.35);transition:border-color .12s, scale .18s ease-in-out;transform-origin:center';
    // (hover: the game's yellow frame of its garage cards, rgb(255, 204, 0), no glow; and a little bigger)
    pb.addEventListener('mouseenter', () => { pb.style.borderColor = 'rgb(255,204,0)'; pb.style.scale = '1.08'; });
    pb.addEventListener('mouseleave', () => { pb.style.borderColor = 'rgba(191,213,255,.45)'; pb.style.scale = '1'; });
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) pb.addEventListener(t, (e) => e.stopPropagation());
    pb.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openPaints(); });
    document.body.append(pb);
  }
  pb._host = hulls;
  paintBoxFollow();
  const paint = (garageData() || []).find((i) => i.category === 'PAINT' && i.mounted);
  const src = paint && itemPic(paint);
  const bg = src ? `url("${src}")` : 'none';
  if (pb._bg !== bg) { pb._bg = bg; pb.style.backgroundImage = bg; }
}
/*
 * The paint box on its card every frame while the card is there: top right inside it, its size in em of the card's
 * text (the game scales by font size). So it flies in with the card when the game slides the cards in (it used to be
 * placed once a pass: left behind, then jumping). And as see-through as the card: the game fades its cards in (his find
 * 0.2.25: the box stood there at full brightness before them). One getBoundingClientRect a frame, only on that screen.
 */
/** How much an element is faded by itself and everything around it (1 = not at all). The computed styles are live: kept. */
function fadeOf(el) {
  if (!el._tkFade || el._tkFade.parent !== el.parentElement) {
    const css = [];
    for (let x = el; x && x !== document.documentElement; x = x.parentElement) css.push(getComputedStyle(x));
    el._tkFade = { parent: el.parentElement, css };
  }
  return el._tkFade.css.reduce((a, c) => { const o = parseFloat(c.opacity); return Number.isFinite(o) ? a * o : a; }, 1);
}
function paintBoxFollow() {
  if (hud._pbFollow) return;
  const step = () => {
    const pb = document.querySelector('[data-tk-paintbox]');
    const card = pb && pb._host;
    if (!pb || !card || !card.isConnected) { hud._pbFollow = 0; return; }
    const r = card.getBoundingClientRect();
    const fs = parseFloat(getComputedStyle(card).fontSize) || 16;
    const inset = Math.round(0.6 * fs), w = Math.round(4.2 * fs), h = Math.round(2.8 * fs);
    const want = { left: `${Math.round(r.right - inset - w)}px`, top: `${Math.round(r.top + inset)}px`, width: `${w}px`, height: `${h}px`,
      opacity: String(Math.round(fadeOf(card) * 1000) / 1000) };
    for (const k in want) if (pb.style[k] !== want[k]) pb.style[k] = want[k];
    if (pb._presets?.isConnected) placeGaragePresets(pb._presets, r, want.opacity);
    hud._pbFollow = requestAnimationFrame(step);
  };
  step(); // (placed at once: a new box doesn't show in the corner for a frame)
}
/*
 * "TWEAKED" board over the game's logo on the main menu (0.2.11, his idea and sketch; setting tweakedBanner): a rough piece
 * of wood (PLANK_SVG) with the word carved in yellow, tilted up to the right over the logo's right part (plankLogo). When the
 * main menu is the first screen after the client starts or F5 it falls straight down into place once the main menu has
 * settled, bounces a little, and the logo shakes as it lands. Grows under the mouse, a click opens the F8 menu. Kept on the logo every frame (the header
 * slides in); gone under a game window, dimmed under a see-through layer (coverAt).
 */
const PLANK_TILT = -24;
// (it drops each time the main menu is the first screen after the client starts or F5, his wish; a battle first (F5 in a
// battle reconnects to it): not when the main menu comes later. hud._plankDone: dropped / not any more on this page)
// The board (viewBox 340 x 110, stretched to the box): an uneven outline with broken ends, wood shading across and along,
// grain lines clipped to it, a knot, a crack from the bottom edge, a nail at each end, a dark rim and a soft drop shadow.
const PLANK_SVG = '<svg viewBox="0 0 340 110" preserveAspectRatio="none" style="position:absolute;inset:-6% -2%;width:104%;height:112%;overflow:visible;'
  + 'filter:drop-shadow(0 .12em .18em rgba(0,0,0,.65))"><defs>'
  + '<linearGradient id="tkw1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c08d5a"/><stop offset=".45" stop-color="#a7743f"/><stop offset="1" stop-color="#7d522a"/></linearGradient>'
  + '<linearGradient id="tkw2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".22"/><stop offset=".18" stop-color="#000" stop-opacity="0"/>'
  + '<stop offset=".55" stop-color="#fff" stop-opacity=".05"/><stop offset=".85" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></linearGradient>'
  + '<clipPath id="tkwc"><path id="tkwp" d="M9 17 L27 11 L44 15 L70 9 L101 13 L133 7 L170 12 L205 6 L238 11 L268 7 L297 12 L322 9 L333 18 L327 31 L335 44 L329 58 L336 71 L328 84 L333 97 L309 102 '
  + 'L282 98 L250 104 L214 99 L178 105 L141 100 L104 104 L72 99 L43 104 L19 99 L7 92 L12 78 L4 66 L11 53 L5 40 L12 28 Z"/></clipPath></defs>'
  + '<g clip-path="url(#tkwc)"><rect width="340" height="110" fill="url(#tkw1)"/><rect width="340" height="110" fill="url(#tkw2)"/>'
  + '<g fill="none" stroke="#4e2f14" stroke-linecap="round" opacity=".45">'
  + '<path d="M0 24 C60 21 110 27 170 23 S280 20 340 25" stroke-width="1.6"/><path d="M14 36 C80 33 140 39 205 35" stroke-width="1.1"/>'
  + '<path d="M120 47 C180 45 250 50 340 46" stroke-width="1.3"/><path d="M0 58 C50 60 90 55 150 59" stroke-width="1"/>'
  + '<path d="M30 71 C110 68 170 74 250 70 S320 68 340 72" stroke-width="1.5"/><path d="M0 84 C70 86 130 81 190 85" stroke-width="1.1"/>'
  + '<path d="M170 93 C220 91 280 95 340 92" stroke-width="1.4"/></g>'
  + '<g fill="none" stroke="#4a2b11"><ellipse cx="262" cy="80" rx="15" ry="5.5" stroke-width="1.6" fill="#8a5a2c" fill-opacity=".7"/>'
  + '<ellipse cx="262" cy="80" rx="7" ry="2.4" stroke-width="1.1"/><path d="M228 79 C240 74 250 73 247 80 M277 81 C290 86 300 84 312 82" stroke-width="1.1" opacity=".6"/></g>'
  + '<path d="M96 104 L100 92 L97 86 L102 79" fill="none" stroke="#3b220c" stroke-width="1.4" stroke-linecap="round"/>'
  + '<rect width="340" height="110" fill="none" stroke="#fff3dc" stroke-opacity=".18" stroke-width="3" transform="translate(0 2)"/></g>'
  + '<use href="#tkwp" fill="none" stroke="#4a2a10" stroke-opacity=".8" stroke-width="1.6" stroke-linejoin="round"/>'
  + '<path d="M28 13 L44 17 L70 11 L101 15 L133 9 L170 14 L205 8 L238 13 L268 9 L297 14" fill="none" stroke="#f0c993" stroke-opacity=".35" stroke-width="1.4"/>'
  + '<g><circle cx="24" cy="56" r="5" fill="#59524a"/><circle cx="23" cy="55" r="3.4" fill="#a39b8f"/><circle cx="22.2" cy="54.2" r="1.2" fill="#e5dfd4"/>'
  + '<circle cx="316" cy="54" r="5" fill="#59524a"/><circle cx="315" cy="53" r="3.4" fill="#a39b8f"/><circle cx="314.2" cy="52.2" r="1.2" fill="#e5dfd4"/></g></svg>';
/*
 * The logo: only the main menu's, UserInfoContainerStyle-blockForIconTankiOnline > img (the iconTankiOnline picture; the
 * block is the bar's full width, the picture centred in it; from his outerHTML). No fallback: other screens' top bar titles
 * (BreadcrumbsComponentStyle-rootTitle, e.g. BATTLE LIST with its info icon) got the board (0.2.11).
 */
function plankLogo() {
  return [...document.querySelectorAll('.UserInfoContainerStyle-blockForIconTankiOnline img')].find((x) => x.getClientRects().length && /iconTankiOnline/i.test(x.src)) || null;
}
function tweakedPlank() {
  const logo = settings.tweakedBanner === false ? null : plankLogo();
  const r = logo && logo.getClientRects().length ? logo.getBoundingClientRect() : null;
  let p = document.querySelector('[data-tk-plank]');
  const cover = r && r.width > 20 ? coverAt(logo, r) : 'hidden';
  if (!hud._plankDone && accInBattle()) hud._plankDone = true; // (a battle came first)
  if (cover === 'hidden') { if (p) p.remove(); hud._plankSince = 0; return; }
  const dropped = !!hud._plankDone;
  if (!p) {
    // (the first time: only once the main menu stood still for a moment, so the fall is seen)
    if (!dropped) {
      const now = performance.now();
      if (!hud._plankSince) hud._plankSince = now;
      // (1 s, his tuning (0.2.12; 0.6 s before))
      const wait = 1000 - (now - hud._plankSince);
      if (wait > 0) { clearTimeout(hud._plankWait); hud._plankWait = setTimeout(() => { try { tweakedPlank(); } catch (e) { /* next tick */ } }, wait + 20); return; }
    }
    p = document.createElement('div');
    p.setAttribute('data-tk-plank', '');
    // (under the mouse it grows a little, smoothly; a click opens the F8 menu: 0.2.11, his wish)
    // (0.2.11, his wish after the first look: a rough piece of wood like a sign board (his picture), not a neat plank, not
    // cartoony: an SVG board with broken edges, grain, a knot, a crack and two nails; the letters burnt-in yellow on top)
    p.style.cssText = 'position:fixed;z-index:2147480000;box-sizing:border-box;display:flex;align-items:center;justify-content:center;cursor:pointer;'
      + 'scale:1;transition:scale .2s ease-out,filter .2s ease-out;'
      + `rotate:${PLANK_TILT}deg;`
      // (a carved sign's letters: Rockwell Extra Bold, a heavy slab serif (on his PC), Georgia if it's missing)
      + 'color:rgb(242,192,24);font-family:"Rockwell Extra Bold",Rockwell,Georgia,serif;font-weight:800;letter-spacing:.06em;'
      + 'white-space:nowrap;line-height:1;padding-left:.1em';
    // (engraved: yellow paint in cut letters: a dark edge inside the top (the cut's shadow), a light wood edge under it;
    // each letter a little tilted / shifted, cut by hand)
    const cut = [[-3, 0.02], [2, -0.03], [-1.5, 0.03], [3, -0.02], [-2, 0.02], [1.5, -0.03], [-2.5, 0.01]];
    const letters = [...'TWEAKED'].map((c, i) => `<b style="display:inline-block;font-weight:inherit;color:rgb(242,192,24)!important;-webkit-text-fill-color:rgb(242,192,24)!important;rotate:${cut[i][0]}deg;translate:0 ${cut[i][1]}em">${c}</b>`).join('');
    p.innerHTML = `${PLANK_SVG}<span style="position:relative;translate:0 -.07em;`
      + 'text-shadow:0 -.05em 0 rgba(38,19,4,.95),.03em -.03em .01em rgba(38,19,4,.7),0 .05em 0 rgba(255,226,168,.4),0 0 .12em rgba(60,30,6,.55)">'
      + `${letters}</span>`;
    p.addEventListener('mouseenter', () => { p.style.scale = '1.1'; p.style.filter = 'brightness(1.12)'; });
    p.addEventListener('mouseleave', () => { p.style.scale = '1'; p.style.filter = ''; });
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup']) p.addEventListener(t, (e) => e.stopPropagation());
    p.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (editLayer) return;
      if (panel) closeMenu(); else openMenu('home');
    });
    document.body.append(p);
    plankPlace(p, logo);
    plankFollow(p, logo);
    if (!dropped) {
      hud._plankDone = true;
      plankDrop(p, logo);
    }
  }
  p._logo = logo;
  if (p.inert !== (cover === 'loading')) p.inert = cover === 'loading';
  const op = cover === 'dim' ? '.35' : '';
  if (p.style.opacity !== op) p.style.opacity = op;
}
/** The plank on the logo: over its right part, its size from the logo's (the game scales its header). */
function plankPlace(p, logo) {
  const r = logo.getBoundingClientRect();
  // (a board, a bit taller than the first plank; the letters a little smaller in it)
  const w = Math.round(r.width * 0.68), h = Math.round(r.height * 0.47);
  // (a little further right than the first try, his wish; the letters as big as on the first plank again)
  const cx = r.left + r.width * 0.9, cy = r.top + r.height * 0.62;
  const want = { left: `${Math.round(cx - w / 2)}px`, top: `${Math.round(cy - h / 2)}px`, width: `${w}px`, height: `${h}px`, fontSize: `${Math.round(h * 0.47)}px` };
  for (const k in want) if (p.style[k] !== want[k]) p.style[k] = want[k];
}
function plankFollow(p) {
  if (p._follow) return;
  const step = () => {
    if (!p.isConnected || !p._logo || !p._logo.isConnected) { p._follow = 0; if (p.isConnected) p.remove(); return; }
    plankPlace(p, p._logo);
    p._follow = requestAnimationFrame(step);
  };
  p._follow = requestAnimationFrame(step);
}
/** The fall: straight down from above the screen, speeding up; on landing a little bounce and wobble, the logo shakes. */
function plankDrop(p, logo) {
  const r = p.getBoundingClientRect();
  const fall = Math.round(r.bottom + 60);
  const T = PLANK_TILT, dur = 950, hit = 0.5;
  p.animate([
    { offset: 0, translate: `0 ${-fall}px`, rotate: `${T}deg`, easing: 'cubic-bezier(.55,0,1,.45)' },
    { offset: hit, translate: '0 0', rotate: `${T}deg`, easing: 'ease-out' },
    { offset: 0.62, translate: '0 -.35em', rotate: `${T + 4}deg`, easing: 'ease-in' },
    { offset: 0.76, translate: '0 0', rotate: `${T - 2.5}deg`, easing: 'ease-out' },
    { offset: 0.88, translate: '0 0', rotate: `${T + 1}deg` },
    { offset: 1, translate: '0 0', rotate: `${T}deg` },
  ], { duration: dur, fill: 'backwards' });
  setTimeout(() => {
    if (!logo.isConnected) return;
    logo.animate([
      { translate: '0 0' }, { translate: '-4px 3px' }, { translate: '4px -2px' }, { translate: '-3px 1px' }, { translate: '2px -1px' }, { translate: '0 0' },
    ], { duration: 380, easing: 'ease-out' });
  }, Math.round(dur * hit));
}

// A manual action or a newer search owns the carousel immediately. The game's
// own tab click below is synthetic and must be allowed to finish.
function garageCancel() {
  if (!hud._paintWait && !hud._gsWait && !hud._centreWait && !hud._centreAgain && !hud._cardFrame) return;
  clearInterval(hud._paintWait);
  clearInterval(hud._gsWait);
  clearInterval(hud._centreWait);
  clearTimeout(hud._centreAgain);
  cancelAnimationFrame(hud._cardFrame);
  hud._paintWait = hud._gsWait = hud._centreWait = hud._centreAgain = hud._cardFrame = 0;
}
window.addEventListener('pointerdown', e => { if (e.isTrusted) garageCancel(); }, true);
window.addEventListener('wheel', e => { if (e.isTrusted) garageCancel(); }, { capture: true, passive: true });
window.addEventListener('keydown', e => {
  if (['Escape', 'KeyQ', 'KeyE', 'ArrowLeft', 'ArrowRight'].includes(e.code)) garageCancel();
}, true);
window.addEventListener('blur', garageCancel);

/** Opens the Paints view: with the equipped paint (the game's GoToGarageAndSelectItem), else via the tabs. */
function openPaints() {
  garageCancel();
  const nav = window.__tkNav, store = lobbyStore();
  const paint = (garageData() || []).find((i) => i.category === 'PAINT' && i.mounted);
  if (paint && nav && nav.garageGo && store) {
    try {
      // (that action leaves nothing to go back to: back went to the lobby, his find 0.2.25. The overview put into the
      // back history first, as the game's own cards do)
      const now = screenNow(store);
      if (now && screenName(now) === 'Garage') store.cas(nav.goTo(now));
      store.cas(nav.garageGo(paint.item));
      return;
    } catch (e) { hud.warn('open paints', e); }
  }
  const like = document.querySelector('.MountedItemsStyle-commonBlockForTurretsHulls');
  if (!like) return;
  like.click();
  const started = Date.now();
  clearInterval(hud._paintWait);
  hud._paintWait = setInterval(() => {
    const tabs = garageTabs();
    if (tabs[6]) { clearInterval(hud._paintWait); tabs[6].click(); } else if (Date.now() - started > 3000) clearInterval(hud._paintWait);
  }, 50);
}

/*
 * C: item search above the carousel (right) for turrets, hulls, protection and paints: suggestions
 * in a scrollable list; paints of any rarity and protection by name or type (its text) too.
 * Turrets and hulls are searched together (either tab; a tag says which, the open tab's first).
 * Turrets / hulls you don't have can't be opened (the game shows them as "?"): said so.
 * Paints show their rarity (the game's filter colours) and the favourite star instead of a level.
 */
// both turrets and hulls in either of their tabs
const searchCats = (cat) => (cat === 'WEAPON' || cat === 'ARMOR' ? ['WEAPON', 'ARMOR'] : [cat]);
// the paints' rarity filter colours (its diamonds), the favourite star's yellow
const RARITY_COL = { COMMON: '#c9d6ff', UNCOMMON: '#76ff33', RARE: '#1cd3ff', EPIC: '#a97dff', LEGENDARY: '#ffc400', SPECIAL: '#ff4141', EXOTIC: '#ff4141' };
const RARITY_ICON = (col) => `<svg viewBox="0 0 10 10" style="width:.8em;height:.8em;display:block"><path d="M5 0L10 5L5 10L0 5Z" fill="${col}"/></svg>`;
const FAV_ICON = '<svg viewBox="0 0 24 24" style="width:.95em;height:.95em;display:block"><path d="M12 2.2l2.95 6.6 7.2.7-5.43 4.83 1.6 7.07L12 17.7l-6.32 3.7 1.6-7.07L1.85 9.5l7.2-.7z" fill="#ffb800"/></svg>';
function garageSearch() {
  const list = document.querySelector('.ListItemsComponentStyle-itemsListContainer');
  const idx = garageTabIndex();
  const cat = G_TAB_CAT[idx];
  let box = document.querySelector('[data-tk-gsearch]');
  // (the tab names, for the Paints card's title)
  const tabs = garageTabs();
  if (tabs.length >= 7) { const names = tabs.map((t) => t.textContent.trim()); if (JSON.stringify(names) !== JSON.stringify(settings.garageTabNames || null)) { settings.garageTabNames = names; save(); } }
  if (!list || !cat || settings.garageTools === false) { if (box) { box.remove(); closeSuggest(); } return; }
  if (!box) {
    box = document.createElement('div');
    box.setAttribute('data-tk-gsearch', '');
    box.style.cssText = 'position:fixed;z-index:6;display:flex;align-items:center;box-sizing:border-box;border-radius:.375em;'
      + 'background:rgba(2,14,22,.72);border:1px solid rgba(255,255,255,.3);font-family:RubikRegular,sans-serif;transition:border-color .15s';
    const input = document.createElement('input');
    input.setAttribute('data-tk-input', '');
    input.type = 'text';
    input.spellcheck = false;
    input.style.cssText = 'flex:1;min-width:0;height:100%;box-sizing:border-box;padding:0 .2em 0 .7em;border:0;outline:0;background:transparent;color:#fff;font:inherit;font-size:.85em';
    const icon = document.createElement('span');
    icon.style.cssText = 'flex:none;width:2em;height:100%;padding:0 .5em;box-sizing:border-box;color:rgba(255,255,255,.75);display:flex;align-items:center';
    icon.innerHTML = LINK_ICON;
    box.append(input, icon);
    for (const t of ['mousedown', 'pointerdown', 'click']) box.addEventListener(t, (e) => e.stopPropagation());
    input.addEventListener('input', () => { garageCancel(); suggest(box); });
    input.addEventListener('focus', () => { if (input.value.trim()) suggest(box); });
    input.addEventListener('blur', () => garageBlur(input, '[data-tk-gsuggest]'));
    input._onEscape = () => { if (document.querySelector('[data-tk-gsuggest]')) closeSuggest(); else { input.value = ''; input.blur(); } };
    input._onEnter = () => { const s = document.querySelector('[data-tk-gsuggest]'); if (s && s._pick) s._pick(); };
    input._onKey = (e) => {
      const s = document.querySelector('[data-tk-gsuggest]');
      if (!s || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      e.preventDefault();
      s._move(e.key === 'ArrowDown' ? 1 : -1);
    };
    document.body.append(box);
  }
  // (the text stays when going between the turrets and hulls tabs: one search for both)
  const grp = searchCats(cat).join();
  if (box._grp !== grp) { box._grp = grp; box.querySelector('input').value = ''; closeSuggest(); }
  const changed = box._cat !== cat;
  box._cat = cat;
  const names = { WEAPON: 'turrets and hulls', ARMOR: 'turrets and hulls', RESISTANCE_MODULE: 'protection modules', PAINT: 'paints' };
  const ph = `Search ${names[cat]}`;
  const input = box.querySelector('input');
  if (input.placeholder !== ph && !box._sayTimer) input.placeholder = ph;
  // right above the carousel (paints: above their rarity row), right-aligned, 18em wide
  const anchor = list.closest('.PaintsCollectionComponentStyle-blockPaints') || list;
  const ar = anchor.getBoundingClientRect(), lr = list.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(list).fontSize) || 16;
  const h = Math.round(2.2 * fs), w = Math.min(innerWidth - 16, Math.round(18 * fs));
  const left = Math.max(8, Math.min(innerWidth - w - 8, Math.round(lr.right - w - fs)));
  const top = Math.max(8, Math.min(innerHeight - h - 8, Math.round(ar.top - h - 0.6 * fs)));
  const want = { left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px', fontSize: fs + 'px' };
  for (const k in want) if (box.style[k] !== want[k]) box.style[k] = want[k];
  if (changed && input === document.activeElement && input.value.trim()) suggest(box);
  else garagePlace(box, document.querySelector('[data-tk-gsuggest]'), false);
}
function garageBlur(input, selector) {
  const pane = document.querySelector(selector);
  if (pane) setTimeout(() => { if (document.activeElement !== input) pane.remove(); }, 150);
}
function garagePlace(box, pane, below) {
  if (!pane) return;
  const r = box.getBoundingClientRect();
  const w = Math.min(innerWidth - 16, Math.max(Math.round(r.width), below ? 300 : 220));
  const up = Math.floor(r.top - 14), down = Math.floor(innerHeight - r.bottom - 14);
  if ((below ? down : up) < 120) below = down > up;
  const style = {
    width: w + 'px', left: Math.max(8, Math.min(innerWidth - w - 8, Math.round(r.left))) + 'px',
    top: below ? Math.round(r.bottom + 6) + 'px' : 'auto',
    bottom: below ? 'auto' : Math.round(innerHeight - r.top + 6) + 'px',
    maxHeight: Math.max(0, Math.min(below ? down : up, Math.floor(innerHeight * 0.5))) + 'px',
  };
  for (const k in style) if (pane.style[k] !== style[k]) pane.style[k] = style[k];
}
/*
 * Search in a turret's / hull's AUGMENTS, SKINS and SHOT COLOR (the garage's sub-screen with the grid
 * SkinsAndAlterationsStyle-SkinsVerticalComponent; cards have their name in SkinCellStyle-nameDevices, locked ones
 * ("?") none). The field sits left of the tab row's Q (outside the row: the tabs stay centred), in the look of the
 * item search. Typing hides the cards that don't match (all words, anywhere in the name; locked ones while
 * searching), Enter picks the first match (the card's own click), Esc empties the field. A new tab: an empty field.
 */
function altSearch() {
  const grid = document.querySelector('.SkinsAndAlterationsStyle-SkinsVerticalComponent');
  const row = grid && document.querySelector('.GarageCommonStyle-garageContainer .MenuComponentStyle-blockButtonsQECommunity');
  const q = row && row.querySelector('.-buttonQE');
  let box = document.querySelector('[data-tk-asearch]');
  if (!grid || !q || settings.garageTools === false) {
    if (box) box.remove();
    altCloseSuggest(); altFilter(null, '');
    document.querySelectorAll('[data-tk-alocksum]').forEach((e) => e.remove());
    document.querySelectorAll('[data-tk-alock]').forEach((e) => e.removeAttribute('data-tk-alock'));
    return;
  }
  if (!document.getElementById('tk-asearch-css')) {
    const st = document.createElement('style');
    st.id = 'tk-asearch-css';
    st.textContent = '[data-tk-ahide], [data-tk-alock] { display: none !important; } [data-tk-alocksum] { order: 99999; cursor: default !important; }';
    document.head.appendChild(st);
  }
  if (!box) {
    box = document.createElement('div');
    box.setAttribute('data-tk-asearch', '');
    box.style.cssText = 'position:fixed;z-index:6;display:flex;align-items:center;box-sizing:border-box;border-radius:.375em;'
      + 'background:rgba(2,14,22,.72);border:1px solid rgba(255,255,255,.3);font-family:RubikRegular,sans-serif;transition:border-color .15s';
    const input = document.createElement('input');
    input.setAttribute('data-tk-input', '');
    input.type = 'text';
    input.spellcheck = false;
    input.style.cssText = 'flex:1;min-width:0;height:100%;box-sizing:border-box;padding:0 .2em 0 .7em;border:0;outline:0;background:transparent;color:#fff;font:inherit;font-size:.85em';
    const icon = document.createElement('span');
    icon.style.cssText = 'flex:none;width:2em;height:100%;padding:0 .5em;box-sizing:border-box;color:rgba(255,255,255,.75);display:flex;align-items:center';
    icon.innerHTML = LINK_ICON;
    box.append(input, icon);
    for (const t of ['mousedown', 'pointerdown', 'click']) box.addEventListener(t, (e) => e.stopPropagation());
    const run = () => {
      const g = document.querySelector('.SkinsAndAlterationsStyle-SkinsVerticalComponent');
      if (g) g.scrollTop = 0;
      altFilter(g, input.value);
      // (the "<n> more to unlock" card goes with the first letter, not with the next pass)
      if (g) altLocked(g, !!input.value.trim());
      altSuggest(box);
    };
    input.addEventListener('input', run);
    input.addEventListener('focus', () => { if (input.value.trim()) altSuggest(box); });
    input.addEventListener('blur', () => garageBlur(input, '[data-tk-asuggest]'));
    input._onEscape = () => {
      if (document.querySelector('[data-tk-asuggest]')) altCloseSuggest();
      else if (input.value) { input.value = ''; run(); } else input.blur();
    };
    input._onEnter = () => { const s = document.querySelector('[data-tk-asuggest]'); if (s && s._pick) s._pick(); };
    input._onKey = (e) => {
      const s = document.querySelector('[data-tk-asuggest]');
      if (!s || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
      e.preventDefault();
      s._move(e.key === 'ArrowDown' ? 1 : -1);
    };
    document.body.append(box);
  }
  const input = box.querySelector('input');
  // (another tab: its own names, an empty field)
  const act = row.querySelector('.-activeMenu');
  const tab = act ? act.textContent.trim() : '';
  if (box._tab !== tab) { box._tab = tab; input.value = ''; altCloseSuggest(); }
  // (the list follows the field: under it)
  const pane = document.querySelector('[data-tk-asuggest]');
  const ph = tab ? `Search ${tab.toLowerCase()}` : 'Search';
  if (input.placeholder !== ph) input.placeholder = ph;
  // (the cards come and go with the game's redraws: the filter again every pass)
  const n = altFilter(grid, input.value);
  altLocked(grid, !!input.value.trim());
  const col = input.value.trim() && !n ? 'rgba(255,102,102,.85)' : 'rgba(255,255,255,.3)';
  // left of Q, its middle on the row's, 16em wide (the tab row's text size)
  const qr = q.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(row).fontSize) || 16;
  const h = Math.round(2.2 * fs), room = Math.floor(qr.left - 1.2 * fs - 8);
  const wrap = room < 120;
  const w = Math.min(innerWidth - 16, Math.round(16 * fs), wrap ? innerWidth : room);
  const left = wrap ? 8 : room + 8 - w;
  const y = wrap ? row.getBoundingClientRect().bottom + 6 : qr.top + qr.height / 2 - h / 2;
  const want = { left: left + 'px', top: Math.max(8, Math.min(innerHeight - h - 8, Math.round(y))) + 'px', width: w + 'px', height: h + 'px', fontSize: fs + 'px', borderColor: col };
  for (const k in want) if (box.style[k] !== want[k]) box.style[k] = want[k];
  garagePlace(box, pane, true);
}
function altCloseSuggest() { document.querySelectorAll('[data-tk-asuggest]').forEach((e) => e.remove()); }
/*
 * The locked cards (a "?" each, no name) hidden; one card in their look at the end of the grid instead: "<n> more to
 * unlock" (a copy of one of them, CSS order puts it last whatever the game adds). Not while searching.
 */
function altLocked(grid, searching) {
  const locked = [], own = grid.querySelector(':scope > [data-tk-alocksum]');
  for (const c of grid.children) {
    if (c === own) continue;
    const isLocked = !c.querySelector('.SkinCellStyle-nameDevices') && !!c.querySelector('img[src*="unavailable"]');
    if (isLocked) locked.push(c);
    if (isLocked !== c.hasAttribute('data-tk-alock')) c.toggleAttribute('data-tk-alock', isLocked);
  }
  if (!locked.length) { if (own) own.remove(); return; }
  let sum = own;
  if (!sum) {
    sum = locked[0].cloneNode(true);
    sum.removeAttribute('data-tk-alock');
    sum.removeAttribute('data-tk-ahide');
    sum.setAttribute('data-tk-alocksum', '');
    const label = document.createElement('p');
    label.className = 'SkinCellStyle-nameDevices';
    label.setAttribute('data-tk-alocktext', '');
    sum.prepend(label);
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click']) sum.addEventListener(t, (e) => { e.stopPropagation(); e.preventDefault(); });
    grid.append(sum);
  }
  const text = `${locked.length} more to unlock`;
  const label = sum.querySelector('[data-tk-alocktext]');
  if (label && label.textContent !== text) label.textContent = text;
  
  sum.toggleAttribute('data-tk-ahide', searching);
}
/** A card of the grid as a suggestion: name, picture, rarity, equipped / price / owned. */
function altCard(c) {
  if (c.hasAttribute('data-tk-alocksum')) return null;
  const nameEl = c.querySelector('.SkinCellStyle-nameDevices');
  const name = nameEl ? nameEl.textContent.trim() : '';
  if (!name) return null;
  const img = c.querySelector('img.SkinCellStyle-iconCell');
  const rc = c.querySelector('[class*="SkinCellComponentStyle-gradientCategoryDevices-"]');
  const m = rc && /SkinCellComponentStyle-gradientCategoryDevices-([A-Z_]+)/.exec(rc.className);
  const price = c.querySelector('.SquarePriceButtonComponentStyle-priceStyle');
  return {
    name,
    pic: img && !/unavailable\./.test(img.src) ? img.src : null,
    rarity: m ? m[1] : null,
    mounted: !!c.querySelector('.SkinCellStyle-mountIcon'),
    price: price ? price.textContent.replace(/\s+/g, ' ').trim() : null,
    // (rubies or crystals: from the coin icon's picture)
    coin: (() => {
      const ic = price && price.querySelector('[class*="iconCoin"]');
      const bg = ic ? getComputedStyle(ic).backgroundImage : '';
      return /ruby/i.test(bg) ? 'ruby' : /crystal/i.test(bg) ? 'crystal' : null;
    })(),
  };
}
/** The grid's card with this name (looked up again when picked: the game redraws its cards). */
const altCardNamed = (name) => [...document.querySelectorAll('.SkinsAndAlterationsStyle-SkinsVerticalComponent > *')]
  .find((c) => { const n = c.querySelector('.SkinCellStyle-nameDevices'); return n && n.textContent.trim() === name; });
/**
 * Suggestions under the field: the matching cards (best match first: names starting with the text, then the grid's
 * order) with picture, rarity and state; arrow keys move, Enter / a click picks: the field empties, all cards show
 * again, the picked card scrolls into the middle and gets the game's own click (selected, its description on the left).
 */
function altSuggest(box) {
  altCloseSuggest();
  const input = box.querySelector('input');
  const q = input.value.trim().toLowerCase();
  const grid = document.querySelector('.SkinsAndAlterationsStyle-SkinsVerticalComponent');
  if (!q || !grid) return;
  const words = q.split(/\s+/);
  const hits = [...grid.children].map(altCard).filter((x) => x && words.every((w) => x.name.toLowerCase().includes(w)))
    .map((x, n) => ({ x, n, r: x.name.toLowerCase().startsWith(q) ? 0 : 1 })).sort((a, b) => a.r - b.r || a.n - b.n).map((h) => h.x);
  const pane = document.createElement('div');
  pane.setAttribute('data-tk-asuggest', '');
  pane.style.cssText = 'position:fixed;z-index:2147482000;'
    + 'max-height:52vh;overflow-y:auto;box-sizing:border-box;padding:.3em 0;border-radius:.375em;background:rgba(0,25,38,.97);'
    + 'border:1px solid rgba(255,255,255,.12);box-shadow:0 .5em 1.5em rgba(0,0,0,.5);font-family:RubikRegular,sans-serif;font-size:14px;color:#fff;scrollbar-width:thin';
  if (!hits.length) {
    const none = document.createElement('div');
    none.textContent = 'Nothing found';
    none.style.cssText = 'padding:.6em 1em;color:rgba(255,255,255,.5)';
    pane.append(none);
  }
  const rows = [];
  let at = 0;
  // (picked: its whole name in the field, so the grid shows just that card; selected with the game's own click)
  const pick = (h) => {
    if (!grid.isConnected || !pane.isConnected) { pane.remove(); return; }
    input.value = h.name; input.blur(); altCloseSuggest();
    grid.scrollTop = 0;
    altFilter(grid, h.name);
    const card = altCardNamed(h.name);
    if (card) pressCard(card);
  };
  hits.slice(0, 80).forEach((h, n) => {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:.7em;padding:.35em .8em;cursor:pointer';
    const pic = document.createElement('span');
    pic.style.cssText = `flex:none;width:2.6em;height:2.6em;background:${h.pic ? `url("${h.pic}") center/contain no-repeat` : 'rgba(255,255,255,.05)'};border-radius:.25em`;
    const txt = document.createElement('span');
    txt.style.cssText = 'flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.25';
    const nm = document.createElement('span');
    nm.textContent = h.name;
    nm.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600';
    const sub = document.createElement('span');
    sub.style.cssText = 'display:flex;align-items:center;gap:.4em;font-size:.8em;color:rgba(255,255,255,.55);white-space:nowrap;overflow:hidden';
    // (the rarity shows in the picture's frame: only the state here)
    const state = document.createElement('span');
    state.textContent = h.mounted ? 'Equipped' : h.price ? h.price : 'Owned';
    if (h.mounted) state.style.color = 'rgb(118,255,51)';
    else if (h.price && h.coin) state.style.color = h.coin === 'ruby' ? '#ff6b6b' : '#4fd8ff';
    sub.append(state);
    txt.append(nm, sub);
    row.append(pic, txt);
    row.addEventListener('mouseenter', () => { at = n; mark(); });
    row.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    row.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); pick(h); });
    rows.push(row);
    pane.append(row);
  });
  const mark = () => rows.forEach((r, n) => { r.style.background = n === at ? 'rgba(255,255,255,.08)' : ''; });
  pane._move = (d) => { if (!rows.length) return; at = (at + d + rows.length) % rows.length; mark(); rows[at].scrollIntoView({ block: 'nearest' }); };
  pane._pick = () => { if (hits[at]) pick(hits[at]); };
  mark();
  for (const t of ['mousedown', 'pointerdown', 'wheel']) pane.addEventListener(t, (e) => e.stopPropagation());
  garagePlace(box, pane, true);
  document.body.append(pane);
}
/** Cards of `grid` not matching `text` hidden (none: all shown again). -> how many match. */
function altFilter(grid, text) {
  const words = String(text || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const cards = grid ? [...grid.children] : [...document.querySelectorAll('[data-tk-ahide]')];
  let n = 0;
  for (const c of cards) {
    if (c.hasAttribute('data-tk-alocksum')) continue; // (altLocked's own card)
    let hide = false;
    if (grid && words.length) {
      const name = c.querySelector('.SkinCellStyle-nameDevices');
      const t = name ? name.textContent.toLowerCase() : '';
      hide = !t || !words.every((w) => t.includes(w));
    }
    if (!hide && grid) n++;
    if (hide !== c.hasAttribute('data-tk-ahide')) c.toggleAttribute('data-tk-ahide', hide);
  }
  return n;
}
function closeSuggest() { document.querySelectorAll('[data-tk-gsuggest]').forEach((e) => e.remove()); }
function suggest(box) {
  closeSuggest();
  const input = box.querySelector('input');
  const q = input.value.trim().toLowerCase();
  if (!q) return;
  const cat = box._cat;
  const cats = searchCats(cat);
  const words = q.split(/\s+/);
  const textOf = (i) => {
    let t = String(i.name || '');
    if (i.category === 'RESISTANCE_MODULE') { try { t += ` ${(i.types || []).join(' ')} ${i.description || ''} ${String(i.properties || '')}`; } catch (e) { /* name only */ } }
    return t.toLowerCase();
  };
  // a protection's type for the suggestion: "Badger (Freeze)" (the game's "Freeze resistance", shortened)
  const shown = (i) => {
    const ty = (i.types || []).map((x) => String(x).replace(/\s+resistance$/i, '').trim()).filter(Boolean);
    return ty.length ? `${i.name} (${ty.join(', ')})` : String(i.name);
  };
  // one per name (and kind): the equipped one, else the highest modification you own, else the first
  const keyOf = (i) => `${i.category}|${String(i.name).toLowerCase()}`;
  const best = new Map(), topMod = new Map();
  for (const i of garageData() || []) {
    if (!cats.includes(i.category) || !i.name || i.visible === false) continue;
    const k = keyOf(i);
    if (typeof i.mod === 'number') topMod.set(k, Math.max(topMod.get(k) ?? -1, i.mod));
    const b = best.get(k);
    const score = (x) => (x.mounted ? 2 : 0) + (x.owned ? 1 : 0);
    if (!b || score(i) > score(b) || (score(i) === score(b) && i.owned && (i.mod ?? 0) > (b.mod ?? 0))) best.set(k, i);
  }
  // the level as its card shows it: "MK1-0" (turrets, hulls), "LVL-16" (protection), "MAX" (top
  // level of the last modification); only for items you own. Paints have none (they can't be upgraded).
  const levelOf = (i) => {
    if (!i.owned || typeof i.level !== 'number' || i.category === 'PAINT') return null;
    const lastMod = typeof i.mod !== 'number' || i.mod >= (topMod.get(keyOf(i)) ?? -1);
    if (i.maxLevel && lastMod) return { text: 'MAX', max: true };
    if (i.category === 'WEAPON' || i.category === 'ARMOR') return { text: `MK${(i.mod || 0) + 1}-${i.level}` };
    return { text: `LVL-${i.level}` };
  };
  // best match first; then the open tab's kind; then by name
  const hits = [...best.values()].filter((i) => { const t = textOf(i); return words.every((w) => t.includes(w)); })
    .map((i) => { const n = String(i.name).toLowerCase(); return { i, r: n.startsWith(q) ? 0 : n.includes(q) ? 1 : 2, o: i.category === cat ? 0 : 1 }; })
    .sort((a, b) => a.r - b.r || a.o - b.o || String(a.i.name).localeCompare(String(b.i.name))).map((x) => x.i);
  const pane = document.createElement('div');
  pane.setAttribute('data-tk-gsuggest', '');
  pane.style.cssText = 'position:fixed;z-index:2147482000;'
    + 'max-height:46vh;overflow-y:auto;box-sizing:border-box;padding:.3em 0;border-radius:.375em;background:rgba(0,25,38,.97);'
    + 'border:1px solid rgba(255,255,255,.12);box-shadow:0 .5em 1.5em rgba(0,0,0,.5);font-family:RubikRegular,sans-serif;font-size:14px;color:#fff;scrollbar-width:thin';
  if (!hits.length) {
    const none = document.createElement('div');
    none.textContent = 'Nothing found';
    none.style.cssText = 'padding:.6em 1em;color:rgba(255,255,255,.5)';
    pane.append(none);
  }
  const rows = [];
  let at = 0;
  const lockedKind = (i) => i.category === 'WEAPON' || i.category === 'ARMOR';
  const pick = (i) => {
    if (!pane.isConnected || !box.isConnected || (lockedKind(i) && !i.owned)) return;
    garageCancel();
    input.value = ''; input.blur(); closeSuggest();
    const viaGame = () => {
      const nav = window.__tkNav, store = lobbyStore();
      try { store.cas(nav.garageGo(i.item)); } catch (e) { hud.warn('garage search', e); return; }
      centreCard(i.name, i);
    };
    // turrets / hulls: their card in the carousel stands for one of several modifications, so the
    // card itself is clicked (as by hand: selected and marked); the rest through the game's action.
    // The other kind's: its tab first (as by hand), then its card once that carousel is there.
    if (lockedKind(i)) {
      const key = String(i.name).toLowerCase();
      const tabAt = i.category === 'WEAPON' ? 0 : 1;
      const findCard = () => [...document.querySelectorAll('.ListItemsComponentStyle-itemsListContainer .garage-item')]
        .find(c => [c, ...c.querySelectorAll('*')].some(el => el.textContent.trim().toLowerCase() === key));
      if (garageTabIndex() === tabAt) { const card = findCard(); if (card) tapCard(card); else viaGame(); return; }
      const tab = garageTabs()[tabAt];
      if (!tab) { viaGame(); return; }
      const from = garageTabIndex();
      tab.click();
      const started = Date.now();
      let open = false;
      clearInterval(hud._gsWait);
      hud._gsWait = setInterval(() => {
        const now = garageTabIndex(), card = now === tabAt && findCard();
        // (gone somewhere else meanwhile: over. It pulled you back there up to 2.5 s later, found by the live test 0.2.25)
        if (!box.isConnected || (now !== tabAt && (open || now !== from))) { clearInterval(hud._gsWait); return; }
        open = now === tabAt;
        if (card) { clearInterval(hud._gsWait); tapCard(card); } else if (Date.now() - started > 2500) { clearInterval(hud._gsWait); if (open) viaGame(); }
      }, 50);
      return;
    }
    viaGame();
  };
  const kindName = { WEAPON: 'Turret', ARMOR: 'Hull' };
  hits.slice(0, 80).forEach((i, n) => {
    const row = document.createElement('div');
    const locked = lockedKind(i) && !i.owned;
    row.style.cssText = `display:flex;align-items:center;gap:.6em;padding:.35em .8em;cursor:${locked ? 'default' : 'pointer'};${locked ? 'opacity:.55' : ''}`;
    const pic = document.createElement('span');
    const src = itemPic(i);
    pic.style.cssText = `flex:none;width:3.2em;height:2.2em;background:${src ? `url("${src}") center/contain no-repeat` : 'rgba(255,255,255,.05)'};border-radius:.25em`;
    const txt = document.createElement('span');
    txt.style.cssText = 'flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.2';
    const nm = document.createElement('span');
    nm.textContent = shown(i);
    nm.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600';
    const lv = levelOf(i);
    if (lv) { // (like the card: the level lighter after the name, MAX green)
      const t = document.createElement('span');
      t.textContent = ` ${lv.text}`;
      t.style.cssText = `font-weight:400;color:${lv.max ? 'rgb(118,255,51)' : 'rgba(255,255,255,.6)'}`;
      nm.append(t);
    }
    // paints: the rarity diamond and, for favourites, the star right after the name
    const col = i.category === 'PAINT' && RARITY_COL[String(i.rarity || '').toUpperCase()];
    const head = document.createElement('span');
    head.style.cssText = 'display:flex;align-items:center;gap:.35em;min-width:0';
    head.append(nm);
    nm.style.minWidth = '0';
    if (col) {
      const d = document.createElement('span');
      d.style.cssText = 'flex:none';
      
      d.innerHTML = RARITY_ICON(col);
      head.append(d);
    }
    if (i.category === 'PAINT' && i.favorite) {
      const s = document.createElement('span');
      s.style.cssText = 'flex:none';
      
      s.innerHTML = FAV_ICON;
      head.append(s);
    }
    const sub = document.createElement('span');
    sub.style.cssText = 'font-size:.8em;color:rgba(255,255,255,.55);white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    const rarityText = i.rarity && !col ? ` · ${String(i.rarity).toLowerCase()}` : '';
    sub.textContent = locked ? 'You don’t have this item yet' : i.mounted ? 'Equipped' : i.owned ? 'Owned' : `Not owned${rarityText}`;
    txt.append(head, sub);
    row.append(pic, txt);
    // turrets and hulls searched together: which one it is, on the right
    if (cats.length > 1 && kindName[i.category]) {
      const tag = document.createElement('span');
      tag.textContent = kindName[i.category];
      tag.style.cssText = 'flex:none;font-size:.72em;letter-spacing:.04em;text-transform:uppercase;color:rgba(191,213,255,.75);'
        + 'border:1px solid rgba(191,213,255,.25);border-radius:.3em;padding:.1em .45em';
      row.append(tag);
    }
    row.addEventListener('mouseenter', () => { at = n; mark(); });
    row.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); });
    row.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); pick(i); });
    rows.push(row);
    pane.append(row);
  });
  const mark = () => rows.forEach((r, n) => { r.style.background = n === at ? 'rgba(255,255,255,.08)' : ''; });
  pane._move = (d) => { if (!rows.length) return; at = (at + d + rows.length) % rows.length; mark(); rows[at].scrollIntoView({ block: 'nearest' }); };
  pane._pick = () => { if (hits[at]) pick(hits[at]); };
  mark();
  for (const t of ['mousedown', 'pointerdown']) pane.addEventListener(t, (e) => e.stopPropagation());
  garagePlace(box, pane, false);
  document.body.append(pane);
}
/**
 * After the game's own "go to item" (paints, protection): it selects the item but doesn't scroll the
 * carousel, so its card is scrolled to the middle, as a tapped card is. Found by its name (a text of
 * its own equal to it: "Prodigi" isn't "Prodigy 2.0") or, for cards without a name (paints, since update #850), by
 * its picture (the item's preview, itemPic: same path); once the carousel shows it; once more a moment later in case
 * the game was still settling its list.
 */
function centreCard(name, item = null) {
  const key = String(name || '').trim().toLowerCase();
  const path = (u) => { try { return u ? new URL(u, location.href).pathname : null; } catch (e) { return null; } };
  const pic = item ? path(itemPic(item)) : null;
  if (!key && !pic) return;
  const find = () => [...document.querySelectorAll('.ListItemsComponentStyle-itemsListContainer .garage-item')]
    .find((c) => (key && [...c.querySelectorAll('*')].some((x) => !x.children.length && x.textContent.trim().toLowerCase() === key))
      || (pic && [...c.querySelectorAll('img')].some((im) => path(im.src) === pic)));
  const started = Date.now();
  clearInterval(hud._centreWait);
  hud._centreWait = setInterval(() => {
    const card = find();
    if (card) {
      clearInterval(hud._centreWait);
      card.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'auto' });
      hud._centreAgain = setTimeout(() => { const again = find(); if (again) again.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'auto' }); }, 300);
    } else if (Date.now() - started > 2500) clearInterval(hud._centreWait);
  }, 50);
}
/*
 * A card pressed like by the mouse, once: pointer / mouse down and up, then the click, on what lies under its middle
 * (one frame later: the grid has just been filtered). The augment grid ignored a bare click(). Selects only: equipping
 * is the game's Space / button. The game takes two presses within 0.5 s as a double-click (= equip): the same card
 * isn't pressed again within 0.7 s (e.g. Enter and then a click on the same suggestion).
 */
function pressCard(card) {
  const name = (card.querySelector('.SkinCellStyle-nameDevices') || card).textContent.trim();
  if (hud._pressed && hud._pressed.name === name && Date.now() - hud._pressed.at < 700) return;
  garageCancel();
  hud._cardFrame = requestAnimationFrame(() => {
    if (!card.isConnected || (card.querySelector('.SkinCellStyle-nameDevices') || card).textContent.trim() !== name) return;
    const r = card.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    if (!hit || !card.contains(hit)) return;
    hud._pressed = { name, at: Date.now() };
    const target = hit;
    const o = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, view: window };
    const p = { ...o, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    target.dispatchEvent(new PointerEvent('pointerdown', { ...p, buttons: 1 }));
    target.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...p, buttons: 0 }));
    target.dispatchEvent(new MouseEvent('mouseup', { ...o, buttons: 0 }));
    target.dispatchEvent(new MouseEvent('click', { ...o, buttons: 0, detail: 1 }));
  });
}
/**
 * A tap on a garage carousel card as by hand. The card doesn't use click: it counts its own
 * pointerdown + pointerup (primary, same pointerId, < 20px apart; 2 within 0.5 s = double = equip),
 * so one down/up pair goes to what lies at the card's centre once it's scrolled into view.
 */
function tapCard(card) {
  if (!card?.isConnected) return;
  garageCancel();
  const label = card.textContent, tab = garageTabIndex();
  if (hud._lastTap?.label === label && hud._lastTap.tab === tab && performance.now() - hud._lastTap.at < 700) return;
  card.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'auto' });
  hud._cardFrame = requestAnimationFrame(() => {
    if (!card.isConnected || card.textContent !== label || garageTabIndex() !== tab) return;
    const r = card.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    if (!r.width || !r.height || !hit || !(card.contains(hit) || hit === card.parentElement)) return;
    hud._lastTap = { label, tab, at: performance.now() };
    const target = hit;
    const o = { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y, button: 0 };
    target.dispatchEvent(new PointerEvent('pointerdown', { ...o, buttons: 1 }));
    target.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 }));
  });
}
/** Why the link field isn't shown, once per page load (hud-log.txt). */
function linkDiag(msg) {
  if (hud._linkDiag === msg) return;
  hud._linkDiag = msg;
  ipcRenderer.send('tk:log', `battle link field: ${msg}`);
}
function openBattleLink(text, box) {
  hud._cancelLink?.();
  const input = box.querySelector('input');
  const say = (msg) => { // a short note in the field itself
    input.value = '';
    input.placeholder = msg;
    box.style.borderColor = 'rgba(255,95,95,.8)';
    // and a short shake (around the translate that centres it in the bar)
    box.animate([0, -6, 6, -4, 4, -2, 0].map((x) => ({ transform: `${box._base || ''} translateX(${x}px)` })),
      { duration: 380, easing: 'ease-out' });
    clearTimeout(box._sayTimer);
    box._sayTimer = setTimeout(() => { input.placeholder = box._placeholder || 'Battle link'; box.style.borderColor = ''; }, 3000);
  };
  if (!(text || '').trim()) return; // empty: nothing to look for
  const m = /(?:^|[#/?&])battle=([0-9a-f]{1,16})(?=$|[&#/?\s])/i.exec(text || '') || /^\s*([0-9a-f]{8,16})\s*$/i.exec(text || '');
  if (!m) { say('Not a battle link'); return; }
  const hex = m[1].toLowerCase().replace(/^0+/, '');
  if (!hex) { say('Not a battle link'); return; }
  const nav = window.__tkNav, store = hud._blOn && hud._blStore ? hud._blStore : lobbyStore();
  if (!nav || !store) { say('The battle list isn’t ready'); return; }
  const find = () => (nav.loaded(store) ? (nav.allBattles(store) || []).find((b) => longHex(b.battle) === hex) : null);
  const open = (b) => { input.value = ''; input.blur(); goToBattle(store, b); blRevealSelected(); };
  // not in the list (private battles never are): the game's own link handling, as when the page is
  // opened with the link (patch battleLink; the server answers)
  const viaGame = () => {
    const id = m[1].toLowerCase().padStart(16, '0');
    let ok = false;
    try { ok = !!(window.__tkLink && window.__tkLink(store, id)); } catch (e) { hud.warn('battle link', e); }
    if (!ok) { say('Battle not found'); return; }
    input.value = ''; input.blur();
    hookJoin(store); hookJoin(hud._store);
  };
  const b = find();
  if (b) { open(b); return; }
  if (nav.loaded(store)) { viaGame(); return; }
  // the list isn't loaded (after a battle): ask for it, then look again
  try { nav.request(store); } catch (e) { hud.warn('battle list request', e); }
  const started = Date.now();
  const draft = input.value;
  const cancel = () => {
    clearInterval(box._wait);
    input.removeEventListener('input', cancel);
    window.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('keydown', leave, true);
    if (hud._cancelLink === cancel) hud._cancelLink = null;
  };
  const outside = e => { if (!box.contains(e.target)) cancel(); };
  const leave = e => { if (e.key === 'Escape' || !box.contains(e.target)) cancel(); };
  hud._cancelLink = cancel;
  input.addEventListener('input', cancel);
  window.addEventListener('pointerdown', outside, true);
  window.addEventListener('keydown', leave, true);
  box._wait = setInterval(() => {
    if (!box.isConnected || input.value !== draft || nav !== window.__tkNav ||
        store !== (hud._blOn && hud._blStore ? hud._blStore : lobbyStore())) { cancel(); return; }
    if (nav.loaded(store)) {
      cancel();
      const again = find();
      if (again) open(again); else viaGame();
    } else if (Date.now() - started > 8000) { cancel(); viaGame(); }
  }, 150);
}

