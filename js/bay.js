// ═══════════════════════════════════════════════════════════════════════════
// A bay's page (28 Dec 2026), #/bay/<zone id>: how it stands in one sentence, the three things a person records there, its
// days on one time axis (bay-chart.js), what each cultivar gives, what is planted row by row, the holds, the AI's opinion.
// Opened from a bay's name on the other pages; no entry in the menu. One read, bay_page: six weeks up to today.
// ═══════════════════════════════════════════════════════════════════════════
import { openFast, rpc, select } from './api.js';
import { el, loading, toast, busy, emptyState, fmtNum, shortDate, farmWhen, parseYmd, addDays, ymd } from './ui.js';
import { bayChart } from './bay-chart.js';
import { bayHref, bayShort, rowName } from './bay-link.js';
import { cultivarTable } from './yield.js';
import { openDrain, openHarvest, openPlanting, openSpray } from './farmlog-forms.js';
import { askOpinion, opinionFault, opinionLine, opinionParts } from './scouting/opinion-view.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;

// the bay the address names (its id, or its code), and the unit it stands in: on a site the page is given both units
async function find(farm, arg) {
  const units = farm.site ? farm.units : [farm];
  const mine = `select=id,code,farm_id&farm_id=in.(${units.map(u => u.id).join(',')})`;
  const rows = await select('zone', arg ? (UUID.test(arg) ? `${mine}&id=eq.${encodeURIComponent(arg)}` : `${mine}&code=eq.${encodeURIComponent(arg)}`) : `${mine}&order=code&limit=1`);
  const z = rows?.[0];
  return z && { id: z.id, unit: units.find(u => u.id === z.farm_id) };
}

export async function renderBay(mount, farm, ctx = {}) {
  mount.replaceChildren(loading('Opening the bay…'));
  let at;
  try { at = await find(farm, ctx.arg); }
  catch (e) { if (mount.isConnected) mount.replaceChildren(el('div', 'note bad', e.message)); return; }
  if (!mount.isConnected) return;
  if (!at?.unit) {
    const a = el('a', 'btn btn-sm', 'Farm log'); a.href = '#/log';
    mount.replaceChildren(emptyState('No such bay in this unit.', a)); return;
  }
  const load = (fresh = false) => openFast([['bay_page', { p_farm: at.unit.id, p_zone: at.id }]], {
    fresh,
    show: ([d]) => (d?.zone ? paint(mount, at.unit, d, () => load(true)) : mount.replaceChildren(emptyState('Nothing to show for this bay.'))),
    failed: e => mount.replaceChildren(el('div', 'note bad', e.message)),
    stillHere: () => mount.isConnected,
  });
  await load();
}

// ── one sentence of how it stands, from the records ──
const DRAIN_SAYS = { salt: 'Drain EC high', dry: 'Little drain', wet: 'A lot of drain', hungry: 'Drain EC low', ph: 'Drain pH off', drippers: 'Drain: count the drippers again' };
const kgText = v => fmtNum(v, v < 10 ? 1 : 0);
export function situation(d) {
  const back = k => ymd(addDays(parseYmd(d.today), -k)), sum = (a, b) => (d.harvest || []).filter(h => h.day >= a && h.day <= b).reduce((t, h) => t + (Number(h.kg) || 0), 0);
  const now = sum(back(6), d.today), before = sum(back(13), back(7)), out = [];
  if (now) {
    const p = before ? Math.round(100 * (now - before) / before) : null;
    out.push(`${kgText(now)} kg picked last 7 days${p == null ? '' : p === 0 ? ', the same as the week before' : `, ${Math.abs(p)} % ${p < 0 ? 'less' : 'more'} than the week before`}.`);
  } else if (before) out.push(`Nothing picked last 7 days, ${kgText(before)} kg the week before.`);
  else if ((d.harvest || []).length) out.push(`Last picked ${shortDate(d.harvest[d.harvest.length - 1].day)}.`);
  else {
    const p = d.plantings || [];
    if (!p.length) out.push('Nothing planted.');
    else { const next = p.map(x => x.harvest_start).filter(x => x && x >= d.today).sort()[0]; out.push(next ? `Nothing picked yet, first harvest ${shortDate(next)}.` : 'Nothing picked in six weeks.'); }
  }
  const last = (d.drain || [])[d.drain.length - 1];
  if (last) {
    const age = Math.round((parseYmd(d.today) - parseYmd(last.day)) / 864e5);
    if (age > 3) out.push(`Last drain reading ${age} days ago.`);
    else { const said = [...new Set((last.say || []).map(s => DRAIN_SAYS[s.code]).filter(Boolean))]; out.push(said.length ? said.join('. ') + '.' : last.pct == null && last.ec_gap == null ? '' : 'Drain good.'); }
  } else if (d.zone.drain) out.push('No drain reading in six weeks.');
  const open = (d.cases || []).filter(c => c.status !== 'closed').length;
  if (open) out.push(`${open} case${open === 1 ? '' : 's'} open.`);
  return out.filter(Boolean).join(' ');
}

