// ═══════════════════════════════════════════════════════════════════════════
// Reports — the screen (owner, 1 Dec 2026, migration 0297): a mode of the assistant band.
//
// Opened by itself when an AI build fails (ai-build-ui.js onBuildFailure, judged by report-rules.js: never for the
// connection, never for the person's own Stop or Discard), or by the person with "Report" in the band. The screen is
// pictured and the last 30 operations of the Timeline read first, then the band shows the report:
//   left   what happened (the failure), the draft — title, summary, likely root cause, proposal — that the person may
//          change, the picture and the operations that go with it;
//   right  Problem / Idea, the person's note (typed, or dictated with the band's own voice button), Write the report (the
//          AI's draft: the assistant function, POST { report }), Send, Discard.
// Until it is sent or discarded nothing else on the screen can be used (body.ai-reporting): pointer, keys and focus
// are kept in the band; the emergency controls (Stop the run, Pause, Resume, an emergency drawer) never are. A build
// waiting for review stays as it is behind it and is dealt with after.
// The same failure again within 10 minutes of a sent report is counted on it (report_again) with a short notice, and
// does not open the band again.
// ═══════════════════════════════════════════════════════════════════════════
import { rpc, fn, connection, getSession } from './api.js';
import { el, toast } from './ui.js';
import { onBuildFailure, emergencySelectors } from './ai-build-ui.js';
import { judge, signature, sameAsRecent, cleanFailure, failureLine, plainDraft, payload, compactPlan } from './report-rules.js';
import { screenshot, lastOperations, screenFacts, uploadShot } from './report-capture.js';

let host = null;     // from assistant.js: { farm(), show(left, right), restore(), open(), lastQuestion(), micInto(node), mic }
let rep = null;      // the report on screen
let styleEl = null;
const recent = [];   // [{ id, signature, at, who }] the reports sent from this tab (the same failure again is counted on them)
// who: the person and the FarmBox — another person signed in on this tab, or another FarmBox, never counts on them
const whoNow = () => (getSession()?.user?.id || '') + '|' + (host?.farm()?.id || '');

export const reporting = () => !!rep;

export function initReports(h) {
  host = h;
  onBuildFailure(({ failure, plan }) => { failed(failure, plan).catch(e => console.warn('report', e)); });
}

async function failed(failure, plan) {
  const j = judge(failure, connection().phase);
  if (!j.report) return;
  const f = cleanFailure(failure, j.uncertain);
  const sig = signature(f);
  const again = sameAsRecent(recent.filter(r => r.who === whoNow()), sig, Date.now());
  if (again) {
    again.at = Date.now();
    try {
      const r = await rpc('report_again', { p_id: again.id, p_page: (location.hash || '#/').split('?')[0] }, { quiet: true });
      toast(`The same failure again: counted on the report you sent (${r?.repeats || 2} times)`, '');
      return;
    } catch { /* it could not be counted: reported anew below */ }
  }
  // one report at a time: a failure while one is on screen goes with it ("also"), the person's to finish
  if (rep) { if (sig !== rep.signature && (rep.also || []).length < 5) { (rep.also ||= []).push(f); paint(); } return; }
  await openReport({ origin: 'auto', kind: 'bug', failure: f, signature: sig, plan });
}

// ── open ────────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function openReport({ origin = 'manual', kind = 'bug', failure = null, signature: sig = null, plan = null } = {}) {
  if (rep || !host) return;
  const farm = host.farm();
  if (!farm) { toast('Choose a FarmBox first', 'bad'); return; }
  rep = { origin, kind, failure, signature: sig, plan, farm, note: '', draft: null, aiStatus: 'none', aiModel: null, aiError: '',
          shot: null, shotUrl: null, ops: [], facts: screenFacts(), request: host.lastQuestion?.() || '', busy: 'capture', big: false };
  const mine = rep;
  // the screen is pictured as it is, before the lock dims it and the band changes (a second or two)
  // locked at once, but undimmed while the screen is pictured (a full page takes several seconds): what is drawn is the
  // screen as it was; a build waiting for review is shown undimmed too (body.rep-capturing)
  document.body.classList.add('rep-capturing');
  lock(true);
  toast('Taking a picture of the screen for the report…', '');
  let shot, ops;
  try { [shot, ops] = await Promise.all([screenshot(), lastOperations(farm.id)]); }
  finally { document.body.classList.remove('rep-capturing'); }
  if (rep !== mine) return;
  rep.shot = shot; rep.ops = ops; rep.busy = '';
  if (shot) rep.shotUrl = URL.createObjectURL(shot);
  host.open();
  mount();
}

