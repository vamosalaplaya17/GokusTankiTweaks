/*
 * Battle chat log as a card (0.2.22, his wish; setting chatLogCard): the game's chat log in a battle (the lobby chat's
 * window, ChatComponentStyle-chatWindow, without channels / input) as the settings / friends panels look: a floating dark
 * card, no blur. Game's window (module with ChatComponentStyle): absolute, top / bottom 0, right slid in by an animation
 * (-50% -> 0), width 37.5rem, inset light line on the left; messages container absolute, top 3.5rem / bottom 4rem (room for
 * the lobby chat's channels and input, empty here). Margins keep the slide-in (an !important right would stop it); no
 * overflow hidden: the resize handle sits just outside its left edge. The lobby chat (has an input) is left alone.
 */
// (the game's chat history draws emote pictures ~3 px (at 1080p) above the text's middle and the rank star ~1 px below it:
// centred by the client, in the chat's units u (a line = 23 u); his find from a screenshot, 0.2.23)
const CHAT_EMOTE_DY = 4.5, CHAT_ICON_DY = -1.5;
const CHAT_FADE = 0.35; // seconds the battle chat history takes to fade out (patch chatTime)
const CHAT_CARD = 'body:has(.BattleComponentStyle-canvasContainer) .ChatComponentStyle-chatWindow:not(:has(input, textarea, .ChatComponentStyle-upMenu, .ChatComponentStyle-sendButton))';
// In Chromium a :has() followed by a universal descendant selector can restyle
// the whole document for each label added anywhere, even outside a battle.
// Check the chat window itself when its contents change, before paint.
const CHAT_LOG = 'body .ChatComponentStyle-chatWindow[data-tk-chatlog]';
function markChatLog() {
  for (const win of document.getElementsByClassName('ChatComponentStyle-chatWindow')) {
    win.toggleAttribute('data-tk-chatlog', win.matches(CHAT_CARD));
  }
}
function chatLogCard() {
  if (!document.documentElement) return;
  const on = settings.chatLogCard !== false;
  if (on !== document.documentElement.hasAttribute('data-tk-chatcard')) document.documentElement.toggleAttribute('data-tk-chatcard', on);
  if (!on || document.getElementById('tk-chatcard')) return;
  const st = document.createElement('style');
  st.id = 'tk-chatcard';
  const w = `html[data-tk-chatcard] ${CHAT_LOG}`;
  st.textContent = `${w} { margin: .6em !important; background: rgba(14, 17, 20, .97) !important; border: 1px solid rgba(255, 255, 255, .08) !important;
  border-radius: .9em !important; box-shadow: 0 1.5em 4.5em rgba(0, 0, 0, .55) !important; box-sizing: border-box;
  min-width: min(37.5em, 100% - 1.2em) !important;
  top: auto !important; bottom: 0 !important; height: auto !important; min-height: 3em; max-height: calc(100% - 1.2em) !important;
  display: flex !important; flex-direction: column; }
/* (as high as its messages, up to the window's height, then they scroll: the game's wrapper and messages box are absolute) */
${w} > div:not(.ChatComponentStyle-chatResize) { position: relative !important; inset: auto !important; height: auto !important; flex: 1 1 auto;
  min-height: 0; display: flex; flex-direction: column; }
${w} .ChatComponentStyle-messagesContainer { position: relative !important; inset: auto !important; height: auto !important; flex: 1 1 auto;
  min-height: 0; overflow-y: auto; padding: .55em .7em !important; box-sizing: border-box; }
/* (the game's resize handle: a light full-height bar at the left edge, past the round corners: only on hover, inside them) */
${w} .ChatComponentStyle-chatResize { background: transparent !important; top: .9em !important; bottom: .9em !important; height: auto !important;
  border-radius: .2em; transition: background .15s; z-index: 1; }
${w} .ChatComponentStyle-chatResize:hover { background: rgba(255, 255, 255, .25) !important; }
/* (a row per message across the card: name and text in one line, the text wrapping on like a sentence) */
${w} .ChatComponentStyle-messageRow { display: block !important; align-self: stretch !important; width: auto !important; max-width: none !important;
  box-sizing: border-box; padding: .4em .7em !important; margin-top: .3em !important; margin-bottom: 0 !important;
  background: rgba(255, 255, 255, .05) !important; border-radius: .45em !important; line-height: 1.35 !important; transition: background .15s;
  overflow-wrap: anywhere; user-select: text !important; }
${w} .ChatComponentStyle-messageRow * { user-select: text !important; }
${w} .ChatComponentStyle-messageRow:hover { background: rgba(255, 255, 255, .09) !important; }
${w} .ChatComponentStyle-messageRow .ChatComponentStyle-chatUserLabelsContainer { display: inline !important; margin: 0 .35em 0 0 !important; }
${w} .ChatComponentStyle-messageRow .ChatComponentStyle-chatUserLabel { display: inline-flex !important; align-items: center; vertical-align: top; gap: .25em; }
${w} .ChatComponentStyle-messageRow .ChatComponentStyle-chatUserLabel img { width: 1.1em; height: 1.1em; }
${w} .ChatComponentStyle-messageRow .ChatComponentStyle-message { display: inline !important; margin: 0 !important; padding: 0 !important; }`;
  (document.head || document.documentElement).append(st);
}
/** The chat log's text like the chat history's ("Apply to chat log too", 0.2.22): message colour, font and size of its rows.
 * The battle chat's input row always (his wish): the typed text gets colour + font, text and label the size (zoom: the game's
 * sizes are its own units; the row grows with it, its 4em height becomes a minimum). */
