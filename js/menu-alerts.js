// The menu's red numbers and the bell under them (owner, 29 Dec 2026: "all notifications built as an easy list that could be checked and put in silent
// easily, otherwise are not useful"). Every number of the menu is the sum of the lines of one list; on each line a person can
//   check    the number goes, and comes back only for what is new since
//   silence  the line never counts in the menu again, until its bell is pressed once more; its desktop alert (notify.js) is silent too
// Nothing is changed on the farm by either: the pages, the Overview and FarmNet say what they said. Kept on this device, for this person, for each FarmBox.
//
// A line, "signal": { id, sec, label, route, unit?, n, whole } a number, or { …, items: [{ k, unit, text, sub }], units } things with a name, each to be
// checked alone. `whole` false, or a unit missing from `units`: not all was read, so nothing that was checked is forgotten because of it.
import { getSession } from './api.js';
import { el, icon, pref } from './ui.js';

const KEY = 'fbc_menu_alerts';
const uid = () => getSession()?.user?.id || '';
const all = () => { try { const v = JSON.parse(pref.get(`${KEY}:${uid()}`) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const kept = farm => { const v = all()[farm]; return { seen: { ...v?.seen }, mute: { ...v?.mute } }; };
const keep = (farm, st) => pref.set(`${KEY}:${uid()}`, JSON.stringify({ ...all(), [farm]: st }));
export const isSilent = (farm, id) => !!kept(farm).mute[id];

// ── the rules (pure: scripts/check-menu-alerts.mjs) ──
export const total = s => s.items ? s.items.length : Number(s.n || 0);
export const news = (s, seen) => s.items ? s.items.filter(x => !(Array.isArray(seen) && seen.includes(x.k))).length : Math.max(0, total(s) - Number(seen || 0));
// what was checked goes down with what is left: 544 checked, 500 left, then 501 is one new
export function settle(s, seen) {
  if (seen == null) return seen;
  if (!s.items) return s.whole === false ? seen : Math.min(Number(seen), total(s));
  const now = new Set(s.items.map(x => x.k));
  return Array.isArray(seen) ? seen.filter(k => now.has(k) || !s.units?.includes(k.split('|')[0])) : [];
}
// a unit that did not answer keeps what was last known of it: a number never goes down because of a read refused
export function merge(s, old) {
  if (!old) return s;
  if (!s.items) return s.whole === false ? { ...s, n: Math.max(total(s), total(old)) } : s;
  const left = old.items.filter(x => !s.units?.includes(x.k.split('|')[0]));
  return left.length ? { ...s, items: [...s.items, ...left] } : s;
}
export const sectionNews = (list, st) => list.reduce((o, s) => ({ ...o, [s.sec]: (o[s.sec] || 0) + (st.mute[s.id] ? 0 : news(s, st.seen[s.id])) }), {});

// ── what is on screen ──
let farmId = null, signals = new Map(), api = null, box = null;
const list = () => [...signals.values()].sort((a, b) => api.order(a.sec) - api.order(b.sec));

// what was just read (a signal not in it stays as it was: not read). A null list, or another FarmBox: from nothing
export function setSignals(farm, rows) {
  if (farm !== farmId) { farmId = farm; signals = new Map(); }
  if (!rows) return paint();
  const st = kept(farm), was = JSON.stringify(st.seen);
  rows.forEach(x => { const s = merge(x, signals.get(x.id)); signals.set(s.id, s); if (s.id in st.seen) st.seen[s.id] = settle(s, st.seen[s.id]); });
  if (JSON.stringify(st.seen) !== was) keep(farm, st);
  paint();
}
export function forgetSignals() { farmId = null; signals = new Map(); close(); paint(); }

function paint() {
  if (!api) return;
  const st = kept(farmId), sums = sectionNews(list(), st);
  document.querySelectorAll('.rail a[data-route]').forEach(a => {
    const n = sums[a.dataset.route] || 0, had = a.querySelector('.rail-num');
    if (!n) { had?.remove(); return; }
    const s = had || el('span', 'rail-num');
    s.textContent = n > 99 ? '99+' : String(n);
    s.title = list().filter(x => x.sec === a.dataset.route && !st.mute[x.id] && news(x, st.seen[x.id])).map(x => `${news(x, st.seen[x.id])} ${x.label}`).join(' · ');
    if (!had) a.append(s);
  });
  const some = list().filter(x => st.mute[x.id]).length, b = api.button;
  b.title = 'What the red numbers are: check them or silence them' + (some ? ` (${some} silent)` : '');
  if (box) draw();
}

const change = f => { const st = kept(farmId); f(st); keep(farmId, st); paint(); };
const checkAll = (st, s) => { st.seen[s.id] = s.items ? s.items.map(x => x.k) : total(s); };
const tool = (name, label, on, act) => {
  const b = el('button', 'ma-btn' + (on ? ' is-on' : '')); b.type = 'button'; b.append(icon(name)); b.title = label; b.setAttribute('aria-label', label);
  b.onclick = act; return b;
};

const list0 = v => Array.isArray(v) ? v : [];      // a number kept by 0.55.11, when the traps had no names
function line(s, st) {
  const mute = !!st.mute[s.id], n = total(s), fresh = news(s, st.seen[s.id]), out = el('div', 'ma-kind' + (mute ? ' is-silent' : fresh ? ' is-new' : ''));
  const row = el('div', 'ma-row'), go = el('button', 'ma-go'); go.type = 'button'; go.dataset.id = s.id;
  const words = el('span', 'ma-words');
  words.append(el('b', null, s.label), el('small', null, mute ? `silent · ${n} now` : fresh === n ? 'to look at' : fresh ? `${fresh} new of ${n}` : `checked · ${n} still there`));
  go.append(icon(api.icon(s.sec)), words, el('span', 'ma-n', String(mute || !fresh ? n : fresh)));
  go.title = `Open ${s.label}`; go.onclick = () => { close(); api.go(s.route); };
  const check = tool('check', `Checked: ${s.label}`, false, () => { change(x => checkAll(x, s)); focus(s.id); });
  check.disabled = mute || !fresh;
  const bell = tool(mute ? 'bell-off' : 'bell', mute ? `Silent: press to count ${s.label} again` : `Silence ${s.label}`, mute, () => { change(x => { if (mute) delete x.mute[s.id]; else x.mute[s.id] = 1; }); focus(s.id); });
  bell.setAttribute('aria-pressed', String(mute));
  row.append(go, check, bell); out.append(row);
  if (s.items && !mute) s.items.filter(x => !list0(st.seen[s.id]).includes(x.k)).forEach(x => {
    const r = el('div', 'ma-row ma-item'), g = el('button', 'ma-go'), w = el('span', 'ma-words'); g.type = 'button';
    w.append(el('span', null, x.text), el('small', null, x.sub || '')); g.append(w); g.onclick = () => { close(); api.go(s.route, x.unit); };
    r.append(g, tool('check', `Checked: ${x.text}`, false, () => { change(y => { y.seen[s.id] = [...list0(y.seen[s.id]), x.k]; }); focus(s.id); }));
    out.append(r);
  });
  return out;
}
const focus = id => box?.querySelector(`.ma-go[data-id="${id}"]`)?.focus({ preventScroll: true });

function draw() {
  // a line with nothing in it is not shown, unless it is silent: its bell must be found again
  const st = kept(farmId), rows = list().filter(s => total(s) || st.mute[s.id]), top = box.querySelector('.ma-list')?.scrollTop || 0;
  const at = box.contains(document.activeElement) && document.activeElement !== box ? document.activeElement : null, was = at && (at.getAttribute('aria-label') || at.dataset.id || at.textContent);
  const head = el('div', 'ma-head'), every = el('button', 'btn btn-sm btn-ghost', 'Check all'), body = el('div', 'ma-list');
  every.type = 'button'; every.disabled = !rows.some(s => !st.mute[s.id] && news(s, st.seen[s.id]));
  every.onclick = () => { change(x => rows.forEach(s => { if (!x.mute[s.id]) checkAll(x, s); })); box?.focus(); };
  head.append(el('b', null, 'Notifications'), every);
  // what waits first, then what was checked, the silent ones last; in the menu's order within each
  const rank = s => st.mute[s.id] ? 2 : news(s, st.seen[s.id]) ? 0 : 1;
  rows.sort((a, b) => rank(a) - rank(b)).forEach(s => body.append(line(s, st)));
  if (!rows.length) body.append(el('div', 'hint', signals.size ? 'Nothing to look at.' : 'Reading…'));
  box.replaceChildren(head, body, el('div', 'hint', 'Checked comes back only for something new. Silent never counts, until you press its bell again. For you, on this device.'));
  body.scrollTop = top;
  // drawn again under somebody's Tab: the same button, or the list itself when that one is gone
  if (at) ([...box.querySelectorAll('button')].find(b => !b.disabled && (b.getAttribute('aria-label') || b.dataset.id || b.textContent) === was) || box).focus({ preventScroll: true });
}

function close(back = false) {
  if (!box) return;
  box.remove(); box = null; api.button.setAttribute('aria-expanded', 'false'); api.button.classList.remove('is-open');
  if (back) api.button.focus();
}
function open() {
  box = el('section', 'card ma-pop'); box.id = 'menuAlerts'; box.tabIndex = -1; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', 'Notifications');
  document.body.append(box); draw(); box.focus({ preventScroll: true });
  api.button.setAttribute('aria-expanded', 'true'); api.button.classList.add('is-open');
  api.read();
}

// a = { button, go: (route, unitId) => void, order: section => place in the menu, icon: section => its icon's name, read: () => void (asks again) }
export function installMenuAlerts(a) {
  api = a;
  a.button.addEventListener('click', () => { if (box) close(); else open(); });      // not stopped: a phone's bar folds itself on it (narrow.js)
  // a press inside redraws the list: by the time it is here the button pressed is no longer in the page
  document.addEventListener('click', e => { if (box && e.target.isConnected && !box.contains(e.target) && !api.button.contains(e.target)) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && box) { e.stopPropagation(); close(true); } });
  addEventListener('hashchange', () => close());
}
