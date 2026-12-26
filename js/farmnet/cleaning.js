// FarmNet › Irrigation: the settings of the disinfector (the Dismart), opened from the ✎ of its block (owner, 19 Dec 2026:
// "put pencil icon to open a new side window with the program setting modification (when, how long, and temperature diy
// setting for circuit a and b)"). Anyone who may read the farm opens it; the farm's Admin and Farm manager change
//   its program's on/off (a switch, at once), its days and its times (disi_set), and the two temperatures at which FarmNet
//   sends the water through the chiller (Route B) and back to the direct way (Route A) (chiller_set).
// Route A has no temperature of its own: on FarmNet it is open whenever Route B is not. The dose, the lamp, the tanks' levels
// and the temperatures that pause a run are shown and changed on FarmNet only. Read fresh (askNow), kept before each change
// (0312), read again after. The program and the chiller are two changes on FarmNet: one question, sent one after the other.
import { el, drawer, toast, busy, confirmDrawer, confirmPop, loading, field, fmtNum } from '../ui.js';
import { askNow, bad, nowLocal, num, short } from './shell.js';
import { runCommand, tagCmd } from '../registry.js';
import { historyOf } from './irrigation-actions.js';
import { kindIcon, pct as at } from './irrigation-day.js';
import { cleansOf, fillsOn, tod } from './irrigation-records.js';
import { CHILLER, DAYS_MODE, WEEK, chillerDiff, chillerWrong, cleaningDiff, cleansOnDay, cutShort, daysText, daysWrong, deviceOf, hhmm, hours, perDay, readChiller, readCleaning, runSince, secsOf, timesText, timesWrong } from './cleaning-plan.js';

const DAY = 86400;
const pct = s => `${(Math.max(0, Math.min(DAY, s)) / DAY) * 100}%`;
const line = (k, ...right) => { const r = el('div', 'fc-param'); r.append(el('span', null, k), ...right); if (right.length < 2) r.append(el('span')); return r; };
const val = v => el('b', null, v);

