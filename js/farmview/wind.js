// Farm view › wind protection section (12 Dec 2026; READ ONLY). Shown in a vent's window and alone when the wind rose of the
// weather card is clicked. Reads only: FarmNet's sources (sourcesOf), their live values (source_real, through realOf) and
// their history (source_history); the vents' own state comes from climate_params, read by device.js and passed in.
// The side a wind blows on is computed here (windmath.js) and set against FarmNet's own two statuses "North / South Wind
// relative to ridges"; a minute where they disagree is marked red. Times are the farm's own, as FarmNet returns them.
import { el, fmtNum, emptyState } from '../ui.js';
import { askNow as ask, sourcesOf, nowLocal, fnTime, soft, num, NO_SENSOR } from '../farmnet/shell.js';
import { NORTH_FACE, angDist, sideOfDist, pointOf, minutes, fnSide, isTrial, limitFaults } from './windmath.js';
import { val } from './params.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}, cls) => {
  const n = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, x]) => x != null && n.setAttribute(k, String(x)));
  if (cls) n.setAttribute('class', cls);
  return n;
};
const svgText = (text, attrs, cls) => Object.assign(svgEl('text', attrs, cls), { textContent: text });
const svgTitle = text => Object.assign(document.createElementNS(NS, 'title'), { textContent: text });
const f1 = n => Number(n).toFixed(1);   // SVG coordinates
const d1 = n => fmtNum(n, 1);   // shown to a person

const toMs = (x, unit) => { const u = String(unit || '').toLowerCase(); return x == null ? null : /km/.test(u) ? x / 3.6 : /^(kn|kt)/.test(u) ? x / 1.943844 : x; };
export const northFaceOf = site => Number(site?.ridge?.northFace ?? NORTH_FACE);
// a wind panel needs the ridge of the site's file; FarmNet is there whenever the climate strip is
export const hasWind = site => !!site?.ridge && site.farmnet !== false;

const HISTORY_MIN = 120, HISTORY_EVERY = 60000;

// ── reading ──────────────────────────────────────────────────────────────────
// the sources the panel needs, found by words (never by id): the weather station's two (from the plan), FarmNet's custom measures
const lastOf = s => s.path[s.path.length - 1] || '';
const named = (src, re) => src.find(s => s.group === 'general' && (re.test(s.label) || re.test(lastOf(s))));
export async function windSources(unit, plan, ventName) {
  const src = await sourcesOf(unit);
  const speedRow = (plan?.weather || []).find(r => r[0] === 'Wind');
  const s = {
    speed: speedRow?.[1] || null, dir: plan?.windDir || null,
    avgDir: named(src, /average wind direction/i) || null, avgSpeed: named(src, /average wind speed/i) || null,
    // FarmNet's own corrected reading (20 Dec 2026): the angle off the north face, averaged over 2 minutes; and the trial's signal
    angle: named(src, /wind angle average/i) || null, trial: src.find(s => s.group === 'general' && [s.label, lastOf(s)].some(t => isTrial(t) && /over 4/i.test(t))) || null,
    north: named(src, /north wind relative/i) || null, south: named(src, /south wind relative/i) || null,
    act: ventName ? src.find(x => x.group === 'climate' && x.path[1] === ventName && x.path[2] === 'Status' && x.label === 'Activation Condition') || null : null,
  };
  return s;
}