const CHAT_IN = '[class*="BattleChatComponentStyle-inputContainer"]';
function chatLookCss() {
  if (!document.documentElement) return;
  let st = document.getElementById('tk-chatlook');
  const c = hud.chatColorInt() != null ? settings.chatColor : '', f = hud.chatFont(), z = hud.chatSize();
  const css = [
    c && `${CHAT_IN} input { color: ${c} !important; caret-color: ${c} !important; }`,
    f && `${CHAT_IN} input, ${CHAT_IN} input::placeholder { font-family: ${f} !important; font-synthesis:none; }`,
    // (the input takes the room left, not its text's width: the row kept changing width between team / all with another font
    // or size; the row keeps its height (the team button is 100 % of it), the zoomed input loses its padding above / below)
    // (always: the row (inputContainerAllies / ...All, no base class) can't get narrower than its icon + label + the input's
    // own width; where that decides (his window / scale) the row was wider with "Send to team:" than "Send to all:" (his
    // find, not in the browser): the input takes only the room left)
    `${CHAT_IN} { min-width: 0 !important; } ${CHAT_IN} > input { flex: 1 1 0 !important; min-width: 0 !important; width: 0 !important; }`,
    // (size: a font size in the game's own unit (its rule: 20 / 16 em for the input and the label), not zoom: zoom scaled their
    // boxes too)
    z !== 1 && `${CHAT_IN} > input, ${CHAT_IN} > span { font-size: ${+(1.25 * z).toFixed(4)}em !important; } ${CHAT_IN} > input { padding-top: 0 !important; padding-bottom: 0 !important; }`,
    ...(settings.chatLookLog !== true ? [] : [
      c && `${CHAT_LOG} .ChatComponentStyle-message { color: ${c} !important; }`,
      f && `${CHAT_LOG} .ChatComponentStyle-messageRow, ${CHAT_LOG} .ChatComponentStyle-messageRow * { font-family: ${f} !important; font-synthesis:none; }`,
      z !== 1 && `${CHAT_LOG} .ChatComponentStyle-messageRow { font-size: ${Math.round(z * 100)}% !important; }`,
    ]),
  ].filter(Boolean).join('\n');
  if (!css) { if (st) st.remove(); return; }
  if (!st) { st = document.createElement('style'); st.id = 'tk-chatlook'; (document.head || document.documentElement).append(st); }
  if (st.textContent !== css) st.textContent = css;
}
/*
 * Darker background (0.2.19, his wish; setting darkBg): the game's blue gradient (#395673 in the middle bottom, #001926 at
 * the edges) in dark grey. Patch darkBg turns the gradient's colours into the variables set here; the loading screen
 * before the game's script (the page's own .preloader) gets the same by a rule. Set at once at the page's start (the
 * loading screen) and again whenever the settings are saved (the F8 switch: live).
 */
