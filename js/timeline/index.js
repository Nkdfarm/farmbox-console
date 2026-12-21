// renderTimeline, load and reload, the crop-cycle helpers and paint
import { farmDate, loading, el, toast, pref, money } from '../ui.js';
import { openFast } from '../api.js';
import { DAY, ds, span, dn, labelW, spans, nice, SPAN_KEY, S } from './state.js';
import { steadyBar, steadyGroups, startSteady, steadyHead } from './steady.js';
import { palette } from './drag.js';
import { weeksOf, kgRow, plantsRow } from './weeks.js';
import { scale, legend, zoneBlock } from './grid.js';
import { succession } from './succession.js';
import { openLabels, validate, discard } from './batch.js';
import { openCancelValidated } from './clear.js';
import { tagCmd } from '../registry.js';

// the window on screen: a week back from today, then the span (warm() reads the same)
export function timelineRange(off = 0) {
  const t = farmDate(); const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY;
  const from = today - 7 + off;
  return { p_from: ds(from), p_to: ds(from + span() - 1) };
}

// The board has no zone filter, so a link to one system (#/grow/planner/FB1-B3A, Farm view's link for a bay, 8 Dec 2026)
// scrolls the board to that system's block and flashes it, once, on the first drawing: the code comes in as `focusCode`, is looked up
// among this unit's systems (sys.code, case-insensitive) and dropped whether found or not — a code from the other unit
// of the site is ignored silently, and a later redraw (a drop, a reload) never pulls the board back.
let focusCode = '';
export async function renderTimeline(container, currentFarm, plannerShell, focus = '') {
  if (S.farm?.id !== currentFarm.id) { S.offset = 0; S.selected.clear(); S.steadyMode = false; S.steadyPick.clear(); S.steadyEdit = null; }
  S.farm = currentFarm; S.mount = container; S.shell = plannerShell || null;
  focusCode = String(focus || '').trim().toLowerCase();
  await load();
}

let loadSeq = 0;   // ‹ › clicked quickly: only the last period asked for draws
async function load(fresh = false) {
  const here = S.mount, my = ++loadSeq;
  await openFast([['crop_timeline', { p_farm: S.farm.id, ...timelineRange(S.offset) }]], {
    show: ([d]) => { S.data = d; paint(); },
    waiting: () => { S.mount.textContent = ''; S.mount.append(loading('Drawing the plan…')); },
    // a reload after a change that fails keeps the board on screen and says so
    failed: e => { if (fresh && S.data && S.mount.querySelector('.tl-board')) { toast(e.message, 'bad'); return; } S.mount.textContent = ''; S.mount.append(el('div', 'note bad', e.message)); },
    // the Map may have taken the same box meanwhile (crops.js: fbc_planner_view)
    stillHere: () => here.isConnected && S.mount === here && my === loadSeq && (!S.shell || pref.get('fbc_planner_view') !== 'map'), fresh,
  });
}
export const reload = () => load(true);

// ── what fits where ──────────────────────────────────────────────────────────
export const fits = (crop, sys) => (crop.media || []).some(m => (sys.media || []).includes(m))
  && (!(sys.categories || []).length || sys.categories.includes(crop.category));
export function cycleOf(crop, tp) {       // a crop's days from a transplant day number: its bar
  const hs = tp + (crop.grow_days || 0);
  const he = hs + Math.max((crop.harvest_days || 1) - 1, 0);
  // sow = the day its seedlings must be started or ordered: the farm's lead (0.7.162 — an external nursery's 4–5 weeks), else the crop's nursery days
  return { sow: tp - Math.round(crop.lead ?? crop.nursery_days ?? 0), tp, hs, he, to: he + (crop.cleanup_days || 0) };
}
const posBatches = pid => (S.data.batches || []).filter(b => b.position_id === pid && b.status !== 'harvested');
export function clashOn(pid, from, to, except) {
  return posBatches(pid).find(b => b.id !== except && dn(b.stay_from) <= to && dn(b.stay_to) >= from) || null;
}

const BAR = 20, PAGE_BAR = 20;
let widthSeen = null;
// the room there will be: emptied, the page is short and has no scroll bar of its own, drawn it has one
function widthOfMount() {
  S.mount.style.minHeight = 'calc(var(--vh, 1vh) * 200)';
  const w = S.mount.clientWidth;
  S.mount.style.minHeight = '';
  return w || 1000;
}
// a window made wider or narrower, a tablet turned: the board is drawn for its new width, not in the middle of a drag
function watchWidth(w) {
  widthSeen?.disconnect();
  const here = S.mount;
  let t = 0;
  const look = () => {
    if (widthSeen !== mine) return;   // drawn again meanwhile: that board has its own
    if (!here.isConnected || S.mount !== here) { mine.disconnect(); return; }
    if (Math.abs(here.clientWidth - w) <= PAGE_BAR || !here.querySelector('.tl-board')) return;
    // a bar held under the finger, or its right edge (its tip is on): after it
    if (document.body.classList.contains('tl-dragging') || here.querySelector('.tl-tip')) { t = setTimeout(look, 500); return; }
    paint();
  };
  const mine = widthSeen = new ResizeObserver(() => { clearTimeout(t); t = setTimeout(look, 200); });
  mine.observe(here);
}

