// FarmNet's irrigation records, read: what one past day's records say each program watered (owner, 19 Dec 2026: the day
// switcher on FarmNet › Irrigation). No page and no network here, so scripts/check-irrigation-day.mjs can test it.
import { isSunCycle, num } from './windows-plan.js';

// minutes after midnight of "06:00", "06:00:00", "2026-11-20 06:00:00", or a number of seconds
export function tod(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v >= 0 && v <= 86400 ? v / 60 : null;
  const m = String(v).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*$/);
  if (m) { const x = Number(m[1]) * 60 + Number(m[2]) + Number(m[3] || 0) / 60; return x <= 1440 ? x : null; }
  const n = num(v);
  return n !== null && n >= 0 && n <= 86400 ? n / 60 : null;
}
// a start FarmNet refused, no water (17 Dec 2026: at 00:10:40 it restarted its cycle programs for the day; Pepper new and
// EBB New, in a P3 with no irrigation, got a run and a valve record ended at once — SC "Disable", RRT 0, 0.00 m³ — drawn
// as watered dots at 00:11)
export const refused = r => String(r?.SC ?? '').trim() === 'Disable' && !(num(r?.RRT) > 0) && !(Number.parseFloat(r?.VLM) > 0);
// when each program was switched on today from Naked Heart → { program number: minutes after midnight }, said on its line (owner,
// 24 Dec 2026: its planned shots before that moment could not run). rows: the platform's command log (farmnet_commands); local: an
// ISO time → the farm's "YYYY-MM-DD HH:MM"; centre: its programs only (two centres may reuse a program's number). A sun cycle is
// also switched by its on/off periods (all 0 → any on, any → all 0); a program made today (programs: FarmNet's list, to find it by
// the name it was given) was not on before. A switch made on FarmNet's own screen is not in the log.
const onOffOf = v => { const xs = [...String(v ?? '').matchAll(/→\s*(-?\d+(?:\.\d+)?)/g)].map(m => Number(m[1])); return xs.length ? xs.some(x => x > 0) : null; };
export function switchedOnToday(rows, day, local, centre = null, programs = null) {
  const out = {}, seen = new Set();
  const changes = r => (Array.isArray(r.args?.changes) ? r.args.changes : []);
  const byName = new Map((programs || []).map(p => [String(p?.NM ?? '').trim(), num(p?.ID)]));
  // each row's switch: { pid, to: 'on' | 'off' | 'made' } or null
  const switchOf = r => {
    if (r.action === 'program_set') { const ch = changes(r).find(c => c?.what === 'program'); return ch ? { pid: num(r.args?.proId), to: ch.to } : null; }
    if (r.action === 'diy_edit') {
      const ch = changes(r).find(c => c?.what === 'on/off periods');
      if (!ch) return null;
      const to = onOffOf(ch.to), from = onOffOf(ch.from);
      return to === false ? { pid: num(r.args?.proId), to: 'off' } : to === true && from === false ? { pid: num(r.args?.proId), to: 'on' } : null;
    }
    if ((r.action === 'program_copy' || r.action === 'program_add') && programs) {
      const pid = byName.get(String(r.args?.name ?? '').trim());
      return pid !== undefined && pid !== null ? { pid, to: 'made' } : null;
    }
    return null;
  };
  const list = (Array.isArray(rows) ? rows : []).filter(r => r?.ok !== false && r.at && (centre === null || num(r.args?.id) === num(centre)))
    .sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
  list.forEach(r => {
    const sw = switchOf(r);
    const pid = sw?.pid ?? null;
    if (pid === null || seen.has(pid)) return;
    seen.add(pid);
    const at = String(local(r.at) || '');
    if ((sw.to !== 'on' && sw.to !== 'made') || !at.startsWith(day) || tod(at) === null) return;
    out[pid] = tod(at);
  });
  return out;
}
// The old names of the programs renamed from Naked Heart → Map(old name → the name now) (owner, 24 Dec 2026: "why this alert just if
// change a name?": Pepper new became Pepper at 11:29, FarmNet's list said so at once, its run in progress kept the old name and was
// told as a deleted program). rows: the command log; programs: FarmNet's list. Not an old name that a listed program has now, nor
// one that another program was given, copied, added or removed under since: whose run it is would be a guess.
export function renamedPrograms(rows, programs, centre = null) {
  const word = v => String(v ?? '').replace(/\s+/g, ' ').trim();
  const now = new Map((programs || []).map(p => [num(p?.ID), word(p?.NM)])), taken = new Set(now.values()), out = new Map();
  const list = (Array.isArray(rows) ? rows : []).filter(r => r?.ok !== false && r?.at && (centre === null || num(r.args?.id) === num(centre)))
    .sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
  const gone = new Set();      // program numbers removed since: FarmNet may give one to a new program
  const claimed = new Set();   // the names other rows, newer than the one looked at, gave to a program
  list.forEach(r => {
    const pid = num(r.args?.proId);
    const ch = r.action === 'program_set' && Array.isArray(r.args?.changes) ? r.args.changes.find(c => c?.what === 'name') : null;
    if (ch) {
      const from = word(ch.from), to = gone.has(pid) ? undefined : now.get(pid);
      if (from && to && from !== to && !taken.has(from) && !claimed.has(from) && !out.has(from)) out.set(from, to);
      if (!to) { claimed.add(from); claimed.add(word(ch.to)); }   // a program no longer listed had these names
    }
    if (r.action === 'program_remove') gone.add(pid);
    if (/^program_(add|copy|remove|restore)$/.test(String(r.action))) [r.args?.name, r.args?.changes?.name].map(word).filter(Boolean).forEach(n => claimed.add(n));
  });
  return out;
}
// FarmNet's rows (its running list: PN; its run records: NM) under the names the programs have now
export const underNewNames = (rows, names, key) => (!Array.isArray(rows) || !names?.size ? rows
  : rows.map(r => { const to = names.get(String(r?.[key] ?? '').replace(/\s+/g, ' ').trim()); return to ? { ...r, [key]: to } : r; }));

// the programs whose settings were changed today from Naked Heart → Set(program number): their pause was another before
export const changedToday = (rows, day, local, centre = null) => new Set((Array.isArray(rows) ? rows : [])
  .filter(r => /^(program_set|diy_)/.test(String(r?.action)) && r.ok !== false && r.at && (centre === null || num(r.args?.id) === num(centre)) && String(local(r.at) || '').startsWith(day))
  .map(r => num(r.args?.proId)).filter(x => x !== null));
