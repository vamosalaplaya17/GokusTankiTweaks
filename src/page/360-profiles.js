/* ------------------------------------------------------------------ account switcher
 * The game remembers a login as a hash in localStorage ("entrance_hash_key"; older: "name-userHash")
 * and a device trusted for 2FA as "two_fa_hash_key"; at start it logs in with them (LoginViaHash).
 * Whoever you're logged in as is kept (accounts.js in main.js, encrypted) with those two; switching
 * writes another account's into localStorage and reloads, "Add account" clears the login hash and
 * reloads to the game's login screen (password, captcha and 2FA there as always). The button: a copy
 * of the top bar's fullscreen cell (the one with the "F11" label), right after it.
 */
const ACC_ICON = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor"><circle cx="9" cy="7.5" r="4"/>'
  + '<path d="M1.5 20.5c0-4 3.4-6.5 7.5-6.5s7.5 2.5 7.5 6.5v.5h-15z"/>'
  + '<path d="M16.5 5h5M19.5 2.8 21.7 5l-2.2 2.2M21.5 11h-5M18.5 8.8 16.3 11l2.2 2.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ACC_KEYS = { hash: 'entrance_hash_key', old: 'name-userHash', single: 'single_entrance_hash_key', twofa: 'two_fa_hash_key' };
const accStore = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
// A window opened for an account ("open in a new window"; its own session): that account's saved login goes
// into the game's storage before the game starts (it logs in with it as with "remember me").
try {
  const boot = ipcRenderer.sendSync('tk:acc-boot');
  if (boot && boot.hash) {
    localStorage.setItem(ACC_KEYS.hash, boot.hash);
    localStorage.removeItem(ACC_KEYS.old);
    localStorage.removeItem(ACC_KEYS.single);
    if (boot.twofa) localStorage.setItem(ACC_KEYS.twofa, boot.twofa);
    // (its game settings came with its profile at the start: PROFILE)
  }
} catch (e) { /* the normal window */ }
/** The game's own settings from this window's storage (profiles; a new account window's first profile). */
function gamePrefs() {
  const out = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      // (also the per-player ones, "<n>_settings.control...": main.js keeps the account's own)
      // (sound: "settings:audio.*", with a colon)
      // (and the key bindings "keys.<Action>.<n>", 0.2.15)
      // (the list / cards views are per player too, "<n>_display_battles_as_cards": the game reads and writes them only
      // in the player's layer; without the prefix they never reached a profile, so "Import from main account" missed it)
      // (an own regex, not GAME_PREF_KEY: writeGamePrefs calls this at start, before that const exists)
      if (/^(-?\d+_)?(settings[.:]|keys\.([A-Za-z]+\.\d+|mapping)$|display_battles_as_cards$|display_mission_as_cards$)|^user_changed_graphics_settings$/.test(k)) out[k] = localStorage.getItem(k);
    }
  } catch (e) { /* none */ }
  return out;
}
/** You and your login hash: saved whenever it's there (and changed). */
function accCapture() {
  // (not while a switch / add is going on: the storage already holds the next account's pass while the
  // game still shows the old account; saving then put one account's pass under another's name, 0.1.128-0.1.132)
  if (settings.accounts === false || hud._accBusy) return;
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !nav.me || !store) return;
  let me = null;
  try { me = nav.me(store); } catch (e) { /* not yet */ }
  if (!me) return;
  const key = longHex(me.id) || String(me.id);
  const hash = accStore(ACC_KEYS.hash) || accStore(ACC_KEYS.old);
  const twofa = accStore(ACC_KEYS.twofa);
  const score = me.score != null ? kNum(me.score) : null;
  hud._accMe = { key, name: String(me.name), clan: me.clan ? String(me.clan) : '', rank: kNum(me.rank), score, hasHash: !!hash };
  if (!hash) return;
  const sig = `${key}|${hash}|${twofa}|${hud._accMe.name}|${hud._accMe.clan}|${hud._accMe.rank}`;
  // (the experience points (the switcher's order, 0.2.18) change with every kill: saved along with the rest, else at most
  // every 5 minutes)
  const scoreDue = score != null && score !== hud._accScore && Date.now() - (hud._accScoreAt || 0) > 300000;
  if (hud._accSig === sig && !scoreDue) return;
  hud._accSig = sig;
  if (score != null) { hud._accScore = score; hud._accScoreAt = Date.now(); }
  ipcRenderer.invoke('tk:acc-save', { key, name: hud._accMe.name, clan: hud._accMe.clan, rank: hud._accMe.rank, score, hash, twofa: twofa || null })
    .then(() => { if (hud._accOpen) renderAccounts(); }).catch(() => {});
}
/*
 * Account profiles (main.js): once the game says who is logged in, main.js hears it (tk:profile-bind). The
 * account this window started with: from then on the game's settings here go into its profile (when they change,
 * at most every 3 s, and when the page closes). Another account with a profile: its game settings are written and
 * the page starts once more (at most once a minute, so a mix-up can't loop).
 */
/** Another profile's client settings into this page, in place (no new start). */
function takeClientSettings(s) {
  for (const k of Object.keys(s)) settings[k] = s[k];
  normalizePresets(); // (plain objects again: these settings may lack presets, or carry odd ones)
  refreshTab();
}
/*
 * Logging in on the game's password form (0.2.15, his wish: one loading screen instead of two): when the login is about
 * to go out (a press / Enter there), the name typed goes to main.js (tk:profile-pre); a known account other than the
 * window's comes back with its profile, written now, before the game logs in and reads the player's settings. The bind
 * after the login then finds it right (no second start). Unknown names: the bind's new start, as before.
 */
