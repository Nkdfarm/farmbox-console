// Search and jump (D3, improvements 17 Dec 2026): Ctrl+K — or the small search button — opens one box that finds a page or
// a tab, and a crop, a batch or lot code, a zone, a person, a procedure, a product, a piece of equipment. Enter opens it.
//
// Nothing happens until installJump(api) is called. `api` is what app.js gives:
//   sections: () => [[secKey, secTitle, [[tabKey, tabTitle], …]], …]   read at every opening (the tab list is never copied;
//                                                                       app.js' SECTIONS object {key:{title,tabs:[[k,t,fn]]}}
//                                                                       is accepted too, as is a tabsOf()-filtered list)
//   go:       route => void      route = 'section/tab' or 'section/tab/arg' (app.js sets location.hash = '#/' + route)
//   farm:     () => farm         the farm on screen (to put its own results first)
//   mount:    Element (optional) where the small search button goes; without it the button floats (.jump-btn)
//   keys:     false (optional)   do not bind Ctrl+K here (shortcuts.js can call the returned open())
// Returns { open, close, button }.
//
// What it reads: the console's own tables with its sign-in, through api.js select() — row-level security decides what a
// person sees, no filter by farm is written here (a result of another unit is only marked). One light query per kind
// (limit 5, only the columns shown), after 250 ms without typing, from two letters. The farm box (offline) searches
// pages only: it has no table reads.
import { select, BOX } from './api.js';
import { kioskOn } from './screen.js';
import { el } from './ui.js';

const DEBOUNCE = 250, PER_KIND = 5;

let installed = null;

// ── the tab list, read at run time ─────────────────────────────────────────
function pagesOf(api) {
  let s = [];
  try { s = typeof api.sections === 'function' ? api.sections() : api.sections; } catch { s = []; }
  if (s && !Array.isArray(s)) s = Object.entries(s).map(([k, v]) => [k, v.title, (v.tabs || []).map(t => [t[0], t[1]])]);
  const out = [];
  (s || []).forEach(([sec, title, tabs]) => {
    const list = tabs || [];
    list.forEach(([tab, label]) => out.push({ route: `${sec}/${tab}`, sec, tab, title: label, section: title,
      text: `${title} ${label}`.toLowerCase(), valid: true }));
    if (!list.length) out.push({ route: sec, sec, tab: '', title, section: title, text: String(title).toLowerCase(), valid: true });
  });
  return out;
}
// a route to a page that is not (or no longer) in the list falls back on its section's first tab
function resolve(api, route) {
  const [sec, tab] = route.split('/');
  const pages = pagesOf(api);
  if (!pages.length) return route;
  if (pages.some(p => p.sec === sec && p.tab === tab)) return route;
  const first = pages.find(p => p.sec === sec);
  return first ? first.route : route;
}
const enc = s => encodeURIComponent(String(s)).replace(/%2F/gi, '%252F');
function go(api, route, arg) {
  const r = resolve(api, route);
  const full = arg && r === route ? `${r}/${enc(arg)}` : r;
  if (typeof api.go === 'function') api.go(full);
  else location.hash = '#/' + full;
}

