// The game already renders up to four resistance icons and their percentages
// per player. Normally hovering a row hides GS and both augments to make room.
// Keep those targets still and reserve space only in battles with modules.
function tabEquipmentCss() {
  const S = '.BattleTabStatisticComponentStyle-';
  const on = '[data-tk-modules]';
  const totals = `${S}commonBlockScroll + div:has(> div > .-maskImage)`;
  return `
${S}container td:is(${S}deviceCell, ${S}defenceCell, ${S}gsCell, ${S}levelsCell) { visibility: visible !important; }
${S}container:not(${on}) td${S}resistanceModuleCell { display: none !important; }
${on} { --tk-modules: 10em; }
html:not([data-tk-legacytab]) ${on} ${S}containerInsideTeams {
  width: calc(80em + 2 * var(--tk-modules)) !important; font-size: min(1em, .98vw);
}
${on} ${S}containerInsideResults { width: calc(56.25em + var(--tk-modules)) !important; }
${on} ${S}dmTableContainer { --tk-tab-row: 54.375em; }
${on} ${TAB_TABLE} table tr { width: calc(var(--tk-tab-row, 38.125em) + var(--tk-modules)) !important; }
${on} ${TAB_TABLE} thead tr::after {
  content: "Protection"; order: 10; flex: 0 0 calc(var(--tk-modules) / .875);
  text-align: center; text-transform: uppercase; font: var(--tk-tab-font); color: #b7cde5; letter-spacing: .035em;
}
${S}container${on} td${S}resistanceModuleCell {
  visibility: visible !important; order: 10; flex: 0 0 var(--tk-modules); justify-content: center !important;
  background: #00000059; border-radius: 0 .25rem .25rem 0;
}
${on} ${S}resistanceModuleCell ${S}defenceLabel {
  flex: 0 0 25%; height: 100%; margin: 0; flex-direction: column; justify-content: center;
  gap: .06em; cursor: help;
}
${on} ${S}resistanceModuleCell ${S}defenceLabel:hover,
${S}container :is(${S}deviceCell, ${S}defenceCell):hover { background-color: #daedff20; border-radius: .25rem; }
${on} ${S}defenceLabel > div { margin: 0 !important; }
${on} ${S}defenceLabel h3 {
  margin: 0; padding: 0; font-size: .82em; line-height: 1.05; font-variant-numeric: tabular-nums; text-shadow: 0 1px 2px #000;
}
/* The native footer borrows space from the last row's bottom padding.
   Keep that gap outside the scroller so partial rows can't cover the totals. */
html:not([data-tk-legacytab]) ${S}container ${TAB_TABLE} table { padding-bottom: .75em !important; }
html:not([data-tk-legacytab]) ${S}container ${totals} { margin-top: 0 !important; }
${activeTab().tabHide.totals ? `${S}container ${totals} { display: none !important; }` : ''}
${S}container [data-tk-protection] > .-maskImage { background-color: var(--tk-protection) !important; }
${on} ${S}defenceLabel h3::after { content: "%"; font-size: .82em; }
${on} ${S}resistanceModuleCell ${S}defenceLabel:not(:has(h3)) { display: none; }
${on} ${S}resistanceModuleCell:not(:has(h3))::after { content: "–"; opacity: .5; }
${S}container :is(${S}deviceCell, ${S}defenceCell) ${S}commonBlock { cursor: help; }
#tk-tab-tip {
  position: fixed; z-index: 2147483600; pointer-events: none; box-sizing: border-box;
  padding: .42em .72em; max-width: calc(100vw - 12px); overflow-wrap: anywhere;
  color: white; font: 500 max(12px,.95em)/1.3 BaseFontMedium, FallbackFontMedium, sans-serif;
  background: #0e1114; border: 1px solid rgba(255,255,255,.24); border-radius: .4em;
  box-shadow: 0 4px 12px rgba(0,0,0,.4); animation: tk-tab-tip .1s .14s backwards;
}
@keyframes tk-tab-tip { from { opacity: 0; translate: 0 3px; } to { opacity: 1; translate: 0 0; } }
`;
}

// Tint the symbols with the garage palette. Leave the game's red warning
// intact when a module counters the local player's turret.
const TAB_PROTECTION = {
  artillery: '#ff5500', smoky: '#ffcc00', scorpio: '#ff4040', firebird: '#ff3333', twins: '#55ff00',
  railgun: '#ffaa00', isis: '#13bf4c', thunder: '#ff8800', tsunami: '#ffcc00', freeze: '#0080ff',
  shaft: '#ff4040', mine: '#00ffaa', hammer: '#609fbf', vulcan: '#609fbf', rocket_launcher: '#9999ff',
  ricochet: '#ffe57f', gauss: '#00ffaa', crit: '#ff3333', tesla: '#00d4ff', all: '#00ffaa',
};
function tabModuleType(style) {
  return style && /\/([a-z_]+)_resistance(?:\.[a-f\d]+)?\.svg/i.exec(style.maskImage)?.[1];
}

