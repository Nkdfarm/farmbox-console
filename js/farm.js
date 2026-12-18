// ═══════════════════════════════════════════════════════════════════════════
// Farm setup — what this FarmBox is, before anything else (spec §7.12, §7.13)
//
// Step one of commissioning and the page you come back to when something about
// the unit changes: which market it sells into, what it quotes in, who it
// normally sells to, and which days anyone is on site. Everything downstream
// reads these — the price book picks a country and a hemisphere from here, and
// the task generator picks its working days.
// ═══════════════════════════════════════════════════════════════════════════
import { rpc, fn, openFast } from './api.js';
import { loading, el, field, input, selectBox, toast, busy, drawer, confirmDrawer,
         systemTypes, mediaList, systemLabel, mediumLabel, farmDate, addDays, ymd, emptyState, pageHead, fmtDate, fmtNum } from './ui.js';
import { catalogCard } from './catalog.js';
import { locationPicker, forecastLinks, readFarm } from './weather.js';
import { patch } from './api.js';
import { tagCmd } from './registry.js';

const DAYS = [[1,'Mon'],[2,'Tue'],[3,'Wed'],[4,'Thu'],[5,'Fri'],[6,'Sat'],[7,'Sun']];
const CHANNELS = [['direct','Direct to the consumer'], ['retail','To a retailer']];

let farm = null, data = null, mount = null, ctx = null;

export async function renderFarm(container, currentFarm, context) {
  farm = currentFarm; mount = container; ctx = context || null;
  await load();
}

// last time's copy at once, the server's answer behind it (openFast, 0.7.108).
// fresh, after a save: the page stays as it is until the answer redraws it — it used to go blank behind a reading
// bar and come back at its top (review 13 Oct 2026)
async function load(fresh = false) {
  const here = mount;
  await openFast([['farm_market', { p_farm: farm.id }]], {
    show: ([d]) => { data = d; paint(); },
    waiting: () => { mount.textContent = ''; mount.append(loading('Reading the setup…')); },
    failed: e => { mount.textContent = ''; mount.append(el('div', 'note bad', e.message)); },
    stillHere: () => here.isConnected && mount === here, fresh,
  });
}

// One of the small saves of "The week". The page's own copy takes what was saved (review 13 Oct 2026): a repaint —
// Available systems, at the bottom, repaints the page — drew the fields from the copy read when the page opened,
// with the old values back in them. app = the app keeps this value too (the unit's mark, where its seedlings come
// from): its list of units is read again, so the planner and the unit bar have it without a reload.
async function saveFarm(body, refused, app = false) {
  const rows = await patch('farm', `id=eq.${farm.id}`, body);
  if (!rows?.length) throw new Error(refused);
  Object.assign(data, body);
  if (app) ctx?.reloadFarms?.().catch(() => {});
}

function paint() {
  mount.textContent = '';
  const may = data.may_edit;

  mount.append(pageHead(data.name,
    'What this unit is: its market, its seasons and the days somebody is on site.'));

  if (!data.country_code) {
    mount.append(el('div', 'note warn',
      'No market chosen yet, so every price falls back to South Africa. ' +
      'Pick one below and the whole price book follows.'));
  }

  mount.append(marketCard(may));
  mount.append(locationCard(may));
  mount.append(weekCard(may));
  mount.append(zonesCard(may));
  mount.append(catalogCard(() => paint()));
}

