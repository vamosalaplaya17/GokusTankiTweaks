/*
 * Record battles: Never / Manual / Always (0.3.1, his wish 2026-12-10). The store's waiting files (Manual: .tkpending until Keep / Discard), Always' filters
 * (main.js decide), Unlimited, the replays' folder moving along, and the page's side (the mode from the old switch, F8's rows).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const R = require('../../src/replays.js');
const { recorder } = require('./replay-harness.js');
const { code } = require('../../scripts/build-preload.js');

const HEX = '2aaaaabafef60001', HEX2 = '2aaaaabafef60002';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tk-keep-'));
const files = (dir) => { try { return fs.readdirSync(dir).sort(); } catch { return []; } };
const ENTRY = { map: 'Sandbox', mode: 'CTF', result: 'win', players: [{ name: 'Me', score: 10, me: true }] };
/** A store in dir that decides with how(); told: how often the waiting list changed. */
function storeIn(dir, how = () => 'keep', over = {}) {
  const st = { told: 0, logs: [] };
  return Object.assign(st, R.store({ dir: () => dir, log: (...a) => st.logs.push(a.join(' ')), entry: () => ENTRY, limit: () => 0, decide: (e, wc) => how(e, wc), told: () => { st.told++; }, ...over }));
}
const rec = (s, key, wc = 7) => s.data(wc, { key, first: true, at: 1, from: 1, end: 2, bytes: new Uint8Array(Buffer.alloc(500, 3)) }, {});
const end = (s, key, wc = 7) => s.data(wc, { key, over: true, end: 3, bytes: new Uint8Array(0) });

