// Refill mode on screen (owner, 19 Dec 2026): the button and the panel on FarmNet › Irrigation, the bar every page shows while a
// refill is open, and what the device alerts (notify.js) tell. What a refill is: refill-state.js.
//   start   refill_start pauses the one mixer on FarmNet for a day (its longest) and reads it back; no program is switched
//   open    the panel says "Safe to refill" only when FarmNet, read just now, shows the mixer paused and not mixing
//   finish  refill_end starts the mixer again, after the person ticked what has to be put back by hand at the tanks
import { el, drawer, icon, toast, busy, fmtTime, farmLocal } from '../ui.js';
import { askNow, commandLog, soft } from './shell.js';
import { runCommand, tagCmd } from '../registry.js';
import { refillRows, refillAt, takesRecipe, lookAt, spanText } from './refill-state.js';

const changed = () => dispatchEvent(new Event('fbc:refill'));   // the bar is drawn again at once
const tell = (r, ok) => { toast(r?.warning ? r.warning : ok, r?.warning ? 'bad' : 'ok'); };

// ── for every page: the bar, and the device alerts ─────────────────────────
// the log's rows for a page of FarmNet (kept like its other reads)
export const refillLog = farm => refillRows(n => commandLog(farm, n), Date.now(), farm.id);
// a unit's open refills with what FarmNet shows of them. One look a minute: the bar and the device alerts share it
const looks = new Map();
export function refillWatch(unit, open, now = false) {
  const key = `${unit.id}|${open.map(r => r.id).join()}`, kept = looks.get(key);
  if (!now && kept && Date.now() - kept.at < 60000) return kept.v;
  const v = watch(unit, open);
  if (looks.size > 8) looks.clear();
  looks.set(key, { at: Date.now(), v });
  return v;
}
function watch(unit, open) {
  return Promise.all(open.map(async r => {
    const d = await soft(askNow(unit, 'irrigation_detail', { id: r.centre }));
    const progs = await soft(askNow(unit, 'fert_programs', { id: r.centre, devId: r.mixer }));
    const pars = await Promise.all((Array.isArray(progs.v) ? progs.v : []).map(p => soft(askNow(unit, 'mix_param', { id: r.centre, proId: p.ID }))));
    return { unit, refill: r, look: lookAt(r, { detail: d.v, at: d.v ? Date.now() : null, pars: pars.map(x => x.v).filter(Boolean) }) };
  }));
}
export function paintRefillBar(bar, watched) {
  bar.hidden = !watched.length;
  bar.classList.toggle('is-bad', watched.some(w => w.look.warns.some(x => x.bad)));
  bar.replaceChildren(...watched.map(({ unit, refill: r, look }) => {
    const row = el('div', 'refill-row'), a = el('a', null, 'Open');
    a.href = '#/farmnet/irrigation';
    const bad = look.warns.filter(x => x.bad).map(x => x.text), unread = look.warns.some(x => x.key === 'unread');
    row.append(el('b', null, `${bad.length || unread ? 'Tank refill: be careful' : 'Stopped for the tank refill'}${unit.name ? ' · ' + unit.name : ''}`),
      el('span', null, `Since ${fmtTime(r.at)} by ${r.by} (${spanText(Date.now() - r.at)}). ${bad.length ? bad.join('. ') + '.' : unread ? 'FarmNet cannot be read just now: do not rely on the pause.' : `${look.mixer} is paused: crop programs get no feed until the refill is finished.`}`), a);
    return row;
  }));
}

// ── FarmNet › Irrigation ───────────────────────────────────────────────────
const hm = nx => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(String(nx || '')) ? String(nx) : null;

// the icon on the mixer's box that opens a refill (29 Dec 2026; a button in the centre's head before): none while its refill is open
export function refillIcon(ctx, c, f, info) {
  if ((info.refills || []).some(r => r.centre === Number(c.id) && r.mixer === Number(f.id))) return null;
  const b = tagCmd(el('button', 'ir-act'), 'refill_start', f.id); b.type = 'button'; b.append(icon('refill'));
  b.title = `Refill the stock tanks…: stops ${f.name}; NFT and ebb-and-flow keep running`;
  b.setAttribute('aria-label', 'Refill the stock tanks…');
  b.onclick = () => startRefill(ctx, c, f, info);
  return b;
}

