// Refill mode (owner, 19 Dec 2026: "refill mode with alert and without switching off the nft and ebb flow irrigation programs,
// just pause the Fismart during the process"): what the platform knows of a refill, worked out, nothing read or drawn here.
//
// No table of its own. The farmnet function logs every command (0272), and public.farmnet_commands hands every member the last
// ones: a refill is open when the newest word on a mixer is refill_start. FarmNet's own pause lasts a day at most (DAY): after
// that it starts the mixer again by itself, whatever the tanks look like, so an open refill past it is said, loudly (lapsed).
//
// What FarmNet does with a crop program that comes due while the mixer is paused is not in its document: waiting, skipping or
// watering without feed. So nothing here assumes it: an open valve of a program with a recipe is told as an alert (feeding).
// No import: node loads it (scripts/check-refill.mjs).
export const ROWS = 60;                       // how many logged commands are read to find it
export const LATE = 2 * 3600000;              // a refill is told as forgotten after two hours, then every hour
const DAY = 86400000;
const FRESH = 90000;                          // FarmNet's status older than this proves nothing
const numOf = v => { const n = Number(v); return v !== null && v !== undefined && v !== '' && Number.isFinite(n) ? n : null; };
const noAnswer = r => !r.ok && /^no answer/.test(String(r.answer || ''));

// the rows to look for a refill in. read(limit) → farmnet_commands' rows, newest first. The last ROWS are enough on any
// ordinary day; when they are all recent (an AI build, a busy afternoon) many more are read, whatever they name (another mixer's refill
// says nothing of this one): an open refill
// must never fall off the end of the list (verifier, 19 Dec 2026)
// `unit`: the long list is then read once in LONG_FOR, not at every look (26 Dec 2026: 500 rows every 30 s, on every busy day). The
// short list is always read, and joins the kept long one only when they overlap: its oldest row is in it, so nothing lies between them.
const LONG_FOR = 10 * 60000, long = new Map();   // unit → { rows, ids, at }
export async function refillRows(read, now = Date.now(), unit = null) {
  const rows = await read(ROWS) || [];
  if (rows.length < ROWS || now - Date.parse(rows[rows.length - 1].at) > 3 * DAY) return rows;
  const join = more => { const have = new Set(rows.map(r => r.id)); return [...rows, ...more.filter(r => !have.has(r.id))]; };
  const kept = unit && long.get(unit);
  if (kept && now >= kept.at && now - kept.at < LONG_FOR && kept.ids.has(rows[rows.length - 1].id)) return join(kept.rows);
  const more = await read(500);
  if (!more) return rows;
  if (unit) long.set(unit, { rows: more, ids: new Set(more.map(r => r.id)), at: now });
  return join(more);
}

// the open refills of a farm: [{ id, centre, mixer, at, by, until, lapsed, unsure }], from those rows. Only refill_end
// closes one: a Resume sent another way (a card, the mixer's panel on another console) ends the pause, not the refill — somebody
// may still be at the tanks, so it stays open, and says so (lapsed). Started twice: the first one's time and name
export function refillsOf(rows, now = Date.now()) {
  const closed = new Set(), until = new Map(), open = new Map();
  [...(rows || [])].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).forEach(r => {
    const a = r?.args || {}, centre = numOf(a.id), mixer = numOf(a.devId);
    if (centre === null || mixer === null) return;
    const k = `${centre}/${mixer}`, at = Date.parse(r.at);
    if (closed.has(k)) return;
    if (r.action === 'refill_end' && r.ok) closed.add(k);
    else if (r.action === 'fert_pause' && r.ok && !until.has(k)) { const s = numOf(a.pTime); if (s !== null) until.set(k, at + s * 1000); }
    else if (r.action === 'refill_start' && (r.ok || noAnswer(r))) {
      if (!until.has(k)) until.set(k, at + DAY);
      open.set(k, { id: r.id, centre, mixer, at, by: r.by || 'Someone', unsure: !r.ok && (open.get(k)?.unsure ?? true) });
    }
  });
  return [...open].map(([k, r]) => ({ ...r, until: until.get(k), lapsed: now >= until.get(k) }));
}
export const refillAt = (refills, centre) => (refills || []).find(r => Number(r.centre) === Number(centre)) || null;

