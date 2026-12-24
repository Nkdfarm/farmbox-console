// Farm view › Shade screen, the simple page (owner, 24 Dec 2026: "exactly as auto temp for windows … simple with basic setting and same style like
// window for lift with auto/override/off … a sub page with advanced setting"). Opened from the shade line of a house's card and from the word at its
// right (AUTO 522 W/m² · OVR 70 % · OFF). Its frame is modepage.js; here is only what is a screen's own:
//   Auto      FarmNet's Shading Ctrl (funId 23): drawn to "Screen Unfold Position" above "Screen Unfold Radiation", opened again under "Screen Fold
//             Radiation" after "Screen Fold Delay". The gap between the two lights is kept when the first is moved, or the screen would hunt
//   Override  a position for 30 min to 24 h (screen_override_set)
//   Off       Shading Ctrl's Enable off, its settings kept (climate_set)
// 0 % is no shade, 100 % full shade. Light is FarmNet's Klux, shown in W/m² (farmnet/light.js) and sent in Klux. No storm code: a screen is inside.
import { val, isDiy, deviceOf, typeOfDevice } from './params.js';
import { stateOf } from './ventmode.js';
import { WM2, WM2_PER_KLUX, isKlux, toWm2 } from '../farmnet/light.js';
import { openMode, pct } from './modepage.js';

const CLOSE = 'Screen Unfold Radiation', OPEN = 'Screen Fold Radiation', POS = 'Screen Unfold Position';
const r2 = x => Math.round(x * 100) / 100;
// FarmNet's other ways of moving a screen by itself: Off does not stop them
const OTHERS = ['custom', 'external', 'avoid', 'blackout', 'thermal', 'linear'];

export function shadeState(m) {
  const n = (b, k) => m[b]?.n(k) ?? null, s = stateOf(m), en = m.shade?.get('Enable') || null, c = m.shade?.get(CLOSE) || null, o = m.shade?.get(OPEN) || null, p = m.shade?.get(POS) || null;
  const klux = isKlux(c?.U);
  return { over: s.over, overPos: s.overPos, overLeft: s.overLeft,
    moving: (n('status', 'Open Drive Status') ?? 0) > 0 || (n('status', 'Close Drive Status') ?? 0) > 0,
    close: c ? val(c.V) : null, open: o ? val(o.V) : null, pos: p ? val(p.V) : null, klux, unit: String(c?.U ?? '').trim(),
    light: n('shade', 'Measured Radiation'), delay: n('shade', 'Screen Fold Delay'),
    autoOn: en ? (val(en.V) ?? 0) > 0 : null, onValue: en ? val(en.H) : null, offValue: en ? val(en.L) : null, diy: [en, c, o, p].some(isDiy), onDiy: isDiy(en),
    others: OTHERS.filter(k => (n(k, 'Enable') ?? 0) > 0).map(k => m[k].fun.name),
    held: ['storm', 'rain', 'frost'].find(k => (n(k, 'Active') ?? 0) > 0) || null };
}
// a light of FarmNet's in W/m²; a controller that already holds W/m² is shown as it is
const w = (S, x) => (x === null ? null : Math.round(S.klux ? toWm2(x) : x));
const wText = (S, x) => (x === null ? '—' : `${w(S, x)} ${WM2}`);
// where "opens again" goes when "close above" is moved: the gap FarmNet held stays, never under 0. FarmNet holding
// no gap: it stays where it is, but never above the light that closes the screen
export const reopenAt = (base, close) => (base.open === null ? null : base.open >= base.close ? Math.min(base.open, close) : r2(Math.max(0, close - (base.close - base.open))));

// how low "close above" may go, W/m²: the opening light under it stays at 50 or more. At 0 a closed screen would never open again, not even at night
export const lowest = S => Math.min(w(S, S.close), Math.max(100, Math.ceil((50 + (S.open !== null && S.open < S.close ? w(S, S.close - S.open) : 0)) / 10) * 10));

// the word on the house's card: { mode, text }
export function shadeWord(S) {
  if (S.over) return { mode: 'over', text: `OVR ${pct(S.overPos)}` };
  if (S.autoOn === false) return { mode: 'off', text: 'OFF' };
  return S.autoOn && S.close !== null ? { mode: 'auto', text: `AUTO ${wText(S, S.close)}` } : null;
}
// the word of a list of { zone, dev }: ask is (action, args) → FarmNet's answer; types a Map kept by the caller. Map of zone → word | null; a
// zone FarmNet did not answer for is not in it
export async function readShades(ask, list, types = new Map()) {
  const zones = (await ask('zones')) || [], out = new Map();
  await Promise.allSettled(list.map(async ({ zone, dev }) => {
    const z = zones.find(x => x.name === zone);
    if (!z) return;
    if (!types.has(z.id)) { const t = typeOfDevice(await ask('climate_status', { id: z.id }), dev); if (!t) return; types.set(z.id, Number(t.typeId)); }
    const m = deviceOf((await ask('climate_params', { ghId: z.id, typeId: types.get(z.id) }))?.funList, dev);
    out.set(zone, m.shade ? shadeWord(shadeState(m)) : null);
  }));
  return out;
}