let preBoundName = '';
function loginPreBind() {
  if (hud._profKey || hud._accBusy) return;
  if (gameScreen(lobbyStore()) !== 'Entrance.LoginByPassword') return;
  const f = document.querySelector('input:not([type=password]):not([type=hidden]):not([type=checkbox])');
  const name = f ? String(f.value || '').trim() : '';
  if (!name || name.toLowerCase() === preBoundName) return;
  preBoundName = name.toLowerCase();
  let r = null;
  try { r = ipcRenderer.sendSync('tk:profile-pre', name); } catch (e) { r = null; }
  if (!r || (!r.key && !r.fresh)) return;
  PROFILE.key = r.key || null;
  PROFILE.pid = r.pid || null;
  // (a new account (r.fresh): the game's battle / controls / sound / GAME tab at its defaults, this PC's graphics kept;
  // the bind after the login makes its profile out of that)
  let game = r.game;
  if (r.fresh) {
    game = { 'tk:clear': Array.isArray(r.clear) ? r.clear : [] };
    for (const [k, v] of Object.entries(gamePrefs())) if (/^settings\.graphics\./.test(k)) game[k] = v;
  }
  hud._profSwitching = true; // (the client's own write: not a change of yours for the storage watch)
  try { if (game && Object.keys(game).length) writeGamePrefs(game, r.key || null); } finally { hud._profSwitching = false; }
  if (r.settings && typeof r.settings === 'object') takeClientSettings(r.settings);
}
window.addEventListener('pointerdown', () => { try { loginPreBind(); } catch (e) { hud.warn('login profile', e); } }, true);
window.addEventListener('keydown', (e) => { if (e.key === 'Enter') { try { loginPreBind(); } catch (err) { hud.warn('login profile', err); } } }, true);
function profileBind() {
  if (hud._accBusy || hud._profBinding) return;
  const nav = window.__tkNav, store = lobbyStore();
  let me = null;
  try { me = nav && nav.me && store ? nav.me(store) : null; } catch (e) { me = null; }
  const key = me && (longHex(me.id) || null);
  if (!key || hud._profKey === key) return;
  hud._profBinding = true;
  ipcRenderer.invoke('tk:profile-bind', key, String(me.name || ''), gamePrefs()).then((r) => {
    hud._profBinding = false;
    // (the storage as it is goes into the profile once (0.2.15): marked as sent right away, what the profile lacked (the
    // key bindings, new in profiles) never got there until something changed)
    if (r && (r.ok || r.reload)) recPendAsk();
    if (r && r.ok) { hud._profKey = key; hud._profPid = r.pid; hud._profSent = null; return; }
    if (r && r.reload) {
      clearTimeout(saveTimer);
      saveTimer = null;
      let last = 0;
      try { last = +sessionStorage.getItem('tk-prof-reload') || 0; } catch (e) { /* none */ }
      // (the client's own write: not a change of yours for the storage watch, gamePrefTouched)
      hud._profSwitching = true;
      try { if (r.game && Object.keys(r.game).length) writeGamePrefs(r.game, key); } finally { hud._profSwitching = false; }
      hud._profKey = key;
      hud._profPid = r.pid;
      hud._profSent = JSON.stringify(gamePrefs());
      // (only with a login the game can start again with: logged in without "remember me", a new start would show the
      // login screen once more; then the settings are taken over here, the game's own from the next start)
      const canRestart = !!(accStore(ACC_KEYS.hash) || accStore(ACC_KEYS.old) || accStore(ACC_KEYS.single));
      if (canRestart && Date.now() - last > 60000) {
        try { sessionStorage.setItem('tk-prof-reload', String(Date.now())); } catch (e) { /* none */ }
        ipcRenderer.send('tk:log', 'profiles: another account than expected, its profile loaded: starting again');
        hud._profReloading = hud._profSwitching = true;
        location.reload();
      } else if (r.settings && typeof r.settings === 'object') {
        // (no second start within a minute: this page takes the account's client settings over now, so its next save
        // doesn't put the previous account's into this profile; the game's own settings come with the next start)
        takeClientSettings(r.settings);
        ipcRenderer.send('tk:log', `profiles: another account than expected, its client settings taken over (${canRestart ? 'no second start within a minute' : 'no saved login to start again with'})`);
      }
    }
  }).catch(() => { hud._profBinding = false; });
}
function profileGameSave(confirm = false) {
  if (!hud._profKey || hud._accBusy || hud._profSwitching) return;
  const g = gamePrefs(), s = JSON.stringify(g);
  if (!confirm && s === hud._profSent) return;
  hud._profSent = s;
  hud._saveSeq = (hud._saveSeq || 0) + 1;
  ipcRenderer.send('tk:profile-game', hud._profKey, hud._profPid, g, hud._saveSeq);
}
setInterval(() => { try { profileBind(); } catch (e) { /* next time */ } }, 3000);
// (the game's settings: saved 0.3 s after the game writes one (storage watch below); this check catches anything missed)
setInterval(() => { try { if (!gameSaveTimer) profileGameSave(); } catch (e) { /* next time */ } }, 2000);

/*
 * The game writing one of its settings (you changed it on its settings screen): into the profile 0.3 s after the last
 * write, so a quick series of changes is one save. Watched on the storage itself (Storage.prototype: the game's own
 * localStorage calls; installed after the start-up write of the profile's settings).
 */
let gameSaveTimer = null;
const GAME_PREF_KEY = /^(-?\d+_)?(settings[.:]|keys\.([A-Za-z]+\.\d+|mapping)$|display_battles_as_cards$|display_mission_as_cards$)|^user_changed_graphics_settings$/;
function gamePrefTouched(k) {
  if (!GAME_PREF_KEY.test(String(k)) || hud._profSwitching || hud._accBusy) return;
  savedBusy();
  clearTimeout(gameSaveTimer);
  gameSaveTimer = setTimeout(() => {
    gameSaveTimer = null;
    // Even an unchanged value can still be waiting for a disk retry.
    profileGameSave(true);
  }, 300);
}
try {
  const SP = Storage.prototype, set = SP.setItem, rem = SP.removeItem;
  // (REAL_LS: the stand-in of the login vault passes the game's writes on to the real storage)
  SP.setItem = function (k, v) { const r = set.call(this, k, v); try { if (this === REAL_LS) gamePrefTouched(k); } catch (e) { /* */ } return r; };
  SP.removeItem = function (k) { const r = rem.call(this, k); try { if (this === REAL_LS) gamePrefTouched(k); } catch (e) { /* */ } return r; };
} catch (e) { /* the 2 s check still saves them */ }

/*
 * "Saving… / Saved to <profile>" (his wish: see that a change went into the profile; 0.1.231: calm when changing
 * things quickly). Shown only while you're changing settings (the game's settings screen, the client menu, its layout
 * editor). A change -> "Saving…" at once; main.js answers every save (tk:prof-saved); once nothing more is waiting
 * (client save 0.25 s, game save 0.3 s after the last change) -> "Saved to <profile>" once, then it fades. On the
 * GAME tab the profile's "In use" tag says the same.
 */