// → { src, live{…}, hist: { lab[], t[], speed[], avgSpeed[], dir[], avgDir[], n[], s[], act[], mins[] } | null, histErr, at }
//   cache keeps the sources and the history between the 30 s reads (the history is asked once a minute at most)
export async function readWind(unit, state, site, cache, ventName) {
  const north = northFaceOf(site);
  if (!cache.src || cache.ventName !== ventName) { cache.src = await windSources(unit, state?.plan, ventName); cache.ventName = ventName; cache.hist = null; }
  const src = cache.src;
  const ids = Object.values(src).filter(Boolean).map(s => s.id);
  // askNow, not ask/realOf: never a kept copy shown as a fresh reading (the ids of one call are short)
  const real = await soft(ask(unit, 'source_real', { srcId: ids.join(',') }));
  const v = k => { if (!src[k] || !Array.isArray(real.v)) return null; const n = num(real.v.find(x => x.id === src[k].id)?.value); return n === null || NO_SENSOR(n) ? null : n; };
  const live = { speed: toMs(v('speed'), src.speed?.unit), avgSpeed: toMs(v('avgSpeed'), src.avgSpeed?.unit), dir: v('dir'), avgDir: v('avgDir'), n: v('north'), s: v('south'), angle: v('angle'), trial: v('trial') };
  let histErr = null;
  if (!cache.hist || Date.now() - cache.hist.at >= HISTORY_EVERY) {
    const keys = Object.entries(src).filter(([, s]) => s);
    const h = await soft(ask(unit, 'source_history', { srcId: keys.map(([, s]) => s.id).join(','), startTime: nowLocal(HISTORY_MIN), endTime: nowLocal(0) }));
    if (h.e) histErr = h.e;
    else {
      const order = (h.v?.idList || []).map(x => x.id), rows = h.v?.dataList || [];
      const col = k => { const c = src[k] ? order.indexOf(src[k].id) : -1; return rows.map(r => (c < 0 ? null : val(r[c + 1]))); };
      const hist = { at: Date.now(), t: rows.map(r => fnTime(r[0])), lab: rows.map(r => String(r[0] || '').slice(11, 16)),
        speed: col('speed').map(x => toMs(x, src.speed?.unit)), avgSpeed: col('avgSpeed').map(x => toMs(x, src.avgSpeed?.unit)),
        dir: col('dir'), avgDir: col('avgDir'), n: col('north'), s: col('south'), angle: col('angle'), act: src.act ? col('act') : null };
      hist.mins = minutes(hist, north);
      cache.hist = hist;
    }
  }
  return { src, live, hist: cache.hist || null, histErr, realErr: real.e || null, at: Date.now() };
}

// ── what FarmNet holds on the vents (models from device.js's readVents: vent name → deviceOf) ──
export function sideCounts(plan, models) {
  // lims: the storm limits a side's vents hold now. FarmBox1's is a DIY value FarmNet moves with the wind (owner, 12 Dec 2026):
  // the low one on the side the wind blows on, the high one on the side behind
  const out = { N: { n: 0, held: 0, over: 0, storm: 0, lims: [] }, S: { n: 0, held: 0, over: 0, storm: 0, lims: [] } };
  const limits = [], holds = [], capped = [];   // holds: the limit of each vent; capped: the vents whose Max Position is under 100 %
  (plan?.bays || []).forEach(b => (b.vents || []).forEach(vt => {
    const side = out[vt.side];
    if (!side) return;
    side.n++;
    const m = models?.get(vt.name);
    if (!m) return;
    const cap = m.vent?.n('Max Position') ?? null;
    if (cap !== null && cap < 100) capped.push({ label: vt.label || vt.name, cap });
    if (/storm/i.test(m.status?.opt('Activation Condition') || '')) side.held++;
    if ((m.override?.n('Active') ?? 0) > 0) side.over++;
    if ((m.storm?.n('Active') ?? 0) > 0) side.storm++;
    const p = m.storm?.get('Storm Wind Speed'), x = m.storm ? m.storm.n('Storm Wind Speed') : null;
    // vents: which hold this limit, by the board's own label (FarmNet can hold a different limit on each vent)
    if (x !== null && !side.lims.includes(x)) side.lims.push(x);
    if (x !== null) holds.push({ label: vt.label || vt.name, side: vt.side, x });
    if (x !== null) { const who = vt.label || vt.name; const e = limits.find(l => l.x === x); if (e) { e.diy ||= p.DEN === true; e.vents.push(who); } else limits.push({ x, diy: p.DEN === true, vents: [who] }); }
  }));
  return { ...out, limits: limits.sort((a, b) => a.x - b.x), holds, capped, read: !!models?.size };
}

