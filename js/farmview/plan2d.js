// Farm view › the plan in 2D (8 Dec 2026): FarmBox1 to scale, front wall at the bottom, the service area on the left.
// One SVG for what is drawn (walls, bays, pillars, spots, cameras and their view) and one layer of HTML cards on
// top of it for what is read (the crop of each bay, its scouting, each tank's level; the climate is in the strip above). Everything that
// is read opens its page: a bay's crop → Grow › Crop planner on that zone, its scouting → Scouting on that zone, a
// value → FarmNet, a camera → FarmNet › Cameras. Each piece carries data-layer="…" so the page's Layers menu hides it.
import { el, farmToday, shortDay, toast, fmtNum } from '../ui.js';
import { cachedRpc, select } from '../api.js';
import { spotName } from '../site/fb1.js';
import { robotLayer } from './robotlayer.js';

const NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}, cls) => {
  const n = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => v != null && n.setAttribute(k, String(v)));
  if (cls) n.setAttribute('class', cls);
  return n;
};
const title = (n, text) => { const t = document.createElementNS(NS, 'title'); t.textContent = text; n.append(t); return n; };
const fmt = (n, dp = 0) => fmtNum(n, dp);

// the scouting of one zone in a few words: open cases, trap pressure this week against the threshold
export function scoutOf(pest, zoneId) {
  const pz = (pest?.pressure_zones || []).find(x => x.zone_id === zoneId), th = pest?.threshold || null;
  if (!pz) return null;
  const tone = (th && pz.now != null && pz.now >= th.over) || pz.cases > 1 ? 'bad' : (th && pz.now != null && pz.now >= th.watch) || pz.cases ? 'warn' : 'ok';
  const cases = pz.cases ? `${pz.cases} case${pz.cases > 1 ? 's' : ''}` : 'no case';
  return { tone, cases, traps: pz.now == null ? 'no trap read this week' : `${fmt(pz.now, 1)} insects/trap/day`, text: cases + (pz.now == null ? '' : ` · ${fmt(pz.now, 1)} insects/day`) };
}

