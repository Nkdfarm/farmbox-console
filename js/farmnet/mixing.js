// FarmNet › Irrigation: the mixing programs — what fills the day tank, with which recipe (owner, 19 Dec 2026:
// "why I can't change the day tank in Naked Heart? could it be introduced?"). Anyone who may read the farm sees them; the
// farm's Admin and Farm manager change the recipe (in the drawer, or a recipe card dropped on the row), the on/off and,
// since 20 Dec 2026, the two levels it starts and stops at (inside levelLimits: a wrong one overflows the tank or runs it
// dry), through mix_set. The function reads the program fresh, keeps a copy (0310) and reads it again after.
// On Irrigation each has a line on the clock, beside the programs it feeds (fillRow; owner, 20 Dec 2026: "better to add the
// day tank filling cycle on the program"): its fillings of the day, its levels, its on/off, ▶ and the same window.
// On Irrigation the day tank's own picture carries all this since 19 Dec 2026 (owner: "on top we are already the day tank, so
// just open a window after clicking for selecting the recipe or drag and drop a recipe in this tank"): tankOf says which
// program fills a drawn tank, fillTank dresses the picture, dropBar is the target shown while a recipe card is dragged from
// further down the page. The lines (mixingRows) are in the mixer's panel (mixer-panel.js).
// A tank may have one more: water alone (recipe None), by hand only, for when its EC is too high (owner, 20 Dec 2026: "a water only
// program for day tank to run manually for few minutes"). addWater makes it (water_add), its ▶ starts it for the minutes the person gives, with no
// limit from the level: the tank has an overflow (startWater; owner, 20 Dec 2026).
// mix_param answers the program in full: FMID its recipe, EN its on/off, SMD what starts it, SL / EL its levels, STID its
// tank (named in TANK), FID its mixer, FORMULA the recipes it may take. A function older than mix_param refuses that read:
// the row then shows what FarmNet's list says, and nothing can be changed.
import { el, drawer, toast, busy, confirmDrawer, confirmPop, loading, fmtNum } from '../ui.js';
import { recipeColour } from '../planner/types.js';
import { askNow, bad, keptAtOf, num, NO_SENSOR, short } from './shell.js';
import { FILL_RATE, WATER_NAME, fillKind, fillsOn, levelLimits, levelsWrong, mixingNow, tod, waterOnly } from './irrigation-records.js';
import { kindIcon, pct } from './irrigation-day.js';
import { startMixing } from './commands.js';
import { readInf } from './recipes.js';
import { runCommand, tagCmd } from '../registry.js';
import { historyOf } from './irrigation-actions.js';
import { heldByRefill } from './refill.js';

const STARTS = { 0: 'at set times', 1: 'by the level of the tank', 2: 'by an outside signal' };
const onOf = par => { const v = num(par?.EN?.V); return v === null ? null : v !== 0; };
const recipeId = par => num(par?.FMID);
const why = par => (!par ? 'FarmNet did not send this mixing program in full: open it to try again'
  : onOf(par) === null ? 'FarmNet holds no on/off for this mixing program'
  : par.EN.EEN === false ? 'FarmNet does not let this on/off be changed'
  : par.EN.DEN === true ? 'Its on/off follows DIY periods: changed on FarmNet' : null);
const said = (name, res) => { toast(`"${name}" changed — FarmNet: ${res?.msg || 'OK'}`, 'ok'); if (res?.warning) toast(res.warning, 'bad'); };
const nameIn = (recipes, id) => (recipes || []).find(r => Number(r.ID) === Number(id))?.NM || (id === null || Number(id) < 0 ? 'no recipe' : `recipe #${id}`);
// what changes in the tank, and when: said before every change of recipe
const TANK_NOTE = 'The water already in the tank stays as it was made: the tank changes over as it is refilled.';