// ── the page ─────────────────────────────────────────────────────────────────
export function paint() {
  // the same window drawn again (a selection, a drop, a move): keep where the person was looking —
  // it used to jump back to today and to the top every time (review 3 Oct 2026)
  const win = S.data.from + '|' + S.data.to, oldBoard = S.mount.querySelector('.tl-board');
  const keep = oldBoard && win === S.lastWin ? { y: oldBoard.scrollTop } : null;
  S.lastWin = win;
  S.mount.textContent = '';
  const may = S.data.may_plan, cur = S.data.currency || 'ZAR';
  const from = dn(S.data.from), to = dn(S.data.to), days = to - from + 1, today = dn(S.data.today);
  // the whole period always fits the board's width (22 Dec 2026): what is shown is chosen by the period, never scrolled to
  // sideways. BAR: the board's own scroll bar and border. Drawn again when the width changes (watchWidth).
  const LABEL_W = labelW(), drawnFor = widthOfMount();
  const px = Math.max(drawnFor - LABEL_W - BAR, 120) / days;
  watchWidth(drawnFor);

  // no page head (0.7.119): the calendar options go in the planner's top bar, which stays in place when
  // the view changes (0.7.120); the explanation is behind its ⓘ
  const seg = el('div', 'seg');
  spans().forEach(([v, label]) => {
    const b = el('button', 'seg-btn', label);
    b.setAttribute('aria-pressed', String(String(span()) === v));
    b.onclick = () => { pref.set(SPAN_KEY, v); S.offset = 0; load(); };
    seg.append(b);
  });
  const back = el('button', 'btn btn-sm', '‹'); back.title = 'Earlier';
  const fwd = el('button', 'btn btn-sm', '›'); fwd.title = 'Later';
  const now = el('button', 'btn btn-sm', 'Today');
  const stepDays = Math.round(span() / 2);
  back.onclick = () => { S.offset -= stepDays; load(); };
  fwd.onclick = () => { S.offset += stepDays; load(); };
  now.onclick = () => { S.offset = 0; load(); };
  const controls = [now, back, fwd, el('b', 'tl-range', `${nice(S.data.from)} – ${nice(S.data.to)}`), el('div', 'spacer'), seg];
  if (S.shell) { S.shell.left.replaceChildren(...controls); S.shell.setHelp('One row per position. Drag a crop from the list onto a row to plan it; drag a bar to move it, its right edge ' +
    'to change the harvest. Click a bar for the batch, an empty day to plan one there; Shift-click to select several. ' +
    'Each zone has its kg per week (forecast green, harvested orange) and its number of positions (whole or half rows). ' +
    'Steady harvest… picks zones to plan together: every position is replanted on a fixed weekly rhythm for an even harvest, ' +
    'and changing a steady zone\'s positions plans its group again at once (with Undo). A unit may keep several steady groups: ' +
    '＋ Steady group… starts another, each with its own colour, crops, rhythm and Undo. Nothing is planted until it is validated.'); }
  else { const bar = el('div', 'tl-nav'); bar.append(...controls); S.mount.append(bar); }

  // proposals and a selection: the decisions in one place
  const proposed = (S.data.batches || []).filter(b => b.status === 'proposed');
  const act = el('div', 'tl-actions');
  if (may) {
    // the whole farm is no longer planned in one go (0.7.137): Plan this bay on each zone
    const suc = tagCmd(el('button', 'btn btn-sm', 'Succession…'), 'plan_succession');
    suc.title = 'The same crop planted again and again — every week, say — for a steady harvest';
    suc.onclick = () => succession();
    const planMenu = [suc];
    if (!S.steadyMode) {
      const st = tagCmd(el('button', 'btn btn-sm tl-steady-btn', steadyGroups().length ? '＋ Steady group…' : 'Steady harvest…'), 'steady_apply');
      st.title = 'Pick zones to plan together for an even harvest every week — different crops may be mixed. ' +
        'Each group has its own rhythm; the zones of an existing group are changed from its own bar.';
      st.onclick = () => startSteady(null);
      planMenu.push(st);
    }
    const lb = el('button', 'btn btn-sm', 'Labels…');
    lb.title = 'Print the labels of the batches transplanted in a week, or of the bars selected';
    lb.onclick = () => openLabels();
    planMenu.push(lb);
    const cv = el('button', 'btn btn-sm btn-ghost tl-clear', 'Cancel validated…');
    cv.title = 'Cancel the validated batches of this unit or of a steady group — and plan the steady groups again';
    cv.onclick = () => openCancelValidated();
    planMenu.push(cv);
    // one "Plan…" menu for the four planning buttons (B4, 18 Dec 2026): the same buttons, the same handlers
    const pm = el('details', 'tl-plan-menu');
    pm.append(el('summary', 'btn btn-sm', 'Plan…'));
    const panel = el('div', 'tl-plan-panel');
    planMenu.forEach(b => { b.classList.add('tl-plan-item'); panel.append(b); });
    panel.addEventListener('click', () => { pm.open = false; });
    pm.append(panel);
    act.append(pm);
    if (proposed.length) {
      const rev = proposed.reduce((a, b) => a + Number(b.revenue || 0), 0);
      act.append(el('span', 'pill', `${proposed.length} proposed · ${money(rev, cur)}`));
      // the proposals of the dates on screen only: a longer span shows the ones further ahead (0.7.162)
      const ok = el('button', 'btn btn-sm btn-accent', `Validate ${S.selected.size ? 'selected ' + S.selected.size : proposed.length + ' on screen'}`);
      ok.title = 'Validates the proposals in the dates on screen. Choose a longer span (6 months, Year) to include the ones further ahead.';
      ok.onclick = () => validate(ok, S.selected.size ? [...S.selected] : proposed.map(b => b.id));
      const no = tagCmd(el('button', 'btn btn-sm', S.selected.size ? `Remove selected ${S.selected.size}` : `Remove ${proposed.length} on screen`), 'cancel_crop_plan');
      no.onclick = () => discard(S.selected.size ? [...S.selected] : proposed.map(b => b.id));
      act.append(ok, no);
    } else if (S.selected.size) {
      const no = tagCmd(el('button', 'btn btn-sm', `Remove selected ${S.selected.size}`), 'cancel_crop_plan');
      no.onclick = () => discard([...S.selected]);
      act.append(no);
    }
    if (S.selected.size) {
      const clear = el('button', 'btn btn-sm btn-ghost', 'Clear selection');
      clear.onclick = () => { S.selected.clear(); paint(); };
      act.append(clear);
    }
  }
  S.mount.append(act);
  if (may && S.steadyMode) S.mount.append(steadyBar());

  // the crop palette
  if (may) S.mount.append(palette());

  // the board (0.7.118): a window that scrolls down, its head — dates, kg per week of the whole farm, plants per
  // week — pinned while the zones scroll under it, each zone opened by its own kg line
  const W = weeksOf(from, days);
  const board = el('div', 'tl-board');
  const inner = el('div', 'tl-inner');
  const innerW = LABEL_W + days * px;
  inner.style.width = innerW + 'px';
  inner.style.setProperty('--px', px + 'px');
  board.style.setProperty('--tl-label', LABEL_W + 'px');
  const pinned = el('div', 'tl-sticky');
  pinned.append(scale(from, days, px, today), kgRow('All zones', W, null, from, px, true), plantsRow('All zones · plants', W, null, from, px, true));
  inner.append(pinned);
  // each steady group first, its zones under its own lines, in its own colour; then the others
  const systems = S.data.systems || [];
  const grouped = new Set();
  steadyGroups().forEach(g => {
    const zs = systems.filter(s => s.steady_group_id === g.id);
    if (!zs.length) return;
    zs.forEach(z => grouped.add(z.id));
    inner.append(...steadyHead(g, zs, W, from, px));
    zs.forEach(sys => zoneBlock(inner, sys, W, from, to, px, today, cur, g));
  });
  const otherZones = systems.filter(s => !grouped.has(s.id));
  if (grouped.size && otherZones.length) { const sep = el('div', 'tl-zone tl-others'); sep.append(el('div', 'tl-label', 'Other zones')); inner.append(sep); }
  otherZones.forEach(sys => zoneBlock(inner, sys, W, from, to, px, today, cur, null));
  board.append(inner);
  S.mount.append(board);
  const want = focusCode ? systems.find(s => String(s.code || '').toLowerCase() === focusCode) : null;
  focusCode = '';
  requestAnimationFrame(() => {
    if (keep) board.scrollTop = keep.y;
    // the linked zone: its block to the top of the board, under the pinned dates, and a short outline
    const zh = want && inner.querySelector(`.tl-zone[data-sys="${want.id}"]`);
    if (zh) {
      board.scrollTop = Math.max(0, board.scrollTop + zh.getBoundingClientRect().top - board.getBoundingClientRect().top - pinned.offsetHeight);
      zh.style.outline = '2px solid var(--accent, #1bbfa8)';
      setTimeout(() => { zh.style.outline = ''; }, 2500);
    }
  });

  S.mount.append(legend());
}
