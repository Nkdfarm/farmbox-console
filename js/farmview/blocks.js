// Farm view › Map (owner, 28 Dec 2026): the farm in simple blocks, two bays each, not to scale. A place is read as on a battleship board: bay, row, pole —
// 3B10 is bay 3, row B (letters from the left, standing in the corridor), from the 10th pole. What grows is drawn with the planner's colours and pictures,
// deeper as the harvest comes. On a desktop the bays stand under their columns of the board; on a tablet and a phone the blocks go one under the other.
import { el, farmToday } from '../ui.js';
import { openFast, select } from '../api.js';
import { S, readBoard, phasesOf, sd, real, allTables, rowsId, pole2, cultivarLines } from '../planner/state.js';
import { TYPES, typeOf, glyph } from '../planner/types.js';
import { boardRange } from '../planner/index.js';
import { scoutOf } from './plan2d.js';

const FIRST = 2;                                       // the first pole past the corridor
const letter = i => String.fromCharCode(64 + i);
const DEEP = { Baby: 1, Growing: 2, Flowering: 3, Harvest: 4 };

export function drawBlocks(slot, fv, free = false) {
  const { site, X, M } = fv, LAST = site.grid.bayL / site.grid.pillar, root = el('div', 'fm' + (free ? ' is-free' : ''));
  const side = el('div', 'fm-side'), farm = el('div', 'fm-farm'), bays = new Map();
  if (!free) { farm.style.marginLeft = X(site.bays[0].s0) + 'px'; farm.style.width = M(site.bays.at(-1).s1 - site.bays[0].s0) + 'px'; side.style.width = X(site.bays[0].s0) - 40 + 'px'; }
  for (let i = 0; i < site.bays.length; i += 2) {
    const block = el('div', 'fm-block');
    for (const b of site.bays.slice(i, i + 2)) {
      const bay = el('section', 'fm-bay'), head = el('button', 'fm-head'), scout = el('button', 'fm-scout'), body = el('div', 'fm-body'), rows = el('div', 'fm-rows');
      head.type = scout.type = 'button'; head.append(el('b', null, 'Bay ' + b.n), el('span', null, b.kind)); scout.hidden = true;
      const addr = { bay: b.zone };
      head.onclick = () => fv.go('#/bay/' + addr.bay); scout.onclick = () => fv.go('#/ipm/scouting/' + b.zone);
      bay.append(head, scout, body, rows); block.append(bay); bays.set(b.n, { b, addr, scout, body, rows });
    }
    block.append(el('div', 'fm-corridor', 'Corridor'));
    farm.append(block);
  }
  root.append(side, farm); slot.append(root);

  const say = (b, m = b) => { const p = phasesOf({ ...b, m: m.m || b.m, tp: m.tp ?? b.tp }).find(x => x.a <= S.today && x.b > S.today), hs = m.m?.harvest ?? b.hs; return { k: p?.k || 'Harvest', text: hs <= S.today ? 'Harvest' : 'harvest ' + sd(hs) }; };
  // one crop on a tile: its picture, its name along the row, when it is cut
  function part(b, name, line, share) {
    const k = typeOf(S.crops.get(b.crop_id)), s = say(b, line), n = el('span', 'fm-crop is-' + DEEP[s.k]);
    n.style.setProperty('--c', TYPES[k].color); n.style.flexGrow = share || 1; n.dataset.kind = k;
    const words = el('span', 'fm-words'); words.append(el('b', null, name), el('span', null, s.text));
    n.append(glyph(k), words); n.say = `${name}, ${s.k === 'Harvest' ? 'in harvest' : `${s.k.toLowerCase()}, ${s.text}`}${b.estimated ? ', transplanting date to confirm' : ''}`;
    return n;
  }
  function tile(at, name, kids, o = {}) {
    const t = el(o.off ? 'div' : 'button', 'fm-tile' + (o.cls ? ' ' + o.cls : ''));
    if (!o.off) { t.type = 'button'; t.onclick = () => fv.go('#/grow/planner/' + (o.go || name)); }
    t.style.gridColumn = `${at.col} / span ${at.cols || 1}`; t.style.gridRow = `${LAST - at.to + 1} / span ${at.to - at.from}`;
    if (at.cols > 1) t.classList.add('is-wide');
    if (kids.length > 1 || o.thin) t.classList.add('is-split');
    let inside = kids;
    if (kids.length > 1) { const side = el('span', 'fm-two'); side.append(...kids); inside = [side]; }      // two crops on one table: side by side, as wide as their gutters
    t.append(el('span', 'fm-name', name), ...inside); if (o.off) t.setAttribute('role', 'img');
    t.title = name + ' · ' + (kids.map(k => k.say).filter(Boolean).join(' + ') || o.say || ''); t.setAttribute('aria-label', t.title);
    return t;
  }
  const quiet = (k, text, ask) => { const n = el('span', 'fm-crop is-none'), w = el('span', 'fm-words'); w.append(el('span', null, text)); if (ask) w.append(el('span', null, ask)); if (k) n.append(glyph(k)); n.append(w); n.say = text + (ask ? ', ' + ask : ''); return n; };

  function paint(d, pest, zones) {
    readBoard(d);
    const seen = new Map(), add = (k, n = 1) => seen.set(k, (seen.get(k) || 0) + n);
    for (const { b, addr, scout, body, rows } of bays.values()) {
      const tables = S.sections.filter(s => s.bay === b.n).flatMap(s => s.tables), named = tables.filter(t => t.pole || t.aside);
      const spot = t => { const m = /^\d+([A-Z])(\d+)$/.exec(t.label); return m && { row: m[1].charCodeAt(0) - 64, pole: Number(m[2]) }; };
      const poles = [...new Set(named.map(t => spot(t)?.pole).filter(Boolean))].sort((x, y) => x - y);
      const loose = !poles.length && tables.length > 1;      // tables without a pole in their name: one beside the other
      const count = loose ? tables.length : poles.length ? Math.max(...named.map(t => spot(t)?.row || 1)) : Math.max(1, ...tables.map(t => t.units || 1)), out = [];
      body.style.gridTemplateColumns = rows.style.gridTemplateColumns = `var(--fm-axis) repeat(${count}, minmax(0, 1fr))`;
      body.classList.toggle('is-rows', !poles.length);
      body.style.gridTemplateRows = `repeat(${LAST - FIRST}, minmax(0, 1fr))`;
      // the poles, at the corridor's end of what stands there
      for (const p of poles.length ? poles : [2, 10, 18]) { const n = el('span', 'fm-pole', pole2(p)); n.style.gridRow = `${LAST - p} / span 1`; out.push(n); }
      for (const t of tables) {
        const s = spot(t), at = poles.length && s ? { col: s.row + 1, from: s.pole, to: poles.find(p => p > s.pole) || LAST } : { col: loose ? 2 + tables.indexOf(t) : 2, cols: loose ? 1 : count, from: FIRST, to: LAST };
        if (!real(t)) { out.push(tile(at, t.label, [quiet(null, t.aside || 'Out of service')], { off: true, cls: 'is-aside' })); continue; }
        const vine = t.live.length === 1 && t.live[0].rows?.length ? t.live[0] : null;
        if (vine && !poles.length) {      // a vine bay: a tile for the rows of one cultivar
          for (const x of vine.lines) {
            const l = vine.lines.length === 1 ? { ...x, from: 1, to: Math.max(count, x.to) } : x;      // one cultivar: the whole bay, as on the planner
            const name = b.n + rowsId(vine, l.from, l.to), k = typeOf(S.crops.get(vine.crop_id));
            out.push(tile({ ...at, col: l.from + 1, cols: l.to - l.from + 1 }, name, [part(vine, l.cultivar || S.crops.get(vine.crop_id).name, l)], { go: t.label, thin: l.from === l.to })); add(k, l.to - l.from + 1);
          }
          continue;
        }
        const name = t.pole || loose ? t.label : count > 1 ? `${b.n}A–${letter(count)}` : String(b.n), go = { go: t.label };
        if (t.live.length) { out.push(tile(at, name, t.live.map(x => part(x, S.crops.get(x.crop_id).name, x, x.units)), go)); t.live.forEach(x => add(typeOf(S.crops.get(x.crop_id)), t.pole || loose ? 1 : count)); }
        else if (t.state === 'empty') { out.push(tile(at, name, [quiet(null, 'Empty')], { ...go, cls: 'is-empty' })); add('none'); }
        else { out.push(tile(at, name, [t.state === 'check' ? quiet('unknown', S.crops.get(t.due.crop_id).name, 'planted?') : quiet('unknown', 'Not known')], { ...go, cls: 'is-ask' })); add('unknown'); }
      }
      body.replaceChildren(...out);
      rows.style.visibility = loose || !tables.length ? 'hidden' : '';
      rows.replaceChildren(el('span'), ...Array.from({ length: count }, (_, i) => el('span', null, letter(i + 1))));
      const z = zones.find(x => x.code === b.zone), sc = z && scoutOf(pest, z.id);
      if (z) addr.bay = z.id;
      scout.hidden = !pest || !z; scout.className = 'fm-scout ' + (sc?.tone || ''); scout.textContent = sc?.text || 'no traps'; scout.setAttribute('aria-label', `Scouting of bay ${b.n}: ${scout.textContent}`);
    }
    const kinds = el('div', 'fm-kinds');
    for (const k of Object.keys(TYPES)) if (seen.has(k)) { const r = el('span', 'fm-kind'); r.append(glyph(k), el('span', null, k === 'unknown' ? 'Not known, to confirm' : TYPES[k].label), el('b', null, String(seen.get(k)))); kinds.append(r); }
    const steps = el('div', 'fm-steps');
    [['Baby', 1], ['Growing', 2], ['Flowering, fruiting', 3], ['Harvest', 4]].forEach(([t, n]) => { const r = el('span'); r.append(el('i', 'fm-step is-' + n), t); steps.append(r); });
    side.replaceChildren(el('div', 'fm-title', 'Growing today'), el('div', 'hint', 'Tables and rows of each kind'), kinds, steps,
      el('div', 'hint fm-how', '3B10: bay 3, row B from the left, table from pole 10. Tap a table to open it on the planner.'));
  }

  const read = async () => {
    const zones = await select('zone', `select=id,code&farm_id=eq.${fv.farm.id}`).catch(() => []);
    await openFast([['table_board', { p_farm: fv.farm.id, ...boardRange() }], ['pest_overview', { p_farm: fv.farm.id }, true]], {
      show: ([d, pest]) => paint(d, pest, zones || []),
      waiting: () => side.replaceChildren(el('div', 'hint', 'Reading the crops…')),
      failed: e => side.replaceChildren(el('div', 'note bad', 'Crops not read: ' + e.message)),
      stillHere: () => fv.live() && root.isConnected,
    });
  };
  read().catch(err => console.warn('Farm view map', err));
  const off = fv.onTick(n => { if (n % 5 === 0) read().catch(() => {}); });
  return { dispose() { off(); root.remove(); } };
}
