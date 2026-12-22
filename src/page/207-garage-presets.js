// Presets share the game's garage, header and rotating tank. The native item
// tabs keep their original indices for search, Q/E and the protection picker.
let garagePanel = null;
let garageSaveDialog = null;
const GARAGE_PRESET_CSS = `
[data-tk-loadouts], [data-tk-gsave], [data-tk-gp] button, [data-tk-gp] input, [data-tk-gsave-dialog] :is(button,input) {
  box-sizing:border-box; font:inherit; color:inherit; background:none; border:0; cursor:pointer;
}
[data-tk-gsave], [data-tk-loadouts] {display:flex; gap:.55em; align-items:center; justify-content:center;
  white-space:nowrap; padding:0 .6em; color:#bfd5ff; text-transform:uppercase; font:500 1em BaseFontBold,FallbackFontBold}
[data-tk-gsave] svg, [data-tk-loadouts] svg {width:1.35em; height:1.35em}
:is([data-tk-gsave],[data-tk-loadouts]):hover, :is([data-tk-gsave],[data-tk-loadouts]):hover > span {color:#76ff33}
/* Keep the tabs in place when the save action moves into the carousel. */
[data-tk-gbar] [data-tk-loadout-tab].-activeMenu {margin-right:2.05em}
[data-tk-gbar] [data-tk-loadout-tab]:has(+ [data-tk-gsave]) {margin-right:.5em}
[data-tk-gbar] [data-tk-gsave] {align-self:center; flex:none; height:1.55em; width:1.55em; padding:0;
  color:#76ff33; border-radius:.3em; background:#76ff331a; border:1px solid #76ff3366}
[data-tk-gbar] [data-tk-gsave] svg {height:1em; width:1em}
[data-tk-gbar] [data-tk-gsave] span {display:none}
[data-tk-gbar] [data-tk-gsave]:hover {background:#76ff33; color:#001926; box-shadow:0 0 1em #76ff3344}
body > [data-tk-gsave] {position:fixed; z-index:6; height:3em; transform:translateY(-50%)}
[data-tk-gsave][data-compact] span {display:none}
[data-tk-gsave-dialog] {position:fixed; box-sizing:border-box; width:min(29em,92vw); margin:auto; padding:1.5em;
  background:linear-gradient(130deg,#182637,#0b131d 75%); border:1px solid #bfd5ff50; border-radius:.75em; color:white; box-shadow:0 1em 4em #000a}
[data-tk-gsave-dialog]::backdrop {background:#000a}
[data-tk-gsave-dialog] b {display:flex; align-items:center; gap:.55em; font:500 1.35em BaseFontBold,FallbackFontBold; text-transform:uppercase}
[data-tk-gsave-dialog] svg {width:1.3em; height:1.3em; color:#76ff33}
[data-tk-gsave-dialog] .gp-current {display:flex; align-items:center; background:#02091366; margin:1.1em 0;
  padding:.65em .9em; border:1px solid #aacfff2e; border-radius:.45em}
[data-tk-gsave-dialog] .gp-current img {object-fit:contain; width:24%; height:4em; filter:drop-shadow(0 .3em .2em #0008)}
[data-tk-gsave-dialog] p {flex:1; margin:0; color:#bfd5ff; font-size:.94em; line-height:1.4; overflow-wrap:anywhere}
[data-tk-gsave-dialog] strong {display:block; color:white; font:500 1.15em BaseFontBold,FallbackFontBold}
[data-tk-gsave-dialog] small {display:block; color:#76ff33; font:500 .85em BaseFontBold,FallbackFontBold;
  text-transform:uppercase; letter-spacing:.06em; margin-bottom:.25em}
[data-tk-gsave-dialog] input {width:100%; cursor:text; padding:.75em; background:#080d13; border-radius:.35em; border:1px solid #bfd5ff70}
[data-tk-gsave-dialog] input:focus {outline:1px solid #bfd5ff}
[data-tk-gsave-dialog] [role=status] {color:#ffbb70; font-size:.93em; min-height:2em; padding-top:.35em}
[data-tk-gsave-dialog] footer {display:flex; gap:.6em}
[data-tk-gsave-dialog] button {background:#bfd5ff18; color:#bfd5ff; border-radius:.45em; flex:1; padding:.9em .5em;
  text-transform:uppercase; font-weight:bold}
[data-tk-gsave-dialog] button:last-child {color:#071700; background:#76ff33}
[data-tk-gsave-dialog] button:enabled:hover {filter:brightness(1.2)}
[data-tk-gsave-dialog] button:disabled {opacity:.5; cursor:default}
[data-tk-loadouts] {position:fixed; z-index:6; border:1px solid #ffffff42; border-radius:.55em}
[data-tk-loadouts]:hover {background:#76ff330e}
[data-tk-loadouts] span {display:flex; align-items:center; gap:.6em}
body:has([data-tk-gp]) :is(.GarageCommonStyle-garageContainer, [data-tk-gsearch], [data-tk-gsuggest],
  [data-tk-paintbox], [data-tk-loadouts]) {visibility:hidden!important; pointer-events:none!important}
/* Mouse rotation belongs to this transparent div, separate from the WebGL canvas. */
body:has([data-tk-gp]) .GarageCommonStyle-garageContainer div.GarageComponentStyle-tankPreview {
  visibility:visible!important; pointer-events:auto!important}
[data-tk-gp] {
  --gp-green:#76ff33; --gp-ice:#bfd5ff; --gp-muted:#99afc5; --gp-line:1px solid #aacfff2e;
  --gp-nav:5.7em; --gp-rail:16em; --gp-edge:4.9vw; --gp-side:min(23vw,24em);
  --gp-bold:BaseFontBold,FallbackFontBold,sans-serif;
  position:fixed; inset:0; z-index:6; pointer-events:none; color:white; font-size:min(1.48vh,1.18vw);
  background:radial-gradient(ellipse 52% 43% at 50% 46%,transparent 23%,#23466a1f 65%,transparent);
}
[data-tk-gp] * {box-sizing:border-box}
[data-tk-gp] :is(button,input,aside,footer) {pointer-events:auto}
[data-tk-gp] :is(button,input):focus-visible {outline:2px solid white; outline-offset:2px}
[data-tk-gp] :is(b,strong) {font-family:var(--gp-bold); font-weight:500; text-transform:uppercase}
[data-tk-gp] button {color:var(--gp-ice); font-family:var(--gp-bold); font-weight:500; text-transform:uppercase}
[data-tk-gp] button:enabled:hover {color:white}
[data-tk-gp] button:disabled {cursor:default}
[data-tk-gp] svg {height:1.2em; width:1.2em; flex:none}
[data-tk-gp] img {object-fit:contain; pointer-events:none}

/* Keep the middle of the preview free for the native drag target. */
[data-tk-gp] .gp-heading {position:absolute; left:50%; transform:translateX(-50%); top:13.9%;
  width:calc(100% - 2 * (var(--gp-edge) + var(--gp-side) + 1em)); text-align:center}
[data-tk-gp] .gp-index {display:flex; align-items:center; justify-content:center; gap:1em; color:var(--gp-ice);
  letter-spacing:.15em; font:500 .9em var(--gp-bold)}
[data-tk-gp] .gp-index::before, [data-tk-gp] .gp-index::after {content:""; height:1px; width:5em;
  background:linear-gradient(90deg,transparent,#a3c8fd88)}
[data-tk-gp] .gp-index::after {transform:scaleX(-1)}
[data-tk-gp] .gp-name {display:block; font-size:2.1em; line-height:1.1; margin:.27em 0; overflow-wrap:anywhere; text-wrap:balance}
[data-tk-gp] .gp-name.gp-long {font-size:1.65em}
[data-tk-gp] .gp-tools {display:flex; align-items:center; justify-content:center; gap:.3em}
[data-tk-gp] .gp-action {display:inline-flex; align-items:center; justify-content:center; gap:.5em; border-radius:.4em;
  color:var(--gp-ice); padding:.66em .9em; font-size:.9em}
[data-tk-gp] .gp-action:enabled:hover {background:#accfff1a}
[data-tk-gp] .gp-danger:enabled:hover, [data-tk-gp] .gp-confirm .gp-danger {color:#ff7373; background:#ff52521a}
[data-tk-gp] .gp-confirm {max-width:29em; margin:.7em auto 0; background:#0b141ffd; border:var(--gp-line);
  border-radius:.65em; padding:.75em 1em; display:grid; gap:.6em}
[data-tk-gp] .gp-confirm button {flex:1}
[data-tk-gp] input {width:100%; min-width:0; background:#060b12; padding:.65em; border:var(--gp-line); cursor:text; border-radius:.4em}
[data-tk-gp] .gp-confirm .gp-accept {background:#76ff3324; color:var(--gp-green)}
[data-tk-gp] .gp-note {color:var(--gp-ice); font-size:.96em; line-height:1.35; overflow-wrap:anywhere}
[data-tk-gp] .gp-error {color:#ffbb70; margin:.4em auto 0; max-width:32em}
[data-tk-gp] .gp-error:empty {display:none}

/* Both equipment columns share their top and bottom edges. */
[data-tk-gp] aside {position:absolute; top:17.5%; left:var(--gp-edge); width:var(--gp-side); height:27.5em;
  display:grid; grid-template-rows:repeat(2,1fr); gap:.85em; --gp-blue:#7cdeff}
[data-tk-gp] aside.gp-right {left:auto; right:var(--gp-edge); grid-template-rows:repeat(3,1fr) 1.65fr; gap:.62em}
[data-tk-gp] aside > div {min-width:0; min-height:0; border:1px solid #a1c9eb40; border-radius:.6em;
  background:linear-gradient(115deg,#121f2c,#0a121b 78%); box-shadow:inset 0 1px #ffffff08;
  overflow:auto; scrollbar-width:thin}
[data-tk-gp] .gp-weapon {display:flex; flex-direction:column}
[data-tk-gp] .gp-row {position:relative; isolation:isolate; display:flex; align-items:center; overflow:clip;
  padding-left:1.15em; background:linear-gradient(115deg,#182939,#10202e 68%,#132638)}
[data-tk-gp] .gp-weapon .gp-row {min-height:5.7em; flex:1; border-bottom:var(--gp-line)}
[data-tk-gp] .gp-meta {width:55%; padding:.45em 0; z-index:1; overflow-wrap:anywhere; text-shadow:0 2px 6px #0007}
[data-tk-gp] .gp-weapon .gp-meta {width:47%}
[data-tk-gp] .gp-row strong {display:block; font-size:1.3em; line-height:1.1}
[data-tk-gp] .gp-weapon strong {font-size:1.5em}
[data-tk-gp] .gp-row strong.gp-long {font-size:1.05em}
[data-tk-gp] aside small {display:flex; align-items:center; gap:1.15em; font:500 .8em var(--gp-bold);
  color:#c8e3fc; text-transform:uppercase; letter-spacing:.1em; margin-bottom:.42em}
[data-tk-gp] aside small::before {content:""; width:.29em; height:.88em; margin-left:.15em;
  transform:skewX(-22deg); background:var(--gp-blue); box-shadow:.44em 0 #7cdeff77}
[data-tk-gp] .gp-grade {display:inline-block; margin-top:.56em; font:500 .87em var(--gp-bold);
  letter-spacing:.035em; color:var(--gp-blue)}

/* The angled light and fine grid sit behind the game's transparent item art. */
[data-tk-gp] .gp-art {position:absolute; inset:0 0 0 50%; display:grid; place-items:center;
  background:radial-gradient(ellipse at 60% 48%,#559dcc62,transparent 71%); pointer-events:none}
[data-tk-gp] .gp-art::before {content:""; position:absolute; inset:0; border-left:1px solid #a5e0ff36;
  transform:skewX(-25deg); background:linear-gradient(90deg,#77bcf01b,transparent 85%),
    repeating-linear-gradient(90deg,#abddff12 0 1px,transparent 1px 1.3em),
    repeating-linear-gradient(0deg,#abddff12 0 1px,transparent 1px 1.3em)}
[data-tk-gp] .gp-art::after {content:""; position:absolute; top:0; right:.9em; width:2.9em; height:.26em;
  background:repeating-linear-gradient(-60deg,#c1e3ff38 0 .25em,transparent .25em .48em)}
[data-tk-gp] .gp-art img {position:absolute; right:.95em; width:78%; height:87%;
  filter:drop-shadow(0 .36em .25em #020910ad)}
[data-tk-gp] .gp-weapon .gp-art img {right:.35em; width:105%; height:86%; margin-top:.4em}
[data-tk-gp] .gp-art:has(.gp-skin) img {height:77%; margin-top:-.7em}
[data-tk-gp] .gp-skin {position:absolute; bottom:0; right:0; max-width:100%; overflow-wrap:anywhere; text-align:right;
  background:#06121ed9; padding:.32em .85em .32em 1.4em; color:#d5ecff; font-size:.86em;
  clip-path:polygon(.8em 0,100% 0,100% 100%,0 100%)}
[data-tk-gp] [data-part=PAINT] .gp-art img {right:1.3em; width:72%; height:94%}
[data-tk-gp] .gp-details {display:flex; align-items:center; flex:none; gap:.85em; padding:.78em .95em;
  font-size:.96em; line-height:1.2}
[data-tk-gp] .gp-detail {display:flex; align-items:center; flex:1 1 auto; gap:.58em; overflow-wrap:anywhere}
[data-tk-gp] .gp-detail + .gp-detail {flex-shrink:0; max-width:50%; border-left:var(--gp-line); padding-left:.85em}
[data-tk-gp] .gp-detail span {text-wrap:balance}
[data-tk-gp] .gp-details:has(.gp-long) {gap:.6em; padding-inline:.7em}
[data-tk-gp] .gp-details:has(.gp-long) .gp-detail {gap:.4em}
[data-tk-gp] .gp-detail .gp-long {font-size:.9em}
[data-tk-gp] .gp-detail :is(img,svg) {flex:none; width:2.32em; height:2.32em}
[data-tk-gp] .gp-detail svg {padding:.43em; color:#839fb9}
[data-tk-gp] .gp-default {color:var(--gp-muted)}
[data-tk-gp] .gp-row.gp-empty {background:linear-gradient(110deg,#111c28,#0c131c); border-color:#9bbfdf29}
[data-tk-gp] .gp-empty {color:#829ab0}
[data-tk-gp] .gp-empty small {color:#90a7bf}
[data-tk-gp] .gp-empty small::before {filter:grayscale(1); opacity:.5}
[data-tk-gp] .gp-empty .gp-art {background:none}
[data-tk-gp] .gp-empty .gp-art::before {opacity:.35}
[data-tk-gp] .gp-empty .gp-art::after {display:none}
[data-tk-gp] .gp-empty .gp-art svg {width:3.1em; height:3.1em; margin-left:1em; color:#536e84}
[data-tk-gp] .gp-protection {padding:1em 1.1em .65em; background:linear-gradient(150deg,#192b3b,#0d1822 75%)}
[data-tk-gp] .gp-protection small span {margin-left:auto; color:var(--gp-ice); letter-spacing:.04em}
[data-tk-gp] .gp-slots {display:grid; grid-auto-flow:column; grid-auto-columns:1fr; gap:.5em; margin-top:.6em}
[data-tk-gp] .gp-slot {min-width:0; text-align:center; font-size:.9em; overflow-wrap:anywhere}
[data-tk-gp] .gp-socket {display:grid; position:relative; place-items:center; margin:0 auto .42em;
  width:100%; max-width:4.7em; height:4.35em; background:#466379;
  clip-path:polygon(.72em 0,100% 0,100% calc(100% - .72em),calc(100% - .72em) 100%,0 100%,0 .72em)}
[data-tk-gp] .gp-socket::before {content:""; position:absolute; inset:1px; clip-path:inherit;
  background:linear-gradient(135deg,#132739,#050d16 75%)}
[data-tk-gp] .gp-socket img {position:absolute; width:100%; height:100%}
[data-tk-gp] .gp-empty .gp-socket {background:#293e50}
[data-tk-gp] .gp-empty .gp-socket i {position:relative; width:1.05em; height:2px; background:#52687f}
[data-tk-gp] .gp-state {position:absolute; bottom:calc(var(--gp-nav) + var(--gp-rail) + .4em); width:100%;
  display:flex; justify-content:center; align-items:center; gap:1em}
[data-tk-gp] .gp-state .gp-primary {display:inline-flex; justify-content:center; align-items:center; gap:.65em; padding:0 2em;
  background:linear-gradient(#9aff5f,#62e11b); color:#102404; font-size:1.1em; height:3em; min-width:14em;
  border-radius:.5em; box-shadow:0 0 1.6em #76ff332a}
[data-tk-gp] .gp-state button[aria-keyshortcuts]:enabled::after {content:attr(aria-keyshortcuts); font-size:.72em;
  padding:.2em .48em; border:1px solid #10240480; border-bottom-width:2px; border-radius:.3em}
[data-tk-gp] .gp-primary:enabled:hover {background:#a6ff70; color:#071700; box-shadow:0 0 2em #76ff3350}
[data-tk-gp] .gp-confirm button:disabled {opacity:.5}
[data-tk-gp] .gp-state .gp-primary:disabled {font-size:.92em; min-width:0; height:2.45em; padding:0 1.3em;
  border:1px solid #76ff3359; background:#0e210ff5; color:var(--gp-green); box-shadow:none; letter-spacing:.06em}
[data-tk-gp] .gp-primary.gp-unavailable {border-color:#ffbb7055; background:#281b10; color:#ffbb70}

[data-tk-gp] .gp-search {position:absolute; right:var(--gp-edge); bottom:calc(var(--gp-nav) + var(--gp-rail) + .8em);
  display:flex; align-items:center; gap:.65em; width:var(--gp-side); height:2.5em; padding-left:.8em;
  background:#08131ee8; color:var(--gp-ice); border:1px solid #a1c9eb52; border-radius:.45em; pointer-events:auto}
[data-tk-gp] .gp-search:focus-within {border-color:var(--gp-blue,#7cdeff)}
[data-tk-gp] .gp-search input {flex:1; padding:0; height:100%; font-size:.94em; background:none; border:none; outline:none}
[data-tk-gp] .gp-search input::placeholder {color:var(--gp-muted)}
[data-tk-gp] .gp-search span {white-space:nowrap; font-size:.84em; color:var(--gp-ice)}
[data-tk-gp] .gp-search button {height:100%; padding:0 .7em; display:grid; place-items:center}
[data-tk-gp] .gp-search button:hover {color:var(--gp-green)}
[data-tk-gp] .gp-no-results {width:20.5em; height:14em; margin-right:.9em; display:grid; place-content:center;
  color:var(--gp-ice); border:1px dashed #a1c9eb40; border-radius:.7em}
[data-tk-gp] :is(.gp-search,.gp-search button,.gp-no-results)[hidden] {display:none}

/* Short collections stay grouped around the centre of the tank. */
[data-tk-gp] footer {position:absolute; bottom:var(--gp-nav); width:100%; height:var(--gp-rail); display:flex;
  align-items:center; justify-content:center; padding:0 1.25em; background:linear-gradient(0deg,#001926,#00192680,transparent)}
[data-tk-gp] .gp-track {display:flex; gap:.9em; padding:.35em; min-width:0; overflow-x:auto; scrollbar-width:none}
[data-tk-gp] .gp-track:empty {display:none}
[data-tk-gp] .gp-track:empty ~ .gp-plus {margin-left:0}
[data-tk-gp] .gp-track[data-more-left] {--gp-left:transparent}
[data-tk-gp] .gp-track[data-more-right] {--gp-right:transparent}
[data-tk-gp] .gp-track:is([data-more-left],[data-more-right]) {mask-image:linear-gradient(to right,
  var(--gp-left,black),black 3em,black calc(100% - 3em),var(--gp-right,black))}
[data-tk-gp] .gp-card {border:1px solid #a3c6f240; border-radius:.7em; flex:none; position:relative; width:20.5em; height:14em;
  display:grid; grid-template-rows:auto minmax(0,1fr) 2.6em 2.8em; padding:.78em .88em .46em;
  background:linear-gradient(145deg,#213247,#101e2c); text-align:left; overflow:hidden}
[data-tk-gp] .gp-card:enabled:hover {border-color:white; background-color:#253446}
[data-tk-gp] .gp-card[aria-pressed=true] {outline:2px solid #fff; outline-offset:-1px; color:white}
[data-tk-gp] .gp-card.gp-on {background:linear-gradient(145deg,#1b3b26,#0c261d); color:var(--gp-green); border-color:#76ff3373}
[data-tk-gp] .gp-card.gp-on[aria-pressed=true] {outline-color:var(--gp-green); box-shadow:0 0 1em #76ff3314}
[data-tk-gp] .gp-card .gp-finish {position:absolute; inset:0; width:100%; height:68%; object-fit:cover;
  opacity:.26; mask-image:linear-gradient(0deg,transparent,#000 60%,transparent); pointer-events:none}
[data-tk-gp] .gp-card > div {position:relative}
[data-tk-gp] .gp-card b, [data-tk-gp] .gp-card span {display:block; white-space:nowrap; text-overflow:ellipsis; overflow:hidden}
[data-tk-gp] .gp-card span {font:400 .9em BaseFontRegular,FallbackFontRegular,sans-serif; text-transform:none; color:#eef4ff}
[data-tk-gp] .gp-card-title {display:flex; align-items:center; gap:.5em; min-width:0; font-size:1.06em; line-height:1.35}
[data-tk-gp] .gp-card-title svg {color:var(--gp-green); width:1em; height:1em}
[data-tk-gp] .gp-card-title em {font-style:normal; opacity:.72; font-size:.8em; border-right:1px solid #b5ccef55; padding-right:.65em}
[data-tk-gp] .gp-gs {flex:none; margin-left:auto; padding:.12em .45em; font-size:.84em; white-space:nowrap; font-variant-numeric:tabular-nums;
  background:#02070ddb; border-radius:.35em; box-shadow:inset 0 0 0 1px #bad8ff24; color:var(--gp-muted)}
[data-tk-gp] .gp-gs .gp-best {background:linear-gradient(to left,#28ffcb,#ffeb33); background-clip:text; color:transparent}
[data-tk-gp] .gp-model, [data-tk-gp] .gp-gear {display:grid; grid-template: minmax(0,1fr) / repeat(2,minmax(0,1fr)); align-items:center}
[data-tk-gp] .gp-model img {width:100%; height:100%; min-height:0; filter:drop-shadow(0 .3em .2em #0009)}
[data-tk-gp] .gp-gear > div {display:flex; align-items:center; justify-content:center; min-width:0; gap:.35em}
[data-tk-gp] .gp-gear:last-child {border-top:var(--gp-line)}
[data-tk-gp] .gp-gear img, [data-tk-gp] .gp-gear i, [data-tk-gp] .gp-gear svg {width:1.9em; height:1.9em; flex:none}
[data-tk-gp] .gp-gear svg {padding:.18em; color:#8195a8}
[data-tk-gp] .gp-gear i {border:1px dashed #ffffff47; border-radius:.3em}
[data-tk-gp] .gp-gear .gp-paint {width:2.4em; height:1.65em; border-radius:.25em; object-fit:cover}
[data-tk-gp] .gp-plus {display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center;
  gap:1em; width:12em; margin-left:.55em; background:radial-gradient(ellipse at center,#1d3742,#0c1926 85%)}
[data-tk-gp] .gp-plus svg {width:3.75em; height:3.75em; color:var(--gp-green); filter:drop-shadow(0 0 .65em #76ff333d)}
[data-tk-gp] .gp-plus:enabled:hover {border-color:var(--gp-green); background:radial-gradient(ellipse at center,#213f31,#0c1926 85%)}
[data-tk-gp] .gp-arrow {width:3em; height:100%; display:grid; place-items:center; flex:none}
[data-tk-gp] .gp-arrow svg {width:2em; height:2em}
[data-tk-gp] .gp-arrow[hidden] {display:none}
`;

