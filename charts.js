// Small SVG charts drawn by hand: a quarterly rate line and bar charts. Each redraws on resize.

import { parseDay, shortDate, quarterOf, quarterStart } from './score.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (n) => `${Number.isInteger(n) ? n : n.toFixed(1)}%`;

function qLabel(q) {
  const [y, n] = q.split('-Q');
  return { top: `Q${n}`, bottom: `’${y.slice(2)}`, long: `Q${n} ${y}` };
}

// Where a date sits inside its quarter, 0 to 1.
function quarterFraction(day) {
  const q = quarterOf(day);
  const start = parseDay(quarterStart(q));
  const [y, n] = q.split('-Q').map(Number);
  const end = n === 4 ? new Date(Date.UTC(y + 1, 0, 1)) : new Date(Date.UTC(y, n * 3, 1));
  return (parseDay(day) - start) / (end - start);
}

function observe(el, draw) {
  let last = 0;
  const ro = new ResizeObserver(() => {
    const w = Math.round(el.clientWidth);
    if (w && w !== last) { last = w; draw(w); }
  });
  ro.observe(el);
}

function tooltip(el) {
  let tip = el.querySelector('.tip');
  if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('role', 'status'); el.appendChild(tip); }
  return {
    show(html, x, y, w) {
      tip.innerHTML = html;
      tip.style.opacity = '1';
      const tw = tip.offsetWidth;
      const left = Math.max(4, Math.min(w - tw - 4, x - tw / 2));
      tip.style.transform = `translate(${left}px, ${Math.max(0, y - tip.offsetHeight - 12)}px)`;
    },
    hide() { tip.style.opacity = '0'; },
  };
}

