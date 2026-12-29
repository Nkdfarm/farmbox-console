// FarmNet's alarms (Irrigation), the command log card (the Sensors tab went on 29 Dec 2026: explorer.js)
import { el, icon, pref, emptyState } from '../ui.js';
import { ask, bad, card, fnTime, nice, page, range, secs, soft, spanPicker, table } from './shell.js';

// ═══ Alarms ═════════════════════════════════════════════════════════════════
const ALARM_SPANS = [[0, 'Today'], [6, '7 days'], [29, '30 days']];
// FarmNet › Irrigation's alarms: a small button in the tool bar beside FarmNet's age (owner, 29 Dec 2026: "put on FarmNet alarm box to save space"; a line
// above the water path until then, a tab before): the number FarmNet raises now; pressed, the list opens above the water path, each of them and the
// ones raised before. Open or folded is kept on this computer. go: the page drawn again (quiet).
// → { chip, panel: Promise<element | null> }. The chip is there at once, to be lifted with the page's head (app.js collectActions). Never throws.
const ALARMS_OPEN = 'fbc_fn_alarms_open';
export function alarmsChip(farm, go, openNow = false) {
  if (openNow) pref.set(ALARMS_OPEN, '1');
  const open = pref.get(ALARMS_OPEN) === '1', turn = () => { pref.set(ALARMS_OPEN, open ? '0' : '1'); go(); };
  const chip = el('button', 'fn-alarms-chip tb-lift'); chip.type = 'button'; chip.onclick = turn;
  chip.setAttribute('aria-expanded', String(open));
  const paint = (cls, n, word, title) => { chip.className = `fn-alarms-chip tb-lift${cls}`; chip.replaceChildren(icon('alert'), ...(n ? [el('b', null, String(n))] : []), el('span', 'fn-alarms-word', word)); chip.title = title; chip.setAttribute('aria-label', title); };
  paint('', 0, 'Alarms', 'FarmNet alarms');
  const panel = (async () => {
    const now = await soft(ask(farm, 'alarms_now')), list = now.v || [], act = open ? 'Press to fold them' : 'Press for the list and the past ones';
    if (now.e) paint(' is-bad', 0, 'Alarms not read', `FarmNet alarms not read. ${act}`);
    else if (list.length) paint(' is-on', list.length, list.length === 1 ? 'alarm' : 'alarms', `${list.length} FarmNet alarm${list.length === 1 ? '' : 's'}: ${list.map(x => x.DES || x.TP || 'Alarm').join(', ')}. ${act}`);
    else paint('', 0, 'No alarm', `No alarm on FarmNet. ${open ? act : 'Press for the past ones'}`);
    if (!open) return null;
    const box = el('section', 'fn-alarms' + (now.e ? ' is-bad' : list.length ? ' is-on' : '')), head = el('div', 'fn-alarms-head'), hide = el('button', 'btn btn-sm btn-ghost', 'Hide');
    box.setAttribute('aria-label', 'FarmNet alarms'); hide.type = 'button'; hide.onclick = turn;
    head.append(el('b', null, now.e ? 'Alarms not read' : list.length ? `${list.length} active alarm${list.length === 1 ? '' : 's'}` : 'No alarm on FarmNet'), el('span', 'spacer'), hide);
    const inner = el('div', 'fn-alarms-body');
    if (now.e) inner.append(bad(now.e));
    else if (list.length) {
      const row = el('div', 'cx-alarms');
      list.forEach(x => {
        const p = el('span', 'cx-alarm');
        p.append(icon('alert'), el('b', null, x.TP || 'Alarm'), el('span', null, ' ' + (x.DES || '')), el('span', 'hint', ` since ${x.STM || '—'}`));
        row.append(p);
      });
      inner.append(row);
    }
    inner.append(await pastAlarms(farm, go));
    box.append(head, inner);
    return box;
  })().catch(e => { console.warn('FarmNet alarms', e); return null; });
  return { chip, panel };
}
// the alarms FarmNet raised before, over the span chosen
async function pastAlarms(farm, go) {
  const { at, seg } = spanPicker('fbc_fn_alarm_span', ALARM_SPANS, go);
  const past = await soft(ask(farm, 'alarms_past', range(at)));
  const list = (past.v || []).slice().sort((a, b) => String(b.STM).localeCompare(String(a.STM)));
  const kinds = {};
  list.forEach(a => { const d = a.DES || a.TP || '—'; kinds[d] = (kinds[d] || 0) + 1; });
  const pc = card(`Before · ${list.length}`, seg);
  if (past.e) pc.append(bad(past.e));
  else {
    const top = Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 6);
    if (top.length) { const row = el('div', 'fc-devs fn-kinds'); top.forEach(([d, n]) => row.append(el('span', 'pill warn', `${d} × ${n}`))); pc.append(row); }
    const dur = a => { const s = fnTime(a.STM), e = fnTime(a.ETM); return s !== null && e !== null && e >= s ? secs(Math.round((e - s) / 1000)) : '—'; };
    pc.append(table(['Kind', 'What', 'Started', 'Ended', 'Lasted'], list.slice(0, 300).map(a => [a.TP, a.DES, a.STM, a.ETM, dur(a)])));
    if (list.length > 300) pc.append(el('div', 'hint', `The newest 300 of ${list.length}.`));
  }
  return pc;
}

// the Commands tab went on 18 Dec 2026 (A8): Dashboard › History filtered on FarmNet lists them
export function logCard(ctx, log, title, ...right) {
  const k = card(title, ...right);
  if (log.e) { k.append(bad(log.e)); return k; }
  const rows = log.v || [];
  if (!rows.length) { k.append(emptyState('No command sent to FarmNet from Naked Heart yet.')); return k; }
  const label = a => ctx.actions[a]?.label || a;
  const args = x => {
    const a = x.args || {};
    // the log holds three shapes (heart-test 17 Dec 2026): a done climate change {dev, param, from, to}, a done recipe/program
    // edit {what, from, to}, and the change as asked when refused {param, value} (no dev, from or to): none prints "undefined"
    if (Array.isArray(a.changes)) return a.changes.map(c => {
      if (c?.what != null) return `${c.what} ${c.from ?? '—'}→${c.to ?? '—'}`;
      if (c?.param != null) return `${c.dev ? c.dev + ' ' : ''}${c.param} ${c.from != null ? c.from + '→' : '→'}${c.to ?? c.value ?? '—'}`;
      return JSON.stringify(c);
    }).join('; ');
    return Object.entries(a).filter(([k]) => k !== 'id').map(([k, v]) => `${k} ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(', ');
  };
  k.append(table(['When', 'Who', 'What', 'Details', 'Answer'], rows.map(x => {
    const ok = el('span');
    ok.append(el('span', 'pill ' + (x.ok ? 'ok' : 'warn'), x.ok ? 'Done' : 'Not done'), el('span', 'hint', ' ' + (x.answer || '')));
    return [nice(x.at), x.by, label(x.action), args(x) || '—', ok];
  })));
  return k;
}
