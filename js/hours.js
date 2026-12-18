// ═══════════════════════════════════════════════════════════════════════════
// Tasks › Hours (migration 0134, console 0.7.146)
//
// Per person: hours clocked on the phone, hours of the tasks planned for them,
// hours of the tasks they finished (actual minutes, else the checklist's own
// time, else the estimate — shared between the task's people), and what the
// clocked hours cost. A row opens its days. The Admin and the Farm manager may
// correct the clock record and set what an hour of each person costs (the money
// dashboard reads it).
// ═══════════════════════════════════════════════════════════════════════════
import { openFast, rpc } from './api.js';
import { exportHours } from './export.js';
import { periodPicker, periodRange, periodValue } from './period.js';
import { loading, el, pageHead, drawer, field, selectBox, toast, busy, avatar, confirmDrawer, pref, farmLocal, farmInstant, farmToday, farmDate, parseYmd, curSign, ymd, hours, emptyState, fmtDate, money } from './ui.js';

// the farm's clock, like the In and Out fields of the window: on a laptop set to another zone the list said one hour
// and the window another (review 13 Oct 2026)
const clock = s => farmLocal(s).slice(11);
const nice = s => s ? `${fmtDate(farmLocal(s).slice(0, 10), { weekday: 'short' })}, ${clock(s)}` : '—';
const dayShort = s => fmtDate(s, { weekday: 'short', month: undefined, year: false });
const localInput = s => farmLocal(s);           // shown and typed on the farm's clock, whatever the laptop's

const PERIOD_KEY = 'fbc_hours_period';
const OPTIONS = [['week', 'This week'], ['last', 'Last week'], ['4weeks', '4 weeks'], ['month', 'This month'], ['season', 'Season'], ['custom', 'Custom']];
const VALID = OPTIONS.map(o => o[0]);
const LEGACY = {};     // "This month" stays on Hours: the pay month (verifier 18 Dec 2026)
const currentPeriod = () => periodValue(PERIOD_KEY, VALID, LEGACY, 'week');

// `which` kept as the first argument: a period value
export function hoursRange(which = currentPeriod()) {
  const r = periodRange(which, { key: PERIOD_KEY });
  return { p_from: r.from, p_to: r.to };
}

let farm = null, mount = null, data = null, open = new Set();
export async function renderHours(container, currentFarm) {
  farm = currentFarm; mount = container;
  await load();
}
async function load(fresh = false) {
  const here = mount;
  await openFast([['labour_hours', { p_farm: farm.id, ...hoursRange() }]], {
    show: ([d]) => { data = d; paint(); },
    waiting: () => { mount.textContent = ''; mount.append(loading('Reading the hours…')); },
    failed: e => { mount.textContent = ''; mount.append(el('div', 'note bad', e.message)); },
    stillHere: () => here.isConnected && mount === here, fresh,
  });
}

