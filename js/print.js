// Print the day and the week (D6, improvements 17 Dec 2026): a print layout of the Tasks board (one page per person) and
// of the harvest list, for the workers without a phone and the board at the packing table.
//
// How: the sheet is built in a hidden container (#fbc-print, display none on screen); while it prints, the page's other
// content is hidden by @media print (the CSS is in docs/tests/heart-test-2026-12-17/css-feat.css, for styles.css) and the
// container is shown. Nothing is changed in the pages. The container is emptied when printing ends.
//
//   printTasks({ farm, from, to, tasks?, people?, title? })   → number of pages (people), 0 when there is nothing to print
//     from, to: 'YYYY-MM-DD' (the day on screen is from = to). tasks: the board's tasks (labour_week's `tasks`, with
//     date, title, workers [{id,name}], due_time, slot, area, crop, minutes, status, priority, positions); without them
//     the weeks that cover from..to are read with labour_week, as the Tasks board reads them.
//   printHarvestList({ farm, data?, days?, title? })          → number of rows, 0 when there is nothing to print
//     data: harvest_overview's answer (the Harvest page has it); without it the current month is read. The list is the
//     batches still standing whose harvest is due within `days` (default 7) or late, soonest first, with a column to
//     write the kg cut on paper.
import { rpc } from './api.js';
import { el, ymd, parseYmd, addDays, mondayOf, farmToday, farmDate, toast, shortDay, fmtDate, fmtDateTime, fmtNum } from './ui.js';

const HOST = 'fbc-print';
const SLOT = { am: 'Morning', pm: 'Afternoon', any: 'Anytime' };
const hhmm = t => String(t || '').slice(0, 5);
const hrs = m => fmtNum(Number(m) / 60, 1);
const longDay = s => fmtDate(s, { weekday: 'long', month: 'long' });
const slotOf = t => SLOT[t.slot] ? t.slot : (t.due_time ? (t.due_time < '12:00' ? 'am' : 'pm') : 'any');

function host() {
  let h = document.getElementById(HOST);
  if (!h) { h = el('div'); h.id = HOST; h.setAttribute('aria-hidden', 'true'); document.body.append(h); }
  h.textContent = '';
  return h;
}

// Print the sheet in `h`, then put everything back. afterprint is the end; a timer is the fallback for a browser that
// never says it (the sheet stays out of the way anyway: it is display none outside @media print).
function printNow(h) {
  document.body.classList.add('fbc-printing');
  let done = false;
  const end = () => {
    if (done) return; done = true;
    document.body.classList.remove('fbc-printing');
    removeEventListener('afterprint', end);
    h.textContent = '';
  };
  addEventListener('afterprint', end);
  // let the sheet be laid out before the dialog opens
  requestAnimationFrame(() => setTimeout(() => {
    try { window.print(); } catch { /* no print available */ }
    setTimeout(end, 60000);
    if (!('onafterprint' in window)) end();
  }, 50));
}

const head = (h, title, sub) => {
  const d = el('div', 'pr-head');
  d.append(el('h1', null, title), el('div', 'pr-sub', sub));
  return d;
};