function tabModuleColors(root) {
  const mask = '.-maskImage';
  const labels = '.BattleTabStatisticComponentStyle-defenceLabel, .BattleTabStatisticComponentStyle-commonBlockScroll + div > div';
  // React can reuse a mask when the loadout or local turret changes.
  // Clear our tint on changed labels together, then read the native colors.
  const paint = items => {
    for (const label of items) label.removeAttribute('data-tk-protection');
    const colors = [...items].map(label => {
      const icon = label.querySelector(mask);
      if (!icon) return '';
      const style = getComputedStyle(icon);
      return style.backgroundColor === 'rgb(254, 102, 102)' ? '' : TAB_PROTECTION[tabModuleType(style)];
    });
    let i = 0;
    for (const label of items) {
      const color = colors[i++];
      label.toggleAttribute('data-tk-protection', !!color);
      if (color) label.style.setProperty('--tk-protection', color);
      else label.style.removeProperty('--tk-protection');
    }
  };
  paint(root.querySelectorAll(labels));
  const observer = new MutationObserver(records => {
    const changed = new Set();
    for (const { target, addedNodes, type } of records) {
      if (type === 'attributes') {
        if (target.matches(mask) && target.parentElement?.matches(labels)) changed.add(target.parentElement);
      } else {
        if (target.matches(labels)) changed.add(target);
        for (const node of addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches(labels)) changed.add(node);
          for (const label of node.querySelectorAll(labels)) changed.add(label);
        }
      }
    }
    if (changed.size) paint(changed);
  });
  observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'] });
}

function tabModuleName(label) {
  const amount = label.querySelector('h3')?.textContent.trim();
  if (!amount) return '';
  const icon = label.querySelector('.-maskImage');
  const type = icon && tabModuleType(getComputedStyle(icon));
  const names = { artillery: 'Magnum', rocket_launcher: 'Striker', isis: 'Isida', scorpio: 'Scorpion',
    mine: 'Mines', crit: 'Critical damage', all: 'All' };
  const name = type && (names[type] || type[0].toUpperCase() + type.slice(1).replace(/_/g, ' '));
  return name ? `${name} · ${amount}%` : `${amount}%`;
}

// Pointer movement and JS timers belong to the game in replays. Use enter/leave
// boundaries and a CSS delay so hints also work while playback is paused.
function tabEquipmentHover(root) {
  const module = '.BattleTabStatisticComponentStyle-defenceLabel, .tk-result-module';
  const targets = `td.BattleTabStatisticComponentStyle-deviceCell, td.BattleTabStatisticComponentStyle-defenceCell, ${module}, [data-tk-result-device]`;
  let tip, active;
  const hide = () => { tip?.remove(); tip = active = null; };
  root.addEventListener('pointerover', e => {
    const cell = e.target.closest?.(targets);
    if (cell === active) return;
    hide();
    if (!cell) return;
    const id = cell.dataset.tkResultDevice;
    const name = id ? (id === 'null' ? 'Standard settings' : tabAugmentLabel(id))
      : cell.matches(module) ? tabModuleName(cell) : tabAugmentName(cell);
    if (!name) return;
    active = cell;
    tip = document.createElement('div');
    tip.id = 'tk-tab-tip';
    tip.setAttribute('role', 'tooltip');
    tip.textContent = name;
    root.append(tip);
    const r = cell.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.round(Math.max(6, Math.min(innerWidth - w - 6, r.left + (r.width - w) / 2))) + 'px';
    tip.style.top = Math.round(r.top >= h + 12 ? r.top - h - 6 : r.bottom + 6) + 'px';
  }, true);
  root.addEventListener('pointerout', e => { if (active && !active.contains(e.relatedTarget)) hide(); }, true);
  root.addEventListener('pointerdown', hide, true);
  root.addEventListener('scroll', hide, true);
  root.addEventListener('pointerleave', hide);
}

const tabEquipmentRoots = new WeakSet();
function tabEquipment(nick) {
  const root = nick.closest('.BattleTabStatisticComponentStyle-container');
  if (!root) return false;
  if (!tabEquipmentRoots.has(root)) {
    tabEquipmentRoots.add(root);
    tabEquipmentHover(root);
    tabModuleColors(root);
  }
  const show = !activeTab().tabHide.modules && !!root.querySelector('td.BattleTabStatisticComponentStyle-resistanceModuleCell h3');
  root.toggleAttribute('data-tk-modules', show);
  return show;
}