const SAVED_CSS = `
[data-tk-saved] { position: fixed; left: 50%; bottom: 3.2vh; z-index: 2147483000; pointer-events: none; display: flex; align-items: center; gap: 8px;
  padding: 7px 14px 7px 11px; border-radius: 6px; background: rgba(0,25,38,.92); border: 1px solid rgba(255,255,255,.22); color: #fff;
  font: 13px RubikRegular, sans-serif; box-shadow: 0 4px 18px rgba(0,0,0,.45); opacity: 0; transform: translate(-50%, 6px);
  transition: opacity .18s, transform .18s, border-color .18s; white-space: nowrap; }
[data-tk-saved].on { opacity: 1; transform: translate(-50%, 0); }
[data-tk-saved].done { border-color: rgba(118,255,51,.5); }
[data-tk-saved] .ic { width: 15px; height: 15px; flex: none; display: grid; place-items: center; }
[data-tk-saved] .ic svg { width: 15px; height: 15px; color: rgb(118,255,51); }
[data-tk-saved] .spin { width: 11px; height: 11px; border-radius: 50%; border: 2px solid rgba(191,213,255,.3); border-top-color: rgb(191,213,255);
  animation: tk-saved-spin .7s linear infinite; }
@keyframes tk-saved-spin { to { transform: rotate(360deg); } }
[data-tk-saved] b { font-weight: 400; color: rgb(118,255,51); }
[data-tk-profiles] .tkp-tag { min-width: 5.2em; text-align: right; }
[data-tk-profiles] .tkp-tag.busy { color: rgb(191,213,255); }
[data-tk-profiles] .tkp-tag.saved { color: #fff; }`;
const SAVED_TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
let savedState = null, savedTimer = null;
const savedContext = () => !!(document.querySelector('.SettingsComponentStyle-scrollingMenu') || panel || editLayer);
const savesWaiting = () => saveTimer != null || gameSaveTimer != null;
function savedShow(state, name) {
  if (!document.getElementById('tk-saved-css')) {
    const st = document.createElement('style'); st.id = 'tk-saved-css'; st.textContent = SAVED_CSS; document.head.append(st);
  }
  let el = document.querySelector('[data-tk-saved]');
  if (!el) { el = document.createElement('div'); el.setAttribute('data-tk-saved', ''); document.body.append(el); }
  if (savedState !== state || state === 'saved') {
    el.innerHTML = state === 'busy' ? '<span class="ic"><span class="spin"></span></span><span>Saving…</span>'
      : state === 'failed' ? '<span>Couldn’t save your profile. Retrying…</span>'
      : `<span class="ic">${SAVED_TICK}</span><span>Saved to <b>${histEsc(name || 'your profile')}</b></span>`;
    el.classList.toggle('done', state === 'saved');
  }
  savedState = state;
  // (still wanted by then: a hide in between, e.g. the window minimized past the 4 s timeout, must not bring it back)
  requestAnimationFrame(() => { if (savedState) el.classList.add('on'); });
  const tag = document.querySelector('[data-tk-profiles] .tkp-row.on .tkp-tag');
  if (tag) { tag.textContent = state === 'busy' ? 'Saving…' : state === 'failed' ? 'Retrying…' : '✓ Saved'; tag.classList.toggle('busy', state === 'busy'); tag.classList.toggle('saved', state === 'saved'); }
}
function savedHide() {
  savedState = null;
  clearTimeout(savedTimer);
  const el = document.querySelector('[data-tk-saved]');
  if (el) el.classList.remove('on');
  const tag = document.querySelector('[data-tk-profiles] .tkp-row.on .tkp-tag');
  if (tag) { tag.textContent = 'In use'; tag.classList.remove('busy', 'saved'); }
}
/** A change is on its way into the profile. */
function savedBusy() {
  if (!hud._profPid || !savedContext()) return;
  clearTimeout(savedTimer);
  savedShow('busy');
  savedTimer = setTimeout(savedHide, 4000); // (no answer: not left spinning)
}
/** main.js: a save of the profile is done (changed: it really changed something). */
function savedAck(info) {
  if (!info || info.pid !== hud._profPid || (info.seq != null && info.seq !== hud._saveSeq)) return;
  if (info.name) hud._profName = info.name;
  if (info.failed) {
    if (!savedContext()) { toast('Couldn’t save your profile. Retrying…', 4000); return; }
    clearTimeout(savedTimer);
    savedShow('failed');
    savedTimer = setTimeout(savedHide, 8000);
    return;
  }
  // (an answer with nothing new while nothing was shown: a window dragged, a name learnt ...)
  if (!info.changed && savedState !== 'busy' && savedState !== 'failed') return;
  if (!savedContext()) { if (savedState) savedHide(); return; }
  if (savesWaiting()) return; // (more changes are on the way: their answer settles it)
  clearTimeout(savedTimer);
  savedShow('saved', hud._profName);
  savedTimer = setTimeout(savedHide, 1800);
}
ipcRenderer.on('tk:prof-saved', (_e, info) => { try { savedAck(info); } catch (e) { /* only a note */ } });

/*
 * The profile manager: at the top of the game's settings, GAME tab (its content has GameSettingsStyle-
 * gameSettingsBlock), above Language, in the game's look. The selected profile takes every change (client and game
 * settings). A click on another profile switches (the page starts again: the game reads its settings only at its
 * start; not in a battle, that would leave it). New = a copy of the selected one; double-click a name to rename;
 * share = a code into the clipboard; import = a code from the clipboard (a new profile).
 */
