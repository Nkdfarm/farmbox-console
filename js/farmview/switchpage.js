// Farm view › Fogging and Fans, the simple pages (owner, 26 Dec 2026: "the same similar simplified side page used for strawberry lift and
// venting … with auto/ovr/off"). Opened from the misting and the fan cell of a house's card. The frame is modepage.js; here is only what is a
// switched device's own: it is on or off, it has no position.
//   Auto      Fogging: Humid. Ctrl. — starts under a humidity, stops at another. A fan: the control FarmNet runs it by (blockOf): Cooling Ctrl. (starts above a
//             temperature, stops under another), Custom Strategy (it runs all the time, or by a temperature when its Enable is a DIY rule: ruleOf) or External Ctrl. (it follows a signal of the farm)
//   Override  on for a time (switch_override_set). FarmNet's Override Ctrl of a switch has Enable and Timer only: it can only mean on
//   Off       that control's Enable to 0, its settings kept (climate_set)
import { val, isDiy, deviceOf, typeOfDevice } from './params.js';
import { stateOf } from './ventmode.js';
import { openMode, n1, pct } from './modepage.js';
import { readChiller } from '../farmnet/cleaning-plan.js';
import { keptAtOf } from '../farmnet/shell.js';
import { robotHere, pausedText } from './robothere.js';

const WAYS = ['humid', 'cool', 'custom', 'external'];
const on = (m, k) => (m[k]?.n('Enable') ?? 0) > 0;
const signalOf = m => String(m.external?.get('External Contact Signal')?.LN ?? '').replace(/^custom measure\s*-\s*/i, '').trim();

// the control a fan's Auto is. It must be the same when it is off, or "Switch Auto on" would start another one: a circulation fan's is its Custom
// Strategy, also where an unused signal is still chosen (S1_CirFan1); another fan's is the one that is on, or the signal chosen for it
export function wayOf(m) {
  if (m.cool) return 'cool';
  if (/cir/i.test(m.name)) return 'custom';
  return ['external', 'custom'].find(k => on(m, k)) || (signalOf(m) ? 'external' : 'custom');
}

// FB1's circulation fans (27 Dec 2026): FarmNet has no temperature control for them, so their Custom Strategy's Enable is a DIY rule of the chiller's
// shape: on from one air temperature until under another. m.rule: { on_at, off_under }, null when it is another rule or could not be read
async function ruleOf(m, ask, where) {
  const b = wayOf(m) === 'custom' ? m.custom : null, en = b?.get('Enable');
  if (!isDiy(en)) return;
  try { m.rule = readChiller(await ask('climate_diy_get', { deviceId: where.devId, funId: Number(b.fun.id), SR: Number(en.SR) })); } catch { m.rule = null; m.ruleUnread = true; }
}

export function switchState(m, way) {
  const n = (b, k) => m[b]?.n(k) ?? null, s = stateOf(m), b = m[way], en = b?.get('Enable') || null;
  const [A, Z] = way === 'humid' ? ['Start RH', 'Stop RH'] : ['Start Temp', 'Stop Temp'], start = b?.get(A) || null, stop = b?.get(Z) || null, rule = way === 'custom' && isDiy(en);
  return { way, over: s.over, overLeft: s.overLeft, moving: false, running: (n('status', 'Switch Status') ?? 0) > 0, between: (n('status', 'Active') ?? 0) > 0,
    rule, start: start ? val(start.V) : rule ? m.rule?.on_at ?? null : null, stop: stop ? val(stop.V) : rule ? m.rule?.off_under ?? null : null, now: n(way, way === 'humid' ? 'Measured RH' : 'Measured Temp'),
    every: n('pulse', 'Pulse Period'), lasts: n('pulse', 'Pulse Width'), signal: signalOf(m),
    // a rule's Enable is 0 while it is cool: Auto is still on
    autoOn: rule ? true : en ? (val(en.V) ?? 0) > 0 : null, onValue: en ? val(en.H) : null, offValue: en ? val(en.L) : null,
    diy: [en, start, stop].some(isDiy), onDiy: isDiy(en), others: WAYS.filter(k => k !== way && on(m, k)).map(k => m[k].fun.name),
    held: ['storm', 'rain', 'frost'].find(k => (n(k, 'Active') ?? 0) > 0) || null };
}

