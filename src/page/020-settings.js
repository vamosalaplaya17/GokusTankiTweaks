// ===================================================================== 1. settings

const VERSION = ipcRenderer.sendSync('tk:version') || '';
/*
 * The settings of this window's account (its profile, main.js): asked with the game's saved login and the game's
 * settings in this storage. The answer's `game` = that account's game settings, written here before the game
 * starts (its settings.* keys exactly as in the profile; "changed by the user" keeps the game's FPS test away).
 */
const PROFILE = (() => {
  let hash = null;
  try { hash = localStorage.getItem('entrance_hash_key') || localStorage.getItem('name-userHash'); } catch (e) { /* none */ }
  const r = ipcRenderer.sendSync('tk:settings-get', { hash, game: gamePrefs() }) || {};
  if (r.game && typeof r.game === 'object' && Object.keys(r.game).length) writeGamePrefs(r.game, r.key);
  return r;
})();
const settings = PROFILE.settings || {};
/** The game's hash of a player's id (Kotlin Long hashCode: low ^ high): the number of its "<n>_settings..." keys. */
function userPrefix(key) {
  try {
    const id = BigInt(`0x${key}`);
    return String((Number(id & 0xffffffffn) | 0) ^ (Number((id >> 32n) & 0xffffffffn) | 0));
  } catch (e) { return null; }
}
/*
 * A profile's game settings into the storage (key: whose they are). A setting of the storage that the profile doesn't
 * have goes, but only from a GROUP the profile has (settings.control, settings:audio, settings.graphics ..., plain or
 * the account's own "<n>_" ones): a profile saved before its group was known (controls before 0.1.183, sound before
 * 0.1.228) leaves that group as it is, the next save takes it in. Other players' keys are left alone.
 */
// (a function declaration, not a const: PROFILE above calls writeGamePrefs before this line runs; as a const it threw
// there, caught silently, and a window that started with another account kept the storage's game settings, 0.1.228)
// (0.2.15: the key bindings "keys.<Action>.<n>" are the group "keys")
function settingsGroup(k) { const m = /^(-?\d+_)?(settings[.:][a-z]+|keys(?=\.))/i.exec(k); return m ? `${m[1] ? 'own:' : ''}${m[2]}` : null; }
function writeGamePrefs(game, key) {
  try {
    const pre = key ? `${userPrefix(key)}_` : null;
    const groups = new Set(Object.keys(game).map(settingsGroup).filter(Boolean));
    // (groups the profile owns even without keys of them, main.js gameFor: plain and this account's own)
    for (const g of Array.isArray(game['tk:clear']) ? game['tk:clear'] : []) if (typeof g === 'string') { groups.add(g); groups.add(`own:${g}`); }
    const ownAny = !!pre && Object.keys(game).some((k) => k.startsWith(pre));
    for (const k of Object.keys(gamePrefs())) {
      if (k in game) continue;
      const g = settingsGroup(k);
      const own = /^-?\d+_/.test(k);
      if (!g || (own && !(pre && k.startsWith(pre)))) continue; // (other players' keys: left alone)
      // what profiles always held goes when the profile lacks it: plain "settings." keys, and the account's own ones
      // if the profile has any (since 0.1.183). Sound ("settings:audio", only in profiles since 0.1.228) only when the
      // profile has or owns that group: older profiles keep the storage's sound (0.1.236: 0.1.228 had narrowed every
      // group to that rule, so a group at its defaults in one profile kept the values of the profile used before)
      // (the key bindings, in profiles since 0.2.15: the same as sound, an older profile without any keeps the storage's)
      const audio = /settings:audio$|^(own:)?keys$/.test(g);
      if (groups.has(g) || (!audio && (!own || ownAny))) localStorage.removeItem(k);
    }
    for (const [k, v] of Object.entries(game)) if (typeof v === 'string') localStorage.setItem(k, v);
    localStorage.setItem('user_changed_graphics_settings', 'true');
  } catch (e) { /* no storage */ }
}

/*
 * "Custom battle interface" (settings.custom):
 *   off -> the game is untouched: nothing hidden, nothing moved, the game's own
 *          "battle interface in the center" option works as usual.
 *   on  -> one of two presets applies. Each preset starts from one of the game's
 *          layouts and keeps its own hides, positions, radar and Tab settings:
 *            presets.normal   – the normal interface (radar top-left, bars at the bottom)
 *            presets.centered – the centered interface (bars on the tank)
 *          The game's center option is then decided by the preset.
 */
