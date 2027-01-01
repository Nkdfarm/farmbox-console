// The robot's map laid on the farm's plan, and its places said with the farm's own names (owner, 1 Jan 2027: "the right names are
// the Naked Heart ones"). The robot calls an aisle by the two tables it lies between, 1 to 22 (8A9); the farm calls a table by bay,
// row and pole (3A02). No page and no request, so that a script can check it (scripts/check-robot-map.mjs).
// A map is placed by its code in the site file (site/fb1.js, `robotMaps`): a turn and a shift, no stretching, for both are in metres.
// A map that is not there keeps the robot's own names and is not drawn on the plan.
import { SITES } from '../site/fb1.js';

const AISLE = /^(\d+)[A-Z](\d+)$/, TABLE = /^(\d+)([A-Z])(\d+)$/;
const LONG = 15;                            // a table, in metres

// the boxes of a site's tables by name, on the plan: { name, s, s0, s1, d0, d1, pole }
function boxOfTable(site, name) {
  const m = TABLE.exec(name || ''), b = m && site.bays.find(x => x.n === Number(m[1]));
  if (!b) return null;
  const w = (b.s1 - b.s0) / b.rows, s = b.s0 + w * (m[2].charCodeAt(0) - 64.5), d0 = Number(m[3]) * site.grid.pillar;
  return { name, pole: Number(m[3]), s, s0: s - w * 0.35, s1: s + w * 0.35, d0, d1: d0 + LONG };
}

export function onPlan(code, sites = SITES) {
  const site = Object.values(sites).find(x => x.robotMaps?.[code]);
  if (!site) return null;
  const fit = site.robotMaps[code], t = fit.turn * Math.PI / 180, c = Math.cos(t), k = Math.sin(t);
  const at = (x, y) => [y * c - x * k + fit.s, fit.d - x * c - y * k];                        // the robot's metres → the plan's
  const back = (s, d) => { const v = s - fit.s, u = fit.d - d; return [u * c - v * k, u * k + v * c]; };
  const tables = fit.tables.map((name, i) => ({ number: i + 1, ...boxOfTable(site, name) }));
  // the two tables of an aisle, from the left of the plan to its right
  const pair = a => { const m = a?.x0 != null && AISLE.exec(a.name || ''), two = m && [m[1], m[2]].map(n => tables[n - 1]); return two && two[0] && two[1] ? two.sort((p, q) => p.s - q.s) : null; };
  // the table on one side of an aisle, the side seen from its entrance looking in
  function tableOn(a, side) {
    const two = pair(a);
    if (!two || (side !== 'left' && side !== 'right')) return null;
    const [, d0] = at(a.x0, a.y0), [, d1] = at(a.x1, a.y1), up = d1 > d0;                      // going in towards the back of the bay: the left is the plan's left
    return two[(side === 'left') === up ? 0 : 1];
  }
  // the place of an aisle beside a point (s, d) of a table: the nearer of the aisles that have that table on a side, and the metres in
  function besideTable(aisles, name, s, d) {
    let best = null;
    for (const a of aisles) {
      const side = ['left', 'right'].find(k => tableOn(a, k)?.name === name);
      if (!side) continue;
      const [x, y] = back(s, d), dx = a.x1 - a.x0, dy = a.y1 - a.y0, long = Math.hypot(dx, dy) || 1, px = x - a.x0, py = y - a.y0, off = Math.abs(dx * py - dy * px) / long;
      if (!best || off < best.off) best = { aisle: a, side, off, along: Math.round(Math.min(long, Math.max(0, (px * dx + py * dy) / long)) * 10) / 10 };
    }
    return best;
  }
  const aisleName = a => { const two = pair(a); return two ? `${two[0].name} · ${two[1].name}` : a?.name || ''; };
  // the pole beside a place of an aisle: poles stand every 2 m from the front wall, and a place belongs to its table
  function poleAt(a, along) {
    const two = pair(a);
    if (!two || along == null) return null;
    const long = Math.hypot(a.x1 - a.x0, a.y1 - a.y0) || 1, f = along / long, [, d] = at(a.x0 + (a.x1 - a.x0) * f, a.y0 + (a.y1 - a.y0) * f), P = site.grid.pillar;
    return Math.min(two[0].pole + Math.floor(LONG / P), Math.max(two[0].pole, Math.round(d / P)));
  }
  // the picture of the map as an SVG matrix: column and row of its pixels → the plan's drawing (px a metre, the frame's left and top)
  function matrix(map, K, s0, dTop) {
    const m = map.m_per_px * K, [s, d] = at(map.x_top, map.y_left);
    return [-m * c, -m * k, m * k, -m * c, (s - s0) * K, (dTop - d) * K];
  }
  // the turn of geo.js's frame that stands the map as the plan stands: the front corridor below, Bay 1 on the left; on a phone the corridor on the left
  const turn = flat => fit.turn + (flat ? 270 : 180);
  return { site, at, back, tables, tableOn, besideTable, aisleName, poleAt, matrix, turn };
}

// what the robot's page writes: the farm's names where the map is placed, the robot's own where it is not
export function names(code) {
  const p = onPlan(code), known = a => !!p && p.aisleName(a) !== a?.name;
  return {
    placed: !!p,
    turn: flat => (p ? p.turn(flat) : null),
    // the sides of an aisle in the order the plan has its tables
    sides: a => (p?.tableOn(a, 'left') && p.tableOn(a, 'left').s > p.tableOn(a, 'right').s ? ['right', 'left'] : ['left', 'right']),
    aisle: a => (p ? p.aisleName(a) : a?.name || ''),
    table: (a, side) => p?.tableOn(a, side)?.name || null,
    pole: (a, along) => p?.poleAt(a, along) ?? null,
    robots: a => (known(a) ? `robot’s aisle ${a.name}` : ''),
  };
}
