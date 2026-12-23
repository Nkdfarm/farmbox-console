// FarmNet › Irrigation, the day on show (owner, 19 Dec 2026: "an easy small menu to change the day, arrow left and right and
// in the middle the possibility to open a calendar … by default stay on today, no more vertical space").
//   dayNav      ‹ Today ▾ ›, at the right end of the programs' line; its calendar opens over the page
//   readDay     a past day's records from FarmNet (the runs, then their valves' openings) and, from the copies Naked Heart
//               keeps before every change, how the programs were set that day (irrigation-schedule.js)
//   dayClock    that day on the 24-hour clock: what was planned and, on top of it, what ran. A row opens its program as it
//               is set now; On/Off and Water now are not there, they act now.
import { el, addDays, farmToday, fmtDate, fmtLocalDay, fmtNum, parseYmd, ymd } from '../ui.js';
import { rpc } from '../api.js';
import { askPast } from './shell.js';
import { DAYS_BEFORE, dayOfRecords, isCycle, kindOf, valveIdsOf, valvesToRead } from './irrigation-records.js';
import { offSpans, plannedOn, programsOn, sunOnDay } from './irrigation-schedule.js';
import { dayOf, programOn, sunOf } from './windows-plan.js';

// what starts a program, an icon before its name (owner, 20 Dec 2026); its words in the tooltip and for a screen reader
const KINDS = {
  sun: ['sun cycle', 'Sun cycle: runs again and again, its hours follow the sun', ['M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8', 'M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2']],
  cycle: ['cycle', 'Cycle: runs again and again, with a pause between', ['M20 11a8 8 0 0 0-14-4L4 9', 'M4 4v5h5', 'M4 13a8 8 0 0 0 14 4l2-2', 'M20 20v-5h-5']],
  time: ['set times', 'Time: starts at its set times', ['M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18', 'M12 7v5l3 2']],
  level: ['tank level', 'Level: starts when its tank is low, stops when it is full', ['M5 3v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V3', 'M5 12q3.5-3 7 0t7 0']],
  hand: ['by hand', 'By hand: never starts by itself', ['M9 12V5a1.5 1.5 0 0 1 3 0v5.5l5 1a2 2 0 0 1 1.6 2.3L18 18a3 3 0 0 1-3 3h-3a3 3 0 0 1-2.5-1.3L5.5 14.5a1.5 1.5 0 0 1 2.3-2L9 14']],
  uv: ['UV cleaning', 'Cleans the day tank\'s water with its UV lamp, at set times', ['M5 8h14v5H5z', 'M2 10.5h3M19 10.5h3', 'M8 16.5l-1 3.5M12 16.5V20M16 16.5l1 3.5M9 5V3M15 5V3']],
  signal: ['sensor', 'Starts by a sensor or an outside signal', ['M3 12h4l3-8l4 16l3-8h4']],
};
const SVG = 'http://www.w3.org/2000/svg';
export function kindIcon(kind) {
  const [, words, paths] = KINDS[kind];
  const n = el('span', `ir-kind is-${kind}`); n.title = words; n.setAttribute('role', 'img'); n.setAttribute('aria-label', words);
  const svg = document.createElementNS(SVG, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  paths.forEach(d => { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); svg.append(p); });
  n.append(svg);
  return n;
}
// the icons of the rows on show, said once at the foot of the clock
export const kindKey = kinds => Object.keys(KINDS).filter(k => kinds.has(k)).map(k => { const s = el('span'); s.append(kindIcon(k), KINDS[k][0]); return s; });

