// Farm view › a roof window's settings: the reading and the checks of the editor (ventedit.js), with no network and no page —
// scripts/check-wind.mjs runs them. Five parameters of FarmNet's own ventilation and storm blocks, and nothing else.
// The bounds of the two storm limits are Naked Heart's (the farmnet function refuses outside them too: STORM in fnlink.ts);
// those of the others are FarmNet's own L … H.
export const STORM = { wind: [2, 10], calm: [2, 20] };
// how far from the way a window faces the wind still counts as on its side, in degrees (SIDE in fnlink.ts, the same bounds)
export const SIDE = [90, 135];
// how long the wind must stay under the limit before the window opens again, s (FarmNet's Release Delay, block Storm Limit; ZONE.release in fnlink.ts)
export const RELEASE = [300, 1800];
const TEMP = '°C';
// key, FarmNet's parameter (Vent. Ctrl.), what it is called here, its unit, a line of help
export const LOOP = [
  ['cap', 'Max Position', 'Largest opening (cap)', '%', 'The temperature control never opens it more than this. An override in FarmNet still can.'],
  ['temp', 'Ventilation Temp', 'Opens above', TEMP, 'Under this temperature it goes back towards closed.'],
  ['p', 'Ventilation P', 'Opening for each degree above', `% per ${TEMP}`, 'FarmNet\'s P: how strongly it answers at once.'],
  ['i', 'Ventilation I', 'Added each minute, for each degree above', `% per ${TEMP} per minute`, 'FarmNet\'s I: it builds up while the house stays warm, and holds the window open until the house is under the temperature. 0 turns it off.'],
];
export const LIMITS = [
  ['wind', 'Wind on its side', 'm/s'],
  ['calm', 'Wind on the other side', 'm/s'],
];
const n = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const same = (a, b) => a !== null && b !== null && Math.abs(a - b) < 1e-9;

// one parameter as the editor needs it, or null when FarmNet has none: { was, lo, hi, d, fixed: why it is not changed here }
export function field1(p) {
  if (!p || n(p.V) === null) return null;
  return { was: n(p.V), lo: n(p.L), hi: n(p.H), d: Number.isInteger(p.D) ? Math.max(0, Math.min(6, p.D)) : 2,
    fixed: p.EEN === false ? 'FarmNet does not let it be changed' : p.DEN === true ? 'it follows a DIY: changed on FarmNet' : '' };
}

// rule: windmath.js stormRule(...) → the two limits, or null when it is not one signal that lowers one limit (as the function asks)
export function limitsOf(rule) {
  if (!rule || rule.moves?.length !== 1 || rule.moves[0].limit === null || rule.moves[0].by > 0) return null;
  return { wind: rule.moves[0].limit, calm: rule.base, signal: rule.moves[0].name };
}

// the wind signal (FarmNet's farm measure in full) → { side, name, angle } as fnlink.ts sideRule reads it, or null when it is another shape
export function sideOfSignal(d) {
  const s = Array.isArray(d?.SRC) ? d.SRC : [], on = (k, re) => !!s[k]?.ID && re.test(String(s[k].NM ?? ''));
  const v = n(d?.CMPV1), t = n(d?.CMPT1);
  if (n(d?.TP) !== 1 || n(d?.XOR) !== 1 || n(d?.CMPT2) !== 0 || !on(0, /wind angle/i) || !on(2, /wind speed/i) || s[1]?.ID || s[3]?.ID) return null;
  if (v === null || v <= 0 || v >= 180 || (t !== 0 && t !== 1)) return null;
  return { side: t === 0 ? 'S' : 'N', name: String(d.NM ?? ''), angle: t === 0 ? 180 - v : v, over: n(d.CMPV2) };
}

// the compass arc of that side, clockwise: [from, to] in degrees; face: the bearing the north side faces
export function arcOf(side, angle, face) {
  const c = side === 'S' ? face + 180 : face, r = x => Math.round(((x % 360) + 360) % 360);
  return [r(c - angle), r(c + angle)];
}

