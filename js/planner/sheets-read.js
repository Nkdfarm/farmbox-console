// The farm's own sheets, read into records and compared with Naked Heart (31 Dec 2026, until everything is written here).
// No screen and no request in this file: node tests it (scripts/check-sheets.mjs). The page is sheets.js.
//
//   readBooks(books, code, today) → { harvest, spray, planting, other, kinds }     books: [[{ sheet, data: [[cell]] }]]
//   compare(read, have, { from }) → { items, known }
//
// An item: { kind, what: 'new' | 'changed' | 'ask', day, title, sub, notes: [], send?, was? }. `send` is what the door takes
// (log_harvest, log_treatment, log_planting). 'ask' has something only a person knows: `needs: 'day'`, or no send at all.
//
// Never a guess about a day, a crop or a bay: what cannot be read is said. A figure Naked Heart has otherwise is a
// 'changed', which the page leaves unticked (`on`: what is ticked at first) — somebody may have corrected it there.

const plain = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '');
const words = s => String(s ?? '').replace(/\s+/g, ' ').trim();
const cap = s => { const t = words(s).toLowerCase(); return t && t[0].toUpperCase() + t.slice(1); };
// CRISPY SAN → Crispy San; a breeder's code before its number stays as it is: SPS 2439
const name = s => words(s).split(' ').map((w, i, a) => (/^[A-Z]{2,4}$/.test(w) && /^\d/.test(a[i + 1] || '') ? w : w.toLowerCase().replace(/(^|-)[a-z]/g, m => m.toUpperCase()))).join(' ');
const r3 = n => Math.round(n * 1000) / 1000;
const meet = (a, b) => a.some(x => b.includes(x)), within = (a, b) => a.every(x => b.includes(x)), sameSet = (a, b) => within(a, b) && within(b, a);
const gap = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5, less = (d, n) => new Date(Date.parse(d) - n * 864e5).toISOString().slice(0, 10);
const namesOf = s => (s.products || []).map(p => plain(p.name));
// eight letters that stand for a text: a reference has at most 80 characters
const short = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0).toString(36); };
const near = (a, b) => Math.abs((a || 0) - (b || 0)) < 0.05;
const kg = n => `${Number(r3(n)).toLocaleString('en-ZA', { maximumFractionDigits: 2 }).replace(/,/g, '.')} kg`;

export function num(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = String(v ?? '').replace(/[\s\u00a0\u202f]/g, '');
  if (!t) return null;
  const n = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? Number(t.replace(/,/g, '')) : Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
// a date cell, 2026-12-28, 28.12.26 or 28/12/2026 (the day first, always) → '2026-12-28'; anything else null
export function day(v) {
  if (v instanceof Date) return isNaN(v) ? null : v.toISOString().slice(0, 10);
  const t = String(v ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:T|$|\s)/), y, mo, d;
  if (m) [, y, mo, d] = m.map(Number);
  else if ((m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})$/))) { [, d, mo, y] = m.map(Number); if (y < 100) y += 2000; }
  else return null;
  const x = new Date(Date.UTC(y, mo - 1, d));
  return y > 2019 && y < 2100 && x.getUTCMonth() === mo - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null;
}
const farmOf = v => (/farm\s*lab/i.test(v) ? 'FL' : /farm\s*box\s*0*1\b/i.test(v) ? 'FB1' : null);

// ── what the sheets call things ──────────────────────────────────────────────
const CROPS = [[/basil/, 'basil-genovese'], [/chive/, 'chives'], [/coriander|cilantro/, 'cilantro'], [/babyspinach|bloomsdale/, 'spinach-bloomsdale'],
  [/spinach|fordhook|chard/, 'chard-bright-lights'],        // the farm's "Spinach" is Fordhook Giant, a Swiss chard
  [/cucumber/, 'cucumber-english'], [/^cos|romaine/, 'lettuce-romaine'], [/^butt/, 'lettuce-butterhead'], [/lettuce/, 'lettuce-leaf'], [/strawberr/, 'strawberry-albion'],
  [/cele?ry|celey/, 'celery'], [/p[ao]kchoi|bokchoy/, 'bok-choy-shanghai'], [/tom[ao]to/, 'tomato-cherry'], [/pepper/, 'pepper-bell'],
  [/oregan/, 'oregano'], [/^sage/, 'sage'], [/thyme/, 'thyme']];
