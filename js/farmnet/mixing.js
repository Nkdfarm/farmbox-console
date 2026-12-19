// FarmNet › Irrigation and Mixing: the mixing programs — what fills the day tank, with which recipe (owner, 19 Dec 2026:
// "why I can't change the day tank in Naked Heart? could it be introduced?"). Anyone who may read the farm sees them; the
// farm's Admin and Farm manager change the recipe (in the drawer, or a recipe card dropped on the row) and the on/off,
// through mix_set. Its start and stop levels are shown and changed on FarmNet only: a wrong one overflows the tank or runs
// it dry. The function reads the program fresh, keeps a copy (0310) and reads it again after.
// On Irrigation the day tank's own picture carries all this since 19 Dec 2026 (owner: "on top we are already the day tank, so
// just open a window after clicking for selecting the recipe or drag and drop a recipe in this tank"): tankOf says which
// program fills a drawn tank, fillTank dresses the picture, dropBar is the target shown while a recipe card is dragged from
// further down the page. The lines (mixingRows) stay on Mixing, and here for a program whose tank is not drawn.
// mix_param answers the program in full: FMID its recipe, EN its on/off, SMD what starts it, SL / EL its levels, STID its
// tank (named in TANK), FID its mixer, FORMULA the recipes it may take. A function older than mix_param refuses that read:
// the row then shows what FarmNet's list says, and nothing can be changed.
import { el, drawer, toast, busy, confirmDrawer, confirmPop, loading, fmtNum } from '../ui.js';
import { askNow, bad, num, colour } from './shell.js';
import { readInf } from './recipes.js';
import { runCommand, tagCmd } from '../registry.js';
import { historyOf } from './irrigation-actions.js';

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
    row.style.setProperty('--rc', k < 0 ? 'var(--text-faint)' : colour(k));
    const open = el('button', 'ir-fill-open'); open.type = 'button';
    const text = el('span', 'ir-fill-text');
    text.append(el('b', null, name), el('span', 'hint', `fills ${p.ST || 'a tank'}${par && STARTS[par.SMD] ? ', ' + STARTS[par.SMD] : p.MD ? ' · ' + p.MD : ''}`));
    const rc = el('span', 'ir-fill-recipe'); rc.append(el('span', 'ir-dot'), el('span', null, k < 0 ? p.FNM || 'no recipe' : recipes[k].NM));
    open.append(text, rc);
    open.title = ctx.may ? 'See it in full and change its recipe' : 'See it in full';
    open.onclick = () => openMixing(ctx, c, p, recipes);
    row.append(open);
    if (onOf(par) === false) row.classList.add('is-off');
    if (ctx.may) {
      tagCmd(row, 'mix_set', p.ID);
      row.append(onOffSwitch(ctx, c, p, par, name));
      takesRecipe(row, ctx, c, { p, par }, recipes);
    } else if (onOf(par) === false) row.append(el('span', 'pill', 'Off'));
    box.append(row);
  });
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
// FarmNet's list; null when none or more than one does (then they keep their lines)
export function tankOf(items, t) {
  const fills = items.filter(({ p, par }) => (num(par?.STID) !== null ? num(par.STID) === Number(t.id)
    : String(p.ST ?? '').trim() !== '' && String(p.ST).trim() === String(t.name ?? '').trim()));
  return fills.length === 1 ? fills[0] : null;
}

