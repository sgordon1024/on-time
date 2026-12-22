// On Time push helper. Stores push subscriptions, keeps the open card's status, and sends pings.
//
// POST /subscribe    { audience, token, subscription }   token comes from the unlocked app
// POST /unsubscribe  { audience, token, endpoint }
// POST /status       { audience: 'owner', token, action: 'get' | 'mark', start }   from the owner's app
// POST /status       Authorization: Bearer ADMIN_TOKEN   { action: 'set', card, submitted, streak }
// POST /notify       Authorization: Bearer ADMIN_TOKEN   { messages: { owner: {...}, manager: {...} } }
// POST /pings        { audience, token }   the pings this audience was sent, newest first
// GET  /health
// Cron (hourly): in the last 2 days before the deadline, pings the owner at REMIND_HOURS local time if the card isn't in.
//
// A message is { title, body, url, tag, kind, card }. kind is 'reminder' (something to do), 'celebration'
// (a card went in, nothing to do) or 'test' (not logged). card is the card's start date.
//
// Secrets (wrangler secret put): ADMIN_TOKEN, TOKEN_OWNER, TOKEN_MANAGER, VAPID_PRIVATE (base64url d)
// Vars (wrangler.toml): VAPID_PUBLIC, VAPID_SUBJECT, ALLOWED_ORIGINS, TIMEZONE, REMIND_HOURS

import { importEcKeyPair, unb64u, sendPush, b64u } from './webpush.js';

const AUDIENCES = ['owner', 'manager'];
const LOG_SIZE = 20;

function cors(env, req) {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim());
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] || '',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

// Compares two strings in constant time.
function same(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function subKey(audience, endpoint) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return `sub:${audience}:${b64u(hash).slice(0, 32)}`;
}

function tokenFor(env, audience) {
  return audience === 'owner' ? env.TOKEN_OWNER : audience === 'manager' ? env.TOKEN_MANAGER : undefined;
}

const isAdmin = (req, env) => same(req.headers.get('Authorization') || '', `Bearer ${env.ADMIN_TOKEN}`);

async function pushTo(env, audience, message) {
  const vapid = await importEcKeyPair(unb64u(env.VAPID_PRIVATE), unb64u(env.VAPID_PUBLIC), ['sign']);
  const list = await env.SUBS.list({ prefix: `sub:${audience}:` });
  const result = { sent: 0, removed: 0, failed: 0 };
  for (const { name } of list.keys) {
    const sub = JSON.parse(await env.SUBS.get(name));
    const status = await sendPush(sub, message, vapid, env.VAPID_SUBJECT);
    if (status >= 200 && status < 300) result.sent++;
    else if (status === 404 || status === 410) { await env.SUBS.delete(name); result.removed++; }
    else result.failed++;
  }
  if (result.sent && message.kind !== 'test') await logPing(env, audience, message);
  return result;
}

// Keeps the last LOG_SIZE pings per audience so the app can list them.
async function logPing(env, audience, message) {
  const key = `log:${audience}`;
  const log = JSON.parse((await env.SUBS.get(key)) || '[]');
  log.push({ at: new Date().toISOString(), title: message.title, body: message.body, kind: message.kind || 'note', card: message.card || null });
  await env.SUBS.put(key, JSON.stringify(log.slice(-LOG_SIZE)));
}

// ---------- Dates in the owner's time zone ----------