export function drawPlan(slot, fv) {
  const { site, X, Y, M, width, planHeight } = fv;
  const wrap = el('div', 'fv-plan2d');
  const svg = svgEl('svg', { width, height: planHeight, viewBox: `0 0 ${width} ${planHeight}`, role: 'img', 'aria-label': `${site.name} from above` }, 'fv-svg');
  const over = el('div', 'fv-over');
  wrap.append(svg, over);
  slot.append(wrap);
  const rect = (s0, d0, s1, d1, cls, attrs = {}) => svgEl('rect', { x: X(s0), y: Y(d1), width: M(s1 - s0), height: M(d1 - d0), ...attrs }, cls);
  // an HTML card over the plan, its top-left at plan metres (s, d)
  const place = (node, s, d, w) => { node.style.left = X(s) + 'px'; node.style.top = Y(d) + 'px'; if (w) node.style.width = w + 'px'; over.append(node); return node; };
  // the grid comes from the site file (FarmBox1: bays 52 m, a 3 m corridor, a pillar every 2 m; FarmLab: 32, 4, 4)
  const G = site.grid, BAY_L = G.bayL, CORRIDOR = G.corridor, PILLAR = G.pillar;
  const S0 = Math.min(...site.bays.map(b => b.s0)), S1 = Math.max(...site.bays.map(b => b.s1));
  const lines = [...new Set(site.bays.flatMap(b => [b.s0, b.s1]))];
  const nameOf = b => b.label || `Bay ${b.n}`;
  const go = (node, address, layer) => { node.dataset.go = address; if (layer) node.dataset.layer = layer; node.addEventListener('click', e => { e.stopPropagation(); fv.go(node.dataset.go); }); return node; };

  // ── the buildings: the service area, the bays, the front corridor, the pillars
  const g = svgEl('g', {}, 'fv-base');
  site.service.forEach(a => {
    g.append(title(rect(a.s0, a.d0, a.s1, a.d1, 'fv-service'), a.name));
    g.append(Object.assign(svgEl('text', { x: X((a.s0 + a.s1) / 2), y: Y(a.d1) - 8, 'text-anchor': 'middle' }, 'fv-label'), { textContent: a.name }));
  });
  // a FarmNet tank is filled to its level, a line at the level, its reading written inside: the reservoirs (RO-Rainwater)
  // and the tanks along the Bay 1 wall (owner, 9 Dec 2026). find(state) gives its FarmNet tank.
  const tankDrawn = [];
  const drawTank = (into, key, s, d, rm, label, small, find, extra) => {
    const cid = `fv-clip-${key}`, cx = X(s), cy = Y(d), r = M(rm);
    const clip = svgEl('clipPath', { id: cid }); clip.append(svgEl('circle', { cx, cy, r }));
    const water = svgEl('rect', { x: cx - r, y: cy + r, width: 2 * r, height: 0, 'clip-path': `url(#${cid})` }, 'fv-water');
    const level = svgEl('line', { x1: cx - r, x2: cx + r, y1: cy + r, y2: cy + r, 'clip-path': `url(#${cid})` }, 'fv-level');
    const txt = (dy, cls, text) => Object.assign(svgEl('text', { x: cx, y: cy + dy, 'text-anchor': 'middle' }, cls), { textContent: text });
    const one = svgEl('g', {}, 'fv-res' + (small ? ' is-small' : ''));
    const big = txt(r * (small ? 0.2 : 0.14), 'fv-res-val', '—'), sub = txt(r * (small ? 0.62 : 0.46), 'fv-res-sub', '');
    one.append(clip, water, level, txt(-r * (small ? 0.36 : 0.4), 'fv-thing-label', label), big, sub);
    go(one, '#/farmnet/irrigation', 'sensors');
    into.append(one);
    tankDrawn.push({ label, water, level, big, sub, one, cy, r, find, extra });
  };
  site.things.forEach((t, i) => {
    const n = t.r ? svgEl('circle', { cx: X(t.s), cy: Y(t.d), r: M(t.r) }, 'fv-thing fv-' + t.kind) : rect(t.s0, t.d0, t.s1, t.d1, 'fv-thing fv-' + t.kind);
    g.append(title(n, t.name));
    if (t.tank && t.r) {
      drawTank(g, 't' + i, t.s, t.d, t.r, t.name, false, state => state.tanks.find(x => t.tank.test(x.name)),
        () => ({ note: ', one FarmNet tank for both reservoirs' }));
      return;
    }
    if (t.kind !== 'db') g.append(Object.assign(svgEl('text', { x: t.r ? X(t.s) : X((t.s0 + t.s1) / 2), y: t.r ? Y(t.d) + 5 : Y((t.d0 + t.d1) / 2) + 5, 'text-anchor': 'middle' }, 'fv-thing-label'), { textContent: t.name }));
  });
  const bayRects = new Map();
  site.bays.forEach(b => {
    const r = rect(b.s0, b.d0, b.s1, b.d1, 'fv-bay');
    r.dataset.bay = b.n;
    bayRects.set(b.n, r);
    g.append(title(r, `${nameOf(b)} · ${b.kind}`));
    // a zone in two (FarmLab's Zone 4: 4-1 and 4-2), a dashed line across it
    if (b.split) {
      g.append(svgEl('line', { x1: X(b.s0), x2: X(b.s1), y1: Y(b.split.d), y2: Y(b.split.d) }, 'fv-split'));
      b.split.names.forEach((nm, i) => g.append(Object.assign(svgEl('text', { x: X(b.s1) - 8, y: Y(i ? b.split.d : CORRIDOR) - 8, 'text-anchor': 'end' }, 'fv-axis'), { textContent: nm })));
    }
  });
  // the front corridor (3 m inside the front wall, owner 8 Dec 2026), across all the bays
  g.append(title(rect(S0, 0, S1, CORRIDOR, 'fv-corridor'), `Corridor, ${CORRIDOR} m`));
  g.append(Object.assign(svgEl('text', { x: X((S0 + S1) / 2), y: Y(CORRIDOR / 2) + 5, 'text-anchor': 'middle' }, 'fv-corridor-label'), { textContent: `corridor · ${CORRIDOR} m` }));
  // the pillars: on every bay boundary, every PILLAR m
  const pil = svgEl('g', {}, 'fv-pillars');
  for (const s of lines) for (let d = 0; d <= BAY_L + 0.01; d += PILLAR) {
    const p = M(0.25);
    pil.append(svgEl('rect', { x: X(s) - p / 2, y: Y(d) - p / 2, width: p, height: p }));
  }
  g.append(pil);
  // pillar numbers up the left wall of the first bay, every 5th, and the bay names at the back
  for (let p = 0; p * PILLAR <= BAY_L; p += 5) g.append(Object.assign(svgEl('text', { x: X(S0) - 6, y: Y(p * PILLAR) + 4, 'text-anchor': 'end' }, 'fv-axis'), { textContent: 'P' + p }));
  site.bays.forEach(b => g.append(Object.assign(svgEl('text', { x: X((b.s0 + b.s1) / 2), y: Y(BAY_L) - 8, 'text-anchor': 'middle' }, 'fv-bay-name'), { textContent: `${nameOf(b)} · ${b.kind}` })));
  // a scale bar, 10 m, in the board's front-left corner
  const sb = svgEl('g', {}, 'fv-scalebar');
  const f0 = site.frame.s0 + 1;
  sb.append(svgEl('rect', { x: X(f0), y: Y(-0.9), width: M(10), height: 4 }), Object.assign(svgEl('text', { x: X(f0), y: Y(-0.9) + 18 }), { textContent: '10 m' }));
  g.append(sb);
  // north, as read off the site drawing (site.north, owner 9 Dec 2026): an arrow beside the scale bar
  if (site.north != null) {
    const a = site.north * Math.PI / 180, cx = X(f0 + 14.6), cy = Y(-0.7), L = 16, ux = Math.cos(a), uy = Math.sin(a);
    const tip = [cx + ux * L, cy + uy * L], tail = [cx - ux * L, cy - uy * L];
    const head = [[tip[0], tip[1]], [tip[0] - ux * 9 - uy * 5, tip[1] - uy * 9 + ux * 5], [tip[0] - ux * 9 + uy * 5, tip[1] - uy * 9 - ux * 5]];
    const na = svgEl('g', {}, 'fv-north');
    na.append(svgEl('line', { x1: tail[0], y1: tail[1], x2: tip[0], y2: tip[1] }),
      svgEl('polygon', { points: head.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ') }),
      Object.assign(svgEl('text', { x: tip[0] + 6, y: tip[1] + 5 }), { textContent: 'N' }));
    g.append(title(na, 'North, read off the site drawing (not surveyed): south is the plan\'s left'));
  }
  svg.append(g);

  // ── what the robot drew, under the spots (robotlayer.js)
  const ink = svgEl('filter', { id: 'fv-robot-ink', x: 0, y: 0, width: 1, height: 1 }), rob = svgEl('g', {}, 'fv-robot');
  ink.append(svgEl('feFlood', { result: 'c' }, 'fv-robot-flood'), svgEl('feComposite', { in: 'c', in2: 'SourceGraphic', operator: 'in' }));
  rob.dataset.layer = 'robot';
  svg.append(ink, rob);
  const offRobot = robotLayer(rob, fv, svgEl);

  // ── the spots: a light dot per row and pole, named as the tables are: 5C12 = bay 5, row C, 12th pole (owner, 28 Dec 2026)
  const sg = svgEl('g', {}, 'fv-spots');
  sg.dataset.layer = 'spots';
  const r = Math.max(1.6, M(0.11));
  (site.spots ? site.spots() : []).forEach(p => {
    const c = svgEl('circle', { cx: X(p.s), cy: Y(p.d), r });
    c.dataset.spot = spotName(p);
    title(c, `${spotName(p)} · Bay ${p.bay}, row ${p.row}, pole ${p.pillar} (${p.d} m from the front wall)`);
    sg.append(c);
  });
  sg.addEventListener('click', e => {
    const name = e.target?.dataset?.spot;
    if (!name) return;
    e.stopPropagation();
    sg.querySelector('.is-picked')?.classList.remove('is-picked');
    e.target.classList.add('is-picked');
    navigator.clipboard?.writeText(name).catch(() => {});
    toast(`Spot ${name} — copied`);
  });
  svg.append(sg);
  // the rows' letters along the front
  const rg = svgEl('g', {}, 'fv-axis-rows');
  rg.dataset.layer = 'spots';
  site.bays.forEach(b => { for (let i = 0; i < (b.rows || 0); i++) rg.append(Object.assign(svgEl('text', { x: X(b.s0 + (i + 0.5) * (b.s1 - b.s0) / b.rows), y: Y(0) + 16, 'text-anchor': 'middle' }, 'fv-axis'), { textContent: String.fromCharCode(65 + i) })); });
  svg.append(rg);

  // ── the cameras; what one sees is drawn only while it is pointed at or picked, here or by its card (owner, 1 Jan 2027)
  const cg = svgEl('g', {}, 'fv-cameras');
  cg.dataset.layer = 'cameras';
  const unpick = () => cg.querySelectorAll('.is-picked').forEach(g => g.classList.remove('is-picked'));
  svg.addEventListener('click', unpick);
  (site.cameras || []).forEach(c => {
    const a = c.aim * Math.PI / 180, half = c.hfov / 2 * Math.PI / 180;
    const pt = ang => [X(c.s + Math.sin(ang) * c.range), Y(c.d + Math.cos(ang) * c.range)];
    const steps = 18, pts = [[X(c.s), Y(c.d)]];
    for (let i = 0; i <= steps; i++) pts.push(pt(a - half + (2 * half * i) / steps));
    const wedge = svgEl('polygon', { points: pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ') }, 'fv-fov fv-fov-' + c.kind);
    const dot = svgEl('circle', { cx: X(c.s), cy: Y(c.d), r: 11 }, 'fv-cam fv-cam-' + c.kind);
    const label = Object.assign(svgEl('text', { x: X(c.s), y: Y(c.d) + 4, 'text-anchor': 'middle' }, 'fv-cam-id'), { textContent: c.id });
    // a click keeps the area until the next click; the camera itself opens from its card under the plan, and pointing at
    // that card lights the area too (camstrip.js, data-cam; owner, 10 Dec 2026)
    const one = svgEl('g', {}, 'fv-cam-g');
    one.dataset.cam = c.id;
    dot.setAttribute('tabindex', '0'); dot.setAttribute('role', 'button'); dot.setAttribute('aria-label', `Camera ${c.id}: show what it sees`);
    const pick = e => { e.stopPropagation(); const on = !one.classList.contains('is-picked'); unpick(); one.classList.toggle('is-picked', on); };
    dot.addEventListener('click', pick);
    dot.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(e); } });
    one.append(wedge, dot, label);
    cg.append(one);
  });
  svg.append(cg);

  // ── the cards over the plan: one per bay (crop, scouting), one per piece of equipment. A bay's temperature and its
  // vents left the plan for the climate strip above it (owner, 9 Dec 2026)
  const bayCards = new Map();
  site.bays.forEach(b => {
    const card = el('div', 'fv-bay-card');
    const crop = go(el('div', 'fv-bc-crop'), '#/grow/planner/' + b.zone, 'crops');
    crop.append(go(el('div', 'fv-bc-head', nameOf(b)), '#/bay/' + b.zone),   // the bay's name: its own page (28 Dec 2026)
      el('div', 'fv-bc-main', '…'), el('div', 'fv-bc-sub', ''));
    const scout = go(el('div', 'fv-bc-scout'), '#/ipm/scouting/' + b.zone, 'scouting');
    card.append(crop, scout);
    place(card, b.s0 + 0.5, BAY_L - 1.6, M(b.s1 - b.s0 - 1));
    bayCards.set(b.n, { card, crop, scout });
  });
  // the equipment: drawn where it stands, and read in a column of cards in FB Tech 1 (the open bay), a dashed line from
  // each card to its piece — the tanks stand too close together along the Bay 1 wall for a card beside each
  const equip = new Map();
  const eg = svgEl('g', {}, 'fv-equipment');
  eg.dataset.layer = 'sensors';
  const col = site.service[0] || { s0: 0, s1: 1, d1: 0 }, cardW = col.s1 - col.s0 - 1.0, rowH = 3.9;   // no equipment: unused
  let row = 0;
  const tankOf = (q, state) => state.tanks.find(x => q.match.test(x.name) || (q.tankType != null && x.type === q.tankType));
  // the recipe the day tank holds (data.js: the mixing program that fills the Day Tank names it — "NFT and E&B" on
  // 9 Dec 2026), which the NFT and EBB programs draw from the Day Tank
  const dayRecipe = (q, state) => {
    const r = state.dayRecipe, one = n => n == null ? '—' : fmtNum(n, Math.max(1, (String(n).split('.')[1] || '').length));
    return { line: !r ? 'no recipe' : `EC ${one(r.ec)} mS/cm · pH ${one(r.ph)}`,
      note: r ? ` · recipe ${r.name}: EC ${r.ec ?? '—'} mS/cm, pH ${r.ph ?? '—'}` : ' · no Day Tank recipe in FarmNet' };
  };
  site.equipment.forEach(q => {
    eg.append(title(q.r ? svgEl('circle', { cx: X(q.s), cy: Y(q.d), r: M(q.r) }, 'fv-eq-shape is-' + q.kind)
      : rect(q.s - q.w / 2, q.d - q.h / 2, q.s + q.w / 2, q.d + q.h / 2, 'fv-eq-shape is-' + q.kind), q.name));
    if (q.kind === 'tank') {                       // the reading inside the tank, no card (owner, 9 Dec 2026)
      drawTank(eg, q.id, q.s, q.d, q.r, q.short || q.name, true, state => tankOf(q, state), q.recipeOf ? state => dayRecipe(q, state) : null);
      return;
    }
    const top = col.d1 - 1.0 - (row++) * rowH;
    eg.append(svgEl('path', { d: `M ${X(col.s0 + 0.5 + cardW)} ${Y(top - rowH / 2 + 0.3)} L ${X(q.s - (q.r || q.w / 2))} ${Y(q.d)}` }, 'fv-eq-lead'));
    const node = el('div', 'fv-eq fv-eq-' + q.kind);
    node.append(el('div', 'fv-eq-name', q.name), el('div', 'fv-eq-val', '—'), el('div', 'fv-eq-sub', ''));
    go(node, '#/farmnet/irrigation', 'sensors');
    place(node, col.s0 + 0.5, top, M(cardW)).style.height = M(rowH - 0.6) + 'px';
    equip.set(q.id, node);
  });
  svg.insertBefore(eg, cg);

  // ── what FarmNet says, each minute
  const off = fv.onFn(state => {
    const plan = state.plan;
    // the tanks: water to the level, the level line, the reading (the reservoirs share one FarmNet tank, RO-Rainwater)
    tankDrawn.forEach(({ label, water, level, big, sub, one, cy, r, find, extra }) => {
      const k = find(state), more = extra ? extra(state) : null;
      const f = k?.frac != null ? Math.max(0, Math.min(1, k.frac)) : 0, y = cy + r - 2 * r * f;
      water.setAttribute('y', String(y)); water.setAttribute('height', String(2 * r * f));
      level.setAttribute('y1', String(y)); level.setAttribute('y2', String(y));
      level.style.display = k?.frac != null ? '' : 'none';
      big.textContent = !k ? '—' : k.frac != null ? `${Math.round(k.frac * 100)} %` : k.level != null ? `${k.level} cm` : '—';
      sub.textContent = more?.line ?? (!k ? (state.errors.centres ? 'FarmNet not read' : 'not in FarmNet') : [k.vol != null ? `${k.vol} ${k.volUnit}` : '', k.inlet ? 'filling' : ''].filter(Boolean).join(' · '));
      one.classList.toggle('is-low', !!k && k.frac != null && k.frac < 0.2);
      one.querySelector(':scope > title')?.remove();
      title(one, (k ? `${label} · ${k.name}: ${k.level ?? '—'} cm of a full mark at ${k.full} cm`
        + (k.vol != null ? ` · ${k.vol} ${k.volUnit}` : '') + (k.inlet ? ' · filling' : '') : `${label}: not in FarmNet`) + (more?.note || ''));
    });
    // equipment by the names typed in FarmNet
    site.equipment.forEach(q => {
      if (!equip.has(q.id)) return;
      const node = equip.get(q.id), val = node.querySelector('.fv-eq-val'), sub = node.querySelector('.fv-eq-sub');
      if (q.kind === 'disinfection') {
        const d = state.disi[0];
        val.textContent = !d ? '—' : `UV ${d.uv}`;
        sub.textContent = !d ? 'not in FarmNet' : [d.run ? 'running' : 'idle', d.ec?.v != null ? `EC ${d.ec.v} mS/cm` : '', d.ph?.v != null ? `pH ${d.ph.v}` : ''].filter(Boolean).join(' · ');
        node.classList.toggle('is-on', !!d?.run);
        if (d) node.querySelector('.fv-eq-name').textContent = d.name;
      } else if (q.kind === 'mixer') {
        const m = state.mixers.find(x => /fismart/i.test(x.name)) || state.mixers[0];
        val.textContent = !m ? '—' : `EC ${fmt(m.ec?.v, 2)} · pH ${fmt(m.ph?.v, 1)}`;
        sub.textContent = !m ? 'not in FarmNet' : (m.run ? 'mixing' : 'idle') + (m.ecT?.v != null ? ` · target ${m.ecT.v} / ${m.phT?.v ?? '—'}` : '');
        node.classList.toggle('is-on', !!m?.run);
      }
    });
  });

  // ── the crop plan and the scouting, every 5 minutes
  const readFarm = async () => {
    const today = farmToday();
    const [zones, systems, map, pest] = await Promise.all([
      select('zone', `select=id,code,name&farm_id=eq.${fv.farm.id}`).catch(() => []),
      select('growing_system', `select=id,code,zone_id&farm_id=eq.${fv.farm.id}&status=eq.active&order=code`).catch(() => []),
      cachedRpc('crop_map', { p_farm: fv.farm.id }).catch(() => null),
      cachedRpc('pest_overview', { p_farm: fv.farm.id }).catch(() => null),
    ]);
    if (!fv.live()) return;
    const zoneOfSys = new Map(systems.map(s => [s.id, s.zone_id]));
    site.bays.forEach(b => {
      const z = zones.find(x => x.code === b.zone);
      const c = bayCards.get(b.n);
      // the planner has no zone filter: it scrolls to a system (growing_system.code), so the bay links to its first one
      const first = z && systems.find(s => s.zone_id === z.id);
      if (first) c.crop.dataset.go = '#/grow/planner/' + first.code;
      const head = c.crop.querySelector('.fv-bc-head'), main = c.crop.querySelector('.fv-bc-main'), sub = c.crop.querySelector('.fv-bc-sub');
      if (z) head.dataset.go = '#/bay/' + z.id;
      head.textContent = `${nameOf(b)} · ${z?.name?.split('·').slice(1).join('·').trim() || b.kind}`;
      // what stands in the bay now: active batches, by crop, and the next harvest
      let total = 0, used = 0, next = null;
      const crops = new Map();
      (map?.systems || []).filter(s => z && zoneOfSys.get(s.id) === z.id).forEach(s => (s.positions || []).forEach(p => {
        total++;
        const now = (p.batches || []).filter(x => x.status === 'active' || (x.status === 'validated' && x.transplant_date && x.transplant_date <= today && (!x.harvest_end || x.harvest_end >= today)));
        if (now.length) used++;
        now.forEach(x => {
          crops.set(x.crop, (crops.get(x.crop) || 0) + 1);
          if (x.harvest_start && x.harvest_start >= today && (!next || x.harvest_start < next)) next = x.harvest_start;
        });
      }));
      const top = [...crops.entries()].sort((a, b2) => b2[1] - a[1]);
      main.textContent = !map ? '?' : top.length ? top.slice(0, 2).map(x => x[0]).join(', ') + (top.length > 2 ? ` +${top.length - 2}` : '') : 'empty';
      sub.textContent = !map ? 'crop plan not read' : [total ? `${used}/${total} places` : '', next ? `harvest ${shortDay(next)}` : ''].filter(Boolean).join(' · ');
      // the scouting of the zone: open cases, trap pressure this week against the threshold, last trap read
      const pz = z && scoutOf(pest, z.id);
      c.scout.textContent = '';
      const tone = pz ? pz.tone : '';
      c.scout.className = 'fv-bc-scout ' + tone;
      if (!pest) c.scout.append(el('span', null, 'scouting not read'));
      else if (!pz) c.scout.append(el('span', null, 'no traps'));
      else {
        c.scout.append(el('span', 'fv-pill', pz.cases), el('span', null, pz.traps));
      }
      // the bay's frame says the worst of it
      bayRects.get(b.n).classList.toggle('is-bad', tone === 'bad');
      bayRects.get(b.n).classList.toggle('is-warn', tone === 'warn');
    });
  };
  readFarm().catch(err => console.warn('Farm view plan', err));
  const offTick = fv.onTick(n => { if (n % 5 === 0) readFarm().catch(() => {}); });

  return { dispose() { off(); offTick(); offRobot(); } };
}
