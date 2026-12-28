// The panel beside the board: a batch, a new plan, the crops and dates of the tables, the drafts to approve
import { el, fmtNum, confirmDrawer } from '../ui.js';
import { rpc } from '../api.js';
import { tagCmd } from '../registry.js';
import { printLabels } from '../labels.js';
import { openHarvest } from '../farmlog-forms.js';
import { S, dn, ds, sd, view, allTables, real, fits, cultivarLines, unitWord, freeFrom, rowsSay, pole2 } from './state.js';
import { TYPES, typeOf, glyph } from './types.js';
import { counts } from './board.js';
import { phaseBox } from './phases.js';
import { act, record, undo, paint } from './index.js';

const MORE = 12;      // crops shown before "All crops"
export const isOpen = k => S.panel?.k === k || S.panel?.k === 'edit' && S.panel.scope === k;
const show = p => { S.panel = p; paint(); };
const set = o => show({ ...S.panel, ...o });
export const closePanel = () => show(null);
const btn = (text, on, cls = 'btn btn-sm') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = on; return b; };
// a button that writes once: a second click before the board is drawn again does nothing
const once = (text, on, cls) => { const b = btn(text, () => { b.disabled = true; return on(); }, cls); return b; };
const cropName = id => S.crops.get(id)?.name || 'Crop';
const placeOf = t => t.table ? 'Table ' + t.table : t.sec.tables.length > 1 ? `${t.sec.id} ${t.label}` : /^\d/.test(t.sec.id) ? 'Bay ' + t.sec.id : t.sec.id;

// how a table stands now, in the shape record_tables takes
export const itemOf = t => ({ position_id: t.id, state: t.now.state, since: t.now.since ?? null, seen: t.now.crops,
  crops: t.now.crops.map(c => ({ plan_id: c.plan_id, crop_id: c.crop_id, day: c.day, estimated: c.estimated, units: c.units ?? null, planted: c.planted })) });

export function openEdit(scope, focus = null) {
  const c = counts(), ids = scope === 'fill' ? c.fill.map(t => t.id) : scope === 'dates' ? c.dates.map(t => t.id) : null;
  show({ k: 'edit', scope, focus, ids, open: null, all: {} });
}
export const openBatch = (id, row = null) => show({ k: 'batch', id, row });
export const openDrafts = () => show(isOpen('drafts') ? null : { k: 'drafts' });
export function openPlan(t, day) {
  t = t || counts().empty[0] || allTables().find(real);
  if (!t) return;
  const f = fits(t);
  show({ k: 'plan', sec: t.sec.id, tables: [t.id], crop: f.length === 1 ? f[0].id : null, day: Math.max(day ?? S.today, S.today), rounds: 1 });
}

// the plantings a plan would make: each table from its first free day, round after round
export function ghosts() {
  const P = S.panel;
  if (P?.k !== 'plan' || !P.crop) return [];
  const c = S.crops.get(P.crop), out = [];
  if (!c) return out;
  const grow = c.grow_days || 30, stay = grow + Math.max((c.harvest_days || 1) - 1, 0), clean = c.cleanup || 0;
  for (const id of P.tables) {
    const t = S.tables.get(id); let day = P.day;
    if (!t) continue;
    for (let i = 0; i < P.rounds; i++) {
      const tp = freeFrom(t, day, stay + clean + 1);
      out.push({ t, crop_id: c.id, category: c.category, tp, hs: tp + grow, he: tp + stay, cleanup: clean, ghost: true });
      day = tp + stay + clean + 1;
    }
  }
  return out;
}

