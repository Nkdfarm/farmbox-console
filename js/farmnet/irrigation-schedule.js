// How the irrigation programs were set on a past day (owner, 19 Dec 2026, on the day switcher: "missing the scheduled
// program on top of realized"). FarmNet holds a program only as it is set now; Naked Heart keeps it in full just before
// every change (0283, 0289), so what it was at a moment is the first copy taken after it, and with none, what it is now
// (farmnet_schedule_copies, 0311). A change made on FarmNet's own screen leaves no copy: it cannot be known here.
// No page and no network here, so scripts/check-irrigation-day.mjs can test it.
import { isSunCycle, num, planFromFarmnet, programOn, simulate, srsOf, sunOf } from './windows-plan.js';
import { isCycle, tod, valveIdsOf } from './irrigation-records.js';

const diyV = x => (x && typeof x === 'object' && 'V' in x ? x.V : x);
const NONE = { isDrain: () => false, isWeather: () => false };
const SETTLE = 2;   // minutes: one Save sends several changes in a row (the program, its interval, its on/off)
const partOn = p => (p.par && !p.off ? programOn(p.par, { cst: p.cst, en: p.en }) : false);

// → [{ ID, NM: its name at the end of that day, names: every name its runs may carry, gone: deleted since, valves, cycle,
//      on: at some time of the day, set: { par, cst, en, unknown }: the last settings it was on with that day (with none, its last),
//      from, to: minutes, when it was there that day; since, until: minutes, when it was switched on or made, off or deleted, that day; null: not }], the programs of `day`.
// kept: farmnet_schedule_copies' answer; programs, params, suns: as FarmNet gives them now (suns: { cst, en, e } or null)
export function programsOn({ day, kept, programs, params, suns }) {
  const start = `${day} 00:00:00`, stop = `${day} 24:00:00`;       // ("24:00:00" sorts after every moment of the day)
  const copies = kept.copies || [], gone = kept.gone || [], made = kept.made || [];
  const ids = [...new Set([...programs.map(p => p.ID), ...copies.filter(c => c.kind === 'program').map(c => c.object_id), ...made.map(m => m.object_id)].map(Number))];
  return ids.map(id => {
    const of = list => list.filter(x => Number(x.object_id) === id);
    const i = programs.findIndex(p => Number(p.ID) === id);
    const ends = [...of(gone), ...of(made)].map(x => x.at).sort();   // past one of these the number is another program, or none
    const events = [...of(copies).filter(c => c.kind === 'program').map(c => ({ at: c.at, body: c.body })), ...of(made).map(m => ({ at: m.at, made: true }))]
      .sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0));
    const diys = of(copies).filter(c => c.kind === 'diy');
    const setAt = t => {                                           // the settings from the moment t on; {}: no such program
      const next = events.find(e => e.at > t);
      if (next?.made || (!next && i < 0)) return {};
      const par = next ? next.body : params[i] || null;
      if (!par) return { par: null, unknown: true };
      if (!isSunCycle(par)) return { par };
      const end = ends.find(x => x > t), sr = srsOf(par);
      const copyOf = n => diys.find(x => Number(x.sr) === n && x.at > t && (!end || x.at <= end))?.body;
      const diy = (n, now) => copyOf(n) || (end || i < 0 || !suns[i] || suns[i].e ? null : now) || null;
      const cst = diy(sr.cst, suns[i]?.cst);
      const plain = par.EN?.DEN === false && !copyOf(sr.en);       // its on/off is one value, not set by period
      const en = plain ? { param: { id: -1 } } : diy(sr.en, suns[i]?.en);
      if (plain && !(num(diyV(par.EN)) > 0)) return { par, cst, en, off: true };   // switched off: nothing planned, whatever its interval
      return { par, cst, en, unknown: !cst || !en };
    };
    const cuts = [...new Set([...events, ...diys].map(e => e.at).filter(at => at > start && at < stop))].sort()
      .filter((at, k, all) => k === all.length - 1 || tod(all[k + 1]) - tod(at) > SETTLE);
    const from = [start, ...cuts];
    const parts = from.map((t, k) => ({ t, a: k ? tod(t) : 0, b: k + 1 < from.length ? tod(from[k + 1]) : 1440, ...setAt(t) }))
      .filter(p => p.par || p.unknown);
    if (!parts.length) return null;
    const last = parts[parts.length - 1], pars = parts.map(p => p.par).filter(Boolean);
    const name = String(last.par?.NM ?? programs[i]?.NM ?? '').trim();
    const names = [name, ...pars.map(p => String(p.NM ?? '').trim()), ...of(kept.names || []).map(n => String(n.name ?? '').trim())];
    // the last stretch it was on: its settings are the day's schedule (owner, 24 Dec 2026), its two ends are said on its line
    const z = parts.findLastIndex(partOn);
    let y = z;
    while (y > 0 && partOn(parts[y - 1]) && parts[y - 1].b === parts[y].a) y--;
    const { par, cst, en, unknown = false } = parts[z] || last;
    return { ID: id, NM: name, names: [...new Set(names.filter(Boolean))], gone: i < 0 || ends.some(x => x > last.t),
      valves: [...new Set(pars.flatMap(valveIdsOf))], cycle: pars.some(isCycle), on: z >= 0, set: { par, cst, en, unknown },
      from: parts[0].a, to: last.b, since: z >= 0 && parts[y].a > 0 && !parts[y - 1]?.unknown ? parts[y].a : null, until: z >= 0 && parts[z].b < 1440 && !parts[z + 1]?.unknown ? parts[z].b : null };
  }).filter(Boolean);
}

