// FarmNet › Irrigation, the day on show (owner, 19 Dec 2026: "an easy small menu to change the day, arrow left and right and
// in the middle the possibility to open a calendar … by default stay on today, no more vertical space").
//   dayNav      ‹ Today ▾ ›, at the right end of the programs' line; its calendar opens over the page
//   readDay     a past day's records from FarmNet (the runs, then their valves' openings) and, from the copies Naked Heart
//               keeps before every change, how the programs were set that day (irrigation-schedule.js)
//   programsNow, dayClock   any day, today too, on the same 24-hour clock (owner, 24 Dec 2026): on each program's line the whole
//               day its last saved settings make, and over it the real shots: its own, those started by hand, and what another
//               program gave through its valves. The two are never bent to each other; the planned day is FarmNet's own way of
//               running all of them together, with its waiting and its restarts (irrigation-schedule.js plannedDay). A row opens its program as it is set now.
//               In the order of the bays, the bay's number at the left; a bay with no program on has an empty line; what fills and
//               cleans the tanks is under them, apart (owner, 24 Dec 2026)
import { el, addDays, farmToday, fmtDate, fmtLocalDay, fmtNum, parseYmd, ymd } from '../ui.js';
import { rpc } from '../api.js';
import { askPast } from './shell.js';
import { DAYS_BEFORE, cleanSources, dayOfRecords, isCycle, joinSignals, kindOf, logOf, signalHalves, valveIdsOf, valveNames, valvesToRead, withSignals } from './irrigation-records.js';
import { busyOn, plannedDay, programsOn, restartsOf, sunOnDay } from './irrigation-schedule.js';
import { dayOf, programOn, sunOf } from './windows-plan.js';
import { placeOf } from './bays.js';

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
const kindKey = kinds => Object.keys(KINDS).filter(k => kinds.has(k)).map(k => { const s = el('span'); s.append(kindIcon(k), KINDS[k][0]); return s; });