const PM_CSS = `
[data-tk-profiles] { margin: 0 0 1.4em; color: #fff; }
[data-tk-profiles] .tkp-hint { color: rgba(191,213,255,.72); font-size: .78em; margin: .25em 0 .8em; line-height: 1.35; max-width: 34em; }
[data-tk-profiles] .tkp-list { display: flex; flex-direction: column; gap: .35em; max-width: 30em; }
[data-tk-profiles] .tkp-row { display: flex; align-items: center; gap: .6em; padding: .5em .5em .5em .8em; border-radius: .35em;
  background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.12); cursor: pointer; }
[data-tk-profiles] .tkp-row:hover { border-color: rgba(191,213,255,.55); }
[data-tk-profiles] .tkp-row.on { border-color: rgb(118,255,51); background: linear-gradient(90deg, rgba(118,255,51,.16), rgba(118,255,51,.05) 60%); cursor: default;
  box-shadow: inset .28em 0 0 rgb(118,255,51), 0 0 .9em rgba(118,255,51,.18); }
[data-tk-profiles] .tkp-row { gap: .5em; }
[data-tk-profiles] .tkp-row .tkp-ic { --c: 191,213,255; width: 2.2em; height: 2.2em; padding: 0; justify-content: center; border-radius: 50%;
  color: rgb(var(--c)); background: rgba(var(--c),.12); transition: background .12s, color .12s, box-shadow .12s; }
[data-tk-profiles] .tkp-row .tkp-ic svg { width: 1.3em; height: 1.3em; }
[data-tk-profiles] .tkp-row .tkp-ic:hover { color: #fff; background: rgba(var(--c),.32); box-shadow: 0 0 0 1px rgba(var(--c),.6); }
[data-tk-profiles] .tkp-row .c-share { --c: 96,164,255; }
[data-tk-profiles] .tkp-row .c-reset { --c: 255,188,9; }
[data-tk-profiles] .tkp-row .c-paste { --c: 180,140,255; }
[data-tk-profiles] .tkp-row .c-del { --c: 255,102,102; }
[data-tk-profiles] .tkp-row .tkp-ic.del:hover, [data-tk-profiles] .tkp-row .tkp-ic.del.sure { color: #fff; }
[data-tk-profiles] .tkp-row .tkp-ic.sure { width: auto; padding: 0 .75em; border-radius: 1.1em; background: rgba(var(--c),.32); }
[data-tk-profiles] .tkp-big.prime { background: rgb(118,255,51); border-color: rgb(118,255,51); color: #08151d; font-weight: 700; }
[data-tk-profiles] .tkp-big.prime:hover { background: rgb(150,255,100); border-color: rgb(150,255,100); }
[data-tk-profiles] .tkp-row.multi { padding-left: .3em; }
[data-tk-profiles] .tkp-grip { flex: none; align-self: stretch; display: flex; align-items: center; padding: 0 .15em; margin-right: -.2em; font-size: 1.1em;
  color: rgba(191,213,255,.3); cursor: grab; user-select: none; touch-action: none; }
[data-tk-profiles] .tkp-grip:hover, [data-tk-profiles] .tkp-row.drag .tkp-grip { color: #fff; }
[data-tk-profiles] .tkp-row.drag { position: relative; z-index: 3; cursor: grabbing; box-shadow: 0 .5em 1.2em rgba(0,0,0,.55); }
[data-tk-profiles] .tkp-row.drag * { cursor: grabbing; }
[data-tk-profiles] .tkp-btn.tkp-star { padding: .2em; color: rgba(191,213,255,.4); }
[data-tk-profiles] .tkp-btn.tkp-star svg { width: 1.45em; height: 1.45em; }
[data-tk-profiles] .tkp-btn.tkp-star svg { fill: none; stroke: currentColor; stroke-width: 2; stroke-linejoin: round; }
[data-tk-profiles] .tkp-btn.tkp-star.main { color: rgb(255,204,0); cursor: default; background: none; }
[data-tk-profiles] .tkp-btn.tkp-star.main svg { fill: currentColor; }
[data-tk-profiles] .tkp-dot { flex: none; width: .55em; height: .55em; border-radius: 50%; background: rgba(255,255,255,.25); }
[data-tk-profiles] .on .tkp-dot { background: rgb(118,255,51); box-shadow: 0 0 .45em rgb(118,255,51); }
[data-tk-profiles] .tkp-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
[data-tk-profiles] .tkp-tag { flex: none; font-size: .72em; color: rgb(118,255,51); text-transform: uppercase; letter-spacing: .04em; }
[data-tk-profiles] .tkp-btn { flex: none; background: none; border: 0; color: rgb(191,213,255); cursor: pointer; padding: .25em .4em; border-radius: .25em;
  font: inherit; font-size: .8em; display: inline-flex; align-items: center; gap: .35em; }
[data-tk-profiles] .tkp-btn svg { width: 1.15em; height: 1.15em; }
[data-tk-profiles] .tkp-btn:hover { background: rgba(255,255,255,.1); color: #fff; }
[data-tk-profiles] .tkp-btn.del:hover, [data-tk-profiles] .tkp-btn.del.sure { color: rgb(255,102,102); }
[data-tk-profiles] .tkp-btn[data-tip] { position: relative; }
[data-tk-profiles] .tkp-btn[data-tip]:not(.sure):hover::after { content: attr(data-tip); position: absolute; bottom: calc(100% + .55em); left: 50%; translate: -50% 0;
  white-space: nowrap; font-size: .9em; padding: .3em .6em; border-radius: .3em; background: #0a1a24; border: 1px solid rgba(191,213,255,.3); color: #fff;
  box-shadow: 0 .3em .8em rgba(0,0,0,.45); pointer-events: none; z-index: 6; animation: tkp-tip .12s .35s both; }
@keyframes tkp-tip { from { opacity: 0; translate: -50% .2em; } to { opacity: 1; translate: -50% 0; } }
[data-tk-profiles] .tkp-bar { position: relative; display: flex; flex-wrap: wrap; gap: .6em; margin-top: .7em; }
[data-tk-profiles] .tkp-pop { position: absolute; z-index: 5; width: min(26em, 100%); overflow-wrap: anywhere; padding: .85em 1em .9em; border-radius: .45em; box-sizing: border-box;
  background: linear-gradient(180deg, #13303f 0%, #0a1a24 100%); border: 1px solid rgba(191,213,255,.3); box-shadow: 0 .8em 2em rgba(0,0,0,.55);
  opacity: 0; translate: 0 -.4em; transition: opacity .12s ease, translate .12s ease; }
[data-tk-profiles] .tkp-pop.in { opacity: 1; translate: 0 0; }
[data-tk-profiles] .tkp-pop.info { width: auto; max-width: 22em; }
[data-tk-profiles] .tkp-big.off, [data-tk-profiles] .tkp-big.off:hover { opacity: .4; border-color: rgba(255,255,255,.35); background: rgba(255,255,255,.06); cursor: default; }
[data-tk-profiles] .tkp-pop::before { content: ''; position: absolute; top: -.4em; left: var(--tkp-arrow, 2em); width: .7em; height: .7em; rotate: 45deg;
  background: #13303f; border-left: 1px solid rgba(191,213,255,.3); border-top: 1px solid rgba(191,213,255,.3); }
[data-tk-profiles] .tkp-pop-t { font-size: .85em; font-weight: 700; color: #fff; }
[data-tk-profiles] .tkp-pop-s { font-size: .75em; color: rgba(191,213,255,.75); margin-top: .3em; }
[data-tk-profiles] .tkp-pop .tkp-sh-err { margin-top: .4em; }
[data-tk-profiles] .tkp-pop-b { display: flex; gap: .5em; margin-top: .8em; }
[data-tk-profiles] .tkp-pop-b button { flex: 1; font: inherit; font-size: .78em; font-weight: 700; padding: .5em; border-radius: .3em; cursor: pointer;
  border: 1px solid rgba(255,255,255,.3); background: rgba(255,255,255,.06); color: rgba(255,255,255,.85); }
[data-tk-profiles] .tkp-pop-b button:hover { border-color: #fff; color: #fff; }
[data-tk-profiles] .tkp-pop-b .tkp-pop-yes { border-color: rgb(118,255,51); color: rgb(118,255,51); background: rgba(118,255,51,.1); }
[data-tk-profiles] .tkp-pop-b .tkp-pop-yes:hover { background: rgba(118,255,51,.2); color: rgb(118,255,51); }
[data-tk-profiles] .tkp-pop-b .tkp-pop-yes:disabled, [data-tk-profiles] .tkp-pop-b .tkp-pop-rep:disabled { opacity: .5; cursor: default; }
[data-tk-profiles] .tkp-pop-b .tkp-pop-rep { border-color: rgb(255,188,9); color: rgb(255,188,9); background: rgba(255,188,9,.1); }
[data-tk-profiles] .tkp-pop-b .tkp-pop-rep:hover { background: rgba(255,188,9,.2); color: rgb(255,188,9); }
[data-tk-profiles] .tkp-pop:not(.info) { width: 25em; }
[data-tk-profiles] .tkp-pop-b .tkp-pop-no { flex: .7; }
[data-tk-profiles] .tkp-big { font: inherit; font-size: .8em; color: #fff; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.35);
  border-radius: .3em; padding: .55em 1.1em; cursor: pointer; text-transform: uppercase; letter-spacing: .03em; }
[data-tk-profiles] .tkp-big:hover { border-color: #fff; background: rgba(255,255,255,.12); }
[data-tk-profiles] .tkp-note { font-size: .78em; color: rgb(255,188,9); min-height: 1.3em; margin-top: .45em; }
[data-tk-profiles] .tkp-share { margin: 0 0 .2em; padding: .75em .9em .8em; border-radius: .35em; background: rgba(0,0,0,.22); border: 1px solid rgba(191,213,255,.25); }
[data-tk-profiles] .tkp-sh-head { font-size: .78em; color: rgba(191,213,255,.85); margin-bottom: .6em; }
[data-tk-profiles] .tkp-sh-grid { display: grid; grid-template-columns: 1fr 1fr; gap: .45em 1em; }
[data-tk-profiles] .tkp-preview, [data-tk-profiles] .tkp-pop .tkp-sh-grid { font-size: .9em; overflow-wrap: anywhere; }
[data-tk-profiles] .tkp-preview:not(:empty), [data-tk-profiles] .tkp-preview .tkp-sh-grid, [data-tk-profiles] .tkp-pop .tkp-sh-grid { margin-top: .75em; }
[data-tk-profiles] .tkp-sh-part { display: flex; align-items: center; gap: .5em; font-size: .82em; cursor: pointer; user-select: none; }
[data-tk-profiles] .tkp-sh-part input { appearance: none; flex: none; width: 1.1em; height: 1.1em; margin: 0; border-radius: .2em; cursor: pointer;
  border: 1px solid rgba(255,255,255,.45); background: rgba(255,255,255,.06); display: grid; place-items: center; }
[data-tk-profiles] .tkp-sh-part input:checked { background: rgb(118,255,51); border-color: rgb(118,255,51); }
[data-tk-profiles] .tkp-sh-part input:checked::after { content: ''; width: .3em; height: .55em; border: solid #0b1a22; border-width: 0 .14em .14em 0;
  transform: translateY(-.06em) rotate(45deg); }
[data-tk-profiles] .tkp-sh-part:hover input:not(:checked) { border-color: #fff; }
[data-tk-profiles] .tkp-sh-bar { display: flex; align-items: center; gap: .6em; margin-top: .8em; }
[data-tk-profiles] .tkp-share.reset { border-color: rgba(255,102,102,.35); }
[data-tk-profiles] .tkp-big.danger:hover, [data-tk-profiles] .tkp-big.danger.sure { border-color: rgb(255,102,102); color: rgb(255,140,140); background: rgba(255,102,102,.1); }
[data-tk-profiles] .tkp-big:disabled { opacity: .4; cursor: default; border-color: rgba(255,255,255,.35); background: rgba(255,255,255,.06); }
[data-tk-profiles] .tkp-code { display: block; width: 100%; box-sizing: border-box; height: 5.6em; resize: none; font: .72em/1.35 Consolas, monospace; color: #fff;
  background: rgba(0,0,0,.35); border: 1px solid rgba(191,213,255,.35); border-radius: .3em; padding: .45em .55em; outline: none; word-break: break-all; }
[data-tk-profiles] .tkp-code:focus { border-color: rgba(191,213,255,.8); }
[data-tk-profiles] textarea.tkp-code { scrollbar-width: thin; scrollbar-color: rgba(191,213,255,.35) transparent; }
[data-tk-profiles] .tkp-code.line { height: auto; margin-top: .9em; padding: .6em .75em; font-size: .75em; white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis; color: rgba(255,255,255,.75); cursor: text; }
[data-tk-profiles] .tkp-code.line:focus { color: #fff; }
[data-tk-profiles] .tkp-big.ok, [data-tk-profiles] .tkp-big.ok:hover { border-color: rgb(118,255,51); color: rgb(118,255,51); background: rgba(118,255,51,.1); }
[data-tk-profiles] .tkp-code::placeholder { color: rgba(191,213,255,.45); }
[data-tk-profiles] .tkp-sh-err { font-size: .75em; color: rgb(255,140,140); }
[data-tk-profiles] .tkp-edit { flex: 1; min-width: 0; font: inherit; color: #fff; background: rgba(0,0,0,.35); border: 1px solid rgba(191,213,255,.6);
  border-radius: .25em; padding: .05em .35em; outline: none; }`;
