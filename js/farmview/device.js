// Farm view › device window (12 Dec 2026; it only reads). A click on a vent flap, the shade line, a misting / fan / lift cell or an odd
// device chip of the climate strip opens this side window, the console's own drawer: how a device stands in FarmNet and why —
// its mode, the condition that holds it, its position, the override, the storm / rain / frost protections, the automatic
// control and the priorities. Read from FarmNet when it opens and every 30 s while it is open. Nothing in THIS file writes: the only
// FarmNet actions asked are zones, climate_status, climate_params, sources, source_real and source_history (the last three
// through wind.js), climate_diy_get (a vent's storm rule); the mode chips are a status display, not buttons. A roof window's settings are changed
// in an editor of their own, ventedit.js, offered to the farm's Admin and Farm manager (owner, 20 Dec 2026).
import { el, drawer, fmtNum, fmtTime, loading, toast } from '../ui.js';
import { askNow as ask, soft, bad, mayChange, farmnetSlow } from '../farmnet/shell.js';
import { deviceOf, typeByName, typeOfDevice, val, optName, isDiy, hms } from './params.js';
import { readWind, windSection, hasWind } from './wind.js';
import { stormRule, isTrial, NORTH_FACE } from './windmath.js';
import { openVentEdit } from './ventedit.js';
import { WM2, isKlux, toWm2 } from '../farmnet/light.js';

const EVERY = 30000;
const DIY_TEXT = 'DIY: FarmNet varies it by periods or influences';
const PROTECTION = /storm|rain|frost/i;

// ── making an element open a window (and not the page it sits on) ───────────
export function hit(node, open, label) {
  node.classList.add('fvd-hit');
  node.setAttribute('tabindex', '0'); node.setAttribute('role', 'button');
  if (label) node.setAttribute('aria-label', label);
  const go = e => { e.stopPropagation(); open(); };
  node.addEventListener('click', go);
  node.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(e); } });
  return node;
}

// ── reading ──────────────────────────────────────────────────────────────────
// every FarmNet read here is askNow (shell.js): FarmNet itself, never the kept localStorage copy that ask() falls back on, so a
// kept answer is never shown as a fresh reading; when FarmNet does not answer the drawer shows the error note instead.
// a promise kept by key for the life of one window: a typeList does not change in half an hour, its parameters do (asked again)
const once = (store, key, load) => { if (!store[key]) store[key] = load().catch(e => { delete store[key]; throw e; }); return store[key]; };
const sameName = (a, b) => String(a || '').toLowerCase().trim() === String(b || '').toLowerCase().trim();
const zoneOf = async (unit, cache, name) => {
  const zones = (await once(cache, 'zones', () => ask(unit, 'zones'))) || [];
  const z = zones.find(x => sameName(x.name, name));
  if (!z) throw new Error(`FarmNet has no climate zone "${name}".`);
  return z;
};
const statusOf = (unit, cache, z) => once(cache, 'st' + z.id, () => ask(unit, 'climate_status', { id: z.id }));
const paramsOf = (unit, z, t) => ask(unit, 'climate_params', { ghId: z.id, typeId: t.typeId });     // always asked: it is what the window shows

// one device of one zone → deviceOf(...)
async function readDevice(unit, cache, spec, name) {
  const z = await zoneOf(unit, cache, spec.zone);
  const t = typeOfDevice(await statusOf(unit, cache, z), name);
  if (!t) throw new Error(`FarmNet's list of ${z.name} has no device ${name}.`);
  const got = await paramsOf(unit, z, t);
  const m = deviceOf(got?.funList, name);
  if (!m.status && !m.override) throw new Error(`FarmNet sent no parameters for ${name}.`);
  m.typeName = t.typeName; m.zoneName = z.name; m.ghId = z.id; m.typeId = t.typeId;
  return m;
}
// every vent of every zone (the wind section counts them by side): Map name → deviceOf(...), and what could not be read
async function readVents(unit, cache) {
  const zones = (await once(cache, 'zones', () => ask(unit, 'zones'))) || [];
  const out = new Map(), errors = [];
  await Promise.all(zones.map(async z => {
    try {
      const t = typeByName(await statusOf(unit, cache, z), /vent window/i);
      if (!t) return;
      const got = await paramsOf(unit, z, t);
      (t.devList || []).forEach(d => out.set(d.name, { ...deviceOf(got?.funList, d.name), typeName: t.typeName, zoneName: z.name }));
    } catch (e) { errors.push(`${z.name}: ${e.message}`); }
  }));
  return { map: out, errors };
}