// (the page's gradient (#395673 -> #001926) and the lobby's layer over it (#203040 -> #03080D): both dark grey)
const DARK_BG = ['#08090a', '#010101', '#060708', '#000000'];
function darkBg() {
  if (!document.documentElement) return;
  let st = document.getElementById('tk-darkbg');
  if (settings.darkBg === false) { if (st) st.remove(); return; }
  if (st) return;
  st = document.createElement('style');
  st.id = 'tk-darkbg';
  st.textContent = `:root { --tk-bg1: ${DARK_BG[0]}; --tk-bg2: ${DARK_BG[1]}; --tk-bg3: ${DARK_BG[2]}; --tk-bg4: ${DARK_BG[3]}; }`
    // (the loading screen's logo upside down, as the client's own icon (the game's turned 180°), his wish 0.2.19: the page's
    // first loading screen and the game's own one use the same picture. The page's is centred by translate(-50%, -50%):
    // the turn goes into that transform ("rotate" alone turned it around its unshifted place: off to the side); the
    // game's own is placed without a transform: "rotate" turns it in place)
    + ' .preloader img.logo { transform: translate(-50%, -50%) rotate(180deg) !important; }'
    + ' img[src*="/static/images/logo."]:not(.logo) { rotate: 180deg; }'
    + ` .preloader { background: radial-gradient(50% 100% at 50% 100%, ${DARK_BG[0]} 0%, ${DARK_BG[1]} 100%) !important; }`;
  (document.head || document.documentElement).append(st);
}
/*
 * Own background picture (0.2.25, his roadmap; F8 > General > Look & start): behind the battle list only (his wish; at first
 * also behind settings and loading screens). main.js keeps it (tk:bg-get = a data: URL, tk:bg when it changes). Drawn ONCE, at
 * the page's start, into a canvas of the window's size (cover, darker by settings.bgDim), and that canvas is put into the
 * battle list's full-screen layer, under its contents, in the moment the list is built: as a CSS background the browser
 * decoded it only once the list was on screen (it came late, his find). The strip next to the create button
 * (320 bgStrip) and the battle list's copy behind the panels (060) draw from it.
 */
