// Farm view › a roof window's settings: the reading and the checks of the editor (ventedit.js), with no network and no page —
// scripts/check-wind.mjs runs them. Five parameters of FarmNet's own ventilation and storm blocks, and nothing else.
// The bounds of the two storm limits are Naked Heart's (the farmnet function refuses outside them too: STORM in fnlink.ts);
// those of the others are FarmNet's own L … H.
export const STORM = { wind: [2, 10], calm: [2, 20] };
const TEMP = '°C';
// key, FarmNet's parameter (Vent. Ctrl.), what it is called here, its unit, a line of help
export const LOOP = [
  ['cap', 'Max Position', 'Largest opening', '%', 'The temperature control never opens it more than this. An override in FarmNet still can.'],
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

// what the person typed against what FarmNet holds → [{ key, label, from, to, unit }]; a field left empty is unchanged
export function ventDiff(was, st) {
  const out = [];
  const one = (key, label, unit) => { const to = n(st[key]); if (n(was[key]) !== null && to !== null && !same(n(was[key]), to)) out.push({ key, label, from: n(was[key]), to, unit }); };
  LOOP.forEach(([k, , label, unit]) => one(k, label, unit));
  LIMITS.forEach(([k, label, unit]) => one(k, `Storm limit, ${label.toLowerCase()}`, unit));
  return out;
}

// why it cannot be sent, or null. f: { cap: field1(...), … }, min: the smallest opening FarmNet holds
export function ventWrong(diff, was, st, f, min) {
  for (const c of diff) {
    const [lo, hi] = STORM[c.key] || [f[c.key]?.lo ?? null, f[c.key]?.hi ?? null];
    if ((lo !== null && c.to < lo) || (hi !== null && c.to > hi)) return `${c.label}: between ${lo ?? '…'} and ${hi ?? '…'} ${c.unit}`;
  }
  const now = k => n(st[k]) ?? n(was[k]);
  if (diff.some(c => c.key === 'wind' || c.key === 'calm') && now('wind') > now('calm')) return 'The storm limit with the wind on its side cannot be above the other one';
  if (diff.some(c => c.key === 'cap') && min !== null && min !== undefined && now('cap') < min) return `The largest opening cannot be under the smallest one FarmNet holds (${min} %)`;
  return null;
}

// what deserves a word before it is sent: a window that stays open in more wind, or opens wider
export function ventWarn(diff) {
  const up = k => diff.find(c => c.key === k && c.to > c.from);
  const out = [];
  if (up('wind')) out.push(`The window stays open in more wind on its own side than before (up to ${up('wind').to} m/s).`);
  if (up('calm')) out.push(`The window stays open in more wind from the other side than before (up to ${up('calm').to} m/s).`);
  if (up('cap')) out.push(`It may open wider than now (up to ${up('cap').to} %).`);
  return out;
}

// the two commands, in the order that never leaves the window less protected in between: a storm limit that goes up is sent last
export function ventSteps(diff) {
  const storm = diff.filter(c => c.key in STORM), loop = diff.filter(c => !(c.key in STORM));
  const steps = [];
  if (loop.length) steps.push({ command: 'climate_set', changes: loop.map(c => ({ param: LOOP.find(l => l[0] === c.key)[1], value: c.to })), keys: loop.map(c => c.key) });
  if (storm.length) steps.push({ command: 'vent_storm_set', changes: Object.fromEntries(storm.map(c => [c.key, c.to])), keys: storm.map(c => c.key) });
  return storm.some(c => c.to > c.from) ? steps : steps.reverse();
}
