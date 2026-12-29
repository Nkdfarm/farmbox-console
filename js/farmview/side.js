// Farm view › the two blocks left of the Map (owner, 28 Dec 2026: "the list with icons of the essential kpi … the second block just 4 blue bars with
// the levels"): what needs somebody now, each line a link to its rows, and the water tanks drawn as the tables of an NFT bay. They took the place of
// the page Dashboard › Today. The purchase orders and the batches to review are on the "To decide" strip above, not said twice here.
// Reads: app.dashboard, scouting_dates, pest_overview (given by the Map, which reads it anyway) and FarmNet's state, read by the page (fv.onFn).
import { el, icon, farmDate, farmToday, addDays, ymd } from '../ui.js';
import { openFast, rpc } from '../api.js';
import { isOffline } from './outage.js';

const LOW = 0.2;      // under a fifth of its full mark a tank is low, as on FarmNet › Irrigation

// the sensors of the plan FarmNet gives no value for: the air sensors of the bays and the weather station. A sensor its own alarm names is not said twice.
// null: it cannot be told (no plan, FarmNet not answering, a kept copy)
export function silentSensors(state) {
  if (!state?.plan || state.kept || state.errors?.real) return null;
  const said = state.alarms.map(a => String(a?.DES || '')).join(' '), out = new Map();
  const named = n => said.split(n).slice(1).some(rest => !/^\w/.test(rest));      // FN_ASM_1 is not named by FN_ASM_10
  for (const b of state.plan.bays) for (const s of b.sensors) {
    const src = [s.t, s.rh].filter(Boolean);
    if (src.length && src.every(x => state.v(x) === null)) out.set(s.name, [...(out.get(s.name) || []), b.n]);
  }
  const w = state.plan.weather.map(r => r[1]).filter(Boolean);
  if (w.length && w.every(x => state.v(x) === null)) out.set('Weather Station', []);
  return [...out].filter(([name]) => !named(name)).map(([name, bays]) => ({ name, bays }));
}

// counted once they have been silent for three minutes, as the outage strip does: a restart of the controller is no missing sensor
const HOLD = 3 * 60000, GAP = 200000, quiet = new Map();
export function missingSensors(id, state, now = Date.now()) {
  const list = silentSensors(state); if (!list) return null;
  const q = quiet.get(id), from = q && now - q.at <= GAP ? q.from : new Map();
  const next = new Map(list.map(s => [s.name, from.get(s.name) ?? now])); quiet.set(id, { at: now, from: next });
  return list.filter(s => now - next.get(s.name) >= HOLD);
}

const LINES = [
  ['alarms', 'alert', 'pepper', 'FarmNet alarms', '#/farmnet/irrigation/alarms'],
  ['scouted', 'bug', 'herbs', 'Scouted today', '#/ipm/scouting'],
  ['cases', 'pin', 'tomato', 'Open cases', '#/ipm/scouting'],
  ['today', 'basket', 'leaf', 'Harvest due today', '#/grow/harvest'],
  ['tomorrow', 'calendar', 'leaf', 'Harvest due tomorrow', '#/grow/harvest'],
  ['tasks', 'clipboard', 'cucumber', 'Tasks left today', '#/week/board'],
  ['overdue', 'clock', 'rocket', 'Tasks overdue', '#/week/board'],
  ['issues', 'wrench', 'strawberry', 'Failed steps', '#/dashboard/decide/issues'],
  ['ask', 'sprout', 'other', 'Tables to confirm', '#/grow/planner'],
];

