// How the irrigation programs were set on a past day (owner, 19 Dec 2026, on the day switcher: "missing the scheduled
// program on top of realized"). FarmNet holds a program only as it is set now; Naked Heart keeps it in full just before
// every change (0283, 0289), so what it was at a moment is the first copy taken after it, and with none, what it is now
// (farmnet_schedule_copies, 0311). A change made on FarmNet's own screen leaves no copy: it cannot be known here.
// No page and no network here, so scripts/check-irrigation-day.mjs can test it.
import { DAY, LAG, chainOf, dayOf, isSunCycle, num, planFromFarmnet, programOn, srsOf, sunOf } from './windows-plan.js';
import { isCycle, spanOn, tod, valveIdsOf } from './irrigation-records.js';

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
      valves: [...new Set(pars.flatMap(valveIdsOf))], cycle: pars.some(isCycle), changed: parts.length > 1, on: z >= 0, set: { par, cst, en, unknown },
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

// The day the programs' settings make, whole and together, as FarmNet runs them → Map(program number → { marks: [{ a: minutes,
// secs, why, k: the period of a sun cycle, wait: seconds it waits for its turn }], plan: a sun cycle's, for its three periods, or
// null, unknown: its settings are not known }).
// FarmNet's rules, read on its own screens and worked out from FB1's valves of 25 to 27 Dec 2026 (owner: "no more discrepancy"):
//   · programs of one water source set to "Sequential" (CMD 0) water one after another; those waiting go in the order of its list
//     (26 Dec: Tomato due 15:54:19, Pepper 15:54:41, both held by a mixing: Pepper went first)
//   · a tank's mixing holds what needs that mixer, and a shot by hand what needs another recipe from it (25 Dec: a Cucumber by
//     hand held Pepper, not Cucumber's own cycle; 26 Dec: an EBB 1B by hand did not hold NFT, both from the Day Tank): busy
//   · a cycle's pause counts from the end of its last real shot: a shot that waited moves all that follow
//   · a program not made yet, switched off or deleted at that hour holds nobody (its own whole day is still drawn)
//   · at midnight, and when FarmNet restarts (restarts), every cycle that is on begins again: with a shot at that moment, or with one
//     whole pause when "Irrig. Once at Start Time" is off (windows-plan.js chainOf). Never from the last shot of the evening before
// It never looks at which shots ran, nor at when a program was switched on or changed (owner, 24 Dec 2026: "the theoretical
// shots of the day, with the last saved parameters, over the log of realized shots").
// programs: programsOn's or irrigation-day.js programsNow's, in FarmNet's order; plan on one: used as it is (a panel being
// edited). restarts: [minutes]; busy: [{ sid, a, b: minutes, fid: the recipe, none for a mixing }]
export function plannedDay(programs, sun, day, { restarts = [], busy = [] } = {}) {
  const out = new Map(), jobs = [];
  programs.forEach(prog => {
    const { par, cst, en, unknown } = prog.set, r = { marks: [], plan: null, unknown: false };
    out.set(prog.ID, r);
    if (!prog.plan && (unknown || !par)) { r.unknown = true; return; }
    if (!prog.on || !dueOn(par?.DT, day)) return;
    const job = { r, seq: Number(par?.CMD) !== 1, uses: usesOf(par, prog.plan), due: null, until: 0,
      there: [Math.max(prog.from ?? 0, prog.since ?? 0) * 60, Math.min(prog.to ?? 1440, prog.until ?? 1440) * 60] };
    if (prog.plan || isSunCycle(par)) {
      const plan = prog.plan || planFromFarmnet({ NM: prog.NM }, par, { cst, en, ...NONE }), d = sun ? dayOf(plan, sun) : null;
      if (!d) { r.unknown = true; return; }
      r.plan = plan;
      const secs = num(plan.on) ?? d.on; if (!(secs > 0)) return;
      const { kOf, nextAfter } = chainOf(plan, d);
      Object.assign(job, { cycle: true, shot: t => ({ secs, k: kOf(t), why: ['morning', 'afternoon', 'night'][kOf(t)] || '' }), runs: t => plan.periods[kOf(t)].off !== null,
        begin: t => nextAfter(t, true), next: end => nextAfter(end) });
      job.due = job.begin(0);
    } else {
      const list = fixedStarts(par, r);
      Object.assign(job, { shot: () => list[0], runs: () => true, next: () => { list.shift(); return list.length ? list[0].a * 60 : null; } });
      job.due = list.length ? list[0].a * 60 : null;
    }
    jobs.push(job);
  });
  const free = new Map();                                          // a water source → when its last shot ends
  const turn = (job, due) => {                                     // when it really starts
    if (!job.seq) return due;
    let t = due;
    for (let again = true, g = 0; again && g < 500; g++) {
      again = false;
      const until = Math.max(-1, ...job.uses.map(u => free.get(u.sid) ?? -1),
        ...busy.filter(b => b.a * 60 <= t && b.b * 60 > t && job.uses.some(u => u.sid === b.sid && u.fid >= 0 && u.fid !== b.fid)).map(b => b.b * 60));
      if (until > t) { t = until + LAG; again = true; }
    }
    return t;
  };
  for (const stop of [...restarts.map(m => m * 60).filter(t => t > 0 && t < DAY).sort((x, y) => x - y), DAY]) {
    for (let g = 0; g < 5000; g++) {
      const first = jobs.filter(j => j.due !== null && j.due < stop).map(j => ({ job: j, at: turn(j, j.due) })).reduce((x, y) => (x && x.at <= y.at ? x : y), null);
      if (!first || first.at >= stop) break;
      const { job, at } = first;
      if (!job.runs(at)) { job.due = job.begin(at); continue; }    // its period ended while it waited
      const { secs, ...shot } = job.shot(at), end = at + secs;
      job.r.marks.push({ ...shot, a: at / 60, secs, wait: Math.round(at - job.due) });
      job.until = end;
      if (job.seq && at >= job.there[0] && at < job.there[1]) job.uses.forEach(u => free.set(u.sid, Math.max(free.get(u.sid) ?? 0, end)));
      job.due = job.next(end);
    }
    if (stop === DAY) break;
    free.clear();
    jobs.forEach(j => {
      if (!j.cycle) { if (j.seq && j.until > stop && stop >= j.there[0] && stop < j.there[1]) j.uses.forEach(u => free.set(u.sid, j.until)); return; }
      const last = j.r.marks[j.r.marks.length - 1];
      if (last && last.a * 60 + last.secs > stop) { last.secs = Math.round(stop - last.a * 60); if (last.secs < 30) j.r.marks.pop(); }
      j.due = j.begin(stop);
    });
  }
  return out;
}
// the water sources a program's valves are on, each with its recipe (fid, -1 none): [{ sid, fid }]
export function usesOf(par, plan = null) {
  const src = (Array.isArray(par?.SRC) ? par.SRC : []), fid = s => num(src.find(x => Number(x?.SID) === s)?.FID) ?? -1;
  const sids = plan ? plan.valves.map(v => v.sid) : src.filter(s => (s?.VAL || []).length).map(s => s.SID);
  return [...new Set(sids.map(Number).filter(Number.isFinite))].map(sid => ({ sid, fid: plan?.sources?.find(x => Number(x.sid) === sid)?.fid ?? fid(sid) }));
}
// the starts of a program that is not a sun cycle, before any waiting: [{ a: minutes, secs, why }]
function fixedStarts(par, r) {
  const out = [], starts = (Array.isArray(par.TM) ? par.TM : []).filter(x => x && x.USE !== false), shot = shotOf(par) || 2;
  if (Number(par.SMD) === 1) starts.forEach(x => {
    const shots = windowShots(par, x, shot);
    if (!shots) r.unknown = true;
    else shots.forEach(s => out.push({ a: s.t, secs: s.run * 60, why: `every ${Math.round(tod(diyV(par.CST)))} min` }));
  });
  else starts.forEach(x => {
    const a = tod(diyV(x.ST)), b = tod(diyV(x.ET));
    if (a !== null) out.push({ a, secs: (b !== null && b > a ? b - a : shot) * 60, why: '' });
  });
  return out.sort((x, y) => x.a - y.a);
}

