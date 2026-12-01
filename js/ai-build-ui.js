// ═══════════════════════════════════════════════════════════════════════════
// Creation mode — the screen (AI build mode P5, owner 20 Nov 2026, docs/ai-build-mode.md). The executor is ai-build.js;
// this module gives it the page and draws what it does:
//   - the violet frame (body.ai-building) and a line at the top of the head: "AI building · step n/N · Stop", then
//     "AI changes to review", "Applying n/N…";
//   - the replay: each step's page is opened (location.hash), its button (data-cmd, found by the registry's findAnchor)
//     scrolled to and highlighted for a moment — never clicked;
//   - the "AI changes" tray (a fixed panel): every draft a greyed, striped card grouped by page; open one to change its
//     arguments (a form from the command's schema), ✕ to remove it, Discard all, Validate;
//   - the lock, FOR THIS PERSON ONLY (it is this console's own state, nothing is sent): while a build runs or waits for
//     review everything but the tray, the build line and the emergency controls is inert (pointer-events, aria-disabled,
//     focus and keys kept out) and dimmed. The emergency controls are the registry's emergency commands (Stop the run,
//     Pause, Resume) and anything inside a drawer marked data-emergency: ui.js marks a drawer so when it is opened with
//     { emergency: true } (FarmNet's Pause, Resume and Stop drawers and their confirms, farmnet/commands.js), and only
//     then — a drawer anything else opens during the lock is locked too; such a drawer sits above the tray. The console
//     has no alarm acknowledgement yet; one would carry data-emergency. A drawer opened before the build is locked too;
//   - the band always has a way out: Stop while building (to review, or ended when nothing was staged), Discard all in
//     review; only a Validate in flight has none, and each of its steps is given up after 45 s (ai-build.js);
//   - 5 minutes without input (pointer or keyboard) ends it by itself (ai-build.js), with a notice;
//   - one plan is built in one tab only: the Web Locks lock "ai-build:<plan id>" is held from Build it until the build
//     closes, so a second tab (or window) of the same browser is told it is already being built there (without
//     navigator.locks, as before: only this tab's own guard); Validate stops before a step when the person signed in
//     changed since it was pressed.
// ═══════════════════════════════════════════════════════════════════════════
import { rpc, fn, getSession } from './api.js';
import { el, toast } from './ui.js';
import { createBuild } from './ai-build.js';
import { getCommand, listCommands, findAnchor, runCommand } from './registry.js';
import { pageTitle } from './assistant-shape.js';

const HIGHLIGHT_MS = 900;
const FIND_MS = 2500;
const READ_MS = 8000;    // the Build switches' read before building: one that hangs is taken as unreadable
let current = null;      // { build, ctx, open (the draft whose form is open), release (the tab lock), staged (told) }
let starting = false;    // between Build it and the executor's start: the reads of the Build switches
let startGone = false;   // the FarmBox changed or the person signed out during those reads: the build never begins
let bandEl = null, trayEl = null, styleEl = null;
const wait = ms => new Promise(r => setTimeout(r, ms));
export const building = () => starting || (!!current && !!current.build?.state().locked);