// the word on a cell of the Farm view (owner, 27 Dec 2026: "show auto when a control system is activated or ovr or off, the color will change when the
// device are running"): who is in charge, never whether it runs. S: the states of the cell's devices. { mode, text } | null: nothing but a hand's
// switch (then the cell says ON or OFF). wrong: the devices that ran, in that same reading, with every control of theirs off
export function switchWord(S) {
  const one = s => {
    if (s.over) return { mode: 'over', text: 'OVR' };
    if (s.autoOn === null && !s.others.length) return null;
    if (s.autoOn === false || s.autoOn === null) return s.others.length ? { mode: 'auto', text: 'AUTO' } : { mode: 'off', text: 'OFF' };
    return { mode: 'auto', text: s.start === null ? 'AUTO' : s.way === 'humid' ? `AUTO ${n1(s.start)} %` : `AUTO ${n1(s.start)}°` };
  };
  const ws = S.map(s => ({ name: s.name, running: s.running && !s.held, ...(one(s) || { mode: null, text: '' }) })), modes = new Set(ws.map(w => w.mode)), texts = new Set(ws.map(w => w.text));
  if (!ws.length || (modes.size === 1 && modes.has(null))) return null;
  const mode = modes.size > 1 ? 'mixed' : ws[0].mode;
  return { mode, text: mode === 'mixed' ? 'MIXED' : texts.size > 1 ? { auto: 'AUTO', over: 'OVR', off: 'OFF' }[mode] : ws[0].text,
    each: Object.fromEntries(ws.map(w => [w.name, w.text])), wrong: ws.filter(w => w.mode === 'off' && w.running).map(w => w.name) };
}
// the words of a list of { key, zone, kind, devs: [name] }. Map of key → word | null; a cell of which one device was not answered for is not in it.
// at: when it was read, when FarmNet did not answer and an answer kept on this computer was taken. rules: a Map kept by the caller; a fan's rule is changed on FarmNet only and seldom: read again after RULE_MS
const RULE_MS = 10 * 60000;
export async function readSwitches(ask, list, rules = new Map()) {
  const zones = (await ask('zones')) || [], out = new Map();
  await Promise.allSettled(list.map(async ({ key, zone, kind, devs }) => {
    const z = zones.find(x => x.name === zone);
    if (!z) return;
    let at = Infinity;
    const status = await ask('climate_status', { id: z.id });
    const states = await Promise.all(devs.map(async name => {
      const t = typeOfDevice(status, name), devId = Number(t?.devList.find(d => d.name === name)?.id);
      if (!t) throw new Error(`${name} is not in FarmNet's list`);
      const got = await ask('climate_params', { ghId: z.id, typeId: Number(t.typeId) }), m = deviceOf(got?.funList, name), kept = keptAtOf(got);
      if (!m.status && !m.override) throw new Error(`FarmNet sent no settings of ${name}`);   // an empty answer is no answer, as on the device's page
      if (kept !== null) at = Math.min(at, kept);
      if (!WAYS.some(k => m[k]) && !m.override) return { name, autoOn: null, others: [], running: false };
      const way = kind === 'mist' ? 'humid' : wayOf(m), k = `${z.id}|${devId}`, had = rules.get(k);
      if (way === 'custom' && isDiy(m.custom?.get('Enable'))) {
        if (had && Date.now() - had.at < RULE_MS) m.rule = had.rule;
        else { await ruleOf(m, ask, { devId }); if (m.rule) rules.set(k, { at: Date.now(), rule: m.rule }); else if (had && m.ruleUnread) m.rule = had.rule; }
      }
      const s = { name, ...switchState(m, way) };
      // the air pump on with no rule and no pulse is a switch a hand left on, no Auto
      return kind === 'air' && way === 'custom' && !s.rule && !(s.every > 0 && s.lasts > 0) && !s.over && !s.others.length ? { ...s, autoOn: null } : s;
    }));
    const word = switchWord(states);
    if (!word && at < Infinity) return;   // ON or OFF from a kept answer: not a reading
    out.set(key, word && at < Infinity ? { ...word, at } : word);
  }));
  return out;
}

const deg = x => (x === null || x === undefined ? '—' : `${n1(x)} °C`);
const r1 = x => Math.round(x * 10) / 10;
// the two thresholds: moving the start keeps the distance to the stop; the stop pushes the start away. They never meet, or the device would never stop
export const moveStart = (e, x, base, dir, gap, lim) => ({ ...e, start: x, stop: dir > 0 ? r1(Math.min(lim, x + Math.max(gap, base.stop - base.start))) : r1(Math.max(lim, x - Math.max(gap, base.start - base.stop))) });
export const moveStop = (e, x, dir, gap) => ({ ...e, stop: x, start: r1(dir > 0 ? Math.min(e.start, x - gap) : Math.max(e.start, x + gap)) });

