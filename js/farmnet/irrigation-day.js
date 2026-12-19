// FarmNet › Irrigation, the day on show (owner, 19 Dec 2026: "an easy small menu to change the day, arrow left and right and
// in the middle the possibility to open a calendar … by default stay on today, no more vertical space").
//   dayNav      ‹ Today ▾ ›, at the right end of the programs' line; its calendar opens over the page
//   readDay     a past day's records from FarmNet: the runs, then the openings of the cycle programs' valves
//   dayClock    that day on the 24-hour clock: what ran, not what was planned — FarmNet keeps a program as it is set now,
//               not as it was that day. A row opens its program; On/Off and Water now are not there, they act now.
import { el, addDays, farmToday, fmtDate, fmtLocalDay, fmtNum, parseYmd, ymd } from '../ui.js';
import { askPast } from './shell.js';
import { DAYS_BEFORE, dayOfRecords, valvesToRead } from './irrigation-records.js';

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

// → { records, valveRecs, missed: the names of what FarmNet did not give }; throws when the runs themselves were not given.
// Asked of FarmNet every time (the page remembers the days it read): a past day is not kept on this computer.
export async function readDay(farm, centre, programs, params, day) {
  const runs = await askPast(farm, 'irrigation_records', { id: centre, type: 0, start: shift(day, -DAYS_BEFORE), stop: day });
  const records = runs?.record || [], valveRecs = {}, missed = [];
  // one valve after another: asked together, FarmNet once answered one valve's question with another's list (16 Dec 2026)
  for (const d of valvesToRead(programs, params, records, day)) {
    try { valveRecs[d] = (await askPast(farm, 'irrigation_records', { id: centre, type: 1, devId: d, start: day, stop: day }))?.record || []; }
    catch { missed.push(d); }
  }
  return { records, valveRecs, missed };
}

// colourFor(program's number) its recipe's colour now; open(program) opens it
export function dayClock({ programs, params, ons, data, day, colourFor, open }) {
  const box = el('div', 'ir-clock is-day');
  box.append(hoursRow().axis);
  const rows = dayOfRecords({ programs, params: params.map(p => p?.v || null), ons, day, ...data });
  rows.forEach(x => {
    const p = x.id === null ? null : programs.find(q => q.ID === x.id);
    const row = el('div', 'ir-row is-open' + (p ? '' : ' is-gone') + (x.bars.length ? '' : ' is-off'));
    const c = p ? colourFor(p.ID) : 'var(--text-faint)';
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
    lab.append(el('b', null, x.name || '—'),
      el('span', 'hint', x.runs ? [`${x.runs} × water`, `${long(x.secs)} in all`, x.volume > 0 ? `${fmtNum(x.volume, 2)} m³` : ''].filter(Boolean).join(' · ') : x.bars.length ? 'was on, no shot listed' : 'did not run'),
      el('span', 'hint', x.runs > 1 ? `first ${hm(first.a)}, last ${hm(last.a)}` : x.runs ? `at ${hm(first.a)}` : ''));
    if (!p) lab.append(el('span', 'hint', x.manual ? 'started by hand' : 'no program has this name now'));
    const tr = el('div', 'ir-track');
    x.bars.forEach(s => {
      const d = el('div', s.kind === 'on' ? 'ir-plan' : 'ir-done');
      d.style.left = pct(s.a); d.style.width = s.kind === 'on' ? '3px' : `max(3px, calc(${pct(s.b)} - ${pct(s.a)}))`;
      const vol = s.vol > 0 ? ` · ${fmtNum(s.vol, 2)} m³` : '';
      d.title = s.kind === 'run' ? `ran ${hm(s.a)}–${hm(s.b)} · ${long(s.secs)}${vol}`
        : s.kind === 'shot' ? `shot ${hm(s.a)} · ${Math.round(s.secs)} s · ${s.valves.join(', ') || 'valve'}`
          : `the program was on ${hm(s.a)}–${hm(s.b)}${vol}; FarmNet lists none of its shots`;
      tr.append(d);
    });
    row.append(lab, tr);
    box.append(row);
  });
  if (!rows.some(x => x.bars.length)) box.append(el('div', 'hint', `FarmNet lists no irrigation on ${dayName(day)}.`));
  if (data.missed.length) box.append(el('div', 'hint', 'FarmNet did not give every valve\'s record for this day: some shots may be missing.'));
  const key = el('div', 'ir-key hint'), k = el('span');
  k.append(el('i', 'ir-done'), 'watered (FarmNet\'s records)');
  key.append(k, el('span', null, 'What was planned that day is not kept by FarmNet.'));
  box.append(key);
  return box;
}
