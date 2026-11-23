'use strict';

/*
 * Build step (npm run icon, part of npm run dist): the .exe's file icon. It's the game's own icon turned 180°, like
 * the window icon (main.js refreshIcon). The icon is Tanki Online's artwork, so it is never stored in this project:
 * it is downloaded from the game's site here and written to build/icon.ico (build/ is not committed).
 * Runs in Electron (npm run icon = "electron scripts/make-icon.js"): nativeImage reads and resizes the PNG.
 * The .ico holds PNG pictures at 16 ... 256 px (Windows picks the size it needs).
 */

const { app, nativeImage, net } = require('electron');
const fs = require('fs');
const path = require('path');

const SOURCE = 'https://tankionline.com/android-chrome-512x512.png';
const SIZES = [16, 24, 32, 48, 64, 128, 256];
const OUT = path.join(__dirname, '..', 'build', 'icon.ico');

/** The picture turned 180°: its top-down pixels in reverse order. */
function turned(img) {
  const { width, height } = img.getSize();
  const px = img.toBitmap();
  const out = Buffer.alloc(px.length);
  for (let i = 0, n = width * height; i < n; i++) px.copy(out, (n - 1 - i) * 4, i * 4, i * 4 + 4);
  return nativeImage.createFromBitmap(out, { width, height });
}

/** An .ico of PNG pictures (allowed since Windows Vista). */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let off = head.length;
  pngs.forEach(({ size, data }, i) => {
    const o = 6 + 16 * i;
    head[o] = size >= 256 ? 0 : size; head[o + 1] = size >= 256 ? 0 : size; // (0 = 256)
    head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(data.length, o + 8); head.writeUInt32LE(off, o + 12);
    off += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}

app.whenReady().then(async () => {
  try {
    const res = await net.fetch(SOURCE);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${SOURCE}`);
    const src = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()));
    if (src.isEmpty()) throw new Error('not a picture');
    const big = turned(src);
    const pngs = SIZES.map((size) => ({ size, data: big.resize({ width: size, height: size, quality: 'best' }).toPNG() }));
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, ico(pngs));
    console.log(`icon: ${path.relative(process.cwd(), OUT)} (${SIZES.join(', ')} px)`);
    app.exit(0);
  } catch (err) {
    console.error('icon: could not make it:', err && err.message || err);
    app.exit(1);
  }
});