function paint() {
  mount.textContent = '';
  const seg = periodPicker({ key: PERIOD_KEY, value: currentPeriod(), onPick: () => load(), options: OPTIONS });
  const add = data.may_edit ? el('button', 'btn btn-sm', 'Add hours') : null;
  if (add) add.onclick = () => editEntry(null);
  // Export CSV (D7, 18 Dec 2026): the time entries of the period on screen
  const csv = el('button', 'btn btn-sm btn-ghost', 'Export CSV');
  csv.onclick = async () => {
    busy(csv, true);
    try { const r = hoursRange(); await exportHours(farm, r.p_from, r.p_to); }
    catch (e) { toast(e.message, 'error'); } finally { busy(csv, false); }
  };
  mount.append(pageHead(null, 'Hours worked against the hours planned, per person.', add, csv, seg));
  const R = curSign({ currency: data.currency || farm.currency });   // "R", as on Orders and Customers

  const ppl = data.people || [];
  const tot = k => ppl.reduce((a, p) => a + Number(p[k] || 0), 0);
  const tiles = el('div', 'tiles hr-tiles');
  const tile = (v, l, s) => { const x = el('div', 'tile'); const b = el('div', 'tile-body'); b.append(el('div', 'tile-value', v), el('div', 'tile-label', l)); if (s) b.append(el('div', 'tile-sub', s)); x.append(b); return x; };
  tiles.append(tile(hours(tot('clocked')), 'Worked'), tile(hours(tot('planned')), 'Tasks planned'), tile(hours(tot('done')), 'Tasks done', `${tot('tasks_done')} of ${tot('tasks')} tasks`),
               tile(tot('cost') ? money(tot('cost'), { currency: data.currency || farm.currency }) : '—', 'Cost of the hours worked'));
  mount.append(tiles);

  const card = el('div', 'card');
  const t = el('table', 'table hr-table');
  t.innerHTML = '<thead><tr><th>Person</th><th class="num">Worked</th><th class="num">Planned</th><th class="num">Done</th><th>Done ÷ worked</th><th class="num">Tasks</th><th class="num">Per hour</th><th class="num">Cost</th></tr></thead>';
  const tb = el('tbody');
  ppl.forEach(p => {
    const tr = el('tr', 'hr-row');
    const who = el('td', 'hr-who'); who.append(avatar({ ...p, id: p.worker_id }, 'sm'));
    const nm = el('div'); nm.append(el('b', null, p.name));
    if (p.open) nm.append(el('div', 'hint hr-on', `clocked in since ${clock(p.open)}`));
    else if (p.employment === 'casual') nm.append(el('div', 'hint', 'on demand'));
    who.append(nm);
    const ratio = Number(p.clocked) ? Math.round(100 * Number(p.done) / Number(p.clocked)) : null;
    const rt = el('td'); const bar = el('div', 'yd-bar'); const f = el('i'); f.style.width = Math.min(100, ratio || 0) + '%'; bar.append(f);
    rt.append(bar, el('span', 'hint', ratio == null ? '—' : `${ratio}%`));
    const rate = el('td', 'num');
    if (data.may_edit) {
      const b = el('button', 'btn btn-sm btn-ghost', p.hourly_cost != null ? `${R} ${Number(p.hourly_cost)}` : 'set');
      b.onclick = e => { e.stopPropagation(); setCost(p); };
      rate.append(b);
    } else rate.textContent = p.hourly_cost != null ? `${R} ${Number(p.hourly_cost)}` : '—';
    tr.append(who, el('td', 'num', hours(p.clocked)), el('td', 'num', hours(p.planned)), el('td', 'num', hours(p.done)), rt,
              el('td', 'num', `${p.tasks_done}/${p.tasks}`), rate, el('td', 'num', Number(p.cost) ? money(p.cost, { currency: data.currency || farm.currency }) : '—'));
    tr.onclick = () => { open.has(p.worker_id) ? open.delete(p.worker_id) : open.add(p.worker_id); paint(); };
    tb.append(tr);
    if (open.has(p.worker_id)) {
      const dr = el('tr', 'hr-days'); const td = el('td'); td.colSpan = 8;
      const g = el('div', 'hr-grid');
      (p.days || []).forEach(d => {
        const c = el('div', 'hr-day');
        c.append(el('b', null, dayShort(d.d)), el('span', null, `worked ${hours(d.clocked)}`), el('span', 'hint', `planned ${hours(d.planned)}`), el('span', 'hint', `done ${hours(d.done)}`));
        g.append(c);
      });
      td.append(g); dr.append(td); tb.append(dr);
    }
  });
  t.append(tb); card.append(t); mount.append(card);

  // the record itself
  const ent = data.entries || [];
  const rec = el('div', 'card card-pad');
  rec.append(el('div', 'sec-title', `Clock record · ${ent.length}`));
  if (!ent.length) rec.append(emptyState('Nothing recorded in this period. Hours come from the task timers on Naked Brain (the phone); a manager can add them here.'));
  else {
    const t2 = el('table', 'table');
    t2.innerHTML = '<thead><tr><th>Person</th><th>In</th><th>Out</th><th class="num">Time</th><th>From</th><th></th></tr></thead>';
    const b2 = el('tbody');
    ent.forEach(e => {
      const tr = el('tr');
      const act = el('td');
      if (data.may_edit) { const b = el('button', 'btn btn-sm btn-ghost', 'Edit'); b.onclick = () => editEntry(e); act.append(b); }
      tr.append(el('td', null, e.name), el('td', null, nice(e.clock_in)), el('td', null, e.clock_out ? nice(e.clock_out) : 'still in'),
                el('td', 'num', hours(e.minutes)), el('td', 'hint', e.source + (e.note ? ` · ${e.note}` : '')), act);
      b2.append(tr);
    });
    t2.append(b2); rec.append(t2);
  }
  mount.append(rec);
}

