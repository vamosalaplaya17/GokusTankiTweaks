/*
 * Web fonts for the battle chat (main.js tk:font): Google Fonts' CSS read, only the latin / cyrillic files fetched, kept in
 * the data folder (a 2nd start reads them from there, no network), names checked, failures tried again. Fake network.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { load } = require('./sandbox.js');

const STUBS = { './spotify': { register() {}, watch() {} }, './updater': { register() {}, start() {} } };
const CSS = (fam) => ['cyrillic', 'vietnamese', 'latin-ext', 'latin', '[3]'].map((sub, i) => `/* ${sub} */
@font-face {
  font-family: '${fam}';
  font-style: normal;
  font-weight: 400;
  src: url(https://fonts.gstatic.com/s/x/v1/${sub.replace(/\W/g, '')}${i}.woff2) format('woff2');
  unicode-range: U+00${i}0-00${i}F;
}`).join('\n');

function main(net, dir) {
  const calls = [];
  const fetch = async (url, o) => {
    calls.push(url);
    const a = net(url, o);
    if (a instanceof Error) throw a;
    return { ok: a.status === undefined || a.status === 200, status: a.status || 200, text: async () => a.text || '', arrayBuffer: async () => new TextEncoder().encode(a.bytes || '').buffer };
  };
  const s = load('src/main.js', { stubs: STUBS, electron: { net: { fetch } }, ...(dir ? { dir } : {}) });
  return { s, calls, font: (name, pg = s.page(1)) => s.invoke('tk:font', pg, name) };
}
const google = (url, o) => {
  if (url.startsWith('https://fonts.googleapis.com/css2?family=')) {
    assert.match(o.headers['User-Agent'], /Chrome\//); // (else no woff2)
    return { text: CSS(decodeURIComponent(url.split('=')[1].split('&')[0]).replace(/\+/g, ' ')) };
  }
  if (url.startsWith('https://fonts.gstatic.com/')) return { bytes: `font:${url.split('/').pop()}` };
  return { status: 404 };
};

test('a web font: latin + cyrillic files with their ranges, kept for the next start', async () => {
  const a = main(google);
  const faces = await a.font('Press Start 2P');
  assert.equal(a.calls[0], 'https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap');
  assert.deepEqual(faces.map((f) => f.range), ['U+0000-000F', 'U+0020-002F', 'U+0030-003F']);
  assert.deepEqual(faces.map((f) => Buffer.from(f.data).toString()), ['font:cyrillic0.woff2', 'font:latinext2.woff2', 'font:latin3.woff2']);
  assert.equal(a.calls.length, 4, 'vietnamese and numbered subsets are not fetched');
  assert.equal(await a.font('Press Start 2P'), faces, 'asked again: the same answer, no new fetch');
  assert.equal(a.calls.length, 4);
  const dir = path.join(a.s.fake.paths.userData, 'fonts');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Press_Start_2P-0.woff2', 'Press_Start_2P-1.woff2', 'Press_Start_2P-2.woff2', 'Press_Start_2P.json']);
  // a new start with the same data folder: from the files
  const b = main(() => new Error('offline'), a.s.dir);
  const again = await b.font('Press Start 2P');
  assert.deepEqual(again.map((f) => [f.range, Buffer.from(f.data).toString()]), faces.map((f) => [f.range, Buffer.from(f.data).toString()]));
  assert.equal(b.calls.length, 0);
});

test('names checked, only the game page asks', async () => {
  const a = main(google);
  for (const bad of ['', 'x'.repeat(41), '../evil', 'A;B', 'Font"', 42, null]) assert.equal(await a.font(bad), null, String(bad));
  assert.equal(await a.font('Roboto', a.s.page(1, 'https://evil.example/')), null);
  assert.equal(a.calls.length, 0);
});

test('a failure gives null and is tried again', async () => {
  let down = true;
  const a = main((url, o) => (down ? new Error('no connection') : google(url, o)));
  assert.equal(await a.font('Bangers'), null);
  down = false;
  const faces = await a.font('Bangers');
  assert.equal(faces.length, 3);
  const b = main((url, o) => (url.includes('googleapis') ? { text: '/* latin */ @font-face { font-family: x; }' } : google(url, o)));
  assert.equal(await b.font('Nothing'), null, 'no font files');
});