export function cropCode(veg, cultivar) {
  const v = plain(veg);
  if (/^pars/.test(v)) return /curl|moss/.test(plain(cultivar) + v) ? 'curly-parsley' : /ital|flat/.test(plain(cultivar) + v) ? 'parsley-flat' : null;
  return CROPS.find(([re]) => re.test(v))?.[1] ?? null;
}
const CULTIVARS = { senzai: 'Sensei', bouncer: 'IG-2339' };        // Bouncer is the rootstock of the IG-2339 vines
export const cultivar = s => CULTIVARS[plain(s)] || name(s);
const PRODUCTS = [[/^ecc?obb/, 'Eco-Bb'], [/^ecc?[o0]77/, 'Eco-77'], [/^a[bp]?[bp]?s[o0]rpt|^abpsort/, 'Absorpt'], [/^ma[i]?nstay/, 'Mainstay Ca'], [/^realipm|^realmeta|^metarhi/, 'Real Metarhizium 69'],
  [/^bioneem/, 'Bio-Neem'], [/^carbo/, 'Carbology Induce'], [/^delfin/, 'Delfin WG'], [/^serenade/, 'Serenade ASO'], [/^naturafend/, 'NaturaFend 550 SP'],
  [/^karate/, 'Karate Zeon 10 CS'], [/^ecobait/, 'Eco-Bait'], [/^rhizovital/, 'RhizoVital 42'], [/^patron/, 'Patron 75 WP']];
export const product = s => PRODUCTS.find(([re]) => re.test(plain(s)))?.[1] || words(s);

// where a section or a zone is; a mixed section has no one zone
const BAYS = { FB1: { 1: ['Z1', 'Z2', 'Z3', 'Z4'], 2: ['Z5', 'Z6', 'Z7'], 3: ['Z8'] } };
const GROWS = { FB1: [[/pepper/i, ['Z5']], [/cucumber/i, ['Z6']], [/tom[ao]to/i, ['Z7']], [/strawberr/i, ['Z8']], [/\bveg|herb|lettuce/i, ['Z1', 'Z2', 'Z3', 'Z4']]],
  FL: [[/vine|cucumber|snack|(^|[^a-z])tomato/i, ['Z1']], [/ngs/i, ['Z2']], [/nft/i, ['Z3']], [/ebonflow|ebf/i, ['Z4']]] };
const nos = s => [...new Set((String(s ?? '').match(/\d+/g) || []).map(Number))];
const grown = (farm, text) => GROWS[farm].filter(([re]) => re.test(text)).map(([, z]) => z);
function placeOf(farm, where, crops, notes) {
  const all = nos(where), out = new Set();
  if (farm === 'FL') { all.filter(n => n >= 1 && n <= 4).forEach(n => out.add('Z' + n)); return [...out].sort(); }
  const by = grown(farm, crops), odd = all.filter(n => !BAYS.FB1[n]);
  if (odd.length) { notes.push(`There is no section ${odd.join(', ')}: the crops named say where.`); by.flat().forEach(z => out.add(z)); }
  // a section with a crop of it named: that bay only; none named: the whole section
  all.filter(n => BAYS.FB1[n]).forEach(n => { const mine = BAYS.FB1[n], said = by.flat().filter(z => mine.includes(z)); (said.length ? said : mine).forEach(z => out.add(z)); });
  return [...out].sort();
}

// ── the doses: "BOLLDEX 13ml/13L, ABPSORT1ml/10L" ────────────────────────────
// All to one tank, the largest that is named (13 L). A dose with no litres is the dose of the tank.
export function doses(names, rates, volume) {
  const list = String(names ?? '').split(',').map(words).filter(Boolean).map(product);
  const parts = String(rates ?? '').replace(/\b69\.(?=\d)/g, '69 ').split(/,(?!\d)/).map(words).filter(Boolean).map(t => {
    const m = t.match(/^(.*?)(\d+(?:[.,]\d+)?)\s*(mls?|kgs?|gr?|grams?|lt?|litres?)(?![a-z])(?:\s*(?:\/|per)\s*(\d+(?:[.,]\d+)?)?\s*(litres?|lt?|ha|kg|m2|[a-z]+)(?![a-z]))?\s*(.*)$/i);
    // "/13L" and "/L" are doses of the water; "/ha" and "/kg" are not, and say nothing about a tank
    return m && { name: product(m[1] || m[6]), dose: num(m[2]), unit: /^ml/i.test(m[3]) ? 'ml' : /^k/i.test(m[3]) ? 'kg' : /^g/i.test(m[3]) ? 'g' : 'L', per: m[5] && /^l/i.test(m[5]) ? num(m[4]) ?? 1 : null, odd: !!m[5] && !/^l/i.test(m[5]) };
  }).filter(p => p && p.name);
  const tank = Math.max(0, ...parts.map(p => (p.per > 1 ? p.per : 0))) || num(String(volume ?? '').match(/^\s*(\d+(?:[.,]\d+)?)\s*l/i)?.[1]) || null;
  const same = (a, b) => plain(a) === plain(b);
  const out = (list.length ? list : parts.map(p => p.name)).filter((n, i, a) => a.findIndex(x => same(x, n)) === i).map(n => {
    const p = parts.find(q => same(q.name, n));
    return p && !p.odd && !(p.per === 1 && !tank) ? { name: n, dose: r3(p.per && tank ? p.dose * tank / p.per : p.dose), unit: p.unit } : { name: n };
  });
  return { products: out, tank_l: tank };
}