// flat: one row of small links (2D, 3D, a farm without a Map), which then reads the open cases itself
export function drawKpis(slot, fv, { flat = false, moved } = {}) {
  const hasFn = fv.site.farmnet !== false, list = el('nav', flat ? 'fk-flat' : 'fk-list'), at = new Map();
  list.setAttribute('aria-label', 'What needs you now');
  for (const [k, pic, crop, label, href] of LINES) {
    if ((k === 'alarms' && !hasFn) || (k === 'ask' && flat)) continue;
    const a = el('a', 'fk-line'), g = el('span', 'tp-g'), sub = el('span', 'fk-sub'), n = el('b', null, '…'), words = el('span', 'fk-words');
    a.href = href; a.dataset.k = k; g.dataset.kind = crop === 'leaf' ? 'leaf' : crop; g.style.setProperty('--c', `var(--crop-${crop})`); g.append(icon(pic));
    words.append(el('span', null, label), sub); a.append(g, words, n); list.append(a); at.set(k, { a, n, sub, label });
  }
  at.get('alarms')?.sub.setAttribute('role', 'status');      // a gateway lost is read aloud, as the strip was
  slot.append(list);
  // value: null = it could not be read. tone: 'ok' | 'warn' | 'bad' | ''
  const put = (k, value, sub = '', tone = '', title = '') => {
    const x = at.get(k); if (!x || (value === null && x.known)) return;       // a read that fails leaves the number as it was
    x.known = value !== null;
    x.n.textContent = value ?? '—'; x.sub.textContent = value === null ? 'not read' : sub;
    x.a.className = 'fk-line' + (value === null || value === 0 ? ' is-quiet' : tone ? ' is-' + tone : '');
    x.a.title = title || ''; x.a.setAttribute('aria-label', `${x.label}: ${value ?? 'not read'}${sub && value !== null ? ', ' + sub : ''}`);
    moved?.();
  };
  const s = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

  let said = '', told = '';                       // the alarms' line as last written: the same answer again (every few seconds) is not written, nor read aloud, again
  function farmnet(st) {
    const outs = st.outages || [];      // the gateways, the weather station and the sensors lost, as outage.js reads them: said here, not above the board
    const x = at.get('alarms');
    if (st.errors?.alarms && !st.alarms.length && !outs.length) {
      if (x?.a.classList.contains('is-out')) { x.known = false; said = ''; }      // the outage told there is over: not left standing while the alarms are not read
      return put('alarms', null);
    }
    const what = JSON.stringify(outs.map(o => o.head));
    if (st.errors?.alarms && !st.alarms.length && said && what === told) return;      // the same outage, the alarms not read this time: the other alarms and the number stay
    const seen = missingSensors(fv.farm.id, st), gone = seen || [], n = st.alarms.length;
    const more = [n && gone.length ? s(n, 'alarm') : '', gone.length ? s(gone.length, 'sensor') + ' missing' : ''].filter(Boolean).join(' · ') || (n ? 'raised by the controller' : seen ? 'none, every sensor answers' : 'none, sensors not read');
    const lines = outs.map(o => [o.level, o.head, (o.level === 'bad' ? o.short || o.text : o.text) + o.old]);
    // beside an outage, the other alarms by name and the sensors without a value
    const others = [...new Set(st.alarms.filter(a => !isOffline(a)).map(a => a.DES || a.TP || 'Alarm'))];
    const rest = lines.length ? [others.length ? 'Also: ' + others.slice(0, 3).join(', ') + (others.length > 3 ? ` and ${others.length - 3} more` : '') : '', gone.length ? s(gone.length, 'sensor') + ' missing' : ''].filter(Boolean).join(' · ') : '';
    const count = Math.max(n + gone.length, outs.length), sub = lines.length ? [...lines.map(l => `${l[1]}. ${l[2]}`), rest].filter(Boolean).join(' ') : more;
    const tip = [...outs.map(o => `${o.head}: ${o.text}${o.old}`), ...st.alarms.map(a => a.DES || a.TP), ...gone.map(g => `${g.name}: no value${g.bays.length ? ` (bay ${g.bays.join(', ')})` : ''}`)].filter(Boolean).join('\n');
    const key = JSON.stringify([count, sub, tip]);
    if (!x || key === said) return;
    said = key; told = what;
    put('alarms', count, sub, 'bad', tip);
    x.a.classList.toggle('is-out', lines.length > 0);
    if (lines.length) x.sub.replaceChildren(...lines.map(([level, head, text]) => { const p = el('span', 'fk-out is-' + level); p.append(el('strong', null, head), ' ' + text); return p; }), ...(rest ? [el('span', 'fk-out', rest)] : []));
    moved?.();
  }
  // the open issues hold the pest cases too: those have their own line, and are taken off here
  let cases, issues;
  function steps() {
    if (issues === undefined || cases === undefined) return;
    const n = issues === null || cases === null ? null : Math.max(0, issues - cases);
    put('issues', n, n ? 'and other open issues' : 'none open', 'warn');
  }
  function pest(p) {
    if (!p) { cases ??= null; steps(); return put('cases', null); }
    const c = p.counts || {}, n = ['pests', 'diseases', 'disorders'].reduce((t, k) => t + Number(c[k] || 0), 0);
    put('cases', n, [c.pests ? s(c.pests, 'pest') : '', c.diseases ? s(c.diseases, 'disease') : '', c.disorders ? s(c.disorders, 'disorder') : ''].filter(Boolean).join(' · ') || 'no pest, no disease', 'warn');
    cases = n; steps();
  }
  // the same count as the day's line on Scouting (scouting/day.js)
  function scouted(dates) {
    if (!dates) return put('scouted', null);
    const d = dates[0], t = d && String(d.day).slice(0, 10) === farmToday() ? d.task : null;
    if (!t) return put('scouted', 0, d ? 'no round today' : 'no round yet');
    const seen = Object.values(d.unit_counts || {}).filter(c => (c.photos || 0) + (c.traps || 0) > 0).length;
    const total = t.zones || 1, done = Math.min(total, t.per_zone ? (t.zones_done || 0) : Math.max(t.zones_done || 0, seen));
    put('scouted', `${done}/${total}`, done >= total ? 'every zone' : `${total - done} still to walk`, done >= total ? 'ok' : 'warn');
  }
  const due = (k, day) => {
    if (!day) return put(k, null);
    const h = day.harvests || [], crops = [...new Set(h.map(x => x.crop).filter(Boolean))];
    put(k, h.length, h.length ? crops.slice(0, 2).join(', ') + (crops.length > 2 ? ` +${crops.length - 2}` : '') : 'nothing due', k === 'today' ? 'ok' : '', crops.join(', '));
  };
  async function farm(d) {
    if (!d) return ['today', 'tomorrow', 'tasks', 'overdue'].forEach(k => put(k, null)), issues ??= null, steps();
    const on = (c, day) => (c || []).find(x => String(x.date).slice(0, 10) === day), next = ymd(addDays(farmDate(), 1)), w = d.tasks?.week || {};
    due('today', on(d.calendar, farmToday()));
    put('tasks', Math.max(0, (w.today || 0) - (w.today_done || 0)), w.today ? `${w.today_done || 0} of ${w.today} done` : 'none planned');
    put('overdue', d.tasks?.overdue || 0, d.tasks?.overdue ? 'not done, date passed' : 'none', 'bad');
    issues = d.issues?.open || 0; steps();
    // tomorrow may be in the next week, which this answer does not hold
    due('tomorrow', on(d.calendar, next) || on((await rpc('dashboard', { p_farm: fv.farm.id, p_on: next }).catch(() => null))?.calendar, next));
  }
  const p = { p_farm: fv.farm.id };
  const read = () => openFast([['dashboard', p, true], ['scouting_dates', { ...p, p_before: null, p_limit: 1 }, true], ...(flat ? [['pest_overview', p, true]] : [])], {
    // what is kept from before is drawn first: a part not kept waits for the answer, and the numbers of another day are not today's
    show: ([d, dates, over], fresh) => { if (fresh || d?.today === farmToday()) farm(d); if (fresh || dates) scouted(dates); if (flat && (fresh || over)) pest(over); },
    stillHere: () => fv.live() && list.isConnected,
  });
  // nothing kept and nothing read: said, not left waiting
  const none = () => { if (fv.live() && list.isConnected) { farm(null); scouted(null); if (flat) pest(null); } };      // a number already there stays (put)
  read().catch(e => console.warn('Farm view numbers', e)).then(none);
  const offs = [fv.onTick(n => { if (n % 5 === 0) read().catch(() => {}); }), hasFn ? fv.onFn(farmnet) : () => {}];
  return { pest, ask: n => put('ask', n, n ? 'crop or date not known' : 'all known', 'warn'), dispose() { offs.forEach(f => f()); list.remove(); } };
}

