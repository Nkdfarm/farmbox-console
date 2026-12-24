// Farm view › Strawberry lift, the simple page (owner, 23 Dec 2026: "a simple setting page with only auto basic setting and override …
// as made for the windows, all other parameter under advance … not pin"). Opened from the lift's cell of the Strawberries card. Its frame is
// modepage.js; here is only what is the lift's own:
//   Auto      the height the lift is kept at: Custom Strategy › Position, switched on with it when it was off (climate_set)
//   Override  a height for 30 min to 24 h (lift_override_set)
// No storm code: the code is the roof windows'. No Off. The tiles "Height now" and "Sent to" were removed on 23 Dec 2026 (owner).
import { val, isDiy } from './params.js';
import { stateOf } from './ventmode.js';
import { openMode, pct } from './modepage.js';

const CARE = 'make sure nobody is working on or under it.';

// what the page shows, from the parameters of the motor (no page, no network)
export function liftState(m) {
  const n = (b, k) => m[b]?.n(k) ?? null, s = stateOf(m), p = m.custom?.get('Position') || null, en = m.custom?.get('Enable') || null;
  return { over: s.over, overPos: s.overPos, overLeft: s.overLeft,
    moving: (n('status', 'Open Drive Status') ?? 0) > 0 || (n('status', 'Close Drive Status') ?? 0) > 0,
    auto: p ? val(p.V) : null, autoOn: en ? (val(en.V) ?? 0) > 0 : null, onValue: en ? val(en.H) : null, diy: isDiy(p),
    held: ['storm', 'rain', 'frost'].find(k => (n(k, 'Active') ?? 0) > 0) || null };
}

const LIFT = {
  title: 'Strawberry lift', overCmd: 'lift_override_set', state: liftState, word: S => `AUTO ${pct(S.auto)}`,
  auto: {
    name: 'Auto height', title: 'Auto height', block: 'custom', noneText: 'FarmNet shows no Auto height for this motor.', askTitle: 'Change the Auto height?',
    lockText: S => (S.diy ? 'This height follows periods of the day: it is changed on FarmNet.' : null),
    start: S => (S.auto === null ? null : { h: S.auto }),
    sliders: () => [{ title: 'Height', f: 'ah', range: [0, 100, 1], text: pct, get: e => e.h, set: (e, x) => ({ h: x }) }],
    hint: () => 'The lift stays at this height, with no time limit.',
    change: (a, b) => `height ${pct(a.h)} → ${pct(b.h)}`,
    changes: (m, a, b) => [['custom', 'Position', b.h]],
    ask: (S, text, want) => `${text ? text[0].toUpperCase() + text.slice(1) : `Auto is switched on at ${pct(want.h)}`}. ${S.over ? 'The override goes on; the lift takes this height when it is over.' : `The lift starts moving at once: ${CARE}`}`,
  },
  over: {
    title: 'Height', askTitle: 'Move the strawberry lift?', ask: text => `${text} It starts moving at once: ${CARE}`,
    back: S => (S.autoOn ? `back to Auto, ${pct(S.auto)}` : 'the override ends (Auto is switched off)'),
    end: S => (S.autoOn ? `The lift goes back to Auto, ${pct(S.auto)}, at once: ${CARE}` : 'Auto is switched off on FarmNet: nothing sets its height after this.'),
    heldText: S => `The ${S.held} protection is holding the lift.`,
  },
  blocks: ['custom', 'external', 'storm', 'rain', 'frost', 'config', 'prio'],
  shown: { override: ['Enable', 'Timer', 'Position'], custom: ['Enable', 'Position'] },
};

export const openLift = (fv, spec, opts) => openMode(fv, spec, LIFT, opts);
