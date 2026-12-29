// Farm view › Roof windows: the arithmetic of the page, with NO imports so that node can test it (scripts/check-roofwind.mjs).
// The logic it shows and sets is the one built on FarmNet for bay 1 on 21 Dec 2026 (repository farmnet-windows-setting,
// docs/settings-fb1.md): the wind's 2-minute angle off the north roof face (0 = from the north face's way, 180 = from the south
// face's) puts it in one of four zones — north, the ridge band east and west, south — and each window's storm limit follows
// the zone: the wind on its own slope (exposed), along the ridge, or on the other slope (sheltered). Plan:
// docs/plan-roof-windows-wind-page-2026-12-21.md. One angle setting only (owner, 21 Dec 2026: "just one point to change"): the
// ridge band's half-width w; the four edges follow, north and south together, east and west mirrored.

// Naked Heart's bounds (the farmnet function holds the same: ZONE and STORM in fnlink.ts; check-roofwind.mjs compares them)
export const BOUNDS = { w: [10, 45], minWind: [2, 8], hold: [0, 1800], step: [0.5, 20], release: [300, 1800],
  wind: [2, 10], ridge: [2, 20], calm: [2, 20] };
export const HIGHEST_CALM = 16;   // the sheltered limit tried on FB1 (owner, 20 Dec 2026): the page refuses more

const m360 = x => ((x % 360) + 360) % 360;
const num = x => { const v = x === null || x === undefined || x === '' ? NaN : Number(x); return Number.isFinite(v) ? v : null; };
const r2 = x => Math.round(x * 100) / 100;

// the four edges on the compass for a half-width w: { ne, es, sw, wn } — clockwise: north zone wn→ne, east ridge ne→es, south
// zone es→sw, west ridge sw→wn
export function edges(w, face = 335) {
  return { ne: m360(face + 90 - w), es: m360(face + 90 + w), sw: m360(face - 90 - w), wn: m360(face - 90 + w) };
}
// FarmNet's three thresholds for w (status measures: ridge |A−90| < w + 0.5; south A > 90 + w − 0.5; north A < 90 − w + 0.5)
export const thresholds = w => ({ ridge: r2(w + 0.5), south: r2(90 + w - 0.5), north: r2(90 - w + 0.5) });

// the zone of a 2-minute angle off the north face (0–180), as FarmNet's three status measures put it (side first: the ridge-only
// measures are ridge AND NOT side)
export function zoneOf(a, w) {
  if (a === null || a === undefined) return null;
  const t = thresholds(w);
  if (a > t.south) return 'S';
  if (a < t.north) return 'N';
  return Math.abs(a - 90) < t.ridge ? 'R' : a > 90 ? 'S' : 'N';
}
// the zone of a compass bearing
export const zoneOfBearing = (dir, w, face = 335) => zoneOf(180 - Math.abs(Math.abs(m360(dir - face)) - 180), w);

// what a slope's windows see: 'exposed', 'ridge' or 'sheltered'. From FarmNet's own statuses when they were read (they carry
// the minimum wind and the side hold), else from the angle and speed here
export function sectorOf(slope, st) {
  if (st && st.side !== null && st.side !== undefined) return st.side ? 'exposed' : st.ridge ? 'ridge' : 'sheltered';
  return null;
}
export function sectorFromWind(slope, zone, speed, minWind) {
  if (zone === null || speed === null || speed <= minWind) return 'sheltered';
  if (zone === 'R') return 'ridge';
  return zone === slope ? 'exposed' : 'sheltered';
}
export const SECTOR_WORDS = { exposed: 'windward', ridge: 'wind along the ridge', sheltered: 'leeward' };

