// ═══════════════════════════════════════════════════════════════════════════
// Maintenance — the hardware, and what has to be done to it (spec §7.7, §10.6)
//
// An interval rule is a promise about a date: last done plus every_days, moved
// to the next open day. "Schedule" turns those promises into tasks the labour
// planner can see, which is the only way maintenance competes for somebody's
// week instead of being remembered on a good day.
// ═══════════════════════════════════════════════════════════════════════════
import { rpc, openFast } from './api.js';
import { loading, el, table, pageHead, card, drawer, field, input, selectBox,
         toast, busy, shortDate, ymd, addDays, farmDate, farmToday, emptyState } from './ui.js';
import { tagCmd } from './registry.js';

const TYPES = [['pump', 'Pump'], ['filter', 'Filter'], ['dosing_unit', 'Dosing unit'],
               ['fan', 'Fan'], ['light', 'Light'], ['tank', 'Tank'],
               ['controller', 'Controller'], ['vehicle', 'Vehicle'], ['other', 'Other']];

let farm = null, data = null, mount = null;

export async function renderMaintenance(container, currentFarm) {
  farm = currentFarm; mount = container;
  await load();
}

// last time's copy at once, the server's answer behind it (openFast, 0.7.108)
async function load() {
  const here = mount;
  await openFast([['maintenance', { p_farm: farm.id }]], {
    show: ([d]) => { data = d; paint(); },
    waiting: () => { mount.textContent = ''; mount.append(loading('Reading the asset register…')); },
    failed: e => { mount.textContent = ''; mount.append(el('div', 'note bad', e.message)); },
    stillHere: () => here.isConnected && mount === here,
  });
}

function paint() {
  mount.textContent = '';
  const may = data.may_edit;

  const rules = data.assets.flatMap(a => (a.rules || []).map(r => ({ ...r, asset: a.name })));
  // an overdue routine is counted once, as overdue (heart-test 17 Dec 2026)
  const due = rules.filter(r => r.active && r.next_due && !r.overdue &&
                                r.next_due <= isoIn(14)).length;
  const overdue = rules.filter(r => r.overdue).length;

  const sched = el('button', 'btn btn-primary', 'Schedule what is due');
  sched.title = 'Creates the tasks for the next 30 days. Running it twice changes nothing.';
  sched.onclick = () => schedule(sched);

  const add = tagCmd(el('button', 'btn', 'Add equipment'), 'save_asset');
  add.onclick = () => editAsset(null);

  mount.append(pageHead(null,
    `${data.assets.length} pieces of equipment, ${rules.length} routines. ` +
    (overdue ? `${overdue} overdue, ` : '') + `${due} due within a fortnight.`,
    may ? add : null, may ? sched : null));

  if (data.corrective.length) {
    const c = card('Corrective work, open');
    c.append(table([
      { key: 'title', label: 'Job' },
      { key: 'asset', label: 'On' },
      { key: 'planned_date', label: 'Planned', fmt: shortDate },
      { key: 'priority', label: 'Priority', fmt: v =>
          el('span', 'pill' + (v === 'critical' || v === 'high' ? ' bad' : ''), v) },
      { key: 'status', label: 'Status' },
    ], data.corrective));
    mount.append(c);
  }

  const list = card('Equipment');
  const rows = el('div', 'asset-list');
  data.assets.forEach(a => rows.append(assetRow(a, may)));
  if (!data.assets.length) {
    rows.append(el('div', 'empty',
      'No equipment yet. Add the pumps, filters, dosing units and controllers, ' +
      'then give each one its routine.'));
  }
  list.append(rows);
  mount.append(list);

  if (data.system_rules.length) {
    const c = card('Routines on a bay rather than a machine');
    c.append(table([
      { key: 'name', label: 'Routine' },
      { key: 'system', label: 'Bay' },
      { key: 'every_days', label: 'Every', align: 'right', fmt: v => v ? v + ' d' : '—' },
      { key: 'last_done', label: 'Last done', fmt: shortDate },
      { key: 'next_due', label: 'Next', fmt: shortDate },
    ], data.system_rules));
    mount.append(c);
  }
}