let open = false;   // one window at a time (a double press)
// d: the disinfector in the centre's status; routes: { A, B } signal sources, or null when the farm has no chiller route
export async function openCleaning(ctx, c, d, routes) {
  if (open) return;
  open = true;
  let dirty = () => false;
  const w = drawer(`${d.name} — settings`, `${c.name} · when it cleans, and when the chiller cools, as FarmNet holds it`, {
    guard: () => (dirty() ? confirmDrawer('Leave without saving?', 'What you changed is not sent to FarmNet.', 'Leave') : true),
    onClose: () => { open = false; },
  });
  w.body.append(loading('Reading the cleaning program…'));
  const devId = routes ? deviceOf(routes.B) : null;
  const soft = p => p.then(v => ({ v }), e => ({ e: e.message }));
  const [list, rule] = await Promise.all([
    soft(askNow(ctx.farm, 'disi_programs', { id: c.id, devId: d.id })),
    devId === null ? { none: true } : soft(askNow(ctx.farm, 'climate_diy_get', { deviceId: devId, funId: 2, SR: 0 })),
  ]);
  const programs = (Array.isArray(list.v) ? list.v : []).filter(p => num(p?.ID) !== null);
  const pars = [];
  for (const p of programs) pars.push(await soft(askNow(ctx.farm, 'disi_param', { id: c.id, proId: p.ID })));
  w.body.textContent = '';
  const close = () => { dirty = () => false; w.close(); };
  if (d.run) w.body.append(el('div', 'note', 'It is cleaning now. A change of its times or its on/off may stop this run.'));

  const parts = [];   // what may be saved: { diff(), wrong(), send(body), name }
  if (list.e) w.body.append(bad(`The cleaning programs could not be read: ${list.e}`));
  else if (!programs.length) w.body.append(el('div', 'hint', 'FarmNet lists no cleaning program for this machine.'));
  programs.forEach((p, i) => {
    const { v: par, e } = pars[i], name = String(p.NM ?? '').trim() || `Program ${p.ID}`;
    const box = el('div', 'ir-section ir-clean'); box.append(el('div', 'cx-kind-label', name)); w.body.append(box);
    if (e || !par || Number(par.ID) !== Number(p.ID)) { box.append(bad(e || 'FarmNet did not send this program.')); return; }
    const part = programPart(ctx, c, p, par, name, box);
    if (part) parts.push(part);
    w.body.append(historyOf(ctx, c, 'disinfection', { ID: p.ID, NM: name }, close));
  });

  if (!rule.none) {
    const box = el('div', 'ir-section ir-clean'); box.append(el('div', 'cx-kind-label', 'Chiller')); w.body.append(box);
    const part = chillerPart(ctx, c, devId, rule, box);
    if (part) parts.push(part);
    if (!rule.e) w.body.append(historyOf(ctx, c, 'chiller', { ID: devId, NM: 'Chiller' }, close));
  }
  if (!ctx.may) { w.body.append(el('div', 'hint', 'Only the farm admin and farm manager change these.')); return; }
  if (!parts.length) return;

  const changed = () => parts.map(x => ({ x, ...x.diff() })).filter(q => q.words.length);
  dirty = () => changed().length > 0;
  const save = el('button', 'btn btn-primary', 'Save…');
  save.onclick = async () => {
    if (save.disabled) return;
    const todo = changed();
    if (!todo.length) { toast('Nothing changed'); return; }
    const wrong = todo.map(q => q.x.wrong()).find(Boolean);
    if (wrong) { toast(wrong, 'bad'); return; }
    save.disabled = true;
    const say = `${todo.map(q => `${q.x.name}: ${q.words.join('; ')}`).join('. ')}. What FarmNet holds now is kept first: History puts it back.`;
    if (!(await confirmDrawer(`Change the settings of ${d.name} on FarmNet?`, say, 'Change it'))) { save.disabled = false; return; }
    busy(save, true, 'Sending…');
    const sent = [];
    for (const q of todo) {
      try {
        const res = await q.x.send(q.body);
        sent.push(q.x.name); q.x.saved();
        if (res?.warning) toast(`${q.x.name}: ${res.warning}`, 'bad');
      } catch (e) {
        // the first one is on FarmNet already: said, and only the rest is asked again
        w.body.prepend(el('div', 'note bad', `${q.x.name}: ${e.message}.${sent.length ? ` ${sent.join(' and ')}: changed already.` : ''}`));
        w.body.scrollTop = 0;
        busy(save, false, 'Save…');
        if (sent.length) setTimeout(ctx.redraw, 1200);
        return;
      }
    }
    toast(`${sent.join(' and ')} changed on FarmNet`, 'ok');
    close();
    setTimeout(ctx.redraw, 1200);
  };
  w.footer.append(save);
}

