// The storm code (0316; owner, 22 Dec 2026: "all setting requiring the storm protection need a pin code of 4 … each admin can set his
// code in the team page"): the pad that asks for it, and the Team page's card that sets it.
// The code is held in memory for the length of one save (the box a caller passes) and nowhere else: never in an argument, a log, the
// address or this device's storage. The farmnet function checks it (storm_code_check); 5 wrong in a row lock it for 15 minutes.
import { el, drawer, toast, busy, confirmDrawer } from './ui.js';
import { rpc } from './api.js';

// → the four digits, or null when the person closed it. said: a line above the dots
export function askCode({ title = 'Your storm code', said = '', bad = false } = {}) {
  return new Promise(resolve => {
    let code = '', done = false;
    const end = v => { if (done) return; done = true; document.removeEventListener('keydown', key, true); resolve(v); };
    const d = drawer(title, undefined, { onClose: () => end(null) });
    d.box.classList.add('sk-drawer');
    const dots = el('div', 'sk-dots'); dots.setAttribute('role', 'status');
    const paint = () => { dots.replaceChildren(...[0, 1, 2, 3].map(i => el('i', i < code.length ? 'is-on' : ''))); dots.setAttribute('aria-label', `${code.length} of 4 digits`); };
    const press = k => {
      if (done) return;
      code = k === '⌫' ? code.slice(0, -1) : (code + k).slice(0, 4);
      paint();
      if (code.length === 4) { const c = code; code = ''; setTimeout(() => { end(c); d.close(); }, 120); }
    };
    const key = e => {
      if (/^\d$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); press(e.key); }
      else if (e.key === 'Backspace') { e.preventDefault(); press('⌫'); }
    };
    document.addEventListener('keydown', key, true);
    const keys = el('div', 'sk-keys');
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].forEach(k => {
      if (!k) { keys.append(el('span')); return; }
      const b = el('button', 'btn', k); b.type = 'button';
      if (k === '⌫') b.setAttribute('aria-label', 'Delete');
      b.onclick = () => press(k);
      keys.append(b);
    });
    if (said) d.body.append(el('div', bad ? 'note bad' : 'hint', said));
    d.body.append(dots, keys);
    paint();
    keys.querySelector('button').focus();
  });
}

const state = async () => { try { return await rpc('storm_code_state', {}, { quiet: true }); } catch { return null; } };   // null: not known, the function decides

// before a change that needs it: the code, or null (closed, or none set yet: the way to the Team page is shown)
export async function codeFirst(said) {
  const s = await state();
  if (s && s.may === false) { toast('Only an Admin or a Farm manager changes the storm protection', 'bad'); return null; }
  if (s && !s.set) {
    if (await confirmDrawer('You have no storm code yet', 'Four digits you choose yourself, on your own card of the Team page. The storm protection is changed with it.', 'Open the Team page')) location.hash = '#/week/team';
    return null;
  }
  if (s?.locked_until) { toast('Too many wrong storm codes: try again in 15 minutes', 'bad'); return null; }
  return askCode({ said });
}

// send(code), asked again with the code whenever the farmnet function says it needs one: any page's command that touches the storm
// protection (the Setpoints… editor, a window's own settings, an undo) asks for it by itself. box: { code } kept by a caller that sends
// several in a row. Nothing was sent when the function asks for the code, so asking again never sends a change twice
export async function withCode(send, box = {}) {
  for (let first = true; ; first = false) {
    try { return await send(box.code); } catch (e) {
      const why = e?.body?.need === 'storm_code' ? e.body.code : null;
      delete box.code;
      if (why !== 'missing' && why !== 'wrong') throw e;
      const c = why === 'missing' && first ? await codeFirst('This changes the storm protection.') : await askCode({ said: 'That is not your code. Nothing was sent.', bad: true });
      if (!c) throw new Error('No storm code: nothing was sent');
      box.code = c;
    }
  }
}

// Team › your own card: set it, or change it. What it needs of the old one is the database's to say (0316)
export async function setMyCode() {
  const s = await state();
  if (!s) { toast('The storm code could not be read: try again', 'bad'); return; }
  let current = null;
  if (s.set && !s.fresh) {
    current = await askCode({ title: 'Your code now', said: 'Forgotten? Sign out, sign in with your password, and set a new one within 10 minutes.' });
    if (!current) return;
  }
  const a = await askCode({ title: s.set ? 'Your new code' : 'Choose your code', said: 'Four digits, for changing the storm protection of the roof windows. Not the PIN of the entrance screen.' });
  if (!a) return;
  const b = await askCode({ title: 'Once more', said: 'The same four digits again.' });
  if (!b) return;
  if (a !== b) { toast('The two codes were not the same: nothing changed', 'bad'); return; }
  try {
    const r = await rpc('storm_code_set', { p_new: a, p_current: current });
    if (r?.ok) toast('Your storm code is set', 'ok');
    else toast(r?.reason === 'locked' ? 'Too many wrong codes: try again in 15 minutes' : 'That was not your code now: nothing changed', 'bad');
  } catch (e) { toast(e.message, 'bad'); }
}
// the line of the card, when this person may have one: { set, press } or null
export async function myCodeCard() {
  const s = await state();
  if (!s?.may) return null;
  return { set: !!s.set, press: async b => { busy(b, true); try { await setMyCode(); } finally { busy(b, false); } } };
}