// today's Water now of each program from the command log → { program number: [minutes after midnight] }
export function handStartsToday(rows, day, local, centre = null) {
  const out = {};
  (Array.isArray(rows) ? rows : []).filter(r => r?.action === 'irrigation_program_start' && r.ok !== false && r.at && (centre === null || num(r.args?.id) === num(centre))).forEach(r => {
    const pid = num(r.args?.proId), at = String(local(r.at) || '');
    if (pid !== null && at.startsWith(day) && tod(at) !== null) (out[pid] ||= []).push(tod(at));
  });
  return out;
}
// a valve's openings from FarmNet's answer; null when it is not one, or is another valve's list (16 Dec 2026: Bay 5's question
// answered with NFT Group's)
export function logOf(answer, valve) {
  if (!answer || typeof answer !== 'object') return null;
  const rows = Array.isArray(answer.record) ? answer.record : [];
  return rows.length && rows.every(x => num(x?.ID) !== null && num(x.ID) !== Number(valve)) ? null : rows;
}
// what today's clock could not read, said on the clock itself (owner, 24 Dec 2026: Strawberry vegetative's 08:30, 09:30 and
// 10:30 runs were missing on one read, with no word; the error was only in the folded Runs). records: the soft answer of
// irrigation_records type 0 ({ v } or { e }); valveRecs: the valves' soft answers by number; ons: each program on or off;
// minute: now, in minutes. [{ what: 'runs' | 'no-runs' | 'valve', text }]
export function readGaps({ records, programs, params, ons, valveRecs, day, minute }) {
  const out = [];
  const list = Array.isArray(records?.v?.record) ? records.v.record : null;
  if (records?.e) out.push({ what: 'runs', text: `FarmNet did not give today's runs (${records.e}): the shots of timer programs are not shown.` });
  else if (list && minute !== null && minute !== undefined && !list.some(r => String(r?.ST || '').startsWith(day) || String(r?.ET || '').startsWith(day))) {
    // none at all, while a timer program that is on had a start more than 10 min ago
    const due = (programs || []).some((p, j) => {
      const par = params?.[j]?.v, at = v => tod(v && typeof v === 'object' && 'V' in v ? v.V : v);
      return ons?.[j] && par && num(par.SMD) === 0 && Array.isArray(par.TM) && par.TM.some(x => x && x.USE !== false && at(x.ST) !== null && at(x.ST) < minute - 10);
    });
    if (due) out.push({ what: 'no-runs', text: 'FarmNet listed no run today, though starts have passed: shots may be missing.' });
  }
  const names = {};
  (params || []).forEach(x => (Array.isArray(x?.v?.SRC) ? x.v.SRC : []).forEach(s => (Array.isArray(s?.VAL) ? s.VAL : []).forEach(v => { if (num(v?.ID) !== null) names[num(v.ID)] = String(v.NM ?? '').trim(); })));
  const bad = Object.entries(valveRecs || {}).filter(([d, r]) => logOf(r?.v, d) === null).map(([d]) => names[Number(d)] || `valve ${d}`);
  if (bad.length) out.push({ what: 'valve', text: `FarmNet did not give the valve log of ${bad.join(', ')}: shots of the programs on ${bad.length > 1 ? 'them' : 'it'} may be missing.` });
  return out;
}
// a program in cycle mode (a sun cycle, a cycling window), and its valves' numbers
export const isCycle = par => !!par && (isSunCycle(par) || Number(par.SMD) === 1);
export const valveIdsOf = par => [...new Set((Array.isArray(par?.SRC) ? par.SRC : []).flatMap(s => (Array.isArray(s?.VAL) ? s.VAL : []).map(v => num(v?.ID)))
  .filter(n => n !== null && n >= 0))];

// The rule (owner, 19 Dec 2026): a program that takes its water from the Day Tank mixes nothing, its feed is in the tank
// already, so it is told "Day Tank", never "no recipe". Every page that names a program's recipe asks here. The tank is
// known by its number among the centre's tanks (FarmNet's tank type 5), so also after it is renamed, or by its name when the
// tanks are not at hand. srcs: the program's water sources, in full (SNM) or from the list to start by hand (NM)
const DAY_TANK = 5;
export const fromDayTank = (srcs, tanks) => {
  const days = (Array.isArray(tanks) ? tanks : []).filter(t => Number(t?.type) === DAY_TANK).map(t => num(t.id)).filter(n => n !== null);
  return (Array.isArray(srcs) ? srcs : []).some(x => days.includes(num(x?.SID)) || /day\s*tank/i.test(x?.SNM ?? x?.NM ?? ''));
};
export const recipeWord = (recipe, fromDay) => recipe || (fromDay ? 'Day Tank' : 'no recipe');

// What starts a program (owner, 20 Dec 2026: "a special icon for all program when cycle, time based or level based"):
// 'sun' a cycle that follows the sun, 'cycle', 'time', 'level' (a tank's filling), 'signal' anything else (light sum, substrate
// weight, an outside contact); null when FarmNet did not say. par: the program in full; md: the word of FarmNet's list.
const wordKind = md => { const s = String(md ?? '').trim(); return /cycl|循环/i.test(s) ? 'cycle' : /timer|定时/i.test(s) ? 'time' : /level|液位/i.test(s) ? 'level' : s && !/^-+$/.test(s) ? 'signal' : null; };
export function kindOf(par, md) {
  const m = num(par?.SMD);
  return m === null ? wordKind(md) : isSunCycle(par) ? 'sun' : m === 1 ? 'cycle' : m === 0 ? 'time' : 'signal';
}
// of a filling by the clock with no time in use: 'hand', it never starts by itself
export const fillKind = (par, md) => { const m = num(par?.SMD); return m === null ? wordKind(md) : m === 1 ? 'level' : m !== 0 ? 'signal' : Array.isArray(par.TM) && !par.TM.some(x => x?.USE === true) ? 'hand' : 'time'; };