function garagePresetTick() {
  const enabled = settings.garageTools !== false && window.__tkNav?.garageStatus;
  const host = enabled && document.querySelector('.GarageCommonStyle-garageContainer');
  if (host && !document.getElementById('tk-gp-css')) document.head.append(h('style', { id:'tk-gp-css' }, GARAGE_PRESET_CSS));
  const hull = enabled && document.querySelectorAll('.MountedItemsStyle-commonBlockForTurretsHulls')[1];
  const p = garagePanel;
  if (p) {
    const screen = gameScreen(lobbyStore());
    if (enabled && p.toTab != null && (screen === p.screen || screen === 'Garage.ItemInfo')) {
      // The store changes screens before the game replaces the overview. Reveal the
      // item page only when garageBar can position both the menu and the carousel.
      if (garageTabIndex() === p.toTab && document.querySelector('.ListItemsComponentStyle-itemsListContainer')) closeGaragePresets(false);
    } else if (!enabled || screen !== p.screen || !p.host.isConnected) closeGaragePresets(false);
    else if (p.inv.loadingAugments && window.__tkNav.garageStatus(lobbyStore()).augmentsLoaded) {
      try {
        p.inv = readGarageInventory();
        if (!p.search.value && !p.index) p.index = Math.max(0, p.saved.findIndex(entry => garageEquipped(p.inv, entry.build)));
        drawGaragePresets();
      } catch (e) { closeGaragePresets(false); toast(e.message, 3500); }
    } else if (!p.busy) p.refreshScores();
  }
  let tile = document.querySelector('[data-tk-loadouts]');
  if (!hull) { tile?.remove(); garageSaveButton(host); return; }
  if (!tile) {
    tile = h('button', { 'data-tk-loadouts': '', onclick: openGaragePresets },
      garageIcon('skin'), h('span', {}, 'Presets'));
    document.body.append(tile);
  }
  garageSaveButton(host);
  const paint = document.querySelector('[data-tk-paintbox]');
  if (paint) paint._presets = tile;
  placeGaragePresets(tile, hull.getBoundingClientRect(), String(fadeOf(hull)));
}

