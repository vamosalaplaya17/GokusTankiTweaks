// ================================================================ 2. official API

// The game calls these; same shape as the official client's preload.
window.electronAPI = {
  config: { vsync: settings.vsync !== false },
  restart: () => ipcRenderer.send('restart'),
  setVsync: (enabled) => ipcRenderer.send('vsync-changed', enabled),
};
window.greenworksBridge = { receive: () => {} }; // Steam-only in the official client

// The game registers a service worker that caches its script. A cached script
// would bypass our patches, so registration is turned into a polite failure
// (the game just logs "SW registration failed" and works normally).
try {
  if (navigator.serviceWorker) {
    Object.defineProperty(navigator.serviceWorker, 'register', {
      value: () => Promise.reject(new Error('service worker disabled by HUD client')),
      configurable: true,
    });
  }
} catch (err) {
  ipcRenderer.send('tk:log', 'could not disable service worker: ' + err);
}

// ================================================================ 3. HUD elements

// HTML parts: moved/resized/hidden live with CSS.
// Canvas parts: drawn by the game; changed through the script patches and
// applied when the game builds its HUD (next battle).
const ELEMENTS = [
  { id: 'playerInfo', label: 'Player info', hint: 'rank, name, XP', sel: '.BattleHudComponentStyle-hudContainer .UserInfoContainerStyle-userTitleContainer' },
  // The messages container spans the whole screen; its box hugs the visible messages instead.
  { id: 'messages', label: 'Battle messages', sel: '.BattleHudComponentStyle-hudContainer .BattleMessagesComponentStyle-container', content: '.BattleMessagesComponentStyle-message',
    sub: [
      { feature: 'flagMessages', label: 'Flag messages', hint: 'taken, dropped, returned', patches: ['flagMessages'], always: true },
      { slider: 'taken', label: 'Flag taken', patches: ['flagMessages'], always: true, dep: 'flagMessages' },
      { slider: 'dropped', label: 'Flag dropped', patches: ['flagMessages'], always: true, dep: 'flagMessages' },
      { slider: 'returned', label: 'Flag returned', patches: ['flagMessages'], always: true, dep: 'flagMessages' },
      { slider: 'captured', label: 'Flag captured', patches: ['flagMessages'], always: true, dep: 'flagMessages' },
    ] },
  { id: 'chat', label: 'Chat box', sel: '.BattleHudComponentStyle-hudContainer .BattleChatComponentStyle-rootDesktop' },
  // The red button next to the chat input (opens the chat log). Lives inside the
  // chat box: moves with it, and can be moved/resized on its own relative to it.
  { id: 'chatLogBtn', label: 'Chat log button', parent: 'chat', sel: '.BattleHudComponentStyle-hudContainer .BattleChatComponentStyle-rootDesktop .-flexStartAlignEnd > .-flexCenterAlignCenter' },
  // The chat lines that show for a while after a message. Drawn on the canvas by the game.
  // Sticks to the chat box: moving either moves both.
  { id: 'chatHistory', label: 'Chat history', canvas: true, follows: 'chat', resizable: false, live: true, patches: ['chatHistory'] },
  { id: 'btnFullscreen', label: 'Fullscreen button', key: 'F11', sel: '.BattleHudComponentStyle-fullScreenButton' },
  { id: 'btnPause', label: 'Pause button', key: 'P', sel: '.BattleHudComponentStyle-pauseButton' },
  { id: 'btnTab', label: 'Statistics button', key: 'Tab', sel: '.BattleHudComponentStyle-tabButton' },
  { id: 'fps', label: 'FPS & ping', sel: '.BattleHudFpsComponentStyle-container' },
  { id: 'clientInfo', label: 'Info line', hint: 'UID, version, server', sel: '.BattleComponentStyle-canvasContainer ~ .ClientInfoComponentStyle-main' },
  { id: 'radar', label: 'Radar', canvas: true, patches: ['radarCentered', 'radarNormal', 'radarAnchor'] },
  // The whole team score panel at the top (both teams + the number in the middle) moves/resizes as one.
  { id: 'score', label: 'Scoreboard', hint: 'team scores & flags at the top', canvas: true, patches: ['scoreAnchor', 'scorePanel'],
    sub: [
      { feature: 'ctfBlink', label: 'Stronger flag blink', hint: 'Fast when carried, slow when dropped', patches: ['ctfBlink'], always: true },
      { feature: 'flagTimer', label: 'Flag return timer', hint: '30 s, with tenths in the last 5 s', patches: ['ctfBlink'], always: true },
    ] },
  // CTF: countdown next to each team's score box while its flag lies dropped (ours, see flagTimers)
  { id: 'flagTimerBlue', label: 'Blue flag timer', hint: 'CTF', sel: '#tk-flagtimer-blue', optional: true },
  { id: 'flagTimerRed', label: 'Red flag timer', hint: 'CTF', sel: '#tk-flagtimer-red', optional: true },
  // Crystal counter at the bottom right: move and hide (no resize).
  { id: 'fund', label: 'Battle fund', hint: 'crystals', canvas: true, resizable: false, patches: ['fund'] },
  // Kill feed (top right, drawn on the canvas): hide (the game's own show / hide, like V) and move (no resize). 0.2.20
  { id: 'killFeed', label: 'Kill feed', hint: 'kills, supplies used', canvas: true, resizable: false, visibility: true, patches: ['battleLog', 'killFeed'] },
  // Overdrive charge circle. Box = everything drawn through its anchor.
  { id: 'overdrive', label: 'Overdrive', canvas: true, union: true, live: true, patches: ['overdriveAnchor'],
    sub: [{ choice: 'odFormat', label: 'Shows', options: [['pct', '%'], ['mmss', '1:23'], ['sec', '83s']] }] },
  // Nuclear + weapon/hull device (alteration) buttons: bottom left in the normal interface.
  // (also grenade / flag buttons when you have them). Normal interface only; in the centered one they're part of the supply bar.
  // Centered interface: only the alteration buttons (the game leaves them out there; off by default, can be turned on).
  { id: 'sideButtons', label: 'Nuclear & alteration buttons', labelCentered: 'Alteration buttons', hintCentered: 'off in the game\'s centered interface',
    centeredOff: true, canvas: true, union: true, live: true, patches: ['supplyButtons', 'devicesCentered'] },
  // Your own status icons (double armor, speed, ...) at the HP/reload bar. They follow the bar, so hide only.
  { id: 'effects', label: 'Supply effect icons', hint: 'at your HP bar', canvas: true, movable: false, live: true, patches: ['effects'] },
  // Regular supplies (centered interface: the whole supply bar).
  { id: 'supplies', label: 'Supplies', canvas: true, union: true, live: true, patches: ['supplies', 'supplyButtons'] },
  // Emote button (update #850: the game puts it at the supply bar's end / after the alteration buttons). Its own element
  // (0.2.22, his wish); moved or hidden, the centered bar centres without it.
  { id: 'emoteButton', label: 'Emote button', canvas: true, union: true, live: true, patches: ['supplyButtons'] },
  // Shown/hidden objects: toggled instantly, no HUD rebuild needed.
  { id: 'ownBars', label: 'HP & reload bar', canvas: true, movable: false, visibility: true, patches: ['ownBars'] },
  { id: 'titleNames', label: 'Nicknames', canvas: true, movable: false, visibility: true, patches: ['titleNames'] },
  { id: 'titleHp', label: 'Teammates\' HP bars', canvas: true, movable: false, visibility: true, patches: ['titleHp'] },
];
const byId = Object.fromEntries(ELEMENTS.map((e) => [e.id, e]));

