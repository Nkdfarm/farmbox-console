// Farm view › Strawberry lift, the simple page (owner, 23 Dec 2026: "a simple setting page with only auto basic setting and override …
// as made for the windows, all other parameter under advance … not pin"). Opened from the lift's cell of the Strawberries card. It has
// the look of the Roof windows page (roofwind.js, the rw- styles):
//   Auto      the height the lift is kept at: Custom Strategy › Position, switched on with it when it was off (climate_set)
//   Override  a height for 30 min to 24 h, FarmNet's Override Ctrl at priority 1 (lift_override_set); FarmNet ends it itself
//   Advanced  every other setting of the motor as FarmNet holds it, changed in the Setpoints editor
// No storm code: the code is the roof windows'. Reads through askNow (never a kept copy shown as fresh).
// Seen on FarmNet, 23 Dec 2026 11:01: Calculated Position is where it is sent (0), Actual Position where it is on its way (34 %).
import { el, drawer, toast, confirmDrawer, fmtTime } from '../ui.js';
import { askNow, soft, mayChange, farmnetSlow } from '../farmnet/shell.js';
import { runCommand, tagCmd } from '../registry.js';
import { deviceOf, typeOfDevice, val, optName, isDiy } from './params.js';
import { stateOf } from './ventmode.js';
import { hoursOf } from './roofwindmath.js';
import { openSetpoints } from './device.js';

const TICK = 10000, REST = 3;      // read every 10 s while it moves, every 30 s at rest
const n1 = x => (x === null || x === undefined ? '—' : String(Math.round(x * 10) / 10));
const pct = x => (x === null || x === undefined ? '—' : `${n1(x)} %`);

// what the page shows, from the parameters of the motor (no page, no network)
export function liftState(m) {
  const n = (b, k) => m[b]?.n(k) ?? null, s = stateOf(m), p = m.custom?.get('Position') || null, en = m.custom?.get('Enable') || null;
  const to = n('status', 'Calculated Position'), real = n('status', 'Actual Position');
  return { over: s.over, overPos: s.overPos, overLeft: s.overLeft, to, at: real ?? to,
    moving: (n('status', 'Open Drive Status') ?? 0) > 0 || (n('status', 'Close Drive Status') ?? 0) > 0,
    auto: p ? val(p.V) : null, autoOn: en ? (val(en.V) ?? 0) > 0 : null, onValue: en ? val(en.H) : null, diy: isDiy(p),
    why: m.status?.get('Activation Condition') ? optName(m.status.get('Activation Condition')) : null,
    held: ['storm', 'rain', 'frost'].find(k => (n(k, 'Active') ?? 0) > 0) || null };
}
// a setting in words: on/off and times carry no unit on FarmNet, only their bounds tell them
export function settingText(p) {
  const x = val(p.V), top = val(p.H), unit = String(p.U ?? '').trim();
  if (optName(p)) return optName(p);
  if (x === null) return '—';
  if (!unit && top === 86400) return x < 60 ? `${n1(x)} s` : x % 60 ? `${Math.floor(x / 60)} min ${n1(x % 60)} s` : x < 3600 ? `${x / 60} min` : hoursOf(x);
  if (!unit && (top === 100 || top === 1) && !/priority/i.test(p.N)) return x > 0 ? 'yes' : 'no';
  return `${Math.round(x * 100) / 100}${unit ? ' ' + unit : ''}`;
}

