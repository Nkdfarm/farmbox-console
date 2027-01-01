// The panel beside the robot's map: one place by day, newest first — the pictures, what the robot's vision saw in each, the climate of
// that zone on that day — and two days side by side. What the vision saw is the robot's word: said on the panel, never a count of the farm.
import { rpc, cachedRpc } from '../api.js';
import { el, num, selectBox, drawer, emptyState, loading, farmTime, fmtDate } from '../ui.js';
import { SIDE, WAY, sawWords, signAll, picture } from './files.js';
import { names } from './onplan.js';

const FIRST = 2;                           // pictures of a day shown before "more"
const CLIMATE = { air_temp: 'Air', rh: 'Humidity', vpd: 'VPD', co2: 'CO₂' };
const longDay = d => fmtDate(d, { weekday: 'long', month: 'long' });
const sure = seen => seen?.score != null ? `${Math.round(Number(seen.score) * 100)} % sure` : '';
// the farm's own name where the map is placed on its plan: the table of that side, else the two tables of the aisle, and the pole beside
const placeName = (p, side, says) => !p.aisle ? 'A place outside the aisles' : says.pole(p.aisle, p.along) != null ? `${says.table(p.aisle, side) || says.aisle(p.aisle)}, pole ${says.pole(p.aisle, p.along)}` : `Aisle ${p.aisle.name}, ${num(p.along, 1)} m in`;

