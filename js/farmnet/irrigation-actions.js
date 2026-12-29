// FarmNet › Irrigation: the quick actions around programs and recipes (owner, 20 Nov 2026: "a copy button to duplicate a
// program or recipe, a small cross on the top right corner on the program or recipe when highlighted by the pointer to
// delete it directly, … the recipes could be assigned to programmes by drag and drop (with message alerts)", and the
// restore proposed with them, "Yes build everything"):
//   copyThing     Copy… — a name, then the function's program_copy / formula_copy (a program comes switched off)
//   quickDelete   the ✕ — the same blocks as the drawer's Delete… (a program switched on or running, a recipe in use),
//                 then a red confirm; the function checks FarmNet again before deleting
//   assignRecipe  a recipe dropped on a program's row — refused for a program on clear water, asks which water source
//                 when there are two, says what changes, then program_set { recipes }
//   historyOf     a program's or recipe's earlier states, kept by the function before each change (0283), each with
//                 Restore — in place, its on/off as it is now
//   deletedList   the programs and recipes deleted here, with Restore — made again, a program switched off
// The function decides: every block here is said first in the console, and checked again on FarmNet.
import { rpc } from '../api.js';
import { el, drawer, toast, busy, confirmDrawer, confirmPop, farmLocal, loading, emptyState } from '../ui.js';
import { askNow, bad, num, soft, sourcesOf } from './shell.js';
import * as W from './windows-plan.js';
import { runCommand, tagCmd } from '../registry.js';
import { heldByRefill } from './refill.js';
import { takesRecipe } from './refill-state.js';
import { openProgram } from './programs.js';
import { openRecipe } from './recipes.js';

const when = at => farmLocal(at).replace('T', ' ').slice(0, 16);
const WHAT = {
  program_set: 'changed', formula_set: 'changed', program_remove: 'deleted', formula_remove: 'deleted',
  program_restore: 'put back', formula_restore: 'put back', mix_set: 'changed', mix_restore: 'put back',
  disi_set: 'changed', disi_restore: 'put back', chiller_set: 'changed', chiller_restore: 'put back',
};
const nameOk = n => n.length > 0 && n.length <= 40 && !/[\u0000-\u001f<>]/.test(n);

// ── Copy… ───────────────────────────────────────────────────────────────────────────────────────────────────
export function copyThing(ctx, c, kind, obj, existingNames, recipes, after, places = []) {
  const what = kind === 'program' ? 'program' : 'recipe';
  const d = drawer(`Copy "${obj.NM}"`, `${c.name} · a new ${what} with the same settings${kind === 'program' ? ', switched off' : ''}`);
  const name = el('input', 'input'); name.maxLength = 40;
  let n0 = `${obj.NM} (copy)`.slice(0, 40), k = 2;
  while ((existingNames || []).some(x => String(x).trim().toLowerCase() === n0.toLowerCase())) n0 = `${obj.NM} (copy ${k++})`.slice(0, 40);
  name.value = n0;
  const f = el('div', 'field'); f.append(el('label', null, 'Name of the copy'), name);
  d.body.append(f, el('div', 'hint', kind === 'program'
    ? 'Its times, days, water sources, valves and recipe are copied. It stays off until you switch it on.'
    : 'Its EC and pH targets, channels and mixing settings are copied. No program uses it until you choose it.'));
  const go = tagCmd(el('button', 'btn btn-primary', 'Copy it'), kind === 'program' ? 'program_copy' : 'formula_copy', obj.ID);
  go.onclick = async () => {
    const n = name.value.trim();
    if (!nameOk(n)) { toast('A name of 1 to 40 characters, without < or >', 'bad'); name.focus(); return; }
    if ((existingNames || []).some(x => String(x).trim().toLowerCase() === n.toLowerCase())) { toast(`A ${what} "${n}" exists already`, 'bad'); return; }
    busy(go, true, 'Copying…');
    let res;
    try { res = await runCommand(kind === 'program' ? 'program_copy' : 'formula_copy', { id: c.id, proId: obj.ID, changes: { name: n } }, { ctx }); }
    catch (e) {
      // FarmNet may have made it all the same: no second one from here
      d.body.append(el('div', 'note bad', `${e.message}. FarmNet may have made the ${what} all the same: look for it on the page before copying again.`));
      busy(go, false, 'Copy it'); go.disabled = true; (after || ctx.redraw)(); return;
    }
    d.close();
    toast(`"${n}" made on FarmNet${kind === 'program' ? ', switched off' : ''}`, 'ok');
    if (res?.warning) toast(res.warning, 'bad');
    const id = Number(res?.created ?? res?.data?.ID);
    const done = after || ctx.redraw;
    if (!Number.isInteger(id)) { done(); return; }
    if (kind === 'program') openProgram(ctx, c, { ID: id, NM: n }, recipes, undefined, done, { places });
    else openRecipe(ctx, c, { ID: id, NM: n }, [], done);
  };
  d.footer.append(go);
  setTimeout(() => { name.focus(); name.select(); }, 50);
}

