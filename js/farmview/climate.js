// Farm view › climate strip (rewritten 9 Dec 2026, ABOVE the plan; READ ONLY: nothing here commands anything, a selector
// is a status badge ON / OFF, owner 9 Dec 2026). Columns lined up with the plan: one weather card over both FB Tech
// modules (wind rose and force, outside T · RH · VPD, the forecast), then one box per zone — NFT E&F (Bays 1–4), Vine
// crops (Bays 5–7), Strawberries (Bay 8) — each in four rows of one fixed height across the board: roof and shade,
// air, devices, irrigation. Everything is read from the FarmNet state of the page (fv.onFn): nothing new is asked.
import { el, pref, fmtNum, fmtDateTime } from '../ui.js';
import { weatherTile } from '../weather.js';
import { BAY_W } from '../site/fb1.js';
import { AIR_PUMP, recipeWord, routeOf } from '../farmnet/irrigation-records.js';
import { hit, openDevice, openSetpoints } from './device.js';   // the device windows (read only; 12 Dec 2026)
import { hasWind, northFaceOf } from './wind.js';
import { angDist, sideOfDist } from './windmath.js';
import { readVents, wordOf } from './ventmode.js';
import { LOCK, SECTOR_NAMES, designOf, edges, measureNo, sectorArc, signalOf, strongSide } from './roofwindmath.js';
import { ask as askFn, askNow, farmnetLink, keptAtOf } from '../farmnet/shell.js';
import { LIGHT_TIP, WM2, isKlux, toWm2 } from '../farmnet/light.js';

// ASSUMED bands (no console page reads the metric_limit table for a zone yet; Devices & API › Limits holds the farm's own,
// per metric, and is not read here). ok = inside OK, watch = inside WATCH, else alarm. Change here when the owner says.
const BAND = {
  t: { ok: [15, 28], watch: [12, 32] },     // air °C
  rh: { ok: [50, 85] },                     // air RH %: outside it is "watch" at most, it never makes a card red
  vpd: { ok: [0.4, 1.2], watch: [0.2, 1.6] }, // air VPD kPa — ASSUMED (not given by FarmNet or the limits table)
};
const OPEN = 95, CLOSED = 5;                // vent %: ≥ OPEN fully open, ≤ CLOSED closed

const inside = (x, [lo, hi]) => x >= lo && x <= hi;
const tState = t => t == null ? 'none' : inside(t, BAND.t.ok) ? 'ok' : inside(t, BAND.t.watch) ? 'watch' : 'bad';
const rhState = r => r == null ? 'none' : inside(r, BAND.rh.ok) ? 'ok' : 'watch';
// a window's opening: three depths of its blue, as the map's (owner, 28 Dec 2026: "just the number"): closed, part open, fully open
const ventState = p => p == null ? 'none' : p >= OPEN ? 'open' : p <= CLOSED ? 'shut' : 'part';
const VENT_WORD = { open: 'fully open', part: 'part open', shut: 'closed', none: 'no reading' };
// where a figure stands against its OK band: under it, in it, over it — three colours, and a mark for eyes that do not tell them apart.
// far: outside the watch band too (it was red)
const levelOf = (x, { ok, watch }) => { if (x == null) return 'none'; const l = x < ok[0] ? 'low' : x > ok[1] ? 'high' : 'mid'; return l + (l !== 'mid' && watch && !inside(x, watch) ? ' is-far' : ''); };
const LEVEL_WORD = { low: 'low', mid: 'in its range', high: 'high', none: 'no reading' };
const MARK = { low: '▼', high: '▲' };
// the opening temperature against the air: 3 °C either side is the same step as "Off, and hot" (ventmode.js)
const setLevel = (air, set) => air == null || set == null ? '' : air >= set + 3 ? 'high' : air <= set - 3 ? 'low' : 'mid';
// where the storm protection's sectors are not known: the side of the roof the wind blows on ('N' | 'S' | 'both' along the ridge), null without a direction or a ridge: from FarmNet's 2-minute angle off
// the north face, else from the vane. was: the side of the beat before, held until the wind is 10° past the ridge, so the blues do not swap to and fro
function windSideOf(fv, state, was) {
  const p = state?.plan, read = s => (s ? state.v(s) : null);
  if (!p || !hasWind(fv.site)) return null;
  const a = read(p.windAngle), dir = read(p.windDir), d = a != null && a >= 0 && a <= 180 ? a : dir == null ? null : angDist(dir, northFaceOf(fv.site));
  if (d == null) return null;
  return (was === 'N' && d <= 100) || (was === 'S' && d >= 80) ? was : sideOfDist(d);
}
const facing = (wind, side) => wind !== 'N' && wind !== 'S' ? 'any' : wind === side ? 'ward' : 'lee';
const worst = list => list.includes('bad') ? 'bad' : list.includes('watch') ? 'watch' : list.includes('ok') ? 'ok' : 'none';
// vapour pressure deficit, kPa, from air °C and RH %
const vpdOf = (t, rh) => t == null || rh == null ? null : 0.6108 * Math.exp(17.27 * t / (t + 237.3)) * (1 - rh / 100);

const mark = st => { const m = MARK[st.split(' ')[0]]; const i = el('i', 'fvc-mark', m || ''); i.setAttribute('aria-hidden', 'true'); return i; };
const said = (lab, st) => `${lab}: ${/far/.test(st) ? 'far too ' : ''}${LEVEL_WORD[st.split(' ')[0]]}`;
const fmt = (x, dp = 0) => fmtNum(x, dp);
const pct = x => x == null ? '—' : Math.round(x) + ' %';

// wind force: FarmNet's source unit → m/s, then to the unit shown
const WIND_KEY = 'fbc_fv_wind_unit';
const WIND = { ms: ['m/s', 1], kmh: ['km/h', 3.6], kn: ['kn', 1.943844] };
const toMs = (x, unit) => { const u = String(unit || '').toLowerCase(); return /km/.test(u) ? x / 3.6 : /^(kn|kt)/.test(u) ? x / 1.943844 : x; };

