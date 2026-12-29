// Supabase over plain fetch. No SDK, no build step — the console is served as
// static files and everything the browser needs is the project URL and the
// public anon key, which is public by design: row-level security is the guard.

// The farm box (offline Naked Heart on the FarmNet PC, heart-box/, 17 Dec 2026): the box serves these same files with
// one more script, /offline/box.js, which sets globalThis.HEART_BOX before this module runs. Then every call goes to the
// box (its own copy of the reads, FarmNet through its farmnet handler) and the sign-in is a person's PIN. Online, at
// heart.nkd.farm, HEART_BOX is never set and nothing here changes.
export const BOX = globalThis.HEART_BOX && typeof globalThis.HEART_BOX.farm === 'string' ? globalThis.HEART_BOX : null;
export const URL_BASE = BOX ? location.origin : 'https://azfiajzhzewjcblbltmp.supabase.co';
export const ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF6ZmlhanpoemV3amNibGJsdG1wIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODkyMDg5NzQsImV4cCI6MjEwNDc4NDk3NH0.0wakTe-gKANg4w6sfxyNfn8nhfgDGW2O7O60WvMI1mY';

const KEY = 'fbc_session';
let session = null;
try { session = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { session = null; }
// this tab's session is in the storage the other tabs share (false in a private window that refuses it): only then
// can what the storage holds say that another tab signed out or that somebody else signed in (review 16 Nov 2026)
let stored = !!session;

export const getSession = () => session;

function save(s) {
  session = s;
  try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY); stored = !!s; }
  catch { stored = false; /* private window: the session lives for this tab only */ }
}
// what the shared storage holds; undefined when there is no storage to ask
const keptSession = () => { try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return undefined; } };

// The session is ended on the server too, best effort and never waited for: a forgotten tab's refresh token must
// not outlive the sign-out. scope=local: only this sign-in, not the person's other computers.
function logout(s) {
  if (!s?.access_token) return;
  try {
    fetch(URL_BASE + '/auth/v1/logout?scope=local', {
      method: 'POST', keepalive: true, headers: { apikey: ANON, Authorization: 'Bearer ' + s.access_token },
    }).catch(() => { /* offline or already ended: the token expires by itself */ });
  } catch { /* no fetch */ }
}

// This tab's session ends while the storage is not this tab's to clear: another tab signed out, or somebody else
// signed in there (review 16 Nov 2026, the shared office computer). app.js shows the form (fbc:session-ended).
function endHere() {
  if (!session) return;
  const s = session;
  session = null;
  logout(s);
  dispatchEvent(new CustomEvent('fbc:session-ended'));
}

// Another tab signed out, signed somebody else in, or refreshed the same person's token: this tab follows it.
addEventListener('storage', e => {
  if (e.key !== KEY && e.key !== null) return;          // null: the whole storage was cleared
  let s = null;
  if (e.key === KEY) { try { s = JSON.parse(e.newValue || 'null'); } catch { s = null; } }
  if (!session) {
    // signed in in another tab while this one shows the form: app.js starts here too
    if (s?.access_token && s.user?.id) { session = s; stored = true; dispatchEvent(new CustomEvent('fbc:session-started')); }
    return;
  }
  // the farm box's PIN session has no refresh token: the same person signing in again in another tab is theirs too
  // (heart-test 17 Dec 2026: this tab used to sign itself out)
  if ((s?.refresh_token || (s?.box && s.access_token)) && s.user?.id && s.user.id === session.user?.id) { session = s; stored = true; return; }
  endHere();
});

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message); this.name = 'ApiError'; this.status = status; this.body = body;
  }
}

// The entrance screen (0301–0302, kiosk.js): while a person's PIN is acting, their ticket rides on every database and
// function call, and the database treats the screen as that person. Never on /auth or /storage (their CORS lists no
// such header, and the storage refuses the screen anyway). Kept in memory only: a reload is back to view-only.
let kioskTicket = null;
// Ending it drops the reads kept on this device while the person acted: their rights may have shown more than the
// screen's own, and the Overview drawn next must not start from them (verifier, 14 Dec 2026).
export const setKioskTicket = async t => {
  const had = kioskTicket;
  kioskTicket = t || null;
  if (had && !kioskTicket) { try { await caches.delete(DATA_CACHE); } catch { /* nothing kept */ } }
};
const ticketFor = path => kioskTicket && /^\/(rest|functions)\/v1\//.test(path) ? { 'x-kiosk-ticket': kioskTicket } : {};

