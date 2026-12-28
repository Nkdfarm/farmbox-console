// The real phases of a growing crop: the start of a phase is dragged on the board or moved in the panel, what comes after it moves with it
// (owner, 28 Dec 2026). The forecast stays beside it. Written by set_batch_phases (20261228190000).
import { el } from '../ui.js';
import { rpc } from '../api.js';
import { S, ds, sd, view, phasesOf, linesOf } from './state.js';
import { TYPES, typeOf } from './types.js';
import { segment } from './board.js';
import { act, paint } from './index.js';

const ORDER = ['growing', 'flowering', 'harvest', 'end'];
const SAY = { growing: 'Growing from', flowering: 'Flowering from', harvest: 'Harvest from', end: 'Harvest until' };
export const late = n => !n ? 'as forecast' : `${Math.abs(n)} day${Math.abs(n) === 1 ? '' : 's'} ${n > 0 ? 'later' : 'earlier'}`;
// a boundary is drawn where the phase before it ends: the last day of harvest at its evening
const at = (m, k) => m[k] + (k === 'end' ? 1 : 0);

// one boundary moved by n days, the ones after it with it; never onto the phase before, and a crop that stands is there until today
export function moved(l, key, n) {
  const m = { ...l.m }, ks = ORDER.filter(k => m[k] != null), i = ks.indexOf(key), first = i ? m[ks[i - 1]] + (key === 'end' ? 0 : 1) : l.tp + 1;
  const d = Math.max(m[key] + n, key === 'end' ? Math.max(first, S.today) : first) - m[key];
  for (const k of ks.slice(i)) m[k] += d;
  m.end = Math.max(m.end, m.harvest, S.today);
  return m;
}
// each phase at least a day after the one before, as the server wants it: a crop of a few days has less room than its forecast draws
function apart(l, m) {
  let was = l.tp; const o = { ...m };
  for (const k of ORDER) if (o[k] != null) was = o[k] = Math.max(o[k], was + (k === 'end' ? 0 : 1));
  return o;
}

export function savePhases(id, row, key, n) {
  let said = '';
  return act(async () => {
    const b = S.batches.get(id), l = b?.lines.find(x => x.row === row);
    if (!l) throw new Error('This crop has changed: look again.');
    const m = moved(l, key, n);
    if (ORDER.every(k => m[k] === l.m[k])) return false;
    said = `${SAY[key]} ${sd(m[key])}`;
    const day = d => d == null ? null : ds(d);
    const r = await rpc('set_batch_phases', { p_plan: id, p_lines: b.lines.map(x => { const q = apart(x, x === l ? m : x.m); return { row: x.row, growing: day(q.growing), flowering: day(q.flowering), harvest: day(q.harvest), end: day(q.end), set: x === l || x.set }; }) });
    if (r?.next && !S.panel) S.panel = { k: 'batch', id, row };           // another planting is in the way: the panel says so
    return () => rpc('set_batch_phases', { p_plan: id, p_lines: r.before });
  }, () => said);
}

// ── dragging ─────────────────────────────────────────────────────────────────
// o: the line, the boundary, how wide a day is, what to draw while it moves, what to do with the days moved
function drag(grip, o) {
  grip.onpointerdown = e => {
    if (e.button || S.drag || S.saving) return;
    e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId);
    const x0 = e.clientX, day = o.day(), tip = el('div', 'tp-tip'); let n = 0;
    S.drag = true; grip.classList.add('is-on'); S.mount.querySelector('.tp').append(tip);
    const draw = x => {
      const m = moved(o.l, o.key, n); o.draw(m);
      tip.replaceChildren(el('b', null, `${SAY[o.key]} ${sd(m[o.key])}`), el('span', null, late(m[o.key] - o.l.f[o.key]) + (m[o.key] === o.l.f[o.key] ? '' : ' than forecast')));
      const r = grip.getBoundingClientRect(), w = tip.offsetWidth; tip.style.left = Math.min(Math.max(r.left + r.width / 2 - w / 2, 6), innerWidth - w - 6) + 'px'; tip.style.top = (r.top > 56 ? r.top - tip.offsetHeight - 6 : r.bottom + 6) + 'px';
    };
    const end = save => {
      grip.onpointermove = grip.onpointerup = grip.onpointercancel = grip.onlostpointercapture = null; removeEventListener('keydown', esc, true); tip.remove(); S.drag = false;
      if (save && n) o.save(n); else { if (grip.isConnected) paint(); if (save && !n) o.tap?.(); }
    };
    const esc = k => { if (k.key === 'Escape') { k.stopPropagation(); k.preventDefault(); end(false); } };
    grip.onpointermove = m => { const d = Math.round((m.clientX - x0) / day); if (d !== n) { n = d; draw(); } };
    grip.onpointerup = () => end(true); grip.onpointercancel = grip.onlostpointercapture = () => end(false);      // lost: the page was left or drawn again
    addEventListener('keydown', esc, true);
    draw();
  };
  grip.onclick = e => e.stopPropagation();
}