function assetRow(a, may) {
  const box = el('div', 'asset');
  const head = el('div', 'asset-head');
  head.append(el('b', null, a.name));
  head.append(el('span', 'pill', a.type.replace('_', ' ')));
  if (a.meter_unit) {
    head.append(el('span', 'hint', `${a.meter_value ?? 0} ${a.meter_unit}`));
  }
  if (a.open_issues) {
    head.append(el('span', 'pill bad', `${a.open_issues} issue${a.open_issues === 1 ? '' : 's'}`));
  }
  head.append(el('div', 'spacer'));
  if (may) {
    const edit = el('button', 'btn btn-ghost btn-sm', 'Edit');
    edit.onclick = () => editAsset(a);
    const rule = tagCmd(el('button', 'btn btn-ghost btn-sm', 'Add routine'), 'save_maintenance_rule');
    rule.onclick = () => editRule(a, null);
    head.append(edit, rule);
  }
  box.append(head);

  if (!(a.rules || []).length) {
    box.append(emptyState('No routine on this one.'));
    return box;
  }

  (a.rules || []).forEach(r => {
    const row = el('div', 'rule' + (r.overdue ? ' overdue' : '') + (r.active ? '' : ' off'));
    row.append(el('span', 'rule-name', r.name));
    row.append(el('span', 'hint', r.every_days ? `every ${r.every_days} d` : 'on the meter'));
    row.append(el('span', 'hint', 'last ' + shortDate(r.last_done)));
    const next = el('span', r.overdue ? 'pill bad' : 'pill', r.active ? 'due ' + shortDate(r.next_due) : 'switched off');
    row.append(next);
    if (r.procedure && r.procedure !== r.name) row.append(el('span', 'hint', '· ' + r.procedure));
    row.append(el('div', 'spacer'));
    if (may) {
      const edit = el('button', 'btn btn-ghost btn-sm', 'Edit');
      edit.onclick = () => editRule(a, r);
      row.append(edit);
      if (r.active) {
        const done = el('button', 'btn btn-ghost btn-sm', 'Done today');
        done.onclick = () => logDone(done, r);
        row.append(done);
      }
    }
    box.append(row);
  });
  return box;
}

async function schedule(button) {
  busy(button, true, 'Scheduling…');
  try {
    const r = await rpc('generate_maintenance_tasks', { p_farm: farm.id, p_horizon_days: 30 });
    toast(r.created
      ? `${r.created} maintenance task${r.created === 1 ? '' : 's'} added to the plan`
      : 'Nothing new — everything due is already scheduled (a unit set to seedling orders only makes no maintenance tasks: Farm setup › The week)', r.created ? 'ok' : '');
    await load();
  } catch (e) { busy(button, false); toast(e.message, 'bad'); }
}

async function logDone(button, rule) {
  busy(button, true, 'Saving…');
  try {
    // the farm's day (heart-test 17 Dec 2026): without p_on the database uses its own current_date (UTC), the day before
    // between midnight and 02:00 on the farm
    await rpc('log_maintenance', { p_rule: rule.id, p_on: data?.today || farmToday() });
    toast(`${rule.name} signed off — the clock starts again today`, 'ok');
    await load();
  } catch (e) { busy(button, false); toast(e.message, 'bad'); }
}

function editAsset(a) {
  const d = drawer(a ? a.name : 'Add equipment',
                   a ? 'What this machine is' : 'A pump, a filter, a controller…');
  const name = input({ value: a?.name || '', required: true });
  const type = selectBox(TYPES, a?.type || 'pump');
  const code = input({ value: a?.code || '', placeholder: 'left blank, one is made up' });
  const meter = input({ value: a?.meter_unit || '', placeholder: 'hours, m³ — or nothing' });
  const value = input({ type: 'number', step: '0.1', value: a?.meter_value ?? '' });

  d.body.append(field('Name', name));
  d.body.append(field('What it is', type));
  // save_asset never updates the code of an existing asset: shown, not editable (heart-test 17 Dec 2026)
  if (a) code.readOnly = true;
  d.body.append(field('Code', code, a ? 'Fixed once made. Used in task titles and on the label.' : 'Used in task titles and on the label.'));
  d.body.append(field('Meter reads in', meter, 'Leave empty when nothing counts up.'));
  d.body.append(field('Meter now', value));

  const cancel = el('button', 'btn', 'Cancel');
  cancel.onclick = d.close;
  const save = el('button', 'btn btn-primary', 'Save');
  save.onclick = async () => {
    if (!name.value.trim()) { toast('It needs a name', 'bad'); return; }
    // the database keeps what it has when these are emptied (heart-test 17 Dec 2026): say so rather than "Saved" with nothing changed
    if (a?.meter_unit && !meter.value.trim()) { toast('The meter unit cannot be emptied once set.', 'bad'); meter.value = a.meter_unit; return; }
    if (a && a.meter_value != null && value.value === '') { toast('Meter now cannot be emptied: give the reading.', 'bad'); value.value = a.meter_value; return; }
    busy(save, true, 'Saving…');
    try {
      await rpc('save_asset', { p: {
        id: a?.id ?? null, farm_id: farm.id, name: name.value.trim(),
        type: type.value, code: code.value.trim(),
        meter_unit: meter.value.trim(),
        meter_value: value.value === '' ? null : Number(value.value) } });
      d.close();
      toast('Saved', 'ok');
      await load();
    } catch (e) { busy(save, false); toast(e.message, 'bad'); }
  };
  d.footer.append(cancel, save);
}

