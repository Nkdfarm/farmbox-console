// Farm view: FarmNet read once a minute for every block of the page (8 Dec 2026).
// Nothing new is asked of FarmNet: the bay plan's sources (FarmNet › Overview), the centres' detail (FarmNet › Irrigation)
// and the alarms, through the same `ask` and its kept copies. A part that fails leaves its error in `errors` and the rest drawn.
import { ask, soft, sourcesOf, centres, num } from '../farmnet/shell.js';
import { PLANS, planOf, realOf, valueOf } from '../farmnet/overview.js';
import { tankReading, uvOf } from '../farmnet/irrigation.js';
import { readInf } from '../farmnet/recipes.js';
import { isSunCycle, srsOf, diyOf, programOn } from '../farmnet/windows-plan.js';
import { fromDayTank } from '../farmnet/irrigation-records.js';

const pick = (dev, n) => { const d = (dev.dataList || []).find(x => x.N === n); return d ? { v: num(d.V), u: d.U || '' } : null; };

// → { at, plan, real, v(source), tanks[], disi[], mixers[], programs[], runs[], alarms[], errors{} }
//   programs: every irrigation program of every centre with its valves and recipe (FarmNet's "programs to start by
//             hand" list: one call a centre) — { id, name, recipe, valves[name], centre }
//   recipes: each recipe's EC and pH set points (FarmNet's recipe list, its INF text) — { name, ec, ph, centre }
//   runs: what the valve unit runs or has waiting now — { program, valve, recipe, fromDay, state, time, centre }
//   plan: planOf(PLANS[code]) — { bays[{ n, kind, zone, vents[{name,s}], sensors[{name,kind,t,rh,…}], valves[{name,s}] }],
//         zones[{ fn, bays, vents, shade, shadeS, liftS, devs[{name,s}] }], weather[[label, s, dp]] }
//   v(s): the live number of a source, null when FarmNet has none
// Between two whole reads: only the live numbers of the plan's sources (vents, sensors, wind, valves), one small call, so that
// what the board shows is never much older than 5 s (20 s until 21 Dec 2026); programs, recipes and tanks stay those of the last whole read.
// → the state with the new numbers, or null when FarmNet gave none (the board keeps what it has, and its age shows)
export async function fnLive(unit, state) {
  if (!state?.plan) return null;
  const real = await soft(realOf(unit, state.plan.ids));
  if (!real.v) return null;
  const r = real.v;
  return { ...state, at: new Date(), kept: false, real: r, v: s => valueOf(r, s), errors: { ...state.errors, real: null } };
}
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
  // and each mixer's mixing programs: the one that fills the Day Tank names the recipe the day tank holds
  const mixersOf = c => (detail(c).fertList || []).map(f => ({ c, f }));
  // and the program list, whose next start (NX) is "----" for a program that is not active (owner, 9 Dec 2026: the box
  // shows the active EBB program, not its inactive copy)
  const [man, fs, fm, pl] = await Promise.all([
    Promise.all(list.map(c => soft(ask(unit, 'irrigation_manual', { id: c.id })))),
    Promise.all(list.map(c => soft(ask(unit, 'formulas', { id: c.id })))),
    Promise.all(list.flatMap(mixersOf).map(({ c, f }) => soft(ask(unit, 'fert_manual', { id: c.id, devId: f.id })))),
    Promise.all(list.map(c => soft(ask(unit, 'irrigation_programs', { id: c.id })))),
  ]);
  const clean = x => { const t = String(x ?? '').trim(); return t && t !== 'None' ? t : null; };
  const nextOf = row => (row ? clean(String(row.NX ?? '').replace(/^-+$/, '')) : null);
  // a program with no next start may still be on: a sun-cycle program has none (owner, 18 Dec 2026: "why the programs for
  // bay1 to 5 are not assigned" — EBB, NFT new and the pepper program are sun cycles). For those only, the program in full
  // and, for a sun cycle, its on/off DIY, judged by the Irrigation page's own rule (programOn)
  const onByPar = await Promise.all(list.map((c, i) => Promise.all((Array.isArray(pl[i].v) ? pl[i].v : []).filter(row => !nextOf(row)).map(async row => {
    const par = await soft(ask(unit, 'program_param', { id: c.id, proId: row.ID }));
    if (!par.v) return [row.ID, null];
    if (!isSunCycle(par.v)) return [row.ID, programOn(par.v)];
    const en = await soft(ask(unit, 'diy_get', { id: c.id, type: 0, proId: row.ID, SR: srsOf(par.v).en }).then(diyOf));
    return [row.ID, programOn(par.v, { en: en.v, e: en.e })];
  })).then(pairs => new Map(pairs))));
  const recipes = list.flatMap((c, i) => (Array.isArray(fs[i].v) ? fs[i].v : []).map(r => {
    const inf = readInf(r.INF);
    return { name: clean(r.NM), ec: inf.ec ?? null, ph: inf.ph ?? null, centre: c.name };
  }));
  // the day tank's recipe: the mixing program whose target tank (TNM) is the day tank (FarmNet 9 Dec 2026: Fismart-S's
  // program "Day tank" fills the Day Tank with "NFT and E&B"); by its name only if no mixing program says
  const fills = fm.flatMap(x => (Array.isArray(x.v) ? x.v : [])).find(x => /day\s*tank/i.test(clean(x.TNM) || '') && clean(x.FNM));
  const dayRecipe = (fills && recipes.find(r => r.name === clean(fills.FNM))) || (fills ? { name: clean(fills.FNM), ec: null, ph: null } : null)
    || recipes.find(r => /day\s*tank/i.test(r.name)) || null;
  // a program that draws from the Day Tank (NFT, EBB) has no recipe of its own (FNM "None") and waters valve GROUPS, which
  // only the Day Tank has in FarmNet's valve tree ("NFT Group", "EBB 1B Group"): its water is the day tank's recipe
  const programs = list.flatMap((c, i) => (Array.isArray(man[i].v) ? man[i].v : []).map(p => {
    const src = p.SRC || [];
    const fromDay = fromDayTank(src, detail(c).tankList) || src.some(x => !clean(x.FNM) && (x.VALVE || x.VAL || []).some(v => /group\s*$/i.test(clean(v.NM) || '')));
    const row = Array.isArray(pl[i].v) ? pl[i].v.find(x => x.ID === p.ID) : null;
    const next = nextOf(row);
    // active: a next start, else on by its own settings (null: not known — the box then counts it as active)
    const active = !row ? null : next ? true : onByPar[i].get(row.ID) ?? null;
    return { id: p.ID, name: clean(p.NM), centre: c.name, fromDay, next, active,
      recipe: src.map(x => clean(x.FNM)).find(Boolean) || (fromDay ? dayRecipe?.name : null) || null,
      valves: src.flatMap(x => (x.VALVE || x.VAL || []).map(v => clean(v.NM)).filter(Boolean)) };
  }));
  const runs = list.flatMap(c => (detail(c).valve?.runList || []).map(x => {
    const p = programs.find(q => q.name === clean(x.PN));
    return { program: clean(x.PN), valve: clean(x.VN), recipe: clean(String(x.FA ?? '').replace(/^-+$/, '')) || p?.recipe || null, fromDay: !!p?.fromDay, state: x.ST, time: x.TM || null, centre: c.name };
  }));
  const mixers = list.flatMap(c => (detail(c).fertList || []).map(f => ({
    id: f.id, name: f.name, centre: c.name, run: !!f.run, ec: pick(f, 'EC'), ecT: pick(f, 'EC Target'), ph: pick(f, 'pH'), phT: pick(f, 'pH Target'), flow: pick(f, 'Flow') })));
  const r = real.v || [];
  return {
    at: new Date(), plan, real: r, v: s => valueOf(r, s), tanks, disi, mixers, programs, recipes, dayRecipe, runs, alarms: Array.isArray(alarms.v) ? alarms.v : [],
    errors: { sources: src.e || null, centres: cs.e || null, alarms: alarms.e || null, real: real.e || null,
      programs: man.map(m => m.e).find(Boolean) || null },
  };
}
