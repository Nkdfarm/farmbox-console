// The board: the top bar, the counts, the crop kinds, one thin line a table (owner's design, 28 Dec 2026)
import { el, pref } from '../ui.js';
import { isPhone } from '../screen.js';
import { tagCmd } from '../registry.js';
import { printLabels } from '../labels.js';
import { S, DAY, SPANS, SPAN_KEY, span, view, ds, sd, allTables, real, phasesOf, phaseNow, unitWord, rowsId, pole2 } from './state.js';
import { TYPES, typeOf, glyph } from './types.js';
import { openEdit, openBatch, openPlan, openDrafts, ghosts, isOpen } from './panel.js';
import { grips, late } from './phases.js';
import { openSheets, hasSheets } from './sheets.js';
import { photosButton, hasPhotos } from './photos.js';
import { load, paint } from './index.js';

const MANY = 24;
const pc = v => v.toFixed(3) + '%';
const btn = (text, on, cls = 'btn btn-sm') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = on; return b; };

export function counts() {
  const v = view(), all = [...S.batches.values()], t = allTables().filter(real);
  return {
    empty: t.filter(x => x.state === 'empty'),
    due: all.filter(b => !b.planted && b.tp >= S.today && b.tp < S.today + 7),
    fill: t.filter(x => x.state === 'unknown' || x.due),
    dates: t.filter(x => x.live.some(b => b.estimated)),
    drafts: all.filter(b => b.draft && b.tp < v.to),
  };
}

export function topBar() {
  const v = view(), top = el('div', 'tp-top'), move = n => () => { S.off += n * Math.round(v.span / 3 / 7) * 7; load(); };
  const back = btn('‹', move(-1)), next = btn('›', move(1)); back.setAttribute('aria-label', 'Earlier'); next.setAttribute('aria-label', 'Later');
  const seg = el('div', 'seg');
  SPANS.forEach(([n, label]) => { const b = btn(label, () => { pref.set(SPAN_KEY, String(n)); S.off = 0; paint(); }, 'seg-btn'); b.setAttribute('aria-pressed', String(n === span())); seg.append(b); });
  top.append(btn('Today', () => { S.off = 0; load(); }), back, next, el('b', 'tp-range', `${sd(v.from)} – ${sd(v.to - 1)} ${ds(v.to - 1).slice(0, 4)}`), seg, el('div', 'spacer'));
  if (S.data.may_plan && hasSheets(S.farm)) top.append(btn('Update from the sheets', openSheets, 'btn'));
  if (S.data.may_plan && hasPhotos()) top.append(photosButton());
  if (S.data.may_plan) top.append(tagCmd(btn('＋ Plan a crop', () => openPlan(), 'btn btn-primary'), 'plan_position'));
  return top;
}

export function chips() {
  const c = counts(), box = el('div', 'tp-chips'), may = S.data.may_plan;
  const chip = (n, label, on, act) => { const b = btn('', act, 'tp-chip'); b.append(el('b', null, String(n)), el('span', null, label)); b.setAttribute('aria-pressed', String(!!on)); box.append(b); };
  const filter = k => () => { S.only = S.only === k ? null : k; paint(); };
  chip(c.empty.length, c.empty.length === 1 ? 'table empty today' : 'tables empty today', S.only === 'empty', filter('empty'));
  chip(c.due.length, 'to transplant in 7 days', S.only === 'due', filter('due'));
  if (may) {
    chip(c.fill.length, c.fill.length === 1 ? 'table to fill in' : 'tables to fill in', isOpen('fill'), () => openEdit('fill'));
    chip(c.dates.length, c.dates.length === 1 ? 'table with a date to confirm' : 'tables with a date to confirm', isOpen('dates'), () => openEdit('dates'));
    chip(c.drafts.length, c.drafts.length === 1 ? 'draft to approve' : 'drafts to approve', isOpen('drafts'), openDrafts);
  }
  const lab = c.due.filter(b => !b.draft);
  if (S.only === 'due' && lab.length) box.append(btn(`Print ${lab.length} label${lab.length === 1 ? '' : 's'}`, async () => { if ((await printLabels(lab.map(b => b.id)))?.length) load(true); }));
  return box;
}

