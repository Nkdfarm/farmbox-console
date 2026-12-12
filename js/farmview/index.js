// Dashboard › Farm view (owner's sketch, 8 Dec 2026): the farm on one big board for a wall screen, and the way into
// the other pages. Top to bottom: the today strip, the plan of the farm to scale (2D, or the model in 3D), the climate
// strip and the camera strip. The strips are cut into the plan's own columns, so each block sits under its part of the
// house (weather under FB Tech 1, the NFT and E&B zone under Bays 1–4, …). Scrolls both ways; zoom, 2D/3D, layers and
// full screen in the top right corner. Plan: docs/plan-farm-view-2026-12-08.md.
//
// The blocks share one object, `fv` (below): the farm unit, its site file, the scale, the columns, FarmNet read once a
// minute (fv.onFn), a minute tick (fv.onTick) and fv.go(address). Each block is a module with draw(slot, fv).
import { el, pref, farmLocal, emptyState, icon } from '../ui.js';
import { SITES } from '../site/fb1.js';
import { fnRead, fnLive } from './data.js';
import { replay, takeFellBack } from '../farmnet/shell.js';
import { drawKpis } from './kpis.js';
import { drawPlan } from './plan2d.js';
import { drawClimate } from './climate.js';
import { drawCamStrip } from './camstrip.js';
import { decideStrip } from '../dashboard.js';

const K = 25;                                   // board pixels a metre, at zoom 100 %
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2];
const LAYERS = [['crops', 'Crops'], ['scouting', 'Scouting'], ['sensors', 'Sensors & equipment'], ['cameras', 'Cameras'], ['spots', 'Spot grid']];
const ZOOM_KEY = 'fbc_fv_zoom', VIEW_KEY = 'fbc_fv_view', LAYER_KEY = 'fbc_fv_off';

// the unit drawn: the farm itself, or on a site the unit that has a site file (FarmLab + FarmBox1 → FarmBox1)
const unitOf = farm => farm?.site ? farm.units.find(u => SITES[u.code]) : SITES[farm?.code] ? farm : null;

// the listeners on window and document of the visit on screen: dropped when the next visit opens or the minute tick finds
// the page gone (a visit used to leave its own behind)
let visit = null;

// Dashboard › Overview since 9 Dec 2026 (owner): Farm view for a unit that has a site plan (FarmBox1); a unit without one
// keeps the Dashboard's overview until it has its own (FarmLab has a draft since 0.32.01, site/fl.js). On a site it is called once a unit (app.js
// PAGE_MOD, ?unit=…): the Dashboard is imported with this copy's own query, so each unit keeps its own copy, as before.
export async function renderOverview(view, farm) {
  if (unitOf(farm)) return renderFarmView(view, farm);
  const m = await import('../dashboard.js' + new URL(import.meta.url).search);
  return m.renderDashboard(view, farm);
}

