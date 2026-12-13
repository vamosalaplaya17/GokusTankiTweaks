const MAX_JSON = 16384, MAX_FILE = 4 * 1024 * 1024;
const DAY = 86400000, MINUTE = 60000;
const fields = ['Version', 'Windows', 'Patches', 'Screen', 'Window', 'Display'];
const invalid = () => new Response(null, { status: 400 });
const slow = seconds => new Response(null, { status: 429, headers: { 'Retry-After': String(seconds) } });

// Runs synchronously in one SQLite transaction. Count accepted attempts even when Discord is unavailable.
export function reserve(sql, network, install, now) {
  const day = Math.floor(now / DAY);
  const updates = [];
  for (const id of [network, install, 'all']) {
    const row = sql.exec('SELECT last, used FROM limits WHERE id = ?', id).toArray()[0];
    const used = row && Math.floor(row.last / DAY) === day ? row.used : 0;
    if (used >= (id === 'all' ? 500 : 20)) return Math.ceil(((day + 1) * DAY - now) / 1000);
    const gap = id === 'all' ? 2000 : MINUTE;
    if (row && now - row.last < gap) return Math.ceil((row.last + gap - now) / 1000);
    updates.push([id, used + 1]);
  }
  for (const [id, used] of updates) sql.exec('INSERT OR REPLACE INTO limits VALUES (?, ?, ?)', id, now, used);
  return 0;
}

// Cloudflare supplies the connecting address. Group IPv6 privacy addresses on the same /64.
export function networkOf(ip) {
  if (!ip.includes(':')) return ip;
  const [left, right] = ip.split('::');
  const a = left ? left.split(':') : [], b = right ? right.split(':') : [];
  return [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b]
    .slice(0, 4).map(n => parseInt(n, 16).toString(16)).join(':');
}

function message(report, image) {
  if (!report || !['bug', 'idea'].includes(report.kind) || typeof report.id !== 'string' || !/^[0-9a-f]{8}$/.test(report.id)) return;
  if (typeof report.text !== 'string' || report.text.trim().length < 3 || report.text.length > 1500) return;
  const { details, id, text } = report;
  const idea = report.kind === 'idea';
  const embed = {
    title: idea ? '💡 Idea' : '🐞 Bug report', color: idea ? 0x2ea8ff : 0xff6b5c,
    description: '> ' + text.trim().replace(/\r\n?/g, '\n').replace(/\n+/g, '\n> '),
    fields: [], footer: { text: `install #${id} · Goku's Tanki Tweaks` }, timestamp: new Date().toISOString(),
  };
  if (details !== undefined) {
    for (const name of fields) {
      const value = details?.[name.toLowerCase()];
      if (typeof value !== 'string' || !value.trim() || value.length > (name === 'Patches' ? 350 : 100)) return;
      embed.fields.push({ name, value, inline: true });
    }
  }
  if (image) embed.image = { url: 'attachment://screenshot.jpg' };
  return { username: "Goku's Tanki Tweaks", allowed_mentions: { parse: [] }, embeds: [embed] };
}

export async function relay(request, env, send = fetch) {
  const url = new URL(request.url);
  if (url.pathname !== '/feedback' || url.search) return new Response(null, { status: 404 });
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  if (!/^https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(env.feedbackWebhook)) {
    return new Response(null, { status: 503 });
  }
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip || request.headers.get('Content-Type') !== 'application/octet-stream' || request.headers.has('Content-Encoding')) return invalid();
  const length = Number(request.headers.get('Content-Length'));
  if (!Number.isSafeInteger(length) || length < 1 || length > MAX_JSON + 1 + MAX_FILE) return invalid();
  const network = networkOf(ip);
  if (!(await env.BURST.limit({ key: network })).success) return slow(60);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length !== length) return invalid();
  const line = bytes.subarray(0, MAX_JSON + 1).indexOf(10);
  if (line < 0 && bytes.length > MAX_JSON) return invalid();
  const image = line < 0 ? null : bytes.subarray(line + 1);
  if (image && (image.length <= 100 || image.length > MAX_FILE || image[0] !== 255 || image[1] !== 216 || image[2] !== 255 ||
    image.at(-2) !== 255 || image.at(-1) !== 217)) return invalid();
  let report;
  try { report = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(line < 0 ? bytes : bytes.subarray(0, line))); }
  catch { return invalid(); }
  const payload = message(report, image);
  if (!payload) return invalid();

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(env.feedbackWebhook), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hash = async s => {
    const digest = await crypto.subtle.sign('HMAC', key, encoder.encode(s));
    return [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
  };
  const wait = await env.GATE.getByName('feedback').reserve(await hash('net/' + network), await hash('id/' + report.id));
  if (wait) return slow(wait);

  const headers = {};
  let body = JSON.stringify(payload);
  if (image) {
    const form = new FormData();
    form.set('payload_json', body);
    form.set('files[0]', new Blob([image], { type: 'image/jpeg' }), 'screenshot.jpg');
    body = form;
  } else headers['Content-Type'] = 'application/json';
  const result = await send(env.feedbackWebhook + '?wait=true', {
    method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(20000),
  });
  if (result.status === 429) return slow(60);
  return new Response(null, { status: result.ok ? 204 : 502 });
}
