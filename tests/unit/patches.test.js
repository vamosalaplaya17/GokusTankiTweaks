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
const { applyPatches } = require('../../src/patcher.js');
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
  let d = 0;
  for (let j = r; j < code.length; j++) {
    const c = code[j];
    if (c === '{' || c === '(' || c === '[') d++;
    else if (c === '}' || c === ')' || c === ']') { d--; if (d === 0) break; }
    else if (d === 1 && (code[j - 1] === '{' || code[j - 1] === ',')) {
      const m = code.slice(j, j + 60).match(/^([\w$]+):(function\([^)]*\)\{[^}]{0,20}\})?/);
      if (m) names.push({ name: m[1], body: m[2] || '' });
    }
  }
  return names;
}

test('patches on the current game script', async (t) => {
  const { name, code, offline } = await gameScript();
  t.diagnostic(`game script ${name}${offline ? ' (offline: the newest cached one)' : ''}`);
  const first = applyPatches(code);

  await t.test('overlapping battle invitations keep their own sender and data when names resolve out of order', () => {
    const start = first.code.indexOf('window.__tkInviteBattle=null;function ');
    assert.ok(start >= 0);
    const source = first.code.slice(start + 'window.__tkInviteBattle=null;'.length, first.code.indexOf('}function ', start) + 1);
    const data = source.match(/var tkB=i\.([\w$]+)\(\);[^]*?tkIncoming=window\.__tkInviteBattle=\{from:n,battle:tkB\.([\w$]+),map:tkB\.([\w$]+),/);
    const callback = source.match(/return function\(t,n\)\{if\(null==n\.([\w$]+)\)return [\w$]+;try\{if\(tkIncoming[^}]+\}\}catch\(tkErr\)\{\}/);
    assert.ok(data && callback);
    const received = [];
    const receive = vm.runInNewContext('(function(t,n,i){' + source.slice(source.indexOf('try{var tkB'), source.indexOf('}catch(e){}') + 11)
      + callback[0] + '}})', { window: { __tkNav: { me: store => store.me },
        __tkHud: { inviteReceived: (b, name, receiver) => received.push([b.from, b.battle, b.map, name, receiver]) } } });
    const store = { me: { id: 101 } };
    const send = id => receive(store, id, { [data[1]]: () => ({ [data[2]]: id + 10, [data[3]]: 'Island' }) });
    const a = send(1), b = send(2);
    store.me = null;
    b(null, { [callback[1]]: 'Second' });
    a(null, { [callback[1]]: 'First' });
    a(null, { [callback[1]]: 'Redraw' });
    assert.deepEqual(received, [[2, 12, 'Island', 'Second', 101], [1, 11, 'Island', 'First', 101]]);
  });

  await t.test('fresh copies of a reply cannot restart the popup, but a new invitation re-arms it', () => {
    let now = 0;
    const { invReplyDuplicate } = preloadFns(['invReplies', 'invReplyDuplicate', 'longHex'], { Date: { now: () => now } });
    const ctx = { window: { __tkHud: { inviteReply: invReplyDuplicate } } };
    const mark = first.code.match(/try\{window\.__tkHud&&window\.__tkHud\.inviteReply\(t,null\)\}catch\(tkErr\)\{\}/);
    const check = first.code.match(/try\{if\(window\.__tkHud&&window\.__tkHud\.inviteReply\(i,r\)\)return ([\w$]+)\}catch\(tkErr\)\{\}/);
    assert.ok(mark && check);
    const send = vm.runInNewContext('t=>{' + mark[0] + '}', ctx);
    const display = vm.runInNewContext('(i,r)=>{const ' + check[1] + '=false;' + check[0] + 'return true}', ctx);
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
    const NONE = ['accountsInPause', 'barOut', 'battleScreen', 'cam', 'chatColorInt', 'chatFont', 'chatStore', 'createInline', 'ctfBlink', 'devicesCentered', 'dmgOut', 'drawn',
      'endBodies', 'endChat', 'engineDir', 'flagFormat', 'flagMs', 'flagText', 'gameStore', 'inviteMissing', 'inviteReceived', 'inviteReply', 'keepBattle', 'keepHangar', 'laidOut', 'legacyTeams', 'listFooterOn', 'logoutAsk',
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
