const test = require('node:test');
const assert = require('node:assert/strict');
const { preloadFns } = require('./preload-fns');

function fixture(nav) {
  const game = { store: {} };
  return Object.assign(game, preloadFns(['tabAugmentLabels', 'tabEnglishAugments', 'tabGarageAugment', 'tabAugmentLabel', 'tabAugmentName'], {
    window: { __tkNav: nav }, lobbyStore: () => game.store, getComputedStyle: icon => icon,
  }));
}

function player(weapon, hull, base = 1) {
  const tank = 'TankInfoCC [hullBaseId = ' + base + ' hullDeviceId = ' + hull + ' hullId = 2 ' +
    'weaponBaseId = ' + base + ' weaponDeviceId = ' + weapon + ' weaponId = 3 ]';
  return { toString: () => 'UserBattleStatistic(userId=1, tankInfo=' + tank + ')' };
}

function cell(column, current, previous, image = 'no_device') {
  const row = { stateNode: { props: { itemKey: current } }, memoizedProps: { itemKey: previous } };
  return {
    classList: { contains: cls => cls === 'BattleTabStatisticComponentStyle-' + column + 'Cell' },
    firstElementChild: { lastElementChild: { backgroundImage: 'url("/static/images/' + image + '.abc.svg")' } },
    __reactFiber$test: { return: { return: row } },
  };
}

test('Tab uses the current row on a reused cell and resolves shared artwork and renamed labels by device ID', () => {
  const { tabAugmentName } = fixture();
  const first = player(931009767086, 1931009779506), next = player(1931009779581, 1931009779528);
  const turret = cell('device', next, first, 'jamming');
  assert.equal(tabAugmentName(turret), 'Jamming nanobots');
  assert.equal(tabAugmentName(cell('defence', next, first, 'rescuer')), 'Lifeguard');
  assert.equal(tabAugmentName(cell('defence', first, next, 'demoman')), 'Blaster');
  delete turret.__reactFiber$test.return.return.stateNode;
  assert.equal(tabAugmentName(turret), 'Jamming mix');
  assert.equal(tabAugmentName(cell('device', player(920009599260, null))), 'Incendiary mix');
});

test('Tab uses the same lookup in either column, including older Phoenix variants and missing artwork', () => {
  const { tabAugmentName, tabEnglishAugments } = fixture();
  const both = player(1931009779371, 1931009779371);
  assert.equal(tabAugmentName(cell('device', both)), 'Phoenix');
  assert.equal(tabAugmentName(cell('defence', both)), 'Phoenix');
  assert.equal(tabAugmentName(cell('defence', player(null, 1931009780200))), 'Grenadier');
  const names = tabEnglishAugments();
  assert.equal(names.get('1931009779390'), 'Phoenix');
  assert.equal(names.size, 530);
});

test('Tab only names standard settings for an equipped part with a null device and an actual placeholder', () => {
  const { tabAugmentName } = fixture();
  for (const column of ['device', 'defence']) {
    const empty = cell(column, player(null, null));
    assert.equal(tabAugmentName(empty), 'Standard settings');
    delete empty.firstElementChild;
    assert.equal(tabAugmentName(empty), '');
    assert.equal(tabAugmentName(cell(column, player(null, null, 0))), '');
    assert.equal(tabAugmentName(cell(column, player(null, null), null, 'jamming')), '');
    assert.equal(tabAugmentName(cell(column, player(999, 999))), '');
    assert.equal(tabAugmentName(cell(column, 'UserBattleStatistic(tankInfo=null)')), '');
    assert.equal(tabAugmentName(cell(column, null, player(null, null))), '');
    assert.equal(tabAugmentName(cell(column, { toString() { throw Error('row unmounted'); } })), '');
  }
  assert.equal(tabAugmentName(cell('nickname', player(null, null))), '');
});

test('Tab picks up localized names after garage load and caches them per store without losing fallback labels', () => {
  let ready = false, reads = 0;
  const game = fixture({
    garageStatus: () => ({ augmentsLoaded: ready }),
    garageItems(store, details) {
      reads++;
      return details && [{ devices: [
        { id: { toString: () => '931009767086' }, name: '  ' + store.label + '  ' },
        { id: '1931009779506', name: '   ' },
      ] }];
    },
  });
  const turret = cell('device', player(931009767086, null));
  assert.equal(game.tabAugmentName(turret), 'Jamming mix');
  assert.equal(reads, 0);
  ready = true;
  game.store.label = 'Störmischung';
  assert.equal(game.tabAugmentName(turret), 'Störmischung');
  assert.equal(game.tabAugmentName(cell('defence', player(null, 1931009779506))), 'Blaster');
  assert.equal(reads, 1);
  game.store = { label: 'New label' };
  assert.equal(game.tabAugmentName(turret), 'New label');
  assert.equal(reads, 2);
});

test('Tab still serves replay names when garage details fail or arrive late', () => {
  let reads = 0;
  const { tabAugmentName } = fixture({
    garageStatus: () => ({ augmentsLoaded: true }),
    garageItems() {
      if (++reads === 1) throw Error('unavailable');
      return reads === 2 ? [] : [{ devices: [{ id: '999', name: 'New augment' }] }];
    },
  });
  assert.equal(tabAugmentName(cell('defence', player(null, 1931009779506))), 'Blaster');
  assert.equal(tabAugmentName(cell('device', player(999, null))), '');
  assert.equal(tabAugmentName(cell('device', player(999, null))), 'New augment');
});