// ── parts ────────────────────────────────────────────────────────────────────
function cropChips(t, on, pick, empty) {
  const box = el('div', 'tp-crops'), list = fits(t), key = 'crops:' + t.id, first = list.filter((c, i) => c.used || c.id === on || i < MORE);
  const all = S.panel.allCrops === key || list.length - first.length < 4;
  const one = (id, type, name) => { const b = btn('', () => pick(id), 'tp-kind'); b.append(glyph(type), el('span', null, name)); b.setAttribute('aria-pressed', String(id === on)); box.append(b); };
  if (empty) one('none', 'none', 'Empty');
  (all ? list : first).forEach(c => one(c.id, typeOf(c), c.name));
  if (!all) box.append(btn(`All ${list.length} crops`, () => set({ allCrops: key }), 'btn btn-sm btn-ghost'));
  if (!list.length) box.append(el('div', 'hint', 'No crop of the library fits this zone.'));
  return box;
}
// A date field that saves when the person is done with it: a date typed by hand fires a change at every digit of the year
function dateField(value, min, max, label, save, key) {
  const i = el('input', 'input tp-date'); i.type = 'date'; i.value = value == null ? '' : ds(value); i.setAttribute('aria-label', label); i.dataset.k = key;
  if (min != null) i.min = ds(min);
  if (max != null) i.max = ds(max);
  let t = 0, was = i.value;
  const go = () => {
    clearTimeout(t);
    if (!i.value || i.value === was) return;
    const n = dn(i.value);
    if ((min != null && n < min) || (max != null && n > max)) { i.classList.add('bad'); return; }
    was = i.value; save(n);
  };
  i.onchange = () => { i.classList.remove('bad'); clearTimeout(t); t = setTimeout(go, 900); };
  i.onblur = () => { clearTimeout(t); t = setTimeout(go, 250); };      // after the click that took the focus away: a redraw before it would lose that click
  i.onkeydown = e => { if (e.key === 'Enter') go(); };
  return i;
}
const cap = t => el('div', 'tp-cap', t);
// what is planned next on a table begins before the crop there ends: said, and moved with one click
function inTheWay(t) {
  const next = t.list.find(q => q.tp >= S.today && !q.planted), end = Math.max(...t.live.map(q => q.he + (q.cleanup || 0)), 0);
  if (!next || next.tp > end) return null;
  const d = end + 1 - next.tp, w = el('div', 'tp-edit-under tp-warn');
  w.append(el('span', null, `${cropName(next.crop_id)} is planned here on ${sd(next.tp)}, before this crop ends.`),
    btn('Move to ' + sd(next.tp + d), () => act(async () => { await rpc('shift_table', { p_position: t.id, p_days: d }); return () => rpc('shift_table', { p_position: t.id, p_days: -d, p_undo: true }); }, 'The plans of this table moved')));
  return w;
}
const clashOf = b => S.tables.get(b.position_id)?.list.find(q => q.id !== b.id && !q.past && q.tp <= b.he + (b.cleanup || 0) && q.he + (q.cleanup || 0) >= b.tp);

// ── the crops of the tables ──────────────────────────────────────────────────
// key: the batch's id, or null where nothing is written
function setCrop(t, key, crop, said) {
  record([t.id], it => {
    const keep = it.crops.filter(c => c.plan_id !== key), old = it.crops.find(c => c.plan_id === key);
    if (crop === 'none') return keep.length ? { ...it, state: 'crop', crops: keep } : { ...it, state: 'empty', since: null, crops: [] };
    // another crop than the one written: its day is a guess until somebody says it
    // the plan of today, when this is the crop it was made for
    const due = !old && t.list.find(b => b.tp === S.today && !b.planted && !b.draft && b.crop_id === crop);
    if (due) return { ...it, state: 'crop', crops: [...it.crops, { plan_id: due.id, crop_id: crop, day: ds(S.today), planted: true, estimated: false }] };
    const day = old?.day || it.since || ds(S.today), now = { ...(old || {}), crop_id: crop, day, planted: true, estimated: old?.planted ? old.estimated : true };
    return { ...it, state: 'crop', crops: !old ? [...it.crops, now] : old.planted ? it.crops.map(c => c === old ? now : c) : [now] };
  }, said);
}
// a planned batch that was planted after all takes the table: what stood there before is over
const setDay = (t, key, day, said) => record([t.id], it => {
  const was = it.crops.find(c => c.plan_id === key);
  return was && { ...it, state: 'crop', crops: (was.planted ? it.crops : [was]).map(c => c === was ? { ...c, day: ds(day), planted: true, estimated: false } : c) };
}, said);

