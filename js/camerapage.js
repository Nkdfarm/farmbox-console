// Farm setup › Devices › Cameras (FarmNet › Cameras from 8 to 17 Dec 2026; design review A13): every fixed camera of the farm on one page. A strip of cards on top, one large 16:9
// viewer, previous / next (buttons and the arrow keys) and a mini plan with the camera's dot and field of view.
// The live picture reuses cameras.js: door() asks the platform for a pass (camera-pass) and hands it to the gate at
// cam.nkd.farm, then the player is an iframe of player(c). One stream at a time; it is dropped when the tab is hidden or
// the page is left. Cameras whose src is null (FarmBox1's, not installed yet) show a plain "Not connected yet" panel.
// #/farm/devices/cameras/D1 opens camera D1 (ctx.arg; the old #/farmnet/cameras/D1 of Farm view's links opens it too).
import { el, pageHead, emptyState } from './ui.js';
import { SITES } from './site/fb1.js';
import { CAMERAS, door, player } from './cameras.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, text) => {
  const n = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
  if (text != null) n.textContent = text;
  return n;
};

// the cameras of the farm: its site file's, then the connected ones known to cameras.js (FarmLab's Duo 3)
function camerasOf(farm) {
  const codes = new Set([farm?.code, ...(farm?.units || []).map(u => u.code)].filter(Boolean));
  // every unit's site file (FarmLab's draft has one since 10 Dec 2026): FarmBox1's cameras, then FarmLab's
  const sites = [...codes].map(c => SITES[c]).filter(Boolean).sort((a, b) => (a.code === 'FB1' ? 0 : 1) - (b.code === 'FB1' ? 0 : 1));
  const site = sites.length ? { name: sites.map(s => s.name).join(' + ') } : null;
  const list = sites.flatMap(s => (s.cameras || []).map(c => ({ ...c, site: s })));
  CAMERAS.filter(c => codes.has(c.unit)).forEach(c => {
    if (list.some(x => x.src === c.src)) return;
    list.push({ id: c.src.toUpperCase(), ref: c.name, kind: /duo/i.test(c.name) ? 'duo' : 'single', model: c.name, where: `${c.unit} (live)`,
      sees: '', src: c.src, h: null, site: null, name: c.name });
  });
  return { site, list };
}

export async function renderCameraPage(view, farm, ctx) {
  const { site, list } = camerasOf(farm);
  if (!list.length) { view.append(emptyState('No fixed camera is set up for this farm yet.')); return; }
  let at = Math.max(0, list.findIndex(c => c.id === ctx?.arg));

  view.append(pageHead(null, `${list.length} fixed camera${list.length === 1 ? '' : 's'}${site ? ' · ' + site.name : ''}`));
  const strip = el('div', 'fvcp-strip');
  const stage = el('div', 'fvcp-stage');
  view.append(strip, stage);

  // ── the stream: one at a time, stopped when hidden or left
  let screen = null, turn = 0;
  const stop = () => { turn++; screen?.replaceChildren(); };
  const start = async c => {
    if (!screen || !c.src) return;
    const mine = ++turn;
    await door();
    if (mine !== turn || !view.isConnected || document.hidden) return;
    const f = el('iframe');
    f.src = player(c); f.title = `${c.id} live`; f.allow = 'autoplay; fullscreen';
    screen.replaceChildren(f);
  };
  const seen = () => {
    if (!view.isConnected) { cleanup(); return; }
    if (document.hidden) stop(); else start(list[at]);
  };
  const keys = e => {
    if (!view.isConnected) { cleanup(); return; }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1); }
  };
  function cleanup() { stop(); document.removeEventListener('visibilitychange', seen); document.removeEventListener('keydown', keys); }
  document.addEventListener('visibilitychange', seen);
  document.addEventListener('keydown', keys);

  const go = i => {
    at = (i + list.length) % list.length;
    history.replaceState(null, '', '#/farm/devices/cameras/' + list[at].id);
    paint();
  };

  function paintStrip() {
    strip.replaceChildren();
    list.forEach((c, i) => {
      const b = el('button', 'fvcp-thumb' + (i === at ? ' is-current' : ''));
      b.type = 'button'; b.title = c.where || '';
      b.setAttribute('aria-pressed', String(i === at));
      const pic = el('span', 'fvcp-thumb-pic', c.kind === 'duo' ? 'L | R' : '▶');
      b.append(el('span', 'fvcp-thumb-id', c.id), pic,
        el('span', 'fvcp-thumb-state ' + (c.src ? 'is-live' : 'is-off'), c.src ? 'Live' : 'Not connected yet'));
      b.onclick = () => go(i);
      strip.append(b);
    });
  }

  function paint() {
    stop();
    const c = list[at];
    paintStrip();
    stage.replaceChildren();
    const main = el('div', 'fvcp-main');
    const bar = el('div', 'fvcp-bar');
    const prev = el('button', 'btn btn-sm', '←'), next = el('button', 'btn btn-sm', '→');
    prev.type = next.type = 'button'; prev.title = 'Previous camera (←)'; next.title = 'Next camera (→)';
    prev.onclick = () => go(at - 1); next.onclick = () => go(at + 1);
    bar.append(prev, el('strong', 'fvcp-title', `${c.id} · ${c.kind === 'duo' ? 'Duo 3 · two lenses' : 'single'}${c.model ? ' · ' + c.model.replace(/ PoE$/, '') : ''}`),
      el('span', 'fvcp-state ' + (c.src ? 'is-live' : 'is-off'), c.src ? 'Live' : 'Not connected yet'), el('span', 'spacer'), next);
    main.append(bar);

    const frame = el('div', 'fvcp-viewer');
    if (c.src) {
      screen = el('div', 'fvcp-screen');
      frame.append(screen);
      const tab = el('a', 'fvcp-open', '⤢ Own tab');
      tab.href = player(c); tab.target = '_blank'; tab.rel = 'noopener';
      frame.append(tab);
      start(c);
    } else {
      screen = null;
      const p = el('div', 'fvcp-off');
      p.append(el('strong', null, 'Not connected yet'),
        el('span', null, `Planned: ${c.model || 'camera'}${c.where ? ', ' + c.where : ''}${c.h != null ? ', ' + c.h + ' m high' : ''}.`));
      frame.append(p);
    }
    main.append(frame);

    const facts = el('dl', 'fvcp-facts');
    [['Reference', c.ref], ['Where', c.where], ['Height', c.h != null ? c.h + ' m' : ''], ['Sees', c.sees]].forEach(([k, v]) => {
      if (!v) return;
      facts.append(el('dt', null, k), el('dd', null, v));
    });
    main.append(facts);
    // no existing RPC gives Vision's readings per camera (camera_counts_view is per position): a link instead
    const link = el('a', 'fvcp-link', 'Counting, growth and heat maps');
    link.href = '#/farm/counting';
    const read = el('p', 'hint fvcp-read', 'What Vision reads is kept per position, not per camera: ');
    read.append(link);
    main.append(read);

    const side = el('div', 'fvcp-side');
    if (c.site) side.append(miniPlan(c.site, c));
    stage.append(main, side);
  }
  paint();
}

