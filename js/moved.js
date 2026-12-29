// ═════════════════════════════════════════════════════════════════════
// Old addresses → where the page lives now. Pure: no DOM, no import (app.js routes with it; the history strip, op-strip.js,
// compares a line's page with the page on screen through it).
//
// An address is #/section/tab/arg… A bookmark, a link in an e-mail, a page kept in the operation log, the start page kept
// in Settings, a route named by the assistant's command catalogue or by registry-catalogue.js: each one still opens the
// right place. The tab's own map first, then the section's (a section that went, or an old one-word address).
// The 17 Dec 2026 design review (docs/tests/heart-test-2026-12-17/improvements.md, A1–A13, C2) moved most of these.
// ═════════════════════════════════════════════════════════════════════

// section/tab → section/tab[/the start of the argument]; what followed in the old address is kept after it
export const MOVED_TAB = {
  'grow/routines': 'grow/procedures',            // Routines became Procedures (0.7.109)
  'dashboard/today': 'dashboard/overview',       // Today went (28 Dec 2026): its numbers are on the Overview
  'dashboard/farm': 'dashboard/overview',        // Farm view became the Overview (9 Dec 2026)
  'farmnet/overview': 'farmnet/irrigation',      // FarmNet's Overview went (17 Dec 2026)
  'farmnet/alarms': 'farmnet/irrigation/alarms',   // FarmNet › Alarms went (29 Dec 2026): Irrigation's alarms line, opened
  'farmnet/mixing': 'farmnet/irrigation/mixing',   // FarmNet › Mixing went (29 Dec 2026): the mixer's side panel on Irrigation, opened
  'farmnet/sensors': 'farmnet/irrigation/sensors',   // FarmNet › Sensors went (29 Dec 2026): the graph under Irrigation, opened
  'farmnet/climate': 'dashboard/overview',       // FarmNet › Climate went (21 Dec 2026): Farm view shows the zones live, its Setpoints… are a device's window
  'farm/people': 'week/team', 'week/hours': 'week/team',   // People and Hours are one page, Tasks › Team (0.7.222)
  // A1: Stock is a chip of Buy & stock
  'office/stock': 'office/buy/stock',
  // A2: the customer book opens from Orders
  'office/customers': 'office/orders/customers',
  // A12: the gallery opens from Scouting (and from a product's label)
  'office/gallery': 'ipm/scouting/gallery',
  // A3, A4: one Harvest page with the yield against plan on top; the four-weeks report went
  'dashboard/yield': 'grow/harvest', 'dashboard/reports': 'grow/harvest',
  // A6: Issues and Feedback are one tab, To decide
  'dashboard/issues': 'dashboard/decide/issues', 'dashboard/feedback': 'dashboard/decide/feedback',
  // A7: Forecast review and Field validation are one tab, Check the plan
  'grow/forecast': 'grow/check/forecast', 'grow/validation': 'grow/check/validation',
  // A8: FarmNet › Commands is the History (Dashboard › Timeline) filtered on FarmNet
  'farmnet/commands': 'dashboard/timeline/farmnet',
  // A13: the camera list is in Farm setup › Devices (#/farmnet/cameras/D1 → #/farm/devices/cameras/D1)
  'farmnet/cameras': 'farm/devices/cameras',
  // A5: Connections went from the rail; its tabs are in Farm setup
  'connect/farmnet': 'farm/farmnet', 'connect/heatmap': 'farm/heatmap', 'connect/growth': 'farm/growth',
  'connect/counting': 'farm/counting', 'connect/devices': 'farm/devices',
  // A11: Scouting's library is one tab of three chips (#/ipm/library alone is its first chip, IPM programs, as before)
  'ipm/products': 'ipm/library/products', 'ipm/programs': 'ipm/library/procedures',
  // A9: All FarmBoxes, Roadmap and Dev are tabs of Company; A10: the old Overview's archive went (its page is the Overview)
  'units/all': 'company/farms',
  'roadmap/board': 'company/roadmap', 'roadmap/questions': 'company/questions', 'roadmap/presentations': 'company/presentations',
  'dev/reports': 'company/reports', 'dev/overview-archive': 'dashboard/overview',
};
// a whole section: the one-word addresses of before 0.7.70, and the sections that went (any other tab of theirs)
export const MOVED_SEC = {
  crops: 'grow/planner', cropdb: 'grow/library', procedures: 'grow/procedures',
  prices: 'office/market', purchasing: 'office/buy', issues: 'dashboard/decide/issues', reports: 'grow/harvest',
  people: 'week/team', harvest: 'grow/harvest',
  connect: 'farm/devices', units: 'company/farms', roadmap: 'company/roadmap', dev: 'company/reports',
};

// short addresses that keep all that follows them: #/log/drain, #/bay/<zone id> (28 Dec 2026)
export const MOVED_KEEP = { log: 'grow/log', bay: 'grow/bay' };

// { sec, tab, arg } → where it is now (arg: the rest of the address, '' when none)
export function moved(sec, tab, arg = '') {
  if (MOVED_KEEP[sec]) { const [s, t] = MOVED_KEEP[sec].split('/'); return { sec: s, tab: t, arg: [tab, arg].filter(Boolean).join('/') }; }
  const byTab = MOVED_TAB[`${sec}/${tab}`];
  const to = byTab || MOVED_SEC[sec];
  if (!to) return { sec, tab, arg };
  const [s, t, ...rest] = to.split('/');
  // a whole section moved: the old tab means nothing there, and neither does what followed it
  const keep = byTab ? arg : '';
  return { sec: s, tab: t, arg: [...rest, keep].filter(Boolean).join('/') };
}

// '#/office/stock' → '#/office/buy/stock'; anything that is not an address comes back as it was
export function canonical(hash) {
  const h = String(hash || '');
  if (!/^#\/[a-z]/i.test(h)) return h;
  const [path] = h.split('?');
  const parts = path.replace(/^#\/?/, '').split('/');
  const r = moved(parts[0] || '', parts[1] || '', parts.slice(2).join('/'));
  return '#/' + [r.sec, r.tab, r.arg].filter(Boolean).join('/');
}