function editRows(t) {
  const P = S.panel, out = [], now = t.now?.crops || [];
  const vine = t.live.length === 1 && t.live[0].rows?.length ? t.live[0] : null;
  (now.length ? now : [null]).forEach((c, i) => {
    const key = t.id + ':' + (c?.plan_id || ''), open = P.open === key, crop = c && S.crops.get(c.crop_id), b = c && S.batches.get(c.plan_id), ask = !c && t.state === 'unknown';
    const row = el('div', 'tp-edit' + (i ? ' is-more' : '') + (P.focus === t.id ? ' is-sel' : '')), line = el('div', 'tp-edit-line');
    row.append(line);
    line.append(el('b', 'tp-edit-id', i ? '' : t.label));
    if (t.aside || t.out) { line.append(el('span', 'hint', t.aside ? t.aside + ', no table' : 'Out of service')); out.push(row); return; }
    const pick = btn('', () => set({ open: open ? null : key }), 'tp-pick' + (ask ? ' is-ask' : ''));
    pick.append(glyph(c ? typeOf(crop) : ask ? 'unknown' : 'none'), el('span', null, c ? crop.name : ask ? 'Choose the crop' : 'Empty'), el('i', 'tp-caret'));
    pick.setAttribute('aria-expanded', String(open)); pick.setAttribute('aria-label', 'Crop on ' + t.label); pick.dataset.k = 'pick:' + key;
    if (vine) {
      // its rows and cultivars are written on the farm log, each with its own day
      pick.disabled = true; line.append(pick); out.push(row);
      const say = el('div', 'tp-edit-under hint', cultivarLines(vine).map(l => `${l.cultivar} ${rowsSay(vine, l)}, ${sd(l.on)}`).join(' · ') + '. '), a = el('a', null, 'Change on Farm log');
      a.href = '#/grow/log'; say.append(a); row.append(say);
      return;
    }
    line.append(pick);
    if (c) {
      const amber = c.estimated || !c.planted, f = dateField(dn(c.day), S.today - 800, S.today, 'Transplanting date on ' + t.label, n => setDay(t, c.plan_id, n), 'day:' + key);
      f.classList.toggle('is-ask', amber); line.append(f);
      if (amber) { const ok = btn('OK', () => setDay(t, c.plan_id, dn(c.day))); ok.title = c.planted ? 'This date is right' : 'Yes, it was planted that day'; ok.dataset.k = 'ok:' + key; line.append(ok); }
      if (c.planted && now.length === 1 && t.units > 1 && !t.drip) line.append(btn('Split', () => set({ open: null, split: t.id, focus: t.id }), 'tp-link'));
    }
    if (c && !c.planted) row.append(el('div', 'tp-edit-under tp-warn', 'Planned for this day. Nobody said it was planted: OK, another day, or Empty.'));
    if (P.split === t.id && c && now.length === 1) {
      const half = Math.ceil(t.units / 2), s = el('div', 'tp-edit-under');
      s.append(el('div', 'hint', `Second crop on this table, on ${t.units - half} of its ${t.units} gutters:`), cropChips(t, null, id => {
        S.panel = { ...S.panel, split: null };
        record([t.id], it => ({ ...it, crops: [{ ...it.crops[0], units: half }, { crop_id: id, day: it.crops[0].day, planted: true, estimated: true, units: t.units - half }] }));
      }));
      row.append(s);
    }
    const both = now.filter(x => x.planted);
    if (c && c.units && both.length > 1 && c.planted) {
      const used = both.reduce((n, x) => n + (x.units || 0), 0), other = both.find(x => x !== c), g = el('div', 'tp-edit-under tp-gut');
      const step = d => () => record([t.id], it => ({ ...it, crops: it.crops.map(x => x.plan_id === c.plan_id ? { ...x, units: x.units + d } : x.plan_id === other.plan_id && used === t.units ? { ...x, units: x.units - d } : x) }));
      const less = btn('−', step(-1)), more = btn('＋', step(1)); less.setAttribute('aria-label', 'Fewer gutters'); more.setAttribute('aria-label', 'More gutters');
      less.disabled = c.units < 2; more.disabled = used === t.units ? other.units < 2 : used > t.units;
      g.append(less, el('span', null, `${c.units} of ${t.units} ${unitWord(t, t.units)}`), more); row.append(g);
    }
    if (open) { const f = el('div', 'tp-edit-under'); f.append(cropChips(t, c ? c.crop_id : ask ? null : 'none', id => { S.panel = { ...S.panel, open: null }; if (id !== (c ? c.crop_id : ask ? null : 'none')) setCrop(t, c?.plan_id ?? null, id); else paint(); }, true)); row.append(f); }
    // what is planned next begins before this one ends
    const w = !i && b?.live && inTheWay(t);
    if (w) row.append(w);
    out.push(row);
  });
  return out;
}