// The overview only opens Presets. Quick save belongs to the item and augment menus.
function garageSaveButton(host) {
  if (garageSaveDialog && (!host || gameScreen(lobbyStore()) !== garageSaveDialog.screen)) garageSaveDialog.close();
  let button = document.querySelector('[data-tk-gsave]:not(.gp-plus)');
  if (garagePanel || document.querySelector('[data-tk-loadouts]')) { button?.remove(); return; }
  const tab = host && document.querySelector('[data-tk-gbar] [data-tk-loadout-tab]');
  const end = !tab && host && [...host.querySelectorAll('.MenuComponentStyle-blockButtonsQECommunity .-buttonQE')].at(-1);
  if (!tab && !end) { button?.remove(); return; }
  if (!button) {
    button = h('button', { 'data-tk-gsave':'', 'aria-label':'Save preset', onclick:quickSaveGaragePreset },
      garageIcon('plus'), h('span', {}, 'Save preset'));
  }
  const parent = tab?.parentElement || document.body;
  if (button.parentElement !== parent) {
    button.removeAttribute('style');
    button.removeAttribute('data-compact');
    if (tab) tab.after(button);
    else parent.append(button);
  }
  if (tab) return;
  const r = end.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(button).fontSize) || 16;
  const width = innerWidth - r.right;
  button.toggleAttribute('data-compact', width < 13 * fs);
  const pos = { left:r.right + .6 * fs, top:r.top + r.height / 2 };
  if (width < 3.5 * fs) Object.assign(pos, { left:innerWidth - 3.5 * fs, top:r.bottom + 3 * fs });
  for (const [k,v] of Object.entries(pos)) {
    const px = Math.round(v) + 'px';
    if (button.style[k] !== px) button.style[k] = px;
  }
}

