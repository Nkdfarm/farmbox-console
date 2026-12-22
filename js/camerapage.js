// Farm setup › Devices › Cameras (FarmNet › Cameras from 8 to 17 Dec 2026; design review A13): every fixed camera of the farm on one page. A strip of cards on top, one large 16:9
// viewer, previous / next (buttons and the arrow keys) and a mini plan with the camera's dot and field of view.
// The live picture reuses cameras.js: door() asks the platform for a pass (camera-pass) and hands it to the gate at
// cam.nkd.farm, then the player is an iframe of player(c). One stream at a time; it is dropped when the tab is hidden or
// the page is left. #/farm/devices/cameras/D1 opens camera D1 (ctx.arg; the old #/farmnet/cameras/D1 of Farm view's links opens it too).
//
// Cameras are rows (0309, 18 Dec 2026): the list is the farm's camera rows (farm_cameras) laid over the site file's
// drawing, matched by unit and code — a drawn camera with no row says "Not connected yet", a row with no drawing is
// listed after them. Each camera shows its health as the farm box reports it (live, not answering, wrong password) and
// plays only while the box reports it live: the box is the one relay since the Ridder PC's go2rtc was taken off
// (18 Dec 2026), so until it runs the cameras (plan step 3) each says why it does not play instead of a black player. Above the strip,
// "Found, not assigned": what the farm box found on the farm network, with its still; Assign gives it its place (the
// farm's admin or manager, camera_assign), Let it go (on a camera) gives the place back.
import { el, pageHead, emptyState, drawer, field, selectBox, busy, toast, confirmDrawer, ago } from './ui.js';
import { rpc } from './api.js';
import { SITES } from './site/fb1.js';
import { cameraRows, keptCameraRows, forgetCameras, door, player } from './cameras.js';

const NS = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, text) => {
  const n = document.createElementNS(NS, tag);
  Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
  if (text != null) n.textContent = text;
  return n;
};

const unitsOf = farm => (farm?.units?.length ? farm.units : [farm]).filter(u => u?.id);

// the cameras of the farm: each unit's site drawing with its row, then the rows no drawing has
function camerasOf(farm, d) {
  const units = unitsOf(farm);
  // every unit's site file (FarmLab's draft has one since 10 Dec 2026): FarmBox1's cameras, then FarmLab's
  const sites = units.map(u => SITES[u.code]).filter(Boolean).sort((a, b) => (a.code === 'FB1' ? 0 : 1) - (b.code === 'FB1' ? 0 : 1));
  const site = sites.length ? { name: sites.map(s => s.name).join(' + ') } : null;
  const rowsLeft = [...(d.cameras || [])];
  const take = (unit, code) => { const i = rowsLeft.findIndex(r => r.unit === unit && r.code === code); return i < 0 ? null : rowsLeft.splice(i, 1)[0]; };
  const list = sites.flatMap(s => (s.cameras || []).map(c => {
    const row = take(s.code, c.id);
    return { ...c, site: s, unit: s.code, row, src: row?.src || null, model: row?.model || c.model };
  }));
  rowsLeft.forEach(r => list.push({ id: r.code, ref: r.name, kind: /duo/i.test(r.model || r.name || '') ? 'duo' : 'single', model: r.model || '',
    where: `${r.unit} · not on the plan`, sees: '', src: r.src, h: null, site: null, unit: r.unit, row: r }));
  return { site, list };
}

// the camera's state: it plays (src) only while a farm box reports its stream live; else why not
function stateOf(c) {
  if (c.src) return ['Live', 'is-live'];
  const r = c.row, s = r?.seen;
  if (!r) return ['Not connected yet', 'is-off'];
  if (!r.mac) return ['Waiting for its camera', 'is-off'];
  if (!s) return ['Waiting for the farm box', 'is-off'];
  if (s.state === 'no_answer') return [`Not seen ${s.last_seen_at ? 'since ' + ago(s.last_seen_at) : 'yet'}`, 'is-bad'];
  if (s.state === 'wrong_password') return ['Wrong password', 'is-bad'];
  if (s.state === 'not_prepared') return ['Not prepared yet', 'is-off'];
  if (s.state === 'unknown') return ['Waiting for the farm box', 'is-off'];
  return [`Farm box silent since ${ago(s.checked_at)}`, 'is-bad'];
}
// what the viewer says in place of the picture
function whyOff(c) {
  const r = c.row;
  if (!r) return ['Not connected yet', `Planned: ${c.model || 'camera'}${c.where ? ', ' + c.where : ''}${c.h != null ? ', ' + c.h + ' m high' : ''}.`,
    `Plug it into the farm network: the farm box finds it and it appears above, to assign to ${c.id}.`];
  if (!r.mac) return ['Waiting for its camera', `${c.id} has its place and its stream (${r.stream}).`,
    'Plug the camera into the farm network: the farm box finds it, and Assign puts it here.'];
  return [stateOf(c)[0], 'The camera plays from the farm box on the FarmNet PC, which runs its stream.',
    'Nothing plays until the box reports the stream live.'];
}