// the wind on a compass turned like the plan (site.north: north is the plan's right, a little down; owner 9 Dec 2026),
// round a small house drawn as on the plan (front wall at the bottom), so the wind is seen against the bays. FarmNet's
// direction (0–360°, FN_LINK type 30) is taken as where the wind comes FROM, the weather convention (ASSUMED).
const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}, cls) => {
  const n = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, x]) => x != null && n.setAttribute(k, String(x)));
  if (cls) n.setAttribute('class', cls);
  return n;
};
const svgText = (text, attrs, cls) => Object.assign(svgEl('text', attrs, cls), { textContent: text });
const svgTitle = text => Object.assign(document.createElementNS(NS, 'title'), { textContent: text });
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const pointOf = b => POINTS[Math.round((((b % 360) + 360) % 360) / 45) % 8];
// sector: { w, face, all: [the sectors drawn], cls } of FarmNet's storm protection: the ring is coloured there, and marked at the four edges
function windRose(north, from, speed, unit, hasSource, wind, sector, bays) {
  const S = 150, c = S / 2, R = 54;
  const at = (b, r) => { const a = (north + b) * Math.PI / 180; return [c + Math.cos(a) * r, c + Math.sin(a) * r]; };
  const f1 = n => n.toFixed(1);
  const svg = svgEl('svg', { viewBox: `0 0 ${S} ${S}`, width: S, height: S, role: 'img' }, 'fvc-rose-svg');
  svg.append(svgEl('circle', { cx: c, cy: c, r: R }, 'fvc-rose-ring'));
  for (let b = 0; b < 360; b += 30) { const [x1, y1] = at(b, R - (b % 90 ? 4 : 8)), [x2, y2] = at(b, R); svg.append(svgEl('line', { x1: f1(x1), y1: f1(y1), x2: f1(x2), y2: f1(y2) }, 'fvc-rose-tick')); }
  if (sector) {
    sector.all.forEach(z => {
      const arc = sectorArc(z, sector.w, sector.face);
      if (!arc) return;
      const [x1, y1] = at(arc[0], R), [x2, y2] = at(arc[1], R), big = (arc[1] - arc[0] + 360) % 360 > 180 ? 1 : 0;
      svg.append(svgEl('path', { d: `M${f1(x1)} ${f1(y1)} A${R} ${R} 0 ${big} 1 ${f1(x2)} ${f1(y2)}`, 'data-sector': z }, `fvc-rose-sector is-${sector.cls}`));
    });
    Object.values(edges(sector.w, sector.face)).forEach(b => { const [x1, y1] = at(b, R - 7), [x2, y2] = at(b, R + 4); svg.append(svgEl('line', { x1: f1(x1), y1: f1(y1), x2: f1(x2), y2: f1(y2) }, 'fvc-rose-edge')); });
  }
  [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, b]) => {
    const [x, y] = at(b, R + 11);
    svg.append(Object.assign(svgEl('text', { x: f1(x), y: f1(y + 4), 'text-anchor': 'middle' }, 'fvc-rose-pt' + (t === 'N' ? ' is-n' : '')), { textContent: t }));
  });
  // the house as on the plan, the front wall (bottom) thicker: its bays side by side, on each its south windows (left) and its north ones (right), in the
  // blues of the roofs and of Roof windows (strongSide) (owner, 29 Dec 2026)
  const w = 48, h = 26, step = w / (bays || 1);
  svg.append(svgEl('rect', { x: c - w / 2, y: c - h / 2, width: w, height: h, rx: 1.5 }, 'fvc-rose-house'));
  for (let i = 0; i < bays; i++) [['S', 0.12], ['N', 0.53]].forEach(([side, x]) =>
    svg.append(svgEl('rect', { x: f1(c - w / 2 + step * (i + x)), y: c - h / 2 + 3, width: f1(step * 0.35), height: h - 7 }, `fvc-rose-pane is-${facing(wind, side)}`)));
  svg.append(svgEl('line', { x1: c - w / 2, y1: c + h / 2, x2: c + w / 2, y2: c + h / 2 }, 'fvc-rose-front'));
  if (from != null) {
    // the arrow blows from the rim at the wind's bearing across to the far side
    const [tx, ty] = at(from + 180, R - 6), [sx, sy] = at(from, R - 2);
    const a = (north + from + 180) * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a);
    svg.append(svgEl('line', { x1: f1(sx), y1: f1(sy), x2: f1(tx - ux * 8), y2: f1(ty - uy * 8) }, 'fvc-rose-arrow'),
      svgEl('polygon', { points: [[tx, ty], [tx - ux * 13 - uy * 7, ty - uy * 13 + ux * 7], [tx - ux * 13 + uy * 7, ty - uy * 13 - ux * 7]].map(p => p.map(f1).join(',')).join(' ') }, 'fvc-rose-head'));
  }
  const box = el('div', 'fvc-rose');
  const what = from == null ? (hasSource ? 'Wind direction: no reading' : 'Wind direction: not in FarmNet')
    : `Wind from ${pointOf(from)} · ${Math.round(from)}°${speed != null ? ` · ${fmtNum(speed, 1)} ${unit}` : ''}`;
  svg.append(svgTitle(`${what}. Turned like the plan: north to the right, south to the left (read off the site drawing).`));
  box.append(svg);
  return [box, el('div', 'fvc-rose-cap', what)];   // the caption goes beside the rose, with the wind force
}

// a padlock on a round ground, its middle at x, y
const lockMark = (x, y) => { const g = svgEl('g', { transform: `translate(${x.toFixed(1)} ${y})` }, 'fvc-lock');
  g.append(svgEl('circle', { r: 9 }), svgEl('path', { d: LOCK })); return g; };