// ── the market ─────────────────────────────────────────────────────────────
function marketCard(may) {
  const card = el('div', 'card card-pad');
  card.classList.add('swo-mb-4');
  card.append(el('div', 'sec-title', 'Market'));

  const country = selectBox(
    (data.markets || []).map(m => [m.code, `${m.name} · ${m.currency}`]),
    data.country_code || 'ZA');
  country.id = 'f-country';

  const currency = input({ id: 'f-currency', value: data.currency || '',
                           maxLength: 3, style: 'text-transform:uppercase' });
  const channel = selectBox(CHANNELS, data.default_channel || 'direct');
  channel.id = 'f-channel';

  const hint = el('div', 'hint');
  const setHint = () => {
    const m = (data.markets || []).find(x => x.code === country.value);
    if (!m) { hint.textContent = ''; return; }
    hint.textContent = `${m.name} sits in the ${m.hemisphere} hemisphere, so its `
      + `seasons run that way. Its own currency is ${m.currency}`
      + (currency.value.toUpperCase() !== m.currency
          ? ` — you are quoting in ${currency.value.toUpperCase() || '—'} instead.` : '.');
  };
  country.onchange = () => {
    const m = (data.markets || []).find(x => x.code === country.value);
    if (m) currency.value = m.currency;      // follow the country unless overridden
    setHint();
  };
  currency.oninput = setHint;

  const grid = el('div', 'grid3');
  grid.append(field('Country', country),
              field('Currency', currency, 'Three letters. Defaults to the country’s.'),
              field('Normally sells', channel));
  card.append(grid, hint);

  if (data.season_now) {
    const p = el('div', 'row');
    p.classList.add('swo-mt-3');
    p.append(el('span', 'pill ok', 'It is ' + data.season_now + ' there now'));
    p.append(el('span', 'hint',
      'Which is the season the planner values a harvest at, unless the harvest lands in the next one.'));
    card.append(p);
  }

  if (may) {
    const row = el('div', 'row');
    row.classList.add('swo-mt-4');
    const save = el('button', 'btn btn-primary', 'Save the market');
    save.onclick = async () => {
      const cur = currency.value.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(cur)) { toast('A currency is three letters, like ZAR', 'bad'); return; }
      busy(save, true, 'Saving…');
      try {
        await rpc('set_farm_market', { p_farm: farm.id, p_country: country.value,
                                       p_currency: cur, p_channel: channel.value });
        toast('Market saved', 'ok');
        await load(true);
      } catch (e) { busy(save, false, 'Save the market'); toast(e.message, 'bad'); }
    };
    row.append(save);
    card.append(row);
  }
  setHint();
  return card;
}

// ── where it is ────────────────────────────────────────────────────────────
// The dashboard's weather is read for this place. The same town search as the
// weather tile, so there is one way to set it wherever somebody looks for it.
function locationCard(may) {
  const card = el('div', 'card card-pad');
  card.classList.add('swo-mb-4');
  card.append(el('div', 'sec-title', 'Location'));
  const body = el('div');
  card.append(body);

  const show = async () => {
    body.textContent = '';
    body.append(loading('Reading the location…'));
    let row;
    try { row = await readFarm(farm.id); }
    catch (e) { body.textContent = ''; body.append(el('div', 'note bad', e.message)); return; }
    body.textContent = '';

    const now = el('div', 'row');
    now.classList.add('swo-mt-2');
    if (row.lat == null || row.lng == null) {
      now.append(el('span', 'pill warn', 'Not set — the dashboard shows no weather yet'));
    } else {
      now.append(el('span', 'pill ok', row.town || 'Set'));
      now.append(el('span', 'mono', `${fmtNum(Number(row.lat), 4)}, ${fmtNum(Number(row.lng), 4)}`));
      now.append(forecastLinks(row));
    }
    body.append(now);
    body.append(el('div', 'hint',
      'The weather on the dashboard — sky, rain and wind — is read for this place. ' +
      'Type the nearest town and pick it from the list; the province is shown so two places with one name cannot be confused.'));
    if (may) {
      const picker = locationPicker(row, { onSaved: () => show() });
      picker.classList.add('swo-mt-3');
      body.append(picker);
    }
  };
  show();
  return card;
}