// ── the water: one bar a tank, in the order of the water's way ──────────────
export function drawTanks(slot, fv) {
  const kinds = (fv.site.equipment || []).filter(e => e.kind === 'tank'), ro = (fv.site.things || []).filter(t => t.tank);
  if (fv.site.farmnet === false || !kinds.length) return { dispose() {} };
  const own = e => t => e.match.test(t.name) || (e.tankType != null && t.type === e.tankType), day = kinds.filter(e => e.tankType != null);
  // the reservoirs stand in parallel: one level, one bar
  const bars = [...kinds.filter(e => !day.includes(e)).map(e => [e.short, own(e)]), ...(ro.length ? [[`RO ${ro.map((_, i) => i + 1).join(' + ')}`, t => ro[0].tank.test(t.name)]] : []), ...day.map(e => [e.short, own(e)])];
  const box = el('section', 'fk-card fk-tanks'), row = el('div', 'fk-bars'); box.append(el('div', 'fk-head', 'Water tanks'), row); slot.append(box);
  const tiles = bars.map(([name, is]) => {
    const a = el('a', 'fk-bar'), water = el('i'), words = el('span', 'fk-level'), cm = el('span', null, '…'), foot = el('span', 'fk-foot', '');
    a.href = '#/farmnet/irrigation'; words.append(el('b', null, name), cm); a.append(water, words, foot); row.append(a);
    return { a, name, is, water, cm, foot };
  });
  const off = fv.onFn(st => {
    const claimed = new Set();
    for (const x of tiles) {
      const t = st.tanks.find(q => x.is(q) && !claimed.has(q)); if (t) claimed.add(t);
      const f = t?.frac ?? null, low = f !== null && f < LOW;
      x.water.style.height = `${(f ?? 0) * 100}%`; x.a.className = 'fk-bar' + (f === null ? ' is-off' : low ? ' is-low' : '');
      x.cm.textContent = f === null ? 'no level' : `${Math.round(t.level)} cm`;
      x.foot.textContent = f === null ? '—' : `${Math.round(f * 100)} %`;
      x.a.title = f === null ? `${x.name}: FarmNet sends no level` : `${x.name}: ${Math.round(t.level)} cm of ${t.full} cm${t.vol !== null ? `, ${t.vol} ${t.volUnit}` : ''}${low ? ', low' : ''}${t.inlet ? ', filling' : ''}. The full mark is set on FarmNet › Irrigation, on each computer`;
      x.a.setAttribute('aria-label', x.a.title);
    }
  });
  return { dispose() { off(); box.remove(); } };
}
