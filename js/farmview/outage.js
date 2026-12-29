// Farm view › the outage strip (owner, 26 Dec 2026: "build an outage alert … just alert on overview page, no action"). On 25 Dec 2026
// the climate gateway was offline for 2 h 15: the wind read 0, so the storm protection was blind, every roof window went to 0 % and the
// houses reached 40 °C, and nothing on the Overview said so. READ ONLY, and nothing new is asked: both signs come with the page's own reads.
//   1. FarmNet's own "… Offline" alarms (alarms_now, read once a minute). FarmNet raised them about ten minutes after the values stopped.
//   2. sooner: outside temperature, RH and wind each without a value or exactly 0, for 3 minutes. The wind alone says nothing:
//      a calm reads 0 as well. An outside RH of 0 % does not exist. A controller restart (a minute or so) stays quiet.
import { el, icon, farmLocal } from '../ui.js';

const HOLD = 3 * 60000;
const GAP = 200000;          // two looks further apart than this (a hidden window) do not make one silence: the count starts again
const nameOf = a => String(a?.DES || '').replace(/-Alarm-Offline$/i, '').trim();
export const isOffline = a => /offline/i.test(a?.TP || '') || /-Offline$/i.test(a?.DES || '');
const behindClimate = n => /-W2M\d*-|^climate\s*gw-/i.test(n);                       // the weather station and the air sensors are read through it
const plain = n => n.replace(/^GW\d+-CH\d+-[^-]+-/i, '');             // "GW02-CH1-W2M00-FN_ASM_3" → "FN_ASM_3"
const earliest = list => list.map(a => a.STM).filter(Boolean).map(String).sort()[0] || null;

// does the weather station answer? true, false, or null when that cannot be told (no plan, FarmNet not answering, a kept copy)
export function stationReads(state) {
  if (!state?.plan || state.kept || state.errors?.real) return null;
  const src = ['Outside', 'RH', 'Wind'].map(l => state.plan.weather.find(r => r[0] === l)?.[1]);
  if (!src.every(Boolean)) return null;
  const v = src.map(s => state.v(s));
  return !v.every(x => x == null || x === 0);
}

// what is said, worst first → [{ level: 'bad' | 'warn', what, since: FarmNet's farm-time text | null, text, short: the same for a narrow box }]
//   silentSince: farm-time text of when the weather values stopped, once they have been gone for HOLD; else null
export function outagesOf(alarms, silentSince = null) {
  const off = (Array.isArray(alarms) ? alarms : []).filter(isOffline).map(a => ({ ...a, n: nameOf(a) }));
  const climate = off.filter(a => /^climate\s*gw$/i.test(a.n)), station = off.filter(a => /weather station$/i.test(a.n));
  const out = [];
  const blind = 'FarmNet reads the wind as 0: the storm protection is blind.';
  if (climate.length) out.push({ level: 'bad', what: 'Climate gateway offline', since: [silentSince, earliest(climate)].filter(Boolean).sort()[0] || null,
    text: `No wind, no air temperatures. ${blind} The roof windows may stay shut in the heat: check the houses.`,
    short: 'The storm protection is blind, the windows may stay shut: check the houses.' });
  else if (station.length || silentSince) out.push({ level: 'bad', what: station.length ? 'Weather station offline' : 'Weather station not answering',
    since: [silentSince, earliest(station)].filter(Boolean).sort()[0] || null, text: `${blind} Watch the wind and the roof windows.`,
    short: 'The storm protection is blind: watch the wind and the windows.' });
  const rest = off.filter(a => !climate.includes(a) && !station.includes(a) && !(climate.length && behindClimate(a.n)));
  const gw = rest.filter(a => /GW$/i.test(a.n));
  gw.forEach(a => out.push({ level: 'bad', what: `${/^irr/i.test(a.n) ? 'Irrigation gateway' : a.n} offline`, since: a.STM || null, text: 'FarmNet does not reach what is behind it.' }));
  const one = rest.filter(a => !gw.includes(a));
  if (one.length) {
    const names = [...new Set(one.map(a => plain(a.n) || a.TP))];
    out.push({ level: 'warn', what: `${names.length === 1 ? 'Sensor or module' : names.length + ' sensors or modules'} offline`, since: earliest(one),
      text: names.slice(0, 4).join(', ') + (names.length > 4 ? ` and ${names.length - 4} more` : '') });
  }
  return out;
}

const localNow = ms => farmLocal(new Date(ms).toISOString()).slice(0, 19).replace('T', ' ');
// "2026-12-25 07:49:01" → "07:49" today, "25-12 07:49" another day
const when = (s, today) => String(s).slice(0, 10) === today ? String(s).slice(11, 16) : `${String(s).slice(8, 10)}-${String(s).slice(5, 7)} ${String(s).slice(11, 16)}`;

// the strip itself, empty and hidden while all is well. paint(state) after every read; changed() when its height may have changed.
// Since 29 Dec 2026 (owner: "remove the sensor alarm line and put on FarmNet alarm box to save space") what it finds goes on the state, state.outages, and is
// said in the box "FarmNet alarms" (side.js). The strip is left where that box is not on the page (a tablet's and a phone's Climate and Cams, a Map not
// drawn yet), for the gateways and the weather station only (styles.css .fv-outage)
export function outageStrip(changed) {
  const box = el('div', 'fv-outage'); box.hidden = true; box.setAttribute('role', 'status');
  let quietFrom = null, quietAt = 0, silent = false, alarms = [], drawn = '';
  return { box, paint(state, now = Date.now()) {
    const reads = stationReads(state);
    if (reads === true) { quietFrom = null; silent = false; }
    else if (reads === false) {
      if (quietFrom === null || (!silent && now - quietAt > GAP)) quietFrom = now;
      quietAt = now;
      silent = now - quietFrom >= HOLD;
    }                                       // null: not known this time, nothing is raised and nothing is taken back
    // alarms not read this time: those of the last read stay, an outage must not look over because FarmNet did not answer
    if (!state.errors?.alarms) alarms = state.alarms || [];
    const list = outagesOf(alarms, silent ? localNow(quietFrom) : null);
    const today = localNow(now).slice(0, 10);
    const old = state.partKept && state.partAt ? ` (as FarmNet gave it at ${when(localNow(state.partAt.getTime()), today)})` : '';
    const key = JSON.stringify([list, old, today]);
    state.outages = list.map(o => ({ ...o, old, head: o.what + (o.since ? ` since ${when(o.since, today)}` : '') }));
    if (key === drawn) return;
    drawn = key;
    const worst = list.filter(o => o.level === 'bad');
    box.replaceChildren(...worst.map(o => {
      const p = el('div', `note ${o.level} fv-out`);
      p.append(icon('alert'), el('b', null, o.what + (o.since ? ` since ${when(o.since, today)}` : '')), el('span', null, o.text + old));
      return p;
    }));
    box.hidden = !worst.length;
    changed?.();
  } };
}
