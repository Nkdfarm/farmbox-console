// Dashboard › Farm view (owner's sketch, 8 Dec 2026): the farm on one big board for a wall screen, and the way into
// the other pages. The strip of ten KPI tiles on top was removed on 23 Dec 2026 (owner). Then: the plan of the farm to scale (2D, or the model in 3D), the climate
// strip and the camera strip. The strips are cut into the plan's own columns, so each block sits under its part of the
// house (weather under FB Tech 1, the NFT and E&B zone under Bays 1–4, …). Scrolls both ways; zoom, 2D/3D, layers and
// full screen in the top right corner. Plan: docs/plan-farm-view-2026-12-08.md.
// Three sizes (13 Dec 2026, docs/plan-responsive-kiosk-2026-12-13.md, screen.js). Tablet (14 Dec 2026, mostly upright):
// three pages picked by three dots — Climate (weather, zones, irrigation), Plan, Cams. Desktop and wall: the stacked
// board. Fit: Page (all of it on the screen) or Width, on every size. Touch: pinch to zoom, one or two fingers to move.
// Kiosk (the entrance screen, hung upright): the page alone over the whole screen at Fit page, no edit controls, back
// to it after two minutes untouched (screen.js brings it back to Overview).
//
// The blocks share one object, `fv` (below): the farm unit, its site file, the scale, the columns, FarmNet read once a
// minute (fv.onFn), a minute tick (fv.onTick) and fv.go(address). Each block is a module with draw(slot, fv).
import { el, pref, farmLocal, emptyState, icon } from '../ui.js';
import { SITES } from '../site/fb1.js';
import { fnRead, fnLive } from './data.js';
import { replay, takeFellBack, wasSilent, farmnetSlow, fnBadge, farmnetVia } from '../farmnet/shell.js';
import { drawPlan } from './plan2d.js';
import { drawBlocks } from './blocks.js';
import { drawClimate } from './climate.js';
import { drawCamStrip } from './camstrip.js';
import { outageStrip } from './outage.js';
import { decideStrip } from '../dashboard.js';
import { weatherTile } from '../weather.js';
import { FLOOR_KEY } from '../robotmap/clean.js';
import { isTablet, onSize, kioskOn, wallZoom } from '../screen.js';
import { openPinPad, kioskActing } from '../kiosk.js';