const autoText = S => `Auto, above ${wText(S, S.close)}`;
const toFn = (S, x) => (S.klux ? r2(x / WM2_PER_KLUX) : x);
const SHADE = {
  title: 'Shade screen', overCmd: 'screen_override_set', state: shadeState, word: S => `AUTO ${wText(S, S.close)}`,
  auto: {
    name: 'Auto setting', title: 'Auto', block: 'shade', noneText: 'FarmNet shows no Auto light for this screen.', askTitle: 'Change the shade screen\'s Auto?',
    lockText: S => (S.diy ? 'These settings follow periods of the day: they are changed on FarmNet.' : null),
    start: S => (S.close === null || S.pos === null ? null : { close: S.close, open: S.open, pos: S.pos }),
    sliders: S => [
      { title: 'Close above', f: 'al', range: [lowest(S), Math.max(1000, Math.ceil(w(S, S.close) / 10) * 10), 10], text: x => `${Math.round(x)} ${WM2}`, get: e => w(S, e.close),
        set: (e, x, base) => { const c = toFn(S, x); return w(S, base.close) === x ? { ...e, close: base.close, open: base.open } : { ...e, close: c, open: reopenAt(base, c) }; } },
      { title: 'Closed to', f: 'ap', range: [0, 100, 5], text: pct, get: e => e.pos, set: (e, x) => ({ ...e, pos: x }) }],
    hint: (e, S) => `Opens again under ${wText(S, e.open)}${S.delay ? `, after ${Math.round(S.delay / 6) / 10} min` : ''}. Outside light now: ${wText(S, S.light)}.`,
    change: (a, b, S) => [a.close !== b.close ? `closes above ${wText(S, a.close)} → ${wText(S, b.close)}` : '', a.open !== b.open ? `opens again under ${wText(S, a.open)} → ${wText(S, b.open)}` : '',
      a.pos !== b.pos ? `closed to ${pct(a.pos)} → ${pct(b.pos)}` : ''].filter(Boolean).join(', '),
    changes: (m, a, b) => [['close', CLOSE], ['open', OPEN], ['pos', POS]].filter(([k]) => a[k] !== b[k]).map(([k, N]) => ['shade', N, b[k]]),
    ask: (S, text, want) => `${text ? text[0].toUpperCase() + text.slice(1) : `Auto is switched on, above ${wText(S, want.close)}`}. ${S.over ? 'The override goes on; this counts when it is over.' : 'The screen moves by itself when the light calls for it, at once if it does now.'}`,
  },
  over: {
    title: 'Closed to', askTitle: 'Move the shade screen?', ask: text => `${text} It starts moving at once.`,
    back: S => (S.autoOn ? `back to ${autoText(S)}` : 'the override ends (Auto is off)'),
    end: S => (S.autoOn ? `The screen goes back to ${autoText(S)}, at once.` : 'Auto is off: nothing moves the screen by light after this.'),
    heldText: S => `The ${S.held} protection is holding the screen.`,
  },
  // Not seen on a real screen yet (24 Dec 2026): whether FarmNet opens a drawn screen when Shading Ctrl goes off, or leaves it where it is
  off: {
    text: 'The light no longer moves the screen, until you switch Auto on again. Its Auto settings are kept.',
    isText: 'Auto is off: the light does not move the screen. Its settings are kept.',
    askTitle: 'Switch the shade screen\'s Auto off?', ask: 'No shade by light in this house until somebody switches Auto on again. There is no time limit.',
    onAsk: S => `The screen follows the light again: closes above ${wText(S, S.close)}, to ${pct(S.pos)}.`,
  },
  notes: (m, S, view) => (S.others.length ? [`Also on for this screen on FarmNet: ${S.others.join(', ')}.${view === 'X' ? ' Off does not stop it.' : ''}`] : []),
  blocks: ['shade', 'custom', 'external', 'blackout', 'thermal', 'linear', 'avoid', 'storm', 'rain', 'frost', 'config', 'prio'],
  shown: { shade: ['Enable', CLOSE, POS] },
  names: { [OPEN]: 'Opens again under', 'Screen Fold Delay': 'Waits before it opens' },
};

export const openShade = (fv, spec, opts) => openMode(fv, spec, SHADE, opts);