// ── the sheets, known by their headings (never by the file's name) ───────────
const COLS = {
  harvest: { day: /^harvest ?date/, area: /^area/, section: /^section/, veg: /^vegetable/, cultivar: /^cultivar/, length: /length|randolph/, gram: /^weigh?th? in g/, units: /^harvest \(?units/, total: /^total harvest/,
    rejected: /^units rejected/, rejGram: /^ave/, waste: /^waste/, remarks: /^remark/ },
  ops: { day: /^date/, farm: /^block/, where: /^number/, who: /^(operator|name|responsible|person)/, action: /^action/, crops: /^produce/, names: /^chemical/, rates: /^rate/, no: /^tracking/, reason: /^reason/ },
  prog: { day: /^date/, farm: /^farm/, crops: /^vegetable/, reason: /^pest/, names: /^type spray/, volume: /^volume/, rates: /^dosage/, who: /^operator/, remarks: /^remark/ },
  plant: { day: /^date plant/, bay: /^bay/, row: /^row/, cultivar: /^cultivar/, plants: /^plants/, trellis: /^trellis/ },
};
const NEED = { harvest: ['day', 'veg', 'total'], ops: ['day', 'farm', 'action', 'names'], prog: ['day', 'farm', 'names', 'rates'], plant: ['day', 'bay', 'row', 'plants'] };
function table(sheet) {
  for (let i = 0; i < Math.min(8, sheet.data?.length || 0); i++) {
    const heads = sheet.data[i].map(c => words(c).toLowerCase());
    for (const [kind, cols] of Object.entries(COLS)) {
      const at = Object.fromEntries(Object.entries(cols).map(([k, re]) => [k, heads.findIndex(h => re.test(h))]));
      if (NEED[kind].some(k => at[k] < 0)) continue;
      const rows = sheet.data.slice(i + 1).map((r, j) => ({ n: i + j + 2, raw: r, ...Object.fromEntries(Object.entries(at).map(([k, x]) => [k, x < 0 ? null : r[x] ?? null])) }));
      return { kind, rows, tab: sheet.sheet };
    }
  }
  return null;
}

const sum = (l, f) => l.reduce((a, x) => a + Number(f(x) || 0), 0);
// The harvest sheet: a block a crop, closed by TOTAL. The day, the farm and the crop are written on the block's first line only.
function harvests(rows) {
  const blocks = []; let b = [];
  for (const r of rows) {
    if (r.raw.some(c => /^\s*total\s*$/i.test(String(c ?? '')))) { if (b.length) blocks.push({ rows: b, total: r }); b = []; continue; }
    if (r.raw.every(c => c === null || c === '')) continue;
    // no TOTAL written between two; the same day and crop again is the next cultivar of the same picking (FarmLab writes the day on every line)
    const top = b[0]; if (top && day(r.day) && words(r.veg) && (day(r.day) !== day(top.day) || cropCode(r.veg, r.cultivar) !== cropCode(top.veg, top.cultivar))) { blocks.push({ rows: b, total: null }); b = []; }
    b.push(r);
  }
  if (b.length) blocks.push({ rows: b, total: null });
  const known = blocks.flatMap(x => x.rows).map(r => farmOf(r.area)).filter(Boolean), usual = known.filter(f => f === 'FB1').length * 2 >= known.length ? 'FB1' : 'FL';
  const out = [];
  let last = null;
  for (const { rows: rs, total } of blocks) {
    let d = null, badDay = null, farm = null, section = null, veg = null; const mine = [];
    for (const r of rs) {
      if (words(r.day)) { d = day(r.day); if (!d) badDay = words(r.day); }
      farm = farmOf(r.area) || farm; section = words(r.section) || section;
      const newVeg = words(r.veg); veg = newVeg || veg;
      const gram = num(r.gram), units = num(r.units), said = num(r.total), g = said ?? (gram && units ? gram * units : 0);
      const waste = num(r.waste) ?? (num(r.rejected) && num(r.rejGram) ? num(r.rejected) * num(r.rejGram) : null), each = units > 0 ? g / units : null;
      if (!g && !waste) continue;
      const notes = [];
      if (said && gram && units && gram >= 20 && Math.abs(gram * units / said - 1) > 0.05) notes.push(`Row ${r.n}: ${units} × ${gram} g is not the total written, ${kg(said / 1000)}.`);
      // 1 kg and more apiece is a crate or a bag, not a piece
      const line = { n: r.n, kg: r3(g / 1000), waste: waste ? r3(waste / 1000) : null, pieces: each && each < 1000 ? Math.round(units) : null, cultivar: words(r.cultivar) ? cultivar(r.cultivar) : null, length: num(r.length) };
      const code = cropCode(veg, r.cultivar), at = mine.find(m => m.code === code && m.veg === veg && line.cultivar && m.lines.every(l => l.cultivar));
      if (at) { at.lines.push(line); at.notes.push(...notes); } else mine.push({ code, veg, lines: [line], notes });
    }
    const tw = total && (num(total.waste) ?? (num(total.rejected) && num(total.rejGram) ? num(total.rejected) * num(total.rejGram) : null));
    const oneCrop = mine.every(m => m.code === mine[0].code), tells = mine.some(m => m.lines.some(l => l.waste));
    if (tw && !tells && mine.length && !oneCrop) mine[0].notes.push(`The TOTAL line has ${kg(tw / 1000)} waste, of which crop is not written.`);
    for (const m of mine) {
      const w = m.lines.reduce((a, l) => a + (l.waste || 0), 0) || (tw && !tells && oneCrop && m === mine[0] ? tw / 1000 : 0);
      const o = { day: d, badDay, after: last, farm: farm || usual, section, code: m.code, veg: m.veg, kg: r3(m.lines.reduce((a, l) => a + l.kg, 0)), waste: w ? r3(w) : null,
        pieces: m.lines.every(l => l.pieces) ? m.lines.reduce((a, l) => a + l.pieces, 0) : null,
        lines: m.lines.filter(l => l.cultivar && l.kg > 0).map(l => ({ cultivar: l.cultivar, kg: l.kg, pieces: l.pieces, length_cm: l.length })), rows: m.lines.map(l => l.n), notes: m.notes };
      out.push(o);
    }
    if (d) last = d;
  }
  return out;
}

const NOT_SPRAY = /fertigat/i;
function sprays(rows, prog) {
  const out = [];
  for (const r of rows) {
    const farm = farmOf(r.farm), action = words(r.action);
    if (!words(r.names) || NOT_SPRAY.test(action) || (!farm && !day(r.day))) continue;
    const notes = [], text = `${words(r.crops)} ${prog ? words(r.remarks) : ''}`;
    let zones = [];
    if (farm && prog) { const by = grown(farm, farm === 'FL' ? text : words(r.crops)); zones = [...new Set(by.flat())].sort(); if (farm === 'FL') zones = zones.length ? zones : []; }
    else if (farm) zones = placeOf(farm, r.where, words(r.crops), notes);
    const { products, tank_l } = doses(r.names, r.rates, r.volume);
    out.push({ day: day(r.day), badDay: day(r.day) ? null : words(r.day), farm, zones, products, tank_l, method: /dr[ae]nch/i.test(action) ? 'drench' : /broadcast|bait/i.test(action + (prog ? words(r.volume) : '')) ? 'bait' : 'spray',
      reason: cap(String(r.reason ?? '').replace(/\s*,\s*/g, ', ')), operator: words(r.who) && words(r.who).length < 40 ? name(r.who) : null, no: words(r.no) || null, rows: [r.n], prog, notes });
  }
  return out;
}

const bayOf = (v, tab) => { const n = nos(v)[0], fl = /zone/i.test(String(v)) || farmOf(tab) === 'FL'; return n ? { farm: fl ? 'FL' : 'FB1', zone: 'Z' + n } : null; };
function plantings(rows, tab) {
  const out = new Map();
  for (const r of rows) {
    const at = bayOf(r.bay, tab), no = num(r.row), plants = num(r.plants);
    if (!at || !no || !plants || !words(r.cultivar)) continue;
    const k = at.farm + at.zone; if (!out.has(k)) out.set(k, { ...at, rows: [], notes: [] });
    const [a, ...b] = words(r.cultivar).split('/'), o = out.get(k), d = day(r.day);
    if (!d && words(r.day)) o.notes.push(`Row ${no}: the day “${words(r.day)}” cannot be read.`);
    o.rows.push({ row_no: no, cultivar: cultivar(b.length ? b.join('/') : a), plants: Math.round(plants), planted_on: d, trellised_on: day(r.trellis) });
  }
  return [...out.values()];
}

export function readBooks(books, code) {
  const all = { harvest: [], spray: [], planting: [] }, kinds = new Set();
  for (const book of books) for (const sheet of book) {
    const t = table(sheet); if (!t) continue;
    kinds.add(t.kind);
    if (t.kind === 'harvest') all.harvest.push(...harvests(t.rows));
    else if (t.kind === 'plant') all.planting.push(...plantings(t.rows, t.tab));
    else all.spray.push(...sprays(t.rows, t.kind === 'prog'));
  }
  // Greenhouse Operations is the register: a line of the Spraying Program is left out in the bays where the register has a spray of that day with a
  // product of it (the two do not always name all the same), and the page says which were. Anything less sure is shown, unticked
  const reg = all.spray.filter(s => !s.prog && s.day), aside = [];
  all.spray = all.spray.filter(s => {
    if (!s.prog || !s.day) return true;
    const near3 = reg.filter(q => q.farm === s.farm && gap(q.day, s.day) <= 3 && meet(q.zones, s.zones)), that = near3.filter(q => q.day === s.day && meet(namesOf(q), namesOf(s)));
    if (that.length) {
      const over = s.zones.filter(z => !that.some(q => q.zones.includes(z)));
      if (s.farm === code && !that.some(q => sameSet(namesOf(q), namesOf(s)))) aside.push({ day: s.day, rows: s.rows, names: s.products.map(p => p.name), reg: that[0].products.map(p => p.name) });
      if (!over.length) return false;
      s.zones = over; s.near = that[0]; return true;            // the bays the register does not name
    }
    s.near = near3.find(q => q.day === s.day || sameSet(namesOf(q), namesOf(s)));
    return true;
  });
  const mine = x => x.farm === code || !x.farm, other = {};
  for (const k of Object.keys(all)) { other[k] = all[k].filter(x => !mine(x)); all[k] = all[k].filter(mine); }
  return { ...all, other, aside, kinds: [...kinds] };
}

// ── against what Naked Heart has ─────────────────────────────────────────────
// have: { farm_id, today, zones: [{id, code}], crops: Map code → {id, name}, products: [{id, name}], harvest, spray, planting (farm_log's) }
export const MARGIN = 15;      // the days before `from` that `have` must hold too
export function compare(read, have, { from }) {
  const items = [], known = { harvest: 0, spray: 0, planting: 0 }, zone = c => have.zones.find(z => z.code === c)?.id;
  const rowsSay = r => `row${r.length > 1 ? 's' : ''} ${r.join(', ')}`;

  // harvests: the same day and crop; the exact ones first, so that a corrected one is not taken for a second picking
  const left = have.harvest.map(h => ({ ...h, code: [...have.crops].find(([, c]) => c.id === h.crop_id)?.[0] })), take = i => left.splice(i, 1)[0];
  const lineOf = (h, l) => (h.lines || []).find(x => plain(x.cultivar) === plain(l.cultivar));
  const equal = (s, h) => near(s.kg, h.kg) && (s.waste === null || near(s.waste, h.waste_kg)) && (!s.pieces || s.pieces === h.pieces)
    && !(h.lines?.length > 1 && s.lines.length > 1 && s.lines.some(l => !lineOf(h, l) || !near(lineOf(h, l).kg, l.kg)));     // one cultivar spelt otherwise is no difference
  // the fortnight before is compared as well and not shown: its records are taken by their own lines, not by a later one
  let todo = read.harvest.filter(s => s.day ? s.day >= less(from, MARGIN) : !s.after || s.after >= from);
  // more than a week older than the newest record: left unticked, it may have been removed or moved here
  const old = (d, list) => { const top = list.map(x => x.day).sort().at(-1); return !!top && d < less(top, 7); }, OLD = 'Older than what is already here: left unticked, it may have been removed or moved to another day in Naked Heart.';
  todo = todo.filter(s => { const i = s.day ? left.findIndex(h => h.day === s.day && h.code === s.code && equal(s, h)) : -1; if (i < 0) return true; take(i); known.harvest++; return false; });
  // a line without its day that is already here under one: the same picking, not a new one
  todo = todo.filter(s => { const i = !s.day ? left.findIndex(h => h.day >= (s.after || from) && h.code === s.code && near(s.kg, h.kg)) : -1; if (i < 0) return true; take(i); known.harvest++; return false; });
  // What is left of one day and crop. Several blocks may stand in one record here (the first import joined them), or a block in several records.
  const part = (l, want) => { for (let m = 1; m < 1 << Math.min(l.length, 10); m++) { const some = l.filter((x, i) => m >> i & 1); if (some.length > 1 && near(sum(some, x => x.kg), want)) return some; } return null; };
  const doubt = new Set();
  for (const [d, code] of new Map(todo.filter(s => s.day).map(s => [s.day + s.code, [s.day, s.code]])).values()) {
    const ours = () => left.filter(h => h.day === d && h.code === code), theirs = () => todo.filter(s => s.day === d && s.code === code);
    for (const h of ours()) { const some = part(theirs(), h.kg); if (some) { take(left.indexOf(h)); todo = todo.filter(x => !some.includes(x)); known.harvest++; } }
    for (const s of theirs()) { const some = part(ours(), s.kg); if (some) { some.forEach(h => take(left.indexOf(h))); todo = todo.filter(x => x !== s); known.harvest++; } }
    const o = ours(), l = theirs();
    if (o.length > l.length && l.length) {
      o.forEach(h => take(left.indexOf(h))); todo = todo.filter(x => !l.includes(x));
      if (d >= from) items.push({ kind: 'harvest', what: 'ask', day: d, title: have.crops.get(code)?.name || l[0].veg, sub: l.map(x => kg(x.kg)).join(', '), from: rowsSay(l.flatMap(x => x.rows)), notes: [`Naked Heart has ${o.length} more harvests that day, ${kg(sum(o, h => h.kg))} together: correct them on the Farm log.`] });
    } else if (o.length && l.length > o.length) l.forEach(x => doubt.add(x));       // another figure here, and more lines there: a person says which is which
  }
  for (const s of todo) {
    if (s.day && s.day < from) { const i = left.findIndex(h => h.day === s.day && h.code === s.code); if (i >= 0) take(i); continue; }
    const c = have.crops.get(s.code), place = s.farm === 'FL' ? (nos(s.section)[0] ? 'Z' + nos(s.section)[0] : null) : { 'cucumber-english': 'Z6', 'tomato-cherry': 'Z7', 'pepper-bell': 'Z5', 'strawberry-albion': 'Z8' }[s.code] || null;
    const it = { kind: 'harvest', what: 'new', day: s.day, title: c?.name || s.veg || 'A line without a crop', sub: [kg(s.kg), s.pieces && `${s.pieces} pieces`, s.waste && `${kg(s.waste)} waste`, ...(s.lines.length > 1 ? [s.lines.map(l => `${l.cultivar} ${kg(l.kg)}`).join(', ')] : [])].filter(Boolean).join(' · '), from: rowsSay(s.rows), notes: [...s.notes] };
    items.push(it);
    if (!c) { it.what = 'ask'; it.notes.push('Naked Heart does not know this crop: write it on the Farm log.'); continue; }
    if (s.day > have.today) { it.what = 'ask'; it.notes.push('This day is still to come: correct it on the sheet.'); continue; }
    it.send = { farm_id: have.farm_id, crop_id: c.id, ...(place && zone(place) ? { zone_id: zone(place) } : {}), day: s.day, kg: s.kg, waste_kg: s.waste, pieces: s.pieces, weight_source: 'average', lines: s.lines };
    // the second picking of the same weight on one day has a reference of its own
    it.ref = (d, k) => `sheet-h-${s.code}-${s.kg}-${k}-${d}`; it.on = !doubt.has(s) && !old(s.day || have.today, have.harvest);
    // the same day, the nearest weight; or the very same picking under a day close by, corrected on one side since
    const there = !s.day ? [] : left.filter(h => h.code === s.code && (h.day === s.day || (gap(h.day, s.day) <= 10 && equal(s, h))));
    const i = left.indexOf(there.sort((a, b) => gap(a.day, s.day) - gap(b.day, s.day) || Math.abs(a.kg - s.kg) - Math.abs(b.kg - s.kg))[0]);
    if (i >= 0) {
      const h = take(i); it.what = 'changed';
      it.was = [h.day !== s.day && h.day, kg(h.kg), h.pieces && `${h.pieces} pieces`, h.waste_kg && `${kg(h.waste_kg)} waste`, ...(near(h.kg, s.kg) && h.lines?.length > 1 ? [h.lines.map(l => `${l.cultivar} ${kg(l.kg)}`).join(', ')] : [])].filter(Boolean).join(' · ');
      const { farm_id, crop_id, zone_id, ...send } = it.send;
      // what the sheet does not say stays as it is
      it.send = { ...send, id: h.id, waste_kg: s.waste ?? h.waste_kg, pieces: s.pieces ?? h.pieces, lines: s.lines.length ? s.lines : (near(h.kg, s.kg) ? h.lines : []) || [], weight_source: near(h.kg, s.kg) && h.weight_source ? h.weight_source : 'average' };
    } else if (!s.day) { it.what = 'ask'; it.needs = 'day'; it.after = s.after; it.notes.push(s.badDay ? `The day “${s.badDay}” cannot be read.` : 'No day on the sheet: choose it.'); }
    else if (doubt.has(s)) it.notes.push('Naked Heart has another figure for this crop that day: tick this one only if it is not a part of it.');
    else if (!it.on) it.notes.push(OLD);
    if (it.needs) it.code = s.code;
  }
  // a line without a day, and a record of that crop no line of the sheet explains: it may be that picking, corrected on the sheet since. Said, and not ticked by its day
  for (const it of items.filter(i => i.kind === 'harvest' && i.needs)) {
    const may = left.filter(h => h.code === it.code && h.day >= (it.after || from));
    if (may.length) { it.unsure = true; it.notes.push(`Naked Heart has ${may.map(h => `${kg(h.kg)} on ${h.day}`).join(', ')}, which is not on the sheet: if it is this picking, correct it on the Farm log; choose a day and tick this one only if it is another.`); }
  }

  // sprays: the same day, the same products, in bays that were sprayed with them. One that is only partly the same is shown, never hidden
  const kept = [], bays = (f, z) => `${f === 'FL' ? 'Zone' : 'Bay'}${z.length > 1 ? 's' : ''} ${z.map(x => x.slice(1)).join(', ')}`;
  for (const s of read.spray) {
    if (s.day && s.day < from) continue;
    s.products = s.products.map(p => ({ ...p, name: have.products.find(x => plain(x.name) === plain(p.name))?.name || p.name }));
    const ids = s.zones.map(zone).filter(Boolean), names = s.products.map(p => plain(p.name));
    const same = x => x.day === s.day && within(s.zones, x.zones) && s.zones.length && sameSet(x.names, names) && (s.prog || !x.method || x.method === s.method), partly = x => x.day === s.day && meet(x.zones, s.zones) && meet(x.names, names);
    const here = have.spray.map(t => ({ day: t.day, zones: t.zones || [], names: namesOf(t), method: t.method, t }));
    if (s.day && here.some(same)) { known.spray++; continue; }
    const twice = s.day && kept.find(same), like = s.day && here.find(partly);
    if (twice) { twice.it.notes.push(`Written twice (${rowsSay(s.rows)}): kept once.`); continue; }
    const it = { kind: 'spray', what: 'new', day: s.day, title: s.products.map(p => p.name).join(', ') || 'A line without a product', from: `${s.prog ? 'Spraying Program, ' : ''}${rowsSay(s.rows)}`, notes: [...s.notes],
      sub: [s.zones.length ? bays(s.farm, s.zones) : null, s.products.filter(p => p.dose).map(p => `${p.name} ${p.dose} ${p.unit}`).join(', '), s.tank_l && `a tank of ${s.tank_l} L`].filter(Boolean).join(' · ') };
    items.push(it); kept.push({ it, day: s.day, zones: s.zones, names, method: s.method });
    const ask = !s.farm ? 'The farm is not written.' : !s.day ? (s.badDay ? `The day “${s.badDay}” cannot be read.` : null) : s.day > have.today ? 'This day is still to come: correct it on the sheet.' : null;
    if (!ids.length) it.notes.push('Which bays were sprayed cannot be read: write it on the Farm log.');
    if (ask) it.notes.push(ask);
    if (ask || !ids.length || !s.products.length) { it.what = 'ask'; continue; }
    const products = s.products.map(p => { const q = have.products.find(x => plain(x.name) === plain(p.name)); if (!q) it.notes.push(`${p.name} is not in the product list: its withholding days are not known.`); if (!p.dose) it.notes.push(`${p.name}: no dose on the sheet.`); return { ...p, ...(q ? { product_id: q.id, name: q.name } : {}) }; });
    it.send = { farm_id: have.farm_id, day: s.day, zone_ids: ids, method: s.method, tank_l: s.tank_l, products, operator: s.operator, reason: s.reason, note: `From the ${s.prog ? 'Spraying Program' : 'Greenhouse Operations'} sheet, ${s.no || rowsSay(s.rows)}.` };
    it.ref = (d, k) => `sheet-s-${s.zones.join('')}-${short([s.method, ...[...names].sort()].join('+'))}-${k}-${d}`; it.on = !like && !s.near && !old(s.day || have.today, have.spray);
    if (like) it.notes.push(`Naked Heart has a spray of that day in ${bays(s.farm, like.zones.filter(z => s.zones.includes(z)))} (${like.t.method || 'spray'}) with ${like.t.products.map(p => p.name).join(', ')}: tick this one only if it was another.${s.zones.some(z => !like.zones.includes(z)) ? ` ${bays(s.farm, s.zones.filter(z => !like.zones.includes(z)))}: not in that record, correct it on the Farm log.` : ''}`);
    else if (s.near) it.notes.push(`Greenhouse Operations has ${s.near.products.map(p => p.name).join(', ')} on ${s.near.day}, in ${bays(s.farm, s.near.zones)}: tick this one only if it is not that spray.`);
    else if (!it.on && s.day) it.notes.push(OLD);
    if (!s.day) { it.what = 'ask'; it.needs = 'day'; it.notes.push('No day on the sheet: choose it.'); }
  }

  // the rows of a bay
  for (const s of read.planting) {
    const cp = have.planting.find(p => p.zone === s.zone && p.status === 'active' && p.rows?.length), first = s.rows.map(r => r.planted_on).filter(Boolean).sort()[0], bay = s.farm === 'FL' ? s.zone.replace('Z', 'Zone ') : s.zone.replace('Z', 'Bay ');
    const it = { kind: 'planting', what: 'changed', day: first, title: `${bay}: ${[...new Set(s.rows.map(r => r.cultivar))].join(', ')}`, sub: '', from: `${s.rows.length} rows`, notes: [...s.notes] };
    const last = cp && cp.rows.map(r => r.planted_on).filter(Boolean).sort().at(-1);
    if (!cp || (last && first && (Date.parse(first) - Date.parse(last)) / 864e5 > 30)) { it.what = 'ask'; it.sub = `${s.rows.reduce((a, r) => a + r.plants, 0)} plants`; it.notes.push('A new planting: record it on the Farm log, so that its tasks and its harvest days are made.'); items.push(it); continue; }
    const diff = [], rows = cp.rows.map(r => ({ ...r }));
    for (const r of s.rows) {
      const h = rows.find(x => x.row_no === r.row_no);
      if (!h) { diff.push(`row ${r.row_no}: ${r.cultivar}, ${r.plants} plants`); rows.push(r); continue; }
      const d = [];
      if (plain(h.cultivar) !== plain(r.cultivar)) d.push(`${h.cultivar} → ${r.cultivar}`);
      if (h.plants !== r.plants) d.push(`${h.plants} → ${r.plants} plants`);
      if (r.planted_on && h.planted_on !== r.planted_on) d.push(`planted ${h.planted_on || '—'} → ${r.planted_on}`);
      if (r.trellised_on && h.trellised_on !== r.trellised_on) d.push(`trellised ${h.trellised_on || '—'} → ${r.trellised_on}`);
      if (d.length) { diff.push(`row ${r.row_no}: ${d.join(', ')}`); Object.assign(h, r, { planted_on: r.planted_on || h.planted_on, trellised_on: r.trellised_on || h.trellised_on }); }
    }
    if (!diff.length) { known.planting++; continue; }
    it.sub = diff.join(' · '); it.send = { plan_id: cp.plan_id, rows: rows.sort((a, b) => a.row_no - b.row_no) }; items.push(it);
  }
  items.forEach(i => { i.on = i.what === 'new' && i.on !== false; });
  const rank = { new: 0, ask: 1, changed: 2 };
  items.sort((a, b) => rank[a.what] - rank[b.what] || (a.day || '9').localeCompare(b.day || '9'));
  return { items, known };
}
// The record to send once the day is known. Its reference: the same line sent twice from one reading, or from two screens at once, is one record; two like
// lines of one day are two. `used` (reference → its line, or true) starts with the references Naked Heart has: a line read again is known by what it says.
export function sendOf(it, chosen, used = new Map()) {
  if (it.what === 'changed') return it.send;
  const d = it.send.day || chosen; let k = 1;
  while (used.has(it.ref(d, k)) && used.get(it.ref(d, k)) !== it) k++;
  used.set(it.ref(d, k), it);
  return { ...it.send, day: d, client_ref: it.ref(d, k) };
}
