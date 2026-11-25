'use strict';

/*
 * Build step (part of npm run dist): dist/SHA256SUMS.txt with the SHA-256 of each .exe of this version, in the
 * usual "<hash>  <file>" form. Uploaded with the release, so anyone can check a download (README: Check your download).
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const dist = path.join(__dirname, '..', 'dist');
const { version } = require('../package.json');
const files = fs.readdirSync(dist).filter((f) => f.endsWith(`-${version}.exe`)).sort();
if (!files.length) { console.error(`checksums: no .exe of ${version} in dist/`); process.exit(1); }
const lines = files.map((f) => `${crypto.createHash('sha256').update(fs.readFileSync(path.join(dist, f))).digest('hex')}  ${f}`);
fs.writeFileSync(path.join(dist, 'SHA256SUMS.txt'), lines.join('\n') + '\n');
console.log(lines.join('\n'));
