// FarmNet pages: the shared frame (ask/send, readings helpers, kept answers, pins, page, card, table, centres)
import { fn, rpc } from '../api.js';
import { el, pageHead, toast, loading, farmDate, farmLocal, farmMs, pref, addDays, ymd, icon } from '../ui.js';

const FN = 'farmnet';
// ── the last answers, kept on this computer (stale while revalidate) ────────
// FarmNet is slow to answer (the function asks the controller on the farm), and a page that waits for it is white.
// So every answer is also kept in localStorage; opening a page first draws it from what was kept (dimmed, with the time
// of the reading, nothing to press), then asks FarmNet and draws it again. A page that needs an answer never kept
// shows "Asking FarmNet…" as before. Kept answers go on sign-out (forgetFarmnet) and after 7 days.
// When FarmNet does not answer (its server in China goes quiet for a minute or two at times: every call a 504 after
// ~10 s, 20 Nov 2026), or this computer is offline, a read falls back on its kept answer and the page is drawn from it
// with a small "not connected · last update" badge instead of an error (owner, 20 Nov 2026).
const KEEP = 'fbc_fnc_', KEEP_MAX = 7 * 24 * 3600000, KEEP_ONE = 300000;   // characters of one answer
// what the platform's own store had of a read, for a page that opens (pullKept): key → { at, v }
const pulled = new Map();
let wants = null;   // the reads of the draw from what is kept that this computer has not, or only an old copy of: key → { farm, action, args } or { load }
let replaying = false, missed = false, oldest = Infinity, fellBack = Infinity;
// FarmNet or the network did not answer (an answer that refuses is not this: it is shown as it is)
const unreached = e => {
  const st = Number(e?.status);
  return st !== 429 && (st === 0 || st === 503 || st === 504 || st === 546 || /could not be reached|did not answer in time/i.test(e?.message || ''));
};
// 429 in these words (handler.ts QUEUED): FarmNet answers, one call at a time, and this read still waits its turn: not FarmNet's silence. The
// other 429 is a record list FarmNet left without an answer, which rests: said as no answer, not counted among the misses
const inLine = e => Number(e?.status) === 429 && /answering others first/.test(e?.message || '');
const waited = new WeakSet();   // the kept answers drawn because the read still waits its turn
let silent = false;   // among what the draw fell back on, something FarmNet did not answer
export const isReplay = () => replaying;                 // a memo must not keep an answer drawn from the copy
const stable = a => JSON.stringify(a, Object.keys(a || {}).sort());
// a history asks "the last 24 h" with the clock in its arguments: kept by its length, not by the minute it was asked.
// One asked "from midnight to now" (Irrigation's valve signals) grew a minute longer every minute, so it was never found
// kept, the replay missed, and Irrigation opened on "Asking FarmNet…" for ~15 s instead of its kept copy (owner,
// 17 Dec 2026: "when I open a FarmNet page, start updating at once"): it is kept by its day.
const keyArgs = a => {
  const s = fnTime(a?.startTime), e = fnTime(a?.endTime);
  if (s === null || e === null) return a;
  const { startTime, endTime, ...rest } = a;
  const now = fnTime(nowLocal());
  // the day's signals in two halves (irrigation-records.js signalHalves): the morning is one key, while it runs and once it is over
  const day = String(startTime).slice(0, 10), from = String(startTime).slice(11, 16), till = String(endTime);
  if (from === '00:00' && till.startsWith(day) && till.slice(11, 16) <= '11:59') return { ...rest, day, to: 'noon' };
  if (from === '12:00' && till.startsWith(day) && now !== null && Math.abs(e - now) < 5 * 60000) return { ...rest, day, from, to: 'now' };
  if (/ 00:00(:00)?$/.test(String(startTime)) && now !== null && Math.abs(e - now) < 5 * 60000)
    return { ...rest, day: String(startTime).slice(0, 10), to: 'now' };
  return { ...rest, span: Math.round((e - s) / 60000) };
};
const keepGet = k => {
  const raw = pref.get(k);
  if (replaying && pulled.has(k)) { const p = pulled.get(k); let at = 0; try { at = JSON.parse(raw)?.at || 0; } catch { /* none */ } if (p.at > at) return p; }
  if (!raw) return null;
  try { const c = JSON.parse(raw); return c && Date.now() - c.at < KEEP_MAX ? c : null; } catch { return null; }
};
// from when on a kept answer of this question is whole and never changes again: the signals of a morning, 5 min after noon. null: any other
const wholeFrom = a => { const k = keyArgs(a); return k?.to === 'noon' ? fnTime(`${k.day} 12:05`) : null; };
// and its rows reach noon: an answer that came late, or from a FarmNet that was behind, is asked again
const isWhole = (c, from) => from !== null && c.at >= from && fnTime(c.v?.dataList?.at(-1)?.[0]) >= from - 15 * 60000;
function keepPut(k, v, at = Date.now()) {
  if (v === undefined) return;
  let raw;
  try { raw = JSON.stringify({ at, v }); } catch { return; }
  if (raw.length > KEEP_ONE) return;
  try { localStorage.setItem(k, raw); }
  catch { forgetFarmnet(); try { localStorage.setItem(k, raw); } catch { /* full, or a private window */ } }
}
// answers older than KEEP_MAX are dropped once, when the console loads (keepGet only ignores them)
try {
  Object.keys(localStorage).filter(k => k.startsWith(KEEP)).forEach(k => {
    let at = 0; try { at = JSON.parse(localStorage.getItem(k))?.at || 0; } catch { /* unreadable: dropped */ }
    if (Date.now() - at >= KEEP_MAX) localStorage.removeItem(k);
  });
} catch { /* no storage */ }
export function forgetFarmnet() {
  resetFarmnetHealth();   // the rail's plug (29 Dec 2026)
  try { Object.keys(localStorage).filter(k => k.startsWith(KEEP)).forEach(k => localStorage.removeItem(k)); } catch { /* nothing kept */ }
}
// read the network, keep the answer; while replaying: the kept answer or a miss (the whole replay is then dropped)
// keptAtOf(answer): when a kept answer (an object) was read from FarmNet, null for one just read — a countdown in it is
// only as good as its age (the irrigation clock, 17 Dec 2026)
const keptAt = new WeakMap();
export const keptAtOf = v => (v && typeof v === 'object' ? keptAt.get(v) ?? null : null);
const fromKept = c => { if (c.v && typeof c.v === 'object') keptAt.set(c.v, c.at); return c.v; };
export function cached(k, load, whole = null, counts = true) {   // whole: wholeFrom's; such an answer is not old, whenever it was read
  if (replaying) {
    const c = keepGet(k);
    if (!c) { missed = true; return Promise.reject(new Error('not kept')); }
    if (!isWhole(c, whole)) oldest = Math.min(oldest, c.at);
    return Promise.resolve(fromKept(c));
  }
  return load().then(v => { keepPut(k, v); return v; }, e => {
    // 429: a record list the function lets rest after no answer (28 Dec 2026): the kept copy too, but no miss of FarmNet's (fnRead)
    const c = unreached(e) || Number(e?.status) === 429 ? keepGet(k) : null;
    if (!c) throw e;
    if (counts && !inLine(e)) silent = true;
    if (counts && !isWhole(c, whole)) fellBack = Math.min(fellBack, c.at);
    const v = fromKept(c);
    if (inLine(e) && v && typeof v === 'object') waited.add(v);
    return v;
  });
}
// The automatic re-read of an open page (every 30 s, owner 16 Dec 2026) asks FarmNet again only for what changes by the
// minute (status, live values, alarms now, what is running); the lists below are taken from their kept answer while it is
// younger than five minutes. A read by hand, the first one and the one after a command ask everything.
// Not among them (verifier, 16 Dec 2026): a program's on/off (program_param), the runs (irrigation_records, fert_records)
// and the lists of what can be started by hand — they change from FarmNet's own panel or another computer within minutes.
const SLOW = new Set(['zones', 'centres', 'sources', 'irrigation_programs', 'fert_programs', 'formulas', 'formula_param',
  'valve_groups', 'source_history', 'alarms_past', 'diy_get', 'climate_params', 'climate_devices', 'climate_functions']);
