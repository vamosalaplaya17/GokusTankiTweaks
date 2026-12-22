/*
 * The HUD part of a profile code (his wish 2026-12-04: "whether everything customly set up in the HUD is actually
 * imported"): a HUD with everything the editor can set (every element moved, sized, hidden, pinned to the window, the
 * chat history's follow pin, the radar, own presets, the wheel, the toolbar, the overdrive text) goes through a code,
 * into another profile, and through the page's own check of presets (normalizePresets) unchanged. Also the size limits
 * of codes: a big HUD plus many battle presets still fits whole.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./sandbox.js');
const { preloadFns, PRELOAD_LINES } = require('./preload-fns.js');

const STUBS = { './spotify': { register() {}, watch() {} }, './updater': { register() {}, start() {} } };
const main = () => load('src/main.js', { expose: ['exportCode', 'importCode', 'withCode', 'DEFAULT_SETTINGS'], stubs: STUBS });
const HUD_KEYS = ['custom', 'preset', 'presets', 'odFormat', 'toolbar', 'hudWheel'];
const PRESET_FNS = ['TAB_COLS', 'TAB_OPTIONS', 'resultPreferences', 'presetTab', 'isObj', 'emptyPreset', 'BUILTIN', 'normalizePresets'];

/** The HUD's element ids, from preload's ELEMENTS list. */
const IDS = (() => {
  const a = PRELOAD_LINES.findIndex((l) => l.startsWith('const ELEMENTS = ['));
  const b = PRELOAD_LINES.findIndex((l, i) => i > a && l === '];');
  return [...PRELOAD_LINES.slice(a, b).join('\n').matchAll(/\{ id: '([\w$]+)'/g)].map((m) => m[1]);
})();

/** A layout entry with every field the editor writes (pins to the window, sizes, the follow pin). */
const entry = (i, id) => ({
  tx: 12.5 + i, ty: -40.25 - i, s: 0.75 + i / 100, px: 0.0123 + i / 1000, py: 0.987 - i / 1000, W: 2560, H: 1440, S0: 1.333, R0: 16,
  qx: 100.5, qy: 200.25, w: 300, h: 150,
  ...(id === 'chat' ? { fol: { chatHistory: { x: 18.5, yb: 900.75, ex: 20, ey: 950.5 } } } : {}),
});
function preset(name, base, n) {
  return {
    name, base,
    tab: { tabHide: n % 2 ? { modules: true, totals: true, device: true, defence: true } : {},
      tabSides: n % 2 === 0, battleTimer: n % 3 !== 0, tabAway: n % 2 === 0 },
    // (not the chat box / history: their visibility is the game's "Show chat", the page drops those two)
    hidden: Object.fromEntries(IDS.filter((id, i) => (i + n) % 3 === 0 && !/^chat(History)?$/.test(id)).map((id) => [id, true])),
    layout: Object.fromEntries(IDS.map((id, i) => [id, entry(i + n, id)])),
    radar: { x: 0.25, y: 0.5, size: 1.4, W: 2560, H: 1440, qx: 33.33, qy: 44.44, S0: 1.25 },
  };
}
function bigHud(own = 3) {
  const presets = { normal: preset('Normal', 'normal', 0), centered: preset('Centered', 'centered', 1) };
  for (let i = 0; i < own; i++) presets['p' + (1e9 + i).toString(36)] = preset(i ? `Own ${i}` : 'Säge ✦ «CTF» — night (wide) 40 chars!!', i % 2 ? 'centered' : 'normal', i + 2);
  const ids = Object.keys(presets);
  return { custom: true, preset: ids[ids.length - 1], presets, odFormat: 'mmss', toolbar: { x: 0.31, y: 12 }, hudWheel: ids.slice(1) };
}
const hudOf = (c) => Object.fromEntries(HUD_KEYS.map((k) => [k, c[k]]));

test('the HUD elements are known (ELEMENTS read from preload)', () => {
  assert.ok(IDS.length >= 15, `${IDS.length} elements`);
  for (const id of ['chat', 'chatHistory', 'radar', 'score', 'supplies', 'killFeed', 'overdrive']) assert.ok(IDS.includes(id), id);
});

test('a HUD with everything set: through a code into another profile, exactly the same', () => {
  const s = main();
  try {
    const { exportCode, importCode, withCode, DEFAULT_SETTINGS: D } = s.fns;
    const hud = bigHud();
    const code = exportCode({ name: 'Mine', client: { ...structuredClone(D), ...hud, darkBg: false } }, ['hud']);
    const d = importCode(code);
    assert.equal(typeof d, 'object', d);
    assert.deepEqual(d.parts, ['hud']);
    // into a profile with another HUD and other switches: its HUD replaced whole, the rest kept
    const other = { client: { ...structuredClone(D), ...bigHud(1), custom: false, odFormat: 'sec', tabAway: false }, game: { 'settings.battle.x': '1' } };
    other.client.presets.normal.layout = { radar: entry(0, 'radar') };
    const out = withCode(other, d);
    assert.deepEqual(JSON.parse(JSON.stringify(hudOf(out.client))), hud);
    assert.equal(out.client.tabAway, false, 'its switches kept');
    assert.equal(out.client.darkBg, D.darkBg, 'the code\'s switches not taken (not in its parts)');
    assert.deepEqual(out.game, other.game);
  } finally { s.cleanup(); }
});

test('the page takes the imported HUD as it is (its check of presets changes nothing)', () => {
  const hud = bigHud();
  const settings = structuredClone(hud);
  const { normalizePresets } = preloadFns(PRESET_FNS, { settings });
  normalizePresets();
  assert.deepEqual(JSON.parse(JSON.stringify(hudOf(settings))), hud);
});

test('older HUDs each take an independent copy of the previous Tab choices, including the stock HUD', () => {
  const settings = { custom: true, preset: 'mine', presets: { mine: { name: 'Mine' }, centered: { tab: { tabHide: {} } } },
    tabHide: { modules: true, device: true }, tabSides: true, tabAway: false, battleTimer: false };
  const { normalizePresets, activeTab, emptyPreset } = preloadFns([...PRESET_FNS, 'cur', 'activeTab'], { settings, PROFILE: {} });
  normalizePresets();
  const before = { tabHide: { modules: true, device: true }, tabSides: true, tabAway: false, battleTimer: false };
  assert.deepEqual(structuredClone(activeTab()), before);
  delete activeTab().tabHide.modules;
  activeTab().battleTimer = true;
  normalizePresets();
  assert.deepEqual(structuredClone(activeTab().tabHide), { device: true });
  assert.equal(activeTab().battleTimer, true);
  assert.deepEqual(structuredClone(settings.presets.normal.tab), before);
  assert.deepEqual(structuredClone(settings.presets.centered.tab), structuredClone(emptyPreset().tab));
  settings.custom = false;
  assert.equal(activeTab(), settings);
  assert.deepEqual(activeTab().tabHide, before.tabHide);
});

test('size limits: 40 own HUD presets (every element laid out) and 100 battle presets fit whole in one code', () => {
  const s = main();
  try {
    const { exportCode, importCode, DEFAULT_SETTINGS: D } = s.fns;
    const hud = bigHud(40);
    const battlePresets = Array.from({ length: 100 }, (_, i) => ({ id: 'b' + i, name: `Preset ${i}`, format: 'CLASSIC', mode: 'CTF', map: 'Highways', theme: 'SUMMER',
      maxPlayers: 20, time: 15, score: 10, minRank: 1, maxRank: 31, options: { autoBalance: true, friendlyFire: false, supplies: true, bonuses: true }, label: `L${i}` }));
    const d = importCode(exportCode({ name: 'Big', client: { ...structuredClone(D), ...hud, battlePresets } }));
    assert.deepEqual(JSON.parse(JSON.stringify(hudOf(d.client))), hud);
    assert.deepEqual(d.client.battlePresets, battlePresets);
  } finally { s.cleanup(); }
});