let openNow = null;
export function openLift(fv, { dev, zone }, { after } = {}) {
  openNow?.();
  const unit = fv.farm;
  let closed = false, m = null, S = null, at = null, error = null, may = null, view = null, sending = false, reading = false, said = '', advanced = false;
  let ed = null, base = null, baseOn = null, seq = 0;   // the Auto height: what is asked, what FarmNet held when it was drawn, and whether Auto was on
  const ov = { pos: 50, hours: 1 }, where = {};
  const dirty = () => ed !== null && ed !== base;
  const d = drawer('Strawberry lift', unit.name || '', {
    guard: () => (sending ? (toast('Still sending to FarmNet: wait for it to finish', 'warn'), false) : dirty() ? confirmDrawer('Leave without saving?', 'What you changed is not sent to FarmNet.', 'Leave') : true),
    onClose: () => { closed = true; clearInterval(timer); if (openNow === d.close) openNow = null; },
  });
  openNow = d.close;
  d.box.classList.add('rw-drawer');
  const stamp = el('span', 'hint', 'Reading FarmNet…');
  d.footer.append(stamp);
  d.body.append(el('div', 'hint', 'Reading FarmNet…'));

  // ── reading ────────────────────────────────────────────────────────────────
  // true when a new reading came; a failed one keeps the last numbers, and the page says so
  async function read() {
    const my = ++seq;
    const r = await soft((async () => {
      if (!where.typeId) {
        const z = ((await askNow(unit, 'zones')) || []).find(x => x.name === zone);
        if (!z) throw new Error(`FarmNet has no climate zone "${zone}"`);
        const t = typeOfDevice(await askNow(unit, 'climate_status', { id: z.id }), dev), one = t?.devList.find(x => x.name === dev);
        if (!one) throw new Error(`FarmNet's list of ${zone} has no ${dev}`);
        Object.assign(where, { ghId: Number(z.id), typeId: Number(t.typeId), devId: Number(one.id) });
      }
      const got = deviceOf((await askNow(unit, 'climate_params', { ghId: where.ghId, typeId: where.typeId }))?.funList, dev);
      if (!got.status || !got.override) throw new Error(`FarmNet sent no settings for ${dev}`);
      return got;
    })());
    if (closed || my !== seq) return false;
    error = r.e || null;
    if (r.e) return false;
    m = r.v; S = liftState(m); at = new Date();
    return true;
  }
  const restart = () => { base = S.auto; baseOn = S.autoOn; ed = base; };
  const can = a => !!(may?.may && may.actions?.[a]);

  // ── drawing ────────────────────────────────────────────────────────────────
  const btn = (text, f, cls, on) => { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; if (f) b.dataset.f = f; b.onclick = on; return b; };
  const saidBox = rest => el('div', (/^(Stopped|Not sent)/.test(said) ? 'note bad' : 'hint') + ' rw-say', said || rest || '');
  // what moves by itself: the two tiles, the time of the reading and its error. Drawn at every reading, also under somebody's hand
  let nowBox = null, errBox = null;
  function paintNow() {
    if (closed) return;
    stamp.textContent = at ? `Read ${fmtTime(at)}` : 'Not read yet';
    if (errBox) { errBox.hidden = !error; errBox.textContent = error ? `FarmNet: ${error}` : ''; }
    if (!nowBox || !S) return;
    const tile = (a, b, c) => { const t = el('div'); t.append(el('span', 'hint', a), el('b', null, b), el('span', 'hint', c)); return t; };
    nowBox.replaceChildren(tile('Height now', pct(S.at), S.moving ? 'moving' : 'not moving'),
      tile('Sent to', pct(S.to), S.held ? `held by the ${S.held} protection` : S.over ? `override${S.overLeft ? `, ${hoursOf(S.overLeft)} left` : ''}` : S.autoOn ? 'Auto' : S.why || 'nothing moves it'));
  }
  function draw() {
    if (closed) return;
    const top = d.body.scrollTop, had = document.activeElement?.dataset?.f, nodes = [];
    errBox = el('div', 'note bad'); nowBox = null; nodes.push(errBox);
    if (!S) { d.body.replaceChildren(...nodes); paintNow(); return; }
    if (!view) view = S.over ? 'O' : 'A';
    const head = el('div', 'rw-head'), names = el('div');
    names.append(el('h3', null, zone), el('div', 'hint', dev));
    head.append(names, el('div', 'spacer'), el('span', 'rw-word is-' + (S.over ? 'over' : S.autoOn ? 'auto' : 'off'), S.over ? `OVR ${pct(S.overPos)}` : S.autoOn ? `AUTO ${pct(S.auto)}` : 'AUTO off'));
    const sw = el('div', 'rw-switch is-two'); sw.setAttribute('role', 'group'); sw.setAttribute('aria-label', 'Auto or override');
    [['A', 'Auto'], ['O', 'Override']].forEach(([k, t]) => { const b = btn(t, 'v:' + k, 'is-' + k, () => { view = k; said = ''; draw(); }); b.setAttribute('aria-pressed', view === k); sw.append(b); });
    nowBox = el('div', 'rw-now');
    nodes.push(head, sw, nowBox);
    if (may?.may && !may.actions?.lift_override_set) nodes.push(el('div', 'note warn', 'The override needs the new version of the farmnet function.'));
    if (may && !may.may) nodes.push(el('div', 'hint', 'To read. The farm\'s Admin and Farm manager change it.'));
    nodes.push(view === 'A' ? autoPart() : overPart(), advancedPart());
    d.body.replaceChildren(...nodes);
    paintNow();
    d.body.scrollTop = top;
    if (had) d.body.querySelector(`[data-f="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
  }
  function slider(title, f, [min, max, step], value, text, on, set) {
    const s = el('section', 'rw-sec'), h = el('div', 'rw-row'), b = el('b', 'rw-bigval', text(value)), i = el('input', 'rw-range');
    i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = value ?? min; i.disabled = !on; i.dataset.f = f; i.setAttribute('aria-label', title); i.setAttribute('aria-valuetext', text(value));
    i.oninput = () => { const x = Number(i.value); set(x); b.textContent = text(x); i.setAttribute('aria-valuetext', text(x)); };
    h.append(el('h4', null, title), el('div', 'spacer'), b); s.append(h, i);
    return s;
  }

  // ── Auto ───────────────────────────────────────────────────────────────────
  function autoPart() {
    const box = el('div', 'rw-part'), on = can('climate_set') && !sending && S.auto !== null && !S.diy;
    if (S.over) {
      const n = el('div', 'note warn rw-row'); n.append(el('span', null, 'An override is running: the Auto height counts once it is over.'), el('div', 'spacer'));
      if (can('lift_override_set')) { const b = tagCmd(btn('Back to Auto', 'back', 'btn-primary', endOver), 'lift_override_set'); b.disabled = sending; n.append(b); }
      box.append(n);
    }
    if (S.auto === null) { box.append(el('div', 'note warn', 'FarmNet shows no Auto height for this motor.')); return box; }
    if (S.autoOn === false) box.append(el('div', 'note warn', 'Auto is switched off on FarmNet. Saving switches it on.'));
    const f = el('div', 'rw-foot'), say = saidBox('No change yet.'), undo = btn('Undo', 'undo', '', () => { ed = base; said = ''; draw(); });
    const save = tagCmd(btn(sending ? 'Sending…' : S.autoOn === false ? 'Save and switch on' : 'Save', 'save', 'btn-primary', saveAuto), 'climate_set');
    const tell = () => {
      if (dirty()) { say.className = 'hint rw-say'; say.textContent = `Change: height ${pct(base)} → ${pct(ed)}`; }
      undo.hidden = !dirty(); save.disabled = !on || (!dirty() && S.autoOn !== false);
    };
    const s = slider('Height', 'ah', [0, 100, 1], ed, pct, on, x => { ed = x; said = ''; tell(); });
    s.classList.add('is-auto');
    s.append(el('div', 'hint', S.diy ? 'This height follows periods of the day: it is changed on FarmNet.' : 'The lift stays at this height, with no time limit.'));
    f.append(say);
    if (may?.may) f.append(undo, save);
    tell();
    box.append(s, f);
    return box;
  }
  async function saveAuto() {
    if (sending) return;
    const want = ed, was = JSON.stringify([base, baseOn]);
    if (!(await fresh(() => JSON.stringify([S.auto, S.autoOn]) === was))) { if (S && !error) restart(); draw(); return; }
    if (!(await confirmDrawer('Change the Auto height?', `${S.auto === want ? `Auto is switched on at ${pct(want)}` : `Height ${pct(S.auto)} → ${pct(want)}`}. ${S.over ? 'The override goes on; the lift takes this height when it is over.' : 'The lift starts moving at once: make sure nobody is working on or under it.'}`, 'Change it'))) return;
    const set = (param, value) => ({ funId: Number(m.custom.fun.id), devId: where.devId, param, value });
    await send('Auto height', 'climate_set', { ghId: where.ghId, typeId: where.typeId, changes: [set('Position', want), ...(S.autoOn === false ? [set('Enable', S.onValue ?? 100)] : [])] });
  }

  // ── Override ───────────────────────────────────────────────────────────────
  const hText = h => (h < 1 ? '30 min' : `${n1(h)} h`);
  const until = h => { const e = new Date(Date.now() + h * 3600000); return fmtTime(e) + (e.toDateString() !== new Date().toDateString() ? ' tomorrow' : ''); };
  const then = () => (S.autoOn ? `back to Auto, ${pct(S.auto)}` : 'the override ends (Auto is switched off)');
  function overPart() {
    const box = el('div', 'rw-part'), on = can('lift_override_set') && !sending, say = el('div', 'hint rw-say');
    if (S.over) {
      const n = el('div', 'note warn rw-row'); n.append(el('span', null, `Running at ${pct(S.overPos)}${S.overLeft ? `, ${hoursOf(S.overLeft)} left` : ''}.`), el('div', 'spacer'));
      if (on) n.append(btn('End it now', 'end', 'btn-primary', endOver));
      box.append(n);
    }
    const tell = () => { say.textContent = `Until ${until(ov.hours)}, then ${then()}.`; };
    const time = slider('For', 'ot', [0.5, 24, 0.5], ov.hours, hText, on, x => { ov.hours = x; tell(); }), chips = el('div', 'rw-chips');
    [0.5, 1, 2, 4, 12, 24].forEach(h => { const b = btn(hText(h), 'oh' + h, 'rw-chip', () => { ov.hours = h; draw(); }); b.setAttribute('aria-pressed', ov.hours === h); b.disabled = !on; chips.append(b); });
    time.append(chips);
    box.append(slider('Height', 'op', [0, 100, 5], ov.pos, pct, on, x => { ov.pos = x; }), time);
    tell();
    const f = el('div', 'rw-foot');
    if (said) f.append(saidBox());
    f.append(say);
    if (may?.may) { const go = tagCmd(btn(sending ? 'Sending…' : S.over ? 'Start a new one' : 'Start override', 'go', S.over ? '' : 'btn-primary', startOver), 'lift_override_set'); go.disabled = !on; f.append(go); }
    box.append(f);
    return box;
  }
  const target = () => ({ ghId: where.ghId, typeId: where.typeId, devId: where.devId });
  async function startOver() {
    if (sending) return;
    const { pos, hours } = ov, minutes = Math.round(hours * 60);
    if (!(await confirmDrawer('Move the strawberry lift?', `To ${pct(pos)} until ${until(hours)}, then ${then()}. It starts moving at once: make sure nobody is working on or under it.`, 'Start override'))) return;
    await send('Override', 'lift_override_set', { ...target(), changes: pos === 0 ? { mode: 'close', minutes } : { mode: 'hold', value: pos, minutes } });
  }
  async function endOver() {
    if (sending) return;
    if (!(await confirmDrawer('End the override now?', S.autoOn ? `The lift goes back to Auto, ${pct(S.auto)}, at once: make sure nobody is working on or under it.` : 'Auto is switched off on FarmNet: nothing sets its height after this.', 'End it'))) return;
    await send('Override ended', 'lift_override_set', { ...target(), changes: { mode: 'off' } });
  }

  // ── Advanced: the rest, as FarmNet holds it ─────────────────────────────────
  function advancedPart() {
    const box = el('details', 'rw-adv');
    box.open = advanced; box.ontoggle = () => { advanced = box.open; };
    box.append(el('summary', null, 'Advanced'));
    const shown = { override: ['Enable', 'Timer', 'Position'], custom: ['Enable', 'Position'] };     // already on the page above
    ['custom', 'external', 'storm', 'rain', 'frost', 'config', 'prio'].forEach(k => {
      const list = (m[k]?.list || []).filter(p => p.EEN !== false && p.SF !== 0 && !shown[k]?.includes(p.N));
      if (!list.length) return;
      const sec = el('div', 'fc-params fvd-sec'); sec.append(el('div', 'cx-kind-label', m[k].fun.name));
      list.forEach(p => { const r = el('div', 'fc-param'); r.append(el('span', null, String(p.N).trim()), el('b', null, settingText(p) + (isDiy(p) ? ' (DIY)' : ''))); sec.append(r); });
      box.append(sec);
    });
    const row = el('div', 'rw-row'), b = btn(may?.may ? 'Change these…' : 'All settings…', 'adv', '', () => openSetpoints(fv, zone, dev));
    b.disabled = sending; row.append(el('div', 'spacer'), b); box.append(row);
    return box;
  }

  // ── sending ────────────────────────────────────────────────────────────────
  // read again just before a save: somebody may have changed it on FarmNet since the page was opened
  async function fresh(same) {
    sending = true; said = 'Reading FarmNet again…'; draw();
    let ok = false;
    try { ok = await read(); } finally { sending = false; }
    if (closed) return false;
    said = !ok ? 'Not sent: FarmNet could not be read again.' : same() ? '' : 'Not sent: FarmNet changed since this page was opened. These are its values now.';
    if (said) toast(said, 'bad');
    draw();
    return !said;
  }
  async function send(title, cmd, args) {
    sending = true; said = `${title}: sending…`; draw();
    try {
      const r = await runCommand(cmd, args, { ctx: { farm: unit } });
      said = r?.warning ? `Stopped: sent, but ${r.warning}` : `${title}: done, and read back on FarmNet.`;
      toast(said, r?.warning ? 'bad' : 'ok');
      if (!r?.warning && cmd === 'climate_set') ed = base;      // a height not saved stays when only the override was ended
    } catch (e) { said = `Stopped: ${e.message || e}`; toast(said, 'bad'); }
    finally {
      const ok = await read();
      sending = false;
      if (!closed) { if (ok && !dirty()) restart(); draw(); }
      after?.();
    }
  }

  // ── running ────────────────────────────────────────────────────────────────
  let turn = 0;
  const timer = setInterval(async () => {
    if (closed || reading || sending || document.hidden || ++turn % ((S?.moving ? 1 : REST) * farmnetSlow())) return;
    reading = true;
    try {
      await read();
      // never under somebody's hand: a slider being held, a change not saved, a question open
      if (closed || sending) return;
      if (dirty() || d.body.contains(document.activeElement?.closest?.('input'))) { paintNow(); return; }
      if (S) restart();
      draw();
    } finally { reading = false; }
  }, TICK);
  (async () => {
    reading = true;
    const [, x] = await Promise.all([read(), soft(mayChange(unit))]);
    reading = false;
    may = x.v || null;
    if (S) restart();
    draw();
  })();
}