// How the F8 menu groups them (by what you see in battle, not how it's made).
const ICONS = {
  tab: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M9 9v11M15 9v11"/>',
  battle: '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  tank: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  tanks: '<circle cx="9" cy="8" r="3"/><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M21 19c0-2.4-1.6-4.2-4-4.8"/>',
  chat: '<path d="M4 5h16v10H9l-5 4z"/>',
  extras: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  screen: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  cog: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  hud: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="7.5" cy="15.5" r="2"/><path d="M13 16h5M14 8h4M6 8h4"/>',
  lobby: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5h4v5"/>',
  garage: '<path d="M14.7 6.3a4 4 0 0 0-5.3 5.3L3.5 17.5l3 3 5.9-5.9a4 4 0 0 0 5.3-5.3l-2.5 2.5-2.6-.4-.4-2.6z"/>',
  accounts: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 6.5h5M19 4.5l2 2-2 2M21 13h-5M18 11l-2 2 2 2"/>',
  note: '<path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
};
/*
 * Columns of the Tab statistics table (after the nickname): header cell by
 * position, row cells by the game's own class names. GS shares its place
 * with the level (in modes that show levels instead).
 */
const TAB_COLS = [
  { id: 'gs', n: 2, cells: ['gsCell', 'levelsCell'], label: 'GS', hint: 'gear score' },
  { id: 'device', n: 3, cells: ['deviceCell'], label: 'Turret alteration' },
  { id: 'defence', n: 4, cells: ['defenceCell'], label: 'Hull alteration' },
  { id: 'score', n: 5, cells: ['scoreCell'], label: 'Score' },
  { id: 'kd', n: 6, cells: ['dlCell'], label: 'Kills / deaths' },
  // (the client's own column, after the game's: tabKdTick)
  { id: 'kdr', client: true, label: 'K/D', hint: 'kills ÷ deaths' },
];
/** Seconds a flag message stays (F8 > Battle messages); taken/dropped default to 2, returned to 4. */
const FLAG_SEC_DEFAULT = { taken: 2, dropped: 2, returned: 4, captured: 4 };
function flagSec(kind) {
  const v = Number(settings.flagSec && settings.flagSec[kind]);
  const set = settings.flagSec && settings.flagSec[kind] != null;
  return set && v >= 0 && v <= 5 ? Math.round(v * 2) / 2 : (FLAG_SEC_DEFAULT[kind] || 4);
}
const MENU_SECTIONS = [
  { title: 'Battle', icon: 'battle', items: ['score', 'radar', 'fund', 'overdrive', 'killFeed', 'messages'] },
  { title: 'Chat', icon: 'chat', always: true, items: [{ game: 'showChat', label: 'Show chat', hint: 'same as the game setting', sub: [
    { chatLook: 'color', label: 'Text colour' }, { chatLook: 'size', label: 'Text size' }, { chatLook: 'line', label: 'Line spacing' }, { chatLook: 'font', label: 'Font' },
    { chatLook: 'time', label: 'Shown for' }, // (line length: the chat history's right edge in the HUD editor, his call)
    { feature: 'chatFade', label: 'Fade out', hint: 'before it disappears', patches: ['chatTime'] },
    { feature: 'chatLookLog', label: 'Apply to chat log too' }] }, 'chatLogBtn',
    { feature: 'chatLogCard', label: 'Chat log as a card', hint: 'a floating dark card, like the settings' },
    { feature: 'copyButtons', label: 'Copy buttons in chat log', hint: 'e.g. to translate' }] },
  { title: 'Your tank', icon: 'tank', items: ['ownBars', 'effects', 'supplies', 'sideButtons', 'emoteButton'] },
  { title: 'Other tanks', icon: 'tanks', items: ['titleNames', 'titleHp'] },
  { title: 'Screen', icon: 'screen', items: ['playerInfo', 'fps', 'clientInfo', { group: 'Info buttons', items: ['btnFullscreen', 'btnPause', 'btnTab'] }] },
];
/*
 * The F8 menu: the home page is a search field over a grid of tiles: the Battle HUD (MENU_SECTIONS) and these areas,
 * each a page of its own (menuPage = the area's id) with foldable sections. Items are feature rows (settings[feature],
 * unavailable when none of its patches applied) or { note } lines. (0.2.22, his wish: more pages, a search: typing shows
 * the matching rows of every page, usable right there.)
 */
