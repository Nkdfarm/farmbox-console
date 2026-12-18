// ═══════════════════════════════════════════════════════════════════════════
// One period picker (improvement C5, 18 Dec 2026): This week · 4 weeks · Season · Custom, in ISO weeks (Monday start) on
// the FARM's day (farmDate, never the browser's). Used by Grow › Harvest (and its yield chart), Tasks › Hours and
// Office › Money. Each page keeps its own remembered choice under its own pref key; a value stored by an older version
// is mapped to the nearest new one by periodValue(), so no page breaks.
//   week   = Monday to Sunday of the farm's current ISO week
//   last   = the ISO week before (only where a page lists it)
//   4weeks = 4 ISO weeks: the 3 before this one and this one
//   season = 26 ISO weeks (about half a year): the 25 before this one and this one
//   custom = two dates typed here, kept under <key>_custom
// "toToday": the range ends today and not on Sunday (the yield "up to today", Money's profit and loss).
// ═══════════════════════════════════════════════════════════════════════════
import { el, pref, ymd, parseYmd, addDays, mondayOf, farmDate } from './ui.js';

export const ISO_OPTIONS = [['week', 'This week'], ['4weeks', '4 weeks'], ['season', 'Season'], ['custom', 'Custom']];
export const SEASON_WEEKS = 26;

const ok = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(parseYmd(s).getTime());

// the custom dates of a page: [from, to] or null
export function customDates(key) {
  const [a, b] = String(pref.get(key + '_custom') || '').split('|');
  return ok(a) && ok(b) && a <= b ? [a, b] : null;
}

// value of 'week' | 'last' | '4weeks' | 'season' | 'custom' → { from, to } as YYYY-MM-DD
export function periodRange(value, { key = null, toToday = false } = {}) {
  const t = farmDate(), mon = mondayOf(t), sun = addDays(mon, 6), end = toToday ? t : sun;
  // the calendar month (Hours keeps it for the pay month, verifier 18 Dec 2026)
  if (value === 'month') return { from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: ymd(new Date(t.getFullYear(), t.getMonth() + 1, 0)) };
  if (value === 'last') return { from: ymd(addDays(mon, -7)), to: ymd(addDays(mon, -1)) };
  if (value === '4weeks') return { from: ymd(addDays(mon, -21)), to: ymd(end) };
  if (value === 'season') return { from: ymd(addDays(mon, -7 * (SEASON_WEEKS - 1))), to: ymd(end) };
  if (value === 'custom') {
    const c = key && customDates(key);
    if (c) return { from: c[0], to: c[1] };
    return { from: ymd(addDays(mon, -21)), to: ymd(end) };      // nothing typed yet: the 4 weeks
  }
  return { from: ymd(mon), to: ymd(end) };
}

// the stored choice of a page, an old one mapped (legacy: { oldValue: newValue }); fallback when unknown
export function periodValue(key, valid, legacy = {}, fallback = 'week') {
  const v = pref.get(key);
  if (valid.includes(v)) return v;
  if (v != null && Object.prototype.hasOwnProperty.call(legacy, v) && valid.includes(legacy[v])) return legacy[v];
  return fallback;
}

// the control: the buttons, and under Custom the two date inputs. options: [[value, label], …] (default the four ISO ones).
// onPick(value) is called on every pick and, for Custom, whenever both dates are valid; the page then reads its range again
export function periodPicker({ key, value, onPick, options = ISO_OPTIONS, label = 'Period' }) {
  const box = el('div', 'period-picker');
  const seg = el('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', label);
  options.forEach(([v, text]) => {
    const b = el('button', 'seg-btn', text); b.type = 'button';
    b.setAttribute('aria-pressed', String(v === value));
    b.onclick = () => { if (v === value && v !== 'custom') return; pref.set(key, v); onPick(v); };
    seg.append(b);
  });
  box.append(seg);
  if (value === 'custom') {
    const cur = customDates(key) || (({ from, to }) => [from, to])(periodRange('4weeks', { toToday: true }));
    const from = el('input', 'input'); from.type = 'date'; from.value = cur[0]; from.setAttribute('aria-label', 'From');
    const to = el('input', 'input'); to.type = 'date'; to.value = cur[1]; to.setAttribute('aria-label', 'To');
    const apply = () => {
      if (!ok(from.value) || !ok(to.value)) return;
      if (from.value > to.value) { to.setCustomValidity('The end is before the start'); to.reportValidity(); return; }
      to.setCustomValidity('');
      pref.set(key + '_custom', `${from.value}|${to.value}`); onPick('custom');
    };
    from.onchange = apply; to.onchange = apply;
    const row = el('span', 'period-custom'); row.append(from, el('span', 'hint', ' to '), to);
    box.append(row);
  }
  return box;
}
