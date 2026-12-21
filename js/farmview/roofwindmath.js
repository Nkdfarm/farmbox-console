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
export const ZONE_NAME = { N: 'North zone', S: 'South zone', R: 'Along the ridge' };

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
export const SECTOR_WORDS = { exposed: 'wind on its slope', ridge: 'wind along the ridge', sheltered: 'wind on the other slope' };

// a window's storm limits from its storm rule (windmath.js stormRule): the old logic (one signal: base and base − 11) or the
// new (a side signal and a "ridge only" one). Anything else → { logic: 'other' }: shown, never edited from the page
export function limitsOf(rule) {
  if (!rule || rule.base === null || rule.base === undefined) return { logic: 'unknown' };
  const ridge = rule.moves.filter(m => /ridge only/i.test(m.name)), side = rule.moves.filter(m => !/ridge only/i.test(m.name));
  const bad = rule.moves.some(m => m.by === null || m.by > 0);
  if (bad || side.length !== 1 || ridge.length > 1) return { logic: 'other', calm: rule.base };
  // the limits are whole m/s (owner, 21 Dec 2026), which FarmNet reads back as they are; it rounds only a half shift (−8.5 reads −9:
  // farmnet-windows-setting/docs/farmnet-learned.md). A half set by hand on FarmNet shows as the whole next to it: the controller's
  // own value (cal, confirmBy) puts the real one back when that sector is on, and a half is never saved again (settingsChecks)
  return { logic: ridge.length ? 'new' : 'old', calm: rule.base, wind: r2(rule.base + side[0].by), ridge: ridge.length ? r2(rule.base + ridge[0].by) : null,
    sure: { calm: true, wind: true, ridge: true },
    sideId: side[0].id ?? null, ridgeId: ridge[0]?.id ?? null, sideName: side[0].name, ridgeName: ridge[0]?.name ?? null };
}
// the limit the controller is using now (its Storm Wind Speed, "cal") in a sector known from the statuses → { key, value } when it
// settles a rounded read (within 0.5 of it), else null: a value further off is a read of another moment (the statuses and the
// parameters are read apart), never taken
const KEY_OF = { exposed: 'wind', ridge: 'ridge', sheltered: 'calm' };
export function confirmBy(lim, sector, cal) {
  const key = KEY_OF[sector];
  if (!key || !lim || (lim.logic !== 'new' && lim.logic !== 'old') || !Number.isFinite(cal) || !Number.isFinite(lim[key])) return null;
  return Math.abs(cal - lim[key]) <= 0.5 + 1e-9 ? { key, value: r2(cal) } : null;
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

// why a window is where it is, in words. w: { pos, cap, lim, sector, storm, timer, release, over, overEnd, logic, speed }
export function reasonOf(w) {
  const ms = x => (x === null || x === undefined ? '—' : (Math.round(x * 10) / 10).toFixed(1));
  if (w.over) return { kind: 'override', text: `Override${w.overPos !== null && w.overPos !== undefined ? ` at ${Math.round(w.overPos)} %` : ''}${w.overLeft ? ` · ends in ${mmss(w.overLeft)}` : ''}${w.storm ? ' · the storm limit still shuts it' : ''}` };
  if (w.storm && w.speed !== null && w.lim !== null && w.speed > w.lim) return { kind: 'storm', text: `Storm: ${ms(w.speed)} > ${ms(w.lim)} m/s · ${SECTOR_WORDS[w.sector] || 'limit'}` };
  if (w.storm) {
    const left = w.release !== null && w.timer !== null ? Math.max(0, w.release - w.timer) : null;
    return { kind: 'release', text: `Shut · reopens${left !== null ? ` in ${mmss(left)}` : ''} if the wind stays under ${ms(w.lim)} m/s` };
  }
  if (w.pos !== null && w.pos > 0.5) return { kind: 'open', text: `Ventilating · ${w.logic === 'new' ? SECTOR_WORDS[w.sector] || '' : 'old logic'}${w.cap !== null && w.cap < 100 ? ` · capped at ${Math.round(w.cap)} %` : ''}` };
  return { kind: 'closed', text: `Closed · no ventilation asked${w.logic === 'new' && w.sector ? ` · ${SECTOR_WORDS[w.sector]}` : ''}` };
}
export const mmss = s => { const x = Math.max(0, Math.round(s)); return x >= 3600 ? `${Math.floor(x / 3600)} h ${Math.floor(x % 3600 / 60)} min` : `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };

// today's counts of one window from its calculated position, one value a minute: minutes open, storm shuts (from open to 0
// while its activation condition is the storm), short cycles (shut again less than 5 minutes after it reopened)
export function countsOf(pos, act) {
  let open = 0, shuts = 0, short = 0, was = null, reopened = null;
  pos.forEach((p, i) => {
    if (p === null || p === undefined) return;
    const isOpen = p > 0.5;
    if (isOpen) open++;
    if (was !== null && !was && isOpen) reopened = i;
    if (was && !isOpen && act?.[i] === 4) { shuts++; if (reopened !== null && i - reopened < 5) short++; }
    was = isOpen;
  });
  return { open, shuts, short };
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
  // a storm limit not known exactly (live null: the read was rounded) and left empty is no change; once one changes, all three go
  const storm = stormWrite(live, ed);
  if (storm) [['wind', 'Storm limit, wind on its slope'], ['ridge', 'Storm limit, along the ridge'], ['calm', 'Storm limit, other slope']]
    .forEach(([k, what]) => { if (!same(live[k], ed[k])) rows.push({ what, from: live[k] ?? (live.about?.[k] || null), to: ed[k], unit: 'm/s', perWindow: true }); });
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
  // the three storm limits are sent together, so once one changes each must be typed in: one FarmNet shows rounded is left empty
  const sw = !live || stormWrite(live, ed);
  for (const [k, what] of [['wind', 'Storm limit, wind on its slope'], ['ridge', 'Storm limit, along the ridge'], ['calm', 'Storm limit, other slope']]) {
    if (ed[k] === null || ed[k] === undefined) { if (sw) bad.push(`${what}: type it — the three are sent together, and FarmNet shows this one rounded${live?.about?.[k] ? ` (${live.about[k]} m/s)` : ''}`); }
    else { out(k, ed[k], what, 'm/s'); if (Number.isFinite(ed[k]) && !Number.isInteger(ed[k]) && (sw || !live)) bad.push(`${what}: whole m/s only (FarmNet shows a half rounded)`); }
  }
  if (ed.calm > HIGHEST_CALM) bad.push(`Storm limit, other slope: ${ed.calm} m/s is above ${HIGHEST_CALM}, the highest tried on FB1`);
  if ([ed.wind, ed.ridge, ed.calm].every(Number.isFinite) && !(ed.wind <= ed.ridge && ed.ridge <= ed.calm)) bad.push('The limits must rise: wind on its slope ≤ along the ridge ≤ other slope');
  for (const [k, lim] of [['exposed', ed.wind], ['ridge', ed.ridge], ['sheltered', ed.calm]]) {
    const s = ed.steps?.[k];
    if (!s) continue;
    if (!(s[0] >= B.step[0] && s[0] < s[1] && s[1] <= B.step[1])) bad.push(`Cap steps, ${SECTOR_WORDS[k]}: 75 % under 50 %, between ${B.step[0]} and ${B.step[1]} m/s`);
    else if (Number.isFinite(lim) && s[1] >= lim) warn.push(`Cap steps, ${SECTOR_WORDS[k]}: the 50 % step (${s[1]} m/s) is not under the storm limit (${lim} m/s), so the cap never acts before the storm`);
  }
  if (Number.isFinite(ed.wind) && ed.minWind >= ed.wind) warn.push(`Minimum wind ${ed.minWind} m/s is not under the limit on its slope (${ed.wind} m/s): the zones change only once the windows are already shut`);
  if (live && Number.isFinite(live.wind) && ed.wind > live.wind) warn.push(`The windows stay open in more wind on their own slope than before (up to ${ed.wind} m/s).`);
  if (live && Number.isFinite(live.ridge) && ed.ridge > live.ridge) warn.push(`The windows stay open in more wind along the ridge than before (up to ${ed.ridge} m/s).`);
  if (live && ed.calm > live.calm) warn.push(`The windows stay open in more wind from the other slope than before (up to ${ed.calm} m/s).`);
  if (live && ed.w > live.w) warn.push('A wider ridge band: winds that counted as on a slope now count as along the ridge (the higher limit).');
  if (live && ed.release < live.release) warn.push('A shorter release: the windows reopen sooner after a gust, and cycle more.');
  return { bad, warn };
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
// tomorrow's hourly forecast → rows a minute (the station read 0.9–2× the model on 20–21 Dec: `k` scales it)
export function forecastRows(hours, k = 1.3) {
  const out = [];
  for (const h of hours) for (let i = 0; i < 60; i++) out.push({ speed: h.speed === null ? null : h.speed * k, dir: h.dir });
  return out;
}

// live and edited through the simulator → { rows: [{ what, a, b }], broken: [..] (edited only), hours }
export function replay(sim, liveS, editS, traces) {
  const run = s => { const set = sim.fb1Bay1(simDesign(sim.LIVE, s), { dt: 10 }); return sim.evaluate(set, traces); };
  // a storm limit known only rounded (null) runs at the value read (liveS.read), as near as the page knows it
  const fill = x => ({ ...x, ...Object.fromEntries(['wind', 'ridge', 'calm'].map(k => [k, x[k] ?? liveS[k] ?? liveS.read?.[k] ?? null])) });
  const A = run(fill(liveS)), Bx = run(fill(editS)), pick = (r, n) => r[n] || {};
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
