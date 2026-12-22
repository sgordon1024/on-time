import { icon, LOGO } from './icons.js';
import * as S from './score.js';
import { rateChart, missedChart, utilChart } from './charts.js';
import { badgeGrid, wireBadges } from './badges.js';

const app = document.getElementById('app');
const KEY_STORE = 'ontime.key.v1';
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (n) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---------- Locking ----------

const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const normalize = (p) => p.toLowerCase().trim().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');

async function deriveRaw(passphrase, kdf) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(normalize(passphrase)), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64u(kdf.salt), iterations: kdf.iterations, hash: 'SHA-256' }, base, 256));
}

async function openVault(vault, raw) {
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  for (const box of vault.boxes) {
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64u(box.iv) }, key, unb64u(box.ct));
      return JSON.parse(new TextDecoder().decode(plain));
    } catch { /* not this person's box */ }
  }
  return null;
}

function storedKey() {
  try { return JSON.parse(localStorage.getItem(KEY_STORE)); } catch { return null; }
}

async function boot() {
  let vault;
  try {
    vault = await (await fetch('data/vault.json', { cache: 'no-store' })).json();
  } catch {
    app.innerHTML = `<main class="lock"><div class="lock-card">${LOGO}<h1>On Time</h1><p class="lede">Can't reach the data right now. Check your connection and try again.</p></div></main>`;
    return;
  }
  const saved = storedKey();
  if (saved && saved.salt === vault.kdf.salt) {
    const data = await openVault(vault, unb64u(saved.raw));
    if (data) return render(data);
  }
  renderLock(vault);
}

function renderLock(vault) {
  document.body.dataset.view = 'lock';
  app.innerHTML = `
    <main class="lock">
      <div class="lock-card">
        ${LOGO}
        <h1>On Time</h1>
        <p class="lede">Every timecard, in by Friday.</p>
        <form class="lock-form" novalidate>
          <input type="text" name="username" autocomplete="username" value="On Time" class="sr-only" tabindex="-1" aria-hidden="true">
          <label for="pass">Passphrase</label>
          <div class="field">
            <input id="pass" name="password" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go" required>
            <button type="button" class="reveal" aria-label="Show passphrase" aria-pressed="false">${icon('eye')}</button>
          </div>
          <button class="btn primary" type="submit">${icon('lock')}<span>Unlock</span></button>
          <p class="err" role="alert"></p>
          <p class="fine">Stays unlocked on this device until you lock it.</p>
        </form>
      </div>
    </main>`;
  const form = app.querySelector('form');
  const input = form.querySelector('#pass');
  const reveal = form.querySelector('.reveal');
  reveal.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    reveal.setAttribute('aria-pressed', String(show));
    reveal.setAttribute('aria-label', show ? 'Hide passphrase' : 'Show passphrase');
    reveal.innerHTML = icon(show ? 'eyeOff' : 'eye');
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = form.querySelector('.err');
    const btn = form.querySelector('.btn');
    if (!input.value.trim()) { err.textContent = 'Type your passphrase first.'; input.focus(); return; }
    btn.disabled = true;
    btn.querySelector('span').textContent = 'Unlocking…';
    err.textContent = '';
    const raw = await deriveRaw(input.value, vault.kdf);
    const data = await openVault(vault, raw);
    if (!data) {
      btn.disabled = false;
      btn.querySelector('span').textContent = 'Unlock';
      err.textContent = "That passphrase didn't match. Check the words and try again.";
      form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
      return;
    }
    localStorage.setItem(KEY_STORE, JSON.stringify({ salt: vault.kdf.salt, raw: b64u(raw) }));
    render(data);
  });
  setTimeout(() => input.focus(), 50);
}

function lock() {
  localStorage.removeItem(KEY_STORE);
  location.reload();
}

// ---------- Shared pieces ----------

function header(data, actions) {
  return `
    <header class="top">
      <div class="brand">${LOGO}<span>On Time</span></div>
      <div class="actions">${actions}</div>
    </header>`;
}

function statusPill(c) {
  if (!c.submitted) return `<span class="pill next">${icon('next')}Up next</span>`;
  if (c.onTime) {
    const d = c.daysEarly;
    return `<span class="pill ok">${icon('checkCircle')}On time${d > 0 ? ` · ${plural(d, 'day')} early` : ''}</span>`;
  }
  return `<span class="pill late">${icon('late')}Late · ${plural(-c.daysEarly, 'day')}</span>`;
}

function cardLog(data, list, { xp = null, mileLabel } = {}) {
  const rows = [];
  const next = data.next ? [{ ...data.next, submitted: null, onTime: null, note: 'Planned', planned: true }] : [];
  const all = [...list, ...next.filter((n) => !list.some((c) => c.start === n.start))].sort((a, b) => b.start.localeCompare(a.start));
  const xpBy = xp ? Object.fromEntries(xp.map((l) => [l.card.start, l.xp])) : {};
  let mileShown = false;
  for (const c of all) {
    const after = c.submitted ? c.submitted >= data.routineStart : true;
    if (!after && !mileShown) {
      for (const m of data.milestones || []) rows.push(`<li class="mile-row">${icon('flag')}<span><b>${esc(mileLabel ? mileLabel(m) : m.label)}</b> · ${S.shortDate(m.date)}</span></li>`);
      mileShown = true;
    }
    const sub = c.submitted ? `In ${S.weekday(c.submitted)}, ${S.shortDate(c.submitted)}` : `Submit ${S.weekday(data.next.plan)}, ${S.shortDate(data.next.plan)}`;
    rows.push(`
      <li class="log-row${after ? ' on-routine' : ''}">
        <div class="log-main">
          <b>${S.range(c.start, c.end)}</b>
          <span class="muted">${c.hours} hrs · ${sub}${c.note && c.note !== 'Planned' ? ` · ${esc(c.note)}` : ''}</span>
        </div>
        <div class="log-side">${statusPill(c)}${xp && xpBy[c.start] ? `<span class="xp-chip">+${xpBy[c.start]} XP</span>` : ''}</div>
      </li>`);
  }
  return `<ol class="log">${rows.join('')}</ol>`;
}