// the handles over one line of the board; redraw(m) draws the line again as it would be
export function grips(track, b, l, v, redraw, tap) {
  const all = [], place = m => all.forEach(([k, g]) => { const d = at(m, k); g.hidden = d <= v.from || d > v.to; g.style.left = ((d - v.from) / v.span * 100).toFixed(3) + '%'; });
  for (const k of ORDER.filter(x => l.m[x] != null)) {
    const g = el('i', 'tp-grip'); g.title = k === 'end' ? 'Drag: the harvest ends' : `Drag: ${k === 'harvest' ? 'the harvest' : k} starts`; g.setAttribute('aria-hidden', 'true');      // the panel has the same with buttons
    drag(g, { l, key: k, day: () => track.getBoundingClientRect().width / v.span, draw: m => { redraw(m); place(m); }, save: n => savePhases(b.id, l.row, k, n), tap });
    all.push([k, g]); track.append(g);
  }
  place(l.m);
}

// ── in the panel ─────────────────────────────────────────────────────────────
const btn = (text, on, label) => { const b = el('button', 'btn btn-sm', text); b.type = 'button'; b.onclick = on; if (label) b.setAttribute('aria-label', label); return b; };
export function phaseBox(b, row, may, pick) {
  const l = b.lines.find(x => x.row === row) || b.lines[0], box = el('div', 'tp-phases'), color = TYPES[typeOf(S.crops.get(b.crop_id))].color, edit = may && b.live;
  if (b.lines.length > 1) {
    const tabs = el('div', 'tp-tabs');
    for (const x of b.lines) { const t = btn(`${x.cultivar} ${x.id}`, () => pick(x.row)); t.className = 'tp-tab'; t.setAttribute('aria-pressed', String(x === l)); tabs.append(t); }
    box.append(tabs);
  }
  const line = { ...b, tp: l.tp, hs: l.m.harvest, he: l.m.end, m: l.m };
  if (edit) {
    // the whole life of the crop in one strip, with handles a finger can take; under it, thin, the forecast
    const from = l.tp, to = Math.max(l.m.end, l.f.end) + Math.max(7, Math.round((l.m.end - l.tp) * .12)), w = to - from, strip = el('div', 'tp-strip'), bar = el('div', 'tp-strip-bar'), all = [];
    const parts = (host, m, cls) => host.replaceChildren(...phasesOf({ ...line, m, hs: m.harvest, he: m.end }).map(p => { const s = segment(p.k, color); if (cls) s.classList.add(cls); s.style.left = (p.a - from) / w * 100 + '%'; s.style.width = (p.b - p.a) / w * 100 + '%'; return s; }));
    const place = m => { parts(bar, m); all.forEach(([k, g]) => { g.style.left = (at(m, k) - from) / w * 100 + '%'; }); };
    strip.append(bar);
    if (S.today > from && S.today < to) { const n = el('i', 'tp-now'); n.style.left = (S.today - from) / w * 100 + '%'; strip.append(n); }
    for (const k of ORDER.filter(x => l.m[x] != null)) {
      const g = el('i', 'tp-grip is-big'); g.title = 'Drag'; g.setAttribute('aria-hidden', 'true');
      drag(g, { l, key: k, day: () => strip.getBoundingClientRect().width / w, draw: place, save: n => savePhases(b.id, l.row, k, n) });
      all.push([k, g]); strip.append(g);
    }
    if (l.set || l.m.harvest !== l.f.harvest || l.m.end !== l.f.end) { const f = el('div', 'tp-strip-fc'); parts(f, l.f); strip.classList.add('has-fc'); f.title = 'Forecast'; strip.append(f); }
    place(l.m); box.append(strip);
  }
  for (const f of phasesOf(line)) {
    const k = f.k.toLowerCase(), key = k === 'baby' ? null : k, r = el('div', 'tp-phase' + (f.a <= S.today && f.b > S.today && !b.past ? ' is-now' : '')), s = el('span', 'tp-phase-s'), name = f.k === 'Flowering' && !edit ? 'Flowering, fruiting' : f.k;
    s.append(segment(f.k, color)); r.append(s, el('span', null, name), el('span', 'tp-phase-d', `${sd(f.a)} – ${sd(f.b - 1)}`));
    if (edit && key) r.append(btn('−', () => savePhases(b.id, l.row, key, -1), `${name} starts a day earlier`), btn('＋', () => savePhases(b.id, l.row, key, 1), `${name} starts a day later`));
    box.append(r);
  }
  if (edit) {
    const r = el('div', 'tp-phase'); r.append(el('span', 'tp-phase-s'), el('span', null, 'Harvest ends'), el('span', 'tp-phase-d', sd(l.m.end)), btn('−', () => savePhases(b.id, l.row, 'end', -1), 'Harvest ends a day earlier'), btn('＋', () => savePhases(b.id, l.row, 'end', 1), 'Harvest ends a day later')); box.append(r);
  }
  const d = l.m.harvest - l.f.harvest;
  if (b.live && (d || b.phases)) {
    const w = el('div', 'tp-fc-say'); w.append(el('span', null, `Forecast: harvest from ${sd(l.f.harvest)}. ${d ? `Now ${late(d)}.` : 'Now the same day.'}`));
    if (edit && b.phases) w.append(btn(b.lines.length > 1 ? 'All back to the forecast' : 'Back to the forecast', () => act(async () => { const r = await rpc('set_batch_phases', { p_plan: b.id, p_lines: null }); return () => rpc('set_batch_phases', { p_plan: b.id, p_lines: r.before }); }, 'Back to the forecast')));
    box.append(w);
  }
  return box;
}
