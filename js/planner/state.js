// The planner's shared state and the farm as the board reads it: sections, tables, what stands on each, the days.
import { pref, fmtDate } from '../ui.js';
import { isPhone } from '../screen.js';
import { rowName } from '../bay-link.js';

export const DAY = 864e5;
export const dn = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; };
export const ds = n => new Date(n * DAY).toISOString().slice(0, 10);
export const sd = n => fmtDate(ds(n), { year: undefined });
export const SPANS = [[35, '5 weeks'], [91, '3 months'], [182, '6 months']];
export const SPAN_KEY = 'fbc_tl_span';

export const S = { farm: null, mount: null, data: null, off: 0, type: null, only: null, panel: null, undo: [], saving: false, focus: '' };
export const span = () => { const v = Number(pref.get(SPAN_KEY)); return SPANS.some(([n]) => n === v) ? v : isPhone() ? 35 : 91; };
// the days on screen
export const view = () => { const n = span(), from = S.today + (n === 35 ? -7 : n === 91 ? -14 : -28) + S.off; return { from, to: from + n, span: n }; };

// A table's name on the board: its own (2B10: bay, row, pole), else the zone's position code; its section: the tables at one pole (2-10), else the zone
const shortZone = n => String(n || '').replace(/^(Zone|Bay)\s+/i, '');
const SYS = { ebb_flow: 'Ebb', nft: 'NFT', ngs: 'NGS', drip_substrate: 'Drip', dwc: 'DWC', aeroponic: 'Aero' };
const natural = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });

export const pole2 = n => String(n).padStart(2, '0');

export function readBoard(d) {
  S.data = d; S.today = dn(d.today);
  S.crops = new Map((d.crops || []).map(c => [c.id, c]));
  S.batches = new Map(); S.tables = new Map(); S.codes = new Map((d.tables || []).map(t => [t.id, t.code]));
  for (const b of d.batches || []) {
    if (!S.crops.has(b.crop_id)) S.crops.set(b.crop_id, { id: b.crop_id, name: b.crop, category: b.category, retired: true, media: [] });
    const tp = dn(b.day), hs = b.harvest_start ? dn(b.harvest_start) : tp + 30, he = Math.max(b.harvest_end ? dn(b.harvest_end) : hs, hs);
    S.batches.set(b.id, { ...b, tp, hs, he: b.status === 'active' ? Math.max(he, S.today) : he, live: b.planted && b.status !== 'harvested', past: b.status === 'harvested',
      check: b.status === 'validated' && !b.planted && tp < S.today, draft: b.status === 'proposed' });
  }
  for (const b of S.batches.values()) { b.lines = linesOf(b); if (b.lines.length === 1) { b.line = b.lines[0]; if (b.line.own) b.m = b.line.m; } }
  // the last plan whose day passed is asked about; the ones before it were never planted either
  const asked = new Set((d.tables || []).flatMap(t => (t.now?.crops || []).map(c => c.plan_id)));
  for (const b of S.batches.values()) {
    if (b.check && !asked.has(b.id)) { b.check = false; b.stale = true; }
    if (b.past) b.he = Math.min(b.he, S.today);
  }
  const secs = new Map(), aside = new Map();
  for (const t of d.tables || []) {
    const one = (d.tables || []).filter(x => x.system === t.system).length === 1;
    const id = t.section || shortZone(t.system_name);
    if (!secs.has(id)) secs.set(id, { id, bay: t.bay, pole: t.pole ?? null, name: t.pole ? `${t.bay} · ${pole2(t.pole)}` : id, sys: SYS[t.type] || t.type, tables: [] });
    const sec = secs.get(id), drip = t.type === 'drip_substrate';
    const row = { ...t, sec, drip, label: t.table || (one && !/^[A-Z]{1,3}$/.test(t.code) ? shortZone(t.system_name) : t.code.replace(new RegExp('^' + t.system + '-'), '')),
      list: [...S.batches.values()].filter(b => b.position_id === t.id).sort((a, b) => a.tp - b.tp) };
    row.live = (t.now?.crops || []).filter(c => c.planted).map(c => S.batches.get(c.plan_id)).filter(Boolean);
    row.due = (t.now?.crops || []).filter(c => !c.planted).map(c => S.batches.get(c.plan_id)).find(Boolean) || null;
    row.state = t.now?.state || 'empty';
    if (row.state === 'check' && !row.due) row.state = 'unknown';
    row.since = t.now?.since ? dn(t.now.since) : null;
    sec.tables.push(row); S.tables.set(t.id, row);
    for (const a of [].concat(t.beside || [])) aside.set(a.code, { sec, a });
  }
  for (const { sec, a } of aside.values()) sec.tables.push({ id: 'aside:' + a.code, label: a.code, sec, aside: a.label || 'No table', list: [], live: [], state: 'aside' });
  S.sections = [...secs.values()].sort((a, b) => (a.bay ?? 99) - (b.bay ?? 99) || natural(a.id, b.id));
  S.sections.forEach((s, i) => { s.tables.sort((a, b) => natural(a.label, b.label)); s.last = S.sections[i + 1]?.bay !== s.bay || s.bay == null; });
}
export const allTables = () => S.sections.flatMap(s => s.tables);
export const real = t => !t.aside && !t.out;
export const unitWord = (t, n) => (t.drip ? 'row' : 'gutter') + (n === 1 ? '' : 's');