// ── what each kind reads ───────────────────────────────────────────────────
// the typed text goes into a PostgREST pattern: the characters that mean something to it are dropped
const clean = q => q.replace(/[\\%*,()"'`;:]/g, ' ').replace(/\s+/g, ' ').trim();
const like = (cols, q) => `or=(${cols.map(c => `${c}.ilike.*${q}*`).join(',')})`;
const get = (table, cols, filter, order) =>
  select(table, `select=${cols}&${filter}&order=${order}&limit=${PER_KIND}`).then(r => Array.isArray(r) ? r : [], () => []);

const KINDS = [
  { kind: 'Crop', run: q => get('crop', 'id,name,variety,code,farm_id', like(['name', 'variety', 'code'], q), 'name.asc'),
    row: r => ({ title: r.name + (r.variety ? ` · ${r.variety}` : ''), sub: r.code, route: 'grow/library' }) },
  { kind: 'Batch', run: q => get('crop_plan', 'id,lot_code,batch_code,status,farm_id,crop(name),growing_system(code)',
      like(['lot_code', 'batch_code'], q) + '&status=neq.cancelled', 'created_at.desc'),
    // the planner opens on a growing system's code (crops.js ctx.arg): the batch is found on its table
    row: r => ({ title: `${r.lot_code || r.batch_code || 'Batch'} · ${r.crop?.name || ''}`.replace(/ · $/, ''),
      sub: [r.status, r.growing_system?.code].filter(Boolean).join(' · '), route: 'grow/planner', arg: r.growing_system?.code || '' }) },
  { kind: 'Zone', run: q => get('zone', 'id,name,code,farm_id', like(['name', 'code'], q), 'name.asc'),
    row: r => ({ title: r.name, sub: r.code, route: 'farm/zones' }) },
  { kind: 'Person', run: q => get('worker', 'id,name,role,farm_id', like(['name'], q) + '&active=is.true', 'name.asc'),
    row: r => ({ title: r.name, sub: r.role, route: 'week/team' }) },
  { kind: 'Procedure', run: q => get('sop', 'id,title,family,category', like(['title'], q), 'title.asc'),
    // the four libraries of app.js (LIB): where each procedure is listed
    row: r => ({ title: r.title, sub: [r.family, r.category].filter(Boolean).join(' · '),
      route: r.family === 'Maintenance' ? 'maintenance/preventive' : r.family === 'Office' ? 'office/management'
           : r.category === 'Pest & disease' ? 'ipm/library/procedures' : 'grow/procedures' }) },
  { kind: 'Product', run: q => get('ipm_product', 'id,name,code,kind,supplier', like(['name', 'code', 'active_ingredient'], q), 'name.asc'),
    row: r => ({ title: r.name, sub: [r.kind, r.supplier].filter(Boolean).join(' · '), route: 'ipm/library/products' }) },
  { kind: 'Equipment', run: q => get('asset', 'id,name,code,type,farm_id', like(['name', 'code'], q), 'name.asc'),
    row: r => ({ title: r.name, sub: [r.code, r.type].filter(Boolean).join(' · '), route: 'maintenance/equipment' }) },
];

// ── the box ────────────────────────────────────────────────────────────────
export function installJump(api = {}) {
  if (installed) return installed;
  let overlay = null, seq = 0, timer = null, shown = [], at = 0;

  const close = () => {
    if (!overlay) return;
    clearTimeout(timer); seq++;
    overlay.remove(); overlay = null;
    document.removeEventListener('keydown', onKey, true);
    prev?.focus?.(); prev = null;
  };
  let prev = null;

  const choose = hit => {
    if (!hit) return;
    close();
    go(api, hit.route, hit.arg);
  };

  function open() {
    if (overlay) { overlay.querySelector('input')?.focus(); return; }
    // nothing opens over the photo viewer, the slides or the PIN pad: they own the keys
    if (document.querySelector('.viewer, .pz-player, .kpin-scrim')) return;
    prev = document.activeElement;
    overlay = el('div', 'jump-overlay');
    const box = el('div', 'jump-box');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Search and jump');
    const input = el('input', 'jump-input');
    input.type = 'search'; input.autocomplete = 'off'; input.spellcheck = false;
    input.placeholder = 'Open a page, find a crop, batch, zone, person, procedure…';
    input.setAttribute('aria-label', 'Search');
    const list = el('div', 'jump-list'); list.setAttribute('role', 'listbox');
    const foot = el('div', 'jump-foot', '↑ ↓ to choose · Enter to open · Esc to close');
    box.append(input, list, foot);
    overlay.append(box);
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(); });
    document.body.append(overlay);
    document.addEventListener('keydown', onKey, true);

    const paint = () => {
      list.textContent = '';
      if (!shown.length) { list.append(el('div', 'jump-none', input.value.trim() ? 'Nothing found.' : 'Type a page, a crop, a lot code, a person…')); return; }
      let last = '';
      shown.forEach((h, i) => {
        if (h.group !== last) { list.append(el('div', 'jump-group', h.group)); last = h.group; }
        const row = el('div', 'jump-row' + (i === at ? ' on' : ''));
        row.setAttribute('role', 'option'); row.setAttribute('aria-selected', String(i === at));
        row.append(el('span', 'jump-title', h.title));
        if (h.sub) row.append(el('span', 'jump-sub', h.sub));
        row.onmousemove = () => { if (at !== i) { at = i; mark(); } };
        row.onclick = () => choose(h);
        list.append(row);
      });
    };
    const mark = () => list.querySelectorAll('.jump-row').forEach((r, i) => {
      r.classList.toggle('on', i === at); r.setAttribute('aria-selected', String(i === at));
      if (i === at) r.scrollIntoView?.({ block: 'nearest' });
    });
    overlay._mark = mark;

    const pagesFor = q => {
      const words = q.toLowerCase().split(' ').filter(Boolean);
      const rank = p => p.title.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1;
      return pagesOf(api).filter(p => words.every(w => p.text.includes(w))).sort((a, b) => rank(a) - rank(b)).slice(0, 8)
        .map(p => ({ group: 'Page', title: p.title, sub: p.section !== p.title ? p.section : '', route: p.route }));
    };
    const search = () => {
      const q = clean(input.value);
      const mine = ++seq;
      at = 0;
      shown = q ? pagesFor(q) : pagesOf(api).slice(0, 0);
      paint();
      clearTimeout(timer);
      if (q.length < 2 || BOX) return;
      timer = setTimeout(async () => {
        const farmId = (() => { try { return api.farm?.()?.id; } catch { return null; } })();
        const got = await Promise.all(KINDS.map(async k => {
          const rows = await k.run(q);
          return rows.map(r => ({ group: k.kind, farm_id: r.farm_id, ...k.row(r) }));
        }));
        if (mine !== seq || !overlay) return;
        // this farm's results first inside each kind; another unit's are marked, never hidden by code
        const flat = got.flatMap(g => g.sort((a, b) => (a.farm_id && farmId && a.farm_id !== farmId) - (b.farm_id && farmId && b.farm_id !== farmId))
          .map(h => (h.farm_id && farmId && h.farm_id !== farmId) ? { ...h, sub: [h.sub, 'another unit'].filter(Boolean).join(' · ') } : h));
        shown = [...shown.filter(h => h.group === 'Page'), ...flat];
        paint();
      }, DEBOUNCE);
    };
    input.addEventListener('input', search);
    overlay._input = input;
    search();
    input.focus();
  }

  function onKey(e) {
    if (!overlay) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!shown.length) return;
      at = (at + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
      overlay._mark?.();
    } else if (e.key === 'Enter') {
      if (e.isComposing) return;
      e.preventDefault(); choose(shown[at]);
    } else if (e.key === 'Tab') {
      e.preventDefault();                      // the box is one field: keep the focus in it
      overlay._input?.focus();
    }
  }

  // Ctrl+K / Cmd+K opens it from anywhere (also while typing: it is a chord nothing else in the console uses)
  const onGlobal = e => {
    if (api.keys === false || BOX || kioskOn()) return;   // not on the farm box or the entrance screen (verifier 18 Dec 2026)
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === 'k') {
      if (document.querySelector('.viewer, .pz-player, .kpin-scrim')) return;
      e.preventDefault();
      overlay ? close() : open();
    }
  };
  document.addEventListener('keydown', onGlobal);

  // the small search button
  const button = el('button', 'jump-btn');
  button.type = 'button'; button.title = 'Search and jump (Ctrl+K)'; button.setAttribute('aria-label', 'Search and jump');
  button.textContent = '⌕';
  button.onclick = () => open();
  (api.mount instanceof Element ? api.mount : document.body).append(button);

  installed = { open, close, button, remove() { close(); document.removeEventListener('keydown', onGlobal); button.remove(); installed = null; } };
  return installed;
}
