// "Update from the sheets" (owner, 31 Dec 2026): until everything is written in Naked Heart, the farm still writes its harvests, sprays and
// planted rows in its own sheets. This reads them, shows what Naked Heart does not have yet, and writes what is ticked.
//
// Two ways in, the same reading (sheets-read.js): straight from Google, through the function farm-sheets, once its key is set; or the
// Excel files chosen here. Written through the Farm log's own doors, as if typed there: nothing is written before the button is pressed.
import { el, drawer, toast, loading, input, field, fmtDate, farmToday, once } from '../ui.js';
import { rpc, fn, select, ApiError, BOX } from '../api.js';
import { forgetBoards } from '../farmlog-forms.js';
import { S } from './state.js';
import { load } from './index.js';
import { readBooks, compare, sendOf, MARGIN } from './sheets-read.js';

// read-excel-file 9.3.35 (MIT, 52 KB), from jsdelivr at that exact version, only when a file is chosen
const LIB = 'https://cdn.jsdelivr.net/npm/read-excel-file@9.3.35/bundle/read-excel-file.min.js';
const SRI = 'sha384-AkOl5ipTaLUJY+uf0K+D28huZuytV1IpPRnBGlnAL8/A2/NOJVA7UqoA1a3E/RVL';
let lib = null;
const reader = () => (lib ??= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = LIB; s.integrity = SRI; s.crossOrigin = 'anonymous'; s.async = true;
  s.onload = () => (window.readXlsxFile ? ok(window.readXlsxFile) : no(new Error('The Excel reader did not start')));
  s.onerror = () => { s.remove(); no(new Error('The Excel reader could not be loaded: check the connection')); };
  document.head.append(s);
}).catch(e => { lib = null; throw e; }));

const KINDS = { harvest: 'harvests', ops: 'Greenhouse Operations', prog: 'Spraying Program', plant: 'planted rows' };
const DOOR = { harvest: 'log_harvest', spray: 'log_treatment', planting: 'log_planting' };
const DOORS = { harvest: 'Harvest', spray: 'Spray', planting: 'Planting' };
const back = (day, n) => new Date(Date.parse(day) - n * 864e5).toISOString().slice(0, 10);
const FARMS = ['FB1', 'FL'];                       // the farms these sheets are about
export const hasSheets = farm => !BOX && FARMS.includes(farm?.code);