// ── the week ───────────────────────────────────────────────────────────────
function weekCard(may) {
  const card = el('div', 'card card-pad');
  card.classList.add('swo-mb-4');
  card.append(el('div', 'sec-title', 'The week'));
  // the card in four parts, each with its own heading (B7, 18 Dec 2026): Hours, Seedlings and tasks, Harvest days, Holidays
  const part = title => { const h = el('div', 'sec-title', title); h.style.marginTop = 'var(--space-5, 24px)'; h.style.paddingTop = 'var(--space-3)'; h.style.borderTop = '1px solid var(--border)'; card.append(h); };
  const h0 = el('div', 'sec-title', 'Hours'); h0.classList.add('swo-mt-3'); card.append(h0);

  // the working days are only shown (the franchisor sets them): plain pills, not buttons
  const days = el('div', 'row');
  days.classList.add('swo-mt-2');
  const on = new Set(data.operating_days || []);
  DAYS.forEach(([n, label]) => {
    const b = el('span', 'pill' + (on.has(n) ? ' ok' : ''), label);
    if (!on.has(n)) b.style.opacity = '.55';
    b.title = on.has(n) ? 'A working day' : 'Not a working day';
    days.append(b);
  });
  card.append(days);
  card.append(el('div', 'hint',
    'The days somebody is on site (shown, not pressable). Daily work is only generated on these; the weekend ' +
    'is covered by the remote check instead. Changed by the franchisor for now.'));

  // the working morning (0081): its length, for every person on site, is the room
  // the anytime tasks fill before the line; the afternoon starts at its end
  const mf = el('input', 'input'); mf.type = 'time'; mf.value = String(data.morning_from || '08:00').slice(0, 5);
  const mt = el('input', 'input'); mt.type = 'time'; mt.value = String(data.morning_to || '13:00').slice(0, 5);
  const save = el('button', 'btn btn-sm btn-primary', 'Save the morning');
  save.onclick = async () => {
    if (!mf.value || !mt.value || mt.value <= mf.value) { toast('The morning must end after it starts', 'bad'); return; }
    busy(save, true, 'Saving…');
    try {
      await saveFarm({ morning_from: mf.value, morning_to: mt.value }, 'Only an admin or the farm manager may change the working day');
      toast(`Morning ${mf.value}–${mt.value}`, 'ok'); busy(save, false, 'Save the morning');
    } catch (e) { busy(save, false, 'Save the morning'); toast(e.message, 'bad'); }
  };
  const m = el('div', 'row'); m.classList.add('swo-mt-3'); m.style.alignItems = 'center';
  m.append(el('span', null, 'Morning'), mf, el('span', null, 'to'), mt);
  if (may) m.append(save); else { mf.disabled = mt.disabled = true; }
  card.append(m);
  card.append(el('div', 'hint', 'The morning is the room the anytime tasks fill before the line on the boards; the afternoon starts at its end.'));

  part('Seedlings and tasks');
  // seedlings ordered from an external nursery: the spare on top of the places (0101)
  const spare = el('input', 'input'); spare.type = 'number'; spare.min = 0; spare.max = 3; spare.step = 0.5;
  spare.value = data.seedling_spare_pct ?? 3; spare.style.width = '6em';
  const saveSp = el('button', 'btn btn-sm btn-primary', 'Save the spare');
  saveSp.onclick = async () => {
    const v = Number(spare.value);
    if (!(v >= 0 && v <= 3)) { toast('Between 0 and 3 %', 'bad'); return; }
    busy(saveSp, true, 'Saving…');
    try {
      await saveFarm({ seedling_spare_pct: v }, 'Only an admin or the farm manager may change it');
      toast(`Seedlings ordered with ${v} % spare`, 'ok'); busy(saveSp, false, 'Save the spare');
    } catch (e) { busy(saveSp, false, 'Save the spare'); toast(e.message, 'bad'); }
  };
  const sp = el('div', 'row'); sp.classList.add('swo-mt-3'); sp.style.alignItems = 'center';
  sp.append(el('span', null, 'Seedlings from a nursery'), spare, el('span', null, '% spare'));
  if (may) sp.append(saveSp); else spare.disabled = true;
  card.append(sp);
  card.append(el('div', 'hint', 'Ordered on top of the places of each batch, for losses at transplant — at most 3 %.'));

  // which tasks this FarmBox gets, and where its seedlings come from (0.7.136, migration 0121)
  const mode = selectBox([['all', 'Every task'], ['seedlings', 'Seedling orders only'], ['none', 'No tasks']], data.task_mode || 'all');
  const nurs = selectBox([['', 'As each crop says'], ['external', 'From a nursery'], ['internal', 'Our own nursery']], data.nursery_default || '');
  const saveMode = el('button', 'btn btn-sm btn-primary', 'Save tasks and seedlings');
  saveMode.onclick = async () => {
    busy(saveMode, true, 'Saving…');
    try {
      await saveFarm({ task_mode: mode.value, nursery_default: nurs.value || null }, 'Only an admin or the farm manager may change it', true);
      toast(mode.value === 'all' ? 'Every task is generated' : mode.value === 'seedlings'
        ? 'Only the seedling orders and deliveries are generated' : 'No tasks are generated', 'ok');
      busy(saveMode, false, 'Save tasks and seedlings');
    } catch (e) { busy(saveMode, false, 'Save tasks and seedlings'); toast(e.message, 'bad'); }
  };
  const tm = el('div', 'row'); tm.classList.add('swo-mt-3'); tm.style.alignItems = 'center';
  tm.append(el('span', null, 'Tasks generated'), mode, el('span', null, 'Seedlings'), nurs);
  if (may) tm.append(saveMode); else { mode.disabled = nurs.disabled = true; }
  card.append(tm);
  card.append(el('div', 'hint', 'Seedling orders only: validated batches make just their Order seedlings and Receive seedlings tasks — no routines, ' +
    'crop work, maintenance or treatments — to try the ordering before the farm runs fully. Seedlings sets where a new batch\'s ' +
    'seedlings come from when the planner is not told otherwise.'));

  // sister units (0.7.139, migration 0125): the group, and this unit's mark on the combined board
  if ((data.sisters || []).length) {
    const sr = el('div', 'row'); sr.classList.add('swo-mt-3'); sr.style.alignItems = 'center'; sr.style.flexWrap = 'wrap';
    sr.append(el('span', null, 'Sister units'));
    const mark = (label, colour) => { const m = el('span', 'tk-unit big', label); m.style.setProperty('--u', colour || 'var(--text-muted)'); return m; };
    data.sisters.forEach(u => { const x = el('span', 'pill'); x.append(mark(u.badge, u.colour), ' ' + u.name + (u.home ? ' · home' : '')); sr.append(x); });
    const lab = input({ value: data.badge_label || farm.code || '', maxLength: 6 }); lab.style.width = '6em'; lab.setAttribute('aria-label', 'This unit’s mark');
    const col = el('input', 'input'); col.type = 'color'; col.value = data.badge_colour || '#6d8cf0'; col.setAttribute('aria-label', 'This unit’s colour');
    col.style.width = '3em'; col.style.padding = '2px';
    const mine = mark(data.badge_label || farm.code, data.badge_colour);
    const saveU = el('button', 'btn btn-sm btn-primary', 'Save mark');
    saveU.onclick = async () => {
      busy(saveU, true, 'Saving…');
      try {
        await saveFarm({ badge_label: lab.value.trim() || null, badge_colour: col.value }, 'Only an admin or the farm manager may change it', true);
        mine.textContent = data.badge_label || farm.code; mine.style.setProperty('--u', data.badge_colour);   // the mark beside the fields is the saved one
        toast('This unit’s mark is saved', 'ok'); busy(saveU, false, 'Save mark');
      } catch (e) { busy(saveU, false, 'Save mark'); toast(e.message, 'bad'); }
    };
    sr.append(el('span', 'hint', 'This unit:'), mine, lab, col);
    if (may) sr.append(saveU); else { lab.disabled = col.disabled = true; }
    card.append(sr);
    card.append(el('div', 'hint', 'Sister units share their people, suppliers, stock, working days, harvest days and holidays; ' +
      'their growing areas, crops, tasks and equipment are their own. The Tasks board shows the group’s work, each task with its unit’s mark.'));
  }

  part('Harvest days');
  // the fixed harvest days (0.7.138, migration 0123): none ticked = any working day
  const hd = new Set(data.harvest_days || []);
  const hdRow = el('div', 'row'); hdRow.classList.add('swo-mt-3'); hdRow.style.alignItems = 'center';
  hdRow.append(el('span', null, 'Harvest days'));
  DAYS.forEach(([n, label]) => {
    const b = el('button', 'toggle', label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(hd.has(n)));
    b.disabled = !may;
    b.onclick = () => { hd.has(n) ? hd.delete(n) : hd.add(n); b.setAttribute('aria-pressed', String(hd.has(n))); };
    hdRow.append(b);
  });
  const saveHd = el('button', 'btn btn-sm btn-primary', 'Save the harvest days');
  saveHd.onclick = async () => {
    const days = [...hd].sort((a, b) => a - b);
    busy(saveHd, true, 'Saving…');
    try {
      await saveFarm({ harvest_days: days.length ? days : null }, 'Only an admin or the farm manager may change it');
      toast(days.length ? 'Harvests on ' + days.map(d => DAYS[d - 1][1]).join(' and ') : 'Harvests on any working day', 'ok');
      busy(saveHd, false, 'Save the harvest days');
    } catch (e) { busy(saveHd, false, 'Save the harvest days'); toast(e.message, 'bad'); }
  };
  if (may) hdRow.append(saveHd);
  card.append(hdRow);
  card.append(el('div', 'hint', 'The harvest tasks of the crop plan fall on these days (a holiday moves to the next one); none ticked = any working day. ' +
    'Batches already validated follow on their next replan.'));

  const p = el('div', 'row');
  p.classList.add('swo-mt-3');
  p.append(el('span', 'pill',
    'Plan validated ' + (DAYS[(data.planning_weekday || 5) - 1]?.[1] ?? '?')
    + ' at ' + String(data.planning_time || '14:00').slice(0, 5)));
  p.append(el('span', 'pill', data.timezone || ''));
  card.append(p);
  const hb = holidaysBlock();
  hb.style.marginTop = 'var(--space-5, 24px)'; hb.style.paddingTop = 'var(--space-3)'; hb.style.borderTop = '1px solid var(--border)';
  card.append(hb);
  return card;
}