// items: [{ p: a row of fert_programs, par: its mix_param or null }]; one line each
export function mixingRows(ctx, c, items, recipes) {
  const box = el('div', 'ir-fills');
  if (!items.length) { box.append(el('div', 'hint', 'FarmNet lists no mixing program.')); return box; }
  items.forEach(({ p, par }) => {
    const name = nameOf(p);
    const fid = recipeId(par), k = (recipes || []).findIndex(r => (fid !== null ? Number(r.ID) === fid : r.NM === p.FNM));
    const row = el('div', 'ir-fill'); row.dataset.mid = String(p.ID);
    row.style.setProperty('--rc', k < 0 ? 'var(--text-faint)' : recipeColour(recipes[k].NM));
    const open = el('button', 'ir-fill-open'); open.type = 'button';
    const text = el('span', 'ir-fill-text'), title = el('b', null, name), kind = fillKind(par, p.MD);
    if (kind) title.prepend(kindIcon(kind));
    text.append(title, el('span', 'hint', `fills ${p.ST || 'a tank'}${kind === 'hand' ? ', by hand only' : par && STARTS[par.SMD] ? ', ' + STARTS[par.SMD] : p.MD ? ' · ' + p.MD : ''}`));
    const water = waterOnly(par);
    const rc = el('span', 'ir-fill-recipe'); rc.append(el('span', 'ir-dot'), el('span', null, water ? 'water, no recipe' : k < 0 ? p.FNM || 'no recipe' : recipes[k].NM));
    open.append(text, rc);
    open.title = ctx.may && !water ? 'See it in full and change its recipe' : 'See it in full';
    open.onclick = () => openMixing(ctx, c, p, recipes);
    row.append(open);
    if (onOf(par) === false) row.classList.add('is-off');
    if (ctx.may && !water) {
      tagCmd(row, 'mix_set', p.ID);
      row.append(onOffSwitch(ctx, c, p, par, name));
      takesRecipe(row, ctx, c, { p, par }, recipes);
    } else if (onOf(par) === false) row.append(el('span', 'pill', 'Off'));
    box.append(row);
  });
  return box;
}

