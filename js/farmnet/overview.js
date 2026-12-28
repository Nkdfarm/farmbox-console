// FarmNet shared helpers: the plan of each farm's bays (Farm view), live values and history, and the centre and mixer buttons (Irrigation, Mixing). The Overview tab itself is gone (17 Dec 2026).
import { lineChart } from '../connect.js';
import { el, fmtNum } from '../ui.js';
import { pause, resume, startIrrigation, startMixing, stop } from './commands.js';
import { tagCmd } from '../registry.js';
import { LIGHT_TIP, WM2, isKlux, toWm2 } from './light.js';
import { GROUPS, NO_SENSOR, ask, bad, btn, colour, isReplay, fnTime, nowLocal, num } from './shell.js';

// live values of any number of sources: the function takes 2000 characters of ids a call, so several calls when needed
export async function realOf(farm, ids) {
  const list = [...new Set(ids)];
  const chunks = [];
  let cur = [];
  list.forEach(i => { if (cur.length && cur.join(',').length + i.length + 1 > 1800) { chunks.push(cur); cur = []; } cur.push(i); });
  if (cur.length) chunks.push(cur);
  const got = await Promise.all(chunks.map(c => ask(farm, 'source_real', { srcId: c.join(',') })));
  return got.flatMap(x => x || []);
}

// ═══ The bay plan ═══════════════════════════════════════════════════════════
// Which of FarmNet's sources belong to which bay. FarmNet groups by its own climate zones; the bays are the
// farm's (FarmBox1: 8 bays of 9.6 × 52 m, supabase/data/farmbox1.sql). Owner, 5 Nov 2026: "FN_ETH_33 and
// FN_ASM_2 is bay 7, FN_ETH_31 are bay 5-6-7, FN_ETH_32 is bay 1-2-3-4, other i do not know now". Corrected the
// same day: "strawberry air temp is eth33 … s3 win1 and win2 are the windows, custom equipment is the strawberry
// position 0% bottom, 100% top. EBB and flow and NFT: eth2 [FN_ETH_32] air sensor, screen s2 win1,2,3,4; vines air
// and medium sensor asm2 and eth31 only air sensor". Corrected 21 Nov 2026 from FarmNet's own readings: FN_ASM_1 and FN_ASM_2
// ("Soil Humid. %") both rise 1–9 min after every Strawberry vegetative run (17–20 Nov) and not at the tomato runs, so both
// are in Bay 8 (plan-irrigation-windows-2026-11-21); the vines have FN_ETH_31 only (air). The vines' six vents are still
// ASSUMED two a bay, in FarmNet's order: each one shows its own name, so a wrong guess shows and is corrected here.
// Moved 15 Dec 2026 (owner, from FarmNet's history 13–15 Dec): FN_ASM_1 rises 4–8 min after every Tomato establishment shot
// (valve "Bay 7") and FN_ASM_2 after every Cucumber establishment shot (valve "Bay 6"); neither at Strawberry vegetative
// (Bay 8), whose own slab sensor sends nothing to FarmNet. So FN_ASM_1 is Bay 7, FN_ASM_2 Bay 6, Bay 8 has air only.
// Owner, 9 Dec 2026 (FarmNet's Vent. Ctrl. pages): NFT E&F has eight vents S2_Win1–8, Vine crops six S1_Win1–6,
// Strawberries two S3_Win1–2 — two a bay everywhere. Each is named by its bay and its side, "Vent 1S", "Vent 1N": north
// is the bay's right side on the plan, south its left (owner); the bay's first window is taken as S, the second as N
// (FarmNet's order left to right across the house). Owner, 20 Dec 2026: Win1 is checked on site, it is the south one; the
// others follow the same order and have not been looked at one by one.
export const PLANS = {
  FB1: {
    bays: [[1, 'Ebb & flow'], [2, 'NFT'], [3, 'NFT'], [4, 'NFT'], [5, 'Vines'], [6, 'Vines'], [7, 'Vines'], [8, 'Strawberries']],
    zones: [
      { fn: 'NFT E&F', bays: [1, 2, 3, 4], vents: ['S2_Win1', 'S2_Win2', 'S2_Win3', 'S2_Win4', 'S2_Win5', 'S2_Win6', 'S2_Win7', 'S2_Win8'], shade: 'S2_Shade' },
      { fn: 'Vine crops', bays: [5, 6, 7], vents: ['S1_Win1', 'S1_Win2', 'S1_Win3', 'S1_Win4', 'S1_Win5', 'S1_Win6'], shade: 'S1_Shade' },
      // the zone's custom equipment is the height of the strawberries: 0 % at the bottom, 100 % at the top
      { fn: 'Strawberries', bays: [8], vents: ['S3_Win1', 'S3_Win2'], shade: 'S3_Shade', lift: 'Strawberry position' },
    ],
    // the first sensor of a bay is the one shown big; one that serves several bays is marked "zone sensor"
    sensors: { 1: ['FN_ETH_32'], 2: ['FN_ETH_32'], 3: ['FN_ETH_32'], 4: ['FN_ETH_32'], 5: ['FN_ETH_31'], 6: ['FN_ETH_31', 'FN_ASM_2'], 7: ['FN_ETH_31', 'FN_ASM_1'], 8: ['FN_ETH_33'] },
    // the sensors that also read the growing medium: of the rest of their values, light and CO2 are the air's, battery and signal the sensor's own, the others the medium's
    medium: ['FN_ASM_1', 'FN_ASM_2'],
    // what each sensor reads (owner, 5 and 8 Nov: "asm2 air and soil, eth31 air", "eth33 air", "eth2 air"). They hang at different heights, so two in one bay read a little apart
    kinds: { FN_ETH_31: 'air', FN_ETH_32: 'air', FN_ETH_33: 'air', FN_ASM_1: 'air and soil', FN_ASM_2: 'air and soil' },
    valves: { 1: ['EBB 1A', 'EBB 1B'], 2: ['NFT Bay234'], 3: ['NFT Bay234'], 4: ['NFT Bay234'], 5: ['Bay 5'], 6: ['Bay 6'], 7: ['Bay 7'], 8: ['Bay 8'] },
  },
};