// ── drawing ──────────────────────────────────────────────────────────────────
// the compass turned like the plan, larger, with the ridge through the centre and the two halves named
function bigRose(site, nf, live) {
  const S = 240, c = S / 2, R = 88, tilt = site.north ?? 0;
  const at = (b, r) => { const a = (tilt + b) * Math.PI / 180; return [c + Math.cos(a) * r, c + Math.sin(a) * r]; };
  const p = ([x, y]) => `${f1(x)},${f1(y)}`;
  const svg = svgEl('svg', { viewBox: `0 0 ${S} ${S}`, role: 'img', width: 220, height: 220 }, 'fvw-rose');
  const half = (sweep, cls) => { const [x1, y1] = at(nf + 90, R), [x2, y2] = at(nf + 270, R); return svgEl('path', { d: `M${p([x1, y1])} A${R} ${R} 0 0 ${sweep} ${p([x2, y2])} Z` }, cls); };
  svg.append(half(0, 'fvw-half-n'), half(1, 'fvw-half-s'), svgEl('circle', { cx: c, cy: c, r: R }, 'fvc-rose-ring fvw-ring'));
  for (let b = 0; b < 360; b += 30) { const [x1, y1] = at(b, R - (b % 90 ? 4 : 8)), [x2, y2] = at(b, R); svg.append(svgEl('line', { x1: f1(x1), y1: f1(y1), x2: f1(x2), y2: f1(y2) }, 'fvc-rose-tick')); }
  [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, b]) => { const [x, y] = at(b, R + 11); svg.append(svgText(t, { x: f1(x), y: f1(y + 4), 'text-anchor': 'middle' }, 'fvc-rose-pt' + (t === 'N' ? ' is-n' : ''))); });
  // the house as on the plan, the ridge line through its centre, drawn to the rim at bearings northFace ± 90 (65° and 245°)
  svg.append(svgEl('rect', { x: c - 19, y: c - 10, width: 38, height: 20 }, 'fvc-rose-house'));
  const [r1x, r1y] = at(nf + 90, R), [r2x, r2y] = at(nf + 270, R);
  const ridge = svgEl('line', { x1: f1(r1x), y1: f1(r1y), x2: f1(r2x), y2: f1(r2y) }, 'fvw-ridge'); ridge.append(svgTitle(`Ridge line ${Math.round((nf + 90) % 360)}°–${Math.round((nf + 270) % 360)}°`));
  svg.append(ridge);
  [['North side', nf], ['South side', nf + 180]].forEach(([t, b]) => { const [x, y] = at(b, R * 0.62); svg.append(svgText(t, { x: f1(x), y: f1(y + 4), 'text-anchor': 'middle' }, 'fvw-side-lab')); });
  const needle = (from, cls, head) => {
    if (from == null) return;
    const [sx, sy] = at(from, R - 2), [tx, ty] = at(from + 180, R - 22);
    const a = (tilt + from + 180) * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a);
    svg.append(svgEl('line', { x1: f1(sx), y1: f1(sy), x2: f1(tx - (head ? ux * 8 : 0)), y2: f1(ty - (head ? uy * 8 : 0)) }, cls));
    if (head) svg.append(svgEl('polygon', { points: [[tx, ty], [tx - ux * 13 - uy * 7, ty - uy * 13 + ux * 7], [tx - ux * 13 + uy * 7, ty - uy * 13 - ux * 7]].map(p).join(' ') }, 'fvc-rose-head'));
  };
  needle(live.avgDir, 'fvw-needle-avg', false);
  needle(live.dir, 'fvc-rose-arrow', true);
  svg.append(svgTitle(`Wind from ${live.dir == null ? 'no reading' : Math.round(live.dir) + '° (' + pointOf(live.dir) + ')'}; thin needle: FarmNet's 1-minute average direction ${live.avgDir == null ? '(not read)' : Math.round(live.avgDir) + '°'}. Turned like the plan; the ridge (${Math.round((nf + 90) % 360)}°–${Math.round((nf + 270) % 360)}°) splits the north side from the south side.`));
  return svg;
}

// 2-minute average speed against the storm limit(s) FarmNet holds
function limitBar(speed, limits) {
  const W = 420, H = 40, L = 4, pw = W - 8;
  const top = Math.max(1, ...limits.map(l => l.x * 1.6), (speed ?? 0) * 1.15);
  const x = m => L + pw * m / top;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', class: 'fvw-bar' });
  svg.append(svgEl('rect', { x: L, y: 10, width: pw, height: 12, rx: 3 }, 'fvw-bar-track'));
  if (speed != null) svg.append(svgEl('rect', { x: L, y: 10, width: Math.max(0, x(Math.min(speed, top)) - L), height: 12, rx: 3 }, 'fvw-bar-fill' + (limits.length && speed >= limits[0].x ? ' is-over' : '')));
  limits.forEach(l => {
    svg.append(svgEl('line', { x1: f1(x(l.x)), y1: 5, x2: f1(x(l.x)), y2: 27 }, 'fvw-bar-limit'),
      svgText(`${d1(l.x)}${l.diy ? ' DIY' : ''}`, { x: f1(Math.min(W - 24, Math.max(24, x(l.x)))), y: 38, 'text-anchor': 'middle' }, 'fvw-bar-text'));
  });
  svg.append(svgTitle(`2-minute average ${speed == null ? 'no reading' : d1(speed) + ' m/s'}; storm limit ${limits.length ? limits.map(l => d1(l.x) + ' m/s' + (l.diy ? ' (DIY)' : '')).join(', ') : 'not read'}`));
  return svg;
}