// ── its line on the 24-hour clock, under all the programs (owner, 20 Dec 2026): the times it is set to, pale, and the runs FarmNet
// lists, solid; the run going on is not listed until it ends, so it is drawn from the machine's status. A press opens the window.
// x: { p: its program or null (not read), par: in full or null, all: every program's name }; records: the machine's (unread: FarmNet
// did not give them); signals: the day's signals, its lamp's and its flow's among them, for a run FarmNet lost; past: the day on show is not today (then what was planned is not known); stale: a kept copy of the status
export function cleanRow(ctx, c, d, x, { records, signals, unread, day, past, stale, open }, decorate) {
  const { p, par } = x, name = String(p?.NM ?? '').trim(), was = par ? readCleaning(par) : null;
  const row = el('div', 'ir-row is-open is-clean'), several = x.all.length > 1;
  row.dataset.clean = `${d.id}-${p?.ID ?? 0}`; row.dataset.kind = 'uv';
  row.tabIndex = 0; row.setAttribute('role', 'button'); row.setAttribute('aria-label', `${d.name}${several ? `, ${name}` : ''}: its times and its settings`);
  row.onclick = open;
  row.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };

  const now = past ? null : tod(nowLocal());
  const run = past || stale || !d.run ? null : (d.disiList || []).find(y => !several || (String(y?.N ?? '').trim() === name && /^(running|正在运行|运行中)$/i.test(String(y?.ST ?? '').trim()))) || (several ? null : {});
  const { bars, since: lit } = cleansOf({ records, signals, centre: c.id, id: d.id, day, name, names: x.all, first: !several || p?.ID === x.first, going: !past && (stale || !!d.run) });
  const vol = bars.reduce((a, b) => a + b.vol, 0), broke = bars.filter(b => cutShort(b.why));
  // the lamp comes on some minutes after the run's time: then it is that time
  const set = run && was ? runSince(was.slots, now, bars) : null, since = !run ? null : lit === null || (set !== null && lit >= set && lit - set <= 6) ? set : lit;
  const left = /^\d+:\d{2}/.exec(String(run?.TM ?? ''))?.[0];

  const title = el('b', null, several ? `${d.name} · ${name}` : d.name); title.prepend(kindIcon('uv'));
  const lab = el('div', 'ir-label');
  lab.append(title);
  if (past) lab.append(el('span', 'hint', bars.length ? `${bars.length} × cleaned${vol > 0 ? ` · ${fmtNum(vol, 2)} m³` : ''}` : unread ? 'not read' : 'did not clean'),
    el('span', 'hint', bars.map(b => `${hhmm(b.a * 60)}–${hhmm(b.b * 60)}`).join(', ')), el('span', 'hint', broke.length ? `cut short: ${broke[broke.length - 1].why}` : ''));
  else lab.append(el('span', 'hint', was?.days ? `${name || 'Cleaning'} · ${daysText({ ...was.days, from: '', to: '' })}` : name || 'its program could not be read'),
    el('span', 'hint', was?.timed ? timesText(was.slots) : was ? 'not started by the clock' : ''),
    el('span', 'hint', run ? `cleaning now${left ? ` · ${left} left` : ''}` : was?.on === false ? 'switched off' : broke.length && broke[broke.length - 1] === bars[bars.length - 1] ? `cut short: ${broke[broke.length - 1].why}`
      : d.dNext && d.dNext !== '----' && !stale ? `next ${short(d.dNext)}` : ''));

  const tr = el('div', 'ir-track');
  const piece = (cls, a, b, say) => { const n = el('div', cls); n.style.left = at(a); n.style.width = `max(5px, calc(${at(b)} - ${at(a)}))`; n.title = say; tr.append(n); };
  if (!past && was?.timed && was.on !== false && cleansOnDay(was.days, day) !== false) {
    was.slots.filter(s => s.use && s.st !== null && s.et !== null && s.et > s.st).forEach(s => piece('ir-plan', s.st / 60, s.et / 60, `planned ${hhmm(s.st)}–${hhmm(s.et)} · ${hours(s.et - s.st)}`));
  }
  bars.forEach(b => piece(`ir-done${cutShort(b.why) ? ' is-cut' : ''}`, b.a, b.b, `cleaned ${b.signal ? 'about ' : ''}${hhmm(b.a * 60)}–${hhmm(b.b * 60)} · ${hours((b.b - b.a) * 60)}${b.vol > 0 ? ` · ${fmtNum(b.vol, 2)} m³` : ''}`
    + `${b.manual ? ' · started by hand' : ''}${b.signal ? ` · ${unread ? 'FarmNet\'s list was not read' : 'not in FarmNet\'s list'}: from its UV lamp` : ''}${b.why ? ` · ended: ${b.why}` : ''}`));
  if (run && now !== null) piece('ir-done is-now', since ?? now, now, `cleaning now${since === null ? '' : ` since ${hhmm(since * 60)}`}${left ? ` · ${left} left` : ''}. FarmNet lists a run once it has ended`);
  decorate(tr);
  if (unread) { const n = el('span', 'ir-fill-note hint', 'its runs could not be read'); if (tr.querySelector('.ir-plan, .ir-done')) tr.title = n.textContent; else tr.append(n); }
  if (past ? !bars.length && !unread : was?.on === false) row.classList.add('is-off');
  if (ctx.may && !past && was) {
    tagCmd(row, 'disi_set', p.ID);
    const ctl = el('div', 'ir-ctl');
    ctl.onclick = e => e.stopPropagation(); ctl.onkeydown = e => e.stopPropagation();
    ctl.append(onOff(ctx, c, p, was, name || d.name));
    lab.append(ctl);
  }
  row.append(lab, tr);
  return row;
}

