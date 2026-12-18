// ═════════════════════════════════════════════════════════════════════
// Undo for 10 seconds after a change (D5, heart-test 17 Dec 2026, approved by the owner 18 Dec 2026).
//
// A change a person makes on a page through the command registry is a line of the operation log (0286). When the
// server marks that line as one that can be put back (revert_class A, may_revert), a toast offers Undo for 10 s; Undo is
// the Timeline's own Revert of that one line (op-actions.js revertOne → revert_operation), no new path and no new
// database function. Nothing else gets it:
//   - only actor human, source console (a page's button): not the assistant's cards (source assistant), not an AI build
//     (actor ai, source ai-build), not a put-back or a compensation made from the Timeline (source timeline);
//   - no group (a build, a sun cycle: those go back as a whole from the Timeline);
//   - only a database command (kind rpc): never a FarmNet command — what was sent to the controller is not called back;
//   - only the person's own line (operations with p_person = them, by_user checked), on the FarmBox open now, when the
//     server says may_revert; the FarmBox is checked again when Undo is pressed.
// A refused or failed put-back is said in a toast, in the server's words.
// installUndo(context) from app.js: { farm() → the FarmBox open, user() → the person's id, refresh() → draw the page again }.
// ═════════════════════════════════════════════════════════════════════
import { rpc, getSession } from './api.js';
import { toast } from './ui.js';
import { getCommand } from './registry.js';
import { onOperation, notifyOperations, revertOne, titleOf, say } from './op-actions.js';

export const UNDO_MS = 10000;     // how long Undo is offered
const FIND_MS = 4000;             // the line not found by then: no toast (it would come too late to mean "just now")
const SKEW_MS = 120000;           // the server's clock against this computer's
let app = null;
let seq = 0;
const offered = new Set();        // a line is offered once
// the shared toast() replaces the one on screen: the Undo toast waits until a page's own message has been shown for TOAST_MIN_MS
const TOAST_MIN_MS = 2000;
const shownAt = new WeakMap();    // toast element -> when it appeared (seen by the observer of installUndo)
async function afterCurrentToast() {
  for (let i = 0; i < 5; i++) {
    const cur = document.querySelector('.toast');
    if (!cur || cur.classList.contains('toast-action')) return;
    const age = Date.now() - (shownAt.get(cur) ?? 0);
    if (age >= TOAST_MIN_MS) return;
    await new Promise(res => setTimeout(res, TOAST_MIN_MS - age + 20));
  }
}

// a registry record (registry.js runCommand) that may get an Undo
export function undoable(r) {
  return !!r && r.status === 'done' && r.actor === 'human' && r.source === 'console' && !r.group && r.revert === 'A'
    && getCommand(r.name)?.kind === 'rpc' && !!r.farm_id;
}

// the line the server wrote for that record: the newest of the person's own lines (operations answers newest first),
// and only if it is that very command, just now, on that FarmBox, still standing, and the server lets it be put back
export function pickOp(ops, r, me) {
  const o = (ops || []).find(x => x.command === r.name && x.by_user === me);
  if (!o || offered.has(o.id)) return null;
  const at = Date.parse(o.at), t = Date.parse(r.at);
  const ok = o.status === 'done' && o.actor === 'human' && o.source === 'console' && !o.group_id && !o.revert_of
    && o.revert_class === 'A' && o.may_revert === true && !o.read_only && o.farm_id === r.farm_id
    && Number.isFinite(at) && Number.isFinite(t) && at >= t - SKEW_MS;
  return ok ? o : null;
}

const meNow = () => { try { return app?.user?.() || getSession()?.user?.id || null; } catch { return null; } };
const farmNow = () => { try { return app?.farm?.()?.id || null; } catch { return null; } };
const locked = () => typeof document !== 'undefined' && (document.body?.classList.contains('ai-locked') || document.body?.classList.contains('ai-building'));

async function heard(r) {
  if (!app || !undoable(r) || locked()) return;
  const me = meNow();
  if (!me || farmNow() !== r.farm_id) return;
  const mine = ++seq, t0 = Date.now();
  let o = null;
  try {
    const d = await rpc('operations', { p_farm: r.farm_id, p_person: me, p_limit: 5 }, { quiet: true });
    o = pickOp(d?.ops, r, me);
  } catch { return; }   // no Undo: the change itself is made, the Timeline still has it
  if (!o || mine !== seq || Date.now() - t0 > FIND_MS || farmNow() !== r.farm_id || meNow() !== me || locked()) return;
  await afterCurrentToast();
  if (mine !== seq || farmNow() !== r.farm_id || meNow() !== me || locked()) return;
  offered.add(o.id);
  toast(`Saved: ${titleOf(o)}`, 'ok', { label: 'Undo', ms: UNDO_MS, onClick: () => undo(o, me) });
}

async function undo(o, me) {
  const f = app?.farm?.();
  if (!f || f.id !== o.farm_id) { toast('Not put back: another unit is open now. Dashboard › History can put it back.', 'bad'); return; }
  if (meNow() !== me) { toast('Not put back: somebody else is signed in now.', 'bad'); return; }
  try {
    await revertOne(o, f);          // the Timeline's Revert: revert_operation on this one line
    toast('Put back: ' + titleOf(o), 'ok');
    notifyOperations();
    try { app?.refresh?.(); } catch (e) { console.warn('undo: redraw', e); }
  } catch (e) {
    const m = say(e);
    toast(/^not put back/i.test(m) ? m : 'Not put back: ' + m, 'bad');
    notifyOperations();
  }
}

export function installUndo(context) {
  const first = !app;
  app = context || null;
  if (!first) return;
  try {
    new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => {
      if (n.nodeType === 1 && n.classList.contains('toast')) shownAt.set(n, Date.now());
    }))).observe(document.body, { childList: true });
  } catch { /* no observer: the Undo toast comes at once, as before */ }
  onOperation(r => { heard(r).catch(e => console.warn('undo', e)); });
  // signed out: an Undo left on screen would be pressed for nobody
  addEventListener('fbc:session-ended', () => { document.querySelector('.toast.toast-action')?.remove(); });
}