// ── row 1: roof and shade. One gable a bay, 240 px of viewBox a bay (the board's scale: 25 px/m × 9.6 m), so it lines up
// with the plan. Each slope carries its vent as a flap hinged at the ridge, the upper part of the slope: lying in the roof
// closed (the roof whole), lifted up to 35° open, leaving the gap in the roof it opens. Short, so two open flaps do not
// read as an X over the gable.
// The drawing is redrawn to its row's own width in px (fitRoof), one unit a pixel, so every box draws its text, flaps and
// shade line at the same size and height: the one-bay box (Strawberries) no longer shrinks its drawing (owner, 10 Dec 2026).
const GW0 = Math.round(BAY_W * 25), RIDGE_Y = 36, EAVE_Y = 80, FLAP = 46, LIFT = 35, SVG_H = 188;
// held: the names of the windows the storm protection holds closed: a small lock, the window keeping its blue
function roofSvg(bays, zone, v, width, open, shadeMode, wind, held) {
  const n = Math.max(1, bays.length);
  const GW = width ? width / n : GW0;
  const svg = svgEl('svg', { viewBox: `0 0 ${n * GW} ${SVG_H}`, role: 'img', preserveAspectRatio: 'xMidYMin meet' }, 'fvc-roof');
  const f1 = x => x.toFixed(1);
  const slope = { S: Math.atan2(EAVE_Y - RIDGE_Y, -GW / 2), N: Math.atan2(EAVE_Y - RIDGE_Y, GW / 2) };   // screen angle of each slope
  bays.forEach((b, i) => {
    const x0 = i * GW, rx = x0 + GW / 2, g = svgEl('g');
    // the roof below each flap; the flap itself is the slope's upper part
    const at = side => [rx + Math.cos(slope[side]) * FLAP, RIDGE_Y + Math.sin(slope[side]) * FLAP];
    g.append(svgEl('polygon', { points: `${f1(x0 + 3)},${EAVE_Y} ${f1(rx)},${RIDGE_Y} ${f1(x0 + GW - 3)},${EAVE_Y}` }, 'fvc-loft'));
    const [sx, sy] = at('S'), [nx, ny] = at('N');
    g.append(svgEl('line', { x1: f1(x0 + 3), y1: EAVE_Y, x2: f1(sx), y2: f1(sy) }, 'fvc-gable'),
      svgEl('line', { x1: f1(nx), y1: f1(ny), x2: f1(x0 + GW - 3), y2: EAVE_Y }, 'fvc-gable'),
      svgEl('polyline', { points: `${f1(sx)},${f1(sy)} ${f1(rx)},${RIDGE_Y} ${f1(nx)},${f1(ny)}` }, 'fvc-gap'));
    ['S', 'N'].forEach(side => {
      const vt = (b.vents || []).find(x => x.side === side);
      const p = vt?.s ? v(vt.s) : null, lock = !!vt && held.has(vt.name);
      const sgn = side === 'S' ? 1 : -1;       // S is the left slope: lifting turns its end up (clockwise on the screen is +)
      const a = slope[side] + sgn * (Math.max(0, Math.min(100, p ?? 0)) / 100) * LIFT * Math.PI / 180;
      const fl = svgEl('line', { x1: f1(rx), y1: RIDGE_Y, x2: f1(rx + Math.cos(a) * FLAP), y2: f1(RIDGE_Y + Math.sin(a) * FLAP) }, `fvc-flap is-${facing(wind, side)}`);
      const tx = side === 'S' ? rx - GW / 4 : rx + GW / 4;
      const tip = vt ? `${vt.label || vt.name} (${vt.name}): ${p == null ? 'no reading' : `${pct(p)} open, ${VENT_WORD[ventState(p)]}`}${wind === 'N' || wind === 'S' ? `, ${facing(wind, side) === 'ward' ? 'windward' : 'leeward'}` : ''}${lock ? '. Held closed by the storm protection' : ''}` : `Bay ${b.n} ${side}: no vent in FarmNet`;
      // a transparent target over the vent's half of the gable (down to the shade target at y 148), not over the other half
      const tw = Math.min(72, GW / 2 - 8);
      const vg = svgEl('g', {}, `fvc-vent is-${facing(wind, side)} is-${ventState(p)}${tw < 46 ? ' is-small' : ''}${lock ? ' is-held' : ''}`); vg.append(svgTitle(tip), svgEl('rect', { x: f1(side === 'S' ? x0 : rx), y: 0, width: f1(GW / 2), height: 148 }, 'fvd-hitarea'), fl,
        svgEl('rect', { x: f1(tx - tw / 2), y: 97, width: f1(tw), height: 32, rx: 7 }, 'fvc-vtile'),
        svgText(p == null ? '—' : String(Math.round(p)), { x: f1(tx), y: 120, 'text-anchor': 'middle' }, 'fvc-vpct'),
        svgText(vt ? String(vt.label || vt.name).replace(/^Vent\s*/i, '') : `${b.n}${side}`, { x: f1(tx), y: 146, 'text-anchor': 'middle' }, 'fvc-vname'));
      if (lock) vg.append(lockMark(tx + tw / 2 - 6, 99));
      // a click on the flap or its figures opens the vent's window; the rest of the box opens its zone's Setpoints… (FarmNet › Climate until 21 Dec 2026)
      if (vt && open) hit(vg, () => open({ dev: vt.name, label: vt.label, zone: zone.fn, vent: true }), `${vt.label || vt.name}: details${lock ? ', held closed by the storm protection' : ''}`);
      g.append(vg);
    });
    svg.append(g);
  });
  // the shade screen: a thin track the bay wide and a line over shade % of it, a line a bay
  const shade = zone.shadeS ? v(zone.shadeS) : null;
  const sg = svgEl('g');
  sg.append(svgEl('rect', { x: 0, y: 148, width: n * GW, height: 40 }, 'fvd-hitarea'));   // a wider target than the thin line
  bays.forEach((b, i) => {
    const x0 = i * GW + 10, w = GW - 20;
    sg.append(svgEl('line', { x1: x0, y1: 160, x2: x0 + w, y2: 160 }, 'fvc-shtrack'),
      svgEl('line', { x1: x0, y1: 160, x2: x0 + w * Math.max(0, Math.min(100, shade ?? 0)) / 100, y2: 160 }, 'fvc-shline'));
  });
  sg.append(svgText('Shade ' + pct(shade), { x: n * GW < 300 ? 2 : 10, y: 182 }, 'fvc-shtext'));
  if (zone.shade && shadeMode?.open) hit(sg, shadeMode.open, 'Shade screen: automatic, override or off');
  svg.append(sg);
  // what the screen is on, at the right of its line: AUTO 522 W/m² · OVR 70 % · OFF (owner, 24 Dec 2026), as the windows' word above
  if (shadeMode?.word?.text) {
    const { word, old } = shadeMode, mg = svgEl('g');
    mg.append(svgText(word.text, { x: n * GW - (n * GW < 300 ? 2 : 10), y: 182, 'text-anchor': 'end' }, `fvc-shmode is-${word.mode}${old ? ' is-old' : ''}${n * GW < 300 ? ' is-small' : ''}`),
      svgTitle(`Shade screen: ${{ auto: 'automatic, closes above this light', over: 'an override is running', off: 'Auto is off' }[word.mode]}. ${old ? 'Not read again: FarmNet did not answer. ' : ''}Open to change`));
    svg.append(hit(mg, shadeMode.open, `${zone.fn}, shade screen ${word.text}. Open to change`));
  }
  svg.append(svgTitle(`Roof vents and shade screen: ${shade == null ? 'shade no reading' : 'shade ' + pct(shade)}`));
  return svg;
}

