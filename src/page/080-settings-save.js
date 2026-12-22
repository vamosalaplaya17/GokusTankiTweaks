ipcRenderer.on('tk:save-failed', (_e, label) => {
  if (['settings', 'profiles', 'match history'].includes(label)) toast('Couldn’t save ' + label + '. Retrying…', 5000);
});
/** The settings out to main.js now (also before a profile switch: a pending save must not land in the next one). */
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (hud._profReloading) return;
  const p = savePayload();
  sentClient = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, JSON.stringify(v)]));
  // An old page can finish a delayed save after this window changed profiles.
  hud._saveSeq = (hud._saveSeq || 0) + 1;
  ipcRenderer.send('tk:settings-set', p, { key: hud._profKey || PROFILE.key || null, pid: hud._profPid || PROFILE.pid || null, seq: hud._saveSeq });
}
// (what was sent last, per setting as JSON; clientDirty: something else than SAVE_QUIET differs from it)
var sentClient = null; // (var: save() may run before this line)
var SAVE_QUIET = new Set(['menu', 'toolbar', 'menuUi', 'spotifyPos', 'blBarPos', 'accListH', 'playTiles', 'listTabs', 'modeNames', 'garageTabNames', 'settingsIndex']);
function clientDirty() {
  const p = savePayload();
  if (!sentClient) { sentClient = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, JSON.stringify(v)])); return true; }
  return Object.keys(p).some((k) => !SAVE_QUIET.has(k) && JSON.stringify(p[k]) !== sentClient[k]);
}
function savePayload() {
  {
    return ({
      custom: settings.custom,
      preset: settings.preset,
      presets: settings.presets,
      toolbar: settings.toolbar || null,
      menu: settings.menu || null,
      menuUi: settings.menuUi,
      copyButtons: settings.copyButtons !== false,
      chatLogCard: settings.chatLogCard !== false,
      chatColor: hud.chatColorInt() != null ? settings.chatColor : null,
      chatSize: hud.chatSize(),
      chatLine: hud.chatLine(),
      chatWidth: hud.chatWidth(),
      chatTime: settings.chatTime === 0 ? 0 : hud.chatTime(10),
      chatFade: settings.chatFade !== false,
      chatFont: hud.chatFontName(),
      chatLookLog: settings.chatLookLog === true,
      legacyTeams: settings.legacyTeams === true,
      battleList: settings.battleList !== false,
      battleListKeys: settings.battleListKeys !== false,
      skipStart: settings.skipStart !== false,
      friendBattles: settings.friendBattles !== false,
      inviteBox: settings.inviteBox !== false,
      listFriends: settings.listFriends !== false,
      listColumns: settings.listColumns !== false,
      battleLink: settings.battleLink !== false,
      matchHistory: settings.matchHistory !== false,
      histShowLeft: settings.histShowLeft !== false,
      histShowZero: settings.histShowZero !== false,
      replays: settings.replays === true,
      replayMode: recMode(),
      replayAskLeftZero: settings.replayAskLeftZero !== false,
      replaySaveZero: settings.replaySaveZero !== false,
      replaySaveLeft: settings.replaySaveLeft !== false,
      replayMax: ['100', '1000', '0'].includes(settings.replayMax) ? settings.replayMax : '300',
      accounts: settings.accounts !== false,
      topClock: settings.topClock !== false,
      darkBg: settings.darkBg !== false,
      settingsOverlay: settings.settingsOverlay !== false,
      settingsIndex: settings.settingsIndex || null,
      tweakedBanner: settings.tweakedBanner !== false,
      clockFormat: settings.clockFormat === '12' ? '12' : '24',
      clockZones: settings.clockZones !== false,
      numberKeys: settings.numberKeys !== false,
      listFooter: settings.listFooter !== false,
      tankSpin: settings.tankSpin !== false,
      escCancel: settings.escCancel !== false,
      createInline: settings.createInline !== false,
      selfMenu: settings.selfMenu !== false,
      profileWindow: settings.profileWindow !== false,
      battlePresetsOn: settings.battlePresetsOn !== false,
      battlePresets: Array.isArray(settings.battlePresets) ? settings.battlePresets : [],
      spotify: settings.spotify !== false,
      // (null = cleared / given to another row: stays null, not F9 again)
      spotifyKey: ownKey('spotifyKey', { code: 'F9' }),
      spotifyHotkeys: settings.spotifyHotkeys !== false,
      spotifyAutoNote: settings.spotifyAutoNote !== false,
      searchKey: ownKey('searchKey', { code: 'KeyF', ctrl: true }),
      presetsKey: ownKey('presetsKey', PRESETS_KEY),
      hudWheelKey: ownKey('hudWheelKey', HUD_WHEEL_KEY),
      hudHideKey: ownKey('hudHideKey', HUD_HIDE_KEY),
      friendsKey: ownKey('friendsKey', FRIENDS_KEY),
      garageKey: ownKey('garageKey', GARAGE_KEY),
      historyKey: ownKey('historyKey', HISTORY_KEY),
      bookmarkKey: ownKey('bookmarkKey', BOOKMARK_KEY),
      accountsKey: ownKey('accountsKey', ACCOUNTS_KEY),
      copyLinkKey: ownKey('copyLinkKey', COPY_LINK_KEY),
      hudWheel: Array.isArray(settings.hudWheel) ? settings.hudWheel.filter((x) => typeof x === 'string') : [],
      spotifyPrevKey: ownKey('spotifyPrevKey', { code: 'F10', ctrl: true }),
      spotifyToggleKey: ownKey('spotifyToggleKey', { code: 'F11', ctrl: true }),
      spotifyNextKey: ownKey('spotifyNextKey', { code: 'F12', ctrl: true }),
      spotifyPos: settings.spotifyPos || null,
      blBarPos: settings.blBarPos || null,
      accListH: settings.accListH || null,
      accOpenAllAsk: settings.accOpenAllAsk !== false,
      playButtons: settings.playButtons !== false,
      playTiles: settings.playTiles || null,
      playFav: settings.playFav || null,
      listTabs: settings.listTabs || null,
      modeNames: settings.modeNames || null,
      garageTabNames: settings.garageTabNames || null,
      garageTools: settings.garageTools !== false,
      tabHide: settings.tabHide,
      resultColumns: settings.resultColumns,
      flagMessages: settings.flagMessages !== false,
      flagSec: settings.flagSec || null,
      ctfBlink: settings.ctfBlink !== false,
      flagTimer: settings.flagTimer !== false,
      battleTimer: settings.battleTimer !== false,
      tabAway: settings.tabAway !== false,
      tabSides: settings.tabSides === true,
      endScreen: settings.endScreen !== false,
      endCamera: settings.endCamera !== false,
      endShot: settings.endShot !== false,
      flashAway: settings.flashAway !== false,
      muteAway: settings.muteAway === true,
      mouseJumps: settings.mouseJumps !== false,
      bgDim: ['0', '0.3', '0.55'].includes(settings.bgDim) ? settings.bgDim : '0.3',
      menuKeys: settings.menuKeys,
      odFormat: settings.odFormat || 'pct',
    });
  }
}
// (the baseline once the page's settings are set up: the first change of the session is told apart, too)
setTimeout(() => { try { if (!sentClient) clientDirty(); } catch (e) { /* first save sets it */ } }, 0);