const PM_SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>';
const PM_PASTE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M12 9v7M9 13l3 3 3-3"/></svg>';
const PM_RESET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 2.6-6.4"/><path d="M3 4v5h5"/></svg>';
const PM_BIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
function profileManager() {
  const scroll = document.querySelector('.SettingsComponentStyle-scrollingMenu');
  const show = !!(scroll && scroll.querySelector('.GameSettingsStyle-gameSettingsBlock') && hud._profKey);
  let box = document.querySelector('[data-tk-profiles]');
  if (!show) { if (box) { box.remove(); hud._pmBox = box; } return; }
  if (box && box.parentElement === scroll && scroll.firstElementChild === box) return;
  if (box) box.remove();
  if (!document.getElementById('tk-profiles-css')) {
    const st = document.createElement('style');
    st.id = 'tk-profiles-css';
    st.textContent = PM_CSS;
    document.head.appendChild(st);
  }
  // (the box from the last time the tab was up, already filled: it comes in at its full height and is refreshed in place;
  // an empty new one filled a moment later made the tab jump, 0.2.19)
  box = box || hud._pmBox;
  if (!box) {
    box = document.createElement('div');
    box.setAttribute('data-tk-profiles', '');
    for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'dblclick', 'wheel']) box.addEventListener(t, (e) => e.stopPropagation());
  }
  hud._pmBox = box;
  scroll.insertBefore(box, scroll.firstChild);
  pmRender(box);
}
/** The profiles box built ahead (off the page) once the settings are open, so the GAME tab gets it filled at once. */
function profileManagerAhead() {
  if (hud._pmBox || !hud._profKey) return;
  const box = document.createElement('div');
  box.setAttribute('data-tk-profiles', '');
  for (const t of ['mousedown', 'pointerdown', 'mouseup', 'pointerup', 'click', 'dblclick', 'wheel']) box.addEventListener(t, (e) => e.stopPropagation());
  if (!document.getElementById('tk-profiles-css')) { const st = document.createElement('style'); st.id = 'tk-profiles-css'; st.textContent = PM_CSS; document.head.appendChild(st); }
  hud._pmBox = box;
  pmRender(box, '', true);
}
async function pmRender(box, note = '', ahead = false) {
  const request = box._tkRender = {};
  const v = await ipcRenderer.invoke('tk:prof-list').catch(() => null);
  if (box._tkRender !== request) return;
  // (ahead: built off the page, ready for the GAME tab; profileManagerAhead)
  if (!box.isConnected && !(ahead && box === hud._pmBox)) return;
  box.textContent = '';
  // (the title in the game's own style, as its "Language")
  const h = document.createElement('h3');
  h.className = 'SettingsComponentStyle-dropDownTitle';
  h.textContent = 'Profiles';
  const hint = document.createElement('div');
  hint.className = 'tkp-hint';
  hint.textContent = 'Every setting (controls, mouse, graphics, sound, your HUD ...) is saved into the selected profile as you change it. Double-click a name to rename it.';
  box.append(h, hint);
  if (!v) { const n = document.createElement('div'); n.className = 'tkp-note'; n.textContent = 'Profiles show once the game has logged you in.'; box.append(n); return; }
  const list = document.createElement('div');
  list.className = 'tkp-list';
  for (const p of v.list) {
    const on = p.id === v.active;
    if (on) hud._profName = p.name;
    const row = document.createElement('div');
    const multi = v.list.length > 1;
    row.className = `tkp-row${on ? ' on' : ''}${multi ? ' multi' : ''}`;
    row._tkId = p.id;
    const dot = document.createElement('span'); dot.className = 'tkp-dot';
    const name = document.createElement('span'); name.className = 'tkp-name'; name.textContent = p.name;
    // (0.2.14, his wish, with more than one profile: a grip to drag the row into another place, and a star for the
    // account's main profile: deleting the one in use goes back to it)
    if (multi) {
      const grip = document.createElement('span');
      grip.className = 'tkp-grip'; grip.textContent = '⠿';
      grip.addEventListener('pointerdown', (e) => pmDrag(e, box, list, row, grip));
      grip.addEventListener('click', (e) => e.stopPropagation());
      const star = document.createElement('button');
      const isMain = p.id === v.main;
      star.className = `tkp-btn tkp-star${isMain ? ' main' : ''}`;
      star.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"/></svg>';
      star.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (isMain) return;
        await ipcRenderer.invoke('tk:prof-main', p.id).catch(() => null);
        pmRender(box, `"${p.name}" is the main profile`);
      });
      row.append(grip, star);
    }
    row.append(dot, name);
    if (on) { const tag = document.createElement('span'); tag.className = 'tkp-tag'; tag.textContent = 'In use'; row.append(tag); }
    const share = document.createElement('button');
    share.className = 'tkp-btn tkp-ic c-share';  share.innerHTML = PM_SHARE; share.dataset.tip = 'Share code';
    share.addEventListener('click', (e) => { e.stopPropagation(); pmSharePanel(box, row, p, on, 'share'); });
    row.append(share);
    const reset = document.createElement('button');
    reset.className = 'tkp-btn tkp-ic c-reset';  reset.innerHTML = PM_RESET; reset.dataset.tip = 'Reset';
    reset.addEventListener('click', (e) => { e.stopPropagation(); pmSharePanel(box, row, p, on, 'reset'); });
    row.append(reset);
    // (a share code INTO this profile: replaces its settings, keeps its name. 0.2.14, his wish: a box to paste it into,
    // then Replace (before: straight from the clipboard))
    const paste = document.createElement('button');
    paste.className = 'tkp-btn tkp-ic c-paste';  paste.innerHTML = PM_PASTE; paste.dataset.tip = 'Paste code';
    paste.addEventListener('click', (e) => {
      e.stopPropagation();
      pmCodePanel(box, row, 'paste', `Choose settings to replace in "${p.name}"`, 'Replace', async (code, selected) => {
        if (on && accInBattle()) return 'Leave the battle to change the profile in use';
        if (on) { hud._profSwitching = true; saveNow(); }
        const r = await ipcRenderer.invoke('tk:prof-paste', p.id, on ? gamePrefs() : null, code, selected).catch(() => null);
        if (!r || r.error) { hud._profSwitching = false; return (r && r.error) || 'Could not paste it'; }
        if (r.reload) { pmSwitchTo(r); return null; }
        pmRender(box, `"${p.name}" now has the code's ${r.parts || 'settings'}`);
        return null;
      });
    });
    row.append(paste);
    if (v.list.length > 1) {
      const del = document.createElement('button');
      del.className = 'tkp-btn tkp-ic del c-del';  del.innerHTML = PM_BIN; del.dataset.tip = 'Delete';
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        // (Shift + click: deleted at once)
        if (!del.classList.contains('sure') && !e.shiftKey) {
          del.classList.add('sure'); del.innerHTML = `${PM_BIN}<span>Delete?</span>`;
          setTimeout(() => { if (del.isConnected) { del.classList.remove('sure'); del.innerHTML = PM_BIN; } }, 3000);
          return;
        }
        if (on && accInBattle()) { pmNote(box, 'Leave the battle to delete the profile in use'); return; }
        const r = await ipcRenderer.invoke('tk:prof-delete', p.id).catch(() => null);
        if (r && r.reload) { pmSwitchTo(r); return; }
        pmRender(box, r ? `"${p.name}" deleted` : '');
      });
      row.append(del);
    }
    row.addEventListener('click', () => { if (!on) pmSelect(box, p.id); });
    name.addEventListener('dblclick', (e) => { e.stopPropagation(); pmRename(box, row, name, p); });
    list.append(row);
  }
  const bar = document.createElement('div');
  bar.className = 'tkp-bar';
  const add = document.createElement('button');
  add.className = 'tkp-big prime'; add.textContent = '+ New profile'; 
  add.addEventListener('click', async () => {
    saveNow();
    const r = await ipcRenderer.invoke('tk:prof-new', gamePrefs()).catch(() => null);
    if (!r) { pmNote(box, 'Could not add one (30 at most)'); return; }
    hud._profPid = r.pid;
    hud._profSent = JSON.stringify(gamePrefs());
    pmRender(box, 'New profile: a copy of the one you had, now in use');
  });
  const imp = document.createElement('button');
  imp.className = 'tkp-big'; imp.textContent = 'Import code'; 
  imp.addEventListener('click', () => {
    pmCodePanel(box, bar, 'import', 'Import as a new profile and switch to it', 'Import', async (code, selected) => {
      if (accInBattle()) return 'Leave the battle to import a profile';
      hud._profSwitching = true;
      saveNow();
      const r = await ipcRenderer.invoke('tk:prof-import', gamePrefs(), code, selected).catch(() => null);
      if (!r || r.error) { hud._profSwitching = false; return (r && r.error) || 'Could not import it'; }
      pmSwitchTo(r);
      return null;
    });
  });
  bar.append(add, imp);
  // (0.2.14, his wish: the starred main account's settings as a new profile, in use, like Import code; not shown on the
  // main account itself or without one)
  if (v.fromMain) {
    const fm = document.createElement('button');
    fm.className = 'tkp-big'; fm.textContent = 'Import from main account';
    // (one of yours has exactly its settings already, main.js shareSame: greyed out; a click says why, his wish)
    const have = v.fromMainHave;
    if (have) fm.classList.add('off');
    // (asked first, his wish: a small card floating under the button, Import / Cancel; the button again, a click
    // elsewhere or Esc closes it)
    fm.addEventListener('click', () => {
      const was = bar.querySelector('.tkp-pop');
      if (was) { was._close(); return; }
      const pop = document.createElement('div');
      pop.className = 'tkp-pop';
      const t = document.createElement('div');
      t.className = 'tkp-pop-t';
      t.textContent = have ? 'Nothing new to import' : `Import “${v.source.name}” from ${v.fromMain}?`;
      const s = document.createElement('div');
      s.className = 'tkp-pop-s';
      s.textContent = have ? `The profile "${have}" has ${v.fromMain}'s settings already.` : `As a new profile, or into the one in use ("${(v.list.find((x) => x.id === v.active) || {}).name || 'current'}"). Unticked sections and graphics stay as they are.`;
      const grid = pmPartGrid(v.source.parts);
      const err = document.createElement('div');
      err.className = 'tkp-sh-err';
      const row = document.createElement('div');
      row.className = 'tkp-pop-b';
      // (0.2.14, his wish: a new profile, or the one in use replaced)
      const go = document.createElement('button');
      go.className = 'tkp-pop-yes'; go.textContent = 'New profile';
      const rep = document.createElement('button');
      rep.className = 'tkp-pop-rep'; rep.textContent = 'Replace current';
      const no = document.createElement('button');
      no.className = 'tkp-pop-no'; no.textContent = 'Cancel';
      row.append(go, rep, no);
      pop.append(t, s, ...(have ? [] : [grid, err, row]));
      grid.addEventListener('change', () => { go.disabled = rep.disabled = !pmChosen(grid).length; });
      if (have) pop.classList.add('info');
      const away = (e) => { if (!e.composedPath().includes(pop) && !e.composedPath().includes(fm)) close(); };
      const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); } };
      const close = () => {
        window.removeEventListener('pointerdown', away, true);
        window.removeEventListener('keydown', esc, true);
        pop.classList.remove('in');
        setTimeout(() => pop.remove(), 120);
      };
      pop._close = close;
      if (have) setTimeout(() => { if (pop.isConnected && pop.classList.contains('in')) close(); }, 3000); // (just a note: goes by itself)
      no.addEventListener('click', close);
      const run = async (into) => {
        if (accInBattle()) { err.textContent = 'Leave the battle to import a profile'; return; }
        go.disabled = rep.disabled = true;
        grid.inert = true;
        hud._profSwitching = true;
        saveNow();
        const r = await ipcRenderer.invoke('tk:prof-from-main', gamePrefs(), into, pmChosen(grid), { key: v.source.key, id: v.source.id }).catch(() => null);
        if (!r || r.error) { hud._profSwitching = false; grid.inert = go.disabled = rep.disabled = false; err.textContent = (r && r.error) || 'Could not import it'; return; }
        pmSwitchTo(r);
      };
      go.addEventListener('click', () => run('new'));
      rep.addEventListener('click', () => run('current'));
      // (under the button, its left edge lined up; the pointer over the button's middle)
      pop.style.top = `${fm.offsetTop + fm.offsetHeight + 10}px`;
      bar.append(pop);
      const left = Math.max(0, Math.min(fm.offsetLeft, bar.clientWidth - pop.offsetWidth));
      pop.style.left = `${left}px`;
      pop.style.setProperty('--tkp-arrow', `${fm.offsetLeft - left + Math.round(fm.offsetWidth / 2) - 6}px`);
      requestAnimationFrame(() => {
        pop.classList.add('in');
        pop.scrollIntoView({ block: 'nearest' });
      });
      window.addEventListener('pointerdown', away, true);
      window.addEventListener('keydown', esc, true);
    });
    bar.append(fm);
  }
  const nt = document.createElement('div');
  nt.className = 'tkp-note';
  nt.textContent = note;
  // (the game's own separator line under the block, as between its settings)
  const line = document.createElement('div');
  line.className = 'SettingsComponentStyle-borderLineOption';
  line.style.marginTop = '1em';
  box.append(list, bar, nt, line);
}
/*
 * Share: pick the parts the code carries (0.1.231, his wish). Opens under the profile's row; the choice is
 * remembered (this PC's browser storage). Pasting / importing such a code changes only those parts.
 */
