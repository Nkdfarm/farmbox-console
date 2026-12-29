// The three things every page needs: build an element, say something, ask
// something. Deliberately small — the console has no component framework and
// does not need one.

import { farmDayOf as dayOnFarmClock } from './farm-time.js';   // the farm-day rule shared with Naked Brain (shared/farm-time.js)

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export function field(label, input, hint) {
  const w = el('div', 'field');
  const l = el('label', null, label);
  if (input.id) l.htmlFor = input.id;
  w.append(l, input);
  if (hint) w.append(el('div', 'hint', hint));
  return w;
}

export function input(attrs = {}) {
  const i = el('input');
  Object.entries(attrs).forEach(([k, v]) => { if (v != null) i[k] = v; });
  return i;
}

export function selectBox(options, value) {
  const s = el('select');
  options.forEach(([v, label]) => {
    const o = el('option', null, label);
    o.value = v;
    s.append(o);
  });
  if (value != null) s.value = value;
  return s;
}

let toastTimer;
// action (optional, D5 Undo, 18 Dec 2026): { label, onClick, ms } — a button in the toast, which stays ms (10 s) and goes
// when pressed. Without it a toast is as it always was.
export function toast(message, kind = '', action) {
  document.querySelector('.toast')?.remove();
  const t = el('div', 'toast ' + kind, message);
  t.setAttribute('role', 'status');
  const act = action && typeof action.onClick === 'function' ? action : null;
  if (act) {
    t.classList.add('toast-action');
    const b = el('button', 'toast-btn', act.label || 'Undo');
    b.type = 'button';
    b.onclick = () => { clearTimeout(toastTimer); t.remove(); act.onClick(); };
    t.append(b);
  }
  document.body.append(t);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.remove(), act ? (Number(act.ms) > 0 ? Number(act.ms) : 10000) : kind === 'bad' ? 6000 : 3200);
}

// A right-hand drawer. Returns { body, footer, close } — the caller fills the
// body, adds buttons to the footer, and closes when it is done.
// drawers open on top of each other (a confirm over an editor): Escape closes the top one only (0.7.112)
const drawerStack = [];
export function drawer(title, subtitle, opts = {}) {
  const scrim = el('div', 'scrim');
  const box = el('aside', 'drawer');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', title);

  const head = el('header');
  const titles = el('div');
  titles.append(el('h2', null, title));
  if (subtitle) titles.append(el('div', 'hint', subtitle));
  const x = el('button', 'btn btn-ghost btn-sm', '✕');
  x.setAttribute('aria-label', 'Close');
  head.append(titles, el('div', 'spacer'), x);

  const body = el('div', 'body');
  const footer = el('footer');
  box.append(head, body, footer);
  // opened from the photo viewer (z 60): above it, or it opened unseen behind the photo (0.7.162)
  if (document.querySelector('.viewer')) { scrim.style.zIndex = '62'; box.style.zIndex = '63'; }
  // an emergency control's drawer (FarmNet's Pause, Resume, Stop and their confirms, opened with { emergency: true })
  // stays usable while an AI build locks the console (AI build mode P5). Only those: a drawer that something else opens
  // during the lock (a late answer, a background read) is locked like the page
  if (opts.emergency) { scrim.dataset.emergency = ''; box.dataset.emergency = ''; }
  document.body.append(scrim, box);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    scrim.remove(); box.remove();
    const i = drawerStack.indexOf(close); if (i >= 0) drawerStack.splice(i, 1);
    opts.onClose?.();
    document.removeEventListener('keydown', onKey);
  };
  drawerStack.push(close);
  // opts.guard (0.7.287): a drawer with unsaved work asks before Escape, the scrim or ✕ close it
  // the guard may answer at once or with a promise (a confirmDrawer); one question at a time
  let asking = false;
  const tryClose = () => {
    if (asking) return;
    const r = opts.guard ? opts.guard() : true;
    if (r && typeof r.then === 'function') { asking = true; r.then(ok => { asking = false; if (ok) close(); }, () => { asking = false; }); }
    else if (r) close();
  };
  const onKey = e => { if (e.key === 'Escape' && drawerStack[drawerStack.length - 1] === close) { e.stopImmediatePropagation(); tryClose(); } };
  document.addEventListener('keydown', onKey);
  scrim.onclick = tryClose;
  x.onclick = tryClose;
  // the first field, not the header's ✕ (Enter used to close the drawer)
  setTimeout(() => (body.querySelector('input:not([type=hidden]), select, textarea') || x).focus(), 30);

  return { box, body, footer, close };
}

// every drawer still open, closed without asking its guard, the top one first (heart-test 17 Dec 2026): a session that ends
// in the middle of the day (app.js endSession) left the last person's drawer — a cost, a person, a crop — over the sign-in form
export function closeAllDrawers() {
  [...drawerStack].reverse().forEach(c => { try { c(); } catch (e) { console.warn('drawer', e); } });
}

export function confirmDrawer(title, message, okLabel, danger, opts = {}) {
  return new Promise(resolve => {
    const d = drawer(title, undefined, { onClose: () => resolve(false), emergency: !!opts.emergency });   // Escape or the scrim = no
    d.body.append(el('p', null, message));
    const no = el('button', 'btn', /^cancel/i.test(okLabel || '') ? 'Keep it' : 'Cancel');   // not "Cancel" beside "Cancel the order"
    const yes = el('button', 'btn ' + (danger ? 'btn-danger' : 'btn-primary'), okLabel);
    // answer first: closing answers "no" through onClose, and a promise keeps its first answer
    no.onclick = () => { resolve(false); d.close(); };
    yes.onclick = () => { resolve(true); d.close(); };
    d.footer.append(no, yes);
  });
}

