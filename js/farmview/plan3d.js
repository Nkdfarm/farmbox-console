// Farm view › plan in 3D (8 Dec 2026): the model of FarmNet › Overview (farmnet3d.js site3d: bays tinted by temperature,
// vents opened, a label over each bay that opens its zone's Setpoints… — FarmNet › Climate until 21 Dec 2026) in the slot of the plan, and on top of it floating
// labels for the cameras, the irrigation tanks, the UV unit and the mixer, put where SITE says they are.
// SITE is in plan metres (s, d); the model's frame is metres, Z up: x = −74.4 − d, y = s + 31.38, z = height.
// The labels are children of the model's root, so they follow its rotation (three is Y up, the root is turned −90° on x).
// The bays' own labels are the ones site3d draws (first sensor with a reading), not repeated here.
import { el, fmtNum } from '../ui.js';
import { site3d } from '../farmnet3d.js';
import { openSetpoints } from './device.js';

const MODEL_X0 = -74.4, MODEL_Y0 = 31.38;
const toModel = (s, d, z) => [MODEL_X0 - d, s + MODEL_Y0, z];
const num = x => x && Number.isFinite(x.v) ? x.v : null;
const fmt = (x, dp = 1) => x === null ? '—' : fmtNum(x, dp);

export async function drawPlan3d(slot, fv) {
  const box = el('div', 'fv-3d');
  box.style.height = fv.planHeight + 'px';
  box.style.width = fv.width + 'px';
  const msg = el('div', 'fv-3d-msg', 'Loading the 3D model…');
  slot.replaceChildren(box);
  let gone = false, h = null, state = null, off = null;
  const tags = [];                      // { tag, lab, fill(state) }
  const claimed = new Map();            // equipment id → the FarmNet tank it was matched to (each tank once, in SITE's order)
  const ctl = {
    update(s) {
      state = s;
      claimed.clear();
      if (s?.tanks) fv.site.equipment.filter(e => e.kind === 'tank').forEach(e => {
        const t = s.tanks.find(x => (e.match.test(x.name) || (e.tankType != null && x.type === e.tankType)) && ![...claimed.values()].includes(x));
        if (t) claimed.set(e.id, t);
      });
      if (s?.plan) view.update(s.plan, s.real, openBay);
      paint();
    },
    dispose() {
      if (gone) return;
      gone = true; off?.();
      tags.forEach(t => { h?.root.remove(t.lab); t.tag.remove(); });
      try { h?.draw(); } catch { /* the view was dropped */ }
      box.remove();                     // the model stays cached for the next visit (site3d keeps one view a farm)
    },
  };

  const view = site3d(fv.farm, true);
  box.append(view.el, msg);
  // a bay → its climate zone's Setpoints… (FarmNet › Climate went, 21 Dec 2026); a bay of no zone opens nothing
  const openBay = n => { const z = state?.plan?.bays?.find(b => b.n === n)?.zone?.fn; if (z) openSetpoints(fv, z); };

  const label = (cls, go, title, x, y, z) => {
    const tag = el('button', 'fv-3d-tag ' + cls); tag.type = 'button'; tag.title = title;
    tag.onclick = e => { e.stopPropagation(); fv.go(go); };
    const lab = new h.CSS2DObject(tag);
    lab.position.set(x, y, z);
    h.root.add(lab);
    return { tag, lab };
  };
  const add = (cls, go, title, pos, fill) => {
    const { tag, lab } = label(cls, go, title, ...pos);
    const t = { tag, lab, fill };
    tags.push(t);
    return t;
  };

  const paint = () => {
    if (!h || gone) return;
    tags.forEach(t => { try { t.fill(state); } catch (err) { console.warn('Farm view 3D label', err); } });
    h.draw();
  };

  off = fv.onFn(s => ctl.update(s));    // FarmNet's state now and every minute
  try {
    h = await view.ready;
  } catch (err) {
    if (gone) return ctl;
    msg.className = 'fv-3d-msg bad';
    msg.textContent = `The 3D view could not open: ${err.message}. Switch back to 2D with the 2D button.`;
    return ctl;
  }
  if (gone) return ctl;
  msg.remove();

  // does the model agree with SITE? Bay 1 should span s 0…9.6, d 0…52 (plan metres): say so in the console if not
  try {
    const b1 = h.bays.get(1);
    if (b1) {
      const wb = new h.THREE.Box3().setFromObject(b1), P = new h.THREE.Vector3();
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const x of [wb.min.x, wb.max.x]) for (const y of [wb.min.y, wb.max.y]) for (const z of [wb.min.z, wb.max.z]) {
        h.root.worldToLocal(P.set(x, y, z));
        [P.x, P.y, P.z].forEach((c, i) => { lo[i] = Math.min(lo[i], c); hi[i] = Math.max(hi[i], c); });
      }
      const s0 = lo[1] - MODEL_Y0, s1 = hi[1] - MODEL_Y0, d0 = -74.4 - hi[0], d1 = -74.4 - lo[0], B = fv.site.bays[0];
      if ([s0 - B.s0, s1 - B.s1, d0 - B.d0, d1 - B.d1].some(e => Math.abs(e) > 1)) console.warn('Farm view 3D: Bay 1 in the model is s', s0.toFixed(2), '…', s1.toFixed(2), ', d', d0.toFixed(2), '…', d1.toFixed(2), 'but SITE says', B.s0, B.s1, B.d0, B.d1);
    }
  } catch { /* the check is a help, not a need */ }

  // ── cameras
  fv.site.cameras.forEach(c => {
    add('cam', '#/farmnet/cameras/' + c.id, `${c.ref} · ${c.where}`, toModel(c.s, c.d, c.h + 0.6), t => {
      t.tag.textContent = ''; t.tag.append(el('span', 'fv-3d-ico', '📷'), el('b', null, c.id));
    });
  });

  // ── tanks, the UV unit, the mixer
  const eq = fv.site.equipment;
  eq.filter(e => e.kind === 'tank').forEach(e => {
    add('tank', '#/farmnet/irrigation', e.name + ': the irrigation page', toModel(e.s, e.d, 4.2), t => {
      const r = claimed.get(e.id);
      t.tag.textContent = '';
      t.tag.append(el('b', null, e.name));
      if (!r) { t.tag.append(el('span', null, state ? 'not in FarmNet' : '…')); return; }
      const pct = r.frac === null ? '—' : Math.round(r.frac * 100) + '%';
      const vol = r.vol === null ? '' : ` · ${fmt(r.vol, r.vol < 10 ? 2 : 1)} ${r.volUnit}`;
      t.tag.append(el('span', null, pct + vol), ...(r.inlet ? [el('small', null, '↧ filling')] : []));
      t.tag.classList.toggle('low', r.frac !== null && r.frac < 0.2);
    });
  });
  const dis = eq.find(e => e.kind === 'disinfection');
  if (dis) add('dis', '#/farmnet/irrigation', dis.name + ': the irrigation page', toModel(dis.s, dis.d, dis.h + 0.6), t => {
    const d = state?.disi?.[0];
    t.tag.textContent = '';
    t.tag.append(el('b', null, 'UV'), el('span', null, !d ? (state ? 'not in FarmNet' : '…') : `${d.uv === 'on' ? 'on' : d.uv === 'off' ? 'off' : '—'} · ${d.run ? 'running' : 'stopped'}`));
  });
  const mix = eq.find(e => e.kind === 'mixer');
  if (mix) add('mix', '#/farmnet/irrigation/mixing', mix.name + ': its programs and runs', toModel(mix.s, mix.d, mix.h + 0.6), t => {
    const m = state?.mixers?.[0];
    t.tag.textContent = '';
    t.tag.append(el('b', null, 'Mixer'), el('span', null, !m ? (state ? 'not in FarmNet' : '…') : `EC ${fmt(num(m.ec), 2)} · pH ${fmt(num(m.ph), 1)}`));
  });
  paint();
  return ctl;
}
