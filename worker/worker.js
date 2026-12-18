// On Time push helper. Stores push subscriptions and sends celebration pings.
//
// POST /subscribe    { audience, token, subscription }   token comes from the unlocked app
// POST /unsubscribe  { audience, token, endpoint }
// POST /notify       Authorization: Bearer ADMIN_TOKEN   { messages: { owner: {...}, manager: {...} } }
// GET  /health
//
// Secrets (wrangler secret put): ADMIN_TOKEN, TOKEN_OWNER, TOKEN_MANAGER, VAPID_PRIVATE (base64url d)
// Vars (wrangler.toml): VAPID_PUBLIC, VAPID_SUBJECT, ALLOWED_ORIGINS

import { importEcKeyPair, unb64u, sendPush, b64u } from './webpush.js';

const AUDIENCES = ['owner', 'manager'];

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
  return new Response(JSON.stringify(data), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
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

    if (pathname === '/notify') {
      const auth = req.headers.get('Authorization') || '';
      if (!same(auth, `Bearer ${env.ADMIN_TOKEN}`)) return json({ error: 'not allowed' }, 403, headers);
      const pub = unb64u(env.VAPID_PUBLIC);
      const vapid = await importEcKeyPair(unb64u(env.VAPID_PRIVATE), pub, ['sign']);
      const results = {};
      for (const audience of AUDIENCES) {
        const message = body.messages && body.messages[audience];
        if (!message) continue;
        const list = await env.SUBS.list({ prefix: `sub:${audience}:` });
        results[audience] = { sent: 0, removed: 0, failed: 0 };
        for (const { name } of list.keys) {
          const sub = JSON.parse(await env.SUBS.get(name));
          const status = await sendPush(sub, message, vapid, env.VAPID_SUBJECT);
          if (status >= 200 && status < 300) results[audience].sent++;
          else if (status === 404 || status === 410) { await env.SUBS.delete(name); results[audience].removed++; }
          else results[audience].failed++;
        }
      }
      return json({ ok: true, results }, 200, headers);
    }

    return json({ error: 'not found' }, 404, headers);
  },
};
