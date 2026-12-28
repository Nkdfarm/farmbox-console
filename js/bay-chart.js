// ═══════════════════════════════════════════════════════════════════════════
// A bay's days on one time axis (bay.js, 28 Dec 2026): lanes one over the other, each with its own scale — kg a day with the
// rejects lighter on top, the EC of the feed and of the drain, the drain % with its band — and a line of marks for the
// sprays and the cases. A day is read by hovering or touching it, or with the arrow keys; the same days are in a table
// under it. Drawn at the width it stands in; when the days are too many for that, the chart alone scrolls sideways.
//
//   bayChart({ from, to, harvest, drain, sprays, cases }) → a node; the lanes with nothing in them are left out
// ═══════════════════════════════════════════════════════════════════════════
import { el, fmtNum, fmtDate, shortDate, parseYmd, addDays, ymd, table } from './ui.js';

const NS = 'http://www.w3.org/2000/svg';
const mk = (tag, at, parent) => { const n = document.createElementNS(NS, tag); Object.entries(at).forEach(([k, v]) => n.setAttribute(k, v)); parent?.append(n); return n; };
export const BAND = [15, 35];          // the drain % the bay should give, as drain_say reads it
const L = 40, R = 14, GAP = 30, MIN_DAY = 5;

// a scale of two or three round steps over the values
function scale(lo, hi, zero) {
  if (zero) lo = 0;
  if (hi <= lo) hi = lo + 1;
  const raw = (hi - lo) / 2.5, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(f => f * p).find(s => s >= raw);
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step - 1e-9) * step, ticks = [];
  for (let v = a; v <= b + step / 1e3; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return { a, b, ticks };
}

// every day of the span with what happened on it
export function byDay({ from, to, harvest = [], drain = [], sprays = [], cases = [] }) {
  const days = [], at = new Map();
  for (let d = parseYmd(from); ymd(d) <= to; d = addDays(d, 1)) { const k = ymd(d), o = { day: k, i: days.length, kg: 0, waste: 0, harvest: [], drain: [], sprays: [], cases: [] }; days.push(o); at.set(k, o); }
  const put = (list, key) => list.forEach(r => at.get(String(r.day).slice(0, 10))?.[key].push(r));
  put(harvest, 'harvest'); put(drain, 'drain'); put(sprays, 'sprays'); put(cases, 'cases');
  days.forEach(d => { d.kg = d.harvest.reduce((a, h) => a + (Number(h.kg) || 0), 0); d.waste = d.harvest.reduce((a, h) => a + (Number(h.waste_kg) || 0), 0); });
  return days;
}

