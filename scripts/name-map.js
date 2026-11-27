// Game updates rename the Kotlin names (faq_1 -> bas_1 ...). node scripts/name-map.js <old main.js> <new main.js> <out.json>
// aligns the two scripts by statements and writes old name -> [[new name, votes], ...] (first = best).
const fs = require('fs');
const A = fs.readFileSync(process.argv[2], 'utf8');
const B = fs.readFileSync(process.argv[3], 'utf8');
const KW = new Set('var let new for if do in of try this void null true else case with enum eval'.split(' '));
const ID = /[A-Za-z_$][\w$]*/g;
const short = s => /^[A-Za-z$_][\w$]{0,3}(_\d+)?$/.test(s) && !KW.has(s);
function chunks(src) {
  const out = []; let s = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src.charCodeAt(i);
    if (c === 59 || c === 123 || c === 125) { out.push(src.slice(s, i + 1)); s = i + 1; }
  }
  out.push(src.slice(s));
  return out;
}
const norm = c => c.replace(ID, m => short(m) ? '\u0001' : m);
const ca = chunks(A), cb = chunks(B);
const na = ca.map(norm), nb = cb.map(norm);
console.log('chunks', ca.length, cb.length);
const cnt = (arr) => { const m = new Map(); arr.forEach((k, i) => { const e = m.get(k); if (e) e.n++; else m.set(k, { n: 1, i }); }); return m; };
const ma = cnt(na), mb = cnt(nb);
const pairs = [];
for (const [k, e] of ma) { if (e.n !== 1) continue; const f = mb.get(k); if (f && f.n === 1) pairs.push([e.i, f.i]); }
pairs.sort((x, y) => x[0] - y[0]);
// LIS on b index
const tails = [], prev = new Array(pairs.length), tailIdx = [];
for (let i = 0; i < pairs.length; i++) {
  const v = pairs[i][1]; let lo = 0, hi = tails.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (tails[mid] < v) lo = mid + 1; else hi = mid; }
  tails[lo] = v; tailIdx[lo] = i; prev[i] = lo ? tailIdx[lo - 1] : -1;
}
const anchors = []; for (let i = tailIdx[tails.length - 1]; i >= 0; i = prev[i]) anchors.push(pairs[i]);
anchors.reverse();
console.log('unique pairs', pairs.length, 'anchors', anchors.length);
const matched = [];
let pa = -1, pb = -1;
const fill = (a0, a1, b0, b1) => { // gap (exclusive)
  // forward greedy while equal, then backward
  let i = a0, j = b0;
  while (i < a1 && j < b1 && na[i] === nb[j]) matched.push([i++, j++]);
  let x = a1 - 1, y = b1 - 1;
  while (x >= i && y >= j && na[x] === nb[y]) matched.push([x--, y--]);
};
for (const [a, b] of anchors) { fill(pa + 1, a, pb + 1, b); matched.push([a, b]); pa = a; pb = b; }
fill(pa + 1, ca.length, pb + 1, cb.length);
console.log('matched chunks', matched.length, 'of', ca.length);
const votes = new Map();
for (const [a, b] of matched) {
  const ia = ca[a].match(ID) || [], ib = cb[b].match(ID) || [];
  if (ia.length !== ib.length) continue;
  for (let k = 0; k < ia.length; k++) {
    if (!short(ia[k])) continue;
    let v = votes.get(ia[k]); if (!v) votes.set(ia[k], v = new Map());
    v.set(ib[k], (v.get(ib[k]) || 0) + 1);
  }
}
const out = {};
for (const [k, v] of votes) out[k] = [...v].sort((x, y) => y[1] - x[1]).slice(0, 4);
fs.writeFileSync(process.argv[4], JSON.stringify(out));
console.log('names', votes.size);