// ── the replay (also the history strip's Play, op-strip.js: navigate, locate and highlight, never a click) ───────────
export async function navigate(page) {
  if ((location.hash || '').split('?')[0] === page) { await wait(120); return; }
  location.hash = page;
  await wait(350);           // app.js draws the page on hashchange
}
// A drawer (ui.js drawer()) is appended to document.body, outside #shell: its buttons (a program's Save, Restore…, the
// climate Save…, the run controls) are searched too — the open drawers first, the topmost first, then the page. Only
// what is on screen: a drawer that is not in the document, hidden (display none, aria-hidden) or with no box is skipped,
// and so is an anchor with no client rects.
const shown = n => !!n && n.isConnected && !n.closest?.('[hidden], [aria-hidden="true"], [inert]') && n.getClientRects().length > 0;
function findVisible(name, args) {
  const roots = [...document.querySelectorAll('body > aside.drawer')].reverse();
  const shell = document.getElementById('shell');
  for (const r of [...roots, shell || document]) {
    if (r !== shell && !shown(r)) continue;
    const a = findAnchor(name, args, r);
    if (shown(a)) return a;
  }
  return null;
}
export async function locate(name, args, findMs = FIND_MS) {
  const t0 = Date.now();
  for (;;) {
    const a = findVisible(name, args);
    if (a) return a;
    if (Date.now() - t0 > findMs) return null;
    await wait(120);
  }
}
export async function highlight(node) {
  try { node.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { node.scrollIntoView?.(); }
  node.classList.add('ai-replay');
  await wait(HIGHLIGHT_MS);
  node.classList.remove('ai-replay');
}

// ── the lock ────────────────────────────────────────────────────────────────────────────────────────────────────────
const EMERGENCY_CMDS = () => listCommands().filter(c => c.emergency).map(c => `[data-cmd="${c.name}"]`);
const EMERGENCY = () => [...EMERGENCY_CMDS(), '[data-emergency]'];
export const emergencySelectors = EMERGENCY;   // the report's lock leaves the same controls free (report-ui.js)
// while a report is open (report-ui.js, body.ai-reporting) the assistant band holds it, and it is the one thing to use
const allowed = node => !!node?.closest?.('#aiBuildBand, #aiTray, ' + (document.body.classList.contains('ai-reporting') ? '#aiBand, ' : '') + EMERGENCY().join(', '));

// ── a failed build (reports, 0297): told once per build to whoever listens (report-ui.js), which decides with
// report-rules.js whether it is reported — never for a connection failure, never for the person's own Stop or Discard
let failureListener = null;
export function onBuildFailure(cb) { failureListener = cb; }
function tellFailure(f, plan) {
  try { failureListener?.({ failure: f, plan }); } catch (e) { console.warn('ai-build: the report listener failed', e); }
}
function onKey(e) {
  if (!current) return;
  current.build.touch();
  if (!current.build.state().locked || allowed(e.target)) return;
  if (['Enter', ' ', 'Spacebar', 'Delete', 'Backspace'].includes(e.key) || e.key.length === 1) { e.preventDefault(); e.stopPropagation(); }
}
function onFocus(e) {
  if (current?.build.state().locked && !allowed(e.target) && e.target !== document.body) { try { e.target.blur(); } catch { /* none */ } }
}
const onPointer = () => current?.build.touch();
function lock(on) {
  document.body.classList.toggle('ai-locked', on);
  // a report still open (report-ui.js) keeps the page disabled when the build's lock ends under it
  const kept = n => document.body.classList.contains('ai-reporting') && n.matches('.rail, #page');
  document.querySelectorAll('.rail, #page, #head > :not(#aiBuildBand)').forEach(n => { if (on) n.setAttribute('aria-disabled', 'true'); else if (!kept(n)) n.removeAttribute('aria-disabled'); });
  if (on && !styleEl) {
    styleEl = el('style');
    // #shell: above the specificity of the lock's own rules (#page > *), so an emergency control stays live inside the page
    styleEl.textContent = `body.ai-locked :is(${EMERGENCY().join(', ')}), body.ai-locked #shell :is(${EMERGENCY().join(', ')}) { pointer-events: auto; }
body.ai-locked :is(${EMERGENCY_CMDS().join(', ')}) { outline: 2px solid var(--error); outline-offset: 2px; }`;
    document.head.append(styleEl);
  }
  if (!on && styleEl) { styleEl.remove(); styleEl = null; }
}
function listen(on) {
  const f = on ? 'addEventListener' : 'removeEventListener';
  document[f]('keydown', onKey, true);
  document[f]('focusin', onFocus, true);
  document[f]('pointerdown', onPointer, true);
  document[f]('pointermove', onPointer, { capture: true, passive: true });
  document[f]('wheel', onPointer, { capture: true, passive: true });
}

// ── the build line ──────────────────────────────────────────────────────────────────────────────────────────────────
function paintBand(s) {
  if (!bandEl) {
    bandEl = el('div', 'ai-build-band'); bandEl.id = 'aiBuildBand'; bandEl.setAttribute('role', 'status'); bandEl.setAttribute('aria-live', 'polite');
    (document.getElementById('head') || document.body).prepend(bandEl);
  }
  bandEl.textContent = '';
  const text = s.phase === 'building' ? `AI building · step ${s.at}/${s.total}` + (s.stopped ? ' · stopping…' : '')
    : s.phase === 'review' ? `AI changes to review · ${s.drafts.length} draft${s.drafts.length === 1 ? '' : 's'} · nothing is applied until you validate`
    : s.phase === 'validating' ? `Applying ${s.at}/${s.total}…` : '';
  bandEl.append(el('b', null, text));
  // a way out in every phase but a Validate in flight
  if (s.phase === 'building') {
    const stop = el('button', 'btn btn-sm', 'Stop'); stop.type = 'button';
    stop.title = 'Stop staging: review what was staged, or discard it';
    stop.onclick = () => current?.build.stop();
    bandEl.append(stop);
  } else if (s.phase === 'review') {
    const out = el('button', 'btn btn-sm', 'Discard all'); out.type = 'button';
    out.title = 'Discard every draft: nothing is applied';
    out.onclick = () => current?.build.discard();
    bandEl.append(out);
  }
}

// ── the tray ────────────────────────────────────────────────────────────────────────────────────────────────────────
const parseVal = (s, raw) => {
  if (s.type === 'boolean') return raw;
  if (raw === '' || raw == null) return undefined;
  if (s.type === 'int' || s.type === 'number') return Number(raw);
  if (s.type === 'object' || s.type === 'array' || s.type === 'any') return JSON.parse(raw);
  return raw;
};
function argsForm(d) {
  const c = getCommand(d.command);
  const form = el('form', 'ai-draft-form');
  const inputs = {};
  Object.entries(c.args).forEach(([k, s]) => {
    const lab = el('label', 'ai-draft-field');
    lab.append(el('span', null, (s.label || k) + (s.required ? ' *' : '')));
    const v = d.args?.[k];
    let inp;
    if (s.type === 'boolean') { inp = el('input'); inp.type = 'checkbox'; inp.checked = v === true; }
    else if (s.enum) { inp = el('select', 'input'); ['', ...s.enum].forEach(o => { const op = el('option', null, String(o)); op.value = String(o); inp.append(op); }); inp.value = v == null ? '' : String(v); }
    else if (s.type === 'object' || s.type === 'array' || s.type === 'any') { inp = el('textarea', 'input'); inp.rows = 3; inp.value = v === undefined ? '' : JSON.stringify(v, null, 1); }
    else { inp = el('input', 'input'); inp.type = s.type === 'int' || s.type === 'number' ? 'number' : s.type === 'date' ? 'date' : 'text'; inp.value = v == null ? '' : String(v); if (s.type === 'int') inp.step = '1'; }
    inp.name = k; inputs[k] = { inp, s };
    lab.append(inp); form.append(lab);
  });
  const msg = el('div', 'ai-draft-msg');
  const save = el('button', 'btn btn-sm btn-primary', 'Keep the change'); save.type = 'submit';
  const cancel = el('button', 'btn btn-sm btn-ghost', 'Cancel'); cancel.type = 'button';
  cancel.onclick = () => { current.open = null; paintTray(current.build.state()); };
  form.onsubmit = e => {
    e.preventDefault();
    const args = {};
    try {
      for (const [k, { inp, s }] of Object.entries(inputs)) {
        const raw = s.type === 'boolean' ? inp.checked : inp.value.trim();
        const x = s.enum && raw !== '' && s.enum.every(o => typeof o === 'number') ? Number(raw) : parseVal(s, raw);
        if (x !== undefined && !(s.type === 'boolean' && x === false && d.args?.[k] === undefined)) args[k] = x;
      }
    } catch { msg.textContent = 'A list or an object is written as JSON.'; return; }
    const r = current.build.edit(d.id, args);
    if (!r.ok) { msg.textContent = r.error; return; }
    current.open = null; paintTray(current.build.state());
  };
  const row = el('div', 'row'); row.append(save, cancel);
  form.append(msg, row);
  return form;
}
function draftCard(d, s) {
  const card = el('div', `ai-draft ${d.status}`);
  const head = el('div', 'ai-draft-head');
  head.append(el('b', `ai-step-sign ai-mark-${d.mark === '+' ? 'new' : d.mark === '-' ? 'removed' : 'changed'}`, d.mark === '-' ? '−' : d.mark), el('span', 'ai-draft-sum', d.summary));
  if (s.phase === 'review') {
    const x = el('button', 'btn btn-sm btn-ghost ai-draft-x', '✕'); x.type = 'button'; x.title = 'Remove this draft'; x.setAttribute('aria-label', 'Remove this draft');
    x.onclick = e => { e.stopPropagation(); current.build.remove(d.id); };
    head.append(x);
  }
  card.append(head, el('div', 'ai-draft-meta', d.label + (d.edited ? ' · changed by you' : '') + (d.fixed ? ' · fixed by the AI' : '')));
  if (d.reason) card.append(el('div', 'ai-draft-why', (d.edited ? 'The AI’s reason, before your change: ' : 'Why: ') + d.reason));   // P6: its one-line reason
  (d.warnings || []).forEach(w => card.append(el('div', 'ai-draft-note', '⚠ ' + w)));                         // P6: what was not checked
  if (!d.anchor) card.append(el('div', 'ai-draft-note', 'Its button was not found on the page: staged all the same.'));
  if (d.switches_on) card.append(el('div', 'ai-draft-warn', 'This switches the program ON when you validate.'));
  if (d.status === 'applied') card.append(el('div', 'ai-draft-ok', '✓ Applied'));
  if (d.status === 'failed') card.append(el('div', 'ai-draft-warn', '✕ ' + (d.error || 'Refused')));
  if (d.status === 'not-applied') card.append(el('div', 'ai-draft-note', 'Not applied'));
  if (s.phase === 'review') {
    card.tabIndex = 0; card.setAttribute('role', 'button'); card.title = 'Open to change its arguments';
    const open = () => { current.open = current.open === d.id ? null : d.id; paintTray(current.build.state()); };
    card.onclick = e => { if (!e.target.closest('form')) open(); };
    card.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); open(); } };
    if (current.open === d.id) card.append(argsForm(d));
  }
  return card;
}
function paintTray(s) {
  if (!trayEl) { trayEl = el('aside', 'ai-tray'); trayEl.id = 'aiTray'; trayEl.setAttribute('aria-label', 'AI changes'); document.body.append(trayEl); }
  trayEl.textContent = '';
  const head = el('div', 'ai-tray-head');
  head.append(el('b', null, 'AI changes'), el('span', 'ai-tray-count', `${s.drafts.length} draft${s.drafts.length === 1 ? '' : 's'}`));
  // fold it to its head: nothing on the page stays under the tray (an emergency control above all)
  const min = el('button', 'btn btn-sm btn-ghost ai-tray-min', current.min ? '▴ Open' : '▾ Fold'); min.type = 'button';
  min.title = current.min ? 'Open the AI changes' : 'Fold the AI changes to this line, to see and use the page under them';
  min.setAttribute('aria-expanded', String(!current.min));
  min.onclick = () => { current.min = !current.min; paintTray(current.build.state()); };
  head.append(min);
  trayEl.classList.toggle('min', !!current.min);
  trayEl.append(head);
  if (s.notice) trayEl.append(el('div', 'ai-tray-notice' + (s.result?.failed || s.result?.halted || s.stopped ? ' bad' : ''), s.notice));
  const switches = s.drafts.filter(d => d.switches_on && d.status === 'draft').length;
  if (switches && s.phase === 'review') trayEl.append(el('div', 'ai-draft-warn', `This build switches ${switches} program${switches === 1 ? '' : 's'} on: check ${switches === 1 ? 'it' : 'them'} before you validate.`));
  const body = el('div', 'ai-tray-body');
  const pages = [...new Set(s.drafts.map(d => d.page))];
  pages.forEach(p => {
    const g = el('section', 'ai-tray-page');
    const go = el('button', 'ai-tray-pagehead', `${pageTitle(p)} · ${s.drafts.filter(d => d.page === p).length}`); go.type = 'button';
    go.title = 'Open this page'; go.onclick = () => { if ((location.hash || '').split('?')[0] !== p) location.hash = p; };
    g.append(go);
    s.drafts.filter(d => d.page === p).forEach(d => g.append(draftCard(d, s)));
    body.append(g);
  });
  if (s.phase === 'building') body.append(el('div', 'ai-tray-note', `Staging step ${s.at} of ${s.total}…`));
  trayEl.append(body);
  const foot = el('div', 'row ai-tray-foot');
  if (s.phase === 'review') {
    const discard = el('button', 'btn btn-sm btn-ghost', 'Discard all'); discard.type = 'button';
    discard.onclick = () => current.build.discard();
    const ok = el('button', 'btn btn-sm btn-primary', 'Validate'); ok.type = 'button';
    ok.title = 'Apply these drafts in order, as one group on the Timeline (actor: AI build, validated by you)';
    ok.onclick = () => current.build.validate();
    foot.append(discard, el('div', 'spacer'), ok);
  } else if (s.phase === 'done') {
    const tl = el('button', 'btn btn-sm btn-ghost', 'Open the Timeline'); tl.type = 'button';
    tl.onclick = () => { close(); location.hash = '#/dashboard/timeline'; };
    const cl = el('button', 'btn btn-sm btn-primary', 'Close'); cl.type = 'button'; cl.onclick = close;
    foot.append(tl, el('div', 'spacer'), cl);
  }
  trayEl.append(foot);
}