const SLOW_MAX = 5 * 60000;
// Live every 5 s (owner, 21 Dec 2026: "faster response and almost live data as in the FarmNet web soft"). FarmNet's own
// web asks two things side by side every ~5 s (a zone's status, and every signal of the screen in one source/real); our
// pages asked ~25 things in 8–10 rounds, one after the other, every 30 s. Now the automatic re-read comes every 5 s and
// asks FarmNet only the LIVE reads below (said `live` to the function: another viewer's answer of the last 4 s at most);
// every other read is taken from its kept answer while it is younger than MID_MAX (the SLOW lists: SLOW_MAX, as before),
// so the rounds that do not hold a live read are drawn from this computer at once. A read by hand, the first one and the
// one after a command still ask everything.
const LIVE = new Set(['irrigation_detail', 'irrigation_status', 'source_real', 'climate_status', 'alarms_now']);
const MID_MAX = 30000;
const failedAt = new Map();   // key → { at, e }: a non-live read that failed, not asked again by a re-read before MID_MAX
let autoRead = false;          // false, 'beat' (the re-read every 5 s) or 'open' (the first reading of a page just opened)
// Fail fast (owner, 17 Dec 2026). When FarmNet's server goes quiet, every read waits ~20 s (10 s, asked once more by the
// function) before the page falls back on its kept copy; on 17 Dec it was quiet for hours and every page hung. After
// PAUSE_AFTER reads in a row that FarmNet did not answer, this tab stops asking it for PAUSE_MS: a read fails at once (the
// page draws its kept copy, red chip "FarmNet not answering"). Then one read alone tries FarmNet (the others still fail at
// once until it ends): answered, everything is asked again; not answered, another pause. A Refresh by hand ends the pause
// (resumeFarmnet). Commands (send) and the platform's own hello are never held back.
const PAUSE_AFTER = 3, PAUSE_MS = 60000;
let misses = 0, pausedUntil = 0, probing = false;
let answered = 0;   // the reads FarmNet has answered in this tab: a draw that had some and missed others says so
// which way the last answer came (the function's `via`, 17 Dec 2026): 'farm' (FarmNet's local server at the farm) or
// 'cloud'; null after a read FarmNet did not answer (the badge then keeps the way of what is on screen, fnVia)
let lastVia = null;
export const farmnetVia = () => lastVia;
// FarmNet's cloud not answering (21 Dec 2026, 11:29–12:00: the farm's local server alone answered everybody, one call at a
// time, and was buried). The function says `cloud: 'down'` beside its answer (0313); this tab then reads SLOW_DOWN times
// less often — every page's re-read, Farm view and the device window — until the cloud has answered for DOWN_KEEP.
let cloudDownAt = 0;
const SLOW_DOWN = 3, DOWN_KEEP = 120000;
export const farmnetSlow = () => (Date.now() - cloudDownAt < DOWN_KEEP ? SLOW_DOWN : 1);
// Which link is broken (owner, 22 Dec 2026: "a message that names the problem"): the function says it beside its answers and
// its refusals (`link`, route.ts linkOf); null: none, or not known — an older function, or this computer's own network
let broken = null, brokenAt = 0;
const LINKS = {
  pc_off: { short: 'FarmNet PC offline', long: 'The FarmNet PC at the farm is offline: check its network' },
  pc_slow: { short: 'FarmNet PC slow', long: 'The FarmNet PC at the farm is answering slowly: check its network' },
  cloud_only: { short: 'FarmNet cloud down', long: 'FarmNet\'s cloud is not answering; the FarmNet PC at the farm is fine' },
  cloud: { short: 'FarmNet cloud down', long: 'FarmNet\'s cloud is not answering' },
};
const sawLink = l => { broken = Object.hasOwn(LINKS, l ?? '') ? l : null; brokenAt = Date.now(); };
// → { short, long } of what is broken as last heard (2 minutes at most), null when it is not known
// (nor while this computer itself is offline: then nothing is known of the farm)
export const farmnetLink = () => (broken && globalThis.navigator?.onLine !== false && Date.now() - brokenAt < DOWN_KEEP ? LINKS[broken] : null);
const didNot = () => farmnetLink()?.long ?? 'FarmNet did not answer';
// FarmNet's state for the rail (29 Dec 2026, app.js paintFarmnet): asked at all in this tab, when it last answered, and
// whether it answers now; the rail hears of each change by the event fb:farmnet
let askedEver = false, lastOkAt = 0, lastFailAt = 0;
const told = () => setTimeout(() => { try { window.dispatchEvent(new Event('fb:farmnet')); } catch { /* not in a browser */ } }, 0);   // after the caller has counted the miss or the way
// another FarmBox, or sign-out: nothing heard yet
export const resetFarmnetHealth = () => { askedEver = false; lastOkAt = 0; lastFailAt = 0; told(); };
export const farmnetHealth = () => ({ asked: askedEver, at: lastOkAt, via: lastVia,
  down: farmnetPaused() || (lastFailAt > lastOkAt && !!farmnetLink()), link: farmnetLink()?.long || null });
