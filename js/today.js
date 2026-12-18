// ═══════════════════════════════════════════════════════════════════════════
// Today — the manager's "what needs me now" page (D1, 18 Dec 2026): the first tab of Dashboard.
// Farm view stays the wall screen. Every number is a count of rows somebody can open: each card is a link to the page or
// tab that lists them. Nothing is written and nothing new is asked of the database: app.dashboard (rpc 'dashboard'),
// app.to_decide ('to_decide'), labour_week, scouting_dates / scouting_day_light, and FarmNet's alarms through the
// farmnet function (a read, `quiet`). RLS decides what a person sees; a count the reader may not act on comes back 0.
// Also exports readCounts() for the rail's numbers (D2, app.js).
// ═══════════════════════════════════════════════════════════════════════════
import { rpc } from './api.js';
import { ask } from './farmnet/shell.js';
import { el, loading, emptyState, pageHead, farmDate, ymd, addDays, mondayOf, farmToday } from './ui.js';

const unitsOf = f => f?.site ? f.units : f ? [f] : [];
const soft = p => Promise.resolve(p).then(v => ({ v }), e => ({ e: e?.message || String(e) }));
const sum = (list, pick) => list.reduce((n, x) => n + Number(pick(x) || 0), 0);

// ── what is read ────────────────────────────────────────────────────────────
// the dashboard and to_decide of each unit of the site; the purchase orders are counted by the database for the sister
// units together, so those two are taken from the first unit only (not added twice)
export async function readBase(farm) {
  const us = unitsOf(farm);
  const rows = await Promise.all(us.map(async u => {
    const [d, t] = await Promise.all([soft(rpc('dashboard', { p_farm: u.id })), soft(rpc('to_decide', { p_farm: u.id }))]);
    return { u, d: d.v || null, t: t.v || null, e: d.e || t.e || null };
  }));
  const dec = k => /^pos_/.test(k) ? Number(rows[0]?.t?.[k] || 0) : sum(rows, r => r.t?.[k]);
  return {
    rows,
    ok: rows.some(r => r.d || r.t),
    overdue: sum(rows, r => r.d?.tasks?.overdue),
    toApprove: dec('pos_to_approve') + dec('shop'),
    toReview: dec('forecast') + dec('corrections'),
    dec,
  };
}

// FarmNet's alarms now: a number, or null when this farm has no FarmNet (or it did not answer). A unit without a
// controller is not asked again for ten minutes.
const noFarmnet = new Map();
async function alarmsOf(u) {
  const at = noFarmnet.get(u.id);
  if (at && Date.now() - at < 600000) return null;
  try {
    const r = await ask(u, 'alarms_now');
    return Array.isArray(r) ? r.length : 0;
  } catch { noFarmnet.set(u.id, Date.now()); return null; }
}
export async function alarmsNow(farm) {
  const got = (await Promise.all(unitsOf(farm).map(alarmsOf))).filter(n => n != null);
  return got.length ? sum(got, n => n) : null;
}

// the rail's four numbers
export async function readCounts(farm) {
  const [b, alarms] = await Promise.all([readBase(farm), alarmsNow(farm)]);
  return { overdue: b.ok ? b.overdue : null, toApprove: b.ok ? b.toApprove : null, toReview: b.ok ? b.toReview : null, alarms };
}

// zones of the latest scouting round that were reported Not OK
async function scoutingNotOk(farm) {
  const out = { n: 0, day: null, names: [] };
  let any = false;
  for (const u of unitsOf(farm)) {
    const dates = await rpc('scouting_dates', { p_farm: u.id, p_before: null, p_limit: 1 });
    const d = Array.isArray(dates) ? dates[0] : null;
    if (!d) continue;
    any = true;
    const day = await rpc('scouting_day_light', { p_farm: u.id, p_day: d.day });
    const bad = (day?.units || day?.zones || []).filter(z => z.item?.task?.outcome === 'nok');
    out.n += bad.length;
    bad.forEach(z => out.names.push(z.name));
    if (!out.day || String(d.day) > String(out.day)) out.day = d.day;
  }
  return any ? out : null;
}

// harvests due on a day: from the dashboard's week calendar, or — for tomorrow when it falls in the next week — the
// dashboard asked for that day
async function harvestsOn(base, farm, day) {
  let n = 0, kg = 0, crops = new Set(), found = false;
  for (const r of base.rows) {
    let cal = r.d?.calendar || [];
    let hit = cal.find(c => String(c.date).slice(0, 10) === day);
    if (!hit && r.d) {
      const d2 = await soft(rpc('dashboard', { p_farm: r.u.id, p_on: day }));
      hit = (d2.v?.calendar || []).find(c => String(c.date).slice(0, 10) === day);
    }
    if (!hit) continue;
    found = true;
    (hit.harvests || []).forEach(h => { n++; kg += Number(h.kg || 0); if (h.crop) crops.add(h.crop); });
  }
  return found ? { n, kg: Math.round(kg), crops: [...crops] } : null;
}

// today's tasks, by person
async function tasksToday(farm) {
  const wk = await rpc('labour_week', { p_farm: farm.id, p_week: ymd(mondayOf(farmDate())) });
  const today = farmToday();
  const list = (wk?.tasks || []).filter(t => String(t.date).slice(0, 10) === today);
  const who = new Map();
  let done = 0;
  list.forEach(t => {
    const isDone = t.status === 'done';
    if (isDone) done++;
    const names = (t.workers || []).length ? t.workers.map(w => w.name) : ['Not assigned'];
    names.forEach(n => { const p = who.get(n) || { name: n, done: 0, left: 0 }; if (isDone) p.done++; else p.left++; who.set(n, p); });
  });
  return { total: list.length, done, left: list.length - done, people: [...who.values()].sort((a, b) => b.left - a.left || a.name.localeCompare(b.name)) };
}