// the plan of the house in 8 bays and the service area, the camera's dot and its field of view (aim degrees off the d
// axis, + towards Bay 8; hfov the whole angle; range in metres). Front wall at the bottom, like Farm view.
function miniPlan(site, c) {
  const f = site.frame, K = 6;
  const X = s => (s - f.s0) * K, Y = d => (f.d1 - d) * K;
  const w = Math.round((f.s1 - f.s0) * K), h = Math.round((f.d1 - f.d0) * K);
  const root = svg('svg', { viewBox: `0 0 ${w} ${h}`, class: 'fvcp-plan', role: 'img', 'aria-label': `Plan of ${site.name} with camera ${c.id}` });
  const box = (r, cls) => svg('rect', { x: X(r.s0), y: Y(r.d1), width: (r.s1 - r.s0) * K, height: (r.d1 - r.d0) * K, class: cls });
  site.service.forEach(r => root.append(box(r, 'fvcp-svc')));
  site.bays.forEach(b => {
    root.append(box(b, 'fvcp-bay'));
    root.append(svg('text', { x: X((b.s0 + b.s1) / 2), y: Y(b.d1) + 14, class: 'fvcp-baylabel', 'text-anchor': 'middle' }, (b.label ? 'Z' : 'B') + b.n));
  });
  if (c.hfov && c.range) {
    const pt = a => { const r = a * Math.PI / 180; return [X(c.s + c.range * Math.sin(r)), Y(c.d + c.range * Math.cos(r))]; };
    const a0 = c.aim - c.hfov / 2, a1 = c.aim + c.hfov / 2;
    const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
    const big = c.hfov > 180 ? 1 : 0;
    root.append(svg('path', { d: `M${X(c.s)},${Y(c.d)} L${x0},${y0} A${c.range * K},${c.range * K} 0 ${big} 1 ${x1},${y1} Z`, class: 'fvcp-fov' }));
  }
  root.append(svg('circle', { cx: X(c.s), cy: Y(c.d), r: 4, class: 'fvcp-dot' }));
  root.append(svg('text', { x: X(c.s), y: Y(c.d) - 8, class: 'fvcp-dotlabel', 'text-anchor': 'middle' }, c.id));
  const box2 = el('div', 'fvcp-plan-box');
  box2.append(root);
  return box2;
}