const sawCloud = r => { if (r?.cloud === 'down') cloudDownAt = Date.now(); sawLink(r?.link); askedEver = true; lastOkAt = Date.now(); told(); return r; };
const sawNone = e => { sawLink(e?.body?.link); askedEver = true; lastFailAt = Date.now(); told(); throw e; };
// The function shares an answer among every viewer for up to 20 s (60 s while the cloud is down, 0313). A read that must
// be FarmNet itself says `fresh`: what an editor builds a change on (askNow), and every read of FRESH_MS after a Refresh by
// hand.
const FRESH_MS = 5000;
let freshUntil = 0;
export const farmnetPaused = () => misses >= PAUSE_AFTER;
// by hand: every read of the page goes to FarmNet again (if it is still quiet, that one wait, then the pause again)
export const resumeFarmnet = () => { misses = 0; pausedUntil = 0; probing = false; freshUntil = Date.now() + FRESH_MS; };
const heldBack = () => Object.assign(new Error(`FarmNet did not answer in time${farmnetLink() ? ': ' + farmnetLink().long.replace(/^The /, 'the ') : ''} (not asked again yet: it has not answered several times in a row)`), { status: 504 });
// Reads asked together go together (owner, 17 Dec 2026): the reads a page asks in the same moment (a Promise.all) are sent
// as one request, the function's `batch` (at most BATCH reads a request; more go as several requests at once), instead of one
// request each. Each read still gets its own answer or its own error, as if it had gone alone. A function that does not
// know `batch` yet (400 "unknown action batch") is asked one by one from then on.
const BATCH = 10;
let waiting = null, batchOff = false;
const oneByOne = body => fn(FN, body, { quiet: true }).then(sawCloud, sawNone);
function fnAsk(body) {
  if (batchOff) return oneByOne(body);
  return new Promise((resolve, reject) => {
    if (!waiting) { waiting = []; setTimeout(sendWaiting, 0); }
    waiting.push({ body, resolve, reject });
  });
}
function sendWaiting() {
  const all = waiting; waiting = null;
  const byFarm = new Map();
  all.forEach(w => { const f = w.body.farm; if (!byFarm.has(f)) byFarm.set(f, []); byFarm.get(f).push(w); });
  for (const [farm, ws] of byFarm) for (let i = 0; i < ws.length; i += BATCH) {
    const part = ws.slice(i, i + BATCH);
    if (part.length === 1 || batchOff) { part.forEach(w => oneByOne(w.body).then(w.resolve, w.reject)); continue; }
    fn(FN, { farm, action: 'batch', reads: part.map(w => ({ action: w.body.action, args: w.body.args, ...(w.body.fresh ? { fresh: true } : {}), ...(w.body.live ? { live: true } : {}) })) }, { quiet: true }).then(r => {
      sawCloud(r);
      const res = Array.isArray(r?.results) ? r.results : [];
      part.forEach((w, j) => {
        const one = res[j];
        if (!one) w.reject(Object.assign(new Error('FarmNet: no answer for this read'), { status: 500 }));
        else if (one.error) w.reject(Object.assign(new Error(one.error), { status: one.status }));
        else w.resolve(one);
      });
    }, e => {
      if (Number(e?.status) === 400 && /unknown action batch/.test(e?.message || '')) {
        batchOff = true;
        part.forEach(w => oneByOne(w.body).then(w.resolve, w.reject));
      } else { sawLink(e?.body?.link); askedEver = true; lastFailAt = Date.now(); told(); part.forEach(w => w.reject(e)); }
    });
  }
}
// counts: false for one of many settings that are asked again anyway (roofwind.js): four of them without an answer say nothing of FarmNet as
// a whole, and must not stop the live values of the tab for a minute (27 Dec 2026)
function fnRead(body, counts = true) {
  if (Date.now() < freshUntil) body = { ...body, fresh: true };
  let probe = false;
  if (misses >= PAUSE_AFTER) {
    if (Date.now() < pausedUntil || probing) return Promise.reject(heldBack());
    probing = probe = true;
  }
  const done = () => { if (probe) probing = false; };
  return fnAsk(body).then(r => { done(); answered++; misses = 0; pausedUntil = 0; lastVia = r?.via ?? null; return r; }, e => {
    done();
    if (unreached(e) && counts) lastVia = null;
    if (unreached(e) && (counts || probe) && ++misses >= PAUSE_AFTER) pausedUntil = Date.now() + PAUSE_MS;
    throw e;
  });
}
// Faster than every 5 s alone (owner, 21 Dec 2026: "looks slow compared to FarmNet soft"). Measured on the local copy: a beat
// asked the centre's status, then (once it had come) the signals — two round trips, ~2.5 s — and every 30 s the lists whose
// copy had grown old were asked again in their rounds, one after the other (~15 s on 21 Dec), during which no live value
// came. Now:
//   * a beat starts by sending every live read the page asked last time, together (one request): the page's own asks find
//     them on their way (liveFlying) — one round trip a beat, as FarmNet's web;
//   * a non-live read is drawn from its kept answer, and when that is older than its MID_MAX / SLOW_MAX it is asked again
//     behind the page (stale while revalidate): those found in one draw go together as one batch, for the next beat to draw;
//   * the page's first reading after it opened does the same with answers kept less than OPEN_MAX ago: it is live in
//     about a second instead of ~25 s; an older copy, a Refresh by hand and the reading after a command ask everything.
// A page drawn again only because a part of its lists has come (ctx.waits, below) takes the last live values, up to PART_REUSE_MS
// old: the beat reads them again in its own time, FarmNet is not asked once more for it
const OPEN_MAX = 10 * 60000, LIVE_REUSE_MS = 4000, PART_REUSE_MS = 20000;
let liveReuse = LIVE_REUSE_MS;
const liveAt = new WeakMap();   // a live answer → when it came
const liveFlying = new Map();   // key → { p, done }: a live read on its way, or answered less than LIVE_REUSE_MS ago
let liveSeen = null;            // the live reads of the draw under way: { farm, action, args }
const bgQueue = [], bgLogs = [], bgKeys = new Set(), bgDone = new Map();   // bgDone: key → when its last reading behind a page ended, answered or not
let bgLine = 0;   // when a list asked behind the page was last found still in line
let bgBusy = false, bgRun = Promise.resolve();
// Gently (22 Dec 2026: FarmBox1's 26 programs were asked in full 18 at once, the reads FarmNet's cloud most often left without an
// answer): BG_AT_ONCE at a time, and beside them the valves' logs (bgLogs) one by one. bgHold: what they wait for before they
// start — the end of the draw of a page that opens on its live values (liveFirst): what it asks itself goes alone.
const BG_AT_ONCE = 5, HOLD_MAX = 30000;
let bgHold = null;
// What a page can use first is read first: its parts in this order (opts.parts says which read is of which part; one it does not
// name is of all of them, and first): the lists every program needs, each program's own (program:<its number>), the tanks', what
// ran. onList: told of each list that has come, or failed
const rankOf = p => ({ all: 0, programs: 1, tanks: 3, history: 4 })[p] ?? 2;
const partOf = (parts, k) => { const [, action, args] = k.split('|'), p = parts?.[action]; return (typeof p === 'function' ? p(JSON.parse(args)) : p) || 'all'; };
const needs = (p, x) => x === 'all' || x === p || (x === 'programs' && String(p).startsWith('program:'));   // does part p need a list of part x
let onList = () => {};
// A valve's log is asked when the one before has been answered, whoever asks (the draw or a refresh behind it): asked together,
// FarmNet once answered one valve's question with another's list (16 Dec 2026)
let valveLog = Promise.resolve();
const oneValveLog = load => { const p = valveLog.then(load); valveLog = p.catch(() => {}); return p; };
const bgPump = () => { if (!bgBusy) bgRun = bgWork(); return bgRun; };
async function bgWork() {
  bgBusy = true;
  // a task later: the beat's live reads have left by then in a batch of their own (a slow list never holds them up), and
  // the lists found stale in this draw leave together in the next one
  try {
    await new Promise(r => setTimeout(r, 0));
    const held = async () => { while (bgHold) { const h = bgHold; await h; if (bgHold === h) bgHold = null; } };
    const line = async (q, n) => { while (q.length) { await held(); q.sort((a, b) => a.rank - b.rank); await Promise.allSettled(q.splice(0, n).map(j => j())); } };
    // held first: both lines are full once the draw that fills them has ended
    while (bgQueue.length || bgLogs.length) { await held(); await Promise.all([line(bgQueue, BG_AT_ONCE), line(bgLogs, 1)]); }
  } finally { bgBusy = false; }
}
// ask again behind the page, once a key, one at a time; a read that failed lately waits for MID_MAX
function refreshBehind(k, load, log = false) {
  const f = failedAt.get(k);
  if (bgKeys.has(k) || (f && Date.now() - f.at < MID_MAX) || misses >= PAUSE_AFTER) return;
  bgKeys.add(k);
  // an answer kept since this one was asked is newer (a command read everything again meanwhile): it stays
  let from = 0;
  let line = false;   // still in line: this list has not come, the next draw asks for it again and says so
  const job = () => (from = Date.now(), load()).then(v => { if (!(keepGet(k)?.at > from)) keepPut(k, v); failedAt.delete(k); }, e => { if (inLine(e)) { line = true; bgLine = Date.now(); } else failedAt.set(k, { at: Date.now(), e }); })
    .finally(() => { bgKeys.delete(k); if (!line) { bgDone.set(k, Date.now()); onList(k); } });
  job.rank = rankOf(partOf(lists?.parts, k));
  (log ? bgLogs : bgQueue).push(job);
  bgPump();
}
// the kept answer to draw now, or null (then the network is asked): during a beat any age; at the opening a SLOW list under
// OPEN_MAX, any other read under its own max (runs, a program's on/off: they change within minutes). One whose refresh behind
// the page failed lately counts as fallen back on (the badge says its age).
// A page that opens on its live values (liveFirst, 22 Dec 2026: Irrigation waited for three rounds of reads, 5.4 s) draws every
// list kept less than OPEN_MAX ago and reads it again behind; `lists` is told of each one still on its way (keptAtOf says its
// age too), so the page says so and has nothing to press but Stop the run until they have come — each part as its own
// lists come (opts.parts, ctx.waits), and what only shows what ran (history) keeps nothing locked.
let lists = null;   // the draw under way, when it may be drawn before its lists: { first, since: when the page opened, at: the oldest one still on its way, parts, late: key → its part }
function keptForNow(k, max, load, slow = false, log = false, whole = null) {
  if (!autoRead || replaying) return null;
  const c = keepGet(k);
  if (c && isWhole(c, whole)) return c;   // not asked again, at the opening either; a Refresh by hand does
  if (!c || (autoRead === 'open' && Date.now() - c.at >= (slow || lists?.first ? OPEN_MAX : max))) return null;
  if (Date.now() - c.at >= max) {
    refreshBehind(k, load, log);
    if (failedAt.has(k)) { fellBack = Math.min(fellBack, c.at); silent = true; }
    // once an opening: a list too long to be kept would be on its way for ever
    if (lists && bgKeys.has(k) && !(bgDone.get(k) >= lists.since)) { lists.at = Math.min(lists.at, c.at); lists.late.set(k, partOf(lists.parts, k)); fromKept(c); }
  }
  return c;
}
// a live read found on its way: if it fell back on its kept copy, the draw that takes it says so too
const sameLive = p => p.then(v => { const a = keptAtOf(v); if (a !== null) { fellBack = Math.min(fellBack, a); if (!waited.has(v)) silent = true; } return v; });
// now: a slow read that is wanted as it is this minute (its kept answer is used for MID_MAX, not SLOW_MAX)
// counts: false for a word beside the live values (the Farm view's AUTO · OVR · OFF): without an answer it neither stops them for a minute nor
// makes them look old (27 Dec 2026)
export const ask = (farm, action, args = {}, now = false, counts = true) => {
  const k = `${KEEP}${farm.id}|${action}|${stable(keyArgs(args))}`;
  const live = LIVE.has(action);
  const read = () => fnRead({ farm: farm.id, action, args, ...(live ? { live: true } : {}) }, counts).then(r => r?.data);
  const log = action === 'irrigation_records' && args.devId !== undefined;
  const load = log ? () => oneValveLog(read) : read, whole = action === 'source_history' ? wholeFrom(args) : null;
  if (live) {
    if (liveSeen && !replaying) liveSeen.push({ farm, action, args });
    const f = liveFlying.get(k);
    // only a beat or an opening takes a read already on its way (the reading after a command asks FarmNet anew)
    if (f && !replaying && autoRead && (!f.done || Date.now() - f.done < liveReuse)) return sameLive(f.p);
  } else {
    const slow = SLOW.has(action) && !now;
    const c = keptForNow(k, slow ? SLOW_MAX : MID_MAX, load, slow, log, whole);
    if (c) return Promise.resolve(c.v);
    // a read that failed lately (and so has no kept answer) is not asked again by a beat before MID_MAX either
    const f = failedAt.get(k);
    if (autoRead && !replaying && f && Date.now() - f.at < MID_MAX) return Promise.reject(f.e);
  }
  // the kept copy being drawn: FarmNet is not asked, so a miss is no failure of FarmNet's (22 Dec 2026: it was noted as one, and
  // the live draw that follows showed "not kept" for up to 30 s instead of asking) and a hit does not end one
  if (replaying) { const c = keepGet(k); if (wants && (!c || (Date.now() - c.at > PULL_OLDER && !isWhole(c, whole)))) wants.set(k, { farm, action, args }); return cached(k, load, whole); }
  const p = cached(k, load, whole, counts).then(v => { failedAt.delete(k); return v; }, e => { if (!inLine(e)) failedAt.set(k, { at: Date.now(), e }); throw e; });
  if (live) {
    const rec = { p, done: 0 };
    liveFlying.set(k, rec);
    // an answer that fell back on the kept copy is not one to share
    p.then(v => { if (keptAtOf(v) !== null) { if (liveFlying.get(k) === rec) liveFlying.delete(k); } else { rec.done = Date.now(); if (v && typeof v === 'object') liveAt.set(v, rec.done); } },
      () => { if (liveFlying.get(k) === rec) liveFlying.delete(k); });
  }
  return p;
};
// is an answer to this question kept (a page drawn from its copy that can do without)
export const isKept = (farm, action, args = {}) => !!keepGet(`${KEEP}${farm.id}|${action}|${stable(keyArgs(args))}`);
// FarmNet now, never the kept copy: what an editor builds a change on (the answer is still kept for the pages)
export const askNow = (farm, action, args = {}, { counts = true } = {}) => {
  const k = `${KEEP}${farm.id}|${action}|${stable(keyArgs(args))}`;
  return fnRead({ farm: farm.id, action, args, fresh: true }, counts).then(r => { keepPut(k, r?.data); return r?.data; });
};
// a past day's records (Irrigation's day switcher, 19 Dec 2026): not kept on this computer, a month of them would push out
// the copies the pages open on
// counts false: not answered, it is no sign that FarmNet is away (a long history takes long by itself)
export const askPast = (farm, action, args = {}, counts = true) => {
  const read = () => fnRead({ farm: farm.id, action, args }, counts).then(r => r?.data);
  return action === 'irrigation_records' && args.devId !== undefined ? oneValveLog(read) : read();
};
// For a board that is not a page() (Farm view, 12 Dec 2026). replay(run): run() reads only what is kept, nothing is asked of
// FarmNet → { v, at: the oldest answer it used } or null when something it asks was never kept. takeFellBack(): the age of the
// oldest kept answer the reads since the last call fell back on because FarmNet did not answer (null: all came from FarmNet).
// What this computer never kept comes from the platform's store (pullKept)
export async function replay(run) {
  const tried = new Set();
  for (let round = 0; ; round++) {
    const want = new Map();
    let v, ok = true;
    replaying = true; missed = false; oldest = Infinity; wants = want;
    try { v = await run(); } catch { ok = false; } finally { replaying = false; wants = null; }
    if (ok && !missed) { const at = Number.isFinite(oldest) ? oldest : null; pulled.clear(); return { v, at }; }
    if (round >= PULL_ROUNDS || !want.size || !(await pullKept(want, tried))) { pulled.clear(); return null; }
  }
}
// Quick pages (owner, 28 Dec 2026: "i would like to have quick page loading"). FarmNet answers one call at a time and a page asks thirty.
// The platform keeps every farm's last answers for 3 days (the function's `kept: true`, FarmNet not asked): a page opened on a computer
// that has no copy, or an old one, is first drawn from those, dimmed, with their hour and nothing to press, as from its own copy.
// → true when something came that is not what the draw had. A function that has no store gives nothing: as before.
const PULL_OLDER = OPEN_MAX, PULL_ROUNDS = 8, PULL_BATCH = 40;
async function pullKept(want, tried) {
  const ks = [...want].filter(([k]) => !tried.has(k));
  ks.forEach(([k]) => tried.add(k));
  let got = false;
  const reads = ks.filter(([, w]) => !w.load), own = ks.filter(([, w]) => w.load), jobs = own.map(([k, w]) => w.load().then(v => { keepPut(k, v); got = true; }, () => {}));
  for (let i = 0; i < reads.length; i += PULL_BATCH) {
    const part = reads.slice(i, i + PULL_BATCH);
    jobs.push(fn(FN, { farm: part[0][1].farm.id, action: 'batch', kept: true, reads: part.map(([, w]) => ({ action: w.action, args: w.args })) }, { quiet: true }).then(r => part.forEach(([k], j) => {
      const one = r?.results?.[j];
      if (!one || one.error || one.data === undefined || typeof one.kept !== 'number') return;
      const at = Date.now() - one.kept * 1000, had = keepGet(k);
      if (had && had.at >= at) return;
      got = true;
      pulled.set(k, { at, v: one.data });
      // read before somebody's command: shown, never taken for the farm as it is (keptForNow)
      if (!one.old) keepPut(k, one.data, at);
    }), () => {}));
  }
  await Promise.all(jobs);
  return got;
}
// …and whether FarmNet was silent for any of it, or only still answering others
let fellSilent = false;
export const wasSilent = () => fellSilent;
export const takeFellBack = () => { const f = fellBack; fellBack = Infinity; fellSilent = silent; silent = false; return Number.isFinite(f) ? f : null; };
// the platform's own log of commands: on a re-read every 5 s, the kept one while younger than MID_MAX (a command sent from
// this page draws it again with everything asked)
export const commandLog = (farm, limit) => {
  const k = `${KEEP}${farm.id}|log|${limit}`;
  const load = () => rpc('farmnet_commands', { p_farm: farm.id, p_limit: limit }, { quiet: true });
  const c = keptForNow(k, MID_MAX, load);
  if (c) return Promise.resolve(c.v);
  if (replaying && wants && !keepGet(k)) wants.set(k, { load });
  return cached(k, load);
};
// op: the registry's side of the command (who, actor, group, page, summary, revert_of), for the operation log (0286)
export const send = (farm, action, args, changes, op, code) => fn(FN, { farm: farm.id, action, args, changes, ...(op ? { op } : {}), ...(code ? { code } : {}) });
export const soft = p => Promise.resolve(p).then(v => ({ v }), e => ({ e: e?.message || String(e) }));   // one section failing does not blank the page

