import { icon, LOGO } from './icons.js';
import * as S from './score.js';
import { rateChart, missedChart, utilChart } from './charts.js';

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

function daysUntil(day) {
  const [y, m, d] = day.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const now = new Date();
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
  return `<section class="card push" id="push" aria-labelledby="push-h">
      <div class="push-head">${icon('bell', 'big')}<div><h2 id="push-h">${copy.title}</h2><p class="muted">${copy.body}</p></div></div>
      <div class="push-body"></div>
    </section>`;
}

async function wirePush(data) {
  const el = document.querySelector('#push .push-body');
  if (!el) return;
  if (isIOS && !standalone) {
    el.innerHTML = `<p class="steps">Add On Time to your Home Screen first. Tap ${icon('share', 'inline')} <b>Share</b>, then ${icon('plusSquare', 'inline')} <b>Add to Home Screen</b>. Open it from there and turn pings on.</p>`;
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
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') return draw(false, 'Pings are blocked. Allow notifications for On Time in Settings, then try again.');
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(data.push.vapidPublic) });
        const res = await fetch(`${data.push.url}/subscribe`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audience: data.view, token: data.push.token, subscription: sub.toJSON() }),
        });
        if (!res.ok) throw new Error(String(res.status));
        draw(true);
        toast(`${icon('bell')} You'll get a ping when a card goes in.`);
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
    } catch {
      draw(false, "Couldn't turn pings on. Try again in a minute.");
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
    ${header(data, `<button class="chip-btn" data-act="preview">${icon('eye')}<span>${esc(data.manager)}'s view</span></button><button class="icon-btn" data-act="lock" aria-label="Lock">${icon('lock')}</button>`)}
    <main class="grid">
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

      <section class="card badges span-2" aria-labelledby="badges-h">
        <div class="card-head"><h2 id="badges-h">${icon('trophy')}Badges</h2><span class="count">${got} of ${badges.length}</span></div>
        ${nextBadge ? `<p class="muted next-badge">Next up: <b>${esc(nextBadge.name)}</b>. ${esc(nextBadge.hint)}.</p>` : ''}
        <ul class="badge-grid">${badges.map((b) => `
          <li class="badge${b.got ? ' got' : ''}">
            <span class="badge-icon">${icon(b.icon)}${b.got ? '' : `<span class="badge-lock">${icon('lock')}</span>`}</span>
            <b>${esc(b.name)}</b><span class="muted">${esc(b.hint)}</span>
            <span class="sr-only">${b.got ? 'Earned' : 'Locked'}</span>
          </li>`).join('')}</ul>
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

      ${pushCard(data, { title: 'Celebrate on your phone', body: 'Get a ping with your streak and XP each time a card goes in.' })}
      <section class="card span-2" aria-labelledby="log-h">
        <div class="card-head"><h2 id="log-h">${icon('calendar')}Cards</h2><span class="count">${stats.onTime} of ${stats.cards} on time since ${S.shortDate(data.routineStart)}</span></div>
        ${cardLog(data, list, { xp })}
      </section>

    </main>
    <footer class="foot">As of ${S.shortDate(data.asOf)}, ${data.asOf.slice(0, 4)}. ${esc(data.sourceLabel || '')}</footer>`;

  rateChart(document.getElementById('rate-chart'), data);
  missedChart(document.getElementById('missed-chart'), data);
  if (data.utilization) utilChart(document.getElementById('util-chart'), data);
  animateIn();
  wirePush(data);
  app.querySelector('[data-act="lock"]').addEventListener('click', lock);
  app.querySelector('[data-act="preview"]').addEventListener('click', () => renderManager(data.managerPreview, { preview: data }));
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
    ${header(data, preview ? '' : `<button class="icon-btn" data-act="lock" aria-label="Lock">${icon('lock')}</button>`)}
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

      ${preview ? '' : pushCard(data, { title: 'Get a ping', body: `A quick notification each time ${esc(first)}'s timecard goes in.` })}
    </main>
    <footer class="foot">As of ${S.shortDate(data.asOf)}, ${data.asOf.slice(0, 4)}. ${esc(data.sourceLabel || '')}</footer>`;

  rateChart(document.getElementById('rate-chart'), data);
  animateIn();
  if (preview) {
    app.querySelector('[data-act="back"]').addEventListener('click', () => { renderOwner(preview); scrollTo(0, 0); });
    return;
  }
  wirePush(data);
  app.querySelector('[data-act="lock"]').addEventListener('click', lock);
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
  if (data.view === 'owner') renderOwner(data);
  else renderManager(data);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
