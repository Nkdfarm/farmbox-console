// Farm view › one device, one simple page: Auto, Override and (where it has one) Off, the rest of its settings under Advanced. The frame shared
// by the strawberry lift (liftpage.js), the shade screens (shadepage.js), the fogging and the fans (switchpage.js), so that they look and work alike (owner, 24 Dec 2026: "same visual
// and logic standard for almost all pages"); the look is the Roof windows page's (roofwind.js, the rw- styles).
//   Auto      what the kind says (K.auto), sent with climate_set; switched on with it when it was off
//   Override  a position for 30 min to 24 h, FarmNet's Override Ctrl at priority 1 (K.overCmd); FarmNet ends it itself
//   Off       only where the kind has one (K.off): its automatic control switched off, its settings kept
//   Advanced  every other setting of the device as FarmNet holds it, changed in the Setpoints editor
// Reads through askNow (never a kept copy shown as fresh). The kind K:
//   title, overCmd, state(m) → S (over, overPos, overLeft, moving, autoOn, onValue, offValue, held, onDiy: its on/off follows DIY periods …),
//   word(S) (the Auto word), auto { name, noneText, lockText(S), start(S) → {…} | null, sliders(S), hint(ed, S), change(from, to, S), changes(m, from, to), askTitle, ask(S, text, to) },
//   over { title, ask(text, S), end(S), heldText(S), back(S), onOff?: no position, it is on; hours? { list, start } }, now?(S), overWord?(S), off? { text, ask, block }, more?(m, ask, where, unit, zone) (one more read), notes?(m, S, view), blocks, shown, names?
import { el, drawer, toast, confirmDrawer, fmtTime } from '../ui.js';
import { askNow, soft, mayChange, farmnetSlow } from '../farmnet/shell.js';
import { WM2, isKlux, toWm2 } from '../farmnet/light.js';
import { runCommand, tagCmd } from '../registry.js';
import { deviceOf, typeOfDevice, val, optName, isDiy } from './params.js';
import { hoursOf } from './roofwindmath.js';
import { openSetpoints } from './device.js';

const TICK = 10000, REST = 3;      // read every 10 s while it moves, every 30 s at rest
export const n1 = x => (x === null || x === undefined ? '—' : String(Math.round(x * 10) / 10));
export const pct = x => (x === null || x === undefined ? '—' : `${n1(x)} %`);

// a setting in words: on/off and times carry no unit on FarmNet, only their bounds tell them
export function settingText(p) {
  if (/signal/i.test(p.N) && String(p.LN ?? '').trim()) return String(p.LN).trim();      // a signal: its name
  const x = val(p.V), top = val(p.H), unit = String(p.U ?? '').trim().replace('分钟', 'min');
  if (optName(p)) return optName(p);
  if (x === null) return '—';
  if (isKlux(unit)) return `${Math.round(toWm2(x))} ${WM2} (${n1(x)} Klux)`;
  if (!unit && top === 86400) return x < 60 ? `${n1(x)} s` : x % 60 ? `${Math.floor(x / 60)} min ${n1(x % 60)} s` : x < 3600 ? `${x / 60} min` : hoursOf(x);
  if (!unit && (top === 100 || top === 1) && !/priority/i.test(p.N)) return x > 0 ? 'yes' : 'no';
  return `${Math.round(x * 100) / 100}${unit ? ' ' + unit : ''}`;
}