function rateLegend(data) {
  return `<div class="legend">
    <span><i class="sw old"></i>Before</span>
    <span><i class="sw new"></i>Friday routine</span>
    <span><i class="sw goal"></i>Goal ${data.goal}%</span>
  </div>`;
}

function nextQuarter(q) {
  const [y, n] = q.split('-Q').map(Number);
  return n === 4 ? `Q1 ${y + 1}` : `Q${n + 1} ${y}`;
}

// ?now=2027-01-10T20:00 previews the app at another time. It changes only what's shown.
const NOW_OVERRIDE = (() => {
  const v = new URLSearchParams(location.search).get('now');
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
})();
const nowTime = () => NOW_OVERRIDE || new Date();

function daysUntil(day) {
  const [y, m, d] = day.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const now = nowTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86400000);
}

function countdownText(next) {
  const toPlan = daysUntil(next.plan), toDue = daysUntil(next.due);
  if (toPlan > 1) return { big: plural(toPlan, 'day'), small: 'until submit day' };
  if (toPlan === 1) return { big: 'Tomorrow', small: 'is submit day' };
  if (toPlan === 0) return { big: 'Today', small: 'is submit day' };
  if (toDue >= 0) return { big: toDue === 0 ? 'Tonight' : plural(toDue, 'day'), small: toDue === 0 ? 'is the deadline' : 'until the deadline' };
  return { big: 'Overdue', small: 'submit it now' };
}

// ---------- Notifications ----------

const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function pushCard(data, copy) {
  if (!data.push) return '';
  return `<section class="card push span-2" id="pings" aria-labelledby="pings-h" tabindex="-1">
      <div class="push-head">${icon('bell', 'big')}<div><h2 id="pings-h">Pings</h2><p class="muted">${copy}</p></div></div>
      <ol class="ping-list" aria-label="Recent pings"></ol>
      <div class="push-body"></div>
    </section>`;
}

// A bell in the header that jumps to the pings list. A dot means a ping still needs you.
const pingsButton = (data) => (data.push ? `<button class="icon-btn bell-btn" data-act="pings" aria-label="Pings">${icon('bell')}<span class="dot" hidden></span></button>` : '');

// ---------- Pings list ----------

let pingLog = null; // newest first, from the helper

async function loadPings(data) {
  if (!data.push) return;
  try {
    const res = await fetch(`${data.push.url}/pings`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audience: data.view, token: data.push.token }),
    });
    if (!res.ok) throw new Error(String(res.status));
    pingLog = (await res.json()).pings || [];
  } catch {
    if (!pingLog) pingLog = 'error';
  }
  drawPings(data);
}

// A reminder is done once its card is in (submitted, marked from the phone, or an older card).
function reminderDone(data, start) {
  const c = S.cards(data).find((x) => x.start === start);
  if (c && c.submitted) return true;
  if (data.next && data.next.start === start) return markedSubmitted(data);
  return !data.next || start < data.next.start;
}

const pingWhen = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function drawPings(data) {
  const el = document.querySelector('#pings .ping-list');
  const bell = document.querySelector('[data-act="pings"]');
  if (!el || pingLog === null) return;
  if (pingLog === 'error') {
    el.innerHTML = '<li class="ping-empty muted">Couldn\'t load pings. Check your connection.</li>';
    return;
  }
  // One row per reminded card (the newest reminder, with a count), and one per celebration.
  const rows = [];
  const byCard = new Map();
  for (const p of pingLog) {
    if (p.kind === 'reminder') {
      if (byCard.has(p.card)) { byCard.get(p.card).times++; continue; }
      const row = { ...p, times: 1 };
      byCard.set(p.card, row);
      rows.push(row);
    } else rows.push(p);
  }
  let todo = 0;
  el.innerHTML = rows.slice(0, 8).map((p) => {
    const reminder = p.kind === 'reminder';
    const open = reminder && !reminderDone(data, p.card);
    if (open) todo++;
    const pill = !reminder
      ? `<span class="pill next">${icon('check')}No action needed</span>`
      : open ? `<span class="pill todo">${icon('alert')}To do</span>` : `<span class="pill ok">${icon('checkCircle')}Done</span>`;
    const card = reminder && [...S.cards(data), data.next].find((c) => c && c.start === p.card);
    const what = !reminder || open ? esc(p.body) : `${card ? S.range(card.start, card.end) : 'That card'} is in. Nothing to do.`;
    const sent = `${pingWhen(p.at)}${p.times > 1 ? ` · sent ${p.times} times` : ''}`;
    return `<li class="ping-row${open ? ' open' : ''}">
        <div class="ping-main"><b>${esc(p.title)}</b><span>${what}</span><span class="muted ping-when">${sent}</span>
          ${open ? `<button type="button" class="btn primary ping-go" data-go="status">${icon('next')}<span>Submit it</span></button>` : ''}</div>
        <div class="ping-side">${pill}</div>
      </li>`;
  }).join('') || `<li class="ping-empty muted">No pings yet. ${data.view === 'owner'
    ? 'You only get one if a card isn\'t in by the day before it\'s due, and one when a card goes in.'
    : 'You\'ll get one each time a card goes in.'}</li>`;
  el.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => arrive(`#${b.dataset.go}`)));
  if (bell) {
    bell.querySelector('.dot').hidden = !todo;
    bell.setAttribute('aria-label', todo ? `Pings, ${todo} to do` : 'Pings');
  }
}

