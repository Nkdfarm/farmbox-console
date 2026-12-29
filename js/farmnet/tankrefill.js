// FarmNet › Irrigation: the settings icon on a tank (owner, 29 Dec 2026: "refill icon is for change the automatic refill parameter").
// A water-in tank: the level its automatic refill starts at and the one it stops at, kept by FarmNet in the tank's own settings
// (tank_param; SAL, EAL), changed by the farm's Admin and Farm manager through tank_refill_set, which changes those two numbers and
// nothing else. The day tank: the window of the mixing program that fills it (mixing.js), its recipe and its levels.
// What FarmNet does not show, or shows with no sound limits, is told and not guessed: it is changed on FarmNet then.
import { el, drawer, toast, busy, confirmDrawer, icon, loading } from '../ui.js';
import { askNow, bad, keptAtOf, num, NO_SENSOR } from './shell.js';
import { refillLimits, refillWrong } from './irrigation-records.js';
import { levelFields } from './mixing.js';
import { runCommand, tagCmd } from '../registry.js';

export function gearIcon(name, press) {
  const b = el('button', 'ir-act ir-gear'); b.type = 'button'; b.append(icon('sliders'));
  b.title = `Automatic refill of ${name}: when it starts and stops`;
  b.setAttribute('aria-label', `Automatic refill settings, ${name}`);
  b.onclick = press;
  return b;
}

let open = false;   // one window at a time (a double press)
export async function openTankRefill(ctx, c, t) {
  if (open) return;
  open = true;
  let dirty = () => false;
  const d = drawer(`Automatic refill · ${t.name}`, 'as FarmNet holds it', {
    guard: () => (dirty() ? confirmDrawer('Leave without saving?', 'What you changed is not sent to FarmNet.', 'Leave') : true),
    onClose: () => { open = false; },
  });
  d.body.append(loading('Reading the tank…'));
  let dev;
  try { dev = (await askNow(ctx.farm, 'tank_param', { id: c.id, devId: t.id }))?.DEV; }
  catch (e) {
    // a farmnet function older than this window
    d.body.replaceChildren(bad(/unknown action|unknown/i.test(e.message) ? 'The server does not read the refill of a tank yet: it comes with the next update of the FarmNet function.' : e.message));
    return;
  }
  if (!dev || Number(dev.ID) !== Number(t.id)) { d.body.replaceChildren(bad('FarmNet did not send this tank.')); return; }
  d.body.textContent = '';
  const lim = refillLimits(dev), raw = keptAtOf(c.status?.v) === null ? num((t.dataList || []).find(x => Number(x.T) === 52 || x.N === 'Level')?.V) : null;
  const level = raw === null || NO_SENSOR(raw) ? null : raw;
  if (lim.error) { d.body.append(el('div', 'note', lim.error)); return; }
  const was = { start: lim.start, stop: lim.stop }, want = { ...was };
  if (!ctx.may) {
    [['Starts refilling at', was.start], ['Stops refilling at', was.stop], ['Now', level]].forEach(([k, v]) => { const r = el('div', 'fc-param'); r.append(el('span', null, k), el('b', null, v === null ? '—' : `${v} cm`), el('span')); d.body.append(r); });
    d.body.append(el('div', 'hint', 'Only the farm admin and farm manager change it.'));
    return;
  }
  d.body.append(levelFields(lim, want, level, { wrong: () => refillWrong(want.start, want.stop, lim), note: 'The tank refills by itself between these two levels.' }),
    el('div', 'hint', 'Its pump, valves and sensors are changed on FarmNet only.'));
  dirty = () => want.start !== was.start || want.stop !== was.stop;
  const save = tagCmd(el('button', 'btn btn-primary', 'Save…'), 'tank_refill_set', t.id);
  save.onclick = async () => {
    if (save.disabled) return;
    if (!dirty()) { toast('Nothing was changed'); return; }
    const wrong = refillWrong(want.start, want.stop, lim);
    if (wrong) { toast(wrong, 'bad'); return; }
    save.disabled = true;
    const ch = {}; if (want.start !== was.start) ch.start = want.start; if (want.stop !== was.stop) ch.stop = want.stop;
    const text = `Starts at ${was.start} → ${want.start} cm, stops at ${was.stop} → ${want.stop} cm.${level !== null && level <= want.start ? ` The tank is at ${level} cm: it may start filling at once.` : ''}`;
    if (!(await confirmDrawer(`Change the refill of ${t.name} on FarmNet?`, text, 'Change it'))) { save.disabled = false; return; }
    busy(save, true, 'Sending…');
    try {
      const r = await runCommand('tank_refill_set', { id: c.id, devId: t.id, changes: ch }, { ctx });
      toast(`Refill of ${t.name} changed — FarmNet: ${r?.msg || 'OK'}`, 'ok');
      if (r?.warning) toast(r.warning, 'bad');
    } catch (e) { toast(e.message, 'bad'); busy(save, false, 'Save…'); return; }
    dirty = () => false;
    d.close();
    setTimeout(ctx.redraw, 1200);
  };
  d.footer.append(save);
}
