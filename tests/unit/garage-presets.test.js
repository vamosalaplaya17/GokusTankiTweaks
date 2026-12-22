const test = require('node:test');
const assert = require('node:assert/strict');
const { preloadFns } = require('./preload-fns');
const helpers = ['LOADOUT_PARTS', 'LOADOUT_MODULE', 'garageInventory', 'garagePlan'];
const { garageInventory, garagePlan } = preloadFns(helpers);
const nameHelpers = ['garageName', 'garageNameTaken', 'garageFreeName', 'garagePresetList'];

test('garage names ignore case and extra spaces, allow unchanged renames and suggest a free suffix', () => {
  const { garageName, garageNameTaken, garageFreeName } = preloadFns(nameHelpers);
  const saved = [{ name:'Rail / Wasp' }, { name:'Rail / Wasp (2)' }];
  assert.equal(garageName('  \u200b '), '');
  assert.equal(garageName('  My   setup '), 'My setup');
  assert.equal(garageNameTaken(saved, '  RAIL   /  wasp  '), true);
  assert.equal(garageNameTaken(saved, 'Rail / Wasp', 0), false);
  assert.equal(garageNameTaken(saved, 'Rail / Wasp', 1), true);
  assert.equal(garageFreeName(saved, 'Rail / Wasp'), 'Rail / Wasp (3)');
  const long = 'a'.repeat(32);
  assert.equal(garageFreeName([{ name:long }], long), long.slice(0, 28) + ' (2)');
});

test('older duplicates keep their builds and leave existing numbered names alone', () => {
  const before = ['One', 'one', 'One (2)', 'ONE', ' '].map((name, build) => ({ name, build }));
  const { garagePresetList } = preloadFns(nameHelpers, { localStorage:{ getItem:() => JSON.stringify(before) } });
  const list = JSON.parse(JSON.stringify(garagePresetList('fixture')));
  assert.deepEqual(list.map(x => x.name), ['One', 'one (3)', 'One (2)', 'ONE (4)', 'Preset']);
  assert.deepEqual(list.map(x => x.build), [0, 1, 2, 3, 4]);
});
const part = (category, id, fields) => ({
  category, name:id, base:id, id, item:id, mounted:true, mountable:true, owned:true, ...fields,
});
const stock = () => [
  part('WEAPON', 'turret', { skin:'default', skins:['default', 'xt'], shot:'turret', shots:['red'],
    devices:[{ id:'device', device:'device', installed:false, owned:true, name:'Device' }] }),
  part('ARMOR', 'hull', { skins:[], devices:[] }),
  part('PAINT', 'paint'),
  part('DRONE', 'drone'),
  part('SKIN', 'default', { mounted:false, owned:false }),
  part('SKIN', 'xt', { mounted:false }),
  part('SKIN', 'red', { mounted:false }),
  part('RESISTANCE_MODULE', 'a', { slot:0 }),
  part('RESISTANCE_MODULE', 'b', { slot:2 }),
  part('GRENADE', 'consumable', { mounted:false }),
];
const actions = (inv, build) => JSON.parse(JSON.stringify(garagePlan(inv, build).steps));

test('preset GS follows the garage color boundaries and reserves the gradient for 9999', () => {
  const { garageScoreColor } = preloadFns(['garageScoreColor']);
  const bands = ['#c8c8b5', '#86cd64', '#60ff00', '#50b6ff', '#50fff5', '#be53ff', '#f3d32d', '#ff8e3c', '#ff3c6b', '#ff0000'];
  bands.forEach((color, i) => {
    assert.equal(garageScoreColor(i * 1000 + 1), color);
    assert.equal(garageScoreColor(Math.min(9998, (i + 1) * 1000)), color);
  });
  assert.equal(garageScoreColor(9999), '');
  assert.equal(garageScoreColor(null), '');
});

