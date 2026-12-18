// Keyboard shortcuts (D4, improvements 17 Dec 2026).
//   /          open the search (jump.js)         Ctrl+K opens it too — bound by jump.js itself, not here
//   g then X   go to a section (X is its letter; `g` shows the letters, Esc or any other key cancels)
//   n          press the page's primary Add button
//   ?          show this list
//
// Nothing happens until installShortcuts(api) is called. `api`:
//   sections:   () => [[secKey, secTitle, [[tabKey, tabTitle], …]], …]   read when `g` or `?` is pressed (never copied);
//                                                                         app.js' SECTIONS object is accepted too
//   go:         route => void     route = 'section' or 'section/tab' (app.js sets location.hash = '#/' + route)
//   openJump:   () => void        what `/` calls (the object installJump() returns has it as .open)
//   letters:    { secKey: 'x' }   (optional) fixed letters; the others get the first free letter of their title
// Returns { remove, letters, primaryAdd }.
//
// The primary Add button of a page ("n"): the first visible, enabled button inside the page that carries
// data-primary-add; if none does, the first visible, enabled button of the page whose text starts with Add, New, Create,
// Record, Raise or Commission (an optional "+" first). A page that has several such buttons and wants a particular one
// to be the answer gives it data-primary-add. Buttons inside a drawer or dialog are never taken.
//
// It never fires: while typing (input, textarea, select, contenteditable), with Ctrl, Alt or Meta held, while a drawer,
// dialog, the photo viewer, the slides player, the 3D view or the PIN pad is open, in the entrance screen (kiosk) or the
// farm box's session, or for a key another handler already took (defaultPrevented). It listens in the bubbling phase,
// after those players' own capturing handlers, and only prevents the key it acted on.
import { BOX } from './api.js';
import { kioskOn } from './screen.js';
import { el } from './ui.js';

const ADD_WORDS = /^(\+\s*)?(add|new|create|record|raise|commission)\b/i;
const OPEN_LAYER = '[role="dialog"], [aria-modal="true"], dialog[open], .drawer, .scrim, .viewer, .pz-player, .f3-box, .kpin-scrim, .jump-overlay';
const GO_WINDOW = 2500;

let installed = null;

const visible = n => !!(n && (n.offsetWidth || n.offsetHeight || n.getClientRects().length));
const typing = t => {
  if (!t || t === document.body) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable === true
    || !!t.closest?.('[contenteditable=""], [contenteditable="true"]');
};

function sectionsOf(api) {
  let s = [];
  try { s = typeof api.sections === 'function' ? api.sections() : api.sections; } catch { s = []; }
  if (s && !Array.isArray(s)) s = Object.entries(s).map(([k, v]) => [k, v.title, (v.tabs || []).map(t => [t[0], t[1]])]);
  return (s || []).map(([key, title, tabs]) => ({ key, title, first: tabs?.[0]?.[0] || '' }));
}
// the letters: fixed ones first, then for each section the first letter of its title that is still free, then 1–9
export function lettersFor(secs, fixed = {}) {
  const used = new Set(Object.values(fixed).map(x => String(x).toLowerCase()));
  const out = {};
  secs.forEach(s => { if (fixed[s.key]) out[s.key] = String(fixed[s.key]).toLowerCase(); });
  secs.forEach(s => {
    if (out[s.key]) return;
    const pick = [...String(s.title).toLowerCase().replace(/[^a-z]/g, '')].find(c => !used.has(c) && c !== 'g' && c !== 'n')
      || '123456789'.split('').find(c => !used.has(c));
    if (pick) { out[s.key] = pick; used.add(pick); }
  });
  return out;
}

export function primaryAdd(root = document.getElementById('shell') || document.querySelector('main') || document.body) {
  const ok = b => !b.disabled && b.getAttribute('aria-disabled') !== 'true' && visible(b) && !b.closest(OPEN_LAYER);
  const marked = [...root.querySelectorAll('[data-primary-add]')].find(ok);
  if (marked) return marked;
  return [...root.querySelectorAll('button, a.btn')].find(b => ok(b) && ADD_WORDS.test((b.textContent || '').trim())) || null;
}

