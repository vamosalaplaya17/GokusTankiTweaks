/*
 * Tab columns in display order. Keep the native header indices (n) and
 * row classes for toggles. Each column and its heading share one width
 * in em, with more room in the single deathmatch table.
 */
const TAB_COLS = [
  { id: 'score', n: 5, cells: ['scoreCell'], width: 4.1, dm: 6.25, label: 'Score' },
  { id: 'kd', n: 6, cells: ['dlCell'], width: 4.5, dm: 6.25, label: 'Kills / deaths' },
  { id: 'kdr', client: true, width: 3.75, dm: 5.25, label: 'K/D ratio', hint: 'Kills divided by deaths. Works even with Kills / deaths hidden.' },
  { id: 'gs', n: 2, cells: ['gsCell', 'levelsCell'], width: 4.15, dm: 5, label: 'Gear score', hint: 'GS or level, depending on the mode.' },
  { id: 'device', n: 3, cells: ['deviceCell'], width: 3.125, dm: 4.5, label: 'Turret and augment', hint: 'Hover over the icons in Tab to see the augment name.' },
  { id: 'defence', n: 4, cells: ['defenceCell'], width: 3.125, dm: 4.5, label: 'Hull and augment', hint: 'Hover over the icons in Tab to see the augment name.' },
  { id: 'modules', client: true, label: 'Protection modules', hint: 'Show each player’s protections in garage colors with resistance percentages.' },
];
// Shared by F8 and the replay player's display menu. The totals are a footer, not a column.
const TAB_OPTIONS = [
  ...TAB_COLS.map((c) => ({ tab: c.id, label: c.label, hint: c.hint })),
  { tab: 'totals', label: 'Protection totals', hint: 'Show the module counts below the teams, even with Protection modules hidden.' },
  { feature: 'battleTimer', label: 'Battle timer', hint: 'Show time since you joined the round in the Tab header.', patches: ['battleList'] },
  { feature: 'tabSides', label: 'Bravo on the right', hint: 'Always show Alfa on the left and Bravo on the right when the teams are side by side.', patches: ['battleList'] },
  { feature: 'tabAway', label: 'Disconnected players in Tab', hint: 'Keep disconnected players greyed out in Tab while they hold a spot in a listed PRO battle. The timer estimates how long they have to reconnect.', patches: ['tabAway', 'battleList'], requireAll: true, liveOnly: true },
];

const RESULT_OPTIONS = [
  { result: 'sync', label: 'Use Tab settings for results', hint: 'Turn off to choose the result screen columns and protection totals separately.' },
  ...TAB_OPTIONS.filter(it => it.tab).map(it => ({ result: it.tab, label: it.label, shared: true })),
  { result: 'crystals', label: 'Crystals' },
  { result: 'stars', label: 'Stars', hint: 'Shown when the battle awards stars.' },
];
function resultPreferences(source) {
  const out = {};
  for (const key of ['sync', 'crystals', 'stars']) if (source?.[key] === false) out[key] = false;
  if (isObj(source?.hidden)) {
    out.hidden = {};
    for (const { tab } of TAB_OPTIONS) if (tab && source.hidden[tab] === true) out.hidden[tab] = true;
  }
  return out;
}

// Each HUD owns a separate copy. Only allow display choices through HUD codes.
function presetTab(source) {
  const tabHide = {};
  for (const { tab } of TAB_OPTIONS) {
    if (tab && source?.tabHide?.[tab] === true) tabHide[tab] = true;
  }
  const out = {
    tabHide,
    battleTimer: source?.battleTimer !== false,
    tabSides: source?.tabSides === true,
    tabAway: source?.tabAway !== false,
  };
  const results = resultPreferences(source?.resultColumns);
  if (Object.keys(results).length) out.resultColumns = results;
  return out;
}

// The standard interface keeps the profile's original switches. Replay
// windows receive the recorded values here and edit their own local copy.
function activeTab() {
  return settings.custom && !PROFILE.replay ? cur().tab || settings : settings;
}

function resultOptionOn(it) {
  const tab = activeTab(), prefs = tab.resultColumns;
  if (it.result === 'sync') return prefs?.sync !== false;
  if (!it.shared) return prefs?.sync !== false || prefs[it.result] !== false;
  const hidden = prefs?.sync === false ? prefs.hidden : tab.tabHide;
  return !hidden?.[it.result];
}
function setResultOption(it, on) {
  const tab = activeTab(), prefs = tab.resultColumns ??= {};
  if (it.result !== 'sync' && prefs.sync !== false) return;
  if (it.shared) {
    prefs.hidden ??= {};
    if (on) delete prefs.hidden[it.result]; else prefs.hidden[it.result] = true;
  } else {
    // On the first split start with the visible board. Keep the independent
    // selections intact when the player temporarily re-enables sync.
    if (it.result === 'sync' && !on) prefs.hidden ??= { ...tab.tabHide };
    if (on) delete prefs[it.result]; else prefs[it.result] = false;
  }
}