export async function renderCameraPage(view, farm, ctx) {
  view._camCleanup?.();
  view.replaceChildren();
  const ids = unitsOf(farm).map(u => u.id);
  let d = await keptCameraRows(ids);
  const fresh = cameraRows(ids, { fresh: true });
  if (!d) {
    try { d = await fresh; } catch (e) { view.append(emptyState(`The cameras could not be read: ${e.message}`)); return; }
  } else {
    // drawn from the kept copy; the fresh answer draws again only if it differs
    const kept = JSON.stringify(d);
    fresh.then(n => {
      if (!view.isConnected || JSON.stringify(n) === kept) return;
      view._camCleanup?.(); view.replaceChildren(); draw(view, farm, ctx, n);
    }).catch(() => {});
  }
  draw(view, farm, ctx, d);
}

function draw(view, farm, ctx, d) {
  const again = () => { forgetCameras(); renderCameraPage(view, farm, ctx); };
  const { site, list } = camerasOf(farm, d);
  const found = d.found || [];
  const mayAssign = id => !!d.may_assign?.[id];
  if (!list.length && !found.length) { view.append(emptyState('No fixed camera is set up for this farm yet. A camera plugged in on the farm network appears here once the farm box finds it.')); return; }
  // the camera in the address (go() changes it in place), else the one the page was opened on
  const arg = decodeURIComponent(location.hash.match(/\/cameras\/([^/?]+)$/)?.[1] || '') || ctx?.arg;
  let at = Math.max(0, list.findIndex(c => c.id === arg));

  view.append(pageHead(null, `${list.length} fixed camera${list.length === 1 ? '' : 's'}${site ? ' · ' + site.name : ''}`));
  if (found.length) view.append(foundPanel(found, list, mayAssign, again));
  if (!list.length) return;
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
  function cleanup() { stop(); document.removeEventListener('visibilitychange', seen); document.removeEventListener('keydown', keys); window.removeEventListener('hashchange', left); if (view._camCleanup === cleanup) view._camCleanup = null; }
  document.addEventListener('visibilitychange', seen);
  document.addEventListener('keydown', keys);
  // the page left: let go of it now, not at the next key or when the window is next hidden (stress test 22 Dec 2026)
  const left = () => setTimeout(() => { if (!view.isConnected) cleanup(); }, 0);
  window.addEventListener('hashchange', left);
  view._camCleanup = cleanup;   // drawn again (an assignment, a fresher answer): the old listeners go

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
      const [word, cls] = stateOf(c);
      b.append(el('span', 'fvcp-thumb-id', c.id), pic, el('span', 'fvcp-thumb-state ' + cls, word));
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
    const [word, cls] = stateOf(c);
    bar.append(prev, el('strong', 'fvcp-title', `${c.id} · ${c.kind === 'duo' ? 'Duo 3 · two lenses' : 'single'}${c.model ? ' · ' + c.model.replace(/ PoE$/, '') : ''}`),
      el('span', 'fvcp-state ' + cls, word), el('span', 'spacer'), next);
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
      const [head, line, hint] = whyOff(c);
      p.append(el('strong', null, head), el('span', null, line), el('span', 'hint', hint));
      frame.append(p);
    }
    main.append(frame);

    const r = c.row;
    const facts = el('dl', 'fvcp-facts');
    [['Reference', c.ref], ['Where', c.where], ['Height', c.h != null ? c.h + ' m' : ''], ['Sees', c.sees],
     ['Stream', r?.stream], ['MAC', r?.mac], ['Address', r?.seen?.ip],
     ['Farm box', r?.seen ? `checked ${ago(r.seen.checked_at)}${r.seen.detail ? ' · ' + r.seen.detail : ''}` : (r?.mac ? 'has not reported it yet' : '')]].forEach(([k, v]) => {
      if (!v) return;
      facts.append(el('dt', null, k), el('dd', null, v));
    });
    main.append(facts);
    if (r?.mac && mayAssign(r.farm_id)) {
      const go2 = el('button', 'btn btn-sm btn-ghost', 'Let this camera go');
      go2.title = 'The place keeps its stream; the camera is listed as found again, to assign elsewhere';
      go2.onclick = async () => {
        if (!await confirmDrawer(`Let the camera of ${c.id} go?`, `${c.id} keeps its stream (${r.stream}) and waits for another camera; this one (${r.mac}) is listed as found again.`, 'Let it go')) return;
        busy(go2, true, 'Saving…');
        try { await rpc('camera_unassign', { p_device: r.id }); toast(`${c.id} is free`, 'ok'); again(); }
        catch (e) { busy(go2, false, 'Let this camera go'); toast(e.message, 'bad'); }
      };
      main.append(go2);
    }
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