const PM_SHARE_LS = 'tk-share-off';
// (reset, 0.1.233: the game's battle / controls / sound picked to begin with; HUD, switches, keys and battle presets
// only when ticked: presets are your own work)
const PM_RESET_ON = ['gBattle', 'gControl', 'gAudio'];
function pmPartGrid(parts, off = []) {
  const grid = document.createElement('div');
  grid.className = 'tkp-sh-grid';
  for (const x of parts) {
    const lab = document.createElement('label');
    lab.className = 'tkp-sh-part';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.value = x.id; cb.checked = !off.includes(x.id);
    const extra = x.n == null ? '' : x.id === 'hud' || x.id === 'battlePresets' ? ` (${x.n})` : x.n ? '' : ' (defaults)';
    const t = document.createElement('span');
    t.textContent = x.label + extra;
    lab.append(cb, t);
    grid.append(lab);
  }
  return grid;
}
function pmChosen(grid) {
  return [...grid.querySelectorAll('input:checked')].map(c => c.value);
}
async function pmSharePanel(box, row, p, on, mode = 'share') {
  if (box._tkPanelBusy) return; // (a quick second click while its parts are asked: one panel, not two)
  const open = box.querySelector('.tkp-share');
  if (open) { const same = open.previousElementSibling === row && open.dataset.mode === mode; open.remove(); if (same) return; }
  if (on) { saveNow(); profileGameSave(); } // (the newest client and game settings into it first)
  box._tkPanelBusy = true;
  const parts = await ipcRenderer.invoke('tk:prof-parts', p.id).catch(() => null);
  box._tkPanelBusy = false;
  if (!parts || !row.isConnected) { pmNote(box, 'Could not read that profile'); return; }
  const reset = mode === 'reset';
  let off = [];
  if (reset) off = parts.map((x) => x.id).filter((x) => !PM_RESET_ON.includes(x));
  else try { off = JSON.parse(localStorage.getItem(PM_SHARE_LS) || '[]'); } catch (e) { /* all on */ }
  const el = document.createElement('div');
  el.className = `tkp-share${reset ? ' reset' : ''}`;
  el.dataset.mode = mode;
  const head = document.createElement('div');
  head.className = 'tkp-sh-head';
  head.textContent = reset ? `Reset "${p.name}": back to the defaults (graphics stay)` : `Share "${p.name}": what goes into the code`;
  const grid = pmPartGrid(parts, off);
  const bar = document.createElement('div');
  bar.className = 'tkp-sh-bar';
  const copy = document.createElement('button');
  copy.className = `tkp-big${reset ? ' danger' : ''}`; copy.textContent = reset ? 'Reset' : 'Copy code';
  const chosen = () => pmChosen(grid);
  // (share: the code in a box above Copy code, 0.2.14, his wish: follows the ticks and, for the profile in use, your
  // changes (asked again every 1.5 s while the panel is open); a click in it selects it all, for Ctrl+C)
  const ta = reset ? null : pmCodeBox(true);
  const look = async () => {
    if (!ta || !el.isConnected) return;
    const want = chosen();
    const code = want.length ? await ipcRenderer.invoke('tk:prof-export', p.id, want, true).catch(() => null) : '';
    if (!el.isConnected || typeof code !== 'string' || ta.value === code) return;
    const all = document.activeElement === ta || (root && root.activeElement === ta);
    ta.value = code;
    if (all) ta.select();
  };
  if (ta) {
    const iv = setInterval(() => { if (!el.isConnected) clearInterval(iv); else look(); }, 1500);
  }
  grid.addEventListener('change', () => {
    copy.disabled = !chosen().length;
    if (reset) { copy.classList.remove('sure'); copy.textContent = 'Reset'; return; } // (the reset's ticks aren't kept)
    try { localStorage.setItem(PM_SHARE_LS, JSON.stringify([...grid.querySelectorAll('input')].filter((c) => !c.checked).map((c) => c.value))); } catch (e) { /* not kept */ }
    look();
  });
  copy.disabled = !chosen().length;
  copy.addEventListener('click', async () => {
    const want = chosen();
    if (reset) {
      // (asks once more, as delete: "Sure? Reset")
      if (!copy.classList.contains('sure')) {
        copy.classList.add('sure'); copy.textContent = 'Sure? Reset';
        setTimeout(() => { if (copy.isConnected) { copy.classList.remove('sure'); copy.textContent = 'Reset'; } }, 3000);
        return;
      }
      if (on && accInBattle()) { pmNote(box, 'Leave the battle to reset the profile in use'); return; }
      if (on) { hud._profSwitching = true; saveNow(); }
      const r = await ipcRenderer.invoke('tk:prof-reset', p.id, want, on ? gamePrefs() : null).catch(() => null);
      if (!r || r.error) { hud._profSwitching = false; pmNote(box, (r && r.error) || 'Could not reset it'); return; }
      if (r.reload) { pmSwitchTo(r); return; }
      pmRender(box, `"${p.name}": ${r.reset} back to the defaults`);
      return;
    }
    if (on) { saveNow(); profileGameSave(); } // (the newest settings in it)
    const code = await ipcRenderer.invoke('tk:prof-export', p.id, want).catch(() => null);
    if (typeof code !== 'string') { pmNote(box, 'Could not make its code'); return; }
    if (ta) ta.value = code;
    // ("Copied ✓": same size; the tick comes from another font, which made the button taller)
    if (!copy.style.width) { const b = copy.getBoundingClientRect(); copy.style.width = `${b.width}px`; copy.style.height = `${b.height}px`; }
    copy.textContent = 'Copied ✓';
    copy.classList.add('ok');
    clearTimeout(copy._tkT);
    copy._tkT = setTimeout(() => { if (copy.isConnected) { copy.textContent = 'Copy code'; copy.classList.remove('ok'); } }, 1500);
    pmNote(box, '');
  });
  // (All on / All off, as in battle creation)
  const setAll = (v) => { grid.querySelectorAll('input').forEach((c) => { c.checked = v; }); grid.dispatchEvent(new Event('change')); };
  const allOn = document.createElement('button');
  allOn.className = 'tkp-btn'; allOn.textContent = 'All on';
  allOn.addEventListener('click', () => setAll(true));
  const allOff = document.createElement('button');
  allOff.className = 'tkp-btn'; allOff.textContent = 'All off';
  allOff.addEventListener('click', () => setAll(false));
  bar.append(copy, allOn, allOff);
  el.append(head, grid, ...(ta ? [ta] : []), bar);
  row.after(el);
  if (ta) look(); // (only now: look() leaves a panel alone that isn't on the page; it came 1.5 s late)
}
/*
 * A profile dragged by its grip (0.2.14, his wish): the row follows the pointer and the list makes room as it passes a
 * neighbour's middle; let go = the new order saved (main.js tk:prof-order).
 */
