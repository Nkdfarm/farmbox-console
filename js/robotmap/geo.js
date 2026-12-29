// The robot's map, its geometry: no page and no import, so that a script can check it (scripts/check-robot-map.mjs).
// The robot's frame is in metres, x towards the top of its picture and y towards the left. The page turns it so that the aisles
// stand upright from the corridor (`flat`: they lie to the right instead, for a phone held upright). Drawing units: centimetres.
export const U = 100;
const REACH = 1.3;            // a click this far from an aisle, in metres, is a table of that aisle
const MIDDLE = 0.2;           // this near its middle, neither side was meant

export const dirOf = a => { const dx = a.x1 - a.x0, dy = a.y1 - a.y0, long = Math.hypot(dx, dy) || 1; return { dx: dx / long, dy: dy / long, long }; };
// degrees: how much the picture is turned
export function turnOf(aisles, flat = false) {
  if (!aisles.length) return 0;
  // the line they lie along, whichever way each one goes (a corridor may have aisles on both its sides: they would cancel out); then the way most of them go
  let c = 0, s = 0;
  const way = aisles.map(a => { const d = dirOf(a), t = Math.atan2(-d.dx, -d.dy); c += Math.cos(2 * t); s += Math.sin(2 * t); return t; });
  const line = Math.atan2(s, c) / 2, most = way.reduce((n, t) => n + Math.sign(Math.cos(t - line)), 0) || Math.sign(Math.cos(way[0] - line)), u = Math.cos(line) * Math.sign(most), v = Math.sin(line) * Math.sign(most);
  return (Math.atan2(flat ? 0 : -1, flat ? 1 : 0) - Math.atan2(v, u)) * 180 / Math.PI;
}
// a point of the map on the drawing, and back
export function frame(turn) {
  const t = turn * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  return {
    on: (x, y) => [(-y * c + x * s) * U, (-y * s - x * c) * U],
    back: (u, v) => { const a = u / U, b = v / U, p = a * c + b * s, q = -a * s + b * c; return [-q, -p]; },
  };
}
// where a point falls: the aisle whose table or floor it is, the metres along it, the side seen from the entrance looking in;
// no aisle near: the point itself
export function placeOf(aisles, x, y) {
  let best = null;
  for (const a of aisles) {
    const d = dirOf(a), px = x - a.x0, py = y - a.y0, along = px * d.dx + py * d.dy, off = d.dx * py - d.dy * px;
    if (along < -0.5 || along > d.long + 0.5 || Math.abs(off) > REACH) continue;
    if (!best || Math.abs(off) < Math.abs(best.off)) best = { aisle: a, along: Math.min(d.long, Math.max(0, along)), off };
  }
  if (!best) return { x, y, aisle: null, side: null };
  return { aisle: best.aisle, along: Math.round(best.along * 10) / 10, side: Math.abs(best.off) <= MIDDLE ? null : best.off > 0 ? 'left' : 'right', x, y };
}
export const pointIn = (a, along) => { const d = dirOf(a); return [a.x0 + d.dx * along, a.y0 + d.dy * along]; };
// an aisle over the walks of a period: done once is done, partly is better than left
export function aisleStates(walks) {
  const rank = { done: 3, part: 2, left: 1 }, out = new Map();
  for (const w of walks) for (const a of w.aisles || []) if ((rank[a.state] || 0) > (rank[out.get(a.name)?.state] || 0)) out.set(a.name, a);
  return out;
}
// what is drawn at first: the aisles and the walks, with the corridor around them
export function boxOf(points, margin) {
  if (!points.length) return null;
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [u, v] of points) { a = Math.min(a, u); b = Math.min(b, v); c = Math.max(c, u); d = Math.max(d, v); }
  return { u: a - margin, v: b - margin, w: c - a + 2 * margin, h: d - b + 2 * margin };
}
