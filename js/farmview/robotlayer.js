// Farm view › 2D › the layer "Robot map" (owner, 1 Jan 2027: the robot's map over the plan, with the farm's table names): what the robot
// drew, recoloured and laid to scale, the tables it walks between by their own names, the walks of its last day, and where it says it
// is. A click on a table opens that place on the robot's page in Scouting. Read only; nothing is read while the layer is off.
import { rpc, cachedRpc } from '../api.js';
import { farmTime, fmtDate, pref } from '../ui.js';
import { onPlan } from '../robotmap/onplan.js';
import { mapPicture, FLOOR_KEY } from '../robotmap/clean.js';

const OLD = 15 * 60e3, AGAIN = 5;           // minutes between two reads: the picture comes with each

export function robotLayer(g, fv, svgEl) {
  const { site, X, Y, K } = fv;
  if (!site.robotMaps) return () => {};
  let data = null, place = null, reading = false, readAt = 0;
  const title = (n, text) => { const t = svgEl('title'); t.textContent = text; n.append(t); return n; };
  const on = (x, y) => { const [s, d] = place.at(x, y); return [X(s), Y(d)]; };

  function paint() {
    const m = data?.map;
    place = m ? onPlan(m.code) : null;
    if (!place || place.site !== site) { g.replaceChildren(); return; }
    const pic = svgEl('image', { width: m.width, height: m.height, transform: `matrix(${place.matrix(m, K, site.frame.s0, site.frame.d1).join(' ')})`, filter: 'url(#fv-robot-ink)' });
    mapPicture(m, pref.get(FLOOR_KEY) === '1').then(p => pic.setAttribute('href', p));
    const tables = svgEl('g', {}, 'fv-robot-tables');
    for (const t of place.tables) {
      const one = svgEl('g'); one.dataset.table = t.name;
      one.append(svgEl('rect', { x: X(t.s0), y: Y(t.d1), width: X(t.s1) - X(t.s0), height: Y(t.d0) - Y(t.d1), rx: 4 }),
        Object.assign(svgEl('text', { x: X(t.s), y: Y((t.d0 + t.d1) / 2) + 5, 'text-anchor': 'middle' }), { textContent: t.name }));
      tables.append(title(one, `${t.name}, number ${t.number} on the robot`));
    }
    const walks = svgEl('g', {}, 'fv-robot-walks');
    for (const w of data.walks || []) if (w.path?.length > 1) walks.append(title(svgEl('polyline', { points: w.path.map(p => on(p[1], p[2]).map(n => n.toFixed(1)).join(',')).join(' ') }), `Walk of ${fmtDate(w.day, { weekday: 'short' })}, ${farmTime(w.started_at)}`));
    g.replaceChildren(pic, tables, walks);
    const n = data.now;
    if (n && n.x != null && n.y != null && (!n.map || n.map === m.code)) {
      const [x, y] = on(n.x, n.y), who = (data.robots || []).find(r => r.id === data.robot)?.name || 'The robot', r = svgEl('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` }, 'fv-robot-now' + (Date.now() - Date.parse(n.at) > OLD ? ' is-old' : ''));
      r.append(svgEl('circle', { r: 13 }));
      if (n.yaw != null) { const [a, b] = on(n.x + Math.cos(n.yaw), n.y + Math.sin(n.yaw)); r.append(svgEl('path', { d: 'M7 0L-5 5.5V-5.5Z', transform: `rotate(${(Math.atan2(b - y, a - x) * 180 / Math.PI).toFixed(1)})` })); }
      g.append(title(r, `${who}, ${n.doing || n.state || 'here'}, ${fmtDate(n.at, { weekday: 'short' })} ${farmTime(n.at)}`));
    }
  }
  g.addEventListener('click', e => {
    const name = e.target.closest?.('[data-table]')?.dataset.table;
    if (!place || !name) return;
    const p = g.ownerSVGElement.getScreenCTM(); if (!p) return;
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(p.inverse()), at = place.besideTable(data.map.aisles, name, q.x / K + site.frame.s0, site.frame.d1 - q.y / K);
    e.stopPropagation();
    fv.go('#/ipm/robot' + (at ? `/${encodeURIComponent(at.aisle.name)}/${at.along}` : ''));
  });

  const off = () => !!g.closest('.fv-off-robot');
  async function read() {
    if (reading || off()) return;
    reading = true;
    const q = { p_farm: fv.farm.id, p_from: null, p_to: null, p_robot: null, p_map: null };
    try {
      if (!data) { const old = await cachedRpc('robot_map_view', q).catch(() => null); if (old && fv.live()) { data = old; paint(); } }
      const d = await rpc('robot_map_view', q);
      if (fv.live()) { data = d; readAt = Date.now(); paint(); }
    } catch (err) { console.warn('Farm view robot map', err); } finally { reading = false; }
  }
  requestAnimationFrame(read);
  const offTick = fv.onTick(n => { if (n % AGAIN === 0 || !data) read(); });
  const turned = () => { paint(); if (Date.now() - readAt > 60e3) read(); };      // the layer switched on: read now, not at the next minute
  window.addEventListener('fbc:fv-layers', turned);
  return () => { offTick(); window.removeEventListener('fbc:fv-layers', turned); };
}
