// A bay's name as a link to its page (#/bay/<zone id>, bay.js), and its last drain reading as a chip. Small on purpose:
// Harvest, Scouting and FarmNet › Irrigation load it, none of them the bay page itself.
import { rpc, select } from './api.js';
import { el, ago, fmtNum } from './ui.js';

export const bayHref = id => '#/bay/' + id;
// "Zone 6 · Grow bags · cucumbers" → "Zone 6"
// A row's name: its letter from the left, standing in the corridor, where the bay's rows have letters (its position is called "A–F"; owner, 28 Dec 2026), else its number
export const rowName = (n, position) => /^A–[A-Z]$/.test(position || '') ? String.fromCharCode(64 + n) : String(n);

export const bayShort = name => String(name || '').split(' · ')[0];

export function bayLink(id, name, cls = '') {
  if (!id) return el('span', cls, name || '—');
  const a = el('a', ('by-link ' + cls).trim(), name || '—');
  a.href = bayHref(id);
  a.onclick = e => e.stopPropagation();          // inside a row that opens something else
  return a;
}

// what a page only knows by name (a zone, or a growing system of one) → its bay
const known = new Map();
function baysByName(farm) {
  if (!known.has(farm.id)) {
    const p = Promise.all([select('zone', `select=id,code,name&farm_id=eq.${farm.id}`), select('growing_system', `select=zone_id,code,name&farm_id=eq.${farm.id}`)])
      .then(([zones, systems]) => {
        const m = new Map();
        (systems || []).forEach(s => [s.code, s.name].forEach(n => { if (n && s.zone_id) m.set(n, s.zone_id); }));
        (zones || []).forEach(z => [z.code, z.name].forEach(n => { if (n) m.set(n, z.id); }));
        return m;
      });
    known.set(farm.id, p);
    p.catch(() => known.delete(farm.id));
  }
  return known.get(farm.id);
}
// the name at once, a link as soon as the bays are known; a name that is no bay stays text
export function bayByName(farm, name, text = name) {
  const s = el('span', null, text || '—');
  if (name) baysByName(farm).then(m => { if (m.has(name)) s.replaceChildren(bayLink(m.get(name), text)); }).catch(() => { /* text only */ });
  return s;
}

const signed = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmtNum(Math.abs(v), 1)}`;
export const drainText = d => [d.pct == null ? null : `drain ${fmtNum(d.pct)} %`, d.ec_gap == null ? null : `EC ${signed(Number(d.ec_gap))}`].filter(Boolean).join(' · ') || 'drain read';
export const drainTone = d => ((d.say || []).some(s => s.level === 'act') ? 'bad' : (d.say || []).length ? 'warn' : '');

// one chip: the bay, the drain %, the EC gap (drain − feed) and how old it is
export function drainChip(d, named = true) {
  const a = el('a', 'by-drain ' + drainTone(d));
  a.href = bayHref(d.zone_id);
  if (named) a.append(el('b', null, bayShort(d.zone_name) || d.zone));
  a.append(el('span', null, drainText(d)), el('span', 'hint', ago(d.at)));
  a.title = [(d.say || []).map(s => s.text).join(' '), 'EC: the drain less the feed. Opens the bay'].filter(Boolean).join('\n');
  return a;
}

// the last reading of every bay (drain_now), kept two minutes: FarmNet's page draws itself again every few seconds
const drains = new Map();
export function drainNow(farm) {
  const k = drains.get(farm.id);
  if (k && Date.now() - k.at < 120000) return k.p;
  const e = { at: Date.now(), v: k?.v || null };
  e.p = rpc('drain_now', { p_farm: farm.id }).then(v => { e.v = v || []; return e.v; }, () => { e.v = e.v || []; return e.v; });
  drains.set(farm.id, e);
  return e.p;
}
export const forgetDrains = () => drains.clear();
export function drainStrip(farm) {
  const box = el('div', 'by-drains');
  box.hidden = true;
  const fill = rows => { if (!rows?.length) return; box.replaceChildren(...rows.map(d => drainChip(d))); box.hidden = false; };
  const asked = drainNow(farm);
  fill(drains.get(farm.id)?.v);
  asked.then(fill);
  return box;
}