// ── drawing ─────────────────────────────────────────────────────────────────
// one card: label, count, an arrow; a count of 0 is drawn quietly, a count that could not be read is a dash
function tile(label, n, href, { tone = '', hint = '', failed = false } = {}) {
  const a = el('a', 'today-card' + (failed ? ' failed' : n ? ' ' + tone : ' zero'));
  a.href = href;
  a.append(el('span', 'today-label', label), el('b', 'today-n', failed ? '—' : String(n)));
  const foot = el('span', 'today-foot');
  foot.append(el('span', 'hint', failed ? 'Could not read' : hint), el('span', 'today-go', '→'));
  a.append(foot);
  return a;
}

export async function renderToday(container, farm, _ctx) {
  const here = container;
  container.textContent = '';
  container.append(loading('Reading the farm…'));
  const base = await readBase(farm);
  if (!here.isConnected) return;
  const [tasks, scout, alarms] = await Promise.all([
    soft(tasksToday(farm)), soft(scoutingNotOk(farm)), soft(alarmsNow(farm)),
  ]);
  const today = farmToday(), tomorrow = ymd(addDays(farmDate(), 1));
  const [hToday, hTomorrow] = base.ok ? await Promise.all([soft(harvestsOn(base, farm, today)), soft(harvestsOn(base, farm, tomorrow))])
    : [{ e: 'no read' }, { e: 'no read' }];
  if (!here.isConnected) return;
  container.textContent = '';
  container.append(pageHead('Today', 'What needs you now. Each number opens the rows behind it.'));

  const failedBase = !base.ok;
  const issuesOpen = sum(base.rows, r => r.d?.issues?.open);
  const ordersAway = base.dec('pos_to_approve');
  const cards = [];
  cards.push(tile('Tasks overdue', base.overdue, '#/week/board', { tone: 'bad', failed: failedBase, hint: 'Not done, date passed' }));
  cards.push(tile('Tasks left today', tasks.v?.left ?? 0, '#/week/board', { failed: !!tasks.e,
    hint: tasks.v ? `${tasks.v.done} of ${tasks.v.total} done` : '' }));
  if (!scout.e && scout.v) {
    const s = scout.v;
    cards.push(tile('Zones scouted Not OK', s.n, '#/ipm/scouting', { tone: 'bad',
      hint: (s.day && String(s.day).slice(0, 10) !== today ? `Round of ${String(s.day).slice(0, 10)}` : 'Today\'s round') + (s.names.length ? ' · ' + s.names.slice(0, 3).join(', ') : '') }));
  } else if (scout.e) cards.push(tile('Zones scouted Not OK', 0, '#/ipm/scouting', { failed: true }));
  if (!alarms.e && alarms.v != null) cards.push(tile('FarmNet alarms now', alarms.v, '#/farmnet/alarms', { tone: 'bad', hint: 'Raised by the controller' }));
  const harv = (label, r, day) => r.e ? tile(label, 0, '#/grow/harvest', { failed: true })
    : tile(label, r.v?.n ?? 0, '#/grow/harvest', { tone: 'due', hint: r.v?.n ? `${r.v.kg} kg · ${r.v.crops.slice(0, 3).join(', ')}` : day });
  cards.push(harv('Harvest due today', hToday, 'Nothing due today'));
  cards.push(harv('Harvest due tomorrow', hTomorrow, 'Nothing due tomorrow'));
  cards.push(tile('Orders to approve', ordersAway + base.dec('shop'), '#/office/buy', { tone: 'warn', failed: failedBase,
    hint: [ordersAway ? `${ordersAway} purchase` : '', base.dec('shop') ? `${base.dec('shop')} from the shop` : ''].filter(Boolean).join(' · ') || 'Purchase and shop orders' }));
  cards.push(tile('Batches to review', base.toReview, '#/grow/check/forecast', { tone: 'warn', failed: failedBase,
    hint: [base.dec('forecast') ? `${base.dec('forecast')} forecast` : '', base.dec('corrections') ? `${base.dec('corrections')} field corrections` : ''].filter(Boolean).join(' · ') || 'Forecast and field corrections' }));
  cards.push(tile('Failed steps and issues', issuesOpen, '#/dashboard/decide/issues', { tone: 'warn', failed: failedBase, hint: 'Open, with feedback on the tab' }));

  const attention = cards.some(c => /\b(bad|warn|due)\b/.test(c.className));
  if (!attention && !failedBase) container.append(emptyState('Nothing needs you now'));
  const grid = el('div', 'today-grid');
  grid.append(...cards);
  container.append(grid);

  if (tasks.v?.people.length) {
    const box = el('div', 'card card-pad today-people');
    box.append(el('div', 'sec-title', 'Today\'s tasks by person'));
    const list = el('div', 'today-people-list');
    tasks.v.people.forEach(p => {
      const a = el('a', 'today-person');
      a.href = '#/week/board';
      a.append(el('span', null, p.name), el('span', 'hint', `${p.done} done`), el('b', p.left ? '' : 'zero', `${p.left} left`));
      list.append(a);
    });
    box.append(list);
    container.append(box);
  }
}
