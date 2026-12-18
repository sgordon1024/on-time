// Stroke icons, 24 by 24. icon('flame') returns an inline SVG string.

const P = {
  flame: '<path d="M12 3c.6 3.2 4.5 5.6 4.5 10.2A4.5 4.5 0 0 1 7.5 13.5c0-2.3 1.2-3.8 2.5-4.8.1 1.7.9 2.8 1.9 3.1.4-2.6-.5-5.6.1-8.8z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.8 2.8L16.2 9.6"/>',
  late: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5"/><path d="M12 16.2v.3"/>',
  alert: '<path d="M10.3 4.6L2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.5"/><path d="M12 17.2v.3"/>',
  next: '<circle cx="12" cy="12" r="9"/><path d="M10.5 8.5l3.5 3.5-3.5 3.5"/>',
  bell: '<path d="M6 16.5v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 21a2.2 2.2 0 0 0 4 0"/>',
  bellOff: '<path d="M8.5 5.6A6 6 0 0 1 18 11.5v5l1.5 2H9"/><path d="M6 11.5v5l-1.5 2h2"/><path d="M10 21a2.2 2.2 0 0 0 4 0"/><path d="M3.5 3.5l17 17"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  trophy: '<path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0z"/><path d="M7.5 6H4.5v1a3 3 0 0 0 3 3"/><path d="M16.5 6h3v1a3 3 0 0 1-3 3"/><path d="M12 13.5V17"/><path d="M8.5 20.5h7l-.8-3.5H9.3z"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z"/>',
  calendar: '<rect x="4" y="5" width="16" height="16" rx="2.5"/><path d="M4 10h16"/><path d="M9 3v4"/><path d="M15 3v4"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  flag: '<path d="M5.5 21V4"/><path d="M5.5 4.5h11l-2.2 4 2.2 4h-11"/>',
  zap: '<path d="M13 2.5L4.5 14H11l-1 7.5L19.5 10H13z"/>',
  sparkle: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  hourglass: '<path d="M7 3h10M7 21h10"/><path d="M8 3v3.5L12 12l4-5.5V3"/><path d="M8 21v-3.5L12 12l4 5.5V21"/>',
  rocket: '<path d="M12 15l-3-3c1.5-4.5 4.6-7.6 10-8-.4 5.4-3.5 8.5-8 10z"/><path d="M9 12l-3.5-.5L8 8.5h4"/><path d="M12 15l.5 3.5L15.5 16v-4"/><path d="M6.5 17.5c-1 .5-1.8 1.8-2 3 1.2-.2 2.5-1 3-2"/>',
  trend: '<path d="M3.5 16.5l5.5-5.5 4 4 7.5-7.5"/><path d="M15 7.5h5.5V13"/>',
  medal: '<circle cx="12" cy="15" r="5.5"/><path d="M8.5 3.5l2 6.5M15.5 3.5l-2 6.5"/><path d="M12 12.8l.8 1.6 1.7.2-1.2 1.2.3 1.7-1.6-.8-1.6.8.3-1.7-1.2-1.2 1.7-.2z"/>',
  share: '<path d="M8.5 9.5H6.5v11h11v-11h-2"/><path d="M12 3v11"/><path d="M8.5 6.5L12 3l3.5 3.5"/>',
  plusSquare: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M12 8.5v7M8.5 12h7"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  back: '<path d="M14.5 6l-6 6 6 6"/>',
  more: '<circle cx="5.5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18.5" cy="12" r="1.2"/>',
  gift: '<rect x="3.5" y="8.5" width="17" height="4" rx="1"/><path d="M5 12.5v8h14v-8"/><path d="M12 8.5v12"/><path d="M12 8.5C10.5 5 7 4.5 7 6.8 7 8.5 12 8.5 12 8.5zM12 8.5c1.5-3.5 5-4 5-1.7 0 1.7-5 1.7-5 1.7z"/>',
  routine: '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4.5v4h-4"/><path d="M12 8v4l2.5 1.5"/>',
  chart: '<path d="M4 4v16h16"/><path d="M8 15l3.5-4 3 2.5L19 8"/>',
  eyeOff: '<path d="M3.5 3.5l17 17"/><path d="M10 5.8c.6-.2 1.3-.3 2-.3 6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.7 3.4M6.6 6.9C4 8.5 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1.1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
};

export function icon(name, cls = '') {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[name] || ''}</svg>`;
}

// The app mark: a stopwatch with a check for hands.
export const LOGO = `<svg class="logo" viewBox="0 0 512 512" aria-hidden="true">
  <rect width="512" height="512" rx="114" fill="var(--logo-bg)"/>
  <g fill="var(--logo-ink)">
    <rect x="218" y="64" width="76" height="36" rx="14"/><rect x="242" y="92" width="28" height="40" rx="6"/>
    <rect x="352" y="118" width="28" height="44" rx="10" transform="rotate(45 366 140)"/>
  </g>
  <circle cx="256" cy="286" r="136" fill="none" stroke="var(--logo-ink)" stroke-width="34"/>
  <path d="M256 180v14M362 286h-14M256 392v-14M150 286h14" stroke="var(--logo-ink)" stroke-width="14" stroke-linecap="round"/>
  <path d="M196 290l42 42 82-94" fill="none" stroke="var(--logo-ink)" stroke-width="38" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