// The database's own words, said as a person would (stress test 22 Dec 2026: a device code used twice answered "duplicate key
// value violates unique constraint device_farm_code", a figure too long "numeric field overflow"). Only Postgres' own
// sentences: a refusal our functions word themselves, under the same codes, goes as it came. The answer as it was stays in
// ApiError.body; a statement timeout keeps its words, rpc() reads them to ask again.
export function plainRefusal(body) {
  const m = String(body?.message || '');
  if (/^duplicate key value violates/.test(m)) {
    // "Key (COALESCE(farm_id, '0…'::uuid), lower(code))=(7e27…, p1) already exists.": the code or the name is said, only when the
    // key can be told apart for certain; anything else gets the general sentence
    const [, key, val] = String(body.details || '').match(/^Key \((.+)\)=\((.*)\) already exists/) || [];
    let depth = 0; const cols = [''];
    for (const c of key || '') { if (c === '(') depth++; if (c === ')') depth--; if (c === ',' && !depth) cols.push(''); else cols[cols.length - 1] += c; }
    const vals = (val || '').split(', '), at = cols.findIndex(c => /^(lower\()?(\(?(TRIM\(BOTH FROM )?)?(code|name|slug|email|title)\b[^,]*$/i.test(c.trim()));
    const word = at < 0 ? '' : cols[at].match(/code|name|slug|email|title/i)[0].toLowerCase(), v = vals[at];
    return word && vals.length === cols.length && v && v.length < 60 ? `The ${word} "${v}" is already used: choose another.` : 'This is already there: the same code, name or day is used once.';
  }
  if (/^numeric field overflow|out of range for type|^(integer|bigint|smallint) out of range/.test(m)) return 'A number is too large: check the figures.';
  if (/^date\/time field value out of range|^(date|timestamp) out of range/.test(m)) return 'A date is not possible: check the dates.';
  const bad = m.match(/^invalid input syntax for type ([a-z ]+)(?:: "([\s\S]*)")?/);
  if (bad) {
    const kind = /^(integer|bigint|smallint)/.test(bad[1]) ? 'a whole number' : /numeric|double|real/.test(bad[1]) ? 'a number' : /date|time/.test(bad[1]) ? 'a date or a time' : 'a value that can be used here';
    return bad[2] ? `"${bad[2].slice(0, 40)}" is not ${kind}.` : `A field is empty or is not ${kind}.`;
  }
  const empty = m.match(/^null value in column "([a-z_0-9]+)"/);
  if (empty) return `Something is missing: ${empty[1].replace(/_id$/, '').replace(/_/g, ' ')}.`;
  if (/violates check constraint/.test(m)) return 'A value is not allowed here: check the figures and the choices.';
  if (/violates foreign key constraint/.test(m)) return /^update or delete/.test(m) ? 'Something else still uses this, so it stays.' : 'Something chosen here no longer exists: open the page again.';
  return null;
}

async function raw(path, opts = {}, token) {
  const res = await fetch(URL_BASE + path, {
    ...opts,
    headers: {
      apikey: ANON,
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(token ? ticketFor(path) : {}),
      ...(opts.body && !(opts.body instanceof Blob) ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) {
    const msg = plainRefusal(body) || body?.error_description || body?.error?.message || body?.error ||
                body?.message || body?.msg || `request failed (${res.status})`;
    throw new ApiError(String(msg), res.status, body);
  }
  return body;
}

export async function signIn(email, password) {
  const s = await raw('/auth/v1/token?grant_type=password', {
    method: 'POST', body: JSON.stringify({ email, password }),
  });
  save({ ...s, expires_at: Date.now() + (s.expires_in ?? 3600) * 1000 });
  return session;
}

// On the farm box: a person's entrance-screen PIN (heart-box/src/auth.ts). The box's session has no refresh token: it
// lasts until 12 h unused or the box restarts, then the box answers 401 and the PIN is asked again.
export async function signInPin(pin) {
  const s = await raw('/offline/signin', { method: 'POST', body: JSON.stringify({ pin }) });
  save({ access_token: s.token, refresh_token: null, expires_at: Date.now() + 365 * 86400_000, box: true,
         user: { id: s.person.user_id, email: null, user_metadata: { name: s.person.name } } });
  return session;
}

export function signOut() {
  const s = session, kept = keptSession();
  // the storage holds somebody else's session (they signed in in another tab): it is theirs, and so are the copies
  const mine = !kept || (!!s && kept.user?.id === s.user?.id);
  if (mine) save(null); else session = null;
  logout(s);
  // What this device kept for offline reading belongs to the person who read
  // it; the next person at the office computer must not open the console on it.
  if (mine) forgetAll();
}

// one refresh at a time (0.7.162): after an hour idle the page and warm()'s readers all asked at once with the same token
let refreshing = null;
function refresh() {
  refreshing ||= doRefresh().finally(() => { refreshing = null; });
  return refreshing;
}
async function doRefresh() {
  if (!session) throw new ApiError('signed out', 401);
  // A session with nothing to renew it with — the farm box's PIN session (signInPin) — is over when the server answers
  // 401: 12 h unused, or the box restarted. It ends here as a refused refresh does, so app.js shows the PIN form again;
  // it used to throw a bare "signed out" that each page printed in red, with no way back but a reload (heart-test 17 Dec 2026).
  if (!session.refresh_token) {
    const kept = keptSession();   // the same person signed in again in another tab: their newer session is this tab's too
    if (kept?.access_token && kept.access_token !== session.access_token && kept.user?.id === session.user?.id) { session = kept; return session; }
    save(null);
    dispatchEvent(new CustomEvent('fbc:session-ended'));
    throw new ApiError('Your session has ended. Sign in again.', 401);
  }
  // another tab of the same person may have refreshed already: a refresh token works once, so asking with the old
  // one is refused, and a refused refresh signs this tab out (review 13 Oct 2026). Take what that tab stored.
  const kept = keptSession();   // undefined: no storage, this tab's own token
  if (stored && kept !== undefined && !(kept?.refresh_token && kept.user?.id && kept.user.id === session.user?.id)) {
    // signed out in another tab, or somebody else signed in there: a refresh would write this person's session back
    // over it (review 16 Nov 2026) — this tab's session ends instead
    endHere();
    throw new ApiError('Your session has ended. Sign in again.', 401);
  }
  if (kept && kept.refresh_token !== session.refresh_token) {
    session = kept;
    if (kept.expires_at > Date.now() + 60_000) return session;
  }
  // an answer landing after a sign-out, or after the next person signed in, is dropped (review 16 Nov 2026)
  const s0 = session;
  const overtaken = () => {
    if (session === s0) return null;
    if (session && session.user?.id === s0.user?.id) return session;   // another tab of the same person refreshed meanwhile
    throw new ApiError('signed out', 401);
  };
  let s;
  try {
    s = await raw('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', body: JSON.stringify({ refresh_token: session.refresh_token }),
    });
  } catch (e) {
    const newer = overtaken(); if (newer) return newer;
    // No signal is not a dead session. A refresh that never reached the server
    // used to land here too and throw a good session away, so an hour offline
    // meant signing in again — which cannot be done offline.
    if (!(e instanceof ApiError)) throw e;
    // a server that is busy or down (5xx, 429) has not refused anybody: keep the session and try later
    if (!(e.status === 400 || e.status === 401 || e.status === 403)) throw e;
    // A refused refresh is a dead session however it is worded: the token
    // expired, somebody revoked it, or the account itself is gone. Auth answers
    // 400 for that, and a 400 used to leave the console sitting in an empty
    // shell with nothing to sign in with. Whatever the wording, it is a 401.
    save(null);
    // the console reacts wherever it is, not only at start-up (0.7.112): app.js signs out and shows the form
    dispatchEvent(new CustomEvent('fbc:session-ended'));
    throw new ApiError('Your session has ended. Sign in again.', 401, e.body);
  }
  const newer = overtaken(); if (newer) return newer;
  save({ ...s, expires_at: Date.now() + (s.expires_in ?? 3600) * 1000 });
  return session;
}

// It refreshes a minute before expiry, and once more if the server disagrees
// about the clock.
async function live(path, opts) {
  if (Date.now() > (session.expires_at ?? 0) - 60_000) await refresh();
  try {
    return await raw(path, opts, session.access_token);
  } catch (e) {
    if (e.status !== 401) throw e;
    await refresh();
    return raw(path, opts, session.access_token);
  }
}

// ── offline: read only ─────────────────────────────────────────────────────
// Every read that succeeds is kept on this device; when the network is gone
// the same read is answered from that copy, and anything that would change the
// farm is refused. Nothing is queued: the phone app is the offline-first
// client, and a plan validated against a copy from this morning is not a
// decision anybody should find waiting on the server afterwards.
//
// A read is a GET or one of the RPCs below. An RPC not on the list is treated
// as a write, which is the safe mistake: a new read page that nobody added here
// says "needs a connection" offline, rather than a write replaying an old "ok".
const READ_RPCS = new Set([
  'trap_map', 'trap_spot', 'zone_health', 'zone_opinions', 'crop_calendar', 'crop_detail', 'crop_library', 'crop_map', 'table_board', 'orders', 'dashboard',
  'dev_reports', 'dev_report',   // Dev reports (0298): reads, kept like the others; decide_report is not one
  'family_tree', 'farm_market', 'farm_models', 'farm_network', 'harvest_overview',
  'issues', 'ipm', 'labour_week', 'maintenance', 'market_trends', 'people', 'team_setup', 'price_table', 'procedure',
  'procedures', 'purchasing', 'seedling_orders', 'reports', 'system_catalog', 'integration_status', 'task_families',
  'farm_holidays', 'zone_photos', 'pest_catalog', 'cases', 'case_detail', 'pest_overview', 'scouting_dates', 'pest_dot', 'basket_plan',
  'customers', 'yield_dashboard', 'step_harvests', 'labour_hours', 'money', 'forecast_review', 'field_corrections', 'to_decide', 'connections', 'farmnet_dashboard', 'camera_heatmap', 'camera_growth_view', 'camera_counts_view', 'robot_scouting', 'task_feedback_list', 'task_feedback_state', 'sump_history', 'zone_growth', 'removed_photos', 'ai_cost', 'ai_model_setting', 'ai_scan_state', 'ai_found', 'photo_chat', 'ipm_library', 'product_detail', 'product_changes', 'product_side_effects', 'spray_volumes', 'zone_treatments', 'scouting_day_light', 'scouting_thumbs', 'zone_panels', 'extra_scoutings', 'crop_tracking', 'scouting_people', 'scouting_coverage', 'unfiled_photos', 'photo_traps', 'farm_photos', 'dg_my_requests', 'dg_people', 'dg_day', 'greenhouse_days', 'greenhouse_day', 'person_history',
  'mcp_team', 'mcp_call_log', 'mcp_act_detail',   // Farm setup › AI (0242, 0271): reads
  'roadmap',   // the franchisor's roadmap board and questions (0292): the read; its saves and deletes are writes
  'chart_views',   // the saved graphs of FarmNet's sensors (29 Dec 2026): a read; save_chart_view and remove_chart_view are not
  'log_board', 'farm_log', 'bay_page', 'cultivar_yield', 'drain_now',   // the farm log and a bay's page (28 Dec 2026): reads; log_harvest, log_drain, log_treatment, log_planting, log_remove, save_seedling_line are writes
  'robot_map_view', 'robot_place', 'robot_day', 'robot_door', 'robot_acts', 'robot_here',   // the robot's page in Scouting (20261229100000, 20261229103000): reads, nothing there writes
  'farm_cameras',   // the fixed cameras of the farms, rows since 0309: the read; camera_assign and camera_unassign are writes
]);
const DATA_CACHE = 'fbc-data';   // sw.js leaves caches with this prefix alone

const isRead = (path, opts) => {
  if ((opts.method || 'GET') === 'GET') return true;
  const m = path.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
  return !!m && READ_RPCS.has(m[1]);
};

// One entry per person, per request and per argument list, under a URL the
// Cache API accepts. The person is part of the key: a franchisor and a farm
// manager at the same desk see different farms.
const keyOf = (path, opts) =>
  'https://offline.farmbox/' + encodeURIComponent(session?.user?.id || 'me') + path +
  (opts.body ? (path.includes('?') ? '&' : '?') + 'body=' + encodeURIComponent(opts.body) : '');

// at: when the request left, not when it answered (review 16 Nov 2026): a read that left before a save and answered
// after it holds the state from before the save, and cachedRpc must not take it for newer than that save
// The copy is written out before the first await (21 Nov 2026): the caller gets the same object at once, and a page that
// changed it in place used to have its change kept as the server's answer. x-saved-at lets pruneData date an entry
// without reading it.
async function remember(key, body, at = Date.now()) {
  try {
    const text = JSON.stringify({ saved_at: at, body });
    const c = await caches.open(DATA_CACHE);
    await c.put(key, new Response(text,
      { headers: { 'Content-Type': 'application/json', 'x-saved-at': String(at) } }));
  } catch { /* no Cache API (private window): offline simply has nothing to show */ }
}

async function recall(key) {
  try {
    const hit = await (await caches.open(DATA_CACHE)).match(key);
    return hit ? await hit.json() : null;
  } catch { return null; }
}

// Copies older than 45 days go (review 3 Oct 2026): one entry per week, period and day ever opened — a day's
// thumbnails are a few MB — and nothing pruned it until sign-out. Run once a visit, when the page is idle.
// Dated by the x-saved-at header (21 Nov 2026): parsing every entry froze the page for as long as its megabytes took;
// only a copy kept before the header existed is still read.
export async function pruneData(maxDays = 45) {
  try {
    const c = await caches.open(DATA_CACHE), cut = Date.now() - maxDays * 864e5;
    for (const req of await c.keys()) {
      try {
        const res = await c.match(req);
        const h = Number(res.headers.get('x-saved-at'));
        const at = h > 0 ? h : (await res.json())?.saved_at;
        if (!(at > cut)) await c.delete(req);
      }
      catch { await c.delete(req); }
    }
  } catch { /* no Cache API: nothing kept */ }
}

// When the copy of a read was kept (its header only, the copy itself is not read); 0 when there is none.
export async function copySavedAt(name, args) {
  try {
    const hit = await (await caches.open(DATA_CACHE)).match(keyOf('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(args ?? {}) }));
    return Number(hit?.headers.get('x-saved-at')) || 0;
  } catch { return 0; }
}

function forgetAll() {
  try { caches.delete(DATA_CACHE); } catch { /* nothing kept */ }
  try { caches.delete(DATA_CACHE + '-models'); } catch { /* nothing kept */ }   // the FarmNet 3D model (farmnet3d.js)
}

// ── connected / connecting / offline ───────────────────────────────────────
// `phase` is what the requests found, not only what the browser guesses:
// navigator.onLine says true on a Wi-Fi with no internet behind it.
// A failed request does not declare the console offline on the spot: it tries
// the server CONNECT_TRIES times, CONNECT_GAP apart, and the top bar shows that
// as "Connecting" with a bar filling up (styles.css times the fill to the gap).
// Only then is it Offline, and it keeps asking quietly every 15 s.
// `savedAt` is the oldest copy shown since the page was opened, so the banner
// can say how old what is on screen is.
export const CONNECT_TRIES = 3;
export const CONNECT_GAP = 1500;
const net = { phase: 'online', online: true, attempt: 0, attempts: CONNECT_TRIES, savedAt: null };
const listeners = new Set();
let probeTimer = null;
let connecting = null;

export const connection = () => ({ ...net });
export function onConnection(cb) { listeners.add(cb); return () => listeners.delete(cb); }
const emit = () => listeners.forEach(cb => { try { cb({ ...net }); } catch { /* a listener's problem */ } });

function setPhase(phase, attempt = 0) {
  if (phase === net.phase && attempt === net.attempt) return;
  net.phase = phase;
  net.online = phase === 'online';
  net.attempt = attempt;
  clearInterval(probeTimer);
  probeTimer = phase === 'offline'
    ? setInterval(async () => { if (await reachable()) setPhase('online'); }, 15_000)
    : null;
  emit();
}
const setOnline = on => { if (on) setPhase('online'); else reconnect(); };

// Is Supabase reachable? Any answer at all, even a refusal, means yes. Four
// seconds at most: a Wi-Fi with no internet behind it can hang for a minute.
async function reachable() {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 4000);
  try {
    await fetch(URL_BASE + '/auth/v1/health',
      { headers: { apikey: ANON }, cache: 'no-store', signal: ctl.signal });
    return true;
  } catch { return false; }
  finally { clearTimeout(t); }
}

// Try to reach the server, showing each attempt; ends Connected or Offline.
// One run at a time — every failed request during it joins the same run.
export function reconnect() {
  if (connecting) return connecting;
  connecting = (async () => {
    for (let i = 1; i <= CONNECT_TRIES; i++) {
      // a real request got through meanwhile: that settles it
      if (i > 1 && net.phase === 'online') return true;
      setPhase('connecting', i);
      const t0 = Date.now();
      if (await reachable()) { setPhase('online'); return true; }
      if (i < CONNECT_TRIES) await new Promise(r => setTimeout(r, Math.max(0, CONNECT_GAP - (Date.now() - t0))));
    }
    if (net.phase === 'online') return true;
    setPhase('offline');
    return false;
  })().finally(() => { connecting = null; });
  return connecting;
}

// A new page starts with nothing old on it.
export function newPage() {
  if (net.savedAt === null) return;
  net.savedAt = null;
  emit();
}

function servedFromCopy(t) {
  if (net.savedAt !== null && net.savedAt <= t) return;
  net.savedAt = t;
  emit();
}

addEventListener('offline', () => reconnect());
addEventListener('online', () => reconnect());

export const OFFLINE_WRITE = 'Offline — the console is read only. This needs a connection.';

// Every call goes through here.
// the last change this tab made: a copy kept before it is out of date (0.7.112)
let lastWrite = 0;
// how many requests are on their way (0.7.218): the background pre-load waits while a page is asking for its own data
let inFlight = 0;
export const apiBusy = () => inFlight;
export async function api(path, opts = {}) {
  inFlight++;
  try { return await api0(path, opts); } finally { inFlight--; }
}
// The same read asked twice while the first is on its way is asked once (21 Nov 2026): the start-up, warm() and a page
// often want the same list in the same second. Only a plain read (a GET or a READ_RPCS call with nothing but its
// method and body: no signal, no headers of its own) of the same person, path and body joins, and only within one
// generation: every request that is not a read moves it when it leaves and when it ends, and so does a "moved" from
// another device — a read asked after a change never takes the answer of one asked before it. The first caller gets
// the answer, every joiner its own copy (structuredClone), an error goes to all of them.
let readGen = 0;
const joinable = new Map();
const readsMoved = () => { readGen++; changes++; };
// moves with every change known here, made in this tab or told by another device: what was read before it may be out of date. FarmNet's
// function is left out: a page of it asks every 5 s, and what it does is in no list of the database but its own log
let changes = 0;
const QUIET_READ = /^\/(functions\/v1\/farmnet|rest\/v1\/rpc\/(ai_chat_latest|ai_permissions|ai_cards_waiting|farmnet_commands|valve_zones|operations))$/;
export const changeMark = () => changes;
addEventListener('fbc:moved', readsMoved);   // live.js: somebody else changed something
const plainRead = opts => Object.keys(opts).every(k => k === 'method' || k === 'body');
async function api0(path, opts = {}) {
  if (!session) throw new ApiError('sign in first', 401);
  const read = isRead(path, opts);
  if (!read || !plainRead(opts)) return api1(path, opts, read);
  const k = (session.user?.id || 'me') + '\n' + readGen + '\n' + path + '\n' + (opts.body ?? '');
  const going = joinable.get(k);
  if (going) return structuredClone(await going);
  const own = api1(path, opts, true);
  joinable.set(k, own);
  const done = () => { if (joinable.get(k) === own) joinable.delete(k); };
  own.then(done, done);
  return own;
}
async function api1(path, opts, read) {
  // the key and the person are fixed when the request leaves: an answer landing after a sign-out (or after the
  // next person signed in) must not be kept, nor kept under somebody else's name (review 3 Oct 2026)
  const s0 = session, key = read ? keyOf(path, opts) : null, t0 = Date.now(), k0 = kioskTicket;
  const changing = !read && !opts.quiet && path !== '/functions/v1/farmnet';
  // these, asked quietly, are reads (FarmNet's own, what the assistant, the refill bar and the history ask as a page opens): beside one, the same question of a page
  // and of the menu still goes once (26 Dec 2026). Not every quiet call: the entrance screen's PIN changes who is asking
  const moves = !read && !(opts.quiet && QUIET_READ.test(path));
  if (moves) readGen++;
  if (changing) changes++;
  try {
    const body = await live(path, opts);
    setOnline(true);
    // the same person: a token refreshed meanwhile is a new object, not a new person; and the same entrance-screen PIN — a
    // read asked with a person's ticket that answers after it ended must not be kept once setKioskTicket has emptied the
    // copies (heart-test 17 Dec 2026)
    if (read) { if (session && session.user?.id === s0.user?.id && kioskTicket === k0) remember(key, body, t0); }
    // quiet (0.7.235): a call that changes nothing on the farm — the camera's pass — is not a change to tell the others
    // about, and must not make this tab distrust the copies it kept
    else if (!opts.quiet) { lastWrite = Date.now(); try { dispatchEvent(new Event('fbc:wrote')); } catch { /* no window */ } }   // live.js tells the others
    return body;
  } catch (e) {
    // The server answered: that is a real answer, online or not.
    if (e instanceof ApiError) { if (e.status) setOnline(true); throw e; }
    // fetch itself failed: no network, or Supabase unreachable. Find out which
    // in the background; the copy is shown at once rather than after the tries.
    if (net.phase === 'online') setOnline(false);
    if (!read) throw new ApiError(OFFLINE_WRITE, 0);
    const copy = await recall(key);
    if (!copy) {
      throw new ApiError('Offline — this was never opened on this device while connected, ' +
        'so there is no copy of it to show.', 0);
    }
    servedFromCopy(copy.saved_at);
    return copy.body;
  } finally {
    if (moves) readGen++;   // a read asked while the change was on its way does not answer one asked after it
    if (changing) changes++;
  }
}

// A read the database cancelled for taking too long is asked again, twice (0.7.217, owner's screenshot 4 Oct 2026:
// "the fresh read failed: canceling statement due to statement timeout"). Each read of the scouting report takes
// 0.05–2 s once the database is warm; after it sat idle, a dozen of them at once read cold from disk and one can pass
// the API's 8 s. The first try warms it, so the second answers. Writes are never repeated.
const timedOut = e => /statement timeout|57014/i.test(String(e?.message || ''));
const pause = ms => new Promise(r => setTimeout(r, ms));
// `more` goes to api(): { quiet: true } for a function that only works something out and writes nothing — a preview,
// a dry run — yet is not a read to keep a copy of (review 13 Oct 2026: six previews counted as changes, so every
// keystroke in their forms made the tab distrust its kept copies and every other device of the site read again)
export const rpc = (name, args, more) => {
  const go = () => api('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(args ?? {}), ...more });
  if (!READ_RPCS.has(name)) return go();
  return go().catch(e => (timedOut(e) ? pause(1200).then(go) : Promise.reject(e)))
             .catch(e => (timedOut(e) ? pause(2500).then(go) : Promise.reject(e)));
};

// Asked once, whatever happens: for the copies read ahead, which must not add a second and third try to a server that is struggling
export const rpcOnce = (name, args) => api('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(args ?? {}) });

// The copy of a read kept from last time, without asking the server (0.7.106): a page
// may draw it at once and replace it when the fresh answer comes. null when none.
// a long list of batches goes in pieces, so no single request meets the API's 8 s limit (0.7.162):
// validating FarmBox1's ~500 steady batches in one call took ~4 s and grows with the tasks it makes
export async function rpcInChunks(name, ids, key = 'p_ids', size = 100, progress) {
  const out = [];
  for (let i = 0; i < ids.length; i += size) {
    out.push(await rpc(name, { [key]: ids.slice(i, i + size) }));
    progress?.(Math.min(i + size, ids.length), ids.length);
  }
  return out;
}
// the validate_crop_plan answers of several pieces, added up
export const mergeValidated = rs => ({
  validated: rs.reduce((a, r) => a + Number(r?.validated || 0), 0),
  tasks_created: rs.reduce((a, r) => a + Number(r?.tasks_created || 0), 0),
  conflicts: rs.flatMap(r => r?.conflicts || []),
});

export async function cachedRpc(name, args) {
  if (!READ_RPCS.has(name)) return null;
  const hit = await recall(keyOf('/rest/v1/rpc/' + name, { method: 'POST', body: JSON.stringify(args ?? {}) }));
  // a copy from before this tab changed something would show the old state for a moment
  return hit && hit.saved_at > lastWrite ? hit.body : null;
}

// A page that opens at once (0.7.107). reads = [[name, args, optional?], …].
// With a kept copy of every required read, show(values) draws it straight away;
// then the server is asked, and show(values) runs again only when the answer
// differs — nothing redraws under somebody for no reason. Without a copy,
// waiting() draws the loading state first. failed(e) only when nothing could be
// shown. stillHere() false (the person moved on) drops the late answer.
// fresh: after a change the kept copy is out of date — skip it, keep the screen until the answer.
// Only the latest call draws (0.7.112): every page draws into the same #page, so a
// page left behind — another page, another farm, an older period — must not paint over it.
// A page that says where it draws (stillHere) is trusted with that instead (0.7.158): a site's
// "Both" view draws two units' pages side by side, and neither may cancel the other.
// And whatever stillHere says, a later call for the same reads of the same farm wins (review 3 Oct
// 2026): a page that reloads in place — another period, "include closed" — kept the same box, so a
// slow first answer (last year) used to paint over the quick second one (last week).
let openSeq = 0;
const openLatest = new Map();
export async function openFast(reads, { show, waiting, failed, stillHere, fresh = false }) {
  const mine = ++openSeq;
  const key = [...new Set(reads.map(r => r[0]))].join('|') + '@' + (reads[0]?.[1]?.p_farm ?? '');
  openLatest.set(key, mine);
  const alive = () => openLatest.get(key) === mine && (stillHere ? stillHere() : mine === openSeq);
  const old = fresh ? reads.map(() => null) : await Promise.all(reads.map(([n, a]) => cachedRpc(n, a)));
  if (!alive()) return;
  const had = reads.every(([, , optional], i) => optional || old[i] != null) ? JSON.stringify(old) : null;
  if (had) show(old, false); else if (!fresh) waiting?.();
  let now;
  try {
    now = await Promise.all(reads.map(([n, a, optional]) => optional ? rpc(n, a).catch(() => null) : rpc(n, a)));
  } catch (e) {
    if (!had && alive()) failed?.(e);
    // a kept copy is on screen and the server refused the fresh read (a timeout, a missing function after a migration,
    // a role taken away): say so, or the page looks live while it is not (review 3 Oct 2026). Offline says so already.
    else if (had && alive() && e instanceof ApiError && e.status) dispatchEvent(new CustomEvent('fbc:stale', { detail: e.message }));
    return;
  }
  if (!alive()) return;
  if (had && JSON.stringify(now) === had) return;
  show(now, true);
}

export const fn = (name, body, more) =>
  api('/functions/v1/' + name, { method: 'POST', body: JSON.stringify(body ?? {}), ...more });

// The assistant function, asked once more when the server in front of it failed before it ran (AI stress test 9 Dec 2026,
// bug 25: 50 questions at once, 5 came back "Request failed due to an internal server error" — the runtime retired a busy
// worker; the function never ran, nothing was spent or kept). The function's own answers always carry `ok`; the runtime's
// carry code/message or no JSON. 500/502/503 from the runtime: asked again once after 1–2 s, safe because nothing ran.
// 504/546 (a time or resource limit — the function may have run and spent): not asked again. Either way the person reads
// a plain "busy" line instead of the runtime's words. Everything else (the function's own 429, 502…) goes as it came.
export const AI_BUSY = 'The AI is busy — try again in a minute.';
export const fromRuntime = e => e instanceof ApiError && [500, 502, 503, 504, 546].includes(e.status)
  && !(e.body && typeof e.body === 'object' && 'ok' in e.body);
// (wait and call are stand-ins for a test)
export async function askAi(body, more, { wait = () => pause(1000 + Math.random() * 1000), call = fn } = {}) {
  try { return await call('assistant', body, more); }
  catch (e) {
    if (!fromRuntime(e)) throw e;
    if (![500, 502, 503].includes(e.status)) throw new ApiError(AI_BUSY, e.status, e.body);
    await wait();
    try { return await call('assistant', body, more); }
    catch (e2) { throw fromRuntime(e2) ? new ApiError(AI_BUSY, e2.status, e2.body) : e2; }
  }
}

export const select = (table, query) => api(`/rest/v1/${table}?${query}`);
// Is this table in the database yet? A page may be published before its migration is applied: its way in waits for it. Asked once a session
const known = new Map();
export const hasTable = t => known.get(t) ?? known.set(t, select(t, 'select=farm_id&limit=1').then(() => true, e => {
  if (e?.status !== 404) known.delete(t);
  return e instanceof ApiError && e.status !== 404 && e.status !== 0;
})).get(t);

export const patch = (table, query, body) =>
  api(`/rest/v1/${table}?${query}`, {
    method: 'PATCH', body: JSON.stringify(body),
    headers: { Prefer: 'return=representation' },
  });

export const me = () => api('/auth/v1/user');