const bgPic = { url: '', img: null, pos: { x: 0.5, y: 0.5, z: 1 }, canvas: null, key: '', ver: 0, job: 0, view: null };
/** Where the picture lies in a W x H window: it always fills it (z = 1 just so), x / y = which part of what sticks out. */
function bgRect(iw, ih, W, H, pos) {
  const s = Math.max(W / iw, H / ih) * pos.z, w = iw * s, h = ih * s;
  return [(W - w) * pos.x, (H - h) * pos.y, w, h];
}
/** How much smaller a picked one is kept: enough for a 4K window whatever its shape (5120 x 1440 stays), 16 megapixels at most. */
function bgShrink(w, h) {
  return Math.min(1, Math.max(3840 / w, 2160 / h), Math.sqrt(16e6 / (w * h)), 8192 / Math.max(w, h));
}
/** A picked file (its bytes) -> a JPEG for main.js and its size, or null: not a picture the browser can read. */
async function bgConvert(bytes) {
  let bmp = null;
  try { bmp = await createImageBitmap(new Blob([bytes])); } catch (e) { return null; }
  const k = bgShrink(bmp.width, bmp.height), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height); // (see-through parts come out black)
  bmp.close();
  const jpg = await new Promise((res) => { c.toBlob(res, 'image/jpeg', 0.92); });
  return jpg ? { bytes: new Uint8Array(await jpg.arrayBuffer()), w: c.width, h: c.height } : null;
}
const BG_LIST = 'Lobby.Battles.List';
async function bgPicLoad() {
  const job = ++bgPic.job;
  let url = '', img = null, pos = null;
  try {
    const u = await ipcRenderer.invoke('tk:bg-get');
    if (u && u.url) { img = new Image(); img.src = u.url; await img.decode(); url = u.url; pos = u.pos; }
  } catch (e) { url = ''; }
  if (job !== bgPic.job) return; // (a newer one is on its way)
  bgPic.url = url;
  bgPic.img = url ? img : null;
  bgPic.pos = pos || { x: 0.5, y: 0.5, z: 1 };
  bgPic.key = '';
  bgPicDraw();
  bgPicPlace();
}
ipcRenderer.on('tk:bg', bgPicLoad);
ipcRenderer.on('tk:bg-pos', (_e, pos) => { if (pos) { bgPic.pos = pos; bgPicDraw(); } }); // (moved in another window)
/** The picture into its canvas (only when the picture, the window's size or "darker" changed). */
function bgPicDraw() {
  const img = bgPic.img;
  if (!img) {
    if (bgPic.canvas) { bgPic.canvas.remove(); bgPic.canvas = null; bgPic.ver++; if (bgPic.view) bgPic.view(); }
    return;
  }
  const k = window.devicePixelRatio || 1;
  const W = Math.round(innerWidth * k), H = Math.round(innerHeight * k);
  const dim = Math.min(0.8, Math.max(0, Number(settings.bgDim) || 0));
  const key = `${W}x${H}|${dim}|${bgPic.pos.x},${bgPic.pos.y},${bgPic.pos.z}`;
  if (!W || !H || bgPic.key === key) return;
  bgPic.key = key;
  if (!bgPic.canvas) {
    bgPic.canvas = document.createElement('canvas');
    bgPic.canvas.setAttribute('data-tk-bgcanvas', '');
  }
  const c = bgPic.canvas, g = c.getContext('2d');
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  c.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;z-index:-1;pointer-events:none';
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, ...bgRect(img.naturalWidth, img.naturalHeight, W, H, bgPic.pos));
  if (dim) { g.fillStyle = `rgba(0,0,0,${dim})`; g.fillRect(0, 0, W, H); }
  bgPic.ver++;
  if (bgPic.view) bgPic.view(); // (F8's small view of it)
}
window.addEventListener('resize', () => { try { bgPicDraw(); } catch (e) { /* the old size */ } });
/** The canvas in the battle list's layer (the list's nearest full-screen box with a background), or out of the page. */
function bgPicPlace() {
  if (bgPic.img && !bgPic.canvas) bgPicDraw(); // (loaded before the window had a size)
  const c = bgPic.canvas;
  if (!c) return;
  const LIST = '[class*="ProBattlesComponentStyle-"]', on = screenWatch.prev === BG_LIST;
  if (c.isConnected) {
    // (out only once the list itself is gone: the game goes to the other screen first and draws the list on for a moment;
    // taken out then, the background flashed as the friends list opened, his find)
    if (on || c.parentElement.querySelector(LIST)) return;
    c.parentElement.style.isolation = '';
    c.remove();
  }
  if (!on) return;
  const list = document.querySelector(LIST);
  for (let el = list; el && el !== document.body && el.id !== 'app-root'; el = el.parentElement) {
    if (!getComputedStyle(el).backgroundImage.includes('gradient')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < innerWidth * 0.95 || r.height < innerHeight * 0.95) continue;
    // (a stacking context of its own: the canvas lies over its background and under everything in it)
    el.style.isolation = 'isolate';
    el.append(c);
    return;
  }
}
bgPicLoad();
/*
 * Settings over the screen behind (0.2.19, his wish: "some hover menu so you can still see the screen behind"; setting
 * settingsOverlay). The game shows one screen at a time and stops drawing the hangar on its settings screen (checked: the
 * hangar's canvas stays empty there), so the main menu is pictured just before: while the pointer is on the main menu's
 * items (main.js capturePage, half size, at most every 1.5 s), drawn blurred and darkened into a canvas behind the
 * settings (#tk-setbg, in #root before the game's #app-root). The look itself is CSS (html[data-tk-setov] + :has on the
 * settings' own block), so it's there the moment the settings open. A click beside the panel = the game's back. No picture
 * (opened another way, or too old): the dark background only.
 */