const MENU_AREAS = [
  { id: 'battle', title: 'In battle', icon: 'battle', sections: [
    { title: 'End screen', icon: 'extras', items: [
      { feature: 'endScreen', label: 'See-through end screen', hint: 'the battlefield stays visible behind the results, the battle chat stays usable; your damage, health, distance and supplies used under the table', patches: ['myStats', 'endChat', 'mySupplies'] },
      { feature: 'endCamera', label: 'Look around on the end screen', hint: 'hold Alt, click the battlefield, move the mouse (wheel: closer / further)', patches: ['endCamera'] },
      { feature: 'endShot', label: 'Screenshot button', hint: 'under the results: saves a picture to Pictures › Goku’s Tanki Tweaks' },
    ] },
    { title: 'Tab statistics', icon: 'tab', items: [
      { feature: 'battleTimer', label: 'Battle timer', hint: 'in the Tab statistics, right of the battle’s name: counts up from when you join, starts again with the next round', patches: ['battleList'] },
      { feature: 'tabAway', label: 'Disconnected players in Tab', hint: 'Keep disconnected players greyed out in Tab while they hold a spot in a listed PRO battle. The timer estimates how long they have to reconnect.', patches: ['tabAway', 'battleList'] },
      { feature: 'tabSides', label: 'Bravo on the right', hint: 'in team Bravo your table on the right, Alfa’s on the left', patches: ['battleList'] },
      ...TAB_COLS.map((c) => ({ tab: c.id, label: c.label, hint: c.hint })),
    ] },
    { title: 'Replays', icon: 'extras', items: [
      { choice: 'replayMode', label: 'Record battles', hint: 'from the next battle you join; needs the match history', patches: ['replayRec'], options: [['never', 'Never'], ['manual', 'Manual'], ['always', 'Always']] },
      { feature: 'replayAskLeftZero', label: 'Ask to save if you leave with 0 points', hint: 'turn off to discard these replays automatically', show: { replayMode: 'manual' } },
      { feature: 'replaySaveZero', label: 'Save battles with score 0', show: { replayMode: 'always' } },
      { feature: 'replaySaveLeft', label: 'Save battles you left early', show: { replayMode: 'always' } },
      { choice: 'replayMax', label: 'Keep at most', options: [['100', '100 MB'], ['300', '300 MB'], ['1000', '1 GB'], ['0', 'Unlimited']] },
      { replayDir: true, label: 'Folder' },
      { replayInfo: true, label: 'Saved replays' },
    ] },
    { title: 'Pause menu', icon: 'battle', items: [
      { feature: 'battleList', label: 'Battle list in the pause menu', hint: 'browse & join battles during a battle', patches: ['battleList'] },
    ] },
    { title: 'Teams', icon: 'tanks', items: [
      { feature: 'legacyTeams', label: 'Legacy Team Colors', hint: 'like Flash: team Alfa red, Bravo blue', patches: ['legacyTeams'] },
    ] },
    { title: 'Mouse', icon: 'battle', items: [
      { feature: 'mouseJumps', label: 'No camera jumps', hint: 'mouse controls with mouse acceleration: the camera sometimes jumps by itself; those jumps are taken out' },
    ] },
  ] },
  { id: 'menu', title: 'Main menu', icon: 'home', sections: [
    { title: 'Main menu', icon: 'home', items: [
      { feature: 'playButtons', label: 'Quick buttons under PLAY', hint: 'Quick battle, Pro battles, Modes, event: one click less; a favourite in Quick access' },
      { feature: 'numberKeys', label: 'Number keys', hint: '1, 2, 3 ... for the main menu’s buttons, the cards of Pro battles, Modes, battle creation and the garage; protection: 1-4 pick the slot for the next module, Delete empties it' },
      { feature: 'escCancel', label: 'Esc ends a battle search', hint: 'on the main menu while the game searches a battle (also in fullscreen, instead of leaving it)' },
      { feature: 'battleLink', label: 'Battle link field', hint: 'paste a battle link (main menu or battle list), Enter opens it; private battles too', patches: ['battleList', 'gameStore', 'battleLink'] },
      { feature: 'matchHistory', label: 'Match history', hint: 'records your battles; entry in the main menu', patches: ['battleList', 'gameStore'] },
      { feature: 'tweakedBanner', label: 'TWEAKED board', hint: 'on the game’s logo; drops in after the client starts or F5' },
    ] },
    { title: 'Top bar', icon: 'screen', items: [
      { feature: 'topClock', label: 'Clock in the top bar', hint: 'the time and date, left of the fullscreen button' },
      { choice: 'clockFormat', label: 'Clock: time format', options: [['24', '24 h'], ['12', 'AM / PM']] },
      { feature: 'clockZones', label: 'World clock', hint: 'a click on the clock shows the time in big cities around the world' },
    ] },
  ] },
  { id: 'list', title: 'Battle list', icon: 'lobby', sections: [
    { title: 'Battle list', icon: 'lobby', items: [
      { feature: 'listColumns', label: 'Battle list columns', hint: 'map column, fund at the end, even widths, sorting', patches: ['battleList', 'gameStore'] },
      { feature: 'battleListKeys', label: 'Arrow keys in the battle list', hint: 'up/down in the list, all four in tiles; the mouse wheel too while the list has no scroll bar' },
      { feature: 'listFooter', label: 'Main menu buttons in the battle list', hint: 'match history, garage, friends, clan next to the create button', patches: ['listFooter'] },
      { feature: 'listFriends', label: 'Friends in the battle list', hint: 'friends per team beside "4 VS 4"', patches: ['battleList', 'gameStore'] },
      { feature: 'battlePresetsOn', label: 'Battle presets', hint: '"Save preset" in battle creation; the presets button above + in the battle list creates one in a click', patches: ['battlePresets'] },
      { feature: 'createInline', label: 'Battle creation: switches in the list', hint: 'private, bonus boxes ... toggle right where they are, no "Custom options" view', patches: ['createInline'] },
    ] },
  ] },
  { id: 'garage', title: 'Garage', icon: 'garage', sections: [
    { title: 'Garage', icon: 'garage', items: [
      { feature: 'garageTools', label: 'Garage tools', hint: 'tank presets, item search, tab bar under the items, Paints card, augment / skin / shot colour search, one "n more to unlock" card', patches: ['battleList', 'gameStore'] },
      { feature: 'tankSpin', label: 'Fast tank spin', hint: 'flick the tank in the hangar with the mouse: it spins much faster and for much longer', patches: ['tankSpin'] },
    ] },
  ] },
  { id: 'players', title: 'Players & accounts', icon: 'tanks', sections: [
    { title: 'Players', icon: 'tanks', items: [
      { feature: 'inviteBox', label: 'Battle invitations', hint: 'new look; the name: Copy name / Profile; "Show in battle list" opens the list on the battle', patches: ['inviteInfo', 'inviteBattle'] },
      { feature: 'friendBattles', label: 'Friends’ battles', hint: 'map & score under PRO, "Go to battle" in the friend’s menu', patches: ['battleList', 'friendMenu', 'gameStore'] },
      { feature: 'selfMenu', label: 'Your own name clickable', hint: 'in Tab and the end screen: Copy name / Profile; your name top left opens your profile', patches: ['selfMenu', 'battleList', 'gameStore'] },
      { feature: 'profileWindow', label: 'Profiles in a client window', hint: 'a player’s Profile opens in a window of its own (Esc closes it), not in your browser', patches: ['selfMenu'] },
    ] },
    { title: 'Accounts', icon: 'accounts', items: [
      { feature: 'accounts', label: 'Account switcher', hint: 'button in the top bar: switch accounts or open one in a window of its own (no passwords stored)', patches: ['battleList', 'gameStore'] },
      { note: 'Profiles: every account keeps its own settings (controls, mouse, graphics, sound, HUD). Manage them at the top of the game’s Settings › GAME: several per account, share codes.' },
    ] },
  ] },
  { id: 'music', title: 'Music', icon: 'note', sections: [
    { title: 'Music', icon: 'note', items: [
      { feature: 'spotify', label: 'Spotify panel', hint: 'its key (F9) in the game\'s Controls settings: the song playing, like it, play / pause, next, shuffle, repeat, volume (Premium)' },
      { feature: 'spotifyHotkeys', label: 'Spotify keys', hint: 'Ctrl+F10 previous, Ctrl+F11 play / pause, Ctrl+F12 next (keys: game Settings › Controls) (through the panel\'s Spotify login, Premium); a short note shows the song' },
      { feature: 'spotifyAutoNote', label: 'Next song note', hint: 'a short note at the top when a new song starts by itself (autoplay, the queue)' },
    ] },
  ] },
  { id: 'general', title: 'General', icon: 'cog', sections: [
    { title: 'Look & start', icon: 'cog', items: [
      { bgPick: true, label: 'Background picture', hint: 'your own picture behind the battle list' },
      { choice: 'bgDim', label: 'Background picture: darker', options: [['0', 'No'], ['0.3', 'A bit'], ['0.55', 'More']] },
      { feature: 'darkBg', label: 'Darker background', hint: 'dark grey instead of the game’s blue behind the loading screen, battle list, settings ...', patches: ['darkBg'] },
      { feature: 'settingsOverlay', label: 'Settings and invitations as a panel', hint: 'the settings and Invite friends float as a panel, the hangar or the battle keeps running behind, blurred; a click beside closes them' },
      { feature: 'skipStart', label: 'Skip "press any button to start"', hint: 'from the next start of the client' },
    ] },
    { title: 'In the background', icon: 'screen', items: [
      { feature: 'flashAway', label: 'Flash in the taskbar', hint: 'when a battle starts or an invitation comes while another window is in front' },
      { feature: 'muteAway', label: 'Mute in the background', hint: 'game sound off while another window is in front' },
    ] },
  ] },
];
const areaItems = (a) => a.sections.flatMap((sec) => sec.items);
const APP_NAME = 'Goku’s Tanki Tweaks';
let menuPage = 'home'; // 'home' | 'hud' | an area's id (MENU_AREAS)
let menuSearch = ''; // the home page's search (kept through redraws, emptied when the menu closes or a page opens)
// unfolded groups / collapsed sections are remembered in settings.menuUi