const noRecipe = s => /^(-+|none|)$/i.test(String(s ?? '').trim());
const waiting = s => /queu|wait|retry|interval|排队|等待|间隔/i.test(String(s ?? ''));
// a program in full whose water goes through the mixer: one of its water sources has a recipe
export const takesRecipe = par => Array.isArray(par?.SRC) && par.SRC.some(s => (numOf(s?.FID) ?? -1) >= 0);

// what FarmNet shows of it: { safe, mixer, warns: [{ key, text, bad }] }. detail: irrigation_detail's answer, read at `at`;
// pars: the mixing programs in full
export function lookAt(refill, { detail, at = null, pars = [], now = Date.now() } = {}) {
  const warns = [], f = (detail?.fertList || []).find(x => Number(x.id) === refill.mixer) || null;
  const mixer = f?.name || 'The mixer', fresh = !!detail && at !== null && now - at < FRESH;
  const paused = !!f && Number(f.status) === 1, running = !!f && !!f.run;
  let feeding = false;                        // water moving through the mixer's programs: not a moment to open a tank
  if (refill.lapsed) warns.push({ key: 'lapsed', bad: true, text: `The pause of ${mixer} is over (started again by hand, or after a day): keep away from the tanks, then finish the refill` });
  if (!fresh) warns.push({ key: 'unread', bad: false, text: 'FarmNet has not been read just now: it is not known whether the mixer is paused' });
  else if (!f) warns.push({ key: 'nomixer', bad: true, text: 'FarmNet does not show this mixer' });
  else {
    if (running) warns.push({ key: 'running', bad: true, text: `${mixer} is mixing: keep away from the tanks until it stops` });
    if (!paused) warns.push({ key: 'notpaused', bad: true, text: `FarmNet does not show ${mixer} as paused: it may start at any moment` });
    const list = (detail.valve?.runList || []).filter(x => !noRecipe(x?.FA));
    const names = xs => [...new Set(xs.map(x => String(x.PN || 'a program').trim()))].join(', ');
    const open = list.filter(x => numOf(x.VID) !== -1 && !waiting(x.ST) && !waiting(x.VST)), queued = list.filter(x => !open.includes(x) && /queu|retry|排队|重试/i.test(`${x.ST} ${x.VST}`));
    feeding = open.length > 0;
    if (feeding) warns.push({ key: `feeding:${names(open)}`, bad: true, text: `${names(open)} is watering while ${mixer} is paused: it may be getting water without feed` });
    if (queued.length) warns.push({ key: `queued:${names(queued)}`, bad: false, text: `${names(queued)} waits for ${mixer}` });
    pars.forEach(p => {
      const start = numOf(p?.SL), tank = (detail.tankList || []).find(t => numOf(p?.STID) !== null && Number(t.id) === Number(p.STID));
      if (Number(p?.SMD) !== 1 || !tank || start === null || numOf(p?.EN?.V) === 0) return;
      const lv = numOf((tank.dataList || []).find(d => Number(d.T) === 52 || d.N === 'Level')?.V);
      if (lv !== null && lv !== 65535 && lv !== -100 && lv < start) warns.push({ key: `tank:${tank.id}`, bad: true, text: `${tank.name} is at ${lv} cm, under the ${start} cm where it is filled again: NFT and ebb-and-flow drink from it, finish soon` });
    });
  }
  const open = now - refill.at;
  if (open >= LATE) warns.push({ key: `late:${Math.floor(open / 3600000)}`, bad: true, text: `Open for ${spanText(open)}: finish it, or the crops miss their feed` });
  return { safe: fresh && paused && !running && !feeding && !refill.lapsed, mixer, warns };
}
export const spanText = ms => { const m = Math.max(0, Math.floor(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
