// ═══════════════════════════════════════════════════════════════════════════
// Crop database › Edit (migration 0058, console 0.7.50; procedures on phases
// and plugs per tray since 0.7.57, migrations 0061–0062)
//
// A crop's details, its medium (from Farm setup › Available systems and media),
// its growing cycle — each phase with the procedures a batch runs in it, at a
// day offset, once or every n days — and its yield on each system, saved with
// one call to save_crop, which replans the live batches. Batches already planned keep their dates; new plans read the new
// cycle. A yield typed here is the farm's own figure and the library seed never
// overwrites it; leaving it empty goes back to the library figure.
// ═══════════════════════════════════════════════════════════════════════════
import { rpc, api, URL_BASE } from './api.js';
import { el, field, input, selectBox, toast, drawer, busy, mediaList, systemTypes, systemsFor, num, sowingLine, cropAvatar, emptyState } from './ui.js';

const CATEGORIES = [['leafy', 'Leafy'], ['mixed_leafy', 'Mixed leafy'], ['herbs', 'Herbs'],
                    ['microgreens', 'Microgreens'], ['fruiting_vines', 'Fruiting vines'], ['fruiting_bush', 'Fruiting bush']];
// archiving is the row's "Archive…" (archive_crop: the date, the reason, its proposals taken off the planner) — not a status to pick here
const STATUS = [['approved', 'Approved'], ['draft', 'Draft']];
const SELL = [['kg', 'By the kg'], ['piece', 'Each'], ['bunch', 'Bunch'], ['punnet', 'Punnet']];
const PHASES = [['germination', 'Germination'], ['nursery', 'Nursery'], ['transplant', 'Transplant'],
                ['vegetative', 'Vegetative'], ['flowering', 'Flowering'],
                ['harvest_window', 'Harvest window'], ['cleanup', 'Clean-up']];

function toggles(options, chosen, onChange) {
  const on = new Set(chosen || []);
  const row = el('div', 'row');
  row.style.flexWrap = 'wrap';
  options.forEach(([v, text]) => {
    const b = el('button', 'toggle', text);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(on.has(v)));
    b.onclick = () => {
      if (on.has(v)) on.delete(v); else on.add(v);
      b.setAttribute('aria-pressed', String(on.has(v)));
      onChange?.([...on]);
    };
    row.append(b);
  });
  row.value = () => [...on];
  return row;
}

const grid = (cls, ...fields) => { const g = el('div', cls); g.append(...fields); return g; };

// what a crop's growth photos can track (0207)
export const TRACK_SUBJECTS = [
  ['height', 'Plant height', 'how: e.g. from the substrate to the growing tip, 5 plants a row'],
  ['fruit', 'Fruit', 'how: e.g. the biggest fruit of 5 plants, card beside it'],
  ['leaf', 'Leaf', 'how: e.g. the youngest full-size leaf of 5 plants'],
  ['head', 'Head', 'how: e.g. 5 heads from above, card at leaf level'],
];
export const trackingLine = t => TRACK_SUBJECTS.filter(([k]) => t?.[k]?.on).map(([k, label]) => {
  const x = t[k], dims = k === 'height' ? '' : ' ' + ((x.dims || []).join(' + ') || 'no line chosen');
  return `${label}${dims} (${x.stat === 'average' ? 'average' : 'longest'})`;
}).join(' · ');