export function kinds() {
  const box = el('div', 'tp-kinds'), here = new Set([...S.batches.values()].map(b => typeOf(S.crops.get(b.crop_id))));
  Object.keys(TYPES).filter(k => here.has(k)).forEach(k => {
    const b = btn('', () => { S.type = S.type === k ? null : k; paint(); }, 'tp-kind');
    b.append(glyph(k), el('span', null, TYPES[k].label)); b.setAttribute('aria-pressed', String(S.type === k)); box.append(b);
  });
  return box;
}

const H = { Baby: 2, Growing: 5, Flowering: 7, Harvest: 11 };
export function segment(k, color) {
  const s = el('i', 'tp-seg is-' + k.toLowerCase()); s.style.setProperty('--c', color); s.style.setProperty('--h', H[k] + 'px');
  return s;
}

// one batch as a line: thin while small, dotted in flower, thick at the harvest; its picture at the transplanting day
function lineOf(b, v, o = {}) {
  const from = Math.max(b.tp, v.from), to = Math.min(b.he + 1, v.to);
  if (to <= from) return null;
  const c = S.crops.get(b.crop_id), k = typeOf(c), wide = to - from;
  const a = el(o.ghost ? 'span' : 'button', 'tp-line' + (b.live ? ' is-live' : b.past ? ' is-past' : b.draft || o.ghost ? ' is-draft' : ' is-plan') + (S.panel?.id === b.id && S.panel?.k === 'batch' && (!(b.lines?.length > 1) || (S.panel.row ?? b.lines[0].row) === b.line?.row) ? ' is-sel' : '') + (S.type && S.type !== k ? ' is-dim' : ''));
  if (!o.ghost) { a.type = 'button'; a.onclick = e => { e.stopPropagation(); openBatch(b.id, b.line?.row ?? null); }; a.dataset.k = 'line:' + b.id + (o.key || ''); }
  a.style.left = pc((from - v.from) / v.span * 100); a.style.width = pc(wide / v.span * 100); a.style.setProperty('--c', TYPES[k].color);
  for (const p of phasesOf(b)) {
    const pa = Math.max(p.a, from), pb = Math.min(p.b, to);
    if (pb <= pa) continue;
    const s = segment(p.k, TYPES[k].color); s.style.left = pc((pa - from) / wide * 100); s.style.width = pc((pb - pa) / wide * 100); a.append(s);
  }
  a.append(glyph(k, 'tp-g tp-mark'));
  if (b.live && b.estimated || b.check) a.append(el('i', 'tp-ask'));
  if (o.name) a.append(el('span', 'tp-name', c.name));
  a.title = `${o.label} · ${c.name}${o.cultivar ? ' ' + o.cultivar : ''} · transplanting ${sd(b.tp)} · harvest ${sd(b.hs)} to ${sd(b.he)}` + (b.check ? ' · planned, nobody said it was planted' : b.stale ? ' · never planted' : b.live && b.estimated ? ' · date to confirm' : b.draft ? ' · draft' : '');
  a.setAttribute('aria-label', a.title);
  return a;
}

// the lines of one table: one a crop standing there (two on a split table), or one a cultivar in a vine bay
function lanesOf(t) {
  if (t.live.length === 1 && t.live[0].rows?.length) {
    const b = t.live[0];
    return b.lines.map((l, i) => ({ t, first: !i, id: b.lines.length === 1 ? rowsId(b, 1, Math.max(t.units, l.to)) : l.id, cur: { ...b, tp: l.tp, hs: l.m.harvest, he: l.m.end, m: l.m, line: l }, cultivar: l.cultivar }));
  }
  return (t.live.length ? t.live : [null]).map((cur, i) => ({ t, first: !i, id: i ? '' : t.label, cur }));
}