// what moves a vent's storm limit: the DIY of its Storm Wind Speed (climate_diy_get only reads), null when it is a fixed value
async function readStormRule(unit, m) {
  const p = m?.storm?.get('Storm Wind Speed');
  if (!p || !isDiy(p)) return null;
  return stormRule(await ask(unit, 'climate_diy_get', { deviceId: m.storm.dev.id, funId: Number(m.storm.fun.id), SR: Number(p.SR) }));
}

// ── showing ──────────────────────────────────────────────────────────────────
const dec = p => (Number.isInteger(p?.D) && p.D > 0 ? Math.min(p.D, 3) : null);
const num2 = (x, p) => (dec(p) ? fmtNum(x, dec(p)) : fmtNum(Math.round(x * 100) / 100, (String(Math.round(x * 100) / 100).split('.')[1] || '').length));
// a parameter as text: its option name, or its number and unit
function pshow(p) {
  if (!p) return '—';
  const o = optName(p);
  if (o) return o;
  const x = val(p.V);
  // no reading (65535, also sent as "65535.00"): a dash alone; only a text that is not a number is shown as it came
  if (x === null) return p.V === undefined || p.V === null || p.V === '' || Number.isFinite(Number(p.V)) ? '—' : String(p.V);
  // a light level in W/m², with FarmNet's own number beside it: that is the one set there
  if (isKlux(p.U)) return `${fmtNum(toWm2(x), 0)} ${WM2} (${num2(x, p)} ${p.U})`;
  return num2(x, p) + (p.U ? ' ' + p.U : '');
}
const onoff = p => { const x = p ? val(p.V) : null; return x === null ? '—' : x > 0 ? 'ON' : 'OFF'; };
const yesno = x => (x === null ? '—' : x > 0 ? 'yes' : 'no');

function row(label, value, p) {
  const r = el('div', 'fc-param');
  r.append(el('span', null, label));
  const b = el('b', null); b.append(value instanceof Node ? value : document.createTextNode(String(value)));
  if (p && isDiy(p)) { const t = el('span', 'fvd-diy', 'DIY'); t.title = DIY_TEXT; b.append(' ', t); }
  r.append(b);
  return r;
}
const section = (title, ...kids) => { const s = el('div', 'fc-params fvd-sec'); s.append(el('div', 'cx-kind-label', title), ...kids); return s; };
const hint = t => el('div', 'hint', t);

// 1 — the mode: three chips, one lit, none a button
function modeLine(m) {
  const over = m.override ? m.override.n('Active') ?? 0 : 0;
  const heldClosed = over > 0 && m.isPosition && m.override.n('Position') === 0;
  const lit = over > 0 ? (heldClosed ? 'off' : 'override') : 'auto';
  const box = el('div', 'fvd-mode');
  const chips = el('div', 'fvd-chips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', 'Mode, read only');
  [['auto', 'AUTO'], ['override', 'Override'], ['off', 'OFF']].forEach(([k, t]) => {
    const c = el('span', 'fvd-chip' + (k === lit ? ' is-lit is-' + k : ''), t);
    if (k === lit) c.setAttribute('aria-current', 'true');
    chips.append(c);
  });
  box.append(chips, el('span', 'hint', 'read only for now'));
  const wrap = el('div', 'fvd-modewrap'); wrap.append(box);
  if (heldClosed) wrap.append(el('div', 'hint', 'Held closed by an override.'));
  else if (lit === 'override') wrap.append(el('div', 'hint', 'An override is active in FarmNet.'));
  return wrap;
}

// 2 — the condition that holds the device where it is
function why(m) {
  const p = m.status?.get('Activation Condition');
  const name = p ? optName(p) : null;
  const out = section('Why it is where it is', row('Activation condition', name ?? (p ? pshow(p) : '—'), p));
  if (name && PROTECTION.test(name)) {
    const n = el('div', 'note warn fvd-prot-note', `A protection is holding the device: ${name}. The automatic control cannot move it until the protection releases.`);
    out.append(n);
  }
  return out;
}

