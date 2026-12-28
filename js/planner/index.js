// The crop planner (owner, 28 Dec 2026): the irrigation page's layout, one thin line a table, no kg and no money.
// It took the place of the Timeline and the Map of before (console/js/timeline, 0.7.113). The page asks once for a year around
// today (table_board) and turns the days itself; it asks again after a change.
import { el, loading, toast } from '../ui.js';
import { rpc, openFast } from '../api.js';
import { farmDate } from '../ui.js';
import { S, DAY, ds, readBoard, view, allTables } from './state.js';
import { topBar, chips, kinds, board, legend } from './board.js';
import { drawPanel, closePanel, itemOf } from './panel.js';

const BACK = 98, AHEAD = 392;
// the days asked by default (the background read in app.js asks the same)
export function boardRange(off = 0) {
  const t = farmDate(), today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY + off;
  return { p_from: ds(today - BACK), p_to: ds(today + AHEAD) };
}

let shift = 0, seq = 0;
export async function renderPlanner(container, farm, focus = '') {
  S.drag = false;
  if (S.farm?.id !== farm.id) Object.assign(S, { off: 0, type: null, only: null, panel: null, undo: [], data: null });
  S.farm = farm; S.mount = container; S.focus = String(focus || '').trim().toLowerCase(); shift = S.off < -70 || S.off > 200 ? S.off : 0;
  await load();
}
export async function load(fresh = false) {
  // ‹ › inside the year already read: drawn at once; past its ends the year moves with it
  if (!fresh && S.data && S.mount?.querySelector('.tp')) {
    const v = view();
    if (ds(v.from) >= S.data.from && ds(v.to) <= S.data.to) return paint();
    shift = S.off;
  }
  const here = S.mount, my = ++seq;
  await openFast([['table_board', { p_farm: S.farm.id, ...boardRange(shift) }]], {
    show: ([d]) => { readBoard(d); paint(); },
    waiting: () => { S.mount.replaceChildren(loading('Drawing the plan…')); },
    failed: e => { if (S.data && S.mount.querySelector('.tp')) { toast(e.message, 'bad'); return; } S.mount.replaceChildren(el('div', 'note bad', e.message)); },
    stillHere: () => here.isConnected && S.mount === here && my === seq, fresh,
  });
}

export function paint() {
  if (!S.data || !S.mount || S.drag) return;      // a phase is being dragged: drawn when it is let go
  const held = document.activeElement?.closest?.('.tp') ? document.activeElement.dataset.k : null, top = S.mount.querySelector('.tp-panel-body')?.scrollTop || 0;
  const root = el('div', 'tp'), card = el('div', 'card tp-card');
  card.append(kinds(), S.sections.length ? board() : el('div', 'note', 'No growing zone yet: they are added on Farm › Zones.'), legend());
  root.append(topBar(), chips(), card);
  const p = drawPanel();
  if (p) root.append(p);
  S.mount.replaceChildren(root);
  if (p) p.querySelector('.tp-panel-body').scrollTop = top;
  if (held) root.querySelector(`[data-k="${CSS.escape(held)}"]`)?.focus({ preventScroll: true });
  if (S.focus) {     // a link to one table, by its name (#/grow/planner/3B10, the Overview's map) or its zone's code (FB1-B3A): shown once
    const all = allTables(), t = all.find(x => String(x.label).toLowerCase() === S.focus) || all.find(x => String(x.system || '').toLowerCase() === S.focus); S.focus = '';
    const row = t && root.querySelector(`.tp-table[data-t="${CSS.escape(t.id)}"]`);
    if (row) { row.scrollIntoView({ block: 'center' }); row.classList.add('is-flash'); }
  }
}
addEventListener('keydown', e => { if (e.key === 'Escape' && S.panel && S.mount?.isConnected && !document.querySelector('.drawer, dialog[open]')) closePanel(); });

// ── writing ──────────────────────────────────────────────────────────────────
// One change after the other: each is made from the board as the one before left it, so two quick clicks on one table never meet.
let queue = Promise.resolve();
export function act(job, said) {
  const farm = S.farm?.id;
  S.mount?.querySelector('.tp')?.classList.add('is-saving');
  queue = queue.then(async () => {
    if (S.farm?.id !== farm) { toast('The last change was not saved: another FarmBox was opened before it.', 'bad'); return; }
    S.saving = true; S.mount?.querySelector('.tp')?.classList.add('is-saving');
    try {
      const back = await job();
      if (typeof back === 'function' && S.farm?.id === farm) { S.undo.push(back); if (S.undo.length > 30) S.undo.shift(); }
      if (said && back !== false) toast(typeof said === 'function' ? said() : said, 'ok', typeof back === 'function' && S.panel?.k !== 'edit' ? { label: 'Undo', onClick: undo } : undefined);
    } catch (e) { toast(String(e.message).replace(/ on [A-Z]\d+–[A-Z]?\d+,/, ' on this table,'), 'bad'); }   // the zone's position code, not a name anybody uses
    S.saving = false;
    if (S.mount?.isConnected) await load(true);
    S.mount?.querySelector('.tp')?.classList.remove('is-saving');
  });
  return queue;
}
export function undo() {
  const back = S.undo.pop();
  if (back) act(async () => { await back(); });
}
// What stands on these tables: change(item, table) alters the table's answer as it is now; null leaves the table out.
// The answer how each was before is the way back.
export function record(ids, change, said) {
  return act(async () => {
    const items = ids.map(id => S.tables.get(id)).filter(Boolean).map(t => change(itemOf(t), t)).filter(Boolean);
    if (!items.length) return false;
    const r = await rpc('record_tables', { p_items: items });
    return () => rpc('record_tables', { p_items: r.before.map((b, i) => ({ ...b, seen: r.after[i]?.crops || [] })) });
  }, said);
}