// Quarterly on-time rate, colored by era, with goal and stretch lines.
export function rateChart(el, data) {
  const quarters = data.quarters;
  const routineQ = quarterOf(data.routineStart);
  const svgHost = document.createElement('div');
  svgHost.className = 'chart-svg';
  el.appendChild(svgHost);
  const tip = tooltip(el);

  observe(el, (w) => {
    const h = Math.max(260, Math.min(340, Math.round(w * 0.6)));
    const m = { t: 34, r: 14, b: 40, l: 38 };
    const iw = w - m.l - m.r, ih = h - m.t - m.b;
    const band = iw / quarters.length;
    const x = (i) => m.l + band * i + band / 2;
    const y = (v) => m.t + ih - (v / 100) * ih;
    const isNew = (q) => q.quarter >= routineQ;

    let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="On-time rate by quarter, from ${pct(quarters[0].rate)} to ${pct(quarters[quarters.length - 1].rate)}. Goal ${data.goal}%.">`;
    for (const v of [0, 25, 50, 75]) {
      s += `<line class="gl${v === 0 ? ' base' : ''}" x1="${m.l}" x2="${w - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
      s += `<text class="tick" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`;
    }
    s += `<line class="goal" x1="${m.l}" x2="${w - m.r}" y1="${y(data.goal)}" y2="${y(data.goal)}"/>`;
    s += `<text class="goal-label" x="${m.l + 4}" y="${y(data.goal) - 5}">Goal ${data.goal}%</text>`;
    s += `<line class="stretch" x1="${m.l}" x2="${w - m.r}" y1="${y(data.stretch)}" y2="${y(data.stretch)}"/>`;
    s += `<text class="goal-label" x="${m.l + 4}" y="${y(data.stretch) - 5}">Aim ${data.stretch}%</text>`;

    // Milestones
    for (const mi of data.milestones || []) {
      const qi = quarters.findIndex((q) => q.quarter === quarterOf(mi.date));
      if (qi < 0) continue;
      const mx = m.l + band * qi + band * quarterFraction(mi.date);
      const anchor = mx > w * 0.6 ? 'end' : 'start';
      const tx = anchor === 'end' ? mx - 6 : mx + 6;
      s += `<line class="mile" x1="${mx}" x2="${mx}" y1="${m.t - 20}" y2="${m.t + ih}"/>`;
      s += `<circle class="mile-dot" cx="${mx}" cy="${m.t - 20}" r="3.5"/>`;
      s += `<text class="mile-label" x="${tx}" y="${m.t - 16}" text-anchor="${anchor}">${esc(mi.label)} <tspan class="mile-date">${shortDate(mi.date)}</tspan></text>`;
    }

    // Line segments, colored by the era of the point they end on, dashed into an unfinished quarter.
    for (let i = 1; i < quarters.length; i++) {
      const a = quarters[i - 1], b = quarters[i];
      s += `<line class="seg ${isNew(b) ? 'new' : 'old'}${b.final ? '' : ' open'}" x1="${x(i - 1)}" y1="${y(a.rate)}" x2="${x(i)}" y2="${y(b.rate)}"/>`;
    }
    quarters.forEach((q, i) => {
      s += `<circle class="pt ${isNew(q) ? 'new' : 'old'}" cx="${x(i)}" cy="${y(q.rate)}" r="4.5"/>`;
      const l = qLabel(q.quarter);
      s += `<text class="tick" x="${x(i)}" y="${h - m.b + 17}" text-anchor="middle">${l.top}</text>`;
      s += `<text class="tick sub" x="${x(i)}" y="${h - m.b + 31}" text-anchor="middle">${l.bottom}</text>`;
    });
    const li = quarters.length - 1, lq = quarters[li];
    s += `<text class="pt-label" x="${x(li) + 4}" y="${y(lq.rate) - 14}" text-anchor="end">${pct(lq.rate)}${lq.final ? '' : ' so far'}</text>`;

    // Best finished quarter before the routine
    const before = quarters.filter((q) => !isNew(q));
    if (before.length) {
      const best = before.reduce((a, b) => (b.rate > a.rate ? b : a));
      const bi = quarters.indexOf(best);
      s += `<text class="pt-note" x="${x(bi) + 8}" y="${y(best.rate) - 10}" text-anchor="start">Best ${pct(best.rate)}</text>`;
    }

    s += `<line class="cross" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" style="opacity:0"/>`;
    s += `<rect class="hit" x="${m.l}" y="0" width="${iw}" height="${h}"/>`;
    s += '</svg>';
    svgHost.innerHTML = s;

    const svg = svgHost.querySelector('svg');
    const cross = svg.querySelector('.cross');
    const pts = svg.querySelectorAll('.pt');
    const move = (ev) => {
      const r = svg.getBoundingClientRect();
      const px = ev.clientX - r.left;
      const i = Math.max(0, Math.min(quarters.length - 1, Math.floor((px - m.l) / band)));
      const q = quarters[i];
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.style.opacity = '1';
      pts.forEach((p, j) => p.classList.toggle('on', j === i));
      const miles = (data.milestones || []).filter((mi) => quarterOf(mi.date) === q.quarter);
      tip.show(
        `<b>${qLabel(q.quarter).long}</b><span>${pct(q.rate)} on time${q.final ? '' : ' so far'}</span><span>${q.missed} missed</span>` +
        miles.map((mi) => `<span class="tip-mile">${esc(mi.label)}, ${shortDate(mi.date)}</span>`).join(''),
        x(i), y(q.rate), w,
      );
    };
    const leave = () => { cross.style.opacity = '0'; pts.forEach((p) => p.classList.remove('on')); tip.hide(); };
    const hit = svg.querySelector('.hit');
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', move);
    hit.addEventListener('pointerleave', leave);
  });
}

function roundTop(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

// Missed deadlines per quarter.
export function missedChart(el, data) {
  const quarters = data.quarters;
  const routineQ = quarterOf(data.routineStart);
  const host = document.createElement('div');
  host.className = 'chart-svg';
  el.appendChild(host);
  const tip = tooltip(el);
  observe(el, (w) => {
    const h = 190, m = { t: 22, r: 8, b: 40, l: 8 };
    const iw = w - m.l - m.r, ih = h - m.t - m.b;
    const max = Math.max(...quarters.map((q) => q.missed), 1);
    const band = iw / quarters.length, bw = Math.min(34, band * 0.62);
    const peak = quarters.reduce((a, b) => (b.missed > a.missed ? b : a));
    let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Missed deadlines by quarter. Peak ${peak.missed} in ${qLabel(peak.quarter).long}; latest ${quarters[quarters.length - 1].missed}.">`;
    s += `<line class="gl base" x1="${m.l}" x2="${w - m.r}" y1="${m.t + ih}" y2="${m.t + ih}"/>`;
    quarters.forEach((q, i) => {
      const bh = Math.max(2, (q.missed / max) * ih);
      const bx = m.l + band * i + (band - bw) / 2, by = m.t + ih - bh;
      s += `<path class="bar ${q.quarter >= routineQ ? 'new' : 'old'}" d="${roundTop(bx, by, bw, bh, 4)}" data-i="${i}"/>`;
      if (q === peak || i === quarters.length - 1) s += `<text class="bar-val" x="${bx + bw / 2}" y="${by - 6}" text-anchor="middle">${q.missed}</text>`;
      const l = qLabel(q.quarter);
      s += `<text class="tick" x="${bx + bw / 2}" y="${h - m.b + 17}" text-anchor="middle">${l.top}</text>`;
      s += `<text class="tick sub" x="${bx + bw / 2}" y="${h - m.b + 31}" text-anchor="middle">${l.bottom}</text>`;
    });
    s += `<rect class="hit" x="${m.l}" y="0" width="${iw}" height="${h}"/></svg>`;
    host.innerHTML = s;
    const svg = host.querySelector('svg');
    const bars = svg.querySelectorAll('.bar');
    const move = (ev) => {
      const r = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(quarters.length - 1, Math.floor((ev.clientX - r.left - m.l) / band)));
      const q = quarters[i];
      bars.forEach((b, j) => b.classList.toggle('dim', j !== i));
      tip.show(`<b>${qLabel(q.quarter).long}</b><span>${q.missed} missed deadline${q.missed === 1 ? '' : 's'}${q.final ? '' : ' so far'}</span>`, m.l + band * i + band / 2, m.t + ih - (q.missed / max) * ih, w);
    };
    const hit = svg.querySelector('.hit');
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', move);
    hit.addEventListener('pointerleave', () => { bars.forEach((b) => b.classList.remove('dim')); tip.hide(); });
  });
}

