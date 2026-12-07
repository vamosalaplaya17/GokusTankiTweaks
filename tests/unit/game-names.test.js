/*
 * The game's names the page script relies on besides the patches (patcher pageNames / checkNames): its style classes
 * ("<Component>Style-<property>"), screen ids and toString texts are all in the game's current script, and the check
 * really finds a renamed one. A failure here after a game update = a client part that quietly does nothing: the message
 * lists the names and the page parts using them (npm run game-check shows what the component has now).
 */
const test = require('node:test');
const assert = require('node:assert');
const { pageNames, checkNames } = require('../../src/patcher.js');
const page = require('../../scripts/build-preload.js');
const { gameScript } = require('./game-script.js');
const { preloadFns } = require('./preload-fns.js');

const NAMES = pageNames(page.joined());

test('the page\'s game names are read, with the parts using them', () => {
  assert.ok(Object.keys(NAMES.classes).length > 100, 'style classes');
  assert.ok(Object.keys(NAMES.screens).length >= 5, 'screen ids');
  assert.ok(Object.keys(NAMES.texts).length >= 1, 'toString texts');
  assert.ok(NAMES.screens['Lobby.Battles.List'].includes('keys'), 'parts by the joined file\'s markers');
});

test('every game name the page uses is in the game\'s current script', async () => {
  const { code } = await gameScript();
  const r = checkNames(code, NAMES);
  assert.ok(r.checked > 100);
  assert.deepStrictEqual(r.gone.map((g) => `${g.kind} ${g.name} (${g.parts.join(', ')})`), []);
});

test('a renamed class property, component, screen or text is found', async () => {
  const { code } = await gameScript();
  const names = { classes: { 'InvitationWindowsComponentStyle-inviteButton': ['x'], 'BattleInfoComponentStyle-': ['x'] },
    screens: { 'Lobby.Battles.List': ['x'] }, texts: { 'Screen(current=': ['x'] } };
  assert.deepStrictEqual(checkNames(code, names).gone, []);
  const renamed = code.split('("inviteButton",').join('("inviteBtn",').split('"BattleInfoComponentStyle"').join('"BattleInfoStyle"')
    .split('"Lobby.Battles.List"').join('"Lobby.BattleList"').split('"Screen(current=').join('"Screen(now=');
  assert.deepStrictEqual(checkNames(renamed, names).gone.map((g) => g.name).sort(),
    ['BattleInfoComponentStyle-', 'InvitationWindowsComponentStyle-inviteButton', 'Lobby.Battles.List', 'Screen(current='].sort());
  // (a property only counts on its own component: the same name on another one isn't enough)
  const other = { classes: { 'InvitationWindowsComponentStyle-cellPlayers': ['x'] } };
  assert.strictEqual(checkNames(code, other).gone.length, 1);
  // (a [class*=...] start: some property begins so; none = gone)
  assert.strictEqual(checkNames(code, { classes: { 'BattleChatComponentStyle-inputContainer*': ['x'] } }).gone.length, 0);
  assert.strictEqual(checkNames(code, { classes: { 'BattleChatComponentStyle-inputContainer': ['x'] } }).gone.length, 1);
  assert.strictEqual(checkNames(code, { classes: { 'BattleChatComponentStyle-inputBox*': ['x'] } }).gone.length, 1);
});

test('pageNames: a [class*=...] selector is a start', () => {
  const n = pageNames('x = \'[class*="FooStyle-bar"]\'; y = \'.FooStyle-baz\';');
  assert.deepStrictEqual(Object.keys(n.classes).sort(), ['FooStyle-bar*', 'FooStyle-baz']);
});

test('a screen\'s name is the last text its constructor sets (screenName reads it there), in every screen class of the game', async () => {
  const { code } = await gameScript();
  const { screenName } = preloadFns(['screenName']);
  const at = code.indexOf('"Lobby.Battles.List"');
  const region = code.slice(Math.max(0, at - 60000), at + 60000);
  const cls = [...region.matchAll(/function [\w$]+\([^)]*\)\{([^{}]*this\.[\w$]+="((?:Lobby|Entrance|Shop|Garage|System|Battle|BattleResult)(?:\.\w+)*)"([^{}]*))\}/g)];
  assert.ok(cls.length > 50, `${cls.length} screen classes`);
  for (const [, , name, after] of cls) assert.equal(after, '', name);
  // (its parents' names come before it, arguments that are texts too)
  assert.equal(screenName({ a: 'Lobby.Battles.List', b: {}, c: 'x y', d: 'Lobby.Battles.List.Create', e: 1 }), 'Lobby.Battles.List.Create');
  for (const x of [null, undefined, 'Lobby.Home', {}, { a: 'not a screen' }, [{ a: 'Lobby.Home' }]]) assert.equal(screenName(x), '');
});
