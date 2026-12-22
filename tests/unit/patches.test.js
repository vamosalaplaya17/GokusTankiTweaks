/*
 * Every patch on the game's current script: each matches exactly once, a second run changes nothing (except uiScale /
 * fund, which re-apply by design), the result still compiles, and what the client calls on the patched game exists:
 * __tkNav's members, the __tkHud hooks the patches call, the window.__tk* parts the page reads.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { applyPatches, ALL_PATCHES } = require('../../src/patcher.js');
const { gameScript } = require('./game-script.js');
const { preloadFns } = require('./preload-fns.js');

const PRELOAD = require('../../scripts/build-preload.js').code(); // (the page script's parts, src/page/)
const REAPPLY = ['fund', 'uiScale']; // (these two match their own output again on purpose)
// (names called on a variable "nav" in the preload that are DOM elements, not __tkNav)
const DOM = new Set(['querySelector', 'querySelectorAll', 'getBoundingClientRect', 'append', 'appendChild', 'prepend', 'remove',
  'contains', 'closest', 'style', 'setAttribute', 'getAttribute', 'removeAttribute', 'hasAttribute', 'addEventListener',
  'removeEventListener', 'classList', 'dataset', 'matches', 'insertBefore', 'replaceChildren', 'focus', 'click']);

/** The top-level members of the injected window.__tkNav={...} object. */
function navMembers(code) {
  const i = code.indexOf('__tkNav=function(');
  if (i < 0) return null;
  const r = code.indexOf('return{', i) + 'return'.length;
  const names = [];
  let d = 0, start = r + 1;
  for (let j = r; j < code.length; j++) {
    const c = code[j];
    if (d === 1 && (c === ',' || c === '}')) {
      const part = code.slice(start, j), sep = part.indexOf(':');
      if (sep > 0) names.push({ name: part.slice(0, sep), body: part.slice(sep + 1) });
      start = j + 1;
    }
    if (c === '{' || c === '(' || c === '[') d++;
    else if (c === '}' || c === ')' || c === ']') { d--; if (d === 0) break; }
  }
  return names;
}

test('a late score limit lays out both progress bars in the last viewport without a resize', () => {
  const patch = ALL_PATCHES().find(p => p.id === 'scoreLimitLayout');
  const code = 'x$(Panel).limits=function(t,n){this.left.set(n),this.right.set(n),this.left.show(n>0),this.right.show(n>0)},' +
    'x$(Panel).icons=function(t){this.left.icon(t),this.right.icon(t);var n=this.view;null==n||this.b4q(n,this.ui.screen.context)}';
  const row = () => ({ set(limit) { this.limit = limit; }, show(on) { this.on = on; }, x: 0 });
  const context = {}, view = { width: 1920 };
  let layouts = 0;
  const panel = { left: row(), right: row(), ui: { screen: { context } }, b4q(size, ctx) {
    assert.strictEqual(size, view);
    assert.strictEqual(ctx, context);
    layouts++;
    this.view = size;
    if (this.left.on) this.left.x = size.width / 2 - 112;
    if (this.right.on) this.right.x = size.width / 2 + 12;
  } };
  const patched = patch.apply(code);
  vm.runInNewContext(patched.code, { x$: x => x, Panel: panel });
  panel.limits(0, 0);
  assert.equal(layouts, 0, 'no viewport until the first layout');
  panel.b4q(view, context);
  panel.limits(0, 7);
  assert.deepEqual([panel.left.x, panel.right.x], [848, 972]);
  assert.equal(layouts, 2, 'one layout after both bars are visible');
  assert.equal(patch.apply(code + ';' + code).matches, 2);
  assert.equal(patch.apply(code.replace('this.view', 'null')).matches, 0);
});

test('background lobby changes only the normal frame interval and fails closed on a changed limiter', () => {
  const patch = ALL_PATCHES().find(p => p.id === 'lobbyFps');
  const src = 'var a=0,dt=away?other().rate:time(1/prefs.frames),min=time(prefs.sync?0:-1/60);if(dt)return [dt,min]';
  const patched = patch.apply(src);
  assert.equal(patched.matches, 1);
  const run = new Function('window', 'away', 'prefs', 'other', 'time', patched.code);
  const cap = { __tkHud: { lobbyFps: () => 30 } };
  const interval = (w, away) => run(w, away, { frames: 144, sync: true }, () => ({ rate: 1/10 }), x => x);
  assert.deepEqual(interval({}, false), [1/144, 0]);
  assert.deepEqual(interval(cap, false), [1/30, 0]);
  assert.deepEqual(interval(cap, true), [1/10, 0]);
  assert.equal(patch.apply(src.replace('prefs.sync', 'different.sync')).matches, 0);
  assert.equal(patch.apply(patched.code).matches, 0);
  assert.equal(patch.apply(src + src).matches, 2);
});

