// Farm view › Roof windows, the simple page (owner, 22 Dec 2026: "the new window setting page … is too complex … a switch with auto/ovr/off
// … stay simple and intuitive"). Mock-up: docs/mockups/roof-windows-simple-2026-12-22.html. Opened from the word at the top right of a
// house's card (AUTO 24° · OVR 50 % · OFF), from the weather rose and from a window's own panel. One house, all its windows:
//   Auto      its opening temperature; the storm protection — one angle, and for each sector "fully open to" and "closed above" — which is
//             the WHOLE ROOF's (one set of FarmNet measures for the 16 windows); Advanced: each window's own parameters (ventedit.js)
//   Override  a position for 30 min to 24 h, FarmNet's Override Ctrl at priority 1
//   Off       kept closed with no end (vent_off_set)
// The storm protection acts in all three (priority 0). Changing it, and a hold above 50 %, need the person's storm code (stormcode.js, 0316).
// NORTH AND SOUTH ARE NEVER MIXED: every window is sent its own rule with its own slope (`side`, from the farm's plan), which the farmnet
// function checks against the wind signals that window follows; a window whose slope the plan does not say is not sent anything.
// Reads through askNow (never a kept copy shown as fresh). The arithmetic is in roofwindmath.js (no imports, node-tested).
import { el, drawer, toast, confirmDrawer, fmtNum, fmtTime } from '../ui.js';
import { askNow, sourcesOf, nowLocal, soft, num, NO_SENSOR, mayChange } from '../farmnet/shell.js';
import { runCommand, tagCmd } from '../registry.js';
import { codeFirst } from '../stormcode.js';
import { stormRule, NORTH_FACE, angDist, pointOf } from './windmath.js';
import { val } from './params.js';
import { readVents, wordOf } from './ventmode.js';
import * as M from './roofwindmath.js';

const NS = 'http://www.w3.org/2000/svg';
const sv = (tag, attrs = {}, cls) => { const n = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([k, x]) => x != null && n.setAttribute(k, String(x))); if (cls) n.setAttribute('class', cls); return n; };
const n1 = x => (x === null || x === undefined ? '—' : String(Math.round(x * 10) / 10));
const LIVE_EVERY = 5000, FULL_EVERY = 30000;
// settings FarmNet did not answer for are asked again after 5, 10 and 20 s, then every 30 s (owner, 27 Dec 2026: on a slow evening this page
// said in red what the next try would have read). Until CALM is over it says it is still reading
const AGAIN = [5000, 10000, 20000, 30000], CALM = 45000;
// one set of limits for both slopes, told by what the wind makes of a slope now (owner, 28 Dec 2026: no choice between north and south windows)
const SECTOR_NAME = { face: 'Windward windows', ridge: 'Wind along the ridge', lee: 'Leeward windows' }, SHOWN = ['face', 'lee', 'ridge'];
const SLOPE = { S: 'south', N: 'north' };
const TEMP = [15, 35];   // the opening temperature this page offers; FarmNet's own bounds hold too
const TOP = 18;          // m/s at the right end of a sector's bar

