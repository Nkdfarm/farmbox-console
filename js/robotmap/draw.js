// The robot's map as a drawing: the picture recoloured for the page's look, the aisles with their names, the walks (the newest
// strongest), the robot where it says it is, and the place that was chosen. It asks for nothing: index.js gives it what to draw.
import { U, turnOf, frame, placeOf, pointIn, aisleStates, boxOf } from './geo.js';
import { names } from './onplan.js';
import { mapPicture } from './clean.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, at = {}, ...kids) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) if (v != null) n.setAttribute(k, v); n.append(...kids); return n; };
const WORD = { done: 'done', part: 'partly done', left: 'left out' };
const STEP = 0.5;                          // an arrow key moves the place by this many metres
let ids = 0;

// onPick(place): a click, a tap or the keyboard chose a place
export function robotDrawing({ onPick }) {
  const ink = 'rmap-ink' + (++ids), root = s('svg', { class: 'rmap-svg', tabindex: 0, role: 'application', 'aria-roledescription': 'map' });
  root.append(s('defs', {}, s('filter', { id: ink, x: 0, y: 0, width: 1, height: 1 }, s('feFlood', { class: 'rmap-flood', result: 'c' }), s('feComposite', { in: 'c', in2: 'SourceGraphic', operator: 'in' }))));
  const layer = Object.fromEntries(['pic', 'aisles', 'walks', 'names', 'now', 'mark'].map(k => [k, root.appendChild(s('g', { class: 'rmap-' + k }))]));
  let map = null, F = frame(0), turn = 0, flat = false, whole = null, view = null, size = { w: 0, h: 0 }, at = null, last = { walks: [], now: null, only: null };
  let floor = false, pic = null;           // the floor the robot saw is drawn only when asked for
  const ink_ = () => { const to = pic; if (to) mapPicture(map, floor).then(p => { if (to === pic) to.setAttribute('href', p); }); };
  let says = names(null);                  // the farm's names of the aisles, where this map is placed on its plan
  const fixed = [];                        // what keeps its size on the screen whatever the zoom: [node, u, v, angle]
  const keep = (g, u, v, angle = 0) => { fixed.push([g, u, v, angle]); return g; };

  const scale = () => (view ? view.w / size.w : 1);                 // drawing units in a pixel
  function show() {
    if (!view || !size.w) return;
    const k = scale();
    root.setAttribute('viewBox', `${view.u} ${view.v} ${view.w} ${view.w * size.h / size.w}`);
    root.style.touchAction = view.w < whole.w * 0.98 ? 'none' : 'pan-y';     // the whole map: a finger scrolls the page, as anywhere
    for (const [g, u, v, a] of fixed) if (g.isConnected) g.setAttribute('transform', `translate(${u} ${v}) rotate(${a}) scale(${k})`);
    layer.names.classList.toggle('is-tight', tight(k));
  }
  // the names stand along their aisles when there is no room for them side by side
  const gap = () => { const m = (map?.aisles || []).map(a => F.on(a.x0, a.y0)[flat ? 1 : 0]).sort((x, y) => x - y); return Math.min(...m.slice(1).map((x, i) => x - m[i]).filter(x => x > 20), 1e6); };
  const tight = k => gap() / k < (flat ? 12 : says.placed ? 92 : 38);
  function whole_() {
    const pts = (map?.aisles || []).flatMap(a => [F.on(a.x0, a.y0), F.on(a.x1, a.y1)]).concat(last.walks.flatMap(w => w.path.map(p => F.on(p[1], p[2]))));
    if (!pts.length && map) for (const [r, c] of [[0, 0], [0, map.width], [map.height, 0], [map.height, map.width]]) pts.push(F.on(map.x_top - r * map.m_per_px, map.y_left - c * map.m_per_px));
    return boxOf(pts, 2.6 * U);
  }
  function fit() {
    const b = whole_();
    if (!b || !size.w) return;
    const w = Math.max(b.w, b.h * size.w / size.h), h = w * size.h / size.w;
    whole = { u: b.u - (w - b.w) / 2, v: b.v - (h - b.h) / 2, w };
    view = { ...whole };
    paintNames(); show();
  }
  function zoom(by, cu, cv) {
    if (!view) return;
    const h = view.w * size.h / size.w, w = Math.min(whole.w, Math.max(5 * U, view.w * by)), f = w / view.w;
    cu ??= view.u + view.w / 2; cv ??= view.v + h / 2;
    view = { u: cu - (cu - view.u) * f, v: cv - (cv - view.v) * f, w };
    hold(); paintNames(); show();
  }
  // never lost: the view stays over the map
  function hold() {
    const h = view.w * size.h / size.w, H = whole.w * size.h / size.w;
    view.u = Math.min(whole.u + whole.w - view.w, Math.max(whole.u, view.u)); view.v = Math.min(whole.v + H - h, Math.max(whole.v, view.v));
  }

  function setMap(m) {
    const same = map && m && map.code === m.code && map.version === m.version;
    map = m; says = names(m?.code);
    if (same) return;
    turn = says.turn(flat) ?? turnOf(m?.aisles || [], flat); F = frame(turn); view = null;
    layer.pic.replaceChildren(); pic = null;
    if (m?.picture) layer.pic.append(pic = s('image', { width: m.width, height: m.height, filter: `url(#${ink})`, transform: `rotate(${turn}) scale(${U}) translate(${-m.y_left} ${-m.x_top}) scale(${m.m_per_px})` }));
    ink_();
  }
  function paintAisles() {
    const st = aisleStates(last.only ? last.walks.filter(w => w.id === last.only) : last.walks);
    layer.aisles.replaceChildren(...(map?.aisles || []).map(a => {
      const [u0, v0] = F.on(a.x0, a.y0), [u1, v1] = F.on(a.x1, a.y1), x = st.get(a.name);
      return s('line', { x1: u0, y1: v0, x2: u1, y2: v1, class: 'rmap-aisle' + (x ? ' is-' + x.state : '') }, s('title', {}, [says.aisle(a), says.robots(a)].filter(Boolean).join(', ') + (x ? ', ' + (WORD[x.state] || x.state) + (x.why ? ': ' + x.why : '') : '')));
    }));
  }
  function paintNames() {
    if (!map || !view) return;
    const st = aisleStates(last.walks), k = scale(), narrow = tight(k), far = (k * 9);
    // aisles on both sides of a corridor have their entrances face to face: outside them there is room for one name only, so each stands inside its own aisle
    const ends = map.aisles.map(a => [F.on(a.x0, a.y0), F.on(a.x1, a.y1)]), ahead = e => Math.sign(flat ? e[1][0] - e[0][0] : e[0][1] - e[1][1]), facing = new Set(ends.map(ahead)).size > 1;
    for (let i = fixed.length - 1; i >= 0; i--) if (fixed[i][0].classList.contains('rmap-name')) fixed.splice(i, 1);
    layer.names.replaceChildren(...map.aisles.map((a, i) => {
      const [u, v] = ends[i][0], x = st.get(a.name);
      if (facing) {
        const up = ahead(ends[i]) > 0, t = s('text', { class: 'rmap-name-text' + (x ? ' is-' + x.state : ''), 'text-anchor': flat || narrow ? (up ? 'start' : 'end') : 'middle', y: 4 }, says.aisle(a)), into = up ? 1 : -1;
        return keep(s('g', { class: 'rmap-name' }, t), flat ? u + into * far : u, flat ? v : v - into * (narrow ? far : far * 1.6), !flat && narrow ? -90 : 0);
      }
      const t = s('text', { class: 'rmap-name-text' + (x ? ' is-' + x.state : ''), 'text-anchor': flat || narrow ? 'end' : 'middle', y: flat || narrow ? 4 : 9 }, says.aisle(a));
      return keep(s('g', { class: 'rmap-name' }, t), flat ? u - far - 30 : u, flat ? v : v + far + 30, !flat && narrow ? -90 : 0);
    }));
  }
  function paintWalks() {
    const list = last.walks.filter(w => w.path.length > 1), n = list.length;
    // newest first in the list, drawn last: the newest lies on top
    layer.walks.replaceChildren(...list.map((w, i) => {
      const strong = last.only ? (w.id === last.only ? 1 : 0.1) : n < 2 ? 1 : Math.max(0.16, 1 - i / Math.min(n, 7) * 0.9);
      return s('polyline', { points: w.path.map(p => F.on(p[1], p[2]).map(Math.round).join(',')).join(' '), class: 'rmap-walk' + (i === 0 || w.id === last.only ? ' is-new' : ''), opacity: strong.toFixed(2) });
    }).reverse());
  }
  function paintNow() {
    for (let i = fixed.length - 1; i >= 0; i--) if (fixed[i][0].classList.contains('rmap-robot')) fixed.splice(i, 1);
    const n = last.now;
    if (!n || n.x == null || n.y == null) { layer.now.replaceChildren(); return; }
    const [u, v] = F.on(n.x, n.y), g = s('g', { class: 'rmap-robot' + (n.old ? ' is-old' : '') }, s('circle', { r: 9 }), s('title', {}, n.words || 'The robot'));
    if (n.yaw != null) { const [a, b] = F.on(n.x + Math.cos(n.yaw), n.y + Math.sin(n.yaw)); g.append(s('path', { d: 'M4.5 0L-3 3.6V-3.6Z', transform: `rotate(${Math.atan2(b - v, a - u) * 180 / Math.PI})` })); }
    layer.now.replaceChildren(keep(g, u, v));
  }
  function mark(place) {
    at = place;
    for (let i = fixed.length - 1; i >= 0; i--) if (fixed[i][0].classList.contains('rmap-pin')) fixed.splice(i, 1);
    if (!place) { layer.mark.replaceChildren(); return; }
    const [x, y] = place.aisle ? pointIn(place.aisle, place.along) : [place.x, place.y], [u, v] = F.on(x, y), kids = [];
    if (place.aisle) {      // half a metre each way is what the pictures of a place are taken from
      const [a, b] = [Math.max(0, place.along - 0.5), place.along + 0.5].map(z => F.on(...pointIn(place.aisle, z)));
      kids.push(s('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: 'rmap-reach' }));
    }
    kids.push(keep(s('g', { class: 'rmap-pin' }, s('circle', { r: 11 }), s('circle', { r: 3.5, class: 'rmap-dot' })), u, v));
    layer.mark.replaceChildren(...kids);
    show();
  }

  // ── a click, a drag, two fingers, the keys ──
  const local = e => { const r = root.getBoundingClientRect(), k = scale() * size.w / r.width; return [view.u + (e.clientX - r.left) * k, view.v + (e.clientY - r.top) * k]; };
  const pick = (u, v) => { const [x, y] = F.back(u, v), p = placeOf(map.aisles, x, y); mark(p); onPick(p); };
  const down = new Map(); let moved = false, pinch = 0;
  root.addEventListener('pointerdown', e => { if (!view || e.button > 0) return; down.set(e.pointerId, [e.clientX, e.clientY]); if (down.size === 1) moved = false; pinch = 0; });
  root.addEventListener('pointermove', e => {
    const was = down.get(e.pointerId);
    if (!was || !view) return;
    const dx = e.clientX - was[0], dy = e.clientY - was[1], k = scale() * size.w / root.getBoundingClientRect().width;
    if (down.size === 1) {
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) { moved = true; try { root.setPointerCapture(e.pointerId); } catch { /* the finger is gone already */ } }
      view.u -= dx * k; view.v -= dy * k; hold(); show();
    } else {
      moved = true;
      const other = [...down.entries()].find(([id]) => id !== e.pointerId)[1], far = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
      if (pinch) { const [cu, cv] = local({ clientX: (e.clientX + other[0]) / 2, clientY: (e.clientY + other[1]) / 2 }); zoom(pinch / Math.max(far, 1), cu, cv); }
      pinch = far;
    }
    down.set(e.pointerId, [e.clientX, e.clientY]);
  });
  const up = e => { down.delete(e.pointerId); pinch = 0; };
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', e => { up(e); moved = true; }); root.addEventListener('pointerleave', e => { if (!root.hasPointerCapture?.(e.pointerId)) up(e); });
  root.addEventListener('click', e => { if (!moved && view && map) pick(...local(e)); });
  root.addEventListener('wheel', e => { if (!e.ctrlKey || !view) return; e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, ...local(e)); }, { passive: false });
  root.addEventListener('keydown', e => {
    if (!view || !map || e.ctrlKey || e.metaKey || e.altKey) return;
    const go = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
    if (go) {
      const from = at ? F.on(...(at.aisle && !at.side ? pointIn(at.aisle, at.along) : [at.x, at.y])) : [view.u + view.w / 2, view.v + view.w * size.h / size.w / 2];
      const [u, v] = at ? [from[0] + go[0] * STEP * U, from[1] + go[1] * STEP * U] : from;
      pick(Math.min(whole.u + whole.w, Math.max(whole.u, u)), Math.min(whole.v + whole.w * size.h / size.w, Math.max(whole.v, v)));
    } else if (e.key === '+' || e.key === '=') zoom(1 / 1.4); else if (e.key === '-') zoom(1.4); else if (e.key === '0') fit(); else return;
    e.preventDefault();
  });

  const all = () => { paintAisles(); paintWalks(); paintNow(); paintNames(); if (at) mark(at); show(); };
  const watch = new ResizeObserver(() => {
    const r = root.getBoundingClientRect(), z = Number(document.documentElement.style.zoom) || 1, w = r.width / z, h = r.height / z;
    if (!w || !h || (Math.abs(w - size.w) < 1 && Math.abs(h - size.h) < 1)) return;
    size = { w, h };
    const lying = w < h;                   // higher than wide (a phone): the corridor stands on the left, the aisles lie
    if (lying !== flat) { flat = lying; const m = map; map = null; setMap(m); all(); }
    fit();
  });
  watch.observe(root);
  return {
    node: root, mark, zoom, fit, floor(on) { floor = on; ink_(); }, placeAt: (name, along) => { const a = map?.aisles.find(x => x.name === name); if (!a) return null; const [x, y] = pointIn(a, along); return { aisle: a, along, side: null, x, y }; },
    paint(d) {     // { map, walks (newest first), now, only: the id of the one walk shown }
      last = { walks: d.walks || [], now: d.now || null, only: d.only || null };
      if (map && map.code !== d.map?.code) { at = null; layer.mark.replaceChildren(); }      // another map: the place chosen on the last one is not here
      setMap(d.map);
      root.setAttribute('aria-label', `Map of ${d.map?.name || 'the greenhouse'} with ${last.walks.length} ${last.walks.length === 1 ? 'walk' : 'walks'}. Arrow keys choose a place, plus and minus zoom, 0 shows it all.`);
      all();
      if (!view) fit();                    // the same map read again: where the person looks stays
    },
    close: () => watch.disconnect(),
  };
}
