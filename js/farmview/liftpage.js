// Farm view › Strawberry lift, the simple page (owner, 23 Dec 2026: "a simple setting page with only auto basic setting and override …
// as made for the windows, all other parameter under advance … not pin"). Opened from the lift's cell of the Strawberries card. Its frame is
// modepage.js; here is only what is the lift's own:
//   Auto      the height the lift is kept at: Custom Strategy › Position, switched on with it when it was off (climate_set)
//   Override  a height for 30 min to 24 h (lift_override_set)
// No storm code: the code is the roof windows'. No Off. The tiles "Height now" and "Sent to" were removed on 23 Dec 2026 (owner).
// Since 26 Dec 2026 the line under the name says the height it is at and where it goes, and a note says when FarmNet aligns the motor (its "sync"):
// past 98 % or under 2 %, 8 h or more after the last one, it drives on for the whole run time (476 s) and follows no new height before that is over.
import { fmtTime } from '../ui.js';
import { val, isDiy } from './params.js';
import { stateOf } from './ventmode.js';
import { openMode, pct, n1 } from './modepage.js';
import { robotHere, inAisles } from './robothere.js';

const CARE = 'make sure nobody is working on or under it.';
const robotFirst = S => (S.robot ? S.robot + ' ' : '');

// what the page shows, from the parameters of the motor (no page, no network)
export function liftState(m, now = Date.now()) {
  const n = (b, k) => m[b]?.n(k) ?? null, s = stateOf(m), p = m.custom?.get('Position') || null, en = m.custom?.get('Enable') || null;
  const up = (n('status', 'Open Drive Status') ?? 0) > 0, down = (n('status', 'Close Drive Status') ?? 0) > 0, sync = (n('status', 'Sync Status') ?? 0) > 0;
  // Last Sync Time is when the alignment began (seconds, seen on 26 Dec 2026): it ends one run time later
  const run = n('config', down ? 'Close Time' : 'Open Time'), began = n('config', 'Last Sync Time'), end = sync && run && began ? (began + run) * 1000 : null;
  return { over: s.over, overPos: s.overPos, overLeft: s.overLeft,
    moving: up || down || sync, up, down, at: n('status', 'Actual Position'), to: n('status', 'Calculated Position'),
    sync: sync ? { where: up ? 'at the top' : down ? 'at the bottom' : '', run, end: end && end > now && end - now <= run * 1000 ? end : null } : null,
    auto: p ? val(p.V) : null, autoOn: en ? (val(en.V) ?? 0) > 0 : null, onValue: en ? val(en.H) : null, diy: isDiy(p),
    held: ['storm', 'rain', 'frost'].find(k => (n(k, 'Active') ?? 0) > 0) || null, robot: m.robot || null };
}

// under the name: what the lift does now
export const liftNow = S => (S.sync ? `aligning ${S.sync.where}`.trim() : S.at === null ? 'height not known' : S.up || S.down ? `now at ${pct(S.at)}, going ${S.up ? 'up' : 'down'}${S.to === null ? '' : ` to ${pct(S.to)}`}` : `now at ${pct(S.at)}`);
export const syncText = S => (S.sync ? `FarmNet is aligning the motor${S.sync.where ? ` ${S.sync.where}` : ''}${S.sync.end ? ` until about ${fmtTime(new Date(S.sync.end))}` : S.sync.run ? `, for up to ${n1(Math.ceil(S.sync.run / 60))} min` : ''}. The lift follows no new height before that${S.to === null ? '' : `, then it goes to ${pct(S.to)}`}.` : null);
const starts = (S, what) => (S.sync ? `FarmNet is aligning the motor: ${what} when that is over. Now and until it has stopped, ${CARE}` : null);

const LIFT = {
  title: 'Strawberry lift', overCmd: 'lift_override_set', state: liftState, word: S => `AUTO ${pct(S.auto)}`, now: liftNow, notes: (m, S) => [S.robot, syncText(S)].filter(Boolean),
  // a robot in the aisles under it (29 Dec 2026): said on the page, and first in each question before a move
  more: async (m, _ask, _where, unit) => { m.robot = inAisles(await robotHere(unit), 'Strawberries'); },
  auto: {
    name: 'Auto height', title: 'Auto height', block: 'custom', noneText: 'FarmNet shows no Auto height for this motor.', askTitle: 'Change the Auto height?',
    lockText: S => (S.diy ? 'This height follows periods of the day: it is changed on FarmNet.' : null),
    start: S => (S.auto === null ? null : { h: S.auto }),
    sliders: () => [{ title: 'Height', f: 'ah', range: [0, 100, 1], text: pct, get: e => e.h, set: (e, x) => ({ h: x }) }],
    hint: () => 'The lift stays at this height, with no time limit.',
    change: (a, b) => `height ${pct(a.h)} → ${pct(b.h)}`,
    changes: (m, a, b) => [['custom', 'Position', b.h]],
    ask: (S, text, want) => `${robotFirst(S)}${text ? text[0].toUpperCase() + text.slice(1) : `Auto is switched on at ${pct(want.h)}`}. ${S.over ? 'The override goes on; the lift takes this height when it is over.' : starts(S, 'the lift goes there') ?? `The lift starts moving at once: ${CARE}`}`,
  },
  over: {
    title: 'Height', askTitle: 'Move the strawberry lift?', ask: (text, S) => `${robotFirst(S)}${text} ${starts(S, 'the lift goes there') ?? `It starts moving at once: ${CARE}`}`,
    back: S => (S.autoOn ? `back to Auto, ${pct(S.auto)}` : 'the override ends (Auto is switched off)'),
    end: S => robotFirst(S) + (S.autoOn ? starts(S, `the lift goes back to Auto, ${pct(S.auto)},`) ?? `The lift goes back to Auto, ${pct(S.auto)}, at once: ${CARE}` : 'Auto is switched off on FarmNet: nothing sets its height after this.'),
    heldText: S => `The ${S.held} protection is holding the lift.`,
  },
  blocks: ['custom', 'external', 'storm', 'rain', 'frost', 'config', 'prio'],
  shown: { override: ['Enable', 'Timer', 'Position'], custom: ['Enable', 'Position'] },
};

export const openLift = (fv, spec, opts) => openMode(fv, spec, LIFT, opts);
