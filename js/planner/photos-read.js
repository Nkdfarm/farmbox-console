// "Update from photos": what a crop label's reading would change on the planner, and what a person still has to say. No screen and no
// request in this file: node tests it (scripts/check-photos.mjs). The page is photos.js; the rules it follows are app.crop_label_apply's.
const days = (a, b) => (Date.parse(a) - Date.parse(b)) / 864e5;
const same = (a, b) => String(a ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === String(b ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
export const waiting = l => ['queued', 'reading'].includes(l.status);
export const open = l => !['applied', 'dismissed'].includes(l.status);
export const spot = l => l.zone_id + '|' + l.place;
const standing = l => l.now?.crops || [];

// What the plants in the photo say beside the planner (reading.stands, reading.seen: 20261231120000), or null when they add nothing:
//   same     the crop seen most stands there already, and surely no other (or both are empty): nothing to change      planned  it is planned there, not confirmed yet
//   other    a crop that is surely another one         maybe   perhaps another one: said, not proposed
//   empty    the planner has a crop, the table looks empty        bare   it looks empty, the planner does not know
//   against  the label says one crop, the plants are surely another, or another too        left   a label that can be read, on a table that looks empty
export const seenOf = l => (l.reading?.seen || []).filter(s => s.crop_id);
export function plantsSay(l) {
  const r = l.reading || {}, st = standing(l), seen = seenOf(l), sure = seen.filter(s => s.sure), here = s => st.some(c => c.crop_id === s.crop_id);
  if (l.status !== 'read' || !r.stands) return null;
  if (r.crop_id) return r.stands === 'empty' ? 'left' : sure.some(s => s.crop_id !== r.crop_id) ? 'against' : null;
  // something is written, or may be (glare, half a label), or was remarked: a person looks at it, whatever the plants say
  const label = r.crop_text || r.cultivar || r.day_text || r.plants || r.note || !['ok', 'not_a_label'].includes(r.quality) || !['none', undefined].includes(r.day_kind);
  if (r.stands === 'empty') return st.length ? 'empty' : l.now?.state === 'empty' && !label ? 'same' : 'bare';
  if (!seen.length) return null;
  if (sure.some(s => !here(s))) return 'other';
  if (here(r.seen[0])) return seen.some(s => st.some(c => c.crop_id === s.crop_id && !c.planted)) ? 'planned' : label ? null : 'same';
  return 'maybe';
}
// the crop to propose from the plants: the one seen most, when it is sure and no second one is, or when the planner has it too. Trays of several
// crops on one table: a person says which
const byPlants = l => { const a = l.reading?.seen || [], sure = a.filter(s => s.sure); return !a[0]?.crop_id ? null : a[0].sure && sure.length === 1 || !sure.some(s => s !== a[0]) && standing(l).some(c => c.crop_id === a[0].crop_id) ? a[0].crop_id : null; };

// what the planner holds there: the batch the label is about, or the long row's own line (its crop is the bay's)
export function had(l, v) {
  const crops = standing(l);
  if (!l.long) return crops.find(c => c.plan_id === v.plan) || null;
  const b = crops[0] || null, r = l.now?.row;
  return r || b ? { crop_id: b?.crop_id ?? null, name: b?.name, planted: b ? b.planted : true, cultivar: r?.cultivar ?? null, day: r?.day ?? null, plants: r?.plants || null, none: !r } : null;
}
// the values proposed: what was read, or the crop its plants show; nothing is made up for what was not
export function start(l) {
  const r = l.reading || {}, crops = standing(l), crop = r.crop_id || (l.long ? crops[0]?.crop_id : null) || byPlants(l), alike = crops.filter(c => c.crop_id === crop);
  const plan = l.long ? null : crops.length === 1 ? crops[0].plan_id : alike.length === 1 ? alike[0].plan_id : null;
  return { plan, mode: null, crop: crop || '', cultivar: r.cultivar || '', day: r.day || '', plants: l.long && r.plants ? String(r.plants) : '', touched: false };
}
// a day well after the planner's, or another crop on a later day: most often other plants. The same guess as on the phone
export function modeOf(l, v) {
  const h = had(l, v);
  if (!h || h.none || !h.planted) return 'fix';
  if (v.mode) return v.mode;
  const later = v.day && h.day ? days(v.day, h.day) : 0;
  return later > 21 || (later > 0 && v.crop && h.crop_id !== v.crop) ? 'new' : 'fix';
}
export const canChoose = (l, v) => { const h = had(l, v); return !!h && !h.none && !!h.planted; };
export const bayDiffers = (l, v) => { const b = l.long && standing(l)[0]; return !!b && !!v.crop && v.crop !== b.crop_id; };

// why it cannot be written yet, in words; null when it can
export function lacks(l, v, crops, today) {
  if (waiting(l)) return 'Being read';
  if (l.long && standing(l).length > 1) return 'This bay has two batches: change its rows on the Farm log.';
  if (bayDiffers(l, v)) return `The bay grows ${standing(l)[0].name}: change the crop of the bay first.`;
  if (!l.long && standing(l).length > 1 && !v.plan) return 'Two crops stand there: choose which one the label is of.';
  if (!v.crop || !crops.some(c => c.id === v.crop)) return 'Choose the crop.';
  if (!v.day) return 'Write the transplanting date.';
  if (v.day > today) return 'The transplanting date is after today.';
  if (days(today, v.day) > 800) return 'The transplanting date is more than two years ago.';
  if (l.long && !v.cultivar.trim() && !l.now?.row?.cultivar) return 'Write the variety of this row.';
  if (v.plants && !/^[0-9]{1,4}$/.test(v.plants.trim())) return 'The plants are a number up to 9999.';
  return null;
}
// read clearly enough to be ticked without a person's look at each field: crop, variety and date all on the label, no remark, and
// the plants do not say otherwise. A crop told only from the plants is never ticked by itself
export const clear = l => { const r = l.reading || {}; return l.status === 'read' && r.quality === 'ok' && !r.note && !['against', 'left'].includes(plantsSay(l)) && !!r.crop_id && !!r.cultivar && !!r.day; };
// one label a place: the newest photo, and none older than one that is on the planner already (settled: [{zone_id, place, taken_at}])
export function newest(labels, settled = []) {
  const at = new Map(), last = new Map();
  for (const x of settled) { const k = spot(x), n = Date.parse(x.taken_at); if (!(last.get(k) >= n)) last.set(k, n); }
  for (const l of labels.filter(open)) { const k = spot(l), n = Date.parse(l.at), o = at.get(k); if (!(last.get(k) > n) && (!o || n > Date.parse(o.at))) at.set(k, l); }
  return new Set([...at.values()].map(l => l.id));
}
// What Undo cannot take back, in words, or null: a planting already on the plan is confirmed by the label, a vine bay is planted for the first time.
// plans: what is planned there from today on ([{crop_id, day}]), as app.crop_label_apply looks for it: three weeks round the label's day
export function forGood(l, v, plans, today) {
  const h = had(l, v), near = plans.filter(p => p.day >= today && v.day && Math.abs(days(p.day, v.day)) <= 21).sort((a, b) => (b.crop_id === v.crop) - (a.crop_id === v.crop) || Math.abs(days(a.day, v.day)) - Math.abs(days(b.day, v.day)))[0];
  if (l.long) return !standing(l).length || !standing(l)[0].planted ? 'The whole bay is written as planted: Undo is on the planner, not here.' : null;
  return near && near.crop_id === v.crop && (!h || modeOf(l, v) === 'new') ? 'It is taken as the planting already planned there: Undo is on the planner, not here.' : null;
}
// The state of a label when the list is read again. Untouched: proposed afresh. Typed in: the values stay, the tick does not, since what
// it was given on has moved. `auto`: may be ticked without a person's look
export function carry(old, l, auto) {
  if (!old || old.reset || !old.v.touched) { const tick = auto && old?.said !== false; return { v: start(l), said: old?.said ?? null, tick, moved: !!old?.tick && !tick && !old.reset }; }
  const v = { ...old.v }; if (!l.long && !standing(l).some(c => c.plan_id === v.plan)) { v.plan = start(l).plan; v.mode = null; }
  return { v, said: null, tick: false, moved: old.tick };
}
// field → true where the new value is not the planner's
export function differs(l, v) {
  const h = had(l, v), r = h && !h.none ? h : null;
  return { crop: !!v.crop && v.crop !== h?.crop_id, cultivar: !!v.cultivar.trim() && !same(v.cultivar, r?.cultivar), day: !!v.day && v.day !== r?.day, plants: !!v.plants && Number(v.plants) !== Number(r?.plants || 0) };
}
export function told(l, v) {
  const h = had(l, v), d = differs(l, v), m = modeOf(l, v);
  if (!h || h.none) return l.long ? 'This row is not written down yet: it is added.' : 'Nothing is written there: it is added as planted.';
  if (!h.planted) return v.crop && v.crop !== h.crop_id ? `${h.name} was planned there: it is changed to this crop, planted that day.` : 'It was planned: it is confirmed as planted that day.';
  if (m === 'new') return l.long ? 'The row was planted again: what stood there stays in its note.' : 'Other plants took its place: the old batch is closed.';
  return Object.values(d).some(Boolean) ? 'The same plants: the planner had them wrong.' : h.estimated ? 'The same as the planner: its date is confirmed.' : 'The same as the planner.';
}
// what crop_label_apply is sent; `seen` is the planner as it was on the screen, so that a change made meanwhile is refused
export const sendOf = (l, v) => ({ id: l.id, mode: modeOf(l, v), crop_id: v.crop, cultivar: v.cultivar.trim() || null, day: v.day,
  ...(l.long ? { plants: v.plants.trim() || null, seen: l.now?.row || null } : { plan_id: v.plan, seen: standing(l) }) });

// when a photo was taken, by the photo itself (EXIF): a label's date without a year is counted back from it. Null when it does not say
export function shotTime(buf) {
  const d = new DataView(buf);
  if (d.byteLength < 4 || d.getUint16(0) !== 0xFFD8) return null;
  let i = 2;
  while (i + 4 <= d.byteLength) {
    if (d.getUint8(i) !== 0xFF) return null;
    const m = d.getUint8(i + 1), len = d.getUint16(i + 2);
    if (m === 0xDA || m === 0xD9) return null;
    if (m === 0xE1 && i + 18 < d.byteLength && d.getUint32(i + 4) === 0x45786966) {
      const t = i + 10, end = Math.min(d.byteLength, i + 2 + len), le = d.getUint16(t) === 0x4949, u16 = o => d.getUint16(o, le), u32 = o => d.getUint32(o, le);
      const text = (o, n) => { let s = ''; for (let k = 0; k < n && o + k < end; k++) { const c = d.getUint8(o + k); if (!c) break; s += String.fromCharCode(c); } return s; };
      const tags = ifd => { const out = {}; if (ifd < t || ifd + 2 > end) return out;
        for (let k = 0, n = u16(ifd); k < n; k++) { const e = ifd + 2 + k * 12; if (e + 12 > end) break; const type = u16(e + 2), n1 = u32(e + 4);
          if (type === 2) out[u16(e)] = text(n1 <= 4 ? e + 8 : t + u32(e + 8), n1); else if (type === 4 || type === 13) out[u16(e)] = u32(e + 8); }
        return out; };
      if (t + 8 > end) return null;
      const a = tags(t + u32(t + 4)), x = a[0x8769] ? tags(t + a[0x8769]) : {}, q = /^(\d{4}):(\d\d):(\d\d)[ T](\d\d:\d\d:\d\d)/.exec(x[0x9003] || x[0x9004] || a[0x0132] || '');
      if (!q || q[1] === '0000') return null;
      const off = [x[0x9011], x[0x9010]].find(z => /^[+-]\d\d:\d\d$/.test(z || '')) || '+02:00', ms = Date.parse(`${q[1]}-${q[2]}-${q[3]}T${q[4]}${off}`);
      return Number.isNaN(ms) ? null : ms;
    }
    i += 2 + len;
  }
  return null;
}