// info: { refills, programs: [{ p, par, on }], pars: the mixing programs in full }
function startRefill(ctx, c, f, info) {
  const d = drawer('Refill the stock tanks', `${c.name} · ${f.name}`);
  const on = info.programs.filter(x => x.on !== false);
  const fed = on.filter(x => !x.par || takesRecipe(x.par)), plain = on.filter(x => x.par && !takesRecipe(x.par));
  const list = (title, xs, none) => {
    const s = el('div', 'ir-section'); s.append(el('div', 'cx-kind-label', title));
    xs.forEach(({ p, par }) => { const r = el('div', 'fc-param');
      r.append(el('span', null, String(p.NM).trim()), el('b', null, hm(p.NX) ? 'next ' + (hm(p.NX).slice(0, 10) === farmLocal(new Date().toISOString()).slice(0, 10) ? '' : hm(p.NX).slice(5, 10) + ' ') + hm(p.NX).slice(11, 16) : ''), el('span', 'hint', par ? '' : 'not read in full')); s.append(r); });
    if (!xs.length) s.append(el('div', 'hint', none));
    return s;
  };
  d.body.append(el('p', null, `${f.name} stops until you finish the refill, so nothing is taken from the stock tanks. No program is switched off.`),
    list(`No feed until you finish`, fed, 'No crop program is on.'), list('Keep running from the day tank', plain, 'None.'));
  // a crop start in the next two hours, on the farm's clock
  const now = farmLocal(new Date().toISOString()).replace('T', ' ').slice(0, 16), soon = farmLocal(new Date(Date.now() + 2 * 3600000).toISOString()).replace('T', ' ').slice(0, 16);
  const due = fed.filter(({ p }) => hm(p.NX) && hm(p.NX).slice(0, 16) >= now && hm(p.NX).slice(0, 16) <= soon);
  if (due.length) d.body.append(el('div', 'note warn', `Due within two hours: ${due.map(({ p }) => `${String(p.NM).trim()} ${hm(p.NX).slice(11, 16)}`).join(', ')}. Best after the last crop irrigation of the day.`));
  d.body.append(el('div', 'hint', 'The day tank is not filled again meanwhile. Everyone sees that the refill is open; after two hours it is told as forgotten. FarmNet holds it for 24 hours at most. In an emergency, press the red button on the machine.'));
  if (f.run) d.body.append(el('div', 'note bad', `${f.name} is mixing now: wait until it is idle, then open this again.`));
  const go = tagCmd(el('button', 'btn btn-primary', `Stop ${f.name}`), 'refill_start', f.id); go.type = 'button'; go.disabled = !!f.run;
  go.onclick = async () => {
    if (go.disabled) return;
    busy(go, true, 'Stopping on FarmNet…');
    try { tell(await runCommand('refill_start', { id: c.id, devId: f.id }, { ctx }), `${f.name} is stopped for the refill`); }
    catch (e) { toast(e.message, 'bad'); busy(go, false, `Stop ${f.name}`); changed(); ctx.redraw(); return; }
    d.close(); changed(); ctx.redraw();
  };
  d.footer.append(go);
}

const PUT_BACK = ['Tanks are full and mixed, lids on, nobody is at the tanks', 'Outlet valves of the tanks are open', 'Tank mixers at the distribution box are back on AUTO'];
function finishRefill(ctx, c, r, name) {
  const d = drawer('Finish the refill', `${c.name} · ${name}`);
  d.body.append(el('p', null, `${name} starts again: the day tank fills and the crop programs get their feed. Tick each one at the tanks first.`));
  const go = tagCmd(el('button', 'btn btn-primary', `Start ${name} again`), 'refill_end', r.mixer); go.type = 'button'; go.disabled = true;
  const ticks = PUT_BACK.map(text => {
    const l = el('label', 'refill-tick'), i = el('input'); i.type = 'checkbox';
    i.onchange = () => { go.disabled = !ticks.every(x => x.checked); };
    l.append(i, el('span', null, text)); d.body.append(l);
    return i;
  });
  go.onclick = async () => {
    if (go.disabled) return;
    busy(go, true, 'Starting on FarmNet…');
    try { tell(await runCommand('refill_end', { id: c.id, devId: r.mixer }, { ctx }), `${name} is back on automatic`); }
    catch (e) { toast(e.message, 'bad'); busy(go, false, `Start ${name} again`); return; }
    d.close(); changed(); ctx.redraw();
  };
  d.footer.append(go);
}

// the panel at the top of the centre's card while a refill is open
export function refillPanel(ctx, c, r, info) {
  const look = lookAt(r, { detail: c.status.v, at: ctx.stale ? null : c.statusAt, pars: info.pars });
  const box = el('div', 'refill-panel' + (look.safe ? ' is-safe' : '') + (look.warns.some(x => x.bad) ? ' is-bad' : '')); box.setAttribute('role', 'status');
  const head = el('div', 'fc-head');
  head.append(el('b', 'refill-word', look.safe ? 'Safe to refill' : 'Not safe yet'),
    el('span', null, `${look.mixer}: tank refill since ${fmtTime(r.at)} by ${r.by} · ${spanText(Date.now() - r.at)}${r.unsure ? ' · FarmNet did not answer the pause' : ''}`), el('div', 'spacer'));
  if (ctx.may) {
    const b = tagCmd(el('button', 'btn btn-sm btn-primary', 'Finish refill…'), 'refill_end', r.mixer); b.type = 'button';
    b.onclick = () => finishRefill(ctx, c, r, look.mixer);
    head.append(b);
  }
  box.append(head);
  look.warns.forEach(w => box.append(el('div', w.bad ? 'refill-warn' : 'hint', w.text)));
  return box;
}

// a start that would draw on the tanks while a refill is open: said, not sent. fed: the program takes a recipe (or is not known)
export function heldByRefill(ctx, c, fed = true) {
  if (!fed || !refillAt(ctx.refills, c.id)) return false;
  toast('The stock tanks are being refilled: finish the refill first (FarmNet › Irrigation)', 'bad');
  return true;
}