const SET_BLOCK = '.SettingsComponentStyle-blockContentOptions';
// (more screens as a panel like the settings, 0.2.19 his wish: Invitations (the pause menu's Invite friends; its panel = the
// game's centre block) and the friends list (its list block). screen: the game's screen names; card: the element made
// the card)
const INVW_BLOCK = '.InvitationWindowsComponentStyle-centerBlock';
const PANELS = [
  { id: 'invite', card: INVW_BLOCK, screen: (g) => g === 'Lobby.Battles.List.InviteToBattle' },
  { id: 'friends', card: '.FriendListComponentStyle-containerFriends', screen: (g) => /^Lobby\.Friends\./.test(g) },
];
const panelScreen = (g) => !!g && PANELS.some((p) => p.screen(g));
// Own clans also have Requests. It reuses the Members container.
const clanPanel = name => /^Lobby\.Clans\.(Info|Members|Requests)$/.test(name);
// In a battle the copy sits beside the clan screen. In the lobby it sits
// behind #app-root, like the Home or battle list copy behind Friends.
const CLAN_LAYER = ':is(#tk-battlelistcopy[data-tk-clan-open] + div, #app-root[data-tk-clan-open] > div)';
const SETOV_CSS = `
html[data-tk-setov] #app-root > div:has(${SET_BLOCK}) { background: transparent !important; }
html[data-tk-setov] body:has(${SET_BLOCK}) #tk-setbg { display: block; }
html[data-tk-setov] ${SET_BLOCK} { background: rgba(14, 17, 20, .93); border: 1px solid rgba(255, 255, 255, .08); border-radius: .9em;
  box-shadow: 0 1.5em 4.5em rgba(0, 0, 0, .55); margin-top: 1.4em; padding: 1.6em 1.6em 1.6em 0 !important; }
/* (the game's content box has its padding on top of a height of 100%: it stuck out 30 px below, which shows with a frame.
   Its height less that padding, not box-sizing: that made it narrower, and the wider rows inside (Controls, Security) were
   cut off at both sides) */
html[data-tk-setov] ${SET_BLOCK} .SettingsComponentStyle-scrollingMenu { padding-top: 1.8em !important; height: calc(100% - 1.8em) !important;
  border-radius: .6em; }
/* (the Support tab's few lines in the middle of the box, 0.2.19, his wish) */
html[data-tk-setov] ${SET_BLOCK} .SettingsComponentStyle-scrollingMenu[data-tk-setmid] { flex-direction: column; justify-content: center; }
html[data-tk-setov] ${SET_BLOCK} .SettingsComponentStyle-scrollingMenu[data-tk-setmid] > * { flex: none; height: auto !important; min-height: 0 !important; }
#tk-setbg { display: none; position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
/* (patch keepHangar: the real hangar keeps running under the settings: blurred live, the picture isn't needed) */
html[data-tk-setov] #app-root > div:has(${SET_BLOCK}):not(:has(.BattleComponentStyle-canvasContainer ${SET_BLOCK})) {
  backdrop-filter: blur(.75em) brightness(.55) saturate(.9); }
html[data-tk-setov] body:has(#app-root > canvas.-visible:not(#tankPreviewCanvas)) #tk-setbg { display: none !important; }
/* (shown, the game lifts the hangar's canvas above the screens: under the settings it goes below them, with the copy of
   the main menu (#tk-menucopy, after #app-root) above it; #root isolated so both stay above its own background) */
html[data-tk-setov] body:has(${SET_BLOCK}) #root { isolation: isolate; }
html[data-tk-setov] #app-root:has(> div ${SET_BLOCK}) > canvas:not(#tankPreviewCanvas) { z-index: -1 !important; }
#tk-menucopy { display: none; position: absolute; inset: 0; z-index: -1; pointer-events: none; }
html[data-tk-setov] body:has(${SET_BLOCK}) #tk-menucopy[data-tk-for="menu"] { display: block; }
/* (over a battle: the settings sit in the battle's own layer, whose full-screen dark background goes; the live battle behind
   blurred and darker. No picture / copy of the main menu there) */
html[data-tk-setov] .BattleComponentStyle-canvasContainer > div:has(${SET_BLOCK}) { background: transparent !important;
  backdrop-filter: blur(.75em) brightness(.55) saturate(.9); }
html[data-tk-setov] body:has(.BattleComponentStyle-canvasContainer ${SET_BLOCK}) :is(#tk-setbg, #tk-menucopy) { display: none !important; }
/* (Invitations and the friends list the same way (PANELS, panelOverlay): the layers from the card up to its screen
   marked, their backgrounds see-through, the outermost one blurs what's behind: the battle, or in the lobby the hangar
   with the copy of the main menu) */
html[data-tk-setov] body:has([data-tk-panel]) [data-tk-panelov] { background: transparent !important; background-image: none !important; }
html[data-tk-setov] body:has([data-tk-panel]) [data-tk-panelov="root"] { backdrop-filter: blur(.75em) brightness(.55) saturate(.9); }
html[data-tk-setov] body:has([data-tk-panel]) #root { isolation: isolate; }
html[data-tk-setov] #app-root:has([data-tk-panel]) > canvas:not(#tankPreviewCanvas) { z-index: -1 !important; }
html[data-tk-setov] body:has([data-tk-panel]):not(:has(.BattleComponentStyle-canvasContainer [data-tk-panel])) #tk-menucopy[data-tk-for="menu"] { display: block; }
/* Keep the list above the battle canvas. Isolate the preview and tabs so they can't paint over the panel. */
#tk-battlelistcopy { display: none; position: absolute; inset: 0; isolation: isolate; overflow: hidden; background: #000; pointer-events: none; }
html[data-tk-setov] .BattleComponentStyle-canvasContainer:has([data-tk-panel]) > #tk-battlelistcopy,
html[data-tk-setov] :is(#tk-battlelistcopy, #tk-menucopy)[data-tk-for="clan"] { display: block; }
html[data-tk-setov] #root:has(> #app-root[data-tk-clan-open]) { isolation: isolate; }
html[data-tk-setov] #app-root[data-tk-clan-open] > canvas:not(#tankPreviewCanvas) { z-index: -1 !important; }
/* Keep the snapshot laid out for scroll restoration. Hide it while the real list is visible. */
.BattleComponentStyle-canvasContainer:has(.ProBattlesComponentStyle-battlesContainer, .ProBattlesComponentStyle-scrollBattlePick) > #tk-battlelistcopy[data-tk-for="clan"] { visibility: hidden; }
html[data-tk-setov] ${CLAN_LAYER}:has(.BreadcrumbsComponentStyle-headerContainer) {
  background: transparent !important; backdrop-filter: blur(.75em) brightness(.55) saturate(.9);
}
/* The game changes only Info's outer margin on short screens. Members
   also adds a second margin above its search row. */
html[data-tk-setov] ${CLAN_LAYER}
  :is(.ClanInfoComponentStyle-horizontalWrapperClan, .FriendListComponentStyle-containerMembers) {
  margin-top: .625em !important;
}
html[data-tk-setov] ${CLAN_LAYER}
  :is(.ClanInfoComponentStyle-containerParametersClan, .FriendListComponentStyle-containerMembers) {
  --tk-clan-pad: .7em;
  position: relative; isolation: isolate;
  & > :first-child { anchor-name: --tk-clan-head; margin-top: var(--tk-clan-pad) !important; }
  & > :last-child:not(:first-child) { anchor-name: --tk-clan-end; }
  &::after {
    content: ""; position: absolute; z-index: -1; pointer-events: none;
    top: anchor(--tk-clan-head top, 0px); bottom: anchor(--tk-clan-end bottom, 0px);
    left: anchor(--tk-clan-head left, 0px); right: anchor(--tk-clan-head right, 0px);
    margin: calc(-1 * var(--tk-clan-pad)); border-radius: .9em;
    background: #101419; border: 1px solid rgba(255,255,255,.1); box-shadow: 0 1.5em 4.5em rgba(0,0,0,.55);
  }
  & > :is(.ClanHeaderComponentStyle-blockInform, .ClanInfoComponentStyle-messageClan) { border-radius: .45em; }
}
/* The native Members table extends 1.125em past the search row for its
   scrollbar. Reserve that space inside the card and keep column edges aligned. */
html[data-tk-setov] ${CLAN_LAYER}
  .FriendListComponentStyle-containerMembers > .TableComponentStyle-table {
  & > .TableComponentStyle-tBody { width: 71.25em !important; }
  & > thead, & > thead > tr, & > tbody tr { width: calc(71.25em - 1.125em) !important; }
}
html[data-tk-setov] #tk-battlelistcopy[data-tk-return] + div:has(.BreadcrumbsComponentStyle-headerContainer) {
  visibility: hidden; pointer-events: none;
}
html[data-tk-setov] #tk-battlelistcopy[data-tk-return]::after {
  content: ""; position: absolute; left: 50%; top: 50%; width: 1.6em; height: 1.6em;
  border: .2em solid #ffffff45; border-top-color: white; border-radius: 50%; z-index: 9999;
  opacity: 0; animation: tk-list-load .75s linear .15s infinite;
}
@keyframes tk-list-load { from { opacity: 1; transform: translate(-50%, -50%); } to { opacity: 1; transform: translate(-50%, -50%) rotate(1turn); } }
/* (the card: a layer behind the block's contents, measured from them (panelMeasure: --tk-pl / -pt / -pw / -ph); the game's
   block keeps its own sizes: padding on it squeezed Invitations (rows cut off, INVITE outside), and the friends list's
   column is centred by its size) */
html[data-tk-setov] [data-tk-panel] { isolation: isolate; }
html[data-tk-setov] [data-tk-panel][data-tk-relative] { position: relative; }
html[data-tk-setov] [data-tk-panel][data-tk-lower] { top: 1.1em; }
html[data-tk-setov] [data-tk-panel="friends"][style*="--tk-request-x"] > .TableComponentStyle-table { translate: var(--tk-request-x) 0; }
html[data-tk-setov] [data-tk-panel="invite"][style*="--tk-buttons-y"] .InvitationWindowsComponentStyle-buttonsContainer { translate: 0 var(--tk-buttons-y); }
html[data-tk-setov] [data-tk-panel="invite"][style*="--tk-users-max"] .InvitationWindowsComponentStyle-usersScroll { max-height: var(--tk-users-max) !important; }
/* (REQUEST tab, his wish "make it look better": a title like the friends tab's, a flat header, rows like the friends list's
   (taller, rounded, a larger rank picture and name), ACCEPT filled green, DECLINE / DECLINE ALL a red outline; the table
   lined up with the header row (panelMeasure)) */
html[data-tk-setov] [data-tk-panel="friends"] [data-tk-reqtitle] { margin-right: auto; align-self: center; font-weight: 700; font-size: 1.3em;
  color: #fff; text-transform: uppercase; white-space: nowrap; }
html[data-tk-setov] [data-tk-panel="friends"] [data-tk-reqtitle] b { margin-left: .35em; color: rgb(255, 188, 9); }
html[data-tk-setov] [data-tk-panel="friends"] [class*="FriendRequestComponentStyle-buttonDeclineAll"] { height: 2.5em !important; padding: 0 1.4em !important;
  width: auto !important; background: transparent !important; border: 1px solid rgba(255, 124, 124, .45) !important; border-radius: .45em; transition: background .15s; }
html[data-tk-setov] [data-tk-panel="friends"] [class*="FriendRequestComponentStyle-buttonDeclineAll"]:hover { background: rgba(255, 124, 124, .12) !important; }
/* (the NAME / ACTION header left out, his call: only a sort by name) */
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-thead { display: none !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row { min-height: 3.3em !important; height: 3.3em !important; align-items: center;
  background: rgba(255, 255, 255, .06) !important; border-radius: .45em; transition: background .15s; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row:hover { background: rgba(255, 255, 255, .1) !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row td { align-self: center; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="InviteUsersComponentStyle-rangContainer"],
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="InviteUsersComponentStyle-rangNormal"] { width: 2em !important; height: 2em !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="InviteUsersComponentStyle-rangContainer"] { margin-right: .5em; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="InviteUsersComponentStyle-sizeNickName"] span { font-size: 1.15rem !important; font-weight: 500; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row :is([class*="FriendRequestComponentStyle-buttonDecline"], [class*="FriendRequestComponentStyle-buttonAccept"]) {
  height: 2.1em !important; min-width: 7em; padding: 0 .9em !important; box-sizing: border-box; display: flex; align-items: center; justify-content: center;
  border-radius: .4em; cursor: pointer; transition: background .15s, filter .15s; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row :is([class*="FriendRequestComponentStyle-buttonDecline"], [class*="FriendRequestComponentStyle-buttonAccept"]) span {
  font-size: .9em !important; font-weight: 700 !important; letter-spacing: .04em; text-transform: uppercase; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="FriendRequestComponentStyle-buttonDecline"] { background: transparent !important;
  border: 1px solid rgba(255, 124, 124, .45) !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="FriendRequestComponentStyle-buttonDecline"]:hover { background: rgba(255, 124, 124, .12) !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="FriendRequestComponentStyle-buttonAccept"] { background: rgb(118, 255, 51) !important;
  border: 1px solid rgb(118, 255, 51) !important; margin-left: .5em; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="FriendRequestComponentStyle-buttonAccept"] span { color: rgb(12, 28, 4) !important; }
html[data-tk-setov] [data-tk-panel="friends"] .TableComponentStyle-row [class*="FriendRequestComponentStyle-buttonAccept"]:hover { filter: brightness(1.12); }

html[data-tk-setov] [data-tk-panel="friends"][style*="--tk-tbmax"] .TableComponentStyle-table { height: auto !important; min-height: 0 !important; flex: none !important; }
/* (the game's body: min-height 39em, height inherit) */
html[data-tk-setov] [data-tk-panel="friends"][style*="--tk-tbmax"] .TableComponentStyle-tBody { height: auto !important; min-height: 0 !important; flex: none !important; max-height: var(--tk-tbmax); }
html[data-tk-setov] [data-tk-panel][style*="--tk-pw"]::before { content: ''; position: absolute; z-index: -1; pointer-events: none;
  left: var(--tk-pl); top: var(--tk-pt); width: var(--tk-pw); height: var(--tk-ph); background: rgba(14, 17, 20, .93);
  border: 1px solid rgba(255, 255, 255, .08); border-radius: .9em; box-shadow: 0 1.5em 4.5em rgba(0, 0, 0, .55); box-sizing: border-box; }`;
