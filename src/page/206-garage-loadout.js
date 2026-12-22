// The garage calls the equippable grenade BAZOOKA. GRENADE is its consumable.
const LOADOUT_PARTS = { WEAPON: 'Turret', ARMOR: 'Hull', DRONE: 'Drone', BAZOOKA: 'Grenade', PAINT: 'Paint' };
const LOADOUT_MODULE = 'RESISTANCE_MODULE';

function garageName(text) {
  return String(text || '').replace(/[\u200b\ufeff]/g, '').trim().replace(/\s+/gu, ' ');
}

// Keep original indices so filtering never changes preset numbers or edit targets.
function garagePresetMatches(saved, query) {
  const normalize = text => garageName(text).normalize('NFKC').toLowerCase();
  const words = normalize(query).split(' ').filter(Boolean);
  const matches = [];
  saved.forEach(({ name, build }, i) => {
    if (words.length) {
      const parts = [...Object.keys(LOADOUT_PARTS).map(key => build[key]), ...build.modules];
      const text = normalize([name, ...parts.flatMap(part => part
        ? [part.name, part.skinName, part.augmentName, part.shotName] : [])].join(' '));
      if (!words.every(word => text.includes(word))) return;
    }
    matches.push(i);
  });
  return matches;
}

function garageNameTaken(saved, text, except = -1) {
  const key = name => garageName(name).normalize('NFKC').toUpperCase();
  const value = key(text);
  return saved.some((entry, i) => i !== except && key(entry.name) === value);
}

function garageFreeName(saved, text) {
  const base = garageName(text) || 'Preset';
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : ` (${n})`;
    const name = base.slice(0, 32 - suffix.length).replace(/[\ud800-\udbff]$/, '').trimEnd() + suffix;
    if (!garageNameTaken(saved, name)) return name;
  }
}

function garagePresetList(storage) {
  const saved = JSON.parse(localStorage.getItem(storage) || '[]');
  // Keep every previous build and reserve existing numbered names before
  // disambiguating older duplicates. Persist these names on the next edit.
  saved.forEach((p, i) => {
    const name = garageName(p.name);
    p.name = !name || garageNameTaken(saved.slice(0, i), name) ? garageFreeName(saved, name) : name;
  });
  return saved;
}

// Keep only stable IDs and display names on disk. A GarageItem and its Kotlin Longs
// belong to one store revision. In particular a new Mk changes the item ID.
function garageInventory(rows, slots) {
  const byId = new Map(), owned = new Map(), mounted = {}, modules = Array(slots).fill(null);
  for (const row of rows) {
    const id = String(row.id), base = String(row.base);
    if (!byId.has(id) || row.owned) byId.set(id, row);
    if (row.owned) owned.set(base, row); // game groups are ordered from lowest to highest Mk
    if (!row.mounted) continue;
    if (row.category === LOADOUT_MODULE) modules[row.slot] = row;
    else if (Object.hasOwn(LOADOUT_PARTS, row.category)) mounted[row.category] = row;
  }
  const part = row => {
    if (!row) return null;
    const result = { base: String(row.base), name: row.name.trim() };
    if (row.category !== 'WEAPON' && row.category !== 'ARMOR') return result;
    const device = row.devices?.find(d => d.installed);
    const skin = String(row.skin), shot = String(row.shot);
    result.skin = row.skin == null || skin === row.skins[0] ? null : skin;
    result.shot = row.shot == null || shot === String(row.id) ? null : shot;
    result.augment = device ? String(device.id) : null;
    result.skinName = result.skin && byId.get(skin)?.name;
    result.shotName = result.shot && byId.get(shot)?.name;
    result.augmentName = device?.name || null;
    return result;
  };
  const current = { modules: modules.map(part) };
  for (const cat of Object.keys(LOADOUT_PARTS)) current[cat] = part(mounted[cat]);
  return { current, byId, owned, mounted, modules };
}

// Only mounted equipment has server scores. Remember its contributions per account
// so builds can share parts, even across different paints, skins and shot colors.
// The server reports protections as one sum, independent of slot order.
function garagePresetScores(storage, inv, saved, live) {
  const categories = ['WEAPON', 'ARMOR', 'DRONE', 'BAZOOKA', 'modules'];
  const keys = build => categories.map(cat => {
    const parts = cat === 'modules' ? build.modules.filter(Boolean) : [build[cat]].filter(Boolean);
    if (!parts.length) return '';
    const rows = parts.map(part => inv.owned.get(part.base));
    if (rows.some(row => !row)) return null;
    // A new Mk gets a new ID. A micro-upgrade changes only the level.
    return cat + ':' + rows.map(row => `${row.id}/${row.level}`).sort().join(',');
  });
  const storageKey = storage + '-gs';
  let previous, cache;
  try {
    previous = localStorage.getItem(storageKey);
    cache = JSON.parse(previous);
  } catch { /* Scores are optional. Never block saving or equipping a preset. */ }
  if (!cache || typeof cache !== 'object') cache = {};
  const mounted = keys(inv.current);
  const valid = value => Number.isSafeInteger(value) && value >= 0;
  const total = valid(live?.total) && live.total > 0 ? live.total : null;
  if (total && categories.every((cat, i) => valid(live[cat]) && (mounted[i] || !live[cat]))
      && categories.reduce((sum, cat) => sum + live[cat], 0) === live.total) {
    mounted.forEach((key, i) => { if (key) cache[key] = live[categories[i]]; });
  }
  // Keep only scores used by saved presets, dropping obsolete upgrade levels.
  const used = {};
  const scores = saved.map(({ build }) => {
    const parts = keys(build);
    const values = parts.map(key => {
      if (key === '') return 0;
      if (!key || !valid(cache[key])) return null;
      used[key] = cache[key];
      return cache[key];
    });
    // Prefer the overview's exact total even if its breakdown is incomplete.
    if (total && parts.every((key, i) => key !== null && key === mounted[i])) return total;
    return values.includes(null) ? null : values.reduce((sum, value) => sum + value, 0);
  });
  const next = JSON.stringify(used);
  try {
    if (next !== (previous || '{}')) localStorage.setItem(storageKey, next);
  } catch { /* The current view still has its scores. */ }
  return scores;
}