// sunrise and sunset of a day, as FarmNet held them: between the two readings nearest to it ([{ at: day, rise, set }])
export function sunOnDay(day, readings) {
  const n = s => Date.parse(`${s}T12:00:00Z`) / 864e5, d = n(day);
  const all = readings.map(r => ({ d: n(r.at), s: sunOf({ riseT: r.rise, setT: r.set }) })).filter(r => r.s).sort((x, y) => x.d - y.d);
  const before = all.filter(r => r.d <= d).pop(), after = all.find(r => r.d >= d);
  if (!before || !after || before.d === after.d) return (before || after)?.s || null;
  const k = (d - before.d) / (after.d - before.d), mid = (x, y) => Math.round(x + (y - x) * k);
  return { rise: mid(before.s.rise, after.s.rise), set: mid(before.s.set, after.s.set) };
}

// does a program's day rule (DT) take in this day? 0 every day, 1 every DID days from DSD, 2 chosen weekdays (DWD, bit 0 =
// Monday), 3 odd dates, 4 even ones; from DSD to DED when given (as the farmnet function writes them, fnlink.ts)
export function dueOn(dt, day) {
  if (!dt || !day) return true;
  const at = s => Date.parse(`${String(s).slice(0, 10)}T12:00:00Z`) / 864e5, d = at(day), from = at(dt.DSD), to = at(dt.DED), n = Number(dt.DID) || 1;
  if (d < from || d > to) return false;                            // (a date not given is NaN: no limit)
  const date = Number(day.slice(8, 10));
  switch (Number(dt.DMD) || 0) {
    case 1: return Number.isNaN(from) || (d - from) % n === 0;
    case 2: return !!((Number(dt.DWD) || 0) & (1 << ((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7)));
    case 3: return date % 2 === 1;
    case 4: return date % 2 === 0;
    default: return true;
  }
}

// a valve's run time in minutes, the longest of the program's valves (0: not given)
const shotOf = par => Math.max(0, ...(Array.isArray(par?.SRC) ? par.SRC : [])
  .flatMap(s => (Array.isArray(s?.VAL) ? s.VAL : []).map(v => num(diyV(v?.STM)) ?? 0))) / 60;

// The planned shots of a cycling window x (not a sun cycle): [{ t, run, adj }] in minutes; null when the interval or an end
// is not given. FarmNet waters at the window's start, then again each "interval" after a shot ends (NFT cycle's day window
// 06:30, shot 7 min, interval 30 min → 11:26:30 the 9th; seen at 11:26:36; its night window 19:30, shot 5 min 36 s →
// 00:14:48 the 9th, FarmNet's record 00:16:38). A forecast: a run longer or shorter shifts the rest.
// shot: the valve's run time; the window's own adjustment (AD, %) applies to it.
export function windowShots(par, x, shot) {
  const every = tod(diyV(par.CST)), a = tod(diyV(x.ST)), b = tod(diyV(x.ET)), adj = num(diyV(x.AD));
  if (a === null || b === null || !(every > 0)) return null;
  const run = shot * (adj !== null && adj > 0 ? adj / 100 : 1), out = [];
  const end = b > a ? b : b + 1440;                                // a window that crosses midnight ends tomorrow
  for (const from of [a - 1440, a]) {                              // yesterday's window reaches into this morning
    for (let t = from; t < from + (end - a) && t < 1440; t += run + every) if (t >= 0) out.push({ t, run, adj });
  }
  return out;
}

// The day a program's settings make, whole: { marks: [{ a: minutes, secs, why }], plan: a sun cycle's, for its three periods, or
// null, unknown: its settings are not known }. It never looks at what ran, nor at when the program was switched on or changed
// (owner, 24 Dec 2026: "the theoretical shots of the day, with the last saved parameters, over the log of realized shots").
// prog: programsOn's or irrigation-day.js programsNow's
export function plannedOn(prog, sun, day) {
  const { par, cst, en, unknown } = prog.set, marks = [], none = { marks, plan: null, unknown: false };
  if (unknown || !par) return { ...none, unknown: true };
  if (!prog.on || !dueOn(par.DT, day)) return none;
  if (isSunCycle(par)) {
    if (!sun) return { ...none, unknown: true };
    const plan = planFromFarmnet({ NM: prog.NM }, par, { cst, en, ...NONE }), sim = simulate(plan, sun);
    (sim?.starts || []).forEach(x => marks.push({ a: x.at / 60, secs: sim.on, why: ['morning', 'afternoon', 'night'][x.k] || '' }));
    return { marks, plan, unknown: false };
  }
  const starts = (Array.isArray(par.TM) ? par.TM : []).filter(x => x && x.USE !== false), shot = shotOf(par) || 2;
  let known = true;
  if (Number(par.SMD) === 1) starts.forEach(x => {
    const shots = windowShots(par, x, shot);
    if (!shots) known = false;
    else shots.forEach(s => marks.push({ a: s.t, secs: s.run * 60, why: `every ${Math.round(tod(diyV(par.CST)))} min` }));
  });
  else starts.forEach(x => {
    const a = tod(diyV(x.ST)), b = tod(diyV(x.ET));
    if (a !== null) marks.push({ a, secs: (b !== null && b > a ? b - a : shot) * 60, why: '' });
  });
  return { marks: marks.sort((x, y) => x.a - y.a), plan: null, unknown: !known };
}
