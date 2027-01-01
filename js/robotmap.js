// ═══════════════════════════════════════════════════════════════════════════
// The robot's own page in Scouting, a tab under its first name (migrations 20261229100000 and 20261229103000; asked by Matteo, who runs
// the robot, 28 Dec 2026). For the day chosen, the last one with a walk at first: the greenhouse as the robot drew it, seen from above, with its aisles by name, its walks of a day or of a period (the newest strongest) and the aisles it did
// in green. A click anywhere opens that place in the panel on the right: its pictures by day, what the robot's vision saw, the
// climate of that zone on that day; two dates can be put side by side. Under the map, the plants of the day chosen, sorted by aisle.
//
//   robotmap.js        this page: the bar, the walks of the period, what is read
//   robotmap/draw.js   the drawing: zoom, drag, keys
//   robotmap/place.js  the panel of one place
//   robotmap/plants.js the plants of the day, by aisle
//   robotmap/files.js  the pictures, signed
//   robotmap/onplan.js the map on the farm's plan, and the farm's own names of its tables
//   robotmap/clean.js  the map without its floor: only what stands
//   robotmap/geo.js    the geometry, checked by scripts/check-robot-map.mjs
//
// Read only. The address keeps the place: #/ipm/robot/<aisle>/<metres in>.
// ═══════════════════════════════════════════════════════════════════════════
import { rpc, openFast } from './api.js';
import { el, num, selectBox, pageHead, emptyState, loading, farmTime, farmToday, fmtDate, ago, addDays, ymd, parseYmd, pref } from './ui.js';
import { robotDrawing } from './robotmap/draw.js';
import { placePanel } from './robotmap/place.js';
import { dayPlants } from './robotmap/plants.js';
import { names } from './robotmap/onplan.js';
import { FLOOR_KEY } from './robotmap/clean.js';

const PERIODS = [[1, 'Day'], [7, '7 days'], [30, '30 days']];
const PILL = { done: ['ok', ''], part: ['warn', ' partly'], left: ['', ' left'] };
const OLD = 15 * 60e3;                     // the robot's place is dimmed once it is this old
const AGAIN = 60e3;                        // while today is shown, the page looks again once a minute
const gone = e => e?.status === 404 || e?.body?.code === 'PGRST202' || /PGRST202|could not find the function/i.test(String(e?.message || ''));
const dayName = d => fmtDate(d, { weekday: 'short' });