// A small question in the middle of the screen, for a one-click action that still asks first (owner, 16 Dec 2026: FarmNet's
// Water now "just a pop up alert", not the side window). A <dialog>: Escape or a click outside = no. Resolves true or false.
// opts.work: the action itself, run in the popup once the person said yes (owner, 16 Dec 2026: delete, on/off and one
// shot "just pop up with advice and a running icon: the operation needs time"). The popup stays, a spinner and the seconds
// counting with opts.waiting; it closes when the work is done (true), or when the work answers null (false: not sent, it
// said why); a failure is shown in the popup, with Close (false). Nothing closes it while the work runs.
export function confirmPop(title, message, okLabel, danger, opts = {}) {
  return new Promise(resolve => {
    const d = el('dialog', 'pop');
    d.setAttribute('aria-label', title);
    const no = el('button', 'btn', 'Cancel'); no.type = 'button';
    const yes = el('button', 'btn ' + (danger ? 'btn-danger' : 'btn-primary'), okLabel); yes.type = 'button';
    const acts = el('div', 'pop-acts'); acts.append(no, yes);
    d.append(el('h3', null, title), el('p', null, message), acts);
    let answered = false, working = false;
    const done = v => { if (answered) return; answered = true; resolve(v); d.close(); d.remove(); };
    no.onclick = () => done(false);
    yes.onclick = async () => {
      if (typeof opts.work !== 'function') { done(true); return; }
      working = true;
      const t0 = Date.now();
      const secs = el('span', 'pop-secs', '0 s');
      const wait = el('div', 'pop-wait');
      wait.append(el('span', 'spin'), el('span', null, opts.waiting || 'Sending to FarmNet… this can take up to a minute'), secs);
      acts.replaceWith(wait);
      const tick = setInterval(() => { secs.textContent = `${Math.round((Date.now() - t0) / 1000)} s`; }, 1000);
      try {
        const r = await opts.work();
        clearInterval(tick); working = false;
        done(r !== null);
      } catch (e) {
        clearInterval(tick); working = false;
        const close = el('button', 'btn', 'Close'); close.type = 'button'; close.onclick = () => done(false);
        const bad = el('p', 'pop-bad', `Not done: ${e?.message || e}`);
        const a2 = el('div', 'pop-acts'); a2.append(close);
        wait.replaceWith(bad, a2); close.focus();
      }
    };
    d.addEventListener('cancel', e => { e.preventDefault(); if (!working) done(false); });
    d.addEventListener('click', e => {                 // the backdrop: outside the box (its padding is the dialog too)
      if (e.target !== d || working) return;
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) done(false);
    });
    document.body.append(d);
    d.showModal();
    yes.focus();
  });
}

export const initials = name =>
  (name || '?').split(/\s+/).filter(Boolean).slice(0, 2)
    .map(w => w[0].toUpperCase()).join('') || '?';

// Readable, typable, and long enough for the 10-character floor. No l/1/O/0.
export function suggestPassword() {
  const words = ['basil', 'kale', 'rocket', 'chard', 'mint', 'thyme', 'sage',
                 'pepper', 'tomato', 'sorrel', 'cress', 'fennel'];
  const w = words[Math.floor(Math.random() * words.length)];
  const n = String(Math.floor(Math.random() * 9000) + 1000);
  return w[0].toUpperCase() + w.slice(1) + '-' + n + '-farm';
}

export function busy(button, on, label) {
  if (on) {
    // the label is kept only the first time: a progress text ("Validating 200 of 500…") must not become the label
    if (!button.dataset.busy) { button.dataset.label = button.textContent; button.dataset.busy = '1'; }
    button.disabled = true;
    button.textContent = '';
    button.append(el('span', 'spin'), document.createTextNode(' ' + (label || 'Working…')));
  } else {
    button.disabled = false;
    button.textContent = button.dataset.label || label || 'Save';
    delete button.dataset.busy;
  }
}

// A table, because six of the console's screens are one. Columns are
// { key, label, align, fmt, title } — fmt gets (value, row) and may return a
// node or a string. Anything wide scrolls inside its own box rather than
// pushing the page sideways.
export function table(columns, rows, opts = {}) {
  const wrap = el('div', 'table-wrap');
  const t = el('table');
  const thead = el('thead');
  const htr = el('tr');
  columns.forEach(c => {
    const th = el('th', c.align === 'right' ? 'right' : null, c.label);
    htr.append(th);
  });
  thead.append(htr);
  t.append(thead);

  const tb = el('tbody');
  rows.forEach(r => {
    const tr = el('tr');
    if (opts.rowClass) tr.className = opts.rowClass(r) || '';
    columns.forEach(c => {
      const td = el('td', c.align === 'right' ? 'right' : null);
      const v = c.fmt ? c.fmt(r[c.key], r) : r[c.key];
      if (v instanceof Node) td.append(v);
      else td.textContent = v == null || v === '' ? '—' : String(v);
      if (c.title) td.title = c.title(r) || '';
      tr.append(td);
    });
    if (opts.onRow) { tr.style.cursor = 'pointer'; tr.onclick = () => opts.onRow(r); }
    tb.append(tr);
  });
  t.append(tb);
  wrap.append(t);
  if (!rows.length) {
    wrap.textContent = '';
    wrap.append(emptyState(opts.empty || 'Nothing here yet.'));
  }
  return wrap;
}

// Head of a page: title, one sentence saying what it is for, and whatever
// buttons belong to the whole screen.
// title null: the section's tab already names the page (0.7.109), so only the blurb and the buttons
// The page's buttons (`right`) are kept in head._acts: the shell lifts them into the actions row under the tabs
// (app.js collectActions, 19 Nov 2026), so every page has its actions in the same place. Outside the shell they stay here.
export function pageHead(title, blurb, ...right) {
  const head = el('div', 'page-head');
  const titles = el('div');
  if (title) titles.append(el('h1', null, title));
  if (blurb) titles.append(el('p', null, blurb));
  const acts = el('div', 'page-acts');
  right.filter(Boolean).forEach(n => acts.append(n));
  head.append(titles, el('div', 'spacer'), acts);
  head._acts = acts;
  return head;
}

// One "nothing here yet" look for every empty list (0.9.2): a short sentence and, when there is a next step,
// a button. next = { label, onClick } or a ready button.
export const readNote = have => el('div', 'hint read-note', have ? 'Could not read just now — showing the last copy' : 'Could not read');
export function emptyState(text, next) {
  const box = el('div', 'empty-state');
  box.append(el('p', null, text));
  if (next) {
    if (next instanceof Node) box.append(next);
    else { const b = el('button', 'btn btn-sm', next.label); b.onclick = next.onClick; box.append(b); }
  }
  return box;
}

export function card(title, ...kids) {
  const c = el('div', 'card');
  c.style.marginBottom = 'var(--space-4)';
  if (title) {
    const h = el('div', 'card-pad row');
    h.append(el('div', 'sec-title', title));
    h.append(el('div', 'spacer'));
    c.append(h);
    c._head = h;
  }
  kids.filter(Boolean).forEach(k => c.append(k));
  return c;
}

// ── dates, in local parts ───────────────────────────────────────────────
// Never through Date(string) alone and never back out through toISOString:
// that converts to UTC, and in Johannesburg it lands a page on the day before.
export const ymd = d =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const parseYmd = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
// The farm's day, not the browser's: a laptop on another clock (a manager travelling, Europe in winter) used to see
// yesterday's work without its "Not done" and the board open on the week before (review 3 Oct 2026).
// who is signed in, as far as a page needs to know (app.js paintMyRole sets it); the server decides anyway
let myRoleRows = [];
export const setMyRoles = rows => { myRoleRows = rows || []; };
export const isFranchisor = () => myRoleRows.some(r => r.role === 'franchisor_admin');