// the sector FarmNet's storm protection goes by NOW, for the Overview's signal (29 Dec 2026). r: { south, north, ridgeOnlyS, ridgeOnlyN, speed2, angle2, dir };
// design: { w, minWind } or null. FarmNet's own four signals first: they carry the minimum wind and the minutes a side is held; without them, the 2-minute
// wind and the angle. → { at: 'N'|'S'|'E'|'W'|'R' (the ridge, its end not known)|null, on: a sector lowers a limit, all: [every sector on], held: the wind
// itself is in another sector by now, known: which sectors are on is known }. FarmNet has one ridge sector: its east and west ends are told apart here, by the wind's bearing
export function signalOf(r, design, face = 335) {
  const w = design?.w ?? null, a = r.angle2 !== null && r.angle2 >= 0 && r.angle2 <= 180 ? r.angle2 : null, off = b => 180 - Math.abs(Math.abs(b - m360(face)) - 180);
  // the 2-minute angle is folded on the north face: put back on the side of the ridge the vane shows
  const one = a === null ? null : m360(face + a), two = a === null ? null : m360(face - a), gap = (x, y) => 180 - Math.abs(Math.abs(x - y) - 180);
  const bearing = a === null ? r.dir : r.dir === null ? null : gap(r.dir, one) <= gap(r.dir, two) ? one : two;
  const zone = w === null ? null : zoneOf(a !== null ? a : r.dir === null ? null : off(m360(r.dir)), w);
  const end = bearing === null ? 'R' : gap(bearing, m360(face + 90)) <= 90 ? 'E' : 'W', name = z => (z === 'R' ? end : z);
  const sig = [r.south, r.north, r.ridgeOnlyS, r.ridgeOnlyN];
  let on;
  if (sig.every(x => x !== null && x !== undefined)) on = [r.south > 0 && 'S', r.north > 0 && 'N', (r.ridgeOnlyS > 0 || r.ridgeOnlyN > 0) && 'R'].filter(Boolean);
  else if (zone === null || r.speed2 === null || design?.minWind == null) return { at: null, on: false, all: [], held: false, known: false };
  else on = r.speed2 > design.minWind ? [zone] : [];
  // a side is the strictest: it names the signal; both sides on (the wind just turned): the one it blows on now
  const sides = on.filter(z => z !== 'R'), at = sides.length ? (sides.includes(zone) ? zone : sides[0]) : on.length ? 'R' : zone;
  return { at: at === null ? null : name(at), on: on.length > 0, all: on.map(name), held: on.length > 0 && zone !== null && at !== zone, known: true };
}
// the padlock of a window the storm protection holds closed, its middle at 0, 0: the same on the Overview and on this page
export const LOCK = 'M-4 -1 h8 v5 h-8 Z M-2.4 -1 v-1.8 a2.4 2.4 0 0 1 4.8 0 v1.8';
export const SECTOR_NAMES = { N: 'North', S: 'South', E: 'Ridge east', W: 'Ridge west', R: 'Ridge' };
// the blues of the windows, one rule for the roofs, the small greenhouse in the rose and Roof windows (owner, 29 Dec 2026): a strong wind from the north or
// the south: that side dark blue, the sheltered one light; a light wind, a wind along the ridge, or both sides on a lower limit: both dark
// on: every sector that lowers a limit now → the side the wind is strong on, 'N' | 'S', or null: both the same
export const strongSide = on => (on.length === 1 && (on[0] === 'N' || on[0] === 'S') ? on[0] : null);
// where a sector begins and ends on the compass, clockwise
export function sectorArc(at, w, face = 335) { const e = edges(w, face); return { N: [e.wn, e.ne], E: [e.ne, e.es], S: [e.es, e.sw], W: [e.sw, e.wn] }[at] || null; }

// a window's storm limits from its storm rule (windmath.js stormRule): the old logic (one signal: base and base − 11) or the
// new (a side signal and a "ridge only" one). Anything else → { logic: 'other' }: shown, never edited from the page
export function limitsOf(rule) {
  if (!rule || rule.base === null || rule.base === undefined) return { logic: 'unknown' };
  const ridge = rule.moves.filter(m => /ridge only/i.test(m.name)), side = rule.moves.filter(m => !/ridge only/i.test(m.name));
  const bad = rule.moves.some(m => m.by === null || m.by > 0);
  if (bad || side.length !== 1 || ridge.length > 1) return { logic: 'other', calm: rule.base };
  // the limits are whole m/s (owner, 21 Dec 2026), which FarmNet reads back as they are; it rounds only a half shift (−8.5 reads −9:
  // farmnet-windows-setting/docs/farmnet-learned.md). A half set by hand on FarmNet shows as the whole next to it, and is never saved
  return { logic: ridge.length ? 'new' : 'old', calm: rule.base, wind: r2(rule.base + side[0].by), ridge: ridge.length ? r2(rule.base + ridge[0].by) : null,
    sideId: side[0].id ?? null, ridgeId: ridge[0]?.id ?? null, sideName: side[0].name, ridgeName: ridge[0]?.name ?? null };
}
export const limitIn = (lim, sector) => (sector === 'exposed' ? lim.wind : sector === 'ridge' ? (lim.ridge ?? lim.calm) : lim.calm);