function localParts(date, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

function addDays(day, n) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function range(start, end) {
  const [, am, ad] = start.split('-').map(Number);
  const [, bm, bd] = end.split('-').map(Number);
  return am === bm ? `${MONTHS[am - 1]} ${ad} to ${bd}` : `${MONTHS[am - 1]} ${ad} to ${MONTHS[bm - 1]} ${bd}`;
}

// The reminder for a given slot, or null when no ping is due.
export function reminderFor(status, now, tz, hours) {
  if (!status || !status.card || status.submitted) return null;
  const { day, hour } = localParts(now, tz);
  const due = status.card.due;
  const slot = hours.indexOf(hour);
  if (slot < 0) return null;
  const card = range(status.card.start, status.card.end);
  const keep = status.streak ? ` Keep the streak at ${status.streak + 1}.` : '';
  let message = null;
  // Every reminder names the card, says when it's due and says what to do.
  if (day === addDays(due, -1)) {
    message = slot === 0
      ? { title: 'Timecard due tomorrow', body: `${card} isn't in yet. Tap to submit it.` }
      : { title: 'Timecard still not in', body: `${card} is due tomorrow at midnight. Tap to submit it.${keep}` };
  } else if (day === due) {
    message = slot === 0
      ? { title: 'Timecard due tonight', body: `${card} is due at midnight. Tap to submit it.${keep}` }
      : { title: `Timecard due in ${24 - hour} hours`, body: `${card} is due at midnight. Tap to submit it.` };
  }
  if (!message) return null;
  // Same tag on every reminder for a card, so a newer one replaces the older one on the phone.
  return { ...message, kind: 'reminder', card: status.card.start, url: './#status', tag: `due-${due}`, key: `sent:${due}:${day}:${hour}` };
}

export default {
  async fetch(req, env) {
    const headers = cors(env, req);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const { pathname } = new URL(req.url);

    if (req.method === 'GET' && pathname === '/health') return json({ ok: true }, 200, headers);
    if (req.method !== 'POST') return json({ error: 'not found' }, 404, headers);

    let body;
    try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400, headers); }

    if (pathname === '/subscribe' || pathname === '/unsubscribe') {
      const { audience, token } = body;
      if (!AUDIENCES.includes(audience) || !same(token, tokenFor(env, audience))) {
        return json({ error: 'not allowed' }, 403, headers);
      }
      if (pathname === '/subscribe') {
        const s = body.subscription;
        const okShape = s && typeof s.endpoint === 'string' && s.endpoint.startsWith('https://') && s.keys && s.keys.p256dh && s.keys.auth;
        if (!okShape) return json({ error: 'bad subscription' }, 400, headers);
        const record = { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, added: new Date().toISOString() };
        await env.SUBS.put(await subKey(audience, s.endpoint), JSON.stringify(record));
        return json({ ok: true }, 200, headers);
      }
      if (typeof body.endpoint !== 'string') return json({ error: 'bad endpoint' }, 400, headers);
      await env.SUBS.delete(await subKey(audience, body.endpoint));
      return json({ ok: true }, 200, headers);
    }

    if (pathname === '/pings') {
      const { audience, token } = body;
      if (!AUDIENCES.includes(audience) || !same(token, tokenFor(env, audience))) return json({ error: 'not allowed' }, 403, headers);
      const log = JSON.parse((await env.SUBS.get(`log:${audience}`)) || '[]');
      return json({ ok: true, pings: log.reverse() }, 200, headers);
    }

    if (pathname === '/status') {
      const current = JSON.parse((await env.SUBS.get('status')) || 'null');
      if (isAdmin(req, env) && body.action === 'set') {
        const c = body.card;
        if (!c || !/^\d{4}-\d\d-\d\d$/.test(c.start || '') || !/^\d{4}-\d\d-\d\d$/.test(c.due || '')) return json({ error: 'bad card' }, 400, headers);
        const next = { card: { start: c.start, end: c.end, plan: c.plan, due: c.due }, submitted: Boolean(body.submitted), streak: Number(body.streak) || 0, updated: new Date().toISOString() };
        // Keep a submitted mark the owner made from the app for the same card.
        if (current && current.card && current.card.start === c.start && current.submitted && !body.force) {
          next.submitted = true;
          next.markedAt = current.markedAt;
        }
        await env.SUBS.put('status', JSON.stringify(next));
        return json({ ok: true, status: next }, 200, headers);
      }
      if (body.audience !== 'owner' || !same(body.token, env.TOKEN_OWNER)) return json({ error: 'not allowed' }, 403, headers);
      if (body.action === 'mark') {
        if (!current || !current.card || current.card.start !== body.start) return json({ error: 'not the open card' }, 409, headers);
        current.submitted = true;
        current.markedAt = new Date().toISOString();
        await env.SUBS.put('status', JSON.stringify(current));
        return json({ ok: true, status: current }, 200, headers);
      }
      return json({ ok: true, status: current }, 200, headers);
    }

    if (pathname === '/notify') {
      if (!isAdmin(req, env)) return json({ error: 'not allowed' }, 403, headers);
      const results = {};
      for (const audience of AUDIENCES) {
        const message = body.messages && body.messages[audience];
        if (message) results[audience] = await pushTo(env, audience, message);
      }
      return json({ ok: true, results }, 200, headers);
    }

    return json({ error: 'not found' }, 404, headers);
  },

  async scheduled(event, env, ctx) {
    const status = JSON.parse((await env.SUBS.get('status')) || 'null');
    const hours = (env.REMIND_HOURS || '10,18').split(',').map(Number);
    const r = reminderFor(status, new Date(event.scheduledTime), env.TIMEZONE || 'America/Los_Angeles', hours);
    if (!r) return;
    if (await env.SUBS.get(r.key)) return; // already sent this slot
    await env.SUBS.put(r.key, '1', { expirationTtl: 3 * 86400 });
    const { key, ...message } = r;
    ctx.waitUntil(pushTo(env, 'owner', message));
  },
};