// ── row 3: devices
const KINDS = [
  ['mist', /mist|fog|spray|humid/i, 'Misting'],
  ['fan', /fan|circ/i, 'Fan'],
];
// the chiller's own fan (owner, 27 Dec 2026): FarmNet lists it in the Strawberries zone, where it was taken for the house's fan
const CHILLER_FAN = /^cooling[\s_-]*fan$/i;
const isChillerFan = d => CHILLER_FAN.test(d.name.trim());
const kindOf = name => (CHILLER_FAN.test(name.trim()) ? null : (KINDS.find(k => k[1].test(name)) || [null])[0]);
const SWITCHED = [['mist', n => kindOf(n) === 'mist'], ['fan', n => kindOf(n) === 'fan'], ['air', n => AIR_PUMP.test(n.trim())]];   // the cells with a word
// devices FarmNet lists in a zone that the board leaves out (owner, 9 Dec 2026: "remove cooling pump")
const HIDDEN = /cooling[\s_-]*pump/i;
// the water chiller (owner, 12 Dec 2026): FarmNet has no device of that name, only its two water routes, "Route A" and
// "Route B" — the water goes round the chiller on A (chiller OFF) and through it on B (chiller ON). One cell for both.
const icon = {
  // chiller: a snowflake (three crossed arms with tips) over a water line
  chiller: () => { const s = svgEl('svg', { viewBox: '0 0 48 48', width: 48, height: 48 }, 'fvc-ic');
    [0, 60, 120].forEach(r => s.append(svgEl('path', { d: 'M22.6 5 h2.8 v4.2 l3.2 -2.6 1.8 2.2 -5 4 v14.4 l5 4 -1.8 2.2 -3.2 -2.6 v4.2 h-2.8 v-4.2 l-3.2 2.6 -1.8 -2.2 5 -4 v-14.4 l-5 -4 1.8 -2.2 3.2 2.6Z', transform: `rotate(${r} 24 20)` })));
    s.append(svgEl('path', { d: 'M6 39.5 c3 -3 6 -3 9 0 s6 3 9 0 s6 -3 9 0 s6 3 9 0 v3.4 c-3 3 -6 3 -9 0 s-6 -3 -9 0 s-6 3 -9 0 s-6 -3 -9 0Z' })); return s; },
  // misting: a nozzle on its pipe and a cone of fine spray under it — nothing like irrigation's drop (owner, 9 Dec 2026)
  mist: () => { const s = svgEl('svg', { viewBox: '0 0 48 48', width: 48, height: 48 }, 'fvc-ic');
    s.append(svgEl('rect', { x: 8, y: 4, width: 32, height: 4, rx: 2 }), svgEl('path', { d: 'M20 8 H28 L26 15 H22 Z' }));
    [[24, 20], [17, 24], [31, 24], [11, 30], [24, 29], [37, 30], [6, 37], [17, 36], [31, 36], [42, 37], [11, 43], [24, 42], [37, 43]]
      .forEach(([x, y]) => s.append(svgEl('circle', { cx: x, cy: y, r: 2 })));
    return s; },
  fan: () => { const s = svgEl('svg', { viewBox: '0 0 48 48', width: 48, height: 48 }, 'fvc-ic');
    [0, 120, 240].forEach(r => s.append(svgEl('path', { d: 'M24 24 C16 18 16 6 24 5 C32 6 32 18 24 24Z', transform: `rotate(${r} 24 24)` })));
    s.append(svgEl('circle', { cx: 24, cy: 24, r: 3.5, class: 'fvc-ic-hub' })); return s; },
  // air pump: an air stone and its bubbles rising, drawn as rings — not misting's dots (owner, 21 Dec 2026)
  air: () => { const s = svgEl('svg', { viewBox: '0 0 48 48', width: 48, height: 48 }, 'fvc-ic');
    const ring = (x, y, r, w) => `M${x - r} ${y} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0Z M${x - r + w} ${y} a${r - w} ${r - w} 0 1 1 ${2 * (r - w)} 0 a${r - w} ${r - w} 0 1 1 ${-2 * (r - w)} 0Z`;
    s.append(svgEl('path', { d: [ring(24, 27, 7.5, 3.2), ring(12.5, 14, 6, 2.8), ring(34, 11.5, 6.5, 3)].join(' '), 'fill-rule': 'evenodd' }),
      svgEl('rect', { x: 7, y: 38, width: 34, height: 7, rx: 3.5 }));
    return s; },
  lift: () => { const s = svgEl('svg', { viewBox: '0 0 48 48', width: 48, height: 48 }, 'fvc-ic');
    s.append(svgEl('path', { d: 'M24 8 L34 20 H28 V30 H20 V20 H14Z' }), svgEl('rect', { x: 10, y: 36, width: 28, height: 5, rx: 2 })); return s; },
  drop: () => { const s = svgEl('svg', { viewBox: '0 0 48 48', width: 48, height: 48 }, 'fvc-ic');
    s.append(svgEl('path', { d: 'M24 5 C34 18 38 24 38 30 A14 14 0 0 1 10 30 C10 24 14 18 24 5Z' })); return s; },
};
// the picture on a round ground, as the map's crops: filled while it runs, a ring when not
const disc = svg => { const d = el('span', 'fvc-disc'); d.append(svg); return d; };
// said: { word, old } what the cell's devices are on (switchpage.js switchWord): the word is who is in charge, the colour that one of them runs
function deviceCell(kind, label, devs, v, lift, open, zoneFn, said) {
  const c = el('div', 'fvc-dev is-' + kind);
  const vals = devs.map(d => ({ d, x: d.s ? v(d.s) : null }));
  let on = false, badge, tip, word = null;
  if (kind === 'lift') {
    const h = lift.s ? v(lift.s) : null;
    on = h != null && h > 0; badge = pct(h); tip = `Strawberry lift: ${h == null ? 'no reading' : 'height ' + pct(h)}`;
  } else if (kind === 'chiller') {
    // ON while Route B is open; OFF on Route A or with neither open; a dash when FarmNet reads neither route
    const of = k => vals.find(o => routeOf(o.d.name) === k)?.x ?? null;
    const a = of('A'), b = of('B'), say = x => (x == null ? 'no reading' : x > 0 ? 'open' : 'closed');
    on = b != null && b > 0;
    badge = a == null && b == null ? '—' : on ? 'ON' : 'OFF';
    tip = `Water chiller: ${badge === '—' ? 'no reading' : badge} · Route A (round the chiller) ${say(a)} · Route B (through the chiller) ${say(b)}`;
    vals.filter(o => isChillerFan(o.d)).forEach(o => { tip += ` · its fan ${o.x == null ? 'no reading' : o.x > 0 ? 'ON' : 'OFF'}`; });
    if (a != null && b != null && (a > 0) === (b > 0)) tip += ` · both routes ${a > 0 ? 'open' : 'closed'}: check in FarmNet`;
  } else if (!devs.length) {
    c.classList.add('is-none'); badge = '—'; tip = `No ${label.toLowerCase()} in FarmNet for this zone`;
  } else {
    on = vals.some(o => o.x != null && o.x > 0);
    badge = vals.every(o => o.x == null) ? '—' : on ? 'ON' : 'OFF';
    word = said?.word || null;
    const runs = o => (o.x == null ? 'no reading' : word ? (o.x > 0 ? 'running' : 'not running') : o.x > 0 ? 'ON' : 'OFF');
    tip = `${label}: ` + vals.map(o => `${o.d.name} ${word?.each[o.d.name] ? word.each[o.d.name] + ', ' : ''}${runs(o)}`).join(' · ');
    if (word) {
      badge = word.text;
      const wrong = vals.filter(o => o.x > 0 && word.wrong.includes(o.d.name)).map(o => o.d.name);
      if (wrong.length && !said.old) { c.classList.add('is-wrong'); tip += ` · ${wrong.join(', ')}: Off, and still running: check on FarmNet`; }
      if (said.old) tip += ` · Auto, Override or Off not read again${word.at ? ` since ${fmtDateTime(word.at)}` : ''}: ${farmnetLink()?.long ?? 'FarmNet did not answer'}`;
    } else if (said?.unread && badge === 'OFF') { badge = '…'; tip = tip.replace(/ OFF\b/g, ' not running') + ' · Auto, Override or Off not read yet'; }   // it does not run: whether it is Off is not known
  }
  c.classList.toggle('is-on', on);
  c.append(disc(icon[kind]()), el('span', 'fvc-badge' + (word ? ` is-${word.mode}${said.old ? ' is-old' : ''}` : ''), badge));
  c.title = tip;
  // a click opens the device's window (misting, fan, the lift); a cell with no device in FarmNet has none to open
  if (open && kind === 'lift' && lift.name) hit(c, () => open({ dev: lift.name, label: label, zone: zoneFn }), `${label}: details`);
  else if (open && devs.length) hit(c, () => open({ dev: devs[0].name, label, zone: zoneFn, devs: devs.map(d => ({ name: d.name, label: isChillerFan(d) ? 'Chiller fan' : d.name, zone: d.zoneFn })) }, vals.find(o => o.x != null && o.x > 0)?.d.name), `${label}: details`);
  return c;
}