export async function editCrop(c, onSaved, farm) {
  // the procedures a phase can carry: approved, per-batch ones first
  let sops = [];
  try {
    const d = await rpc('procedures', { p_farm: farm?.id ?? c.farm_id ?? null });
    sops = (d.procedures || []).filter(x => x.status === 'approved')
      .sort((a, b) => (a.trigger === 'crop_plan' ? 0 : 1) - (b.trigger === 'crop_plan' ? 0 : 1) || a.title.localeCompare(b.title));
  } catch { /* the editor still works; the picker is just empty */ }

  const d = drawer('Edit ' + c.name, `${c.code} · planned batches keep their dates; new plans use what you save`);
  d.box.style.width = 'min(760px, 100vw)';

  // ── details ──
  const name = input({ value: c.name || '' });
  const variety = input({ value: c.variety || '', placeholder: 'optional' });
  const category = selectBox(CATEGORIES, c.category);
  const status = selectBox(STATUS, c.status || 'approved');
  const sell = selectBox(SELL, c.sell_unit || 'kg');
  const grams = input({ type: 'number', min: 1, step: 'any', value: c.grams_per_unit ?? '' });
  const gramsF = field('Grams per unit', grams, 'The weight of one unit sold.');
  const showGrams = () => { gramsF.style.display = sell.value === 'kg' ? 'none' : ''; };
  sell.onchange = showGrams;
  const lead = input({ type: 'number', min: 0, step: '1', value: c.seedling_lead_days ?? '' });
  const plugs = input({ type: 'number', min: 1, step: '1', value: c.plugs_per_tray ?? 72 });
  // where the seedlings come from, and how far ahead an external nursery needs the order (0101)
  const nursery = selectBox([['internal', 'Internal nursery — we sow them'], ['external', 'External nursery — we order them']], c.nursery || 'internal');
  const nLead = input({ type: 'number', min: 0, max: 365, step: '1', value: c.nursery_lead_days ?? '', placeholder: String(c.nursery_lead ?? '') });
  const rotation = input({ value: c.rotation_group || '', placeholder: 'e.g. brassica' });
  const notes = el('textarea');
  notes.rows = 2;
  notes.value = c.notes || '';
  notes.style.width = '100%';

  // sowing: the procedure is the method, these are the crop's numbers (0074)
  const sw = c.sowing || {};
  const seeds = input({ type: 'number', min: 1, step: '1', value: sw.seeds_per_plug ?? '' });
  const depth = input({ type: 'number', min: 0, step: '1', value: sw.depth_mm ?? '' });
  const cover = selectBox([['', '—'], ['none', 'None (needs light)'], ['vermiculite', 'Vermiculite'], ['medium', 'Medium'], ['blackout', 'Blackout']], sw.cover || '');
  const germ = input({ value: sw.germination_c ?? '', placeholder: 'e.g. 18–24' });
  const seedG = input({ type: 'number', min: 0, step: 'any', value: sw.seed_g_per_tray ?? '' });
  const blackout = input({ type: 'number', min: 0, step: '1', value: sw.blackout_days ?? '' });
  const sowNotes = input({ value: sw.notes ?? '', placeholder: 'e.g. soak 8 h' });
  const sowing = () => ({ seeds_per_plug: seeds.value, depth_mm: depth.value, cover: cover.value, germination_c: germ.value.trim(),
                          seed_g_per_tray: seedG.value, blackout_days: blackout.value, notes: sowNotes.value.trim() });
  const sowHint = el('div', 'hint');
  const paintSow = () => { sowHint.textContent = sowingLine(sowing()) || 'Nothing yet — the sowing task shows these under each batch.'; };
  [seeds, depth, cover, germ, seedG, blackout, sowNotes].forEach(x => { x.oninput = paintSow; x.onchange = paintSow; });

  // the picture (0088): chosen here, shrunk to 512 px, put in the public bucket as <crop id>.jpg
  let photoUrl = c.photo_url || '';
  const picBox = el('div', 'row'); picBox.style.alignItems = 'center';
  const picNow = () => { picBox.textContent = ''; picBox.append(cropAvatar({ ...c, photo_url: photoUrl }, 'lg')); picBox.append(pickBtn, dropBtn); dropBtn.style.display = photoUrl ? '' : 'none'; };
  const pick = el('input'); pick.type = 'file'; pick.accept = 'image/*'; pick.style.display = 'none';
  const pickBtn = el('button', 'btn btn-sm', 'Choose a picture');
  pickBtn.onclick = () => pick.click();
  const dropBtn = el('button', 'btn btn-sm btn-ghost', 'Remove');
  dropBtn.onclick = () => { photoUrl = ''; picNow(); };
  pick.onchange = async () => {
    const f = pick.files[0]; if (!f) return;
    busy(pickBtn, true, 'Uploading…');
    try {
      const blob = await shrink(f, 512);
      // a new file each time (0.7.162): the crop keeps showing its old picture until Save; Cancel really cancels.
      // The storage policy reads the crop id before the first dot (app.path_crop), so <id>.<time>.jpg is allowed.
      const name = `${c.id}.${Date.now()}.jpg`;
      await api(`/storage/v1/object/crop-photos/${name}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: blob });
      photoUrl = `${URL_BASE}/storage/v1/object/public/crop-photos/${name}`;
      busy(pickBtn, false, 'Choose a picture'); picNow();
      toast('Picture uploaded — Save to keep it', 'ok');
    } catch (e) { busy(pickBtn, false, 'Choose a picture'); toast(e.message, 'bad'); }
  };
  picNow();

  const sysHint = el('div', 'hint');
  const paintSysHint = m => {
    const s = systemsFor(m).map(x => x.label);
    sysHint.textContent = s.length ? 'Grows on: ' + s.join(', ') : 'No system offers this medium yet.';
  };
  const media = toggles(mediaList(c.media || []), c.media, paintSysHint);
  paintSysHint(c.media);

  d.body.append(
    field('Picture', picBox, 'Shown on the Crop library like a face. A grouped task covers several crops, so the task cards carry none.'), pick,
    grid('grid3', field('Name', name), field('Variety', variety), field('Category', category)),
    field('Medium', media), sysHint,
    grid('grid3', field('Sold by', sell), gramsF, field('Status', status)),
    grid('grid3', field('Seedling lead (days)', lead, 'How long before transplant the seedlings are needed.'),
                  field('Plugs per tray', plugs, 'Turns plants into trays for a procedure counted per tray.'),
                  field('Rotation group', rotation)),
    grid('grid3', field('Seedlings', nursery, 'The default when a batch is planned; each batch can differ.'),
                  field('External nursery lead (days)', nLead, 'How long before the delivery the order must reach the nursery. Empty = the seedling\'s age in the cycle + 7 days, in whole weeks.')),
    field('Notes', notes),
    el('div', 'sec-title', 'Sowing'),
    grid('grid3', field('Seeds per plug', seeds), field('Depth (mm)', depth, '0 = on the surface.'), field('Cover', cover)),
    grid('grid3', field('Germination °C', germ), field('Seed g per tray', seedG, 'Microgreens: seed weight per 1020 tray.'),
                  field('Blackout days', blackout)),
    field('Sowing note', sowNotes), sowHint,
  );
  showGrams();
  paintSow();

  // ── the cycle ──
  const phases = (c.phases || []).map(p => ({ ...p, procedures: (p.procedures || []).map(x => ({ ...x })) }));
  const sopTitle = id => sops.find(x => x.id === id)?.title || phases.flatMap(p => p.procedures).find(x => x.sop_id === id)?.title || '?';
  const phaseBox = el('div');
  const total = el('span', 'hint');
  const paintTotal = () => {
    total.textContent = phases.reduce((n, p) => n + Number(p.days || 0), 0) + ' days';
  };
  const paintPhases = () => {
    phaseBox.textContent = '';
    phases.forEach((p, i) => {
      const line = el('div', 'row');
      line.style.flexWrap = 'nowrap';
      line.style.margin = '0 0 var(--space-2)';
      line.append(el('b', null, String(i + 1)));
      const nm = input({ value: p.name || '', placeholder: 'Phase' });
      nm.style.flex = '2';
      nm.oninput = () => { p.name = nm.value; };
      const ty = selectBox(PHASES, p.type || 'vegetative');
      ty.style.flex = '1.3';
      ty.onchange = () => { p.type = ty.value; };
      const days = input({ type: 'number', min: 0, step: '1', value: p.days ?? '' });
      days.style.width = '80px';
      days.oninput = () => { p.days = days.value; paintTotal(); };
      const cues = input({ value: p.cues || '', placeholder: 'What it looks like' });
      cues.style.flex = '2';
      cues.oninput = () => { p.cues = cues.value; };
      const up = el('button', 'btn btn-sm', '↑');
      up.type = 'button';
      up.disabled = i === 0;
      up.onclick = () => { phases.splice(i - 1, 0, phases.splice(i, 1)[0]); paintPhases(); };
      const rm = el('button', 'btn btn-sm', '✕');
      rm.type = 'button';
      rm.title = 'Remove this phase';
      rm.onclick = () => { phases.splice(i, 1); paintPhases(); };
      line.append(nm, ty, days, el('span', 'hint', 'd'), cues, up, rm);
      phaseBox.append(line);

      // the procedures a batch runs in this phase
      const links = el('div', 'phase-links');
      const paintLinks = () => {
        links.textContent = '';
        p.procedures.forEach((pr, j) => {
          const row = el('div', 'row phase-link');
          row.append(el('span', 'phase-link-title', sopTitle(pr.sop_id)));
          const off = input({ type: 'number', step: '1', value: pr.day_offset ?? 0 });
          off.style.width = '64px';
          off.title = 'Days after the phase starts';
          off.oninput = () => { pr.day_offset = off.value; };
          const rep_ = input({ type: 'number', min: 0, step: '1', value: pr.repeat_days ?? '', placeholder: 'once' });
          rep_.style.width = '64px';
          rep_.title = 'Repeat every n days while the phase lasts; empty = once';
          rep_.oninput = () => { pr.repeat_days = rep_.value; };
          const x = el('button', 'btn btn-sm btn-ghost', '✕');
          x.title = 'Remove this procedure from the phase';
          x.onclick = () => { p.procedures.splice(j, 1); paintLinks(); };
          row.append(el('span', 'hint', 'day'), off, el('span', 'hint', 'every'), rep_, el('span', 'hint', 'd'), x);
          links.append(row);
        });
        const addRow = el('div', 'row phase-link add');
        const pick = selectBox([['', '+ Add a procedure'], ...sops.map(x => [x.id, x.title])], '');
        pick.onchange = () => {
          if (!pick.value) return;
          p.procedures.push({ sop_id: pick.value, day_offset: 0, repeat_days: '' });
          paintLinks();
        };
        addRow.append(pick);
        links.append(addRow);
        if (!p.procedures.length) links.prepend(emptyState('No procedure — a batch does nothing in this phase.'));
      };
      paintLinks();
      phaseBox.append(links);
    });
    if (!phases.length) phaseBox.append(emptyState('No phases — the planner will not place this crop.'));
    paintTotal();
  };
  const ph = el('div', 'row');
  ph.append(el('div', 'sec-title', 'Cycle'), total, el('div', 'spacer'));
  const addPhase = el('button', 'btn btn-sm', '+ Add phase');
  addPhase.type = 'button';
  addPhase.onclick = () => { phases.push({ name: '', type: 'vegetative', days: 7, procedures: [] }); paintPhases(); };
  ph.append(addPhase);
  d.body.append(ph, phaseBox);
  paintPhases();

  // ── yields per system ──
  const known = new Map((c.systems || []).map(s => [s.system_type, s]));
  const yields = systemTypes([...known.keys()]).map(([code, label]) => ({
    system_type: code, label,
    ypp: known.get(code)?.manual ? known.get(code).yield_per_position : '',
    lib: known.get(code)?.yield_per_position,
    ym2: known.get(code)?.yield_per_m2_cycle ?? '',
    had: known.has(code),
  }));
  d.body.append(el('div', 'sec-title', 'Yield by system'));
  d.body.append(el('div', 'hint',
    'kg per plant (or per tray). Leave empty to use the library figure shown in grey.'));
  const yBox = el('div');
  yields.forEach(y => {
    const line = el('div', 'row');
    line.style.flexWrap = 'nowrap';
    line.style.margin = '0 0 var(--space-2)';
    const lbl = el('span', null, y.label);
    lbl.style.flex = '1';
    const a = input({ type: 'number', min: 0, step: 'any', value: y.ypp ?? '',
                      placeholder: y.lib != null ? num(y.lib, 3) : 'kg/plant' });
    a.style.width = '120px';
    a.oninput = () => { y.ypp = a.value; y.touched = true; };
    const b = input({ type: 'number', min: 0, step: 'any', value: y.ym2 ?? '', placeholder: 'kg/m²/cycle' });
    b.style.width = '120px';
    b.oninput = () => { y.ym2 = b.value; y.touched = true; };
    line.append(lbl, a, el('span', 'hint', 'kg/plant'), b, el('span', 'hint', 'kg/m²/cycle'));
    yBox.append(line);
  });
  d.body.append(yBox);

  // ── targets per phase and the bill of materials (0138) ──
  const PHASE_TYPES = [['germination', 'Germination'], ['nursery', 'Nursery'], ['transplant', 'Transplant'], ['vegetative', 'Vegetative'],
                       ['flowering', 'Flowering'], ['harvest_window', 'Harvest'], ['cleanup', 'Clean-up']];
  const TFIELDS = [['ec', 'EC (mS/cm)'], ['ph', 'pH'], ['air_temp', 'Air °C'], ['rh', 'RH %'], ['water_temp', 'Water °C']];
  const targets = (c.targets_raw || []).map(t => ({ ...t }));
  let targetsTouched = false;
  d.body.append(el('div', 'sec-title', 'Targets per phase'));
  d.body.append(el('div', 'hint', 'Minimum and maximum the checklists and the sensors compare with. Empty = no target.'));
  const tBox = el('div', 'ce-targets');
  const paintTargets = () => {
    tBox.textContent = '';
    targets.forEach((t, i) => {
      const line = el('div', 'ce-trow');
      const ph = selectBox(PHASE_TYPES, t.phase_type || 'vegetative');
      ph.onchange = () => { t.phase_type = ph.value; targetsTouched = true; };
      line.append(ph);
      TFIELDS.forEach(([k, label]) => {
        const w = el('span', 'ce-range');
        const lo = input({ type: 'number', step: 'any', value: t[k + '_min'] ?? '', placeholder: 'min' });
        const hi = input({ type: 'number', step: 'any', value: t[k + '_max'] ?? '', placeholder: 'max' });
        lo.oninput = () => { t[k + '_min'] = lo.value; targetsTouched = true; };
        hi.oninput = () => { t[k + '_max'] = hi.value; targetsTouched = true; };
        w.append(el('span', 'hint', label), lo, hi);
        line.append(w);
      });
      const x = el('button', 'btn btn-sm btn-ghost', '✕'); x.title = 'Remove this phase\'s targets';
      x.onclick = () => { targets.splice(i, 1); targetsTouched = true; paintTargets(); };
      line.append(x);
      tBox.append(line);
    });
    const add = el('button', 'btn btn-sm', 'Add a phase');
    add.onclick = () => { targets.push({ phase_type: 'vegetative' }); targetsTouched = true; paintTargets(); };
    tBox.append(add);
  };
  paintTargets();
  d.body.append(tBox);

  const bom = (c.bom_raw || []).map(b => ({ ...b }));
  let bomTouched = false;
  d.body.append(el('div', 'sec-title', 'Materials (bill of materials)'));
  d.body.append(el('div', 'hint', 'What a batch uses, per plant, position, m² or batch, and in which phase — purchasing and the stock read it.'));
  const bBox = el('div', 'ce-bom');
  const itemOpts = (c.items || []).map(i => [i.id, `${i.name}${i.unit ? ' (' + i.unit + ')' : ''}`]);
  const paintBom = () => {
    bBox.textContent = '';
    bom.forEach((b, i) => {
      const line = el('div', 'ce-brow');
      const it = selectBox(itemOpts, b.item_id || itemOpts[0]?.[0]);
      if (!b.item_id) b.item_id = it.value;
      it.onchange = () => { b.item_id = it.value; bomTouched = true; };
      const q = input({ type: 'number', min: 0, step: 'any', value: b.quantity ?? '' });
      q.oninput = () => { b.quantity = q.value; bomTouched = true; };
      const per = selectBox([['plant', 'a plant'], ['position', 'a position'], ['m2', 'a m²'], ['batch', 'a batch']], b.per || 'plant');
      per.onchange = () => { b.per = per.value; bomTouched = true; };
      const ph = selectBox([['', 'any phase'], ...PHASE_TYPES], b.phase_type || '');
      ph.onchange = () => { b.phase_type = ph.value; bomTouched = true; };
      const x = el('button', 'btn btn-sm btn-ghost', '✕');
      x.onclick = () => { bom.splice(i, 1); bomTouched = true; paintBom(); };
      line.append(it, q, el('span', 'hint', 'per'), per, ph, x);
      bBox.append(line);
    });
    const add = el('button', 'btn btn-sm', 'Add a material');
    add.disabled = !itemOpts.length;
    add.onclick = () => { bom.push({ per: 'plant', quantity: 1 }); bomTouched = true; paintBom(); };
    bBox.append(add);
  };
  paintBom();
  d.body.append(bBox);

  // ── what to track on the growth photos (0207): plant height, fruit, leaf, head — which of the phone's two
  // straight lines, the day's longest or its average, and how to measure. Nothing reads it yet. ──
  let trk = null, trkTouched = false;
  try { trk = (await rpc('crop_tracking', { p_crop: c.id }))?.tracking || {}; } catch { trk = null; }   // a database before 0207
  if (trk) {
    d.body.append(el('div', 'sec-title', 'Growth to track'));
    d.body.append(el('div', 'hint', 'What the scouting should measure on this crop. The phone draws two straight lines on a fruit, leaf or head: the longest from edge to edge, and the longest across it. Choose which count, and whether a day is its longest or its average.'));
    const tBox2 = el('div', 'ce-trk');
    TRACK_SUBJECTS.forEach(([key, label, hint]) => {
      const t = trk[key] = { on: false, dims: key === 'height' ? undefined : ['longest'], stat: 'longest', how: '', ...(trk[key] || {}) };
      const line = el('div', 'ce-trow');
      const on = el('input'); on.type = 'checkbox'; on.checked = !!t.on;
      const lab = el('label', 'ce-trk-on'); lab.append(on, el('b', null, label));
      const rest = el('span', 'ce-trk-rest');
      const dim = (code, text) => {
        const b = el('button', 'btn btn-sm', text); b.type = 'button';
        const paint = () => b.setAttribute('aria-pressed', String((t.dims || []).includes(code)));
        b.onclick = () => { t.dims = (t.dims || []).includes(code) ? t.dims.filter(x => x !== code) : [...(t.dims || []), code]; trkTouched = true; paint(); };
        paint(); return b;
      };
      if (key !== 'height') rest.append(dim('longest', 'Longest'), dim('across', 'Across'));
      const stat = selectBox([['longest', 'the day\'s longest'], ['average', 'the day\'s average']], t.stat || 'longest');
      stat.onchange = () => { t.stat = stat.value; trkTouched = true; };
      const how = input({ value: t.how || '', placeholder: hint });
      how.oninput = () => { t.how = how.value; trkTouched = true; };
      rest.append(stat, how);
      const show = () => { rest.hidden = !on.checked; };
      on.onchange = () => { t.on = on.checked; trkTouched = true; show(); };
      show();
      line.append(lab, rest);
      tBox2.append(line);
    });
    d.body.append(tBox2);
  }

  const cancel = el('button', 'btn', 'Cancel');
  cancel.onclick = d.close;
  const save = el('button', 'btn btn-primary', 'Save');
  save.onclick = async () => {
    if (!name.value.trim()) { toast('A crop needs a name', 'bad'); return; }
    if (!media.value().length) { toast('Pick at least one growing medium', 'bad'); return; }
    const blank = phases.findIndex(p => !String(p.name || '').trim());
    if (blank >= 0) { toast(`Phase ${blank + 1} needs a name`, 'bad'); return; }
    busy(save, true, 'Saving…');
    try {
      const r = await rpc('save_crop', { p_crop: c.id, p: {
        name: name.value.trim(), variety: variety.value.trim(), category: category.value,
        status: status.value, media: media.value(), sell_unit: sell.value,
        grams_per_unit: sell.value === 'kg' ? '' : grams.value,
        seedling_lead_days: lead.value, rotation_group: rotation.value, notes: notes.value,
        nursery: nursery.value, nursery_lead_days: nLead.value,
        plugs_per_tray: plugs.value,
        sowing: sowing(),
        photo_url: photoUrl,
        phases: phases.map(p => ({ name: String(p.name).trim(), type: p.type || 'vegetative',
                                   days: p.days ?? 0, cues: p.cues || '',
                                   procedures: p.procedures.map(x => ({ sop_id: x.sop_id,
                                     day_offset: parseInt(x.day_offset, 10) || 0, repeat_days: parseInt(x.repeat_days, 10) || '' })) })),
        // only the systems somebody changed; an emptied figure goes back to the library
        yields: yields.filter(y => y.touched)
          .map(y => ({ system_type: y.system_type, yield_per_position: y.ypp ?? '',
                       yield_per_m2_cycle: y.ym2 ?? '' })),
      } });
      try {
        if (targetsTouched || bomTouched) {
          await rpc('save_crop_extras', { p_crop: c.id,
            p_targets: targetsTouched ? targets.map(t => ({ ...t })) : null,
            p_bom: bomTouched ? bom.map(b => ({ id: b.id || null, item_id: b.item_id, quantity: b.quantity, per: b.per, phase_type: b.phase_type || null, notes: b.notes || null })) : null });
        }
        if (trk && trkTouched) await rpc('save_crop_tracking', { p_crop: c.id, p: trk });
      } catch (later) {
        // the crop itself is saved: the page behind is made fresh now, and the window stays open to say what failed
        try { await onSaved?.(); } catch { /* the message below is the one that matters */ }
        throw new Error(`The crop was saved, but a later part was not: ${later.message}`);
      }
      toast(`${name.value.trim()} saved · ${r.cycle_days} day cycle` + (r.replanned ? ` · ${r.replanned} batch${r.replanned === 1 ? '' : 'es'} replanned` : ''), 'ok');
      d.close();
      await onSaved?.();
    } catch (e) { busy(save, false, 'Save'); toast(e.message, 'bad'); }
  };
  d.footer.append(cancel, save);
}

// a picture shrunk to fit a square of `max` px, as a JPEG blob (the phone does the same for its evidence)
async function shrink(file, max) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close?.();
  return new Promise(res => cv.toBlob(b => res(b), 'image/jpeg', 0.86));
}