// The two levels of a tank's filling, in cm: how low it may start, how high it may stop — the function's own rule
// (supabase/functions/farmnet/fnlink.ts levelLimits, which says why; it refuses whatever this lets through)
export const LEVEL_GAP = 30;
export function levelLimits(par) {
  const t = (Array.isArray(par?.TANK) ? par.TANK : []).find(x => Number(x?.ID) === Number(par.STID));
  const lo = num(t?.LVL), hi = num(t?.LVH);
  if (!t || t.LVF !== true || lo === null || hi === null || lo < 0 || hi > 1000 || hi - lo < 20 + 50 + LEVEL_GAP) return null;
  return { min: lo + 20, max: hi - 50, top: hi };
}
// The automatic refill of a water-in tank (its settings in full, tank_param): its two levels and between which they may be set, or why not.
// The same rules as the farmnet function's refillLimits (fnlink.ts), which decides
export function refillLimits(d) {
  const start = num(d?.SAL), stop = num(d?.EAL), lo = num(d?.MINL), hi = num(d?.MAXL);
  if (start === null || stop === null) return { error: 'FarmNet does not show the refill levels of this tank: they are changed on FarmNet.' };
  if (!(stop > start)) return { error: 'No automatic refill is set for this tank: it is set up on FarmNet first.' };
  if (!String(d.LSID ?? '').trim()) return { error: 'This tank has no level sensor on FarmNet: it cannot refill by its level.' };
  if (Array.isArray(d.SVList) && d.SVList.length > 1) return { error: `It starts at ${start} cm and stops at ${stop} cm. This tank has several refill points: it is changed on FarmNet.` };
  if (!String(d.SVID ?? '').trim() && !d.SVList?.length) return { error: `It starts at ${start} cm and stops at ${stop} cm. FarmNet does not show what refills this tank: it is changed on FarmNet.` };
  const min = lo === null ? null : Math.ceil(Math.max(lo, num(d.RL) ?? 0)), max = hi === null ? null : Math.floor(hi);
  if (min === null || max === null || min < 0 || max > 1000 || max - min < LEVEL_GAP || stop > max) return { error: `It starts at ${start} cm and stops at ${stop} cm. FarmNet gives no sound limits for its level: it is changed on FarmNet.` };
  return { min, max, top: max, start, stop };
}
export function refillWrong(start, stop, lim) {
  if (!Number.isInteger(start) || !Number.isInteger(stop)) return 'Write both levels, in whole cm.';
  if (start < lim.min) return `Start at ${lim.min} cm or more: lower, the tank's pump stops first.`;
  if (stop > lim.max) return `Stop at ${lim.max} cm or less: higher, the tank could overflow.`;
  if (stop - start < LEVEL_GAP) return `Leave at least ${LEVEL_GAP} cm between the two.`;
  return null;
}
// Water alone into a tank, by hand (owner, 20 Dec 2026): a mixing program with FarmNet's recipe "None". How fast the mixer raises the
// tank: 6 to 7 cm a minute (FB1, fillings of 17 and 18 Dec 2026)
export const WATER_NAME = 'Water only';
export const FILL_RATE = 7;
export const waterOnly = par => { const n = num(par?.FMID); return n !== null && n < 0; };
export function levelsWrong(start, stop, lim) {
  if (!Number.isInteger(start) || !Number.isInteger(stop)) return 'Write both levels, in whole cm.';
  if (start < lim.min) return `Start at ${lim.min} cm or more: lower, what drinks from the tank runs dry.`;
  if (stop > lim.max) return `Stop at ${lim.max} cm or less: higher, the tank could overflow when the sump pumps back into it.`;
  if (stop - start < LEVEL_GAP) return `Leave at least ${LEVEL_GAP} cm between the two.`;
  return null;
}
// the fillings of one mixing program on a day, from FarmNet's mixing records, or the runs of one cleaning program from the
// disinfector's (the same fields, no recipe) → [{ a, b: minutes after midnight, vol, recipe, why it ended, manual }]; a start ended at once with no water is none (19 Dec 2026 14:19:17)
export function fillsOn(records, name, day) {
  const on = t => String(t || '').startsWith(day);
  return (records || []).filter(r => (name === null || String(r?.NM ?? '').trim() === name) && (on(r.ST) || on(r.ET)) && !(r.ST === r.ET && !(Number.parseFloat(r.VLM) > 0)))
    .map(r => {
      const a = on(r.ST) ? tod(r.ST) : 0, end = on(r.ET) ? tod(r.ET) : String(r.ET || '') > day ? 1440 : null;
      return { a, b: end !== null && end > a ? end : a + 1, vol: Number.parseFloat(r.VLM) || 0, recipe: r.FNM, why: String(r.SC ?? '').trim(), manual: /manual|手动/i.test(r.MD || '') };
    }).sort((x, y) => x.a - y.a);
}