function editPanel(P) {
  const sec = S.sections.find(s => s.id === P.scope), bay = String(P.scope).startsWith('bay:') ? Number(P.scope.slice(4)) : sec?.bay ?? null;
  const peers = P.ids ? [] : bay != null ? S.sections.filter(s => s.bay === bay) : sec ? [sec] : [];
  const list = P.ids ? allTables().filter(t => P.ids.includes(t.id)) : (sec ? [sec] : peers).flatMap(s => s.tables), body = el('div');
  if (peers.length > 1) {
    const tabs = el('div', 'tp-tabs');
    const tab = (label, scope) => { const b = btn(label, () => openEdit(scope), 'tp-tab'); b.setAttribute('aria-pressed', String(P.scope === scope)); tabs.append(b); };
    peers.forEach(s => tab(s.pole ? 'Pole ' + pole2(s.pole) : s.id, s.id)); tab('Whole bay ' + bay, 'bay:' + bay); body.append(tabs);
  }
  list.forEach(t => body.append(...editRows(t)));
  if (!list.length) body.append(el('div', 'hint', 'Nothing left here.'));
  const bulk = list.filter(t => real(t) && !t.live.some(b => b.rows?.length));
  if (!P.ids && bulk.length > 1) {
    const A = P.all || {}, box = el('div', 'tp-all'), line = el('div', 'tp-edit-line'), crop = A.crop && S.crops.get(A.crop);
    const pick = btn('', () => set({ all: { ...A, open: !A.open } }), 'tp-pick'); pick.setAttribute('aria-expanded', String(!!A.open)); pick.dataset.k = 'all:pick';
    pick.append(glyph(A.crop === 'none' || !A.crop ? 'none' : typeOf(crop)), el('span', null, A.crop === 'none' ? 'Empty' : crop?.name || 'Choose the crop'), el('i', 'tp-caret'));
    const day = el('input', 'input tp-date'); day.type = 'date'; day.max = ds(S.today); day.min = ds(S.today - 800); day.value = A.day || ''; day.setAttribute('aria-label', 'Transplanting date for all tables'); day.dataset.k = 'all:day';
    const go = btn('Set all', () => {
      const d = day.value; if (d && !day.checkValidity()) { day.classList.add('bad'); return; }
      if (!A.crop && !d) return;
      S.panel = { ...S.panel, all: {} };
      record(bulk.map(t => t.id), (it, t) => {
        if (A.crop === 'none') return { ...it, state: 'empty', since: null, crops: [] };
        const split = it.crops.filter(c => c.planted).length > 1, stands = it.crops.some(c => c.planted);
        // a day alone: for the crop that stands there, or the planned one when nothing does
        if (!A.crop) return it.crops.length ? { ...it, state: 'crop', crops: it.crops.map(c => c.planted || !stands ? { ...c, day: d, planted: true, estimated: false } : c) } : null;
        if (split) return null;
        if (!fits(t).some(c => c.id === A.crop)) return null;
        const old = it.crops[0], same = old?.crop_id === A.crop;
        if (same && old.planted && !d) return null;      // it is what is written already
        // the same crop keeps its batch; another one takes the place of what stood there
        return { ...it, state: 'crop', crops: [{ plan_id: same ? old.plan_id : null, crop_id: A.crop, day: d || old?.day || it.since || ds(S.today), planted: true, estimated: !d, units: null }] };
      }, 'Saved');
    }, 'btn btn-sm btn-primary');
    const able = () => { go.disabled = !A.crop && !day.value; }; day.oninput = () => { A.day = day.value; able(); }; able();
    line.append(pick, day, go); box.append(el('b', null, `Same for all ${bulk.length} tables`), line);
    const two = bulk.filter(t => t.live.length > 1).map(t => t.label);
    if (two.length && A.crop && A.crop !== 'none') box.append(el('div', 'hint', `${two.join(', ')} ${two.length === 1 ? 'has' : 'have'} two crops: left as they are.`));
    if (A.open) box.append(cropChips(bulk[0], A.crop, id => set({ all: { ...A, crop: id, open: false } }), true));
    body.append(box);
  }
  const back = btn('Undo', undo); back.disabled = !S.undo.length;
  return { title: P.scope === 'fill' ? 'Tables to fill in' : P.scope === 'dates' ? 'Dates to confirm' : 'Crops on the tables', sub: 'Pick the crop and the day it was transplanted. Each change is saved.', body, foot: [back, el('div', 'spacer'), btn('Done', closePanel, 'btn btn-sm btn-primary')], wide: true };
}