test('preset GS is learned per account and equipment level, independent of cosmetics and slot order', () => {
  const data = new Map();
  const { garagePresetScores } = preloadFns(['garagePresetScores'], {
    localStorage:{ getItem:key => data.get(key) ?? null, setItem:(key, value) => data.set(key, value) },
  });
  const rows = stock();
  rows.push(part('WEAPON', 'other', { mounted:false, skins:[] }));
  const inv = garageInventory(rows, 4), build = inv.current;
  const other = { ...build, WEAPON:{ base:'other' } };
  const saved = [{ build }, { build:other }, { build:{ ...build, PAINT:null, modules:[...build.modules].reverse(),
    WEAPON:{ ...build.WEAPON, skin:'xt' }, DRONE:null } }];
  const live = { total:9001, WEAPON:4259, ARMOR:3200, DRONE:951, BAZOOKA:0, modules:591 };
  const scores = (inventory, gs, account = 'one') => Array.from(garagePresetScores(account, inventory, saved, gs));
  assert.deepEqual(scores(inv, { total:9001 }), [9001, null, null]);
  assert.deepEqual(scores(inv, live), [9001, null, 8050]);
  assert.deepEqual(scores(inv, null, 'two'), [null, null, null]);
  assert.deepEqual(scores(inv, { ...live, WEAPON:1 }), [9001, null, 8050]);
  rows[0].mounted = false;
  rows.at(-1).mounted = true;
  assert.deepEqual(scores(garageInventory(rows, 4), { ...live, total:8000, WEAPON:3258 }), [9001, 8000, 8050]);
  rows[0].level = 20;
  assert.deepEqual(scores(garageInventory(rows, 4)), [null, 8000, null]);
  rows[1].id = 'new-mk';
  assert.deepEqual(scores(garageInventory(rows, 4)), [null, null, null]);
  data.set('one-gs', 'corrupt');
  assert.deepEqual(scores(garageInventory(rows, 4)), [null, null, null]);
});

test('garage search combines preset and equipment words and keeps the original indices', () => {
  const { garagePresetMatches } = preloadFns(['LOADOUT_PARTS', 'garageName', 'garagePresetMatches']);
  const build = garageInventory(stock(), 4).current;
  const custom = structuredClone(build);
  Object.assign(custom.WEAPON, { name:'Railgun', shotName:'Darkness', skinName:'Legacy' });
  custom.ARMOR.augmentName = 'Blaster';
  custom.modules[1] = { name:'Griffin' };
  custom.BAZOOKA = { name:'Bomb' };
  const saved = [{ name:'Scout', build }, { name:'Night owl', build:custom }];
  const search = text => Array.from(garagePresetMatches(saved, text));
  assert.deepEqual(search('  '), [0, 1]);
  assert.deepEqual(search('drone paint'), [0, 1]);
  assert.deepEqual(search('night   RAIL griff'), [1]);
  assert.deepEqual(search('bomb dark legacy blast'), [1]);
  assert.deepEqual(search('scout blaster'), []);
});

test('garage presets round trip default parts, gaps and long IDs without storing game objects', () => {
  const rows = stock();
  rows[1].base = 9007199254740993n;
  const inv = garageInventory(rows, 4), build = JSON.parse(JSON.stringify(inv.current));
  assert.equal(build.ARMOR.base, '9007199254740993');
  assert.equal(build.BAZOOKA, null);
  assert.equal(build.WEAPON.shot, null);
  assert.equal(build.WEAPON.skin, null);
  assert.deepEqual(build.modules.map(x => x?.base || null), ['a', null, 'b', null]);
  assert.deepEqual(actions(inv, build), []);
});

test('switch skins, shot colors and augments in both directions on the same turret', () => {
  const original = garageInventory(stock(), 4);
  const rows = stock();
  Object.assign(rows[0], { skin:'xt', shot:'red' });
  rows[0].devices[0].installed = true;
  const custom = garageInventory(rows, 4);
  assert.deepEqual(actions(original, custom.current), [
    ['skin', 'xt', 'turret'], ['reset', 'turret'], ['shot', 'red', 'turret'], ['insert', 'device', 'turret'],
  ]);
  assert.deepEqual(actions(custom, original.current), [
    ['skin', 'default', 'turret'], ['reset', 'turret'], ['shot', 'turret', 'turret'], ['detach', 'device', 'turret'],
  ]);
});