// A disinfector's runs from its own signals (owner, 26 Dec 2026: "why the dismart realized shoots are not visible?"): FarmNet lists
// a run once it has ended and loses the one under way when its controller starts again (26 Dec, about 02:18: the 00:01 run is in no
// record). Its UV lamp's switch says when it cleaned, its flow how much. Asked in one question with the valves' signals.
// Minutes: NEAR, a lamp run shorter is none; EDGE, what sticks out of a listed run by less is that run's (the lamp comes on 2 to 4 min
// after it starts, goes off up to 2 after it ends, and is written every minute or two); SILENT, no reading for longer: not known, so not cleaned
const LAMP = 9, FLOW = 4, NEAR = 3, EDGE = 6, SILENT = 10;
export const cleanSources = (centre, id) => [LAMP, FLOW].map(k => `1/${centre}/2/${id}/${k}`);
// signals: source_history's answer → [{ a, b: minutes, vol, open: the lamp was still on at the last reading }]; [] when it says nothing
export function lampRuns(signals, centre, id, day) {
  const rows = Array.isArray(signals?.dataList) ? signals.dataList : [];
  const [lamp, flow] = cleanSources(centre, id).map(k => (Array.isArray(signals?.idList) ? signals.idList : []).findIndex(x => String(x?.id ?? '') === k) + 1);
  if (!lamp) return [];
  const value = (r, i) => { const v = i ? num(r?.[i]) : null; return v === 65535 ? null : v; };   // 65535: no reading
  const out = [];
  let run = null, last = null;
  rows.forEach(r => {
    const at = String(r?.[0] ?? ''), m = at.startsWith(day) ? tod(at) : null, v = value(r, lamp);
    if (m === null || v === null) return;
    if (run && m - last.m > SILENT) { run.open = false; out.push(run); run = null; last = null; }
    if (run) { run.b = m; if (last && m > last.m) run.vol += (Math.max(0, last.flow) * Math.min(m - last.m, 5)) / 60; }
    if (v > 0) { run ||= { a: m, b: m, vol: 0, open: true }; last = { m, flow: value(r, flow) ?? 0 }; }
    else if (run) { run.open = false; out.push(run); run = null; last = null; }
  });
  if (run) out.push(run);
  return out;
}
// the runs FarmNet lists (fillsOn's) and those only the lamp shows; now: it cleans at this moment, or whether it does is not known: a
// lamp still on is the run going on → { bars, since: when that one began, null when the lamp does not say }
export function withLamp(bars, runs, now = false) {
  const going = now ? runs.find(r => r.open) || null : null;
  // a run in the list is that one: only what it does not cover is added
  const extra = runs.filter(r => r !== going).flatMap(r => bars.reduce((left, k) => left.flatMap(([a, b]) => (k.b <= a || k.a >= b ? [[a, b]] : [[a, k.a], [k.b, b]])), [[r.a, r.b]])
    .filter(([a, b]) => b - a >= (bars.some(k => k.b === a || k.a === b) ? EDGE : NEAR)).map(([a, b]) => ({ a, b, vol: r.vol * ((b - a) / (r.b - r.a)), recipe: null, why: '', manual: false, signal: true })));
  // the lamp on since a run that is listed by now, or that one's end not read yet: the going run began at that end
  return { bars: [...bars, ...extra].sort((x, y) => x.a - y.a), since: going ? bars.reduce((a, k) => (k.a <= a + NEAR && k.b > a ? k.b : a), going.a) : null };
}
// One line of a disinfector on a day → { bars, since }. name: its program; names: every program of the machine; first: the machine's
// first line, which takes a run whose program has another name now and those only the lamp shows (it does not say which program ran;
// what any of them has listed is not told twice). going: it cleans now, or that is not known (a kept copy of its status)
export function cleansOf({ records, signals, centre, id, day, name, names, first, going }) {
  const several = names.length > 1;
  const mine = (records || []).filter(r => { const n = String(r?.NM ?? '').trim(); return !several || n === name || (first && !names.includes(n)); });
  const listed = fillsOn(mine, null, day);
  if (several && !first) return { bars: listed, since: null };
  const lamp = withLamp(several ? fillsOn(records, null, day) : listed, lampRuns(signals, centre, id, day), going);
  return { bars: [...listed, ...lamp.bars.filter(b => b.signal)].sort((x, y) => x.a - y.a), since: several ? null : lamp.since };
}

// What each mixer mixes now, from the centre's status (irrigation_detail) → [{ mixer, recipe, to, state, left, on, fill: the day tank's }]; on: the
// mixer runs (else it is opening its valves). FarmNet keeps the filling of the day tank in a mixer's list all day, "Wait Run",
// also while a crop program waters through that mixer: that row is not a run (owner, 19 Dec 2026: "the day tank recipe looks
// running all the time"). A crop program's recipe is in the valves' list; it is said of a mixer only when one alone can be
// the one (mixer null: not known which)
const atRest = s => /^\s*$|^wait(ing)?\s*run$|queu|retry|interval|等待运行|排队|重试|间隔/i.test(String(s ?? '').trim());
const aRecipe = s => !/^(-+|none|)$/i.test(String(s ?? '').trim());
export function mixingNow(status) {
  const mixers = Array.isArray(status?.fertList) ? status.fertList : [];
  // a filling with no recipe is water alone
  const fills = mixers.flatMap(f => (f.runList || []).filter(x => (aRecipe(x?.FA) || aRecipe(x?.TK)) && !atRest(x.ST))
    .map(x => ({ mixer: f.id, recipe: aRecipe(x.FA) ? x.FA : WATER_NAME, to: x.TK || x.N || '', state: x.ST, left: x.TM || '', on: !!f.run, fill: true })));
  const free = mixers.filter(f => f.run && !fills.some(x => x.mixer === f.id));
  const crops = !free.length ? [] : (status?.valve?.runList || []).filter(x => aRecipe(x?.FA) && num(x.VID) !== -1 && !atRest(x.ST))
    .map(x => ({ mixer: free.length === 1 ? free[0].id : null, recipe: x.FA, to: x.VN || x.PN || '', state: x.ST, left: x.TM || '', on: true }));
  return [...fills, ...crops];
}
// What the controller runs or holds that FarmNet's own program list does not have (23 Dec 2026: EBB New, deleted on FarmNet, went on
// with its cycle and no page showed it) → [{ name, hand: a valve or program run by hand, open: watering now, valves, tm, state }],
// one a name (a run may open several valves: a row each). A program switched off is in the list too, so it is never one of these.
// programs null or empty: not read, or an answer FarmNet gave empty — nothing can be said
export function unlisted(runList, programs) {
  if (!Array.isArray(runList) || !Array.isArray(programs) || !programs.length) return [];
  const word = s => String(s ?? '').replace(/\s+/g, ' ').trim(), known = s => (/^-*$/.test(word(s)) ? '' : word(s));
  const listed = new Set(programs.map(p => word(p?.NM))), out = new Map();
  runList.forEach(x => {
    const name = known(x?.PN);
    if (!name || listed.has(name)) return;
    const o = out.get(name) || { name, hand: /manual|手动/i.test(known(x.MD) || name), open: false, valves: [], tm: null, state: word(x.ST) };
    const open = openValve(x);
    if (o.tm === null || (open && !o.open)) { o.tm = known(x.TM) || o.tm; o.state = word(x.ST); }
    o.open ||= open;
    if (known(x.VN) && !o.valves.includes(known(x.VN))) o.valves.push(known(x.VN));
    out.set(name, o);
  });
  return [...out.values()];
}
// the fillings a mixer holds for later
export const mixingLater = f => (f?.runList || []).filter(x => aRecipe(x?.FA) && atRest(x.ST));

