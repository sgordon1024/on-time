// Badge stickers: holographic foil by rarity, an animated emoji (Lottie), a corner that peels up on hover,
// and a detail view on tap. Locked stickers wait on the backing sheet with how close they are.
import { icon } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const canHover = matchMedia('(hover: hover) and (pointer: fine)').matches;
const TIER = { common: 'Common', rare: 'Rare', epic: 'Epic', legendary: 'Legendary' };
const SEEN = 'ontime.badges.v1';
// Some animations start or end empty. pose is the frame a sticker rests on; seg is the part that loops on hover.
const MOTION = { '1f331': { pose: 180, seg: [120, 345] }, '1f64c': { pose: 30, seg: [12, 80] }, '1f31f': { pose: 60, seg: [15, 85] } };
const motion = (art) => MOTION[art.dataset.emoji] || { pose: 0, seg: null };

// ---------- Markup ----------

function sticker(b) {
  return `
    <span class="sticker-cut">
      <span class="foil"></span>
      <span class="glitter"></span>
      <span class="art" data-emoji="${b.emoji}" aria-hidden="true"><span class="art-fallback">${b.char}</span></span>
      <span class="shine"></span>
      <span class="sweep"></span>
    </span>
    <span class="flap" aria-hidden="true"></span>
    ${b.got ? '' : `<span class="lock-chip" aria-hidden="true">${icon('lock')}</span>`}`;
}

function progressBar(p) {
  if (!p) return '';
  return `<span class="prog" role="img" aria-label="${esc(p.label)}"><i style="--p:${Math.max(0.04, p.now / p.of).toFixed(3)}"></i></span>
    <span class="prog-label">${esc(p.label)}</span>`;
}

export function badgeGrid(badges) {
  const next = badges.find((b) => !b.got);
  return `<ul class="badge-grid">${badges.map((b, i) => `
    <li class="badge tier-${b.tier}${b.got ? ' got' : ' locked'}${b === next ? ' next' : ''}" data-id="${b.id}" style="--i:${i}">
      <button type="button" class="sticker" data-corner="br" aria-haspopup="dialog"
        aria-label="${esc(b.name)}. ${TIER[b.tier]} sticker. ${b.got ? 'Earned' : 'Locked'}. Show details">${sticker(b)}</button>
      ${b === next ? '<span class="next-tag">Next up</span>' : ''}
      <b class="badge-name">${esc(b.name)}</b>
      <span class="tier-tag">${TIER[b.tier]}</span>
      <span class="muted badge-hint">${esc(b.hint)}</span>
      ${progressBar(b.progress)}
    </li>`).join('')}</ul>`;
}

// ---------- Lottie ----------

let lottieReady = null;
function loadLottie() {
  lottieReady ||= new Promise((resolve, reject) => {
    if (window.lottie) return resolve(window.lottie);
    const s = document.createElement('script');
    s.src = 'vendor/lottie_light.min.js';
    s.onload = () => (window.lottie ? resolve(window.lottie) : reject(new Error('no lottie')));
    s.onerror = reject;
    document.head.appendChild(s);
  });
  return lottieReady;
}

// Loads one emoji animation into an .art box. Resolves to the animation, or null if it can't play.
async function animate(art, { autoplay = false } = {}) {
  if (art._anim) return art._anim;
  try {
    const lottie = await loadLottie();
    const anim = lottie.loadAnimation({
      container: art, renderer: 'svg', loop: true, autoplay: false,
      path: `badges/${art.dataset.emoji}.json`,
      rendererSettings: { preserveAspectRatio: 'xMidYMid meet' },
    });
    art._anim = anim;
    await new Promise((res) => { anim.addEventListener('DOMLoaded', res); anim.addEventListener('data_failed', res); });
    anim.goToAndStop(motion(art).pose, true);
    art.classList.add('ready');
    if (autoplay) play(art);
    return anim;
  } catch {
    return null;
  }
}

function play(art) {
  if (reduceMotion || !art) return;
  animate(art).then((anim) => {
    if (!anim) return;
    anim.loop = true;
    const { seg } = motion(art);
    if (seg) anim.playSegments(seg, true); else anim.play();
  });
}

// Lets the current loop finish, then rests on the first frame.
function settle(art) {
  const anim = art && art._anim;
  if (!anim || anim.isPaused) return;
  anim.loop = false;
  const done = () => {
    anim.removeEventListener('complete', done);
    anim.resetSegments(true);
    anim.goToAndStop(motion(art).pose, true);
    anim.loop = true;
  };
  anim.addEventListener('complete', done);
}

// ---------- Pointer: tilt, glare and the peeling corner ----------