const signed = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtNum(Math.abs(v), 1)}`;
// what a day holds, line by line: [words, tone]
function dayLines(d) {
  const out = [];
  d.harvest.forEach(h => {
    out.push([`${h.crop}: ${fmtNum(h.kg, 1)} kg${Number(h.waste_kg) ? `, rejects ${fmtNum(h.waste_kg, 1)}` : ''}${h.pieces ? `, ${fmtNum(h.pieces)} pieces` : ''}`]);
    if ((h.lines || []).length > 1) out.push([h.lines.map(l => `${l.cultivar} ${fmtNum(l.kg, 1)}`).join(' · '), 'sub']);
  });
  d.drain.forEach(r => {
    const ec = r.inlet_ec != null || r.drain_ec != null ? `EC ${r.inlet_ec ?? '—'} in, ${r.drain_ec ?? '—'} out${r.ec_gap == null ? '' : ` (${signed(Number(r.ec_gap))})`}` : null;
    out.push([`Drain${r.time ? ' ' + r.time : ''}: ${[r.pct == null ? null : `${fmtNum(r.pct)} %`, ec].filter(Boolean).join(', ')}`]);
    (r.say || []).forEach(s => out.push([s.text, 'warn']));
  });
  d.sprays.forEach(s => out.push([`Spray: ${s.product}${s.why ? `, ${s.why}` : ''}`]));
  d.cases.forEach(c => out.push([`Case: ${c.title}`]));
  return out;
}

export function bayChart(data) {
  const days = byDay(data);
  const box = el('div', 'by-chart');
  const legend = el('div', 'by-legend'), scroll = el('div', 'by-scroll'), tip = el('div', 'by-tip');
  tip.hidden = true; tip.setAttribute('role', 'status');
  const stage = el('div', 'by-stage'); stage.append(scroll, tip);
  const kgAny = days.some(d => d.kg || d.waste), readings = days.flatMap(d => d.drain.map(r => ({ ...r, x: d.i + (r.time ? (Number(r.time.slice(0, 2)) + Number(r.time.slice(3, 5)) / 60) / 24 : 0.5) })));
  const ecs = readings.flatMap(r => [r.inlet_ec, r.drain_ec]).filter(v => v != null).map(Number), pcts = readings.filter(r => r.pct != null);
  const marks = days.some(d => d.sprays.length || d.cases.length);
  if (!kgAny && !readings.length && !marks) { box.append(el('p', 'hint', 'Nothing recorded in these weeks.')); return box; }
  const key = (cls, text) => { const k = el('span', 'by-key'); k.append(el('i', cls), document.createTextNode(text)); return k; };

  let sel = null, svg = null, geo = null;
  function draw() {
    const wide = Math.floor(scroll.clientWidth) || 700, W = Math.max(wide, L + R + days.length * MIN_DAY), step = (W - L - R) / days.length;
    const x = i => L + i * step;
    let y = 0;
    const lanes = [];
    const lane = (title, h) => { const top = y + 20; lanes.push({ title, top, h, bottom: top + h }); y = top + h; const l = lanes[lanes.length - 1]; y += GAP - 20; return l; };
    const kgL = kgAny ? lane('kg a day', 116) : null, ecL = ecs.length ? lane('EC, mS/cm', 84) : null, pcL = pcts.length ? lane('Drain, %', 78) : null, mkL = marks ? lane('Sprays and cases', 18) : null;
    const H = y + 14;
    svg = document.createElementNS(NS, 'svg');
    Object.entries({ viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'by-svg', role: 'img', tabindex: 0 }).forEach(([k, v]) => svg.setAttribute(k, v));
    svg.setAttribute('aria-label', `The bay day by day, ${shortDate(data.from)} to ${shortDate(data.to)}. Use the arrow keys to read a day.`);
    const axis = (l, s, dp) => s.ticks.forEach(v => {
      const yy = l.bottom - (v - s.a) * l.h / (s.b - s.a);
      mk('line', { x1: L, x2: W - R, y1: yy, y2: yy, class: v === s.a ? 'by-base' : 'by-grid' }, svg);
      mk('text', { x: L - 6, y: yy + 3.5, 'text-anchor': 'end', class: 'by-t' }, svg).textContent = fmtNum(v, dp);
    });
    lanes.forEach(l => { mk('text', { x: L, y: l.top - 8, class: 'by-lane' }, svg).textContent = l.title; });
    if (kgL) {
      const s = scale(0, Math.max(...days.map(d => d.kg + d.waste)), true), w = Math.max(2, Math.min(22, step - 2)), yy = v => v * kgL.h / s.b;
      axis(kgL, s, s.b < 5 ? 1 : 0);
      const bar = (d, from, v, cls, round) => {
        const h = yy(v); if (h < 0.4) return;
        const bx = x(d.i) + (step - w) / 2, by = kgL.bottom - yy(from) - h, r = round ? Math.min(4, w / 2, h) : 0;
        mk('path', { d: `M${bx} ${by + h}V${by + r}Q${bx} ${by} ${bx + r} ${by}H${bx + w - r}Q${bx + w} ${by} ${bx + w} ${by + r}V${by + h}Z`, class: cls }, svg);
      };
      days.forEach(d => { bar(d, 0, d.kg, 'by-kg', !d.waste); if (d.waste) bar(d, d.kg + (d.kg ? 2 / kgL.h * s.b : 0), d.waste, 'by-waste', true); });
    }
    const line = (l, s, get, cls) => {
      const yy = v => l.bottom - (Number(v) - s.a) * l.h / (s.b - s.a), pts = readings.filter(r => get(r) != null);
      if (pts.length > 1) mk('polyline', { points: pts.map(r => `${x(r.x).toFixed(1)},${yy(get(r)).toFixed(1)}`).join(' '), class: 'by-line ' + cls }, svg);
      pts.forEach(r => mk('circle', { cx: x(r.x), cy: yy(get(r)), r: 4, class: 'by-pt ' + cls }, svg));
      return pts.length ? { x: x(pts[pts.length - 1].x), y: yy(get(pts[pts.length - 1])) } : null;
    };
    if (ecL) {
      const s = scale(Math.min(...ecs) - 0.1, Math.max(...ecs) + 0.1);
      axis(ecL, s, 1);
      line(ecL, s, r => r.inlet_ec, 'is-in'); line(ecL, s, r => r.drain_ec, 'is-out');
    }
    if (pcL) {
      const s = scale(0, Math.max(BAND[1] + 5, ...pcts.map(r => Number(r.pct))), true), yy = v => pcL.bottom - v * pcL.h / s.b;
      mk('rect', { x: L, width: W - L - R, y: yy(BAND[1]), height: yy(BAND[0]) - yy(BAND[1]), class: 'by-band' }, svg);
      axis(pcL, s, 0);
      line(pcL, s, r => r.pct, 'is-pct');
    }
    if (mkL) days.forEach(d => {
      const cx = x(d.i + 0.5), cy = mkL.top + 9, both = d.sprays.length && d.cases.length ? 5 : 0;
      if (d.sprays.length) mk('path', { d: `M${cx - both} ${cy - 6}l6 11h-12z`, class: 'by-spray' }, svg);
      if (d.cases.length) mk('rect', { x: cx + both - 4.5, y: cy - 4.5, width: 9, height: 9, transform: `rotate(45 ${cx + both} ${cy})`, class: 'by-case' }, svg);
    });
    // the days under it: the Mondays, or the first of each month when they are many; the last label keeps clear of the edge
    const months = days.length > 120, room = months ? 44 : 50;
    let last = -99;
    days.forEach(d => {
      const t = parseYmd(d.day);
      if (months ? t.getDate() !== 1 : t.getDay() !== 1) return;
      const xx = x(d.i) + (months ? 0 : step / 2);
      if (xx - last < room || xx > W - R - 14) return;
      last = xx;
      mk('text', { x: xx, y: H - 2, 'text-anchor': 'middle', class: 'by-t' }, svg).textContent = months ? fmtDate(d.day, { day: undefined, month: 'short' }) : shortDate(d.day);
    });
    const cross = mk('line', { x1: 0, x2: 0, y1: 6, y2: H - 16, class: 'by-cross' }, svg);
    cross.style.display = 'none';
    geo = { x, step, cross, W };
    // touched, a day stays; hovered, it follows the pointer
    const at = e => { const b = svg.getBoundingClientRect(); return Math.max(0, Math.min(days.length - 1, Math.floor(((e.clientX - b.left) * W / b.width - L) / step))); };
    svg.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') pick(at(e), e.clientY); });
    svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') pick(null); });
    svg.addEventListener('click', e => { pick(at(e), e.clientY); });
    svg.addEventListener('blur', () => pick(null));
    svg.addEventListener('keydown', e => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (e.key === 'Escape') { pick(null); return; }
      if (!by) return;
      e.preventDefault(); pick(Math.max(0, Math.min(days.length - 1, (sel ?? (by > 0 ? -1 : days.length)) + by)));
    });
    const keep = scroll.scrollLeft, first = !scroll.childElementCount;
    scroll.replaceChildren(svg);
    scroll.scrollLeft = first ? W : keep;          // the latest days first
    if (sel != null) pick(sel);
  }
  function pick(i, py) {
    sel = i;
    if (i == null) { tip.hidden = true; geo.cross.style.display = 'none'; return; }
    const d = days[i], cx = geo.x(i + 0.5);
    geo.cross.setAttribute('x1', cx); geo.cross.setAttribute('x2', cx); geo.cross.style.display = '';
    const lines = dayLines(d);
    tip.replaceChildren(el('b', null, fmtDate(d.day, { weekday: 'short' })), ...(lines.length ? lines.map(([t, tone]) => el('div', tone ? 'is-' + tone : null, t)) : [el('div', 'is-sub', 'Nothing recorded')]));
    tip.hidden = false;
    // beside the day, on the side with room, and never out of the box
    const px = cx - scroll.scrollLeft, w = tip.offsetWidth, full = stage.clientWidth;
    const left = px + 14 + w <= full ? px + 14 : px - 14 - w;
    tip.style.left = Math.max(0, Math.min(full - w, left)) + 'px';
    // at the pointer's height; from the keys, at the top of what is seen of the chart
    const b = stage.getBoundingClientRect(), y = py == null ? Math.max(0, 140 - b.top) : py - b.top - tip.offsetHeight / 2;
    tip.style.top = Math.max(0, Math.min(b.height - tip.offsetHeight, y)) + 'px';
  }
  if (kgAny) legend.append(key('is-kg', 'kg picked'), key('is-waste', 'rejects'));
  if (ecs.length) legend.append(key('is-in', 'EC feed'), key('is-out', 'EC drain'));
  if (pcts.length) legend.append(key('is-band', `drain ${BAND[0]}–${BAND[1]} %`));
  if (days.some(d => d.sprays.length)) legend.append(key('is-spray', 'spray'));
  if (days.some(d => d.cases.length)) legend.append(key('is-case', 'case'));

  // the same days in words, for who cannot hover or wants the figures
  const used = days.filter(d => dayLines(d).length).reverse();
  const list = el('details', 'by-days');
  list.append(el('summary', null, 'Day by day'));
  list.addEventListener('toggle', () => {
    if (!list.open || list.childElementCount > 1) return;
    list.append(table([{ key: 'day', label: 'Day', fmt: shortDate }, { key: 'kg', label: 'kg', align: 'right', fmt: v => (v ? fmtNum(v, 1) : '—') }, { key: 'waste', label: 'Rejects kg', align: 'right', fmt: v => (v ? fmtNum(v, 1) : '—') },
      { key: 'drain', label: 'Drain', fmt: v => v.map(r => [r.pct == null ? null : `${fmtNum(r.pct)} %`, `EC ${r.inlet_ec ?? '—'} / ${r.drain_ec ?? '—'}`].filter(Boolean).join(' · ')).join(', ') || '—' },
      { key: 'sprays', label: 'Sprays, cases', fmt: (v, d) => [...v.map(s => s.product), ...d.cases.map(c => c.title)].join(', ') || '—' }], used));
  });
  box.append(legend, stage, list);
  let seen = 0;
  new ResizeObserver(() => { const w = scroll.clientWidth; if (w && w !== seen) { seen = w; draw(); } }).observe(scroll);
  draw();
  return box;
}