// Utilization by year: billable and adjusted, with the target line.
export function utilChart(el, data) {
  const rows = data.utilization;
  const host = document.createElement('div');
  host.className = 'chart-svg';
  el.appendChild(host);
  const tip = tooltip(el);
  observe(el, (w) => {
    const h = 210, m = { t: 24, r: 10, b: 30, l: 36 };
    const iw = w - m.l - m.r, ih = h - m.t - m.b;
    const y = (v) => m.t + ih - (v / 100) * ih;
    const band = iw / rows.length, bw = Math.min(48, band * 0.32), gap = 2;
    const target = rows[rows.length - 1].target;
    let s = `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="Utilization by year against an ${target}% target.">`;
    for (const v of [0, 50, 100]) {
      s += `<line class="gl${v === 0 ? ' base' : ''}" x1="${m.l}" x2="${w - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
      s += `<text class="tick" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`;
    }
    rows.forEach((r, i) => {
      const cx = m.l + band * i + band / 2;
      [['billable', r.billable, cx - bw - gap / 2], ['adjusted', r.adjusted, cx + gap / 2]].forEach(([k, v, bx]) => {
        const by = y(v), bh = m.t + ih - by;
        s += `<path class="bar ${k}" d="${roundTop(bx, by, bw, bh, 4)}"/>`;
        const near = Math.abs(by - y(r.target)) < 16;
        s += near
          ? `<rect class="val-pill" x="${bx + bw / 2 - 19}" y="${by + 6}" width="38" height="17" rx="8.5"/><text class="bar-val sm" x="${bx + bw / 2}" y="${by + 18.5}" text-anchor="middle">${pct(v)}</text>`
          : `<text class="bar-val sm" x="${bx + bw / 2}" y="${by - 6}" text-anchor="middle">${pct(v)}</text>`;
      });
      s += `<text class="tick" x="${cx}" y="${h - 10}" text-anchor="middle">${r.year}${r.final ? '' : ' so far'}</text>`;
    });
    s += `<line class="goal" x1="${m.l}" x2="${w - m.r}" y1="${y(target)}" y2="${y(target)}"/>`;
    s += `<text class="goal-label" x="${w - m.r}" y="${y(target) - 5}" text-anchor="end">Target ${target}%</text>`;
    s += `<rect class="hit" x="${m.l}" y="0" width="${iw}" height="${h}"/></svg>`;
    host.innerHTML = s;
    const svg = host.querySelector('svg');
    const move = (ev) => {
      const b = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(rows.length - 1, Math.floor((ev.clientX - b.left - m.l) / band)));
      const r = rows[i];
      tip.show(`<b>${r.year}${r.final ? '' : ' so far'}</b><span>Billable ${pct(r.billable)}</span><span>Adjusted ${pct(r.adjusted)}</span><span>Target ${r.target}%</span>`, m.l + band * i + band / 2, y(Math.max(r.billable, r.adjusted)), w);
    };
    const hit = svg.querySelector('.hit');
    hit.addEventListener('pointermove', move);
    hit.addEventListener('pointerdown', move);
    hit.addEventListener('pointerleave', () => tip.hide());
  });
}