// the plan with each place's source: { bays: [{ n, kind, zone, vents, sensors, valves, shared }], zones, weather, ids }
export function planOf(P, src) {
  const ids = [];
  const take = s => { if (s) ids.push(s.id); return s || null; };
  const last = s => s.path[s.path.length - 1];
  const clim = (zone, dev, label) => take(src.find(s => s.group === 'climate' && s.path[0] === zone && s.path[1] === dev && s.path[2] === 'Status' && s.label === label));
  // a vent's, a screen's or a lift's position is FarmNet's "Calculated Position" (owner, 8 Dec 2026: "the real vent
  // position is the calculated one"); "Actual Position" only for a device that has no calculated one
  const posOf = (zone, dev) => clim(zone, dev, 'Calculated Position') || clim(zone, dev, 'Actual Position');
  const sensorOf = name => {
    const t = take(src.find(s => s.group === 'general' && last(s) === name && s.label === 'Air Temp'));
    const rh = take(src.find(s => s.group === 'general' && last(s) === name && s.label === 'Relative RH'));
    // an FN_ASM is one body that reads the air and the soil at once. Its other values are sorted by what they read:
    // light and CO2 are the air's, battery and signal the sensor's own, the rest the growing medium's
    const rest = (P.medium || []).includes(name) ? src.filter(s => s.group === 'general' && last(s) === name && s.label !== 'Air Temp' && s.label !== 'Relative RH') : [];
    const isDevice = s => /batter|signal|rssi/i.test(s.label);
    const device = rest.filter(isDevice).map(take);
    const air = rest.filter(s => !isDevice(s) && /light|lux|co2/i.test(s.label)).map(take);
    const medium = rest.filter(s => !air.includes(s) && !device.includes(s)).map(take);
    return { name, kind: (P.kinds || {})[name] || '', t, rh, air, device, medium };
  };
  const valveOf = name => ({ name, s: take(src.find(s => s.group === 'irrigate' && s.path[1] === 'Valve' && s.path[2] === name && s.label === 'Switch Status')) });
  const zones = P.zones.map(z => {
    // every switched device of the zone (fans, fogging, cooling), from FarmNet's own list
    const devs = [...new Set(src.filter(s => s.group === 'climate' && s.path[0] === z.fn && s.path[2] === 'Status' && s.label === 'Switch Status').map(s => s.path[1]))]
      .map(d => ({ name: d, s: clim(z.fn, d, 'Switch Status') }));
    // the zone's custom equipment (FB1's strawberries: their height), its position read like a vent's
    let liftS = null;
    if (z.lift) {
      const pos = src.filter(s => s.group === 'climate' && s.path[0] === z.fn && s.path[1] !== z.shade && !z.vents.includes(s.path[1]) && /position/i.test(s.label));
      const custom = pos.filter(s => /custom/i.test(s.path[1]));
      liftS = take(custom.find(s => s.label === 'Calculated Position') || custom.find(s => s.label === 'Actual Position') || custom[0]
        || pos.find(s => s.label === 'Calculated Position') || pos.find(s => s.label === 'Actual Position'));
    }
    return { ...z, shadeS: posOf(z.fn, z.shade), liftS, devs };
  });
  const uses = {};
  Object.values(P.sensors).forEach(l => l.forEach(n => { uses[n] = (uses[n] || 0) + 1; }));
  const sensors = new Map();
  const bays = P.bays.map(([n, kind]) => {
    const zone = zones.find(z => z.bays.includes(n)) || null;
    const at = zone ? zone.bays.indexOf(n) : -1, per = zone ? Math.round(zone.vents.length / zone.bays.length) : 0;
    // each vent named by its bay and side: two a bay are S (left on the plan) then N (right); one alone has no side
    const sideOf = i => per === 2 ? ['S', 'N'][i] : per > 2 ? String(i + 1) : '';
    const vents = zone ? zone.vents.slice(at * per, at * per + per).map((v, i) => ({ name: v, side: sideOf(i), label: `Vent ${n}${sideOf(i)}`, s: posOf(zone.fn, v) })) : [];
    const ss = (P.sensors[n] || []).map(name => { if (!sensors.has(name)) sensors.set(name, sensorOf(name)); return sensors.get(name); });
    return { n, kind, zone, vents, sensors: ss, shared: !!ss[0] && uses[ss[0].name] > 1, valves: (P.valves[n] || []).map(valveOf) };
  });
  const w = label => take(src.find(s => s.group === 'general' && last(s) === 'Weather Station' && s.label === label));
  const weather = [['Outside', w('Outdoor Temp'), 1], ['RH', w('Outdoor RH'), 0], ['Wind', w('Wind Speed'), 1], ['Light', w('Outdoor Light'), 1]];
  // the wind's direction, 0–360° (FN_LINK sensor type 30); its label is not seen yet, so found by its words
  const windDir = take(src.find(s => s.group === 'general' && last(s) === 'Weather Station' && /wind\s*dir/i.test(s.label)));
  // FarmNet's own angle off the north face, 2-minute mean (20 Dec 2026): what its storm logic goes by, steadier than the vane
  const windAngle = take(src.find(s => s.group === 'general' && [s.label, last(s)].some(t => /^wind angle average 2/i.test(t))));
  return { bays, zones, weather, windDir, windAngle, ids };
}

