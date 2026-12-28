// ═══════════════════════════════════════════════════════════════════════════
// Where a block pasted from a spreadsheet goes in the day's grid (farmlog-forms.js, 28 Dec 2026). No screen here: text in, cells out.
//
//   placeBlock(text, rows, at, col) → { puts: [{ row, col, value }], missed: [words], left }
//     rows: the grid's lines, { cultivar, crop, code, bay, alone, done }    col: 0 kg, 1 pieces, 2 rejects kg
//     at, col: the cell it was pasted in — for a block of numbers alone, which fills down and across from there
//     missed: lines that were not placed        left: figures whose column is not on the grid
//
// Never a guess: a line that names a bay goes into that bay or nowhere, two lines for one row are said, an empty cell keeps
// its place, and a line whose columns cannot be told is left out.
// ═══════════════════════════════════════════════════════════════════════════
const cells = text => text.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map(l => l.split('\t').map(c => c.trim()));
const plain = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '');
const isNum = c => /^-?[\d.,\s\u00a0\u202f]*\d[\d.,\s\u00a0\u202f]*(kg)?$/i.test(c);
const bayNo = s => (String(s || '').trim().match(/^(?:zone|bay|z)[\s._-]*0*(\d+)(?![a-z0-9])/i) || [])[1] || null;
// a heading's word → the grid's column, 'bay', or null
const HEAD = [[/reject|waste|discard/i, 2], [/^(total\s+)?(kg|kgs|kilos?|weight(\s*\(?kg\)?)?|harvest(ed)?\s*\(?kg\)?)$/i, 0], [/^(pcs|pieces|units?|qty|quantity|count|number of pieces|no\.? of pieces)$/i, 1], [/^(bay|zone)s?$/i, 'bay']];
const headOf = c => (/reject|waste|discard/i.test(c) && /pcs|pieces|units|count|qty|%/i.test(c) ? null : HEAD.find(([re]) => re.test(c))?.[1] ?? null);

export function placeBlock(text, rows, at = 0, col = 0) {
  const puts = [], missed = [], taken = new Set();
  let block = cells(text), left = 0, map = null;

  // a heading says which column is which
  const h = block.findIndex(l => l.some(Boolean));
  if (h >= 0 && !block[h].some(isNum)) {
    const m = block[h].map(headOf);
    if (m.some(x => typeof x === 'number')) {
      const twice = [0, 1, 2].some(k => m.filter(x => x === k).length > 1);
      if (!twice) map = m;
    }
    if (m.some(x => x !== null)) block = block.slice(h + 1);
  }

  // without one: the figures start after the last word that stands before a figure, on the same column for the whole block
  const shape = line => {
    const word = line.map((c, i) => (c && !isNum(c) ? i : -1)).filter(i => i >= 0), num = line.map((c, i) => (isNum(c) ? i : -1)).filter(i => i >= 0);
    if (!word.length) return { words: [], start: 0 };
    const before = word.filter(i => num.some(j => j > i)), last = before.length ? before[before.length - 1] : -1;
    if (last < 0) return { words: line.filter(c => c && !isNum(c)), start: -1, bare: !num.length, lost: !!num.length };
    return { words: line.slice(0, last + 1).filter(Boolean), start: last + 1, first: num.find(j => j > last), lost: num.some(j => j > before[0] && j < last) };
  };
  const shapes = block.map(shape), edge = Math.max(0, ...shapes.map(s => s.start));
  const named = map ? true : shapes.some(s => s.words.length);

  const put = (row, nums, from) => {
    nums.forEach((v, j) => { if (!v) return; if (from + j > 2) { if (isNum(v)) left++; return; } puts.push({ row, col: from + j, value: v }); });
    taken.add(row);
  };
  block.forEach((line, i) => {
    if (!line.some(Boolean)) { if (!named) at++; return; }
    const say = line.filter(c => c && !isNum(c)).join(' ') || line.filter(Boolean).join(' ');
    let words, nums, bay = null;
    if (map) {
      nums = [0, 1, 2].map(k => { const j = map.indexOf(k); return j < 0 ? '' : line[j] || ''; });
      words = line.filter((c, j) => c && typeof map[j] !== 'number' && map[j] !== 'bay');
      const b = map.indexOf('bay'); if (b >= 0 && line[b]) bay = /^\d+$/.test(line[b]) ? `Zone ${line[b]}` : line[b];
      left += line.filter((c, j) => c && isNum(c) && map[j] === null).length;
      if (!nums.some(Boolean)) return;
    } else {
      const s = shapes[i];
      if (s.bare) return;                                                        // words alone: a title
      if (s.lost) { missed.push(say); return; }
      if (!s.words.length) {
        if (named) { missed.push(say); return; }                                 // a total under the names, or a line that lost its name
        if (!rows[at] || rows[at].done) missed.push(say); else put(at, line, col);
        at++; return;
      }
      const start = s.first < edge ? s.start : edge;
      words = s.words; nums = line.slice(start);
    }
    const w = words.map(plain), all = bay ? [...words, bay] : words;
    // the bay it names: only that bay may take it, and a bay that is not on the grid takes nothing
    const here = r => [plain(r.code), plain(r.bay)].filter(Boolean), nos = r => [bayNo(r.code), bayNo(r.bay)];
    const naming = all.filter(q => bayNo(q) || q === bay || rows.some(r => here(r).includes(plain(q))));
    const inBay = r => naming.every(q => here(r).includes(plain(q)) || (bayNo(q) && nos(r).includes(bayNo(q))));
    const hits = rows.map((r, x) => {
      const cv = plain(r.cultivar), byCv = !!cv && w.includes(cv), byCrop = w.includes(plain(r.crop));
      return { x, n: (byCv ? 2 : 0) + (byCrop ? 1 : 0), ok: !r.done && inBay(r) && (byCv || (byCrop && (r.alone || !cv))) };
    }).filter(q => q.ok).sort((a, b) => b.n - a.n);
    if (!hits.length || (hits[1] && hits[1].n === hits[0].n)) { missed.push(bay && !say.includes(bay) ? `${bay} ${say}` : say); return; }
    if (taken.has(hits[0].x)) { missed.push(`${say} (twice)`); return; }
    put(hits[0].x, nums, 0);
  });
  return { puts, missed, left };
}