// 3 — where it stands
function stands(m) {
  const s = m.status;
  if (!s) return section('Position', hint('FarmNet sent no status for this device.'));
  if (m.isSwitch) {
    const p = s.get('Switch Status');
    return section('State', row('Switch status', optName(p) || onoff(p), p));
  }
  const rows = [['Calculated position', 'Calculated Position'], ['Drive position', 'Drive Position'], ['Actual position', 'Actual Position']]
    .filter(([, k]) => s.get(k)).map(([l, k]) => row(l, pshow(s.get(k)), s.get(k)));
  return section('Position', ...(rows.length ? rows : [hint('FarmNet sent no position for this device.')]),
    hint('Actual needs an angle sensor; FarmNet\'s own position is the calculated one.'));
}

// 4 — the override and where it ranks
function overrideSection(m) {
  const o = m.override;
  if (!o) return null;
  const rows = [row('Enable', yesno(o.n('Enable')), o.get('Enable'))];
  const timer = o.get('Timer');
  if (timer) { const t = o.n('Timer'); rows.push(row('Timer left', t === null ? '—' : t > 0 ? hms(t) + ' (counting down in FarmNet)' : '0:00:00 · not running', timer)); }
  if (o.get('Position')) rows.push(row('Position', pshow(o.get('Position')), o.get('Position')));
  const prio = o.n('Priority') ?? m.prio?.n('Override Ctrl Priority') ?? null;
  const sec = section('Override', ...rows);
  if (prio !== null) {
    sec.append(row('Priority', String(prio), o.get('Priority')));
    const protOn = ['storm', 'rain', 'frost'].some(k => (m[k]?.n('Enable') ?? 0) > 0);
    if (prio >= 1) sec.append(hint('Storm, rain and frost protection win over an override.'));
    else if (protOn) sec.append(el('div', 'note warn', 'Same rank as the storm protection: an override wins over it.'));
  }
  return sec;
}

// 5 — the three protections
function protections(m) {
  const list = [['storm', 'Storm Limit'], ['rain', 'Rain Limit'], ['frost', 'Frost Limit']].filter(([k]) => m[k]);
  if (!list.length) return null;
  const out = section('Protections');
  let diy = false;
  list.forEach(([k, name]) => {
    const b = m[k];
    const on = b.n('Enable'), act = b.n('Active');
    const head = el('div', 'fvd-prot-head');
    head.append(el('b', null, name), el('span', 'pill ' + (act > 0 ? 'warn' : on > 0 ? 'ok' : ''), act > 0 ? 'active now' : on > 0 ? 'enabled' : 'off'));
    const g = el('div', 'fvd-prot');
    g.append(head, row('Enabled', yesno(on), b.get('Enable')), row('Active now', yesno(act), b.get('Active')));
    const limit = k === 'storm' ? b.get('Storm Wind Speed') : k === 'frost' ? b.get(/frost.*temp|^temp/i) : null;
    if (limit) g.append(row('Limit', pshow(limit), limit));
    const meas = k === 'rain' ? b.get('Rain Status') : b.get(/^measured/i);
    if (meas) g.append(row(k === 'rain' ? 'Rain status' : 'Measured', pshow(meas), meas));
    const rel = b.get('Release Delay');
    if (rel) { const x = val(rel.V); g.append(row('Release delay', x === null ? '—' : (x > 0 && x % 60 === 0 ? `${x / 60} min` : `${x} s`), rel)); }
    const forced = m.isSwitch ? b.get('On/Off') : b.get(new RegExp(`^${name.split(' ')[0]}\\s*position`, 'i'));
    if (forced) g.append(row('Forces', m.isSwitch ? onoff(forced) : pshow(forced), forced));
    if (b.get('Priority')) g.append(row('Priority', pshow(b.get('Priority')), b.get('Priority')));
    diy ||= b.list.some(isDiy);
    out.append(g);
  });
  if (diy) out.append(hint(DIY_TEXT + '.'));
  return out;
}

