// What the menu's numbers count (D2, 18 Dec 2026): overdue tasks, orders to approve, batches to review, FarmNet's alarms, Scouting's cases and traps. Nothing is written; RLS decides what a
// person sees, a count the reader may not act on comes back 0. The page Dashboard › Today that was drawn here went on 28 Dec 2026 (owner: redundant): its
// numbers are on the Overview, left of the Map (farmview/side.js).
import { rpc } from './api.js';
import { ask } from './farmnet/shell.js';

const unitsOf = f => f?.site ? f.units : f ? [f] : [];
const soft = p => Promise.resolve(p).then(v => ({ v }), e => ({ e: e?.message || String(e) }));
const sum = (list, pick) => list.reduce((n, x) => n + Number(pick(x) || 0), 0);

// ── what is read ────────────────────────────────────────────────────────────
// the dashboard and to_decide of each unit of the site; the purchase orders are counted by the database for the sister
// units together, so those two are taken from the first unit only (not added twice)
export async function readBase(farm) {
  const us = unitsOf(farm);
  const rows = await Promise.all(us.map(async u => {
    const [d, t] = await Promise.all([soft(rpc('dashboard', { p_farm: u.id })), soft(rpc('to_decide', { p_farm: u.id }))]);
    return { u, d: d.v || null, t: t.v || null, e: d.e || t.e || null };
  }));
  const dec = k => /^pos_/.test(k) ? Number(rows[0]?.t?.[k] || 0) : sum(rows, r => r.t?.[k]);
  return {
    rows,
    ok: rows.some(r => r.d || r.t),
    overdue: sum(rows, r => r.d?.tasks?.overdue),
    dec,
  };
}

// FarmNet's alarms now, or null when this unit has no FarmNet (or it did not answer). A unit without a controller is not asked
// again for ten minutes.
const noFarmnet = new Map();
async function alarmsOf(u) {
  const at = noFarmnet.get(u.id);
  if (at && Date.now() - at < 600000) return null;
  try {
    const r = await ask(u, 'alarms_now');
    return (Array.isArray(r) ? r : []).map(a => ({ k: `${u.id}|${a.TP}|${a.DES}|${a.STM}`, unit: u.id, text: a.DES || a.TP || 'Alarm', sub: [a.TP, a.STM && `since ${a.STM}`].filter(Boolean).join(' · ') }));
  } catch { noFarmnet.set(u.id, Date.now()); return null; }
}

// the lines behind the menu's numbers (menu-alerts.js says what a line is); one that could not be read is left out
export async function readSignals(farm) {
  const us = unitsOf(farm);
  const [b, al] = await Promise.all([readBase(farm), Promise.all(us.map(alarmsOf))]);
  const out = [], whole = b.rows.every(r => r.d && r.t);
  if (al.some(Boolean)) out.push({ id: 'alarms', sec: 'farmnet', label: 'FarmNet alarms', route: 'farmnet/irrigation/alarms', items: al.flatMap(x => x || []), units: us.filter((u, i) => al[i]).map(u => u.id) });
  if (b.ok) out.push(...[
    ['forecast', 'grow', 'Batches due for the forecast review', 'grow/check/forecast', b.dec('forecast')],
    ['corrections', 'grow', 'Field corrections to decide', 'grow/check/validation', b.dec('corrections')],
    ['overdue', 'week', 'Tasks overdue', 'week/board', b.overdue],
    ['pos_to_approve', 'office', 'Purchase orders to approve', 'office/buy', b.dec('pos_to_approve')],
    ['shop', 'office', 'Orders from the shop', 'office/orders', b.dec('shop')],
  ].map(([id, sec, label, route, n]) => ({ id, sec, label, route, n, whole })));
  return out;
}

// Scouting's: the cases open, the traps over their limit and those on watch. `dots`: each unit's dot, read before (none: nothing
// to ask; green: a case that is getting better may still be open, no trap); undefined: not read
// The traps come from Scouting's own report, a heavy one: asked again when the unit's dot changed colour, or after ten minutes.
const traps = new Map();
async function trapsOf(u, dot) {
  if (dot === 'green') return { v: {} };
  const had = traps.get(u.id);
  if (had?.dot === dot && Date.now() - had.at < 600000) return { v: had.n };
  const o = await soft(rpc('pest_overview', { p_farm: u.id }));
  if (!o.v) return o;
  const n = { over: o.v.counts?.traps_over, watch: o.v.counts?.traps_watch };
  traps.set(u.id, { dot, at: Date.now(), n });
  return { v: n };
}
export async function readPests(farm, dots) {
  const us = unitsOf(farm), got = await Promise.all(us.map(async (u, i) => {
    if (dots[i] === undefined) return null;
    if (!['red', 'orange', 'green'].includes(dots[i])) return { u, c: [], n: {} };
    const [c, o] = await Promise.all([soft(rpc('cases', { p_farm: u.id, p_include_closed: false })), trapsOf(u, dots[i])]);
    return c.v && o.v ? { u, c: c.v.cases || [], n: o.v } : null;
  }));
  const ok = got.filter(Boolean), whole = ok.length === us.length;
  if (!ok.length) return [];
  return [
    { id: 'cases', sec: 'ipm', label: 'Open cases', route: 'ipm/scouting', units: ok.map(x => x.u.id), items: ok.flatMap(x => x.c.filter(c => c.status !== 'closed').map(c => ({ k: `${x.u.id}|${c.id}`, unit: x.u.id, text: c.title || c.label || 'Case', sub: [c.zone, c.crop].filter(Boolean).join(' · ') }))) },
    { id: 'traps_over', sec: 'ipm', label: 'Traps over the limit', route: 'ipm/scouting', n: sum(ok, x => x.n.over), whole },
    { id: 'traps_watch', sec: 'ipm', label: 'Traps on watch', route: 'ipm/scouting', n: sum(ok, x => x.n.watch), whole },
  ];
}
