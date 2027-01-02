// FarmNet › Irrigation › a sun-cycle program (owner, 21 Nov 2026: "need more simple interface … we can do everything in the
// irrigation page … click to a program made with the new format, open a new side page … the 3 periods are predefined, we can
// change only the anchors of + or − 120 minutes. Inside each period 2 simple options, cycle off time or number of cycles …
// initial data is the cycle on time. The setting has to be done in less than 1 min from a user without experience"; then
// "same window for nft or vines, easy change in the setting … all programs will convert with the new format").
// One side panel, top to bottom (rebuilt 25 Dec 2026, owner: "simplified bay selection … just cycle time … remove the number of
// cycles"): on/off and name · the bay, one a program, its valve following (bays.js), and the recipe where its water takes one · how
// long it waters · the day bar (a tick for every irrigation of a day like today) with the sunrise and sunset shifts · per
// period a switch and its cycle, from start to start, with the times it gives · one line saying what the day will be ·
// Advanced (copy another program's cycle, gaps, pump sharing, days). Save writes FarmNet's own settings (windows-plan.js
// prepareSave) and reads them back against what was asked (notHeld): FarmNet runs the cycle itself, every day, moving the
// periods with the sun; Naked Heart has no loop.
// Not in this version (owner's word, 21 Nov 2026): Auto on a moisture sensor — FarmNet has no "start when moisture drops by
// x %" for a moisture sensor, only an influence on the off time whose arithmetic its document does not give: after a trial.
import { el, field, drawer, toast, busy, confirmDrawer, farmToday, loading } from '../ui.js';
import { askNow, bad, num, readyCtx, soft, sourcesOf } from './shell.js';
import { runCommand, tagCmd } from '../registry.js';
import { treeOf } from './programs.js';
import { placeOf } from './bays.js';
import * as W from './windows-plan.js';
import { plannedDay } from './irrigation-schedule.js';

