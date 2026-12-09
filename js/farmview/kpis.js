// Farm view › the today strip (8 Dec 2026): one row of big tiles, each a count of rows people can open and a link to the
// page that lists them (the dashboard's rule: counts, never rates). The list is the TILES array below: one small entry
// each, so the owner's final list is a matter of adding, removing or reordering entries. Since 9 Dec 2026 (owner's
// sketch) ten tiles, one over each module of the plan (FB Tech 1, FB Tech 2, Bays 1–8), in that order.
//
// Reads: app.dashboard (tasks, issues, harvests, occupancy, purchasing — the Dashboard's own, kept copy first through
// openFast), app.yield_dashboard (this ISO week), app.pest_overview (traps over / on watch, open cases); FarmNet's alarms
// come with fv.onFn. Read again every 5 minutes (fv.onTick). A read that fails shows "?" on its tiles, the others stay.
import { openFast } from '../api.js';
import { el, num, farmDate, ymd, addDays, mondayOf, shortDate } from '../ui.js';

const EVERY = 5;                                   // minutes between two reads

const n0 = v => num(v ?? 0);
const plural = (n, one, many) => `${n0(n)} ${Number(n) === 1 ? one : many || one + 's'}`;
const short = (s, k = 70) => s.length > k ? s.slice(0, k - 1) + '…' : s;

// each: { key, label, from (which read), go, value(d) → text, sub(d) → text, tone(d) → '' | 'ok' | 'warn' | 'bad' }
// `d` is that read's answer; for 'fn' it is FarmNet's state (data.js).
const TILES = [
  { key: 'alarms', label: 'FarmNet alarms', from: 'fn', go: '#/farmnet/alarms',
    value: s => s.errors.alarms ? '?' : n0(s.alarms.length),
    sub: s => s.errors.alarms ? short(String(s.errors.alarms), 50)
            : s.alarms.length ? s.alarms.map(a => a.DES || a.TP).filter(Boolean).slice(0, 2).join(' · ') : 'nothing raised',
    tone: s => s.errors.alarms ? 'warn' : s.alarms.length ? 'bad' : 'ok' },
  { key: 'overdue', label: 'Overdue tasks', from: 'dash', go: '#/week',
    value: d => n0(d.tasks.overdue),
    sub: d => d.tasks.overdue ? 'open, the day already past' : 'nothing is late',
    tone: d => d.tasks.overdue ? 'bad' : 'ok' },
  { key: 'week-kg', label: 'Harvested this week', from: 'yield', go: '#/dashboard/yield',
    value: d => `${n0(d.harvested)} kg`,
    sub: d => d.planned > 0 ? `of ${n0(d.planned)} kg planned` : 'nothing planned this week',
    tone: () => '' },
  { key: 'due-7', label: 'Harvest due, 7 days', from: 'dash', go: '#/grow/harvest',
    value: d => `${n0(d.harvests.d7.kg)} kg`,
    sub: d => plural(d.harvests.d7.batches, 'batch', 'batches') + (d.harvests.d7.by_crop[0] ? ' · ' + d.harvests.d7.by_crop[0].crop : ''),
    tone: () => '' },
  { key: 'cases', label: 'Open cases', from: 'dash', go: '#/dashboard/issues',
    value: d => n0(d.issues.open),
    sub: d => d.issues.critical ? `${d.issues.critical} critical · oldest ${d.issues.oldest_days} d`
            : d.issues.open ? `oldest ${d.issues.oldest_days} d` : 'none raised',
    tone: d => d.issues.critical ? 'bad' : d.issues.open ? 'warn' : 'ok' },
  { key: 'traps', label: 'Traps over limit', from: 'ipm', go: '#/ipm/scouting',
    value: d => n0(d.counts.traps_over),
    sub: d => `${n0(d.counts.traps_watch)} on watch · ${plural((d.counts.pests || 0) + (d.counts.diseases || 0), 'case')} open`,
    tone: d => d.counts.traps_over ? 'bad' : d.counts.traps_watch || d.counts.pests || d.counts.diseases ? 'warn' : 'ok' },
  { key: 'occupancy', label: 'Positions in use', from: 'dash', go: '#/grow/planner',
    value: d => `${n0(d.occupancy.occupied)}/${n0(d.occupancy.positions)}`,
    sub: d => `${n0(d.occupancy.free)} free` + (d.occupancy.proposed ? ` · ${n0(d.occupancy.proposed)} proposed` : ''),
    tone: () => '' },
  { key: 'order', label: 'To order', from: 'dash', go: '#/office/buy',
    value: d => n0(d.purchasing.waiting),
    sub: d => d.purchasing.late ? `${d.purchasing.late} past the order-by date`
            : d.purchasing.waiting ? `next order by ${d.purchasing.next_order_by ? shortDate(d.purchasing.next_order_by) : '—'}` : 'nothing waiting',
    tone: d => d.purchasing.late ? 'bad' : d.purchasing.waiting ? 'warn' : 'ok' },
  // the valves open now (each valve once: Bays 2–4 share NFT Bay234) and what runs on them
  { key: 'watering', label: 'Watering now', from: 'fn', go: '#/farmnet/irrigation',
    value: s => { const on = valvesOn(s); return s.plan ? `${on.length}` : '?'; },
    sub: s => { const on = valvesOn(s); const p = [...new Set(s.runs.map(r => r.program).filter(Boolean))];
      return !s.plan ? 'FarmNet not read' : on.length ? on.join(' · ') + (p[0] ? ` · ${p[0]}` : '') : 'no valve open'; },
    tone: () => '' },
  { key: 'mixer', label: 'Mixer EC · pH', from: 'fn', go: '#/farmnet/mixing',
    value: s => { const m = mixerOf(s); return m ? `${fmt(m.ec?.v, 2)} · ${fmt(m.ph?.v, 1)}` : '—'; },
    sub: s => { const m = mixerOf(s); return !m ? 'no mixer in FarmNet' : `${m.name}${m.run ? ' · mixing' : ''}${m.ecT?.v != null ? ` · target ${m.ecT.v} / ${m.phT?.v ?? '—'}` : ''}`; },
    tone: () => '' },
];
const fmt = (x, dp) => x == null ? '—' : Number(x).toFixed(dp);
const mixerOf = s => s.mixers.find(x => /fismart/i.test(x.name)) || s.mixers[0] || null;
const valvesOn = s => [...new Set((s.plan?.bays || []).flatMap(b => b.valves).filter(x => (s.v(x.s) || 0) > 0).map(x => x.name))];

