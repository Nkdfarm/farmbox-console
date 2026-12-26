// Team › Entrance screens (owner, 14 Dec 2026; migrations 0301–0302): the farm's entrance screens — the touch screen at
// the greenhouse door, signed in with a login of its own that reads the farm and writes nothing; a person types their
// PIN on it to enter data. Who manages the team adds one (admin-user "kiosk": the login and its access), opens one a
// PIN lockout closed (kiosk_clear_lock), and switches one off (admin-user "kiosk_off": access off, login shut).
import { rpc, fn } from '../api.js';
import { el, field, input, toast, drawer, confirmDrawer, suggestPassword, busy, farmDay, loading, emptyState } from '../ui.js';

const say = e => String(e?.message || e).replace(/^\d+ /, '');

export function screensCard(farm) {
  const c = el('div', 'card card-pad team-screens');
  const head = el('div', 'row team-screens-head');
  const text = el('div');
  text.append(el('b', null, 'Entrance screens '), el('span', 'hint',
    'The touch screen at the entrance: everybody can look at the farm on it; to enter data a person types their own PIN. Its login can never change anything by itself.'));
  const add = el('button', 'btn btn-sm', '＋ Add entrance screen');
  add.onclick = () => addScreen(farm, refresh);
  head.append(text, add);
  const body = el('div', 'team-screens-body');
  body.append(loading('Reading…'));
  c.append(head, body);

  const paint = list => {
    body.textContent = '';
    if (!list.length) { body.append(emptyState('No entrance screen yet.')); return; }
    for (const s of list) {
      const row = el('div', 'team-screens-row' + (s.active ? '' : ' is-off'));
      const who = el('div', 'team-screens-who');
      who.append(el('span', null, s.email || 'Entrance screen'));
      const locked = s.active && s.locked_until;
      who.append(el('span', 'hint', !s.active ? 'Switched off. Add it again with the same e-mail to switch it back on.'
        : locked ? 'PIN entry locked after 10 wrong PINs: it still shows the farm. Open again lets people enter data.'
        : `On since ${farmDay(s.since)}`));
      row.append(who);
      const acts = el('div', 'row');
      if (locked) {
        const open = el('button', 'btn btn-sm', 'Open again');
        open.title = 'Lets people type their PIN again (opens every screen of this farm)';
        open.onclick = async () => {
          busy(open, true, 'Opening…');
          try { await rpc('kiosk_clear_lock', { p_farm: farm.id }); toast('The entrance screen takes PINs again', 'ok'); await refresh(); }
          catch (e) { busy(open, false, 'Open again'); toast(say(e), 'bad'); }
        };
        acts.append(open);
      }
      if (s.active) {
        const off = el('button', 'btn btn-sm btn-danger', 'Switch off');
        off.onclick = async () => {
          const ok = await confirmDrawer('Switch off this entrance screen?',
            `${s.email} stops showing ${farm.name} and nobody can enter data on it. Add it again with the same e-mail to switch it back on.`,
            'Switch off', true);
          if (!ok) return;
          busy(off, true, 'Switching off…');
          try { await fn('admin-user', { action: 'kiosk_off', farm_id: farm.id, user_id: s.user_id }); toast('Entrance screen switched off', 'ok'); await refresh(); }
          catch (e) { busy(off, false, 'Switch off'); toast(say(e), 'bad'); }
        };
        acts.append(off);
      }
      row.append(acts);
      body.append(row);
    }
  };
  const refresh = async () => {
    try { paint(await rpc('kiosk_screens', { p_farm: farm.id }, { quiet: true }) || []); }
    catch (e) { body.textContent = ''; body.append(el('div', 'note bad', say(e))); }
  };
  refresh();
  return c;
}

function addScreen(farm, done) {
  const d = drawer('Add an entrance screen', farm.name);
  const email = input({ id: 'ks-email', type: 'email', placeholder: 'screen@farm.example', autocomplete: 'off' });
  const pw = input({ id: 'ks-pw', type: 'text', value: suggestPassword(), autocomplete: 'off' });
  d.body.append(
    field('E-mail', email, 'Any address nobody else signs in with; nothing is sent to it. For example yourname+screen@farmbox.life.'),
    field('Password', pw, 'At least 10 characters. You type it once, on the screen.'),
    el('p', 'hint', `Then, on the entrance screen: open Naked Heart, sign in with this e-mail and password, and in Settings switch on "Entrance screen (kiosk)". It shows ${farm.name} only.`));
  const cancel = el('button', 'btn', 'Cancel');
  cancel.onclick = d.close;
  const save = el('button', 'btn btn-primary', 'Save');
  save.onclick = async () => {
    const e = email.value.trim(), p = pw.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { toast('Type an e-mail', 'bad'); return; }
    if (p.length < 10) { toast('At least 10 characters', 'bad'); return; }
    busy(save, true, 'Saving…');
    try {
      const r = await fn('admin-user', { action: 'kiosk', farm_id: farm.id, email: e, password: p });
      d.close();
      toast(r?.reopened ? `${e} is an entrance screen again` : `Entrance screen added: sign in on it with ${e}`, 'ok');
      await done();
    } catch (err) { busy(save, false, 'Save'); toast(say(err), 'bad'); }
  };
  d.footer.append(cancel, save);
  setTimeout(() => email.focus(), 0);
}
