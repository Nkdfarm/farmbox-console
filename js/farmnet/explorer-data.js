// The Sensors graph (explorer.js), the part without a page: what a saved graph is, its time, its scales, its file. Checked by
// scripts/check-explorer.mjs.
export const MAX_SERIES = 8;
export const RANGES = [[360, '6 h'], [1440, '24 h'], [4320, '3 d'], [10080, '7 d'], [43200, '30 d']];
const DAY = 1440, STAMP = /^\d{4}-\d\d-\d\d \d\d:\d\d$/;

// the farm's own clock as a number, the same for every computer: "2026-12-29 06:00" → ms as if it were UTC
export const wall = s => Date.parse(String(s).trim().replace(' ', 'T').slice(0, 19) + (String(s).trim().length === 10 ? 'T00:00:00Z' : 'Z'));

// what was kept or saved → a graph that can be drawn, whatever it holds
export function readSpec(x) {
  const o = x && typeof x === 'object' && !Array.isArray(x) ? x : {}, seen = new Set(), used = new Set();
  const series = [];
  (Array.isArray(o.series) ? o.series : []).forEach(s => {
    if (typeof s?.id !== 'string' || !s.id || seen.has(s.id) || series.length >= MAX_SERIES) return;
    seen.add(s.id);
    let c = Number.isInteger(s.c) && s.c >= 0 && s.c < MAX_SERIES && !used.has(s.c) ? s.c : -1;
    if (c < 0) for (c = 0; used.has(c);) c++;
    used.add(c);
    series.push({ id: s.id, axis: s.axis === 'r' ? 'r' : 'l', c });
  });
  const r = o.range, len = r && typeof r === 'object' && STAMP.test(r.from) && STAMP.test(r.to) ? wall(r.to) - wall(r.from) : 0;
  const range = len >= 6e5 && len <= 31 * 864e5 ? { from: r.from, to: r.to } : RANGES.some(([m]) => m === r) ? r : DAY;
  const n = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const two = p => { const [a, b] = [n(p?.[0]), n(p?.[1])]; return a !== null && b !== null && !(b > a) ? [null, null] : [a, b]; };
  return { series, range, scales: { l: two(o.scales?.l), r: two(o.scales?.r) } };
}
export const specOf = st => ({ series: st.series.map(({ id, axis, c }) => ({ id, axis, c })), range: typeof st.range === 'object' ? { from: st.range.from, to: st.range.to } : st.range, scales: { l: [...st.scales.l], r: [...st.scales.r] } });

// the sensors of the graph that FarmNet has, each with its source
export const seriesOf = (st, all) => st.series.map(x => ({ ...x, s: all.find(s => s.id === x.id) })).filter(x => x.s);

// the scale of a sensor just added: the one that has its unit, else the empty one, else the right
export function axisFor(s, on, unitOf = x => x.unit) {
  const same = on.find(x => unitOf(x.s) === unitOf(s));
  if (same) return same.axis;
  return on.some(x => x.axis === 'l') ? 'r' : 'l';
}

// range, now (the farm's time) → { from, to } as FarmNet takes them
export function windowOf(range, now) {
  if (typeof range === 'object') return { from: range.from, to: range.to };
  const s = t => new Date(t).toISOString().slice(0, 16).replace('T', ' '), end = wall(now);
  return { from: s(end - range * 60000), to: s(end) };
}

// The questions of a history, one after another. FarmNet takes one at a time from everybody, so a long one keeps the live page waiting: on FB1,
// 29 Dec 2026, 1 sensor over 30 days took 4 s, 7 over 3 days 2.4 s, and 7 over 30 days no answer in 15 s. So at most READ_DAYS sensor-days
// each; past that span, one sensor in stretches. → [{ ids, from, to, last: these ids are then whole }]
export const READ_DAYS = 15;
export function planReads(ids, { from, to }) {
  const a = wall(from), b = wall(to), days = (b - a) / 864e5, s = t => new Date(t).toISOString().slice(0, 16).replace('T', ' '), out = [];
  if (days <= READ_DAYS) {
    const n = Math.max(1, Math.min(MAX_SERIES, Math.floor(READ_DAYS / days)));
    for (let i = 0; i < ids.length; i += n) out.push({ ids: ids.slice(i, i + n), from, to, last: true });
    return out;
  }
  const parts = Math.ceil(days / READ_DAYS), len = (b - a) / parts;
  ids.forEach(id => { for (let k = 0; k < parts; k++) out.push({ ids: [id], from: k ? s(a + k * len) : from, to: k === parts - 1 ? to : s(a + (k + 1) * len), last: k === parts - 1 }); });
  return out;
}
// a range up to now is read again every 5 minutes, a long one less often: what is new in it is thin
export const againEvery = range => Math.max(5, range / 200) * 60000;

// [{ name, pts: [[ms, value | null]] }] → one line a moment, a column a sensor. A name that a spreadsheet would run as a formula is told as text
export function csvOf(cols) {
  const at = new Map();
  cols.forEach((c, i) => c.pts.forEach(([t, v]) => { if (v === null) return; if (!at.has(t)) at.set(t, Array(cols.length).fill('')); at.get(t)[i] = String(v); }));
  const q = s => { const x = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; };
  return [['Time', ...cols.map(c => q(c.name))].join(','), ...[...at].sort((a, b) => a[0] - b[0]).map(([t, v]) => [new Date(t).toISOString().slice(0, 16).replace('T', ' '), ...v].join(','))].join('\r\n') + '\r\n';
}
