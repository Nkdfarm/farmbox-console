// Farm view: FarmNet read once a minute for every block of the page (8 Dec 2026).
// Nothing new is asked of FarmNet: the bay plan's sources (FarmNet › Overview), the centres' detail (FarmNet › Irrigation)
// and the alarms, through the same `ask` and its kept copies. A part that fails leaves its error in `errors` and the rest drawn.
import { ask, soft, sourcesOf, centres, num } from '../farmnet/shell.js';
import { PLANS, planOf, realOf, valueOf } from '../farmnet/overview.js';
import { tankReading, uvOf } from '../farmnet/irrigation.js';

const pick = (dev, n) => { const d = (dev.dataList || []).find(x => x.N === n); return d ? { v: num(d.V), u: d.U || '' } : null; };

// → { at, plan, real, v(source), tanks[], disi[], mixers[], alarms[], errors{} }
//   plan: planOf(PLANS[code]) — { bays[{ n, kind, zone, vents[{name,s}], sensors[{name,kind,t,rh,…}], valves[{name,s}] }],
//         zones[{ fn, bays, vents, shade, shadeS, liftS, devs[{name,s}] }], weather[[label, s, dp]] }
//   v(s): the live number of a source, null when FarmNet has none
export async function fnRead(unit) {
  const [src, cs, alarms] = await Promise.all([soft(sourcesOf(unit)), soft(centres(unit)), soft(ask(unit, 'alarms_now'))]);
  const P = PLANS[unit.code];
  const plan = P && src.v ? planOf(P, src.v) : null;
  const real = plan ? await soft(realOf(unit, plan.ids)) : { v: [] };
  const list = cs.v || [];
  const detail = c => c.status?.v || {};
  const tanks = list.flatMap(c => (detail(c).tankList || []).map(t => ({ ...tankReading(unit, t), centre: c.name })));
  const disi = list.flatMap(c => (detail(c).disiList || []).map(d => ({
    id: d.id, name: d.name, centre: c.name, run: !!d.run, uv: uvOf(d.dataList), ph: pick(d, 'pH'), ec: pick(d, 'EC'), temp: pick(d, 'Water Temp') })));
  const mixers = list.flatMap(c => (detail(c).fertList || []).map(f => ({
    id: f.id, name: f.name, centre: c.name, run: !!f.run, ec: pick(f, 'EC'), ecT: pick(f, 'EC Target'), ph: pick(f, 'pH'), phT: pick(f, 'pH Target'), flow: pick(f, 'Flow') })));
  const r = real.v || [];
  return {
    at: new Date(), plan, real: r, v: s => valueOf(r, s), tanks, disi, mixers, alarms: Array.isArray(alarms.v) ? alarms.v : [],
    errors: { sources: src.e || null, centres: cs.e || null, alarms: alarms.e || null, real: real.e || null },
  };
}