function track(el, e) {
  const r = el.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
  el.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
  el.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
  el.style.setProperty('--rx', `${((0.5 - y) * 16).toFixed(2)}deg`);
  el.style.setProperty('--ry', `${((x - 0.5) * 16).toFixed(2)}deg`);
  return { x, y };
}

function untrack(el) {
  for (const v of ['--mx', '--my', '--rx', '--ry']) el.style.removeProperty(v);
}

// The corner nearest where the pointer came in is the one that lifts.
const cornerAt = ({ x, y }) => `${y < 0.5 ? 't' : 'b'}${x < 0.5 ? 'l' : 'r'}`;

function wireHover(btn) {
  const art = btn.querySelector('.art');
  btn.addEventListener('pointerenter', (e) => {
    btn.dataset.corner = cornerAt(track(btn, e));
    btn.classList.add('lift');
    play(art);
  });
  btn.addEventListener('pointermove', (e) => track(btn, e));
  btn.addEventListener('pointerleave', () => { btn.classList.remove('lift'); untrack(btn); settle(art); });
  btn.addEventListener('focus', () => { if (btn.matches(':focus-visible')) { btn.classList.add('lift'); play(art); } });
  btn.addEventListener('blur', () => { btn.classList.remove('lift'); settle(art); });
}

// ---------- Detail view ----------

function openDetail(b) {
  const dlg = document.createElement('dialog');
  dlg.className = `badge-dialog tier-${b.tier}${b.got ? ' got' : ' locked'}`;
  dlg.setAttribute('aria-labelledby', 'bd-name');
  const p = b.progress;
  const left = p && p.of > p.now ? (p.label.includes('in a row') ? `${p.of - p.now} more on time in a row to earn it.` : `Finish a full quarter at ${p.of}% or more to earn it.`) : '';
  dlg.innerHTML = `
    <div class="bd-inner">
      <div class="bd-stage"><div class="sticker big" data-corner="br">${sticker(b)}</div></div>
      <p class="tier-tag">${TIER[b.tier]}</p>
      <h2 id="bd-name">${esc(b.name)}</h2>
      <p class="bd-hint">${esc(b.hint)}</p>
      ${b.got
        ? `<p class="bd-state got">${icon('checkCircle')}<span>Earned. It's yours.</span></p>`
        : `<div class="bd-state locked">${progressBar(p)}<p>${icon('lock')}<span>${esc(left || `Locked. ${b.hint}.`)}</span></p></div>`}
      <button type="button" class="btn primary bd-close">Close</button>
    </div>`;
  document.body.appendChild(dlg);
  const st = dlg.querySelector('.sticker');
  const art = dlg.querySelector('.art');
  animate(art, { autoplay: true });
  // Follow a finger or the mouse anywhere on the card: tilt, glare, and peel the nearest corner.
  const stage = dlg.querySelector('.bd-stage');
  stage.addEventListener('pointermove', (e) => { st.dataset.corner = cornerAt(track(st, e)); });
  stage.addEventListener('pointerleave', () => untrack(st));
  const close = () => dlg.close();
  dlg.querySelector('.bd-close').addEventListener('click', close);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  dlg.addEventListener('close', () => { art._anim?.destroy(); dlg.remove(); });
  dlg.showModal();
  if (!reduceMotion) requestAnimationFrame(() => st.classList.add('intro'));
}

// ---------- Wiring ----------

export function wireBadges(root, badges, { onNew } = {}) {
  if (!root) return;
  const byId = Object.fromEntries(badges.map((b) => [b.id, b]));
  root.querySelectorAll('.badge').forEach((li) => {
    const btn = li.querySelector('.sticker');
    if (canHover) wireHover(btn);
    btn.addEventListener('click', () => openDetail(byId[li.dataset.id]));
  });

  // Load the animations once the grid is near the screen, so the rest of the app opens fast.
  const arts = [...root.querySelectorAll('.art')];
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((en) => en.isIntersecting)) return;
    io.disconnect();
    arts.reduce((chain, art) => chain.then(() => animate(art)), Promise.resolve());
  }, { rootMargin: '200px' });
  io.observe(root);

  // A sticker earned since the last visit slaps onto the sheet.
  const earned = badges.filter((b) => b.got).map((b) => b.id);
  let seen = null;
  try { seen = JSON.parse(localStorage.getItem(SEEN)); } catch { /* ignore */ }
  localStorage.setItem(SEEN, JSON.stringify(earned));
  if (!Array.isArray(seen)) return; // first visit: no fanfare
  const fresh = earned.filter((id) => !seen.includes(id));
  for (const id of fresh) root.querySelector(`.badge[data-id="${id}"]`)?.classList.add('just-earned');
  if (fresh.length && onNew) onNew(fresh.map((id) => byId[id]));
}
