// The entrance screen's PIN (owner, 13–14 Dec 2026; migrations 0301–0302, docs/decided-log.md "The entrance screen's
// kiosk account"). The screen is signed in with a login of its own that reads the farm and writes nothing. "Enter data"
// opens a pad; a person types their 4-digit PIN (0303) (made on Team › a person's Actions); the database answers a ticket, and
// from then on every call carries it (api.js setKioskTicket) and the database treats the screen as that person, with
// their own rights. Two minutes untouched (screen.js, fbc:kiosk-home) or Done: the ticket ends and the screen is back
// to view-only on the Overview. Each touch while acting keeps the ticket alive (kiosk_touch, at most every 30 s).
import { rpc, setKioskTicket } from './api.js';
import { el, toast } from './ui.js';

let acting = null;          // { name, worker_id, expires_at } while a person's PIN acts
let lastTouch = 0;

const say = e => String(e?.message || e).replace(/^\d+ /, '');
export const kioskActing = () => acting;

// ── the pad ────────────────────────────────────────────────────────────────
export function openPinPad() {
  if (acting) return;
  const scrim = el('div', 'kpin-scrim');
  const box = el('div', 'kpin');
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Type your PIN');
  const title = el('div', 'kpin-title', 'Type your PIN');
  const dots = el('div', 'kpin-dots');
  const msg = el('div', 'kpin-msg', 'Four digits. Ask your manager for one on the Team page.');
  const keys = el('div', 'kpin-keys');
  let pin = '', busy = false, locked = false;
  const paint = () => {
    dots.textContent = '';
    for (let i = 0; i < 4; i++) dots.append(el('span', 'kpin-dot' + (i < pin.length ? ' is-on' : '')));
  };
  const close = () => { scrim.remove(); removeEventListener('keydown', onKey, true); removeEventListener('fbc:kiosk-home', close); };
  const send = async () => {
    busy = true; msg.className = 'kpin-msg'; msg.textContent = 'Checking…';
    let r;
    try { r = await rpc('kiosk_unlock', { p_pin: pin }, { quiet: true }); }
    catch (e) { busy = false; pin = ''; paint(); msg.className = 'kpin-msg is-bad'; msg.textContent = say(e); return; }
    busy = false;
    if (r?.ok) { close(); begin(r); return; }
    pin = ''; paint();
    msg.className = 'kpin-msg is-bad';
    if (r?.reason === 'locked') { shut(); return; }
    msg.textContent = r?.reason === 'wrong' ? `Wrong PIN: ${r.tries_left} ${r.tries_left === 1 ? 'try' : 'tries'} left before PIN entry locks.`
      : r?.reason === 'ambiguous' ? 'This PIN is not yours alone: ask your manager for a new one.'
      : r?.reason === 'not_member' ? 'This PIN belongs to somebody who no longer works on this farm.'
      : 'Four digits, please.';
  };
  // locked (0303: 10 wrong PINs, until a manager opens it): the keys are of no use, the screen goes on showing the farm
  const shut = () => {
    locked = true;
    msg.className = 'kpin-msg is-bad';
    msg.textContent = 'PIN entry is locked after 10 wrong PINs. The screen still shows the farm; a manager opens PIN entry again on the Team page (Entrance screens › Open again).';
    keys.querySelectorAll('button').forEach(b => { b.disabled = true; });
  };
  const press = k => {
    if (busy || locked) return;
    if (k === 'back') pin = pin.slice(0, -1);
    else if (k === 'clear') pin = '';
    else if (pin.length < 4) pin += k;
    paint();
    if (pin.length === 4) send();
  };
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'].forEach(k => {
    const b = el('button', 'kpin-key' + (k.length > 1 ? ' is-fn' : ''), k === 'back' ? '⌫' : k === 'clear' ? 'Clear' : k);
    b.type = 'button';
    if (k === 'back') b.setAttribute('aria-label', 'Delete the last digit');
    b.onclick = () => press(k);
    keys.append(b);
  });
  const cancel = el('button', 'btn kpin-cancel', 'Cancel'); cancel.type = 'button'; cancel.onclick = close;
  const onKey = e => {
    if (/^\d$/.test(e.key)) { e.preventDefault(); press(e.key); }
    else if (e.key === 'Backspace') { e.preventDefault(); press('back'); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  };
  addEventListener('keydown', onKey, true);
  addEventListener('fbc:kiosk-home', close);
  scrim.onclick = e => { if (e.target === scrim) close(); };
  box.append(title, dots, msg, keys, cancel);
  scrim.append(box);
  document.body.append(scrim);
  paint();
  rpc('kiosk_state', {}, { quiet: true }).then(st => { if (st?.locked_until) shut(); }).catch(() => {});
}

// ── acting ─────────────────────────────────────────────────────────────────
function begin(r) {
  acting = { name: r.name, worker_id: r.worker_id, expires_at: r.expires_at };
  setKioskTicket(r.ticket);
  lastTouch = Date.now();
  document.documentElement.dataset.acting = '1';
  const bar = el('div', 'kpin-bar');
  bar.id = 'kpin-bar';
  bar.setAttribute('role', 'status');
  const who = el('span', 'kpin-bar-who');
  who.append(el('b', null, r.name), document.createTextNode(' is entering data · back to view-only after 2 minutes untouched'));
  const done = el('button', 'btn btn-sm btn-primary', 'Done'); done.type = 'button';
  done.onclick = () => end(true);
  bar.append(who, done);
  document.body.append(bar);
  toast(`Hello ${r.name}: enter your data. Tap Done when you finish.`, 'ok');
  dispatchEvent(new CustomEvent('fbc:kiosk-acting', { detail: { name: r.name } }));
}

// Done, or two minutes untouched: the ticket ends on the server, then here; the screen goes back to the Overview,
// drawn anew (a reload: nothing the person opened stays on screen).
let ending = false;
async function end(byHand) {
  if (!acting || ending) return;
  ending = true;
  try { await rpc('kiosk_lock', {}, { quiet: true }); } catch { /* it expires by itself within two minutes */ }
  acting = null;
  await setKioskTicket(null);
  delete document.documentElement.dataset.acting;
  document.getElementById('kpin-bar')?.remove();
  if (byHand) location.hash = '#/dashboard';
  location.reload();
}

addEventListener('fbc:kiosk-home', () => { if (acting) end(false); });
// each touch while acting: two more minutes on the server (the client's own two minutes are screen.js's)
// (every kind of activity screen.js counts, so the server's two minutes never end before the screen's; every 20 s at
// most, so the server's time left is never much shorter than the screen's)
const touch = () => {
  if (!acting || ending || Date.now() - lastTouch < 20000) return;
  lastTouch = Date.now();
  rpc('kiosk_touch', {}, { quiet: true }).then(r => { if (r && r.acting === false) end(false); }).catch(() => {});
};
['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(t => addEventListener(t, touch, { capture: true, passive: true }));