const autoText = S => (S.way === 'humid' ? `Auto, under ${pct(S.start)}` : S.way === 'cool' ? `Auto, above ${deg(S.start)}` : S.way === 'external' ? 'Auto, by its signal' : S.rule ? (S.start === null ? 'Auto, by its rule' : `Auto, above ${deg(S.start)}`) : 'Auto, always on');
const pulse = S => (S.every > 0 && S.lasts > 0 ? `${n1(S.lasts)} s every ${n1(S.every)} s` : '');
const infoOf = S => (S.way === 'external' ? (S.signal ? `It runs while FarmNet's signal "${S.signal}" is on.` : 'It follows an outside signal, and none is chosen on FarmNet.')
  : S.rule ? (S.start === null ? 'It follows a rule set on FarmNet.' : `It starts at ${deg(S.start)} and stops under ${deg(S.stop)}. The rule is on FarmNet, and changed there.`)
  : `It runs all the time${pulse(S) ? `, ${pulse(S)}` : ''}, until it is switched off.`);
const cap = t => t[0].toUpperCase() + t.slice(1);

// what differs between the two pages: the words, and the sense of the thresholds
function kind({ title, thing, care, hours }) {
  const fog = title === 'Fogging', dirOf = S => (S.way === 'humid' ? 1 : -1), text = S => (S.way === 'humid' ? pct : deg), two = S => S.way === 'humid' || S.way === 'cool';
  const runs = S => `${thing} runs ${S.way === 'humid' ? 'under' : 'above'} ${text(S)(S.start)}`;
  // another control of FarmNet's that is on may still start it: never said to stay off then
  const but = S => (S.others.length ? ` ${S.others.join(' and ')} ${S.others.length > 1 ? 'are' : 'is'} also on for it on FarmNet, and may still start it.` : '');
  return {
    title, overCmd: 'switch_override_set', state: m => switchState(m, fog ? 'humid' : wayOf(m)), more: fog ? async (m, _ask, _where, unit, zone) => { m.robot = pausedText(await robotHere(unit), zone); } : ruleOf, word: S => (two(S) || (S.rule && S.start !== null) ? `AUTO ${text(S)(S.start)}` : 'AUTO'), overWord: () => 'OVR ON',
    // "S1_CirFan2" → "Circ. fan 2"; a name not of that form stays FarmNet's
    devName: x => String(x).replace(/^(S\d+_)?Cir\w*?Fan(\d*)$/i, (_, _s, n) => `Circ. fan${n ? ' ' + n : ''}`).replace(/_/g, ' '),
    // a pulse has a pause: FarmNet's Switch Status is 0 in it, its Active stays on (seen on the fogging, 26 Dec 2026)
    now: S => (S.running ? 'running now' : S.between && pulse(S) ? 'running, between two pulses' : 'not running now'),
    auto: {
      name: 'Auto setting', title: 'Auto', block: S => S.way, noneText: `FarmNet shows no Auto setting for this device.`, askTitle: `Change the Auto of ${thing.toLowerCase()}?`,
      lockText: S => (S.diy ? 'These settings follow periods of the day: they are changed on FarmNet.' : null),
      info: S => (two(S) ? null : infoOf(S)),
      start: S => (S.autoOn === null || (two(S) && (S.start === null || S.stop === null)) ? null : { way: S.way, start: S.start, stop: S.stop }),
      sliders: S => {
        if (!two(S)) return [];
        const dir = dirOf(S), [lo, hi, step, gap] = S.way === 'humid' ? [30, 100, 1, 2] : [10, 40, 0.5, 0.5], min = Math.min(lo, S.start, S.stop), max = Math.max(hi, S.start, S.stop);
        return [
          { title: dir > 0 ? 'Starts under' : 'Starts above', f: 'as', range: dir > 0 ? [min, max - gap, step] : [min + gap, max, step], text: text(S), get: e => e.start, set: (e, x, base) => (x === base.start ? { ...base } : moveStart(e, x, base, dir, gap, dir > 0 ? max : min)) },
          { title: dir > 0 ? 'Stops at' : 'Stops under', f: 'az', range: dir > 0 ? [min + gap, max, step] : [min, max - gap, step], text: text(S), get: e => e.stop, set: (e, x) => moveStop(e, x, dir, gap) }];
      },
      hint: (e, S) => (two(S) ? `${pulse(S) ? `While it runs: ${pulse(S)}. ` : ''}${S.way === 'humid' ? 'Humidity' : 'Temperature'} now: ${text(S)(S.now)}.` : ''),
      change: (a, b, S) => [a.start !== b.start ? `starts ${dirOf(S) > 0 ? 'under' : 'above'} ${text(S)(a.start)} → ${text(S)(b.start)}` : '', a.stop !== b.stop ? `stops ${dirOf(S) > 0 ? 'at' : 'under'} ${text(S)(a.stop)} → ${text(S)(b.stop)}` : ''].filter(Boolean).join(', '),
      changes: (m, a, b) => [['start', b.way === 'humid' ? 'Start RH' : 'Start Temp'], ['stop', b.way === 'humid' ? 'Stop RH' : 'Stop Temp']].filter(([k]) => a[k] !== b[k]).map(([k, N]) => [b.way, N, b[k]]),
      ask: (S, t) => `${t ? `${S.autoOn === false ? 'Auto is switched on. ' : ''}${cap(t)}` : S.way === 'external' ? infoOf(S) : two(S) ? `Auto is switched on. ${runs(S)}` : 'Auto is switched on: it runs all the time'}${/\.$/.test(t || (S.way === 'external' ? infoOf(S) : '')) ? '' : '.'} ${S.over ? 'The override goes on; this counts when it is over.' : `It may start at once: ${care}`}`,
    },
    over: {
      onOff: true, hours, askTitle: `Run ${thing.toLowerCase()} now?`, ask: t => `${t} It starts at once, whatever the ${fog ? 'humidity' : 'weather'} is: ${care}`,
      back: S => (S.autoOn ? `back to ${autoText(S)}` : S.others.length ? 'the override ends (Auto is off)' : 'it stops (Auto is off)'),
      end: S => (S.autoOn ? `${thing} goes back to ${autoText(S)}, at once.` : S.others.length ? `Auto is off.${but(S)}` : 'Auto is off: it stops.'),
      heldText: S => `The ${S.held} protection is holding it.`,
    },
    off: {
      text: S => (S.rule ? `${infoOf(S)}${but(S)}` : S.others.length ? `Switches this Auto off, its settings kept.${but(S)}` : `${thing} stays off until you switch Auto on again. The Auto settings are kept.`),
      isText: S => (S.others.length ? `Auto is off, its settings kept.${but(S)}` : 'Auto is off: it does not start by itself. The Auto settings are kept.'),
      askTitle: `Switch ${thing.toLowerCase()} off?`, ask: S => (S.others.length ? `This Auto stays off until somebody switches it on again.${but(S)}` : `${fog ? 'No mist in any bay it serves, also when the air is dry,' : 'It does not run'} until somebody switches Auto on again. There is no time limit.`),
      onAsk: S => `${two(S) ? runs(S) + '.' : infoOf(S)} It may start at once: ${care}`,
    },
    notes: (m, S, view) => [m.robot, S.others.length && view !== 'X' ? `Also on for it on FarmNet: ${S.others.join(', ')}.` : null].filter(Boolean),
    blocks: ['humid', 'cool', 'custom', 'external', 'pulse', 'config', 'storm', 'rain', 'frost'],
    shown: S => ({ [S.way]: ['Enable', 'Start RH', 'Stop RH', 'Start Temp', 'Stop Temp'] }),
    names: { 'Pulse Period': 'A pulse every (s)', 'Pulse Width': 'A pulse lasts (s)' },
  };
}
// fogging wets everything under it: 4 h at most (the farmnet function holds the same limit)
const FOG = kind({ title: 'Fogging', thing: 'The fogging', care: 'everything under it gets wet.', hours: { list: [1 / 6, 0.5, 1, 2, 4], start: 1 / 6 } });
const FAN = kind({ title: 'Fan', thing: 'The fan', care: 'make sure nobody is working on it.', hours: { list: [0.5, 1, 2, 4, 12, 24], start: 1 } });

export const openFog = (fv, spec, opts) => openMode(fv, spec, FOG, opts);
export const openFan = (fv, spec, opts) => openMode(fv, spec, FAN, opts);
