const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { ALL_PATCHES } = require('../../src/patcher');

const source = fs.readFileSync(require.resolve('../../src/page/100-hud-runtime.js'), 'utf8');
const methods = source.match(/  _od: \{[\s\S]*?\n  odFormat\(p\) \{[\s\S]*?\n  \},/)[0];

function timer(ratio = '1') {
  const game = { time: 0, reads: 0, writes: [], settings: { odFormat: 'mmss' } };
  const storage = {
    getItem() { game.reads++; if (ratio === null) throw Error('storage disabled'); return ratio; },
    setItem(key, value) { game.writes.push([key, value]); },
  };
  const hud = new Function('settings', 'performance', 'localStorage', 'const hud = {' + methods + '}; return hud;')(
    game.settings, { now: () => game.time }, storage);
  const node = { anchor: {} };
  hud._names = { sc: 'anchor' };
  hud._proxyIds = new WeakMap([[node.anchor, 'overdrive']]);
  game.hud = hud;
  game.draw = () => hud.odText(Math.floor(hud._od.charge), node);
  game.at = (ms, charge, rate = 1, server = false) => {
    game.time = ms;
    hud.odCharge(charge, rate, server);
    return game.draw();
  };
  return game;
}

test('switches between percentage, minutes and seconds on the next draw, even above 250 FPS', () => {
  for (const fps of [30, 144, 240, 360, 500]) {
    const t = timer();
    t.settings.odFormat = 'pct';
    assert.equal(t.at(0, 17), '17%');
    t.settings.odFormat = 'mmss';
    assert.equal(t.draw(), '1:23');
    for (let i = 1; i <= 2 * fps; i++) t.at(1000 * i / fps, 17 + i / fps);
    assert.equal(t.draw(), '1:21');
    t.settings.odFormat = 'sec';
    assert.equal(t.draw(), '81s');
    t.settings.odFormat = 'pct';
    assert.equal(t.draw(), '19%');
    assert.equal(t.reads, 1);
  }
});

test('the game keeps control of readiness and other buttons, and invalid formats or rates fall back to percent', () => {
  const t = timer();
  assert.equal(t.at(0, 40, 0), '40%');
  assert.equal(t.at(100, 40), '1:00');
  assert.equal(t.at(1100, 41), '0:59');
  assert.equal(t.hud.odText(41, { anchor: {} }), '41%');
  t.settings.odFormat = 'other';
  assert.equal(t.draw(), '41%');
  t.settings.odFormat = 'sec';
  assert.equal(t.at(2000, 99, 1, true), '1s');
  assert.equal(t.at(3000, 99), '1s');
  assert.equal(t.at(4000, 99), '1s');
  assert.equal(t.at(4100, 100, 1, true), '100%');
  assert.equal(t.at(4200, 0), '100s');
});

test('F8 immediately redraws only the current overdrive label between game draws', () => {
  const { hud, settings } = timer();
  const writes = [], anchor = {}, node = { anchor, text: { draw: value => writes.push(value) } };
  hud._proxyIds.set(anchor, 'overdrive');
  hud.odCharge(17.25, 1, false);
  assert.equal(hud.odText(17, node, 'text', 'draw'), '1:23');
  assert.equal(hud.odText(45, { anchor: {} }, 'text', 'draw'), '45%');
  for (const fmt of ['sec', 'pct', 'mmss']) {
    settings.odFormat = fmt;
    hud.odRefresh();
  }
  hud._proxyIds.delete(anchor);
  hud.odRefresh();
  assert.deepEqual(writes, ['83s', '17%', '1:23']);
  hud._proxyIds.set(anchor, 'overdrive');
  node.text = null;
  assert.doesNotThrow(() => hud.odRefresh());
});

test('a late spawn at 99% still gets a countdown, even before a server sample', () => {
  const t = timer();
  assert.equal(t.at(0, 99, .2), '0:05');
  for (let i = 1; i <= 9; i++) assert.equal(t.at(i * 1000, 99, .2), '0:0' + Math.max(1, 5 - i));
});

test('the countdown follows the observed charge through pauses, respawns, rate changes and boosts', () => {
  const t = timer();
  t.settings.odFormat = 'sec';
  assert.equal(t.at(100, 50, 1, true), '50s');
  assert.equal(t.at(1100, 51), '49s');
  t.time += 12000;
  assert.equal(t.draw(), '49s');
  assert.equal(t.at(13100, 51), '49s');
  assert.equal(t.at(13200, 51.2, 2), '25s');
  assert.equal(t.at(13200, 52, 0), '52%');
  assert.equal(t.at(13300, 52, .5), '96s');
  assert.equal(t.at(13400, 75, .5, true), '50s');
  assert.equal(t.at(13500, 0, .5), '200s');
  assert.equal(t.at(13600, 45, .5, true), '110s');
  assert.equal(t.at(13700, 65, .5, true), '70s');
  assert.equal(t.at(13800, 65, 1), '35s');
});

test('normal rounded updates stay smooth, a kill between beats takes effect immediately', () => {
  const t = timer();
  t.settings.odFormat = 'sec';
  let prev = Infinity;
  for (let i = 0; i <= 200; i++) {
    const server = i % 50 === 0;
    const value = server ? Math.round(10 + i * .03) : t.hud._od.charge + .03;
    const left = parseInt(t.at(100 + i * 100, value, .3, server));
    assert.ok(left <= prev && (i === 0 || left >= prev - 1), 'jump at frame ' + i);
    prev = left;
  }
  assert.equal(t.at(20200, 17, .3, true), '277s');
  assert.equal(t.hud._od.pts.length, 1);
});

test('a corrupt or unavailable calibration is read once and never produces an invalid countdown', () => {
  for (const ratio of ['999', '-1', 'broken', null]) {
    const t = timer(ratio);
    assert.equal(t.at(0, 51), '0:50');
    assert.equal(t.at(10, 51, 1, true), '0:50');
    assert.equal(t.reads, 1);
  }
});

test('only server samples update calibration, including after the history fills', () => {
  const t = timer('0.98');
  for (let i = 0; i < 65; i++) t.at(100 + i * 5000, 20 + i, .2, true);
  assert.equal(t.hud._od.pts.length, 60);
  assert.ok(t.hud._od.ratio > .999 && t.hud._od.ratio <= 1);
  const count = t.writes.length;
  assert.ok(count > 0);
  for (let i = 0; i < 500; i++) t.at(320100 + i * 2, 84 + i * .0004, .2);
  assert.equal(t.writes.length, count);
  assert.equal(t.reads, 1);
  t.at(325100, 85, .2, true);
  assert.equal(t.writes.length, count + 1);
});

test('only the server event is tagged, including when a local frame and server report the same value', () => {
  const patch = ALL_PATCHES().find(p => p.id === 'overdriveCharge');
  const src = [
    'const unit="ultimateChargePercentPerSec",min=Math.min,mul=(x,y)=>x*y;',
    'function set$(t,n){t.value=n,t.render(n)}',
    'function event(t,n){return set$(t,n.charge),0}',
    'function frame(n){!function(t,n){if(!t.full){var i=t.value+n;set$(t,min(i,99))}}(this,mul(this.rate,n))}',
    'return {event,frame};',
  ].join('\n');
  const patched = patch.apply(src);
  assert.equal(patched.matches, 1);
  assert.equal(patch.apply(patched.code).matches, 0);
  assert.equal(patch.apply(src.replace('return set$(t,n.charge)', 'return set$(t,0)')).matches, 0);
  const calls = [], rendered = [];
  const game = new Function('window', patched.code)({ __tkHud: { odCharge: (...a) => calls.push(a) } });
  const tank = { value: 98, rate: .5, render: n => rendered.push(n) };
  game.frame.call(tank, 2);
  game.event(tank, { charge: 99 });
  assert.deepEqual(calls, [[99, .5, undefined], [99, .5, true]]);
  assert.deepEqual(rendered, [99, 99]);
});