function paint(s) {
  if (!current) return;
  // the plan counts as built from its first staged draft (a build refused by the cap or a switch can be tried again)
  if (s.staged && !current.staged) { current.staged = true; try { current.ctx.onStaged?.(); } catch (e) { console.warn(e); } }
  // a failure is told after this paint (the screen then shows it: the tray's notice, or the toast once ended)
  // once per failure: a staging stop that left drafts, then a Validate failure of the same build, are two
  const failed = s.failure && s.failure !== current.told ? s.failure : null;
  if (failed) { current.told = failed; current.failed = true; const plan = current.plan; setTimeout(() => tellFailure(failed, plan), 60); }
  const on = s.locked;
  document.body.classList.toggle('ai-building', on);
  lock(on);
  if (on) paintBand(s); else { bandEl?.remove(); bandEl = null; }
  if (s.phase === 'ended') {
    close();
    toast(s.notice, s.idle ? 'bad' : '');
    return;
  }
  paintTray(s);
}
function close() {
  if (!current) return;
  const ctx = current.ctx, release = current.release;
  current = null;
  try { release?.(); } catch { /* the lock goes with the tab anyway */ }
  listen(false); lock(false);
  document.body.classList.remove('ai-building');
  bandEl?.remove(); bandEl = null; trayEl?.remove(); trayEl = null;
  try { ctx.refresh?.(); } catch { /* the page draws again on its own */ }
}