// The water's temperature in the mixer (owner, 19 Dec 2026). FarmNet's status of a mixer has none; its EC probes measure one,
// listed among the signal sources as "Fismart-0 › EC1 Water Temp" for the mixer "Fismart-S": found by the name's first word, so
// only when the farm has one mixer (with two, whose probe it is would be a guess) → the sources' ids, the first probe first
export function mixerTempIds(sources, mixers) {
  const word = mixers?.length === 1 ? String(mixers[0]?.name ?? '').match(/^[a-z]{3,}/i)?.[0].toLowerCase() : null;
  return !word ? [] : (sources || []).filter(s => /water temp/i.test(s.label) && (s.path || []).some(p => p.toLowerCase().split(/[^a-z]+/).includes(word))).map(s => s.id);
}
// the first of their live values a water can have: a probe that is not there reads -96 or 65535 (Fismart-0's EC2)
export const waterTemp = (ids, real) => (ids || []).map(id => num((real || []).find(r => r?.id === id)?.value)).find(n => n !== null && n > -5 && n < 60) ?? null;

// The disinfector's two ways back to the day tank (owner, 12 and 19 Dec 2026): FarmNet's devices "Route A" (straight to the tank)
// and "Route B" (through the chiller). Farm view's chiller cell reads the same names
const ROUTE = /^route[\s_-]*([ab])$/i;
export const routeOf = name => (ROUTE.exec(String(name || '').trim())?.[1] || '').toUpperCase();
// → { A, B }: the signal source of each route's switch; null when the farm has none, or two (whose it is would be a guess)
export function routeIds(sources) {
  const of = k => (sources || []).filter(s => /^switch status$/i.test(s.label) && (s.path || []).some(p => routeOf(p) === k));
  const a = of('A'), b = of('B');
  return a.length === 1 && b.length === 1 ? { A: a[0].id, B: b[0].id } : null;
}
// what their live values say: { on: true through the chiller, false not, null not known; direct: the same of Route A; text }
export function chillerNow(ids, real) {
  const read = id => { const n = num((real || []).find(r => r?.id === id)?.value); return n === null || n < 0 || n > 100 ? null : n > 0; };
  const a = read(ids?.A), b = read(ids?.B);
  // direct: Route A, straight back to the day tank
  if (b === null) return { on: null, direct: a, text: 'no reading' };
  return { on: b, direct: a, text: a === null ? (b ? 'Route B' : 'Route B closed') : a && b ? 'Routes A and B both open: check on FarmNet' : b ? 'Route B' : a ? 'Route A' : 'Routes A and B closed' };
}

// the order the source water takes (owner, 19 Dec 2026): borehole → filtered → RO and rain; FarmNet lists them in its own order
const STEP = [/bore/i, /filter|clean/i, /\bRO\b|rain|osmos/i];
export const waterOrder = tanks => (tanks || []).map((t, i) => { const k = STEP.findIndex(r => r.test(t?.name || '')); return { t, i, k: k < 0 ? STEP.length : k }; })
  .sort((x, y) => x.k - y.k || x.i - y.i).map(x => x.t);

// Where water runs now, one answer for each arrow of the water path (owner, 19 Dec 2026): true it runs, false it does not,
// null FarmNet does not say (never drawn as running) → { ro: RO tank → mixer, tank: mixer → day tank, bays: mixer → valves,
// plants: day tank → valves, and their drain water → sump, clean: day tank → disinfector, back: disinfector → day tank (Route A),
// cool: disinfector → chiller → sump (Route B) }. The sump's way back is pumpNow's.
// Whose water an open valve takes is FarmNet's own word (the row's PI, "Day Tank" or the mixer's name), else the water source
// of its program (sidsOf(program's name) → its sources' numbers): no list of valve names to keep. A cycle program between two
// shots stays in the list with no valve (VID -1). route: chillerNow's answer. The chiller has no signal of its own: its water
// runs while the disinfector does and Route B is open
const some = list => (list.includes(true) ? true : list.includes(null) ? null : false);
const runs = x => (typeof x?.run === 'boolean' ? x.run : null);
export const openValve = x => num(x?.VID) !== -1 && !atRest(x?.ST) && !/paus|stop|暂停|停止/i.test(String(x?.ST ?? ''));
export function waterFlows(status, route, sidsOf = () => []) {
  const list = k => (Array.isArray(status?.[k]) ? status[k] : null);
  const mixers = list('fertList'), tanks = list('tankList') || [], disi = list('disiList');
  const days = tanks.filter(t => Number(t?.type) === DAY_TANK);
  const same = (x, name) => String(x?.name ?? '').trim().toLowerCase() === name;
  // an open valve's water: 'plants' (the day tank's), 'bays' (a mixer's), 'other' (another tank's), null not known
  const sourceOf = x => {
    const pi = String(x?.PI ?? '').trim().toLowerCase();
    if (aRecipe(pi)) {
      if ((mixers || []).some(m => same(m, pi))) return 'bays';
      if (days.some(t => same(t, pi)) || fromDayTank([{ SNM: pi }], [])) return 'plants';
      if (tanks.some(t => same(t, pi))) return 'other';
    }
    const kinds = new Set((sidsOf(String(x?.PN ?? '').trim()) || []).map(num).map(id =>
      ((mixers || []).some(m => num(m?.id) === id) ? 'bays' : days.some(t => num(t.id) === id) ? 'plants' : tanks.some(t => num(t?.id) === id) ? 'other' : null)));
    return kinds.size === 1 ? [...kinds][0] : null;
  };
  const rows = Array.isArray(status?.valve?.runList) ? status.valve.runList.filter(openValve).map(sourceOf) : null;
  const valves = k => (!rows ? null : rows.includes(k) ? true : rows.includes(null) ? null : false);
  const inlet = days.some(t => (t.dataList || []).some(d => d?.N === 'Inlet' && Number(d.V) === 100));
  const ro = mixers ? some(mixers.map(runs)) : null, clean = disi ? some(disi.map(runs)) : null;
  // a filling that runs, or the day tank's inlet open, while a mixer runs
  const filling = (mixers || []).some(f => f?.run === true && (f.runList || []).some(x => (aRecipe(x?.FA) || aRecipe(x?.TK)) && !atRest(x.ST)));
  const by = open => (clean === false || open === false ? false : clean && (open ?? null));
  return { ro, tank: ro && (filling || inlet), bays: valves('bays'), plants: valves('plants'), clean, back: by(route?.direct), cool: by(route?.on) };
}

