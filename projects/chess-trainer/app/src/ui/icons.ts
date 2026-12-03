const P: Record<string, string> = {
  home: '<path d="M4 11l8-7 8 7v8.5a1 1 0 0 1-1 1h-4.5V14h-5v6.5H5a1 1 0 0 1-1-1z"/>',
  book: '<path d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5v13c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5z"/><path d="M12 6v13"/>',
  bars: '<path d="M4.5 20V10M10 20V4.5M15.5 20v-7M20.5 20V8"/>',
  flame: '<path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-2.5 1.4-4.2 2.8-5.8.4 1.4 1.2 2.2 2.2 2.6C10 8 11.5 5 14 3c.2 3 1.6 4.6 2.9 6.3 1 1.3 1.6 2.9 1.6 5 0 4-2.6 6.700-6.5 6.700z"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.500 12 2.500 12z"/><circle cx="12" cy="12" r="3"/>',
  flag: '<path d="M5.5 21V4"/><path d="M5.5 4.5h11l-2 4 2 4h-11"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bulb: '<path d="M8.5 15.5C7 14.3 6 12.5 6 10.5a6 6 0 0 1 12 0c0 2-1 3.8-2.5 5v2h-7z"/><path d="M9.5 20.5h5"/>',
  chev: '<path d="M9 5.5l6.5 6.5L9 18.500"/>',
  chev2: '<path d="M6 5.5l6.5 6.5L6 18.500"/><path d="M12.5 5.5L19 12l-6.5 6.500"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5V5M12 19v2.5M2.5 12H5M19 12h2.5M5.300 5.300l1.800 1.800M16.900 16.900l1.800 1.800M5.300 18.700l1.800-1.800M16.900 7.100l1.800-1.800"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.500z"/>',
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  refresh: '<path d="M19.500 12a7.500 7.500 0 1 1-2.200-5.300"/><path d="M19.500 4.500v4.500H15"/>',
  pause: '<path d="M8.500 5.500v13M15.500 5.500v13"/>',
  alert: '<path d="M12 4l9 15.500H3z"/><path d="M12 10v4.500M12 17.300v.2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  down: '<path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 19.500h14"/>',
  up: '<path d="M12 15.500v-11M7.500 9L12 4.500 16.500 9M5 19.500h14"/>',
  target: '<circle cx="12" cy="12" r="8.500"/><circle cx="12" cy="12" r="4.500"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  link: '<path d="M14 5h5v5M19 5l-8 8"/><path d="M17.500 14v4a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 18V8A1.500 1.500 0 0 1 6 6.500h4"/>',
  wifi: '<path d="M3 9.500c5-4.700 13-4.700 18 0M6 13c3.400-3.100 8.600-3.100 12 0M9.200 16.300c1.600-1.400 4-1.400 5.600 0"/><path d="M4 4l16 16"/>',
};

export function icon(name: keyof typeof P | string, cls = ''): string {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
}

/** Фігура з набору: p, n, b, r, q, k; колір w або b. */
export function piece(p: string, color: 'w' | 'b', cls = ''): string {
  return `<svg class="pc pc-${color} ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#p-${p}"/></svg>`;
}

/** Кільцева діаграма: частка 0…1 і підпис у центрі. */
export function donut(part: number, label: string, aria: string): string {
  const c = 2 * Math.PI * 43;
  const on = Math.max(0, Math.min(1, part)) * c;
  return `<div class="donut" role="img" aria-label="${aria}"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="tr" cx="50" cy="50" r="43" stroke-width="12"/>${on > 0.5 ? `<circle class="pr" cx="50" cy="50" r="43" stroke-width="12" stroke-dasharray="${on.toFixed(1)} ${(c - on).toFixed(1)}"/>` : ''}</svg><b>${label}</b></div>`;
}
