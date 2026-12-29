// The robots in the house, for the pages of the devices they stand under or have paused (20261229150000): a robot says, about once a minute, whether it is
// in an aisle and of which house; "in" holds until it says "out", or it is switched off. A database that does not know it yet, or no answer: nothing is said.
import { rpc } from '../api.js';
import { ago, fmtTime } from '../ui.js';

const first = r => String(r || 'The robot').split(/\s+/)[0];
export const robotHere = async unit => { try { return await rpc('robot_here', { p_farm: unit.id }); } catch { return null; } };
// the strawberries hang between the robot's aisles: null when no robot is there
export function inAisles(here, house) {
  const r = (here?.in || []).filter(x => x.house === house);
  return r.length ? `${r.map(x => `${first(x.robot)} is in the aisles here${x.aisle ? ` (${x.aisle})` : ''}, said ${ago(x.at)}${x.silent ? ', and not heard since: go and look. When it is out, switch it off and on in Farm setup › Devices' : ''}`).join('. ')}. Move nothing before it is out.` : null;
}
export function pausedText(here, house) {
  const p = (here?.pauses || []).find(x => x.house === house);
  return !p ? null : p.late ? `${first(p.robot)}'s pause of the fog is over, and FarmNet did not take the switch back yet. It is tried every minute; Switch Auto on does it at once.`
    : `Paused by ${first(p.robot)} until ${fmtTime(p.until)}${p.by === 'itself' ? ', on its own' : p.by ? `, with the yes of ${p.by}` : ''}. The fog comes back by itself; what you set here counts instead.`;
}
