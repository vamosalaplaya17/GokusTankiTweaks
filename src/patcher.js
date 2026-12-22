'use strict';

/*
 * The game's core internal names, kept stable across game updates (2026-12-03, his wish: "more robust against game
 * updates"; the update of 2026-11-27 renamed the store's state field faq_1 -> bas_1 and broke 26 patches at once).
 *
 * The patches (patcher.js), the code they inject and the page script (preload.js) were written against these names. A
 * game update renames them now and then (Kotlin/JS gives every member one short name across the whole script). Before
 * patching, each one is found again in the new script by something that doesn't change (a class's toString text, how it
 * is used); if the update renamed it, the new name is renamed back to the known one everywhere in the script. That is the
 * same program (one member, one name, consistently), only in the names the patches know.
 *
 * Only done when it's safe: the known name must not occur in the new script at all (else it means something else there),
 * and the new name must be found unambiguously. Anything found missing or unsure is reported, never guessed.
 */
// the name the patches use -> what it is
const CORE = {
  bas_1: 'store state',
  cas: 'store dispatch',
  was: 'store getter',
  lau_1: 'component state',
  k3_1: 'enum ordinal',
  far: 'component render',
  v12s: 'HUD anchor (element, x, y)',
  // (update #850, 2026-12-04: these renamed too and took 17 patches with them; found again the same way since)
  oaq: 'element builder: add a child',
  uaq: 'element builder: add a component',
  paq: 'element builder: add a text',
  m9m: 'element builder: build',
  xaq: 'element builder: set props',
  waq: 'element builder: props',
  iav: 'text getter',
  jav: 'text getter (2nd)',
  fav: 'component unmount',
  nz6: 'component start',
  b4q: 'HUD element layout',
};

const DN = '[\\w$]+';
const desc = (s) => s.replace(/\$/g, '\\$');
/** Counts of a regex's first group over the whole code, most first. */
function tally(code, re) {
  const m = new Map();
  for (const x of code.matchAll(re)) m.set(x[1], (m.get(x[1]) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
}
/** The clear winner of a tally: at least `min` uses and twice the runner-up's; else null. */
function winner(list, min = 20) {
  if (!list.length || list[0][1] < min) return null;
  if (list[1] && list[1][1] * 2 > list[0][1]) return null;
  return list[0][0];
}
/** A class's own name by its toString text ("GoTo(screen=" ...). */
function classOf(code, text) {
  const m = [...code.matchAll(new RegExp(`\\((${DN})\\)\\.toString=function\\(\\)\\{return"${text.replace(/[()[\]]/g, '\\$&')}`, 'g'))];
  return m.length === 1 ? m[0][1] : null;
}

/** Each core name as it is in this script (null: not found for sure). */
function findCore(code) {
  const out = {};
  // dispatch: the method the GoTo action is handed to ("x.cas(new GoTo(...))")
  const goTo = classOf(code, 'GoTo(screen=');
  out.cas = goTo ? winner(tally(code, new RegExp(`\\.(${DN})\\(new ${desc(goTo)}\\(`, 'g')), 5) : null;
  // state: the field the screen state hangs on ("x.bas_1.<screen>.<current>"), current = Screen's "current" field
  const cur = /"Screen\(current="\+[\w$]+\(this\.([\w$]+)\)/.exec(code);
  out.bas_1 = cur ? winner(tally(code, new RegExp(`\\.(${DN})\\.${DN}\\.${desc(cur[1])}(?![\\w$])`, 'g')), 10) : null;
  // store getter: the method that gives the store ("x.was().bas_1.")
  out.was = out.bas_1 ? winner(tally(code, new RegExp(`\\.(${DN})\\(\\)\\.${desc(out.bas_1)}\\.`, 'g'))) : null;
  // render: the one-argument method components define that reads their props
  out.far = winner(tally(code, /\)\.([a-z][a-z0-9]{1,7})=function\(t\)\{[^}]{0,40}this\.props\./g), 20);
  // component state: set in the store-connected component's constructor, right after its "onChange" listener is handed
  // to the store ("...callableName="onChange",i),this.was()),this.was().das(this.kau_1),this.lau_1={}}")
  const cs = out.was ? tally(code, new RegExp(`callableName="onChange",${DN}\\),this\\.${desc(out.was)}\\(\\)\\),this\\.${desc(out.was)}\\(\\)\\.${DN}\\(this\\.${DN}\\),this\\.(${DN})=\\{\\}\\}`, 'g')) : [];
  out.lau_1 = cs.length === 1 ? cs[0][0] : null;
  // enum ordinal: Kotlin's enum base sets name and number ("function ki(t,n){this.j3_1=t,this.k3_1=n}"); of the fields
  // the game switches on most ("switch(x.k3_1){case 0:"), the first one set like that (coroutines' step counters switch
  // a lot too)
  const sw = tally(code, /switch\([\w$.]*?\.([\w$]+)\)\{case 0:/g).filter(([n, k]) => /_\d+$/.test(n) && k >= 50);
  const en = sw.find(([n]) => new RegExp(`function ${DN}\\(t,n\\)\\{this\\.${DN}=t,this\\.${desc(n)}=n\\}`).test(code));
  out.k3_1 = en ? en[0] : null;
  // HUD anchor: where a HUD element is pinned ("x.v12s=function(t,n,i){var r=this.e11o(t);return new DB(r,n,i)}"; the
  // layout patches write it: radar, score, fund, overdrive, effects)
  const an = [...code.matchAll(new RegExp(`\\.(${DN})=function\\(t,n,i\\)\\{var r=this\\.${DN}\\(t\\);return new ${DN}\\(r,n,i\\)\\}`, 'g'))];
  out.v12s = an.length === 1 ? an[0][1] : null;
  // the element builder (every screen of the game is built with it): uaq(type, props fn) = this.<add>(<wrap>(t),n),
  // next to it paq(text) = this.oaq(t)
  const b = [...code.matchAll(new RegExp(`\\.(${DN})=function\\(t,n\\)\\{this\\.${DN}\\(${DN}\\(t\\),n\\)\\},${DN}\\(${DN}\\)\\.(${DN})=function\\(t\\)\\{this\\.(${DN})\\(t\\)\\}`, 'g'))];
  if (b.length === 1) [, out.uaq, out.paq, out.oaq] = b[0];
  // build: what a child builder is turned into before it's added ("x.oaq(y.m9m())", thousands of times)
  out.m9m = out.oaq ? winner(tally(code, new RegExp(`\\.${desc(out.oaq)}\\(${DN}\\.(${DN})\\(\\)\\)`, 'g')), 100) : null;
  // set props: xaq(fn) = fn(this.waq())
  const x = [...code.matchAll(new RegExp(`\\.(${DN})=function\\(t\\)\\{t\\(this\\.(${DN})\\(\\)\\)\\}`, 'g'))];
  if (x.length === 1) [, out.xaq, out.waq] = x[0];
  // text getters: three members set side by side at the end of a module's interface ("X(Nt).iav=ot,X(Nt).jav=_t,
  // X(Nt).kav=at,l=new Mt,t.$_$=t.$_$||{}"); of the matches, the one whose first member is used most
  const tg = [...code.matchAll(new RegExp(`\\(${DN}\\)\\.(${DN})=${DN},${DN}\\(${DN}\\)\\.(${DN})=${DN},${DN}\\(${DN}\\)\\.${DN}=${DN},${DN}=new ${DN},t\\.\\$_\\$=t\\.\\$_\\$\\|\\|\\{\\}`, 'g'))]
    .map((m) => ({ a: m[1], b: m[2], n: (code.match(new RegExp(`\\.${desc(m[1])}\\(`, 'g')) || []).length }))
    .sort((p, q) => q.n - p.n);
  if (tg.length && tg[0].n >= 100 && (!tg[1] || tg[1].n * 4 < tg[0].n)) { out.iav = tg[0].a; out.jav = tg[0].b; }
  // unmount: what componentWillUnmount calls
  out.fav = winner(tally(code, new RegExp(`\\.componentWillUnmount=function\\(\\)\\{return this\\.(${DN})\\(\\)\\}`, 'g')), 10);
  // component start: run inside try by the component's start (".mz6=function(){try{this.nz6()}catch")
  const st = [...new Set([...code.matchAll(new RegExp(`\\.${DN}=function\\(\\)\\{try\\{this\\.(${DN})\\(\\)\\}catch`, 'g'))].map((m) => m[1]))].filter((n) => !/_\d+$/.test(n));
  out.nz6 = st.length === 1 ? st[0] : null;
  // HUD element layout: empty in the element base class, between f4q(t,n){this.x.y(t,this,n)} and g4q(t,n,i){var r,e,u,s,<2 locals, any order>=this.z()?n:i;
  const hl = [...code.matchAll(new RegExp(`\\.${DN}=function\\(t,n\\)\\{this\\.${DN}\\.${DN}\\(t,this,n\\)\\},${DN}\\(${DN}\\)\\.(${DN})=function\\(t,n\\)\\{\\},${DN}\\(${DN}\\)\\.${DN}=function\\(t,n,i\\)\\{var r,e,u,s,${DN},${DN}=this\\.${DN}\\(\\)\\?n:i;`, 'g'))];
  out.b4q = hl.length === 1 ? hl[0][1] : null;
  return out;
}

/**
 * The script in the known names. Returns { code, renamed: [[known, now]], unsure: [known] }: renamed = renamed back,
 * unsure = not found for sure (left as it is; the patches that need it will tell by not matching).
 */
function toDialect(code) {
  const found = findCore(code);
  const renamed = [], unsure = [];
  const map = new Map(); // name in this script -> name after (all applied in one pass: swaps work too)
  const nows = new Set(Object.values(found).filter(Boolean));
  for (const known of Object.keys(CORE)) {
    const now = found[known];
    if (!now) { unsure.push(known); continue; }
    if (now === known) continue;
    // (the known name taken by another member in this script (update #850: bas_1 and far went to small unrelated
    // members): that member moves aside to "<known>$tk" first, or renaming would merge two members. Only when it's used
    // with a dot alone (an object key "known:" wouldn't follow) and the spare name is free)
    if (new RegExp(`\\.${desc(known)}(?![\\w$])`).test(code) && !nows.has(known)) {
      const spare = `${known}$tk`;
      if (new RegExp(`[{,]${desc(known)}:`).test(code) || code.includes(`.${spare}`)) { unsure.push(known); continue; }
      map.set(known, spare);
    }
    map.set(now, known);
    renamed.push([known, now]);
  }
  if (map.size) {
    const re = new RegExp(`(?<=\\.)(${[...map.keys()].map(desc).join('|')})(?![\\w$])`, 'g');
    code = code.replace(re, (n) => map.get(n));
  }
  return { code, renamed, unsure };
}


/**
 * Patches for the game's own script (main.<hash>.js).
 *
 * The game draws the radar, supplies and most of the HUD onto a canvas, so
 * CSS can't reach them. Instead we change a few numbers in the game code as
 * it loads. Every patch:
 *   - finds its spot by numbers/structure, not by the scrambled names
 *     (those change with every game update),
 *   - must match EXACTLY once, otherwise it is skipped and reported,
 *   - replaces fixed numbers with a call into window.__tkHud (set up by
 *     preload.js), falling back to the original number if that is missing.
 *
 * Nothing here changes gameplay: only where/how big HUD pieces are drawn.
 */

// `(window.__tkHud ? window.__tkHud.radar(mode, key, def) : def)`
function radarValue(mode, key, def) {
  return `(window.__tkHud?window.__tkHud.radar(${JSON.stringify(mode)},${JSON.stringify(key)},${def}):${def})`;
}

// Wraps an object so preload can hook it: `(window.__tkHud ? __tkHud.fn(obj) : obj)`
function wrap(fn, expr) {
  return `(function(o){return window.__tkHud?window.__tkHud.${fn}(o):o})(${expr})`;
}

/*
 * A canvas HUD element of the game, by the name its getter reports (function <G>(t){var n=t.<f>;if(null!=n)return n;
 * <err>("<name>")}), wrapped with window.__tkHud.hookVisible(obj, <visible setter>, id) where its component creates it:
 * this.<f>=<expression>,<hud>(this[.xz7()]).<add>(<G>(this)). The visible setter: the one method its handlers call as
 * return <G>(t).<m>(n.<...>),.. that the element's class doesn't define itself (inherited from the HUD element base;
 * the others, opacity / size / adding lines, are its own). Used by aimDot and battleLog (0.2.8 / 0.2.9).
 */
function hookHudElement(code, name, id) {
  const N = '[\\w$]+';
  const esc = (s) => s.replace(/\$/g, '\\$');
  if (code.includes(`,${JSON.stringify(id)})`)) return { matches: 0 };
  const get = [...code.matchAll(new RegExp(`function (${N})\\(t\\)\\{var n=t\\.(${N});if\\(null!=n\\)return n;${N}\\("${name}"\\)\\}`, 'g'))];
  if (get.length !== 1) return { matches: get.length };
  const [, G, F] = get[0];
  const sets = [];
  for (const m of code.matchAll(new RegExp(`this\\.${esc(F)}=`, 'g'))) {
    const at = m.index + m[0].length;
    // (the world getter (xz7, ezf since update #850) as any name)
    const add = new RegExp(`^([\\s\\S]{1,1100}?),${N}\\(this(?:\\.${N}\\(\\))?\\)\\.${N}\\(${esc(G)}\\(this\\)\\)`).exec(code.slice(at, at + 1200));
    if (add) sets.push({ at, expr: add[1] });
  }
  if (sets.length !== 1) return { matches: sets.length };
  const [{ at, expr }] = sets;
  const C = (/^(?:\([\w$]+\(\),)?new ([\w$]+)\(/.exec(expr) || [])[1];
  if (!C) return { matches: 0 };
  const calls = [...new Set([...code.matchAll(new RegExp(`return ${esc(G)}\\(t\\)\\.(${N})\\(n\\.[\\w$.]+\\),${N}\\}`, 'g'))].map((m) => m[1]))];
  const vis = calls.filter((m) => !new RegExp(`${N}\\(${esc(C)}\\)\\.${esc(m)}=function`).test(code));
  if (vis.length !== 1) return { matches: 0 };
  // (its own brackets: a comma expression is ONE argument)
  const text = `(function(o){return window.__tkHud&&window.__tkHud.hookVisible?window.__tkHud.hookVisible(o,${JSON.stringify(vis[0])},${JSON.stringify(id)}):o})(${expr})`;
  return { matches: 1, code: code.slice(0, at) + text + code.slice(at + expr.length) };
}

/**
 * The emote button's class (update #850): the supplies builder makes it as
 * new <cls>(<pos>,<icon>(),<bg>(),t,22,<colour>,16,<key text>,<label bg>()). null when not found (older scripts).
 */
function emoteButtonClass(code) {
  const N = '[\\w$]+';
  const m = [...code.matchAll(new RegExp(`return new (${N})\\(${N},${N}\\(\\),${N}\\(\\),t,22,${N},16,${N},${N}\\(\\)\\)\\}`, 'g'))];
  return m.length === 1 ? m[0][1] : null;
}

// Filled in by `prepare` steps below (names differ in every game build).
let rebuildVia = null;   // the game's "recompute HUD type and rebuild" function
let layoutField = null;  // BattleSettings field for "centered interface"

const PATCHES = [
  {
    id: 'startError',
    label: 'Wait for input on the connection error screen',
    // The start prompt and fatal error share a component. On an error the
    // automatic start handler reloads the page. Leave manual input alone.
    find: /this\.props\.runLoader\|\|\(1==window\.skipEntranceAnyKey\|\|/g,
    replace: 'this.props.runLoader||null!=this.props.error||(1==window.skipEntranceAnyKey||',
  },
  {
    id: 'radarCentered',
    label: 'Radar position/size (centered interface)',
    // Game: anchor bottom-center, offset (300, -20), size 120x120
    find: /new ([\w$]+)\(300,-20\),new ([\w$]+)\(120,120\)/g,
    replace: (m, Pos, Size) =>
      `new ${Pos}(${radarValue('centered', 'x', 300)},${radarValue('centered', 'y', -20)}),` +
      `new ${Size}(${radarValue('centered', 'size', 120)},${radarValue('centered', 'size', 120)})`,
  },
  {
    id: 'radarNormal',
    label: 'Radar position/size (normal interface)',
    // Game: anchor top-left, offset (24, 100), size 150x150
    find: /new ([\w$]+)\(24,100\),new ([\w$]+)\(150,150\)/g,
    replace: (m, Pos, Size) =>
      `new ${Pos}(${radarValue('normal', 'x', 24)},${radarValue('normal', 'y', 100)}),` +
      `new ${Size}(${radarValue('normal', 'size', 150)},${radarValue('normal', 'size', 150)})`,
  },
  {
    id: 'supplies',
    label: 'Supplies (hide)',
    // Game: three anchors for the supply bar: bottom-left (0,1),
    // bottom-right (1,1) and bottom-center (.5,1) for the centered interface.
    find: /new ([\w$]+)\(([\w$]+),0,1\),(this\.[\w$]+)=new \1\(([\w$]+),1,1\),(this\.[\w$]+)=new \1\(([\w$]+),\.5,1\)/g,
    replace: (m, Cls, k1, f2, k2, f3, k3) =>
      `${wrap('supplyAnchor', `new ${Cls}(${k1},0,1)`)},` +
      `${f2}=${wrap('supplyAnchor', `new ${Cls}(${k2},1,1)`)},` +
      `${f3}=${wrap('supplyAnchor', `new ${Cls}(${k3},.5,1)`)}`,
  },
  {
    id: 'hudRebuild',
    label: 'Live HUD updates',
    // The game's own "build the battle HUD" function (it logs "HUD create …").
    // The game calls it itself mid-battle, e.g. when you switch the centered
    // interface on/off. We keep a handle so edits show immediately. If found,
    // we use the game's "work out the HUD type, then rebuild" function, so a
    // preset switch (normal <-> centered) also applies immediately.
    prepare(code) {
      const re = /function ([\w$]+)\(([\w$]+),([\w$]+)\)\{(?=var [\w$]+;switch\([\w$]+\("HUD create "\+\3\.toString\(\))/g;
      const m = /function ([\w$]+)\(([\w$]+),([\w$]+)\)\{(?=var [\w$]+;switch\([\w$]+\("HUD create "\+\3\.toString\(\))/.exec(code);
      rebuildVia = null;
      if (m) {
        const dut = m[1].replace(/\$/g, '\\$');
        const g = new RegExp(`function ([\\w$]+)\\(t\\)\\{var n=[^{}]{0,120}?\\.[\\w$]+\\(i,r\\);t\\.[\\w$]+=e;var u=e;null!=t\\.[\\w$]+&&${dut}\\(t,u\\)\\}`).exec(code);
        if (g) rebuildVia = g[1];
      }
      return re;
    },
    replace: (m, fn, a, b) =>
      `function ${fn}(${a},${b}){try{window.__tkHud&&window.__tkHud.onHudCreate(function(){${rebuildVia ? `${rebuildVia}(${a})` : `${fn}(${a},${b})`}})}catch(e){}`,
  },
  {
    id: 'layoutLock',
    label: 'Custom interface: normal/centered choice',
    // BattleSettings.isCenteredLayout – the game's "Battle interface in the
    // center of the screen" option. Wrapped where it's created, so the custom
    // interface's preset can decide it while it's switched on.
    prepare(code) {
      const f = /return"BattleSettings\(.{0,400}?isCenteredLayout="\+this\.([\w$]+)\+/.exec(code);
      if (!f) return null;
      layoutField = f[1];
      return new RegExp(`this\\.${f[1].replace(/\$/g, '\\$')}=([\\w$]+)(?=,this\\.)`, 'g');
    },
    replace: (m, v) =>
      `(window.__tkHud?window.__tkHud.centeredSetting(this,${JSON.stringify(layoutField)},${v}):this.${layoutField}=${v})`,
  },
  {
    id: 'uiScale',
    label: 'UI scale reading (for the editor)',
    // The game's console command "setUIScale" tells us the scale setter's
    // name; we hook that setter to learn the current HUD scale.
    prepare(code) {
      const m = /([\w$]+)\.([\w$]+)\(n\),t\.[\w$]+\("New UI scale: "\+\1\.[\w$]+\(\)\)/.exec(code);
      if (!m) return null;
      const setter = m[2].replace(/\$/g, '\\$');
      return new RegExp(`\\.${setter}=function\\(([\\w$]+)\\)\\{`, 'g');
    },
    replace: (m, arg) =>
      `${m}try{window.__tkHud&&window.__tkHud.onScale(${arg})}catch(e){}`,
  },
];

// ------------------------------------------------- visibility patches (0.1.4)
//
// For HUD objects that are simply shown or hidden (own HP/reload bar, the
// nickname and HP bar above other tanks) we don't change any numbers: we wrap
// the object right after the game creates it, so preload.js can keep it hidden
// while your toggle is off. It can only ever hide – never show something the
// game itself hides (e.g. enemy HP bars stay hidden).

/** Name of the game's "set visible" method, read from the code that shows
 *  the HP bar above a tank. */
function visibilityMethod(code) {
  const f = /return"UserTitleBarConfiguration\(showHealthBar="\+this\.([\w$]+)\+/.exec(code);
  if (!f) return null;
  const m = new RegExp(`null==([\\w$]+)\\|\\|\\1\\.([\\w$]+)\\([\\w$]+\\.[\\w$]+\\.${f[1].replace(/\$/g, '\\$')}\\)`).exec(code);
  return m ? m[2] : null;
}

const hookVisible = (expr, method, id) =>
  `(function(o){return window.__tkHud?window.__tkHud.hookVisible(o,${JSON.stringify(method)},${JSON.stringify(id)}):o})(${expr})`;

/** Replaces exactly one match of `re` inside code[from, to). Returns null if not exactly one. */
function replaceOnceIn(code, from, to, re, fn) {
  if (from < 0 || to <= from) return null;
  const part = code.slice(from, to);
  const all = part.match(new RegExp(re.source, 'g')) || [];
  if (all.length !== 1) return { matches: all.length };
  return { matches: 1, code: code.slice(0, from) + part.replace(re, fn) + code.slice(to) };
}

/** The HUD is hidden with its key (V): asked where the game shows something that's drawn over the battle. */
const HUD_OFF = '(window.__tkHud&&window.__tkHud.titlesOff())';
const visEsc = (s) => s.replace(/\$/g, '\\$');

const VISIBILITY_PATCHES = [
  {
    id: 'ownBars',
    label: 'Own HP & reload bar (hide)',
    // Two progress bars with a bottom-center (normal) and an on-tank (centered) layout.
    apply(code, vis) {
      const a = replaceOnceIn(code, 0, code.length,
        /(=)(new [\w$]+\([\w$]+\.[\w$]+\(\),[\w$]+\.[\w$]+\(\),function\(t\)\{var n=t\.[\w$]+;if\(null!=n\)return n;[\w$]+\("progressBarMaterial"\)\}\(t\),[\w$]+\(\)\))/,
        (m, eq, expr) => eq + hookVisible(expr, vis, 'ownBars'));
      if (!a.code) return { matches: a.matches };
      const b = replaceOnceIn(a.code, 0, a.code.length,
        /(\.[\w$]+\(\),([\w$]+)=([\w$]+)\.[\w$]+\(\),([\w$]+)=\3\.[\w$]+\(\),[\w$]+\.[\w$]+=)(new [\w$]+\(\2,\4,[\w$]+,[\w$]+\(\)\))/,
        (m, pre, e, i, u, expr) => pre + hookVisible(expr, vis, 'ownBars'));
      if (!b.code) return { matches: b.matches };
      return { matches: 1, code: b.code };
    },
  },
  {
    id: 'titleNames',
    label: 'Nicknames above tanks (hide)',
    // The label (rank icon, clan, name) built in the title's "configure" handler.
    apply(code, vis) {
      const end = code.indexOf('callableName="configure",');
      return replaceOnceIn(code, end - 800, end,
        /=(new [\w$]+\([\w$]+\(n\),(?:[\w$]+,)?[\w$]+\(\)\))/,
        (m, expr) => '=' + hookVisible(expr, vis, 'titleNames'));
    },
  },
  {
    id: 'titleHp',
    label: 'Teammates\' HP bars (hide)',
    // The HP bar built in the title's "configureBars" handler (not the weapon bar).
    apply(code, vis) {
      const end = code.indexOf('callableName="configureBars"');
      const start = code.lastIndexOf('callableName="configure",', end);
      return replaceOnceIn(code, start, end,
        /(new [\w$]+\([\w$]+\(\),[\w$]+\(\),r\))(;return u\.)/,
        (m, expr, rest) => hookVisible(expr, vis, 'titleHp') + rest);
    },
  },
  {
    id: 'titleAll',
    label: 'Everything above other tanks (hide HUD key)',
    // The whole of it (name, bars, effect icons), shown anew every frame: this.<all>.<show>(this.<seen>>0&&function(t){var n=t.<all>.<place>;.. With the HUD hidden: not.
    apply(code, vis) {
      const W = '[\\w$]+';
      return replaceOnceIn(code, 0, code.length, new RegExp(`(this\\.(${W})\\.${vis.replace(/\$/g, '\\$')}\\()(this\\.${W}>0&&function\\(t\\)\\{var n=t\\.\\2\\.${W};t\\.${W}\\(n\\),)`),
        (m, head, all, rest) => `${head}!${HUD_OFF}&&${rest}`);
    },
  },
  // The rest that's drawn over the battle, each where the game shows it anew every frame: with the HUD hidden it isn't shown, its time runs on.
  {
    id: 'hideNumbers',
    label: 'Damage and healing numbers (hide HUD key)',
    // <cls>.<frame>=function(t,n,i){<text>(this).<show>(!0),n.<project>(this.<at>,
    apply(code, vis) {
      const W = '[\\w$]+';
      return replaceOnceIn(code, 0, code.length, new RegExp(`(=function\\(t,n,i\\)\\{${W}\\(this\\)\\.${visEsc(vis)}\\()!0(\\),n\\.${W}\\(this\\.${W},)`),
        (m, head, rest) => `${head}!${HUD_OFF}${rest}`);
    },
  },
  {
    id: 'hideStatus',
    label: 'Status texts above tanks (hide HUD key)',
    // ..yx("positionProvider")}(this).<get>(<a>),<text>(this).<show>(n.<project>(<a>,<b>)),
    apply(code, vis) {
      const W = '[\\w$]+';
      return replaceOnceIn(code, 0, code.length,
        new RegExp(`("positionProvider"\\)\\}\\(this\\)\\.${W}\\(${W}\\(\\)\\.${W}\\),${W}\\(this\\)\\.${visEsc(vis)}\\()(n\\.${W}\\()`),
        (m, head, rest) => `${head}!${HUD_OFF}&&${rest}`);
    },
  },
  {
    id: 'hideEmotes',
    label: 'Emotes above tanks (hide HUD key)',
    // <cls>.<place>=function(t,n,i,r){if(this.<pic>.<shown>()!==r&&this.<pic>.<show>(r),!r)return ..
    apply(code, vis) {
      const W = '[\\w$]+';
      return replaceOnceIn(code, 0, code.length,
        new RegExp(`(=function\\(t,n,i,r\\)\\{)(if\\(this\\.(${W})\\.${W}\\(\\)!==r&&this\\.\\3\\.${visEsc(vis)}\\(r\\),!r\\)return )`),
        (m, head, rest) => `${head}r=r&&!${HUD_OFF};${rest}`);
    },
  },
  {
    id: 'hidePointers',
    label: 'Arrows to the tanks that hit you (hide HUD key)',
    // ..<place>(this,a),<size>(this,a),a.<mesh>.<show>(!0)}},<cls>.toString=function(){return"TankPointer(mesh="
    apply(code, vis) {
      const W = '[\\w$]+';
      return replaceOnceIn(code, 0, code.length,
        new RegExp(`(\\(this,(${W})\\),\\2\\.${W}\\.${visEsc(vis)}\\()!0(\\)\\}\\},${W}\\(${W}\\)\\.toString=function\\(\\)\\{return"TankPointer\\(mesh=")`),
        (m, head, a, rest) => `${head}!${HUD_OFF}${rest}`);
    },
  },
  {
    id: 'hidePoints',
    label: 'Letters above the control points (hide HUD key)',
    // The letter's material, set for each picture drawn: ..,<o>=s<this.<min>?this.<min>/s:1;..,<set>(r.<alpha>,e,i.<alpha>())}: not seen through instead of not shown (its visibility is an event's).
    // (<o>: the minifier's local, "o" until the update of 2026-12-18, "_" since)
    apply(code) {
      const W = '[\\w$]+';
      return replaceOnceIn(code, 0, code.length,
        new RegExp(`(,${W}=s<this\\.(${W})\\?this\\.\\2/s:1;[^{}]{0,400},${W}\\(r\\.${W},e,)(i\\.${W}\\(\\))(\\)\\})`),
        (m, head, min, alpha, rest) => `${head}${HUD_OFF}?0:${alpha}${rest}`);
    },
  },
  {
    id: 'hideOverlay',
    label: 'Flag markers and the game\'s other signs (hide HUD key)',
    // The layer all 2D parts are in ("GameMode" entity): this.<layer>=new <Group>,this.<lock>=new <Lock>(1,(t=this,function(n){return n?t.<world>().<remove>(t.<layer>):t.<world>().<add>(t.<layer>),
    apply(code, vis) {
      const W = '[\\w$]+';
      return replaceOnceIn(code, 0, code.length,
        new RegExp(`(this\\.(${W})=)(new ${W})(,this\\.${W}=new ${W}\\(1,\\(t=this,function\\(n\\)\\{return n\\?t\\.(${W})\\(\\)\\.${W}\\(t\\.\\2\\):t\\.\\5\\(\\)\\.${W}\\(t\\.\\2\\),)`),
        (m, head, layer, made, rest) => `${head}${hookVisible(made, vis, 'overlay')}${rest}`);
    },
  },
  {
    id: 'hideReticle',
    label: 'Shaft\'s reticle (hide HUD key)',
    // both reticles' size, each frame: <size>(<outer>(t),l,l);var v=.17*l; (drawn with no size)
    apply(code) {
      const W = '[\\w$]+', at = code.indexOf('"shaft reticle"');
      return replaceOnceIn(code, at, at < 0 ? at : at + 4000, new RegExp(`(?<!=0\\);|[\\w$])(${W}\\(${W}\\(t\\),(${W}),\\2\\);var ${W}=\\.\\d+\\*\\2;)`),
        (m, all, l) => `${HUD_OFF}&&(${l}=0);${all}`);
    },
  },
];

// ------------------------------------------------- team score panel (0.1.7)
//
// The team score at the top (flags/points of both teams and the number in the
// middle) is one panel. Each game mode has its own component that creates the
// panel's anchor (top center) once; we wrap that anchor so preload.js can move
// it and give the panel its own size factor. A hook in the panel's layout
// method lets the editor read the panel's real position and size.

/** Names the game uses in its layout math: the layout method, the UI-scale
 *  field, and x / y / width / height getters and setters. */
function layoutNames(code) {
  const m = /\.([\w$]+)=function\(t,n,i\)\{i\.([\w$]+)\(\(1-this\.([\w$]+)\)\*t\.([\w$]+)\(\)\*n\.[\w$]+\+this\.\3\*n\.([\w$]+)\(\)\),i\.([\w$]+)\(\(1-this\.\3\)\*t\.([\w$]+)\(\)\*n\.[\w$]+\+this\.\3\*n\.([\w$]+)\(\)\)/.exec(code);
  if (!m) return null;
  const names = { layout: m[1], setX: m[2], scale: m[3], w: m[4], x: m[5], setY: m[6], h: m[7], y: m[8] };
  // width/height setters (end of the same method)
  const tail = new RegExp(`i\\.([\\w$]+)\\(this\\.${m[3].replace(/\$/g, '\\$')}\\*n\\.${m[4].replace(/\$/g, '\\$')}\\(\\)\\),i\\.([\\w$]+)\\(this\\.${m[3].replace(/\$/g, '\\$')}\\*n\\.${m[7].replace(/\$/g, '\\$')}\\(\\)\\)`).exec(code.slice(m.index, m.index + 600));
  // the method every element uses to get its on-screen rectangle: X(view,out){this.<scaling>.<layout>(view,this,out)}
  const place = new RegExp(`\\.([\\w$]+)=function\\(t,n\\)\\{this\\.([\\w$]+)\\.${m[1].replace(/\$/g, '\\$')}\\(t,this,n\\)\\}`).exec(code);
  if (!tail || !place) return null;
  return { ...names, setW: tail[1], setH: tail[2], place: place[1], sc: place[2] };
}

const SCORE_PATCHES = [
  {
    id: 'chatHistory',
    label: 'Chat history position (follows the chat box)',
    // The in-battle chat lines are drawn on the canvas by their own element,
    // which sets its scaling/anchor in its constructor: _I(this,u,0,1).
    // We wrap that scaling object so the lines can be shifted per frame.
    apply(code, names) {
      // (update #850 sets fields in between: "...;this.q1gv_1=3,this.r1gv_1=.65,RI(this,u,0,1)")
      const re = /(case 0:case 1:var ([\w$]+)=[\w$]+\([\w$]+\(\)\)\.[\w$]+\([\w$]+\);(?:this\.[\w$]+=[^,;()]+,)*)([\w$]+)\(this,\2,0,1\)/g;
      const found = [...code.matchAll(re)];
      if (found.length !== 1) return { matches: found.length };
      const m = found[0];
      const N = JSON.stringify(names);
      const rep = `${m[1]}${m[3]}(this,(window.__tkHud?window.__tkHud.scalingHook(${m[2]},"chatHistory",${N},this):${m[2]}),0,1)`;
      return { matches: 1, code: code.slice(0, m.index) + rep + code.slice(m.index + m[0].length) };
    },
  },
  {
    id: 'chatEmotes',
    label: 'Chat emotes move with the chat history',
    // (update #850) An emote line's picture is drawn apart from the text, from the element's own default spot
    // (its x and .65 of the height), not from the rectangle chatHistory shifts: the client's shift is added to it.
    // for(var u=<rect>.<h>/t.<el>.<h>(),s=24*u,o=t.<el>.<x>()-s,_=t.<el>.<f>*i.<view>.<h>()+t.<el>.<f>*u,...
    apply(code) {
      const re = /(for\(var ([\w$]+)=[\w$]+\(\)\.[\w$]+\.[\w$]+\/([\w$]+\.[\w$]+)\.[\w$]+\(\),([\w$]+)=24\*\2,[\w$]+=\3\.[\w$]+\(\)-\4)(,[\w$]+=\3\.[\w$]+\*[\w$]+\.[\w$]+\.[\w$]+\(\)\+\3\.[\w$]+\*\2)(,)/g;
      const found = [...code.matchAll(re)];
      if (found.length !== 1) return { matches: found.length };
      const m = found[0];
      const H = '(window.__tkHud?window.__tkHud.emoteShift';
      // (y: also the unit u, the client centres the picture on its line: hud.emoteShift)
      const rep = `${m[1]}+${H}(0):0)${m[5]}+${H}(1,${m[2]}):0)${m[6]}`;
      return { matches: 1, code: code.slice(0, m.index) + rep + code.slice(m.index + m[0].length) };
    },
  },
  {
    id: 'radarAnchor',
    label: 'Radar keeps its place when the window size changes',
    // Wrap the radar's anchor (like the score's) so the client can shift it
    // per frame. Runs after the radar position patches.
    apply(code, names) {
      const re = /([\w$]+\([\w$]+\(\)\)\.v12s\([\w$]+,(?:\.5,1|0,0)\))(;[\w$]+=new [\w$]+\([\w$]+,new [\w$]+\(new [\w$]+\(\(window\.__tkHud\?window\.__tkHud\.radar\()/g;
      const found = [...code.matchAll(re)];
      if (found.length !== 2) return { matches: found.length };
      const N = JSON.stringify(names);
      for (const m of found.reverse()) {
        code = code.slice(0, m.index) + `(function(o){return window.__tkHud?window.__tkHud.anchorHook(o,"radar",${N}):o})(${m[1]})` + code.slice(m.index + m[1].length);
      }
      return { matches: 1, code };
    },
  },
  {
    id: 'scoreAnchor',
    label: 'Team score position/size (all modes)',
    // Every team score panel (CTF, TDM, ...) gets its anchor (top center) the
    // same way: X(Y()).v12s(K,.5,0). We learn K from the panels that handle
    // ChangeTeamScoreHudMessage, then wrap all panels that use it, so one
    // "Team score" layout applies in every mode.
    apply(code, names) {
      const cls = /[\w$]+\(([\w$]+)\)\.toString=function\(\)\{return"ChangeTeamScoreHudMessage\(/.exec(code);
      if (!cls) return { matches: 0 };
      // (the first handler registration of that message: <x>.<on>(<class ref>(<cls>),0,!1,<handler>))
      const h = new RegExp(`[\\w$]+\\(${cls[1].replace(/\$/g, '\\$')}\\),0,!1,`).exec(code);
      if (!h) return { matches: 0 };
      const start = code.lastIndexOf('.nz6=function(){', h.index);
      const k = /=[\w$]+\([\w$]+\(\)\)\.v12s\(([\w$]+),\.5,0\)/.exec(code.slice(start, h.index));
      if (!k) return { matches: 0 };
      const re = new RegExp(`=([\\w$]+\\([\\w$]+\\(\\)\\)\\.v12s\\(${k[1].replace(/\$/g, '\\$')},\\.5,0\\))`, 'g');
      const found = [...code.matchAll(re)];
      if (!found.length) return { matches: 0 };
      const N = JSON.stringify(names);
      for (const m of found.reverse()) {
        const at = m.index + 1;
        code = code.slice(0, at) + `(function(o){return window.__tkHud?window.__tkHud.anchorHook(o,"score",${N}):o})(${m[1]})` + code.slice(at + m[1].length);
      }
      return { matches: 1, code };
    },
  },
  {
    id: 'scorePanel',
    label: 'Team score box in the editor',
    // In the panel's layout method, right after the game computed the panel's
    // on-screen rectangle, report that rectangle (it's what gets drawn).
    apply(code, names) {
      const getters = JSON.stringify([names.x, names.y, names.w, names.h]);
      return replaceOnceIn(code, 0, code.length,
        /([\w$]+\([\w$]+\)\.b4q=function\(t,n\)\{this\.[\w$]+=t;var i=this\.[\w$]+\.[\w$]+\(t\);this\.[\w$]+\.[\w$]+\(i\),this\.[\w$]+\.[\w$]+\(i\),this\.[\w$]+\(n,([\w$]+\(\)\.[\w$]+)\));/,
        (m, head, rect) => `${head},window.__tkHud&&window.__tkHud.laidOut("score",${rect},${getters});`);
    },
  },
  {
    id: 'scoreLimitLayout',
    label: 'Place team score bars when the score limit arrives',
    // The first layout skips the two hidden 100 x 24 progress backgrounds.
    // A late limit makes both visible at the same default X until a resize.
    // Reuse the panel's own layout call from the team icon update. Before
    // the first layout its saved view is null and there is nothing to redo.
    apply(code) {
      const redraw = [...code.matchAll(/([\w$]+)\(([\w$]+)\)\.[\w$]+=function\(t\)\{this\.([\w$]+)\.([\w$]+)\(t\),this\.([\w$]+)\.\4\(t\);var n=(this\.[\w$]+);null==n\|\|this\.b4q\(n,(this\.[\w$]+\.[\w$]+\.[\w$]+)\)\}/g)];
      if (redraw.length !== 1) return { matches: redraw.length, missing: 'team icon layout' };
      const [, proto, cls, left, , right] = redraw[0].map(desc);
      const [, , , , , , view, context] = redraw[0];
      const limit = new RegExp(String.raw`${proto}\(${cls}\)\.${DN}=function\(t,n\)\{[^{}]{0,160}this\.${left}\.(${DN})\(n>0\),this\.${right}\.\1\(n>0\)(?=\})`);
      return replaceOnceIn(code, 0, code.length, limit, m => `${m},null==${view}||this.b4q(${view},${context})`);
    },
  },
  {
    id: 'fund',
    label: 'Battle fund position',
    // The fund (crystal counter, bottom right) gets its anchor (bottom right)
    // right before it is created; we wrap it like the score's, so it moves in
    // screen pixels. In its layout method we report where its background box
    // is really drawn (the game scales the whole fund around the corner).
    apply(code, names) {
      const lay = /([\w$]+\(([\w$]+)\)\.b4q=function\(t,n\)\{switch\(this\.[\w$]+\.k3_1\)\{case 0:([\w$]+)\(this,t,-this\.([\w$]+)\.[\w$]+\),([\w$]+)\(this,t,-this\.\4\.[\w$]+\);break;case 1:\3\(this,t,-this\.\4\.[\w$]+\),\5\(this,t,-this\.\4\.[\w$]+\);break;case 2:[^{}]*?default:[\w$]+\(\)\}\3\(this\.([\w$]+),this\),\5\(this\.\6,this\),)/.exec(code);
      if (!lay) return { matches: 0 };
      const cls = lay[2].replace(/\$/g, '\\$');
      const news = [...code.matchAll(new RegExp(`new ${cls}\\(`, 'g'))];
      if (news.length !== 1) return { matches: news.length };
      const at = news[0].index;
      const win = code.slice(Math.max(0, at - 300), at);
      const anchors = [...win.matchAll(/[\w$]+\.v12s\([\w$]+,[^()]*\)/g)];
      if (!anchors.length) return { matches: 0 };
      const N = JSON.stringify(names);
      // edits: report the drawn box after alignment, and wrap the anchors;
      // applied back to front so earlier offsets stay valid
      const edits = [{ at: lay.index + lay[0].length, len: 0, text: `(window.__tkHud&&window.__tkHud.drawn("fund",this.${lay[6]},n,${N})),` }];
      const base = Math.max(0, at - 300);
      for (const m of anchors) {
        edits.push({ at: base + m.index, len: m[0].length, text: `(function(o){return window.__tkHud?window.__tkHud.anchorHook(o,"fund",${N}):o})(${m[0]})` });
      }
      for (const e of edits.sort((a, b) => b.at - a.at)) code = code.slice(0, e.at) + e.text + code.slice(e.at + e.len);
      return { matches: 1, code };
    },
  },
  {
    id: 'overdriveAnchor',
    label: 'Overdrive position',
    // The overdrive button gets its anchor right where it's created:
    // normal interface bottom-left, centered interface bottom-center.
    apply(code, names) {
      const re = /(var ([\w$]+),([\w$]+)=[\w$]+\([\w$]+\([\w$]+\)\);switch\(t\.k3_1\)\{case 0:\2=)(\3\.v12s\([\w$]+,0,1\))(;break;case 1:\2=)(\3\.v12s\([\w$]+,\.5,1\))(;break;case 2:)/g;
      const found = [...code.matchAll(re)];
      if (found.length !== 1) return { matches: found.length };
      const m = found[0];
      const N = JSON.stringify(names);
      const w = (e) => `(window.__tkHud?window.__tkHud.anchorHook(${e},"overdrive",${N}):${e})`;
      return { matches: 1, code: code.slice(0, m.index) + m[1] + w(m[4]) + m[5] + w(m[6]) + m[7] + code.slice(m.index + m[0].length) };
    },
  },
  {
    id: 'overdriveText',
    label: 'Overdrive time display',
    // The overdrive shows "<percent>%". Let the client choose the text (time left).
    apply(code) {
      const re = /(t\.[\w$]+\.[\w$]+=i\/100,t\.[\w$]+\.[\w$]+\(!\(100===i\)\),)t\.([\w$]+)\.([\w$]+)\(i\+"%"\)/g;
      const found = [...code.matchAll(re)];
      if (found.length !== 1) return { matches: found.length };
      const m = found[0];
      const rep = `${m[1]}t.${m[2]}.${m[3]}(window.__tkHud?window.__tkHud.odText(i,t,"${m[2]}","${m[3]}"):i+"%")`;
      return { matches: 1, code: code.slice(0, m.index) + rep + code.slice(m.index + m[0].length) };
    },
  },
  {
    id: 'supplyButtons',
    label: 'Supplies & nuclear/alteration buttons position',
    // The supply bar lays out its buttons and gives each one its anchor (b3m on 2026-12-03):
    //  normal interface: regular supplies bottom right, nuclear / grenade /
    //  weapon & hull devices / flag bottom left; centered: all in one bar.
    // We wrap the scaling object handed out there, per group.
    apply(code, names) {
      const N = JSON.stringify(names);
      // (local names are the minifier's: matched by back references)
      const normal = [...code.matchAll(/(var ([\w$]+)=[\w$]+,([\w$]+)=([\w$]+)\.([\w$]+),[\w$]+=\3\.equals[^;]*?,([\w$]+)=[\w$]+\([\w$]+\(\)\)\.[\w$]+\(\2\.[\w$]+\);[\w$]+\.[\w$]+\()([\w$]+)\(\6,\2\)\)/g)];
      const centered = [...code.matchAll(/([\w$]+)\.([\w$]+)\(([\w$]+)\(([\w$]+),([\w$]+)\)\),\1\.b4q\(t,n\)/g)];
      const hook = (e, id) => `(window.__tkHud?window.__tkHud.scalingHook(${e},${id},${N}):${e})`;
      // (0.2.22) the emote button (update #850: built with the supplies, laid out with them) is an element of its own
      const emo = emoteButtonClass(code);
      const isEmo = (b) => (emo ? `${b} instanceof ${emo}?"emoteButton":` : '');
      let nEdit = null;
      if (normal.length === 1) {
        const [, nHead, z, , d, field, b, nFn] = normal[0];
        nEdit = { at: normal[0].index, len: normal[0][0].length,
          text: `${nHead}${nFn}(${hook(b, `0===${d}.${field}.k3_1?"supplies":"sideButtons"`)},${z}))` };
      } else if (!normal.length) {
        // (update #850) the normal layout places each button through a helper P(t, x, button, n, group):
        // switch(type.k3_1){case 0:g=<supplies group>;...;default:throw ..("Invalid supply type")} ... P(t,..,m,n,g)
        const W = '[\\w$]+', E = (x) => x.replace(/\$/g, '\\$');
        const sw = [...code.matchAll(new RegExp(`switch\\(${W}\\.${W}\\.k3_1\\)\\{case 0:(${W})=(${W}\\(\\)\\.${W});break;case 2:case 1:case 3:case 4:\\1=${W}\\(\\)\\.${W};break;default:throw ${W}\\(${W}\\("Invalid supply type"\\)\\)\\}`, 'g'))];
        const call = sw.length === 1 && new RegExp(`\\?${W}\\.${W}\\(\\)&&\\((${W})\\(t,`).exec(code.slice(sw[0].index, sw[0].index + 600));
        const place = call && [...code.matchAll(new RegExp(`function ${E(call[1])}\\(${W},${W},(${W}),${W},(${W})\\)\\{var ${W},${W},${W}=(${W}\\(${W}\\(\\)\\)\\.${W}\\(\\2\\.${W}\\));\\1\\.${W}\\(`, 'g'))];
        if (place && place.length === 1) {
          const pm = place[0];
          nEdit = { at: pm.index + pm[0].indexOf(pm[3]), len: pm[3].length, text: hook(pm[3], `${isEmo(pm[1])}${pm[2]}===${sw[0][2]}?"supplies":"sideButtons"`) };
        }
      }
      if (!nEdit || centered.length !== 1) return { matches: (nEdit ? 1 : 0) + centered.length };
      const dev = /case 3:([\w$]+)=new ([\w$]+)\([\w$]+,[\w$]+,[\w$]+\);break;case 4:\1=new /.exec(code); // weapon/hull device button class
      const [, v, put, cFn, o, s] = centered[0];
      const edits = [
        nEdit,
        { at: centered[0].index, len: centered[0][0].length,
          text: `${v}.${put}(${cFn}(${hook(o, dev ? `${isEmo(v)}${v} instanceof ${dev[2]}?"sideButtons":"supplies"` : `${isEmo(v)}"supplies"`)},${s})),${v}.b4q(t,n)` },
      ];
      // Centered interface with the alteration buttons shown by the client (devicesCentered): the bar's width (its centring)
      // counted them too, so the supplies sat a slot further left than without them (his screenshots, 0.2.9). The bar's
      // width counts the others only (and remembers that count on the bar), and its order puts the others first and the
      // alteration buttons after them (__tkHud.supSlot). Optional: without it the old behaviour. (0.2.22) The emote button
      // too, once moved or hidden (__tkHud.barOut kind 2): the bar centres without it, the button sits after it.
      if (dev) {
        const E = (x) => x.replace(/\$/g, '\\$');
        const W = '[\\w$]+';
        // the layout loop right before the anchor call: for(var l=0,f=a.t();f.u();){var v=f.v(),w=l;l=w+1|0;var d=F$(w);v.<x>(t.<x0>()+Mst(0,d))
        const loop = [...code.slice(0, centered[0].index).matchAll(new RegExp(`for\\(var (${W})=0,(${W})=${W}\\.${W}\\(\\);\\2\\.${W}\\(\\);\\)\\{var ${E(v)}=\\2\\.${W}\\(\\),(${W})=\\1;\\1=\\3\\+1\\|0;var (${W})=${W}\\(\\3\\);${E(v)}\\.${W}\\(t\\.${W}\\(\\)\\+(${W})\\(0,\\4\\)\\)`, 'g'))]
          .filter((m) => centered[0].index - m.index < 300);
        if (loop.length === 1) {
          const lp = loop[0], slot = lp[4], Mst = lp[5];
          // the bar's width: function P(t){var n,i=t.<buttons>.<values>();if(..)n=0;else{for(var r=0,e=i.t();e.u();)e.v().<visible>()&&..(r=r+1|0);n=r}var u=..(Mst(0,n)-..
          const pst = [...code.matchAll(new RegExp(`function ${W}\\((${W})\\)\\{var (${W}),(${W})=\\1\\.${W}(?:\\.${W}\\(\\))?;if\\([^{}]{0,40}\\)\\2=0;else\\{for\\(var (${W})=0,(${W})=\\3\\.${W}\\(\\);\\5\\.${W}\\(\\);\\)(\\5\\.${W}\\(\\))\\.(${W})\\(\\)&&${W}\\(\\4=\\4\\+1\\|0\\);\\2=\\4\\}(?=var ${W}=${W}\\(${E(Mst)}\\(0,\\2\\))`, 'g'))];
          if (pst.length === 1) {
            const p = pst[0], [, bar, cnt, , , , item, vis] = p;
            const itemAt = p.index + p[0].indexOf(`${item}.${vis}()&&`);
            const tail = p.index + p[0].length;
            // (right after "var d=F$(w)": before the ";" that ends it)
            const slotAt = lp.index + lp[0].indexOf(';', lp[0].indexOf(`var ${slot}=`));
            // (a button's kind for the bar: 0 supply, 1 alteration, 2 emote)
            const kind = (b) => `(${b} instanceof ${dev[2]}?1:${emo ? `${b} instanceof ${emo}?2:` : ''}0)`;
            edits.length = 0;
            edits.push(
              nEdit,
              { at: centered[0].index, len: centered[0][0].length,
                text: `${v}.${put}(${cFn}(${hook(o, `${isEmo(v)}${v} instanceof ${dev[2]}?"sideButtons":"supplies"`)},${s})),${v}.b4q(t,n)` },
              { at: slotAt, len: 0, text: `;${slot}=window.__tkHud&&window.__tkHud.supSlot?window.__tkHud.supSlot(t,${slot},${kind(v)}):${slot}` },
              { at: tail, len: 0, text: `${bar}.__tkS=${cnt};` },
              { at: itemAt, len: `${item}.${vis}()&&`.length,
                text: `(function(b){return b.${vis}()&&!(window.__tkHud&&window.__tkHud.barOut&&window.__tkHud.barOut(${kind('b')}))})(${item})&&` },
            );
          }
        }
      }
      for (const e of edits.sort((x, y) => y.at - x.at)) code = code.slice(0, e.at) + e.text + code.slice(e.at + e.len);
      return { matches: 1, code };
    },
  },
  {
    id: 'devicesCentered',
    label: 'Alteration buttons in the centered interface',
    // The supply bar hides the weapon/hull device buttons when the interface
    // is centered: j123(type, !centered). Let the client allow them.
    apply(code) {
      const re = /\.([\w$]+)\(([\w$]+)\(\),!t\.([\w$]+)\),([\w$]+)\.\1\(([\w$]+)\(\),!t\.\3\)(?=[,}])/g;
      const found = [...code.matchAll(re)];
      if (found.length !== 1) return { matches: found.length };
      const m = found[0];
      const v = `(!t.${m[3]}||!!(window.__tkHud&&window.__tkHud.devicesCentered()))`;
      const rep = `.${m[1]}(${m[2]}(),${v}),${m[4]}.${m[1]}(${m[5]}(),${v})`;
      return { matches: 1, code: code.slice(0, m.index) + rep + code.slice(m.index + m[0].length) };
    },
  },
  {
    id: 'effects',
    label: 'Supply effect icons',
    // Your own status icons (double armor, speed, ...) at the HP/reload bar get
    // one anchor when they're created; wrap it so they can be hidden.
    apply(code, names) {
      const re = /(for\(var n=)([\w$]+\([\w$]+\(\)\)\.v12s\(([\w$]+),0,0\))(,i=function\(t\)\{for\(var n=[\w$]+\(\[[\w$]+\()/g;
      const found = [...code.matchAll(re)];
      if (found.length !== 1) return { matches: found.length };
      const m = found[0];
      const at = m.index + m[1].length;
      const w = `(window.__tkHud?window.__tkHud.anchorHook(${m[2]},"effects",${JSON.stringify(names)}):${m[2]})`;
      return { matches: 1, code: code.slice(0, at) + w + code.slice(at + m[2].length) };
    },
  },
  {
    id: 'overdriveCharge',
    label: 'Overdrive charge rate',
    // The frame step adds ultimateChargePercentPerSec x seconds (capped at 99).
    // Mark the server's charge event separately. A frame or HUD rebuild can
    // also yield an integer, and a real update may repeat the current charge.
    apply(code) {
      if (!code.includes('"ultimateChargePercentPerSec"')) return { matches: 0 };
      const steps = [...code.matchAll(/var i=t\.([\w$]+)\+n;([\w$]+)\(t,[\w$]+\(i,99\)\)\}\}\(this,[\w$]+\(this\.([\w$]+),n\)\)/g)];
      if (steps.length !== 1) return { matches: steps.length };
      const [, charge, fn, rate] = steps[0];
      const head = `function ${fn}(t,n){t.${charge}=n,`;
      const n = code.split(head).length - 1;
      if (n !== 1) return { matches: n };
      const at = steps[0].index;
      const before = code.slice(Math.max(0, at - 4096), at);
      const events = [...before.matchAll(new RegExp('return ' + fn.replace(/\$/g, '\\$') + '\\(t,n\\.[\\w$]+\\),', 'g'))];
      if (events.length !== 1) return { matches: events.length };
      const event = events[0][0], start = at - before.length + events[0].index;
      code = code.slice(0, start) + event.slice(0, -2) + ',!0),' + code.slice(start + event.length);
      return { matches: 1, code: code.replace(head, () => `function ${fn}(t,n,tkServer){window.__tkHud&&window.__tkHud.odCharge(n,t.${rate},tkServer),t.${charge}=n,`) };
    },
  },
  {
    id: 'chatSetting',
    label: 'Show chat (game setting) in the F8 menu',
    // Two small hooks: the battle HUD reads "show chat" from the store (we
    // keep a reference to the store), and the game settings' UpdateSettings
    // action class (to change the setting the same way the settings screen does).
    apply(code) {
      const store = [...code.matchAll(/i\.showChatEnabled=t\.([\w$]+)\.([\w$]+)\.([\w$]+)/g)];
      const red = /instanceof ([\w$]+)\)\{var s=t\.[\w$]+;!function\(t,n\)\{var i=[\w$]+\(t\)\.[\w$]+\(\);i\.[\w$]+\("settings\.game\.\.show_drop_zone"/.exec(code);
      const gs = /return"GameSettings\(([^)]*?)\)"\}/.exec(code);
      const disp = {};
      for (const m of code.matchAll(/\.was\(\)\.([\w$]+)\(/g)) disp[m[1]] = (disp[m[1]] || 0) + 1;
      const dispatch = Object.entries(disp).sort((a, b) => b[1] - a[1])[0];
      if (store.length !== 1 || !red || !gs || !dispatch) return { matches: 0 };
      const fields = [...gs[1].matchAll(/([A-Za-z]+)="\+this\.([\w$]+)/g)].map((m) => [m[1], m[2]]);
      const chatField = (fields.find((f) => f[0] === 'showChat') || [])[1];
      const cls = red[1].replace(/\$/g, '\\$');
      const tsAt = code.search(new RegExp(`\\},[\\w$]+\\(${cls}\\)\\.toString=function\\(\\)\\{return"UpdateSettings\\(settings="`));
      if (!chatField || tsAt < 0) return { matches: 0 };
      const info = JSON.stringify({ fields: fields.map((f) => f[1]), chat: chatField, dispatch: dispatch[0] });
      // 1) the action class (later in the file? patch the later one first)
      const s1 = { at: tsAt + 2, text: `window.__tkHud&&window.__tkHud.settingsAction(${red[1]},${info}),` };
      const m = store[0];
      const s2 = { at: m.index, len: m[0].length, text: `i.showChatEnabled=(window.__tkHud&&window.__tkHud.chatStore(t,${JSON.stringify([m[1], m[2], m[3]])}),t.${m[1]}.${m[2]}.${m[3]})` };
      for (const e of [s1, s2].sort((a, b) => b.at - a.at)) code = code.slice(0, e.at) + e.text + code.slice(e.at + (e.len || 0));
      return { matches: 1, code };
    },
  },
  {
    id: 'flagMessages',
    label: 'Flag messages (taken, dropped, returned)',
    // The game shows a battle message only when a flag is captured; for
    // taken / dropped / returned it just plays a sound. We add messages there,
    // through the game's own plain-text battle message (same look, same
    // stacking and fading). Two edits:
    //  1) the text-message helper accepts a function for the text, called
    //     with the game's state when shown (to build "[clan] name" like the
    //     game does for the capture message);
    //  2) the CTF notifier's taken / dropped / returned handlers post one.
    apply(code) {
      const N = '[\\w$]+';
      const esc = (x) => x.replace(/\$/g, '\\$');
      const one = (re) => { const m = [...code.matchAll(new RegExp(re.source, 'g'))]; return m.length === 1 ? m[0] : null; };
      const text = one(new RegExp(`function (${N})\\(t,n,i\\)\\{var r,e,u;i=i===${N}\\?new ${N}\\(4e3,0\\):i,${N}\\.call\\(this,\\(r=i,e=t,u=n,function\\(t\\)\\{var n=${N}\\(${N}\\(\\)\\.${N}\\(\\),r\\);return t\\.(${N})\\(new (${N})\\(e,n,u\\)\\)`));
      const label = one(new RegExp(`i=t\\.(${N})\\.(${N})\\.(${N})\\.(${N})\\(u\\),r=${N}\\(null==i\\?"Unknown":i,t\\.\\1\\.\\2\\.(${N})\\.\\4\\(u\\)\\)`));
      const del = one(new RegExp(`[\\w$]+\\((${N})\\)\\.${N}=function\\(t,n\\)\\{var i=(${N})\\((${N})\\(this\\),t\\.(${N})\\);if\\(null==i\\)return ${N};var r=i,e=(${N})\\.(${N})\\(r,!1\\);!function\\(t,n,i,r\\)\\{var e=(${N})\\(t\\.(${N}),i\\)\\.(${N});(${N})\\(t\\)\\.(${N})\\(new (${N})\\(r,n,e\\)\\)\\}\\(this,${N}\\(\\),n,e\\)`));
      if (!text || !label || !del) return { matches: 0 };
      const [, nT, cas, aT] = text;
      const [, f1, f2, names, get, clans] = label;
      const [, cls, mct, rpt, team, VP, xq9, gs, comp, uidF, gw, kar, WP] = del;
      // where the message module is imported in the CTF module (the alias WP comes from)
      const imp = [...code.slice(0, del.index).matchAll(new RegExp(`[,{ ]${esc(WP)}=(${N})\\.\\$_\\$\\.(${N})[,;]`, 'g'))].pop();
      if (!imp) return { matches: 0 };
      const [, mod, wpKey] = imp;
      // the text helper's export key in that module (the export list that has WP's key)
      const exAt = [...code.matchAll(new RegExp(`t\\.\\$_\\$\\.${esc(wpKey)}=(${N})[,;}]`, 'g'))];
      const keys = [...code.matchAll(new RegExp(`t\\.\\$_\\$\\.(${N})=${esc(nT)}[,;}]`, 'g'))];
      if (!exAt.length || !keys.length) return { matches: 0 };
      const near = keys.sort((a, b) => Math.abs(a.index - exAt[0].index) - Math.abs(b.index - exAt[0].index))[0][1];
      // the three handlers of the CTF notifier, found by the sound they play
      const handler = (sound) => {
        const hits = [];
        for (const m of code.matchAll(new RegExp(`[\\w$]+\\(${esc(cls)}\\)\\.(${N})=function\\(t,n\\)\\{`, 'g'))) {
          const end = m.index + 1 + code.slice(m.index + 1).search(/\},[\w$]+\([\w$]+\)\.[\w$]+=function/);
          if (end > 0 && code.slice(m.index, end).includes(`"${sound}"`)) hits.push(m);
        }
        return hits.length === 1 ? hits[0] : null;
      };
      const hs = [['taken', handler('flagTakeSoundPool')], ['dropped', handler('flagDropSoundPool')], ['returned', handler('flagReturnSoundPool')]];
      if (hs.some((x) => !x[1])) return { matches: 0 };
      // Observe the flag event before checking the player's message settings.
      const post = (kind) => `(function(self,f,tank){try{var H=window.__tkHud,rel=${mct}(${rpt}(self),f.${team});if(null==rel||!H)return;H.flagEvent&&H.flagEvent("${kind}",rel.k3_1);var tm=H.flagText&&H.flagText("${kind}",!!tank);if(!tm)return;var st=${VP}.${xq9}(rel,${kind === 'returned' ? '!0' : '!1'}),uid=tank?${gs}(self.${comp},tank).${uidF}:null;var fn=function(s){var nm=null==uid?null:s.${f1}.${f2}.${names}.${get}(uid),cl=null==uid?null:s.${f1}.${f2}.${clans}.${get}(uid);return H.flagFormat(tm,null==nm?"Unknown":nm,cl)};fn.__tkMs=H.flagMs?H.flagMs("${kind}"):0;${gw}(self).${kar}(new ${mod}.$_$.${near}(st,fn))}catch(e){window.__tkHud&&window.__tkHud.warn&&window.__tkHud.warn("flag message",e)}})(this,t,n);`;
      const edits = hs.map(([kind, m]) => ({ at: m.index + m[0].length, len: 0, text: post(kind) }));
      // A plain white battle message for the client (window.__tkMsg(store, text)), e.g.
      // "Loading battles…", in the game's WHITE message colour. That colour has no export,
      // so a small accessor goes right after the colour list's own set-up function.
      const white = one(new RegExp(`function (${N})\\(\\)\\{if\\(${N}\\)return ${N};${N}=!0,${N}=new (${N})\\("NEGATIVE",0\\),${N}=new \\2\\("POSITIVE",1\\)[^}]*?(${N})=new \\2\\("WHITE",\\d+\\)\\}`));
      const first = hs[0][1];
      if (white && /[;}]/.test(code[white.index - 1]) && code[first.index - 1] === ',') {
        edits.push({ at: white.index + white[0].length, len: 0, text: `;window.__tkWhite=function(){return ${white[1]}(),${white[3]}};` });
        edits.push({ at: first.index, len: 0,
          text: `(window.__tkMsg=function(s,x){try{return s.cas(new ${mod}.$_$.${near}(window.__tkWhite(),x)),!0}catch(e){return window.__tkHud&&window.__tkHud.warn&&window.__tkHud.warn("battle message",e),!1}}),` });
      }
      // 1c) the game's own "has captured the flag" (the named-message helper the delivered
      //     handler uses): its 4 s default asks the client per message type (its 4th local as any name: "o", "_" since
      //     the update of 2026-12-18, when this part was quietly left out; the hook list in patches.test.js caught it)
      const named = exAt[0][1];
      const nd = [...code.matchAll(new RegExp(`function ${esc(named)}\\(t,n,i,r\\)\\{var e,u,s,${N};r=r===${N}\\?new ${N}\\(4e3,0\\):r,`, 'g'))]
        .filter((m) => m.index < exAt[0].index).pop();
      if (nd) {
        const at = nd.index + nd[0].indexOf('(4e3,0)') + 1;
        edits.push({ at, len: 3, text: 'window.__tkHud&&window.__tkHud.msgMs&&window.__tkHud.msgMs(n)||4e3' });
      }
      // 1b) ...and say how long it stays (the helper's default is 4 s)
      const def = text[0].indexOf('(4e3,0)');
      edits.push({ at: text.index + def + 1, len: 3, text: `"function"==typeof n&&n.__tkMs||4e3` });
      // 1) text may be a function of the game state
      const callAt = text.index + text[0].length - `t.${cas}(new ${aT}(e,n,u))`.length;
      edits.push({ at: callAt, len: `t.${cas}(new ${aT}(e,n,u))`.length, text: `t.${cas}(new ${aT}(e,n,"function"==typeof u?u(t):u))` });
      for (const e of edits.sort((x, y) => y.at - x.at)) code = code.slice(0, e.at) + e.text + code.slice(e.at + e.len);
      return { matches: 1, code };
    },
  },
  {
    id: 'ctfBlink',
    label: 'Stronger flag blink on the CTF score',
    // Each side's score box blinks a white copy of its flag with a value the
    // game computes every frame (fast while carried, slow while dropped). We
    // hand that same value to the client, with the box's background sprite and
    // score text, so number and box blink in step with the flag.
    apply(code, names) {
      const N = '[\\w$]+';
      const esc = (x) => x.replace(/\$/g, '\\$');
      const all = (re) => [...code.matchAll(new RegExp(re.source || re, 'g'))];
      const tick = all(new RegExp(`[\\w$]+\\((${N})\\)\\.${N}=function\\(t\\)\\{var n=this\\.(${N});null==n\\|\\|n\\.(${N})\\((function\\(t,n\\)\\{var i;switch\\(t\\.(${N})\\.k3_1\\)\\{case 3:switch\\(t\\.(${N})\\.k3_1\\)\\{case 2:i=(${N})\\(0,n,2\\);break;case 1:i=\\7\\(0,n,\\.5\\).*?return i\\}\\(this,t\\))\\)\\}`));
      if (tick.length !== 1) return { matches: tick.length };
      // state: the flag of this side (2 carried, 1 dropped, else at base)
      const [whole, cls, , setA, blink, mode, state] = tick[0];
      const lay = all(`[\\w$]+\\(${esc(cls)}\\)\\.${N}=function\\(t\\)\\{(${N})\\(this\\.(${N}),t\\),${N}\\(this\\.(${N}),this\\.\\2\\),\\1\\(this\\.(${N}),this\\.\\2\\),\\1\\(this\\.(${N}),this\\.\\2\\)`);
      if (lay.length !== 1) return { matches: 0 };
      const bg = lay[0][2], text = lay[0][5];
      const col = all(`this\\.${esc(text)}\\.(${N})=${N}\\(this\\)`);
      if (col.length !== 1) return { matches: 0 };
      const field = col[0][1];
      const from = whole.indexOf('null==n||');
      const body = `var __tkB=${blink};null==n||n.${setA}(__tkB);window.__tkHud&&window.__tkHud.ctfBlink(this,__tkB,this.${bg},this.${text},"${field}",this.${mode}.k3_1,${JSON.stringify(names)},this.${state}.k3_1)}`;
      const at = tick[0].index + from;
      code = code.slice(0, at) + body + code.slice(tick[0].index + whole.length);
      return { matches: 1, code };
    },
  },
  {
    id: 'battleClanBack',
    label: 'Back from a player clan to the in-battle list',
    apply(code) {
      // The Back arrow runs the parent breadcrumb's action, which opens Home.
      // Identify the clan pair by its Info / Members (with a count) title switch.
      const N = '[\\w$]+';
      const pattern = new RegExp(`new (?<crumb>${N})\\(this\\.iav\\(${N}\\(\\)\\.${N}\\(\\)\\),\\((?<self>${N})=this,function\\(\\)\\{return `
        + `(?<go>\\k<self>\\.was\\(\\)\\.cas\\(new ${N}\\(${N}\\(\\)\\)\\)),${N}\\}\\)\\),(?<screen>${N})=this\\.lau_1\\.${N};`
        + `${N}\\(${N},\\[${N},new \\k<crumb>\\(\\k<screen> instanceof ${N}\\?this\\.iav\\(${N}\\(\\)\\.${N}\\(\\)\\):`
        + `\\k<screen> instanceof ${N}\\?this\\.iav\\(${N}\\(\\)\\.${N}\\(\\)\\)\\+" \\["`, 'g');
      const matches = [...code.matchAll(pattern)];
      if (matches.length !== 1) return { matches: matches.length, missing: 'clan parent breadcrumb' };
      const [m] = matches;
      const at = m.index + m[0].indexOf(m.groups.go);
      const back = `window.__tkHud&&window.__tkHud.backFromBattleClan&&window.__tkHud.backFromBattleClan(${m.groups.self}.was())||`;
      return { matches: 1, code: code.slice(0, at) + back + code.slice(at) };
    },
  },
  {
    id: 'battleList',
    label: 'Battle list during a battle (pause menu)',
    // During a battle the game only shows a few of its lobby screens on top
    // (settings, invite friends, shop). The shop goes through the lobby's own
    // screen router, which also knows the battle list and player clans.
    //  1) use that router for both, leaving the game's screen stack alone;
    //  2) a "Battle list" item in the pause menu (between invite friends and
    //     options) goes there, the way "options" goes to the settings;
    //  3) the client is told when that screen is up (for its "back to the
    //     battle" button) and gets the game's own "back" action;
    //  4) the list is requested from the server if it isn't loaded (it's dropped
    //     when a battle starts), the way the game's Pro Battles screen does it.
    apply(code) {
      const N = '[\\w$]+';
      const esc = (x) => x.replace(/\$/g, '\\$');
      const all = (re) => [...code.matchAll(new RegExp(re, 'g'))];
      const one = (re) => { const m = all(re); return m.length === 1 ? m[0] : null; };
      const keyOf = (cls) => { const m = all(`t\\.\\$_\\$\\.(${N})=${esc(cls)}[,;}]`); return m.length === 1 ? m[0][1] : null; };
      const keyOfFn = (re) => { const m = all(`t\\.\\$_\\$\\.(${N})=${re}[,;}]`); return m.length === 1 ? m[0][1] : null; };
      // screen classes (module of screens): battle list + its section, and the shop
      const list = one(`function (${N})\\(\\)\\{(${N})\\.call\\(this\\),this\\.${N}="Lobby\\.Battles\\.List"\\}`);
      const clan = one(`function ${N}\\(\\)\\{${N}=this,(${N})\\.call\\(this\\),this\\.${N}="Lobby\\.Clans\\.Info"\\}`);
      const clanKey = clan && keyOf(clan[1]);
      if (!clanKey) return { matches: 0, missing: 'clan screen section' };
      const shop = one(`function (${N})\\([^)]*\\)\\{[^{}]*?="Shop"`);
      if (!list || !shop) return { matches: 0 };
      const listKey = keyOf(list[1]), sectionKey = keyOf(list[2]), shopKey = keyOf(shop[1]);
      if (!listKey || !sectionKey || !shopKey) return { matches: 0 };
      // the in-battle screen router
      const router = one(`(${N})\\((${N})\\)\\.far=function\\(t\\)\\{if\\(this\\.lau_1\\.${N}\\)return ${N};var n,i=this\\.lau_1\\.${N};if\\(i instanceof`);
      if (!router) return { matches: 0 };
      const head = code.slice(Math.max(0, router.index - 3000000), router.index);
      const bindingOf = (local) => { const m = [...head.matchAll(new RegExp(`[,{ ]${esc(local)}=(${N})\\.\\$_\\$\\.(${N})[,;]`, 'g'))].pop(); return m ? { alias: m[1], key: m[2] } : null; };
      // its branches: if(i instanceof <Screen>){var x=<Ln>(<Component>);t.uaq(x,<props>)}
      const body = code.slice(router.index, router.index + 3000);
      const branches = [...body.matchAll(new RegExp(`instanceof (${N})\\)\\{var (${N})=(${N})\\((${N})\\);t\\.uaq\\(\\2,(${N})\\)\\}`, 'g'))];
      const shopBranch = branches.find((b) => { const bd = bindingOf(b[1]); return bd && bd.key === shopKey; });
      if (!shopBranch) return { matches: 0 };
      const S = bindingOf(shopBranch[1]).alias; // the screens module, as this module calls it
      // the pause menu: the "options" item goes to the settings screen with GoTo(new Settings)
      const opt = one(`(${N})=new (${N})\\(t\\.iav\\(${N}\\(\\)\\.${N}\\(\\)\\),(${N}),\\3,function\\(t\\)\\{return function\\(\\)\\{return t\\.was\\(\\)\\.cas\\(new (${N})\\(new (${N})\\)\\),(${N})\\}\\}\\(t\\)\\)`);
      if (!opt) return { matches: 0 };
      const [, optVar, Item, none, GoTo, , On] = opt;
      const items = one(`=${N}\\(\\[(${N}),(${N}),${esc(optVar)},`);
      if (!items) return { matches: 0 };
      // the game's "back" (in-battle overlays close with it)
      // the game's own "send me the battle list" request: the server drops the list when a
      // battle starts, and the Pro Battles screen asks for it again when it isn't loaded,
      // with this action (it goes to the lobby layout model, which the in-battle garage
      // button uses too). Also where the "loaded" flag lives.
      const req = one(`\\(e=t,function\\(\\)\\{return e\\.was\\(\\)\\.cas\\((${N})\\),${N}\\}\\);n\\.cas\\(new ${N}\\(i,r,function\\(t\\)\\{return function\\(\\)\\{return t\\.was\\(\\)\\.bas_1\\.(${N})\\.(${N})\\}\\}\\(t\\)\\)\\)`);
      if (!req) return { matches: 0 };
      const reqHead = code.slice(Math.max(0, req.index - 3000000), req.index);
      const reqBind = [...reqHead.matchAll(new RegExp(`[,{ ]${esc(req[1])}=(${N})\\.\\$_\\$\\.(${N})[,;]`, 'g'))].pop();
      // (must be the screens module: the same name there also gives the battle section)
      if (!reqBind || !new RegExp(`=${esc(reqBind[1])}\\.\\$_\\$\\.${esc(sectionKey)}[,;]`).test(reqHead.slice(Math.max(0, reqBind.index - 200000)))) return { matches: 0 };
      const [, , loadedA, loadedB] = req;
      const reqKey = reqBind[2];
      // the lobby's back action: goes to the previous screen, and when that's the battle it
      // sends the game's "return to battle" (the back the battle list's own header would do)
      const battle = one(`function (${N})\\(\\)\\{${N}=this,${N}\\.call\\(this\\),this\\.${N}="Battle"\\}`);
      if (!battle) return { matches: 0 };
      const vk = one(`function (${N})\\(t\\)\\{var n=t\\.bas_1\\.${N};if\\(n\\.${N}\\)\\{var i=${N}\\(n\\.${N}\\);t\\.bas_1\\.(${N})\\.(${N})\\(\\)&&i instanceof ${esc(battle[1])}\\?t\\.cas\\((${N})\\(\\)\\)`);
      if (!vk) return { matches: 0 };
      const thunk = one(`function (${N})\\(\\)\\{(${N})=this,${N}\\.call\\(this,${esc(vk[1])}\\)\\}`);
      if (!thunk) return { matches: 0 };
      const backKey = keyOfFn(`function\\(\\)\\{return null==${esc(thunk[2])}&&new ${esc(thunk[1])},${esc(thunk[2])}\\}`);
      const toBattleKey = keyOf(vk[4]);
      const [, , inA, inB] = vk; // state.<inA>.<inB>(): in a battle
      if (!backKey || !toBattleKey) return { matches: 0 };
      // the pause menu's AFK countdown ("your tank is waiting for you"): its end time
      const pst = all(`var r=t\\.bas_1,[^{}]{0,800}?return new (${N})\\(r\\.(${N})\\.(${N}),`)
        .filter((m) => Math.abs(m.index - router.index) < 3000000)
        .filter((m) => all(`function ${esc(m[1])}\\(t,[^)]*\\)\\{this\\.(${N})=t`).some((c) => code.includes(`endTime=`) && new RegExp(`n\\.endTime=${N}\\(t\\.lau_1\\.${esc(c[1])}\\)`).test(code)));
      const afk = pst.length === 1 ? `s.bas_1.${pst[0][2]}.${pst[0][3]}` : 'null';
      // joining: the game's Fight(battleId, team) is refused by the server during a battle, so the
      // client leaves first with the pause menu's ExitFromBattleAndGoToLobby, then sends it again
      const fight = one(`\\((${N})\\)\\.toString=function\\(\\)\\{return"Fight\\(battleId="\\+[^+]*?this\\.(${N})`);
      const exit = one(`\\((${N})\\)\\.toString=function\\(\\)\\{return"ExitFromBattleAndGoToLobby\\(`);
      const bmap = one(`return"BattlesSelect\\(loaded="\\+this\\.${esc(loadedB)}\\+", battles="\\+${N}\\(this\\.(${N})\\)`);
      // (export keys from the screens module: the one nearest the battle list's export)
      const listExp = all(`t\\.\\$_\\$\\.${esc(listKey)}=${esc(list[1])}[,;}]`)[0];
      const keyNear = (cls) => { const m = all(`t\\.\\$_\\$\\.(${N})=${esc(cls)}[,;}]`); return m.length && listExp ? m.sort((a, b) => Math.abs(a.index - listExp.index) - Math.abs(b.index - listExp.index))[0][1] : null; };
      const fightKey = fight && keyNear(fight[1]), exitKey = exit && keyNear(exit[1]);
      const mapGet = bmap && all(`\\.${esc(bmap[1])}\\.(${N})\\(n\\.battleId\\)`)[0];
      // the lobby's selected battle (after leaving, the game selects the battle you left)
      const search = one(`\\((${N})\\)\\.toString=function\\(\\)\\{return"BattleSearchState\\(filter="\\+${N}\\(this\\.(${N})\\)[^;]*?selectedBattleId="\\+${N}\\(this\\.(${N})\\)`);
      const slot = search && all(`([a-z])=t\\.bas_1\\.(${N}),[^;]{0,200}?\\1\\.${esc(search[2])}(?![\\w$])`);
      const sel = one(`\\((${N})\\)\\.toString=function\\(\\)\\{return"SelectBattle\\(battleId=`);
      const selKey = sel && keyNear(sel[1]);
      const selField = sel && one(`function ${esc(sel[1])}\\(t\\)\\{this\\.(${N})=t\\}`);
      const selectApi = slot && slot.length === 1 && selKey && selField
        ? `select:function(id){return new X.${selKey}(id)},selectId:function(a){return a instanceof X.${selKey}?a.${selField[1]}:null},`
          + `sameId:function(a,b){return a===b||!!(a&&a.equals&&a.equals(b))},selected:function(s,id){var v=s.bas_1.${slot[0][2]}.${search[3]};return null!=v&&(v===id||!!(v.equals&&v.equals(id)))},`
        : '';
      const joinApi = fightKey && exitKey && mapGet
        ? `fightId:function(a){return a instanceof X.${fightKey}?a.${fight[2]}:null},leave:function(){return new X.${exitKey}(!1)},`
          + `inBattle:function(s){return!!s.bas_1.${inA}.${inB}()},hasBattle:function(s,id){return null!=s.bas_1.${loadedA}.${bmap[1]}.${mapGet[1]}(id)},`
        : '';
      const edits = [];
      const friendsApi = battleOfApi(code, { N, esc, all, one, keyNear, slotBattles: loadedA, loaded: loadedB, edits });
      // 1) router: battle list screens through the lobby router (like the shop), as a branch of
      //    its own just before the fallback, so the game's own branches (invite friends is a
      //    battle list screen too) keep going where they went. Tell the client when it's up.
      const fallback = new RegExp(`\\}else\\{var (${N})=${esc(shopBranch[3])}\\((${N})\\);t\\.uaq\\(\\1,(${N})\\)\\}`).exec(body);
      if (!fallback) return { matches: 0 };
      const tell = (v) => `window.__tkHud&&window.__tkHud.battleScreen&&window.__tkHud.battleScreen(${v})`;
      // (classes taken from window.__tkNav, set up at module level: function scopes can
      //  have their own variable with the module's name, the pause menu does)
      edits.push({ at: router.index + fallback.index + 1, len: 0,
        text: `else if(window.__tkNav&&(i instanceof window.__tkNav.section||i instanceof window.__tkNav.clanSection)){if(i instanceof window.__tkNav.section){${tell('!0')}}var __tkL=${shopBranch[3]}(${shopBranch[4]});t.uaq(__tkL,${shopBranch[5]})}` });
      const afterVars = router.index + router[0].length - 'if(i instanceof'.length;
      edits.push({ at: afterVars, len: 0, text: `${tell('!1,!!window.__tkNav&&i instanceof window.__tkNav.clanSection')};` });
      // 3) actions for the client
      edits.push({ at: router.index, len: 0,
        text: `(window.__tkNav=function(L,P,G,X){return{section:P,clanSection:X.${clanKey},list:function(history){return new G(new L,history!==false)},`
          + `back:function(){return X.${backKey}()},toBattle:function(){return X.${toBattleKey}()},`
          + `loaded:function(s){return!!s.bas_1.${loadedA}.${loadedB}},request:function(s){s.cas(X.${reqKey})},`
          + joinApi + selectApi + friendsApi
          + `afk:function(s){return ${afk}}}}(${S}.$_$.${listKey},${S}.$_$.${sectionKey},${GoTo},${S}.$_$)),` });
      // 2) pause menu item
      // Key labels (0.2.10, his wish): Invite friends F, Battle list B, as the game labels Back to the game (P) and Garage
      // (I): MenuItem(label, hotKey = the label's text, ...). Shown when the game shows its own (the garage item's text
      // isn't null; __tkHud.pauseKey(kind, that text)). The keys themselves: preload (pause menu up), through the items
      // exposed here (window.__tkPauseInvite / __tkPauseList) and __tkPauseRun(item) = the item's handler if it's enabled
      // and visible (MenuItem's fields by its toString). Optional: without them the menu as before.
      const mi = one(`\\((${esc(Item)})\\)\\.toString=function\\(\\)\\{return"MenuItem\\(label="\\+this\\.${N}\\+", hotKey="\\+this\\.${N}\\+", isClassicButton="\\+this\\.${N}\\+", handler="\\+${N}\\(this\\.(${N})\\)\\+", isEnabled="\\+${N}\\(this\\.(${N})\\)\\+", isVisible="\\+${N}\\(this\\.(${N})\\)`);
      const fnBefore = code.slice(Math.max(0, items.index - 4000), items.index);
      const gDef = new RegExp(`[,{ ]${esc(items[1])}=new ${esc(Item)}\\((${N}),(${N}),`).exec(fnBefore);
      const iDef = [...fnBefore.matchAll(new RegExp(`[,{ ]${esc(items[2])}=new ${esc(Item)}\\((${N}),${esc(none)},`, 'g'))];
      let keyArg = (kind) => none, pre = '';
      if (mi && gDef && gDef[2] !== none && iDef.length === 1) {
        const gl = gDef[2];
        keyArg = (kind) => `(window.__tkHud&&window.__tkHud.pauseKey&&window.__tkHud.pauseKey("${kind}",${gl})||${none})`;
        const d = iDef[0], at = items.index - fnBefore.length + d.index + 1;
        const old = `${items[2]}=new ${Item}(${d[1]},${none},`;
        edits.push({ at, len: old.length, text: `${items[2]}=window.__tkPauseInvite=new ${Item}(${d[1]},${keyArg('invite')},` });
        pre = `...((window.__tkPauseRun=function(i){return!!i&&!!i.${mi[3]}()&&!!i.${mi[4]}()&&(i.${mi[2]}(),!0)}),[]),`;
      }
      const insAt = items.index + items[0].length - `${optVar},`.length;
      edits.push({ at: insAt, len: 0,
        text: `${pre}...(window.__tkHud&&window.__tkHud.battleListEnabled&&!window.__tkHud.battleListEnabled()?[]:[window.__tkPauseList=new ${Item}(window.__tkHud&&window.__tkHud.battleListLabel?window.__tkHud.battleListLabel():"Battle list",${keyArg('list')},${none},function(t){return function(){return window.__tkHud&&window.__tkHud.openBattleList?window.__tkHud.openBattleList(t.was()):window.__tkNav&&t.was().cas(window.__tkNav.list()),${On}}}(t))]),`
          // (0.2.19, his wish: ACCOUNTS between Battle list and Options: the account switcher in the middle of the screen; key A)
          + `...(window.__tkHud&&window.__tkHud.accountsInPause&&window.__tkHud.accountsInPause()?[window.__tkPauseAcc=new ${Item}("Accounts",${keyArg('accounts')},${none},function(){return window.__tkHud.openAccountsMid(),${On}})]:[]),` });
      for (const e of edits.sort((x, y) => y.at - x.at)) code = code.slice(0, e.at) + e.text + code.slice(e.at + e.len);
      return { matches: 1, code };
    },
  },
  {
    id: 'settingLabels',
    label: 'Lock game settings in any language',
    // Record the (translated) labels of "battle interface in the center" and
    // "battle interface size" as the settings screen shows them.
    apply(code) {
      // (the centered setting's field from its data class: ", isCenteredLayout="+this.<field>)
      const cf = /", isCenteredLayout="\+this\.([\w$]+)\+/.exec(code);
      if (!cf) return { matches: 0 };
      const a = [...code.matchAll(new RegExp(`i\\.label=(t\\.iav\\([\\w$]+\\(\\)\\.[\\w$]+\\(\\)\\)),(i\\.description=t\\.iav\\([\\w$]+\\(\\)\\.[\\w$]+\\(\\)\\),i\\.checked=n\\.${cf[1].replace(/\$/g, '\\$')})(?![\\w$])`, 'g'))];
      const b = [...code.matchAll(/var ([\w$]+)=([\w$]+\(\)\.[\w$]+\(\)),([\w$]+)=\(([\w$]+)=function\(t\)\{var n;return n=t,[^}]*\},\4\.callableName="getBattleUISizeRangeText"/g)];
      if (a.length !== 1 || b.length !== 1) return { matches: a.length + b.length };
      const edits = [
        { at: a[0].index, len: a[0][0].length, text: `i.label=(window.__tkHud?window.__tkHud.label("centered",${a[0][1]}):${a[0][1]}),${a[0][2]}` },
        { at: b[0].index, len: b[0][1].length + b[0][2].length + 6,
          text: `var ${b[0][1]}=${b[0][2]},__tkL=window.__tkHud&&window.__tkHud.label("uiSize",this.iav(${b[0][1]})),` },
      ];
      for (const e of edits.sort((x, y) => y.at - x.at)) code = code.slice(0, e.at) + e.text + code.slice(e.at + e.len);
      return { matches: 1, code };
    },
  },
];

/*
 * Who is in which battle, for the friends list and the players' context menu (added to
 * window.__tkNav by the battleList patch). The server never sends a player's battle; the
 * battle list does: per battle its params (name, map, format, limits), its score and the ids
 * of everyone in it (what its "friends in this battle" count uses). Field and collection method
 * names are read from the game's own code: data class toStrings, and the places that read them
 * (the friends count of a battle row, the battle counts of the format tabs). Empty string when
 * anything isn't found (the battle list itself keeps working).
 */
function battleOfApi(code, { N, esc, all, one, keyNear, slotBattles, loaded, edits }) {
  // every match the same in the given groups (the game has some code twice)
  const same = (re, gs) => {
    const m = all(re);
    const k = (x) => gs.map((g) => x[g]).join('|');
    return m.length && m.every((x) => k(x) === k(m[0])) ? m[0] : null;
  };
  const uniq = (re) => { const s = new Set(all(re).map((m) => m[1])); return s.size === 1 ? [...s][0] : null; };
  // (score: battle -> team -> score; usersTeam / userScore: player -> team / points)
  const bs = one(`return"BattlesSelect\\(loaded="\\+this\\.${esc(loaded)}\\+", battles="\\+${N}\\(this\\.(${N})\\)\\+", score="\\+${N}\\(this\\.(${N})\\)\\+", users="\\+${N}\\(this\\.(${N})\\)\\+", creators="\\+${N}\\(this\\.${N}\\)\\+", usersTeam="\\+${N}\\(this\\.(${N})\\)\\+", userScore="\\+${N}\\(this\\.(${N})\\)`);
  const bp = one(`return"BattleParams\\(map="\\+this\\.${N}\\.toString\\(\\)\\+", battleMode="\\+this\\.(${N})\\.toString\\(\\)\\+", format="\\+this\\.(${N})\\.toString\\(\\)\\+", limits="\\+this\\.(${N})\\.toString\\(\\)\\+", mapId="\\+this\\.(${N})\\.toString\\(\\)\\+", maxPeopleCount="\\+this\\.${N}\\+", name="\\+this\\.(${N})\\+"[^;]*?, privateBattle="\\+this\\.(${N})\\+", proBattle="\\+this\\.(${N})\\+"`);
  const lim = one(`"scoreLimit = "\\+this\\.(${N})\\+`);
  const md = one(`return"MapDescription\\(mapId="\\+this\\.${N}\\.toString\\(\\)\\+", name="\\+this\\.(${N})\\+`);
  const maps = one(`return"Maps\\(mapDescriptionsById="\\+${N}\\(this\\.(${N})\\)`);
  const fr = one(`return"Friends\\([^;]*?, accepted="\\+${N}\\(this\\.(${N})\\)`);
  const fmt = one(`\\((${N})\\)\\.toString=function\\(\\)\\{return"SelectBattleFormat\\(format=`);
  // the format (Pro Battles, Railgun Master, ...): id like "RAIL_MASTERS" and its shown name
  const bf = one(`return"BattleFormat\\(id="\\+this\\.(${N})\\+", name="\\+this\\.(${N})\\+"`);
  if (!bs || !bp || !lim || !md || !maps || !fr || !fmt || !bf) return '';
  const [, battles, score, users, usersTeam, userScore] = bs;
  const [, mode, format, limits, mapId, name, priv, pro] = bp;
  // root state slots, as the game's code reads them
  const slotFriends = uniq(`\\.bas_1\\.(${N})\\.${esc(fr[1])}\\.`);
  const slotMaps = uniq(`\\.bas_1\\.(${N})\\.${esc(maps[1])}\\.`);
  if (!slotFriends || !slotMaps || uniq(`\\.bas_1\\.(${N})\\.${esc(battles)}\\.`) !== slotBattles) return '';
  // collection methods: a battle row's friends count iterates its players and asks the friends set
  const fc = one(`for\\(var ${N}=0,(${N})=${N}\\.(${N})\\(\\);\\1\\.(${N})\\(\\);\\)\\{var (${N})=\\1\\.(${N})\\(\\);t\\.bas_1\\.${esc(slotFriends)}\\.${esc(fr[1])}\\.(${N})\\(\\4\\)`);
  const get = uniq(`=${N}\\.${esc(users)}\\.(${N})\\(`);
  if (!fc || !get) return '';
  const [, , iter, hasNext, , next, contains] = fc;
  // map entries and their value: the format tabs count battles per format
  const en = same(`bas_1\\.${esc(slotBattles)}\\.${esc(battles)}\\.(${N})\\(\\);[^{}]{0,80}?\\{for\\(var ${N}=0,(${N})=${N}\\.${esc(iter)}\\(\\);\\2\\.${esc(hasNext)}\\(\\);\\)\\2\\.${esc(next)}\\(\\)\\.(${N})\\(\\)\\.${esc(format)}\\.equals`, [1, 3]);
  if (!en) return '';
  const [, entries, , value] = en;
  // an entry's key: "var e=it.next(),k=e.<key>(),v=e.<value>()" (the one name used that way)
  const keys = new Set(all(`var (${N})=${N}\\.${esc(next)}\\(\\),${N}=\\1\\.(${N})\\(\\),${N}=\\1\\.${esc(value)}\\(\\)`).map((x) => x[2]));
  const key = keys.size === 1 ? [...keys][0] : null;
  const enumName = uniq(`switch\\(${N}\\.${esc(mode)}\\.(${N})\\)\\{case"RUGBY"`);
  const fmtKey = keyNear(fmt[1]);
  if (!key || !enumName || !fmtKey) return '';
  // (match history, 0.2.22: the players' menu's "Add to friends" = AddFriend(uid = the name), the same action)
  const addFr = one(`\\((${N})\\)\\.toString=function\\(\\)\\{return"AddFriend\\(uid=`);
  const addFrKey = addFr && keyNear(addFr[1]);
  if (!addFrKey) return '';
  // (match history: a player's clan, as the game's players' menu has it (optional: '' when not found). Clan ids: the
  // lobby's ClanUserInfo map (user id -> ClanNotifierData, clanId 0 = none; the server sends whom it knows); "Clan" =
  // the menu's three actions: a thunk, a plain action, ShowForeignClan(clanId), all exports of one module)
  const clanApi = (() => {
    const cu = one(`return"ClanUserInfo\\(users="\\+${N}\\(this\\.(${N})\\)`);
    const cd = one(`var t="ClanNotifierData \\[";return\\(t=\\(t=\\(t=t\\+"clanId = "\\+this\\.(${N})\\.toString`);
    const sc = one(`\\((${N})\\)\\.toString=function\\(\\)\\{return"ShowForeignClan\\(clanId=`);
    if (!cu || !cd || !sc) return '';
    const slot = uniq(`\\.(${N})\\.${esc(cu[1])}\\.${esc(get)}\\(`);
    const menu = all(`return (?<self>${N})\\.was\\(\\)\\.cas\\((${N})\\(\\)\\),\\k<self>\\.was\\(\\)\\.cas\\((${N})\\),\\k<self>\\.was\\(\\)\\.cas\\(new (${N})\\(\\k<self>\\.lau_1\\.${N}\\)\\)`);
    if (!slot || menu.length !== 1) return '';
    // the three aliases inside the menu's module: <alias>=<param>.$_$.<key>, one param for all
    const at = menu[0].index, st = code.lastIndexOf(':(t,n,i)=>{', at);
    const nx = code.slice(at).search(/,\d{2,6}:\(t,n,i\)=>\{/);
    const mod = code.slice(st, nx < 0 ? code.length : at + nx);
    const imp = (a) => { const m = [...mod.matchAll(new RegExp(`[,;\\s]${esc(a)}=(${N})\\.\\$_\\$\\.(${N})[,;]`, 'g'))]; return m.length === 1 ? m[0] : null; };
    const [thunk, plain, show] = menu[0].slice(2, 5).map(imp);
    const showKey = keyNear(sc[1]);
    if (!thunk || !plain || !show || thunk[1] !== show[1] || plain[1] !== show[1] || show[2] !== showKey) return '';
    // Both branches can remove the list before the clan renders. The other
    // arm of the same click handler loads our own clan via GoToWithLoader.
    const opening = 'window.__tkHud&&window.__tkHud.battleClanOpening&&window.__tkHud.battleClanOpening';
    edits.push({ at, len: 0, text: opening + '();' });
    const own = new RegExp(`;(?<dispatch>return ${N}\\.cas\\(new ${N}\\(${N},${N},function\\(${N}\\)\\{return function\\(\\)\\{return!`
      + `[^{}]+\\}\\}\\(${N}\\)\\)\\),${N}\\}\\}\\(${N}\\):function\\(${N}\\)\\{return function\\(\\)\\{)$`);
    const arm = own.exec(code.slice(code.lastIndexOf('.onClick=', at), at));
    if (arm) edits.push({ at: at - arm.groups.dispatch.length, len: 0, text: opening + '(!0);' });
    return `clans:function(s){var m=s.bas_1.${slot}.${cu[1]},o=[];for(var it=m.${entries}().${iter}();it.${hasNext}();){var e=it.${next}(),v=e.${value}();if(v)o.push([e.${key}(),v.${cd[1]}])}return o},`
      + `showClan:function(s,c){s.cas(X.${thunk[2]}());s.cas(X.${plain[2]});s.cas(new X.${showKey}(c))},`;
  })();
  // info about battle <id> (params p) for player u: map, the score of u's team and of the other
  // team (without teams: u's points and the best of the others)
  const loop = (v, of, body) => `for(var ${v}it=${of}.${iter}();${v}it.${hasNext}();){var ${v}=${v}it.${next}();${body}}`;
  const info = `function(F,B,id,p,u){var m=F.${slotMaps}.${maps[1]}.${get}(p.${mapId}),l=p.${limits},tm=B.${usersTeam}.${get}(u),`
    + `ts=B.${score}.${get}(id),team=!!tm&&"NONE"!==tm.${enumName},mine=0,other=0,a=0,b=0;`
    + `if(team){if(ts){${loop('x', `ts.${entries}()`, `var k=x.${key}(),v=+x.${value}()||0;if("TEAM_A"===k.${enumName})a=v;else if("TEAM_B"===k.${enumName})b=v;if(k===tm||k.equals&&k.equals(tm))mine=v;else other=Math.max(other,v)`)}}}`
    + `else{var us=B.${users}.${get}(id);if(us){${loop('y', 'us', `var w=B.${userScore}.${get}(y),pts=null==w?0:+w||0;if(y===u||y.equals&&y.equals(u))mine=pts;else other=Math.max(other,pts)`)}}}`
    + `return{user:u,battle:id,name:p.${name},map:m?m.${md[1]}:null,mine:mine,other:other,a:a,b:b,side:team?tm.${enumName}:null,limit:l?+l.${lim[1]}:0,teams:team,`
    + `pro:!!p.${pro},priv:!!p.${priv},mode:p.${mode}?p.${mode}.${enumName}:null,format:p.${format},`
    + `formatId:p.${format}?p.${format}.${bf[1]}:null,formatName:p.${format}?p.${format}.${bf[2]}:null}}`;
  return `battleOf:function(s,u){var F=s.bas_1,B=F.${slotBattles};if(!B.${loaded}||null==u)return null;`
    + `for(var it=B.${users}.${entries}().${iter}();it.${hasNext}();){var e=it.${next}(),id=e.${key}(),p=B.${battles}.${get}(id);if(!p)continue;`
    + `if(e.${value}().${contains}(u))return(${info})(F,B,id,p,u)}return null},`
    // Tab already knows the battle. Check its member set directly, without
    // scanning every battle or computing scores for each missing player.
    + `battleMember:function(s,id,u){var B=s.bas_1.${slotBattles};if(!B.${loaded})return null;`
    + `var us=B.${users}.${get}(id);return !!(us&&B.${battles}.${get}(id)&&us.${contains}(u))},`
    // Same store slices across unrelated actions: reuse the friends and team index.
    + `friendRevision:function(s,r){var F=s.bas_1,b=F.${slotBattles},f=F.${slotFriends}.${fr[1]},m=F.${slotMaps};return r&&r[0]===b&&r[1]===f&&r[2]===m?r:[b,f,m]},`
    + `friendBattles:function(s){var F=s.bas_1,B=F.${slotBattles};if(!B.${loaded})return null;var fr=F.${slotFriends}.${fr[1]},out=[];`
    + `for(var it=B.${users}.${entries}().${iter}();it.${hasNext}();){var e=it.${next}(),id=e.${key}(),p=B.${battles}.${get}(id);if(!p)continue;`
    + `for(var j=e.${value}().${iter}();j.${hasNext}();){var u=j.${next}();if(fr.${contains}(u))out.push((${info})(F,B,id,p,u))}}return out},`
    + `selectFormat:function(f){return new X.${fmtKey}(f)},`
    // (match history: your friends' ids (the Friends state's accepted set), a friend request by name)
    + `friendIds:function(s){var o=[];for(var k=s.bas_1.${slotFriends}.${fr[1]}.${iter}();k.${hasNext}();)o.push(k.${next}());return o},`
    + `addFriend:function(n){return new X.${addFrKey}(String(n))},` + clanApi
    // every battle of the list with its format (battle links): [{battle, format}]
    + `allBattles:function(s){var B=s.bas_1.${slotBattles};if(!B.${loaded})return null;var out=[];`
    + `for(var it=B.${battles}.${entries}().${iter}();it.${hasNext}();){var e=it.${next}(),p=e.${value}(),f=p?p.${format}:null;out.push({battle:e.${key}(),format:f,formatName:f?f.${bf[2]}:null})}return out},`
    + garageApi(code, { N, esc, all, one, keyNear, iter, hasNext, next, enumName, entries, key, value, get })
    + matchApi(code, { N, esc, all, one, iter, hasNext, next, enumName, entries, key, value, get, bf })
    // a battle's map name (the game's language), for the battle list's map column
    + `battleMap:function(s,id){var F=s.bas_1,p=F.${slotBattles}.${battles}.${get}(id);if(!p)return null;var m=F.${slotMaps}.${maps[1]}.${get}(p.${mapId});return m?m.${md[1]}:null},`
    // friends per battle and team, for the battle list: [{battle, a, b, none}]
    + `friendTeams:function(s){var F=s.bas_1,B=F.${slotBattles};if(!B.${loaded})return null;var fr=F.${slotFriends}.${fr[1]},out=[];`
    + `for(var it=B.${users}.${entries}().${iter}();it.${hasNext}();){var e=it.${next}(),r=null;`
    + `for(var j=e.${value}().${iter}();j.${hasNext}();){var u=j.${next}();if(!fr.${contains}(u))continue;r=r||{battle:e.${key}(),a:0,b:0,none:0};`
    + `var tm=B.${usersTeam}.${get}(u),n=tm?tm.${enumName}:null;"TEAM_A"===n?r.a++:"TEAM_B"===n?r.b++:r.none++}if(r)out.push(r)}return out},`
    // (diagnostics for the log: battles with players, players in them, friends)
    + `battleStats:function(s){var F=s.bas_1,B=F.${slotBattles},r={loaded:!!B.${loaded},battles:0,players:0,friends:0,sample:null};`
    + `for(var it=B.${users}.${entries}().${iter}();it.${hasNext}();){var e=it.${next}();r.battles++;for(var j=e.${value}().${iter}();j.${hasNext}();){var u=j.${next}();r.players++;if(!r.sample)r.sample=u}}`
    + `for(var k=F.${slotFriends}.${fr[1]}.${iter}();k.${hasNext}();){var f=k.${next}();r.friends++;if(!r.friend)r.friend=f}return r},`;
}

/*
 * The garage's items for the client (garage search, the Paints card): Garage(itemsOnDepot = owned,
 * itemsOnMarket = buyable, ...) of GarageItem(id, name, category, ...), and the game's own
 * GoToGarageAndSelectItem(category, itemId). Names read from the toStrings; '' if anything is missing.
 */
function garageApi(code, api) {
  const { N, esc, all, one, keyNear, iter, hasNext, next, enumName, entries, value } = api;
  // (Garage.items = GarageItemsState(itemsByBase): the garage screen's own GarageItems, by base item)
  const g = one(`return"Garage\\(itemsOnDepot="\\+${N}\\(this\\.(${N})\\)\\+", itemsOnMarket="\\+${N}\\(this\\.(${N})\\)[^;]*?, items="\\+this\\.(${N})\\.toString\\(\\)`);
  const gs = one(`return"GarageItemsState\\(itemsByBase="\\+${N}\\(this\\.(${N})\\)`);
  const gi = code.indexOf('return"GarageItem(id=');
  const go = one(`\\((${N})\\)\\.toString=function\\(\\)\\{return"GoToGarageAndSelectItem\\(category=`);
  if (!g || !gs || gi < 0 || !go) return '';
  // an itemsByBase entry is a group: its list of GarageItems (the modifications), as the game reads it
  const grp = one(`${N}\\(this\\.${esc(gs[1])},t\\.${N}\\)\\.(${N})(?![\\w$(])`);
  if (!grp) return '';
  const slots = new Set(all(`\\.bas_1\\.(${N})\\.${esc(g[1])}[^\\w$]`).map((m) => m[1]));
  if (slots.size !== 1) return '';
  const slot = [...slots][0];
  // GarageItem's fields by their labels
  const ts = code.slice(gi, code.indexOf('"}', gi));
  const f = {};
  for (const m of ts.matchAll(new RegExp(`(?:\\(|, )(\\w+)="\\+(?:${N}\\()?this\\.(${N})`, 'g'))) f[m[1]] = m[2];
  const need = ['id', 'name', 'category', 'viewCategory', 'preview', 'owned', 'mounted', 'description', 'properties', 'rarity', 'visible', 'secret'];
  if (need.some((k) => !f[k])) return '';
  const goKey = keyNear(go[1]);
  if (!goKey) return '';
  // (the plain "go to a screen", which remembers the screen you leave for back: GoToGarageAndSelectItem doesn't)
  const gt = one(`\\((${N})\\)\\.toString=function\\(\\)\\{return"GoTo\\(screen=`);
  const gtKey = gt && keyNear(gt[1]);
  if (!gtKey) return '';
  // (the menu items' own "load, then go": the game's loading screen meanwhile, however long it takes)
  const gl = one(`\\((${N})\\)\\.toString=function\\(\\)\\{return"GoToWithLoader\\(onLoaded=`);
  const glKey = gl && keyNear(gl[1]);
  if (!glKey) return '';
  const en = (v) => `(${v}?${v}.${enumName}:null)`;
  // A protection's type ("Mine resistance"), as its garage screen reads it: GarageItem.upgradeableParams
  // (UpgradableItemParams) -> its properties -> each one's key -> itemPropertyParams.get(key)
  // (ItemPropertyParams).name. Optional: without it the search goes by name only.
  let types = '[]';
  const tp = one(`var (${N})=t\\.${N}\\.${N}\\.(${N}),(${N})=${N}\\(\\1\\.(${N})\\),(${N})=null==\\3\\?null:\\3\\.(${N})\\(\\);if\\(null==\\5\\);else\\{var ${N}=\\1\\.(${N})\\.(${N})\\(\\5\\)`);
  const ipName = one(`return"ItemPropertyParams\\(sortIndex="\\+this\\.${N}\\+", name="\\+this\\.(${N})\\+`);
  if (tp && ipName && f.upgradeableParams === tp[2]) {
    types = `(function(p){var o=[];if(!p||${en(`x.${f.category}`)}!=="RESISTANCE_MODULE")return o;try{for(var it=p.${tp[4]}.${iter}();it.${hasNext}();){`
      + `var q=p.${tp[7]}.${tp[8]}(it.${next}().${tp[6]}());if(q&&q.${ipName[1]})o.push(q.${ipName[1]})}}catch(e){}return o})(x.${f.upgradeableParams})`;
  }
  // Level as the carousel card shows it ("MK1-0", "LVL-16", "MAX"): the card's own code right around
  // its "MAX": upgradeableParams.<isMax>(), else modification.<index> (0 = MK1) and upgradeableParams.<currentLevel>.
  // Optional: without it the suggestions show no level.
  let lvl = '';
  const lv = one(`if\\(${N}\\.(${N})\\.(${N})\\(\\)&&null==t\\.${N}\\.${N}\\.${N}\\(\\)\\)\\{[^{}]*?\\.paq\\("MAX"\\)\\}else\\{[^{}]*?var (${N})=${N}\\.(${N}),(${N})=null==\\3\\?null:\\3\\.(${N}),(${N})=null==\\5\\?0:\\5,${N}=${N}\\.\\1\\.(${N});`);
  if (lv && lv[1] === f.upgradeableParams && lv[4] === f.modification) {
    lvl = `,level:(function(p){try{return p?p.${lv[8]}:null}catch(e){return null}})(x.${f.upgradeableParams})`
      + `,maxLevel:(function(p){try{return p?!!p.${lv[2]}():false}catch(e){return false}})(x.${f.upgradeableParams})`
      + `,mod:(x.${f.modification}?x.${f.modification}.${lv[6]}:null)`;
  }
  // (a paint marked with the star in the garage: GarageItem's "favorite"; optional)
  const fav = f.favorite ? `,favorite:!!x.${f.favorite}` : '';
  // (its place in the garage's order: the supplies' pictures for the end screen by order if names don't match)
  const pos = f.position ? `,position:x.${f.position}` : '';
  const item = `{item:x,id:x.${f.id},name:x.${f.name},category:${en(`x.${f.category}`)},owned:!!x.${f.owned},mounted:!!x.${f.mounted},`
    + `preview:x.${f.preview},description:x.${f.description},properties:x.${f.properties},rarity:${en(`x.${f.rarity}`)},visible:x.${f.visible},secret:!!x.${f.secret},types:${types}${lvl}${fav}${pos}}`;
  // itemsByBase: base -> a GarageItem or a list of them (modifications)
  const presets = garagePresetApi(code, api, slot, f);
  return (presets ? presets.methods : '')
    + `garageItems:function(s,details){var G=s.bas_1.${slot},S=G&&G.${g[3]},M=S&&S.${gs[1]};if(!M)return null;var out=[],add=function(x){if(x&&x.${f.id}!==undefined){var row=${item};${presets ? presets.details : ''}out.push(row)}};`
    + `for(var it=M.${entries}().${iter}();it.${hasNext}();){var entry=it.${next}(),v=entry.${value}(),l=v&&v.${grp[1]};if(l&&typeof l.${iter}==="function"){for(var j=l.${iter}();j.${hasNext}();)add(j.${next}())}else add(v)}return out},`
    + `garageGo:function(it){return new X.${goKey}(it.${f.viewCategory},it.${f.id})},goTo:function(screen){return new X.${gtKey}(screen,!0)},goLoad:function(go,load,loaded){return new X.${glKey}(go,load,loaded)},`
    + `garageDebug:function(s){var G=s.bas_1.${slot},S=G&&G.${g[3]};return{g:G,items:S,map:S&&S.${gs[1]}}},`;
}

// Optional, independently of garage search. Resolve only the garage's preview and equip actions.
// The reducer handles three unnamed actions between GarageItemMounted's unmount branch and
// GarageApplyResistanceMount. The two skin actions also occur together in the skin picker.
function garagePresetApi(code, { N, esc, one, keyNear, iter, hasNext, next, entries, key, value, get }, slot, f) {
  const fields = name => {
    const body = one(`return"${name}\\(([^;{}]*?)\\+"\\)"\\}`);
    if (!body) return {};
    return Object.fromEntries([...body[1].matchAll(new RegExp(`(\\w+)="\\+(?:${N}\\()?this\\.(${N})`, 'g'))].map(m => [m[1], m[2]]));
  };
  const g = fields('Garage'), d = fields('GarageDevice'), map = fields('Devices').baseItemIdToDevices;
  if (!map || !g.devices || !g.waitServerItemMount || !g.unlockedProtectionSlots || !g.delayMountTimeMs || !g.isLoaded
    || !['id', 'installed', 'name', 'infinityLifetimeItem'].every(k => d[k])
    || !['mountIndex', 'mountable', 'mountedSkin', 'mountedShotSkin', 'availableSkins', 'availableShotSkins'].every(k => f[k])) return null;
  const cls = name => one(`\\((${N})\\)\\.toString=function\\(\\)\\{return"${name}\\(`)?.[1];
  const apply = cls('GarageApplyResistanceMount');
  if (!apply) return null;
  const branch = `else if\\(t instanceof (${N})\\)${N}=${N}\\.${N}\\([^;{}]{1,200}\\);`;
  const actions = one(branch.repeat(4) + `else if\\(t instanceof ${esc(apply)}\\)`);
  if (!actions) return null;
  const [, remove, , skin, shot] = actions;
  const pair = name => `function ${esc(name)}\\(t,n\\)\\{${N}\\.call\\(this,n\\.${esc(f.id)}\\),this\\.${N}=t,this\\.${N}=n\\}`;
  if (!one(pair(shot) + pair(skin))) return null;
  const names = { mount: cls('GarageItemMounted'), remove, skin, shot, protect: cls('GarageResistanceMount'),
    clear: cls('GarageResistanceUnMount'), insert: cls('GarageInsertDeviceClientAndServer'), detach: cls('GarageRemoveDevice'),
    preview: cls('SetFromCacheOrRequest'), request: cls('RequestItem3DPart'), reset: cls('ResetItem3dModelActionCache') };
  const keys = Object.fromEntries(Object.entries(names).map(([k, v]) => [k, v && keyNear(v)]));
  if (!Object.values(keys).every(Boolean)) return null;
  // The garage uses the same URL getter for SVG device icons, shot swatches
  // and WebP skin renders. Keep pictures optional across game updates.
  const image = one(`\\.(${N})=function\\(\\)\\{return ${N}\\(${N}\\(\\)\\)\\.${N}\\(this\\)\\+"/image\\.svg"\\}`)?.[1];
  const imageUrl = image && d.previewImage && code.includes(`.${d.previewImage}.${image}()`)
    ? `x&&typeof x.${image}==="function"?x.${image}():null` : 'null';
  const list = `function(l,fn){var a=[];if(l)for(var j=l.${iter}();j.${hasNext}();)a.push(fn(j.${next}()));return a}`;
  return {
    details: `if(details){row.base=entry.${key}();row.slot=x.${f.mountIndex};row.mountable=x.${f.mountable};`
      + (f.skinPreview ? `if(row.category==="SKIN")row.skinPreview=x.${f.skinPreview};` : '')
      + `if(row.category==="WEAPON"||row.category==="ARMOR"){var collect=${list};row.skin=x.${f.mountedSkin};row.shot=x.${f.mountedShotSkin};`
      + `row.skins=collect(x.${f.availableSkins},String);row.shots=collect(x.${f.availableShotSkins},String);`
      + `var devices=G.${g.devices}.${map}.${get}(row.base);row.devices=devices&&collect(devices,function(z){return {device:z,id:z.${d.id},name:z.${d.name},installed:z.${d.installed},owned:z.${d.infinityLifetimeItem},preview:${d.previewImage ? 'z.' + d.previewImage : 'null'}}})}}`,
    methods: `garageStatus:function(s){var G=s.bas_1.${slot},collect=${list};return {loaded:G.${g.isLoaded},slots:G.${g.unlockedProtectionSlots},delay:Number(G.${g.delayMountTimeMs}),`
      + `augmentsLoaded:G.${g.devices}.${map}.${entries}().${iter}().${hasNext}(),`
      + `waiting:collect(G.${g.waitServerItemMount}.${entries}(),function(e){return e.${value}()}).some(Boolean)}},`
      + `garagePreview:function(x){return new X.${keys.preview}(x,new X.${keys.request}(x.${f.id}))},`
      + `garageImageUrl:function(x){return ${imageUrl}},`
      + `garageEquip:function(k,x,y){switch(k){` + Object.entries(keys).filter(([k]) => !['preview', 'request'].includes(k))
        .map(([k, v]) => `case "${k}":return new X.${v}(x,y);`).join('') + 'default:throw Error("Unknown garage action")}},',
  };
}

// Tab and the screen router share a module. Reuse Tab's own base-ID choices
// and image getters there, including its default device. No hardcoded asset
// hashes, garage access or need to have opened Tab before the battle ended.
function endEquipmentIcons(code, { N, esc, one, loop }) {
  const fields = name => {
    const start = code.indexOf(`"${name} ["`);
    if (start < 0) return {};
    const body = code.slice(start, start + 500).split('"]"}')[0];
    return Object.fromEntries([...body.matchAll(/"(\w+) = "\+(?:[\w$]+\()?this\.([\w$]+)/g)].map(m => [m[1], m[2]]));
  };
  const { resistanceProperty: type, resistanceInPercent: amount } = fields('TankResistance');
  if (!type || !amount) return '';
  const icon = one(`"url\\("\\+(${N}\\.${N})\\(${N}\\.${esc(type)}\\)\\+"\\)"`);
  if (!icon) return '';
  const tab = code.slice(icon.index, icon.index + 8000);
  const tank = fields('TankInfoCC');
  const part = name => {
    const base = tank[name + 'BaseId'], device = tank[name + 'DeviceId'];
    if (!base || !device) return '';
    // Tab's local variable names can change even between two builds with
    // identical game data. Capture each binding and verify its repeated uses.
    const choice = test => `${N}\\(${test},${N}\\(\\)\\.${N}\\)\\?${N}\\(\\):`;
    const image = new RegExp(`\\.${esc(base)};null==(?<item>${N})\\|\\|${N}\\(${N},new ${N}\\(${N}\\(\\((?<expr>(?<out>${N})=`
      + choice(`(?<test>${N})=\\k<item>`) + `(?:${choice('\\k<test>')})+${N}\\(\\),${N}\\.${N}\\(\\k<out>\\))\\)\\)\\)\\)`, 'g');
    const aug = new RegExp(`\\.${esc(device)};${N}\\(${N},new ${N}\\(${N}\\((?<expr>${N}\\(null==(?<id>${N})\\?new ${N}\\(-1,-1\\):\\k<id>\\))\\)\\)\\)`, 'g');
    const images = [...tab.matchAll(image)], augs = [...tab.matchAll(aug)];
    if (images.length !== 1 || augs.length !== 1) return '';
    const { item, out, test, expr } = images[0].groups, { id, expr: deviceExpr } = augs[0].groups;
    if (new Set([item, out, test, id, 'row']).size !== 5) return '';
    return `if(a&&a.${base}!=null){try{(function(${item},${id}){var ${test},${out};row.${name}Device=String(${id});`
      + `row.${name}Icon=(${expr});row.${name}DeviceIcon=${deviceExpr}})(a.${base},a.${device})}catch(_){}}`;
  };
  return part('weapon') + part('hull')
    + `if(b){try{var mods=[];${loop('m', 'b', `mods.push({type:String(m.${type}),amount:m.${amount},icon:${icon[1]}(m.${type})});`)}row.modules=mods}catch(_){}}`;
}

/*
 * The current battle for the match history (window.__tkNav.matchSnap(store)): BattleStatistics (map,
 * mode, format, team scores, limit), BattleUsers (per player: name, clan, rank, team, GS and the
 * score / kills / deaths stats) and BattleResult (the end: rewards per player). Everything is read
 * the way the game's own end-of-battle table reads it (its builder: "for(var r=t.bas_1.<users>.<uids>,
 * ...,f=t.bas_1.<result>.<rewards>...)"), and each slot is checked against its class's toString.
 * Ids, Longs and enums come back raw; the page turns them into text and numbers. '' if anything is
 * missing (no history then).
 */
function matchApi(code, { N, esc, all, one, iter, hasNext, next, enumName, entries, key, value, get, bf }) {
  const fields = (cls) => {
    const i = code.indexOf(`return"${cls}(`);
    if (i < 0) return null;
    const ts = code.slice(i, code.indexOf('"}', i));
    const f = {};
    for (const m of ts.matchAll(new RegExp(`(?:\\(|, )(\\w+)="\\+(?:${N}\\()?this\\.(${N})`, 'g'))) f[m[1]] = m[2];
    return f;
  };
  const S = fields('BattleStatistics'), U = fields('BattleUsers'), R = fields('BattleResult');
  if (!S || !U || !R) return '';
  // (local names are the minifier's and change with game updates: named groups + back references)
  const b = (name) => `t\\.bas_1\\.\\k<${name}>`;
  const t = one(`for\\(var (?<lU>${N})=t\\.bas_1\\.(?<slotU>${N})\\.(?<uids>${N}),${N}=${b('slotU')}\\.(?<clans>${N}),${N}=${b('slotU')}\\.(?<teams>${N}),`
    + `(?<lS>${N})=${b('slotU')}\\.(?<stats>${N}),(?<lG>${N})=${b('slotU')}\\.(?<gs>${N}),${N}=${b('slotU')}\\.(?<ranks>${N}),${N}=${b('slotU')}\\.${N},`
    + `${N}=t\\.bas_1\\.(?<slotS>${N})\\.(?<isMM>${N}),${N}=t\\.bas_1\\.${N}\\.${N}\\(\\),${N}=t\\.bas_1\\.(?<slotMe>${N})\\.${N},(?<lF>${N})=t\\.bas_1\\.(?<slotR>${N})\\.(?<rewards>${N}),`
    + `${N}=${N}\\(${N}\\(\\k<lF>,10\\)\\),(?<lW>${N})=\\k<lF>\\.${N}\\(\\);\\k<lW>\\.${N}\\(\\);\\)\\{var (?<lP>${N})=\\k<lW>\\.${N}\\(\\),(?<lD>${N})=${N}\\(\\k<lS>,\\k<lP>\\.(?<rid>${N})\\),`
    + `${N}=\\k<lD>\\.(?<deaths>${N}),${N}=\\k<lD>\\.(?<kills>${N}),[^,]*?,${N}=\\k<lP>\\.\\k<rid>,${N}=${N}\\(\\k<lU>,\\k<lP>\\.\\k<rid>\\),${N}=\\k<lP>\\.(?<cr1>${N})\\+\\k<lP>\\.(?<cr2>${N})\\|0,`
    + `${N}=\\k<lD>\\.(?<score>${N}),(?<lQ>${N})=\\k<lG>\\.${N}\\(\\k<lP>\\.\\k<rid>\\),${N}=null==\\k<lQ>\\?0:\\k<lQ>,${N}=\\k<lP>\\.(?<stars>${N}),[^;]*?,`
    + `${N}=${N}\\(\\k<lP>\\.\\k<rid>,${b('slotMe')}\\.(?<meId>${N})\\)`);
  if (!t) return '';
  const { slotU, uids, clans, teams, stats, gs, ranks, slotS, isMM, slotMe, slotR, rewards, rid, deaths, kills, cr1, cr2, score, stars, meId } = t.groups;
  // (each slot is what it should be: its fields as its class's toString names them)
  if (U.uids !== uids || U.clanTags !== clans || U.teams !== teams || U.stats !== stats || U.gearScores !== gs || U.ranks !== ranks) return '';
  if (S.isMMBattle !== isMM || R.rewards !== rewards) return '';
  const need = ['battleId', 'mapName', 'mode', 'score', 'fund', 'scoreLimit', 'remainingTimeInSec', 'roundStarted', 'customBattleName', 'battleFormat', 'mapNameWithoutMode'];
  if (need.some((k) => !S[k]) || !U.onlineUsers || !R.hasBattleResult) return '';
  // is a player still in the battle: the game's own check on onlineUsers
  const onl = all(`t\\.bas_1\\.${esc(slotU)}\\.${esc(U.onlineUsers)}\\.(${N})\\(`);
  const has = onl.length && onl.every((m) => m[1] === onl[0][1]) ? onl[0][1] : null;
  const en = (v) => `(${v}&&${v}.${enumName}!==undefined?${v}.${enumName}:${v})`;
  const loop = (v, of, body) => `for(var ${v}i=${of}.${iter}();${v}i.${hasNext}();){var ${v}=${v}i.${next}();${body}}`;
  // you (the account switcher): the game's User (id, uid = your name, clan tag, rank) in the same slot
  const Me = fields('User');
  const meApi = Me && Me.id === meId && Me.uid && Me.clanTag && Me.rank
    // (score = the experience points: the account switcher sorts by them, 0.2.18)
    ? `me:function(s){var u=s.bas_1.${slotMe};return u&&null!=u.${Me.id}&&u.${Me.uid}?{id:u.${Me.id},name:u.${Me.uid},clan:u.${Me.clanTag},rank:u.${Me.rank}${Me.score ? `,score:u.${Me.score}` : ''}}:null},`
    : '';
  // The garage overview gets the equipped scores from User. GarageItem has no GS.
  const gearApi = Me && Me.id === meId && ['isUserPropertiesLoaded', 'gearScore', 'weaponGS', 'hullGS', 'droneGS', 'bazookaGS', 'resistanceGS'].every(k => Me[k])
    ? `garageScores:function(s){var u=s.bas_1.${slotMe};return u&&u.${Me.isUserPropertiesLoaded}?{total:u.${Me.gearScore},WEAPON:u.${Me.weaponGS},ARMOR:u.${Me.hullGS},`
      + `DRONE:u.${Me.droneGS},BAZOOKA:u.${Me.bazookaGS},modules:u.${Me.resistanceGS}}:null},`
    : '';
  // The results board lacks Tab's equipment. Only resolve it on request,
  // walking the full stats map (including players who left), never matchSnap.
  const equipmentApi = U.tankInfo && U.tankResistance
    ? `endEquipment:function(s){var F=s&&s.bas_1,U=F&&F.${slotU},out=[];if(!U||!U.${stats})return out;`
      + `var t=U.${U.tankInfo},r=U.${U.tankResistance};`
      + loop('p', `U.${stats}.${entries}()`, `var k=p.${key}(),a=t&&t.${get}(k),b=r&&r.${get}(k);`
        + 'var row={id:String(k)};out.push(row);'
        + endEquipmentIcons(code, { N, esc, one, loop }))
      + 'return out},'
    : '';
  // The online set and name map are replaced on roster changes. Reuse the
  // snapshot across score, clock and damage updates (including with Tab shut).
  return meApi + gearApi + equipmentApi + `awayRoster:function(s,r){var F=s.bas_1,S=F.${slotS},U=F.${slotU},W=F.${slotR};`
    + `if(!S||!U||S.${isMM}||null==S.${S.battleId}||W&&W.${R.hasBattleResult})return null;`
    + `var id=S.${S.battleId},on=U.${U.onlineUsers},names=U.${uids};if(r&&r.battle===id&&r.on===on&&r.names===names)return r;`
    + `var pl=[];${loop('k', 'on', `pl.push({id:k,name:names.${get}(k)})`)}return{battle:id,on:on,names:names,players:pl}},`
    // The clock doesn't need scores, rewards or a walk of every player's statistics.
    + `battleClock:function(s){var F=s.bas_1,S=F.${slotS},W=F.${slotR};return !S||null==S.${S.battleId}?null:`
    + `{battle:S.${S.battleId},done:!!(W&&W.${R.hasBattleResult}),mode:${en(`S.${S.mode}`)}}},`
    + `matchSnap:function(s){var F=s.bas_1,S=F.${slotS},U=F.${slotU},W=F.${slotR};if(!S||!U||null==S.${S.battleId})return null;`
    + `var me=F.${slotMe}.${meId},done=!!(W&&W.${R.hasBattleResult}),rw={},pl=[],ts={};`
    + `if(done&&W.${rewards}){${loop('p', `W.${rewards}`, `rw[String(p.${rid})]={cr:(+p.${cr1}||0)+(+p.${cr2}||0),stars:p.${stars}}`)}}`
    + `if(S.${S.score}){${loop('e', `S.${S.score}.${entries}()`, `ts[String(${en(`e.${key}()`)})]=e.${value}()`)}}`
    + `${loop('e', `U.${stats}.${entries}()`, `var k=e.${key}(),d=e.${value}(),r=rw[String(k)];`
      + `pl.push({id:k,name:U.${uids}.${get}(k),clan:U.${clans}.${get}(k),rank:U.${ranks}.${get}(k),team:${en(`U.${teams}.${get}(k)`)},gs:U.${gs}.${get}(k),`
      + `score:d?d.${score}:0,kills:d?d.${kills}:0,deaths:d?d.${deaths}:0,cr:r?r.cr:null,stars:r?r.stars:null,`
      + `me:k===me||!!(k&&k.equals&&k.equals(me)),online:${has ? `!!U.${U.onlineUsers}.${has}(k)` : '!0'}})`)}`
    + `var fm=S.${S.battleFormat};`
    + `return{battle:S.${S.battleId},map:S.${S.mapName},mapShort:S.${S.mapNameWithoutMode},mode:${en(`S.${S.mode}`)},mm:!!S.${isMM},`
    // (in a battle the format is its name as text, e.g. "Railgun Master"; a BattleFormat object elsewhere)
    + `custom:S.${S.customBattleName},formatId:fm&&typeof fm==="object"?fm.${bf[1]}:null,formatName:typeof fm==="string"?fm:fm?fm.${bf[2]}:null,limit:S.${S.scoreLimit},`
    + `timeLeft:S.${S.remainingTimeInSec},started:!!S.${S.roundStarted},fund:S.${S.fund},done:done,teams:ts,players:pl}},`;
}

/*
 * The players' context menu (right-click on a name: friends list, chat, ...): a "Go to battle"
 * item first, under the name, when the client knows that player's battle
 * (window.__tkHud.menuBattle(userId) returns { text, click } or nothing).
 */
const FRIEND_MENU_PATCHES = [{
  /*
   * Your own battle stats (end screen, match history), two hooks:
   * 1) damage dealt: the server tells the shooter every hit it lands (DamageIndicator model,
   *    showDamageForShooter(damages: List<TargetTankDamage [critical, damageAmount, fatal ...]>)): the list goes
   *    to __tkHud.dmgOut with the field names read from TargetTankDamage's toString.
   * 2) distance: the game's debug console command "position" ("Local tank position: ...", group CTest) shows
   *    how to read your tank's position (that command is only registered in test builds). Its reading is set
   *    up where the battle takes your tank ("onTankPossessed", every spawn; same module): window.__tkPos()
   *    (a vector, game units) for that tank.
   */
  id: 'myStats',
  label: 'Your battle stats (damage dealt, distance)',
  apply(code) {
    if (code.includes('window.__tkPos=') || code.includes('__tkHud.dmgOut(')) return { matches: 0 };
    const N = '[\\w$]+';
    const all = (re) => [...code.matchAll(new RegExp(re, 'g'))];
    const one = (re) => { const m = all(re); return m.length === 1 ? m[0] : null; };
    const dmg = one(`var (${N})=function\\(t\\)\\{var n=t\\.${N};if\\(null!=n\\)return n;${N}\\("_showDamageForShooter_damagesCodec"\\)\\}\\(this\\)\\.${N}\\(n\\);(?=this\\.${N}\\()`);
    const td = one(`"TargetTankDamage \\[";return[^;]*?"critical = "\\+this\\.(${N})\\+[^;]*?"damageAmount = "\\+this\\.(${N})\\+[^;]*?"fatal = "\\+this\\.(${N})\\+`);
    const pos = one(`(?<=[,;])(${N}\\(${N}\\(\\)\\)\\.${N}\\("position","CTest","",\\(t=this,n=function\\(n\\)\\{return function\\(t,n\\)\\{var i,r=(${N})\\(t\\)\\.(${N}),e=null==\\(i=null==r\\?null:(${N})\\(new (${N}),r\\)\\.(${N})\\)\\?null:i\\.${N}\\(0\\);n\\.${N}\\("Local tank position: "\\+e\\))`);
    if (!dmg || !td || !pos) return { matches: 0 };
    // (0.2.15, multi-hits: the indicator's type (DAMAGE / HEAL / DEBUG_INFO) and the target's getter; optional)
    const tdx = one(`"TargetTankDamage \\[";return[^;]*?"damageIndicatorType = "\\+this\\.(${N})\\.toString\\(\\)\\+[^;]*?"target = "\\+${N}\\(this\\.(${N})\\(\\)\\)`);
    const [, list] = dmg;
    const [, crit, amount, fatal] = td;
    const [, , , tank, comp, Cls, vec] = pos;
    // where the battle takes your tank: "(i=t).<tank>=r.<entity>,..." in the onTankPossessed handler
    const esc = (x) => x.replace(/\$/g, '\\$');
    const own = one(`\\(i=t\\)\\.${esc(tank)}=r\\.(${N}),(?=[^;]{0,80}?\\};return n\\.callableName="onTankPossessed")`);
    if (!own) return { matches: 0 };
    // (the same module: the command's names are valid there)
    const modOf = (at) => { const m = [...code.slice(0, at).matchAll(/[,{](\d+):\((?:t,n,i|t,n|t)\)=>\{/g)].pop(); return m ? m[1] : null; };
    if (modOf(own.index) !== modOf(pos.index)) return { matches: 0 };
    // 3) your HP (damage taken, health restored; optional): the own HP bar follows a health event,
    //    "function(n){var i=t.<bar>;return null==i||i.<set>(n.<health>/<hc>(t).<max>),<Unit>}"
    const hp = one(`function\\(n\\)\\{var i=t\\.${N};return (?=null==i\\|\\|i\\.${N}\\(n\\.(${N})\\/(${N})\\(t\\)\\.(${N})\\),${N}\\})`);
    // 4) your tank alive or not (optional; 0.2.8): the same HP bar follows the client tank state,
    //    "function(n){return t.<x>.<set>(1,!<alive>(n.<state>)),<Unit>}", <alive> = state is SEMI_ACTIVE / ACTIVE /
    //    TELEPORT (three equals). The full HP of a respawn came before onTankPossessed and counted as health restored
    //    (one tank's worth per death): while dead, rises don't count.
    let alive = null;
    if (hp) {
      const near = [...code.slice(Math.max(0, hp.index - 2500), hp.index).matchAll(new RegExp(`function\\(n\\)\\{return (?=t\\.${N}\\.${N}\\(1,!(${N})\\(n\\.(${N})\\)\\),${N}\\})`, 'g'))];
      const m = near.length ? near[near.length - 1] : null;
      if (m && new RegExp(`function ${esc(m[1])}\\(t\\)\\{return t\\.equals\\(${N}\\(\\)\\)\\|\\|t\\.equals\\(${N}\\(\\)\\)\\|\\|t\\.equals\\(${N}\\(\\)\\)\\}`).test(code)) {
        alive = { at: Math.max(0, hp.index - 2500) + m.index + m[0].length, fn: m[1], state: m[2] };
      }
    }
    // (a killing hit counts in full, as the server reports it: what the target had left isn't known to your
    // client: the health setter runs for your own tank only (tested 0.1.174), enemy health is never sent)
    // 5) (0.2.14) The handlers above belong to the bar OVER a tank (one per tank: teammates' health came in too, damage
    //    taken came out about double). They only give the alive check (<alive>). The hooks go into the battle's supplies
    //    component instead, which is added to YOUR tank only (with the one that tells the DM box who you are) and gets
    //    the same health and tank state events: its low-health hint "function(n){return <x>(t)&&n.<health>>0&&
    //    n.<health><.25*t.<max>&&..." (max = your tank's max HP, set by o12a-like setter), its state handler
    //    "...}(t,n),t.<state>=n.<value>,..." in the 1500 characters before.
    let mine = null;
    if (hp && alive) {
      const lo = all(`function\\(t\\)\\{return function\\(n\\)\\{return (?=${N}\\(t\\)&&n\\.(${esc(hp[1])})>0&&n\\.\\1<\\.25\\*t\\.(${N})&&)`);
      if (lo.length === 1) {
        const from = Math.max(0, lo[0].index - 1500);
        const st = [...code.slice(from, lo[0].index).matchAll(new RegExp(`\\}\\(t,n\\),(?=t\\.${N}=n\\.(${N}),)`, 'g'))];
        if (st.length === 1) mine = { hpAt: lo[0].index + lo[0][0].length, max: lo[0][2], stAt: from + st[0].index + st[0][0].length, value: st[0][1] };
      }
    }
    const edits = [
      { at: dmg.index + dmg[0].length,
        text: `window.__tkHud&&window.__tkHud.dmgOut&&window.__tkHud.dmgOut(${list},{amount:${JSON.stringify(amount)},crit:${JSON.stringify(crit)},fatal:${JSON.stringify(fatal)}${tdx ? `,type:${JSON.stringify(tdx[1])},target:${JSON.stringify(tdx[2])}` : ''}});` },
      ...(mine ? [{ at: mine.hpAt, text: `(window.__tkHud&&window.__tkHud.myHp&&window.__tkHud.myHp(n.${hp[1]},t.${mine.max})),` },
        { at: mine.stAt, text: `(window.__tkHud&&window.__tkHud.myAlive&&window.__tkHud.myAlive(${alive.fn}(n.${mine.value}),String(n.${mine.value}))),` }] : []),
      { at: own.index + own[0].length,
        text: `(window.__tkPos=function(e){return function(){return null==e?null:${comp}(new ${Cls},e).${vec}}}(r.${own[1]})),`
          + '(window.__tkHud&&window.__tkHud.mySpawn&&window.__tkHud.mySpawn()),' },
    ];
    for (const e of edits.sort((x, y) => y.at - x.at)) code = code.slice(0, e.at) + e.text + code.slice(e.at);
    return { matches: 1, code };
  },
}, {
  /*
   * The battle chat on the end screen. The battle's own screen router (State(currentScreen, ...)) shows the
   * HUD (with the chat) for the battle screen and only the results component for the "BattleResult" screen:
   * the chat went away with the HUD. Its results branch now renders the HUD as well, exactly as the battle
   * screen does (before the results: they lie on top and keep their keys), while __tkHud.endChat() says so
   * (setting endScreen): the chat with its layout, the chat log. The client's CSS shows only the chat parts
   * of it while the results are up (preload.js myStatsPanel).
   */
  id: 'endChat',
  label: 'Battle chat on the end screen',
  apply(code) {
    if (code.includes('__tkHud.endChat()')) return { matches: 0 };
    const N = '[\\w$]+';
    const esc = (x) => x.replace(/\$/g, '\\$');
    const all = (re) => [...code.matchAll(new RegExp(re, 'g'))];
    const one = (re) => { const m = all(re); return m.length === 1 ? m[0] : null; };
    // the router's branches: ... else if(i instanceof <BattleResult>){var h=Ln(<results>);t.uaq(h,<props>)}
    // ... else{var a=Ln(<HUD>);t.uaq(a,<props>)}}
    // the "BattleResult" screen class and its export key; the router's module imports it as its branch's class
    // (patch battleList adds a branch after that one)
    const br = one(`function (${N})\\(\\)\\{${N}=this,${N}\\.call\\(this\\),this\\.${N}="BattleResult"\\}`);
    const key = br && one(`t\\.\\$_\\$\\.(${N})=${esc(br[1])}[,;}]`);
    if (!key) return { matches: 0 };
    const isResult = (m) => new RegExp(`[,{ (]${esc(m[1])}=${N}\\.\\$_\\$\\.${esc(key[1])}[,;)]`).test(code.slice(Math.max(0, m.index - 400000), m.index));
    // (local names are the minifier's: rt = [, class, local, element fn, add])
    const cands = all(`\\}else if\\(i instanceof (${N})\\)\\{var (${N})=(${N})\\(${N}\\);t\\.(${N})\\(\\2,${N}\\)\\}(?=else)`).filter(isResult)
      .map((m) => Object.assign([m[0], m[1], m[3], m[4]], { index: m.index }));
    if (cands.length !== 1) return { matches: cands.length };
    const rt = cands[0];
    // the HUD: the router's last (default) branch, right after
    const hb = new RegExp(`\\}else\\{var (${N})=${esc(rt[2])}\\((${N})\\);t\\.${esc(rt[3])}\\(\\1,(${N})\\)\\}\\}`).exec(code.slice(rt.index, rt.index + 3000));
    if (!hb) return { matches: 0 };
    const [, , hudCls, hudProps] = hb;
    // The chat's store connection keeps "input active" only while the battle isn't in auto-pause
    // ("isInputActive = isInputActive && !BattlePauseState.inAutoPauseMode && ..."): on the results screen the
    // battle is in auto-pause, so the chat closed again on the next store update (the one its own opening
    // causes). While the results are up (BattleResult.hasBattleResult) and the end screen's chat is on, auto-pause
    // doesn't close it. (Fields checked against their classes' toStrings.)
    const pz = one(`i\\.isInputActive=!0===i\\.isInputActive&&!t\\.bas_1\\.(${N})\\.(${N})&&\\(`);
    const pzName = one(`return"BattlePauseState\\(inAutoPauseMode="\\+this\\.(${N})`);
    const brName = one(`return"BattleResult\\(hasBattleResult="\\+this\\.(${N})`);
    const brSlots = new Set(all(`\\.hasBattleResult=t\\.bas_1\\.(${N})\\.(${N})[,;]`).map((m) => `${m[1]}.${m[2]}`));
    if (!pz || !pzName || !brName || pz[2] !== pzName[1] || brSlots.size !== 1) return { matches: 0 };
    const brSlot = [...brSlots][0];
    if (brSlot.split('.')[1] !== brName[1]) return { matches: 0 };
    // The battle view keeps being drawn behind the results (the chat's lines are drawn on it too): the game
    // stops drawing when a store watcher ("hidden or not in the foreground" -> inBackgroundState) says so; on the
    // results screen it did. While the results are up (and the end screen is on) that watcher sees the battle
    // as shown and in the foreground. (Fields checked: BattleViewState isHidden, Screen foreground.)
    const gt = one(`function ${N}\\(t,n\\)\\{return new ${N}\\(t\\.bas_1\\.(${N})\\.(${N}),!t\\.bas_1\\.(${N})\\.(${N})\\)\\}`);
    const hiddenName = one(`return"BattleViewState\\(inBackgroundState="\\+this\\.${N}\\+", isHidden="\\+this\\.(${N})\\+`);
    const fgName = one(`return"Screen\\(current="\\+${N}\\(this\\.${N}\\)\\+", loaderBackgroundImage="\\+this\\.${N}\\+", foreground="\\+this\\.(${N})`);
    if (!gt || !hiddenName || !fgName || gt[2] !== hiddenName[1] || gt[4] !== fgName[1]) return { matches: 0 };
    // (the HUD first, inside the results branch: the results are rendered after it, on top)
    const ins = `if(window.__tkHud&&window.__tkHud.endChat&&window.__tkHud.endChat()){var tkH=${rt[2]}(${hudCls});t.${rt[3]}(tkH,${hudProps})}`;
    const at = rt.index + rt[0].indexOf('{var ') + 1;
    const pause = `t.bas_1.${pz[1]}.${pz[2]}`;
    const keep = `!(${pause}&&!(window.__tkHud&&window.__tkHud.endChat&&window.__tkHud.endChat()&&t.bas_1.${brSlot}))&&(`;
    const pzAt = pz.index + pz[0].length - `!${pause}&&(`.length;
    const live = `(window.__tkHud&&window.__tkHud.endChat&&window.__tkHud.endChat()&&t.bas_1.${brSlot})`;
    const gtOld = `t.bas_1.${gt[1]}.${gt[2]},!t.bas_1.${gt[3]}.${gt[4]})`;
    const gtAt = gt.index + gt[0].length - 1 - gtOld.length;
    const gtNew = `!${live}&&t.bas_1.${gt[1]}.${gt[2]},!${live}&&!t.bas_1.${gt[3]}.${gt[4]})`;
    // (all edits, the later ones first)
    const edits = [{ at, len: 0, text: ins }, { at: pzAt, len: `!${pause}&&(`.length, text: keep }, { at: gtAt, len: gtOld.length, text: gtNew }]
      .sort((a, b) => b.at - a.at);
    for (const e of edits) code = code.slice(0, e.at) + e.text + code.slice(e.at + e.len);
    return { matches: 1, code };
  },
}, {
  /*
   * The rank pictures for the client (match history): the game's own list of them, 6 sets of 31 ranks
   * (Recruit .. Legend; set 1 = the normal small ones, as the rank dropdowns use). The pictures are
   * modules "static/images/NN.<hash>.webp" (hashes change with game updates), handed to one module as
   * parameters and put in one array there: the same list, as paths, goes to window.__tkRankPics.
   */
  id: 'rankPics',
  label: 'Rank pictures (match history)',
  apply(code) {
    if (code.includes('window.__tkRankPics=')) return { matches: 0 };
    const file = new Map();
    for (const m of code.matchAll(/(\d+):\(t,n,i\)=>\{"use strict";t\.exports=i\.p\+"(static\/images\/\d{2}\.[0-9a-f]{8}\.webp)"\}/g)) file.set(m[1], m[2]);
    if (file.size < 31) return { matches: 0 };
    // the module that gets most of them as parameters: its call "}(t.exports,i(..),...)" and its head
    // "ID:(t,n,i)=>{...function(params)"
    let best = null;
    let from = 0;
    for (;;) {
      const at = code.indexOf('}(t.exports,', from);
      if (at < 0) break;
      from = at + 12;
      const end = code.indexOf(')}', at);
      const args = code.slice(at + 2, end).split(',');
      const n = args.filter((a) => file.has((a.match(/^i\((\d+)\)$/) || [])[1])).length;
      if (n >= 31 && (!best || n > best.n)) best = { n, args, at };
    }
    if (!best) return { matches: 0 };
    const starts = [...code.slice(Math.max(0, best.at - 4000000), best.at).matchAll(/[,{]\d+:\((?:t|e)[,)][^]{0,40}?=>\{/g)];
    if (!starts.length) return { matches: 0 };
    const start = Math.max(0, best.at - 4000000) + starts[starts.length - 1].index;
    const head = code.slice(start, start + 20000).match(/function\(([^)]*)\)/);
    if (!head) return { matches: 0 };
    const params = head[1].split(',');
    const pic = new Map();
    best.args.forEach((a, i) => { const id = (a.match(/^i\((\d+)\)$/) || [])[1]; if (id && file.has(id) && params[i]) pic.set(params[i], file.get(id)); });
    const end = best.at;
    // the array of them in that module (31 or more of those parameters in a row)
    const P = [...pic.keys()].map((x) => x.replace(/\$/g, '\\$')).join('|');
    const arr = [...code.slice(start, end).matchAll(new RegExp(`\\[((?:(?:${P}),){30,}(?:${P}))\\]`, 'g'))];
    if (arr.length !== 1) return { matches: arr.length };
    const list = arr[0][1].split(',').map((x) => pic.get(x));
    if (list.length % 31 !== 0) return { matches: 0 };
    return { matches: 1, code: `window.__tkRankPics=${JSON.stringify(list)};${code}` };
  },
}, {
  /*
   * The lobby chat's Tab key never in a battle. The chat's hotkey component (always mounted at the app's
   * root) registers Tab with the game's keyboard service whenever its state says "chat available"; the
   * service gives a key to the NEWEST registration. In a battle the battle's Tab (statistics) normally is
   * the newest, but the lobby chat registers again when it's (re)loaded during a battle: opening the
   * battle list from the pause menu (or the list's answer arriving in a battle) did that, and Tab then
   * opened the lobby chat. Patch: its "chat available" is false while a battle is running (the game's own
   * check, as the lobby's back action uses it), so it lets go of Tab in battle and takes it again after.
   */
  id: 'chatTabBattle',
  label: 'Tab in battle: statistics, never the lobby chat',
  apply(code) {
    const N = '[\\w$]+';
    const all = (re) => [...code.matchAll(new RegExp(re, 'g'))];
    // the component's state: new State(userLoaded && chatLoaded && chatOn, open)
    const st = all(`function (${N})\\(t,n,i\\)\\{var r=t\\.bas_1,e=!\\(null==r\\.(${N})\\.(${N})\\|\\|null==r\\.(${N})\\.(${N})\\),u=r\\.\\2\\.\\3,s=!0===\\(null==u\\?null:u\\.(${N})\\)&&r\\.(${N})\\.(${N});return new (${N})\\(r\\.(${N})\\.(${N})&&e&&s,r\\.\\2\\.(${N})\\)\\}`);
    if (st.length !== 1) return { matches: st.length };
    // ... and it must be the one whose state class is "State(isChatAvailable=...)"
    const cls = st[0][9].replace(/\$/g, '\\$');
    if (!new RegExp(`\\(${cls}\\)\\.toString=function\\(\\)\\{return"State\\(isChatAvailable="`).test(code)) return { matches: 0 };
    // the game's "a battle is running" (the lobby's back action: state.<a>.<b>() && screen is Battle)
    const battle = all(`function (${N})\\(\\)\\{${N}=this,${N}\\.call\\(this\\),this\\.${N}="Battle"\\}`);
    if (battle.length !== 1) return { matches: 0 };
    const vk = all(`function ${N}\\(t\\)\\{var n=t\\.bas_1\\.${N};if\\(n\\.${N}\\)\\{var i=${N}\\(n\\.${N}\\);t\\.bas_1\\.(${N})\\.(${N})\\(\\)&&i instanceof ${battle[0][1].replace(/\$/g, '\\$')}\\?`);
    if (vk.length !== 1) return { matches: 0 };
    const [, a, b] = vk[0];
    const m = st[0];
    const from = `&&e&&s,r.${m[2]}.${m[12]})}`;
    const at = m.index + m[0].length - from.length;
    if (code.slice(at, at + from.length) !== from) return { matches: 0 };
    const to = `&&e&&s&&!(r.${a}&&r.${a}.${b}()),r.${m[2]}.${m[12]})}`;
    return { matches: 1, code: code.slice(0, at) + to + code.slice(at + from.length) };
  },
}, {
  /*
   * Battle creation: the option switches (private, bonus boxes, ...) toggle right where they are. The
   * game puts a click on the whole collapsed list that opens its "Custom options" view (onExpand(true)),
   * so any click on a switch opened that view; the switches themselves work (onChangeOption). The
   * list's click is left out while window.__tkHud.createInline() says so.
   */
  id: 'createInline',
  label: 'Battle creation: option switches toggle in the list',
  apply(code) {
    const N = '[\\w$]+';
    const m = [...code.matchAll(new RegExp(`var (${N})=(${N})\\.waq\\(\\);(${N})\\(\\1,\\((${N})=this,function\\(t\\)\\{return \\4\\.props\\.onExpand\\(!0\\),(${N})\\}\\)\\),(${N})\\(this,\\2\\)`, 'g'))];
    if (m.length !== 1) return { matches: m.length };
    const [all, el, block, onClick, self, unit, rows] = m[0];
    const text = `var ${el}=${block}.waq();window.__tkHud&&window.__tkHud.createInline&&window.__tkHud.createInline()||${onClick}(${el},(${self}=this,function(t){return ${self}.props.onExpand(!0),${unit}})),${rows}(this,${block})`;
    return { matches: 1, code: code.slice(0, m[0].index) + text + code.slice(m[0].index + all.length) };
  },
}, {
  /*
   * Battle presets: window.__tkCreateApi() in the battle creation module (82347), made only of the game's
   * own pieces there, each found structurally:
   *  - snap(screenState, panelState): a preset from the battle creation screen (format id, mode, map id +
   *    theme, name, players, time, score, ranks, option names), plain JSON;
   *  - create(store, preset): the game's objects again (format from the format registry, mode from the
   *    GAME MODE tab's list, map from the store's maps by id + theme, options from the format's own list)
   *    and exactly what START sends: CreateBattle(BattleOpt(...)) and the mode action after it.
   */
  id: 'battlePresets',
  label: 'Battle presets (one-click battle creation)',
  apply(code) {
    if (code.includes('window.__tkCreateApi=')) return { matches: 0 }; // (already there)
    const N = '[\\w$]+';
    const e = (x) => x.replace(/\$/g, '\\$');
    const all = (re) => [...code.matchAll(new RegExp(re, 'g'))];
    const one = (re) => { const m = all(re); return m.length === 1 ? m[0] : null; };
    // START: new BattleOpt(screen's format, mode, map, ...), dispatched as CreateBattle, then the mode action
    // (its two locals as any names: "_" / "o" until the update of 2026-12-18, the other way round since)
    const launch = one(`var (?<v>${N})=new (?<Opt>${N})\\(t\\.state\\.activeFormat,t\\.state\\.activeMode,t\\.state\\.activeMap,n,i,r,e,u,s,${N}\\);(?<st>${N})\\(\\)\\.was\\(\\)\\.cas\\(new (?<Create>${N})\\(\\k<v>\\)\\),\\k<st>\\(\\)\\.was\\(\\)\\.cas\\(new (?<After>${N})\\(t\\.state\\.activeMode\\)\\)`);
    if (!launch) return { matches: 0 };
    const { Opt, Create, After } = launch.groups;
    // module bounds: everything else must be in the same module
    const modStart = code.lastIndexOf('=>{', launch.index);
    const ends = [...code.slice(launch.index).matchAll(/[,{](\d+):\((t|e)[,)]/g)];
    const modEnd = ends.length ? launch.index + ends[0].index : code.length;
    const inMod = (m) => m && m.index > modStart && m.index < modEnd;
    // default options: list (new ArrayList), add, toSet, iterator names, the format's options field
    // (local names are the minifier's: named groups, read from .groups)
    const wht = one(`for\\(var (?<e>${N})=n\\.(?<fOpts>${N}),(?<u>${N})=(?<List>${N})\\(\\),(?<s>${N})=\\k<e>\\.(?<iter>${N})\\(\\);\\k<s>\\.(?<hasNext>${N})\\(\\);\\)\\{var (?<o>${N})=\\k<s>\\.(?<next>${N})\\(\\);(?<allowed>${N})\\(\\k<o>,i,r,n\\.\\k<fOpts>,n\\.(?<fOpts2>${N})\\)&&\\k<u>\\.(?<add>${N})\\(\\k<o>\\)\\}`
      + `for\\(var (?<l>${N})=\\k<List>\\(\\),(?<h>${N})=\\k<u>\\.\\k<iter>\\(\\);\\k<h>\\.\\k<hasNext>\\(\\);\\)\\{var (?<a>${N})=\\k<h>\\.\\k<next>\\(\\);${N}\\(\\k<a>,i,n\\.\\k<fOpts2>\\)&&\\k<l>\\.\\k<add>\\(\\k<a>\\)\\}return (?<toSet>${N})\\(\\k<l>\\)\\}`);
    // an option's shown name (the option rows' label: the game's text in your language)
    // (the game renders option rows like this twice; both use the same label function: the nearest)
    const lbls = all(`return i\\.key=t\\.${N},i\\.label=(${N})\\(t\\),i\\.description="",i\\.checked=n\\.props\\.selectedOptions`);
    const lbl = lbls.length && lbls.every((x) => x[1] === lbls[0][1]) ? lbls.sort((a, b) => Math.abs(a.index - launch.index) - Math.abs(b.index - launch.index))[0] : null;
    // START's number parsing (players / time / score)
    const zht = one(`t\\.props\\.launchFun\\(t\\.state\\.name,(${N})\\(t\\.state\\.maxPlayers\\)`);
    // the format registry and its default: L_t (default name) and the FORMAT cards
    const lt = one(`function ${N}\\(t,n,i\\)\\{return i\\.(${N})\\+\\(n\\.equals\\((${N})\\(\\)\\.(${N})\\(\\)\\)\\?"":" \\("\\+n\\.(${N})\\+"\\)"\\)\\}`);
    const cards = lt && one(`\\.far=function\\(t\\)\\{for\\(var n=${e(lt[2])}\\(\\)\\.(${N})\\.${N}\\(\\);n\\.${N}\\(\\);\\)${N}\\(this,t,n\\.${N}\\(\\)\\)\\}`);
    // the GAME MODE tab's modes (the game's own list expression)
    const modes = one(`\\.far=function\\(t\\)\\{var n=(${N}\\(\\[(?:${N}\\(\\),?)+\\]\\)),i=n\\.${N}\\(\\)-1\\|0,r=0,e=`);
    // maps: the store slot, map groups by id and their themes (the screen's map filter), a map's id / theme
    const maps = one(`function ${N}\\(t,n,i,r\\)\\{i\\.maps=t\\.bas_1\\.(${N});`);
    const filt = one(`(?<a>${N})=${N}\\(e\\.(?<groupsF>${N})\\.(?<valuesF>${N})\\(\\)\\),(?<b>${N})=${N}\\(\\k<a>,\\((?<u>${N})=${N},function\\(t\\)\\{return ${N}\\(t,\\k<u>\\)\\}\\)\\),${N}=${N}\\(\\k<b>,\\((?<s>${N})=i,function\\(t\\)\\{return t\\.(?<themesF>${N})\\.${N}\\(\\)\\.${N}\\(\\k<s>\\)\\}\\)\\)`);
    // (and the map's picture: the creation card's mapUrl = group.themes.get(theme).<picture>.<url>())
    const nht = one(`var i=${N}\\(t\\.state\\.maps\\.${N},t\\.state\\.activeMap\\.(${N})\\),r=t\\.state\\.activeMode\\.${N},e=t\\.state\\.config\\.${N}\\(\\)\\.${N}\\(r\\)\\.${N}\\/60\\|0;return n\\.xaq\\(function\\(t,n,i,r\\)\\{return function\\(e\\)\\{e\\.name=t\\.state\\.defaultName,e\\.activeMap=t\\.state\\.activeMap;var u=${N}\\(n\\.${N},t\\.state\\.activeMap\\.(${N})\\)\\.(${N}),s=null==u\\?null:u\\.(${N})\\(\\);e\\.mapUrl=`);
    // players: the map's maximum, halved for team modes (the screen's own: mode is DM ? max : max/2), and
    // the screen reads it from the map with that field
    const per = one(`function (${N})\\(t,n,i\\)\\{return i\\.equals\\((${N})\\(\\)\\)\\?n:n\\/2\\|0\\}`);
    const mapMax = per && one(`=${per[1].replace(/\$/g, '\\$')}\\(0,n\\.activeMap\\.(${N}),n\\.activeMode\\)`);
    // the enum name field (the option change handler compares it) and the format's id field
    const en = one(`if\\(!i&&"Ultimates"===n\\.(${N})\\)`);
    const bf = one(`return"BattleFormat\\(id="\\+this\\.(${N})\\+", name="\\+this\\.(${N})\\+"`);
    // ranks (0.2.15, his wish: the editor sets them as battle creation does): the screen's config and your rank (its
    // store mapping), the pickers' bounds (min: config's lowest .. your rank; max: your rank .. config's highest), the
    // preselected range for a map (the map's own range within the config's) and a rank's shown name (the pickers' rows)
    const rmap = one(`i\\.config=t\\.bas_1\\.(?<cfgS>${N})\\.(?<cfgF>${N}),i\\.userRank=t\\.bas_1\\.(?<uS>${N})\\.(?<uF>${N}),`);
    const rb = one(`n\\.minRank=t\\.props\\.config\\.(?<xhm>${N})\\(\\)\\.(?<minF>${N}),n\\.maxRank=t\\.props\\.config\\.\\k<xhm>\\(\\)\\.(?<maxF>${N}),n\\.userRank=`);
    const rdef = one(`(?<vat>${N})\\(0,n\\.activeMap,n\\.config\\),`);
    const rname = one(`\\.${N}\\(${N}\\.${N}\\(this\\.(?<f>${N})\\)\\),t\\.oaq\\(${N}\\.m9m\\(\\)\\);[^;]{0,120};[^;]{0,120}\\.paq\\((?<name>${N})\\(this\\.\\k<f>\\)\\)`);
    // the editor's mode / map / limits (0.2.15, his wish), each the screen's own rule: players (blur check: min 1 or 2
    // by the mode, max the map's, halved in team modes), time / score maxima per mode (the config's entry for the
    // mode), the maps offered for a mode (your rank allowed on the map, a theme of it supporting the mode)
    const rpl = one(`r=(?<minFn>${N})\\(t\\.props\\.activeMode\\)\\?1:2,e=t\\.props\\.activeMap\\.(?<mx>${N})\\/\\(t\\.props\\.activeMode\\.equals\\((?<dm>${N})\\(\\)\\)\\?1:2\\)\\|0`);
    const rlim = one(`r=t\\.state\\.activeMode\\.(?<ord>${N}),e=t\\.state\\.config\\.(?<uhm>${N})\\(\\)\\.(?<get>${N})\\(r\\)\\.(?<tF>${N})\\/60\\|0;[^]{0,700}?e\\.scoreLimit=t\\.state\\.config\\.\\k<uhm>\\(\\)\\.\\k<get>\\(r\\)\\.(?<sF>${N}),`);
    const rmf = one(`=${N}\\(e\\.${N}\\.${N}\\(\\)\\),${N}=${N}\\(${N},\\((?<u>${N})=${N},function\\(t\\)\\{return (?<rankOk>${N})\\(t,\\k<u>\\)\\}\\)\\)`);
    const rpft = one(`function ${N}\\(t,n,i\\)\\{var r;if\\(null!=i\\)\\{var e=t\\.${N}\\.${N}\\(i\\),u=null==e\\?null:e\\.(?<modesF>${N}),s=null==u\\?null:u\\.(?<has>${N})\\(n\\)`);
    // every map the battle list knows (the store's Maps(mapDescriptionsById=): a description's themes are the same map infos, with their pictures; the replay
    // manager's cards (0.3.1): maps nobody can create a battle on now (Island, Hill ...) are only there)
    const mdesc = one(`return"MapDescription\\(mapId="\\+this\\.${N}\\.toString\\(\\)\\+", name="\\+this\\.(${N})\\+", defaultTheme="\\+this\\.(${N})\\.toString\\(\\)\\+", themes="\\+${N}\\(this\\.(${N})\\)`);
    const mById = one(`return"Maps\\(mapDescriptionsById="\\+${N}\\(this\\.(${N})\\)`);
    const mSlots = mById ? new Set(all(`\\.bas_1\\.(${N})\\.${e(mById[1])}\\.`).map((m) => m[1])) : new Set();
    const mSlot = mSlots.size === 1 ? [...mSlots][0] : null;
    // (optional: without them only the maps a battle can be created on have a picture; Battle presets don't hang on the replay cards' pictures)
    const mAll = !!(mdesc && mById && mSlot);
    const parts = { wht, zht, lt, cards, modes, maps, filt, nht, en, bf, lbl, per, mapMax, rmap, rb, rdef, rname, rpl, rlim, rmf, rpft };
    for (const [k, v] of Object.entries(parts)) if (!v) return { matches: 0, missing: k };
    if (![wht, zht, lt, cards, modes, filt, nht, lbl, rmap, rb, rdef, rname, rpl, rlim, rmf, rpft].every(inMod)) return { matches: 0, missing: 'same module' };
    const { minFn, mx, dm } = rpl.groups;
    const { ord, uhm, get, tF, sF } = rlim.groups;
    const { rankOk } = rmf.groups;
    const { modesF, has } = rpft.groups;
    // the game's default battle name (map name, plus " (<type>)" for a type other than the default): its function
    const rdn = one(`function (?<dn>${N})\\(t,n,i\\)\\{return i\\.${e(lt[1])}\\+\\(n\\.equals\\(${e(lt[2])}\\(\\)\\.${e(lt[3])}\\(\\)\\)\\?"":" \\("\\+n\\.${e(lt[4])}\\+"\\)"\\)\\}`);
    if (!rdn) return { matches: 0, missing: 'default name' };
    const dn = rdn.groups.dn;
    const { cfgS, cfgF, uS, uF } = rmap.groups;
    const { xhm, minF, maxF } = rb.groups;
    const { fOpts, List, iter, hasNext, next, allowed, add, toSet } = wht.groups;
    const label = lbl[1];
    const num = zht[1];
    const [, mapName, Reg, regDefault, fName] = lt;
    const fId = bf[1];
    const { groupsF, valuesF, themesF } = filt.groups;
    const mapId = nht[1], mapTheme = nht[2], picF = nht[3], urlF = nht[4];
    const E = en[1];
    const api = `window.__tkCreateApi=function(){var L=function(c){var a=[];if(c)for(var it=c.${iter}();it.${hasNext}();)a.push(it.${next}());return a};`
      + `var nm=function(x){x=null==x?"":String(x);return""===x||"\\u221e"===x?0:${num}(x)};`
      + 'return{'
      + `snap:function(cs,ls){var o=[];L(ls.selectedOptions).forEach(function(x){o.push(x.${E})});var m=cs.activeMap,f=cs.activeFormat;`
      + `return{format:f?f.${fId}:null,formatName:f&&f.${fName}?f.${fName}:null,mode:cs.activeMode?cs.activeMode.${E}:null,map:m?String(m.${mapId}):null,`
      // (the battle's name: empty when it's the screen's default name (0.2.15): the preset then takes the default of
      // its map / type at creation, also after a map change in the editor)
      + `mapName:m?m.${mapName}:null,theme:m&&m.${mapTheme}?m.${mapTheme}.${E}:null,name:null!=cs.defaultName&&ls.name===cs.defaultName?"":ls.name,maxPlayers:ls.maxPlayers,timeLimit:ls.timeLimit,`
      + 'scoreLimit:ls.scoreLimit,minRank:ls.selectedMinUserRank,maxRank:ls.selectedMaxUserRank,options:o}},'
      // the preset's map picture (as the creation card shows it), or null
      + `image:function(s,p){var P=null;try{L(s.bas_1.${maps[1]}.${groupsF}.${valuesF}()).forEach(function(g){L(g.${themesF}.${valuesF}()).forEach(function(v){String(v.${mapId})===p.map&&(!p.theme||v.${mapTheme}&&v.${mapTheme}.${E}===p.theme)&&(P=v)})});`
      + `var u=P&&P.${picF};return u?u.${urlF}():null}catch(e){return null}},`
      // every map's picture by its name (the replay manager's cards, 0.3.1: the replay window has no lobby): [{ name, theme, url }]
      + `pics:function(s){var o=[],put=function(v,n){var u=v.${picF};o.push({name:String(n),theme:v.${mapTheme}?v.${mapTheme}.${E}:null,url:u?String(u.${urlF}()):null})};`
      + `try{L(s.bas_1.${maps[1]}.${groupsF}.${valuesF}()).forEach(function(g){L(g.${themesF}.${valuesF}()).forEach(function(v){put(v,v.${mapName})})})}catch(e){}`
      // (then every map of the battle list's, its default theme first)
      + (mAll ? `try{L(s.bas_1.${mSlot}.${mById[1]}.${valuesF}()).forEach(function(d){var l=L(d.${mdesc[3]}.${valuesF}()),k=d.${mdesc[2]}?d.${mdesc[2]}.${E}:null;`
      + `l.filter(function(v){return v.${mapTheme}&&v.${mapTheme}.${E}===k}).concat(l.filter(function(v){return!(v.${mapTheme}&&v.${mapTheme}.${E}===k)})).forEach(function(v){put(v,d.${mdesc[1]})})})}catch(e){}` : '') + 'return o},'
      // the options shown for a preset, as the creation screen shows them: its format's, as far as the game
      // allows them for its mode, your clan membership and the options already on (on: names): name + shown name
      + `options:function(p,on,clan){var F=null,M=null;L(${Reg}().${cards[1]}).forEach(function(f){f.${fId}===p.format&&(F=f)});`
      + `if(!F){var d=${Reg}().${regDefault}();d&&d.${fId}===p.format&&(F=d)}L(${modes[1]}).forEach(function(x){x.${E}===p.mode&&(M=x)});`
      + `if(!F||!M)return null;var S=${List}(),A=${List}();L(F.${fOpts}).forEach(function(x){A.${add}(x);(on||[]).indexOf(x.${E})>=0&&S.${add}(x)});S=${toSet}(S);A=${toSet}(A);`
      // every option that can show at all (with everything on), and whether it shows with the options on now
      // (0.2.14: a greyed-out one's "needs": the options of which any one, switched on as well, makes it available)
      + `var o=[];L(F.${fOpts}).forEach(function(x){try{if(${allowed}(x,M,!!clan,F.${fOpts},A)){var av=!!${allowed}(x,M,!!clan,F.${fOpts},S),nd=null;`
      + `if(!av){nd=[];L(F.${fOpts}).forEach(function(y){if(y===x||(on||[]).indexOf(y.${E})>=0)return;var T=${List}();L(S).forEach(function(z){T.${add}(z)});T.${add}(y);`
      + `try{${allowed}(x,M,!!clan,F.${fOpts},${toSet}(T))&&nd.push(String(${label}(y)))}catch(e){}})}`
      + `o.push({name:x.${E},label:String(${label}(x)),available:av,needs:nd})}}catch(e){}});return o},`
      // the most players for a preset's map and mode (per team in team modes), or null
      + `maxPlayers:function(s,p){var P=null,M=null;try{L(s.bas_1.${maps[1]}.${groupsF}.${valuesF}()).forEach(function(g){L(g.${themesF}.${valuesF}()).forEach(function(v){String(v.${mapId})===p.map&&(!p.theme||v.${mapTheme}&&v.${mapTheme}.${E}===p.theme)&&(P=v)})});`
      + `L(${modes[1]}).forEach(function(x){x.${E}===p.mode&&(M=x)});return P&&M?${per[1]}(0,P.${mapMax[1]},M):null}catch(e){return null}},`
      // team mode? (players then count per team)
      + `teams:function(p){return p.mode!==${per[2]}().${E}},`
      // the ranks for a preset: { min, max (the config's bounds), user (your rank), defMin, defMax (its map's default) }
      + `ranks:function(s,p){try{var C=s.bas_1.${cfgS}.${cfgF},R=C.${xhm}(),P=null;L(s.bas_1.${maps[1]}.${groupsF}.${valuesF}()).forEach(function(g){L(g.${themesF}.${valuesF}()).forEach(function(v){String(v.${mapId})===p.map&&(!p.theme||v.${mapTheme}&&v.${mapTheme}.${E}===p.theme)&&(P=v)})});`
      + `var d=P?${rdef.groups.vat}(0,P,C):null;return{min:R.${minF},max:R.${maxF},user:s.bas_1.${uS}.${uF},defMin:d?d.${minF}:null,defMax:d?d.${maxF}:null}}catch(e){return null}},`
      + `rankName:function(r){try{return String(${rname.groups.name}(r))}catch(e){return null}},`
      // a preset's limits as battle creation checks them: { minPlayers, maxPlayers (per team in team modes; null: map
      // not found), maxTime (minutes), maxScore }
      + `limits:function(s,p){try{var M=null,P=null;L(${modes[1]}).forEach(function(x){x.${E}===p.mode&&(M=x)});if(!M)return null;`
      + `L(s.bas_1.${maps[1]}.${groupsF}.${valuesF}()).forEach(function(g){L(g.${themesF}.${valuesF}()).forEach(function(v){String(v.${mapId})===p.map&&(!p.theme||v.${mapTheme}&&v.${mapTheme}.${E}===p.theme)&&(P=v)})});`
      + `var c=s.bas_1.${cfgS}.${cfgF}.${uhm}().${get}(M.${ord});return{minPlayers:${minFn}(M)?1:2,maxPlayers:P?P.${mx}/(M.equals(${dm}())?1:2)|0:null,maxTime:c.${tF}/60|0,maxScore:c.${sF}}}catch(e){return null}},`
      // the battle types as battle creation's FORMAT cards list them (all offered, no conditions): [{ id, name }]
      + `formats:function(){var o=[];L(${Reg}().${cards[1]}).forEach(function(f){o.push({id:f.${fId},name:String(f.${fName})})});`
      + `var d=${Reg}().${regDefault}();d&&!o.some(function(x){return x.id===d.${fId}})&&o.unshift({id:d.${fId},name:String(d.${fName})});return o},`
      // the battle name the game gives a preset's battle without its own (map + type), or null
      + `defaultName:function(s,p){try{var F=null,P=null;L(${Reg}().${cards[1]}).forEach(function(f){f.${fId}===p.format&&(F=f)});if(!F){var d=${Reg}().${regDefault}();d&&d.${fId}===p.format&&(F=d)}`
      + `L(s.bas_1.${maps[1]}.${groupsF}.${valuesF}()).forEach(function(g){L(g.${themesF}.${valuesF}()).forEach(function(v){String(v.${mapId})===p.map&&(!p.theme||v.${mapTheme}&&v.${mapTheme}.${E}===p.theme)&&(P=v)})});`
      + `return F&&P?String(${dn}(0,F,P)):null}catch(e){return null}},`
      // the GAME MODE tab's modes (names), and the maps the screen offers for a mode: [{ map, theme, name }]
      + `modes:function(){var o=[];L(${modes[1]}).forEach(function(x){o.push(x.${E})});return o},`
      + `maps:function(s,mode){try{var M=null,o=[],u=s.bas_1.${uS}.${uF};L(${modes[1]}).forEach(function(x){x.${E}===mode&&(M=x)});if(!M)return null;`
      + `L(s.bas_1.${maps[1]}.${groupsF}.${valuesF}()).forEach(function(g){if(!${rankOk}(g,u))return;L(g.${themesF}.${valuesF}()).forEach(function(v){v.${modesF}&&v.${modesF}.${has}(M)&&o.push({map:String(v.${mapId}),theme:v.${mapTheme}?v.${mapTheme}.${E}:null,name:String(v.${mapName})})})});return o}catch(e){return null}},`
      // (build: the game's actions for a preset's battle, not sent (the live tests check them); create sends them)
      + 'create:function(s,p){var b=this.build(s,p);if("string"==typeof b)return b;s.cas(b.create);s.cas(b.after);return null},'
      + `build:function(s,p){var F=null,M=null,P=null;L(${Reg}().${cards[1]}).forEach(function(f){f.${fId}===p.format&&(F=f)});`
      + `if(!F){var d=${Reg}().${regDefault}();d&&d.${fId}===p.format&&(F=d)}`
      + `L(${modes[1]}).forEach(function(x){x.${E}===p.mode&&(M=x)});`
      + `L(s.bas_1.${maps[1]}.${groupsF}.${valuesF}()).forEach(function(g){L(g.${themesF}.${valuesF}()).forEach(function(v){String(v.${mapId})===p.map&&(!p.theme||v.${mapTheme}&&v.${mapTheme}.${E}===p.theme)&&(P=v)})});`
      + 'if(!F)return"format "+p.format+" not found";if(!M)return"mode "+p.mode+" not found";if(!P)return"map "+(p.mapName||p.map)+" not found";'
      + `var O=${List}();L(F.${fOpts}).forEach(function(x){(p.options||[]).indexOf(x.${E})>=0&&O.${add}(x)});`
      + `return{create:new ${Create}(new ${Opt}(F,M,P,String(p.name||${dn}(0,F,P)),nm(p.maxPlayers),nm(p.timeLimit),nm(p.scoreLimit),p.maxRank,p.minRank,${toSet}(O))),`
      + `after:new ${After}(M)}}}};`;
    // at the module's top level: right before the last function declaration ahead of START's launch
    const decl = [...code.slice(modStart, launch.index).matchAll(/}function [\w$]+\(/g)].pop();
    if (!decl) return { matches: 0, missing: 'declaration' };
    const at = modStart + decl.index + 1;
    return { matches: 1, code: code.slice(0, at) + api + code.slice(at) };
  },
}, {
  id: 'friendMenu',
  label: 'Go to battle in the players\' menu',
  apply(code) {
    const N = '[\\w$]+';
    // the first item after the header: "write publicly" (not for yourself, not in a battle)
    const re = new RegExp(`!this\\.lau_1\\.${N}&&this\\.lau_1\\.${N}&&\\(function\\(t,n\\)\\{if\\(!t\\.lau_1\\.${N}\\)\\{var i=(${N})\\((${N})\\);n\\.uaq\\(i,\\(r=t,function\\(t\\)\\{return t\\.xaq\\(function\\(t\\)\\{return function\\(n\\)\\{return n\\.content=t\\.iav\\([^;]*?,(${N})\\}\\}\\(r\\)\\),\\3\\}\\)\\)\\}var r\\}\\(this,t\\)`, 'g');
    const m = [...code.matchAll(re)];
    if (m.length !== 1) return { matches: m.length };
    // the whole render must be the players' menu: its props carry the userId the state is built from
    const at = m[0].index;
    const head = code.slice(Math.max(0, at - 4000), at);
    if (!/\.far=function\(t\)\{var n=!!this\.lau_1\.[\w$]+&&/.test(head)) return { matches: 0 };
    if (code.includes('window.__tkHud.menuBattle')) return { matches: 0 }; // (already patched)
    const [, Ny, Item, Unit] = m[0];
    const add = `(window.__tkHud&&window.__tkHud.menuBattle&&function(t,n){var b=window.__tkHud.menuBattle(t.props.userId,t.was());if(!b)return;`
      + `n.uaq(${Ny}(${Item}),function(r){return r.xaq(function(n){return n.content=b.text,n.onClick=b.click,${Unit}}),${Unit}})}(this,t)),`;
    return { matches: 1, code: code.slice(0, at) + add + code.slice(at) };
  },
}, {
  /*
   * Your own name in Tab (UserBattleStatistic rows) and in the end screen's table (UserBattleStat rows): the
   * game switches the players' menu off for your own row (enabled = !(row's userId == yours)). The menu itself
   * knows "that's you" and then only shows Copy name and Profile. Switched on while window.__tkHud.selfMenu().
   * Also window.__tkProfile(store, name): the Profile item's address (the game's profile link + the name).
   */
  /*
   * Supplies you use (end screen): the battle's supply buttons get their count through a setter (the one the
   * UpdateSupplyCountMessage(supplyType, count) handler calls; "count 0 = empty" state 8). Before it stores the new
   * count: window.__tkHud.supCount(type name, old count, new count). (The store's SuppliesState is never filled.)
   */
  id: 'mySupplies',
  label: 'Supplies you used (end screen)',
  apply(code) {
    const N = '[\\w$]+';
    if (code.includes('window.__tkHud.supCount')) return { matches: 0 };
    // (two button classes have it, one per kind of supply button; each type has one button: both hooked)
    const set = [...code.matchAll(new RegExp(`(${N}\\(${N}\\)\\.(${N})=function\\(t\\)\\{)this\\.(${N})=t,this\\.${N}\\(8,t<=0\\),this\\.${N}\\.${N}\\(this\\.(${N}),t\\)\\}`, 'g'))];
    if (!set.length || set.length > 3 || new Set(set.map((m) => m[2])).size !== 1) return { matches: set.length };
    const method = set[0][2];
    // (it must be what UpdateSupplyCountMessage's handler calls: its count into this method)
    const msg = /return"UpdateSupplyCountMessage\(supplyType="\+this\.([\w$]+)\.toString\(\)\+", count="\+this\.([\w$]+)\+/.exec(code);
    if (!msg) return { matches: 0 };
    const esc = (s) => s.replace(/\$/g, '\\$');
    if (!new RegExp(`\\.${esc(method)}\\(n\\.${esc(msg[2])}\\)`).test(code)) return { matches: 0 };
    let out = code;
    for (const m of [...set].reverse()) {
      const [, head, , countF, typeF] = m;
      const text = `${head}window.__tkHud&&window.__tkHud.supCount&&window.__tkHud.supCount(String(this.${typeF}),this.${countF},t),this.${countF}=t,`;
      out = out.slice(0, m.index) + text + out.slice(m.index + head.length + `this.${countF}=t,`.length);
    }
    return { matches: 1, code: out };
  },
}, {
  /*
   * The supplies' small icons (the garage's supplies bar: Repair, Shield, DoubleDamage, Speed, Mine, GoldBox, Nuclear;
   * static/images/<Name>.<hash>.svg, each a webpack module of its own). Some names exist in several versions: the ones
   * loaded right next to the (only) Speed icon are that set. -> window.__tkSupplyPics = { FIRST_AID: path, ... } (the
   * page puts the game's static host in front). For the end screen's supplies row.
   */
  id: 'supplyPics',
  label: 'Supply icons (end screen)',
  apply(code) {
    if (code.includes('window.__tkSupplyPics=')) return { matches: 0 };
    const NAMES = { Repair: 'FIRST_AID', Shield: 'DOUBLE_ARMOR', DoubleDamage: 'DOUBLE_DAMAGE', Speed: 'NITRO', Mine: 'MINE', GoldBox: 'GOLD_BOX', Nuclear: 'NUCLEAR' };
    const mods = {}; // name -> [{ id, path }]
    for (const m of code.matchAll(/[,{](\d{2,6}):\(t,n,i\)=>\{"use strict";t\.exports=i\.p\+"(static\/images\/(Repair|Shield|DoubleDamage|Speed|Mine|GoldBox|Nuclear)\.[0-9a-f]{6,}\.svg)"\}/g)) {
      (mods[m[3]] = mods[m[3]] || []).push({ id: m[1], path: m[2] });
    }
    if (!mods.Speed || mods.Speed.length !== 1) return { matches: mods.Speed ? mods.Speed.length : 0 };
    // (the list of modules a component loads, with Speed in it)
    const near = [...code.matchAll(new RegExp(`(?:i\\(\\d+\\),){0,12}i\\(${mods.Speed[0].id}\\)(?:,i\\(\\d+\\)){0,12}`, 'g'))];
    if (near.length !== 1) return { matches: near.length };
    const ids = new Set([...near[0][0].matchAll(/i\((\d+)\)/g)].map((m) => m[1]));
    const out = {};
    for (const [name, type] of Object.entries(NAMES)) {
      const list = mods[name] || [];
      const pick = list.length === 1 ? list[0] : list.find((x) => ids.has(x.id));
      if (pick) out[type] = pick.path;
    }
    if (Object.keys(out).length < 5) return { matches: 0 };
    // (and the CTF flag icons, for the flag messages: ctf_<red|blue>_<base|base_no_flag|delivering|delivering_down>;
    // optional)
    const flags = {};
    for (const m of code.matchAll(/[,{]\d{2,6}:\(t,n,i\)=>\{"use strict";t\.exports=i\.p\+"(static\/images\/ctf_(red|blue)_(base|base_no_flag|delivering|delivering_down)\.[0-9a-f]{6,}\.svg)"\}/g)) {
      const k = `${m[2]}_${m[3]}`;
      flags[k] = flags[k] === undefined ? m[1] : null; // (twice: not sure which one)
    }
    for (const k of Object.keys(flags)) if (!flags[k]) delete flags[k];
    return { matches: 1, code: `${code}\n;window.__tkSupplyPics=${JSON.stringify(out)};window.__tkFlagPics=${JSON.stringify(flags)};` };
  },
}, {
  /*
   * Camera hook (end screen: Alt + click turns the camera around your tank while Alt is held). Every frame the 3D engine
   * asks the active camera controller (world.<controller>, e.g. the follow camera) to write position / rotation into a
   * params object, then copies those into the camera: function(t){var n=t.<ctl>;if(null==n)return ..;n.<write>(t.<params>),
   * t.<camera>.<pos>.<copy>(t.<params>.<pos>),t.<camera>.<rot>.<copy>(t.<params>.<rot>),t.<camera>.<set>(t.<params>.<fov>),...}. The
   * hook comes right after the controller wrote: window.__tkHud.cam(position, rotation, params, its field of view's name) may change
   * them (rotation = Euler x pitch, y 0, z yaw; field of view = up and down, in rad: a zoomed sniping turret's is smaller).
   * Vector field names (x, y, z) from the engine's look-at helper: r.<x>=Math.atan2(i,e),this.<v>.<y>=0,this.<v>.<z>=
   * -Math.atan2(t,n) -> window.__tkVec = [x, y, z].
   */
  id: 'endCamera',
  label: 'Camera around your tank on the end screen (Alt)',
  apply(code) {
    const N = '[\\w$]+';
    if (code.includes('window.__tkHud.cam(')) return { matches: 0 };
    const step = [...code.matchAll(new RegExp(`function\\(t\\)\\{var n=t\\.(${N});if\\(null==n\\)return ${N};(n\\.${N}\\(t\\.(${N})\\),)t\\.(${N})\\.(${N})\\.(${N})\\(t\\.\\3\\.(${N})\\),t\\.\\4\\.(${N})\\.\\6\\(t\\.\\3\\.(${N})\\),t\\.\\4\\.${N}\\(t\\.\\3\\.(${N})\\),`, 'g'))];
    if (step.length !== 1) return { matches: step.length };
    const [m] = step;
    const params = m[3], pos = m[7], rot = m[9], fov = m[10];
    const look = [...code.matchAll(new RegExp(`(${N})\\.(${N})=Math\\.atan2\\(i,e\\),this\\.(${N})\\.(${N})=0,this\\.\\3\\.(${N})=-Math\\.atan2\\(t,n\\)`, 'g'))];
    // (the helper is in the script twice, two copies of the engine: they must agree)
    const vecs = new Set(look.map((x) => `${x[2]},${x[4]},${x[5]}`));
    if (!look.length || vecs.size !== 1) return { matches: 0 };
    const vec = [look[0][2], look[0][4], look[0][5]];
    const at = m.index + m[0].indexOf(m[2]) + m[2].length;
    const hook = `window.__tkHud&&window.__tkHud.cam&&window.__tkHud.cam(t.${params}.${pos},t.${params}.${rot},t.${params},"${fov}"),`;
    const out = `${code.slice(0, at)}${hook}${code.slice(at)}\n;window.__tkVec=${JSON.stringify(vec)};`;
    return { matches: 1, code: out };
  },
}, {
  /*
   * The replay recorder's reading points (0.3.1, 185-replay-record.js, notes/replay.md): every decoded packet before the game reads it, every one
   * it sends before it's scrambled, every command before its model gets it. They only hand the game's objects to the page: nothing is changed.
   * window.__tkRec = the field names the recorder reads (found by the classes' toString / error texts) + the battlefield model's id (battle: 8 bytes;
   * the model whose constructor data is "BattlefieldCC [").
   */
  id: 'replayRec',
  label: 'Recording battles (replays)',
  apply(code) {
    const W = '[\\w$]+';
    if (code.includes('window.__tkRec=')) return { matches: 0 };
    const esc = (s) => s.replace(/\$/g, '\\$');
    const hook = (name, args) => `window.__tkHud&&window.__tkHud.${name}&&window.__tkHud.${name}(${args})`;
    const res = {
      inn: `for\\(var (?<v>${W})=${W}\\(\\)\\.${W}\\(${W}\\(\\)\\);${W}\\((?<t>${W})\\)\\.${W}\\(${W},\\k<v>\\);\\)\\{(?=${W}:for\\(;\\k<v>\\.(?<data>${W})\\.${W}\\(\\);\\)try\\{var (?<u>${W})=\\k<t>\\.${W}\\.${W}\\(\\k<v>\\);if\\(null==\\k<u>\\)throw ${W}\\("Decoded command is null"\\);var ${W}=\\k<u>;\\k<t>\\.(?<h>${W})\\.)`,
      out: `(?<e>${W})=${W}\\(\\)\\.${W}\\(${W}\\(\\)\\);(?<t>${W})\\.${W}\\.${W}\\(\\k<e>,${W}\\),\\k<e>\\.${W}\\(\\);(?=var (?<u>${W})=${W}\\(\\)\\.${W}\\(${W}\\(\\)\\);${W}\\(\\k<t>\\)\\.${W}\\(\\k<u>,\\k<e>\\))`,
      cmd: `throw ${W}\\("Model not found for methodId = "\\+(?<n>${W})\\.toString\\(\\)\\+", modelId = "\\+${W}\\(${W}\\)\\);${W}\\(\\)\\.${W}\\((?<t>${W})\\);try\\{(?=${W}\\.${W}\\(\\k<n>,(?<i>${W})\\)\\}finally)`,
      map: `"readPosition: "\\+this\\.(?<at>${W})\\+" size: "\\+this\\.(?<bits>${W})\\+" mask:"`,
      pb: `"\\\\n=== Optional Map ===\\\\n",\\(t\\+=this\\.(?<map>${W})\\.toString\\(\\)\\)\\+${W}\\(this\\.(?<data>${W})\\)`,
      buf: `${W}\\.call\\(this\\),this\\.(?<buffer>${W})=t,this\\.(?<offset>${W})=n,this\\.${W}=1,!\\(this\\.\\k<offset>>=0\\)\\)throw ${W}\\(${W}\\("Byte offset is negative\\."\\)\\)`,
      long: `\\(this,8\\);var t,n=this\\.(?<pos>${W});if\\(this\\.${W}\\)\\{var i=this\\.${W}\\.getInt32\\(n,!0\\)`,
      obj: `\\((?<c>${W})\\)\\.(?<id>${W})=function\\(\\)\\{return this\\.${W}\\},${W}\\(\\k<c>\\)\\.(?<space>${W})=function\\(\\)\\{return this\\.${W}\\},${W}\\(\\k<c>\\)\\.${W}=function\\(\\)\\{return this\\.${W}\\},${W}\\(\\k<c>\\)\\.${W}=function\\(t\\)\\{var n=${W}\\(this\\)\\.${W}\\.get\\(t\\)`,
      cc: `\\((?<c>${W})\\)\\.toString=function\\(\\)\\{var t="BattlefieldCC \\[\"`,
    };
    let bad = null;
    const one = (re) => { const l = [...code.matchAll(new RegExp(re, 'g'))]; if (l.length !== 1 && bad == null) bad = l.length; return l.length === 1 ? l[0] : { groups: {} }; };
    const f = Object.fromEntries(Object.entries(res).map(([k, re]) => [k, one(re)]));
    if (bad != null) return { matches: bad };
    const G = (k) => f[k].groups;
    if (G('pb').data !== G('inn').data) return { matches: 0 };
    const mask = one(`function\\(t,n\\)\\{this\\.(?<mask>${W})=n,this\\.${esc(G('map').bits)}=t,this\\.${esc(G('map').at)}=0\\}`);
    const limit = one(`return this\\.${esc(G('long').pos)}=0,this\\.(?<limit>${W})=this\\.${W},this\\.${W}=-1,this\\}`);
    const reg = one(`\\.${W}\\(this\\.(?<id>${W}),${W}\\(this\\)\\.${W}\\(new ${W}\\(${W}\\(${esc(G('cc').c)}\\),!1\\)\\)\\),`);
    if (bad != null) return { matches: bad };
    const id = one(`this\\.${esc(reg.groups.id)}=new ${W}\\((?<lo>-?[\\de]+),(?<hi>-?[\\de]+)\\)`);
    if (bad != null) return { matches: bad };
    const bytes = [id.groups.hi, id.groups.lo].flatMap((x) => [24, 16, 8, 0].map((s) => (Number(x) >> s) & 255));
    const F = { data: G('pb').data, map: G('pb').map, bits: G('map').bits, mask: mask.groups.mask, buffer: G('buf').buffer, offset: G('buf').offset, pos: G('long').pos, limit: limit.groups.limit,
      id: G('obj').id, space: G('obj').space, battle: bytes };
    const edits = [
      [f.inn, `${hook('recPacket', `0,${G('inn').t}.${G('inn').h},${G('inn').v}`)};`],
      [f.out, `${hook('recPacket', `1,${G('out').t}.${G('inn').h},${G('out').e}`)};`],
      [f.cmd, `${hook('recCommand', `${G('cmd').t},${G('cmd').n},${G('cmd').i}`)};`],
    ].map(([m, s]) => [m.index + m[0].length, s]).sort((a, b) => b[0] - a[0]);
    let out = code;
    for (const [at, s] of edits) out = out.slice(0, at) + s + out.slice(at);
    return { matches: 1, code: `${out}\n;window.__tkRec=${JSON.stringify(F)};` };
  },
}, {
  /*
   * Your own tank as it's drawn, for the replay (0.3.1): what your game sends to the others is only its place 3 times a second. Every frame, once hull
   * and turret are where they're drawn: window.__tkHud.recTank(hull, turret), only reading. window.__tkTank = their field names (tankSpots).
   * The other tanks too, as your game draws them (its own physics between the places it gets: recoil, the way they rock): window.__tkHud.recOther(the tank, hull,
   * turret); whose tank it is: patch recWho.
   */
  id: 'recTank',
  label: 'Your tank\'s movement in replays',
  apply(code) {
    if (code.includes('window.__tkTank=')) return { matches: 0 };
    const s = tankSpots(code);
    if (!s.f) return { matches: s.matches };
    const hook = `window.__tkHud&&window.__tkHud.recTank&&(${s.tagged('this', 'LocalTank')}?window.__tkHud.recTank(${s.hull}(this),this):window.__tkHud.recOther&&window.__tkHud.recOther(${s.whole('this')},${s.hull}(this),this)),`;
    return { matches: 1, code: `${code.slice(0, s.turretAt)}${hook}${code.slice(s.turretAt)}\n;window.__tkTank=${JSON.stringify(s.f)};` };
  },
}, {
  /*
   * Whose tank is it, for the other tanks in a replay (recTank's recOther): where the battle puts a tank into its list by its player's id (tankList):
   * window.__tkHud.recWho(id, the tank), only reading.
   */
  id: 'recWho',
  label: 'Other tanks\' movement in replays',
  apply(code) {
    if (code.includes('window.__tkHud.recWho')) return { matches: 0 };
    const at = tankList(code);
    if (at == null) return { matches: 0 };
    return { matches: 1, code: `${code.slice(0, at)}window.__tkHud&&window.__tkHud.recWho&&window.__tkHud.recWho(t,n),${code.slice(at)}` };
  },
}, {
  /*
   * Your reload bar, for the replay (0.3.1): how full it is is worked out by your game alone. Every frame, as it's handed to the HUD:
   * window.__tkHud.recReload(0 .. 1), only reading.
   */
  id: 'recReload',
  label: 'Your reload bar in replays',
  apply(code) {
    if (code.includes('window.__tkHud.recReload')) return { matches: 0 };
    const s = reloadSpot(code);
    if (!s.cls) return { matches: s.matches };
    const at = s.each + s.value.length;
    return { matches: 1, code: `${code.slice(0, s.each)}(window.__tkHud&&window.__tkHud.recReload&&window.__tkHud.recReload(${s.value}),${s.value})${code.slice(at)}` };
  },
}, {
  /*
   * Replays: Shaft's outer reticle shows where the barrel points, beside the middle while the turret still follows the mouse. Only your own game knows how far
   * (and whether the turret moves: the scope's motor sound): window.__tkHud.recAim(side, up, moving) every frame the reticle is there, only reading. (aimSpot)
   */
  id: 'recAim',
  label: 'Shaft\'s reticle in replays',
  apply(code) {
    if (code.includes('window.__tkHud.recAim')) return { matches: 0 };
    const s = aimSpot(code);
    if (!s.side) return { matches: s.matches };
    return { matches: 1, code: `${code.slice(0, s.at)}(window.__tkHud&&window.__tkHud.recAim&&window.__tkHud.recAim(${s.side},${s.up},${s.moving}),${s.side})${code.slice(s.at + s.side.length)}` };
  },
}, {
  /*
   * Replays: how high the dot in the middle stands follows your camera's height, which only your own game knows: window.__tkHud.recDot(0 .. 1) every frame, only
   * reading. (dotSpot)
   */
  id: 'recDot',
  label: 'The dot in the middle in replays',
  apply(code) {
    if (code.includes('window.__tkHud.recDot')) return { matches: 0 };
    const s = dotSpot(code);
    if (!s.cls) return { matches: s.matches };
    return { matches: 1, code: `${code.slice(0, s.at)}(v=>(window.__tkHud&&window.__tkHud.recDot&&window.__tkHud.recDot(v),v))(${s.value})${code.slice(s.at + s.value.length)}` };
  },
}, {
  /*
   * The dot in the middle of the screen (game setting "Display a dot in the middle of the screen", HUD element
   * aimHelperDotElement): hooked like the own bars (window.__tkHud.hookVisible(obj, <visible setter>, 'aimDot')), so the
   * HUD's hide key takes it away too. Its component sets it up as this.<f>=(..,new <Dot>(..)),<hud>(this).<add>(<getter>
   * (this)); the visible setter is the one of its handlers return <getter>(t).<m>(n.<x>),.. that the dot's class doesn't
   * define itself (inherited from the HUD element base; the others, opacity / size / colour, are its own).
   */
  id: 'aimDot',
  label: 'Centre dot hides with the HUD',
  apply(code) { return hookHudElement(code, 'aimHelperDotElement', 'aimDot'); },
}, {
  /*
   * The kill feed (battle log, top right; HUD element logHudElement, drawn on the canvas): hooked the same way (id
   * 'battleLog'), so the HUD's hide key takes it away too. Its visible setter is what the game's spectator settings
   * ("Battle log" visible) call. (0.2.9)
   */
  id: 'battleLog',
  label: 'Kill feed hides with the HUD',
  // (id "killFeed" since 0.2.20: the F8 switch and the editor's element of that name; V hides it as before)
  apply(code) { return hookHudElement(code, 'logHudElement', 'killFeed'); },
}, {
  /*
   * The kill feed in the HUD editor (0.2.20, his wish). Its element (ActionLog, getter "logHudElement") is built with a
   * function "getActionLogAreaInWindowCoordinates" (screen size -> the rectangle it's drawn in, right-aligned; one per
   * interface, handed over by a setter (font info, ?, area function)). The setter wraps that function:
   * __tkHud.areaHook(fn, "killFeed", rect field names) returns a function that shifts the rectangle by the editor's
   * offset and reports it as the element's box. Rect fields from the element's layout: x / y / width / height.
   */
  id: 'killFeed',
  label: 'Kill feed position',
  apply(code) {
    if (code.includes('"killFeed",{"x":')) return { matches: 0 };
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    // (no "this.<f>=" before it: patch battleLog wraps that expression)
    const mk = [...code.matchAll(new RegExp(`new (?<cls>${N})\\(function\\(t\\)\\{var n=t\\.(?<hf>${N});if\\(null!=n\\)return n;${N}\\("getActionLogAreaInWindowCoordinates"\\)\\}`, 'g'))];
    if (mk.length !== 1) return { matches: 0, missing: 'element' };
    const { cls, hf } = mk[0].groups;
    // its layout: <cls>.<m>=function(t,n){var i=this.<area>(n),r=...;this.<sw>(i.<w>/r),this.<sh>(i.<h>/r),this.<sx>(i.<right>()-this.<own w>()),this.<sy>(i.<y>)
    const lay = [...code.matchAll(new RegExp(`${N}\\(${esc(cls)}\\)\\.${N}=function\\(t,n\\)\\{var i=this\\.${N}\\(n\\),r=${N}\\(${N}\\(\\)\\)\\.${N}\\(\\);this\\.${N}\\(i\\.(?<w>${N})\\/r\\),this\\.${N}\\(i\\.(?<h>${N})\\/r\\),this\\.${N}\\(i\\.(?<rt>${N})\\(\\)-this\\.${N}\\(\\)\\),this\\.${N}\\(i\\.(?<y>${N})\\)`, 'g'))];
    if (lay.length !== 1) return { matches: 0, missing: 'layout' };
    const { w, h, rt, y } = lay[0].groups;
    const xs = [...new Set([...code.matchAll(new RegExp(`\\.${esc(rt)}=function\\(\\)\\{return this\\.(?<x>${N})\\+this\\.${esc(w)}\\}`, 'g'))].map((m) => m.groups.x))];
    if (xs.length !== 1) return { matches: 0, missing: 'rect x' };
    // the setter: .<m>=function(t,n,i){this.<a>=t,this.<b>=n,this.<hf>=i}
    const set = [...code.matchAll(new RegExp(`\\.${N}=function\\(t,n,i\\)\\{this\\.${N}=t,this\\.${N}=n,this\\.${esc(hf)}=i\\}`, 'g'))];
    if (set.length !== 1) return { matches: 0, missing: 'setter' };
    const at = set[0].index + set[0][0].length - 2; // (before "i}")
    const k = JSON.stringify({ x: xs[0], y, w, h });
    const wrap = `(function(f){return window.__tkHud&&window.__tkHud.areaHook?window.__tkHud.areaHook(f,"killFeed",${k}):f})(i)`;
    return { matches: 1, code: code.slice(0, at) + wrap + code.slice(at + 1) };
  },
}, {
  /*
   * The friends list from a key (0.2.9): the lobby footer's friends button (style friendButton) is built as
   * new <Btn>(<icon>,<enabled>,<onClick>,..,<style getter friendButton>); its onClick (function <f>(){return <store>()
   * .was().cas(new <Go>(<screen>())),<Unit>}) opens the friends screen from anywhere in the lobby. Exposed as
   * window.__tkFriends() (the client's friends key, F by default).
   */
  id: 'friendsKey',
  label: 'Friends list key',
  apply(code) {
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    if (code.includes('window.__tkFriends=')) return { matches: 0 };
    const st = [...code.matchAll(new RegExp(`\\.(${N})=function\\(\\)\\{var t=${N};return this\\.${N}\\.${N}\\(this,${N}\\("friendButton",1,t,`, 'g'))];
    if (st.length !== 1) return { matches: st.length };
    const btn = [...code.matchAll(new RegExp(`,(${N})=${N}\\(\\)\\.${esc(st[0][1])}\\(\\),${N}=new ${N}\\(${N},${N},(${N}),(${N}),\\3,\\3,${N},\\3,\\1\\)`, 'g'))]; // (\\3: the module's "default" marker)
    if (btn.length !== 1) return { matches: btn.length };
    const f = btn[0][2];
    // (the click function itself, near the footer: a store dispatch of one "go to" action)
    const from = Math.max(0, btn[0].index - 20000);
    const defs = [...code.slice(from, btn[0].index + 20000).matchAll(new RegExp(`function ${esc(f)}\\(\\)\\{return ${N}\\(\\)\\.was\\(\\)\\.cas\\(new ${N}\\(${N}\\(\\)\\)\\),${N}\\}`, 'g'))];
    if (defs.length !== 1) return { matches: 0 };
    const at = from + defs[0].index + defs[0][0].length;
    return { matches: 1, code: `${code.slice(0, at)}window.__tkFriends=${f};${code.slice(at)}` };
  },
}, {
  /*
   * The hangar's tank spin (main menu / garage 3D view, 0.2.9, his wish: "it used to spin really fast for ages"): when the
   * mouse lets go, the spin speed is the average of the last drag steps, capped: <speed>=<clamp>(n,-20,20); then it
   * slows down by its "Rotation deceleration" (7, per second; the debug panel's slider names the field) each frame:
   * <approach>(this.<speed>,0,<times>(this.<decel>,<dt>)). Both through window.__tkHud: spinMax() for the cap, spinDecel(d)
   * for the slowing down (setting tankSpin; off = the game's 20 / 7).
   */
  id: 'tankSpin',
  label: 'Fast tank spin in the hangar',
  apply(code) {
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    if (code.includes('__tkHud.spinMax')) return { matches: 0 };
    const dec = [...code.matchAll(new RegExp(`(${N})\\.(${N})=${N}\\(${N},"Rotation deceleration",\\1\\.\\2,`, 'g'))];
    if (dec.length !== 1) return { matches: dec.length };
    const D = dec[0][2];
    const cap = [...code.matchAll(new RegExp(`n\\/=t\\.${N},t\\.${N}=${N}\\(n,(-20,20)\\)`, 'g'))];
    // (the frame time's local as any name: "s" until the update of 2026-12-18, "i" since)
    const use = [...code.matchAll(new RegExp(`\\(this\\.${N},0,${N}\\(this\\.(${esc(D)}),${N}\\)\\)`, 'g'))];
    if (cap.length !== 1 || use.length !== 1) return { matches: 0 };
    const M = '(window.__tkHud&&window.__tkHud.spinMax?window.__tkHud.spinMax():20)';
    const edits = [
      { at: cap[0].index + cap[0][0].lastIndexOf('-20,20'), len: 6, text: `-${M},${M}` },
      { at: use[0].index + use[0][0].lastIndexOf(`this.${D}`), len: `this.${D}`.length,
        text: `(window.__tkHud&&window.__tkHud.spinDecel?window.__tkHud.spinDecel(this.${D}):this.${D})` },
    ];
    let out = code;
    for (const e of edits.sort((a, b) => b.at - a.at)) out = out.slice(0, e.at) + e.text + out.slice(e.at + e.len);
    return { matches: 1, code: out };
  },
}, {
  /*
   * The lobby footer's four buttons (news, chat, friends, clan) for the battle list too (0.2.9, his wish): the footer
   * builds them as MenuItem(key, canShow, onClick, enabled, loadData, isLoadedFunction, ..., itemStyle, ...) in a list
   * <List>([news, chat, friends, new MenuItem(.. clan ..)]): that array is kept as window.__tkFooter, and the fields'
   * names (read from MenuItem's toString) as window.__tkFooterF { canShow, onClick, loadData, isLoaded, style }. The
   * page copies the buttons' look from the main menu and runs a copy's click as the game does (loadData first).
   */
  id: 'listFooter',
  label: 'Footer buttons in the battle list',
  apply(code) {
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    if (code.includes('window.__tkFooter=')) return { matches: 0 };
    const ts = [...code.matchAll(new RegExp(`return"MenuItem\\(key="\\+${N}\\(this\\.(${N})\\)\\+", canShow="\\+${N}\\(this\\.(${N})\\)\\+", onClick="\\+${N}\\(this\\.(${N})\\)\\+", enabled="\\+this\\.(${N})\\+", loadData="\\+${N}\\(this\\.(${N})\\)\\+", isLoadedFunction="\\+${N}\\(this\\.(${N})\\)\\+", hasNotification="\\+this\\.${N}\\+", hasDiscountNotification="\\+this\\.${N}\\+", itemStyle="\\+${N}\\(this\\.(${N})\\)`, 'g'))];
    if (ts.length !== 1) return { matches: ts.length };
    const [, , canShow, onClick, enabled, loadData, isLoaded, style] = ts[0];
    const st = [...code.matchAll(new RegExp(`\\.(${N})=function\\(\\)\\{var t=${N};return this\\.${N}\\.${N}\\(this,${N}\\("friendButton",1,t,`, 'g'))];
    if (st.length !== 1) return { matches: 0 };
    const btn = [...code.matchAll(new RegExp(`,(${N})=${N}\\(\\)\\.${esc(st[0][1])}\\(\\),${N}=new ${N}\\(`, 'g'))];
    if (btn.length !== 1) return { matches: 0 };
    const ret = new RegExp(`return (${N})\\((?=\\[${N},${N},${N},new ${N}\\()`).exec(code.slice(btn[0].index, btn[0].index + 1500));
    if (!ret) return { matches: 0 };
    const at = btn[0].index + ret.index;
    const fields = JSON.stringify({ canShow, onClick, enabled, loadData, isLoaded, style });
    // (return a, b: the field names first, then the list call with the array as its one argument, as before)
    const text = `return window.__tkFooterF=${fields},${ret[1]}(window.__tkFooter=`;
    return { matches: 1, code: code.slice(0, at) + text + code.slice(at + ret[0].length) };
  },
}, {
  /*
   * The main menu's GARAGE item for the battle list (0.2.25, his wish: a garage button in the strip, G): built as
   * new MenuItem(key, canShow, onClick, enabled, loadData, isLoaded, ..., itemStyle = itemLiGarage, ...). Its four
   * functions (found by that style) as window.__tkGarage { show, go, load, loaded }, and icon() = its picture's address
   * (the style's mask url). They're plain functions of the module: set where it's loaded, the main menu needn't be drawn.
   */
  id: 'listGarage',
  label: 'Garage button in the battle list',
  apply(code) {
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    if (code.includes('window.__tkGarage=')) return { matches: 0 };
    const get = [...code.matchAll(new RegExp(`\\.(${N})=function\\(\\)\\{var t=${N};return this\\.${N}\\.${N}\\(this,${N}\\("itemLiGarage",1,t,`, 'g'))];
    if (get.length !== 1) return { matches: get.length };
    const item = [...code.matchAll(new RegExp(`,(${N})=${N}\\(\\)\\.${esc(get[0][1])}\\(\\),${N}=new ${N}\\(${N},(${N}),(${N}),${N},(${N}),(${N}),${N},${N},\\1[,)]`, 'g'))];
    if (item.length !== 1) return { matches: 0 };
    const [, , show, go, load, loaded] = item[0];
    // (each is what it should be: go = GoTo(new <Garage>), load = one action, loaded = a flag in the state)
    const near = (f) => code.lastIndexOf(`function ${f}(){`, item[0].index);
    const is = (f, re) => near(f) >= 0 && re.test(code.slice(near(f) + `function ${f}(){`.length, near(f) + 200));
    if (near(show) < 0 || !is(go, new RegExp(`^return ${N}\\(\\)\\.${N}\\(\\)\\.cas\\(new ${N}\\(new ${N}\\)\\)`))
      || !is(load, new RegExp(`^return ${N}\\(\\)\\.${N}\\(\\)\\.cas\\(`)) || !is(loaded, new RegExp(`^return ${N}\\(\\)\\.${N}\\(\\)\\.bas_1\\.`))) return { matches: 0 };
    // its picture: the style's builder function, "url("+<picture>+")"
    const st = [...code.matchAll(new RegExp(`(${N})=this\\.${N}\\(${N},(${N})\\),${N}=${N};this\\.${N}=\\1\\.${N}\\(this,${N}\\("itemLiGarage",1,`, 'g'))];
    if (st.length !== 1) return { matches: 0 };
    const b = code.lastIndexOf(`function ${st[0][2]}(t){`, st[0].index);
    const pic = b >= 0 && new RegExp(`^[^{}]*\\{[^{}]*?"url\\("\\+(${N})\\+"\\)"`).exec(code.slice(b, b + 400));
    if (!pic) return { matches: 0 };
    const at = near(go);
    const text = `window.__tkGarage={show:${show},go:${go},load:${load},loaded:${loaded},icon:function(){return ${pic[1]}}};`;
    return { matches: 1, code: code.slice(0, at) + text + code.slice(at) };
  },
}, {
  /*
   * The game's own footer (news, chat, friends, clan + the news window and the clan dialog it draws itself) on the
   * battle list screen too (0.2.9; copies could not open the news there: the news window is part of the footer). The main
   * menu adds it as <x>.uaq(<el>(<Footer>),<noProps>); the battle list screen (its render shows the list component, the
   * one built with the battlesContainer style) ends with t.oaq(<root>.m9m())}: the footer goes after it, as the main
   * menu adds it, while window.__tkHud.listFooterOn() says so (setting listFooter).
   */
  id: 'listFooterReal',
  label: 'Footer on the battle list',
  apply(code) {
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    if (code.includes('__tkHud.listFooterOn')) return { matches: 0 };
    // the footer component: registered right before its styles (Ly(<Footer>,"",<Footer>,..),Sy(<s>,"FooterComponentStyle")
    const reg = [...code.matchAll(new RegExp(`${N}\\((${N}),"",\\1,${N},\\[${N},${N}\\]\\),${N}\\(${N},"FooterComponentStyle"`, 'g'))];
    if (reg.length !== 1) return { matches: reg.length };
    const F = reg[0][1];
    // the main menu's line: var <v>=<el>(<Footer>);<x>.uaq(<v>,<noProps>)
    const mm = [...code.matchAll(new RegExp(`var (${N})=(${N})\\(${esc(F)}\\);${N}\\.uaq\\(\\1,(${N})\\)`, 'g'))];
    if (mm.length !== 1) return { matches: 0 };
    const [, , El, NoProps] = mm[0];
    // the battle list screen: the component whose render shows the list component (whose render uses battlesContainer)
    const bc = [...code.matchAll(new RegExp(`\\.(${N})=function\\(\\)\\{var t=${N};return this\\.${N}\\.${N}\\(this,${N}\\("battlesContainer",1,t,`, 'g'))];
    if (bc.length !== 1) return { matches: 0 };
    const listCls = [...code.matchAll(new RegExp(`${N}\\((${N})\\)\\.far=function\\(t\\)\\{(?:(?!\\.far=function)[\\s\\S]){0,300}?\\.${esc(bc[0][1])}\\(\\)`, 'g'))];
    if (listCls.length !== 1) return { matches: 0 };
    const screens = [...code.matchAll(new RegExp(`${N}\\((${N})\\)\\.far=function\\(t\\)\\{`, 'g'))].filter((m) => {
      const body = code.slice(m.index, m.index + 4000);
      return body.includes(`${El}(${listCls[0][1]})`);
    });
    if (screens.length !== 1) return { matches: screens.length };
    // its end: ...;t.oaq(<root>.m9m())}  (the render's closing brace by counting)
    let i = screens[0].index + screens[0][0].length, depth = 1;
    for (; i < code.length && depth; i++) { if (code[i] === '{') depth++; else if (code[i] === '}') depth--; }
    const end = i - 1; // (the render's closing brace)
    const tail = /t\.oaq\(([\w$]+)\.m9m\(\)\)$/.exec(code.slice(end - 40, end));
    if (!tail) return { matches: 0 };
    const text = `,window.__tkHud&&window.__tkHud.listFooterOn&&window.__tkHud.listFooterOn()&&t.uaq(${El}(${F}),${NoProps})`;
    return { matches: 1, code: code.slice(0, end) + text + code.slice(end) };
  },
}, {
  /*
   * The battle preview's "Custom options: VIEW LIST" key: the game's F, now L (F opens the friends list, 0.2.9; L sits
   * next to O and I). Its hotkey component: ...paq(t.iav(<texts>().<VIEW_LIST>())),...n.hotKey=<F>(),n.onClick=...; the
   * key enum module (new <Code>("KeyF",..) / ("KeyL",..)) is one of this module's imports: <F> is checked to be KeyF
   * and replaced with <param>.$_$.<KeyL export>() (the module's own import, its label shows "L").
   */
  id: 'viewListL',
  label: 'Battle options list on L',
  apply(code) {
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    if (code.includes('/*tk-vl*/')) return { matches: 0 };
    const head = () => /[,{](\d+):\((?:t,n,i|t,n|t)\)=>\{/g;
    const modAt = (at) => {
      const m = [...code.slice(0, at).matchAll(head())].pop();
      if (!m) return null;
      const nre = head(); nre.lastIndex = at; const nx = nre.exec(code);
      return { id: m[1], from: m.index, to: nx ? nx.index : code.length };
    };
    const modById = (id) => { const h = `${id}:(t,n,i)=>{`; const i = code.indexOf(h); return i < 0 ? null : modAt(i + h.length); };
    const g = [...code.matchAll(new RegExp(`\\.(${N})=function\\(\\)\\{var t=${N};return this\\.${N}\\.${N}\\(this,${N}\\("VIEW_LIST",1,t,`, 'g'))];
    if (g.length !== 1) return { matches: g.length };
    const use = [...code.matchAll(new RegExp(`\\.paq\\(t\\.iav\\(${N}\\(\\)\\.${esc(g[0][1])}\\(\\)\\)\\)[\\s\\S]{0,700}?n\\.hotKey=(${N})\\(\\),n\\.onClick=`, 'g'))];
    if (use.length !== 1) return { matches: use.length };
    const keyF = use[0][1];
    const hk = use[0].index + use[0][0].lastIndexOf(`n.hotKey=${keyF}()`);
    const mod = modAt(hk);
    if (!mod) return { matches: 0 };
    const seg = code.slice(mod.from, mod.to);
    // the module's import of the key: <F>=<param>.$_$.<exp>; params = the IIFE's, arguments = its i(<id>) list
    const imp = new RegExp(`[,;]${esc(keyF)}=(${N})\\.\\$_\\$\\.(${N})[,;]`).exec(seg);
    const iife = /^[\s\S]{0,120}?!function\(([^)]*)\)\{/.exec(seg);
    // (the IIFE's call: from its last "}(t.exports"; a big module's list is long, 499 imports in 82347)
    const callAt = seg.lastIndexOf('}(t.exports');
    const call = callAt < 0 ? null : /^\}\((t\.exports(?:,i\(\d+\))*)\)/.exec(seg.slice(callAt));
    if (!imp || !iife || !call) return { matches: 0 };
    const arg = call[1].split(',')[iife[1].split(',').indexOf(imp[1])];
    const km = arg && /^i\((\d+)\)$/.exec(arg) ? modById(/^i\((\d+)\)$/.exec(arg)[1]) : null;
    if (!km) return { matches: 0 };
    const kseg = code.slice(km.from, km.to);
    const keyOf = (exp) => {
      const e = new RegExp(`t\\.\\$_\\$\\.${esc(exp)}=(${N})[,;]`).exec(kseg);
      const f = e && new RegExp(`function ${esc(e[1])}\\(\\)\\{return ${N}\\(\\),(${N})\\}`).exec(kseg);
      const v = f && new RegExp(`[,;]${esc(f[1])}=new ${N}\\("(Key[A-Z])",`).exec(kseg);
      return v ? v[1] : null;
    };
    if (keyOf(imp[2]) !== 'KeyF') return { matches: 0 };
    // KeyL: nothing imports it on its own; the key module's "key by name" export (t.$_$.<e>=function(t){switch(t)
    // {case"Null":...case"KeyL":return <getter>()...}) gives it
    const byName = new RegExp(`t\\.\\$_\\$\\.(${N})=function\\(t\\)\\{switch\\(t\\)\\{case"Null":`).exec(kseg);
    if (!byName || !kseg.slice(byName.index, byName.index + 20000).includes('case"KeyL":return')) return { matches: 0 };
    const old = `n.hotKey=${keyF}()`;
    return { matches: 1, code: `${code.slice(0, hk)}n.hotKey=/*tk-vl*/${imp[1]}.$_$.${byName[1]}("KeyL")${code.slice(hk + old.length)}` };
  },
}, {
  /*
   * End screen column titles: the game's English texts for kills / deaths are "D", "L", "D/L" (destroyed / lost). Their
   * text keys D, L, D_L are getters of the texts class that return a translation key; the end screen's column builder
   * looks the text up with t.<translate>(<texts>().<getter>()) (0.2.8: wrapping the getters did nothing). The looked-up
   * text is swapped there: English "D", "L", "D/L" -> "K", "D", "K/D"; other languages stay as they are.
   */
  id: 'kdLabels',
  label: 'K / D / K/D on the end screen',
  apply(code) {
    const N = '[\\w$]+';
    if (code.includes('/*tk-kd*/')) return { matches: 0 };
    const MAP = { D: 'K', L: 'D', D_L: 'K/D' };
    const ENGLISH = { D: 'D', L: 'L', D_L: 'D/L' };
    const hits = [];
    for (const key of Object.keys(MAP)) {
      const g = [...code.matchAll(new RegExp(`\\.(${N})=function\\(\\)\\{var t=${N};return this\\.${N}\\.${N}\\(this,${N}\\("${key}",1,t,function\\(t\\)\\{return t\\.(${N})\\(\\)\\},null\\)\\)\\}`, 'g'))];
      // (the getter returns itself: getter name = the name inside)
      if (g.length !== 1 || g[0][1] !== g[0][2]) return { matches: g.length };
      const getter = g[0][1].replace(/\$/g, '\\$');
      const use = [...code.matchAll(new RegExp(`${N}\\.${N}\\(${N}\\(\\)\\.${getter}\\(\\)\\)`, 'g'))];
      if (use.length !== 1) return { matches: use.length };
      hits.push({ at: use[0].index, len: use[0][0].length, text: `/*tk-kd*/(function(s){return s===${JSON.stringify(ENGLISH[key])}?${JSON.stringify(MAP[key])}:s})(${use[0][0]})` });
    }
    // (all three in the end screen's column builder, next to each other)
    if (Math.max(...hits.map((h) => h.at)) - Math.min(...hits.map((h) => h.at)) > 1000) return { matches: 0 };
    let out = code;
    for (const e of hits.sort((a, b) => b.at - a.at)) out = out.slice(0, e.at) + e.text + out.slice(e.at + e.len);
    return { matches: 1, code: out };
  },
}, {
  id: 'selfMenu',
  label: 'Your own name: menu in Tab, profile from the top bar',
  apply(code) {
    const N = '[\\w$]+';
    if (code.includes('window.__tkHud.selfMenu') || code.includes('window.__tkProfile=')) return { matches: 0 };
    const rows = [...code.matchAll(new RegExp(`(?<=n\\.disableClanProfileItem=!0,${N}\\}\\}\\(t\\),n\\.enabled=)(!${N}\\(t\\.props\\.itemKey\\.(${N}),${N}\\(t\\)(?:\\.was\\(\\))?\\.bas_1\\.${N}\\.${N}\\))(?=&&!${N}\\(t\\.props\\.itemKey\\.${N}," "\\))`, 'g'))];
    if (rows.length !== 2) return { matches: rows.length };
    // (the rows must be the Tab's and the end screen's players: their item keys' classes by toString)
    const esc = (s) => s.replace(/\$/g, '\\$');
    const ok = rows.every(([, , f]) => new RegExp(`return"(?:UserBattleStatistic\\(userId|UserBattleStat\\(id)="\\+this\\.${esc(f)}\\b`).test(code));
    if (!ok) return { matches: 0 };
    const prof = [...code.matchAll(new RegExp(`var n=t\\.was\\(\\)\\.bas_1\\.(${N})\\.(${N})\\+t\\.lau_1\\.${N};return window\\.open\\(n,"_blank"\\)`, 'g'))];
    if (prof.length !== 1) return { matches: 0 };
    const [, slot, field] = prof[0];
    // the menu's own "that's you" (its state builder, from the menu's props: userId, clanId, isOnline,
    // hasPremium): window.__tkHud.isMe(userId, the game's answer) decides, so the menu (Report, ...) and
    // Tab agree on it
    const local = [...code.matchAll(new RegExp(`(?<=,${N}=)(${N}\\(${N}\\.${N}\\.${N},n\\.userId\\))(?=,${N}=${N}\\.${N}\\.${N}>=${N}&&${N}>=${N}&&!${N}\\.${N}\\.${N}\\(n\\.userId\\))`, 'g'))];
    if (local.length !== 1) return { matches: 0 };
    const near = code.slice(local[0].index - 1500, local[0].index + 1500);
    if (!['n.clanId', 'n.isOnline', 'n.hasPremium', 'n.uid'].every((p) => near.includes(p))) return { matches: 0 };
    // "Report the gameplay (n)" = the menu's VOTE_FOR_USER item (in a battle, n = your votes left): the game adds it
    // without asking whether it's you: left out for you (window.__tkHud.selfExtras(isLocalUser) says so)
    const lu = [...code.matchAll(new RegExp(`n\\.isLocalUser=t\\.lau_1\\.(${N}),n\\.colorScheme=`, 'g'))];
    const vfs = [...code.matchAll(new RegExp(`${N}\\((${N})\\)\\.(${N})=function\\(\\)\\{var t=${N};return this\\.${N}\\.${N}\\(this,${N}\\("VOTE_FOR_USER"`, 'g'))];
    const vf = vfs.length === 1 ? vfs[0] : null;
    if (lu.length !== 1 || !vf) return { matches: 0 };
    const isLocal = lu[0][1];
    const vote = [...code.matchAll(new RegExp(`(?<=this\\.lau_1\\.${N}\\|\\|this\\.lau_1\\.${N}\\|\\|)(?=!n\\|\\|function\\(t,n\\)\\{var i,r=${N}\\(${N}\\);n\\.uaq\\(r,\\(i=t,function\\(t\\)\\{return t\\.xaq\\(function\\(t\\)\\{return function\\(n\\)\\{var i;return n\\.content=t\\.jav\\(${N}\\(\\)\\.${esc(vf[2])}\\(\\))`, 'g'))];
    if (vote.length !== 1 || Math.abs(lu[0].index - vote[0].index) > 20000) return { matches: 0 };
    const edits = [...rows.map((m) => ({ at: m.index, len: m[1].length, text: `(window.__tkHud&&window.__tkHud.selfMenu&&window.__tkHud.selfMenu()||${m[1]})` })),
      { at: local[0].index, len: local[0][1].length, text: `(window.__tkHud&&window.__tkHud.isMe?window.__tkHud.isMe(n.userId,${local[0][1]}):${local[0][1]})` },
      { at: vote[0].index, len: 0, text: `window.__tkHud&&window.__tkHud.selfExtras&&window.__tkHud.selfExtras(this.lau_1.${isLocal})||` }];
    let out = code;
    for (const e of edits.sort((a, b) => b.at - a.at)) out = out.slice(0, e.at) + e.text + out.slice(e.at + e.len);
    out += `\n;window.__tkProfile=function(s,u){var b=s&&s.bas_1&&s.bas_1.${slot}&&s.bas_1.${slot}.${field};return b&&u?b+u:null};`;
    return { matches: 1, code: out };
  },
}, {
  // Battle links (#/battle=<hex id>): the game reads the address only when the page loads; its
  // handler parses the id with its own hex-to-Long and sends GoToBattleInfoByBattleId (the server
  // answers; that's how private battles open). window.__tkLink(store, hex) does the same.
  id: 'battleLink',
  label: 'Battle links (private battles too)',
  apply(code) {
    const N = '[\\w$]+';
    const m = [...code.matchAll(new RegExp(`function (${N})\\(t\\)\\{var n=${N}\\.${N}\\(\\),i=(${N})\\(\\)\\.(${N});if\\(\\(${N}\\(n,${N}\\)\\?n:${N}\\(\\)\\)\\.${N}\\(i\\)\\)\\{var r=${N}\\(n,\\2\\(\\)\\.\\3\\),e=(${N})\\(r,16\\);null==e\\|\\|t\\.cas\\(new (${N})\\(e\\)\\)\\}return ${N}\\}`, 'g'))];
    if (m.length !== 1) return { matches: m.length };
    const [whole, , , , hexToLong, Go] = m[0];
    // (it must be GoToBattleInfoByBattleId)
    if (!new RegExp(`\\(${Go.replace(/\$/g, '\\$')}\\)\\.toString=function\\(\\)\\{return"GoToBattleInfoByBattleId\\(`).test(code)) return { matches: 0 };
    if (code.includes('window.__tkLink=')) return { matches: 0 }; // (already patched)
    const at = m[0].index + whole.length;
    const add = `window.__tkLink=function(s,h){var e=${hexToLong}(h,16);return null!=e&&(s.cas(new ${Go}(e)),!0)};`;
    return { matches: 1, code: code.slice(0, at) + add + code.slice(at) };
  },
}, {
  /*
   * Paints opened on a paint (the Hulls card's paint box, the garage search: the game's GoToGarageAndSelectItem) sometimes
   * showed another rarity than the paint's (his screenshot: RARE with Storm, an UNCOMMON paint, selected). Only two places
   * set the rarity filter (SetItemRarity): that action (the paint's rarity) and a restore of the rarity last picked by hand
   * (saved by the game), run whenever the server sends the garage's skins; when that came right after the pick, it won.
   * The pick notes its time (window.__tkPaintPick); the restore is skipped after it until the garage is left (preload
   * clears it then). Only 5 s at first (0.2.9): a later garage update still restored, and setting the rarity, even the same
   * one, selects another paint of it: the previewed paint switched by itself (his find, 0.2.13). The pick saved its rarity
   * as the last picked one anyway, so the next visit restores that.
   */
  id: 'paintRarity',
  label: 'Paints open on the picked paint\'s rarity',
  apply(code) {
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    if (code.includes('window.__tkPaintPick')) return { matches: 0 };
    const set = [...code.matchAll(new RegExp(`(${N})\\)\\.toString=function\\(\\)\\{return"SetItemRarity\\(rarity=`, 'g'))];
    const go = [...code.matchAll(new RegExp(`(${N})\\)\\.toString=function\\(\\)\\{return"GoToGarageAndSelectItem\\(category=`, 'g'))];
    if (set.length !== 1 || go.length !== 1) return { matches: 0 };
    const S = esc(set[0][1]);
    // the pick: inside GoToGarageAndSelectItem's constructor (its thunk), <store>.<dispatch>(new SetItemRarity(<paint>.<rarity>))
    const pick = [...code.matchAll(new RegExp(`function ${esc(go[0][1])}\\(t,n\\)\\{[^{}]{0,200}\\{[^{}]{0,300}\\{[^{}]{0,200}?(${N}\\.${N}\\(new ${S}\\(${N}\\.${N}\\)\\))\\}`, 'g'))];
    // the restore: <found>&&<store>.<dispatch>(new SetItemRarity(<saved>))}return
    const rest = [...code.matchAll(new RegExp(`(${N})&&(${N}\\.${N}\\(new ${S}\\(${N}\\)\\))\\}return `, 'g'))];
    if (pick.length !== 1 || rest.length !== 1) return { matches: 0 };
    const p = pick[0], r = rest[0];
    const pAt = p.index + p[0].length - 1 - p[1].length;
    const rAt = r.index + r[1].length + 2;
    const edits = [
      { at: pAt, len: p[1].length, text: `(window.__tkPaintPick=Date.now(),${p[1]})` },
      { at: rAt, len: 0, text: '!window.__tkPaintPick&&' },
    ].sort((a, b) => b.at - a.at);
    for (const e of edits) code = code.slice(0, e.at) + e.text + code.slice(e.at + e.len);
    return { matches: 1, code };
  },
}, {
  // Friends yellow in Tab and on the end screen (a game bug): the row builders ask the player's RemoteUserData
  // ("is a friend" = in the Friends state's accepted / newAccepted) and take NO when that data isn't loaded
  // (null==v?null:v.<isFriend>(t)), so a friend who joined sometimes shows white. The fallback asks the Friends
  // state by the player's id directly. 3 places today (Tab, end screen, the players' menu: "Add friend" for a friend).
  id: 'friendColor',
  label: 'Friends always yellow in Tab and on the end screen',
  apply(code) {
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    if (code.includes('/*tkFr*/')) return { matches: 0 };
    const fr = [...code.matchAll(new RegExp(`"Friends\\(userSearchState="[^;]{0,200}?", accepted="\\+${N}\\(this\\.(${N})\\)\\+", newAccepted="\\+${N}\\(this\\.(${N})\\)`, 'g'))];
    if (fr.length !== 1) return { matches: 0 };
    const [, ac, na] = fr[0];
    const qs = [...code.matchAll(new RegExp(`\\.(?<q>${N})=function\\(t\\)\\{var n=t\\.(?<st>${N})\\.(?<f>${N})\\.${esc(na)}\\.(?<has>${N})\\(this\\.(?<id>${N})\\);return t\\.\\k<st>\\.\\k<f>\\.${esc(ac)}\\.\\k<has>\\(this\\.\\k<id>\\)\\|\\|n\\}`, 'g'))];
    if (qs.length !== 1) return { matches: 0 };
    const { q, st, f, has } = qs[0].groups;
    const sites = [...code.matchAll(new RegExp(`null==(${N})\\?null:\\1\\.${esc(q)}\\(t\\)`, 'g'))];
    if (sites.length < 2) return { matches: 0 };
    const edits = [];
    for (const s of sites) {
      // the player's id: from the lookup that gave v, <v>=<state>.<remote users>.<map>.<get>(<id>), shortly before
      const before = code.slice(Math.max(0, s.index - 1500), s.index);
      const look = [...before.matchAll(new RegExp(`(?:^|[,(;\\s])${esc(s[1])}=(?:t\\.${esc(st)}|${N})\\.${N}\\.${N}\\.${N}\\((${N}\\.${N}(?:\\(\\))?)\\)`, 'g'))];
      if (!look.length) return { matches: 0 };
      const id = look[look.length - 1][1];
      const fs = `t.${st}.${f}`;
      edits.push({ at: s.index, len: s[0].length, text: `/*tkFr*/(null==${s[1]}?${fs}.${ac}.${has}(${id})||${fs}.${na}.${has}(${id}):${s[1]}.${q}(t))` });
    }
    for (const e of edits.sort((a, b) => b.at - a.at)) code = code.slice(0, e.at) + e.text + code.slice(e.at + e.len);
    return { matches: 1, code };
  },
}, {
  /*
   * Friends in the ENEMY team yellow in Tab too (0.2.17, his find: a friend on the other team stayed white). Tab's name
   * cell has two variants: enemy (team mode, another team than yours) without the friend and clan flags, else with them.
   * The enemy one gets the friend flag as well (clan mates stay as the game has them). Found as the enemy variant right
   * before the other one, with the same uid / clan / local fields; the friend field taken from the other one.
   */
  id: 'friendEnemy',
  label: 'Friends yellow in the enemy team (Tab)',
  apply(code) {
    if (code.includes('/*tkFe*/')) return { matches: 0 };
    const N = '[\\w$]+';
    const ms = [...code.matchAll(new RegExp(`(?<head>return n\\.uid=t\\.props\\.itemKey\\.(?<u>${N}),n\\.clanTag=t\\.props\\.itemKey\\.(?<c>${N}),)(?<tail>n\\.isLocalUser=t\\.props\\.itemKey\\.(?<l>${N}),n\\.colorScheme=)`
      + `[^]{0,900}?return n\\.uid=t\\.props\\.itemKey\\.\\k<u>,n\\.clanTag=t\\.props\\.itemKey\\.\\k<c>,n\\.isClanMateUser=t\\.props\\.itemKey\\.${N},n\\.userIsAFriend=t\\.props\\.itemKey\\.(?<fr>${N}),n\\.isLocalUser=t\\.props\\.itemKey\\.\\k<l>,`, 'g'))];
    if (ms.length !== 1) return { matches: ms.length };
    const m = ms[0];
    const at = m.index + m.groups.head.length;
    return { matches: 1, code: `${code.slice(0, at)}/*tkFe*/n.userIsAFriend=t.props.itemKey.${m.groups.fr},${code.slice(at)}` };
  },
}, {
  /*
   * Disconnected players stay in Tab (0.2.17, his wish). The battle's server sends one "removed" for a disconnect (F5,
   * window closed) and a real leave: the player leaves BattleUsers.onlineUsers, his stats stay; Tab's rows are the stats
   * of the online ones. Only the battle list knows who still belongs to the battle (a disconnected player is kicked
   * after ~90 s): the client asks it then and says which ones are only away (window.__tkHud.tabAway(id)); their rows
   * stay, greyed out by the client. Found by BattleUsers' toString (onlineUsers, stats) and Tab's filter of the stats.
   */
  id: 'tabAway',
  label: 'Disconnected players stay in Tab',
  apply(code) {
    if (code.includes('window.__tkHud.tabAway(')) return { matches: 0 };
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    const bu = [...code.matchAll(new RegExp(`return"BattleUsers\\(onlineUsers="\\+${N}\\(this\\.(?<on>${N})\\)\\+", uids=[^;]{0,400}?, stats="\\+${N}\\(this\\.(?<stats>${N})\\)`, 'g'))];
    if (bu.length !== 1) return { matches: 0, missing: 'BattleUsers' };
    const { on, stats } = bu[0].groups;
    // Tab: for each stats entry, kept if its player is online: "<state>.<onlineUsers>.has(e.key()) && map.put(e.key(), e.value())"
    const ms = [...code.matchAll(new RegExp(`(?<cond>t\\.bas_1\\.(?<U>${N})\\.${esc(on)}\\.(?<has>${N})\\((?<h>${N})\\.(?<k>${N})\\(\\)\\))&&(?<m>${N})\\.(?<put>${N})\\(\\k<h>\\.\\k<k>\\(\\),\\k<h>\\.(?<v>${N})\\(\\)\\)`, 'g'))];
    if (ms.length !== 1) return { matches: ms.length };
    const m = ms[0];
    const head = code.slice(Math.max(0, m.index - 400), m.index);
    if (!new RegExp(`t\\.bas_1\\.${esc(m.groups.U)}\\.${esc(stats)}`).test(head)) return { matches: 0, missing: 'stats loop' };
    const { cond, h, k } = m.groups;
    const text = `(${cond}||window.__tkHud&&window.__tkHud.tabAway&&window.__tkHud.tabAway(${h}.${k}()))`;
    return { matches: 1, code: code.slice(0, m.index) + text + code.slice(m.index + cond.length) };
  },
}, {
  /*
   * Leaving the paints tab with a paint previewed that isn't equipped: the game puts the equipped paint back, but the
   * paints view (still there for that moment) sees no selected paint (the tab change cleared it) and selects one: the
   * equipped paint if the open rarity tab has it, else that tab's FIRST paint, and previews it (his find, 0.2.13: Zeus via
   * the search opened RARE, Storm equipped, leaving showed Africa). Its store mapping now only selects while the garage's
   * current category is still the paints'.
   */
  id: 'paintLeave',
  label: 'Leaving paints shows your equipped paint',
  apply(code) {
    const N = '[\\w$]+';
    if (code.includes('/*tkPl*/')) return { matches: 0 };
    const gc = [...code.matchAll(new RegExp(`return"Garage\\(itemsOnDepot=[^;]{0,600}?, currentCategory="\\+this\\.(${N})\\.toString\\(\\)`, 'g'))];
    if (gc.length !== 1) return { matches: 0 };
    const cur = gc[0][1];
    const re = new RegExp(`for\\(var (?<r>${N})=t\\.${N}\\.${N},(?<e>${N})=\\k<r>\\.${N},(?<u>${N})=\\k<r>\\.${N},(?<s>${N})=\\k<u>\\.${N}\\((?<cat>${N})\\(\\)\\)`
      + `[^]{0,1500}?(?<S>${N})=\\k<r>\\.${N},(?<C>${N})=${N}\\(\\)\\.${N}\\(\\k<S>,\\k<u>\\)[^]{0,400}?`
      + `(?<disp>${N}\\(\\k<S>,(?<M>${N})\\.${N}\\)\\|\\|t\\.cas\\(new ${N}\\(\\k<M>\\.${N}\\)\\),\\k<M>\\.equals\\([^;]{0,60}?\\)\\|\\|t\\.cas\\(new ${N}\\(\\k<M>\\)\\));`, 'g');
    const m = [...code.matchAll(re)];
    if (m.length !== 1) return { matches: m.length };
    const g = m[0].groups;
    const at = m[0].index + m[0][0].length - 1 - g.disp.length;
    const text = `/*tkPl*/(${g.r}.${cur}.equals(${g.cat}())&&(${g.disp}))`;
    return { matches: 1, code: code.slice(0, at) + text + code.slice(at + g.disp.length) };
  },
}, {
  /*
   * DM score box (0.2.14, found from his friend's screenshot: blue = yours stayed 0): the box (the class that handles
   * UpdateKillScoreHudMessage) shows the leader's score and that of "you", a user id it learns once, from the event sent
   * when your tank's entity is set up (handler: you = <query>(this.<entity>, tank).<userId>). A HUD built again later (the
   * client does that on V, a window resize, a HUD switch) never gets that event: its "you" stays 0 = no player. The id is
   * kept (window.__tkDmMe) and a new box starts with it.
   */
  id: 'dmMe',
  label: 'Your score in the DM score box',
  apply(code) {
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    if (code.includes('window.__tkDmMe')) return { matches: 0 };
    const cls = [...code.matchAll(new RegExp(`(${N})\\)\\.toString=function\\(\\)\\{return"UpdateKillScoreHudMessage\\(`, 'g'))];
    if (cls.length !== 1) return { matches: cls.length };
    const reg = [...code.matchAll(new RegExp(`${N}\\(${esc(cls[0][1])}\\),0,!1,`, 'g'))];
    if (reg.length !== 1) return { matches: reg.length };
    const from = Math.max(0, reg[0].index - 4000);
    const win = code.slice(from, reg[0].index);
    const hs = [...win.matchAll(new RegExp(`function\\(t\\)\\{return function\\(n\\)\\{var i=n\\.${N};return t\\.(?<me>${N})=(?=${N}\\(t\\.(?<ent>${N}),i\\)\\.${N},${N}\\}\\}\\(this\\))`, 'g'))];
    if (hs.length !== 1) return { matches: hs.length };
    const { me, ent } = hs[0].groups;
    const ctor = [...code.matchAll(new RegExp(`this\\.${esc(me)}=(?=new ${N}\\(0,0\\),this\\.${esc(ent)}=new ${N}\\})`, 'g'))];
    if (ctor.length !== 1) return { matches: ctor.length };
    const edits = [
      { at: from + hs[0].index + hs[0][0].length, text: 'window.__tkDmMe=' },
      { at: ctor[0].index + ctor[0][0].length, text: 'window.__tkDmMe||' },
    ].sort((a, b) => b.at - a.at);
    for (const e of edits) code = code.slice(0, e.at) + e.text + code.slice(e.at);
    return { matches: 1, code };
  },
}, {
  /*
   * The chat history coming back after fullscreen (0.2.14, found with a log): the lines show while now < last message +
   * 10 s (the component's own "last" time). Its canvas laid out again ("onChatRebuild") sends its hide time to a keeper,
   * which replays the last lines (each sets "last" = now) and then sends the hide time back. A HUD built anew (the client
   * does that on a window resize, so on F11) makes a NEW component with "last" = 0: its first layout pass replayed the
   * lines before it could take the time back, so "last" = now, and the next pass told the keeper that: the old lines
   * showed for 10 s again. Now a new component starts with the old one's "last" (window.__tkChatLast, kept when one goes;
   * cleared for a new battle in preload), and a layout pass never changes it. Also (found next): its state subscription's
   * first call at setup set "last" = now (see below).
   */
  id: 'chatKeep',
  label: 'Chat history stays faded when the HUD is rebuilt',
  apply(code) {
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    if (code.includes('window.__tkChatLast')) return { matches: 0 };
    const cb = [...code.matchAll(new RegExp(`var (?<i>${N}),(?<r>${N});return \\k<r>=n,(?<Y>${N})\\(\\k<i>=t\\)\\.(?<send>${N})\\(new ${N}\\((?<X>${N})\\(\\k<i>\\)\\)\\),\\k<i>\\.(?<m>${N})\\.${N}=\\k<r>,\\k<Y>\\(\\k<i>\\)\\.\\k<send>\\(\\k<i>\\.\\k<m>\\),(?<G>${N})\\}\\)\\.callableName="onChatRebuild"`, 'g'))];
    if (cb.length !== 1) return { matches: cb.length };
    const g = cb[0].groups;
    // ("last": the field the hide time is made of, X(t) = plus(t.<last>, 10 s))
    const xf = [...code.matchAll(new RegExp(`function ${esc(g.X)}\\(t\\)\\{return ${N}\\(t\\.(${N}),`, 'g'))];
    if (xf.length !== 1) return { matches: 0 };
    const last = xf[0][1];
    const ctor = [...code.matchAll(new RegExp(`function (${N})\\(\\)\\{[^{}]{0,200}?this\\.${esc(last)}=(${N}\\(0\\)),`, 'g'))];
    if (ctor.length !== 1) return { matches: ctor.length };
    const cls = ctor[0][1];
    const pz = [...code.matchAll(new RegExp(`\\(${esc(cls)}\\)\\.${N}=function\\(\\)\\{(?=[^{}]{0,300}?\\.${esc(g.send)}\\(new ${N}\\(${esc(g.X)}\\(this\\)\\)\\))`, 'g'))];
    if (pz.length !== 1) return { matches: pz.length };
    // its state subscription (input open, show chat) sets "last" = now on a change, so the lines show again; it also
    // runs once when the component starts (old state null): a new component showed the old lines for 10 s (the real
    // cause of F11 in / out). Now only a real change does.
    const sc = [...code.matchAll(new RegExp(`function\\((?<a>${N}),(?<b>${N})\\)\\{var (?<r>${N}),(?<e>${N});return \\k<e>=\\k<a>,\\(\\k<r>=t\\)\\.${esc(last)}=(?=\\k<r>\\.${N}\\(\\)\\.${N}\\(\\),[^]{0,300}?callableName="onStateChange")`, 'g'))];
    if (sc.length !== 1) return { matches: sc.length };
    const edits = [
      { at: sc[0].index + sc[0][0].length, len: 0, text: `null==${sc[0].groups.b}?${sc[0].groups.r}.${last}:` },
      // the layout pass: "last" as it was before it
      { at: cb[0].index, len: cb[0][0].length, text: cb[0][0].replace(`var ${g.i},${g.r};return `, () => `var ${g.i},${g.r},__tkL=t.${last};return `)
        .replace(`,${g.G}})`, () => `,t.${last}=__tkL,${g.G}})`) },
      // a new component: the old one's "last"
      { at: ctor[0].index + ctor[0][0].length - ctor[0][2].length - 1, len: ctor[0][2].length, text: `(window.__tkChatLast!=null?window.__tkChatLast:${ctor[0][2]})` },
      // one going: its "last" kept
      { at: pz[0].index + pz[0][0].length, len: 0, text: `window.__tkChatLast=this.${last};` },
    ].sort((a, b) => b.at - a.at);
    for (const e of edits) code = code.slice(0, e.at) + e.text + code.slice(e.at + e.len);
    return { matches: 1, code };
  },
}, {
  /*
   * "Remember me" (0.2.15, his wish). The login form's box starts ticked (the login state's rememberMe defaults to true);
   * the 2FA step's box (the same flag, SetRememberMe) always started unticked although the flag was on: it now shows the
   * flag. Unticking either asks first (window.__tkHud.rememberOff(run, login): true = asked; run() = untick after all;
   * login = the state's login field, the name typed): without it a login not saved in the account switcher can't be added.
   */
  id: 'rememberMe',
  label: 'Remember me: stays on unless you confirm',
  apply(code) {
    if (code.includes('window.__tkHud.rememberOff(')) return { matches: 0 };
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    // the login state: its rememberMe field (toString) and its store slot (the 2FA request reads it from there)
    const f = [...code.matchAll(new RegExp(`return"LoginByPasswordState\\(login="\\+this\\.(${N})\\+", password="\\+this\\.${N}\\+", rememberMe="\\+this\\.(${N})\\+`, 'g'))];
    if (f.length !== 1) return { matches: 0, missing: 'state' };
    const [, login, rem] = f[0];
    const slots = new Set([...code.matchAll(new RegExp(`\\.bas_1\\.(${N})\\.${esc(rem)}\\)`, 'g'))].map((m) => m[1]));
    if (slots.size !== 1) return { matches: 0, missing: 'slot' };
    const slot = [...slots][0];
    // the two boxes: "checked = <start>, onClicked = dispatch SetRememberMe(<ticked>)"; <Set> must be SetRememberMe
    const boxes = [...code.matchAll(new RegExp(`return n\\.checked=(?<start>!0|!1),n\\.onClicked=function\\(t\\)\\{return function\\(n\\)\\{return (?<disp>t\\.(?<was>${N})\\(\\)\\.(?<cas>${N})\\(new (?<set>${N})\\(n\\)\\)),(?<unit>${N})\\}\\}\\(t\\)`, 'g'))]
      .filter((m) => {
        // (the class behind <set>: imported in this module under an export key; one of the classes exported under that
        // key prints "SetRememberMe(")
        const head = code.lastIndexOf(':(t,n,i)=>{', m.index);
        const imp = new RegExp(`[,{ ]${esc(m.groups.set)}=${N}\\.\\$_\\$\\.(${N})[,;]`).exec(code.slice(head, m.index));
        if (!imp) return false;
        const classes = [...code.matchAll(new RegExp(`\\$_\\$\\.${esc(imp[1])}=(${N})[,;}]`, 'g'))].map((y) => y[1]);
        return classes.some((cls) => code.includes(`(${cls}).toString=function(){return"SetRememberMe(`));
      });
    if (boxes.length !== 2 || boxes.filter((m) => m.groups.start === '!1').length !== 1) return { matches: boxes.length, missing: 'boxes' };
    const edits = [];
    for (const m of boxes) {
      const g = m.groups;
      const s = m[0];
      let t = s.replace(`return ${g.disp},${g.unit}`,
        `return (n||!window.__tkHud||!window.__tkHud.rememberOff||!window.__tkHud.rememberOff(function(){t.${g.was}().${g.cas}(new ${g.set}(!1))},t.${g.was}().bas_1.${slot}.${login}))&&${g.disp},${g.unit}`);
      // (the 2FA step's: the flag as it is)
      if (g.start === '!1') t = t.replace('n.checked=!1,', () => `n.checked=!!t.${g.was}().bas_1.${slot}.${rem},`);
      edits.push({ at: m.index, len: s.length, text: t });
    }
    for (const e of edits.sort((a, b) => b.at - a.at)) code = code.slice(0, e.at) + e.text + code.slice(e.at + e.len);
    return { matches: 1, code };
  },
}, {
  /*
   * Log out asks first (0.2.15, his wish): the game's logout step (a thunk: removes the one-time, "remember me" and
   * invite keys, then the login screen) runs only after the client's box is confirmed, when the account switcher has more
   * than one saved account (window.__tkHud.logoutAsk(run): true = asked, the step waits; run() = the step after all).
   * Found by its key removal: the method it calls second removes "entrance_hash_key" and "name-userHash". Held is the
   * function that dispatches it and then reloads the page (the top bar's exit button, the app bridge's logout).
   */
  id: 'logoutAsk',
  label: 'Log out asks first (with several saved accounts)',
  apply(code) {
    if (code.includes('window.__tkHud.logoutAsk(')) return { matches: 0 };
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    const all = [...code.matchAll(new RegExp(`function (?<f>${N})\\(t\\)\\{return (?<o>${N})\\(\\)\\.${N}\\(\\),\\k<o>\\(\\)\\.(?<rm>${N})\\(\\),\\k<o>\\(\\)\\.${N}\\(\\),t\\.(?<cas>${N})\\(new ${N}\\(null\\)\\),t\\.\\k<cas>\\(new ${N}\\(t\\.bas_1\\.${N}\\.${N},null\\)\\),(?<unit>${N})\\}`, 'g'))];
    const m = all.filter((x) => new RegExp(`\\.${esc(x.groups.rm)}=function\\(\\)\\{var t=${N}\\(this\\)\\.${N}\\(\\);t\\.${N}\\("entrance_hash_key"\\),t\\.${N}\\("name-userHash"\\)\\}`).test(code));
    if (m.length !== 1) return { matches: m.length };
    const { f, unit } = m[0].groups;
    // (the step is the action class's thunk: "function <Z>(){<L>=this,<base>.call(this,<f>)}"; it's dispatched by one
    // function only, which reloads the page right after: "function <v>(t){return ...,t.cas((null==<L>&&new <Z>,<L>)),
    // <reload>(),<unit>}". That one is held: holding only the step let the reload through, a refresh without log out)
    const act = [...code.matchAll(new RegExp(`function (?<z>${N})\\(\\)\\{(?<l>${N})=this,${N}\\.call\\(this,${esc(f)}\\)\\}`, 'g'))];
    if (act.length !== 1) return { matches: 0, missing: 'action' };
    const { z, l } = act[0].groups;
    const go = [...code.matchAll(new RegExp(`function (?<v>${N})\\(t\\)\\{return [^{}]{0,80}?t\\.${N}\\(\\(null==${esc(l)}&&new ${esc(z)},${esc(l)}\\)\\),${N}\\(\\),${esc(unit)}\\}`, 'g'))];
    if (go.length !== 1) return { matches: 0, missing: 'dispatch' };
    const v = go[0].groups.v;
    const at = go[0].index + `function ${v}(t){`.length;
    const ask = `if(!window.__tkLogoutOk&&window.__tkHud&&window.__tkHud.logoutAsk&&window.__tkHud.logoutAsk(function(){window.__tkLogoutOk=!0;try{${v}(t)}finally{window.__tkLogoutOk=!1}}))return ${unit};`;
    // (a mark that the patch is in, set when the module runs: only then the page hides the game's own "Exit the game"
    // box (window.noLogoutConfirmation); without the patch the game's box stays)
    const end = go[0].index + go[0][0].length;
    code = code.slice(0, end) + 'window.__tkLogoutPatched=!0;' + code.slice(end);
    return { matches: 1, code: code.slice(0, at) + ask + code.slice(at) };
  },
}, {
  /*
   * The battle taken out of the background (0.2.14, his wish: the AFK kick over the battle list as professional as
   * possible). The game stops running the battle while it isn't shown (a store watcher: hidden or not in front ->
   * "enter background", else "leave background"; it only acts when that changes). The pause menu's battle list hides
   * it, so the server's AFK kick (and its "removed from battle due to inactivity" box) waited until the battle was
   * shown again. window.__tkBattleFront() sends the watcher's own "leave background" action: the battle runs on behind
   * the list, the kick and its box come as from the pause menu.
   */
  id: 'battleFront',
  label: 'AFK kick over the battle list (with the game\'s message)',
  apply(code) {
    if (code.includes('window.__tkBattleFront=')) return { matches: 0 };
    const N = '[\\w$]+';
    const m = [...code.matchAll(new RegExp(`this\\.${N}=new ${N}\\(${N},\\((?<u>${N})=this,function\\(t\\)\\{return t\\?\\k<u>\\.(?<st>${N})\\.(?<cas>${N})\\((?<bg>${N})\\):\\k<u>\\.\\k<st>\\.\\k<cas>\\((?<fg>${N})\\),${N}\\}\\)\\)`, 'g'))];
    if (m.length !== 1) return { matches: m.length };
    const { u, st, cas, fg } = m[0].groups;
    // (it must be the BattleViewState watcher: the same constructor reads the battle view's "hidden" first)
    const before = code.slice(Math.max(0, m[0].index - 600), m[0].index);
    if (!/callableName="onChange"/.test(before)) return { matches: 0 };
    const at = m[0].index + m[0][0].length;
    return { matches: 1, code: code.slice(0, at) + `,window.__tkBattleFront=function(){${u}.${st}.${cas}(${fg})}` + code.slice(at) };
  },
}, {
  /*
   * The battle goes on behind the settings (0.2.19, his find: opened from the pause menu, the battle froze behind the
   * blur). The same watcher as battleFront: "hidden or not in front" -> enter background (the battle stops). While the
   * client's settings panel is open over the battle (__tkHud.keepBattle), it stays in front, as under the pause menu.
   */
  /*
   * The invitation box's bar and closing agree (0.2.19, his find: "the bar resets and starts over, but the box closes on
   * the old time"). The notification box (an invitation: 10 s) runs a frame loop: time left = timeInMs - (now - its
   * start), written into its <progress>, at 0 it removes the notification. Unmounting it only dropped its Y / N keys,
   * not the loop: when the game rebuilt the box (a fresh one, bar full again), the old loop ran on and closed it early.
   * Now unmounting also stops the loop.
   * Replies to invitations have no Yes / Close listeners. The game gives the box a fresh key on each redraw,
   * so use the queued user notification itself for the start time, including those three-second replies.
   */
  id: 'inviteTimer',
  label: 'Invitation box: bar and closing agree',
  apply(code) {
    if (code.includes('/*tk-invt*/')) return { matches: 0 };
    const N = '[\\w$]+';
    const props = [...code.matchAll(/(?<note>[\w$]+) instanceof (?<user>[\w$]+)&&\k<note>\.[\w$]+,(?<p>[\w$]+)\.displayClanTag=[\w$]+,\k<p>\.timeInMs=\k<note>\.[\w$]+,\k<p>\.buttonYesListener=\k<note>\.[\w$]+,\k<p>\.buttonCloseListener=\k<note>\.[\w$]+,/g)];
    if (props.length !== 1) return { matches: 0, missing: 'notification props' };
    const { note, user, p } = props[0].groups;
    const after = props[0].index + props[0][0].length;
    code = code.slice(0, after) + `${p}.tkNote=${note} instanceof ${user}?${note}:null,` + code.slice(after);
    // the loop: t.<raf>=window.requestAnimationFrame(... n.props.timeInMs ...)
    const loop = [...code.matchAll(new RegExp(`function (?<fn>${N})\\(t\\)\\{var n,i=window;t\\.(?<raf>${N})=i\\.requestAnimationFrame\\(\\(n=t,function\\(t\\)\\{var i=n\\.props\\.timeInMs`, 'g'))];
    if (loop.length !== 1) return { matches: 0, missing: 'loop' };
    // the mount: this.<start>=<now>(),null==this.props.timeInMs||<loop>(this)
    const mount = [...code.matchAll(new RegExp(`this\\.(?<st>${N})=(?<now>${N})\\(\\),null==this\\.props\\.timeInMs\\|\\|${loop[0].groups.fn.replace(/\$/g, '\\$')}\\(this\\)`, 'g'))];
    if (mount.length !== 1) return { matches: 0, missing: 'mount' };
    const mt = mount[0];
    const keep = `this.${mt.groups.st}=(function(p,n){var k=p.tkNote||p.buttonYesListener||p.buttonCloseListener;if(!k)return n;`
      + `var M=window.__tkNoteT||(window.__tkNoteT=new WeakMap);M.has(k)||M.set(k,n);return M.get(k)})(this.props,${mt.groups.now}())`;
    code = code.slice(0, mt.index) + keep + code.slice(mt.index + `this.${mt.groups.st}=${mt.groups.now}()`.length);
    const raf = loop[0].groups.raf.replace(/\$/g, '\\$');
    // its component: the constructor sets "this.<raf>=0"; its unmount = fav (the keys only)
    // (the class helper ($q, Nq since update #850) as any name)
    const un = [...code.matchAll(new RegExp(`(?<q>${N})\\((?<c>${N})\\)\\.fav=function\\(\\)\\{(?<body>this\\.${N}\\.${N}\\(\\))\\},\\k<q>\\(\\k<c>\\)\\.componentWillUnmount=function\\(\\)\\{return this\\.fav\\(\\)\\}`, 'g'))]
      .filter((x) => new RegExp(`function ${x.groups.c.replace(/\$/g, '\\$')}\\(\\)\\{[^}]{0,400}this\\.${raf}=0,`).test(code));
    if (un.length !== 1) return { matches: un.length };
    const at = un[0].index + un[0][0].indexOf(un[0].groups.body) + un[0].groups.body.length;
    return { matches: 1, code: code.slice(0, at) + `,/*tk-invt*/window.cancelAnimationFrame(this.${loop[0].groups.raf})` + code.slice(at) };
  },
}, {
  /*
   * Engine sound starts over when the direction flips (0.2.20, his find + wish: switching between W and S kept playing
   * the same rev-up / moving sound on). The tank's engine sound (module 87072, sounds "idle engine" / "moving engine")
   * switches between SILENT / IDLE / MOVING / TURNING by the controls (ChassisControlQuery(moving, turning), 0.25 s
   * steady): a quick W -> S stays MOVING, its sound (one source "acceleration, then the move loop", MoveSoundId) runs
   * on. (1st try skipped the rev-up after a short stop: his "it should just restart from the beginning".)
   * Here: the query's two fillers (hover chassis: HoverChassisControlState forwardSpeed; tracked: the signed forward
   * axis) also note the direction (query.__tkDir -1 / 0 / 1); the engine's frame calls __tkHud.engineDir(playing state,
   * query, new state, component, restart) right after it read the state; restart = the game's own IDLE then MOVING
   * switch in one go (the moving sound stopped with its 0.2 s fade, started again from its start).
   */
  id: 'engineRev',
  label: 'Engine sound: starts over when the direction flips',
  apply(code) {
    if (code.includes('/*tk-engine*/')) return { matches: 0 };
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    // the query's "moving" field
    const q = code.match(new RegExp(`"ChassisControlQuery\\(moving="\\+this\\.(?<mv>${N})\\+", turning="`));
    if (!q) return { matches: 0, missing: 'query' };
    const mv = esc(q.groups.mv);
    // its fillers: hover = function(a){return a.<mv>=<moving fn>(<comp>),...}, tracked = function(a){return a.<mv>=!(0===<x>.<y>.<z>),...}
    const fills = [...code.matchAll(new RegExp(`function\\((?<a>[a-z])\\)\\{return \\k<a>\\.${mv}=(?:(?<pf>${N})\\((?<o>${N})\\)|!\\(0===(?<fw>${N}\\.${N}\\.${N})\\)),`, 'g'))];
    if (fills.length !== 2) return { matches: 0, missing: `fillers ${fills.length}` };
    const ins = [];
    for (const f of fills) {
      let fw = f.groups.fw;
      if (!fw) {
        // the hover one's moving fn: function <pf>(t){return!(0===t.<x>.<forward>&&0===t.<x>.<right>)}
        const pm = code.match(new RegExp(`function ${esc(f.groups.pf)}\\(t\\)\\{return!\\(0===t\\.(?<x>${N})\\.(?<f>${N})&&0===t\\.\\k<x>\\.${N}\\)\\}`));
        if (!pm) return { matches: 0, missing: 'hover forward' };
        fw = `${f.groups.o}.${pm.groups.x}.${pm.groups.f}`;
      }
      const at = f.index + `function(${f.groups.a}){return `.length;
      ins.push({ at, text: `${f.groups.a}.__tkDir=${fw}>0?1:${fw}<0?-1:0,` });
    }
    // the engine's state switch: function <fn>(t,n){switch(t.<state>=n,t.<state>.k3_1){case 0: ... case 2:...(t,t.<moving>);break;
    const sw = [...code.matchAll(new RegExp(`function (?<fn>${N})\\((?<t>[a-z]),(?<n>[a-z])\\)\\{switch\\(\\k<t>\\.(?<st>${N})=\\k<n>,\\k<t>\\.\\k<st>\\.k3_1\\)\\{case 0:[^}]{0,200}?case 2:${N}\\(\\k<t>,\\k<t>\\.${N}\\),${N}\\(\\k<t>,\\k<t>\\.${N}\\);break;`, 'g'))];
    if (sw.length !== 1) return { matches: 0, missing: 'engine switch' };
    const { fn, st } = sw[0].groups;
    // its frame: .iao=function(t,n){var i,r=<state of>(this); ... &&<fn>(this,r)
    const fr = [...code.matchAll(new RegExp(`\\.${N}=function\\(t,n\\)\\{var i,r=(?<en>${N})\\(this\\);(?=[^}]{0,300}&&${esc(fn)}\\(this,r\\))`, 'g'))];
    if (fr.length !== 1) return { matches: 0, missing: 'engine frame' };
    // the state reader: function <en>(t){var n=<query>(t.<q>,t...); ... :<IDLE>()}
    const en = code.match(new RegExp(`function ${esc(fr[0].groups.en)}\\(t\\)\\{var n=${N}\\(t\\.(?<qf>${N}),t\\.${N}\\(\\)\\);[^]{0,500}?:(?<idle>${N})\\(\\)\\}`));
    if (!en) return { matches: 0, missing: 'engine state' };
    ins.push({ at: fr[0].index + fr[0][0].length, text: `/*tk-engine*/window.__tkHud&&window.__tkHud.engineDir&&window.__tkHud.engineDir(this.${st},this.${en.groups.qf},r,this,function(s){${fn}(s,${en.groups.idle}()),${fn}(s,r)});` });
    ins.sort((a, b) => b.at - a.at);
    for (const x of ins) code = code.slice(0, x.at) + x.text + code.slice(x.at);
    return { matches: 1, code };
  },
}, {
  /*
   * Who invites you (0.2.19, his wish: the name clickable, a way to the battle in the battle list): the notification
   * box's state function takes the shown notification and, for a user's one, that user's data by the user's id; the id
   * goes to window.__tkInvite ({ id, note, at }). Keep the queued object across redraws.
   */
  id: 'inviteInfo',
  label: 'Invitation box: who invites you',
  apply(code) {
    if (code.includes('window.__tkInvite=')) return { matches: 0 };
    const N = '[\\w$]+';
    const m = [...code.matchAll(new RegExp(`(?<u>${N})=(?<e>${N})\\.${N}\\.${N}\\?${N}\\(\\k<e>\\.${N}\\.${N}\\):null;if\\(\\k<u> instanceof ${N}\\)\\{var ${N}=\\k<e>\\.${N}\\.${N},(?<o>${N})=\\k<u>\\.${N};(?<r>${N})=\\(`, 'g'))]
      // (the notification box's own: its result is the state the box (with "timeInMs") is built from, close after)
      // (r=(<the users' map>).<get>(<id>)}else r=null;)
      .filter((x) => new RegExp(`^[^;{}]*\\)\\.${N}\\(${x.groups.o.replace(/\$/g, '\\$')}\\)\\}else ${x.groups.r.replace(/\$/g, '\\$')}=null;`).test(code.slice(x.index + x[0].length, x.index + x[0].length + 200)));
    if (m.length !== 1) return { matches: m.length };
    const at = m[0].index + m[0][0].length - `${m[0].groups.r}=(`.length;
    // (and null for any other notification: preload styles only users' ones (the invitation, the answers to yours))
    const iff = m[0].index + m[0][0].indexOf(';if(') + 1;
    return { matches: 1, code: code.slice(0, iff) + 'window.__tkInvite=null;' + code.slice(iff, at) + `window.__tkInvite={id:${m[0].groups.o},note:${m[0].groups.u},at:Date.now()};` + code.slice(at) };
  },
}, {
  /*
   * The invited battle's id (0.2.19, his wish: "Show in battle list" for private battles too, which the list never has):
   * the server's invitation (BattleInviteMessage: availableSlot, battleData) goes to the game's invitation handler
   * (constructor (store, sender id, message)); its YES dispatches GoToBattleInfo(message.battleData().<battle id>).
   * The constructor hands sender + battle id to window.__tkInviteBattle; preload opens it with GoToBattleInfoByBattleId
   * (window.__tkLink), as the battle link field does.
   */
  /*
   * Out of a battle while a lobby screen was over it (0.2.19, his find: AFK kick while in the friends list: nothing to
   * see, then the friends list's back went to the gone battle = a white screen). The screen state's back stack still had
   * "Battle" in it. The game's own fix for this, used before its invitation's YES: the action that empties the back
   * stack at the next GoTo (Screen.isResetBackStackOnNextGoTo; a singleton object). window.__tkResetBack(store)
   * dispatches it; preload then goes to the battle list.
   */
  id: 'resetBack',
  label: 'Out of a battle: no way back to it',
  apply(code) {
    if (code.includes('window.__tkResetBack=')) return { matches: 0 };
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    // (the Screen reducer: <reset> sets the 6th field (isResetBackStackOnNextGoTo), the next one the 7th (isDelayedGoto))
    const red = [...code.matchAll(new RegExp(`t instanceof (?<R>${N})\\)i=n\\.(?<f>${N})\\((?<u>${N}),\\k<u>,\\k<u>,\\k<u>,\\k<u>,!0\\);else if\\(t instanceof ${N}\\)i=n\\.\\k<f>\\(\\k<u>,\\k<u>,\\k<u>,\\k<u>,\\k<u>,\\k<u>,!0\\)`, 'g'))]
      // (that reducer's GoTo follows: "GoTo(screen=" class)
      .filter((m) => /i=function\(t,n,i\)\{var r=n\.[\w$]+,e=i\.[\w$]+\?/.test(code.slice(m.index, m.index + 400)));
    if (red.length !== 1) return { matches: red.length, missing: 'reducer' };
    const R = esc(red[0].groups.R);
    const decl = [...code.matchAll(new RegExp(`function ${R}\\(\\)\\{\\}`, 'g'))];
    const inst = [...code.matchAll(new RegExp(`[,;\\s](?<v>${N})=new ${R}(?![\\w$(])`, 'g'))];
    if (decl.length !== 1 || inst.length !== 1) return { matches: 0, missing: 'reset object' };
    const at = decl[0].index + decl[0][0].length;
    return { matches: 1, code: code.slice(0, at) + `window.__tkResetBack=function(s){s.cas(${inst[0].groups.v})};` + code.slice(at) };
  },
}, {
  id: 'inviteBattle',
  label: 'Invitation box: the invited battle',
  apply(code) {
    if (code.includes('window.__tkInviteBattle=')) return { matches: 0 };
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    const go = [...code.matchAll(new RegExp(`(${N})\\)\\.toString=function\\(\\)\\{return"GoToBattleInfo\\(battleId=`, 'g'))];
    if (go.length !== 1) return { matches: 0 };
    const uses = [...code.matchAll(new RegExp(`new ${esc(go[0][1])}\\((?<v>${N})\\.(?<msg>${N})\\.(?<bd>${N})\\(\\)\\.(?<id>${N})\\)`, 'g'))];
    // (the handler's constructor: three fields from (t,n,i), the message last; the YES is within its first 3000 chars)
    const hits = [];
    for (const u of uses) {
      const ctor = new RegExp(`function ${N}\\(t,n,i\\)\\{this\\.${N}=t,this\\.${N}=n,this\\.${esc(u.groups.msg)}=i;`, 'g');
      const before = code.slice(Math.max(0, u.index - 3000), u.index);
      const c = [...before.matchAll(ctor)].pop();
      if (c) hits.push({ start: u.index - before.length + c.index, at: u.index - before.length + c.index + c[0].length, u });
    }
    if (hits.length !== 1) return { matches: hits.length };
    const { start, at, u } = hits[0];
    // (window.__tkInviteBattle = null when the module loads, before any invitation: preload sees the patch is in. Put
    // before the constructor's declaration, a statement: only after the end of the one before)
    if (!/[};]/.test(code[start - 1])) return { matches: 0, missing: 'statement place' };
    // (BattleInfoData's fields by its toString: the map name (the server's, with the type in brackets: "Island (Railgun
    // Master)"), the mode (enum), private, pro)
    const bi = [...code.matchAll(new RegExp(`"BattleInfoData \\[";.*?"battleId = "\\+this\\.(?<id>${N})\\.toString\\(\\).*?"mapName = "\\+this\\.(?<map>${N}).*?"mode = "\\+${N}\\(this\\.(?<mode>${N})\\).*?"privateBattle = "\\+this\\.(?<priv>${N}).*?"proBattle = "\\+this\\.(?<pro>${N})`, 'g'))];
    if (bi.length !== 1 || bi[0].groups.id !== u.groups.id) return { matches: 0, missing: 'BattleInfoData' };
    const g = bi[0].groups;
    // (NOT ActivateBattle on its own for a quiet score: tried 2026-12-02, the server then took the invited account to the
    // battle at once (its own navigation), without any click)
    return { matches: 1, code: code.slice(0, start) + 'window.__tkInviteBattle=null;' + code.slice(start, at)
      + `try{var tkB=i.${u.groups.bd}();window.__tkInviteBattle={from:n,battle:tkB.${g.id},map:tkB.${g.map},`
      + `mode:null==tkB.${g.mode}?null:String(tkB.${g.mode}),priv:!!tkB.${g.priv},pro:!!tkB.${g.pro},at:Date.now()}}catch(e){}` + code.slice(at) };
  },
}, {
  // The invitation handler waits for the sender's name before posting its notification.
  // Capture this particular invitation in its own closure, even when two arrive together.
  id: 'inviteHistory',
  label: 'Incoming battle invitations in Friends',
  apply(code) {
    if (code.includes('window.__tkHud.inviteReceived(')) return { matches: 0 };
    const start = code.indexOf('window.__tkInviteBattle={from:n,');
    if (start < 0) return { matches: 0 };
    const head = code.slice(start, start + 2400).split('}function ', 1)[0];
    const ready = /return function\(t,n\)\{if\(null==n\.([\w$]+)\)return ([\w$]+);var i,r=function\(t,n,i\)/.exec(head);
    if (!ready || !head.slice(0, ready.index).includes('null==i?null:i.')) return { matches: 0 };
    const post = /;t\.[\w$]+\.cas\(new [\w$]+\((?<note>new [\w$]+\(t\.[\w$]+,!0,[^;]{1,400}?\))\)\),(?<cleanup>function\(t\)\{var n=t\.(?<slot>[\w$]+);null==n\|\|n\.(?<stop>[\w$]+)\(\),t\.\k<slot>=null\}\((?<owner>[\w$]+)\(\)\))\}\(e,t\),/.exec(head);
    if (!post || post.index <= ready.index) return { matches: 0, missing: 'invitation dispatch and unsubscribe' };
    const { note, cleanup, slot, stop, owner } = post.groups;
    const queue = start + post.index + post[0].indexOf(note);
    const end = start + post.index + post[0].indexOf(cleanup);
    const at = start + ready.index + ready[0].indexOf(';var i,r=') + 1;
    // Capture the original account and associate the actual queued object before dispatch can render it.
    // The first remote user record may contain an empty UID. Reuse this
    // invitation's own selector on the original store, even after dismissal.
    const selector = /null==i\?null:i\.[\w$]+\)\}\);this\.[\w$]+=new [\w$]+\(([\w$]+),/.exec(head.slice(0, ready.index));
    const readName = selector ? 'function(){return ' + selector[1] + '(t).' + ready[1] + '}' : 'null';
    const snapshot = 'var tkReceiver,tkIncoming,tkHandled,tkReadName=' + readName + ';try{tkReceiver=window.__tkNav.me(t).id}catch(tkErr){}tkIncoming=';
    const call = `if(tkHandled)return ${ready[2]};tkHandled=true;function tkAttach(note){window.__tkInviteNotes.set(note,tkIncoming);return note}`
      + `try{if(tkIncoming&&window.__tkHud)window.__tkHud.inviteReceived(tkIncoming,n.${ready[1]},tkReceiver,tkReadName)}catch(tkErr){}`;
    // The game keeps only the latest waiter in a shared slot. A slow name lookup must
    // unsubscribe its own listener, even if another invite arrived during dispatch.
    const release = `function(t,n){if(t.${slot}===n)t.${slot}=null;n.${stop}()}(${owner}(),t)`;
    const init = code.indexOf('window.__tkInviteBattle=null;');
    if (init < 0 || init >= start) return { matches: 0 };
    return { matches: 1, code: code.slice(0, init) + 'window.__tkInviteNotes=new WeakMap;' + code.slice(init, start)
      + snapshot + code.slice(start, at) + call + code.slice(at, queue) + 'tkAttach(' + note + ')'
      + code.slice(queue + note.length, end) + release + code.slice(end + cleanup.length) };
  },
}, {
  // A second InvitationResponse creates a new queued notification with its own timer.
  // Filter only the popup here. A fresh InviteToBattle re-arms the recipient immediately.
  id: 'inviteReply',
  label: 'Battle invitation replies shown once',
  apply(code) {
    if (code.includes('window.__tkHud.inviteReply(')) return { matches: 0 };
    const sent = [...code.matchAll(/\(([\w$]+)\)\.toString=function\(\)\{return"InviteToBattle\(receiverId="\+this\.([\w$]+)\.toString\(\)\+", battleId="\+this\.([\w$]+)\./g)];
    const reply = [...code.matchAll(/\(([\w$]+)\)\.toString=function\(\)\{return"InvitationResponse\(userId="\+this\.([\w$]+)\.toString\(\)\+", response="\+this\.([\w$]+)\./g)];
    if (sent.length !== 1 || reply.length !== 1) return { matches: 0 };
    const esc = s => s.replace(/\$/g, '\\$');
    const [, send, who, battle] = sent[0].map(esc);
    const [, receive, user, status] = reply[0].map(esc);
    const ctor = [...code.matchAll(new RegExp('function ' + send + '\\(t,n\\)\\{this\\.' + who + '=t,this\\.' + battle + '=n\\}', 'g'))];
    const action = [...code.matchAll(new RegExp('function ' + receive + '\\(t,n\\)\\{var i,r;[\\w$]+\\.call\\(this,\\(i=t,r=n,function\\(t\\)\\{'
      + '(?=var n,e=[^{}]{1,180};return n=r\\.equals\\([^{}]{1,100},t\\.cas\\(new [\\w$]+\\(new [\\w$]+\\(i,!0,[^{}]{1,150}\\)\\)\\),([\\w$]+)\\}\\)\\),this\\.' + user + '=t,this\\.' + status + '=n\\})', 'g'))];
    if (ctor.length !== 1 || action.length !== 1) return { matches: 0 };
    const mark = 'try{window.__tkHud&&window.__tkHud.inviteReply(t,null)}catch(tkErr){}';
    const check = 'try{if(window.__tkHud&&window.__tkHud.inviteReply(i,r))return ' + action[0][1] + '}catch(tkErr){}';
    // A replayed action stays consumed even after a fresh send clears the short duplicate window.
    const once = 'if(tkShown)return ' + action[0][1] + ';tkShown=true;';
    const edits = [[ctor[0].index + ctor[0][0].length - 1, ';' + mark],
      [action[0].index + action[0][0].indexOf('var i,r;'), 'var tkShown;'],
      [action[0].index + action[0][0].length, once + check]];
    for (const [at, text] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, at) + text + code.slice(at);
    return { matches: 1, code };
  },
}, {
  // A private link can only be checked by the game when the player opens it.
  // Observe the specific missing-battle alert, independent of the UI language.
  id: 'inviteMissing',
  label: 'Finished private battles in invitation history',
  apply(code) {
    if (code.includes('window.__tkHud.inviteMissing(')) return { matches: 0 };
    const key = [...code.matchAll(/\)\.([\w$]+)=function\(\)\{var t=[\w$]+;return this\.[\w$]+\.[\w$]+\(this,[\w$]+\("BATTLE_NOT_FOUND_MESSAGE",/g)];
    if (key.length !== 1) return { matches: key.length };
    const setters = [...code.matchAll(/function [\w$]+\(t\)\{return t\.[\w$]+\(\)\.titleLocalizationKey=[\w$]+\(\)\.[\w$]+\(\),t\.[\w$]+\(\)\.messageLocalizationKey=[\w$]+\(\)\.([\w$]+)\(\),/g)]
      .filter(m => m[1] === key[0][1]);
    if (setters.length !== 1) return { matches: setters.length };
    const at = setters[0].index + setters[0][0].indexOf('{') + 1;
    return { matches: 1, code: code.slice(0, at) + 'try{window.__tkHud&&window.__tkHud.inviteMissing()}catch(tkErr){}' + code.slice(at) };
  },
}, {
  id: 'battleShown',
  label: 'The battle is drawn behind the settings',
  /*
   * (0.2.19, measured in his battle: with Options open the frame loop ran on (870 rAF/s) but nothing was drawn (0 draw
   * calls/s): BattleViewState.isHidden = true.) The "hide battle view" action (the one whose reducer sets isHidden) is
   * also handled in the battle module itself: it pauses the engine's drawing for a reason, the "show" action lifts it.
   * While the client's settings panel is open over the battle (__tkHud.keepBattle) the hide no longer pauses;
   * window.__tkBattleShow() lifts the pause (the client calls it when its panel appears: the hide may come before the
   * screen says Settings).
   */
  apply(code) {
    if (code.includes('window.__tkBattleShow=')) return { matches: 0 };
    const N = '[\\w$]+';
    const esc = (x) => x.replace(/\$/g, '\\$');
    // the reducer: hide sets isHidden (2nd field) true, show sets it false
    const red = [...code.matchAll(new RegExp(`t instanceof (?<h>${N})\\?n\\.(?<cp>${N})\\(${N},!0\\):t instanceof (?<sh>${N})\\?n\\.\\k<cp>\\(${N},!1\\)`, 'g'))];
    if (red.length !== 1) return { matches: 0, missing: 'reducer' };
    // (a class can be exported under several keys)
    const keysOf = (cls) => [...code.matchAll(new RegExp(`\\.\\$_\\$\\.(${N})=${esc(cls)}[,;}]`, 'g'))].map((k) => esc(k[1]));
    const hKeys = keysOf(red[0].groups.h), sKeys = keysOf(red[0].groups.sh);
    if (!hKeys.length || !sKeys.length) return { matches: 0, missing: 'exports' };
    const hKey = `(?:${hKeys.join('|')})`, sKey = `(?:${sKeys.join('|')})`;
    const m = [...code.matchAll(new RegExp(`var (?<s>${N})=function\\(t\\)\\{return function\\(n\\)\\{return (?<body>t\\.(?<g>${N})\\((?<ot>${N})\\((?<et>${N})\\)\\)\\.(?<add>${N})\\((?<rs>${N})\\(\\)\\)),(?<unit>${N})\\}\\}\\((?<i>${N})\\);t\\.(?<tas>${N})\\(\\k<ot>\\((?<hide>${N})\\),\\k<s>\\);var (?<o>${N})=function\\(t\\)\\{return function\\(n\\)\\{return t\\.\\k<g>\\(\\k<ot>\\(\\k<et>\\)\\)\\.(?<rm>${N})\\(\\k<rs>\\(\\)\\),\\k<unit>\\}\\}\\(\\k<i>\\);t\\.\\k<tas>\\(\\k<ot>\\((?<show>${N})\\),\\k<o>\\);`, 'g'))];
    // (the two aliases must be this module's imports of the hide / show actions)
    const ok = m.filter((x) => {
      const mod = code.slice(Math.max(0, x.index - 200000), x.index);
      return new RegExp(`[,;{ ]${esc(x.groups.hide)}=${N}\\.\\$_\\$\\.${hKey}[,;)]`).test(mod) && new RegExp(`[,;{ ]${esc(x.groups.show)}=${N}\\.\\$_\\$\\.${sKey}[,;)]`).test(mod);
    });
    if (ok.length !== 1) return { matches: ok.length };
    const g = ok[0].groups;
    const bodyAt = ok[0].index + ok[0][0].indexOf(g.body);
    const end = ok[0].index + ok[0][0].length;
    const show = `window.__tkBattleShow=function(){${g.i}.${g.g}(${g.ot}(${g.et})).${g.rm}(${g.rs}())};`;
    code = code.slice(0, end) + show + code.slice(end);
    return { matches: 1, code: code.slice(0, bodyAt) + `(window.__tkHud&&window.__tkHud.keepBattle&&window.__tkHud.keepBattle())?${g.unit}:` + code.slice(bodyAt) };
  },
}, {
  id: 'battleBehind',
  label: 'The battle goes on behind the settings',
  apply(code) {
    // (its own mark: battleShown has a keepBattle call too)
    if (code.includes('(t&&!(window.__tkHud&&window.__tkHud.keepBattle')) return { matches: 0 };
    const N = '[\\w$]+';
    const m = [...code.matchAll(new RegExp(`\\(${N}=this,function\\(t\\)\\{return (?<t>t)\\?(?<u>${N})\\.(?<st>${N})\\.(?<cas>${N})\\(${N}\\):\\k<u>\\.\\k<st>\\.\\k<cas>\\(${N}\\),${N}\\}\\)`, 'g'))]
      .filter((x) => /callableName="onChange"/.test(code.slice(Math.max(0, x.index - 600), x.index)));
    if (m.length !== 1) return { matches: m.length };
    const at = m[0].index + m[0][0].indexOf('return t?') + 'return '.length;
    return { matches: 1, code: code.slice(0, at) + '(t&&!(window.__tkHud&&window.__tkHud.keepBattle&&window.__tkHud.keepBattle()))' + code.slice(at + 1) };
  },
}, {
  // The game's store as soon as it exists (the chatSetting patch only sees it from the battle
  // HUD, so not in the lobby before the first battle): its constructor ends with the state.
  id: 'gameStore',
  label: 'Game store (friends\' battles in the lobby)',
  apply(code) {
    const m = [...code.matchAll(/this\.([\w$]+)=u,this\.bas_1=t\}function /g)];
    if (m.length !== 1) return { matches: m.length };
    if (code.includes('__tkHud.gameStore')) return { matches: 0 }; // (already patched)
    const at = m[0].index + m[0][0].length - '}function '.length;
    return { matches: 1, code: code.slice(0, at) + ',window.__tkHud&&window.__tkHud.gameStore&&window.__tkHud.gameStore(this)' + code.slice(at) };
  },
}, {
  /*
   * Friends' online / battle always right (0.2.19, his report: friends shown online / in a battle who weren't). Every
   * user row (friends list, labels) holds a subscription to that user's online / battle notices (counted per user);
   * 60 s after the last row is gone the server is told "unsubscribe", the stored status stays as it was. A re-subscribe
   * was answered only ~30 s later (DIAG 2026-12-02: 32 s, the old ONLINE meanwhile), and a battle left meanwhile was
   * never sent (the server only sends "entered"). The release skips friends (__tkHud.subKeep: ids seen in a friends
   * list): they stay subscribed, so the server keeps telling every change at once (offline came in 0.2 s).
   */
  id: 'friendsLive',
  label: 'Friends\' online / battle status kept up to date',
  apply(code) {
    if (code.includes('__tkHud.subKeep')) return { matches: 0 };
    const N = '[\\w$]+';
    const cls = [...code.matchAll(new RegExp(`${N}\\((?<c>${N})\\)\\.toString=function\\(\\)\\{return"SubscribeUpdateUserData\\(userId="`, 'g'))];
    if (cls.length !== 1) return { matches: cls.length };
    const c = cls[0].groups.c.replace(/\$/g, '\\$');
    // (the subscription manager: the hold sends Subscribe(<id>) for a new user, then counts up; right after it the
    // release: var n=this.<users>.get(t); null==n||n.<count down>())
    const m = [...code.matchAll(new RegExp(`\\.${N}\\(new ${c}\\(${N}\\)\\)[^]{0,900}?\\}\\)\\(this,t\\)\\.${N}\\(\\)\\},${N}\\(${N}\\)\\.${N}=function\\((?<t>${N})\\)\\{(?<body>var (?<n>${N})=this\\.${N}\\.${N}\\(\\k<t>\\);null==\\k<n>\\|\\|\\k<n>\\.${N}\\(\\)\\})`, 'g'))];
    if (m.length !== 1) return { matches: m.length };
    // (the hold's name: "<proto>.<hold>=function(t){(function(t,n){" just before)
    const hold = [...code.slice(m[0].index - 400, m[0].index).matchAll(new RegExp(`\\.(?<h>${N})=function\\(t\\)\\{\\(function\\(t,n\\)\\{`, 'g'))].pop();
    if (!hold) return { matches: 0 };
    // Right after the release: the drop-all, run when a battle starts (layout BATTLE): Unsubscribe(every user), pending
    // timers cancelled, all cleared. Friends are subscribed again right after (the server was told to drop them, so
    // just keeping them could leave them without notices); in battle the list then has them as in the lobby.
    const un = [...code.matchAll(new RegExp(`${N}\\((?<c>${N})\\)\\.toString=function\\(\\)\\{return"UnsubscribeUpdateUserData\\(usersId="`, 'g'))];
    if (un.length !== 1) return { matches: 0 };
    const u = un[0].groups.c.replace(/\$/g, '\\$');
    const end = m[0].index + m[0][0].length;
    const q = code.slice(end, end + 600).match(new RegExp(`^,${N}\\(${N}\\)\\.${N}=function\\(\\)\\{(?<head>${N}\\(this\\)\\.${N}\\(new ${u}\\(${N}\\(this\\.(?<subs>${N})\\.(?<keys>${N})\\(\\)\\)\\)\\);for\\(var t=this\\.${N}\\.${N}\\(\\)\\.(?<it>${N})\\(\\);t\\.(?<has>${N})\\(\\);\\)\\{var n=t\\.(?<next>${N})\\(\\);[^{}]*\\}[^{}]*)\\}`));
    if (!q) return { matches: 0 };
    const g = q.groups;
    const qAt = end + q[0].length - g.head.length - 1;
    const qEnd = qAt + g.head.length;
    const keep = `var tkK=[];if(window.__tkHud&&window.__tkHud.subKeep)for(var tkI=this.${g.subs}.${g.keys}().${g.it}();tkI.${g.has}();){var tkX=tkI.${g.next}();window.__tkHud.subKeep(tkX)&&tkK.push(tkX)}`;
    const again = `;for(var tkJ=0;tkJ<tkK.length;tkJ++)this.${hold.groups.h}(tkK[tkJ])`;
    code = code.slice(0, qEnd) + again + code.slice(qEnd);
    code = code.slice(0, qAt) + keep + code.slice(qAt);
    const at = end - m[0].groups.body.length;
    const t = m[0].groups.t;
    return { matches: 1, code: code.slice(0, at) + `if(window.__tkHud&&window.__tkHud.subKeep&&window.__tkHud.subKeep(${t}))return;` + code.slice(at) };
  },
}, {
  // The game's normal frame interval is 1 / settings.fps. Leave its away
  // interval, timing accumulator and requestAnimationFrame loop untouched.
  id: 'lobbyFps',
  label: 'Reduce lobby rendering behind replays',
  apply(code) {
    const re = /,[\w$]+=[\w$]+\?[\w$]+\(\)\.[\w$]+:(?<time>[\w$]+)\(1\/(?<fps>(?<settings>[\w$]+)\.[\w$]+)\),[\w$]+=\k<time>\(\k<settings>\.[\w$]+\?0:-1\/60\);if\(/g;
    const hits = [...code.matchAll(re)];
    if (hits.length !== 1) return { matches: hits.length };
    const { fps } = hits[0].groups;
    const at = hits[0].index + hits[0][0].indexOf('1/') + 2;
    const rate = `(window.__tkHud&&window.__tkHud.lobbyFps?window.__tkHud.lobbyFps(${fps}):${fps})`;
    return { matches: 1, code: code.slice(0, at) + rate + code.slice(at + fps.length) };
  },
}, {
  /*
   * Darker background (0.2.19, his wish: "i don't really like that blue"): the game's blue gradient behind the lobby's
   * screens (battle list, settings, garage ...) is one fixed text, used by about a dozen of its styles. Its two colours
   * become CSS variables with the game's colours as fallback: the client sets --tk-bg1 / --tk-bg2 (setting darkBg) and
   * clears them for the game's own look, live. (The loading screen before the script has the same gradient in the page:
   * preload's darkBg() covers that one.) The only patch that changes every match: the text is exact, ~11 of them.
   */
  /*
   * The hangar keeps running under the settings (0.2.19, his wish: "the screen it was launched from still active in the
   * background, blurred"). The lobby's 3D canvas component maps the store to its props with `visible = <screen state>
   * instanceof A || ... instanceof B` (main menu kinds); a change of that flag starts / stops its ticker (and the canvas's
   * -visible / -hidden class). On the settings screen it was false: hidden, not drawn. Here: also true when
   * __tkHud.keepHangar(store) says so (settings open, setting settingsOverlay); the client blurs it behind the panel.
   */
  id: 'keepHangar',
  label: 'Hangar behind the settings',
  apply(code) {
    if (code.includes('__tkHud.keepHangar')) return { matches: 0 };
    const N = '[\\w$]+';
    const re = new RegExp(`function ${N}\\((?<t>${N}),${N},${N}\\)\\{var (?<r>${N})=\\k<t>\\.bas_1\\.${N}\\.${N},(?<e>${N})=\\k<t>\\.bas_1\\.${N},${N}=\\k<e>\\.${N},${N}=null==${N}\\?null:${N}\\.${N}\\(\\),${N}=(?<test>\\k<r> instanceof ${N}\\|\\|\\k<r> instanceof ${N}),`, 'g');
    const m = [...code.matchAll(re)];
    if (m.length !== 1) return { matches: m.length };
    const { t, test } = m[0].groups;
    const at = m[0].index + m[0][0].length - 1 - test.length;
    // (the canvas component's props really carry "visible" first: its render uses it for the class, its update for the ticker)
    const near = code.slice(m[0].index, m[0].index + 600);
    if (!/return new \w+\(\w+,/.test(near)) return { matches: 0 };
    return { matches: 1, code: code.slice(0, at) + `(${test}||!!(window.__tkHud&&window.__tkHud.keepHangar&&window.__tkHud.keepHangar(${t})))` + code.slice(at + test.length) };
  },
}, {
  /*
   * The end screen's table in one body per team (0.2.25, his wish: each team scrolls on its own): the game's TableComponent draws
   * head, then body: "... lastRow ...; table.add(body.create())". The body made there goes through __tkHud.endBodies: an
   * array = those bodies instead (the client splits it at the game's empty row between the teams), else the game's own. Every
   * table of the game runs through it; only the end screen's has that row.
   */
  id: 'endTeams',
  label: 'End screen: each team scrolls on its own',
  apply(code) {
    if (code.includes('__tkHud.endBodies')) return { matches: 0 };
    const N = '[\\w$]+';
    const m = [...code.matchAll(new RegExp(`(?<pre>var (?<l>${N})=${N}\\.props\\.lastRow;null==\\k<l>\\|\\|\\k<l>\\((?<b>${N})\\)),(?<add>(?<t>${N})\\.${N})\\((?<make>\\k<b>\\.${N}\\(\\))\\)(?=\\}\\(this,${N}\\))`, 'g'))];
    if (m.length !== 1) return { matches: m.length };
    const { pre, add, make } = m[0].groups;
    const text = `${pre};var tkB=${make},tkL=window.__tkHud&&window.__tkHud.endBodies?window.__tkHud.endBodies(tkB):null;if(tkL)for(var tkI=0;tkI<tkL.length;tkI++)${add}(tkL[tkI]);else ${add}(tkB)`;
    return { matches: 1, code: code.slice(0, m[0].index) + text + code.slice(m[0].index + m[0][0].length) };
  },
}, {
  /*
   * Protection slots by key (0.2.25, his roadmap). The protection screen (module 82347) equips a module into its current
   * slot only if that one is free, else into the first free one, else it asks for a slot (needSelectSlotToMount). Here:
   * a slot picked in the client (__tkHud.protTake(), null = none) comes first, through the game's own "mount into slot i"
   * (takes out what's there, then mounts: what its slot question does); and the slots are drawn with the picked one as
   * the active one (__tkHud.protOn(component, i, the game's own answer)).
   */
  id: 'protSlots',
  label: 'Garage: pick a protection slot by key',
  apply(code) {
    if (code.includes('__tkHud.protTake')) return { matches: 0 };
    const N = '[\\w$]+';
    const eq = [...code.matchAll(new RegExp(`=function\\((?<t>${N})\\)\\{if\\(!${N}\\(this,\\k<t>\\)\\)return (?<u>${N});(?=var (?<n>${N})=this\\.state\\.currentProtectionSlot;if\\(null!=\\k<n>&&this\\.${N}\\.${N}\\.${N}\\(\\k<n>\\)\\)return (?<mount>${N})\\(this,\\k<t>,\\k<n>\\),\\k<u>;)`, 'g'))];
    const act = [...code.matchAll(new RegExp(`\\.isActive=(?<own>(?<c>${N})\\.state\\.currentProtectionSlot===(?<i>${N}))(?=,)`, 'g'))];
    if (eq.length !== 1 || act.length !== 1) return { matches: eq.length === 1 ? act.length : eq.length };
    const { t, u, mount } = eq[0].groups, { own, c, i } = act[0].groups;
    const edits = [
      [eq[0].index + eq[0][0].length, 0, `var tkS=window.__tkHud&&window.__tkHud.protTake?window.__tkHud.protTake():null;if(null!=tkS)return ${mount}(this,${t},tkS),${u};`],
      [act[0].index + '.isActive='.length, own.length, `(window.__tkHud&&window.__tkHud.protOn?window.__tkHud.protOn(${c},${i},${own}):${own})`],
    ].sort((a, b) => b[0] - a[0]);
    for (const [at, len, text] of edits) code = code.slice(0, at) + text + code.slice(at + len);
    return { matches: 1, code };
  },
}, {
  id: 'darkBg',
  label: 'Darker background',
  // (the second one, #203040 -> #03080D, is the lobby's full-screen layer over the first: the one you actually see behind
  // the battle list and the settings; 2 + 1 places)
  apply(code) {
    if (code.includes('var(--tk-bg1')) return { matches: 0 };
    const SWAP = [
      ['"radial-gradient(50% 100% at 50% 100%, #395673 0%, #001926 100%)"', '"radial-gradient(50% 100% at 50% 100%, var(--tk-bg1, #395673) 0%, var(--tk-bg2, #001926) 100%)"', 4],
      ['"radial-gradient(#203040 0%, #03080D 100%)"', '"radial-gradient(var(--tk-bg3, #203040) 0%, var(--tk-bg4, #03080D) 100%)"', 1],
      ['"radial-gradient(50% 100% at 50% 100%, #203040 0%, #03080D 100%)"', '"radial-gradient(50% 100% at 50% 100%, var(--tk-bg3, #203040) 0%, var(--tk-bg4, #03080D) 100%)"', 0],
    ];
    let n = 0;
    for (const [from, to, least] of SWAP) {
      const k = code.split(from).length - 1;
      if (k < least) return { matches: 0 };
      n += k;
      code = code.split(from).join(to);
    }
    return { matches: n, code };
  },
}, {
  /*
   * The emote button's key label follows "Display hotkeys on buttons in battle" (0.2.22, his find; game bug since update
   * #850). The supplies component's builder (module 87072; rebuilt with the setting by its BattleSettings event:
   * builder(component, ..., showButtonLabels)) hands the flag to every supply button but builds the emote button
   * (key text = the ShowEmojiSelector binding, label background "emojiKeyLabelBackgroundTexture") without it: its label
   * always showed. Here: label text + background hidden right after it's built when the flag is off (the button's own
   * states only change their opacity, never whether they show).
   */
  id: 'emoteLabel',
  label: 'Emote button: key label follows the game\'s hotkeys setting',
  apply(code) {
    if (code.includes('/*tk-emolabel*/')) return { matches: 0 };
    const N = '[\\w$]+';
    const re = new RegExp(`null==n\\?null:n\\.${N},(?<show>${N})\\);t\\.${N}=(?<o>${N});var ${N}=\\k<o>,(?<a>${N})=function\\(t\\)\\{[^{}]*?return new (?<cls>${N})\\(${N},${N}\\(\\),${N}\\(\\),t,22,${N},16,${N},${N}\\(\\)\\)\\}\\(${N}\\);t\\.${N}=\\k<a>;`, 'g');
    const m = [...code.matchAll(re)];
    if (m.length !== 1) return { matches: m.length };
    const { show, a, cls } = m[0].groups;
    // the button's class: its label text (a text built with the key text, .049999997) and then the label background (from
    // its last parameter, whatever the minifier calls it: "_" until the update of 2026-12-18, "o" since)
    const ctor = [...code.matchAll(new RegExp(`function ${cls.replace(/\$/g, '\\$')}\\(t,n,i,r,e,u,s,${N},(?<last>${N})\\)\\{[^]{0,700}?\\.049999997\\);(?<oR>${N})\\((?<l>${N}),t\\),this\\.(?<txt>${N})=\\k<l>;var (?<v>${N})=new ${N}\\(\\k<last>\\);\\k<oR>\\(\\k<v>,t\\),this\\.(?<bg>${N})=\\k<v>`, 'g'))];
    if (ctor.length !== 1) return { matches: 0 };
    const { txt, bg } = ctor[0].groups;
    // "show" of a part: the button's cooldown state shows its countdown text with it (<proto>.<fn>=function(){<alpha>(this,.25),this.<text>.<show>(!0)})
    const vis = [...code.matchAll(new RegExp(`\\(${cls.replace(/\$/g, '\\$')}\\)\\.${N}=function\\(\\)\\{${N}\\(this,\\.25\\),this\\.${N}\\.(?<vis>${N})\\(!0\\)\\}`, 'g'))];
    if (vis.length !== 1) return { matches: 0 };
    const V = vis[0].groups.vis;
    const at = m[0].index + m[0][0].length;
    return { matches: 1, code: code.slice(0, at) + `/*tk-emolabel*/${show}||(${a}.${txt}.${V}(!1),${a}.${bg}.${V}(!1));` + code.slice(at) };
  },
}, {
  id: 'chatRows',
  label: 'Chat history: more lines',
  // (0.2.22, his wish) The battle chat history (module 87072, canvas) keeps at most N lines, N set by its layout method: on
  // a computer 480 x 184 and N = 8 (8 lines of 23 px; the drawing and the line buffers read N, the layout rebuilds them
  // right after; the mobile layout already takes N from the height). The height and N from the HUD preset instead
  // (__tkHud.chatRows(), default 8): "case 0:case 1:this.<w>(480),this.<h>(184),...,this.<n>=8;break;"
  apply(code) {
    if (code.includes('/*tk-chatrows*/')) return { matches: 0 };
    const re = /(case 0:case 1:this\.[\w$]+\(480\),this\.[\w$]+\()184(\),this\.[\w$]+\(18\/1920\*[\w$]+\.[\w$]+\(\)\),[\w$]+\(this,\.65\*[\w$]+\.[\w$]+\(\)\),this\.[\w$]+=)8(;break;)/g;
    const found = [...code.matchAll(re)];
    if (found.length !== 1) return { matches: found.length };
    const m = found[0];
    const R = '(window.__tkHud&&window.__tkHud.chatRows?window.__tkHud.chatRows():8)';
    // (a line's height times the client's line spacing: patch chatLine)
    const LH = '(window.__tkHud&&window.__tkHud.chatLineLayout?window.__tkHud.chatLineLayout():1)';
    return { matches: 1, code: code.slice(0, m.index) + `${m[1]}/*tk-chatrows*/23*${LH}*${R}${m[2]}${R}${m[3]}` + code.slice(m.index + m[0].length) };
  },
}, {
  id: 'chatLook',
  label: 'Chat history: text colour and font',
  // (0.2.22, his wish) The battle chat history (module 87072) draws its letters from the game's ready-made font pictures
  // (atlases loaded with the battle); a letter not in them is drawn into a canvas of its own ("bold <size>px 'Open Sans'").
  // Colour: a player message's text is the game's white (name and ": " in the team colour): the client's colour instead
  // (__tkHud.chatColorInt(): 0xRRGGBB or null), made with the module's colour function (the one its team colours use).
  // Font (__tkHud.chatFont(): a CSS family or ''): the letter lookup skips the ready-made pictures, so every letter goes
  // the canvas way, in that font.
  apply(code) {
    if (code.includes('/*tk-chatlook*/')) return { matches: 0 };
    const N = '[\\w$]+';
    const F = '(window.__tkHud&&window.__tkHud.chatFont&&window.__tkHud.chatFont())';
    // the letter lookup: meshes in use, then the ready-made atlases
    const look = [...code.matchAll(new RegExp(`var (?<o>${N})=${N}\\.${N}\\(${N}\\),(?<gm>${N})=\\k<o>\\.(?<mi>${N})\\.${N},${N}=${N}\\(n\\);if\\(\\k<gm>\\.(?<has>${N})\\.has\\((?<a>${N})\\)\\)\\{(?<i>${N})=\\k<o>;break t\\}\\}while\\(${N}<${N}\\);\\k<i>=null\\}if\\(null!=\\k<i>\\)return \\k<i>;var ${N},(?<c>${N})=t\\.(?<atl>${N});t:\\{for\\(var ${N}=0,${N}=\\k<c>\\.length;${N}<${N};\\)\\{var (?<v>${N})=\\k<c>\\[${N}\\];${N}=${N}\\+1\\|0;var ${N}=\\k<v>\\.(?<info>${N})\\[0\\]\\.`, 'g'))];
    // the canvas letters' font
    const font = [...code.matchAll(/("bold "\+this\.[\w$]+\+"px )'Open Sans', sans-serif"/g)];
    // a player message: name and ": " in the team colour, the text white
    const white = [...code.matchAll(new RegExp(`(\\(this,": ",n\\),${N}\\(this,t\\.${N},)(${N}\\(\\)\\.${N})(\\),${N}\\(this\\)\\})`, 'g'))];
    // the chat's colour constants: this.<blue>=<C>(3390463),this.<red>=<C>(16737894),this.<yellow>=<C>(16759817)
    const col = [...code.matchAll(new RegExp(`this\\.${N}=(${N})\\(3390463\\),this\\.${N}=\\1\\(16737894\\),this\\.${N}=\\1\\(16759817\\)`, 'g'))];
    if (look.length !== 1 || font.length !== 1 || white.length !== 1 || col.length !== 1) return { matches: 0, missing: `look ${look.length} font ${font.length} white ${white.length} colour ${col.length}` };
    const g = look[0].groups;
    const edits = [
      // (a mesh of a ready-made atlas doesn't count with a font set)
      { at: look[0].index, from: `if(${g.gm}.${g.has}.has(${g.a}))`, to: `if(${g.gm}.${g.has}.has(${g.a})&&!(${F}&&t.${g.atl}.some(function(x){return x.${g.info}[0]===${g.o}.${g.mi}})))` },
      { at: look[0].index, from: `,${g.c}=t.${g.atl};`, to: `,${g.c}=/*tk-chatlook*/${F}?[]:t.${g.atl};` },
      // Web faces are supplied at regular weight. Synthetic bold fills in the
      // counters of small display fonts, especially on the per-glyph canvas.
      { at: font[0].index, from: font[0][0], to: `(f=>${font[0][1].replace('"bold "', `(f&&f.startsWith("'tk ")?"":"bold ")`)}"+(f||"'Open Sans', sans-serif"))(${F})` },
      { at: white[0].index, from: white[0][0], to: `${white[0][1]}(window.__tkHud&&window.__tkHud.chatColorInt&&window.__tkHud.chatColorInt()!=null?${col[0][1]}(window.__tkHud.chatColorInt()):${white[0][2]})${white[0][3]}` },
    ].sort((x, y) => y.at - x.at);
    for (const e of edits) {
      const i = code.indexOf(e.from, e.at);
      if (i < 0 || i > e.at + 2000) return { matches: 0, missing: 'edit place' };
      code = code.slice(0, i) + e.to + code.slice(i + e.from.length);
    }
    return { matches: 1, code };
  },
}, {
  id: 'chatLine',
  label: 'Chat history: line spacing',
  // (0.2.22, his wish) The battle chat history (module 87072) steps its lines by 23 units times its scale: the text's and the
  // name icons' drawing get it each frame ("<set>(<prog>.<margin>,<rect>.x,<rect>.y),<set>(<prog>.<f>,23*u),
  // <set>(<prog>.<f>,t.<el>.<maxLines>)", twice), an emote picture's place too ("f=_-23*u*<line>.<index>;"); the only "23*"
  // in the script. Times __tkHud.chatLine() (1 = the game's); the layout's height follows in chatRows (at its rebuild).
  // The shader hangs the lines from the margin's top (line k of the ring at top + k * step, newest at the bottom): until the
  // rebuild the margin's y gets __tkHud.chatLineShift(u, maxLines), so the newest line stays put (the emotes count up from it).
  apply(code) {
    if (code.includes('/*tk-chatline*/')) return { matches: 0 };
    const LH = '/*tk-chatline*/(window.__tkHud&&window.__tkHud.chatLine?window.__tkHud.chatLine():1)';
    const uni = [...code.matchAll(/([\w$]+\.[\w$]+\([\w$]+\.[\w$]+,[\w$]+\(\)\.[\w$]+\.[\w$]+,)([\w$]+\(\)\.[\w$]+\.[\w$]+)(\),[\w$]+\.[\w$]+\([\w$]+\.[\w$]+,)23\*([\w$]+)(\),[\w$]+\.[\w$]+\([\w$]+\.[\w$]+,([\w$]+\.[\w$]+\.[\w$]+)\))/g)];
    const emo = [...code.matchAll(/([\w$]+=[\w$]+-)23\*([\w$]+)(\*[\w$]+\.[\w$]+;[\w$]+\([\w$]+\.[\w$]+,)/g)];
    if (uni.length !== 2 || emo.length !== 1) return { matches: 0, missing: `uniforms ${uni.length}, emotes ${emo.length}` };
    if (Math.abs(uni[1].index - uni[0].index) > 3000 || Math.abs(emo[0].index - uni[1].index) > 3000) return { matches: 0, missing: 'apart' };
    const SH = (u, max) => `(window.__tkHud&&window.__tkHud.chatLineShift?window.__tkHud.chatLineShift(${u},${max}):0)`;
    const edits = [
      // (the name icons (rank ...) a little up onto the text's middle, his find: __tkHud.chatIconDy(u))
      ...uni.map((m) => ({ m, to: `${m[1]}(${m[2]}+${SH(m[4], m[6])}${code[m.index + m[0].length] === ',' ? `+(window.__tkHud&&window.__tkHud.chatIconDy?window.__tkHud.chatIconDy(${m[4]}):0)` : ''})${m[3]}23*${LH}*${m[4]}${m[5]}` })),
      ...emo.map((m) => ({ m, to: `${m[1]}23*${LH}*${m[2]}${m[3]}` })),
    ].sort((x, y) => y.m.index - x.m.index);
    for (const { m, to } of edits) code = code.slice(0, m.index) + to + code.slice(m.index + m[0].length);
    return { matches: 1, code };
  },
}, {
  id: 'chatWidth',
  label: 'Chat history: line length',
  // (0.2.23, his wish: long messages cluttered the screen) The battle chat history (module 87072) wraps a message at its
  // layout's width (480 units on a computer: "case 0:case 1:this.<w>(480),this.<h>(184 ..."; a word that would cross it
  // starts a new line). The width times __tkHud.chatWidth() (1 = the game's): shorter lines, a narrower box.
  apply(code) {
    if (code.includes('/*tk-chatwidth*/')) return { matches: 0 };
    const found = [...code.matchAll(/(case 0:case 1:this\.[\w$]+\()480(\),this\.[\w$]+\((?:184|\/\*tk-chatrows\*\/))/g)];
    if (found.length !== 1) return { matches: found.length };
    const m = found[0];
    const W = '/*tk-chatwidth*/480*(window.__tkHud&&window.__tkHud.chatWidth?window.__tkHud.chatWidth():1)';
    return { matches: 1, code: code.slice(0, m.index) + m[1] + W + m[2] + code.slice(m.index + m[0].length) };
  },
}, {
  id: 'chatTime',
  label: 'Chat history: how long it stays, fade out',
  // (0.2.23, his wish) The battle chat history (module 87072) shows while now < last message + 10 s (durations are plain
  // seconds): each frame "<el>.<visible>(this.<on>&&this.<show>&&(this.<inputOpen>||<cmp>(t,X(this))<0))", X(t) =
  // plus(t.<last>, <consts>().<10 s>) (also handed on when the HUD is rebuilt: patch chatKeep). The 10 s from
  // __tkHud.chatTime(10 s). Fade: the seconds left go to __tkHud.chatFade(left) -> window.__tkChatA (1 while the input is
  // open); the text and name-icon shaders get a uniform u_tkAlpha (their colour's alpha times it, as the engine's own
  // sprite shaders do with "alpha"), set each frame next to their line height; the emote pictures' program has an
  // "alpha" uniform the game sets to 1: window.__tkChatA there.
  apply(code) {
    if (code.includes('/*tk-chattime*/')) return { matches: 0 };
    const N = '[\\w$]+';
    const esc = (s) => s.replace(/\$/g, '\\$');
    const A = '(window.__tkChatA!=null?window.__tkChatA:1)';
    const miss = [];
    const one = (name, re) => { const m = [...code.matchAll(re)]; if (m.length !== 1) miss.push(`${name} ${m.length}`); return m[0]; };
    // the hide time fn: the one whose result is handed on at "onChatRebuild"
    const cb = one('rebuild', new RegExp(`\\.${N}\\(new ${N}\\((${N})\\(${N}\\)\\)\\)(?=[^;{}]{0,200}?\\}\\)\\.callableName="onChatRebuild")`, 'g'));
    const X = cb && cb[1];
    const xf = X && one('hide time', new RegExp(`function ${esc(X)}\\(t\\)\\{return (${N})\\(t\\.(${N}),(${N}\\(\\)\\.${N})\\)\\}`, 'g'));
    const vis = X && one('visible', new RegExp(`\\.${N}=function\\(t,n\\)\\{${N}\\(this\\)\\.${N}\\(this\\.${N}&&this\\.${N}&&\\(this\\.(${N})\\|\\|${N}\\(t,${esc(X)}\\(this\\)\\)<0\\)\\)\\}`, 'g'));
    // the two programs (name icons: u_texture, text: u_fontTexture) and their uniforms
    const progs = [...code.matchAll(new RegExp(`\\.${N}=function\\(t\\)\\{this\\.${N}=this\\.(${N})\\("(u_texture|u_fontTexture)"\\)[^{}]*?this\\.${N}=this\\.\\1\\("u_maxLines"\\)\\}`, 'g'))];
    if (progs.length !== 2 || progs[0][2] === progs[1][2]) miss.push(`programs ${progs.length}`);
    // each frame: "<gl>.<set1f>(<prog>.<lineHeight>,23*" (text and icons)
    const lh = [...code.matchAll(new RegExp(`(${N})\\.(${N})\\((${N})\\.${N},23\\*`, 'g'))];
    if (lh.length !== 2 || Math.abs(lh[0].index - lh[1].index) > 3000) miss.push(`line heights ${lh.length}`);
    // the emote pictures: "for(var u=...,s=24*u, ..." then "<set>(<prog>.<alpha>,<gl>,1),"
    const emo = one('emotes', new RegExp(`for\\(var ${N}=${N}\\(\\)\\.${N}\\.${N}\\/${N}\\.${N}\\.${N}\\(\\),${N}=24\\*`, 'g'));
    const emoA = emo && new RegExp(`(${N}\\(${N}\\.${N},${N},)1(\\),${N}\\.${N}\\(${N}\\.${N}\\)\\}\\}\\(this,t,n\\))`).exec(code.slice(emo.index, emo.index + 900));
    if (emo && !emoA) miss.push('emote alpha');
    if (miss.length) return { matches: 0, missing: miss.join(', ') };
    const edits = [];
    const lit = (from, after, before, label) => {
      const i = code.indexOf(from, after);
      if (i < 0 || i > before) { miss.push(label); return; }
      edits.push({ at: i, len: from.length, text: null, from });
      return i;
    };
    // hide time + fade
    edits.push({ at: xf.index, len: xf[0].length,
      text: `function ${X}(t){return ${xf[1]}(t.${xf[2]},window.__tkHud&&window.__tkHud.chatTime?window.__tkHud.chatTime(${xf[3]}):${xf[3]})}` });
    const body = vis.index + vis[0].indexOf('{') + 1;
    edits.push({ at: body, len: 0,
      text: `/*tk-chattime*/window.__tkChatA=this.${vis[1]}?1:window.__tkHud&&window.__tkHud.chatFade?window.__tkHud.chatFade(+${X}(this)-+t):1;` });
    // the programs: the uniform's place, and in their fragment shaders (the next ones after each)
    for (const p of progs) {
      const end = p.index + p[0].length - 1;
      edits.push({ at: end, len: 0, text: `,this.__tkA=this.${p[1]}("u_tkAlpha")` });
      const tex = p[2];
      const decl = `uniform sampler2D ${tex};`;
      const out = tex === 'u_fontTexture' ? 'outColor0 = vec4(texel.rgb * v_textColor, texel.a);' : 'outColor0 = texture(u_texture, v_uv);';
      const di = lit(decl, end, end + 5000, `${tex} declaration`);
      if (di != null) edits[edits.length - 1].text = `${decl} uniform float u_tkAlpha;`;
      const oi = lit(out, end, end + 5000, `${tex} output`);
      if (oi != null) edits[edits.length - 1].text = tex === 'u_fontTexture'
        ? 'outColor0 = vec4(texel.rgb * v_textColor, texel.a * u_tkAlpha);'
        : 'outColor0 = texture(u_texture, v_uv) * vec4(1.0, 1.0, 1.0, u_tkAlpha);';
    }
    for (const m of lh) edits.push({ at: m.index, len: 0, text: `${m[1]}.${m[2]}(${m[3]}.__tkA,${A}),` });
    edits.push({ at: emo.index + emoA.index, len: emoA[0].length, text: `${emoA[1]}${A}${emoA[2]}` });
    if (miss.length) return { matches: 0, missing: miss.join(', ') };
    for (const e of edits.sort((x, y) => y.at - x.at)) code = code.slice(0, e.at) + e.text + code.slice(e.at + e.len);
    return { matches: 1, code };
  },
}, {
  id: 'legacyTeams',
  label: 'Legacy team colours (team Alfa red, Bravo blue)',
  // (0.2.22, his wish: the Flash game's colours) The game colours everything by "ally / enemy" (module 10032's enum: ally
  // = blue, enemy = red), never by the team: you are always blue. The switch (__tkHud.legacyTeams()) on, in a team battle
  // (matchmaking too since 2026-12-04, his wish: its teams are TEAM_A / TEAM_B as well), as a player on TEAM_A (= "JOIN TEAM ALFA", the left join button; the game's own spectator view
  // already shows TEAM_B as ally = blue, TEAM_A red): ally / enemy swap for COLOURS only. The relation itself stays (it
  // also decides order: your team first in the end screen, your score left, whom you heal ...).
  // Module 10032's relation fn n6(team) (spectator: TEAM_B ally; else team === mine ? ally : enemy) reads the battle
  // state: window.__tkTeamFlip() is defined right before it from the same reads, and
  // window.__tkTeamColor(relation) swaps. Used at every place that turns a relation into a colour:
  //  - user labels (h6: UserLabelData(..., teamRelation), only colours read it): battle chat (canvas + chat log),
  //    kill feed names
  //  - kill feed (module 87072 action log): point letters + arrow (onPointStateChanged), flag icons (ActionLogTypeKey)
  //  - tank titles: nickname colour, HP bar colours (relation -> colour set)
  //  - score box (his rule: like Flash, ALFA's half left and red, BRAVO's right and blue, in either team): the left
  //    half's colour / icon red, the right's blue (CTF / rugby icons mirrored: they point a way); in BRAVO your team's
  //    score / flag / CP letters are routed to the right half (the game: yours always left); layout untouched
  //  - chat input (module 21300: the team mode's colour from n6(userTeam); its look: the "Enemies" style instead of "Allies")
  //  - end screen (module 82347): the teams' score header, rows "blueCommand" / "enemyCommand"
  //  - your own HP bar (a fixed blue), battle messages (POSITIVE blue / NEGATIVE red)
  //  - CTF: flag textures, pedestal materials, base markers, flag carrier / dropped flag markers
  //  - CP points (look by owner + while taken), rugby bases / ball marker, assault bases / flags / pedestals, mines,
  //    tank paint (team lightmap), Titan's dome, grenade trail + explosion, Paladin's ray, radar markers
  //  (left alone, meaning not colour: sounds (ally / enemy beeps, launch), aim helpers (heal / damage targets))
  // All or nothing: a missing place = no patch (half a swap would be worse than none). Tab: CSS (preload legacyTeamsCss).
  apply(code) {
    // (update of 2026-12-18: the minifier's locals "o" and "_" swapped places and six places here had them written out: now any name, the same one again by a named group)
    if (code.includes('/*tk-legacyteams*/')) return { matches: 0 };
    const N = '[\\w$]+';
    const e = (s) => s.replace(/\$/g, '\\$');
    const TC = (x) => `(window.__tkTeamColor?window.__tkTeamColor(${x}):${x})`;
    const FL = '(window.__tkTeamFlip&&window.__tkTeamFlip())';
    const LG = '(window.__tkTeamLegacy&&window.__tkTeamLegacy())'; // legacy colours in play (ALFA or BRAVO)
    const SW = '(window.__tkTeamSide&&1===window.__tkTeamSide())'; // in BRAVO: the score box's halves swap teams
    const find = (re) => [...code.matchAll(re)];
    const miss = [];
    const once = (name, re) => { const m = find(re); if (m.length !== 1) miss.push(`${name} ${m.length}`); return m[0]; };
    // module 10032: the relation of a team
    const rel = once('relation', new RegExp(`function (?<n6>${N})\\(t\\)\\{(?<i6>${N})\\(\\);var n=(?<gw>${N})\\(\\)\\.(?<iat>${N})\\(\\)\\.(?<st>${N});`
      + `if\\(!(?<te>${N})\\(n\\.(?<stats>${N})\\.(?<mode>${N})\\)\\)return (?<en>${N})\\(\\);if\\(n\\.(?<spec>${N})\\.(?<isSpec>${N})\\)\\{var i;`
      + `switch\\(t\\.k3_1\\)\\{case 1:i=(?<al>${N})\\(\\);break;case 0:case 2:i=\\k<en>\\(\\);break;default:${N}\\(\\)\\}return i\\}`
      + `var r=(?<ag>${N})\\(n\\.(?<users>${N})\\.(?<teams>${N}),n\\.(?<me>${N})\\.(?<meId>${N})\\);return t\\.equals\\(r\\)\\?\\k<al>\\(\\):\\k<en>\\(\\)\\}`, 'g'));
    // (the slots are what they should be: BattleStatistics' mode / isMMBattle, BattleUsers' teams, Spectator's isSpectator)
    const st = once('statistics', new RegExp(`return"BattleStatistics\\(battleId="[^;]{0,200}?, mode="\\+this\\.(${N})\\.toString\\(\\)\\+", isMMBattle="\\+this\\.(${N})\\+`, 'g'));
    // (BattleStatistics' options: the battle's switched-on options (enum names Private ... Supplies ...): Supplies = mines possible)
    const opts = once('options', new RegExp(`return"BattleStatistics\\(battleId="[^;]{0,1200}?, options="\\+${N}\\(this\\.(${N})\\)\\+`, 'g'));
    const us = once('users', new RegExp(`return"BattleUsers\\([^;]{0,300}?, teams="\\+${N}\\(this\\.(${N})\\)`, 'g'));
    const sp = once('spectator', new RegExp(`return"Spectator\\(isSpectator="\\+this\\.(${N})\\+`, 'g'));
    if (rel && st && us && sp && (st[1] !== rel.groups.mode || us[1] !== rel.groups.teams || sp[1] !== rel.groups.isSpec)) miss.push('slots');
    // (live switch) Names keep their TRUE relation (UserLabelData.teamRelation: chat, chat log, kill feed); the colour is
    // picked where they are drawn, so already shown lines follow the switch: the chat history is replayed into the chat
    // on a HUD rebuild, the kill feed lays its entries out again (both read the colour then), the chat log at its render.
    const relF = (/"UserLabelData\(userId="[^;]{0,200}?, teamRelation="\+this\.([\w$]+)\.toString\(\)/.exec(code) || [])[1];
    if (!relF) miss.push('label relation');
    const REL = relF ? e(relF) : '\\b$';
    // chat history (canvas): a name's colour fn, called with the label's relation (user, team and emoji lines)
    const chatCol = find(new RegExp(`var n=(${N})\\(0,t\\.${N}\\.${REL}\\);`, 'g'));
    if (chatCol.length !== 3 || chatCol.some((m) => m[1] !== chatCol[0][1])) miss.push(`chat colour ${chatCol.length}`);
    const chatFn = chatCol.length && once('chat colour fn', new RegExp(`(function ${e(chatCol[0][1])}\\(t,n\\)\\{var i;switch\\()n(\\.k3_1\\)\\{case 0:i=)`, 'g'));
    // chat log (module 21300, HTML): an enemy's text red, a team message blue (the same colours as the names)
    const logCol = once('chat log colour', new RegExp(`(?<head>this\\.props\\.userLabelData\\.${REL}\\.equals\\(${N}\\(\\)\\)\\?(?<fn>${N})\\((?<el>${N}),${N},${N},)(?<a>${N})(?<mid>\\):this\\.props\\.isTeamMessage&&\\k<fn>\\(\\k<el>,${N},${N},)(?<b>${N})(?<tail>\\))`, 'g'));
    // kill feed (module 87072): entries are kept (texts with a colour, icons) and laid out again when needed (HUD
    // rebuild); at layout the swap gives a name the other colour, an icon its other team's twin (point letters, capture
    // arrow, flag icons: pairs read from the game's own tables)
    const feedT = once('kill feed tables', new RegExp(`function (?<G>${N})\\(\\)\\{(?<inst>${N})=this,this\\.(?<red>${N})=(?<DC>${N})\\(16737894\\),this\\.(?<blue>${N})=\\k<DC>\\(3390463\\),this\\.${N}=(?<nI>${N})\\(\\[(?<flags>[^\\]]*)\\]\\),this\\.${N}=\\k<nI>\\(\\[(?<ally>[^\\]]*)\\]\\),this\\.${N}=\\k<nI>\\(\\[(?<enemy>[^\\]]*)\\]\\),this\\.${N}=\\k<nI>\\(\\[[^\\]]*\\]\\)\\}`, 'g'));
    const feedGet = feedT && once('kill feed tables getter', new RegExp(`function (${N})\\(\\)\\{return null==${e(feedT.groups.inst)}&&new ${e(feedT.groups.G)},${e(feedT.groups.inst)}\\}`, 'g'));
    const pairs = [];
    if (feedT) {
      const groups = new Map();
      for (const m of feedT.groups.flags.matchAll(new RegExp(`${N}\\(new ${N}\\((${N})\\(\\),(${N})\\(\\),(${N})\\(\\)\\),(${N})\\(\\)\\)`, 'g'))) {
        const k = `${m[1]}|${m[3]}`;
        groups.set(k, [...(groups.get(k) || []), m]);
      }
      for (const g of groups.values()) if (g.length === 2 && g[0][2] !== g[1][2]) pairs.push([g[0][4], g[1][4]]); else miss.push('flag pairs');
      const letters = (txt) => new Map([...txt.matchAll(new RegExp(`${N}\\("(\\w)",(${N})\\(\\)\\)`, 'g'))].map((m) => [m[1], m[2]]));
      const al = letters(feedT.groups.ally), en = letters(feedT.groups.enemy);
      if (al.size !== 8 || en.size !== 8) miss.push('letter pairs');
      for (const [k, v] of al) if (en.has(k)) pairs.push([v, en.get(k)]);
    }
    const point = once('point entry', new RegExp(`\\.equals\\(${N}\\(\\)\\)\\?(${N})\\(\\):(${N})\\(\\);if\\(null!=r&&null!=e\\)\\{var s=new ${N}\\(${N}\\(\\[new (?<vut>${N})\\((?<Net>${N})\\(t\\)\\.(?<h11o>${N})\\(r\\)\\)`, 'g'));
    if (point) pairs.push([point[1], point[2]]);
    const feedLay = once('kill feed layout', new RegExp(`(function ${N}\\(t,n,i,r\\)\\{for\\(var e=i,u=n\\.${N}\\.${N}\\(\\);u\\.${N}\\(\\);\\)\\{var s=u\\.${N}\\(\\);)(s instanceof (${N})\\?\\(${N}\\(t,e,r,n,s\\),e\\+=22\\):s instanceof (${N})\\?)`, 'g'));
    const wutK = feedLay && once('kill feed text', new RegExp(`function ${e(feedLay[4])}\\(t,n,i\\)\\{${N}\\.call\\(this\\),this\\.(${N})=t,this\\.(${N})=n,this\\.(${N})=i\\}`, 'g'));
    const vutK = feedLay && once('kill feed icon', new RegExp(`function ${e(feedLay[3])}\\(t\\)\\{${N}\\.call\\(this\\),this\\.(${N})=t\\}`, 'g'));
    const futK = feedLay && once('kill feed element', new RegExp(`function ${N}\\(t,n,i,r,e,u,s,${N},${N},a\\)\\{[^{}]{0,200}?this\\.${N}=t,this\\.${N}=i,this\\.(${N})=r,[^{}]{0,300}?"ActionsLog"`, 'g'));
    if (point && feedLay && point.groups.vut !== feedLay[3]) miss.push('kill feed icon class');
    // tank titles: the nickname's colour, the HP bar's colour set (relation -> set)
    const nick = once('nickname', new RegExp(`(${N})\\.equals\\((${N})\\(\\)\\)\\?3390463:16737894`, 'g'));
    const hp = once('hp bar', new RegExp(`(\\?(${N})\\.(${N})\\(${N}\\(\\)\\):\\2\\.\\3\\()n(\\)\\}\\(t,n\\)\\)\\})`, 'g'));
    // score box: a side's colour, its icons (the side's layout stays: "switch(this.<side>.k3_1){case 0:<anchor>...")
    const scol = once('score colour', new RegExp(`(switch\\()t\\.(?<side>${N})\\.k3_1(\\)\\{case 0:n=(${N})\\(3390463,255\\);break;case 1:n=\\4\\(16737894,255\\))`, 'g'));
    const side = scol ? e(scol.groups.side) : '\\b$';
    // (legacy: the left half red, the right blue (LG); the side's icon by the other side (colour), its picture
    // mirrored where icons point a way (modes with left / right white icons: CTF, rugby); assault's icons also say the
    // role (by the team handed in): with ALFA's half left that team is the other one (FL). BRAVO (SW): your team's
    // numbers / flag / CP letters go to the right half. The white blink icon keeps its side.)
    const sico = once('score icon', new RegExp(`(function (${N})\\(t,n,i\\)\\{var r;switch\\()t\\.${side}\\.k3_1(\\)\\{case 0:r=function\\(t,n,i\\)\\{var r=${N}\\(\\)\\.${N}\\.${N}\\(n\\.${N}\\);if\\(null!=r\\)return r\\.${N};)`, 'g'));
    const QG = sico ? e(sico[2]) : '\\b$';
    const aslIcon = find(new RegExp(`(if\\(5!==n\\.k3_1\\)\\{var e="Unsupported mode "\\+n\\.toString\\(\\);throw ${N}\\(${N}\\(e\\)\\)\\}return )(1===i\\.k3_1)(\\?${N}\\(\\):${N}\\(\\)\\})`, 'g'));
    if (aslIcon.length !== 2) miss.push(`assault icons ${aslIcon.length}`);
    const iconNew = once('score icon built', new RegExp(`(var a=${QG}\\(this,this\\.${N},${N}\\(\\)\\),h=this\\.${N}\\.${N}\\.${N}\\(a\\),c=${N}\\(h,this\\.${N},${N}\\(\\)\\);${N}\\(c,e\\),this\\.(${N})=c)(;var f,l=(${N})\\(this\\);)`, 'g'));
    const D = iconNew ? e(iconNew[2]) : '\\b$', WI = iconNew ? e(iconNew[4]) : '\\b$';
    if (iconNew && !new RegExp(`function ${WI}\\(t\\)\\{var n=${N}\\(\\)\\.${N}\\.${N}\\(t\\.${N}\\.${N}\\);return null==n\\?null:t\\.${side}\\.equals\\(`).test(code)) miss.push('white icon');
    const iconSet = once('score icon set', new RegExp(`(var n=${QG}\\(this,this\\.${N},t\\),i=this\\.${N}\\.${N}\\.${N}\\(n\\);this\\.${D}\\.(${N})\\([^;]{0,200}?\\))(;var r=this\\.${N};if\\(null==r\\);else\\{var e=${WI}\\(this\\);)`, 'g'));
    const mir = iconSet && once('icon picture', new RegExp(`\\.${e(iconSet[2])}=function\\(t,n,i,r\\)\\{this\\.(${N})=t,this\\.${N}=n,this\\.(${N})=i,this\\.${N}=r\\}`, 'g'));
    const route = find(new RegExp(`(switch\\()e\\.k3_1(\\)\\{case 0:r=(${N})\\(\\);break;case 1:r=(${N})\\(\\);break;default:${N}\\(\\)\\}var u=r;${N}\\(t\\)\\.${N}\\(u,i\\)\\})`, 'g'));
    if (route.length !== 3 || route.some((m) => m[3] !== route[0][3] || m[4] !== route[0][4])) miss.push(`score sides ${route.length}`);
    const flagSt = once('score flags', new RegExp(`(function ${N}\\(t,n,i\\)\\{null!=n&&\\()(${N}\\(n,${N}\\(\\)\\))(\\?${N}\\(t\\)\\.(${N})\\(i\\):${N}\\(t\\)\\.(${N})\\(i\\)\\)\\})`, 'g'));
    const cpHold = once('cp letters', new RegExp(`(\\{var r;if\\(n\\.equals\\(${N}\\(\\)\\)\\)r=2;else\\{var e;switch\\()i\\.k3_1(\\)\\{case 0:e=0;break;case 1:e=1;break;default:${N}\\(\\)\\}r=e\\}var u=r;return t\\.${N}\\.${N}\\(u\\)\\})`, 'g'));
    const cpCol = once('cp letter colours', new RegExp(`(switch\\()this\\.(${N})\\.k3_1(\\)\\{case 0:(?<v>${N})=${N}\\(this,a\\);break;case 1:\\k<v>=${N}\\(this,a\\);break;case 2:\\k<v>=${N}\\(this,a\\);break;default:${N}\\(\\)\\}var h=\\k<v>)`, 'g'));
    // module 21300: the chat input's team colour (n6 of your team), twice (the field and its label)
    const input = find(new RegExp(`(${N})\\(t\\.state\\.userTeam\\)(?=[^]{0,60}?t\\.state\\.chatInputMode,)`, 'g'));
    if (input.length !== 2) miss.push(`chat input ${input.length}`);
    // module 82347, end screen: a team's score header colour, the rows' team classes
    const head = once('end header', new RegExp(`(function ${N}\\(t,n,i,r\\)\\{var e;switch\\()i(\\.k3_1\\)\\{case 0:e=${N}\\(\\)\\.${N};break;case 1:e=${N}\\(\\)\\.${N};break;default:${N}\\(\\)\\}var u=${N}\\(i\\))`, 'g'));
    const rows = once('end rows', new RegExp(`(switch\\()this\\.props\\.itemKey\\.(${N})(\\.k3_1\\)\\{case 0:${N}\\(${N}\\.${N}\\(\\),"blueCommand"\\))`, 'g'));
    // (0.2.25, his wish) its rows: ALFA's always on top: the sort puts your team first (is it an enemy's row: no before yes,
    // in both directions): in BRAVO the other way round
    const rk = rows ? e(rows[2]) : '\\b$';
    const endOrder = once('end order', new RegExp(`(function ${N}\\(t\\)\\{return t\\.${rk}\\.equals\\(${N}\\(\\)\\))(\\}function ${N}\\(t,n\\)\\{var i=t\\.${rk}\\.equals\\(${N}\\(\\)\\))(,r=n\\.${rk}\\.equals\\(${N}\\(\\)\\))(;return ${N}\\(i,r\\)\\})`, 'g'));
    // module 21300, the chat input's look in team chat: a player gets the "Allies" style (blue outline, toggle, icon), a
    // spectator's other mode the "Enemies" one (red, battleChatToggleTeamEnemies.svg): that one instead
    const inLook = once('input look', new RegExp(`(case 1:i=t\\.state\\.isSpectator\\?new (?<Os>${N})\\(${N}\\(\\)\\.${N}\\(\\),${N}\\(\\)\\.${N}\\(\\),${N}\\):)`
      + `(?<al>new \\k<Os>\\(${N}\\(\\)\\.${N}\\(\\),${N}\\(\\)\\.${N}\\(\\),${N}\\.${N}\\(${N}\\(\\)\\)\\))(?<mid>;break;case 3:i=new \\k<Os>\\([^;]*?\\);break;case 2:i=)`
      + `(?<en>new \\k<Os>\\(${N}\\(\\)\\.${N}\\(\\),${N}\\(\\)\\.${N}\\(\\),${N}\\))(;break;)`, 'g'));
    // module 87072, your own HP bar: a fixed blue (its constants: this.<hp>=<C>(3390463),this.<bg>=<C>(3158064),1,2), used once
    const ownK = once('own hp colour', new RegExp(`this\\.(${N})=(${N})\\(3390463\\),this\\.(${N})=\\2\\(3158064\\),this\\.${N}=1,this\\.${N}=2\\}`, 'g'));
    const ownU = ownK && once('own hp bar', new RegExp(`(new ${N}\\(\\(t=this\\)\\.${N}\\(\\)\\.${N}\\(\\),)(${N}\\(\\)\\.${e(ownK[1])})(,${N}\\(\\)\\.${e(ownK[3])},)`, 'g'));
    // module 21300, battle messages: a message's colour by its kind: POSITIVE (1) / BLUE (5) blue, RED (4) / NEGATIVE (0) red
    // (good / bad for you = your team's / the other's colour): POSITIVE and NEGATIVE swap. The client's flag icons on them
    // read that colour (flagIcons): they follow.
    const msg = once('messages', new RegExp(`(=function\\(t\\)\\{switch\\()t\\.k3_1(\\)\\{case 1:case 5:return (${N})\\(\\)\\.${N};case 4:case 0:return \\3\\(\\)\\.${N};case 2:return)`, 'g'));
    // module 87072, CTF: your flag (texture) and pedestal (material) get the blue ones, the other team's the red ones; the
    // swap gives them to the other flag / pedestal (who is whose stays: the markers above the bases move with that)
    const ctf = once('ctf colours', new RegExp(`(?<pre>t\\.(?<rzd>${N})\\(\\)\\.(?<rzg>${N})\\(new (?<D>${N})\\()(?<e>${N})(?<m1>\\.(?<tx>${N}),(?<AC>${N})\\((?<opt>${N})\\(t\\)\\.${N}\\)\\)\\),t\\.\\k<rzd>\\(\\)\\.\\k<rzg>\\(new \\k<D>\\()`
      + `(?<u>${N})(?<m2>\\.\\k<tx>,\\k<AC>\\(\\k<opt>\\(t\\)\\.${N}\\)\\)\\),t\\.\\k<rzd>\\(\\)\\.\\k<rzg>\\(new (?<U>${N})\\()(?<i>${N})`
      + `(?<m3>,function\\(t\\)\\{var n=t\\.${N};if\\(null!=n\\)return n;(?<yx>${N})\\("bluePedestalMaterial"\\)\\}\\(t\\)\\)\\),t\\.\\k<rzd>\\(\\)\\.\\k<rzg>\\(new \\k<U>\\()(?<r>${N})`
      + `(?<m4>,function\\(t\\)\\{var n=t\\.${N};if\\(null!=n\\)return n;\\k<yx>\\("redPedestalMaterial"\\)\\}\\(t\\)\\)\\))`, 'g'));
    // CTF base markers: a base's marker picture by relation (blue / red base, with or without its flag)
    const ctfMark = once('ctf markers', new RegExp(`(function ${N}\\(t,n,i\\)\\{var r=(${N})\\(i,)n(\\);\\2\\(t\\.${N},n\\)\\.${N}\\(r\\)\\})`, 'g'));
    // CTF flag carrier / dropped flag marker: the flag's relation picks blue / red
    const ctfFlag = once('ctf flag marker', new RegExp(`(var t=${N}\\(this\\.${N},this\\.${N}\\);if\\(null==t\\)return ${N};var n,i,r,e=)t(;switch\\(this\\.${N}\\.k3_1\\)\\{case 1:var u;switch\\(e\\.k3_1\\)\\{case 0:u=)`, 'g'));
    // (round 3) module 87072, the rest of the battle world, each picks blue / red by the relation:
    // mines (blueTexture / redTexture)
    // (live switch: the game picks it again only while a mine blinks / activates, laid mines kept theirs: mixed colours.
    // His wish: mines follow the switch as it was when you joined (window.__tkMineLegacy, set per battle with
    // __tkTeamRefresh), until F5 (rejoins). window.__tkSupplies(): the battle has the Supplies option on (mines possible). Tracking laid mines ourselves was dropped: crash report while placing them)
    const mine = once('mines', new RegExp(`(function (${N})\\(t\\)\\{var n=[^{}]{0,120}?var e,u=)r(,s=${N}\\(t\\);switch\\(u\\.k3_1\\)\\{case 0:e=function\\(t\\)\\{var n=t\\.${N};if\\(null!=n\\)return n;${N}\\("blueTexture"\\))`, 'g'));
    // CP points: the point's look by its owner (ally / enemy / neutral) and while it is being taken (progress colour)
    const cpOwn = once('cp owner', new RegExp(`(if\\(t\\.equals\\(${N}\\(\\)\\)\\)return this\\.${N}\\.${N}\\(\\),${N};var n=${N}\\(this\\.${N},t\\);if\\(null==n\\)return ${N};switch\\()n(\\.k3_1\\)\\{case 0:this\\.${N}\\.${N}\\(\\);break;case 1:this\\.${N}\\.${N}\\(\\);break;default:)`, 'g'));
    const cpTake = once('cp progress', new RegExp(`(var i=this\\.${N}>0\\?${N}\\(\\):${N}\\(\\),r=${N}\\(this\\.${N},i\\);null!=r&&this\\.${N}\\.${N}\\()r(\\);)`, 'g'));
    // rugby: a base's pedestal material + its marker (markers kept per relation: they swap places), the ball's marker
    const rbBase = once('rugby bases', new RegExp(`(function ${N}\\(t,n,i\\)\\{)(var r;switch\\(n\\.k3_1\\)\\{case 0:r=function\\(t\\)\\{var n=t\\.${N};if\\(null!=n\\)return n;${N}\\("bluePedestalMaterial"\\)\\}\\(t\\);break;case 1:r=function\\(t\\)\\{var n=t\\.${N};if\\(null!=n\\)return n;${N}\\("redPedestalMaterial"\\))`, 'g'));
    const rbBall = once('rugby ball marker', new RegExp(`(?<head>var u,s=e,(?<v>${N})=${N}\\(this\\.${N},s\\);if\\(null==\\k<v>\\)return ${N};switch\\()\\k<v>(?<tail>\\.k3_1\\)\\{case 0:u=${N}\\(\\);break;case 1:u=${N}\\(\\);break;default:${N}\\(\\)\\}t=u\\})`, 'g'));
    // assault (TEAM_B defends): base marker set + flags by "am I TEAM_B", pedestals by "is this point my team's"; the
    // markers shown at the end (switch(n.k3_1)) are meaning: untouched. The 4 conditions are the only n.equals( in it.
    const asl = once('assault', new RegExp(`function ${N}\\(t,n\\)\\{n\\.equals\\(${N}\\(\\)\\)\\?\\(t\\.${N}=${N}\\(t\\.${N},${N}\\(\\)\\)[^]{0,2500}?"currentDefendersBaseTexture"[^]{0,1200}?"Battle team NONE is impossible"\\)\\}\\}\\}\\(t,n\\)\\}`, 'g'));
    const aslEq = asl ? [...asl[0].matchAll(new RegExp(`n\\.equals\\((?:${N}\\(\\)|${N}\\.${N})\\)`, 'g'))] : [];
    if (asl && aslEq.length !== 4) miss.push(`assault conditions ${aslEq.length}`);
    // tank paint: the team lightmap / colouring (ally / enemy / none), twice (alive, other states)
    const paint = find(new RegExp(`(var n=${N}\\(${N}\\(t\\.${N}\\(\\)\\),t\\.${N}\\(\\)\\);switch\\(null==n\\?-1:)n(\\.k3_1\\)\\{case 0:return t\\.${N};case 1:return t\\.${N};default:return t\\.${N}\\})`, 'g'));
    if (paint.length !== 2) miss.push(`tank paint ${paint.length}`);
    // Titan's dome (shield generator): ally / enemy beam + cell
    const dome = once('shield dome', new RegExp(`(?<head>var (?<v>${N}),a=e-r\\.${N};switch\\()n(?<tail>\\.k3_1\\)\\{case 0:\\k<v>=function\\(t\\)\\{var n=t\\.${N};if\\(null!=n\\)return n;${N}\\("allyGeneratorSfxParams"\\))`, 'g'));
    // grenades: the flying grenade's trail (blue-trail / red-trail), its explosion (ally / "for enemies" effect, twice)
    const grTrail = once('grenade trail', new RegExp(`(switch\\()(function\\(t\\)\\{var n=t\\.${N};if\\(null!=n\\)return n;${N}\\("getTeamRelation"\\)\\}\\(t\\)\\(\\))(\\.k3_1\\)\\{case 0:n=${N}\\(t\\)\\.${N};break;case 1:n=${N}\\(t\\)\\.${N};break;default:${N}\\(\\)\\}var i,r=n,e=t,u=)`, 'g'));
    const grRel = once('grenade relation', new RegExp(`function (${N})\\(t\\)\\{var n=t\\.${N};if\\(null!=n\\)return n;${N}\\("getTeamRelation"\\)\\}`, 'g'));
    const grBoom = grRel ? find(new RegExp(`${e(grRel[1])}\\(t\\)\\(\\)(?=\\.equals\\(${N}\\(\\)\\)\\?(?:function\\(t\\)\\{var n=t\\.${N};if\\(null!=n\\)return n;${N}\\("enemiesEffectsResource"\\)|${N}\\(${N}\\(t\\)\\.${N},${N}\\(\\)\\):))`, 'g')) : [];
    if (grRel && grBoom.length !== 2) miss.push(`grenade explosion ${grBoom.length}`);
    // Paladin's cover ray: blue to a teammate, red otherwise (T3 = same team)
    const ray = once('paladin ray', new RegExp(`(var r=)(${N}\\(${N}\\(t\\.${N}\\(\\)\\),${N}\\(i\\)\\))(\\?function\\(t\\)\\{var n=t\\.${N};if\\(null!=n\\)return n;${N}\\("blueRay"\\))`, 'g'));
    // radar: a tank's marker colour (DC(3390463) / DC(16737894) constants)
    const radar = once('radar', new RegExp(`(=function\\(t\\)\\{var n,i=this\\.${N};switch\\()t(\\.k3_1\\)\\{case 0:n=(${N})\\(\\)\\.(${N});break;case 1:n=\\3\\(\\)\\.(${N});break;default:${N}\\(\\)\\}i\\.${N}=n\\})`, 'g'));
    const radarK = radar && new RegExp(`function ${e(radar[3])}\\(\\)\\{return null==${N}&&new (${N}),${N}\\}`).exec(code);
    if (radar && !(radarK && new RegExp(`function ${e(radarK[1])}\\(\\)\\{${N}=this,this\\.${e(radar[4])}=${N}\\(3390463\\),this\\.${e(radar[5])}=${N}\\(16737894\\)`).test(code))) miss.push('radar colours');
    // (live switch) radar: a dot's colour is set when it's made (a tank comes into range), each frame only its place:
    // the colour set again with it (one assignment; s126 itself carries the swap above)
    const radarSet = radar && once('radar dot made', new RegExp(`var e=t\\.${N}\\.${N}\\(\\);e\\.(${N})\\(r\\);var u=t\\.`, 'g'));
    const radarUpd = once('radar dot update', new RegExp(`(\\)${N}\\(t,d\\);else\\{var g=${N}\\(n\\);)(d\\.(${N})\\.${N}\\(s,${N},g\\)\\}\\})`, 'g'));
    if (radarSet && radarSet[1] !== (/\.([\w$]+)$/.exec(code.slice(radar.index - 40, radar.index)) || [])[1]) miss.push('radar setter');
    // flag / point effect (the light column + ring): CTF capture, CTF bases at the start, CP points taken; blue when the
    // team is yours (team A vs B, not a relation: XOR the flip)
    const fx = once('flag point effect', new RegExp(`(\\(r=n\\)\\.${N}\\.equals\\(r\\.${N}\\))(\\?(${N})\\(\\)\\.${N}:\\3\\(\\)\\.${N},r\\.${N},r\\.${N},i\\.${N}\\(\\)\\),${N}\\};return n\\.callableName="showTeamFlagPointEffect")`, 'g'));
    // (live switch) the battle's "your team" event: the game mode component sets your team and sends it to the battle, every
    // tank and the HUD (CTF flags / pedestals / markers, rugby, assault, CP points, tank paint listen to it); on a battle
    // restart the game sends it again for your tank: window.__tkTeamRefresh() does the same, so the switch shows at once
    const teamSet = once('team event', new RegExp(`function (?<dft>${N})\\(t,n\\)\\{t\\.${N}=n;var i=new (?<ev>${N})\\(n\\);t\\.(?<bus>${N})\\(\\)\\.${N}\\(i\\);`, 'g'));
    const restart = teamSet && once('battle restart', new RegExp(`var (?<s>${N})=t\\.(?<tank>${N});null==\\k<s>\\|\\|${e(teamSet.groups.dft)}\\(t,(?<srt>${N})\\(\\k<s>\\)\\)\\}\\(t\\),${N}\\};return n\\.callableName="onBattleRestart",n\\}\\(this\\);`, 'g'));
    // tank titles (nickname / HP colours) are worked out on their own events: also on that one
    const title = teamSet && once('title event', new RegExp(`return r=n,\\(i=t\\)\\.${N}=r\\.${N},(?<mht>${N})\\(i\\),(?<vj>${N})\\};return n\\.callableName="configureRemoteUserTitle",n\\}\\(this\\);${N}\\.(?<on>${N})\\((?<wj>${N})\\(${N}\\),0,!1,n\\);`, 'g'));
    const shown = title && once('title shown', new RegExp(`\\}else ${N}\\(t,!1\\)\\}function (${N})\\(t\\)\\{return t\\.${N}>0&&!\\(null==t\\.${N}\\)\\}`, 'g'));
    if (title && !new RegExp(`function ${e(title.groups.mht)}\\(t\\)\\{if\\(t\\.${N}=function\\(t\\)\\{`).test(code)) miss.push('title fn');
    if (title && !code.includes(`${title.groups.vj}};return n.callableName="onBattleRestart"`)) miss.push('title unit');
    if (miss.length) return { matches: 0, missing: miss.join(', ') };
    const g = rel.groups;
    // __tkTeamSide(): -1 = legacy colours not in play, else your team's ordinal (0 ALFA, 1 BRAVO); flip = ALFA (ally /
    // enemy colours swap), legacy = either (score box: ALFA's half left and red, BRAVO's right and blue). on: the switch's
    // state to use (mines: as it was when you joined the battle, until F5, his wish), else the switch now
    const flip = `window.__tkTeamSide=function(on){try{var h=window.__tkHud;if(!(void 0!==on?on:h&&h.legacyTeams&&h.legacyTeams()))return-1;${g.i6}();`
      + `var n=${g.gw}().${g.iat}().${g.st},s=n.${g.stats};if(!s||!${g.te}(s.${g.mode})||n.${g.spec}.${g.isSpec})return-1;`
      + `var r=${g.ag}(n.${g.users}.${g.teams},n.${g.me}.${g.meId});return r&&r.k3_1<2?r.k3_1:-1}catch(e){return-1}};`
      + `window.__tkSupplies=function(raw){try{${g.i6}();var s=${g.gw}().${g.iat}().${g.st}.${g.stats};if(raw)return s?String(s.${opts[1]}):'';return!s||/\\bSupplies\\b/.test(String(s.${opts[1]}))}catch(e){return!0}};`
      + 'window.__tkTeamFlip=function(){return 0===window.__tkTeamSide()};window.__tkTeamLegacy=function(){return window.__tkTeamSide()>=0};'
      + `window.__tkTeamMirror=function(s){var q=s.${mir[1]};s.${mir[1]}=s.${mir[2]};s.${mir[2]}=q};`
      + `window.__tkTeamColor=function(r,on){return r&&0===window.__tkTeamSide(on)?r===${g.al}()?${g.en}():r===${g.en}()?${g.al}():r:r};`;
    const edits = [
      { m: rel, to: `/*tk-legacyteams*/${flip}${rel[0]}` },
      { m: chatFn, to: `${chatFn[1]}${TC('n')}${chatFn[2]}` },
      { m: logCol, to: (({ head, a, mid, b, tail }) => `${head}(${FL}?${b}:${a})${mid}(${FL}?${a}:${b})${tail}`)(logCol.groups) },
      { m: feedLay, to: `window.__tkFeedSwap=function(t,s){try{if(!${FL})return s;var g=${feedGet[1]}();`
        + `if(s instanceof ${feedLay[4]}){var c=s.${wutK[2]};return c===g.${feedT.groups.blue}?new ${feedLay[4]}(s.${wutK[1]},g.${feedT.groups.red},s.${wutK[3]}):c===g.${feedT.groups.red}?new ${feedLay[4]}(s.${wutK[1]},g.${feedT.groups.blue},s.${wutK[3]}):s}`
        + `if(s instanceof ${feedLay[3]}){var m=t.__tkIcons;if(!m){m=new Map;var A=t.${futK[1]};[${pairs.map(([x, y]) => `[${x}(),${y}()]`).join(',')}].forEach(function(p){try{var x=A.${point.groups.h11o}(p[0]),y=A.${point.groups.h11o}(p[1]);x&&y&&(m.set(x,y),m.set(y,x))}catch(q){}}),t.__tkIcons=m}`
        + `var o=m.get(s.${vutK[1]});return o?new ${feedLay[3]}(o):s}}catch(x){}return s};`
        + `${feedLay[1]}s=window.__tkFeedSwap(t,s);${feedLay[2]}` },
      { m: nick, to: `${TC(nick[1])}.equals(${nick[2]}())?3390463:16737894` },
      { m: hp, to: `${hp[1]}${TC('n')}${hp[4]}` },
      { m: scol, to: `${scol[1]}${LG}?1-t.${scol.groups.side}.k3_1:t.${scol.groups.side}.k3_1${scol[3]}` },
      { m: sico, to: `${sico[1]}${LG}?1-t.${scol.groups.side}.k3_1:t.${scol.groups.side}.k3_1${sico[3]}` },
      ...aslIcon.map((m) => ({ m, to: `${m[1]}(${m[2]})!==!!${FL}${m[3]}` })),
      { m: iconNew, to: `${iconNew[1]},${LG}&&${iconNew[4]}(this)&&window.__tkTeamMirror(this.${iconNew[2]})${iconNew[3]}` },
      { m: iconSet, to: `${iconSet[1]},${LG}&&${iconNew[4]}(this)&&window.__tkTeamMirror(this.${iconNew[2]})${iconSet[3]}` },
      ...route.map((m) => ({ m, to: `${m[1]}${SW}?1-e.k3_1:e.k3_1${m[2]}` })),
      { m: flagSt, to: `${flagSt[1]}${flagSt[2]}!==!!${SW}${flagSt[3]}` },
      { m: cpHold, to: `${cpHold[1]}${SW}?1-i.k3_1:i.k3_1${cpHold[2]}` },
      { m: cpCol, to: `${cpCol[1]}${LG}&&this.${cpCol[2]}.k3_1<2?1-this.${cpCol[2]}.k3_1:this.${cpCol[2]}.k3_1${cpCol[3]}` },
      ...input.map((m) => ({ m, to: `${TC(`${m[1]}(t.state.userTeam)`)}` })),
      { m: head, to: `${head[1]}${TC('i')}${head[2]}` },
      { m: rows, to: `${rows[1]}${TC(`this.props.itemKey.${rows[2]}`)}${rows[3]}` },
      { m: endOrder, to: `${endOrder[1]}!==!!${SW}${endOrder[2]}!==!!${SW}${endOrder[3]}!==!!${SW}${endOrder[4]}` },
      { m: inLook, to: `${inLook[1]}(${FL}?${inLook.groups.en}:${inLook.groups.al})${inLook.groups.mid}${inLook.groups.en}${inLook[inLook.length - 1]}` },
      { m: ownU, to: `${ownU[1]}(${FL}?${ownK[2]}(16737894):${ownU[2]})${ownU[3]}` },
      { m: msg, to: `${msg[1]}${FL}&&t.k3_1<2?1-t.k3_1:t.k3_1${msg[2]}` },
      { m: ctf, to: (({ pre, e: a, m1, u: b, m2, i: c, m3, r: d, m4 }) => `${pre}(${FL}?${b}:${a})${m1}(${FL}?${a}:${b})${m2}(${FL}?${d}:${c})${m3}(${FL}?${c}:${d})${m4}`)(ctf.groups) },
      { m: ctfMark, to: `${ctfMark[1]}${TC('n')}${ctfMark[3]}` },
      { m: ctfFlag, to: `${ctfFlag[1]}${TC('t')}${ctfFlag[2]}` },
      { m: mine, to: `${mine[1]}(window.__tkTeamColor?window.__tkTeamColor(r,window.__tkMineLegacy):r)${mine[3]}` },
      { m: cpOwn, to: `${cpOwn[1]}${TC('n')}${cpOwn[2]}` },
      { m: cpTake, to: `${cpTake[1]}${TC('r')}${cpTake[2]}` },
      { m: rbBase, to: `${rbBase[1]}n=${TC('n')};${rbBase[2]}` },
      { m: rbBall, to: `${rbBall.groups.head}${TC(rbBall.groups.v)}${rbBall.groups.tail}` },
      { m: asl, to: asl[0].replace(new RegExp(`n\\.equals\\((?:${N}\\(\\)|${N}\\.${N})\\)`, 'g'), (x) => `(${FL}?!${x}:${x})`) },
      ...paint.map((m) => ({ m, to: `${m[1]}${TC('n')}${m[2]}` })),
      { m: dome, to: `${dome.groups.head}${TC('n')}${dome.groups.tail}` },
      { m: grTrail, to: `${grTrail[1]}${TC(grTrail[2])}${grTrail[3]}` },
      ...grBoom.map((m) => ({ m, to: TC(m[0]) })),
      { m: ray, to: `${ray[1]}(${FL}?!${ray[2]}:${ray[2]})${ray[3]}` },
      { m: radar, to: `${radar[1]}${TC('t')}${radar[2]}` },
      { m: radarUpd, to: `${radarUpd[1]}d.${radarUpd[3]}.${radarSet[1]}(r),${radarUpd[2]}` },
      { m: fx, to: `(${fx[1]}!==!!${FL})${fx[2]}` },
      { m: restart, to: `${restart[0]}window.__tkMineLegacy=!!(window.__tkHud&&window.__tkHud.legacyTeams&&window.__tkHud.legacyTeams());window.__tkTeamRefresh=function(t){return function(){var s=t.${restart.groups.tank};null==s||${teamSet.groups.dft}(t,${restart.groups.srt}(s))}}(this);` },
      { m: title, to: `${title[0]}this.${teamSet.groups.bus}().${title.groups.on}(${title.groups.wj}(${teamSet.groups.ev}),0,!1,function(t){return function(){return ${shown[1]}(t)&&${title.groups.mht}(t),${title.groups.vj}}}(this));` },
    ].sort((x, y) => y.m.index - x.m.index);
    for (let i = 1; i < edits.length; i++) if (edits[i].m.index + edits[i].m[0].length > edits[i - 1].m.index) return { matches: 0, missing: 'overlap' };
    for (const { m, to } of edits) code = code.slice(0, m.index) + to + code.slice(m.index + m[0].length);
    return { matches: 1, code };
  },
}];

/** Is it a script the browser can run? (its syntax; nothing is run) */
function compiles(code) {
  try { new (require('vm').Script)(code); return true; } catch { return false; }
}

/**
 * Applies all patches. Returns the new code and a report like
 * [{ id, label, ok: true|false, matches: 1 }].
 *
 * The result is checked to be a working script (0.3.0): after a game update a patch can still match and yet write something
 * broken, and the game wouldn't start at all, for everyone, until the next version. Then the patches are applied once more, each one
 * checked (slow, but only then): the ones that break it are left out (broke: true), the rest works.
 * skip: patch ids left out (testing: which patch causes something; main.js reads TK_SKIP_PATCHES).
 */
function applyPatches(code, skip = [], pageUses = null) {
  // (the page's game names checked on the game's own script first: main.js hands them in, pageNames)
  if (pageUses) {
    let r;
    try { r = checkNames(code, pageUses); } catch (err) { r = { checked: 0, gone: [], error: String(err) }; }
    const res = applyPatches(code, skip);
    return { ...res, names: r };
  }
  const off = new Set(skip);
  // (testing: "all" leaves every patch out, the game as it comes; 0.2.19, the stutter hunt)
  if (off.has('all')) return applyPatchesOff(code);
  const res = patchAll(code, off, false);
  if (compiles(res.code)) return res;
  // (the game's own script isn't one either: nothing to compare with)
  if (!compiles(code)) return res;
  return patchAll(code, off, true);
}

function patchAll(original, off, careful) {
  const report = [];
  // (the game's core names as the patches know them, renamed back if an update renamed them: toDialect)
  const dialect = toDialect(original);
  let code = dialect.code;
  // (the renaming itself broke it: without it, the patches that need the known names just don't match)
  if (careful && !compiles(code)) { code = original; dialect.unsure = Object.keys(CORE); dialect.renamed = []; }
  const vis = visibilityMethod(code); // read before anything changes
  const names = layoutNames(code);
  const run = (list, apply) => {
    for (const p of list) {
      if (off.has(p.id)) { report.push({ id: p.id, label: p.label, ok: false, matches: 0, skipped: true }); continue; }
      let r;
      try { r = apply(p) || { matches: 0 }; } catch (err) { r = { matches: 0, missing: `threw ${err && err.message}` }; } // (one patch failing never stops the others)
      const broke = careful && !!r.code && !compiles(r.code);
      const ok = !!r.code && !broke;
      if (ok) code = r.code;
      // (missing: what the patch itself says it didn't find, for game-check / patch-why)
      report.push({ id: p.id, label: p.label, ok, matches: r.matches || 0, ...(broke ? { broke } : {}), ...(!ok && r.missing ? { missing: String(r.missing) } : {}) });
    }
  };
  run(PATCHES, (p) => {
    const find = p.prepare ? p.prepare(code) : p.find;
    const matches = find ? (code.match(find) || []).length : 0;
    return matches === 1 ? { matches, code: code.replace(find, p.replace) } : { matches };
  });
  run(VISIBILITY_PATCHES, (p) => (vis ? p.apply(code, vis) : null));
  run(FRIEND_MENU_PATCHES, (p) => p.apply(code));
  run(SCORE_PATCHES, (p) => (names ? p.apply(code, names) : null));
  return { code, report, dialect: { renamed: dialect.renamed, unsure: dialect.unsure } };
}

/*
 * The game's names the page script relies on besides the patches (2026-12-05, hardening against game updates): its
 * style classes ("<Component>Style-<property>": the component's name and each property are strings in the game script,
 * the property in a getter of the component's class, styleIndex), its screen ids ("Lobby.Battles.List") and the
 * toString texts the page finds the game's objects by ("Screen(current="). A game update that renames one leaves the
 * client's part quietly doing nothing: checkNames() finds them when the script is patched (main.js logs them, F8 shows
 * them), in npm test and in npm run game-check.
 */
/** Names in the page script (src/preload.js's text) -> { classes, screens, texts }: { name: [page parts using it] }. */
function pageNames(text) {
  const out = { classes: {}, screens: {}, texts: {} };
  let part = 'page';
  const add = (kind, name) => { const l = out[kind][name] || (out[kind][name] = []); if (!l.includes(part)) l.push(part); };
  for (const line of String(text).split('\n')) {
    const mark = /^\/\/ ==== src\/page\/\d+-([\w-]+)\.js ====$/.exec(line);
    if (mark) { part = mark[1]; continue; }
    // (in a [class*="..."] / [class^="..."] selector the name is a start: "Comp-prop*")
    for (const m of line.matchAll(/\b([A-Z][A-Za-z0-9]*Style)-([A-Za-z0-9_]*)/g)) {
      const pre = /class[*^]=\s*\\?["']$/.test(line.slice(Math.max(0, m.index - 12), m.index));
      add('classes', `${m[1]}-${m[2]}${pre && m[2] ? '*' : ''}`);
    }
    for (const m of line.matchAll(/'((?:Lobby|Entrance|Garage|Battle)(?:\.[A-Z][A-Za-z0-9]*)*)'/g)) add('screens', m[1]);
    for (const m of line.matchAll(/'([A-Z][A-Za-z0-9]*\([a-zA-Z0-9]+=)'/g)) add('texts', m[1]);
  }
  return out;
}

/*
 * The game's style classes by component: a component's class is registered with its name ((<Cls>,"<Comp>"), its
 * properties are getters on that class ((<Cls>).<m>=function(){ ... ("<prop>",<n>, ...)). -> { comps: Map comp -> Set of
 * classes, props: Map class -> Set of properties } (two passes over the script).
 */
function styleIndex(game) {
  const comps = new Map(), props = new Map();
  for (const m of game.matchAll(/\(([\w$]+),"([A-Z][A-Za-z0-9]*Style)"/g)) {
    if (!comps.has(m[2])) comps.set(m[2], new Set());
    comps.get(m[2]).add(m[1]);
  }
  for (const m of game.matchAll(/\(([\w$]+)\)\.[\w$]+=function\(\)\{[^{}]{0,200}?\("([A-Za-z0-9_]+)",\d,/g)) {
    if (!props.has(m[1])) props.set(m[1], new Set());
    props.get(m[1]).add(m[2]);
  }
  return { comps, props };
}
/** A component's style properties (sorted; [] = no such component). */
function propsOf(index, comp) {
  const out = new Set();
  for (const cls of index.comps.get(comp) || []) for (const p of index.props.get(cls) || []) out.add(p);
  return [...out].sort();
}

/** The page's names (pageNames) checked in the game script -> { checked, gone: [{ kind, name, parts }] }. */
function checkNames(game, names) {
  const gone = [];
  let checked = 0;
  const index = styleIndex(game);
  for (const [name, parts] of Object.entries(names.classes || {})) {
    checked++;
    // ("Comp-prop" exact; "Comp-prop*" from a [class*=...] selector: a property starting so)
    const pre = name.endsWith('*');
    const bare = pre ? name.slice(0, -1) : name;
    const i = bare.indexOf('-');
    const comp = bare.slice(0, i), prop = bare.slice(i + 1);
    const have = index.comps.has(comp) ? propsOf(index, comp) : null;
    const ok = !!have && (!prop || (pre ? have.some((p) => p.startsWith(prop)) : have.includes(prop)));
    if (!ok) gone.push({ kind: 'class', name, parts });
  }
  for (const [name, parts] of Object.entries(names.screens || {})) { checked++; if (!game.includes(`"${name}"`)) gone.push({ kind: 'screen', name, parts }); }
  for (const [name, parts] of Object.entries(names.texts || {})) { checked++; if (!game.includes(`"${name}`)) gone.push({ kind: 'text', name, parts }); }
  return { checked, gone };
}

/** A component's style properties in a game script (game-check: what a gone property may be called now). */
function componentProps(game, comp) { return propsOf(styleIndex(game), comp); }

/**
 * The part of the own tank that hands the reload bar to the HUD (recReload, replayParts) -> { matches } or:
 * { cls, entity (this.<its tank>()), status: [at, length] (where it looks for the turret's status), get (the status' "how full"), each, value (the call in its every frame's) }
 * <cls>.<start>=function(){this.<a>=<hud>(this.<world>()),this.<status>=this.<tank>().<find>(<kind>);var t,n,i,r=this.<status>;if(null==r);else{<hud>(this).<send>(<Event>.<set>(r.<get>()))
 */
function reloadSpot(code) {
  const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
  const start = [...code.matchAll(new RegExp(`${W}\\((?<cls>${W})\\)\\.${W}=function\\(\\)\\{this\\.${W}=${W}\\(this\\.${W}\\(\\)\\),this\\.(?<st>${W})=(?<find>(?<entity>this\\.${W}\\(\\))\\.${W}\\(${W}\\(${W}\\)\\));`
    + `var t,n,i,r=this\\.\\k<st>;if\\(null==r\\);else\\{(?<hud>${W})\\(this\\)\\.(?<send>${W})\\(${W}\\.${W}\\(r\\.(?<get>${W})\\(\\)\\)\\)`, 'g'))];
  if (start.length !== 1) return { matches: start.length };
  const g = start[0].groups;
  const each = [...code.matchAll(new RegExp(`${W}\\(${esc(g.cls)}\\)\\.${W}=function\\(t,n\\)\\{var i=this\\.${esc(g.st)};null==i\\|\\|${esc(g.hud)}\\(this\\)\\.${esc(g.send)}\\(${W}\\.${W}\\((?=i\\.${esc(g.get)}\\(\\)\\)\\)\\})`, 'g'))];
  if (each.length !== 1) return { matches: each.length };
  return { cls: g.cls, entity: g.entity, get: g.get, status: [start[0].index + start[0][0].indexOf(g.find), g.find.length], each: each[0].index + each[0][0].length, value: `i.${g.get}()` };
}

/**
 * Where Shaft's outer reticle is placed (recAim, replayScope) -> { matches } or { side, up: what's worked out there (radians beside the middle), at, upAt: where,
 * moving: "the turret moves" read there }. <x>=<side>*<a>,<h>=<b>/n.<c>,<left>=<w>/2+<x>,<top>=<b>/2+<up>*<h>, right after "shaftAimingController" and "weaponMount"
 */
function aimSpot(code) {
  const W = '[\\w$]+';
  const l = [...code.matchAll(new RegExp(`(?<=[,\\s])(?<x>${W})=(?<side>(?<diff>${W})\\(${W},${W}\\))\\*${W},(?<h>${W})=${W}\\/n\\.${W},${W}=${W}\\/2\\+\\k<x>,${W}=${W}\\/2\\+(?<up>\\k<diff>\\(${W},${W}\\))\\*\\k<h>,`, 'g'))];
  if (l.length !== 1) return { matches: l.length };
  const g = l[0].groups, at = l[0].index + g.x.length + 1, before = code.slice(Math.max(0, at - 600), at);
  const ctrl = [...before.matchAll(new RegExp(`var n=t\\.(${W});if\\(null!=n\\)return n;${W}\\("shaftAimingController"\\)`, 'g'))];
  // (the sounds' part asks it every frame: <motor>(this,function(t){.."shaftAimingController")}(this).<moving>)})
  const moves = [...code.matchAll(new RegExp(`(?<==function\\(t,n\\)\\{${W}\\(this,function\\(t\\)\\{var n=t\\.${W};if\\(null!=n\\)return n;${W}\\("shaftAimingController"\\)\\}\\(this\\)\\.)${W}(?=\\)\\})`, 'g'))];
  if (ctrl.length !== 1 || moves.length !== 1) return { matches: 0 };
  return { side: g.side, up: g.up, at, upAt: l[0].index + l[0][0].lastIndexOf(g.up), moving: `t.${ctrl[0][1]}.${moves[0][0]}`, moves: moves[0][0] };
}

/**
 * The part of the own tank that says how high the dot in the middle stands (recDot, replayDot) -> { matches } or { cls: the part, at, value: where it's worked out
 * every frame (the following camera's height, 0 - 1, smoothed), tank: the part's tank there }.
 */
function dotSpot(code) {
  const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
  const l = [...code.matchAll(new RegExp(`(?<head>${W}\\((?<cls>${W})\\)\\.${W}=function\\(t,n\\)\\{this\\.${W}\\.${W}=)(?<value>function\\(t\\)\\{var n=t\\.${W};if\\(null!=n\\)return n;${W}\\("dotSmoother"\\)\\}\\(this\\)\\.${W}\\((?<cam>${W})\\(this\\)\\.${W},n\\))`, 'g'))];
  if (l.length !== 1) return { matches: l.length };
  const { head, cls, value, cam } = l[0].groups;
  const field = [...code.matchAll(new RegExp(`function ${esc(cam)}\\(t\\)\\{var n=t\\.(${W});if\\(null!=n\\)return n;${W}\\("followCamera"\\)\\}`, 'g'))];
  const tank = field.length === 1 ? [...code.matchAll(new RegExp(`this\\.${esc(field[0][1])}=(this\\.${W}\\(\\))\\.${W}\\(${W}\\(${W}\\)\\)`, 'g'))] : [];
  if (tank.length !== 1) return { matches: 0 };
  return { cls, value, at: l[0].index + head.length, tank: tank[0][1] };
}

/**
 * Where the battle keeps a tank by its player's id (recWho, replayFollow): the start of
 * =function(t,n){ | <has>(this.<list>,n)||(this.<map>.<put>(t,n),this.<list>.<add>(n))},..=function(t){var n=this.<map>.<take>(t);null==n||this.<list>.<remove>(n)}
 * (t = the id, n = the tank) -> its index, or null.
 */
function tankList(code) {
  const W = '[\\w$]+';
  const l = [...code.matchAll(new RegExp(`(?<==function\\(t,n\\)\\{)(?=${W}\\(this\\.(?<l>${W}),n\\)\\|\\|\\(this\\.(?<m>${W})\\.${W}\\(t,n\\),this\\.\\k<l>\\.${W}\\(n\\)\\)\\},${W}\\(${W}\\)\\.${W}=function\\(t\\)\\{var n=this\\.\\k<m>\\.${W}\\(t\\);null==n\\|\\|this\\.\\k<l>\\.${W}\\(n\\)\\})`, 'g'))];
  return l.length === 1 ? l[0].index : null;
}

/**
 * Where a tank gets its drawn place every frame (recTank, replayTank) -> { matches } or:
 * - hullAt: in the hull's function, place and rotation are worked out between two physics steps, the matrix made of them comes next:
 *   t.<pos>.<mix>(i.<p>,r.<p>,n),t.<rot>.<mix>(i.<q>,r.<q>,n), | t.<matrix>.<set>(t.<rot>,t.<pos>)}
 * - turretAt: the same for the turret, right after its hull: this.<turn>=<norm>(i);..this.<up>=r+(..)*t, | this.<matrix>.<set>(<axis>,this.<turn>),..
 * - hull: the function from a turret to its hull (throws "tankHull" when there's none); tagged(x, tag): is x a part of the tank with this tag; whole(x): that tank;
 * - mount: the hull's field with the place its turret stands on (right after turretAt: this.<matrix>.<move>(<hull>(this).<mount>));
 *   f: the field names, { pos, rot, quat: [w, x, y, z], turn, up } (the quaternion's from the engine's slerp)
 */
function tankSpots(code) {
  const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
  let bad = null;
  const one = (re) => { const l = [...code.matchAll(new RegExp(re, 'g'))]; if (l.length !== 1 && bad == null) bad = l.length; return l.length === 1 ? l[0] : { groups: {} }; };
  const hull = one(`t\\.(?<pos>${W})\\.${W}\\(i\\.(?<p>${W}),r\\.\\k<p>,n\\),t\\.(?<rot>${W})\\.(?<mix>${W})\\(i\\.(?<q>${W}),r\\.\\k<q>,n\\),(?=t\\.${W}\\.${W}\\(t\\.\\k<rot>,t\\.\\k<pos>\\)\\})`);
  const turret = one(`=function\\(t\\)\\{var n=${W}\\(this\\.${W},this\\.(?<h>${W})\\),i=this\\.\\k<h>\\+t\\*n\\+this\\.${W};this\\.(?<turn>${W})=${W}\\(i\\);var r=this\\.${W};this\\.(?<up>${W})=r\\+\\(this\\.${W}-r\\)\\*t,(?=this\\.(?<m>${W})\\.${W}\\(${W}\\(\\)\\.${W},this\\.\\k<turn>\\),this\\.\\k<m>\\.${W}\\((?<hull>${W})\\(this\\)\\.(?<mount>${W})\\))`);
  if (bad != null) return { matches: bad };
  const tag = one(`function ${W}\\(t\\)\\{return t\\.(?<tags>${W})\\.(?<has>${W})\\("LocalTank"\\)\\}`);
  const slerp = one(`\\.${esc(hull.groups.mix)}=function\\(t,n,i\\)\\{var r=1,e=t\\.(?<w>${W})\\*n\\.\\k<w>\\+t\\.(?<x>${W})\\*n\\.\\k<x>\\+t\\.(?<y>${W})\\*n\\.\\k<y>\\+t\\.(?<z>${W})\\*n\\.\\k<z>;`);
  // (the turret's own hull: a function of this name is in several modules, the one before it in its module)
  const mine = [...code.slice(0, turret.index).matchAll(new RegExp(`function ${esc(turret.groups.hull || '')}\\(t\\)\\{var n=t\\.(${W});if\\(null!=n\\)return n;${W}\\("tankHull"\\)\\}`, 'g'))];
  if (bad != null || mine.length !== 1) return { matches: bad != null ? bad : mine.length };
  const part = one(`this\\.${esc(mine[0][1])}=this\\.(?<of>${W})\\(\\)\\.${W}\\(`);
  if (bad != null) return { matches: bad };
  const { w, x, y, z } = slerp.groups, { tags, has } = tag.groups;
  return {
    hullAt: hull.index + hull[0].length, turretAt: turret.index + turret[0].length, hull: turret.groups.hull, mount: turret.groups.mount, whole: (o) => `${o}.${part.groups.of}()`,
    tagged: (o, name) => `${o}.${part.groups.of}().${tags}.${has}("${name}")`,
    f: { pos: hull.groups.pos, rot: hull.groups.rot, quat: [w, x, y, z], turn: turret.groups.turn, up: turret.groups.up },
  };
}

/*
 * The replay window's script (0.3.1, src/replay-window.js, notes/replay.md): what makes the game play a recorded battle without a login. ONLY for that
 * window, never part of applyPatches: in a real battle they'd be a spectator's camera. All of them are needed, with endCamera (the recorded camera).
 */
const REPLAY_PATCHES = [{
  /*
   * The battlefield's data say whether this player only watches (BattlefieldCC.spectator), a tank's whether it's the own one (TankCC.local). While they're
   * read off the packet: always a spectator, never an own tank (the recorder's one is drawn like everybody's). StatisticsModelCC.spectator stays as
   * recorded: the texts, Tab and the results are a player's, the recorder's (replayMe).
   * Fields from the classes' toString texts, read in as <x>.<field>=null!=<v>&&"boolean"==typeof <v>?<v>:<throw>().
   */
  id: 'replayWatch',
  apply(code) {
    const W = '[\\w$]+';
    for (const [cls, name, value] of [['BattlefieldCC', 'spectator', '!0'], ['TankCC', 'local', '!1']]) {
      const text = [...code.matchAll(new RegExp(`var t="${cls} \\[";return[^;}]*?"${name} = "\\+this\\.(${W})\\+`, 'g'))];
      if (text.length !== 1) return { matches: text.length };
      const read = [...code.matchAll(new RegExp(`(?<=[;,{ ](?<o>${W})\\.${text[0][1].replace(/\$/g, '\\$')}=)null!=(?<v>${W})&&"boolean"==typeof \\k<v>\\?\\k<v>:${W}\\(\\)`, 'g'))];
      if (read.length !== 1) return { matches: read.length };
      const { o, v } = read[0].groups;
      code = code.slice(0, read[0].index) + (cls === 'TankCC' ? `(${o}.tkOwn=!0===${v},${value})` : value) + code.slice(read[0].index + read[0][0].length);
    }
    return { matches: 1, code };
  },
}, {
  /*
   * The recorder's own tank goes where it was drawn for him (window.__tkHud.tank / .turret, replay-page.js), the others' hulls a curve through what was sent of them
   * (window.__tkHud.hull(whose (replayFollow), place, rotation)), their turrets stay the game's. After
   * replayWatch: TankCC.local reads false, what it was in the recording is kept beside it (<cc>.tkOwn) and becomes a tag of the tank:
   * _=<cc>.<local>; .. _?<set>(["Tank","LocalTank"]):<one>("Tank")
   * Every tank, every frame: window.__tkHud.gun(whose (replayFollow), its turret, its hull), for the camera behind another player.
   */
  id: 'replayTank',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const text = [...code.matchAll(new RegExp(`var t="TankCC \\[";return[^;}]*?"local = "\\+this\\.(${W})\\+`, 'g'))];
    if (text.length !== 1) return { matches: text.length };
    const local = esc(text[0][1]);
    const tags = [...code.matchAll(new RegExp(`[,\\s](?<v>${W})=(?<cc>${W}\\.${W}\\(\\))\\.${local};[^}]{1,900}=\\k<v>\\?(?<set>${W})\\(\\["Tank","LocalTank"\\]\\):(?=${W}\\("Tank"\\))`, 'g'))];
    if (tags.length !== 1) return { matches: tags.length };
    const here = tags[0].index + tags[0][0].length;
    code = `${code.slice(0, here)}${tags[0].groups.cc}.tkOwn?${tags[0].groups.set}(["Tank","ReplayTank"]):${code.slice(here)}`;
    const s = tankSpots(code);
    if (!s.f) return { matches: s.matches };
    const edits = [[s.hullAt, `${s.tagged('t', 'ReplayTank')}?window.__tkHud.tank(t.${s.f.pos},t.${s.f.rot}):window.__tkHud.hull(${s.whole('t')}.tkId,t.${s.f.pos},t.${s.f.rot}),`],
      [s.turretAt, `${s.tagged('this', 'ReplayTank')}&&window.__tkHud.turret(this),window.__tkHud.gun(${s.whole('this')}.tkId,this,${s.hull}(this)),`]];
    for (const [at, x] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, at) + x + code.slice(at);
    return { matches: 1, code: `${code}\n;window.__tkTank=${JSON.stringify({ ...s.f, mount: s.mount })};` };
  },
}, {
  /*
   * Following another player (replay-page.js): the game has no such camera, only one behind the own tank.
   * - whose tank is it: the battle's list of tanks by their players' ids gets one: =function(t,n){<has>(this.<list>,n)||(this.<map>.<put>(t,n),this.<list>.<add>(n))} -> n.tkId=t
   * - the follow camera's way of asking how far it's free up to the next wall (0 - 1), a function of its own module: window.__tkCast(a part of a tank, from, way, how often the way)
   *   function <free>(t,n,i,r){var e;if(t.<world>().<ray>(n,i,r,16,t.<hit>)){var u=t.<hit>.<at>/r,s=50/(r*i.<length>()); ..
   */
  id: 'replayFollow',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const one = (re) => { const l = [...code.matchAll(new RegExp(re, 'g'))]; return l.length === 1 ? l[0] : null; };
    const list = tankList(code);
    const free = one(`(?<=\\})(?=function (?<f>${W})\\(t,n,i,r\\)\\{var e;if\\(t\\.(?<world>${W})\\(\\)\\.${W}\\(n,i,r,16,t\\.(?<hit>${W})\\)\\)\\{var u=t\\.\\k<hit>\\.${W}/r,s=50/\\(r\\*i\\.${W}\\(\\)\\);)`);
    const hit = free && one(`this\\.${esc(free.groups.hit)}=new (?<cls>${W})(?=[,;])`);
    if (list == null || !hit) return { matches: 0, missing: `list ${list != null}, free ${!!free}, hit ${!!hit}` };
    const { f, world, hit: h } = free.groups;
    const edits = [[list, 'n.tkId=t,'], [free.index, `window.__tkCast=function(c,n,i,r){return ${f}({${world}:function(){return c.${world}()},${h}:new ${hit.groups.cls}},n,i,r)};`]];
    for (const [at, x] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, at) + x + code.slice(at);
    return { matches: 1, code };
  },
}, {
  /*
   * The player's own settings (interface size, dot, damage numbers, sound, keys ...): the game reads them from its storage when the server says who logged in (an action
   * without fields, every settings part of the store listens to it: t instanceof <Load>). Nobody logs in here: sent when the battlefield comes, before it takes anything of them.
   * <Load>'s only object: <x>=new <Load> at the end of the same module -> window.__tkLoad; the place: the start of the function that also tells the store whether it's a spectator's (replayMe).
   */
  id: 'replayPrefs',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const load = [...code.matchAll(new RegExp(`if\\(t instanceof (${W})\\)\\(function\\(t,n,i\\)\\{var r=i\\.${W}\\("settings\\.game\\.\\.show_damage"`, 'g'))];
    if (load.length !== 1) return { matches: load.length };
    const made = new RegExp(`(?<=[,;\\s]${W}=)new ${esc(load[0][1])}(?=[,;])`, 'g');
    made.lastIndex = load[0].index;
    const one = made.exec(code);
    const told = [...code.matchAll(new RegExp(`var (?<g>${W})=t\\.${W}\\(\\)\\.${W};${W}\\(t\\)\\.${W}\\.${W}\\(\\k<g>\\),${W}\\(t\\)\\.${W}\\.${W}\\(t\\.${W}\\(\\)\\.${W}\\),(?<send>${W}\\(t\\)\\.${W}\\()new ${W}\\(\\k<g>\\)\\);`, 'g'))];
    if (!one || told.length !== 1 || told[0].index < one.index) return { matches: 0, missing: `load ${!!one}, told ${told.length}` };
    // (a module starts with its number: ,12345:(t,n,i)=>{ )
    if (/[,{]\d+:(?:\([\w$,]*\)|[\w$]+)=>\{/.test(code.slice(load[0].index, one.index))) return { matches: 0, missing: 'another module' };
    // function <set up>(t){var n=t.<values>();t.<x>=..
    const start = [...code.slice(told[0].index - 6000, told[0].index).matchAll(new RegExp(`function ${W}\\(t\\)\\{(?=var n=t\\.${W}\\(\\);t\\.${W}=)`, 'g'))].pop();
    if (!start) return { matches: 0, missing: 'start' };
    const at = told[0].index - 6000 + start.index + start[0].length;
    code = `${code.slice(0, at)}${told[0].groups.send}window.__tkLoad);${code.slice(at)}`;
    return { matches: 1, code: `${code.slice(0, one.index)}window.__tkLoad=${code.slice(one.index)}` };
  },
}, {
  /*
   * Who's watching: the recorder. The game's state of the player starts with his id (window.__tkRpMe = [low, high], replay-page.js) instead of 0, which only a
   * login would change: his team is "yours" in the texts, Tab and the score box. Its constructor: <id>=<id>===<undef>?new <Long>(0,0):<id>, .. this.<id field>=<id>
   */
  id: 'replayMe',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const text = [...code.matchAll(new RegExp(`return"User\\(isUserPropertiesLoaded="\\+this\\.${W}\\+", id="\\+this\\.(${W})\\.toString\\(\\)\\+`, 'g'))];
    if (text.length !== 1) return { matches: text.length };
    const at = [...code.matchAll(new RegExp(`(?<=function ${W}\\([^)]*\\)\\{[^{}]{0,60}[,;])(?<id>${W})=\\k<id>===(?<u>${W})\\?new (?<Long>${W})\\(0,0\\):\\k<id>,(?=[^{}]{0,2500}?this\\.${esc(text[0][1])}=\\k<id>,)`, 'g'))];
    if (at.length !== 1) return { matches: at.length };
    const { id, u, Long } = at[0].groups;
    // (the battlefield is a spectator's, replayWatch, and says so to the store too: var g=<cc>.spectator;<world>.set(g),..,<store>.dispatch(new SetSpectator(g)))
    const told = [...code.matchAll(new RegExp(`(var (?<g>${W})=t\\.${W}\\(\\)\\.${W};${W}\\(t\\)\\.${W}\\.${W}\\(\\k<g>\\),${W}\\(t\\)\\.${W}\\.${W}\\(t\\.${W}\\(\\)\\.${W}\\),${W}\\(t\\)\\.${W}\\(new ${W}\\()\\k<g>(?=\\)\\);)`, 'g'))];
    if (told.length !== 1 || told[0].index < at[0].index) return { matches: 0, missing: `spectator told ${told.length}` };
    const t = told[0];
    code = `${code.slice(0, t.index)}${t[1]}${t.groups.g}&&!window.__tkRpMe${code.slice(t.index + t[0].length)}`;
    return { matches: 1, code: `${code.slice(0, at[0].index)}${id}=${id}===${u}?window.__tkRpMe?new ${Long}(window.__tkRpMe[0],window.__tkRpMe[1]):new ${Long}(0,0):${id},${code.slice(at[0].index + at[0][0].length)}` };
  },
}, {
  /*
   * The battlefield itself knows no own tank, and for a spectator team Bravo is "yours" = blue (<spectator>(<world>) ? .. <TEAM_B>()): the recorder's team
   * instead, window.__tkRpAlfa (replay-page.js). Every place of it: tanks, names, flags, bases, points, radar, score box.
   */
  id: 'replayTeam',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const one = (re) => { const l = [...code.matchAll(new RegExp(re, 'g'))]; return l.length === 1 ? l[0] : null; };
    const spec = one(`function (${W})\\(t\\)\\{return ${W}\\(t\\)\\.${W}\\(${W}\\(${W}\\)\\)\\}function ${W}\\(t\\)\\{var n=t\\.${W};if\\(null!=n\\)return n;${W}\\("gateway"\\)`);
    const team = spec && one(`if\\(${esc(spec[1])}\\(t\\.${W}\\(\\)\\)\\)i=${W}\\((${W})\\(\\),n\\);else`);
    // (the other one: imported right beside it, or the battle's team by number: case 0:<A>();case 1:<B>())
    const both = team && [...new Set([...code.matchAll(new RegExp(`switch\\(t\\.k3_1\\)\\{case 0:n=(${W})\\(\\);break;case 1:n=${esc(team[1])}\\(\\);break;case 2:n=`, 'g'))].map((m) => m[1]))];
    if (!both || both.length !== 1) return { matches: 0 };
    const B = `${team[1]}()`, places = [];
    for (const m of code.matchAll(new RegExp(`(?<![\\w$])${esc(spec[1])}\\(`, 'g'))) {
      const i = code.slice(m.index, m.index + 170).indexOf(B);
      if (i > 0) places.push(m.index + i);
    }
    if (places.length !== 15 || new Set(places).size !== 15) return { matches: 0, missing: `places ${places.length}` };
    for (const i of places.reverse()) code = `${code.slice(0, i)}(window.__tkRpAlfa?${both[0]}():${B})${code.slice(i + B.length)}`;
    return { matches: 1, code };
  },
}, {
  /*
   * HP bars over other tanks: a spectator gets one over everybody (its setting, written every frame), but an enemy's health was never sent to the player: the bar stayed
   * full until it died. So only where the player has one: what the plate was set up with ("configureBars") is kept (t.tkBar), and replay-page.js decides for every
   * plate, every frame: window.__tkHud.bar(whose tank (replayFollow), has the recorder a bar over it) -> shown? (whose view it is, his settings there, an enemy's
   * health only where the file gave it: replay-tape.js railHealth). <ent>: the plate's tank, as where it listens for "configureBars".
   * The plate's second bar (yellow, under the HP bar: the turret's reload) is there too but never shown to a player (the same line: <show>(!1)), and filled from a part
   * of the tank other players' tanks don't have: shown when window.__tkHud.gunBar(whose tank, has the recorder an HP bar over it) gives a number (0 - 1, kept as
   * t.tkGun), which is what it's filled with then (his settings; other players' reload is worked out of their shots: replay-tape.js railHealth, guns).
   */
  id: 'replayBars',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const set = [...code.matchAll(new RegExp(`var (?<e>${W})=t\\.(?<bar>${W});null==\\k<e>\\|\\|\\k<e>\\.(?<show>${W})\\((?<own>n\\.${W}\\.${W})\\);var (?<u>${W})=t\\.(?<other>${W});null==\\k<u>\\|\\|\\k<u>\\.\\k<show>\\(n\\.${W}\\.${W}\\)\\}\\(t,n\\),${W}\\};return n\\.callableName="configureBars"`, 'g'))];
    if (set.length !== 1) return { matches: set.length };
    const g = set[0].groups;
    const each = [...code.matchAll(new RegExp(`(?<head>var (?<o>${W})=t\\.${esc(g.bar)};null==\\k<o>\\|\\|\\k<o>\\.${esc(g.show)}\\()(?<all>t\\.${W}\\.${W})(?<mid>\\);var (?<x>${W})=t\\.${esc(g.other)};null==\\k<x>\\|\\|\\k<x>\\.${esc(g.show)}\\()!1\\)`, 'g'))];
    if (each.length !== 1) return { matches: each.length };
    const ent = [...code.matchAll(new RegExp(`var ${W}=this\\.(?<ent>${W})\\(\\),${W}=function\\(t\\)\\{var n=function\\(n\\)\\{return function\\(t,n\\)\\{null==t\\.${esc(g.bar)}&&`, 'g'))];
    if (ent.length !== 1) return { matches: ent.length };
    const val = [...code.matchAll(new RegExp(`(?<head>var (?<i>${W})=this\\.${esc(g.other)};if\\(null==\\k<i>\\);else)\\{var (?<r>${W})=this\\.${W};null!=\\k<r>&&\\k<i>\\.(?<set>${W})\\(\\k<r>\\.${W}\\(\\)\\)\\}`, 'g'))];
    if (val.length !== 1) return { matches: val.length };
    const at = set[0].index + set[0][0].indexOf(g.own), e = each[0].groups, v = val[0].groups, tank = `t.${ent[0].groups.ent}().tkId`;
    const edits = [[at, g.own.length, `t.tkBar=${g.own}`],
      [each[0].index + e.head.length, e.all.length, `${e.all}&&(window.__tkHud.bar?window.__tkHud.bar(${tank},!!t.tkBar):!!t.tkBar)`],
      [each[0].index + e.head.length + e.all.length + e.mid.length, 2, `null!=(t.tkGun=window.__tkHud.gunBar?window.__tkHud.gunBar(${tank},!!t.tkBar):null)`],
      [val[0].index + v.head.length, 0, ` if(null!=this.tkGun)${v.i}.${v.set}(this.tkGun);else`]];
    for (const [i, n, x] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, i) + x + code.slice(i + n);
    return { matches: 1, code };
  },
}, {
  /*
   * Damage and healing numbers are the player's own hits: from outside (another player's eyes, the spectator's: window.__tkHud.away()) none. Found as patch hideNumbers
   * finds them, with or without it ((show)(!0) / (show)(!<hide HUD>)).
   */
  id: 'replayNumbers',
  apply(code) {
    const W = '[\\w$]+';
    const l = [...code.matchAll(new RegExp(`(?<=function\\(t,n,i\\)\\{${W}\\(this\\)\\.${W}\\()!(?:0|\\(window\\.__tkHud&&window\\.__tkHud\\.titlesOff\\(\\)\\))(?=\\),n\\.${W}\\(this\\.${W},)`, 'g'))];
    if (l.length !== 1) return { matches: l.length };
    const m = l[0], off = m[0] === '!0' ? '' : `${m[0].slice(1)}||`;
    return { matches: 1, code: `${code.slice(0, m.index)}!(${off}window.__tkHud.away())${code.slice(m.index + m[0].length)}` };
  },
}, {
  /*
   * The score box: a spectator's battlefield sends its HUD layout to every part ("show yourself"), and the team's half answers with its progress bar shown even at
   * length 0: a little blue / red bar at 0:0. A player never gets that layout. So here as where the score is set: only with a length (<bar>.<len>>0).
   */
  id: 'replayScore',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const set = [...code.matchAll(new RegExp(`t\\.(?<back>${W})\\.(?<show>${W})\\(t\\.(?<on>${W})&&t\\.(?<seen>${W})\\),t\\.(?<bar>${W})\\.\\k<show>\\(t\\.\\k<on>&&t\\.\\k<seen>&&t\\.\\k<bar>\\.(?<len>${W})>0\\)\\}`, 'g'))];
    if (set.length !== 1) return { matches: set.length };
    const g = Object.fromEntries(Object.entries(set[0].groups).map(([k, v]) => [k, esc(v)]));
    const all = [...code.matchAll(new RegExp(`(?<head>function\\(t\\)\\{this\\.${g.seen}=t,this\\.${g.back}\\.${g.show}\\(t&&this\\.${g.on}\\),[^{}]{20,250}this\\.${g.bar}\\.${g.show}\\(t&&this\\.${g.on})(?=\\)\\})`, 'g'))];
    if (all.length !== 1) return { matches: all.length };
    const at = all[0].index + all[0][0].length;
    return { matches: 1, code: `${code.slice(0, at)}&&this.${set[0].groups.bar}.${set[0].groups.len}>0${code.slice(at)}` };
  },
}, {
  /*
   * The HUD of the player's own tank (HP bar, radar, effect icons): its parts wait for the tank tagged "LocalTank" and for what that one tells them. The
   * recorder's tank (tag "ReplayTank", patch replayTank) is found as well, and gets the two parts that tell the HUD (spawned, died, effects).
   * It keeps the name plate others see over it (both halves: the one that draws it, alone, never hears where the tank is and moves 200 units towards the camera every frame,
   * effect icons flying around). Which plates are seen: window.__tkHud.plate(his tank?, an ally of the recorder? (null: no teams), how far from the camera) -> true / false /
   * null = as the game does (replay-page.js: as the followed player would see them, his tank's only then).
   */
  id: 'replayHud',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const one = (re) => { const l = [...code.matchAll(new RegExp(re, 'g'))]; return l.length === 1 ? l[0] : null; };
    const before = (at, re) => [...code.slice(Math.max(0, at - 3000), at).matchAll(new RegExp(re, 'g'))].pop() || null;
    // the world's own tank by its tag; right after it: does a tank have the tag
    const find = one(`function ${W}\\(t\\)\\{return (?<get>t\\.${W}\\()"LocalTank"\\)(?=\\}function ${W}\\(t\\)\\{return (?<has>t\\.${W}\\.${W}\\()"LocalTank"\\)\\})`);
    // the part that tells the HUD: "it's yours" (<Here>), "not any more", then its state (copied into one of the HUD's: i=n,r=..)
    const tell = one(`return (?<hud>${W})\\(t\\)\\.(?<send>${W})\\((?<here>new ${W}\\(t\\.${W}\\(\\)\\))\\),${W}\\}\\}\\(this\\);[^{}]{0,120}\\{return function\\(n\\)\\{return \\k<hud>\\(t\\)\\.\\k<send>\\(new ${W}\\(t\\.${W}\\(\\)\\)\\),${W}\\}\\}\\(this\\);`
      + `[^{}]{0,120}\\{return function\\(n\\)\\{return (?=\\k<hud>\\(t\\)\\.\\k<send>\\(\\(i=n,)`);
    const name = one('"configureRemoteUserTitle"');
    if (!find || !tell || !name) return { matches: 0, missing: `find ${!!find}, tell ${!!tell}, name ${!!name}` };
    const START = (m) => `${W}\\((?<cls>${W})\\)\\.(?<m>${m})=function\\(\\)\\{this\\.`;
    const teller = before(tell.index, START(W));
    // (the effects' one stands before it in the script, both are parts of the own tank only)
    const effects = teller && before(tell.index - 3000 + teller.index, START(esc(teller.groups.m)));
    const plate = teller && before(name.index, START(esc(teller.groups.m)));
    if (!effects || !plate) return { matches: 0, missing: 'classes' };
    const add = (c) => `(?<add>t\\.${W}\\(${W}\\()${esc(c)}\\),!1,`;
    const own = [teller, effects].map((x) => one(`${add(x.groups.cls)}null\\)`)), other = one(`${add(plate.groups.cls)}${W}\\)`);
    if (!own[0] || !own[1] || !other) return { matches: 0, missing: 'their tank' };
    // the plate, told its name: <entity>; what it is to the player (<rel>: <ally>() or not), shown or not (<vis>(t, on))
    const conf = one(`var t=this\\.(?<ent>${W})\\(\\),n=function\\(t\\)\\{var n=function\\(n\\)\\{var i,r;return r=n,\\(i=t\\)\\.${W}=r\\.${W},(?<fn>${W})\\(i\\),${W}\\};return n\\.callableName="configureRemoteUserTitle"`);
    const rel = conf && one(`function ${esc(conf.groups.fn)}\\(t\\)\\{if\\(t\\.(?<rel>${W})=function\\(t\\)\\{[^]{0,300}?\\}\\(t\\),${W}\\(t\\)\\)\\{var n=${W}\\(t\\.\\k<rel>\\);(?<vis>${W})\\(t,n\\.equals\\((?<ally>${W})\\(\\)\\)\\)`);
    // its every frame: a spectator's by its distance setting, a player's enemies only within 7000 (<dist>: from the camera)
    const each = rel && one(`=function\\(t,n\\)\\{!function\\(t\\)\\{(?=if\\(${W}\\(${W}\\(t\\)\\.${W}\\)\\)\\{var n,i=(?<dist>${W}\\(t\\)\\.${W}\\(\\)\\.${W}\\.${W}\\(t\\.${W}\\(\\)\\.${W}\\.${W}\\)),r=t\\.${W}\\.${W};${esc(rel.groups.vis)}\\(t,[^;]{0,60}\\}else if\\([^{}]{0,80}\\)\\{var e=\\k<dist>;e>=7e3\\?${esc(rel.groups.vis)}\\(t,!1\\))`);
    if (!each) return { matches: 0, missing: `name plate ${!!conf} ${!!rel}` };
    // the HUD is built again with its parts once the own tank is there (its object kept, "here it is" sent), not for a spectator: <spec>()||<no tank>||<tank's parts>
    const cc = one(`var t="TankCC \\[";return[^;}]*?"local = "\\+this\\.(?<local>${W})\\+`), L = cc ? esc(cc.groups.local) : '';
    const here = cc && one(`(?<=function ${W}\\(t\\)\\{)(?<cc>t\\.${W}\\(\\))\\.${L}(?=&&\\()`);
    const must = cc && one(`(?<=if\\()!(?<cc>this\\.${W}\\(\\))\\.${L}(?=\\)throw)`);
    const watch = one(`(?<=this\\.${W}\\(\\)&&${W}\\.${W}\\(${W}\\(\\),${W}\\),[^{};]{0,200},)this\\.${W}\\(\\)\\|\\|(?=${W}\\(this\\.${W},new ${W}\\(-1,-1\\)\\)\\|\\|)`);
    if (!here || !must || !watch) return { matches: 0, missing: `here ${!!here}, must ${!!must}, watch ${!!watch}` };
    const is = `${find.groups.has}"ReplayTank")`;
    const tank = tell.groups.here.replace(/^new [\w$]+\(|\)$/g, ''); // (t.<the part's tank>())
    const edits = [
      [find.index + find[0].length, 0, `||${find.groups.get}"ReplayTank")`],
      [tell.index + tell[0].length, 0, `t.tkTold||!${is.replace(/^t\./, `${tank}.`)}||(t.tkTold=!0,${tell.groups.hud}(t).${tell.groups.send}(${tell.groups.here})),`],
      // (and its plate too: seen when another player is followed, window.__tkHud.plate decides)
      [other.index, other[0].length, `(${is}&&${other[0]},${is}?(${own[0][0]},${own[1][0]}):${other[0]})`],
      [each.index + each[0].length, 0, `var tkV=window.__tkHud.plate?window.__tkHud.plate(${is.replace(/^t\./, `t.${conf.groups.ent}().`)},null==t.${rel.groups.rel}?null:t.${rel.groups.rel}.equals(${rel.groups.ally}()),${each.groups.dist}):null;if(null!=tkV)return ${rel.groups.vis}(t,tkV);`],
      [here.index, here[0].length, `(${here[0]}||${here.groups.cc}.tkOwn)`],
      [must.index, must[0].length, `${must[0]}&&!${must.groups.cc}.tkOwn`],
      [watch.index, watch[0].length, ''],
    ];
    for (const [at, n, x] of edits.sort((x, y) => y[0] - x[0])) code = code.slice(0, at) + x + code.slice(at + n);
    return { matches: 1, code };
  },
}, {
  /*
   * More of the HUD for the recorder's tank, after replayHud (same place: instead of a name over it). Supplies and overdrive come from the server, so they're in
   * every recording: how many there are, the waiting times, the charge. Their parts are only given to the own tank, so is the one that tells the HUD about the
   * reload bar; that one gets its number from window.__tkHud.reload() (replay-page.js; not recorded: no bar). They can't do anything: no key and no click gets through.
   */
  id: 'replayParts',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    let missing = '';
    const one = (name, re) => { const l = [...code.matchAll(new RegExp(re, 'g'))]; if (l.length !== 1) missing += `${name} ${l.length} `; return l.length === 1 ? l[0] : null; };
    const R = reloadSpot(code);
    if (!R.cls) missing += 'reload ';
    const given = one('given', `t\\.(?<tags>${W}\\.${W})\\("ReplayTank"\\)\\?\\((?<add>t\\.${W}\\((?<kind>${W})\\()${W}\\),!1,null\\),t\\.${W}\\(${W}\\(${W}\\),!1,null\\)(?=\\):)`);
    // the supplies' part: warns below a quarter of the health; it's told the tank's most (t.<max>, from the battle's values by tank: <all>.<MaxHealth>.<of>(t))
    const low = one('low', `>0&&${W}\\.${W}<\\.25\\*t\\.${W}&&!`), most = one('most', `this\\.(${W})=new ${W}\\("MaxHealth"\\)`);
    const sup = low && [...code.slice(Math.max(0, low.index - 30000), low.index).matchAll(new RegExp(`(?<![\\w$.])${W}\\((${W})\\)\\.${W}=function\\(`, 'g'))].pop();
    if (!sup) missing += 'supplies ';
    // (the waiting times are a part of their own, which this one and the overdrive look for)
    const times = [...code.matchAll(new RegExp(`function ${W}\\(t\\)\\{var n=t\\.(${W});if\\(null!=n\\)return n;${W}\\("cooldownComponent"\\)\\}`, 'g'))];
    const cool = times.length === 1 && one('cool', `this\\.${esc(times[0][1])}=this\\.${W}\\(\\)\\.${W}\\(${W}\\((${W})\\)\\)(?=,this\\.${W}=${W}\\(this\\.${W}\\(\\)\\)\\.${W}\\(${W}\\(${W}\\)\\);)`);
    if (!cool) missing += `times ${times.length} `;
    if (missing) return { matches: 0, missing };
    const put = one('put', `=function\\(t\\)\\{return function\\(n\\)\\{return n\\.(?<set>${W})\\(t\\.${W}\\),(?<unit>${W})\\}\\}\\(this\\);${given.groups.add.replace(/[$.(]/g, '\\$&')}${esc(sup[1])}\\),!1,${W}\\)`);
    // who makes the parts of a tank that isn't the own one: <Maker>.<make>=function(t){return new <Parts>(this.<all>.<x>.<of>(t),..)}; <Parts>.<add>=function(t){ .. given
    const parts = [...code.slice(Math.max(0, given.index - 1500), given.index).matchAll(new RegExp(`${W}\\((${W})\\)\\.${W}=function\\(t\\)\\{`, 'g'))].pop();
    const make = parts && one('make', `(?<==function\\(t\\)\\{return )new ${esc(parts[1])}\\((?<all>this\\.${W})\\.${W}\\.(?<of>${W})\\(t\\),[^{}]{1,200}?\\)(?=\\},${W}\\(${esc(parts[1])}\\)\\.)`);
    // the counts go to the own tank once it's there (<Supplies>.<there>=function(tank,own,..){own&&(..)}); the waiting times to the world's "LocalTank"
    const counts = one('counts', `(?<==function\\(t,n,i\\)\\{)n(?=&&\\(this\\.${W}\\(${W}\\(${W}\\),t\\),(?<all>${W})\\(this,t\\)\\)\\},${W}\\(${W}\\)\\.${W}=function\\(t,n,i\\)\\{var r=${W}\\(this\\),e=new ${W}\\(n,i\\);)`);
    const wait = one('wait', `(?<=function ${W}\\(t\\)\\{return )(?<get>${W}\\(t\\)\\.${W}\\(\\)\\.${W}\\()"LocalTank"\\)(?=\\})`);
    // the overdrive: its part is asked for while the tank is put together: <o>=new <Tank>,<own>=<cc>.<local>; .. <o>.<ask>(<part>,..)
    const cc = one('cc', `var t="TankCC \\[";return[^;}]*?"local = "\\+this\\.(${W})\\+`);
    const build = cc && one('build', `(?<=[,\\s])(?<o>${W})=new ${W},${W}=(?<cc>t\\.${W}\\(\\))\\.${esc(cc[1])};`);
    const drive = one('drive', `(?<==function\\(t,n\\)\\{if\\(!this\\.${W}\\(\\)\\.${W}\\)return ${W};var i=[^;{}]{1,120};t\\.${W}\\(${W}\\(\\),i\\),t\\.${W}\\(${W}\\(\\),r\\),)n(?=&&t\\.)`);
    if (missing || !make) return { matches: 0, missing: missing || 'parts' };
    const is = (t) => `${t}.${given.groups.tags}("ReplayTank")`, { add } = given.groups;
    const edits = [
      [given.index + given[0].length, 0, `,${add}${cool[1]}),!1,null),${add}${R.cls}),!1,null),${add}${sup[1]}),!1,(m=>n=>(n.${put.groups.set}(m),${put.groups.unit}))(this.tkMost))`],
      [make.index, make[0].length, `Object.assign(${make[0]},{tkMost:${make.groups.all}.${most[1]}.${make.groups.of}(t)})`],
      [counts.index, 1, `(n||${is('t')})`],
      [wait.index, wait[0].length, `(${wait[0]}||${wait.groups.get}"ReplayTank"))`],
      [build.index + build[0].length, 0, `${build.groups.o}.tkOwn=${build.groups.cc}.tkOwn;`],
      [drive.index, 1, '(n||t.tkOwn)'],
      [R.status[0], R.status[1], `(${is(R.entity)}?window.__tkHud.reload&&{${R.get}:window.__tkHud.reload}:${code.slice(R.status[0], R.status[0] + R.status[1])})`],
    ];
    for (const [at, n, x] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, at) + x + code.slice(at + n);
    return { matches: 1, code };
  },
}, {
  /*
   * The dot in the middle: the part that tells it its size, how much it's seen through and how high it stands is the own tank's only (here it stayed as it's made:
   * tiny, solid, at the lowest place). The recorder's tank gets it; how high it stood (0 - 1) comes from window.__tkHud.dot() instead of the following camera. (dotSpot)
   */
  id: 'replayDot',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    let missing = '';
    const one = (name, re) => { const l = [...code.matchAll(new RegExp(re, 'g'))]; if (l.length !== 1) missing += `${name} ${l.length} `; return l.length === 1 ? l[0] : null; };
    const S = dotSpot(code);
    if (!S.cls) return { matches: S.matches };
    const given = one('given', `t\\.(?<tags>${W}\\.${W})\\("ReplayTank"\\)\\?\\((?=(?<add>t\\.${W}\\(${W}\\())`);
    if (missing) return { matches: 0, missing };
    const edits = [
      [S.at, S.value.length, `(${S.tank}.${given.groups.tags}("ReplayTank")?window.__tkHud.dot():${S.value})`],
      [given.index + given[0].length, 0, `${given.groups.add}${S.cls}),!1,null),`],
    ];
    for (const [at, n, x] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, at) + x + code.slice(at + n);
    return { matches: 1, code };
  },
}, {
  /*
   * Shaft's scope for the recorder's tank: "scope on" / "off" come as for everybody (replay-tape.js SCOPE), but the parts that fade the own tank out, hide the bushes
   * around it, draw the reticle and make the scope's sounds are only given to the one who plays it. Here they are, the game's own: the view (its camera is overwritten
   * by the recorded one), the reticle (where it was: window.__tkHud.aim(), a file without it: in the middle) and the sounds. What they look up and isn't there (the weapon's energy, the mouse, the following camera) is made up. What only the player's own
   * game knows comes from the file: window.__tkScope(0) = it's being opened, (1) = shot through it.
   */
  id: 'replayScope',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/[$.()]/g, '\\$&');
    let missing = '';
    const one = (name, re) => { const l = [...code.matchAll(new RegExp(re, 'g'))]; if (l.length !== 1) missing += `${name} ${l.length} `; return l.length === 1 ? l[0] : null; };
    const tag = one('tag', `function ${W}\\(t\\)\\{return t\\.(${W}\\.${W})\\("LocalTank"\\)\\}`);
    // the reticle's start: this.<aim>=<tank>.<find>(<kind>(<Aim>)),this.<view>=<tank>.<find>(<kind>(<View>)),..("shaft reticle")
    const ret = one('reticle', `${W}\\((?<cls>${W})\\)\\.${W}=function\\(\\)\\{this\\.${W}=(?<aim>(?<tank>this\\.${W}\\(\\))\\.${W}\\((?<kind>${W})\\((?<aimer>${W})\\)\\)),this\\.${W}=\\k<tank>\\.${W}\\(\\k<kind>\\((?<view>${W})\\)\\),[^{}]{1,300}"shaft reticle"\\)`);
    if (missing) return { matches: 0, missing };
    const R = ret.groups, is = (t) => `${t}.${tag[1]}("ReplayTank")`;
    // the view's start: .. <weapon>, <Aim>, <following camera>, <camera>; then "it's being opened"
    const view = one('view', `(?<start>${W}\\(${esc(R.view)}\\)\\.${W}=function\\(\\)\\{)this\\.${W}=${W}\\(this\\.${W}\\(\\)\\),(?:this\\.${W}=${esc(R.tank)}\\.${W}\\(${W}\\(${W}\\)\\),){4}`
      + `this\\.(?<wf>${W})=(?<weapon>${esc(R.tank)}\\.${W}\\(${W}\\(${W}\\)\\)),this\\.${W}=(?<aim>${esc(R.aim)}),this\\.(?<ff>${W})=(?<follow>${esc(R.tank)}\\.${W}\\(${W}\\(${W}\\)\\)),`
      + `this\\.${W}=${esc(R.tank)}\\.${W}\\(${W}\\((?<cam>${W})\\)\\);[^;]{1,10}=${esc(R.tank)},[\\s\\S]{1,700}?"onSniperModeActivation",n\\}\\(this\\);${W}\\.(?<hear>${W})\\(${W}\\((?<Open>${W})\\),`);
    if (!view) return { matches: 0, missing };
    const V = view.groups;
    const shot = one('shot', `return ${W}\\.${W}=!0,${W}\\}\\);${W}\\.${esc(V.hear)}\\(${W}\\((${W})\\),0,!1,${W}\\);(?=var ${W}=${esc(R.tank)},${W}=function\\(t\\)\\{return function\\(n\\)\\{return t\\.${W}\\.equals\\()`);
    const stay = code.slice(ret.index).match(new RegExp(`return t\\.${W}=!0,${W}\\}\\}\\(this\\);${W}\\.${esc(V.hear)}\\(${W}\\((${W})\\),0,!1,${W}\\),this\\.${W}\\(\\)\\.${W}\\(this\\)\\},${W}\\(${esc(R.cls)}\\)`));
    // what's read of the made up ones: the aiming (how: 0 = by the turret's own direction, up / down), the energy, where the following camera would be
    const aim = one('aim', `switch\\((?<get>${W})\\(t\\)\\.(?<how>${W})\\.(?<nr>${W})\\)\\{case 0:r=\\k<get>\\(t\\)\\.(?<up>${W});break`);
    const energy = one('energy', `(?<=e=${W}\\(${W}\\(i\\)\\.)(?<e>${W}),0,(?<cc>${W})\\(i\\)\\.(?<most>${W}),1,0\\),u=i\\.`);
    const follow = one('follow', `(?<="followCamera"\\)\\}\\(t\\)\\.)${W}(?=\\()`);
    // who gives the parts: the reticle's and the view's to the own tank only, with Shaft's values and the inner reticle's picture; here: to every tank with a Shaft
    const gives = one('gives', `${W}=(?<pic>${W}\\(\\)\\.${W}\\(${W}\\(\\)\\)),${W}=\\(n=this,i=${W},function\\(t\\)\\{return t\\.(?<set>${W})\\(n\\.${W},i\\),(?<unit>${W})\\}\\);(?<add>t\\.${W}\\()${esc(R.kind)}\\(${esc(R.cls)}\\),!1,${W}\\)`);
    const setView = one('setView', `return n\\.(${W})\\(t\\.${W}\\),${W}\\}\\}\\(this\\);t\\.${W}\\(${esc(R.kind)}\\(${esc(R.view)}\\),!1,${W}\\)`);
    // (it fades only the tank the game's camera sits on)
    const fade = one('fade', `(?<=function (?<fn>${W})\\(t,n\\)\\{var i;)t\\.${W}\\(\\)\\.${W}(?=&&\\(${W}\\(t\\)\\.${W}\\(\\)\\.${W}\\(n\\),function\\(t\\)\\{var n=t\\.${W};if\\(null!=n\\)return n;${W}\\("weaponSkin"\\))`);
    const S = aimSpot(code);
    if (!S.side) missing += `spot ${S.matches} `;
    // (both reticles' size, right behind their places: <size>=<x>.<of>(n); )
    const size = S.side && new RegExp(`^\\*${W},${W}=(?=${W}\\.${W}\\(n\\);)`).exec(code.slice(S.upAt + S.up.length, S.upAt + S.up.length + 100));
    if (!size) missing += 'size ';
    // where the own bars are: over the tank; in the scope another place is put on top of that one (<part>.<places>.<add>(r.<place>))
    const over = one('over', `(?<=[(,\\s])(?<o>${W})=this,(?<f>${W})=function\\(t\\)\\{[^;]{1,60};return[^;]{1,300}\\},\\k<f>\\.callableName="provideDefaultTitlePosition",(?=\\k<f>\\))`);
    const put = one('put', `(?<=return r=n,\\(i=t\\)\\.${W}\\.${W}\\()r\\.${W}(?=\\),${W}\\(i\\),${W}\\};return n\\.callableName="pushPositionProvider")`);
    // the sounds' start: the turret's motor sound, the aiming; its values
    const snd = one('sounds', `${W}\\((?<cls>${W})\\)\\.${W}=function\\(\\)\\{this\\.${W}=${esc(R.tank)}\\.${W}\\(${W}\\(${W}\\)\\),this\\.${W}=${esc(R.aim)};`);
    const setSnd = snd && one('setSounds', `return n\\.(${W})\\(t\\.${W}\\),${W}\\}\\}\\(this\\);t\\.${W}\\(${esc(R.kind)}\\(${esc(snd.groups.cls)}\\),!1,${W}\\)`);
    const cc = one('cc', `this\\.(${W})=new ${W}\\("ShaftCC"\\)`), sfx = one('sfx', `this\\.(${W})=new ${W}\\("ShaftSfxData"\\)`);
    if (missing || !stay) return { matches: 0, missing: `${missing}${stay ? '' : 'stay'}` };
    const V1 = `this\\.${W}\\.${W}\\.${W}\\(t\\)`;
    const parts = one('parts', `return new (${W})\\(${V1},${V1},this\\.${W}\\.${esc(cc[1])}\\.${W}\\(t\\),this\\.${W}\\.${esc(sfx[1])}\\.${W}\\(t\\)\\)\\},${W}\\(\\1\\)\\.${W}=function\\(t\\)\\{`);
    if (!parts) return { matches: 0, missing };
    const made = one('made', `function ${esc(parts[1])}\\(t,n,i,r\\)\\{[^{}]*?this\\.(${W})=i,this\\.(${W})=r\\}`);
    if (missing) return { matches: 0, missing };
    const G = gives.groups, A = aim.groups, E = energy.groups;
    const noAim = `{${A.how}:{${A.nr}:0},${A.up}:0}`;
    const inView = (name) => view.index + view[0].indexOf(V[name], name === 'follow' ? view[0].indexOf(`this.${V.ff}=`) : name === 'weapon' ? view[0].indexOf(`this.${V.wf}=`) : 0);
    const swap = (name, x) => [inView(name), V[name].length, `(${is(R.tank)}?${x}:${V[name]})`];
    const part = (cls, set) => `${G.add}${R.kind}(${cls}),!1,${set})`;
    const mine = is(R.tank.replace(/^this/, 't')), faded = is(fade[0].replace(/\.[\w$]+$/, ''));
    const edits = [
      [S.at, S.side.length, `(${mine}?window.__tkHud.aim()[0]:${S.side})`],
      [S.upAt, S.up.length, `(${mine}?window.__tkHud.aim()[1]:${S.up})`],
      [snd.index + snd[0].lastIndexOf(R.aim), R.aim.length, `(${is(R.tank)}?{get ${S.moves}(){return window.__tkHud.aim()[2]>.5}}:${R.aim})`],
      [ret.index + ret[0].indexOf(R.aim), R.aim.length, `(${is(R.tank)}?${noAim}:${R.aim})`],
      // (the tank out of the picture: the game leaves them where they were last, from outside they go)
      [over.index + over[0].length, over.groups.f.length, `${over.groups.o}.tkOver=(f=>x=>f(x)||window.__tkHud.away()&&(x[window.__tkVec[0]]=-1e5,!0))(${over.groups.f})`],
      [put.index, put[0].length, `((a,f)=>x=>(window.__tkHud.away()&&a.tkOver||f)(x))(i,${put[0]})`],
      // (from outside, the spectator's view: the tank is there, its bars over it, no reticle; __tkRpFade: as it should be now, after a change of the view)
      [S.upAt + S.up.length + size[0].length, 0, 'window.__tkHud.away()?0:'],
      [fade.index, fade[0].length, `${faded}&&(window.__tkRpFade=(k=>()=>${fade.groups.fn}(t,k))(n),window.__tkHud.away()&&(n=1));(${fade[0]}||${faded})`],
      swap('weapon', `(s=>({get ${E.e}(){var f=window.__tkHud.reload;return(f?f():1)*${E.cc}(s).${E.most}}}))(this)`),
      swap('aim', noAim),
      swap('follow', `{${follow[0]}(){}}`),
      [view.index + V.start.length, 0, `${is(R.tank)}&&(window.__tkScope=(e=>n=>{n?(e.SEND(new ${shot[1]}(1)),e.SEND(new ${stay[1]})):e.SEND(new ${V.Open})})(${R.tank}));`],
      [parts.index + parts[0].length, 0, `if(${is('t')}){var tkC=this.${made[1]},tkS=this.${made[2]};${part(V.cam, 'null')},${part(R.view, `x=>(x.${setView[1]}(tkC),${G.unit})`)},${part(R.cls, `x=>(x.${G.set}(tkC,${G.pic}),${G.unit})`)},${part(snd.groups.cls, `x=>(x.${setSnd[1]}(tkS),${G.unit})`)}}`],
    ];
    // (how an event is sent to a tank: the view says "zooming" itself)
    const send = one('send', `"onStartSniperMode"`) && [...code.slice(view.index, view.index + 2500).matchAll(new RegExp(`,n\\.${W}\\(\\)\\.(${W})\\(${W}\\),n\\.${W}=`, 'g'))];
    if (!send || send.length !== 1) return { matches: 0, missing: `send ${send ? send.length : ''}` };
    for (const [at, n, x] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, at) + x.replaceAll('e.SEND(', `e.${send[0][1]}(`) + code.slice(at + n);
    return { matches: 1, code };
  },
}, {
  /*
   * Sounds without a place are the player's own here: his hits (groups "HitmarkPlayer" / "HitmarkEnemy") and Shaft's scope. From outside (window.__tkHud.away()) they're silent,
   * all the others come from where they are to the spectator's camera anyway (the game listens there). What's said to everybody (flags, kill streaks) stays.
   * How loud one is, every frame: <2D>.<update>=function(t){this.<loud>=this.<gain>*t.<of>(this.<group>())}; 0 = not played, it goes on where it would be.
   */
  id: 'replaySound',
  apply(code) {
    const W = '[\\w$]+';
    const loud = [...code.matchAll(new RegExp(`(?<==function\\(t\\)\\{this\\.${W}=)this\\.${W}\\*t\\.${W}\\((this\\.${W}\\(\\))\\)(?=\\}[,;])`, 'g'))];
    const scope = [...code.matchAll(new RegExp(`(?<==function\\(t\\)\\{this\\.${W}=t,this\\.${W}=)((${W})\\(t\\.${W},(${W})\\(\\),3\\)),(this\\.${W}=)(\\2\\(t\\.${W},\\3\\(\\),3,!0\\))(?=\\})`, 'g'))];
    if (loud.length !== 1 || scope.length !== 1) return { matches: 0, missing: `loud ${loud.length}, scope ${scope.length}` };
    const [l, s] = [loud[0], scope[0]], mine = (x) => `Object.assign(${x},{tkSelf:!0})`;
    const edits = [[l.index, l[0].length, `(window.__tkHud.away()&&(this.tkSelf||/^Hitmark/.test(${l[1]}))?0:${l[0]})`], [s.index, s[0].length, `${mine(s[1])},${s[4]}${mine(s[5])}`]];
    for (const [at, n, x] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, at) + x + code.slice(at + n);
    return { matches: 1, code };
  },
}, {
  /*
   * The game's root component shows a loading picture until the player's own data came (the lobby's, after a login): left out, only its other
   * condition stays. Fields from its state's toString: "State(isUserPropertiesLoaded=" ... graphicsQualityDetectCompleted=.
   */
  id: 'replayNoUser',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const st = [...code.matchAll(new RegExp(`"State\\(isUserPropertiesLoaded="\\+this\\.(${W})\\+[^;}]*?graphicsQualityDetectCompleted="\\+this\\.(${W})\\+`, 'g'))];
    if (st.length !== 1) return { matches: st.length };
    const at = [...code.matchAll(new RegExp(`(?<=if\\(!0!==(${W}\\.${W})\\.${esc(st[0][2])})\\|\\|!\\1\\.${esc(st[0][1])}(?=\\))`, 'g'))];
    if (at.length !== 1) return { matches: at.length };
    return { matches: 1, code: code.slice(0, at[0].index) + code.slice(at[0].index + at[0][0].length) };
  },
}, {
  /*
   * Between two rounds the game goes on only for those who pressed Continue on the results; a replay presses nothing and the next round stayed black. So:
   * - the results' countdown doesn't leave the battle: <t>.<state>.<isContinueBattle>||<t>.<store>().<dispatch>(new <Leave>), gone from its timer (field from
   *   "State(roundRestartTime=")
   * - the new round always goes back to the battle: function(t){return t.<state>.<battle>.<isContinueBattle>&&t.<dispatch>(new <GoTo>(<battle screen>())),..}
   *   without its condition (field from the battle state's toString: isContinueBattle= right before roundRestartTime=)
   */
  id: 'replayStay',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const one = (re) => { const l = [...code.matchAll(new RegExp(re, 'g'))]; return l.length === 1 ? l[0] : null; };
    const st = one(`"State\\(roundRestartTime="\\+this\\.${W}[^;}]*?isContinueBattle="\\+this\\.(${W})\\+`);
    const bs = one(`isContinueBattle="\\+this\\.(${W})\\+", roundRestartTime="\\+`);
    if (!st || !bs) return { matches: 0 };
    const leave = one(`(?<=else )(${W})\\.${W}\\.${esc(st[1])}\\|\\|\\1\\.${W}\\(\\)\\.${W}\\(new ${W}\\),(?=\\1\\.)`);
    const back = one(`(?<=function ${W}\\(t\\)\\{return )t\\.${W}\\.${W}\\.${esc(bs[1])}&&(?=t\\.${W}\\(new ${W}\\(${W}\\(\\)\\)\\),${W}\\})`);
    if (!leave || !back) return { matches: 0 };
    for (const m of [leave, back].sort((x, y) => y.index - x.index)) code = code.slice(0, m.index) + code.slice(m.index + m[0].length);
    return { matches: 1, code };
  },
}, {
  /*
   * A jump in a replay: no drawing at all until its last moment (window.__tkRpSkip(), replay-page.js). The game's draw function (every step of the picture, its
   * errors caught: "broken, never again") already has a way out without a canvas: function(t){if(null==this.<canvas>||!this.<works>)return <void>;try{
   */
  id: 'replayDraw',
  apply(code) {
    const W = '[\\w$]+';
    const l = [...code.matchAll(new RegExp(`(?<==function\\(t\\)\\{if\\(null==this\\.${W}\\|\\|!this\\.${W})(?=\\)return ${W};try\\{var n=0,i=t\\.${W}\\(\\);if\\(n<i\\)do\\{)`, 'g'))];
    if (l.length !== 1) return { matches: l.length };
    return { matches: 1, code: `${code.slice(0, l[0].index)}||window.__tkRpSkip&&window.__tkRpSkip()${code.slice(l[0].index)}` };
  },
}, {
  /*
   * The game's frame limit (its setting) counts the time that went by: nothing new is drawn while a replay stands still, only a few pictures a second in slow
   * motion. window.__tkRpLook() = draw this frame anyway (replay-page.js: the spectator's camera moved while it's paused, slow motion).
   * if(..,this.<left>=i,<less>(this.<left>,<a frame>)<0){this.<last>=t;try{this.<world>.<step>(<time>,<away>)}catch
   */
  id: 'replayLook',
  apply(code) {
    const W = '[\\w$]+';
    const l = [...code.matchAll(new RegExp(`(?<=,this\\.(${W})=i,)(?=${W}\\(this\\.\\1,${W}\\)<0\\)\\{this\\.${W}=t;try\\{this\\.${W}\\.${W}\\(${W},${W}\\)\\}catch)`, 'g'))];
    if (l.length !== 1) return { matches: l.length };
    return { matches: 1, code: `${code.slice(0, l[0].index)}window.__tkRpLook&&window.__tkRpLook()||${code.slice(l[0].index)}` };
  },
}, {
  /*
   * Railgun trails in a replay: the remote effect reads a simulation transform twice.
   * The replay draws the tank at the recorded, interpolated pose (replayTank).
   * A small discrepancy clipped the trail at the ramp before the visible impact.
   * The render loop fills a second array just before the two getters. Use its
   * getter only in this effect. No changes to the hit events or the live client.
   */
  id: 'replayTrail',
  optional: true,
  apply(code) {
    // Identify the two getters by the render loop's output, not their names.
    const pairs = [...code.matchAll(/,this\.([\w$]+)\[[\w$]+\]\)\}while\(u<s\)\},([\w$]+\([\w$]+\))\.([\w$]+)=function\(t\)\{return this\.[\w$]+\[t\]\},\2\.[\w$]+=function\(t,n\)\{[^{}]{1,130}\},\2\.([\w$]+)=function\(t\)\{return this\.\1\[t\]\}/g)];
    if (pairs.length !== 1) return { matches: pairs.length };
    const [, , , sim, draw] = pairs[0];
    const effects = [...code.matchAll(/!function\(t,n,i\)\{var r=([\w$]+\(t\)\.([\w$]+)\(0\)),e=n\.[\w$]+;null!=e\?[^{}]{1,200}\}\(t,n\.[\w$]+,[^{}]{1,60};var i=\1;t\.[\w$]+\(\)\.[\w$]+\([^{}]{1,85},5e4,16,[^{}]{1,240}\}\(s,t\),[\w$]+\}\)\.callableName="onRemoteShot"/g)];
    if (effects.length !== 1) return { matches: effects.length };
    const m = effects[0];
    if (m[2] === draw) return { matches: 1, code };
    if (m[2] !== sim) return { matches: 0 };
    const changed = m[0].replaceAll(m[1], () => m[1].replace('.' + sim + '(', () => '.' + draw + '('));
    return { matches: 1, code: code.slice(0, m.index) + changed + code.slice(m.index + m[0].length) };
  },
}, {
  /*
   * A long jump in a replay: most of the game's work per skipped second were its particles (smoke, dust, sparks, measured): not their steps, every shot's and hit's
   * are born there, and nobody sees them before the last seconds. window.__tkRpFx() (replay-page.js runTo) = none is born in this frame. Where a system takes a
   * particle out of its pool, null = the pool is empty, which both who ask take:
   * <take>=function(t){var n=this.<alive>===this.<pool>.<size>?-1:this.<alive>;return n<0?null:(this.<pool>.<to>(n),this.<alive>=this.<alive>+1|0,this.<pool>.<who>=t,this.<pool>)}
   * The systems themselves go on: what's there dies, an effect that's over ends. optional: without it replays play all the same, jumps as slow as before.
   */
  id: 'replayFx',
  optional: true,
  apply(code) {
    const W = '[\\w$]+';
    const l = [...code.matchAll(new RegExp(`(?<==function\\(t\\)\\{)(?=var n=this\\.(${W})===this\\.(${W})\\.${W}\\?-1:this\\.\\1;return n<0\\?null:\\(this\\.\\2\\.${W}\\(n\\),this\\.\\1=this\\.\\1\\+1\\|0,this\\.\\2\\.${W}=t,this\\.\\2\\)\\})`, 'g'))];
    if (l.length !== 1) return { matches: l.length };
    return { matches: 1, code: `${code.slice(0, l[0].index)}if(window.__tkRpFx&&window.__tkRpFx())return null;${code.slice(l[0].index)}` };
  },
}, {
  /*
   * A tank killed by a critical hit loses its turret (it flies off): the tank's death effects ("onTankKilled": criticalDeathSoundPool) start a timer, and a frame
   * later, once 3 % of it are over, send the tank "blowOff", which switches the turret's skin off; "addToBattle" (the tank is back) switches it on. In a jump
   * both can come in one step: back first, the blow-off after it, and the living tank has no turret and no name for good (his report 2026-12-09). The condition:
   * this.<crit>&&function(t){if(!t.<done>&&<ratio>(t.<left>,t.<whole>)<.97&&..){.. t.<tank>().<send>(<blowOff>),t.<done>=!0;
   * window.__tkRpBlow(whose tank (replayFollow)) -> false: not now (replay-page.js: that tank is alive at the tape's place). window.__tkRpBlowOk = it's there.
   * optional: without it replays play all the same, a jump's far steps end at the tanks' last kills instead (slower).
   */
  id: 'replayBlow',
  optional: true,
  apply(code) {
    const W = '[\\w$]+';
    // (no look-behind: a back reference in one is read before its group)
    const l = [...code.matchAll(new RegExp(`(&&function\\(t\\)\\{if\\()!t\\.(${W})&&${W}\\(t\\.${W},t\\.${W}\\)<\\.97&&[^;{}]*\\)\\{[^]{0,900}?[;}]t\\.(${W})\\(\\)\\.${W}\\(${W}\\),t\\.\\2=!0;`, 'g'))];
    if (l.length !== 1) return { matches: l.length };
    const at = l[0].index + l[0][1].length;
    return { matches: 1, code: `${code.slice(0, at)}(!window.__tkRpBlow||window.__tkRpBlow(t.${l[0][3]}().tkId))&&${code.slice(at)}\n;window.__tkRpBlowOk=1;` };
  },
}, {
  // Both streams and buffered sounds reach one master gain. Keep the game's fades intact.
  id: 'replayVolume',
  optional: true,
  apply(code) {
    if (code.includes('window.__tkRpOutput')) return { matches: 0 };
    const outputs = [...code.matchAll(/this\.([\w$]+)\.connect\((this\.[\w$]+)\.destination\)/g)]
      .filter(([, master, context]) => code.includes(`this.${master}=${context}.createGain()`));
    if (outputs.length !== 1) return { matches: 0 };
    const [match, master, context] = outputs[0];
    return { matches: 1, code: code.replace(match, () => `this.${master}.connect(window.__tkRpOutput(${context}))`) };
  },
}, {
  // The game's carried flag is smaller and translucent for the local tank. A replay has no LocalTank.
  // Use the existing scale and opacity setters, including the game's separate occlusion multiplier.
  id: 'replayFlag',
  optional: true,
  apply(code) {
    if (code.includes('window.__tkRpFlag')) return { matches: 0 };
    const alpha = [...code.matchAll(/function (?<update>[\w$]+)\(t\)\{t\.(?<mesh>[\w$]+)\(\)\.[\w$]+\(t\.[\w$]+\*t\.(?<factor>[\w$]+)\)\}function (?<set>[\w$]+)\(t,n,i\)\{t\.(?<state>[\w$]+)=n,t\.\k<factor>=i\?\.5:1,t\.[\w$]+\(t\.\k<state>,i\),\k<update>\(t\)\}/g)];
    if (alpha.length !== 1) return { matches: 0 };
    const { update, mesh, factor, set, state } = alpha[0].groups;
    const take = [...code.matchAll(/this\.(?<carrier>[\w$]+)=t,this\.(?<local>[\w$]+)=!0,(?<set>[\w$]+)\(this,(?<taken>[\w$]+)\(\),!0\),this\.[\w$]+\(\)/g)]
      .filter(m => m.groups.set === set);
    if (take.length !== 1) return { matches: 0 };
    const { carrier, local, taken } = take[0].groups;
    const draw = [...code.matchAll(/this\.([\w$]+)\(\)\.([\w$]+)\(this\.([\w$]+)\.equals\(([\w$]+)\(\)\)&&this\.([\w$]+)\?\.6:1\)/g)]
      .filter(m => m[1] === mesh && m[3] === state && m[4] === taken && m[5] === local);
    if (draw.length !== 1) return { matches: 0 };
    const at = draw[0].index;
    const render = `var tkSmall=this.${state}.equals(${taken}())&&window.__tkRpFlag(this.${carrier});`
      + `if(this.${factor}!==(tkSmall?.5:1)){this.${factor}=tkSmall?.5:1;${update}(this)}`
      + `this.${mesh}().${draw[0][2]}(tkSmall?.6:1)`;
    return { matches: 1, code: code.slice(0, at) + render + code.slice(at + draw[0][0].length) };
  },
}, {
  /*
   * A bug of the game's battle chat that a jump runs into: the emoji of the chat lines are kept in a hash set, "EmojiDisplayData(texture=, xOffset=, lineIndex=)", whose
   * hash counts the line; with every new chat line each one's lineIndex is raised where it sits in the set. Many lines at once (a jump over minutes of chat with emoji)
   * and the set breaks when it grows: IllegalStateException "This cannot happen with fixed magic multiplier and grow-only hash array. Have object hashCodes changed?",
   * which the game takes as fatal: it starts again, the replay is over ("the game wanted to start again"; his Railgun Master round, 2026-12-11: 3 of 4 runs of 70
   * jumps). The hash without the line (equals still compares it):
   * <proto>(<Cls>).hashCode=function(){var t=<hash>(this.<texture>);return t=<mul>(t,31)+<f>(this.<xOffset>)|0,<mul>(t,31)+this.<lineIndex>|0}
   * optional: without it replays play all the same, with that risk.
   */
  id: 'replayEmoji',
  optional: true,
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const text = [...code.matchAll(new RegExp(`return"EmojiDisplayData\\(texture="\\+${W}\\(this\\.(${W})\\)\\+", xOffset="\\+this\\.(${W})\\+", lineIndex="\\+this\\.(${W})\\+"\\)"`, 'g'))];
    if (text.length !== 1) return { matches: text.length };
    const [, a, b, c] = text[0].map(esc);
    const l = [...code.matchAll(new RegExp(`(\\.hashCode=function\\(\\)\\{var t=${W}\\(this\\.${a}\\);return t=(${W})\\(t,31\\)\\+${W}\\(this\\.${b}\\)\\|0,\\2\\(t,31\\))\\+this\\.${c}(?=\\|0\\})`, 'g'))];
    if (l.length !== 1) return { matches: l.length };
    const at = l[0].index + l[0][1].length;
    return { matches: 1, code: code.slice(0, at) + code.slice(l[0].index + l[0][0].length) };
  },
}, {
  // The active and passive emote handlers wait for the sprite and sound,
  // but the next handler (hide passive) runs immediately. Guard the tank's
  // delayed delivery only. The active emote's chat message stays independent.
  id: 'replayEmote',
  optional: true,
  apply(code) {
    const data = [...code.matchAll(/"EmojiData \[";return[^;]{0,80}"displayDurationMs = "\+this\.([\w$]+)\.toString\(\)/g)];
    if (data.length !== 1) return { matches: data.length, missing: 'emoji duration' };
    const W = '[\\w$]+';
    const pattern = new RegExp(
      '(?<active>(?<load>' + W + ')\\(0,(?<assets>' + W + ')\\(0,n\\),\\(r=' + W + ',e=t,u=n,s=this,function\\(\\)\\{return r\\.' + W + '\\(' + W + '\\(e\\.(?<id>' + W + ')\\(\\),u\\)\\),)' +
      '(?<showA>(?<post>' + W + ')\\(s,e,new ' + W + '\\(s\\.(?<distance>' + W + '),u\\)\\))' +
      '(?<between>,(?<unit>' + W + ')\\}\\)\\)\\},(?<proto>' + W + '\\(' + W + '\\))\\.' + W + '=function\\(t,n\\)\\{if\\(!this\\.[^;]{1,90}\\)return \\k<unit>;var i,r,e;)' +
      '(?<passive>\\k<load>\\(0,\\k<assets>\\(0,n\\),\\(i=this,r=t,e=n,function\\(\\)\\{return )' +
      '(?<showP>\\k<post>\\(i,r,new ' + W + '\\(i\\.\\k<distance>,e\\)\\))' +
      '(?<hide>,\\k<unit>\\}\\)\\)\\},\\k<proto>\\.' + W + '=function\\(t\\)\\{)(?=\\k<post>\\(this,t,' + W + '\\)\\})', 'g');
    const hits = [...code.matchAll(pattern)];
    if (hits.length !== 1) return { matches: hits.length };
    const { active, id, showA, between, passive, showP, hide } = hits[0].groups;
    const hook = 'window.__tkRpEmote';
    const begin = flag => `var tkShow=${hook}&&${hook}(t.${id}(),n.${data[0][1]},${flag});`;
    const check = '(!tkShow||tkShow())&&';
    const replacement = begin('false') + active + check + showA + between + begin('true') + passive + check + showP + hide +
      `${hook}&&${hook}(t.${id}());`;
    const at = hits[0].index;
    return { matches: 1, code: code.slice(0, at) + replacement + code.slice(at + hits[0][0].length) };
  },
}, {
  /*
   * The kill feed (canvas HUD element "ActionLog") was empty after every jump back: its number of lines is 0 until it's laid out the first time, and what it draws
   * first throws away every line above that number. A battle built again runs undrawn to the jump's place: all the kills fed on the way went at the first picture.
   * layout: var <e>=<int>(this.<height>()/35);this.<limit>=Math.min(<e>,7),this.<dirty>=!0
   * draw:   for(...;<t>.<lines>.<size>()><t>.<limit>;)<t>.<lines>.<removeAt>(0)   ->   ...>(<t>.<limit>||7) (not laid out yet: the most it ever shows)
   * optional: without it replays play all the same, the feed begins empty after a jump back.
   */
  id: 'replayFeed',
  optional: true,
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const lay = [...code.matchAll(new RegExp(`var (${W})=${W}\\(this\\.${W}\\(\\)\\/35\\);this\\.(${W})=Math\\.min\\(\\1,7\\),this\\.${W}=!0`, 'g'))];
    if (lay.length !== 1) return { matches: lay.length };
    const lim = esc(lay[0][2]);
    const l = [...code.matchAll(new RegExp(`(;(${W})\\.(${W})\\.${W}\\(\\)>)(?:\\2\\.${lim}|(\\(\\2\\.${lim}\\|\\|7\\)))(?=;\\)\\2\\.\\3\\.${W}\\(0\\))`, 'g'))];
    if (l.length !== 1) return { matches: l.length };
    if (l[0][4]) return { matches: 1, code };
    const at = l[0].index + l[0][1].length;
    return { matches: 1, code: `${code.slice(0, at)}(${l[0][2]}.${lay[0][2]}||7)${code.slice(l[0].index + l[0][0].length)}` };
  },
}, {
  /*
   * The game takes its chances from ONE random generator made at its start (Kotlin's Random.Default, seeded by Math.random()), also how each bush of a map looks: a
   * battle built again (every jump back, every piece of older pictures) had other bushes, and stepping through kept pictures made by different builds showed them
   * change (his report 2026-12-12: "the bushes on maps are sometimes changing what they look like"). The replay page gives the same seed before every build:
   * function <Default>(){var t;<inst>=this,<Random>.call(this),this.<impl>=(<init>(),<make>(t=Math.random()*Math.pow(2,32)|0,t>>31))}
   * -> made with window.__tkRpSeedV if that is a number; window.__tkRpSeed(n) = from n again.
   * optional: without it replays play all the same, the bushes differ after a jump back.
   */
  id: 'replaySeed',
  optional: true,
  apply(code) {
    const W = '[\\w$]+';
    const l = [...code.matchAll(new RegExp(`(function ${W}\\(\\)\\{var t;${W}=this,${W}\\.call\\(this\\),this\\.(${W})=\\((${W})\\(\\),(${W})\\(t=)Math\\.random\\(\\)\\*Math\\.pow\\(2,32\\)\\|0(,t>>31\\)\\))(\\})`, 'g'))];
    if (!l.length && code.split('|0,t>>31)),window.__tkRpSeed=function(o){return function(n){').length === 2) return { matches: 1, code };
    if (l.length !== 1) return { matches: l.length };
    const [all, head, impl, init, make, tail, end] = l[0];
    const seeded = `${head}("number"==typeof window.__tkRpSeedV?window.__tkRpSeedV:Math.random()*Math.pow(2,32))|0${tail},window.__tkRpSeed=function(o){return function(n){${init}(),o.${impl}=${make}(n|0,(n|0)>>31)}}(this)${end}`;
    return { matches: 1, code: code.slice(0, l[0].index) + seeded + code.slice(l[0].index + all.length) };
  },
}, {
  /*
   * A name plate fades in and out in half a second of the game's time: while a replay stands still, one switched on never showed and one switched off stayed (another
   * view while it's paused: the recorder's tank has no name as the spectator, seen 2026-12-10). window.__tkRpStill() (replay-page.js) = it stands: there at once.
   * function <fade>(t,n){if(t.<to>!==t.<now>){t.<now>=<towards>(t.<now>,t.<to>,<by>(n,(<init>(),<half a second>))),t.<plate>.<alpha>(t.<now>);
   * optional: without it replays play all the same, the plates fade as before.
   */
  id: 'replayPlate',
  optional: true,
  apply(code) {
    const W = '[\\w$]+';
    // (no look-behind: a back reference in one is read before its group)
    const l = [...code.matchAll(new RegExp(`(function ${W}\\(t,n\\)\\{if\\(t\\.(${W})!==t\\.(${W})\\)\\{t\\.\\3=${W}\\(t\\.\\3,t\\.\\2,)${W}\\(n,\\(${W}\\(\\),${W}\\)\\)\\),t\\.${W}\\.${W}\\(t\\.\\3\\);`, 'g'))];
    if (l.length !== 1) return { matches: l.length };
    const at = l[0].index + l[0][1].length;
    return { matches: 1, code: `${code.slice(0, at)}window.__tkRpStill&&window.__tkRpStill()?1:${code.slice(at)}` };
  },
}, {
  /*
   * The radar of whoever is watched (his wish 2026-12-10: another player's "centered on them", the spectator's own). The game's radar knows only the own tank: its middle
   * is where that one is, every other tank within reach gets a mark. Two parts:
   * - the marks: every frame for every tank but the own one (<own>: the world's "LocalTank", patch replayHud: the recorder's) .. <mark>(this,s); in it, how far from the
   *   middle (s = the own tank's place or nothing) and, for a new mark, where it stands to it (o): function <mark>(t,n){var i=..;if(null==i)return ..;var r=i,e=t.<own>,u=..,s=null==u?<zero>:u,
   *   var u=t.<own>,s=null==u?null:..(..,u).<at>,o=null==s?<zero>:s;return e.<to>(o,n,i),e}
   * - the picture: every frame, each mark where it is to the middle: var r=<own tank>(this.<world>()),e=null==r?null:..(new ..,r).<at>,u=null==e?<far>:e,s=this.<marks>,..
   * window.__tkHud.radarAt(the game's middle[, tank, own tank]) -> another (replay-page.js: the followed player's tank, the spectator's camera; the same: as the game does).
   * Every tank is asked about, the own one too: the one in the middle is told a middle out of reach, so the game takes its mark away itself (a tank only left out kept
   * its mark where it was last). Keep the same team relation as the HP bars in every view. Legacy Team Colors already handles both.
   * window.__tkRpRadar tells the player it can recenter the radar. Without this optional patch it stays in the recorder's view.
   */
  id: 'replayRadar',
  optional: true,
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    let missing = '';
    const one = (name, re) => { const l = [...code.matchAll(new RegExp(re, 'g'))]; if (l.length !== 1) missing += `${name} ${l.length} `; return l.length === 1 ? l[0] : null; };
    // (the minifier's locals "o" / "_" as any names: they swapped places with the update of 2026-12-18)
    const each = one('each', `=function\\(t,n\\)\\{var i=${W}\\(this\\)\\.${W}\\.${W}\\(\\),r=0,e=i\\.${W}\\(\\);if\\(r<e\\)do\\{var u=r;r=r\\+1\\|0;var s=i\\.${W}\\(u\\);(?<skip>${W}\\(s,this\\.(?<own>${W})\\))\\|\\|(?<mark>${W})\\(this,s\\)\\}while\\(r<e\\)\\}`);
    if (!each) return { matches: 0, missing };
    const { own, mark } = each.groups, O = esc(own);
    const mid = one('middle', `(?<=function ${esc(mark)}\\(t,n\\)\\{var i=${W}\\(${W}\\(t\\),n\\);if\\(null==i\\)return ${W};var r=i,e=t\\.${O},u=null==e\\?null:${W}\\(${W}\\(\\)\\.${W},e\\)\\.${W},s=)null==u\\?${W}\\(\\)\\.${W}:u(?=,)`);
    const born = one('new mark', `(?<=var u=t\\.${O},s=null==u\\?null:${W}\\(${W}\\(\\)\\.${W},u\\)\\.${W},(?<v>${W})=)null==s\\?${W}\\(\\)\\.${W}:s(?=;return e\\.${W}\\(\\k<v>,n,i\\),e\\})`);
    const pic = one('picture', `(?<=;var r=${W}\\(this\\.${W}\\(\\)\\),e=null==r\\?null:${W}\\(new ${W},r\\)\\.${W},u=)null==e\\?${W}\\(\\)\\.${W}:e(?=,s=this\\.${W},(?<i>${W})=0,(?<n>${W})=s\\.${W}\\(\\);if\\(\\k<i><\\k<n>\\)do\\{var a=\\k<i>;\\k<i>=\\k<i>\\+1\\|0,${W}\\(this,s\\.${W}\\(a\\),u\\)\\}while\\(\\k<i><\\k<n>\\)\\})`);
    if (missing) return { matches: 0, missing };
    const at = (m, x) => [m.index, m[0].length, `(window.__tkHud.radarAt?window.__tkHud.radarAt(${m[0]}${x}):${m[0]})`];
    const skip = each.index + each[0].indexOf(each.groups.skip);
    const edits = [[skip, each.groups.skip.length, `(window.__tkHud.radarAt?!1:${each.groups.skip})`], at(mid, `,n,t.${own}`), at(born, ''), at(pic, '')];
    for (const [i, n, x] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, i) + x + code.slice(i + n);
    return { matches: 1, code: `${code}\n;window.__tkRpRadar=1;` };
  },
}, {
  /*
   * Team chat is the recorder's team's: not seen from an enemy's eyes nor by the spectator (his wish 2026-12-10). window.__tkHud.teamLine() -> false: not shown
   * (replay-page.js). Two ways:
   * A (since 2026-12-12, his words: "if you spectate someone of the enemy team, you can't see your own team chat": the lines that were up BEFORE he went to the
   *   enemy stayed until they faded, for good with "Shown for: always"). The chat on the battle's picture is a canvas the lines are drawn into as they come, so one
   *   can't be taken out again; but the element can be made anew: its layout ends in <rebuild>(this), which empties it and asks the chat for its last lines again
   *   ("onChatRebuild"). So the team line is left out where the ELEMENT takes it ("onTeamMessage": the chat itself keeps it), and window.__tkRpChat() = that
   *   rebuild, called by the page when he goes to where team lines aren't seen and one was drawn:
   *     return function(t,n){ -> if(...teamLine...)return; <- t.<at>=t.<x>().<now>();var i=new <TeamLine>(n.<a>,n.<b>);<el>(t).<add>(i)}(t,n),<Unit>};return n.callableName="onTeamMessage"
   *     this.<rows>=<clamp>(<int>(this.<h>()/23),1,8);break;default:<x>()}<rebuild>(this)} -> the element emptied, made anew without asking, the lines asked for once
   *   for all elements (the comment at the edit below; this also ends "the chat lines twice" after a resize / another view)
   * B (before, and when A no longer fits): the battle chat's way in for a team line (the class "BattleChatTeamMessage(" for the chat box, a line for the battle's
   *   own chat history) =function(t,n,i,r){this.<store>.<send>(new <Add>(new <Team>(t,n,i,r))),<toHud>(this,<line>(n,i))}: left out entirely; lines already up stay.
   * optional: without it, team lines are there in every view.
   */
  id: 'replayTeamChat',
  optional: true,
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const GUARD = 'if(window.__tkHud.teamLine&&!window.__tkHud.teamLine())return;';
    if (code.includes(GUARD)) return { matches: 0 };
    // A
    const take = [...code.matchAll(new RegExp(`(return function\\(t,n\\)\\{)t\\.${W}=t\\.${W}\\(\\)\\.${W}\\(\\);var i=new ${W}\\(n\\.${W},n\\.${W}\\);${W}\\(t\\)\\.${W}\\(i\\)\\}\\(t,n\\),${W}\\};return n\\.callableName="onTeamMessage"`, 'g'))];
    const lay = [...code.matchAll(new RegExp(`(this\\.${W}=${W}\\(${W}\\(this\\.${W}\\(\\)\\/23\\),1,8\\);break;default:${W}\\(\\)\\})(${W})\\(this\\)\\}`, 'g'))];
    // (the rebuild itself: function <rebuild>(t){...its lines' buffers anew, empty...,t.<ask>(t.<rows>)}: <ask> = the "onChatRebuild" it was made with)
    const fn = lay.length === 1 ? [...code.matchAll(new RegExp(`function ${esc(lay[0][2])}\\(t\\)\\{[^{}]*?(?:\\{[^{}]*\\}[^{}]*?)*,t\\.(${W})\\(t\\.(${W})\\)\\}`, 'g'))] : [];
    if (take.length === 1 && lay.length === 1 && fn.length === 1 && code.split('callableName="onChatRebuild"').length === 2) {
      /*
       * A battle has TWO such elements, drawn at the same place, and each of them gets every line. As the game does it, an element made anew asks for the lines
       * by itself: the other one, not made anew, gets them a second time ("the chat lines twice" after a window resize / another view, open since 2026-12-10), and
       * with both made anew every line comes twice to both. So here an element is made anew WITHOUT asking, and right after (a microtask) window.__tkRpChat does
       * it for all of them at once: every element anew (empty), the newest one asks, the lines come once to each. The page calls the same when team lines must
       * go, and empties window.__tkRpChats when the battle is built again. (Emptying them line by line, the element's "onPopLineMessage", was tried first: an
       * element holds more lines than it shows, the rest came back with the next line.)
       */
      const E = lay[0][2], ASK = fn[0][1], ROWS = fn[0][2];
      const quiet = `function(o){var c=o.${ASK};o.${ASK}=function(){};try{${E}(o)}finally{o.${ASK}=c}}`;
      const all = `(window.__tkRpChats=window.__tkRpChats||[]).indexOf(this)<0&&window.__tkRpChats.push(this);window.__tkRpChats.length>6&&window.__tkRpChats.splice(0,window.__tkRpChats.length-6);`
        + `window.__tkRpChat=function(){var a=window.__tkRpChats||[],k,o,q=${quiet};window.__tkRpChatDue=0;for(k=0;k<a.length;k++)try{q(a[k])}catch(e){}if(a.length)try{o=a[a.length-1],o.${ASK}(o.${ROWS})}catch(e){}};`
        + `(${quiet})(this);window.__tkRpChatDue||(window.__tkRpChatDue=1,Promise.resolve().then(function(){window.__tkRpChatDue&&window.__tkRpChat()}))}`;
      const edits = [[take[0].index + take[0][1].length, 0, GUARD], [lay[0].index + lay[0][1].length, lay[0][0].length - lay[0][1].length, all]];
      for (const [i, n, x] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, i) + x + code.slice(i + n);
      return { matches: 1, code };
    }
    // B
    const cls = classOf(code, 'BattleChatTeamMessage(');
    const key = cls && [...code.matchAll(new RegExp(`\\.\\$_\\$\\.(${W})=${esc(cls)}[,;}]`, 'g'))];
    if (!key || key.length !== 1) return { matches: 0, missing: `class ${!!cls}` };
    const l = [...code.matchAll(new RegExp(`(?<==function\\(t,n,i,r\\)\\{)(?=this\\.${W}\\.${W}\\(new ${W}\\(new (${W})\\(t,n,i,r\\)\\)\\),${W}\\(this,${W}\\(n,i\\)\\)\\})`, 'g'))]
      .filter((m) => new RegExp(`[,\\s]${esc(m[1])}=${W}\\.\\$_\\$\\.${esc(key[0][1])}[,;]`).test(code));
    if (l.length !== 1) return { matches: l.length };
    return { matches: 1, code: `${code.slice(0, l[0].index)}${GUARD}${code.slice(l[0].index)}` };
  },
}, {
  /*
   * Going back in a replay = the same battle again in the running game (replay-page.js again()): its connection ends, the game takes the battle down, then a new
   * one opens and is set up as usual. For that (window.__tkRpAgain):
   * - when the battle goes the game leaves it (its picture goes, the next battle gets a new one), but not for the lobby: that waits for the lobby's data under a
   *   loading picture. From the results as well: there the game itself doesn't leave (they stay on the screen), and the next battle would go on in the old
   *   picture, whose WebGL context is gone: a white screen. Where the battlefield is unloaded: var n=<current screen>;!(!<in a battle>||n instanceof <X>||<same>(n,<Y>()))&&!<same>(n,<Z>())&&(<leave>,<to the lobby>
   * - the HUD looks for the own tank by an id that's still the last battle's, before the tank is there: the id only counts once it was set again (window.__tkRpTank).
   *   <same>(this.<id>,new <Long>(-1,-1))||..<object>(this.<id>), set by one function(t){this.<id>=t,..
   */
  id: 'replayAgain',
  apply(code) {
    const W = '[\\w$]+', esc = (s) => s.replace(/\$/g, '\\$');
    const one = (re) => { const l = [...code.matchAll(new RegExp(re, 'g'))]; return l.length === 1 ? l[0] : null; };
    const asks = one(`${W}\\(this\\.(?<id>${W}),new ${W}\\(-1,-1\\)\\)\\|\\|(?=${W}\\(\\)\\.${W}\\(\\)\\.${W}\\(\\)\\.${W}\\(this\\.\\k<id>\\)\\.)`);
    const set = asks && one(`(?<==function\\(t\\)\\{)this\\.${esc(asks.groups.id)}=t(?=,)`);
    const lobby = one(`(?<from>var n=${W}\\(this\\)\\.${W}\\(\\)\\.${W}\\.${W}\\.${W};)!\\(!${W}\\(this\\)\\.${W}\\.${W}\\.${W}\\(\\)\\|\\|n instanceof ${W}\\|\\|${W}\\(n,${W}\\(\\)\\)\\)&&!${W}\\(n,${W}\\(\\)\\)(?<then>&&\\(${W}\\(this\\)\\.${W}\\(${W}\\(\\)\\),)(?=this\\.${W}\\(\\)\\.${W}\\|\\|this\\.${W}\\(\\)\\.${W}\\?\\()`);
    if (!asks || !set || !lobby) return { matches: 0, missing: `asks ${!!asks}, set ${!!set}, lobby ${!!lobby}` };
    const end = lobby.index + lobby[0].length;
    const edits = [[asks.index + asks[0].length, '!window.__tkRpTank||'], [set.index, 'window.__tkRpTank=1,'],
      [lobby.index + lobby.groups.from.length, '(window.__tkRpAgain||'], [end - lobby.groups.then.length, ')'], [end, 'window.__tkRpAgain?0:']];
    for (const [at, x] of edits.sort((p, q) => q[0] - p[0])) code = code.slice(0, at) + x + code.slice(at);
    return { matches: 1, code };
  },
}];

/**
 * The game's script for the replay window -> { code, failed: [ids], slow: [ids], hud } (one failed: it can't play replays; slow: optional ones that didn't fit, it
 * plays without them). With the client's own patches, so the HUD is the player's (hud: true); if the replay's don't fit on top of them: without (the game's HUD).
 * Never in it: the recorder's.
 */
function replayScript(original) {
  const build = (skip, isolate = false) => {
    const r = applyPatches(original, skip), failed = [], slow = [], why = {};
    let code = r.code;
    const cam = r.report.find((x) => x.id === 'endCamera');
    if (!cam || !cam.ok) {
      try {
        const c = ALL_PATCHES().find((x) => x.id === 'endCamera').apply(code);
        if (c && c.code) code = c.code; else failed.push('endCamera');
      } catch (e) { failed.push('endCamera'); why.endCamera = String(e.message); }
    }
    for (const p of REPLAY_PATCHES) {
      let x;
      try { x = p.apply(code); } catch (err) { x = { missing: `threw ${err && err.message}` }; }
      if (isolate && x && x.code && p.optional && !compiles(x.code)) x = { missing: 'invalid script after patch' };
      if (x && x.code) code = x.code; else { (p.optional ? slow : failed).push(p.id); if (x && x.missing) why[p.id] = String(x.missing); }
    }
    if (!compiles(code)) {
      // Only pay for individual syntax checks on a broken build. Keep the HUD and every
      // independent optional patch when just one rewrite produced invalid JavaScript.
      if (!isolate && compiles(original)) return build(skip, true);
      failed.push('script');
    }
    return { code, failed, slow, why, hud: !skip.includes('all') };
  };
  const full = build(['replayRec', 'recTank', 'recWho', 'recReload', 'recAim', 'recDot', 'lobbyFps']);
  return full.failed.length ? build(['all']) : full;
}

/** Every patch left out (TK_SKIP_PATCHES=all): the original code, each reported as skipped. */
function applyPatchesOff(code) {
  const report = [];
  for (const list of [PATCHES, VISIBILITY_PATCHES, FRIEND_MENU_PATCHES, SCORE_PATCHES]) for (const p of list) report.push({ id: p.id, label: p.label, ok: false, matches: 0, skipped: true });
  return { code, report };
}

const ALL_PATCHES = () => [...PATCHES, ...VISIBILITY_PATCHES, ...FRIEND_MENU_PATCHES, ...SCORE_PATCHES];
module.exports = { applyPatches, replayScript, pageNames, checkNames, componentProps, PATCHES, findCore, toDialect, CORE, ALL_PATCHES, REPLAY_PATCHES };