// ---------- Icon badge and old reminders ----------

// A 1 on the app icon only while a card needs submitting and pings are going out.
function syncBadge(on) {
  try {
    const p = on ? navigator.setAppBadge?.(1) : navigator.clearAppBadge?.();
    p?.catch?.(() => {});
  } catch { /* not supported here */ }
}

// Once the card is in, reminders still sitting on the phone are out of date: remove them.
async function clearReminderPings() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (!reg) return;
    for (const n of await reg.getNotifications()) if ((n.tag || '').startsWith('due-')) n.close();
  } catch { /* not supported here */ }
}

// ---------- Arriving from a ping ----------

let current = null;

function arrive(hash) {
  if (!hash) return;
  if (!current) return;
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  const smooth = reduceMotion ? 'auto' : 'smooth';
  if (hash === '#status' && current.view === 'owner') {
    const card = document.getElementById('status') || document.getElementById('ld');
    if (!card) return;
    card.scrollIntoView({ block: 'start', behavior: smooth });
    if (submitState(current).level === 'done') toast(`${icon('checkCircle')} <b>All set.</b> That card is already in.`);
    else card.querySelector('.submit-btn')?.focus({ preventScroll: true });
  } else if (hash === '#pings' || hash === '#status') {
    const el = document.getElementById('pings');
    if (!el) return;
    el.scrollIntoView({ block: 'start', behavior: smooth });
    el.focus({ preventScroll: true });
  }
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (!e.data || e.data.type !== 'open') return;
    const hash = new URL(e.data.url).hash;
    if (current) arrive(hash);
    else if (hash) history.replaceState(null, '', hash); // still locked: go there after unlock
  });
}

async function wirePush(data) {
  const el = document.querySelector('#pings .push-body');
  if (!el) return;
  if (isIOS && !standalone) {
    el.innerHTML = `<p class="steps">Add On Time to your Home Screen first. Tap ${icon('share', 'inline')} <b>Share</b> (in Safari's ··· menu on newer iPhones), then ${icon('plusSquare', 'inline')} <b>Add to Home Screen</b>. Open it from there and turn pings on.</p>`;
    return;
  }
  if (!pushSupported) {
    el.innerHTML = '<p class="muted">This browser can\'t get pings. Try it from the Home Screen app on your phone.</p>';
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  const draw = (on, msg = '') => {
    el.innerHTML = on
      ? `<p class="push-on">${icon('checkCircle')}Pings are on for this device.</p><button class="btn ghost" data-push="off">${icon('bellOff')}<span>Turn off</span></button>`
      : `<button class="btn primary" data-push="on">${icon('bell')}<span>Turn on pings</span></button>`;
    if (msg) el.insertAdjacentHTML('beforeend', `<p class="err" role="alert">${msg}</p>`);
  };
  draw(Boolean(existing) && Notification.permission === 'granted');
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-push]');
    if (!b) return;
    b.disabled = true;
    try {
      if (b.dataset.push === 'on') {
        // Subscribe straight from the tap. Safari needs the tap's user gesture for this
        // and asks for notification permission itself; asking first would use the gesture up.
        let sub;
        try {
          sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(data.push.vapidPublic) });
        } catch (err) {
          if (Notification.permission === 'denied') return draw(false, 'Pings are blocked. Allow notifications for On Time in Settings, then try again.');
          throw err;
        }
        const res = await fetch(`${data.push.url}/subscribe`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audience: data.view, token: data.push.token, subscription: sub.toJSON() }),
        });
        if (!res.ok) throw new Error(String(res.status));
        draw(true);
        toast(`${icon('bell')} ${data.view === 'owner' ? "Pings are on. Reminders only come if a card isn't in." : "Pings are on. You'll get one when a card goes in."}`);
      } else {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await fetch(`${data.push.url}/unsubscribe`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audience: data.view, token: data.push.token, endpoint: sub.endpoint }),
          }).catch(() => {});
          await sub.unsubscribe();
        }
        draw(false);
      }
    } catch (err) {
      const why = err && (err.name === 'Error' ? err.message : err.name);
      draw(false, `Couldn't turn pings on${why ? ` (${why})` : ''}. Try again in a minute.`);
    }
  });
}

// ---------- Celebration ----------

function toast(html) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.setAttribute('role', 'status');
  t.innerHTML = `<span class="toast-in">${html}</span>`;
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('in'));
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 400); }, 4200);
}

