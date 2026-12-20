/*
 * Runs the page's recorder (src/page/185-replay-record.js) without the game: its clock, the match history's entry (hud._match) and the
 * game's buffers are made up here. A test feeds packets and gets what the page sends to main.js.
 */
const fs = require('fs');
const path = require('path');

const PART = path.join(__dirname, '..', '..', 'src', 'page', '185-replay-record.js');
const BATTLE = [0x66, 0xb7, 0x1f, 0xab, 0x73, 0x66, 0xf2, 0x5d];

function recorder({ settings = { replays: true, matchHistory: true }, send = () => {} } = {}) {
  const clock = { now: 1000 };
  const window = { addEventListener: (n, f) => { window[`on${n}`] = f; }, __tkVec: ['x', 'y', 'z'], __tkTank: { pos: 'pos', rot: 'rot', quat: ['w', 'x', 'y', 'z'], turn: 'turn', up: 'up' },
    __tkRec: { data: 'data', map: 'map', bits: 'bits', mask: 'mask', buffer: 'buffer', offset: 'offset', pos: 'pos', limit: 'limit', id: 'id', space: 'space', battle: BATTLE } };
  const hud = { _match: null }, document = { fps: [], querySelectorAll: (s) => (s === '.BattleHudFpsComponentStyle-value' ? document.fps : []) }; // (document.fps: the FPS & ping box's two value fields)
  // (the Keep notice's asking and timer: nothing here)
  const heard = {}, toasts = []; // (heard: what main.js can tell the page, by channel; toasts: what the page said)
  const fns = new Function('hud', 'settings', 'ipcRenderer', 'performance', 'window', 'document', 'setInterval', 'toast', `${fs.readFileSync(PART, 'utf8')}\nreturn { REC, recTick, recCam, REC_MOVE, REC_LOADED, REC_SHOOTERS, recKeys, recMode };`)(
    hud, settings, { send: (ch, d) => send(ch, d), on: (ch, f) => { heard[ch] = f; }, invoke: () => new Promise(() => {}) }, { now: () => clock.now, timeOrigin: 1.7e12 }, window, document, () => 0, (t) => toasts.push(t));
  const long = (hex) => ({ lo: parseInt(hex.slice(8), 16) | 0, hi: parseInt(hex.slice(0, 8), 16) | 0 });
  /** A packet as the game holds it (data sits somewhere inside a bigger buffer, like there). */
  const buffer = (data, bits = 0, map = []) => {
    const b = new Uint8Array(data.length + 24).fill(0xee); b.set(data, 16);
    const mask = new Uint8Array(((bits + 7) >> 3) + 3); mask.set([...map].slice(0, (bits + 7) >> 3));
    return { data: { buffer: b.buffer, offset: 12, pos: 4, limit: 4 + data.length }, map: { bits, mask } };
  };
  return {
    ...fns, hud, settings, window, document, clock, BATTLE, heard, toasts,
    /** A packet in; cmds = its commands: [{ obj, method (hex), at (where its arguments start) }]. */
    packetIn(conn, data, cmds = [], bits, map) {
      const e = buffer(data, bits, map);
      hud.recPacket(0, conn, e);
      for (const c of cmds) { e.data.pos = 4 + c.at; hud.recCommand({ id: () => long(c.obj), space: () => conn }, long(c.method), e); }
      new Uint8Array(e.data.buffer).fill(0xdd); // (the game uses its buffers again)
    },
    packetOut(conn, data, bits, map) { hud.recPacket(1, conn, buffer(data, bits, map)); },
    open(conn, id) { const b = Buffer.alloc(41, 0xaa); b[0] = 3; Buffer.from(id, 'hex').copy(b, 33); hud.recPacket(1, conn, buffer(b)); },
  };
}
module.exports = { recorder, BATTLE };