const emptyPreset = () => ({ hidden: {}, layout: {}, radar: null, tab: presetTab() });
const VANILLA = Object.freeze({ hidden: Object.freeze({}), layout: Object.freeze({}), radar: null });
/*
 * Canvas parts of the HUD hidden right now: hidden in the preset, or (with the see-through end screen) while
 * the results are up: the battle's HUD stays under them for the chat, but not its radar, scoreboard,
 * supplies ... (hud._endHide, set by myStatsPanel).
 */
// (the battle chat history's font, patch chatLook (0.2.22, his wish): '' = the game's own letters)
// Fonts on every PC (his wish): the ones Windows 10 / 11 bring (still checked: chatFontsHere) and free Google web fonts
// (fetched once by main.js into the client's folder, tk:font; registered as 'tk <name>': the game uses 'Open Sans' itself).
const SYS_FONTS = ['Arial', 'Bahnschrift', 'Calibri', 'Cambria', 'Candara', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel',
  'Courier New', 'Ebrima', 'Franklin Gothic Medium', 'Gabriola', 'Georgia', 'Impact', 'Ink Free', 'Lucida Console', 'MV Boli',
  'Palatino Linotype', 'Segoe Print', 'Segoe Script', 'Segoe UI', 'Sylfaen', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana',
  'Webdings', 'Wingdings'];
const WEB_FONTS = ['Roboto', 'Open Sans', 'Montserrat', 'Poppins', 'Lato', 'Inter', 'Nunito', 'Ubuntu', 'Oswald', 'Raleway', 'PT Sans',
  'Exo 2', 'Bebas Neue', 'Anton', 'Russo One', 'Orbitron', 'Audiowide', 'Black Ops One', 'Bungee', 'Bungee Shade', 'Bungee Spice',
  'Rubik Mono One', 'Righteous', 'Fredoka', 'Comfortaa', 'Press Start 2P', 'VT323', 'Silkscreen', 'Pixelify Sans', 'Tiny5', 'Micro 5',
  'Jacquard 12', 'Sixtyfour', 'Workbench', 'Source Code Pro', 'JetBrains Mono', 'Fira Code', 'Space Mono', 'Courier Prime',
  'Special Elite', 'Major Mono Display', 'Playfair Display', 'Merriweather', 'Lora', 'Cinzel', 'Abril Fatface', 'Yeseva One', 'Pacifico',
  'Lobster', 'Lobster Two', 'Caveat', 'Caveat Brush', 'Indie Flower', 'Shadows Into Light', 'Dancing Script', 'Great Vibes',
  'Marck Script', 'Neucha', 'Amatic SC', 'Permanent Marker', 'Rock Salt', 'Gloria Hallelujah', 'Comic Neue', 'Kranky',
  'Sedgwick Ave Display', 'Bangers', 'Luckiest Guy', 'Chewy', 'Titan One', 'Bowlby One', 'Bubblegum Sans', 'Sniglet', 'Shrikhand',
  'Kablammo', 'Oi', 'Seymour One', 'Stalinist One', 'Ruslan Display', 'Underdog', 'Kelly Slab', 'Climate Crisis', 'Creepster', 'Nosifer',
  'Eater', 'Butcherman', 'Frijole', 'Metal Mania', 'Pirata One', 'UnifrakturMaguntia', 'Rubik Glitch', 'Rubik Wet Paint',
  'Rubik Puddles', 'Rubik Beastly', 'Rubik Microbe', 'Rubik Bubbles', 'Rubik Moonrocks', 'Rubik Burned', 'Rubik Vinyl', 'Rubik Maze',
  'Rubik Iso', 'Rubik Doodle Shadow', 'Monoton', 'Faster One', 'Wallpoet', 'Codystar', 'Ewert', 'Londrina Sketch', 'Shojumaru',
  'Rampart One', 'Train One', 'Nabla', 'Honk', 'Tilt Prism', 'Foldit'];