// 5b — a vent's storm rule in words, and whether the vent is the one on trial
function stormRuleSection(rule, err, m) {
  if (err) return section('Storm limit, what moves it', hint('Not read: ' + err));
  if (!rule) return null;
  const ms = x => (x === null ? '—' : num2(x, { D: 1 }) + ' m/s');
  const out = section('Storm limit, what moves it', row('With no signal on', ms(rule.base)), ...rule.moves.map(v => row(`While "${v.name}" is on`, ms(v.limit))));
  if (rule.moves.some(v => isTrial(v.name))) {
    const cap = m?.vent?.n('Max Position') ?? null;
    out.append(el('div', 'note', `This vent follows the corrected wind reading (still named "Trial" on FarmNet)${cap !== null ? `, its opening is capped at ${num2(cap)} %` : ''}.`));
  }
  return out;
}

// 6 — the automatic control that is enabled, with a few of its values
const CONTROLS = [['vent', 'Vent. Ctrl.'], ['shade', 'Shading Ctrl'], ['humid', 'Humid. Ctrl.'], ['cool', 'Cooling Ctrl'], ['custom', 'Custom Strategy']];
function automatic(m) {
  const shown = [], off = [];
  CONTROLS.forEach(([k, name]) => {
    const b = m[k];
    if (!b) return;
    const en = b.get('Enable') ? b.n('Enable') : null;
    if (en !== null && !(en > 0)) { off.push(name); return; }
    const sec = section(name);
    if (en !== null) sec.append(row('Enable', 'yes', b.get('Enable')));
    let picks;
    if (k === 'vent') picks = [/^ventilation temp/i, /^measured temp/i, /calc.*position/i, /^max.*position/i, /^min.*position/i].map(re => b.get(re)).filter(Boolean);
    else picks = b.list.filter(p => p.SF !== 0 && p !== b.get('Enable')).slice(0, 5);
    picks.forEach(p => sec.append(row(p.N, pshow(p), p)));
    if (!picks.length && en === null) sec.append(hint('Nothing shown by FarmNet.'));
    shown.push(sec);
  });
  const out = el('div', 'fvd-auto');
  out.append(...(shown.length ? shown : [section('Automatic control', hint('No automatic control is enabled for this device.'))]));
  if (off.length) out.append(hint(`Not enabled: ${off.join(' · ')}.`));
  return out;
}

// 7 — the priority settings, lowest number first
function priorities(m) {
  const b = m.prio;
  if (!b) return null;
  const items = b.list.map(p => ({ n: val(p.V), name: String(p.N).replace(/\s*priority\s*$/i, ''), p })).filter(x => x.n !== null).sort((a, c) => a.n - c.n);
  if (!items.length) return null;
  const ol = el('ol', 'fvd-prio');
  items.forEach(x => { const li = el('li'); li.append(el('b', null, String(x.n)), ' ' + x.name); if (isDiy(x.p)) { const t = el('span', 'fvd-diy', 'DIY'); t.title = DIY_TEXT; li.append(' ', t); } ol.append(li); });
  return section('Priority settings', hint('Lowest number wins.'), ol);
}

// the whole device, from its model
function deviceBody(m) {
  return [modeLine(m), why(m), stands(m), overrideSection(m), protections(m), automatic(m), priorities(m)].filter(Boolean);
}

// ── the window ───────────────────────────────────────────────────────────────
let current = null, seq = 0;
function open(title, subtitle, read, paint, opts = {}) {
  current?.close();
  const my = ++seq;
  let closed = false, busy = false, busyAt = 0, timer = null, gen = 0, last = null;
  const d = drawer(title, subtitle, { onClose: () => { closed = true; clearInterval(timer); if (current?.my === my) current = null; } });
  current = { my, close: d.close };
  d.box.classList.add('fvd-drawer');
  const stamp = el('span', 'hint', 'Reading FarmNet…');
  d.footer.append(stamp, el('div', 'spacer'), el('span', 'hint', opts.foot || 'Read only · refreshed every 30 s while open'));
  d.body.append(loading('Reading FarmNet…'));
  const draw = () => {
    if (closed || my !== seq || !last) return;
    const keep = d.body.scrollTop;
    let nodes;
    try { nodes = paint(last, redo); } catch (e) { nodes = [bad(e.message || String(e))]; }       // a drawing never throws into the page
    d.body.replaceChildren(...nodes);
    d.body.scrollTop = keep;
    // "Read" only for a reading that came: a failed one says so, with the time it was tried
    stamp.textContent = (last.e || last.error || (last.we && !last.m) ? 'Not read · tried ' : 'Read ') + fmtTime(new Date());
  };
  const run = async force => {
    if (closed || my !== seq || (busy && !force && Date.now() - busyAt < 45000)) return;   // a read older than 45 s is abandoned: its late answer is dropped by gen
    const g = ++gen; busy = true; busyAt = Date.now();
    let got;
    try { got = await read(); } catch (e) { got = { error: e.message || String(e) }; }
    if (g === gen) busy = false;
    if (closed || my !== seq || g !== gen) return;      // a late answer after close, or after another read began, is dropped
    last = got; draw();
  };
  const redo = (t, st) => {            // another device chosen: the head follows, the body waits for the new read
    if (t) {
      const h = d.box.querySelector('header h2'), sb = d.box.querySelector('header .hint');
      if (h) h.textContent = t;
      if (sb) sb.textContent = st || '';
    }
    last = null; d.body.replaceChildren(loading('Reading FarmNet…')); run(true);
  };
  run(true);
  // every third turn only while FarmNet's cloud is not answering (0313)
  let turn = 0;
  timer = setInterval(() => { if (!document.hidden && ++turn % farmnetSlow() === 0) run(false); }, EVERY);
  return { redo, footer: d.footer, again: () => run(true), closed: () => closed };
}

