// What the menu's numbers count (D2, 18 Dec 2026): overdue tasks, orders to approve, batches to review, FarmNet's alarms, Scouting's cases and traps. Nothing is written; RLS decides what a
// person sees, a count the reader may not act on comes back 0. The page Dashboard › Today that was drawn here went on 28 Dec 2026 (owner: redundant): its
// numbers are on the Overview, left of the Map (farmview/side.js).
import { rpc, select } from './api.js';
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
// The traps by the dot's own rule (app.pest_dot): insects a day, the sides of a card added, each side's last reading of the last ten days. Not
// `pest_overview`: heavy, and its counts keep a card last read weeks ago (FarmLab's six of 6 Nov were counted on 29 Dec 2026).
export function trapLevels(rows, th, now) {
  const out = { over: [], watch: [] };
  (rows || []).forEach(t => {
    const sides = new Map();
    [...(t.trap_reading || [])].filter(r => now - Date.parse(r.read_at) < 864e6).sort((a, b) => Date.parse(b.read_at) - Date.parse(a.read_at))
      .forEach(r => { if (!sides.has(r.side || '')) sides.set(r.side || '', r); });
    if (!sides.size) return;
    const day = sum([...sides.values()], r => r.day_rate), at = th?.over != null && day >= Number(th.over) ? 'over' : th?.watch != null && day >= Number(th.watch) ? 'watch' : null;
    if (at) out[at].push({ id: t.id, code: t.code, day });
  });
  return out;
}
export async function trapsOf(u, dot) {
  if (dot === 'green') return { v: trapLevels() };
  const since = new Date(Date.now() - 11 * 864e5).toISOString().slice(0, 10);      // a day, not an hour: the same address all day, one kept copy
  return soft(Promise.all([
    select('sticky_trap', `select=id,code,trap_reading(side,day_rate,read_at)&farm_id=eq.${u.id}&active=is.true&trap_reading.read_at=gte.${since}`),
    select('ipm_threshold', `select=watch,over&farm_id=eq.${u.id}`),
  ]).then(([rows, th]) => trapLevels(rows, th[0], Date.now())));
}
export async function readPests(farm, dots) {
  const us = unitsOf(farm), got = await Promise.all(us.map(async (u, i) => {
    if (dots[i] === undefined) return null;
    if (!['red', 'orange', 'green'].includes(dots[i])) return { u, c: [], n: trapLevels() };
    const [c, o] = await Promise.all([soft(rpc('cases', { p_farm: u.id, p_include_closed: false })), trapsOf(u, dots[i])]);
    return c.v && o.v ? { u, c: c.v.cases || [], n: o.v } : null;
  }));
  const ok = got.filter(Boolean), whole = ok.length === us.length, units = ok.map(x => x.u.id);
  if (!ok.length) return [];
  const traps = at => ok.flatMap(x => x.n[at].map(t => ({ k: `${x.u.id}|${t.id}`, unit: x.u.id, text: `Trap ${t.code}`, sub: `${Math.round(t.day * 10) / 10} insects a day` })));
  return [
    { id: 'cases', sec: 'ipm', label: 'Open cases', route: 'ipm/scouting', units, whole, items: ok.flatMap(x => x.c.filter(c => c.status !== 'closed').map(c => ({ k: `${x.u.id}|${c.id}`, unit: x.u.id, text: c.title || c.label || 'Case', sub: [c.zone, c.crop].filter(Boolean).join(' · ') }))) },
    { id: 'traps_over', sec: 'ipm', label: 'Traps over the limit', route: 'ipm/scouting', units, whole, items: traps('over') },
    { id: 'traps_watch', sec: 'ipm', label: 'Traps on watch', route: 'ipm/scouting', units, whole, items: traps('watch') },
  ];
}
