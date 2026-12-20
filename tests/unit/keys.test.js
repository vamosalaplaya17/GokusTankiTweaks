/*
 * Who gets a key while the client's menu, editor or text fields have the keyboard (page: 130-ui keyShield / fieldRelease):
 * a press kept from the game keeps its release too, every other release reaches the game (else the tank drives on).
 */
const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const { preloadFns, block } = require('./preload-fns');

function shield() {
  const g = { panel: null, editLayer: null, shieldDowns: new Set(), fieldDowns: new Set(), hudThere: () => g.battle, battle: true };
  const { keyShield, fieldRelease } = preloadFns(['keyShield', 'fieldRelease']);
  const ctx = vm.createContext(g);
  vm.runInContext(`${keyShield}\n${fieldRelease}`, ctx);
  /** true = the game gets it */
  const key = (type, code, repeat = false) => { let kept = false; ctx.keyShield({ type, code, repeat, stopPropagation() { kept = true; } }); return !kept; };
  const field = (type, code, inField, repeat = false) => ctx.fieldRelease({ type, code, repeat }, inField);
  return { ctx, key, field };
}

test('F8 menu: a key pressed in it stays there, its release too', () => {
  const { ctx, key } = shield();
  ctx.panel = {};
  assert.equal(key('keydown', 'ShiftLeft'), false);
  assert.equal(key('keyup', 'ShiftLeft'), false);
});

test('F8 menu: W held as it opens is let go for the game (repeats do not count as presses)', () => {
  const { ctx, key } = shield();
  assert.equal(key('keydown', 'KeyW'), true);
  ctx.panel = {};
  assert.equal(key('keydown', 'KeyW', true), false);
  assert.equal(key('keyup', 'KeyW'), true);
});

test('F8 menu: a release lost (Alt+Tab) or a menu closed with the key down never sticks the next press', () => {
  const { ctx, key } = shield();
  ctx.panel = {};
  key('keydown', 'KeyW');
  ctx.panel = null;
  assert.equal(key('keydown', 'KeyW', true), true); // (still held: the game sees it now ...)
  assert.equal(key('keyup', 'KeyW'), true); // (... and its release)
});

test('a text field of the client: only a key that went down before it had the keyboard goes to the game, in a battle', () => {
  const { ctx, field } = shield();
  field('keydown', 'KeyW', false);
  field('keydown', 'KeyW', true, true);
  assert.equal(field('keyup', 'KeyW', true), true);
  field('keydown', 'KeyA', true);
  assert.equal(field('keyup', 'KeyA', true), false); // (typed)
  ctx.battle = false;
  ctx.hudThere = () => false;
  assert.equal(field('keyup', 'Enter', true), false); // (in the lobby nothing is let through)
});

test('the fields’ listener asks fieldRelease for every key', () => {
  assert.match(block('for (const type of', 'if (fieldRelease(e, ours) || !ours) return;', '}'), /stopImmediatePropagation/);
});

test('HUD share code: numbers, switches and ref only; texts and odd names are left out', () => {
  const { cleanValue } = preloadFns(['SAFE_KEY', 'cleanValue']);
  const c = cleanValue(JSON.parse('{"tx":"1e9","ty":4.5,"ref":"a","W":null,"__proto__":{"x":1},"constructor":{"y":1},"fol":{"chatHistory":{"x":1,"yb":"}*{display:none"}}}'), 3);
  assert.deepEqual(JSON.parse(JSON.stringify(c)), { ty: 4.5, ref: 'a', fol: { chatHistory: { x: 1 } } });
  assert.equal({}.x, undefined);
  // (a layout with parts missing: the element at its own place, never NaN into the game's drawing)
  const { canvasShift } = preloadFns(['canvasShift']);
  assert.deepEqual({ ...canvasShift({ tx: 3, W: 2560 }, { W: 1920, H: 1080, x: 5, y: 5, S: 1 }) }, { x: 0, y: 0 });
});

