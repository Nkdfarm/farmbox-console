// FarmNet › Irrigation by bay (owner, 24 Dec 2026: "the programs will be put in order of bay … a new program will set a bay and
// not a valve"). Pure: which bay each valve of a centre waters, and the places of the greenhouse in order: 1A, 1B, 2–4, 5 …
// A valve's bay is its link in "Valves and bays" (0288, valve_zones) once a person has confirmed it; until then the number in
// its FarmNet name. Never a guess: a valve with neither has no bay, and the page says so.

// "Zone 2 · NFT · mixed crops", "Zone 2A", "Bay 5" → 2, 2, 5
export const bayOfZone = s => { const m = /(?:zone|bay)\s*0*(\d+)/i.exec(String(s?.zone || '')) || /(?:zone|bay)\s*0*(\d+)/i.exec(String(s?.name || '')); return m ? Number(m[1]) : null; };

const sorted = xs => [...new Set(xs)].sort((a, b) => a - b);
// [2, 3, 4] → "2–4"; [5, 7] → "5+7"
export function bayWord(bays) {
  const xs = sorted(bays), runs = [];
  xs.forEach(n => { const r = runs[runs.length - 1]; if (r && n === r[1] + 1) r[1] = n; else runs.push([n, n]); });
  return runs.map(([a, b]) => (a === b ? String(a) : b === a + 1 ? `${a}+${b}` : `${a}–${b}`)).join('+');
}

// the bay a valve's name says → { word, bays } or null. known: the numbers of the farm's bays. "EBB 1A" → 1A; "Bay 5" → 5; "NFT Bay234" → 2, 3, 4
export function bayInName(name, known) {
  const s = String(name ?? ''), has = n => known.includes(n);
  const half = /(?:^|[^\w])(\d+)([A-F])(?![A-Za-z0-9])/.exec(s);
  if (half && has(Number(half[1]))) return { word: `${Number(half[1])}${half[2].toUpperCase()}`, bays: [Number(half[1])] };
  const m = /bays?\s*((?:\d+\s*(?:[-–,&+]\s*(?=\d))?)+)/i.exec(s);
  if (!m) return null;
  const range = /^(\d+)\s*[-–]\s*(\d+)\s*$/.exec(m[1]);
  let xs = range && Number(range[2]) >= Number(range[1]) && Number(range[2]) - Number(range[1]) < 50
    ? Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, i) => Number(range[1]) + i) : (m[1].match(/\d+/g) || []).map(Number);
  // "234" is 2, 3, 4: only three digits or more that follow one another ("12" may be a bay 12 the layout does not have)
  if (xs.length === 1 && !has(xs[0])) { const ds = String(xs[0]).split('').map(Number); if (ds.length > 2 && ds.every((d, i) => !i || d === ds[i - 1] + 1)) xs = ds; }
  return xs.length && xs.every(has) ? { word: bayWord(xs), bays: sorted(xs) } : null;
}

// The places of a centre → [{ word, bays, valves: [{ sid, src, ff, id, name, group, linked }], use: the valve a new program is given }],
// in the order of the greenhouse. tree: programs.js treeOf's list of valves; params: the programs in full, for the valves they
// name when FarmNet did not give its list; links, systems: valve_zones' (this centre's links).
export function placesOf({ tree, params = [], links = [], systems = [] }) {
  const zone = new Map(systems.map(s => [s.id, bayOfZone(s)])), known = sorted([...zone.values()].filter(n => n !== null));
  if (!known.length) return [];
  const valves = new Map();
  (tree || []).forEach(s => s.valves.forEach(v => valves.set(v.id, { sid: s.sid, src: s.name, ff: s.ff, id: v.id, name: v.name, group: !!v.group })));
  params.forEach(par => (Array.isArray(par?.SRC) ? par.SRC : []).forEach(s => (s?.VAL || []).forEach(v => {
    const id = Number(v?.ID); if (Number.isInteger(id) && !valves.has(id)) valves.set(id, { sid: Number(s.SID), src: String(s.SNM || ''), ff: s.FF !== false, id, name: String(v.NM ?? '').trim(), group: /group$/i.test(String(v.NM ?? '').trim()) });
  })));
  links.forEach(l => { const id = Number(l.valve_id); if (!valves.has(id)) valves.set(id, { sid: null, src: '', ff: false, id, name: String(l.valve_name || ''), group: false }); });
  const all = [...valves.values()], named = new Map(all.map(v => [v.id, bayInName(v.name, known)]));
  // a group whose name has no number ("NFT Group") is the bay of the one valve of its source it is named after ("NFT Bay234")
  all.filter(v => v.group && !named.get(v.id)).forEach(v => {
    const stem = v.name.replace(/\s*group$/i, '').trim().toLowerCase();
    const like = stem ? all.filter(o => !o.group && o.sid === v.sid && named.get(o.id) && o.name.toLowerCase().startsWith(`${stem} `)) : [];
    if (like.length === 1) named.set(v.id, named.get(like[0].id));
  });
  const places = new Map();
  all.forEach(v => {
    const mine = links.filter(l => Number(l.valve_id) === v.id), bays = sorted(mine.map(l => zone.get(l.system_id)).filter(n => n !== null && n !== undefined)), n = named.get(v.id);
    // half a bay (1A) is in the name only: the link says bay 1
    const at = bays.length ? (n && bayWord(n.bays) === bayWord(bays) ? n : { word: bayWord(bays), bays }) : n;
    if (!at) return;
    if (!places.has(at.word)) places.set(at.word, { word: at.word, bays: at.bays, valves: [] });
    places.get(at.word).valves.push({ ...v, linked: mine.length > 0 });
  });
  const out = [...places.values()].sort((a, b) => a.bays[0] - b.bays[0] || a.word.localeCompare(b.word, 'en', { numeric: true }));
  // where a bay has a valve and a group, its programs run the group
  out.forEach(p => { const own = p.valves.filter(v => v.sid !== null); p.use = own.find(v => v.group) || own[0] || null;
    p.name = (p.use || p.valves[0]).name.replace(/\s*group$/i, ''); });
  return out;
}

// where a program stands: { word, bays, at: its rank among the places }, or null when none of its valves has a bay
export function placeOf(places, valves) {
  const mine = places.map((p, at) => ({ p, at })).filter(x => x.p.valves.some(v => valves.includes(v.id)));
  if (!mine.length) return null;
  const halves = mine.length > 1 && mine.some(x => x.p.word !== bayWord(x.p.bays));      // 1A and 1B: "1A+1B", not "1"
  return { word: mine.length === 1 ? mine[0].p.word : halves ? mine.map(x => x.p.word).join('+') : bayWord(mine.flatMap(x => x.p.bays)), bays: sorted(mine.flatMap(x => x.p.bays)), at: mine[0].at };
}

// what is still to confirm: the valves whose bay is read from their name → [{ valve, word, targets: the zones of those bays }]
export function toConfirm(places, systems) {
  return places.flatMap(p => p.valves.filter(v => !v.linked && v.sid !== null).map(v => ({ valve: v, word: p.word,
    targets: systems.filter(s => p.bays.includes(bayOfZone(s))).map(s => ({ system_id: s.id })) }))).filter(x => x.targets.length);
}
