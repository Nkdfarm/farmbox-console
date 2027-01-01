// The plants of one day under the robot's map: its pictures by aisle in the aisles' order, then by the metres in, then by side, each with
// what the robot's vision saw. Six an aisle and "more" (24 at a time): a full round has hundreds. A picture pressed opens its place on the right.
import { rpc, cachedRpc } from '../api.js';
import { el, num, emptyState, loading, fmtDate } from '../ui.js';
import { SIDE, sawWords, signAll, picture } from './files.js';
import { names } from './onplan.js';

// aisleOf(name): the aisle on the map, for the farm's own names of its tables
export function dayPlants({ farm, onPlace, aisleOf = () => null }) {
  const box = el('section', 'rmap-plants card'), more = new Map();      // aisle → the pictures asked for after its first six
  let at = null, crop = '', data = null, turn = 0;
  const args = extra => ({ p_farm: farm.id, p_robot: at.robot, p: { code: at.code, day: at.day, ...(crop ? { crop } : {}), ...extra } });
  const files = list => list.map(p => p.thumb || p.path);

  // the same day again (the page looks once a minute): nothing blinks, what was opened stays open
  async function show(robot, code, day) {
    const same = at && at.robot === robot && at.code === code && at.day === day;
    if (!same) { at = { robot, code, day }; crop = ''; data = null; more.clear(); paint(); }
    await read(same);
  }
  async function read(quiet) {
    const mine = ++turn, q = args(), old = quiet ? null : await cachedRpc('robot_day', q);
    if (mine !== turn) return;
    const put = async d => { await signAll(files(d.aisles.flatMap(a => a.photos))); if (mine !== turn || !box.isConnected) return; const was = JSON.stringify(data); data = d; if (JSON.stringify(d) !== was) paint(); };
    if (old) await put(old);
    try { await put(await rpc('robot_day', q)); } catch (e) { if (mine === turn && !data) box.replaceChildren(head(), el('div', 'note bad', e.message)); }
  }
  async function further(a, b) {
    const mine = turn, had = more.get(a.name) || [];
    b.disabled = true; b.textContent = 'Reading…';
    try {
      const r = await rpc('robot_day', args({ aisle: a.name, after: a.photos.length + had.length })), got = r.aisles[0]?.photos || [];
      await signAll(files(got));
      if (mine !== turn) return;
      more.set(a.name, had.concat(got)); if (!got.length) a.pictures = a.photos.length + had.length;
      paint(); box.querySelectorAll('.rmap-row')[data.aisles.indexOf(a)]?.querySelectorAll('.rmap-fig')[a.photos.length + had.length]?.focus({ preventScroll: true });
    } catch (e) { b.disabled = false; b.textContent = 'Try again'; b.title = e.message; }
  }

  function head() {
    const h = el('div', 'rmap-plants-head');
    h.append(el('span', 'sec-title', `Plants of ${fmtDate(at.day, { weekday: 'long', month: 'long' })}`));
    if (data) h.append(el('span', 'hint', `${num(data.pictures)} ${data.pictures === 1 ? 'picture' : 'pictures'}`));
    return h;
  }
  function crops() {
    const c = el('div', 'chips'); c.setAttribute('role', 'group'); c.setAttribute('aria-label', 'Crop');
    for (const [k, t] of [['', 'All'], ...data.crops.map(x => [x.name, `${x.name} · ${num(x.pictures)}`])]) { const b = el('button', 'chip' + (crop === k ? ' on' : ''), t); b.type = 'button'; b.setAttribute('aria-pressed', String(crop === k)); b.onclick = () => { crop = k; more.clear(); read(true); paint(); }; c.append(b); }
    return c;
  }
  const known = a => aisleOf(a.name) || { name: a.name };
  function figure(a, p) {
    const says = names(at.code), k = known(a), table = p.along != null && says.table(k, p.side);
    const f = el('button', 'rmap-fig is-small'), cap = el('span', 'rmap-cap'), seen = p.plants == null && p.holes == null ? null : { plants: p.plants, holes: p.holes || undefined };
    f.type = 'button'; f.title = 'Open this place by date';
    cap.append(el('b', null, table ? `${table} · pole ${says.pole(k, p.along)}` : p.along != null ? `${num(p.along, 1)} m${p.side ? ' · ' + p.side : ''}` : SIDE[p.side] || 'a place'), el('span', Number(p.holes) ? 'warn' : 'hint', sawWords(seen)));
    f.append(picture({ ...p, seen }, table || (a.name ? 'Aisle ' + a.name : '') || 'Outside the aisles', { small: true }), cap);
    f.onclick = () => onPlace(a.name, p);
    return f;
  }
  function row(a) {
    const s = el('section', 'rmap-row'), h = el('div', 'rmap-row-head'), g = el('div', 'rmap-small'), all = a.photos.concat(more.get(a.name) || []), left = a.pictures - all.length;
    h.append(el('h3', null, a.name ? names(at.code).aisle(known(a)) : 'Outside the aisles'), el('span', 'hint', [names(at.code).robots(known(a)), a.zone, a.crop, `${num(a.pictures)} ${a.pictures === 1 ? 'picture' : 'pictures'}`, a.holes ? `empty holes in ${num(a.holes)}` : null].filter(Boolean).join(' · ')));
    g.append(...all.map(p => figure(a, p))); s.append(h, g);
    if (left > 0) { const b = el('button', 'btn btn-sm', `${num(Math.min(left, 24))} more of ${a.name || 'these'}`); b.type = 'button'; b.onclick = () => further(a, b); s.append(b); }
    return s;
  }
  function paint() {
    if (!data) { box.replaceChildren(head(), loading('Reading the plants…')); return; }
    const kids = [head()];
    if (data.crops.length > 1 || crop) kids.push(crops());
    if (!data.pictures) kids.push(emptyState('No picture that day.')); else if (!data.aisles.length) kids.push(emptyState('No picture of this crop that day.'));
    kids.push(...data.aisles.map(row));
    if (data.pictures) kids.push(el('p', 'hint rmap-foot', 'What the robot’s vision saw in each picture, not a confirmed count. Neighbouring pictures show some of the same plants, so they are not added up.'));
    box.replaceChildren(...kids);
  }
  return { box, show };
}