// ── one batch ────────────────────────────────────────────────────────────────
function batchPanel(P) {
  const b = S.batches.get(P.id);
  if (!b) return null;
  const t = S.tables.get(b.position_id), c = S.crops.get(b.crop_id), may = S.data.may_plan && !b.past && !b.stale, body = el('div'), vine = b.rows?.length;
  const plants = Math.round((t?.capacity || 0) * (b.units && t ? b.units / t.units : 1)), open = b.live || b.check, move = n => {
    if (open) return setDay(t, b.id, n, 'Transplanted on ' + sd(n));
    n = Math.max(n, S.today);
    act(async () => { await rpc('move_batch', { p_plan: b.id, p_position: null, p_transplant: ds(n) }); return () => rpc('move_batch', { p_plan: b.id, p_position: null, p_transplant: ds(b.tp) }); }, 'Moved to ' + sd(n));
  };
  if (may && (b.check || b.live && b.estimated) && !vine) {
    const q = el('div', 'tp-question');
    q.append(el('b', null, `Transplanted on ${sd(b.tp)}?`), el('div', 'hint', b.check ? 'It was planned for that day. Nobody said it was planted.' : 'The date is an estimate. Nobody has recorded it.'), once('Yes, this date is right', () => setDay(t, b.id, b.tp, 'Transplanted on ' + sd(b.tp)), 'btn btn-sm btn-primary'));
    body.append(q);
  }
  body.append(phaseBox(b, P.row, may, row => set({ row })));
  if (may && b.live && t) { const w = inTheWay(t); if (w) body.append(w); }
  if (vine) { const h = el('div', 'hint', cultivarLines(b).map(l => `${l.cultivar} ${rowsSay(b, l)}, ${sd(l.on)}`).join(' · ') + '. '), a = el('a', null, 'Change on Farm log'); a.href = '#/grow/log'; h.append(a); body.append(cap('Cultivars'), h); }
  if (b.customer) body.append(cap('For'), el('div', null, b.customer));
  const foot = [];
  if (may && !vine) {
    const stuck = b.ordered ? 'Its seedlings are ordered: change it with the nursery first.' : '';
    if (stuck) body.append(cap('Transplanting date'), el('div', null, sd(b.tp)), el('div', 'tp-warn', stuck));
    else {
      const crops = cropChips(t, b.crop_id, id => {
        if (id === b.crop_id) return;
        if (open) return setCrop(t, b.id, id, 'Changed to ' + cropName(id));
        act(async () => { await rpc('change_batch_crop', { p_plan: b.id, p_crop: id }); return () => rpc('change_batch_crop', { p_plan: b.id, p_crop: b.crop_id }); }, 'Changed to ' + cropName(id));
      });
      tagCmd(crops, 'change_batch_crop'); body.append(cap('Crop'), crops);
      const line = el('div', 'tp-edit-line'), less = btn('− 1 week', () => move(b.tp - 7)), more = btn('＋ 1 week', () => move(b.tp + 7));
      less.disabled = !open && b.tp - 7 < S.today; more.disabled = open && b.tp + 7 > S.today;
      line.append(less, dateField(b.tp, open ? S.today - 800 : S.today, open ? S.today : null, 'Transplanting date', move, 'bday'), more);
      const hit = !open && clashOf(b);
      tagCmd(line, 'move_batch');
      body.append(cap('Transplanting date'), line, el('div', 'tp-warn', hit ? `Overlaps ${cropName(hit.crop_id)} from ${sd(hit.tp)} on this table.` : ''));
    }
    if (b.draft) foot.push(tagCmd(once('Approve', () => act(async () => { const r = await rpc('validate_crop_plan', { p_ids: [b.id] }); if (r?.conflicts?.length) throw new Error('Another crop is planned there on those days: move one of them first.'); }, 'Approved'), 'btn btn-sm btn-primary'), 'validate_crop_plan'));
    if (open) foot.push(btn('Table is empty now', () => { S.panel = null; setCrop(t, b.id, 'none', `${c.name} is off ${t.label}`); }));
    else {
      const rm = btn('Remove', async () => {
        if (!b.draft && !await confirmDrawer('Remove this planting?', `${c.name} on ${t.label}, ${sd(b.tp)}. Its tasks are removed too.`, 'Remove', true)) return;
        S.panel = null; act(async () => { await rpc('cancel_crop_plan', { p_ids: [b.id] }); }, 'Removed');
      });
      foot.push(tagCmd(rm, 'cancel_crop_plan'));
    }
  }
  if (b.stale && S.data.may_plan) {
    body.append(el('div', 'hint', 'Its day has passed and nobody said it was planted. Another plan came after it.'));
    foot.push(tagCmd(once('Remove', () => { S.panel = null; act(async () => { await rpc('cancel_crop_plan', { p_ids: [b.id] }); }, 'Removed'); }), 'cancel_crop_plan'));
  }
  // a picking is written on the batch of this table (owner, 28 Dec 2026: the harvest is entered from the planner); the board shows no kg
  if (b.live && t) foot.unshift(btn('Harvest', () => openHarvest(S.farm, { plan: { id: b.id, crop_id: b.crop_id, position_id: t.id, bay: t.bay, place: [c.name, placeOf(t)].join(' · ') } }), 'btn btn-sm btn-primary'));
  if (!b.draft && !b.past && !b.stale) foot.push(btn('Print label', async () => { await printLabels([b.id]); }));
  const when = b.past ? 'finished ' + sd(b.he) : b.live ? 'day ' + (S.today - b.tp) : b.check || b.stale ? 'planned for ' + sd(b.tp) : b.tp === S.today ? 'transplanting today' : `transplanting in ${b.tp - S.today} days`;
  return { title: c.name, sub: [t ? placeOf(t) : '', plants ? fmtNum(plants, 0) + ' plants' : '', when, b.draft ? 'draft' : '', b.lot || ''].filter(Boolean).join(' · '), body, foot };
}

