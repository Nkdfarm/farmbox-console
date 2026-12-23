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
//      on, parts: [{ a, b: minutes of the day, par, cst, en, unknown }] }], the programs that existed on `day`.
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
    return { ID: id, NM: name, names: [...new Set(names.filter(Boolean))], gone: i < 0 || ends.some(x => x > last.t),
      valves: [...new Set(pars.flatMap(valveIdsOf))], cycle: pars.some(isCycle), on: parts.some(partOn), parts };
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
export const shotOf = par => Math.max(0, ...(Array.isArray(par?.SRC) ? par.SRC : [])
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

// When a cycle program was surely off that day: [[a, b]] in minutes. FarmNet keeps one run record (MD "Cycle") open while a
// cycle program is on, so a record that starts that day marks a switch-on and one that ends that day a switch-off (owner,
// 23 Dec 2026, Mon 21 Dec: NFT new drawn planned from 00:00, its record began at 14:01:48 — switched on then, on FarmNet's
// own screen, so no copy said so). FarmNet closes those records just before midnight and opens them again soon after it
// (23:59:02, 00:10:40): an end after 23:55 or a start before 00:15 is not a switch. No record of that day: nothing is
// known, nothing is taken away. records: FarmNet's run records; names: every name the program's runs may carry.
export function offSpans(records, names, day) {
  const mine = new Set((names || []).map(n => String(n ?? '').trim()).filter(Boolean));
  const ons = (records || []).filter(r => String(r?.MD || '') === 'Cycle' && mine.has(String(r?.NM ?? '').trim()))
    .map(r => {
      const st = String(r.ST || ''), et = String(r.ET || '');
      const a = st.startsWith(day) ? tod(st) : st < day ? 0 : null;
      const b = !et ? 1440 : et.startsWith(day) ? tod(et) : et > day ? 1440 : null;
      return a === null || b === null || b < a ? null : [a < 15 ? 0 : a, b > 1435 ? 1440 : b];
    }).filter(Boolean).sort((x, y) => x[0] - y[0]);
  if (!ons.length) return [];
  const out = [];
  let from = 0;
  ons.forEach(([a, b]) => { if (a - from > 1) out.push([from, a - 1]); from = Math.max(from, b); });
  if (1440 - from > 1) out.push([from, 1440]);
  return out;
}

// What a program was set to do that day: { marks: [{ a, secs, why }], bands: [{ plan, a, b }], unknown: a part of the day
// whose settings are not known }. shots: what its valves did, [{ a, secs }] in minutes of the day (the day before: negative):
// a sun cycle's next shot is counted from the end of the real one before it, as FarmNet does and as today's clock draws it.
export function plannedOn(prog, sun, shots = [], day = '') {
  const marks = [], bands = [];
  let unknown = false;
  prog.parts.forEach(p => {
    if (p.unknown) { unknown = true; return; }
    if (!partOn(p) || !dueOn(p.par.DT, day)) return;
    const add = (a, secs, why) => { if (a >= p.a && a < p.b) marks.push({ a, secs, why }); };
    const starts = (Array.isArray(p.par.TM) ? p.par.TM : []).filter(x => x && x.USE !== false);
    if (isSunCycle(p.par)) {
      if (!sun) { unknown = true; return; }
      const plan = planFromFarmnet({ NM: prog.NM }, p.par, { cst: p.cst, en: p.en, ...NONE });
      bands.push({ plan, a: p.a, b: p.b });
      const real = shots.map(s => ({ a: s.a * 60, end: s.a * 60 + s.secs }));
      const sim = simulate(plan, sun, real.length ? { shots: real, now: Math.max(...real.map(r => r.end)) } : {});
      (sim?.starts || []).forEach(x => add(x.at / 60, sim.on, ['morning', 'afternoon', 'night'][x.k] || ''));
    } else if (Number(p.par.SMD) === 1) {
      const shot = shotOf(p.par) || 2, every = tod(diyV(p.par.CST));
      starts.forEach(x => (windowShots(p.par, x, shot) || []).forEach(s => add(s.t, s.run * 60, `every ${Math.round(every)} min`)));
    } else starts.forEach(x => {
      const a = tod(diyV(x.ST)), b = tod(diyV(x.ET));
      if (a !== null) add(a, (b !== null && b > a ? b - a : shotOf(p.par) || 2) * 60, '');
    });
  });
  return { marks: marks.sort((x, y) => x.a - y.a), bands, unknown };
}
