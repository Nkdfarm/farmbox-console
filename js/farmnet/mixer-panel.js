// FarmNet › Irrigation: the mixer's side panel, opened by the icon on its box (owner, 29 Dec 2026: "mixing page could be removed is
// redudant … put few intuitive icons directaly on fismart box"). What FarmNet › Mixing had and Irrigation did not: start, pause, resume and
// stop the mixing by hand, its programs (mixing.js), its runs with their volume and how each ended. Its recipes are on Irrigation, in full.
// The page behind does not redraw while a drawer is open, so the panel reads the mixer's state again by itself.
// Pause, Resume and Stop are emergency controls: the panel opens and they answer during an AI build or a report, the rest of it is locked then.
import { el, drawer, farmTime, icon, fmtNum, loading } from '../ui.js';
import { mixerButtons } from './overview.js';
import { mixingRows } from './mixing.js';
import { refillLog } from './refill.js';
import { refillsOf } from './refill-state.js';
import { DAY_SPANS, ask, askNow, bad, keptAtOf, nextOf, num, range, short, show, soft, spanPicker } from './shell.js';

const EVERY = 10000;   // ms between two readings of the mixer's state

export function mixerIcon(ctx, c, f, may) {
  const b = el('button', 'ir-act is-urgent'); b.type = 'button'; b.append(icon('sliders'));
  b.dataset.emergency = '';
  b.title = `${f.name}: start, pause or stop the mixing, its programs and its runs`;
  b.setAttribute('aria-label', `Mixing programs and runs, ${f.name}`);
  b.onclick = () => openMixer(ctx, c, f, may);
  return b;
}

