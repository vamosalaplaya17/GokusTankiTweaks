/*
 * What 0.2.25 added to main.js around the window: the end screen's screenshot, the taskbar flash, the sound off in the
 * background, the own background picture. Run in the sandbox (temp folders, fake windows).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { load } = require('./sandbox.js');

const picture = (width, height = 100) => ({ isEmpty: () => !width, getSize: () => ({ width, height }), toPNG: () => Buffer.from(`PNG ${width}`), toJPEG: (q) => Buffer.from(`JPEG ${width} ${q}`),
  resize: (o) => picture(o.width, Math.round(height * o.width / width)) });

/** main.js with game windows (ids given) and one other window (id 99, the profile window); focus(id | null) = in front. */
function client(ids = [1]) {
  let front = null;
  const shown = [], asked = [];
  const st = { file: null, shot: picture(1920) };
  const win = (id) => {
    const w = { id, flashes: [], muted: false, gone: false, isDestroyed: () => w.gone, isFocused: () => front === w, flashFrame: (on) => w.flashes.push(on) };
    w.webContents = { id, isDestroyed: () => w.gone, isAudioMuted: () => w.muted, setAudioMuted: (m) => { w.muted = m; }, send: (ch, arg) => { (w.got = w.got || []).push(ch); w.arg = arg; } };
    return w;
  };
  const wins = new Map([...ids, 99].map((id) => [id, win(id)]));
  const s = load('src/main.js', { expose: ['partOfWc', 'replayWindow', 'syncReplayFocus'], electron: {
    BrowserWindow: { getAllWindows: () => [...wins.values()], getFocusedWindow: () => front, fromWebContents: (wc) => wins.get(wc.id) || null },
    shell: { showItemInFolder: (f) => shown.push(f) },
    dialog: { showOpenDialog: async (_w, o) => { asked.push(o); return st.file ? { canceled: false, filePaths: [st.file] } : { canceled: true, filePaths: [] }; } },
  } });
  for (const id of ids) s.fns.partOfWc.set(id, 'default');
  const page = (id, url) => { const e = s.page(id, url); e.sender.capturePage = async () => st.shot; return e; };
  const focus = (id) => {
    const was = front;
    front = id == null ? null : wins.get(id);
    if (was) s.app('browser-window-blur', {}, was);
    if (front) s.app('browser-window-focus', {}, front);
    s.flush();
  };
  return { s, st, w: (id) => wins.get(id), page, focus, shown, asked };
}
const OTHER = 'https://example.com/';