// ── a new plan ───────────────────────────────────────────────────────────────
function planPanel(P) {
  const sec = S.sections.find(s => s.id === P.sec) || S.sections[0], body = el('div'), g = ghosts(), secs = el('div', 'tp-tabs'), tabs = el('div', 'tp-tabs');
  for (const s of S.sections.filter(x => x.tables.some(real))) {
    const b = btn(s.name, () => { const ok = s.tables.filter(real), f = fits(ok[0]); set({ sec: s.id, tables: ok.length > 12 ? [ok[0].id] : ok.map(t => t.id), crop: f.some(c => c.id === P.crop) ? P.crop : f.length === 1 ? f[0].id : null }); }, 'tp-tab');
    b.setAttribute('aria-pressed', String(s === sec)); secs.append(b);
  }
  for (const t of sec.tables.filter(real)) {
    const on = P.tables.includes(t.id), f = freeFrom(t, S.today, 1), b = btn('', () => set({ tables: on ? P.tables.filter(x => x !== t.id) : [...P.tables, t.id] }), 'tp-tab is-table');
    b.append(el('b', null, t.label), el('span', null, t.state === 'unknown' ? 'not known' : f <= S.today ? 'free now' : 'free ' + sd(f))); b.setAttribute('aria-pressed', String(on)); tabs.append(b);
  }
  body.append(cap('Where'), secs, tabs, cap('Crop'), cropChips(sec.tables.find(real), P.crop, id => set({ crop: id })), cap('Transplanting date'));
  const line = el('div', 'tp-edit-line'), less = btn('−', () => set({ rounds: Math.max(1, P.rounds - 1) })), more = btn('＋', () => set({ rounds: Math.min(6, P.rounds + 1) }));
  less.setAttribute('aria-label', 'Fewer rounds'); more.setAttribute('aria-label', 'More rounds');
  line.append(dateField(P.day, S.today, S.today + 700, 'Transplanting date', n => set({ day: n }), 'pday'), el('span', 'hint', 'Rounds'), less, el('b', null, String(P.rounds)), more); body.append(line);
  const c = S.crops.get(P.crop), first = g.length ? Math.min(...g.map(x => x.tp)) : 0, n = P.tables.reduce((a, id) => a + (S.tables.get(id)?.capacity || 0), 0);
  const inway = g.some(x => x.t.list.some(b => b.draft && b.tp <= x.he + x.cleanup && b.he + (b.cleanup || 0) >= x.tp)), late = P.rounds === 1 ? g.filter(x => x.tp > P.day) : [];
  body.append(el('p', 'tp-say', !P.tables.length ? 'Choose at least one table.' : !c ? 'Choose a crop. Only crops that fit this system are listed.'
    : `${n ? fmtNum(n, 0) + ' plants a round. ' : ''}First planting ${sd(first)}, harvest from ${sd(first + (c.grow_days || 30))}.${inway ? ' Drafts in the way are replaced.' : ''}${late.length ? ` Another crop stands or is planned there, so ${late.map(x => `${x.t.label} starts ${sd(x.tp)}`).join(', ')}.` : ''}`));
  const add = tagCmd(once('Add to the plan', () => {
    const typed = body.querySelector('[data-k="pday"]');
    if (typed?.value && typed.checkValidity()) P.day = dn(typed.value);        // typed a moment ago, not drawn yet
    const g = ghosts(); S.panel = null;
    act(async () => {
      // a round begins when the one before it, as the farm counted it for its own season, is over
      let done = 0; const over = new Map();
      try {
        for (const x of g) {
          const day = freeFrom(x.t, Math.max(x.tp, over.get(x.t.id) ?? 0), x.he - x.tp + x.cleanup + 1);
          const r = await rpc('plan_position', { p_position: x.t.id, p_crop: x.crop_id, p_transplant: ds(day) }), made = Array.isArray(r) ? r[0] : r; done++;
          over.set(x.t.id, (made?.harvest_end ? dn(made.harvest_end) : day + x.he - x.tp) + x.cleanup + 1);
        }
      }
      catch (e) { throw new Error(done ? `${done} of ${g.length} added. ${e.message}` : e.message); }
    }, g.length === 1 ? 'Added as a draft, to approve' : `${g.length} added as drafts, to approve`);
  }, 'btn btn-sm btn-primary'), 'plan_position');
  add.disabled = !g.length;
  return { title: 'Plan a crop', sub: 'The line shows on the board while you choose', body, foot: [add] };
}