// ── the ✕ ───────────────────────────────────────────────────────────────────────────────────────────────────
// info: a program { on, running } as the page read it; a recipe { users: [names] }
export async function quickDelete(ctx, c, kind, obj, info) {
  if (kind === 'program') {
    if (info.on) { toast(`"${obj.NM}" is switched on: open it, untick "Program on", save, then delete it`, 'bad'); return; }
    if (info.running) { toast(`"${obj.NM}" is running or waiting to run now: stop it before deleting it`, 'bad'); return; }
  } else if (info.users?.length) {
    const mixOnly = info.users.every(u => / \(mixing\)$|^a mixer now$/.test(u));
    toast(`"${obj.NM}" is used by ${info.users.join(', ')}: ${mixOnly ? 'change that on FarmNet\'s mixer first' : `choose another recipe for ${info.users.length === 1 ? 'it' : 'them'} first`}`, 'bad'); return;
  }
  // a popup, not the side window; it stays with a spinner while FarmNet deletes (owner, 16 Dec 2026)
  const ok = await confirmPop(`Delete "${obj.NM}" on FarmNet?`,
    kind === 'program'
      ? 'The program, its start times and its valves are deleted on FarmNet. A copy is kept here: it can be made again from "Deleted" below the runs.'
      : 'The recipe is deleted on FarmNet. FarmNet is checked first: if any irrigation or mixing program uses it, nothing is deleted. A copy is kept here: it can be made again from "Deleted".',
    'Delete it', true,
    { work: () => runCommand(kind === 'program' ? 'program_remove' : 'formula_remove', { id: c.id, proId: obj.ID }, { ctx }),
      waiting: 'Deleting on FarmNet… this can take up to a minute' });
  if (!ok) return;
  toast(`"${obj.NM}" deleted on FarmNet`, 'ok');
  ctx.redraw();
}

// ── a recipe dropped on a program ───────────────────────────────────────────────────────────────────────────
export async function assignRecipe(ctx, c, p, par, r, recipes) {
  if (!par || !Array.isArray(par.SRC)) { toast(`FarmNet did not give "${p.NM}" in full: open it to choose its recipe`, 'bad'); return; }
  const srcs = par.SRC.filter(s => s && s.FF !== false);
  if (!srcs.length) {
    const water = par.SRC.map(s => s.SNM).filter(Boolean).join(', ') || 'no water source yet';
    toast(par.SRC.length ? `"${p.NM}" runs clear water (${water}): it mixes no recipe` : `"${p.NM}" has no water source yet: open it and add one`, 'bad');
    return;
  }
  let src = srcs[0];
  if (srcs.length > 1) {
    src = await new Promise(resolve => {
      const d = drawer(`Which water of "${p.NM}"?`, 'It has more than one water source that mixes a recipe', { onClose: () => resolve(null) });
      srcs.forEach(s => {
        const b = el('button', 'btn', `${s.SNM || 'Water source ' + s.SID} — now ${nameOf(recipes, s.FID)}`); b.type = 'button';
        b.onclick = () => { resolve(s); d.close(); };
        d.body.append(b);
      });
    });
    if (!src) return;
  }
  if (Number(src.FID) === Number(r.ID)) { toast(`"${p.NM}" mixes "${r.NM}" already`); return; }
  const on = num(par.EN?.V ?? par.EN) !== 0;
  const ok = await confirmDrawer(`"${p.NM}" mixes "${r.NM}"?`,
    `"${p.NM}" will mix "${r.NM}" instead of ${nameOf(recipes, src.FID)}${srcs.length > 1 ? ` for ${src.SNM}` : ''}, from its next start.`
      + (on ? ' It is switched on: its next run already uses the new recipe.' : ' It is switched off: nothing runs until it is switched on.'),
    'Change it');
  if (!ok) return;
  try {
    await runCommand('program_set', { id: c.id, proId: p.ID, changes: { recipes: [{ sid: Number(src.SID), fid: Number(r.ID) }] } }, { ctx });
    toast(`"${p.NM}" now mixes "${r.NM}"`, 'ok');
  } catch (e) { toast(e.message, 'bad'); return; }
  ctx.redraw();
}
const nameOf = (recipes, id) => (Number(id) === -1 || id === undefined ? 'no recipe' : `"${(recipes || []).find(x => Number(x.ID) === Number(id))?.NM || 'recipe #' + id}"`);

