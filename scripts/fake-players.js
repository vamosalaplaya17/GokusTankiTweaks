/*
 * Made-up players for Tab and the end screen (0.2.25, his wish): `npm run players` / `npm run players -- 12v8` starts the client
 * from source with them, in a battle you're alone in (a private one you made). Also used by the battle tests.
 *
 * Only on your screen: the game's own table component (React) draws its rows from a list; before it draws, copies of your own
 * row (other ids, names, ranks, numbers) are put into that list. The battle itself, the server, the match history and the
 * client's stats never see them. A click on a made-up player's name does nothing (the game would ask the server for
 * a player that doesn't exist). As soon as somebody else is in the battle: the real rows only.
 * Never in an installed client (main.js: not packaged; scripts/ isn't in the build).
 *
 * install() runs in the page, so it uses nothing from outside itself.
 */
function install(alfa, bravo) {
  if (window.__tkFake) return;
  const F = window.__tkFake = { on: true, alfa, bravo, counts: null, gs: null, why: 'no table yet' }; // (counts: { mine, other }, gs: everybody's GS, for the tests)
  const NAMES = ['Rustbucket', 'IronMole', 'x_Turbo_x', 'QuietStorm', 'Patch.Notes', 'ThirdGear', 'a_very_long_tank_name', 'Bob', 'SideArmor', 'NoBrakes', 'Kettle42', 'MudPuddle',
    'LeftTrackOnly', 'OopsMyBad', 'Paperweight', 'SlowLoris', 'Beeblebrox_7', 'TinCan', 'Lagoon', 'DriftKing_99', 'Marmalade', 'OneShot', 'Zugzwang', 'RoadCone', 'PeaShooter', 'Biscuit',
    'Overheated', 'FlagCarrier', 'NotABot', 'Gravel', 'SpareParts', 'Tumbleweed', 'ThePlumber', 'Pixel', 'Moonwalker', 'RearView', 'CampFire', 'Sprocket', 'Dustbin', 'Waffle'];
  const TAGS = [null, 'TST', null, 'MOCK', null, null, 'DEMO', null];
  const fakes = new WeakSet();
  const copy = (o) => Object.assign(Object.create(Object.getPrototypeOf(o)), o);
  /** A row's fields by the names its class gives them in toString ("UserBattleStat(id=" + this.x + ", uid=" ...). */
  const fieldsOf = (row) => {
    const f = {}, re = /[(\s"](\w+)="\s*\+\s*(?:[\w$]+\()?this\.([\w$]+)/g, src = Function.prototype.toString.call(row.toString);
    for (let m; (m = re.exec(src));) f[m[1]] = m[2];
    return f;
  };
  const isRow = (r) => !!r && typeof r === 'object' && /^UserBattleStat(istic)?\(/.test(String(r));
  /** Made-up player number n (0 ...), the same one every time. */
  const make = (me, n) => {
    const f = fieldsOf(me), p = copy(me), id = f.userId || f.id;
    const rnd = (k, max) => ((Math.imul(n * 31 + k * 17 + 7, 2654435761) >>> 8) % 1000) / 1000 * max | 0;
    const put = (name, v) => { if (f[name] && f[name] in p) p[f[name]] = v; };
    const l = copy(me[id]), low = Object.keys(l).find((x) => typeof l[x] === 'number');
    l[low] = (l[low] + 1000 + n) | 0;
    p[id] = l;
    const kills = rnd(1, 40), deaths = rnd(2, 30), k = n % 100, half = NAMES.length / 2; // (n from 100 on: the other team, the list's second half)
    put('uid', NAMES[(k % half) + (n >= 100 ? half : 0)] + (k >= half ? k : ''));
    put('clanTag', TAGS[rnd(3, TAGS.length)]);
    put('rank', 1 + rnd(4, 31));
    put('hasPremium', rnd(5, 3) === 0);
    put('gearScore', F.gs || [9999, 9961, 9001, 8694, 7659, 7034, 5120, 2480][rnd(6, 8)]);
    put('kills', kills); put('deaths', deaths); put('score', kills * 11 + rnd(7, 60));
    put('kd', deaths ? kills / deaths : kills);
    put('crystals', 20 + rnd(8, 900)); put('stars', 0);
    put('isLocalUser', false); put('isClanMate', false);
    put('isFriend', n % 9 === 4); put('friend', n % 9 === 4);
    fakes.add(p);
    return p;
  };
  /** Nobody but you in the battle (else the real rows only)? */
  const alone = () => {
    const nav = window.__tkNav, hud = window.__tkHud;
    for (const st of [hud && hud._store, ...((hud && hud._stores) || [])]) {
      try { const s = st && nav.matchSnap(st); if (s && s.players) return s.players.every((p) => p.me); } catch (e) { /* not that store */ }
    }
    return false;
  };
  /** Which of the game's tables a component is: 'blue' (Tab, your team), 'red' (Tab, the other), 'dm', 'end' or ''. */
  const tableOf = (c) => {
    for (let f = c._reactInternals || c._reactInternalFiber, i = 0; f && i < 12; f = f.return, i++) {
      const p = f.pendingProps || f.memoizedProps, cls = typeof f.type === 'string' && p ? String(p.className || p.class || '') : '';
      const m = /BattleTabStatisticComponentStyle-(blue|red)TeamTableContainer|BattleTabStatisticComponentStyle-(dm)TableContainer|(BattleKillBoardComponentStyle-tableContainer)/.exec(cls);
      if (m) return m[1] || m[2] || 'end';
    }
    return '';
  };
  /** The two teams' sizes, you included. */
  const counts = () => {
    if (F.counts) return F.counts;
    const side = window.__tkTeamSide ? window.__tkTeamSide(true) : 0; // (0 Alfa, 1 Bravo)
    return side === 1 ? { mine: F.bravo, other: F.alfa } : { mine: F.alfa, other: F.bravo };
  };
  /** The other team's relation (the end screen's rows carry it; the game's own value, from the client's colour swap). */
  const otherRel = (rel) => {
    const real = window.__tkTeamSide;
    try { window.__tkTeamSide = () => 0; return window.__tkTeamColor(rel); } finally { window.__tkTeamSide = real; }
  };
  let me = null; // (your row in Tab: the other team's table has none to copy)
  function fill(c) {
    const keys = c.props && c.props.keys, rows = keys && Object.values(keys).find(Array.isArray);
    const where = rows ? tableOf(c) : '';
    if (!where) return;
    const real = rows.filter((r) => !fakes.has(r));
    if (real.some((r) => !isRow(r))) { F.why = 'other rows than expected'; return; }
    const set = (list) => { rows.length = 0; rows.push(...list); };
    if (!F.on || !alone()) { if (real.length !== rows.length) set(real); F.why = F.on ? 'somebody else is in the battle' : 'off'; return; }
    if (where !== 'red') { if (real.length !== 1) { F.why = `${real.length} real rows`; return; } } else if (real.length || !me) { F.why = 'no row of yours yet'; return; }
    const n = counts(), many = (k, from) => Array.from({ length: Math.max(0, k) }, (x, i) => make(where === 'red' ? me : real[0], from + i));
    let list;
    if (where === 'end') {
      const rel = fieldsOf(real[0]).teamRelation, teams = !window.__tkTeamSide || window.__tkTeamSide(true) >= 0; // (-1: a deathmatch)
      const other = rel && teams ? otherRel(real[0][rel]) : null;
      const foes = many(n.other, 100);
      if (other) for (const p of foes) p[rel] = other;
      list = [real[0], ...many(n.mine - 1, 0), ...foes];
    } else {
      if (where !== 'red') me = real[0];
      list = where === 'red' ? many(n.other, 100) : [real[0], ...many((where === 'dm' ? n.mine + n.other : n.mine) - 1, 0)];
      const score = fieldsOf(me).score; // (the game hands Tab's rows over sorted)
      list.sort((a, b) => b[score] - a[score]);
    }
    set(list);
    F.why = '';
  }
  /** The table component: filled before every drawing (found on the first table, then for all of them). */
  const hooked = new WeakSet();
  function hook(table) {
    const key = Object.keys(table).find((x) => x.startsWith('__reactFiber$'));
    for (let f = key && table[key], i = 0; f && i < 12; f = f.return, i++) {
      const c = f.stateNode;
      if (!c || !c.props || !c.props.keys || !c.props.columns || typeof c.forceUpdate !== 'function') continue;
      const proto = Object.getPrototypeOf(c);
      if (hooked.has(proto)) return;
      hooked.add(proto);
      const was = proto.render;
      proto.render = function () {
        try { fill(this); } catch (e) { F.why = String(e); }
        return was.apply(this, arguments);
      };
      F.redraw();
      return;
    }
  }
  const TABLES = '[class*="BattleTabStatisticComponentStyle-"][class*="TableContainer"] table, .BattleKillBoardComponentStyle-tableContainer table';
  F.redraw = () => {
    for (const t of document.querySelectorAll(TABLES)) {
      const key = Object.keys(t).find((x) => x.startsWith('__reactFiber$'));
      for (let f = key && t[key], i = 0; f && i < 12; f = f.return, i++) if (f.stateNode && f.stateNode.props && f.stateNode.props.keys && f.stateNode.props.columns) { f.stateNode.forceUpdate(); break; }
    }
  };
  /** For the tests: your team's and the other's size (you included), answers '' once they're drawn (React draws a moment later). */
  F.set = (mine, other) => { F.on = true; F.counts = { mine, other }; F.why = 'not drawn'; F.redraw(); return new Promise((r) => setTimeout(() => r(F.why), 50)); };
  F.off = () => { F.on = false; F.redraw(); };
  const look = () => { const t = document.querySelector(TABLES); if (t) hook(t); };
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
  look();
  // (a made-up player's name: no menu, the game would ask the server about a player that doesn't exist)
  for (const ev of ['click', 'contextmenu', 'mousedown', 'pointerdown']) window.addEventListener(ev, (e) => {
    const td = e.target && e.target.closest && e.target.closest('td');
    if (F.why || !td || !td.closest(TABLES) || !NAMES.some((n) => td.textContent.includes(n))) return;
    e.stopImmediatePropagation(); e.preventDefault();
  }, true);
}
/** What stands after --players: "12v8" / "12 v 8" -> [12, 8] (Alfa, Bravo), "12" -> both, nothing -> 10 v 10; 1 to 50 each. */
function sizes(args) {
  const m = /^\D*(\d+)\D*(\d+)?/.exec(args.slice(args.indexOf('--players') + 1).join(' ')) || [];
  const fit = (v) => Math.min(Math.max(+v, 1), 50);
  return m[1] ? [fit(m[1]), fit(m[2] || m[1])] : [10, 10];
}
module.exports = { install, sizes, code: (args) => `(${install})(${sizes(args).join(', ')})` };
