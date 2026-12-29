// FarmNet › Irrigation › Sensors: any of FarmNet's sensors on one graph (owner, 29 Dec 2026: "a fully new collapsable page on the
// bottom of irrigation page … a graph wher with different, standard tool we can visualize a select all sensor in the same graph with double
// scale left and right time scale … save the graph setting in persolinized library"). It took the place of the Sensors tab.
//   Drawn by Apache ECharts 6.1.0 (Apache-2.0), loaded from jsdelivr at that exact version when the section is first opened.
//   Two scales: a sensor goes to the scale that has its unit already, else to the free one, else right; its L / R button moves it.
//   History: FarmNet's source_history (a row a minute up to 12 h, every second minute for longer), asked for the sensors not read yet only.
//   Views: migration 20261229130000 (chart_views, save_chart_view, remove_chart_view), a person's own, shared with the farm if they wish.
// It stands beside the page FarmNet's beat redraws every 5 s (irrigation.js), never inside it: a zoom, a search, an open list stay.
import { el, drawer, toast, busy, confirmDrawer, emptyState, field, icon, loading, pref, fmtNum } from '../ui.js';
import { rpc } from '../api.js';
import { WM2, isKlux, toWm2 } from './light.js';
import { GROUPS, NO_SENSOR, ask, askPast, bad, isReplay, nowLocal, num, pinsOf, soft, sourcesOf } from './shell.js';
import { MAX_SERIES, RANGES, againEvery, axisFor, planReads, csvOf, readSpec, seriesOf, specOf, windowOf, wall } from './explorer-data.js';

const LIB = 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.min.js';
// sha384 of that exact file: it runs in the console's origin, so a changed file must not run
const SRI = 'sha384-C2iskrW/uPW46KzOjrvJIQo4YkV8lkD+QS0CrDN18IIPIpT/g2USu8bTP3nvmIAD';
let lib = null;
const echarts = () => (lib ??= new Promise((ok, no) => {
  if (window.echarts) { ok(window.echarts); return; }
  const s = document.createElement('script');
  s.src = LIB; s.integrity = SRI; s.crossOrigin = 'anonymous'; s.async = true;
  s.onload = () => (window.echarts ? ok(window.echarts) : no(new Error('The graph library did not start')));
  s.onerror = () => { s.remove(); no(new Error('The graph library could not be loaded: check the connection')); };
  document.head.append(s);
}).catch(e => { lib = null; throw e; }));

const COLOURS = ['#4c8dff', '#ff9f43', '#2ec4a6', '#c77dff', '#ff6b81', '#e0c341', '#5ac8fa', '#8bc34a'];
const OPEN = 'fbc_fn_explorer_open', LIVE_EVERY = 15000, RETRY_EVERY = 60000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
// drawn again, the button pressed keeps the keyboard: found by its key, its name or its words
const keyOf = e => e.dataset.k || e.getAttribute('aria-label') || e.textContent;
function again(root, redraw) {
  const a = root.contains(document.activeElement) ? keyOf(document.activeElement) : null;
  redraw();
  if (a !== null) ([...root.querySelectorAll('button, select')].find(e => keyOf(e) === a && !e.disabled) || root.querySelector('button:not(:disabled)'))?.focus({ preventScroll: true });
}
const unitOf = s => (isKlux(s.unit) ? WM2 : s.unit);
const nameOf = s => [s.label, s.path[s.path.length - 1]].filter(Boolean).join(' · ');

// openNow: the address asked for it (farmnet/irrigation/sensors)
export function sensorExplorer(farm, openNow = false) {
  const KEY = `fbc_fn_explorer_${farm.id}`;
  const box = el('section', 'fx'); box.setAttribute('aria-label', 'Sensors');
  const head = el('button', 'fx-head'); head.type = 'button';
  const word = el('span', 'hint');
  head.append(icon('chart'), el('b', null, 'Sensors'), el('span', 'hint fx-what', 'Any sensor on one graph · two scales · saved views'), el('span', 'spacer'), word);
  const body = el('div', 'fx-body');
  box.append(head);
  let built = null;
  const paint = open => {
    head.setAttribute('aria-expanded', String(open)); word.textContent = open ? 'Hide' : 'Open';
    if (open) { box.append(body); (built ??= build(farm, KEY, body, box)).show(); } else body.remove();
  };
  head.onclick = () => { const open = !body.isConnected; pref.set(OPEN, open ? '1' : null); paint(open); };
  box.again = () => { built = null; body.replaceChildren(); paint(true); };   // after a start that failed
  if (openNow) pref.set(OPEN, '1');
  paint(false);
  // left open: opened by itself once the page above is drawn from FarmNet, never while it is drawn from kept copies (what is read then
  // comes from them), and not at all where the farm has no FarmNet (no page above)
  (async () => {
    for (let t = 0; pref.get(OPEN) === '1' && !body.isConnected && (box.isConnected || t < 100); t++) {
      if (!isReplay() && box.previousElementSibling?.querySelector('.fn-page')) { paint(true); if (openNow) bring(box); return; }
      await sleep(100);
    }
  })();
  return box;
}

