// FarmNet Mixing page (Irrigation: irrigation.js; Climate went, 21 Dec 2026)
import { el, fmtNum } from '../ui.js';
import { mixerButtons } from './overview.js';
import { mixingRows } from './mixing.js';
import { refillLog } from './refill.js';
import { refillsOf } from './refill-state.js';
import { DAY_SPANS, ask, bad, card, centres, link, nextOf, num, page, range, soft, spanPicker, table, unit } from './shell.js';

// Irrigation is a page of its own since 20 Nov 2026: irrigation.js (the water's way, today's clock, the recipes)

// ═══ Mixing ═════════════════════════════════════════════════════════════════
export async function renderFnMixing(mount, farm, _app, quiet) {
  const go = () => renderFnMixing(mount, farm, null, true);
  await page(mount, farm, 'Mixing: each mixer live, its programs, runs and recipes.', async (ctx, body) => {
    const { at } = spanPicker('fbc_fn_mix_span', DAY_SPANS, go);
    const [cl, cmds] = await Promise.all([centres(farm), soft(refillLog(farm))]);
    ctx.refills = refillsOf(cmds.v);
    const mixers = cl.flatMap(c => (c.status.v?.fertList || []).map(f => ({ c, f })));
    const [per, recipes] = await Promise.all([
      Promise.all(mixers.map(({ c, f }) => Promise.all([
        soft(ask(farm, 'fert_programs', { id: c.id, devId: f.id })),
        soft(ask(farm, 'fert_records', { id: c.id, devId: f.id, ...range(at) })),
      ]))),
      Promise.all(cl.map(c => soft(ask(farm, 'formulas', { id: c.id })))),
    ]);
    const full = await Promise.all(mixers.map(({ c }, i) => Promise.all((per[i][0].v || []).map(async p => ({ p, par: (await soft(ask(farm, 'mix_param', { id: c.id, proId: p.ID }))).v || null })))));
    if (!ctx.live()) return;
    cl.filter(c => c.status.e).forEach(c => body.append(bad(`${c.name}: ${c.status.e}`)));
    if (!mixers.length && !cl.some(c => c.status.e)) body.append(el('div', 'note', 'FarmNet lists no mixer.'));
    mixers.forEach(({ c, f }, i) => {
      const [programs, records] = per[i];
      const k = card(`${f.name} — ${c.name}`);
      if (ctx.refills.some(r => r.centre === Number(c.id) && r.mixer === Number(f.id))) k.append(el('div', 'note warn', 'Refill mode is on: this mixer is paused. It is finished on FarmNet › Irrigation.'));
      k.append(unit('Now', !!f.run, f.dataList, ctx.may ? mixerButtons(ctx, c, f) : null, nextOf(f)));
      k.append(el('h4', 'fc-sub', 'Mixing programs'));
      if (programs.e) k.append(bad(programs.e));
      else k.append(mixingRows(ctx, c, full[i], recipes[cl.indexOf(c)]?.v || []));
      const recs = records.v?.record || [];
      const vol = recs.reduce((a, r) => a + (num(r.VLM) || 0), 0);
      const sub = el('div', 'fc-head fc-subhead');
      sub.append(el('h4', 'fc-sub', `Runs · ${recs.length} · ${fmtNum(vol, 2)} m³`), el('div', 'spacer'), spanPicker('fbc_fn_mix_span', DAY_SPANS, go).seg);
      k.append(sub);
      if (records.e) k.append(bad(records.e));
      else k.append(table(['Program', 'Mode', 'Recipe', 'Start', 'End', 'Volume m³', 'How it ended'],
        recs.slice().sort((a, b) => String(b.ST).localeCompare(String(a.ST))).slice(0, 200).map(r => [r.NM, r.MD, r.FNM, r.ST, r.ET, r.VLM, r.SC]), [5]));
      body.append(k);
    });
    cl.forEach((c, i) => {
      const k = card(`Recipes — ${c.name}`, link('#/farmnet/irrigation', 'Open the recipes…'));
      if (recipes[i].e) k.append(bad(recipes[i].e));
      else k.append(table(['Recipe', 'What it holds'], (recipes[i].v || []).map(r => [r.NM, String(r.INF || '').replace(/\s+/g, ' ').trim()])));
      k.append(el('div', 'hint', 'Each recipe is drawn, and changed by the farm admin and farm manager, on the Irrigation tab.'));
      body.append(k);
    });
  }, { commands: true, quiet });
}

// FarmNet › Climate went on 21 Dec 2026 (owner: redundant with Farm view, which shows each zone live); its Setpoints… editor
// (commands.js setpoints) opens from Farm view: a zone's box, a bay of the 3D plan, or a device's window (farmview/device.js).