export const num = v => { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) ? n : null; };
export const NO_SENSOR = n => n === 65535 || n === -100;           // FarmNet's "no sensor" values
export const show = (v, u) => {
  const n = num(v);
  if (n !== null && NO_SENSOR(n)) return '—';
  return `${v ?? '—'}${u ? ' ' + u : ''}`;
};
export const secs = s => { const n = Number(s) || 0; const m = Math.round(n / 60); return n >= 3600 ? `${Math.floor(m / 60)} h ${m % 60} min` : n >= 60 ? `${m} min` : `${n} s`; };   // (heart-test 17 Dec 2026: 7199 s was "1 h 60 min")
export const nice = s => s ? farmLocal(s).replace('T', ' ').slice(5) : '—';   // the farm's clock, "11-05 17:26" like FarmNet's own times
// FarmNet's own times are the farm's wall clock, "2026-11-05 08:00[:00]"
// FarmNet writes the farm's clock: read as this computer's, a graph opened from another time zone was hours off (stress test 22 Dec 2026)
export const fnTime = s => farmMs(s);
export const short = s => s ? String(s).slice(5, 16) : '—';        // "11-05 08:00"
export const nowLocal = (minusMin = 0) => farmLocal(new Date(Date.now() - minusMin * 60000).toISOString()).replace('T', ' ');