// Resolve and check the whole build before the first change. No buy, upgrade,
// slot unlock or confirmation actions are exposed by the preset bridge.
function garagePlan(inv, build) {
  const steps = [], preview = [];
  const unavailable = name => { throw Error(`${name} is unavailable`); };
  const resolve = (part, cat) => {
    const row = inv.owned.get(part.base);
    if (!row || row.category !== cat) unavailable(part.name);
    return row;
  };
  for (const [cat, label] of Object.entries(LOADOUT_PARTS)) {
    const part = build[cat], old = inv.mounted[cat];
    if (!part) {
      if (cat === 'BAZOOKA' && old) steps.push(['remove', old.item]);
      else if (old || !['BAZOOKA', 'DRONE'].includes(cat)) unavailable(label);
      continue;
    }
    const row = resolve(part, cat);
    if (!row.mounted) {
      if (!row.mountable) unavailable(part.name);
      steps.push(['mount', row.item]);
    }
    if (cat !== 'BAZOOKA') preview.push(row);
    if (cat !== 'WEAPON' && cat !== 'ARMOR') continue;
    // The first skin in the game's picker is the stock skin (owned=false).
    // For default shot colour the game's first option is the turret itself.
    const skin = part.skin || row.skins[0];
    if (skin && skin !== String(row.skin)) {
      const target = inv.byId.get(skin);
      if (target?.category !== 'SKIN' || !row.skins.includes(skin) || (part.skin && !target.owned)) unavailable(part.skinName || 'Skin');
      steps.push(['skin', target.item, row.item], ['reset', row.id]);
    }
    if (cat === 'WEAPON' && (part.shot || row.shot != null)) {
      const target = part.shot ? inv.byId.get(part.shot) : row;
      if (part.shot && (!target?.owned || target.category !== 'SKIN' || !row.shots.includes(part.shot))) unavailable(part.shotName || 'Shot color');
      if (String(target.id) !== String(row.shot)) steps.push(['shot', target.item, row.item]);
    }
    const device = row.devices?.find(d => d.installed);
    if ((device ? String(device.id) : null) !== part.augment) {
      const target = row.devices?.find(d => String(d.id) === part.augment && d.owned);
      if (part.augment && !target) unavailable(part.augmentName || 'Augment');
      if (device) steps.push(['detach', device.device, row.item]);
      if (target) steps.push(['insert', target.device, row.item]);
    }
  }
  // Vacate changed slots first, including swaps in a full set.
  const seen = new Set();
  inv.modules.forEach((row, i) => {
    if (row && String(row.base) !== build.modules[i]?.base) steps.push(['clear', row.item]);
  });
  build.modules.forEach((part, i) => {
    if (!part) return;
    if (i >= inv.modules.length || seen.has(part.base)) unavailable(`Protection slot ${i + 1}`);
    seen.add(part.base);
    const row = resolve(part, LOADOUT_MODULE);
    if (String(inv.modules[i]?.base) !== part.base) steps.push(['protect', row.item, i]);
  });
  return { steps, preview };
}

function readGarageInventory({ preview = false } = {}) {
  const nav = window.__tkNav, store = lobbyStore(), status = nav.garageStatus(store);
  if (!status.loaded || status.waiting) throw Error('Waiting for the garage. Try again in a moment.');
  // On first entry the game fills the device map after marking the garage loaded.
  // An empty map must not be saved or applied as a pair of empty augment slots.
  if (!preview && status.augmentsLoaded === false) throw Error('Augments are still loading. Try again in a moment.');
  const inv = garageInventory(nav.garageItems(store, true), status.slots);
  if (!inv.current.WEAPON || !inv.current.ARMOR || !inv.current.PAINT) throw Error('Equipment is still loading.');
  inv.loadingAugments = status.augmentsLoaded === false;
  return inv;
}

// The store updates optimistically. Wait for the same pending mounts the game
// waits for on Back, then compare the resolved inventory before reporting success.
async function applyGarageBuild(build, active) {
  const store = lobbyStore(), nav = window.__tkNav;
  const plan = garagePlan(readGarageInventory(), build);
  for (const step of plan.steps) {
    if (!active() || store !== lobbyStore()) return;
    if (nav.garageStatus(store).delay > 0) throw Error('Equipment change is on cooldown.');
    store.cas(nav.garageEquip(...step));
  }
  const until = performance.now() + 8000;
  while (active() && store === lobbyStore() && nav.garageStatus(store).waiting) {
    if (performance.now() > until) throw Error('Still waiting for the server. Check your equipment.');
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (active() && garagePlan(readGarageInventory(), build).steps.length) throw Error('Some changes were declined. Check your equipment.');
}