const setOv = { bmp: null, at: 0, asking: false };
function settingsSnap() {
  if (settings.settingsOverlay === false || setOv.asking || Date.now() - setOv.at < 1500) return;
  setOv.asking = true;
  ipcRenderer.invoke('tk:snap').then(async (buf) => {
    if (!buf || !buf.length) return;
    const bmp = await createImageBitmap(new Blob([buf], { type: 'image/jpeg' }));
    if (setOv.bmp && setOv.bmp.close) setOv.bmp.close();
    setOv.bmp = bmp;
    setOv.at = Date.now();
  }).catch(() => {}).finally(() => { setOv.asking = false; });
}
/** The picture into the canvas: blurred, darker (only when the settings open with a new one). */
function settingsBackdrop() {
  const root = document.getElementById('root');
  if (!root) return;
  let c = document.getElementById('tk-setbg');
  if (!c) { c = document.createElement('canvas'); c.id = 'tk-setbg'; root.insertBefore(c, root.firstChild); }
  const w = Math.max(1, Math.round(innerWidth / 2)), h = Math.max(1, Math.round(innerHeight / 2));
  const picture = setOv.bmp && Date.now() - setOv.at < 300000 ? setOv.bmp : null;
  if (c._picture === picture && c.width === w && c.height === h) return;
  c._picture = picture;
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#06080a';
  g.fillRect(0, 0, w, h);
  // (a picture of the main menu from the last 5 minutes; a bit larger than the window, so the blur has no light edge)
  if (picture) {
    // The full-screen layer blurs the fallback and the menu together.
    g.drawImage(picture, -w * 0.03, -h * 0.03, w * 1.06, h * 1.06);
  }
}
function settingsOverlay() {
  if (!document.documentElement) return;
  // (in a battle too, 0.2.19 his wish: there the live battle is behind it, blurred; the main menu's picture / copy only in
  // the lobby)
  const on = settings.settingsOverlay !== false;
  if (hud._setCrawling && (!on || !hud._setCrawling.block.isConnected)) stopSettingsScan();
  if (on !== document.documentElement.hasAttribute('data-tk-setov')) document.documentElement.toggleAttribute('data-tk-setov', on);
  if (!on) {
    if (document.querySelector('[data-tk-panelov], [data-tk-panel]')) panelOverlay();
    hud._setOpened = hud._setFront = null;
    return;
  }
  if (!document.getElementById('tk-setov-css')) { const st = document.createElement('style'); st.id = 'tk-setov-css'; st.textContent = SETOV_CSS + SETTABS_CSS; (document.head || document.documentElement).append(st); }
  if (document.querySelector(PANEL_PARTS)) panelOverlay();
  const block = document.querySelector(SET_BLOCK);
  if (!block) { hud._setOpened = hud._setFront = null; return; }
  if (!block.closest('.BattleComponentStyle-canvasContainer')) { settingsBackdrop(); menuCopyShow(); }
  // (over a battle: in front once more when the panel appears, in case the game put it in the background before its screen
  // said Settings (patch battleBehind keeps it there from then on))
  else if (hud._setFront !== block) { hud._setFront = block; try { if (window.__tkBattleFront) window.__tkBattleFront(); if (window.__tkBattleShow) window.__tkBattleShow(); } catch (e) { /* stays */ } }
  // (the Support tab = the last of the tabs, marked active by the game (SettingsMenuComponentStyle-activeItemOptions): its
  // content centred in the box)
  const items = block.querySelectorAll('[class*="SettingsMenuComponentStyle-menuItemOptions"]');
  const last = items[items.length - 1];
  const mid = !!last && [...last.classList].some((c) => /activeItemOptions$/.test(c));
  const box = block.querySelector('.SettingsComponentStyle-scrollingMenu');
  if (box && box.hasAttribute('data-tk-setmid') !== mid) box.toggleAttribute('data-tk-setmid', mid);
  settingsTabs(block);
}