// Does the sump pump into the day tank now (owner, 20 Dec 2026)? FarmNet has no signal of that pump: it is seen in the tank's
// level, which FarmNet keeps minute by minute. On FB1 (19 and 20 Dec 2026, 22 returns) the level gains 5 to 7 cm a minute for four
// to six minutes, all else moves it by 2 at most in two minutes. rows: source_history's [['2026-12-20 00:13', '239'], …]; now:
// 'YYYY-MM-DD HH:MM'; filling: the mixer fills the tank, or did a moment ago, so a rise says nothing → true, false, or null not known
const PUMP_RISE = 4;
export function pumpNow(rows, now, filling) {
  if (filling !== false) return null;
  const at = t => { const d = Date.parse(String(t ?? '').slice(0, 16).replace(' ', 'T') + ':00Z'); return Number.isNaN(d) ? null : d / 60000; };
  const end = at(now);
  const list = (Array.isArray(rows) ? rows : []).map(r => [at(r?.[0]), num(r?.[1])]).filter(([t, v]) => t !== null && v !== null && v >= 0 && v < 2000 && t <= end + 1).sort((x, y) => x[0] - y[0]);
  const last = list[list.length - 1];
  if (end === null || !last || end - last[0] > 4) return null;
  const before = list.filter(([t]) => last[0] - t >= 2 && last[0] - t <= 3).pop();
  return before ? last[1] - before[1] >= PUMP_RISE : null;
}

