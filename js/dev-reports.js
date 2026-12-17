// ═══════════════════════════════════════════════════════════════════════════
// Dev reports — the reports sent from Naked Heart, read and decided here (migration 0298, owner 2 Dec 2026: "put this
// database in Naked Heart with a dev page available only to admin; Claude will check this database each Monday and
// propose fixes and new features … under All FarmBoxes and Roadmap with a dev logo").
//
// Every report of the farms the person manages the people of (the franchisor: all; a franchisee admin: their
// organisation's; a farm admin or farm manager: their own) — a failed AI build that opened one by itself, or a problem or
// an idea sent with "Report" (report-ui.js, 0297). Filters by status and kind; a row opens the whole report: the
// person's note, the AI's draft, the failure, the picture of the screen (a signed link, one hour), the last operations,
// the plan the Monday review wrote, and the decision — Approve (the plan may be built), Reject, Fixed, Reopen — with a
// reply. "Copy as prompt" gives the report as one text for Claude Code.
// The database decides who reads and who decides (app.may_manage_people); app.js only hides the link from the others.
// Nothing here builds anything: an approved plan waits for a session to build it.
// ═══════════════════════════════════════════════════════════════════════════
import { rpc, api, URL_BASE } from './api.js';
import { el, loading, table, pageHead, drawer, toast, busy, farmDay, farmTime, farmDayOf, farmToday } from './ui.js';

const STATUS = { sent: ['To review', 'warn'], planned: ['Plan ready', 'info'], approved: ['Approved', 'ok'], fixed: ['Fixed', 'ok'], rejected: ['Rejected', ''] };
const FILTERS = [['open', 'To decide'], ['sent', 'To review'], ['planned', 'Plan ready'], ['approved', 'Approved'], ['fixed', 'Fixed'], ['rejected', 'Rejected'], ['all', 'All']];
const KINDS = [['', 'Both'], ['bug', 'Problems'], ['idea', 'Ideas']];

let data = null, mount = null, filter = 'open', kind = '';

export async function renderDevReports(container) {
  mount = container;
  await load();
}

async function load() {
  const here = mount;
  mount.textContent = '';
  mount.append(loading('Reading the reports…'));
  try {
    const d = await rpc('dev_reports', { p_status: null, p_kind: null, p_limit: 500 }, { quiet: true });
    if (!here.isConnected || mount !== here) return;
    data = d || { reports: [], counts: {} };
    paint();
  } catch (e) {
    if (mount !== here) return;
    mount.textContent = '';
    mount.append(el('div', 'note bad', e.message));
  }
}

const when = t => {
  if (!t) return '';
  const thisYear = farmDayOf(t).slice(0, 4) === farmToday().slice(0, 4);
  return farmDay(t, thisYear ? {} : { year: 'numeric' }) + ' ' + farmTime(t);
};
const n = s => Number(data.counts?.[s] || 0);
const shown = () => data.reports.filter(r =>
  (filter === 'all' || (filter === 'open' ? r.status === 'sent' || r.status === 'planned' : r.status === filter)) && (!kind || r.kind === kind));

function paint() {
  mount.textContent = '';
  const all = data.reports.length;
  mount.append(pageHead(null,
    all ? `${n('sent')} to review · ${n('planned')} with a plan ready · ${n('approved')} approved · ${n('fixed')} fixed. Every Monday morning Claude reads the new reports and writes a plan for each; nothing is built before you approve it.`
        : 'Reports sent from Naked Heart land here: a failed AI build opens one by itself, and the Report button beside “Follow the page” sends a problem or an idea. Every Monday morning Claude reads the new ones and writes a plan for each; nothing is built before you approve it.'));

  const chips = el('div', 'chips dev-chips');
  FILTERS.forEach(([v, label]) => {
    const k = v === 'open' ? n('sent') + n('planned') : v === 'all' ? all : n(v);
    const c = el('button', 'chip' + (filter === v ? ' on' : ''), `${label} ${k}`);
    c.type = 'button'; c.onclick = () => { filter = v; paint(); };
    chips.append(c);
  });
  chips.append(el('span', 'fbk-sep'));
  KINDS.forEach(([v, label]) => {
    const c = el('button', 'chip' + (kind === v ? ' on' : ''), label);
    c.type = 'button'; c.onclick = () => { kind = v; paint(); };
    chips.append(c);
  });
  mount.append(chips);

  mount.append(table([
    { key: 'created_at', label: 'When', fmt: v => when(v) },
    { key: 'farm_code', label: 'FarmBox', fmt: (v, r) => v || r.farm || '—' },
    { key: 'author', label: 'Who', fmt: v => v || '—' },
    { key: 'title', label: 'Report', fmt: (v, r) => {
        const b = el('div', 'dev-what');
        b.append(el('div', null, v));
        const line = el('div', 'fbk-tags');
        line.append(el('span', 'pill ' + (r.kind === 'bug' ? 'bad' : 'info'), r.kind === 'bug' ? 'Problem' : 'Idea'));
        if (r.origin === 'auto') line.append(el('span', 'pill', 'failed build'));
        if (r.repeats > 1) line.append(el('span', 'pill warn', `${r.repeats} times`));
        if (r.has_plan) line.append(el('span', 'hint', 'plan ready'));
        b.append(line);
        return b; } },
    { key: 'status', label: 'Status', fmt: v => el('span', 'pill ' + (STATUS[v]?.[1] || ''), STATUS[v]?.[0] || v) },
  ], shown(), {
    onRow: open,
    rowClass: r => r.status === 'rejected' || r.status === 'fixed' ? 'off' : '',
    empty: all ? 'Nothing in this list.' : 'No report yet.',
  }));
}

