// Alerts that reach you (D8, improvements 17 Dec 2026): a browser notification, while Naked Heart is open or installed, for
//   - a new FarmNet alarm            (the function `farmnet`, action alarms_now — what the Alarms tab reads)
//   - a refill of the stock tanks left open, or not safe (refill mode, 19 Dec 2026: farmnet/refill.js; told again every hour)
//   - a trap over its limit          (pest_overview counts.traps_over, read only when the menu dot is red)
//   - a severe scouting case         (cases of severity high or critical)
//   - a critical issue               (issues, severity critical, not closed)
// Each person switches them on, on each device (this device's localStorage `fbc_notify:<user id>`); the browser's own
// permission is asked only when the person turns them on. No new server function and no push service: a light poll of reads
// the console already makes, every 2 minutes, while signed in, never in the entrance screen (kiosk) or the farm box.
//
// installNotify(api): api = { farm: () => farm, go?: (route, unitId) => void, units?: farm => [unit, …] }. Does nothing until called;
// without opt-in it reads nothing. Returns { poll, remove }.
// renderNotifySettings(container): the switch and the four kinds, for the gear drawer.
//
// Limit (said in the settings text): a notification is shown by the page, so it arrives while a Naked Heart tab or the
// installed window is open (also in the background); a closed app gets none — that needs a push service, not built.
import { rpc, getSession, BOX } from './api.js';
import { kioskOn } from './screen.js';
import { isSilent } from './menu-alerts.js';
import { el, pref, toast } from './ui.js';

const KEY = 'fbc_notify';
const SEEN = 'fbc_notify_seen';
const EVERY = 120000;
export const KINDS = [
  ['alarm', 'A new FarmNet alarm'],
  ['refill', 'A tank refill left open'],
  ['trap', 'A trap over its limit'],
  ['case', 'A severe scouting case'],
  ['issue', 'A critical issue'],
];

const uid = () => getSession()?.user?.id || '';
const read = () => {
  try { const v = JSON.parse(pref.get(`${KEY}:${uid()}`) || 'null'); if (v && typeof v === 'object') return v; } catch { /* none */ }
  return { on: false, kinds: Object.fromEntries(KINDS.map(([k]) => [k, true])) };
};
const write = v => pref.set(`${KEY}:${uid()}`, JSON.stringify(v));
export const supported = () => typeof Notification !== 'undefined';
export const permission = () => supported() ? Notification.permission : 'unsupported';
export const isOn = () => !!uid() && read().on && permission() === 'granted';

// what was already told, so that a reload or a second tab does not tell it again (the newest 300 keys)
const seenGet = () => { try { return new Set(JSON.parse(pref.get(`${SEEN}:${uid()}`) || '[]')); } catch { return new Set(); } };
const seenPut = s => pref.set(`${SEEN}:${uid()}`, JSON.stringify([...s].slice(-300)));

let state = null;   // { api, timer, baseline:Set<farmId>, running }

async function show(title, body, tag, route, unit) {
  const opts = { body, tag, icon: 'icons/icon-192.png', data: { route } };
  try {
    const n = new Notification(title, opts);   // a desktop tab or window: a click brings it forward and opens the page
    n.onclick = () => { try { window.focus(); } catch { /* ok */ } if (route) (state?.api?.go ? state.api.go(route, unit) : (location.hash = '#/' + route)); n.close(); };
    return;
  } catch { /* a phone's browser only allows it through the service worker */ }
  try { const reg = await navigator.serviceWorker?.getRegistration?.(); await reg?.showNotification?.(title, opts); } catch { /* refused */ }
}

const unitsOf = farm => { try { return state.api.units?.(farm) || [farm]; } catch { return [farm]; } };