// the design FarmNet holds, from the measures it was read from (custom_measure answers, by role) → { w, minWind, hold, steps } and
// what does not fit (a measure changed by hand on FarmNet into another shape)
const STEP_RE = /^Min\(Max\(10\*A-(\d+(?:\.\d+)?),0\),1\)\+Min\(Max\(10\*A-(\d+(?:\.\d+)?),0\),1\)$/;
export const stepsOfMath = s => { const x = STEP_RE.exec(String(s ?? '').replace(/\s+/g, '')); return x ? [+(+x[1] / 10).toFixed(4), +(+x[2] / 10).toFixed(4)] : null; };   // 48.75 → 4.875, never rounded: it is written back
export const mathOfSteps = ([a, b]) => `Min(Max(10*A-${+(10 * a).toFixed(4)},0),1)+Min(Max(10*A-${+(10 * b).toFixed(4)},0),1)`;
export function designOf(ms) {
  const out = { w: null, minWind: null, hold: null, steps: { exposed: null, ridge: null, sheltered: null }, problems: [] };
  const v1 = k => num(ms?.[k]?.CMPV1), v2 = k => num(ms?.[k]?.CMPV2);
  if (v1('ridge') !== null) out.w = r2(v1('ridge') - 0.5); else out.problems.push('the ridge measure was not read');
  if (out.w !== null) {
    if (v1('south') !== null && Math.abs(v1('south') - (90 + out.w - 0.5)) > 0.01) out.problems.push(`the south measure is at ${v1('south')}°, not ${r2(90 + out.w - 0.5)}° (not symmetric)`);
    if (v1('north') !== null && Math.abs(v1('north') - (90 - out.w + 0.5)) > 0.01) out.problems.push(`the north measure is at ${v1('north')}°, not ${r2(90 - out.w + 0.5)}° (not symmetric)`);
  }
  const mins = ['ridge', 'south', 'north'].map(v2).filter(x => x !== null);
  out.minWind = mins.length ? mins[0] : null;
  if (mins.some(x => x !== mins[0])) out.problems.push(`the three zone measures hold different minimum winds (${mins.join(', ')} m/s)`);
  const holds = ['south', 'north'].map(k => num(ms?.[k]?.MHT)).filter(x => x !== null);
  out.hold = holds.length ? holds[0] : null;
  if (holds.some(x => x !== holds[0])) out.problems.push(`north and south hold for different times (${holds.join(', ')} s)`);
  [['stepsExp', 'exposed'], ['stepsRidge', 'ridge'], ['stepsShel', 'sheltered']].forEach(([k, s]) => {
    if (!ms?.[k]) return;
    out.steps[s] = stepsOfMath(ms[k].MATH);
    if (!out.steps[s]) out.problems.push(`the ${s} cap steps are not two steps any more (${ms[k].MATH})`);
  });
  return out;
}

// the measures of the design, found by their names on FarmNet (never by number: another farm has others) → { role: source }
export const MEASURE_NAMES = {
  ridge: /^trial wind along ridge over/i, south: /^trial wind from south outside ridge/i, north: /^trial wind from north outside ridge/i,
  ridgeOnlyS: /^trial ridge only south/i, ridgeOnlyN: /^trial ridge only north/i,
  stepsExp: /^trial slide steps exposed/i, stepsRidge: /^trial slide steps ridge/i, stepsShel: /^trial slide steps sheltered/i,
  cap75S: /^trial slide south cap 75/i, cap50S: /^trial slide south cap 50/i, cap75N: /^trial slide north cap 75/i, cap50N: /^trial slide north cap 50/i,
  angle2: /^wind angle average 2/i, speed2: /^average wind speed over 2/i,
};
export const measureNo = id => { const x = /^2\/10000000\/(\d+)$/.exec(String(id ?? '')); return x ? Number(x[1]) : null; };
export function findMeasures(sources) {
  const out = {};
  for (const [k, re] of Object.entries(MEASURE_NAMES)) {
    const s = (sources || []).find(x => x.group === 'general' && (re.test(x.label) || re.test(x.path?.[x.path.length - 1] || '')));
    if (s) out[k] = s;
  }
  return out;
}

