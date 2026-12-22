// Farm view › a roof window's settings (owner, 20 Dec 2026: "modify the storm limits and a cap, and the temperature setting
// loop"), opened from "Change its settings…" of the window's panel (device.js) by the farm's Admin and Farm manager. This window
// only: the others keep theirs. Read fresh, one question with every old and new value, then
//   climate_set      its largest opening, its temperature, P and I (FarmNet's Vent. Ctrl. block)
//   climate_set      its release delay (Storm Limit block; with the storm code, 0316)
//   vent_storm_set   its two storm limits (the storm code too); the closed position stays on FarmNet
//   vent_side_set    the angle up to which the wind counts as on its side: one wind signal for all the windows of that side, said so
// No copy is kept: the operation log holds the old values, and setting them again undoes it.
import { el, drawer, toast, busy, confirmDrawer, loading, field } from '../ui.js';
import { bad, soft } from '../farmnet/shell.js';
import { runCommand, tagCmd } from '../registry.js';
import { isTrial, pointOf } from './windmath.js';
import { LIMITS, LOOP, SIDE, STORM, arcOf, sideOfSignal, field1, limitsOf, RELEASE, ventDiff, ventSteps, ventWarn, ventWrong } from './ventplan.js';

let open = false;   // one editor at a time (a double press)
// v: { name, label, zone, side: the plan's slope, or none }; read(): → { m: its model (params.js deviceOf) with ghId and typeId, rule, ruleErr } read from FarmNet now;
// storm: the farmnet function knows vent_storm_set; side: and vent_side_set; after(): the panel behind reads again
export async function openVentEdit(unit, v, read, { storm = true, side = true, after } = {}) {
  if (open) return;
  open = true;
  let dirty = () => false;
  const w = drawer(`${v.label} — change its settings`, `${v.name} · ${v.zone}`, {
    guard: () => (dirty() ? confirmDrawer('Leave without saving?', 'What you changed is not sent to FarmNet.', 'Leave') : true),
    onClose: () => { open = false; },
  });
  w.body.append(loading('Reading FarmNet…'));
  const got = await soft(read());
  w.body.textContent = '';
  const m = got.v?.m;
  if (got.e || !m) { w.body.append(bad('FarmNet: ' + (got.e || got.v?.error || `it sent no settings for ${v.name}.`))); return; }

  const f = {}, was = {}, st = {};
  LOOP.forEach(([k, param]) => { f[k] = field1(m.vent?.get(param)); if (f[k]) was[k] = f[k].was; });
  const lim = limitsOf(got.v.rule);
  if (lim) { was.wind = lim.wind; was.calm = lim.calm; }
  const input = (k, label, unit, lo, hi, d, help) => {
    const i = el('input', 'input'); i.type = 'number'; i.inputMode = 'decimal'; i.value = String(was[k]);
    if (lo !== null) i.min = String(lo);
    if (hi !== null) i.max = String(hi);
    i.step = d > 0 ? '0.1' : '1';
    i.oninput = () => { st[k] = i.value.trim() === '' ? null : Number(Number(i.value).toFixed(Math.min(d, 2))); };
    return field(`${label} (${unit})`, i, help);
  };
  const part = title => { const s = el('div', 'fvd-form'); s.append(el('div', 'cx-kind-label', title)); w.body.append(s); return s; };

  const loop = part('Opening and temperature');
  LOOP.forEach(([k, , label, unit, help]) => {
    const x = f[k];
    if (!x) return;
    if (x.fixed) { loop.append(el('div', 'hint', `${label}: ${x.was} ${unit}, ${x.fixed}.`)); return; }
    loop.append(input(k, label, unit, x.lo, x.hi, x.d, help));
  });
  if (!LOOP.some(([k]) => f[k])) loop.append(el('div', 'hint', 'FarmNet holds no ventilation control for this window.'));

  const box = part('Storm limit: it closes above');
  if (got.v.ruleErr) box.append(bad(`The storm limits could not be read: ${got.v.ruleErr}`));
  else if (!storm) box.append(el('div', 'hint', 'The storm limits cannot be changed from here yet: the platform\'s FarmNet function has to be updated.'));
  else if (!lim) box.append(el('div', 'hint', 'Its storm limits are the whole roof\'s: they are set together on the Roof windows page.'));
  else {
    const two = el('div', 'ir-targets');
    LIMITS.forEach(([k, label, unit]) => two.append(input(k, label, unit, STORM[k][0], STORM[k][1], 0)));   // whole m/s only (owner, 21 Dec 2026)
    tagCmd(two, 'vent_storm_set', m.storm.dev.id);
    box.append(two, el('div', 'hint', `The first counts while "${lim.signal}" is on, the second otherwise. Between ${STORM.wind[0]} and ${STORM.wind[1]} m/s on its side, up to ${STORM.calm[1]} otherwise: Naked Heart's bounds, not FarmNet's.`));
    if (isTrial(lim.signal)) box.append(el('div', 'note', 'It follows the corrected wind reading of 20 Dec 2026, still named "Trial" on FarmNet.'));
  }
  if (lim === null || !storm) { delete was.wind; delete was.calm; }
  // with every logic: how long the wind stays lower before it opens again. Part of the storm protection: the storm code is asked (0316)
  f.release = field1(m.storm?.get('Release Delay'));
  if (f.release && !f.release.fixed) {
    was.release = f.release.was;
    box.append(input('release', 'Opens again once the wind stayed under the limit for', 's', RELEASE[0], RELEASE[1], 0, 'Shorter opens sooner after a gust and moves the window more often.'));
  }

  // from which angle the wind counts as on its side
  const sg = lim && sideOfSignal(got.v.signal), sideName = sg?.side === 'S' ? 'south' : 'north';
  if (lim) {
    const turn = part(sg ? `Wind direction: all the ${sideName} windows` : 'Wind direction');
    if (got.v.signalErr) turn.append(bad(`The wind signal could not be read: ${got.v.signalErr}`));
    else if (!sg) turn.append(el('div', 'hint', `"${lim.signal}" is not a signal known here: its angle is changed on FarmNet.`));
    else if (!side) turn.append(el('div', 'hint', 'The angle cannot be changed from here yet: the platform\'s FarmNet function has to be updated.'));
    else {
      was.angle = sg.angle;
      const arc = el('div', 'hint'), tell = () => {
        const a = st.angle ?? was.angle, [x, y] = arcOf(sg.side, a, got.v.face);
        arc.textContent = `Wind from ${x}° (${pointOf(x)}) round to ${y}° (${pointOf(y)}) counts as on the ${sideName} side, once over ${sg.over} m/s. In any other wind the second storm limit applies.`;
      };
      const row = input('angle', 'Wind counts as on this side up to', '° left or right of straight on', SIDE[0], SIDE[1], 0, `Wider closes sooner. Between ${SIDE[0]} and ${SIDE[1]}. The change applies to every ${sideName} window, not this one alone.`);
      row.addEventListener('input', tell); tell();
      turn.append(tagCmd(row, 'vent_side_set', m.storm.dev.id), arc);
    }
  }
  if (!Object.keys(was).some(k => !f[k]?.fixed)) return;

  const changed = () => ventDiff(was, st);
  dirty = () => changed().length > 0;
  const save = tagCmd(el('button', 'btn btn-primary', 'Save…'), 'climate_set');
  save.onclick = async () => {
    if (save.disabled) return;
    const diff = changed();
    if (!diff.length) { toast('Nothing changed'); return; }
    const wrong = ventWrong(diff, was, st, f, m.vent?.n('Min Position') ?? null);
    if (wrong) { toast(wrong, 'bad'); return; }
    save.disabled = true;
    const warn = ventWarn(diff);
    const one = diff.filter(c => c.key !== 'angle'), turn = diff.find(c => c.key === 'angle'), line = c => `${c.label}: ${c.from} → ${c.to} ${c.unit}`;
    const say = `${one.length ? `${v.label} (${v.name}), this window only. ${one.map(line).join('. ')}.` : ''}${turn ? `${one.length ? ' ' : ''}All the ${sideName} windows. ${line(turn)}.` : ''}${warn.length ? ' ' + warn.join(' ') : ''}`;
    if (!(await confirmDrawer(turn ? `Change all the ${sideName} windows on FarmNet?` : 'Change this window on FarmNet?', say, 'Change it', diff.some(c => (c.key in STORM && c.to > c.from) || (c.key === 'angle' && c.to < c.from))))) { save.disabled = false; return; }
    busy(save, true, 'Sending…');
    let sent = 0, warned = false;
    const stormBox = {};   // the storm code, asked once for this save
    for (const s of ventSteps(diff)) {
      const args = s.command === 'climate_set'
        ? { ghId: m.ghId, typeId: m.typeId, changes: s.changes.map(c => ({ funId: Number(m[s.block || 'vent'].fun.id), devId: Number(m[s.block || 'vent'].dev.id), ...c })) }
        : { ghId: m.ghId, typeId: m.typeId, devId: Number(m.storm.dev.id), ...(s.command === 'vent_storm_set' && v.side ? { side: v.side } : {}), changes: s.changes };
      try {
        const r = await runCommand(s.command, args, { ctx: { farm: unit, stormBox } });
        if (r?.warning) { warned = true; toast(r.warning, 'bad'); }
        sent++;
        s.keys.forEach(k => { was[k] = st[k]; });      // on FarmNet already: a second press sends only the rest
      } catch (e) {
        const what = s.block === 'storm' ? 'The release delay' : s.command === 'climate_set' ? 'The opening and the temperature' : s.command === 'vent_side_set' ? 'The wind direction' : 'The storm limits';
        w.body.prepend(el('div', 'note bad', `${what}: ${e.message}.${sent ? ' The other settings were changed already.' : ''}`));
        w.body.scrollTop = 0;
        busy(save, false, 'Save…');
        after?.();
        return;
      }
    }
    if (!warned) toast(`${v.label} changed on FarmNet`, 'ok');
    dirty = () => false;
    w.close();
    after?.();
  };
  w.footer.append(el('div', 'spacer'), save);
}