test('patches on the current game script', async (t) => {
  const { name, code, offline } = await gameScript();
  t.diagnostic(`game script ${name}${offline ? ' (offline: the newest cached one)' : ''}`);
  const first = applyPatches(code);

  await t.test('automatic start skips the ordinary prompt but never retries an error', () => {
    const mount = first.code.match(/function\(\)\{this\.props\.runLoader\|\|null!=this\.props\.error\|\|\(1==window\.skipEntranceAnyKey[^{}]+?\)&&([\w$]+)\(this\)\}/);
    assert.ok(mount, 'the game start component has the error guard');
    let starts = 0;
    const window = { skipEntranceAnyKey: true };
    const run = vm.runInNewContext('(' + mount[0] + ')', { window, [mount[1]]: () => starts++ });
    run.call({ props: { runLoader: false, error: null } });
    assert.equal(starts, 1);
    run.call({ props: { runLoader: true } });
    for (const enabled of [true, false]) {
      window.skipEntranceAnyKey = enabled;
      for (const error of [new Error('ControlChannelDisconnectException'), {}, '']) {
        run.call({ props: { runLoader: false, error } });
      }
    }
    assert.equal(starts, 1);
  });

  await t.test('overlapping battle invitations keep their own sender and data when names resolve out of order', () => {
    const start = first.code.indexOf('window.__tkInviteBattle=null;function ');
    assert.ok(start >= 0);
    const source = first.code.slice(start + 'window.__tkInviteBattle=null;'.length, first.code.indexOf('}function ', start) + 1);
    const data = source.match(/var tkB=i\.([\w$]+)\(\);[^]*?tkIncoming=window\.__tkInviteBattle=\{from:n,battle:tkB\.([\w$]+),map:tkB\.([\w$]+),/);
    const callback = source.match(/return function\(t,n\)\{if\(null==n\.([\w$]+)\)return ([\w$]+);[^]*?(?=var i,r=function\(t,n,i\))/);
    const post = source.match(/;t\.([\w$]+)\.cas\(new ([\w$]+)\(tkAttach\((new [\w$]+\(t\.[\w$]+,!0,[^;]*?\))\)\)\),function\(t,n\)\{if\(t\.([\w$]+)===n\)t\.\4=null;n\.([\w$]+)\(\)\}\(([\w$]+)\(\),t\)/);
    assert.ok(data && callback && post);
    // Keep the patched callback, dispatch and unsubscribe. Substitute a plain note
    // for the localized game message and its Yes / No listeners.
    const received = [], queued = [], owner = {}, notes = new WeakMap(), readers = [];
    const selector = source.match(/tkReadName=function\(\)\{return ([\w$]+)\(t\)\./);
    assert.ok(selector, 'late sender lookup reuses the remote user selector');
    const receive = vm.runInNewContext('(function(t,n,i){' + source.slice(source.indexOf('try{var tkB'), source.indexOf('}catch(e){}') + 11)
      + callback[0] + post[0].replace(post[3], '{}') + '}})', {
      [callback[2]]: null, [post[2]]: function Action(note) { this.note = note; }, [post[6]]: () => owner,
      [selector[1]]: store => ({ [callback[1]]: store.lateName }),
      window: { __tkInviteNotes: notes, __tkNav: { me: store => store.me },
        __tkHud: { inviteReceived(b, name, receiver, readName) {
          readers.push(readName);
          received.push([b.from, b.battle, b.map, name, receiver]);
        } } },
    });
    const store = { me: { id: 101 }, cas: action => queued.push(notes.get(action.note).battle) };
    const unsubscribed = [];
    const send = id => {
      const notify = receive(store, id, { [data[1]]: () => ({ [data[2]]: id + 10, [data[3]]: 'Island' }) });
      const handler = owner[post[4]] = { [post[1]]: store, [post[5]]: () => unsubscribed.push(id) };
      return name => notify(handler, { [callback[1]]: name });
    };
    const a = send(1), b = send(2);
    a(null);
    assert.deepEqual(queued, []);
    a('First');
    a('Redraw');
    assert.deepEqual(unsubscribed, [1]);
    assert.ok(owner[post[4]]);
    const c = send(3);
    store.me = null;
    c('Third');
    b('Second');
    b('Redraw');
    assert.equal(owner[post[4]], null);
    assert.deepEqual(unsubscribed, [1, 3, 2]);
    assert.deepEqual(queued, [11, 13, 12]);
    store.lateName = 'Delayed';
    assert.equal(readers[0](), 'Delayed');
    assert.deepEqual(received, [[1, 11, 'Island', 'First', 101], [3, 13, 'Island', 'Third', 101], [2, 12, 'Island', 'Second', 101]]);
  });
  await t.test('fresh copies of a reply cannot restart the popup, but a new invitation re-arms it', () => {
    let now = 0;
    const { invReplyDuplicate } = preloadFns(['invReplies', 'invReplyDuplicate', 'longHex'], { Date: { now: () => now } });
    const ctx = { window: { __tkHud: { inviteReply: invReplyDuplicate } } };
    const mark = first.code.match(/try\{window\.__tkHud&&window\.__tkHud\.inviteReply\(t,null\)\}catch\(tkErr\)\{\}/);
    const check = first.code.match(/var tkShown;var i,r;([\w$]+)\.call\(this,\(i=t,r=n,function\(t\)\{if\(tkShown\)return ([\w$]+);tkShown=true;try\{if\(window\.__tkHud&&window\.__tkHud\.inviteReply\(i,r\)\)return \2\}catch\(tkErr\)\{\}/);
    assert.ok(mark && check);
    const send = vm.runInNewContext('t=>{' + mark[0] + '}', ctx);
    ctx[check[1]] = function Action(run) { this.run = run; };
    ctx[check[2]] = false;
    const Reply = vm.runInNewContext('(function(t,n){' + check[0] + 'return true}))})', ctx);
    const display = (id, result) => new Reply(id, result).run();
    const id = () => ({ lo: 222, hi: 0 });
    for (const result of ['ACCEPTED', 'REJECTED']) {
      send(id());
      assert.equal(display(id(), result), true);
      now += 3100;
      assert.equal(display(id(), result), false);
      assert.equal(display(123, result), true);
      assert.equal(display(id(), result), false);
      send(id());
      assert.equal(display(id(), result), true);
      now += 31000;
      assert.equal(display(id(), result), true);
    }
    assert.equal(display(id(), 'ACCEPTED'), true);
    assert.equal(display(id(), 'REJECTED'), false);
    send(id());
    const action = new Reply(id(), 'ACCEPTED');
    assert.equal(action.run(), true);
    now += 31000;
    send(id());
    assert.equal(action.run(), false);
    assert.equal(display(id(), 'ACCEPTED'), true);
  });

  await t.test('invitation replies keep one timer through redraws, even without button listeners', () => {
    const props = first.code.match(/([\w$]+)\.tkNote=([\w$]+) instanceof ([\w$]+)\?\2:null,/);
    const timer = first.code.match(/\(function\(p,n\)\{var k=p\.tkNote[^}]+\}\)/);
    assert.ok(props && timer);
    const context = { window: {} };
    const attach = vm.runInNewContext(`(${props[1]},${props[2]},${props[3]})=>{${props[0].slice(0, -1)}}`, context);
    const start = vm.runInNewContext(timer[0], context);
    class Reply {}
    const reply = new Reply();
    const mount = (note, now) => {
      const p = { buttonYesListener: null, buttonCloseListener: null };
      attach(p, note, Reply);
      return start(p, now);
    };
    assert.equal(mount(reply, 1000), 1000);
    assert.equal(mount(reply, 3990), 1000);
    assert.equal(mount(reply, 4001), 1000);
    assert.equal(mount(new Reply(), 4100), 4100);
    const other = {};
    assert.equal(mount(other, 4200), 4200);
    assert.equal(mount(other, 4300), 4300);
  });

  for (const r of first.report) {
    await t.test(`patch ${r.id}`, () => assert.ok(r.ok, `"${r.label}" matched ${r.matches} times (must be exactly 1)`));
  }

  await t.test('a second run changes nothing', () => {
    const again = applyPatches(first.code).report.filter((r) => r.ok).map((r) => r.id).sort();
    assert.deepStrictEqual(again, REAPPLY);
  });

  await t.test('the patched script still compiles', () => {
    assert.doesNotThrow(() => new vm.Script(first.code, { filename: name }));
    assert.equal(first.code.split('window.__tkHud.titlesOff()').length - 1, 7, 'hide HUD key: plates, numbers, status texts, emotes, pointers, point letters, reticle');
    assert.match(first.code, /onHudCreate\(function\(\)\{[\w$]+\(t\)\}\)/, 'hudRebuild: the HUD type is worked out again (normal <-> centered preset), not the old one built anew');
  });

  // (the replay cards' pictures of maps nobody can create a battle on: an optional part of battlePresets, so it's looked for here; without it Battle presets still work)
  await t.test('battlePresets: the battle list\'s maps for the replay cards\' pictures are found; without them the patch still holds', () => {
    const part = 'forEach(function(d){var l=L(d.';
    assert.ok(first.code.includes(part), 'pics() goes through the map descriptions too (patcher.js mdesc / mById / mSlot)');
    assert.ok(code.includes('"MapDescription(mapId="'));
    const less = applyPatches(code.split('"MapDescription(mapId="').join('"MapDescriptionX(mapId="'));
    assert.ok(less.report.find((r) => r.id === 'battlePresets').ok, 'Battle presets don\'t hang on it');
    assert.ok(less.code.includes('pics:function(s)') && !less.code.includes(part), 'only the create-battle maps then');
  });

  // (the patched equip function itself, run with stand-ins: slots 0-2 full, slot 3 free)
  await t.test('protSlots: a picked slot takes the module, else the game\'s own rule', () => {
    const at = first.code.indexOf('var tkS=window.__tkHud');
    const from = first.code.lastIndexOf('=function(', at) + 1;
    let d = 0, end = from;
    for (let j = first.code.indexOf('{', from); j < first.code.length; j++) {
      if (first.code[j] === '{') d++; else if (first.code[j] === '}' && --d === 0) { end = j + 1; break; }
    }
    const src = first.code.slice(from, end);
    const m = src.match(/if\(!([\w$]+)\(this,(\w+)\)\)return ([\w$]+);var tkS=[^;]+;if\(null!=tkS\)return ([\w$]+)\(this,\2,tkS\)/);
    assert.ok(m, src);
    const [, can, , unit, mount] = m;
    const props = src.match(/null!=\w+&&this\.([\w$]+)\.([\w$]+)\.([\w$]+)\(/);
    const firstFree = src.match(/var \w+=([\w$]+)\(this\.[\w$]+\.[\w$]+\);/);
    assert.ok(props && firstFree, src);
    const run = (pick, current, allowed = true) => {
      const got = [];
      const ctx = { window: { __tkHud: { protTake: () => pick } }, [can]: () => allowed, [unit]: undefined, [mount]: (c, item, i) => got.push(i), [firstFree[1]]: () => 3 };
      const fn = vm.runInNewContext(`(${src})`, ctx);
      fn.call({ state: { currentProtectionSlot: current }, [props[1]]: { [props[2]]: { [props[3]]: (i) => i === 3 } } }, {});
      return got;
    };
    assert.deepStrictEqual(run(1, 3), [1], 'slot 2 picked, slot 4 free: into slot 2');
    assert.deepStrictEqual(run(0, null), [0], 'slot 1 picked (0 is a pick too)');
    assert.deepStrictEqual(run(null, 3), [3], 'no pick: the current free slot');
    assert.deepStrictEqual(run(null, 1), [3], 'no pick, the current one full: the first free slot');
    assert.deepStrictEqual(run(1, 3, false), [], 'a module that can\'t be equipped: nothing, the pick stays');
  });

  // (the patched spot run with stand-ins)
  await t.test('endTeams: the table gets the bodies the client made of the game\'s one, else that one', () => {
    const m = first.code.match(/var tkB=([\w$]+)\.([\w$]+)\(\),tkL=[^;]*;if\(tkL\)for\([^)]*;tkI\+\+\)([\w$]+)\.([\w$]+)\(tkL\[tkI\]\);else \3\.\4\(tkB\)/);
    assert.ok(m, 'the spot');
    const run = (endBodies) => {
      const got = [];
      vm.runInNewContext(`(function(){${m[0]}})()`, { window: { __tkHud: { endBodies } }, [m[1]]: { [m[2]]: () => 'body' }, [m[3]]: { [m[4]]: (x) => got.push(x) } });
      return got;
    };
    assert.deepStrictEqual(run(() => ['a', 'b', 'c']), ['a', 'b', 'c']);
    assert.deepStrictEqual(run(() => null), ['body']);
    assert.deepStrictEqual(run(undefined), ['body']);
  });

  // (the patched spot run with stand-ins: the main menu's own functions, the picture is the lobby's garage icon)
  await t.test('listGarage: the main menu\'s garage item and its picture', () => {
    const at = first.code.indexOf('window.__tkGarage=');
    const src = first.code.slice(at, first.code.indexOf('}};', at) + 3);
    const m = src.match(/^window\.__tkGarage=\{show:([\w$]+),go:([\w$]+),load:([\w$]+),loaded:([\w$]+),icon:function\(\)\{return ([\w$]+)\}\};$/);
    assert.ok(m, src);
    assert.equal(first.code[at - 1], '}', 'between two functions');
    assert.ok(first.code.startsWith(`function ${m[2]}(){`, at + src.length), 'in front of the click function');
    // (the picture's variable is the module's parameter for the module of iconLobbyMenuGarage)
    const pic = first.code.match(/[,{](\d+):\([\w$,]+\)=>\{"use strict";[\w$]+\.exports=[\w$]+\.p\+"static\/images\/iconLobbyMenuGarage\./);
    assert.ok(pic, 'the icon\'s module');
    const open = [...first.code.slice(0, at).matchAll(/[,{]\d+:\([\w$,]+\)=>\{!function\(([\w$,]+)\)\{/g)].pop();
    const idx = open[1].split(',').indexOf(m[5]);
    const ref = first.code.indexOf(`(${pic[1]})`, at);
    const call = first.code.lastIndexOf('}(', ref) + 2;
    const args = first.code.slice(call, ref + pic[1].length + 2).split(',');
    assert.equal(args.length - 1, idx, 'the garage icon is that parameter');
  });

  await t.test('Go to battle replaces Friends without changing the selected format or other origins', () => {
    class L {}
    class G { constructor(screen, history) { this.screen = screen; this.history = history; } }
    const list = vm.runInNewContext('(' + navMembers(first.code).find(m => m.name === 'list').body + ')', { L, G });
    assert.equal(list().history, true);
    const nav = { list, selectFormat: format => ({ format }), select: battle => ({ battle }) };
    const { goToBattle } = preloadFns(['goToBattle'], {
      hud: {}, window: { __tkNav: nav }, hookJoin() {}, gameScreen: store => store.screen,
    });
    for (const screen of ['Lobby.Friends.List', 'Lobby.Friends.Request', 'Lobby.Home', 'Lobby.Clans.Info']) {
      const actions = [];
      goToBattle({ screen, cas: a => actions.push(a) }, { format: 4, battle: 23 });
      assert.deepEqual(actions, [{ format: 4 }, { battle: 23 }, new G(new L(), !screen.startsWith('Lobby.Friends.'))]);
    }
  });

  await t.test('the player menu captures the list before any of the three clan actions', () => {
    const own = first.code.match(/\.battleClanOpening\(!0\);return [\w$]+\.cas\(new [\w$]+\([\w$]+,[\w$]+,function\(/g);
    assert.equal(own?.length, 1, 'capture before the clan mate loader');
    const m = first.code.match(/function\(\)\{window\.__tkHud&&window\.__tkHud\.battleClanOpening&&window\.__tkHud\.battleClanOpening\(\);return ([\w$]+)\.was\(\)\.cas\(([\w$]+)\(\)\),\1\.was\(\)\.cas\(([\w$]+)\),\1\.was\(\)\.cas\(new ([\w$]+)\(\1\.lau_1\.([\w$]+)\)\),([\w$]+)\}/);
    assert.ok(m);
    const calls = [];
    const open = vm.runInNewContext('(' + m[0] + ')', {
      window: { __tkHud: { battleClanOpening: () => calls.push('capture') } },
      [m[1]]: { was: () => ({ cas: a => calls.push(a) }), lau_1: { [m[5]]: 12 } },
      [m[2]]: () => 'close', [m[3]]: 'load', [m[4]]: class Show { constructor(id) { this.id = id; } }, [m[6]]: null,
    });
    open();
    assert.deepEqual(calls.slice(0, 3), ['capture', 'close', 'load']);
    assert.equal(calls[3].id, 12);
  });

  await t.test('the clan Back breadcrumb delegates in battle and still opens Home in the lobby', () => {
    const m = first.code.match(/function\(\)\{return window\.__tkHud&&window\.__tkHud\.backFromBattleClan&&window\.__tkHud\.backFromBattleClan\(([\w$]+)\.was\(\)\)\|\|\1\.was\(\)\.cas\(new ([\w$]+)\(([\w$]+)\(\)\)\),([\w$]+)\}/);
    assert.ok(m);
    const actions = [], store = { cas: action => actions.push(action.screen) };
    const window = {};
    const back = vm.runInNewContext('(' + m[0] + ')', { window, [m[1]]: { was: () => store },
      [m[2]]: class GoTo { constructor(screen) { this.screen = screen; } }, [m[3]]: () => 'Home', [m[4]]: null });
    back();
    window.__tkHud = { backFromBattleClan: () => false };
    back();
    window.__tkHud.backFromBattleClan = s => { assert.equal(s, store); actions.push('list'); return true; };
    back();
    assert.deepEqual(actions, ['Home', 'Home', 'list']);
  });

  await t.test('__tkNav has every member the client calls, none empty', () => {
    const members = navMembers(first.code);
    assert.ok(members && members.length, 'window.__tkNav not found in the patched script');
    const have = new Set(members.map((m) => m.name));
    const used = new Set([...PRELOAD.matchAll(/\bnav\.([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1]).filter((n) => !DOM.has(n)));
    assert.deepStrictEqual([...used].filter((n) => !have.has(n)), [], 'called by preload.js but not in __tkNav');
    // (a sub-API that couldn't be resolved comes out as an empty function: the patch says ok, the feature gets nothing)
    const empty = members.filter((m) => /^function\([^)]*\)\{(return(''|""|null|void 0|!1)?;?)?\}$/.test(m.body)).map((m) => m.name);
    assert.deepStrictEqual(empty, [], 'empty __tkNav members');
  });

  await t.test('garage GS comes from the loaded User with the same categories as the overview', () => {
    const source = navMembers(first.code).find(m => m.name === 'garageScores').body;
    const read = vm.runInNewContext('(' + source + ')');
    const slot = source.match(/s\.bas_1\.([\w$]+)/)[1];
    const user = {}, store = { bas_1:{ [slot]:user } };
    const start = code.indexOf('return"User(');
    const fields = Object.fromEntries([...code.slice(start, code.indexOf('"}', start)).matchAll(/(\w+)="\+this\.([\w$]+)/g)]
      .map(m => [m[1], m[2]]));
    assert.equal(read(store), null);
    Object.assign(user, { [fields.isUserPropertiesLoaded]:true, [fields.gearScore]:9001, [fields.weaponGS]:4259,
      [fields.hullGS]:3200, [fields.droneGS]:951, [fields.bazookaGS]:0, [fields.resistanceGS]:591 });
    assert.deepEqual({ ...read(store) }, { total:9001, WEAPON:4259, ARMOR:3200, DRONE:951, BAZOOKA:0, modules:591 });
  });

  await t.test('garage preview resources expose skin artwork and use the native image URL getter', () => {
    const members = navMembers(first.code);
    const source = name => members.find(m => m.name === name).body;
    const items = source('garageItems');
    assert.match(items, /row\.skinPreview=x\.[\w$]+/);
    assert.match(items, /device:z,[^{}]*preview:z\.[\w$]+/);
    const getter = source('garageImageUrl');
    const key = getter.match(/x\.([\w$]+)\(\)/)[1];
    const url = vm.runInNewContext('(' + getter + ')');
    assert.equal(url({ [key]:() => 'https://fixture/image.svg' }), 'https://fixture/image.svg');
    assert.equal(url({}), null);
  });

  await t.test('CTF events still reach the clocks when flag messages are muted', () => {
    const calls = [], hud = {
      flagEvent: (kind, side) => calls.push([kind, side]),
      flagText: () => null,
    };
    const hooks = [...first.code.matchAll(/\(function\(self,f,tank\)\{try\{var H=window\.__tkHud,rel=([\w$]+)\(([\w$]+)\(self\),f\.([\w$]+)\);[^;]+;H\.flagEvent&&H\.flagEvent\("(\w+)",rel\.k3_1\);[^;]+;if\(!tm\)return;/g)];
    assert.deepEqual(hooks.map(h => h[4]).sort(), ['dropped', 'returned', 'taken']);
    for (const [prefix, relation, mode, team, kind] of hooks) {
      const call = vm.runInNewContext(prefix + '}catch(e){throw e}})', {
        window: { __tkHud: hud }, [relation]: (m, side) => ({ k3_1: side }), [mode]: () => ({}),
      });
      for (const side of [0, 1]) {
        call({}, { [team]: side }, null);
        assert.deepEqual(calls.pop(), [kind, side]);
      }
    }
  });

  await t.test('results read available equipment for every stats row only on demand', () => {
    const members = navMembers(first.code);
    const source = name => members.find(m => m.name === name).body;
    const body = source('endEquipment'), scope = {}, read = vm.runInNewContext('(' + body + ')', scope);
    const slot = source('matchSnap').match(/U=F\.([\w$]+)/)[1];
    const start = code.indexOf('return"BattleUsers(');
    const fields = Object.fromEntries([...code.slice(start, code.indexOf('"}', start)).matchAll(/(\w+)="\+(?:[\w$]+\()?this\.([\w$]+)/g)]
      .map(m => [m[1], m[2]]));
    for (const field of [fields.tankInfo, fields.tankResistance]) assert.ok(field && !source('matchSnap').includes('U.' + field));
    const [, entries, iter, has, next, key] = body.match(/pi=U\.[\w$]+\.([\w$]+)\(\)\.([\w$]+)\(\);pi\.([\w$]+)\(\);\)\{var p=pi\.([\w$]+)\(\);var k=p\.([\w$]+)/);
    const get = source('awayRoster').match(/name:names\.([\w$]+)/)[1];
    const ids = [{ toString: () => '9223372036854775806' }, 2, 3];
    const users = {}, store = { bas_1: { [slot]: users } };
    assert.deepEqual(read(null), []);
    assert.deepEqual(read(store), []);
    const list = rows => ({ [iter]() {
      let i = 0;
      return { [has]: () => i < rows.length, [next]: () => rows[i++] };
    } });
    const [, type, amount, resolver, method] = body.match(/type:String\(m\.([\w$]+)\),amount:m\.([\w$]+),icon:([\w$]+)\.([\w$]+)\(m\./);
    const modules = list([{ [type]: 'RAILGUN_RESISTANCE', [amount]: 46 }]);
    modules.toString = () => 'modules';
    const tank = { toString: () => 'tank' };
    users[fields.stats] = { [entries]: () => list(ids.map(id => ({ [key]: () => id }))) };
    users[fields.tankInfo] = { [get]: id => id === ids[0] ? tank : null };
    users[fields.tankResistance] = { [get]: id => id === 2 ? modules : null };
    // Both base-ID decisions and default-device lookups come from Tab.
    const icons = [...body.matchAll(/row\.(weapon|hull)Icon=\(([^;]+)\);row\.\w+DeviceIcon=([^}]+)/g)];
    assert.deepEqual(icons.map(m => m[1]), ['weapon', 'hull']);
    for (const [, , base, device] of icons) assert.ok(code.includes(base) && code.includes(device));
    // Missing renderers leave the player IDs and all other rows intact.
    assert.deepEqual(Array.from(read(store), p => ({ ...p })), [
      { id: '9223372036854775806' }, { id: '2' }, { id: '3' },
    ]);
    scope[resolver] = { [method]: type => type + '.svg' };
    assert.deepEqual(read(store)[1].modules, [{ type: 'RAILGUN_RESISTANCE', amount: 46, icon: 'RAILGUN_RESISTANCE.svg' }]);
  });

  await t.test('Tab reuses the online roster and checks membership in the specific battle', () => {
    const members = navMembers(first.code);
    const source = name => members.find(m => m.name === name).body;
    const roster = source('awayRoster'), member = source('battleMember');
    const read = vm.runInNewContext('(' + roster + ')'), listed = vm.runInNewContext('(' + member + ')');
    const [, stats, users] = roster.match(/S=F\.([\w$]+),U=F\.([\w$]+)/);
    const [, battle, online, names] = roster.match(/id=S\.([\w$]+),on=U\.([\w$]+),names=U\.([\w$]+)/);
    const [, iter, has, next, get] = roster.match(/ki=on\.([\w$]+)\(\);ki\.([\w$]+)\(\);\)\{var k=ki\.([\w$]+)\(\);pl\.push\(\{id:k,name:names\.([\w$]+)/);
    let walks = 0;
    const set = ids => ({ [iter]() {
      walks++;
      let i = 0;
      return { [has]: () => i < ids.length, [next]: () => ids[i++] };
    } });
    const state = { [stats]: { [battle]: 11 }, [users]: { [online]: set([1, 2]), [names]: { [get]: id => 'Player' + id } } };
    const store = { bas_1: state }, before = read(store);
    assert.equal(read(store, before), before);
    assert.equal(walks, 1);
    state[users][online] = set([1]);
    assert.deepEqual(Array.from(read(store, before).players, p => p.name), ['Player1']);
    const [, list, loaded, people, battles, contains] = member.match(/B=s\.bas_1\.([\w$]+);if\(!B\.([\w$]+)\)return null;var us=B\.([\w$]+)\.[\w$]+\(id\);return !!\(us&&B\.([\w$]+)\.[\w$]+\(id\)&&us\.([\w$]+)\(u\)/);
    state[list] = { [loaded]: false, [people]: { [get]: id => id === 11 && { [contains]: u => u === 2 } }, [battles]: { [get]: () => ({}) } };
    assert.equal(listed(store, 11, 2), null);
    state[list][loaded] = true;
    assert.equal(listed(store, 11, 2), true);
    assert.equal(listed(store, 11, 1), false);
    assert.equal(listed(store, 12, 2), false);
  });

  await t.test('every __tkHud hook the patches call exists in preload.js', () => {
    const called = new Set([...first.code.matchAll(/__tkHud\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1]));
    const has = (n) => PRELOAD.includes(`\n  ${n}(`) || PRELOAD.includes(`\n  async ${n}(`) || PRELOAD.includes(`\n  ${n}: `)
      || PRELOAD.includes(`hud.${n} = `) || PRELOAD.includes(`hud.${n}=`);
    assert.deepStrictEqual([...called].filter((n) => !has(n)), []);
  });

  // (0.3.0: an error in a hook went straight into the game's code)
  await t.test('a hook that throws: logged once, the game gets its own value', () => {
    const called = new Set([...first.code.matchAll(/(?:__tkHud|\bH|[&?]h)\.([A-Za-z_$][\w$]*)\(/g)].map((m) => m[1]).filter((n) => PRELOAD.includes(`\n  ${n}(`) || PRELOAD.includes(`hud.${n} = `)));
    const log = [];
    const { HOOK_ELSE, perfHook } = preloadFns(['HOOK_ELSE', 'PERF', 'perfItem', 'perfAdd', 'hookErrs', 'hookFailed', 'perfHooks', 'perfHook'],
      { performance, ipcRenderer: { send: (c, text) => log.push(text) } });
    // asked "on?" / "anything?" (no = the game as it is) or no answer taken: undefined is right
    const NONE = ['accountsInPause', 'backFromBattleClan', 'barOut', 'battleClanOpening', 'battleScreen', 'cam', 'chatColorInt', 'chatFont', 'chatStore', 'createInline', 'ctfBlink', 'devicesCentered', 'dmgOut', 'drawn',
      'endBodies', 'endChat', 'engineDir', 'flagEvent', 'flagFormat', 'flagMs', 'flagText', 'gameStore', 'inviteMissing', 'inviteReceived', 'inviteReply', 'keepBattle', 'keepHangar', 'laidOut', 'legacyTeams', 'listFooterOn', 'logoutAsk',
      'menuBattle', 'msgMs', 'myAlive', 'myHp', 'mySpawn', 'odCharge', 'onHudCreate', 'onScale', 'openAccountsMid', 'openBattleList', 'pauseKey', 'protTake', 'recAim', 'recCommand', 'recDot', 'recOther', 'recPacket', 'recReload', 'recTank', 'recWho', 'rememberOff',
      'selfExtras', 'selfMenu', 'settingsAction', 'subKeep', 'supCount', 'tabAway', 'titlesOff', 'warn'];
    assert.deepStrictEqual([...called].sort(), [...Object.keys(HOOK_ELSE), ...NONE].sort(), 'a new hook: into HOOK_ELSE (100-hud-runtime.js), or here when undefined is right');
    const boom = (name) => perfHook(name, () => { throw new Error('boom'); });
    const obj = {}, sets = {};
    assert.equal(boom('scalingHook')(obj, 'score', {}), obj);
    assert.equal(boom('radar')('normal', 'x', 24), 24);
    assert.equal(boom('label')('uiSize', 'Size'), 'Size');
    assert.equal(boom('isMe')('id', true), true);
    assert.equal(boom('supSlot')({}, 3, 0), 3);
    assert.equal(boom('odText')(42), '42%');
    assert.equal(boom('centeredSetting')(sets, 'k_1', true), true);
    assert.equal(sets.k_1, true);
    for (const n of NONE) assert.equal(boom(n)(), undefined);
    assert.equal(boom('constructor')(), undefined, 'not from Object.prototype');
    const before = log.length;
    boom('radar')('normal', 'x', 24);
    assert.equal(log.length, before, 'once per hook');
    assert.match(log.find((x) => x.startsWith('hook radar failed')), /boom/);
    assert.equal(perfHook('chatRows', () => 12)(), 12, 'a working one as before');
  });

  await t.test('every window.__tk* part the page reads is set somewhere', () => {
    const reads = new Set([...PRELOAD.matchAll(/window\.(__tk\w+)/g)].map((m) => m[1]));
    // (the client's page code also runs in the replay window: what only that window's own script sets (__tkRpSkip: a jump, nothing is drawn) counts too)
    const replay = fs.readFileSync(path.join(__dirname, '../../src/replay-page.js'), 'utf8');
    const set = new Set([...PRELOAD.matchAll(/window\.(__tk\w+)\s*=[^=]/g), ...first.code.matchAll(/window\.(__tk\w+)\s*=[^=]/g), ...replay.matchAll(/window\.(__tkRp\w+)\s*=[^=]/g)].map((m) => m[1]));
    assert.deepStrictEqual([...reads].filter((n) => !set.has(n)), []);
  });
});