function confetti(amount = 140) {
  if (reduceMotion) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  document.body.appendChild(c);
  const ctx = c.getContext('2d');
  const dpr = devicePixelRatio || 1;
  const W = innerWidth, H = innerHeight;
  c.width = W * dpr; c.height = H * dpr; ctx.scale(dpr, dpr);
  const css = getComputedStyle(document.body);
  const colors = ['--accent', '--c-new', '--c-old', '--c-orange', '--gold'].map((v) => css.getPropertyValue(v).trim());
  const parts = Array.from({ length: amount }, () => ({
    x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.35,
    vx: (Math.random() - 0.5) * 11, vy: -Math.random() * 13 - 4,
    r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3,
    w: 6 + Math.random() * 6, h: 4 + Math.random() * 6, color: colors[Math.floor(Math.random() * colors.length)],
  }));
  const start = performance.now();
  const tick = (t) => {
    const age = t - start;
    ctx.clearRect(0, 0, W, H);
    for (const p of parts) {
      p.vy += 0.32; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
      ctx.globalAlpha = Math.max(0, 1 - age / 2600);
      ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (age < 2600) requestAnimationFrame(tick); else c.remove();
  };
  requestAnimationFrame(tick);
}

function celebrateNew(view, list, message) {
  const done = S.submitted(list).filter((c) => c.onTime);
  const latest = done.length ? done[done.length - 1].start : '';
  const keyName = `ontime.seen.${view}`;
  const seen = localStorage.getItem(keyName);
  localStorage.setItem(keyName, latest);
  if (!latest || seen === latest) return;
  if (view === 'manager' && seen === null) return; // first visit: no fanfare
  setTimeout(() => { confetti(); toast(message); }, 450);
}

// ---------- Submit status (owner) ----------

const LIVE_STORE = 'ontime.live.v1';
let live = (() => { try { return JSON.parse(localStorage.getItem(LIVE_STORE)); } catch { return null; } })();
let ticker = null;

function setLive(status) {
  live = status;
  try { localStorage.setItem(LIVE_STORE, JSON.stringify(status)); } catch { /* private mode */ }
}

function localDay(day, endOfDay = false) {
  const [y, m, d] = day.split('-').map(Number);
  return endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d);
}

function dayBefore(day) {
  const d = localDay(day);
  d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function markedSubmitted(data) {
  return Boolean(data.next && live && live.card && live.card.start === data.next.start && live.submitted);
}

// How urgent the open card is: done, open, soon, today, warn, critical or late.
function submitState(data) {
  const n = data.next;
  if (!n) return { level: 'done' };
  if (markedSubmitted(data)) return { level: 'done', marked: true };
  const now = nowTime();
  const start = localDay(n.start), due = localDay(n.due, true);
  if (now < start) return { level: 'done' };
  if (now > due) return { level: 'late' };
  const base = { elapsed: (now - start) / (due - start), msLeft: due - now };
  const toDue = daysUntil(n.due), toPlan = daysUntil(n.plan);
  if (toDue <= 0) return { ...base, level: 'critical' };
  if (toDue === 1) return { ...base, level: 'warn' };
  if (toPlan <= 0) return { ...base, level: 'today' };
  if (toPlan === 1) return { ...base, level: 'soon' };
  return { ...base, level: 'open' };
}

function leftText(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

const hourLabel = (h) => (h === 0 ? '12 AM' : h < 12 ? `${h} AM` : h === 12 ? 'noon' : `${h - 12} PM`);

function pingLine(data, st) {
  const n = data.next, hrs = data.remindHours || [];
  const all = hrs.map(hourLabel).join(' and ');
  if (st.level === 'warn') return `Pings at ${all} today and tomorrow until it's in.`;
  if (st.level === 'critical') {
    const h = nowTime().getHours();
    const left = hrs.filter((x) => x > h);
    return left.length ? `One more ping at ${hourLabel(left[0])} if it's still not in.` : 'Last ping sent. Midnight is the deadline.';
  }
  return `Not in by ${S.weekday(dayBefore(n.due))}? Pings ${S.weekday(dayBefore(n.due))} and ${S.weekday(n.due)} at ${all}.`;
}

function statusCard(data, st) {
  const n = data.next;
  const r = n ? S.range(n.start, n.end) : '';
  const planDay = n ? `${S.weekday(n.plan)}, ${S.shortDate(n.plan)}` : '';
  const done = S.submitted(S.cards(data));
  const lastIn = done.length ? done[done.length - 1] : null;
  const c = {
    done: st.marked
      ? { icon: 'checkCircle', eyebrow: 'Submitted', title: `${r} is in`, sub: 'Marked from your phone. The scoreboard catches up after the next check.' }
      : { icon: 'checkCircle', eyebrow: 'Submitted', title: 'All caught up', sub: `${lastIn ? `Everything through ${S.shortDate(lastIn.end)} is in.` : ''}${n ? ` Next up: ${r}, submit ${planDay}.` : ''}` },
    open: { icon: 'clock', eyebrow: 'Not submitted', title: `${r} isn't in yet`, sub: n ? `Submit ${planDay}. ${plural(Math.max(0, daysUntil(n.plan)), 'day')} to go.` : '' },
    soon: { icon: 'clock', eyebrow: 'Not submitted', title: 'Submit tomorrow', sub: `${r} goes in ${planDay}. It's due ${n && S.weekday(n.due)} night.` },
    today: { icon: 'alert', eyebrow: 'Not submitted', title: 'Submit today', sub: `Today is submit day for ${r}. Two minutes and it's done.` },
    warn: { icon: 'alert', eyebrow: 'Not submitted', title: 'Due tomorrow night', sub: `${r} still isn't in. Submit it now and skip the pings.` },
    critical: { icon: 'alert', eyebrow: 'Not submitted', title: 'Due tonight', sub: `${r} is due at midnight.` },
  }[st.level];
  const urgent = ['today', 'warn', 'critical'].includes(st.level);
  const hours = (data.remindHours || []).map(hourLabel).join(' and ');
  return `
    <section class="card status lvl-${st.level} span-2" id="status" aria-labelledby="status-h">
      <div class="status-row">
        <span class="status-icon">${icon(c.icon)}</span>
        <div class="status-copy">
          <p class="status-eyebrow">${c.eyebrow}</p>
          <h2 class="status-title" id="status-h">${esc(c.title)}</h2>
          ${st.level === 'critical' ? `<p class="status-left"><b data-left>${leftText(st.msLeft)}</b> left</p>` : ''}
          <p class="status-sub">${esc(c.sub)}</p>
        </div>
      </div>
      ${st.level !== 'done' ? `<div class="timebar" aria-hidden="true"><i style="width:${Math.min(100, st.elapsed * 100).toFixed(1)}%"></i></div>` : ''}
      ${st.level !== 'done' && data.submitUrl ? `
        <div class="status-actions">
          <a class="btn ${urgent ? 'primary' : 'ghost'} submit-btn" href="${esc(data.submitUrl)}" target="_blank" rel="noopener">${icon('next')}<span>Submit my time</span></a>
          <button type="button" class="linkish" data-mark>Already submitted? Mark it in</button>
        </div>
        <div class="status-confirm" hidden>
          <p><b>Did it go through?</b></p>
          <div class="confirm-row"><button type="button" class="btn primary" data-yes>${icon('check')}<span>Yes, it's in</span></button><button type="button" class="btn ghost" data-no>Not yet</button></div>
          <p class="err" role="alert"></p>
        </div>` : ''}
      ${st.level !== 'done' && data.push && hours ? `<p class="status-pings">${icon('bell')}<span>${pingLine(data, st)}</span></p>` : ''}
    </section>`;
}

function wireSubmit(data, root) {
  const confirm = root && root.querySelector('.status-confirm');
  if (!confirm) return;
  const show = () => { confirm.hidden = false; confirm.querySelector('[data-yes]').focus({ preventScroll: true }); };
  root.querySelector('.submit-btn')?.addEventListener('click', () => setTimeout(show, 1200));
  root.querySelector('[data-mark]')?.addEventListener('click', show);
  root.querySelector('[data-no]')?.addEventListener('click', () => { confirm.hidden = true; });
  root.querySelector('[data-yes]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const err = confirm.querySelector('.err');
    btn.disabled = true;
    err.textContent = '';
    try {
      if (!data.push) throw new Error('no helper');
      const res = await fetch(`${data.push.url}/status`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audience: 'owner', token: data.push.token, action: 'mark', start: data.next.start }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || String(res.status));
      setLive(out.status);
      renderOwner(data);
      scrollTo(0, 0);
      setTimeout(() => { confetti(); toast(`${icon('checkCircle')} <b>Nice.</b> It's in.`); }, 300);
    } catch {
      btn.disabled = false;
      err.textContent = "Couldn't save that. Check your connection and try again.";
    }
  });
}

