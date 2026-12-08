// Farm view › climate strip (8 Dec 2026): under the plan, one card to each part of the house, left to right —
// weather and forecast (FB Tech 1), the weather station (FB Tech 2), then the zones NFT E&F (Bays 1–4), Vine crops
// (Bays 5–7) and Strawberries (Bay 8). Each zone card: a row of vent cells (green fully open, orange partly, red closed),
// then air °C and RH, shade, fans and, for the strawberries, the plants' height. The zone card's own colour is its air
// temperature against a band. Everything is read from the FarmNet state of the page (fv.onFn): nothing new is asked.
import { el } from '../ui.js';
import { weatherTile } from '../weather.js';

// ASSUMED bands (no console page reads the metric_limit table for a zone yet; Devices & API › Limits holds the farm's own,
// per metric, and is not read here). ok = inside OK, watch = inside WATCH, else alarm. Change here when the owner says.
const BAND = {
  t: { ok: [15, 28], watch: [12, 32] },     // air °C
  rh: { ok: [50, 85] },                     // air RH %: outside it is "watch" at most, it never makes a card red
};
const OPEN = 95, CLOSED = 5;                // vent %: ≥ OPEN fully open, ≤ CLOSED closed

const inside = (x, [lo, hi]) => x >= lo && x <= hi;
const tState = t => t == null ? 'none' : inside(t, BAND.t.ok) ? 'ok' : inside(t, BAND.t.watch) ? 'watch' : 'bad';
const rhState = r => r == null ? 'none' : inside(r, BAND.rh.ok) ? 'ok' : 'watch';
const ventState = p => p == null ? 'none' : p >= OPEN ? 'ok' : p <= CLOSED ? 'bad' : 'watch';
const worst = list => list.includes('bad') ? 'bad' : list.includes('watch') ? 'watch' : list.includes('ok') ? 'ok' : 'none';

const fmt = (x, dp = 0) => x == null ? '—' : Number(x).toFixed(dp);
const pct = x => x == null ? '—' : Math.round(x) + ' %';

// a big value with its small unit and label
function big(label, value, unit, extra) {
  const b = el('div', 'fvc-big' + (extra ? ' ' + extra : ''));
  b.append(el('span', 'fvc-lab', label), el('span', 'fvc-val', value), el('span', 'fvc-unit', unit || ''));
  return b;
}

function cardOf(cell, title, go, tail) {
  const card = el('div', 'fvc-card');
  if (go) { card.dataset.go = go; card.tabIndex = 0; card.title = 'Open ' + title; }
  const head = el('div', 'fvc-head');
  head.append(el('h3', null, title));
  const body = el('div', 'fvc-body');
  card.append(head, body);
  if (tail) card.append(tail);
  cell.append(card);
  return { card, head, body };
}

