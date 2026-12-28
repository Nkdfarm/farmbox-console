// ═══════════════════════════════════════════════════════════════════════════
// Grow › Farm log (28 Dec 2026): the farm's own records, one tab each — Harvest, Drain, Sprays, Planting, Seedlings.
// One read (farm_log) for the period, one table a tab; a row opens the small form it was typed in (farmlog-forms.js) to
// correct or remove it, for who may. #/log/drain opens a tab. Sprays is the register an auditor asks for.
// ═══════════════════════════════════════════════════════════════════════════
import { openFast } from './api.js';
import { el, table, pageHead, loading, toast, busy, once, fmtNum, shortDate, emptyState } from './ui.js';
import { periodPicker, periodRange, periodValue } from './period.js';
import { exportFarmLog } from './export.js';
import { bayLink, bayShort } from './bay-link.js';
import { METHODS, boardOf, checkSpray, numFault, numOf, openDrain, openHarvest, openHarvestDay, openPlanting, openSeedling, openSpray, saveSeedling } from './farmlog-forms.js';

const PERIOD_KEY = 'fbc_log_period';
const VALID = ['week', '4weeks', 'season', 'custom'];
const TABS = [['harvest', 'Harvest'], ['drain', 'Drain'], ['sprays', 'Sprays'], ['planting', 'Planting'], ['seedlings', 'Seedlings']];
const DATA = { harvest: 'harvest', drain: 'drain', sprays: 'spray', planting: 'planting', seedlings: 'seedlings' };

const n = (v, dp = 0) => (v == null ? '—' : fmtNum(v, dp));
const two = (top, under) => { const b = el('div'); b.append(top instanceof Node ? top : el('b', null, top)); if (under) b.append(under instanceof Node ? under : el('div', 'hint', under)); return b; };
const bay = (v, r) => bayLink(r.zone_id, bayShort(r.zone_name) || r.zone, 'fl-nw');
const tight = text => el('span', 'fl-nw', text);          // a day, a number: never on two lines
const when = (v, r) => tight([shortDate(v), r.time].filter(Boolean).join(' '));
const amber = text => el('div', 'fl-flag', text);