async function refreshLive(data) {
  if (!data.push || !data.next) return;
  try {
    const res = await fetch(`${data.push.url}/status`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audience: 'owner', token: data.push.token, action: 'get' }),
    });
    if (!res.ok) return;
    const { status } = await res.json();
    const before = `${submitState(data).level}${markedSubmitted(data)}`;
    setLive(status);
    const view = document.body.dataset.view;
    if ((view === 'owner' || view === 'late') && `${submitState(data).level}${markedSubmitted(data)}` !== before) renderOwner(data);
  } catch { /* offline: keep what we have */ }
}

function startTicker(data) {
  clearInterval(ticker);
  const level = submitState(data).level;
  ticker = setInterval(() => {
    const view = document.body.dataset.view;
    if (view !== 'owner' && view !== 'late') { clearInterval(ticker); return; }
    const st = submitState(data);
    if (st.level !== level) { renderOwner(data); return; }
    const left = document.querySelector('[data-left]');
    if (left) left.textContent = leftText(st.msLeft);
    const bar = document.querySelector('.timebar i');
    if (bar && st.elapsed != null) bar.style.width = `${Math.min(100, st.elapsed * 100).toFixed(1)}%`;
  }, 30000);
}

// Late: everything else goes away until the card is in.
function renderLockdown(data) {
  document.body.dataset.view = 'late';
  const n = data.next;
  app.innerHTML = `
    <main class="lockdown" aria-labelledby="ld-h">
      <div class="ld-card" id="ld">
        <span class="ld-icon">${icon('late')}</span>
        <h1 id="ld-h">Your timecard is late</h1>
        <p>${S.range(n.start, n.end)} was due ${S.weekday(n.due)}, ${S.shortDate(n.due)}. Everything else is off until it's in.</p>
        <a class="btn ld-btn submit-btn" href="${esc(data.submitUrl || '#')}" target="_blank" rel="noopener">${icon('next')}<span>Submit my time</span></a>
        <div class="status-confirm" hidden>
          <p><b>Did it go through?</b></p>
          <div class="confirm-row"><button type="button" class="btn ld-yes" data-yes>${icon('check')}<span>Yes, it's in</span></button></div>
          <p class="err" role="alert"></p>
        </div>
      </div>
    </main>`;
  wireSubmit(data, document.getElementById('ld'));
}

// ---------- Owner's view ----------

