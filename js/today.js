// The numbers on the rail (D2, 18 Dec 2026): overdue tasks, orders to approve, batches to review, FarmNet's alarms. Nothing is written; RLS decides what a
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
    toApprove: dec('pos_to_approve') + dec('shop'),
    toReview: dec('forecast') + dec('corrections'),
    dec,
  };
}

// FarmNet's alarms now: a number, or null when this farm has no FarmNet (or it did not answer). A unit without a
// controller is not asked again for ten minutes.
const noFarmnet = new Map();
async function alarmsOf(u) {
  const at = noFarmnet.get(u.id);
  if (at && Date.now() - at < 600000) return null;
  try {
    const r = await ask(u, 'alarms_now');
    return Array.isArray(r) ? r.length : 0;
  } catch { noFarmnet.set(u.id, Date.now()); return null; }
}
export async function alarmsNow(farm) {
  const got = (await Promise.all(unitsOf(farm).map(alarmsOf))).filter(n => n != null);
  return got.length ? sum(got, n => n) : null;
}

// the rail's four numbers
export async function readCounts(farm) {
  const [b, alarms] = await Promise.all([readBase(farm), alarmsNow(farm)]);
  return { overdue: b.ok ? b.overdue : null, toApprove: b.ok ? b.toApprove : null, toReview: b.ok ? b.toReview : null, alarms };
}
