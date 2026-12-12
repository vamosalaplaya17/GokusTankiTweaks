/*
 * A small DOM for unit tests of page code that builds its own elements (the replay manager's panel): elements, text, innerHTML (plain markup,
 * no entities), shadow roots, classList / dataset / style, events by addEventListener, focus, and querySelector(All) with tag, .class, #id,
 * [attr], [attr=value] and descendants (a space). Layout is all zeros. Not a browser: only what that code uses.
 */
const VOID = new Set(['input', 'img', 'br', 'hr', 'path', 'circle', 'rect', 'line', 'meta', 'link']);

class Text {
  constructor(t) { this.nodeType = 3; this.data = String(t); this.parentNode = null; }
  get textContent() { return this.data; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
}

class Node {
  constructor(tag, doc) {
    this.nodeType = 1; this.tagName = String(tag).toUpperCase(); this.ownerDocument = doc; this.childNodes = []; this.parentNode = null; this.attrs = new Map(); this.heard = {};
    this.style = { setProperty(k, v) { this[k] = String(v); }, getPropertyValue(k) { return this[k] || ''; } };
    this.scrollTop = 0; this.value = ''; this.offsetHeight = 0; this.offsetWidth = 0;
    const me = this;
    this.classList = {
      list: () => (me.getAttribute('class') || '').split(/\s+/).filter(Boolean),
      contains: (c) => me.classList.list().includes(c),
      add: (...c) => { const l = me.classList.list(); for (const x of c) if (!l.includes(x)) l.push(x); me.setAttribute('class', l.join(' ')); },
      remove: (...c) => { me.setAttribute('class', me.classList.list().filter((x) => !c.includes(x)).join(' ')); },
      toggle: (c, force) => { const on = force === undefined ? !me.classList.contains(c) : !!force; if (on) me.classList.add(c); else me.classList.remove(c); return on; },
    };
    this.dataset = new Proxy({}, {
      get: (_t, k) => (typeof k === 'string' ? me.getAttribute(`data-${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`) ?? undefined : undefined),
      set: (_t, k, v) => { me.setAttribute(`data-${String(k).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}`, v); return true; },
    });
  }
  get children() { return this.childNodes.filter((x) => x.nodeType === 1); }
  get className() { return this.getAttribute('class') || ''; }
  set className(v) { this.setAttribute('class', v); }
  get id() { return this.getAttribute('id') || ''; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get isConnected() { let x = this; while (x.parentNode || x.host) x = x.parentNode || x.host; return x === (this.ownerDocument && this.ownerDocument.documentElement); }
  setAttribute(k, v) { this.attrs.set(String(k).toLowerCase(), String(v)); }
  getAttribute(k) { const v = this.attrs.get(String(k).toLowerCase()); return v === undefined ? null : v; }
  hasAttribute(k) { return this.attrs.has(String(k).toLowerCase()); }
  removeAttribute(k) { this.attrs.delete(String(k).toLowerCase()); }
  toggleAttribute(k, force) { const on = force === undefined ? !this.hasAttribute(k) : !!force; if (on) this.setAttribute(k, ''); else this.removeAttribute(k); return on; }
  get src() { return this.getAttribute('src') || ''; }
  set src(v) { this.setAttribute('src', v); }
  get textContent() { return this.childNodes.map((x) => x.textContent).join(''); }
  set textContent(v) { for (const x of this.childNodes) x.parentNode = null; this.childNodes = []; if (v !== '' && v != null) this.append(String(v)); }
  get innerText() { return this.textContent; }
  set innerHTML(html) { for (const x of this.childNodes) x.parentNode = null; this.childNodes = []; parse(String(html), this, this.ownerDocument); }
  append(...l) { for (const x of l) this.insert(x, null); }
  prepend(...l) { const first = this.childNodes[0] || null; for (const x of l) this.insert(x, first); }
  appendChild(x) { this.insert(x, null); return x; }
  insertBefore(x, ref) { this.insert(x, ref); return x; }
  insert(x, ref) {
    const n = typeof x === 'string' ? new Text(x) : x;
    if (n.parentNode) n.parentNode.removeChild(n);
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    if (i < 0) this.childNodes.push(n); else this.childNodes.splice(i, 0, n);
    n.parentNode = this;
  }
  removeChild(x) { const i = this.childNodes.indexOf(x); if (i >= 0) this.childNodes.splice(i, 1); x.parentNode = null; return x; }
  replaceChildren(...l) { this.textContent = ''; this.append(...l); }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  contains(x) { for (let y = x; y; y = y.parentNode) if (y === this) return true; return false; }
  closest(s) { for (let y = this; y && y.nodeType === 1; y = y.parentNode) if (matches(y, s)) return y; return null; }
  matches(s) { return matches(this, s); }
  addEventListener(n, f) { (this.heard[n] = this.heard[n] || []).push(f); }
  removeEventListener(n, f) { this.heard[n] = (this.heard[n] || []).filter((x) => x !== f); }
  attachShadow() { const r = new Node('#shadow', this.ownerDocument); r.host = this; r.activeElement = null; this.shadowRoot = r; return r; }
  getRootNode() { let x = this; while (x.parentNode) x = x.parentNode; return x; }
  focus() { const r = this.getRootNode(); if (r.host) r.activeElement = this; if (this.ownerDocument) this.ownerDocument.activeElement = r.host || this; }
  blur() { const r = this.getRootNode(); if (r.host && r.activeElement === this) r.activeElement = null; }
  select() {}
  click() {}
  scrollIntoView() {}
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  all() { const out = []; const walk = (n) => { for (const c of n.children) { out.push(c); walk(c); } }; walk(this); return out; }
  querySelectorAll(s) { return this.all().filter((x) => s.split(',').some((one) => matches(x, one.trim()))); }
  querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  /** The path an event has from here up (through a shadow root to its host), as composedPath() gives it. */
  path() { const out = []; for (let y = this; y;) { out.push(y); y = y.parentNode || y.host || null; } return out; }
}

/** One compound part: tag, .class, #id, [attr], [attr=value]. */
function one(el, s) {
  const re = /([a-z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]|:not\(([^)]*)\)/gi;
  let m, used = 0;
  while ((m = re.exec(s))) {
    if (m.index !== used) return false;
    used = re.lastIndex;
    if (m[1] && el.tagName !== m[1].toUpperCase()) return false;
    if (m[2] && !el.classList.contains(m[2])) return false;
    if (m[3] && el.id !== m[3]) return false;
    if (m[4]) { const v = el.getAttribute(m[4]), want = m[5] ?? m[6] ?? m[7]; if (v === null || (want !== undefined && v !== want)) return false; }
    if (m[8] && one(el, m[8])) return false;
  }
  return used === s.length;
}
function matches(el, s) {
  const parts = s.trim().split(/\s+/);
  if (!one(el, parts[parts.length - 1])) return false;
  let y = el.parentNode, i = parts.length - 2;
  for (; i >= 0 && y && y.nodeType === 1; y = y.parentNode) if (one(y, parts[i])) i--;
  return i < 0;
}

/** Plain markup into nodes (tags, attributes in quotes or bare, text; <style> raw). */
function parse(html, into, doc) {
  const stack = [into];
  const re = /<\/([\w-]+)\s*>|<([\w-]+)((?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(html))) {
    const top = stack[stack.length - 1];
    if (m[1]) { const t = m[1].toUpperCase(); const i = stack.map((x) => x.tagName).lastIndexOf(t); if (i > 0) stack.length = i; continue; }
    if (m[5] != null) { top.append(m[5]); continue; }
    const el = doc.createElement(m[2]);
    for (const a of m[3].matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) el.setAttribute(a[1], a[2] ?? a[3] ?? a[4] ?? '');
    if (el.hasAttribute('value')) el.value = el.getAttribute('value');
    top.append(el);
    if (m[2].toLowerCase() === 'style') { const end = html.indexOf('</style>', re.lastIndex); el.append(html.slice(re.lastIndex, end < 0 ? html.length : end)); re.lastIndex = end < 0 ? html.length : end + 8; continue; }
    if (!m[4] && !VOID.has(m[2].toLowerCase())) stack.push(el);
  }
}

/** A document with <html><body>; fire(el, type, more) sends an event along el's path (composedPath) to the listeners on it and on window. */
function dom() {
  const doc = { activeElement: null };
  doc.createElement = (t) => new Node(t, doc);
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  doc.documentElement.append(doc.body);
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  const window = { innerWidth: 1600, innerHeight: 900, heard: {}, addEventListener(n, f) { (this.heard[n] = this.heard[n] || []).push(f); } };
  const fire = (el, type, more = {}) => {
    const way = el.path();
    const e = { type, target: el, composedPath: () => way, preventDefault() { e.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...more };
    for (const f of window.heard[type] || []) f(e);
    for (const n of way) for (const f of (n.heard && n.heard[type]) || []) f(e);
    return e;
  };
  return { document: doc, window, fire };
}

module.exports = { dom, Node };