// ── settings ──────────────────────────────────────────────────────────────────
// what the page edits: { w, minWind, hold, steps: { exposed, ridge, sheltered }, wind, ridge, calm, release }
// edits against the live values → { zone: {...} | null (wind_zone_set changes), storm: bool, release: bool, rows: [{ what, from, to }] }
export function settingsDiff(live, ed) {
  const rows = [], zone = {}, same = (a, b) => a !== null && b !== null && Math.abs(a - b) < 1e-9;
  const t0 = live.w !== null ? thresholds(live.w) : null, t1 = thresholds(ed.w);
  if (!same(live.w, ed.w)) {
    zone.w = ed.w;
    rows.push({ what: 'Ridge band half-width', from: live.w, to: ed.w, unit: '°' });
    rows.push({ what: '· ridge measure (|angle − 90| under)', from: t0?.ridge ?? null, to: t1.ridge, unit: '°', sub: true });
    rows.push({ what: '· south measure (angle over)', from: t0?.south ?? null, to: t1.south, unit: '°', sub: true });
    rows.push({ what: '· north measure (angle under)', from: t0?.north ?? null, to: t1.north, unit: '°', sub: true });
  }
  if (!same(live.minWind, ed.minWind)) { zone.minWind = ed.minWind; rows.push({ what: 'Minimum wind for a zone (3 measures)', from: live.minWind, to: ed.minWind, unit: 'm/s' }); }
  if (!same(live.hold, ed.hold)) { zone.hold = ed.hold; rows.push({ what: 'Side hold (2 measures)', from: live.hold, to: ed.hold, unit: 's' }); }
  const steps = {};
  for (const [k, word] of [['exposed', 'exp'], ['ridge', 'ridge'], ['sheltered', 'shel']]) {
    const a = live.steps?.[k], b = ed.steps?.[k];
    if (b && (!a || !same(a[0], b[0]) || !same(a[1], b[1]))) { steps[word] = b; rows.push({ what: `Cap steps, ${SECTOR_WORDS[k]}`, from: a ? `${a[0]} / ${a[1]}` : null, to: `${b[0]} / ${b[1]}`, unit: 'm/s' }); }
  }
  if (Object.keys(steps).length) zone.steps = steps;
  // once one storm limit changes, all three go
  const storm = stormWrite(live, ed);
  if (storm) [['wind', 'Storm limit, windward'], ['ridge', 'Storm limit, along the ridge'], ['calm', 'Storm limit, leeward']]
    .forEach(([k, what]) => { if (!same(live[k], ed[k])) rows.push({ what, from: live[k], to: ed[k], unit: 'm/s', perWindow: true }); });
  const release = !same(live.release, ed.release);
  if (release) rows.push({ what: 'Time to release', from: live.release, to: ed.release, unit: 's', perWindow: true });
  return { zone: Object.keys(zone).length ? zone : null, storm, release, rows };
}

const sameN = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined && Math.abs(a - b) < 1e-9;
export const stormWrite = (live, ed) => ['wind', 'ridge', 'calm'].some(k => ed[k] !== null && ed[k] !== undefined && !sameN(live?.[k], ed[k]));