// the tank's picture: the recipe it is filled with, Off when its filling is switched off, the window on a press, a recipe
// dropped on it. extra: what the tank's picture opened before (its full mark), now a line at the foot of the window
export function fillTank(ctx, c, node, txt, item, recipes, extra) {
  const { p, par } = item, fid = recipeId(par);
  const k = (recipes || []).findIndex(r => (fid !== null ? Number(r.ID) === fid : r.NM === p.FNM));
  const rc = el('span', 'ir-tank-recipe'); rc.style.setProperty('--rc', k < 0 ? 'var(--text-faint)' : colour(k));
  rc.append(el('span', 'ir-dot'), el('span', null, k < 0 ? p.FNM || 'no recipe' : recipes[k].NM));
  if (ctx.may) { const pen = el('span', 'hint', '✎'); pen.setAttribute('aria-hidden', 'true'); rc.append(pen); }
  txt.append(rc);
  if (onOf(par) === false) txt.append(el('span', 'pill warn', 'Filling off'));
  node.classList.add('is-fill');
  node.title = ctx.may ? 'Press to choose the recipe of this tank, or drop a recipe on it' : 'Press to see how this tank is filled';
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
    guard: () => (dirty() ? confirmDrawer('Leave without saving?', 'The recipe you chose is not sent to FarmNet.', 'Leave') : true),
    onClose: () => { windowOpen = false; },
  });
  d.body.append(loading('Reading the mixing program…'));
  let par;
  const failed = why => { d.body.replaceChildren(bad(why)); if (extra) d.body.append(extra()); };
  try { par = await askNow(ctx.farm, 'mix_param', { id: c.id, proId: p.ID }); }
  catch (e) { failed(e.message); return; }
  if (!par || typeof par !== 'object' || Number(par.ID) !== Number(p.ID)) { failed('FarmNet did not send this mixing program.'); return; }
  d.body.textContent = '';

  const now = recipeId(par);
  // the recipes FarmNet offers this program, else the centre's
  const offered = (Array.isArray(par.FORMULA) && par.FORMULA.length ? par.FORMULA.map(f => ({ ID: Number(f.ID), NM: f.N })) : (recipes || [])).filter(r => Number(r.ID) >= 0);
  const all = [...offered, ...(recipes || [])];
  const facts = el('div', 'ir-section');
  const fact = (k, v) => { const r = el('div', 'fc-param'); r.append(el('span', null, k), el('b', null, v ?? '—'), el('span')); facts.append(r); };
  // its on/off: the switch here too, drawn again after it was used
  const fill = el('div', 'fc-param ir-mix-on');
  const paintOn = () => {
    const on = onOf(par);
    fill.replaceChildren(el('span', null, 'Filling'), el('b', null, on === null ? '—' : on ? 'On' : 'Off'),
      ctx.may ? onOffSwitch(ctx, c, { ...p, FNM: nameIn(all, now) }, par, name, to => { par.EN.V = to ? '100' : '0'; paintOn(); }) : el('span'));
  };
  paintOn();
  d.body.append(fill);
  // the recipes to choose from, the one it mixes now first
  let pick = now;
  if (ctx.may && now !== null) {
    const list = el('div', 'ir-pick'); list.setAttribute('role', 'radiogroup'); list.setAttribute('aria-label', 'Recipe');
    const shown = [offered.find(r => Number(r.ID) === now) || { ID: now, NM: nameIn(all, now) }, ...offered.filter(r => Number(r.ID) !== now)];
    shown.forEach(r => {
      const id = Number(r.ID), k = (recipes || []).findIndex(x => Number(x.ID) === id), inf = k < 0 ? null : readInf(recipes[k].INF);
      const l = el('label', 'ir-pick-r'); l.style.setProperty('--rc', k < 0 ? 'var(--text-faint)' : colour(k));
      const i = el('input'); i.type = 'radio'; i.name = `mix-recipe-${p.ID}`; i.value = String(id); i.checked = id === now;
      i.onchange = () => { if (i.checked) pick = id; };
      l.append(i, el('span', 'ir-dot'), el('span', 'ir-pick-n', r.NM || `#${id}`),
        el('span', 'hint', [id === now ? 'now' : '', inf && inf.ec !== null ? `EC ${fmtNum(inf.ec, 2)}` : '', inf && inf.ph !== null ? `pH ${fmtNum(inf.ph, 2)}` : ''].filter(Boolean).join(' · ')));
      list.append(l);
    });
    d.body.append(el('div', 'cx-kind-label ir-pick-h', 'Recipe'), list, el('div', 'hint', TANK_NOTE));
  } else fact('Recipe', nameIn(all, now));
  const tank = (Array.isArray(par.TANK) ? par.TANK : []).find(t => Number(t.ID) === Number(par.STID));
  fact('Tank', tank?.N || p.ST);
  fact('Starts', STARTS[par.SMD] ?? '—');
  if (Number(par.SMD) === 1) { fact('Starts at level', num(par.SL)); fact('Stops at level', num(par.EL)); }
  facts.append(el('div', 'hint', 'The levels, the tank and the times are changed on FarmNet only.'));
  d.body.append(facts, historyOf(ctx, c, 'mixing', { ID: p.ID, NM: name }, () => { dirty = () => false; d.close(); }));
  if (extra) d.body.append(extra());
  if (!ctx.may) { d.body.append(el('div', 'hint', 'Only the farm admin and farm manager change a mixing program.')); return; }
  if (now === null) return;

  dirty = () => pick !== now;
  const save = tagCmd(el('button', 'btn btn-primary', 'Save…'), 'mix_set', p.ID);
  save.onclick = async () => {
    if (save.disabled) return;
    const to = pick;
    if (to === now) { toast('Choose another recipe first'); return; }
    save.disabled = true;
    if (!(await confirmDrawer(`Change "${name}" on FarmNet?`, `Recipe: ${nameIn(all, now)} → ${nameIn(all, to)}. ${TANK_NOTE}`, 'Change it'))) { save.disabled = false; return; }
    busy(save, true, 'Sending…');
    try { said(name, await runCommand('mix_set', { id: c.id, proId: p.ID, changes: { recipe: to } }, { ctx })); }
    catch (e) { toast(e.message, 'bad'); busy(save, false, 'Save…'); return; }
    dirty = () => false;
    d.close();
    setTimeout(ctx.redraw, 1200);
  };
  d.footer.append(save);
}
