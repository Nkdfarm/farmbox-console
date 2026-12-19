// FarmNet › Irrigation and Mixing: the mixing programs — what fills the day tank, with which recipe (owner, 19 Dec 2026:
// "why I can't change the day tank in Naked Heart? could it be introduced?"). Anyone who may read the farm sees them; the
// farm's Admin and Farm manager change the recipe (in the drawer, or a recipe card dropped on the row) and the on/off,
// through mix_set. Its start and stop levels are shown and changed on FarmNet only: a wrong one overflows the tank or runs
// it dry. The function reads the program fresh, keeps a copy (0310) and reads it again after.
// mix_param answers the program in full: FMID its recipe, EN its on/off, SMD what starts it, SL / EL its levels, STID its
// tank (named in TANK), FID its mixer, FORMULA the recipes it may take. A function older than mix_param refuses that read:
// the row then shows what FarmNet's list says, and nothing can be changed.
import { el, drawer, field, toast, busy, confirmDrawer, confirmPop, loading } from '../ui.js';
import { askNow, bad, num, colour } from './shell.js';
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
    const name = String(p.NM ?? '').trim() || `Mixing program ${p.ID}`;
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
      row.ondragover = e => { if (e.dataTransfer?.types?.includes('text/x-fn-recipe')) { e.preventDefault(); row.classList.add('is-drop'); } };
      row.ondragleave = () => row.classList.remove('is-drop');
      row.ondrop = e => {
        row.classList.remove('is-drop');
        const r = (recipes || []).find(y => String(y.ID) === e.dataTransfer?.getData('text/x-fn-recipe'));
        if (!r) return;
        e.preventDefault();
        dropRecipe(ctx, c, p, par, name, r, recipes);
      };
    } else if (onOf(par) === false) row.append(el('span', 'pill', 'Off'));
    box.append(row);
  });
  return box;
}

function onOffSwitch(ctx, c, p, par, name) {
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
export async function openMixing(ctx, c, p, recipes) {
  const name = String(p.NM ?? '').trim() || `Mixing program ${p.ID}`;
  let dirty = () => false;
  const d = drawer(name, `${c.name} · mixing program, as FarmNet holds it`, {
    guard: () => (dirty() ? confirmDrawer('Leave without saving?', 'The recipe you chose is not sent to FarmNet.', 'Leave') : true),
  });
  d.body.append(loading('Reading the mixing program…'));
  let par;
  try { par = await askNow(ctx.farm, 'mix_param', { id: c.id, proId: p.ID }); }
  catch (e) { d.body.replaceChildren(bad(e.message)); return; }
  d.body.textContent = '';
  if (!par || typeof par !== 'object' || Number(par.ID) !== Number(p.ID)) { d.body.append(bad('FarmNet did not send this mixing program.')); return; }

  const now = recipeId(par);
  // the recipes FarmNet offers this program, else the centre's
  const offered = (Array.isArray(par.FORMULA) && par.FORMULA.length ? par.FORMULA.map(f => ({ ID: Number(f.ID), NM: f.N })) : (recipes || [])).filter(r => Number(r.ID) >= 0);
  const all = [...offered, ...(recipes || [])];
  const facts = el('div', 'ir-section');
  const fact = (k, v) => { const r = el('div', 'fc-param'); r.append(el('span', null, k), el('b', null, v ?? '—'), el('span')); facts.append(r); };
  let sel = null;
  if (ctx.may && now !== null) {
    sel = el('select', 'input');
    if (!offered.some(r => Number(r.ID) === now)) { const o = el('option', null, nameIn(all, now)); o.value = String(now); sel.append(o); }
    offered.forEach(r => { const o = el('option', null, r.NM || `#${r.ID}`); o.value = String(r.ID); sel.append(o); });
    sel.value = String(now);
    d.body.append(field('Recipe', sel, TANK_NOTE));
  } else fact('Recipe', nameIn(all, now));
  const tank = (Array.isArray(par.TANK) ? par.TANK : []).find(t => Number(t.ID) === Number(par.STID));
  const on = onOf(par);
  fact('Filling', on === null ? '—' : on ? 'On' : 'Off');
  fact('Tank', tank?.N || p.ST);
  fact('Starts', STARTS[par.SMD] ?? '—');
  if (Number(par.SMD) === 1) { fact('Starts at level', num(par.SL)); fact('Stops at level', num(par.EL)); }
  facts.append(el('div', 'hint', 'The levels, the tank and the times are changed on FarmNet only.'));
  d.body.append(facts, historyOf(ctx, c, 'mixing', { ID: p.ID, NM: name }, () => { dirty = () => false; d.close(); }));
  if (!ctx.may) { d.body.append(el('div', 'hint', 'Only the farm admin and farm manager change a mixing program.')); return; }
  if (!sel) return;

  dirty = () => Number(sel.value) !== now;
  const save = tagCmd(el('button', 'btn btn-primary', 'Save…'), 'mix_set', p.ID);
  save.onclick = async () => {
    if (save.disabled) return;
    const to = Number(sel.value);
    if (to === now) { toast('Nothing changed'); return; }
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