test('hide HUD key (Alt+W): only the release of a press it took is kept; W on its own drives and stops', () => {
  const ls = [];
  const g = { window: { addEventListener: (t, fn) => ls.push([t, fn]) }, HUD_HIDE_KEY: null, ownKey: () => ({ code: 'KeyW', alt: true }), orbitTurning: () => false,
    keyWait: null, panel: null, editLayer: null, hud: {}, accInBattle: () => true, hudHideDown: '', toggled: 0, hudToggleAll: () => { g.toggled++; },
    document: { activeElement: null, documentElement: { hasAttribute: () => false } } };
  const { wheelKeyIs } = preloadFns(['wheelKeyIs']);
  const ctx = vm.createContext(Object.assign(g, { wheelKeyIs, shortcutFocus: () => g.document.activeElement }));
  vm.runInContext(`${block('window.addEventListener(', 'hudHideDown = e.code;', '}, true);')}\n${block('window.addEventListener(', 'if (!hudHideDown ||', '}, true);')}`, ctx);
  const key = (type, altKey) => {
    let kept = false;
    const e = { type, code: 'KeyW', altKey, ctrlKey: false, shiftKey: false, metaKey: false, repeat: false, preventDefault() {}, stopImmediatePropagation() { kept = true; } };
    for (const [t, fn] of ls) if (t === type) fn(e);
    return kept;
  };
  assert.equal(key('keydown', false), false);
  assert.equal(key('keyup', false), false); // (was kept before 0.3.0: the tank drove on)
  assert.equal(key('keydown', true), true);
  assert.equal(key('keyup', true), true);
  assert.equal(ctx.toggled, 1);
  assert.equal(key('keyup', false), false);
});

test('a footer button\'s key label waits for the button\'s picture: an img the game hasn\'t given its file yet (complete, 0 wide) or one that loads for longer than 5 s is no reason to sit at another part of the button; for a minute, then as before; the strip\'s own measuring is as it was', () => {
  let now = 1e6;
  const { footIcon } = preloadFns(['footMask', 'footIcon'], { Date: { now: () => now }, getComputedStyle: () => ({ maskImage: 'none' }) });
  const el = (o) => ({ tagName: 'DIV', textContent: '', hasAttribute: () => false, getBoundingClientRect() { return { width: this.w || 0, height: this.h || 0 }; }, ...o });
  const img = el({ tagName: 'IMG', complete: true, naturalWidth: 0 }), dot = el({ w: 8, h: 8 }), ring = el({ w: 40, h: 40 });
  const host = () => ({ querySelector: () => img, querySelectorAll: (s) => (s === 'svg, img' ? [img] : [img, dot, ring]) });
  const a = host();
  assert.equal(footIcon(a, true), null, 'no file yet: the label waits');
  assert.equal(footIcon(host()), dot, 'the strip: as before (the smallest part)');
  img.complete = false;
  now += 6000;
  assert.equal(footIcon(a, true), null, 'a slow download, 6 s: still waits');
  assert.equal(footIcon(a), dot, 'the strip gives up after 5 s as before');
  img.complete = true; img.naturalWidth = 64; img.w = 40; img.h = 40;
  assert.equal(footIcon(a, true), img, 'the picture is there');
  // (a picture that never comes: after a minute as before)
  img.naturalWidth = 0; img.w = 0;
  const b = host();
  assert.equal(footIcon(b, true), null);
  now += 61000;
  assert.equal(footIcon(b, true), dot);
  // (a button without pictures: at once, as before)
  assert.equal(footIcon({ querySelector: () => null, querySelectorAll: (s) => (s === 'svg, img' ? [] : [dot, ring]) }, true), dot);
});

test('Friends label and strip stay on the masked ring while the request dot loads, pulses and disappears', () => {
  const { footIcon } = preloadFns(['footMask', 'footIcon'], { getComputedStyle: el => el.style });
  const ring = { tagName: 'DIV', hasAttribute: () => false, style: { maskImage: 'url(friends.svg)' }, getBoundingClientRect: () => ({ width: 32 }) };
  const dot = { tagName: 'IMG', getBoundingClientRect: () => ({ width: dot.width }) };
  const host = { querySelector: () => dot, querySelectorAll: s => s === '*' ? [ring, dot] : [dot] };
  for (dot.width of [0, 30, 18, 30, 0]) {
    assert.equal(footIcon(host, true), ring);
    assert.equal(footIcon(host), ring);
  }
});