// the device window. spec: { dev, label, zone, devs?: [{ name, label, zone? }] (a cell that holds several; zone: its own, when FarmNet lists it in another), vent?: bool }; ctx: { fv, state() }
export function openDevice(fv, spec, getState) {
  const unit = fv.farm, cache = {}, wcache = {};
  let sel = Math.max(0, (spec.devs || []).findIndex(d => d.name === spec.dev));
  const cur = () => (spec.devs && spec.devs[sel]) || { name: spec.dev, label: spec.label };
  const zoneNow = () => cur().zone || spec.zone;
  const where = () => (cur().zone && cur().zone !== spec.zone ? `FarmNet lists it in ${cur().zone}` : spec.zone);
  const isVent = !!spec.vent && hasWind(fv.site);
  const head = cur();
  const title = head.label || head.name;
  const sub = `${head.name === title ? '' : head.name + ' · '}${where()}`;
  const read = async () => {
    const c = cur(), state = getState?.();
    if (isVent) {
      const [vs, w] = await Promise.all([soft(readVents(unit, cache)), soft(readWind(unit, state, fv.site, wcache, c.name))]);
      const vm = vs.v?.map.get(c.name) || null, rule = await soft(readStormRule(unit, vm));
      return { m: vm, rule: rule.v || null, ruleErr: rule.e || null, models: vs.v?.map, e: vs.e || (vs.v && !vs.v.map.get(c.name) ? `FarmNet's vent list has no ${c.name}.` : null), vErrs: vs.v?.errors || [], w: w.v || null, we: w.e || null, state };
    }
    const r = await soft(readDevice(unit, cache, { ...spec, zone: zoneNow() }, c.name));
    return { m: r.v || null, e: r.e || null, state };
  };
  const paint = (got, redo) => {
    const nodes = [];
    if (spec.devs && spec.devs.length > 1) {        // which of the cell's devices is on show: a view choice, nothing sent
      const sw = el('div', 'fvd-pick'); sw.setAttribute('role', 'group'); sw.setAttribute('aria-label', 'Device shown');
      spec.devs.forEach((d, i) => { const b = el('button', 'fvd-pickbtn' + (i === sel ? ' is-on' : ''), d.label || d.name); b.type = 'button'; b.onclick = () => { sel = i; const c = cur(); redo(c.label || c.name, `${c.name === (c.label || c.name) ? '' : c.name + ' · '}${where()}`); }; sw.append(b); });
      nodes.push(sw);
    }
    if (got.error) nodes.push(bad(got.error));
    if (got.e) nodes.push(bad('FarmNet: ' + got.e));
    got.vErrs?.forEach(e => nodes.push(bad('FarmNet: ' + e)));
    if (got.m) nodes.push(...deviceBody(got.m));
    if (isVent && got.m) { const r = stormRuleSection(got.rule, got.ruleErr, got.m); if (r) nodes.push(r); }
    if (isVent) {
      if (got.we) nodes.push(bad('Wind: ' + got.we));
      else nodes.push(windSection(fv.site, got.state?.plan, got.w, got.models, cur().name));
    }
    return nodes;
  };
  const win = open(title, sub, read, paint, isVent ? { foot: 'Refreshed every 30 s while open' } : {});
  // every setting of the zone, by device type, this device's first: FarmNet › Climate's Setpoints… (that page went, 21 Dec 2026)
  const sp = el('button', 'btn', 'Setpoints…'); sp.type = 'button';
  sp.onmouseenter = sp.onfocus = () => { sp.title = `Every setting of ${zoneNow()} as FarmNet holds them, by device type; changed here by the farm's Admin and Farm manager`; };
  sp.onclick = () => openSetpoints(fv, zoneNow(), cur().name);
  win.footer.append(sp);
  if (!isVent) return;
  // every roof window together, the zones and their settings (21 Dec 2026)
  const rw = el('button', 'btn', 'Roof windows page'); rw.type = 'button';
  rw.onclick = () => import('./roofwind.js').then(m => m.openRoofWind(fv, getState, spec.zone));
  win.footer.append(rw);
  // its settings, for those who may change them. Read again in the editor: never the numbers of a panel left open
  soft(mayChange(unit)).then(({ v }) => {
    if (!v?.may || win.closed()) return;
    const b = el('button', 'btn btn-primary', 'Change its settings…'); b.type = 'button';
    const fresh = async () => {
      const m = await readDevice(unit, {}, spec, cur().name), rule = await soft(readStormRule(unit, m));
      const id = rule.v?.moves?.length === 1 ? rule.v.moves[0].id : null, sig = id ? await soft(ask(unit, 'custom_measure', { id })) : {};
      return { m, rule: rule.v || null, ruleErr: rule.e || null, signal: sig.v || null, signalErr: sig.e || null, face: fv.site?.ridge?.northFace ?? NORTH_FACE };
    };
    const side = () => (getState?.()?.plan?.bays || []).flatMap(x => x.vents || []).find(x => x.name === cur().name)?.side || null;
    b.onclick = () => openVentEdit(unit, { name: cur().name, label: cur().label || cur().name, zone: spec.zone, side: side() }, fresh,
      { storm: !!v.actions.vent_storm_set, side: !!v.actions.vent_side_set, after: () => { if (!win.closed()) win.again(); } });
    win.footer.append(b);
  });
}