function garageNameField(saved, index, build, button, error, submit) {
  const name = h('input', { 'aria-label':'Preset name', placeholder:'Preset name', maxlength:32, autocomplete:'off' });
  name.value = saved[index]?.name || garageFreeName(saved, `${build.WEAPON.name} / ${build.ARMOR.name}`);
  name.onfocus = () => name.select();
  const validate = () => {
    const text = garageName(name.value);
    const reason = !text ? 'Enter a preset name.' : garageNameTaken(saved, text, index) ? 'You already have a preset with this name.' : '';
    name.setAttribute('aria-invalid', String(!!reason));
    button.disabled = !!reason;
    error.textContent = reason;
    return !reason;
  };
  name.oninput = validate;
  button.onclick = () => { if (validate()) submit({ name:garageName(name.value), build }); };
  return name;
}

function quickSaveGaragePreset() {
  if (garagePanel?.busy || garageSaveDialog || numKeyBusy()) return;
  const key = myAccKey();
  if (!key) return;
  garageCancel();
  closeSuggest();
  altCloseSuggest();
  try {
    const inv = readGarageInventory(), { current } = inv;
    const storage = 'tk-garage-presets-' + key;
    const saved = garagePresetList(storage);
    const dialog = h('dialog', { 'data-tk-gsave-dialog':'', 'aria-label':'Save preset' });
    const close = () => { dialog.close(); dialog.remove(); garageSaveDialog = null; };
    const error = h('div', { role:'status' });
    const save = h('button', {}, 'Save preset');
    const input = garageNameField(saved, saved.length, current, save, error, entry => {
      const list = [...saved, entry];
      try { localStorage.setItem(storage, JSON.stringify(list)); }
      catch { error.textContent = 'Could not save your presets on this device.'; return; }
      close();
      if (garagePanel?.storage === storage) {
        Object.assign(garagePanel, { saved:list, index:saved.length, inv });
        garagePanel.search.value = '';
        drawGaragePresets();
      } else garagePresetScores(storage, inv, list, window.__tkNav.garageScores?.(lobbyStore()));
      toast(`Saved “${entry.name}”`, 2200);
    });
    const equipped = h('div', { class:'gp-current' },
      h('p', {}, h('small', {}, 'Equipped tank'), h('strong', {}, `${current.WEAPON.name} / ${current.ARMOR.name}`), current.PAINT.name),
      garagePartImage(inv, current.WEAPON), garagePartImage(inv, current.ARMOR));
    dialog.append(h('b', {}, garageIcon('save'), 'Save preset'), equipped,
      input, error, h('footer', {}, h('button', { onclick:close }, 'Cancel'), save));
    dialog.oncancel = e => { e.preventDefault(); close(); };
    dialog.onclick = e => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    };
    document.body.append(dialog);
    dialog.showModal();
    garageSaveDialog = { close, input, save, screen:gameScreen(lobbyStore()) };
    input.focus();
    input.select();
  } catch (e) { toast(e.message, 3500); }
}