// the level in cm of the tank it fills, from the centre's status; null when not known, or in a kept copy (the level then)
function levelOf(c, par) {
  if (!c.status?.v || keptAtOf(c.status.v) !== null) return null;
  const t = (c.status?.v?.tankList || []).find(x => Number(x?.id) === num(par?.STID));
  const n = num((t?.dataList || []).find(d => Number(d.T) === 52 || d.N === 'Level')?.V);
  return n === null || NO_SENSOR(n) ? null : n;
}
const hm = m => { const x = Math.round(m); return `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
// the hours FarmNet lets it start in, when not the whole day: [[480, 960]]
const hoursOf = par => (Array.isArray(par?.TM) ? par.TM : []).filter(x => x?.USE === true).map(x => [tod(x.ST), tod(x.ET)])
  .filter(([a, b]) => a !== null && b !== null && !(a <= 1 && b >= 1438));

// a tank's filling as a line of the clock. records: its mixer's (unread: FarmNet did not give them); past: the day on show is
// not today; extra: as openMixing's; decorate(track): the sun and now, as on every line
export function fillRow(ctx, c, { p, par, dev }, recipes, { records, unread, day, past, extra }, decorate) {
  const name = nameOf(p), fid = recipeId(par), tank = p.ST || 'a tank', kind = fillKind(par, p.MD);
  const inColour = n => (recipes || []).some(r => r.NM === n) ? recipeColour(n) : null;
  const mine = fid !== null ? (recipes || []).find(r => Number(r.ID) === fid)?.NM : p.FNM, water = waterOnly(par), rc = water ? 'var(--accent)' : inColour(mine);
  const row = el('div', 'ir-row is-open is-fill');
  row.dataset.pid = `mix-${p.ID}`; row.dataset.kind = kind || '';
  row.style.setProperty('--rc', rc || 'var(--text-faint)'); row.style.setProperty('--rc-done', rc || 'var(--accent)');
  row.tabIndex = 0; row.setAttribute('role', 'button'); row.setAttribute('aria-label', `${name}, fills ${tank}: see it in full`);
  const open = () => openMixing(ctx, c, p, recipes, extra);
  row.onclick = open;
  row.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };

  const bars = fillsOn(records, name, day), level = levelOf(c, par), low = num(par?.SL), high = num(par?.EL);
  const byLevel = kind === 'level' && low !== null && high !== null, status = c.status?.v, on = onOf(par);
  // a kept copy of the status says what ran then, not now
  const filling = !past && !!status && keptAtOf(status) === null
    && mixingNow(status).some(x => x.fill && x.on && Number(x.mixer) === Number(dev) && String(x.to).trim() === String(p.ST ?? '').trim()
      && (x.recipe === WATER_NAME) === water);   // of the two fillings of a tank, the one at work
  const title = el('b', null, name); if (kind) title.prepend(kindIcon(kind));
  const lab = el('div', 'ir-label'), vol = bars.reduce((a, x) => a + x.vol, 0);
  lab.append(title, el('span', 'hint', water ? `water into ${tank}` : `fills ${tank}${byLevel && !past ? ` · ${low} → ${high} cm` : ''}`));
  if (past) lab.append(el('span', 'hint', bars.length ? `${bars.length} × filled${vol > 0 ? ` · ${fmtNum(vol, 2)} m³` : ''}` : unread ? 'not read' : 'did not fill'),
    el('span', 'hint', bars.length ? `at ${hm(bars[0].a)}${bars.length > 1 ? `, last ${hm(bars[bars.length - 1].a)}` : ''}` : ''));
  else lab.append(el('span', 'hint', water ? (kind === 'hand' ? 'no recipe · by hand only' : 'no recipe') : mine ? `recipe ${mine}` : 'no recipe'), el('span', 'hint', filling ? 'filling now' : level !== null ? `now ${level} cm` : ''));

  const tr = el('div', 'ir-track');
  bars.forEach(x => {
    const d = el('div', 'ir-done'), col = inColour(x.recipe);
    if (col) d.style.setProperty('--rc-done', col);       // the recipe it was filled with then
    d.style.left = pct(x.a); d.style.width = `max(5px, calc(${pct(x.b)} - ${pct(x.a)}))`;
    d.title = `filled ${hm(x.a)}–${hm(x.b)}${x.vol > 0 ? ` · ${fmtNum(x.vol, 2)} m³` : ''}${x.recipe && x.recipe !== 'None' ? ` · "${x.recipe}"` : ''}${x.manual ? ' · by hand' : ''}`;
    tr.append(d);
  });
  decorate(tr);
  if (!past) {
    const last = (records || []).filter(r => String(r?.NM ?? '').trim() === name && Number.parseFloat(r.VLM) > 0).map(r => String(r.ST)).sort().pop();
    const hours = hoursOf(par).map(([a, z]) => `${hm(a)}–${hm(z)}`).join(', ');
    const say = [unread ? 'its fillings could not be read' : bars.length ? '' : last ? `last filled ${short(last)}` : 'not filled in the last 7 days',
      on === false ? 'switched off: the tank is not filled' : kind === 'hand' ? 'never starts by itself' : byLevel ? `fills again at ${low} cm${hours ? `, ${hours} only` : ''}` : kind === 'time' && hours ? `fills ${hours}` : ''].filter(Boolean).join(' · ');
    if (bars.length || filling) tr.title = say; else tr.append(el('span', 'ir-fill-note hint', say));
  }
  // water alone never starts by itself: it sits among the programs off, with its ▶ (owner, 21 Dec 2026)
  if (past ? !bars.length && !unread : on === false || water) row.classList.add('is-off');
  if (ctx.may && !past) {
    if (!water) tagCmd(row, 'mix_set', p.ID);
    const ctl = el('div', 'ir-ctl');
    ctl.onclick = e => e.stopPropagation(); ctl.onkeydown = e => e.stopPropagation();   // the row opens the window; these do not
    const mixer = (status?.fertList || []).find(f => Number(f.id) === Number(dev));
    const no = !mixer ? 'FarmNet did not show its mixer' : filling ? 'It is filling now' : !water ? null : mixer.run !== false ? 'The mixer is running: wait until it has finished' : null;
    const go = tagCmd(el('button', 'btn btn-sm ir-go-now', '▶'), 'fert_program_start', p.ID); go.type = 'button';
    go.setAttribute('aria-label', water ? `Add water to ${tank} now` : `Fill ${tank} now`); go.setAttribute('aria-disabled', String(!!no)); go.classList.toggle('is-disabled', !!no);
    go.title = no || (water ? 'Add water now, for some minutes' : 'Fill it now, for some minutes; its levels do not change');
    go.onclick = () => { if (no) return; if (water) startWater(ctx, c, p, { tank, level, top: levelLimits(par)?.top ?? null }); else startMixing(ctx, c, mixer, p.ID, level === null ? null : `${tank} is at ${level} cm now${byLevel ? ` (by itself it fills from ${low} to ${high} cm)` : ''}. A start by hand runs for the minutes you give: watch the tank.`); };
    // water alone has no recipe to change: its switch shows it off for good, as the other lines show theirs; only ▶ starts it
    ctl.append(water ? offForGood() : onOffSwitch(ctx, c, p, par, name));
    ctl.append(go);
    lab.append(ctl);
    if (!water) takesRecipe(row, ctx, c, { p, par }, recipes);
  }
  row.append(lab, tr);
  return row;
}

// water alone, now: its minutes. at: the tank, its level and its top in cm (null: not known)
function startWater(ctx, c, p, at) {
  if (heldByRefill(ctx, c)) return;
  const name = nameOf(p), d = drawer(`Add water to ${at.tank}`, `${c.name} · by hand, now`);
  const mins = el('input', 'input'); mins.type = 'number'; mins.min = '1'; mins.max = '1440'; mins.step = '1'; mins.value = '3';
  const say = el('div', 'hint');
  const read = () => { const m = Number(mins.value); return Number.isInteger(m) && m >= 1 && m <= 1440 ? m : null; };
  // where the level ends, as far as it can be told
  const ends = m => { const to = at.level === null ? null : at.level + m * FILL_RATE; return to === null ? '' : at.top !== null && to >= at.top ? `The tank goes from ${at.level} cm to its top (${at.top} cm): the rest goes to the overflow.` : `The tank goes from ${at.level} to some ${to} cm.`; };
  const paint = () => { const m = read(); say.textContent = m === null ? 'Whole minutes, 1 to 1440.' : ends(m); };
  mins.oninput = paint; paint();
  const f = el('div', 'field'); f.append(el('label', null, 'Run time (minutes)'), mins, say);
  d.body.append(f, el('div', 'note', 'Water without fertiliser or acid: it lowers the EC, the pH hardly moves. Stay at the tank, and look at the EC on the mixer: it should fall to that of the water.'));
  const go = tagCmd(el('button', 'btn btn-primary', 'Add water…'), 'fert_program_start', p.ID);
  go.onclick = async () => {
    if (go.disabled) return;
    const m = read();
    if (m === null) { toast('Run time: 1 to 1440 minutes', 'bad'); return; }
    go.disabled = true;
    if (!(await confirmDrawer(`Add water for ${m} min?`, `"${name}" starts at once: water, no fertiliser, into ${at.tank}. ${ends(m)}`, 'Start it'))) { go.disabled = false; return; }
    busy(go, true, 'Sending…');
    try { const r = await runCommand('fert_program_start', { id: c.id, proId: p.ID, runTime: m * 60 }, { ctx }); toast(`Started "${name}" — FarmNet: ${r?.msg || 'OK'}`, 'ok'); }
    catch (e) { toast(e.message, 'bad'); busy(go, false, 'Add water…'); return; }
    d.close();
    setTimeout(ctx.redraw, 1200);
  };
  d.footer.append(go);
}

// what "Add a program" offers for the tanks (programs.js newProgram): the program that fills each, opened; and water alone by hand, for
// a tank that has none yet. opened(item): as a press on its line
export function tankChoices(ctx, c, items, opened) {
  const named = items.filter(x => x.p.ST);
  const own = named.filter(x => !waterOnly(x.par)).map(x => ({ label: `Fills ${x.p.ST}`, cta: 'Open its settings',
    say: `"${nameOf(x.p)}" fills ${x.p.ST} already. A tank has one filling program: two would both start when it is low. Open it to set its recipe, its levels and its on/off.`,
    act: d => { d.close(); opened(x); } }));
  const dry = named.filter(x => !waterOnly(x.par) && num(x.par?.STID) !== null && !named.some(y => waterOnly(y.par) && num(y.par.STID) === num(x.par.STID)));
  return [...own, ...dry.map(x => ({ label: `Water into ${x.p.ST}`, cta: 'Add it', cmd: 'water_add',
    say: `"${WATER_NAME}": water without fertiliser into ${x.p.ST}, when its EC is too high. It never starts by itself: its ▶ starts it for the minutes you give.`,
    act: async (d, btn) => {
      busy(btn, true, 'Making it…');
      try { const r = await runCommand('water_add', { id: c.id, devId: x.dev, changes: { tank: num(x.par.STID) } }, { ctx }); toast(`"${WATER_NAME}" made — FarmNet: ${r?.msg || 'OK'}`, 'ok'); }
      // not a second one from here: FarmNet may have made it all the same
      catch (e) { d.body.append(el('div', 'note bad', e.message)); busy(btn, false, 'Add it'); btn.disabled = true; ctx.redraw(); return; }
      d.close();
      ctx.redraw();
    } }))];
}

// the two levels, in the window: a field each and a bar of the tank. want: { start, stop }, changed here. wrong(), note: a water-in
// tank's own (tankrefill.js)
export function levelFields(lim, want, level, { wrong: check = () => levelsWrong(want.start, want.stop, lim), note = 'The sump pumps its water back into this tank too, which can take it over the stop level.' } = {}) {
  const box = el('div', 'ir-levels'), bar = el('div', 'ir-lvl'), say = el('div', 'hint');
  const x = cm => `${Math.max(0, Math.min(100, (cm / lim.top) * 100))}%`;
  const ok = el('i', 'ir-lvl-ok'), band = el('i', 'ir-lvl-band');
  ok.style.left = x(lim.min); ok.style.width = `calc(${x(lim.max)} - ${x(lim.min)})`; ok.title = `may be set between ${lim.min} and ${lim.max} cm`;
  bar.append(ok, band);
  if (level !== null) { const m = el('i', 'ir-lvl-now'); m.style.left = x(level); m.title = `now ${level} cm`; bar.append(m); }
  const ends = el('div', 'ir-lvl-ends hint');
  ends.append(el('span', null, '0'), el('span', null, level !== null ? `now ${level} cm` : 'level not read'), el('span', null, `${lim.top} cm`));
  const paint = () => {
    const wrong = check();
    band.style.left = x(want.start ?? 0); band.style.width = want.stop > want.start ? `calc(${x(want.stop)} - ${x(want.start)})` : '0';
    say.textContent = wrong || `Fills ${want.stop - want.start} cm each time. ${note}`;
    say.classList.toggle('ir-wrong', !!wrong);
  };
  const one = (key, label) => {
    const i = el('input', 'input'); i.type = 'number'; i.step = '1'; i.min = String(lim.min); i.max = String(lim.max); i.value = String(want[key]); i.id = `ir-lvl-${key}`;
    i.oninput = () => { want[key] = num(i.value.trim()); paint(); };
    const l = el('label', null, label); l.htmlFor = i.id;
    const r = el('div', 'fc-param'); r.append(l, i, el('span', 'hint', 'cm'));
    return r;
  };
  box.append(one('start', 'Starts filling at (min)'), one('stop', 'Stops filling at (max)'), bar, ends, say);
  paint();
  return box;
}

// a recipe card dropped on node makes the mixing program mix it
const nameOf = p => String(p.NM ?? '').trim() || `Mixing program ${p.ID}`;
function takesRecipe(node, ctx, c, { p, par }, recipes) {
  node.ondragover = e => { if (e.dataTransfer?.types?.includes('text/x-fn-recipe')) { e.preventDefault(); node.classList.add('is-drop'); } };
  node.ondragleave = e => { if (!node.contains(e.relatedTarget)) node.classList.remove('is-drop'); };
  node.ondrop = e => {
    node.classList.remove('is-drop');
    const r = (recipes || []).find(y => String(y.ID) === e.dataTransfer?.getData('text/x-fn-recipe'));
    if (!r) return;
    e.preventDefault();
    dropRecipe(ctx, c, p, par, nameOf(p), r, recipes);
  };
}

// the one mixing program that fills a drawn tank: by the tank's number in the program in full, else by the tank's name in
// FarmNet's list (not its water alone); null when none or more than one does (then they keep their lines)
export function tankOf(items, t) {
  const fills = items.filter(({ p, par }) => !waterOnly(par) && (num(par?.STID) !== null ? num(par.STID) === Number(t.id)
    : String(p.ST ?? '').trim() !== '' && String(p.ST).trim() === String(t.name ?? '').trim()));
  return fills.length === 1 ? fills[0] : null;
}

// the tank's picture: Off when its filling is switched off, the window on a press, a recipe
// dropped on it. extra: what the tank's picture opened before (its full mark), now a line at the foot of the window
export function fillTank(ctx, c, node, txt, item, recipes, extra) {
  // its recipe is told by its line under Programs, not here too (owner, 20 Dec 2026)
  const { p, par } = item;
  if (onOf(par) === false) txt.append(el('span', 'pill warn', 'Filling off'));
  node.classList.add('is-fill');
  node.title = ctx.may ? 'Press to set the recipe and the levels of this tank, or drop a recipe on it' : 'Press to see how this tank is filled';
  node.onclick = () => openMixing(ctx, c, p, recipes, extra);
  if (!ctx.may) return;
  tagCmd(node, 'mix_set', p.ID);
  takesRecipe(node, ctx, c, item, recipes);
}

// while a recipe card is dragged: the tanks it may be dropped on are outlined, and when one is out of sight the same target
// is shown at the top of the screen. Gone when the drag ends — a card the page redrew meanwhile never says so, hence the
// pointer moving again (it does not move during a drag)
export function dropBar(ctx, c, targets, recipes) {
  clearBar();
  const seen = n => {
    const r = n.getBoundingClientRect(), row = n.closest('.ir-flow')?.getBoundingClientRect();   // the row scrolls sideways when narrow
    return r.top >= 60 && r.bottom <= innerHeight && (!row || (r.left >= row.left - 1 && r.right <= row.right + 1));
  };
  const away = targets.filter(t => !seen(t.node));
  targets.forEach(t => t.node.classList.add('is-target'));
  const bar = away.length ? el('div', 'ir-dropbar') : null;
  away.forEach(t => {
    const b = el('div', 'ir-dropbar-t'); b.append(el('span', null, 'Drop here to fill'), el('b', null, t.name));
    takesRecipe(b, ctx, c, t.item, recipes);
    b.addEventListener('drop', clearBar);
    bar.append(b);
  });
  if (bar) document.body.append(bar);
  clearBar.now = () => { bar?.remove(); targets.forEach(t => t.node.classList.remove('is-target')); };
  document.addEventListener('pointermove', dragOver);
}
const dragOver = e => { if (!e.buttons) clearBar(); };   // the button let go: no drag any more
export function clearBar() {
  document.removeEventListener('pointermove', dragOver);
  clearBar.now?.(); clearBar.now = null;
}

// after(on): the window stays open after its switch; without it the page is only drawn again
function onOffSwitch(ctx, c, p, par, name, after) {
  const on = onOf(par), no = why(par);
  const sw = tagCmd(el('button', 'switch'), 'mix_set', p.ID); sw.type = 'button';
  sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(!!on));
  sw.setAttribute('aria-label', `${name}: ${on ? 'on' : 'off'}`);
  // greyed with aria-disabled, not disabled, so its reason shows on hover
  const grey = yes => { sw.setAttribute('aria-disabled', String(!!yes)); sw.classList.toggle('is-disabled', !!yes); };
  grey(no);
  sw.title = no || (on ? 'On: FarmNet fills the tank by itself. Click to switch it off' : 'Off: the tank is not filled. Click to switch it on');
  sw.onclick = async () => {
    if (sw.getAttribute('aria-disabled') === 'true') return;
    grey(true);
    let res = null;
    const ok = await confirmPop(`Switch "${name}" ${on ? 'off' : 'on'}?`,
      on ? `FarmNet stops filling ${p.ST || 'its tank'} until it is switched on again: what drinks from it runs dry if it stays off.`
         : `FarmNet fills ${p.ST || 'its tank'} again by itself, with "${p.FNM || 'its recipe'}". It may start at once.`,
      on ? 'Switch off' : 'Switch on', on,
      { work: async () => { res = await runCommand('mix_set', { id: c.id, proId: p.ID, changes: { on: !on } }, { ctx }); return res; },
        waiting: `Switching ${on ? 'off' : 'on'} on FarmNet… this can take up to a minute` });
    if (!ok) { grey(false); return; }
    sw.setAttribute('aria-checked', String(!on));
    said(name, res);
    after?.(!on);
    setTimeout(ctx.redraw, 1200);
  };
  return sw;
}

// the switch of water alone: off, and nothing to switch on (owner, 21 Dec 2026: "no automatic dilution, just manual shot")
function offForGood() {
  const sw = el('button', 'switch is-disabled'); sw.type = 'button';
  sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', 'false'); sw.setAttribute('aria-disabled', 'true');
  sw.setAttribute('aria-label', 'Off: never starts by itself');
  sw.title = 'Off for good: it never starts by itself, no automatic dilution. ▶ adds water now, for the minutes you give';
  return sw;
}

let dropping = false;   // one drop at a time
async function dropRecipe(ctx, c, p, par, name, r, recipes) {
  if (dropping) return;
  dropping = true;
  try { await dropOne(ctx, c, p, par, name, r, recipes); } finally { dropping = false; }
}
async function dropOne(ctx, c, p, par, name, r, recipes) {
  if (!par) { toast(`FarmNet did not give "${name}" in full: open it to choose its recipe`, 'bad'); return; }
  if (recipeId(par) === Number(r.ID)) { toast(`"${name}" mixes "${r.NM}" already`); return; }
  if (!(await confirmDrawer(`"${name}" mixes "${r.NM}"?`, `${p.ST || 'Its tank'} is filled with "${r.NM}" instead of "${nameIn(recipes, recipeId(par))}". ${TANK_NOTE}`, 'Change it'))) return;
  try { said(name, await runCommand('mix_set', { id: c.id, proId: p.ID, changes: { recipe: Number(r.ID) } }, { ctx })); }
  catch (e) { toast(e.message, 'bad'); return; }
  setTimeout(ctx.redraw, 1200);
}

// the drawer: the mixing program in full, read from FarmNet now; its recipe to change
// extra: a node for the foot of it
let windowOpen = false;   // one window at a time (a double press)
export async function openMixing(ctx, c, p, recipes, extra) {
  if (windowOpen) return;
  windowOpen = true;
  const name = nameOf(p);
  let dirty = () => false;
  const d = drawer(name, `${c.name} · what fills ${p.ST || 'its tank'}, as FarmNet holds it`, {
    guard: () => (dirty() ? confirmDrawer('Leave without saving?', 'What you changed is not sent to FarmNet.', 'Leave') : true),
    onClose: () => { windowOpen = false; },
  });
  d.body.append(loading('Reading the mixing program…'));
  let par;
  const failed = why => { d.body.replaceChildren(bad(why)); if (extra) d.body.append(extra()); };
  try { par = await askNow(ctx.farm, 'mix_param', { id: c.id, proId: p.ID }); }
  catch (e) { failed(e.message); return; }
  if (!par || typeof par !== 'object' || Number(par.ID) !== Number(p.ID)) { failed('FarmNet did not send this mixing program.'); return; }
  d.body.textContent = '';

  const now = recipeId(par), water = waterOnly(par), may = ctx.may && !water;   // water alone: nothing to set here
  // the recipes FarmNet offers this program, else the centre's
  const offered = (Array.isArray(par.FORMULA) && par.FORMULA.length ? par.FORMULA.map(f => ({ ID: Number(f.ID), NM: f.N })) : (recipes || [])).filter(r => Number(r.ID) >= 0);
  const all = [...offered, ...(recipes || [])];
  const facts = el('div', 'ir-section');
  const fact = (k, v) => { const r = el('div', 'fc-param'); r.append(el('span', null, k), el('b', null, v ?? '—'), el('span')); facts.append(r); };
  // its on/off: the switch here too, drawn again after it was used
  const fill = el('div', 'fc-param ir-mix-on');
  const paintOn = () => {
    const on = onOf(par);
    fill.replaceChildren(el('span', null, 'Filling'), el('b', null, water ? 'By hand only' : on === null ? '—' : on ? 'On' : 'Off'),
      may ? onOffSwitch(ctx, c, { ...p, FNM: nameIn(all, now) }, par, name, to => { par.EN.V = to ? '100' : '0'; paintOn(); }) : el('span'));
  };
  paintOn();
  d.body.append(fill);
  // the recipes to choose from, the one it mixes now first
  let pick = now;
  if (may && now !== null) {
    const list = el('div', 'ir-pick'); list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-label', 'Recipe');
    const shown = [offered.find(r => Number(r.ID) === now) || { ID: now, NM: nameIn(all, now) }, ...offered.filter(r => Number(r.ID) !== now)];
    shown.forEach(r => {
      const id = Number(r.ID), k = (recipes || []).findIndex(x => Number(x.ID) === id), inf = k < 0 ? null : readInf(recipes[k].INF);
      const l = el('label', 'ir-pick-r'); l.style.setProperty('--rc', k < 0 ? 'var(--text-faint)' : recipeColour(recipes[k].NM));
      const i = el('input'); i.type = 'radio'; i.name = `mix-recipe-${p.ID}`; i.value = String(id); i.checked = id === now;
      i.onchange = () => { if (i.checked) pick = id; };
      l.append(i, el('span', 'ir-dot'), el('span', 'ir-pick-n', r.NM || `#${id}`),
        el('span', 'hint', [id === now ? 'now' : '', inf && inf.ec !== null ? `EC ${fmtNum(inf.ec, 2)}` : '', inf && inf.ph !== null ? `pH ${fmtNum(inf.ph, 2)}` : ''].filter(Boolean).join(' · ')));
      list.append(l);
    });
    d.body.append(el('div', 'cx-kind-label ir-pick-h', 'Recipe'), list, el('div', 'hint', TANK_NOTE));
  } else fact('Recipe', nameIn(all, now));
  const tank = (Array.isArray(par.TANK) ? par.TANK : []).find(t => Number(t.ID) === Number(par.STID));
  const was = { start: num(par.SL), stop: num(par.EL) }, want = { ...was }, level = levelOf(c, par);
  const lim = Number(par.SMD) === 1 && was.start !== null && was.stop !== null ? levelLimits(par) : null;
  const setLevels = may && now !== null && !!lim;
  if (setLevels) d.body.append(el('div', 'cx-kind-label ir-pick-h', 'Levels'), levelFields(lim, want, level));
  fact('Tank', tank?.N || p.ST);
  fact('Starts', water && fillKind(par) === 'hand' ? 'by hand only, with its ▶' : STARTS[par.SMD] ?? '—');
  if (Number(par.SMD) === 1 && !setLevels) { fact('Starts at level', was.start === null ? null : `${was.start} cm`); fact('Stops at level', was.stop === null ? null : `${was.stop} cm`); }
  facts.append(el('div', 'hint', water ? 'It is changed or deleted on FarmNet only.' : `${setLevels ? 'The' : 'The levels, the'} tank and the times are changed on FarmNet only.`));
  d.body.append(facts, historyOf(ctx, c, 'mixing', { ID: p.ID, NM: name }, () => { dirty = () => false; d.close(); }));
  if (extra) d.body.append(extra());
  if (!ctx.may) { d.body.append(el('div', 'hint', 'Only the farm admin and farm manager change a mixing program.')); return; }
  if (now === null || water) return;

  const newLevels = () => want.start !== was.start || want.stop !== was.stop;
  dirty = () => pick !== now || newLevels();
  const save = tagCmd(el('button', 'btn btn-primary', 'Save…'), 'mix_set', p.ID);
  save.onclick = async () => {
    if (save.disabled) return;
    const to = pick, lv = newLevels() ? { start: want.start, stop: want.stop } : null;
    if (to === now && !lv) { toast('Nothing was changed'); return; }
    const wrong = lv && levelsWrong(lv.start, lv.stop, lim);
    if (wrong) { toast(wrong, 'bad'); return; }
    save.disabled = true;
    const text = [to !== now ? `Recipe: ${nameIn(all, now)} → ${nameIn(all, to)}. ${TANK_NOTE}` : '',
      lv ? `Levels: starts at ${was.start} → ${lv.start} cm, stops at ${was.stop} → ${lv.stop} cm.${level !== null && level <= lv.start && onOf(par) ? ` The tank is at ${level} cm: it may start filling at once.` : ''}` : ''].filter(Boolean).join(' ');
    if (!(await confirmDrawer(`Change "${name}" on FarmNet?`, text, 'Change it'))) { save.disabled = false; return; }
    busy(save, true, 'Sending…');
    // one thing a step on FarmNet: the recipe, then the levels
    let sent = false;
    try {
      if (to !== now) { said(name, await runCommand('mix_set', { id: c.id, proId: p.ID, changes: { recipe: to } }, { ctx })); sent = true; }
      if (lv) said(name, await runCommand('mix_set', { id: c.id, proId: p.ID, changes: lv }, { ctx }));
    } catch (e) {
      toast(sent ? `The recipe was changed, the levels were not: ${e.message}` : e.message, 'bad');
      if (!sent) { busy(save, false, 'Save…'); return; }
    }
    dirty = () => false;
    d.close();
    setTimeout(ctx.redraw, 1200);
  };
  d.footer.append(save);
}
