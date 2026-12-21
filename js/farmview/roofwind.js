// Farm view › Roof windows (owner, 21 Dec 2026: "integrate all this logic in clear visual setting page with clear wind rose,
// with his limits identified … override for time with priority 1, so auto always active … a small graph will show the wind
// force of last 30 minutes"). Plan: docs/plan-roof-windows-wind-page-2026-12-21.md, P1–P4. Mockup: the artifact named there.
//   Overview (everyone who reads the farm): the rose (zones, each slope's storm limits, the 2-min wind, its last 30 minutes),
//   the 30-minute graph, a tile per roof window with why it is where it is, tomorrow by hour, today's counts.
//   Override (the farm's Admin and Farm manager): a timed override of some windows, priority 1 (storm protection still wins).
//   Settings (the same people): the ridge band's half-width (one handle), the three storm limits, the time to release, the
//   minimum wind, the side hold, the cap steps; before Save the replay of the last 24 h and tomorrow through the simulator
//   (windsim/, a copy of farmnet-windows-setting/sim) and every write listed; sent one window first, read back, then the rest.
// Reads only through askNow (never a kept copy shown as fresh); the logic is in roofwindmath.js (no imports, node-tested).
import { el, drawer, toast, confirmDrawer, fmtNum, fmtTime } from '../ui.js';
import { askNow as ask, sourcesOf, nowLocal, fnTime, soft, num, NO_SENSOR, mayChange } from '../farmnet/shell.js';
import { runCommand } from '../registry.js';
import { readFarm } from '../weather.js';
import { stormRule, NORTH_FACE, angDist, pointOf } from './windmath.js';
import { deviceOf, typeByName, val } from './params.js';
import * as M from './roofwindmath.js';

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, cls) => { const n = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([k, x]) => x != null && n.setAttribute(k, String(x))); if (cls) n.setAttribute('class', cls); return n; };
const st = (text, attrs, cls) => Object.assign(sv('text', attrs, cls), { textContent: text });
const d1 = x => (x === null || x === undefined ? '—' : fmtNum(Math.round(x * 10) / 10, 1));
const LIVE_EVERY = 5000, FULL_EVERY = 30000, HIST_EVERY = 60000, TODAY_EVERY = 5 * 60000, FC_EVERY = 30 * 60000;
const COL = { N: '#5aa9ff', S: '#f5a524', R: '#a693ff' };

