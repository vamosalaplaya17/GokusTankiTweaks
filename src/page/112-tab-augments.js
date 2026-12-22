// On hover only. The same artwork can stand for several different augments,
// so read the ID on the row, including when a replay has no garage data.
function tabAugmentName(cell) {
  const weapon = cell.classList.contains('BattleTabStatisticComponentStyle-deviceCell');
  if (!weapon && !cell.classList.contains('BattleTabStatisticComponentStyle-defenceCell')) return '';
  const key = Object.keys(cell).find(k => k.startsWith('__reactFiber$'));
  let f = key && cell[key];
  for (let i = 0; f && i < 10; i++, f = f.return) {
    // React may have swapped fibers since the row mounted. The component
    // instance has the current props even when memoizedProps is one update old.
    const stat = (f.stateNode?.props || f.memoizedProps)?.itemKey;
    if (!stat) continue;
    // Kotlin's named fields survive changes to the minified property names.
    let tank;
    try { tank = /\btankInfo=TankInfoCC \[([^\]]+)\]/.exec(String(stat))?.[1]; }
    catch { return ''; }
    if (!tank) return '';
    const id = (weapon ? /\bweaponDeviceId = (\d+|null)\b/ : /\bhullDeviceId = (\d+|null)\b/).exec(tank)?.[1];
    if (!id) return '';
    if (id === 'null') {
      // The game draws the same placeholder for a player without tank info.
      const equipped = (weapon ? /\bweaponBaseId = [1-9]\d*/ : /\bhullBaseId = [1-9]\d*/).test(tank);
      const icon = cell.firstElementChild?.lastElementChild;
      return equipped && icon && /\/no_device\./.test(getComputedStyle(icon).backgroundImage) ? 'Standard settings' : '';
    }
    return tabAugmentLabel(id);
  }
  return '';
}

const tabAugmentLabels = { local: new WeakMap(), english: null };
function tabAugmentLabel(id) {
  return tabGarageAugment(id) || (tabAugmentLabels.english ??= tabEnglishAugments()).get(id) || '';
}

// The device catalogue arrives on entering the garage. Cache only the names
// per store, and retry on a later hover if the catalogue isn't available yet.
function tabGarageAugment(id) {
  const nav = window.__tkNav, store = lobbyStore();
  if (!nav || !store) return '';
  let names = tabAugmentLabels.local.get(store);
  if (!names) {
    try {
      if (!nav.garageStatus?.(store)?.augmentsLoaded) return '';
      names = new Map();
      for (const row of nav.garageItems(store, true) || []) {
        for (const d of row.devices || []) {
          const name = d.name?.trim();
          if (d.id != null && name) names.set(String(d.id), name);
        }
      }
      if (names.size) tabAugmentLabels.local.set(store, names);
    } catch { return ''; }
  }
  return names.get(id);
}

