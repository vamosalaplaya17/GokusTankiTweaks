/*
 * Runs the page's recorder (src/page/185-replay-record.js) without the game: its clock, the match history's entry (hud._match) and the
 * game's buffers are made up here. A test feeds packets and gets what the page sends to main.js.
 */
const assert = require('node:assert/strict');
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

/** A recorder with what it sends to main, and seconds going by. */
function play(settings) {
  const sent = [], rec = recorder({ settings, send: (ch, d) => { assert.equal(ch, 'tk:replay-data'); sent.push(d); } });
  const sec = (n = 1) => { for (let i = 0; i < n; i++) { rec.clock.now += 1000; rec.recTick(); } };
  /** The records of one file as main would write them. */
  const file = (key) => require('../../src/replays').records(Buffer.concat(sent.filter((d) => d.key === key).map((d) => Buffer.from(d.bytes))));
  return { rec, sent, sec, file };
}

// A single connection with two Continue clicks. Each round has one more kill.
function threeRounds() {
  const { FINISH } = require('../../src/replay-tape');
  const battle = {}, hist = new Map(), id = '2aaaaabafef60001';
  const { rec, sec, sent } = play();
  const keys = [0, 1, 2].map(i => id + '-' + (1.7e12 + i * 100000));
  const command = (obj, method) => rec.packetIn(battle, Buffer.from(obj + method + 'ffffffff80000001', 'hex'), [{ obj, method, at: 16 }]);
  const camera = () => rec.recCam({ x: rec.clock.now, y: 1, z: 2 }, { x: 0, y: 0, z: 0 }, 1);
  rec.open(battle, id);
  rec.packetIn(battle, Buffer.from(BATTLE));
  for (const [i, key] of keys.entries()) {
    if (i) command(id, '78da1f38696374f4');
    camera();
    rec.hud._match = { key, id, start: 1.7e12 + rec.clock.now, result: null };
    sec();
    for (let k = 0; k <= i; k++) { command('0000000000001234', '30a02c532861ceb5'); sec(); }
    camera();
    sec(125);
    command(id, FINISH);
    rec.hud._match.result = 'win';
    hist.set(key, { key, start: rec.hud._match.start, end: 1.7e12 + rec.clock.now, result: 'win', place: i + 1, of: 4, my: { dealt: 100 + i } });
    sec();
    camera();
    sec(i === 1 ? 30 : 2); // both sides of the recorder's ten-second tail
  }
  rec.hud._match = null;
  sec();
  return { keys, hist, sent };
}
module.exports = { recorder, BATTLE, play, threeRounds };
