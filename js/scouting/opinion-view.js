// The AI's opinion on a zone: how it is written out and how a new one is asked. Shared by Scouting's zone report
// (opinion.js) and the bay's page (bay.js); it keeps no state and imports no page.
import { fn } from '../api.js';
import { el } from '../ui.js';

export const STATUS = { ok: ['ok', 'OK'], watch: ['warn', 'Watch'], act: ['bad', 'Act now'] };
export const TREND_AI = { better: ['ok', '▼ getting better'], stable: ['', '– stable'], worse: ['bad', '▲ getting worse'], unclear: ['', '? trend unclear'] };

// a new opinion on the zone (or one table of it); it comes back once it is written
export async function askOpinion(farm, zoneId, systemId = null) {
  const r = await fn('zone-opinion', { farm_id: farm.id, zone_id: zoneId, system_id: systemId, force: true });
  if (!r?.ok) throw new Error(r?.error || 'no answer');
  return r;
}
export const opinionFault = err => 'AI opinion: ' + String(err.message || err).replace(/^\d+ /, '').slice(0, 160);

// status, trend and headline on one line
export function opinionLine(op) {
  const [sc, sw] = STATUS[op.status] || ['', op.status], [tc, tw] = TREND_AI[op.trend] || ['', op.trend];
  const line = el('div', 'pd-ai-line');
  line.append(el('span', 'pill ' + sc, sw), el('span', 'pill ' + tc, tw), el('b', null, op.headline));
  return line;
}
// the points with what each rests on, what to do next, what was missing
export function opinionParts(op) {
  const out = [];
  if ((op.points || []).length) {
    const ul = el('ul', 'pd-ai-points');
    op.points.forEach(p => { const li = el('li'); li.append(el('span', null, p.text || String(p))); if (p.basis) li.append(el('div', 'hint', p.basis)); ul.append(li); });
    out.push(ul);
  }
  if ((op.next_checks || []).length) {
    out.push(el('div', 'pd-hlabel', 'Next'));
    const ol = el('ol', 'pd-ai-next');
    op.next_checks.forEach(t => ol.append(el('li', null, t)));
    out.push(ol);
  }
  if ((op.missing || []).length) {
    const d = el('details', 'pd-ai-missing');
    const ul = el('ul');
    op.missing.forEach(t => ul.append(el('li', null, t)));
    d.append(el('summary', null, `What was missing (${op.missing.length})`), ul);
    out.push(d);
  }
  return out;
}