export async function renderRobotMap(container, farm, ctx = {}) {
  let days = 1, day = null, robot = null, chart = null, only = null, data = null, wanted = String(ctx.arg || '');
  const alive = () => box.isConnected;
  const args = () => ({ p_farm: farm.id, p_from: day && days > 1 ? ymd(addDays(parseYmd(day), 1 - days)) : day, p_to: day, p_robot: robot, p_map: chart });

  const head = pageHead(null, 'Where the robot walked that day, and the plants it photographed. Click a place on the map to see it by date.');
  const box = el('div', 'rmap'), main = el('section', 'rmap-main card'), bar = el('div', 'rmap-bar'), stage = el('div', 'rmap-stage'), walks = el('section', 'rmap-walks card');
  const panel = placePanel({ farm, robot: () => data?.robot, close: () => { drawing.mark(null); address(null); drawing.node.focus({ preventScroll: true }); } });
  const drawing = robotDrawing({ onPick: p => { address(p); panel.show(p, data.map.code); follow(); } });
  // a picture of the day's plants pressed: its place on the map and its history on the right
  const aisleOf = name => data?.map?.aisles.find(x => x.name === name) || null, called = name => names(data?.map?.code).aisle(aisleOf(name) || { name });
  const plants = dayPlants({ farm, aisleOf, onPlace: (name, p) => {
    const spot = (name && drawing.placeAt(name, p.along ?? 0)) || (p.x != null ? { aisle: null, side: null, x: p.x, y: p.y } : null);
    if (!spot) return;
    if (spot.aisle) spot.side = p.side || null;
    drawing.mark(spot); address(spot); panel.show(spot, data.map.code); follow();
  } });
  main.append(bar, stage);
  container.replaceChildren(head, box);

  // on a phone the panel is under the map: brought to the eye when a place is chosen with a finger, not with the keys
  function follow() { if (getComputedStyle(box).gridTemplateColumns.split(' ').length < 2 && document.activeElement !== drawing.node) panel.box.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
  function address(p) { const to = '#/ipm/robot' + (p?.aisle ? `/${encodeURIComponent(p.aisle.name)}/${p.along}` : ''); if (location.hash.startsWith('#/ipm/robot') && location.hash !== to) history.replaceState(null, '', to); }

  // ── the bar: the day, the period, where the robot is ──
  function paintBar() {
    const kids = [], list = data.days.map(d => d.day);
    if (!list.includes(data.to)) { list.push(data.to); list.sort().reverse(); }
    const i = list.indexOf(data.to), step = (label, to, text) => { const b = el('button', 'btn btn-sm rmap-step', text); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; b.disabled = !to; b.onclick = () => { day = to; only = null; load(); }; return b; };
    const pick = selectBox(list.map(d => [d, d === data.today ? 'Today, ' + dayName(d) : dayName(d)]), data.to);
    pick.setAttribute('aria-label', 'Day'); pick.onchange = () => { day = pick.value; only = null; load(); };
    const one = el('div', 'rmap-when'); one.append(step('The walk day before', list[i + 1], '‹'), pick, step('The walk day after', list[i - 1], '›'));
    const seg = el('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Period');
    for (const [n, t] of PERIODS) { const b = el('button', 'seg-btn', t); b.type = 'button'; b.setAttribute('aria-pressed', String(days === n)); b.title = n === 1 ? 'The walks of that day' : `The walks of the ${n} days up to that day`; b.onclick = () => { days = n; day ??= data.to; only = null; load(); }; seg.append(b); }
    kids.push(one, seg);
    if (data.robots.length > 1) { const r = selectBox(data.robots.map(x => [x.id, x.name]), data.robot); r.setAttribute('aria-label', 'Robot'); r.onchange = () => { robot = r.value; chart = null; day = null; only = null; panel.idle(); address(null); load(); }; kids.push(r); }
    if (data.maps?.length > 1) { const m = selectBox(data.maps.map(x => [x.code, x.name || x.code]), data.map.code); m.setAttribute('aria-label', 'Map'); m.onchange = () => { chart = m.value; day = null; only = null; panel.idle(); address(null); load(); }; kids.push(m); }
    kids.push(el('div', 'spacer'), now());
    bar.replaceChildren(...kids);
  }
  const mine = () => data.robots.find(r => r.id === data.robot), name = () => mine()?.name || 'The robot';
  const isOld = n => Date.now() - Date.parse(n.at) > OLD;
  function now() {
    const n = data.now, w = el('div', 'rmap-now'), r = mine();
    if (r && r.farm_id && r.farm_id !== farm.id) w.title = `${r.name} is registered in ${r.farm}`;
    if (!n) { w.append(el('b', null, name()), el('span', 'hint', 'has not said where it is')); return w; }
    w.classList.toggle('is-old', isOld(n));
    w.append(el('b', null, name()), el('span', null, n.doing || n.state || ''), el('span', 'hint', [n.battery != null ? `battery ${num(n.battery)} %` : null, 'said ' + ago(n.at), r?.farm_id && r.farm_id !== farm.id ? `registered in ${r.farm}` : null].filter(Boolean).join(' · ')));
    return w;
  }

  // ── the walks of the period, newest first: pressing one shows it alone ──
  function paintWalks() {
    const title = el('div', 'rmap-walks-head'); title.append(el('span', 'sec-title', days === 1 ? `Walks of ${dayName(data.to)}` : `Walks from ${dayName(data.from)} to ${dayName(data.to)}`));
    if (!data.walks.length) { walks.replaceChildren(title, emptyState(data.days.length ? 'No walk in this period.' : 'No walk yet. Each walk of the robot is drawn here once it has sent one.')); return; }
    if (only) { const b = el('button', 'btn btn-sm btn-ghost', 'Show them all'); b.type = 'button'; b.onclick = () => { only = null; paint(); }; title.append(b); }
    walks.replaceChildren(title, ...data.walks.map(w => {
      const b = el('button', 'rmap-walk-row'), when = el('span', 'rmap-walk-when'), aisles = el('span', 'rmap-walk-aisles');
      b.type = 'button'; b.setAttribute('aria-pressed', String(only === w.id)); b.onclick = () => { only = only === w.id ? null : w.id; paint(); };
      when.append(el('b', null, (days > 1 ? dayName(w.day) + ', ' : '') + farmTime(w.started_at) + (w.ended_at ? ' to ' + farmTime(w.ended_at) : ', still walking')),
        el('span', 'hint', [w.metres != null ? `${num(w.metres)} m` : null, w.photos ? `${num(w.photos)} ${w.photos === 1 ? 'picture' : 'pictures'}` : null].filter(Boolean).join(' · ')));
      for (const a of w.aisles) { const [cls, word] = PILL[a.state] || ['', ' ' + a.state], p = el('span', 'pill ' + cls, called(a.name) + word); p.title = [called(a.name) !== a.name ? `Robot’s aisle ${a.name}` : '', a.why].filter(Boolean).join(': '); aisles.append(p); }
      b.append(when, aisles);
      const why = [w.why, ...w.aisles.filter(a => a.why).map(a => `${called(a.name)}: ${a.why}`)].filter(Boolean).join(' · '); if (why) b.append(el('span', 'hint rmap-walk-why', why));
      return b;
    }));
  }

  function paint() {
    if (!data.robots.length) return none('No robot here. Add one in Farm setup › Devices, kind Robot.', { label: 'Open Devices', onClick: () => { location.hash = '#/farm/devices'; } });
    if (!data.map) return none(`No map yet. ${name()} sends its map after a walk, once an admin allows it in Farm setup › Devices.`);
    if (!box.contains(main)) { box.className = 'rmap'; box.replaceChildren(main, panel.box, walks, plants.box); stage.replaceChildren(drawing.node, zooms(), key()); }
    const n = data.now;
    drawing.paint({ map: data.map, walks: data.walks, only, now: n && { ...n, old: isOld(n), words: `${name()}, ${n.doing || n.state || 'here'}, ${farmTime(n.at)}` } });
    paintBar(); paintWalks();
    plants.show(data.robot, data.map.code, data.to);      // the date at the top is the plants' date too
    if (wanted) {      // a place in the address
      const [a, m] = wanted.split('/'), p = drawing.placeAt(a, Math.max(0, Number(m) || 0)); wanted = '';
      if (p) { drawing.mark(p); panel.show(p, data.map.code); }
    }
  }
  function none(text, next) { box.className = 'rmap is-none'; box.replaceChildren(emptyState(text, next)); }
  function zooms() {
    const z = el('div', 'rmap-zoom');
    for (const [t, label, go] of [['+', 'Closer', () => drawing.zoom(1 / 1.5)], ['−', 'Further', () => drawing.zoom(1.5)], ['⤢', 'The whole map', drawing.fit]]) { const b = el('button', 'btn btn-sm', t); b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.onclick = go; z.append(b); }
    return z;
  }
  function key() {
    const k = el('div', 'rmap-key');
    for (const [c, t] of [['done', 'Aisle done'], ['part', 'Partly'], ['walk', 'Walk, newest strongest'], ['robot', 'Robot']]) { const r = el('span'); r.append(el('i', 'is-' + c), t); k.append(r); }
    const l = el('label', 'rmap-floor'), c = el('input'); c.type = 'checkbox'; c.checked = pref.get(FLOOR_KEY) === '1';
    c.onchange = () => { pref.set(FLOOR_KEY, c.checked ? '1' : null); drawing.floor(c.checked); };
    l.title = 'The floor the robot saw, and every loose point'; l.append(c, 'Show the floor'); k.append(l); drawing.floor(c.checked);
    return k;
  }

  async function load() {
    box.classList.add('is-reading');
    await openFast([['robot_map_view', args()]], {
      show: ([d]) => { data = d; box.classList.remove('is-reading'); paint(); },
      waiting: () => { if (!data) box.replaceChildren(loading('Reading the map…')); },
      failed: e => { box.classList.remove('is-reading'); if (gone(e)) none('The robot’s map is not available yet.'); else if (data) bar.append(el('div', 'note bad', e.message)); else box.replaceChildren(el('div', 'note bad', e.message)); },
      stillHere: alive,
    });
    if (alive()) box.classList.remove('is-reading');
  }
  // the robot's place and its new walks, while today is on screen; stops by itself when the page is left
  const timer = setInterval(async () => {
    if (!alive()) { clearInterval(timer); drawing.close(); return; }
    if (document.hidden || !data?.map || data.to !== data.today || farmToday() !== data.today) return;
    const q = args(), was = JSON.stringify(q), d = await rpc('robot_map_view', q).catch(() => null);
    if (d && alive() && JSON.stringify(args()) === was) { data = d; if (only && !d.walks.some(w => w.id === only)) only = null; paint(); }
  }, AGAIN);
  await load();
}