export async function renderFarmLog(mount, farm, ctx = {}) {
  const tab = TABS.some(([k]) => k === ctx.arg) ? ctx.arg : 'harvest';
  const period = () => periodValue(PERIOD_KEY, VALID, {}, '4weeks');
  const load = (fresh = false) => {
    const r = periodRange(period(), { key: PERIOD_KEY });
    return openFast([['farm_log', { p_farm: farm.id, p_from: r.from, p_to: r.to }]], {
      fresh,
      show: ([d]) => paint(d || {}),
      waiting: () => mount.replaceChildren(loading('Reading the farm log…')),
      failed: e => mount.replaceChildren(el('div', 'note bad', e.message)),
      stillHere: () => mount.isConnected,
    });
  };
  const again = () => load(true);
  // corrected or removed by whoever may; the others read the table
  const may = (r, d) => r.may_fix || r.may_check || (r.may_fix === undefined && d.may_plant);      // the agronomist corrects any spray (may_check)
  const open = (form, d) => ({ onRow: r => { if (may(r, d)) form(farm, { row: r, after: again }); else toast('Only a manager corrects this now'); }, rowClass: r => (may(r, d) ? '' : 'fl-fixed') });

  let shown = null;
  function paint(d) {
    shown = d;
    const rows = d[DATA[tab]] || [];
    const btn = (label, cls, go) => { const b = el('button', 'btn ' + cls, label); b.type = 'button'; b.onclick = go; return b; };
    const acts = [];
    if (tab !== 'seedlings') acts.push(periodPicker({ key: PERIOD_KEY, value: period(), onPick: () => load() }));
    if (rows.length) acts.push(btn('Export CSV', 'btn-sm btn-ghost', () => { try { exportFarmLog(farm, tab, d.from, d.to, tab === 'seedlings' ? late(rows, d.today) : rows); } catch (e) { toast(e.message, 'bad'); } }));
    const adds = tab === 'planting' || tab === 'seedlings' ? d.may_plant : d.may_write;
    if (adds && tab === 'harvest') acts.push(btn('Add', '', () => openHarvest(farm, { after: again })), btn('Add a day', 'btn-primary', () => openHarvestDay(farm, { after: again })));
    else if (adds) acts.push(btn('Add', 'btn-primary', () => ({ drain: openDrain, sprays: openSpray, planting: openPlanting, seedlings: openSeedling })[tab](farm, { after: again })));
    if (adds) boardOf(farm).catch(() => { /* the form says it */ });      // so the form opens at once

    const chips = el('div', 'chips tab-chips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Farm log');
    TABS.forEach(([k, label]) => {
      const c = el('button', 'chip' + (k === tab ? ' on' : ''), label); c.type = 'button'; c.setAttribute('aria-pressed', String(k === tab));
      c.onclick = () => { if (k !== tab) location.hash = '#/grow/log/' + k; };
      chips.append(c);
    });
    const card = el('div', 'card fl-card');
    card.append(VIEW[tab](rows, d, open));
    mount.replaceChildren(pageHead(null, null, ...acts), chips, card);
  }

  // ── one table a tab ──
  const VIEW = {
    harvest: (rows, d, opts) => table([
      { key: 'day', label: 'Day', fmt: v => tight(shortDate(v)) },
      { key: 'zone', label: 'Bay', fmt: bay },
      { key: 'crop', label: 'Crop', fmt: (v, r) => {
        const b = two(v, (r.lines || []).map(l => `${l.cultivar} ${n(l.kg, 1)}`).join(' · '));
        (r.flags || []).forEach(f => b.append(amber(f.text)));
        return b; } },
      { key: 'kg', label: 'kg', align: 'right', fmt: v => n(v, 1) },
      { key: 'pieces', label: 'Pieces', align: 'right', fmt: v => n(v) },
      { key: 'avg_g', label: 'Average g', align: 'right', fmt: v => n(v) },
      { key: 'waste_kg', label: 'Rejects kg', align: 'right', fmt: v => (Number(v) ? n(v, 1) : '—') },
      { key: 'weight_source', label: 'Weight', fmt: v => (v === 'average' ? 'from an average' : v === 'weighed' ? 'on the scale' : 'not said') },
      { key: 'by', label: 'By' },
    ], rows, { empty: 'No picking in this period.', ...opts(openHarvest, d) }),

    drain: (rows, d, opts) => table([
      { key: 'day', label: 'Day', fmt: when },
      { key: 'zone', label: 'Bay', fmt: bay },
      { key: 'crop', label: 'Crop' },
      { key: 'inlet_ec', label: 'Feed', fmt: (v, r) => cup(r.inlet_ml, r.inlet_ec, r.inlet_ph) },
      { key: 'drain_ec', label: 'Drain', fmt: (v, r) => cup(r.drain_ml, r.drain_ec, r.drain_ph) },
      { key: 'pct', label: 'Drain %', align: 'right', fmt: v => (v == null ? '—' : `${n(v)} %`) },
      { key: 'ec_gap', label: 'EC gap', align: 'right', fmt: v => (v == null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${n(Math.abs(v), 1)}`) },
      { key: 'say', label: 'What it says', fmt: (v, r) => { const b = el('div', 'fl-says'); (v || []).forEach(s => { const n = amber(String(s.text).split(':')[0]); n.title = s.text; b.append(n); }); if (r.note) b.append(el('div', 'hint', r.note)); return b.childElementCount ? b : '—'; } },
      { key: 'by', label: 'By' },
    ], rows, { empty: 'No drain reading in this period.', ...opts(openDrain, d) }),

    sprays: (rows, d, opts) => table([
      { key: 'number', label: 'No.', fmt: (v, r) => tight(r.code || String(v)) },
      { key: 'day', label: 'Day', fmt: when },
      { key: 'zones', label: 'Bays, crops', fmt: (v, r) => {
        const w = el('div', 'fl-baylist'); (v || []).forEach((z, i) => w.append(bayLink((r.zone_ids || []).length === 1 ? r.zone_ids[0] : zoneIds.get(z), z), i < v.length - 1 ? ', ' : ''));
        return two(w, (r.crops || []).join(', ')); } },
      { key: 'products', label: 'Products', fmt: v => { const b = el('div', 'fl-prods'); (v || []).forEach(p => b.append(two(p.name, [p.active_ingredient, p.reg_no && `reg. ${p.reg_no}`].filter(Boolean).join(' · ') || null))); return b; } },
      { key: 'dose', label: 'Dose per tank', fmt: (v, r) => { const b = el('div', 'fl-prods'); (r.products || []).forEach(p => b.append(el('div', null, p.dose == null ? '—' : `${n(p.dose, p.dose % 1 ? 1 : 0)} ${p.unit || ''}`))); return b; } },
      { key: 'tanks', label: 'Water', fmt: (v, r) => tight(v && r.tank_l ? `${n(v, v % 1 ? 1 : 0)} × ${n(r.tank_l)} L` : v ? `${n(v)} tanks` : r.tank_l ? `${n(r.tank_l)} L` : '—') },
      { key: 'phi', label: 'Withholding', fmt: (v, r) => { const b = el('div', 'fl-prods'); (r.products || []).forEach(p => b.append(withhold(p))); return b; } },
      { key: 'reason', label: 'Reason', fmt: (v, r) => two(el('span', null, v || '—'), r.method && r.method !== 'spray' ? METHODS.find(m => m[0] === r.method)?.[1] : null) },
      { key: 'operator', label: 'Operator', fmt: (v, r) => v || r.by || '—' },
      { key: 'checked', label: 'Checked', fmt: (v, r) => {
        if (v) return el('span', 'pill ok', 'Checked');
        if (!r.may_check) return el('span', 'pill', 'not yet');
        const b = el('button', 'btn btn-sm', 'Mark checked'); b.type = 'button'; b.title = 'You looked at this record and it is right';
        b.onclick = e => { e.stopPropagation(); once(b, async () => { try { await checkSpray(r.id, true); await again(); } catch (err) { toast(err.message, 'bad'); } }); };
        return b; } },
    ], rows, { empty: 'No spray in this period.', ...opts(openSpray, d) }),

    planting: (rows, d, opts) => table([
      { key: 'day', label: 'Planted', fmt: shortDate },
      { key: 'zone', label: 'Bay', fmt: (v, r) => two(bay(v, r), r.position) },
      { key: 'crop', label: 'Crop', fmt: (v, r) => two(v, r.lot ? `lot ${r.lot}` : null) },
      { key: 'rows', label: 'Cultivars', fmt: v => byCultivar(v) },
      { key: 'plants', label: 'Plants', align: 'right', fmt: v => n(v) },
      { key: 'harvest_start', label: 'Harvest', fmt: (v, r) => (v ? `${shortDate(v)} – ${shortDate(r.harvest_end)}` : '—') },
      { key: 'status', label: '', fmt: v => el('span', 'pill' + (v === 'active' ? ' ok' : ''), v === 'active' ? 'growing' : v || '') },
    ], rows, { empty: 'No planting in this period.', ...opts(openPlanting, d) }),

    seedlings: (rows, d) => {
      if (!rows.length) return emptyState('No seedling order yet.');
      return table([
        { key: 'due_on', label: 'Due', fmt: (v, r) => (!v ? '—' : isLate(r, d.today) ? el('span', 'pill warn', `${shortDate(v)}, late`) : shortDate(v)) },
        { key: 'cultivar', label: 'Seedlings', fmt: (v, r) => two(v || r.item_text || r.crop || '—', [v ? r.crop : null, r.rootstock && `on ${r.rootstock}`].filter(Boolean).join(' · ') || null) },
        { key: 'order_ref', label: 'Order', fmt: (v, r) => [r.supplier, v].filter(Boolean).join(' · ') || '—' },
        { key: 'qty_ordered', label: 'Ordered', align: 'right', fmt: v => n(v) },
        { key: 'qty_received', label: 'Received', align: 'right', fmt: (v, r) => (d.may_plant ? received(r, again) : n(v)) },
        { key: 'received_on', label: 'On', fmt: v => (v ? shortDate(v) : '—') },
        { key: 'note', label: 'Note' },
      ], late(rows, d.today), { ...(d.may_plant ? { onRow: r => openSeedling(farm, { row: r, after: again }) } : {}) });
    },
  };
  // a spray names its bays by code: their pages, from the other records and what stands (log_board)
  const zoneIds = new Map();
  if (tab === 'sprays') boardOf(farm).then(b => {
    (b?.zones || []).forEach(z => zoneIds.set(z.code, z.id));
    if (shown && mount.isConnected) paint(shown);
  }).catch(() => { /* the codes stay text */ });
  await load();
}

const cup = (ml, ec, ph) => { const p = [ml == null ? null : `${fmtNum(ml)} ml`, ec == null ? null : `EC ${fmtNum(ec, 1)}`, ph == null ? null : `pH ${fmtNum(ph, 1)}`].filter(Boolean); return p.join(' · ') || '—'; };
export function withhold(p) {
  if (p.phi_unknown) { const b = el('div'); b.append(el('span', 'pill warn', 'not known: read the label')); return b; }      // phi_days is then 0 and means nothing
  const days = p.phi_days == null ? null : `${fmtNum(p.phi_days)} day${Number(p.phi_days) === 1 ? '' : 's'}`;
  return el('div', null, days || '—');
}
function byCultivar(rows) {
  const m = new Map();
  (rows || []).forEach(r => m.set(r.cultivar, (m.get(r.cultivar) || 0) + (Number(r.plants) || 0)));
  return m.size ? [...m].map(([c, k]) => `${c} ${fmtNum(k)}`).join(' · ') : '—';
}
// late first, then what is still to come by day, then what arrived, the latest on top
const isLate = (r, today) => r.qty_received == null && !!r.due_on && r.due_on < today;
function late(rows, today) {
  const rank = r => (isLate(r, today) ? 0 : r.qty_received == null ? 1 : 2);
  return rows.slice().sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? String(b.received_on || '').localeCompare(String(a.received_on || '')) : String(a.due_on || '9').localeCompare(String(b.due_on || '9'))));
}
// how many came: typed in the row itself
function received(r, again) {
  const w = el('form', 'fl-got'), i = el('input', 'input fl-num'), b = el('button', 'btn btn-sm', 'Save');
  i.value = r.qty_received ?? ''; i.inputMode = 'numeric'; i.autocomplete = 'off'; i.setAttribute('aria-label', `Received, ${r.cultivar || r.item_text || 'seedlings'}`);
  b.hidden = true;
  i.oninput = () => { b.hidden = i.value.trim() === String(r.qty_received ?? ''); };
  w.append(b, i);
  w.onclick = e => e.stopPropagation();
  w.onsubmit = async e => {
    e.preventDefault();
    const v = numOf(i.value, true), fault = numFault(i.value, true);
    i.classList.toggle('is-bad', !!fault);
    if (fault) { toast(`Received: ${fault}`, 'bad'); return; }
    busy(b, true, 'Saving…');
    try { await saveSeedling({ id: r.id, qty_received: v }); toast(v == null ? 'Not received' : `${fmtNum(v)} received`, 'ok'); await again(); }
    catch (err) { busy(b, false); toast(err.message, 'bad'); }
  };
  return w;
}