function pmDrag(e, box, list, row, grip) {
  box.querySelectorAll('.tkp-share').forEach((x) => x.remove()); // (an open share / paste box under a row: closed)
  listDrag(e, list, row, grip, '.tkp-row', async (rows) => {
    await ipcRenderer.invoke('tk:prof-order', rows.map((r) => r._tkId)).catch(() => null);
    pmRender(box);
  });
}
/*
 * A list's row dragged by its grip (profiles, battle presets; 0.2.14): the row follows the pointer, the others make room
 * as it passes their middle; let go = done(rows in the new order), only when the order changed.
 */
function listDrag(e, list, row, grip, sel, done) {
  if (e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  const rows = () => [...list.querySelectorAll(`:scope > ${sel}`)];
  const before = rows();
  const grab = e.clientY - row.getBoundingClientRect().top;
  const mid = (r) => { const b = r.getBoundingClientRect(); return b.top + b.height / 2; };
  const prevRow = () => { let p = row.previousElementSibling; while (p && !p.matches(sel)) p = p.previousElementSibling; return p; };
  const nextRow = () => { let n = row.nextElementSibling; while (n && !n.matches(sel)) n = n.nextElementSibling; return n; };
  row.classList.add('drag');
  try { grip.setPointerCapture(e.pointerId); } catch (err) { /* window listeners still follow */ }
  const move = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    ev.preventDefault();
    const y = ev.clientY;
    row.style.transform = '';
    for (let p = prevRow(); p && y < mid(p); p = prevRow()) p.before(row);
    for (let n = nextRow(); n && y > mid(n); n = nextRow()) n.after(row);
    row.style.transform = `translateY(${y - grab - row.getBoundingClientRect().top}px)`;
  };
  const up = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', up, true);
    row.style.transform = '';
    row.classList.remove('drag');
    const now = rows();
    if (now.some((r, k) => r !== before[k])) done(now);
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
}
function pmNote(box, text) {
  const n = box.querySelector('.tkp-note');
  if (n) n.textContent = text;
}
/** A box for a profile code: shown (read only, selected on a click) or to paste into. */
function pmCodeBox(readOnly) {
  // (shown: one line, cut with "…", the whole code selected / copied; to paste into: a box of a few lines)
  const ta = document.createElement(readOnly ? 'input' : 'textarea');
  ta.className = readOnly ? 'tkp-code line' : 'tkp-code';
  ta.setAttribute('data-tk-input', '');
  ta.spellcheck = false;
  ta.readOnly = readOnly;
  if (readOnly) {
    ta._onEscape = () => ta.blur();
    for (const t of ['focus', 'click']) ta.addEventListener(t, () => ta.select());
    // (a click anywhere else lets go of it: the game's page keeps the focus where it is on many clicks, and the
    // selection stayed blue)
    ta.addEventListener('focus', () => {
      const away = (e) => {
        if (e.composedPath().includes(ta)) return;
        window.removeEventListener('pointerdown', away, true);
        if (!ta.isConnected) return;
        try { ta.setSelectionRange(0, 0); } catch (err) { /* gone */ }
        ta.blur();
      };
      window.addEventListener('pointerdown', away, true);
    });
  }
  else ta.placeholder = 'Paste the code here (Ctrl+V)';
  return ta;
}
/*
 * Paste a code (0.2.14, his wish: a box to paste into, then the button; before, paste / import took the clipboard at
 * once): a panel under `after` (a profile's row: into it; the bottom bar: Import). run(code, selected) -> null = done, or an error
 * text shown in the panel. The same button again closes it.
 */