export const FARM_TZ = 'Africa/Johannesburg';
let farmTz = FARM_TZ;
export const setFarmTz = tz => { farmTz = tz || FARM_TZ; };
export const farmToday = (tz = farmTz) => dayOnFarmClock(new Date(), tz);
export const farmDate = () => parseYmd(farmToday());   // the farm's day as a local Date (for period arithmetic)
// a datetime-local value typed as the farm's clock → an ISO instant ("2026-10-03T08:30" → …+02:00)
export const farmInstant = (local, tz = farmTz) => {
  if (!local) return null;
  const guess = new Date(local + 'Z');                       // the wall clock read as UTC, then corrected by the zone's offset
  const asTz = new Date(guess.toLocaleString('en-US', { timeZone: tz }));
  const asUtc = new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(guess.getTime() - (asTz - asUtc)).toISOString();
};
// the farm's wall clock as FarmNet writes it ("2026-12-22 08:30:00") → milliseconds, whatever this computer's own clock is set
// to; null when it is no time. A graph has thousands of them, so the zone's offset is worked out once an hour of the farm's
const zoneOffset = new Map();
export const farmMs = (s, tz = farmTz) => {
  if (!s) return null;
  const local = String(s).trim().replace(' ', 'T');
  const t = Date.parse(local.length === 10 ? local + 'T00:00:00Z' : local + 'Z');
  if (!Number.isFinite(t)) return null;
  const hour = local.slice(0, 13), key = tz + hour;
  if (!zoneOffset.has(key)) {
    if (zoneOffset.size > 5000) zoneOffset.clear();
    const h = hour.length === 13 ? hour + ':00' : hour + 'T00:00';
    zoneOffset.set(key, Date.parse(h + 'Z') - Date.parse(farmInstant(h, tz)));
  }
  return t - zoneOffset.get(key);
};
// an instant → the farm's wall clock for a datetime-local field
export const farmLocal = (iso, tz = farmTz) => {
  if (!iso) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
};
// ══ FORMATS: dates, times, numbers, money, kg — the ONE place (B1, owner 17 Dec 2026) ══════════════════════════
// Every text a person reads goes through these; never toLocaleString / toLocaleDateString / Intl / toFixed in a page
// (docs/tests/heart-test-2026-12-17/sweep-guide.md says which helper replaces which call).
// The rule:
//   · words (month and day names) in one locale, en-ZA: "17 Dec", "Thu, 17 Dec";
//   · the year only when it is not the farm's current year: "17 Dec" / "17 Dec 2025" / "4 Jan 2027";
//   · times 24 h: "14:05";
//   · numbers with a DOT as decimal sign (the farm and FarmNet write "1.5"; en-ZA itself would write "1,5") and a
//     no-break space between thousands: "1 234", "12.5", "R 1 234", "12.5 kg";
//   · an instant (a timestamp) is shown on the FARM's clock (setFarmTz), never the browser's: a manager abroad
//     sees the farm's hour; a date-only string ("2026-11-16") has no zone and is never shifted.
//   · nothing to show → '—' (farmTime: '').
// These are for DISPLAY only. Never feed their output back to the database, to FarmNet, to an <input>'s value, to
// a CSV or to Number()/parseFloat: those keep ISO dates ("2026-12-17") and plain numbers (String(n) / n.toFixed).
//
//   fmtDate(x, extra?)  "17 Dec" · x a date-only string, an instant (ISO string, ms, Date); extra = Intl options
//                       ({ weekday: 'short' } → "Thu, 17 Dec"; { month: 'long' }; { year: 'numeric' } always the
//                       year; { year: false } never the year — axis ticks, a column under a heading with the year)
//   fmtLocalDay(d, extra?)  the same for a LOCAL Date standing for a day (parseYmd, addDays, mondayOf) — a Date given to
//                       fmtDate is an instant, read on the farm's clock
//   fmtTime(inst)       "14:05" on the farm's clock ('' for none)
//   fmtDateTime(inst)   "17 Dec 14:05", "17 Dec 2025 14:05"
//   fmtNum(n, dp = 0)   "1 234", fmtNum(1.5, 1) "1.5", fmtNum(0.25, 2) "0.25"; '—' for null, '' or not a number
//   fmtKg(n, dp = 1)    "12.5 kg", "1 234.0 kg"; '—' for none
//   money(n, farm)      "R 1 234" (rounded to the rand; the farm's sign, a code for another currency)
//   hours(min)          "1 h 05" · ago(inst) "3 days ago"
// Older names, same rule (kept so every caller follows it): shortDate(s) = shortDay(s) = fmtDate for a day,
// farmDay(inst, extra) = fmtDate, farmTime = fmtTime, farmWhen = fmtDateTime, num(v, dp) = fmtNum (but '' → "0").
const LOCALE = 'en-ZA';
const DTF = new Map();   // Intl formatters are slow to build: one per option set
const dtf = (opts, tz) => {
  const k = (tz || '') + JSON.stringify(opts);
  if (!DTF.has(k)) DTF.set(k, new Intl.DateTimeFormat(LOCALE, tz ? { timeZone: tz, ...opts } : opts));
  return DTF.get(k);
};
const fmtIn = (inst, opts) => {
  try { return dtf(opts, farmTz).format(inst instanceof Date ? inst : new Date(inst)); } catch { return ''; }
};
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
// a string carrying a time AND a zone ("…T08:30:00+00:00", "…Z") is an instant; anything else is a day
const isInstant = x => x instanceof Date || typeof x === 'number' || /T\d{2}:\d{2}.*(Z|[+-]\d{2}(:?\d{2})?)$/.test(String(x));
// day/month(/weekday) options, plus the year when the day is not in the farm's current year (or as `extra` says)
const dayOpts = (y, extra = {}) => {
  const o = { day: 'numeric', month: 'short', ...extra };
  if (extra.year === false) delete o.year;
  else if (!('year' in extra) && y !== Number(farmToday().slice(0, 4))) o.year = 'numeric';
  return o;
};
// Put together from Intl's parts, in one fixed order, so no browser or ICU version can change it: en-ZA alone writes
// "04 Jan 2027" (two digits once the year is there) and some engines drop the weekday's comma.
const dayText = (f, d) => {
  const p = {};
  f.formatToParts(d).forEach(x => { if (x.type !== 'literal') p[x.type] = x.value; });
  const o = f.resolvedOptions();
  if (o.hour || o.minute) return f.format(d);           // a caller asked for more than a day: Intl's own order
  return [p.weekday && (p.day || p.month ? p.weekday + ',' : p.weekday), p.day && String(Number(p.day)), p.month, p.year].filter(Boolean).join(' ');
};
export function fmtDate(x, extra = {}) {
  if (x == null || x === '') return '—';
  try {
    if (isInstant(x)) {
      const y = Number(dayOnFarmClock(x, farmTz).slice(0, 4));
      return dayText(dtf(dayOpts(y, extra), farmTz), x instanceof Date ? x : new Date(x));
    }
    const s = String(x).slice(0, 10);
    if (!DATE_ONLY.test(s)) return '—';
    const d = parseYmd(s);
    return dayText(dtf(dayOpts(d.getFullYear(), extra)), d);
  } catch { return '—'; }
}
// a LOCAL Date that stands for a day (parseYmd, addDays, mondayOf…): never through fmtDate(Date), which reads a Date as an
// instant on the farm's clock — a browser east of the farm (NZ) would show the day before
export const fmtLocalDay = (d, extra = {}) => d instanceof Date && !isNaN(d) ? fmtDate(ymd(d), extra) : '—';
export const fmtTime = inst => inst || inst === 0 ? fmtIn(inst, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '';
export const fmtDateTime = inst => inst || inst === 0 ? `${fmtDate(inst)} ${fmtTime(inst)}` : '—';
const NF = new Map();
// a number with a dot as decimal sign and a no-break space between thousands
export function fmtNum(n, dp = 0) {
  if (n == null || n === '') return '—';
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  if (!NF.has(dp)) NF.set(dp, new Intl.NumberFormat('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp }));
  return NF.get(dp).format(v).replace(/,/g, ' ');
}
export const fmtKg = (n, dp = 1) => n == null || n === '' || !Number.isFinite(Number(n)) ? '—' : `${fmtNum(n, dp)} kg`;

// "16 Nov" — the farm's day of an instant (extra: more Intl options, e.g. { weekday: 'short' }); the year when not this year
export const farmDay = (inst, extra = {}) => inst ? fmtDate(inst, extra) : '—';
// "08:05" — the farm's clock
export const farmTime = fmtTime;
// "16 Nov 08:05"
export const farmWhen = inst => inst ? fmtDateTime(inst) : '—';
// "2026-11-16" — the farm's day of an instant, as a date string
export const farmDayOf = (inst, tz) => dayOnFarmClock(inst, tz || farmTz);
// "16 Nov" from a date-only string (never through UTC); an instant is read on the farm's clock
export const shortDay = s => s ? fmtDate(s) : '—';
// "3 days ago" of an instant; "never" when empty
export const ago = inst => {
  if (!inst) return 'never';
  const mins = Math.round((Date.now() - new Date(inst).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};
// "R 12 345" (the farm's sign, spaces as thousands); '—' for nothing
// farm: the farm row, or just its currency code
export const money = (n, farm) => n == null || n === '' ? '—' : `${curSign(typeof farm === 'string' ? { currency: farm } : farm)} ${fmtNum(Math.round(Number(n)))}`;
// minutes → "1 h 05"; '—' for none
export const hours = (m, zero = '—') => { m = Math.round(Number(m || 0)); return m ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : zero; };
// one escaper for the few places that build HTML text
export const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Run a write behind a button: disabled while fn runs, back on after (a double click cannot send it twice).
export async function once(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
}
// a date-only string as local NOON: safe for millisecond arithmetic and DST (the planner pages count in days)
export const parseNoon = s => { const d = parseYmd(s); d.setHours(12); return d; };
export const isoDow = d => ((d.getDay() + 6) % 7) + 1;           // Mon = 1 … Sun = 7
export const mondayOf = d => addDays(d, 1 - isoDow(d));

// ── this device's preferences ───────────────────────────────────────────
// localStorage can be absent or throw (a private window, blocked site data);
// a preference then lasts for the visit and nothing breaks.
export const pref = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => {
    try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); }
    catch { /* private window */ }
  },
};

// a number for reading: "1 234", num(1.5, 1) "1.5" (FORMATS above); '—' for null, "0" for '' (as it always was)
export const num = (v, dp = 0) => v == null ? '—' : fmtNum(v === '' ? 0 : v, dp);

// A card keeps its insects (FarmBox 0176–0179): what the counting made of a trap reading lower than the card had,
// as a small pill — null when there is nothing to say. `check` is app.trap_check's answer.
export function trapCheckPill(check, total) {
  if (!check?.state) return null;
  const h = check.high_before != null ? num(check.high_before, 0) : '?', n = num(total, 0);
  const [cls, text, title] = {
    fewer:    ['warn', `fewer than the ${h} it had`, `A card keeps its insects: this photo counted ${n}, the card already had ${h}. Nobody answered on the phone, so nothing new was counted — the photo probably missed some.`],
    kept:     ['info', `kept ${n} · was ${h}`, `Lower than the ${h} the card had, and the person kept it: the count before was too high, the card goes on from ${n}.`],
    new_card: ['info', 'new card', `The person said this is a new card: all ${n} insects count as new.`],
    auto_new: ['warn', `far fewer than ${h}: new card?`, `${n} after ${h}: far fewer, so it was counted as a new card (all ${n} new). If the card was not changed, the photo missed insects.`],
    excluded: ['', 'left out', `Left out of the counting${check.why ? ': ' + check.why : ''}. Its count stays on the photo; the next reading is measured without it.`],
  }[check.state] || [];
  if (!text) return null;
  const p = el('span', 'pill trap-check' + (cls ? ' ' + cls : ''), text);
  p.title = title;
  return p;
}


// the farm's money sign: R for a South African farm, else its currency code (farm.currency, 0028)
export const curSign = farm => !farm?.currency || farm.currency === 'ZAR' ? 'R' : farm.currency;

// "17 Dec", "17 Dec 2025" — the same as shortDay / fmtDate (FORMATS above); was the browser's locale until B1
export function shortDate(s) {
  return s ? fmtDate(s) : '—';
}

// ── icons ──────────────────────────────────────────────────────────────────
// One line-icon set on a 24 grid with a round 1.75 stroke, so the rail, the
// tiles and the buttons speak the same language. Everything is currentColor:
// the stylesheet decides the colour, never the icon.
const ICONS = {
  // the Dashboard's mark in the rail since 9 Dec 2026 (owner: "change the logo of dashboard in a home logo")
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v11a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9"/>',
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  farm: '<path d="M4 6h9M19 6h1M4 12h3M13 12h7M4 18h11"/><circle cx="16" cy="6" r="2.25"/><circle cx="10" cy="12" r="2.25"/><circle cx="18" cy="18" r="2.25"/>',
  sprout: '<path d="M12 21v-9"/><path d="M12 12C12 8 9 5 4 5c0 4 3 7 8 7Z"/><path d="M12 10c0-3.5 2.5-6 7-6 0 3.5-2.5 6-7 6Z"/>',
  basket: '<path d="M3 10h18l-1.8 8.4A2 2 0 0 1 17.2 20H6.8a2 2 0 0 1-2-1.6Z"/><path d="m8 10 3-6M16 10l-3-6"/><path d="M9 14v2.5M12 14v2.5M15 14v2.5"/>',
  database: '<ellipse cx="12" cy="5.5" rx="8" ry="2.5"/><path d="M4 5.5v13c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5v-13"/><path d="M4 12c0 1.4 3.6 2.5 8 2.5s8-1.1 8-2.5"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3.5A1.5 1.5 0 0 1 10.5 2h3A1.5 1.5 0 0 1 15 3.5V4"/><path d="m9 13 2 2 4-4"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/>',
  cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3h2.6l2.5 12.2a2 2 0 0 0 2 1.6h8.6a2 2 0 0 0 1.9-1.5L21.5 7H6"/>',
  trend: '<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  bug: '<path d="M8 2l1.9 1.9M16 2l-1.9 1.9"/><path d="M9 7.5h6a3 3 0 0 1 3 3V14a6 6 0 0 1-12 0v-3.5a3 3 0 0 1 3-3Z"/><path d="M12 7.5V20M6 11H3M21 11h-3M6 15H3.5M20.5 15H18M7 18l-2 2M17 18l2 2"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/>',
  chart: '<path d="M3 3v18h18"/><path d="M8 17v-5M13 17V8M18 17v-3"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.3a3.5 3.5 0 0 1 0 7.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="17" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/><path d="M7.5 14h.01M12 14h.01M16.5 14h.01M7.5 17.5h.01M12 17.5h.01"/>',
  roadmap: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/><path d="M3 21h8"/>',
  dev: '<path d="m8 7-5 5 5 5"/><path d="m16 7 5 5-5 5"/><path d="m13.5 4-3 16"/>',   // Dev reports (0298): </>
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  cloudSun: '<path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41"/><path d="M15.95 12.65a4 4 0 0 0-5.93-4.13"/><path d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"/>',
  cloudRain: '<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M16 14v6M8 14v6M12 16v6"/>',
  cloudSnow: '<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M8 15h.01M8 19h.01M12 17h.01M12 21h.01M16 15h.01M16 19h.01"/>',
  cloudFog: '<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M16 17H7M17 21H9"/>',
  cloudLightning: '<path d="M6 16.33A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.97"/><path d="m13 12-3 5h4l-3 5"/>',
  arrowUp: '<path d="M12 20V5"/><path d="m6 11 6-6 6 6"/>',
  pin: '<path d="M20 10c0 5-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  external: '<path d="M15 3h6v6M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  stopRun: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  // a stock tank being filled: refill mode
  refill: '<path d="M5 10v9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-9"/><path d="M12 3v9M8.5 8.8L12 12.3l3.5-3.5M5 16.5h14"/>',
  sliders: '<path d="M4 7h9M19 7h1M4 17h3M13 17h7"/><circle cx="16" cy="7" r="2.6"/><circle cx="10" cy="17" r="2.6"/>',
  droplet: '<path d="M12 2.7c-2.3 3-6 7.4-6 11.3a6 6 0 0 0 12 0c0-3.9-3.7-8.3-6-11.3z"/>',
  cpu: '<rect x="5" y="5" width="14" height="14" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3Z"/><circle cx="12" cy="13" r="3.5"/>',
  wifi: '<path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5 12.6a10 10 0 0 1 14 0"/><path d="M8.5 16.4a5 5 0 0 1 7 0"/><path d="M12 20h.01"/>',
  wifiOff: '<path d="M2 2l20 20"/><path d="M8.5 16.4a5 5 0 0 1 7 0"/><path d="M5 12.6a10 10 0 0 1 5.2-2.8"/><path d="M2 8.8a15 15 0 0 1 4.2-2.7"/><path d="M10.7 5.1A15 15 0 0 1 22 8.8"/><path d="M16.9 10.6a10 10 0 0 1 2.1 2"/><path d="M12 20h.01"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
  'bell-off': '<path d="M8.2 4.4A6 6 0 0 1 18 9c0 2.6.5 4.4 1 5.6M16 16.5H3.5S6 15 6 9c0-.7.1-1.4.3-2"/><path d="M10 20a2.2 2.2 0 0 0 4 0M3 3l18 18"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 13 9 5 9-5"/>',
  chevronLeft: '<path d="m14.5 17-5-5 5-5"/>',
  chevronRight: '<path d="m9.5 7 5 5-5 5"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  cloudOff: '<path d="M2 2l20 20"/><path d="M5.8 8.5A7 7 0 0 0 9 19h8.5"/><path d="M10.2 5.1A7 7 0 0 1 15.7 10h1.8a4.5 4.5 0 0 1 3.4 7.4"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
};
const SVG_NS = 'http://www.w3.org/2000/svg';

export function icon(name) {
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('fill', 'none');
  s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.75');
  s.setAttribute('stroke-linecap', 'round');
  s.setAttribute('stroke-linejoin', 'round');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || '';
  return s;
}

// ── faces ──────────────────────────────────────────────────────────────────
// A person with no picture in the database gets a plain silhouette, a round
// head over round shoulders cut by the circle — nobody's gender, nobody's face
// (owner, 24 Sept 2026). Filled in the role's colour on the role's tint, drawn
// inline, so it needs no network and looks the same offline. A stored
// photo_url always wins. (0.7.93 and before: stock portraits from randomuser.me;
// 0.7.94: a drawn smile.)
const FACE_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<circle cx="12" cy="9.6" r="4.4"/>' +
  '<path d="M3.2 24.5c0-5.3 3.9-8.9 8.8-8.9s8.8 3.6 8.8 8.9z"/></svg>';
export function faceIcon() {
  const s = document.createElement('span');
  s.className = 'face';
  s.innerHTML = FACE_SVG;
  return s;
}

// The G1's face: where the AI speaks in the console — the whole-greenhouse report, the assistant (0.7.239, owner
// 12 Oct 2026: "add in the ai report on top left the avatar face of a G1, the same for the AI assistant"). Drawn from
// the photograph of the robot he sent ("try to capture from this pic"): the black head, the face plate ringed with
// cyan light, the light bar across it, the three sensors above and the camera under it, on the silver shoulders.
// A drawing and not a cut of the photograph: it stays sharp at 18 px, and the picture is the maker's, not ours to
// publish. Flat colours and no ids, so it can stand many times on a page. size: 'xs', 'sm', '' or 'lg'.
// a light ground (owner, 22 Oct 2026: "a clear background to be more visible"), the shoulders darker to stand on it
const G1_SVG = '<svg viewBox="0 0 64 64" aria-hidden="true">' +
  '<rect width="64" height="64" fill="#e3f6fa"/>' +
  '<path d="M4 66C6 54 18 50.5 32 50.5S58 54 60 66z" fill="#7d8b9b"/>' +                       // the shoulders
  '<path d="M24 46h16v9H24z" fill="#0b0e13"/>' +                                                // the neck
  '<path d="M32 5.5c12.5 0 20.5 8.5 20.5 21 0 13-7.5 26-20.5 28.500C19 53.5 11.500 40.500 11.500 26.500 11.500 14 19.500 5.500 32 5.500z" fill="#0b0e13"/>' +
  '<path d="M19 15.500Q32 9.500 45 15.500C54 26 44 48 32 49.500 20 48 10 26 19 15.500z" fill="none" stroke="#3fe0ff" stroke-opacity=".28" stroke-width="5" stroke-linejoin="round"/>' +
  '<path d="M19 15.500Q32 9.500 45 15.500C54 26 44 48 32 49.500 20 48 10 26 19 15.500z" fill="#05070a" stroke="#4fe6ff" stroke-width="2" stroke-linejoin="round"/>' +
  '<circle cx="26" cy="19" r="1.1" fill="#1f7f99"/><circle cx="32" cy="18.300" r="1.1" fill="#1f7f99"/><circle cx="38" cy="19" r="1.1" fill="#1f7f99"/>' +
  '<path d="M22.500 25.500h19" fill="none" stroke="#9ff3ff" stroke-width="2.600" stroke-linecap="round"/>' +
  '<circle cx="32" cy="32.500" r="3.200" fill="#1a232f" stroke="#536478" stroke-width=".8"/><circle cx="32" cy="32.500" r="1.300" fill="#05070a"/>' +
  '<circle cx="33" cy="31.500" r=".5" fill="#cfe9ff"/></svg>';
export function g1Face(size = 'sm', title = 'The AI') {
  const b = el('span', ['avatar', 'g1', size].filter(Boolean).join(' '));
  b.innerHTML = G1_SVG;
  b.title = title;
  return b;
}

// One list of everyone's own pictures, keyed by worker id. Every avatar on
// every page reads it, and setPhotos() — called at sign-in and whenever People
// loads or saves — repaints the avatars already on screen, so a picture
// changed on People shows at once on the plan, the top bar and Settings.
const PHOTOS = new Map();

export function setPhotos(rows) {
  for (const r of rows || []) {
    const id = r.worker_id ?? r.id;
    if (!id) continue;
    if (r.colour_place != null) PLACE.set(String(id), Number(r.colour_place)); else placeOf(id);   // their colour without a picture
    if (r.photo_url) PHOTOS.set(id, r.photo_url); else if ('photo_url' in r) PHOTOS.delete(id);
  }
  document.querySelectorAll('.avatar[data-wid]').forEach(paintPhoto);
  document.querySelectorAll('.avatar.no-photo').forEach(paintColour);
}

// A person's own colour: their place at their site picks it (worker.colour_place, FarmBox 0220 — given once when the
// person is created, read at sign-in by setPhotos; Naked Brain reads the same number), so no two people of a site
// ever have the same and both apps agree. The first sixteen places are colours chosen to be told apart at a glance
// (blue, red, green, orange…); past those the hue turns by the golden angle (never a whole number, so never one of
// the sixteen nor twice the same) in three tones. Somebody new takes the next place: nobody else's colour moves.
// A key with no place (no worker row, a database before 0220) takes the next free one for this visit.
const PLACE = new Map();
const placeOf = key => {
  const k = String(key || '');
  if (!PLACE.has(k)) PLACE.set(k, Math.max(-1, ...PLACE.values()) + 1);
  return PLACE.get(k);
};
const PERSON_COLOURS = [[210, 70, 50], [0, 70, 55], [135, 55, 40], [30, 90, 52], [275, 60, 58], [175, 70, 38], [325, 75, 62], [50, 85, 45],
                        [20, 45, 35], [235, 55, 35], [85, 60, 45], [300, 45, 38], [190, 80, 55], [350, 55, 35], [0, 0, 55], [155, 50, 60]];
const TONES = [[62, 48], [70, 62], [50, 36]];   // saturation %, lightness %
export function personColour(key) {
  const i = placeOf(key);
  if (i < PERSON_COLOURS.length) { const [hue, s, l] = PERSON_COLOURS[i]; return { hue, s, l }; }
  const [s, l] = TONES[i % 3];
  return { hue: Math.round(((i * 137.508) % 360) * 1000) / 1000, s, l };
}
function paintColour(box) {
  const c = personColour(box.dataset.key);
  box.style.setProperty('--ph', c.hue); box.style.setProperty('--ps', c.s + '%'); box.style.setProperty('--pl', c.l + '%');
}

function paintPhoto(box) {
  const src = PHOTOS.get(box.dataset.wid) || box.dataset.own || '';
  if (box.dataset.src === src && box.firstChild) return;
  box.dataset.src = src;
  if (!src) {                                        // no picture in the database: the drawn face
    box.textContent = ''; box.append(faceIcon()); box.classList.remove('has-photo');
    // each person their own colour (0.7.226), so two people without a picture are told apart; the same on every page
    box.classList.add('no-photo'); paintColour(box);
    return;
  }
  box.classList.remove('no-photo');
  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  img.onload = () => {
    if (box.dataset.src !== src) return;          // a newer picture won the race
    box.textContent = ''; box.append(img); box.classList.add('has-photo');
  };
  img.src = src;
}

// p is anything with a name and an id: { worker_id | id, name, role?, photo_url? }.
// The worker id is the key wherever there is one, so a person has the same
// face on People, on the plan and in the rail; app.js looks the signed-in
// person's worker row up for that reason. size is '', 'sm' or 'lg'.
export function avatar(p, size = '') {
  const cls = ['avatar', size, p.role && 'r-' + p.role].filter(Boolean).join(' ');
  const box = el('div', cls);
  box.title = p.name || '';
  box.dataset.wid = p.worker_id ?? '';
  box.dataset.key = p.worker_id ?? p.id ?? p.name;
  if (p.photo_url) box.dataset.own = p.photo_url;
  paintPhoto(box);
  return box;
}

// Available systems and media (migration 0057): one list for every page, read
// from system_catalog at sign-in (setCatalog) and after an edit on Farm setup.
// The built-in copy below is only what shows before the first read.
let CATALOG = {
  systems: [['nft','NFT',['net_cup']],['ngs','NGS',['net_cup']],
            ['drip_substrate','Drip-irrigated substrate',['slab','bucket']],
            ['ebb_flow','Ebb & flow',['pot','tray','rockwool']],
            ['vertical_tower','Vertical tower',['net_cup']],['dwc','DWC',['net_cup']]]
    .map(([code, label, default_media]) => ({ code, label, active: true, default_media })),
  media: [['net_cup','Net cup'],['pot','Pots'],['tray','Trays'],['rockwool','Rockwool'],
          ['slab','Slab'],['bucket','Bucket']]
    .map(([code, label]) => ({ code, label, active: true })),
};
export function setCatalog(c) {
  if (c && Array.isArray(c.systems) && Array.isArray(c.media)) CATALOG = c;
}
export const catalog = () => CATALOG;
// [code, label] pairs for pickers: active entries, plus any inactive one in `keep`
export const systemTypes = (keep = []) => CATALOG.systems
  .filter(x => x.active || keep.includes(x.code)).map(x => [x.code, x.label]);
export const mediaList = (keep = []) => CATALOG.media
  .filter(x => x.active || keep.includes(x.code)).map(x => [x.code, x.label]);
const tidy = v => String(v || '').replace(/_/g, ' ');
export const systemLabel = t => CATALOG.systems.find(x => x.code === t)?.label ?? tidy(t);
export const mediumLabel = m => CATALOG.media.find(x => x.code === m)?.label ?? tidy(m);
// the systems whose default media overlap a crop's media — where it can grow
export const systemsFor = media => CATALOG.systems
  .filter(x => x.active && (x.default_media || []).some(m => (media || []).includes(m)));

// A sub-family's colour: the same hue wherever it appears (Procedures, People),
// fixed for the ones FarmLab uses and derived from the name for any new one.
const SUB_HUES = {
  'crop care': 140, 'nutrients & water': 195, 'irrigation': 215, 'harvest & packing': 42,
  'sanitation': 172, 'pest & disease': 355, 'climate': 22, 'pumps & filters': 262,
  'electrical': 55, 'safety': 320, 'purchasing': 285, 'admin': 230, 'commissioning': 95,
};
export function subFamilyHue(name) {
  const k = String(name || '').trim().toLowerCase();
  if (k in SUB_HUES) return SUB_HUES[k];
  let h = 0;
  for (const c of k) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
export function subFamilyTag(name, cls = 'tag') {
  if (!name) return el('span', 'hint', '—');
  const t = el('span', cls + ' sub', name);
  t.style.setProperty('--h', subFamilyHue(name));
  return t;
}

// A page or a window being read (0.7.105): the words and a bar under them. Without a
// number the bar runs back and forth, so a slow connection never looks like a page
// that has stopped; .set(pct, words) turns it into a bar that fills (the start-up).
export function loading(text = 'Reading…', pct = null) {
  const w = el('div', 'loading');
  w.setAttribute('role', 'status');
  w.setAttribute('aria-live', 'polite');
  const words = el('span', null, text);
  const bar = el('div', 'loading-bar' + (pct == null ? ' busy' : ''));
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', text);
  const fill = el('i');
  if (pct != null) { fill.style.width = pct + '%'; bar.setAttribute('aria-valuenow', String(pct)); }
  bar.append(fill);
  w.append(words, bar);
  w.set = (p, t) => {
    bar.classList.remove('busy');
    fill.style.width = p + '%';
    bar.setAttribute('aria-valuenow', String(Math.round(p)));
    if (t) { words.textContent = t; bar.setAttribute('aria-label', t); }
  };
  return w;
}

// Internal or external nursery for a batch (0101). The field hides itself for a
// crop that starts in place (no nursery phase: microgreens, strawberry runners).
export const NURSERY = [['internal', 'Internal nursery — we sow them'], ['external', 'External nursery — we order them']];
// farmDefault: the farm's nursery_default (FarmBox1 orders everything) wins over the crop's own.
// value() is null until the person changes the menu, so the database's default decides — a
// batch planned at FarmBox1 used to be switched to "we sow them" by the field's untouched
// "internal" (review 3 Oct 2026).
export function nurseryField(crop, farmDefault = null) {
  const sel = selectBox(NURSERY, 'internal');
  let touched = false;
  sel.addEventListener('change', () => { touched = true; });
  const f = field('Seedlings', sel, 'Internal: the sowing is planned in our nursery from the cycle. External: an Office task '
    + 'orders them from the nursery in time (with the farm\'s spare, at most 3 %), and a task receives them the working day before the transplant.');
  const set = c => { f.style.display = c?.nursery ? '' : 'none'; if (c?.nursery && !touched) sel.value = farmDefault || c.nursery; };
  set(crop);
  return { field: f, select: sel, set, value: () => f.style.display === 'none' || !touched ? null : sel.value };
}
const dm = d => d ? new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—';
export function nurseryLine(b) {
  if (!b?.nursery) return '';
  if (b.nursery === 'internal') return 'Internal nursery' + (b.sow_date ? ' · sown ' + dm(b.sow_date) : '');
  const n = b.nursery_plan || {};
  return ['External nursery' + (n.supplier ? ' · ' + n.supplier : ''),
          n.plants ? `${n.plants} plants (${n.trays} tray${n.trays == 1 ? '' : 's'}, ${Number(n.spare_pct)} % spare)` : null,
          n.ordered_at ? 'ordered ' + dm(n.ordered_at) : n.order_by ? (n.late ? 'order today — late' : 'order by ' + dm(n.order_by)) : null,
          n.received_at ? 'received ' + dm(n.received_at) : n.delivery ? 'delivery ' + dm(n.delivery) : null].filter(Boolean).join(' · ');
}

// The crop's sowing parameters as one line: "1 seed/plug · 10 mm deep · vermiculite · 24–28 °C" (0074).
export function sowingLine(s) {
  if (!s || typeof s !== 'object') return '';
  const n = v => (v === '' || v == null ? null : Number(v));
  return [n(s.seeds_per_plug) != null ? `${n(s.seeds_per_plug)} seed${n(s.seeds_per_plug) === 1 ? '' : 's'}/plug` : null,
          n(s.seed_g_per_tray) != null ? `${n(s.seed_g_per_tray)} g/tray` : null,
          n(s.depth_mm) != null ? (n(s.depth_mm) === 0 ? 'on the surface' : `${n(s.depth_mm)} mm deep`) : null,
          s.cover && s.cover !== 'none' ? String(s.cover) : null,
          n(s.blackout_days) != null ? `blackout ${n(s.blackout_days)} d` : null,
          s.germination_c ? `${s.germination_c} °C` : null,
          s.notes || null].filter(Boolean).join(' · ');
}

// A crop's picture, drawn like a face (0088): the photo somebody put on the crop
// when there is one; else a default photo of the plant from Wikipedia (the page
// named in CROP_WIKI, or the crop's first word), kept on this device like the
// faces; else the crop's initials on a tint of its category. Used on the Crop
// database only — a grouped task covers several crops, so the task cards carry none.
const CROP_HUE = { fruiting_vines: 8, fruiting_bush: 24, leafy: 140, mixed_leafy: 165, herbs: 95, microgreens: 190 };
export const cropHue = category => CROP_HUE[category] ?? 200;   // the planner's bars (0.7.113)
const CROP_WIKI = {
  'Tomato cherry indeterminate': 'Cherry_tomato', 'Tomato round indeterminate': 'Tomato', 'Tomato determinate': 'Tomato',
  'Cucumber mini': 'Cucumber', 'Cucumber English': 'Cucumber', 'Climbing green bean': 'Green_bean', 'Bush green bean': 'Green_bean',
  'Bell pepper red': 'Bell_pepper', 'Bell pepper yellow': 'Bell_pepper', 'Chilli': 'Chili_pepper', 'Eggplant': 'Eggplant',
  'Courgette': 'Zucchini', 'Strawberry Albion': 'Strawberry', 'Strawberry Chandler': 'Strawberry',
  'Butterhead lettuce': 'Butterhead_lettuce', 'Iceberg lettuce': 'Iceberg_lettuce', 'Romaine lettuce': 'Romaine_lettuce',
  'Leaf lettuce': 'Lettuce', 'Frisée': 'Endive', 'Escarole': 'Endive', 'Radicchio': 'Radicchio', 'Baby spinach': 'Spinach',
  'Pak choi': 'Bok_choy', 'Kale': 'Kale', 'Swiss chard': 'Chard', 'Rocket': 'Eruca_vesicaria', 'Mizuna': 'Mizuna',
  'Mâche': 'Valerianella_locusta', 'Watercress': 'Watercress', 'Tatsoi': 'Tatsoi', 'Basil': 'Basil', 'Coriander': 'Coriander',
  'Flat parsley': 'Parsley', 'Curly parsley': 'Parsley', 'Dill': 'Dill', 'Mint': 'Mentha', 'Chives': 'Chives', 'Thyme': 'Thyme',
  'Oregano': 'Oregano', 'Sage': 'Salvia_officinalis',
  // the microgreens: the Microgreen page's picture is a researcher at the trays, so the
  // shoots themselves — pea shoots and broccoli sprouts have a page; the rest a tray photo
  'Pea microgreens': 'Pea_shoots', 'Broccoli microgreens': 'Broccoli_sprouts',
};
const MICRO_TRAY = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5c/Lufa_Farms_Microgreens_in_Trays.jpg/330px-Lufa_Farms_Microgreens_in_Trays.jpg';
const wikiTitle = c => CROP_WIKI[c.name] || (c.category === 'microgreens' ? MICRO_TRAY : String(c.name || '').split(/[ —(]/)[0]);
// The 50 rows of the Crop database would ask Wikipedia 50 times at once, and it
// answers a burst with empties: the lookups go three at a time, one title asked
// once (the same promise shared), and only a real answer — a picture, or a page
// with none — is remembered; a refused or failed request is asked again next time.
const WIKI_PENDING = new Map();
let wikiSlots = 0; const wikiQueue = [];
const wikiTurn = () => new Promise(res => { wikiQueue.push(res); pump(); });
const pump = () => { while (wikiSlots < 3 && wikiQueue.length) { wikiSlots++; wikiQueue.shift()(); } };
const wikiDone = () => { wikiSlots--; setTimeout(pump, 120); };
const cropDefault = c => {
  const title = wikiTitle(c);
  if (!title) return Promise.resolve('');
  if (/^https?:/.test(title)) return Promise.resolve(title);   // a picture named outright
  const key = 'fbc_cropimg_' + title;
  try { const hit = localStorage.getItem(key); if (hit !== null) return Promise.resolve(hit); } catch { /* no storage */ }
  if (WIKI_PENDING.has(title)) return WIKI_PENDING.get(title);
  const p = (async () => {
    await wikiTurn();
    try {
      const r = await fetch('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title), { headers: { Accept: 'application/json' } });
      if (r.status === 404) { try { localStorage.setItem(key, ''); } catch { /* fine */ } return ''; }
      if (!r.ok) return '';
      const j = await r.json();
      const url = j?.thumbnail?.source || '';
      try { localStorage.setItem(key, url); } catch { /* fine */ }
      return url;
    } catch { return ''; }
    finally { wikiDone(); WIKI_PENDING.delete(title); }
  })();
  WIKI_PENDING.set(title, p);
  return p;
};
export function cropAvatar(c, size = '') {
  const box = el('div', ['avatar', 'crop', size].filter(Boolean).join(' '), initials(c.name || '?'));
  box.style.background = `hsl(${CROP_HUE[c.category] ?? 200} 45% 45%)`;
  box.title = c.name || '';
  const show = src => {
    if (!src) return;
    const img = new Image(); img.alt = ''; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
    img.onload = () => { box.textContent = ''; box.append(img); box.classList.add('has-photo'); };
    img.src = src;
  };
  if (c.photo_url) show(c.photo_url);
  else cropDefault(c).then(show);
  return box;
}

// How a procedure repeats, in words (0093, 0094): "Every working day",
// "Mon, Thu · every 2 weeks", "Sat, Sun · holidays too", "With the crop plan",
// "When needed". The same words as the Repeats menu in the editor.
const DAY_ABBR = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export function scheduleText(p) {
  const f = p?.frequency;
  if (f === 'Per batch' || f === 'Per crop template') return 'With the crop plan';
  if (f !== 'Routine') return 'When needed';
  const days = [...(p.repeat_days || [])].sort((a, b) => a - b);
  const n = Number(p.repeat_weeks) || 1;
  const which = days.length === 7 ? 'Every working day' : days.map(d => DAY_ABBR[d - 1]).join(', ');
  return which + (n > 1 ? ` · every ${n} weeks` : '') + (p.on_holidays ? ' · holidays too' : '');
}