// Follow the same slide and fade as the paint box, with no additional layout read per frame.
function placeGaragePresets(tile, r, opacity) {
  const gap = r.width * .024;
  const pos = { left:r.left, top:r.bottom + gap, width:r.width, height:r.width * .19, fontSize:r.width / 22.5 };
  for (const [k, v] of Object.entries(pos)) {
    const px = Math.round(v) + 'px';
    if (tile.style[k] !== px) tile.style[k] = px;
  }
  if (tile.style.opacity !== opacity) tile.style.opacity = opacity;
}

function garagePresetEdge(back) {
  return settings.garageTools !== false && window.__tkNav?.garageStatus && garageTabIndex() === (back ? 0 : 6);
}

function garageShowTank(parts) {
  const store = lobbyStore(), nav = window.__tkNav;
  for (const part of parts) if (part && part.category !== 'BAZOOKA') store.cas(nav.garagePreview(part.item));
}

function openGaragePresets() {
  if (garagePanel || numKeyBusy()) return;
  const host = document.querySelector('.GarageCommonStyle-garageContainer'), key = myAccKey();
  if (!host || !key) return;
  garageCancel();
  closeSuggest();
  try {
    const inv = readGarageInventory({ preview:true });
    const storage = 'tk-garage-presets-' + key;
    const saved = garagePresetList(storage);
    const el = h('section', { 'data-tk-gp': '', 'aria-label':'Garage presets' });
    const match = saved.findIndex(p => garageEquipped(inv, p.build));
    garagePanel = { host, el, storage, saved, inv, index:Math.max(0, match), screen:gameScreen(lobbyStore()), busy:false };
    garagePanel.view = h('div');
    el.append(garagePanel.view, garagePresetSearch(garagePanel));
    document.body.append(el);
    garageBar();
    garageSaveButton(host);
    for (const type of ['pointerdown', 'mousedown', 'click']) el.addEventListener(type, e => e.stopPropagation());
    drawGaragePresets();
  } catch (e) { closeGaragePresets(false); toast(e.message, 3500); }
}

function closeGaragePresets(restore = true) {
  const panel = garagePanel;
  if (!panel) return;
  garagePanel = null;
  clearTimeout(panel.tabTimeout);
  panel.resize?.disconnect();
  panel.el.remove();
  garageBar();
  if (panel.host.isConnected) garageSaveButton(panel.host);
  if (restore && !panel.inv.loadingAugments) {
    try { garageShowTank(Object.values(readGarageInventory().mounted)); } catch (e) { hud.warn('garage preview', e); }
  }
}

function garageEquipped(inv, build) {
  if (inv.loadingAugments) return false;
  try { return garagePlan(inv, build).steps.length === 0; } catch { return false; }
}

function garageOverviewCard(host, i) {
  if (i < 2) return host.querySelectorAll('.MountedItemsStyle-commonBlockForTurretsHulls')[i];
  const selector = {
    2: '.MountedItemsStyle-commonBlockGrenades',
    3: '.MountedItemsStyle-commonBlockDrone',
    4: '.MountedItemsStyle-resistanceContainer > .MountedItemsStyle-commonForCellResistenceName',
    5: '.SuppliesComponentStyle-blocksCell .SuppliesComponentStyle-cell',
  }[i];
  return selector && host.querySelector(selector);
}

// The overview has no mounted tab bar. Use the same entry points as a click
// on each category so Back works and Turrets never appears in between.
function garagePresetTab(i) {
  const p = garagePanel;
  if (p.busy) return;
  const target = garageTabs()[i] || garageOverviewCard(p.host, i);
  if (!target && i !== 6) return;
  p.toTab = i;
  p.busy = true;
  p.el.inert = true;
  // Don't trap the player if the game stops exposing a category.
  p.tabTimeout = setTimeout(() => { if (garagePanel === p) closeGaragePresets(false); }, 3000);
  try { garageShowTank(Object.values(p.inv.mounted)); } catch (e) { hud.warn('garage preview', e); }
  if (target) target.click();
  else openPaints();
  if (garagePanel === p) garagePresetTick();
}