const shift = (day, n) => ymd(addDays(parseYmd(day), n));
export const dayName = day => fmtDate(day, { weekday: 'short' });
const hm = m => { const x = Math.round(m); return `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
const long = s => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
export const pct = m => `${(Math.max(0, Math.min(1440, m)) / 1440) * 100}%`;

// the clock's head: the hours, one label every three
export function hoursRow() {
  const axis = el('div', 'ir-row ir-axis');
  axis.append(el('div', 'ir-label'));
  const ax = el('div', 'ir-track');
  for (let h = 0; h <= 24; h += 3) { const t = el('span', 'ir-hour' + (h === 24 ? ' is-end' : ''), String(h).padStart(2, '0')); t.style.left = pct(h * 60); ax.append(t); }
  axis.append(ax);
  return { axis, ax };
}

// st: { day: 'YYYY-MM-DD' or null (today), month: the calendar's month while it is open } — kept by the page, so its
// automatic re-read (every 30 s) draws the same day, and an open calendar, again
export function dayNav(st, onPick) {
  const nav = el('div', 'pd-ghp-nav ir-daynav');
  const listen = on => ['click', 'keydown'].forEach(t => document[on ? 'addEventListener' : 'removeEventListener'](t, shut));
  function shut(e) {
    if (!nav.isConnected) { listen(false); return; }            // the page was drawn again: the new one listens
    if (e.type === 'keydown' ? e.key !== 'Escape' : e.composedPath().includes(nav)) return;
    st.month = null; paint();
    if (e.type === 'keydown') nav.querySelector('.pd-ghp-date')?.focus();
  }
  const pick = day => { st.day = day && day < farmToday() ? day : null; st.month = null; paint(); onPick(); };
  const button = (cls, text, title, onclick) => { const b = el('button', cls, text); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.onclick = onclick; return b; };

  function calendar(today) {
    const box = el('div', 'pd-ghp-cal'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Choose a day');
    const [y, m] = st.month.split('-').map(Number);
    const move = n => { st.month = ymd(new Date(y, m - 1 + n, 1, 12)).slice(0, 7); paint(); };
    const head = el('div', 'pd-ghp-cal-head');
    const next = button('pd-ghp-step', '›', 'The month after', () => move(1)); next.disabled = st.month >= today.slice(0, 7);
    head.append(button('pd-ghp-step', '‹', 'The month before', () => move(-1)),
      el('b', null, fmtLocalDay(new Date(y, m - 1, 1, 12), { day: undefined, month: 'long', year: 'numeric' })), next);
    const grid = el('div', 'pd-ghp-cal-grid');
    ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach(w => grid.append(el('span', 'wd', w)));
    for (let i = (new Date(y, m - 1, 1, 12).getDay() + 6) % 7; i > 0; i--) grid.append(el('span'));
    for (let i = 1, n = new Date(y, m, 0, 12).getDate(); i <= n; i++) {
      const day = `${st.month}-${String(i).padStart(2, '0')}`, on = day === (st.day || today);
      const b = button('pd-ghp-cell' + (on ? ' sel' : '') + (day === today ? ' today' : ''), String(i), dayName(day), () => pick(day));
      if (on) b.setAttribute('aria-current', 'date');
      b.disabled = day > today;
      grid.append(b);
    }
    box.append(head, grid);
    if (st.day) { const t = el('button', 'btn btn-sm', 'Back to today'); t.type = 'button'; t.onclick = () => pick(null); box.append(t); }
    return box;
  }

  function paint() {
    const today = farmToday(), day = st.day || today;
    const date = button('pd-ghp-date' + (st.day ? ' is-past' : ''), st.day ? dayName(day) : 'Today', 'Choose a day', () => { st.month = st.month ? null : day.slice(0, 7); paint(); });
    date.setAttribute('aria-label', `${st.day ? dayName(day) : 'Today'}: choose a day`);
    date.setAttribute('aria-haspopup', 'dialog'); date.setAttribute('aria-expanded', String(!!st.month));
    date.append(el('span', 'pd-ghp-caret', '▾'));
    const back = button('pd-ghp-step', '‹', 'The day before', () => pick(shift(day, -1)));
    const fwd = button('pd-ghp-step', '›', 'The day after', () => pick(shift(day, 1))); fwd.disabled = !st.day;
    nav.replaceChildren(back, date, fwd);
    if (st.month) nav.append(calendar(today));
    listen(false); if (st.month) listen(true);
  }
  paint();
  return nav;
}

// a sun-cycle program's three periods behind its shots: P1 sunrise ± its shift → 12:00, P2 → sunset ± its shift, P3 → the
// next P1; a period set to no irrigation is marked off (owner, 16 Dec 2026). from, to: the part of the day it was set so
export function periodBands(tr, plan, sun, from = 0, to = 1440) {
  (dayOf(plan, sun)?.periods || []).forEach((q, k) => {
    const a = q.start / 60, b = q.end / 60, off = plan.periods[k].off === null;
    const band = (x0, y0, label) => {
      const x = Math.max(x0, from), y = Math.min(y0, to);
      if (y <= x) return;
      const n = el('div', `ir-period is-p${k + 1}${off ? ' is-off' : ''}`);
      n.style.left = pct(x); n.style.width = `calc(${pct(y)} - ${pct(x)})`;
      n.title = `P${k + 1} ${['morning', 'afternoon', 'night'][k]} ${hm(a)}–${hm(b)}${off ? ' · no irrigation' : ` · ${plan.periods[k].off} min off between shots`}`;
      if (label) n.append(el('span', 'ir-period-tag', `P${k + 1}`));
      tr.append(n);
    };
    if (b > a) band(a, b, true);
    else if (k === 2) { band(a, 1440, true); band(0, b, false); }   // P3 runs over midnight: tonight's piece is tagged
    // (P1 or P2 ending before it starts: shifts that cross 12:00 — not drawn rather than drawn round the clock)
  });
}
// the farm's sunrise and sunset as FarmNet holds them: a line each across every row, and their times in the clock's head
// (owner, 16 Dec 2026)
export function sunLines(tr, sun) {
  if (!sun) return;
  [['rise', sun.rise], ['set', sun.set]].forEach(([k, t]) => {
    const l = el('div', `ir-sunline is-${k}`);
    l.style.left = pct(t / 60); l.title = `${k === 'rise' ? 'sunrise' : 'sunset'} ${hm(t / 60)} (FarmNet)`;
    tr.append(l);
  });
}
export function sunHours(ax, sun, when) {
  if (!sun) return;
  [['rise', '☀', sun.rise], ['set', '☾', sun.set]].forEach(([k, g, t]) => {
    const h = el('span', `ir-hour ir-sunhour is-${k}`, `${g} ${hm(t / 60)}`);
    h.style.left = pct(t / 60); h.title = `${k === 'rise' ? 'sunrise' : 'sunset'} ${when}, as FarmNet holds it`;
    ax.append(h);
  });
}

// now: { programs, params, suns, mixers, cleaners: their ids } as FarmNet gives them at this moment → { records, valveRecs,
// fillRecs: the tanks' fillings by mixer, cleanRecs: the disinfectors' runs, missed: the names of what
// FarmNet did not give, programs: those of that day (irrigation-schedule.js), sun, plan: 'known' | 'before' (no copy that
// old; since: the day of the first) | 'unread' }; throws when the runs themselves were not given.
// Asked of FarmNet every time (the page remembers the days it read): a past day is not kept on this computer.
export async function readDay(farm, centre, now, day) {
  const [runs, kept] = await Promise.all([
    askPast(farm, 'irrigation_records', { id: centre, type: 0, start: shift(day, -DAYS_BEFORE), stop: day }),
    rpc('farmnet_schedule_copies', { p_farm: farm.id, p_centre: centre, p_day: day }, { quiet: true }).catch(() => null)]);
  const records = runs?.record || [], valveRecs = {}, missed = [];
  const plan = !kept ? 'unread' : !kept.since || day < kept.since ? 'before' : 'known';
  const programs = plan === 'known' ? programsOn({ day, kept, ...now })
    : now.programs.map((p, i) => ({ ID: p.ID, NM: String(p.NM ?? '').trim(), valves: valveIdsOf(now.params[i]), cycle: isCycle(now.params[i]),
      on: programOn(now.params[i] || null, now.suns[i]), parts: [], par: now.params[i] || null }));
  const sunNow = now.suns.map(x => (x && !x.e ? sunOf(x.cst, x.en) : null)).find(Boolean);
  const sun = plan === 'known' ? sunOnDay(day, [...(kept.sun || []), ...(sunNow ? [{ at: farmToday(), ...sunNow }] : [])]) : null;
  // one valve after another: asked together, FarmNet once answered one valve's question with another's list (16 Dec 2026).
  // With the day before: a sun cycle's first shot of a day is counted from its last one
  for (const d of valvesToRead(programs, [], records, day)) {
    try { valveRecs[d] = (await askPast(farm, 'irrigation_records', { id: centre, type: 1, devId: d, start: shift(day, -1), stop: day }))?.record || []; }
    catch { missed.push(d); }
  }
  const fillRecs = {};
  for (const d of now.mixers || []) {
    try { fillRecs[d] = (await askPast(farm, 'fert_records', { id: centre, devId: d, start: shift(day, -1), stop: day }))?.record || []; }
    catch { missed.push(`mixer ${d}`); }
  }
  const cleanRecs = {};
  for (const d of now.cleaners || []) {
    try { cleanRecs[d] = (await askPast(farm, 'disi_records', { id: centre, devId: d, start: shift(day, -1), stop: day }))?.record || []; }
    catch { missed.push(`disinfector ${d}`); }
  }
  return { records, valveRecs, fillRecs, cleanRecs, missed, programs, sun, plan, since: kept?.since || null };
}

// data: readDay's. current: FarmNet's programs now; colourFor(a program in full) its recipe's colour; open(program) opens it
// fills: the lines of the tanks' fillings (mixing.js fillRow), each a function given what every line's track carries; cleans: the
// disinfector's, under all the others (cleaning.js cleanRow)
export function dayClock({ current, data, day, colourFor, open, fills = [], cleans = [] }) {
  const box = el('div', 'ir-clock is-day');
  const { axis, ax } = hoursRow();
  sunHours(ax, data.sun, 'that day');
  box.append(axis);
  const progs = data.programs;
  const read = d => dayOfRecords({ programs: progs, params: [], ons: progs.map(p => p.on), records: data.records, valveRecs: data.valveRecs, day: d });
  const rows = read(day), before = read(shift(day, -1));
  let planned = false, cycles = false;
  const kinds = new Set();
  fills.forEach(draw => { const r = draw(tr => sunLines(tr, data.sun)); kinds.add(r.dataset.kind); box.append(r); });
  rows.forEach(x => {
    const prog = x.id === null ? null : progs.find(q => q.ID === x.id);
    const p = prog && !prog.gone ? current.find(q => Number(q.ID) === Number(x.id)) : null;
    const shots = [...(before.find(y => y.id !== null && y.id === x.id)?.bars || []).map(s => ({ ...s, a: s.a - 1440 })), ...x.bars].filter(s => s.kind === 'shot');
    const set = prog ? plannedOn(prog, data.sun, shots, day) : { marks: [], bands: [], unknown: false };
    // a cycle program plans nothing while its run records show it off (irrigation-schedule.js offSpans)
    if (prog?.cycle) { const off = offSpans(data.records, prog.names, day); set.marks = set.marks.filter(s => !off.some(([a, b]) => s.a >= a && s.a < b)); }
    planned = planned || set.marks.length > 0; cycles = cycles || set.bands.length > 0;
    const row = el('div', 'ir-row is-open' + (p ? '' : ' is-gone') + (x.bars.length || set.marks.length || set.unknown ? '' : ' is-off'));
    const par = prog ? [...prog.parts].reverse().find(q => q.par)?.par || prog.par : null;
    const c = par ? colourFor(par) : 'var(--text-faint)';
    row.style.setProperty('--rc', c);
    row.style.setProperty('--rc-done', c === 'var(--text-faint)' ? 'var(--accent)' : c);
    if (p) {
      row.dataset.pid = String(p.ID);
      row.tabIndex = 0; row.setAttribute('role', 'button'); row.setAttribute('aria-label', `${x.name}: see it in full, as it is set now`);
      row.onclick = () => open(p);
      row.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(p); } };
    }
    const lab = el('div', 'ir-label');
    const water = x.bars.filter(s => s.kind !== 'on'), first = water[0], last = water[water.length - 1];
    // a timer program's starts are fixed: fewer runs than starts is said; a cycle's depend on the shots before
    const of = prog && !prog.cycle && x.runs && set.marks.length > x.runs ? ` of ${set.marks.length} planned` : '';
    const kind = par ? kindOf(par) : p ? kindOf(null, p.MD) : null, title = el('b', null, x.name || '—');
    if (kind) { kinds.add(kind); title.prepend(kindIcon(kind)); }
    // a program FarmNet no longer has (deleted, or a name no program carries now) is marked old (owner, 23 Dec 2026)
    const old = !p && !(x.id === null && x.manual);
    if (old) {
      const t = el('span', 'pill ir-old', 'old');
      t.title = x.id === null ? 'No program on FarmNet has this name now: deleted, or renamed where Naked Heart did not see it' : 'Deleted on FarmNet since';
      title.append(t);
    }
    lab.append(title,
      el('span', 'hint', x.runs ? [`${x.runs} × water${of}`, `${long(x.secs)} in all`, x.volume > 0 ? `${fmtNum(x.volume, 2)} m³` : ''].filter(Boolean).join(' · ')
        : x.bars.length ? 'was on, no shot listed' : set.marks.length ? 'planned, did not run' : 'did not run'),
      el('span', 'hint', x.runs > 1 ? `first ${hm(first.a)}, last ${hm(last.a)}` : x.runs ? `at ${hm(first.a)}` : ''));
    let note = x.id === null ? (x.manual ? 'started by hand' : '')
      : !p ? '' : String(p.NM ?? '').trim() !== x.name ? `now "${p.NM}"` : x.ranAs.length ? `ran as "${x.ranAs.join('", "')}"` : '';
    if (set.unknown) note = [note, prog.parts.some(q => !q.unknown) ? 'plan known for part of the day' : 'plan not known'].filter(Boolean).join(' · ');
    if (note) { const n = el('span', 'hint', note); n.title = note; lab.append(n); }
    const tr = el('div', 'ir-track');
    if (data.sun) set.bands.forEach(b => periodBands(tr, b.plan, data.sun, b.a, b.b));
    set.marks.forEach(s => {
      const d = el('div', 'ir-plan');
      d.style.left = pct(s.a); d.style.width = `max(4px, calc(${pct(s.a + s.secs / 60)} - ${pct(s.a)}))`;
      d.title = `planned ${hm(s.a)} · ${long(s.secs)}${s.why ? ` · ${s.why}` : ''}`;
      tr.append(d);
    });
    x.bars.forEach(s => {
      const d = el('div', s.kind === 'on' ? 'ir-plan' : 'ir-done');
      d.style.left = pct(s.a); d.style.width = s.kind === 'on' ? '3px' : `max(3px, calc(${pct(s.b)} - ${pct(s.a)}))`;
      const vol = s.vol > 0 ? ` · ${fmtNum(s.vol, 2)} m³` : '';
      d.title = s.kind === 'run' ? `ran ${hm(s.a)}–${hm(s.b)} · ${long(s.secs)}${vol}`
        : s.kind === 'shot' ? `shot ${hm(s.a)} · ${Math.round(s.secs)} s · ${s.valves.join(', ') || 'valve'}`
          : `the program was on ${hm(s.a)}–${hm(s.b)}${vol}; FarmNet lists none of its shots`;
      tr.append(d);
    });
    sunLines(tr, data.sun);
    row.append(lab, tr);
    box.append(row);
  });
  cleans.forEach(draw => { const r = draw(tr => sunLines(tr, data.sun)); kinds.add(r.dataset.kind); box.append(r); });
  const say = t => box.append(el('div', 'hint', t));
  if (!rows.some(x => x.bars.length)) say(`FarmNet lists no irrigation on ${dayName(day)}.`);
  if (data.missed.length) say('FarmNet did not give every record of this day: some shots, fillings or cleanings may be missing.');
  if (data.plan === 'unread') say('What was planned that day could not be read: only what ran is shown.');
  if (data.plan === 'before') say(data.since ? `What was planned is known from ${dayName(data.since)} on, when Naked Heart began to keep it.` : 'Naked Heart has kept no copy of these programs yet: what was planned that day is not known.');
  const key = el('div', 'ir-key hint'), sw = (cls, t) => { const s = el('span'); s.append(el('i', cls), t); return s; };
  if (planned) key.append(sw('ir-plan', 'planned, as it was set that day'));
  key.append(sw('ir-done', 'watered (FarmNet\'s records)'), ...kindKey(kinds));
  if (cycles) key.append(sw('ir-period', 'P1 · P2 · P3 (sun cycle)'));
  if (data.sun) key.append(sw('ir-sunline', 'sunrise · sunset'));
  if (planned) key.append(el('span', null, 'A change made on FarmNet\'s own screen is not known here.'));
  box.append(key);
  return box;
}