// ── the holidays (0094) ────────────────────────────────────────────────────
// The country's public holidays, downloaded from Nager.Date the moment the
// country is set (five years ahead, refreshed once a year), and the farm's own
// closures. Nothing is planned on them: the work moves to the next working day.
export const holidayRange = () => {
  const d = farmDate();   // the farm's day, not this computer's
  return { p_from: ymd(d), p_to: ymd(addDays(d, 365)) };
};
const longDate = s => fmtDate(s, { weekday: 'short' });

function holidaysBlock() {
  const box = el('div');
  box.classList.add('swo-mt-4');
  box.append(el('div', 'sec-title', 'Holidays'));
  const body = el('div');
  box.append(body);
  let polls = 0;
  const draw = async () => {
    let r;
    try { r = await rpc('farm_holidays', { p_farm: farm.id, ...holidayRange() }); }
    catch (e) { body.textContent = ''; body.append(el('div', 'note bad', e.message)); return; }
    body.textContent = '';
    const imp = r.import;
    const waiting = r.country && imp && !imp.done_at && !imp.error;
    body.append(el('div', 'hint',
      !r.country ? 'Choose the country above: its public holidays are downloaded at once.'
      : !imp ? `The public holidays of ${r.country} have not been downloaded yet.`
      : imp.error ? `The last download failed: ${imp.error}`
      : waiting ? `Downloading the public holidays of ${r.country}…`
      : `${r.country} public holidays from Nager.Date, five years ahead (${imp.days} days) — downloaded `
        + fmtDate(imp.done_at)
        + ', refreshed once a year.'));
    body.append(el('div', 'hint',
      'Nothing is planned on a holiday: routine, crop and maintenance work moves to the next working day and nobody is ' +
      'rostered. Only a routine ticked for Holidays (the remote check) stays on the day.'));

    const list = el('div');
    list.classList.add('swo-mt-2');
    if (!r.holidays.length) list.append(emptyState('No holiday in the next twelve months.'));
    r.holidays.forEach(h => {
      const row = el('div', 'row');
      row.style.alignItems = 'center'; row.style.padding = '4px 0';
      row.style.borderBottom = '1px solid var(--border)';
      const d = el('span', 'mono', longDate(h.day)); d.style.minWidth = '150px';
      const name = el('span', null, h.name); name.style.flex = '1';
      if (!h.closed) name.style.textDecoration = 'line-through';
      row.append(d, name, el('span', 'pill' + (h.source === 'farm' ? ' warn' : ''), h.source === 'farm' ? 'this farm' : 'public'));
      if (!h.closed) row.append(el('span', 'pill ok', 'we work'));
      if (r.may_edit) {
        const b = el('button', 'btn btn-sm btn-ghost',
          h.source === 'farm' ? 'Remove' : h.closed ? 'We work this day' : 'Closed after all');
        b.onclick = async () => {
          busy(b, true, '…');
          try {
            if (h.source === 'farm') await rpc('remove_farm_holiday', { p_farm: farm.id, p_day: h.day });
            else await rpc('save_farm_holiday', { p_farm: farm.id, p_day: h.day, p_name: h.name, p_closed: !h.closed });
            toast('Saved — the work has moved with it', 'ok');
            draw();
          } catch (e) { busy(b, false, 'Try again'); toast(e.message, 'bad'); }
        };
        row.append(b);
      }
      list.append(row);
    });
    body.append(list);

    if (r.may_edit) {
      const add = el('div', 'row');
      add.classList.add('swo-mt-3'); add.style.alignItems = 'center';
      const day = el('input', 'input'); day.type = 'date';
      const nm = el('input', 'input'); nm.placeholder = 'Why, e.g. Staff day'; nm.style.flex = '1';
      const go = tagCmd(el('button', 'btn btn-sm', 'Add a closed day'), 'save_farm_holiday');
      go.onclick = async () => {
        if (!day.value) { toast('Pick a day', 'bad'); return; }
        busy(go, true, 'Adding…');
        try {
          await rpc('save_farm_holiday', { p_farm: farm.id, p_day: day.value, p_name: nm.value.trim(), p_closed: true });
          toast('Closed day added — its work moved to the next working day', 'ok');
          draw();
        } catch (e) { busy(go, false, 'Add a closed day'); toast(e.message, 'bad'); }
      };
      const refresh = el('button', 'btn btn-sm btn-ghost', 'Download again');
      refresh.title = 'Fetch the public holidays again now (it happens by itself once a year)';
      refresh.disabled = !r.country;
      refresh.onclick = async () => {
        busy(refresh, true, 'Downloading…');
        try {
          const x = await fn('holidays', { farm_id: farm.id });
          toast(x.error ? x.error : `${x.days} public holidays, five years ahead`, x.error ? 'bad' : 'ok');
        } catch (e) { toast(e.message, 'bad'); }
        draw();
      };
      add.append(day, nm, go, refresh);
      body.append(add);
    }
    if (waiting && polls++ < 5) setTimeout(draw, 3000);
  };
  body.append(loading('Reading the holidays…'));
  draw();
  return box;
}

