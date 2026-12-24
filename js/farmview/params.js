// Farm view › device window: reading FarmNet's climate_params the same way everywhere (READ ONLY; 12 Dec 2026).
// A FarmNet climate_params answer is { funList: [{ id, name, devList: [{ id, name, paramList: [{ N, V, U, L, H, D, EEN, DEN,
// SF, CLT: [{ N, V }] }] }] }] }: a function (block) holds one entry a device. Blocks are matched by FarmNet's block id first and
// by name second (the names are FarmNet's translations and may change).
import { num, NO_SENSOR } from '../farmnet/shell.js';

export const BLOCK = {
  pulse: [0, 'Pulse Ctrl'], override: [1, 'Override Ctrl'], custom: [2, 'Custom Strategy'], external: [3, 'External Ctrl'],
  storm: [4, 'Storm Limit'], frost: [5, 'Frost Limit'], rain: [6, 'Rain Limit'], humid: [10, 'Humid. Ctrl.'], cool: [11, 'Cooling Ctrl'],
  vent: [14, 'Vent. Ctrl.'], prio: [17, 'Priority Settings'], shade: [23, 'Shading Ctrl'], avoid: [21, 'Avoid Light Emission'],
  blackout: [22, 'Blackout Ctrl'], thermal: [24, 'Thermal Ctrl'], linear: [25, 'Linear Ctrl'], config: [27, 'Config'], status: [28, 'Status'],
};
const norm = s => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

// a number from a FarmNet value, null for "no value" and for FarmNet's "no sensor" (65535)
export const val = x => { const n = num(x); return n === null || NO_SENSOR(n) ? null : n; };

// one device's block: { fun, dev, get(name|regex) → param|null, n(name|regex) → number|null, opt(name|regex) → option name|null }
export function blockOf(funList, devName, key) {
  const [id, name] = BLOCK[key];
  const fun = (funList || []).find(f => Number(f.id) === id) || (funList || []).find(f => norm(f.name) === norm(name));
  const dev = fun && (fun.devList || []).find(d => d.name === devName);
  if (!dev) return null;
  const list = dev.paramList || [];
  const get = k => list.find(p => (k instanceof RegExp ? k.test(String(p.N ?? '')) : norm(p.N) === norm(k))) || null;
  return { fun, dev, list, get, n: k => { const p = get(k); return p ? val(p.V) : null; }, opt: k => { const p = get(k); return p ? optName(p) : null; } };
}
// the option name whose value is the parameter's value ("Storm Limit" for an Activation Condition of 4)
export const optName = p => { const x = val(p?.V); return x === null ? null : ((p.CLT || []).find(o => String(num(o.V)) === String(x))?.N ?? null); };
export const isDiy = p => p?.DEN === true;

// everything of one device, by block
export function deviceOf(funList, devName) {
  const out = { name: devName };
  Object.keys(BLOCK).forEach(k => { out[k] = blockOf(funList, devName, k); });
  out.isPosition = !!out.status?.get('Calculated Position') || !!out.status?.get('Drive Position');
  out.isSwitch = !out.isPosition && !!out.status?.get('Switch Status');
  return out;
}

// the typeId of the device type that holds a device, from climate_status's typeList, found by name (never hard-coded)
export const typeOfDevice = (status, devName) => (status?.typeList || []).find(t => (t.devList || []).some(d => d.name === devName)) || null;
export const typeByName = (status, re) => (status?.typeList || []).find(t => re.test(String(t.typeName || ''))) || null;

// seconds as h:mm:ss
export const hms = s => { const x = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(x / 3600)}:${String(Math.floor(x % 3600 / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