const K = 25;                                   // board pixels a metre, at zoom 100 %
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2];
const LAYERS = [['crops', 'Crops'], ['scouting', 'Scouting'], ['sensors', 'Sensors & equipment'], ['cameras', 'Cameras'], ['spots', 'Spot grid'], ['robot', 'Robot map']];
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
  // a page left while this module was still on its way (the unit changed at once): it is gone, and must not end the visit on screen, whose map and
  // live numbers went with it (29 Dec 2026)
  if (!view.isConnected) return;
  visit?.abort();
  visit = new AbortController();
  const sig = { signal: visit.signal }, ending = visit;
  const unit = unitOf(farm);
  // a new address draws a new page: once it has, this one is gone and its visit ends (not a minute later at the tick)
  window.addEventListener('hashchange', () => setTimeout(() => { if (!view.isConnected) ending.abort(); }, 0), sig);
  if (!unit) {
    view.append(emptyState('Farm view is drawn for FarmBox1 and FarmLab so far: this unit has no plan of its own yet.'));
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
  const slots = { weather: el('section', 'fv-block fv-weather'), plan: el('section', 'fv-block fv-plan'), climate: el('section', 'fv-block fv-climate'), cams: el('section', 'fv-block fv-cams') };
  slots.plan.style.height = planHeight + 'px';
  // Climate and irrigation, the plan, the cameras: one above the other on the same ten modules (owner, 9 Dec 2026).
  // A site without FarmNet (FarmLab's draft, 10 Dec 2026) has no climate strip and reads nothing from FarmNet: the weather tile stands alone on top.
  const hasFn = site.farmnet !== false;
  // tablet (owner, 14 Dec 2026, mostly held upright): three pages, one at a time, picked by three dots at the bottom —
  // Climate (the "To decide" strip, weather, zones, irrigation), Plan (the board with the plan alone, where
  // crop management will go), Cams. arrange(), below, moves the blocks; they are never drawn twice.
  const PAGE_KEY = 'fbc_fv_page';
  const PAGES = [['climate', hasFn ? 'Climate' : 'Today'], ['plan', 'Plan'], ['cams', 'Cams']];
  const pageBox = Object.fromEntries(PAGES.map(([k]) => [k, el('section', 'fv-page fv-page-' + k)]));
  const dots = el('nav', 'fv-dots'); dots.setAttribute('aria-label', 'Farm view pages');
  let page = pageBox[pref.get(PAGE_KEY)] ? pref.get(PAGE_KEY) : 'plan';
  const showPage = k => {
    page = k; pref.set(PAGE_KEY, k); view.dataset.page = k;
    PAGES.forEach(([p]) => { pageBox[p].hidden = p !== k; });
    dots.querySelectorAll('button').forEach(b => b.setAttribute('aria-current', String(b.dataset.p === k)));
    if (k !== 'plan') view.scrollIntoView?.({ block: 'start' });
    requestAnimationFrame(() => { if (view.isConnected && page === 'plan') { fitHeight(); applyZoom(false); } });
  };
  PAGES.forEach(([k, label]) => {
    const b = el('button', 'fv-dot'); b.type = 'button'; b.dataset.p = k;
    b.append(el('i'), el('span', null, label)); b.onclick = () => showPage(k);
    dots.append(b);
  });
  // a sideways swipe turns the page on Climate and Cams; on Plan a finger moves the plan, only the dots turn it
  const swipe = node => {
    let s0 = null;
    node.addEventListener('pointerdown', e => { s0 = e.pointerType === 'mouse' ? null : { x: e.clientX, y: e.clientY }; });
    node.addEventListener('pointercancel', () => { s0 = null; });
    node.addEventListener('pointerup', e => {
      if (!s0) return;
      const dx = e.clientX - s0.x, dy = e.clientY - s0.y; s0 = null;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      const i = PAGES.findIndex(([k]) => k === page) + (dx < 0 ? 1 : -1);
      if (PAGES[i]) showPage(PAGES[i][0]);
    });
  };
  swipe(pageBox.climate); swipe(pageBox.cams);
  scroller.append(board);
  // sensors or gateways FarmNet has lost (outage.js, owner 26 Dec 2026): said in the box "FarmNet alarms" of the Map (side.js, 29 Dec 2026); above the page where that box is not: 2D, 3D, a tablet's Climate and Cams
  const outage = outageStrip(() => { view.style.setProperty('--fv-out', (outage.box.offsetHeight ? outage.box.offsetHeight + 6 : 0) + 'px'); fitHeight(); if (fitting()) applyZoom(false); });
  view.append(bar, outage.box, scroller);
  if (kioskOn()) view.classList.add('is-kiosk');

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

  // ── the sizes: on a tablet the three pages, elsewhere the stacked board (arrange() runs once the bar is built)
  let tablet = null, planCtl = null;
  const mapPage = el('div', 'fv-map-page');
  const arrange = () => {
    const t = isTablet();
    if (t === tablet) return;
    tablet = t;
    view.classList.toggle('is-tablet', t);
    if (t) {
      pageBox.climate.replaceChildren(decide, hasFn ? slots.climate : slots.weather);
      pageBox.plan.replaceChildren(mapPage, scroller);
      board.replaceChildren(slots.plan);
      pageBox.cams.replaceChildren(slots.cams);
      view.replaceChildren(bar, outage.box, pageBox.climate, pageBox.plan, pageBox.cams, dots);
      showPage(page);
    } else {
      bar.prepend(decide);
      board.replaceChildren(...[hasFn ? slots.climate : slots.weather, slots.plan, slots.cams]);
      view.replaceChildren(bar, outage.box, scroller);
    }
    if (planCtl && viewOf() === 'map') showPlan();      // the map is drawn for one or the other
  };

  // ── zoom: the board's own CSS zoom, so the scroller's size follows. Two fits (owner, 14 Dec 2026, every size): Page, the
  // whole board on the screen, width and height; Width, the width of the screen (the desktop's Fit until then). The fit
  // button turns from one to the other; −, +, Ctrl + wheel and a pinch give a number. Unchosen: Width on the desktop as
  // before, Page on a tablet (the plan alone) and on the entrance screen. Kept on the computer ('fit' was Width).
  const zoomLabel = el('button', 'btn btn-sm btn-ghost fv-zoom-label');
  const FITS = { page: 'Page', width: 'Width' };
  const zoomOf = () => {
    const z = pref.get(ZOOM_KEY);
    if (z === 'page') return 'page';
    if (z === 'fit' || z === 'width') return 'width';
    if (z && Number(z)) return Math.min(2, Math.max(0.1, Number(z)));
    return tablet || view.classList.contains('is-kiosk') ? 'page' : 'width';
  };
  // the board's own height at zoom 1: measured on screen, where its zoom and the wall zoom are both in
  const boardH = () => tablet ? planHeight + 32 : board.getBoundingClientRect().height / ((Number(board.style.zoom) || 1) * wallZoom());
  const fitZoom = mode => {
    const w = (scroller.clientWidth - 8) / width;
    const h = mode === 'page' ? (scroller.clientHeight - 8) / Math.max(1, boardH()) : Infinity;
    return Math.max(0.1, Math.min(2, w, h));
  };
  const applyZoom = (keepCentre = true) => {
    if (!scroller.clientWidth) return;   // the Plan page hidden (tablet): nothing to fit to
    const want = zoomOf(), z = typeof want === 'string' ? fitZoom(want) : want;
    const old = Number(board.style.zoom) || 1;
    zoomLabel.textContent = (typeof want === 'string' ? FITS[want] + ' · ' : '') + Math.round(z * 100) + ' %';
    if (Math.abs(z - old) < 0.002 && board.style.zoom) return;   // the board's own size changes call this too: no loop
    const cx = (scroller.scrollLeft + scroller.clientWidth / 2) / old, cy = (scroller.scrollTop + scroller.clientHeight / 2) / old;
    board.style.zoom = String(z);
    if (keepCentre) { scroller.scrollLeft = cx * z - scroller.clientWidth / 2; scroller.scrollTop = cy * z - scroller.clientHeight / 2; }
  };
  const step = dir => {
    const z = Number(board.style.zoom) || 1;
    const next = dir > 0 ? ZOOMS.find(x => x > z + 0.01) ?? ZOOMS.at(-1) : [...ZOOMS].reverse().find(x => x < z - 0.01) ?? ZOOMS[0];
    pref.set(ZOOM_KEY, String(next)); applyZoom();
  };
  zoomLabel.title = 'Fit: Page (all of it on the screen) or Width — a click turns from one to the other'; zoomLabel.type = 'button';
  zoomLabel.onclick = () => { pref.set(ZOOM_KEY, zoomOf() === 'page' ? 'width' : 'page'); applyZoom(false); if (zoomOf() === 'page') scroller.scrollTo(0, 0); };
  const zBtn = (txt, title, fn) => { const b = el('button', 'btn btn-sm btn-ghost', txt); b.type = 'button'; b.title = title; b.onclick = fn; return b; };
  // Ctrl + wheel zooms the board (the browser's own zoom would zoom the whole console)
  scroller.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); step(e.deltaY < 0 ? 1 : -1); }, { passive: false });
  // drag the board to move round it, with the mouse or one finger; two fingers pinch to zoom and move (13 Dec 2026).
  // A drag that started on something that opens a page does not open it (the click after a move is swallowed).
  const pts = new Map();
  let drag = null, pinch = null, swallow = false;
  const zoomNow = () => Number(board.style.zoom) || 1;
  const pinchStart = () => {
    const [a, b] = [...pts.values()], r = scroller.getBoundingClientRect(), wz = wallZoom(), z = zoomNow();
    const mx = ((a.x + b.x) / 2 - r.left / 1) / wz, my = ((a.y + b.y) / 2 - r.top / 1) / wz;
    pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: z, cx: (scroller.scrollLeft + mx) / z, cy: (scroller.scrollTop + my) / z };
    drag = null;
  };
  scroller.addEventListener('pointerdown', e => {
    if (e.target.closest('input, select, textarea, .fv-3d')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) pinchStart();
    else if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, l: scroller.scrollLeft, t: scroller.scrollTop, moved: false };
  });
  window.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const wz = wallZoom();
    if (pinch && pts.size >= 2) {
      const [a, b] = [...pts.values()], r = scroller.getBoundingClientRect();
      const z = Math.max(tablet ? 0.1 : 0.2, Math.min(2, pinch.z0 * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d0));
      const mx = ((a.x + b.x) / 2 - r.left) / wz, my = ((a.y + b.y) / 2 - r.top) / wz;
      board.style.zoom = String(z);
      zoomLabel.textContent = Math.round(z * 100) + ' %';
      scroller.scrollLeft = pinch.cx * z - mx; scroller.scrollTop = pinch.cy * z - my;
      swallow = true;
      return;
    }
    if (!drag) return;
    const dx = (e.clientX - drag.x) / wz, dy = (e.clientY - drag.y) / wz;
    if (!drag.moved && Math.hypot(dx, dy) < (e.pointerType === 'mouse' ? 4 : 8)) return;
    drag.moved = true; swallow = true; scroller.classList.add('is-dragging');
    scroller.scrollLeft = drag.l - dx; scroller.scrollTop = drag.t - dy;
  }, sig);
  const lift = e => {
    if (!pts.delete(e.pointerId)) return;
    if (pinch && pts.size < 2) {
      pref.set(ZOOM_KEY, String(+zoomNow().toFixed(3))); pinch = null;
      // the finger still down goes on moving the board from where it is
      const [p] = [...pts.values()];
      drag = p ? { x: p.x, y: p.y, l: scroller.scrollLeft, t: scroller.scrollTop, moved: true } : null;
    }
    if (!pts.size) { drag = null; scroller.classList.remove('is-dragging'); setTimeout(() => { swallow = false; }, 0); }
  };
  window.addEventListener('pointerup', lift, sig);
  window.addEventListener('pointercancel', lift, sig);
  scroller.addEventListener('click', e => { if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; } }, true);
  const fitting = () => typeof zoomOf() === 'string';
  const ro = new ResizeObserver(() => { arrange(); fitHeight(); if (fitting()) applyZoom(false); });
  const top = document.getElementById('head'); if (top) ro.observe(top);   // the assistant opened or folded above it (29 Dec 2026)
  ro.observe(scroller); ro.observe(board);   // the board grows when FarmNet's blocks fill: Page follows
  visit.signal.addEventListener('abort', () => { ro.disconnect(); clearInterval(timer); planCtl?.dispose?.(); });

  // the scroller fills the window under the console's top bars (the whole screen in full screen)
  const fitHeight = () => {
    if (!view.isConnected || (tablet && page !== 'plan')) return;
    if (document.fullscreenElement === view) { scroller.style.height = ''; return; }
    // measured in the console's own px: under the wall zoom the screen is measured zoomed (screen.js)
    const wz = wallZoom();
    const top = (scroller.getBoundingClientRect().top + window.scrollY) / wz;
    // under it: the bar along the bottom in portrait (--bbar) and, on a tablet, the page dots
    const bbar = view.classList.contains('is-kiosk') ? 0 : parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bbar')) || 0;
    const below = bbar + (tablet ? dots.offsetHeight + 6 : 0);
    scroller.style.height = `${Math.max(240, Math.round(innerHeight / wz - top - below - (view.classList.contains('is-kiosk') ? 6 : 12)))}px`;
  };

  // ── Map / 2D / 3D: the map of simple blocks first (blocks.js, owner 28 Dec 2026), for a site whose tables are named by row and pole
  const seg = el('div', 'seg fv-seg');
  const VIEWS = [...(site.blocks ? [['map', 'Map']] : []), ['2d', '2D'], ...(site.model3d !== false ? [['3d', '3D']] : [])];
  const viewOf = () => { const v = pref.get(VIEW_KEY); return VIEWS.some(([k]) => k === v) ? v : VIEWS[0][0]; };
  const showPlan = async () => {
    planCtl?.dispose?.();
    slots.plan.textContent = ''; mapPage.textContent = '';
    view.dataset.view = viewOf(); slots.plan.style.height = viewOf() === 'map' ? 'auto' : planHeight + 'px';
    seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === viewOf())));
    // on a tablet and a phone the map is a page of its own, at the screen's size, scrolled as any page
    if (viewOf() === 'map') planCtl = drawBlocks(tablet ? mapPage : slots.plan, fv, tablet);
    else if (viewOf() === '3d') {
      const { drawPlan3d } = await import('./plan3d.js');      // three.js only when asked for
      if (!view.isConnected || viewOf() !== '3d') return;
      planCtl = await drawPlan3d(slots.plan, fv);
    } else planCtl = drawPlan(slots.plan, fv);
    requestAnimationFrame(() => { if (view.isConnected) { fitHeight(); applyZoom(false); } });
  };
  VIEWS.forEach(([v, label]) => {
    const b = el('button', 'btn btn-sm', label); b.type = 'button'; b.dataset.v = v;
    b.onclick = () => { if (viewOf() === v) return; pref.set(VIEW_KEY, v); showPlan(); };
    seg.append(b);
  });

  // ── layers: switched off ones are kept on this computer; the plan marks its pieces data-layer="…"
  const off = new Set(JSON.parse(pref.get(LAYER_KEY) || '[]'));
  const paintLayers = () => LAYERS.forEach(([k]) => board.classList.toggle('fv-off-' + k, off.has(k)));
  const layerBtn = el('button', 'btn btn-sm btn-ghost', 'Layers'); layerBtn.type = 'button';
  const layerMenu = el('div', 'fv-layers'); layerMenu.hidden = true;
  LAYERS.filter(([k]) => k !== 'robot' || site.robotMaps).forEach(([k, label]) => {
    const l = el('label', 'fv-layer'), c = el('input'); c.type = 'checkbox'; c.checked = !off.has(k);
    c.onchange = () => { c.checked ? off.delete(k) : off.add(k); pref.set(LAYER_KEY, JSON.stringify([...off])); paintLayers(); window.dispatchEvent(new Event('fbc:fv-layers')); };
    l.append(c, document.createTextNode(' ' + label)); layerMenu.append(l);
  });
  if (site.robotMaps) {      // the robot's map shows what stands; the floor it saw only when asked for (robotmap/clean.js)
    const l = el('label', 'fv-layer'), c = el('input'); c.type = 'checkbox'; c.checked = pref.get(FLOOR_KEY) === '1';
    c.onchange = () => { pref.set(FLOOR_KEY, c.checked ? '1' : null); window.dispatchEvent(new Event('fbc:fv-layers')); };
    l.append(c, document.createTextNode(' Robot map: floor')); layerMenu.append(l);
  }
  layerBtn.onclick = e => { e.stopPropagation(); layerMenu.hidden = !layerMenu.hidden; };
  document.addEventListener('click', e => { if (!layerMenu.contains(e.target)) layerMenu.hidden = true; }, sig);
  paintLayers();

  // ── full screen: the page alone, without the rail and the bars (a wall screen)
  const fsBtn = zBtn('⤢', 'Full screen (a wall screen: the page alone)', () => document.fullscreenElement ? document.exitFullscreen() : view.requestFullscreen?.().catch(() => {}));
  document.addEventListener('fullscreenchange', () => { if (!view.isConnected) return; view.classList.toggle('is-wall', document.fullscreenElement === view); fitHeight(); if (fitting()) applyZoom(false); }, sig);

  const readAt = el('span', 'hint fv-read-at', '');
  const layerWrap = el('div', 'fv-layer-wrap'); layerWrap.append(layerBtn, layerMenu);
  // the Dashboard's "To decide" strip, on the left of the bar (owner, 9 Dec 2026: the Overview became Farm view)
  const decide = decideStrip(unit);
  decide.classList.add('fv-decide');
  if (VIEWS.length < 2) seg.hidden = true;            // FarmLab: no 3D model of its own yet
  // kiosk (the entrance screen): no edit controls — the "To decide" strip opens approvals — and no full-screen button,
  // the page is already the whole screen; the browser's own full screen at the first touch (it needs one)
  if (view.classList.contains('is-kiosk')) {
    decide.hidden = true;
    fsBtn.hidden = true;
    // "Enter data": a person's 4-digit PIN (kiosk.js, 0301–0302) lets them act with their own rights until Done or two
    // minutes untouched
    const enter = el('button', 'btn btn-sm btn-primary fv-enter', 'Enter data'); enter.type = 'button';
    enter.title = 'Type your PIN to enter data'; enter.dataset.slot = 'kiosk-enter';
    enter.hidden = !!kioskActing();
    enter.onclick = openPinPad;
    bar.append(enter);
    if (!document.fullscreenElement) window.addEventListener('pointerdown', () => { if (kioskOn() && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {}); }, { ...sig, once: true });
    // two minutes untouched (screen.js): Fit page again, the board back to its top left
    window.addEventListener('fbc:kiosk-home', () => { pref.set(ZOOM_KEY, 'page'); applyZoom(false); scroller.scrollTo(0, 0); }, sig);
  }
  // a change of size (rotation, the device's choice): the blocks move, Fit follows
  const offSize = onSize(() => { if (!view.isConnected) return; arrange(); fitHeight(); if (fitting()) applyZoom(false); });
  visit.signal.addEventListener('abort', offSize);
  if (site.draft) readAt.textContent = 'Draft plan: places to be checked';
  // Update, as on the FarmNet pages: reads FarmNet now instead of waiting for the minute (owner, 12 Dec 2026)
  const readWrap = el('span', 'fv-read');
  const refresh = el('button', 'btn btn-sm btn-ghost btn-icon fv-refresh'); refresh.type = 'button';
  refresh.append(icon('refresh')); refresh.setAttribute('aria-label', 'Update from FarmNet'); refresh.title = 'Update from FarmNet now · the live numbers (window openings, sensors, wind, valves) are read again every 5 s, everything every minute';
  refresh.onclick = () => readFn(true);
  // the FarmNet pages' own badge (owner, 21 Dec 2026): origin sign, time, Refresh; yellow past 30 s, red while FarmNet does not answer
  const badge = fnBadge(refresh);
  if (!hasFn || site.draft) readWrap.append(readAt);
  if (hasFn) readWrap.append(badge);
  bar.append(decide, readWrap, seg, layerWrap, zBtn('−', 'Zoom out (Ctrl + wheel)', () => step(-1)), zoomLabel, zBtn('+', 'Zoom in (Ctrl + wheel)', () => step(1)), fsBtn);

  arrange();
  // ── the blocks
  const safe = (name, fn) => { try { return fn(); } catch (err) { console.warn('Farm view ' + name, err); return null; } };
  if (!hasFn) safe('weather', () => slots.weather.append(weatherTile(unit)));
  showPlan().catch(err => { slots.plan.replaceChildren(el('div', 'note bad', 'Plan: ' + err.message)); });
  if (hasFn) safe('climate', () => drawClimate(slots.climate, fv));
  safe('cameras', () => drawCamStrip(slots.cams, fv));
  requestAnimationFrame(() => { fitHeight(); applyZoom(false); });

  // ── FarmNet: the whole read once a minute, the live numbers alone every 5 s between (20 s until 21 Dec 2026); and the minute tick. All stop when
  // the page is left. Cache mode (owner, 12 Dec 2026): the board is drawn at once from the answers kept on this computer
  // (the FarmNet pages' own copies), then from FarmNet; `state.at` is the age of the numbers on screen, and past 30 s the
  // FarmNet badge (fnBadge, 21 Dec 2026) turns yellow, red while FarmNet does not answer (a kept copy, a window that was hidden).
  // Two ages (review 12 Dec 2026): `at`, of the live numbers, and `partAt`, of what only the whole read brings (tanks,
  // programs, recipes, alarms) — a live read that succeeds must not hide that those are still a kept copy. The live numbers
  // alert past 30 s; the rest, read once a minute, past a minute and a half.
  const AGE_MAX = 30000, PART_MAX = 90000;
  let n = 0, reading = false, whole = false, wantWhole = false;
  const clock = d => farmLocal(d.toISOString()).slice(0, 19).replace('T', ' ');
  // down: the last read fell back on kept answers (FarmNet did not answer); failMsg: the last whole read went wrong otherwise
  let down = false, failMsg = '';
  const showAge = () => {
    if (!fnState) { badge.paint({ at: 0, reading, warn: !!failMsg, why: failMsg ? 'FarmNet: ' + failMsg : '', aloud: failMsg ? 'FarmNet: ' + failMsg : '' }); return; }
    const age = Date.now() - fnState.at.getTime(), part = Date.now() - (fnState.partAt || fnState.at).getTime();
    // a whole read under way explains numbers up to a minute old (it can take ten seconds): no blink for that
    const live = age > AGE_MAX && !(whole && age < 60000), rest = !live && part > PART_MAX;
    const why = failMsg ? `The last read went wrong: ${failMsg}.`
      : live ? (fnState.kept ? 'It is the copy kept on this computer; FarmNet is being asked.' : 'FarmNet has given nothing newer since.')
      : rest ? `The live numbers are fresh. Tanks, mixers, programs, recipes and alarms are those FarmNet gave at ${clock(fnState.partAt)}${fnState.partKept ? ', from the copy kept on this computer' : ''}: it has not answered for them since.`
      : 'The live numbers (window openings, sensors, wind, valves) are read again every 5 s, everything every minute.';
    badge.paint({
      at: fnState.at.getTime(), via: fnState.kept ? 'kept' : fnState.via, down, reading, warn: live || rest || !!failMsg, why,
      ...(rest && !down ? { aloud: 'FarmNet: tanks, programs, alarms not updated' } : {}),
    });
  };
  const paintState = s => {
    s.via = s.kept ? 'kept' : (farmnetVia() || 'cloud');
    fnState = s;
    showAge();
    safe('outage', () => outage.paint(s));
    fnSubs.forEach(cb => safe('FarmNet', () => cb(s)));
  };
  const readFn = async () => {
    if (reading) { if (!whole) wantWhole = true; return; }   // a live read is under way: the whole one follows it, not a minute later
    reading = true; whole = true;
    refresh.disabled = true; refresh.classList.add('is-busy');
    showAge();
    try {
      takeFellBack();
      const s = await fnRead(unit);
      const fb = takeFellBack();                 // FarmNet did not answer: the read fell back on kept answers, this old
      if (!view.isConnected) return;
      // which answers fell back is not known: both ages take the oldest, and the next live read says if the numbers are fresh
      if (fb) { s.at = new Date(fb); s.kept = true; }
      s.partAt = s.at; s.partKept = !!fb;
      down = !!fb && wasSilent(); failMsg = '';
      paintState(s);
    } catch (err) { failMsg = err.message; }
    finally { reading = false; whole = false; refresh.disabled = false; refresh.classList.remove('is-busy'); if (view.isConnected) showAge(); }
  };
  const liveFn = async () => {
    if (reading || !fnState?.plan) return;
    reading = true;
    showAge();
    try {
      takeFellBack();
      const s = await fnLive(unit, fnState);
      const fb = takeFellBack();
      if (s || fb) down = !!fb && wasSilent();                   // nothing back and nothing kept says nothing about FarmNet
      if (s && !fb && view.isConnected) paintState(s);   // a kept copy is nothing newer: the board stays, its age shows
    } catch { /* the next read says */ }
    finally {
      reading = false;
      if (view.isConnected) showAge();
      if (wantWhole) { wantWhole = false; if (view.isConnected) readFn(); }
    }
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
    // every 5 s (owner, 21 Dec 2026: "add the windows position on the 5 s request as well" — the vents' openings, sensors, wind
    // and valves are the plan's live numbers, one source_real asked `live`); was at 20 s and 40 s. The minute's whole read is the
    // timer below (a live read under way waits for none: liveFn steps aside while it reads). Not while FarmNet's cloud is not
    // answering (0313): then the minute's turn is a live read, and the whole read every third minute
    if (k % 12 !== 0 && farmnetSlow() === 1) liveFn();
  }, 5000);
  // back on a window that was hidden: read at once instead of waiting for the next turn
  document.addEventListener('visibilitychange', () => { if (!document.hidden && hasFn && view.isConnected && fnState && Date.now() - fnState.at.getTime() > AGE_MAX) readFn(); }, sig);
  const timer = setInterval(() => {
    if (!view.isConnected) { clearInterval(timer); planCtl?.dispose?.(); ending.abort(); return; }
    if (document.hidden) return;
    n++;
    if (hasFn) { if (farmnetSlow() === 1 || n % farmnetSlow() === 0) readFn(); else liveFn(); }
    tickSubs.forEach(cb => safe('tick', () => cb(n)));
  }, 60000);
}