// ── the lock: keys and focus kept in the band (pointer events by styles.css, body.ai-reporting) ─────────────────────
const allowed = n => !!n?.closest?.('#aiBand, ' + emergencySelectors().join(', '));
function onKey(e) {
  if (!rep || allowed(e.target)) return;
  if (['Enter', ' ', 'Spacebar', 'Delete', 'Backspace'].includes(e.key) || e.key.length === 1) { e.preventDefault(); e.stopPropagation(); }
}
function onFocus(e) { if (rep && !allowed(e.target) && e.target !== document.body) { try { e.target.blur(); } catch { /* none */ } } }
function lock(on) {
  document.body.classList.toggle('ai-reporting', on);
  const f = on ? 'addEventListener' : 'removeEventListener';
  document[f]('keydown', onKey, true);
  document[f]('focusin', onFocus, true);
  document.querySelectorAll('.rail, #page').forEach(n => { if (on) n.setAttribute('aria-disabled', 'true'); else if (!document.body.classList.contains('ai-locked')) n.removeAttribute('aria-disabled'); });
  if (on && !styleEl) {
    styleEl = el('style');
    styleEl.textContent = `body.ai-reporting :is(${emergencySelectors().join(', ')}), body.ai-reporting #shell :is(${emergencySelectors().join(', ')}) { pointer-events: auto; filter: none; }`;
    document.head.append(styleEl);
  }
  if (!on && styleEl) { styleEl.remove(); styleEl = null; }
}

// ── the band ────────────────────────────────────────────────────────────────────────────────────────────────────────
let left, right;
function mount() {
  left = el('div', 'ai-out rep-out'); right = el('div', 'ai-in rep-in');
  left.setAttribute('aria-label', 'The report');
  host.show(left, right);
  paint();
  setTimeout(() => right.querySelector('textarea')?.focus(), 40);
}

const KINDS = [['bug', 'Problem', 'Something failed or does not work as it should'], ['idea', 'Idea', 'An improvement or a new feature']];

function paint() {
  if (!rep || !left) return;
  paintLeft(); paintRight();
}

function paintLeft() {
  left.textContent = '';
  const head = el('div', 'ai-head rep-head');
  head.append(el('b', 'ai-title', rep.kind === 'idea' ? 'Report an idea' : 'Report a problem'),
    el('span', 'rep-origin', rep.origin === 'auto' ? 'opened by a failed AI build' : 'it goes to the weekly review'));
  left.append(head);
  const body = el('div', 'ai-list rep-body');
  if (rep.failure) {
    body.append(el('div', 'rep-fail' + (rep.failure.uncertain ? ' unsure' : ''), failureLine(rep.failure)));
  }
  (rep.also || []).forEach(f => body.append(el('div', 'rep-fail', 'Meanwhile: ' + failureLine(f))));
  if (rep.draft) body.append(draftForm());
  else if (rep.busy === 'draft') body.append(el('div', 'ai-hello', 'The AI is writing the report: a title, a summary, the likely cause and a proposal…'));
  else {
    body.append(el('div', 'ai-hello', rep.failure
      ? 'Say what you expected and what you saw — type it or use the voice button. The AI writes it up with the failure, the screen and the last operations; you check it before it is sent. Nothing else can be used until you send it or discard it.'
      : 'Describe the problem or the idea — type it or use the voice button. The AI writes it up with a picture of the screen and the last operations; you check it before it is sent.'));
    if (rep.aiError) body.append(el('div', 'ai-msg error', rep.aiError));
  }
  body.append(attachments());
  left.append(body);
}