function paint(mount, farm, d, again) {
  const z = d.zone, name = bayShort(z.name) || z.code, rest = String(z.name || '').split(' · ').slice(1).join(' · ');
  // ── its name between its neighbours, the sentence, the three buttons ──
  const head = el('div', 'by-head');
  const bays = d.bays || [], i = bays.findIndex(b => b.id === z.id);
  const step = (b, side) => {
    if (!b) return el('span', 'by-step');
    const a = el('a', 'btn btn-ghost by-step', side < 0 ? `‹ ${bayShort(b.name) || b.code}` : `${bayShort(b.name) || b.code} ›`);
    a.href = bayHref(b.id); a.setAttribute('aria-label', `${side < 0 ? 'Previous' : 'Next'} bay, ${bayShort(b.name)}`); return a;
  };
  const who = el('div', 'by-name'); who.append(el('h2', null, name), el('span', 'hint', [rest, z.m2 ? `${fmtNum(z.m2)} m²` : null].filter(Boolean).join(' · ')));
  const nav = el('div', 'by-nav'); nav.append(step(bays[i - 1], -1), who, step(bays[i + 1], 1));
  head.append(nav, el('p', 'by-say', situation(d)));
  if (d.may_write) {
    const acts = el('div', 'by-acts');
    const b = (label, open, cls = '') => { const n = el('button', 'btn ' + cls, label); n.type = 'button'; n.onclick = () => open(farm, { zone_id: z.id, after: again }); acts.append(n); };
    b('Harvest', openHarvest, 'btn-primary'); if (z.drain) b('Drain', openDrain); b('Spray', openSpray);
    head.append(acts);
  }
  const out = [head];
  (d.holds || []).forEach(h => out.push(el('div', 'note warn by-hold', h.unknown || !h.until ? `${h.product} on ${shortDate(h.done_on)}: read the label before picking ${h.crop}.` : `Do not pick ${h.crop} before ${shortDate(h.until)}: ${h.product}, ${shortDate(h.done_on)}.`)));

  const chart = el('div', 'card card-pad by-card'); chart.append(bayChart(d), ...corrections(d, farm, again));
  out.push(chart);
  if ((d.yield || []).length) { const c = el('div', 'card card-pad by-card'); c.append(el('div', 'sec-title', 'Cultivars, since planting'), cultivarTable(d.yield)); out.push(c); }
  out.push(planted(d, farm, again), opinion(d, farm, again));
  mount.replaceChildren(...out);
}