function pmCodePanel(box, after, mode, title, label, run) {
  const open = box.querySelector('.tkp-share');
  if (open) { const same = open.previousElementSibling === after && open.dataset.mode === mode; open.remove(); if (same) return; }
  const el = document.createElement('div');
  el.className = 'tkp-share';
  el.dataset.mode = mode;
  const head = document.createElement('div');
  head.className = 'tkp-sh-head';
  head.textContent = title;
  const ta = pmCodeBox(false);
  ta._onEscape = () => el.remove();
  const bar = document.createElement('div');
  bar.className = 'tkp-sh-bar';
  const go = document.createElement('button');
  go.className = `tkp-big${mode === 'paste' ? ' danger' : ''}`; go.textContent = label;
  const preview = document.createElement('div');
  preview.className = 'tkp-preview';
  const err = document.createElement('span');
  err.className = 'tkp-sh-err';
  let request = 0;
  let grid = null;
  go.disabled = true;
  const refresh = () => { go.disabled = ta.disabled || !grid || !pmChosen(grid).length; };
  ta.addEventListener('input', async () => {
    const ticket = ++request;
    const code = ta.value.trim();
    preview.replaceChildren();
    err.textContent = '';
    grid = null;
    refresh();
    if (!code) return;
    const d = await ipcRenderer.invoke('tk:prof-preview', code).catch(() => null);
    if (request !== ticket || !el.isConnected) return;
    if (!d || d.error) { err.textContent = d?.error || 'Could not read the code'; return; }
    const summary = document.createElement('div');
    summary.textContent = 'From “' + d.name + '”. Unticked sections and graphics stay as they are.';
    grid = pmPartGrid(d.parts);
    grid.addEventListener('change', refresh);
    preview.append(summary, grid);
    refresh();
  });
  go.addEventListener('click', async () => {
    if (go.disabled || !grid) return;
    go.disabled = ta.disabled = cancel.disabled = true;
    const msg = await run(ta.value.trim(), pmChosen(grid));
    if (msg && el.isConnected) {
      err.textContent = msg;
      ta.disabled = cancel.disabled = false;
      refresh();
    }
  });
  const cancel = document.createElement('button');
  cancel.className = 'tkp-btn'; cancel.textContent = 'Cancel';
  cancel.addEventListener('click', () => el.remove());
  bar.append(go, cancel, err);
  el.append(head, ta, preview, bar);
  after.after(el);
  requestAnimationFrame(() => ta.focus());
}
async function pmSelect(box, id) {
  if (accInBattle()) { pmNote(box, 'Leave the battle to change profiles'); return; }
  hud._profSwitching = true;
  saveNow(); // (a change still waiting goes into the profile you leave)
  const r = await ipcRenderer.invoke('tk:prof-select', id, gamePrefs()).catch(() => null);
  if (!r || r.same) { hud._profSwitching = false; return; }
  pmSwitchTo(r);
}
/** Another profile in use: its game settings into the storage, the page starts again with it. */
function pmSwitchTo(r) {
  clearTimeout(saveTimer);
  saveTimer = null;
  hud._profReloading = hud._profSwitching = true;
  if (r.game && typeof r.game === 'object') writeGamePrefs(r.game, hud._profKey);
  hud._profPid = r.pid;
  ipcRenderer.send('tk:log', 'profiles: profile changed, starting again');
  setTimeout(() => location.reload(), 120);
}
function pmRename(box, row, name, p) {
  const input = document.createElement('input');
  input.className = 'tkp-edit';
  input.setAttribute('data-tk-input', '');
  input.value = p.name;
  input.maxLength = 40;
  let done = false;
  const finish = async (keep) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (keep && v && v !== p.name) {
      const r = await ipcRenderer.invoke('tk:prof-rename', p.id, v).catch(() => null);
      pmRender(box, r && r.error ? r.error : '');
    } else pmRender(box);
  };
  input._onEnter = () => finish(true);
  input._onEscape = () => finish(false);
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
  name.replaceWith(input);
  input.focus();
  input.select();
}
window.addEventListener('pagehide', () => {
  if (saveTimer != null && !hud._profSwitching && !hud._accBusy) saveNow();
  try { profileGameSave(); } catch (e) { /* closing */ }
});