// ── the Tasks board ────────────────────────────────────────────────────────
export async function printTasks({ farm, from, to, tasks, people, title } = {}) {
  from = from || farmToday(); to = to || from;
  if (!tasks) {
    const got = [];
    for (let m = mondayOf(parseYmd(from)); m <= parseYmd(to); m = addDays(m, 7)) {
      // eslint-disable-next-line no-await-in-loop
      got.push(await rpc('labour_week', { p_farm: farm.id, p_week: ymd(m) }));
    }
    const seen = new Set();
    tasks = got.flatMap(g => g?.tasks || []).filter(t => !seen.has(t.id) && seen.add(t.id));
    people = people || (got[0]?.board_order || []);
  }
  const rows = tasks.filter(t => t.date >= from && t.date <= to && t.status !== 'skipped');
  if (!rows.length) { toast('No tasks to print in this period'); return 0; }

  // one page per person: a task with two people is on both pages; what nobody has yet is on the last page
  const by = new Map();
  rows.forEach(t => {
    const ws = (t.workers || []).length ? t.workers : [{ id: '', name: 'Not assigned yet' }];
    ws.forEach(w => { if (!by.has(w.id)) by.set(w.id, { name: w.name, tasks: [] }); by.get(w.id).tasks.push(t); });
  });
  const order = [...(people || [])];
  const ids = [...by.keys()].filter(i => i !== '').sort((a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || by.get(a).name.localeCompare(by.get(b).name);
  });
  if (by.has('')) ids.push('');

  const h = host();
  const period = from === to ? longDay(from) : `${shortDay(from)} – ${shortDay(to)}`;
  ids.forEach(id => {
    const p = by.get(id);
    const page = el('section', 'pr-page');
    const mins = p.tasks.reduce((a, t) => a + Number(t.minutes || 0), 0);
    page.append(head(h, title || `${p.name}`, `${farm?.name ? farm.name + ' · ' : ''}${period} · ${p.tasks.length} task${p.tasks.length === 1 ? '' : 's'} · ${hrs(mins)} h planned`));
    const days = [...new Set(p.tasks.map(t => t.date))].sort();
    days.forEach(d => {
      const day = el('div', 'pr-day');
      day.append(el('h2', null, longDay(d)));
      const list = p.tasks.filter(t => t.date === d)
        .sort((a, b) => (hhmm(a.due_time) || '99').localeCompare(hhmm(b.due_time) || '99') || String(a.title).localeCompare(b.title));
      const tb = el('table', 'pr-table');
      list.forEach(t => {
        const tr = el('tr');
        const box = el('td', 'pr-box', t.status === 'done' ? '☑' : '☐');
        const when = el('td', 'pr-when', hhmm(t.due_time) || SLOT[slotOf(t)]);
        const what = el('td', 'pr-what');
        what.append(el('b', null, t.title));
        const sub = [t.area, t.crop, (t.positions || []).map(x => x.code).join(' ')].filter(Boolean).join(' · ');
        if (sub) what.append(el('div', 'pr-small', sub));
        const others = (t.workers || []).filter(w => w.id !== id).map(w => w.name);
        if (others.length) what.append(el('div', 'pr-small', 'With ' + others.join(', ')));
        const len = el('td', 'pr-len', t.minutes ? hrs(t.minutes) + ' h' : '');
        const pr = el('td', 'pr-prio', t.priority === 'critical' ? '‼' : t.priority === 'high' ? '▲' : '');
        tr.append(box, when, what, len, pr);
        tb.append(tr);
      });
      day.append(tb); page.append(day);
    });
    page.append(el('div', 'pr-foot', `Printed ${fmtDateTime(Date.now())} · Naked Heart`));
    h.append(page);
  });
  printNow(h);
  return ids.length;
}

// ── the harvest list ───────────────────────────────────────────────────────
export async function printHarvestList({ farm, data, days = 7, title } = {}) {
  if (!data) {
    const t = farmDate();
    data = await rpc('harvest_overview', { p_farm: farm.id, p_from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)),
      p_to: ymd(new Date(t.getFullYear(), t.getMonth() + 1, 0)) });
  }
  const limit = Number(days);
  const rows = (data?.standing || []).filter(r => r.due_in_days == null || r.due_in_days <= limit);
  if (!rows.length) { toast(`No batch is due for harvest in the next ${limit} days`); return 0; }
  const h = host();
  const page = el('section', 'pr-page');
  page.append(head(h, title || 'Harvest list', `${farm?.name ? farm.name + ' · ' : ''}due by ${shortDay(ymd(addDays(farmDate(), limit)))} · ${rows.length} batch${rows.length === 1 ? '' : 'es'}`));
  const tb = el('table', 'pr-table pr-grid');
  const hr = el('tr'); ['Crop', 'Batch', 'Where', 'Harvest', 'Expected kg', 'Cut so far', 'Kg cut today', 'Waste kg'].forEach(x => hr.append(el('th', null, x)));
  const thead = el('thead'); thead.append(hr); tb.append(thead);
  const body = el('tbody');
  rows.forEach(r => {
    const tr = el('tr');
    const when = r.due_in_days != null && r.due_in_days < 0 ? `${shortDay(r.harvest_start)} (late)` : r.harvest_start ? shortDay(r.harvest_start) : '—';
    [r.crop, r.batch || '', [r.position, r.system].filter(Boolean).join(' · '), when,
      r.expected_kg != null ? String(Math.round(Number(r.expected_kg) * 10) / 10) : '', r.cut_so_far ? String(r.cut_so_far) : '', '', '']
      .forEach((v, i) => tr.append(el('td', i >= 6 ? 'pr-write' : null, v)));
    body.append(tr);
  });
  tb.append(body); page.append(tb);
  page.append(el('div', 'pr-foot', `Printed ${fmtDateTime(Date.now())} · Naked Heart`));
  h.append(page);
  printNow(h);
  return rows.length;
}