// what held a water source that day besides the programs' own shots: { rows: dayOfRecords', programs, fills: the mixings, { mixer:
// its records } } → plannedDay's busy
export function busyOn({ rows, programs, fills = {}, day, now = null }) {
  const sidOf = new Map(programs.flatMap(p => (Array.isArray(p.set.par?.SRC) ? p.set.par.SRC : []).flatMap(s => (s?.VAL || []).map(v => [Number(v.ID), Number(s.SID)]))));
  const hands = rows.flatMap(x => {
    const uses = usesOf(programs.find(p => p.ID === x.id)?.set.par);
    return x.bars.filter(b => b.hand && b.kind !== 'on').flatMap(b => [...new Set(b.on.map(v => sidOf.get(Number(v))).filter(s => s !== undefined))]
      .flatMap(sid => b.pieces.map(([a, z]) => ({ sid, a, b: z, fid: uses.find(u => u.sid === sid)?.fid }))));
  });
  const mixings = Object.entries(fills).flatMap(([mixer, list]) => (list || []).map(r => spanOn(r, day, now)).filter(x => x && x[1] > x[0]).map(([a, b]) => ({ sid: Number(mixer), a, b })));
  return [...hands, ...mixings];
}

// When FarmNet restarted that day → [minutes]. It keeps no record of it, but each cycle that is on starts a new run then, all within
// seconds, and with it a shot long before its pause is over. Two programs or more must agree:
//   · their runs began within 20 s, not at midnight, at a period's start or at a switch-on (a run FarmNet ended at once counts: a
//     program in its night). A run still going is not in the records, so by day the second sign is needed
//   · they watered, not by hand, sooner than the shortest pause they have, through the same valve. One changed that day is left out, and one that does it most
//     of the day (changed on FarmNet's own screen): its pause was another
// bars: Map(program number → its shots, irrigation-records.js dayOfRecords)
export function restartsOf({ programs, records, bars, sun, day }) {
  const progs = programs.map(p => {
    const { par, cst, en, unknown } = p.set;
    if (unknown || !par || !isSunCycle(par) || !sun) return null;
    const plan = planFromFarmnet({ NM: p.NM }, par, { cst, en, ...NONE }), d = dayOf(plan, sun);
    return d && { p, names: p.names || [p.NM], pause: Math.min(...plan.periods.map(x => x.off ?? Infinity)), natural: [0, 1440, ...d.periods.map(q => q.start / 60), ...(p.since !== null && p.since !== undefined ? [p.since] : [])] };
  }).filter(Boolean);
  const near = (x, t) => x.natural.some(n => Math.abs(t - n) < 3);
  const two = (list, within) => {                                  // the first moment of each group of two programs or more
    const out = [], all = list.sort((x, y) => x.t - y.t);
    for (let i = 0; i < all.length;) {
      const group = all.filter((x, j) => j >= i && x.t - all[i].t <= within);
      if (new Set(group.map(x => x.id)).size > 1) { out.push(all[i].t); i += group.length; } else i++;
    }
    return out;
  };
  const began = two((records || []).filter(r => /cycle|循环/i.test(String(r?.MD ?? '')) && String(r.ST || '').startsWith(day)).flatMap(r => {
    const t = tod(r.ST), x = progs.find(y => y.names.includes(String(r.NM ?? '').trim()));
    return t !== null && x && !near(x, t) ? [{ t, id: x.p.ID }] : [];
  }), 20 / 60);
  const soon = two(progs.filter(x => x.p.on && !x.p.changed).flatMap(x => {
    const shots = (bars.get(x.p.ID) || []).filter(b => b.kind === 'shot' && !b.hand), valve = shots[0]?.on?.[0];
    const own = shots.filter(b => valve === undefined || (b.on || []).includes(valve)), early = own.filter((b, i) => i > 0 && b.a - own[i - 1].b < x.pause - 2);
    if (own.length > 3 && early.length > (own.length - 1) / 2) return [];
    return early.filter(b => !near(x, b.a)).map(b => ({ t: b.a, id: x.p.ID }));
  }), 15);
  return [...began, ...soon.filter(t => !began.some(b => t > b - 2 && t < b + 20))].sort((x, y) => x - y);
}