let open = false;   // one panel at a time (a double press)
// may: the person's right to command, the page's lists not waited for: the panel reads its own
export function openMixer(ctx, centre, f, may) {
  if (open) return;
  open = true;
  const c = { ...centre };   // the centre with its status as last read here: a program's window tells the tank's level from it
  let timer = null, quietSince = null;
  const d = drawer(`${f.name} · mixing`, c.name, { emergency: true, onClose: () => { open = false; clearInterval(timer); } });
  const now = el('div', 'fc-unit mx-now'), rest = el('div', 'mx-rest');
  rest.append(loading('Asking FarmNet…'));
  d.body.append(now, rest);
  // an emergency drawer is free as a whole while an AI build or a report locks the console: here only the three controls are
  d.body.addEventListener('click', e => {
    if (!document.body.matches('.ai-locked, .ai-reporting') || e.target.closest('[data-cmd="fert_pause"], [data-cmd="fert_resume"], [data-cmd="fert_stop"]')) return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  const alive = () => d.box.isConnected;
  // what a command of the panel draws again: the panel, and the page behind it
  // a copy, not a child: the registry spreads the ctx it is given
  const px = { ...ctx, may, refills: ctx.refills || [], redraw: () => { if (alive()) { state(true); lists(); } ctx.redraw(); } };

  const drawNow = m => {
    const st = Number(m.status), head = el('div', 'fc-unit-head');
    head.append(el('b', null, 'Now'), el('span', 'pill ' + (m.run ? 'ok' : st ? 'warn' : ''), m.run ? 'Mixing' : st === 1 ? 'Paused' : st === 2 ? 'Stopped' : 'Idle'));
    const kids = [head];
    if (nextOf(m)) kids.push(el('div', 'hint fc-next', nextOf(m)));
    if (px.refills.some(r => r.centre === Number(c.id) && r.mixer === Number(f.id))) kids.push(el('div', 'note warn', 'Refill mode is on: this mixer is paused. Finish it on the page behind.'));
    // every value the mixer gives (its box draws only EC, pH and the flow)
    const vals = (m.dataList || []).filter(x => x?.N);
    if (vals.length) kids.push(el('div', 'hint mx-vals', vals.map(x => `${x.N} ${show(x.V, x.U)}`).join(' · ')));
    if (quietSince) kids.push(el('div', 'note warn', `FarmNet does not answer: this is the state of ${quietSince}.`));
    if (may) { const b = el('div', 'fc-btns'); b.append(...mixerButtons(px, c, m)); kids.push(b); }
    now.replaceChildren(...kids);
  };
  let last = null, lastM = f, shownAt = new Date();
  drawNow(f);
  async function state(force) {
    // not under a window of its own: what it shows was read when it opened
    if (!force && ([...document.querySelectorAll('aside.drawer')].at(-1) !== d.box || document.hidden)) return;
    // the refills too: one started on another console holds this mixer
    const [r, cmds] = await Promise.all([soft(ask(ctx.farm, 'irrigation_detail', { id: c.id })), soft(refillLog(ctx.farm))]);
    if (!alive()) return;
    if (cmds.v) px.refills = refillsOf(cmds.v);
    const m = (r.v?.fertList || []).find(x => Number(x.id) === Number(f.id));
    // not read, or answered from the copy kept: said, with the time it is from
    const silent = !m || keptAtOf(r.v) !== null;
    if (m && !silent) { c.status = { v: r.v }; shownAt = new Date(); quietSince = null; }
    else quietSince ??= farmTime(shownAt);
    const now = JSON.stringify([silent ? lastM : m, px.refills, quietSince]);
    if (!force && now === last) return;
    last = now;
    if (!silent) lastM = m;
    drawNow(lastM);
  }

  let turn = 0;
  async function lists() {
    const my = ++turn, { at } = spanPicker('fbc_fn_mix_span', DAY_SPANS, lists), of = { id: c.id, devId: f.id };
    const [programs, records, recipes, cmds] = await Promise.all([soft(askNow(ctx.farm, 'fert_programs', of)), soft(ask(ctx.farm, 'fert_records', { ...of, ...range(at) })),
      soft(ask(ctx.farm, 'formulas', { id: c.id })), soft(refillLog(ctx.farm))]);
    const full = await Promise.all((Array.isArray(programs.v) ? programs.v : []).map(async p => ({ p, par: (await soft(askNow(ctx.farm, 'mix_param', { id: c.id, proId: p.ID }))).v || null })));
    if (!alive() || my !== turn) return;
    if (cmds.v) px.refills = refillsOf(cmds.v);
    const recs = (records.v?.record || []).slice().sort((a, b) => String(b.ST).localeCompare(String(a.ST)));
    const head = el('div', 'fc-head fc-subhead');
    head.append(el('h4', 'fc-sub', records.e ? 'Runs' : `Runs · ${recs.length} · ${fmtNum(recs.reduce((a, r) => a + (num(r.VLM) || 0), 0), 2)} m³`), el('div', 'spacer'), spanPicker('fbc_fn_mix_span', DAY_SPANS, lists).seg);
    const runs = el('div', 'mx-runs');
    recs.slice(0, 200).forEach(r => {
      const row = el('div', 'mx-run'), a = el('div'), b = el('div');
      a.append(el('b', null, r.NM || '—'), el('span', 'hint', [r.FNM && r.FNM !== 'None' ? r.FNM : 'no recipe', r.MD].filter(Boolean).join(' · ')));
      b.append(el('b', null, num(r.VLM) === null ? '—' : `${fmtNum(num(r.VLM), 2)} m³`), el('span', 'hint', `${short(r.ST) || '—'} → ${r.ET ? String(r.ET).slice(11, 16) : 'now'}`));
      row.append(a, b);
      if (r.SC) row.append(el('span', 'hint mx-why', r.SC));
      runs.append(row);
    });
    if (!recs.length) runs.append(el('div', 'hint', 'It did not run.'));
    rest.replaceChildren(el('h4', 'fc-sub', 'Mixing programs'), programs.e ? bad(programs.e) : mixingRows(px, c, full, recipes.v || []), head, records.e ? bad(records.e) : runs);
  }
  lists();
  timer = setInterval(() => { if (alive()) state(false); else clearInterval(timer); }, EVERY);
}