// what may grow there, the crops the farm already uses first
export function fits(t) {
  const used = new Set([...S.batches.values()].map(b => b.crop_id));
  return [...S.crops.values()].filter(c => !c.retired && (c.media || []).some(m => (t.media || []).includes(m)) && (!(t.categories || []).length || t.categories.includes(c.category)))
    .map(c => ({ ...c, used: used.has(c.id) })).sort((a, b) => b.used - a.used || natural(a.name, b.name));
}

// The first day of each phase and the last of the harvest, as forecast. Baby: the first third of the time to the harvest, four days to two weeks.
function forecast(b, tp, hs, he) {
  const g = Math.max(hs - tp, 1), c = S.crops.get(b.crop_id), fl = /^fruiting/.test(b.category || c?.category || '') ? Math.min(c?.flower_days || 14, Math.floor(g / 2)) : 0;
  const baby = Math.max(1, Math.min(14, Math.max(4, Math.round(g / 3)), g - fl - 1));
  return { growing: tp + baby, flowering: fl ? hs - fl : null, harvest: hs, end: he };
}
// b.m: the phases a person set (phases.js)
export function phasesOf(b) {
  const m = b.m || forecast(b, b.tp, b.hs, b.he), fl = m.flowering ?? m.harvest;
  return [{ k: 'Baby', a: b.tp, b: m.growing }, { k: 'Growing', a: m.growing, b: fl }, { k: 'Flowering', a: fl, b: m.harvest }, { k: 'Harvest', a: m.harvest, b: m.end + 1 }].filter(p => p.b > p.a);
}
// its rows, short for the board (A–C, or R1–3 where rows have numbers) and in words
export const rowsId = (b, from, to) => { const at = S.codes?.get(b.position_id), a = rowName(from, at), z = rowName(to, at), r = /^\d/.test(a) ? 'R' : ''; return r + a + (a === z ? '' : '–' + z); };
export const rowsSay = (b, l) => `${l.from === l.to ? 'row' : 'rows'} ${rowsId(b, l.from, l.to).replace(/^R(?=\d)/, '')}`;
// A batch's lines, each with its phases (m), the forecast (f), and whether a person moved it (set): one, or one a cultivar of a vine bay
export function linesOf(b) {
  const cl = b.live && b.rows?.length ? cultivarLines(b) : [], many = cl.length > 1, fs = b.forecast_start ? dn(b.forecast_start) : b.hs, fe = b.forecast_end ? dn(b.forecast_end) : b.he;
  return (cl.length ? cl : [{ on: b.tp }]).map(c => {
    const p = !many && b.phases?.length === 1 ? b.phases[0] : b.phases?.find(x => x.row === c.from && (!x.cultivar || x.cultivar === c.cultivar)), at = c.on - b.tp;
    const m = p ? { growing: dn(p.growing), flowering: p.flowering ? dn(p.flowering) : null, harvest: dn(p.harvest), end: dn(p.end) } : forecast(b, c.on, b.hs + at, b.he);
    if (b.live) m.end = Math.max(m.end, m.harvest, S.today);
    return { row: many ? c.from : null, id: c.from ? rowsId(b, c.from, c.to) : '', from: c.from, to: c.to, cultivar: c.cultivar, tp: c.on, m, f: forecast(b, c.on, fs + at, Math.max(fe, fs + at)), set: !!p?.set, own: !!p };
  });
}
export const phaseNow = b => phasesOf(b).find(p => p.a <= S.today && p.b > S.today);

// a vine bay's cultivars: neighbouring rows of one cultivar planted within a week are one line
export function cultivarLines(b) {
  const out = [];
  for (const r of b.rows || []) {
    const on = r.on ? dn(r.on) : b.tp, last = out.at(-1);
    if (last && last.cultivar === r.cultivar && Math.abs(on - last.on) <= 7) last.to = r.no; else out.push({ cultivar: r.cultivar, from: r.no, to: r.no, on });
  }
  return out;
}
// the first day the table is free for `len` days, drafts not counted (a new plan replaces them)
export function freeFrom(t, day, len) {
  let d = Math.max(day, S.today), go = true;
  const busy = t.list.filter(b => !b.draft && !b.past);
  while (go) { go = false; for (const b of busy) { const end = b.he + (b.cleanup || 0); if (b.tp < d + len && end >= d) { d = end + 1; go = true; } } }
  return d;
}