let openNow = null;
// getState(): the farm view's last state (its plan and its live numbers); zoneName: the house, null: the first one, with a choice;
// after(): something was sent (the card's word is read again)
export function openRoofWind(fv, getState, zoneName = null, { after } = {}) {
  openNow?.();
  const unit = fv.farm, face = Number(fv.site?.ridge?.northFace ?? NORTH_FACE), ask = (action, args) => askNow(unit, action, args), askOne = (action, args) => askNow(unit, action, args, { counts: false });   // askOne: one of many settings, asked again when it does not come
  // the rose is turned as the greenhouse is drawn on the plan: the north slope to the right, the ridge up and down (the sectors lie
  // square on the house; the dashboard's rose uses the plan's own north, 3° from it)
  const turn = 360 - face;
  const S = { vents: [], src: null, meas: {}, design: null, rules: new Map(), unread: [], caps: null, capsUnread: [], since: 0, tries: 0, turn: 0, live: null, errors: {}, may: null, types: new Map(), read: false };
  let closed = false, house = zoneName, view = null, slope = null, ed = null, base = null, sending = false, dragging = false, said = '', advanced = false;
  const ov = { pos: 50, hours: 1 };
  const timers = [];
  const dirty = () => !!(ed && base && JSON.stringify(ed) !== JSON.stringify(base));
  const d = drawer('Roof windows', unit.name || '', {
    guard: () => (sending ? (toast('Still sending to FarmNet: wait for it to finish', 'warn'), false) : dirty() ? confirmDrawer('Leave without saving?', 'What you changed is not sent to FarmNet.', 'Leave') : true),
    onClose: () => { closed = true; timers.forEach(clearInterval); if (openNow === d.close) openNow = null; },
  });
  openNow = d.close;
  d.box.classList.add('rw-drawer');
  const stamp = el('span', 'hint', 'Reading FarmNet…');
  d.footer.append(stamp);
  d.body.append(el('div', 'hint', 'Reading FarmNet…'));

  // ── reading ────────────────────────────────────────────────────────────────
  const plan = () => getState?.()?.plan || null;
  // one DIY of a window: { v } what FarmNet sent, { fixed } when it is one value and no DIY, { e } when it could not be read
  async function diy(v, block, param) {
    const p = v.m[block]?.get(param);
    if (!p) return v.m.vent || v.m.override ? { fixed: true } : { e: `FarmNet sent no ${param}` };   // a window without that setting: another rule, not an unread one
    return p.DEN !== true ? { fixed: true } : soft(askOne('climate_diy_get', { deviceId: v.devId, funId: Number(v.m[block].fun.id), SR: Number(p.SR) }));
  }
  // rules: a window's storm limits, null when it follows another rule; unread: the windows FarmNet did not answer for (never taken for
  // "another rule": no storm change is sent while one is unknown); caps: the largest opening and its two storm steps
  // the limits of all the windows first, then the steps: asked together they are some 32 reads at once, and on a slow FarmNet the last
  // ones run out of time (27 Dec 2026)
  async function readRules(vents) {
    const out = { rules: new Map(), unread: [] };
    await Promise.all(vents.map(async v => {
      const r = await diy(v, 'storm', 'Storm Wind Speed');
      if (r.e || (!r.fixed && !r.v)) out.unread.push(v.name);
      out.rules.set(v.name, r.v ? stormRule(r.v) : null);
    }));
    return out;
  }
  async function readCaps(vents) {
    const out = { caps: new Map(), unread: [] };
    await Promise.all(vents.map(async v => {
      const c = await diy(v, 'vent', 'Max Position');
      if (c.e || (!c.fixed && !c.v)) out.unread.push(v.name);
      out.caps.set(v.name, c.fixed ? { fixed: true } : c.v ? M.stepsOn(c.v) : null);
    }));
    return out;
  }
  // what is missing, as one word: '' when nothing is. late: missing for longer than CALM
  const noVents = () => !S.vents.length && !!S.errors.windows;
  const missing = () => (S.unread.length || S.capsUnread.length || S.design?.lost || noVents() ? JSON.stringify([S.unread, S.capsUnread, !!S.design?.lost, noVents()]) : '');
  let shown = '';   // what the page last said of it (draw): redrawn when it is no longer so
  const gap = () => missing() + (missing() && late());
  const late = () => !!S.since && Date.now() - S.since >= CALM;
  const noteMissing = () => { if (!missing()) { S.since = 0; S.tries = 0; } else S.since ||= Date.now(); };
  async function readSources() { const src = await soft(sourcesOf(unit)); S.src = src.v || []; S.srcLost = !!src.e; S.meas = M.findMeasures(S.src); }
  // only what is missing is asked again. S.turn: a whole reading (a save's) began or ended meanwhile: its answers hold, not these
  async function fill() {
    const of = names => S.vents.filter(v => names.includes(v.name)), turn = S.turn;
    if (S.unread.length || S.design.lost) {
      if (S.design.lost && S.srcLost) await readSources();
      const [design, r] = await Promise.all([S.design.lost ? readDesign(S.meas) : S.design, readRules(of(S.unread))]);
      if (turn !== S.turn) return;
      r.rules.forEach((x, k) => S.rules.set(k, x));
      Object.assign(S, { design, unread: r.unread });
    }
    if (S.capsUnread.length) { const c = await readCaps(of(S.capsUnread)); if (turn !== S.turn) return; c.caps.forEach((x, k) => S.caps.set(k, x)); S.capsUnread = c.unread; }
  }
  async function readDesign(meas) {
    const roles = ['ridge', 'south', 'north', 'stepsExp', 'stepsRidge', 'stepsShel'], ms = {};
    let lost = !!S.srcLost;   // the list the measures are found in was not read: they are unread, not gone
    await Promise.all(roles.map(async k => { const id = M.measureNo(meas[k]?.id); if (id) { const r = await soft(askOne('custom_measure', { id })); if (r.v) ms[k] = r.v; else lost = true; } }));
    return { ...M.designOf(ms), lost, ids: Object.fromEntries(roles.map(k => [k, M.measureNo(meas[k]?.id)])) };
  }
  function liveIds() {
    const s = S.src || [], P = plan(), ids = new Map();
    const dir = P?.windDir;
    if (dir) ids.set('dir', dir.id ?? dir);
    ['speed2', 'angle2', 'south', 'north', 'ridgeOnlyS', 'ridgeOnlyN'].forEach(k => { if (S.meas[k]) ids.set(k, S.meas[k].id); });
    S.vents.forEach(v => { const x = s.find(q => q.group === 'climate' && q.path[1] === v.name && q.path[2] === 'Status' && q.label === 'Calculated Position'); if (x) ids.set('pos:' + v.name, x.id); });
    return ids;
  }
  async function live() {
    const ids = liveIds(), list = [...new Set(ids.values())].filter(x => typeof x === 'string');
    if (!list.length) return;
    const r = await soft(ask('source_real', { srcId: list.join(',') }));
    S.errors.live = r.e || null;
    if (r.e) return;
    const by = new Map((Array.isArray(r.v) ? r.v : []).map(x => [x.id, x.value]));
    S.live = { at: Date.now(), v: k => { const x = num(by.get(ids.get(k))); return x === null || NO_SENSOR(x) ? null : x; } };
  }
  async function readHistory(minutes) {
    const speed = (plan()?.weather || []).find(r => r[0] === 'Wind')?.[1], dir = plan()?.windDir, a = speed?.id ?? speed, b = dir?.id ?? dir;
    if (typeof a !== 'string' || typeof b !== 'string') return null;
    const h = await ask('source_history', { srcId: [a, b].join(','), startTime: nowLocal(minutes), endTime: nowLocal(0) });
    const order = (h?.idList || []).map(x => x.id), at = id => order.indexOf(id), pick = (r, id) => (at(id) < 0 ? null : val(r[at(id) + 1]));
    return (h?.dataList || []).map(r => ({ speed: pick(r, a), dir: pick(r, b) }));
  }
  // all: the rules and the measures too (at first, and after or just before a change), not only the windows
  // caps: false just before a save, which does not depend on them (16 reads less)
  async function full(all, caps = true) {
    const [vs, may] = await Promise.all([soft(readVents(ask, plan(), S.types)), S.may ? null : soft(mayChange(unit))]);
    if (may) S.may = may.v || null;
    S.errors.windows = vs.e || null;
    if (vs.v) S.vents = vs.v;
    if (S.vents.length && !houses().includes(house)) house = houses()[0] || null;
    if (all || !S.design) {
      S.turn++;
      if (!S.src?.length) await readSources();
      const [design, r] = await Promise.all([readDesign(S.meas), readRules(S.vents)]);
      Object.assign(S, { design, rules: r.rules, unread: r.unread });
      if (caps) { const c = await readCaps(S.vents); Object.assign(S, { caps: c.caps, capsUnread: c.unread }); }
      S.turn++;
    } else {
      // windows that came only now (their list was not read at first): their limits and steps are still to read
      S.vents.forEach(({ name }) => { if (!S.rules.has(name) && !S.unread.includes(name)) S.unread.push(name); if (S.caps && !S.caps.has(name) && !S.capsUnread.includes(name)) S.capsUnread.push(name); });
      if (missing()) await fill();
    }
    noteMissing();
    S.read = true;
  }

  // ── what it shows ──────────────────────────────────────────────────────────
  const houses = () => [...new Set(S.vents.map(v => v.zone))];
  const mine = () => S.vents.filter(v => v.zone === house);
  const air = () => { const s = getState?.(), z = s?.plan?.zones?.find(x => x.fn === house), b = s?.plan?.bays?.find(x => x.zone === z && x.sensors?.some(q => q.t)); const q = b?.sensors.find(x => x.t); return q ? s.v(q.t) : null; };
  // the storm rule of every window on the three-part logic; the rest is said and left alone
  const ruled = () => S.vents.map(v => ({ ...v, lim: M.limitsOf(S.rules.get(v.name) || null) })).filter(v => v.lim.logic === 'new');
  function liveSettings() {
    const ws = ruled(), D = S.design || {};
    const c = M.commonOf(ws.map(w => ({ name: w.name, v: [w.lim.wind, w.lim.ridge, w.lim.calm] })));
    return { w: D.w ?? null, minWind: D.minWind ?? null, hold: D.hold ?? null, steps: { ...D.steps }, wind: c.v?.[0] ?? null, ridge: c.v?.[1] ?? null, calm: c.v?.[2] ?? null, release: 600, odd: c.odd };
  }
  function restart() {
    const s = M.simpleOf(liveSettings()), t = M.commonOf(mine().filter(v => v.temp !== null).map(v => ({ name: v.name, v: v.temp })));
    base = { t: t.v, w: s?.w ?? null, z: s?.z ?? null };
    ed = structuredClone(base);
  }
  const mode = () => wordOf(mine(), air());
  function wind() {
    const v = k => (S.live ? S.live.v(k) : null), a2 = v('angle2'), dir = v('dir');
    // the 2-minute angle is folded on the north slope's way (0–180): put back on the side of the ridge the vane shows
    const one = a2 === null ? null : (face + a2) % 360, two = a2 === null ? null : (face - a2 + 360) % 360;
    return { speed: v('speed2'), a2, bearing: a2 === null ? dir : dir === null || angDist(dir, one) <= angDist(dir, two) ? one : two };
  }
  // the wind's angle off the north face, 0–180: the 2-minute mean, else the vane
  const offNorth = () => { const w = wind(); return w.a2 !== null ? w.a2 : w.bearing === null ? null : angDist(w.bearing, face); };
  // slope: the windward one, held while the wind is in FarmNet's ridge sector so that the picture does not turn to and fro; null: no direction read yet
  function turnTo() { const a = offNorth(), z = a === null ? null : M.zoneOf(a, base?.w ?? 10); if (z !== null) slope = z !== 'R' ? z : slope || (a <= 90 ? 'N' : 'S'); }
  // the limit each slope follows on FarmNet NOW, { S, N } of 'face' | 'ridge' | 'lee': from its own signals (they carry the minimum wind and the minutes a
  // side is held), else from the wind and the angle FarmNet holds — never the angle being changed here. null: not known
  const LIMIT = { exposed: 'face', ridge: 'ridge', sheltered: 'lee' };
  function follows() {
    const w = wind(), a = offNorth(), v = k => (S.live ? S.live.v(k) : null), of = sl => {
      const side = v(sl === 'S' ? 'south' : 'north'), ridge = v(sl === 'S' ? 'ridgeOnlyS' : 'ridgeOnlyN');
      if (side !== null && ridge !== null) return LIMIT[M.sectorOf(sl, { side: side > 0, ridge: ridge > 0 })];
      return a === null || w.speed === null || base?.w == null ? null : LIMIT[M.sectorFromWind(sl, M.zoneOf(a, base.w), w.speed, liveSettings().minWind)];
    };
    const r = { S: of('S'), N: of('N') };
    return r.S && r.N ? r : null;
  }
  const lee = () => (slope === 'S' ? 'N' : 'S');
  const canStorm = () => can('vent_storm_set') && can('wind_zone_set') && ed?.z && !S.unread.length && !S.design?.lost;
  const other = () => S.vents.filter(v => !S.unread.includes(v.name) && !ruled().some(r => r.name === v.name));   // on another rule: left alone
  const lims = v => `${n1(v.lim.wind)} / ${n1(v.lim.ridge)} / ${n1(v.lim.calm)}`;
  // nothing is sent through a farmnet function older than this page (vent_off_set came with the side check and the storm code)
  const can = a => !!(S.may?.may && S.may.actions?.vent_off_set && S.may.actions[a]);

  // ── drawing ────────────────────────────────────────────────────────────────
  let nowBox = null, rose = null, marks = [];
  const btn = (text, f, cls, on) => { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; if (f) b.dataset.f = f; b.onclick = on; return b; };
  function draw() {
    if (closed) return;
    const top = d.body.scrollTop, had = document.activeElement?.dataset?.f, nodes = [];
    marks = []; rose = null; shown = gap(); turnTo();
    if (noVents() && !late()) { d.body.replaceChildren(el('div', 'note', 'FarmNet is slow: still reading the windows, trying again…')); return; }
    // one line for one reason, however many readings it stopped
    const why = new Map();
    Object.entries(S.errors).forEach(([k, e]) => { if (e) why.set(e, [...(why.get(e) || []), k]); });
    why.forEach((ks, e) => nodes.push(el('div', 'note bad', `FarmNet (${ks.join(', ')}): ${e}`)));
    if (!S.vents.length) { d.body.replaceChildren(...nodes, el('div', 'note', S.errors.windows ? 'The windows could not be read. FarmNet is asked again every 30 s.' : 'FarmNet has no roof window on this farm.')); return; }
    const m = mode();
    if (!view) view = m.mode === 'over' ? 'O' : m.mode === 'off' ? 'X' : 'A';
    const head = el('div', 'rw-head'), names = el('div');
    names.append(el('h3', null, house), el('div', 'hint', `${mine().length} roof window${mine().length > 1 ? 's' : ''}, all together`));
    head.append(names, el('div', 'spacer'), el('span', 'rw-word is-' + m.mode + (m.hot ? ' is-hot' : ''), m.text));
    if (!zoneName && houses().length > 1) {
      const row = el('div', 'rw-chips');
      houses().forEach(h => { const b = btn(h, 'h:' + h, 'rw-chip', async () => { if (h === house || (dirty() && !(await confirmDrawer('Leave without saving?', 'What you changed is not sent to FarmNet.', 'Leave')))) return; house = h; view = null; restart(); draw(); }); b.setAttribute('aria-pressed', h === house); row.append(b); });
      nodes.push(row);
    }
    const sw = el('div', 'rw-switch'); sw.setAttribute('role', 'group'); sw.setAttribute('aria-label', 'Auto, override or off');
    [['A', 'Auto'], ['O', 'Override'], ['X', 'Off']].forEach(([k, t]) => { const b = btn(t, 'v:' + k, 'is-' + k, () => { view = k; said = ''; draw(); }); b.setAttribute('aria-pressed', view === k); sw.append(b); });
    nowBox = el('div', 'rw-now');
    nodes.push(head, sw, el('div', 'hint', 'Storm protection stays on in all three.'), nowBox);
    if (m.mode === 'mixed') nodes.push(el('div', 'note warn', 'The windows of this house are not all on the same: ' + mine().map(v => `${v.name} ${v.over ? 'override' : v.off ? 'off' : 'auto'}`).join(', ') + '.'));
    if (m.hot) nodes.push(el('div', 'note bad', `The windows are Off and it is ${n1(air())} °C inside.`));
    if (S.may?.may && !S.may.actions?.vent_off_set) nodes.push(el('div', 'note warn', 'To read only for now: changing needs the new version of the farmnet function.'));
    nodes.push(...stepsNotes());
    if (S.may && !S.may.may) nodes.push(el('div', 'hint', 'To read. The farm\'s Admin and Farm manager change it.'));
    nodes.push(view === 'A' ? autoPart(m) : view === 'O' ? overPart(m) : offPart(m));
    d.body.replaceChildren(...nodes);
    d.body.scrollTop = top;
    if (had) d.body.querySelector(`[data-f="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
    paintNow();
  }

  // the two storm steps (75 and 50 %) of a window that is not Off: switched off, or gone, they protect nothing. The whole roof is told
  function stepsNotes() {
    const out = [], cap = v => S.caps?.get(v.name), names = ws => ws.map(v => v.name).join(', ');
    const off = S.vents.filter(v => cap(v)?.on === false && cap(v).open > 0), fixed = S.vents.filter(v => cap(v)?.fixed), lost = S.vents.filter(v => S.caps && !cap(v));
    if (off.length) {
      const n = el('div', 'note bad rw-row'); n.append(el('span', null, `${names(off)}: the 75 and 50 % storm steps are switched off on FarmNet.`), el('div', 'spacer'));
      if (can('vent_off_set')) { const b = btn('Switch them on', 'steps', 'btn-primary', () => stepsBack(off)); b.disabled = sending; n.append(b); }
      out.push(n);
    }
    if (fixed.length) out.push(el('div', 'note bad', `${names(fixed)}: the largest opening is one fixed value on FarmNet, without the 75 and 50 % storm steps. It is put right on FarmNet.`));
    const odd = lost.filter(v => !S.capsUnread.includes(v.name)), ask = lost.filter(v => S.capsUnread.includes(v.name));
    if (odd.length) out.push(el('div', 'note warn', `${names(odd)}: the 75 and 50 % storm steps are not as this page knows them on FarmNet.`));
    if (ask.length && late()) out.push(el('div', 'note warn', `${names(ask)}: the 75 and 50 % storm steps could not be read. FarmNet is asked again every 30 s.`));
    // one quiet line for all that is still on its way; the windows' own protection runs on FarmNet, read here or not
    if (missing() && !late()) {
      const n = new Set([...S.unread, ...S.capsUnread]).size;
      out.push(el('div', 'note', `FarmNet is slow: still reading ${n ? `the storm settings of ${n} of ${S.vents.length} windows` : 'the wind measures'}, trying again…`));
    }
    return out;
  }
  async function stepsBack(ws) {
    if (noSide(ws)) return;
    if (await ask1('Switch the storm steps on again?', `${ws.map(v => v.name).join(', ')} go to 75 and 50 % again as the wind rises.${ws.some(v => S.caps.get(v.name).open !== 100) ? ` Their largest opening in low wind becomes 100 % (now ${ws.map(v => `${v.name} ${n1(S.caps.get(v.name).open)} %`).join(', ')}): they may open MORE than now.` : ''}`, 'Switch them on', ws.some(v => S.caps.get(v.name).open !== 100))) await sequence('Storm steps', ws.map(v => ({ label: v.name, cmd: 'vent_off_set', args: { ...ids(v), side: v.side, changes: { off: false } } })));
  }

  // what changes by itself every 5 s: the two slopes, the arrow and the sector the wind is in. Never the fields under somebody's hand
  function paintNow() {
    if (closed || !nowBox) return;
    const w = wind();
    if (!dragging) turnTo();
    const at = marks.length ? follows() : null, low = w.speed !== null && w.speed <= (liveSettings().minWind ?? 0);
    // how one slope of this house stands, and why
    const slopeNow = sl => {
      const ws = mine().filter(v => v.side === sl), pos = ws.map(v => S.live?.v('pos:' + v.name) ?? null).filter(x => x !== null).map(Math.round);
      if (!ws.length) return null;
      const lo = Math.min(...pos), hi = Math.max(...pos), why = M.whyOf(ws.find(v => v.storm) || ws[0], w.speed);
      return { why, who: `${ws.length} ${SLOPE[sl]} window${ws.length > 1 ? 's' : ''}`, is: !pos.length ? '—' : hi === 0 ? 'Closed' : lo === hi ? `${hi} % open` : `${lo}–${hi} % open` };
    };
    // held closed by the storm protection: the lock of the Overview's windows, no colour of its own
    const isNow = x => { const b = el('b', null, x.is); if (x.why.kind === 'storm') { const g = sv('svg', { viewBox: '-6 -7 12 13', 'aria-hidden': 'true' }, 'rw-lock'); g.append(sv('path', { d: M.LOCK })); b.prepend(g); } return b; };
    // each slope is told once: with the limit it follows now, or in two boxes when there is no such place (Override, Off, no wind read)
    nowBox.replaceChildren(...(at ? [] : ['S', 'N'].map(slopeNow).filter(Boolean).map(x => { const b = el('div', 'is-' + x.why.kind); b.append(el('span', 'hint', x.who), isNow(x), el('span', 'hint', x.why.text)); return b; })));
    if (rose && !dragging) paintRose();
    marks.forEach(([k, n]) => {
      let here = at ? [slope || 'N', lee()].filter(sl => at[sl] === k).map(slopeNow).filter(Boolean) : [];
      if (here.length === 2 && here[0].is === here[1].is && here[0].why.text === here[1].why.text) here = [{ ...here[0], who: `${mine().length} windows, both slopes,` }];
      n.replaceChildren(...(here.length ? here.map(x => { const r = el('div', 'is-' + x.why.kind); r.append(`${x.who} now: `, isNow(x), `, ${x.why.text}`); return r; }) : [el('div', null, !at ? '' : k === 'face' && low ? `Not now: the wind is under ${n1(liveSettings().minWind)} m/s` : k !== 'ridge' && at.S === 'ridge' && at.N === 'ridge' ? 'Not now: the wind is along the ridge' : 'Not now')]));
    });
    stamp.textContent = S.live ? `Read ${fmtTime(new Date(S.live.at))}` : 'The live numbers are not read yet';
  }

  // ── Auto ───────────────────────────────────────────────────────────────────
  function autoPart(m) {
    const box = el('div', 'rw-part');
    if (m.mode !== 'auto' && can('vent_off_set')) {
      const n = el('div', 'note warn rw-row'); n.append(el('span', null, m.mode === 'off' ? 'These windows are Off now.' : m.mode === 'over' ? 'An override is running now.' : 'Not every window is on Auto.'), el('div', 'spacer'), btn('Back to Auto', 'back', 'btn-primary', backToAuto));
      box.append(n);
    }
    const temp = el('section', 'rw-sec rw-row'), t0 = el('div'), a = air();
    t0.append(el('h4', null, 'Opening temperature'), el('div', 'hint', a === null ? 'Air not read' : `Air now ${n1(a)} °C`));
    const fixed = mine().some(v => v.m.vent?.get('Ventilation Temp')?.DEN === true), mayT = can('climate_set') && !fixed && ed.t !== null;
    const setT = x => { ed.t = Math.max(TEMP[0], Math.min(TEMP[1], x)); said = ''; draw(); };
    temp.append(t0, el('div', 'spacer'), stepper(ed.t === null ? '—' : fmtNum(ed.t, 1) + ' °C', 't', mayT, () => setT(Math.ceil(ed.t * 2 - 1e-9) / 2 - 0.5), () => setT(Math.floor(ed.t * 2 + 1e-9) / 2 + 0.5), 'Opening temperature', 'rw-bigstep'));
    box.append(temp);
    if (fixed) box.append(el('div', 'hint', 'The opening temperature follows periods of the day: it is changed on FarmNet.'));
    const oddT = M.commonOf(mine().map(v => ({ name: v.name, v: v.temp }))).odd;
    if (oddT.length) box.append(el('div', 'note warn', `${oddT.join(', ')} open at another temperature. Saving a new one sets them all.`));
    box.append(stormPart(), advancedPart(), footer());
    return box;
  }
  function stepper(text, f, on, less, more, label, cls) {
    const s = el('div', 'rw-stepper' + (cls ? ' ' + cls : '')), a = btn('−', f + '-', '', less), b = btn('+', f + '+', '', more);
    a.setAttribute('aria-label', `${label}, lower`); b.setAttribute('aria-label', `${label}, higher`);
    a.disabled = !on || !less; b.disabled = !on || !more;
    s.append(a, el('b', null, text), b);
    return s;
  }
  function stormPart() {
    const box = el('section', 'rw-sec'), h = el('div', 'rw-row');
    h.append(el('h4', null, 'Storm protection'), el('span', 'hint', `the whole roof: ${houses().join(', ')}`));
    box.append(h);
    const left = other(), L = liveSettings();
    const gone = [...(S.unread.length ? [`${S.unread.join(', ')}: the storm limits could not be read.`] : []), ...(S.design?.lost ? ['The wind measures could not be read.'] : [])];
    if (gone.length && late()) box.append(el('div', 'note bad', `${gone.join(' ')} FarmNet goes on with its own; they cannot be changed here until they are read. Asked again every 30 s.`));
    if (S.design?.problems?.length && !S.design.lost) box.append(el('div', 'note warn', `The wind measures on FarmNet are not as this page sets them: ${S.design.problems.join('; ')}.`));
    if (canStorm()) M.settingsChecks(L, L).warn.filter(t => t.startsWith('Cap steps')).forEach(t => box.append(el('div', 'note warn', t + '. Press − or + in that sector and save: the steps follow.')));
    if (!ed.z) {
      if (!gone.length) box.append(el('div', 'note warn', 'FarmNet holds another storm rule than the one known here: nothing is changed from this page.'));
      else if (!late()) box.append(el('div', 'hint', 'Reading the storm limits…'));
      return box;
    }
    if (left.length) box.append(el('div', 'note warn', `${left.map(v => v.name).join(', ')} follow another rule on FarmNet and are left as they are.`));
    if (L.odd.length) {
      const n = el('div', 'note warn rw-row');
      n.append(el('span', null, `${ruled().filter(v => L.odd.includes(v.name)).map(v => `${v.name} ${lims(v)}`).join(', ')} m/s: not the ${n1(L.wind)} / ${n1(L.ridge)} / ${n1(L.calm)} of the others.`), el('div', 'spacer'));
      if (canStorm() && !dirty()) { const b = tagCmd(btn('Set them like the others', 'alike', '', () => saveAll(true)), 'vent_storm_set'); b.disabled = sending; n.append(b); }
      box.append(n);
    }
    rose = sv('svg', { viewBox: '12 24 376 352', role: 'group', 'aria-label': 'Wind rose, turned like the greenhouse on the plan' }, 'rw-rose');
    const cap = el('div', 'hint rw-cap');
    box.append(rose, cap);
    paintRose();
    SHOWN.forEach(k => box.append(sectorPart(k)));
    return box;
  }

  const C = 200, K = 8.6, RIM = 17.5 * K;
  const at = (b, r) => { const a = (turn + b) * Math.PI / 180; return [C + Math.cos(a) * r, C + Math.sin(a) * r]; };
  const wedge = (a, b, r) => { const [x, y] = at(a, r), [u, w] = at(b, r); return `M${C} ${C}L${x.toFixed(1)} ${y.toFixed(1)}A${r} ${r} 0 ${((b - a) % 360 + 360) % 360 > 180 ? 1 : 0} 1 ${u.toFixed(1)} ${w.toFixed(1)}Z`; };
  function paintRose() {
    const fc = slope === 'S' ? face + 180 : face, side = slope === 'S' ? -1 : 1, half = 90 - ed.w, focus = document.activeElement?.classList?.contains('rw-knob'), out = [];
    [['face', fc - half, fc + half], ['ridge', fc + half, fc + 180 - half], ['lee', fc + 180 - half, fc + 180 + half], ['ridge', fc + 180 + half, fc + 360 - half]].forEach(([k, a, b]) => {
      out.push(sv('path', { d: wedge(a, b, ed.z[k].shut * K), opacity: 0.32 }, 'rw-c-' + k), sv('path', { d: wedge(a, b, ed.z[k].full * K), opacity: 0.85 }, 'rw-c-' + k));
    });
    out.push(sv('circle', { cx: C, cy: C, r: RIM }, 'rw-rim'));
    [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, b]) => { const [x, y] = at(b, 172); out.push(Object.assign(sv('text', { x: x.toFixed(1), y: (y + 5).toFixed(1), 'text-anchor': 'middle' }, 'rw-cp'), { textContent: t })); });
    // the house as on the plan: its bays side by side, on each its south slope (left) and its north one (right), in the colour of what the wind makes of it
    out.push(sv('rect', { x: 174, y: 186, width: 52, height: 28, rx: 2 }, 'rw-house'));
    // the Overview's rule (strongSide); the limits not known: the side the wind blows on
    const now = follows(), strong = now ? M.strongSide([...['S', 'N'].filter(sl => now[sl] === 'face'), ...(now.S === 'ridge' || now.N === 'ridge' ? ['R'] : [])]) : slope;
    for (let i = 0; i < 8; i++) [['S', 0.8], ['N', 3.4]].forEach(([sl, x]) => out.push(sv('rect', { x: (174 + 6.5 * i + x).toFixed(1), y: 189, width: 2.4, height: 22 }, 'rw-c-' + (strong === null || sl === strong ? 'face' : 'lee'))));
    const w = wind();
    if (w.bearing !== null && w.speed !== null) {
      const [x1, y1] = at(w.bearing, 184), [x2, y2] = at(w.bearing, Math.min(w.speed, 17) * K + 9), a = (turn + w.bearing + 180) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), f = x => x.toFixed(1);
      out.push(sv('path', { d: `M${f(x1)} ${f(y1)}L${f(x2 - c * 10)} ${f(y2 - s * 10)}` }, 'rw-arrow'), sv('path', { d: `M${f(x2)} ${f(y2)}L${f(x2 - c * 17 - s * 9)} ${f(y2 - s * 17 + c * 9)}L${f(x2 - c * 17 + s * 9)} ${f(y2 - s * 17 - c * 9)}Z` }, 'rw-tip'));
    }
    // the two limits, each on its own side of the house: windward clear of the arrow, leeward in the middle of its sector
    const up = w.bearing !== null && Math.sin((turn + w.bearing) * Math.PI / 180) > 0 ? -1 : 1;
    // with both slopes on the ridge's limit, that one alone, on the side the wind does not come from
    const ridge = now && now.S === 'ridge' && now.N === 'ridge';
    (ridge ? [['ridge', C, C + up * 98]] : [['face', C + side * 88, C + up * 50], ['lee', C - side * 88, C]]).forEach(([k, x, y]) => {
      const sl = slope === null || ridge ? '' : k === 'face' ? slope : lee(), tx = (dy, cls, text) => Object.assign(sv('text', { x, y: y + dy, 'text-anchor': 'middle' }, cls), { textContent: text });
      out.push(sv('rect', { x: x - 52, y: y - 20, width: 104, height: 40, rx: 8 }, 'rw-pill'), tx(-4, 'rw-pill-t', `${{ face: 'Windward', lee: 'Leeward', ridge: 'Both slopes' }[k]}${sl && ' ' + sl}`), tx(12, 'rw-pill-s', `closed above ${n1(ed.z[k].shut)}`));
    });
    // the point to drag keeps its place on the north side whichever way the wind blows
    [face - half, face + 180 - half, face + 180 + half].forEach(b => { const [x, y] = at(b, RIM); out.push(sv('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 5 }, 'rw-follow')); });
    const [kx, ky] = at(face + half, RIM);
    if (canStorm()) {
      const knob = sv('circle', { cx: kx.toFixed(1), cy: ky.toFixed(1), r: 15, tabindex: 0, role: 'slider', 'aria-label': 'Angle of the ridge sector', 'aria-valuemin': M.BOUNDS.w[0], 'aria-valuemax': M.BOUNDS.w[1], 'aria-valuenow': ed.w, 'aria-valuetext': `${ed.w} degrees either side of the ridge` }, 'rw-knob');
      knob.addEventListener('pointerdown', e => { dragging = true; rose.setPointerCapture(e.pointerId); e.preventDefault(); });
      knob.addEventListener('keydown', e => { const s = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (s) { e.preventDefault(); setW(ed.w + s); draw(); rose?.querySelector('.rw-knob')?.focus({ preventScroll: true }); } });
      out.push(knob);
    } else out.push(sv('circle', { cx: kx.toFixed(1), cy: ky.toFixed(1), r: 5 }, 'rw-follow'));
    rose.onpointermove = e => {
      if (!dragging) return;
      const r = rose.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 376 + 12 - C, y = (e.clientY - r.top) / r.height * 352 + 24 - C, b = (Math.atan2(y, x) * 180 / Math.PI - turn + 720) % 360;
      setW(90 - Math.min(angDist(b, face), angDist(b, (face + 180) % 360)));
      paintRose();
    };
    rose.onpointerup = rose.onpointercancel = () => { if (dragging) { dragging = false; draw(); } };
    rose.replaceChildren(...out);
    if (focus) rose.querySelector('.rw-knob')?.focus({ preventScroll: true });
    const cap = rose.nextSibling;
    rose.setAttribute('aria-label', `The storm limits round the greenhouse: windward windows closed above ${n1(ed.z.face.shut)} m/s, leeward above ${n1(ed.z.lee.shut)}, along the ridge above ${n1(ed.z.ridge.shut)}`);
    if (cap) cap.textContent = `${w.speed === null ? 'Wind not read' : `Wind ${n1(w.speed)} m/s${w.bearing === null ? '' : ` from ${pointOf(w.bearing)}`}${w.a2 === null ? '' : ', average of 2 min'}`}. Ridge sector ±${n1(ed.w)}°${canStorm() ? ': drag the blue point.' : '.'}${now && slope && now[lee()] === 'face' ? ` The ${SLOPE[lee()]} windows still have the windward limit for some minutes: the wind has just turned.` : ''}`;
  }
  const setW = x => { ed.w = Math.max(M.BOUNDS.w[0], Math.min(M.BOUNDS.w[1], Math.round(x))); said = ''; };

  function sectorPart(k) {
    const q = ed.z[k], box = el('div', 'rw-sector'), h = el('div', 'rw-row'), here = el('div', 'rw-state');
    h.append(el('i', 'rw-swatch rw-b-' + k), el('b', null, SECTOR_NAME[k]), ...(k === 'ridge' ? [el('span', 'hint', 'both slopes')] : []));
    marks.push([k, here]);
    const bar = el('div', 'rw-bar'), lab = el('div', 'rw-lab');
    const bands = M.bandsOf(q);
    bands.forEach(([a, b, p], j) => {
      const i = el('i', `rw-b-${k} is-${p}`, b - a >= 1.4 ? `${p} %` : b - a >= 0.9 ? String(p) : '');   // a sliver: only in the bar's description
      i.style.width = `${(b - a) / TOP * 100}%`; bar.append(i);
      if (bands[j + 1] && bands[j + 1][1] - b < 0.9) return;   // its number would lie on the next one
      const t = el('span', null, n1(b)); t.style.left = `${b / TOP * 100}%`; lab.append(t);
    });
    bar.append(el('i', 'is-shut', 'closed'));
    bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', M.bandsOf(q).map(([a, b, p]) => `${p} % from ${n1(a)} to ${n1(b)} m/s`).join(', ') + `, closed above ${n1(q.shut)} m/s`);
    const set = el('div', 'rw-set'), on = canStorm();
    [['full', 'Fully open to'], ['shut', 'Closed above']].forEach(([key, t]) => {
      const go = s => { const x = M.nudge(q, key, s, base.z[k]); return x ? () => { ed.z[k] = x; said = ''; draw(); } : null; };
      const f = el('div', 'rw-row'); f.append(el('span', null, t), stepper(n1(q[key]), `${k}.${key}`, on, go(-1), go(1), `${SECTOR_NAME[k]}, ${t.toLowerCase()}`), el('span', 'hint', 'm/s')); set.append(f);
    });
    box.append(h, here, bar, lab, set);
    return box;
  }

  function advancedPart() {
    const box = el('details', 'rw-adv'), tb = el('table', 'rw-table'), hd = el('tr');
    box.open = advanced; box.ontoggle = () => { advanced = box.open; };
    box.append(el('summary', null, 'Advanced, window by window'));
    ['Window', 'Opens at', 'P / I', 'Fastest move', 'After a storm', ''].forEach(t => hd.append(el('th', null, t)));
    tb.append(hd);
    mine().forEach(v => {
      const g = k => v.m.vent?.n(k) ?? null, tr = el('tr');
      [v.name, `${n1(v.temp)} °C`, `${n1(g('Ventilation P'))} / ${n1(g('Ventilation I'))}`, `${n1(g(/^max\.? increment/i))} %/min`, v.release === null ? '—' : M.hoursOf(v.release)].forEach(t => tr.append(el('td', null, t)));
      const td = el('td');
      if (can('climate_set')) td.append(btn('Change…', 'w:' + v.name, 'btn-sm', () => changeOne(v)));
      tr.append(td); tb.append(tr);
    });
    box.append(tb, el('div', 'hint', `Whole roof, set on FarmNet: a slope keeps the windward limit for ${S.design?.hold == null ? '—' : M.hoursOf(S.design.hold)} after the wind turned away.`));
    return box;
  }
  async function changeOne(v) {
    const { openVentEdit } = await import('./ventedit.js');
    const fresh = async () => { const vs = await readVents(ask, plan(), S.types, v.zone), x = vs.find(y => y.name === v.name); if (!x) throw new Error(`FarmNet sent no settings for ${v.name}`); const m = Object.assign(x.m, { ghId: x.ghId, typeId: x.typeId }), r = await diy(x, 'storm', 'Storm Wind Speed'); return { m, rule: r.v ? stormRule(r.v) : null, ruleErr: r.e || null, face }; };
    openVentEdit(unit, { name: v.name, label: v.label, zone: v.zone, side: v.side }, fresh, { storm: can('vent_storm_set'), side: false, after: () => again(false) });
  }

  // what is changed, in words
  function changes() {
    const out = [];
    if (ed.t !== base.t) out.push(`Opening temperature ${n1(base.t)} → ${n1(ed.t)} °C (${house})`);
    if (ed.z && ed.w !== base.w) out.push(`Ridge sector ±${n1(base.w)} → ±${n1(ed.w)}°`);
    if (ed.z) M.SECTORS.forEach(k => { const a = base.z[k], b = ed.z[k]; if (a.full !== b.full) out.push(`${SECTOR_NAME[k]}: fully open to ${n1(a.full)} → ${n1(b.full)} m/s`); if (a.shut !== b.shut) out.push(`${SECTOR_NAME[k]}: closed above ${n1(a.shut)} → ${n1(b.shut)} m/s`); if (a.full === b.full && a.shut === b.shut && a.mid !== b.mid) out.push(`${SECTOR_NAME[k]}: 75 % to ${n1(a.mid)} → ${n1(b.mid)} m/s`); });   // alone only after a save that stopped before the wind sectors
    return out;
  }
  const stormTouched = () => !!ed.z && (ed.w !== base.w || JSON.stringify(ed.z) !== JSON.stringify(base.z));
  function footer() {
    const f = el('div', 'rw-foot'), list = changes(), st = stormTouched(), wrong = st && canStorm() ? M.simpleWrong(ed, liveSettings()) : [];   // half read: nothing to compare with, and Save is off
    const box = el('div', 'rw-say');
    wrong.forEach(t => box.append(el('div', 'note bad', t)));
    if (list.length && said) box.append(saidBox());
    if (list.length) box.append(el('div', 'hint', 'Changes: ' + list.join(' · ')));
    else box.append(saidBox('No change yet.'));
    f.append(box);
    if (!S.may?.may || !list.length) return f;
    if (list.length) f.append(btn('Undo', 'undo', '', () => { ed = structuredClone(base); said = ''; draw(); }));
    const save = tagCmd(btn(sending ? 'Sending…' : st ? 'Save with my code' : 'Save', 'save', 'btn-primary', saveAll), st ? 'vent_storm_set' : 'climate_set');
    save.disabled = sending || wrong.length > 0 || (st && !canStorm());
    f.append(save);
    return f;
  }

  // ── sending ────────────────────────────────────────────────────────────────
  // what the page has to say, red when it stopped before the end
  const saidBox = rest => el('div', said && /^(Stopped|Not sent|The storm protection could not)/.test(said) ? 'note bad rw-say' : 'hint rw-say', said || rest || '');
  // one command after the other, each read back by the farmnet function; stops at the first that is refused or not confirmed
  async function sequence(title, steps, stormBox) {
    sending = true; draw();
    const done = [], stop = (step, why) => {
      const rest = steps.slice(done.length + 1).map(x => x.label);
      said = `Stopped at ${step.label}: ${why} Done before it: ${done.join(', ') || 'nothing'}.${rest.length ? ` NOT done: ${rest.join(', ')}.` : ''}${step.risk ? ' ' + step.risk : ''}`;
      toast(`Stopped at ${step.label}: ${why}`, 'bad'); return false;
    };
    try {
      for (const s of steps) {
        said = `${title}: ${done.length + 1} of ${steps.length}, ${s.label}…`; draw();
        let r;
        try { r = await runCommand(s.cmd, s.args, { ctx: { farm: unit, ...(stormBox ? { stormBox } : {}) } }); } catch (e) { return stop(s, `${String(e.message || e).replace(/[.\s]*$/, '')}.`); }
        if (r?.warning) return stop(s, `sent, but ${String(r.warning).replace(/[.\s]*$/, '')}.`);
        done.push(s.label);
      }
      said = `${title}: done, and read back on FarmNet.`; toast(said, 'ok');
      return true;
    } finally { sending = false; await again(true); after?.(); }
  }
  async function again(all) { await full(all); await live(); if (closed) return; if (all || !dirty()) restart(); draw(); }
  const ids = v => ({ ghId: v.ghId, typeId: v.typeId, devId: v.devId });
  const noSide = ws => { const x = ws.filter(v => !v.side).map(v => v.name); if (x.length) toast(`The farm's plan does not say which slope ${x.join(', ')} is on: nothing is sent`, 'bad'); return x.length > 0; };

  // what a save is based on: the common values and every window's own limits, so that a change of one of them on FarmNet is seen too
  const seen = () => JSON.stringify([base, ruled().map(v => [v.name, v.side, lims(v)]).sort(), other().map(v => v.name).sort()]);
  // alike: no value changed, only the windows that differ get the limits of the others
  async function saveAll(alike) {
    alike = alike === true;
    if (sending) return;
    const want = structuredClone(ed), base0 = base, was = seen(), storm = alike || stormTouched(), list = changes(), steps = [];
    sending = true; said = 'Reading FarmNet again…'; draw();
    // read again just before: somebody may have changed it on FarmNet since the page was opened
    try { await full(true, false); } finally { sending = false; }
    if (closed) return;
    restart();
    if (storm && !S.errors.windows && (S.unread.length || S.design?.lost)) { ed = want; base = base0; said = `The storm protection could not be read whole (${S.unread.join(', ') || 'the wind measures'}): nothing was sent.`; toast(said, 'bad'); draw(); return; }
    if (S.errors.windows || seen() !== was) { said = S.errors.windows ? 'FarmNet could not be read again: nothing was sent.' : 'FarmNet changed since this page was opened: nothing was sent. These are its values now.'; toast(said, 'bad'); draw(); return; }
    ed = want;
    if (ed.t !== base.t) {
      const set = v => ({ funId: Number(v.m.vent.fun.id), devId: v.devId, param: 'Ventilation Temp', value: ed.t }), ws = mine().filter(v => v.temp !== ed.t && v.m.vent), one = ws[0];
      if (one) steps.push({ label: `${one.name} temperature`, cmd: 'climate_set', args: { ghId: one.ghId, typeId: one.typeId, changes: [set(one)] } });
      if (ws.length > 1) steps.push({ label: `the other ${ws.length - 1} temperatures`, cmd: 'climate_set', args: { ghId: one.ghId, typeId: one.typeId, changes: ws.slice(1).map(set) } });
    }
    let proof = '', harder = false;
    if (storm) {
      const L = liveSettings(), D = M.designFrom(ed, L), diff = M.settingsDiff(L, D), ck = M.settingsChecks(D, L);
      const ws = ruled().filter(v => v.lim.wind !== D.wind || v.lim.ridge !== D.ridge || v.lim.calm !== D.calm);
      if (ck.bad.length) { said = ck.bad.join(' '); toast(said, 'bad'); draw(); return; }
      if (noSide(ws)) { draw(); return; }
      if (S.design.problems.length && diff.zone) { said = 'The wind measures on FarmNet are not as this page sets them: put them right on FarmNet first.'; toast(said, 'bad'); draw(); return; }
      // a window that differs now is named with its own limits: the checks above and the replay below start from the others'
      const apart = ws.filter(v => v.lim.wind !== L.wind || v.lim.ridge !== L.ridge || v.lim.calm !== L.calm), looser = v => D.wind > v.lim.wind || D.ridge > v.lim.ridge || D.calm > v.lim.calm;
      apart.forEach(v => list.push(`${v.name}: ${lims(v)} → ${n1(D.wind)} / ${n1(D.ridge)} / ${n1(D.calm)} m/s${looser(v) ? ' (open in MORE wind than now)' : ''}`));
      harder = ck.warn.length > 0 || apart.some(looser);
      said = 'Trying it on the wind of the last 24 hours…'; sending = true; draw();
      const r = await soft(tryIt(L, D));
      sending = false;
      if (closed) return;
      if (r.v?.broken.length) { said = `Not sent: on the wind of the last 24 hours it breaks a safety rule (${r.v.broken.join('; ')}).`; toast(said, 'bad'); draw(); return; }
      proof = r.v ? `\n\nOn the wind of the last 24 hours: ${r.v.text}. No safety rule broken.` : `\n\nNOT tried on the last 24 hours of wind: ${r.e || 'they could not be read'}.`;
      ck.warn.forEach(t => { proof += '\n' + t; });
      ws.forEach(v => steps.push({ label: v.name, cmd: 'vent_storm_set', args: { ...ids(v), side: v.side, changes: { wind: D.wind, ridge: D.ridge, calm: D.calm } } }));
      if (diff.zone) steps.push({ label: 'the wind sectors', cmd: 'wind_zone_set', args: { ids: Object.fromEntries(Object.entries(S.design.ids).filter(([, x]) => x)), changes: diff.zone } });
    }
    said = ''; draw();
    if (!steps.length) { toast('Nothing to send'); return; }
    if (!(await ask1(storm ? 'Change the storm protection of the whole roof?' : `Change the opening temperature of ${house}?`,
      `${list.join('\n')}${storm ? `\n\nStorm protection: ${ruled().length} windows (${houses().join(', ')}), each with the rule of its own slope.${other().length ? ` NOT ${other().map(v => v.name).join(', ')}: another rule on FarmNet.` : ''}` : ''}\nOne window first, read back, then the others.${proof}`, storm ? 'Go on to my code' : 'Change it', harder))) return;
    const box = {};
    if (storm) { box.code = await codeFirst('This changes the storm protection of the whole roof.'); if (!box.code) return; }
    const ok = await sequence(storm ? 'Storm protection' : 'Opening temperature', steps, storm ? box : null);
    // stopped half-way: what was asked stays on the page, so that Save goes on with the rest and never puts back what is done
    if (!ok && !closed && !alike) { ed = base.z && want.z ? want : { ...ed, t: want.t }; draw(); }
  }
  const ask1 = async (title, text, ok, danger) => { const p = confirmDrawer(title, text, ok, danger); [...document.querySelectorAll('.drawer')].pop()?.classList.add('rw-confirm'); return p; };
  async function tryIt(L, D) {
    const [a, b, rows] = await Promise.all([import('./windsim/presets.js'), import('./windsim/evaluate.js'), readHistory(24 * 60)]);
    if (!rows?.some(r => r.speed !== null)) throw new Error('the wind record could not be read');
    await new Promise(r => setTimeout(r, 0));
    const release = Math.min(...ruled().map(v => v.release ?? 600));
    const o = M.replay({ fb1Bay1: a.fb1Bay1, LIVE: a.LIVE, evaluate: b.evaluate, broken: b.broken }, { ...L, release }, { ...D, release }, [{ name: 'last 24 h', tr: M.traceOf(rows) }]);
    const g = (w, x) => o.rows.find(r => r.what === `${w} windows · ${x}`) || {}, s = w => { const c = g(w, 'storm shuts'), t = g(w, 'time shut by storm'); return `${w.toLowerCase()} windows closed by storm ${c.a ?? '—'} → ${c.b ?? '—'} times, ${t.a ?? '—'} → ${t.b ?? '—'} % of the time`; };
    return { broken: o.broken, text: `${s('South')}; ${s('North')}` };
  }

  // ── Override ───────────────────────────────────────────────────────────────
  const untilText = h => { const e = new Date(Date.now() + h * 3600000), day = x => x.toDateString(); return fmtTime(e) + (day(e) !== day(new Date()) ? ' tomorrow' : ''); };
  function overPart(m) {
    const box = el('div', 'rw-part'), on = mine().filter(v => v.over), may = can('vent_override_set') && !sending;
    if (on.length) {
      const n = el('div', 'note warn rw-row'); n.append(el('span', null, `Running${on.length < mine().length ? ` on ${on.map(v => v.name).join(', ')}` : ''}${on[0].overLeft ? `, ${M.hoursOf(on[0].overLeft)} left` : ''}.`), el('div', 'spacer'));
      if (may) n.append(btn('End it now', 'end', 'btn-primary', () => endOver(on)));
      box.append(n);
    }
    const slider = (title, f, min, max, step, value, text, set) => {
      const s = el('section', 'rw-sec'), h = el('div', 'rw-row'), b = el('b', 'rw-bigval', text(value)), i = el('input', 'rw-range');
      i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = value; i.disabled = !may; i.dataset.f = f; i.setAttribute('aria-label', title); i.setAttribute('aria-valuetext', text(value));
      i.oninput = () => { set(Number(i.value)); b.textContent = text(Number(i.value)); i.setAttribute('aria-valuetext', text(Number(i.value))); tell(); };
      h.append(el('h4', null, title), el('div', 'spacer'), b); s.append(h, i); return s;
    };
    const hText = h => (h < 1 ? '30 min' : `${n1(h)} h`), say = el('div', 'hint rw-say');
    const tell = () => { say.textContent = `Until ${untilText(ov.hours)}, then ${m.mode === 'off' ? 'back to Auto' : 'Auto again'}. The storm protection still closes them.${ov.pos > 50 ? ' Above 50 % needs your code: an override does not follow the 75 and 50 % storm steps.' : ''}`; };
    box.append(slider('Position', 'op', 0, 100, 5, ov.pos, x => (x === 0 ? 'Closed' : `${x} %`), x => { ov.pos = x; }), slider('For', 'ot', 0.5, 24, 0.5, ov.hours, hText, x => { ov.hours = x; }));
    const chips = el('div', 'rw-chips');
    [0.5, 1, 2, 4, 12, 24].forEach(h => { const b = btn(hText(h), 'oh' + h, 'rw-chip', () => { ov.hours = h; draw(); }); b.setAttribute('aria-pressed', ov.hours === h); b.disabled = !may; chips.append(b); });
    box.lastChild.append(chips);
    tell();
    const f = el('div', 'rw-foot'); f.append(say);
    if (S.may?.may) { const go = tagCmd(btn(on.length ? 'Start a new one' : 'Start override', 'go', on.length ? '' : 'btn-primary', startOver), 'vent_override_set'); go.disabled = !may; f.append(go); }
    if (said) f.prepend(saidBox());
    box.append(f);
    return box;
  }
  async function startOver() {
    const ws = mine(), { pos, hours } = ov, minutes = Math.round(hours * 60), code = pos > 50, off = ws.filter(v => v.off);
    if (off.length && noSide(off)) return;
    if (!(await ask1(`Override the windows of ${house}?`, `${ws.length} windows ${pos === 0 ? 'closed' : `at ${pos} %`} until ${untilText(hours)}, then Auto. The storm protection still closes them.`, code ? 'Go on to my code' : 'Start override', code))) return;
    const box = {};
    if (code) { box.code = await codeFirst('Above 50 % an override does not follow the 75 and 50 % storm steps.'); if (!box.code) return; }
    // Off is left after the override has begun, so that a window never starts for its temperature in between
    await sequence('Override', [...ws.map(v => ({ label: v.name, cmd: 'vent_override_set', args: { ...ids(v), changes: pos === 0 ? { mode: 'close', minutes } : { mode: 'hold', value: pos, minutes } } })),
      ...off.map(v => ({ label: `${v.name} out of Off`, cmd: 'vent_off_set', args: { ...ids(v), side: v.side, changes: { off: false } } }))], code ? box : null);
  }
  const endSteps = ws => ws.map(v => ({ label: `${v.name} override ended`, cmd: 'vent_override_set', args: { ...ids(v), changes: { mode: 'off' } } }));
  async function endOver(on) {
    if (await ask1('End the override now?', `${on.map(v => v.name).join(', ')} go back to ${on.some(v => v.off) ? 'what they were on before' : 'Auto'}.`, 'End it')) await sequence('Override ended', endSteps(on));
  }
  async function backToAuto() {
    const ws = mine(), over = ws.filter(v => v.over), off = ws.filter(v => v.off);
    if (off.length && noSide(off)) return;
    if (!(await ask1(`Put ${house} back to Auto?`, `The windows follow ${ed.t === null ? 'the temperature' : `${n1(base.t)} °C`} again and may start opening at once, within the storm protection.`, 'Back to Auto'))) return;
    view = 'A';
    await sequence('Back to Auto', [...off.map(v => ({ label: v.name, cmd: 'vent_off_set', args: { ...ids(v), side: v.side, changes: { off: false } } })), ...endSteps(over)]);
  }

  // ── Off ────────────────────────────────────────────────────────────────────
  function offPart(m) {
    const box = el('div', 'rw-part'), s = el('section', 'rw-sec'), f = el('div', 'rw-foot');
    s.append(el('h4', null, 'Closed until you switch back to Auto'), el('div', 'hint', 'No time limit. The windows do not open for heat, whatever the temperature inside: the word on the house\'s card turns red once it is 3 °C over the opening temperature. Nobody is sent a message.'));
    f.append(saidBox(m.mode === 'off' ? 'Off is on: the windows stay closed.' : ''));
    if (S.may?.may && !can('vent_off_set')) f.append(el('div', 'hint', 'Off needs the new version of the farmnet function.'));
    else if (S.may?.may) { const b = tagCmd(m.mode === 'off' ? btn('Back to Auto', 'off', 'btn-primary', backToAuto) : btn('Close and keep closed', 'off', 'btn-primary', goOff), 'vent_off_set'); b.disabled = sending; f.append(b); }
    box.append(s, f);
    return box;
  }
  async function goOff() {
    const ws = mine().filter(v => !v.off || v.over), a = air();
    if (noSide(ws)) return;
    if (!(await ask1(`Close ${house} and keep it closed?`, `${ws.length} windows close and stay closed until somebody puts them back to Auto. They do not open for heat.${a === null ? '' : ` It is ${n1(a)} °C inside now.`}`, 'Close and keep closed', true))) return;
    await sequence('Off', ws.flatMap(v => [...(v.over ? endSteps([v]) : []),   // window by window: never several on Auto in between
      ...(v.off ? [] : [{ label: v.name, cmd: 'vent_off_set', args: { ...ids(v), side: v.side, changes: { off: true } }, risk: v.over ? `The override of ${v.name} is over and it is not Off: it follows the temperature now.` : '' }])]));
  }

  // ── running ────────────────────────────────────────────────────────────────
  let reading = true;
  // one clock for both readings: with two, the 30 s one fell on a 5 s one each time and was always skipped (22 Dec 2026)
  let fullAt = Date.now(), askedAt = Date.now();   // askedAt: the last try for what is missing
  // the limits came while something else was being changed: they take their place, unless the storm protection itself was touched
  function stormIn() {
    if (!ed || !base || JSON.stringify([ed.w, ed.z]) !== JSON.stringify([base.w, base.z])) return;
    const s = M.simpleOf(liveSettings());
    [ed, base].forEach(x => { x.w = s?.w ?? null; x.z = structuredClone(s?.z ?? null); });
  }
  timers.push(setInterval(async () => {
    if (closed || reading || sending || dragging || document.hidden) return;
    reading = true;
    const all = Date.now() - fullAt >= FULL_EVERY - 100, fillNow = !all && !!missing() && Date.now() - askedAt >= AGAIN[Math.min(S.tries, AGAIN.length - 1)] - 100;
    try {
      if (all || fillNow) S.tries++;
      if (all || (fillNow && !S.vents.length)) { fullAt = Date.now(); await full(false); }
      else if (fillNow) { await fill(); noteMissing(); }
      if (all || fillNow) askedAt = Date.now();
      await live();
      if (closed || sending || dragging) return;
      // the windows' own state; the page is redrawn only when nothing is being changed, or when what was missing has come
      const news = shown !== gap();
      if (news && dirty()) { if (!missing() && /^The storm protection could not/.test(said)) said = ''; stormIn(); draw(); }
      else if ((all || news) && !dirty() && !d.body.contains(document.activeElement?.closest?.('input'))) { restart(); draw(); } else paintNow();
    } catch { /* each read keeps its own error */ } finally { reading = false; }
  }, LIVE_EVERY));
  (async () => {
    try { await full(true); await live(); if (S.vents.length) restart(); draw(); }
    catch (e) { if (!closed) d.body.replaceChildren(el('div', 'note bad', `FarmNet: ${e.message || e}`)); }
    finally { reading = false; askedAt = fullAt = Date.now(); }
  })();
}