// ── earlier states, with Restore ────────────────────────────────────────────────────────────────────────────
const listOf = (ctx, c, kind, object, limit) =>
  rpc('farmnet_snapshots', { p_farm: ctx.farm.id, p_centre: c.id, p_kind: kind, p_object: object ?? null, p_limit: limit }, { quiet: true });

// the command that puts a kept copy back; a mixing program's (0310) gives back its recipe only
const RESTORE = { program: 'program_restore', recipe: 'formula_restore', mixing: 'mix_restore', disinfection: 'disi_restore', chiller: 'chiller_restore' };
// what comes back of the disinfector's program and of the chiller (0312)
const PART = { disinfection: ['days and times', 'Its on/off stays as it is now.'], chiller: ['two temperatures', 'Nothing else changes.'] };
async function restore(ctx, c, kind, s, inPlace, after) {
  const part = PART[kind];
  const ok = await confirmDrawer(part ? `Put the ${part[0]} of "${s.name}" back?` : kind === 'mixing' ? `Put the recipe of "${s.name}" back?` : inPlace ? `Put "${s.name}" back as it was?` : `Make "${s.name}" again?`,
    part
      ? `"${s.name}" gets back the ${part[0]} it had on ${when(s.at)}, before it was ${WHAT[s.action] || 'changed'} by ${s.by}. ${part[1]} What it is now is kept too: this can be undone the same way.`
      : kind === 'mixing'
      ? `"${s.name}" mixes again the recipe it had on ${when(s.at)}, before it was ${WHAT[s.action] || 'changed'} by ${s.by}. Its on/off and its levels stay as they are now.`
      : inPlace
      ? `"${s.name}" becomes as it was on ${when(s.at)}, before it was ${WHAT[s.action] || 'changed'} by ${s.by}.${kind === 'program' ? ' Its on/off stays as it is now.' : ''} What it is now is kept too: this can be undone the same way.`
      : `FarmNet makes a new ${kind} with the settings "${s.name}" had on ${when(s.at)}${kind === 'program' ? ', switched off' : ''}. It gets a new number.`,
    inPlace ? 'Put it back' : 'Make it again');
  if (!ok) return false;
  try {
    const res = await runCommand(RESTORE[kind], { id: c.id, snapshot: s.id }, { ctx });
    toast(res?.restored !== undefined ? `"${s.name}" put back` : `"${s.name}" made again (number ${res?.created ?? '?'})${kind === 'program' ? ', switched off' : ''}`, 'ok');
    if (res?.warning) toast(res.warning, 'bad');
  } catch (e) { toast(e.message, 'bad'); return false; }
  (after || ctx.redraw)();
  return true;
}

// a folded "History" in a drawer: the earlier states of this program or recipe
export function historyOf(ctx, c, kind, obj, close) {
  const box = el('details', 'ir-section ir-history');
  box.append(el('summary', 'hint', 'History — earlier states kept here, to put back'));
  let loaded = false;
  box.ontoggle = async () => {
    if (!box.open || loaded) return;
    loaded = true;
    const list = el('div', 'ir-history-list'); box.append(list);
    list.append(loading('Reading…'));
    let rows;
    try { rows = await listOf(ctx, c, kind, obj.ID, 30); }
    catch (e) { list.replaceChildren(bad(`The history could not be read: ${e.message}`)); return; }
    list.textContent = '';
    if (!rows?.length) { list.append(emptyState('Nothing kept yet: a state is kept each time it is changed here.')); return; }
    rows.forEach(s => {
      const r = el('div', 'fc-param');
      r.append(el('span', null, `${when(s.at)} · before it was ${WHAT[s.action] || s.action} · ${s.by}`), el('span', 'hint', s.name || ''));
      // its number deleted at or after this state: it may carry another one now, so it is made again, never put in place
      // (the function decides the same way)
      const removedAfter = rows.some(x => /_remove$/.test(x.action) && String(x.at) >= String(s.at));
      if (ctx.may && s.made_again != null) r.append(el('span', 'hint', `made again as ${s.made_again}`));
      else if (ctx.may) {
        const b = tagCmd(el('button', 'btn btn-sm', removedAfter ? 'Make again…' : 'Restore…'), RESTORE[kind], s.id); b.type = 'button';
        b.onclick = async () => { b.disabled = true; if (await restore(ctx, c, kind, s, !removedAfter, () => { close(); ctx.redraw(); })) return; b.disabled = false; };
        r.append(b);
      } else r.append(el('span'));
      list.append(r);
    });
  };
  return box;
}