let openNow = null;
// devs: more devices of the same kind in the house (three fans): one page, a row of buttons to go from one to the other
export function openMode(fv, { dev, zone, place, devs = [] }, K, { after } = {}) {
  openNow?.();
  const unit = fv.farm;
  let closed = false, m = null, S = null, at = null, error = null, may = null, view = null, sending = false, reading = false, said = '', advanced = false;
  let ed = null, base = null, baseOn = null, seq = 0;   // the Auto settings: what is asked, what FarmNet held when they were drawn, and whether Auto was on
  const times = K.over.hours || { list: [0.5, 1, 2, 4, 12, 24], start: 1 };
  let ov = { pos: 50, hours: times.start }, where = {};
  const autoBlock = () => (typeof K.auto.block === 'function' ? K.auto.block(S) : K.auto.block);
  const dirty = () => ed !== null && JSON.stringify(ed) !== JSON.stringify(base);
  const d = drawer(K.title, unit.name || '', {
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
    const my = ++seq, where0 = where;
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
      if (K.more) await K.more(got, (action, args) => askNow(unit, action, args), where, unit, zone);
      return got;
    })());
    if (closed || my !== seq || where0 !== where) return false;
    error = r.e || null;
    if (r.e) return false;
    m = r.v; S = K.state(m); at = new Date();
    return true;
  }
  const restart = () => { base = K.auto.start(S); baseOn = S.autoOn; ed = base && { ...base }; };
  const say = t => (typeof t === 'function' ? t(S) : t);      // a text of the kind that may depend on the reading
  const can = a => !!(may?.may && may.actions?.[a]);

  // another device of the house: a page of its own, read from the start
  async function pick(name) {
    if (name === dev || sending) return;
    if (dirty() && !(await confirmDrawer('Leave without saving?', 'What you changed is not sent to FarmNet.', 'Leave'))) return;
    dev = name; m = S = at = error = view = ed = base = baseOn = null; said = ''; where = {}; ov = { pos: 50, hours: times.start };
    draw();
    await read();
    if (closed || dev !== name) return;
    if (S) restart();
    draw();
  }

  // ── drawing ────────────────────────────────────────────────────────────────
  const btn = (text, f, cls, on) => { const b = el('button', 'btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; if (f) b.dataset.f = f; b.onclick = on; return b; };
  const saidBox = rest => el('div', (/^(Stopped|Not sent)/.test(said) ? 'note bad' : 'hint') + ' rw-say', said || rest || '');
  // what changes by itself: the time of the reading and its error, what the device does now and its notes. Drawn at every reading, also under somebody's hand
  let errBox = null, nowBox = null, noteBox = null;
  function paintNow() {
    if (closed) return;
    stamp.textContent = at ? `Read ${fmtTime(at)}` : 'Not read yet';
    if (errBox) { errBox.hidden = !error; errBox.textContent = error ? `FarmNet: ${error}` : ''; }
    if (S && nowBox) nowBox.textContent = dev + (K.now ? ` · ${K.now(S)}` : '');
    if (S && noteBox) noteBox.replaceChildren(...(K.notes?.(m, S, view) || []).map(t => el('div', 'note warn', t)));
  }
  const views = [['A', 'Auto'], ['O', 'Override'], ...(K.off ? [['X', 'Off']] : [])];
  const offWord = K.off ? 'OFF' : 'AUTO off';
  function draw() {
    if (closed) return;
    const top = d.body.scrollTop, had = document.activeElement?.dataset?.f, nodes = [];
    errBox = el('div', 'note bad'); nodes.push(errBox);
    if (devs.length > 1) {
      const row = el('div', 'rw-chips'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Which one');
      devs.forEach(x => { const b = btn(K.devName?.(x) ?? x, 'd:' + x, 'rw-chip is-dev', () => pick(x)); b.setAttribute('aria-pressed', x === dev); b.disabled = sending; row.append(b); });
      nodes.push(row);
    }
    if (!S) { if (!error) nodes.push(el('div', 'hint', 'Reading FarmNet…')); d.body.replaceChildren(...nodes); paintNow(); return; }
    if (!view) view = S.over ? 'O' : K.off && S.autoOn === false ? 'X' : 'A';
    const head = el('div', 'rw-head'), names = el('div');
    names.append(el('h3', null, place || zone), nowBox = el('div', 'hint'));
    head.append(names, el('div', 'spacer'), el('span', 'rw-word is-' + (S.over ? 'over' : S.autoOn ? 'auto' : 'off'), S.over ? K.overWord?.(S) ?? `OVR ${pct(S.overPos)}` : S.autoOn ? K.word(S) : S.autoOn === null ? '—' : offWord));
    const sw = el('div', 'rw-switch' + (views.length === 2 ? ' is-two' : '')); sw.setAttribute('role', 'group'); sw.setAttribute('aria-label', K.off ? 'Auto, override or off' : 'Auto or override');
    views.forEach(([k, t]) => { const b = btn(t, 'v:' + k, 'is-' + k, () => { view = k; said = ''; draw(); }); b.setAttribute('aria-pressed', view === k); sw.append(b); });
    nodes.push(head, sw);
    if (S.held) nodes.push(el('div', 'note warn', K.over.heldText(S)));
    noteBox = el('div', 'rw-notes'); nodes.push(noteBox);
    if (may?.may && !may.actions?.[K.overCmd]) nodes.push(el('div', 'note warn', 'The override needs the new version of the farmnet function.'));
    if (may && !may.may) nodes.push(el('div', 'hint', 'To read. The farm\'s Admin and Farm manager change it.'));
    nodes.push(view === 'A' ? autoPart() : view === 'O' ? overPart() : offPart(), advancedPart());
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
    s.show = x => { i.value = x; b.textContent = text(x); i.setAttribute('aria-valuetext', text(x)); };
    return s;
  }
  // over a page that is not the override's: one is running, and it goes first
  function overNote(text, label) {
    const n = el('div', 'note warn rw-row'); n.append(el('span', null, text), el('div', 'spacer'));
    if (can(K.overCmd)) { const b = tagCmd(btn(label, 'back', 'btn-primary', endOver), K.overCmd); b.disabled = sending; n.append(b); }
    return n;
  }

  // ── Auto ───────────────────────────────────────────────────────────────────
  function autoPart() {
    const A = K.auto, all = A.sliders(S), lock = A.lockText(S), box = el('div', 'rw-part'), on = can('climate_set') && !sending && ed !== null && !lock;
    if (S.over) box.append(overNote(`An override is running: the ${A.name} counts once it is over.`, S.autoOn === false && K.off ? 'End the override' : 'Back to Auto'));
    if (ed === null) { box.append(el('div', 'note warn', A.noneText)); return box; }
    if (S.autoOn === false) box.append(el('div', 'note warn', all.length ? 'Auto is switched off on FarmNet. Saving switches it on.' : 'Auto is switched off on FarmNet.'));
    const f = el('div', 'rw-foot'), say = saidBox(all.length ? 'No change yet.' : ''), undo = btn('Undo', 'undo', '', () => { ed = { ...base }; said = ''; draw(); });
    const save = tagCmd(btn(sending ? 'Sending…' : S.autoOn === false ? (all.length ? 'Save and switch on' : 'Switch Auto on') : 'Save', 'save', 'btn-primary', saveAuto), 'climate_set');
    const hint = el('div', 'hint');
    const tell = () => {
      if (dirty()) { say.className = 'hint rw-say'; say.textContent = `Change: ${A.change(base, ed, S)}`; }
      hint.textContent = lock || A.hint(ed, S);
      undo.hidden = !dirty(); save.disabled = !on || (!dirty() && S.autoOn !== false);
    };
    let last = null;
    const drawn = [], info = A.info?.(S);
    if (info) box.append(el('div', 'rw-sec', info));
    all.forEach(x => {
      last = slider(x.title, x.f, x.range, x.get(ed), x.text, on, v => { ed = x.set(ed, v, base); drawn.forEach(o => { if (o.x !== x) o.s.show(o.x.get(ed)); }); said = ''; tell(); });
      drawn.push({ x, s: last });
      last.classList.add('is-auto');
      box.append(last);
    });
    last?.append(hint);
    f.append(say);
    if (may?.may && (all.length || S.autoOn === false)) f.append(undo, save);
    tell();
    if (f.children.length > 1 || say.textContent) box.append(f);
    return box;
  }
  const now = () => JSON.stringify([K.auto.start(S), S.autoOn]);
  async function saveAuto() {
    if (sending) return;
    const want = { ...ed }, was = JSON.stringify([base, baseOn]);
    if (!(await fresh(() => now() === was))) { if (S && !error) restart(); draw(); return; }
    const from = K.auto.start(S), text = JSON.stringify(from) === JSON.stringify(want) ? '' : K.auto.change(from, want, S);
    if (!(await confirmDrawer(K.auto.askTitle, K.auto.ask(S, text, want), 'Change it'))) return;
    const list = K.auto.changes(m, from, want);
    if (S.autoOn === false) list.push([autoBlock(), 'Enable', S.onValue ?? 100]);
    await send(K.auto.title, 'climate_set', setArgs(list));
  }
  const setArgs = list => ({ ghId: where.ghId, typeId: where.typeId, changes: list.map(([k, param, value]) => ({ funId: Number(m[k].fun.id), devId: where.devId, param, value })) });

  // ── Off ────────────────────────────────────────────────────────────────────
  function offPart() {
    const box = el('div', 'rw-part'), off = S.autoOn === false, f = el('div', 'rw-foot');
    if (S.over) box.append(overNote(off ? 'An override is running: Off counts once it is over.' : 'An override is running: end it, or wait for its end, and Off counts then.', 'End the override'));
    if (S.onDiy) box.append(el('div', 'note warn', S.rule ? 'It follows a rule set on FarmNet: it is switched off there. The override works from here.' : 'Its on/off follows periods of the day: it is changed on FarmNet.'));
    box.append(el('div', 'rw-sec', off ? say(K.off.isText) : say(K.off.text)), f);
    f.append(saidBox());
    if (may?.may) {
      const b = tagCmd(btn(sending ? 'Sending…' : off ? 'Switch Auto on' : 'Switch off', 'off', 'btn-primary', () => setAuto(off)), 'climate_set');
      b.disabled = sending || !can('climate_set') || S.autoOn === null || S.onDiy === true; f.append(b);
    }
    return box;
  }
  async function setAuto(on) {
    if (sending) return;
    const was = S.autoOn;
    if (!(await fresh(() => S.autoOn === was && !S.onDiy))) return;
    if (!(await confirmDrawer(on ? 'Switch Auto on?' : K.off.askTitle, on ? K.off.onAsk(S) : say(K.off.ask), on ? 'Switch Auto on' : 'Switch off'))) return;
    await send(on ? 'Auto' : 'Off', 'climate_set', setArgs([[autoBlock(), 'Enable', on ? S.onValue ?? 100 : S.offValue ?? 0]]), true);
  }

  // ── Override ───────────────────────────────────────────────────────────────
  const hText = h => (h < 1 ? `${Math.round(h * 60)} min` : Number.isInteger(Math.round(h * 60) / 30) ? `${n1(h)} h` : hoursOf(Math.round(h * 60) * 60));
  const until = h => { const e = new Date(Date.now() + h * 3600000); return fmtTime(e) + (e.toDateString() !== new Date().toDateString() ? ' tomorrow' : ''); };
  function overPart() {
    const box = el('div', 'rw-part'), on = can(K.overCmd) && !sending, say = el('div', 'hint rw-say');
    if (S.over) {
      const n = el('div', 'note warn rw-row'); n.append(el('span', null, `${K.over.onOff ? 'On by override' : `Running at ${pct(S.overPos)}`}${S.overLeft ? `, ${hoursOf(S.overLeft)} left` : ''}.`), el('div', 'spacer'));
      if (on) n.append(tagCmd(btn('End it now', 'end', 'btn-primary', endOver), K.overCmd));
      box.append(n);
    }
    const tell = () => { say.textContent = `Until ${until(ov.hours)}, then ${K.over.back(S)}.`; };
    const time = slider('For', 'ot', [Math.min(0.5, times.list[0]), times.list[times.list.length - 1], times.list[0] < 0.5 ? times.list[0] : 0.5], ov.hours, hText, on, x => { ov.hours = x; tell(); }), chips = el('div', 'rw-chips');
    times.list.forEach(h => { const b = btn(hText(h), 'oh' + h, 'rw-chip', () => { ov.hours = h; draw(); }); b.setAttribute('aria-pressed', Math.abs(ov.hours - h) < 0.001); b.disabled = !on; chips.append(b); });
    time.append(chips);
    if (!K.over.onOff) box.append(slider(K.over.title, 'op', [0, 100, 5], ov.pos, pct, on, x => { ov.pos = x; }));
    box.append(time);
    tell();
    const f = el('div', 'rw-foot');
    if (said) f.append(saidBox());
    f.append(say);
    if (may?.may) { const go = tagCmd(btn(sending ? 'Sending…' : S.over ? 'Start a new one' : 'Start override', 'go', S.over ? '' : 'btn-primary', startOver), K.overCmd); go.disabled = !on; f.append(go); }
    box.append(f);
    return box;
  }
  const target = () => ({ ghId: where.ghId, typeId: where.typeId, devId: where.devId });
  async function startOver() {
    if (sending) return;
    const { pos, hours } = ov, minutes = Math.round(hours * 60);
    if (!(await confirmDrawer(K.over.askTitle, K.over.ask(`${K.over.onOff ? 'On' : `To ${pct(pos)}`} until ${until(hours)}, then ${K.over.back(S)}.`, S), 'Start override'))) return;
    await send('Override', K.overCmd, { ...target(), changes: K.over.onOff ? { mode: 'on', minutes } : pos === 0 ? { mode: 'close', minutes } : { mode: 'hold', value: pos, minutes } });
  }
  async function endOver() {
    if (sending) return;
    if (!(await confirmDrawer('End the override now?', K.over.end(S), 'End it'))) return;
    await send('Override ended', K.overCmd, { ...target(), changes: { mode: 'off' } });
  }

  // ── Advanced: the rest, as FarmNet holds it ─────────────────────────────────
  function advancedPart() {
    const box = el('details', 'rw-adv');
    box.open = advanced; box.ontoggle = () => { advanced = box.open; };
    box.append(el('summary', null, 'Advanced'));
    const shown = typeof K.shown === 'function' ? K.shown(S) : K.shown;
    K.blocks.forEach(k => {
      const list = (m[k]?.list || []).filter(p => p.EEN !== false && p.SF !== 0 && !shown[k]?.includes(p.N));   // shown: already on the page above
      if (!list.length) return;
      const sec = el('div', 'fc-params fvd-sec'); sec.append(el('div', 'cx-kind-label', m[k].fun.name));
      list.forEach(p => { const r = el('div', 'fc-param'), name = String(p.N).trim(); r.append(el('span', null, K.names?.[name] || name), el('b', null, settingText(p) + (isDiy(p) ? ' (DIY)' : ''))); sec.append(r); });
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
  // keep: only the on/off was sent, a change of the Auto settings not saved yet stays
  async function send(title, cmd, args, keep = false) {
    sending = true; said = `${title}: sending…`; draw();
    try {
      const r = await runCommand(cmd, args, { ctx: { farm: unit } });
      said = r?.warning ? `Stopped: sent, but ${r.warning}` : `${title}: done, and read back on FarmNet.`;
      toast(said, r?.warning ? 'bad' : 'ok');
      if (!r?.warning && cmd === 'climate_set' && !keep) ed = base;      // a change not saved stays when only the override was ended
    } catch (e) { said = `Stopped: ${e.message || e}`; toast(said, 'bad'); }
    finally {
      const ok = await read();
      sending = false;
      if (ok && keep) baseOn = S.autoOn;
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