const CHAT_FONTS = ['Rubik', ...SYS_FONTS, ...WEB_FONTS];
const isWebFont = (name) => WEB_FONTS.includes(name);
const chatFontCss = (name) => (name === 'Rubik' ? 'RubikRegular, sans-serif' : isWebFont(name) ? `'tk ${name}', sans-serif` : `'${name}', sans-serif`);
/** Windows' fonts that are really there: a text measured in the font differs from the fallback's (once per page). */
let chatFontsCache = null;
function chatFontsHere() {
  if (chatFontsCache) return chatFontsCache;
  const c = document.createElement('canvas').getContext('2d');
  const w = (f) => { c.font = `40px ${f}`; return c.measureText('mmmmmlliWW@#0').width; };
  const base = ['monospace', 'serif', 'sans-serif'].map((b) => [b, w(b)]);
  const sys = SYS_FONTS.filter((n) => base.some(([b, bw]) => w(`'${n}', ${b}`) !== bw));
  chatFontsCache = ['Rubik', ...sys, ...WEB_FONTS].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  return chatFontsCache;
}
/** A web font into the page (document.fonts, from the bytes main.js has); -> true once usable. Once per page and font. */
const webFontJobs = new Map();
const webFontOk = new Set();
function webFontLoad(name) {
  if (!isWebFont(name)) return Promise.resolve(true);
  if (!webFontJobs.has(name)) {
    const job = (async () => {
      const faces = await ipcRenderer.invoke('tk:font', name);
      if (!Array.isArray(faces) || !faces.length) return false;
      const loaded = await Promise.all(faces.map(f =>
        new FontFace(`tk ${name}`, f.data, f.range ? { unicodeRange: f.range } : {}).load()));
      for (const face of loaded) document.fonts.add(face);
      webFontOk.add(name);
      return true;
    })().catch(() => false);
    webFontJobs.set(name, job);
    // The preview may start the download before the player picks the font.
    // Notify once per job and avoid retrying a failed download for every glyph.
    job.then(ok => {
      if (!ok) { setTimeout(() => webFontJobs.delete(name), 15000); return; }
      if (hud.chatFontName() === name) { hud.requestRebuild(); chatLookCss(); }
    });
  }
  return webFontJobs.get(name);
}
const CHAT_ROWS_MAX = 200;
const CHAT_TOP_GAP = 5; // (px kept free above the chat history: its top edge stops there in the editor) // (the chat history's lines: 8 in the game; the editor stops at the window's top, his wish)
const END_HIDE = new Set(['radar', 'score', 'fund', 'overdrive', 'sideButtons', 'effects', 'supplies', 'emoteButton', 'ownBars']);
// (the key that hides / shows the whole HUD in a battle, hudToggleAll; a var up here: TWEAK_KEYS and save() use it)
var HUD_HIDE_KEY = { code: 'KeyV' };
var HUD_WHEEL_KEY = { code: 'KeyH', alt: true };
var FRIENDS_KEY = { code: 'KeyF' }; // (opens the friends list in the lobby, friendsKeyScreen)
var HISTORY_KEY = { code: 'KeyM' }; // (main menu, battle list: opens / closes the match history)
var BOOKMARK_KEY = { code: 'KeyB', alt: true };
var GARAGE_KEY = { code: 'KeyG' }; // (main menu, battle list: opens the garage, garageKeyScreen)
var ACCOUNTS_KEY = { code: 'F2' }; // (opens / closes the account switcher, 0.2.18)
var COPY_LINK_KEY = { code: 'KeyC', ctrl: true }; // (the battle preview's Copy link, copyLinkTarget)
// (the battle's pause menu: Invite friends and Battle list on keys, labelled like the game's P / I; pauseMenuKeys)
var PAUSE_KEYS = { invite: { code: 'KeyF', label: 'F' }, list: { code: 'KeyB', label: 'B' } };
// (the results screen, any of its pages: pro battles show the table at once, matchmaking opens on MISSIONS (0.2.14); its
// ESC / SPACE bar is on every page)
var RESULTS_SEL = '.BattleKillBoardComponentStyle-tableContainer, [class*="BattleResultNavigationComponentStyle-"]';
// A replay uses its Show radar switch in every view, keeping the recorded
// preset's position and size. Live battles still use the preset's visibility.
const hidOwn = (id) => (!(id === 'radar' && hud.radarAt) && !!prof().hidden[id]) || (!!hud._away && hud._away.has(id)) || (!!hud._endHide && END_HIDE.has(id) && !!document.querySelector(RESULTS_SEL));
const hidNow = (id) => !!hud._allHidden || hidOwn(id);
// (where a part is LAID OUT out of the picture: not for the hide HUD key, which hides the game's whole 2D layer (patch hideOverlay): the parts stay in their places and nothing is
// built anew. The rebuild lost the bars' place in Shaft's scope: they came back in the top left corner.)
const layerHooked = () => !!(hud._visible && hud._visible.overlay && hud._visible.overlay.size);
const hidLaid = (id) => (layerHooked() ? hidOwn(id) : hidNow(id));