function laneRow(l, v, gone) {
  const { t, cur } = l, may = S.data.may_plan && real(t), next = t.list.find(b => b.tp >= S.today && !b.planted);
  const kind = cur ? typeOf(S.crops.get(cur.crop_id)) : null, ph = cur && phaseNow(cur), ask = !cur && (t.state === 'unknown' || t.state === 'check');
  const name = el(may ? 'button' : 'div', 'tp-table' + (S.panel?.k === 'edit' && S.panel.focus === t.id ? ' is-sel' : ''));
  name.dataset.t = t.id;
  if (may) { name.type = 'button'; name.dataset.k = 'table:' + t.id + l.id; name.title = `Change crop or date of ${t.label}`; name.onclick = () => openEdit(t.sec.id, t.id); }
  const dot = el('i', 'tp-dot' + (cur ? ' is-on' : t.aside ? ' is-aside' : ask ? ' is-ask' : '')); if (cur) dot.style.setProperty('--c', TYPES[kind].color);
  const crop = cur ? (l.cultivar ? `${TYPES[kind].label} ${l.cultivar}` : S.crops.get(cur.crop_id).name) : t.aside || (t.out ? 'Out of service' : t.state === 'unknown' ? 'Not known' : t.state === 'check' ? S.crops.get(t.due.crop_id).name + '?' : 'Empty');
  const off = cur?.live && cur.line ? cur.line.m.harvest - cur.line.f.harvest : 0;
  const said = cur ? (cur.units && cur.units < t.units ? `${cur.units} ${unitWord(t, cur.units)}` : ph ? ph.k + (off ? ` ${off > 0 ? '+' : '−'}${Math.abs(off)} d` : '') : '') : ask ? (t.state === 'check' ? 'planted?' : 'set crop') : next ? (next.tp === S.today ? 'today' : 'from ' + sd(next.tp)) : '';
  name.append(el('span', 'tp-id', l.id), dot, el('span', 'tp-crop' + (cur ? '' : ' is-none'), crop), el('span', 'tp-ph' + (ask ? ' is-ask' : ''), said));

  const track = el('div', 'tp-lane' + (S.type || !S.only || (S.only === 'empty' ? t.state === 'empty' && !t.aside : t.list.some(b => !b.planted && b.tp >= S.today && b.tp < S.today + 7)) ? '' : ' is-dim'));
  name.classList.toggle('is-dim', track.classList.contains('is-dim'));
  if (may) {
    const hit = el('button', 'tp-hit'); hit.type = 'button'; hit.tabIndex = -1; hit.title = hit.ariaLabel = 'Plan a crop on ' + t.label;
    hit.onclick = e => { const r = track.getBoundingClientRect(); openPlan(t, Math.floor(v.from + (e.clientX - r.left) / r.width * v.span)); };
    track.append(hit);
  }
  if (!cur && t.state === 'unknown' && t.since != null) {
    const a = Math.max(t.since, v.from), z = Math.min(S.today + 1, v.to);
    if (z > a) { const u = el('span', 'tp-line is-live is-unknown'); u.style.left = pc((a - v.from) / v.span * 100); u.style.width = pc((z - a) / v.span * 100); u.style.setProperty('--c', TYPES.unknown.color); const s = segment('Baby', TYPES.unknown.color); s.style.left = 0; s.style.width = '100%'; u.append(s, glyph('unknown', 'tp-g tp-mark')); track.append(u); }
  }
  let was = !cur && t.state === 'unknown' && t.since != null ? { he: S.today } : null;
  const list = [...(l.first ? t.list.filter(b => !t.live.includes(b) && !gone.has(b.id)) : []), ...(cur ? [cur] : []), ...(l.first ? ghosts().filter(g => g.t === t) : [])].sort((a, b) => a.tp - b.tp);
  for (const b of list) {
    const label = !b.live && !b.past && b.tp >= v.from && was?.crop_id !== b.crop_id && (b.tp - Math.max(v.from, was ? was.he + 1 : v.from)) / v.span > (isPhone() ? 0.42 : 0.14);
    const o = { label: t.label, cultivar: b === cur ? l.cultivar : '', key: b === cur ? l.id : '', name: label, ghost: b.ghost };
    let line = lineOf(b, v, o);
    if (line) track.append(line);
    if (line && b === cur && b.live && b.line) {
      const f = b.line.f.harvest;
      if (off && f >= v.from && f < v.to) { const m = el('i', 'tp-fc'); m.style.left = pc((f - v.from) / v.span * 100); m.title = `Forecast: harvest from ${sd(f)}, now ${late(off)}`; track.append(m); }
      if (may) grips(track, b, b.line, v, m => { const n = lineOf({ ...b, m, hs: m.harvest, he: m.end }, v, o); if (n) { line.replaceWith(n); line = n; } }, () => openBatch(b.id, b.line.row));
    }
    was = b;
  }
  return [name, track];
}