// ── what is kept between tabs (per farm): who may control, the sensor list ──
const memo = new Map();
async function kept(farm, key, ms, load) {
  if (replaying) return load();               // a copy is never remembered as if it were fresh
  const k = farm.id + '|' + key, m = memo.get(k);
  if (m && Date.now() - m.at < ms) return m.p;
  const p = load();
  memo.set(k, { at: Date.now(), p });
  p.catch(() => memo.delete(k));            // a failure is not kept
  return p;
}
const helloKey = farm => `${KEEP}${farm.id}|hello`;
// hello is the platform's own answer (not FarmNet's): offline, the kept one stands in, and is not remembered as fresh
const helloOf = farm => kept(farm, 'hello', 5 * 60000, () => fn(FN, { farm: farm.id, action: 'hello' }, { quiet: true })
  .then(h => { keepPut(helloKey(farm), h); return h; }, e => {
    const c = unreached(e) ? keepGet(helloKey(farm)) : null;
    if (!c) throw e;
    memo.delete(farm.id + '|hello');
    return c.v;
  }));
// who may change FarmNet here, and what the function knows: { may, actions } (a window's settings, farmview/device.js)
// A program's window opened before the page has read everything (the kept copy on screen, or its lists on their way) has a ctx that may
// not change anything. It asks FarmNet itself, the programs and recipes anew, so that Edit does not depend on when the row was
// pressed (owner, 25 Dec 2026: "fix the missing edit button"). → { ctx, recipes, programs }, as given when the person may not;
// ctx.noAnswer: FarmNet did not say, which is not a no
export async function readyCtx(ctx, c, recipes, programs) {
  const same = { ctx, recipes, programs };
  if (ctx.may) return same;
  try {
    const h = await mayChange(ctx.farm); if (!h.may) return same;
    const [r, p] = await Promise.all([askNow(ctx.farm, 'formulas', { id: c.id }), askNow(ctx.farm, 'irrigation_programs', { id: c.id })]);
    if (!Array.isArray(r) || !Array.isArray(p)) throw new Error('no list');
    c.names = { programs: p.map(x => x.NM), recipes: r.map(x => x.NM) };   // for Copy…, as the page sets them
    return { ctx: { ...ctx, may: true, actions: h.actions }, recipes: r, programs: p };
  } catch { return { ...same, ctx: { ...ctx, may: false, noAnswer: true } }; }
}
export const mayChange = farm => helloOf(farm).then(h => ({ may: !!h?.connected && !!h.may_control, actions: h?.actions || {} }));

// which zones each valve waters (0288), the platform's own answer: kept for the copy and for a day without network; fresh: after a change
export function valveZones(farm, fresh = false) {
  const k = `${KEEP}${farm.id}|valve_zones`, copy = e => { const c = keepGet(k); if (!c) throw e; return c.v; };
  if (replaying && wants && !keepGet(k)) wants.set(k, { load: () => rpc('valve_zones', { p_farm: farm.id }, { quiet: true }) });
  if (replaying) return Promise.resolve().then(() => copy(new Error('the bays are not kept on this device yet')));
  if (fresh) memo.delete(`${farm.id}|valve_zones`);
  return kept(farm, 'valve_zones', 60000, () => rpc('valve_zones', { p_farm: farm.id }, { quiet: true }).then(v => { keepPut(k, v); return v; }, e => { if (!unreached(e)) throw e; return copy(e); }));
}

// every signal source FarmNet has, flat: { id, label, unit, dec, group, path }
export const GROUPS = { general: 'General', climate: 'Climate', irrigate: 'Irrigation', energy: 'Energy' };
export const sourcesOf = farm => kept(farm, 'sources', 10 * 60000, async () => {
  const d = await ask(farm, 'sources', { climate: 1, irrigate: 1, general: 1, energy: 1 }) || {};
  const out = [];
  const walk = (n, group, path) => {
    const label = String(n.label ?? '').replace(/\s+/g, ' ').trim();
    if (Array.isArray(n.children) && n.children.length) { n.children.forEach(c => walk(c, group, label ? [...path, label] : path)); return; }
    if (typeof n.id === 'string' && n.id.includes('/')) out.push({ id: n.id, label, unit: n.unit || '', dec: Number(n.decm ?? 2), group, path });
  };
  Object.entries(d).forEach(([g, list]) => (Array.isArray(list) ? list : []).forEach(n => walk(n, g, [])));
  return out;
});

// the sensors on the Overview, as ticked on the old Sensors tab: what its graph (explorer.js) starts with; without any, the weather station and the greenhouse sensor
const PIN_KEY = farm => 'fbc_fn_pins_' + farm.id;
const DEFAULT_PINS = ['Outdoor Temp', 'Outdoor RH', 'Outdoor Light', 'Wind Speed', 'Air Temp', 'Relative RH', 'Light Intensity', 'Dissolved Oxygen'];
export const MAX_PINS = 8;
export function pinsOf(farm, sources) {
  let ids = null;
  try { ids = JSON.parse(pref.get(PIN_KEY(farm)) || 'null'); } catch { ids = null; }
  if (Array.isArray(ids)) return ids.map(i => sources.find(s => s.id === i)).filter(Boolean).slice(0, MAX_PINS);
  const picked = [];
  DEFAULT_PINS.forEach(l => { const s = sources.find(x => x.group === 'general' && x.label === l); if (s) picked.push(s); });
  return picked.slice(0, MAX_PINS);
}

// a mouse button or a finger down anywhere: the 5-s re-read waits for it to be let go (a drag, a press on a button)
let pressedAt = 0;   // when; a release never seen (let go outside the window) counts for 20 s at most
try {
  document.addEventListener('pointerdown', () => { pressedAt = Date.now(); }, true);
  ['pointerup', 'pointercancel', 'dragend', 'drop'].forEach(t => document.addEventListener(t, () => { pressedAt = 0; }, true));
} catch { /* no document */ }

// ── the frame every tab shares ──────────────────────────────────────────────
let token = 0;   // a newer page or refresh wins: an older one draws nothing
const READ_ONLY = 'Read only: the farm admin and the farm manager may send commands.';