// English GarageDevice names grouped by exact label, including equipment
// variants. The two older Phoenix IDs still share the game's Phoenix icon.
// All catalogue IDs below are safe integers. Keep game Longs as strings.
function tabEnglishAugments() {
  const names = new Map();
  for (const [name, ...ids] of [
    ['"Cryo" Shells', 1931009780279],
    ['"Death Herald" compulsator', 920009599180],
    ['"Drill" Shells', 1931009780282],
    ['"Duplet" Firing Mode', 1931009780286],
    ['"Heat" Shells', 1931009780278],
    ['"Lightning" Shells', 1931009780280],
    ['"Noise" Shells', 1931009780283],
    ['"Rapier" Firing Mode', 1931009780264],
    ['"Shock" Shells', 1931009780281],
    ['"Sledgehammer" rounds', 920009599271],
    ['"Triplet" Firing Mode', 1931009780288],
    ['«Anvil» shells', 1931009774133],
    ['«Corrosion» shells', 1931009774127],
    ['«Excalibur» Rounds', 1931010008255],
    ['«Magneto» shells', 1931009774124],
    ['«Nanotech» shells', 1931009774130],
    ['«Noise» shells', 1931009774126],
    ['«Peacekeeper» shells', 1931009774125],
    ['«Salamander» shells', 1931009774122],
    ['«Shotgun» rounds', 1931009802003],
    ['«Wyvern» shells', 1931009774123],
    ['Acceleration protocol', 921009747969],
    ['Adaptive Autocannon', 1931009780294],
    ['Adaptive reload', 920009599090, 1931009774131],
    ['Adrenaline', 920009672943, 920009672944, 920009672945, 920009672946, 920009672947, 920009672948, 920009672949,
      920009672950, 920009672951, 920009672952, 920009672953, 920009672954, 920009672955, 920009672956,
      921009739425, 1931009772207, 1931009780274],
    ['AP Immunity', 921009694542, 921009697165, 921009697166, 921009697167, 921009697168, 921009697169,
      921009697170, 921009697171, 921009697172, 921009707512, 921009754732],
    ['Armor-Piercing Band', 1931009801685],
    ['Armor-piercing core', 921009697162],
    ['Armor-piercing discharge', 921009747970],
    ['Armor-piercing missiles', 921009697160],
    ['Armor-piercing rounds', 921009697159],
    ['Armor-piercing salvo', 921009697163],
    ['Armor-piercing shells', 1931009773522],
    ['Armor-piercing shot', 921009697157],
    ['Armor-piercing sight', 921009697164],
    ['Assault magazine', 1931009779362],
    ['Assault rounds', 920005132728],
    ['Autocannon', 920009599265, 1931009780289],
    ['Automated gunpowder loading mechanism', 920009599274],
    ['Berserk', 920009599125],
    ['Blaster', 1931009779486, 1931009779497, 1931009779498, 1931009779499, 1931009779500, 1931009779501,
      1931009779502, 1931009779503, 1931009779504, 1931009779505, 1931009779506],
    ['Blunderbuss', 921009729062],
    ['Bolter', 1931010007149],
    ['Bombard', 1931009803176],
    ['Boxer', 1931010007892, 1931010007893, 1931010008783],
    ['Broadband radiators', 920005132722],
    ['Camper', 1931009780297, 1931010007671, 1931010007672, 1931010007673, 1931010007674, 1931010007675,
      1931010007676, 1931010007677, 1931010007678, 1931010007679, 1931010007680, 1931010007681, 1931010007682,
      1931010007683, 1931010007684, 1931010007685, 1931010007686],
    ['Carronade', 1931010008892],
    ['Cold Immunity', 920009663702, 920009663712, 920009663722, 920009663732, 920009663742, 920009663752,
      920009663845, 921009682490, 921009691475, 921009707509, 921009754733],
    ['Cold Resistance', 920009663703, 920009663713, 920009663723, 920009663733, 920009663743, 920009663753,
      920009665442, 921009682493, 921009691479, 921009707508, 921009754738],
    ['Compact fuel tanks', 920005132720],
    ['Corrosive mix', 920005770322],
    ['Critical Mix', 931009767394, 1931009803491],
    ['Cryo field', 931009771092],
    ['Cryo Missiles', 1931009802917],
    ['Cryo rounds', 920009599153, 921009717316],
    ['Cryo shells', 1931009773519],
    ['Cryotron', 931009760722],
    ['Destabilized plasma', 920006113432],
    ['Destroyer', 1931009803319],
    ['Detonator', 1931010007889],
    ['Dilatory protocol', 921009747971],
    ['Dragon breath', 920009599124],
    ['Driver', 1931009779513, 1931009779517, 1931009779521, 1931009779525, 1931009779529, 1931009779533,
      1931009779537, 1931009779541, 1931009779545, 1931009779549, 1931009779553],
    ['Duplet', 920009599262],
    ['Electrifying Sight', 1931009802794],
    ['Electromagnetic accelerator "Scout"', 920009599272],
    ['Electromagnetic salvo', 920009661406],
    ['Electroturret', 921009747972],
    ['EMP Immunity', 920009663704, 920009663714, 920009663724, 920009663734, 920009663744, 920009663754,
      920009663846, 921009682487, 921009691480, 921009707511, 921009754737],
    ['EMP rounds', 921009717318],
    ['EMP Rounds', 921009712829],
    ['EMP shells', 1931009773520],
    ['Endothermic lightning', 921009747973],
    ['Engineer', 1931009779514, 1931009779518, 1931009779522, 1931009779526, 1931009779530, 1931009779534,
      1931009779538, 1931009779542, 1931009779546, 1931009779550, 1931009779554],
    ['Excelsior', 1931009780295, 1931010007690, 1931010007691, 1931010007692, 1931010007693, 1931010007694,
      1931010007695, 1931010007696, 1931010007697, 1931010007698, 1931010007699, 1931010007700, 1931010007701,
      1931010007702, 1931010007703, 1931010007704, 1931010007705, 1931010007804, 1931010007805, 1931010007806,
      1931010007807, 1931010007808, 1931010007809, 1931010007810, 1931010007811, 1931010007812, 1931010007813,
      1931010007814],
    ['Exothermic lightning', 921009747974],
    ['Explosive Band', 1931009801931],
    ['Explosive Rounds', 921009712831],
    ['Explosive shells', 1931009773515],
    ['Explosive Shells', 1931009780276],
    ['Explosive warheads', 1931009773516],
    ['Extreme Lightweight Construction', 1931009801899, 1931009801943, 1931009801944, 1931009801945, 1931009801946,
      1931009801947, 1931009801961, 1931009801962, 1931009801963, 1931009801964, 1931009801971],
    ['Faster Horizontal Tracking', 1931009801401],
    ['Freezing Band', 1931009802815],
    ['Freezing Core', 920009599290],
    ['Freezing Salvo', 1931009801406],
    ['Freezing Sight', 1931009803070],
    ['Grenadier', 1931009780191, 1931009780192, 1931009780193, 1931009780194, 1931009780195, 1931009780196,
      1931009780197, 1931009780198, 1931009780199, 1931009780200, 1931009780201],
    ['Hacked aiming processor', 1931009801402],
    ['Hadouken', 1931010009999],
    ['Harpoon', 921009697173],
    ['Healing Emitters', 921009729064],
    ['Heat Immunity', 920009663700, 920009663710, 920009663720, 920009663730, 920009663740, 920009663750,
      920009663844, 921009682494, 921009691478, 921009707514, 921009754729],
    ['Heat Resistance', 920009663701, 920009663711, 920009663721, 920009663731, 920009663741, 920009663751,
      920009665441, 921009682492, 921009691477, 921009707510, 921009754734],
    ['Heavy capacitors', 920005132726],
    ['Heavy plasmagun', 920009599263],
    ['Heavy Slugger', 1931009801262],
    ['Heavyweight Construction', 920009663707, 920009663717, 920009663727, 920009663737, 920009663747, 920009663757,
      920009663847, 921009682495, 921009691474, 921009707515, 921009754730],
    ['Helios', 931009771097],
    ['High pressure pump', 920005132721, 920005770320],
    ['High-capacity ammo clip', 920005770334],
    ['High-precision aiming system', 920005770336],
    ['Hunter Duplet', 1931009801684],
    ['Hyperspace rounds', 920009599230],
    ['Hyperspeed Rounds', 1931009802816],
    ['Hyperspeed shells', 1931009774132, 1931009779284, 1931009801358, 1931010007880],
    ['Hyperspeed Shells', 1931009780291],
    ['Incendiary band', 920009599170],
    ['Incendiary core', 920009599291],
    ['Incendiary Missiles', 1931009801646],
    ['Incendiary mix', 920009599260],
    ['Incendiary rounds', 920009599152, 921009717315],
    ['Incendiary Salvo', 1931009801405],
    ['Incendiary shells', 1931009773517],
    ['Incendiary Sight', 1931009779663],
    ['Increased Voltage', 1931010007883],
    ['Jammer Immunity', 921009739214, 921009739215, 921009739216, 921009739217, 921009739218, 921009739219,
      921009739220, 921009739221, 921009739222, 921009739223, 921009754728],
    ['Jamming band', 1931009779363],
    ['Jamming Core', 1931009801893],
    ['Jamming discharge', 921009747975],
    ['Jamming field', 931009771095],
    ['Jamming missiles', 1931009803215],
    ['Jamming mix', 931009767086],
    ['Jamming Mix', 931009765500],
    ['Jamming nanobots', 1931009779581],
    ['Jamming salvo', 1931009801407],
    ['Jamming shells', 1931009773523, 1931009779215, 1931009779216],
    ['Jamming Shot', 921009744919],
    ['Jamming Sight', 1931009802814],
    ['Large Caliber', 1931009801403, 1931009802903],
    ['Large caliber pellets', 1931009779361],
    ['Large caliber rounds', 920005770330],
    ['Lifeguard', 1931009779516, 1931009779520, 1931009779524, 1931009779528, 1931009779532, 1931009779536,
      1931009779540, 1931009779544, 1931009779548, 1931009779552, 1931009779556],
    ['Light capacitors', 920009599275],
    ['Lightweight Construction', 920009663706, 920009663716, 920009663726, 920009663736, 920009663746, 920009663756,
      920009663848, 921009682488, 921009691481, 921009707507, 921009754731],
    ['Magnetic Band', 1931009802251],
    ['Magnetic core', 1931009801251],
    ['Magnetic Missiles', 1931009801639],
    ['Magnetic mix', 931009767084],
    ['Magnetic Mix', 931009765498],
    ['Magnetic Nanobots', 1931009801420],
    ['Magnetic Pellets', 921009744921],
    ['Magnetron', 931009760721, 931009771093],
    ['Manual Firing Mode', 1931009780275],
    ['Megatsunami', 1931009780287],
    ['Miner', 1931009779515, 1931009779519, 1931009779523, 1931009779527, 1931009779531, 1931009779535,
      1931009779539, 1931009779543, 1931009779547, 1931009779551, 1931009779555],
    ['Minus-field', 921009747976],
    ['Minus-field stabilization', 920005132725],
    ['Missile launcher "Cyclone"', 920009599268],
    ['Missile launcher "Hunter"', 920009599267],
    ['Missile launcher "Uranium"', 920009599269],
    ['Missile Launcher «Brass Knuckles»', 1931010007884],
    ['Missile launcher «Faust»', 1931009801640],
    ['Missile Launcher «Hydra»', 1931009801110],
    ['Missile Launcher «Meteor»', 1931009802159],
    ['Missile launcher «Spear»', 1931009773528],
    ['Missile launcher «Swarm»', 1931009773527],
    ['Missile launcher «Tandem»', 1931009779252],
    ['Missile launcher «Tornado»', 1931009773526],
    ['Missile launcher «Wolfpack»', 1931009773518],
    ['Mortar', 920009599054],
    ['Nanomass reactor', 920009599080],
    ['Needle Gun', 1931010009565],
    ['Nemesis', 1931009801096],
    ['Paralyzing mix', 931009767085],
    ['Paralyzing Mix', 931009765499],
    ['Paralyzing Rounds', 921009712828],
    ['Phoenix', 1931009779364, 1931009779365, 1931009779366, 1931009779367, 1931009779368, 1931009779369,
      1931009779370, 1931009779371, 1931009779372, 1931009779373, 1931009779374, 1931009779375, 1931009779376,
      1931009779377, 1931009779378, 1931009779379, 1931009779380, 1931009779381, 1931009779382, 1931009779383,
      1931009779384, 1931009779385, 1931009779386, 1931009779388, 1931009779389, 1931009779390, 1931009779391,
      1931009779392, 1931009779393, 1931009780296],
    ['Plasma accelerators', 920005132730],
    ['Plasma Disruptor', 931009760718],
    ['Plasma Injector', 931009760719],
    ['Plasma Resonator', 1931009801438],
    ['Plasma Turbo Accelerators', 931009760716],
    ['Plasma-torch', 920009599277],
    ['Plasmatron', 1931009802470],
    ['Polaris', 1931009780292],
    ['Pulsar', 931009771096, 1931009771443, 1931009773524, 1931009774507, 1931009778313, 1931009779108,
      1931009779110, 1931009779132, 1931009779251, 1931009779324, 1931009779325, 1931009779326, 1931009779394,
      1931009779395, 1931009779396, 1931009779397, 1931009780284],
    ['Quasar', 1931010007070],
    ['Rapid-fire mode', 920009599276],
    ['Reinforced aiming transmission', 920005132723, 920005770328],
    ['Reinforced gun carriage', 920009599053],
    ['Remote rocket explosives', 920009599055],
    ['Revolver', 1931009803197],
    ['Round destabilization', 920009599273],
    ['Round stabilization', 920005132724],
    ['Rubberized rounds', 920009658953],
    ['Rubberized Rounds', 921009712830],
    ['Shock freeze', 920009599261],
    ['Shock Nanobot Injection', 920009599123],
    ['Shock Therapy', 1931010007553],
    ['Shocking lightning', 921009747977],
    ['Shooting speed regulator', 920005770326],
    ['Short-band emitter', 920005770332],
    ['Shredder', 1931009801929],
    ['Sizzling field', 931009771091],
    ['Slugger', 920005132727],
    ['Small caliber charging machine', 920005132729],
    ['Solenoid Cooling', 1931009801404],
    ['Sorted Ammunition', 921009712832, 1931009780290],
    ['Stabilized plasma', 920006113430],
    ['Stable Mix', 1931010007346],
    ['Stellarator', 1931010007886],
    ['Strict ammunition load', 1931009774129],
    ['Stun Immunity', 920009663708, 920009663718, 920009663728, 920009663738, 920009663748, 920009663758,
      920009667133, 921009682489, 921009691483, 921009707517, 921009754727],
    ['Stun rounds', 921009717317],
    ['Stun shells', 1931009773521],
    ['Stunning Band', 1931009802469],
    ['Stunning Core', 1931009802337],
    ['Stunning missiles', 921009730240],
    ['Stunning Nanobots', 1931009801828],
    ['Stunning Pellets', 921009744920],
    ['Stunning salvo', 1931009779698],
    ['Stunning Sight', 1931009801493],
    ['Subcaliber rounds', 920005770338],
    ['Super armor-piercing rounds', 921009697161],
    ['Super Solenoids', 1931009779387],
    ['Super-smart minus-field', 921009697158],
    ['Superconducting discharge', 921009747978],
    ['Supercumulative rounds', 920009599264],
    ['Support nanobots', 920005770324],
    ['Sustainable Nanobots', 1931009802587],
    ['Tectonic field', 931009771094],
    ['Tectonic Plasma', 931009760720],
    ['Tempest', 920009599300],
    ['Toxic mix', 921009696609, 931009767087],
    ['Toxic Nanobots', 1931009802004],
    ['Tungsten Shells', 1931009780277],
    ['Uranium shells', 1931009773525],
    ['Uranium Shells', 1931009780293],
    ['Vacuum core', 1931009801523],
    ['Vacuum Missiles', 1931009802120],
    ['Vacuum shell', 1931009774128, 1931010007887],
    ['Vampire nanobots', 921009729063],
    ['Vaporizer', 931009760723],
    ['Wyvern\'s Breath', 921009744918],
    ['Yamato', 1931010007882],
  ]) {
    for (const id of ids) names.set(String(id), name);
  }
  return names;
}