// ── what it is made of ─────────────────────────────────────────────────────
const CATS  = [['leafy','Leafy'],['mixed_leafy','Mixed leafy'],['herbs','Herbs'],['microgreens','Microgreens'],
               ['fruiting_vines','Fruiting vines'],['fruiting_bush','Fruiting bush']];
const STATUS = [['active','Active'],['maintenance','In maintenance'],['out_of_service','Out of service']];

function zonesCard(may) {
  const card = el('div', 'card');
  const head = el('div', 'row');
  head.style.padding = 'var(--space-3) var(--space-4)';
  head.style.borderBottom = '1px solid var(--border)';
  head.append(el('b', null, 'Growing zones'));
  const tot = (data.zones || []).reduce((a, z) => a + Number(z.plants || 0), 0);
  head.append(el('span', 'pill', `${(data.zones || []).length} zones · ${fmtNum(tot)} places`));
  if (may) head.append(el('span', 'hint', 'Click a zone to change it.'));
  card.append(head);

  const wrap = el('div', 'table-wrap');
  const t = el('table', 'people');
  const thead = el('thead'); const hr = el('tr');
  const cols = ['Zone','System','Medium','Positions','Places','Area','In use'];
  if (may) cols.push('');
  cols.forEach(h => hr.append(el('th', null, h)));
  thead.append(hr); t.append(thead);

  const tb = el('tbody');
  (data.zones || []).forEach(z => {
    const tr = el('tr');
    const c = x => { const d = el('td'); d.append(x); return d; };
    tr.append(c(el('b', null, z.name)));
    tr.append(c(el('span', 'chip', systemLabel(z.type))));
    tr.append(c(el('span', null, (z.media || []).map(mediumLabel).join(', ') || '—')));
    tr.append(c(el('span', 'mono', String(z.positions))));
    tr.append(c(el('span', 'mono', fmtNum(Number(z.plants)))));
    tr.append(c(el('span', 'mono', z.area_m2 ? Number(z.area_m2) + ' m²' : '—')));
    const pct = z.positions ? Math.round((z.occupied / z.positions) * 100) : 0;
    tr.append(c(el('span', 'pill ' + (pct === 100 ? 'ok' : pct === 0 ? 'warn' : ''),
                   `${z.occupied} of ${z.positions}`)));
    if (may) {
      const b = el('button', 'btn btn-sm', 'Edit');
      if (z.id) {
        b.onclick = e => { e.stopPropagation(); editZone(z); };
        tr.style.cursor = 'pointer';
        tr.onclick = () => editZone(z);
      } else {
        b.disabled = true;
        b.title = 'The database needs the 0050 update first.';
      }
      tr.append(c(b));
    }
    tb.append(tr);
  });
  t.append(tb); wrap.append(t); card.append(wrap);
  return card;
}

