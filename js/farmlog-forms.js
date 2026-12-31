// ═══════════════════════════════════════════════════════════════════════════
// The forms of the farm log: a picking, a day of pickings, a drain reading, a spray, a planting, a seedling line.
// Used by Grow › Farm log (farmlog.js) and by a bay's page (bay.js), which opens them filled in for its bay.
//
//   openHarvest(farm, { row, zone_id, plan, after })     openDrain(…)     openSpray(…)
//   openHarvestDay(farm, { day, after })           openPlanting(farm, { row, after })     openSeedling(farm, { row, after })
//
// row: a record of farm_log or bay_page — the form corrects it, or removes it; none: a new record. after() once saved.
// A new record carries a reference of its own for the life of its form (client_ref): pressed twice, or sent again after a
// lost signal, it is one record. Numbers are typed with a comma or a point.
// ═══════════════════════════════════════════════════════════════════════════
import { rpc, getSession } from './api.js';
import { el, field, input, selectBox, drawer, confirmDrawer, toast, busy, loading, fmtNum, shortDate, farmToday } from './ui.js';
import { bayShort, forgetDrains, rowName } from './bay-link.js';
import { placeBlock } from './farmlog-paste.js';

// ── what stands where, the products, the last spray (log_board), kept five minutes and until something is saved here ──
const boards = new Map();
const boardKey = farm => `${getSession()?.user?.id || ''}|${farm.id}`;
export function boardOf(farm) {
  const k = boards.get(boardKey(farm));
  if (k && Date.now() - k.at < 300000) return k.p;
  const p = rpc('log_board', { p_farm: farm.id });
  boards.set(boardKey(farm), { at: Date.now(), p });
  p.catch(() => boards.delete(boardKey(farm)));
  return p;
}
const forget = () => { boards.clear(); forgetDrains(); };
export const forgetBoards = forget;      // the planner writes here too, from the sheets