test('garage art uses the saved skin render, device and shot, with stock art as fallback', () => {
  const rows = stock(), weapon = rows[0];
  weapon.preview = 'https://fixture/stock.webp';
  weapon.devices[0].preview = { url:'https://fixture/device.svg' };
  const inv = garageInventory(rows, 4);
  const skin = inv.byId.get('xt');
  skin.preview = { url:'https://fixture/xt-badge.svg' };
  skin.skinPreview = { url:'https://fixture/xt.webp' };
  inv.byId.get('red').preview = { url:'https://fixture/red.svg' };
  const build = structuredClone(inv.current);
  Object.assign(build.WEAPON, { skin:'xt', skinName:'XT Skin', shot:'red', shotName:'Red', augment:'device', augmentName:'Device' });
  const images = [], labels = [], details = [];
  const { garagePartCard, garagePartImage } = preloadFns(
    ['LOADOUT_PARTS', 'garagePicture', 'garagePartImage', 'garagePartRow', 'garagePartCard'], {
      window:{ __tkNav:{ garageImageUrl:r => r.url } }, itemPic:row => row.preview, garageIcon:() => ({}),
      h(tag, attrs, ...children) {
        if (tag === 'img') images.push(attrs.src);
        if (attrs.class === 'gp-skin') labels.push(children[0]);
        if (attrs.class === 'gp-detail') details.push([attrs['aria-label'], children[1].children[0]]);
        return { ...attrs, children, append() {} };
      },
    });
  garagePartCard(inv, build, 'WEAPON');
  assert.deepEqual(images, [skin.skinPreview.url, weapon.devices[0].preview.url, 'https://fixture/red.svg']);
  assert.deepEqual(labels, ['XT Skin']);
  assert.deepEqual(details, [['Augment', 'Device'], ['Shot color', 'Red']]);
  assert.equal(garagePartImage(inv, inv.current.WEAPON).src, weapon.preview);
  skin.skinPreview = null;
  assert.equal(garagePartImage(inv, build.WEAPON).src, weapon.preview);
});

test('use the latest owned Mk, unmount the grenade, and vacate protection slots before swapping', () => {
  const target = garageInventory(stock(), 4).current;
  const rows = stock();
  rows[0].mounted = false;
  rows.push({ ...rows[0], id:'mk2', item:'mk2', shot:'mk2' }, { ...rows[0], id:'mk3', owned:false });
  rows.push(part('WEAPON', 'other', { skins:[] }), part('BAZOOKA', 'bomb'));
  [target.modules[0], target.modules[2]] = [target.modules[2], target.modules[0]];
  assert.deepEqual(actions(garageInventory(rows, 4), target), [
    ['mount', 'mk2'], ['remove', 'bomb'], ['clear', 'a'], ['clear', 'b'], ['protect', 'b', 0], ['protect', 'a', 2],
  ]);
});

test('preflight rejects unavailable parts, unowned augments and invalid protection slots', () => {
  const inv = garageInventory(stock(), 4);
  for (const change of [
    b => { b.PAINT.base = 'missing'; },
    b => { b.WEAPON.augment = 'locked'; },
    b => { b.WEAPON.skin = 'red'; },
    b => { b.WEAPON.shot = 'xt'; },
    b => { b.modules[3] = b.modules[0]; },
    b => { b.modules[4] = b.modules[0]; b.modules[0] = null; },
  ]) {
    const b = structuredClone(inv.current);
    change(b);
    assert.throws(() => garagePlan(inv, b), /unavailable/);
  }
});

test('garage equip waits for server acknowledgement and observes the game cooldown', async () => {
  const rows = stock(), calls = [];
  rows.push(part('PAINT', 'next', { mounted:false }));
  const target = garageInventory(rows, 4).current;
  target.PAINT.base = 'next';
  const status = { slots:4, loaded:true, augmentsLoaded:false, delay:10, waiting:false };
  const store = { cas(action) { calls.push(action); status.waiting = true; } };
  const { applyGarageBuild } = preloadFns([...helpers, 'readGarageInventory', 'applyGarageBuild'], {
    lobbyStore:() => store, performance, window:{ __tkNav:{ garageItems:() => rows, garageStatus:() => status, garageEquip:(...args) => args } },
    setTimeout(done) {
      status.waiting = false;
      rows[2].mounted = false;
      rows.at(-1).mounted = true;
      done();
    },
  });
  await assert.rejects(applyGarageBuild(target, () => true), /Augments are still loading/);
  status.augmentsLoaded = true;
  await assert.rejects(applyGarageBuild(target, () => true), /cooldown/);
  assert.deepEqual(calls, []);
  status.delay = 0;
  await applyGarageBuild(target, () => true);
  assert.deepEqual(calls, [['mount', 'next']]);
  assert.equal(status.waiting, false);
});