function field(label, key, rows) {
  const lab = el('label', 'rep-field');
  lab.append(el('span', null, label));
  const inp = rows ? el('textarea', 'input') : el('input', 'input');
  if (rows) inp.rows = rows;
  inp.value = rep.draft[key] || '';
  inp.oninput = () => { rep.draft[key] = inp.value; };
  lab.append(inp);
  return lab;
}
function draftForm() {
  const f = el('div', 'rep-draft');
  f.append(field('Title', 'title'), field('Summary', 'summary', 3),
    field(rep.kind === 'idea' ? 'Why it is needed (the AI’s reading)' : 'Likely cause (the AI’s guess)', 'root_cause', 3),
    field('Proposal', 'proposal', 3));
  if (rep.aiStatus === 'drafted') f.append(el('div', 'hint', 'Written by the AI from your note: change anything before you send it.'));
  return f;
}

function attachments() {
  const box = el('div', 'rep-att');
  if (rep.busy === 'capture') { box.append(el('span', 'hint', 'Taking a picture of the screen…')); return box; }
  if (rep.shotUrl) {
    const img = el('img', 'rep-shot' + (rep.big ? ' big' : ''));
    img.src = rep.shotUrl; img.alt = 'The screen when the report was opened';
    img.title = rep.big ? 'Click to make it small again' : 'Click to see it larger';
    img.tabIndex = 0;
    img.onclick = () => { rep.big = !rep.big; paintLeft(); };
    const drop = el('button', 'btn btn-sm btn-ghost', 'Leave the picture out'); drop.type = 'button';
    drop.title = 'Send the report without the picture of the screen';
    drop.onclick = () => { URL.revokeObjectURL(rep.shotUrl); rep.shot = null; rep.shotUrl = null; paintLeft(); };
    box.append(img, drop);
  } else box.append(el('span', 'hint', 'No picture of the screen goes with it.'));
  const ops = el('details', 'rep-ops');
  ops.append(el('summary', null, `The last ${rep.ops.length} operation${rep.ops.length === 1 ? '' : 's'} of the Timeline go with it`));
  const ul = el('ul');
  rep.ops.forEach(o => ul.append(el('li', o.status === 'failed' ? 'bad' : '',
    `${(o.at || '').slice(5, 16).replace('T', ' ')} · ${o.actor || ''} · ${o.summary || o.command || ''}${o.status && o.status !== 'done' ? ' · ' + o.status : ''}`)));
  ops.append(ul);
  box.append(ops);
  return box;
}

function paintRight() {
  right.textContent = '';
  const kinds = el('div', 'ai-shapes');
  kinds.setAttribute('role', 'group'); kinds.setAttribute('aria-label', 'What the report is');
  KINDS.forEach(([k, label, title]) => {
    const b = el('button', 'ai-shape' + (rep.kind === k ? ' on' : ''), label); b.type = 'button'; b.title = title;
    b.setAttribute('aria-pressed', String(rep.kind === k));
    b.onclick = () => { rep.kind = k; paint(); };
    kinds.append(b);
  });
  const note = el('textarea', 'input ai-input rep-note');
  note.rows = 3; note.value = rep.note;
  note.placeholder = rep.kind === 'idea' ? 'What would make it better?' : 'What did you expect, what happened?';
  note.setAttribute('aria-label', 'Your note');
  note.oninput = () => { rep.note = note.value; };
  const row = el('div', 'row ai-send');
  host.micInto(row);
  row.append(el('div', 'spacer'));
  const discard = el('button', 'btn btn-sm btn-ghost', 'Discard'); discard.type = 'button';
  discard.title = 'Throw this report away: nothing is sent';
  let sure = false;
  discard.onclick = () => {
    if (!sure) { sure = true; discard.textContent = 'Discard it?'; setTimeout(() => { sure = false; if (discard.isConnected) discard.textContent = 'Discard'; }, 3000); return; }
    closeReport();
  };
  const write = el('button', 'btn btn-sm', rep.draft ? 'Rewrite' : 'Write it up'); write.type = 'button';
  write.title = 'The AI writes the report from your note, the failure, the screen and the last operations';
  write.onclick = () => draft();
  const send = el('button', 'btn btn-sm btn-primary', 'Send'); send.type = 'button';
  send.title = 'Send the report with the picture and the last operations';
  send.onclick = () => submit();
  const busy = !!rep.busy;
  [write, send].forEach(b => { b.disabled = busy; });
  if (busy && rep.busy !== 'capture') row.append(el('span', 'hint', rep.busy === 'draft' ? 'Writing…' : 'Sending…'));
  row.append(discard, write, send);
  right.append(kinds, note, row);
}

