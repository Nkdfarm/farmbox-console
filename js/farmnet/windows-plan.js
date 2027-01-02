// FarmNet › Windows: the arithmetic of the page, without the screen (docs/plan-irrigation-windows-2026-11-21.md).
// No import: node loads it too. Everything here is computed when the page opens or a field changes — no loop, no timer,
// nothing scheduled (owner, 21 Nov 2026: "use the FarmNet logic without adding additional loop on Naked Heart").
//
// A card's plan (what the person sets; every value ends in a FarmNet program field):
//   kind     'vines' | 'nft' | 'ebb'                 (fills the preset)
//   anchor   min after (+) or before (−) sunset       EN as DIY: off gapOf(plan) before it, on at it (the window is a plain full day)
//   p1, p3   min after/before sunrise and sunset      CST as DIY, periods tp 1 / 0 (12:00 fixed) / 2
//   periods  [{ off: min | null (OFF), ramp: min, auto: { signal, target, range }, weather: { signal, setpoint, range } }] × 3
//   valves   [{ sid, id, name, stm }]                 each valve's run time (STM, s)
//   mint, maxt (min) · cmd 0 wait / 1 together · days { mode, every, weekdays } · rsif (always true when saved)

export const DAY = 86400, NOON = 43200;
export const OFF_MAX_MIN = 1000;                  // CST holds 0–60000 s; past 1000 min (or OFF) the period is switched off (EN)
export const RUN_MAX = 4 * 3600;                  // Naked Heart's cap on a valve's run (as program_set)

// ── THE ONE PLACE for how FarmNet stores a period's start (st) ───────────────────────────────────────────────────────
// Read on FB1 (program 29, SR 10, 21 Nov 2026): tp 0 st = seconds after the farm's midnight (28800 = 08:00); riseT and
// setT are seconds after midnight too. NOT YET SEEN: a period of tp 1 (sunrise) or tp 2 (sunset). Assumed here: its st is
// the offset in signed seconds from the sun event (+ after, − before). The API document says only "relative to sunrise /
// sunset" and gives no bounds, so Naked Heart keeps offsets within ± 6 h (the function checks the same bound,
// fnlink.ts DIY_OFFSET_MAX). After a Save the page shows what diy_get reads back, to confirm this on the trial copy;
// if FarmNet stores it otherwise, only stOf / offsetOf change.
export const OFFSET_MAX = 6 * 3600;
// What FarmNet's DIY does (trial copy, owner's screens, 21 Nov 2026): a period's START follows the sun (tp 1 / 2 ± st), but
// the value it holds is fixed — a start time made DIY "at sunset − 30" holds 19:00:00 every day, only the moment the
// period begins moves. So a window's start or end can never follow the sun; on/off (EN) and the interval (CST) per period
// can, and FarmNet moves their switch-overs itself every day. Owner, same day: everything runs in FarmNet's own control
// loops, nothing to re-Save. So: TM[0] is one plain full day (WINDOW), never DIY (its end's diy/add also hangs FarmNet);
// where irrigation runs or stops is on/off per period; the first cycle is FarmNet switching the program on at the anchor
// (off gapOf(plan) before, on at it — whether FarmNet starts a cycle at that moment, with "irrigate at the start", is to be
// seen on the trial copy).
export const WINDOW = [0, 86340];                 // 00:00 → 23:59
export const ANCHOR_GAP = 5 * 60;
// the off before the switch-on is never shorter than one whole run (its valves together: the longest; one after another:
// all of them) and a minute, so a run started before it ends before it (verifier, 21 Nov 2026), in whole minutes
export function gapOf(plan) {
  const runs = (plan.valves || []).map(v => num(plan.on) ?? num(v.stm) ?? 0);
  const run = runs.length ? (plan.cmd === 1 ? Math.max(...runs) : runs.reduce((a, b) => a + b, 0)) : 0;
  return Math.max(ANCHOR_GAP, Math.ceil((run + 60) / 60) * 60);
}
export const stOf = (tp, seconds) => (tp === 0 ? ((Math.round(seconds) % DAY) + DAY) % DAY : Math.round(seconds));
export const offsetOf = (tp, st) => Number(st) || 0;            // tp 1/2: the signed offset in seconds; tp 0: the clock
// The period's transition time (itm) is taken as seconds, like st (0 on FB1: not yet seen otherwise)
export const ITM_UNIT = 1;
// Is CST the pause after a run, or start to start? Not known yet (the trial copy says): false = the pause after the run,
// so a period's "off" is CST's value as it is. If it proves start-to-start, set true: CST = off + on.
export const CST_START_TO_START = false;