const shift = (day, n) => ymd(addDays(parseYmd(day), n));
export const dayName = day => fmtDate(day, { weekday: 'short' });
const hm = m => { const x = Math.round(m); return `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
const long = s => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);
export const pct = m => `${(Math.max(0, Math.min(1440, m)) / 1440) * 100}%`;

// the clock's head: the hours, one label every three
function hoursRow() {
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
// next P1; a period set to no irrigation is marked off (owner, 16 Dec 2026)
function periodBands(tr, plan, sun) {
  (dayOf(plan, sun)?.periods || []).forEach((q, k) => {
    const a = q.start / 60, b = q.end / 60, off = plan.periods[k].off === null;
    const band = (x, y, label) => {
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
function sunLines(tr, sun) {
  if (!sun) return;
  [['rise', sun.rise], ['set', sun.set]].forEach(([k, t]) => {
    const l = el('div', `ir-sunline is-${k}`);
    l.style.left = pct(t / 60); l.title = `${k === 'rise' ? 'sunrise' : 'sunset'} ${hm(t / 60)} (FarmNet)`;
    tr.append(l);
  });
}
function sunHours(ax, sun, when) {
  if (!sun) return;
  [['rise', '☀', sun.rise], ['set', '☾', sun.set]].forEach(([k, g, t]) => {
    const h = el('span', `ir-hour ir-sunhour is-${k}`, `${g} ${hm(t / 60)}`);
    h.style.left = pct(t / 60); h.title = `${k === 'rise' ? 'sunrise' : 'sunset'} ${when}, as FarmNet holds it`;
    ax.append(h);
  });
}

// the programs as FarmNet gives them now, in the form of irrigation-schedule.js programsOn's; since: when each was switched on
// today, minutes by program number (irrigation-records.js switchedOnToday)
// changed: the programs changed today (irrigation-records.js changedToday)
export const programsNow = ({ programs, params, suns }, since = {}, changed = new Set()) => programs.map((p, i) => ({ ID: p.ID, NM: String(p.NM ?? '').trim(),
  valves: valveIdsOf(params[i]), cycle: isCycle(params[i]), on: programOn(params[i] || null, suns[i]), since: since[p.ID] ?? null, until: null, changed: changed.has(Number(p.ID)),
  set: { par: params[i] || null, cst: suns[i]?.cst, en: suns[i]?.en, unknown: !params[i] || !!suns[i]?.e } }));

// now: { programs, params, suns, mixers, cleaners: their ids } as FarmNet gives them at this moment → { records, valveRecs,
// fillRecs: the tanks' fillings by mixer, cleanRecs: the disinfectors' runs, unread: the valves not given, missed: is anything
// missing, programs: those of that day (irrigation-schedule.js), sun, plan: 'known' | 'before' (no copy that old; since: the day
// of the first) | 'unread' }; throws when the runs themselves were not given. had: the same day as read before: what FarmNet does
// not give this time is taken from there. Not kept on this computer: the page remembers the days it read.
export async function readDay(farm, centre, now, day, had = null) {
  const [runs, kept] = await Promise.all([
    askPast(farm, 'irrigation_records', { id: centre, type: 0, start: shift(day, -DAYS_BEFORE), stop: day }),
    rpc('farmnet_schedule_copies', { p_farm: farm.id, p_centre: centre, p_day: day }, { quiet: true }).catch(() => null)]);
  const records = runs?.record || [];
  const plan = !kept ? 'unread' : !kept.since || day < kept.since ? 'before' : 'known';
  const madeLater = new Set((kept?.made || []).filter(m => m.at.slice(0, 10) > day).map(m => Number(m.object_id)));
  const programs = plan === 'known' ? programsOn({ day, kept, ...now })
    : programsNow(now).filter(p => !madeLater.has(Number(p.ID))).map(p => ({ ...p, set: { par: p.set.par, unknown: true } }));
  const sunNow = now.suns.map(x => (x && !x.e ? sunOf(x.cst, x.en) : null)).find(Boolean);
  const sun = plan === 'known' ? sunOnDay(day, [...(kept.sun || []), ...(sunNow ? [{ at: farmToday(), ...sunNow }] : [])]) : null;
  // a program whose settings FarmNet did not give: its valves are not known, nor its shots
  let missed = programs.some(p => !p.set.par) || now.suns.some(x => x?.e);
  // one after another: asked together, FarmNet once answered one valve's question with another's list (16 Dec 2026)
  const each = async (ids, before, get) => {
    const out = {};
    for (const d of ids) {
      const v = await get(d).catch(() => null) ?? before?.[d];
      if (v) out[d] = v; else missed = true;
    }
    return out;
  };
  const listOf = action => async d => (await askPast(farm, action, { id: centre, devId: d, start: shift(day, -1), stop: day }))?.record || [];
  const valves = valvesToRead(programs, [], records, day, programs.map(p => p.on));
  const valveRecs = await each(valves, had?.valveRecs, async d => logOf(await askPast(farm, 'irrigation_records', { id: centre, type: 1, devId: d, start: day, stop: day }), d));
  // the log lacks a cycle's openings when FarmNet lost its run: they are in the valves' signal
  // (and a disinfector's lost run in its lamp's)
  const heard = [...valves.map(d => `1/${centre}/0/${d}/2`), ...now.cleaners.flatMap(d => cleanSources(centre, d))];
  const asked = async () => { const out = []; for (const half of signalHalves(day)) out.push(await askPast(farm, 'source_history', { srcId: heard.join(','), ...half })); return joinSignals(out); };
  const signals = heard.length ? await asked().catch(() => null) ?? had?.signals : null;
  if (heard.length && !signals) missed = true;
  const fillRecs = await each(now.mixers, had?.fillRecs, listOf('fert_records'));
  const cleanRecs = await each(now.cleaners, had?.cleanRecs, listOf('disi_records'));
  return { records, valveRecs: withSignals(valveRecs, signals, valveNames(programs.map(p => p.set.par)), day, 1440), signals, fillRecs, cleanRecs, unread: valves.filter(d => !valveRecs[d]), missed, programs, sun, plan, since: kept?.since || null };
}

// data: readDay's, or today's in the same form: { records, valveRecs, unread, programs: programsNow's, sun, missed: false, plan:
// 'known', hands, open: as dayOfRecords asks, fillRecs as readDay's, noRuns: the runs were not given }. now: minutes, today only. current: FarmNet's programs now; colourFor(a program in
// full, or null, its row of current) its recipe's colour; open(program, the minute pressed, today only) opens it; words(program) →
// { what: its recipe and valves, next }, today only.
// fills: the lines of the tanks' fillings (mixing.js fillRow), each a function given what every line's track carries; cleans: the
// disinfector's, under them (cleaning.js cleanRow). places: the centre's bays in order (bays.js placesOf), none: FarmNet's own order;
// add(place): a new program for an empty bay, today only and only for who may
export function dayClock({ current, data, day, now = null, colourFor, open, words, fills = [], cleans = [], places = [], add = null }) {
  const box = el('div', 'ir-clock' + (now === null ? ' is-day' : '') + (places.length ? ' has-bays' : '')), { axis, ax } = hoursRow(), kinds = new Set(), shown = new Set();
  sunHours(ax, data.sun, now === null ? 'that day' : 'today');
  box.append(axis);
  const progs = data.programs;
  const rows = dayOfRecords({ programs: progs, params: [], ons: progs.map(p => p.on), records: data.records, valveRecs: data.valveRecs, day, now, hands: data.hands, open: data.open });
  const restarts = restartsOf({ programs: progs, records: data.records, bars: new Map(rows.filter(x => x.id !== null).map(x => [x.id, x.bars])), sun: data.sun, day });
  const planned = plannedDay(progs, data.sun, day, { restarts, busy: busyOn({ rows, programs: progs, fills: data.fillRecs, day, now }) });
  const over = tr => {
    sunLines(tr, data.sun);
    restarts.forEach(m => { shown.add('restart'); const n = el('div', 'ir-restart'); n.style.left = pct(m); n.title = `FarmNet restarted about ${hm(m)}: every cycle that was on began again with an irrigation`; tr.append(n); });
    if (now !== null) { const n = el('div', 'ir-now'); n.style.left = pct(now); n.title = `now, ${hm(now)}`; tr.append(n); }
  };
  const lines = draws => draws.forEach(draw => { const r = draw(over); kinds.add(r.dataset.kind); box.append(r); });
  const lined = [], rank = at => (at ? at.at : places.length);       // every line with its place: [{ at, node }]
  const bayTag = (word, say) => { const n = el('span', 'ir-bay', word); n.title = say; return n; };
  rows.forEach(x => {
    const prog = x.id === null ? null : progs.find(q => q.ID === x.id);
    const p = prog && !prog.gone ? current.find(q => Number(q.ID) === Number(x.id)) : null;
    const set = prog ? planned.get(prog.ID) : { marks: [], plan: null, unknown: false }, par = prog?.set.par || null;
    const unread = !!prog && (!par || prog.valves.some(v => data.unread.includes(v)) || (!!data.noRuns && !prog.cycle));
    // under the others, folded: today a program that is off, a past day one with nothing to show
    const idle = now !== null ? !!prog && !prog.on : !x.bars.length && !set.marks.length && !unread && !(set.unknown && data.plan === 'known');
    const row = el('div', 'ir-row is-open' + (p ? '' : ' is-gone') + (idle ? ' is-off' : ''));
    const c = colourFor(par, p), kind = par || p ? kindOf(par, p?.MD) : null, tr = el('div', 'ir-track');
    row.style.setProperty('--rc', c);
    // what was watered stands out: its recipe's colour, or the accent for a program with no recipe (owner, 16 Dec 2026)
    row.style.setProperty('--rc-done', c === 'var(--text-faint)' ? 'var(--accent)' : c);
    if (p) {
      row.dataset.pid = String(p.ID);
      row.tabIndex = 0; row.setAttribute('role', 'button'); row.setAttribute('aria-label', `${x.name}: see it in full${now === null ? ', as it is set now' : ''}`);
      // today the time pressed on the clock is offered for a new start
      row.onclick = e => { const r = tr.getBoundingClientRect(); open(p, now !== null && r.width && e.clientX >= r.left && e.clientX <= r.right ? ((e.clientX - r.left) / r.width) * 1440 : undefined); };
      row.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(p); } };
    }
    // a run no program has the name of now stands where its water went
    const at = placeOf(places, prog ? prog.valves : x.bars.flatMap(b => b.on));
    const lab = el('div', 'ir-label'), title = el('b', null, x.name || '—');
    title.title = x.name;
    if (kind) { kinds.add(kind); title.prepend(kindIcon(kind)); }
    // a program FarmNet no longer has (deleted, or a name no program carries now) is marked old (owner, 23 Dec 2026)
    if (!p && !x.manual) {
      const t = el('span', 'pill ir-old', 'old');
      t.title = x.id === null ? 'No program on FarmNet has this name now: deleted, or renamed where Naked Heart did not see it' : 'Deleted on FarmNet since';
      title.append(t);
    }
    const w = now !== null && p ? words(p) : null, ran = ranOf(x, prog, set, { unread, past: now === null });
    const switched = [prog?.since != null ? `switched on ${hm(prog.since)}` : '', prog?.until != null ? `switched off ${hm(prog.until)}` : ''].filter(Boolean).join(', ');
    lab.append(title, ...(w ? [w.what, ran, [set.unknown ? 'plan not known' : '', w.next].filter(Boolean).join(' · ')] : [ran, [switched, set.unknown ? 'plan not known' : ''].filter(Boolean).join(' · '), nameNow(x, p)]).filter(Boolean).map(t => { const n = el('span', 'hint', t); n.title = t; return n; }));

    if (set.plan) { periodBands(tr, set.plan, data.sun); shown.add('period'); }
    const put = (cls, a, b, least, say) => { const d = el('div', cls); d.style.left = pct(a); d.style.width = `max(${least}px, calc(${pct(b)} - ${pct(a)}))`; d.title = say; tr.append(d); };
    set.marks.forEach(s => { shown.add('plan'); put('ir-plan', s.a, Math.min(1440, s.a + s.secs / 60), 3, `planned ${hm(s.a)} · ${long(s.secs)}${s.why ? ` · ${s.why}` : ''}${s.wait >= 60 ? ` · waits ${long(s.wait)} for its turn` : ''}`); });
    const shot = (s, other) => {
      const how = [s.hand ? 'hand' : '', other ? 'other' : ''].filter(Boolean);   // both: ▶ in outline
      shown.add(how.join('-') || 'done');
      s.pieces.forEach(([a, b]) => put(['ir-done', ...how.map(h => `is-${h}`)].join(' '), a, b, 5, [`watered ${hm(a)}–${hm(b)}`, `${s.signal ? 'about ' : ''}${long((b - a) * 60)}`, s.vol > 0 ? `${fmtNum(s.vol, 2)} m³` : '', s.valves.join(', '),
        s.hand ? 'started by hand' : '', other ? (s.by ? `by "${s.by}"` : 'FarmNet does not say by which program') : ''].filter(Boolean).join(' · ')));
    };
    x.others.forEach(s => shot(s, true));
    x.bars.forEach(s => shot(s, false));
    if (places.length) lab.prepend(bayTag(at?.word ?? (prog && (!par || prog.valves.length) ? '?' : '–'), at ? `Bay ${at.word}` : prog && !par ? 'FarmNet did not give its settings: its bay is not known' : prog?.valves.length ? 'Its valve has no bay yet: set it in Valves and bays, below' : 'It has no valve yet'));
    over(tr);
    row.append(lab, tr);
    lined.push({ at: rank(at), node: row, on: !!p && !idle, valves: prog?.valves || [], unknown: !!p && !par });
  });
  // a bay is said empty only when the valves of every program are known
  if (now !== null && !lined.some(l => l.unknown)) places.forEach((place, i) => {
    const here = lined.filter(l => l.valves.some(d => place.valves.some(v => v.id === d)));
    if (here.some(l => l.on)) return;
    const row = el('div', 'ir-row is-empty'), lab = el('div', 'ir-label'), tr = el('div', 'ir-track');
    lab.append(bayTag(place.word, `Bay ${place.word}`), el('b', null, place.name), el('span', 'hint', here.length ? `none on · ${here.length} off` : 'no program'));
    over(tr);
    if (add && place.use) { const b = add(place); b.classList.add('ir-add'); lab.append(b); }
    row.append(lab, tr);
    lined.push({ at: i, node: row, valves: [] });
  });
  lined.map((l, i) => [l, i]).sort(([a, i], [b, j]) => a.at - b.at || i - j).forEach(([l]) => box.append(l.node));
  if (fills.length || cleans.length) box.append(el('div', 'cx-kind-label ir-group ir-special', fills.length && cleans.length ? 'Tank and cleaning' : fills.length ? 'Tank' : 'Cleaning'));
  lines(fills);
  lines(cleans);

  const key = el('div', 'ir-key hint');
  [['plan', 'ir-plan', 'planned, as last saved'], ['done', 'ir-done', 'watered'], ['hand', 'ir-done is-hand', 'started by hand'], ['other', 'ir-done is-other', 'its valve, by another program'],
    ['hand-other', 'ir-done is-hand is-other', 'its valve, by hand from another program'],
    ['restart', 'ir-restart', 'FarmNet restarted'],
    ['period', 'ir-period', 'P1 · P2 · P3 (sun cycle)']].forEach(([k, cls, t]) => { if (shown.has(k)) { const n = el('span'); n.append(el('i', cls), t); key.append(n); } });
  key.append(...kindKey(kinds));
  box.append(key);
  const say = t => box.append(el('div', 'hint', t));
  if (now !== null && !current.length) say('FarmNet lists no irrigation program.');
  if (now === null && !rows.some(x => x.bars.length)) say(data.missed ? `No irrigation read on ${dayName(day)}.` : `FarmNet lists no irrigation on ${dayName(day)}.`);
  if (data.missed) say('FarmNet did not give every record of this day: some shots, fillings or cleanings may be missing.');
  if (data.plan === 'unread') say('What was planned that day could not be read: only what ran is shown.');
  if (data.plan === 'before') say(data.since ? `What was planned is known from ${dayName(data.since)} on, when Naked Heart began to keep it.` : 'Naked Heart has kept no copy of these programs yet: what was planned that day is not known.');
  return box;
}

// what a program watered, in one line. x: its row of dayOfRecords; set: its planned day
function ranOf(x, prog, set, { unread, past }) {
  const own = x.runs - x.byHand;
  // a timer program's starts are fixed: fewer runs than starts is said once the day is over; a cycle's depend on the shots before
  const of = past && prog && !prog.cycle && own && set.marks.length > own ? ` of ${set.marks.length}` : '';
  const since = !past && prog?.since != null ? ` since ${hm(prog.since)}` : '';
  // (today a cycle's water is not known yet: FarmNet gives it when the run closes)
  if (x.runs) return [[own ? `${own}${of} ×` : '', x.byHand ? `${x.byHand} by hand` : ''].filter(Boolean).join(' + ') + since, long(x.secs), x.volume > 0 && (past || !x.cycle) ? `${fmtNum(x.volume, 2)} m³` : ''].filter(Boolean).join(' · ');
  if (unread) return 'its shots could not be read';
  if (x.bars.length) return prog?.valves.length ? 'was on, no shot listed' : 'was on, its valves are not known';
  return past ? (set.marks.length ? 'planned, did not run' : 'did not run') : prog && !prog.on ? 'no water today' : `no water yet${since || ' today'}`;
}
const nameNow = (x, p) => (x.id === null ? (x.manual ? 'started by hand' : '') : p && String(p.NM ?? '').trim() !== x.name ? `now "${p.NM}"` : x.ranAs.length ? `ran as "${x.ranAs.join('", "')}"` : '');
