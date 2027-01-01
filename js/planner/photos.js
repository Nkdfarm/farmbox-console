// "Update from photos" (owner, 31 Dec 2026): the crop labels photographed on the phone (Naked Brain › Digital scouting › a bay › Crop label), or
// chosen here from the computer. The AI reads the crop, the variety and the transplanting day, or tells the crop from the plants when there is no label; this shows the photo, what was read and
// what the planner has, side by side, and writes what is ticked. Nothing on the planner moves before the button is pressed.
// The rules are the database's (crop_label_*, 20261229190000), the same as on the phone; what is proposed is photos-read.js.
import { el, drawer, toast, loading, input, selectBox, fmtDate, farmToday, confirmDrawer, pref } from '../ui.js';
import { rpc, api, select, ApiError, BOX, URL_BASE } from '../api.js';
import { S, ds, allTables, real } from './state.js';
import { load } from './index.js';
import { openEdit } from './panel.js';
import { waiting, open, spot, had, modeOf, canChoose, bayDiffers, lacks, clear, newest, differs, told, sendOf, forGood, carry, seenOf, plantsSay, shotTime } from './photos-read.js';

const quiet = (name, args) => rpc(name, args, { quiet: true });
const btn = (text, on, cls = 'btn btn-sm') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = on; return b; };
// a farm whose tables have a row and a pole (FarmBox1): a label needs its place
export const hasPhotos = () => !BOX && allTables().some(t => t.table && t.row && t.pole);

// taken back by a person on this computer: not ticked by itself the next time either
const UNDONE = 'fbc_ph_undone', undoneIds = () => String(pref.get(UNDONE) || '').split(',').filter(Boolean);

// ── the button, with how many labels wait ───────────────────────────────────
let count = { farm: null, n: 0, at: 0 };
export function photosButton() {
  const b = btn('', openPhotos, 'btn ph-open'), farm = S.farm.id, say = () => { const n = count.farm === farm ? count.n : 0; b.replaceChildren('Update from photos'); if (n) { const i = el('span', 'ph-n', String(n)); i.setAttribute('aria-label', `${n} to check`); b.append(i); } };
  say();
  if (count.farm !== farm || Date.now() - count.at > 60000) {
    count = { farm, n: count.farm === farm ? count.n : 0, at: Date.now() };
    quiet('crop_labels', { p_farm: farm }).then(r => { if (count.farm !== farm) return; count.n = Object.values(r?.open || {}).reduce((a, n) => a + Number(n), 0); document.querySelectorAll('.ph-open').forEach(x => x.replaceWith(photosButton())); }, () => {});
  }
  return b;
}

// ── a photo from the computer ───────────────────────────────────────────────
async function small(bmp, max, q) {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return q ? c.toDataURL('image/jpeg', q) : new Promise((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('The photo could not be made smaller.'))), 'image/jpeg', 0.88));
}
async function prepare(f) {
  const bmp = await createImageBitmap(f);
  try {
    const full = await small(bmp, 2400); let thumb = await small(bmp, 480, 0.6); if (thumb.length > 118000) thumb = await small(bmp, 360, 0.5);
    const t = shotTime(await f.slice(0, 262144).arrayBuffer());
    return { ref: crypto.randomUUID(), name: f.name, full, thumb, at: t && t <= Date.now() ? t : null, place: '' };
  } finally { bmp.close?.(); }
}
// every table and long row, by bay: [bay, [[value, label]]]
function places() {
  const by = new Map();
  for (const t of allTables().filter(real)) {
    if (t.bay == null) continue;
    const put = (row, pole, label) => { if (!by.has(t.bay)) by.set(t.bay, []); by.get(t.bay).push([[t.bay, row, pole ?? ''].join('|'), label]); };
    if (t.table && t.row && t.pole) put(t.row, t.pole, 'Table ' + t.table);
    else if (t.drip) for (let i = 0; i < Math.min(t.units || 0, 26); i++) { const r = String.fromCharCode(65 + i); put(r, null, `Row ${t.bay}${r}`); }
  }
  return [...by].sort((a, b) => a[0] - b[0]);
}
function placeBox(value, on) {
  const s = el('select', 'input'), none = el('option', null, 'Which table or row?'); none.value = ''; s.append(none);
  places().forEach(([bay, list]) => { const g = el('optgroup'); g.label = 'Bay ' + bay; list.forEach(([v, l]) => { const o = el('option', null, l); o.value = v; g.append(o); }); s.append(g); });
  s.value = value; s.setAttribute('aria-label', 'Table or row of this label'); s.onchange = () => on(s.value); return s;
}