function garagePresetMove(delta) {
  const p = garagePanel;
  if (!p || p.busy) return;
  const count = p.matches.length;
  if (count < 2) return;
  p.index = p.matches[(p.matches.indexOf(p.index) + delta + count) % count];
  drawGaragePresets();
}

function garagePicture(resource, fallback) {
  let src;
  if (resource) {
    try { src = typeof resource === 'string' ? resource : window.__tkNav?.garageImageUrl?.(resource); }
    catch { /* resource still loading */ }
  }
  if (!src || !/^https?:/.test(src)) return fallback();
  const img = h('img', { src, alt:'', draggable:'false' });
  img.onerror = () => img.replaceWith(fallback());
  return img;
}

function garagePartImage(inv, part) {
  const row = part && inv.owned.get(part.base);
  const stock = () => garagePicture(row && itemPic(row), () => h('i'));
  // A skin's ordinary preview is its badge. The skin picker uses a separate
  // render of the whole part, indexed by the saved skin rather than the mounted one.
  const skin = part?.skin && row?.skins?.includes(part.skin) && inv.byId.get(part.skin);
  return garagePicture(skin?.skinPreview, stock);
}

// Small line icons inherit the garage palette. Equipment images always come
// from the player's current inventory, including upgraded modifications.
const GARAGE_ICONS = {
  plus:'M12 4v16M4 12h16',
  search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5',
  clear:'M5 5l14 14M19 5 5 19',
  save:'M12 1.5 21 6.7v10.6L12 22.5 3 17.3V6.7zM12 8v8M8 12h8',
  rename:'M4 16 16.8 3.2a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8L8 20l-5 1zM14 6l4 4',
  update:'M20 11a8 8 0 1 1-2.4-5.7L20 8M20 3v5h-5',
  delete:'M3 6h18M9 6V3h6v3M5.5 6l1 15h11l1-15M10 10v7m4-7v7',
  skin:'M12 2 22 7 12 12 2 7zM2 12l10 5 10-5M2 17l10 5 10-5',
  augment:'M12 2l9 5v10l-9 5-9-5V7zM12 7l5 5-5 5-5-5z',
  shot:'M12 2c-2.5 4-7 9-7 13a7 7 0 1 0 14 0c0-4-4.5-9-7-13zM9 15q0 3 3 3',
  empty:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M6 18 18 6',
  grenade:'M7 8h9l3 5v4l-3 4H7l-3-4v-4zM9 8V4h5v4M10 3h7l4 7M5 13h13M5 17h13M10 9l-1 6 1 5M13 9l1 6-1 5',
  check:'M4 12.5 9.5 18 20 6',
  equip:'M12 2l9 5v10l-9 5-9-5V7zM8 12l4-4 4 4M12 8v9',
  previous:'M15 5l-7 7 7 7',
  next:'M9 5l7 7-7 7',
};
function garageIcon(kind) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', GARAGE_ICONS[kind]);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('stroke-width', kind === 'save' || kind === 'grenade' ? '1.35' : '2');
  svg.append(path);
  return svg;
}

function garagePartRow(inv, build, cat) {
  const part = build[cat];
  const name = part?.name || 'None';
  const info = h('div', { class:'gp-meta' }, h('small', {}, LOADOUT_PARTS[cat]),
    h('strong', { class:name.length > 16 ? 'gp-long' : '' }, name));
  // Read upgrades from the current inventory so saved builds reflect later upgrades.
  if (cat === 'WEAPON' || cat === 'ARMOR') {
    const row = inv.owned.get(part.base);
    if (Number.isInteger(row?.mod) && Number.isInteger(row.level)) {
      info.append(h('span', { class:'gp-grade' }, `MK${row.mod + 1}-${row.level}`));
    }
  }
  const art = part ? garagePartImage(inv, part) : garageIcon(cat === 'BAZOOKA' ? 'grenade' : 'empty');
  const preview = h('div', { class:'gp-art' }, art);
  if (part?.skin && part.skinName) preview.append(h('span', { class:'gp-skin' }, part.skinName));
  return h('div', { class:part ? 'gp-row' : 'gp-row gp-empty', 'data-part':cat }, info, preview);
}

function garagePartCard(inv, build, cat) {
  const part = build[cat];
  const row = inv.owned.get(part.base);
  const details = h('div', { class:'gp-details' });
  const card = h('div', { class:'gp-weapon' }, garagePartRow(inv, build, cat), details);
  const detail = (icon, label, item, value, fallback) => {
    const text = value || fallback;
    const cls = [!value && 'gp-default', text.length > 14 && 'gp-long'].filter(Boolean).join(' ');
    details.append(h('div', { class:'gp-detail', role:'group', 'aria-label':label },
      garagePicture(item?.preview, () => garageIcon(icon)), h('span', { class:cls }, text)));
  };
  const device = part.augment && row?.devices?.find(d => String(d.id) === part.augment);
  detail('augment', 'Augment', device, part.augmentName, inv.loadingAugments && build === inv.current ? 'Loading…' : 'No augment');
  if (cat === 'WEAPON') detail('shot', 'Shot color', inv.byId.get(part.shot), part.shotName, 'Default shot color');
  return card;
}

function garageProtectionCard(inv, modules) {
  const count = modules.filter(Boolean).length;
  const title = h('small', {}, 'Protection', h('span', {}, `${count} / ${modules.length}`));
  const slots = h('div', { class:'gp-slots' });
  for (const part of modules) {
    slots.append(h('div', { class:part ? 'gp-slot' : 'gp-slot gp-empty' },
      h('div', { class:'gp-socket' }, garagePartImage(inv, part)), part?.name || 'Empty'));
  }
  return h('div', { class:'gp-protection' }, title, slots);
}

function equipSelectedGaragePreset(p) {
  if (garagePanel !== p || p.busy || garageSaveDialog) return;
  p.el.querySelector('.gp-state .gp-primary:enabled')?.click();
}

function garagePresetSearch(p) {
  const label = 'Search presets or equipment';
  const input = p.search = h('input', { 'data-tk-input':'', 'aria-label':label, placeholder:label,
    autocomplete:'off', spellcheck:'false' });
  const clear = p.clear = h('button', { 'aria-label':'Clear search', onclick:() => input._onEscape() }, garageIcon('clear'));
  p.count = h('span', { role:'status' });
  input.oninput = () => p.filter();
  input._onEnter = () => input.blur();
  input._onEscape = () => { input.value = ''; p.filter(); input.blur(); };
  input._onKey = e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    garagePresetMove(e.key === 'ArrowUp' ? -1 : 1);
  };
  return h('div', { class:'gp-search' }, garageIcon('search'), input, p.count, clear);
}