// why it cannot be saved (bad) and what deserves a word (warn)
export function settingsChecks(ed, live = null) {
  const bad = [], warn = [], B = BOUNDS;
  const out = (k, v, what, unit) => { if (v === null || v === undefined || !Number.isFinite(v) || v < B[k][0] || v > B[k][1]) bad.push(`${what}: between ${B[k][0]} and ${B[k][1]} ${unit}`); };
  out('w', ed.w, 'Ridge band half-width', '°');
  if (Number.isFinite(ed.w) && Math.round(ed.w * 2) !== ed.w * 2) bad.push('Ridge band half-width: in half degrees');
  out('minWind', ed.minWind, 'Minimum wind', 'm/s');
  out('hold', ed.hold, 'Side hold', 's');
  out('release', ed.release, 'Time to release', 's');
  if (Number.isFinite(ed.hold) && !Number.isInteger(ed.hold)) bad.push('Side hold: whole seconds');
  if (Number.isFinite(ed.release) && !Number.isInteger(ed.release)) bad.push('Time to release: whole seconds');
  // the three storm limits are sent together, so once one changes each must be known
  const sw = !live || stormWrite(live, ed);
  for (const [k, what] of [['wind', 'Storm limit, windward'], ['ridge', 'Storm limit, along the ridge'], ['calm', 'Storm limit, leeward']]) {
    if (ed[k] === null || ed[k] === undefined) { if (sw) bad.push(`${what}: not read from FarmNet, and the three are sent together`); }
    else { out(k, ed[k], what, 'm/s'); if (Number.isFinite(ed[k]) && !Number.isInteger(ed[k]) && (sw || !live)) bad.push(`${what}: whole m/s only (FarmNet shows a half rounded)`); }
  }
  if (ed.calm > HIGHEST_CALM) bad.push(`Storm limit, leeward: ${ed.calm} m/s is above ${HIGHEST_CALM}, the highest tried on FB1`);
  if ([ed.wind, ed.ridge, ed.calm].every(Number.isFinite) && !(ed.wind <= ed.ridge && ed.ridge <= ed.calm)) bad.push('The limits must rise: windward ≤ along the ridge ≤ leeward');
  for (const [k, lim] of [['exposed', ed.wind], ['ridge', ed.ridge], ['sheltered', ed.calm]]) {
    const s = ed.steps?.[k];
    if (!s) continue;
    if (!(s[0] >= B.step[0] && s[0] < s[1] && s[1] <= B.step[1])) bad.push(`Cap steps, ${SECTOR_WORDS[k]}: 75 % under 50 %, between ${B.step[0]} and ${B.step[1]} m/s`);
    else if (Number.isFinite(lim) && s[1] >= lim) warn.push(`Cap steps, ${SECTOR_WORDS[k]}: the 50 % step (${s[1]} m/s) is not under the storm limit (${lim} m/s), so the cap never acts before the storm`);
  }
  if (Number.isFinite(ed.wind) && ed.minWind >= ed.wind) warn.push(`Minimum wind ${ed.minWind} m/s is not under the windward limit (${ed.wind} m/s): the zones change only once the windows are already shut`);
  if (live && Number.isFinite(live.wind) && ed.wind > live.wind) warn.push(`The windward windows stay open in more wind than before (up to ${ed.wind} m/s).`);
  if (live && Number.isFinite(live.ridge) && ed.ridge > live.ridge) warn.push(`The windows stay open in more wind along the ridge than before (up to ${ed.ridge} m/s).`);
  if (live && ed.calm > live.calm) warn.push(`The leeward windows stay open in more wind than before (up to ${ed.calm} m/s).`);
  if (live && ed.w > live.w) warn.push('A wider ridge band: winds that counted as on a slope now count as along the ridge (the higher limit).');
  if (live && ed.release < live.release) warn.push('A shorter release: the windows reopen sooner after a gust, and cycle more.');
  return { bad, warn };
}

// ── the simple page (owner, 22 Dec 2026): one opening temperature, one angle, and for each sector "fully open to" and "closed above" ──
// face: the wind on the window's own slope, ridge: along the ridge, lee: from behind. mid: where the 75 % step gives way to 50 %, put
// there by the system half-way, and left out (100 → 50 at once) when the two numbers are 1 m/s apart or less.
export const SECTORS = ['face', 'ridge', 'lee'];
const STEPS_AT = { face: 'exposed', ridge: 'ridge', lee: 'sheltered' }, LIMIT_AT = { face: 'wind', ridge: 'ridge', lee: 'calm' };
export const SECTOR_AT = { exposed: 'face', ridge: 'ridge', sheltered: 'lee' };
// both face steps under any wind that counts: 50 % from the moment the wind is on the slope, which starts at the minimum wind (22 Dec 2026)
const AT_ONCE = [0.5, 0.6];
const midOf = (full, shut) => (shut - full <= 1 ? full : (full + shut) / 2);