const DAY = 86400, STEP = 15, SHIFT = 120;
const PN = ['Morning', 'Afternoon', 'Night'];
const DAYS = [[0, 'Every day'], [1, 'Every few days'], [2, 'Chosen weekdays'], [3, 'Odd dates'], [4, 'Even dates']];
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DEFAULT = { on: 120, cycles: [30, 20, 40] };   // a new program: 2 min every 30 / 20 / 40 min
const mmss = s => { const n = Math.max(0, Math.round(num(s) ?? 0)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
const sel = (pairs, value) => { const s = el('select', 'input'); pairs.forEach(([v, t]) => { const o = el('option', null, t); o.value = String(v); s.append(o); }); s.value = String(value); return s; };

// read everything the panel needs, fresh from FarmNet
async function readProgram(ctx, c, id) {
  const par = await askNow(ctx.farm, 'program_param', { id: c.id, proId: id });
  if (!par || typeof par !== 'object' || Number(par.ID) !== Number(id)) throw new Error('FarmNet did not show the program');
  const sr = W.srsOf(par);
  const get = s => soft(askNow(ctx.farm, 'diy_get', { id: c.id, type: 0, proId: id, SR: s }).then(W.diyOf));
  const [st, cst, en] = await Promise.all([get(sr.st), get(sr.cst), get(sr.en)]);
  return { par, st: st.v, cst: cst.v, en: en.v, errs: [st, cst, en].map(x => x.e).filter(Boolean) };
}

// a program in the new format, one being converted, or (p null) a new one: the sun-cycle panel. A new program is made on
// FarmNet only when Save is pressed (owner, 21 Nov 2026: "program name has to be in the same window")
const BLANK = { ID: 0, NM: '', SMD: 1, CMD: 0, RSIF: true, EN: { SR: 1, V: '0' }, CST: { SR: 3, V: '1800' }, MINT: { V: '0' }, MAXT: { V: '0' }, DT: { DMD: 0 }, TM: [], SRC: [] };
export async function openSunCycle(ctx, c, p, { recipes = [], records = [], programs = [], fresh = false, after, places = [], bay = null, others = [] } = {}) {
  let dirty = () => false;
  const isNew = !p;
  if (isNew) fresh = true;
  let prog = p;   // a new program gets its number from FarmNet at Save
  const d = drawer(isNew ? 'Add a sun-cycle program' : (p.NM || `Program ${p.ID}`), `${c.name} · sun cycle · FarmNet runs it by itself`, {
    guard: () => (dirty() ? confirmDrawer('Leave without saving?', 'The values you changed are not sent to FarmNet.', 'Leave') : true),
    onClose: () => { if (after) after(); },
  });
  d.box.classList.add('sc-drawer');
  d.body.append(loading('Reading the program from FarmNet…'));
  let r, tree = null, srcs = { v: [] };
  ({ ctx, recipes, programs } = await readyCtx(ctx, c, recipes, programs));
  try {
    // a new program: today's sunrise and sunset from any program's DIY answer (FarmNet gives them with every one)
    const sunOnly = async () => { const q = programs[0]; if (!q) return { par: BLANK, st: null, cst: null, en: null, errs: [] };
      const x = await soft(askNow(ctx.farm, 'diy_get', { id: c.id, type: 0, proId: q.ID, SR: 3 }).then(W.diyOf));
      return { par: BLANK, st: x.v, cst: null, en: null, errs: [] }; };
    [r, tree, srcs] = await Promise.all([
      isNew ? sunOnly() : readProgram(ctx, c, p.ID),
      ctx.may ? askNow(ctx.farm, 'valve_groups', { id: c.id, group: 1 }).then(treeOf).catch(() => null) : null,
      soft(sourcesOf(ctx.farm)),
    ]);
  } catch (e) { d.body.textContent = ''; d.body.append(bad(e.message)); return; }
  d.body.textContent = '';
  // its name as FarmNet holds it now: the row pressed may be of a kept copy, and Save would give an old name back
  if (!isNew) prog = p = { ...p, NM: r.par.NM || p.NM };
  const sun = W.sunOf(r.st, r.cst, r.en);
  if (!sun) { d.body.append(bad('FarmNet gave no sunrise and sunset for this centre: the day cannot be worked out.')); return; }
  const mode = Number(r.par.SMD);
  // the cycle a period starts with when it is switched on: the longest of the program's other periods (a night added to an ebb
  // and flow at every 2 h 56 is not every 40 min), else the usual one
  const startCycle = k => Math.max(...plan.periods.map((_, i) => W.cycleOf(plan, i) ?? 0)) || Math.max(DEFAULT.cycles[k] * 60, 2 * (num(plan.on) ?? 0));
  if (mode !== 0 && mode !== 1) { d.body.append(el('div', 'note', `This program starts on FarmNet's ${mode === 4 ? 'substrate weight' : mode === 5 ? 'AI' : 'light or custom'} mode: it is set on FarmNet's own screen.`)); return; }

  // the plan: what FarmNet runs now (or, for a program not yet in the new format, a sensible start)
  let plan = W.planFromFarmnet(p || { NM: '' }, r.par, { st: isNew ? null : r.st, cst: r.cst, en: r.en, isDrain: () => false, isWeather: () => false });
  const notes = [];
  // sharing a pump: always Wait (sequential) — Save sends it whatever FarmNet holds (windows-plan.js programChanges)
  const was0Cmd = isNew ? 0 : plan.cmd;
  plan.cmd = 0;
  if (was0Cmd === 1) notes.push('Sharing a pump: FarmNet runs this program together with the others now. Save sets it to wait for them (sequential).');
  if (fresh) {
    plan.on = DEFAULT.on; plan.p1 = 0; plan.p3 = 0; plan.anchor = 0; plan.anchorAt = 'sunset';
    plan.periods.forEach((x, i) => W.setCycle(plan, i, DEFAULT.cycles[i] * 60));
  } else if (!W.isSunCycle(r.par)) {
    // converting: FarmNet's own interval in every period (or the gap of its timer starts); a default only where none
    if (!plan.on) plan.on = DEFAULT.on;
    const filled = plan.periods.map((x, i) => { if (x.off !== null || (W.isOnNow(plan) && !plan.enNow[i])) return false; W.setCycle(plan, i, startCycle(i)); return true; });   // (a period FarmNet switches off stays off)
    notes.push(filled.some(Boolean) ? `Converting: FarmNet held no interval for ${filled.map((f, i) => f ? PN[i].toLowerCase() : null).filter(Boolean).join(', ')}, so those start with a usual cycle. Nothing changes on FarmNet until Save.`
      : plan.estimated ? `Converting: this program has ${plan.estimated} start time${plan.estimated === 1 ? '' : 's'} a day and no cycle. The cycles here are an estimate, the same day and night: check each period. Nothing changes on FarmNet until Save.`
      : 'Converting: every period starts with FarmNet\'s own interval. Nothing changes on FarmNet until Save.');
  }
  const clamp = x => Math.max(-SHIFT, Math.min(SHIFT, Math.round((num(x) ?? 0) / STEP) * STEP));
  if (clamp(plan.p1) !== plan.p1 || clamp(plan.p3) !== plan.p3) notes.push(`The sunrise / sunset shifts were ${plan.p1} / ${plan.p3} min: set to ${clamp(plan.p1)} / ${clamp(plan.p3)} (± ${SHIFT} min, ${STEP}-minute steps). Save to keep it.`);
  plan.p1 = clamp(plan.p1); plan.p3 = clamp(plan.p3); plan.anchor = plan.p3;
  plan.kept = W.keptInfluences(r.cst, () => false, plan.drop);
  // (a valve FarmNet no longer lists on that water, in a kept copy's bays, is not offered)
  const bays = places.filter(p => p.use && (!tree?.length || tree.some(s => s.sid === p.use.sid && s.valves.some(v => v.id === p.use.id))));       // a program is given a bay; its valve is the bay's
  const recipeName = fid => recipes.find(x => Number(x.ID) === Number(fid))?.NM || `Recipe ${fid}`;
  const recipeOn = new Map((plan.sources || []).map(s => [s.sid, s.fid]));   // the recipe chosen on each water, kept when the bay changes and comes back
  if (bay?.use && tree) pickBay(bay);
  else if (bay) notes.push(`Bay ${bay.word} was not set: FarmNet did not list its valves. Close this and try again.`);
  let was = JSON.stringify(strip(plan));
  // view first, Edit to change (owner, 21 Nov 2026: "add an edit mode in the program window to modify existing programs");
  // a new program, and one being converted, open editing
  let may = ctx.may && (isNew || !W.isSunCycle(r.par));
  let saved = structuredClone(plan);   // what Cancel puts back: as read, or as last saved
  // Cancel only where `saved` is what FarmNet holds: a sun-cycle program as read, or after a Save (verifier, 21 Nov 2026:
  // not a new program made but not set, nor one being converted — the drawer's ✕ leaves those)
  let held = !isNew && W.isSunCycle(r.par);
  dirty = () => may && JSON.stringify(strip(plan)) !== was;
  const sourceIds = new Set((srcs.v || []).map(s => s.id));

  const body = el('div', 'sc'), more = { open: false };
  const kept = [null, null, null];   // the cycle a period had before it was switched off here
  const redraw = () => body.replaceChildren(...panel());
  // what follows from the settings: the bar, each period's times, the summary and what is not ready. Drawn again alone while a
  // person types, so the box they are in keeps the cursor
  const bar = el('div'), says = el('div'), times = [0, 1, 2].map(() => el('div', 'hint sc-times'));
  // a day like today with the farm's other programs: those of one pump wait for each other, as FarmNet runs them (and as the clock
  // draws it). others: irrigation-day.js programsNow's; a new program is the last of FarmNet's list
  // Save always sets "Irrig. Once at Start Time": while editing the day is drawn with it, while viewing as FarmNet holds it
  const asDrawn = () => (may ? { ...plan, once: true } : plan);
  const simDay = () => {
    const id = prog?.ID ?? null, me = { ID: id, NM: '', on: true, valves: [], set: { par: { SRC: r.par.SRC } }, plan: asDrawn() };
    const at = others.findIndex(o => Number(o.ID) === Number(id)), all = id !== null && at >= 0 ? others.map((o, i) => (i === at ? me : o)) : [...others, me];
    const marks = plannedDay(all, sun, farmToday()).get(id)?.marks || [];
    return { starts: marks.map(m => ({ at: m.a * 60, k: m.k })), perPeriod: [0, 1, 2].map(k => marks.filter(m => m.k === k).length), on: num(plan.on) ?? W.dayOf(plan, sun)?.on ?? 0 };
  };
  const drawDay = () => {
    const sim = simDay(), probs = W.problemsOf(plan, sun);
    bar.replaceChildren(dayBar());
    // the irrigations of a period, as FarmNet will chain them (owner, 18 Dec 2026: the times make it plain)
    times.forEach((x, k) => {
      const at = (sim?.starts || []).filter(s => s.k === k).map(s => W.clock(s.at));
      x.textContent = !at.length ? 'none on a day like today' : at.length > 6 ? `${at.slice(0, 3).join(' · ')} … ${at[at.length - 1]}` : at.join(' · ');
    });
    says.replaceChildren(summary(sim), ...(probs.length ? [el('div', 'note bad', `Not ready: ${probs.join(' · ')}`)]
      : [...[...W.warningsOf(plan, sun, sim), ...W.longCycles(plan, sun, sim)].map(w => el('div', 'note warn', w)),
        ...W.morningLate(asDrawn(), sun, sim).map(w => el('div', 'note', w))]));
  };
  const out = el('div', 'win-result');
  d.body.append(body, out);
  if (r.errs.length) d.body.prepend(bad(`FarmNet did not give every setting: ${r.errs.join(' · ')}`));
  if (srcs.e && (plan.kept || []).length) d.body.prepend(bad(`FarmNet did not list its signal sources (${srcs.e}): the influences this program has cannot be checked, so Save is refused until they are`));
  notes.forEach(n => d.body.prepend(el('div', 'note', n)));

  function panel() {
    const parts = [];
    // ── on/off, and the name while editing (the title says it while viewing) ──
    const head = el('div', 'sc-sec sc-head');
    const onNow = W.isOnNow(plan);
    if (may) {
      const nm = el('input', 'input sc-name'); nm.maxLength = 40; nm.value = plan.name; nm.setAttribute('aria-label', 'Program name');
      nm.oninput = () => { plan.name = nm.value; drawDay(); };
      head.append(field('Name', nm));
    }
    head.append(el('span', 'pill ' + (onNow ? 'ok' : ''), onNow ? 'On' : 'Off'));
    if (ctx.may && !may) head.append(el('span', 'hint', 'Press Edit to change it'));
    if (ctx.noAnswer) head.append(el('span', 'hint', 'FarmNet did not answer: close this and open it again to change it'));
    if (!onNow && may) {
      const sw = el('input'); sw.type = 'checkbox'; sw.checked = !!plan.switchOn; sw.setAttribute('aria-label', 'Switch the program on');
      sw.onchange = () => { plan.switchOn = sw.checked; redraw(); };
      const l = el('label', 'win-off'); l.append(sw, document.createTextNode(' Switch the program on with Save'));
      head.append(l);
    }
    parts.push(head, bays.length ? bayWater() : waterOf());

    // ── how long it waters ──
    const onSec = el('div', 'sc-sec');
    onSec.append(el('div', 'sc-label', 'Water for'));
    const onRow = el('div', 'sc-step');
    const bump = dlt => { W.setOn(plan, Math.max(10, Math.min(W.RUN_MAX, (num(plan.on) ?? 0) + dlt))); redraw(); };
    onRow.append(...(may ? [stepBtn('−', () => bump(-30), 'Shorter by 30 s')] : []), el('b', 'sc-big', mmss(plan.on)),
      ...(may ? [stepBtn('+', () => bump(30), 'Longer by 30 s')] : []), el('span', 'hint', 'min:s, each time'));
    if (plan.onDiffers) onRow.append(el('span', 'hint', ' · the valves had different run times: Save gives them all this one'));
    onSec.append(onRow);
    parts.push(onSec);

    // ── the day: the bar, the shifts (the cycle starts when the program is switched on: owner, 21 Nov 2026) ──
    const day = el('div', 'sc-sec');
    day.append(el('div', 'sc-label', 'The day — a tick for every irrigation'), bar);
    const shifts = el('div', 'sc-row sc-shifts');
    shifts.append(shiftOf('Sunrise', 'p1'), shiftOf('Sunset', 'p3'));
    day.append(shifts);
    parts.push(day);

    // ── the three periods ──
    const grid = el('div', 'sc-periods');
    const dd = W.dayOf(plan, sun);
    plan.periods.forEach((_, k) => grid.append(periodCard(k, dd)));
    parts.push(grid);

    // ── what the day will be ──
    drawDay();
    parts.push(says, ...keptNotes(), moreOf());
    return parts;
  }

  function stepBtn(t, on, label) { const b = el('button', 'btn btn-sm sc-stepbtn', t); b.type = 'button'; b.setAttribute('aria-label', label); b.onclick = on; return b; }
  function shiftOf(label, key) {
    const w = el('div', 'sc-shift');
    const v = num(plan[key]) ?? 0;
    const set = n => { plan[key] = Math.max(-SHIFT, Math.min(SHIFT, n)); if (key === 'p3') plan.anchor = plan[key]; redraw(); };
    w.append(el('span', 'hint', label), ...(may ? [stepBtn('−', () => set(v - STEP), `${label} ${STEP} min earlier`)] : []),
      el('b', null, `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v)} min`), ...(may ? [stepBtn('+', () => set(v + STEP), `${label} ${STEP} min later`)] : []));
    return w;
  }

  // a period: on or not, and its cycle from start to start (owner, 25 Dec 2026: no number of cycles, no off time)
  function periodCard(k, dd) {
    const box = el('div', `sc-period sc-p${k}`), pd = dd?.periods[k], cycle = W.cycleOf(plan, k);
    const head = el('div', 'sc-phead');
    head.append(el('div', 'sc-ptitle', PN[k]));
    if (may) {
      const sw = el('button', 'switch'); sw.type = 'button'; sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', String(cycle !== null)); sw.setAttribute('aria-label', `${PN[k]}: irrigation`);
      sw.onclick = () => {
        if (cycle !== null) { kept[k] = cycle; W.setCycle(plan, k, null); } else W.setCycle(plan, k, kept[k] ?? startCycle(k));
        redraw();
        body.querySelectorAll('.sc-phead .switch')[k]?.focus();
      };
      head.append(sw);
    }
    box.append(head, el('div', 'hint', pd ? `${W.clock(pd.start)} – ${W.clock(pd.end)}` : '—'));
    if (cycle === null) { box.append(el('div', 'sc-none', 'No irrigation')); return box; }
    if (!may) box.append(el('div', 'sc-every', `every ${W.span(cycle)}`));
    else {
      const h = el('input', 'input sc-num'), m = el('input', 'input sc-num'), unit = el('span', 'hint', cycle % 60 ? `min ${cycle % 60} s` : 'min');
      [[h, Math.floor(cycle / 3600), 'hours', 16], [m, Math.floor(cycle % 3600 / 60), 'minutes', 999]].forEach(([i, v, word, max]) => {
        i.type = 'number'; i.min = '0'; i.max = String(max); i.value = word === 'minutes' ? String(v).padStart(2, '0') : String(v); i.inputMode = 'numeric'; i.setAttribute('aria-label', `${PN[k]} cycle, ${word}`);
        i.oninput = () => {   // nothing typed counts as 0, which is said as not ready
          W.setCycle(plan, k, Math.round(Math.max(0, Number(h.value) || 0) * 60 + Math.max(0, Number(m.value) || 0)) * 60);
          unit.textContent = 'min'; drawDay();
        };
      });
      const row = el('div', 'sc-pair');
      row.append(el('span', 'hint', 'every'), h, el('span', 'hint', 'h'), m, unit);
      box.append(row);
    }
    box.append(times[k]);
    return box;
  }

  // the 24 hours: the three periods, every irrigation of a day like today as a tick, sunrise and sunset
  function dayBar() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 1440 170'); svg.setAttribute('class', 'sc-bar'); svg.setAttribute('role', 'img');
    const dd = W.dayOf(plan, sun), sim = simDay();
    svg.setAttribute('aria-label', `A day like today: ${sim?.starts.length ?? 0} irrigations`);
    const add = (tag, attrs) => { const n = document.createElementNS(ns, tag); Object.entries(attrs).forEach(([a, v]) => n.setAttribute(a, String(v))); svg.append(n); return n; };
    const m = s => (((s % DAY) + DAY) % DAY) / 60;
    // the day's colours stay on the sun (owner, 26 Nov 2026: "fixed with sunrise and sunset, not moving with the irrigation
    // sunset delay/advance"): sunrise → noon, noon → sunset, sunset → sunrise; a shifted period's start is a line of its colour
    const fixed = [sun.rise, W.NOON, sun.set];
    fixed.forEach((s, k) => {
      const a = m(s), b = m(fixed[(k + 1) % 3]);
      const segs = a < b ? [[a, b]] : [[a, 1440], [0, b]];
      segs.forEach(([x0, x1]) => add('rect', { x: x0, y: 44, width: Math.max(0, x1 - x0), height: 76, class: `sc-band sc-p${k}${plan.periods[k].off === null ? ' is-off' : ''}` }));
    });
    [[0, sun.rise, plan.p1], [2, sun.set, plan.p3]].forEach(([k, s, shift]) => {
      const pd = dd?.periods[k];
      if (!pd || !shift) return;   // (drawn for a period with no irrigation too: it is where the one before it stops)
      const ln = add('line', { x1: m(pd.start), x2: m(pd.start), y1: 40, y2: 124, class: `sc-shift sc-p${k}` });
      const t = document.createElementNS(ns, 'title');
      t.textContent = `${PN[k]} period from ${W.clock(pd.start)} (${k ? 'sunset' : 'sunrise'} ${shift > 0 ? '+' : '−'} ${Math.abs(shift)} min)`;
      ln.append(t);
    });
    (sim?.starts || []).forEach(s => add('rect', { x: m(s.at), y: 36, width: Math.max(4, (sim.on || 60) / 60), height: 92, class: 'sc-tick' }));
    [[sun.rise, '☀ ' + W.clock(sun.rise)], [sun.set, '☾ ' + W.clock(sun.set)]].forEach(([t, label]) => {
      add('line', { x1: m(t), x2: m(t), y1: 30, y2: 130, class: 'sc-sun' });
      const tx = add('text', { x: Math.min(1290, Math.max(4, m(t) - 70)), y: 26, class: 'sc-txt' }); tx.textContent = label;
    });
    [0, 6, 12, 18, 24].forEach(h => { const tx = add('text', { x: Math.min(1350, h * 60 + 4), y: 162, class: 'sc-txt' }); tx.textContent = `${String(h).padStart(2, '0')}:00`; });
    return svg;
  }

  function summary(sim) {
    const valves = (plan.sources || []).flatMap(s => s.valves.map(v => v.name)), at = placeOf(bays, plan.valves.map(v => v.id));
    const where = at ? `Bay ${at.word}` : valves.length ? valves.join(', ') : bays.length ? 'No bay yet' : 'No valve yet';
    const n = sim?.starts.length ?? 0;
    const vol = W.medianVolume(records, prog?.NM ?? '');
    // the measured litres per run (median, 7 days) at the run time FarmNet holds now, scaled to this on time
    const oldOn = Math.max(0, ...W.valvesOf(r.par).map(v => v.stm));
    const litres = vol.litres && oldOn ? ` · about ${Math.round(vol.litres * (num(plan.on) ?? 0) / oldOn * n)} L a day` : '';
    const on = plan.switchOn ? ' · switched ON by Save, and it starts at once' : W.isOnNow(plan) ? '' : ' · the program is off: nothing runs until it is switched on';
    return el('div', 'sc-summary', `${where} · ${n} irrigation${n === 1 ? '' : 's'} a day · ${mmss(plan.on)} each${litres}${on}`);
  }

  function flatValves() { plan.valves = (plan.sources || []).flatMap(x => x.valves.map(y => ({ sid: x.sid, id: y.id, name: y.name, stm: plan.on }))); }
  // the program on one bay: its valve, and the recipe chosen for that water
  function pickBay(p) {
    const { sid, src, ff, id, name } = p.use;
    plan.sources = [{ sid, name: src, ff: ff !== false, fid: recipeOn.get(sid) ?? -1, valves: [{ id, name, stm: plan.on }] }];
    flatValves();
  }
  // a valve in or out of the program (a farm with no bays in its layout)
  function toggleValve(t, v) {
    plan.sources = plan.sources || [];
    let s = plan.sources.find(x => x.sid === t.sid);
    if (!s) { s = { sid: t.sid, name: t.name, ff: t.ff !== false, fid: -1, valves: [] }; plan.sources.push(s); }
    s.valves = s.valves.some(x => x.id === v.id) ? s.valves.filter(x => x.id !== v.id) : [...s.valves, { id: v.id, name: v.name, stm: plan.on }];
    plan.sources = plan.sources.filter(x => x.valves.length);
    flatValves();
  }
  function recipeField(mine, label) {
    if (!may) return el('div', 'hint', `${label}: ${mine.fid > 0 ? recipeName(mine.fid) : 'none'}`);
    const rs = sel([[-1, 'No recipe'], ...recipes.map(x => [x.ID, x.NM || `Recipe ${x.ID}`])], mine.fid);
    rs.disabled = !tree; rs.setAttribute('aria-label', `${mine.name} recipe`);
    rs.onchange = () => { mine.fid = Number(rs.value); recipeOn.set(mine.sid, mine.fid); redraw(); };
    return field(label, rs);
  }
  // the water of a program: its bay, the recipe where the water takes one
  function bayWater() {
    const sec = el('div', 'sc-sec'), chips = el('div', 'chips');
    sec.append(el('div', 'sc-label', 'Bay'));
    const inBay = p => p.valves.some(v => plan.valves.some(x => x.id === v.id)), mine = bays.filter(inBay);
    bays.forEach(p => {
      const isOn = mine.includes(p), only = isOn && plan.valves.length === 1;
      const b = el('button', 'chip' + (isOn ? ' on' : ''), p.word); b.type = 'button'; b.disabled = !may || !tree; b.title = p.use.name;
      b.setAttribute('aria-label', `Bay ${p.word}`); b.setAttribute('aria-pressed', String(isOn));
      b.onclick = () => { if (!only) { pickBay(p); redraw(); } };
      chips.append(b);
    });
    sec.append(chips);
    const stray = plan.valves.filter(v => !bays.some(p => p.valves.some(x => x.id === v.id)));
    if (stray.length) sec.append(el('div', 'hint', `It also waters ${stray.map(v => v.name).join(', ')}, which has no bay: picking a bay leaves that bay only.`));
    else if (mine.length > 1) sec.append(el('div', 'hint', 'It waters more than one bay: picking one leaves that bay only.'));
    if (!tree && may) sec.append(el('div', 'hint', 'FarmNet did not list its valves: the bay and the recipe cannot be changed now.'));
    const mixed = (plan.sources || []).filter(s => s.ff);
    mixed.forEach(s => sec.append(recipeField(s, mixed.length > 1 ? `Recipe · ${s.name}` : 'Recipe')));
    if (may && mixed.some(s => !(s.fid > 0))) sec.append(el('div', 'note warn', 'No recipe chosen for this bay.'));
    return sec;
  }

  // the water: every valve of every source FarmNet lists, as a chip (on = in the program); the recipe per source
  function waterOf() {
    const sec = el('div', 'sc-sec');
    sec.append(el('div', 'sc-label', 'Water — valves and recipe'));
    const own = (plan.sources || []).map(s => ({ sid: s.sid, name: s.name, ff: s.ff, valves: s.valves.map(v => ({ id: v.id, name: v.name })) }));
    // FarmNet's list, plus anything the program uses that the list does not show (marked: FarmNet may refuse a change to it)
    const srcList = tree ? [...tree.map(t => { const o = own.find(x => x.sid === t.sid); const extra = o ? o.valves.filter(v => !t.valves.some(y => y.id === v.id)).map(v => ({ ...v, unlisted: true })) : [];
      return { ...t, valves: [...t.valves, ...extra] }; }), ...own.filter(o => !tree.some(t => t.sid === o.sid)).map(o => ({ ...o, valves: o.valves.map(v => ({ ...v, unlisted: true })) }))] : own;
    if (!srcList.length) { sec.append(el('div', 'hint', 'FarmNet lists no water source for this centre.')); return sec; }
    srcList.forEach(t => {
      const mine = (plan.sources || []).find(s => s.sid === t.sid);
      const row = el('div', 'sc-water');
      row.append(el('span', 'hint', t.name));
      const chips = el('div', 'chips');
      t.valves.forEach(v => {
        const isOn = !!mine?.valves.some(x => x.id === v.id);
        const b = el('button', 'chip' + (isOn ? ' on' : ''), v.unlisted ? `${v.name} (not in FarmNet's list)` : v.name); b.type = 'button'; b.disabled = !may || !tree; b.setAttribute('aria-pressed', String(isOn));
        b.onclick = () => { toggleValve(t, v); redraw(); };
        chips.append(b);
      });
      row.append(chips);
      if (mine && mine.ff) row.append(recipeField(mine, 'Recipe'));
      sec.append(row);
    });
    if (!tree && may) sec.append(el('div', 'hint', 'FarmNet did not list its valves: the valves and recipe are shown as they are and cannot be changed here.'));
    return sec;
  }

  function keptNotes() {
    return (plan.kept || []).filter(k => k.why || k.dropped).map(k => {
      const n = el('div', k.dropped ? 'hint' : 'note warn', `An influence on ${k.name}: ${k.dropped ? 'dropped on Save' : `${k.why} — drop it to save`}`);
      if (may) { const b = el('button', 'btn btn-sm', k.dropped ? 'Keep it' : 'Drop it'); b.type = 'button';
        b.onclick = () => { plan.drop = k.dropped ? plan.drop.filter(x => x !== k.pId) : [...plan.drop, k.pId]; k.dropped = !k.dropped; redraw(); }; n.append(document.createTextNode(' '), b); }
      return n;
    });
  }

  // copy the cycle (on time, first irrigation, shifts, periods) of another program; its valves stay this program's own
  function copyRow() {
    const others = programs.filter(x => Number(x.ID) !== Number(prog?.ID));
    const row = el('div', 'sc-row sc-copy');
    if (!may || !others.length) return row;
    const s = sel([['', 'Copy the cycle of…'], ...others.map(x => [x.ID, x.NM])], '');
    s.setAttribute('aria-label', 'Copy the cycle of another program');
    s.onchange = async () => {
      const o = others.find(x => String(x.ID) === s.value); if (!o) return;
      s.disabled = true;
      try {
        const q = await readProgram(ctx, c, o.ID);
        if (!may) return;   // the window went back to viewing meanwhile
        const from = W.planFromFarmnet(o, q.par, { st: q.st, cst: q.cst, en: q.en, isDrain: () => false, isWeather: () => false });
        if (from.on) plan.on = from.on; plan.p1 = clamp(from.p1); plan.p3 = clamp(from.p3); plan.anchor = plan.p3; plan.anchorAt = from.anchorAt;
        plan.periods.forEach((x, i) => { x.off = from.periods[i].off; });
        toast(`The cycle of "${o.NM}" copied here: Save to send it`, 'ok');
      } catch (e) { toast(`Not copied: ${e.message}`, 'bad'); }
      redraw();
    };
    row.append(s);
    return row;
  }

  function moreOf() {
    const box = el('details', 'sc-more');
    box.open = more.open; box.ontoggle = () => { more.open = box.open; };   // a change inside redraws the panel: it stays open
    box.append(el('summary', 'hint', may ? 'Advanced: copy a cycle, gaps, pump sharing, days' : 'Advanced: gaps, pump sharing, days'), copyRow());
    const row = el('div', 'sc-row');
    const n = (v, set, label) => { const i = el('input', 'input sc-num'); i.type = 'number'; i.min = '0'; i.max = '1000'; i.value = String(v ?? 0); i.disabled = !may; i.setAttribute('aria-label', label);
      i.onchange = () => { const x = Math.round(Number(i.value)); set(Number.isFinite(x) ? x : 0); redraw(); }; return i; };
    row.append(field('Min gap, min', n(plan.mint, v => { plan.mint = v; }, 'Minimum gap, minutes')),
      field('Max gap, min', n(plan.maxt, v => { plan.maxt = v; }, 'Maximum gap, minutes')));
    // always Wait (sequential), set by Save (windows-plan.js programChanges; owner, 15 Dec 2026): not a choice any more
    const pump = el('span', 'hint', Number(was0Cmd) === 1 ? 'Wait for the other programs (sequential) — FarmNet holds Run together now: Save sets Wait' : 'Wait for the other programs (sequential)');
    row.append(field('Sharing a pump', pump));
    const days = el('div', 'win-days');
    const dm = sel(DAYS, plan.days.mode); dm.disabled = !may; dm.setAttribute('aria-label', 'Irrigation days');
    dm.onchange = () => { plan.days.mode = Number(dm.value); redraw(); };
    days.append(dm);
    if (plan.days.mode === 1) days.append(n(plan.days.every, v => { plan.days.every = Math.max(1, v); }, 'Every how many days'), el('span', 'hint', ' days'));
    if (plan.days.mode === 2) WEEK.forEach((w, i) => {
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!((plan.days.weekdays >> i) & 1); cb.disabled = !may;
      cb.onchange = () => { plan.days.weekdays = cb.checked ? plan.days.weekdays | (1 << i) : plan.days.weekdays & ~(1 << i); };
      const l = el('label', 'win-off'); l.append(cb, document.createTextNode(' ' + w)); days.append(l);
    });
    row.append(field('Days', days));
    box.append(row);
    return box;
  }

  redraw();
  // the footer: Edit while viewing; Cancel and Save while editing
  const footer = () => {
    d.footer.replaceChildren();
    if (!ctx.may) return;
    if (!may) {
      const ed = tagCmd(el('button', 'btn btn-primary', 'Edit'), 'program_set', prog?.ID); ed.type = 'button';
      ed.onclick = () => { may = true; out.replaceChildren(); redraw(); footer(); };
      d.footer.append(ed);
      return;
    }
    let cancel = null;
    if (held) {
      cancel = el('button', 'btn', 'Cancel'); cancel.type = 'button';
      cancel.onclick = () => { plan = structuredClone(saved); was = JSON.stringify(strip(plan)); may = false; out.replaceChildren(); redraw(); footer(); };
      d.footer.append(cancel);
    }
    const made = !!prog;
    const go = tagCmd(el('button', 'btn btn-primary', made ? 'Save → FarmNet' : 'Add it on FarmNet'), made ? 'diy_edit' : 'program_add', prog?.ID); go.type = 'button';
    go.onclick = async () => {
      if (r.errs.length) { toast('Not sent: FarmNet did not give every setting of this program. Close it and open it again', 'bad'); return; }
      if (cancel) cancel.disabled = true;   // not while a Save is running (verifier)
      const res = await saveSun(ctx, c, prog, plan, sun, out, go, sourceIds, programs);
      if (cancel) cancel.disabled = false;
      if (res?.prog) prog = res.prog;   // made: later Saves change this program, never a second one
      if (res?.ok) {   // sent: back to viewing what FarmNet now holds
        plan.enNow = plan.periods.map(x => x.off !== null && (plan.switchOn || res.wasOn));   // on in every period with a cycle, or off
        plan.switchOn = false; plan.once = true;
        plan.kept = (plan.kept || []).filter(k => !k.dropped); plan.drop = [];   // the dropped influences are gone on FarmNet
        held = true;
        saved = structuredClone(plan); was = JSON.stringify(strip(plan)); may = false; redraw(); footer();
        d.body.scrollTop = d.body.scrollHeight;
      } else if (res?.sent || (res?.prog && !made)) {   // sent in part, or FarmNet holds something else: Cancel has nothing true to go back to
        if (res.sent) { held = false; was = ''; }
        footer();
      }
    };
    d.footer.append(go);
  };
  footer();
}

// the plan without what the panel only shows (for "unsaved changes")
const strip = plan => ({ ...plan, kept: undefined, enNow: undefined });

// a new sun-cycle program: the same window, empty; FarmNet makes it on Save
export function newSunCycle(ctx, c, opts = {}) { return openSunCycle(ctx, c, null, opts); }
// ── Save → FarmNet: FarmNet read fresh, every step built and checked first (windows-plan.js prepareSave), then sent in
// order as one group on the Timeline, each kept before it changes ──────────────────────────────────────────────────────
const STEPS = ['The program: name, cycle, the window 00:00–23:59, valves and recipe, on time, days, gaps, pumps',
  'Start 1, where it is DIY: one period holding 00:00', 'The window ends 23:59 (with the program)',
  'The cycle per period (CST, DIY)', 'On / off per period (EN, DIY)', 'Read back from FarmNet: it holds what was asked'];
const STEP_OF = { st: 1, et: 2, cst: 3, en: 4 };

export async function saveSun(ctx, c, prog, planIn, sun, out, go, sourceIds, programs = []) {
  const plan = structuredClone(strip(planIn));
  plan.once = true;   // as prepareSave sends it
  plan.enNow = planIn.enNow;
  const early = W.problemsOf(plan, sun);
  if (early.length) { toast(`Not sent: ${early[0]}`, 'bad'); return { ok: false }; }
  const sim0 = W.simulate(plan, sun);
  if (plan.switchOn && !(await confirmDrawer(`Switch "${plan.name}" on?`,
    `FarmNet starts watering with it as soon as it is on: ${sim0?.starts.length ?? 0} irrigations a day, ${mmss(plan.on)} each.`, 'Switch it on'))) return { ok: false };
  let made = null;
  if (!prog) {
    const n = String(plan.name).trim();
    if (programs.some(x => String(x.NM).trim().toLowerCase() === n.toLowerCase())) { toast(`A program "${n}" exists already`, 'bad'); return { ok: false }; }
    busy(go, true, 'Making it on FarmNet…');
    let res;
    try { res = await runCommand('program_add', { id: c.id, changes: { name: n } }, { ctx }); }
    catch (e) { busy(go, false); out.replaceChildren(el('div', 'note bad', `${e.message}. FarmNet may have made the program all the same: look for "${n}" on the page before making another.`)); return { ok: false }; }
    const id = Number(res?.created ?? res?.data?.ID);
    if (!Number.isInteger(id)) { busy(go, false); out.replaceChildren(el('div', 'note bad', `FarmNet made "${n}" but did not say its number: open it from the page to set it.`)); return { ok: false }; }
    prog = made = { ID: id, NM: n };
    toast(`"${n}" made on FarmNet, switched off; now its settings…`, 'ok');
  }
  busy(go, true, 'Reading FarmNet…');
  let prep, fresh;
  try {
    fresh = await readProgram(ctx, c, prog.ID);
    if (fresh.errs.length) throw new Error(`FarmNet did not give every setting (${fresh.errs[0]}): try again in a moment`);
    fresh.wasOn = W.enNowOf(fresh.par, fresh.en).some(Boolean);
    prep = W.prepareSave(plan, sun, { par: fresh.par, st: fresh.st, cst: fresh.cst, en: fresh.en }, sourceIds, () => false);
  } catch (e) {
    busy(go, false);
    toast(made ? `"${made.NM}" was made on FarmNet (switched off), but its settings were not sent: ${e?.message || e}` : `Not sent: ${e?.message || e}`, 'bad');
    return { ok: false, prog: made };
  }
  busy(go, false);
  if (prep.problems.length) { out.replaceChildren(el('div', 'note bad', `${made ? `"${made.NM}" was made on FarmNet (switched off), but its settings were not sent: ` : 'Nothing sent. '}${prep.problems.join(' · ')}`)); return { ok: false, prog: made }; }
  busy(go, true, 'Sending…');
  const group = globalThis.crypto?.randomUUID?.() ?? null;
  const state = STEPS.map(label => ({ label, st: 'todo', note: '' }));
  const list = el('ol', 'win-steps');
  const mark = { done: '✓', same: '–', skip: '–', bad: '✕', todo: '·' };
  const draw = () => list.replaceChildren(...state.map(s => el('li', s.st === 'bad' ? 'is-bad' : s.st === 'todo' ? null : 'is-done',
    `${mark[s.st]} ${s.label}${s.note ? ' — ' + s.note : s.st === 'todo' ? ' — not done' : ''}`)));
  out.replaceChildren(el('div', 'cx-kind-label', 'Save → FarmNet'), list);
  if (!prep.steps.some(s => s.role === 'en')) { state[4].st = 'skip'; state[4].note = 'not needed: kept as FarmNet holds it'; }
  if (!prep.steps.some(s => s.role === 'st')) { state[1].st = 'skip'; state[1].note = prep.stLinked ? 'already 00:00' : 'not DIY: set with the program'; }
  draw();
  const cmd = (name, args, what) => runCommand(name, { id: c.id, ...args }, { ctx, group, summary: `Sun cycle · ${plan.name}: ${what}` });
  let stopped = false;
  for (const s of prep.steps) {
    const i = s.kind === 'program' ? 0 : STEP_OF[s.role];
    try {
      if (s.kind === 'program') {
        try { await cmd('program_set', { proId: prog.ID, changes: s.changes }, 'the program'); state[i].st = 'done'; }
        catch (e) { if (!/nothing changes/i.test(e?.message || '')) throw e; state[i].st = 'same'; state[i].note = 'already so'; }
        state[STEP_OF.et].st = state[i].st;
        state[STEP_OF.et].note = s.changes.starts?.find(x => x.i === 0)?.et !== undefined ? 'with the program' : 'already 23:59';
      } else {
        if (s.add) await cmd('diy_add', { type: 0, proId: prog.ID, SR: s.sr }, `${s.what} made DIY`);
        await cmd('diy_edit', { type: 0, proId: prog.ID, SR: s.sr, diy: s.body, ...(s.role === 'en' && plan.switchOn ? { switch_on: true } : {}) }, `${s.what} periods`);
        state[i].st = 'done';
        state[i].note = `${s.add ? 'made DIY, ' : ''}${s.body.time.length} period${s.body.time.length === 1 ? '' : 's'}`;
      }
    } catch (e) { state[i].st = 'bad'; state[i].note = e?.message || String(e); stopped = true; }
    draw();
    if (stopped) break;
  }
  // what FarmNet holds now, period by period, against what was asked; once more after a moment before it is called different
  let wrong = [], unread = null;
  if (!stopped) {
    for (let i = 0; i < 2; i++) {
      const back = await soft(readProgram(ctx, c, prog.ID));
      unread = back.e || back.v?.errs?.join(' · ') || null;
      wrong = unread ? [] : W.notHeld(plan, back.v, fresh.wasOn);
      if (!unread && !wrong.length) break;
      if (!i) await new Promise(ok => setTimeout(ok, 2000));
    }
    state[5].st = unread || wrong.length ? 'bad' : 'done';
    state[5].note = unread ? `not read: ${unread}` : wrong.join(' · ');
    draw();
  }
  busy(go, false);
  if (stopped) { toast(`Stopped: ${state.find(s => s.st === 'bad')?.note || 'refused'}`, 'bad'); return { ok: false, sent: true, prog: made }; }
  if (wrong.length) { toast(`FarmNet does not hold what was asked: ${wrong[0]}`, 'bad'); return { ok: false, sent: true, prog: made }; }
  if (unread) { toast(`"${plan.name}" was sent, but FarmNet could not be read back: close it and open it again to check it`, 'bad'); return { ok: false, sent: true, prog: made }; }
  toast(`"${plan.name}" sent to FarmNet`, 'ok');
  return { ok: true, prog: made, wasOn: fresh.wasOn };
}
