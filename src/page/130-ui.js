// ======================================================= 7. UI: menu + editor

const SNAP = 10;        // px distance at which elements snap to the center lines
const MIN_SCALE = 0.3;
const MAX_SCALE = 4;
const BOOKMARK_NOTICE_MS = 1800;

const UI_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: system-ui, "Segoe UI", sans-serif; }
  .panel {
    --accent: #2ea8ff; --accent2: #1c7fd0; --line: rgba(140, 200, 240, .12); --muted: #86a6b9; --text: #dcebf4;
    position: fixed; top: 64px; left: 50%; transform: translateX(-50%);
    width: min(474px, 100vw - 16px); max-height: calc(100vh - 16px); display: flex; flex-direction: column;
    pointer-events: auto; color: var(--text); font-size: 13px; line-height: 1.35;
    background: linear-gradient(180deg, rgba(20, 38, 54, .94), rgba(9, 19, 29, .96));
    backdrop-filter: blur(14px) saturate(140%);
    border: 1px solid rgba(120, 190, 240, .2); border-radius: 14px;
    box-shadow: 0 18px 50px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.06);
    overflow: hidden; animation: pop .14s ease-out;
  }
  .panel.again { animation: none; }
  @keyframes pop { from { opacity: 0; translate: 0 -6px; } to { opacity: 1; translate: 0 0; } }
  .panel.dragging { box-shadow: 0 24px 60px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,255,255,.06); }

  /* header = drag handle */
  .panel h1 {
    margin: 0; padding: 12px 14px 12px 10px; display: flex; align-items: center; gap: 8px;
    font-size: 15px; font-weight: 700; color: #fff; letter-spacing: .01em;
    cursor: grab; user-select: none; border-bottom: 1px solid var(--line);
    background: linear-gradient(180deg, rgba(255,255,255,.05), rgba(255,255,255,0));
  }
  .panel.dragging h1 { cursor: grabbing; }
  .panel h1 .grip { color: #5f8299; font-size: 17px; line-height: 1; padding: 0 2px; transition: color .15s; }
  .panel h1:hover .grip { color: #a9cbe0; }
  .panel h1 .logo {
    display: grid; place-items: center; width: 24px; height: 24px; border-radius: 7px;
    background: linear-gradient(135deg, var(--accent), #6a5cff); box-shadow: 0 2px 10px rgba(46,168,255,.35);
  }
  .panel h1 .logo svg { width: 14px; height: 14px; stroke: #fff; fill: none; stroke-width: 2.2; }
  .panel h1 .ver { font-size: 11px; font-weight: 600; color: #8fb6cc; background: rgba(255,255,255,.06); padding: 2px 7px; border-radius: 99px; }
  .panel h1 .spacer { flex: 1; }
  .panel h1 .name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .panel h1 .back { margin-left: -4px; }
  .panel h1 .back svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }

  /* overview: one tile per page */
  .tile { display: flex; align-items: center; justify-content: flex-start; gap: 12px; width: 100%; margin: 0 0 10px; padding: 12px; text-align: left;
    border-radius: 11px; background: rgba(255,255,255,.035); border: 1px solid var(--line); box-shadow: none; }
  .tile:hover { background: rgba(46,168,255,.10); border-color: rgba(46,168,255,.35); }
  .tile .tico { flex: none; display: grid; place-items: center; width: 36px; height: 36px; border-radius: 9px; background: rgba(46,168,255,.14); }
  .tile .tico svg { width: 19px; height: 19px; stroke: var(--accent); stroke-width: 2; }
  .tile .tt { flex: 1; min-width: 0; }
  .tile .tt b { display: block; font-size: 13.5px; color: #fff; font-weight: 650; }
  .tile .tt small { display: block; color: var(--muted); font-size: 11.5px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tile .tarrow svg { width: 16px; height: 16px; stroke: #8fb2c6; stroke-width: 2.4; }
  .page-home .body { padding-bottom: 12px; } /* (as much as above the tiles) */
  /* (no footer: the body keeps the panel's bottom spacing itself) */
  .panel.nofoot .body { padding-bottom: 14px; }
  /* the home page: a grid of areas, two per row */
  .tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; } /* (minmax 0: a long summary can't widen its column) */
  .tiles .tile { margin: 0; padding: 10px 8px 10px 10px; gap: 9px; }
  .tiles .tile .tico { width: 30px; height: 30px; border-radius: 8px; }
  .tiles .tile .tico svg { width: 16px; height: 16px; }
  .tiles .tile .tt b { font-size: 12.5px; line-height: 1.2; overflow-wrap: anywhere; } /* (long titles wrap: "Players & accounts" was cut) */
  .tiles .tile .tt small { font-size: 11px; }
  .tiles .tile .tarrow svg { width: 13px; height: 13px; }
  .tile.warn .tt small { color: #ffcf70; }
  /* (the home page's search, 0.2.22) */
  [hidden] { display: none !important; }
  .msearch { display: flex; align-items: center; gap: 8px; height: 34px; margin: 0 0 10px; padding: 0 5px 0 10px; box-sizing: border-box; cursor: text;
    border-radius: 9px; background: rgba(0,0,0,.25); border: 1px solid var(--line); transition: border-color .12s; }
  .msearch:focus-within { border-color: rgba(46,168,255,.6); }
  .page-home > .msearch { flex: none; margin: 12px 14px 0; }
  .page-home > .body > .quicknav:first-child { margin-top: 0; }
  .msearch svg { flex: none; width: 15px; height: 15px; stroke: #8fb2c6; stroke-width: 2.2; fill: none; }
  .msearch input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: #fff; font: inherit; font-size: 12.5px; }
  .msearch input::placeholder { color: var(--muted); }
  .msclear { flex: none; border: 0; background: transparent; color: var(--muted); font: inherit; font-size: 16px; line-height: 1; padding: 3px 6px; border-radius: 5px; cursor: pointer; }
  .msclear:hover { color: #fff; background: rgba(255,255,255,.08); }
  .found > .sec:first-child { margin-top: 0; }
  .msnone { padding: 18px 4px; text-align: center; color: var(--muted); font-size: 12px; }
  .areacard { margin-top: 0; }
  .areanote { padding: 10px 12px; color: var(--muted); font-size: 11.5px; line-height: 1.45; border-top: 1px solid var(--line); }
  .areanote:first-child { border-top: 0; }
  .panel:not(.page-home):not(.page-hud) .sec:first-child, .page-home .tile:first-child { margin-top: 0; }
  kbd { font: 600 10.5px system-ui, sans-serif; color: #a9c6d8; background: rgba(255,255,255,.06); border: 1px solid rgba(160,210,240,.2); border-bottom-width: 2px; border-radius: 5px; padding: 1px 6px; }
  .x { flex: none; width: 26px; height: 26px; padding: 0; display: grid; place-items: center; border-radius: 7px; background: transparent; border: 0; color: #8fb2c6; font-size: 17px; cursor: pointer; }
  .x:hover { background: rgba(255,255,255,.08); color: #fff; }

  /* (bottom as much as the sides, 0.2.17, his find: it was 4 px over the footer; a last child's own bottom margin doesn't add to it) */
  .body { padding: 12px 14px 14px; overflow-y: auto; scrollbar-width: thin; scrollbar-color: #2b4a5e transparent; }
  .body > :last-child { margin-bottom: 0; }

  /* master switch card */
  .master {
    display: flex; align-items: center; gap: 12px; padding: 11px 12px; border-radius: 11px; cursor: pointer; user-select: none;
    background: rgba(255,255,255,.035); border: 1px solid var(--line);
  }
  .master.on { background: linear-gradient(135deg, rgba(46,168,255,.16), rgba(106,92,255,.08)); border-color: rgba(46,168,255,.35); }
  .master .t { flex: 1; }
  .master .t b { display: block; font-size: 13.5px; color: #fff; font-weight: 650; }
  .master .t small { color: var(--muted); font-size: 11.5px; }
  .master .t small.lock { display: block; margin-top: 3px; font-size: 10.5px; opacity: .8; }
  .pwrap { margin-bottom: 4px; }
  .switch { appearance: none; width: 40px; height: 23px; margin: 0; border-radius: 12px; background: #34495a; position: relative; cursor: pointer; transition: background .18s; flex: none; }
  .switch::after { content: ''; position: absolute; left: 3px; top: 3px; width: 17px; height: 17px; border-radius: 50%; background: #dfeaf1; transition: left .18s; box-shadow: 0 1px 3px rgba(0,0,0,.4); }
  .switch:checked { background: var(--accent); }
  .switch:checked::after { left: 20px; background: #fff; }

  .segs { position: relative; display: flex; margin: 10px 0 4px; padding: 3px; border-radius: 10px; background: rgba(0,0,0,.28); border: 1px solid var(--line); }
  .segs .pill { position: absolute; top: 3px; bottom: 3px; left: 3px; width: calc(50% - 3px); border-radius: 7px; background: linear-gradient(180deg, #2a9cf0, #1a78c4); box-shadow: 0 2px 8px rgba(30,140,220,.35); transition: transform .18s ease; }
  .segs.right .pill { transform: translateX(100%); }
  .segs .seg { position: relative; flex: 1; border: 0; background: transparent; padding: 6px; font-weight: 650; color: #9fbdd0; border-radius: 7px; }
  .segs .seg:hover { background: transparent; color: #fff; }
  .segs .seg.active { color: #fff; }
  .hint2 { font-size: 11.5px; color: var(--muted); margin: 4px 2px 0; }

  /* sections (click the title to fold) */
  .sec { margin-top: 12px; }
  .panel h2 { cursor: pointer; user-select: none; padding: 3px 4px; margin: 0 -2px 4px; border-radius: 6px; transition: background .12s; }
  .panel h2:hover { background: rgba(255,255,255,.05); }
  .panel h2 .spacer { flex: 1; }
  .secchev { display: grid; place-items: center; color: #8fb2c6; }
  .secchev svg { width: 14px; height: 14px; stroke: currentColor !important; fill: none; stroke-width: 2.4; transition: transform .18s; }
  .sec.collapsed .secchev svg { transform: rotate(-90deg); }
  .seckids { display: grid; grid-template-rows: 1fr; transition: grid-template-rows .18s ease; }
  .sec.collapsed .seckids { grid-template-rows: 0fr; }
  .seckids > div { overflow: hidden; }
  .sec.off .panel h2, .sec.off h2 { pointer-events: auto; }

  /* presets */
  .presets { margin: 10px 0 4px; }
  .pbar { display: flex; gap: 6px; }
  .ppick { flex: 1; justify-content: flex-start; gap: 8px; padding: 7px 10px; min-width: 0; background: rgba(0,0,0,.28); border: 1px solid var(--line); }
  .ppick:hover, .ppick.open { background: rgba(255,255,255,.07); border-color: rgba(46,168,255,.45); }
  .ppick .pname { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #fff; }
  .pcaret { display: grid; place-items: center; color: #8fb2c6; }
  .ppick.open .pcaret svg { transform: rotate(180deg); }
  .pcaret svg { transition: transform .18s; }
  .pbadge { flex: none; font-size: 10px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; padding: 2px 6px; border-radius: 99px; }
  .pbadge.normal { color: #b9e4ff; background: rgba(46,168,255,.16); }
  .pbadge.centered { color: #d8ccff; background: rgba(140,110,255,.2); }
  .picon { flex: none; width: 34px; padding: 0; background: rgba(0,0,0,.28); border: 1px solid var(--line); }
  .picon.disabled { opacity: .35; cursor: default; }
  .presets { position: relative; }
  .plist { position: absolute; z-index: 20; top: 40px; left: 0; right: 0; padding: 4px; border-radius: 10px;
    background: linear-gradient(180deg, rgba(22, 42, 60, .99), rgba(12, 24, 36, .99)); border: 1px solid rgba(46,168,255,.35);
    box-shadow: 0 14px 34px rgba(0,0,0,.6); display: flex; flex-direction: column; gap: 2px; max-height: 240px; overflow-y: auto;
    opacity: 0; translate: 0 -4px; pointer-events: none; visibility: hidden; transition: opacity .12s, translate .12s, visibility 0s .12s; }
  .plist.open { opacity: 1; translate: 0 0; pointer-events: auto; visibility: visible; transition: opacity .12s, translate .12s; }
  .pitem { justify-content: flex-start; gap: 8px; padding: 7px 9px; border: 0; background: transparent; font-weight: 600; }
  .pitem .pname { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pitem:hover { background: rgba(255,255,255,.07); }
  .pitem.active { background: rgba(46,168,255,.16); color: #fff; }
  .pwheel { flex: none; display: grid; place-items: center; width: 24px; height: 24px; margin: -3px -4px -3px 0; border-radius: 6px; color: rgba(255,255,255,.28); }
  .pwheel svg { width: 15px; height: 15px; stroke: currentColor; stroke-width: 2; fill: none; }
  .pwheel:hover { color: rgba(255,255,255,.75); background: rgba(255,255,255,.08); }
  .pwheel.on { color: #76ff33; }
  .phint { margin: 6px 2px 0; font-size: 11px; color: var(--muted); line-height: 1.35; }
  /* (0.2.5: solid fills: the current HUD's segment was see-through and the wheel washed out over the battle) */
  .tk-wheel { position: fixed; inset: 0; z-index: 2000004; pointer-events: auto; cursor: default; background: rgba(0,0,0,.5);
    font-family: RubikRegular, system-ui, sans-serif; color: #fff; animation: tkWheelIn .12s ease-out; }
  @keyframes tkWheelIn { from { opacity: 0; transform: scale(.96); } }
  .tk-wheel .ring { position: absolute; left: 50%; top: 50%; width: 380px; height: 380px; translate: -50% -50%; overflow: visible;
    filter: drop-shadow(0 6px 22px rgba(0,0,0,.7)); }
  .tk-wheel .ring path { fill: rgb(12,30,42); stroke: rgba(191,213,255,.35); stroke-width: 1.5; transition: fill .08s; }
  .tk-wheel .ring path.cur { fill: rgb(22,64,98); stroke: rgb(46,168,255); }
  .tk-wheel .ring path.hov { fill: rgb(52,112,24); stroke: #76ff33; stroke-width: 3; }
  .tk-wheel .lab { position: absolute; translate: -50% -50%; display: flex; flex-direction: column; align-items: center; gap: 5px; max-width: 120px;
    text-align: center; pointer-events: none; text-shadow: 0 1px 3px rgba(0,0,0,.9); }
  .tk-wheel .lab b { font-size: 15px; font-weight: 700; max-width: 120px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tk-wheel .lab.cur b { color: #a9dcff; }
  .tk-wheel .lab.hov b { color: #fff; }
  .tk-wheel .centre { position: absolute; left: 50%; top: 50%; translate: -50% -50%; width: 126px; height: 126px; border-radius: 50%; display: flex;
    flex-direction: column; align-items: center; justify-content: center; gap: 3px; text-align: center; pointer-events: none;
    background: rgb(8,20,28); border: 1.5px solid rgba(191,213,255,.35); }
  .tk-wheel .centre small { font-size: 10px; letter-spacing: .08em; text-transform: uppercase; color: rgba(191,213,255,.85); }
  .tk-wheel .centre b { font-size: 15px; max-width: 110px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tk-wheel .centre i { font-style: normal; font-size: 10px; color: rgba(191,213,255,.6); margin-top: 2px; }
  .pform { margin-top: 6px; padding: 10px; border-radius: 10px; background: rgba(0,0,0,.3); border: 1px solid rgba(46,168,255,.3); display: flex; flex-direction: column; gap: 8px; }
  .pform.float { position: absolute; z-index: 20; top: 40px; left: 0; right: 0; margin: 0;
    background: linear-gradient(180deg, rgba(22, 42, 60, .99), rgba(12, 24, 36, .99)); border-color: rgba(46,168,255,.4);
    box-shadow: 0 14px 34px rgba(0,0,0,.6); }
  .pform.enter { animation: pfin .12s ease-out; }
  @keyframes pfin { from { opacity: 0; translate: 0 -4px; } to { opacity: 1; translate: 0 0; } }
  .picon.active { background: rgba(46,168,255,.18); border-color: rgba(46,168,255,.5); color: #fff; }
  .pformtitle { font-weight: 700; color: #fff; }
  .pformlabel { font-size: 11px; color: var(--muted); margin-bottom: -4px; }
  .pinput { width: 100%; padding: 7px 9px; border-radius: 7px; border: 1px solid rgba(150,205,240,.3); background: rgba(0,0,0,.35); color: #fff; font: 600 13px system-ui, "Segoe UI", sans-serif; outline: none; }
  .pinput:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(46,168,255,.2); }
  .pformbtns { display: flex; gap: 6px; justify-content: flex-end; }
  button.small { flex: none; padding: 5px 12px; font-size: 12px; }
  .minisegs.wide { display: flex; }
  .minisegs.wide .miniseg { flex: 1; }
  .minisegs.grid2 { display: grid; grid-template-columns: 1fr 1fr; }
  .pcode { display: flex; flex-direction: column; gap: 6px; }
  .pcode.hidden { display: none; }
  .prow { display: flex; gap: 6px; align-items: center; }
  .prow .pinput { flex: 1; min-width: 0; }
  .pinput.code { font: 500 11.5px ui-monospace, Consolas, monospace; color: #bfe3ff; }
  .pstatus { font-size: 11.5px; color: var(--muted); min-height: 0; }
  .pstatus:empty { display: none; }
  .pstatus.ok { color: #7ee2a8; }
  .pstatus.bad { color: #ff8f8f; }
  .sec.off > h2 { opacity: .45; }
  .sec.off .card > :not(.always) { opacity: .45; pointer-events: none; }
  .panel h2 { display: flex; align-items: center; gap: 7px; margin: 0 2px 6px; font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: #8fb2c6; }
  .panel h2 svg { width: 14px; height: 14px; stroke: var(--accent); fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
  .card { border-radius: 11px; background: rgba(255,255,255,.03); border: 1px solid var(--line); overflow: hidden; }
  .row { display: flex; align-items: center; gap: 10px; min-height: 34px; padding: 6px 10px; cursor: pointer; user-select: none; transition: background .12s; }
  .row + .row, .row + .group, .group + .row { border-top: 1px solid rgba(140,200,240,.07); }
  .card > .row[data-result-option="sync"] { border-top-color: rgba(140,200,240,.28); }
  .card > .row[data-result-option]:not([data-result-option="sync"]) { padding-left: 32px; }
  .card > .row[data-result-option].off { display: none; }
  .review .row[data-result-option].off .lbl::after { content: ' · Linked to Tab'; }
  .row:hover { background: rgba(255,255,255,.045); }
  .row .lbl { flex: 1; min-width: 0; }
  .quicknav { display:flex; flex-wrap:wrap; gap:5px; margin:9px 0; align-items:center }
  .quicknav button, .quicknav select, .review button.restore { color:#c7e4f6; background:#1b3444; border:1px solid #335164; border-radius:6px; padding:6px 8px; font:inherit; font-size:12px; cursor:pointer }
  .quicknav button { flex:auto }
  .quicknav button:hover,.review button.restore:hover { background:#295575 }
  .row:has(> .qstar) { position:relative; padding-right:40px }
  button.qstar { position:absolute; right:6px; top:50%; translate:0 -50%; width:26px; height:26px; flex:none; padding:0; border:0; background:none; cursor:pointer; font:17px/1 "Segoe UI Symbol",sans-serif; color:#88a2b6 }
  .row.stack > .qstar { top:5px; translate:none }
  .quicknav select { min-width:0; max-width:100% }
  @media(max-width:440px) {
    .row.choice:has(.minisegs), .row.slider { flex-wrap:wrap; row-gap:6px }
    .row.choice:has(.minisegs) .lbl,.row.slider .lbl { flex-basis:100% }
    .minisegs { flex-wrap:wrap }
  }
  button.qstar:hover,button.qstar[aria-pressed=true] { color:#ffd06a }
  .review { margin-bottom:9px; background:#ffffff06; border-radius:8px }
  .review .quicknav { color:var(--muted); font-size:12px; padding:0 10px 8px; margin:0 }
  .review button.restore { margin-left:auto; flex:none }
  .panel.page-preview { width:min(660px,100vw - 16px) }
  .hudsample { position:relative; overflow:hidden; background:radial-gradient(ellipse,#274353,#0b1926); border-radius:9px; margin:10px 0; container-type:inline-size }
  .hudsample::before { content:""; position:absolute; inset:0; background:linear-gradient(#abc4 1px,transparent 1px) 0 50% / 100% 100% no-repeat, linear-gradient(90deg,#abc4 1px,transparent 1px) 50% 0 / 100% 100% no-repeat; background-size:100% 1px,1px 100% }
  .hudsample .part { position:absolute; display:grid; place-items:center; translate:-50% -50%; white-space:nowrap; border-radius:4px; background:#091723b0; font-size:clamp(7px,1.5cqw,12px); color:#e7f2fe; border:1px solid #d6efff33 }
  .hudsample .part[data-id=radar] { border-radius:50%; background:radial-gradient(circle,#9cefff18 45%,#e0faff77 46%,#101d3066 49%); color:white }
  .hudsample .part[data-id=score] { background:linear-gradient(90deg,#09547a,#121e2d 45%,#121e2d 55%,#7b373d) }
  .hudsample .part[data-id=playerInfo] { border-bottom:3px solid #90e651 }
  .hudsample .part:hover,.hudsample .part:focus { outline:2px solid #72caff; z-index:1 }
  .hudreadout { color:#bcd3de; font-size:12px; min-height:2.6em; margin:6px 0 }
  .fontsample { padding:12px; background:#081520; overflow-wrap:anywhere; font-synthesis:none }
  .fontsample small,.fitem small { font:12px system-ui; color:#a2bdcd }
  .fitem small { float:right }
  .row .lbl small { color: var(--muted); font-size: 11.5px; margin-left: 5px; }
  .row .lbl small.tk-path { display: block; margin: 2px 0 0; word-break: break-all; user-select: text; }
  .row .lbl small.tk-lost { display: block; margin: 2px 0 0; color: #ff8873; }
  .row .tag { font-size: 10.5px; font-weight: 600; color: #ffcf70; background: rgba(255,207,112,.1); padding: 1px 7px; border-radius: 99px; white-space: nowrap; }
  .row.off, .row.na { opacity: .45; cursor: default; }
  .row.na > :not(.lbl) { pointer-events: none; }

  /* checkbox */
  .row input[type=checkbox] {
    appearance: none; flex: none; width: 18px; height: 18px; margin: 0; border-radius: 5px; cursor: pointer;
    border: 1.5px solid #4a6c82; background: rgba(0,0,0,.2); display: grid; place-items: center; transition: background .12s, border-color .12s;
  }
  .row:hover input[type=checkbox] { border-color: #6f97b0; }
  .row input[type=checkbox]:checked, .row input[type=checkbox]:indeterminate { background: var(--accent); border-color: var(--accent); }
  .row input[type=checkbox]::after { content: ''; width: 10px; height: 10px; background: #fff; transform: scale(0); transition: transform .1s; }
  .row input[type=checkbox]:checked::after { transform: scale(1); clip-path: polygon(14% 52%, 0 66%, 38% 100%, 100% 22%, 86% 8%, 38% 72%); }
  .row input[type=checkbox]:indeterminate::after { transform: scale(1); height: 2px; border-radius: 1px; clip-path: none; }
  .row input:disabled { cursor: default; }

  /* small segmented choice */
  .row.choice { cursor: default; }
  .row.slider { cursor: default; }
  .group.kids-off .kids .row, .row.dep-off { opacity: .4; pointer-events: none; }
  .msecs-box { margin-left: auto; display: inline-flex; align-items: center; gap: 8px; }
  .msecs { width: 110px; accent-color: var(--accent); cursor: pointer; }
  .msecs-val { min-width: 34px; text-align: right; font-size: 12px; color: var(--text); font-variant-numeric: tabular-nums; }
  .minisegs { display: inline-flex; padding: 2px; gap: 2px; border-radius: 7px; background: rgba(0,0,0,.28); border: 1px solid var(--line); }
  .minisegs .miniseg { flex: none; padding: 3px 9px; font-size: 11.5px; border: 0; border-radius: 5px; background: transparent; color: #9fbdd0; box-shadow: none; }
  .minisegs .miniseg:hover { background: rgba(255,255,255,.08); color: #fff; }
  .minisegs .miniseg.active { background: linear-gradient(180deg, #2a9cf0, #1a78c4); color: #fff; }
  .row.stack { flex-wrap: wrap; row-gap: 6px; }
  .bgrow { flex-wrap: wrap; row-gap: 8px; }
  .bgpart { flex: 0 0 100%; }
  .bgpart[hidden] { display: none; }
  .bgview { display: block; width: 100%; border-radius: 8px; box-shadow: 0 0 0 1px var(--line); cursor: grab; touch-action: none; }
  .bgview:active { cursor: grabbing; }
  .bgbar { display: flex; align-items: center; gap: 8px; padding: 7px 0 2px; }
  .bgbar small { color: var(--muted); font-size: 11.5px; }
  .lreset { display: inline-grid; place-items: center; width: 20px; height: 20px; margin: -3px 0 -3px 6px; padding: 0; border: 0;
    border-radius: 50%; background: transparent; color: #8fb2c6; cursor: pointer; vertical-align: middle; box-shadow: none; }
  .lreset svg { width: 13px; height: 13px; stroke: currentColor; stroke-width: 2.4; fill: none; stroke-linecap: round; stroke-linejoin: round; }
  .lreset:hover { color: #fff; background: rgba(255,255,255,.1); }
  .lreset.off { visibility: hidden; }
  .fontrow .fontbtn { margin-left: auto; display: inline-flex; align-items: center; justify-content: space-between; gap: 10px; width: 190px; height: 31px; min-width: 0;
    padding: 5px 10px; border-radius: 7px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #fff;
    font-size: 14px; cursor: pointer; box-shadow: none; }
  .fontrow .fontbtn:hover { border-color: rgba(46,168,255,.5); }
  .fontrow .fontbtn .fname { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .fontrow .fontbtn::after { content: ''; flex: none; border: 5px solid transparent; border-top-color: #8fb2c6; margin-top: 5px; transition: transform .12s; }
  .fontrow.fopen .fontbtn::after { transform: rotate(180deg); margin-top: -5px; }
  .hudpop {
    position: fixed; inset: auto; margin: 0; padding: 8px; pointer-events: auto; cursor: default;
    max-width: calc(100vw - 16px); overflow: auto; overscroll-behavior: contain;
    color: #dcebf4; font-size: 13px; white-space: normal; border: 1px solid #335268; border-radius: 11px;
    background: linear-gradient(160deg, #172f40, #0b1b27); box-shadow: 0 8px 26px #0008;
  }
  .fontpop { width: 360px; }
  .fontpop:popover-open { display: flex; flex-direction: column; }
  .fontpop .msearch { margin: 0 0 6px; flex: none; }
  .flist { max-height: 260px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: #426780 transparent; padding: 4px; border-radius: 8px; background: rgba(0,0,0,.22); border: 1px solid rgba(255,255,255,.08); }
  .fitem { padding: 6px 10px; border-radius: 6px; font-size: 16px; color: #e6eef4; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .fitem.hl { background: rgba(255,255,255,.08); }
  .fitem.active { background: linear-gradient(180deg, #2a9cf0, #1a78c4); color: #fff; }
  .fnone { padding: 8px 10px; color: var(--muted); font-size: 12.5px; }
  .swatches { margin-left: auto; display: inline-flex; align-items: center; gap: 5px; }
  .swatch { position: relative; flex: none; width: 18px; height: 18px; padding: 0; border-radius: 50%; border: 2px solid rgba(255,255,255,.14); box-shadow: none; cursor: pointer; }
  .swatch.active { border-color: #fff; box-shadow: 0 0 0 2px rgba(46,168,255,.55); }
  .swatch.own { display: grid; place-items: center; overflow: hidden; background: conic-gradient(#ff6b6b, #ffd166, #7ee2a8, #4cc3ff, #b18cff, #ff6b6b); }
  .swatch.own input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; border: 0; padding: 0; }

  /* collapsible group */
  .group .row.head .count { font-size: 11px; color: var(--muted); }
  .chev { flex: none; width: 24px; height: 24px; margin: -4px -4px -4px 0; padding: 0; border: 0; border-radius: 6px; background: transparent; color: #8fb2c6; cursor: pointer; display: grid; place-items: center; }
  .chev:hover { background: rgba(255,255,255,.08); color: #fff; }
  .chev svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; transition: transform .18s; }
  .group.open .chev svg { transform: rotate(90deg); }
  .kids { display: grid; grid-template-rows: 0fr; transition: grid-template-rows .18s ease; background: rgba(0,0,0,.14); }
  .group.open .kids { grid-template-rows: 1fr; }
  .kids > div { overflow: hidden; }
  .kids .row { padding-left: 38px; border-top: 1px solid rgba(140,200,240,.06); }

  /* footer */
  .foot { padding: 12px 14px 12px; border-top: 1px solid var(--line); background: rgba(0,0,0,.16); }
  .buttons { display: flex; gap: 8px; }
  .tipwrap { position: relative; display: flex; min-width: 0; }
  .tile:disabled, .tile:disabled:hover { background: rgba(255,255,255,.035); border-color: var(--line); }
  .tipwrap[data-tip]:hover::after { content: attr(data-tip); position: absolute; left: 50%; bottom: calc(100% + 8px); translate: -50% 0; white-space: nowrap; padding: 6px 9px; border-radius: 5px;
    font: normal 11.5px/1.35 RubikRegular, sans-serif; color: #fff; background: #0a1a24; border: 1px solid rgba(191,213,255,.3); box-shadow: 0 4px 12px rgba(0,0,0,.5); pointer-events: none; z-index: 5; }
  button {
    flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    padding: 8px 10px; font: 650 13px system-ui, "Segoe UI", sans-serif; color: #e9f4fa; cursor: pointer;
    background: rgba(255,255,255,.06); border: 1px solid rgba(150,205,240,.18); border-radius: 8px; transition: background .12s, border-color .12s;
  }
  button:hover { background: rgba(255,255,255,.11); }
  button.primary { background: linear-gradient(180deg, #2a9cf0, #1a78c4); border-color: #3aa8f5; box-shadow: 0 3px 12px rgba(30,140,220,.3); }
  button.primary:hover { background: linear-gradient(180deg, #38a8f7, #1f86d6); }
  button.danger { color: #ffb4b4; border-color: rgba(255,120,120,.3); background: rgba(255,90,90,.07); }
  button.danger:hover { background: rgba(255,90,90,.16); }
  button.danger.armed { color: #fff; background: #b93a44; border-color: #e05561; }
  button svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
  button:disabled { opacity: .4; cursor: default; }
  .status { display: flex; align-items: center; gap: 7px; margin-top: 10px; font-size: 11.5px; color: var(--muted); }
  .status::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #3ddc84; box-shadow: 0 0 8px rgba(61,220,132,.7); flex: none; }
  .foot > .status:first-child { margin-top: 0; } /* (its gap is for buttons above it) */
  .status.warn { color: #ffcf70; align-items: flex-start; }
  .status.warn::before { background: #ffb020; box-shadow: 0 0 8px rgba(255,176,32,.6); margin-top: 4px; }
  .fb .send { font: inherit; font-size: 11.5px; font-weight: 600; color: #fff; cursor: pointer; padding: 5px 10px; border-radius: 6px;
    background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.22); }
  .fb { display: flex; flex-direction: column; gap: 10px; }
  .fb .kinds { display: flex; gap: 6px; }
  .fb .kinds button { flex: 1; font: inherit; font-size: 12.5px; font-weight: 600; color: var(--muted); cursor: pointer; padding: 7px; border-radius: 7px;
    background: rgba(255,255,255,.04); border: 1px solid rgba(255,255,255,.14); }
  .fb .kinds button.on { color: #fff; background: rgba(46,168,255,.18); border-color: rgba(46,168,255,.6); }
  .fb textarea, .fb input[type=text] { font: inherit; font-size: 12.5px; color: #fff; background: rgba(0,0,0,.28); border: 1px solid rgba(255,255,255,.18);
    border-radius: 7px; padding: 8px 9px; outline: none; box-sizing: border-box; width: 100%; }
  .fb textarea { min-height: 110px; resize: vertical; line-height: 1.4; }
  .fb textarea:focus, .fb input[type=text]:focus { border-color: rgba(46,168,255,.7); }
  .fb .count { align-self: flex-end; margin-top: -6px; font-size: 10.5px; color: var(--muted); }
  .fb label.tick { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; cursor: pointer; }
  .fb label.tick small { display: block; color: var(--muted); font-size: 10.5px; margin-top: 2px; }
  .fb .logs { flex: none; align-self: flex-start; font-size: 11.5px; font-weight: 600; padding: 5px 10px; }
  .fb .sendrow { display: flex; align-items: center; gap: 10px; }
  .fb .send { padding: 7px 16px; font-size: 12.5px; background: rgba(118,255,51,.16); border-color: rgba(118,255,51,.6); }
  .fb .send:hover { background: rgba(118,255,51,.28); }
  .fb .send:disabled { opacity: .45; cursor: default; }
  .fb .wait { position: relative; flex: none; width: 26px; height: 26px; display: grid; place-items: center; }
  .fb .wait svg { position: absolute; inset: 0; width: 100%; height: 100%; transform: rotate(-90deg); }
  .fb .wait .trk { fill: none; stroke: rgba(255,255,255,.14); stroke-width: 2.4; }
  .fb .wait .arc { fill: none; stroke: #ffcf70; stroke-width: 2.4; stroke-linecap: round; stroke-dasharray: 100; transition: stroke-dashoffset .25s linear; }
  .fb .wait b { position: relative; font-size: 10px; font-weight: 700; color: #ffcf70; font-variant-numeric: tabular-nums; }
  .fbbtn { display: flex; align-items: center; gap: 10px; width: 100%; margin-top: 30px; padding: 10px 12px; box-sizing: border-box; cursor: pointer;
    font: inherit; color: #fff; text-align: left; border-radius: 10px; border: 1px solid rgba(118,255,51,.32);
    background: linear-gradient(90deg, rgba(118,255,51,.10), rgba(46,168,255,.07)); transition: border-color .12s, background .12s; }
  .fbbtn:hover { border-color: rgba(118,255,51,.65); background: linear-gradient(90deg, rgba(118,255,51,.17), rgba(46,168,255,.11)); }
  .fbbtn svg { flex: none; width: 18px; height: 18px; stroke: #76ff33; stroke-width: 2; fill: none; }
  .fbbtn span { font-size: 12.5px; font-weight: 650; }
  .fbbtn small { margin-left: auto; font-size: 11px; color: var(--muted); }
  .fb .drop { display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 58px; padding: 8px; box-sizing: border-box; border-radius: 8px;
    border: 1.5px dashed rgba(255,255,255,.2); color: var(--muted); font-size: 11.5px; text-align: center; cursor: pointer; outline: none;
    transition: border-color .12s, background .12s; }
  .fb .drop:hover { border-color: rgba(255,255,255,.35); }
  .fb .drop:focus { border-style: solid; border-color: rgba(46,168,255,.75); background: rgba(46,168,255,.08); color: #fff; }
  .fb .drop.over { border-color: #76ff33; background: rgba(118,255,51,.08); color: #fff; }
  .fb .drop .thumb { flex: none; border-radius: 5px; box-shadow: 0 2px 8px rgba(0,0,0,.5); }
  .fb .drop .rm { flex: 1; font: inherit; font-size: 11.5px; color: #fff; cursor: pointer; padding: 5px 9px; border-radius: 6px; background: rgba(255,255,255,.08); border: 1px solid rgba(255,255,255,.2); }
  .fb .drop .rm:hover { background: rgba(255,102,102,.18); border-color: rgba(255,102,102,.6); }
  .fb .drop .rm.exp { flex: none; display: grid; place-items: center; width: 30px; padding: 5px 0; }
  .fb .drop .rm.exp:hover { background: rgba(46,168,255,.2); border-color: rgba(46,168,255,.7); }
  .fb .drop .rm.exp svg { width: 14px; height: 14px; stroke: currentColor; stroke-width: 2.2; fill: none; stroke-linecap: round; stroke-linejoin: round; }
  .fbprev { position: fixed; z-index: 30; padding: 6px; border-radius: 10px; pointer-events: auto; cursor: zoom-out; background: rgba(8,22,32,.97);
    border: 1px solid rgba(191,213,255,.25); box-shadow: 0 10px 34px rgba(0,0,0,.6); animation: tkWheelIn .12s ease-out; }
  .fbprev canvas { display: block; border-radius: 6px; }
  .fb .sendrow { position: relative; }
  .fbtip { position: absolute; left: 0; bottom: calc(100% + 8px); max-width: 100%; padding: 6px 10px; border-radius: 7px; font-size: 11.5px; font-weight: 600;
    color: #fff; background: rgb(14,32,44); border: 1px solid rgba(255,255,255,.2); box-shadow: 0 4px 14px rgba(0,0,0,.5); cursor: pointer;
    opacity: 0; translate: 0 4px; pointer-events: none; transition: opacity .15s, translate .15s; white-space: nowrap; }
  .fbtip.on { opacity: 1; translate: 0 0; pointer-events: auto; }
  .fbtip.warn { color: #ffcf70; border-color: rgba(255,207,112,.45); }
  .fbtip.ok { color: #76ff33; border-color: rgba(118,255,51,.45); }
  .fb .send.waiting { opacity: .55; }
  .upd { display: flex; align-items: center; gap: 10px; margin-top: 8px; font-size: 11.5px; color: var(--muted); }
  .upd .ut { flex: 1; min-width: 0; }
  .upd .ut.new { color: #fff; }
  .upd .ut.warn { color: #ffcf70; }
  /* (the i after "updates paused": what it means, on hover; looks like the "Downloading assets" notice's i, 0.2.17) */
  .upd .ut.hasinf { display: flex; align-items: center; gap: 6px; }
  .upd .inf { position: relative; flex: none; display: grid; place-items: center; width: 15px; height: 15px; border-radius: 50%; box-sizing: border-box;
    border: 1px solid rgba(191,213,255,.45); color: rgba(191,213,255,.85); font: italic 700 10px/1 Georgia, serif; cursor: default; }
  .upd .inf:hover { color: #fff; border-color: #fff; background: rgba(255,255,255,.08); }
  .upd .inf::after { content: attr(data-tip); position: absolute; left: 50%; bottom: calc(100% + 8px); translate: -50% 3px; width: max-content; max-width: 250px;
    white-space: normal; padding: 6px 9px; border-radius: 5px; font: normal 11.5px/1.35 RubikRegular, sans-serif; color: #fff; text-align: left; background: #0a1a24;
    border: 1px solid rgba(191,213,255,.3); box-shadow: 0 4px 12px rgba(0,0,0,.5); opacity: 0; pointer-events: none; transition: opacity .12s ease, translate .12s ease; z-index: 5; }
  .upd .inf:hover::after, .upd .inf.show::after { opacity: 1; translate: -50% 0; }
  .upd .inf.show { color: #fff; border-color: #fff; background: rgba(255,255,255,.08); }
  /* (greyed but clickable: a click shows the i's text; no hover look, his wish) */
  .upd button.off, .upd button.off:hover { opacity: .45; cursor: default; background: rgba(46,168,255,.16); }
  .upd button { flex: none; font: inherit; font-size: 11.5px; font-weight: 600; color: #fff; cursor: pointer; padding: 5px 10px; border-radius: 6px;
    background: rgba(46,168,255,.16); border: 1px solid rgba(46,168,255,.45); }
  .upd button:hover { background: rgba(46,168,255,.28); }
  .upd button:disabled { opacity: .45; cursor: default; }
  .upd button.rf { width: 24px; height: 24px; padding: 4px; display: grid; place-items: center; color: rgba(255,255,255,.7); background: transparent; border-color: transparent; }
  .upd button.rf:hover { color: #fff; background: rgba(255,255,255,.08); }
  .upd button.rf:disabled { opacity: 1; }
  .upd button.rf svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
  .upd button.rf.spin svg { animation: tkRfSpin 1s linear infinite; }
  @keyframes tkRfSpin { to { transform: rotate(360deg); } }
  .upd .bar { height: 3px; border-radius: 2px; background: rgba(255,255,255,.12); margin-top: 4px; overflow: hidden; }
  .upd .bar i { display: block; height: 100%; background: var(--accent); }

  .copylayer { position: fixed; inset: 0; pointer-events: none; z-index: 1999999; }
  /* (0.2.14, his wish: three buttons side by side: Leave (icon, as wide as the time), Back to the battle (the join buttons'
     green), the AFK time) */
  /* (0.2.18, his wish: lower (12 px from the bottom), less tall (36 px), a grip showing it can be dragged) */
  .tk-blbar { position: fixed; left: 50%; bottom: 12px; transform: translateX(-50%); z-index: 2000002; display: flex; align-items: stretch; gap: 8px;
    white-space: nowrap; pointer-events: none; }
  .tk-blbar > * { pointer-events: auto; box-shadow: 0 6px 20px rgba(0,0,0,.45); }
  .tk-back { display: flex; align-items: center; gap: 8px; height: 36px; box-sizing: border-box; padding: 0 18px 0 14px; border-radius: 8px; cursor: pointer;
    border: 1px solid rgba(118,255,51,.45); background: rgba(24, 48, 20, .95); color: rgb(118,255,51);
    font: 700 13px/1 'RubikRegular', 'Rubik', 'Segoe UI', sans-serif; letter-spacing: .03em;
    text-transform: uppercase; white-space: nowrap; transition: background .12s, color .12s, border-color .12s; }
  .tk-back:hover { background: rgba(36, 72, 28, .97); border-color: rgba(118,255,51,.75); }
  .tk-back.tk-leave { justify-content: center; min-width: 36px; padding: 0; border-color: rgba(255,255,255,.16); background: rgba(12, 20, 30, .92);
    color: rgba(255,140,140,.95); }
  .tk-back.tk-leave:hover { background: rgba(60, 20, 22, .95); border-color: rgba(255,90,90,.55); color: rgb(255,170,170); }
  .tk-afk { display: flex; align-items: center; height: 36px; box-sizing: border-box; padding: 0 12px; border-radius: 8px;
    border: 1px solid rgba(255,255,255,.16); background: rgba(12, 20, 30, .92); color: rgba(255,255,255,.7);
    font: 500 14px/1 'RubikRegular', 'Rubik', 'Segoe UI', sans-serif; }
  .tk-blgrip { display: flex; align-items: center; justify-content: center; width: 22px; height: 36px; box-sizing: border-box; border-radius: 8px; cursor: grab;
    border: 1px solid rgba(255,255,255,.12); background: rgba(12, 20, 30, .92); color: #5f8299; transition: color .15s, border-color .15s; }
  .tk-blgrip:hover { color: #a9cbe0; border-color: rgba(255,255,255,.24); }
  .tk-blgrip svg { width: 10px; height: 16px; fill: currentColor; }
  .tk-blbar.dragging, .tk-blbar.dragging * { cursor: grabbing !important; }
  .tk-afk b { color: #fff; font-weight: 700; font-variant-numeric: tabular-nums; transition: color .2s; }
  .tk-afk.urgent b { color: #ff2a2a; }
  .tk-bltoast { position: fixed; left: 50%; top: 16%; transform: translate(-50%, -4px); z-index: 2000003; pointer-events: none; color: #fff;
    padding: 12px 22px; border-radius: 10px; background: rgba(12, 20, 30, .88); box-shadow: 0 6px 20px rgba(0,0,0,.45);
    font: 500 17px/1.2 'RubikRegular', 'Rubik', 'Segoe UI', sans-serif; opacity: 0; transition: opacity .15s, transform .15s; }
  .tk-bltoast.on { opacity: 1; transform: translate(-50%, 0); }
  .tk-bookmark { position: fixed; right: 24px; bottom: 32px; z-index: 2000003; pointer-events: none;
    display: flex; align-items: center; gap: 5px; padding: 12px 16px; border-radius: 10px;
    color: #f2f5fb; background: rgba(14, 16, 22, .94); border: 1px solid rgba(180,161,255,.32);
    box-shadow: 0 5px 16px rgba(0,0,0,.4); font: 500 15px/1.2 'RubikMedium', 'Rubik', 'Segoe UI', sans-serif;
    animation: tk-bookmark-in ${BOOKMARK_NOTICE_MS}ms ease both; }
  .tk-bookmark::before { content: ''; margin-right: 5px; width: 12px; height: 16px; background: #b4a1ff;
    clip-path: polygon(0 0,100% 0,100% 100%,50% 75%,0 100%); }
  .tk-bookmark b { color: #cabbff; font-variant-numeric: tabular-nums; }
  @keyframes tk-bookmark-in { 0%, 100% { opacity: 0; transform: translateY(5px); } 6%, 89% { opacity: 1; transform: none; } }
  .tk-back svg { flex: none; width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
  .copylayer .copy {
    position: fixed; pointer-events: auto; flex: none; width: 20px; height: 20px; padding: 0; display: grid; place-items: center;
    border-radius: 5px; border: 1px solid transparent; background: transparent; color: #a9c3d4; box-shadow: none;
    opacity: .45; transition: opacity .12s, background .12s, color .12s, border-color .12s;
  }
  .copylayer .copy svg { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 2.1; stroke-linecap: round; stroke-linejoin: round; }
  /* pointer over the message: a bit clearer; over the button: a real button */
  .copylayer .copy.near { opacity: .85; background: rgba(255,255,255,.06); border-color: rgba(150,205,240,.22); color: #dcebf4; }
  .copylayer .copy:hover { opacity: 1; background: #1a78c4; border-color: rgba(120,200,255,.6); color: #fff; }
  .copylayer .copy.done { opacity: 1; background: #1f9d55; border-color: #3ddc84; color: #fff; }
  .copylayer .copymenu { position: fixed; pointer-events: auto; min-width: 8em; padding: 4px; border-radius: 8px; background: rgba(12, 14, 16, .98);
    border: 1px solid rgba(255, 255, 255, .12); box-shadow: 0 10px 28px rgba(0, 0, 0, .6); font: 14px RubikRegular, sans-serif; color: #fff; }
  .copylayer .copymenu div { padding: 6px 12px; border-radius: 5px; cursor: pointer; white-space: nowrap; }
  .copylayer .copymenu div:hover { background: rgba(255, 255, 255, .08); }
  .edit { position: fixed; inset: 0; pointer-events: auto; background: rgba(0, 14, 24, .22); cursor: default; }
  .toolbar {
    position: fixed; top: 76px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 12px;
    padding: 8px 10px 8px 14px; color: #d9e8f1; font-size: 13px; white-space: nowrap;
    background: rgba(7, 19, 28, .95); border: 1px solid #24465b; border-radius: 8px; box-shadow: 0 6px 24px rgba(0,0,0,.5);
  }
  .toolbar { cursor: grab; user-select: none; flex-wrap: wrap; max-width: calc(100vw - 40px); gap: 6px; justify-content: center; width: max-content; }
  .toolbar .layoutxy { display: inline-flex; gap: 5px; flex-wrap: wrap; align-items: center }
  .toolbar [hidden] { display: none }
  .toolbar .layoutxy input { width: 66px; padding: 5px; color: white; background: #102837; border: 1px solid #406078; border-radius: 5px }
  .toolbar.dragging { cursor: grabbing; box-shadow: 0 10px 34px rgba(0,0,0,.65); }
  .toolbar .grip { color: #6f93a8; font-size: 16px; line-height: 1; }
  .toolbar button { flex: none; padding: 6px 10px; cursor: pointer; }
  .toolbar button:disabled { cursor: default; }
  .toolbar button[aria-expanded=true] { border-color: #419ede; background: #18476a; }
  .toolbar button:has(+ .arrange)::after { content: ''; border: 4px solid transparent; border-top-color: #97bdd3; margin-top: 5px; }
  .toolbar .arrange:popover-open { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; }
  .toolbar .arrange { width: 276px; }
  .toolbar .arrange button { padding: 7px 4px; }
  .toolbar .spacing { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; grid-column: 1 / -1; }
  .toolbar .tips { width: 264px; line-height: 1.8; padding: 10px 14px; }
  .toolbar .tips b { display: inline-block; width: 86px; color: #95d1ff; }
  .toolbar .note { color: #ffcf70; margin-top: 6px; line-height: 1.4; }
  .toolbar .note:empty { display: none; }
  .toolbar button:has(+ .tips .note:not(:empty))::after { content: ''; width: 6px; height: 6px; background: #ffcf70; border-radius: 50%; }
  .box { position: fixed; border: 1px dashed rgba(120, 200, 255, .7); background: rgba(60, 170, 255, .08); cursor: move; }
  .box:hover { background: rgba(60, 170, 255, .16); }
  .box.round { border-radius: 50%; }
  .box.sel { border: 2px solid #3cb4ff; background: rgba(60, 170, 255, .14); }
  .box .name {
    position: absolute; left: -1px; bottom: 100%; margin-bottom: 3px; padding: 1px 6px; font-size: 11px; color: #fff;
    background: rgba(10, 60, 95, .9); border-radius: 3px; white-space: nowrap; pointer-events: none;
  }
  .box.round .name { left: 50%; transform: translateX(-50%); }
  .box.top .name { bottom: auto; top: 3px; left: 3px; margin: 0; }
  .box.top .h.n { top: 2px; }
  .h { position: absolute; width: 11px; height: 11px; background: #fff; border: 2px solid #1677b3; display: none; }
  .box.sel .h { display: block; }
  .h.nw { left: -7px; top: -7px; cursor: nwse-resize; }
  .h.ne { right: -7px; top: -7px; cursor: nesw-resize; }
  .h.sw { left: -7px; bottom: -7px; cursor: nesw-resize; }
  .h.se { right: -7px; bottom: -7px; cursor: nwse-resize; }
  .h.n { left: 50%; top: -6px; width: 30px; height: 9px; margin-left: -15px; border-radius: 4px; cursor: ns-resize; }
  .h.e { top: 50%; right: -6px; width: 9px; height: 30px; margin-top: -15px; border-radius: 4px; cursor: ew-resize; }
  .box .lock { position: absolute; right: 4px; bottom: 4px; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 5px;
    display: grid; place-items: center; background: rgba(10, 60, 95, .9); color: #fff; cursor: pointer; }
  .box .lock:hover { background: #1677b3; }
  .box .lock.open { color: #ffcf70; }
  .box .lock svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
  .box.big { pointer-events: none; background: transparent; }
  .box.big .name, .box.big .h { pointer-events: auto; }
  .box.big .name { cursor: move; }
  .toolbar { z-index: 2000000; }
  .guide { position: fixed; z-index: 2000001; background: #00e5ff; box-shadow: 0 0 6px #00e5ff; display: none; pointer-events: none; }
  .guide.v { top: 0; bottom: 0; width: 1px; }
  .guide.h { left: 0; right: 0; height: 1px; }
`;

let host = null;
let root = null;
let panel = null;
let editLayer = null;
let patchReport = [];
let selected = null;   // element id
let drag = null;       // active drag/resize state
let rafId = 0;
const boxes = new Map(); // id -> box div

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const c of children) el.append(c);
  return el;
}

// A top-layer popup stays clear of the panel's scrolling and clipping containers.
function showHudPopup(pop, button) {
  const r = button.getBoundingClientRect();
  const { top, bottom } = button.closest('.toolbar')?.getBoundingClientRect() || r;
  pop.style.maxHeight = '';
  pop.showPopover();
  const below = innerHeight - bottom - 14, above = top - 14;
  const up = below < pop.offsetHeight && above > below;
  pop.style.maxHeight = Math.max(0, up ? above : below) + 'px';
  pop.style.left = clamp(r.right - pop.offsetWidth, 8, innerWidth - pop.offsetWidth - 8) + 'px';
  pop.style.top = up ? 'auto' : bottom + 6 + 'px';
  pop.style.bottom = up ? innerHeight - top + 6 + 'px' : 'auto';
}

function ensureHost() {
  if (host && host.isConnected) return;
  host = h('div', { id: 'tk-hud-ui' });
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  root = host.attachShadow({ mode: 'open' });
  root.append(h('style', {}, UI_CSS));
  // Keep our clicks away from the game's own listeners further up the page.
  for (const type of ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove', 'click', 'dblclick', 'wheel', 'contextmenu']) {
    host.addEventListener(type, (e) => e.stopPropagation());
  }
  for (const type of ['keydown', 'keyup', 'keypress']) host.addEventListener(type, keyShield);
  document.body.appendChild(host);
}

/*
 * No keys for the game behind the F8 menu and the HUD editor (0.2.22, his find: Shift in the editor fired his nuclear supply).
 * The game listens on window / document in the bubble phase: while one is open a press stops before it; the client's own
 * key listeners are capture ones on window and still run. A release stops only for a press kept from the game (one held as
 * the menu opened gets its release, else it stuck: see the F9 panel). Keys typed into the client's own fields (in the shadow
 * root) stop at its host. Only a fresh press counts (0.3.0): W held from before sends repeats, counting those kept its release
 * from the game and the tank drove on; a press that does reach the game is never counted, so its release reaches it too.
 */
const shieldDowns = new Set();
function keyShield(e) {
  if (e.type === 'keyup') { if (shieldDowns.delete(e.code)) e.stopPropagation(); return; }
  if (!panel && !editLayer) { if (e.type === 'keydown') shieldDowns.delete(e.code); return; }
  if (e.type === 'keydown' && !e.repeat) shieldDowns.add(e.code);
  e.stopPropagation();
}
/** A key released in one of the client's text fields that went down before it had the keyboard, in a battle: the game's (F8 opens in its search). */
const fieldDowns = new Set();
function fieldRelease(e, inField) {
  if (e.type === 'keydown') { if (!inField) fieldDowns.delete(e.code); else if (!e.repeat) fieldDowns.add(e.code); return false; }
  return e.type === 'keyup' && !fieldDowns.delete(e.code) && inField && hudThere();
}
for (const type of ['keydown', 'keyup', 'keypress']) {
  window.addEventListener(type, (e) => { if (!(host && e.composedPath().includes(host))) keyShield(e); }, true);
}

function releaseMouse() {
  if (document.pointerLockElement) document.exitPointerLock();
}

function patchOk(el) {
  if (!el.canvas) return true;
  const relevant = patchReport.filter((p) => el.patches.includes(p.id));
  return relevant.length > 0 && relevant.some((p) => p.ok);
}