// 19 Nov 2026 (owner: "more compact"): no sentence under the tabs any more (the blurb the tabs pass is not shown; only
// a person who may not send commands is told so), and Refresh is a button with no text, lifted by the shell into the
// tool bar next to the unit buttons (class tb-refresh, app.js collectActions). What was printed beside it — the time of
// the reading, "again every minute", "updating…" — is its tooltip.
const refreshButton = (onclick, tip) => {
  const b = el('button', 'btn btn-sm btn-icon tb-refresh'); b.type = 'button';
  b.append(icon('refresh')); b.setAttribute('aria-label', 'Refresh'); b.title = tip;
  b.onclick = () => { resumeFarmnet(); onclick(); };   // asked by hand: FarmNet is tried now, even during a pause
  return b;
};
// "Not connected to FarmNet · last update 20 Nov 12:11", over a page drawn from what was kept (null: nothing kept)
// Owner, 16 Dec 2026: every FarmNet page reads FarmNet again by itself every 30 s while it is on screen (Overview did once a
// minute, the others only when FarmNet had not answered), one read at a time — the next is planned when the last one has
// ended, answered or not — and says in the tool bar how old what it shows is: "FarmNet 20:32", and (until 21 Dec 2026) past
// 45 s a yellow chip ("not updated · 2 min old", "kept copy · 13 h old"), red while FarmNet does not answer.
// 21 Dec 2026: every 5 s (LIVE above: only the live reads go to FarmNet then); 30 s after FarmNet did not answer.
// 21 Dec 2026 (owner): the chip went, the time and Refresh turn yellow past 30 s, red while FarmNet does not answer (fnBadge).
const EVERY = 5000;
const RETRY = 30000;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const when = at => { const s = farmLocal(new Date(at).toISOString()); return `${Number(s.slice(8, 10))} ${MON[Number(s.slice(5, 7)) - 1]} ${s.slice(11, 16)}`; };
// some: FarmNet answered part of the page; what it did not is as old as `at` at most
function offlineBadge(at, some = false, line = false) {
  const b = el('div', 'fn-offline'); b.setAttribute('role', 'status');
  const x = el('span', 'fn-offline-x', '✕'); x.setAttribute('aria-hidden', 'true');
  const l = farmnetLink()?.long, head = line ? 'FarmNet is answering, one question at a time' : l ?? (some ? 'FarmNet did not answer everything' : 'Not connected to FarmNet');
  b.append(x, el('span', null, `${head} · ${!at ? 'nothing kept on this computer yet' : some ? `some values are from ${when(at)}` : `last update ${when(at)}`}`));
  b.title = line ? 'What is still missing comes as soon as FarmNet has answered.' : farmnetPaused() ? 'FarmNet has not answered several times in a row. It is tried again once a minute; Refresh tries now.'
    : 'FarmNet did not answer. It is asked again every 30 seconds.';
  return b;
}
// a head with nothing to say is not drawn (its buttons are in the tool bar)
const headOf = (note, refresh) => {
  const h = pageHead(null, note, refresh);
  if (!note) h.style.display = 'none';
  return h;
};
export const ageText = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : s < 129600 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} d`; };

// The freshness badge of every FarmNet page and of Farm view (owner, 21 Dec 2026: "use this standard to all FarmNet data
// pages"): the sign of where what is on screen came from — always: the farm (FarmNet's local server), the cloud, or this
// computer (a kept copy) —, the time FarmNet gave it, and Refresh. Past AGE_WARN the time and Refresh turn yellow, red while
// FarmNet does not answer; Refresh turns while a read is under way (only then, not during a pause). No "· 2 min old" chip
// any more: the age is in the tooltip and in a line read aloud. A time of another day carries its date ("20 Dec 22:35").
export const AGE_WARN = 30000;
const stampOf = at => {
  const s = farmLocal(new Date(at).toISOString()), today = farmLocal(new Date().toISOString());
  return s.slice(0, 10) === today.slice(0, 10) ? s.slice(11, 16) : when(at);
};
const FROM = { farm: 'FarmNet\'s local server at the farm', cloud: 'FarmNet\'s cloud server', kept: 'the copy kept on this computer' };
// refresh: the page's own Refresh button. box.paint({ at, via, down, reading, warn, why, lists }): at, ms of FarmNet's answer (0: none
// yet); via 'farm' | 'cloud' | 'kept'; down, FarmNet does not answer; reading, a read under way; warn, yellow or not whatever
// the age (Farm view's own rule; left out: past AGE_WARN); why, the end of the tooltip; aloud, the line read aloud; lists, the
// live values are there, the lists still on their way ("· updating").
export function fnBadge(refresh) {
  const box = el('span', 'tb-refresh fn-tb fn-badge');
  // the line read aloud says the state only (no age, which changes every 5 s): a screen reader is told when it changes
  const readAt = el('span', 'hint fn-read-at'), aloud = el('span', 'sr-only');
  aloud.setAttribute('role', 'status');
  box.append(readAt, refresh, aloud);
  const say = t => { if (aloud.textContent !== t) aloud.textContent = t; };
  box.paint = st => {
    const at = st.at || 0, down = !!st.down && !!at;
    const age = at ? Date.now() - at : 0;
    const warn = !down && (at ? (st.warn ?? age > AGE_WARN) : !!st.warn);
    box.classList.toggle('is-warn', warn);
    box.classList.toggle('is-down', down);
    box.classList.toggle('is-reading', (!!st.reading && (warn || down)) || !!st.lists);
    if (!at) { readAt.replaceChildren('FarmNet'); readAt.title = st.why || ''; say(st.aloud ?? ''); return; }
    const via = FROM[st.via] ? st.via : 'cloud';
    const sign = icon(via === 'kept' ? 'monitor' : via);
    sign.classList.add('fn-via', 'is-' + via);
    const l = down ? farmnetLink() : null;     // which link is broken, when it is known
    readAt.replaceChildren(sign, (l ? l.short + ' · ' : 'FarmNet ') + stampOf(at) + (st.lists ? ' · updating' : ''));
    readAt.title = `${l ? l.long + '. ' : ''}Read from FarmNet on ${when(at)}, ${ageText(age)} ago, through ${FROM[via]}.${st.why ? ' ' + st.why : ''}`;
    say(st.aloud ?? (down ? (l?.long ?? 'FarmNet not answering') : warn ? (via === 'kept' ? 'FarmNet: kept copy, not updated' : 'FarmNet: not updated') : ''));
  };
  return box;
}

// the age of what a page shows, from its mount: fnAt (when FarmNet gave it), fnKept (drawn from the answers kept on this
// computer), fnVia (the way the answer came), fnDown (the last read found FarmNet not answering), fnReading (a read under
// way), fnLists (when the oldest list still on its way was read: a page opened on its live values), fnWaits (the first part of
// the page still waiting for its lists). One clock a mount repaints it
// every 5 s.
const LATE = { programs: ['Its programs and runs are', ': they cannot be used until they have come.'], each: ['Its programs and runs are', ': each program can be used as soon as it has been read.'],
  tanks: ['Its tanks, cleaning and runs are', ': the programs can be used, the rest in a moment.'], history: ['What ran is', '.'] };
function paintAge(mount) {
  const box = mount._age;
  if (!box?.isConnected) return;
  const d = mount.dataset, down = d.fnDown === '1', behind = down || d.fnKept === '1' ? 0 : Number(d.fnLists) || 0;
  box.paint({ lists: !!behind,
    at: Number(d.fnAt) || 0, via: d.fnKept === '1' ? 'kept' : d.fnVia, down, reading: d.fnReading === '1',
    why: down ? (farmnetPaused() ? 'FarmNet has not answered several times in a row: it is tried again once a minute; Refresh tries now.' : 'FarmNet does not answer: it is asked again every 30 seconds.')
      : behind ? (LATE[d.fnWaits] || LATE.programs).join(` from ${when(behind)} and being read again now`)
      : 'Its live values are read again every 5 seconds while the page is open, the rest every 30 seconds.',
  });
}
function ageBox(mount, refresh) {
  const box = fnBadge(refresh);
  mount._age = box;
  if (!mount._ageClock) {
    mount._ageClock = setInterval(() => {
      if (!mount.isConnected) { clearInterval(mount._ageClock); mount._ageClock = null; return; }
      paintAge(mount);
    }, 5000);
  }
  return box;
}

// the live reads each page asked at its last draw ([{ action, args }]), sent again together as its next draw starts; kept on
// this computer, so that a page opened after a reload asks them at once too
const liveKey = (farm, blurb) => `${KEEP}${farm.id}|livereads|${String(blurb ?? "irrigation").slice(0, 60)}`;
// a page's read, with the badge told that it is under way (Refresh turns while the page is late and FarmNet is asked)
export function page(mount, farm, blurb, draw, opts = {}) {
  const run = pageOnce(mount, farm, blurb, draw, opts);
  const my = token;                         // pageOnce took its token before its first wait
  mount.dataset.fnReading = '1'; paintAge(mount);
  return run.finally(() => { if (my === token) { mount.dataset.fnReading = '0'; paintAge(mount); } });
}
// a page drawn before its lists: nothing in it takes a press, a key or a selection, except the head of its cards and a block
// that says which part it needs (data-fn-part), once that part has come
// (the zone chips lifted into the tool bar and the alarms line need no list: never locked, 29 Dec 2026)
// (Stop the run, an icon inside the water path: what holds it is locked piece by piece around it, 29 Dec 2026)
const lock = (x, on) => {
  if (x.classList.contains('is-urgent')) return;
  if (on && x.querySelector('.is-urgent')) [...x.children].forEach(k => lock(k, on)); else x.inert = on;
};
const lockLists = (body, waits) => [...body.children].filter(c => !c.classList.contains('tb-lift') && !c.classList.contains('fn-alarms')).forEach(c => (c.classList.contains('fc-card')
  ? [...c.children].forEach(x => lock(x, (!x.classList.contains('fc-head') || x.classList.contains('fc-subhead')) && waits(x.dataset.fnPart))) : c.inert = waits()));
async function pageOnce(mount, farm, blurb, draw, opts = {}) {
  const my = ++token;
  const every = opts.every ?? EVERY;
  // the next beat is every 5 s from this one's start, as FarmNet's web (not 5 s after its answer); a draw for a part of the lists
  // (opts.part) is no beat: it keeps the time of the one before it
  const part = !!(opts.auto && opts.part), started = part ? opts.part : Date.now();
  // the first reading of a page just opened, or a beat: what kept answers may stand for (keptForNow); a Refresh by hand and the
  // reading after a command ask everything
  const mode = opts.auto ? 'beat' : !opts.quiet && !opts.noStale && !opts.byHand ? 'open' : false;
  // one request, at once; the draw that follows an opening's lists takes the live values just read (no more asked of FarmNet)
  const was = autoRead;
  if (mode === 'beat' && opts.partly) autoRead = mode;
  liveReuse = part ? PART_REUSE_MS : LIVE_REUSE_MS;
  if (mode) (keepGet(liveKey(farm, blurb))?.v || []).forEach(r => ask(farm, r.action, r.args).catch(() => {}));
  autoRead = was;
  let partly = null;                        // drawn on its live values, its lists still on their way (liveFirst)
  const again = (q, auto = false, forPart = false) => page(mount, farm, blurb, draw, { ...opts, quiet: q, auto, partly: auto && partly ? partly.since : 0, part: forPart ? started : 0 });
  const hello = helloOf(farm);              // FarmNet is asked at once, while the kept copy is drawn
  hello.catch(() => {});
  let staleBtn = null;                      // the Refresh of the kept copy on screen, to say when FarmNet did not answer
  const refreshBtn = tip => refreshButton(() => page(mount, farm, blurb, draw, { ...opts, quiet: false, noStale: true, auto: false }), tip);

  // 1. the kept copy, if there is one and it holds everything the page asks
  let shownStale = false;
  let kh = !opts.quiet && !opts.noStale ? keepGet(helloKey(farm)) : null;
  // a computer that never opened FarmNet: the platform's own hello first (FarmNet is not asked for it)
  if (!kh && mode === 'open') { mount.textContent = ''; mount.append(loading('Asking FarmNet…')); await hello.catch(() => {}); if (my !== token) return; kh = keepGet(helloKey(farm)); }
  if (kh?.v?.connected) {
    const h0 = kh.v, tried = new Set();
    // each draw from what is kept lasts no longer than the draw itself; between two, what it had not is asked of the platform's store
    for (let round = 0; round < PULL_ROUNDS; round++) {
      const ctx0 = { farm, may: false, actions: h0.actions || {}, fresh: false, stale: true, waits: () => false, live: () => mount.isConnected && my === token, redraw: () => {} };
      ctx0.programs = ctx0;
      const body0 = el('div', 'fn-page fn-stale'), want = new Map();
      replaying = true; missed = false; oldest = Infinity; wants = want;
      let ok = true;
      try { await draw(ctx0, body0); } catch { ok = false; } finally { replaying = false; wants = null; }
      if (my !== token) break;
      if (ok && !missed && mount.isConnected) {
        const at = Number.isFinite(oldest) ? oldest : kh.at;
        staleBtn = refreshBtn(`Refresh · last reading ${farmLocal(new Date(at).toISOString()).slice(5, 16).replace('T', ' ')} · updating…`);
        mount.dataset.fnAt = String(at); mount.dataset.fnKept = '1'; mount.dataset.fnDown = '0';
        mount.replaceChildren(headOf(null, ageBox(mount, staleBtn)), body0);
        paintAge(mount);
        shownStale = true;
      }
      if (!want.size || !(await pullKept(want, tried)) || my !== token) break;
    }
    if (my === token) pulled.clear();
  }
  if (my !== token) return;
  if (!opts.quiet && !shownStale) { mount.textContent = ''; mount.append(loading('Asking FarmNet…')); }

  // 2. FarmNet itself
  const onScreen = shownStale || (opts.quiet && mount.querySelector('.fn-page'));
  // read again later, while the page is on screen (not while the window is hidden, not while a drawer is open, and — with a
  // re-read every 5 s, 21 Dec 2026 — not while somebody types in a field of the page or has text of it selected: the page is
  // drawn again whole, which would take the field or the selection away)
  const busy = () => {
    if (Date.now() - pressedAt < 20000 || mount.querySelector('.is-dragging')) return true;   // a drag or a press under way (a recipe)
    const a = document.activeElement;
    if (a && mount.contains(a) && a.matches('input:not([type=checkbox]):not([type=radio]), select, textarea, [contenteditable]')) return true;
    const s = document.getSelection?.();
    return !!(s && !s.isCollapsed && s.anchorNode && mount.contains(s.anchorNode));
  };
  const later = (ms, forPart = false) => {
    if (!ms) return;
    const tick = () => {
      if (!mount.isConnected || my !== token) return;
      if (document.visibilityState !== 'visible' || document.querySelector('aside.drawer, dialog.pop[open]') || busy()) { setTimeout(tick, EVERY); return; }
      again(true, true, forPart);
    };
    setTimeout(tick, ms * farmnetSlow());   // fewer re-reads while FarmNet's cloud is not answering
  };
  const failedAsk = e => {
    // a failed re-read keeps what is on screen; FarmNet not answering is said by the badge, anything else by a toast
    if (unreached(e)) {
      const at = Number(mount.dataset.fnAt) || Date.now();
      mount.querySelectorAll('.fn-page.fn-stale').forEach(p => p.classList.remove('fn-stale'));
      const pg = mount.querySelector('.fn-page');
      // written again each time: the link that is broken may not be the one of the last reading
      pg?.querySelector(':scope > .fn-offline')?.remove();
      pg?.prepend(offlineBadge(at));
      if (staleBtn) staleBtn.title = `Refresh · ${didNot()} · last update ${when(at)}`;
      mount.dataset.fnDown = '1'; paintAge(mount);
      later(Math.max(every, RETRY));
      return;
    }
    // an automatic re-read that went wrong otherwise says nothing (the badge turns yellow); one asked for says it
    if (!opts.auto) toast(`FarmNet: ${e.message}`, 'bad');
    if (shownStale && staleBtn) staleBtn.title = `Refresh · ${inLine(e) ? 'FarmNet is still answering others' : 'not read'}: this is the last reading`;
    paintAge(mount);
    later(Math.max(every, RETRY));   // an error that is not "no answer" is not asked again every 5 s (21 Dec 2026)
  };
  // nothing on screen and nothing kept: say so, and when FarmNet is only out of reach, try again by itself
  const nothing = e => {
    mount.textContent = '';
    if (inLine(e)) { mount.append(el('div', 'note', e.message)); later(Math.max(every, 5000)); return; }
    if (!unreached(e)) { mount.append(el('div', 'note bad', e.message)); return; }
    const n = offlineBadge(null); n.classList.add('fn-offline-alone');
    mount.append(n);
    later(RETRY);
  };
  let h;
  // a page opened with the farm's hello kept less than OPEN_MAX ago draws at once with it (the fresh one is on its way, for
  // the next beat): the opening is one trip to FarmNet, not hello first and the page after
  const kh1 = mode === 'open' ? keepGet(helloKey(farm)) : null;
  if (kh1?.v?.connected && Date.now() - kh1.at < OPEN_MAX) h = kh1.v;
  else try { h = await hello; } catch (e) {
    if (my !== token) return;
    if (onScreen) { failedAsk(e); return; }
    nothing(e); return;
  }
  if (my !== token) return;
  if (!h?.connected) {
    mount.textContent = '';
    mount.append(pageHead(null, 'FarmNet\'s own controller, live: irrigation, mixing, climate, sensors and alarms.'),
      el('div', 'note', `${farm.name} has no FarmNet controller set up on the platform. The controller's address, device number and key are kept as secrets of the function farmnet (FARMNET_${(farm.code || '').toUpperCase()}_URL, _DEVICE, _KEY); the owner sets them.`));
    return;
  }
  // what a person presses must be as FarmNet has it: while a list drawn is still being read again nothing can be pressed (ctx.may
  // false, lockLists below) but what asks nothing of the lists — ctx.partly: Stop the run, sooner than before.
  // Part by part (22 Dec 2026): waits(part), that part's lists are not all here; waits(), those of any part a press is built on
  // (history is only shown). ctx.programs: the same ctx, whose `may` waits only for the lists every program needs; a program's
  // own reading is waits('program:<its number>')
  const own = (mode === 'open' ? opts.liveFirst : mode === 'beat' && opts.partly) ? { first: mode === 'open', since: mode === 'open' ? started : opts.partly, at: Infinity, parts: opts.parts, late: new Map() } : null;
  const waits = p => !!own && [...own.late.values()].some(x => (p ? needs(p, x) : x !== 'history'));
  // its own members, none inherited: a command is run with a copy of it ({ ...ctx }, registry.js)
  const ctxOf = part => ({
    farm, get may() { return !!h.may_control && !waits(part); }, get partly() { return !!h.may_control && waits(); }, waits, actions: h.actions || {}, fresh: !opts.quiet,
    live: () => mount.isConnected && my === token,
    // after a command: in place, no "Asking…"; everything asked again (not an automatic re-read)
    redraw: () => { if (mount.isConnected) again(true, false); },
  });
  const ctx = ctxOf();
  ctx.programs = ctxOf('programs');
  const body = el('div', 'fn-page');
  let failed = null;
  const had = answered;
  fellBack = Infinity; silent = false;         // the reads below that FarmNet did not answer, drawn from what was kept
  autoRead = mode;                            // kept answers stand for the non-live reads (keptForNow)
  liveReuse = part ? PART_REUSE_MS : LIVE_REUSE_MS;
  lists = own;
  let drawn = () => {};
  if (own?.first) bgHold = Promise.race([new Promise(r => { drawn = r; }), new Promise(r => setTimeout(r, HOLD_MAX))]);
  const mine = liveSeen = [];                  // this draw's own list: an older draw that ends meanwhile leaves it alone
  try { await draw(ctx, body); } catch (e) { failed = e; } finally {
    drawn();
    if (liveSeen === mine) { autoRead = false; liveSeen = null; lists = null; }
    if (my === token && !failed) {
      const seen = new Map(mine.filter(r => r.farm.id === farm.id).map(r => [`${r.action}|${stable(keyArgs(r.args))}`, { action: r.action, args: r.args }]));
      const list = [...seen.values()], was = keepGet(liveKey(farm, blurb));
      if (!was || JSON.stringify(was.v) !== JSON.stringify(list)) keepPut(liveKey(farm, blurb), list);
    }
  }
  // an older page that ended meanwhile returns first: it must not take or wipe what the newer one's reads recorded
  if (!ctx.live()) return;
  const fb = fellBack; fellBack = Infinity;
  if (failed) {
    if (onScreen) { failedAsk(failed); return; }   // what is on screen is better than an error
    if (unreached(failed) || inLine(failed)) { nothing(failed); return; }
    body.replaceChildren(el('div', 'note bad', failed.message));
  }
  const offline = Number.isFinite(fb);
  partly = own && Number.isFinite(own.at) ? own : null;
  mount.dataset.fnLists = partly ? String(partly.at) : '0';
  mount.dataset.fnWaits = waits('programs') ? 'programs' : own && [...own.late.values()].some(x => String(x).startsWith('program:')) ? 'each' : waits() ? 'tanks' : 'history';
  if (partly) lockLists(body, waits);
  if (offline) body.prepend(offlineBadge(fb, answered > had || !silent, !silent));
  // drawn for a part of its lists: its live values are those of the draw before
  if (!part || offline || mount.dataset.fnKept === '1') mount.dataset.fnAt = String(offline ? fb : Date.now());
  mount.dataset.fnKept = offline ? '1' : '0';
  mount.dataset.fnDown = offline && silent ? '1' : '0';
  mount.dataset.fnVia = lastVia || 'cloud';   // an answer with no `via` came the only way there is, the cloud
  const refresh = refreshButton(() => page(mount, farm, blurb, draw, { ...opts, quiet: false, auto: false, byHand: true }), offline
    ? `Refresh · ${silent ? didNot() : 'FarmNet is still answering'} · last update ${when(fb)} · asked again by itself`
    : `Refresh · read ${farmLocal(new Date().toISOString()).slice(11)}${every ? ' · live values again every 5 s' : ''}`);
  mount.replaceChildren(headOf(opts.commands && !h.may_control ? READ_ONLY : null, ageBox(mount, refresh)), body);
  paintAge(mount);
  later(offline && silent ? Math.max(every, RETRY) : every && Math.max(1000, every - (Date.now() - started)));
  // the lists have come, or all those of a part something can be pressed in: drawn at once, the live values just read taken as
  // they are (PART_REUSE_MS); the beat, if it is first
  if (partly && every) {
    const left = new Map([...partly.late].filter(([k]) => bgKeys.has(k)));
    // does part p, now here, free something: the tanks only once nothing but what ran is still on its way
    const here = p => p !== 'history' && ![...left.values()].some(x => (p === 'tanks' ? x !== 'history' : needs(p, x) || (p === 'all' && x === 'programs')));
    onList = k => { const p = left.get(k); if (left.delete(k) && my === token && here(p)) later(1, true); };
    if ([...new Set(partly.late.values())].some(here)) later(1, true);
    // one still in line: at the next beat, not at once
    bgRun.then(() => later(Date.now() - bgLine < 1000 ? every : 1, true));
  }
}