export function placePanel({ farm, robot, close }) {
  const box = el('aside', 'rmap-side card'); box.setAttribute('aria-label', 'The place chosen on the map');
  const said = el('span', 'sr-only'); said.setAttribute('role', 'status');      // what a screen reader hears when a place is chosen
  let place = null, code = null, side = 'both', pair = null, data = null, turn = 0, open = new Set();
  const says = () => names(code), where = (s = side) => placeName(place, s, says());
  const sideName = s => (place?.aisle && says().table(place.aisle, s)) || SIDE[s];

  function idle(text) {
    place = null; data = null; pair = null;
    const e = el('div', 'rmap-idle'); e.append(el('b', null, 'Choose a place'), el('p', null, text || 'Click anywhere on the map. The pictures the robot took there show here by date, with what it saw and the climate of that day.'));
    said.textContent = ''; box.replaceChildren(said, e);
  }
  const ask = before => ({ p_farm: farm.id, p_robot: robot(), p: { code, ...(place.aisle ? { aisle: place.aisle.name, along: place.along } : { x: Math.round(place.x * 100) / 100, y: Math.round(place.y * 100) / 100 }), ...(before ? { before } : {}) } });

  async function show(p, mapCode) {
    const mine = ++turn;
    // the same place on its other side: nothing to read again
    if (place?.aisle && p.aisle && p.aisle.name === place.aisle.name && p.along === place.along && data) { place = p; side = p.side || side; paint(); return; }
    place = p; code = mapCode; side = p.side || 'both'; pair = null; data = null; open = new Set();
    paint();
    const q = ask(), old = await cachedRpc('robot_place', q);
    if (mine !== turn) return;
    if (old) { data = old; await signAll(paths()); if (mine !== turn) return; paint(); }
    try { data = await rpc('robot_place', q); } catch (e) { if (mine === turn && !old) failed(e); return; }
    await signAll(paths());
    if (mine === turn && box.isConnected) paint();
  }
  const paths = () => data.days.flatMap(d => d.photos.map(p => p.path));
  function failed(e) { paint(); box.querySelector('.rmap-days')?.replaceChildren(el('div', 'note bad', e.message)); }
  async function older(b) {
    b.disabled = true; b.textContent = 'Reading…';
    const mine = turn;
    try {
      const r = await rpc('robot_place', ask(data.days.at(-1).day));
      if (mine !== turn) return;
      data = { ...data, more: r.more, days: data.days.concat(r.days) };
      await signAll(paths()); if (mine === turn) paint();
    } catch (e) { b.disabled = false; b.textContent = 'Older'; b.after(el('div', 'hint', e.message)); }
  }

  const ofSide = d => d.photos.filter(p => side === 'both' || !p.side || p.side === side);
  const daysShown = () => data.days.map(d => ({ ...d, photos: ofSide(d) })).filter(d => d.photos.length);

  function climate(d) {
    if (!d.climate?.length) return null;
    const line = el('dl', 'rmap-climate');
    for (const c of d.climate) {
      const dd = el('dd', null, `${num(c.avg, c.decimals)}${c.unit ? ' ' + c.unit : ''}`);
      dd.append(el('span', 'hint', ` ${num(c.min, c.decimals)} to ${num(c.max, c.decimals)}`));
      const g = el('div'); g.append(el('dt', null, CLIMATE[c.metric] || c.label), dd); line.append(g);
    }
    return line;
  }
  function figure(p) {
    const f = el('button', 'rmap-fig'); f.type = 'button';
    const cap = el('span', 'rmap-cap');
    cap.append(el('b', null, sawWords(p.seen)), el('span', 'hint', [farmTime(p.at), side === 'both' && sideName(p.side), WAY[p.way]].filter(Boolean).join(' · ')));
    f.append(picture(p, where(p.side)), cap);
    f.onclick = () => large(p);
    return f;
  }
  function large(p) {
    const d = drawer(where(p.side), [longDay(data.days.find(x => x.photos.some(y => y.id === p.id))?.day || String(p.at).slice(0, 10)), farmTime(p.at)].join(' · '));
    d.box.classList.add('rmap-drawer');
    d.body.append(picture(p, where(p.side), { cls: 'is-large' }));
    const facts = el('div', 'rb-facts'), row = (k, v) => { if (!v) return; const r = el('div'); r.append(el('span', 'hint', k), el('b', null, v)); facts.append(r); };
    row('Seen', sawWords(p.seen)); row('Crop', p.seen?.crop);
    row('How sure', sure(p.seen)); row('Model', p.seen?.model);
    row('Side', SIDE[p.side]); row('On the robot', place.aisle && says().robots(place.aisle) ? `Aisle ${place.aisle.name}, ${num(place.along, 1)} m in` : null); row('Taken', WAY[p.way]); row('Zone', data.zone?.name);
    d.body.append(facts, el('p', 'hint', 'What the robot’s vision saw is the robot’s word, not a confirmed count.'));
  }
  function dayBlock(d) {
    const b = el('section', 'rmap-day'), grid = el('div', 'rmap-figs'), all = open.has(d.day), rest = d.photos.length - FIRST;
    b.append(el('h3', null, longDay(d.day)));
    const c = climate(d); if (c) b.append(c);
    grid.append(...(all ? d.photos : d.photos.slice(0, FIRST)).map(figure)); b.append(grid);
    if (rest > 0 && !all) { const m = el('button', 'btn btn-sm btn-ghost', `${rest} more that day`); m.type = 'button'; m.onclick = () => { open.add(d.day); paint(); }; b.append(m); }
    return b;
  }
  // two days side by side: the same side of the same place, the nearest picture of each
  function twoDays(days) {
    const w = el('div', 'rmap-two');
    pair.forEach((day, i) => {
      const col = el('div', 'rmap-col'), d = days.find(x => x.day === day) || days[0];
      const s = selectBox(days.map(x => [x.day, fmtDate(x.day, { weekday: 'short' })]), d.day);
      s.setAttribute('aria-label', i ? 'The later day' : 'The earlier day');
      s.onchange = () => { pair[i] = s.value; paint(); box.querySelectorAll('.rmap-two select')[i]?.focus(); };
      col.append(s, figure(d.photos[0]));
      const c = climate(d); if (c) col.append(c);
      w.append(col);
    });
    return w;
  }

  function paint() {
    if (!place) return;
    const head = el('div', 'rmap-side-head'), names_ = el('div'), x = el('button', 'btn btn-ghost btn-sm', '✕');
    names_.append(el('h2', null, where()));
    const zone = data?.zone?.name || place.aisle?.zone; if (zone) names_.append(el('div', 'hint', zone));
    if (place.aisle && says().robots(place.aisle)) names_.append(el('div', 'hint', `Robot’s aisle ${place.aisle.name}, ${num(place.along, 1)} m in`));
    x.type = 'button'; x.setAttribute('aria-label', 'Close this place'); x.onclick = () => { idle(); close(); };
    head.append(names_, el('div', 'spacer'), x);
    const kids = [head], days = data ? daysShown() : [];
    if (place.aisle) {
      const bar = el('div', 'rmap-side-bar'), seg = el('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Side of the aisle, seen from its entrance');
      const [one, two] = says().sides(place.aisle), word = s => says().table(place.aisle, s) || (s === 'left' ? 'Left' : 'Right');
      for (const [k, t] of [[one, word(one)], ['both', 'Both sides'], [two, word(two)]]) { const b = el('button', 'seg-btn', t); b.type = 'button'; b.setAttribute('aria-pressed', String(side === k)); b.onclick = () => { side = k; pair = null; paint(); }; seg.append(b); }
      bar.append(seg); kids.push(bar);
    }
    if (days.length > 1) {
      const t = el('button', 'btn btn-sm', pair ? 'One day after the other' : 'Two dates side by side'); t.type = 'button';
      // the newest and the one a week or so before it: a plant hardly changes overnight
      t.onclick = () => { const a = Date.parse(days[0].day); pair = pair ? null : [(days.find(d => a - Date.parse(d.day) >= 6 * 864e5) || days.at(-1)).day, days[0].day]; paint(); };
      (kids[1] || head).append(t);
    }
    const list = el('div', 'rmap-days');
    if (!data) list.append(loading('Reading the pictures…'));
    else if (!days.length) list.append(emptyState(data.days.length ? `No picture of ${says().table(place.aisle, side) || `the ${side} side`} here. The other side has some.` : 'No picture of this place yet.'));
    else if (pair) list.append(twoDays(days));
    else {
      list.append(...days.map(dayBlock));
      if (data.more) { const m = el('button', 'btn btn-sm', 'Older'); m.type = 'button'; m.onclick = () => older(m); list.append(m); }
    }
    kids.push(list);
    if (days.length) kids.push(el('p', 'hint rmap-foot', 'What the robot’s vision saw is the robot’s word, not a confirmed count.' + (data.zone && !data.days.some(d => d.climate?.length) ? ` No climate is kept for ${data.zone.name} on these days.` : '')));
    box.replaceChildren(said, ...kids);
    if (data) said.textContent = `${where()}: ${days.length ? `pictures of ${days.length} ${days.length === 1 ? 'day' : 'days'}` : 'no picture'}`;
  }
  idle();
  return { box, show, idle };
}