// what the farm box found on the farm network and nobody has given a place yet
function foundPanel(found, list, mayAssign, again) {
  const box = el('div', 'card card-pad fvcp-found');
  box.append(el('div', 'sec-title', `Found, not assigned · ${found.length}`),
    el('p', 'hint', 'Cameras the farm box found on the farm network. Give each its place on the plan: it then plays here and on the dashboard.'));
  const row = el('div', 'fvcp-found-list');
  found.forEach(f => {
    const card = el('div', 'fvcp-found-card');
    const pic = el('div', 'fvcp-found-pic');
    if (f.still) { const im = el('img'); im.src = f.still; im.alt = `Still of the camera ${f.mac}`; pic.append(im); }
    else pic.append(el('span', 'hint', 'no picture yet'));
    const facts = el('div', 'fvcp-found-facts');
    facts.append(el('b', null, [f.vendor, f.model].filter(Boolean).join(' ') || 'Camera'),
      el('div', 'hint', [f.mac, f.ip].filter(Boolean).join(' · ')),
      el('div', 'hint', `${f.unit} · found ${ago(f.first_seen_at)}${f.state === 'wrong_password' ? ' · wrong password' : ''}`));
    card.append(pic, facts);
    if (mayAssign(f.farm_id)) {
      const b = el('button', 'btn btn-sm btn-primary', 'Assign');
      b.onclick = () => assign(f, list, again);
      card.append(b);
    }
    row.append(card);
  });
  box.append(row);
  return box;
}

function assign(f, list, again) {
  const dr = drawer('Assign a camera', `${[f.vendor, f.model].filter(Boolean).join(' ') || 'Camera'} · ${f.mac}`);
  // the free places of the unit's plan first, then any other code
  const free = list.filter(c => c.unit === f.unit && c.site && !c.row?.mac);
  const place = selectBox([...free.map(c => [c.id, `${c.id} · ${c.where}`]), ['', 'Another place…']], free[0]?.id ?? '');
  const other = el('input', 'input'); other.placeholder = 'S5'; other.maxLength = 12;
  const otherF = field('Code of the place', other, 'short, as on the plan: D4, S5');
  const name = el('input', 'input'); name.placeholder = 'optional'; name.maxLength = 80;
  const sync = () => { otherF.hidden = place.value !== ''; };
  place.onchange = sync; sync();
  if (f.still) { const im = el('img', 'fvcp-found-big'); im.src = f.still; im.alt = 'What the camera sees'; dr.body.append(im); }
  dr.body.append(field('Place', place), otherF, field('Name', name, 'shown on the tile; the place and model when empty'),
    el('p', 'hint', 'The camera plays from its place on the plan, on the dashboard and here, for everybody who may read this farm. The farm box prepares it (view-only user, stream) once its camera support is installed.'));
  const go = el('button', 'btn btn-primary', 'Assign');
  go.onclick = async () => {
    const code = (place.value || other.value).trim().toUpperCase();
    if (!code) { toast('Which place?', 'bad'); return; }
    busy(go, true, 'Assigning…');
    try {
      const r = await rpc('camera_assign', { p_farm: f.farm_id, p_mac: f.mac, p_code: code, p_name: name.value.trim() || null });
      toast(`${r.code} assigned`, 'ok'); dr.close(); again();
    } catch (e) { busy(go, false, 'Assign'); toast(e.message, 'bad'); }
  };
  const cancel = el('button', 'btn', 'Cancel'); cancel.onclick = dr.close;
  dr.footer.append(cancel, el('div', 'spacer'), go);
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
