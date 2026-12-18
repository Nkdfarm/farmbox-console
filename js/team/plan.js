// Team page: the plan card (this team tried first, applied on a click)
import { rpc } from '../api.js';
import { el, toast, busy, farmToday, fmtDate } from '../ui.js';
import { paint, reload } from './index.js';
import { S, teamWeek } from './state.js';

// ── the plan with this team: tried first, applied on a click ────────────────
function planRange() {
  const r = teamWeek();
  const today = farmToday();
  return { p_from: r.p_from < today ? today : r.p_from, p_to: r.p_to };
}
const niceDay = s => fmtDate(s, { weekday: 'short' });

export function planCard() {
  const c = el('div', 'card card-pad team-plan');
  const r = planRange();
  const span = `${niceDay(r.p_from)} – ${niceDay(r.p_to)}`;
  c.append(el('div', 'sec-title', `The plan with this team · ${span}`));
  if (r.p_to < r.p_from) { c.append(el('div', 'hint', 'This week is over.')); return c; }
  c.append(el('div', 'hint', 'See what “Assign automatically” would give each person with the numbers above. Nothing changes here: “Plan the week…” takes you to Tasks, where the plan is applied and validated; ' +
    'the Friday plan uses the same numbers by itself.'));
  const row = el('div', 'row team-more');
  const tryb = el('button', 'btn', S.preview ? 'Preview again' : 'Preview the plan');
  tryb.onclick = async () => {
    busy(tryb, true, 'Trying…');
    try { S.preview = await rpc('team_preview', { p_farm: S.farm.id, ...r }, { quiet: true }); paint(); }
    catch (e) { busy(tryb, false); toast(e.message, 'bad'); }
  };
  row.append(tryb);
  // one way to plan (B5, 18 Dec 2026): applying is done in Tasks › Plan the week, with its confirmation, not here
  const go = el('button', 'btn btn-primary', 'Plan the week…');
  go.onclick = () => { sessionStorage.setItem('fbc_plan_the_week', r.p_from); location.hash = '#/week/board'; };
  row.append(go);
  if (S.preview) {
    const res = S.preview.result || {};
    const un = res.unassigned || [], ci = res.call_ins || [];
    const say = el('div', 'note' + (un.length ? ' warn' : ''));
    say.textContent = `${res.assigned ?? 0} of ${res.tasks ?? 0} open tasks would get a name — each person’s hours are in the table above (“with this team”).`
      + (un.length ? ` ${un.length} would stay without: ${un[0].reason}.` : '')
      + (ci.length ? ` ${ci.length} call-in${ci.length > 1 ? 's' : ''} (${[...new Set(ci.map(x => x.worker))].join(', ')}).` : '')
      + (res.left_alone ? ` ${res.left_alone} already started stay as they are.` : '');
    c.append(say);
  }
  c.append(row);
  return c;
}