// ── small pieces ────────────────────────────────────────────────────────────
export function card(title, ...right) {
  const c = el('div', 'card card-pad fc-card');
  const head = el('div', 'fc-head');
  head.append(el('h3', null, title));
  if (right.length) head.append(el('div', 'spacer'), ...right);
  c.append(head);
  return c;
}
export const bad = e => el('div', 'note bad', e);
export const link = (href, text) => { const a = el('a', 'btn btn-sm btn-ghost', text); a.href = href; return a; };

function vals(list) {
  const row = el('div', 'cx-vals');
  (list || []).forEach(d => {
    const v = el('div', 'cx-val');
    const s = show(d.V);
    v.append(el('span', 'cx-v', s), el('span', 'cx-u', s === '—' ? '' : (d.U || '')), el('span', 'cx-l', d.N || ''));
    row.append(v);
  });
  return row;
}

export function unit(title, run, list, buttons, extra) {
  const u = el('div', 'fc-unit');
  const head = el('div', 'fc-unit-head');
  head.append(el('b', null, title));
  if (run !== undefined) head.append(el('span', 'pill ' + (run ? 'ok' : ''), run ? 'Running' : 'Idle'));
  u.append(head);
  if (extra) u.append(el('div', 'hint fc-next', extra));
  u.append(vals(list));
  if (buttons?.length) { const b = el('div', 'fc-btns'); b.append(...buttons); u.append(b); }
  return u;
}
export const nextOf = x => x?.next && x.next !== '----' ? `next start ${short(x.next)}` : '';