// ── one cleaning program: on/off, days, times ──
function programPart(ctx, c, p, par, name, box) {
  const was = readCleaning(par), st = structuredClone(was);
  const on = el('div', 'fc-param ir-mix-on');
  on.append(el('span', null, 'Program'), val(was.on === null ? '—' : was.on ? 'On' : 'Off'), ctx.may ? onOff(ctx, c, p, was, name) : el('span'));
  box.append(on);

  if (st.days) {
    if (ctx.may) box.append(daysRow(st.days));
    else box.append(line('Days', val(daysText(st.days))));
  }
  if (!was.timed) box.append(el('div', 'hint', 'It does not start by the clock: its start is changed on FarmNet.'));
  else {
    const bar = el('div', 'ir-track ir-prog-bar'), sum = el('div', 'hint'), rows = el('div', 'ir-prog-slots'), head = el('div', 'ir-clean-h');
    head.append(el('span', null, 'Times'), sum);
    const paint = () => {
      const out = [];
      for (let h = 0; h <= 24; h += 6) { const t = el('span', 'ir-hour' + (h === 24 ? ' is-end' : ''), String(h).padStart(2, '0')); t.style.left = pct(h * 3600); out.push(t); }
      st.slots.forEach(s => {
        if (!s.use || s.st === null || s.et === null || s.et <= s.st) return;
        const b = el('div', 'ir-window'); b.style.left = pct(s.st); b.style.width = `max(4px, ${pct(s.et - s.st)})`; b.title = `${hhmm(s.st)}–${hhmm(s.et)}`; out.push(b);
      });
      bar.replaceChildren(...out);
      const bad2 = timesWrong(st.slots, st.warm);
      sum.textContent = bad2 || `${hours(perDay(st.slots))} a day`;
      sum.classList.toggle('ir-off', !!bad2);
    };
    // FarmNet has a fixed number of places: the empty ones come one by one, with "Add a time"
    const shown = new Set(was.slots.filter(s => s.use || (s.et ?? 0) > 0).map(s => s.i));
    const draw = () => {
      rows.replaceChildren(...st.slots.filter(s => shown.has(s.i)).map(s => slotRow(ctx, s, was.slots[s.i], paint)));
      const free = st.slots.find(s => !shown.has(s.i));
      if (ctx.may && free) {
        const add = el('button', 'btn btn-sm', '＋ Add a time'); add.type = 'button';
        add.onclick = () => { shown.add(free.i); Object.assign(free, { use: true, st: null, et: null }); draw(); rows.querySelectorAll('input[type=time]')[(shown.size - 1) * 2]?.focus(); };
        rows.append(add);
      }
      paint();
    };
    box.append(head, bar, rows);
    draw();
  }

  const fact = (k, v, u) => { const x = num(v); return x === null ? null : `${k} ${fmtNum(x, 0)}${u}`; };
  const facts = [fact('dose', par.DOV, ' mJ/cm²'), num(par.UPT) ? `lamp warm-up ${hours(num(par.UPT))}` : null, fact('pauses above', par.STP, ' °C'), fact('goes on under', par.RTP, ' °C')].filter(Boolean);
  box.append(el('div', 'hint', `${facts.length ? `Also set: ${facts.join(' · ')}. ` : ''}The dose, the lamp, the tank levels, the acid and these limits are changed on FarmNet only.`));
  if (!ctx.may) return null;
  return {
    name,
    diff: () => cleaningDiff(was, st),
    wrong: () => { const b = cleaningDiff(was, st).body; return (b.days && daysWrong(st.days)) || (b.times && timesWrong(st.slots, st.warm)) || null; },
    send: changes => runCommand('disi_set', { id: c.id, proId: p.ID, changes }, { ctx }),
    saved: () => { was.days = structuredClone(st.days); was.slots = structuredClone(st.slots); },
  };
}

