// Streaks, XP, levels and badges. Shared by the app and the notify script.

const DAY = 86400000;

export function parseDay(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function daysBetween(a, b) {
  return Math.round((parseDay(b) - parseDay(a)) / DAY);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function shortDate(s) {
  const d = parseDay(s);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function weekday(s) {
  return WEEKDAYS[parseDay(s).getUTCDay()];
}

// "Dec 14 to 20" or "Dec 28 to Jan 3"
export function range(start, end) {
  const a = parseDay(start), b = parseDay(end);
  const same = a.getUTCMonth() === b.getUTCMonth();
  return `${shortDate(start)} to ${same ? b.getUTCDate() : shortDate(end)}`;
}

export function isMonthEnd(end) {
  const d = parseDay(end);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.getUTCDate() === 1;
}

// Cards oldest first, with derived fields.
export function cards(data) {
  return [...data.weeks]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((w) => ({
      ...w,
      daysEarly: w.submitted ? daysBetween(w.submitted, w.due) : null,
      beforeWeek: w.submitted ? daysBetween(w.submitted, w.start) > 0 : false,
      monthEnd: isMonthEnd(w.end),
      onRoutine: w.submitted ? w.submitted >= data.routineStart : false,
    }));
}

export function submitted(list) {
  return list.filter((c) => c.submitted);
}

export function currentStreak(list) {
  let n = 0;
  for (const c of submitted(list).reverse()) {
    if (!c.onTime) break;
    n++;
  }
  return n;
}

export function bestStreak(list) {
  let best = 0, run = 0;
  for (const c of submitted(list)) {
    run = c.onTime ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

// XP per card: 100 for on time, +10 a day early (up to 50), +50 for a month-end card,
// and a streak bonus of 25 for each card already in the run (up to 100). Late cards earn 0.
export function xpLog(list) {
  let run = 0;
  return submitted(list).map((c) => {
    if (!c.onTime) { run = 0; return { card: c, xp: 0, parts: [] }; }
    run++;
    const parts = [['On time', 100]];
    const early = Math.min(50, Math.max(0, c.daysEarly) * 10);
    if (early) parts.push([`${c.daysEarly} day${c.daysEarly === 1 ? '' : 's'} early`, early]);
    if (c.monthEnd) parts.push(['Month end', 50]);
    const streak = Math.min(100, (run - 1) * 25);
    if (streak) parts.push([`Streak x${run}`, streak]);
    return { card: c, xp: parts.reduce((n, p) => n + p[1], 0), parts };
  });
}

export const LEVELS = [
  { name: 'Rookie', xp: 0 },
  { name: 'Regular', xp: 300 },
  { name: 'Reliable', xp: 800 },
  { name: 'Clockwork', xp: 1500 },
  { name: 'Ahead of time', xp: 2500 },
  { name: 'On Time legend', xp: 4000 },
];

export function level(xp) {
  let i = 0;
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1].xp) i++;
  const cur = LEVELS[i], next = LEVELS[i + 1] || null;
  const progress = next ? (xp - cur.xp) / (next.xp - cur.xp) : 1;
  return { number: i + 1, name: cur.name, next, toNext: next ? next.xp - xp : 0, progress };
}

const BEST_BEFORE = (data) => Math.max(...data.quarters.filter((q) => q.quarter < quarterOf(data.routineStart)).map((q) => q.rate));

export function quarterOf(day) {
  const d = parseDay(day);
  return `${d.getUTCFullYear()}-Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

export function quarterStart(q) {
  const [y, n] = q.split('-Q').map(Number);
  return `${y}-${String((n - 1) * 3 + 1).padStart(2, '0')}-01`;
}

function perfectMonth(list) {
  const byMonth = {};
  for (const c of list) (byMonth[c.end.slice(0, 7)] ||= []).push(c);
  return Object.values(byMonth).some((m) => m.length >= 4 && m.every((c) => c.submitted && c.onTime));
}

// Badges are stickers. Each has an animated emoji (Google Noto, CC BY 4.0), a rarity tier,
// and, while locked, how close it is.
export function badges(data, list) {
  const best = bestStreak(list);
  const streak = currentStreak(list);
  const finals = data.quarters.filter((q) => q.final && q.quarter >= quarterOf(data.routineStart));
  const bestBefore = BEST_BEFORE(data);
  const q = data.quarters[data.quarters.length - 1];
  const qName = q ? q.quarter.replace(/\d{4}-Q(\d)/, 'Q$1') : '';
  const inARow = (n) => ({ now: Math.min(streak, n), of: n, label: `${streak} of ${n} in a row` });
  const rateTo = (target) => (q ? { now: Math.min(q.rate, target), of: target, label: `${qName} so far: ${Number.isInteger(q.rate) ? q.rate : q.rate.toFixed(1)}%` } : null);
  const all = [
    { id: 'fresh', emoji: '1f331', char: '🌱', tier: 'common', name: 'Fresh start', hint: 'First on-time card on the Friday routine', got: list.some((c) => c.onRoutine && c.onTime) },
    { id: 'early', emoji: '1f413', char: '🐓', tier: 'common', name: 'Early bird', hint: 'In 2 or more days before the deadline', got: list.some((c) => c.onTime && c.daysEarly >= 2) },
    { id: 'time', emoji: '23f3', char: '⏳', tier: 'rare', name: 'Time traveler', hint: 'In before the week even started', got: list.some((c) => c.onTime && c.beforeWeek) },
    { id: 'monthend', emoji: '1f31d', char: '🌝', tier: 'rare', name: 'Month-end ready', hint: 'A month-end card in early', got: list.some((c) => c.onTime && c.monthEnd && c.daysEarly >= 1) },
    { id: 'three', emoji: '1f525', char: '🔥', tier: 'rare', name: 'Hat trick', hint: '3 on time in a row', got: best >= 3, progress: inARow(3) },
    { id: 'five', emoji: '1f64c', char: '🙌', tier: 'epic', name: 'High five', hint: '5 on time in a row', got: best >= 5, progress: inARow(5) },
    { id: 'month', emoji: '1f31f', char: '🌟', tier: 'epic', name: 'Perfect month', hint: 'Every card in a month on time', got: perfectMonth(list) },
    { id: 'ten', emoji: '1f680', char: '🚀', tier: 'epic', name: 'Double digits', hint: '10 on time in a row', got: best >= 10, progress: inARow(10) },
    { id: 'best', emoji: '1f4aa', char: '💪', tier: 'epic', name: 'Personal best', hint: `A full quarter above ${bestBefore}%`, got: finals.some((x) => x.rate > bestBefore), progress: rateTo(Math.ceil(bestBefore + 0.1)) },
    { id: 'goal', emoji: '1f3af', char: '🎯', tier: 'legendary', name: 'Goal hit', hint: `A full quarter at ${data.goal}% or more`, got: finals.some((x) => x.rate >= data.goal), progress: rateTo(data.goal) },
    { id: 'perfect', emoji: '1f3c6', char: '🏆', tier: 'legendary', name: 'Perfect quarter', hint: 'A full quarter at 100%', got: finals.some((x) => x.rate >= 100), progress: rateTo(100) },
  ];
  return all.map((b) => (b.got ? { ...b, progress: null } : b));
}

// The quarter the routine started in, and the best finished quarter before it.
export function routineStats(data, list) {
  const on = submitted(list).filter((c) => c.onRoutine);
  const onTime = on.filter((c) => c.onTime);
  const early = onTime.map((c) => c.daysEarly);
  return {
    cards: on.length,
    onTime: onTime.length,
    avgEarly: early.length ? early.reduce((a, b) => a + b, 0) / early.length : 0,
    bestBefore: BEST_BEFORE(data),
    routineQuarter: quarterOf(data.routineStart),
  };
}

// The celebration message for the newest on-time card.
export function celebration(data) {
  const list = cards(data);
  const done = submitted(list);
  const last = done[done.length - 1];
  if (!last || !last.onTime) return null;
  const streak = currentStreak(list);
  const log = xpLog(list);
  const xp = log[log.length - 1].xp;
  const early = last.daysEarly > 0 ? `${last.daysEarly} day${last.daysEarly === 1 ? '' : 's'} early` : 'on time';
  const name = data.person.split(' ')[0];
  return {
    owner: {
      title: streak > 1 ? `${streak} in a row!` : 'Timecard in!',
      body: `${range(last.start, last.end)} is in, ${early}. +${xp} XP. Nothing else to do.`,
      url: './', tag: `card-${last.start}`, kind: 'celebration', card: last.start,
    },
    manager: {
      title: `${name}'s timecard is in`,
      body: `${range(last.start, last.end)}, ${early}. On-time streak: ${streak} in a row. Nothing needed from you.`,
      url: './', tag: `card-${last.start}`, kind: 'celebration', card: last.start,
    },
  };
}