function streakDots(list) {
  const recent = S.submitted(list).slice(-8);
  return `<ol class="dots" aria-label="Last ${recent.length} cards">${recent.map((c) =>
    `<li class="${c.onTime ? 'ok' : 'late'}" title="${S.range(c.start, c.end)}: ${c.onTime ? 'on time' : 'late'}">${icon(c.onTime ? 'check' : 'late')}<span class="sr-only">${S.range(c.start, c.end)} ${c.onTime ? 'on time' : 'late'}</span></li>`).join('')}
    <li class="todo" title="Next card">${icon('next')}<span class="sr-only">Next card</span></li></ol>`;
}

function ring(rate, goal, size = 132) {
  const r = size / 2 - 10, C = 2 * Math.PI * r;
  const at = (v) => { const a = (v / 100) * 2 * Math.PI - Math.PI / 2; return [size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r]; };
  const [gx, gy] = at(goal);
  return `<svg class="ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
    <circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}"/>
    <circle class="ring-fill" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-dasharray="${C}" stroke-dashoffset="${C}" data-off="${C * (1 - rate / 100)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
    <circle class="ring-goal" cx="${gx}" cy="${gy}" r="5"/>
  </svg>`;
}

function renderOwner(data) {
  const st = submitState(data);
  startTicker(data);
  syncBadge(['warn', 'critical', 'late'].includes(st.level));
  if (st.level === 'done') clearReminderPings();
  if (st.level === 'late') { renderLockdown(data); return; }
  document.body.dataset.view = 'owner';
  const list = S.cards(data);
  const streak = S.currentStreak(list), best = S.bestStreak(list);
  const xp = S.xpLog(list);
  const total = xp.reduce((n, l) => n + l.xp, 0);
  const lvl = S.level(total);
  const badges = S.badges(data, list);
  const got = badges.filter((b) => b.got).length;
  const nextBadge = badges.find((b) => !b.got);
  const stats = S.routineStats(data, list);
  const q = data.quarters[data.quarters.length - 1];
  const cd = data.next ? countdownText(data.next) : null;
  const nextStreakBonus = Math.min(100, streak * 25);
  const milestoneNext = [3, 5, 10, 13, 20, 26, 52].find((n) => n > streak) || streak + 1;
  const qLabel = q.quarter.replace(/(\d{4})-Q(\d)/, 'Q$2 $1');
  const nextQ = nextQuarter(q.quarter);

  app.innerHTML = `
    ${header(data, `<button class="chip-btn" data-act="preview">${icon('eye')}<span>${esc(data.manager)}'s view</span></button>${pingsButton(data)}<button class="icon-btn" data-act="lock" aria-label="Lock">${icon('lock')}</button>`)}
    <main class="grid">
      ${statusCard(data, st)}
      <section class="card hero-streak span-2" aria-labelledby="streak-h">
        <div class="streak-row">
          <div class="flame-wrap">${icon('flame', 'flame')}<b class="streak-num" id="streak-h">${streak}</b></div>
          <div class="streak-copy">
            <h1>${streak === 1 ? 'card' : 'cards'} on time in a row</h1>
            <p class="muted">Best ${best}. ${milestoneNext - streak} more for ${milestoneNext} in a row.</p>
          </div>
        </div>
        ${streakDots(list)}
      </section>

      ${data.next ? `<section class="card quest" aria-labelledby="quest-h">
        <p class="eyebrow">${icon('target')}Next quest</p>
        <h2 id="quest-h">${S.range(data.next.start, data.next.end)}</h2>
        <div class="countdown"><b>${cd.big}</b><span>${cd.small}</span></div>
        <p class="muted">Submit ${S.weekday(data.next.plan)}, ${S.shortDate(data.next.plan)}. Due ${S.weekday(data.next.due)}, ${S.shortDate(data.next.due)}.</p>
        <p class="reward">${icon('gift')}<span>Worth <b>+${100 + 20 + nextStreakBonus} XP</b> on Friday, and ${streak + 1} in a row</span></p>
      </section>` : ''}

      <section class="card level" aria-labelledby="level-h">
        <p class="eyebrow">${icon('medal')}Level ${lvl.number}</p>
        <h2 id="level-h">${lvl.name}</h2>
        <div class="xpbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(lvl.progress * 100)}" aria-label="Progress to the next level"><i style="--p:${lvl.progress}"></i></div>
        <p class="xp-line"><b>${total} XP</b><span class="muted">${lvl.next ? `${lvl.toNext} to ${lvl.next.name}` : 'Top level'}</span></p>
        <ul class="xp-log">${xp.filter((l) => l.xp).slice(-3).reverse().map((l) => `<li><span>${S.range(l.card.start, l.card.end)}</span><span class="muted">${l.parts.map((p) => p[0]).join(' · ')}</span><b>+${l.xp}</b></li>`).join('')}</ul>
      </section>

      <section class="card goal-card" aria-labelledby="goal-h">
        <p class="eyebrow">${icon('trend')}On-time rate</p>
        <div class="goal-row">
          <div class="ring-wrap">${ring(q.rate, data.goal)}<div class="ring-num"><b>${pct(q.rate)}</b><span>${qLabel}${q.final ? '' : '<br>so far'}</span></div></div>
          <div class="goal-copy">
            <h2 id="goal-h">Goal ${data.goal}%. Aim ${data.stretch}%.</h2>
            <p class="muted">${nextQ} starts clean. Every card on time makes it ${data.stretch}%.</p>
          </div>
        </div>
      </section>

      <section class="card badges span-2" id="badges" aria-labelledby="badges-h">
        <div class="card-head"><h2 id="badges-h">${icon('trophy')}Badges</h2><span class="count">${got} of ${badges.length} collected</span></div>
        ${nextBadge ? `<p class="muted next-badge">Next up: <b>${esc(nextBadge.name)}</b>. ${esc(nextBadge.hint)}${nextBadge.progress ? `. You're at ${esc(nextBadge.progress.label.replace(/ in a row$/, ''))}` : ''}.</p>` : ''}
        ${badgeGrid(badges)}
      </section>

      <section class="card span-2" aria-labelledby="trend-h">
        <div class="card-head"><h2 id="trend-h">${icon('chart')}On-time rate by quarter</h2></div>
        ${rateLegend(data)}
        <div class="chart" id="rate-chart"></div>
      </section>

      <section class="card" aria-labelledby="missed-h">
        <div class="card-head"><h2 id="missed-h">Missed deadlines</h2></div>
        <div class="legend"><span><i class="sw sq old"></i>Before</span><span><i class="sw sq new"></i>Friday routine</span></div>
        <div class="chart" id="missed-chart"></div>
      </section>

      ${data.utilization ? `<section class="card" aria-labelledby="util-h">
        <div class="card-head"><h2 id="util-h">Utilization</h2></div>
        <div class="legend"><span><i class="sw billable"></i>Billable</span><span><i class="sw adjusted"></i>Adjusted</span></div>
        <div class="chart" id="util-chart"></div>
      </section>` : ''}

      ${data.hours ? `<section class="card" aria-labelledby="hours-h">
        <div class="card-head"><h2 id="hours-h">Hours by category</h2><span class="count">${Math.round(data.hours.reduce((n, h) => n + h.hours, 0)).toLocaleString()} hrs</span></div>
        <ul class="hbars">${(() => {
          const sum = data.hours.reduce((n, h) => n + h.hours, 0);
          const max = Math.max(...data.hours.map((h) => h.hours));
          return [...data.hours].sort((a, b) => b.hours - a.hours).map((h) => `<li><span>${esc(h.category)}</span><span class="hbar"><i style="width:${(h.hours / max) * 100}%"></i></span><b>${h.hours.toLocaleString()}</b><span class="muted">${((h.hours / sum) * 100).toFixed(0)}%</span></li>`).join('');
        })()}</ul>
      </section>` : ''}

      ${pushCard(data, 'Reminders come only in the 2 days before a card is due, and only if it isn\'t in yet. You get one more when it goes in.')}
      <section class="card span-2" aria-labelledby="log-h">
        <div class="card-head"><h2 id="log-h">${icon('calendar')}Cards</h2><span class="count">${stats.onTime} of ${stats.cards} on time since ${S.shortDate(data.routineStart)}</span></div>
        ${cardLog(data, list, { xp })}
      </section>

    </main>
    <footer class="foot">As of ${S.shortDate(data.asOf)}, ${data.asOf.slice(0, 4)}. ${esc(data.sourceLabel || '')}<br><span class="credit">Badge animations: <a href="https://googlefonts.github.io/noto-emoji-animation/" target="_blank" rel="noopener">Noto Emoji</a> by Google, CC BY 4.0.</span></footer>`;

  rateChart(document.getElementById('rate-chart'), data);
  missedChart(document.getElementById('missed-chart'), data);
  wireBadges(document.getElementById('badges'), badges, {
    onNew: (list) => setTimeout(() => toast(`${icon('trophy')} New sticker: <b>${list.map((b) => esc(b.name)).join(', ')}</b>`), 900),
  });
  if (data.utilization) utilChart(document.getElementById('util-chart'), data);
  animateIn();
  wirePush(data);
  wireSubmit(data, document.getElementById('status'));
  app.querySelector('[data-act="lock"]').addEventListener('click', lock);
  app.querySelector('[data-act="preview"]').addEventListener('click', () => renderManager(data.managerPreview, { preview: data }));
  app.querySelector('[data-act="pings"]')?.addEventListener('click', () => arrive('#pings'));
  drawPings(data);
  const last = xp.filter((l) => l.xp).slice(-1)[0];
  if (last) celebrateNew('owner', list, `${icon('flame')} <b>${streak} in a row!</b> +${last.xp} XP`);
}

// ---------- Manager's view ----------

function renderManager(data, { preview = null } = {}) {
  document.body.dataset.view = 'manager';
  scrollTo(0, 0);
  const list = S.cards(data);
  const streak = S.currentStreak(list);
  const stats = S.routineStats(data, list);
  const qs = data.quarters;
  const q = qs[qs.length - 1], prev = qs[qs.length - 2];
  const change = prev ? q.rate - prev.rate : 0;
  const qLabel = q.quarter.replace(/(\d{4})-Q(\d)/, 'Q$2 $1');
  const first = data.person.split(' ')[0];
  const avg = stats.avgEarly ? stats.avgEarly.toFixed(1).replace(/\.0$/, '') : '0';

  app.innerHTML = `
    ${preview ? `<div class="preview-bar"><button class="chip-btn" data-act="back">${icon('back')}<span>Back</span></button><span>This is what ${esc(preview.manager)} sees</span></div>` : ''}
    ${header(data, preview ? '' : `${pingsButton(data)}<button class="icon-btn" data-act="lock" aria-label="Lock">${icon('lock')}</button>`)}
    <main class="grid">
      <section class="card hero-rate span-2" aria-labelledby="rate-h">
        <p class="eyebrow">${esc(data.person)} · timecards</p>
        <div class="rate-row">
          <b class="rate-num" id="rate-h">${pct(q.rate)}</b>
          <div class="rate-copy">
            <span>on time in ${qLabel}${q.final ? '' : ', so far'}</span>
            ${prev ? `<span class="delta ${change >= 0 ? 'up' : 'down'}">${icon(change >= 0 ? 'trend' : 'late')}${change >= 0 ? 'Up' : 'Down'} ${Math.abs(change).toFixed(1)} pts from ${prev.quarter.replace(/(\d{4})-Q(\d)/, 'Q$2')}</span>` : ''}
          </div>
        </div>
        <div class="goalbar" role="img" aria-label="${pct(q.rate)} against a ${data.goal}% goal and ${data.stretch}% aim">
          <div class="goalbar-track"><i style="--p:${q.rate / 100}"></i></div>
          <span class="goalbar-mark" style="--at:${data.goal / 100}"><b>Goal ${data.goal}%</b></span>
          <span class="goalbar-mark end"><b>Aim ${data.stretch}%</b></span>
        </div>
      </section>

      <section class="card since" aria-labelledby="since-h">
        <p class="eyebrow" id="since-h">${icon('routine')}Since the Friday routine began, ${S.shortDate(data.routineStart)}</p>
        <ul class="stat-row">
          <li><b>${stats.onTime} of ${stats.cards}</b><span>cards on time</span></li>
          <li><b>${avg}</b><span>days early, on average</span></li>
          <li><b>${icon('flame', 'flame sm')}${streak}</b><span>in a row</span></li>
        </ul>
      </section>

      ${data.note ? `<section class="card note" aria-label="A note from ${esc(first)}">
        <h2>${esc(data.note.title)}</h2>
        <p>${esc(data.note.body.replace('{nextQuarter}', nextQuarter(q.quarter)))}</p>
        <p class="sig">${esc(data.note.sig)}</p>
      </section>` : ''}

      <section class="card span-2" aria-labelledby="trend-h">
        <div class="card-head"><h2 id="trend-h">On-time rate by quarter</h2></div>
        ${rateLegend(data)}
        <div class="chart" id="rate-chart"></div>
      </section>

      ${data.changes ? `<section class="card changed" aria-labelledby="changed-h">
        <h2 id="changed-h">What changed</h2>
        <ul class="change-list">${(data.changes || []).map((c) => `<li>${icon(c.icon)}<div><b>${esc(c.title)}</b><span class="muted">${esc(c.detail)}</span></div></li>`).join('')}</ul>
      </section>` : ''}

      ${data.next ? `<section class="card next-card" aria-labelledby="next-h">
        <p class="eyebrow">${icon('next')}Next card</p>
        <h2 id="next-h">${S.range(data.next.start, data.next.end)}</h2>
        <div class="countdown"><b>${countdownText(data.next).big}</b><span>${countdownText(data.next).small}</span></div>
        <p class="muted">Going in ${S.weekday(data.next.plan)}, ${S.shortDate(data.next.plan)}. Due ${S.weekday(data.next.due)}, ${S.shortDate(data.next.due)}.</p>
      </section>` : ''}

      <section class="card span-2" aria-labelledby="log-h">
        <div class="card-head"><h2 id="log-h">Recent cards</h2></div>
        ${cardLog(data, list)}
      </section>

      ${preview ? '' : pushCard(data, `One ping each time ${esc(first)}'s timecard goes in. Nothing for you to do.`)}
    </main>
    <footer class="foot">As of ${S.shortDate(data.asOf)}, ${data.asOf.slice(0, 4)}. ${esc(data.sourceLabel || '')}</footer>`;

  rateChart(document.getElementById('rate-chart'), data);
  animateIn();
  if (preview) {
    app.querySelector('[data-act="back"]').addEventListener('click', () => { renderOwner(preview); scrollTo(0, 0); });
    return;
  }
  wirePush(data);
  syncBadge(false);
  app.querySelector('[data-act="lock"]').addEventListener('click', lock);
  app.querySelector('[data-act="pings"]')?.addEventListener('click', () => arrive('#pings'));
  drawPings(data);
  const done = S.submitted(list).filter((c) => c.onTime);
  const last = done[done.length - 1];
  if (last) celebrateNew('manager', list, `${icon('checkCircle')} New card in: <b>${S.range(last.start, last.end)}</b>, ${last.daysEarly > 0 ? `${plural(last.daysEarly, 'day')} early` : 'on time'}`);
}

function animateIn() {
  requestAnimationFrame(() => {
    document.querySelectorAll('.ring-fill').forEach((c) => { c.style.strokeDashoffset = c.dataset.off; });
    document.querySelectorAll('.xpbar, .goalbar-track').forEach((b) => b.classList.add('go'));
  });
}

function render(data) {
  current = data;
  if (data.view === 'owner') {
    renderOwner(data);
    // Wait briefly for the live status, so a tapped reminder lands on the right state.
    Promise.race([refreshLive(data), new Promise((r) => setTimeout(r, 2500))]).then(() => arrive(location.hash));
  } else {
    renderManager(data);
    arrive(location.hash);
  }
  loadPings(data);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (data.view === 'owner') refreshLive(data);
    loadPings(data);
  });
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