// ── row 4: irrigation, one cell a valve group. Bays that share their valves are one group (FB1: Bay 1 · Bays 2–4 · …).
const bayLabel = list => list.length === 1 ? `Bay ${list[0].n}` : `Bays ${list[0].n}–${list[list.length - 1].n}`;
function valveGroups(bays) {
  const groups = [];
  bays.forEach(b => {
    const names = (b.valves || []).map(x => x.name);
    const last = groups[groups.length - 1];
    if (last && names.length && last.key === names.join('|')) { last.bays.push(b); return; }
    groups.push({ key: names.join('|'), bays: [b], valves: b.valves || [] });
  });
  return groups;
}
// FarmNet's programs name valve GROUPS ("NFT Group", "EBB 1B Group"), the plan the valves' sources ("NFT Bay234",
// "EBB 1B"): a name belongs to the bay's valves when, without "group" and punctuation, it is the same or starts it
const vkey = n => String(n || '').toLowerCase().replace(/group/g, '').replace(/[^a-z0-9]/g, '');
const sameValve = (a, b) => { const x = vkey(a), y = vkey(b); return !!x && !!y && (x === y || (x.length >= 3 && y.startsWith(x)) || (y.length >= 3 && x.startsWith(y))); };
function irrigationCell(g, state, v) {
  const names = g.valves.map(x => x.name);
  const ours = n => names.some(m => sameValve(n, m));
  // the valve unit's run list also holds queued and waiting runs: only a running one (运行中 / Running) makes the cell
  // ON; a queued one is shown as what comes next
  const isRunning = r => /^(运行中|running)$/i.test(String(r.state ?? '').trim());
  const mineAll = names.length ? state.runs.filter(r => ours(r.valve)) : [];
  const mine = mineAll.filter(isRunning), queued = mineAll.filter(r => !isRunning(r));
  const progsAll = names.length ? state.programs.filter(p => (p.valves || []).some(ours)) : [];
  const progs = progsAll.filter(p => p.active !== false), idle = progsAll.filter(p => p.active === false);   // active only
  const on = g.valves.some(x => { const s = x.s ? v(x.s) : null; return s != null && s > 0; }) || mine.length > 0;
  const allNone = g.valves.length && g.valves.every(x => !x.s || v(x.s) == null) && !mine.length;
  const c = el('div', 'fvc-irr' + (on ? ' is-on' : ''));
  c.dataset.go = '#/farmnet/irrigation';
  c.style.gridColumn = 'span ' + g.bays.length;
  let prog, rec;
  if (mine.length) { prog = mine[0].program; rec = mine[0].recipe; }
  else if (queued.length) { prog = 'next: ' + (queued[0].program || '?'); rec = queued[0].recipe; }
  else if (progs.length) { prog = progs.slice(0, 2).map(p => p.name).join(', ') + (progs.length > 2 ? ` +${progs.length - 2}` : ''); rec = progs[0].recipe; }
  else if (idle.length) prog = 'no active program';
  // the recipe's EC and pH set points (owner, 9 Dec 2026), from FarmNet's recipe list
  const r = rec ? (state.recipes || []).find(x => x.name === rec) : null;
  const one = n => n == null ? '—' : fmtNum(n, Math.max(1, (String(n).split('.')[1] || '').length));   // 6 → 6.0
  const sets = r && (r.ec != null || r.ph != null) ? `EC ${one(r.ec)} mS/cm · pH ${one(r.ph)}` : rec ? 'EC · pH not set' : '';
  const info = el('div', 'fvc-irr-info');
  info.append(el('span', 'fvc-irr-prog', prog || (state.programs.length || state.runs.length ? 'no program' : '—')), el('span', 'fvc-irr-rec', rec || ((mine[0] || queued[0] || progs[0])?.fromDay ? recipeWord(null, true) : '')),
    el('span', 'fvc-irr-set', sets));
  c.append(disc(icon.drop()), el('span', 'fvc-badge', allNone ? '—' : on ? 'ON' : 'OFF'), info);
  c.title = [`${bayLabel(g.bays)} · valves: ${names.join(', ') || 'none in FarmNet'}`,
    ...(r ? [`set points: EC ${r.ec ?? '—'} mS/cm · pH ${r.ph ?? '—'}`] : []),
    ...progs.map(p => `${p.name || p.id} (${(p.valves || []).join(', ')}): ${recipeWord(p.recipe, p.fromDay)}${p.recipe && p.fromDay ? ', water from the Day Tank' : ''}${p.next ? ', next ' + p.next : ''}`),
    ...idle.map(p => `${p.name || p.id}: not active`),
    ...mine.map(r => `running: ${r.program || '?'} on ${r.valve} (${recipeWord(r.recipe, r.fromDay)})`),
    ...queued.map(r => `waiting: ${r.program || '?'} on ${r.valve} (${recipeWord(r.recipe, r.fromDay)})`)].join('\n');
  return c;
}