// ── the records behind the chart, for who may correct them: closed until asked, each opens the form it was typed in ──
function corrections(d, farm, again) {
  const mine = [...(d.harvest || []).map(r => ({ r, day: r.day, open: openHarvest, text: `Harvest · ${r.crop} ${fmtNum(r.kg, 1)} kg` })),
    ...(d.drain || []).map(r => ({ r, day: r.day, open: openDrain, text: `Drain${r.time ? ' ' + r.time : ''}${r.pct == null ? '' : ` · ${fmtNum(r.pct)} %`}` }))].filter(x => x.r.may_fix);
  const sprayed = d.may_write ? (d.sprays || []).filter(s => s.treatment_id) : [];
  if (!mine.length && !sprayed.length) return [];
  const box = el('details', 'by-days by-fix'), list = el('div', 'by-fixes');
  box.append(el('summary', null, 'Correct a record'), list);
  const draw = (all, note) => list.replaceChildren(...all.sort((a, b) => b.day.localeCompare(a.day)).map(x => {
    const b = el('button', 'btn btn-sm btn-ghost'); b.type = 'button'; b.append(el('b', null, shortDate(x.day)), ` ${x.text}`);
    b.onclick = () => x.open(farm, { row: x.r, after: again });
    return b;
  }), ...(note ? [el('div', 'hint', note)] : []), ...(!all.length && !note ? [el('div', 'hint', 'Nothing here is yours to correct.')] : []));
  let asked = false;
  box.addEventListener('toggle', async () => {
    if (!box.open || asked) return;
    asked = true;
    draw(mine, sprayed.length ? 'Reading the sprays…' : '');
    if (!sprayed.length) return;
    // the page holds a line a product; the spray as it was typed is in the farm log
    const days = sprayed.map(s => s.day).sort(), ids = new Set(sprayed.map(s => s.treatment_id));
    try {
      const log = await rpc('farm_log', { p_farm: farm.id, p_from: days[0], p_to: days[days.length - 1] });
      draw([...mine, ...(log?.spray || []).filter(t => ids.has(t.id) && (t.may_fix || t.may_check)).map(t => ({ r: t, day: t.day, open: openSpray, text: `Spray ${t.code} · ${(t.products || []).map(p => p.name).join(', ')}` }))]);
    } catch (e) { asked = false; draw(mine, `The sprays could not be read: ${e.message}`); }
  });
  return [box];
}

// ── what stands there, row by row ──
function planted(d, farm, again) {
  const c = el('div', 'card card-pad by-card');
  c.append(el('div', 'sec-title', 'Planted'));
  const list = d.plantings || [];
  if (!list.length) { c.append(emptyState('Nothing planted in this bay.')); return c; }
  const date = v => (v ? shortDate(v) : '—');
  list.forEach(p => {
    const box = el('section', 'by-plant'), h = el('div', 'row');
    h.append(el('b', null, p.crop), el('span', 'hint', [p.position, p.lot && `lot ${p.lot}`, `planted ${date(p.day)}`, p.plants ? `${fmtNum(p.plants)} plants` : null].filter(Boolean).join(' · ')));
    if (p.may_fix) { const b = el('button', 'btn btn-sm btn-ghost', (p.rows || []).length ? 'Correct' : 'Add the rows'); b.type = 'button'; b.onclick = () => openPlanting(farm, { row: p, after: again }); h.append(el('span', 'spacer'), b); }
    box.append(h);
    if ((p.rows || []).length) {
      const t = el('table', 'table'), tb = el('tbody');
      t.innerHTML = '<thead><tr><th>Row</th><th>Cultivar</th><th>Rootstock</th><th class="num">Plants</th><th>Planted</th><th>Trellised</th></tr></thead>';
      p.rows.forEach(r => {
        const tr = el('tr'), cv = el('td', null, r.cultivar); if (r.note) cv.append(el('div', 'hint', r.note));
        tr.append(el('td', null, rowName(r.row_no, p.position)), cv, el('td', null, r.rootstock || '—'), el('td', 'num', fmtNum(r.plants)), el('td', null, date(r.planted_on)), el('td', null, date(r.trellised_on)));
        tb.append(tr);
      });
      t.append(tb);
      const w = el('div', 'yd-scroll'); w.append(t); box.append(w);
    }
    c.append(box);
  });
  return c;
}

// ── the AI's latest opinion on the bay, and a new one ──
function opinion(d, farm, again) {
  const op = d.opinion, c = el('div', 'card card-pad pd-ai by-card'), h = el('div', 'pd-ai-head');
  const label = op ? '✦ Ask again' : '✦ Ask the AI', ask = el('button', 'btn btn-sm', label); ask.type = 'button';
  ask.title = 'The AI reads what was recorded here over the last 30 days';
  ask.onclick = async () => {
    busy(ask, true, 'The AI is reading 30 days…');
    try { await askOpinion(farm, d.zone.id); await again(); if (ask.isConnected) busy(ask, false, label); }
    catch (e) { busy(ask, false, label); toast(opinionFault(e), 'bad'); }
  };
  h.append(el('b', null, '✦ AI opinion'), el('span', 'hint', op ? farmWhen(op.created_at) : 'not asked yet'), el('span', 'spacer'));
  h.append(ask);
  c.append(h);
  if (op) { const b = el('div', 'pd-ai-body'); b.append(opinionLine(op), ...opinionParts(op), el('div', 'hint', 'The AI proposes; you decide.')); c.append(b); }
  return c;
}
