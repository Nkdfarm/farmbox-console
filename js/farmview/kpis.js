// Farm view › the today strip: ten tiles, one over each module of the plan (FB Tech 1, FB Tech 2, Bays 1–8), in order.
// Since 9 Dec 2026 (owner: "put the KPI of the main dashboard page in Farm view") the first seven are the Dashboard's own
// tiles — the same builder (dashboard.js kpiTiles: icon, value, label, line, lists, the families' dots) from the same
// read (app.dashboard, kept copy first through openFast); the last three are FarmNet's, drawn with the same tile:
// alarms, the valves open now, the mixer. Read again every 5 minutes (fv.onTick); FarmNet's come with fv.onFn. A read
// that fails shows "?" on its tiles, the others stay.
import { openFast } from '../api.js';
import { fmtNum } from '../ui.js';
import { kpiTiles, tile } from '../dashboard.js';
import { weatherTile } from '../weather.js';

const EVERY = 5;                                   // minutes between two reads
const DASH = 7;                                    // the Dashboard's tiles: Overdue … To order

const short = (s, k = 70) => s.length > k ? s.slice(0, k - 1) + '…' : s;
const fmt = (x, dp) => fmtNum(x, dp);
const mixerOf = s => s.mixers.find(x => /fismart/i.test(x.name)) || s.mixers[0] || null;
const valvesOn = s => [...new Set((s.plan?.bays || []).flatMap(b => b.valves).filter(x => (s.v(x.s) || 0) > 0).map(x => x.name))];

// FarmNet's three, from its state (data.js)
const FN = [
  s => tile({ label: 'FarmNet alarms', icon: 'cpu', go: '#/farmnet/alarms',
    value: s.errors.alarms ? '?' : s.alarms.length,
    tone: s.errors.alarms ? 'warn' : s.alarms.length ? 'bad' : 'ok',
    sub: s.errors.alarms ? short(String(s.errors.alarms), 50) : s.alarms.length ? '' : 'nothing raised',
    list: s.errors.alarms ? [] : s.alarms.map(a => a.DES || a.TP).filter(Boolean) }),
  s => { const on = valvesOn(s), p = [...new Set(s.runs.map(r => r.program).filter(Boolean))];
    return tile({ label: 'Watering now', icon: 'droplet', go: '#/farmnet/irrigation', tone: on.length ? 'info' : '',
      value: s.plan ? on.length : '?', sub: !s.plan ? 'FarmNet not read' : on.length ? `${on.length === 1 ? 'valve' : 'valves'} open` : 'no valve open',
      list: on.length ? [...on, ...p.slice(0, 1).map(x => 'program ' + x)] : [] }); },
  s => { const m = mixerOf(s);
    return tile({ label: 'Mixer EC · pH', icon: 'chart', go: '#/farmnet/mixing', tone: m?.run ? 'info' : '',
      value: m ? `${fmt(m.ec?.v, 2)} · ${fmt(m.ph?.v, 1)}` : '—',
      sub: !m ? 'no mixer in FarmNet' : `${m.name}${m.run ? ' · mixing' : ''}`,
      list: m?.ecT?.v != null ? [`target EC ${m.ecT.v} mS/cm · pH ${m.phT?.v ?? '—'}`] : [] }); },
];

// a tile that could not be read
const unread = (label, why) => tile({ label, value: '?', tone: 'warn', sub: short(why || 'not read', 50) });
const DASH_LABELS = ['Overdue', 'Open issues', 'This week', 'Occupied', 'Harvest, 7 days', 'Next week', 'To order'];
const FN_LABELS = ['FarmNet alarms', 'Watering now', 'Mixer EC · pH'];

export function drawKpis(slot, fv) {
  const cells = fv.columns(slot, 'modules'), keys = (fv.site.sets?.modules || []).map(m => m.key);
  slot.classList.add('fv-kpi-row');
  const cellAt = i => cells[keys[i]] || null;
  // a link inside the Farm view goes through fv.go (the page's own navigation)
  const put = (i, node) => {
    const c = cellAt(i);
    if (!c) return;
    if (node.tagName === 'A') node.addEventListener('click', e => { e.preventDefault(); fv.go(node.getAttribute('href')); });
    c.replaceChildren(node);
  };
  [...DASH_LABELS, ...FN_LABELS].forEach((l, i) => put(i, Object.assign(tile({ label: l, value: '…', sub: '' }), { className: 'tile is-wait' })));

  let dashOk = false;
  const showDash = d => {
    let list;
    try { list = kpiTiles(d, { always: true }); } catch (e) { list = DASH_LABELS.map(l => unread(l, 'unreadable answer')); }
    list.slice(0, DASH).forEach((n, i) => put(i, n));
    dashOk = true;
  };
  const failDash = e => { if (!dashOk) DASH_LABELS.forEach((l, i) => put(i, unread(l, e?.message))); };   // keep what was drawn

  const reads = fresh => {
    if (!fv.live()) return;
    openFast([['dashboard', { p_farm: fv.farm.id }]], {
      fresh, show: ([d]) => showDash(d), failed: failDash, stillHere: fv.live,
    }).catch(failDash);
  };
  reads(false);
  // a site without FarmNet (FarmLab's draft): the cells after the Dashboard's tiles hold the weather instead
  if (fv.site.farmnet === false) {
    if (cellAt(DASH)) put(DASH, weatherTile(fv.farm));
    return void fv.onTick(n => { if (n % EVERY === 0) reads(true); });
  }
  fv.onFn(s => FN.forEach((f, k) => {
    let n;
    try { n = f(s); } catch (e) { n = unread(FN_LABELS[k], 'unreadable answer'); }
    put(DASH + k, n);
  }));
  fv.onTick(n => { if (n % EVERY === 0) reads(true); });
}