// a signed link (one hour) to the picture in the private bucket reports
async function signed(path) {
  const res = await api('/storage/v1/object/sign/reports/' + path, { method: 'POST', body: JSON.stringify({ expiresIn: 3600 }), quiet: true });
  return res?.signedURL ? URL_BASE + '/storage/v1' + res.signedURL : null;
}

// one report as a text for Claude Code
function prompt(r) {
  const f = r.failure;
  const ops = (r.context?.ops || []).slice(0, 30).map(o => `- ${o.at || ''} ${o.actor || ''}/${o.source || ''} ${o.command || ''} ${o.status || ''} — ${o.summary || ''}${o.error ? ' ERROR ' + o.error : ''}`);
  return [
    `Naked Heart report (${r.kind === 'bug' ? 'problem' : 'idea'}, ${r.origin === 'auto' ? 'opened by a failed AI build' : 'sent by hand'}) — ${r.title}`,
    `Report id ${r.id} · ${r.farm || ''} · ${r.author || ''} · ${r.created_at} · console ${r.app_version || '?'} · page ${r.page || '?'}${r.repeats > 1 ? ` · happened ${r.repeats} times` : ''}`,
    r.request ? `What they had asked the AI: ${r.request}` : '',
    r.note ? `Their note: ${r.note}` : '',
    f ? `Failure: ${f.at || ''} step ${f.step ?? '?'} ${f.command || ''}${f.status ? ' HTTP ' + f.status : ''}${f.uncertain ? ' (no answer in time)' : ''}: ${f.error || ''}` : '',
    r.summary ? `Summary: ${r.summary}` : '',
    r.root_cause ? `Root cause (the AI's guess): ${r.root_cause}` : '',
    r.proposal ? `Proposal: ${r.proposal}` : '',
    r.plan ? `Plan (Monday review):\n${r.plan}` : '',
    r.reply ? `Decision: ${r.status} — ${r.reply}` : '',
    ops.length ? 'Last operations of the Timeline (newest first):\n' + ops.join('\n') : '',
  ].filter(Boolean).join('\n\n');
}

