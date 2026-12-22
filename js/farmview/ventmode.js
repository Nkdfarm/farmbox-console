// Farm view: what a house's roof windows are on — Auto, an override, or Off — read from FarmNet (READ ONLY; 22 Dec 2026). For the word
// at the top right of the house's card (climate.js) and for the Roof windows page (roofwind.js), which reads fresh with askNow.
//   Off: its largest opening (Vent. Ctrl. › Max Position) is 0; Auto never goes under 50 (100, less two storm steps of 25).
//   Override: Active, or Enable with a running Timer (one that waits behind a storm is still one to end) — FarmNet leaves Enable ticked when the Timer runs out (seen on S2_Win2,
//   21 Dec 2026 22:58), so Enable counts only while its Timer still runs.
import { deviceOf, typeByName } from './params.js';
import { modeOf } from './roofwindmath.js';

// ask: (action, args) → FarmNet's answer; plan: the farm's plan (which slope each window is on). types: a Map kept by the caller, so
// that a house's window type is looked up once
export async function readVents(ask, plan, types = new Map(), only = null) {
  const zones = ((await ask('zones')) || []).filter(z => !only || z.name === only), vents = [];
  await Promise.all(zones.map(async z => {
    if (!types.has(z.id)) { const t = typeByName(await ask('climate_status', { id: z.id }), /vent window/i); types.set(z.id, t ? { typeId: Number(t.typeId), devs: (t.devList || []).map(d => ({ id: Number(d.id), name: d.name })) } : null); }
    const t = types.get(z.id);
    if (!t) return;
    const got = await ask('climate_params', { ghId: z.id, typeId: t.typeId });
    t.devs.forEach(d => vents.push({ name: d.name, devId: d.id, ghId: Number(z.id), typeId: t.typeId, zone: z.name, ...stateOf(deviceOf(got?.funList, d.name)) }));
  }));
  // the slope of each window: the plan's; without it the page sends nothing (side null): never guessed from a number
  const at = new Map();
  (plan?.bays || []).forEach(b => (b.vents || []).forEach(v => at.set(v.name, { side: v.side, label: v.label || v.name, bay: b.n })));
  vents.forEach(v => { const s = at.get(v.name); v.side = s?.side === 'S' || s?.side === 'N' ? s.side : null; v.label = s?.label || v.name; v.bay = s?.bay ?? null; });
  return vents.sort((a, b) => a.zone.localeCompare(b.zone) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export function stateOf(m) {
  const n = (b, k) => m[b]?.n(k) ?? null, timer = n('override', 'Timer'), cap = n('vent', 'Max Position');
  const over = (n('override', 'Active') ?? 0) > 0 || ((n('override', 'Enable') ?? 0) > 0 && (timer ?? 0) > 0);   // as the farmnet function's overrideRuns
  return { m, over, overPos: over ? n('override', 'Position') : null, overLeft: over ? timer : null, off: cap !== null && cap <= 0, cap,
    temp: n('vent', 'Ventilation Temp'), storm: (n('storm', 'Active') ?? 0) > 0, limNow: n('storm', 'Storm Wind Speed'), release: n('storm', 'Release Delay') };
}

// a house's word: { mode, text, storm, hot } — hot: Off, and the air is 3 °C or more over the opening temperature
export function wordOf(vents, air) {
  const temps = vents.map(v => v.temp).filter(x => x !== null), w = modeOf(vents);
  return { ...w, storm: vents.some(v => v.storm), hot: w.mode === 'off' && air !== null && air !== undefined && temps.length > 0 && air >= Math.min(...temps) + 3 };
}