// GearScoreStyle uses inclusive thousand-point bands and a separate top tier.
function garageScoreColor(score) {
  const colors = ['#c8c8b5', '#86cd64', '#60ff00', '#50b6ff', '#50fff5', '#be53ff', '#f3d32d', '#ff8e3c', '#ff3c6b', '#ff0000'];
  return score == null || score >= 9999 ? '' : colors[Math.max(0, Math.ceil(score / 1000) - 1)];
}

function garagePresetRail(p) {
  const { saved, inv } = p;
  const track = h('div', { class:'gp-track' });
  const badges = saved.map(() => h('strong'));
  // The server can update GS just after a mount. Refresh even filtered cards
  // without moving the carousel, changing selection or requesting a new preview.
  let lastScores;
  p.refreshScores = () => {
    const live = window.__tkNav.garageScores?.(lobbyStore());
    const signature = JSON.stringify(live || null);
    if (signature === lastScores) return;
    lastScores = signature;
    const scores = garagePresetScores(p.storage, inv, saved, live);
    badges.forEach((badge, i) => {
      const score = scores[i];
      badge.textContent = 'GS ' + (score == null ? '—' : String(score).replace(/\B(?=(\d{3})+$)/g, '\u2009'));
      badge.title = score == null ? 'Equip this preset to see its gear score' : `Gear score: ${score}`;
      badge.style.color = garageScoreColor(score);
      badge.classList.toggle('gp-best', score >= 9999);
    });
  };
  p.refreshScores();
  const cards = saved.map(({ name, build }, i) => {
    const card = h('button', { class:'gp-card', 'aria-pressed':'false',
      onclick:() => {
        if (p.busy || (p.index === i && !p.el.querySelector('.gp-confirm'))) return;
        // Keep the clicked card and scroll position stable for the second click.
        cards[p.index].setAttribute('aria-pressed', 'false');
        p.index = i;
        card.setAttribute('aria-pressed', 'true');
        drawGaragePresetPreview(p);
      },
      ondblclick:e => {
        e.stopPropagation();
        if (p.index === i) equipSelectedGaragePreset(p);
      } });
    const { WEAPON, ARMOR, DRONE, BAZOOKA, PAINT, modules } = build;
    const title = h('div', { class:'gp-card-title' }, h('em', {}, String(i + 1).padStart(2, '0')), h('b', {}, name));
    if (garageEquipped(inv, build)) {
      card.classList.add('gp-on');
      title.append(garageIcon('check'));
    }
    title.append(h('div', { class:'gp-gs' }, badges[i]));
    const paint = garagePartImage(inv, PAINT);
    paint.className = 'gp-paint';
    if (paint.tagName === 'IMG') {
      const finish = paint.cloneNode();
      finish.className = 'gp-finish';
      card.append(finish);
    }
    const gear = (part, empty) => h('div', {}, part ? garagePartImage(inv, part) : garageIcon('empty'),
      h('span', {}, part?.name || empty));
    card.append(title, h('div', { class:'gp-model' }, garagePartImage(inv, WEAPON), garagePartImage(inv, ARMOR)),
      h('div', { class:'gp-gear' }, gear(DRONE, 'No drone'), gear(BAZOOKA, 'No grenade')),
      h('div', { class:'gp-gear' }, h('div', {}, ...modules.map(part => garagePartImage(inv, part))),
        h('div', {}, paint, h('span', {}, PAINT.name))));
    return card;
  });
  const arrow = (label, icon, delta) => h('button', { class:'gp-arrow', 'aria-label':label,
    onclick:() => garagePresetMove(delta) }, garageIcon(icon));
  const prev = arrow('Previous preset', 'previous', -1), next = arrow('Next preset', 'next', 1);
  const save = h('button', { class:'gp-card gp-plus', 'data-tk-gsave':'', onclick:quickSaveGaragePreset },
    garageIcon('save'), 'Save preset');
  save.disabled = inv.loadingAugments;
  const empty = h('div', { class:'gp-no-results', role:'status' }, 'No matching presets');
  const rail = h('footer', {}, prev, track, next, empty, save);
  rail.onwheel = e => { e.preventDefault(); e.stopPropagation(); track.scrollLeft += e.deltaX || e.deltaY; };
  const fadeEdges = () => {
    track.toggleAttribute('data-more-left', track.scrollLeft > 1);
    track.toggleAttribute('data-more-right', track.scrollWidth - track.clientWidth - track.scrollLeft > 1);
  };
  track.onscroll = fadeEdges;

  // Measure the whole group with the arrows excluded, so showing them cannot
  // cause a second change of layout at the overflow threshold.
  p.resize?.disconnect();
  const fit = () => {
    const room = rail.clientWidth - 2 * parseFloat(getComputedStyle(rail).paddingLeft);
    const needed = track.scrollWidth + save.offsetWidth + parseFloat(getComputedStyle(save).marginLeft);
    prev.hidden = next.hidden = needed <= room + 1;
    const picked = cards[p.index];
    if (picked) track.scrollLeft = picked.offsetLeft - track.offsetLeft + (picked.offsetWidth - track.clientWidth) / 2;
    fadeEdges();
  };
  p.resize = new ResizeObserver(fit);
  p.resize.observe(rail);
  prev.hidden = next.hidden = true;
  // Filter the existing cards in place. Keep focus and the caret in the field,
  // and avoid requesting the same 3D preview again on every keystroke.
  p.filter = () => {
    const before = p.index;
    p.matches = garagePresetMatches(saved, p.search.value);
    if (!p.matches.includes(before)) p.index = p.matches[0] ?? -1;
    cards[before]?.setAttribute('aria-pressed', 'false');
    cards[p.index]?.setAttribute('aria-pressed', 'true');
    track.replaceChildren(...p.matches.map(i => cards[i]));
    empty.hidden = !saved.length || !!p.matches.length;
    p.clear.hidden = !p.search.value;
    p.count.textContent = p.search.value ? `${p.matches.length} / ${saved.length}` : '';
    if (rail.isConnected) {
      fit();
      if (before !== p.index) drawGaragePresetPreview(p);
    }
  };
  p.filter();
  return rail;
}

function drawGaragePresets(mode = '', message = '') {
  const p = garagePanel;
  if (!p.saved.length) p.search.value = '';
  p.search.parentElement.hidden = !p.saved.length;
  p.el.querySelector('footer')?.remove();
  p.el.append(garagePresetRail(p));
  drawGaragePresetPreview(p, mode, message);
}