// ── starting a build: Build it in the question box ──────────────────────────────────────────────────────────────────
// the Web Locks lock of one plan, held until release() is called (or the tab closes): a release function when this tab
// has it, null when another tab holds it, undefined when the browser has no navigator.locks or the request failed
export const PLAN_BUSY = 'This plan is already being built in another tab (or window) of this browser: review it there.';
export function lockPlan(planId, locks = typeof navigator !== 'undefined' ? navigator.locks : undefined) {
  if (!planId || typeof locks?.request !== 'function') return Promise.resolve(undefined);
  return new Promise(resolve => {
    let p;
    try {
      p = locks.request('ai-build:' + planId, { ifAvailable: true }, lock => {
        if (!lock) { resolve(null); return undefined; }
        return new Promise(release => resolve(release));   // held until release()
      });
    } catch { resolve(undefined); return; }
    Promise.resolve(p).catch(() => resolve(undefined));
  });
}
const timed = (p, ms) => Promise.race([p, new Promise((_, bad) => setTimeout(() => bad(new Error('no answer')), ms))]);

// ctx: { farm (the FarmBox object), units (ids on screen), refresh(), onStaged() — the first draft is staged }
export async function startBuild(plan, ctx) {
  if (current || starting) { toast('A build is already running or waiting for your review', 'bad'); return null; }
  const farm = ctx.farm;
  if (!farm) { toast('Choose a FarmBox first', 'bad'); return null; }
  starting = true; startGone = false;
  let release, run = null;
  try {
    release = await lockPlan(plan?.id);
    if (release === null) { toast(PLAN_BUSY, 'bad'); return null; }
    run = await begin(plan, ctx, farm, release || null);   // { started: the executor's start() } once it is set up
  } finally {
    starting = false;
    if (!run && release) { try { release(); } catch { /* none */ } }   // never began: let the lock go
  }
  return run ? run.started : null;
}
async function begin(plan, ctx, farm, release) {
  // the Build switches of each unit the plan touches, read once as the person (0285): a family turned off on a step's
  // unit stops the build at that step
  const units = [...new Set([farm.id, ...(plan.steps || []).map(s => s.unit).filter(u => typeof u === 'string' && u)])];
  const permsOf = new Map();
  await Promise.all(units.map(async u => {
    let p = null;
    try { p = await timed(rpc('ai_permissions', { p_farm: u }, { quiet: true }), READ_MS); } catch { p = null; }
    permsOf.set(u, p ? new Map((p.families || []).map(f => [f.code, f])) : null);
  }));
  const mayBuild = (family, unit) => {
    const fams = permsOf.get(unit || farm.id);
    if (!fams) return 'the AI permissions of this FarmBox could not be read';
    const f = fams.get(family);
    return f && f.propose && f.build && !f.always_off ? true : `this FarmBox does not let the AI build changes of ${f?.label || family} (Team › AI permissions)`;
  };
  // each step runs on its own unit (a site of sister units): the FarmBox object when it is the one open, else its id
  const farmFor = unit => (!unit || unit === farm.id ? farm : { id: unit });
  const budget = async () => {
    const b = await rpc('ai_build_budget', { p_farm: farm.id }, { quiet: true });
    const over = !b || Number(b.spent_usd) >= Number(b.cap_usd);
    return { over, text: over ? `This FarmBox's AI has used its daily allowance: nothing is built today. The farm admin or the farm manager can raise it in Settings › Assistant.` : '' };
  };
  const fix = async (step, error) => {
    const r = await fn('assistant', { farm_id: farm.id, units: ctx.units || undefined, messages: [{ role: 'user', content: 'Fix one step of a build.' }],
      fix: { step: { command: step.command, args: step.args, page: step.page, summary: step.summary, unit: step.unit, reason: step.reason, valves: step.valves }, error,
             // its number and the steps before it: the function checks a step reference as in a plan (assistant/plan.ts)
             n: step.n, before: (plan.steps || []).slice(0, Math.max(0, (step.n || 1) - 1)).map(x => ({ command: x.command, unit: x.unit || null })) } }, { quiet: true });
    return r?.ok ? { ok: true, step: r.step } : { ok: false, error: r?.error || 'no answer' };
  };
  if (current) return null;   // only this function sets it, behind `starting`
  if (startGone) { toast('The build did not start: the FarmBox or the person changed meanwhile', 'bad'); return null; }
  current = { ctx, open: null, build: null, release, staged: false, plan, failed: false };
  current.build = createBuild(plan, {
    farm, farmFor, navigate, locate, highlight, fix, mayBuild, budget, run: runCommand,
    newId: () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16))),
    now: () => Date.now(), setTimer: (f, ms) => setTimeout(f, ms), clearTimer: h => clearTimeout(h),
    onChange: s => paint(s),
    userId: () => getSession()?.user?.id || null,
  });
  listen(true);
  const mine = current;
  // wrapped: the caller of begin() must not wait for the whole build (a step may hang until Stop)
  return { started: current.build.start().catch(e => {
    // never left locked: whatever went wrong, the build is ended and the screen given back
    toast('The build stopped: ' + (e?.message || e), 'bad');
    if (!mine.failed) {
      mine.failed = true;
      tellFailure({ at: 'crash', step: null, command: null, summary: null, error: String(e?.message || e), status: typeof e?.status === 'number' ? e.status : null, timeout: false }, plan);
    }
    if (current === mine) { try { mine.build.discard(); } catch { /* none */ } close(); }
    return null;
  }) };
}
// sign-out or another FarmBox: a build in progress is discarded, nothing applied
export function abandonBuild() {
  if (starting) startGone = true;   // still reading the Build switches: begin() stops before anything is staged
  if (!current) return;
  if (current.build?.state().phase === 'validating') return;   // an apply in flight finishes (each step at most 45 s)
  try { current.build?.discard(); } catch { /* the screen is given back below */ }
  close();
}