// ── numbers ──
// "1 234,5" and "1,234.5" → 1234.5, "1,5" → 1.5, "" → null, a word → NaN. "1,234" is a thousand to one person and 1.234 to
// another: a thousand where only whole numbers go (pieces, plants), refused elsewhere. A whole number has no decimal mark.
const GROUPS = /^-?[1-9]\d{0,2}(,\d{3})+$/;
const bare = s => String(s ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(/(\d)kg$/i, '$1');
export function numOf(s, whole = false) {
  let t = bare(s);
  if (!t || t === '-' || t === '—') return null;
  if (GROUPS.test(t)) return whole ? Number(t.replace(/,/g, '')) : NaN;
  if (whole) return /^-?\d+$/.test(t) ? Number(t) : NaN;
  if (/^-?\d{1,3}(,\d{3})+\.\d*$/.test(t)) t = t.replace(/,/g, '');
  else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else t = t.replace(',', '.');
  return /^-?\d*\.?\d+$|^-?\d+\.$/.test(t) ? Number(t) : NaN;
}
// what is wrong with it, in words; null when it can be used
export function numFault(s, whole = false) {
  const n = numOf(s, whole), t = String(s ?? '').trim();
  if (n === null || n >= 0) return null;
  return n < 0 ? 'less than nothing' : GROUPS.test(bare(s)) ? `“${t}” can be read two ways, write 1234 or 1,2` : whole ? `“${t}” is not a whole number` : `“${t}” is not a number`;
}
const show = v => (v == null ? '' : String(v));
function numIn(value, label, whole = false) {
  const i = input({ type: 'text', value: show(value), autocomplete: 'off' });
  i.className = 'input fl-num'; i.inputMode = whole ? 'numeric' : 'decimal';
  if (whole) i.dataset.whole = '';
  if (label) i.setAttribute('aria-label', label);
  i.addEventListener('input', () => mark(i));
  return i;
}
const whole = i => 'whole' in i.dataset;
const mark = i => { const f = numFault(i.value, whole(i)); i.classList.toggle('is-bad', !!f); i.title = f || ''; return !f; };
const read = i => numOf(i.value, whole(i));
// the first field that cannot be read stops the save, by its name
const readable = list => { const i = list.find(x => numFault(x.value, whole(x))); if (i) { mark(i); stop(`${i.getAttribute('aria-label') || 'A figure'}: ${numFault(i.value, whole(i))}.`); } };
const r3 = v => Math.round(v * 1000) / 1000;

// ── the parts every form has ──
const ref = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`);
const today = () => farmToday();
function dayIn(value, label = 'Day', future = false) {
  const i = input({ type: 'date', value: value || '', max: future ? undefined : today() });
  i.setAttribute('aria-label', label);
  return i;
}
function choice(options, value, label) {
  const box = el('div', 'seg fl-seg'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', label);
  let now = value;
  const paint = () => [...box.children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === now)));
  options.forEach(([v, text]) => {
    const b = el('button', 'seg-btn', text); b.type = 'button'; b.dataset.v = v;
    b.onclick = () => { now = v; paint(); box.onpick?.(v); };
    box.append(b);
  });
  paint();
  Object.defineProperty(box, 'value', { get: () => now });
  return box;
}
const WEIGHT = [['weighed', 'On the scale'], ['average', 'From an average']];

// the drawer, its board read, then the form drawn by build(d, board); a wide one for the tables
// typed and not saved: a tap outside, Escape, ✕ and Cancel ask first
const leave = () => confirmDrawer('Leave without saving?', 'What was typed and not saved is lost.', 'Leave', true);
const typedIn = box => [...box.querySelectorAll('input, select, textarea, [aria-pressed]')].map(i => (i.hasAttribute('aria-pressed') ? (i.getAttribute('aria-pressed') === 'true' ? i.textContent : '') : i.value.trim())).filter(Boolean).join('|');
async function form(farm, title, sub, build, opts = {}) {
  let d = null, start = null;
  const guard = opts.guard || (() => !d.working && (start === null || typedIn(d.body) === start || leave()));
  d = drawer(title, sub || undefined, { ...opts, guard });
  d.leave = async () => { if (await guard()) d.close(); };
  d.box.classList.add('fl-form'); if (opts.wide) d.box.classList.add('fl-wide');
  d.body.append(loading('Opening…'));
  let board;
  try { board = await boardOf(farm); }
  catch (e) { d.body.replaceChildren(el('div', 'note bad', e.message)); return d; }
  d.body.textContent = '';
  build(d, board || {});
  start = typedIn(d.body);
  if (matchMedia('(pointer: fine)').matches) d.body.querySelector('[data-first]')?.focus();
  return d;
}
// Save (and Remove on a record already there): the button turns while it works, a refusal is said on the form
function foot(d, { save, label = 'Save', done, remove, after }) {
  const err = el('div', 'note bad'); err.hidden = true; err.setAttribute('role', 'alert');
  d.body.append(err);
  const say = m => { err.textContent = m || ''; err.hidden = !m; if (m) err.scrollIntoView({ block: 'nearest' }); };
  const run = async (btn, word, fn, said) => {
    say('');
    if (d.working) return;
    d.working = true; busy(btn, true, word);
    try { const r = await fn(); forget(); d.close(); toast(said(r), 'ok'); await after?.(r); }
    catch (e) { busy(btn, false); say(e.message); }
    finally { d.working = false; }
  };
  if (remove) {
    const b = el('button', 'btn btn-danger', 'Remove'); b.type = 'button';
    b.onclick = async () => { if (await confirmDrawer(remove.title, remove.text, 'Remove', true)) run(b, 'Removing…', remove.run, () => 'Removed'); };
    d.footer.append(b, el('div', 'spacer'));
  }
  const cancel = el('button', 'btn', 'Cancel'); cancel.type = 'button'; cancel.onclick = d.leave;
  const go = el('button', 'btn btn-primary', label); go.type = 'button';
  go.onclick = () => run(go, 'Saving…', save, r => (typeof done === 'function' ? done(r) : done || 'Saved'));
  d.footer.append(cancel, go);
  return { say };
}
const stop = m => { throw new Error(m); };
const zoneOf = (board, id) => (board.zones || []).find(z => z.id === id) || null;
const zonePick = (zones, value, none = false) => selectBox([...(none ? [['', 'No bay']] : []), ...zones.map(z => [z.id, bayShort(z.name) || z.code])], value ?? undefined);
function holdNotes(zone, cropId) {
  return (zone?.holds || []).filter(h => !cropId || h.crop_id === cropId).map(h => el('div', 'note warn',
    h.unknown || !h.until ? `${h.product} on ${shortDate(h.done_on)}: read the label before picking ${h.crop}.` : `Do not pick ${h.crop} before ${shortDate(h.until)}: ${h.product}.`));
}

// a record sent again (again: true) already has a row: what is on the form now is written onto it
async function sendHarvest(p) { const r = await rpc('log_harvest', { p }); return r?.again ? rpc('log_harvest', { p: { ...p, id: r.id } }) : r; }
async function sendDrain(p) { const r = await rpc('log_drain', { p }); return r?.again ? rpc('log_drain', { p: { ...p, id: r.id } }) : r; }
async function sendSpray(p) { const r = await rpc('log_treatment', { p }); return r?.again ? rpc('log_treatment', { p: { ...p, id: r.id } }) : r; }
const takeAway = (kind, id) => rpc('log_remove', { p_kind: kind, p_id: id });

// kg of a line: the scale's, or pieces × the usual weight of a piece
const fromAverage = (mode, pcs, avg) => (mode === 'average' && pcs > 0 && avg > 0 ? r3(pcs * avg / 1000) : null);

// ═══ a picking ═════════════════════════════════════════════════════════════
// plan: the batch a table of the crop planner was clicked on ({ id, crop_id, position_id, bay, place }): its bay and crop are set,
// and the picking goes on that batch whatever the day (log_harvest moves it to what stood there if it was picked before planting)
export function openHarvest(farm, { row = null, zone_id = null, plan = null, after } = {}) {
  return form(farm, row ? 'Correct a picking' : 'Harvest', row ? [row.crop, bayShort(row.zone_name) || row.zone, row.source_ref].filter(Boolean).join(' · ') : plan?.place || '', (d, board) => {
    const mine = ref();
    const zones = board.zones || [];
    const planZone = plan && !row ? (zones.find(z => (z.positions || []).some(x => x.id === plan.position_id))
      || zones.find(z => (z.crops || []).some(c => c.plan_id === plan.id))
      || zones.find(z => plan.bay != null && Number(String(z.name || '').match(/\d+/)?.[0]) === Number(plan.bay) && (z.crops || []).some(c => c.crop_id === plan.crop_id)))?.id || null : null;
    const start = row ? row.zone_id || '' : planZone || zone_id || (zones.find(z => (z.crops || []).length) || zones[0])?.id || '';
    const day = dayIn(row?.day || board.today || today());
    const bay = zonePick(zones, start, !start || (!!row && !row.crop_plan_id));
    const crop = el('select');
    const mode = choice(WEIGHT, row ? row.weight_source || null : 'weighed', 'How the weight was found');     // never said: neither is lit, and null goes back
    const waste = numIn(row?.waste_kg, 'Rejects, kg');
    const notes = el('div', 'fl-notes'), lines = el('div', 'fl-lines'), sum = el('div', 'hint fl-sum');

    // the crops of the bay first, then every other
    const standing = () => (zoneOf(board, bay.value)?.crops || []);
    const asWas = () => row && (bay.value || '') === (row.zone_id || '') && crop.value === row.crop_id;
    const fillCrops = keep => {
      crop.textContent = '';
      const here = standing(), group = (label, list) => { if (!list.length) return; const g = el('optgroup'); g.label = label; list.forEach(([v, t]) => g.append(new Option(t, v))); crop.append(g); };
      const inHere = here.map(c => [c.crop_id, c.crop]);
      if (row && !inHere.some(([v]) => v === row.crop_id)) inHere.unshift([row.crop_id, row.crop]);
      group('Standing here', inHere);
      group('Other crops', (board.crops || []).filter(c => !inHere.some(([v]) => v === c.id)).map(c => [c.id, c.name]));
      // another bay: its own crop, not the last bay's, unless that stands here too
      if (keep && (inHere.some(([v]) => v === keep) || !inHere.length) && [...crop.options].some(o => o.value === keep)) crop.value = keep;
    };
    // one line a cultivar; one without a name when the bay's cultivars are not known
    let rows = [], drawn = null;                 // drawn: the crop the lines are of
    const addLine = (name, v = {}, avg = null, free = false) => {
      v = v || {};
      const kg = numIn(v.kg, `${name || 'Total'}, kg`), pcs = numIn(v.pieces, `${name || 'Total'}, pieces`, true);
      const who = free ? input({ type: 'text', placeholder: 'Cultivar', maxLength: 60 }) : el('span', null, name || 'Total');
      if (free) { who.className = 'input'; who.setAttribute('aria-label', 'Cultivar'); who.value = v.cultivar || ''; }
      const l = { name: () => (free ? who.value.trim() : name), kg, pcs, avg, free, rejects: v.reject_pieces ?? null, length: v.length_cm ?? null };
      rows.push(l);
      [kg, pcs].forEach(i => i.addEventListener('input', total));
      const tr = el('tr'); [who, kg, pcs].forEach(n => { const td = el('td'); td.append(n); tr.append(td); });
      lines.querySelector('tbody').append(tr);
      return l;
    };
    const drawLines = () => {
      const t = el('table', 'fl-table no-cards');
      t.innerHTML = '<thead><tr><th>Cultivar</th><th>kg</th><th>Pieces</th></tr></thead><tbody></tbody>';
      const more = el('button', 'btn btn-sm btn-ghost', '＋ Another cultivar'); more.type = 'button';
      more.onclick = () => { addLine('', {}, null, true); lines.querySelector('tbody tr:last-child input')?.focus(); };
      lines.replaceChildren(t, more);
      // what was typed stays with its cultivar when the bay or the crop changes; a cultivar that does not stand there goes, and is said
      const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
      const kept = rows.filter(l => l.kg.value.trim() || l.pcs.value.trim() || l.rejects != null).map(l => ({ cultivar: l.name(), kg: l.kg.value, pieces: l.pcs.value, reject_pieces: l.rejects, length_cm: l.length, free: l.free }));
      rows = [];
      const known = standing().find(c => c.crop_id === crop.value)?.cultivars || [];
      const had = asWas() ? row.lines || [] : [], one = asWas() && !had.length ? { kg: row.kg, pieces: row.pieces } : null;
      const of = name => kept.find(k => same(k.cultivar, name)) || had.find(l => same(l.cultivar, name));
      known.forEach(c => addLine(c.name, of(c.name), c.avg_g));
      had.filter(l => !known.some(c => same(c.name, l.cultivar))).forEach(l => addLine(l.cultivar, of(l.cultivar)));
      const on = k => rows.some(l => same(l.name(), k.cultivar));
      kept.filter(k => k.cultivar && !on(k) && (k.free || (!known.length && drawn === crop.value))).forEach(k => addLine(k.cultivar, k, null, k.free));
      const total1 = kept.find(k => !k.cultivar);
      if (!rows.length || one || (total1 && !known.length)) addLine('', total1 || one || {});
      drawn = crop.value;
      const gone = kept.filter(k => !on(k) && (k.cultivar || rows.every(l => l.name())));
      notes.replaceChildren(...(row ? [] : holdNotes(zoneOf(board, bay.value), crop.value)),
        ...(gone.length ? [el('div', 'note warn', `Not standing there, taken out: ${gone.map(k => `${k.cultivar || 'the total'} ${k.kg ? `${k.kg} kg` : k.pieces ? `${k.pieces} pieces` : 'rejects'}`).join(', ')}.`)] : []));
      total();
    };
    const kgOf = l => read(l.kg) ?? fromAverage(mode.value, read(l.pcs), l.avg);
    const total = () => {
      let t = 0;
      rows.forEach(l => { const a = fromAverage(mode.value, read(l.pcs), l.avg); l.kg.placeholder = a == null ? '' : fmtNum(a, 1); t += Number(kgOf(l)) || 0; });
      sum.textContent = t ? `Total ${fmtNum(t, 1)} kg` : '';
    };
    bay.onchange = () => { fillCrops(crop.value); drawLines(); };
    crop.onchange = drawLines;
    mode.onpick = total;
    const top = el('div', 'grid3'); top.append(field('Day', day), field('Bay', bay), field('Crop', crop));
    d.body.append(top, notes, lines, sum, field('Rejects, kg', waste), mode);
    fillCrops(row?.crop_id || plan?.crop_id || null); drawLines();

    foot(d, {
      after, label: row ? 'Save' : 'Record', done: r => `${fmtNum(r?.kg, 1)} kg ${row ? 'saved' : 'recorded'}`,
      save: () => {
        readable([...rows.flatMap(l => [l.kg, l.pcs]), waste]);
        const used = rows.filter(l => read(l.kg) != null || read(l.pcs) != null || l.rejects != null);
        const short = used.find(l => kgOf(l) == null && read(l.pcs) != null);
        if (short) stop(`${short.name() || crop.selectedOptions[0]?.text}: the kg are missing.`);
        const named = used.filter(l => l.name()), bare = used.filter(l => !l.name());
        if (bare.length && named.some(l => kgOf(l) > 0)) stop('Put the weight on the cultivars, each with its name, or on one line only.');
        const p = { farm_id: farm.id, day: day.value, weight_source: mode.value, waste_kg: read(waste),
          lines: named.map(l => ({ cultivar: l.name(), kg: kgOf(l) || 0, pieces: read(l.pcs), reject_pieces: l.rejects, length_cm: l.length })) };
        if (!named.length && bare.length) { p.kg = kgOf(bare[0]); p.pieces = read(bare[0].pcs); }
        if (!(used.some(l => kgOf(l) > 0) || read(waste) > 0)) stop('A picking needs a weight.');
        if (row) p.id = row.id; else p.client_ref = mine;
        const batch = standing().find(c => c.crop_id === crop.value);
        if (asWas() && row.crop_plan_id) p.crop_plan_id = row.crop_plan_id;
        else if (plan && crop.value === plan.crop_id && (bay.value || null) === planZone) p.crop_plan_id = plan.id;    // the table it was opened from
        else if (batch?.plan_id && !row && day.value === (board.today || today())) p.crop_plan_id = batch.plan_id;    // what stands is known for today only
        else { p.zone_id = bay.value || null; p.crop_id = crop.value; }
        return sendHarvest(p);
      },
      remove: row && { title: 'Remove this picking?', text: `${row.crop}, ${fmtNum(row.kg, 1)} kg on ${shortDate(row.day)}, leaves every total.`, run: () => takeAway('harvest', row.id) },
    });
  });
}

// ═══ a day of pickings: every cultivar standing, a block pasted from a spreadsheet ════════════════
export function openHarvestDay(farm, { after } = {}) {
  let rows = [], saved = 0, busyNow = false;
  const typed = () => rows.some(r => !r.done && r.ins.some(i => i.value.trim()));
  return form(farm, 'Add a day', 'Type, or paste the columns from a spreadsheet', (d, board) => {
    const day = dayIn(board.today || today());
    const mode = choice(WEIGHT, 'weighed', 'How the weight was found');
    const top = el('div', 'fl-daytop'); top.append(field('Day', day), mode);
    const said = el('div', 'hint fl-said'); said.setAttribute('role', 'status');
    const t = el('table', 'fl-table fl-daygrid no-cards');
    t.innerHTML = '<thead><tr><th>Bay</th><th>kg</th><th>Pieces</th><th>Rejects kg</th></tr></thead>';
    const groups = [];
    (board.zones || []).forEach(z => (z.crops || []).forEach(c => {
      const g = { z, c, ref: ref(), rows: [], tb: el('tbody') };
      g.word = el('span', 'fl-state'); g.was = el('span', 'fl-state warn');
      // several cultivars: the bay and the crop on a line over them; one: all in its own line
      const cvs = (c.cultivars || []).length ? c.cultivars : [{ name: '' }], lone = cvs.length === 1;
      const who = [el('b', null, bayShort(z.name) || z.code), el('span', null, c.crop)];
      if (!lone) { const h = el('tr', 'fl-group'), th = el('th'); th.colSpan = 4; th.append(...who, g.was, g.word); h.append(th); g.tb.append(h); }
      holdNotes(z, c.crop_id).forEach(n => { const tr = el('tr'), td = el('td'); td.colSpan = 4; td.append(n); tr.append(td); g.tb.append(tr); });
      cvs.forEach(cv => {
        const label = `${bayShort(z.name)} ${cv.name || c.crop}`;
        const r = { g, cv, ins: [numIn(null, `${label}, kg`), numIn(null, `${label}, pieces`, true), numIn(null, `${label}, rejects kg`)] };
        const tr = el('tr'), td0 = el('td', lone ? 'fl-lone' : null, lone ? null : cv.name); tr.append(td0);
        if (lone) td0.append(...who, ...(cv.name ? [el('span', 'hint', cv.name)] : []), g.was, g.word);
        r.ins.forEach((i, k) => {
          i.dataset.col = k;
          i.addEventListener('paste', e => paste(e, r, k));
          i.addEventListener('input', () => hintKg(r));
          i.addEventListener('keydown', e => move(e, r, k));
          const td = el('td'); td.append(i); tr.append(td);
        });
        g.rows.push(r); rows.push(r); g.tb.append(tr);
      });
      groups.push(g); t.append(g.tb);
    }));
    if (!rows.length) { d.body.append(el('p', null, 'Nothing is standing in the bays. Add a planting first, or record one picking with Add.')); return; }
    const kgOf = r => read(r.ins[0]) ?? fromAverage(mode.value, read(r.ins[1]), r.cv.avg_g);
    const hintKg = r => { const a = fromAverage(mode.value, read(r.ins[1]), r.cv.avg_g); r.ins[0].placeholder = a == null ? '' : fmtNum(a, 1); total(); };
    const totalBox = el('div', 'fl-sum');
    const total = () => { const k = rows.reduce((a, r) => a + (Number(kgOf(r)) || 0), 0); totalBox.textContent = k ? `Total ${fmtNum(k, 1)} kg` : ''; };
    mode.onpick = () => rows.forEach(hintKg);
    // Enter and the arrows go down and up a column, as in a spreadsheet
    const move = (e, r, k) => {
      const step = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      e.preventDefault();
      const to = rows[rows.indexOf(r) + step]; if (to) { to.ins[k].focus(); to.ins[k].select(); }
    };
    // a pasted block: with names in it each line finds its own row; numbers alone fill down from the cell (farmlog-paste.js)
    const paste = (e, r, k) => {
      const text = e.clipboardData?.getData('text') || '';
      if (!/[\t\n]/.test(text.trim())) return;
      e.preventDefault();
      const { puts, missed, left } = placeBlock(text, rows.map(x => ({ cultivar: x.cv.name, crop: x.g.c.crop, code: x.g.z.code, bay: bayShort(x.g.z.name), alone: x.g.rows.length === 1, done: !!x.g.done })), rows.indexOf(r), k);
      let bad = 0;
      puts.forEach(p => { const i = rows[p.row].ins[p.col]; i.value = p.value; if (!mark(i)) bad++; });
      new Set(puts.map(p => p.row)).forEach(x => hintKg(rows[x]));
      said.textContent = [`${puts.length} cell${puts.length === 1 ? '' : 's'} filled.`, missed.length ? `Not placed: ${missed.slice(0, 6).join(', ')}${missed.length > 6 ? '…' : ''}.` : '',
        bad ? `${bad} in red cannot be read: write 1234 or 1,2.` : '', left ? `${left} figure${left === 1 ? '' : 's'} left out: no column here for ${left === 1 ? 'it' : 'them'}.` : ''].filter(Boolean).join(' ');
      said.classList.toggle('is-bad', !!(missed.length || bad || left));
    };
    // what the day already holds: said over the grid and on its bay, so nobody types a day twice
    const there = el('div', 'note warn fl-there'); there.hidden = true;
    const already = async () => {
      const v = day.value; there.hidden = true; groups.forEach(g => { g.was.textContent = ''; });
      if (!v) return;
      let list;
      try { list = (await rpc('farm_log', { p_farm: farm.id, p_from: v, p_to: v }))?.harvest || []; }
      catch { list = null; }
      if (day.value !== v || !d.box.isConnected) return;
      if (list && !list.length) return;
      there.textContent = !list ? 'What is already recorded on this day could not be read.'
        : `${shortDate(v)} already has ${list.length} picking${list.length === 1 ? '' : 's'}: ${list.map(h => `${[bayShort(h.zone_name) || h.zone, h.crop].filter(Boolean).join(' ')} ${fmtNum(h.kg, 1)} kg`).join(', ')}. What you save is added to them.`;
      there.hidden = false;
      groups.forEach(g => { const k = (list || []).filter(h => h.zone_id === g.z.id && h.crop_id === g.c.crop_id); if (k.length) g.was.textContent = `${fmtNum(k.reduce((a, h) => a + (Number(h.kg) || 0), 0), 1)} kg already there`; });
    };
    day.addEventListener('change', already); already();
    d.body.append(top, there, said, t, totalBox);
    rows[0].ins[0].dataset.first = '';

    const cancel = el('button', 'btn', 'Close'); cancel.type = 'button';
    cancel.onclick = d.leave;
    const go = el('button', 'btn btn-primary', 'Save'); go.type = 'button';
    go.onclick = async () => {
      const todo = groups.filter(g => !g.done && g.rows.some(r => r.ins.some(i => i.value.trim())));
      if (!todo.length) { said.textContent = 'Nothing typed yet.'; return; }
      busyNow = true; busy(go, true, 'Saving…');
      let bad = 0;
      for (const g of todo) {
        g.word.className = 'fl-state'; g.word.textContent = '';
        try {
          readable(g.rows.flatMap(r => r.ins));
          const used = g.rows.filter(r => r.ins.some(i => i.value.trim()));
          const short = used.find(r => kgOf(r) == null && read(r.ins[1]) != null);
          if (short) stop(`${short.cv.name || g.c.crop}: the kg are missing`);
          const rejects = used.reduce((a, r) => a + (read(r.ins[2]) || 0), 0);
          // the record holds the rejects of the whole picking, not of a cultivar
          const p = { farm_id: farm.id, client_ref: g.ref, day: day.value, weight_source: mode.value, waste_kg: rejects ? r3(rejects) : null };
          if (g.c.plan_id && day.value === (board.today || today())) p.crop_plan_id = g.c.plan_id; else { p.zone_id = g.z.id; p.crop_id = g.c.crop_id; }
          const named = used.filter(r => r.cv.name && kgOf(r) > 0);
          p.lines = named.map(r => ({ cultivar: r.cv.name, kg: kgOf(r), pieces: read(r.ins[1]) }));
          if (!named.length) { const b = used.find(r => !r.cv.name); p.kg = b ? kgOf(b) : null; p.pieces = b ? read(b.ins[1]) : null; }
          const r = await sendHarvest(p);
          g.done = true; saved++;
          g.rows.forEach(x => { x.done = true; x.ins.forEach(i => { i.disabled = true; }); });
          g.word.className = 'fl-state ok'; g.word.textContent = `✓ ${fmtNum(r?.kg, 1)} kg saved`;
          const f = (r?.flags || []).map(x => x.text).join(' · ');
          if (f) { g.word.className = 'fl-state warn'; g.word.textContent += ` · ${f}`; }
        } catch (e) { bad++; g.word.className = 'fl-state bad'; g.word.textContent = `Not saved: ${e.message}`; }
      }
      busyNow = false; busy(go, false);
      if (todo.length > bad) forget();
      if (!bad) { d.close(); toast(`${todo.length} picking${todo.length === 1 ? '' : 's'} saved`, 'ok'); return; }
      said.textContent = `${todo.length - bad} saved, ${bad} not saved: see the bays in red.`; said.classList.add('is-bad');
      go.textContent = `Save the ${bad} left`; go.dataset.label = go.textContent;
      groups.find(g => g.word.classList.contains('bad'))?.tb.scrollIntoView({ block: 'nearest' });
    };
    d.footer.append(cancel, go);
  }, { wide: true, onClose: () => { if (saved) after?.(); },
       guard: () => !busyNow && (!typed() || leave()) });
}

// ═══ a drain reading ═══════════════════════════════════════════════════════
export function openDrain(farm, { row = null, zone_id = null, after } = {}) {
  return form(farm, row ? 'Correct a drain reading' : 'Drain', row ? `${bayShort(row.zone_name)} · ${shortDate(row.day)}` : '', (d, board) => {
    const mine = ref();
    const all = board.zones || [], zones = all.filter(z => z.drain || z.id === (row?.zone_id || zone_id));
    const bay = zonePick(zones.length ? zones : all, row?.zone_id || zone_id || undefined);
    const day = dayIn(row?.day || board.today || today());
    const time = input({ type: 'time', value: row ? row.time || '' : new Date().toLocaleTimeString('en-GB', { timeZone: farm.timezone || 'Africa/Johannesburg', hour: '2-digit', minute: '2-digit' }) });
    const v = row || {};
    const f = Object.fromEntries([['inlet_ml', 'Feed, ml'], ['drain_ml', 'Drain, ml'], ['inlet_ec', 'Feed, EC'], ['drain_ec', 'Drain, EC'], ['inlet_ph', 'Feed, pH'], ['drain_ph', 'Drain, pH'],
      ['drippers_in', 'Feed, drippers'], ['drippers_out', 'Drain, drippers']].map(([k, l]) => [k, numIn(v[k], l, k.startsWith('drippers'))]));
    // how many drippers stand over each cup changes rarely: the last reading's
    const drippers = () => { if (row) return; const l = zoneOf(board, bay.value)?.last_drain; f.drippers_in.value = show(l?.drippers_in ?? 1); f.drippers_out.value = show(l?.drippers_out ?? 1); };
    const t = el('table', 'fl-table fl-drain no-cards');
    t.innerHTML = '<thead><tr><th></th><th>Feed</th><th>Drain</th></tr></thead>';
    const tb = el('tbody');
    [['ml', 'inlet_ml', 'drain_ml'], ['EC', 'inlet_ec', 'drain_ec'], ['pH', 'inlet_ph', 'drain_ph'], ['Drippers', 'drippers_in', 'drippers_out']].forEach(([w, a, b]) => {
      const tr = el('tr'); tr.append(el('td', null, w)); [a, b].forEach(k => { const td = el('td'); td.append(f[k]); tr.append(td); }); tb.append(tr);
    });
    t.append(tb);
    const out = el('div', 'fl-sum');
    const calc = () => {
      const n = k => read(f[k]), x = [];
      if (n('inlet_ml') > 0 && n('drain_ml') != null && n('drippers_in') > 0 && n('drippers_out') > 0) x.push(`Drain ${fmtNum(100 * (n('drain_ml') / n('drippers_out')) / (n('inlet_ml') / n('drippers_in')))} %`);
      if (n('inlet_ec') != null && n('drain_ec') != null) { const g = n('drain_ec') - n('inlet_ec'); x.push(`EC ${g > 0 ? '+' : g < 0 ? '−' : ''}${fmtNum(Math.abs(g), 1)}`); }
      out.textContent = x.join(' · ');
    };
    Object.values(f).forEach(i => i.addEventListener('input', calc));
    const note = input({ type: 'text', value: v.note || '', maxLength: 500 });
    bay.onchange = () => { drippers(); calc(); };
    f.inlet_ml.dataset.first = '';
    const top = el('div', 'grid3'); top.append(field('Bay', bay), field('Day', day), field('Time', time));
    d.body.append(top, t, out, field('Note', note));
    drippers(); calc();
    foot(d, {
      after, label: row ? 'Save' : 'Record', done: r => [`Reading ${row ? 'saved' : 'recorded'}`, ...(r?.say || []).map(s => s.text)].join('. '),
      save: () => {
        readable(Object.values(f));
        if (!['inlet_ml', 'drain_ml', 'inlet_ec', 'drain_ec', 'inlet_ph', 'drain_ph'].some(k => read(f[k]) != null)) stop('Type at least one figure.');
        const p = { zone_id: bay.value, day: day.value, time: time.value || null, note: note.value.trim() || null, source: 'console' };
        Object.entries(f).forEach(([k, i]) => { p[k] = read(i); });
        if (row) p.id = row.id; else p.client_ref = mine;
        return sendDrain(p);
      },
      remove: row && { title: 'Remove this reading?', text: `${bayShort(row.zone_name)}, ${shortDate(row.day)}${row.time ? ' ' + row.time : ''}.`, run: () => takeAway('drain', row.id) },
    });
  });
}

// ═══ a spray ═══════════════════════════════════════════════════════════════
export const METHODS = [['spray', 'Spray'], ['drench', 'Drench'], ['bait', 'Bait'], ['dose', 'Dosed in the feed'], ['other', 'Other']];
const UNITS = ['ml', 'L', 'g', 'kg', 'piece'];
export function openSpray(farm, { row = null, zone_id = null, after } = {}) {
  return form(farm, row ? `Correct ${row.code}` : 'Spray', '', (d, board) => {
    const mine = ref();
    const picked = new Set(row?.zone_ids || (zone_id ? [zone_id] : []));
    const bays = el('div', 'chips fl-bays'); bays.setAttribute('role', 'group'); bays.setAttribute('aria-label', 'Bays');
    const drawBays = () => bays.replaceChildren(...(board.zones || []).map(z => {
      const b = el('button', 'chip' + (picked.has(z.id) ? ' on' : ''), bayShort(z.name) || z.code); b.type = 'button';
      b.setAttribute('aria-pressed', String(picked.has(z.id)));
      b.onclick = () => { picked.has(z.id) ? picked.delete(z.id) : picked.add(z.id); drawBays(); };
      return b;
    }));
    drawBays();
    const day = dayIn(row?.day || board.today || today()), time = input({ type: 'time', value: row?.time || '' });
    const how = selectBox(METHODS, row?.method || 'spray');
    const products = board.products || [];
    const list = el('datalist'); list.id = 'fl-products'; products.forEach(p => { const o = el('option'); o.value = p.name; list.append(o); });
    const box = el('div', 'fl-products');
    let lines = [];
    const addProduct = (v = {}) => {
      const name = input({ type: 'text', value: v.name || '', placeholder: 'Product', maxLength: 120 }); name.setAttribute('list', list.id); name.className = 'input'; name.setAttribute('aria-label', 'Product');
      const dose = numIn(v.dose, 'Dose per tank'); dose.placeholder = 'per tank';
      const unit = selectBox(UNITS.map(u => [u, u]), v.unit || 'ml'); unit.className = 'input'; unit.setAttribute('aria-label', 'Unit');
      const x = el('button', 'btn btn-sm btn-ghost', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Take this product out');
      const r = el('div', 'fl-product'), l = { name, dose, unit, id: () => (v.product_id && name.value.trim() === v.name ? v.product_id : products.find(p => p.name.toLowerCase() === name.value.trim().toLowerCase())?.id || null) };   // its own product first; by name only without one
      const new2 = el('div', 'hint fl-new', 'Not in the product library: read the label for its withholding days.'); new2.hidden = true;
      name.onchange = () => {
        const p = products.find(q => q.name.toLowerCase() === name.value.trim().toLowerCase());
        new2.hidden = !name.value.trim() || !!l.id();
        if (p) { name.value = p.name; if (!dose.value && p.dose != null) dose.value = show(p.dose); if (p.unit && UNITS.includes(p.unit)) unit.value = p.unit; }
      };
      x.onclick = () => { r.remove(); lines = lines.filter(q => q !== l); if (!lines.length) addProduct(); };
      r.append(name, dose, unit, x, new2); box.append(r); lines.push(l);
    };
    const setProducts = ps => { box.textContent = ''; lines = []; (ps?.length ? ps : [{}]).forEach(addProduct); };
    setProducts(row?.products);
    const more = el('button', 'btn btn-sm btn-ghost', '＋ Another product'); more.type = 'button'; more.onclick = () => { addProduct(); lines[lines.length - 1].name.focus(); };
    const tanks = numIn(row?.tanks, 'Tanks'), litres = numIn(row?.tank_l, 'Litres in a tank');
    const operator = input({ type: 'text', value: row?.operator || '', maxLength: 120 }), reason = input({ type: 'text', value: row?.reason || '', maxLength: 300 }), note = input({ type: 'text', value: row?.note || '', maxLength: 1000 });
    if (!row && board.last_spray) {
      const l = board.last_spray, again = el('button', 'btn btn-sm', `Same as ${l.code}`); again.type = 'button';
      again.title = (l.products || []).map(p => p.name).join(', ');
      again.onclick = () => { setProducts(l.products); tanks.value = show(l.tanks); litres.value = show(l.tank_l); how.value = l.method || 'spray'; reason.value = l.reason || ''; if (!zone_id) { picked.clear(); (l.zone_ids || []).forEach(z => picked.add(z)); drawBays(); } };
      const w = el('div'); w.append(again); d.body.append(w);
    }
    const g1 = el('div', 'grid3'); g1.append(field('Day', day), field('Time', time), field('How', how));
    const g2 = el('div', 'grid2'); g2.append(field('Tanks', tanks), field('Litres in a tank', litres));
    const g3 = el('div', 'grid2'); g3.append(field('Operator', operator), field('Reason', reason));
    d.body.append(field('Bays', bays), g1, field('Products, dose per tank', box), more, list, g2, g3, field('Note', note));
    foot(d, {
      after, label: row ? 'Save' : 'Record', done: r => `${r?.code || 'Spray'} ${row ? 'saved' : 'recorded'}`,
      save: () => {
        if (!picked.size) stop('Which bays?');
        const used = lines.filter(l => l.name.value.trim());
        if (!used.length) stop('Which product?');
        readable([...used.map(l => l.dose), tanks, litres]);
        const p = { farm_id: farm.id, day: day.value, time: time.value || null, zone_ids: [...picked], method: how.value, tanks: read(tanks), tank_l: read(litres),
          operator: operator.value.trim() || null, reason: reason.value.trim() || null, note: note.value.trim() || null,
          products: used.map(l => ({ product_id: l.id(), name: l.name.value.trim(), dose: read(l.dose), unit: l.unit.value })) };
        if (row) p.id = row.id; else p.client_ref = mine;
        return sendSpray(p);
      },
      remove: row && { title: `Remove ${row.code}?`, text: 'The spray leaves the register and its withholding days with it. Correct it instead when only a figure is wrong.', run: () => takeAway('spray', row.id) },
    });
  });
}
export const checkSpray = (id, check) => rpc('log_treatment', { p: { id, check } });

// ═══ a planting: what stands in each row ═══════════════════════════════════
export function openPlanting(farm, { row = null, after } = {}) {
  return form(farm, row ? 'Correct a planting' : 'Planting', row ? [row.crop, bayShort(row.zone_name), row.position, row.lot && `lot ${row.lot}`].filter(Boolean).join(' · ') : '', (d, board) => {
    const mine = ref();
    let sent = null;
    const day = dayIn(row?.day || board.today || today());
    let place = null, crop = null;
    const top = el('div', row ? 'grid2' : 'grid3');
    if (!row) {
      place = el('select');
      (board.zones || []).forEach(z => { if (!(z.positions || []).length) return; const g = el('optgroup'); g.label = bayShort(z.name) || z.code; z.positions.forEach(p => g.append(new Option(`${g.label} · ${p.code}`, p.id))); place.append(g); });
      crop = selectBox([['', 'Choose…'], ...(board.crops || []).map(c => [c.id, c.name])], '');
      top.append(field('Where', place), field('Crop', crop));
    }
    top.append(field('Planted on', day));
    const t = el('table', 'fl-table fl-rows');
    t.innerHTML = '<thead><tr><th>Row</th><th>Cultivar</th><th>Rootstock</th><th>Plants</th><th>Planted</th><th>Trellised</th><th></th></tr></thead>';
    const tb = el('tbody'); t.append(tb);
    const names = el('datalist'); names.id = 'fl-cultivars';
    [...new Set((board.zones || []).flatMap(z => (z.crops || []).flatMap(c => (c.cultivars || []).map(v => v.name))))].sort().forEach(n => { const o = el('option'); o.value = n; names.append(o); });
    let lines = [];
    const sum = el('div', 'fl-sum');
    const total = () => { const n = lines.reduce((a, l) => a + (Number(read(l.plants)) || 0), 0); sum.textContent = n ? `${fmtNum(n)} plants${row?.capacity ? `, room for ${fmtNum(row.capacity)}` : ''}` : ''; };
    // a new planting in a bay with nothing standing: its rows are the bay's, by their letters; else they come after those that stand, and are only counted here
    const free = () => { const z = place && (board.zones || []).find(q => (q.positions || []).some(p => p.id === place.value)); return z && !(z.crops || []).length ? z.positions.find(p => p.id === place.value).code : ''; };
    // a row already in the house keeps its number, whatever is taken out round it; a new one takes the next
    const number = () => lines.forEach((l, i) => { if (!row) l.row_no = i + 1; else l.row_no ??= Math.max(0, ...lines.map(q => q.row_no || 0)) + 1; l.no.textContent = rowName(l.row_no, row ? row.position : free()); });
    const text = (v, label) => { const i = input({ type: 'text', value: v || '', maxLength: 60 }); i.className = 'input'; i.setAttribute('aria-label', label); return i; };
    const add = (v = {}) => {
      const l = { row_no: v.row_no ?? null, note: v.note || null, no: el('span'), cultivar: text(v.cultivar, 'Cultivar'), rootstock: text(v.rootstock, 'Rootstock'), plants: numIn(v.plants, 'Plants', true), planted: dayIn(v.planted_on, 'Planted on'), trellised: dayIn(v.trellised_on, 'Trellised on') };
      l.cultivar.setAttribute('list', names.id); l.planted.className = l.trellised.className = 'input';
      l.plants.addEventListener('input', total);
      const x = el('button', 'btn btn-sm btn-ghost', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Take this row out');
      const tr = el('tr'); [l.no, l.cultivar, l.rootstock, l.plants, l.planted, l.trellised, x].forEach(n => { const td = el('td'); td.append(n); tr.append(td); });
      x.onclick = () => { tr.remove(); lines = lines.filter(q => q !== l); number(); total(); };
      tb.append(tr); lines.push(l); number(); total();
    };
    (row?.rows?.length ? row.rows : [{}]).forEach(add);
    if (place) place.addEventListener('change', number);
    const more = el('button', 'btn btn-sm btn-ghost', '＋ Another row'); more.type = 'button';
    more.onclick = () => { const l = lines[lines.length - 1]; add(l ? { cultivar: l.cultivar.value, rootstock: l.rootstock.value, plants: read(l.plants), planted_on: l.planted.value } : {}); };
    d.body.append(top, t, names, more, sum);
    foot(d, {
      after, label: row ? 'Save' : 'Record', done: 'Planting saved',
      save: () => {
        readable(lines.map(l => l.plants));
        const used = lines.filter(l => l.cultivar.value.trim());
        if (lines.some(l => !l.cultivar.value.trim() && read(l.plants) > 0)) stop('A row has plants and no cultivar.');
        if (row?.rows?.length && !used.length) stop('A planting keeps at least one row.');
        if (!row && !place.value) stop('Where was it planted?');
        if (!row && !crop.value) stop('Which crop?');
        const p = { farm_id: farm.id, day: day.value, rows: used.map(l => ({ row_no: l.row_no, cultivar: l.cultivar.value.trim(), rootstock: l.rootstock.value.trim() || null, plants: read(l.plants) || 0,
          planted_on: l.planted.value || null, trellised_on: l.trellised.value || null, note: l.note })) };
        if (row) return rpc('log_planting', { p: { ...p, plan_id: row.plan_id } });
        Object.assign(p, { position_id: place.value, crop_id: crop.value, client_ref: mine });
        const text = JSON.stringify(p), first = sent ?? text; sent = first;
        return rpc('log_planting', { p }).then(r => {
          // recorded by the first try, whose answer was lost: what was changed since is not in it. Its rows may stand in a batch with others, so nothing is written over
          if (r?.again && text !== first) { forget(); after?.(); stop('This planting is already recorded, perhaps without your last changes. Close this form and check it in the list.'); }
          return r;
        });
      },
    });
  }, { wide: true });
}

// ═══ a line of a seedling order ════════════════════════════════════════════
export const saveSeedling = p => rpc('save_seedling_line', { p });
export function openSeedling(farm, { row = null, after } = {}) {
  return form(farm, row ? row.item_text || row.cultivar || 'Seedlings' : 'Seedlings ordered', row ? [row.supplier, row.order_ref].filter(Boolean).join(' · ') : '', (d, board) => {
    const mine = ref();
    const t = (v, max = 120) => input({ type: 'text', value: v || '', maxLength: max });
    const crops = (board.crops || []).map(c => [c.id, c.name]);
    if (row?.crop_id && !crops.some(([id]) => id === row.crop_id)) crops.unshift([row.crop_id, row.crop || 'The crop it has now']);       // no longer in the list: still its crop
    const crop = selectBox([['', '—'], ...crops], row?.crop_id || '');
    const cultivar = t(row?.cultivar), rootstock = t(row?.rootstock), note = t(row?.note, 500);
    const qty = numIn(row?.qty_ordered, 'Ordered', true), due = dayIn(row?.due_on, 'Due', true);
    const supplier = t(row ? row.supplier : 'Hishtil'), order = t(row?.order_ref), item = t(row?.item_text, 200);
    const got = numIn(row?.qty_received, 'Received', true), on = dayIn(row?.received_on, 'Received on');
    const two = (...k) => { const g = el('div', 'grid2'); g.append(...k); return g; };
    d.body.append(two(field('Supplier', supplier), field('Order', order)), field('Item, as on the order', item));
    d.body.append(field('Crop', crop), two(field('Cultivar', cultivar), field('Rootstock', rootstock)), two(field('Ordered', qty), field('Due', due)));
    d.body.append(two(field('Received', got), field('Received on', on)));
    d.body.append(field('Note', note));
    foot(d, {
      after, done: 'Line saved',
      save: () => {
        readable([qty, got]);
        const p = { supplier: supplier.value.trim() || null, order_ref: order.value.trim() || null, item_text: item.value.trim() || null, crop_id: crop.value || null, cultivar: cultivar.value.trim() || null, rootstock: rootstock.value.trim() || null,
          qty_ordered: read(qty), due_on: due.value || null, qty_received: read(got), received_on: on.value || null, note: note.value.trim() || null };
        if (!p.item_text && (row || !p.cultivar)) stop(row ? 'The item needs its words.' : 'Which seedlings?');
        if (!p.supplier) stop('Which supplier?');
        if (row) return saveSeedling({ ...p, id: row.id });
        return saveSeedling({ ...p, farm_id: farm.id, client_ref: mine }).then(r => (r?.again ? saveSeedling({ ...p, id: r.id }) : r));
      },
      remove: row && { title: 'Remove this line?', text: `${row.item_text || row.cultivar}, ${fmtNum(row.qty_ordered)} ordered.`, run: () => saveSeedling({ id: row.id, remove: true }) },
    });
  });
}