export async function renderFarmView(view, farm) {
  visit?.abort();
  visit = new AbortController();
  const sig = { signal: visit.signal }, ending = visit;
  const unit = unitOf(farm);
  // a new address draws a new page: once it has, this one is gone and its visit ends (not a minute later at the tick)
  window.addEventListener('hashchange', () => setTimeout(() => { if (!view.isConnected) ending.abort(); }, 0), sig);
  if (!unit) {
    view.append(emptyState('Farm view is drawn for FarmBox1 and FarmLab so far: this FarmBox has no plan of its own yet.'));
    return;
  }
  const site = SITES[unit.code], f = site.frame;
  const X = s => (s - f.s0) * K, Y = d => (f.d1 - d) * K, M = m => m * K;
  const width = Math.round(M(f.s1 - f.s0)), planHeight = Math.round(M(f.d1 - f.d0));
  const placed = list => list.map(c => ({ ...c, x: X(c.s0), w: M(c.s1 - c.s0) }));
  const cols = placed(site.cols);

  // ── the page: a bar in the top right, then the scroller with the board in it
  view.classList.add('fv-view');
  const bar = el('div', 'fv-bar');
  const scroller = el('div', 'fv-scroll');
  const board = el('div', 'fv-board');
  board.style.width = width + 'px';
  board.style.setProperty('--fv-k', String(K));
  const slots = { kpis: el('section', 'fv-block fv-kpis'), plan: el('section', 'fv-block fv-plan'), climate: el('section', 'fv-block fv-climate'), cams: el('section', 'fv-block fv-cams') };
  slots.plan.style.height = planHeight + 'px';
  // KPI, climate and irrigation, the plan, the cameras: one above the other on the same ten modules (owner, 9 Dec 2026).
  // A site without FarmNet (FarmLab's draft, 10 Dec 2026) has no climate strip and reads nothing from FarmNet.
  const hasFn = site.farmnet !== false;
  if (hasFn) board.append(slots.kpis, slots.climate, slots.plan, slots.cams);
  else board.append(slots.kpis, slots.plan, slots.cams);
  scroller.append(board);
  view.append(bar, scroller);

  // ── the shared object
  const fnSubs = new Set(), tickSubs = new Set();
  let fnState = null;
  const fv = {
    farm: unit, site, K, X, Y, M, width, planHeight, cols,
    live: () => view.isConnected,
    go: address => { location.hash = address; },
    // FarmNet, read for the page once a minute: cb(state) now if read already, and at every read (data.js)
    onFn(cb) { fnSubs.add(cb); if (fnState) cb(fnState); return () => fnSubs.delete(cb); },
    // once a minute, for what a block reads itself (n counts the minutes since the page opened)
    onTick(cb) { tickSubs.add(cb); return () => tickSubs.delete(cb); },
    // the columns of a strip: one cell per column of a set of the site (site.sets: modules, climate, cams; else the
    // zones' columns), lined up with the plan → { tech1: cell, tech2: cell, … }. The gaps between columns stay empty.
    columns(slot, set) {
      const tracks = [], cells = {};
      let at = 0;
      (set && site.sets?.[set] ? placed(site.sets[set]) : cols).forEach(c => {
        if (c.x - at > 0.5) tracks.push(`${(c.x - at).toFixed(1)}px`);
        tracks.push(`${c.w.toFixed(1)}px`);
        const cell = el('div', 'fv-col');
        cell.dataset.col = c.key;
        cell.style.gridColumn = String(tracks.length);
        cells[c.key] = cell;
        slot.append(cell);
        at = c.x + c.w;
      });
      slot.classList.add('fv-cols');
      slot.style.gridTemplateColumns = tracks.join(' ');
      return cells;
    },
  };

  // ── zoom: the board's own CSS zoom, so the scroller's size follows; Fit is the width of the screen
  const zoomLabel = el('button', 'btn btn-sm btn-ghost fv-zoom-label');
  const zoomOf = () => { const z = pref.get(ZOOM_KEY); return z && z !== 'fit' ? Math.min(2, Math.max(0.2, Number(z) || 1)) : 'fit'; };
  const fitZoom = () => Math.max(0.2, Math.min(2, (scroller.clientWidth - 8) / width));
  const applyZoom = (keepCentre = true) => {
    const want = zoomOf(), z = want === 'fit' ? fitZoom() : want;
    const old = Number(board.style.zoom) || 1;
    const cx = (scroller.scrollLeft + scroller.clientWidth / 2) / old, cy = (scroller.scrollTop + scroller.clientHeight / 2) / old;
    board.style.zoom = String(z);
    zoomLabel.textContent = (want === 'fit' ? 'Fit · ' : '') + Math.round(z * 100) + ' %';
    if (keepCentre) { scroller.scrollLeft = cx * z - scroller.clientWidth / 2; scroller.scrollTop = cy * z - scroller.clientHeight / 2; }
  };
  const step = dir => {
    const z = Number(board.style.zoom) || 1;
    const next = dir > 0 ? ZOOMS.find(x => x > z + 0.01) ?? ZOOMS.at(-1) : [...ZOOMS].reverse().find(x => x < z - 0.01) ?? ZOOMS[0];
    pref.set(ZOOM_KEY, String(next)); applyZoom();
  };
  zoomLabel.title = 'Back to the width of the screen'; zoomLabel.type = 'button';
  zoomLabel.onclick = () => { pref.set(ZOOM_KEY, zoomOf() === 'fit' ? '1' : 'fit'); applyZoom(); };
  const zBtn = (txt, title, fn) => { const b = el('button', 'btn btn-sm btn-ghost', txt); b.type = 'button'; b.title = title; b.onclick = fn; return b; };
  // Ctrl + wheel zooms the board (the browser's own zoom would zoom the whole console)
  scroller.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); step(e.deltaY < 0 ? 1 : -1); }, { passive: false });
  // drag the board to move round it (not on something that opens a page)
  let drag = null;
  scroller.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.target.closest('a, button, input, select, [data-go], .fv-3d')) return;
    drag = { x: e.clientX, y: e.clientY, l: scroller.scrollLeft, t: scroller.scrollTop, moved: false };
  });
  window.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true; scroller.classList.add('is-dragging');
    scroller.scrollLeft = drag.l - dx; scroller.scrollTop = drag.t - dy;
  }, sig);
  window.addEventListener('pointerup', () => { drag = null; scroller.classList.remove('is-dragging'); }, sig);
  const ro = new ResizeObserver(() => { if (zoomOf() === 'fit') applyZoom(false); fitHeight(); });
  ro.observe(scroller);
  visit.signal.addEventListener('abort', () => { ro.disconnect(); clearInterval(timer); planCtl?.dispose?.(); });

  // the scroller fills the window under the console's top bars (the whole screen in full screen)
  const fitHeight = () => {
    if (document.fullscreenElement === view) { scroller.style.height = ''; return; }
    const top = scroller.getBoundingClientRect().top + window.scrollY;
    scroller.style.height = `calc(100dvh - ${Math.round(top) + 12}px)`;
  };

  // ── 2D / 3D
  const seg = el('div', 'seg fv-seg');
  const viewOf = () => site.model3d !== false && pref.get(VIEW_KEY) === '3d' ? '3d' : '2d';
  let planCtl = null;
  const showPlan = async () => {
    planCtl?.dispose?.();
    slots.plan.textContent = '';
    seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === viewOf())));
    if (viewOf() === '3d') {
      const { drawPlan3d } = await import('./plan3d.js');      // three.js only when asked for
      if (!view.isConnected || viewOf() !== '3d') return;
      planCtl = await drawPlan3d(slots.plan, fv);
    } else planCtl = drawPlan(slots.plan, fv);
  };
  [['2d', '2D'], ['3d', '3D']].forEach(([v, label]) => {
    const b = el('button', 'btn btn-sm', label); b.type = 'button'; b.dataset.v = v;
    b.onclick = () => { if (viewOf() === v) return; pref.set(VIEW_KEY, v); showPlan(); };
    seg.append(b);
  });

  // ── layers: switched off ones are kept on this computer; the plan marks its pieces data-layer="…"
  const off = new Set(JSON.parse(pref.get(LAYER_KEY) || '[]'));
  const paintLayers = () => LAYERS.forEach(([k]) => board.classList.toggle('fv-off-' + k, off.has(k)));
  const layerBtn = el('button', 'btn btn-sm btn-ghost', 'Layers'); layerBtn.type = 'button';
  const layerMenu = el('div', 'fv-layers'); layerMenu.hidden = true;
  LAYERS.forEach(([k, label]) => {
    const l = el('label', 'fv-layer'), c = el('input'); c.type = 'checkbox'; c.checked = !off.has(k);
    c.onchange = () => { c.checked ? off.delete(k) : off.add(k); pref.set(LAYER_KEY, JSON.stringify([...off])); paintLayers(); };
    l.append(c, document.createTextNode(' ' + label)); layerMenu.append(l);
  });
  layerBtn.onclick = e => { e.stopPropagation(); layerMenu.hidden = !layerMenu.hidden; };
  document.addEventListener('click', e => { if (!layerMenu.contains(e.target)) layerMenu.hidden = true; }, sig);
  paintLayers();

  // ── full screen: the page alone, without the rail and the bars (a wall screen)
  const fsBtn = zBtn('⤢', 'Full screen (a wall screen: the page alone)', () => document.fullscreenElement ? document.exitFullscreen() : view.requestFullscreen?.().catch(() => {}));
  document.addEventListener('fullscreenchange', () => { if (!view.isConnected) return; view.classList.toggle('is-wall', document.fullscreenElement === view); fitHeight(); if (zoomOf() === 'fit') applyZoom(false); }, sig);

  const readAt = el('span', 'hint fv-read-at', '');
  const layerWrap = el('div', 'fv-layer-wrap'); layerWrap.append(layerBtn, layerMenu);
  // the Dashboard's "To decide" strip, on the left of the bar (owner, 9 Dec 2026: the Overview became Farm view)
  const decide = decideStrip(unit);
  decide.classList.add('fv-decide');
  if (site.model3d === false) seg.hidden = true;            // FarmLab: no 3D model of its own yet
  if (site.draft) readAt.textContent = 'Draft plan: places to be checked';
  // Update, as on the FarmNet pages: reads FarmNet now instead of waiting for the minute (owner, 12 Dec 2026)
  const readWrap = el('span', 'fv-read');
  const refresh = el('button', 'btn btn-sm btn-ghost btn-icon fv-refresh'); refresh.type = 'button';
  refresh.append(icon('refresh')); refresh.setAttribute('aria-label', 'Update from FarmNet'); refresh.title = 'Update from FarmNet now · the live numbers are read again every 20 s, everything every minute';
  refresh.onclick = () => readFn(true);
  const stale = el('span', 'fv-stale'); stale.hidden = true; stale.setAttribute('role', 'status');
  readWrap.append(readAt);
  if (hasFn) readWrap.append(refresh, stale);
  bar.append(decide, readWrap, seg, layerWrap, zBtn('−', 'Zoom out (Ctrl + wheel)', () => step(-1)), zoomLabel, zBtn('+', 'Zoom in (Ctrl + wheel)', () => step(1)), fsBtn);

  // ── the blocks
  const safe = (name, fn) => { try { return fn(); } catch (err) { console.warn('Farm view ' + name, err); return null; } };
  safe('kpis', () => drawKpis(slots.kpis, fv));
  showPlan().catch(err => { slots.plan.replaceChildren(el('div', 'note bad', 'Plan: ' + err.message)); });
  if (hasFn) safe('climate', () => drawClimate(slots.climate, fv));
  safe('cameras', () => drawCamStrip(slots.cams, fv));
  requestAnimationFrame(() => { fitHeight(); applyZoom(false); });

  // ── FarmNet: the whole read once a minute, the live numbers alone every 20 s between; and the minute tick. All stop when
  // the page is left. Cache mode (owner, 12 Dec 2026): the board is drawn at once from the answers kept on this computer
  // (the FarmNet pages' own copies), then from FarmNet; `state.at` is the age of the numbers on screen, and past 30 s a small
  // alert beside the time says how old they are (a kept copy, FarmNet not answering, a window that was hidden).
  // Two ages (review 12 Dec 2026): `at`, of the live numbers, and `partAt`, of what only the whole read brings (tanks,
  // programs, recipes, alarms) — a live read that succeeds must not hide that those are still a kept copy. The live numbers
  // alert past 30 s; the rest, read once a minute, past a minute and a half.
  const AGE_MAX = 30000, PART_MAX = 90000;
  let n = 0, reading = false, whole = false, wantWhole = false;
  const ageText = ms => { const s = Math.round(ms / 1000); return s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : s < 129600 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86400)} d`; };
  const clock = d => farmLocal(d.toISOString()).slice(0, 19).replace('T', ' ');
  const showAge = () => {
    if (!fnState) { stale.hidden = true; return; }
    const age = Date.now() - fnState.at.getTime(), part = Date.now() - (fnState.partAt || fnState.at).getTime();
    // a whole read under way explains numbers up to a minute old (it can take ten seconds): no blink for that
    const live = age > AGE_MAX && !(whole && age < 60000), rest = !live && part > PART_MAX;
    stale.hidden = !(live || rest);
    if (live) {
      stale.textContent = `${fnState.kept ? 'kept copy' : 'not updated'} · ${ageText(age)} old`;
      stale.title = `What is on screen was read from FarmNet at ${clock(fnState.at)}. ${fnState.kept ? 'It is the copy kept on this computer; FarmNet is being asked.' : 'FarmNet has given nothing newer since.'}`;
    } else if (rest) {
      stale.textContent = `tanks, programs, alarms · ${ageText(part)} old`;
      stale.title = `The live numbers are fresh. Tanks, mixers, programs, recipes and alarms are those FarmNet gave at ${clock(fnState.partAt)}${fnState.partKept ? ', from the copy kept on this computer' : ''}: it has not answered for them since.`;
    }
  };
  const paintState = s => {
    fnState = s;
    readAt.textContent = 'FarmNet ' + farmLocal(s.at.toISOString()).slice(11, 19);
    showAge();
    fnSubs.forEach(cb => safe('FarmNet', () => cb(s)));
  };
  const readFn = async byHand => {
    if (reading) { if (!whole) wantWhole = true; return; }   // a live read is under way: the whole one follows it, not a minute later
    reading = true; whole = true;
    refresh.disabled = true; refresh.classList.add('is-busy');
    if (byHand) readAt.textContent = 'FarmNet: reading…';
    try {
      takeFellBack();
      const s = await fnRead(unit);
      const fb = takeFellBack();                 // FarmNet did not answer: the read fell back on kept answers, this old
      if (!view.isConnected) return;
      // which answers fell back is not known: both ages take the oldest, and the next live read says if the numbers are fresh
      if (fb) { s.at = new Date(fb); s.kept = true; }
      s.partAt = s.at; s.partKept = !!fb;
      paintState(s);
    } catch (err) { readAt.textContent = 'FarmNet: ' + err.message; }
    finally { reading = false; whole = false; refresh.disabled = false; refresh.classList.remove('is-busy'); }
  };
  const liveFn = async () => {
    if (reading || !fnState?.plan) return;
    reading = true;
    try {
      takeFellBack();
      const s = await fnLive(unit, fnState);
      const fb = takeFellBack();
      if (s && !fb && view.isConnected) paintState(s);   // a kept copy is nothing newer: the board stays, its age shows
    } catch { /* the next read says */ }
    finally { reading = false; if (wantWhole) { wantWhole = false; if (view.isConnected) readFn(); } }
  };
  if (hasFn) (async () => {
    reading = true;                              // nothing else reads while the kept answers are replayed
    let r = null;
    try { r = await replay(() => fnRead(unit)); } finally { reading = false; }
    if (r?.v?.plan && r.at && view.isConnected && !fnState) { r.v.at = r.v.partAt = new Date(r.at); r.v.kept = r.v.partKept = true; paintState(r.v); }
    wantWhole = false; readFn();
  })();
  let k = 0;
  const fast = setInterval(() => {
    if (!view.isConnected) { clearInterval(fast); return; }
    showAge();
    if (document.hidden || !hasFn) return;
    k++;
    if (k % 4 === 0 && k % 12 !== 0) liveFn();   // at 20 s and 40 s; the minute's whole read is the timer below
  }, 5000);
  // back on a window that was hidden: read at once instead of waiting for the next turn
  document.addEventListener('visibilitychange', () => { if (!document.hidden && hasFn && view.isConnected && fnState && Date.now() - fnState.at.getTime() > AGE_MAX) readFn(); }, sig);
  const timer = setInterval(() => {
    if (!view.isConnected) { clearInterval(timer); planCtl?.dispose?.(); ending.abort(); return; }
    if (document.hidden) return;
    n++;
    if (hasFn) readFn();
    tickSubs.forEach(cb => safe('tick', () => cb(n)));
  }, 60000);
}