// the 2-hour graph: (a) speed and limit, (b) the wind across the ridge, then the status strips on the same time axis
const W = 560, L = 128, R = 10, PW = W - L - R;
function historyChart(h, limits) {
  const n = h.t.length;
  const box = el('div', 'fvw-chart');
  if (n < 2) { box.append(emptyState('No history for the last 2 hours.')); return box; }
  const t0 = h.t[0], span = Math.max(h.t[n - 1] - t0 + 60000, 60000);
  const xt = t => L + PW * (t - t0) / span;
  let y = 6;                                                     // the drawing is built top to bottom
  const svg = svgEl('svg', { role: 'img', class: 'fvw-svg' });
  const path = (arr, yOf, cls) => {
    let d = '', pen = false;
    arr.forEach((v, i) => { if (v == null || h.t[i] == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${f1(xt(h.t[i]))},${f1(yOf(v))}`; pen = true; });
    if (d) svg.append(svgEl('path', { d }, cls));
  };
  // (a) wind speed, raw and 2-minute average, with the storm limit
  const aH = 110, top = Math.max(1, ...limits.map(l => l.x), ...h.speed.filter(x => x != null), ...h.avgSpeed.filter(x => x != null)) * 1.12;
  const ya = v => y + aH - aH * v / top;
  [0, 0.5, 1].forEach(k => { const v = top * k; svg.append(svgEl('line', { x1: L, x2: W - R, y1: f1(ya(v)), y2: f1(ya(v)) }, 'fvw-grid'), svgText(d1(v), { x: L - 6, y: f1(ya(v) + 3), 'text-anchor': 'end' }, 'fvw-axis')); });
  svg.append(svgText('Wind m/s', { x: 4, y: y + 12 }, 'fvw-lab'));
  limits.forEach(l => { svg.append(svgEl('line', { x1: L, x2: W - R, y1: f1(ya(l.x)), y2: f1(ya(l.x)) }, 'fvw-limit'), svgText(`limit ${d1(l.x)}${l.diy ? ' (DIY)' : ''}`, { x: W - R - 2, y: f1(ya(l.x) - 3), 'text-anchor': 'end' }, 'fvw-axis is-limit')); });
  path(h.speed, ya, 'fvw-l-raw'); path(h.avgSpeed, ya, 'fvw-l-avg');
  y += aH + 14;
  // (b) the wind across the ridge: speed × cos(direction − north face), positive onto the north slope
  const bH = 90, across = h.mins.map(m => m.across);
  const m = Math.max(1, ...across.filter(x => x != null).map(Math.abs)) * 1.12;
  const yb = v => y + bH / 2 - (bH / 2) * v / m;
  svg.append(svgEl('line', { x1: L, x2: W - R, y1: f1(yb(m)), y2: f1(yb(m)) }, 'fvw-grid'), svgEl('line', { x1: L, x2: W - R, y1: f1(yb(-m)), y2: f1(yb(-m)) }, 'fvw-grid'),
    svgEl('line', { x1: L, x2: W - R, y1: f1(yb(0)), y2: f1(yb(0)) }, 'fvw-zero'),
    svgText('Across the ridge', { x: 4, y: y + 12 }, 'fvw-lab'), svgText('m/s, + onto N', { x: 4, y: y + 24 }, 'fvw-axis'),
    svgText('N', { x: L - 6, y: f1(yb(m) + 10), 'text-anchor': 'end' }, 'fvw-axis'), svgText('0', { x: L - 6, y: f1(yb(0) + 3), 'text-anchor': 'end' }, 'fvw-axis'),
    svgText('S', { x: L - 6, y: f1(yb(-m) - 2), 'text-anchor': 'end' }, 'fvw-axis'));
  path(across, yb, 'fvw-l-across');
  y += bH + 14;
  // the strips: one rect a run of minutes in the same state, a tooltip on each
  const runs = (states, label, cls, name) => {
    const g = svgEl('g'); const SH = 12;
    const total = {};
    states.forEach(s => { total[s ?? '—'] = (total[s ?? '—'] || 0) + 1; });
    g.append(svgTitle(`${label}: ` + Object.entries(total).map(([k, c]) => `${k === '—' ? 'no reading' : name(k)} ${c} min`).join(' · ')), svgText(label, { x: 4, y: y + SH - 2 }, 'fvw-lab is-strip'),
      svgEl('rect', { x: L, y, width: PW, height: SH }, 'fvw-strip-bg'));
    for (let i = 0; i < n;) {
      let j = i; while (j + 1 < n && states[j + 1] === states[i]) j++;
      const s = states[i];
      if (s != null && h.t[i] != null) {
        const x1 = xt(h.t[i]), x2 = xt((h.t[j] ?? h.t[i]) + 60000);
        const r = svgEl('rect', { x: f1(x1), y, width: f1(Math.max(1, x2 - x1)), height: SH }, cls(s));
        r.append(svgTitle(`${label}: ${name(s)} · ${h.lab[i]}${j > i ? '–' + h.lab[j] : ''}`));
        g.append(r);
      }
      i = j + 1;
    }
    svg.append(g); y += SH + 6;
  };
  const onoff = k => (k === 'on' ? 'on' : k === 'off' ? 'off' : 'no reading');
  const stat = arr => arr.map(x => (x == null ? null : x > 0 ? 'on' : 'off'));
  const sideName = k => ({ N: 'north side', S: 'south side', both: 'along the ridge', none: 'none', on: 'on', off: 'off' }[k] || 'no reading');
  const sideCls = k => 'fvw-st fvw-st-' + (k === 'N' ? 'n' : k === 'S' ? 's' : k === 'both' ? 'b' : k === 'on' ? 'on' : 'off');
  if (h.n.some(x => x != null)) runs(stat(h.n), 'FarmNet N', s => 'fvw-st fvw-st-' + (s === 'on' ? 'n' : 'off'), onoff);
  if (h.s.some(x => x != null)) runs(stat(h.s), 'FarmNet S', s => 'fvw-st fvw-st-' + (s === 'on' ? 's' : 'off'), onoff);
  runs(h.mins.map(x => x.comp), 'Computed side', sideCls, sideName);
  if (h.angle?.some(x => x != null)) runs(h.angle.map(x => (x == null ? null : sideOfDist(x))), 'FarmNet new', sideCls, sideName);
  runs(h.mins.map(x => (x.fn == null ? null : x.miss ? 'miss' : 'ok')), 'Mismatch', s => 'fvw-st ' + (s === 'miss' ? 'fvw-st-miss' : 'fvw-st-okay'), k => (k === 'miss' ? 'FarmNet and computed side disagree' : 'agree'));
  if (h.act) {
    const ACT = { 4: 'Storm Limit', 5: 'Frost Limit', 6: 'Rain Limit', 1: 'Override Ctrl' };
    runs(h.act.map(x => (x == null ? null : String(Math.round(x)))), 'Vent holds', k => 'fvw-st ' + (['4', '5', '6'].includes(k) ? 'fvw-st-prot' : k === '1' ? 'fvw-st-over' : 'fvw-st-other'),
      k => ACT[k] || `condition ${k}`);
  }
  // the time axis: the farm's own strings, five labels
  for (let k = 0; k <= 4; k++) {
    const i = Math.round((n - 1) * k / 4);
    svg.append(svgText(h.lab[i] || '', { x: f1(L + PW * k / 4), y: y + 10, 'text-anchor': k === 0 ? 'start' : k === 4 ? 'end' : 'middle' }, 'fvw-axis'));
  }
  y += 16;
  svg.setAttribute('viewBox', `0 0 ${W} ${y}`);
  svg.append(svgTitle('Last 2 hours, one point a minute, in the farm\'s time'));
  box.append(svg);
  const leg = el('div', 'fvw-legend');
  const chip = (cls, text) => { const s = el('span'); s.append(el('i', cls), text); leg.append(s); };
  chip('fvw-sw-raw', 'wind speed'); chip('fvw-sw-avg', 'FarmNet 2-min average'); chip('fvw-sw-across', 'across the ridge');
  chip('fvw-sw-n', 'north side'); chip('fvw-sw-s', 'south side'); chip('fvw-sw-miss', 'mismatch');
  if (h.act) chip('fvw-sw-prot', 'protection holds the vent'); if (h.act) chip('fvw-sw-over', 'override');
  box.append(leg);
  return box;
}

// the whole section → a node. data: readWind's answer; models: vent name → deviceOf (or null when not read)
export function windSection(site, plan, data, models, ventName) {
  const nf = northFaceOf(site);
  const box = el('div', 'fvw');
  box.append(el('div', 'cx-kind-label', 'Wind protection · vents'));
  if (!data) { box.append(el('div', 'hint', 'Reading the wind…')); return box; }
  const { src, live, hist } = data;
  const counts = sideCounts(plan, models);
  if (data.realErr) box.append(el('div', 'note bad', 'Wind reading: ' + data.realErr));
  const top = el('div', 'fvw-top');
  top.append(bigRose(site, nf, live));
  const facts = el('dl', 'fvcp-facts fvw-facts');
  const fact = (k, v) => { facts.append(el('dt', null, k), el('dd', null, v)); };
  const ms = x => (x == null ? '—' : d1(x) + ' m/s'), deg = x => (x == null ? '—' : Math.round(x) + '° ' + pointOf(x));
  fact('Wind now', src.speed ? `${ms(live.speed)} from ${deg(live.dir)}` : 'not in FarmNet');
  fact('2-min average speed', src.avgSpeed ? ms(live.avgSpeed) : 'not in FarmNet');
  fact('1-min average direction', src.avgDir ? deg(live.avgDir) : 'not in FarmNet');
  fact('FarmNet north status', src.north ? (live.n == null ? '—' : live.n > 0 ? 'on' : 'off') : 'not in FarmNet');
  fact('FarmNet south status', src.south ? (live.s == null ? '—' : live.s > 0 ? 'on' : 'off') : 'not in FarmNet');
  if (src.angle) fact('FarmNet new angle (2 min)', live.angle == null ? '—' : `${Math.round(live.angle)}° off the north face: ${{ N: 'north side', S: 'south side', both: 'along the ridge' }[sideOfDist(live.angle)]}`);
  if (src.trial) fact('Trial signal', live.trial == null ? '—' : live.trial > 0 ? 'on' : 'off');
  fact('North face', `${Math.round(nf)}° (ridge ${Math.round((nf + 90) % 360)}°–${Math.round((nf + 270) % 360)}°)`);
  top.append(facts);
  box.append(top);

  // vents by side, as FarmNet holds them
  const sideLine = (name, c) => el('div', 'fvw-side', `${name}-side vents: ${counts.read ? `${c.held} of ${c.n} held by Storm Limit · ${c.over} under override${c.lims.length ? ` · storm limit ${c.lims.sort((a, b) => a - b).map(f1).join(' and ')} m/s` : ''}` :`${c.n} (FarmNet's vent state not read)`}`);
  box.append(sideLine('North', counts.N), sideLine('South', counts.S));

  if (counts.capped.length) box.append(el('div', 'fvw-side', `Opening capped: ${counts.capped.map(c => `${c.label.replace(/^Vent\s+/i, '')} at ${fmtNum(c.cap, 0)} %`).join(', ')}`));

  // the bar
  const sp = live.avgSpeed ?? live.speed;
  const bar = el('div', 'fvw-barwrap');
  bar.append(limitBar(sp, counts.limits),
    el('div', 'hint', `${src.avgSpeed ? '2-minute average' : 'Wind speed'} ${ms(sp)} · storm limit ${counts.limits.length ? counts.limits.map(l => d1(l.x) + ' m/s' + (l.diy ? ' (DIY)' : '')).join(', ') : 'not read'}${counts.limits.some(l => l.diy) ? ' · DIY: FarmNet moves it with the wind; a vent\'s own window says with which signal' : ''}`));
  // a side whose vents do not all hold the same limit: say which hold which ("Vent 3N" → "3N")
  if (counts.limits.length > 1 && (counts.N.lims.length > 1 || counts.S.lims.length > 1)) {
    const total = counts.N.n + counts.S.n;
    counts.limits.forEach(l => bar.append(el('div', 'fvw-side', `${d1(l.x)} m/s${l.diy ? ' (DIY)' : ''} on ${l.vents.length} of ${total} vents: ${l.vents.map(v => v.replace(/^Vent\s+/i, '')).join(', ')}`)));
  }
  box.append(bar);

  // the sentence, and the flag, from the LIVE values (one age of data); the last history minute only when there is no live direction
  const lastMin = hist?.mins?.length ? hist.mins[hist.mins.length - 1] : null;
  const isLive = live.dir != null;
  const side = isLive ? sideOfDist(angDist(live.dir, nf)) : lastMin?.comp ?? null;
  const sideWord = { N: 'on the north side', S: 'on the south side', both: 'along the ridge (both sides)' };
  let sentence = live.dir == null ? 'Wind direction: no reading.' : `Wind ${ms(live.speed)} from ${Math.round(live.dir)}° (${pointOf(live.dir)}): ${sideWord[side] || 'side not known'}.`;
  const nVents = counts.N.n + counts.S.n, act = counts.N.storm + counts.S.storm;
  sentence += counts.read ? ` FarmNet: Storm Limit active on ${act} of ${nVents} vents${counts.limits.length ? ` (limit ${counts.limits.map(l => d1(l.x)).join(' / ')} m/s)` : ''}.` : ' FarmNet vent state not read.';
  box.append(el('p', 'fvw-sentence', sentence));
  const fnNow = isLive ? fnSide(src.north ? live.n : null, src.south ? live.s : null) : lastMin?.fn ?? null;
  const miss = (fnNow === 'N' && side === 'S') || (fnNow === 'S' && side === 'N');
  const fnWord = { N: 'north side', S: 'south side', both: 'both sides', none: 'neither side' };
  if (miss) {
    const f = el('div', 'note bad fvw-miss', `Mismatch now: the computed side is the ${side === 'N' ? 'north' : 'south'} side, FarmNet's statuses say the ${fnWord[fnNow]}.`);
    f.setAttribute('role', 'alert'); box.append(f);
  } else if (fnNow) box.append(el('div', 'hint', `FarmNet's two statuses and the computed side agree ${isLive ? 'now' : 'at the latest minute'} (FarmNet: ${fnWord[fnNow]}).`));
  else box.append(el('div', 'hint', 'FarmNet\'s "Wind relative to ridges" statuses are not in its sources: no comparison.'));

  // the moving limit against the wind computed here: the side the wind blows on should hold the low limit. A windward side
  // on the high one is the fault to see (it stays open in a storm); a side behind on the low one only closes early.
  // Vent by vent since 20 Dec 2026: during the one-window trial a side holds two limits, and the check must not fall silent.
  const faults = limitFaults(counts.holds, side);
  if (faults) {
    const { low, high, exposed, early } = faults;
    const list = l => l.map(h => h.label.replace(/^Vent\s+/i, '')).join(', ');
    // wind along the ridge (85–95° off the north face): FarmNet's two ranges do not overlap, so one side is on the high limit
    // by design there; said, not raised as a fault
    if (exposed.length && side === 'both') box.append(el('div', 'hint', `Wind along the ridge: ${list(exposed)} hold the high limit (${d1(high)} m/s). FarmNet's two ranges meet at the ridge line with no overlap.`));
    else if (exposed.length) {
      const f = el('div', 'note bad fvw-miss', `Storm limit too high now: the wind computed here blows on the ${side === 'N' ? 'north' : 'south'} side, and ${list(exposed)} there hold ${d1(high)} m/s instead of ${d1(low)} m/s. FarmNet's statuses release after 2 minutes; if this stays, it is the average-direction fault.`);
      f.setAttribute('role', 'alert'); box.append(f);
    } else if (early.length) box.append(el('div', 'hint', `${list(early)}: behind the wind computed here, on the low limit (${d1(low)} m/s). They close earlier than needed, nothing is exposed.`));
    else box.append(el('div', 'hint', `Storm limits follow the wind computed here: ${d1(low)} m/s on the side the wind blows on, ${d1(high)} m/s behind.`));
  }

  // the graph
  if (data.histErr) box.append(el('div', 'note bad', 'History: ' + data.histErr));
  else if (hist) box.append(historyChart(hist, counts.limits));
  const missing = [['speed', 'Wind Speed'], ['dir', 'Wind Dir.'], ['avgSpeed', 'average wind speed (2 min)'], ['avgDir', 'average wind direction (1 min)'], ['north', 'North Wind relative to ridges'], ['south', 'South Wind relative to ridges']].filter(([k]) => !src[k]).map(([, t]) => t);
  if (missing.length) box.append(el('div', 'hint', `Not in FarmNet: ${missing.join(' · ')}.`));
  return box;
}
