/*
 * "Still there?" (0.2.25, src/freeze.js): main asks every 2 s, the page answers at once whether a frame was drawn since the
 * last question. Not from the timed timers: this must not cost anything (one frame request per question).
 */
let aliveDrew = true;
/** The game's version as it shows it at the window's bottom ("VER: 51acb2c1 UPD: 850 SRV: EU 5"; never its UID), for a crash log. */
let aliveInfo = '';
function aliveVersion() {
  const t = [...document.querySelectorAll('.ClientInfoComponentStyle-parameterText')].map((x) => x.textContent.trim()).filter((x) => /^(VER|UPD|SRV): /.test(x));
  if (t.length) aliveInfo = t.join(' ').slice(0, 60);
  return aliveInfo;
}
ipcRenderer.on('tk:ping', (_e, n) => {
  ipcRenderer.send('tk:pong', { n, drew: aliveDrew, visible: document.visibilityState === 'visible', battle: !!PERF.battle, info: aliveVersion() });
  aliveDrew = false;
  window.requestAnimationFrame(() => { aliveDrew = true; });
});
ipcRenderer.send('tk:pong', { n: 0 });