// a folded "Deleted" on the page: what was deleted here and is not on FarmNet now
export function deletedList(ctx, c, presentPrograms, presentRecipes) {
  const box = el('details', 'ir-runs ir-deleted');
  const sum = el('summary', 'fc-head fc-subhead'); sum.append(el('h4', 'fc-sub', 'Deleted'), el('div', 'spacer'), el('span', 'hint', 'kept here, to make again'));
  box.append(sum);
  let loaded = false;
  box.ontoggle = async () => {
    if (!box.open || loaded) return;
    loaded = true;
    const list = el('div'); box.append(list);
    let rows;
    try { rows = await listOf(ctx, c, null, null, 200); }
    catch (e) { list.append(bad(`The list could not be read: ${e.message}`)); return; }
    const seen = new Set();
    const gone = (rows || []).filter(s => /_remove$/.test(s.action) && (s.made_again === null || s.made_again === undefined)).filter(s => {
      const key = `${s.kind}|${s.object_id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return !(s.kind === 'program' ? presentPrograms : presentRecipes).has(Number(s.object_id));
    });
    if (!gone.length) { list.append(emptyState('Nothing deleted here.')); return; }
    gone.forEach(s => {
      const r = el('div', 'fc-param');
      r.append(el('span', null, `${s.kind === 'program' ? 'Program' : 'Recipe'} "${s.name}"`), el('span', 'hint', `deleted ${when(s.at)} by ${s.by}`));
      if (ctx.may) {
        const b = tagCmd(el('button', 'btn btn-sm', 'Make again…'), s.kind === 'program' ? 'program_restore' : 'formula_restore', s.id); b.type = 'button';
        b.onclick = async () => { b.disabled = true; if (!(await restore(ctx, c, s.kind, s, false))) b.disabled = false; };
        r.append(b);
      } else r.append(el('span'));
      list.append(r);
    });
  };
  return box;
}

// ── On / Off and Water now, on each program's row (owner, 15 Dec 2026: "on each programme a easy switch button with
// ON/OFF + ONE forced shot") ────────────────────────────────────────────────────────────────────────────────────
//   the switch    program_set { on } — what the drawer's "Program on" tick sends, one click, on or off, nothing asked
//                 (owner, 16 Dec 2026: "direct use … without the side window"; until then switching off asked). Greyed, with the reason on hover, when FarmNet does not let the on/off be
//                 changed (EEN false), when it follows DIY periods (a sun-cycle program: its panel sets them), when
//                 FarmNet's program in full could not be read, and on for a program with no valve (FarmNet refuses it)
//   Water now     irrigation_program_start — one run now, its schedule untouched, asked in a small popup (confirmPop,
//                 16 Dec 2026); only for a program FarmNet lists as one to start by hand, never while a valve of it is
//                 open. A cycle program stays on FarmNet's running list all the time it is on, "Circ. Interval" with no
//                 valve (VID -1) between its shots: that is not running (16 Dec 2026: Water now was greyed for every
//                 cycle program). FN_LINK says nothing of a program switched off: the button follows FarmNet's own list.
const valOf = x => (x && typeof x === 'object' && 'V' in x ? x.V : x);
const minsOf = s => { const n = Number(s) || 0; return n >= 60 ? `${Math.round(n / 6) / 10} min` : `${n} s`; };

export function programControls(ctx, c, p, par, { manual, running, after, sunEn = null, sunErr = false }) {
  const box = el('div', 'ir-ctl');
  box.onclick = e => e.stopPropagation();          // the row opens the program; these do not
  box.onkeydown = e => e.stopPropagation();
  const name = String(p.NM ?? '').trim();
  const en = par && typeof par.EN === 'object' ? par.EN : null;
  const nValves = par && Array.isArray(par.SRC) ? par.SRC.reduce((a, s) => a + (Array.isArray(s?.VAL) ? s.VAL.length : 0), 0) : 0;
  const isRunning = running.has(name);             // a valve of it open now (not a cycle program between shots)
  // its on/off per period (DIY): switched as its sun-cycle panel's Save does. A sun-cycle program whose on/off is no DIY
  // (its periods read, not linked: "NFT new", 17 Dec 2026) has one on/off, switched as any other program's — as the
  // clock's onOf reads it; it was greyed "could not be read". Only periods that could not be read leave it unknown.
  const sun = !!par && W.isSunCycle(par) && W.linked(sunEn);
  const unread = !!par && W.isSunCycle(par) && !sun && (sunErr || !sunEn);
  // on: a sun-cycle program when any of its periods is on (its on/off periods as the page read them), else its one value
  const on = !par || unread ? null : sun ? W.enNowOf(par, sunEn).some(Boolean) : num(valOf(par.EN)) !== 0;

  // the switch
  const sw = tagCmd(el('button', 'switch'), 'program_set', p.ID); sw.type = 'button';
  sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(!!on));
  sw.setAttribute('aria-label', `${name}: program ${on ? 'on' : 'off'}`);
  const why = !par ? 'FarmNet did not send this program in full: open it to try again'
    : on === null ? 'Its on/off periods could not be read: open it to check them'
    : !en ? 'FarmNet holds no on/off for this program'
    : en.EEN === false ? 'FarmNet does not let this on/off be changed'
    : en.DEN === true && !sun ? 'Its on/off follows its periods (DIY): open it to change them'
    : !on && nValves === 0 ? 'A program with no valve cannot be on: open it and add a valve'
    : null;
  // greyed with aria-disabled, not disabled: a click on a disabled button may reach the row and open the drawer
  const off = (b, yes) => { b.setAttribute('aria-disabled', String(!!yes)); b.classList.toggle('is-disabled', !!yes); };
  const isOff = b => b.getAttribute('aria-disabled') === 'true';
  off(sw, why);
  sw.title = why || (on ? `On: FarmNet starts it on its days. Click to switch it off` : `Off: FarmNet does not start it. Click to switch it on`);
  // asked in a popup that stays, a spinner turning, while FarmNet changes it (owner, 16 Dec 2026)
  sw.onclick = async () => {
    if (isOff(sw)) return;
    const to = !on;
    off(sw, true);                                 // one click at a time
    let res = null;
    const ok = await confirmPop(`Switch "${name}" ${to ? 'on' : 'off'}?`,
      to ? `FarmNet starts it again on its days${sun ? ', in the periods that have a cycle' : ''}.`
         : `FarmNet stops starting it until it is switched on again.${isRunning ? ' A shot under way goes on to its end; to cut it short, stop it on FarmNet or at the machine.' : ''}`,
      to ? 'Switch on' : 'Switch off', !to,
      { work: async () => { res = sun ? await switchSun(ctx, c, p, name, to)
                                      : await runCommand('program_set', { id: c.id, proId: p.ID, changes: { on: to } }, { ctx }); return res; },
        waiting: `Switching ${to ? 'on' : 'off'} on FarmNet… this can take up to a minute` });
    if (!ok) { off(sw, false); return; }           // the person said no, it was not sent (said why), or it failed (shown)
    sw.setAttribute('aria-checked', String(to));
    toast(`"${name}" ${to ? 'on' : 'off'} — FarmNet: ${res?.msg || 'OK'}`, 'ok');
    setTimeout(after, 1200);                       // FarmNet takes a moment to show the new state
  };

  // Water now
  const m = (manual || []).find(x => Number(x.ID) === Number(p.ID));
  // a small ▶ in the block's corner (owner, 16 Dec 2026: "try to shrink everything"); its name for a screen reader
  const go = tagCmd(el('button', 'btn btn-sm ir-go-now', '▶'), 'irrigation_program_start', p.ID); go.type = 'button';
  go.setAttribute('aria-label', `Water ${name} now`);
  off(go, !m || isRunning);
  go.title = !m ? 'FarmNet does not list this program as one to start by hand'
    : isRunning ? 'It is running now' : 'One run now; its schedule does not change';
  const what = !m ? '' : (m.SRC || []).map(s => `${s.NM}${s.FNM && s.FNM !== 'None' ? ' (' + s.FNM + ')' : ''}: ` +
    (s.VALVE || []).map(v => `${v.NM} ${minsOf(v.ATM ?? v.STM)}`).join(', ')).join(' · ');
  go.onclick = async () => {
    if (isOff(go) || heldByRefill(ctx, c, !par || takesRecipe(par))) return;
    off(go, true);
    let res = null;
    const ok = await confirmPop(`Water "${name}" now?`, `One run at once on ${c.name}${what ? ' — ' + what : ''}. Its schedule does not change.`, 'Water now', false,
      { work: async () => { res = await runCommand('irrigation_program_start', { id: c.id, proId: p.ID }, { ctx }); return res; },
        waiting: 'Starting on FarmNet… this can take up to a minute' });
    if (!ok) { off(go, false); return; }
    toast(`"${name}" started — FarmNet: ${res?.msg || 'OK'}`, 'ok');
    setTimeout(after, 1200);
  };

  box.append(sw, go);
  return box;
}

// A sun-cycle program's on/off is DIY, one value per period (P1 from sunrise, P2 from noon, P3 from sunset): FarmNet takes
// it from those periods, not from the program's own on/off. So the row switch does what the panel's Save does for it
// (suncycle.js saveSun, the on/off step alone): FarmNet read fresh, the on/off periods built by windows-plan.js enDiy —
// on: each period that has a cycle (an off time) on, a period with none stays off; off: every period off — checked as
// the panel checks them (checkDiy), then diy_edit, with switch_on when switching on (the function refuses 100 on a
// program that is off without it, and refuses it from the AI). Returns FarmNet's answer, or null when nothing was sent.
async function switchSun(ctx, c, p, name, to) {
  let par, st, cst, en, srcs;
  try {
    par = await askNow(ctx.farm, 'program_param', { id: c.id, proId: p.ID });
    if (!par || typeof par !== 'object' || Number(par.ID) !== Number(p.ID)) throw new Error('FarmNet did not show the program');
    const sr = W.srsOf(par);
    const get = x => askNow(ctx.farm, 'diy_get', { id: c.id, type: 0, proId: p.ID, SR: x }).then(W.diyOf);
    [st, cst, en, srcs] = await Promise.all([get(sr.st), get(sr.cst), get(sr.en), soft(sourcesOf(ctx.farm))]);
  } catch (e) { toast(`Not sent: FarmNet could not be read (${e?.message || e})`, 'bad'); return null; }
  if (!W.isSunCycle(par)) { toast(`Not sent: "${name}" is no longer a sun-cycle program on FarmNet — the page is redrawn`, 'bad'); setTimeout(ctx.redraw, 300); return null; }
  if (!W.linked(en)) { toast(`Not sent: the on/off periods of "${name}" could not be read as DIY — open it to check them`, 'bad'); return null; }
  // P1 / P3 start from the interval's periods (as in the panel): not read, they would fall to 0 and shift the on/off periods
  if (!W.linked(cst)) { toast(`Not sent: the interval periods of "${name}" could not be read as DIY — open it to check them`, 'bad'); return null; }
  const plan = W.planFromFarmnet(p, par, { st, cst, en, isDrain: () => false, isWeather: () => false });
  plan.enNow = to ? W.enNowOf(par, en) : [false, false, false];
  plan.switchOn = to;
  if (to && !plan.periods.some(x => x.off !== null)) { toast(`Not sent: no period of "${name}" has a cycle — open it to set one`, 'bad'); return null; }
  const built = W.enDiy(plan, true);
  if (!built) { toast('Not sent: the on/off periods could not be built', 'bad'); return null; }
  const body = { ...built, influe: en.influe || [] };
  const problems = W.checkDiy('en', en, body, new Set((srcs.v || []).map(x => x.id)),
    { switchOn: to, offNow: !W.enNowOf(par, en).some(Boolean), lim: par.EN });
  if (problems.length) { toast(`Not sent: on/off — ${problems[0]}`, 'bad'); return null; }
  // never on while it may run together with the others on its pump (owner, 27 Dec 2026): set to wait for them first
  if (to && Number(par.CMD) === 1) await runCommand('program_set', { id: c.id, proId: p.ID, changes: { cmd: 0 } }, { ctx, summary: `Sun cycle · ${name}: waits for the others on its pump` });
  return runCommand('diy_edit', { id: c.id, type: 0, proId: p.ID, SR: W.srsOf(par).en, diy: body, ...(to ? { switch_on: true } : {}) },
    { ctx, summary: `Sun cycle · ${name}: switched ${to ? 'on' : 'off'} from its row` });
}