function setCost(p) {
  const d = drawer(`What an hour of ${p.name} costs`, 'Wage and what comes with it, per hour — the money dashboard uses it');
  const v = el('input', 'input'); v.type = 'number'; v.min = '0'; v.step = '0.5'; v.value = p.hourly_cost ?? '';
  d.body.append(field(`Per hour (${curSign({ currency: data.currency || farm.currency })})`, v));
  const cancel = el('button', 'btn', 'Cancel'); cancel.onclick = d.close;
  const go = el('button', 'btn btn-primary', 'Save');
  go.onclick = async () => {
    busy(go, true, 'Saving…');
    try { await rpc('set_worker_cost', { p_worker: p.worker_id, p_cost: v.value === '' ? null : Number(v.value) }); d.close(); load(true); }
    catch (e) { busy(go, false, 'Save'); toast(e.message, 'bad'); }
  };
  d.footer.append(cancel, el('div', 'spacer'), go);
}

function editEntry(e) {
  const d = drawer(e ? `Hours of ${e.name}` : 'Add hours', 'For a day somebody forgot to clock, or clocked wrong');
  const who = selectBox((data.people || []).map(p => [p.worker_id, p.name]), e?.worker_id);
  who.disabled = !!e;
  const cin = el('input', 'input'); cin.type = 'datetime-local'; cin.value = e ? localInput(e.clock_in) : farmToday() + 'T08:00';
  const cout = el('input', 'input'); cout.type = 'datetime-local'; cout.value = e ? localInput(e.clock_out) : farmToday() + 'T16:00';
  const note = el('input', 'input'); note.value = e?.note || ''; note.placeholder = 'why it was corrected';
  d.body.append(field('Person', who), field('In', cin), field('Out', cout, 'empty = still in'), field('Note', note));
  const cancel = el('button', 'btn', 'Cancel'); cancel.onclick = d.close;
  if (e) {
    const rm = el('button', 'btn btn-danger', 'Remove');
    rm.onclick = async () => {
      if (!await confirmDrawer('Remove these hours?', `${e.name}, ${nice(e.clock_in)}.`, 'Remove', true)) return;
      busy(rm, true, 'Removing…');
      try { await rpc('remove_time_entry', { p_id: e.id }); d.close(); load(true); } catch (x) { busy(rm, false, 'Remove'); toast(x.message, 'bad'); }
    };
    d.footer.append(rm);
  }
  const go = el('button', 'btn btn-primary', 'Save');
  go.onclick = async () => {
    if (!cin.value) { toast('When did it start?', 'bad'); return; }      // an empty field threw "Invalid time value"
    if (cout.value && cout.value <= cin.value) { toast('The end is before the start.', 'bad'); return; }
    busy(go, true, 'Saving…');
    try {
      await rpc('save_time_entry', { p_farm: farm.id, p: { id: e?.id || null, worker_id: who.value, clock_in: farmInstant(cin.value),
        clock_out: cout.value ? farmInstant(cout.value) : null, note: note.value } });
      d.close(); load(true);
    } catch (x) { busy(go, false, 'Save'); toast(x.message, 'bad'); }
  };
  d.footer.append(cancel, el('div', 'spacer'), go);
}