// A row of on/off buttons over a set of values; .value() reads the choice.
function toggles(options, chosen) {
  const on = new Set(chosen || []);
  const row = el('div', 'row');
  row.style.flexWrap = 'wrap';
  options.forEach(([v, text]) => {
    const b = el('button', 'toggle', text);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on.has(v)));
    b.onclick = () => {
      if (on.has(v)) on.delete(v); else on.add(v);
      b.setAttribute('aria-pressed', String(on.has(v)));
    };
    row.append(b);
  });
  row.value = () => options.map(o => o[0]).filter(v => on.has(v));
  return row;
}

// ── change one zone ────────────────────────────────────────────────────────
// Everything a zone is: its name, system, medium (which decides the crops that
// fit), the categories the farm keeps it for, its area, and its positions with
// the places each holds. One save, one call; nothing is written before it.
function editZone(z) {
  const d = drawer('Edit ' + z.name, z.code + (z.cycle ? ' · irrigation cycle ' + z.cycle : ''));

  const name = input({ id: 'z-name', value: z.name });
  const type = selectBox(systemTypes([z.type]), z.type); type.id = 'z-type';
  const status = selectBox(STATUS, z.status || 'active'); status.id = 'z-status';
  const area = input({ id: 'z-area', type: 'number', min: 0, step: '0.1',
                       value: z.area_m2 == null ? '' : Number(z.area_m2) });
  // the rows or tables physically built: the planner splits the zone along them (0109)
  const built = input({ id: 'z-built', type: 'number', min: 1, step: '1', value: z.base_units ?? '' });
  const media = toggles(mediaList(z.media || []), z.media);
  const cats = toggles(CATS, z.crop_categories);

  const g1 = el('div', 'grid3');
  g1.append(field('Name', name), field('System', type), field('Status', status));
  d.body.append(g1);
  d.body.append(field('Growing medium', media,
    'Decides which crops fit: a crop grows here when its medium is one of these.'));
  d.body.append(field('Kept for (optional)', cats,
    'Leave empty unless the farm has chosen to keep this zone for some crops only.'));
  const g2 = el('div', 'grid2');
  g2.append(field('Area (m²)', area), field('Rows or tables built', built, 'A growing position is a whole number of them; the Crop planner offers only those splits.'));
  d.body.append(g2);

  // the positions, edited in place and sent together on save
  const rows = (z.position_list || []).map(p => ({ ...p, orig: { ...p } }));
  const posBox = el('div');
  const sum = el('span', 'hint');
  const paintSum = () => {
    const live = rows.filter(r => !r.remove);
    sum.textContent = `${live.length} positions · `
      + `${fmtNum(live.reduce((a, r) => a + Number(r.capacity || 0), 0))} places`;
  };
  const paintPositions = () => {
    posBox.textContent = '';
    rows.forEach(r => {
      const line = el('div', 'row');
      line.style.margin = '0 0 var(--space-2)';
      if (r.remove) line.style.opacity = '0.45';
      const code = input({ value: r.code || '', placeholder: 'code (automatic)' });
      code.style.flex = '2';
      code.disabled = !!r.remove;
      code.oninput = () => { r.code = code.value.trim(); };
      const cap = input({ type: 'number', min: 1, step: '1',
                          value: r.capacity == null ? '' : Number(r.capacity) });
      cap.style.flex = '1';
      cap.title = 'Places (plants) in this position';
      cap.disabled = !!r.remove;
      cap.oninput = () => { r.capacity = cap.value; paintSum(); };
      const x = el('button', 'btn btn-sm', r.remove ? 'Keep' : 'Remove');
      if (r.harvested) {
        x.disabled = true;
        x.title = 'A harvest was recorded here, so it keeps its history. Set the zone out of service instead.';
      }
      x.onclick = () => {
        if (!r.id) rows.splice(rows.indexOf(r), 1); else r.remove = !r.remove;
        paintPositions();
      };
      line.append(code, cap, el('span', 'hint', 'places'), x);
      posBox.append(line);
      // what is standing on it, so nobody removes a crop without seeing it
      const on = r.batches || [];
      if (on.length) {
        const w = el('div', 'hint', (r.remove ? 'Will also remove: ' : 'On it: ')
          + on.map(b => `${b.crop} (${b.status === 'active' ? 'growing' : b.status})`).join(', '));
        w.style.margin = '-4px 0 var(--space-2)';
        if (r.remove) w.style.color = 'var(--bad, #e5484d)';
        posBox.append(w);
      }
    });
    paintSum();
  };

  const posHead = el('div', 'row');
  posHead.style.margin = 'var(--space-4) 0 var(--space-2)';
  posHead.style.flexWrap = 'wrap';
  posHead.append(el('b', null, 'Positions'), sum, el('div', 'spacer'));
  const every = input({ type: 'number', min: 1, step: '1', placeholder: 'places' });
  every.style.width = '90px';
  const setAll = el('button', 'btn btn-sm', 'Set all');
  setAll.title = 'Give every position the same number of places';
  setAll.onclick = () => {
    const n = Number(every.value);
    if (!(n > 0)) { toast('Type a number of places first', 'bad'); return; }
    rows.forEach(r => { if (!r.remove) r.capacity = n; });
    paintPositions();
  };
  const add = el('button', 'btn btn-sm', '+ Add position');
  add.onclick = () => {
    const last = rows.filter(r => !r.remove).slice(-1)[0];
    rows.push({ code: '', capacity: last ? last.capacity : 1, used: false });
    paintPositions();
  };
  posHead.append(every, setAll, add);
  d.body.append(posHead, posBox);
  d.body.append(el('div', 'hint',
    'A position is the unit you plan in: a whole NFT table, an NGS row, a bench. ' +
    'Removing one with a crop on it removes that batch too and cancels its open tasks; you are asked first.'));
  paintPositions();

  const cancel = el('button', 'btn', 'Cancel');
  cancel.onclick = d.close;
  const save = el('button', 'btn btn-primary', 'Save the zone');
  save.onclick = async () => {
    const m = media.value();
    if (!m.length) { toast('Pick at least one growing medium', 'bad'); return; }
    if (!name.value.trim()) { toast('A zone needs a name', 'bad'); return; }
    if (rows.some(r => !r.remove && !(Number(r.capacity) > 0))) {
      toast('Every position needs at least 1 place', 'bad'); return;
    }
    // a code only has to be unique inside this zone (0054)
    const seen = new Set();
    const dup = rows.filter(r => !r.remove && r.code).map(r => r.code.trim().toLowerCase())
      .find(c => seen.has(c) || !seen.add(c));
    if (dup) { toast(`"${dup}" is used twice in this zone. Each position needs its own code.`, 'bad'); return; }
    const positions = [];
    rows.forEach(r => {
      if (!r.id) positions.push({ code: r.code || null, capacity: Number(r.capacity) });
      else if (r.remove) positions.push({ id: r.id, remove: true, force: (r.batches || []).length > 0 || !!r.used });
      else if (r.code !== r.orig.code || Number(r.capacity) !== Number(r.orig.capacity))
        positions.push({ id: r.id, code: r.code || r.orig.code, capacity: Number(r.capacity) });
    });
    const withCrops = rows.filter(r => r.remove && r.id && (r.batches || []).length);
    if (withCrops.length) {
      const n = withCrops.reduce((a, r) => a + r.batches.length, 0);
      const ok = await confirmDrawer('Remove positions with crops on them?',
        `${withCrops.map(r => r.code).join(', ')} ${withCrops.length === 1 ? 'has' : 'have'} ${n} `
        + `batch${n === 1 ? '' : 'es'} on ${withCrops.length === 1 ? 'it' : 'them'} (`
        + [...new Set(withCrops.flatMap(r => r.batches.map(b => b.crop)))].join(', ')
        + '). They will be removed with the positions and their open tasks cancelled. '
        + 'Tasks already done are kept.', 'Remove them', true);
      if (!ok) return;
    }
    // a used position without a crop now goes too: ask first (18 Dec 2026), as for one with crops
    const usedEmpty = rows.filter(r => r.remove && r.id && !(r.batches || []).length && r.used);
    if (usedEmpty.length) {
      const ok = await confirmDrawer('Remove positions that were used?',
        `${usedEmpty.map(r => r.code || 'a position').join(', ')} ${usedEmpty.length === 1 ? 'has' : 'have'} been used before (nothing on ${usedEmpty.length === 1 ? 'it' : 'them'} now). `
        + 'Removing frees the position.', 'Remove them', true);
      if (!ok) return;
    }
    busy(save, true, 'Saving…');
    try {
      const r = await rpc('save_growing_system', { p_system: z.id, p: {
        name: name.value.trim(), system_type: type.value, status: status.value,
        media: m, crop_categories: cats.value(),
        area_m2: area.value === '' ? null : Number(area.value),
        base_units: built.value === '' ? null : Number(built.value),
        positions } });
      toast(`${name.value.trim()} saved · ${r.positions} positions · `
        + `${fmtNum(Number(r.places))} places`, 'ok');
      d.close();
      await load(true);
    } catch (e) { busy(save, false, 'Save the zone'); toast(e.message, 'bad'); }
  };
  d.footer.append(cancel, save);
}