// The sump (owner, 19 Dec 2026): FarmNet has no tank of that name and no reading of its level yet. Its sensor is taken from the
// signal sources as soon as one is called sump and is in cm: the board's own signal first, then one of the irrigation centre's.
// Two of a kind: whose it is would be a guess, so none
export function sumpId(sources) {
  const all = (sources || []).filter(s => /^cm$/i.test(String(s?.unit ?? '').trim()) && [s.label, ...(s.path || [])].some(p => /\bsump\b/i.test(p)) && !(s.path || []).includes('Custom Measure'));
  const own = all.filter(s => /^2\//.test(s.id)), pick = own.length ? own : all;
  return pick.length === 1 ? pick[0].id : null;
}
// its level in cm, or null (no reading: below 0, or FarmNet's 65535)
export const sumpLevel = (id, real) => { const n = id ? num((real || []).find(r => r?.id === id)?.value) : null; return n !== null && n >= 0 && n < 2000 ? n : null; };

// The day tank's oxygen probe (owner, 20 Dec 2026). FarmNet lists its two probes among the signal sources as "[RS485] DO Sensor-10" and
// "DO Sensor-11" and does not say where they hang. The owner: one is in the day tank, the other at the NFT outlet. Which is which was read
// in 24 hours of both: 10 stays at the tank's 24–26 °C, 11 follows the greenhouse's air. A probe named after the day tank comes first,
// else the one known here for that farm; of two, none → { o2, temp: the sources' ids } or null
const DAY_TANK_PROBE = { FB1: /\bDO Sensor-10$/i };
export function tankProbeIds(sources, farmCode) {
  const of = (label, word) => (sources || []).filter(s => label.test(s.label) && word && (s.path || []).some(p => word.test(p)));
  const word = of(/^dissolved o2$/i, /day tank/i).length ? /day tank/i : DAY_TANK_PROBE[farmCode];
  const o2 = of(/^dissolved o2$/i, word), temp = of(/^water temp$/i, word);
  return o2.length === 1 ? { o2: o2[0].id, temp: temp.length === 1 ? temp[0].id : null } : null;
}
// what they read now: { o2: mg/L, temp: ℃ }, each null without a reading a water can have (no sensor: -100, 65535)
export function tankProbe(ids, real) {
  const n = num((real || []).find(r => r?.id === ids?.o2)?.value);
  return { o2: n !== null && n >= 0 && n <= 25 ? n : null, temp: ids?.temp ? waterTemp([ids.temp], real) : null };
}

// The day tank's air pump (owner, 21 Dec 2026): FarmNet's device "Air pump", its "Switch Status" among the signal sources.
// Farm view's air pump cell reads the same name. One alone, else none (whose it is would be a guess) → the source's id or null
export const AIR_PUMP = /^air[\s_-]*pump$/i;
export function airPumpId(sources) {
  const all = (sources || []).filter(s => /^switch status$/i.test(s.label) && (s.path || []).some(p => AIR_PUMP.test(String(p ?? '').trim())));
  return all.length === 1 ? all[0].id : null;
}
// what it reads now: true on, false off, null no reading (FarmNet's 65535, or below 0)
export function airPumpNow(id, real) {
  const n = id ? num((real || []).find(r => r?.id === id)?.value) : null;
  return n === null || n < 0 || n > 100 ? null : n > 0;
}

const nameOf = r => String(r?.NM ?? '').trim();
const cycleRecord = r => ['Cycle', '循环'].includes(String(r?.MD ?? '').trim());
const manualRecord = r => ['Manual', '手动'].includes(String(r?.MD ?? '').trim());
const dated = v => /^\d{4}-\d{2}-\d{2} /.test(String(v ?? ''));

// FarmNet lists a run under the day it STARTED: a night run of 19:30–06:10 is not among the next morning's records (seen
// 19 Dec 2026), so a day is asked with the days before it. A sun cycle's run may last longer than a day ("NFT new": 17 Dec
// 14:10 – 18 Dec 23:59).
export const DAYS_BEFORE = 7;

// the minutes of `day` a run covers, [from, to], or null when it does not touch it (no end: to now, given today; else to the
// end of the day)
export function spanOn(r, day, now = null) {
  if (!dated(r?.ST)) return null;
  const s = r.ST.slice(0, 10), e = dated(r.ET) ? r.ET.slice(0, 10) : null;
  if (s > day || (e && e < day)) return null;
  const a = s === day ? tod(r.ST) : 0, b = e === day ? tod(r.ET) : e === null && now !== null ? now : 1440;
  return a === null || b === null ? null : [a, Math.max(a, b)];
}

// a program's names (a run's record keeps the one it had when the run began), valves and mode on that day: as
// irrigation-schedule.js worked them out, else from the program as it is now
const namesOf = p => p.names || [nameOf(p)];
const valvesOf = (p, par) => p.valves || valveIdsOf(par);
const cycles = (p, par) => p.cycle ?? isCycle(par);

// the valves whose openings a day needs: those of every program that is on or in cycle mode (its run's record spans the time the
// program was on, not its shots) and of every one that ran: a run's record starts when the program is due, also when it
// then waits for another to finish (18 Dec 2026: Cucumber establishment's 12:30:02 run, its valve open from 12:31:06)
export function valvesToRead(programs, params, records, day, ons = []) {
  const ran = new Set(records.filter(r => spanOn(r, day)).map(nameOf));
  return [...new Set(programs.flatMap((p, i) => (ons[i] || cycles(p, params[i]) || namesOf(p).some(n => ran.has(n)) ? valvesOf(p, params[i]) : [])))];
}

// each valve's name, by number, from the programs' settings
export const valveNames = params => Object.fromEntries(params.flatMap(par => (Array.isArray(par?.SRC) ? par.SRC : []).flatMap(x => x?.VAL || [])).map(v => [Number(v?.ID), String(v?.NM ?? '').trim()]));

// A day's signals are asked in two halves (26 Dec 2026: Strawberry's shots of 1 min, half of them not drawn): of up to 12 h
// FarmNet gives every minute, of longer every second one, and a short shot falls between two. now: minutes, today; null: a past day
// → source_history's times. The half that is over is kept (shell.js ask), so a re-read of today asks for one half, as it always did
export function signalHalves(day, now = null) {
  const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
  const till = now === null ? 1439 : Math.min(1439, now);
  return [[0, Math.min(719, till)], ...(till >= 720 ? [[720, Math.max(721, till)]] : [])].map(([a, b]) => ({ startTime: `${day} ${hm(a)}`, endTime: `${day} ${hm(b)}` }));
}
// the halves' answers as one; null when one was not given (half a day's signal would tell a run's start wrong). 65535: no reading
export function joinSignals(halves) {
  if (!halves.length || halves.some(h => !Array.isArray(h?.dataList) || !Array.isArray(h?.idList))) return null;
  const idList = [...new Map(halves.flatMap(h => h.idList).map(x => [x?.id, x])).values()];
  return { ...halves[0], idList, dataList: halves.flatMap(h => {
    const at = idList.map(x => h.idList.findIndex(y => y?.id === x?.id) + 1);
    return h.dataList.map(r => [r[0], ...at.map(i => (i ? r[i] : '65535'))]);
  }) };
}

// A day's openings: FarmNet's valve log, and from its "Switch Status" signal (source_history, to the minute or two) those the log does
// not list — a cycle program's come in it only once its run closes (16 Dec 2026), and never when the run is lost: NFT's of 23 Dec 2026,
// 00:02 to 17:46, are in the signal alone (owner, 24 Dec: "looks as not irrigation on nft yesterday"). A past day's now is 1440. A signal within 3 min of a logged opening is that
// one. logs: { valve: records }; names: { valve: its name }; now: minutes → { valve: records }
export function withSignals(logs, signals, names, day, now) {
  const out = { ...logs }, rows = Array.isArray(signals?.dataList) ? signals.dataList : [];
  (Array.isArray(signals?.idList) ? signals.idList : []).forEach((src, i) => {
    const valve = num(/\/0\/(\d+)\/2$/.exec(String(src?.id ?? ''))?.[1]);
    if (valve === null || !logs[valve]) return;                     // a valve whose log was not given is said missing, not half told
    const logged = logs[valve].filter(o => String(o?.ST || '').startsWith(day) && !refused(o)).map(o => tod(o.ST));
    const add = (from, to) => { if (!logged.some(a => Math.abs(a - tod(from)) < 3)) out[valve] = [...out[valve], { ID: valve, NM: names[valve] || '', ST: from, RRT: Math.max(1, to - tod(from)) * 60, signal: true }]; };
    let from = null, before = false;                                // before: open since yesterday, a shot of that day
    rows.forEach(r => {
      const at = String(r?.[0] ?? ''), v = Number(r?.[i + 1]), on = v > 0;
      if (!at.startsWith(day) || v === 65535) return;               // 65535: no reading
      if (on && from === null) { from = at; before = tod(at) === 0; }
      else if (!on && from !== null) { if (!before) add(from, tod(at)); from = null; }
    });
    if (from !== null && !before) add(from, now);
  });
  return out;
}

// What each program watered on a day → [{ id (null: no program has this name now), name, manual, cycle, bars, others, runs, byHand, secs, volume }].
// bars: its own, { a, b: minutes, pieces: [[from, to]] a valve was open, secs, vol, valves: their names, on: their numbers, hand:
// started by hand, signal, kind: 'run' (a timer or manual run, by its valves' openings; by its record when none is listed) | 'shot' (a
// cycle program's) | 'on' (a cycle run none of whose shots FarmNet lists: only that it was on is known; not counted, not drawn) }.
// others: the water another row gave through this program's valves, the same bars with by: that row's name, null when FarmNet
// does not say whose it is (owner, 24 Dec 2026).
// programs: FarmNet's list now, or irrigation-schedule.js programsOn's; params: each one in full or null; valveRecs: { valve: its
// records (type 1) of that day }. Today only: now, in minutes; hands: { program number: [its Water now, minutes] } (FarmNet writes
// a Manual run only once it is over); open: the valves open now, [{ name: the program's, valve: its name, hand }].
// A valve record names no program. An opening inside a run is that run's: a valve started by hand at that moment; a program that
// has this valve, a timer or manual run before a cycle's; a run whose name no program has now. One that no run covers goes to the
// program FarmNet says has the valve open now, else to a cycle program of that valve that was on then, else to nobody.
export function dayOfRecords({ programs, params, valveRecs, records, day, ons = [], now = null, hands = {}, open = [] }) {
  const spans = opens => {                                       // valves open together count once
    const out = [];
    [...opens].sort((p, q) => p.a - q.a).forEach(({ a, b }) => { const last = out[out.length - 1]; if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]); });
    return out;
  };
  const measure = opens => { const pieces = spans(opens); return { pieces, a: pieces[0][0], b: pieces[pieces.length - 1][1], secs: Math.round(pieces.reduce((n, [a, b]) => n + (b - a) * 60, 0) * 1000) / 1000,
    valves: [...new Set(opens.map(o => o.vn).filter(Boolean))], on: [...new Set(opens.map(o => o.valve))] }; };
  const blank = x => ({ id: null, names: [x.name], ranAs: new Set(), manual: false, on: false, valves: [], cycle: false, bars: [], volume: 0, from: 0, to: 1440, since: null, until: null, ...x });
  const rows = programs.map((p, i) => blank({ id: p.ID, name: nameOf(p), names: namesOf(p), on: !!ons[i], valves: valvesOf(p, params[i]), cycle: cycles(p, params[i]),
    from: p.from ?? 0, to: p.to ?? 1440, since: p.since ?? null, until: p.until ?? null }));
  // the row a name belongs to: the program that had it at the end of that day, else one that had it before; of two (deleted and
  // made again that day), the one that was there at that minute
  const rowFor = (name, at, x) => {
    const all = [...rows.filter(r => r.name === name), ...rows.filter(r => r.name !== name && r.names.includes(name))];
    let row = all.find(r => at >= r.from - 1 && at <= r.to + 1) || all[0];
    if (!row) { row = blank({ name, ...x }); rows.push(row); }
    return row;
  };
  // (a run switched off by hand also says "Disable", and a valve with no meter 0.00 m³ — EBB New's 07:03–18:20 of 18 Dec:
  // refused only when it ended as it began)
  const atOnce = r => refused(r) && String(r.ST) === String(r.ET);
  const runs = records.filter(r => !atOnce(r)).map(r => ({ r, name: nameOf(r), cyc: cycleRecord(r), hand: manualRecord(r), span: spanOn(r, day, now), vol: Number.parseFloat(r.VLM) || 0, shots: 0, opens: [] })).filter(x => x.span);
  runs.forEach(x => {
    x.row = rowFor(x.name, x.span[0], { manual: x.hand, cycle: x.cyc });
    // a run's water counts on the day it started, as FarmNet files it; a cycle's of several days is no one day's
    if (!x.r.ST.startsWith(day) || (x.cyc && dated(x.r.ET) && !x.r.ET.startsWith(day))) x.vol = 0;
    x.row.volume += x.vol;
    if (x.name !== x.row.name) x.row.ranAs.add(x.name);
  });
  // a run no program has the name of: its valves are not known, so an opening that outlasts it is another program's
  const within = (x, end) => x.span[1] >= 1440 || end <= x.span[1] + 0.2;
  const stray = [];
  Object.entries(valveRecs || {}).forEach(([d, list]) => {
    const valve = Number(d);
    (list || []).filter(o => (o?.ID === undefined || o?.ID === null || Number(o.ID) === valve) && String(o?.ST || '').startsWith(day) && !refused(o)).forEach(o => {
      const a = tod(o.ST), secs = num(o.RRT) ?? num(o.SRT) ?? 0, end = a + secs / 60, vn = String(o.NM ?? '').trim();
      if (a === null) return;
      const by = runs.filter(x => a >= x.span[0] - 0.1 && a <= x.span[1]);
      const own = by.filter(x => x.row.id !== null && x.row.valves.includes(valve)), gone = by.filter(x => x.row.id === null);
      // (two timer runs of one valve overlap when the second waits for the first: the one the opening ends in)
      const listed = rows.find(y => y.id !== null && y.cycle && y.on && y.valves.includes(valve) && a >= (y.since ?? 0) - 1 && a <= (y.until ?? 1440) + 1);
      const x = gone.find(y => y.hand && Math.abs(a - y.span[0]) < 0.5 && within(y, end)) || own.find(y => !y.cyc && within(y, end)) || own.find(y => !y.cyc) || own.find(y => y.cyc)
        || gone.find(y => !y.cyc && within(y, end))
        || (o.signal && listed ? null : gone.find(y => y.cyc));                  // an opening of a lost run: the listed program's, not a deleted one's of other valves
      if (x && !x.cyc) { x.opens.push({ a, b: Math.min(1440, end), valve, vn }); return; }   // drawn as that run, below
      const live = now !== null && end >= now - 2 ? open.find(y => y.valve === vn) : null;
      const row = live ? rowFor(live.name, a, { manual: live.hand }) : x ? x.row : listed;
      if (x) x.shots++;
      const bars = row ? row.bars : stray;
      const same = bars.find(y => y.kind === 'shot' && Math.abs(y.a - a) < 10 / 60);   // several valves opened together: one shot
      const o1 = { a, b: end, valve, vn };
      if (same) { same.opens.push(o1); Object.assign(same, measure(same.opens)); }
      else bars.push({ kind: 'shot', vol: 0, hand: !!live?.hand, signal: !!o.signal, opens: [o1], ...measure([o1]) });
    });
  });
  runs.filter(x => !x.cyc).forEach(({ row, vol, hand, span, opens: list }) => {
    const opens = list.filter(o => o.b > o.a);
    row.bars.push({ kind: 'run', vol, hand, signal: false, opens, ...(opens.length ? measure(opens) : { ...measure([{ a: span[0], b: span[1] }]), on: row.valves }) });
  });
  runs.filter(x => x.cyc && !x.shots).forEach(x =>
    x.row.bars.push({ kind: 'on', a: x.span[0], b: x.span[1], pieces: [], opens: [], secs: 0, vol: x.vol, valves: [], on: [], hand: false }));
  // a Water now with no Manual run yet: the shot nearest to it, within 3 min
  rows.forEach(row => (hands[row.id] || []).filter(t => !row.bars.some(b => b.hand && t >= b.a - 2 && t <= b.b)).forEach(t => {
    const x = row.bars.filter(b => b.kind !== 'on' && !b.hand && b.a >= t - 1 && b.a <= t + 3).sort((p, q) => Math.abs(p.a - t) - Math.abs(q.a - t))[0];
    if (x) x.hand = true;
  }));
  const water = row => row.bars.filter(b => b.kind !== 'on').sort((x, y) => x.a - y.a);
  return rows.map(row => {
    const own = water(row);
    // of a run through several valves, only what went through this program's
    const through = (bars, by) => bars.filter(b => b.on.some(v => row.valves.includes(v))).map(b => {
      const opens = b.opens.filter(o => row.valves.includes(o.valve));
      return opens.length && opens.length < b.opens.length ? { ...b, opens, ...measure(opens), vol: 0, by } : { ...b, by };
    });
    return { id: row.id, name: row.name, ranAs: [...row.ranAs], manual: row.manual, cycle: row.cycle, volume: row.volume, bars: row.bars.sort((x, y) => x.a - y.a),
      others: [...rows.filter(y => y !== row).flatMap(y => through(water(y), y.name)), ...through(stray, null)],
      runs: own.length, byHand: own.filter(b => b.hand).length, secs: own.reduce((n, b) => n + b.secs, 0) };
  });
}