export function openSheets() {
  const farm = S.farm, today = farmToday();
  let used = new Map(), books = [], have = null, items = [], writing = false, seq = 0, wrote = false;
  const d = drawer('Update from the sheets', `${farm.name}: the harvests, sprays and planted rows Naked Heart does not have yet`, {
    guard: () => { if (writing) toast('Still writing — a moment.'); return !writing; },
    onClose: () => { seq++; if (wrote && S.farm?.id === farm.id && S.mount?.isConnected) load(true); } });
  d.box.classList.add('fl-wide', 'sh');

  const say = el('div', 'sh-say'), list = el('div', 'sh-list'), go = el('button', 'btn btn-primary', 'Add'), sum = el('span', 'hint');
  const google = el('button', 'btn', 'Read Google Sheets again'), pick = el('button', 'btn', 'Choose Excel files'), file = el('input');
  [go, google, pick].forEach(b => { b.type = 'button'; });
  file.type = 'file'; file.multiple = true; file.accept = '.xlsx'; file.hidden = true;
  const from = input({ type: 'date', value: back(today, 30), max: today });
  const top = el('div', 'sh-top'); top.append(google, pick, file, el('div', 'spacer'), field('Rows since', from));
  d.body.append(top, say, list);
  d.footer.append(sum, el('div', 'spacer'), go);
  google.hidden = true; go.disabled = true;

  // what Naked Heart has: asked once the sheets are read, and again after writing
  async function ours() {
    const since = back(from.value || back(today, 30), MARGIN);
    const refs = t => select(t, `select=client_ref&farm_id=eq.${farm.id}&client_ref=like.sheet-*&order=created_at.desc&limit=1000`);
    const [log, board, crops, h, t] = await Promise.all([rpc('farm_log', { p_farm: farm.id, p_from: since, p_to: today }), rpc('log_board', { p_farm: farm.id }), select('crop', 'select=id,code,name'), refs('harvest'), refs('treatment_log')]);
    return { refs: [...h, ...t].map(x => x.client_ref), farm_id: farm.id, today: log.today || today, zones: board.zones, products: board.products, crops: new Map(crops.map(c => [c.code, c])), harvest: log.harvest, spray: log.spray, planting: log.planting };
  }
  async function look() {
    const my = ++seq;
    list.replaceChildren(loading('Comparing with Naked Heart…')); go.disabled = true; sum.textContent = '';
    try {
      const h = await ours(); if (my !== seq) return;
      have = h; const read = readBooks(books, farm.code);
      if (!read.kinds.length) throw new Error('None of the farm’s sheets was recognised: their headings are looked for in the first lines.');
      const r = compare(read, have, { from: from.value }); items = r.items; used = new Map(have.refs.map(x => [x, true]));
      const n = r.known.harvest + r.known.spray + r.known.planting, others = read.other.harvest.filter(x => !x.day || x.day >= from.value).length + read.other.spray.filter(x => !x.day || x.day >= from.value).length;
      say.replaceChildren(el('div', null, `Read: ${read.kinds.map(k => KINDS[k]).join(', ')}.`), el('div', 'hint', [`Already in Naked Heart since ${fmtDate(from.value)}: ${r.known.harvest} harvests, ${r.known.spray} sprays, ${r.known.planting} planted bays.`,
        others ? `The files also have ${others} rows of the other FarmBox: they are added from its own planner.` : '', !n && !items.length ? 'No row since that day.' : ''].filter(Boolean).join(' ')));
      const aside = read.aside.filter(x => x.day >= from.value);
      if (aside.length) { const more = el('details', 'hint'); more.append(el('summary', null, `${aside.length} line${aside.length === 1 ? '' : 's'} of the Spraying Program left out: Greenhouse Operations has that day’s spray with other products`)); aside.forEach(x => more.append(el('div', null, `${fmtDate(x.day)}, ${x.rows.join(', ')}: ${x.names.join(', ')} — Greenhouse Operations: ${x.reg.join(', ')}`))); say.append(more); }
      draw();
    } catch (e) { if (my === seq) { items = []; list.replaceChildren(el('div', 'note bad', e.message)); } }
  }

  const ready = i => i.on && i.send && !i.done && (!i.needs || i.chosen);
  function count() {
    const n = items.filter(ready).length;
    go.disabled = writing || !n; go.textContent = n ? `Write ${n} row${n === 1 ? '' : 's'}` : 'Nothing ticked';
    const w = items.filter(i => i.on && i.needs && !i.chosen && !i.done).length; sum.textContent = w ? `${w} still need a day` : '';
  }
  function line(i) {
    const row = el('label', 'sh-row'), t = el('input'); t.type = 'checkbox'; t.checked = !!i.on && !i.done; t.disabled = !i.send || !!i.done || writing;
    t.onchange = () => { i.on = t.checked; count(); };
    const main = el('div', 'sh-main'), head = el('div', 'sh-head'); head.append(el('b', null, i.title), el('span', 'hint', `${DOORS[i.kind]} · ${i.from}`));
    main.append(head); if (i.was !== undefined) main.append(el('div', 'sh-was', `Naked Heart: ${i.was}`)); if (i.sub) main.append(el('div', null, i.was !== undefined ? `Sheet: ${i.sub}` : i.sub));
    i.notes.forEach(n => main.append(el('div', 'hint', n)));
    if (i.error) main.append(el('div', 'sh-bad', i.error));
    let when;
    if (i.needs && !i.done) {
      when = input({ type: 'date', value: i.chosen || '', max: have.today, ...(i.after ? { min: i.after } : {}) }); when.className = 'input'; when.setAttribute('aria-label', `Day of ${i.title}`); when.disabled = writing;
      // the first day chosen is taken for the other undated lines after it: they are mostly one day's picking
      when.onchange = () => { const v = when.value; if (!v || v > have.today || (i.after && v < i.after)) { i.chosen = null; i.on = false; count(); return; }
        i.chosen = v; i.on = !i.unsure; items.forEach(x => { if (x.needs && !x.chosen && !x.done && x.kind === i.kind && x.after === i.after) { x.chosen = v; x.on = !x.unsure; } }); draw(); };
    } else when = el('span', 'sh-day', i.day || i.chosen ? fmtDate(i.day || i.chosen) : 'No day');
    row.append(t, when, main); if (i.done) row.append(el('span', 'pill ok', i.done));
    return row;
  }
  function draw() {
    const box = el('div'), group = (what, title, hint) => { const mine = items.filter(i => i.what === what); if (!mine.length) return; box.append(el('h3', 'sh-title', `${title} (${mine.length})`)); if (hint) box.append(el('div', 'hint', hint)); mine.forEach(i => box.append(line(i))); };
    group('new', 'New'); group('ask', 'Needs you');
    group('changed', 'Different on the sheet', 'Left unticked: the figure may have been corrected in Naked Heart. Tick the ones where the sheet is right.');
    if (!items.length) box.append(el('div', 'note', 'Nothing new: Naked Heart has every row.'));
    list.replaceChildren(box); count();
  }

  go.onclick = async () => {
    const todo = items.filter(ready); if (!todo.length || writing) return;
    writing = true; [google, pick, from].forEach(b => { b.disabled = true; }); let n = 0, bad = 0;
    // one after the other, the oldest first: a spray before the picking it may hold back
    todo.sort((a, b) => (a.day || a.chosen).localeCompare(b.day || b.chosen) || (a.kind === 'spray' ? -1 : 1));
    for (const i of todo) {
      go.disabled = true; go.textContent = `Writing ${++n} of ${todo.length}…`; i.error = null;
      try { const r = await rpc(DOOR[i.kind], { p: sendOf(i, i.chosen, used) }); i.done = r?.again ? 'Already there' : i.what === 'changed' ? 'Corrected' : 'Added'; wrote = true; }
      catch (e) { bad++; i.error = e.message; if (e instanceof ApiError && (e.status === 0 || e.status === 401)) break; }
    }
    writing = false; [google, pick, from].forEach(b => { b.disabled = false; });
    forgetBoards(); draw();
    const ok = todo.filter(i => i.done && i.done !== 'Already there').length;
    if (ok) toast(`${ok} row${ok === 1 ? '' : 's'} written. They are on the Farm log, where they can be corrected.`, 'ok');
    if (bad) toast(`${bad} not written: the reason is on the row.`, 'bad');
  };

  // the days before are read again; what was written stays written
  from.onchange = () => { if (from.value && from.value <= today && from.value >= '2026-07-01' && books.length) look(); };
  async function files(fs) {
    const xs = [...fs].filter(f => /\.xlsx$/i.test(f.name)); if (!xs.length) { if (fs.length) toast('Choose .xlsx files: in Google Sheets, File › Download › Microsoft Excel.', 'bad'); return; }
    if (xs.some(f => f.size > 15e6)) { toast('A file is larger than 15 MB.', 'bad'); return; }
    const my = ++seq; list.replaceChildren(loading('Reading the files…'));
    try {
      const read = await reader(), got = [];
      for (const f of xs) { try { got.push(await read(f)); } catch { throw new Error(`“${f.name}” could not be read as an Excel file.`); } }
      if (my !== seq) return; books = got; await look();
    } catch (e) { if (my === seq) list.replaceChildren(el('div', 'note bad', e.message)); }
  }
  pick.onclick = () => file.click(); file.onchange = () => { files(file.files); file.value = ''; };
  d.box.addEventListener('dragover', e => { e.preventDefault(); }); d.box.addEventListener('drop', e => { e.preventDefault(); if (!writing) files(e.dataTransfer.files); });

  async function fromGoogle() {
    const my = ++seq; say.replaceChildren(); list.replaceChildren(loading('Reading the Google Sheets…'));
    try {
      const r = await fn('farm-sheets', { farm_id: farm.id }, { quiet: true }); if (my !== seq) return;
      if (r.setup) throw null;
      google.hidden = false; books = r.books; await look();
      if (my + 1 === seq && r.missing?.length) say.append(el('div', 'sh-bad', `Not read: ${r.missing.join(', ')}.`));
    } catch (e) {
      if (my !== seq) return;
      // not connected yet (or the function is not there yet): the files do the same
      const notYet = !e || (e instanceof ApiError && e.status === 404); google.hidden = notYet;
      list.replaceChildren(el('div', notYet ? 'note' : 'note bad', notYet ? 'Google Sheets is not connected yet. Download the farm’s sheets as Excel (File › Download › Microsoft Excel) and choose them here, all together, or drop them on this panel.' : `${e.message} The Excel files can be chosen instead.`));
    }
  }
  google.onclick = () => once(google, fromGoogle);
  fromGoogle();
}