function drawGaragePresetPreview(p, mode = '', message = '') {
  const { el, saved, index, inv } = p, selected = saved[index];
  p.search.disabled = p.clear.disabled = !!mode;
  const build = selected?.build || inv.current;
  const button = (text, onclick, cls = 'gp-action') => h('button', { class:cls, onclick }, text);
  const note = text => h('div', { class:'gp-note' }, text);
  const left = h('aside', {}, garagePartCard(inv, build, 'WEAPON'), garagePartCard(inv, build, 'ARMOR'));
  const right = h('aside', { class:'gp-right' },
    ...['DRONE', 'BAZOOKA', 'PAINT'].map(cat => garagePartRow(inv, build, cat)), garageProtectionCard(inv, build.modules));

  const name = selected?.name || 'Current setup';
  const heading = h('div', { class:'gp-heading' },
    h('div', { class:'gp-index' }, selected ? `PRESET ${String(index + 1).padStart(2, '0')}` : 'EQUIPPED'),
    h('strong', { class:name.length > 19 ? 'gp-name gp-long' : 'gp-name' }, name));
  if (inv.loadingAugments) {
    heading.append(note('Loading augments…'));
    p.view.replaceChildren(left, right, heading);
    return;
  }
  const state = h('div', { class:'gp-state' });
  const error = h('div', { class:'gp-note gp-error', role:'status' }, message);
  const persist = (list, next) => {
    try { localStorage.setItem(p.storage, JSON.stringify(list)); }
    catch { error.textContent = 'Could not save your presets on this device.'; return; }
    p.saved = list;
    p.index = next;
    drawGaragePresets();
  };
  const update = entry => {
    const list = saved.slice();
    list[index] = entry;
    if (!garagePresetMatches([entry], p.search.value).length) p.search.value = '';
    persist(list, index);
  };
  let plan;
  try { plan = garagePlan(inv, build); } catch (e) { error.textContent = e.message; }

  if (mode && selected) {
    const cancel = button('Cancel', () => drawGaragePresets());
    const confirm = h('div', { class:'gp-confirm' });
    if (mode === 'rename') {
      const save = button('Save name', null, 'gp-action gp-accept gp-primary');
      confirm.append(garageNameField(saved, index, build, save, error, update), h('div', { class:'gp-tools' }, cancel, save));
    } else {
      const del = mode === 'delete';
      const action = button(del ? 'Delete' : 'Replace', () => {
        if (del) persist(saved.filter((_, i) => i !== index), Math.max(0, index - 1));
        else update({ name:selected.name, build:inv.current });
      }, del ? 'gp-action gp-danger' : 'gp-action gp-accept');
      confirm.append(note(del ? 'Delete this preset?' : `Replace with your equipped ${inv.current.WEAPON.name} / ${inv.current.ARMOR.name} setup?`),
        h('div', { class:'gp-tools' }, cancel, action));
    }
    heading.append(confirm);
  } else if (selected) {
    const edit = (icon, label) => h('button', { class:icon === 'delete' ? 'gp-action gp-danger' : 'gp-action',
      onclick:() => drawGaragePresets(icon) }, garageIcon(icon), label);
    heading.append(h('div', { class:'gp-tools' }, edit('rename', 'Rename'), edit('update', 'Update'), edit('delete', 'Delete')));
    const equip = button(!plan ? 'Unavailable' : plan.steps.length ? 'Equip preset' : 'Equipped', async () => {
      if (p.busy || garagePanel !== p) return;
      p.busy = true;
      equip.textContent = 'Equipping…';
      p.search.disabled = true;
      for (const b of el.querySelectorAll('button')) b.disabled = true;
      let failed = '';
      try { await applyGarageBuild(build, () => garagePanel === p && gameScreen(lobbyStore()) === p.screen); }
      catch (e) { failed = e.message; }
      if (garagePanel !== p) return;
      p.busy = false;
      try { p.inv = readGarageInventory(); } catch (e) { closeGaragePresets(); toast(failed || e.message, 4000); return; }
      drawGaragePresets('', failed);
    }, plan ? 'gp-primary' : 'gp-primary gp-unavailable');
    equip.prepend(garageIcon(!plan ? 'empty' : plan.steps.length ? 'equip' : 'check'));
    equip.disabled = !plan?.steps.length;
    if (!equip.disabled) equip.setAttribute('aria-keyshortcuts', 'Space');
    state.append(equip);
    if (plan?.steps.some(([kind]) => kind === 'skin')) heading.append(note('The model shows the currently installed skins. Equip to apply the saved skins.'));
  }
  heading.append(error);
  p.view.replaceChildren(left, right, heading, state);
  if (mode === 'rename') heading.querySelector('input').focus();
  if (!mode) garageShowTank(plan ? plan.preview : Object.values(inv.mounted));
}

// Keep native item shortcuts (especially Enter to buy/upgrade) off the hidden
// page. Typing a name must never reach garage shortcuts.
window.addEventListener('keydown', e => {
  if (garageSaveDialog) {
    e.stopImmediatePropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape') { e.preventDefault(); garageSaveDialog.close(); }
    else if (e.key === 'Enter' && e.target === garageSaveDialog.input) { e.preventDefault(); garageSaveDialog.save.click(); }
    return;
  }
  const p = garagePanel;
  if (!p) {
    if (!['KeyQ', 'KeyE'].includes(e.code) || e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || keyWait || numKeyBusy()) return;
    if (shortcutFocus()?.matches('input,textarea,select,[contenteditable=true]') || !document.querySelector('[data-tk-gbar]') || !garagePresetEdge(e.code === 'KeyQ')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    openGaragePresets();
    return;
  }
  if (numKeyBusy() || /^F\d+$/.test(e.code) || e.altKey || e.metaKey) return;
  // Use the shared search shortcut and text field handlers, including IME and Escape.
  if (e.target === p.search || (!p.busy && p.saved.length && !p.search.disabled &&
    wheelKeyIs(e, ownKey('searchKey', { code:'KeyF', ctrl:true })))) return;
  e.stopImmediatePropagation();
  if (p.busy) { e.preventDefault(); return; }
  if (e.target.tagName === 'INPUT' && e.code !== 'Escape') {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); p.el.querySelector('.gp-primary')?.click(); }
    return;
  }
  const button = p.el.contains(e.target) && e.target.tagName === 'BUTTON';
  if (e.code === 'Space' && (!button || e.target.matches('.gp-track [aria-pressed=true], .gp-state .gp-primary'))) {
    if (e.isComposing || e.keyCode === 229 || shortcutFocus()?.matches('input,textarea,select,[contenteditable=true]')) return;
    e.preventDefault();
    if (!e.repeat && !e.ctrlKey && !e.shiftKey) equipSelectedGaragePreset(p);
    return;
  }
  if (e.code === 'Tab' || (button && ['Enter', 'Space'].includes(e.code))) return;
  e.preventDefault();
  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') garagePresetMove(e.code === 'ArrowLeft' ? -1 : 1);
  else if (!e.repeat && (e.code === 'KeyQ' || e.code === 'KeyE')) garagePresetTab(e.code === 'KeyQ' ? 6 : 0);
  else if (!e.repeat && ['KeyZ', 'Escape'].includes(e.code)) {
    if (p.screen === 'Garage') closeGaragePresets();
    else document.querySelector('.BreadcrumbsComponentStyle-backButton')?.click();
  }
}, true);
window.addEventListener('click', e => {
  if (!garagePanel || !e.target.closest?.('.BreadcrumbsComponentStyle-backButton')) return;
  if (garagePanel.busy || garagePanel.screen === 'Garage') { e.preventDefault(); e.stopImmediatePropagation(); }
  if (!garagePanel.busy) closeGaragePresets();
}, true);