// one press at a time: the button stays off until its drawer or command is done (a double click sent two commands)
export function btn(label, onclick, cls = 'btn btn-sm') {
  const b = el('button', cls, label); b.type = 'button';
  b.onclick = async () => { if (b.disabled) return; b.disabled = true; try { await onclick(b); } finally { b.disabled = false; } };
  return b;
}

export function table(heads, rows, numeric = []) {
  const w = el('div', 'table-wrap fc-table');
  const t = el('table'); const th = el('thead'); const tr = el('tr');
  heads.forEach((h, i) => tr.append(el('th', numeric.includes(i) ? 'num' : null, h))); th.append(tr);
  const tb = el('tbody');
  if (!rows.length) { const r = el('tr'); const td = el('td', 'hint', 'Nothing.'); td.colSpan = heads.length; r.append(td); tb.append(r); }
  rows.forEach(cells => {
    const r = el('tr');
    cells.forEach((x, i) => {
      if (x instanceof Node) { const td = el('td', numeric.includes(i) ? 'num' : null); td.append(x); r.append(td); }
      else r.append(el('td', numeric.includes(i) ? 'num' : null, x == null || x === '' ? '—' : String(x)));
    });
    tb.append(r);
  });
  t.append(th, tb); w.append(t);
  return w;
}

// a span of days chosen with a segmented control, kept on this computer
export function spanPicker(key, spans, onPick) {
  const cur = Number(pref.get(key) ?? spans[0][0]);
  const at = spans.some(s => s[0] === cur) ? cur : spans[0][0];
  const seg = el('div', 'seg');
  spans.forEach(([n, label]) => {
    const b = el('button', 'seg-btn', label); b.type = 'button'; b.setAttribute('aria-pressed', String(n === at));
    b.onclick = () => { if (n === at) return; pref.set(key, String(n)); onPick(); };
    seg.append(b);
  });
  return { at, seg };
}
export const DAY_SPANS = [[0, 'Today'], [1, '2 days'], [6, '7 days']];
export const range = back => { const day = farmDate(); return { start: ymd(addDays(day, -back)), stop: ymd(day) }; };

// the centres and their full status (detail: the valve, the mixers, the disinfection, the tanks)
export async function centres(farm) {
  const cs = await ask(farm, 'centres') || [];
  const det = await Promise.all(cs.map(c => soft(ask(farm, 'irrigation_detail', { id: c.id }))));
  const now = Date.now();
  // statusAt: when FarmNet gave the status (its runList's countdowns count from then): now, or the time of a kept copy or of a
  // live answer taken again (liveReuse)
  return cs.map((c, i) => ({ ...c, status: det[i], statusAt: keptAtOf(det[i]?.v) ?? liveAt.get(det[i]?.v) ?? now }));
}