function build(farm, KEY, body, box) {
  // what is on the graph: series [{ id, axis: 'l' | 'r', c: its colour }], range (minutes, or { from, to } in the farm's time), scales { l: [min, max], r: … }
  let st = readSpec(parse(pref.get(KEY))), all = null, chart = null, dead = false;
  const data = new Map();      // sensor id → [[wall-clock ms, value | null]]
  const lost = new Map();      // sensor id → why its history is not here
  const silent = new Set();    // of those, the ones FarmNet did not answer for: asked again
  let win = null, histAt = 0, failAt = 0, liveAsk = 0, asked = 0, live = new Map(), views = null, viewsErr = null, current = null, busyRead = false, stale = false;

  const pick = el('div', 'fx-pick'), main = el('div', 'fx-main'), bar = el('div', 'fx-bar'), chips = el('div', 'fx-chips'), stage = el('div', 'fx-stage'), note = el('div', 'fx-note hint'), foot = el('div', 'fx-foot');
  const canvas = el('div', 'fx-canvas'); canvas.setAttribute('role', 'img');
  stage.append(canvas, note);
  main.append(bar, chips, stage, foot);
  body.replaceChildren(loading('Reading the sensors…'));

  const keep = () => pref.set(KEY, JSON.stringify(specOf(st)));
  const src = id => all.find(s => s.id === id);
  const shown = () => seriesOf(st, all);
  const alive = () => body.isConnected && !dead;

  // ── the bar: views, range, files ──
  const drawBar = () => again(bar, paintBar);
  function paintBar() {
    const v = el('select', 'input fx-view'); v.setAttribute('aria-label', 'Saved views');
    const opt = (to, val, text) => { const o = el('option', null, text); o.value = val; to.append(o); };
    opt(v, '', viewsErr ? 'Views not read' : views === null ? 'Reading the views…' : views.length ? 'Saved views…' : 'No saved view yet');
    [['Mine', x => x.mine], ['Shared with the farm', x => !x.mine]].forEach(([label, f]) => {
      const mine = (views || []).filter(f); if (!mine.length) return;
      const g = el('optgroup'); g.label = label; mine.forEach(x => opt(g, x.id, x.name + (x.mine ? (x.shared ? ' (shared)' : '') : x.by ? ` — ${x.by}` : ''))); v.append(g);
    });
    v.value = current?.id || '';
    v.onchange = () => { const x = (views || []).find(y => y.id === v.value); if (x) openView(x); else { current = null; drawBar(); } };
    const btn = (text, act, cls = 'btn btn-sm') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = act; return b; };
    const changed = current?.mine && JSON.stringify(specOf(readSpec(current.spec))) !== JSON.stringify(specOf(st));
    const L = el('div', 'fx-group'); L.append(v);
    if (viewsErr) L.append(btn('Try again', readViews));
    if (changed) L.append(btn('Save', e => saveOver(e.currentTarget), 'btn btn-sm btn-primary'));
    const as = btn('Save as…', () => saveAs()); as.disabled = !st.series.length || views === null || !!viewsErr; L.append(as);
    if (current?.mine) L.append(btn('Delete…', () => removeView()));
    const seg = el('div', 'seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Time range');
    RANGES.forEach(([m, text]) => { const b = el('button', 'seg-btn', text); b.type = 'button'; b.setAttribute('aria-pressed', String(st.range === m)); b.onclick = () => setRange(m); seg.append(b); });
    const own = el('button', 'seg-btn', typeof st.range === 'object' ? `${st.range.from.slice(5, 16)} → ${st.range.to.slice(5, 16)}` : 'Dates…'); own.type = 'button';
    own.dataset.k = 'dates'; own.setAttribute('aria-pressed', String(typeof st.range === 'object')); own.onclick = dates; seg.append(own);
    const step = (dir, label) => { const b = btn(dir < 0 ? '‹' : '›', () => shift(dir)); b.setAttribute('aria-label', label); b.title = label; return b; };
    const R = el('div', 'fx-group fx-time'), on = step(1, 'Later'); on.disabled = typeof st.range !== 'object';
    R.append(step(-1, 'Earlier'), seg, on);
    const toggle = btn('Sensors', () => { box.classList.toggle('is-picking'); drawBar(); }); toggle.classList.add('fx-toggle'); toggle.setAttribute('aria-expanded', String(box.classList.contains('is-picking')));
    bar.replaceChildren(toggle, L, el('span', 'spacer'), R);
  }

  const drawFoot = () => again(foot, paintFoot);
  function paintFoot() {
    const btn = (text, act) => { const b = el('button', 'btn btn-sm btn-ghost', text); b.type = 'button'; b.onclick = act; b.disabled = !st.series.length; return b; };
    foot.replaceChildren(btn('Scales…', scales), btn('Whole range', () => chart?.dispatchAction({ type: 'dataZoom', start: 0, end: 100 })), btn('Picture', picture), btn('CSV', csv),
      el('span', 'spacer'), el('span', 'hint fx-how', 'Drag the bar under the graph, or Ctrl and the wheel, to zoom'));
  }

  // ── the sensors on the graph: colour, name, value now, scale, off ──
  const nowOf = x => { const v = live.get(x.id); return v === undefined ? '' : `${v === null ? '—' : fmtNum(v, dec(x.s))}${unitOf(x.s) ? ' ' + unitOf(x.s) : ''}`; };
  const drawChips = () => again(chips, paintChips);
  function paintChips() {
    const on = shown();
    chips.replaceChildren(...on.map(x => {
      const c = el('div', 'fx-chip'), n = nameOf(x.s); c.dataset.id = x.id;
      c.style.setProperty('--c', COLOURS[x.c]); c.title = [GROUPS[x.s.group], ...x.s.path, x.s.label].join(' › ');
      const ax = el('button', 'fx-ax', x.axis === 'l' ? 'L' : 'R'); ax.type = 'button'; ax.dataset.k = `ax ${x.id}`;
      ax.setAttribute('aria-label', `${n}: on the ${x.axis === 'l' ? 'left' : 'right'} scale, move it to the other`); ax.title = x.axis === 'l' ? 'Left scale: press for right' : 'Right scale: press for left';
      ax.onclick = () => { st.series.find(y => y.id === x.id).axis = x.axis === 'l' ? 'r' : 'l'; changed(); };
      const off = el('button', 'fx-off', '✕'); off.type = 'button'; off.setAttribute('aria-label', `Take ${n} off the graph`); off.onclick = () => toggleOne(x.id);
      c.append(el('i', 'fx-dot'), el('span', 'fx-name', n), el('b', 'fx-now', nowOf(x)), ax, off);
      if (busyRead && !data.has(x.id) && !lost.has(x.id)) c.classList.add('is-waiting');
      if (lost.has(x.id)) { c.classList.add('is-bad'); c.title = lost.get(x.id); }
      return c;
    }));
    const gone = st.series.filter(x => !src(x.id));
    if (gone.length) {
      const g = el('span', 'hint', `${gone.length} sensor${gone.length === 1 ? ' is' : 's are'} not on FarmNet any more. `), b = el('button', 'btn btn-sm btn-ghost', 'Take off'); b.type = 'button';
      b.onclick = () => { st.series = st.series.filter(x => src(x.id)); changed(); }; g.append(b); chips.append(g);
    }
  }
  const dec = s => (isKlux(s.unit) || !s.unit ? 0 : Math.min(Math.max(Number.isFinite(s.dec) ? s.dec : 2, 0), 3));

  // ── the list of all sensors ──
  const q = el('input', 'input fx-find'), list = el('div', 'fx-list'), opened = new Set();
  q.type = 'search'; q.placeholder = 'Find a sensor…'; q.setAttribute('aria-label', 'Find a sensor');
  q.oninput = () => drawList();
  function drawList() {
    const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean), on = new Set(st.series.map(x => x.id));
    const hit = s => words.every(w => `${GROUPS[s.group]} ${s.path.join(' ')} ${s.label} ${s.unit} ${unitOf(s)}`.toLowerCase().includes(w));
    const top = list.scrollTop;
    list.replaceChildren();
    Object.keys(GROUPS).forEach(g => {
      const mine = all.filter(s => s.group === g && hit(s)); if (!mine.length) return;
      const d = el('details', 'fx-gr'); d.open = words.length > 0 || opened.has(g);
      d.ontoggle = () => { if (!words.length) d.open ? opened.add(g) : opened.delete(g); };
      d.append(el('summary', null, `${GROUPS[g]} · ${mine.length}`));
      let dev = null;
      mine.forEach(s => {
        const at = s.path.join(' › '); if (at !== dev) { dev = at; if (at) d.append(el('div', 'cx-kind-label', at)); }
        const l = el('label', 'fx-src'), c = el('input'); c.type = 'checkbox'; c.checked = on.has(s.id); c.dataset.id = s.id;
        c.onchange = () => { if (!toggleOne(s.id)) c.checked = false; };
        l.append(c, el('span', null, s.label), el('span', 'hint', unitOf(s))); d.append(l);
      });
      list.append(d);
    });
    if (!list.childNodes.length) list.append(emptyState(all.length ? 'No sensor matches.' : 'FarmNet lists no sensor.'));
    list.scrollTop = top;
  }

  function toggleOne(id) {
    const i = st.series.findIndex(x => x.id === id);
    if (i >= 0) { st.series.splice(i, 1); lost.delete(id); silent.delete(id); changed(); return true; }
    if (st.series.length >= MAX_SERIES) { toast(`At most ${MAX_SERIES} on one graph: take one off first`); return false; }
    const s = src(id), used = new Set(st.series.map(x => x.c));
    st.series.push({ id, axis: axisFor(s, shown(), unitOf), c: COLOURS.findIndex((_, k) => !used.has(k)) });
    changed(); return true;
  }
  // something on the graph changed: kept, drawn, and what is not read yet is asked
  function changed() {
    keep(); drawBar(); drawChips(); drawFoot(); syncTicks(); draw(); read(false); readLive();
  }
  const syncTicks = () => { const on = new Set(st.series.map(x => x.id)); list.querySelectorAll('input').forEach(c => { c.checked = on.has(c.dataset.id); }); };

  // ── the time ──
  function setRange(r) { st.range = r; asked++; busyRead = false; win = null; data.clear(); lost.clear(); silent.clear(); chart?.dispatchAction({ type: 'dataZoom', start: 0, end: 100 }); changed(); }
  function shift(dir) {
    const w = win || windowOf(st.range, nowLocal(0)), len = wall(w.to) - wall(w.from), now = wall(nowLocal(0));
    let a = wall(w.from) + dir * len, b = wall(w.to) + dir * len;
    const back = RANGES.find(([m]) => m * 60000 === len);
    if (b >= now) { if (back) { setRange(back[0]); return; } b = now; a = now - len; }   // caught up with now: it follows the clock again
    const s = t => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
    setRange({ from: s(a), to: s(b) });
  }
  function dates() {
    const w = win || windowOf(st.range, nowLocal(0)), d = drawer('Dates', 'the farm\'s own time');
    const one = v => { const i = el('input', 'input'); i.type = 'datetime-local'; i.value = v.replace(' ', 'T'); i.max = nowLocal(0).slice(0, 16).replace(' ', 'T'); return i; };
    const a = one(w.from), b = one(w.to), go = el('button', 'btn btn-primary', 'Show');
    d.body.append(field('From', a), field('To', b), el('div', 'hint', '31 days at most.'));
    go.onclick = () => {
      const from = a.value.replace('T', ' ').slice(0, 16), to = b.value.replace('T', ' ').slice(0, 16), len = wall(to) - wall(from);
      if (!(len >= 10 * 60000)) { toast('The end must be after the start, by 10 minutes at least', 'bad'); return; }
      if (len > 31 * 864e5) { toast('31 days at most', 'bad'); return; }
      if (wall(from) > wall(nowLocal(0))) { toast('That is still to come', 'bad'); return; }
      d.close(); setRange({ from, to });
    };
    d.footer.append(go);
  }
  function scales() {
    const d = drawer('Scales', 'empty: it fits the readings'), of = {};
    [['l', 'Left'], ['r', 'Right']].forEach(([k, label]) => {
      const units = [...new Set(shown().filter(x => x.axis === k).map(x => unitOf(x.s)).filter(Boolean))].join(', ');
      of[k] = [0, 1].map(j => { const i = el('input', 'input'); i.type = 'number'; i.step = 'any'; i.value = st.scales[k][j] ?? ''; return i; });
      const s = el('div', 'ir-section'); s.append(el('div', 'cx-kind-label', `${label} scale${units ? ` · ${units}` : ''}`), field('Lowest', of[k][0]), field('Highest', of[k][1])); d.body.append(s);
    });
    const go = el('button', 'btn btn-primary', 'Apply'), auto = el('button', 'btn', 'Fit both');
    const apply = next => { st.scales = next; d.close(); changed(); };
    auto.onclick = () => apply({ l: [null, null], r: [null, null] });
    go.onclick = () => {
      const next = {}; for (const k of ['l', 'r']) { next[k] = of[k].map(i => num(i.value.trim())); const [lo, hi] = next[k]; if (lo !== null && hi !== null && !(hi > lo)) { toast(`${k === 'l' ? 'Left' : 'Right'} scale: the highest must be over the lowest`, 'bad'); return; } }
      apply(next);
    };
    d.footer.append(auto, go);
  }

  // ── reading ──
  // again: everything of the range anew (the clock went on); else only the sensors not read yet
  async function read(again) {
    if (!all || (busyRead && !again)) { stale = busyRead; return; }
    const w = again || !win ? windowOf(st.range, nowLocal(0)) : win;
    const ids = shown().map(x => x.id).filter(id => again || !win || (!data.has(id) && !lost.has(id)));
    win = w;
    if (!ids.length) { draw(); return; }
    const my = ++asked, parts = new Map(ids.map(id => [id, []])); busyRead = true; stale = false; drawChips(); draw();
    let err = null;
    for (const p of planReads(ids, w)) {
      // taken off meanwhile: not asked any more; put back on before the end, it is read whole afterwards
      p.ids.forEach(id => { if (!st.series.some(x => x.id === id)) parts.delete(id); });
      const mine = p.ids.filter(id => parts.has(id)); if (!mine.length) continue;
      const r = await soft(askPast(farm, 'source_history', { srcId: mine.join(','), startTime: p.from, endTime: p.to }, false));
      if (my !== asked || dead) return;
      if (r.e) { err = r.e; break; }                                       // what follows would wait as long: asked again later
      const order = (r.v?.idList || []).map(x => String(x.id)), rows = r.v?.dataList || [];
      mine.forEach(id => {
        const k = order.indexOf(id), s = src(id), lit = s && isKlux(s.unit), got = parts.get(id); if (!got) return;
        if (k >= 0) got.push(...rows.map(x => [wall(x[0]), num(x[k + 1])]).filter(([t]) => Number.isFinite(t)).map(([t, v]) => [t, v === null || NO_SENSOR(v) ? null : lit ? toWm2(v) : v]));
        else got.none = (got.none || 0) + 1;
        if (!p.last) return;
        silent.delete(id);
        if (got.none && !got.length) { data.delete(id); lost.set(id, 'FarmNet keeps no history of this sensor'); }
        else { lost.delete(id); data.set(id, got.sort((a, b) => a[0] - b[0])); }
      });
      drawChips(); draw();                                                 // each curve as it comes
    }
    busyRead = false;
    // not read: said on those with nothing drawn; the others keep what they show
    if (err) { failAt = Date.now(); ids.forEach(id => { if (parts.has(id) && !data.has(id) && !lost.has(id)) { silent.add(id); lost.set(id, err); } }); }
    if (!err) histAt = Date.now(); else if (again) histAt = Date.now() - againEvery(st.range) + RETRY_EVERY;
    drawChips(); draw();
    if (stale) read(false);     // one was added meanwhile
  }
  async function readLive() {
    const ids = shown().map(x => x.id), my = ++liveAsk; if (!ids.length) { live = new Map(); return; }
    const r = await soft(ask(farm, 'source_real', { srcId: ids.join(',') }));
    if (!alive() || r.e || my !== liveAsk) return;
    const by = new Map((Array.isArray(r.v) ? r.v : []).map(x => [String(x.id ?? x.srcId), x]));
    live = new Map(ids.map(id => { const v = num(by.get(id)?.value ?? by.get(id)?.V), s = src(id); return [id, v === null || NO_SENSOR(v) ? null : isKlux(s.unit) ? toWm2(v) : v]; }));
    // in place: the chip under a finger or the keyboard stays
    shown().forEach(x => { const n = chips.querySelector(`[data-id="${CSS.escape(x.id)}"] .fx-now`), v = nowOf(x); if (n && n.textContent !== v) n.textContent = v; });
  }

  // ── the graph ──
  const css = n => getComputedStyle(box).getPropertyValue(n).trim();
  const clock = (t, day) => { const s = new Date(t).toISOString(); return day ? s.slice(5, 16).replace('T', ' ') : s.slice(11, 16); };
  function draw() {
    if (!chart || !alive()) return;
    const on = shown(), text = css('--text-muted') || '#999', line = css('--divider') || '#8883', w = win || windowOf(st.range, nowLocal(0));
    note.textContent = '';
    if (!on.length) note.textContent = 'Choose a sensor in the list.';
    else if (busyRead && !on.some(x => data.has(x.id))) note.textContent = 'Asking FarmNet…';
    else if (!busyRead && !on.some(x => data.get(x.id)?.some(p => p[1] !== null))) note.textContent = on.every(x => lost.has(x.id)) ? lost.get(on[0].id) : 'No reading in this time.';
    canvas.setAttribute('aria-label', on.length ? `Graph from ${w.from} to ${w.to}: ${on.map(x => `${nameOf(x.s)} (${x.axis === 'l' ? 'left' : 'right'} scale)`).join(', ')}` : 'Empty graph');
    const axis = k => {
      const mine = on.filter(x => x.axis === k), other = on.some(x => x.axis !== k);
      // its own id: without one the library matches an axis by its name, here the unit, and two scales that trade units trade places
      return { id: k, type: 'value', position: k === 'l' ? 'left' : 'right', show: mine.length > 0, scale: true, min: st.scales[k][0] ?? null, max: st.scales[k][1] ?? null, name: [...new Set(mine.map(x => unitOf(x.s)).filter(Boolean))].join(' · '),
        nameTextStyle: { color: text, align: k === 'l' ? 'left' : 'right' }, axisLabel: { color: text }, axisLine: { show: false }, alignTicks: k === 'r' && other && st.scales.l.concat(st.scales.r).every(v => v === null),
        splitLine: { show: k === 'l' || !on.some(x => x.axis === 'l'), lineStyle: { color: line } } };
    };
    const opt = {
      animation: false, useUTC: true, color: COLOURS, textStyle: { fontFamily: 'inherit' }, backgroundColor: 'transparent',
      grid: { left: 12, right: 12, top: 34, bottom: 58, containLabel: true },
      xAxis: { type: 'time', min: wall(w.from), max: wall(w.to), axisLabel: { color: text, hideOverlap: true }, axisLine: { lineStyle: { color: line } }, splitLine: { show: false } },
      yAxis: [axis('l'), axis('r')],
      series: on.map(x => ({ id: x.id, name: nameOf(x.s), type: 'line', yAxisIndex: x.axis === 'l' ? 0 : 1, data: data.get(x.id) || [], showSymbol: false, connectNulls: false, sampling: x.s.unit ? 'lttb' : undefined,
        step: x.s.unit ? false : 'end', lineStyle: { width: 1.8, color: COLOURS[x.c] }, itemStyle: { color: COLOURS[x.c] }, emphasis: { disabled: true } })),
      tooltip: { trigger: 'axis', confine: true, axisPointer: { type: 'cross', label: { show: false }, lineStyle: { color: text }, crossStyle: { color: text } }, backgroundColor: css('--surface-2') || '#222', borderColor: line, textStyle: { color: css('--text') || '#eee', fontSize: 12 },
        formatter: ps => tip(ps, on) },
    };
    // no start and no end: the zoom stays as it is
    opt.dataZoom = [{ id: 'in', type: 'inside', zoomOnMouseWheel: 'ctrl', moveOnMouseWheel: false, moveOnMouseMove: true, preventDefaultMouseMove: false, filterMode: 'none' },
      { id: 'bar', type: 'slider', height: 22, bottom: 8, filterMode: 'none', borderColor: line, textStyle: { color: text }, labelFormatter: v => clock(v, true), showDataShadow: false }];
    chart.setOption(opt, { replaceMerge: ['series'] });
  }
  // built of nodes: a sensor's name is what somebody typed on FarmNet
  function tip(ps, on) {
    const b = el('div', 'fx-tip'), t = ps?.[0]?.axisValue; b.append(el('div', 'hint', Number.isFinite(t) ? clock(t, true) : ''));
    ps.forEach(p => { const x = on.find(y => y.id === p.seriesId), v = p.value?.[1]; if (!x) return;
      const r = el('div', 'fx-tip-r'), i = el('i', 'fx-dot'); i.style.setProperty('--c', COLOURS[x.c]);
      r.append(i, el('span', null, nameOf(x.s)), el('b', null, v === null || v === undefined ? '—' : `${fmtNum(v, dec(x.s))}${unitOf(x.s) ? ' ' + unitOf(x.s) : ''}`)); b.append(r); });
    return b;
  }

  // ── files ──
  const give = (href, name) => { const a = el('a'); a.href = href; a.download = name; document.body.append(a); a.click(); a.remove(); };
  const fileName = ext => `sensors-${(farm.code || 'farm').toLowerCase()}-${(win?.from || '').slice(0, 10)}.${ext}`;
  function picture() { if (chart) give(chart.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: css('--surface') || '#fff' }), fileName('png')); }
  function csv() {
    const on = shown().filter(x => data.has(x.id));
    if (!on.length) { toast('Nothing read yet', 'bad'); return; }
    const url = URL.createObjectURL(new Blob(['\ufeff' + csvOf(on.map(x => ({ name: `${nameOf(x.s)}${unitOf(x.s) ? ` (${unitOf(x.s)})` : ''}`, pts: data.get(x.id) })))], { type: 'text/csv;charset=utf-8' }));
    give(url, fileName('csv')); setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // ── saved views ──
  async function readViews() {
    viewsErr = null;
    try { views = await rpc('chart_views', { p_farm: farm.id }) || []; if (!Array.isArray(views)) views = []; } catch (e) { views = []; viewsErr = e.message; }
    if (current) current = views.find(x => x.id === current.id) || null;
    if (!dead) drawBar();
  }
  function openView(x) {
    current = x; st = readSpec(x.spec); keep();
    asked++; busyRead = false; win = null; data.clear(); lost.clear(); silent.clear(); live = new Map();
    chart?.dispatchAction({ type: 'dataZoom', start: 0, end: 100 });
    changed();
  }
  const send = (id, name, shared) => rpc('save_chart_view', { p_farm: farm.id, p_name: name, p_spec: specOf(st), p_shared: shared, p_id: id });
  async function saveOver(btn) {
    busy(btn, true, 'Saving…');
    try { await send(current.id, current.name, current.shared); toast(`"${current.name}" saved`, 'ok'); await readViews(); } catch (e) { toast(e.message, 'bad'); }
    drawBar();
  }
  function saveAs() {
    const d = drawer('Save this graph', 'its sensors, scales and time range; no readings');
    const n = el('input', 'input'); n.maxLength = 80; n.value = current?.mine ? current.name : ''; n.placeholder = 'Drain EC against air temperature';
    const sh = el('input'); sh.type = 'checkbox'; sh.checked = !!(current?.mine && current.shared);
    // the name of a view one has: its own sharing, unless the box was touched
    const mineOf = name => (views || []).find(x => x.mine && x.name.trim().toLowerCase() === name.trim().toLowerCase());
    let touched = false; sh.onchange = () => { touched = true; };
    n.oninput = () => { if (!touched) sh.checked = !!mineOf(n.value)?.shared; };
    const l = el('label', 'fx-share'); l.append(sh, el('span', null, 'Everybody of this farm may open it'));
    d.body.append(field('Name', n), l);
    if (typeof st.range === 'object') d.body.append(el('div', 'hint', `It keeps these dates (${st.range.from} to ${st.range.to}). For the last hours or days, choose a range first.`));
    const go = el('button', 'btn btn-primary', 'Save');
    const save = async () => {
      if (go.disabled) return;
      const name = n.value.trim(); if (!name) { toast('Give it a name', 'bad'); n.focus(); return; }
      go.disabled = true;
      const same = mineOf(name);
      if (same && !(await confirmDrawer(`Replace "${same.name}"?`, same.shared && !sh.checked ? 'You have a view of this name. It is shared with the farm: the others will not see it any more.' : 'You have a view of this name.', 'Replace it'))) { go.disabled = false; return; }
      busy(go, true, 'Saving…');
      let id;
      try { id = await send(null, name, sh.checked); } catch (e) { toast(e.message, 'bad'); busy(go, false, 'Save'); return; }
      d.close(); toast(`"${name}" saved`, 'ok'); current = { id }; await readViews(); drawBar();
    };
    go.onclick = save; n.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
    d.footer.append(go);
  }
  async function removeView() {
    const x = current;
    if (!(await confirmDrawer(`Delete "${x.name}"?`, x.shared ? 'Nobody of the farm can open it any more. The readings stay on FarmNet.' : 'The readings stay on FarmNet.', 'Delete it', true))) return;
    try { await rpc('remove_chart_view', { p_id: x.id }); toast(`"${x.name}" deleted`, 'ok'); current = null; await readViews(); } catch (e) { toast(e.message, 'bad'); }
    drawBar();
  }

  // ── start, and the clock ──
  const watch = [];             // the observers, let go with the page
  const stop = () => { dead = true; clearInterval(beat); watch.forEach(o => o.disconnect()); chart?.dispose(); chart = null; };
  const started = (async () => {
    while (isReplay()) await sleep(50);      // the page above is being drawn from its kept copies: what is read now would come from them
    const [srcs, ec] = await Promise.all([soft(sourcesOf(farm)), echarts().then(v => ({ v }), e => ({ e: e.message }))]);
    if (srcs.e || ec.e) {
      const b = el('button', 'btn btn-sm', 'Try again'), n = bad(srcs.e || ec.e); b.type = 'button'; b.onclick = () => box.again(); n.append(' ', b);
      body.replaceChildren(n); stop(); return;
    }
    if (dead) return;                        // left meanwhile
    all = srcs.v || [];
    // the first time: the sensors ticked on the old Sensors tab, or the usual ones
    if (!pref.get(KEY)) pinsOf(farm, all).forEach(s => { if (st.series.length < MAX_SERIES) st.series.push({ id: s.id, axis: axisFor(s, shown(), unitOf), c: st.series.length }); });
    pick.append(q, list); body.replaceChildren(pick, main);
    if (matchMedia('(min-width: 900px)').matches) box.classList.add('is-picking');
    chart = ec.v.init(canvas, null, { renderer: 'canvas' });
    const ro = new ResizeObserver(() => { if (alive() && canvas.clientWidth) chart.resize(); }), mo = new MutationObserver(() => draw());
    watch.push(ro, mo); ro.observe(canvas);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    drawList(); changed(); readViews();
  })();
  const beat = setInterval(() => {
    if (!box.isConnected) { stop(); return; }
    if (!alive() || !all || document.hidden) return;
    readLive();
    // FarmNet did not answer for some: again after a minute, dates of one's own too
    if (silent.size && !busyRead && Date.now() - failAt > RETRY_EVERY) { failAt = Date.now(); silent.forEach(id => lost.delete(id)); silent.clear(); read(false); return; }
    if (typeof st.range === 'number' && Date.now() - histAt > againEvery(st.range) && !busyRead && st.series.length) { histAt = Date.now(); read(true); }
  }, LIVE_EVERY);
  return { show: () => started.then(() => { if (alive() && chart) { chart.resize(); draw(); } }) };
}
// its address was opened: in sight, and kept there while the page above still grows, until the person moves
function bring(box) {
  const here = () => box.scrollIntoView({ block: 'start' }), o = new ResizeObserver(here), EV = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
  const end = () => { o.disconnect(); EV.forEach(e => removeEventListener(e, end, true)); };
  EV.forEach(e => addEventListener(e, end, true)); o.observe(box.previousElementSibling); o.observe(box); setTimeout(end, 8000);
  here();
}
const parse = s => { try { return JSON.parse(s || 'null'); } catch { return null; } };