test('screenshot: a PNG in its folder, names a file can have, never one over another, only for the game', async () => {
  const { s, st, page, shown } = client();
  try {
    const pg = page(1);
    const a = await s.invoke('tk:shot', pg, 'Tanki Island CTF 2026-12-06 21-14-05');
    assert.equal(path.basename(a.file), 'Tanki Island CTF 2026-12-06 21-14-05.png');
    assert.equal(path.basename(path.dirname(a.file)), "Goku's Tanki Tweaks");
    assert.equal(fs.readFileSync(a.file, 'utf8'), 'PNG 1920');
    assert.deepEqual(s.fake.sent, [[1, 'tk:shot-taken', `data:image/jpeg;base64,${Buffer.from('JPEG 240 85').toString('base64')}`]], 'the small one for the card');
    const b = await s.invoke('tk:shot', pg, 'Tanki Island CTF 2026-12-06 21-14-05');
    assert.equal(path.basename(b.file), 'Tanki Island CTF 2026-12-06 21-14-05 (2).png');
    // (a name can't leave the folder)
    const c = await s.invoke('tk:shot', pg, '..\\..\\x/y:z*?"<>|\n1');
    assert.equal(path.dirname(c.file), path.dirname(a.file));
    assert.doesNotMatch(path.basename(c.file), /[\\/:*?"<>|\n]/);
    assert.equal(path.basename((await s.invoke('tk:shot', pg, '')).file), 'Tanki.png');
    assert.ok(path.basename((await s.invoke('tk:shot', pg, 'x'.repeat(500))).file).length < 120);
    // Show: only files of that folder that are there
    s.send('tk:shot-show', pg, a.file);
    s.send('tk:shot-show', pg, path.join(s.paths.userData, 'hud-settings.json'));
    s.send('tk:shot-show', pg, path.join(path.dirname(a.file), 'none.png'));
    s.send('tk:shot-show', pg, { evil: 1 });
    s.send('tk:shot-show', page(1, OTHER), a.file);
    assert.deepEqual(shown, [a.file]);
    assert.equal(await s.invoke('tk:shot', page(1, OTHER), 'x'), null, 'another site');
    st.shot = picture(0);
    assert.equal(await s.invoke('tk:shot', pg, 'empty'), null, 'nothing captured: no file');
    assert.ok(!fs.existsSync(path.join(path.dirname(a.file), 'empty.png')));
  } finally { s.cleanup(); }
});

test('results screenshots frame the panel at the original resolution and ease off for tall scoreboards', async () => {
  const { s, st, page } = client();
  try {
    const crops = [];
    st.shot = picture(1920, 1080);
    st.shot.crop = rect => {
      crops.push({ ...rect });
      return { resize: ({ width, height }) => ({
        ...picture(width, height), toPNG: () => Buffer.from(`zoom ${width}x${height}`),
        resize: ({ width }) => ({ toJPEG: () => Buffer.from(`thumb ${width}`) }),
      }) };
    };
    const shoot = async frame => {
      const pg = page(1), calls = [];
      pg.sender.capturePage = async rect => { calls.push(rect && { ...rect }); return rect ? picture(1, 1) : st.shot; };
      const saved = s.invoke('tk:shot', pg, 'Battle', frame);
      await Promise.resolve();
      s.flush();
      const { file } = await saved;
      assert.deepEqual(calls, [{ x: 0, y: 0, width: 1, height: 1 }, undefined]);
      return fs.readFileSync(file, 'utf8');
    };
    const panel = { left: .2, right: .8, top: .15, bottom: .75 };
    assert.equal(await shoot(panel), 'zoom 1920x1080');
    assert.deepEqual(crops[0], { x: 192, y: 54, width: 1536, height: 864 });
    assert.equal(s.fake.sent[0][2], `data:image/jpeg;base64,${Buffer.from('thumb 240').toString('base64')}`);
    await shoot({ ...panel, top: .01, bottom: .9 });
    assert.equal(crops[1].y, 0);
    assert.ok(crops[1].height >= .93 * 1080 && crops[1].height < 1080);
    assert.equal(await shoot({ ...panel, top: .01, bottom: .99 }), 'PNG 1920');
    assert.equal(await shoot({ ...panel, right: NaN }), 'PNG 1920');
    assert.equal(crops.length, 2);
  } finally { s.cleanup(); }
});

test('taskbar flash: only in the background, off with flashAway, over once the window is in front', () => {
  const { s, w, page, focus } = client([1, 2]);
  try {
    const pg = page(1);
    focus(1);
    w(1).flashes.length = 0;
    s.send('tk:attention', pg, 'invitation');
    assert.deepEqual(w(1).flashes, [], 'in front: nothing');
    focus(null);
    s.send('tk:attention', pg, 'invitation');
    assert.deepEqual(w(1).flashes, [true]);
    assert.deepEqual(w(2).flashes, [], 'the window it happened in');
    s.send('tk:attention', page(1, OTHER), 'invitation');
    assert.equal(w(1).flashes.length, 1, 'another site');
    focus(1);
    assert.deepEqual(w(1).flashes, [true, false]);
    focus(null);
    s.send('tk:settings-set', pg, { flashAway: false });
    s.send('tk:attention', pg, 'invitation');
    assert.equal(w(1).flashes.length, 2, 'switched off');
  } finally { s.cleanup(); }
});

test('only a focused replay signals the game windows, including after reload and on focus loss', () => {
  const { s, w, focus } = client([1, 2]);
  try {
    s.fns.replayWindow.is = x => x === w(99);
    const sent = [];
    for (const id of [1, 2, 99]) w(id).webContents.send = (channel, on) => {
      if (channel === 'tk:replay-front') sent.push([id, on]);
    };
    focus(1); focus(null);
    assert.deepEqual(sent, []);
    focus(99);
    assert.deepEqual(sent.splice(0), [[1, true], [2, true]]);
    s.fns.syncReplayFocus(w(1), true, true);
    assert.deepEqual(sent.splice(0), [[1, true]]);
    focus(2);
    assert.deepEqual(sent.splice(0), [[1, false], [2, false]]);
    focus(99); focus(null);
    assert.deepEqual(sent, [[1, true], [2, true], [1, false], [2, false]]);
  } finally { s.cleanup(); }
});

test('mute in the background: off by default, every game window but the one in front, the profile window counts as its game', () => {
  const { s, w, page, focus } = client([1, 2]);
  const muted = () => [w(1).muted, w(2).muted];
  try {
    focus(1); focus(null);
    assert.deepEqual(muted(), [false, false], 'the default: never muted');
    s.send('tk:settings-set', page(1), { muteAway: true });
    s.flush();
    assert.deepEqual(muted(), [true, true], 'switched on while in the background: at once');
    focus(1);
    assert.deepEqual(muted(), [false, true]);
    focus(2);
    assert.deepEqual(muted(), [true, false], 'the other account in front');
    focus(99);
    assert.deepEqual(muted(), [true, false], 'the profile window: the game window it was opened from goes on');
    assert.equal(w(99).muted, false, 'not a game window: left alone');
    focus(null);
    assert.deepEqual(muted(), [true, true]);
    s.send('tk:settings-set', page(1), { muteAway: false });
    s.flush();
    assert.deepEqual(muted(), [false, false], 'switched off: sound back');
    w(2).gone = true;
    focus(1); // (a closed window: no error)
  } finally { s.cleanup(); }
});

test('own background: picked (the page makes the JPEG), kept with the part shown, told to every game window, removed; a wrong file says so', async () => {
  const { s, st, w, page, asked } = client([1, 2]);
  const file = (n) => path.join(s.paths.userData, n);
  const put = (name, head) => { fs.writeFileSync(file(name), Buffer.from(head, 'latin1')); return file(name); };
  const JPG = Buffer.from('\u00ff\u00d8\u00ff picture', 'latin1'), MID = { x: 0.5, y: 0.5, z: 1 };
  const get = async (pg) => { const r = await s.invoke('tk:bg-get', pg); return r && { b: Buffer.from(r.url.split(',')[1], 'base64').toString('latin1'), pos: { ...r.pos } }; };
  try {
    const pg = page(1);
    assert.equal(await get(pg), null, 'none');
    assert.equal(await s.invoke('tk:bg-pick', pg), null, 'cancelled');
    for (const [n, head] of [['a.jpg', '\u00ff\u00d8\u00ff\u00e0'], ['a.png', '\u0089PNG'], ['a.webp', 'RIFF1234WEBPVP8 '], ['a.avif', '1234ftypavif'], ['a.gif', 'GIF89a'], ['a.bmp', 'BM1234']]) {
      st.file = put(n, head);
      assert.equal(Buffer.from((await s.invoke('tk:bg-pick', pg)).bytes).toString('latin1'), head, n);
    }
    // (an iPhone's HEIC: the browser can't read it; a text file named .jpg never reaches the page)
    for (const f of [put('b.heic', '1234ftypheic'), put('notes.jpg', 'a secret'), file('gone.png')]) {
      st.file = f;
      const r = await s.invoke('tk:bg-pick', pg);
      assert.match(r.error, /JPG, PNG, WEBP/);
      assert.equal(r.bytes, undefined);
    }
    assert.equal(await get(pg), null, 'picking alone keeps nothing');
    assert.equal((await s.invoke('tk:bg-save', pg, new Uint8Array(JPG))).ok, true);
    assert.deepEqual(await get(pg), { b: JPG.toString('latin1'), pos: MID });
    assert.deepEqual([w(1).got, w(2).got, w(99).got], [['tk:bg'], ['tk:bg'], undefined], 'all game windows');
    for (const x of [new Uint8Array(Buffer.from('MZ no picture')), 'text', null]) assert.equal(await s.invoke('tk:bg-save', pg, x), null);
    assert.equal((await get(pg)).b, JPG.toString('latin1'), 'the old one stays');
    // the part shown: kept, the other windows follow, nonsense gets into range
    s.send('tk:bg-pos', pg, { x: 0.2, y: 1, z: 1.5 });
    assert.deepEqual((await get(pg)).pos, { x: 0.2, y: 1, z: 1.5 });
    assert.deepEqual([w(1).got.length, w(2).got[1], { ...w(2).arg }], [1, 'tk:bg-pos', { x: 0.2, y: 1, z: 1.5 }]);
    s.send('tk:bg-pos', pg, { x: -4, y: 'a', z: 99 });
    assert.deepEqual((await get(pg)).pos, { x: 0, y: 0.5, z: 3 });
    await s.invoke('tk:bg-save', pg, new Uint8Array(JPG));
    assert.deepEqual((await get(pg)).pos, MID, 'a new picture starts in the middle');
    s.send('tk:bg-pos', pg, { x: 0, y: 0, z: 2 });
    // another site: nothing, not even the question
    const n = asked.length, bad = page(1, OTHER);
    assert.equal(await s.invoke('tk:bg-pick', bad), null);
    assert.equal(await s.invoke('tk:bg-get', bad), null);
    assert.equal(await s.invoke('tk:bg-save', bad, new Uint8Array(JPG)), null);
    assert.equal(await s.invoke('tk:bg-remove', bad), false);
    s.send('tk:bg-pos', bad, MID);
    assert.equal((await get(pg)).pos.z, 2);
    assert.equal(asked.length, n);
    assert.equal(await s.invoke('tk:bg-remove', pg), true);
    assert.deepEqual([fs.existsSync(file('background.jpg')), fs.existsSync(file('background.json'))], [false, false]);
    assert.equal(await get(pg), null);
    assert.equal(await s.invoke('tk:bg-remove', pg), true, 'none there: fine');
  } finally { s.cleanup(); }
});