// the live values (liveSettings of the page) → { w, z: { face: { full, mid, shut }, … } }, or null while something is not read.
// Under the minimum wind no zone is taken, so a face or ridge step below it only acts from the minimum wind on
export function simpleOf(L) {
  const z = {};
  for (const k of SECTORS) {
    const s = L?.steps?.[STEPS_AT[k]], shut = L?.[LIMIT_AT[k]];
    if (!s || !Number.isFinite(shut) || !Number.isFinite(L.minWind) || !Number.isFinite(L.w)) return null;
    const lo = k === 'lee' ? 0 : L.minWind, full = Math.min(shut, Math.max(lo, s[0])), mid = Math.min(shut, Math.max(lo, s[1]));
    z[k] = { full, mid: mid - full < 0.15 ? full : mid, shut };
  }
  return { w: L.w, z };
}
// [from, to, largest opening %] up to where it closes
export const bandsOf = q => [[0, q.full, 100], [q.full, q.mid, 75], [q.mid, q.shut, 50]].filter(([a, b]) => b - a > 1e-9);
// one press of + or −: to the next whole m/s, the middle step put half-way again; null when it would go past its bounds
// was: the live sector — back on its two numbers, its own middle step comes back too
export function nudge(q, key, d, was = null) {
  const v = d > 0 ? Math.floor(q[key]) + 1 : Math.ceil(q[key]) - 1, full = key === 'full' ? v : q.full, shut = key === 'shut' ? v : q.shut;
  if (was && full === was.full && shut === was.shut) return { ...was };
  return full >= 1 && full < shut && shut <= HIGHEST_CALM ? { full, mid: midOf(full, shut), shut } : null;
}
const sameQ = (a, b) => a.full === b.full && a.mid === b.mid && a.shut === b.shut;
// what FarmNet has to hold for it: the live values, with the sectors that were changed written anew. The minimum wind is the face's
// "fully open to": from there on the wind counts as on a slope
export function designFrom(s, L) {
  const was = simpleOf(L), out = { ...L, w: s.w, steps: { ...L.steps } };
  for (const k of SECTORS) {
    const q = s.z[k];
    if (sameQ(q, was.z[k])) continue;
    out[LIMIT_AT[k]] = q.shut;
    if (k === 'face') out.minWind = q.full;
    out.steps[STEPS_AT[k]] = q.mid > q.full ? [q.full, q.mid] : k === 'face' ? [...AT_ONCE] : [q.full, r2(q.full + 0.1)];
  }
  return out;
}
// why it cannot be saved, in the page's words
export function simpleWrong(s, L) {
  const bad = [], z = s.z, was = simpleOf(L), B = BOUNDS;
  if (!(s.w >= B.w[0] && s.w <= B.w[1])) bad.push(`The angle is between ${B.w[0]} and ${B.w[1]}°.`);
  if (!sameQ(z.face, was.z.face)) {
    if (z.face.full < B.minWind[0] || z.face.full > B.minWind[1]) bad.push(`Windward windows: fully open to between ${B.minWind[0]} and ${B.minWind[1]} m/s.`);
    if (z.face.shut > B.wind[1]) bad.push(`Windward windows: closed above ${B.wind[1]} m/s at most.`);
  }
  if (z.face.full > z.ridge.full || z.ridge.full > z.lee.full) bad.push('"Fully open to" must rise: windward, then along the ridge, then leeward.');
  if (z.face.shut > z.ridge.shut || z.ridge.shut > z.lee.shut) bad.push('"Closed above" must rise: windward, then along the ridge, then leeward.');
  return bad;
}
// the value most of them hold, and which do not: [{ name, v }] → { v, odd: [names] }
// as many of the one as of the other: the lower values, the stricter limits
export function commonOf(list) {
  const n = new Map(); list.forEach(x => { const k = JSON.stringify(x.v); n.set(k, (n.get(k) || 0) + 1); });
  const sum = k => [JSON.parse(k)].flat().reduce((a, x) => a + (Number(x) || 0), 0), top = [...n].sort((a, b) => b[1] - a[1] || sum(a[0]) - sum(b[0]))[0];
  return top ? { v: JSON.parse(top[0]), odd: list.filter(x => JSON.stringify(x.v) !== top[0]).map(x => x.name) } : { v: null, odd: [] };
}
// a window's largest opening as FarmNet holds it (climate_diy_get): { open, on } — on: both storm steps work. null: not as known here
export function stepsOn(read) {
  const d = read?.diy ?? read, open = Number(d?.time?.[0]?.bv), inf = Array.isArray(d?.influe) ? d.influe : [];
  return !Array.isArray(d?.time) || !Number.isFinite(open) ? null : { open, on: inf.length === 2 && inf.every(f => (Array.isArray(f?.en) ? f.en[0] : f?.en) === true) };
}
// what a house's windows are on: the word of its card and the page's switch. w: { off, over, overPos, temp }
export function modeOf(ws) {
  if (!ws.length) return { mode: null, text: '' };
  const kind = w => (w.over ? 'over' : w.off ? 'off' : 'auto'), kinds = new Set(ws.map(kind)), mode = kinds.size > 1 ? 'mixed' : kind(ws[0]);
  const one = k => { const c = commonOf(ws.map(w => ({ name: '', v: w[k] ?? null }))); return c.odd.length ? null : c.v; };
  const n = x => String(Math.round(x * 10) / 10);
  if (mode === 'over') { const p = one('overPos'); return { mode, text: p === null ? 'OVR' : `OVR ${n(p)} %` }; }
  if (mode === 'auto') { const t = one('temp'); return { mode, text: t === null ? 'AUTO' : `AUTO ${n(t)}°` }; }
  return { mode, text: mode === 'off' ? 'OFF' : 'MIXED' };
}
export const hoursOf = s => { const m = Math.max(0, Math.round(s / 60)); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; };
// why the windows of a slope are where they are. w: { off, over, overLeft, storm, limNow, cap, release }, speed: the 2-minute wind
export function whyOf(w, speed) {
  const n = x => String(Math.round(x * 10) / 10), high = w.limNow !== null && speed !== null && speed > w.limNow;
  const storm = high ? `storm: ${n(speed)} is above ${n(w.limNow)} m/s` : `storm: opens again after ${w.release ? hoursOf(w.release) : 'a while'} of less wind`;
  if (w.storm) return { kind: 'storm', text: w.over ? `${storm} (override waiting)` : storm };
  if (w.over) return { kind: 'over', text: `override${w.overLeft ? `, ${hoursOf(w.overLeft)} left` : ''}` };
  if (w.off) return { kind: 'off', text: 'Off: kept closed' };
  if (w.cap !== null && w.cap < 100) return { kind: 'step', text: `storm step, at most ${Math.round(w.cap)} %` };
  return { kind: 'auto', text: 'follows the temperature' };
}

