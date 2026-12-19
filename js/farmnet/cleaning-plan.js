// FarmNet › Irrigation: what the window of the disinfector (cleaning.js) reads and checks, without the page, so that
// scripts/check-irrigation-day.mjs runs it in node. The function `farmnet` (fnlink.ts disiBody, chillerBody) checks the same
// again on what FarmNet holds at that moment: these say it before the question is asked.
const n = v => { if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null; const x = Number(v); return Number.isFinite(x) ? x : null; };
const DAY = 86400;
export const hhmm = s => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;
export const secsOf = t => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})$/); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 3600 + Number(m[2]) * 60 : null; };
export const hours = s => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };

export const DAYS_MODE = [[0, 'Every day'], [1, 'Every few days'], [2, 'Chosen weekdays'], [3, 'Odd dates'], [4, 'Even dates']];
export const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function daysText(d) {
  let t = d.mode === 1 ? `every ${d.every} days` : d.mode === 2 ? WEEK.filter((_, i) => (d.weekdays >> i) & 1).join(', ') || 'no weekday'
    : (DAYS_MODE.find(x => x[0] === d.mode)?.[1] || '—').toLowerCase();
  if (d.from) t += ` from ${d.from}`;
  if (d.to) t += ` to ${d.to}`;
  return t;
}

// does it clean on that day ('YYYY-MM-DD')? null: every few days with no first day to count from
export function cleansOnDay(d, day) {
  if (!d) return null;
  if ((d.from && day < d.from) || (d.to && day > d.to)) return false;
  const t = new Date(`${day}T12:00:00Z`);
  if (d.mode === 1 && d.every > 1) return d.from ? Math.round((t - new Date(`${d.from}T12:00:00Z`)) / 86400000) % d.every === 0 : null;
  if (d.mode === 2) return ((d.weekdays >> ((t.getUTCDay() + 6) % 7)) & 1) === 1;
  if (d.mode === 3 || d.mode === 4) return t.getUTCDate() % 2 === (d.mode === 3 ? 1 : 0);
  return true;
}
// when the run going on began, in minutes after midnight: FarmNet lists a run only once it has ended. Its time of the day, or
// the end of the run before it inside that time; null: started by hand
export function runSince(slots, now, bars) {
  const s = usedOf(slots).find(x => x.st !== null && x.et !== null && x.st / 60 <= now && now < x.et / 60);
  return s ? bars.reduce((a, b) => (b.b <= now && b.b > a ? b.b : a), s.st / 60) : null;
}
// an end that was neither its time nor a person's: "Disinf. Lamp Error"
export const cutShort = why => !!why && !/^(normal|manual)\s*stop$|^disable$|^(正常|手动)/i.test(why);

// the program in full (disi_param) → what the window shows. timed: it starts by the clock; on: null when FarmNet holds none
export function readCleaning(par) {
  const v = n(par?.EN?.V), dt = par?.DT;
  return {
    on: v === null ? null : v !== 0,
    fixed: v === null ? 'FarmNet holds no on/off for this program' : par.EN.EEN === false ? 'FarmNet does not let this on/off be changed'
      : par.EN.DEN === true ? 'Its on/off follows DIY periods: changed on FarmNet' : null,
    timed: n(par?.SMD) === 0 && Array.isArray(par?.TM) && par.TM.length > 0,
    warm: Math.max(0, n(par?.UPT) ?? 0),
    days: dt && typeof dt === 'object' ? { mode: n(dt.DMD) ?? 0, every: n(dt.DID) ?? 1, weekdays: n(dt.DWD) ?? 0, from: String(dt.DSD || ''), to: String(dt.DED || '') } : null,
    slots: (Array.isArray(par?.TM) ? par.TM : []).map((x, i) => ({ i, use: x?.USE === true, st: n(x?.ST), et: n(x?.ET) })),
  };
}
export const usedOf = slots => slots.filter(s => s.use).sort((a, b) => (a.st ?? 0) - (b.st ?? 0));
export const timesText = slots => usedOf(slots).map(s => `${s.st === null ? '—' : hhmm(s.st)}–${s.et === null ? '—' : hhmm(s.et)}`).join(', ') || 'none';
export const perDay = slots => usedOf(slots).reduce((t, s) => t + Math.max(0, (s.et ?? 0) - (s.st ?? 0)), 0);