export function installShortcuts(api = {}) {
  if (installed) return installed;
  let goMode = null, goTimer = null, help = null, hint = null;

  const route = sec => { const t = sec.first; const r = t ? `${sec.key}/${t}` : sec.key; api.go ? api.go(r) : (location.hash = '#/' + r); };
  const endGo = () => { goMode = null; clearTimeout(goTimer); hint?.remove(); hint = null; };
  const closeHelp = () => { help?.remove(); help = null; };

  function listRows() {
    const secs = sectionsOf(api), L = lettersFor(secs, api.letters);
    return { secs, L };
  }
  function showGo() {
    const { secs, L } = listRows();
    hint = el('div', 'sc-go');
    hint.setAttribute('role', 'status');
    hint.append(el('b', null, 'Go to'));
    secs.forEach(s => { if (L[s.key]) { const k = el('span', 'sc-item'); k.append(el('kbd', null, L[s.key]), document.createTextNode(' ' + s.title)); hint.append(k); } });
    document.body.append(hint);
    goMode = L; goMode.__secs = secs;
    clearTimeout(goTimer); goTimer = setTimeout(endGo, GO_WINDOW);
  }
  function showHelp() {
    if (help) return;
    const { secs, L } = listRows();
    help = el('div', 'sc-overlay');
    const box = el('div', 'sc-box');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Keyboard shortcuts');
    box.append(el('h2', null, 'Keyboard shortcuts'));
    const row = (k, t) => { const r = el('div', 'sc-row'); const kk = el('span', 'sc-keys'); k.forEach((x, i) => { if (i) kk.append(document.createTextNode(' then ')); kk.append(el('kbd', null, x)); }); r.append(kk, el('span', null, t)); box.append(r); };
    row(['/'], 'Search and jump (also Ctrl+K)');
    row(['n'], 'Add — the page\'s main Add button');
    row(['g'], 'Go to a section, then its letter:');
    secs.forEach(s => { if (L[s.key]) row(['g', L[s.key]], s.title); });
    row(['?'], 'This list');
    row(['Esc'], 'Close a window or cancel');
    help.append(box);
    help.addEventListener('mousedown', e => { if (e.target === help) closeHelp(); });
    document.body.append(help);
  }

  const onKey = e => {
    if (e.key === 'Escape') { if (help) { closeHelp(); e.preventDefault(); } if (goMode) endGo(); return; }
    if (e.defaultPrevented || e.isComposing || e.repeat) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (BOX || kioskOn()) return;
    if (typing(e.target) || typing(document.activeElement)) return;
    if (help) { return; }                                   // the list is open: any other key is left alone
    if (document.querySelector(OPEN_LAYER)) { if (goMode) endGo(); return; }
    const k = e.key;
    if (goMode) {
      const L = goMode, secs = goMode.__secs;
      endGo();
      const key = Object.keys(L).find(x => x !== '__secs' && L[x] === String(k).toLowerCase());
      if (key) { e.preventDefault(); route(secs.find(s => s.key === key)); }
      return;
    }
    if (k === '/') { if (api.openJump) { e.preventDefault(); api.openJump(); } }
    else if (k === '?') { e.preventDefault(); showHelp(); }
    else if (k === 'g') { e.preventDefault(); showGo(); }
    else if (k === 'n') { const b = primaryAdd(); if (b) { e.preventDefault(); b.click(); } }
  };
  document.addEventListener('keydown', onKey);

  installed = { letters: () => lettersFor(sectionsOf(api), api.letters), primaryAdd,
    remove() { document.removeEventListener('keydown', onKey); endGo(); closeHelp(); installed = null; } };
  return installed;
}