// ── the replay (simulator: windsim/, a copy of farmnet-windows-setting/sim) ───────────────────────────────────────────────
// a design for the simulator's fb1Bay1 from the page's settings
export const simDesign = (LIVE, s) => ({ ...LIVE, hw: s.w, exposed: s.wind, ridge: s.ridge, sheltered: s.calm, minWind: s.minWind, sideHold: s.hold,
  releaseDelay: s.release, steps: { exposed: s.steps.exposed || LIVE.steps.exposed, ridge: s.steps.ridge || LIVE.steps.ridge, sheltered: s.steps.sheltered || LIVE.steps.sheltered } });

// the station's minutes → one trace for the simulator at dt seconds: each minute's speed and direction held for the minute,
// a small seeded wobble so that the 2-minute averages move as they do on the station (the history has one value a minute).
// rows: [{ speed, dir }] (null where the station gave nothing: the last value is held)
export function traceOf(rows, dt = 10, seed = 7) {
  let s = seed; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  const out = []; let sp = null, dr = null;
  for (const r of rows) {
    if (r.speed !== null && r.speed !== undefined) sp = r.speed;
    if (r.dir !== null && r.dir !== undefined) dr = r.dir;
    if (sp === null || dr === null) continue;
    for (let k = 0; k < 60 / dt; k++) out.push({ wind_speed: Math.max(0, sp * (1 + 0.12 * rnd())), wind_dir: m360(dr + 14 * rnd()), t_out: 22, rad: 300 });
  }
  return out;
}
// live and edited through the simulator → { rows: [{ what, a, b }], broken: [..] (edited only), hours }
export function replay(sim, liveS, editS, traces) {
  const run = s => { const set = sim.fb1Bay1(simDesign(sim.LIVE, s), { dt: 10 }); return sim.evaluate(set, traces); };
  const A = run(liveS), Bx = run(editS), pick = (r, n) => r[n] || {};
  const rows = [];
  for (const [n, word] of [['S2_Win1', 'South'], ['S2_Win2', 'North']]) {
    const a = pick(A, n), b = pick(Bx, n);
    rows.push({ what: `${word} windows · storm shuts`, a: a.closures, b: b.closures, better: 'less' });
    rows.push({ what: `${word} windows · time shut by storm`, a: a.stormPct, b: b.stormPct, unit: '%', better: 'less' });
    rows.push({ what: `${word} windows · short cycles`, a: a.shortCycles, b: b.shortCycles, better: 'less' });
    rows.push({ what: `${word} windows · time open`, a: a.openPct, b: b.openPct, unit: '%', better: 'more' });
  }
  const brk = sim.broken(Bx).filter(x => /^S2_Win[12]:/.test(x));
  return { rows, broken: brk, hours: pick(Bx, 'S2_Win1').hours ?? null };
}