let openNow = null;
export function openRoofWind(fv, getState) {
  openNow?.close();
  const unit = fv.farm, face = Number(fv.site?.ridge?.northFace ?? NORTH_FACE);
  const S = { vents: [], zones: [], src: null, meas: {}, design: null, rules: new Map(), live: null, hist: null, today: null, fc: null, errors: {}, may: null, at: {}, exact: {} };
  let closed = false, editing = false, ed = null, replayOut = null, busy = false;
  const timers = [];
  const d = drawer('Roof windows · Wind', `${unit.name || ''} · storm logic, live`, { onClose: () => { closed = true; timers.forEach(clearInterval); if (openNow?.close === d.close) openNow = null; } });
  openNow = { close: d.close };
  d.box.classList.add('rw-drawer');
  const stamp = el('span', 'hint', 'Reading FarmNet…');
  d.footer.append(stamp, el('div', 'spacer'), el('span', 'hint', 'Live every 5 s · settings every 30 s'));
  d.body.append(el('div', 'hint', 'Reading FarmNet…'));

  // ── reading ────────────────────────────────────────────────────────────────
  const plan = () => getState?.()?.plan || null;
  async function readVents() {
    const zones = (await ask(unit, 'zones')) || [];
    const vents = [];
    await Promise.all(zones.map(async z => {
      const status = await ask(unit, 'climate_status', { id: z.id });
      const t = typeByName(status, /vent window/i);
      if (!t) return;
      const got = await ask(unit, 'climate_params', { ghId: z.id, typeId: t.typeId });
      (t.devList || []).forEach(dv => {
        const m = deviceOf(got?.funList, dv.name);
        vents.push({ name: dv.name, devId: Number(dv.id), ghId: Number(z.id), typeId: Number(t.typeId), zone: z.name, m });
      });
    }));
    // the side of each window: the plan's (odd south, even north on FB1, as FarmNet's order), else by its number
    const sides = new Map();
    (plan()?.bays || []).forEach(b => (b.vents || []).forEach(v => sides.set(v.name, { side: v.side, label: v.label || v.name, bay: b.n })));
    vents.forEach(v => { const s = sides.get(v.name); v.side = s?.side || (Number(/(\d+)$/.exec(v.name)?.[1]) % 2 ? 'S' : 'N'); v.label = s?.label || v.name; v.bay = s?.bay ?? null; });
    vents.sort((a, b) => a.zone.localeCompare(b.zone) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    return vents;
  }
  async function readRules(vents) {
    const out = new Map();
    await Promise.all(vents.map(async v => {
      const p = v.m.storm?.get('Storm Wind Speed');
      if (!p || p.DEN !== true) { out.set(v.name, null); return; }
      const r = await soft(ask(unit, 'climate_diy_get', { deviceId: v.devId, funId: Number(v.m.storm.fun.id), SR: Number(p.SR) }));
      out.set(v.name, r.v ? stormRule(r.v) : null);
    }));
    return out;
  }
  async function readDesign(meas) {
    const roles = ['ridge', 'south', 'north', 'stepsExp', 'stepsRidge', 'stepsShel'], ms = {};
    await Promise.all(roles.map(async k => { const id = M.measureNo(meas[k]?.id); if (id) { const r = await soft(ask(unit, 'custom_measure', { id })); if (r.v) ms[k] = r.v; } }));
    return { ...M.designOf(ms), ids: Object.fromEntries(roles.map(k => [k, M.measureNo(meas[k]?.id)])) };
  }
  // the sources of the live read: the station, the two averages, the design's statuses, each window's position and condition
  function liveIds() {
    const s = S.src || [], P = plan(), ids = new Map();
    const speed = (P?.weather || []).find(r => r[0] === 'Wind')?.[1], dir = P?.windDir;
    if (speed) ids.set('speed', speed.id ?? speed);
    if (dir) ids.set('dir', dir.id ?? dir);
    Object.entries(S.meas).forEach(([k, x]) => ids.set(k, x.id));
    S.vents.forEach(v => {
      const f = lab => s.find(x => x.group === 'climate' && x.path[1] === v.name && x.path[2] === 'Status' && x.label === lab);
      const pos = f('Calculated Position'), act = f('Activation Condition');
      if (pos) ids.set('pos:' + v.name, pos.id);
      if (act) ids.set('act:' + v.name, act.id);
    });
    return ids;
  }
  async function readLive() {
    const ids = liveIds(), list = [...new Set(ids.values())].filter(x => typeof x === 'string');
    if (!list.length) return null;
    const r = await ask(unit, 'source_real', { srcId: list.join(',') });
    const by = new Map((Array.isArray(r) ? r : []).map(x => [x.id, x.value]));
    const v = k => { const n = num(by.get(ids.get(k))); return n === null || NO_SENSOR(n) ? null : n; };
    return { at: Date.now(), v, ids };
  }
  async function readHistory(minutes, keys) {
    const ids = liveIds(), pairs = keys.map(k => [k, ids.get(k)]).filter(([, id]) => typeof id === 'string');
    if (!pairs.length) return null;
    const h = await ask(unit, 'source_history', { srcId: pairs.map(p => p[1]).join(','), startTime: nowLocal(minutes), endTime: nowLocal(0) });
    const order = (h?.idList || []).map(x => x.id), rows = h?.dataList || [];
    const out = { t: rows.map(r => fnTime(r[0])), lab: rows.map(r => String(r[0] || '').slice(11, 16)) };
    pairs.forEach(([k, id]) => { const c = order.indexOf(id); out[k] = rows.map(r => (c < 0 ? null : val(r[c + 1]))); });
    return out;
  }
  async function readForecast() {
    const row = await readFarm(unit.id);
    if (!row?.lat || !row?.lng) return { none: 'The farm has no place set (Farm setup): no forecast.' };
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${row.lat}&longitude=${row.lng}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=ms&timezone=${encodeURIComponent(row.timezone || 'auto')}&forecast_days=2`;
    const j = await (await fetch(u)).json();
    const h = j?.hourly || {}, today = String(h.time?.[0] || '').slice(0, 10);
    const hours = (h.time || []).map((t, i) => ({ t, h: Number(String(t).slice(11, 13)), day: String(t).slice(0, 10) === today ? 0 : 1, speed: num(h.wind_speed_10m?.[i]), dir: num(h.wind_direction_10m?.[i]), gust: num(h.wind_gusts_10m?.[i]) }));
    return { hours, at: Date.now() };
  }

  const LIVE_KEYS = ['speed', 'dir', 'speed2', 'angle2', 'south', 'north', 'ridge', 'ridgeOnlyS', 'ridgeOnlyN'];
  async function full(first) {
    const [vs, may] = await Promise.all([soft(readVents()), first ? soft(mayChange(unit)) : Promise.resolve(null)]);
    if (may) S.may = may.v || { may: false, actions: {} };
    S.errors.vents = vs.e || null;
    if (vs.v) S.vents = vs.v;
    if (first || !S.src) {
      const src = await soft(sourcesOf(unit));
      S.errors.src = src.e || null; S.src = src.v || [];
      S.meas = M.findMeasures(S.src);
      S.design = await readDesign(S.meas);
    }
    if (first || !S.rules.size) S.rules = await readRules(S.vents);
    S.at.full = Date.now();
  }
  async function live() { const r = await soft(readLive()); S.errors.live = r.e || null; if (r.v) S.live = r.v; }
  async function hist() { const r = await soft(readHistory(30, ['speed', 'dir', 'speed2', 'angle2', 'south', 'north', 'ridgeOnlyS', 'ridgeOnlyN'])); S.errors.hist = r.e || null; if (r.v) S.hist = r.v; }
  async function today() {
    const keys = S.vents.flatMap(v => ['pos:' + v.name, 'act:' + v.name]);
    const mins = Math.max(10, Math.round((Date.now() - new Date(nowLocal(0).slice(0, 10) + 'T00:00:00').getTime()) / 60000));
    const r = await soft(readHistory(mins, keys)); S.errors.today = r.e || null; if (r.v) S.today = r.v;
  }
  async function fc() { const r = await soft(readForecast()); S.errors.fc = r.e || null; if (r.v) S.fc = r.v; }

  const run = async (fnc, also = true) => { if (closed) return; try { await fnc(); } catch { /* each read keeps its own error */ } if (!closed && also) draw(); };
  (async () => {
    await full(true); await live(); draw();
    await Promise.all([hist(), fc()]); draw();
    await today(); draw();
  })();
  timers.push(setInterval(() => !document.hidden && !busy && run(live), LIVE_EVERY));
  timers.push(setInterval(() => !document.hidden && !busy && run(() => full(false)), FULL_EVERY));
  timers.push(setInterval(() => !document.hidden && !busy && run(hist), HIST_EVERY));
  timers.push(setInterval(() => !document.hidden && !busy && run(today), TODAY_EVERY));
  timers.push(setInterval(() => !document.hidden && run(fc), FC_EVERY));

  // ── what the page shows, from what was read ────────────────────────────────
  function now() {
    const L = S.live, v = k => (L ? L.v(k) : null), w = S.design?.w ?? 30, minWind = S.design?.minWind ?? 4;
    const a2 = v('angle2'), sp2 = v('speed2'), dir = v('dir'), sp = v('speed');
    // the bearing of the 2-min wind: FarmNet's folded angle put back on the side the raw vane shows (east or west of the face)
    const bearing = a2 === null ? dir : dir === null ? (face + a2) % 360 : (angDist(dir, (face + a2) % 360) <= angDist(dir, (face - a2 + 360) % 360) ? (face + a2) % 360 : (face - a2 + 360) % 360);
    const zone = M.zoneOf(a2, w);
    const fromStatus = sl => { const side = v(sl === 'S' ? 'south' : 'north'), ro = v(sl === 'S' ? 'ridgeOnlyS' : 'ridgeOnlyN'); return side === null || ro === null ? null : M.sectorOf(sl, { side: side > 50, ridge: ro > 50 }); };
    const sec = sl => fromStatus(sl) || M.sectorFromWind(sl, zone, sp2, minWind);
    return { a2, sp2, dir, sp, bearing, zone, w, minWind, sector: { S: sec('S'), N: sec('N') }, known: { S: fromStatus('S'), N: fromStatus('N') } };
  }
  function windowsNow(n) {
    return S.vents.map(v => {
      const m = v.m, lim = M.limitsOf(S.rules.get(v.name) || null), L = S.live;
      const pos = L ? L.v('pos:' + v.name) : null, act = L ? L.v('act:' + v.name) : null;
      const storm = (m.storm?.n('Active') ?? 0) > 0 || act === 4;
      // Active, as device.js and wind.js read it: FarmNet leaves Enable ticked when the Timer runs out (seen on S2_Win2, 21 Dec 2026
      // 22:58), so Enable alone would show an override that ended long ago; Enable counts only while its Timer still runs
      const over = (m.override?.n('Active') ?? ((m.override?.n('Enable') ?? 0) > 0 && (m.override?.n('Timer') ?? 0) > 0 ? 1 : 0)) > 0;
      const sector = n.sector[v.side];
      const cal = m.storm?.n('Storm Wind Speed') ?? null;
      const limNow = cal ?? (lim.logic === 'new' || lim.logic === 'old' ? M.limitIn(lim, sector) : null);
      // the controller's own limit settles a limit FarmNet shows rounded (−8.5 reads −9), for the rest of this page's life
      const c = n.known[v.side] ? M.confirmBy(lim, n.known[v.side], cal) : null;
      if (c) (S.exact[v.name] ||= {})[c.key] = c.value;
      const ex = S.exact[v.name] || {};
      ['wind', 'ridge', 'calm'].forEach(k => { if (ex[k] !== undefined && lim[k] !== undefined) { lim[k] = ex[k]; lim.sure = { ...lim.sure, [k]: true }; } });
      return { ...v, lim, pos, act, storm, over, sector, limNow, cap: m.vent?.n('Max Position') ?? null,
        release: m.storm?.n('Release Delay') ?? null, timer: m.storm?.n(/release delay timer/i) ?? null,
        overPos: m.override?.n('Position') ?? null, overLeft: m.override?.n('Timer') ?? null };   // seconds, counting down in FarmNet
    });
  }

  // ── drawing ────────────────────────────────────────────────────────────────
  function draw() {
    if (closed) return;
    const keep = d.body.scrollTop, n = now(), wins = windowsNow(n);
    const nodes = [];
    Object.entries(S.errors).forEach(([k, e]) => { if (e && k !== 'fc') nodes.push(el('div', 'note bad', `FarmNet (${k}): ${e}`)); });
    if (S.design?.problems?.length) nodes.push(el('div', 'note warn', `The zone measures on FarmNet: ${S.design.problems.join('; ')}.`));
    if (!Object.keys(S.meas).some(k => ['ridge', 'south', 'north'].includes(k))) nodes.push(el('div', 'note warn', 'FarmNet has no zone measures of the new logic ("Trial wind along ridge…"): the page shows the windows, nothing of the zones.'));
    nodes.push(topBar(wins));
    const grid = el('div', 'rw-grid');
    const left = el('div', 'rw-col rw-main'), right = el('div', 'rw-col rw-side');
    left.append(roseCard(n, wins), graphCard(n, wins));
    right.append(overrideCard(wins), forecastCard(n), todayCard(wins));
    grid.append(left, right);
    nodes.push(grid, tilesCard(n, wins));
    if (editing) nodes.push(editCard(n, wins));
    d.body.replaceChildren(...nodes);
    d.body.scrollTop = keep;
    stamp.textContent = S.live ? `Read ${fmtTime(new Date(S.live.at))}` : 'Not read yet';
  }

  function topBar(wins) {
    const bar = el('div', 'rw-top');
    const ov = wins.filter(w => w.over);
    bar.append(el('span', 'rw-chip ' + (ov.length ? 'is-over' : 'is-auto'), ov.length ? `Override on ${ov.length} window${ov.length > 1 ? 's' : ''}` : 'Auto on every window'));
    const newOnes = wins.filter(w => w.lim.logic === 'new').length;
    bar.append(el('span', 'hint', `${wins.length} roof windows · ${newOnes} on the new zone logic · ${wins.length - newOnes} on the old`));
    bar.append(el('div', 'spacer'));
    if (S.may?.may) {
      const b = el('button', 'btn' + (editing ? '' : ' btn-primary'), editing ? 'Close the settings' : 'Edit settings…'); b.type = 'button';
      b.onclick = () => { editing = !editing; if (editing) ed = startEdit(wins); replayOut = null; draw(); if (editing) setTimeout(() => d.body.querySelector('.rw-edit')?.scrollIntoView({ behavior: 'smooth' }), 50); };
      bar.append(b);
    }
    return bar;
  }

  // the rose: zones as a ring, each slope's limit as an outline, the 2-min wind as a dot, its last 30 minutes as a trail
  const RK = 9;   // px a m/s
  const P = (b, r) => [220 + r * Math.sin(b * Math.PI / 180), 220 - r * Math.cos(b * Math.PI / 180)];
  const arc = (a1, a2, r1, r2) => {
    const span = ((a2 - a1) % 360 + 360) % 360, big = span > 180 ? 1 : 0, [x1, y1] = P(a1, r2), [x2, y2] = P(a2, r2);
    if (!r1) return `M220 220 L${x1.toFixed(1)} ${y1.toFixed(1)} A${r2} ${r2} 0 ${big} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
    const [x3, y3] = P(a2, r1), [x4, y4] = P(a1, r1);
    return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r2} ${r2} 0 ${big} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L${x3.toFixed(1)} ${y3.toFixed(1)} A${r1} ${r1} 0 ${big} 0 ${x4.toFixed(1)} ${y4.toFixed(1)} Z`;
  };
  function zonesOf(w) {
    const E = M.edges(w, face);
    return [{ z: 'N', a: E.wn, b: E.ne, t: 'North' }, { z: 'R', a: E.ne, b: E.es, t: 'Ridge' }, { z: 'S', a: E.es, b: E.sw, t: 'South' }, { z: 'R', a: E.sw, b: E.wn, t: 'Ridge' }];
  }
  function rose(w, lims, opts = {}) {
    const svg = sv('svg', { viewBox: '-20 -10 480 460', role: 'img', 'aria-label': opts.label || 'Wind rose' }, 'rw-rose');
    const Z = zonesOf(w);
    Z.forEach(z => { svg.append(sv('path', { d: arc(z.a, z.b, 166, 184), fill: COL[z.z], 'fill-opacity': 0.55 })); const mid = (z.a + (((z.b - z.a) % 360 + 360) % 360) / 2) % 360, [x, y] = P(mid, 175); svg.append(st(z.t, { x: x.toFixed(1), y: (y + 4).toFixed(1), 'text-anchor': 'middle' }, 'rw-zl')); });
    [5, 7.5, 10, 16].forEach(s => { svg.append(sv('circle', { cx: 220, cy: 220, r: s * RK, fill: 'none' }, 'rw-ring')); svg.append(st(String(s), { x: 223, y: (220 - s * RK - 3).toFixed(1) }, 'rw-rl')); });
    // each slope's limit by zone: south-slope windows orange, north-slope blue dashed
    if (lims) for (const [sl, cls] of [['S', 'rw-envS'], ['N', 'rw-envN']]) {
      const per = { [sl]: lims.wind, R: lims.ridge ?? lims.calm, [sl === 'S' ? 'N' : 'S']: lims.calm };
      Z.forEach(z => { const v = per[z.z]; if (Number.isFinite(v)) svg.append(sv('path', { d: arc(z.a, z.b, 0, Math.min(v, 18) * RK) }, cls)); });
    }
    // the ridge and the slopes, turned like the plan
    const g = sv('g', { transform: `rotate(${face - 360} 220 220)` });
    g.append(sv('rect', { x: 186, y: 202, width: 68, height: 36, rx: 3 }, 'rw-house'), sv('line', { x1: 186, y1: 220, x2: 254, y2: 220 }, 'rw-ridge'),
      st('N slope', { x: 220, y: 214, 'text-anchor': 'middle' }, 'rw-sl rw-slN'), st('S slope', { x: 220, y: 233, 'text-anchor': 'middle' }, 'rw-sl rw-slS'));
    svg.append(g);
    [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, b]) => { const [x, y] = P(b, 205); svg.append(st(t, { x: x.toFixed(1), y: (y + 4).toFixed(1), 'text-anchor': 'middle' }, 'rw-cp')); });
    return svg;
  }
  function roseCard(n, wins) {
    const card = el('section', 'rw-card rw-rosecard');
    const lims = (wins.find(x => x.lim.logic === 'new') || {}).lim || null;
    const svg = rose(n.w, lims, { label: `Wind rose: zones, storm limits, the wind ${d1(n.sp2)} m/s from ${Math.round(n.bearing ?? 0)}°` });
    // the last 30 minutes
    const H = S.hist;
    if (H?.speed2?.length) {
      const k0 = Math.max(0, H.speed2.length - 30);
      for (let k = k0; k < H.speed2.length - 1; k++) {
        const a = H.angle2?.[k], dr = H.dir?.[k], s = H.speed2[k];
        if (a === null || a === undefined || s === null) continue;
        const b = dr === null || dr === undefined ? (face + a) % 360 : (angDist(dr, (face + a) % 360) <= angDist(dr, (face - a + 360) % 360) ? (face + a) % 360 : (face - a + 360) % 360);
        const [x, y] = P(b, Math.min(s, 18) * RK);
        svg.append(sv('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 3, 'fill-opacity': (0.15 + 0.55 * (k - k0) / 30).toFixed(2) }, 'rw-trail'));
      }
    }
    if (n.bearing !== null && n.sp2 !== null) {
      const over = wins.some(w => w.limNow !== null && n.sp2 > w.limNow);
      const [x1, y1] = P(n.bearing, 190), [x2, y2] = P(n.bearing, Math.min(n.sp2, 18) * RK);
      svg.append(sv('line', { x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1) }, 'rw-arrow'),
        sv('circle', { cx: x2.toFixed(1), cy: y2.toFixed(1), r: 8 }, 'rw-dot' + (over ? ' is-over' : '')));
    }
    const facts = el('div', 'rw-facts');
    facts.append(el('div', 'hint', 'Wind now · 2-min averages, as the storm limits use them'));
    const big = el('div', 'rw-big'); big.append(el('b', null, d1(n.sp2)), el('span', null, ` m/s from ${n.bearing === null ? '—' : Math.round(n.bearing) + '° ' + pointOf(n.bearing)}`));
    facts.append(big);
    if (n.sp !== null) facts.append(el('div', 'hint', `Station now ${d1(n.sp)} m/s from ${n.dir === null ? '—' : Math.round(n.dir) + '°'}`));
    if (n.a2 !== null) {
      const E = M.edges(n.w, face), near = Object.entries(E).map(([k, b]) => [k, angDist(n.bearing ?? 0, b)]).sort((p, q) => p[1] - q[1])[0];
      facts.append(el('div', 'rw-zone', `${M.ZONE_NAME[n.zone] || '—'} · ${Math.round(n.a2)}° off the north face · ${Math.round(near[1])}° from the nearest edge`));
    }
    const sl = el('div', 'rw-slopes');
    for (const [k, word] of [['S', 'South slope windows'], ['N', 'North slope windows']]) {
      const one = wins.find(w => w.side === k && w.lim.logic === 'new') || wins.find(w => w.side === k);
      const b = el('div', 'rw-slope rw-slope' + k);
      b.append(el('div', 'hint', word), el('b', null, one?.limNow === null || one?.limNow === undefined ? '—' : `${d1(one.limNow)} m/s`), el('div', 'hint', M.SECTOR_WORDS[n.sector[k]] || ''));
      sl.append(b);
    }
    facts.append(sl, el('div', 'hint rw-legend', 'Orange: the limit of the south-slope windows in each zone; blue dashed: the north-slope ones. The dot is the 2-min wind; outside an outline that slope shuts. Grey dots: the last 30 minutes.'));
    const box = el('div', 'rw-rosebox'); box.append(svg, facts);
    card.append(box);
    return card;
  }

  function graphCard(n, wins) {
    const card = el('section', 'rw-card');
    card.append(el('h3', null, 'Last 30 minutes'));
    const H = S.hist;
    if (!H?.speed2?.length) { card.append(el('div', 'hint', S.errors.hist ? 'History not read.' : 'Reading the history…')); return card; }
    const k0 = Math.max(0, H.speed2.length - 31), ks = [...Array(H.speed2.length - k0).keys()].map(i => i + k0);
    const W = 600, X = i => 36 + (i * (W - 60)) / Math.max(1, ks.length - 1), Y = v => 196 - Math.min(v, 18) * 10.3;
    const svg = sv('svg', { viewBox: `0 0 ${W} 214`, role: 'img', 'aria-label': 'Wind and each slope\'s storm limit, last 30 minutes' }, 'rw-graph');
    const lims = (wins.find(x => x.lim.logic === 'new') || {}).lim;
    ks.forEach((k, i) => { const z = M.zoneOf(H.angle2?.[k] ?? null, n.w); if (z) svg.append(sv('rect', { x: (X(i) - (W - 60) / ks.length / 2).toFixed(1), y: 10, width: ((W - 60) / ks.length + 0.5).toFixed(1), height: 186, fill: COL[z], 'fill-opacity': 0.12 })); });
    [5, 7.5, 10, 16].forEach(v => svg.append(sv('line', { x1: 36, x2: W - 24, y1: Y(v), y2: Y(v) }, 'rw-gl'), st(String(v), { x: 30, y: Y(v) + 3, 'text-anchor': 'end' }, 'rw-rl')));
    const line = (vals, cls) => { const pts = ks.map((k, i) => (vals[k] === null || vals[k] === undefined ? null : `${X(i).toFixed(1)},${Y(vals[k]).toFixed(1)}`)).filter(Boolean); if (pts.length > 1) svg.append(sv('polyline', { points: pts.join(' ') }, cls)); };
    if (lims && (lims.logic === 'new' || lims.logic === 'old')) {
      const limAt = (sl, k) => { const side = H[sl === 'S' ? 'south' : 'north']?.[k], ro = H[sl === 'S' ? 'ridgeOnlyS' : 'ridgeOnlyN']?.[k];
        const sec = side === null || side === undefined ? M.sectorFromWind(sl, M.zoneOf(H.angle2?.[k] ?? null, n.w), H.speed2[k], n.minWind) : side > 50 ? 'exposed' : ro > 50 ? 'ridge' : 'sheltered';
        return M.limitIn(lims, sec); };
      line(ks.map(k => limAt('S', k)).reduce((o, v, i) => (o[ks[i]] = v, o), []), 'rw-limS');
      line(ks.map(k => limAt('N', k)).reduce((o, v, i) => (o[ks[i]] = v, o), []), 'rw-limN');
    }
    if (H.speed) line(H.speed, 'rw-raw');
    line(H.speed2, 'rw-spd');
    svg.append(st(H.lab[k0] || '', { x: 36, y: 210 }, 'rw-rl'), st(H.lab[H.lab.length - 1] || '', { x: W - 24, y: 210, 'text-anchor': 'end' }, 'rw-rl'));
    const box = el('div', 'rw-scroll'); box.append(svg);
    card.append(box, el('div', 'hint', 'White: the 2-min wind (grey: the station each minute). Orange dashed: the south-slope limit; blue: the north-slope limit. Background: the wind\'s zone.'));
    return card;
  }

  function tilesCard(n, wins) {
    const card = el('section', 'rw-card');
    card.append(el('h3', null, 'The windows'));
    const grid = el('div', 'rw-tiles');
    wins.forEach(w => {
      const t = el('div', 'rw-tile');
      const head = el('div', 'rw-thead'); head.append(el('b', null, w.label === w.name ? w.name : `${w.label} · ${w.name}`), el('span', 'rw-tag rw-tag' + w.side, `${w.side === 'S' ? 'South' : 'North'} · ${w.lim.logic === 'new' ? 'new logic' : w.lim.logic === 'old' ? 'old logic' : 'rule not known here'}`));
      const bar = el('div', 'rw-bar'), fill = el('div', 'rw-fill rw-fill' + w.side); fill.style.width = `${Math.max(0, Math.min(100, w.pos ?? 0))}%`;
      const capm = el('div', 'rw-cap'); capm.style.left = `${Math.max(0, Math.min(100, w.cap ?? 100))}%`; bar.append(fill, capm);
      const line = el('div', 'rw-tline'); line.append(el('span', null, `${w.pos === null ? '—' : Math.round(w.pos)} % open · cap ${w.cap === null ? '—' : Math.round(w.cap)} %`), el('span', null, `limit ${d1(w.limNow)} m/s`));
      const r = M.reasonOf({ pos: w.pos, cap: w.cap, lim: w.limNow, sector: w.sector, storm: w.storm, timer: w.timer, release: w.release, over: w.over, overPos: w.overPos, overLeft: w.overLeft, logic: w.lim.logic, speed: n.sp2 });
      t.append(head, bar, line, el('div', 'rw-why rw-' + r.kind, r.text));
      grid.append(t);
    });
    card.append(grid);
    return card;
  }

  function forecastCard(n) {
    const card = el('section', 'rw-card');
    card.append(el('h3', null, 'Tomorrow · by hour'));
    if (S.errors.fc) { card.append(el('div', 'hint', 'Forecast not read: ' + S.errors.fc)); return card; }
    if (S.fc?.none) { card.append(el('div', 'hint', S.fc.none)); return card; }
    const hrs = (S.fc?.hours || []).filter(h => h.day === 1);
    if (!hrs.length) { card.append(el('div', 'hint', 'Reading the forecast…')); return card; }
    const g = el('div', 'rw-fc');
    hrs.forEach(h => {
      const z = h.dir === null ? null : M.zoneOfBearing(h.dir, n.w, face);
      const c = el('div', 'rw-fch'); c.title = `${String(h.h).padStart(2, '0')}:00 · ${d1(h.speed)} m/s from ${h.dir ?? '—'}°, gusts ${d1(h.gust)} · ${M.ZONE_NAME[z] || ''}`;
      const col = el('div', 'rw-fcbar'), b = el('div', 'rw-fcv'); b.style.height = `${Math.max(3, Math.min(48, (h.speed ?? 0) * 5))}px`; b.style.background = z ? COL[z] : '#666'; col.append(b);
      c.append(col, el('div', 'rw-fct', String(h.h).padStart(2, '0')), el('div', 'rw-fct', d1(h.speed)));
      g.append(c);
    });
    card.append(g, el('div', 'hint', 'Open-Meteo, model wind at 10 m: the station read 0.9–2× it on 20–21 Dec. Colour: the zone it would fall in. Hover an hour for gusts.'));
    return card;
  }

  function todayCard(wins) {
    const card = el('section', 'rw-card');
    card.append(el('h3', null, 'Today, per window'));
    if (!S.today) { card.append(el('div', 'hint', S.errors.today ? 'Today\'s history not read.' : 'Reading today…')); return card; }
    const tb = el('table', 'rw-table'), hd = el('tr');
    ['Window', 'Open (min)', 'Storm shuts', 'Short cycles'].forEach(h => hd.append(el('th', null, h)));
    tb.append(hd);
    wins.forEach(w => {
      const c = M.countsOf(S.today['pos:' + w.name] || [], S.today['act:' + w.name] || []);
      const tr = el('tr');
      [w.label === w.name ? w.name : w.label, c.open, c.shuts, c.short].forEach((x, i) => tr.append(el('td', i ? 'num' : null, String(x))));
      tb.append(tr);
    });
    card.append(tb, el('div', 'hint', 'From FarmNet\'s calculated positions, one a minute since midnight. A short cycle: shut again by the storm less than 5 minutes after it reopened.'));
    return card;
  }

  // ── override ───────────────────────────────────────────────────────────────
  const ov = { scope: 'all', mode: 'close', value: 30, minutes: 60 };
  function overrideCard(wins) {
    const card = el('section', 'rw-card');
    card.append(el('h3', null, 'Override'));
    const on = wins.filter(w => w.over);
    if (on.length) {
      const n2 = el('div', 'note warn', `${on.map(w => w.name).join(', ')}: override on${on[0].overLeft ? ` · ${M.mmss(on[0].overLeft)} left` : ''}. Storm protection still wins (priority 1).`);
      card.append(n2);
    }
    if (!S.may?.may) { card.append(el('div', 'hint', 'Auto is always on. An override is set by the farm\'s Admin or Farm manager.')); return card; }
    if (!S.may.actions?.vent_override_set) { card.append(el('div', 'hint', 'Override from here needs the farmnet function with vent_override_set (not live yet).')); return card; }
    const sel = (label, opts, key, cast = String) => {
      const s = el('select'); opts.forEach(([v, t]) => { const o = el('option', null, t); o.value = v; if (String(ov[key]) === String(v)) o.selected = true; s.append(o); });
      s.onchange = () => { ov[key] = cast(s.value); };
      const l = el('label', 'rw-field'); l.append(el('span', null, label), s); return l;
    };
    const bays = [...new Set(wins.map(w => w.bay).filter(x => x !== null))].sort((a, b) => a - b);
    card.append(sel('Windows', [['all', `All ${wins.length}`], ['S', 'South slope'], ['N', 'North slope'], ...bays.map(b => ['bay' + b, `Bay ${b}`]), ...wins.map(w => ['w:' + w.name, w.name])], 'scope'),
      sel('Action', [['close', 'Close'], ['hold', 'Hold at…']], 'mode'));
    const pct = el('input'); pct.type = 'number'; pct.min = 0; pct.max = 100; pct.value = ov.value; pct.oninput = () => { ov.value = Number(pct.value); };
    const pl = el('label', 'rw-field'); pl.append(el('span', null, 'Hold at (%)'), pct);
    card.append(pl, sel('For', [[30, '30 min'], [60, '1 h'], [120, '2 h'], [240, '4 h']], 'minutes', Number));
    card.append(el('div', 'hint', 'Priority 1: the storm limit still shuts a window held open. FarmNet ends it by itself at the time; Auto takes back over.'));
    const go = el('button', 'btn btn-primary', 'Start override'); go.type = 'button';
    go.onclick = () => startOverride(wins);
    card.append(go);
    if (on.length) { const stop = el('button', 'btn', 'End every override now'); stop.type = 'button'; stop.onclick = () => endOverride(on); card.append(stop); }
    return card;
  }
  const inScope = (w, s) => s === 'all' || s === w.side || s === 'bay' + w.bay || s === 'w:' + w.name;
  async function sequence(title, steps, firstAsk) {
    busy = true;
    const done = [];
    try {
      for (let i = 0; i < steps.length; i++) {
        const s = steps[i];
        if (i === 1 && firstAsk && !(await confirmDrawer(title, `${done[0]} — sent and read back. Go on with the other ${steps.length - 1}?`, 'Go on'))) { toast(`Stopped after ${done.length}: ${done.join(', ')}`, 'warn'); return { done, ok: false }; }
        let r;
        try { r = await runCommand(s.cmd, s.args, { ctx: { farm: unit } }); } catch (e) { toast(`${s.label}: ${e.message || e}. Sent before it: ${done.join(', ') || 'nothing'}.`, 'bad'); return { done, ok: false }; }
        // sent, but FarmNet does not read back as asked: stop, and never call it confirmed
        if (r?.warning) { toast(`${s.label}: sent, but ${r.warning}. Stopped here; check it on FarmNet.`, 'bad'); return { done, ok: false, warned: s.label }; }
        done.push(s.label);
      }
      toast(`${title}: ${done.length} sent and read back`, 'good');
      return { done, ok: true };
    } finally { busy = false; S.rules = new Map(); await run(() => full(false)); await run(live); }
  }
  async function startOverride(wins) {
    const list = wins.filter(w => inScope(w, ov.scope));
    if (!list.length) return;
    if (ov.mode === 'hold' && !(ov.value >= 0 && ov.value <= 100)) { toast('Hold at: 0 to 100 %', 'bad'); return; }
    const what = ov.mode === 'close' ? 'closed' : `held at ${ov.value} %`;
    if (!(await confirmDrawer('Override these windows on FarmNet?', `${list.map(w => w.name).join(', ')}: ${what} for ${ov.minutes} min, priority 1 (the storm limit still shuts them). FarmNet ends it by itself.`, 'Start override', ov.mode === 'hold'))) return;
    await sequence('Override', list.map(w => ({ label: w.name, cmd: 'vent_override_set', args: { ghId: w.ghId, typeId: w.typeId, devId: w.devId, changes: { mode: ov.mode, ...(ov.mode === 'hold' ? { value: ov.value } : {}), minutes: ov.minutes } } })), list.length > 1);
  }
  async function endOverride(on) {
    if (!(await confirmDrawer('End the override now?', `${on.map(w => w.name).join(', ')} go back to Auto.`, 'End it'))) return;
    await sequence('End override', on.map(w => ({ label: w.name, cmd: 'vent_override_set', args: { ghId: w.ghId, typeId: w.typeId, devId: w.devId, changes: { mode: 'off' } } })), false);
  }

  // ── settings ───────────────────────────────────────────────────────────────
  function liveSettings(wins) {
    const nw = wins.filter(w => w.lim.logic === 'new'), one = nw[0];
    const D = S.design || {};
    // a storm limit FarmNet shows rounded and the controller has not settled is not known: null, with what it may be (about)
    const lim = k => (nw.length && nw.every(w => w.lim.sure?.[k] && w.lim[k] === one.lim[k]) ? one.lim[k] : null);
    const about = Object.fromEntries(['wind', 'ridge', 'calm'].map(k => [k, one && Number.isFinite(one.lim[k]) ? `${one.lim[k] - 0.5}–${one.lim[k] + 0.5}` : null]));
    return { w: D.w ?? null, minWind: D.minWind ?? null, hold: D.hold ?? null, steps: { exposed: D.steps?.exposed ?? null, ridge: D.steps?.ridge ?? null, sheltered: D.steps?.sheltered ?? null },
      wind: lim('wind'), ridge: lim('ridge'), calm: lim('calm'), about, read: { wind: one?.lim.wind ?? null, ridge: one?.lim.ridge ?? null, calm: one?.lim.calm ?? null }, release: one?.release ?? null,
      differ: nw.filter(w => w.lim.wind !== one.lim.wind || w.lim.ridge !== one.lim.ridge || w.lim.calm !== one.lim.calm || w.release !== one.release).map(w => w.name) };
  }
  function startEdit(wins) { const L = liveSettings(wins); const e = JSON.parse(JSON.stringify(L)); delete e.about; delete e.read; delete e.differ; return e; }
  function editCard(n, wins) {
    const card = el('section', 'rw-card rw-edit');
    const L = liveSettings(wins), nw = wins.filter(w => w.lim.logic === 'new');
    card.append(el('h3', null, 'Settings'));
    if (!nw.length) { card.append(el('div', 'note warn', 'No window runs the new zone logic yet: nothing here would act. The rollout of a window is made on FarmNet (plan, P5).')); }
    if (L.differ.length) card.append(el('div', 'note warn', `${L.differ.join(', ')} hold other limits or release than ${nw[0].name}: Save sets them all to the values below.`));
    const cols = el('div', 'rw-editgrid');
    // the rose with one handle: the N/E edge; the others follow
    const roseBox = el('div', 'rw-col');
    const svg = rose(ed.w, ed, { label: `Ridge band ±${ed.w}°` });
    const E = M.edges(ed.w, face), handle = sv('circle', { r: 13, tabindex: 0, role: 'slider', 'aria-label': 'Ridge band half-width', 'aria-valuemin': M.BOUNDS.w[0], 'aria-valuemax': M.BOUNDS.w[1], 'aria-valuenow': ed.w }, 'rw-handle');
    const place = () => { const [x, y] = P(M.edges(ed.w, face).ne, 175); handle.setAttribute('cx', x.toFixed(1)); handle.setAttribute('cy', y.toFixed(1)); };
    [E.es, E.sw, E.wn].forEach(b => { const [x, y] = P(b, 175); svg.append(sv('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 5 }, 'rw-follow')); });
    const [ax1, ay1] = P(face, 200), [ax2, ay2] = P(face + 180, 200);
    svg.append(sv('line', { x1: ax1.toFixed(1), y1: ay1.toFixed(1), x2: ax2.toFixed(1), y2: ay2.toFixed(1) }, 'rw-axis'));
    place(); svg.append(handle);
    const setW = x => { const v = Math.round(Math.min(M.BOUNDS.w[1], Math.max(M.BOUNDS.w[0], x)) * 2) / 2; if (v !== ed.w) { ed.w = v; replayOut = null; draw(); d.body.querySelector('.rw-handle')?.focus(); } };
    let drag = false;
    handle.addEventListener('pointerdown', e => { drag = true; handle.setPointerCapture(e.pointerId); e.preventDefault(); });
    handle.addEventListener('pointerup', () => { drag = false; });
    handle.addEventListener('pointermove', e => {
      if (!drag) return;
      const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 480 - 20 - 220, y = (e.clientY - r.top) / r.height * 460 - 10 - 220;
      const b = (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360;
      ed.w = Math.round(Math.min(M.BOUNDS.w[1], Math.max(M.BOUNDS.w[0], 90 - angDist(b, face))) * 2) / 2; place();
    });
    handle.addEventListener('lostpointercapture', () => { drag = false; replayOut = null; draw(); });
    handle.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); setW(ed.w + 0.5); } if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); setW(ed.w - 0.5); } });
    roseBox.append(svg, el('div', 'hint', `One setting: the ridge band ±${ed.w}° (live ${L.w ?? '—'}°). Drag the white handle or use the arrow keys; the other three edges follow — north and south change together, east and west stay mirror images (what FarmNet can hold: the angle off the north face, 0–180°).`));
    cols.append(roseBox);
    const fields = el('div', 'rw-col');
    const numIn = (label, key, step, unit, hint, sub = null) => {
      const i = el('input'); i.type = 'number'; i.step = step; i.value = sub !== null ? ed.steps[key]?.[sub] ?? '' : ed[key] ?? '';
      if (sub === null && L.about?.[key] && L[key] === null) { i.placeholder = L.about[key]; i.title = `FarmNet shows it rounded: ${L.about[key]} m/s. Leave it empty to keep it; type it to send the three limits.`; }
      i.onchange = () => { const v = i.value === '' ? null : Number(i.value); if (sub !== null) { ed.steps[key] = [...(ed.steps[key] || [null, null])]; ed.steps[key][sub] = v; } else ed[key] = v; replayOut = null; draw(); };
      const l = el('label', 'rw-field'); l.append(el('span', null, label), i, el('span', 'hint', unit)); if (hint) l.title = hint; return l;
    };
    fields.append(el('h4', null, 'Storm limits (2-min wind)'),
      numIn('Wind on its slope', 'wind', 1, 'm/s', 'Exposed: the wind blows onto this slope, outside the ridge band'),
      numIn('Along the ridge', 'ridge', 1, 'm/s', 'Both slopes, inside the ridge band'),
      numIn('Other slope', 'calm', 1, 'm/s', 'Sheltered: the wind blows onto the other slope'),
      numIn('Ridge band ±', 'w', 0.5, '°'),
      el('h4', null, 'Timing'),
      numIn('Time to release', 'release', 30, 's', 'The 2-min wind must stay under the limit this long before the window reopens'),
      numIn('Minimum wind for a zone', 'minWind', 0.5, 'm/s', 'Under it no zone is taken: every window keeps the sheltered limit'),
      numIn('Side hold', 'hold', 30, 's', 'The slope stays exposed this long after the wind turned away'),
      el('h4', null, 'Opening cap before the storm (100 → 75 → 50 %)'));
    [['exposed', 'Wind on its slope'], ['ridge', 'Along the ridge'], ['sheltered', 'Other slope']].forEach(([k, t]) => {
      const r = el('div', 'rw-steprow'); r.append(el('span', null, t), numIn('75 % above', k, 0.25, 'm/s', null, 0), numIn('50 % above', k, 0.25, 'm/s', null, 1)); fields.append(r);
    });
    cols.append(fields);
    const check = el('div', 'rw-col');
    const diff = M.settingsDiff(L, ed), ck = M.settingsChecks(ed, L);
    check.append(el('h4', null, `FarmNet writes (${diff.rows.length ? diff.rows.filter(r => !r.sub).length : 0})`));
    if (!diff.rows.length) check.append(el('div', 'hint', 'No change from what FarmNet holds.'));
    else {
      const tb = el('table', 'rw-table');
      diff.rows.forEach(r => { const tr = el('tr', r.sub ? 'rw-sub' : null); tr.append(el('td', null, r.what + (r.perWindow ? ` ×${nw.length}` : '')), el('td', 'num', `${r.from ?? '—'} → ${r.to ?? '—'} ${r.unit || ''}`)); tb.append(tr); });
      check.append(tb);
      if (diff.storm || diff.release) check.append(el('div', 'hint', `Per window: ${nw.map(w => w.name).join(', ')}.`));
    }
    ck.bad.forEach(t => check.append(el('div', 'note bad', t)));
    ck.warn.forEach(t => check.append(el('div', 'note warn', t)));
    check.append(el('h4', null, 'Replay before Save'));
    if (replayOut?.running) check.append(el('div', 'hint', 'Running the simulator…'));
    else if (replayOut?.error) check.append(el('div', 'note bad', replayOut.error));
    else if (replayOut?.rows) {
      const tb = el('table', 'rw-table'), hd = el('tr'); ['', 'Live', 'Edited'].forEach(h => hd.append(el('th', null, h))); tb.append(hd);
      replayOut.rows.forEach(r => { const tr = el('tr'), better = r.b === r.a ? '' : (r.better === 'less') === (r.b < r.a) ? ' is-better' : ' is-worse';
        tr.append(el('td', null, r.what), el('td', 'num', `${r.a ?? '—'}${r.unit || ''}`), el('td', 'num' + better, `${r.b ?? '—'}${r.unit || ''}`)); tb.append(tr); });
      check.append(el('div', 'hint', replayOut.note), tb);
      if (replayOut.broken.length) replayOut.broken.forEach(b => check.append(el('div', 'note bad', 'Rule broken: ' + b)));
      else check.append(el('div', 'note good', 'No hard rule broken in the replay.'));
    } else check.append(el('div', 'hint', 'The last 24 h of the station and tomorrow\'s forecast through the simulator, live settings against these.'));
    const rp = el('button', 'btn', replayOut?.rows ? 'Run the replay again' : 'Run the replay'); rp.type = 'button'; rp.disabled = !!ck.bad.length || replayOut?.running;
    rp.onclick = () => doReplay(L);
    const sendB = el('button', 'btn btn-primary', 'Save to FarmNet…'); sendB.type = 'button';
    const need = [diff.storm && 'vent_storm_set', diff.release && 'climate_set', diff.zone && 'wind_zone_set'].filter(Boolean), missing = need.filter(a => !S.may?.actions?.[a]);
    sendB.disabled = !diff.rows.length || !!ck.bad.length || !replayOut?.rows || replayOut.broken.length > 0 || missing.length > 0 || (diff.storm || diff.release) && !nw.length;
    sendB.title = missing.length ? `Not available yet on the farmnet function: ${missing.join(', ')}` : !replayOut?.rows ? 'Run the replay first' : '';
    sendB.onclick = () => save(L, diff, ck, nw);
    const back = el('button', 'btn btn-ghost', 'Back to the live values'); back.type = 'button'; back.onclick = () => { ed = startEdit(wins); replayOut = null; draw(); };
    const btns = el('div', 'rw-btns'); btns.append(rp, sendB, back);
    check.append(btns);
    if (missing.length) check.append(el('div', 'hint', `Save needs ${missing.join(', ')} on the farmnet function: not live yet.`));
    cols.append(check);
    card.append(cols);
    return card;
  }

  async function doReplay(L) {
    replayOut = { running: true }; draw();
    try {
      const [sim1, sim2, rows] = await Promise.all([import('./windsim/presets.js'), import('./windsim/evaluate.js'), readHistory(24 * 60, ['speed', 'dir'])]);
      if (!rows?.speed?.length) throw new Error('the station\'s last 24 h could not be read');
      const sim = { fb1Bay1: sim1.fb1Bay1, LIVE: sim1.LIVE, evaluate: sim2.evaluate, broken: sim2.broken };
      const traces = [{ name: 'last 24 h', tr: M.traceOf(rows.speed.map((s, i) => ({ speed: s, dir: rows.dir?.[i] ?? null }))) }];
      const fh = (S.fc?.hours || []).filter(h => h.day === 1);
      if (fh.length) traces.push({ name: 'tomorrow (forecast ×1.3)', tr: M.traceOf(M.forecastRows(fh)) });
      await new Promise(r => setTimeout(r, 0));
      const out = M.replay(sim, { ...L, steps: { ...L.steps } }, ed, traces);
      replayOut = { ...out, note: `${traces.map(t => t.name).join(' + ')} · ${out.hours ?? '—'} h simulated · bay 1's two windows (south, north). The station has one value a minute: gusts within a minute are made up.` };
    } catch (e) { replayOut = { error: `Replay: ${e.message || e}` }; }
    draw();
  }

  async function save(L, diff, ck, nw) {
    const lines = diff.rows.filter(r => !r.sub).map(r => `${r.what}: ${r.from ?? '—'} → ${r.to} ${r.unit || ''}`);
    const say = `${lines.join('\n')}\n\nWindows: ${nw.map(w => w.name).join(', ')}.${ck.warn.length ? '\n\n' + ck.warn.join('\n') : ''}\n\nOne window first; read back; then you are asked before the rest.`;
    if (!(await confirmDrawer('Send these settings to FarmNet?', say, 'Send', ck.warn.length > 0))) return;
    const steps = [];
    // per window: its storm limits (all three, so the −8.5 is never taken from a rounded read), then its release delay
    nw.forEach(w => {
      if (diff.storm) steps.push({ label: `${w.name} storm limits`, cmd: 'vent_storm_set', args: { ghId: w.ghId, typeId: w.typeId, devId: w.devId, changes: { wind: ed.wind, ridge: ed.ridge, calm: ed.calm } } });
      if (diff.release) steps.push({ label: `${w.name} release`, cmd: 'climate_set', args: { ghId: w.ghId, typeId: w.typeId, changes: [{ funId: 4, devId: w.devId, param: 'Release Delay', value: ed.release }] } });
    });
    if (diff.zone) steps.push({ label: 'zone measures', cmd: 'wind_zone_set', args: { ids: Object.fromEntries(Object.entries(S.design.ids).filter(([, x]) => x)), changes: diff.zone } });
    // the first window's own steps alone first, then the question
    const firstN = Math.max(1, steps.filter(s => s.label.startsWith(nw[0]?.name + ' ')).length);
    const head = steps.slice(0, firstN), rest = steps.slice(firstN);
    const first = await sequence('Settings', head, false);
    if (!first.ok || !rest.length) { finishEdit(); return; }
    if (!(await confirmDrawer('Settings', `${first.done.join(', ')} — sent and read back. Go on with ${rest.map(s => s.label).join(', ')}?`, 'Go on'))) { toast(`Stopped after ${first.done.join(', ')}`, 'warn'); finishEdit(); return; }
    await sequence('Settings', rest, false);
    finishEdit();
  }
  function finishEdit() { S.design = null; S.src = null; editing = false; ed = null; replayOut = null; run(() => full(false)); }
}
