// What a robot may do (migration 20261229110000): a window opened from Farm setup › Devices, on a device of kind Robot, and from the
// robot's own page. A switch for each right, with what it opens; every one is off until an admin of the farm presses it. Then how long its
// pictures are kept, and the last calls it made, refused ones too. The rights come from the database: a new one shows here by itself.
import { rpc } from './api.js';
import { el, num, drawer, field, input, busy, toast, loading, emptyState, farmWhen } from './ui.js';

const DOES = { hello: 'asked what it may do', climate: 'read the climate', map: 'sent its map', walk: 'sent a walk', now: 'said where it is', photos: 'sent pictures' };

export async function openRobotDoor(farmId, robotId, name) {
  const dr = drawer(`What ${name || 'the robot'} may do`, 'Its own door, with its device key. Off until an admin switches it on.');
  dr.body.append(loading('Reading…'));
  let d;
  try { d = await rpc('robot_door', { p_farm: farmId }); } catch (e) { dr.body.replaceChildren(el('div', 'note bad', e.status === 404 ? 'The robot’s door is not available yet.' : e.message)); return dr; }
  const save = async p => { d = await rpc('save_robot_door', { p_device: robotId, p }); paint(); };

  function paint() {
    const r = d.robots.find(x => x.id === robotId);
    if (!r) { dr.body.replaceChildren(emptyState('This robot is no longer registered on this unit.')); return; }
    const kids = [];
    if (!r.active) kids.push(el('div', 'note warn', 'This robot is switched off: its key is refused. Its rights went off with it, and are switched on again here.'));
    else if (!r.key_set) kids.push(el('div', 'note', 'It has no key yet: "Add a key" in Farm setup › Devices.'));
    if (!d.may_set) kids.push(el('div', 'note', 'Only an admin of this unit switches these.'));
    for (const x of r.rights) {
      const row = el('div', 'rd-right'), words = el('div'), b = el('button', 'toggle', x.on ? 'On' : 'Off');
      words.append(el('b', null, x.label), el('div', 'hint', x.opens));
      if (x.at) words.append(el('div', 'hint', `Switched ${x.on ? 'on' : 'off'} ${farmWhen(x.at)}${x.by ? ' by ' + x.by : ''}`));
      b.type = 'button'; b.setAttribute('aria-pressed', String(x.on)); b.setAttribute('aria-label', `${x.label}: ${x.on ? 'on' : 'off'}`); b.disabled = !d.may_set;
      b.onclick = async () => { busy(b, true, '…'); try { await save({ right: x.name, on: !x.on }); toast(`${x.label}: ${x.on ? 'off' : 'on'}`, 'ok'); } catch (e) { busy(b, false, x.on ? 'On' : 'Off'); toast(e.message, 'bad'); } };
      row.append(words, b); kids.push(row);
    }
    const days = input({ type: 'number', min: 7, max: 730, value: r.keep_days, disabled: !d.may_set }), go = el('button', 'btn btn-sm', 'Save'), keep = el('div', 'row');
    days.className = 'input'; go.type = 'button'; go.disabled = !d.may_set; keep.append(days, go);
    go.onclick = async () => { busy(go, true, 'Saving…'); try { await save({ keep_days: Number(days.value) }); toast('Saved', 'ok'); } catch (e) { busy(go, false, 'Save'); toast(e.message, 'bad'); } };
    kids.push(field('Days its pictures are kept', keep, `7 to 730. ${num(r.photos)} kept now, ${num(r.photo_bytes / 1048576, 1)} MB. Older ones leave the page each night and their files are deleted the same night; its walks stay.`));
    const calls = el('details', 'rd-calls'); calls.append(el('summary', 'sec-title', 'Its last calls'));
    if (!r.calls.length) calls.append(el('p', 'hint', 'None yet.'));
    for (const c of r.calls) { const l = el('div', 'rd-call'); l.append(el('span', 'hint', farmWhen(c.at)), el('span', null, DOES[c.action] || c.action), el('span', c.ok === false ? 'warn' : 'hint', c.ok === false ? c.answer || 'refused' : c.ok ? c.answer === 'ok' ? '' : c.answer || '' : 'not ended')); calls.append(l); }
    calls.open = dr.body.querySelector('.rd-calls')?.open || false;
    kids.push(calls);
    dr.body.replaceChildren(...kids);
  }
  paint();
  return dr;
}