export function drawKpis(slot, fv) {
  // one tile over each module (site.sets.modules), in the order of TILES
  const cells = fv.columns(slot, 'modules'), keys = (fv.site.sets?.modules || []).map(m => m.key);
  slot.classList.add('fv-kpi-row');
  const nodes = {};                                // tile key → { a, value, sub }
  TILES.forEach((t, i) => {
    const row = cells[keys[i]];
    if (!row) return;
    const a = el('a', 'fv-kpi is-wait');
    a.href = t.go;
    a.onclick = e => { e.preventDefault(); fv.go(t.go); };
    const value = el('div', 'fv-kpi-value', '…'), label = el('div', 'fv-kpi-label', t.label), sub = el('div', 'fv-kpi-sub', '');
    a.append(value, label, sub);
    row.append(a);
    nodes[t.key] = { a, value, sub };
  });

  // the answer of each read: { ok: data } or { err: message }; a tile draws from its own read
  const got = {};
  const paint = from => TILES.filter(t => t.from === from && nodes[t.key]).forEach(t => {
    const n = nodes[t.key], r = got[from];
    n.a.classList.remove('is-wait', 'ok', 'warn', 'bad');
    if (!r) return;
    let v, s, tone;
    if (r.err) { v = '?'; s = short(r.err, 50); tone = 'warn'; }
    else {
      try { v = t.value(r.ok); s = t.sub(r.ok); tone = t.tone(r.ok); }
      catch (err) { v = '?'; s = 'unreadable answer'; tone = 'warn'; }
    }
    n.value.textContent = v; n.sub.textContent = s; n.sub.title = s;
    if (tone) n.a.classList.add(tone);
  });
  const set = (from, r) => { got[from] = r; paint(from); };
  const fail = from => e => { if (!got[from]?.ok) set(from, { err: e?.message || 'not read' }); };   // keep what was drawn

  const id = fv.farm.id;
  const monday = () => mondayOf(farmDate());
  const reads = async fresh => {
    if (!fv.live()) return;
    openFast([['dashboard', { p_farm: id }]], {
      fresh, show: ([d]) => set('dash', { ok: d }), failed: fail('dash'), stillHere: fv.live,
    }).catch(fail('dash'));
    const m = monday(), from = ymd(m), to = ymd(addDays(m, 6));
    openFast([['yield_dashboard', { p_farm: id, p_from: from, p_to: to }]], {
      fresh,
      show: ([d]) => {
        const w = (d.weeks || []).find(x => String(x.w).slice(0, 10) === from);
        set('yield', { ok: { planned: Number(w?.planned) || 0, harvested: Number(w?.harvested) || 0 } });
      },
      failed: fail('yield'), stillHere: fv.live,
    }).catch(fail('yield'));
    openFast([['pest_overview', { p_farm: id }]], {
      fresh, show: ([d]) => set('ipm', { ok: d }), failed: fail('ipm'), stillHere: fv.live,
    }).catch(fail('ipm'));
  };
  reads(false);
  fv.onFn(s => set('fn', { ok: s }));
  fv.onTick(n => { if (n % EVERY === 0) reads(true); });
}