// a zone's setpoints, every device type of it (owner, 21 Dec 2026: FarmNet › Climate removed, redundant with Farm view; its
// Setpoints… editor, farmnet/commands.js setpoints, opens from here): the zone and its status read fresh, `devName`'s type first.
// Writes only through that editor (climate_set, for the farm's Admin and Farm manager, after its own confirmation).
export async function openSetpoints(fv, zoneName, devName = null) {
  const unit = fv.farm;
  try {
    const z = await zoneOf(unit, {}, zoneName);
    const [st, m, cmds] = await Promise.all([ask(unit, 'climate_status', { id: z.id }), soft(mayChange(unit)), import('../farmnet/commands.js')]);
    const t = devName ? typeOfDevice(st, devName) : null;
    await cmds.setpoints({ farm: unit, may: !!m.v?.may, actions: m.v?.actions || {}, redraw: () => {} }, z, st, t ? t.typeId : null);
  } catch (e) { toast(`FarmNet: ${e.message || e}`, 'bad'); }
}

// the wind protection window alone (the wind rose of the weather card)
export function openWind(fv, getState) {
  const unit = fv.farm, cache = {}, wcache = {};
  const read = async () => {
    const state = getState?.();
    const [vs, w] = await Promise.all([soft(readVents(unit, cache)), soft(readWind(unit, state, fv.site, wcache, null))]);
    return { models: vs.v?.map, vErrs: vs.e ? [vs.e] : vs.v?.errors || [], w: w.v || null, we: w.e || null, state };
  };
  const paint = got => {
    const nodes = [];
    got.vErrs.forEach(e => nodes.push(bad('FarmNet: ' + e)));
    if (got.we) nodes.push(bad('Wind: ' + got.we));
    else nodes.push(windSection(fv.site, got.state?.plan, got.w, got.models, null));
    return nodes;
  };
  open('Wind protection', `${fv.farm.name || fv.site.name} · the vents against the wind`, read, paint);
}