export function drawClimate(slot, fv) {
  const cells = fv.columns(slot);
  const wire = card => {
    const go = () => card.dataset.go && fv.go(card.dataset.go);
    card.addEventListener('click', e => { if (!e.target.closest('a, button')) go(); });
    card.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === card) go(); });
  };

  // 1 — weather and forecast: the dashboard's tile, built once (it reads and keeps its own forecast)
  if (cells.tech1) {
    const c = el('div', 'fvc-card fvc-wx');
    c.append(weatherTile(fv.farm));
    cells.tech1.append(c);
  }

  // 2 — the weather station
  const wxs = cells.tech2 ? cardOf(cells.tech2, 'Weather station', '#/farmnet/sensors') : null;
  if (wxs) wire(wxs.card);

  // 3–5 — the zones
  const ZONES = [['bays14', 'NFT E&F', 'NFT · Ebb & flow'], ['bays57', 'Vine crops', 'Vine crops'], ['bay8', 'Strawberries', 'Strawberries']];
  const zoneCards = ZONES.filter(([key]) => cells[key]).map(([key, fn, title]) => {
    const z = cardOf(cells[key], title, '#/farmnet/climate');
    wire(z.card);
    return { ...z, fn };
  });

  const note = el('div', 'fvc-note'); note.hidden = true;
  slot.append(note);

  const paintStation = (state, v) => {
    if (!wxs) return;
    const rows = state.plan?.weather || [];
    wxs.body.replaceChildren();
    if (!rows.length) { wxs.body.append(el('div', 'fvc-empty', 'No weather station read')); return; }
    const grid = el('div', 'fvc-wxgrid');
    rows.forEach(([label, s, dp]) => {
      const x = s ? v(s) : null;
      grid.append(big(label, fmt(x, dp), x == null ? '' : (s.unit || '')));
    });
    wxs.body.append(grid);
  };

  const paintZone = (zc, state, v) => {
    zc.body.replaceChildren();
    const plan = state.plan, zone = plan?.zones.find(z => z.fn === zc.fn);
    if (!zone) { zc.card.dataset.state = 'none'; zc.body.append(el('div', 'fvc-empty', 'Not read')); return; }
    const bays = plan.bays.filter(b => b.zone === zone);

    // vents: the zone's own list in order, each from the bay that holds it
    const vents = bays.flatMap(b => b.vents);
    const vrow = el('div', 'fvc-vents');
    vents.forEach(vt => {
      const p = vt.s ? v(vt.s) : null;
      const c = el('div', 'fvc-vent is-' + ventState(p));
      c.append(el('span', 'fvc-vl', vt.name.replace(/^S\d_/, '')), el('span', 'fvc-vp', pct(p)));
      c.title = `${vt.name}: ${pct(p)} open`;
      vrow.append(c);
    });
    if (vents.length) zc.body.append(vrow);

    // air: each distinct sensor of the zone's bays once (bays 1–4 share FN_ETH_32); the first is the zone's air
    const sensors = [...new Map(bays.flatMap(b => b.sensors).map(s => [s.name, s])).values()];
    const first = sensors[0];
    const t = first?.t ? v(first.t) : null, rh = first?.rh ? v(first.rh) : null;
    const air = el('div', 'fvc-air');
    air.append(big('Air', fmt(t, 1), '°C', 'is-' + tState(t)), big('RH', fmt(rh), '%', 'is-' + rhState(rh)));
    air.title = first ? first.name : '';
    zc.body.append(air);

    // the other sensors of the zone (strawberries: FN_ASM_1/2): air and medium values, small
    const more = el('div', 'fvc-more');
    sensors.slice(1).forEach(s => {
      const bits = [];
      const st = s.t ? v(s.t) : null, sr = s.rh ? v(s.rh) : null;
      if (st != null) bits.push(fmt(st, 1) + ' °C');
      if (sr != null) bits.push(fmt(sr) + ' %');
      (s.medium || []).forEach(m => { const x = v(m); if (x != null) bits.push(`${m.label} ${fmt(x, 1)} ${m.unit || ''}`.trim()); });
      more.append(el('div', null, `${s.name.replace('FN_', '')}: ${bits.length ? bits.join(' · ') : '—'}`));
    });
    if (sensors.length > 1) zc.body.append(more);

    // shade, the strawberries' height, the switched devices
    const sw = el('div', 'fvc-chips');
    const chip = (text, on) => { const c = el('span', 'fvc-chip' + (on ? ' is-on' : ''), text); sw.append(c); };
    const shade = zone.shadeS ? v(zone.shadeS) : null;
    chip('Shade ' + pct(shade), shade != null && shade > 5);
    if (zone.lift) { const h = zone.liftS ? v(zone.liftS) : null; chip('Plants ' + pct(h), false); }
    (zone.devs || []).forEach(d => { const x = d.s ? v(d.s) : null; chip(`${d.name} ${x == null ? '—' : x > 0 ? 'on' : 'off'}`, x != null && x > 0); });
    zc.body.append(sw);

    zc.card.dataset.state = worst([tState(t), rhState(rh)]);
  };

  const paint = state => {
    const v = state.v;
    paintStation(state, v);
    zoneCards.forEach(zc => paintZone(zc, state, v));
    const err = state.errors?.sources || state.errors?.real;
    note.hidden = !err;
    note.textContent = err ? 'FarmNet: ' + (err.message || err) : '';
  };
  zoneCards.forEach(zc => zc.body.append(el('div', 'fvc-empty', 'Reading FarmNet…')));
  wxs?.body.append(el('div', 'fvc-empty', 'Reading FarmNet…'));
  return fv.onFn(paint);
}