// its on/off: at once, as a mixing program's (the function changes it alone, so that its copy stays one of days and times)
function onOff(ctx, c, p, was, name) {
  const sw = tagCmd(el('button', 'switch'), 'disi_set', p.ID); sw.type = 'button';
  sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(!!was.on)); sw.setAttribute('aria-label', `${name}: ${was.on ? 'on' : 'off'}`);
  const grey = yes => { sw.setAttribute('aria-disabled', String(!!yes)); sw.classList.toggle('is-disabled', !!yes); };
  grey(was.fixed);
  sw.title = was.fixed || (was.on ? 'On: it cleans by itself at its times. Click to switch it off' : 'Off: it does not clean. Click to switch it on');
  sw.onclick = async () => {
    if (sw.getAttribute('aria-disabled') === 'true') return;
    grey(true);
    let res = null;
    const ok = await confirmPop(`Switch "${name}" ${was.on ? 'off' : 'on'}?`,
      was.on ? 'The water is not cleaned until it is switched on again: what is in the day tank goes to the plants as it is.'
        : `It cleans again by itself: ${timesText(was.slots)}. Inside one of these times it may start at once.`,
      was.on ? 'Switch off' : 'Switch on', was.on,
      { work: async () => { res = await runCommand('disi_set', { id: c.id, proId: p.ID, changes: { on: !was.on } }, { ctx }); return res; },
        waiting: `Switching ${was.on ? 'off' : 'on'} on FarmNet… this can take up to a minute` });
    if (!ok) { grey(was.fixed); return; }
    was.on = !was.on;
    sw.setAttribute('aria-checked', String(was.on)); sw.setAttribute('aria-label', `${name}: ${was.on ? 'on' : 'off'}`);
    if (sw.previousElementSibling) sw.previousElementSibling.textContent = was.on ? 'On' : 'Off';
    grey(was.fixed);
    toast(`"${name}" switched ${was.on ? 'on' : 'off'} on FarmNet`, 'ok');
    if (res?.warning) toast(res.warning, 'bad');
    setTimeout(ctx.redraw, 1200);
  };
  return sw;
}

function daysRow(d) {
  const box = el('div', 'ir-prog-days');
  const ms = el('select', 'input'); ms.setAttribute('aria-label', 'Which days');
  DAYS_MODE.forEach(([v, t]) => { const o = el('option', null, t); o.value = String(v); ms.append(o); });
  ms.value = String(d.mode);
  const every = el('input', 'input ir-prog-pct'); every.type = 'number'; every.min = '1'; every.max = '365'; every.value = String(d.every);
  every.oninput = () => { d.every = Number(every.value); };
  const ev = el('span', 'ir-prog-inline'); ev.append('every', every, 'days');
  const wk = el('span', 'ir-prog-week');
  WEEK.forEach((name, i) => {
    const l = el('label'), x = el('input'); x.type = 'checkbox'; x.checked = !!((d.weekdays >> i) & 1);
    x.onchange = () => { d.weekdays = x.checked ? d.weekdays | (1 << i) : d.weekdays & ~(1 << i); };
    l.append(x, name); wk.append(l);
  });
  const date = k => { const x = el('input', 'input'); x.type = 'date'; x.value = d[k]; x.setAttribute('aria-label', k === 'from' ? 'First day' : 'Last day (empty: no end)');
    // the first day cannot be emptied: FarmNet needs one
    x.onchange = () => { if (k === 'from' && !x.value) x.value = d.from; d[k] = x.value; }; return x; };
  const range = el('span', 'ir-prog-inline'); range.append('from', date('from'), 'until', date('to'));
  const show = () => { ev.hidden = d.mode !== 1; wk.hidden = d.mode !== 2; };
  ms.onchange = () => { d.mode = Number(ms.value); show(); };
  show();
  box.append(ms, ev, wk, range);
  const r = el('div', 'ir-prog-daysrow'); r.append(el('span', null, 'Days'), box);
  return r;
}