// the band's voice button writes into the note while a report is open (assistant.js passes what was said here)
export function reportHeard(text) {
  if (!rep) return false;
  rep.note = (rep.note ? rep.note.trimEnd() + ' ' : '') + String(text || '').trim();
  const n = right?.querySelector('.rep-note');
  if (n) n.value = rep.note;
  return true;
}

// ── the AI's draft ──────────────────────────────────────────────────────────────────────────────────────────────────
async function draft() {
  if (!rep || rep.busy) return;
  const mine = rep;
  if (!rep.note.trim() && !rep.failure) { toast('Write or say something first', 'bad'); return; }
  rep.busy = 'draft'; rep.aiError = ''; paint();
  let r = null, err = '';
  try {
    r = await fn('assistant', {
      farm_id: rep.farm.id, messages: [{ role: 'user', content: 'Write a report.' }],
      report: { kind: rep.kind, note: rep.note, request: rep.request, page: rep.facts.route, version: rep.facts.version,
                failure: rep.failure, plan: compactPlan(rep.plan), ops: rep.ops },
    }, { quiet: true });
  } catch (e) { err = e?.message || String(e); }
  if (rep !== mine) return;
  rep.busy = '';
  if (r?.ok && r.draft) { rep.draft = { ...r.draft }; rep.aiStatus = 'drafted'; rep.aiModel = r.model || null; }
  else {
    rep.aiStatus = 'failed';
    rep.aiError = 'The AI could not write it (' + (r?.error || err || 'no answer') + '). Send your note as it is, or try again.';
  }
  paint();
}

// ── send ────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function submit() {
  if (!rep || rep.busy) return;
  const mine = rep;
  if (!rep.note.trim() && !rep.failure && !rep.draft?.summary?.trim()) { toast('Write or say something first', 'bad'); return; }
  rep.busy = 'send'; paint();
  let path = null, shotError = null;
  if (rep.shot) {
    try { path = await uploadShot(rep.farm.id, rep.shot); } catch (e) { shotError = e?.message || String(e); }
  }
  const d = rep.draft || plainDraft(rep);
  const p = payload({
    farmId: rep.farm.id, kind: rep.kind, origin: rep.origin, version: rep.facts.version, page: rep.facts.route, request: rep.request,
    note: rep.note, draft: d, failure: rep.failure, signature: rep.signature, screenshot: path, aiStatus: rep.aiStatus, aiModel: rep.aiModel,
    context: { plan: compactPlan(rep.plan), ops: rep.ops, screen: rep.facts, ...(rep.also?.length ? { also: rep.also } : {}), ...(shotError ? { shot_error: shotError } : {}) },
  });
  try {
    const r = await rpc('submit_report', { p }, { quiet: true });
    if (rep !== mine) return;
    if (rep.signature && r?.id) recent.push({ id: r.id, signature: rep.signature, at: Date.now(), who: whoNow() });
    closeReport();
    toast('Report sent — thank you. It is reviewed on Monday morning.' + (shotError ? ' (The picture could not be sent.)' : ''), 'ok');
  } catch (e) {
    if (rep !== mine) return;
    rep.busy = ''; paint();
    toast('The report was not sent: ' + (e?.message || e) + ' — try again, or discard it.', 'bad');
  }
}

// ── close: sent, discarded, or the person signed out / changed FarmBox ──────────────────────────────────────────────
export function closeReport() {
  if (!rep) return;
  if (rep.shotUrl) { try { URL.revokeObjectURL(rep.shotUrl); } catch { /* none */ } }
  rep = null; left = null; right = null;
  lock(false);
  host?.restore();
}
