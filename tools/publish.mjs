// Encrypts the private data into data/vault.json, one locked box per person.
// Reads source.json and secrets.json from ~/.config/on-time (or $ONTIME_HOME). Nothing private is written to the repo.
//
//   node tools/publish.mjs            write data/vault.json
//   node tools/publish.mjs --notify   also send the celebration ping for the newest on-time card

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { celebration, cards, currentStreak } from '../score.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const home = process.env.ONTIME_HOME || path.join(process.env.HOME, '.config', 'on-time');
const source = JSON.parse(fs.readFileSync(path.join(home, 'source.json'), 'utf8'));
const secrets = JSON.parse(fs.readFileSync(path.join(home, 'secrets.json'), 'utf8'));

const b64u = (b) => Buffer.from(b).toString('base64url');
const unb64u = (s) => new Uint8Array(Buffer.from(s, 'base64url'));

function push(audience) {
  if (!secrets.workerUrl) return null;
  return { url: secrets.workerUrl, token: secrets.pushTokens[audience], vapidPublic: secrets.vapid.publicKey };
}

const shared = {
  asOf: source.asOf,
  person: source.person,
  manager: source.manager,
  goal: source.goal,
  stretch: source.stretch,
  routineStart: source.routineStart,
  next: source.next,
  quarters: source.quarters,
  weeks: source.weeks,
  sourceLabel: source.sourceLabel,
};

const manager = {
  view: 'manager',
  ...shared,
  milestones: source.milestones.map((m) => ({ date: m.date, label: m.managerLabel })),
  note: source.note,
  changes: source.changes,
};

const owner = {
  view: 'owner',
  ...shared,
  milestones: source.milestones.map((m) => ({ date: m.date, label: m.ownerLabel, detail: m.detail })),
  utilization: source.utilization,
  hours: source.hours,
  managerPreview: manager,
  submitUrl: source.submitUrl,
  remindHours: source.remindHours,
};

export const normalize = (p) => p.toLowerCase().trim().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');

async function key(passphrase) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(normalize(passphrase)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: unb64u(secrets.kdf.salt), iterations: secrets.kdf.iterations, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt'],
  );
}

async function box(payload, passphrase) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(JSON.stringify(payload));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(passphrase), data);
  return { iv: b64u(iv), ct: b64u(ct) };
}

const boxes = [
  await box({ ...owner, push: push('owner') }, secrets.passphrases.owner),
  await box({ ...manager, push: push('manager') }, secrets.passphrases.manager),
];
if (crypto.getRandomValues(new Uint8Array(1))[0] & 1) boxes.reverse();

const vault = { v: 1, kdf: { name: 'PBKDF2-SHA256', salt: secrets.kdf.salt, iterations: secrets.kdf.iterations }, boxes };
fs.writeFileSync(path.join(root, 'data', 'vault.json'), JSON.stringify(vault) + '\n');
console.log(`data/vault.json written (as of ${source.asOf}, ${source.weeks.length} cards)`);

// Tell the push helper which card is open, so weekend pings and the app's status stay in step.
if (secrets.workerUrl && source.next) {
  const res = await fetch(`${secrets.workerUrl}/status`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secrets.adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'set', card: source.next, submitted: false, streak: currentStreak(cards(source)) }),
  });
  const out = await res.json().catch(() => ({}));
  console.log('Open card:', res.status, out.status ? `${out.status.card.start} due ${out.status.card.due}, submitted ${out.status.submitted}` : JSON.stringify(out));
}

if (process.argv.includes('--notify')) {
  if (!secrets.workerUrl) { console.log('No push helper yet, skipped the ping.'); process.exit(0); }
  const messages = celebration(source);
  if (!messages) { console.log('Newest card is not on time, no ping.'); process.exit(0); }
  const res = await fetch(`${secrets.workerUrl}/notify`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secrets.adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages }),
  });
  console.log('Ping:', res.status, await res.text());
}