// one time: in use, from, to, how long
function slotRow(ctx, s, old, paint) {
  const r = el('div', 'fc-param ir-prog-slot');
  const use = el('input'); use.type = 'checkbox'; use.checked = s.use; use.title = 'In use'; use.setAttribute('aria-label', `Time ${s.i + 1} in use`);
  const long = el('span', 'hint');
  const tell = () => { long.textContent = s.st !== null && s.et !== null && s.et > s.st ? hours(s.et - s.st) : ''; r.classList.toggle('is-off', !s.use); paint(); };
  const time = (k, label) => {
    const x = el('input', 'input'); x.type = 'time'; x.step = '60'; x.value = s[k] === null ? '' : hhmm(s[k]); x.setAttribute('aria-label', `Time ${s.i + 1}: ${label}`);
    // the same hour and minute as FarmNet's keep its seconds
    x.oninput = () => { s[k] = x.value ? (old[k] !== null && hhmm(old[k]) === x.value ? old[k] : secsOf(x.value)) : null; tell(); };
    return x;
  };
  const a = time('st', 'from'), b = time('et', 'to');
  [use, a, b].forEach(x => { x.disabled = !ctx.may; });
  use.onchange = () => { s.use = use.checked; tell(); };
  const left = el('span', 'ir-prog-slot-l'); left.append(use, el('span', 'hint', `${s.i + 1}`));
  const times = el('span', 'ir-prog-times'); times.append(a, el('span', 'hint', 'to'), b);
  r.append(left, times, long);
  tell();
  return r;
}

// ── the chiller's two temperatures ──
function chillerPart(ctx, c, devId, rule, box) {
  if (rule.e) { box.append(bad(`The chiller's temperatures could not be read: ${rule.e}`)); return null; }
  const was = readChiller(rule.v);
  if (!was) { box.append(el('div', 'hint', 'FarmNet does not hold the rule known here (one temperature to start, one to stop): it is changed on FarmNet.')); return null; }
  const st = { ...was };
  if (!ctx.may) box.append(line('Starts at', val(`${was.on_at} °C`)), line('Stops under', val(`${was.off_under} °C`)));
  else {
    const two = el('div', 'ir-targets');
    const deg = (k, label) => {
      const i = el('input', 'input'); i.type = 'number'; i.min = String(CHILLER.min); i.max = String(CHILLER.max); i.step = '0.5'; i.value = String(was[k]);
      i.oninput = () => { st[k] = i.value.trim() === '' ? null : Number(Number(i.value).toFixed(1)); };
      return field(label, i);
    };
    two.append(deg('on_at', 'Starts at (°C)'), deg('off_under', 'Stops under (°C)'));
    tagCmd(two, 'chiller_set', devId);
    box.append(two);
  }
  box.append(el('div', 'hint', 'The temperature of the water in this machine, which the UV lamp warms: not the day tank\'s. From the first, the water goes through the chiller and the sump (Route B) until it is under the second; otherwise straight to the day tank (Route A). It works only while the machine cleans.'));
  if (!ctx.may) return null;
  return {
    name: 'Chiller',
    diff: () => chillerDiff(was, st),
    wrong: () => chillerWrong(was, st),
    send: changes => runCommand('chiller_set', { id: c.id, devId, changes }, { ctx }),
    saved: () => { Object.assign(was, st); },
  };
}