/*
 * 0.1.20: presets have a name and a base (which of the game's two interfaces
 * they start from). "normal" and "centered" are the two built-in ones; you can
 * add your own (ids "p<time>"), rename them and delete your own.
 * Run at the start and whenever settings are taken over from main.js (a profile's settings may come without presets:
 * a fresh one has none until a page made them; 0.1.236), so the HUD always finds plain objects.
 */
const BUILTIN = { normal: 'Normal', centered: 'Centered' };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
function normalizePresets() {
  if (!isObj(settings.presets)) {
    // Settings from 0.1.0–0.1.5: one set of hides/positions, radar per mode.
    const hidden = isObj(settings.hidden) ? settings.hidden : {};
    const layout = isObj(settings.layout) ? settings.layout : {};
    const radar = isObj(settings.radar) ? settings.radar : {};
    settings.presets = {
      normal: { hidden: { ...hidden }, layout: { ...layout }, radar: radar.normal || null },
      centered: { hidden: { ...hidden }, layout: { ...layout }, radar: radar.centered || null },
    };
    settings.custom = !!(Object.keys(hidden).length || Object.keys(layout).length || radar.normal || radar.centered);
    settings.preset = radar.centered && !radar.normal ? 'centered' : 'normal';
  }
  for (const k of Object.keys(BUILTIN)) if (!isObj(settings.presets[k])) settings.presets[k] = {};
  for (const [k, pr] of Object.entries(settings.presets)) {
    if (!isObj(pr)) { delete settings.presets[k]; continue; }
    // Older layouts shared their profile's Tab settings. Give each its
    // own copy before the first edit, including the two built-in layouts.
    settings.presets[k] = { ...pr, tab: presetTab(isObj(pr.tab) ? pr.tab : settings) };
    const p = settings.presets[k];
    if (!isObj(p.hidden)) p.hidden = {};
    if (!isObj(p.layout)) p.layout = {};
    if (!isObj(p.radar)) p.radar = null;
    if (p.base !== 'centered' && p.base !== 'normal') p.base = k === 'centered' ? 'centered' : 'normal';
    if (typeof p.name !== 'string' || !p.name.trim()) p.name = BUILTIN[k] || 'My preset';
    // 0.1.19: chat box / chat history visibility is the game's own "Show chat" setting
    delete p.hidden.chat;
    delete p.hidden.chatHistory;
  }
  // (an own key only: "constructor" or "toString" would be found on any object, 0.1.236)
  if (typeof settings.preset !== 'string' || !Object.prototype.hasOwnProperty.call(settings.presets, settings.preset)) settings.preset = 'normal';
  const ui = isObj(settings.menuUi) ? settings.menuUi : {};
  settings.menuUi = { ...ui, collapsed: isObj(ui.collapsed) ? ui.collapsed : {}, open: isObj(ui.open) ? ui.open : {} };
  // The standard interface and replay windows use the top-level map.
  if (!isObj(settings.tabHide)) settings.tabHide = {};
  settings.resultColumns = resultPreferences(settings.resultColumns);
  if (!Array.isArray(settings.menuKeys)) settings.menuKeys = [{ code: 'F8' }, null, null];
  settings.menuKeys = [settings.menuKeys.find(Boolean) || null, null, null]; // one key
}
normalizePresets();
settings.custom = !!settings.custom;

/** What the game should show right now (read-only): the active preset, or vanilla. */
function prof() {
  return settings.custom ? settings.presets[settings.preset] : VANILLA;
}
/** The preset being edited (only while custom is on). */
function cur() {
  return settings.presets[settings.preset];
}
/** Which of the game's interfaces the active preset builds on: 'normal' | 'centered'. */
function baseOf() {
  return cur().base === 'centered' ? 'centered' : 'normal';
}

let saveTimer = null;