export function drawClimate(slot, fv) {
  const cells = fv.columns(slot, 'climate');
  // dflt: an address, or what to do (a zone's box opens its Setpoints…, 21 Dec 2026: FarmNet › Climate went)
  const click = (box, dflt) => box.addEventListener('click', e => {
    if (e.target.closest('a, button')) return;
    const t = e.target.closest('[data-go]');
    if (t) fv.go(t.dataset.go); else if (typeof dflt === 'function') dflt(); else fv.go(dflt);
  });

  let last = null, wind = null;      // wind: the side it is strong on, one for the rose and every roof (strongSide); null: both sides the same
  // the device window (device.js) reads FarmNet itself and again every 30 s while it is open; nothing here is written
  const openSpec = spec => openDevice(fv, spec, () => last);
  // the strawberry lift has a page of its own, like the roof windows' (owner, 23 Dec 2026)
  const openLift = spec => import('./liftpage.js').then(m => m.openLift(fv, spec));
  // the fogging and the fans (owner, 26 Dec 2026): all of a kind in one page, opened on one that runs
  const openSwitch = kind => (spec, on) => import('./switchpage.js').then(m => (kind === 'mist' ? m.openFog : m.openFan)(fv, { dev: on || spec.dev, zone: spec.zone, place: spec.place, devs: spec.devs.map(d => d.name) }, { after: () => { switchesAt = 0; switches(); } }));
  // what the fogging, the fans and the air pump are on, a word on each cell: AUTO 27° · OVR · OFF (owner, 27 Dec 2026). Read once a minute like the
  // windows' word; whether they run is the live value of every beat
  const switchWords = new Map(), switchRules = new Map(), switchOld = new Set();
  let switchesAt = 0;
  const saidOf = (kind, zone) => ({ word: switchWords.get(`${zone}|${kind}`) || null, old: switchOld.has(`${zone}|${kind}`), unread: !switchWords.has(`${zone}|${kind}`) });
  const switches = async () => {
    const list = (last?.plan?.zones || []).flatMap(z => SWITCHED.map(([kind, is]) => ({ key: `${z.fn}|${kind}`, zone: z.fn, kind, devs: (z.devs || []).filter(d => is(d.name) && (!d.home || d.home === z.fn)).map(d => d.name) })).filter(x => x.devs.length));
    if (!list.length || Date.now() - switchesAt < 60000) return;
    switchesAt = Date.now();
    const got = await import('./switchpage.js').then(m => m.readSwitches(askWord, list, switchRules)).catch(() => null);
    const now = () => JSON.stringify([...switchOld, ...switchWords]), was = now();
    // a cell FarmNet did not answer for keeps its last word, faded; it never falls back to OFF
    list.forEach(({ key }) => { if (got?.has(key)) { const w = got.get(key); switchWords.set(key, w); if (w?.at && Date.now() - w.at > OLD_WORD) switchOld.add(key); else switchOld.delete(key); } else if (switchWords.has(key)) switchOld.add(key); });
    if (now() !== was && last) zoneBoxes.forEach(zc => paintZone(zc, last));
  };
  // and so have the shade screens (owner, 24 Dec 2026)
  const shadeWords = new Map(), shadeTypes = new Map(), shadeOld = new Set();
  const shadeMode = zone => ({ word: shadeWords.get(zone.fn) || null, old: shadeOld.has(zone.fn), open: () => import('./shadepage.js').then(m => m.openShade(fv, { dev: zone.shade, zone: zone.fn }, { after: () => { shadesAt = 0; shades(); } })) });
  // Roof windows (roofwind.js): from a house's word, its house; from the rose, the first one with a choice
  const openRoof = zone => import('./roofwind.js').then(m => m.openRoofWind(fv, () => last, zone, { after: () => { fresh = true; freshAt = 0; designAt = 0; words(); readDesign(); } }));   // the angle may have been saved there too
  // the words beside the live values: without an answer they never stop those (shell.js counts)
  const askWord = (action, args) => askFn(fv.farm, action, args, false, false);
  const OLD_WORD = 3 * 60000;   // a kept answer older than this is said to be old
  // the same, noting how old the settings are that FarmNet did not give again (a copy kept on this computer was taken)
  const askNoting = note => (action, args) => askWord(action, args).then(v => { const k = action === 'climate_params' ? keptAtOf(v) : null; if (k !== null) note.at = Math.min(note.at, k); return v; });
  const tooOld = note => Date.now() - note.at > OLD_WORD;
  // what each house's roof windows are on, at the top right of its card: AUTO 24° · OVR 50 % · OFF (owner, 22 Dec 2026). Read once a
  // minute, from the answers every viewer shares (0313); red when they are Off in a hot house
  let wordsAt = 0;
  const types = new Map();
  // the wind sector (owner, 29 Dec 2026). held: the windows the storm protection holds closed, by name; limit: the lowest wind that closes a window now, m/s —
  // both from the windows' settings, read with the words; design: the angle and the minimum wind of its measures, read every ten minutes
  let held = new Set(), limit = null, limitsOld = false, design = null, designAt = 0, sig = null, wasSig = null, fresh = false, freshAt = 0, flips = 0, reading = false;
  const sectorNow = state => {
    const p = state.plan, r = Object.fromEntries(Object.entries(p?.wind2 || {}).map(([k, s]) => [k, s ? state.v(s) : null]));
    sig = p && hasWind(fv.site) ? signalOf({ south: null, north: null, ridgeOnlyS: null, ridgeOnlyN: null, speed2: null, angle2: null, ...r, dir: p.windDir ? state.v(p.windDir) : null }, design, northFaceOf(fv.site)) : null;
    // the sector known: strong on one side or not (strongSide); not known (no storm measures on this farm): the side the wind blows on
    wind = sig?.known ? strongSide(sig.all) : windSideOf(fv, state, wind);
    // another sector: the limit read before is no longer the one; the windows are read again at once, not from a kept answer
    const now = sig ? [...new Set(sig.all.map(z => ('EW'.includes(z) ? 'R' : z)))].join() : '';   // the ridge's two ends have one limit
    if (now !== wasSig) { if (wasSig !== null) { limit = null; flips++; fresh = true; } wasSig = now; }
  };
  const readDesign = async () => {
    const ids = Object.entries(last?.plan?.windMeasures || {}).map(([k, id]) => [k, measureNo(id)]).filter(x => x[1]);
    if (!ids.length || !hasWind(fv.site) || Date.now() - designAt < (design ? 600000 : 60000)) return;
    designAt = Date.now();
    const ms = Object.fromEntries(await Promise.all(ids.map(async ([k, id]) => [k, await askWord('custom_measure', { id }).catch(() => null)]))), d = designOf(ms);
    if (d.w === null || d.minWind === null) return;   // not read: the angle known before stays; none is ever invented
    design = d;
    if (last) { sectorNow(last); paintWeather(last); zoneBoxes.forEach(zc => zc.drawRoof?.()); }
  };
  const words = async () => {
    if (!hasWind(fv.site) || !last?.plan || reading || (fresh ? Date.now() - freshAt < 20000 : Date.now() - wordsAt < 60000)) return;   // a sector that swings to and fro: at most three readings a minute
    wordsAt = Date.now();
    const state = last, note = { at: Infinity }, asked = flips, quick = fresh; fresh = false; reading = true;
    if (quick) freshAt = wordsAt;
    // quick: FarmNet itself, neither another viewer's answer nor this computer's copy, which are of before the change
    const vents = await readVents(quick ? (action, args) => (action === 'climate_params' ? askNow(fv.farm, action, args, { counts: false }) : askWord(action, args)) : askNoting(note), state.plan, types).catch(() => null);
    reading = false;
    if (quick && !vents) fresh = true;   // not answered: FarmNet itself is asked again, never a copy of before the change
    const had = JSON.stringify([[...held], limit, limitsOld]);
    limitsOld = !vents || tooOld(note);
    if (vents) {
      held = new Set(vents.filter(v => v.storm).map(v => v.name));
      const xs = vents.map(v => v.limNow).filter(x => x !== null && x > 0);
      if (asked === flips) limit = xs.length ? Math.min(...xs) : null;   // the sector changed while it was read: the next reading says
    }
    if (JSON.stringify([[...held], limit, limitsOld]) !== had && last) { paintWeather(last); zoneBoxes.forEach(zc => zc.drawRoof?.()); }
    // FarmNet did not answer: the last word stays, faded, and says so
    if (!vents) { zoneBoxes.forEach(({ word }) => { word.classList.add('is-old'); word.title = `Not read again: ${farmnetLink()?.long ?? 'FarmNet did not answer'}. Open to look`; }); return; }
    zoneBoxes.forEach(({ fn, word }) => {
      const mine = vents.filter(v => v.zone === fn), zone = state.plan.zones.find(z => z.fn === fn);
      const q = state.plan.bays.filter(b => b.zone === zone).flatMap(b => b.sensors).find(x => x.t), w = wordOf(mine, q ? state.v(q.t) : null);
      const air = q ? state.v(q.t) : null, sets = mine.map(v => v.temp).filter(x => x !== null), lvl = w.mode === 'auto' && sets.length ? setLevel(air, Math.min(...sets)) : '';
      word.hidden = !w.text;
      word.textContent = w.text;
      if (MARK[lvl]) word.append(' ', mark(lvl));
      word.className = `fvc-mode is-${w.mode}${lvl ? ` is-${lvl}` : ''}${w.hot ? ' is-hot' : ''}`;
      word.title = `Roof windows: ${w.storm ? 'closed by the storm protection' : w.hot ? 'Off, and hot inside' : { auto: 'automatic', over: 'an override is running', off: 'kept closed', mixed: 'not all on the same' }[w.mode] || ''}${lvl ? `. The air is ${{ high: '3 °C or more over', low: '3 °C or more under', mid: 'near' }[lvl]} its opening temperature` : ''}. Open to change`;
      if (tooOld(note)) { word.classList.add('is-old'); word.title = `Not read again since ${fmtDateTime(note.at)}: ${farmnetLink()?.long ?? 'FarmNet did not answer'}. ${word.title}`; }
      word.setAttribute('aria-label', `${fn}, roof windows ${w.text}${lvl && lvl !== 'mid' ? `, the air is well ${lvl === 'high' ? 'over' : 'under'} that` : ''}${w.storm ? ', closed by the storm protection' : ''}. Open to change`);
    });
  };

  // the shade screens' words, read once a minute like the windows'; the roof row alone is drawn again when one changed
  let shadesAt = 0;
  const shades = async () => {
    const list = (last?.plan?.zones || []).filter(z => z.shade).map(z => ({ zone: z.fn, dev: z.shade }));
    if (!list.length || Date.now() - shadesAt < 60000) return;
    shadesAt = Date.now();
    const note = { at: Infinity }, got = await import('./shadepage.js').then(m => m.readShades(askNoting(note), list, shadeTypes)).catch(() => null);
    const now = () => JSON.stringify([...shadeOld, ...shadeWords]), was = now();
    // a house FarmNet did not answer for keeps its last word, faded
    list.forEach(({ zone }) => { if (got?.has(zone)) { shadeWords.set(zone, got.get(zone)); if (tooOld(note)) shadeOld.add(zone); else shadeOld.delete(zone); } else shadeOld.add(zone); });
    if (now() !== was) zoneBoxes.forEach(zc => zc.drawRoof?.());
  };

  // 1 — the weather card (built once): on top the rose on the left and the wind beside it (direction, force, unit), below
  // across the card's whole width outside T · RH · VPD and the dashboard's forecast tile (owner, 10 Dec 2026)
  let wx = null;
  if (cells.tech) {
    const card = el('div', 'fvc-card fvc-wxcard');
    card.title = 'Open the sensors graph (FarmNet › Irrigation)';
    const top = el('div', 'fvc-wxtop'), rest = el('div', 'fvc-wxr'), now = el('div', 'fvc-wxnow');
    const tile = el('div', 'fvc-wx'); tile.append(weatherTile(fv.farm));
    rest.append(now, tile);
    card.append(top, rest);
    cells.tech.append(card);
    click(card, '#/farmnet/irrigation/sensors');
    wx = { top, now };
  }

  const ZONES = [['bays14', 'NFT E&F', 'NFT E&F · Bays 1–4'], ['bays57', 'Vine crops', 'Vine crops · Bays 5–7'], ['bay8', 'Strawberries', 'Strab. · Bay 8']];
  const zoneBoxes = ZONES.filter(([key]) => cells[key]).map(([key, fn, title]) => {
    const box = el('div', 'fvc-card fvc-zone' + (key === 'bay8' ? ' is-narrow' : ''));
    const head = el('div', 'fvc-zhead'), word = el('button', 'fvc-mode'); word.type = 'button'; word.hidden = true;
    word.onclick = () => openRoof(fn);
    const [crop, where] = title.split(' · '), name = el('h3', null, crop); name.title = title;
    if (!(key === 'bay8' && hasWind(fv.site))) name.append(el('span', null, where));   // the narrow card: room for the word
    head.append(name, word);
    box.append(head);
    const body = el('div', 'fvc-zbody');
    box.append(body);
    cells[key].append(box);
    click(box, () => openSetpoints(fv, fn));
    return { box, body, fn, word };
  });

  const note = el('div', 'fvc-note'); note.hidden = true;
  slot.append(note);

  const paintWeather = state => {
    if (!wx) return;
    const v = state.v, rows = state.plan?.weather || [];
    const row = l => rows.find(r => r[0] === l);
    const val = l => { const r = row(l); return r?.[1] ? v(r[1]) : null; };
    // the rose, and beside it the direction and the wind force in the unit chosen
    const speedRow = row('Wind'), raw = speedRow?.[1] ? v(speedRow[1]) : null;
    const unitKey = WIND[pref.get(WIND_KEY)] ? pref.get(WIND_KEY) : 'ms';
    const [uLab, k] = WIND[unitKey];
    const ms = raw == null ? null : toMs(raw, speedRow[1].unit);
    const [rose, cap] = windRose(fv.site.north ?? 0, state.plan?.windDir ? v(state.plan.windDir) : null, null, '', !!state.plan?.windDir, wind,
      design && sig ? { w: design.w, face: northFaceOf(fv.site), all: sig.all.length ? sig.all : sig.at ? [sig.at] : [], cls: held.size ? 'held' : sig.on ? 'on' : 'calm' } : null, (fv.site.bays || []).length);
    const force = el('div', 'fvc-wind');
    force.append(el('span', 'fvc-wind-val', ms == null ? '—' : fmtNum(ms * k, unitKey === 'ms' ? 1 : 0)), el('span', 'fvc-wind-unit', uLab));
    force.title = 'Wind force (display unit only)';
    const sw = el('div', 'fvc-unitsw');
    Object.entries(WIND).forEach(([key, [lab]]) => {
      const b = el('button', 'fvc-unit-btn' + (key === unitKey ? ' is-on' : ''), lab);
      b.type = 'button';
      b.addEventListener('click', () => { pref.set(WIND_KEY, key); if (last) paintWeather(last); });
      sw.append(b);
    });
    const side = el('div', 'fvc-wxwind');
    // the sector FarmNet's storm protection goes by, at the card's top right: grey in a light wind, blue when it lowers a limit, with a lock while windows
    // are held closed; under the force, the wind that closes the first windows now
    let signal = null, closes = null;
    if (sig) {
      const cls = held.size ? 'held' : sig.on ? 'on' : 'calm', name = SECTOR_NAMES[sig.at] || 'Held closed', n = held.size;
      const lim = limit === null ? null : `${fmtNum(limit * k, unitKey === 'ms' && !Number.isInteger(limit) ? 1 : 0)} ${uLab}`;
      // no sector known (FarmNet's measures not read yet, or none on this farm): nothing is said, unless windows are held
      if (sig.at || n) {
        signal = el('button', `fvc-sector is-${cls}${limitsOld && n ? ' is-old' : ''}`); signal.type = 'button';
        if (n) { const s = svgEl('svg', { viewBox: '-6 -7 12 13', width: 12, height: 13, 'aria-hidden': 'true' }, 'fvc-sector-lock'); s.append(svgEl('path', { d: LOCK })); signal.append(s); }
        signal.append(name);
        const also = sig.all.filter(z => z !== sig.at).map(z => SECTOR_NAMES[z]);
        const words = [!sig.at ? 'Wind sector not known' : sig.on ? `Wind sector of the storm protection: ${name}${also.length ? `, and ${also.join(', ')}` : ''}${sig.held ? '. Held by FarmNet: the wind has turned since' : ''}` : `Wind sector: ${name}. Light wind: no window is on a lower limit`,
          n ? `${n} roof window${n > 1 ? 's' : ''} held closed by the storm protection` : '', limitsOld ? 'The windows were not read again: FarmNet did not answer' : ''].filter(Boolean).join('. ');
        signal.title = `${words}. Open Roof windows`; signal.setAttribute('aria-label', signal.title);
        signal.onclick = () => openRoof(null);
      }
      if (lim) { closes = el('div', `fvc-closes${n ? ' is-held' : ''}${limitsOld ? ' is-old' : ''}`, `Closes above ${lim}`); closes.title = 'The lowest wind that closes a roof window now, as FarmNet holds it. The sheltered windows close later'; }
    }
    side.append(...[signal, cap, force, closes, sw].filter(Boolean));
    // the rose opens Roof windows · Wind (21 Dec 2026: zones, limits, override, settings; roofwind.js); the rest of the card keeps its way to Sensors
    if (hasWind(fv.site)) hit(rose, () => openRoof(null), 'Roof windows: automatic, override or off, and the storm protection');
    wx.top.replaceChildren(rose, side);

    // outside: T · RH · VPD in one line, light small
    const t = val('Outside'), rh = val('RH'), vpd = vpdOf(t, rh);
    const line = el('div', 'fvc-air');
    const bit = (lab, text, unit, st) => { const s = el('span', 'fvc-av is-' + st); s.append(el('b', null, text), mark(st), el('small', null, ' ' + unit)); s.title = said(lab, st); const w = el('span', 'fvc-ai'); w.append(el('small', 'fvc-al', lab + ' '), s); return w; };
    line.append(bit('T', fmt(t, 0), '°C', levelOf(t, BAND.t)), bit('RH', fmt(rh), '%', levelOf(rh, BAND.rh)), bit('VPD', fmt(vpd, 2), 'kPa', levelOf(vpd, BAND.vpd)));
    const lightRow = row('Light'), light = val('Light');
    // in W/m², FarmNet's own Klux in the tooltip
    const klux = isKlux(lightRow?.[1]?.unit), raw1 = lightRow ? `${fmt(light, lightRow[2] ?? 0)} ${lightRow[1]?.unit || ''}`.trim() : '';
    const lightEl = el('div', 'fvc-light', !lightRow ? '' : klux ? `Light ${fmt(light == null ? null : toWm2(light))} ${WM2}` : `Light ${raw1}`);
    if (klux) lightEl.title = `${LIGHT_TIP}. FarmNet: ${raw1}`;
    wx.now.replaceChildren(el('div', 'fvc-wxh', 'Outside'), line, lightEl);
  };

  const paintZone = (zc, state) => {
    const v = state.v;
    zc.body.replaceChildren();
    const plan = state.plan, zone = plan?.zones.find(z => z.fn === zc.fn);
    if (!zone) { zc.box.dataset.state = 'none'; zc.body.append(el('div', 'fvc-empty', 'Not read')); return; }
    const bays = plan.bays.filter(b => b.zone === zone);

    // a — roof and shade
    const r1 = el('div', 'fvc-row fvc-r-roof');
    // the newest numbers, not those of the paint that made this (heart-test 17 Dec 2026)
    zc.drawRoof = () => r1.replaceChildren(roofSvg(bays, zone, (last || state).v, zc.roofW, openSpec, shadeMode(zone), wind, held));
    zc.drawRoof();
    zc.ro?.disconnect();
    zc.ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      if (w > 0 && w !== zc.roofW) { zc.roofW = w; zc.drawRoof(); }
    });
    zc.ro.observe(r1);

    // b — air
    const sensors = [...new Map(bays.flatMap(b => b.sensors).map(s => [s.name, s])).values()];   // bays 1–4 share FN_ETH_32
    const first = sensors[0];
    const t = first?.t ? v(first.t) : null, rh = first?.rh ? v(first.rh) : null, vpd = vpdOf(t, rh);
    const r2 = el('div', 'fvc-row fvc-r-air');
    const air = el('div', 'fvc-airline');
    const seg = (lab, text, unit, st) => { const s = el('span', 'fvc-av is-' + st); s.append(el('small', null, lab + ' '), el('b', null, text), mark(st), el('small', null, ' ' + unit)); s.title = said(lab, st); return s; };
    air.append(seg('T', fmt(t, 0), '°C', levelOf(t, BAND.t)), seg('RH', fmt(rh), '%', levelOf(rh, BAND.rh)), seg('VPD', fmt(vpd, 2), 'kPa', levelOf(vpd, BAND.vpd)));
    air.title = first ? first.name : 'No air sensor in FarmNet';
    r2.append(air);   // the zone's first sensor only: the moisture sensors' lines are left out (owner, 9 Dec 2026)

    // c — devices: misting, fan, strawberry lift (three cells), then chips for what is of no known kind
    const devs = (zone.devs || []).filter(d => !HIDDEN.test(d.name));
    const r3 = el('div', 'fvc-row fvc-r-dev');
    const cellsRow = el('div', 'fvc-devs');
    KINDS.forEach(([kind, , label]) => {
      // one device for every bay (the fogging): the same cell in each house, read and set in the zone FarmNet has it in
      const mine = devs.filter(d => kindOf(d.name) === kind), home = mine.find(d => d.home)?.home, at = home || zone.fn, open = openSwitch(kind);
      const cell = deviceCell(kind, label, mine, v, undefined, home ? (spec, on) => open({ ...spec, place: 'All bays' }, on) : open, at, saidOf(kind, at));
      if (home) cell.title += ' · one system for all the bays';
      cellsRow.append(cell);
    });
    if (zone.lift) cellsRow.append(deviceCell('lift', 'Strawberry lift', [], v, { s: zone.liftS, name: zone.liftS?.path?.[1] }, openLift, zone.fn));
    const routes = devs.filter(d => routeOf(d.name)).sort((x, y) => routeOf(y.name).localeCompare(routeOf(x.name)));   // B first: its window opens first
    // its fan with it, whatever the zone FarmNet lists it in; on a farm with no route it stays a chip of its zone
    const fans = plan.zones.flatMap(z => (z.devs || []).filter(isChillerFan).map(d => ({ ...d, zoneFn: z.fn }))), routed = plan.zones.some(z => (z.devs || []).some(d => routeOf(d.name)));
    if (routes.length) cellsRow.append(deviceCell('chiller', 'Water chiller', [...routes, ...fans], v, undefined, openSpec, zone.fn));
    // the air pump: a cell of its own, like the chiller, only where the zone has one (owner, 21 Dec 2026; it was a chip)
    const airPumps = devs.filter(d => AIR_PUMP.test(d.name.trim()));
    if (airPumps.length) cellsRow.append(deviceCell('air', 'Air pump', airPumps, v, undefined, openSpec, zone.fn, saidOf('air', zone.fn)));
    cellsRow.style.gridTemplateColumns = `repeat(${cellsRow.children.length}, minmax(0, 1fr))`;
    r3.append(cellsRow);
    const odd = devs.filter(d => !(routed && isChillerFan(d)) && !kindOf(d.name) && !routeOf(d.name) && !AIR_PUMP.test(d.name.trim()));
    if (odd.length) {
      const chips = el('div', 'fvc-chips');
      odd.forEach(d => {
        const x = d.s ? v(d.s) : null;
        chips.append(hit(el('span', 'fvc-chip' + (x != null && x > 0 ? ' is-on' : ''), `${d.name} ${x == null ? '—' : x > 0 ? 'ON' : 'OFF'}`), () => openSpec({ dev: d.name, label: d.name, zone: zone.fn }), `${d.name}: details`));
      });
      r3.append(chips);
    }

    // d — irrigation
    const r4 = el('div', 'fvc-row fvc-r-irr');
    const irr = el('div', 'fvc-irrs');
    irr.style.gridTemplateColumns = `repeat(${Math.max(1, bays.length)}, minmax(0, 1fr))`;
    valveGroups(bays).forEach(g => irr.append(irrigationCell(g, { runs: state.runs || [], programs: state.programs || [], recipes: state.recipes || [] }, v)));
    r4.append(irr);

    zc.body.append(r1, r2, r3, r4);
    zc.box.dataset.state = worst([tState(t), rhState(rh)]);
  };

  // the outside T · RH · VPD level with the bays' own (owner, 10 Dec 2026): the rose's row is made as tall as it takes to
  // bring the outside line down to the first zone box's air line, measured, and the rose drawn at that height
  const align = () => {
    const air = zoneBoxes[0]?.body.querySelector('.fvc-airline'), out = wx?.now.querySelector('.fvc-air');
    if (!air || !out || !wx.top.offsetHeight) return;
    // on the tablet's Climate page the boxes are one under the other: nothing to line up, the rose at its own size
    if (slot.closest('.fv-page')) { wx.top.style.height = ''; wx.top.style.setProperty('--fvc-rose', '150px'); return; }
    const z = wx.top.getBoundingClientRect().height / wx.top.offsetHeight || 1;   // the board's CSS zoom: measured on screen, set unzoomed
    const d = (air.getBoundingClientRect().top - out.getBoundingClientRect().top) / z;
    if (Math.abs(d) < 1) return;
    const h = Math.max(116, Math.round(wx.top.offsetHeight + d));
    wx.top.style.height = h + 'px';
    wx.top.style.setProperty('--fvc-rose', Math.min(h, 240) + 'px');
  };

  const paint = state => {
    last = state;
    sectorNow(state);
    readDesign();
    paintWeather(state);
    zoneBoxes.forEach(zc => paintZone(zc, state));
    words();
    shades();
    switches();
    requestAnimationFrame(align);
    const err = state.errors?.sources || state.errors?.real;
    note.hidden = !err;
    note.textContent = err ? 'FarmNet: ' + (err.message || err) : '';
  };
  zoneBoxes.forEach(zc => zc.body.append(el('div', 'fvc-empty', 'Reading FarmNet…')));
  wx?.top.append(el('div', 'fvc-empty', 'Reading FarmNet…'));
  return fv.onFn(paint);
}