// what the person typed against what FarmNet holds → [{ key, label, from, to, unit }]; a field left empty is unchanged
export function ventDiff(was, st) {
  const out = [];
  const one = (key, label, unit) => { const to = n(st[key]); if (n(was[key]) !== null && to !== null && !same(n(was[key]), to)) out.push({ key, label, from: n(was[key]), to, unit }); };
  LOOP.forEach(([k, , label, unit]) => one(k, label, unit));
  LIMITS.forEach(([k, label, unit]) => one(k, `Storm limit, ${label.toLowerCase()}`, unit));
  one('release', 'Opens again after a storm once the wind stayed lower for', 's');
  one('angle', 'Wind counts as on its side up to', '°');
  return out;
}

// why it cannot be sent, or null. f: { cap: field1(...), … }, min: the smallest opening FarmNet holds
export function ventWrong(diff, was, st, f, min) {
  for (const c of diff) {
    const [lo, hi] = (c.key === 'angle' ? SIDE : c.key === 'release' ? RELEASE : STORM[c.key]) || [f[c.key]?.lo ?? null, f[c.key]?.hi ?? null];
    if ((lo !== null && c.to < lo) || (hi !== null && c.to > hi)) return `${c.label}: between ${lo ?? '…'} and ${hi ?? '…'} ${c.unit}`;
  }
  const now = k => n(st[k]) ?? n(was[k]);
  if (diff.some(c => c.key === 'wind' || c.key === 'calm') && now('wind') > now('calm')) return 'The storm limit with the wind on its side cannot be above the other one';
  if (diff.some(c => c.key === 'cap') && min !== null && min !== undefined && now('cap') < min) return `The largest opening cannot be under the smallest one FarmNet holds (${min} %)`;
  if (diff.some(c => c.key === 'release' && !Number.isInteger(c.to))) return 'The release delay is a whole number of seconds';
  if (diff.some(c => c.key === 'angle' && !Number.isInteger(c.to))) return 'The wind angle is a whole number of degrees';
  if (diff.some(c => (c.key === 'wind' || c.key === 'calm') && !Number.isInteger(c.to))) return 'The storm limits are whole m/s (FarmNet shows a half rounded)';
  return null;
}

// what deserves a word before it is sent: a window that stays open in more wind, or opens wider
export function ventWarn(diff) {
  const up = k => diff.find(c => c.key === k && c.to > c.from);
  const out = [];
  if (up('wind')) out.push(`The window stays open in more wind on its own side than before (up to ${up('wind').to} m/s).`);
  if (up('calm')) out.push(`The window stays open in more wind from the other side than before (up to ${up('calm').to} m/s).`);
  if (diff.some(c => c.key === 'angle' && c.to < c.from)) out.push('The windows of this side stay open in winds that closed them before.');
  if (diff.some(c => c.key === 'release' && c.to < c.from)) out.push('It opens again sooner after a gust, and moves more often.');
  if (up('cap')) out.push(`It may open wider than now (up to ${up('cap').to} %).`);
  return out;
}

// the two commands, in the order that never leaves the window less protected in between: what protects more
// (a storm limit that goes down, a wider wind angle) is sent first, what protects less last
export function ventSteps(diff) {
  const storm = diff.filter(c => c.key in STORM), loop = diff.filter(c => !(c.key in STORM) && c.key !== 'angle' && c.key !== 'release'), rel = diff.find(c => c.key === 'release'), angle = diff.find(c => c.key === 'angle');
  const steps = [], turn = angle && { command: 'vent_side_set', changes: { angle: angle.to }, keys: ['angle'] };
  if (loop.length) steps.push({ command: 'climate_set', changes: loop.map(c => ({ param: LOOP.find(l => l[0] === c.key)[1], value: c.to })), keys: loop.map(c => c.key) });
  if (rel) steps.push({ command: 'climate_set', block: 'storm', changes: [{ param: 'Release Delay', value: rel.to }], keys: ['release'] });
  if (storm.length) steps.push({ command: 'vent_storm_set', changes: Object.fromEntries(storm.map(c => [c.key, c.to])), keys: storm.map(c => c.key) });
  const out = storm.some(c => c.to > c.from) ? steps : steps.reverse();
  return !turn ? out : angle.to > angle.from ? [turn, ...out] : [...out, turn];
}