// why these days and times cannot be saved, or null
export function daysWrong(d) {
  if (d.mode === 1 && !(Number.isInteger(d.every) && d.every >= 1 && d.every <= 365)) return 'Every how many days: a whole number from 1 to 365';
  if (d.mode === 2 && !(d.weekdays > 0)) return 'Choose at least one weekday';
  if (d.from && d.to && d.to < d.from) return 'The last day is before the first';
  return null;
}
export function timesWrong(slots, warm = 0) {
  const used = usedOf(slots);
  if (!used.length) return 'No time is in use: switch the program off instead';
  for (const s of used) {
    if (s.st === null || s.et === null) return 'A time in use has no start or no end';
    if (s.st >= DAY || s.et >= DAY) return 'A clock time is between 00:00 and 23:59';
    if (s.et <= s.st) return `${hhmm(s.st)}–${hhmm(s.et)}: the end must be later than the start. For a run past midnight, use two times`;
    if (s.et - s.st <= warm) return `${hhmm(s.st)}–${hhmm(s.et)}: longer than the ${hours(warm)} the lamp takes to warm up`;
  }
  for (let i = 1; i < used.length; i++) if (used[i].st < used[i - 1].et) return `${hhmm(used[i - 1].st)}–${hhmm(used[i - 1].et)} and ${hhmm(used[i].st)}–${hhmm(used[i].et)} overlap`;
  return null;
}

// what changed, as the function takes it (changes of disi_set), and in words: { body, words }
export function cleaningDiff(was, now) {
  const body = {}, words = [];
  const key = d => JSON.stringify([d.mode, d.mode === 1 ? d.every : 0, d.mode === 2 ? d.weekdays : 0, d.from, d.to]);
  if (was.days && now.days && key(was.days) !== key(now.days)) {
    const d = now.days;
    body.days = { mode: d.mode, ...(d.mode === 1 ? { every: d.every } : {}), ...(d.mode === 2 ? { weekdays: d.weekdays } : {}),
      ...(d.from !== was.days.from ? { from: d.from } : {}), ...(d.to !== was.days.to ? { to: d.to } : {}) };
    words.push(`days: ${daysText(was.days)} → ${daysText(d)}`);
  }
  const times = now.slots.map((s, k) => ({ i: s.i, use: s.use, st: s.st ?? (s.use ? null : was.slots[k].st ?? 0), et: s.et ?? (s.use ? null : was.slots[k].et ?? 0) }))
    // (a time not in use, left without a start or an end, keeps what FarmNet had)
    .filter((s, k) => { const o = was.slots[k]; return s.use !== o.use || s.st !== (o.st ?? 0) || s.et !== (o.et ?? 0); });
  if (times.length) {
    body.times = times;
    words.push(`times: ${timesText(was.slots)} → ${timesText(now.slots)} (${hours(perDay(now.slots))} a day)`);
  }
  return { body, words };
}

// ── the chiller: FarmNet opens "Route B" from one temperature of the water in the disinfector until it is under another ──
export const CHILLER = { min: 15, max: 40, gap: 1 };
// the climate device of a route, from its signal source (0/<zone>/<device>/28/2)
export const deviceOf = id => { const m = /^0\/\d+\/(\d+)\/28\/2$/.exec(String(id || '')); return m ? Number(m[1]) : null; };
// the DIY of Route B (climate_diy_get) → { on_at, off_under }, or null when its rule is not the one known here
export function readChiller(data) {
  const d = data?.diy && typeof data.diy === 'object' ? data.diy : data;
  if (!d || !((n(d.param?.id) ?? -1) >= 0) || !Array.isArray(d.time) || d.time.length !== 1 || d.time[0]?.en !== true || n(d.time[0].bv) !== 0) return null;
  const inf = (Array.isArray(d.influe) ? d.influe : []).filter(f => f?.en?.[0] === true);
  if (inf.length !== 1) return null;
  const f = inf[0], lo = n(f.iMin?.[0]), hi = n(f.iMax?.[0]);
  if (!/^(℃|°\s?C)$/i.test(String(f.pU ?? '').trim()) || n(f.iT?.[0]) !== 1 || n(f.iS?.[0]) !== 100 || lo === null || hi === null || hi < lo) return null;
  return { on_at: hi, off_under: lo };
}
export function chillerWrong(was, now) {
  for (const [k, label] of [['on_at', 'The chiller starts at'], ['off_under', 'The chiller stops under']]) {
    if (now[k] === null || !Number.isFinite(now[k])) return `${label}: a temperature`;
    if (now[k] !== was[k] && (now[k] < CHILLER.min || now[k] > CHILLER.max)) return `${label}: between ${CHILLER.min} and ${CHILLER.max} °C`;
  }
  return now.on_at - now.off_under < CHILLER.gap - 1e-9 ? `The chiller must stop at least ${CHILLER.gap} °C under the temperature it starts at` : null;
}
export function chillerDiff(was, now) {
  const body = {}, words = [];
  if (now.on_at !== was.on_at) { body.on_at = now.on_at; words.push(`starts at ${was.on_at} → ${now.on_at} °C`); }
  if (now.off_under !== was.off_under) { body.off_under = now.off_under; words.push(`stops under ${was.off_under} → ${now.off_under} °C`); }
  return { body, words };
}