// one unit's pass: what is new since the last one is told; the first pass of a unit only learns what is already there
async function check(unit, kinds, seen, told, quiet = []) {
  const first = !state.baseline.has(unit.id);
  const found = [];   // { key, title, body, route }
  const jobs = [];
  if (kinds.alarm && !BOX) jobs.push((async () => {
    const { ask } = await import('./farmnet/shell.js');            // loaded only now, and only for a person who opted in
    const now = await ask(unit, 'alarms_now');
    (Array.isArray(now) ? now : []).forEach(a => found.push({ key: `alarm:${unit.id}:${a.TP}|${a.DES}|${a.STM}`,
      title: `FarmNet alarm · ${unit.name || ''}`.replace(/ · $/, ''), body: [a.TP, a.DES].filter(Boolean).join(' · ') || 'A new alarm', route: 'farmnet/irrigation/alarms' }));
  })().catch(() => { /* FarmNet not answering: next time */ }));
  // `always`: told even on the first pass — a refill forgotten yesterday is what somebody opening the console must hear.
  // Choices kept before this kind existed have no 'refill': on
  if (kinds.refill !== false && !BOX) jobs.push((async () => {
    const { refillRows, refillsOf } = await import('./farmnet/refill-state.js');
    const open = refillsOf(await refillRows(n => rpc('farmnet_commands', { p_farm: unit.id, p_limit: n }, { quiet: true }), Date.now(), unit.id));
    if (!open.length) return;
    (await (await import('./farmnet/refill.js')).refillWatch(unit, open)).forEach(({ refill: r, look }) => look.warns.filter(w => w.bad).forEach(w => found.push({ always: true,
      key: `refill:${r.id}:${w.key}`, title: `Refill mode · ${unit.name || ''}`.replace(/ · $/, ''), body: w.text, route: 'farmnet/irrigation' })));
  })().catch(() => { /* not read: next time */ }));
  if (kinds.issue) jobs.push(rpc('issues', { p_farm: unit.id, p_include_closed: false }).then(d =>
    (d?.issues || []).filter(i => i.severity === 'critical' && i.status !== 'closed').forEach(i => found.push({ key: `issue:${i.id}`,
      title: `Critical issue · ${unit.name || ''}`.replace(/ · $/, ''), body: i.title || 'A critical issue', route: 'dashboard/issues' }))).catch(() => {}));
  if (kinds.trap || kinds.case) jobs.push(rpc('pest_dot', { p_farm: unit.id }).then(async dot => {
    if (dot !== 'red') return;                                    // red = a severe case or a trap over the limit
    const [cases, over] = await Promise.all([
      kinds.case ? rpc('cases', { p_farm: unit.id, p_include_closed: false }).catch(() => null) : null,
      kinds.trap ? rpc('pest_overview', { p_farm: unit.id }).catch(() => null) : null]);
    (cases?.cases || []).filter(c => ['high', 'critical'].includes(c.severity) && c.status !== 'closed').forEach(c => found.push({
      key: `case:${c.id}`, title: `Severe case · ${unit.name || ''}`.replace(/ · $/, ''), body: c.title || c.label || 'A severe scouting case', route: 'ipm/scouting' }));
    const n = Number(over?.counts?.traps_over || 0);
    // a trap is told again only when more traps are over than at the last telling
    if (n > 0) found.push({ key: `trap:${unit.id}:${n}`, title: `Trap over its limit · ${unit.name || ''}`.replace(/ · $/, ''),
      body: `${n} trap${n === 1 ? '' : 's'} over the limit`, route: 'ipm/scouting' });
  }).catch(() => {}));
  await Promise.all(jobs);
  state.baseline.add(unit.id);
  for (const f of found) {
    if (seen.has(f.key)) continue;
    seen.add(f.key);
    if (quiet.some(k => f.key.startsWith(k))) continue;
    if ((f.always || !first) && told.length < 4) told.push({ ...f, unit: unit.id });                  // at most four a pass; the rest are in the pages
  }
}

async function poll() {
  if (!state || state.running) return;
  const farm = state.api.farm?.();
  if (!farm || !isOn() || BOX || kioskOn()) return;
  state.running = true;
  try {
    const kinds = read().kinds || {};
    const seen = seenGet(), told = [];
    // a line silenced on the menu's list (menu-alerts.js) sends no alert either: what is new meanwhile is only learned, never told later
    const quiet = [['alarm:', 'alarms'], ['case:', 'cases'], ['trap:', 'traps_over']].filter(([, id]) => isSilent(farm.id, id)).map(([k]) => k);
    await Promise.all(unitsOf(farm).map(u => check(u, kinds, seen, told, quiet)));
    seenPut(seen);
    for (const f of told) await show(f.title, f.body, f.key, f.route, f.unit);
  } finally { if (state) state.running = false; }
}

export function installNotify(api = {}) {
  if (state) return state;
  state = { api, timer: null, baseline: new Set(), running: false };
  const tick = () => { if (!getSession()) return; poll(); };
  state.timer = setInterval(tick, EVERY);
  const vis = () => { if (!document.hidden) setTimeout(tick, 1500); };
  document.addEventListener('visibilitychange', vis);
  setTimeout(tick, 5000);
  state.poll = poll;
  state.remove = () => { clearInterval(state.timer); document.removeEventListener('visibilitychange', vis); state = null; };
  return state;
}

// ── the switch, for the gear drawer ────────────────────────────────────────
export function renderNotifySettings(container) {
  const box = el('div', 'nf-set');
  container.append(box);
  const paint = () => {
    box.textContent = '';
    if (BOX || kioskOn()) { box.append(el('div', 'hint', 'Not on the entrance screen or the farm box.')); return; }
    if (!supported()) { box.append(el('div', 'hint', 'This browser cannot show notifications.')); return; }
    const cfg = read();
    const on = cfg.on && permission() === 'granted';
    const main = el('label', 'nf-row');
    const sw = el('input'); sw.type = 'checkbox'; sw.checked = on;
    sw.onchange = async () => {
      if (sw.checked) {
        let p = permission();
        if (p === 'default') { try { p = await Notification.requestPermission(); } catch { p = 'denied'; } }
        if (p !== 'granted') { sw.checked = false; write({ ...cfg, on: false }); toast('Notifications are blocked for this site: allow them in the browser, then switch on again', 'bad'); paint(); return; }
        write({ ...cfg, on: true }); state?.poll?.();
      } else write({ ...cfg, on: false });
      paint();
    };
    main.append(sw, el('span', null, 'Tell me when something needs me'));
    box.append(main);
    KINDS.forEach(([k, label]) => {
      const r = el('label', 'nf-row nf-kind');
      const c = el('input'); c.type = 'checkbox'; c.checked = cfg.kinds?.[k] !== false; c.disabled = !on;
      c.onchange = () => { const v = read(); write({ ...v, kinds: { ...(v.kinds || {}), [k]: c.checked } }); };
      r.append(c, el('span', null, label));
      box.append(r);
    });
    box.append(el('div', 'hint', permission() === 'denied'
      ? 'Notifications are blocked for this site in the browser: allow them there first.'
      : 'Shown while Naked Heart is open or installed (a tab in the background counts). Your choice is kept on this device, for you only.'));
  };
  paint();
  return box;
}