export const valueOf = (real, s) => { if (!s) return null; const n = num(real.find(x => x.id === s.id)?.value); return n === null || NO_SENSOR(n) ? null : n; };

export function liveVals(list, real) {
  const row = el('div', 'cx-vals');
  list.forEach(p => {
    const r = real.find(x => x.id === p.id);
    const n = num(r?.value);
    const unit = r?.unit || p.unit, lit = isKlux(unit), dec = Math.min(Math.max(p.dec, 0), 3);
    const s = n === null || NO_SENSOR(n) ? '—' : lit ? fmtNum(toWm2(n), 0) : fmtNum(n, dec);
    const v = el('div', 'cx-val');
    v.title = [GROUPS[p.group], ...p.path, p.label].filter(Boolean).join(' › ') + (lit ? ` · ${LIGHT_TIP}${s === '—' ? '' : `. FarmNet: ${fmtNum(n, dec)} ${unit}`}` : '');
    v.append(el('span', 'cx-v', s), el('span', 'cx-u', s === '—' ? '' : lit ? WM2 : unit), el('span', 'cx-l', `${p.label} · ${p.path[p.path.length - 1] || ''}`));
    row.append(v);
  });
  return row;
}

// history of the chosen sensors, one chart per unit (℃ together, % together…), at most `charts`
const histMemo = new Map();
export async function history(farm, pins, minutes, charts) {
  const byUnit = [];
  pins.forEach(p => { let g = byUnit.find(x => x.unit === p.unit); if (!g) byUnit.push(g = { unit: p.unit, list: [] }); g.list.push(p); });
  const groups = byUnit.filter(g => g.unit).slice(0, charts);
  const span = minutes > 1440 ? `${Math.round(minutes / 1440)} days` : `${Math.round(minutes / 60)} h`;
  return Promise.all(groups.map(async (g, gi) => {
    const ids = g.list.map(p => p.id).join(',');
    const key = `${farm.id}|${ids}|${minutes}`;
    let m = histMemo.get(key);
    if (isReplay()) m = { at: 0, p: ask(farm, 'source_history', { srcId: ids, startTime: nowLocal(minutes), endTime: nowLocal(0) }) };   // the kept copy: never memoised
    else if (!m || Date.now() - m.at > 5 * 60000) {           // history moves slowly: asked again after 5 min
      m = { at: Date.now(), p: ask(farm, 'source_history', { srcId: ids, startTime: nowLocal(minutes), endTime: nowLocal(0) }) };
      histMemo.set(key, m);
      m.p.catch(() => histMemo.delete(key));
    }
    let d;
    try { d = await m.p; } catch (e) { return bad(`History (${g.unit}): ${e.message}`); }
    const order = (d?.idList || []).map(x => x.id);
    const rows = d?.dataList || [], lit = isKlux(g.unit);
    const series = g.list.map((p, i) => {
      const col = order.indexOf(p.id);
      const pts = col < 0 ? [] : rows.map(r => [fnTime(r[0]), num(r[col + 1])]).filter(([t, v]) => t !== null && v !== null && !NO_SENSOR(v)).map(([t, v]) => [t, lit ? toWm2(v) : v]);
      return { name: `${p.label} · ${p.path[p.path.length - 1] || ''}`, colour: colour(i + gi * 3), pts };
    });
    return lineChart(series, {}, `${lit ? WM2 : g.unit} · last ${span}`, lit ? 0 : Math.min(Math.max(g.list[0].dec, 0), 2));
  }));
}

// each button carries its registry command (data-cmd: where the replay of an AI build finds it, P5)
export const centreButtons = (ctx, c) => [
  tagCmd(btn('Start a program…', () => startIrrigation(ctx, c)), 'irrigation_program_start'),
  tagCmd(btn('Pause…', () => pause(ctx, c, null)), 'irrigation_pause'),
  tagCmd(btn('Resume', () => resume(ctx, c, null)), 'irrigation_resume'),
  tagCmd(btn('Stop the run', () => stop(ctx, c, null), 'btn btn-sm btn-danger'), 'irrigation_stop')];
// what a page drawn before its lists still offers (shell.js, ctx.partly): these ask nothing of the lists
export const urgentButtons = (ctx, c) => centreButtons(ctx, c).slice(1);
export const mixerButtons = (ctx, c, f) => [
  tagCmd(btn('Start mixing…', () => startMixing(ctx, c, f)), 'fert_program_start'), tagCmd(btn('Pause…', () => pause(ctx, c, f)), 'fert_pause'),
  tagCmd(btn('Resume', () => resume(ctx, c, f)), 'fert_resume'), tagCmd(btn('Stop', () => stop(ctx, c, f), 'btn btn-sm btn-danger'), 'fert_stop')];