async function open(row) {
  const d = drawer(row.title, [row.farm, row.author, when(row.created_at)].filter(Boolean).join(' · '));
  d.box.classList.add('fbk-drawer', 'dev-drawer');
  d.body.append(loading('Reading the report…'));
  let r;
  try { r = await rpc('dev_report', { p_id: row.id }, { quiet: true }); }
  catch (e) { d.body.replaceChildren(el('div', 'note bad', e.message)); return; }
  d.body.textContent = '';
  const sec = (title, ...kids) => { const s = el('section', 'fbk-sec'); s.append(el('div', 'sec-title', title), ...kids.filter(Boolean)); d.body.append(s); return s; };
  const text = t => el('p', 'fbk-text', t);

  const facts = el('div', 'fbk-facts');
  const fact = (k, v) => { if (v == null || v === '') return; const x = el('div'); x.append(el('span', 'hint', k), el('b', null, String(v))); facts.append(x); };
  fact('Status', STATUS[r.status]?.[0] || r.status);
  fact('Kind', r.kind === 'bug' ? 'Problem' : 'Idea');
  fact('Opened', r.origin === 'auto' ? 'by a failed AI build' : 'by hand');
  fact('Happened', r.repeats > 1 ? `${r.repeats} times, last ${when(r.last_at)}` : null);
  fact('Page', r.page);
  fact('Version', r.app_version ? 'Naked Heart ' + r.app_version : null);
  fact('Draft', r.ai_status === 'drafted' ? `written by the AI${r.ai_model ? ' (' + r.ai_model + ')' : ''}` : r.ai_status === 'failed' ? 'the AI could not write it' : 'the person’s own words');
  d.body.append(facts);

  if (r.failure?.error) sec('What failed', el('div', 'rep-fail' + (r.failure.uncertain ? ' unsure' : ''),
    `${r.failure.at === 'validate' ? 'While applying' : r.failure.at === 'crash' ? 'Unexpectedly' : 'While staging'}${r.failure.step ? ', step ' + r.failure.step : ''}${r.failure.command ? ' (' + r.failure.command + ')' : ''}${r.failure.status ? ', HTTP ' + r.failure.status : ''}: ${r.failure.error}`));
  if (r.note) sec('Their note', text(r.note));
  if (r.request) sec('What they had asked the AI', text(r.request));
  if (r.summary) sec('Summary', text(r.summary));
  if (r.root_cause) sec('Likely cause (the AI’s guess)', text(r.root_cause));
  if (r.proposal) sec('Proposal', text(r.proposal));
  sec('Plan (Monday review)', r.plan ? el('pre', 'dev-plan', r.plan) : el('p', 'hint', 'No plan yet: the Monday morning review writes one.'));

  if (r.screenshot) {
    const slot = el('div', 'dev-shot');
    slot.append(el('span', 'hint', 'Loading the picture…'));
    sec('The screen', slot);
    signed(r.screenshot).then(url => {
      if (!url) throw new Error('no address');
      const a = el('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.title = 'Open it full size';
      const im = el('img'); im.src = url; im.alt = 'The screen when the report was opened'; im.loading = 'lazy';
      a.append(im); slot.replaceChildren(a);
    }).catch(e => slot.replaceChildren(el('span', 'hint', `The picture could not be opened (${e.message}).`)));
  }
  const ops = r.context?.ops || [];
  if (ops.length) {
    const det = el('details', 'rep-ops');
    det.append(el('summary', null, `The last ${ops.length} operation${ops.length === 1 ? '' : 's'} of the Timeline`));
    const ul = el('ul');
    ops.forEach(o => ul.append(el('li', o.status === 'failed' ? 'bad' : '',
      `${when(o.at)} · ${o.actor || ''} · ${o.summary || o.command || ''}${o.status && o.status !== 'done' ? ' · ' + o.status : ''}${o.error ? ' — ' + o.error : ''}`)));
    det.append(ul);
    sec('Before it', det);
  }
  if (r.decided_at) sec('Decision', text(`${STATUS[r.status]?.[0] || r.status} by ${r.decided_by || 'someone'}, ${when(r.decided_at)}${r.reply ? ': ' + r.reply : ''}`));

  // the decision: a person's (decide_report refuses an AI connection)
  const reply = el('textarea', 'input dev-reply');
  reply.rows = 2; reply.placeholder = 'A reply (optional): what to do, or why not';
  reply.value = '';
  const copy = el('button', 'btn btn-sm btn-ghost', 'Copy as prompt'); copy.type = 'button';
  copy.title = 'The whole report as one text, to paste in Claude Code';
  copy.onclick = async () => { try { await navigator.clipboard.writeText(prompt(r)); toast('Report copied', 'ok'); } catch { toast('The clipboard refused', 'bad'); } };
  const decideBtns = [];   // (heart-test 17 Dec 2026) every decision button is off while one call runs
  const decide = (status, label, cls, title) => {
    const b = el('button', 'btn btn-sm ' + cls, label); b.type = 'button'; b.title = title;
    decideBtns.push(b);
    b.onclick = async () => {
      busy(b, true, 'Saving…');
      decideBtns.forEach(o => { if (o !== b) o.disabled = true; });
      try {
        // approving names the plan on screen: the database refuses it when the plan changed meanwhile (0298)
        await rpc('decide_report', { p_id: r.id, p_status: status, p_reply: reply.value.trim() || null, p_plan_at: status === 'approved' ? r.plan_at : null });
        toast(`${label}: ${r.title}`, 'ok');
        d.close();
        await load();
      } catch (e) { busy(b, false); decideBtns.forEach(o => { o.disabled = false; }); toast(e.message, 'bad'); }
    };
    return b;
  };
  const acts = [];
  if (r.may_decide) {
    if (r.status === 'sent' || r.status === 'planned') {
      acts.push(decide('rejected', 'Reject', 'btn-ghost', 'Not to be done: it leaves the list to decide'));
      // only a plan is approved: without one, Monday's review writes it first
      if (r.plan) acts.push(decide('approved', 'Approve the plan', 'btn-primary', 'This plan may be built: the next build session takes it'));
      else acts.push(el('span', 'hint', 'Approve comes with the plan (Monday morning)'));
    } else if (r.status === 'approved') {
      acts.push(decide('sent', 'Reopen', 'btn-ghost', 'Back to the list to decide'));
      acts.push(decide('fixed', 'Mark fixed', 'btn-primary', 'Built and released'));
    } else acts.push(decide('sent', 'Reopen', 'btn-ghost', 'Back to the list to decide'));
  }
  if (r.may_decide) d.footer.append(reply);
  const row2 = el('div', 'row');
  row2.append(copy, el('div', 'spacer'), ...acts);
  d.footer.append(row2);
}
