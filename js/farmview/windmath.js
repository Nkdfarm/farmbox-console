// Farm view › wind protection: the arithmetic, with NO imports so that node can test it (12 Dec 2026).
// The ridge runs 65°–245°; the north roof slope faces `northFace` (owner, 12 Dec 2026: assumption 335, the plan gives 338).
// Bearings are where the wind comes FROM, in degrees, as FarmNet's weather station gives them.

export const NORTH_FACE = 335;                     // used when the site file has no ridge.northFace

// the angle between two bearings, 0…180, with no jump at 0/360
export const angDist = (x, c = NORTH_FACE) => 180 - Math.abs(Math.abs(x - c) - 180);

// the wind component across the ridge: positive = onto the north slope, negative = onto the south slope, ~0 = along the ridge
export const across = (speed, dir, north = NORTH_FACE) => speed * Math.cos((dir - north) * Math.PI / 180);

// the side a wind blows on: < 85° from the north face → 'N', > 95° → 'S', in between 'both' (along the ridge)
export const sideOfDist = d => d < 85 ? 'N' : d > 95 ? 'S' : 'both';

// the computed side of minute i: the mean of angDist over that minute and the strictly previous one (i − 1); if that one has no
// direction, the minute alone
export function computedSide(dirs, i, north = NORTH_FACE) {
  const here = dirs[i];
  if (here == null) return null;
  const prev = i > 0 ? dirs[i - 1] : null;
  const ds = [angDist(here, north)];
  if (prev != null) ds.push(angDist(prev, north));
  return sideOfDist(ds.reduce((a, b) => a + b, 0) / ds.length);
}

// FarmNet's own side from its two statuses ("North/South Wind relative to ridges", 0 = not on that side); null when either is unknown
export function fnSide(n, s) {
  if (n == null || s == null) return null;
  const a = n > 0, b = s > 0;
  return a && b ? 'both' : a ? 'N' : b ? 'S' : 'none';
}

// a mismatch: FarmNet says one side and the computed side is the opposite one ('both' and 'none' never mismatch)
export const mismatch = (fn, computed) =>
  (fn === 'N' && computed === 'S') || (fn === 'S' && computed === 'N');

// the storm limit of one vent, from the DIY of its Storm Wind Speed (FarmNet's climate/diy/get answer): the value of the period
// running now and what moves it. → { base, moves: [{ name, by, limit }] } or null when it is not a DIY that can be read so.
// `by` is added to the base while the signal is on ("Wind from south Over 4m/s" −11: 16 → 5 m/s)
export function stormRule(read) {
  const d = read?.diy, n = x => { const v = x === null || x === undefined || x === '' ? NaN : Number(x); return Number.isFinite(v) ? v : null; };
  if (!d || typeof d !== 'object' || !Array.isArray(d.time)) return null;
  const k = Number.isInteger(d.tmIndex) && d.time[d.tmIndex]?.en === true ? d.tmIndex : d.time.findIndex(t => t?.en === true);
  const base = k < 0 ? null : n(d.time[k].bv);
  if (base === null) return null;
  const moves = (Array.isArray(d.influe) ? d.influe : []).filter(f => f?.en?.[k] === true).map(f => {
    const by = n(f.iS?.[k]);
    return { name: String(f.pN ?? '').replace(/^.*custom measure\s*-\s*/i, '').trim(), by, limit: by === null ? null : Math.round((base + by) * 100) / 100,
      id: Number(/^2\/10000000\/(\d+)$/.exec(String(f.pId ?? ''))?.[1]) || undefined };   // the farm measure it follows, by its number
  });
  return { base, moves };
}

// the one-window trial of the corrected wind logic (owner, 20 Dec 2026): its FarmNet measures carry the word "Trial"
export const isTrial = name => /\btrial\b/i.test(String(name ?? ''));

// which vents hold the wrong limit for the side the wind blows on, one by one (a side may hold two limits during a trial).
// holds: [{ label, side: 'N'|'S', x }]; side: 'N' | 'S' | 'both' → { low, high, exposed[], early[] } or null with one limit only
export function limitFaults(holds, side) {
  const xs = holds.map(h => h.x);
  if (!side || !xs.length) return null;
  const low = Math.min(...xs), high = Math.max(...xs);
  if (low === high) return null;
  const faces = h => side === 'both' || h.side === side;
  return { low, high, exposed: holds.filter(h => faces(h) && h.x > low), early: holds.filter(h => !faces(h) && h.x < high) };
}

// "NW" for a bearing
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const pointOf = b => POINTS[Math.round((((b % 360) + 360) % 360) / 45) % 8];

// one series, minute by minute, from parsed columns { dir[], speed[], n[], s[] } → [{ comp, fn, miss, across }]
export function minutes(cols, north = NORTH_FACE) {
  const len = cols.dir.length;
  return Array.from({ length: len }, (_, i) => {
    const comp = computedSide(cols.dir, i, north), f = fnSide(cols.n?.[i] ?? null, cols.s?.[i] ?? null);
    const a = cols.dir[i] != null && cols.speed[i] != null ? across(cols.speed[i], cols.dir[i], north) : null;
    return { comp, fn: f, miss: mismatch(f, comp), across: a };
  });
}
