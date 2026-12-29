// What a robot may do (migration 20261229110000): a window opened from Farm setup › Devices, on a device of kind Robot, and from the
// robot's own page. A switch for each right, with what it opens; every one is off until an admin of the farm presses it. Then what it may ask of
// the greenhouse, act by act and house by house (20261229150000), with the last ones asked and whose yes each had; how long its pictures are
// kept; the last calls it made, refused ones too. Rights and acts come from the database: a new one shows here by itself.
import { rpc } from './api.js';
import { el, num, drawer, field, input, busy, toast, loading, emptyState, farmWhen } from './ui.js';

const DOES = { hello: 'asked what it may do', climate: 'read the climate', state: 'looked at the fog, screens, windows and lift', map: 'sent its map', walk: 'sent a walk', now: 'said where it is', photos: 'sent pictures', ask: 'asked for something', asked: 'asked what became of it' };
const STATE = { sending: ['', 'being sent'], moving: ['', 'moving'], unsure: ['warn', 'not known'], done: ['ok', 'done'], refused: ['warn', 'not done'], not_shown: ['warn', 'not seen done'] };
const ASKED = { fog_pause: a => `the fog off for ${a.minutes} min`, fog_back: () => 'the fog on again', humidity: a => `the fog from ${a.start} to ${a.stop} %`, lift: a => `the strawberries at ${a.height} %`,
  screen: a => `the screen ${a.position} % closed for ${a.minutes} min`, screen_back: () => 'the screen back to Auto', temperature: a => `the roof windows open at ${a.open_at} °C` };

export async function openRobotDoor(farmId, robotId, name) {
  const dr = drawer(`What ${name || 'the robot'} may do`, 'Its own door, with its device key. Off until an admin switches it on.');
  dr.body.append(loading('Reading…'));
  let d, g = null;      // g: the acts; null where the database does not have them yet
  try { [d, g] = await Promise.all([rpc('robot_door', { p_farm: farmId }), rpc('robot_acts', { p_farm: farmId }).catch(() => null)]); } catch (e) { dr.body.replaceChildren(el('div', 'note bad', e.status === 404 ? 'The robot’s door is not available yet.' : e.message)); return dr; }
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
      if (x.on && x.counts === false) words.append(el('div', 'hint warn', 'The one who switched it on may no longer command the farm, so it does not count. Switch it off and on again.'));
      b.type = 'button'; b.setAttribute('aria-pressed', String(x.on)); b.setAttribute('aria-label', `${x.label}: ${x.on ? 'on' : 'off'}`); b.disabled = !d.may_set;
      b.onclick = async () => { busy(b, true, '…'); try { await save({ right: x.name, on: !x.on }); toast(`${x.label}: ${x.on ? 'off' : 'on'}`, 'ok'); } catch (e) { busy(b, false, x.on ? 'On' : 'Off'); toast(e.message, 'bad'); } };
      row.append(words, b); kids.push(row);
    }
    const acts = g?.robots.find(x => x.id === robotId);
    if (acts) kids.push(...actsPart(acts, g.may_set));
    const days = input({ type: 'number', min: 7, max: 730, value: r.keep_days, disabled: !d.may_set }), go = el('button', 'btn btn-sm', 'Save'), keep = el('div', 'row');
    days.className = 'input'; go.type = 'button'; go.disabled = !d.may_set; keep.append(days, go);
    go.onclick = async () => { busy(go, true, 'Saving…'); try { await save({ keep_days: Number(days.value) }); toast('Saved', 'ok'); } catch (e) { busy(go, false, 'Save'); toast(e.message, 'bad'); } };
    kids.push(field('Days its pictures are kept', keep, `7 to 730. ${num(r.photos)} kept now, ${num(r.photo_bytes / 1048576, 1)} MB. Older ones leave the page each night and their files are deleted the same night; its walks stay.`));
    const calls = el('details', 'rd-calls'); calls.append(el('summary', 'sec-title', 'Its last calls'));
    if (!r.calls.length) calls.append(el('p', 'hint', 'None yet.'));
    for (const c of r.calls) { const l = el('div', 'rd-call'); l.append(el('span', 'hint', farmWhen(c.at)), el('span', null, DOES[c.action] || c.action), el('span', c.ok === false ? 'warn' : 'hint', c.ok === false ? c.answer || 'refused' : c.ok ? c.answer === 'ok' ? '' : c.answer || '' : 'not ended')); calls.append(l); }
    calls.open = dr.body.querySelector('.rd-calls:not(.is-asked)')?.open || false;
    kids.push(calls);
    dr.body.replaceChildren(...kids);
  }
  // an act: its limits, and a switch for each house
  function actsPart(r, may) {
    const out = [el('div', 'sec-title rd-title', 'What it may ask of the greenhouse'), el('p', 'hint', 'Each time the robot says who said yes, and that person\'s words; both are kept. The platform can not check that yes. With "Act on its own" above it needs none, and says why. One switch for each house.')];
    for (const x of r.acts) {
      const row = el('div', 'rd-right is-act'), words = el('div'), hs = el('div', 'rd-houses');
      words.append(el('b', null, x.label), el('div', 'hint', x.opens));
      for (const h of x.houses) {
        const b = el('button', 'toggle', h.house); b.type = 'button'; b.setAttribute('aria-pressed', String(h.on)); b.disabled = !may;
        b.setAttribute('aria-label', `${x.label}, ${h.house}: ${h.on ? 'on' : 'off'}`); b.title = h.at ? `Switched ${h.on ? 'on' : 'off'} ${farmWhen(h.at)}${h.by ? ' by ' + h.by : ''}` : 'Never switched on';
        b.onclick = async () => { busy(b, true, '…'); try { g = await rpc('save_robot_act', { p_device: robotId, p_act: x.act, p_house: h.house, p_on: !h.on }); toast(`${x.label}, ${h.house}: ${h.on ? 'off' : 'on'}`, 'ok'); paint(); } catch (e) { busy(b, false, h.house); toast(e.message, 'bad'); } };
        hs.append(b);
        if (h.on && !h.counts) words.append(el('div', 'hint warn', `${h.house}: the one who switched it on may no longer command the farm, so it does not count. Switch it off and on again.`));
      }
      row.append(words, hs); out.push(row);
    }
    const last = el('details', 'rd-calls is-asked'); last.append(el('summary', 'sec-title', 'What it asked last')); last.open = dr.body.querySelector('.rd-calls.is-asked')?.open || false;
    if (!r.asked.length) last.append(el('p', 'hint', 'Nothing yet.'));
    for (const a of r.asked) {
      const l = el('div', 'rd-call'), [cls, word] = STATE[a.state] || ['', a.state], what = el('span', null, `${a.house}: ${ASKED[a.act]?.(a.args || {}) || a.act} `);
      what.append(el('span', 'pill ' + cls, word)); l.append(el('span', 'hint', farmWhen(a.at)), what, el('span', 'hint', `${a.by === 'itself' ? 'On its own' : `Yes of ${a.by}`}: “${a.word}”${a.said ? ` · Told by a person: “${a.said}”` : ''}${a.why ? ` · ${a.why}` : ''}`)); last.append(l);
    }
    out.push(last);
    return out;
  }
  paint();
  return dr;
}
