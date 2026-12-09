// Farm view: FarmNet read once a minute for every block of the page (8 Dec 2026).
// Nothing new is asked of FarmNet: the bay plan's sources (FarmNet › Overview), the centres' detail (FarmNet › Irrigation)
// and the alarms, through the same `ask` and its kept copies. A part that fails leaves its error in `errors` and the rest drawn.
import { ask, soft, sourcesOf, centres, num } from '../farmnet/shell.js';
import { PLANS, planOf, realOf, valueOf } from '../farmnet/overview.js';
import { tankReading, uvOf } from '../farmnet/irrigation.js';
import { readInf } from '../farmnet/recipes.js';

const pick = (dev, n) => { const d = (dev.dataList || []).find(x => x.N === n); return d ? { v: num(d.V), u: d.U || '' } : null; };

// → { at, plan, real, v(source), tanks[], disi[], mixers[], programs[], runs[], alarms[], errors{} }
//   programs: every irrigation program of every centre with its valves and recipe (FarmNet's "programs to start by
//             hand" list: one call a centre) — { id, name, recipe, valves[name], centre }
//   recipes: each recipe's EC and pH set points (FarmNet's recipe list, its INF text) — { name, ec, ph, centre }
//   runs: what the valve unit runs or has waiting now — { program, valve, recipe, state, time, centre }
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
  // the irrigation programs, for each bay's program and recipe (Farm view block 2, 9 Dec 2026)
  const [man, fs] = await Promise.all([
    Promise.all(list.map(c => soft(ask(unit, 'irrigation_manual', { id: c.id })))),
    Promise.all(list.map(c => soft(ask(unit, 'formulas', { id: c.id })))),
  ]);
  const clean = x => { const t = String(x ?? '').trim(); return t && t !== 'None' ? t : null; };
  const programs = list.flatMap((c, i) => (Array.isArray(man[i].v) ? man[i].v : []).map(p => ({
    id: p.ID, name: clean(p.NM), centre: c.name,
    recipe: (p.SRC || []).map(x => clean(x.FNM)).find(Boolean) || null,
    valves: (p.SRC || []).flatMap(x => (x.VALVE || []).map(v => clean(v.NM)).filter(Boolean)) })));
  const recipes = list.flatMap((c, i) => (Array.isArray(fs[i].v) ? fs[i].v : []).map(r => {
    const inf = readInf(r.INF);
    return { name: clean(r.NM), ec: inf.ec ?? null, ph: inf.ph ?? null, centre: c.name };
  }));
  const runs = list.flatMap(c => (detail(c).valve?.runList || []).map(x => ({
    program: clean(x.PN), valve: clean(x.VN), recipe: clean(x.FA), state: x.ST, time: x.TM || null, centre: c.name })));
  const mixers = list.flatMap(c => (detail(c).fertList || []).map(f => ({
    id: f.id, name: f.name, centre: c.name, run: !!f.run, ec: pick(f, 'EC'), ecT: pick(f, 'EC Target'), ph: pick(f, 'pH'), phT: pick(f, 'pH Target'), flow: pick(f, 'Flow') })));
  const r = real.v || [];
  return {
    at: new Date(), plan, real: r, v: s => valueOf(r, s), tanks, disi, mixers, programs, recipes, runs, alarms: Array.isArray(alarms.v) ? alarms.v : [],
    errors: { sources: src.e || null, centres: cs.e || null, alarms: alarms.e || null, real: real.e || null,
      programs: man.map(m => m.e).find(Boolean) || null },
  };
}