test('short writes, a full disk and recovery on Continue preserve completed frames and Manual choice', () => {
  const dir = tmp(), warnings = [];
  try {
    let remaining = Infinity;
    const s = storeIn(dir, () => 'ask', {
      failed: (...args) => warnings.push(args),
      write(fd, buf, off, len, pos) {
        if (!remaining) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
        const n = fs.writeSync(fd, buf, off, Math.min(7, len, remaining), pos);
        remaining -= n;
        return n;
      },
    });
    const k = HEX + '-1700000000001', next = HEX + '-1700000000002';
    remaining = 2;
    assert.equal(rec(s, k), false);
    assert.deepEqual(files(dir), []);
    assert.equal(s.busy(), false);
    remaining = Infinity;
    rec(s, k);
    remaining = 9;
    for (let i = 0; i < 2; i++) s.data(7, { key: k, bytes: new Uint8Array(300) });
    end(s, k);
    assert.deepEqual(warnings, [[7, k, 'full', true]]);
    assert.equal(s.busy(), false);
    assert.equal(s.keep(k, 'keep'), 'kept');
    const read = key => R.read(fs.readFileSync(s.byName(key)));
    assert.deepEqual(read(k).raw, Buffer.alloc(500, 3));
    assert.equal(read(k).cut, false, 'no torn frame left behind');
    assert.ok(!read(k).meta.end);
    remaining = Infinity;
    rec(s, next); end(s, next);
    assert.equal(s.keep(next, 'keep'), 'kept');
    assert.equal(read(next).meta.end, 3);
    assert.deepEqual(read(next).raw, Buffer.alloc(500, 3));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('Manual prompts, keeps and next-battle cleanup follow the recording account across windows and restarts', () => {
  const dir = tmp();
  try {
    const accounts = { 7: 'a1', 8: 'b2', 9: 'a1' };
    const open = () => storeIn(dir, () => 'ask', { account: wc => accounts[wc] });
    const k = HEX + '-1700000000001', next = HEX2 + '-1700000000002';
    const s = open();
    s.data(7, { key: k, first: true, at: 1, bytes: new Uint8Array(100) }, { acc: 'a1' });
    assert.equal(s.keep(k, 'keep', 0, 8), 'gone');
    end(s, k, 7);
    accounts[7] = 'b2';
    assert.deepEqual(s.pending(7), []);
    assert.deepEqual(s.pending(9).map(x => x.key), [k]);
    assert.equal(s.keep(k, 'drop', 0, 7), 'gone');
    rec(s, next, 7); end(s, next, 7);
    assert.deepEqual(s.pending(7).map(x => x.key), [next]);
    const reopened = open();
    assert.deepEqual(reopened.pending(8).map(x => x.key), [next]);
    assert.equal(reopened.keep(k, 'keep', 0, 9), 'kept');
    assert.equal(reopened.keep(k, 'undo', 0, 8), 'gone');
    assert.deepEqual(reopened.keys(), [k]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('replays, Manual: a finished recording waits (never listed, never played) until Keep / Discard; the end screen\'s keep while recording keeps it as it ends, and can be taken back', () => {
  const dir = tmp();
  try {
    const s = storeIn(dir, () => 'ask'), k1 = `${HEX}-1700000000001`, k2 = `${HEX}-1700000000002`;
    rec(s, k1); end(s, k1);
    assert.deepEqual(files(dir), [`${k1}.tkpending`]);
    assert.deepEqual(s.pending(), [{ name: k1, key: k1 }]);
    assert.deepEqual(s.keys(), [], 'not in the match history');
    assert.equal(s.byName(k1), null, 'not in the manager');
    assert.ok(s.told >= 1);
    assert.equal(s.keep(k1, 'keep'), 'kept');
    assert.deepEqual(files(dir), [`${k1}.tkreplay`]);
    assert.deepEqual(s.pending(), []);
    // (kept on the end screen while it's still recorded: kept as it ends; again = back to waiting)
    rec(s, k2);
    assert.equal(s.keep(k2, 'keep'), 'later');
    end(s, k2);
    assert.ok(files(dir).includes(`${k2}.tkreplay`), 'kept as it ended');
    assert.equal(s.keep(k2, 'undo'), 'waits');
    assert.ok(files(dir).includes(`${k2}.tkpending`));
    assert.equal(s.keep(k1, 'undo'), 'waits', 'kept from waiting in this session: the button can take it back too');
    assert.equal(s.keep(k2, 'drop'), 'gone');
    assert.deepEqual(files(dir), [`${k1}.tkpending`]);
    for (const bad of ['../x', '', null, `${k1}.tkpending`]) assert.equal(s.keep(bad, 'keep'), 'gone', String(bad));
    assert.equal(s.keep(k1, 'nonsense'), 'gone');
    assert.deepEqual(files(dir), [`${k1}.tkpending`]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('replays, Manual: what waits goes when the next battle starts (another round of the same battle waits on), and at the client\'s start / end', () => {
  const dir = tmp();
  try {
    const s = storeIn(dir, () => 'ask'), a1 = `${HEX}-1700000000001`, a2 = `${HEX}-1700000000002`, b1 = `${HEX2}-1700000000003`;
    rec(s, a1); end(s, a1);
    rec(s, a2);
    assert.deepEqual(s.pending().map((p) => p.key), [a1], 'the next round of the same battle: still asked about');
    end(s, a2);
    rec(s, b1);
    assert.deepEqual(s.pending(), [], 'another battle began: the earlier ones go');
    assert.deepEqual(files(dir), [`${b1}.tkreplay`]);
    end(s, b1);
    // (a file named like one but not one of ours stays)
    fs.writeFileSync(path.join(dir, 'notes.tkpending'), 'x');
    assert.equal(s.dropPending(), 1);
    assert.deepEqual(files(dir), ['notes.tkpending']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('replays, Always: decide() drops a battle it shouldn\'t keep; Keep: a waiting name taken there gets ~n; limit 0 = Unlimited (nothing deleted)', () => {
  const dir = tmp();
  try {
    let how = 'drop';
    const s = storeIn(dir, () => how), k = `${HEX}-1700000000001`;
    rec(s, k); end(s, k);
    assert.deepEqual(files(dir), [], 'dropped');
    assert.match(s.logs.join('\n'), /not saved/);
    how = 'keep';
    for (let i = 0; i < 3; i++) { rec(s, k); end(s, k); }
    assert.equal(files(dir).length, 3, 'no limit: all three stay');
    how = 'ask';
    rec(s, `${HEX}-1700000000009`); end(s, `${HEX}-1700000000009`);
    fs.writeFileSync(path.join(dir, `${HEX}-1700000000009.tkreplay`), 'already there');
    assert.equal(s.keep(`${HEX}-1700000000009`, 'keep'), 'kept');
    assert.ok(files(dir).includes(`${HEX}-1700000000009~2.tkreplay`));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('replays: the folder moves along (the waiting ones too), not while recording, never over files of the same name, all or nothing', async () => {
  const a = tmp(), b = tmp();
  try {
    let dir = a;
    const s = storeIn(a, () => 'keep', { dir: () => dir }), k = `${HEX}-1700000000001`, k2 = `${HEX}-1700000000002`;
    rec(s, k); end(s, k);
    rec(s, `${HEX2}-1700000000005`);
    await assert.rejects(s.move(b), /Not while/);
    assert.equal(s.busy(), true);
    end(s, `${HEX2}-1700000000005`);
    fs.writeFileSync(path.join(a, `${k2}.tkpending`), 'x');
    const to = path.join(b, 'Replays');
    const steps = [];
    assert.equal(await s.move(to, (d, all) => steps.push(`${d}/${all}`)), 3);
    assert.deepEqual(steps, ['1/3', '2/3', '3/3']);
    assert.deepEqual(files(a), []);
    assert.equal(files(to).length, 3);
    dir = to;
    assert.equal(await s.move(to), 0, 'the same folder: nothing');
    // (files of the same name there: nothing moves)
    fs.writeFileSync(path.join(a, `${k}.tkreplay`), 'x');
    await assert.rejects(s.move(a), /same names/);
    assert.equal(files(to).length, 3);
  } finally { fs.rmSync(a, { recursive: true, force: true }); fs.rmSync(b, { recursive: true, force: true }); }
});

// The review of 2026-12-10 (notes/replay.md "Stage 6" REVIEW): each of these lost or stranded a replay before
test('replays, Manual, two account windows: another window\'s battle doesn\'t throw away what this one still asks about; its own next battle does, and anybody\'s once its window is gone', () => {
  const dir = tmp();
  try {
    const here = new Set([1, 2]);
    const s = storeIn(dir, () => 'ask', { alive: (wc) => here.has(wc) }), a = `${HEX}-1700000000001`, b = `${HEX2}-1700000000002`, c = `${HEX2}-1700000000003`;
    rec(s, a, 1); end(s, a, 1); // (window 1: its end screen shows Save replay)
    rec(s, b, 2); // (window 2 joins another battle)
    assert.deepEqual(s.pending().map((p) => p.key), [a], 'still there');
    assert.equal(s.keep(a, 'keep'), 'kept');
    assert.equal(s.keep(a, 'undo'), 'waits', 'taken back: still window 1\'s');
    end(s, b, 2);
    rec(s, c, 2); // (window 2's next battle: the same battle id as b here, so b waits on; a isn't its own)
    assert.deepEqual(s.pending().map((p) => p.key).sort(), [a, b]);
    end(s, c, 2);
    here.delete(1); // (window 1 closed)
    rec(s, '2aaaaabafef60003-1700000000009', 2);
    assert.deepEqual(s.pending(), [], 'its window is gone: the next battle anywhere takes it too');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('replays: a move to another drive (copied) that something changes meanwhile moves nothing; where the folder is can\'t be written down: nothing moved either', async () => {
  const realRename = fs.renameSync;
  const otherDrive = () => { fs.renameSync = (x, y) => { if (path.dirname(x) !== path.dirname(y)) { const e = new Error('EXDEV'); e.code = 'EXDEV'; throw e; } return realRename(x, y); }; };
  const a = tmp(), b = tmp();
  try {
    const s = storeIn(a, () => 'ask'), k1 = `${HEX}-1700000000001`, k2 = `${HEX}-1700000000002`, k3 = `${HEX2}-1700000000003`;
    rec(s, k1); end(s, k1); rec(s, k2); end(s, k2); // (two waiting)
    otherDrive();
    // Keep pressed in the notice while they're copied: before, the kept one stayed behind in the old folder and its copy went on waiting in the new one
    await assert.rejects(s.move(path.join(b, '1'), (done) => { if (done === 2) s.keep(k1, 'keep'); }), /changed meanwhile/);
    assert.deepEqual(files(a), [`${k1}.tkreplay`, `${k2}.tkpending`], 'as it is, kept');
    assert.deepEqual(files(path.join(b, '1')), [], 'no copies left there');
    // a battle begins while they're copied: before, its file stayed behind in the old folder
    await assert.rejects(s.move(path.join(b, '2'), (done) => { if (done === 1) rec(s, k3, 9); }), /changed meanwhile/);
    assert.deepEqual(files(path.join(b, '2')), []);
    end(s, k3, 9);
    assert.equal(files(a).length, 3);
    // where the folder is now can't be written down (main.js's commit): copied or renamed, everything is back
    const fails = () => { throw Object.assign(new Error('held'), { code: 'EBUSY' }); };
    await assert.rejects(s.move(path.join(b, '3'), () => {}, fails), /Couldn't move them \(EBUSY\)/);
    assert.equal(files(a).length, 3);
    assert.deepEqual(files(path.join(b, '3')), []);
    fs.renameSync = realRename; // (the same drive)
    await assert.rejects(s.move(path.join(b, '4'), () => {}, fails), /EBUSY/);
    assert.equal(files(a).length, 3);
    assert.deepEqual(files(path.join(b, '4')), []);
    // and a good one: written down once, when they're all there
    let said = 0;
    otherDrive();
    assert.equal(await s.move(path.join(b, '5'), () => {}, () => { said++; assert.equal(files(path.join(b, '5')).length, 3); assert.equal(files(a).length, 3, 'the old copies go after it'); }), 3);
    assert.equal(said, 1);
    assert.deepEqual(files(a), []);
  } finally { fs.renameSync = realRename; fs.rmSync(a, { recursive: true, force: true }); fs.rmSync(b, { recursive: true, force: true }); }
});

test('replays, Manual: recorded as a waiting file from its first byte; a crash leaves it waiting and the next start asks about it; kept on the end screen or Manual switched off: a replay', () => {
  const dir = tmp();
  try {
    let how = 'ask';
    const manual = () => storeIn(dir, () => how, { asks: () => true });
    const s = manual(), k1 = `${HEX}-1700000000001`, k2 = `${HEX}-1700000000002`, k3 = `${HEX}-1700000000003`, k4 = `${HEX}-1700000000004`, other = `${HEX2}-1700000000009`;
    rec(s, k1, 1);
    assert.deepEqual(files(dir), [`${k1}.tkpending`], 'not a replay while nobody said so');
    assert.deepEqual(s.pending(), [], 'not asked about while it\'s still recorded');
    assert.deepEqual(s.keys(), []);
    // (another account window joins another battle: this one's file, still being written, isn't its to throw away)
    rec(s, other, 2);
    assert.ok(files(dir).includes(`${k1}.tkpending`));
    assert.equal(s.dropPending(), 0, 'nor is it "never answered"');
    end(s, other, 2);
    assert.equal(s.keep(other, 'drop'), 'gone');
    end(s, k1, 1);
    assert.deepEqual(files(dir), [`${k1}.tkpending`]);
    assert.deepEqual(s.pending(), [{ name: k1, key: k1 }], 'over: asked about');
    // kept on the end screen while it's recorded: a replay as it ends, and the button can take it back
    rec(s, k2, 1);
    assert.equal(s.keep(k2, 'keep'), 'later');
    end(s, k2, 1);
    assert.ok(files(dir).includes(`${k2}.tkreplay`) && !files(dir).includes(`${k2}.tkpending`));
    assert.equal(s.keep(k2, 'undo'), 'waits');
    // Manual switched off in the battle (decide: keep) = kept, as before; a battle not to save = gone
    how = 'keep';
    rec(s, k3, 1); end(s, k3, 1);
    assert.ok(files(dir).includes(`${k3}.tkreplay`));
    how = 'drop';
    rec(s, k4, 1); end(s, k4, 1);
    assert.ok(!files(dir).some((f) => f.startsWith(k4)));
    // the client dies while a round is recorded: before, its file stayed a kept replay nobody was asked about
    how = 'ask';
    for (const f of files(dir)) fs.rmSync(path.join(dir, f));
    rec(s, k1, 1);
    const again = manual(); // (the next start: nothing of the old one is known)
    assert.deepEqual(again.files(), [], 'no replay');
    assert.deepEqual(again.pending(), [{ name: k1, key: k1 }], 'it waits: the lobby\'s notice asks');
    assert.equal(again.keep(k1, 'keep'), 'kept');
    assert.equal(R.metaOf(path.join(dir, `${k1}.tkreplay`)).cut, false, 'what was written of it plays');
    end(s, k1, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('replays: only files named as the client names them count; a name that can\'t be had writes over nothing; his delete in the match history takes favourites too; a saved one is told', () => {
  const dir = tmp();
  try {
    const favs = new Set();
    const s = storeIn(dir, () => 'keep', { kept: (n) => favs.has(n) }), k = `${HEX}-1700000000001`, k2 = `${HEX}-1700000000002`;
    const told = s.told;
    rec(s, k); end(s, k);
    assert.ok(s.told > told, 'the manager\'s list hears of a new one');
    // (Explorer's copy, anything else: not listed, not counted, not deleted by the limit)
    fs.copyFileSync(path.join(dir, `${k}.tkreplay`), path.join(dir, `${k} - Copy.tkreplay`));
    fs.writeFileSync(path.join(dir, 'constructor.tkreplay'), 'x');
    assert.deepEqual(s.files().map((f) => f.name), [k]);
    assert.equal(s.info().n, 1);
    s.trim(1);
    assert.deepEqual(files(dir), [`${k} - Copy.tkreplay`, 'constructor.tkreplay'], 'the limit takes ours only');
    assert.equal(s.reach(), true);
    // (his own delete in the match history takes a favourite too: he was warned. The history's oldest dropping out takes none: main.js below)
    rec(s, k); end(s, k); rec(s, k2); end(s, k2);
    favs.add(k);
    assert.equal(s.remove([k, k2]), 2);
    assert.deepEqual(s.files(), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const dir2 = tmp();
  try {
    // (every name of a round taken: Keep doesn't rename over the last one)
    const s = storeIn(dir2, () => 'ask'), k = `${HEX}-1700000000001`;
    rec(s, k); end(s, k);
    fs.writeFileSync(path.join(dir2, `${k}.tkreplay`), 'kept 1');
    for (let i = 2; i <= 99; i++) fs.writeFileSync(path.join(dir2, `${k}~${i}.tkreplay`), `kept ${i}`);
    s.keep(k, 'keep');
    assert.equal(fs.readFileSync(path.join(dir2, `${k}~99.tkreplay`), 'utf8'), 'kept 99');
    assert.ok(files(dir2).includes(`${k}.tkpending`), 'it waits on');
    assert.equal(storeIn(path.join(dir2, 'nowhere')).reach(), false);
  } finally { fs.rmSync(dir2, { recursive: true, force: true }); }
});

test('main.js: Always keeps by the switches (score 0, left early), Manual asks, Never / switched off in the battle keeps; Unlimited = no limit; waiting ones go at the start and end', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main.js'), 'utf8').replace(/\r\n/g, '\n');
  const cut = (from, to) => { const i = main.indexOf(from); assert.ok(i >= 0, from); return main.slice(i, main.indexOf(to, i) + to.length); };
  const replayModeOf = eval(`(${cut('(s) => ([\'never\'', ": 'manual');").replace(/;$/, '')})`);
  const body = cut('  decide(e, id, acc) {', "    return 'keep';\n  },");
  const decide = (s, e, owner) => new Function('webContents', 'settingsFor', 'settings', 'replayModeOf', 'e', 'id', 'acc', 'profileOf', `${body.replace(/^\s*decide\(e, id, acc\) \{/, '').replace(/\},$/, '')}`)(
    { fromId: () => ({ isDestroyed: () => false }) }, () => s, s, replayModeOf, e, 7, 'a1', () => owner && { client: owner });
  assert.equal(replayModeOf({ replays: true }), 'always', 'the old switch on');
  assert.equal(replayModeOf({ replays: false }), 'manual', 'nothing chosen: Manual (his wish 2026-12-11)');
  assert.equal(replayModeOf({ replays: true, replayMode: 'manual' }), 'manual');
  assert.equal(replayModeOf({ replayMode: 'x' }), 'manual');
  assert.equal(replayModeOf({ replayMode: 'never' }), 'never', 'Never chosen stays');
  const left = { result: 'left', players: [{ me: true, score: 50 }] }, zero = { result: 'win', players: [{ me: true, score: 0 }] }, fine = { result: 'loss', players: [{ me: true, score: 9 }] };
  const always = (o) => ({ replayMode: 'always', ...o });
  assert.equal(decide(always(), left), 'keep');
  assert.equal(decide(always(), zero), 'keep');
  assert.equal(decide(always({ replaySaveLeft: false }), left), 'drop');
  assert.equal(decide(always({ replaySaveLeft: false }), { players: [] }), 'drop', 'no result: left');
  assert.equal(decide(always({ replaySaveLeft: false }), fine), 'keep');
  assert.equal(decide(always({ replaySaveZero: false }), zero), 'drop');
  assert.equal(decide(always({ replaySaveZero: false }), { result: 'win', players: [] }), 'keep', 'own row unknown: kept');
  assert.equal(decide(always({ replaySaveZero: false }), fine), 'keep');
  assert.equal(decide({ replayMode: 'manual' }, fine), 'ask');
  assert.equal(decide(always(), fine, { replayMode: 'manual' }), 'ask', 'the recording account decides after switching windows');
  const leftZero = { ...zero, result: 'left' };
  const quiet = { replayMode: 'manual', replayAskLeftZero: false };
  assert.equal(decide({}, leftZero), 'ask', 'default Manual still asks');
  assert.equal(decide({ replayMode: 'manual', replayAskLeftZero: true, replaySaveZero: false, replaySaveLeft: false }, leftZero), 'ask', 'Always switches do not affect Manual');
  assert.equal(decide(quiet, leftZero), 'drop');
  assert.equal(decide(quiet, { players: [{ me: true, score: 0 }] }), 'drop', 'no result counts as leaving early');
  assert.equal(decide(quiet, zero), 'ask', 'finished with zero');
  assert.equal(decide(quiet, left), 'ask', 'left with points');
  assert.equal(decide(quiet, { result: 'left', players: [{ score: 0 }] }), 'ask', 'only another player is known');
  assert.equal(decide(quiet, { result: 'left', players: [{ me: true, score: null }] }), 'ask', 'unknown score');
  assert.equal(decide(always({ replayAskLeftZero: false }), leftZero), 'keep', 'Manual switch does not affect Always');
  assert.equal(decide({ replayMode: 'never' }, left), 'keep', 'switched off in the battle: its file kept as before');
  assert.match(main, /replays\.finishAll\(\);\n {2}replays\.dropPending\(\);/, 'at the end, after the last recording ended');
  assert.equal(main.split('replays.dropPending()').length - 1, 1, 'not at the start: what a crash left waiting is asked about');
  assert.match(main, /replayMode: '',/, 'its default: the old switch decides');
  // (the review: the history's oldest dropping out takes no replay; a window that's gone doesn't hold what waits; the folder's place is written as part of the move;
  // Manual is written as a waiting file)
  assert.match(main, /if \(list\.length > HISTORY_MAX\) list\.splice\(HISTORY_MAX\);/);
  assert.doesNotMatch(main, /replays\.remove\(list\.splice/);
  assert.match(main, /alive: \(id\) => \{ const wc = webContents\.fromId\(id\); return !!wc && !wc\.isDestroyed\(\); \}/);
  assert.match(main, /asks: \(id\) => \{[^\n]+=== 'manual'; \}/);
  assert.match(main, /await replays\.move\(to, [^\n]+\n\s+\(\) => replayKeepWrite\(\{ dir: custom \? to : '', max: replayKeepNow\(\)\.max \}\)\);/);
});

test('Manual reminder recovers the count from each pending file, including after a restart', async () => {
  const { load } = require('./sandbox.js');
  const s = load('src/main.js', { expose: ['replays'] });
  try {
    const key = `${HEX}-1700000000001`, pg = s.page(7);
    s.send('tk:settings-set', pg, { replayMode: 'manual' });
    s.send('tk:history-put', pg, { ...ENTRY, key, result: 'left', start: 1700000000001, end: 1700000123001 });
    const store = s.fns.replays;
    for (const n of [2, 1]) {
      rec(store, key);
      for (let i = 0; i < n; i++) assert.ok(await s.invoke('tk:replay-bookmark', pg, key, 1000 + i));
      end(store, key);
    }
    const pending = await s.invoke('tk:replay-pending', pg);
    assert.deepEqual(pending.map(p => p.bookmarks).sort(), [1, 2]);
    s.flush(); // Let the deferred match history write finish before reopening.
    const restart = load('src/main.js', { dir: s.dir });
    try { assert.deepEqual(await restart.invoke('tk:replay-pending', restart.page(9)), pending); }
    finally { restart.cleanup(); }
  } finally { s.cleanup(); }
});

test('Manual: a zero-point exit is discarded without affecting history or another round waiting for Keep', async () => {
  const { load } = require('./sandbox.js');
  const s = load('src/main.js', { expose: ['replays', 'replayDir'], electron: { webContents: { fromId: () => null } } });
  try {
    const pg = s.page(7), first = `${HEX}-1700000000001`, second = `${HEX}-1700000000002`;
    s.send('tk:settings-set', pg, { replayMode: 'manual', replayAskLeftZero: false });
    for (const [key, result] of [[first, 'draw'], [second, 'left']]) {
      rec(s.fns.replays, key);
      s.send('tk:history-put', pg, { ...ENTRY, key, result, start: 1700000000001, end: 1700000123001, players: [{ me: true, score: 0 }] });
      end(s.fns.replays, key);
    }
    assert.deepEqual(files(s.fns.replayDir()), [`${first}.tkpending`]);
    const pending = await s.invoke('tk:replay-pending', pg);
    assert.deepEqual(pending.map((p) => p.key), [first]);
    assert.equal(pending[0].duration, 123000);
    const { recPendLabel } = require('./preload-fns.js').preloadFns(['MODE_SHORT', 'modeShort', 'fmtDur', 'recPendLabel']);
    assert.equal(recPendLabel(pending[0]), 'Sandbox CTF 2:03');
    assert.equal(recPendLabel({ ...pending[0], duration: 3661000 }), 'Sandbox CTF 1:01:01');
    assert.equal(recPendLabel({ ...pending[0], duration: null }), 'Sandbox CTF');
    assert.equal((await s.invoke('tk:history-get', pg)).length, 2);
  } finally { s.cleanup(); }
});

test('main.js: the size limit is the folder\'s, the same for every profile (the first one asked sets it, F8 changes it); a chosen folder that\'s gone is said: F8, the manager, the page', async () => {
  const { load } = require('./sandbox.js');
  const win = { open: async () => '', close() {}, is: () => false, changed() {}, openShelf: (o) => { win.o = o; return ''; } };
  const s = load('src/main.js', { expose: ['replayLimitOf', 'replayDir'], stubs: { './replay-window': win } });
  try {
    const pg = s.page(1);
    assert.equal(s.fns.replayLimitOf({ replayMax: '0' }), 0, 'Unlimited: the first profile asked');
    assert.deepEqual(s.read('replay-dir.json'), { max: '0' });
    assert.equal(s.fns.replayLimitOf({ replayMax: '100' }), 0, 'another profile\'s 100 MB no longer trims what this one keeps');
    assert.equal(await s.invoke('tk:replay-max', pg, '1000'), '1000');
    assert.equal(s.fns.replayLimitOf({ replayMax: '100' }), 1e9);
    for (const bad of ['5', 1000, null, 'constructor']) assert.equal(await s.invoke('tk:replay-max', pg, bad), null, String(bad));
    assert.equal(await s.invoke('tk:replay-max', s.page(2, 'https://evil.example/'), '100'), null, 'only the game\'s page');
    const d = await s.invoke('tk:replay-dir', pg);
    assert.deepEqual([d.custom, d.gone, d.max], [false, false, '1000']);
    assert.equal(await s.invoke('tk:replay-shelf', pg), '');
    assert.equal(win.o.shelf.limit, 1e9);
    await s.invoke('tk:replay-max', pg, '300');
    assert.equal(win.o.shelf.limit, 300e6, 'the manager\'s foot follows');
    assert.equal(win.o.shelf.gone(), false);
  } finally { s.cleanup(); }
  // (a chosen folder on a drive that isn't there: here a path under a file, which no folder can be made in)
  const t = load('src/main.js', { stubs: { './replay-window': win } });
  try {
    const block = path.join(t.paths.userData, 'a-file');
    fs.writeFileSync(block, 'x');
    fs.writeFileSync(path.join(t.paths.userData, 'replay-dir.json'), JSON.stringify({ dir: path.join(block, 'Replays'), max: '300' }));
    const pg = t.page(1), d = await t.invoke('tk:replay-dir', pg);
    assert.deepEqual([d.custom, d.gone], [true, true]);
    await t.invoke('tk:replay-shelf', pg);
    assert.equal(win.o.shelf.gone(), true);
    t.send('tk:replay-data', pg, { key: `${HEX}-1700000000001`, first: true, at: 1, from: 1, end: 2, bytes: new Uint8Array(10) });
    assert.deepEqual(t.fake.sent.filter((x) => x[1] === 'tk:replay-off'), [[1, 'tk:replay-off', `${HEX}-1700000000001`]], 'the page is told: it says so and stops sending');
  } finally { t.cleanup(); }
});

test('page: a recording that couldn\'t begin (the folder is gone): said once, nothing more recorded, no Save replay for that round; F8 says it and asks main for the limit', () => {
  const r = recorder({ settings: { replayMode: 'manual', matchHistory: true } }), key = `${HEX}-1700000000001`;
  r.recKeys.add(key);
  r.REC.cur = { key, out: {}, pend: [] };
  r.heard['tk:replay-off'](null, key);
  assert.equal(r.REC.cur, null);
  assert.equal(r.recKeys.has(key), false);
  assert.deepEqual(r.toasts, ['Not recording: the replays folder can\'t be reached']);
  r.heard['tk:replay-off'](null, key);
  assert.equal(r.toasts.length, 1, 'once');
  const src = code();
  assert.match(src, /lost = h\('small', \{ class: 'tk-lost' \}, 'Can\\'t be reached: nothing is recorded'\)/);
  assert.match(src, /lost\.hidden = !r\.gone/);
  assert.match(src, /if \(ofMain\) ipcRenderer\.invoke\('tk:replay-max', val\)/);
  assert.match(src, /if \(m\.over\) \{ if \(!recDirEl\._asking && recDirEl\._again\) recDirEl\._again\(\); return; \}/, 'F8 opened again during a move: its row hears when it\'s over');
});

test('page: the mode from the old switch until it\'s chosen; Never records nothing, Manual and Always record', () => {
  assert.equal(recorder({ settings: { replays: true, matchHistory: true } }).recMode(), 'always');
  assert.equal(recorder({ settings: { replays: false, matchHistory: true } }).recMode(), 'manual', 'nothing chosen: Manual');
  assert.equal(recorder({ settings: { replays: true, replayMode: 'never', matchHistory: true } }).recMode(), 'never');
  assert.equal(recorder({ settings: { replayMode: 'manual', matchHistory: true } }).recMode(), 'manual');
  const src = code();
  assert.match(src, /replayMode: recMode\(\),/, 'saved as chosen');
  assert.match(src, /\['100', '1000', '0'\]\.includes\(settings\.replayMax\)/, 'Unlimited kept');
  assert.match(src, /choice: 'replayMode'[^\n]*\['never', 'Never'\], \['manual', 'Manual'\], \['always', 'Always'\]/);
  assert.match(src, /feature: 'replaySaveZero'[^\n]*show: \{ replayMode: 'always' \}/);
  assert.match(src, /feature: 'replaySaveLeft'[^\n]*show: \{ replayMode: 'always' \}/);
  assert.match(src, /feature: 'replayAskLeftZero'[^\n]*show: \{ replayMode: 'manual' \}/);
  assert.match(src, /replayAskLeftZero: settings\.replayAskLeftZero !== false/);
  assert.match(src, /\['0', 'Unlimited'\]/);
});