let maintProcs = null, maintProcsFarm = null;   // the Maintenance procedures a routine may run, read again each time the editor opens
async function editRule(asset, r) {
  const d = drawer((r ? 'Routine' : 'New routine') + ' on ' + asset.name, 'What has to be done, and how often');
  {
    // read at each opening (a procedure approved or archived since is seen at once); the last list of this farm stands in when the read fails
    const had = maintProcsFarm === farm.id && maintProcs?.length;
    try {
      const all = await rpc('procedures', { p_farm: farm.id });
      maintProcs = (all.procedures || []).filter(p => p.family === 'Maintenance' && p.status === 'approved')
        .sort((a, b) => a.title.localeCompare(b.title));
      maintProcsFarm = farm.id;
    } catch (e) { if (!had) { maintProcs = null; toast(e.message, 'bad'); d.close(); return; } }
  }
  if (!maintProcs.length) {
    d.body.append(el('div', 'note warn', 'There is no approved Maintenance procedure yet. A routine runs one — add it under Maintenance › Preventive maintenance first.'));
    return;
  }
  // a routine runs a procedure (maintenance_rule.sop_id is required): without one it could never be saved (0.7.112)
  // a routine on a procedure no longer in the list (archived, draft) keeps it instead of silently taking the first
  const procOpts = maintProcs.map(p => [p.id, p.title]);
  if (r?.sop_id && !procOpts.some(o => o[0] === r.sop_id)) procOpts.unshift([r.sop_id, (r.procedure || 'Its procedure') + ' (current)']);
  const proc = selectBox(procOpts, r?.sop_id || maintProcs[0].id);
  const name = input({ value: r?.name || '', required: true });
  if (!r) { name.value = maintProcs[0].title; proc.onchange = () => { name.value = maintProcs.find(p => p.id === proc.value)?.title || name.value; }; }
  const every = input({ type: 'number', min: '1', value: r ? (r.every_days ?? '') : 30 });
  // a routine on the meter (every_days null) stays on the meter while the field is left empty (heart-test 17 Dec 2026)
  const onMeter = !!r && r.every_days == null;
  const last = input({ type: 'date', value: r?.last_done || '' });
  const active = selectBox([['true', 'On — makes tasks'], ['false', 'Switched off']], String(r?.active ?? true));

  d.body.append(field('Procedure', proc, 'The checklist the task runs.'));
  d.body.append(field('What it is called', name));
  d.body.append(field('Every, in days', every, onMeter ? 'On the meter: leave empty to keep it so, or give days to count by the calendar.' : undefined));
  d.body.append(field('Last done', last, 'The next one is counted from here.'));
  if (r) d.body.append(field('State', active));
  d.body.append(el('p', 'hint',
    'A routine becomes a real task when somebody presses "Schedule what is due"; ' +
    'the Friday planner then puts a name against it like any other job.'));

  const cancel = el('button', 'btn', 'Cancel');
  cancel.onclick = d.close;
  const save = el('button', 'btn btn-primary', 'Save');
  save.onclick = async () => {
    if (!name.value.trim()) { toast('It needs a name', 'bad'); return; }
    const keepMeter = onMeter && every.value.trim() === '';
    if (!keepMeter && (!/^\d+$/.test(every.value) || Number(every.value) < 1)) { toast('Every how many days? A whole number, 1 or more.', 'bad'); return; }
    // the database keeps the date it has when the field is emptied: say so rather than "Saved" with nothing changed
    if (r?.last_done && !last.value) { toast('Last done cannot be emptied — give the date it was really done.', 'bad'); last.value = String(r.last_done).slice(0, 10); return; }
    busy(save, true, 'Saving…');
    try {
      await rpc('save_maintenance_rule', { p: {
        id: r?.id ?? null, farm_id: farm.id, asset_id: asset.id, sop_id: proc.value,
        name: name.value.trim(), every_days: keepMeter ? null : Number(every.value),
        last_done: last.value || null, active: active.value === 'true' } });
      d.close();
      toast('Saved', 'ok');
      await load();
    } catch (e) { busy(save, false); toast(e.message, 'bad'); }
  };
  d.footer.append(cancel, save);
}

// counted from the farm's day, not the browser's
function isoIn(days) { return ymd(addDays(farmDate(), days)); }