// ── the drafts ───────────────────────────────────────────────────────────────
function draftsPanel() {
  const body = el('div'), by = new Map(), list = counts().drafts.sort((a, b) => a.tp - b.tp);
  for (const b of list) { const t = S.tables.get(b.position_id); if (!t) continue; const k = [b.crop_id, b.tp, t.sec.bay ?? t.sec.id].join(); by.set(k, [...(by.get(k) || []), b]); }
  for (const g of by.values()) {
    const ids = g.map(b => b.id), row = el('div', 'tp-draft'), txt = el('span', 'tp-draft-t'), name = cropName(g[0].crop_id);
    txt.append(el('b', null, name), el('span', 'hint', g.map(b => S.tables.get(b.position_id).label).join(', ') + ' · ' + sd(g[0].tp)));
    const yes = once('Approve', () => act(async () => { const r = await rpc('validate_crop_plan', { p_ids: ids }); if (r?.conflicts?.length) throw new Error(`${ids.length - r.conflicts.length} approved. On ${r.conflicts.length} another crop stands or is planned on those days: move one of them first.`); }, 'Approved'), 'btn btn-sm btn-primary');
    row.append(glyph(typeOf(S.crops.get(g[0].crop_id))), txt, yes, once('Remove', () => act(async () => { await rpc('cancel_crop_plan', { p_ids: ids }); }, 'Removed'))); body.append(row);
  }
  if (!list.length) body.append(el('div', 'hint', 'Nothing left here.'));
  return { title: 'Drafts to approve', sub: 'Plantings up to ' + sd(view().to - 1), body, foot: [] };
}

export function drawPanel() {
  const P = S.panel;
  if (!P || (!S.data.may_plan && P.k !== 'batch')) return null;
  const p = P.k === 'edit' ? editPanel(P) : P.k === 'plan' ? planPanel(P) : P.k === 'drafts' ? draftsPanel() : batchPanel(P);
  if (!p) { S.panel = null; return null; }
  const box = el('aside', 'tp-panel' + (p.wide ? ' is-wide' : '')), head = el('header'), titles = el('div'), x = btn('✕', closePanel, 'btn btn-sm btn-ghost');
  box.setAttribute('role', 'region'); box.setAttribute('aria-label', p.title); x.setAttribute('aria-label', 'Close');
  titles.append(el('h2', null, p.title), el('div', 'hint', p.sub)); head.append(titles, x);
  p.body.className = 'tp-panel-body'; box.append(head, p.body);
  if (p.foot.length) { const f = el('footer'); f.append(...p.foot); box.append(f); }
  return box;
}
