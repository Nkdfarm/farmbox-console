// FarmBox1 (Philippi) drawn to scale, for Farm view (8 Dec 2026).
// Plan metres, the frame of Vision/docs/camera-install/make-plans.mjs, itself taken from the architect's model
// (site-20261105.glb, "Philippi V6.5 3D.step"): s runs across the house from Bay 1's outer wall (the service area is
// at negative s, Bay 8 ends at 76.8), d runs into the bays from the front wall (0) to the back wall (52).
// Model (x, y) → plan: s = y − 31.38, d = −74.4 − x.
// Owner, 8 Dec 2026: pillars every 2 m along a bay; a 3 m corridor inside the front wall; the spots follow each bay's own
// rows, named bay, row, pole (28 Dec 2026; six rows in every bay before); the cameras as the installation plan, except CAM-D (Duo 3 on 7|8) became two singles at 2 m.

import { SITE as FARMLAB } from './fl.js';

export const BAY_W = 9.6, BAY_L = 52, W = BAY_W * 8;
export const CORRIDOR = 3, PILLAR = 2;

export const SITE = {
  code: 'FB1',
  name: 'FarmBox1',
  // what the board shows, in plan metres (a little round the buildings)
  frame: { s0: -20.6, s1: 78.2, d0: -1.4, d1: 53.4 },
  // where north is on the plan (owner, 9 Dec 2026): on the site drawing south is square to the slanted edge of the solar
  // field, towards the drawing's bottom, which is this plan's left (Bay 1's side). That edge runs 2 in 5 (21.8°) off the
  // drawing's horizontal, so here north points right, 21.8° down towards the front wall: a compass bearing B is drawn at
  // the screen angle north + B, clockwise from the plan's right. Read off the drawing, not surveyed.
  north: 21.8,
  // the roof ridge (Farm view › wind protection): the bearing the north roof slope faces; the ridge line is 65°–245°
  // (owner, 12 Dec 2026: assumption 335; the plan gives 338)
  ridge: { northFace: 335 },
  // the plan's grid (plan2d): bay length, the front corridor, a pillar every 2 m on the bay lines; the spots
  grid: { bayL: BAY_L, corridor: CORRIDOR, pillar: PILLAR },
  spots: () => spots(),
  farmnet: true, model3d: true, blocks: true,
  bays: [
    { n: 1, kind: 'Ebb & flow', zone: 'Z1', rows: 5 }, { n: 2, kind: 'NFT', zone: 'Z2', rows: 4 }, { n: 3, kind: 'NFT', zone: 'Z3', rows: 4 }, { n: 4, kind: 'NFT', zone: 'Z4', rows: 4 },
    { n: 5, kind: 'Vines', zone: 'Z5', rows: 6 }, { n: 6, kind: 'Vines', zone: 'Z6', rows: 6 }, { n: 7, kind: 'Vines', zone: 'Z7', rows: 6 }, { n: 8, kind: 'Strawberries', zone: 'Z8', rows: 12 },
  ].map(b => ({ ...b, s0: (b.n - 1) * BAY_W, s1: b.n * BAY_W, d0: 0, d1: BAY_L })),
  // the two open bays of the service area, beside Bay 1 (FB Tech 1 and FB Tech 2 in the model)
  service: [
    { key: 'tech1', name: 'FB Tech 1', s0: -19.6, s1: -10.0, d0: 0, d1: 28 },
    { key: 'tech2', name: 'FB Tech 2', s0: -10.0, s1: -0.4, d0: 0, d1: 28 },
  ],
  // buildings and fixed things, drawn but not live
  things: [
    { kind: 'office', name: 'Office', s0: -9.6, s1: -5.2, d0: 7.8, d1: 14.05 },
    { kind: 'container', name: 'FarmNet container', s0: -8.5, s1: -5.26, d0: 14.6, d1: 25.6 },
    { kind: 'db', name: 'FB1 DB', s0: -0.9, s1: 0, d0: 8.6, d1: 9.6 },
    // the two reservoirs are FarmNet's RO-Rainwater Tank (owner, 9 Dec 2026): its reading is drawn in both
    { kind: 'reservoir', name: 'Reservoir 1', s: -10.03, d: 35.25, r: 4.15, tank: /\bro\b|rain/i },
    { kind: 'reservoir', name: 'Reservoir 2', s: -10.03, d: 46.75, r: 4.15, tank: /\bro\b|rain/i },
  ],
  // the robot's maps, by their code, laid on this plan (robotmap/onplan.js; owner, 1 Jan 2027): degrees turned, metres shifted. Fitted on the
  // walls the robot drew: the front wall, Bay 1's outer wall (s 0), the lines of bays 3|4 (28.8) and 4|5 (38.4), each within 10 cm.
  // tables: the robot's numbers 1, 2, 3 … in the farm's names. 1 to 11 stand between the front corridor and the small passage, 12 to 22 past it.
  robotMaps: {
    'place-20261222-172931': {
      turn: 50, s: -7.48, d: 4.1,
      tables: ['4D02', '4C02', '4B02', '4A02', '3D02', '3C02', '3B02', '3A02', '2D02', '2C02', '2B02',
        '4D10', '4C10', '4B10', '4A10', '3D10', '3C10', '3B10', '3A10', '2D10', '2C10', '2B10'],
    },
  },
  // the irrigation centre's equipment, live from FarmNet (irrigation_detail). `match` finds a tank by the name typed in
  // FarmNet (farmnet_snapshot, centre WFC1, 8 Dec 2026), `tankType` by FarmNet's tank type (5 = day tank). Placed by
  // the owner (9 Dec 2026): along the Bay 1 wall, from the back, Raw-Borehole, Filtered Water, the day tank (the small
  // Disinf. tank is not drawn); Dis smart and Fismart-S inside the FarmNet container. A tank's reading is drawn inside
  // it; the day tank also shows the EC and pH of the recipe its mixing program fills it with ("NFT and E&B").
  equipment: [
    { id: 'raw', kind: 'tank', name: 'Raw-Borehole Tank', short: 'Borehole', match: /borehole|raw/i, s: -2.32, d: 23.28, r: 1.52 },
    { id: 'clean', kind: 'tank', name: 'Filtered Water Tank', short: 'Filtered', match: /filter|clean/i, s: -2.32, d: 19.82, r: 1.52 },
    { id: 'day', kind: 'tank', name: 'Day Tank', short: 'Day tank', match: /\bday\b/i, tankType: 5, recipeOf: /nft|ebb/i, s: -2.32, d: 16.37, r: 1.52 },
    { id: 'dis', kind: 'disinfection', name: 'Dis smart (UV loop)', s: -6.88, d: 23.4, w: 1.6, h: 2.6 },
    { id: 'mixer', kind: 'mixer', name: 'Fismart-S', s: -6.88, d: 16.9, w: 1.6, h: 2.6 },
  ],
  // the cameras (Vision/docs/camera-install, rev B 8 Dec 2026). aim = degrees off the d axis (+ towards Bay 8);
  // hfov of a Duo 3 is its two lenses together. The drawing only: whether a camera plays, and its stream, are its device
  // row of the same code (0309, Farm setup › Devices › Cameras)
  cameras: [
    { id: 'S2', ref: 'CAM-E', kind: 'single', model: 'RLC-810A', s: -19.3, d: 0.4, h: 3.0, aim: 35, hfov: 87, range: 18, col: 'tech1', where: 'FB Tech 1, front corner', sees: 'FarmNet container, office' },
    { id: 'S1', ref: 'CAM-F', kind: 'single', model: 'RLC-810A', s: -0.9, d: 0.4, h: 3.0, aim: -22, hfov: 87, range: 18, col: 'tech2', where: 'FB Tech 2, front corner by Bay 1', sees: 'irrigation tanks, office' },
    { id: 'D1', ref: 'CAM-A', kind: 'duo', model: 'Duo 3 PoE', s: 9.6, d: 0, h: 2.5, aim: 0, hfov: 180, range: 26, col: 'bays12', where: 'front post, Bay 1 | Bay 2', sees: 'Bays 1 and 2 (E&B, NFT)' },
    { id: 'D2', ref: 'CAM-B', kind: 'duo', model: 'Duo 3 PoE', s: 28.8, d: 0, h: 2.5, aim: 0, hfov: 180, range: 26, col: 'bays34', where: 'front post, Bay 3 | Bay 4', sees: 'Bays 3 and 4 (NFT)' },
    { id: 'D3', ref: 'CAM-C', kind: 'duo', model: 'Duo 3 PoE', s: 48.0, d: 0, h: 2.5, aim: 0, hfov: 180, range: 26, col: 'bays56', where: 'front post, Bay 5 | Bay 6', sees: 'Bays 5 and 6 (vines)' },
    { id: 'S3', ref: 'CAM-G', kind: 'single', model: 'RLC-810A', s: 67.2, d: 0, h: 2.0, aim: -45, hfov: 87, range: 22, col: 'bay7', where: 'front post, Bay 7 | Bay 8', sees: 'Bay 7 (vines)' },
    { id: 'S4', ref: 'CAM-H', kind: 'single', model: 'RLC-810A', s: 67.2, d: 0, h: 2.0, aim: 45, hfov: 87, range: 22, col: 'bay8', where: 'front post, Bay 7 | Bay 8', sees: 'Bay 8 (strawberries)' },
  ],
  // the columns every strip under the plan is cut into, so each block sits under its part of the house
  cols: [
    { key: 'tech1', name: 'FB Tech 1', s0: -19.6, s1: -10.0 },
    { key: 'tech2', name: 'FB Tech 2', s0: -10.0, s1: -0.4 },
    { key: 'bays14', name: 'Bays 1–4 · E&B and NFT', s0: 0, s1: 4 * BAY_W, fn: 'NFT E&F' },
    { key: 'bays57', name: 'Bays 5–7 · Vines', s0: 4 * BAY_W, s1: 7 * BAY_W, fn: 'Vine crops' },
    { key: 'bay8', name: 'Bay 8 · Strawberries', s0: 7 * BAY_W, s1: W, fn: 'Strawberries' },
  ],
  // the board's ten modules of 9.6 m (owner's sketch, 9 Dec 2026): FB Tech 1, FB Tech 2, Bays 1–8. Each strip is cut
  // into a set of them, fv.columns(slot, set): the climate one box a FarmNet zone (the
  // weather over both Tech modules), the cameras D1–D3 two modules each, the singles one
  sets: {
    modules: [
      { key: 'tech1', name: 'FB Tech 1', s0: -19.6, s1: -10.0 }, { key: 'tech2', name: 'FB Tech 2', s0: -10.0, s1: -0.4 },
      ...[1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ key: 'bay' + n, name: `Bay ${n}`, s0: (n - 1) * BAY_W, s1: n * BAY_W })),
    ],
    climate: [
      { key: 'tech', name: 'Weather', s0: -19.6, s1: -0.4 },
      { key: 'bays14', name: 'NFT E&F · Bays 1–4', s0: 0, s1: 4 * BAY_W, fn: 'NFT E&F' },
      { key: 'bays57', name: 'Vine crops · Bays 5–7', s0: 4 * BAY_W, s1: 7 * BAY_W, fn: 'Vine crops' },
      { key: 'bay8', name: 'Strawberries · Bay 8', s0: 7 * BAY_W, s1: W, fn: 'Strawberries' },
    ],
    cams: [
      { key: 'tech1', name: 'FB Tech 1', s0: -19.6, s1: -10.0 }, { key: 'tech2', name: 'FB Tech 2', s0: -10.0, s1: -0.4 },
      { key: 'bays12', name: 'Bays 1–2', s0: 0, s1: 2 * BAY_W }, { key: 'bays34', name: 'Bays 3–4', s0: 2 * BAY_W, s1: 4 * BAY_W },
      { key: 'bays56', name: 'Bays 5–6', s0: 4 * BAY_W, s1: 6 * BAY_W },
      { key: 'bay7', name: 'Bay 7', s0: 6 * BAY_W, s1: 7 * BAY_W }, { key: 'bay8', name: 'Bay 8', s0: 7 * BAY_W, s1: W },
    ],
  },
};

// the spots: one dot per row and pole, past the front corridor. Row A is a bay's first from the service area, on the left
// standing in the corridor; pole 0 is on the front wall, one every 2 m, so the first dot is pole 2 (4 m)
export function spots() {
  const out = [];
  for (const b of SITE.bays) for (let i = 0; i < b.rows; i++) {
    const row = String.fromCharCode(65 + i), s = b.s0 + BAY_W / b.rows * (i + 0.5);
    for (let p = Math.ceil(CORRIDOR / PILLAR); p * PILLAR < BAY_L; p++) out.push({ bay: b.n, row, pillar: p, s, d: p * PILLAR });
  }
  return out;
}
export const spotName = p => `${p.bay}${p.row}${String(p.pillar).padStart(2, '0')}`;

// the site file of a farm, by its code (FarmLab's a draft since 10 Dec 2026, site/fl.js)
export const SITES = { FB1: SITE, FL: FARMLAB };
