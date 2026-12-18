// FarmLab (Philippi) drawn to scale, for Farm view — a DRAFT (owner, 9 Dec 2026: "build a draft similar for FarmLab based
// on the 3D model"), to be corrected by the owner as FarmBox1's was.
//
// From the architect's model (site-20261105.glb, layer FLAB; measured in the console on 10 Dec 2026): the house is
// x −62.4 … −30.4 (32 m) by y 29.94 … 68.34 (38.4 m), 7.5 m high — four spans of 9.6 m, each 32 m long; posts every 4 m
// along a span (x −62.5, −58.5 … −30.5) on the span lines (y 30, 39.5, 49, 58.5, 68); one ridge vent a span; low strips
// on two span lines from x −58.53 (4 m in from the end at x −62.4: the corridor); an annex 2.78 m deep and 5 m high along
// each long side (y 68.34 … 71.12 the whole length, y 27.16 … 29.94 from x −54.53).
// The database (zone, growing_system): Zones 1–4 of 268 m² each = 9.6 × 28 m, so a span less the 4 m corridor; Zone 4 is
// Zone 4-1 and 4-2 (134 m² each, 7 + 7 ebb & flow tables).
//
// Plan metres as FarmBox1's (s across the spans, d along them from the corridor end), the model turned the other way
// round so that the plan is not mirrored: s = 68.34 − y, d = x + 62.4. So north is FarmBox1's turned half a turn.
// ASSUMED until the owner says: which span is which zone (Zone 1 on the left, by the long annex), Zone 4-1 the front
// half of Zone 4, the Duo 3's place (the corridor post between Zones 2 and 3, looking down the house).

const SPAN = 9.6, LONG = 32, CORRIDOR = 4, POST = 4;
const zone = (n, kind) => ({ n, kind, zone: 'Z' + n, label: 'Zone ' + n, s0: (n - 1) * SPAN, s1: n * SPAN, d0: 0, d1: LONG });

export const SITE = {
  code: 'FL',
  name: 'FarmLab',
  draft: true,
  farmnet: false,                 // no FarmNet controller: no climate strip, no FarmNet tiles, no tanks
  model3d: false,                 // the 3D view is FarmBox1's model only, so far
  frame: { s0: -4.4, s1: 43.2, d0: -1.4, d1: 34.4 },
  north: (21.8 + 180) % 360,
  // the plan's grid: span length, the corridor at the front, a post every 4 m on the span lines
  grid: { bayL: LONG, corridor: CORRIDOR, pillar: POST },
  bays: [zone(1, 'Drip, substrate'), zone(2, 'NGS'), zone(3, 'NFT'),
    { ...zone(4, 'Ebb & flow'), split: { d: CORRIDOR + (LONG - CORRIDOR) / 2, names: ['4-1', '4-2'] } }],
  service: [],
  things: [
    { kind: 'annex', name: 'Annex', s0: -2.78, s1: 0, d0: 0, d1: LONG },
    { kind: 'annex', name: 'Annex', s0: 4 * SPAN, s1: 4 * SPAN + 2.78, d0: 7.87, d1: LONG },
  ],
  equipment: [],
  // the Duo 3 that plays on the dashboard: drawn here, its stream (duo3) in its device row, code L1 (0309)
  cameras: [
    { id: 'L1', ref: 'FarmLab Duo 3', kind: 'duo', model: 'Duo 3 PoE', s: 2 * SPAN, d: 0, h: 2.5, aim: 0, hfov: 180, range: 22, col: 'z14',
      where: 'FarmLab, corridor post, Zone 2 | Zone 3 (place assumed)', sees: 'the four zones from the corridor' },
  ],
  cols: [1, 2, 3, 4].map(n => ({ key: 'z' + n, name: 'Zone ' + n, s0: (n - 1) * SPAN, s1: n * SPAN })),
  sets: {
    // eight half-spans: the Dashboard's seven tiles, then the weather
    modules: [0, 1, 2, 3, 4, 5, 6, 7].map(i => ({ key: 'm' + i, name: 'Zone ' + (1 + (i >> 1)), s0: i * SPAN / 2, s1: (i + 1) * SPAN / 2 })),
    cams: [{ key: 'z14', name: 'Zones 1–4', s0: 0, s1: 4 * SPAN }],
  },
};