export function openPhotos() {
  const farm = S.farm, pics = new Map(), states = new Map(), cards = new Map(), errors = new Map(), signed = new Map();   // states: id → { v, tick, said, moved } (photos-read.js)
  let labels = [], crops = new Map(), zones = null, settled = [], first = new Set(), fresh = [], busy = false, wrote = false, gone = false, timer = 0, seq = 0, today = farmToday(), refused = '', hidden = 0;
  const undone = () => fresh.length || labels.some(l => open(l) && states.get(l.id)?.v.touched);
  const d = drawer('Update from photos', `${farm.name}: crop labels and plants read by the AI, beside the crop planner`, {
    guard: () => { if (busy) { toast('Still working — a moment.'); return false; } return undone() ? confirmDrawer('Close without saving?', fresh.length ? 'The photos you chose are not sent yet.' : 'What you changed is not on the planner yet. The labels stay here.', 'Close', true) : true; },
    onClose: () => { gone = true; clearTimeout(timer); count.at = 0; if (S.farm?.id === farm.id && S.mount?.isConnected) { if (wrote) load(true); else document.querySelectorAll('.ph-open').forEach(x => x.replaceWith(photosButton())); } } });
  d.box.classList.add('ph');
  const pick = btn('Add photos', () => file.click(), 'btn'), file = el('input'), add = el('div', 'ph-add'), list = el('div', 'ph-list'), sum = el('span', 'hint'), go = btn('Update', () => write(ready()), 'btn btn-primary'), known = el('datalist');
  file.type = 'file'; file.multiple = true; file.accept = 'image/*'; file.hidden = true; file.onchange = () => { take(file.files); file.value = ''; };
  known.id = 'ph-cultivars'; [...new Set([...S.batches.values()].flatMap(b => (b.rows || []).map(r => r.cultivar)).filter(Boolean))].sort().forEach(c => { const o = el('option'); o.value = c; known.append(o); });
  const top = el('div', 'ph-top'); top.append(el('div', 'hint', 'Photos taken in Naked Brain (a bay, Crop label) arrive here by themselves: the label close up, or the plants when there is none. Photos on this computer can be added.'), pick, file);
  d.body.append(top, add, list, known); d.footer.append(sum, el('div', 'spacer'), go); go.disabled = true;
  list.append(loading('Reading the labels…'));

  // ── reading ──
  async function read() {
    const my = ++seq; clearTimeout(timer);
    try {
      // the board was turned to weeks far away: what is planned round today is read again, a label may confirm it
      if (S.data.from > today || S.data.to < ds(S.today + 21)) { S.off = 0; await load(true); if (gone || my !== seq) return; }
      zones ??= (await select('zone', `select=id,zone_number&farm_id=eq.${farm.id}`)).filter(z => places().some(([bay]) => bay === z.zone_number));
      const [done, ...rs] = await Promise.all([select('crop_label', `select=zone_id,place,taken_at&farm_id=eq.${farm.id}&status=eq.applied&order=taken_at.desc&limit=500`), ...zones.map(z => quiet('crop_labels', { p_farm: farm.id, p_zone: z.id, p_have: [...pics.keys()] }))]);
      if (gone || busy || my !== seq) return;
      settled = done || []; labels = rs.flatMap(r => r?.labels || []); rs.forEach((r, i) => { crops.set(zones[i].id, r?.crops || []); if (r?.today) today = r.today; });
      hidden = rs.reduce((n, r, i) => n + Math.max(0, Number(r?.open?.[zones[i].id] || 0) - (r?.labels || []).filter(open).length), 0);
      labels.forEach(l => { if (l.photo_data) pics.set(l.id, l.photo_data); delete l.photo_data; });
      refused = ''; draw();
    } catch (e) { if (gone || my !== seq) return; refused = e.message; if (!cards.size) list.replaceChildren(el('div', 'note bad', e.message), btn('Try again', () => { list.replaceChildren(loading('Reading the labels…')); read(); })); else toast(e.message, 'bad'); }
    if (labels.some(waiting) && !busy) timer = setTimeout(read, refused ? 15000 : 4000);
  }

  // ── what is ticked ──
  const cropsOf = l => crops.get(l.zone_id) || [];
  const tableOf = l => allTables().find(t => real(t) && (l.long ? t.drip && !t.table && String(t.bay) === String(parseInt(l.place, 10)) : t.table === l.place));
  const plansOf = l => (tableOf(l)?.list || []).filter(b => b.status === 'validated' && !b.planted).map(b => ({ crop_id: b.crop_id, day: ds(b.tp) }));
  const why = l => lacks(l, states.get(l.id).v, cropsOf(l), today), lasting = l => forGood(l, states.get(l.id).v, plansOf(l), today);
  const ready = () => labels.filter(l => open(l) && states.get(l.id)?.tick && !why(l));
  const alike = l => open(l) && plantsSay(l) === 'same' && !states.get(l.id)?.v.touched;      // the plants are what the planner has: nothing to do
  function sumUp() {
    const n = ready().length, w = labels.filter(l => open(l) && !waiting(l) && !alike(l) && why(l)).length;
    sumRight(); go.disabled = busy || !n; go.textContent = n > 1 ? `Update all ${n} ticked` : n ? 'Update 1 ticked' : 'Nothing ticked';
    sum.textContent = [w ? `${w} need${w === 1 ? 's' : ''} you` : '', labels.some(waiting) ? `${labels.filter(waiting).length} being read` : ''].filter(Boolean).join(' · ');
  }

  // ── one label ──
  const say = c => c ? [c.name, c.variety && !String(c.name).toLowerCase().includes(String(c.variety).toLowerCase()) ? c.variety : ''].filter(Boolean).join(' · ') : '';
  const cropName = (l, id) => say(cropsOf(l).find(c => c.id === id) || (l.now?.crops || []).find(c => c.crop_id === id)) || S.crops.get(id)?.name || '';
  function photo(l) {
    const b = el('button', 'ph-pic'), img = el('img'); b.type = 'button'; img.alt = `The label at ${l.place}`; if (pics.has(l.id)) img.src = pics.get(l.id);
    b.title = 'Larger'; b.setAttribute('aria-expanded', 'false'); b.append(img);
    b.onclick = async () => {
      const big = b.closest('.ph-card').classList.toggle('is-big'); b.title = big ? 'Smaller' : 'Larger'; b.setAttribute('aria-expanded', String(big));
      if (!big) return;
      try {
        if (!signed.has(l.id)) { const r = await api('/storage/v1/object/sign/evidence/' + l.photo_path, { method: 'POST', body: JSON.stringify({ expiresIn: 3600 }), quiet: true }); if (r?.signedURL) signed.set(l.id, URL_BASE + '/storage/v1' + r.signedURL); }
        if (signed.has(l.id)) { img.src = signed.get(l.id); const a = b.parentElement.querySelector('.ph-full'); a.href = signed.get(l.id); a.hidden = false; }
      } catch { toast('The full photo could not be opened: this is its small copy.', 'bad'); }
    };
    const box = el('div', 'ph-photo'), a = el('a', 'ph-full', 'Open the full photo'); a.target = '_blank'; a.rel = 'noopener'; a.hidden = true; box.append(b, a); return box;
  }
  const head = (l, ...more) => { const h = el('div', 'ph-head'); h.append(el('b', null, (l.long ? 'Row ' : 'Table ') + l.place), el('span', 'hint', [`photo ${fmtDate(l.at, { year: undefined })}`, l.by].filter(Boolean).join(', ')), el('div', 'spacer'), ...more); return h; };

  function card(l) {
    const box = el('section', 'ph-card'), main = el('div', 'ph-main'); box.setAttribute('aria-label', `Label at ${l.place}`); box.append(photo(l), main);
    // one thing at a time: nothing else is pressed, and no older answer is drawn, until it is done
    const ask = async (name, said) => { if (busy) return; clearTimeout(timer); seq++; lock(true);
      try { await rpc(name, { p_id: l.id }); errors.delete(l.id); Object.assign(states.get(l.id), { reset: true, said: name === 'crop_label_undo' ? false : null }); if (name === 'crop_label_undo') { wrote = true; pref.set(UNDONE, [l.id, ...undoneIds()].slice(0, 60).join()); } if (said) toast(said, 'ok'); } catch (e) { toast(e.message, 'bad'); }
      lock(false); await read(); };
    if (l.status === 'applied') {
      box.classList.add('is-done'); main.append(head(l, el('span', 'pill ok', 'On the planner')), el('div', null, l.done || ''), el('div', 'hint', [l.settled_by, fmtDate(l.settled_at, { year: undefined })].filter(Boolean).join(', ')));
      if (l.may_undo) { main.append(btn('Undo', () => ask('crop_label_undo', `${l.place} is as it was before`))); } else main.append(el('div', 'hint', 'To change it, open the table on the planner.'));
      return box;
    }
    const plants1 = plantsSay(l), names = xs => [...new Set(xs.map(x => cropName(l, x.crop_id) || 'another crop'))].join(' and ');
    let sure = false; const drop = btn('Not needed', () => { if (alike(l)) { ask('crop_label_dismiss', `${l.place} is right: photo closed`); return; } if (!sure) { sure = true; drop.textContent = 'Remove this photo?'; return; } ask('crop_label_dismiss', 'Label removed'); }, 'btn btn-sm btn-ghost');
    if (waiting(l)) { main.append(head(l, el('span', 'pill', 'Being read')), el('div', 'hint', 'The AI is reading the label: some seconds.'), drop); return box; }

    const s = states.get(l.id), v = s.v, r = l.reading || {}, tick = el('input'); tick.type = 'checkbox'; tick.setAttribute('aria-label', `Update ${l.place}`);
    const lab = el('label', 'ph-tick'); lab.append(tick, 'Update'); main.append(head(l, lab));
    tick.onchange = () => { if (busy) return; s.tick = s.said = tick.checked; s.moved = false; errors.delete(l.id); if (tick.checked) onlyOne(l); paint(); sumUp(); };
    if (l.status === 'failed') main.append(el('div', 'ph-warn', `Not read${l.error ? ': ' + l.error : ''}${/by hand/.test(l.error || '') ? '' : '. It can be filled in by hand'}.`));
    else if (r.quality && r.quality !== 'ok' && !(r.quality === 'not_a_label' && (plants1 || r.seen?.length))) main.append(el('div', 'ph-warn', { blurry: 'The photo is blurry.', partial: 'Part of the label is out of the photo.', glare: 'There is glare on the label.', not_a_label: r.stands ? 'No label in this photo, and the crop could not be told from the plants.' : 'This does not look like a crop label.' }[r.quality] || ''));
    if (!first.has(l.id)) main.append(el('div', 'ph-warn', `There is a newer photo of ${l.long ? 'this row' : 'this table'}.`));
    if (r.day_kind === 'sown') main.append(el('div', 'ph-warn', 'The date on the label is a sowing day: write the transplanting date.')); else if (r.day_text && !r.day) main.append(el('div', 'ph-warn', 'The date is not certain: write it as you read it.'));
    const seen = seenOf(l), there = names(l.now?.crops || []), thing = l.long ? 'row' : 'table';
    const says = { other: there && `The plants look like ${names(seen.filter(x => x.sure))}, the planner has ${there}.`, maybe: `The plants may be ${names(seen)}, not sure${there ? `; the planner has ${there}` : ''}.`, empty: `The ${thing} looks empty, the planner has ${there}${l.now.crops.some(c => c.planted) ? '' : ' as planned'}.`, bare: `The ${thing} looks empty.`, planned: `The plants are there: the planner still has them as planned.`,
      against: `The label says ${cropName(l, r.crop_id)}, the plants look like ${names(seen.filter(x => x.sure && x.crop_id !== r.crop_id))}${seen.some(x => x.sure && x.crop_id === r.crop_id) ? ' too' : ''}: check which is right.`, left: `There is a label, but the ${thing} looks empty: check it before you update.` }[plants1];
    if (says) main.append(el('div', 'ph-warn', says));
    if (r.note) main.append(el('div', 'ph-warn', r.note));

    const two = !l.long && (l.now?.crops || []).length > 1, which = el('div', 'seg ph-seg');
    if (two) { l.now.crops.forEach(c => { const b = btn([say(c), c.day ? fmtDate(c.day, { year: undefined }) : ''].filter(Boolean).join(', '), () => change(() => { v.plan = c.plan_id; }), 'seg-btn'); b.dataset.v = c.plan_id; which.append(b); }); main.append(el('div', 'hint', 'Two crops stand there. The photo is of:'), which); }

    // the comparison: a click on what was read, or on what the planner has, takes it as the new value
    const grid = el('div', 'ph-grid'), rows = [];
    ['', 'Read by the AI', 'Crop planner now', 'New value'].forEach(t => grid.append(el('div', 'ph-th', t)));
    const crop = selectBox([['', 'Choose the crop'], ...cropsOf(l).map(c => [c.id, say(c)]), ...(v.crop && !cropsOf(l).some(c => c.id === v.crop) ? [[v.crop, cropName(l, v.crop) || 'Another crop']] : [])], v.crop), cv = input({ type: 'text', maxLength: 60, autocomplete: 'off', value: v.cultivar }), day = input({ type: 'date', max: today, value: v.day }), plants = input({ type: 'number', min: 1, max: 9999, inputMode: 'numeric', value: v.plants });
    cv.setAttribute('list', known.id);
    const line = (k, name, field, ai, written) => {
      const cell = (val, words, from, note) => { const c = el('div', 'ph-cell'); c.dataset.from = from; if (words && val) { const b = btn(words, () => change(() => { v[k] = String(val); field.value = v[k]; }), 'ph-take'); b.title = 'Take this value'; c.append(b); } else c.append(el('span', 'hint', words || (from === 'Read' ? 'not read' : 'nothing'))); if (note) c.append(el('span', 'hint', note)); return c; };
      const n = el('div', 'ph-name', name), a = cell(ai, ai ? (k === 'crop' ? cropName(l, ai) : k === 'day' ? fmtDate(ai) : String(ai)) : '', 'Read', written), p = el('div', 'ph-cell'), w = el('div', 'ph-new'); field.classList.add('input'); field.setAttribute('aria-label', `${name} at ${l.place}, new value`); w.append(field);
      field.oninput = field.onchange = () => change(() => { v[k] = field.value; });
      grid.append(n, a, p, w); rows.push(() => { const h = had(l, v), val = k === 'crop' ? h?.crop_id : h?.[k]; p.replaceChildren(...cell(val, val ? (k === 'crop' ? cropName(l, val) : k === 'day' ? fmtDate(val) + (h.estimated ? ', estimated' : h.planted === false ? ', planned' : '') : String(val)) : '', 'Planner').childNodes); p.dataset.from = 'Planner'; const x = differs(l, v)[k]; [n, a, p, w].forEach(e => e.classList.toggle('is-diff', x)); });
    };
    // no crop on a label: those told from the plants, each to take with a click
    const sawn = c => { const xs = r.seen || []; if (!r.crop_id && r.stands === 'empty') { c.replaceChildren(el('span', 'hint', 'nothing planted')); return; } if (r.crop_id || !xs.length) return;
      c.replaceChildren(...xs.flatMap(x => { const n = x.crop_id && cropName(l, x.crop_id), b = n ? btn(n, () => change(() => { if (![...crop.options].some(o => o.value === x.crop_id)) { const o = el('option', null, n); o.value = x.crop_id; crop.append(o); } v.crop = crop.value = x.crop_id; }), 'ph-take') : el('span', 'hint', 'no crop of the list for sure'); if (n) b.title = 'Take this value';
        return [b, el('span', 'hint', [n ? (x.sure ? 'seen on the plants' : 'perhaps, by the plants') : '', x.look].filter(Boolean).join(': '))]; }), ...(r.crop_text ? [el('span', 'hint', `written “${r.crop_text}”: not a crop of the list for sure`)] : [])); };
    const quote = (t, is) => t && t !== is ? `written “${t}”` : '';
    line('crop', 'Crop', crop, r.crop_id, r.crop_id ? quote(r.crop_text, cropName(l, r.crop_id)) : r.crop_text ? `written “${r.crop_text}”: not a crop of the list for sure` : ''); sawn(grid.children[5]);
    line('cultivar', 'Variety', cv, r.cultivar, ''); line('day', 'Transplanted', day, r.day, quote(r.day_text)); if (l.long) line('plants', 'Plants', plants, r.plants, '');
    const mode = el('div', 'seg ph-seg'), say2 = el('div', 'ph-told'), last = el('div', 'ph-warn'), err = el('div', 'ph-bad'), foot = el('div', 'ph-foot');
    [['fix', 'A correction'], ['new', 'A new planting']].forEach(([m, t]) => { const b = btn(t, () => change(() => { v.mode = m; }), 'seg-btn'); b.dataset.v = m; mode.append(b); });
    const bay = btn(l.long || plants1 !== 'empty' ? 'Open the bay' : 'Open the table', async () => { const t = tableOf(l); if (busy || !t || (undone() && !await confirmDrawer('Leave the photos?', fresh.length ? 'The photos you chose from this computer are not sent yet: they would have to be chosen again.' : 'What you changed here is not on the planner yet. The labels stay.', bay.textContent, true)) || busy) return; d.close(); openEdit(t.sec.id, t.id); });
    const reread = btn('Read it again', () => ask('crop_label_again')); reread.hidden = !(l.status === 'failed' && l.may_ask);
    foot.append(mode, say2, bay, el('div', 'spacer'), reread, drop); main.append(grid, foot, last, err);
    // a person changed something: it is theirs now, and ticked as soon as nothing is missing
    function change(f) { if (busy) { paint(); return; } f(); v.touched = true; s.moved = false; errors.delete(l.id); s.tick = !why(l); if (s.tick) onlyOne(l); paint(); sumUp(); }
    function paint() {
      const no = why(l), m = modeOf(l, v); rows.forEach(f => f());
      tick.disabled = busy || !!no; tick.checked = !no && s.tick; [crop, cv, day, plants].forEach(x => { x.disabled = busy; });
      cv.placeholder = !l.long && m === 'fix' && had(l, v)?.crop_id === v.crop && had(l, v)?.cultivar || l.long && l.now?.row?.cultivar ? 'stays as it is' : 'not known';
      mode.hidden = !canChoose(l, v) || bayDiffers(l, v) || alike(l); mode.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === m))); which.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === v.plan)));
      const same = alike(l); say2.textContent = same ? (l.now?.crops?.length ? 'The plants are what the planner has: nothing to change.' : 'Empty, as on the planner: nothing to change.') : plants1 === 'empty' && !v.touched ? 'If it is, take the crop off on the planner.' : no || told(l, v); say2.classList.toggle('is-ask', !!no && !same); bay.hidden = !bayDiffers(l, v) && plants1 !== 'empty'; if (!sure) drop.textContent = same ? 'Close it' : 'Not needed';
      last.textContent = !no && lasting(l) || ''; last.hidden = !last.textContent;
      err.textContent = errors.get(l.id) || (s.moved ? 'What the planner has, or the reading, changed a moment ago: look at it again.' : ''); box.classList.toggle('is-on', tick.checked); if (busy) hold(box, true);
    }
    box.paint = paint; paint(); return box;
  }
  // two photos of one place: one is written at a time
  function onlyOne(l) { labels.forEach(x => { if (x.id !== l.id && open(x) && spot(x) === spot(l) && states.get(x.id)?.tick) { Object.assign(states.get(x.id), { tick: false, said: false }); cards.get(x.id)?.node.paint?.(); } }); }

  // those the plants say are right, closed together: nothing on the planner moves
  let allSure = 0; const right = el('div', 'ph-top ph-right'), rightT = el('h3', 'sh-title'), rightB = btn('', async () => {
    const n = labels.filter(alike).length; if (busy || !n) return; if (allSure !== n) { allSure = n; sumRight(); return; }
    // the planner as it is now, not as it was when this was opened
    const ids = new Set(labels.filter(alike).map(l => l.id)); rightB.disabled = true; await read(); rightB.disabled = false; if (busy || gone || refused) return; const xs = labels.filter(l => ids.has(l.id) && alike(l)); if (!xs.length) return;
    clearTimeout(timer); seq++; lock(true); let ok = 0, bad = '';
    for (const l of xs) { try { await rpc('crop_label_dismiss', { p_id: l.id }); ok++; } catch (e) { bad = e.message; if (e instanceof ApiError && (e.status === 0 || e.status === 401)) break; } }
    allSure = 0; lock(false); if (ok) toast(`${ok} photo${ok === 1 ? '' : 's'} closed`, 'ok'); if (bad) toast(bad, 'bad'); await read();
  }); right.append(rightT, rightB);
  function sumRight() { const n = labels.filter(alike).length; if (allSure !== n) allSure = 0; rightB.hidden = n < 2; rightB.textContent = allSure ? `Close these ${n} photos?` : `Close all ${n}`; }
  const titles = { todo: el('h3', 'sh-title'), done: el('h3', 'sh-title', 'On the planner, last two days'), more: el('div', 'hint'), none: el('div', 'note', 'No photo waits. Take one in Naked Brain (Digital scouting, a bay, Crop label), or add one from this computer.') };
  function draw() {
    first = newest(labels, settled);
    for (const l of labels) {
      const old = states.get(l.id) || (undoneIds().includes(l.id) ? { v: { touched: false }, said: false, tick: false } : null), sig = JSON.stringify([l, cropsOf(l).map(c => c.id), first.has(l.id), plansOf(l)]);
      if (cards.get(l.id)?.sig === sig && !old?.reset) { cards.get(l.id).node.paint?.(); continue; }
      const s = carry(old, l, false); states.set(l.id, s);
      if (open(l) && !waiting(l) && !s.v.touched) { const auto = clear(l) && first.has(l.id) && !why(l) && !lasting(l); states.set(l.id, carry(old, l, auto)); }
      cards.set(l.id, { sig, node: card(l) });
    }
    const order = (a, b) => String(a.place).localeCompare(String(b.place), 'en', { numeric: true }) || Date.parse(b.at) - Date.parse(a.at), every = labels.filter(open).sort(order), todo = every.filter(l => plantsSay(l) !== 'same'), fine = every.filter(l => plantsSay(l) === 'same'), done = labels.filter(l => l.status === 'applied').sort((a, b) => Date.parse(b.settled_at) - Date.parse(a.settled_at));
    titles.todo.textContent = `To check (${todo.length})`; titles.more.textContent = `${hidden} more wait: at most 40 labels a bay are listed, the newest first.`;
    rightT.textContent = `The same as the planner (${fine.length})`;
    const node = l => cards.get(l.id).node, out = [...(todo.length ? [titles.todo, ...todo.map(node)] : []), ...(fine.length ? [right, ...fine.map(node)] : []), ...(hidden ? [titles.more] : []), ...(done.length ? [titles.done, ...done.map(node)] : [])];
    if (!out.length) out.push(titles.none);
    // only what is new or gone moves: the card somebody is typing in is not touched
    [...list.childNodes].forEach(x => { if (!out.includes(x)) x.remove(); }); out.forEach((x, i) => { if (list.childNodes[i] !== x) list.insertBefore(x, list.childNodes[i] || null); });
    sumUp();
  }

  // ── writing: one after the other, each on the planner as it was shown ──
  const hold = (box, on) => box.querySelectorAll('button:not(.ph-pic), input, select').forEach(x => { x.disabled = on; });
  const lock = on => { busy = on; pick.disabled = rightB.disabled = on; cards.forEach(c => { hold(c.node, on); c.node.paint?.(); }); sumUp(); drawNew(); };
  async function write(todo) {
    if (busy || !todo.length) return;
    const sends = todo.map(l => [l, sendOf(l, states.get(l.id).v)]);          // what is on the screen at the press, nothing later
    clearTimeout(timer); seq++; lock(true); let ok = 0, bad = 0, n = 0;
    for (const [l, p] of sends) {
      go.textContent = `Updating ${++n} of ${todo.length}…`; errors.delete(l.id);
      try { await rpc('crop_label_apply', { p }); ok++; wrote = true; Object.assign(states.get(l.id), { tick: false }).v.touched = false; }
      catch (e) { bad++; errors.set(l.id, `Not written: ${e.message}`); Object.assign(states.get(l.id), { tick: false, said: false }); if (e instanceof ApiError && (e.status === 0 || e.status === 401)) break; }
    }
    lock(false); if (ok) toast(`${ok} label${ok === 1 ? '' : 's'} put on the planner`, 'ok'); if (bad) toast(`${bad} not written: the reason is on the photo.`, 'bad');
    await read();
  }

  // ── photos of this computer ──
  async function take(fs) {
    const xs = [...fs].filter(f => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic)$/i.test(f.name)); if (!xs.length || busy) return;
    if (xs.length + fresh.length > 30) { toast('At most 30 photos at a time.', 'bad'); return; }
    pick.disabled = true; let bad = 0;
    for (const f of xs) { try { fresh.push(await prepare(f)); } catch { bad++; } if (gone) return; }
    pick.disabled = false; if (bad) toast(`${bad} photo${bad === 1 ? '' : 's'} could not be opened: use JPG or PNG.`, 'bad'); drawNew();
  }
  function drawNew() {
    if (!fresh.length) { add.replaceChildren(); return; }
    const n = fresh.filter(x => x.place).length, send = btn(n ? `Read ${n} photo${n === 1 ? '' : 's'}` : 'Say where each one is', upload, 'btn btn-primary'), foot = el('div', 'ph-foot'); send.disabled = busy || !n; foot.append(el('span', 'hint', 'The AI reads them; nothing changes on the planner yet.'), el('div', 'spacer'), send);
    add.replaceChildren(el('h3', 'sh-title', `New photos (${fresh.length})`), ...fresh.map(x => {
      const row = el('div', 'ph-fresh'), img = el('img'), txt = el('div', 'ph-main'), s = placeBox(x.place, v => { x.place = v; drawNew(); }), rm = btn('Remove', () => { fresh = fresh.filter(y => y !== x); drawNew(); }, 'btn btn-sm btn-ghost'); img.src = x.thumb; img.alt = x.name; s.disabled = rm.disabled = busy;
      txt.append(el('div', 'hint', x.at ? `Taken ${fmtDate(new Date(x.at).toISOString())}` : 'The photo does not say when it was taken: today is used'), s); if (x.error) txt.append(el('div', 'ph-bad', x.error)); row.append(img, txt, rm); return row; }), foot);
  }
  async function upload() {
    const todo = fresh.filter(x => x.place); if (busy || !todo.length) return;
    clearTimeout(timer); seq++; lock(true); let bad = 0;
    for (const x of todo) {
      const [bay, row, pole] = x.place.split('|'), path = `${farm.id}/dg-${today.replace(/-/g, '')}/label-${x.ref}.jpg`; x.error = null;
      try {
        const zone = zones?.find(z => String(z.zone_number) === bay); if (!zone) throw new Error('The bays are not read yet: try again.');
        // sent before, its answer lost: the file is there under its own name, that is enough
        if (!x.up) { x.path ??= path; await api('/storage/v1/object/evidence/' + x.path, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: x.full }).catch(e => { if (e.status !== 409 && !/duplicate|already exists/i.test(String(e.message))) throw e; }); x.up = true; }
        await rpc('crop_label_add', { p: { farm_id: farm.id, client_ref: x.ref, zone_id: zone.id, place: { row, ...(pole ? { pole: Number(pole) } : {}) }, photo_path: x.path, photo_data: x.thumb, taken_at: new Date(x.at || Date.now()).toISOString() } });
        fresh = fresh.filter(y => y !== x);
      } catch (e) { bad++; x.error = e.message; if (e instanceof ApiError && (e.status === 0 || e.status === 401)) break; }
    }
    lock(false); if (bad) toast(`${bad} photo${bad === 1 ? '' : 's'} not sent: the reason is beside it.`, 'bad'); await read();
  }
  d.box.addEventListener('dragover', e => e.preventDefault()); d.box.addEventListener('drop', e => { e.preventDefault(); take(e.dataTransfer.files); });
  read();
}