export const num = v => { const n = Number(v); return v !== null && v !== undefined && v !== '' && Number.isFinite(n) ? n : null; };
const diyV = x => (x && typeof x === 'object' && 'V' in x ? x.V : x);
export const clock = s => {
  const n = num(s); if (n === null) return '—';
  const m = Math.round((((n % DAY) + DAY) % DAY) / 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
export const signed = m => (m > 0 ? `+ ${m}` : m < 0 ? `− ${-m}` : '+ 0');

// FarmNet answers diy_get as { SR, diy: { param, time, influe, riseT, setT, cal }, id, proId, type } (trial, 21 Nov 2026):
// the DIY itself is its .diy; a DIY already unwrapped passes through
export const diyOf = x => (x && typeof x === 'object' && !('param' in x) && x.diy && typeof x.diy === 'object' ? x.diy : x);
// a DIY as diy_get answers it: linked when its param carries the id of a DIY (param.id ≥ 0); not linked: param.id −1, time []
export const linked = d => !!d && typeof d === 'object' && num(d?.param?.id) !== null && num(d.param.id) >= 0;
export function sunOf(...diys) {
  for (const d of diys) {
    const r = num(d?.riseT), s = num(d?.setT);
    if (r !== null && s !== null && r > 0 && s > r && s < DAY) return { rise: r, set: s };
  }
  return null;
}

// the SR numbers of the parameters a window uses, from the program in full (FarmNet's own numbering), else FB1's
export function srsOf(par) {
  const sr = (p, d) => num(p?.SR) ?? d;
  const t0 = Array.isArray(par?.TM) ? par.TM[0] : null;
  return { en: sr(par?.EN, 1), cst: sr(par?.CST, 3), st: sr(t0?.ST, 10), et: sr(t0?.ET, 20) };
}

// ── what FarmNet runs today, as a plan (so the first Save changes the timing pattern, not the water given) ───────────
export const kindOf = name => /nft/i.test(name || '') ? 'nft' : /ebb|flood|e&f/i.test(name || '') ? 'ebb' : 'vines';
export function valvesOf(par) {
  return (Array.isArray(par?.SRC) ? par.SRC : []).flatMap(s => (Array.isArray(s?.VAL) ? s.VAL : [])
    .map(v => ({ sid: Number(s.SID), id: Number(v.ID), name: String(v.NM ?? v.ID), stm: num(diyV(v.STM)) ?? 0 })));
}
// a program's water sources as FarmNet holds them: each with its recipe (FID, −1 none; ff: it takes one) and valves
export function sourcesOf(par) {
  return (Array.isArray(par?.SRC) ? par.SRC : []).map(s => ({ sid: Number(s.SID), name: String(s.SNM ?? `Water source ${s.SID}`), ff: s.FF !== false,
    fid: Number(s.FID ?? -1), valves: (Array.isArray(s.VAL) ? s.VAL : []).map(v => ({ id: Number(v.ID), name: String(v.NM ?? v.ID), stm: num(diyV(v.STM)) ?? 0 })) }));
}
// a sun-cycle program (the new format, Save below): cycle mode, the interval DIY, start 1 the whole day (00:00 → 23:59)
export function isSunCycle(par) {
  const t0 = Array.isArray(par?.TM) ? par.TM[0] : null;
  return Number(par?.SMD) === 1 && par?.CST?.DEN === true && !!t0 && t0.USE === true
    && num(diyV(t0.ST)) === WINDOW[0] && num(diyV(t0.ET)) === WINDOW[1];
}
const PERIOD_OF_TP = { 1: 0, 0: 1, 2: 2 };
const blankPeriod = () => ({ off: null, ramp: 0, auto: { signal: '', target: null, range: 20 }, weather: { signal: '', setpoint: null, range: 20 } });

export function planFromFarmnet(prog, par, diy = {}) {
  const valves = valvesOf(par);
  const on = Math.max(0, ...valves.map(v => v.stm));
  const plan = {
    kind: kindOf(prog?.NM ?? par?.NM), anchor: 0, p1: 0, p3: 0,
    periods: [blankPeriod(), blankPeriod(), blankPeriod()],
    valves, mint: Math.round((num(diyV(par?.MINT)) ?? 0) / 60), maxt: Math.round((num(diyV(par?.MAXT)) ?? 0) / 60),
    cmd: Number(par?.CMD) === 0 ? 0 : 1,
    days: { mode: Number(par?.DT?.DMD) || 0, every: Number(par?.DT?.DID) || 1, weekdays: Number(par?.DT?.DWD) || 127 },
    once: par?.RSIF !== false,   // "Irrig. Once at Start Time": how each start begins (chainOf); not given (a copy of a past day): on
    from: 'farmnet',
  };
  // the off of each period: CST's own periods when it is DIY, else its one value, else (a timer) the mean gap of its starts
  let staticOff = null;
  const cst = num(diyV(par?.CST));
  if (Number(par?.SMD) === 1 && cst !== null && cst > 0) staticOff = cst;
  else {
    const n = (Array.isArray(par?.TM) ? par.TM : []).filter(x => x?.USE === true).length;
    if (n > 0) { staticOff = Math.max(60, Math.round(DAY / n - on)); plan.estimated = n; }
  }
  const toMin = s => (CST_START_TO_START ? s - on : s) / 60;   // to the second: what FarmNet holds is shown and sent back as it is
  plan.periods.forEach(p => { p.off = staticOff === null ? null : toMin(staticOff); });
  if (linked(diy.cst) && Array.isArray(diy.cst.time)) {
    diy.cst.time.forEach((t, i) => {
      const k = PERIOD_OF_TP[Number(t?.tp)]; if (k === undefined) return;
      const bv = num(t.bv); if (bv !== null) plan.periods[k].off = toMin(bv);
      plan.periods[k].ramp = Math.round((num(t.itm) ?? 0) * ITM_UNIT / 60);
      if (Number(t.tp) === 1) plan.p1 = Math.round(offsetOf(1, t.st) / 60);
      if (Number(t.tp) === 2) plan.p3 = Math.round(offsetOf(2, t.st) / 60);
      (Array.isArray(diy.cst.influe) ? diy.cst.influe : []).forEach(f => {
        if (!Array.isArray(f?.en) || f.en[i] !== true) return;
        const slot = diy.isDrain?.(f.pId) ? 'auto' : diy.isWeather?.(f.pId) ? 'weather' : null;
        if (!slot) return;
        const base = bv || 1, half = Math.max(Math.abs(num(f.iMin?.[i]) ?? 0), Math.abs(num(f.iMax?.[i]) ?? 0));
        plan.periods[k][slot] = slot === 'auto'
          ? { signal: String(f.pId), target: num(f.iS?.[i]), range: Math.round((half / base) * 100) }
          : { signal: String(f.pId), setpoint: num(f.iS?.[i]), range: Math.round((half / base) * 100) };
      });
    });
  }
  // a period FarmNet switches off (EN as DIY, not on in it) — only when on/off is on somewhere: a program switched off holds
  // 0 in every period, which says nothing about its periods (owner's test11, 21 Nov 2026: every period read as none)
  const enNow = enNowOf(par, diy.en);
  if (enNow.some(Boolean)) plan.periods.forEach((p, k) => { if (!enNow[k]) p.off = null; });
  plan.periods.forEach(p => { if (p.off !== null && p.off >= OFF_MAX_MIN) p.off = null; });   // 60000 s = 1000 min: Save's "no irrigation"
  // the owner's cycle (21 Nov 2026): the cycle restarts every day at sunset — the first irrigation at the night period's
  // start (sunset ± its shift), for every system; one on time for all periods (every valve the same)
  // the first irrigation: at sunset (the night start) or at sunrise (the morning start) — owner, 21 Nov 2026: one window
  // for NFT and vines, an easy switch. Read back from Save's switch-on (the gap: a 4th+ EN period holding 0, of tp 2 or 1)
  const gapP = linked(diy.en) && Array.isArray(diy.en.time) ? diy.en.time.slice(3).find(x => num(x?.bv) === 0) : null;
  void gapP; plan.anchorAt = 'sunset';   // (no first-irrigation choice since 21 Nov 2026)
  plan.anchor = plan.p3;
  plan.sources = sourcesOf(par);
  plan.on = valves.length ? Math.max(...valves.map(v => v.stm)) : null;
  plan.onDiffers = new Set(valves.map(v => v.stm)).size > 1;
  plan.name = String(prog?.NM ?? par?.NM ?? '');
  // the program's on/off as FarmNet holds it, per period: Save keeps it (verifier, 21 Nov 2026: Save never switches a
  // program on); only the card's own "Switch the program on" (off by default) may
  plan.enNow = enNow;
  plan.enLinked = linked(diy.en);
  plan.switchOn = false;
  plan.drop = [];          // influences the person dropped (kept ones that no longer fit the periods)
  return plan;
}

// is each of P1 / P2 / P3 switched on now? EN not DIY: its one value. EN DIY: all on or all off when its periods agree;
// otherwise the period of the same type (1 / 0 / 2), and a period with no match counts as off (never on by a guess)
export function enNowOf(par, en) {
  if (!linked(en) || !Array.isArray(en.time) || !en.time.length) { const v = num(diyV(par?.EN)); return [0, 1, 2].map(() => v !== null && v !== 0); }
  const three = en.time.slice(0, 3);   // P1, P2, P3 (Save's switch-on pair follows them)
  const vals = three.map(t => num(t?.bv));
  if (vals.every(v => v !== null && v !== 0)) return [true, true, true];
  if (vals.every(v => v === 0 || v === null)) return [false, false, false];
  const out = [false, false, false];
  three.forEach(t => { const k = PERIOD_OF_TP[Number(t?.tp)]; if (k !== undefined) out[k] = num(t.bv) !== 0 && num(t.bv) !== null; });
  return out;
}
// is a program on? One rule for the Irrigation page's clock row and ✕ and for Farm view's irrigation boxes (heart-test
// 18 Dec 2026; Farm view since 18 Dec 2026, it went by FarmNet's next start, which a sun-cycle program has none of): a
// sun cycle by its on/off periods when they are DIY, else by its one EN; only a sun cycle whose periods could not be read
// counts as "on" (unknown, never deleted by a guess). sun: { en, e } as diy_get answered the program's EN (srsOf(par).en)
export const programOn = (par, sun) => {
  if (!par) return true;
  if (isSunCycle(par)) {
    if (!sun || sun.e) return true;
    return linked(sun.en) ? enNowOf(par, sun.en).some(Boolean) : Number(diyV(par.EN)) !== 0;
  }
  return Number(diyV(par.EN)) !== 0;
};
export const isOnNow = plan => (plan.enNow || []).some(Boolean);

// ── the cycle of a period, from the start of one irrigation to the start of the next, in seconds (owner, 25 Dec 2026) ──
// FarmNet holds the pause from an irrigation's end (CST); the panel shows and takes the cycle, so the pause is the cycle less
// the on time. null: no irrigation in that period.
const onOf = plan => num(plan.on) ?? 0;
export const cycleOf = (plan, k) => (plan.periods[k].off === null ? null : Math.round(plan.periods[k].off * 60 + onOf(plan)));
export const setCycle = (plan, k, seconds) => { plan.periods[k].off = seconds === null ? null : (seconds - onOf(plan)) / 60; };
// a longer or shorter watering keeps every cycle: the pause takes the difference
export function setOn(plan, on) {
  const cycles = plan.periods.map((_, k) => cycleOf(plan, k));
  plan.on = on;
  cycles.forEach((c, k) => setCycle(plan, k, c));
}
// 7440 → "2 h 04"; 2400 → "40 min"; 2256 → "37 min 36 s"
export const span = s => {
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = Math.round(s % 60);
  return `${h ? `${h} h${m || x ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`}${x ? `${h ? ' min' : ''} ${x} s` : ''}`;
};

// ── presets (owner's brief, 21 Nov 2026) ─────────────────────────────────────────────────────────────────────────────
// vines 45 / 25 / OFF, P1 sunrise + 60, P3 sunset − 150; NFT as now (1800 s) every period; ebb & flow 3600 s every period.
// The valves' run times and everything else stay as the card holds them.
export const PRESETS = {
  // owner, 21 Nov 2026: for vines the day starts at P1 — the first cycle (TM[0].ST) at the P1 start, not at sunset; NFT
  // and ebb & flow run all night and keep the sunset anchor
  vines: { label: 'Vines (drip)', offs: [45, 25, null], p1: 60, p3: -150, anchorAt: 'sunset' },
  nft: { label: 'NFT', offs: [30, 30, 30], p1: 0, p3: 0, anchorAt: 'sunset' },
  ebb: { label: 'Ebb & flow', offs: [60, 60, 60], p1: 0, p3: 0, anchorAt: 'sunset' },
};
export function applyPreset(plan, kind) {
  const p = PRESETS[kind]; if (!p) return plan;
  const out = structuredClone(plan);
  out.kind = kind; out.p1 = p.p1; out.p3 = p.p3; out.anchorAt = p.anchorAt;
  out.anchor = p.p3;   // the first irrigation at the night period's start (sunset ± its shift)
  out.periods.forEach((x, i) => { x.off = p.offs[i]; });
  return out;
}

// ── the day the plan makes, from today's sunrise and sunset ──────────────────────────────────────────────────────────
// P1 sunrise ± p1 → 12:00, P2 12:00 → sunset ± p3, P3 → the next P1. Clock times in seconds after midnight.
export function dayOf(plan, sun) {
  if (!sun) return null;
  const starts = [sun.rise + plan.p1 * 60, NOON, sun.set + plan.p3 * 60];
  const on = num(plan.on) ?? Math.max(0, ...plan.valves.map(v => num(v.stm) ?? 0));
  const periods = starts.map((s, i) => {
    const next = i === 2 ? starts[0] + DAY : starts[i + 1];
    const len = next - s;
    const p = plan.periods[i];
    const cycle = p.off === null ? null : Math.round(CST_START_TO_START ? Math.max(p.off * 60, on) : p.off * 60 + on);
    const runs = cycle && len > 0 ? Math.floor(len / cycle) : 0;
    return { start: ((s % DAY) + DAY) % DAY, end: ((next % DAY) + DAY) % DAY, len, runs };
  });
  const order = periods.every((p, i) => i === 0 || p.len > 0) && periods[0].len > 0;
  const a = plan.anchorAt === 'p1' ? sun.rise + plan.p1 * 60 : sun.set + plan.anchor * 60;
  return { anchor: ((a % DAY) + DAY) % DAY, periods, runs: periods.reduce((a, p) => a + p.runs, 0), order, on };
}

// → { starts: [{ at: seconds after midnight, k: its period }], perPeriod, on }: the day these settings make, counted from
// midnight, as FarmNet does (chainOf; owner, 21 Nov 2026: a day like today, the program running since midnight). It never looks at what ran: the clock
// draws this day and, over it, the real shots (owner, 24 Dec 2026).
export function simulate(plan, sun) {
  const d = dayOf(plan, sun); if (!d) return null;
  const on = num(plan.on) ?? d.on, starts = [], perPeriod = [0, 0, 0];
  if (!on || on <= 0) return { starts, perPeriod, on: 0 };
  const { kOf, nextAfter } = chainOf(plan, d);
  for (let t = nextAfter(0, true), g = 0; t !== null && t < DAY && g < 2000; t = nextAfter(t + on), g++) {
    const k = kOf(t);
    starts.push({ at: t, k }); perPeriod[k]++;
  }
  return { starts, perPeriod, on };
}
// FarmNet's own time between two steps (a pause that ended and the shot, a shot that ended and the next in the queue): 4 to 10 s
// on FB1's valves, 25 to 27 Dec 2026. Small, but it adds up: NFT's 48 shots drift by 5 min a day
export const LAG = 6;
// how FarmNet chains the shots of a day → { kOf: the period of a second of the day, nextBound: the next period start,
// nextAfter: the first shot after one that ended }
export function chainOf(plan, d) {
  const kOf = s => periodAt(d, ((s % DAY) + DAY) % DAY);
  const nextBound = s => {   // the next period start after s
    let best = null;
    for (const q of d.periods) { let x = q.start; while (x - DAY > s) x -= DAY; while (x <= s) x += DAY; if (best === null || x < best) best = x; }
    return best;
  };
  // FarmNet counts the pause from a shot's end with the interval of the period it is in NOW: at a period change the
  // countdown is the new period's interval from that same end (16 Dec 2026, EBB New: a 06:33 shot, P1 359 min, P2 999 min;
  // no 12:42 shot — at 13:40 FarmNet's countdown said 23:22, the 06:43 end + 999 min). So the next shot is the first
  // moment, period by period from the end, at which the period's interval has passed since the end (at a period's start
  // when it passed already); a period set to no irrigation is skipped, and the one after it begins with a shot whatever the pause:
  // the program is switched on again there ("Irrig. Once at Start Time"; Strawberry, 27 Dec 2026: watered at 06:01, again at 07:16).
  // A start is midnight, a restart of FarmNet, or that switch-on: the count never goes on from the shot before it. With the tick
  // (plan.once) it begins with a shot; without it, with one whole pause. FB1, 2 Jan 2027: EBB 1B's pause at night is 350 min and its
  // first shot came at 05:51 on 30 Dec, after a last one at 22:00, and on 31 Dec, after one at 23:51; with the tick on, 24 to 28 Dec, at 00:10
  const once = plan.once !== false;
  // waited: a start at `from`
  const nextAfter = (end, waited = false, from = end) => {
    let at0 = waited && once;
    if (waited && !once) end = from;
    for (let g = 0; g < 8; g++) {
      const off = plan.periods[kOf(from)]?.off, bound = nextBound(from);
      if (off !== null && off !== undefined) {
        const c = at0 ? from : Math.max(from, end + Math.max(60, Math.round(off * 60)) + LAG);
        if (c < bound) return c;
      } else if (once) at0 = true;
      else end = bound;
      from = bound;
    }
    return null;
  };
  return { kOf, nextBound, nextAfter };
}
// the pause of each period as FarmNet holds it, in seconds, whatever its on/off
export function pausesOf(cst) {
  const out = [null, null, null];
  (Array.isArray(cst?.time) ? cst.time : []).forEach(t => { const k = PERIOD_OF_TP[Number(t?.tp)]; if (k !== undefined) out[k] = num(t.bv); });
  return out;
}
// When the next shot really comes, from FarmNet's countdown: that one counts with the pause of the period it is in now, so it is
// right only until the period ends; from there the next period's pause counts, from the same last shot (25 Dec 2026: Tomato said
// 12:28, with the afternoon's shorter pause from 12:00 it is 12:09). The day begins again at midnight. now, says: seconds after
// today's midnight, says what the countdown gives; raw: the pauses FarmNet holds, in seconds, a period with no irrigation too
// → seconds after today's midnight (past a day: tomorrow), or null
export function nextShot(plan, sun, raw, now, says) {
  const d = dayOf(plan, sun); if (!d) return says;
  const { kOf, nextBound, nextAfter } = chainOf(plan, d), k = kOf(now), bound = nextBound(now);
  if (plan.periods[k].off !== null && says < Math.min(bound, DAY)) return says;
  if (!(raw?.[k] > 0)) return says;
  const at = bound < DAY ? nextAfter(says - raw[k], plan.periods[k].off === null, bound) : null;
  if (at !== null && at < DAY) return at;
  const first = plan.days?.mode ? null : simulate(plan, sun).starts[0];   // not every day: which day is next is not worked out here
  return first ? first.at + DAY : null;
}
// the median of the measured volume of a program's runs (irrigation_records type 0, VLM m³), in litres; 0 = no flow reading
export function medianVolume(records, name) {
  const v = (records || []).filter(r => String(r?.NM ?? '').trim() === String(name ?? '').trim()).map(r => num(r.VLM)).filter(x => x !== null).sort((a, b) => a - b);
  if (!v.length) return { runs: 0, litres: null };
  const m = v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  return { runs: v.length, litres: Math.round(m * 1000) };
}

// what the person should know but may still send: the first cycle at the anchor falls in a period that is OFF
export function warningsOf(plan, sun, sim = simulate(plan, sun)) {
  const d = dayOf(plan, sun); if (!d) return [];
  // (no anchor since 21 Nov 2026: the cycle starts when the program is switched on)
  // a shot that starts before a period with no irrigation and runs into it (owner, 17 Dec 2026: EBB New's 2 afternoon
  // cycles gave 328 min off and an 18:19–18:29 shot, P3 from 18:20; FarmNet closed the program's run at 18:20 that day)
  return cutShots(plan, sun, sim).map(x => `The ${clock(x.at)} irrigation runs ${Math.ceil(x.over / 60)} min into the ${PERIOD_NAME[x.into]} (no irrigation): FarmNet stops the program there, so it may be cut short. A shorter cycle ends it in time.`);
}
export const PERIOD_NAME = ['morning', 'afternoon', 'night'];
// a cycle longer than its period: at most one irrigation there, and none on a day when the one before was not long enough ago
export function longCycles(plan, sun, sim = simulate(plan, sun)) {
  const d = dayOf(plan, sun); if (!d) return [];
  return plan.periods.flatMap((_, k) => { const c = cycleOf(plan, k), len = d.periods[k].len;
    return c !== null && len > 0 && c > len ? [`Every ${span(c)} is longer than the ${PERIOD_NAME[k]} (${span(Math.round(len / 60) * 60)}): ${sim.perPeriod[k] ? 'it waters once at most' : 'it does not water at all on a day like today'}.`] : []; });
}
// With a night, the first morning irrigation does not come with the morning's start: FarmNet counts the pause from the last shot's
// end (owner, 25 Dec 2026: "usually the first shot in the morning is sync with the period start"). Said when it is more than 5 min
// late, with the night cycle that lines it up: in quarters of an hour, the nearest shorter one, else the nearest longer. → [] or [words]
// sim: the day with the other programs, for the time that is said (a wait for its turn is not the night cycle's doing)
export function morningLate(plan, sun, sim = null) {
  const d = dayOf(plan, sun), night = cycleOf(plan, 2); if (!d || night === null || cycleOf(plan, 0) === null) return [];
  const start = d.periods[0].start, first = p => simulate(p, sun).starts.find(s => s.k === 0)?.at ?? null, at = first(plan);
  if (at !== null && at - start <= 300) return [];
  const fits = [], said = sim?.starts.find(s => s.k === 0)?.at ?? at;
  for (let c = 900; c <= d.periods[2].len; c += 900) {
    if (c < d.on + 60) continue;
    const p = { ...plan, once: true, periods: plan.periods.map(x => ({ ...x })) }; setCycle(p, 2, c);   // (Save sets the tick)
    const x = first(p); if (x !== null && x - start <= 60) fits.push({ c, n: simulate(p, sun).starts.length });
  }
  const best = fits.filter(f => f.c < night).pop() || fits.find(f => f.c > night), n = simulate(plan, sun).starts.length;
  return [`${at === null ? `No morning irrigation on a day like today (the morning starts at ${clock(start)})` : `First morning irrigation at ${clock(said)}, ${span(Math.round((said - start) / 60) * 60)} after the morning starts`}: the pause counts from the last night irrigation.`
    + (best ? ` A night cycle of ${span(best.c)} starts it at ${clock(start)}${best.n === n ? '' : ` (${best.n} irrigations a day instead of ${n})`}.` : '')];
}
// the shots of a day like today that start before a period with no irrigation and end in it → [{ at, k, into, over: s }]
export function cutShots(plan, sun, sim = simulate(plan, sun)) {
  const d = dayOf(plan, sun); if (!d || !sim) return [];
  const on = num(sim.on) ?? 0, out = [];
  (sim.starts || []).forEach(x => {
    const into = (x.k + 1) % 3;
    if (plan.periods[into]?.off !== null) return;
    let end = d.periods[x.k].end; while (end <= x.at) end += DAY;   // the period's end (the next one's start) after the shot
    const over = x.at + on - end;
    if (over > 0) out.push({ at: x.at, k: x.k, into, over });
  });
  return out;
}

// ── the plan checked before anything is sent (the function checks again, against FarmNet's own limits) ──────────────
export function problemsOf(plan, sun) {
  const out = [];
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  // (the switch-on's gap starts gapOf(plan) before the anchor: the anchor keeps it inside the ± 6 h bound)
  if (!int(plan.p1, -OFFSET_MAX / 60, OFFSET_MAX / 60)) out.push(`P1: sunrise ± ${OFFSET_MAX / 60} min at most`);
  if (!int(plan.p3, -OFFSET_MAX / 60, OFFSET_MAX / 60)) out.push(`P3: sunset ± ${OFFSET_MAX / 60} min at most`);
  plan.periods.forEach((p, i) => {
    if (p.off !== null && !(p.off >= 1)) out.push(`${PERIOD_NAME[i]}: the cycle must be at least 1 min longer than the watering (${span(onOf(plan))})`);
    if (p.off >= OFF_MAX_MIN) out.push(`${PERIOD_NAME[i]}: the cycle can be ${span((OFF_MAX_MIN - 1) * 60 + onOf(plan))} at most`);
    if (!int(p.ramp, 0, 240)) out.push(`P${i + 1}: ramp 0–240 min`);
    for (const [slot, word, key] of [['auto', 'Auto', 'target'], ['weather', 'Weather', 'setpoint']]) {
      const x = p[slot];
      if (!x?.signal) continue;
      if (p.off === null) out.push(`P${i + 1}: ${word} on a period that is OFF`);
      if (num(x[key]) === null) out.push(`P${i + 1}: ${word} needs its ${key}`);
      if (!int(x.range, 1, 100)) out.push(`P${i + 1}: ${word} range 1–100 %`);
    }
  });
  if (plan.periods.every(p => p.off === null)) out.push('every period is OFF: switch the program off instead');
  if (plan.on !== undefined && plan.on !== null ? !int(plan.on, 1, RUN_MAX) : false) out.push(`on time: 1 s – ${RUN_MAX / 3600} h`);
  if (plan.on === undefined || plan.on === null) plan.valves.forEach(v => { if (!int(v.stm, 1, RUN_MAX)) out.push(`${v.name}: run 1 s – ${RUN_MAX / 3600} h`); });
  if (plan.name !== undefined && !String(plan.name).trim()) out.push('the program needs a name');
  if (String(plan.name ?? '').trim().length > 40) out.push('the name: 40 characters at most');
  if (!plan.valves.length) out.push('the program has no valve');
  if (!int(plan.mint, 0, 1000) || !int(plan.maxt, 0, 1000)) out.push('min and max gap: 0–1000 min');
  if (plan.maxt && plan.mint > plan.maxt) out.push('the min gap is above the max gap');
  if (sun) { const d = dayOf(plan, sun); if (!d.order) out.push('the periods overlap: P1 must start before 12:00 and P3 after it'); }
  else out.push('FarmNet gave no sunrise and sunset for this centre');
  return out;
}

// ── what Save sends, step by step (the brief's "Save → FarmNet") ─────────────────────────────────────────────────────
const f2 = n => Number(n).toFixed(2);
// a period as FarmNet writes it (values as text with two decimals, as it answers them)
const period = (tp, st, bv, itm = 0, lim = null) => ({ en: true, tp, st: stOf(tp, st), itm: Math.round(itm / ITM_UNIT), bv: f2(bv), of: false,
  ifl: !!lim, min: f2(lim ? lim[0] : 0), max: f2(lim ? lim[1] : 0) });

// 1. program_set: cycle mode, TM[0] in use and the others off, valve run times, days, gaps, pumps, irrigate at the start
export function programChanges(plan, par, sun) {
  // cmd 0 always: a sun-cycle program waits for the others on the pump, never runs with them (owner, 15 Dec 2026: "all new
  // suncycle made by naked heart has to be sequential to avoid conflict and avoid missing irrigation")
  const ch = { mode: 1, rsif: true, cmd: 0, mint: plan.mint * 60, maxt: plan.maxt * 60,
    valves: plan.valves.map(v => ({ sid: v.sid, id: v.id, stm: plan.on ?? v.stm })),
    days: plan.days.mode === 1 ? { mode: 1, every: plan.days.every } : plan.days.mode === 2 ? { mode: 2, weekdays: plan.days.weekdays } : { mode: plan.days.mode } };
  const tm = Array.isArray(par?.TM) ? par.TM : [];
  ch.starts = tm.map((x, i) => ({ i, use: i === 0 })).filter((s, i) => (tm[i]?.USE === true) !== s.use);
  // the window: a plain full day (WINDOW). A start already DIY is set to one period holding 00:00 (step 2); an end already
  // DIY refuses the Save (prepareSave)
  const t0 = tm[0];
  const d = dayOf(plan, sun);
  if (t0 && d) {
    const s0 = ch.starts.find(s => s.i === 0) || { i: 0 };
    if (!(t0.ST?.DEN === true) && num(diyV(t0.ST)) !== WINDOW[0]) s0.st = WINDOW[0];
    if (!(t0.ET?.DEN === true) && num(diyV(t0.ET)) !== WINDOW[1]) s0.et = WINDOW[1];
    if (s0.st !== undefined || s0.et !== undefined || s0.use !== undefined) ch.starts = [s0, ...ch.starts.filter(s => s.i !== 0)];
  }
  // a timer turned cycling needs its interval before CST becomes DIY (the function refuses a cycle with none)
  if (Number(par?.SMD) !== 1 || (num(diyV(par?.CST)) ?? 0) < 60) {
    const first = plan.periods.find(p => p.off !== null);
    ch.cycle = Math.max(60, Math.min(60000, cstSeconds(first?.off ?? 1, d?.on ?? 0)));
  }
  if (!ch.starts.length) delete ch.starts;
  // valves or a recipe changed on the panel: the sources in full (every valve the one on time), else the run times only
  const was = sourcesOf(par);
  const shape = ss => JSON.stringify((ss || []).map(s => [s.sid, s.ff ? s.fid : null, s.valves.map(v => v.id)]));
  if (plan.sources && shape(plan.sources) !== shape(was)) {
    ch.sources = plan.sources.map(s => ({ sid: s.sid, ...(s.ff ? { fid: s.fid } : {}), valves: s.valves.map(v => ({ id: v.id, stm: plan.on ?? v.stm })) }));
    delete ch.valves;
  }
  const name = String(plan.name ?? '').trim();
  if (name && name !== String(par?.NM ?? '')) ch.name = name;
  // never on by Save: only the card's own "Switch the program on", and only here when EN stays a plain value (a DIY EN
  // or a period OFF: step 4 writes it)
  if (plan.switchOn && !plan.enLinked && !plan.periods.some(p => p.off === null)) ch.on = true;
  return ch;
}
const cstSeconds = (offMin, on) => Math.round(offMin * 60 + (CST_START_TO_START ? on : 0));

// 2. a start 1 already DIY (made on FarmNet's screen, or by an earlier Save): one period holding 00:00, the window's start
export const startDiy = () => ({ time: [period(0, 0, WINDOW[0])] });
const isStartDiy = d => linked(d) && Array.isArray(d.time) && d.time.length === 1 && Number(d.time[0]?.tp) === 0
  && Number(d.time[0]?.st) === 0 && num(d.time[0]?.bv) === WINDOW[0];
const periodAt = (d, a) => d.periods.findIndex(p => (p.start <= p.end ? a >= p.start && a < p.end : a >= p.start || a < p.end));

// where irrigation stops each day, in words: the periods OFF (P1 and P3 follow the sun), in a window of the whole day
export function endWords(plan, sun) {
  const d = dayOf(plan, sun); if (!d) return '—';
  const from = ['sunrise', '12:00', 'sunset'], rel = [plan.p1, null, plan.p3];
  const off = plan.periods.map((p, i) => (p.off === null ? `P${i + 1} OFF from ${clock(d.periods[i].start)} (${rel[i] === null ? from[i] : `${from[i]} ${signed(rel[i])} min`})` : null)).filter(Boolean);
  const sunny = plan.periods.some((p, i) => p.off === null && i !== 1);
  const head = off.length ? `${off.join(', ')}${sunny ? ', moving with the sun every day' : ''}` : 'no period OFF: cycles all day and night';
  return `${head} · the window is the whole day (${clock(WINDOW[0])}–${clock(WINDOW[1])}), nothing to Save again`;
}

// 3. CST's three periods, and one influence per signal used. managed(pId): a signal the card offers (its influences are
// the card's: one cleared on the card is dropped); the influences on any other signal stay as read
export function cstDiy(plan, sun, readInflue = [], managed = () => false) {
  const d = dayOf(plan, sun);
  const offs = plan.periods.map(p => (p.off === null ? 60000 : Math.min(60000, cstSeconds(p.off, d.on))));
  const time = [
    period(1, plan.p1 * 60, offs[0], plan.periods[0].ramp * 60),
    period(0, NOON, offs[1], plan.periods[1].ramp * 60),
    period(2, plan.p3 * 60, offs[2], plan.periods[2].ramp * 60),
  ];
  // the signals used, each one influence with its values per period index (30 places, FarmNet's form)
  const used = new Map();
  plan.periods.forEach((p, i) => {
    for (const [slot, key] of [['auto', 'target'], ['weather', 'setpoint']]) {
      const x = p[slot];
      if (!x?.signal || p.off === null) continue;
      if (!used.has(x.signal)) used.set(x.signal, []);
      const half = Math.round(offs[i] * x.range / 100);
      used.get(x.signal).push({ i, set: num(x[key]), lo: -half, hi: half });
      // the period's own limit (ifl, min, max: "influence amount" in the API document) is left off: whether min / max are
      // amounts or the value's bounds is not yet seen, and either reading of a wrong guess would pin the interval. The
      // influence's own iMin / iMax bound what it moves (to be read back on the trial copy: cal / mes of diy_get)
    }
  });
  const ours = new Set(used.keys());
  const dropped = new Set(plan.drop || []);
  const kept = (Array.isArray(readInflue) ? readInflue : []).filter(f => f && !ours.has(String(f.pId)) && !managed(String(f.pId)) && !dropped.has(String(f.pId)));
  const mine = [...used.entries()].map(([pId, list]) => {
    const z = (v = 0) => Array.from({ length: 30 }, () => v);
    const f = { pId, en: z(false), iT: z(0), iS: z(f2(0)), iMin: z(f2(0)), iMax: z(f2(0)) };
    list.forEach(x => { f.en[x.i] = true; f.iS[x.i] = f2(x.set); f.iMin[x.i] = f2(x.lo); f.iMax[x.i] = f2(x.hi); });
    return f;
  });
  return { time, influe: [...kept, ...mine] };
}

// the influences of CST that the card does not set (a signal it does not offer), as FarmNet holds them: each is sent back
// as it is ("kept") — unless it no longer fits the three periods Save writes: on in a period past P3 ("its periods no
// longer exist"), or laid out for another period order than sunrise / 12:00 / sunset. Those are never sent silently: the
// person drops them on the card (plan.drop) or Save is refused (verifier, 21 Nov 2026)
export function keptInfluences(readCst, managed = () => false, drop = []) {
  if (!linked(readCst)) return [];
  const tps = (Array.isArray(readCst.time) ? readCst.time : []).map(t => Number(t?.tp));
  const sameOrder = tps.length === 3 && tps[0] === 1 && tps[1] === 0 && tps[2] === 2;
  return (Array.isArray(readCst.influe) ? readCst.influe : []).filter(f => f && !managed(String(f.pId))).map(f => {
    const on = (Array.isArray(f.en) ? f.en : []).map((x, i) => (x === true ? i : -1)).filter(i => i >= 0);
    const why = on.some(i => i >= 3) ? 'its periods no longer exist'
      : on.length && !sameOrder ? 'laid out for another order of periods than sunrise, 12:00, sunset' : null;
    const pId = String(f.pId);
    return { pId, name: String(f.pN || pId), why, dropped: (drop || []).includes(pId) };
  });
}

// 4. EN (on / off) per period. A program that is on is on in every period that has a cycle, one just given a cycle too; a
// program switched off stays off (bv 0 everywhere) unless the person ticked "Switch the program on". (Until 25 Dec 2026 100
// went only where that same period was on already: a night added to a running program was saved with its on/off at 0, and
// the morning moved to the afternoon switched the program off — EBB 1B, twice that day, with "sent".) Written only when a period is OFF or EN is DIY already; nothing when it would only say "off" to a program
// whose own value is off.
export function enDiy(plan, enLinked, sun = null) {
  const anyOff = plan.periods.some(p => p.off === null);
  const bv = plan.periods.map(p => (p.off !== null && (plan.switchOn || isOnNow(plan)) ? 100 : 0));
  void sun;   // (no anchor since 21 Nov 2026: the cycle starts when the program is switched on)
  // written when a period has no irrigation (0 there, even while the program is off: the 60000 s off time alone would
  // still give one irrigation at the period's start once it is on — verifier, 21 Nov 2026) or on/off is DIY already
  if (!anyOff && !enLinked) return null;
  // P1, P2, P3 only: an on/off DIY written before with a switch-on gap (a 4th / 5th period) loses it here
  return { time: [period(1, plan.p1 * 60, bv[0]), period(0, NOON, bv[1]), period(2, plan.p3 * 60, bv[2])], influe: [] };
}

// ── the whole Save, built and checked before the first write ─────────────────────────────────────────────────────────
// The same rules as the function's diyBody (fnlink.ts; it checks again): ≤ 30 periods, tp 0/1/2, st 0–86399 or within
// ± OFFSET_MAX of the sun, itm 0–86400, bv within FarmNet's PL…PH and the caps (CST 0–60000 s, EN 0 or 100, a start a
// clock time), ≤ 15 influences on signals FarmNet lists, en / iT 0|1 / numbers / iMin ≤ iMax, never on past the periods.
// EN never 100 in a period while the program is off now, unless the person ticked "Switch the program on".
const SANE = { en: [0, 100], cst: [0, 60000], st: [0, DAY - 1], et: [0, DAY] };
export function checkDiy(role, read, body, sourceIds, { switchOn = false, offNow = false, lim = null } = {}) {
  const out = [];
  const time = body?.time, inf = body?.influe ?? [];
  if (!Array.isArray(time) || !time.length || time.length > 30) return ['the periods: 1 to 30'];
  if (!Array.isArray(inf) || inf.length > 15) return ['at most 15 influences'];
  // FarmNet's range: the DIY's own when it is DIY; a setting not DIY yet answers PL / PH "0" (owner's screen, 21 Nov 2026:
  // "its value must be 0–0"), so then the program's own L / H for that setting (lim)
  const pl = linked(read) ? num(read?.param?.PL) : num(lim?.L), ph = linked(read) ? num(read?.param?.PH) : num(lim?.H);
  const lo = Math.max(pl ?? SANE[role][0], SANE[role][0]), hi = Math.min(ph ?? SANE[role][1], SANE[role][1]);
  time.forEach((t, i) => {
    const n = `period ${i + 1}`;
    if (![t?.en, t?.of, t?.ifl].every(b => typeof b === 'boolean')) out.push(`${n}: en, of, ifl`);
    if (![0, 1, 2].includes(t?.tp)) { out.push(`${n}: its type`); return; }
    const [a, z] = t.tp === 0 ? [0, DAY - 1] : [-OFFSET_MAX, OFFSET_MAX];
    if (!Number.isInteger(t.st) || t.st < a || t.st > z) out.push(`${n}: its start`);
    if (!Number.isInteger(t.itm) || t.itm < 0 || t.itm > DAY) out.push(`${n}: its transition`);
    const bv = num(t.bv);
    if (bv === null || bv < lo || bv > hi || (role === 'en' && bv !== 0 && bv !== 100)) out.push(`${n}: its value must be ${role === 'en' ? '0 or 100' : `${lo}–${hi}`}`);
    if (role === 'en' && bv === 100 && offNow && !switchOn) out.push(`${n}: the program is off — Save never switches it on`);
  });
  const seen = new Set();
  inf.forEach((f, k) => {
    const n = `influence ${k + 1}`;
    if (!f?.pId || !sourceIds.has(String(f.pId))) out.push(`${n}: its signal is not one of FarmNet's sources`);
    if (seen.has(String(f?.pId))) out.push(`${n}: its signal twice`); seen.add(String(f?.pId));
    const arrs = ['en', 'iT', 'iS', 'iMin', 'iMax'].map(x => f?.[x]);
    if (!arrs.every(Array.isArray) || arrs.some(x => x.length > 30)) { out.push(`${n}: its lists`); return; }
    f.en.forEach((on, i) => {
      if (typeof on !== 'boolean') out.push(`${n}: en`);
      if (on && i >= time.length) out.push(`${n}: on in period ${i + 1}, which does not exist`);
      if (on && (num(f.iMin[i]) ?? 0) > (num(f.iMax[i]) ?? 0)) out.push(`${n}: min above max in period ${i + 1}`);
    });
    if (f.iT.some(x => x !== 0 && x !== 1)) out.push(`${n}: its type`);
    if ([...f.iS, ...f.iMin, ...f.iMax].some(x => num(x) === null)) out.push(`${n}: its numbers`);
  });
  return out;
}

// every step's body, from FarmNet read fresh just before (fresh: { par, st, cst, en } as program_param and diy_get
// answer), checked all together: { steps, problems }. Nothing is sent when problems is not empty.
export function prepareSave(plan, sun, fresh, sourceIds, managed = () => false) {
  const problems = [...problemsOf(plan, sun)];
  if (problems.length) return { steps: [], problems };
  const par = fresh.par;
  const srs = srsOf(par);
  if ((Array.isArray(par?.TM) ? par.TM : [])[0]?.ST?.DEN === true && !linked(fresh.st))
    problems.push('start 1 is DIY on FarmNet but could not be read as DIY: click Remove DIY on it in FarmNet first');
  if ((Array.isArray(par?.TM) ? par.TM : [])[0]?.ET?.DEN === true)
    problems.push('the window end (start 1 end) follows DIY periods on FarmNet: Naked Heart cannot read or change it (FarmNet hangs at its DIY) — click Remove DIY on it in FarmNet first');
  const steps = [{ kind: 'program', changes: programChanges({ ...plan, enLinked: linked(fresh.en) }, par, sun) }];
  const offNow = !enNowOf(par, fresh.en).some(Boolean);
  const diy = (role, sr, read, body, what) => {
    if (!body) return;
    const lim = role === 'en' ? par?.EN : role === 'cst' ? par?.CST : role === 'st' ? (Array.isArray(par?.TM) ? par.TM[0]?.ST : null) : null;
    checkDiy(role, read, body, sourceIds, { switchOn: plan.switchOn, offNow, lim }).forEach(p => problems.push(`${what}: ${p}`));
    steps.push({ kind: 'diy', role, sr, add: !linked(read), body, what });
  };
  // start 1 already DIY: set to one period holding 00:00 (never made DIY by Save)
  if (linked(fresh.st) && !isStartDiy(fresh.st)) diy('st', srs.st, fresh.st, { ...startDiy(), influe: fresh.st?.influe || [] }, 'start 1');
  keptInfluences(fresh.cst, managed, plan.drop).filter(k => k.why && !k.dropped)
    .forEach(k => problems.push(`the interval: the influence on ${k.name} — ${k.why}: drop it in the panel first`));
  diy('cst', srs.cst, fresh.cst, cstDiy(plan, sun, fresh.cst?.influe || [], managed), 'the interval');
  const e = enDiy({ ...plan, enNow: enNowOf(par, fresh.en) }, linked(fresh.en), sun);
  diy('en', srs.en, fresh.en, e ? { ...e, influe: fresh.en?.influe || [] } : null, 'on/off');
  return { steps, problems, stLinked: linked(fresh.st) };
}

// 5. what FarmNet holds after a Save, against what was asked: the differences in words ([] when it holds everything).
// back: { par, st, cst, en } read again; wasOn: the program was on before the Save
export function notHeld(plan, back, wasOn) {
  const out = [], tps = [1, 0, 2], at = [plan.p1 * 60, NOON, plan.p3 * 60];
  const cap = w => w[0].toUpperCase() + w.slice(1);
  if (!isSunCycle(back.par)) out.push('it is not a sun-cycle program there');
  const isOn = enNowOf(back.par, back.en);
  const starts = (d, i) => Number(d?.time?.[i]?.tp) === tps[i] && Number(d.time[i].st) === at[i];
  plan.periods.forEach((p, i) => {
    const w = cap(PERIOD_NAME[i]), want = p.off === null ? 60000 : cstSeconds(p.off, onOf(plan)), has = num(back.cst?.time?.[i]?.bv);
    if (has !== want) out.push(`${w}: the pause is ${has === null ? 'not there' : has >= 60000 ? 'no irrigation' : span(has)}, not ${want >= 60000 ? 'no irrigation' : span(want)}`);
    if (!starts(back.cst, i) || (linked(back.en) && !starts(back.en, i))) out.push(`${w}: it starts at another time`);
    const on = p.off !== null && (!!plan.switchOn || wasOn);
    if (isOn[i] !== on) out.push(`${w}: it is switched ${isOn[i] ? 'on' : 'off'}, not ${on ? 'on' : 'off'}`);
  });
  const ids = vs => vs.map(v => Number(v.id)).sort((a, b) => a - b).join();
  const held = valvesOf(back.par);
  if (ids(held) !== ids(plan.valves)) out.push(`the valves are ${held.map(v => v.name).join(', ') || 'none'}`);
  else if (held.some(v => v.stm !== onOf(plan))) out.push(`it waters for ${[...new Set(held.map(v => span(v.stm)))].join(', ')}, not ${span(onOf(plan))}`);
  const recipe = (plan.sources || []).filter(s => s.ff).find(s => sourcesOf(back.par).find(x => x.sid === s.sid)?.fid !== s.fid);
  if (recipe) out.push('the recipe is another one');
  return out;
}
