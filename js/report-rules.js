// ═══════════════════════════════════════════════════════════════════════════
// Reports — the rules (owner, 1 Dec 2026, migration 0297). The pure part: no DOM, no network, so node runs it
// (scripts/check-report.mjs). The screen is report-ui.js, the capture report-capture.js.
//
// A failed AI build opens a report by itself, except when the failure is the connection's: the console offline, the
// platform not reached (fetch failed, a gateway 503 or 504), FarmNet not answering. Ending a build is not a failure:
// the daily cap, the 5 minutes without input, the person's Stop, Discard all, a sign-out — those never open one.
// A step of Validate that did not answer in time (it may have been applied) opens one marked "uncertain" while the
// console is online; offline it is the connection's.
// The same failure again (the same command and the same words, numbers and ids left out) within REPEAT_MS of the
// report its author sent is counted on that report (report_again), it does not block the screen a second time.
// ═══════════════════════════════════════════════════════════════════════════

export const REPEAT_MS = 10 * 60 * 1000;
export const OPS_N = 30;              // the last operations sent with a report
const ARGS_CUT = 400;                 // an operation's arguments, as JSON, at most this long in a report
const ERROR_CUT = 1000;

// the words of a failure that is the connection's (api.js OFFLINE_WRITE, farmnet/index.ts NoAnswer, the browsers' fetch)
const CONNECTION = [
  /Offline — the console is read only/,
  /FarmNet (did not answer in time|could not be reached)/i,
  /Failed to fetch|NetworkError|Load failed|network connection was lost|ERR_INTERNET_DISCONNECTED|ERR_NETWORK/i,
];
const GATEWAY = new Set([0, 503, 504]);

// f: { error, status (HTTP; 0 = fetch failed), timeout }; net: the console's connection phase (api.js connection().phase)
export function isConnection(f, net = 'online') {
  if (!f) return false;
  if (net && net !== 'online') return true;                     // the console knew it was offline or reconnecting
  if (typeof f.status === 'number' && GATEWAY.has(f.status)) return true;
  const text = String(f.error || '');
  return CONNECTION.some(re => re.test(text));
}

// → { report: false, why } | { report: true, uncertain }
export function judge(f, net = 'online') {
  if (!f) return { report: false, why: 'no failure' };
  if (isConnection(f, net)) return { report: false, why: 'connection' };
  return { report: true, uncertain: !!f.timeout };
}

// the failure's fingerprint: the command (or where it failed) and its words with numbers, ids and quotes' contents
// taken out, so "step 3 … proId 12" and "step 4 … proId 13" are the same failure
export function signature(f) {
  if (!f) return '';
  const words = String(f.error || '').toLowerCase()
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '*')
    .replace(/"[^"]*"|“[^”]*”/g, '"…"')
    .replace(/\d+(\.\d+)?/g, '#')
    .replace(/\s+/g, ' ').trim().slice(0, 160);
  return `${f.command || f.at || 'build'}|${words}`;
}

// recent: [{ id, signature, at }] the reports this person sent from this tab; → the one the same failure belongs to
export function sameAsRecent(recent, sig, now) {
  if (!sig) return null;
  return (recent || []).filter(r => r.signature === sig && now - r.at <= REPEAT_MS).sort((a, b) => b.at - a.at)[0] || null;
}

const cut = (s, n) => (s == null ? s : String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

// the operations as the report carries them: newest first, the fields that explain what happened, arguments cut short
export function compactOps(ops, n = OPS_N) {
  return (Array.isArray(ops) ? ops : []).slice(0, n).map(o => {
    let args;
    try { args = o.args == null ? undefined : cut(JSON.stringify(o.args), ARGS_CUT); } catch { args = undefined; }
    return {
      seq: o.seq ?? null, at: o.at ?? null, actor: o.actor ?? null, source: o.source ?? null, page: o.page ?? null,
      command: o.command ?? null, summary: cut(o.summary, 200) ?? null, status: o.status ?? null,
      error: cut(o.error, 300) ?? null, group: o.group_id ?? o.group ?? null, ...(args ? { args } : {}),
    };
  });
}

// the plan as the report carries it: its steps' commands, pages, lines and reasons (the arguments cut short)
export function compactPlan(plan) {
  if (!plan || !Array.isArray(plan.steps)) return null;
  return {
    id: plan.id ?? null,
    steps: plan.steps.slice(0, 40).map((s, i) => {
      let args;
      try { args = cut(JSON.stringify(s.args ?? {}), ARGS_CUT); } catch { args = undefined; }
      return { n: i + 1, command: s.command, page: s.page ?? null, summary: cut(s.summary, 200) ?? null, reason: cut(s.reason, 200) ?? null, unit: s.unit ?? null, args };
    }),
  };
}

// the failure as it is stored and shown
export function cleanFailure(f, uncertain = false) {
  if (!f) return null;
  return {
    at: f.at || 'build', step: f.step ?? null, command: f.command ?? null, summary: cut(f.summary, 300) ?? null,
    error: cut(f.error, ERROR_CUT) ?? '', status: typeof f.status === 'number' ? f.status : null, uncertain: !!uncertain,
  };
}

// one line that says what went wrong, for the panel and for a report the AI could not draft
export function failureLine(f) {
  if (!f) return '';
  const where = f.at === 'validate' ? 'while applying' : f.at === 'crash' ? 'unexpectedly' : 'while staging';
  const step = f.step ? ` at step ${f.step}` : '';
  const what = f.summary ? ` ("${f.summary}")` : '';
  return `The AI build stopped ${where}${step}${what}: ${f.error || 'no reason given'}` + (f.uncertain ? ' — no answer in time: it may have been applied (see the Timeline)' : '');
}

// a draft without the AI: the person's note and the failure, as they are
export function plainDraft({ kind, note, failure }) {
  const first = String(note || '').split('\n').map(l => l.trim()).find(Boolean) || '';
  const title = cut(first || (failure ? failureLine(failure) : kind === 'idea' ? 'An idea' : 'A problem'), 120);
  return { title, summary: [note && note.trim(), failure && failureLine(failure)].filter(Boolean).join('\n\n'), root_cause: '', proposal: '' };
}

// what is sent to the database (public.submit_report)
export function payload({ farmId, kind, origin, version, page, request, note, draft, failure, signature: sig, context, screenshot, aiStatus, aiModel }) {
  return {
    farm_id: farmId, kind: kind === 'idea' ? 'idea' : 'bug', origin: origin === 'auto' ? 'auto' : 'manual', app_version: version || null,
    page: page || null, request: request || null, note: (note || '').trim() || null,
    title: (draft?.title || '').trim() || null, summary: (draft?.summary || '').trim() || null,
    root_cause: (draft?.root_cause || '').trim() || null, proposal: (draft?.proposal || '').trim() || null,
    failure: failure || null, context: context || {}, screenshot: screenshot || null, signature: sig || null,
    ai_status: aiStatus || 'none', ai_model: aiModel || null,
  };
}
