// Web Push for Cloudflare Workers and Node, using only WebCrypto.
// Payload encryption follows RFC 8291 (aes128gcm). Sender auth follows RFC 8292 (VAPID).

const enc = new TextEncoder();

export function b64u(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64u(str) {
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function concat(...parts) {
  const len = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

// A P-256 key pair from raw parts: d (32 bytes) and the 65-byte uncompressed public point.
export async function importEcKeyPair(dRaw, pubRaw, usages) {
  const jwk = {
    kty: 'EC', crv: 'P-256',
    x: b64u(pubRaw.slice(1, 33)), y: b64u(pubRaw.slice(33, 65)), d: b64u(dRaw), ext: true,
  };
  const alg = usages.includes('sign') ? { name: 'ECDSA', namedCurve: 'P-256' } : { name: 'ECDH', namedCurve: 'P-256' };
  const privateKey = await crypto.subtle.importKey('jwk', jwk, alg, true, usages);
  return { privateKey, publicRaw: pubRaw };
}

// Encrypts one push message. opts.salt and opts.asKeyPair exist only so tests can match RFC 8291.
export async function encryptPayload(plaintext, uaPublicB64, authSecretB64, opts = {}) {
  const uaPublic = unb64u(uaPublicB64);
  const authSecret = unb64u(authSecretB64);
  const salt = opts.salt || crypto.getRandomValues(new Uint8Array(16));

  let asPrivate, asPublic;
  if (opts.asKeyPair) {
    asPrivate = opts.asKeyPair.privateKey;
    asPublic = opts.asKeyPair.publicRaw;
  } else {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    asPrivate = kp.privateKey;
    asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  }

  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, asPrivate, 256));

  const prkKey = await hmac(authSecret, ecdhSecret);
  const keyInfo = concat(enc.encode('WebPush: info'), new Uint8Array([0]), uaPublic, asPublic);
  const ikm = await hmac(prkKey, concat(keyInfo, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm'), new Uint8Array([0, 1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce'), new Uint8Array([0, 1])))).slice(0, 12);

  const body = typeof plaintext === 'string' ? enc.encode(plaintext) : plaintext;
  const padded = concat(body, new Uint8Array([2]));
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, padded));

  const rs = new Uint8Array([0, 0, 0x10, 0]); // 4096
  const header = concat(salt, rs, new Uint8Array([asPublic.length]), asPublic);
  return { body: concat(header, cipher), debug: { ecdhSecret, prkKey, ikm, prk, cek, nonce, header, cipher } };
}

// VAPID: a signed JWT for the push service's origin.
export async function vapidHeader(endpoint, vapid, subject, ttlSeconds = 12 * 3600) {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + ttlSeconds, sub: subject })));
  const unsigned = `${head}.${claims}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, vapid.privateKey, enc.encode(unsigned));
  return `vapid t=${unsigned}.${b64u(sig)}, k=${b64u(vapid.publicRaw)}`;
}

// Sends one notification. Returns the push service's HTTP status.
export async function sendPush(subscription, message, vapid, subject) {
  const { body } = await encryptPayload(JSON.stringify(message), subscription.keys.p256dh, subscription.keys.auth);
  const res = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(subscription.endpoint, vapid, subject),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high', // iPhones can hold back normal-priority pings; reminders must arrive on time.
    },
    body,
  });
  return res.status;
}