function months(v) {
  const out = [];
  for (let d = v.from; d < v.to; d++) if (d === v.from || ds(d).endsWith('-01')) out.push(d);
  return out;
}
function axis(v) {
  const row = el('div', 'tp-row tp-axis'), track = el('div', 'tp-days'), at = d => pc((d - v.from) / v.span * 100), ms = months(v), phone = isPhone();
  ms.forEach((d, i) => {
    if (!i && ms[1] && (ms[1] - v.from) / v.span < (phone ? 0.3 : 0.07)) return;
    const m = el('span', 'tp-month', new Date(d * DAY).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) + ((!i && ds(d).slice(5, 7) !== '12') || ds(d).slice(5, 7) === '01' ? ' ' + ds(d).slice(0, 4) : '')); m.style.left = at(d); track.append(m);
  });
  const step = v.span > 120 ? (phone ? 28 : 14) : phone && v.span > 40 ? 28 : 7;
  for (let d = v.from + ((8 - (new Date(v.from * DAY).getUTCDay() || 7)) % 7); d < v.to - 1; d += step) { const k = el('span', 'tp-tick', String(+ds(d).slice(8))); k.style.left = at(d); track.append(k); }
  row.append(el('div', 'hint', S.data.may_plan ? 'Click a table to change its crop or date, drag a phase to its real day' : ''), track);
  return row;
}

export function board() {
  const v = view(), box = el('div', 'tp-board'), gone = new Set(), g = ghosts(), ms = months(v);
  for (const x of g) for (const b of x.t.list) if (b.draft && b.tp <= x.he + (x.cleanup || 0) && b.he + (b.cleanup || 0) >= x.tp) gone.add(b.id);
  box.style.setProperty('--week', pc(700 / v.span)); box.style.setProperty('--week-at', pc(((8 - (new Date(v.from * DAY).getUTCDay() || 7)) % 7) / v.span * 100));
  box.append(axis(v));
  for (const s of S.sections) {
    const row = el('div', 'tp-row' + (s.last ? ' is-last' : '')); row.dataset.sec = s.id;
    const lab = el('div', 'tp-label'), may = S.data.may_plan, tag = el(may ? 'button' : 'div', 'tp-tag');
    if (may) { tag.type = 'button'; tag.dataset.k = 'sec:' + s.id; tag.title = tag.ariaLabel = 'Change crops and dates of ' + (s.pole ? `bay ${s.bay}, the tables at pole ${pole2(s.pole)}` : s.id); tag.onclick = () => openEdit(s.id); }
    tag.append(el('b', null, s.pole ? String(s.bay) : s.id), el('span', null, s.pole ? 'pole ' + pole2(s.pole) : s.sys));
    const names = el('div', 'tp-tables'), track = el('div', 'tp-track');
    for (const d of ms.slice(1)) { const m = el('i', 'tp-mline'); m.style.left = pc((d - v.from) / v.span * 100); track.append(m); }
    // a zone of single plants (hundreds of positions): the ones with nothing on them are one line, planned from its first
    const idle = s.tables.length > MANY ? s.tables.filter(x => x.state === 'empty' && !x.list.length && real(x)) : [], fold = idle.length > 2 ? new Set(idle.slice(1)) : null;
    for (const t of s.tables) {
      if (fold?.has(t)) continue;
      for (const l of lanesOf(t)) {
        const [n, k] = laneRow(l, v, gone); names.append(n); track.append(k);
        if (fold && t === idle[0]) { n.classList.remove('is-sel'); n.querySelector('.tp-crop').textContent = `and ${idle.length - 1} more empty`; }
      }
    }
    if (S.today >= v.from && S.today < v.to) { const n = el('i', 'tp-now'); n.style.left = pc((S.today - v.from) / v.span * 100); track.append(n); }
    lab.append(tag, names); row.append(lab, track); box.append(row);
  }
  return box;
}

export function legend() {
  const l = el('div', 'tp-legend hint'), item = (node, text) => { const s = el('span'); s.append(node, text); l.append(s); };
  [['Baby', 'Baby'], ['Growing', 'Growing'], ['Flowering', 'Flowering, fruiting'], ['Harvest', 'Harvest']].forEach(([k, t]) => item(segment(k, 'var(--text-muted)'), t));
  item(el('i', 'tp-key is-fc'), 'Harvest as forecast'); item(el('i', 'tp-key is-live'), 'Planted'); item(el('i', 'tp-key is-plan'), 'Planned'); item(el('i', 'tp-key is-draft'), 'Draft, to approve'); item(el('i', 'tp-ask'), 'Transplanting date to confirm');
  return l;
}
